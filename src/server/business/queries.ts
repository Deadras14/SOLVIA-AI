// Scoped queries and report aggregations for the Phase 5 Business Management API.
// Every query filters by the authorised `workspaceId`. Money is integer minor
// units throughout; totals are computed in JS with exact integer arithmetic.

import { and, asc, desc, eq, gte, inArray, isNull, lte, sql, type SQL } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import {
  businessAuditLogs,
  businessCustomers,
  businessExpenses,
  businessIncome,
  businessProducts,
  businessRefunds,
  businessServices,
  businessTransactionItems,
  businessTransactions,
  schema,
} from "../../../worker/db/schema";
import type { BusinessReportType } from "@/lib/business/constants";
import { shortMonthLabel } from "@/lib/personal/format";
import { monthStringOfDate } from "@/lib/personal/timezone";
import { datesBetween } from "@/lib/business/dates";

type Db = DrizzleD1Database<typeof schema>;

export interface BusinessFilters {
  customerId?: string | null;
  itemType?: string | null;
  itemId?: string | null;
  status?: string | null;
  paymentMethod?: string | null;
}

export interface DateBounds {
  from: string;
  to: string;
}

export async function writeBusinessAudit(
  db: Db,
  entry: {
    workspaceId: string;
    actorId: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await db.insert(businessAuditLogs).values({
    id: crypto.randomUUID(),
    workspaceId: entry.workspaceId,
    actorId: entry.actorId,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    metadataJson: JSON.stringify(entry.metadata ?? {}),
    createdAt: new Date().toISOString(),
  });
}

function hasTxFilters(filters: BusinessFilters): boolean {
  return Boolean(filters.customerId || filters.status || filters.paymentMethod || filters.itemId);
}

function txConditions(
  workspaceId: string,
  range: DateBounds,
  filters: BusinessFilters
): SQL[] {
  const conds: SQL[] = [
    eq(businessTransactions.workspaceId, workspaceId),
    gte(businessTransactions.transactionDate, range.from),
    lte(businessTransactions.transactionDate, range.to),
  ];
  if (filters.customerId) conds.push(eq(businessTransactions.customerId, filters.customerId));
  if (filters.status) conds.push(eq(businessTransactions.paymentStatus, filters.status));
  if (filters.paymentMethod) {
    conds.push(eq(businessTransactions.paymentMethod, filters.paymentMethod));
  }
  if (filters.itemId) {
    const typeSql = filters.itemType ? sql` AND i.item_type = ${filters.itemType}` : sql``;
    conds.push(
      sql`EXISTS (SELECT 1 FROM business_transaction_items i WHERE i.transaction_id = ${businessTransactions.id} AND i.item_reference_id = ${filters.itemId}${typeSql})`
    );
  }
  return conds;
}

type TxRow = typeof businessTransactions.$inferSelect;
type ItemRow = typeof businessTransactionItems.$inferSelect;
type RefundRow = typeof businessRefunds.$inferSelect;

export interface PeriodData {
  transactions: TxRow[];
  itemsByTx: Map<string, ItemRow[]>;
  /** Refunds whose refund_date falls inside the period (and match tx filters). */
  refundsInPeriod: RefundRow[];
  /** Every refund belonging to the loaded transactions (for balances). */
  refundsByTx: Map<string, RefundRow[]>;
}

export async function loadPeriodData(
  db: Db,
  workspaceId: string,
  range: DateBounds,
  filters: BusinessFilters = {}
): Promise<PeriodData> {
  const where = and(...txConditions(workspaceId, range, filters));
  const transactions = await db
    .select()
    .from(businessTransactions)
    .where(where)
    .orderBy(desc(businessTransactions.transactionDate), desc(businessTransactions.createdAt));

  const txIds = transactions.map((t) => t.id);
  const itemsByTx = new Map<string, ItemRow[]>();
  const refundsByTx = new Map<string, RefundRow[]>();

  if (txIds.length > 0) {
    const items = await db
      .select()
      .from(businessTransactionItems)
      .where(inArray(businessTransactionItems.transactionId, txIds));
    for (const item of items) {
      const list = itemsByTx.get(item.transactionId) ?? [];
      list.push(item);
      itemsByTx.set(item.transactionId, list);
    }
    const txRefunds = await db
      .select()
      .from(businessRefunds)
      .where(inArray(businessRefunds.transactionId, txIds));
    for (const refund of txRefunds) {
      const list = refundsByTx.get(refund.transactionId) ?? [];
      list.push(refund);
      refundsByTx.set(refund.transactionId, list);
    }
  }

  let refundsInPeriod: RefundRow[] = [];
  const refundConds: SQL[] = [
    eq(businessRefunds.workspaceId, workspaceId),
    gte(businessRefunds.refundDate, range.from),
    lte(businessRefunds.refundDate, range.to),
  ];
  if (hasTxFilters(filters)) {
    const rows = await db
      .select({ refund: businessRefunds })
      .from(businessRefunds)
      .innerJoin(businessTransactions, eq(businessRefunds.transactionId, businessTransactions.id))
      .where(and(...refundConds, ...txConditions(workspaceId, range, filters)));
    refundsInPeriod = rows.map((r) => r.refund);
  } else {
    refundsInPeriod = await db
      .select()
      .from(businessRefunds)
      .where(and(...refundConds));
  }

  return { transactions, itemsByTx, refundsInPeriod, refundsByTx };
}

function refundedTotalForTx(data: PeriodData, transactionId: string): number {
  return (data.refundsByTx.get(transactionId) ?? []).reduce((s, r) => s + r.amountMinor, 0);
}

interface SeriesBucket {
  key: string;
  label: string;
  from: string;
  to: string;
}

/** Chooses daily / weekly / monthly buckets depending on the range length. */
export function buildSeriesBuckets(range: DateBounds): SeriesBucket[] {
  const days = datesBetween(range.from, range.to, 400);
  if (days.length <= 0) return [];
  if (days.length <= 31) {
    return days.map((d) => ({ key: d, label: d.slice(5), from: d, to: d }));
  }
  if (days.length <= 120) {
    const buckets: SeriesBucket[] = [];
    for (let i = 0; i < days.length; i += 7) {
      const chunk = days.slice(i, i + 7);
      const first = chunk[0];
      const last = chunk[chunk.length - 1];
      buckets.push({ key: first, label: first.slice(5), from: first, to: last });
    }
    return buckets;
  }
  const byMonth = new Map<string, { from: string; to: string }>();
  for (const d of days) {
    const month = monthStringOfDate(d);
    const existing = byMonth.get(month);
    if (existing) existing.to = d;
    else byMonth.set(month, { from: d, to: d });
  }
  return [...byMonth.entries()].map(([month, b]) => ({
    key: month,
    label: shortMonthLabel(month),
    from: b.from,
    to: b.to,
  }));
}

export function bucketOf(buckets: SeriesBucket[], date: string): SeriesBucket | undefined {
  return buckets.find((b) => date >= b.from && date <= b.to);
}

export interface SalesTotals {
  transactionCount: number;
  grossSalesMinor: number;
  discountsMinor: number;
  netSalesMinor: number;
  refundsMinor: number;
  netSalesAfterRefundsMinor: number;
  amountPaidMinor: number;
  receivablesMinor: number;
  averageTransactionMinor: number;
}

export function computeSalesTotals(data: PeriodData): SalesTotals {
  let gross = 0;
  let discounts = 0;
  let net = 0;
  let paid = 0;
  let receivables = 0;
  for (const t of data.transactions) {
    gross += t.subtotalMinor;
    discounts += t.discountMinor;
    net += t.totalMinor;
    paid += t.amountPaidMinor;
    if (t.paymentStatus !== "refunded") receivables += t.balanceMinor;
  }
  const refunds = data.refundsInPeriod.reduce((s, r) => s + r.amountMinor, 0);
  return {
    transactionCount: data.transactions.length,
    grossSalesMinor: gross,
    discountsMinor: discounts,
    netSalesMinor: net,
    refundsMinor: refunds,
    netSalesAfterRefundsMinor: net - refunds,
    amountPaidMinor: paid,
    receivablesMinor: receivables,
    averageTransactionMinor:
      data.transactions.length > 0 ? Math.round(net / data.transactions.length) : 0,
  };
}

interface IncomeCategoryRow {
  category: string;
  totalMinor: number;
  count: number;
}

function groupIncomeByCategory(
  rows: Array<typeof businessIncome.$inferSelect>
): IncomeCategoryRow[] {
  const map = new Map<string, IncomeCategoryRow>();
  for (const r of rows) {
    const cur = map.get(r.category) ?? { category: r.category, totalMinor: 0, count: 0 };
    cur.totalMinor += r.amountMinor;
    cur.count += 1;
    map.set(r.category, cur);
  }
  return [...map.values()].sort((a, b) => b.totalMinor - a.totalMinor);
}

function groupExpensesByCategory(
  rows: Array<typeof businessExpenses.$inferSelect>
): Array<{ category: string; totalMinor: number; count: number }> {
  const map = new Map<string, { category: string; totalMinor: number; count: number }>();
  for (const r of rows) {
    const cur = map.get(r.category) ?? { category: r.category, totalMinor: 0, count: 0 };
    cur.totalMinor += r.amountMinor;
    cur.count += 1;
    map.set(r.category, cur);
  }
  return [...map.values()].sort((a, b) => b.totalMinor - a.totalMinor);
}

async function loadIncomeAndExpenses(
  db: Db,
  workspaceId: string,
  range: DateBounds,
  filters: BusinessFilters
) {
  const incomeConds: SQL[] = [
    eq(businessIncome.workspaceId, workspaceId),
    gte(businessIncome.receivedDate, range.from),
    lte(businessIncome.receivedDate, range.to),
  ];
  if (filters.customerId) incomeConds.push(eq(businessIncome.customerId, filters.customerId));
  const income = await db
    .select()
    .from(businessIncome)
    .where(and(...incomeConds))
    .orderBy(desc(businessIncome.receivedDate), desc(businessIncome.createdAt));

  const expenses = await db
    .select()
    .from(businessExpenses)
    .where(
      and(
        eq(businessExpenses.workspaceId, workspaceId),
        gte(businessExpenses.expenseDate, range.from),
        lte(businessExpenses.expenseDate, range.to),
        isNull(businessExpenses.archivedAt)
      )
    )
    .orderBy(desc(businessExpenses.expenseDate), desc(businessExpenses.createdAt));

  return { income, expenses };
}

export interface PeriodSummary {
  grossSalesMinor: number;
  discountsMinor: number;
  netSalesMinor: number;
  refundsMinor: number;
  netSalesAfterRefundsMinor: number;
  otherIncomeMinor: number;
  totalIncomeMinor: number;
  expensesMinor: number;
  netOperatingResultMinor: number;
  transactionCount: number;
  averageTransactionMinor: number;
  receivablesMinor: number;
}

function summarize(
  sales: SalesTotals,
  income: Array<typeof businessIncome.$inferSelect>,
  expenses: Array<typeof businessExpenses.$inferSelect>
): PeriodSummary {
  const otherIncome = income.reduce((s, r) => s + r.amountMinor, 0);
  const expenseTotal = expenses.reduce((s, r) => s + r.amountMinor, 0);
  return {
    grossSalesMinor: sales.grossSalesMinor,
    discountsMinor: sales.discountsMinor,
    netSalesMinor: sales.netSalesMinor,
    refundsMinor: sales.refundsMinor,
    netSalesAfterRefundsMinor: sales.netSalesAfterRefundsMinor,
    otherIncomeMinor: otherIncome,
    totalIncomeMinor: sales.netSalesAfterRefundsMinor + otherIncome,
    expensesMinor: expenseTotal,
    netOperatingResultMinor: sales.netSalesAfterRefundsMinor + otherIncome - expenseTotal,
    transactionCount: sales.transactionCount,
    averageTransactionMinor: sales.averageTransactionMinor,
    receivablesMinor: sales.receivablesMinor,
  };
}

// ============================================================================
// Dashboard overview
// ============================================================================

export async function getBusinessOverview(
  db: Db,
  workspaceId: string,
  range: DateBounds & { preset: string; label: string; timezone: string },
  previousRange: DateBounds,
  now: Date
) {
  const data = await loadPeriodData(db, workspaceId, range);
  const { income, expenses } = await loadIncomeAndExpenses(db, workspaceId, range, {});
  const sales = computeSalesTotals(data);
  const summary = summarize(sales, income, expenses);

  // Previous period for the comparison line
  const prevData = await loadPeriodData(db, workspaceId, previousRange);
  const prevExtra = await loadIncomeAndExpenses(db, workspaceId, previousRange, {});
  const prevSummary = summarize(computeSalesTotals(prevData), prevExtra.income, prevExtra.expenses);

  // Series buckets
  const buckets = buildSeriesBuckets(range);
  const series = buckets.map((b) => {
    let salesMinor = 0;
    let refundsMinor = 0;
    let otherIncomeMinor = 0;
    let expensesMinor = 0;
    let count = 0;
    for (const t of data.transactions) {
      if (t.transactionDate >= b.from && t.transactionDate <= b.to) {
        salesMinor += t.totalMinor;
        count += 1;
      }
    }
    for (const r of data.refundsInPeriod) {
      if (r.refundDate >= b.from && r.refundDate <= b.to) refundsMinor += r.amountMinor;
    }
    for (const i of income) {
      if (i.receivedDate >= b.from && i.receivedDate <= b.to) otherIncomeMinor += i.amountMinor;
    }
    for (const e of expenses) {
      if (e.expenseDate >= b.from && e.expenseDate <= b.to) expensesMinor += e.amountMinor;
    }
    return {
      key: b.key,
      label: b.label,
      from: b.from,
      to: b.to,
      salesMinor,
      refundsMinor,
      netSalesMinor: salesMinor - refundsMinor,
      otherIncomeMinor,
      incomeMinor: salesMinor - refundsMinor + otherIncomeMinor,
      expensesMinor,
      transactionCount: count,
    };
  });

  // Item performance in period (from line items — snapshots)
  const itemAgg = new Map<
    string,
    {
      itemType: string;
      itemId: string | null;
      name: string;
      quantity: number;
      revenueMinor: number;
    }
  >();
  for (const t of data.transactions) {
    for (const item of data.itemsByTx.get(t.id) ?? []) {
      const key = `${item.itemType}:${item.itemReferenceId ?? "custom:" + item.itemNameSnapshot}`;
      const cur = itemAgg.get(key) ?? {
        itemType: item.itemType,
        itemId: item.itemReferenceId,
        name: item.itemNameSnapshot,
        quantity: 0,
        revenueMinor: 0,
      };
      cur.quantity += item.quantity;
      cur.revenueMinor += item.lineTotalMinor;
      cur.name = item.itemNameSnapshot;
      itemAgg.set(key, cur);
    }
  }
  const topItems = [...itemAgg.values()]
    .sort((a, b) => b.revenueMinor - a.revenueMinor)
    .slice(0, 5);

  // Recent transactions (latest recorded in period, else latest overall)
  const recentSource =
    data.transactions.length > 0
      ? data.transactions.slice(0, 6)
      : await db
          .select()
          .from(businessTransactions)
          .where(eq(businessTransactions.workspaceId, workspaceId))
          .orderBy(desc(businessTransactions.transactionDate), desc(businessTransactions.createdAt))
          .limit(6);

  const customerIds = new Set<string>();
  for (const t of recentSource) if (t.customerId) customerIds.add(t.customerId);
  const customerNameById = new Map<string, string>();
  if (customerIds.size > 0) {
    const rows = await db
      .select({ id: businessCustomers.id, name: businessCustomers.name })
      .from(businessCustomers)
      .where(
        and(eq(businessCustomers.workspaceId, workspaceId), inArray(businessCustomers.id, [...customerIds]))
      );
    for (const r of rows) customerNameById.set(r.id, r.name);
  }

  const recentTransactions = recentSource.map((t) => ({
    id: t.id,
    transactionReference: t.transactionReference,
    transactionDate: t.transactionDate,
    totalMinor: t.totalMinor,
    balanceMinor: t.balanceMinor,
    paymentStatus: t.paymentStatus,
    paymentMethod: t.paymentMethod,
    customerName: t.customerId ? customerNameById.get(t.customerId) ?? null : null,
    itemCount: data.itemsByTx.get(t.id)?.length ?? 0,
  }));

  const recentCustomers = await db
    .select({
      id: businessCustomers.id,
      name: businessCustomers.name,
      customerType: businessCustomers.customerType,
      createdAt: businessCustomers.createdAt,
    })
    .from(businessCustomers)
    .where(and(eq(businessCustomers.workspaceId, workspaceId), isNull(businessCustomers.archivedAt)))
    .orderBy(desc(businessCustomers.createdAt))
    .limit(5);

  const activityRows = await db
    .select()
    .from(businessAuditLogs)
    .where(eq(businessAuditLogs.workspaceId, workspaceId))
    .orderBy(desc(businessAuditLogs.createdAt))
    .limit(10);
  const activity = activityRows.map((a) => {
    let metadata: Record<string, unknown> = {};
    try {
      metadata = JSON.parse(a.metadataJson) as Record<string, unknown>;
    } catch {
      metadata = {};
    }
    return {
      id: a.id,
      action: a.action,
      entityType: a.entityType,
      entityId: a.entityId,
      actorId: a.actorId,
      metadata,
      createdAt: a.createdAt,
    };
  });

  // Workspace-level counts (for global empty state and settings)
  const [countsRow] = await db
    .select({
      transactions: sql<number>`(select count(*) from business_transactions where workspace_id = ${workspaceId})`,
      customers: sql<number>`(select count(*) from business_customers where workspace_id = ${workspaceId} and archived_at is null)`,
      products: sql<number>`(select count(*) from business_products where workspace_id = ${workspaceId})`,
      services: sql<number>`(select count(*) from business_services where workspace_id = ${workspaceId})`,
      income: sql<number>`(select count(*) from business_income where workspace_id = ${workspaceId})`,
      expenses: sql<number>`(select count(*) from business_expenses where workspace_id = ${workspaceId})`,
    })
    .from(businessCustomers)
    .limit(1);

  const counts = {
    transactions: Number(countsRow?.transactions ?? 0),
    customers: Number(countsRow?.customers ?? 0),
    products: Number(countsRow?.products ?? 0),
    services: Number(countsRow?.services ?? 0),
    income: Number(countsRow?.income ?? 0),
    expenses: Number(countsRow?.expenses ?? 0),
  };
  const hasAnyRecords =
    counts.transactions + counts.customers + counts.products + counts.services + counts.income + counts.expenses >
    0;

  return {
    range: { preset: range.preset, from: range.from, to: range.to, label: range.label, timezone: range.timezone },
    generatedAt: now.toISOString(),
    summary,
    previous: {
      from: previousRange.from,
      to: previousRange.to,
      netSalesMinor: prevSummary.netSalesMinor,
      expensesMinor: prevSummary.expensesMinor,
      netOperatingResultMinor: prevSummary.netOperatingResultMinor,
      transactionCount: prevSummary.transactionCount,
    },
    series,
    topItems,
    recentTransactions,
    recentCustomers,
    activity,
    expensesByCategory: groupExpensesByCategory(expenses),
    incomeByCategory: groupIncomeByCategory(income),
    hasAnyRecords,
    counts,
  };
}

// ============================================================================
// Reports
// ============================================================================

export interface ReportRequest {
  type: BusinessReportType;
  range: DateBounds & { preset: string; label: string; timezone: string };
  filters: BusinessFilters;
}

const REPORT_NOTES = [
  "All figures are computed from recorded transactions, additional income, refunds and non-archived expenses in the selected period.",
  "Gross sales = sum of line totals before transaction-level discounts. Net sales = Gross sales − Discounts (= recorded transaction totals).",
  "Refunds are counted on their refund date and never rewrite the original transaction. Net sales after refunds = Net sales − Refunds.",
  "Other income = manually recorded business income. Sales are never copied into income, so revenue is counted once.",
  "Net operating result = Net sales after refunds + Other income − Recorded expenses. This is a simplified operating figure, not audited profit and not official taxable income.",
];

export async function getBusinessReport(
  db: Db,
  workspaceId: string,
  req: ReportRequest
) {
  const { type, range, filters } = req;
  const data = await loadPeriodData(db, workspaceId, range, filters);
  const salesTotals = computeSalesTotals(data);
  const { income, expenses } = await loadIncomeAndExpenses(db, workspaceId, range, filters);

  const customerIds = new Set<string>();
  for (const t of data.transactions) if (t.customerId) customerIds.add(t.customerId);
  for (const i of income) if (i.customerId) customerIds.add(i.customerId);
  const customerName = new Map<string, string>();
  if (customerIds.size > 0) {
    const rows = await db
      .select({ id: businessCustomers.id, name: businessCustomers.name })
      .from(businessCustomers)
      .where(and(eq(businessCustomers.workspaceId, workspaceId), inArray(businessCustomers.id, [...customerIds])));
    for (const r of rows) customerName.set(r.id, r.name);
  }

  const txSummary = (t: TxRow) => ({
    id: t.id,
    transactionReference: t.transactionReference,
    transactionDate: t.transactionDate,
    customerId: t.customerId,
    customerName: t.customerId ? customerName.get(t.customerId) ?? null : null,
    subtotalMinor: t.subtotalMinor,
    discountMinor: t.discountMinor,
    totalMinor: t.totalMinor,
    amountPaidMinor: t.amountPaidMinor,
    balanceMinor: t.balanceMinor,
    refundedTotalMinor: refundedTotalForTx(data, t.id),
    paymentMethod: t.paymentMethod,
    paymentStatus: t.paymentStatus,
    notes: t.notes,
    itemCount: data.itemsByTx.get(t.id)?.length ?? 0,
    createdAt: t.createdAt,
  });

  const base = {
    type,
    range: { preset: range.preset, from: range.from, to: range.to, label: range.label, timezone: range.timezone },
    generatedAt: new Date().toISOString(),
    filters: {
      customerId: filters.customerId ?? null,
      itemType: filters.itemType ?? null,
      itemId: filters.itemId ?? null,
      status: filters.status ?? null,
      paymentMethod: filters.paymentMethod ?? null,
    },
  };

  if (type === "profit_loss") {
    const buckets = buildSeriesBuckets(range);
    const series = buckets.map((b) => {
      let netSalesMinor = 0;
      let refundsMinor = 0;
      let otherIncomeMinor = 0;
      let expensesMinor = 0;
      for (const t of data.transactions) {
        if (t.transactionDate >= b.from && t.transactionDate <= b.to) netSalesMinor += t.totalMinor;
      }
      for (const r of data.refundsInPeriod) {
        if (r.refundDate >= b.from && r.refundDate <= b.to) refundsMinor += r.amountMinor;
      }
      for (const i of income) {
        if (i.receivedDate >= b.from && i.receivedDate <= b.to) otherIncomeMinor += i.amountMinor;
      }
      for (const e of expenses) {
        if (e.expenseDate >= b.from && e.expenseDate <= b.to) expensesMinor += e.amountMinor;
      }
      return {
        key: b.key,
        label: b.label,
        from: b.from,
        to: b.to,
        netSalesAfterRefundsMinor: netSalesMinor - refundsMinor,
        otherIncomeMinor,
        expensesMinor,
        netOperatingResultMinor: netSalesMinor - refundsMinor + otherIncomeMinor - expensesMinor,
      };
    });
    return {
      ...base,
      summary: summarize(salesTotals, income, expenses),
      series,
      expensesByCategory: groupExpensesByCategory(expenses),
      incomeByCategory: groupIncomeByCategory(income),
      notes: REPORT_NOTES,
    };
  }

  if (type === "sales") {
    const buckets = buildSeriesBuckets(range);
    const series = buckets.map((b) => {
      let grossMinor = 0;
      let discountsMinor = 0;
      let netMinor = 0;
      let count = 0;
      for (const t of data.transactions) {
        if (t.transactionDate >= b.from && t.transactionDate <= b.to) {
          grossMinor += t.subtotalMinor;
          discountsMinor += t.discountMinor;
          netMinor += t.totalMinor;
          count += 1;
        }
      }
      return {
        key: b.key,
        label: b.label,
        from: b.from,
        to: b.to,
        grossSalesMinor: grossMinor,
        discountsMinor,
        netSalesMinor: netMinor,
        transactionCount: count,
      };
    });
    return {
      ...base,
      summary: salesTotals,
      series,
      rows: data.transactions.map(txSummary),
      notes: REPORT_NOTES.slice(0, 3),
    };
  }

  if (type === "income") {
    const total = income.reduce((s, i) => s + i.amountMinor, 0);
    return {
      ...base,
      summary: {
        totalMinor: total,
        count: income.length,
        byCategory: groupIncomeByCategory(income),
        salesNetMinor: salesTotals.netSalesMinor,
      },
      rows: income.map((i) => ({
        id: i.id,
        description: i.description,
        category: i.category,
        amountMinor: i.amountMinor,
        receivedDate: i.receivedDate,
        paymentMethod: i.paymentMethod,
        customerId: i.customerId,
        customerName: i.customerId ? customerName.get(i.customerId) ?? null : null,
        notes: i.notes,
      })),
      notes: [
        "This report lists manually recorded additional business income only.",
        "Sales recorded as transactions are reported separately in the Sales report so revenue is never double counted.",
      ],
    };
  }

  if (type === "expenses") {
    const total = expenses.reduce((s, e) => s + e.amountMinor, 0);
    return {
      ...base,
      summary: {
        totalMinor: total,
        count: expenses.length,
        byCategory: groupExpensesByCategory(expenses),
        averageMinor: expenses.length > 0 ? Math.round(total / expenses.length) : 0,
      },
      rows: expenses.map((e) => ({
        id: e.id,
        title: e.title,
        category: e.category,
        amountMinor: e.amountMinor,
        expenseDate: e.expenseDate,
        paymentMethod: e.paymentMethod,
        vendorName: e.vendorName,
        documentId: e.documentId,
        notes: e.notes,
      })),
      notes: [
        "Only non-archived expenses dated within the selected period are included.",
        "Expenses recorded with a receipt keep their original document reference for review.",
      ],
    };
  }

  if (type === "transactions") {
    return {
      ...base,
      summary: {
        count: data.transactions.length,
        totalMinor: salesTotals.netSalesMinor,
        paidMinor: salesTotals.amountPaidMinor,
        balanceMinor: salesTotals.receivablesMinor,
        refundsMinor: salesTotals.refundsMinor,
      },
      rows: data.transactions.map(txSummary),
      notes: [
        "Transactions are never deleted; refunds are stored as separate records.",
        "Receivables exclude fully refunded transactions.",
      ],
    };
  }

  if (type === "customers") {
    const agg = new Map<
      string,
      {
        customerId: string | null;
        customerName: string;
        transactionCount: number;
        totalPurchasesMinor: number;
        amountPaidMinor: number;
        balanceMinor: number;
        refundsMinor: number;
        lastTransactionDate: string | null;
      }
    >();
    for (const t of data.transactions) {
      const key = t.customerId ?? "__walk_in__";
      const cur =
        agg.get(key) ??
        {
          customerId: t.customerId,
          customerName: t.customerId ? customerName.get(t.customerId) ?? "Unknown customer" : "Walk-in customer",
          transactionCount: 0,
          totalPurchasesMinor: 0,
          amountPaidMinor: 0,
          balanceMinor: 0,
          refundsMinor: 0,
          lastTransactionDate: null,
        };
      cur.transactionCount += 1;
      cur.totalPurchasesMinor += t.totalMinor;
      cur.amountPaidMinor += t.amountPaidMinor;
      if (t.paymentStatus !== "refunded") cur.balanceMinor += t.balanceMinor;
      cur.refundsMinor += refundedTotalForTx(data, t.id);
      if (!cur.lastTransactionDate || t.transactionDate > cur.lastTransactionDate) {
        cur.lastTransactionDate = t.transactionDate;
      }
      agg.set(key, cur);
    }
    const rows = [...agg.values()].sort((a, b) => b.totalPurchasesMinor - a.totalPurchasesMinor);
    return {
      ...base,
      summary: {
        customerCount: rows.filter((r) => r.customerId).length,
        withPurchasesCount: rows.filter((r) => r.customerId && r.transactionCount > 0).length,
        totalPurchasesMinor: rows.reduce((s, r) => s + r.totalPurchasesMinor, 0),
        transactionCount: data.transactions.length,
      },
      rows,
      notes: [
        "Only customers with transactions inside the selected period are listed (filters apply).",
        "Total recorded purchases use recorded transaction totals; refunds are shown separately.",
      ],
    };
  }

  // performance (product & service)
  const perf = new Map<
    string,
    {
      itemType: string;
      itemId: string | null;
      name: string;
      quantitySold: number;
      grossRevenueMinor: number;
      transactionIds: Set<string>;
    }
  >();
  for (const t of data.transactions) {
    for (const item of data.itemsByTx.get(t.id) ?? []) {
      if (filters.itemType && item.itemType !== filters.itemType) continue;
      if (filters.itemId && item.itemReferenceId !== filters.itemId) continue;
      const key = `${item.itemType}:${item.itemReferenceId ?? "custom:" + item.itemNameSnapshot}`;
      const cur = perf.get(key) ?? {
        itemType: item.itemType,
        itemId: item.itemReferenceId,
        name: item.itemNameSnapshot,
        quantitySold: 0,
        grossRevenueMinor: 0,
        transactionIds: new Set<string>(),
      };
      cur.quantitySold += item.quantity;
      cur.grossRevenueMinor += item.lineTotalMinor;
      cur.transactionIds.add(t.id);
      perf.set(key, cur);
    }
  }
  const perfRows = [...perf.values()]
    .map((p) => ({
      itemType: p.itemType,
      itemId: p.itemId,
      name: p.name,
      quantitySold: p.quantitySold,
      grossRevenueMinor: p.grossRevenueMinor,
      transactionCount: p.transactionIds.size,
    }))
    .sort((a, b) => b.grossRevenueMinor - a.grossRevenueMinor);
  return {
    ...base,
    summary: {
      itemsSold: perfRows.reduce((s, r) => s + r.quantitySold, 0),
      grossRevenueMinor: perfRows.reduce((s, r) => s + r.grossRevenueMinor, 0),
      distinctItems: perfRows.length,
    },
    rows: perfRows,
    notes: [
      "Performance uses the price and name snapshots stored on each transaction line, so later catalogue price changes do not rewrite history.",
      "Custom (non-catalogue) line items appear as their recorded names.",
    ],
  };
}

// ============================================================================
// Customer aggregates
// ============================================================================

export async function getCustomerStats(db: Db, workspaceId: string, customerId: string) {
  const transactions = await db
    .select()
    .from(businessTransactions)
    .where(
      and(
        eq(businessTransactions.workspaceId, workspaceId),
        eq(businessTransactions.customerId, customerId)
      )
    )
    .orderBy(desc(businessTransactions.transactionDate), desc(businessTransactions.createdAt));

  const txIds = transactions.map((t) => t.id);
  const refundsByTx = new Map<string, number>();
  if (txIds.length > 0) {
    const refunds = await db
      .select()
      .from(businessRefunds)
      .where(inArray(businessRefunds.transactionId, txIds));
    for (const r of refunds) refundsByTx.set(r.transactionId, (refundsByTx.get(r.transactionId) ?? 0) + r.amountMinor);
  }

  let totalPurchasesMinor = 0;
  let amountPaidMinor = 0;
  let balanceMinor = 0;
  let refundsMinor = 0;
  for (const t of transactions) {
    totalPurchasesMinor += t.totalMinor;
    amountPaidMinor += t.amountPaidMinor;
    if (t.paymentStatus !== "refunded") balanceMinor += t.balanceMinor;
    refundsMinor += refundsByTx.get(t.id) ?? 0;
  }

  return {
    stats: {
      transactionCount: transactions.length,
      totalPurchasesMinor,
      amountPaidMinor,
      balanceMinor,
      refundsMinor,
      averagePurchaseMinor:
        transactions.length > 0 ? Math.round(totalPurchasesMinor / transactions.length) : 0,
      lastTransactionDate: transactions[0]?.transactionDate ?? null,
    },
    transactions: transactions.map((t) => ({
      id: t.id,
      transactionReference: t.transactionReference,
      transactionDate: t.transactionDate,
      totalMinor: t.totalMinor,
      amountPaidMinor: t.amountPaidMinor,
      balanceMinor: t.balanceMinor,
      paymentStatus: t.paymentStatus,
      paymentMethod: t.paymentMethod,
      refundedTotalMinor: refundsByTx.get(t.id) ?? 0,
    })),
  };
}

// ============================================================================
// Transaction list helpers
// ============================================================================

export async function attachTransactionListMeta(
  db: Db,
  workspaceId: string,
  rows: TxRow[]
) {
  const txIds = rows.map((r) => r.id);
  const customerIds = [...new Set(rows.map((r) => r.customerId).filter((v): v is string => Boolean(v)))];
  const customerName = new Map<string, string>();
  if (customerIds.length > 0) {
    const cs = await db
      .select({ id: businessCustomers.id, name: businessCustomers.name })
      .from(businessCustomers)
      .where(and(eq(businessCustomers.workspaceId, workspaceId), inArray(businessCustomers.id, customerIds)));
    for (const c of cs) customerName.set(c.id, c.name);
  }
  const itemCount = new Map<string, number>();
  const refunded = new Map<string, number>();
  if (txIds.length > 0) {
    const items = await db
      .select({ transactionId: businessTransactionItems.transactionId, id: businessTransactionItems.id })
      .from(businessTransactionItems)
      .where(inArray(businessTransactionItems.transactionId, txIds));
    for (const i of items) itemCount.set(i.transactionId, (itemCount.get(i.transactionId) ?? 0) + 1);
    const refunds = await db
      .select()
      .from(businessRefunds)
      .where(inArray(businessRefunds.transactionId, txIds));
    for (const r of refunds) refunded.set(r.transactionId, (refunded.get(r.transactionId) ?? 0) + r.amountMinor);
  }
  return rows.map((t) => ({
    ...t,
    customerName: t.customerId ? customerName.get(t.customerId) ?? null : null,
    itemCount: itemCount.get(t.id) ?? 0,
    refundedTotalMinor: refunded.get(t.id) ?? 0,
  }));
}

// Re-exported for tests / route helpers that need quick existence checks.
export async function listActiveCatalogForSale(db: Db, workspaceId: string) {
  const [products, services] = await Promise.all([
    db
      .select()
      .from(businessProducts)
      .where(and(eq(businessProducts.workspaceId, workspaceId), eq(businessProducts.isActive, true)))
      .orderBy(asc(businessProducts.name)),
    db
      .select()
      .from(businessServices)
      .where(and(eq(businessServices.workspaceId, workspaceId), eq(businessServices.isActive, true)))
      .orderBy(asc(businessServices.name)),
  ]);
  return { products, services };
}
