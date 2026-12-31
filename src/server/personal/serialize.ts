// Shared row → API JSON serializers for Phase 4 personal records.
import {
  personalActivities,
  personalBudgets,
  personalExpenses,
  personalInsights,
  personalReminders,
  personalTasks,
  assistantActionProposals,
} from "../../../worker/db/schema";
import { parseRepeatRuleJson } from "@/lib/personal/recurrence";
import type { InferSelectModel } from "drizzle-orm";

type TaskRow = InferSelectModel<typeof personalTasks>;
type ReminderRow = InferSelectModel<typeof personalReminders>;
type ExpenseRow = InferSelectModel<typeof personalExpenses>;
type BudgetRow = InferSelectModel<typeof personalBudgets>;
type ActivityRow = InferSelectModel<typeof personalActivities>;
type InsightRow = InferSelectModel<typeof personalInsights>;
type ProposalRow = InferSelectModel<typeof assistantActionProposals>;

export function serializeTask(row: TaskRow) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    title: row.title,
    description: row.description,
    category: row.category,
    priority: row.priority,
    status: row.status,
    dueAt: row.dueAt,
    completedAt: row.completedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function serializeReminder(row: ReminderRow) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    title: row.title,
    description: row.description,
    remindAt: row.remindAt,
    timezone: row.timezone,
    repeatRule: parseRepeatRuleJson(row.repeatRule),
    status: row.status,
    documentId: row.documentId,
    completedAt: row.completedAt,
    lastNotifiedAt: row.lastNotifiedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function serializeExpense(row: ExpenseRow) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    description: row.description,
    amountMinor: row.amountMinor,
    currency: row.currency,
    category: row.category,
    paymentMethod: row.paymentMethod,
    transactionDate: row.transactionDate,
    documentId: row.documentId,
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function serializeBudget(
  row: BudgetRow,
  categories: Array<{ id: string; category: string; limitMinor: number }>
) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    name: row.name,
    periodStart: row.periodStart,
    periodEnd: row.periodEnd,
    totalLimitMinor: row.totalLimitMinor,
    currency: row.currency,
    status: row.status,
    categories: categories.map((c) => ({
      id: c.id,
      category: c.category,
      limitMinor: c.limitMinor,
    })),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function serializeActivity(row: ActivityRow) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    title: row.title,
    description: row.description,
    category: row.category,
    location: row.location,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    allDay: row.allDay,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function serializeProposal(row: ProposalRow) {
  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(row.payloadJson) as Record<string, unknown>;
  } catch {
    payload = {};
  }
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    toolName: row.toolName,
    payload,
    summary: row.summary,
    language: row.language,
    source: row.source,
    sourceDocumentId: row.sourceDocumentId,
    status: row.status,
    resultResourceId: row.resultResourceId,
    errorMessage: row.errorMessage,
    resolvedAt: row.resolvedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function serializeInsight(row: InsightRow) {
  let snapshot: Record<string, unknown> = {};
  try {
    snapshot = JSON.parse(row.snapshotJson) as Record<string, unknown>;
  } catch {
    snapshot = {};
  }
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    kind: row.kind,
    periodStart: row.periodStart,
    periodEnd: row.periodEnd,
    language: row.language,
    summaryText: row.summaryText,
    snapshot,
    provider: row.provider,
    model: row.model,
    isDemo: row.isDemo,
    generationCount: row.generationCount,
    generatedAt: row.generatedAt,
  };
}
