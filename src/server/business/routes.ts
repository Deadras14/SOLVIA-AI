// Phase 5 — Business Management API (`/api/business/*`).
// See context.ts for the authentication / workspace authorization model.

import { Hono } from "hono";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, sql, type SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { z } from "zod";
import type { Env } from "../../../worker-configuration";
import {
  businessCustomers,
  businessExpenses,
  businessIncome,
  businessProducts,
  businessServices,
  businessTransactions,
  profiles,
  workspaceMembers,
  workspaces,
  documents,
} from "../../../worker/db/schema";
import {
  requireAuthMiddleware,
  type AuthVariables,
} from "../middleware/auth-middleware";
import { AuthorizationError } from "../../../worker/lib/auth-guard";
import { checkKvRateLimit } from "../../../worker/lib/rate-limit";
import {
  resolveBusinessContext,
  requireMinRole,
  validationError,
  type BusinessHonoContext,
  type BusinessRequestContext,
} from "./context";
import {
  customerCreateSchema,
  customerUpdateSchema,
  productCreateSchema,
  productUpdateSchema,
  serviceCreateSchema,
  serviceUpdateSchema,
  transactionCreateSchema,
  transactionUpdateSchema,
  refundCreateSchema,
  incomeCreateSchema,
  incomeUpdateSchema,
  expenseCreateSchema,
  expenseUpdateSchema,
  documentProposalOverridesSchema,
  reportQuerySchema,
  assistantAskSchema,
  actionProposeSchema,
  settingsUpdateSchema,
} from "./validation";
import {
  serializeCustomer,
  serializeProduct,
  serializeService,
  serializeTransaction,
  serializeIncome,
  serializeExpense,
  serializeProposal,
} from "./serialize";
import {
  attachTransactionListMeta,
  getBusinessOverview,
  getBusinessReport,
  getCustomerStats,
  writeBusinessAudit,
  type BusinessFilters,
} from "./queries";
import {
  BusinessRuleError,
  createBusinessTransaction,
  loadTransactionWithRelations,
  recordBusinessRefund,
  updateBusinessTransaction,
} from "./transactions";
import {
  approveBusinessProposal,
  cancelBusinessProposal,
  createBusinessDocumentProposal,
  createBusinessProposal,
  getBusinessDocumentSuggestion,
  getBusinessProposal,
  insertExpense,
  listBusinessDocuments,
  listBusinessProposals,
  parseBusinessAction,
} from "./proposals";
import { askBusinessAssistant } from "./assistant";
import { applyStockMovement, deductStockForSaleItems } from "./inventory-service";
import {
  previousBusinessRange,
  resolveBusinessRange,
  type ResolvedBusinessRange,
} from "@/lib/business/dates";
import {
  BUSINESS_INCOME_CATEGORY_IDS,
  BUSINESS_EXPENSE_CATEGORY_IDS,
  BUSINESS_PAYMENT_METHODS,
  BUSINESS_PAYMENT_STATUSES,
} from "@/lib/business/constants";
import { normalizeTimeZone, isValidTimeZone } from "@/lib/personal/timezone";
import { formatMinor } from "@/lib/personal/money";

export const businessRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

businessRoutes.use("*", requireAuthMiddleware);

businessRoutes.onError((err, c) => {
  if (err instanceof BusinessRuleError) {
    return c.json({ error: err.message, code: err.code }, err.status);
  }
  if (err instanceof AuthorizationError) {
    return c.json({ error: err.message }, err.status);
  }
  console.error("[solvia] Business API error:", err);
  return c.json({ error: "An unexpected error occurred. Please try again." }, 500);
});

// ============================================================================
// Helpers
// ============================================================================

function timezoneFor(c: BusinessHonoContext, ctx: BusinessRequestContext): string {
  const headerTz = c.req.header("x-timezone");
  return normalizeTimeZone((isValidTimeZone(headerTz) ? headerTz : undefined) ?? ctx.timezone);
}

function resolveRangeFromQuery(
  c: BusinessHonoContext,
  timezone: string,
  opts: { allowAll?: boolean; defaultPreset?: string } = {}
): ResolvedBusinessRange | "all" {
  const preset = c.req.query("preset");
  const from = c.req.query("from");
  const to = c.req.query("to");
  if (opts.allowAll && (preset === "all" || (from === "all" && to === "all"))) {
    return "all";
  }
  return resolveBusinessRange({
    preset: preset || opts.defaultPreset || undefined,
    from,
    to,
    timezone,
  });
}

function dateOrAllRange(
  range: ResolvedBusinessRange | "all"
): { from: string; to: string } | null {
  return range === "all" ? null : { from: range.from, to: range.to };
}

function clampInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

const idParam = (c: BusinessHonoContext, name = "id"): string => c.req.param(name) ?? "";

// ============================================================================
// Overview (dashboard)
// ============================================================================

function buildOverviewInsight(
  overview: Awaited<ReturnType<typeof getBusinessOverview>>,
  language: string
): { title: string; body: string; kind: "summary" | "suggestion" } {
  const s = overview.summary;
  if (!overview.hasAnyRecords) {
    return {
      title: language === "fil" ? "Simulan ang iyong business records" : "Start your business records",
      body:
        language === "fil"
          ? "Wala pang naka-record na transaksyon, kita, o gastos. I-record ang unang benta para makita ang totoong trend at buod dito."
          : "No transactions, income, or expenses are recorded yet. Record your first sale and this card will summarize real trends from your records.",
      kind: "suggestion",
    };
  }
  if (s.transactionCount === 0 && s.expensesMinor === 0 && s.otherIncomeMinor === 0) {
    return {
      title: language === "fil" ? "Walang aktibidad sa panahong ito" : "No activity in this range",
      body:
        language === "fil"
          ? `Walang naka-record na aktibidad sa ${overview.range.from}–${overview.range.to}. Subukan ang This month o This year, o mag-record ng bagong transaksyon.`
          : `No activity was recorded between ${overview.range.from} and ${overview.range.to}. Try another date range or record a new transaction.`,
      kind: "suggestion",
    };
  }
  const result = s.netOperatingResultMinor;
  const topExpense = overview.expensesByCategory[0];
  const topItem = overview.topItems[0];
  const parts: string[] = [];
  parts.push(
    `Net operating result for ${overview.range.from}–${overview.range.to} is ${formatMinor(result)} (net sales ${formatMinor(
      s.netSalesAfterRefundsMinor
    )} + additional income ${formatMinor(s.otherIncomeMinor)} − expenses ${formatMinor(s.expensesMinor)}).`
  );
  if (topExpense) {
    parts.push(`Largest expense category: ${topExpense.category.replace(/_/g, " ")} (${formatMinor(topExpense.totalMinor)}).`);
  }
  if (topItem) {
    parts.push(`Top item by recorded revenue: ${topItem.name} (${formatMinor(topItem.revenueMinor)}).`);
  }
  if (s.receivablesMinor > 0) {
    parts.push(`Outstanding balances: ${formatMinor(s.receivablesMinor)}.`);
  }
  return {
    title: language === "fil" ? "Mula sa iyong naka-record na datos" : "From your recorded data",
    body: parts.join(" "),
    kind: "summary",
  };
}

businessRoutes.get("/overview", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const tz = timezoneFor(c, ctx);
  const range = resolveRangeFromQuery(c, tz, { defaultPreset: "this_month" });
  if (range === "all") {
    throw new BusinessRuleError(400, "INVALID_RANGE", "Choose a date range preset for the overview.");
  }
  const previous = previousBusinessRange(range);
  const now = new Date();
  const overview = await getBusinessOverview(ctx.db, ctx.workspaceId, range, previous, now);
  const [pendingRow] = await ctx.db
    .select({ count: sql<number>`count(*)` })
    .from(sql`business_action_proposals`)
    .where(sql`workspace_id = ${ctx.workspaceId} and status = 'pending'`);
  const pendingProposals = Number(pendingRow?.count ?? 0);

  return c.json({
    workspace: {
      id: ctx.workspaceId,
      name: ctx.workspaceName,
      businessType: ctx.businessType,
      businessCategory: ctx.businessCategory,
      role: ctx.role,
      isOwner: ctx.isOwner,
      currency: ctx.currency,
      timezone: tz,
      language: ctx.language,
    },
    user: { id: ctx.actorUserId, name: ctx.actorName },
    ...overview,
    pendingProposals,
    insightCard: buildOverviewInsight(overview, ctx.language),
  });
});

// ============================================================================
// Customers
// ============================================================================

const customerListQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  type: z.enum(["individual", "business", "other"]).optional(),
  sort: z.enum(["recent", "name", "newest"]).optional(),
  includeArchived: z.enum(["true", "false"]).optional(),
});

businessRoutes.get("/customers", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const parsed = customerListQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return validationError(c, parsed.error);
  const { q, type, sort, includeArchived } = parsed.data;

  const conds: SQL[] = [eq(businessCustomers.workspaceId, ctx.workspaceId)];
  if (includeArchived !== "true") conds.push(isNull(businessCustomers.archivedAt));
  if (type) conds.push(eq(businessCustomers.customerType, type));
  if (q) {
    const pattern = `%${q.replace(/[%_]/g, "")}%`;
    conds.push(
      sql`(${businessCustomers.name} LIKE ${pattern} OR COALESCE(${businessCustomers.phone}, '') LIKE ${pattern} OR COALESCE(${businessCustomers.email}, '') LIKE ${pattern})`
    );
  }
  const rows = await ctx.db
    .select()
    .from(businessCustomers)
    .where(and(...conds))
    .orderBy(asc(businessCustomers.name))
    .limit(500);

  const stats = await ctx.db
    .select({
      customerId: businessTransactions.customerId,
      transactionCount: sql<number>`count(*)`,
      totalPurchasesMinor: sql<number>`COALESCE(SUM(${businessTransactions.totalMinor}), 0)`,
      lastTransactionDate: sql<string | null>`MAX(${businessTransactions.transactionDate})`,
    })
    .from(businessTransactions)
    .where(and(eq(businessTransactions.workspaceId, ctx.workspaceId), isNotNull(businessTransactions.customerId)))
    .groupBy(businessTransactions.customerId);
  const statsById = new Map(stats.map((s) => [s.customerId as string, s]));

  const items = rows.map((row) => {
    const s = statsById.get(row.id);
    return {
      ...serializeCustomer(row),
      transactionCount: Number(s?.transactionCount ?? 0),
      totalPurchasesMinor: Number(s?.totalPurchasesMinor ?? 0),
      lastTransactionDate: s?.lastTransactionDate ?? null,
    };
  });

  if (sort === "name") {
    items.sort((a, b) => a.name.localeCompare(b.name));
  } else if (sort === "newest") {
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } else {
    // recent activity: latest transaction first, customers with no transactions after
    items.sort((a, b) => {
      const ad = a.lastTransactionDate ?? "";
      const bd = b.lastTransactionDate ?? "";
      if (ad !== bd) return bd.localeCompare(ad);
      return b.createdAt.localeCompare(a.createdAt);
    });
  }

  return c.json({ customers: items, count: items.length });
});

