// Read models for Personal Life Management: budget progress, dashboard
// overview, daily/weekly insight snapshots and spending trends.
// Every query is restricted by BOTH workspace_id and owner_user_id.

import { and, asc, desc, eq, gte, inArray, isNull, lt, lte } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import {
  personalActivities,
  personalBudgets,
  personalBudgetCategories,
  personalExpenses,
  personalInsights,
  personalReminders,
  personalTasks,
  schema,
} from "../../../worker/db/schema";
import { parseRepeatRuleJson } from "@/lib/personal/recurrence";
import { percentOf, sumMinor } from "@/lib/personal/money";
import {
  addDaysToDateString,
  dateStringInTz,
  endOfDayExclusiveUtcIso,
  formatTimeInTz,
  monthRangeOfMonthString,
  startOfDayUtcIso,
  weekRangeOfDateString,
} from "@/lib/personal/timezone";
import {
  serializeBudget,
  serializeExpense,
  serializeInsight,
  serializeReminder,
  serializeTask,
} from "./serialize";

export type PersonalDb = DrizzleD1Database<typeof schema>;

export interface PersonalContext {
  workspaceId: string;
  ownerUserId: string;
  currency?: string;
}

type BudgetRow = typeof personalBudgets.$inferSelect;
type BudgetCategoryRow = typeof personalBudgetCategories.$inferSelect;
type ExpenseRow = typeof personalExpenses.$inferSelect;

export interface CategoryProgress {
  category: string;
  limitMinor: number;
  spentMinor: number;
  remainingMinor: number;
  percentUsed: number | null;
  overAllocation: boolean;
}

export interface BudgetProgress {
  totalLimitMinor: number;
  totalSpentMinor: number;
  remainingMinor: number;
  percentUsed: number | null;
  overBudget: boolean;
  unallocatedMinor: number;
  allocatedMinor: number;
  transactionCount: number;
  categories: CategoryProgress[];
  spentWithoutCategoryLimit: Array<{ category: string; spentMinor: number }>;
}

export function computeBudgetProgress(
  budget: Pick<BudgetRow, "totalLimitMinor" | "periodStart" | "periodEnd">,
  categories: Array<Pick<BudgetCategoryRow, "category" | "limitMinor">>,
  expenses: Array<Pick<ExpenseRow, "amountMinor" | "category" | "transactionDate">>
): BudgetProgress {
  const inPeriod = expenses.filter(
    (e) => e.transactionDate >= budget.periodStart && e.transactionDate <= budget.periodEnd
  );

  const spentByCategory = new Map<string, number>();
  for (const e of inPeriod) {
    spentByCategory.set(e.category, (spentByCategory.get(e.category) ?? 0) + e.amountMinor);
  }

  const limitByCategory = new Map(categories.map((c) => [c.category, c.limitMinor]));
  const categoryProgress: CategoryProgress[] = categories.map((c) => {
    const spent = spentByCategory.get(c.category) ?? 0;
    const remaining = c.limitMinor - spent;
    return {
      category: c.category,
      limitMinor: c.limitMinor,
      spentMinor: spent,
      remainingMinor: remaining,
      percentUsed: percentOf(spent, c.limitMinor),
      overAllocation: spent > c.limitMinor,
    };
  });

  const spentWithoutCategoryLimit: Array<{ category: string; spentMinor: number }> = [];
  for (const [category, spent] of spentByCategory) {
    if (!limitByCategory.has(category) && spent > 0) {
      spentWithoutCategoryLimit.push({ category, spentMinor: spent });
    }
  }
  spentWithoutCategoryLimit.sort((a, b) => b.spentMinor - a.spentMinor);

  const totalSpentMinor = sumMinor(inPeriod.map((e) => e.amountMinor));
  const allocatedMinor = sumMinor(categories.map((c) => c.limitMinor));
  const remainingMinor = budget.totalLimitMinor - totalSpentMinor;

  return {
    totalLimitMinor: budget.totalLimitMinor,
    totalSpentMinor,
    remainingMinor,
    percentUsed: percentOf(totalSpentMinor, budget.totalLimitMinor),
    overBudget: remainingMinor < 0,
    unallocatedMinor: budget.totalLimitMinor - allocatedMinor,
    allocatedMinor,
    transactionCount: inPeriod.length,
    categories: categoryProgress,
    spentWithoutCategoryLimit,
  };
}

