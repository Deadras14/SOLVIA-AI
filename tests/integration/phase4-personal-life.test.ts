// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { app } from "../../worker/index";
import type { DocumentQueueMessage, Env, ReminderQueueMessage } from "../../worker-configuration";
import {
  aiUsage,
  assistantActionProposals,
  documentExtractions,
  documents,
  personalExpenses,
  personalInsights,
  personalReminderDeliveries,
  personalReminders,
  personalTasks,
  schema,
} from "../../worker/db/schema";
import {
  createTestD1Database,
  createTestKV,
  createTestR2Bucket,
} from "../helpers/cloudflare-shims";
import {
  enqueueDueReminders,
  processReminderDelivery,
} from "../../src/server/personal/reminder-service";
import { executePersonalTool } from "../../src/server/personal/tools";
import { generateInsight } from "../../src/server/personal/insights";
import {
  addDaysToDateString,
  dateStringInTz,
  localDateTimeToUtcIso,
  monthRangeOfMonthString,
  weekRangeOfDateString,
} from "../../src/lib/personal/timezone";

function createEnv(overrides?: Partial<Env>) {
  const { d1, sqlite } = createTestD1Database();
  const { r2 } = createTestR2Bucket();
  const { kv } = createTestKV();

  const sentMessages: ReminderQueueMessage[] = [];
  const queue = {
    send: vi.fn(async (msg: ReminderQueueMessage) => {
      sentMessages.push(msg);
    }),
  } as unknown as Queue<ReminderQueueMessage>;

  const env: Env = {
    DB: d1,
    R2: r2,
    SOLVIA_CACHE: kv,
    AI: {
      run: vi.fn().mockResolvedValue({ response: "AI response." }),
    } as unknown as Ai,
    SOLVIA_DOCUMENT_QUEUE: {
      send: vi.fn(async () => undefined),
    } as unknown as Queue<DocumentQueueMessage>,
    SOLVIA_REMINDER_QUEUE: queue,
    APP_NAME: "SOLVIA AI",
    APP_ENV: "development",
    APP_URL: "http://localhost:5173",
    DEFAULT_TIMEZONE: "Asia/Manila",
    DEFAULT_CURRENCY: "PHP",
    DEMO_MODE: "false",
    AI_MODE: "mock",
    AI_PROVIDER: "demo",
    AI_CHAT_MODEL: "@cf/zai-org/glm-4.7-flash",
    AI_SECONDARY_MODEL: "@cf/aisingapore/gemma-sea-lion-v4-27b-it",
    AI_MODEL: "@cf/zai-org/glm-4.7-flash",
    AI_MAX_OUTPUT_TOKENS: "800",
    AI_MAX_HISTORY_MESSAGES: "12",
    AI_MAX_TOOL_CALLS: "3",
    AI_DAILY_REQUEST_LIMIT: "100",
    BETTER_AUTH_SECRET: "phase4-test-secret-with-at-least-32-characters-xyz",
    ...overrides,
  };

  return {
    env,
    db: drizzle(d1, { schema }),
    sqlite,
    sentMessages,
    queue,
  };
}

function extractCookie(res: Response): string {
  const getSetCookie = (res.headers as unknown as { getSetCookie?: () => string[] })
    .getSetCookie;
  const raw = getSetCookie
    ? getSetCookie.call(res.headers)
    : [res.headers.get("set-cookie") || ""];
  return raw
    .filter(Boolean)
    .map((c) => c.split(";")[0])
    .join("; ");
}

interface TestUser {
  userId: string;
  cookie: string;
  personalWsId: string;
  businessWsId: string;
}

async function setupUser(
  env: Env,
  email: string,
  name: string,
  bizName = "Test Business"
): Promise<TestUser> {
  // Unique forwarded IP per test user so Better Auth's per-IP rate limiter
  // doesn't reject our many deterministic test accounts.
  const ipOctet = Math.floor(Math.random() * 200) + 1;
  const reg = await app.fetch(
    new Request("http://localhost:5173/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": `10.${ipOctet}.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}`,
      },
      body: JSON.stringify({ name, email, password: "Password123" }),
    }),
    env
  );
  const cookie = extractCookie(reg);
  const regJson = (await reg.json()) as { user?: { id: string }; message?: string; code?: string };
  if (!regJson.user) {
    throw new Error(`signup failed ${reg.status} for ${email}: ${JSON.stringify(regJson)}`);
  }

  const onb = await app.fetch(
    new Request("http://localhost:5173/api/onboarding", {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        step: 8,
        completed: true,
        workspaceChoice: "both",
        businessName: bizName,
        businessCategory: "Online selling",
      }),
    }),
    env
  );
  const onbJson = (await onb.json()) as {
    workspaces: Array<{ id: string; type: string }>;
  };
  return {
    userId: regJson.user!.id,
    cookie,
    personalWsId: onbJson.workspaces.find((w) => w.type === "personal")!.id,
    businessWsId: onbJson.workspaces.find((w) => w.type === "business")!.id,
  };
}

async function api(
  env: Env,
  user: { cookie: string; personalWsId: string } | null,
  path: string,
  init?: { method?: string; body?: unknown; workspaceId?: string | null; headers?: Record<string, string> }
) {
  const headers: Record<string, string> = { ...(init?.headers ?? {}) };
  if (user) headers.Cookie = user.cookie;
  if (init?.body !== undefined) headers["Content-Type"] = "application/json";
  if (user && init?.workspaceId !== null) {
    headers["X-Workspace-Id"] = init?.workspaceId ?? user.personalWsId;
  }
  const res = await app.fetch(
    new Request(`http://localhost:5173${path}`, {
      method: init?.method ?? "GET",
      headers,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    }),
    env
  );
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json, text };
}

async function createTask(
  env: Env,
  user: TestUser,
  body: Record<string, unknown>
): Promise<any> {
  const res = await api(env, user, "/api/personal/tasks", { method: "POST", body });
  expect(res.status).toBe(201);
  return res.json.task;
}

async function createExpense(
  env: Env,
  user: TestUser,
  body: Record<string, unknown>
): Promise<any> {
  const res = await api(env, user, "/api/personal/expenses", { method: "POST", body });
  expect(res.status).toBe(201);
  return res.json.expense;
}