businessRoutes.post("/customers", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const body = await c.req.json().catch(() => null);
  const parsed = customerCreateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const nowIso = new Date().toISOString();
  const id = crypto.randomUUID();
  await ctx.db.insert(businessCustomers).values({
    id,
    workspaceId: ctx.workspaceId,
    name: parsed.data.name,
    phone: parsed.data.phone ?? null,
    email: parsed.data.email ?? null,
    address: parsed.data.address ?? null,
    customerType: parsed.data.customerType,
    notes: parsed.data.notes ?? null,
    createdBy: ctx.actorUserId,
    createdAt: nowIso,
    updatedAt: nowIso,
    archivedAt: null,
  });
  await writeBusinessAudit(ctx.db, {
    workspaceId: ctx.workspaceId,
    actorId: ctx.actorUserId,
    action: "customer.created",
    entityType: "customer",
    entityId: id,
    metadata: { name: parsed.data.name },
  });
  const [row] = await ctx.db
    .select()
    .from(businessCustomers)
    .where(and(eq(businessCustomers.workspaceId, ctx.workspaceId), eq(businessCustomers.id, id)))
    .limit(1);
  return c.json(
    { customer: { ...serializeCustomer(row), transactionCount: 0, totalPurchasesMinor: 0, lastTransactionDate: null } },
    201
  );
});

businessRoutes.get("/customers/:id", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const [row] = await ctx.db
    .select()
    .from(businessCustomers)
    .where(and(eq(businessCustomers.workspaceId, ctx.workspaceId), eq(businessCustomers.id, idParam(c))))
    .limit(1);
  if (!row) return c.json({ error: "Customer not found in this business workspace.", code: "NOT_FOUND" }, 404);
  const { stats, transactions } = await getCustomerStats(ctx.db, ctx.workspaceId, row.id);
  const incomeRows = await ctx.db
    .select()
    .from(businessIncome)
    .where(and(eq(businessIncome.workspaceId, ctx.workspaceId), eq(businessIncome.customerId, row.id)))
    .orderBy(desc(businessIncome.receivedDate))
    .limit(25);
  return c.json({
    customer: serializeCustomer(row),
    stats,
    transactions,
    income: incomeRows.map((i) => serializeIncome(i, row.name)),
  });
});

businessRoutes.patch("/customers/:id", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const body = await c.req.json().catch(() => null);
  const parsed = customerUpdateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const id = idParam(c);
  const [existing] = await ctx.db
    .select()
    .from(businessCustomers)
    .where(and(eq(businessCustomers.workspaceId, ctx.workspaceId), eq(businessCustomers.id, id)))
    .limit(1);
  if (!existing) return c.json({ error: "Customer not found in this business workspace.", code: "NOT_FOUND" }, 404);

  const data = parsed.data;
  const archivingChange = data.archived !== undefined && data.archived !== Boolean(existing.archivedAt);
  if (archivingChange) {
    requireMinRole(ctx, "admin", data.archived ? "archive customers" : "restore customers");
  }
  const nowIso = new Date().toISOString();
  await ctx.db
    .update(businessCustomers)
    .set({
      name: data.name ?? existing.name,
      phone: data.phone !== undefined ? data.phone : existing.phone,
      email: data.email !== undefined ? data.email : existing.email,
      address: data.address !== undefined ? data.address : existing.address,
      customerType: data.customerType ?? existing.customerType,
      notes: data.notes !== undefined ? data.notes : existing.notes,
      archivedAt:
        data.archived === undefined ? existing.archivedAt : data.archived ? nowIso : null,
      updatedAt: nowIso,
    })
    .where(and(eq(businessCustomers.workspaceId, ctx.workspaceId), eq(businessCustomers.id, id)));
  await writeBusinessAudit(ctx.db, {
    workspaceId: ctx.workspaceId,
    actorId: ctx.actorUserId,
    action: archivingChange ? (data.archived ? "customer.archived" : "customer.restored") : "customer.updated",
    entityType: "customer",
    entityId: id,
    metadata: { name: data.name ?? existing.name },
  });
  const [row] = await ctx.db
    .select()
    .from(businessCustomers)
    .where(and(eq(businessCustomers.workspaceId, ctx.workspaceId), eq(businessCustomers.id, id)))
    .limit(1);
  return c.json({ customer: serializeCustomer(row) });
});

// ============================================================================
// Products & Services
// ============================================================================

const catalogListQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.string().trim().max(60).optional(),
  status: z.enum(["active", "inactive", "all"]).optional(),
  sort: z.enum(["name", "price_asc", "price_desc", "newest"]).optional(),
});

function applyCatalogFilters(
  query: z.infer<typeof catalogListQuerySchema>,
  workspaceId: string,
  cols: {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    workspaceId: SQLiteColumn<any>;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    name: SQLiteColumn<any>;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    category: SQLiteColumn<any>;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    isActive: SQLiteColumn<any>;
  }
): SQL[] {
  const conds: SQL[] = [eq(cols.workspaceId, workspaceId)];
  const status = query.status ?? "active";
  if (status === "active") conds.push(eq(cols.isActive, true));
  else if (status === "inactive") conds.push(eq(cols.isActive, false));
  if (query.category) conds.push(eq(cols.category, query.category));
  if (query.q) {
    const pattern = `%${query.q.replace(/[%_]/g, "")}%`;
    conds.push(sql`(${cols.name} LIKE ${pattern} OR COALESCE(${cols.category}, '') LIKE ${pattern})`);
  }
  return conds;
}

businessRoutes.get("/products", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const parsed = catalogListQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return validationError(c, parsed.error);
  const q = parsed.data;
  const conds = applyCatalogFilters(q, ctx.workspaceId, {
    workspaceId: businessProducts.workspaceId,
    name: businessProducts.name,
    category: businessProducts.category,
    isActive: businessProducts.isActive,
  });
  if (q.q) {
    const pattern = `%${q.q.replace(/[%_]/g, "")}%`;
    conds.push(sql`COALESCE(${businessProducts.sku}, '') LIKE ${pattern}`);
  }
  const order =
    q.sort === "price_asc"
      ? asc(businessProducts.sellingPriceMinor)
      : q.sort === "price_desc"
        ? desc(businessProducts.sellingPriceMinor)
        : q.sort === "newest"
          ? desc(businessProducts.createdAt)
          : asc(businessProducts.name);
  const rows = await ctx.db
    .select()
    .from(businessProducts)
    .where(and(...conds))
    .orderBy(order)
    .limit(500);
  const categoryRows = await ctx.db
    .selectDistinct({ category: businessProducts.category })
    .from(businessProducts)
    .where(eq(businessProducts.workspaceId, ctx.workspaceId));
  return c.json({
    products: rows.map(serializeProduct),
    categories: categoryRows.map((r) => r.category).sort(),
    count: rows.length,
  });
});

businessRoutes.post("/products", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const body = await c.req.json().catch(() => null);
  const parsed = productCreateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const sku = parsed.data.sku ?? null;
  if (sku) {
    const [dup] = await ctx.db
      .select({ id: businessProducts.id })
      .from(businessProducts)
      .where(and(eq(businessProducts.workspaceId, ctx.workspaceId), eq(businessProducts.sku, sku)))
      .limit(1);
    if (dup) {
      return c.json({ error: `A product with SKU "${sku}" already exists in this workspace.`, code: "DUPLICATE_SKU" }, 409);
    }
  }
  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  await ctx.db.insert(businessProducts).values({
    id,
    workspaceId: ctx.workspaceId,
    name: parsed.data.name,
    description: parsed.data.description ?? null,
    sku,
    category: parsed.data.category,
    sellingPriceMinor: parsed.data.sellingPriceMinor,
    imageKey: parsed.data.imageKey ?? null,
    isActive: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  await writeBusinessAudit(ctx.db, {
    workspaceId: ctx.workspaceId,
    actorId: ctx.actorUserId,
    action: "product.created",
    entityType: "product",
    entityId: id,
    metadata: { name: parsed.data.name, sellingPriceMinor: parsed.data.sellingPriceMinor },
  });
  const [row] = await ctx.db
    .select()
    .from(businessProducts)
    .where(and(eq(businessProducts.workspaceId, ctx.workspaceId), eq(businessProducts.id, id)))
    .limit(1);
  return c.json({ product: serializeProduct(row) }, 201);
});

businessRoutes.get("/products/:id", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const [row] = await ctx.db
    .select()
    .from(businessProducts)
    .where(and(eq(businessProducts.workspaceId, ctx.workspaceId), eq(businessProducts.id, idParam(c))))
    .limit(1);
  if (!row) return c.json({ error: "Product not found in this business workspace.", code: "NOT_FOUND" }, 404);
  return c.json({ product: serializeProduct(row) });
});

businessRoutes.patch("/products/:id", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const body = await c.req.json().catch(() => null);
  const parsed = productUpdateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const id = idParam(c);
  const [existing] = await ctx.db
    .select()
    .from(businessProducts)
    .where(and(eq(businessProducts.workspaceId, ctx.workspaceId), eq(businessProducts.id, id)))
    .limit(1);
  if (!existing) return c.json({ error: "Product not found in this business workspace.", code: "NOT_FOUND" }, 404);
  const data = parsed.data;
  const activeChange = data.isActive !== undefined && data.isActive !== Boolean(existing.isActive);
  if (activeChange) requireMinRole(ctx, "admin", data.isActive ? "restore products" : "archive products");
  const nextSku = data.sku !== undefined ? data.sku : existing.sku;
  if (nextSku && nextSku !== existing.sku) {
    const [dup] = await ctx.db
      .select({ id: businessProducts.id })
      .from(businessProducts)
      .where(and(eq(businessProducts.workspaceId, ctx.workspaceId), eq(businessProducts.sku, nextSku)))
      .limit(1);
    if (dup && dup.id !== id) {
      return c.json({ error: `A product with SKU "${nextSku}" already exists in this workspace.`, code: "DUPLICATE_SKU" }, 409);
    }
  }
  const nowIso = new Date().toISOString();
  await ctx.db
    .update(businessProducts)
    .set({
      name: data.name ?? existing.name,
      description: data.description !== undefined ? data.description : existing.description,
      sku: nextSku,
      category: data.category ?? existing.category,
      sellingPriceMinor: data.sellingPriceMinor ?? existing.sellingPriceMinor,
      imageKey: data.imageKey !== undefined ? data.imageKey : existing.imageKey,
      isActive: data.isActive !== undefined ? data.isActive : existing.isActive,
      updatedAt: nowIso,
    })
    .where(and(eq(businessProducts.workspaceId, ctx.workspaceId), eq(businessProducts.id, id)));
  await writeBusinessAudit(ctx.db, {
    workspaceId: ctx.workspaceId,
    actorId: ctx.actorUserId,
    action: activeChange ? (data.isActive ? "product.restored" : "product.archived") : "product.updated",
    entityType: "product",
    entityId: id,
    metadata: {
      name: data.name ?? existing.name,
      previousPriceMinor: existing.sellingPriceMinor,
      sellingPriceMinor: data.sellingPriceMinor ?? existing.sellingPriceMinor,
      note: "Price changes never alter recorded transaction unit prices (snapshots).",
    },
  });
  const [row] = await ctx.db
    .select()
    .from(businessProducts)
    .where(and(eq(businessProducts.workspaceId, ctx.workspaceId), eq(businessProducts.id, id)))
    .limit(1);
  return c.json({ product: serializeProduct(row) });
});