export async function listBudgetsWithProgress(
  db: PersonalDb,
  ctx: PersonalContext,
  options?: { status?: "active" | "archived" | "all" }
) {
  const status = options?.status ?? "all";
  const budgetConditions = [
    eq(personalBudgets.workspaceId, ctx.workspaceId),
    eq(personalBudgets.ownerUserId, ctx.ownerUserId),
  ];
  if (status !== "all") budgetConditions.push(eq(personalBudgets.status, status));

  const budgets = await db
    .select()
    .from(personalBudgets)
    .where(and(...budgetConditions))
    .orderBy(desc(personalBudgets.periodStart), desc(personalBudgets.createdAt));

  if (budgets.length === 0) return [];

  const budgetIds = budgets.map((b) => b.id);
  const categoryRows = await db
    .select()
    .from(personalBudgetCategories)
    .where(
      and(
        eq(personalBudgetCategories.workspaceId, ctx.workspaceId),
        inArray(personalBudgetCategories.budgetId, budgetIds)
      )
    )
    .orderBy(asc(personalBudgetCategories.category));

  const earliest = budgets.reduce(
    (min, b) => (b.periodStart < min ? b.periodStart : min),
    budgets[0].periodStart
  );
  const latest = budgets.reduce(
    (max, b) => (b.periodEnd > max ? b.periodEnd : max),
    budgets[0].periodEnd
  );

  const expenses = await db
    .select({
      amountMinor: personalExpenses.amountMinor,
      category: personalExpenses.category,
      transactionDate: personalExpenses.transactionDate,
    })
    .from(personalExpenses)
    .where(
      and(
        eq(personalExpenses.workspaceId, ctx.workspaceId),
        eq(personalExpenses.ownerUserId, ctx.ownerUserId),
        isNull(personalExpenses.deletedAt),
        gte(personalExpenses.transactionDate, earliest),
        lte(personalExpenses.transactionDate, latest)
      )
    );

  return budgets.map((budget) => {
    const cats = categoryRows.filter((c) => c.budgetId === budget.id);
    return {
      ...serializeBudget(budget, cats),
      progress: computeBudgetProgress(budget, cats, expenses),
    };
  });
}

export async function getBudgetWithProgress(
  db: PersonalDb,
  ctx: PersonalContext,
  budgetId: string
) {
  const rows = await db
    .select()
    .from(personalBudgets)
    .where(
      and(
        eq(personalBudgets.id, budgetId),
        eq(personalBudgets.workspaceId, ctx.workspaceId),
        eq(personalBudgets.ownerUserId, ctx.ownerUserId)
      )
    )
    .limit(1);
  const budget = rows[0];
  if (!budget) return null;

  const cats = await db
    .select()
    .from(personalBudgetCategories)
    .where(
      and(
        eq(personalBudgetCategories.budgetId, budget.id),
        eq(personalBudgetCategories.workspaceId, ctx.workspaceId)
      )
    )
    .orderBy(asc(personalBudgetCategories.category));

  const expenses = await db
    .select({
      amountMinor: personalExpenses.amountMinor,
      category: personalExpenses.category,
      transactionDate: personalExpenses.transactionDate,
    })
    .from(personalExpenses)
    .where(
      and(
        eq(personalExpenses.workspaceId, ctx.workspaceId),
        eq(personalExpenses.ownerUserId, ctx.ownerUserId),
        isNull(personalExpenses.deletedAt),
        gte(personalExpenses.transactionDate, budget.periodStart),
        lte(personalExpenses.transactionDate, budget.periodEnd)
      )
    );

  return {
    ...serializeBudget(budget, cats),
    progress: computeBudgetProgress(budget, cats, expenses),
  };
}

