// Phase 4 — Personal Life Management API (`/api/personal/*`).
//
// Security model for every route:
//   1. requireAuthMiddleware authenticates the Better Auth session (or explicit
//      demo header in development DEMO_MODE).
//   2. The target workspace is resolved server-side, then verified with
//      authorizeWorkspaceAccess(..., { requiredType: "personal" }). Clients can
//      never act on a Business Desk or on a workspace they don't belong to.
//   3. Every query filters by BOTH workspace_id and owner_user_id (taken from
//      the session, never from the request body).
//   4. AI cannot write records: it only creates pending proposals, which are
//      executed by whitelisted tools after explicit approval.

import { Hono, type Context } from "hono";
import { and, asc, desc, eq, gte, inArray, isNull, like, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { Env } from "../../../worker-configuration";
import {
  documents,
  personalActivities,
  personalBudgets,
  personalBudgetCategories,
  personalExpenses,
  personalReminders,
  personalTasks,
  profiles,
  schema,
  workspaceMembers,
  workspaces,
} from "../../../worker/db/schema";
import {
  requireAuthMiddleware,
  type AuthVariables,
} from "../middleware/auth-middleware";
import { AuthorizationError, authorizeWorkspaceAccess } from "../../../worker/lib/auth-guard";
import { ensureDemoSeeded } from "../../../worker/db/seed-demo";
import {
  activityCreateSchema,
  activityUpdateSchema,
  budgetCreateSchema,
  budgetListQuerySchema,
  budgetUpdateSchema,
  calendarQuerySchema,
  documentProposalSchema,
  expenseCreateSchema,
  expenseListQuerySchema,
  expenseUpdateSchema,
  insightGenerateSchema,
  insightQuerySchema,
  proposalApproveSchema,
  proposalCreateSchema,
  proposalListQuerySchema,
  reminderCreateSchema,
  reminderListQuerySchema,
  reminderPreferencesSchema,
  reminderUpdateSchema,
  resolveExpenseAmountMinor,
  taskCreateSchema,
  taskListQuerySchema,
  taskUpdateSchema,
} from "./validation";
import {
  serializeActivity,
  serializeExpense,
  serializeProposal,
  serializeReminder,
  serializeTask,
} from "./serialize";
import {
  buildBudgetTrends,
  buildOverview,
  getBudgetWithProgress,
  getCalendarEvents,
  getExpenseTotalsByCategory,
  listBudgetsWithProgress,
} from "./queries";
import {
  getReminderPreferences,
  listDeliveriesForOwner,
  upsertReminderPreferences,
} from "./reminder-service";
import { parsePersonalAction } from "./nl-actions";
import {
  approveProposal,
  cancelProposal,
  createDocumentProposals,
  createProposal,
  getDocumentSuggestion,
  getOwnedProposal,
  listProposals,
  writeAudit,
} from "./proposals";
import { generateInsight, readInsightView } from "./insights";
import { isPersonalDocumentOwned } from "./document-access";
import type { LanguageCode } from "@/types/domain";
import type { PersonalToolName } from "@/lib/personal/constants";
import {
  dateStringInTz,
  isValidTimeZone,
  localInputToUtcIso,
  normalizeTimeZone,
  startOfDayUtcIso,
  endOfDayExclusiveUtcIso,
} from "@/lib/personal/timezone";
import { serializeRepeatRule } from "@/lib/personal/recurrence";

export const personalRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

personalRoutes.use("*", requireAuthMiddleware);

type PersonalHonoContext = Context<{ Bindings: Env; Variables: AuthVariables }>;

interface PersonalRequestContext {
  db: ReturnType<typeof drizzle<typeof schema>>;
  workspaceId: string;
  ownerUserId: string;
  timezone: string;
  currency: string;
  language: LanguageCode;
  env: Env;
}

function validationError(c: PersonalHonoContext, error: { flatten: () => unknown }) {
  return c.json({ error: "Please check the highlighted fields.", details: error.flatten() }, 400);
}

/**
 * Resolves and authorizes the caller's Personal Desk.
 * Accepts an optional `workspaceId` query param or `X-Workspace-Id` header; when
 * omitted, the caller's first active personal workspace is used. Either way the
 * server verifies membership + workspace type. Business workspaces are rejected.
 */
async function resolvePersonalContext(c: PersonalHonoContext): Promise<PersonalRequestContext> {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  // In development Demo Mode, make sure the seeded demo user + Personal Desk exist
  // even if the first demo request is a Personal Desk API call.
  if (authUser.isDemo) await ensureDemoSeeded(db);

  let requestedWsId = c.req.query("workspaceId") || c.req.header("x-workspace-id") || null;
  if (!requestedWsId) {
    const rows = await db
      .select({ workspaceId: workspaces.id })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .where(
        and(
          eq(workspaceMembers.userId, authUser.id),
          eq(workspaces.type, "personal"),
          isNull(workspaces.deletedAt)
        )
      )
      .orderBy(asc(workspaces.createdAt))
      .limit(1);
    requestedWsId = rows[0]?.workspaceId ?? null;
  }
  if (!requestedWsId) {
    throw new AuthorizationError(403, "No Personal Desk workspace is available for this account.");
  }

  const wsCtx = await authorizeWorkspaceAccess(db, authUser, requestedWsId, {
    requiredType: "personal",
  });

  const profileRows = await db
    .select({
      timezone: profiles.timezone,
      currency: profiles.currency,
      preferredLanguage: profiles.preferredLanguage,
    })
    .from(profiles)
    .where(eq(profiles.id, authUser.id))
    .limit(1);
  const profile = profileRows[0];
  const headerTz = c.req.header("x-timezone");

  const timezone = normalizeTimeZone(
    (isValidTimeZone(headerTz) ? headerTz : undefined) ??
      c.req.query("timezone") ??
      profile?.timezone ??
      c.env.DEFAULT_TIMEZONE
  );
  const currency = profile?.currency || c.env.DEFAULT_CURRENCY || "PHP";
  const language = (profile?.preferredLanguage as LanguageCode) || "en";

  return {
    db,
    workspaceId: wsCtx.workspaceId,
    ownerUserId: authUser.id,
    timezone,
    currency,
    language,
    env: c.env,
  };
}

function _parseList<T extends { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { flatten: () => unknown } } }>(
  schema: T,
  input: unknown
): { ok: true; data: T } | { ok: false; error: { flatten: () => unknown } } {
  const result = schema.safeParse(input);
  if (result.success) return { ok: true, data: result.data };
  return { ok: false, error: result.error };
}

