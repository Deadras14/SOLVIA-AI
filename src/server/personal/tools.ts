// Approved personal tools. These functions are ONLY called after a user
// explicitly approves a pending proposal (see proposals.ts). Each validates
// its payload, enforces workspace + owner scoping, and returns the created row.

import { and, eq, isNull } from "drizzle-orm";
import {
  documents,
  personalExpenses,
  personalReminders,
  personalTasks,
  schema,
} from "../../../worker/db/schema";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { serializeExpense, serializeReminder, serializeTask } from "./serialize";
import {
  toolExpensePayloadSchema,
  toolReminderPayloadSchema,
  toolTaskPayloadSchema,
} from "./validation";
import { serializeRepeatRule } from "@/lib/personal/recurrence";

export interface ToolExecutionContext {
  workspaceId: string;
  ownerUserId: string;
  /** Must be true only when invoked from an explicit approval flow. */
  approved: boolean;
  nowIso?: string;
}

export type ToolExecutionResult =
  | {
      ok: true;
      toolName: string;
      resourceType: "task" | "expense" | "reminder";
      resourceId: string;
      record: Record<string, unknown>;
    }
  | {
      ok: false;
      code: "VALIDATION_ERROR" | "NOT_FOUND" | "UNAUTHORIZED_TOOL" | "UNSUPPORTED_TOOL";
      error: string;
      details?: unknown;
    };

/** Returns true when the expense/reminder payload references a document owned by this workspace. */
export async function resolvePersonalDocument(
  db: DrizzleD1Database<typeof schema>,
  workspaceId: string,
  documentId: string | null | undefined
): Promise<{ ok: true; id: string | null } | { ok: false; error: string }> {
  if (!documentId) return { ok: true, id: null };
  const rows = await db
    .select({ id: documents.id })
    .from(documents)
    .where(
      and(
        eq(documents.id, documentId),
        eq(documents.workspaceId, workspaceId),
        isNull(documents.deletedAt)
      )
    )
    .limit(1);
  if (!rows[0]) return { ok: false, error: "Document not found in this workspace." };
  return { ok: true, id: rows[0].id };
}

export async function executePersonalTool(
  db: DrizzleD1Database<typeof schema>,
  toolName: string,
  rawPayload: unknown,
  ctx: ToolExecutionContext
): Promise<ToolExecutionResult> {
  if (!ctx.approved) {
    return {
      ok: false,
      code: "UNAUTHORIZED_TOOL",
      error: "This action requires explicit user approval before it can run.",
    };
  }
  const nowIso = ctx.nowIso ?? new Date().toISOString();

  if (toolName === "create_personal_task") {
    const parsed = toolTaskPayloadSchema.safeParse(rawPayload);
    if (!parsed.success) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        error: "Invalid task payload.",
        details: parsed.error.flatten().fieldErrors,
      };
    }
    const d = parsed.data;
    const id = crypto.randomUUID();
    const completing = d.status === "completed";
    const row = {
      id,
      workspaceId: ctx.workspaceId,
      ownerUserId: ctx.ownerUserId,
      title: d.title,
      description: d.description ?? null,
      category: d.category,
      priority: d.priority,
      status: d.status,
      dueAt: d.dueAt ? new Date(d.dueAt).toISOString() : null,
      completedAt: completing ? nowIso : null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await db.insert(personalTasks).values(row);
    return {
      ok: true,
      toolName,
      resourceType: "task",
      resourceId: id,
      record: serializeTask(row),
    };
  }

  if (toolName === "create_personal_expense") {
    const parsed = toolExpensePayloadSchema.safeParse(rawPayload);
    if (!parsed.success) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        error: "Invalid expense payload.",
        details: parsed.error.flatten().fieldErrors,
      };
    }
    const d = parsed.data;
    const doc = await resolvePersonalDocument(db, ctx.workspaceId, d.documentId);
    if (!doc.ok) return { ok: false, code: "NOT_FOUND", error: doc.error };

    const id = crypto.randomUUID();
    const row = {
      id,
      workspaceId: ctx.workspaceId,
      ownerUserId: ctx.ownerUserId,
      description: d.description,
      amountMinor: d.amountMinor,
      currency: d.currency,
      category: d.category,
      paymentMethod: d.paymentMethod,
      transactionDate: d.transactionDate,
      documentId: doc.id,
      notes: d.notes ?? null,
      deletedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await db.insert(personalExpenses).values(row);
    return {
      ok: true,
      toolName,
      resourceType: "expense",
      resourceId: id,
      record: serializeExpense(row),
    };
  }

  if (toolName === "create_personal_reminder") {
    const parsed = toolReminderPayloadSchema.safeParse(rawPayload);
    if (!parsed.success) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        error: "Invalid reminder payload.",
        details: parsed.error.flatten().fieldErrors,
      };
    }
    const d = parsed.data;
    const doc = await resolvePersonalDocument(db, ctx.workspaceId, d.documentId);
    if (!doc.ok) return { ok: false, code: "NOT_FOUND", error: doc.error };

    const id = crypto.randomUUID();
    const row = {
      id,
      workspaceId: ctx.workspaceId,
      ownerUserId: ctx.ownerUserId,
      title: d.title,
      description: d.description ?? null,
      remindAt: new Date(d.remindAt).toISOString(),
      timezone: d.timezone,
      repeatRule: serializeRepeatRule(d.repeatRule),
      status: "scheduled",
      documentId: doc.id,
      completedAt: null,
      lastNotifiedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await db.insert(personalReminders).values(row);
    return {
      ok: true,
      toolName,
      resourceType: "reminder",
      resourceId: id,
      record: serializeReminder(row),
    };
  }

  return { ok: false, code: "UNSUPPORTED_TOOL", error: `Unknown or disallowed tool: ${toolName}` };
}