export async function getExpenseTotalsByCategory(
  db: PersonalDb,
  ctx: PersonalContext,
  from: string,
  to: string
) {
  const rows = await db
    .select({
      amountMinor: personalExpenses.amountMinor,
      category: personalExpenses.category,
      currency: personalExpenses.currency,
    })
    .from(personalExpenses)
    .where(
      and(
        eq(personalExpenses.workspaceId, ctx.workspaceId),
        eq(personalExpenses.ownerUserId, ctx.ownerUserId),
        isNull(personalExpenses.deletedAt),
        gte(personalExpenses.transactionDate, from),
        lte(personalExpenses.transactionDate, to)
      )
    );

  const byCategory = new Map<string, { totalMinor: number; count: number }>();
  for (const r of rows) {
    const prev = byCategory.get(r.category) ?? { totalMinor: 0, count: 0 };
    byCategory.set(r.category, {
      totalMinor: prev.totalMinor + r.amountMinor,
      count: prev.count + 1,
    });
  }
  const categories = Array.from(byCategory.entries())
    .map(([category, v]) => ({ category, ...v }))
    .sort((a, b) => b.totalMinor - a.totalMinor);

  return {
    from,
    to,
    totalMinor: sumMinor(rows.map((r) => r.amountMinor)),
    count: rows.length,
    categories,
  };
}

// =============================================================================
// Daily & Weekly snapshots (authoritative records; used by insights + dashboard)
// =============================================================================
export interface DailySnapshot {
  kind: "daily";
  date: string;
  timezone: string;
  rangeStartUtc: string;
  rangeEndUtc: string;
  tasksScheduled: {
    count: number;
    completedCount: number;
    items: Array<{ title: string; status: string; priority: string; dueAt: string | null }>;
  };
  tasksCompleted: {
    count: number;
    items: Array<{ title: string; completedAt: string | null }>;
  };
  remindersUpcoming: {
    count: number;
    items: Array<{ title: string; remindAt: string; status: string }>;
  };
  expenses: {
    count: number;
    totalMinor: number;
    currency: string;
    byCategory: Array<{ category: string; totalMinor: number; count: number }>;
  };
  budgets: Array<{
    name: string;
    periodStart: string;
    periodEnd: string;
    totalLimitMinor: number;
    spentMinor: number;
    remainingMinor: number;
    percentUsed: number | null;
    overBudget: boolean;
  }>;
}