// =============================================================================
// Overview (dashboard)
// =============================================================================
personalRoutes.get("/overview", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const now = new Date();
  const overview = await buildOverview(
    ctx.db,
    { workspaceId: ctx.workspaceId, ownerUserId: ctx.ownerUserId, currency: ctx.currency },
    now,
    ctx.timezone
  );
  const deliveries = await listDeliveriesForOwner(ctx.db, ctx.workspaceId, ctx.ownerUserId, 10);
  return c.json({ overview: { ...overview, recentDeliveries: deliveries } });
});

// =============================================================================
// Tasks
// =============================================================================
personalRoutes.get("/tasks", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const parsed = taskListQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return validationError(c, parsed.error);
  const q = parsed.data;
  const now = new Date();
  const today = q.date ?? dateStringInTz(now, ctx.timezone);
  const todayStart = startOfDayUtcIso(today, ctx.timezone);
  const tomorrowStart = endOfDayExclusiveUtcIso(today, ctx.timezone);

  const conditions: SQL[] = [
    eq(personalTasks.workspaceId, ctx.workspaceId),
    eq(personalTasks.ownerUserId, ctx.ownerUserId),
  ];

  if (q.view === "today") {
    conditions.push(gte(personalTasks.dueAt, todayStart));
    conditions.push(lt(personalTasks.dueAt, tomorrowStart));
    conditions.push(inArray(personalTasks.status, ["pending", "in_progress", "completed"]));
  } else if (q.view === "upcoming") {
    conditions.push(gte(personalTasks.dueAt, tomorrowStart));
    conditions.push(inArray(personalTasks.status, ["pending", "in_progress"]));
  } else if (q.view === "completed") {
    conditions.push(eq(personalTasks.status, "completed"));
  } else {
    // "all": hide archived unless explicitly requested via status filter
    if (!q.status) conditions.push(inArray(personalTasks.status, ["pending", "in_progress", "completed"]));
  }

  if (q.status) {
    if (q.status === "open") {
      conditions.push(inArray(personalTasks.status, ["pending", "in_progress"]));
    } else {
      conditions.push(eq(personalTasks.status, q.status));
    }
  }
  if (q.priority) conditions.push(eq(personalTasks.priority, q.priority));
  if (q.category) conditions.push(eq(personalTasks.category, q.category));
  if (q.q) {
    const term = `%${q.q.replace(/[%_]/g, "")}%`;
    conditions.push(
      or(like(personalTasks.title, term), like(personalTasks.description, term)) ?? sqlAlwaysTrue()
    );
  }

  const orderBy = (() => {
    switch (q.sort) {
      case "due_desc":
        return [desc(personalTasks.dueAt), desc(personalTasks.createdAt)];
      case "created_desc":
        return [desc(personalTasks.createdAt)];
      case "created_asc":
        return [asc(personalTasks.createdAt)];
      case "title_asc":
        return [asc(personalTasks.title)];
      case "priority_desc":
        return [
          // urgent > high > medium > low
          sql`CASE ${personalTasks.priority} WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END`,
          asc(personalTasks.dueAt),
        ];
      case "due_asc":
      default:
        // Tasks with no due date go last.
        return [sql`CASE WHEN ${personalTasks.dueAt} IS NULL THEN 1 ELSE 0 END`, asc(personalTasks.dueAt), desc(personalTasks.createdAt)];
    }
  })();

  const rows = await ctx.db
    .select()
    .from(personalTasks)
    .where(and(...conditions))
    .orderBy(...orderBy)
    .limit(q.limit)
    .offset(q.offset);

  return c.json({
    tasks: rows.map(serializeTask),
    view: q.view,
    today,
    timezone: ctx.timezone,
  });
});

personalRoutes.post("/tasks", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const body = await c.req.json().catch(() => ({}));
  const parsed = taskCreateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const d = parsed.data;
  const nowIso = new Date().toISOString();
  const row = {
    id: crypto.randomUUID(),
    workspaceId: ctx.workspaceId,
    ownerUserId: ctx.ownerUserId,
    title: d.title,
    description: d.description ?? null,
    category: d.category,
    priority: d.priority,
    status: d.status,
    dueAt: d.dueAt ? new Date(d.dueAt).toISOString() : null,
    completedAt: d.status === "completed" ? nowIso : null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await ctx.db.insert(personalTasks).values(row);
  await writeAudit(ctx.db, {
    userId: ctx.ownerUserId,
    workspaceId: ctx.workspaceId,
    action: "personal_task.created",
    resourceType: "task",
    resourceId: row.id,
  });
  return c.json({ task: serializeTask(row) }, 201);
});

async function loadOwnedTask(ctx: PersonalRequestContext, id: string) {
  const rows = await ctx.db
    .select()
    .from(personalTasks)
    .where(
      and(
        eq(personalTasks.id, id),
        eq(personalTasks.workspaceId, ctx.workspaceId),
        eq(personalTasks.ownerUserId, ctx.ownerUserId)
      )
    )
    .limit(1);
  return rows[0] ?? null;
}

personalRoutes.get("/tasks/:id", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const task = await loadOwnedTask(ctx, c.req.param("id"));
  if (!task) return c.json({ error: "Task not found." }, 404);
  return c.json({ task: serializeTask(task) });
});

personalRoutes.patch("/tasks/:id", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const existing = await loadOwnedTask(ctx, c.req.param("id"));
  if (!existing) return c.json({ error: "Task not found." }, 404);
  const body = await c.req.json().catch(() => ({}));
  const parsed = taskUpdateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const d = parsed.data;
  const nowIso = new Date().toISOString();

  const nextStatus = d.status ?? existing.status;
  let completedAt = existing.completedAt;
  if (nextStatus === "completed" && existing.status !== "completed") {
    completedAt = nowIso;
  } else if (nextStatus !== "completed") {
    completedAt = null;
  }

  const updates: Partial<typeof personalTasks.$inferInsert> = {
    updatedAt: nowIso,
    completedAt,
  };
  if (d.title !== undefined) updates.title = d.title;
  if (d.description !== undefined) updates.description = d.description;
  if (d.category !== undefined) updates.category = d.category;
  if (d.priority !== undefined) updates.priority = d.priority;
  if (d.status !== undefined) updates.status = d.status;
  if (d.dueAt !== undefined) updates.dueAt = d.dueAt ? new Date(d.dueAt).toISOString() : null;

  const updated = await ctx.db
    .update(personalTasks)
    .set(updates)
    .where(
      and(
        eq(personalTasks.id, existing.id),
        eq(personalTasks.workspaceId, ctx.workspaceId),
        eq(personalTasks.ownerUserId, ctx.ownerUserId)
      )
    )
    .returning();
  return c.json({ task: serializeTask(updated[0]) });
});