businessRoutes.post("/products/:id/archive", async (c) => {
  const ctx = await resolveBusinessContext(c);
  requireMinRole(ctx, "admin", "archive products");
  const id = idParam(c);
  const [existing] = await ctx.db
    .select()
    .from(businessProducts)
    .where(and(eq(businessProducts.workspaceId, ctx.workspaceId), eq(businessProducts.id, id)))
    .limit(1);
  if (!existing) return c.json({ error: "Product not found in this business workspace.", code: "NOT_FOUND" }, 404);
  await ctx.db
    .update(businessProducts)
    .set({ isActive: false, updatedAt: new Date().toISOString() })
    .where(and(eq(businessProducts.workspaceId, ctx.workspaceId), eq(businessProducts.id, id)));
  await writeBusinessAudit(ctx.db, { workspaceId: ctx.workspaceId, actorId: ctx.actorUserId, action: "product.archived", entityType: "product", entityId: id, metadata: { name: existing.name } });
  const [row] = await ctx.db.select().from(businessProducts).where(and(eq(businessProducts.workspaceId, ctx.workspaceId), eq(businessProducts.id, id))).limit(1);
  return c.json({ product: serializeProduct(row) });
});

businessRoutes.post("/products/:id/restore", async (c) => {
  const ctx = await resolveBusinessContext(c);
  requireMinRole(ctx, "admin", "restore products");
  const id = idParam(c);
  const [existing] = await ctx.db
    .select()
    .from(businessProducts)
    .where(and(eq(businessProducts.workspaceId, ctx.workspaceId), eq(businessProducts.id, id)))
    .limit(1);
  if (!existing) return c.json({ error: "Product not found in this business workspace.", code: "NOT_FOUND" }, 404);
  await ctx.db
    .update(businessProducts)
    .set({ isActive: true, updatedAt: new Date().toISOString() })
    .where(and(eq(businessProducts.workspaceId, ctx.workspaceId), eq(businessProducts.id, id)));
  await writeBusinessAudit(ctx.db, { workspaceId: ctx.workspaceId, actorId: ctx.actorUserId, action: "product.restored", entityType: "product", entityId: id, metadata: { name: existing.name } });
  const [row] = await ctx.db.select().from(businessProducts).where(and(eq(businessProducts.workspaceId, ctx.workspaceId), eq(businessProducts.id, id))).limit(1);
  return c.json({ product: serializeProduct(row) });
});

// Optional product image stored in R2 (workspace-scoped, owner-checked on read).
businessRoutes.post("/products/:id/image", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const id = idParam(c);
  const [existing] = await ctx.db
    .select()
    .from(businessProducts)
    .where(and(eq(businessProducts.workspaceId, ctx.workspaceId), eq(businessProducts.id, id)))
    .limit(1);
  if (!existing) return c.json({ error: "Product not found in this business workspace.", code: "NOT_FOUND" }, 404);
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") {
    return c.json({ error: "Choose an image file (JPG, PNG, or WebP).", code: "VALIDATION_ERROR" }, 400);
  }
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    return c.json({ error: "Only JPG, PNG, or WebP product images are supported.", code: "VALIDATION_ERROR" }, 400);
  }
  if (file.size <= 0 || file.size > 2 * 1024 * 1024) {
    return c.json({ error: "Product image must be under 2 MB.", code: "VALIDATION_ERROR" }, 400);
  }
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const key = `business/${ctx.workspaceId}/products/${id}/${crypto.randomUUID()}.${ext}`;
  if (existing.imageKey && existing.imageKey.startsWith(`business/${ctx.workspaceId}/`)) {
    await ctx.env.R2.delete(existing.imageKey).catch(() => null);
  }
  await ctx.env.R2.put(key, await file.arrayBuffer(), {
    httpMetadata: { contentType: file.type },
    customMetadata: { workspaceId: ctx.workspaceId, productId: id },
  });
  await ctx.db
    .update(businessProducts)
    .set({ imageKey: key, updatedAt: new Date().toISOString() })
    .where(and(eq(businessProducts.workspaceId, ctx.workspaceId), eq(businessProducts.id, id)));
  const [row] = await ctx.db.select().from(businessProducts).where(and(eq(businessProducts.workspaceId, ctx.workspaceId), eq(businessProducts.id, id))).limit(1);
  return c.json({ product: serializeProduct(row), imageUrl: `/api/business/products/${id}/image` }, 201);
});

businessRoutes.get("/products/:id/image", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const [existing] = await ctx.db
    .select()
    .from(businessProducts)
    .where(and(eq(businessProducts.workspaceId, ctx.workspaceId), eq(businessProducts.id, idParam(c))))
    .limit(1);
  if (!existing || !existing.imageKey) return c.json({ error: "No product image.", code: "NOT_FOUND" }, 404);
  const obj = await ctx.env.R2.get(existing.imageKey);
  if (!obj) return c.json({ error: "No product image.", code: "NOT_FOUND" }, 404);
  const headers = new Headers();
  headers.set("Content-Type", obj.httpMetadata?.contentType || "image/jpeg");
  headers.set("Cache-Control", "private, max-age=300");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(obj.body, { headers });
});

businessRoutes.get("/services", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const parsed = catalogListQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return validationError(c, parsed.error);
  const q = parsed.data;
  const conds = applyCatalogFilters(q, ctx.workspaceId, {
    workspaceId: businessServices.workspaceId,
    name: businessServices.name,
    category: businessServices.category,
    isActive: businessServices.isActive,
  });
  const order =
    q.sort === "price_asc"
      ? asc(businessServices.priceMinor)
      : q.sort === "price_desc"
        ? desc(businessServices.priceMinor)
        : q.sort === "newest"
          ? desc(businessServices.createdAt)
          : asc(businessServices.name);
  const rows = await ctx.db
    .select()
    .from(businessServices)
    .where(and(...conds))
    .orderBy(order)
    .limit(500);
  const categoryRows = await ctx.db
    .selectDistinct({ category: businessServices.category })
    .from(businessServices)
    .where(eq(businessServices.workspaceId, ctx.workspaceId));
  return c.json({
    services: rows.map(serializeService),
    categories: categoryRows.map((r) => r.category).sort(),
    count: rows.length,
  });
});

businessRoutes.post("/services", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const body = await c.req.json().catch(() => null);
  const parsed = serviceCreateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  await ctx.db.insert(businessServices).values({
    id,
    workspaceId: ctx.workspaceId,
    name: parsed.data.name,
    description: parsed.data.description ?? null,
    category: parsed.data.category,
    priceMinor: parsed.data.priceMinor,
    estimatedDurationMinutes: parsed.data.estimatedDurationMinutes ?? null,
    isActive: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  await writeBusinessAudit(ctx.db, {
    workspaceId: ctx.workspaceId,
    actorId: ctx.actorUserId,
    action: "service.created",
    entityType: "service",
    entityId: id,
    metadata: { name: parsed.data.name, priceMinor: parsed.data.priceMinor },
  });
  const [row] = await ctx.db
    .select()
    .from(businessServices)
    .where(and(eq(businessServices.workspaceId, ctx.workspaceId), eq(businessServices.id, id)))
    .limit(1);
  return c.json({ service: serializeService(row) }, 201);
});

businessRoutes.get("/services/:id", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const [row] = await ctx.db
    .select()
    .from(businessServices)
    .where(and(eq(businessServices.workspaceId, ctx.workspaceId), eq(businessServices.id, idParam(c))))
    .limit(1);
  if (!row) return c.json({ error: "Service not found in this business workspace.", code: "NOT_FOUND" }, 404);
  return c.json({ service: serializeService(row) });
});

businessRoutes.patch("/services/:id", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const body = await c.req.json().catch(() => null);
  const parsed = serviceUpdateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const id = idParam(c);
  const [existing] = await ctx.db
    .select()
    .from(businessServices)
    .where(and(eq(businessServices.workspaceId, ctx.workspaceId), eq(businessServices.id, id)))
    .limit(1);
  if (!existing) return c.json({ error: "Service not found in this business workspace.", code: "NOT_FOUND" }, 404);
  const data = parsed.data;
  const activeChange = data.isActive !== undefined && data.isActive !== Boolean(existing.isActive);
  if (activeChange) requireMinRole(ctx, "admin", data.isActive ? "restore services" : "archive services");
  await ctx.db
    .update(businessServices)
    .set({
      name: data.name ?? existing.name,
      description: data.description !== undefined ? data.description : existing.description,
      category: data.category ?? existing.category,
      priceMinor: data.priceMinor ?? existing.priceMinor,
      estimatedDurationMinutes:
        data.estimatedDurationMinutes !== undefined
          ? data.estimatedDurationMinutes
          : existing.estimatedDurationMinutes,
      isActive: data.isActive !== undefined ? data.isActive : existing.isActive,
      updatedAt: new Date().toISOString(),
    })
    .where(and(eq(businessServices.workspaceId, ctx.workspaceId), eq(businessServices.id, id)));
  await writeBusinessAudit(ctx.db, {
    workspaceId: ctx.workspaceId,
    actorId: ctx.actorUserId,
    action: activeChange ? (data.isActive ? "service.restored" : "service.archived") : "service.updated",
    entityType: "service",
    entityId: id,
    metadata: {
      name: data.name ?? existing.name,
      previousPriceMinor: existing.priceMinor,
      priceMinor: data.priceMinor ?? existing.priceMinor,
    },
  });
  const [row] = await ctx.db
    .select()
    .from(businessServices)
    .where(and(eq(businessServices.workspaceId, ctx.workspaceId), eq(businessServices.id, id)))
    .limit(1);
  return c.json({ service: serializeService(row) });
});