export async function buildDailySnapshot(
  db: PersonalDb,
  ctx: PersonalContext,
  date: string,
  tz: string
): Promise<DailySnapshot> {
  const rangeStartUtc = startOfDayUtcIso(date, tz);
  const rangeEndUtc = endOfDayExclusiveUtcIso(date, tz);
  const base = [
    eq(personalTasks.workspaceId, ctx.workspaceId),
    eq(personalTasks.ownerUserId, ctx.ownerUserId),
  ];

  const dueTasks = await db
    .select()
    .from(personalTasks)
    .where(
      and(
        ...base,
        gte(personalTasks.dueAt, rangeStartUtc),
        lt(personalTasks.dueAt, rangeEndUtc)
      )
    )
    .orderBy(asc(personalTasks.dueAt));

  const completedTasks = await db
    .select()
    .from(personalTasks)
    .where(
      and(
        ...base,
        gte(personalTasks.completedAt, rangeStartUtc),
        lt(personalTasks.completedAt, rangeEndUtc)
      )
    )
    .orderBy(asc(personalTasks.completedAt));

  const reminders = await db
    .select()
    .from(personalReminders)
    .where(
      and(
        eq(personalReminders.workspaceId, ctx.workspaceId),
        eq(personalReminders.ownerUserId, ctx.ownerUserId),
        eq(personalReminders.status, "scheduled"),
        gte(personalReminders.remindAt, rangeStartUtc),
        lt(personalReminders.remindAt, rangeEndUtc)
      )
    )
    .orderBy(asc(personalReminders.remindAt));

  const expenseRows = await db
    .select({
      amountMinor: personalExpenses.amountMinor,
      category: personalExpenses.category,
      currency: personalExpenses.currency,
    })
    .from(personalExpenses)
    .where(
      and(
        eq(personalExpenses.workspaceId, ctx.workspaceId),
        eq(personalExpenses.ownerUserId, ctx.ownerUserId),
        isNull(personalExpenses.deletedAt),
        eq(personalExpenses.transactionDate, date)
      )
    );

  const byCat = new Map<string, { totalMinor: number; count: number }>();
  for (const e of expenseRows) {
    const prev = byCat.get(e.category) ?? { totalMinor: 0, count: 0 };
    byCat.set(e.category, {
      totalMinor: prev.totalMinor + e.amountMinor,
      count: prev.count + 1,
    });
  }

  const budgets = await db
    .select()
    .from(personalBudgets)
    .where(
      and(
        eq(personalBudgets.workspaceId, ctx.workspaceId),
        eq(personalBudgets.ownerUserId, ctx.ownerUserId),
        eq(personalBudgets.status, "active"),
        lte(personalBudgets.periodStart, date),
        gte(personalBudgets.periodEnd, date)
      )
    )
    .orderBy(desc(personalBudgets.periodStart))
    .limit(3);

  let budgetSummaries: DailySnapshot["budgets"] = [];
  if (budgets.length > 0) {
    const ids = budgets.map((b) => b.id);
    const cats = await db
      .select()
      .from(personalBudgetCategories)
      .where(
        and(
          eq(personalBudgetCategories.workspaceId, ctx.workspaceId),
          inArray(personalBudgetCategories.budgetId, ids)
        )
      );
    const periodExpenses = await db
      .select({
        amountMinor: personalExpenses.amountMinor,
        category: personalExpenses.category,
        transactionDate: personalExpenses.transactionDate,
      })
      .from(personalExpenses)
      .where(
        and(
          eq(personalExpenses.workspaceId, ctx.workspaceId),
          eq(personalExpenses.ownerUserId, ctx.ownerUserId),
          isNull(personalExpenses.deletedAt),
          gte(personalExpenses.transactionDate, budgets[budgets.length - 1].periodStart),
          lte(personalExpenses.transactionDate, budgets[0].periodEnd)
        )
      );
    budgetSummaries = budgets.map((b) => {
      const p = computeBudgetProgress(
        b,
        cats.filter((c) => c.budgetId === b.id),
        periodExpenses
      );
      return {
        name: b.name,
        periodStart: b.periodStart,
        periodEnd: b.periodEnd,
        totalLimitMinor: p.totalLimitMinor,
        spentMinor: p.totalSpentMinor,
        remainingMinor: p.remainingMinor,
        percentUsed: p.percentUsed,
        overBudget: p.overBudget,
      };
    });
  }

  return {
    kind: "daily",
    date,
    timezone: tz,
    rangeStartUtc,
    rangeEndUtc,
    tasksScheduled: {
      count: dueTasks.length,
      completedCount: dueTasks.filter((t) => t.status === "completed").length,
      items: dueTasks.slice(0, 12).map((t) => ({
        title: t.title,
        status: t.status,
        priority: t.priority,
        dueAt: t.dueAt,
      })),
    },
    tasksCompleted: {
      count: completedTasks.length,
      items: completedTasks.slice(0, 12).map((t) => ({
        title: t.title,
        completedAt: t.completedAt,
      })),
    },
    remindersUpcoming: {
      count: reminders.length,
      items: reminders.slice(0, 12).map((r) => ({
        title: r.title,
        remindAt: r.remindAt,
        status: r.status,
      })),
    },
    expenses: {
      count: expenseRows.length,
      totalMinor: sumMinor(expenseRows.map((e) => e.amountMinor)),
      currency: expenseRows[0]?.currency ?? ctx.currency ?? "PHP",
      byCategory: Array.from(byCat.entries())
        .map(([category, v]) => ({ category, ...v }))
        .sort((a, b) => b.totalMinor - a.totalMinor),
    },
    budgets: budgetSummaries,
  };
}

export interface WeeklySnapshot {
  kind: "weekly";
  weekStart: string;
  weekEnd: string;
  timezone: string;
  rangeStartUtc: string;
  rangeEndUtc: string;
  tasksCompleted: {
    count: number;
    items: Array<{ title: string; completedAt: string | null }>;
  };
  remainingTasks: {
    count: number;
    byStatus: Record<string, number>;
    items: Array<{ title: string; status: string; priority: string; dueAt: string | null }>;
  };
  upcomingDeadlines: {
    count: number;
    items: Array<{ title: string; dueAt: string | null; status: string }>;
  };
  spending: {
    count: number;
    totalMinor: number;
    currency: string;
    byCategory: Array<{ category: string; totalMinor: number; count: number }>;
  };
  budgetProgress: Array<{
    name: string;
    periodStart: string;
    periodEnd: string;
    totalLimitMinor: number;
    spentMinor: number;
    remainingMinor: number;
    percentUsed: number | null;
    overBudget: boolean;
  }>;
}