personalRoutes.delete("/tasks/:id", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const existing = await loadOwnedTask(ctx, c.req.param("id"));
  if (!existing) return c.json({ error: "Task not found." }, 404);
  await ctx.db
    .delete(personalTasks)
    .where(
      and(
        eq(personalTasks.id, existing.id),
        eq(personalTasks.workspaceId, ctx.workspaceId),
        eq(personalTasks.ownerUserId, ctx.ownerUserId)
      )
    );
  return c.json({ deleted: true, id: existing.id });
});

// =============================================================================
// Reminders
// =============================================================================
personalRoutes.get("/reminders", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const parsed = reminderListQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return validationError(c, parsed.error);
  const q = parsed.data;
  const nowIso = new Date().toISOString();

  const conditions: SQL[] = [
    eq(personalReminders.workspaceId, ctx.workspaceId),
    eq(personalReminders.ownerUserId, ctx.ownerUserId),
  ];
  if (q.view === "upcoming") {
    conditions.push(eq(personalReminders.status, "scheduled"));
    conditions.push(gte(personalReminders.remindAt, nowIso));
  } else if (q.view === "completed") {
    conditions.push(eq(personalReminders.status, "completed"));
  }
  if (q.from) conditions.push(gte(personalReminders.remindAt, new Date(q.from).toISOString()));
  if (q.to) conditions.push(lte(personalReminders.remindAt, new Date(q.to).toISOString()));
  if (q.q) {
    const term = `%${q.q.replace(/[%_]/g, "")}%`;
    conditions.push(
      or(like(personalReminders.title, term), like(personalReminders.description, term)) ??
        sqlAlwaysTrue()
    );
  }

  const rows = await ctx.db
    .select()
    .from(personalReminders)
    .where(and(...conditions))
    .orderBy(asc(personalReminders.remindAt))
    .limit(200);

  const preferences = await getReminderPreferences(ctx.db, ctx.workspaceId, ctx.ownerUserId);
  return c.json({
    reminders: rows.map(serializeReminder),
    reminderPreferences: {
      inAppEnabled: preferences.inAppEnabled,
      browserEnabled: preferences.browserEnabled,
      emailEnabled: preferences.emailEnabled,
    },
    timezone: ctx.timezone,
    now: nowIso,
  });
});

personalRoutes.get("/reminders/preferences", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const preferences = await getReminderPreferences(ctx.db, ctx.workspaceId, ctx.ownerUserId);
  return c.json({
    reminderPreferences: {
      inAppEnabled: preferences.inAppEnabled,
      browserEnabled: preferences.browserEnabled,
      emailEnabled: preferences.emailEnabled,
    },
    deliveryCapabilities: {
      inApp: "available",
      browser: "requires_browser_permission_and_open_app",
      email: ctx.env.EMAIL_PROVIDER_API_KEY && ctx.env.EMAIL_FROM ? "configured" : "not_configured",
    },
  });
});

personalRoutes.patch("/reminders/preferences", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const body = await c.req.json().catch(() => ({}));
  const parsed = reminderPreferencesSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const saved = await upsertReminderPreferences(
    ctx.db,
    ctx.workspaceId,
    ctx.ownerUserId,
    parsed.data
  );
  return c.json({ reminderPreferences: saved });
});

personalRoutes.get("/reminders/deliveries", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const deliveries = await listDeliveriesForOwner(ctx.db, ctx.workspaceId, ctx.ownerUserId, 50);
  return c.json({ deliveries });
});

personalRoutes.post("/reminders", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const body = await c.req.json().catch(() => ({}));
  const parsed = reminderCreateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const d = parsed.data;
  const tz = d.timezone ?? ctx.timezone;

  let remindAt: string;
  if (d.remindAtLocal) {
    const iso = localInputToUtcIso(d.remindAtLocal, tz);
    if (!iso) return c.json({ error: "remindAtLocal must be a valid local date/time." }, 400);
    remindAt = iso;
  } else {
    remindAt = new Date(d.remindAt as string).toISOString();
  }

  if (d.documentId) {
    const ok = await isPersonalDocumentOwned(ctx.db, ctx.workspaceId, ctx.ownerUserId, d.documentId);
    if (!ok) return c.json({ error: "Document not found in your Personal Desk." }, 400);
  }

  const nowIso = new Date().toISOString();
  const row = {
    id: crypto.randomUUID(),
    workspaceId: ctx.workspaceId,
    ownerUserId: ctx.ownerUserId,
    title: d.title,
    description: d.description ?? null,
    remindAt,
    timezone: tz,
    repeatRule: serializeRepeatRule(d.repeatRule),
    status: "scheduled" as const,
    documentId: d.documentId ?? null,
    completedAt: null,
    lastNotifiedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await ctx.db.insert(personalReminders).values(row);
  await writeAudit(ctx.db, {
    userId: ctx.ownerUserId,
    workspaceId: ctx.workspaceId,
    action: "personal_reminder.created",
    resourceType: "reminder",
    resourceId: row.id,
  });
  return c.json({ reminder: serializeReminder(row) }, 201);
});

async function loadOwnedReminder(ctx: PersonalRequestContext, id: string) {
  const rows = await ctx.db
    .select()
    .from(personalReminders)
    .where(
      and(
        eq(personalReminders.id, id),
        eq(personalReminders.workspaceId, ctx.workspaceId),
        eq(personalReminders.ownerUserId, ctx.ownerUserId)
      )
    )
    .limit(1);
  return rows[0] ?? null;
}

personalRoutes.get("/reminders/:id", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const reminder = await loadOwnedReminder(ctx, c.req.param("id"));
  if (!reminder) return c.json({ error: "Reminder not found." }, 404);
  return c.json({ reminder: serializeReminder(reminder) });
});