describe("Phase 4 — Personal Life Management (API, AI approvals, delivery, security)", () => {
  // ===========================================================================
  // Tasks
  // ===========================================================================
  it("supports task CRUD, complete/reopen, validation, search, filters, sort and views", async () => {
    const { env } = createEnv();
    const user = await setupUser(env, "tasks@example.com", "Task Tester");

    const todayTask = await createTask(env, user, {
      title: "Pay Meralco bill",
      description: "Reference 12345",
      category: "Bills",
      priority: "high",
      dueAt: "2027-01-15T02:00:00.000Z", // 10:00 AM Manila
    });
    const upcomingTask = await createTask(env, user, {
      title: "Dentist appointment",
      category: "Health",
      priority: "urgent",
      status: "in_progress",
      dueAt: "2027-01-20T01:00:00.000Z",
    });
    const noDueTask = await createTask(env, user, {
      title: "Buy printer ink",
      category: "Errands",
      priority: "low",
    });
    const completedTask = await createTask(env, user, {
      title: "Submit report",
      category: "Work",
      status: "completed",
      dueAt: "2027-01-10T02:00:00.000Z",
    });
    expect(completedTask.completedAt).toBeTruthy();
    const archivedTask = await createTask(env, user, {
      title: "Old archived task",
      category: "Other",
      status: "archived",
    });

    expect(todayTask).toMatchObject({
      title: "Pay Meralco bill",
      priority: "high",
      status: "pending",
      category: "Bills",
      completedAt: null,
    });
    expect(todayTask.workspaceId).toBe(user.personalWsId);

    // Validation
    const bad = await api(env, user, "/api/personal/tasks", {
      method: "POST",
      body: { title: "   ", priority: "extreme", dueAt: "not-a-date" },
    });
    expect(bad.status).toBe(400);
    expect(bad.json.details).toBeTruthy();

    const emptyPatch = await api(env, user, `/api/personal/tasks/${todayTask.id}`, {
      method: "PATCH",
      body: {},
    });
    expect(emptyPatch.status).toBe(400);

    // Views
    const todayView = await api(
      env,
      user,
      "/api/personal/tasks?view=today&date=2027-01-15"
    );
    expect(todayView.status).toBe(200);
    expect(todayView.json.tasks.map((t: any) => t.id)).toEqual([todayTask.id]);
    expect(todayView.json.today).toBe("2027-01-15");

    const upcomingView = await api(
      env,
      user,
      "/api/personal/tasks?view=upcoming&date=2027-01-15"
    );
    expect(upcomingView.json.tasks.map((t: any) => t.id)).toEqual([upcomingTask.id]);

    const allView = await api(env, user, "/api/personal/tasks?view=all");
    const allIds = allView.json.tasks.map((t: any) => t.id);
    expect(allIds).toContain(todayTask.id);
    expect(allIds).not.toContain(archivedTask.id); // archived hidden by default
    // due_asc sort puts undated tasks last
    expect(allIds[allIds.length - 1]).toBe(noDueTask.id);

    const archivedView = await api(env, user, "/api/personal/tasks?status=archived");
    expect(archivedView.json.tasks.map((t: any) => t.id)).toEqual([archivedTask.id]);

    const openView = await api(env, user, "/api/personal/tasks?status=open");
    expect(openView.json.tasks.map((t: any) => t.id)).not.toContain(completedTask.id);
    expect(openView.json.tasks.map((t: any) => t.title)).toEqual([
      "Pay Meralco bill",
      "Dentist appointment",
      "Buy printer ink",
    ]);

    const prioritySort = await api(env, user, "/api/personal/tasks?sort=priority_desc");
    expect(prioritySort.json.tasks[0].id).toBe(upcomingTask.id); // urgent first

    const search = await api(env, user, "/api/personal/tasks?q=printer");
    expect(search.json.tasks.map((t: any) => t.id)).toEqual([noDueTask.id]);

    const filter = await api(
      env,
      user,
      "/api/personal/tasks?category=Bills&priority=high&status=pending"
    );
    expect(filter.json.tasks.map((t: any) => t.id)).toEqual([todayTask.id]);

    // Complete / reopen lifecycle
    const completed = await api(env, user, `/api/personal/tasks/${todayTask.id}`, {
      method: "PATCH",
      body: { status: "completed" },
    });
    expect(completed.status).toBe(200);
    expect(completed.json.task.status).toBe("completed");
    expect(completed.json.task.completedAt).toBeTruthy();

    const completedView = await api(env, user, "/api/personal/tasks?view=completed");
    expect(completedView.json.tasks.map((t: any) => t.id).sort()).toEqual(
      [completedTask.id, todayTask.id].sort()
    );

    const reopened = await api(env, user, `/api/personal/tasks/${todayTask.id}`, {
      method: "PATCH",
      body: { status: "in_progress", title: "Pay Meralco bill (updated)" },
    });
    expect(reopened.json.task.status).toBe("in_progress");
    expect(reopened.json.task.completedAt).toBeNull();
    expect(reopened.json.task.title).toBe("Pay Meralco bill (updated)");

    // Read + delete
    const fetched = await api(env, user, `/api/personal/tasks/${todayTask.id}`);
    expect(fetched.status).toBe(200);
    expect(fetched.json.task.id).toBe(todayTask.id);

    const deleted = await api(env, user, `/api/personal/tasks/${todayTask.id}`, {
      method: "DELETE",
    });
    expect(deleted.status).toBe(200);
    expect(deleted.json).toEqual({ deleted: true, id: todayTask.id });
    const gone = await api(env, user, `/api/personal/tasks/${todayTask.id}`);
    expect(gone.status).toBe(404);
  });

  // ===========================================================================
  // Reminders + delivery architecture
  // ===========================================================================
  it("supports reminder CRUD, completion, repeat rules, preferences and timezone conversion", async () => {
    const { env } = createEnv();
    const user = await setupUser(env, "reminders@example.com", "Reminder Tester");

    const created = await api(env, user, "/api/personal/reminders", {
      method: "POST",
      body: {
        title: "Pay internet bill",
        description: "PLDT account",
        remindAtLocal: "2027-01-10T09:00",
        timezone: "Asia/Manila",
        repeatRule: { frequency: "monthly" },
      },
    });
    expect(created.status).toBe(201);
    expect(created.json.reminder.remindAt).toBe("2027-01-10T01:00:00.000Z");
    expect(created.json.reminder.timezone).toBe("Asia/Manila");
    expect(created.json.reminder.repeatRule).toEqual({ frequency: "monthly" });
    expect(created.json.reminder.status).toBe("scheduled");

    const missingDate = await api(env, user, "/api/personal/reminders", {
      method: "POST",
      body: { title: "No date" },
    });
    expect(missingDate.status).toBe(400);

    const badRepeat = await api(env, user, "/api/personal/reminders", {
      method: "POST",
      body: {
        title: "Bad repeat",
        remindAt: "2027-01-10T01:00:00.000Z",
        repeatRule: { frequency: "custom" },
      },
    });
    expect(badRepeat.status).toBe(400);

    const badTz = await api(env, user, "/api/personal/reminders", {
      method: "POST",
      body: {
        title: "Bad tz",
        remindAt: "2027-01-10T01:00:00.000Z",
        timezone: "Mars/Olympus",
      },
    });
    expect(badTz.status).toBe(400);

    const id = created.json.reminder.id;
    const patched = await api(env, user, `/api/personal/reminders/${id}`, {
      method: "PATCH",
      body: {
        title: "Pay internet bill (PLDT)",
        remindAtLocal: "2027-01-11T08:30",
        repeatRule: { frequency: "custom", interval: 2, unit: "week" },
      },
    });
    expect(patched.status).toBe(200);
    expect(patched.json.reminder.remindAt).toBe("2027-01-11T00:30:00.000Z");
    expect(patched.json.reminder.repeatRule).toEqual({
      frequency: "custom",
      interval: 2,
      unit: "week",
    });
    expect(patched.json.reminder.lastNotifiedAt).toBeNull();

    const upcoming = await api(env, user, "/api/personal/reminders?view=upcoming");
    expect(upcoming.json.reminders.length).toBe(1);
    expect(upcoming.json.reminderPreferences).toEqual({
      inAppEnabled: true,
      browserEnabled: false,
      emailEnabled: false,
    });

    const done = await api(env, user, `/api/personal/reminders/${id}/complete`, {
      method: "POST",
    });
    expect(done.json.reminder.status).toBe("completed");
    expect(done.json.reminder.completedAt).toBeTruthy();
    const upcomingAfter = await api(env, user, "/api/personal/reminders?view=upcoming");
    expect(upcomingAfter.json.reminders.length).toBe(0);
    const completed = await api(env, user, "/api/personal/reminders?view=completed");
    expect(completed.json.reminders.length).toBe(1);

    // Reopen
    const reopened = await api(env, user, `/api/personal/reminders/${id}`, {
      method: "PATCH",
      body: { status: "scheduled" },
    });
    expect(reopened.json.reminder.status).toBe("scheduled");
    expect(reopened.json.reminder.completedAt).toBeNull();

    // Preferences
    const prefs = await api(env, user, "/api/personal/reminders/preferences");
    expect(prefs.status).toBe(200);
    expect(prefs.json.deliveryCapabilities.inApp).toBe("available");
    expect(prefs.json.deliveryCapabilities.email).toBe("not_configured");

    const patchedPrefs = await api(env, user, "/api/personal/reminders/preferences", {
      method: "PATCH",
      body: { browserEnabled: true, emailEnabled: true },
    });
    expect(patchedPrefs.status).toBe(200);
    expect(patchedPrefs.json.reminderPreferences).toMatchObject({
      inAppEnabled: true,
      browserEnabled: true,
      emailEnabled: true,
    });
    const badPrefs = await api(env, user, "/api/personal/reminders/preferences", {
      method: "PATCH",
      body: {},
    });
    expect(badPrefs.status).toBe(400);

    // Delete
    const deleted = await api(env, user, `/api/personal/reminders/${id}`, {
      method: "DELETE",
    });
    expect(deleted.status).toBe(200);
    expect((await api(env, user, `/api/personal/reminders/${id}`)).status).toBe(404);
  });

  it("enqueues due reminders once and records honest per-channel delivery outcomes", async () => {
    const { env, db, sentMessages } = createEnv();
    const user = await setupUser(env, "delivery@example.com", "Delivery Tester");
    const now = new Date("2027-01-10T02:00:00.000Z"); // 10:00 AM Manila

    // Enable all channels so we can observe sent + skipped outcomes.
    await api(env, user, "/api/personal/reminders/preferences", {
      method: "PATCH",
      body: { browserEnabled: true, emailEnabled: true },
    });

    // A one-off reminder due 5 minutes ago, plus a future reminder.
    const overdue = await api(env, user, "/api/personal/reminders", {
      method: "POST",
      body: { title: "Submit form", remindAt: "2027-01-10T01:55:00.000Z" },
    });
    await api(env, user, "/api/personal/reminders", {
      method: "POST",
      body: { title: "Future reminder", remindAt: "2027-01-11T01:00:00.000Z" },
    });
    const remId = overdue.json.reminder.id;

    const tick1 = await enqueueDueReminders(env, now);
    expect(tick1.dueCount).toBe(1);
    expect(tick1.enqueued).toEqual([{ reminderId: remId, occurrence: "2027-01-10T01:55:00.000Z" }]);
    expect(sentMessages.length).toBe(1);
    expect(sentMessages[0]).toMatchObject({
      type: "personal_reminder.deliver",
      reminderId: remId,
      workspaceId: user.personalWsId,
      ownerUserId: user.userId,
      occurrenceIso: "2027-01-10T01:55:00.000Z",
    });

    // Second tick before the consumer runs: still claimed, not re-enqueued.
    const tick2 = await enqueueDueReminders(env, new Date("2027-01-10T02:00:30.000Z"));
    expect(tick2.enqueued.length).toBe(0);
    expect(sentMessages.length).toBe(1);

    // Consumer processes the occurrence.
    const afterConsumer = await processReminderDelivery(env, sentMessages[0], new Date("2027-01-10T02:01:00.000Z"));
    expect(afterConsumer.status).toBe("processed");

    const deliveries = await db
      .select()
      .from(personalReminderDeliveries)
      .where(eq(personalReminderDeliveries.reminderId, remId));
    const byChannel = Object.fromEntries(deliveries.map((d) => [d.channel, d]));
    expect(byChannel.in_app.status).toBe("sent");
    expect(byChannel.in_app.sentAt).toBe("2027-01-10T02:01:00.000Z");
    expect(byChannel.browser.status).toBe("skipped");
    expect(byChannel.browser.lastError).toBe("browser_notifications_require_client_permission");
    expect(byChannel.browser.sentAt).toBeNull();
    expect(byChannel.email.status).toBe("skipped");
    expect(byChannel.email.lastError).toBe("email_provider_not_configured");
    expect(byChannel.email.sentAt).toBeNull();

    const reminderRows = await db
      .select()
      .from(personalReminders)
      .where(eq(personalReminders.id, remId));
    // One-off reminders stay "scheduled" with last_notified_at set.
    expect(reminderRows[0].status).toBe("scheduled");
    expect(reminderRows[0].lastNotifiedAt).toBe("2027-01-10T02:01:00.000Z");
    expect(reminderRows[0].remindAt).toBe("2027-01-10T01:55:00.000Z");

    // It must not fire again.
    const tick3 = await enqueueDueReminders(env, new Date("2027-01-10T02:05:00.000Z"));
    expect(tick3.dueCount).toBe(0);

    // Delivery ledger endpoint exposes honest statuses.
    const ledger = await api(env, user, "/api/personal/reminders/deliveries");
    expect(ledger.status).toBe(200);
    expect(ledger.json.deliveries.length).toBe(3);
    expect(ledger.json.deliveries.map((d: any) => d.channel).sort()).toEqual([
      "browser",
      "email",
      "in_app",
    ]);
  });

  it("handles recurring reminders by advancing in local time and skipping past missed occurrences", async () => {
    const { env, db, sentMessages } = createEnv();
    const user = await setupUser(env, "recurring@example.com", "Recurring Tester");

    const created = await api(env, user, "/api/personal/reminders", {
      method: "POST",
      body: {
        title: "Daily vitamins",
        remindAtLocal: "2027-01-10T09:00",
        timezone: "Asia/Manila",
        repeatRule: { frequency: "daily" },
      },
    });
    const id = created.json.reminder.id;

    // Simulate the reminder being processed 3 days late: next occurrence must be
    // in the future, not 3 stale occurrences in a row.
    const now = new Date("2027-01-13T02:00:00.000Z"); // Jan 13, 10:00 AM Manila
    const tick = await enqueueDueReminders(env, now);
    expect(tick.enqueued.length).toBe(1);
    const message = sentMessages[0];
    expect(message.occurrenceIso).toBe("2027-01-10T01:00:00.000Z");

    const processed = await processReminderDelivery(env, message, now);
    expect(processed.status).toBe("processed");

    const rows = await db.select().from(personalReminders).where(eq(personalReminders.id, id));
    // Next occurrence: Jan 14, 9:00 AM Manila = Jan 14, 01:00 UTC
    expect(rows[0].remindAt).toBe("2027-01-14T01:00:00.000Z");
    expect(rows[0].status).toBe("scheduled");
    expect(rows[0].lastNotifiedAt).toBe(now.toISOString());

    // Not due at Jan 13 10:00 AM anymore.
    const tick2 = await enqueueDueReminders(env, now);
    expect(tick2.dueCount).toBe(0);

    // Delivered channel dedupe: only in_app was enabled by default.
    const deliveries = await db
      .select()
      .from(personalReminderDeliveries)
      .where(eq(personalReminderDeliveries.reminderId, id));
    expect(deliveries.length).toBe(1);
    expect(deliveries[0].channel).toBe("in_app");
    expect(deliveries[0].status).toBe("sent");

    // Re-running the same queue message is idempotent.
    const duplicate = await processReminderDelivery(env, message, now);
    expect(duplicate.status).toBe("ignored");
    expect(duplicate.reason).toBe("reminder_changed_or_removed");
  });

  it("records failure honestly when enqueueing fails, does not advance the reminder, and retries later", async () => {
    const { env, db } = createEnv();
    const user = await setupUser(env, "queuefail@example.com", "Queue Failure Tester");
    const now = new Date("2027-02-01T02:00:00.000Z");

    const created = await api(env, user, "/api/personal/reminders", {
      method: "POST",
      body: { title: "Pay rent", remindAt: "2027-02-01T01:00:00.000Z" },
    });
    const id = created.json.reminder.id;

    const failingQueue = {
      send: vi.fn(async () => {
        throw new Error("queue unavailable");
      }),
    } as unknown as Queue<ReminderQueueMessage>;
    const failingEnv: Env = { ...env, SOLVIA_REMINDER_QUEUE: failingQueue };

    const tick = await enqueueDueReminders(failingEnv, now);
    expect(tick.queueFailures.length).toBe(1);
    expect(tick.enqueued.length).toBe(0);

    let reminderRows = await db.select().from(personalReminders).where(eq(personalReminders.id, id));
    expect(reminderRows[0].lastNotifiedAt).toBeNull();
    expect(reminderRows[0].remindAt).toBe("2027-02-01T01:00:00.000Z");

    let deliveries = await db
      .select()
      .from(personalReminderDeliveries)
      .where(eq(personalReminderDeliveries.reminderId, id));
    expect(deliveries.length).toBe(1);
    expect(deliveries[0].status).toBe("failed");
    expect(deliveries[0].lastError).toBe("queue_send_failed");
    expect(deliveries[0].attemptCount).toBe(1);

    // Failed ticks do not duplicate delivery rows.
    await enqueueDueReminders(failingEnv, now);
    deliveries = await db
      .select()
      .from(personalReminderDeliveries)
      .where(eq(personalReminderDeliveries.reminderId, id));
    expect(deliveries.length).toBe(1);
    expect(deliveries[0].attemptCount).toBe(2);

    // Recover with a working queue.
    const retry = await enqueueDueReminders(env, now);
    expect(retry.retried).toEqual([{ reminderId: id, occurrence: "2027-02-01T01:00:00.000Z" }]);
    deliveries = await db
      .select()
      .from(personalReminderDeliveries)
      .where(eq(personalReminderDeliveries.reminderId, id));
    expect(deliveries[0].status).toBe("queued");
    expect(deliveries[0].lastError).toBeNull();
    reminderRows = await db.select().from(personalReminders).where(eq(personalReminders.id, id));
    expect(reminderRows[0].lastNotifiedAt).toBeNull();
  });

  it("records a skipped delivery when no notification channels are enabled and advances the reminder", async () => {
    const { env, db } = createEnv();
    const user = await setupUser(env, "nochannels@example.com", "No Channels Tester");
    await api(env, user, "/api/personal/reminders/preferences", {
      method: "PATCH",
      body: { inAppEnabled: false, browserEnabled: false, emailEnabled: false },
    });
    const created = await api(env, user, "/api/personal/reminders", {
      method: "POST",
      body: { title: "Silent reminder", remindAt: "2027-03-01T01:00:00.000Z" },
    });
    const id = created.json.reminder.id;

    const now = new Date("2027-03-01T02:00:00.000Z");
    const tick = await enqueueDueReminders(env, now);
    expect(tick.dueCount).toBe(1);
    expect(tick.enqueued.length).toBe(0);
    expect(tick.alreadyProcessed.length).toBe(1);

    const deliveries = await db
      .select()
      .from(personalReminderDeliveries)
      .where(eq(personalReminderDeliveries.reminderId, id));
    expect(deliveries.length).toBe(1);
    expect(deliveries[0].status).toBe("skipped");
    expect(deliveries[0].lastError).toBe("no_channels_enabled");

    const rows = await db.select().from(personalReminders).where(eq(personalReminders.id, id));
    expect(rows[0].lastNotifiedAt).toBe(now.toISOString());
  });

  // ===========================================================================
  // Expenses
  // ===========================================================================
  it("supports expense CRUD with integer minor units, validation, filters and category totals", async () => {
    const { env } = createEnv();
    const user = await setupUser(env, "expenses@example.com", "Expense Tester");

    const food = await createExpense(env, user, {
      description: "Lunch with team",
      amount: "1,250.50",
      category: "Food",
      paymentMethod: "gcash",
      transactionDate: "2027-01-05",
      notes: "Team lunch",
    });
    expect(food.amountMinor).toBe(125050);
    expect(food.currency).toBe("PHP");
    expect(food.amount).toBeUndefined();
    expect(food.paymentMethod).toBe("gcash");

    const groceries = await createExpense(env, user, {
      description: "Weekly groceries",
      amountMinor: 32000,
      category: "Groceries",
      paymentMethod: "cash",
      transactionDate: "2027-01-06",
    });
    const transport = await createExpense(env, user, {
      description: "Grab ride to office",
      amount: 185.25,
      category: "Transportation",
      paymentMethod: "maya",
      transactionDate: "2027-01-07",
    });
    expect(transport.amountMinor).toBe(18525);

    // Out-of-month expense to verify filters
    const dec = await createExpense(env, user, {
      description: "December snack",
      amount: "99.99",
      category: "Food",
      transactionDate: "2026-12-30",
    });

    // Validation failures
    for (const body of [
      { description: "Zero", amount: "0", category: "Food", transactionDate: "2027-01-05" },
      { description: "Negative", amount: "-10", category: "Food", transactionDate: "2027-01-05" },
      { description: "Too precise", amount: "10.999", category: "Food", transactionDate: "2027-01-05" },
      { description: "Bad category", amount: "10", category: "Yacht", transactionDate: "2027-01-05" },
      { description: "Bad date", amount: "10", category: "Food", transactionDate: "2027-02-30" },
      { description: "Bad method", amount: "10", category: "Food", paymentMethod: "crypto", transactionDate: "2027-01-05" },
      { description: "", amount: "10", category: "Food", transactionDate: "2027-01-05" },
      { description: "Missing amount", category: "Food", transactionDate: "2027-01-05" },
    ]) {
      const res = await api(env, user, "/api/personal/expenses", { method: "POST", body });
      expect(res.status, JSON.stringify(body)).toBe(400);
    }

    // Month view + totals + breakdown
    const jan = await api(env, user, "/api/personal/expenses?month=2027-01");
    expect(jan.status).toBe(200);
    expect(jan.json.expenses.length).toBe(3);
    expect(jan.json.summary.totalMinor).toBe(125050 + 32000 + 18525);
    expect(jan.json.summary.count).toBe(3);
    expect(jan.json.summary.byCategory).toEqual([
      { category: "Food", totalMinor: 125050, count: 1 },
      { category: "Groceries", totalMinor: 32000, count: 1 },
      { category: "Transportation", totalMinor: 18525, count: 1 },
    ]);
    expect(jan.json.expenses.map((e: any) => e.id)).toEqual([transport.id, groceries.id, food.id]); // date_desc

    const summary = await api(env, user, "/api/personal/expenses/summary?month=2027-01");
    expect(summary.json.totalMinor).toBe(175575);
    expect(summary.json.categories.length).toBe(3);
    expect((await api(env, user, "/api/personal/expenses/summary?month=bad")).status).toBe(400);

    // Filters
    const foodFilter = await api(
      env,
      user,
      "/api/personal/expenses?category=Food&from=2027-01-01&to=2027-01-31"
    );
    expect(foodFilter.json.expenses.map((e: any) => e.id)).toEqual([food.id]);
    expect(foodFilter.json.summary.totalMinor).toBe(125050);

    const search = await api(env, user, "/api/personal/expenses?q=grab");
    expect(search.json.expenses.map((e: any) => e.id)).toEqual([transport.id]);

    const byAmount = await api(env, user, "/api/personal/expenses?sort=amount_desc");
    expect(byAmount.json.expenses[0].id).toBe(food.id);

    // Patch amount using string input and change category
    const patched = await api(env, user, `/api/personal/expenses/${groceries.id}`, {
      method: "PATCH",
      body: { amount: "350.75", category: "Food" },
    });
    expect(patched.status).toBe(200);
    expect(patched.json.expense.amountMinor).toBe(35075);
    expect(patched.json.expense.category).toBe("Food");
    const badPatch = await api(env, user, `/api/personal/expenses/${groceries.id}`, {
      method: "PATCH",
      body: { amountMinor: 12.5 },
    });
    expect(badPatch.status).toBe(400);

    // Soft delete removes from list/summary but row stays for audit
    const deleted = await api(env, user, `/api/personal/expenses/${dec.id}`, {
      method: "DELETE",
    });
    expect(deleted.status).toBe(200);
    expect((await api(env, user, `/api/personal/expenses/${dec.id}`)).status).toBe(404);
    const sotDeleted = await api(env, user, "/api/personal/expenses?q=snack");
    expect(sotDeleted.json.expenses.length).toBe(0);
    expect((await api(env, user, `/api/personal/expenses/${dec.id}`, { method: "DELETE" })).status).toBe(404);
  });

  // ===========================================================================
  // Budgets
  // ===========================================================================
  it("supports budgets with category limits, live progress, over-budget warnings, updates and deletion", async () => {
    const { env } = createEnv();
    const user = await setupUser(env, "budgets@example.com", "Budget Tester");

    const created = await api(env, user, "/api/personal/budgets", {
      method: "POST",
      body: {
        name: "January Budget",
        periodStart: "2027-01-01",
        periodEnd: "2027-01-31",
        totalLimitMinor: 200000, // ₱2,000
        categories: [
          { category: "Food", limitMinor: 80000 },
          { category: "Groceries", limitMinor: 60000 },
        ],
      },
    });
    expect(created.status).toBe(201);
    const budget = created.json.budget;
    expect(budget.progress).toMatchObject({
      totalLimitMinor: 200000,
      totalSpentMinor: 0,
      remainingMinor: 200000,
      overBudget: false,
      unallocatedMinor: 60000,
      allocatedMinor: 140000,
    });
    expect(budget.progress.categories).toHaveLength(2);

    // Validation
    const overAllocated = await api(env, user, "/api/personal/budgets", {
      method: "POST",
      body: {
        name: "Too much",
        periodStart: "2027-01-01",
        periodEnd: "2027-01-31",
        totalLimitMinor: 100000,
        categories: [
          { category: "Food", limitMinor: 80000 },
          { category: "Groceries", limitMinor: 40000 },
        ],
      },
    });
    expect(overAllocated.status).toBe(400);
    const dupCategory = await api(env, user, "/api/personal/budgets", {
      method: "POST",
      body: {
        name: "Dup",
        periodStart: "2027-01-01",
        periodEnd: "2027-01-31",
        totalLimitMinor: 100000,
        categories: [
          { category: "Food", limitMinor: 10000 },
          { category: "Food", limitMinor: 10000 },
        ],
      },
    });
    expect(dupCategory.status).toBe(400);
    const badPeriod = await api(env, user, "/api/personal/budgets", {
      method: "POST",
      body: {
        name: "Backwards",
        periodStart: "2027-01-31",
        periodEnd: "2027-01-01",
        totalLimitMinor: 100000,
      },
    });
    expect(badPeriod.status).toBe(400);
    const floatLimit = await api(env, user, "/api/personal/budgets", {
      method: "POST",
      body: {
        name: "Float",
        periodStart: "2027-01-01",
        periodEnd: "2027-01-31",
        totalLimitMinor: 1000.5,
      },
    });
    expect(floatLimit.status).toBe(400);

    // Spending within budget
    await createExpense(env, user, {
      description: "Lunch",
      amountMinor: 50000,
      category: "Food",
      transactionDate: "2027-01-10",
    });
    await createExpense(env, user, {
      description: "Market",
      amountMinor: 20000,
      category: "Groceries",
      transactionDate: "2027-01-11",
    });
    await createExpense(env, user, {
      description: "Not in period",
      amountMinor: 99900,
      category: "Food",
      transactionDate: "2027-02-01",
    });
    await createExpense(env, user, {
      description: "Entertainment without limit",
      amountMinor: 10000,
      category: "Entertainment",
      transactionDate: "2027-01-12",
    });

    const mid = await api(env, user, `/api/personal/budgets/${budget.id}`);
    expect(mid.status).toBe(200);
    expect(mid.json.budget.progress.totalSpentMinor).toBe(80000);
    expect(mid.json.budget.progress.remainingMinor).toBe(120000);
    expect(mid.json.budget.progress.percentUsed).toBe(40);
    expect(mid.json.budget.progress.overBudget).toBe(false);
    const foodProgress = mid.json.budget.progress.categories.find((c: any) => c.category === "Food");
    expect(foodProgress).toMatchObject({
      limitMinor: 80000,
      spentMinor: 50000,
      remainingMinor: 30000,
      percentUsed: 62.5,
      overAllocation: false,
    });
    expect(mid.json.budget.progress.spentWithoutCategoryLimit).toEqual([
      { category: "Entertainment", spentMinor: 10000 },
    ]);

    // Overspend a category AND the total budget
    await createExpense(env, user, {
      description: "Big dinner",
      amountMinor: 150000,
      category: "Food",
      transactionDate: "2027-01-15",
    });
    const over = await api(env, user, `/api/personal/budgets/${budget.id}`);
    expect(over.json.budget.progress.totalSpentMinor).toBe(230000);
    expect(over.json.budget.progress.remainingMinor).toBe(-30000);
    expect(over.json.budget.progress.overBudget).toBe(true);
    expect(over.json.budget.progress.percentUsed).toBe(115);
    const overFood = over.json.budget.progress.categories.find((c: any) => c.category === "Food");
    expect(overFood.overAllocation).toBe(true);
    expect(overFood.remainingMinor).toBe(-120000);

    // Update budget: limits + categories + name
    const patched = await api(env, user, `/api/personal/budgets/${budget.id}`, {
      method: "PATCH",
      body: {
        name: "January Budget (revised)",
        totalLimitMinor: 300000,
        categories: [
          { category: "Food", limitMinor: 180000 },
          { category: "Groceries", limitMinor: 70000 },
        ],
      },
    });
    expect(patched.status).toBe(200);
    expect(patched.json.budget.name).toBe("January Budget (revised)");
    expect(patched.json.budget.progress.overBudget).toBe(false);
    expect(patched.json.budget.progress.categories).toHaveLength(2);
    expect(patched.json.budget.progress.categories[0].category).toBe("Food");

    const invalidUpdate = await api(env, user, `/api/personal/budgets/${budget.id}`, {
      method: "PATCH",
      body: { categories: [{ category: "Food", limitMinor: 999999 }] },
    });
    expect(invalidUpdate.status).toBe(400);

    // List + trends (trailing 6 months ending with the current month in the user's timezone)
    await createExpense(env, user, {
      description: "Current month coffee",
      amountMinor: 12345,
      category: "Food",
      transactionDate: dateStringInTz(new Date(), "Asia/Manila"),
    });
    const list = await api(env, user, "/api/personal/budgets?includeTrends=true&status=active");
    expect(list.status).toBe(200);
    expect(list.json.budgets.length).toBe(1);
    expect(list.json.trends).toHaveLength(6);
    const currentMonth = dateStringInTz(new Date(), "Asia/Manila").slice(0, 7);
    expect(list.json.trends[list.json.trends.length - 1].month).toBe(currentMonth);
    expect(
      list.json.trends.some((t: any) => t.month === currentMonth && t.totalMinor >= 12345)
    ).toBe(true);
    // Months are chronological and each carries its category breakdown.
    const months = list.json.trends.map((t: any) => t.month);
    expect([...months].sort()).toEqual(months);
    for (const t of list.json.trends) {
      expect(Array.isArray(t.categories)).toBe(true);
      expect(typeof t.totalMinor).toBe("number");
    }

    // Delete
    const deleted = await api(env, user, `/api/personal/budgets/${budget.id}`, {
      method: "DELETE",
    });
    expect(deleted.status).toBe(200);
    expect((await api(env, user, `/api/personal/budgets/${budget.id}`)).status).toBe(404);
  });

  // ===========================================================================
  // Calendar & activities
  // ===========================================================================
  it("supports personal activities CRUD and a timezone-aware combined calendar feed", async () => {
    const { env } = createEnv();
    const user = await setupUser(env, "calendar@example.com", "Calendar Tester");

    // Activity at 9:00 AM Manila on Jan 15 = 01:00 UTC
    const created = await api(env, user, "/api/personal/activities", {
      method: "POST",
      body: {
        title: "Morning run",
        category: "Health",
        location: "UP Diliman",
        startsAtLocal: "2027-01-15T09:00",
        endsAtLocal: "2027-01-15T10:00",
        timezone: "Asia/Manila",
      },
    });
    expect(created.status).toBe(201);
    const activity = created.json.activity;
    expect(activity.startsAt).toBe("2027-01-15T01:00:00.000Z");
    expect(activity.endsAt).toBe("2027-01-15T02:00:00.000Z");
    expect(activity.allDay).toBe(false);

    // Late-night UTC event that falls on Jan 16 in Manila (07:30 AM)
    await api(env, user, "/api/personal/activities", {
      method: "POST",
      body: {
        title: "Early call",
        startsAt: "2027-01-15T23:30:00.000Z",
        timezone: "Asia/Manila",
      },
    });

    const badOrder = await api(env, user, "/api/personal/activities", {
      method: "POST",
      body: {
        title: "Bad",
        startsAt: "2027-01-15T02:00:00.000Z",
        endsAt: "2027-01-15T01:00:00.000Z",
      },
    });
    expect(badOrder.status).toBe(400);

    // Task deadline + reminder in the calendar range
    const task = await createTask(env, user, {
      title: "Submit permit",
      dueAt: "2027-01-15T06:00:00.000Z",
    });
    await api(env, user, "/api/personal/reminders", {
      method: "POST",
      body: { title: "Pay water bill", remindAt: "2027-01-16T01:00:00.000Z" },
    });

    const jan15 = await api(env, user, "/api/personal/calendar?from=2027-01-15&to=2027-01-15");
    expect(jan15.status).toBe(200);
    expect(jan15.json.timezone).toBe("Asia/Manila");
    // The 23:30Z activity is Jan 16 in Manila, so it must NOT be in Jan 15.
    expect(jan15.json.events.map((e: any) => e.title)).toEqual(["Morning run", "Submit permit"]);
    expect(jan15.json.events[0]).toMatchObject({ kind: "activity", category: "Health" });

    const jan16 = await api(env, user, "/api/personal/calendar?from=2027-01-16&to=2027-01-16");
    expect(jan16.json.events.map((e: any) => e.title).sort()).toEqual(["Early call", "Pay water bill"]);
    const kinds = jan16.json.events.map((e: any) => e.kind).sort();
    expect(kinds).toEqual(["activity", "reminder"]);

    // Week range covers all
    const week = await api(env, user, "/api/personal/calendar?from=2027-01-11&to=2027-01-17");
    expect(week.json.events.length).toBe(4);
    // Sorted ascending by startAt
    const times = week.json.events.map((e: any) => e.startAt);
    expect([...times].sort()).toEqual(times);

    const missingRange = await api(env, user, "/api/personal/calendar");
    expect(missingRange.status).toBe(400);

    // Activity update + delete
    const patched = await api(env, user, `/api/personal/activities/${activity.id}`, {
      method: "PATCH",
      body: { title: "Long run", allDay: true, endsAtLocal: "2027-01-15T11:00" },
    });
    expect(patched.status).toBe(200);
    expect(patched.json.activity.title).toBe("Long run");
    expect(patched.json.activity.allDay).toBe(true);
    expect(patched.json.activity.endsAt).toBe("2027-01-15T03:00:00.000Z");

    const deleted = await api(env, user, `/api/personal/activities/${activity.id}`, {
      method: "DELETE",
    });
    expect(deleted.status).toBe(200);
    expect((await api(env, user, `/api/personal/activities/${activity.id}`)).status).toBe(404);
    expect((await api(env, user, `/api/personal/activities/${task.id}`)).status).toBe(404);
  });

  // ===========================================================================
  // AI action proposals (draft → review → approve / cancel)
  // ===========================================================================
  it("drafts AI proposals without saving, then executes only after explicit approval (idempotent)", async () => {
    const { env } = createEnv();
    const user = await setupUser(env, "proposals@example.com", "Proposal Tester");

    const propose = await api(env, user, "/api/personal/actions/propose", {
      method: "POST",
      body: {
        message: "Remind me to pay the Meralco bill tomorrow at 9 AM",
        language: "auto",
        timezone: "Asia/Manila",
      },
    });
    expect(propose.status).toBe(201);
    expect(propose.json.type).toBe("proposal");
    expect(propose.json.proposal.status).toBe("pending");
    expect(propose.json.proposal.toolName).toBe("create_personal_reminder");
    expect(propose.json.assumptions).toEqual([]);
    const proposalId = propose.json.proposal.id;

    // Nothing saved yet.
    const beforeReminders = await api(env, user, "/api/personal/reminders?view=all");
    expect(beforeReminders.json.reminders.length).toBe(0);

    const pending = await api(env, user, "/api/personal/actions?status=pending");
    expect(pending.json.proposals.map((p: any) => p.id)).toEqual([proposalId]);

    const approved = await api(env, user, `/api/personal/actions/${proposalId}/approve`, {
      method: "POST",
      body: {},
    });
    expect(approved.status).toBe(200);
    expect(approved.json.proposal.status).toBe("approved");
    expect(approved.json.resource.type).toBe("reminder");
    expect(approved.json.resource.record.title).toBe("Pay the Meralco bill");
    expect(approved.json.resource.record.remindAt).toMatch(/T01:00:00\.000Z$/);
    expect(approved.json.proposal.resultResourceId).toBe(approved.json.resource.id);

    const afterReminders = await api(env, user, "/api/personal/reminders?view=all");
    expect(afterReminders.json.reminders.length).toBe(1);
    expect(afterReminders.json.reminders[0].id).toBe(approved.json.resource.id);

    // Re-approval is rejected and does not create a duplicate.
    const reapprove = await api(env, user, `/api/personal/actions/${proposalId}/approve`, {
      method: "POST",
      body: {},
    });
    expect(reapprove.status).toBe(409);
    expect(reapprove.json.code).toBe("PROPOSAL_ALREADY_RESOLVED");
    const stillOne = await api(env, user, "/api/personal/reminders?view=all");
    expect(stillOne.json.reminders.length).toBe(1);

    // Cancel flow: nothing gets created.
    const taskProposal = await api(env, user, "/api/personal/actions/propose", {
      method: "POST",
      body: { message: "Add task: Buy printer ink", language: "en", timezone: "Asia/Manila" },
    });
    expect(taskProposal.status).toBe(201);
    const tp = taskProposal.json.proposal;
    expect(tp.payload.dueAt).toBeNull();
    const cancelled = await api(env, user, `/api/personal/actions/${tp.id}/cancel`, {
      method: "POST",
    });
    expect(cancelled.status).toBe(200);
    expect(cancelled.json.proposal.status).toBe("cancelled");
    const approveCancelled = await api(env, user, `/api/personal/actions/${tp.id}/approve`, {
      method: "POST",
      body: {},
    });
    expect(approveCancelled.status).toBe(409);
    const tasksEmpty = await api(env, user, "/api/personal/tasks");
    expect(tasksEmpty.json.tasks.length).toBe(0);

    // Edited payload at approval time is validated and merged.
    const editProposal = await api(env, user, "/api/personal/actions/propose", {
      method: "POST",
      body: { message: "Add task: Submit requirements", language: "en", timezone: "Asia/Manila" },
    });
    const ep = editProposal.json.proposal;
    const edited = await api(env, user, `/api/personal/actions/${ep.id}/approve`, {
      method: "POST",
      body: { payload: { dueAt: "2027-01-20T02:00:00.000Z", priority: "high", category: "Work" } },
    });
    expect(edited.status).toBe(200);
    expect(edited.json.resource.record).toMatchObject({
      title: "Submit requirements",
      priority: "high",
      category: "Work",
      dueAt: "2027-01-20T02:00:00.000Z",
    });

    // Invalid edited payload is rejected without executing the tool.
    const editProposal2 = await api(env, user, "/api/personal/actions/propose", {
      method: "POST",
      body: { message: "Add task: Another task", language: "en" },
    });
    const badEdit = await api(
      env,
      user,
      `/api/personal/actions/${editProposal2.json.proposal.id}/approve`,
      { method: "POST", body: { payload: { dueAt: "tomorrow-ish" } } }
    );
    expect(badEdit.status).toBe(400);
    expect(badEdit.json.code).toBe("VALIDATION_ERROR");
    const stillPending = await api(
      env,
      user,
      `/api/personal/actions/${editProposal2.json.proposal.id}`
    );
    expect(stillPending.json.proposal.status).toBe("pending");
  });

  it("returns clarification instead of guessing, and handles Filipino/Taglish expense proposals", async () => {
    const { env, db } = createEnv();
    const user = await setupUser(env, "clarify@example.com", "Clarification Tester");

    const clarify = await api(env, user, "/api/personal/actions/propose", {
      method: "POST",
      body: { message: "Remind me to submit the form", language: "en" },
    });
    expect(clarify.status).toBe(200);
    expect(clarify.json.type).toBe("clarification");
    expect(clarify.json.question).toMatch(/when/i);
    const proposalsAfterClarify = await db.select().from(assistantActionProposals);
    expect(proposalsAfterClarify.length).toBe(0);

    const ambiguousDate = await api(env, user, "/api/personal/actions/propose", {
      method: "POST",
      body: { message: "Remind me to renew permit on 03/04/2027 at 10 AM", language: "en" },
    });
    expect(ambiguousDate.json.type).toBe("clarification");
    expect(ambiguousDate.json.question).toMatch(/03\/04\/2027/);

    const noAction = await api(env, user, "/api/personal/actions/propose", {
      method: "POST",
      body: { message: "Hello there", language: "en" },
    });
    expect(noAction.status).toBe(200);
    expect(noAction.json.type).toBe("no_action");

    const empty = await api(env, user, "/api/personal/actions/propose", {
      method: "POST",
      body: { message: "   ", language: "en" },
    });
    expect(empty.status).toBe(400);

    // Filipino expense proposal → approve → integer minor units stored.
    const fil = await api(env, user, "/api/personal/actions/propose", {
      method: "POST",
      body: { message: "Nagastos ako ng 320 sa groceries kahapon", message_language: "fil" },
    });
    expect(fil.status).toBe(201);
    expect(fil.json.proposal.toolName).toBe("create_personal_expense");
    expect(fil.json.proposal.language).toBe("fil");
    expect(fil.json.proposal.payload).toMatchObject({
      amountMinor: 32000,
      category: "Groceries",
      paymentMethod: "other",
    });
    const approved = await api(env, user, `/api/personal/actions/${fil.json.proposal.id}/approve`, {
      method: "POST",
      body: {},
    });
    expect(approved.status).toBe(200);
    expect(approved.json.resource.record.amountMinor).toBe(32000);
    // The missing payment method was flagged as an assumption, in the proposal's language (Filipino).
    expect(fil.json.assumptions.join(" ")).toMatch(/paraan ng pagbabayad/i);
    const expenses = await api(env, user, "/api/personal/expenses");
    expect(expenses.json.expenses.length).toBe(1);
    expect(expenses.json.expenses[0].amountMinor).toBe(32000);
  });

  it("rejects AI-invented invalid payloads and unknown tools, and blocks unapproved tool execution", async () => {
    const { env, db } = createEnv();
    const user = await setupUser(env, "invalidtools@example.com", "Invalid Tool Tester");
    const nowIso = new Date().toISOString();

    // Simulate a model returning an invalid expense payload.
    await db.insert(assistantActionProposals).values({
      id: "prop-invalid-amount",
      workspaceId: user.personalWsId,
      ownerUserId: user.userId,
      toolName: "create_personal_expense",
      payloadJson: JSON.stringify({
        description: "Bad expense",
        amountMinor: -500,
        category: "Food",
        transactionDate: "2027-01-01",
      }),
      summary: "Invalid",
      language: "en",
      source: "assistant",
      status: "pending",
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    const badApprove = await api(env, user, "/api/personal/actions/prop-invalid-amount/approve", {
      method: "POST",
      body: {},
    });
    expect(badApprove.status).toBe(400);
    expect(badApprove.json.code).toBe("VALIDATION_ERROR");
    const notCreated = await api(env, user, "/api/personal/expenses");
    expect(notCreated.json.expenses.length).toBe(0);
    const stillPending = await db
      .select()
      .from(assistantActionProposals)
      .where(eq(assistantActionProposals.id, "prop-invalid-amount"));
    expect(stillPending[0].status).toBe("pending");

    // A tool outside the whitelist cannot even be persisted: the schema CHECK constraint
    // rejects it (defense in depth below the application guard).
    await expect(
      db.insert(assistantActionProposals).values({
        id: "prop-unknown-tool",
        workspaceId: user.personalWsId,
        ownerUserId: user.userId,
        toolName: "delete_all_records",
        payloadJson: JSON.stringify({}),
        summary: "Nope",
        language: "en",
        source: "assistant",
        status: "pending",
        createdAt: nowIso,
        updatedAt: nowIso,
      })
    ).rejects.toThrow(/CHECK constraint|tool_name/i);

    // Even if such a row somehow existed, the executor refuses tools outside the whitelist.
    const unknownTool = await executePersonalTool(
      db,
      "delete_all_records",
      {},
      { workspaceId: user.personalWsId, ownerUserId: user.userId, approved: true }
    );
    expect(unknownTool.ok).toBe(false);
    if (!unknownTool.ok) expect(unknownTool.code).toBe("UNSUPPORTED_TOOL");
    expect((await api(env, user, "/api/personal/actions/nope/approve", { method: "POST", body: {} })).status).toBe(404);

    // Direct tool execution without the approved flag is refused.
    const direct = await executePersonalTool(
      db,
      "create_personal_task",
      { title: "Sneaky task", priority: "medium", status: "pending", category: "Other" },
      { workspaceId: user.personalWsId, ownerUserId: user.userId, approved: false }
    );
    expect(direct.ok).toBe(false);
    if (!direct.ok) expect(direct.code).toBe("UNAUTHORIZED_TOOL");
    const sneaky = await db.select().from(personalTasks);
    expect(sneaky.length).toBe(0);

    // Unknown proposals return 404
    expect((await api(env, user, "/api/personal/actions/nope/approve", { method: "POST", body: {} })).status).toBe(404);
    expect((await api(env, user, "/api/personal/actions/prop-invalid-amount/cancel", { method: "POST" })).status).toBe(200);
  });

  // ===========================================================================
  // Document intelligence → Personal Desk proposals
  // ===========================================================================
  it("proposes expense/reminder/task from a reviewed personal document with separate approvals", async () => {
    const { env, db } = createEnv();
    const user = await setupUser(env, "docs@example.com", "Document Tester");

    const nowIso = new Date().toISOString();
    await db.insert(documents).values({
      id: "doc-bill-1",
      workspaceId: user.personalWsId,
      uploadedBy: user.userId,
      ownerUserId: user.userId,
      fileName: "meralco-jan.pdf",
      originalFilename: "Meralco January Bill.pdf",
      r2Key: `personal/${user.personalWsId}/doc-bill-1.pdf`,
      mimeType: "application/pdf",
      sizeBytes: 12345,
      category: "bills_utilities",
      documentType: "bill",
      processingStatus: "completed",
      pageCount: 1,
      language: "en",
      extractedSummary: "Meralco electricity bill for January.",
      isDemoExtraction: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    await db.insert(documentExtractions).values({
      id: "ext-1",
      documentId: "doc-bill-1",
      workspaceId: user.personalWsId,
      extractionVersion: 1,
      extractedDataJson: JSON.stringify({
        fields: {
          issuer_name: { value: "Meralco", confidence: 0.95, needs_review: false },
          amount_due: { value: "1,234.50", confidence: 0.9, needs_review: false },
          due_date: { value: "2027-02-15", confidence: 0.9, needs_review: false },
          transaction_date: { value: "2027-01-20", confidence: 0.8, needs_review: false },
        },
      }),
      summary: "Meralco electricity bill for January.",
      language: "en",
      reviewStatus: "confirmed",
      isDemoExtraction: true,
      warningsJson: "[]",
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    // Document without extractable amount/due date → skipped with reasons
    await db.insert(documents).values({
      id: "doc-note-1",
      workspaceId: user.personalWsId,
      uploadedBy: user.userId,
      ownerUserId: user.userId,
      fileName: "note.pdf",
      originalFilename: "note.pdf",
      r2Key: `personal/${user.personalWsId}/doc-note-1.pdf`,
      mimeType: "application/pdf",
      sizeBytes: 1000,
      category: "personal_records",
      documentType: "general_document",
      processingStatus: "completed",
      pageCount: 1,
      language: "en",
      isDemoExtraction: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    const list = await api(env, user, "/api/personal/documents");
    expect(list.status).toBe(200);
    expect(list.json.documents.length).toBe(2);
    const bill = list.json.documents.find((d: any) => d.id === "doc-bill-1");
    expect(bill.suggestion).toMatchObject({
      issuer: "Meralco",
      amountDueMinor: 123450,
      dueDate: "2027-02-15",
      transactionDate: "2027-01-20",
      isDemoExtraction: true,
    });

    const suggestion = await api(env, user, "/api/personal/documents/doc-bill-1/suggestion");
    expect(suggestion.status).toBe(200);
    expect(suggestion.json.suggestion.amountDueMinor).toBe(123450);

    // No records exist prior to approval.
    expect((await api(env, user, "/api/personal/expenses")).json.expenses.length).toBe(0);
    expect((await api(env, user, "/api/personal/reminders?view=all")).json.reminders.length).toBe(0);
    expect((await api(env, user, "/api/personal/tasks?view=all")).json.tasks.length).toBe(0);

    const proposed = await api(env, user, "/api/personal/documents/doc-bill-1/proposals", {
      method: "POST",
      body: { types: ["expense", "reminder", "task"], timezone: "Asia/Manila" },
    });
    expect(proposed.status).toBe(201);
    expect(proposed.json.proposals.length).toBe(3);

    expect(proposed.json.skipped).toEqual([]);
    for (const p of proposed.json.proposals) {
      expect(p.status).toBe("pending");
      expect(p.source).toBe("document");
      expect(p.sourceDocumentId).toBe("doc-bill-1");
      // Expense and reminder records can reference an approved document; tasks have no attachment column.
      if (p.toolName !== "create_personal_task") {
        expect(p.payload.documentId).toBe("doc-bill-1");
      }
    }
    // Still nothing saved.
    expect((await api(env, user, "/api/personal/expenses")).json.expenses.length).toBe(0);

    const expenseProp = proposed.json.proposals.find((p: any) => p.toolName === "create_personal_expense");
    const reminderProp = proposed.json.proposals.find((p: any) => p.toolName === "create_personal_reminder");
    const taskProp = proposed.json.proposals.find((p: any) => p.toolName === "create_personal_task");

    expect(expenseProp.payload).toMatchObject({
      amountMinor: 123450,
      category: "Utilities",
      transactionDate: "2027-01-20",
      paymentMethod: "other",
    });
    expect(reminderProp.payload.remindAt).toBe("2027-02-15T01:00:00.000Z"); // 9:00 AM Manila
    expect(taskProp.payload).toMatchObject({ category: "Bills", priority: "high" });

    // Approve only the expense first: the other two remain pending.
    const approvedExpense = await api(
      env,
      user,
      `/api/personal/actions/${expenseProp.id}/approve`,
      { method: "POST", body: {} }
    );
    expect(approvedExpense.status).toBe(200);
    expect(approvedExpense.json.resource.record).toMatchObject({
      amountMinor: 123450,
      documentId: "doc-bill-1",
      category: "Utilities",
    });
    expect((await api(env, user, "/api/personal/expenses")).json.expenses.length).toBe(1);
    expect((await api(env, user, "/api/personal/reminders?view=all")).json.reminders.length).toBe(0);

    const approvedReminder = await api(
      env,
      user,
      `/api/personal/actions/${reminderProp.id}/approve`,
      { method: "POST", body: {} }
    );
    expect(approvedReminder.status).toBe(200);
    expect(approvedReminder.json.resource.record.remindAt).toBe("2027-02-15T01:00:00.000Z");
    expect(approvedReminder.json.resource.record.documentId).toBe("doc-bill-1");

    const approvedTask = await api(env, user, `/api/personal/actions/${taskProp.id}/approve`, {
      method: "POST",
      body: {},
    });
    expect(approvedTask.status).toBe(200);
    expect(approvedTask.json.resource.record.title).toEqual(expect.stringContaining("Meralco"));

    // Document with missing figures → skipped entries, task still possible.
    const noteProps = await api(env, user, "/api/personal/documents/doc-note-1/proposals", {
      method: "POST",
      body: { types: ["expense", "reminder", "task"] },
    });
    expect(noteProps.status).toBe(201);
    expect(noteProps.json.proposals.length).toBe(1);
    expect(noteProps.json.proposals[0].toolName).toBe("create_personal_task");
    expect(noteProps.json.skipped.map((s: any) => s.type).sort()).toEqual(["expense", "reminder"]);

    // Unknown / foreign document
    expect((await api(env, user, "/api/personal/documents/nope/suggestion")).status).toBe(404);
    expect(
      (
        await api(env, user, "/api/personal/documents/nope/proposals", {
          method: "POST",
          body: { types: ["expense"] },
        })
      ).status
    ).toBe(404);

    // Referencing a document from another workspace is rejected on direct create.
    const userB = await setupUser(env, "docs-b@example.com", "Other Doc Tester", "B Biz");
    const crossDoc = await api(env, userB, "/api/personal/expenses", {
      method: "POST",
      body: {
        description: "Stolen doc ref",
        amountMinor: 1000,
        category: "Other",
        transactionDate: "2027-01-05",
        documentId: "doc-bill-1",
      },
    });
    expect(crossDoc.status).toBe(400);
    expect(crossDoc.json.error).toMatch(/document/i);
    // And User B cannot see User A's document suggestions.
    expect((await api(env, userB, "/api/personal/documents/doc-bill-1/suggestion")).status).toBe(404);
    expect((await api(env, userB, "/api/personal/documents")).json.documents.length).toBe(0);
  });

  // ===========================================================================
  // Insights
  // ===========================================================================
  it("computes daily and weekly insights from the user's own records only and persists on generate", async () => {
    const { env, db } = createEnv();
    const user = await setupUser(env, "insights@example.com", "Insights Tester");

    const manilaNow = new Date();
    const today = dateStringInTz(manilaNow, "Asia/Manila");
    const yesterday = addDaysToDateString(today, -1);
    const tomorrow = addDaysToDateString(today, 1);
    const week = weekRangeOfDateString(today);
    const month = today.slice(0, 7);
    const mRange = monthRangeOfMonthString(month);

    // Seed deterministic records anchored to "today" in Manila.
    await createTask(env, user, {
      title: "Today task A",
      dueAt: localDateTimeToUtcIso(today, "10:00", "Asia/Manila"),
      status: "pending",
    });
    await createTask(env, user, {
      title: "Today task B (done)",
      dueAt: localDateTimeToUtcIso(today, "11:00", "Asia/Manila"),
      status: "completed",
    });
    await createTask(env, user, {
      title: "Tomorrow task",
      dueAt: localDateTimeToUtcIso(tomorrow, "09:00", "Asia/Manila"),
      status: "pending",
    });
    await api(env, user, "/api/personal/reminders", {
      method: "POST",
      body: { title: "Today reminder", remindAt: localDateTimeToUtcIso(today, "23:00", "Asia/Manila") },
    });
    await createExpense(env, user, {
      description: "Lunch",
      amountMinor: 25000,
      category: "Food",
      transactionDate: today,
    });
    await createExpense(env, user, {
      description: "Groceries",
      amountMinor: 20000,
      category: "Groceries",
      transactionDate: today,
    });
    await createExpense(env, user, {
      description: "Yesterday expense",
      amountMinor: 9900,
      category: "Food",
      transactionDate: yesterday,
    });
    const budget = await api(env, user, "/api/personal/budgets", {
      method: "POST",
      body: {
        name: `${month} Budget`,
        periodStart: mRange.start,
        periodEnd: mRange.end,
        totalLimitMinor: 500000,
        categories: [{ category: "Food", limitMinor: 300000 }],
      },
    });
    expect(budget.status).toBe(201);

    // Daily insight BEFORE generating: computed live from records, not persisted.
    const daily = await api(
      env,
      user,
      `/api/personal/insights/daily?date=${today}&language=en`
    );
    expect(daily.status).toBe(200);
    const d = daily.json.insight;
    expect(d).toMatchObject({
      kind: "daily",
      periodStart: today,
      periodEnd: today,
      language: "en",
      generated: false,
      provider: "records_only",
      isDemo: true,
      generatedAt: null,
    });
    expect(d.snapshot.tasksScheduled.count).toBe(2);
    expect(d.snapshot.tasksCompleted.count).toBe(1);
    expect(d.snapshot.remindersUpcoming.count).toBe(1);
    expect(d.snapshot.expenses.totalMinor).toBe(45000);
    expect(d.snapshot.expenses.count).toBe(2);
    // The monthly budget covers the whole month: today's ₱450.00 plus yesterday's ₱99.00.
    expect(d.snapshot.budgets[0]).toMatchObject({
      spentMinor: 54900,
      totalLimitMinor: 500000,
      remainingMinor: 445100,
      overBudget: false,
    });
    expect(d.summaryText).toContain(formatPeso(45000));
    expect(d.summaryText).toContain("Tasks scheduled: 2");
    expect(d.summaryText).toContain("Completed tasks: 1");
    expect(d.summaryText).toContain("Upcoming reminders: 1");
    // No stray peso amounts that aren't real.
    expect(d.summaryText).not.toContain("₱999");
    expect((await db.select().from(personalInsights)).length).toBe(0);

    // Weekly insight is anchored on the Monday–Sunday week containing the date.
    const weekly = await api(
      env,
      user,
      `/api/personal/insights/weekly?date=${today}&language=fil`
    );
    expect(weekly.status).toBe(200);
    const w = weekly.json.insight;
    expect(w.kind).toBe("weekly");
    expect(w.periodStart).toBe(week.start);
    expect(w.periodEnd).toBe(week.end);
    expect(w.language).toBe("fil");
    expect(w.snapshot.tasksCompleted.count).toBeGreaterThanOrEqual(1);
    expect(w.snapshot.remainingTasks.count).toBe(2);
    expect(w.snapshot.spending.count).toBeGreaterThanOrEqual(2);
    expect(w.snapshot.budgetProgress.length).toBe(1);
    expect(w.summaryText).toContain("Lingguhang buod");
    // Week-to-date spending includes today's ₱450.00 and, when yesterday falls in the same
    // Monday–Sunday week, yesterday's ₱99.00 as well.
    const expectedWeekMinor = yesterday >= week.start ? 54900 : 45000;
    expect(w.snapshot.spending.totalMinor).toBe(expectedWeekMinor);
    expect(w.summaryText).toContain(formatPeso(expectedWeekMinor));

    // Generate daily (demo mode — deterministic, clearly labeled, usage recorded).
    const generated = await api(env, user, "/api/personal/insights/generate", {
      method: "POST",
      body: { kind: "daily", date: today, language: "en" },
    });
    expect(generated.status).toBe(201);
    expect(generated.json.generation).toMatchObject({
      usedLiveModel: false,
      provider: "demo",
      model: "solvia-deterministic-v1",
      isDemo: true,
      usageRecorded: true,
    });
    expect(generated.json.generation.fallbackReason).toMatch(/demo/i);
    expect(generated.json.insight.generated).toBe(true);
    expect(generated.json.insight.generationCount).toBe(1);
    expect(generated.json.insight.summaryText).toBe(d.summaryText);

    const usageRows = await db
      .select()
      .from(aiUsage)
      .where(eq(aiUsage.workspaceId, user.personalWsId));
    expect(usageRows.length).toBe(1);
    expect(usageRows[0]).toMatchObject({
      userId: user.userId,
      provider: "demo_insights",
      isDemo: true,
      requestStatus: "completed",
      estimatedCostUsd: 0,
    });

    const stored = await api(env, user, `/api/personal/insights/daily?date=${today}&language=en`);
    expect(stored.json.insight.generated).toBe(true);
    expect(stored.json.insight.provider).toBe("demo");
    expect(stored.json.insight.generationCount).toBe(1);
    expect(stored.json.insight.summaryText).toBe(d.summaryText);

    // Regenerate: allowed, increments generation count and records a second usage row.
    const regenerated = await api(env, user, "/api/personal/insights/generate", {
      method: "POST",
      body: { kind: "daily", date: today, language: "en" },
    });
    expect(regenerated.status).toBe(201);
    expect(regenerated.json.insight.generationCount).toBe(2);
    const storedAgain = await api(env, user, `/api/personal/insights/daily?date=${today}&language=en`);
    expect(storedAgain.json.insight.generationCount).toBe(2);
    expect((await db.select().from(aiUsage)).length).toBe(2);
    expect((await db.select().from(personalInsights)).length).toBe(1);

    // Invalid inputs
    expect((await api(env, user, "/api/personal/insights/daily?date=bad")).status).toBe(400);
    expect(
      (
        await api(env, user, "/api/personal/insights/generate", {
          method: "POST",
          body: { kind: "monthly" },
        })
      ).status
    ).toBe(400);
  });

  it("falls back to the deterministic summary when Workers AI invents figures, and accepts verified live output", async () => {
    const { env, db } = createEnv();
    const user = await setupUser(env, "liveinsights@example.com", "Live Insight Tester");
    const today = dateStringInTz(new Date(), "Asia/Manila");
    await createExpense(env, user, {
      description: "Lunch",
      amountMinor: 45000,
      category: "Food",
      transactionDate: today,
    });

    const ctx = { workspaceId: user.personalWsId, ownerUserId: user.userId, currency: "PHP" };

    // 1. Workers AI invents a peso amount → rejected, deterministic fallback used.
    const badAI = {
      run: vi.fn().mockResolvedValue({ response: "Great news! You only spent ₱999.00 today — amazing!" }),
    } as unknown as Ai;
    const badEnv: Env = {
      ...env,
      AI: badAI,
      AI_MODE: "live",
      AI_PROVIDER: "workers_ai",
    };
    const r1 = await generateInsight(db, badEnv, ctx, {
      kind: "daily",
      date: today,
      language: "en",
      timezone: "Asia/Manila",
      now: new Date(),
    });
    expect(r1.generation).toMatchObject({
      usedLiveModel: false,
      provider: "demo",
      model: "solvia-deterministic-v1",
      isDemo: true,
      usageRecorded: true,
    });
    expect(r1.generation.fallbackReason).toMatch(/unverified amount/i);
    expect(r1.insight.summaryText).toContain(formatPeso(45000));
    expect(r1.insight.summaryText).not.toContain("₱999.00");

    // 2. Workers AI returns a narrative whose figures match the snapshot → accepted, non-demo.
    const goodAI = {
      run: vi.fn().mockResolvedValue({
        response:
          "Daily summary: you recorded ₱450.00 across 2 entries today. Tasks scheduled: 0. No reminders.",
      }),
    } as unknown as Ai;
    const goodEnv: Env = { ...env, AI: goodAI, AI_MODE: "live", AI_PROVIDER: "workers_ai" };
    const r2 = await generateInsight(db, goodEnv, ctx, {
      kind: "daily",
      date: today,
      language: "en",
      timezone: "Asia/Manila",
      now: new Date(),
    });
    expect(r2.generation.usedLiveModel).toBe(true);
    expect(r2.generation).toMatchObject({ provider: "workers_ai", isDemo: false, fallbackReason: null });
    expect(r2.insight.summaryText).toContain("₱450.00");
    expect(r2.insight.provider).toBe("workers_ai");
    expect(r2.insight.isDemo).toBe(false);

    // 3. Workers AI throws → graceful fallback, no crash.
    const throwingAI = {
      run: vi.fn().mockRejectedValue(new Error("GPU unavailable")),
    } as unknown as Ai;
    const throwEnv: Env = { ...env, AI: throwingAI, AI_MODE: "live", AI_PROVIDER: "workers_ai" };
    const r3 = await generateInsight(db, throwEnv, ctx, {
      kind: "weekly",
      date: today,
      language: "en",
      timezone: "Asia/Manila",
      now: new Date(),
    });
    expect(r3.generation.usedLiveModel).toBe(false);
    expect(r3.generation.fallbackReason).toMatch(/failed/i);
    expect(r3.insight.isDemo).toBe(true);

    // All three generations recorded usage rows.
    const usageRows = await db.select().from(aiUsage).where(eq(aiUsage.workspaceId, user.personalWsId));
    expect(usageRows.length).toBe(3);
    expect(usageRows.some((u) => u.isDemo === false && u.provider === "workers_ai")).toBe(true);
    expect(usageRows.filter((u) => u.requestStatus === "failed").length).toBe(2);
  });

  // ===========================================================================
  // Overview
  // ===========================================================================
  it("returns a Personal Desk overview built from the user's own records", async () => {
    const { env } = createEnv();
    const user = await setupUser(env, "overview@example.com", "Overview Tester");
    const today = dateStringInTz(new Date(), "Asia/Manila");

    const empty = await api(env, user, "/api/personal/overview");
    expect(empty.status).toBe(200);
    expect(empty.json.overview.cards.tasksDueToday).toBe(0);
    expect(empty.json.overview.cards.monthlyExpenses.totalMinor).toBe(0);
    expect(empty.json.overview.cards.upcomingReminders).toEqual({ count: 0, overdue: 0 });

    await createTask(env, user, {
      title: "Due today",
      dueAt: localDateTimeToUtcIso(today, "15:00", "Asia/Manila"),
    });
    await createExpense(env, user, {
      description: "Coffee",
      amountMinor: 18000,
      category: "Food",
      transactionDate: today,
    });
    await api(env, user, "/api/personal/reminders", {
      method: "POST",
      body: { title: "Soon reminder", remindAt: new Date(Date.now() + 86_400_000).toISOString() },
    });
    await api(env, user, "/api/personal/budgets", {
      method: "POST",
      body: {
        name: "Current month",
        periodStart: monthRangeOfMonthString(today.slice(0, 7)).start,
        periodEnd: monthRangeOfMonthString(today.slice(0, 7)).end,
        totalLimitMinor: 1000000,
      },
    });

    const filled = await api(env, user, "/api/personal/overview");
    expect(filled.json.overview.today).toBe(today);
    expect(filled.json.overview.cards.tasksDueToday).toBe(1);
    expect(filled.json.overview.cards.monthlyExpenses.totalMinor).toBe(18000);
    expect(filled.json.overview.cards.upcomingReminders.count).toBe(1);
    expect(filled.json.overview.todayTasks[0].title).toBe("Due today");
    expect(filled.json.overview.recentExpenses.length).toBe(1);
    expect(filled.json.overview.budgets.length).toBe(1);
    expect(filled.json.overview.budgets[0].progress.totalSpentMinor).toBe(18000);
    expect(filled.json.overview.monthCategoryBreakdown[0]).toMatchObject({
      category: "Food",
      totalMinor: 18000,
    });
  });

  // ===========================================================================
  // Security: authentication, workspace type, ownership, cross-tenant isolation
  // ===========================================================================
  it("requires authentication for every Personal Desk endpoint", async () => {
    const { env } = createEnv();
    const user = await setupUser(env, "authcheck@example.com", "Auth Checker");
    const task = await createTask(env, user, { title: "Private task" });

    const endpoints: Array<[string, string, unknown?]> = [
      ["GET", "/api/personal/overview"],
      ["GET", "/api/personal/tasks"],
      ["POST", "/api/personal/tasks", { title: "x" }],
      ["GET", `/api/personal/tasks/${task.id}`],
      ["PATCH", `/api/personal/tasks/${task.id}`, { title: "hacked" }],
      ["DELETE", `/api/personal/tasks/${task.id}`],
      ["GET", "/api/personal/reminders"],
      ["POST", "/api/personal/reminders", { title: "x", remindAt: "2027-01-01T00:00:00.000Z" }],
      ["GET", "/api/personal/reminders/preferences"],
      ["PATCH", "/api/personal/reminders/preferences", { inAppEnabled: false }],
      ["GET", "/api/personal/reminders/deliveries"],
      ["GET", "/api/personal/expenses"],
      ["POST", "/api/personal/expenses", { description: "x", amount: "10", category: "Food", transactionDate: todayForTest() }],
      ["GET", "/api/personal/expenses/summary?month=2027-01"],
      ["GET", "/api/personal/budgets"],
      ["POST", "/api/personal/budgets", { name: "x" }],
      ["GET", "/api/personal/calendar?from=2027-01-01&to=2027-01-31"],
      ["POST", "/api/personal/activities", { title: "x", startsAt: "2027-01-01T00:00:00.000Z" }],
      ["POST", "/api/personal/actions/propose", { message: "Add task: x" }],
      ["GET", "/api/personal/actions"],
      ["GET", "/api/personal/documents"],
      ["GET", "/api/personal/insights/daily"],
      ["GET", "/api/personal/insights/weekly"],
      ["POST", "/api/personal/insights/generate", { kind: "daily" }],
    ];

    for (const [method, path, body] of endpoints) {
      const res = await api(env, null, path, { method, body });
      expect(res.status, `${method} ${path}`).toBe(401);
    }
    // The unauthenticated PATCH must not have changed anything.
    const fresh = await api(env, user, `/api/personal/tasks/${task.id}`);
    expect(fresh.json.task.title).toBe("Private task");
  });

  it("blocks Business Desk access and never crosses workspace type boundaries", async () => {
    const { env, db } = createEnv();
    const user = await setupUser(env, "bizblock@example.com", "Biz Block Tester");

    const task = await createTask(env, user, {
      title: "Personal only task",
      dueAt: "2027-01-15T02:00:00.000Z",
    });
    const expense = await createExpense(env, user, {
      description: "Personal expense",
      amountMinor: 5000,
      category: "Food",
      transactionDate: "2027-01-05",
    });
    const reminder = await api(env, user, "/api/personal/reminders", {
      method: "POST",
      body: { title: "Personal reminder", remindAt: "2027-01-15T02:00:00.000Z" },
    });
    const budget = await api(env, user, "/api/personal/budgets", {
      method: "POST",
      body: {
        name: "Personal budget",
        periodStart: "2027-01-01",
        periodEnd: "2027-01-31",
        totalLimitMinor: 100000,
      },
    });

    const bizRequests: Array<[string, string, unknown?]> = [
      ["GET", "/api/personal/tasks"],
      ["POST", "/api/personal/tasks", { title: "Should fail" }],
      ["GET", `/api/personal/tasks/${task.id}`],
      ["PATCH", `/api/personal/tasks/${task.id}`, { title: "Should fail" }],
      ["GET", "/api/personal/expenses"],
      ["GET", `/api/personal/expenses/${expense.id}`],
      ["GET", "/api/personal/reminders?view=all"],
      ["GET", `/api/personal/reminders/${reminder.json.reminder.id}`],
      ["GET", "/api/personal/budgets"],
      ["GET", `/api/personal/budgets/${budget.json.budget.id}`],
      ["GET", "/api/personal/overview"],
      ["GET", "/api/personal/insights/daily"],
      ["POST", "/api/personal/actions/propose", { message: "Add task: sneaky" }],
      ["GET", "/api/personal/documents"],
      ["GET", "/api/personal/calendar?from=2027-01-01&to=2027-01-31"],
    ];
    for (const [method, path, body] of bizRequests) {
      const res = await api(env, user, path, { method, body, workspaceId: user.businessWsId });
      expect(res.status, `${method} ${path} with business workspace`).toBe(403);
    }

    // Records untouched
    const taskStill = await api(env, user, `/api/personal/tasks/${task.id}`);
    expect(taskStill.json.task.title).toBe("Personal only task");
    // Make sure the business workspace still contains no personal data tables (all queries are workspace scoped)
    const rowsInBiz = await db
      .select()
      .from(personalTasks)
      .where(eq(personalTasks.workspaceId, user.businessWsId));
    expect(rowsInBiz.length).toBe(0);
    const expInBiz = await db
      .select()
      .from(personalExpenses)
      .where(eq(personalExpenses.workspaceId, user.businessWsId));
    expect(expInBiz.length).toBe(0);
    // Client-provided workspaceId in body is ignored: task goes to the caller's own verified personal workspace.
    const injected = await api(env, user, "/api/personal/tasks", {
      method: "POST",
      body: {
        title: "Body injection attempt",
        workspaceId: user.businessWsId,
        ownerUserId: "someone-else",
      },
    });
    expect(injected.status).toBe(201);
    expect(injected.json.task.workspaceId).toBe(user.personalWsId);
    const ownerCheck = await db
      .select()
      .from(personalTasks)
      .where(eq(personalTasks.id, injected.json.task.id));
    expect(ownerCheck[0].ownerUserId).toBe(user.userId);
  });

  it("enforces strict cross-user isolation across resources, documents, proposals, insights and overview", async () => {
    const { env, db } = createEnv();
    const alice = await setupUser(env, "alice.p4@example.com", "Alice", "Alice Biz");
    const bob = await setupUser(env, "bob.p4@example.com", "Bob", "Bob Biz");

    const aliceTask = await createTask(env, alice, {
      title: "Alice secret task",
      dueAt: "2027-01-15T02:00:00.000Z",
    });
    const aliceExpense = await createExpense(env, alice, {
      description: "Alice secret expense",
      amountMinor: 123456,
      category: "Shopping",
      transactionDate: "2027-01-05",
    });
    const aliceReminderRes = await api(env, alice, "/api/personal/reminders", {
      method: "POST",
      body: { title: "Alice secret reminder", remindAt: "2027-01-15T02:00:00.000Z" },
    });
    const aliceReminder = aliceReminderRes.json.reminder;
    const aliceBudgetRes = await api(env, alice, "/api/personal/budgets", {
      method: "POST",
      body: {
        name: "Alice secret budget",
        periodStart: "2027-01-01",
        periodEnd: "2027-01-31",
        totalLimitMinor: 500000,
      },
    });
    const aliceBudget = aliceBudgetRes.json.budget;
    const aliceActivityRes = await api(env, alice, "/api/personal/activities", {
      method: "POST",
      body: { title: "Alice secret activity", startsAt: "2027-01-15T02:00:00.000Z" },
    });
    const aliceActivity = aliceActivityRes.json.activity;
    const aliceProposalRes = await api(env, alice, "/api/personal/actions/propose", {
      method: "POST",
      body: { message: "Add task: Alice pending proposal", language: "en" },
    });
    const aliceProposal = aliceProposalRes.json.proposal;

    const nowIso = new Date().toISOString();
    await db.insert(documents).values({
      id: "doc-alice",
      workspaceId: alice.personalWsId,
      uploadedBy: alice.userId,
      ownerUserId: alice.userId,
      fileName: "alice-receipt.pdf",
      originalFilename: "alice-receipt.pdf",
      r2Key: `personal/${alice.personalWsId}/alice-receipt.pdf`,
      mimeType: "application/pdf",
      sizeBytes: 500,
      category: "receipts",
      documentType: "receipt",
      processingStatus: "completed",
      pageCount: 1,
      language: "en",
      isDemoExtraction: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    await db.insert(documentExtractions).values({
      id: "ext-alice",
      documentId: "doc-alice",
      workspaceId: alice.personalWsId,
      extractionVersion: 1,
      extractedDataJson: JSON.stringify({
        fields: { total: { value: "500.00" }, issuer_name: { value: "Shop" } },
      }),
      language: "en",
      reviewStatus: "confirmed",
      isDemoExtraction: true,
      warningsJson: "[]",
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    // Bob cannot read or mutate Alice's records by ID.
    const attacks: Array<[string, string, unknown?]> = [
      ["GET", `/api/personal/tasks/${aliceTask.id}`],
      ["PATCH", `/api/personal/tasks/${aliceTask.id}`, { title: "Bob was here" }],
      ["DELETE", `/api/personal/tasks/${aliceTask.id}`],
      ["GET", `/api/personal/expenses/${aliceExpense.id}`],
      ["PATCH", `/api/personal/expenses/${aliceExpense.id}`, { amountMinor: 1 }],
      ["DELETE", `/api/personal/expenses/${aliceExpense.id}`],
      ["GET", `/api/personal/reminders/${aliceReminder.id}`],
      ["PATCH", `/api/personal/reminders/${aliceReminder.id}`, { title: "Bob was here" }],
      ["POST", `/api/personal/reminders/${aliceReminder.id}/complete`],
      ["DELETE", `/api/personal/reminders/${aliceReminder.id}`],
      ["GET", `/api/personal/budgets/${aliceBudget.id}`],
      ["PATCH", `/api/personal/budgets/${aliceBudget.id}`, { name: "Bob was here" }],
      ["DELETE", `/api/personal/budgets/${aliceBudget.id}`],
      ["GET", `/api/personal/activities/${aliceActivity.id}`],
      ["PATCH", `/api/personal/activities/${aliceActivity.id}`, { title: "Bob was here" }],
      ["DELETE", `/api/personal/activities/${aliceActivity.id}`],
      ["GET", `/api/personal/actions/${aliceProposal.id}`],
      ["POST", `/api/personal/actions/${aliceProposal.id}/approve`, {}],
      ["POST", `/api/personal/actions/${aliceProposal.id}/cancel`],
      ["GET", "/api/personal/documents/doc-alice/suggestion"],
      ["POST", "/api/personal/documents/doc-alice/proposals", { types: ["expense"] }],
    ];
    for (const [method, path, body] of attacks) {
      const res = await api(env, bob, path, { method, body });
      expect(res.status, `Bob ${method} ${path}`).toBe(404);
    }

    // Bob passing Alice's workspace ID is rejected outright (no membership).
    for (const path of [
      "/api/personal/tasks",
      "/api/personal/expenses",
      "/api/personal/reminders?view=all",
      "/api/personal/budgets",
      "/api/personal/insights/daily",
      "/api/personal/overview",
    ]) {
      const res = await api(env, bob, path, { workspaceId: alice.personalWsId });
      expect(res.status, `${path} with Alice workspace`).toBe(403);
    }

    // Alice's records are unchanged.
    const aliceTaskAfter = await api(env, alice, `/api/personal/tasks/${aliceTask.id}`);
    expect(aliceTaskAfter.json.task.title).toBe("Alice secret task");
    const aliceExpenseAfter = await api(env, alice, `/api/personal/expenses/${aliceExpense.id}`);
    expect(aliceExpenseAfter.json.expense.amountMinor).toBe(123456);
    const aliceProposalAfter = await api(
      env,
      alice,
      `/api/personal/actions/${aliceProposal.id}`
    );
    expect(aliceProposalAfter.json.proposal.status).toBe("pending");

    // Bob's own lists and insights contain nothing from Alice.
    const bobTasks = await api(env, bob, "/api/personal/tasks");
    expect(bobTasks.json.tasks.length).toBe(0);
    const bobExpenses = await api(env, bob, "/api/personal/expenses");
    expect(bobExpenses.json.expenses.length).toBe(0);
    expect(bobExpenses.json.summary.totalMinor).toBe(0);
    const bobReminders = await api(env, bob, "/api/personal/reminders?view=all");
    expect(bobReminders.json.reminders.length).toBe(0);
    const bobBudgets = await api(env, bob, "/api/personal/budgets");
    expect(bobBudgets.json.budgets.length).toBe(0);
    const bobCalendar = await api(
      env,
      bob,
      "/api/personal/calendar?from=2027-01-01&to=2027-01-31"
    );
    expect(bobCalendar.json.events.length).toBe(0);
    const bobOverview = await api(env, bob, "/api/personal/overview");
    expect(bobOverview.json.overview.cards.tasksDueToday).toBe(0);
    expect(bobOverview.json.overview.cards.monthlyExpenses.totalMinor).toBe(0);
    const bobDaily = await api(env, bob, "/api/personal/insights/daily?language=en");
    expect(bobDaily.json.insight.snapshot.expenses.totalMinor).toBe(0);
    expect(bobDaily.json.insight.summaryText).toContain("Recorded expenses: none recorded");
    expect(bobDaily.json.insight.summaryText).not.toContain("Alice");
    const bobDocuments = await api(env, bob, "/api/personal/documents");
    expect(bobDocuments.json.documents.length).toBe(0);
    const bobDeliveries = await api(env, bob, "/api/personal/reminders/deliveries");
    expect(bobDeliveries.json.deliveries.length).toBe(0);

    // Bob cannot create records into Alice's workspace via body injection either.
    const inject = await api(env, bob, "/api/personal/expenses", {
      method: "POST",
      body: {
        description: "Injected",
        amountMinor: 100,
        category: "Other",
        transactionDate: "2027-01-05",
        workspaceId: alice.personalWsId,
        ownerUserId: alice.userId,
      },
    });
    expect(inject.status).toBe(201);
    const injectedRows = await db
      .select()
      .from(personalExpenses)
      .where(eq(personalExpenses.id, inject.json.expense.id));
    expect(injectedRows[0].workspaceId).toBe(bob.personalWsId);
    expect(injectedRows[0].ownerUserId).toBe(bob.userId);

    // Random/nonexistent workspace is rejected.
    const randomWs = await api(env, bob, "/api/personal/tasks", {
      workspaceId: "11111111-1111-4111-8111-111111111111",
    });
    expect(randomWs.status).toBe(403);
  });

  it("keeps the legacy workspaces personal-expenses endpoint compatible with integer minor units", async () => {
    const { env } = createEnv();
    const user = await setupUser(env, "legacyexpense@example.com", "Legacy Expense Tester");

    const created = await api(env, user, `/api/workspaces/${user.personalWsId}/personal-expenses`, {
      method: "POST",
      body: {
        description: "Legacy lunch",
        amount: 199.5,
        category: "Food",
        expenseDate: "2027-01-08",
      },
    });
    expect(created.status).toBe(201);
    expect(created.json.amountMinor).toBe(19950);

    const legacyList = await api(env, user, `/api/workspaces/${user.personalWsId}/personal-expenses`, {
      workspaceId: null,
    });
    expect(legacyList.status).toBe(200);
    expect(legacyList.json.expenses.length).toBe(1);
    expect(legacyList.json.expenses[0]).toMatchObject({
      description: "Legacy lunch",
      amount: 199.5,
      amountMinor: 19950,
      category: "Food",
      expenseDate: "2027-01-08",
      transactionDate: "2027-01-08",
    });

    // Same record is visible through the new Phase 4 API with integer minor units.
    const modern = await api(env, user, "/api/personal/expenses");
    expect(modern.json.expenses.length).toBe(1);
    expect(modern.json.expenses[0].amountMinor).toBe(19950);

    const invalid = await api(env, user, `/api/workspaces/${user.personalWsId}/personal-expenses`, {
      method: "POST",
      body: {
        description: "Bad amount",
        amount: -5,
        category: "Food",
        expenseDate: "2027-01-08",
      },
    });
    expect(invalid.status).toBeGreaterThanOrEqual(400);
  });

  it("runs the scheduled handler end-to-end and routes reminder queue messages correctly", async () => {
    const { env, sentMessages } = createEnv();
    const user = await setupUser(env, "scheduled@example.com", "Scheduled Tester");
    const dueTime = new Date(Date.now() - 60_000).toISOString();
    await api(env, user, "/api/personal/reminders", {
      method: "POST",
      body: { title: "Scheduled reminder", remindAt: dueTime },
    });

    const worker = (await import("../../worker/index")).default;
    expect(typeof worker.scheduled).toBe("function");
    expect(typeof worker.queue).toBe("function");

    // Invoke scheduled handler with a scheduledTime slightly in the future so the reminder is due.
    const scheduledFn = worker.scheduled as (
      controller: { scheduledTime: number; cron: string; noRetry: () => void },
      env: Env
    ) => Promise<void>;
    await scheduledFn(
      { scheduledTime: Date.now() + 1000, cron: "* * * * *", noRetry: () => undefined },
      env
    );
    expect(sentMessages.length).toBe(1);
    expect(sentMessages[0].type).toBe("personal_reminder.deliver");

    // Invoke the queue handler (consumer routing for reminder messages).
    const acked: string[] = [];
    const retried: string[] = [];
    const batch = {
      queue: "solvia-reminder-delivery-dev",
      messages: [
        {
          id: "msg-1",
          timestamp: new Date(),
          attempts: 1,
          body: sentMessages[0],
          ack: () => acked.push("msg-1"),
          retry: () => retried.push("msg-1"),
        },
      ],
    };
    const queueFn = worker.queue as (batch: unknown, env: Env) => Promise<void>;
    await queueFn(batch, env);
    expect(acked).toEqual(["msg-1"]);
    expect(retried).toEqual([]);

    // Reminder was stamped as notified.
    const reminders = await api(env, user, "/api/personal/reminders?view=all");
    expect(reminders.json.reminders[0].lastNotifiedAt).toBeTruthy();
  });
});

function formatPeso(minor: number): string {
  const whole = Math.floor(Math.abs(minor) / 100).toLocaleString("en-US");
  const cents = String(Math.abs(minor) % 100).padStart(2, "0");
  return `₱${whole}.${cents}`;
}

function todayForTest(): string {
  return dateStringInTz(new Date(), "Asia/Manila");
}