export async function buildWeeklySnapshot(
  db: PersonalDb,
  ctx: PersonalContext,
  date: string,
  tz: string
): Promise<WeeklySnapshot> {
  const { start: weekStart, end: weekEnd } = weekRangeOfDateString(date);
  const rangeStartUtc = startOfDayUtcIso(weekStart, tz);
  const rangeEndUtc = endOfDayExclusiveUtcIso(weekEnd, tz);
  const deadlineHorizonEnd = endOfDayExclusiveUtcIso(addDaysToDateString(weekEnd, 7), tz);

  const taskBase = [
    eq(personalTasks.workspaceId, ctx.workspaceId),
    eq(personalTasks.ownerUserId, ctx.ownerUserId),
  ];

  const completedTasks = await db
    .select()
    .from(personalTasks)
    .where(
      and(
        ...taskBase,
        gte(personalTasks.completedAt, rangeStartUtc),
        lt(personalTasks.completedAt, rangeEndUtc)
      )
    )
    .orderBy(asc(personalTasks.completedAt));

  const remainingTasks = await db
    .select()
    .from(personalTasks)
    .where(
      and(
        ...taskBase,
        inArray(personalTasks.status, ["pending", "in_progress"])
      )
    )
    .orderBy(asc(personalTasks.dueAt));

  const byStatus: Record<string, number> = {};
  for (const t of remainingTasks) {
    byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
  }

  const deadlines = await db
    .select()
    .from(personalTasks)
    .where(
      and(
        ...taskBase,
        inArray(personalTasks.status, ["pending", "in_progress"]),
        gte(personalTasks.dueAt, rangeStartUtc),
        lt(personalTasks.dueAt, deadlineHorizonEnd)
      )
    )
    .orderBy(asc(personalTasks.dueAt));

  const expenseRows = await db
    .select({
      amountMinor: personalExpenses.amountMinor,
      category: personalExpenses.category,
      currency: personalExpenses.currency,
    })
    .from(personalExpenses)
    .where(
      and(
        eq(personalExpenses.workspaceId, ctx.workspaceId),
        eq(personalExpenses.ownerUserId, ctx.ownerUserId),
        isNull(personalExpenses.deletedAt),
        gte(personalExpenses.transactionDate, weekStart),
        lte(personalExpenses.transactionDate, weekEnd)
      )
    );

  const byCat = new Map<string, { totalMinor: number; count: number }>();
  for (const e of expenseRows) {
    const prev = byCat.get(e.category) ?? { totalMinor: 0, count: 0 };
    byCat.set(e.category, {
      totalMinor: prev.totalMinor + e.amountMinor,
      count: prev.count + 1,
    });
  }

  const overlappingBudgets = await db
    .select()
    .from(personalBudgets)
    .where(
      and(
        eq(personalBudgets.workspaceId, ctx.workspaceId),
        eq(personalBudgets.ownerUserId, ctx.ownerUserId),
        eq(personalBudgets.status, "active"),
        lte(personalBudgets.periodStart, weekEnd),
        gte(personalBudgets.periodEnd, weekStart)
      )
    )
    .orderBy(desc(personalBudgets.periodStart))
    .limit(3);

  let budgetProgress: WeeklySnapshot["budgetProgress"] = [];
  if (overlappingBudgets.length > 0) {
    const ids = overlappingBudgets.map((b) => b.id);
    const cats = await db
      .select()
      .from(personalBudgetCategories)
      .where(
        and(
          eq(personalBudgetCategories.workspaceId, ctx.workspaceId),
          inArray(personalBudgetCategories.budgetId, ids)
        )
      );
    const earliest = overlappingBudgets.reduce(
      (min, b) => (b.periodStart < min ? b.periodStart : min),
      overlappingBudgets[0].periodStart
    );
    const latest = overlappingBudgets.reduce(
      (max, b) => (b.periodEnd > max ? b.periodEnd : max),
      overlappingBudgets[0].periodEnd
    );
    const periodExpenses = await db
      .select({
        amountMinor: personalExpenses.amountMinor,
        category: personalExpenses.category,
        transactionDate: personalExpenses.transactionDate,
      })
      .from(personalExpenses)
      .where(
        and(
          eq(personalExpenses.workspaceId, ctx.workspaceId),
          eq(personalExpenses.ownerUserId, ctx.ownerUserId),
          isNull(personalExpenses.deletedAt),
          gte(personalExpenses.transactionDate, earliest),
          lte(personalExpenses.transactionDate, latest)
        )
      );
    budgetProgress = overlappingBudgets.map((b) => {
      const p = computeBudgetProgress(
        b,
        cats.filter((c) => c.budgetId === b.id),
        periodExpenses
      );
      return {
        name: b.name,
        periodStart: b.periodStart,
        periodEnd: b.periodEnd,
        totalLimitMinor: p.totalLimitMinor,
        spentMinor: p.totalSpentMinor,
        remainingMinor: p.remainingMinor,
        percentUsed: p.percentUsed,
        overBudget: p.overBudget,
      };
    });
  }

  return {
    kind: "weekly",
    weekStart,
    weekEnd,
    timezone: tz,
    rangeStartUtc,
    rangeEndUtc,
    tasksCompleted: {
      count: completedTasks.length,
      items: completedTasks.slice(0, 15).map((t) => ({
        title: t.title,
        completedAt: t.completedAt,
      })),
    },
    remainingTasks: {
      count: remainingTasks.length,
      byStatus,
      items: remainingTasks.slice(0, 15).map((t) => ({
        title: t.title,
        status: t.status,
        priority: t.priority,
        dueAt: t.dueAt,
      })),
    },
    upcomingDeadlines: {
      count: deadlines.length,
      items: deadlines.slice(0, 15).map((t) => ({
        title: t.title,
        dueAt: t.dueAt,
        status: t.status,
      })),
    },
    spending: {
      count: expenseRows.length,
      totalMinor: sumMinor(expenseRows.map((e) => e.amountMinor)),
      currency: expenseRows[0]?.currency ?? ctx.currency ?? "PHP",
      byCategory: Array.from(byCat.entries())
        .map(([category, v]) => ({ category, ...v }))
        .sort((a, b) => b.totalMinor - a.totalMinor),
    },
    budgetProgress,
  };
}