businessRoutes.post("/services/:id/archive", async (c) => {
  const ctx = await resolveBusinessContext(c);
  requireMinRole(ctx, "admin", "archive services");
  const id = idParam(c);
  const [existing] = await ctx.db
    .select()
    .from(businessServices)
    .where(and(eq(businessServices.workspaceId, ctx.workspaceId), eq(businessServices.id, id)))
    .limit(1);
  if (!existing) return c.json({ error: "Service not found in this business workspace.", code: "NOT_FOUND" }, 404);
  await ctx.db.update(businessServices).set({ isActive: false, updatedAt: new Date().toISOString() }).where(and(eq(businessServices.workspaceId, ctx.workspaceId), eq(businessServices.id, id)));
  await writeBusinessAudit(ctx.db, { workspaceId: ctx.workspaceId, actorId: ctx.actorUserId, action: "service.archived", entityType: "service", entityId: id, metadata: { name: existing.name } });
  const [row] = await ctx.db.select().from(businessServices).where(and(eq(businessServices.workspaceId, ctx.workspaceId), eq(businessServices.id, id))).limit(1);
  return c.json({ service: serializeService(row) });
});

businessRoutes.post("/services/:id/restore", async (c) => {
  const ctx = await resolveBusinessContext(c);
  requireMinRole(ctx, "admin", "restore services");
  const id = idParam(c);
  const [existing] = await ctx.db
    .select()
    .from(businessServices)
    .where(and(eq(businessServices.workspaceId, ctx.workspaceId), eq(businessServices.id, id)))
    .limit(1);
  if (!existing) return c.json({ error: "Service not found in this business workspace.", code: "NOT_FOUND" }, 404);
  await ctx.db.update(businessServices).set({ isActive: true, updatedAt: new Date().toISOString() }).where(and(eq(businessServices.workspaceId, ctx.workspaceId), eq(businessServices.id, id)));
  await writeBusinessAudit(ctx.db, { workspaceId: ctx.workspaceId, actorId: ctx.actorUserId, action: "service.restored", entityType: "service", entityId: id, metadata: { name: existing.name } });
  const [row] = await ctx.db.select().from(businessServices).where(and(eq(businessServices.workspaceId, ctx.workspaceId), eq(businessServices.id, id))).limit(1);
  return c.json({ service: serializeService(row) });
});

// Active catalogue + customers for the "Record sale" form.
businessRoutes.get("/catalog", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const [products, services, customers] = await Promise.all([
    ctx.db
      .select()
      .from(businessProducts)
      .where(and(eq(businessProducts.workspaceId, ctx.workspaceId), eq(businessProducts.isActive, true)))
      .orderBy(asc(businessProducts.name)),
    ctx.db
      .select()
      .from(businessServices)
      .where(and(eq(businessServices.workspaceId, ctx.workspaceId), eq(businessServices.isActive, true)))
      .orderBy(asc(businessServices.name)),
    ctx.db
      .select()
      .from(businessCustomers)
      .where(and(eq(businessCustomers.workspaceId, ctx.workspaceId), isNull(businessCustomers.archivedAt)))
      .orderBy(asc(businessCustomers.name))
      .limit(500),
  ]);
  return c.json({
    products: products.map(serializeProduct),
    services: services.map(serializeService),
    customers: customers.map(serializeCustomer),
  });
});

// ============================================================================
// Transactions (sales)
// ============================================================================

const transactionListQuerySchema = z.object({
  preset: z.string().trim().max(20).optional(),
  from: z.string().trim().max(10).optional(),
  to: z.string().trim().max(10).optional(),
  q: z.string().trim().max(160).optional(),
  status: z.enum(BUSINESS_PAYMENT_STATUSES).optional(),
  paymentMethod: z.enum(BUSINESS_PAYMENT_METHODS).optional(),
  customerId: z.string().trim().max(80).optional(),
  sort: z.enum(["date_desc", "date_asc", "total_desc", "total_asc"]).optional(),
  page: z.string().optional(),
  pageSize: z.string().optional(),
});

businessRoutes.get("/transactions", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const parsed = transactionListQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return validationError(c, parsed.error);
  const q = parsed.data;
  const tz = timezoneFor(c, ctx);
  const range = resolveRangeFromQuery(c, tz, { allowAll: true, defaultPreset: "this_month" });
  const bounds = dateOrAllRange(range);

  const conds: SQL[] = [eq(businessTransactions.workspaceId, ctx.workspaceId)];
  if (bounds) {
    conds.push(gte(businessTransactions.transactionDate, bounds.from));
    conds.push(lte(businessTransactions.transactionDate, bounds.to));
  }
  if (q.status) conds.push(eq(businessTransactions.paymentStatus, q.status));
  if (q.paymentMethod) conds.push(eq(businessTransactions.paymentMethod, q.paymentMethod));
  if (q.customerId) conds.push(eq(businessTransactions.customerId, q.customerId));
  if (q.q) {
    const pattern = `%${q.q.replace(/[%_]/g, "")}%`;
    conds.push(
      sql`(${businessTransactions.transactionReference} LIKE ${pattern} OR COALESCE(${businessTransactions.notes}, '') LIKE ${pattern} OR COALESCE((SELECT c.name FROM business_customers c WHERE c.id = ${businessTransactions.customerId}), '') LIKE ${pattern} OR EXISTS (SELECT 1 FROM business_transaction_items i WHERE i.transaction_id = ${businessTransactions.id} AND i.item_name_snapshot LIKE ${pattern}))`
    );
  }
  const where = and(...conds);
  const pageSize = clampInt(q.pageSize, 25, 1, 100);
  const page = clampInt(q.page, 1, 1, 10_000);

  const [countRow] = await ctx.db
    .select({ count: sql<number>`count(*)` })
    .from(businessTransactions)
    .where(where);
  const total = Number(countRow?.count ?? 0);

  const order =
    q.sort === "date_asc"
      ? [asc(businessTransactions.transactionDate), asc(businessTransactions.createdAt)]
      : q.sort === "total_desc"
        ? [desc(businessTransactions.totalMinor)]
        : q.sort === "total_asc"
          ? [asc(businessTransactions.totalMinor)]
          : [desc(businessTransactions.transactionDate), desc(businessTransactions.createdAt)];

  const rows = await ctx.db
    .select()
    .from(businessTransactions)
    .where(where)
    .orderBy(...order)
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const withMeta = await attachTransactionListMeta(ctx.db, ctx.workspaceId, rows);

  return c.json({
    transactions: withMeta.map((t) => serializeTransaction(t, {
      customerName: t.customerName,
      refundedTotalMinor: t.refundedTotalMinor,
      itemCount: t.itemCount,
    })),
    pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
    range: range === "all" ? { preset: "all", from: null, to: null, label: "All dates", timezone: tz } : { preset: range.preset, from: range.from, to: range.to, label: range.label, timezone: tz },
  });
});

businessRoutes.post("/transactions", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return c.json({ error: "Invalid request body.", code: "VALIDATION_ERROR" }, 400);
  // Idempotency key may be sent as a header or inside the body (stripped from validated data).
  const rawKey = c.req.header("idempotency-key") ?? body.idempotencyKey;
  const idempotencyKey = typeof rawKey === "string" ? rawKey.trim() : null;
  if (idempotencyKey && idempotencyKey.length > 120) {
    return c.json({ error: "Idempotency key is too long.", code: "INVALID_IDEMPOTENCY_KEY" }, 400);
  }
  const parsed = transactionCreateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);

  const result = await createBusinessTransaction(ctx, parsed.data, { idempotencyKey });
  const loaded = await loadTransactionWithRelations(ctx.db, ctx.workspaceId, result.transactionId);
  if (!loaded) throw new BusinessRuleError(500 as never, "INTERNAL", "Transaction was not found after saving.");

  // Phase 6: deduct inventory-tracked products on non-duplicate finalized sales.
  if (!result.duplicate) {
    const locationId = typeof body.locationId === "string" ? body.locationId : undefined;
    await deductStockForSaleItems({
      db: ctx.db,
      workspaceId: ctx.workspaceId,
      transactionId: loaded.transaction.id,
      transactionReference: loaded.transaction.transactionReference,
      items: loaded.items.map((i) => ({
        itemType: i.itemType,
        itemReferenceId: i.itemReferenceId,
        quantity: i.quantity,
      })),
      createdBy: ctx.actorUserId,
      locationId,
    });
  }

  return c.json(
    {
      duplicate: result.duplicate,
      transaction: serializeTransaction(loaded.transaction, {
        customerName: loaded.customerName,
        items: loaded.items,
        refunds: loaded.refunds,
        refundedTotalMinor: loaded.refunds.reduce((s, r) => s + r.amountMinor, 0),
      }),
    },
    result.duplicate ? 200 : 201
  );
});

businessRoutes.get("/transactions/:id", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const loaded = await loadTransactionWithRelations(ctx.db, ctx.workspaceId, idParam(c));
  if (!loaded) return c.json({ error: "Transaction not found in this business workspace.", code: "NOT_FOUND" }, 404);
  return c.json({
    transaction: serializeTransaction(loaded.transaction, {
      customerName: loaded.customerName,
      items: loaded.items,
      refunds: loaded.refunds,
      refundedTotalMinor: loaded.refunds.reduce((s, r) => s + r.amountMinor, 0),
    }),
    viewer: { userId: ctx.actorUserId, role: ctx.role },
    activity: [],
  });
});

businessRoutes.patch("/transactions/:id", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const body = await c.req.json().catch(() => null);
  const parsed = transactionUpdateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const id = idParam(c);
  await updateBusinessTransaction(ctx, id, parsed.data);
  const loaded = await loadTransactionWithRelations(ctx.db, ctx.workspaceId, id);
  if (!loaded) return c.json({ error: "Transaction not found in this business workspace.", code: "NOT_FOUND" }, 404);
  return c.json({
    transaction: serializeTransaction(loaded.transaction, {
      customerName: loaded.customerName,
      items: loaded.items,
      refunds: loaded.refunds,
      refundedTotalMinor: loaded.refunds.reduce((s, r) => s + r.amountMinor, 0),
    }),
  });
});

