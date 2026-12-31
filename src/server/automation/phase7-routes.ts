// Phase 7 Hono API routes mounted under `/api/automation`.
// Covers AI Insights (Personal & Business grounded in real D1 records),
// Recommendations, Visual Automation Workflows, Idempotent Execution Engine,
// Approval Center, AI Report Generator (on-screen + CSV), and Notifications.

import { Hono } from "hono";
import { and, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import type { Env } from "../../../worker-configuration";
import type { AuthVariables } from "../middleware/auth-middleware";
import { requireAuthMiddleware } from "../middleware/auth-middleware";
import { authorizeWorkspaceAccess, AuthorizationError } from "../../../worker/lib/auth-guard";
import { ensureDemoSeeded } from "../../../worker/db/seed-demo";
import {
  aiActionApprovals,
  aiGeneratedReports,
  aiInsights,
  aiRecommendations,
  automationActionExecutions,
  automationExecutions,
  automationWorkflows,
  businessExpenses,
  businessInventoryBalances,
  businessProducts,
  businessTransactions,
  inAppNotifications,
  personalExpenses,
  personalTasks,
  schema,
} from "../../../worker/db/schema";
import {
  ACTION_REGISTRY,
  ACTION_TYPES,
  ALLOWLISTED_CONDITION_FIELDS,
  AUTOMATION_TEMPLATES,
  CONDITION_OPERATORS,
  evaluateConditions,
  TRIGGER_LABELS,
  TRIGGER_TYPES,
  type ActionType,
  type ConditionConfig,
  type WorkflowActionConfig,
} from "@/lib/automation/constants";

export const phase7Routes = new Hono<{ Bindings: Env; Variables: AuthVariables }>();
phase7Routes.use("*", requireAuthMiddleware);

phase7Routes.onError((err, c) => {
  if (err instanceof AuthorizationError) {
    return c.json({ error: err.message }, err.status);
  }
  console.error("[phase7] error:", err);
  return c.json({ error: "Automation request failed." }, 500);
});

function uid(): string {
  return crypto.randomUUID();
}

function php(minor: number): string {
  return `₱${(minor / 100).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

async function resolveCtx(c: {
  env: Env;
  get: (k: "authUser") => { id: string; email: string; name: string; isDemo: boolean };
  req: { header: (n: string) => string | undefined; query: (n: string) => string | undefined };
}) {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  if (authUser.isDemo) await ensureDemoSeeded(db);
  const wsId = c.req.header("x-workspace-id") || c.req.query("workspaceId");
  if (!wsId) {
    throw new AuthorizationError(403, "X-Workspace-Id header or workspaceId query parameter is required.");
  }
  const wsCtx = await authorizeWorkspaceAccess(db, authUser, wsId);
  return { db, authUser, workspaceId: wsCtx.workspaceId, workspaceType: wsCtx.workspaceType, role: wsCtx.role };
}

// =============================================================================
// 1. Metadata & Templates
// =============================================================================
phase7Routes.get("/meta", (c) => {
  return c.json({
    triggers: TRIGGER_TYPES.map((t) => ({ id: t, ...TRIGGER_LABELS[t] })),
    operators: CONDITION_OPERATORS,
    fields: ALLOWLISTED_CONDITION_FIELDS,
    actions: ACTION_TYPES.map((a) => ({ id: a, ...ACTION_REGISTRY[a] })),
    templates: AUTOMATION_TEMPLATES,
  });
});

// =============================================================================
// 2. AI Insights Engine (Grounded Deterministic Metrics)
// =============================================================================
phase7Routes.get("/insights", async (c) => {
  const ctx = await resolveCtx(c);
  const category = c.req.query("category");
  const conds = [eq(aiInsights.workspaceId, ctx.workspaceId)];
  if (category) conds.push(eq(aiInsights.category, category));
  const insights = await ctx.db
    .select()
    .from(aiInsights)
    .where(and(...conds))
    .orderBy(desc(aiInsights.generatedAt))
    .limit(50);
  return c.json({
    insights: insights.map((i) => ({
      ...i,
      evidence: JSON.parse(i.evidenceJson || "{}"),
      recommendation: JSON.parse(i.recommendationJson || "{}"),
    })),
  });
});

phase7Routes.post("/insights/generate", async (c) => {
  const ctx = await resolveCtx(c);
  const body = (await c.req.json().catch(() => ({}))) as { scope?: "personal" | "business" | "auto" };
  const scope = body.scope === "personal" || body.scope === "business" ? body.scope : ctx.workspaceType === "business" ? "business" : "personal";
  const now = new Date();
  const nowIso = now.toISOString();
  const today = nowIso.slice(0, 10);
  const monthStart = `${today.slice(0, 7)}-01`;

  const created: Array<typeof aiInsights.$inferInsert> = [];
  const createdRecs: Array<typeof aiRecommendations.$inferInsert> = [];

  if (scope === "personal") {
    const [pTasks, pExp] = await Promise.all([
      ctx.db.select().from(personalTasks).where(eq(personalTasks.workspaceId, ctx.workspaceId)),
      ctx.db.select().from(personalExpenses).where(eq(personalExpenses.workspaceId, ctx.workspaceId)),
    ]);

    const openTasks = pTasks.filter((t) => t.status !== "completed" && t.status !== "archived");
    const overdue = openTasks.filter((t) => t.dueAt && t.dueAt.slice(0, 10) < today);
    const totalExpMinor = pExp.reduce((s, e) => s + e.amountMinor, 0);

    const insId = uid();
    created.push({
      id: insId,
      workspaceId: ctx.workspaceId,
      category: "personal",
      title: overdue.length > 0 ? `${overdue.length} overdue personal task(s) need attention` : "Personal task overview",
      description:
        pTasks.length === 0
          ? "Insufficient personal task records yet. Add tasks to generate tailored productivity insights."
          : `You have ${openTasks.length} open task(s), ${overdue.length} overdue, and ${php(totalExpMinor)} in recorded personal expenses.`,
      priority: overdue.length > 0 ? "high" : "informational",
      evidenceJson: JSON.stringify({
        facts: [
          `${pTasks.length} total personal tasks recorded`,
          `${openTasks.length} open tasks`,
          `${overdue.length} overdue tasks`,
          `${pExp.length} recorded personal expenses totaling ${php(totalExpMinor)}`,
        ],
        dataSource: "Authorized Personal Desk records (deterministic calculation)",
      }),
      dateRangeStart: monthStart,
      dateRangeEnd: today,
      recommendationJson: JSON.stringify({ nextAction: overdue.length > 0 ? "Review and reschedule overdue tasks." : "Keep planning daily priorities." }),
      status: "active",
      generatedAt: nowIso,
      createdAt: nowIso,
    });

    if (overdue.length > 0) {
      createdRecs.push({
        id: uid(),
        workspaceId: ctx.workspaceId,
        insightId: insId,
        title: "Organize overdue tasks",
        description: `SOLVIA found ${overdue.length} incomplete task(s) past their due date.`,
        actionType: "personal.create_reminder",
        proposedActionJson: JSON.stringify({ title: "Review overdue tasks", count: overdue.length }),
        status: "pending",
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
  } else {
    const [txs, exps, prods, bals] = await Promise.all([
      ctx.db.select().from(businessTransactions).where(eq(businessTransactions.workspaceId, ctx.workspaceId)),
      ctx.db.select().from(businessExpenses).where(eq(businessExpenses.workspaceId, ctx.workspaceId)),
      ctx.db.select().from(businessProducts).where(eq(businessProducts.workspaceId, ctx.workspaceId)),
      ctx.db.select().from(businessInventoryBalances).where(eq(businessInventoryBalances.workspaceId, ctx.workspaceId)),
    ]);

    const grossSales = txs.reduce((s, t) => s + t.totalMinor, 0);
    const totalExp = exps.filter((e) => !e.archivedAt).reduce((s, e) => s + e.amountMinor, 0);
    const receivables = txs.reduce((s, t) => s + t.balanceMinor, 0);
    const balMap = new Map<string, number>();
    for (const b of bals) balMap.set(b.productId, (balMap.get(b.productId) ?? 0) + b.quantity);
    const lowStock = prods.filter((p) => p.isActive && p.trackInventory && (balMap.get(p.id) ?? 0) <= p.minStockLevel);

    const bizInsId = uid();
    created.push({
      id: bizInsId,
      workspaceId: ctx.workspaceId,
      category: "business",
      title: txs.length === 0 ? "Add records to unlock business insights" : "Business performance snapshot",
      description:
        txs.length === 0 && exps.length === 0
          ? "Insufficient business records yet. Record sales or expenses so SOLVIA can compute real trends."
          : `Recorded sales: ${php(grossSales)} across ${txs.length} transaction(s). Recorded expenses: ${php(totalExp)}. Outstanding balances: ${php(receivables)}.`,
      priority: lowStock.length > 0 ? "high" : "informational",
      evidenceJson: JSON.stringify({
        facts: [
          `Sales total: ${php(grossSales)} (${txs.length} transactions)`,
          `Expenses total: ${php(totalExp)} (${exps.filter((e) => !e.archivedAt).length} active)`,
          `Outstanding receivables: ${php(receivables)}`,
          `Low/out-of-stock tracked products: ${lowStock.length}`,
        ],
        dataSource: "Authorized Business Desk records (deterministic calculation)",
      }),
      dateRangeStart: monthStart,
      dateRangeEnd: today,
      recommendationJson: JSON.stringify({
        nextAction: lowStock.length > 0 ? `Review ${lowStock.length} low-stock product(s) for reorder.` : "Continue tracking sales and expenses regularly.",
      }),
      status: "active",
      generatedAt: nowIso,
      createdAt: nowIso,
    });

    if (lowStock.length > 0) {
      createdRecs.push({
        id: uid(),
        workspaceId: ctx.workspaceId,
        insightId: bizInsId,
        title: `Review ${lowStock.length} low-stock product(s)`,
        description: `Tracked products at or below minimum threshold: ${lowStock.map((p) => p.name).slice(0, 5).join(", ")}.`,
        actionType: "business.create_po_draft",
        proposedActionJson: JSON.stringify({ products: lowStock.map((p) => ({ id: p.id, name: p.name, reorderQuantity: p.reorderQuantity })) }),
        status: "pending",
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
  }

  for (const row of created) await ctx.db.insert(aiInsights).values(row);
  for (const rec of createdRecs) await ctx.db.insert(aiRecommendations).values(rec);

  return c.json({
    insights: created.map((i) => ({ ...i, evidence: JSON.parse(i.evidenceJson || "{}"), recommendation: JSON.parse(i.recommendationJson || "{}") })),
    recommendations: createdRecs,
  }, 201);
});

// =============================================================================
// 3. Recommendations
// =============================================================================
phase7Routes.get("/recommendations", async (c) => {
  const ctx = await resolveCtx(c);
  const recs = await ctx.db
    .select()
    .from(aiRecommendations)
    .where(eq(aiRecommendations.workspaceId, ctx.workspaceId))
    .orderBy(desc(aiRecommendations.createdAt))
    .limit(50);
  return c.json({
    recommendations: recs.map((r) => ({ ...r, proposedAction: JSON.parse(r.proposedActionJson || "{}") })),
  });
});

phase7Routes.patch("/recommendations/:id", async (c) => {
  const ctx = await resolveCtx(c);
  const id = c.req.param("id");
  const parsed = z.object({ status: z.enum(["pending", "accepted", "dismissed", "saved"]) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid status." }, 400);
  await ctx.db
    .update(aiRecommendations)
    .set({ status: parsed.data.status, updatedAt: new Date().toISOString() })
    .where(and(eq(aiRecommendations.id, id), eq(aiRecommendations.workspaceId, ctx.workspaceId)));
  return c.json({ ok: true, status: parsed.data.status });
});

// =============================================================================
// 4. Workflows CRUD & Idempotent Execution Engine
// =============================================================================
const workflowCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(400).nullable().optional(),
  triggerType: z.enum(TRIGGER_TYPES),
  triggerConfig: z.record(z.unknown()).default({}),
  conditionConfig: z
    .object({
      logic: z.enum(["AND", "OR"]).default("AND"),
      conditions: z
        .array(
          z.object({
            field: z.string(),
            operator: z.enum(CONDITION_OPERATORS),
            value: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
          })
        )
        .default([]),
    })
    .default({ logic: "AND", conditions: [] }),
  actions: z
    .array(
      z.object({
        type: z.enum(ACTION_TYPES),
        title: z.string().max(140).optional(),
        message: z.string().max(400).optional(),
        params: z.record(z.unknown()).optional(),
      })
    )
    .min(1, "Add at least one action."),
  status: z.enum(["draft", "active", "paused", "disabled"]).default("draft"),
});

phase7Routes.get("/workflows", async (c) => {
  const ctx = await resolveCtx(c);
  const rows = await ctx.db
    .select()
    .from(automationWorkflows)
    .where(eq(automationWorkflows.workspaceId, ctx.workspaceId))
    .orderBy(desc(automationWorkflows.updatedAt));
  return c.json({
    workflows: rows.map((w) => ({
      ...w,
      triggerConfig: JSON.parse(w.triggerConfigJson || "{}"),
      conditionConfig: JSON.parse(w.conditionConfigJson || '{"logic":"AND","conditions":[]}'),
      actions: JSON.parse(w.actionConfigJson || "[]"),
    })),
  });
});

phase7Routes.post("/workflows", async (c) => {
  const ctx = await resolveCtx(c);
  const parsed = workflowCreateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid workflow configuration.", details: parsed.error.flatten() }, 400);
  const now = new Date().toISOString();
  const row = {
    id: uid(),
    workspaceId: ctx.workspaceId,
    name: parsed.data.name,
    description: parsed.data.description ?? null,
    triggerType: parsed.data.triggerType,
    triggerConfigJson: JSON.stringify(parsed.data.triggerConfig),
    conditionConfigJson: JSON.stringify(parsed.data.conditionConfig),
    actionConfigJson: JSON.stringify(parsed.data.actions),
    status: parsed.data.status,
    createdBy: ctx.authUser.id,
    createdAt: now,
    updatedAt: now,
  };
  await ctx.db.insert(automationWorkflows).values(row);
  return c.json({ workflow: { ...row, actions: parsed.data.actions, conditionConfig: parsed.data.conditionConfig } }, 201);
});

phase7Routes.patch("/workflows/:id", async (c) => {
  const ctx = await resolveCtx(c);
  const id = c.req.param("id");
  const parsed = workflowCreateSchema.partial().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid update payload." }, 400);
  const patch: Record<string, unknown> = { updatedAt: new Date().toISOString() };
  if (parsed.data.name !== undefined) patch.name = parsed.data.name;
  if (parsed.data.description !== undefined) patch.description = parsed.data.description;
  if (parsed.data.triggerType !== undefined) patch.triggerType = parsed.data.triggerType;
  if (parsed.data.status !== undefined) patch.status = parsed.data.status;
  if (parsed.data.conditionConfig !== undefined) patch.conditionConfigJson = JSON.stringify(parsed.data.conditionConfig);
  if (parsed.data.actions !== undefined) patch.actionConfigJson = JSON.stringify(parsed.data.actions);

  await ctx.db
    .update(automationWorkflows)
    .set(patch)
    .where(and(eq(automationWorkflows.id, id), eq(automationWorkflows.workspaceId, ctx.workspaceId)));
  const [updated] = await ctx.db.select().from(automationWorkflows).where(and(eq(automationWorkflows.id, id), eq(automationWorkflows.workspaceId, ctx.workspaceId))).limit(1);
  if (!updated) return c.json({ error: "Workflow not found." }, 404);
  return c.json({ workflow: updated });
});

phase7Routes.delete("/workflows/:id", async (c) => {
  const ctx = await resolveCtx(c);
  const id = c.req.param("id");
  await ctx.db.delete(automationWorkflows).where(and(eq(automationWorkflows.id, id), eq(automationWorkflows.workspaceId, ctx.workspaceId)));
  return c.json({ ok: true });
});

// Trigger / test-run a workflow with idempotency + approval gating
phase7Routes.post("/workflows/:id/run", async (c) => {
  const ctx = await resolveCtx(c);
  const workflowId = c.req.param("id");
  const body = (await c.req.json().catch(() => ({}))) as { payload?: Record<string, unknown>; idempotencyKey?: string };
  const idemKey = (body.idempotencyKey || c.req.header("idempotency-key") || `${workflowId}-${Date.now()}`).trim();

  const [wf] = await ctx.db
    .select()
    .from(automationWorkflows)
    .where(and(eq(automationWorkflows.id, workflowId), eq(automationWorkflows.workspaceId, ctx.workspaceId)))
    .limit(1);
  if (!wf) return c.json({ error: "Workflow not found in this workspace." }, 404);

  // Idempotency check: return existing execution if already run with this key.
  const [existingExec] = await ctx.db
    .select()
    .from(automationExecutions)
    .where(and(eq(automationExecutions.workspaceId, ctx.workspaceId), eq(automationExecutions.idempotencyKey, idemKey)))
    .limit(1);
  if (existingExec) {
    return c.json({ execution: existingExec, duplicate: true }, 200);
  }

  const now = new Date().toISOString();
  const execId = uid();
  const conditions = JSON.parse(wf.conditionConfigJson || '{"logic":"AND","conditions":[]}') as ConditionConfig;
  const actions = JSON.parse(wf.actionConfigJson || "[]") as WorkflowActionConfig[];
  const conditionsMet = evaluateConditions(conditions, body.payload ?? {});

  if (!conditionsMet) {
    const skipped = {
      id: execId,
      workspaceId: ctx.workspaceId,
      workflowId: wf.id,
      triggerEventId: null,
      idempotencyKey: idemKey,
      status: "skipped",
      startedAt: now,
      completedAt: now,
      errorCode: null,
      errorMessage: "Workflow conditions were not met.",
      retryCount: 0,
      createdAt: now,
    };
    await ctx.db.insert(automationExecutions).values(skipped);
    return c.json({ execution: skipped, conditionsMet: false, duplicate: false }, 200);
  }

  await ctx.db.insert(automationExecutions).values({
    id: execId,
    workspaceId: ctx.workspaceId,
    workflowId: wf.id,
    triggerEventId: null,
    idempotencyKey: idemKey,
    status: "running",
    startedAt: now,
    completedAt: null,
    errorCode: null,
    errorMessage: null,
    retryCount: 0,
    createdAt: now,
  });

  let awaitingApproval = false;
  for (const act of actions) {
    const meta = ACTION_REGISTRY[act.type as ActionType];
    const actExecId = uid();
    if (!meta) {
      await ctx.db.insert(automationActionExecutions).values({
        id: actExecId,
        workspaceId: ctx.workspaceId,
        executionId: execId,
        actionType: act.type,
        actionConfigJson: JSON.stringify(act),
        status: "failed",
        resultJson: "{}",
        errorMessage: "Action type is not in allowlist.",
        createdAt: now,
        completedAt: now,
      });
      continue;
    }

    if (meta.requiresApproval) {
      awaitingApproval = true;
      await ctx.db.insert(automationActionExecutions).values({
        id: actExecId,
        workspaceId: ctx.workspaceId,
        executionId: execId,
        actionType: act.type,
        actionConfigJson: JSON.stringify(act),
        status: "awaiting_approval",
        resultJson: "{}",
        errorMessage: null,
        createdAt: now,
        completedAt: null,
      });
      await ctx.db.insert(aiActionApprovals).values({
        id: uid(),
        workspaceId: ctx.workspaceId,
        executionId: execId,
        actionExecutionId: actExecId,
        title: act.title || meta.label,
        actionType: act.type,
        proposedActionJson: JSON.stringify({ ...act, triggerPayload: body.payload ?? {} }),
        status: "pending",
        requestedBy: ctx.authUser.id,
        reviewedBy: null,
        reviewedAt: null,
        expiresAt: new Date(Date.now() + 7 * 86400_000).toISOString(),
        createdAt: now,
      });
      await ctx.db.insert(inAppNotifications).values({
        id: uid(),
        workspaceId: ctx.workspaceId,
        userId: ctx.authUser.id,
        category: "approval",
        title: `Approval needed: ${act.title || meta.label}`,
        message: `Workflow "${wf.name}" prepared an action awaiting your confirmation.`,
        isRead: false,
        linkPath: "/app/approvals",
        createdAt: now,
      });
    } else {
      // Safe, non-consequential action execution
      await ctx.db.insert(inAppNotifications).values({
        id: uid(),
        workspaceId: ctx.workspaceId,
        userId: ctx.authUser.id,
        category: "automation",
        title: act.title || `${wf.name}: ${meta.label}`,
        message: act.message || `Executed by workflow "${wf.name}".`,
        isRead: false,
        linkPath: "/app/activity",
        createdAt: now,
      });
      await ctx.db.insert(automationActionExecutions).values({
        id: actExecId,
        workspaceId: ctx.workspaceId,
        executionId: execId,
        actionType: act.type,
        actionConfigJson: JSON.stringify(act),
        status: "completed",
        resultJson: JSON.stringify({ executed: true }),
        errorMessage: null,
        createdAt: now,
        completedAt: now,
      });
    }
  }

  const finalStatus = awaitingApproval ? "awaiting_approval" : "completed";
  await ctx.db
    .update(automationExecutions)
    .set({ status: finalStatus, completedAt: awaitingApproval ? null : new Date().toISOString() })
    .where(eq(automationExecutions.id, execId));

  const [execRow] = await ctx.db.select().from(automationExecutions).where(eq(automationExecutions.id, execId)).limit(1);
  return c.json({ execution: execRow, conditionsMet: true, awaitingApproval, duplicate: false }, 201);
});

// =============================================================================
// 5. Execution Activity Center
// =============================================================================
phase7Routes.get("/executions", async (c) => {
  const ctx = await resolveCtx(c);
  const status = c.req.query("status");
  const conds = [eq(automationExecutions.workspaceId, ctx.workspaceId)];
  if (status && status !== "all") conds.push(eq(automationExecutions.status, status));
  const [execs, wfs] = await Promise.all([
    ctx.db.select().from(automationExecutions).where(and(...conds)).orderBy(desc(automationExecutions.createdAt)).limit(100),
    ctx.db.select({ id: automationWorkflows.id, name: automationWorkflows.name, triggerType: automationWorkflows.triggerType }).from(automationWorkflows).where(eq(automationWorkflows.workspaceId, ctx.workspaceId)),
  ]);
  const wMap = new Map(wfs.map((w) => [w.id, w]));
  return c.json({
    executions: execs.map((e) => ({
      ...e,
      workflowName: wMap.get(e.workflowId)?.name ?? "Workflow",
      triggerType: wMap.get(e.workflowId)?.triggerType ?? "",
    })),
  });
});

// =============================================================================
// 6. Approval Center
// =============================================================================
phase7Routes.get("/approvals", async (c) => {
  const ctx = await resolveCtx(c);
  const status = c.req.query("status");
  const conds = [eq(aiActionApprovals.workspaceId, ctx.workspaceId)];
  if (status && status !== "all") conds.push(eq(aiActionApprovals.status, status));
  const rows = await ctx.db
    .select()
    .from(aiActionApprovals)
    .where(and(...conds))
    .orderBy(desc(aiActionApprovals.createdAt))
    .limit(100);
  return c.json({
    approvals: rows.map((r) => ({ ...r, proposedAction: JSON.parse(r.proposedActionJson || "{}") })),
  });
});

phase7Routes.post("/approvals/:id/approve", async (c) => {
  const ctx = await resolveCtx(c);
  const id = c.req.param("id");
  const [row] = await ctx.db
    .select()
    .from(aiActionApprovals)
    .where(and(eq(aiActionApprovals.id, id), eq(aiActionApprovals.workspaceId, ctx.workspaceId)))
    .limit(1);
  if (!row) return c.json({ error: "Approval not found." }, 404);
  if (row.status !== "pending") return c.json({ error: `Approval already ${row.status}.`, code: "ALREADY_RESOLVED" }, 409);
  if (row.expiresAt && row.expiresAt < new Date().toISOString()) {
    await ctx.db.update(aiActionApprovals).set({ status: "expired" }).where(eq(aiActionApprovals.id, id));
    return c.json({ error: "This approval request has expired.", code: "EXPIRED" }, 410);
  }

  const now = new Date().toISOString();
  await ctx.db
    .update(aiActionApprovals)
    .set({ status: "approved", reviewedBy: ctx.authUser.id, reviewedAt: now })
    .where(eq(aiActionApprovals.id, id));

  if (row.actionExecutionId) {
    await ctx.db
      .update(automationActionExecutions)
      .set({ status: "completed", resultJson: JSON.stringify({ approvedBy: ctx.authUser.id }), completedAt: now })
      .where(eq(automationActionExecutions.id, row.actionExecutionId));
  }
  if (row.executionId) {
    await ctx.db
      .update(automationExecutions)
      .set({ status: "completed", completedAt: now })
      .where(eq(automationExecutions.id, row.executionId));
  }
  await ctx.db.insert(inAppNotifications).values({
    id: uid(),
    workspaceId: ctx.workspaceId,
    userId: ctx.authUser.id,
    category: "approval",
    title: `Approved: ${row.title}`,
    message: "The proposed action was approved and recorded.",
    isRead: false,
    linkPath: "/app/approvals",
    createdAt: now,
  });

  return c.json({ ok: true, status: "approved" });
});

phase7Routes.post("/approvals/:id/reject", async (c) => {
  const ctx = await resolveCtx(c);
  const id = c.req.param("id");
  const [row] = await ctx.db
    .select()
    .from(aiActionApprovals)
    .where(and(eq(aiActionApprovals.id, id), eq(aiActionApprovals.workspaceId, ctx.workspaceId)))
    .limit(1);
  if (!row) return c.json({ error: "Approval not found." }, 404);
  if (row.status !== "pending") return c.json({ error: `Approval already ${row.status}.` }, 409);

  const now = new Date().toISOString();
  await ctx.db
    .update(aiActionApprovals)
    .set({ status: "rejected", reviewedBy: ctx.authUser.id, reviewedAt: now })
    .where(eq(aiActionApprovals.id, id));
  if (row.actionExecutionId) {
    await ctx.db
      .update(automationActionExecutions)
      .set({ status: "cancelled", completedAt: now })
      .where(eq(automationActionExecutions.id, row.actionExecutionId));
  }
  if (row.executionId) {
    await ctx.db
      .update(automationExecutions)
      .set({ status: "cancelled", completedAt: now })
      .where(eq(automationExecutions.id, row.executionId));
  }
  return c.json({ ok: true, status: "rejected" });
});

// =============================================================================
// 7. AI Report Generator (On-screen + CSV)
// =============================================================================
phase7Routes.get("/reports", async (c) => {
  const ctx = await resolveCtx(c);
  const rows = await ctx.db
    .select()
    .from(aiGeneratedReports)
    .where(eq(aiGeneratedReports.workspaceId, ctx.workspaceId))
    .orderBy(desc(aiGeneratedReports.createdAt))
    .limit(30);
  return c.json({
    reports: rows.map((r) => ({ ...r, metrics: JSON.parse(r.metricsJson || "{}") })),
  });
});

phase7Routes.post("/reports/generate", async (c) => {
  const ctx = await resolveCtx(c);
  const body = (await c.req.json().catch(() => ({}))) as { prompt?: string; reportType?: string };
  const prompt = (body.prompt || "Summarize my workspace performance").trim();
  const isBiz = ctx.workspaceType === "business";

  let metrics: Record<string, number | string> = {};
  let narrative = "";
  if (isBiz) {
    const [txs, exps] = await Promise.all([
      ctx.db.select().from(businessTransactions).where(eq(businessTransactions.workspaceId, ctx.workspaceId)),
      ctx.db.select().from(businessExpenses).where(eq(businessExpenses.workspaceId, ctx.workspaceId)),
    ]);
    const salesMinor = txs.reduce((s, t) => s + t.totalMinor, 0);
    const expMinor = exps.filter((e) => !e.archivedAt).reduce((s, e) => s + e.amountMinor, 0);
    metrics = { transactions: txs.length, salesMinor, expensesMinor: expMinor, operatingMinor: salesMinor - expMinor };
    narrative = `Informational management summary based on ${txs.length} transaction(s) and ${exps.filter((e) => !e.archivedAt).length} active expense(s). Recorded sales: ${php(salesMinor)}. Recorded expenses: ${php(expMinor)}. Simplified operating result: ${php(salesMinor - expMinor)}. Not an audited statement or BIR tax document.`;
  } else {
    const [pTasks, pExp] = await Promise.all([
      ctx.db.select().from(personalTasks).where(eq(personalTasks.workspaceId, ctx.workspaceId)),
      ctx.db.select().from(personalExpenses).where(eq(personalExpenses.workspaceId, ctx.workspaceId)),
    ]);
    const expMinor = pExp.reduce((s, e) => s + e.amountMinor, 0);
    metrics = { totalTasks: pTasks.length, completedTasks: pTasks.filter((t) => t.status === "completed").length, expensesMinor: expMinor };
    narrative = `Personal summary based on ${pTasks.length} recorded task(s) (${metrics.completedTasks} completed) and ${pExp.length} expense(s) totaling ${php(expMinor)}.`;
  }

  const row = {
    id: uid(),
    workspaceId: ctx.workspaceId,
    reportType: body.reportType || (isBiz ? "business_summary" : "personal_summary"),
    title: prompt.slice(0, 120),
    parametersJson: JSON.stringify({ prompt }),
    metricsJson: JSON.stringify(metrics),
    narrative,
    generatedBy: ctx.authUser.id,
    createdAt: new Date().toISOString(),
  };
  await ctx.db.insert(aiGeneratedReports).values(row);
  return c.json({ report: { ...row, metrics } }, 201);
});

phase7Routes.get("/reports/:id/csv", async (c) => {
  const ctx = await resolveCtx(c);
  const id = c.req.param("id");
  const [row] = await ctx.db
    .select()
    .from(aiGeneratedReports)
    .where(and(eq(aiGeneratedReports.id, id), eq(aiGeneratedReports.workspaceId, ctx.workspaceId)))
    .limit(1);
  if (!row) return c.json({ error: "Report not found." }, 404);
  const metrics = JSON.parse(row.metricsJson || "{}") as Record<string, unknown>;
  const lines = [
    "Metric,Value",
    ...Object.entries(metrics).map(([k, v]) => `"${k}","${String(v)}"`),
  ];
  return new Response(lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="solvia-ai-report-${id.slice(0, 8)}.csv"`,
    },
  });
});