// =============================================================================
// Calendar events & dashboard overview
// =============================================================================
export interface CalendarEvent {
  id: string;
  kind: "task" | "reminder" | "activity";
  title: string;
  description?: string | null;
  startAt: string; // ISO UTC
  endAt?: string | null;
  allDay: boolean;
  status?: string;
  priority?: string;
  category?: string;
  meta?: Record<string, unknown>;
}

export async function getCalendarEvents(
  db: PersonalDb,
  ctx: PersonalContext,
  fromDate: string,
  toDate: string,
  tz: string
): Promise<CalendarEvent[]> {
  const rangeStart = startOfDayUtcIso(fromDate, tz);
  const rangeEnd = endOfDayExclusiveUtcIso(toDate, tz);

  const [tasks, reminders, activities] = await Promise.all([
    db
      .select()
      .from(personalTasks)
      .where(
        and(
          eq(personalTasks.workspaceId, ctx.workspaceId),
          eq(personalTasks.ownerUserId, ctx.ownerUserId),
          gte(personalTasks.dueAt, rangeStart),
          lt(personalTasks.dueAt, rangeEnd)
        )
      ),
    db
      .select()
      .from(personalReminders)
      .where(
        and(
          eq(personalReminders.workspaceId, ctx.workspaceId),
          eq(personalReminders.ownerUserId, ctx.ownerUserId),
          gte(personalReminders.remindAt, rangeStart),
          lt(personalReminders.remindAt, rangeEnd)
        )
      ),
    db
      .select()
      .from(personalActivities)
      .where(
        and(
          eq(personalActivities.workspaceId, ctx.workspaceId),
          eq(personalActivities.ownerUserId, ctx.ownerUserId),
          gte(personalActivities.startsAt, rangeStart),
          lt(personalActivities.startsAt, rangeEnd)
        )
      ),
  ]);

  const events: CalendarEvent[] = [];
  for (const t of tasks) {
    if (!t.dueAt) continue;
    events.push({
      id: t.id,
      kind: "task",
      title: t.title,
      description: t.description,
      startAt: t.dueAt,
      allDay: false,
      status: t.status,
      priority: t.priority,
      category: t.category,
    });
  }
  for (const r of reminders) {
    events.push({
      id: r.id,
      kind: "reminder",
      title: r.title,
      description: r.description,
      startAt: r.remindAt,
      allDay: false,
      status: r.status,
      category: "Reminder",
      meta: { timezone: r.timezone, repeatRule: parseRepeatRuleJson(r.repeatRule) },
    });
  }
  for (const a of activities) {
    events.push({
      id: a.id,
      kind: "activity",
      title: a.title,
      description: a.description,
      startAt: a.startsAt,
      endAt: a.endsAt,
      allDay: a.allDay,
      category: a.category,
      meta: { location: a.location },
    });
  }
  events.sort((a, b) => a.startAt.localeCompare(b.startAt));
  return events;
}