personalRoutes.patch("/reminders/:id", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const existing = await loadOwnedReminder(ctx, c.req.param("id"));
  if (!existing) return c.json({ error: "Reminder not found." }, 404);
  const body = await c.req.json().catch(() => ({}));
  const parsed = reminderUpdateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const d = parsed.data;
  const tz = d.timezone ?? existing.timezone;
  const nowIso = new Date().toISOString();

  if (d.documentId) {
    const ok = await isPersonalDocumentOwned(ctx.db, ctx.workspaceId, ctx.ownerUserId, d.documentId);
    if (!ok) return c.json({ error: "Document not found in your Personal Desk." }, 400);
  }

  const updates: Partial<typeof personalReminders.$inferInsert> = { updatedAt: nowIso };
  if (d.title !== undefined) updates.title = d.title;
  if (d.description !== undefined) updates.description = d.description;
  if (d.timezone !== undefined) updates.timezone = d.timezone;
  if (d.repeatRule !== undefined) updates.repeatRule = serializeRepeatRule(d.repeatRule);
  if (d.documentId !== undefined) updates.documentId = d.documentId;
  if (d.remindAtLocal) {
    const iso = localInputToUtcIso(d.remindAtLocal, tz);
    if (!iso) return c.json({ error: "remindAtLocal must be a valid local date/time." }, 400);
    updates.remindAt = iso;
    updates.lastNotifiedAt = null;
  } else if (d.remindAt) {
    updates.remindAt = new Date(d.remindAt).toISOString();
    updates.lastNotifiedAt = null;
  }
  if (d.status !== undefined) {
    updates.status = d.status;
    if (d.status === "completed") updates.completedAt = nowIso;
    else if (existing.status === "completed") updates.completedAt = null;
  }

  const updated = await ctx.db
    .update(personalReminders)
    .set(updates)
    .where(
      and(
        eq(personalReminders.id, existing.id),
        eq(personalReminders.workspaceId, ctx.workspaceId),
        eq(personalReminders.ownerUserId, ctx.ownerUserId)
      )
    )
    .returning();
  return c.json({ reminder: serializeReminder(updated[0]) });
});

personalRoutes.post("/reminders/:id/complete", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const existing = await loadOwnedReminder(ctx, c.req.param("id"));
  if (!existing) return c.json({ error: "Reminder not found." }, 404);
  const nowIso = new Date().toISOString();
  const updated = await ctx.db
    .update(personalReminders)
    .set({ status: "completed", completedAt: nowIso, updatedAt: nowIso })
    .where(
      and(
        eq(personalReminders.id, existing.id),
        eq(personalReminders.workspaceId, ctx.workspaceId),
        eq(personalReminders.ownerUserId, ctx.ownerUserId)
      )
    )
    .returning();
  return c.json({ reminder: serializeReminder(updated[0]) });
});

personalRoutes.delete("/reminders/:id", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const existing = await loadOwnedReminder(ctx, c.req.param("id"));
  if (!existing) return c.json({ error: "Reminder not found." }, 404);
  await ctx.db
    .delete(personalReminders)
    .where(
      and(
        eq(personalReminders.id, existing.id),
        eq(personalReminders.workspaceId, ctx.workspaceId),
        eq(personalReminders.ownerUserId, ctx.ownerUserId)
      )
    );
  return c.json({ deleted: true, id: existing.id });
});

// =============================================================================
// Expenses
// =============================================================================
personalRoutes.get("/expenses", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const parsed = expenseListQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return validationError(c, parsed.error);
  const q = parsed.data;

  const conditions: SQL[] = [
    eq(personalExpenses.workspaceId, ctx.workspaceId),
    eq(personalExpenses.ownerUserId, ctx.ownerUserId),
    isNull(personalExpenses.deletedAt),
  ];
  if (q.category) conditions.push(eq(personalExpenses.category, q.category));
  if (q.paymentMethod) conditions.push(eq(personalExpenses.paymentMethod, q.paymentMethod));
  if (q.from) conditions.push(gte(personalExpenses.transactionDate, q.from));
  if (q.to) conditions.push(lte(personalExpenses.transactionDate, q.to));
  if (q.month) {
    conditions.push(gte(personalExpenses.transactionDate, `${q.month}-01`));
    conditions.push(lte(personalExpenses.transactionDate, `${q.month}-31`));
  }
  if (q.q) {
    const term = `%${q.q.replace(/[%_]/g, "")}%`;
    conditions.push(
      or(like(personalExpenses.description, term), like(personalExpenses.notes, term)) ??
        sqlAlwaysTrue()
    );
  }
  const orderBy = (() => {
    switch (q.sort) {
      case "date_asc":
        return [asc(personalExpenses.transactionDate), desc(personalExpenses.createdAt)];
      case "amount_desc":
        return [desc(personalExpenses.amountMinor), desc(personalExpenses.transactionDate)];
      case "amount_asc":
        return [asc(personalExpenses.amountMinor), desc(personalExpenses.transactionDate)];
      case "date_desc":
      default:
        return [desc(personalExpenses.transactionDate), desc(personalExpenses.createdAt)];
    }
  })();

  // Totals cover ALL matching rows (not just the current page).
  const allMatching = await ctx.db
    .select({
      amountMinor: personalExpenses.amountMinor,
      category: personalExpenses.category,
      currency: personalExpenses.currency,
    })
    .from(personalExpenses)
    .where(and(...conditions));

  const byCategoryMap = new Map<string, { totalMinor: number; count: number }>();
  for (const r of allMatching) {
    const prev = byCategoryMap.get(r.category) ?? { totalMinor: 0, count: 0 };
    byCategoryMap.set(r.category, {
      totalMinor: prev.totalMinor + r.amountMinor,
      count: prev.count + 1,
    });
  }
  const byCategory = Array.from(byCategoryMap.entries())
    .map(([category, v]) => ({ category, ...v }))
    .sort((a, b) => b.totalMinor - a.totalMinor);

  const rows = await ctx.db
    .select()
    .from(personalExpenses)
    .where(and(...conditions))
    .orderBy(...orderBy)
    .limit(q.limit)
    .offset(q.offset);

  return c.json({
    expenses: rows.map(serializeExpense),
    summary: {
      totalMinor: byCategory.reduce((s, c) => s + c.totalMinor, 0),
      count: allMatching.length,
      currency: allMatching[0]?.currency ?? ctx.currency,
      byCategory,
    },
    timezone: ctx.timezone,
  });
});

