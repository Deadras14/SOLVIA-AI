// Cloudflare-native reminder delivery architecture.
//
// Producer: `enqueueDueReminders(env, now)` runs from the Worker `scheduled()`
// handler (every minute via cron). It claims each due occurrence by inserting
// per-channel delivery rows (unique reminder + occurrence + channel) and sends
// a message to the SOLVIA_REMINDER_QUEUE.
//
// Consumer: `processReminderDelivery(env, message)` runs from the Worker
// `queue()` handler. It marks genuinely delivered channels as "sent" and
// channels without a configured transport (browser push / email) as "skipped"
// with an explicit reason. It never claims a channel was delivered when it
// was not. Only after an occurrence has been processed does the reminder
// advance (recurring → next local wall-clock occurrence; one-off → keeps
// status "scheduled" with last_notified_at, which excludes it from future
// producer runs).
//
// Timezones & DST: occurrences are stored as UTC ISO instants; the next
// occurrence is computed from the reminder's local wall-clock time in its IANA
// timezone (see recurrence.ts), so 9:00 AM stays 9:00 AM across DST changes.

import { and, asc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { ReminderQueueMessage } from "../../../worker-configuration";
import type { Env } from "../../../worker-configuration";
import {
  personalReminderDeliveries,
  personalReminderPreferences,
  personalReminders,
  profiles,
  schema,
} from "../../../worker/db/schema";
import { parseRepeatRuleJson, nextOccurrenceIso, isRecurring } from "@/lib/personal/recurrence";
import { normalizeTimeZone } from "@/lib/personal/timezone";

type PersonalDb = ReturnType<typeof drizzle<typeof schema>>;
type DeliveryChannel = "in_app" | "browser" | "email";

interface DeliveryPreferences {
  inAppEnabled: boolean;
  browserEnabled: boolean;
  emailEnabled: boolean;
}

const DEFAULT_PREFERENCES: DeliveryPreferences = {
  inAppEnabled: true,
  browserEnabled: false,
  emailEnabled: false,
};

export async function getReminderPreferences(
  db: PersonalDb,
  workspaceId: string,
  ownerUserId: string
): Promise<DeliveryPreferences & { id: string | null }> {
  const rows = await db
    .select()
    .from(personalReminderPreferences)
    .where(
      and(
        eq(personalReminderPreferences.workspaceId, workspaceId),
        eq(personalReminderPreferences.ownerUserId, ownerUserId)
      )
    )
    .limit(1);
  const row = rows[0];
  if (!row) return { ...DEFAULT_PREFERENCES, id: null };
  return {
    id: row.id,
    inAppEnabled: row.inAppEnabled,
    browserEnabled: row.browserEnabled,
    emailEnabled: row.emailEnabled,
  };
}

export async function upsertReminderPreferences(
  db: PersonalDb,
  workspaceId: string,
  ownerUserId: string,
  patch: Partial<DeliveryPreferences>
) {
  const existing = await getReminderPreferences(db, workspaceId, ownerUserId);
  const nowIso = new Date().toISOString();
  const next: DeliveryPreferences = {
    inAppEnabled: patch.inAppEnabled ?? existing.inAppEnabled,
    browserEnabled: patch.browserEnabled ?? existing.browserEnabled,
    emailEnabled: patch.emailEnabled ?? existing.emailEnabled,
  };
  if (!existing.id) {
    const id = crypto.randomUUID();
    await db.insert(personalReminderPreferences).values({
      id,
      workspaceId,
      ownerUserId,
      ...next,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    return { id, ...next };
  }
  await db
    .update(personalReminderPreferences)
    .set({ ...next, updatedAt: nowIso })
    .where(eq(personalReminderPreferences.id, existing.id));
  return { id: existing.id, ...next };
}

function enabledChannels(prefs: DeliveryPreferences): DeliveryChannel[] {
  const channels: DeliveryChannel[] = [];
  if (prefs.inAppEnabled) channels.push("in_app");
  if (prefs.browserEnabled) channels.push("browser");
  if (prefs.emailEnabled) channels.push("email");
  return channels;
}

export interface ReminderTickResult {
  dueCount: number;
  enqueued: Array<{ reminderId: string; occurrence: string }>;
  retried: Array<{ reminderId: string; occurrence: string }>;
  alreadyProcessed: Array<{ reminderId: string; occurrence: string }>;
  queueFailures: Array<{ reminderId: string; occurrence: string; error: string }>;
  skippedNoQueue: number;
}

const MAX_QUEUE_SEND_ATTEMPTS = 3;

async function advanceReminder(
  db: PersonalDb,
  reminder: typeof personalReminders.$inferSelect,
  nowIso: string
): Promise<void> {
  const rule = parseRepeatRuleJson(reminder.repeatRule);
  if (isRecurring(rule)) {
    // Compute the next occurrence strictly in the future relative to `now` so a
    // reminder that was offline for a while does not fire a burst of stale
    // occurrences.
    let cursor = reminder.remindAt;
    let next = nextOccurrenceIso(cursor, rule, normalizeTimeZone(reminder.timezone));
    let guard = 0;
    while (next && next <= nowIso && guard < 1000) {
      cursor = next;
      next = nextOccurrenceIso(cursor, rule, normalizeTimeZone(reminder.timezone));
      guard += 1;
    }
    await db
      .update(personalReminders)
      .set({
        remindAt: next ?? reminder.remindAt,
        lastNotifiedAt: nowIso,
        updatedAt: nowIso,
      })
      .where(
        and(
          eq(personalReminders.id, reminder.id),
          eq(personalReminders.workspaceId, reminder.workspaceId),
          eq(personalReminders.status, "scheduled")
        )
      );
    return;
  }

  // One-off reminder: keep status "scheduled" and stamp last_notified_at.
  // The producer excludes reminders whose last_notified_at >= remind_at.
  await db
    .update(personalReminders)
    .set({ lastNotifiedAt: nowIso, updatedAt: nowIso })
    .where(
      and(
        eq(personalReminders.id, reminder.id),
        eq(personalReminders.workspaceId, reminder.workspaceId),
        eq(personalReminders.status, "scheduled")
      )
    );
}

async function sendReminderMessage(env: Env, message: ReminderQueueMessage): Promise<void> {
  if (!env.SOLVIA_REMINDER_QUEUE) {
    throw new Error("reminder_queue_binding_missing");
  }
  await env.SOLVIA_REMINDER_QUEUE.send(message);
}

/**
 * Producer. Finds reminders that are due and either claims them (inserting
 * delivery rows + queue message) or repairs a previously failed enqueue.
 */
export async function enqueueDueReminders(
  env: Env,
  now: Date = new Date()
): Promise<ReminderTickResult> {
  const db = drizzle(env.DB, { schema });
  const nowIso = now.toISOString();
  const result: ReminderTickResult = {
    dueCount: 0,
    enqueued: [],
    retried: [],
    alreadyProcessed: [],
    queueFailures: [],
    skippedNoQueue: 0,
  };

  const due = await db
    .select()
    .from(personalReminders)
    .where(
      and(
        eq(personalReminders.status, "scheduled"),
        lte(personalReminders.remindAt, nowIso),
        or(
          isNull(personalReminders.lastNotifiedAt),
          sql`${personalReminders.lastNotifiedAt} < ${personalReminders.remindAt}`
        )
      )
    )
    .orderBy(asc(personalReminders.remindAt))
    .limit(100);

  result.dueCount = due.length;

  for (const reminder of due) {
    const scheduledFor = reminder.remindAt;
    const existing = await db
      .select()
      .from(personalReminderDeliveries)
      .where(
        and(
          eq(personalReminderDeliveries.reminderId, reminder.id),
          eq(personalReminderDeliveries.scheduledFor, scheduledFor)
        )
      );

    const message: ReminderQueueMessage = {
      type: "personal_reminder.deliver",
      reminderId: reminder.id,
      workspaceId: reminder.workspaceId,
      ownerUserId: reminder.ownerUserId,
      occurrenceIso: scheduledFor,
      enqueuedAt: nowIso,
    };

    if (existing.length > 0) {
      const retryable = existing.filter(
        (d) =>
          d.status === "failed" &&
          d.lastError === "queue_send_failed" &&
          d.attemptCount < MAX_QUEUE_SEND_ATTEMPTS
      );
      if (retryable.length > 0) {
        try {
          await sendReminderMessage(env, message);
          await db
            .update(personalReminderDeliveries)
            .set({
              status: "queued",
              lastError: null,
              attemptCount: sql`${personalReminderDeliveries.attemptCount} + 1`,
              updatedAt: nowIso,
            })
            .where(
              inArray(
                personalReminderDeliveries.id,
                retryable.map((d) => d.id)
              )
            );
          result.retried.push({ reminderId: reminder.id, occurrence: scheduledFor });
        } catch (err) {
          const error = err instanceof Error ? err.message : "queue_send_failed";
          await db
            .update(personalReminderDeliveries)
            .set({
              status: "failed",
              lastError: "queue_send_failed",
              attemptCount: sql`${personalReminderDeliveries.attemptCount} + 1`,
              updatedAt: nowIso,
            })
            .where(
              inArray(
                personalReminderDeliveries.id,
                retryable.map((d) => d.id)
              )
            );
          result.queueFailures.push({ reminderId: reminder.id, occurrence: scheduledFor, error });
        }
        continue;
      }

      const pending = existing.some((d) => d.status === "queued");
      if (pending) continue; // consumer still working on it
      // All channels are resolved (sent/skipped/failed terminal) but the reminder
      // wasn't advanced (e.g., previous worker crashed mid-processing).
      if (existing.every((d) => d.status === "sent" || d.status === "skipped")) {
        await advanceReminder(db, reminder, nowIso);
        result.alreadyProcessed.push({ reminderId: reminder.id, occurrence: scheduledFor });
      }
      continue;
    }

    // Claim a brand new occurrence.
    const prefs = await getReminderPreferences(db, reminder.workspaceId, reminder.ownerUserId);
    const channels = enabledChannels(prefs);
    const deliveryRows =
      channels.length > 0
        ? channels.map((channel) => ({
            id: crypto.randomUUID(),
            reminderId: reminder.id,
            workspaceId: reminder.workspaceId,
            ownerUserId: reminder.ownerUserId,
            channel,
            scheduledFor,
            status: "queued",
            attemptCount: 0,
            lastError: null,
            sentAt: null,
            createdAt: nowIso,
            updatedAt: nowIso,
          }))
        : [
            {
              id: crypto.randomUUID(),
              reminderId: reminder.id,
              workspaceId: reminder.workspaceId,
              ownerUserId: reminder.ownerUserId,
              channel: "in_app",
              scheduledFor,
              status: "skipped",
              attemptCount: 0,
              lastError: "no_channels_enabled",
              sentAt: null,
              createdAt: nowIso,
              updatedAt: nowIso,
            },
          ];

    const inserted = await db
      .insert(personalReminderDeliveries)
      .values(deliveryRows)
      .onConflictDoNothing()
      .returning();

    if (inserted.length === 0) continue; // lost a race; another tick claimed it

    if (channels.length === 0) {
      // Nothing to deliver through any channel: the occurrence is resolved and
      // the reminder can advance immediately.
      await advanceReminder(db, reminder, nowIso);
      result.alreadyProcessed.push({ reminderId: reminder.id, occurrence: scheduledFor });
      continue;
    }

    try {
      await sendReminderMessage(env, message);
      result.enqueued.push({ reminderId: reminder.id, occurrence: scheduledFor });
    } catch (err) {
      const error = err instanceof Error ? err.message : "queue_send_failed";
      await db
        .update(personalReminderDeliveries)
        .set({
          status: "failed",
          lastError: error === "reminder_queue_binding_missing" ? "reminder_queue_binding_missing" : "queue_send_failed",
          attemptCount: sql`${personalReminderDeliveries.attemptCount} + 1`,
          updatedAt: nowIso,
        })
        .where(
          inArray(
            personalReminderDeliveries.id,
            inserted.map((d) => d.id)
          )
        );
      result.queueFailures.push({ reminderId: reminder.id, occurrence: scheduledFor, error });
      // Reminder is intentionally NOT advanced: a later tick will retry.
    }
  }

  return result;
}

async function sendReminderEmail(
  env: Env,
  to: string,
  subject: string,
  text: string
): Promise<{ ok: true } | { ok: false; skipped?: string; error?: string }> {
  const apiKey = env.EMAIL_PROVIDER_API_KEY;
  const from = env.EMAIL_FROM;
  if (!apiKey || !from) {
    return { ok: false, skipped: "email_provider_not_configured" };
  }
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to: [to], subject, text }),
    });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      return { ok: false, error: `email_provider_error_${response.status}${body ? `: ${body.slice(0, 120)}` : ""}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: `email_provider_unreachable: ${err instanceof Error ? err.message : "network_error"}` };
  }
}

export interface ReminderDeliveryResult {
  status: "processed" | "ignored" | "failed";
  reason?: string;
  reminderId: string;
  occurrence: string;
  deliveries: Array<{ channel: string; status: string; detail?: string | null }>;
}

/**
 * Consumer. Processes one queued occurrence for a reminder.
 */
export async function processReminderDelivery(
  env: Env,
  message: ReminderQueueMessage,
  now: Date = new Date()
): Promise<ReminderDeliveryResult> {
  const db = drizzle(env.DB, { schema });
  const nowIso = now.toISOString();
  const { reminderId, occurrenceIso } = message;

  const reminderRows = await db
    .select()
    .from(personalReminders)
    .where(
      and(
        eq(personalReminders.id, reminderId),
        eq(personalReminders.workspaceId, message.workspaceId),
        eq(personalReminders.ownerUserId, message.ownerUserId)
      )
    )
    .limit(1);
  const reminder = reminderRows[0];

  const out: ReminderDeliveryResult = {
    status: "processed",
    reminderId,
    occurrence: occurrenceIso,
    deliveries: [],
  };

  const deliveries = await db
    .select()
    .from(personalReminderDeliveries)
    .where(
      and(
        eq(personalReminderDeliveries.reminderId, reminderId),
        eq(personalReminderDeliveries.scheduledFor, occurrenceIso)
      )
    );

  if (!reminder || reminder.status !== "scheduled" || reminder.remindAt !== occurrenceIso) {
    // Reminder was deleted, completed, paused, or rescheduled after enqueueing.
    const stale = deliveries.filter((d) => d.status === "queued");
    if (stale.length > 0) {
      await db
        .update(personalReminderDeliveries)
        .set({
          status: "skipped",
          lastError: "reminder_changed_or_removed",
          updatedAt: nowIso,
        })
        .where(
          inArray(
            personalReminderDeliveries.id,
            stale.map((d) => d.id)
          )
        );
    }
    return { ...out, status: "ignored", reason: "reminder_changed_or_removed" };
  }

  if (deliveries.length === 0) {
    return { ...out, status: "ignored", reason: "no_delivery_rows" };
  }

  const actionable = deliveries.filter((d) => d.status === "queued" || d.status === "failed");
  if (actionable.length === 0) {
    // Already handled (e.g., duplicate queue delivery). Ensure reminder advanced.
    if (deliveries.every((d) => d.status === "sent" || d.status === "skipped")) {
      await advanceReminder(db, reminder, nowIso);
    }
    return { ...out, status: "ignored", reason: "already_processed" };
  }

  let ownerEmail: string | null = null;
  if (actionable.some((d) => d.channel === "email")) {
    const profileRows = await db
      .select({ email: profiles.email })
      .from(profiles)
      .where(eq(profiles.id, reminder.ownerUserId))
      .limit(1);
    ownerEmail = profileRows[0]?.email ?? null;
  }

  let anyFailed = false;
  for (const delivery of actionable) {
    const baseUpdate = {
      attemptCount: sql`${personalReminderDeliveries.attemptCount} + 1`,
      updatedAt: nowIso,
    };
    if (delivery.channel === "in_app") {
      // In-app inbox: the delivery IS the notification record the user sees in
      // SOLVIA's Reminders page. Marking it "sent" means it is now visible there.
      await db
        .update(personalReminderDeliveries)
        .set({ ...baseUpdate, status: "sent", lastError: null, sentAt: nowIso })
        .where(eq(personalReminderDeliveries.id, delivery.id));
      out.deliveries.push({ channel: "in_app", status: "sent" });
    } else if (delivery.channel === "browser") {
      // Browser notifications are delivered client-side after the user grants
      // Notification permission and while SOLVIA is open. The server cannot
      // push to a browser without that permission/subscription, so we record
      // it honestly as skipped instead of claiming delivery.
      await db
        .update(personalReminderDeliveries)
        .set({
          ...baseUpdate,
          status: "skipped",
          lastError: "browser_notifications_require_client_permission",
        })
        .where(eq(personalReminderDeliveries.id, delivery.id));
      out.deliveries.push({
        channel: "browser",
        status: "skipped",
        detail: "browser_notifications_require_client_permission",
      });
    } else {
      if (!ownerEmail) {
        await db
          .update(personalReminderDeliveries)
          .set({ ...baseUpdate, status: "skipped", lastError: "no_account_email" })
          .where(eq(personalReminderDeliveries.id, delivery.id));
        out.deliveries.push({ channel: "email", status: "skipped", detail: "no_account_email" });
        continue;
      }
      const email = await sendReminderEmail(
        env,
        ownerEmail,
        `SOLVIA reminder: ${reminder.title}`,
        `${reminder.title}${reminder.description ? `\n\n${reminder.description}` : ""}\n\nScheduled: ${occurrenceIso} (${reminder.timezone})`
      );
      if (email.ok) {
        await db
          .update(personalReminderDeliveries)
          .set({ ...baseUpdate, status: "sent", lastError: null, sentAt: nowIso })
          .where(eq(personalReminderDeliveries.id, delivery.id));
        out.deliveries.push({ channel: "email", status: "sent" });
      } else if (email.skipped) {
        await db
          .update(personalReminderDeliveries)
          .set({ ...baseUpdate, status: "skipped", lastError: email.skipped })
          .where(eq(personalReminderDeliveries.id, delivery.id));
        out.deliveries.push({ channel: "email", status: "skipped", detail: email.skipped });
      } else {
        anyFailed = true;
        await db
          .update(personalReminderDeliveries)
          .set({
            ...baseUpdate,
            status: "failed",
            lastError: email.error ?? "email_delivery_failed",
          })
          .where(eq(personalReminderDeliveries.id, delivery.id));
        out.deliveries.push({ channel: "email", status: "failed", detail: email.error });
      }
    }
  }

  if (anyFailed) {
    // Do not advance: the queue will retry and the reminder stays due.
    return { ...out, status: "failed", reason: "one_or_more_channels_failed" };
  }

  await advanceReminder(db, reminder, nowIso);
  return out;
}

/** Lists recent delivery ledger entries for the in-app bell/notifications UI. */
export async function listDeliveriesForOwner(
  db: PersonalDb,
  workspaceId: string,
  ownerUserId: string,
  limit = 30
) {
  return db
    .select({
      id: personalReminderDeliveries.id,
      reminderId: personalReminderDeliveries.reminderId,
      channel: personalReminderDeliveries.channel,
      scheduledFor: personalReminderDeliveries.scheduledFor,
      status: personalReminderDeliveries.status,
      attemptCount: personalReminderDeliveries.attemptCount,
      lastError: personalReminderDeliveries.lastError,
      sentAt: personalReminderDeliveries.sentAt,
      title: personalReminders.title,
      timezone: personalReminders.timezone,
    })
    .from(personalReminderDeliveries)
    .innerJoin(personalReminders, eq(personalReminderDeliveries.reminderId, personalReminders.id))
    .where(
      and(
        eq(personalReminderDeliveries.workspaceId, workspaceId),
        eq(personalReminderDeliveries.ownerUserId, ownerUserId)
      )
    )
    .orderBy(sql`${personalReminderDeliveries.createdAt} DESC`)
    .limit(limit);
}