export async function buildOverview(
  db: PersonalDb,
  ctx: PersonalContext,
  now: Date,
  tz: string
) {
  const today = dateStringInTz(now, tz);
  const nowIso = now.toISOString();
  const month = today.slice(0, 7);
  const monthRange = monthRangeOfMonthString(month);
  const todayStart = startOfDayUtcIso(today, tz);
  const tomorrowStart = endOfDayExclusiveUtcIso(today, tz);
  const week = weekRangeOfDateString(today);
  const weekStartUtc = startOfDayUtcIso(week.start, tz);
  const weekEndUtc = endOfDayExclusiveUtcIso(week.end, tz);

  const taskBase = [
    eq(personalTasks.workspaceId, ctx.workspaceId),
    eq(personalTasks.ownerUserId, ctx.ownerUserId),
  ];

  const [
    todayTasks,
    completedThisWeekRows,
    allCompletedCountRows,
    upcomingRemindersRows,
    overdueReminderRows,
    recentExpenseRows,
    monthExpenseRows,
  ] = await Promise.all([
    db
      .select()
      .from(personalTasks)
      .where(
        and(...taskBase, gte(personalTasks.dueAt, todayStart), lt(personalTasks.dueAt, tomorrowStart))
      )
      .orderBy(asc(personalTasks.dueAt)),
    db
      .select({ id: personalTasks.id })
      .from(personalTasks)
      .where(
        and(
          ...taskBase,
          eq(personalTasks.status, "completed"),
          gte(personalTasks.completedAt, weekStartUtc),
          lt(personalTasks.completedAt, weekEndUtc)
        )
      ),
    db
      .select({ id: personalTasks.id })
      .from(personalTasks)
      .where(and(...taskBase, eq(personalTasks.status, "completed"))),
    db
      .select()
      .from(personalReminders)
      .where(
        and(
          eq(personalReminders.workspaceId, ctx.workspaceId),
          eq(personalReminders.ownerUserId, ctx.ownerUserId),
          eq(personalReminders.status, "scheduled"),
          gte(personalReminders.remindAt, nowIso)
        )
      )
      .orderBy(asc(personalReminders.remindAt))
      .limit(5),
    db
      .select({ id: personalReminders.id })
      .from(personalReminders)
      .where(
        and(
          eq(personalReminders.workspaceId, ctx.workspaceId),
          eq(personalReminders.ownerUserId, ctx.ownerUserId),
          eq(personalReminders.status, "scheduled"),
          lt(personalReminders.remindAt, nowIso)
        )
      ),
    db
      .select()
      .from(personalExpenses)
      .where(
        and(
          eq(personalExpenses.workspaceId, ctx.workspaceId),
          eq(personalExpenses.ownerUserId, ctx.ownerUserId),
          isNull(personalExpenses.deletedAt)
        )
      )
      .orderBy(desc(personalExpenses.transactionDate), desc(personalExpenses.createdAt))
      .limit(5),
    db
      .select({
        amountMinor: personalExpenses.amountMinor,
        category: personalExpenses.category,
        currency: personalExpenses.currency,
      })
      .from(personalExpenses)
      .where(
        and(
          eq(personalExpenses.workspaceId, ctx.workspaceId),
          eq(personalExpenses.ownerUserId, ctx.ownerUserId),
          isNull(personalExpenses.deletedAt),
          gte(personalExpenses.transactionDate, monthRange.start),
          lte(personalExpenses.transactionDate, monthRange.end)
        )
      ),
  ]);

  const upcomingRemindersCount = await db
    .select({ id: personalReminders.id })
    .from(personalReminders)
    .where(
      and(
        eq(personalReminders.workspaceId, ctx.workspaceId),
        eq(personalReminders.ownerUserId, ctx.ownerUserId),
        eq(personalReminders.status, "scheduled"),
        gte(personalReminders.remindAt, nowIso)
      )
    );

  const events = await getCalendarEvents(db, ctx, today, addDaysToDateString(today, 7), tz);
  const budgets = await listBudgetsWithProgress(db, ctx, { status: "active" });

  const monthExpenseTotals = await getExpenseTotalsByCategory(
    db,
    ctx,
    monthRange.start,
    monthRange.end
  );

  const activeBudgetForToday = budgets.filter(
    (b) => b.periodStart <= today && b.periodEnd >= today
  );

  return {
    today,
    timezone: tz,
    month,
    cards: {
      tasksDueToday: todayTasks.filter((t) => t.status !== "completed" && t.status !== "archived").length,
      completedTasks: {
        total: allCompletedCountRows.length,
        thisWeek: completedThisWeekRows.length,
      },
      upcomingReminders: {
        count: upcomingRemindersCount.length,
        overdue: overdueReminderRows.length,
      },
      monthlyExpenses: {
        totalMinor: monthExpenseTotals.totalMinor,
        count: monthExpenseTotals.count,
        month,
        currency: monthExpenseRows[0]?.currency ?? ctx.currency ?? "PHP",
      },
    },
    todayTasks: todayTasks.slice(0, 6).map(serializeTask),
    completedThisWeekCount: completedThisWeekRows.length,
    upcomingReminders: upcomingRemindersRows.map(serializeReminder),
    upcomingEvents: events.slice(0, 10),
    recentExpenses: recentExpenseRows.map(serializeExpense),
    budgets: activeBudgetForToday,
    monthCategoryBreakdown: monthExpenseTotals.categories.slice(0, 6),
  };
}