businessRoutes.post("/transactions/:id/refunds", async (c) => {
  const ctx = await resolveBusinessContext(c);
  requireMinRole(ctx, "admin", "record refunds");
  const body = await c.req.json().catch(() => null);
  const parsed = refundCreateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const id = idParam(c);
  const result = await recordBusinessRefund(ctx, id, parsed.data);
  const loaded = await loadTransactionWithRelations(ctx.db, ctx.workspaceId, id);
  if (!loaded) return c.json({ error: "Transaction not found in this business workspace.", code: "NOT_FOUND" }, 404);

  // Phase 6: restock ONLY explicitly approved restockable items on refund.
  const rawRestock = (body as Record<string, unknown> | null)?.restockItems;
  if (Array.isArray(rawRestock)) {
    for (const entry of rawRestock) {
      if (!entry || typeof entry !== "object") continue;
      const e = entry as { productId?: unknown; quantity?: unknown; locationId?: unknown };
      if (typeof e.productId === "string" && typeof e.quantity === "number" && e.quantity > 0) {
        await applyStockMovement({
          db: ctx.db,
          workspaceId: ctx.workspaceId,
          productId: e.productId,
          locationId: typeof e.locationId === "string" ? e.locationId : undefined,
          movementType: "customer_return",
          quantityDelta: e.quantity,
          reason: `Refund return on ${loaded.transaction.transactionReference}`,
          referenceType: "refund",
          referenceId: result.refundId,
          createdBy: ctx.actorUserId,
        });
      }
    }
  }

  return c.json(
    {
      refundId: result.refundId,
      refundedTotalMinor: result.refundedTotalMinor,
      fullyRefunded: result.fullyRefunded,
      transaction: serializeTransaction(loaded.transaction, {
        customerName: loaded.customerName,
        items: loaded.items,
        refunds: loaded.refunds,
        refundedTotalMinor: loaded.refunds.reduce((s, r) => s + r.amountMinor, 0),
      }),
    },
    201
  );
});

// ============================================================================
// Income (additional / manual business income)
// ============================================================================

const incomeListQuerySchema = z.object({
  preset: z.string().trim().max(20).optional(),
  from: z.string().trim().max(10).optional(),
  to: z.string().trim().max(10).optional(),
  category: z.enum(BUSINESS_INCOME_CATEGORY_IDS).optional(),
  paymentMethod: z.enum(BUSINESS_PAYMENT_METHODS).optional(),
  customerId: z.string().trim().max(80).optional(),
  q: z.string().trim().max(160).optional(),
});

businessRoutes.get("/income", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const parsed = incomeListQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return validationError(c, parsed.error);
  const q = parsed.data;
  const tz = timezoneFor(c, ctx);
  const range = resolveRangeFromQuery(c, tz, { allowAll: true, defaultPreset: "this_month" });

  const conds: SQL[] = [eq(businessIncome.workspaceId, ctx.workspaceId)];
  if (range !== "all") {
    conds.push(gte(businessIncome.receivedDate, range.from), lte(businessIncome.receivedDate, range.to));
  }
  if (q.category) conds.push(eq(businessIncome.category, q.category));
  if (q.paymentMethod) conds.push(eq(businessIncome.paymentMethod, q.paymentMethod));
  if (q.customerId) conds.push(eq(businessIncome.customerId, q.customerId));
  if (q.q) {
    const pattern = `%${q.q.replace(/[%_]/g, "")}%`;
    conds.push(sql`(${businessIncome.description} LIKE ${pattern} OR COALESCE(${businessIncome.notes}, '') LIKE ${pattern} OR COALESCE((SELECT c.name FROM business_customers c WHERE c.id = ${businessIncome.customerId}), '') LIKE ${pattern})`);
  }
  const rows = await ctx.db
    .select()
    .from(businessIncome)
    .where(and(...conds))
    .orderBy(desc(businessIncome.receivedDate), desc(businessIncome.createdAt))
    .limit(500);

  const customerIds = [...new Set(rows.map((r) => r.customerId).filter((v): v is string => Boolean(v)))];
  const names = new Map<string, string>();
  if (customerIds.length > 0) {
    const cs = await ctx.db
      .select({ id: businessCustomers.id, name: businessCustomers.name })
      .from(businessCustomers)
      .where(and(eq(businessCustomers.workspaceId, ctx.workspaceId), inArray(businessCustomers.id, customerIds)));
    for (const x of cs) names.set(x.id, x.name);
  }
  const byCategoryMap = new Map<string, { category: string; totalMinor: number; count: number }>();
  let totalMinor = 0;
  for (const r of rows) {
    totalMinor += r.amountMinor;
    const cur = byCategoryMap.get(r.category) ?? { category: r.category, totalMinor: 0, count: 0 };
    cur.totalMinor += r.amountMinor;
    cur.count += 1;
    byCategoryMap.set(r.category, cur);
  }
  return c.json({
    income: rows.map((r) => serializeIncome(r, r.customerId ? names.get(r.customerId) ?? null : null)),
    summary: {
      totalMinor,
      count: rows.length,
      byCategory: [...byCategoryMap.values()].sort((a, b) => b.totalMinor - a.totalMinor),
    },
    range: range === "all" ? { preset: "all", from: null, to: null, label: "All dates", timezone: tz } : { preset: range.preset, from: range.from, to: range.to, label: range.label, timezone: tz },
    note: "This page lists manual / additional business income only. Sales recorded as transactions are reported under Sales and are never copied here, so revenue is counted once.",
  });
});

businessRoutes.post("/income", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const body = await c.req.json().catch(() => null);
  const parsed = incomeCreateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  let customerId: string | null = null;
  if (parsed.data.customerId) {
    const [cust] = await ctx.db
      .select({ id: businessCustomers.id, archivedAt: businessCustomers.archivedAt })
      .from(businessCustomers)
      .where(and(eq(businessCustomers.workspaceId, ctx.workspaceId), eq(businessCustomers.id, parsed.data.customerId)))
      .limit(1);
    if (!cust) return c.json({ error: "The selected customer was not found in this business workspace.", code: "CUSTOMER_NOT_FOUND" }, 404);
    if (cust.archivedAt) return c.json({ error: "The selected customer is archived.", code: "CUSTOMER_ARCHIVED" }, 422);
    customerId = cust.id;
  }
  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  await ctx.db.insert(businessIncome).values({
    id,
    workspaceId: ctx.workspaceId,
    description: parsed.data.description,
    category: parsed.data.category,
    amountMinor: parsed.data.amountMinor,
    receivedDate: parsed.data.receivedDate,
    paymentMethod: parsed.data.paymentMethod,
    customerId,
    notes: parsed.data.notes ?? null,
    createdBy: ctx.actorUserId,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  await writeBusinessAudit(ctx.db, {
    workspaceId: ctx.workspaceId,
    actorId: ctx.actorUserId,
    action: "income.created",
    entityType: "income",
    entityId: id,
    metadata: { description: parsed.data.description, amountMinor: parsed.data.amountMinor, category: parsed.data.category },
  });
  const [row] = await ctx.db.select().from(businessIncome).where(and(eq(businessIncome.workspaceId, ctx.workspaceId), eq(businessIncome.id, id))).limit(1);
  return c.json({ income: serializeIncome(row) }, 201);
});

businessRoutes.get("/income/:id", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const [row] = await ctx.db
    .select()
    .from(businessIncome)
    .where(and(eq(businessIncome.workspaceId, ctx.workspaceId), eq(businessIncome.id, idParam(c))))
    .limit(1);
  if (!row) return c.json({ error: "Income record not found in this business workspace.", code: "NOT_FOUND" }, 404);
  return c.json({ income: serializeIncome(row) });
});

businessRoutes.patch("/income/:id", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const body = await c.req.json().catch(() => null);
  const parsed = incomeUpdateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const id = idParam(c);
  const [existing] = await ctx.db
    .select()
    .from(businessIncome)
    .where(and(eq(businessIncome.workspaceId, ctx.workspaceId), eq(businessIncome.id, id)))
    .limit(1);
  if (!existing) return c.json({ error: "Income record not found in this business workspace.", code: "NOT_FOUND" }, 404);
  const data = parsed.data;
  let nextCustomerId = existing.customerId;
  if (data.customerId !== undefined) {
    if (data.customerId === null || data.customerId === "") {
      nextCustomerId = null;
    } else {
      const [cust] = await ctx.db
        .select({ id: businessCustomers.id })
        .from(businessCustomers)
        .where(and(eq(businessCustomers.workspaceId, ctx.workspaceId), eq(businessCustomers.id, data.customerId)))
        .limit(1);
      if (!cust) return c.json({ error: "The selected customer was not found in this business workspace.", code: "CUSTOMER_NOT_FOUND" }, 404);
      nextCustomerId = cust.id;
    }
  }
  await ctx.db
    .update(businessIncome)
    .set({
      description: data.description ?? existing.description,
      category: data.category ?? existing.category,
      amountMinor: data.amountMinor ?? existing.amountMinor,
      receivedDate: data.receivedDate ?? existing.receivedDate,
      paymentMethod: data.paymentMethod ?? existing.paymentMethod,
      customerId: nextCustomerId,
      notes: data.notes !== undefined ? data.notes : existing.notes,
      updatedAt: new Date().toISOString(),
    })
    .where(and(eq(businessIncome.workspaceId, ctx.workspaceId), eq(businessIncome.id, id)));
  await writeBusinessAudit(ctx.db, {
    workspaceId: ctx.workspaceId,
    actorId: ctx.actorUserId,
    action: "income.updated",
    entityType: "income",
    entityId: id,
    metadata: { previousAmountMinor: existing.amountMinor, amountMinor: data.amountMinor ?? existing.amountMinor },
  });
  const [row] = await ctx.db.select().from(businessIncome).where(and(eq(businessIncome.workspaceId, ctx.workspaceId), eq(businessIncome.id, id))).limit(1);
  return c.json({ income: serializeIncome(row) });
});

businessRoutes.delete("/income/:id", async (c) => {
  const ctx = await resolveBusinessContext(c);
  requireMinRole(ctx, "admin", "delete manual income records");
  const id = idParam(c);
  const [existing] = await ctx.db
    .select()
    .from(businessIncome)
    .where(and(eq(businessIncome.workspaceId, ctx.workspaceId), eq(businessIncome.id, id)))
    .limit(1);
  if (!existing) return c.json({ error: "Income record not found in this business workspace.", code: "NOT_FOUND" }, 404);
  await ctx.db.delete(businessIncome).where(and(eq(businessIncome.workspaceId, ctx.workspaceId), eq(businessIncome.id, id)));
  await writeBusinessAudit(ctx.db, {
    workspaceId: ctx.workspaceId,
    actorId: ctx.actorUserId,
    action: "income.deleted",
    entityType: "income",
    entityId: id,
    metadata: { description: existing.description, amountMinor: existing.amountMinor, category: existing.category, receivedDate: existing.receivedDate },
  });
  return c.json({ ok: true, deletedId: id });
});

// ============================================================================
// Expenses
// ============================================================================