personalRoutes.get("/expenses/summary", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const month = c.req.query("month");
  if (!month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return c.json({ error: "month query param must be YYYY-MM." }, 400);
  }
  const totals = await getExpenseTotalsByCategory(ctx.db, ctx, `${month}-01`, `${month}-31`);
  return c.json({ month, ...totals });
});

personalRoutes.post("/expenses", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const body = await c.req.json().catch(() => ({}));
  const parsed = expenseCreateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const d = parsed.data;
  const amountMinor = resolveExpenseAmountMinor(d);
  if (amountMinor === null) {
    return c.json({ error: "Amount must be a positive value with at most 2 decimal places." }, 400);
  }
  if (d.documentId) {
    const ok = await isPersonalDocumentOwned(ctx.db, ctx.workspaceId, ctx.ownerUserId, d.documentId);
    if (!ok) return c.json({ error: "Document not found in your Personal Desk." }, 400);
  }
  const nowIso = new Date().toISOString();
  const row = {
    id: crypto.randomUUID(),
    workspaceId: ctx.workspaceId,
    ownerUserId: ctx.ownerUserId,
    description: d.description,
    amountMinor,
    currency: d.currency,
    category: d.category,
    paymentMethod: d.paymentMethod,
    transactionDate: d.transactionDate,
    documentId: d.documentId ?? null,
    notes: d.notes ?? null,
    deletedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await ctx.db.insert(personalExpenses).values(row);
  await writeAudit(ctx.db, {
    userId: ctx.ownerUserId,
    workspaceId: ctx.workspaceId,
    action: "personal_expense.created",
    resourceType: "expense",
    resourceId: row.id,
  });
  return c.json({ expense: serializeExpense(row) }, 201);
});

async function loadOwnedExpense(ctx: PersonalRequestContext, id: string) {
  const rows = await ctx.db
    .select()
    .from(personalExpenses)
    .where(
      and(
        eq(personalExpenses.id, id),
        eq(personalExpenses.workspaceId, ctx.workspaceId),
        eq(personalExpenses.ownerUserId, ctx.ownerUserId),
        isNull(personalExpenses.deletedAt)
      )
    )
    .limit(1);
  return rows[0] ?? null;
}

personalRoutes.get("/expenses/:id", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const expense = await loadOwnedExpense(ctx, c.req.param("id"));
  if (!expense) return c.json({ error: "Expense not found." }, 404);
  return c.json({ expense: serializeExpense(expense) });
});

personalRoutes.patch("/expenses/:id", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const existing = await loadOwnedExpense(ctx, c.req.param("id"));
  if (!existing) return c.json({ error: "Expense not found." }, 404);
  const body = await c.req.json().catch(() => ({}));
  const parsed = expenseUpdateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const d = parsed.data;

  const updates: Partial<typeof personalExpenses.$inferInsert> = {
    updatedAt: new Date().toISOString(),
  };
  if (d.amountMinor !== undefined || d.amount !== undefined) {
    const amountMinor = resolveExpenseAmountMinor(d);
    if (amountMinor === null) {
      return c.json({ error: "Amount must be a positive value with at most 2 decimal places." }, 400);
    }
    updates.amountMinor = amountMinor;
  }
  if (d.description !== undefined) updates.description = d.description;
  if (d.currency !== undefined) updates.currency = d.currency;
  if (d.category !== undefined) updates.category = d.category;
  if (d.paymentMethod !== undefined) updates.paymentMethod = d.paymentMethod;
  if (d.transactionDate !== undefined) updates.transactionDate = d.transactionDate;
  if (d.notes !== undefined) updates.notes = d.notes;
  if (d.documentId !== undefined) {
    if (d.documentId) {
      const ok = await isPersonalDocumentOwned(ctx.db, ctx.workspaceId, ctx.ownerUserId, d.documentId);
      if (!ok) return c.json({ error: "Document not found in your Personal Desk." }, 400);
    }
    updates.documentId = d.documentId;
  }

  const updated = await ctx.db
    .update(personalExpenses)
    .set(updates)
    .where(
      and(
        eq(personalExpenses.id, existing.id),
        eq(personalExpenses.workspaceId, ctx.workspaceId),
        eq(personalExpenses.ownerUserId, ctx.ownerUserId)
      )
    )
    .returning();
  return c.json({ expense: serializeExpense(updated[0]) });
});

personalRoutes.delete("/expenses/:id", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const existing = await loadOwnedExpense(ctx, c.req.param("id"));
  if (!existing) return c.json({ error: "Expense not found." }, 404);
  const nowIso = new Date().toISOString();
  await ctx.db
    .update(personalExpenses)
    .set({ deletedAt: nowIso, updatedAt: nowIso })
    .where(
      and(
        eq(personalExpenses.id, existing.id),
        eq(personalExpenses.workspaceId, ctx.workspaceId),
        eq(personalExpenses.ownerUserId, ctx.ownerUserId)
      )
    );
  return c.json({ deleted: true, id: existing.id });
});

// =============================================================================
// Budgets
// =============================================================================
personalRoutes.get("/budgets", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const parsed = budgetListQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return validationError(c, parsed.error);
  const budgets = await listBudgetsWithProgress(
    ctx.db,
    { workspaceId: ctx.workspaceId, ownerUserId: ctx.ownerUserId, currency: ctx.currency },
    { status: parsed.data.status }
  );
  const trends =
    c.req.query("includeTrends") === "true"
      ? await buildBudgetTrends(ctx.db, ctx, 6, new Date(), ctx.timezone)
      : undefined;
  return c.json({ budgets, trends, timezone: ctx.timezone });
});

personalRoutes.post("/budgets", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const body = await c.req.json().catch(() => ({}));
  const parsed = budgetCreateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const d = parsed.data;
  const nowIso = new Date().toISOString();
  const budgetId = crypto.randomUUID();
  await ctx.db.insert(personalBudgets).values({
    id: budgetId,
    workspaceId: ctx.workspaceId,
    ownerUserId: ctx.ownerUserId,
    name: d.name,
    periodStart: d.periodStart,
    periodEnd: d.periodEnd,
    totalLimitMinor: d.totalLimitMinor,
    currency: d.currency,
    status: "active",
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  if (d.categories.length > 0) {
    await ctx.db.insert(personalBudgetCategories).values(
      d.categories.map((cat: { category: string; limitMinor: number }) => ({
        id: crypto.randomUUID(),
        budgetId,
        workspaceId: ctx.workspaceId,
        category: cat.category,
        limitMinor: cat.limitMinor,
        createdAt: nowIso,
        updatedAt: nowIso,
      }))
    );
  }
  const created = await getBudgetWithProgress(ctx.db, ctx, budgetId);
  await writeAudit(ctx.db, {
    userId: ctx.ownerUserId,
    workspaceId: ctx.workspaceId,
    action: "personal_budget.created",
    resourceType: "budget",
    resourceId: budgetId,
  });
  return c.json({ budget: created }, 201);
});

personalRoutes.get("/budgets/:id", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const budget = await getBudgetWithProgress(ctx.db, ctx, c.req.param("id"));
  if (!budget) return c.json({ error: "Budget not found." }, 404);
  return c.json({ budget });
});