export async function buildBudgetTrends(
  db: PersonalDb,
  ctx: PersonalContext,
  months: number,
  now: Date,
  tz: string
) {
  const today = dateStringInTz(now, tz);
  const [ty, tm] = today.split("-").map(Number);
  const monthKeys: string[] = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const total = ty * 12 + (tm - 1) - i;
    const y = Math.floor(total / 12);
    const m = (total % 12) + 1;
    monthKeys.push(`${y}-${String(m).padStart(2, "0")}`);
  }
  const from = `${monthKeys[0]}-01`;
  const lastRange = monthRangeOfMonthString(monthKeys[monthKeys.length - 1]);
  const to = lastRange.end;

  const rows = await db
    .select({
      amountMinor: personalExpenses.amountMinor,
      category: personalExpenses.category,
      transactionDate: personalExpenses.transactionDate,
    })
    .from(personalExpenses)
    .where(
      and(
        eq(personalExpenses.workspaceId, ctx.workspaceId),
        eq(personalExpenses.ownerUserId, ctx.ownerUserId),
        isNull(personalExpenses.deletedAt),
        gte(personalExpenses.transactionDate, from),
        lte(personalExpenses.transactionDate, to)
      )
    );

  return monthKeys.map((monthKey) => {
    const inMonth = rows.filter((r) => r.transactionDate.startsWith(monthKey));
    const byCat = new Map<string, number>();
    for (const r of inMonth) {
      byCat.set(r.category, (byCat.get(r.category) ?? 0) + r.amountMinor);
    }
    return {
      month: monthKey,
      totalMinor: sumMinor(inMonth.map((r) => r.amountMinor)),
      count: inMonth.length,
      categories: Array.from(byCat.entries())
        .map(([category, totalMinor]) => ({ category, totalMinor }))
        .sort((a, b) => b.totalMinor - a.totalMinor),
    };
  });
}

export async function getLatestStoredInsight(
  db: PersonalDb,
  ctx: PersonalContext,
  kind: "daily" | "weekly",
  periodStart: string,
  periodEnd: string,
  language: string
) {
  const rows = await db
    .select()
    .from(personalInsights)
    .where(
      and(
        eq(personalInsights.workspaceId, ctx.workspaceId),
        eq(personalInsights.ownerUserId, ctx.ownerUserId),
        eq(personalInsights.kind, kind),
        eq(personalInsights.periodStart, periodStart),
        eq(personalInsights.periodEnd, periodEnd),
        eq(personalInsights.language, language)
      )
    )
    .limit(1);
  return rows[0] ? serializeInsight(rows[0]) : null;
}

export function formatEventTime(iso: string, tz: string): string {
  return formatTimeInTz(iso, tz);
}