const expenseListQuerySchema = z.object({
  preset: z.string().trim().max(20).optional(),
  from: z.string().trim().max(10).optional(),
  to: z.string().trim().max(10).optional(),
  category: z.enum(BUSINESS_EXPENSE_CATEGORY_IDS).optional(),
  paymentMethod: z.enum(BUSINESS_PAYMENT_METHODS).optional(),
  q: z.string().trim().max(160).optional(),
  includeArchived: z.enum(["true", "false"]).optional(),
});

businessRoutes.get("/expenses", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const parsed = expenseListQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return validationError(c, parsed.error);
  const q = parsed.data;
  const tz = timezoneFor(c, ctx);
  const range = resolveRangeFromQuery(c, tz, { allowAll: true, defaultPreset: "this_month" });

  const conds: SQL[] = [eq(businessExpenses.workspaceId, ctx.workspaceId)];
  if (range !== "all") {
    conds.push(gte(businessExpenses.expenseDate, range.from), lte(businessExpenses.expenseDate, range.to));
  }
  if (q.includeArchived !== "true") conds.push(isNull(businessExpenses.archivedAt));
  if (q.category) conds.push(eq(businessExpenses.category, q.category));
  if (q.paymentMethod) conds.push(eq(businessExpenses.paymentMethod, q.paymentMethod));
  if (q.q) {
    const pattern = `%${q.q.replace(/[%_]/g, "")}%`;
    conds.push(sql`(${businessExpenses.title} LIKE ${pattern} OR COALESCE(${businessExpenses.vendorName}, '') LIKE ${pattern} OR COALESCE(${businessExpenses.notes}, '') LIKE ${pattern})`);
  }
  const rows = await ctx.db
    .select()
    .from(businessExpenses)
    .where(and(...conds))
    .orderBy(desc(businessExpenses.expenseDate), desc(businessExpenses.createdAt))
    .limit(500);

  const docIds = [...new Set(rows.map((r) => r.documentId).filter((v): v is string => Boolean(v)))];
  const docNames = new Map<string, string>();
  if (docIds.length > 0) {
    const ds = await ctx.db
      .select({ id: documents.id, fileName: documents.fileName, originalFilename: documents.originalFilename })
      .from(documents)
      .where(and(eq(documents.workspaceId, ctx.workspaceId), inArray(documents.id, docIds)));
    for (const d of ds) docNames.set(d.id, d.originalFilename || d.fileName);
  }

  const activeRows = rows.filter((r) => !r.archivedAt);
  const byCategoryMap = new Map<string, { category: string; totalMinor: number; count: number }>();
  let totalMinor = 0;
  for (const r of activeRows) {
    totalMinor += r.amountMinor;
    const cur = byCategoryMap.get(r.category) ?? { category: r.category, totalMinor: 0, count: 0 };
    cur.totalMinor += r.amountMinor;
    cur.count += 1;
    byCategoryMap.set(r.category, cur);
  }
  return c.json({
    expenses: rows.map((r) => serializeExpense(r, r.documentId ? docNames.get(r.documentId) ?? null : null)),
    summary: {
      totalMinor,
      count: activeRows.length,
      archivedCount: rows.length - activeRows.length,
      byCategory: [...byCategoryMap.values()].sort((a, b) => b.totalMinor - a.totalMinor),
    },
    range: range === "all" ? { preset: "all", from: null, to: null, label: "All dates", timezone: tz } : { preset: range.preset, from: range.from, to: range.to, label: range.label, timezone: tz },
  });
});

// Monthly expense summary (last 6 months by default, or month=YYYY-MM for one month).
businessRoutes.get("/expenses/summary", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const tz = timezoneFor(c, ctx);
  const monthParam = c.req.query("month");
  const monthRe = /^\d{4}-\d{2}$/;
  const now = new Date();
  const rowsAll = await ctx.db
    .select()
    .from(businessExpenses)
    .where(and(eq(businessExpenses.workspaceId, ctx.workspaceId), isNull(businessExpenses.archivedAt)))
    .orderBy(desc(businessExpenses.expenseDate))
    .limit(2000);

  let focusMonth: string;
  if (monthParam && monthRe.test(monthParam)) {
    focusMonth = monthParam;
  } else {
    // Current month in the user's timezone.
    const { dateStringInTz } = await import("@/lib/personal/timezone");
    focusMonth = dateStringInTz(now, tz).slice(0, 7);
  }
  const months: Array<{ month: string; totalMinor: number; count: number }> = [];
  const byMonth = new Map<string, { totalMinor: number; count: number }>();
  for (const r of rowsAll) {
    const m = r.expenseDate.slice(0, 7);
    const cur = byMonth.get(m) ?? { totalMinor: 0, count: 0 };
    cur.totalMinor += r.amountMinor;
    cur.count += 1;
    byMonth.set(m, cur);
  }
  for (const [month, v] of [...byMonth.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 12)) {
    months.push({ month, ...v });
  }
  const focusRows = rowsAll.filter((r) => r.expenseDate.slice(0, 7) === focusMonth);
  const catMap = new Map<string, { category: string; totalMinor: number; count: number }>();
  for (const r of focusRows) {
    const cur = catMap.get(r.category) ?? { category: r.category, totalMinor: 0, count: 0 };
    cur.totalMinor += r.amountMinor;
    cur.count += 1;
    catMap.set(r.category, cur);
  }
  return c.json({
    month: focusMonth,
    monthTotalMinor: focusRows.reduce((s, r) => s + r.amountMinor, 0),
    monthCount: focusRows.length,
    monthByCategory: [...catMap.values()].sort((a, b) => b.totalMinor - a.totalMinor),
    months,
  });
});

async function assertDocumentInWorkspace(ctx: BusinessRequestContext, documentId: string | null | undefined) {
  if (!documentId) return null;
  const [doc] = await ctx.db
    .select({ id: documents.id })
    .from(documents)
    .where(and(eq(documents.id, documentId), eq(documents.workspaceId, ctx.workspaceId), isNull(documents.deletedAt)))
    .limit(1);
  if (!doc) {
    throw new BusinessRuleError(422, "INVALID_DOCUMENT", "The selected receipt/document was not found in this business workspace.");
  }
  return doc.id;
}

businessRoutes.post("/expenses", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const body = await c.req.json().catch(() => null);
  const parsed = expenseCreateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const documentId = await assertDocumentInWorkspace(ctx, parsed.data.documentId);
  const row = await insertExpense(ctx, { ...parsed.data, documentId });
  return c.json({ expense: row }, 201);
});

businessRoutes.get("/expenses/:id", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const [row] = await ctx.db
    .select()
    .from(businessExpenses)
    .where(and(eq(businessExpenses.workspaceId, ctx.workspaceId), eq(businessExpenses.id, idParam(c))))
    .limit(1);
  if (!row) return c.json({ error: "Expense not found in this business workspace.", code: "NOT_FOUND" }, 404);
  let documentName: string | null = null;
  if (row.documentId) {
    const [d] = await ctx.db
      .select({ fileName: documents.fileName, originalFilename: documents.originalFilename })
      .from(documents)
      .where(and(eq(documents.workspaceId, ctx.workspaceId), eq(documents.id, row.documentId)))
      .limit(1);
    documentName = d ? d.originalFilename || d.fileName : null;
  }
  return c.json({ expense: serializeExpense(row, documentName) });
});

businessRoutes.patch("/expenses/:id", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const body = await c.req.json().catch(() => null);
  const parsed = expenseUpdateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const id = idParam(c);
  const [existing] = await ctx.db
    .select()
    .from(businessExpenses)
    .where(and(eq(businessExpenses.workspaceId, ctx.workspaceId), eq(businessExpenses.id, id)))
    .limit(1);
  if (!existing) return c.json({ error: "Expense not found in this business workspace.", code: "NOT_FOUND" }, 404);
  const data = parsed.data;
  const archiveChange = data.archived !== undefined && data.archived !== Boolean(existing.archivedAt);
  if (archiveChange) requireMinRole(ctx, "admin", data.archived ? "archive expenses" : "restore expenses");
  let nextDocumentId = existing.documentId;
  if (data.documentId !== undefined) {
    nextDocumentId = await assertDocumentInWorkspace(ctx, data.documentId);
  }
  await ctx.db
    .update(businessExpenses)
    .set({
      title: data.title ?? existing.title,
      category: data.category ?? existing.category,
      amountMinor: data.amountMinor ?? existing.amountMinor,
      expenseDate: data.expenseDate ?? existing.expenseDate,
      paymentMethod: data.paymentMethod ?? existing.paymentMethod,
      vendorName: data.vendorName !== undefined ? data.vendorName : existing.vendorName,
      documentId: nextDocumentId,
      notes: data.notes !== undefined ? data.notes : existing.notes,
      archivedAt: data.archived === undefined ? existing.archivedAt : data.archived ? new Date().toISOString() : null,
      updatedAt: new Date().toISOString(),
    })
    .where(and(eq(businessExpenses.workspaceId, ctx.workspaceId), eq(businessExpenses.id, id)));
  await writeBusinessAudit(ctx.db, {
    workspaceId: ctx.workspaceId,
    actorId: ctx.actorUserId,
    action: archiveChange ? (data.archived ? "expense.archived" : "expense.restored") : "expense.updated",
    entityType: "expense",
    entityId: id,
    metadata: { title: data.title ?? existing.title, previousAmountMinor: existing.amountMinor, amountMinor: data.amountMinor ?? existing.amountMinor },
  });
  const [row] = await ctx.db.select().from(businessExpenses).where(and(eq(businessExpenses.workspaceId, ctx.workspaceId), eq(businessExpenses.id, id))).limit(1);
  return c.json({ expense: serializeExpense(row) });
});

businessRoutes.post("/expenses/:id/archive", async (c) => {
  const ctx = await resolveBusinessContext(c);
  requireMinRole(ctx, "admin", "archive expenses");
  const id = idParam(c);
  const [existing] = await ctx.db.select().from(businessExpenses).where(and(eq(businessExpenses.workspaceId, ctx.workspaceId), eq(businessExpenses.id, id))).limit(1);
  if (!existing) return c.json({ error: "Expense not found in this business workspace.", code: "NOT_FOUND" }, 404);
  const nowIso = new Date().toISOString();
  await ctx.db.update(businessExpenses).set({ archivedAt: nowIso, updatedAt: nowIso }).where(and(eq(businessExpenses.workspaceId, ctx.workspaceId), eq(businessExpenses.id, id)));
  await writeBusinessAudit(ctx.db, { workspaceId: ctx.workspaceId, actorId: ctx.actorUserId, action: "expense.archived", entityType: "expense", entityId: id, metadata: { title: existing.title } });
  const [row] = await ctx.db.select().from(businessExpenses).where(and(eq(businessExpenses.workspaceId, ctx.workspaceId), eq(businessExpenses.id, id))).limit(1);
  return c.json({ expense: serializeExpense(row) });
});