personalRoutes.patch("/budgets/:id", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const rows = await ctx.db
    .select()
    .from(personalBudgets)
    .where(
      and(
        eq(personalBudgets.id, c.req.param("id")),
        eq(personalBudgets.workspaceId, ctx.workspaceId),
        eq(personalBudgets.ownerUserId, ctx.ownerUserId)
      )
    )
    .limit(1);
  const existing = rows[0];
  if (!existing) return c.json({ error: "Budget not found." }, 404);
  const body = await c.req.json().catch(() => ({}));
  const parsed = budgetUpdateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const d = parsed.data;

  const existingCats = await ctx.db
    .select()
    .from(personalBudgetCategories)
    .where(eq(personalBudgetCategories.budgetId, existing.id));

  const nextPeriodStart = d.periodStart ?? existing.periodStart;
  const nextPeriodEnd = d.periodEnd ?? existing.periodEnd;
  if (nextPeriodEnd < nextPeriodStart) {
    return c.json({ error: "Period end must be on or after period start." }, 400);
  }
  const nextTotal = d.totalLimitMinor ?? existing.totalLimitMinor;
  const nextCategories: Array<{ category: string; limitMinor: number }> =
    d.categories ??
    existingCats.map((cat: { category: string; limitMinor: number }) => ({
      category: cat.category,
      limitMinor: cat.limitMinor,
    }));
  if (new Set(nextCategories.map((cat) => cat.category)).size !== nextCategories.length) {
    return c.json({ error: "Each category can only appear once." }, 400);
  }
  const allocated = nextCategories.reduce((s, cat) => s + cat.limitMinor, 0);
  if (allocated > nextTotal) {
    return c.json({ error: "Category limits cannot add up to more than the total budget." }, 400);
  }

  const nowIso = new Date().toISOString();
  const updates: Partial<typeof personalBudgets.$inferInsert> = { updatedAt: nowIso };
  if (d.name !== undefined) updates.name = d.name;
  if (d.periodStart !== undefined) updates.periodStart = d.periodStart;
  if (d.periodEnd !== undefined) updates.periodEnd = d.periodEnd;
  if (d.totalLimitMinor !== undefined) updates.totalLimitMinor = d.totalLimitMinor;
  if (d.currency !== undefined) updates.currency = d.currency;
  if (d.status !== undefined) updates.status = d.status;

  await ctx.db
    .update(personalBudgets)
    .set(updates)
    .where(
      and(
        eq(personalBudgets.id, existing.id),
        eq(personalBudgets.workspaceId, ctx.workspaceId),
        eq(personalBudgets.ownerUserId, ctx.ownerUserId)
      )
    );

  if (d.categories !== undefined) {
    await ctx.db
      .delete(personalBudgetCategories)
      .where(
        and(
          eq(personalBudgetCategories.budgetId, existing.id),
          eq(personalBudgetCategories.workspaceId, ctx.workspaceId)
        )
      );
    if (d.categories.length > 0) {
      await ctx.db.insert(personalBudgetCategories).values(
        d.categories.map((cat) => ({
          id: crypto.randomUUID(),
          budgetId: existing.id,
          workspaceId: ctx.workspaceId,
          category: cat.category,
          limitMinor: cat.limitMinor,
          createdAt: nowIso,
          updatedAt: nowIso,
        }))
      );
    }
  }

  const updated = await getBudgetWithProgress(ctx.db, ctx, existing.id);
  return c.json({ budget: updated });
});

personalRoutes.delete("/budgets/:id", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const rows = await ctx.db
    .select({ id: personalBudgets.id })
    .from(personalBudgets)
    .where(
      and(
        eq(personalBudgets.id, c.req.param("id")),
        eq(personalBudgets.workspaceId, ctx.workspaceId),
        eq(personalBudgets.ownerUserId, ctx.ownerUserId)
      )
    )
    .limit(1);
  if (!rows[0]) return c.json({ error: "Budget not found." }, 404);
  await ctx.db
    .delete(personalBudgetCategories)
    .where(
      and(
        eq(personalBudgetCategories.budgetId, rows[0].id),
        eq(personalBudgetCategories.workspaceId, ctx.workspaceId)
      )
    );
  await ctx.db
    .delete(personalBudgets)
    .where(
      and(
        eq(personalBudgets.id, rows[0].id),
        eq(personalBudgets.workspaceId, ctx.workspaceId),
        eq(personalBudgets.ownerUserId, ctx.ownerUserId)
      )
    );
  return c.json({ deleted: true, id: rows[0].id });
});

// =============================================================================
// Calendar & Activities
// =============================================================================
personalRoutes.get("/calendar", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const parsed = calendarQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return validationError(c, parsed.error);
  if (parsed.data.to < parsed.data.from) {
    return c.json({ error: "'to' must be on or after 'from'." }, 400);
  }
  const events = await getCalendarEvents(
    ctx.db,
    ctx,
    parsed.data.from,
    parsed.data.to,
    ctx.timezone
  );
  return c.json({
    events,
    from: parsed.data.from,
    to: parsed.data.to,
    timezone: ctx.timezone,
  });
});

personalRoutes.get("/activities", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const from = c.req.query("from");
  const to = c.req.query("to");
  const conditions: SQL[] = [
    eq(personalActivities.workspaceId, ctx.workspaceId),
    eq(personalActivities.ownerUserId, ctx.ownerUserId),
  ];
  if (from) conditions.push(gte(personalActivities.startsAt, startOfDayUtcIso(from, ctx.timezone)));
  if (to) conditions.push(lte(personalActivities.startsAt, endOfDayExclusiveUtcIso(to, ctx.timezone)));
  const rows = await ctx.db
    .select()
    .from(personalActivities)
    .where(and(...conditions))
    .orderBy(asc(personalActivities.startsAt))
    .limit(300);
  return c.json({ activities: rows.map(serializeActivity) });
});