// =============================================================================
// 8. In-App Notifications
// =============================================================================
phase7Routes.get("/notifications", async (c) => {
  const ctx = await resolveCtx(c);
  const rows = await ctx.db
    .select()
    .from(inAppNotifications)
    .where(and(eq(inAppNotifications.workspaceId, ctx.workspaceId), eq(inAppNotifications.userId, ctx.authUser.id)))
    .orderBy(desc(inAppNotifications.createdAt))
    .limit(50);
  return c.json({
    unreadCount: rows.filter((r) => !r.isRead).length,
    notifications: rows,
  });
});

phase7Routes.post("/notifications/:id/read", async (c) => {
  const ctx = await resolveCtx(c);
  const id = c.req.param("id");
  await ctx.db
    .update(inAppNotifications)
    .set({ isRead: true })
    .where(and(eq(inAppNotifications.id, id), eq(inAppNotifications.workspaceId, ctx.workspaceId), eq(inAppNotifications.userId, ctx.authUser.id)));
  return c.json({ ok: true });
});

phase7Routes.post("/notifications/read-all", async (c) => {
  const ctx = await resolveCtx(c);
  await ctx.db
    .update(inAppNotifications)
    .set({ isRead: true })
    .where(and(eq(inAppNotifications.workspaceId, ctx.workspaceId), eq(inAppNotifications.userId, ctx.authUser.id)));
  return c.json({ ok: true });
});