businessRoutes.post("/expenses/:id/restore", async (c) => {
  const ctx = await resolveBusinessContext(c);
  requireMinRole(ctx, "admin", "restore expenses");
  const id = idParam(c);
  const [existing] = await ctx.db.select().from(businessExpenses).where(and(eq(businessExpenses.workspaceId, ctx.workspaceId), eq(businessExpenses.id, id))).limit(1);
  if (!existing) return c.json({ error: "Expense not found in this business workspace.", code: "NOT_FOUND" }, 404);
  await ctx.db.update(businessExpenses).set({ archivedAt: null, updatedAt: new Date().toISOString() }).where(and(eq(businessExpenses.workspaceId, ctx.workspaceId), eq(businessExpenses.id, id)));
  await writeBusinessAudit(ctx.db, { workspaceId: ctx.workspaceId, actorId: ctx.actorUserId, action: "expense.restored", entityType: "expense", entityId: id, metadata: { title: existing.title } });
  const [row] = await ctx.db.select().from(businessExpenses).where(and(eq(businessExpenses.workspaceId, ctx.workspaceId), eq(businessExpenses.id, id))).limit(1);
  return c.json({ expense: serializeExpense(row) });
});

// ============================================================================
// Reports (+ CSV export)
// ============================================================================

function reportParams(c: BusinessHonoContext, ctx: BusinessRequestContext) {
  const raw = c.req.query();
  const tz = timezoneFor(c, ctx);
  const parsed = reportQuerySchema.safeParse({ ...raw, timezone: raw.timezone || tz });
  if (!parsed.success) return { ok: false as const, error: parsed.error };
  const q = parsed.data;
  const range = resolveBusinessRange({ preset: q.preset, from: q.from, to: q.to, timezone: tz });
  const filters: BusinessFilters = {
    customerId: q.customerId ?? null,
    itemType: q.itemType ?? null,
    itemId: q.itemId ?? null,
    status: q.status ?? null,
    paymentMethod: q.paymentMethod ?? null,
  };
  return { ok: true as const, data: { type: q.type, range, filters } };
}

businessRoutes.get("/reports", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const params = reportParams(c, ctx);
  if (!params.ok) return validationError(c, params.error);
  const report = await getBusinessReport(ctx.db, ctx.workspaceId, params.data);
  return c.json({ report, workspace: { id: ctx.workspaceId, name: ctx.workspaceName, currency: ctx.currency } });
});

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}
function csvLine(cells: unknown[]): string {
  return cells.map(csvCell).join(",");
}
const peso = (minor: number) => (minor / 100).toFixed(2);

function buildReportCsv(report: Awaited<ReturnType<typeof getBusinessReport>>): string {
  const lines: string[] = [];
  const meta = [
    ["Report", report.type],
    ["Date range", `${report.range.from} to ${report.range.to} (${report.range.timezone})`],
    ["Generated at", report.generatedAt],
    ["Note", "Simplified report from recorded data. Not audited financial statements and not official tax advice."],
  ];
  lines.push(csvLine(["SOLVIA AI — Business Report"]));
  for (const [k, v] of meta) lines.push(csvLine([k, v]));
  lines.push("");
  const r = report as unknown as Record<string, unknown>;
  const asRecord = (val: unknown): Record<string, unknown> =>
    (val && typeof val === "object" ? val : {}) as Record<string, unknown>;
  const num = (val: unknown): number => Number(val ?? 0);

  if (report.type === "profit_loss") {
    lines.push(csvLine(["Profit & loss overview"]));
    lines.push(csvLine(["Line item", "Amount (PHP)"]));
    const s = asRecord(r.summary);
    for (const [label, val] of [
      ["Gross sales", s.grossSalesMinor],
      ["Discounts", s.discountsMinor],
      ["Net sales", s.netSalesMinor],
      ["Refunds", s.refundsMinor],
      ["Net sales after refunds", s.netSalesAfterRefundsMinor],
      ["Other income", s.otherIncomeMinor],
      ["Total income", s.totalIncomeMinor],
      ["Recorded expenses", s.expensesMinor],
      ["Net operating result", s.netOperatingResultMinor],
      ["Receivables (unpaid balances)", s.receivablesMinor],
    ]) {
      lines.push(csvLine([label, peso(num(val))]));
    }
    lines.push("", csvLine(["Period", "From", "To", "Net sales after refunds (PHP)", "Other income (PHP)", "Recorded expenses (PHP)", "Net operating result (PHP)"]));
    for (const b of r.series as Array<Record<string, unknown>>) {
      lines.push(csvLine([b.label, b.from, b.to, peso(num(b.netSalesAfterRefundsMinor)), peso(num(b.otherIncomeMinor)), peso(num(b.expensesMinor)), peso(num(b.netOperatingResultMinor))]));
    }
    lines.push("", csvLine(["Expenses by category", "Records", "Amount (PHP)"]));
    for (const cat of r.expensesByCategory as Array<Record<string, unknown>>) lines.push(csvLine([cat.category, cat.count, peso(num(cat.totalMinor))]));
  } else if (report.type === "sales") {
    const s = asRecord(r.summary);
    lines.push(csvLine(["Sales report summary"]), csvLine(["Metric", "Value"]));
    lines.push(csvLine(["Gross sales (PHP)", peso(num(s.grossSalesMinor))]));
    lines.push(csvLine(["Discounts (PHP)", peso(num(s.discountsMinor))]));
    lines.push(csvLine(["Net sales (PHP)", peso(num(s.netSalesMinor))]));
    lines.push(csvLine(["Refunds (PHP)", peso(num(s.refundsMinor))]));
    lines.push(csvLine(["Net sales after refunds (PHP)", peso(num(s.netSalesAfterRefundsMinor))]));
    lines.push(csvLine(["Transactions", s.transactionCount]));
    lines.push(csvLine(["Average transaction (PHP)", peso(num(s.averageTransactionMinor))]));
    lines.push("", csvLine(["Reference", "Date", "Customer", "Subtotal (PHP)", "Discount (PHP)", "Total (PHP)", "Paid (PHP)", "Balance (PHP)", "Refunded (PHP)", "Status", "Payment method", "Notes"]));
    for (const t of r.rows as Array<Record<string, unknown>>) {
      lines.push(csvLine([t.transactionReference, t.transactionDate, t.customerName ?? "Walk-in", peso(num(t.subtotalMinor)), peso(num(t.discountMinor)), peso(num(t.totalMinor)), peso(num(t.amountPaidMinor)), peso(num(t.balanceMinor)), peso(num(t.refundedTotalMinor)), t.paymentStatus, t.paymentMethod, t.notes ?? ""]));
    }
  } else if (report.type === "income") {
    const s = asRecord(r.summary);
    lines.push(csvLine(["Additional business income", "Records", "Amount (PHP)"]));
    for (const cat of s.byCategory as Array<Record<string, unknown>>) lines.push(csvLine([cat.category, cat.count, peso(num(cat.totalMinor))]));
    lines.push(csvLine(["Total additional income (PHP)", s.count, peso(num(s.totalMinor))]));
    lines.push("", csvLine(["Date", "Description", "Category", "Amount (PHP)", "Payment method", "Customer", "Notes"]));
    for (const i of r.rows as Array<Record<string, unknown>>) {
      lines.push(csvLine([i.receivedDate, i.description, i.category, peso(num(i.amountMinor)), i.paymentMethod, i.customerName ?? "", i.notes ?? ""]));
    }
  } else if (report.type === "expenses") {
    const s = asRecord(r.summary);
    lines.push(csvLine(["Recorded expenses", "Records", "Amount (PHP)"]));
    for (const cat of s.byCategory as Array<Record<string, unknown>>) lines.push(csvLine([cat.category, cat.count, peso(num(cat.totalMinor))]));
    lines.push(csvLine(["Total recorded expenses (PHP)", s.count, peso(num(s.totalMinor))]));
    lines.push("", csvLine(["Date", "Title", "Category", "Amount (PHP)", "Payment method", "Vendor / payee", "Linked document", "Notes"]));
    for (const e of r.rows as Array<Record<string, unknown>>) {
      lines.push(csvLine([e.expenseDate, e.title, e.category, peso(num(e.amountMinor)), e.paymentMethod, e.vendorName ?? "", e.documentId ?? "", e.notes ?? ""]));
    }
  } else if (report.type === "transactions") {
    const s = asRecord(r.summary);
    lines.push(csvLine(["Transactions report"]));
    lines.push(csvLine(["Transactions", s.count]), csvLine(["Total recorded (PHP)", peso(num(s.totalMinor))]), csvLine(["Amount paid (PHP)", peso(num(s.paidMinor))]), csvLine(["Outstanding balance (PHP)", peso(num(s.balanceMinor))]), csvLine(["Refunds (PHP)", peso(num(s.refundsMinor))]));
    lines.push("", csvLine(["Reference", "Date", "Customer", "Subtotal (PHP)", "Discount (PHP)", "Total (PHP)", "Paid (PHP)", "Balance (PHP)", "Refunded (PHP)", "Status", "Payment method", "Items", "Notes"]));
    for (const t of r.rows as Array<Record<string, unknown>>) {
      lines.push(csvLine([t.transactionReference, t.transactionDate, t.customerName ?? "Walk-in", peso(Number(t.subtotalMinor)), peso(Number(t.discountMinor)), peso(Number(t.totalMinor)), peso(Number(t.amountPaidMinor)), peso(Number(t.balanceMinor)), peso(Number(t.refundedTotalMinor)), t.paymentStatus, t.paymentMethod, t.itemCount, t.notes ?? ""]));
    }
  } else if (report.type === "customers") {
    lines.push(csvLine(["Customer activity report"]));
    lines.push("", csvLine(["Customer", "Transactions", "Total purchases (PHP)", "Amount paid (PHP)", "Outstanding balance (PHP)", "Refunds (PHP)", "Last transaction date"]));
    for (const row of r.rows as Array<Record<string, unknown>>) {
      lines.push(csvLine([row.customerName, row.transactionCount, peso(Number(row.totalPurchasesMinor)), peso(Number(row.amountPaidMinor)), peso(Number(row.balanceMinor)), peso(Number(row.refundsMinor)), row.lastTransactionDate ?? ""]));
    }
  } else {
    lines.push(csvLine(["Product & service performance report"]));
    lines.push("", csvLine(["Item", "Type", "Quantity sold", "Recorded revenue (PHP)", "Transactions"]));
    for (const row of r.rows as Array<Record<string, unknown>>) {
      lines.push(csvLine([row.name, row.itemType, row.quantitySold, peso(Number(row.grossRevenueMinor)), row.transactionCount]));
    }
  }
  lines.push("", csvLine(["Calculation notes"]));
  for (const n of r.notes as string[]) lines.push(csvLine([n]));
  return lines.join("\r\n");
}