personalRoutes.post("/activities", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const body = await c.req.json().catch(() => ({}));
  const parsed = activityCreateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const d = parsed.data;
  const tz = d.timezone ?? ctx.timezone;

  const startsAt = d.startsAtLocal
    ? localInputToUtcIso(d.startsAtLocal, tz)
    : d.startsAt
    ? new Date(d.startsAt).toISOString()
    : null;
  if (!startsAt) return c.json({ error: "A valid start date/time is required." }, 400);

  let endsAt: string | null = null;
  if (d.endsAtLocal) {
    const iso = localInputToUtcIso(d.endsAtLocal, tz);
    if (!iso) return c.json({ error: "endsAtLocal must be a valid local date/time." }, 400);
    endsAt = iso;
  } else if (d.endsAt) {
    endsAt = new Date(d.endsAt).toISOString();
  }
  if (endsAt && endsAt < startsAt) {
    return c.json({ error: "End time must be after the start time." }, 400);
  }

  const nowIso = new Date().toISOString();
  const row = {
    id: crypto.randomUUID(),
    workspaceId: ctx.workspaceId,
    ownerUserId: ctx.ownerUserId,
    title: d.title,
    description: d.description ?? null,
    category: d.category,
    location: d.location ?? null,
    startsAt,
    endsAt,
    allDay: d.allDay,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await ctx.db.insert(personalActivities).values(row);
  return c.json({ activity: serializeActivity(row) }, 201);
});

personalRoutes.get("/activities/:id", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const rows = await ctx.db
    .select()
    .from(personalActivities)
    .where(
      and(
        eq(personalActivities.id, c.req.param("id")),
        eq(personalActivities.workspaceId, ctx.workspaceId),
        eq(personalActivities.ownerUserId, ctx.ownerUserId)
      )
    )
    .limit(1);
  if (!rows[0]) return c.json({ error: "Activity not found." }, 404);
  return c.json({ activity: serializeActivity(rows[0]) });
});

personalRoutes.patch("/activities/:id", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const rows = await ctx.db
    .select()
    .from(personalActivities)
    .where(
      and(
        eq(personalActivities.id, c.req.param("id")),
        eq(personalActivities.workspaceId, ctx.workspaceId),
        eq(personalActivities.ownerUserId, ctx.ownerUserId)
      )
    )
    .limit(1);
  const existing = rows[0];
  if (!existing) return c.json({ error: "Activity not found." }, 404);
  const body = await c.req.json().catch(() => ({}));
  const parsed = activityUpdateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const d = parsed.data;
  const tz = d.timezone ?? ctx.timezone;

  const updates: Partial<typeof personalActivities.$inferInsert> = {
    updatedAt: new Date().toISOString(),
  };
  if (d.title !== undefined) updates.title = d.title;
  if (d.description !== undefined) updates.description = d.description;
  if (d.category !== undefined) updates.category = d.category;
  if (d.location !== undefined) updates.location = d.location;
  if (d.allDay !== undefined) updates.allDay = d.allDay;
  if (d.startsAtLocal) {
    const iso = localInputToUtcIso(d.startsAtLocal, tz);
    if (!iso) return c.json({ error: "startsAtLocal must be a valid local date/time." }, 400);
    updates.startsAt = iso;
  } else if (d.startsAt) {
    updates.startsAt = new Date(d.startsAt).toISOString();
  }
  if (d.endsAtLocal === null || d.endsAt === null) {
    updates.endsAt = null;
  } else if (d.endsAtLocal) {
    const iso = localInputToUtcIso(d.endsAtLocal, tz);
    if (!iso) return c.json({ error: "endsAtLocal must be a valid local date/time." }, 400);
    updates.endsAt = iso;
  } else if (d.endsAt) {
    updates.endsAt = new Date(d.endsAt).toISOString();
  }
  const nextStart = updates.startsAt ?? existing.startsAt;
  const nextEnd = updates.endsAt !== undefined ? updates.endsAt : existing.endsAt;
  if (nextEnd && nextEnd < nextStart) {
    return c.json({ error: "End time must be after the start time." }, 400);
  }

  const updated = await ctx.db
    .update(personalActivities)
    .set(updates)
    .where(
      and(
        eq(personalActivities.id, existing.id),
        eq(personalActivities.workspaceId, ctx.workspaceId),
        eq(personalActivities.ownerUserId, ctx.ownerUserId)
      )
    )
    .returning();
  return c.json({ activity: serializeActivity(updated[0]) });
});

personalRoutes.delete("/activities/:id", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const rows = await ctx.db
    .select({ id: personalActivities.id })
    .from(personalActivities)
    .where(
      and(
        eq(personalActivities.id, c.req.param("id")),
        eq(personalActivities.workspaceId, ctx.workspaceId),
        eq(personalActivities.ownerUserId, ctx.ownerUserId)
      )
    )
    .limit(1);
  if (!rows[0]) return c.json({ error: "Activity not found." }, 404);
  await ctx.db
    .delete(personalActivities)
    .where(
      and(
        eq(personalActivities.id, rows[0].id),
        eq(personalActivities.workspaceId, ctx.workspaceId),
        eq(personalActivities.ownerUserId, ctx.ownerUserId)
      )
    );
  return c.json({ deleted: true, id: rows[0].id });
});

// =============================================================================
// AI Action Proposals (natural language → review → explicit approval)
// =============================================================================
personalRoutes.post("/actions/propose", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const body = await c.req.json().catch(() => ({}));
  const parsed = proposalCreateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);

  const now = new Date();
  const languageInput = parsed.data.language;
  const result = parsePersonalAction(parsed.data.message, {
    now,
    timezone: parsed.data.timezone ?? ctx.timezone,
    language: languageInput === "auto" ? undefined : languageInput,
    fallbackLanguage: ctx.language,
    currency: ctx.currency,
  });

  if (result.kind === "proposal") {
    const proposal = await createProposal(
      ctx.db,
      { workspaceId: ctx.workspaceId, ownerUserId: ctx.ownerUserId },
      {
        toolName: result.toolName as PersonalToolName,
        payload: result.payload,
        summary: result.summary,
        language: result.language,
        source: "natural_language",
      }
    );
    return c.json(
      {
        type: "proposal",
        mode: "deterministic_parser",
        reply: result.reply,
        assumptions: result.assumptions,
        proposal: serializeProposal(proposal),
      },
      201
    );
  }

  if (result.kind === "clarification") {
    return c.json({
      type: "clarification",
      mode: "deterministic_parser",
      question: result.question,
      reply: result.question,
    });
  }

  return c.json({ type: "no_action", mode: "deterministic_parser", reply: result.reply });
});

personalRoutes.get("/actions", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const parsed = proposalListQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return validationError(c, parsed.error);
  const proposals = await listProposals(
    ctx.db,
    { workspaceId: ctx.workspaceId, ownerUserId: ctx.ownerUserId },
    parsed.data.status
  );
  return c.json({ proposals });
});

personalRoutes.get("/actions/:id", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const row = await getOwnedProposal(
    ctx.db,
    { workspaceId: ctx.workspaceId, ownerUserId: ctx.ownerUserId },
    c.req.param("id")
  );
  if (!row) return c.json({ error: "Proposal not found." }, 404);
  return c.json({ proposal: serializeProposal(row) });
});

personalRoutes.post("/actions/:id/approve", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const body = await c.req.json().catch(() => ({}));
  const parsed = proposalApproveSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const result = await approveProposal(
    ctx.db,
    { workspaceId: ctx.workspaceId, ownerUserId: ctx.ownerUserId },
    c.req.param("id"),
    parsed.data.payload
  );
  if (!result.ok) {
    return c.json({ error: result.error, code: result.code, details: result.details }, result.status);
  }
  return c.json({ proposal: result.proposal, resource: result.resource });
});

personalRoutes.post("/actions/:id/cancel", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const result = await cancelProposal(
    ctx.db,
    { workspaceId: ctx.workspaceId, ownerUserId: ctx.ownerUserId },
    c.req.param("id")
  );
  if (!result.ok) {
    return c.json({ error: result.error, code: result.code }, result.status);
  }
  return c.json({ proposal: result.proposal });
});

// =============================================================================
// Personal Documents → proposals (Phase 3 connection)
// =============================================================================
personalRoutes.get("/documents", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const rows = await ctx.db
    .select()
    .from(documents)
    .where(
      and(
        eq(documents.workspaceId, ctx.workspaceId),
        eq(documents.uploadedBy, ctx.ownerUserId),
        isNull(documents.deletedAt)
      )
    )
    .orderBy(desc(documents.createdAt))
    .limit(100);

  const out = [];
  for (const doc of rows) {
    const suggestion = await getDocumentSuggestion(ctx.db, ctx.workspaceId, doc.id);
    out.push({
      id: doc.id,
      fileName: doc.originalFilename || doc.fileName,
      documentType: doc.documentType,
      category: doc.category,
      processingStatus: doc.processingStatus,
      pageCount: doc.pageCount,
      isDemoExtraction: doc.isDemoExtraction,
      extractedSummary: doc.extractedSummary,
      createdAt: doc.createdAt,
      suggestion,
    });
  }
  return c.json({ documents: out });
});

personalRoutes.get("/documents/:id/suggestion", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const suggestion = await getDocumentSuggestion(ctx.db, ctx.workspaceId, c.req.param("id"));
  if (!suggestion) return c.json({ error: "Document not found in your Personal Desk." }, 404);
  return c.json({ suggestion });
});

personalRoutes.post("/documents/:id/proposals", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const body = await c.req.json().catch(() => ({}));
  const parsed = documentProposalSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);

  const suggestion = await getDocumentSuggestion(ctx.db, ctx.workspaceId, c.req.param("id"));
  if (!suggestion) return c.json({ error: "Document not found in your Personal Desk." }, 404);

  // Only documents uploaded by this user are exposed through the Personal Desk API.
  const owned = await isPersonalDocumentOwned(
    ctx.db,
    ctx.workspaceId,
    ctx.ownerUserId,
    suggestion.documentId
  );
  if (!owned) return c.json({ error: "Document not found in your Personal Desk." }, 404);

  const outcome = await createDocumentProposals(
    ctx.db,
    { workspaceId: ctx.workspaceId, ownerUserId: ctx.ownerUserId },
    suggestion,
    parsed.data.types,
    {
      timezone: parsed.data.timezone ?? ctx.timezone,
      language: ctx.language,
      now: new Date(),
    }
  );
  return c.json(
    {
      proposals: outcome.proposals,
      skipped: outcome.skipped,
      reviewNotice:
        "These are drafts only. Nothing is saved until you approve each item. Extracted fields may contain errors — review them against the original document before approving.",
    },
    201
  );
});

// =============================================================================
// Insights (daily / weekly)
// =============================================================================
personalRoutes.get("/insights/daily", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const parsed = insightQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return validationError(c, parsed.error);
  const date = parsed.data.date ?? dateStringInTz(new Date(), ctx.timezone);
  const language = parsed.data.language ?? ctx.language;
  const insight = await readInsightView(ctx.db, ctx, {
    kind: "daily",
    date,
    language,
    timezone: ctx.timezone,
  });
  return c.json({ insight });
});

personalRoutes.get("/insights/weekly", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const parsed = insightQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return validationError(c, parsed.error);
  const date = parsed.data.date ?? dateStringInTz(new Date(), ctx.timezone);
  const language = parsed.data.language ?? ctx.language;
  const insight = await readInsightView(ctx.db, ctx, {
    kind: "weekly",
    date,
    language,
    timezone: ctx.timezone,
  });
  return c.json({ insight });
});

personalRoutes.post("/insights/generate", async (c) => {
  const ctx = await resolvePersonalContext(c);
  const body = await c.req.json().catch(() => ({}));
  const parsed = insightGenerateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const now = new Date();
  const date = parsed.data.date ?? dateStringInTz(now, ctx.timezone);
  const language = parsed.data.language ?? ctx.language;
  const result = await generateInsight(ctx.db, ctx.env, ctx, {
    kind: parsed.data.kind,
    date,
    language,
    timezone: ctx.timezone,
    now,
  });
  await writeAudit(ctx.db, {
    userId: ctx.ownerUserId,
    workspaceId: ctx.workspaceId,
    action: "personal_insight.generated",
    resourceType: "insight",
    resourceId: String((result.insight as Record<string, unknown>).id ?? ""),
    metadata: { kind: parsed.data.kind, language },
  });
  return c.json(result, 201);
});

// Small local helpers to keep condition builders type-safe.
function sqlAlwaysTrue(): SQL {
  return sql`1 = 1`;
}