businessRoutes.get("/reports/export", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const params = reportParams(c, ctx);
  if (!params.ok) return validationError(c, params.error);
  const report = await getBusinessReport(ctx.db, ctx.workspaceId, params.data);
  const csv = buildReportCsv(report);
  const filename = `solvia-${params.data.type.replace(/_/g, "-")}-${params.data.range.from}-to-${params.data.range.to}.csv`;
  return new Response("\uFEFF" + csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

// ============================================================================
// Activity log
// ============================================================================

businessRoutes.get("/activity", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const limit = clampInt(c.req.query("limit"), 30, 1, 100);
  const rows = await ctx.db
    .select()
    .from(sql`business_audit_logs`)
    .where(sql`workspace_id = ${ctx.workspaceId}`)
    .orderBy(sql`created_at DESC`)
    .limit(limit);
  const activity = (rows as unknown as Array<Record<string, unknown>>).map((a) => {
    let metadata: Record<string, unknown> = {};
    try {
      metadata = JSON.parse(String(a.metadata_json ?? "{}")) as Record<string, unknown>;
    } catch {
      metadata = {};
    }
    return {
      id: a.id,
      action: a.action,
      entityType: a.entity_type,
      entityId: a.entity_id,
      actorId: a.actor_id,
      metadata,
      createdAt: a.created_at,
    };
  });
  return c.json({ activity });
});

// ============================================================================
// Settings
// ============================================================================

businessRoutes.get("/settings", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const members = await ctx.db
    .select({
      userId: workspaceMembers.userId,
      role: workspaceMembers.role,
      name: profiles.fullName,
      email: profiles.email,
      joinedAt: workspaceMembers.createdAt,
    })
    .from(workspaceMembers)
    .innerJoin(profiles, eq(workspaceMembers.userId, profiles.id))
    .where(eq(workspaceMembers.workspaceId, ctx.workspaceId))
    .orderBy(asc(workspaceMembers.createdAt));
  const [counts] = await ctx.db
    .select({
      customers: sql<number>`(select count(*) from business_customers where workspace_id = ${ctx.workspaceId})`,
      products: sql<number>`(select count(*) from business_products where workspace_id = ${ctx.workspaceId})`,
      services: sql<number>`(select count(*) from business_services where workspace_id = ${ctx.workspaceId})`,
      transactions: sql<number>`(select count(*) from business_transactions where workspace_id = ${ctx.workspaceId})`,
      income: sql<number>`(select count(*) from business_income where workspace_id = ${ctx.workspaceId})`,
      expenses: sql<number>`(select count(*) from business_expenses where workspace_id = ${ctx.workspaceId})`,
      documents: sql<number>`(select count(*) from documents where workspace_id = ${ctx.workspaceId} and deleted_at is null)`,
    })
    .from(businessCustomers)
    .limit(1);
  return c.json({
    workspace: {
      id: ctx.workspaceId,
      name: ctx.workspaceName,
      type: ctx.workspaceType,
      businessType: ctx.businessType,
      businessCategory: ctx.businessCategory,
      currency: ctx.currency,
      timezone: timezoneFor(c, ctx),
    },
    me: { userId: ctx.actorUserId, name: ctx.actorName, role: ctx.role, isOwner: ctx.isOwner },
    members: members.map((m) => ({ ...m, name: m.name || m.email })),
    roleCapabilities: {
      member: ["view records & reports", "record sales, income, expenses", "manage customers & catalogue", "ask AI assistant", "create drafts/proposals"],
      admin: ["everything members can do", "archive/restore & delete manual income", "record refunds", "edit any transaction", "approve AI & document proposals"],
      owner: ["everything admins can do", "rename workspace & edit business profile"],
    },
    counts: {
      customers: Number(counts?.customers ?? 0),
      products: Number(counts?.products ?? 0),
      services: Number(counts?.services ?? 0),
      transactions: Number(counts?.transactions ?? 0),
      income: Number(counts?.income ?? 0),
      expenses: Number(counts?.expenses ?? 0),
      documents: Number(counts?.documents ?? 0),
    },
    language: ctx.language,
  });
});

// Business profile editing is owner-only (workspace-level change).
businessRoutes.patch("/settings", async (c) => {
  const ctx = await resolveBusinessContext(c);
  requireMinRole(ctx, "owner", "edit business settings");
  const body = await c.req.json().catch(() => null);
  const parsed = settingsUpdateSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const nowIso = new Date().toISOString();
  await ctx.db
    .update(workspaces)
    .set({
      name: parsed.data.name ?? ctx.workspaceName,
      businessCategory:
        parsed.data.businessCategory !== undefined
          ? parsed.data.businessCategory
          : ctx.businessCategory,
      updatedAt: nowIso,
    })
    .where(and(eq(workspaces.id, ctx.workspaceId), eq(workspaces.type, "business")));
  await writeBusinessAudit(ctx.db, {
    workspaceId: ctx.workspaceId,
    actorId: ctx.actorUserId,
    action: "settings.updated",
    entityType: "workspace",
    entityId: ctx.workspaceId,
    metadata: { name: parsed.data.name ?? ctx.workspaceName, businessCategory: parsed.data.businessCategory ?? ctx.businessCategory },
  });
  return c.json({ ok: true, workspace: { id: ctx.workspaceId, name: parsed.data.name ?? ctx.workspaceName, businessCategory: parsed.data.businessCategory ?? ctx.businessCategory } });
});

// ============================================================================
// Phase 3 Document Intelligence bridge (documents → reviewed expense proposal)
// ============================================================================

businessRoutes.get("/documents", async (c) => {
  const ctx = await resolveBusinessContext(c);
  return c.json({ documents: await listBusinessDocuments(ctx.db, ctx.workspaceId) });
});

businessRoutes.get("/documents/:id/suggestion", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const suggestion = await getBusinessDocumentSuggestion(ctx.db, ctx.workspaceId, idParam(c));
  if (!suggestion) return c.json({ error: "Document not found in this business workspace.", code: "NOT_FOUND" }, 404);
  return c.json({ suggestion });
});

businessRoutes.post("/documents/:id/proposals", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const raw = await c.req.text();
  let body: unknown = {};
  if (raw.trim()) {
    try {
      body = JSON.parse(raw);
    } catch {
      body = null;
    }
  }
  const parsed = documentProposalOverridesSchema.safeParse(body ?? {});
  if (!parsed.success) return validationError(c, parsed.error);
  const result = await createBusinessDocumentProposal(ctx, idParam(c), parsed.data);
  if (!result.ok) return c.json({ error: result.error, code: "DOCUMENT_PROPOSAL_FAILED" }, result.status);
  return c.json({ proposal: result.proposal, skipped: result.skipped }, 201);
});

// ============================================================================
// AI Business Assistant (read-only answers) and action proposals
// ============================================================================

businessRoutes.post("/assistant/ask", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const limit = await checkKvRateLimit(c.env, `biz_ai:${ctx.actorUserId}`, 30, 60);
  if (!limit.allowed) {
    return c.json({ error: "Too many assistant requests. Please wait a moment before trying again.", code: "RATE_LIMITED" }, 429);
  }
  const body = await c.req.json().catch(() => null);
  const parsed = assistantAskSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const tz = timezoneFor(c, ctx);
  const answer = await askBusinessAssistant(ctx, {
    question: parsed.data.question,
    language: parsed.data.language,
    preset: parsed.data.preset,
    from: parsed.data.from,
    to: parsed.data.to,
    timezone: parsed.data.timezone || tz,
  });
  return c.json({ answer });
});

businessRoutes.get("/actions", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const status = c.req.query("status");
  const allowed = ["pending", "approved", "cancelled", "failed", "all"] as const;
  const filter = (allowed as readonly string[]).includes(status ?? "") ? (status as (typeof allowed)[number]) : "all";
  const proposals = await listBusinessProposals(ctx.db, ctx.workspaceId, filter);
  return c.json({ proposals });
});

businessRoutes.post("/actions/propose", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const body = await c.req.json().catch(() => null);
  const parsed = actionProposeSchema.safeParse(body);
  if (!parsed.success) return validationError(c, parsed.error);
  const tz = timezoneFor(c, ctx);
  const outcome = parseBusinessAction(parsed.data.message, parsed.data.language, parsed.data.timezone || tz);
  if (outcome.kind === "clarify" || !outcome.toolName || !outcome.payload) {
    return c.json({ proposal: null, clarification: outcome.clarification ?? "Please add more detail.", language: outcome.language });
  }
  const row = await createBusinessProposal(ctx.db, ctx, {
    toolName: outcome.toolName,
    payload: outcome.payload,
    summary: outcome.summary ?? "Draft action",
    language: outcome.language,
    source: "natural_language",
  });
  return c.json({ proposal: serializeProposal(row), clarification: null, language: outcome.language }, 201);
});

businessRoutes.get("/actions/:id", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const row = await getBusinessProposal(ctx.db, ctx.workspaceId, idParam(c));
  if (!row) return c.json({ error: "Proposal not found in this business workspace.", code: "NOT_FOUND" }, 404);
  return c.json({ proposal: serializeProposal(row) });
});

businessRoutes.post("/actions/:id/approve", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const result = await approveBusinessProposal(ctx, idParam(c));
  if (!result.ok) {
    return c.json({ error: result.error, code: result.code, details: result.details }, result.status);
  }
  return c.json({ proposal: result.proposal, resource: result.resource });
});

businessRoutes.post("/actions/:id/cancel", async (c) => {
  const ctx = await resolveBusinessContext(c);
  const result = await cancelBusinessProposal(ctx, idParam(c));
  if (!result.ok) {
    return c.json({ error: result.error }, result.status);
  }
  return c.json({ proposal: result.proposal });
});

// ============================================================================
// Meta (for the UI: enums + labels)
// ============================================================================

businessRoutes.get("/meta", async (c) => {
  const ctx = await resolveBusinessContext(c);
  return c.json({
    workspace: { id: ctx.workspaceId, name: ctx.workspaceName, role: ctx.role, isOwner: ctx.isOwner, currency: ctx.currency, timezone: timezoneFor(c, ctx) },
    paymentMethods: BUSINESS_PAYMENT_METHODS,
    paymentStatuses: BUSINESS_PAYMENT_STATUSES,
  });
});

export default businessRoutes;
