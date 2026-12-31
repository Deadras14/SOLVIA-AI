// AI / document action proposals for the Business Desk.
// Nothing is written to business records by AI or document extraction directly:
// every draft is stored as a PENDING proposal and only created after an explicit
// approval from an authorised workspace admin/owner (or the creator, for pure
// draft tools, subject to role checks below).

import { and, desc, eq, isNull } from "drizzle-orm";
import {
  businessActionProposals,
  businessCustomers,
  businessExpenses,
  businessProducts,
  documentExtractions,
  documents,
} from "../../../worker/db/schema";
import type { BusinessDb, BusinessRequestContext } from "./context";
import { requireMinRole } from "./context";
import { serializeProposal } from "./serialize";
import {
  customerCreateSchema,
  expenseCreateSchema,
  productCreateSchema,
  transactionCreateSchema,
  type ExpenseCreateInput,
  type TransactionCreateInput,
} from "./validation";
import { BusinessRuleError, createBusinessTransaction, loadTransactionWithRelations } from "./transactions";
import { writeBusinessAudit } from "./queries";
import {
  BUSINESS_EXPENSE_CATEGORIES,
  BUSINESS_EXPENSE_CATEGORY_IDS,
  BUSINESS_PAYMENT_METHODS,
  BUSINESS_ACTION_TOOLS,
  type BusinessActionTool,
  type BusinessExpenseCategory,
} from "@/lib/business/constants";
import type { LanguageCode } from "@/types/domain";
import { dateStringInTz, normalizeTimeZone } from "@/lib/personal/timezone";
import { formatMinor, parseAmountToMinor } from "@/lib/personal/money";

type ProposalRow = typeof businessActionProposals.$inferSelect;

export interface CreateBusinessProposalInput {
  toolName: BusinessActionTool;
  payload: Record<string, unknown>;
  summary: string;
  language: LanguageCode;
  source: "natural_language" | "document" | "assistant";
  sourceDocumentId?: string | null;
}

export async function createBusinessProposal(
  db: BusinessDb,
  ctx: Pick<BusinessRequestContext, "workspaceId" | "actorUserId">,
  input: CreateBusinessProposalInput
): Promise<ProposalRow> {
  const nowIso = new Date().toISOString();
  const row: ProposalRow = {
    id: crypto.randomUUID(),
    workspaceId: ctx.workspaceId,
    toolName: input.toolName,
    payloadJson: JSON.stringify(input.payload),
    summary: input.summary,
    language: input.language,
    source: input.source,
    sourceDocumentId: input.sourceDocumentId ?? null,
    status: "pending",
    resultResourceType: null,
    resultResourceId: null,
    errorMessage: null,
    resolvedAt: null,
    createdBy: ctx.actorUserId,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await db.insert(businessActionProposals).values(row);
  return row;
}

export async function listBusinessProposals(
  db: BusinessDb,
  workspaceId: string,
  status: "pending" | "approved" | "cancelled" | "failed" | "all",
  limit = 50
) {
  const conds = [eq(businessActionProposals.workspaceId, workspaceId)];
  if (status !== "all") conds.push(eq(businessActionProposals.status, status));
  const rows = await db
    .select()
    .from(businessActionProposals)
    .where(and(...conds))
    .orderBy(desc(businessActionProposals.createdAt))
    .limit(limit);
  return rows.map(serializeProposal);
}

export async function getBusinessProposal(
  db: BusinessDb,
  workspaceId: string,
  proposalId: string
): Promise<ProposalRow | null> {
  const [row] = await db
    .select()
    .from(businessActionProposals)
    .where(
      and(
        eq(businessActionProposals.id, proposalId),
        eq(businessActionProposals.workspaceId, workspaceId)
      )
    )
    .limit(1);
  return row ?? null;
}

function parsePayload(row: ProposalRow): Record<string, unknown> {
  try {
    const parsed = JSON.parse(row.payloadJson);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

// ============================================================================
// Approval (whitelisted tools only)
// ============================================================================

export type BusinessApproveResult =
  | {
      ok: true;
      proposal: ReturnType<typeof serializeProposal>;
      resource: { type: string; id: string; record: Record<string, unknown> };
    }
  | { ok: false; status: 400 | 403 | 404 | 409 | 422 | 500; code: string; error: string; details?: unknown };

async function finishProposal(
  db: BusinessDb,
  ctx: BusinessRequestContext,
  proposal: ProposalRow,
  update: {
    status: "approved" | "failed";
    resultResourceType?: string | null;
    resultResourceId?: string | null;
    errorMessage?: string | null;
  }
): Promise<ProposalRow> {
  const nowIso = new Date().toISOString();
  await db
    .update(businessActionProposals)
    .set({
      status: update.status,
      resultResourceType: update.resultResourceType ?? null,
      resultResourceId: update.resultResourceId ?? null,
      errorMessage: update.errorMessage ?? null,
      resolvedAt: nowIso,
      updatedAt: nowIso,
    })
    .where(
      and(
        eq(businessActionProposals.id, proposal.id),
        eq(businessActionProposals.workspaceId, ctx.workspaceId)
      )
    );
  const refreshed = await getBusinessProposal(db, ctx.workspaceId, proposal.id);
  await writeBusinessAudit(db, {
    workspaceId: ctx.workspaceId,
    actorId: ctx.actorUserId,
    action: update.status === "approved" ? "proposal.approved" : "proposal.failed",
    entityType: "proposal",
    entityId: proposal.id,
    metadata: {
      toolName: proposal.toolName,
      source: proposal.source,
      resultResourceType: update.resultResourceType ?? null,
      resultResourceId: update.resultResourceId ?? null,
    },
  });
  return refreshed ?? proposal;
}

export async function approveBusinessProposal(
  ctx: BusinessRequestContext,
  proposalId: string
): Promise<BusinessApproveResult> {
  const { db } = ctx;
  const proposal = await getBusinessProposal(db, ctx.workspaceId, proposalId);
  if (!proposal) {
    return { ok: false, status: 404, code: "NOT_FOUND", error: "Proposal not found in this business workspace." };
  }
  if (!(BUSINESS_ACTION_TOOLS as readonly string[]).includes(proposal.toolName)) {
    return { ok: false, status: 422, code: "UNSUPPORTED_TOOL", error: "This proposal type is not supported." };
  }

  // Approving proposals that create financial records or reports requires admin/owner.
  try {
    requireMinRole(ctx, "admin", "approve business action proposals");
  } catch (error) {
    if (error instanceof Error) {
      return { ok: false, status: 403, code: "FORBIDDEN", error: error.message };
    }
    throw error;
  }

  if (proposal.status !== "pending") {
    return {
      ok: false,
      status: 409,
      code: "PROPOSAL_ALREADY_RESOLVED",
      error: `This proposal was already ${proposal.status}.`,
    };
  }

  const payload = parsePayload(proposal);
  const toolName = proposal.toolName as BusinessActionTool;

  try {
    if (toolName === "create_business_customer") {
      const parsed = customerCreateSchema.safeParse(payload);
      if (!parsed.success) {
        return { ok: false, status: 422, code: "INVALID_PAYLOAD", error: "The draft customer details are incomplete.", details: parsed.error.flatten() };
      }
      const nowIso = new Date().toISOString();
      const id = crypto.randomUUID();
      await db.insert(businessCustomers).values({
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
      });
      await writeBusinessAudit(db, {
        workspaceId: ctx.workspaceId,
        actorId: ctx.actorUserId,
        action: "customer.created",
        entityType: "customer",
        entityId: id,
        metadata: { name: parsed.data.name, via: "proposal" },
      });
      const updated = await finishProposal(db, ctx, proposal, { status: "approved", resultResourceType: "customer", resultResourceId: id });
      return { ok: true, proposal: serializeProposal(updated), resource: { type: "customer", id, record: { id, name: parsed.data.name } } };
    }

    if (toolName === "create_business_product") {
      const parsed = productCreateSchema.safeParse(payload);
      if (!parsed.success) {
        return { ok: false, status: 422, code: "INVALID_PAYLOAD", error: "The draft product details are incomplete.", details: parsed.error.flatten() };
      }
      const sku = parsed.data.sku ?? null;
      if (sku) {
        const [dup] = await db
          .select({ id: businessProducts.id })
          .from(businessProducts)
          .where(and(eq(businessProducts.workspaceId, ctx.workspaceId), eq(businessProducts.sku, sku)))
          .limit(1);
        if (dup) {
          return { ok: false, status: 409, code: "DUPLICATE_SKU", error: `A product with SKU ${sku} already exists.` };
        }
      }
      const nowIso = new Date().toISOString();
      const id = crypto.randomUUID();
      await db.insert(businessProducts).values({
        id,
        workspaceId: ctx.workspaceId,
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        sku,
        category: parsed.data.category,
        sellingPriceMinor: parsed.data.sellingPriceMinor,
        imageKey: null,
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      await writeBusinessAudit(db, {
        workspaceId: ctx.workspaceId,
        actorId: ctx.actorUserId,
        action: "product.created",
        entityType: "product",
        entityId: id,
        metadata: { name: parsed.data.name, via: "proposal" },
      });
      const updated = await finishProposal(db, ctx, proposal, { status: "approved", resultResourceType: "product", resultResourceId: id });
      return { ok: true, proposal: serializeProposal(updated), resource: { type: "product", id, record: { id, name: parsed.data.name } } };
    }

    if (toolName === "create_business_expense") {
      const parsed = expenseCreateSchema.safeParse(payload);
      if (!parsed.success) {
        return { ok: false, status: 422, code: "INVALID_PAYLOAD", error: "The draft expense details are incomplete.", details: parsed.error.flatten() };
      }
      let documentId = parsed.data.documentId ?? null;
      if (documentId) {
        const [doc] = await db
          .select({ id: documents.id })
          .from(documents)
          .where(
            and(
              eq(documents.id, documentId),
              eq(documents.workspaceId, ctx.workspaceId),
              isNull(documents.deletedAt)
            )
          )
          .limit(1);
        if (!doc) {
          return { ok: false, status: 422, code: "INVALID_DOCUMENT", error: "The linked document does not belong to this business workspace." };
        }
      } else {
        documentId = null;
      }
      const row = await insertExpense(ctx, { ...parsed.data, documentId });
      const updated = await finishProposal(db, ctx, proposal, { status: "approved", resultResourceType: "expense", resultResourceId: row.id });
      return { ok: true, proposal: serializeProposal(updated), resource: { type: "expense", id: row.id, record: row } };
    }

    if (toolName === "create_business_transaction") {
      const parsed = transactionCreateSchema.safeParse(payload);
      if (!parsed.success) {
        return { ok: false, status: 422, code: "INVALID_PAYLOAD", error: "The draft transaction details are incomplete.", details: parsed.error.flatten() };
      }
      const result = await createBusinessTransaction(ctx, parsed.data as TransactionCreateInput, {
        idempotencyKey: `proposal:${proposal.id}`,
      });
      const updated = await finishProposal(db, ctx, proposal, { status: "approved", resultResourceType: "transaction", resultResourceId: result.transactionId });
      const loaded = await loadTransactionWithRelations(db, ctx.workspaceId, result.transactionId);
      return {
        ok: true,
        proposal: serializeProposal(updated),
        resource: {
          type: "transaction",
          id: result.transactionId,
          record: {
            id: result.transactionId,
            transactionReference: loaded?.transaction.transactionReference ?? null,
            totalMinor: loaded?.transaction.totalMinor ?? 0,
          },
        },
      };
    }

    // generate_business_report — no financial record is created; the report
    // itself is rendered by the Reports page using the approved parameters.
    const payloadAny = payload as Record<string, unknown>;
    const reportType = typeof payloadAny.reportType === "string" ? payloadAny.reportType : "profit_loss";
    const updated = await finishProposal(db, ctx, proposal, { status: "approved", resultResourceType: "report", resultResourceId: null });
    return {
      ok: true,
      proposal: serializeProposal(updated),
      resource: {
        type: "report",
        id: "",
        record: {
          reportType,
          preset: typeof payloadAny.preset === "string" ? payloadAny.preset : "this_month",
          from: typeof payloadAny.from === "string" ? payloadAny.from : null,
          to: typeof payloadAny.to === "string" ? payloadAny.to : null,
        },
      },
    };
  } catch (error) {
    if (error instanceof BusinessRuleError) {
      // Business rule rejections keep the proposal pending so the user can
      // review and cancel it, unless it cannot ever succeed.
      return { ok: false, status: error.status, code: error.code, error: error.message };
    }
    console.error("[solvia] proposal approval failed:", error);
    const failed = await finishProposal(db, ctx, proposal, {
      status: "failed",
      errorMessage: "Unexpected error while applying the proposal.",
    });
    return { ok: false, status: 500, code: "PROPOSAL_FAILED", error: "Could not apply this proposal. It was marked failed; please create the record manually." , details: { proposal: serializeProposal(failed) } };
  }
}

export async function cancelBusinessProposal(
  ctx: BusinessRequestContext,
  proposalId: string
): Promise<{ ok: true; proposal: ReturnType<typeof serializeProposal> } | { ok: false; status: 404 | 409; error: string }> {
  const { db } = ctx;
  const proposal = await getBusinessProposal(db, ctx.workspaceId, proposalId);
  if (!proposal) return { ok: false, status: 404, error: "Proposal not found in this business workspace." };
  if (proposal.status !== "pending") {
    return { ok: false, status: 409, error: `This proposal was already ${proposal.status}.` };
  }
  if (proposal.createdBy !== ctx.actorUserId) {
    try {
      requireMinRole(ctx, "admin", "cancel other users' proposals");
    } catch (error) {
      return { ok: false, status: 409, error: error instanceof Error ? error.message : "Not allowed." };
    }
  }
  const nowIso = new Date().toISOString();
  await db
    .update(businessActionProposals)
    .set({ status: "cancelled", resolvedAt: nowIso, updatedAt: nowIso })
    .where(
      and(
        eq(businessActionProposals.id, proposal.id),
        eq(businessActionProposals.workspaceId, ctx.workspaceId),
        eq(businessActionProposals.status, "pending")
      )
    );
  await writeBusinessAudit(db, {
    workspaceId: ctx.workspaceId,
    actorId: ctx.actorUserId,
    action: "proposal.cancelled",
    entityType: "proposal",
    entityId: proposal.id,
    metadata: { toolName: proposal.toolName },
  });
  const updated = await getBusinessProposal(db, ctx.workspaceId, proposal.id);
  return { ok: true, proposal: serializeProposal(updated ?? proposal) };
}

/** Shared expense insert used by routes and proposal approvals. */
export async function insertExpense(
  ctx: BusinessRequestContext,
  input: ExpenseCreateInput
): Promise<{ id: string; [key: string]: unknown }> {
  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  await ctx.db.insert(businessExpenses).values({
    id,
    workspaceId: ctx.workspaceId,
    title: input.title,
    category: input.category,
    amountMinor: input.amountMinor,
    expenseDate: input.expenseDate,
    paymentMethod: input.paymentMethod,
    vendorName: input.vendorName ?? null,
    documentId: input.documentId ?? null,
    notes: input.notes ?? null,
    createdBy: ctx.actorUserId,
    createdAt: nowIso,
    updatedAt: nowIso,
    archivedAt: null,
  });
  await writeBusinessAudit(ctx.db, {
    workspaceId: ctx.workspaceId,
    actorId: ctx.actorUserId,
    action: "expense.created",
    entityType: "expense",
    entityId: id,
    metadata: { title: input.title, amountMinor: input.amountMinor, category: input.category, documentId: input.documentId ?? null },
  });
  return {
    id,
    workspaceId: ctx.workspaceId,
    title: input.title,
    category: input.category,
    amountMinor: input.amountMinor,
    expenseDate: input.expenseDate,
    paymentMethod: input.paymentMethod,
    vendorName: input.vendorName ?? null,
    documentId: input.documentId ?? null,
    notes: input.notes ?? null,
  };
}

// ============================================================================
// Deterministic natural-language → draft proposal parser (EN / FIL / Taglish)
// ============================================================================

export interface ParsedBusinessAction {
  kind: "proposal" | "clarify";
  summary?: string;
  toolName?: BusinessActionTool;
  payload?: Record<string, unknown>;
  language: LanguageCode;
  clarification?: string;
  usedDate?: string;
}

function detectBizLanguage(text: string, fallback: LanguageCode): LanguageCode {
  const lower = text.toLowerCase();
  const filWords = /\b(gastos|gasto|bayarin|kumita|benta|magdagdag|idagdag|ilagay|gumawa|kliyente|produkto|ulat|para sa|ngayon|nitong|nakaraang|buwan|linggo)\b/;
  const enWords = /\b(add|record|create|log|expense|income|sale|report|customer|product|this|last|month|week|today)\b/;
  const fil = filWords.test(lower);
  const en = enWords.test(lower);
  if (fil && en) return "taglish";
  if (fil) return "fil";
  return fallback === "fil" ? "fil" : en ? "en" : fallback;
}

function parseMoneyToken(raw: string): number | null {
  return parseAmountToMinor(raw.replace(/₱|php|pesos?/gi, "").trim());
}

function extractAmount(text: string): { amountMinor: number | null; rest: string } {
  const patterns = [
    /(?:₱|php\s*)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
    /\b([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:pesos?|php|₱)\b/i,
    /\b(?:amount|halaga|worth|for|na|ng)\s*(?:₱|php\s*)?([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const amountMinor = parseMoneyToken(m[1]);
      if (amountMinor !== null && amountMinor > 0) {
        return { amountMinor, rest: text.replace(m[0], " ").replace(/\s+/g, " ").trim() };
      }
    }
  }
  return { amountMinor: null, rest: text };
}

function guessBusinessExpenseCategory(text: string): BusinessExpenseCategory {
  const lower = text.toLowerCase();
  const rules: Array<[BusinessExpenseCategory, RegExp]> = [
    ["rent", /\b(rent|upa|affiliate|pwesto|space|lease)\b/],
    ["utilities", /\b(meralco|electric|kuryente|water|tubig|maynilad|bill|utilities?)\b/],
    ["internet", /\b(internet|wifi|fiber|pldt|globe|converge|smart)\b/],
    ["supplies", /\b(supplies|supply|gamit|papel|packaging|ingredients|beans|coffee|milk|cups?)\b/],
    ["equipment", /\b(equipment|machine|laptop|printer|furniture|tools?)\b/],
    ["transportation", /\b(transport|delivery|gas|fuel|grab|angkas|pamasahe|fare)\b/],
    ["marketing", /\b(marketing|ads?|advertis|promo|facebook|tiktok|boost)\b/],
    ["staff_costs", /\b(staff|sweldo|salary|wage|payroll|helper|barista)\b/],
    ["maintenance", /\b(maintenance|repair|ayos|fix|service fee)\b/],
  ];
  for (const [cat, re] of rules) if (re.test(lower)) return cat;
  return "other";
}

function guessPaymentMethod(text: string): "cash" | "bank_transfer" | "ewallet" | "card" | "other" {
  const lower = text.toLowerCase();
  if (/\b(gcash|maya|ewallet|e-wallet|paymaya|grabpay|shopeepay)\b/.test(lower)) return "ewallet";
  if (/\b(bank|transfer|bdo|bpi|unionbank|instapay|pesonet|gcash bank)\b/.test(lower)) return "bank_transfer";
  if (/\b(card|credit|debit|visa|mastercard)\b/.test(lower)) return "card";
  if (/\b(cash|pera|kontante)\b/.test(lower)) return "cash";
  return "cash";
}

function guessPreset(text: string): "today" | "this_week" | "this_month" | "last_month" | "this_year" {
  const lower = text.toLowerCase();
  if (/\b(last month|nakaraang buwan|noong nakaraang buwan)\b/.test(lower)) return "last_month";
  if (/\b(this week|ngayong linggo|sa linggong ito)\b/.test(lower)) return "this_week";
  if (/\b(this year|ngayong taon|sa taong ito)\b/.test(lower)) return "this_year";
  if (/\b(today|ngayon|ngayong araw)\b/.test(lower)) return "today";
  return "this_month";
}

function cleanName(raw: string): string {
  return raw
    .replace(/\b(please|po|lang|po please)\b/gi, " ")
    .replace(/[.!?]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Deterministically turns a natural-language business action into a draft
 * proposal payload. Missing amounts or names produce a clarification instead
 * of an invented value.
 */
export function parseBusinessAction(
  message: string,
  language: LanguageCode | "auto",
  timezone: string,
  now: Date = new Date()
): ParsedBusinessAction {
  const tz = normalizeTimeZone(timezone);
  const today = dateStringInTz(now, tz);
  const lang = language === "auto" ? detectBizLanguage(message, "en") : language;
  const text = message.trim();
  const lower = text.toLowerCase();

  // Report
  if (/\b(report|ulat|summary|sumaryo|reporte)\b/.test(lower) && !/\b(add|record|log|dagdag|idagdag|gastos|expense)\b/.test(lower)) {
    let reportType: "sales" | "income" | "expenses" | "profit_loss" | "transactions" | "customers" | "performance" = "profit_loss";
    if (/\b(sales?|benta|kita sa benta)\b/.test(lower)) reportType = "sales";
    else if (/\b(income|kita|tubo)\b/.test(lower)) reportType = "income";
    else if (/\b(expenses?|gastos)\b/.test(lower)) reportType = "expenses";
    else if (/\b(customers?|kliyente)\b/.test(lower)) reportType = "customers";
    else if (/\b(products?|services?|performance|produkto|serbisyo)\b/.test(lower)) reportType = "performance";
    else if (/\b(transactions?|transaksyon)\b/.test(lower)) reportType = "transactions";
    const preset = guessPreset(text);
    return {
      kind: "proposal",
      toolName: "generate_business_report",
      payload: { reportType, preset },
      summary: `Generate ${reportType.replace("_", " ")} report (${preset.replace("_", " ")})`,
      language: lang,
      usedDate: today,
    };
  }

  // Customer
  if (/\b(customer|kliyente|client)\b/.test(lower) && /\b(add|create|new|record|dagdag|idagdag|gumawa|bagong)\b/.test(lower)) {
    const nameMatch = text.match(/(?:customer|kliyente|client)\s+(?:named\s+|na\s+|si\s+)?(.+)$/i);
    let name = nameMatch ? cleanName(nameMatch[1]) : "";
    const emailMatch = text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/);
    const phoneMatch = text.match(/(?:\+?63|0)\d{9,10}/);
    if (emailMatch) name = cleanName(name.replace(emailMatch[0], ""));
    if (phoneMatch) name = cleanName(name.replace(phoneMatch[0], ""));
    name = cleanName(name.replace(/\b(phone|email|cp|number|numero)\b.*$/i, ""));
    if (!name || name.length < 2) {
      return {
        kind: "clarify",
        language: lang,
        clarification: "Who is the customer? Tell me the name, for example: \"Add customer Juan Dela Cruz, phone 09171234567\".",
      };
    }
    const customerName = name.slice(0, 120);
    const payload: Record<string, unknown> = {
      name: customerName,
      customerType: /\b(business|company|corp|inc|enterprise|negosyo)\b/.test(lower) ? "business" : "individual",
    };
    if (emailMatch) payload.email = emailMatch[0];
    if (phoneMatch) payload.phone = phoneMatch[0];
    return {
      kind: "proposal",
      toolName: "create_business_customer",
      payload,
      summary: `Add customer: ${customerName}${phoneMatch ? ` · ${phoneMatch[0]}` : ""}`,
      language: lang,
      usedDate: today,
    };
  }

  // Product
  if (/\b(product|produkto|item)\b/.test(lower) && /\b(add|create|new|dagdag|idagdag|gumawa|bagong)\b/.test(lower)) {
    let rest = text.replace(/^.*?\b(product|produkto|item)\b/i, " ").trim();
    rest = rest.replace(/\b(named|na|si)\b/i, " ").trim();
    let priceMinor: number | null = null;
    const priceMatch = rest.match(/\b(?:price|presyo|at|for|@|₱|php)\s*(?:₱|php\s*)?([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
    if (priceMatch) {
      priceMinor = parseMoneyToken(priceMatch[1]);
      rest = rest.replace(priceMatch[0], " ");
    }
    let sku: string | null = null;
    const skuMatch = rest.match(/\bsku\s*[:#]?\s*([A-Za-z0-9_-]{2,40})\b/i);
    if (skuMatch) {
      sku = skuMatch[1].toUpperCase();
      rest = rest.replace(skuMatch[0], " ");
    }
    const name = cleanName(rest.replace(/[,]+/g, " "));
    if (!name) {
      return {
        kind: "clarify",
        language: lang,
        clarification: "What is the product name and selling price? Example: \"Add product Spanish Latte, price 150\".",
      };
    }
    if (priceMinor === null) {
      return {
        kind: "clarify",
        language: lang,
        clarification: `What is the selling price for "${name}"? Example: "Add product ${name}, price 150".`,
      };
    }
    const payload: Record<string, unknown> = { name: name.slice(0, 120), sellingPriceMinor: priceMinor, category: "General" };
    if (sku) payload.sku = sku;
    return {
      kind: "proposal",
      toolName: "create_business_product",
      payload,
      summary: `Add product: ${name} · ${formatMinor(priceMinor)}${sku ? ` · SKU ${sku}` : ""}`,
      language: lang,
      usedDate: today,
    };
  }

  // Expense
  if (/\b(expense|gastos|gasto|bayarin|bill|spent|bumili)\b/.test(lower)) {
    const { amountMinor, rest } = extractAmount(text);
    let title = rest
      .replace(/^.*?\b(expense|gastos|gasto|bayarin|bill|spent|bumili)\b/i, " ")
      .replace(/\b(add|record|log|create|new|dagdag|idagdag|ilagay|i-record)\b/gi, " ")
      .trim();
    title = cleanName(title).replace(/\b(for|para sa|on|sa)\b\s*$/i, "").trim();
    if (!title) title = "Business expense";
    if (amountMinor === null) {
      return {
        kind: "clarify",
        language: lang,
        clarification: "How much was the expense? Example: \"Add expense 1500 rent\" or \"Gastos 800 kuryente\".",
      };
    }
    const category = guessBusinessExpenseCategory(`${title} ${text}`);
    const payload: Record<string, unknown> = {
      title: title.slice(0, 160),
      category: BUSINESS_EXPENSE_CATEGORY_IDS.includes(category) ? category : "other",
      amountMinor,
      expenseDate: today,
      paymentMethod: guessPaymentMethod(text),
    };
    const catLabel = BUSINESS_EXPENSE_CATEGORIES.find((c) => c.id === category)?.label ?? "Other";
    return {
      kind: "proposal",
      toolName: "create_business_expense",
      payload,
      summary: `Add expense: ${payload.title} · ${formatMinor(amountMinor)} · ${catLabel}`,
      language: lang,
      usedDate: today,
    };
  }

  // Transaction (sale)
  if (/\b(sale|sold|sell|benta|nabenta|kumita|transaction|transaksyon)\b/.test(lower)) {
    const { amountMinor, rest } = extractAmount(text);
    if (amountMinor === null) {
      return {
        kind: "clarify",
        language: lang,
        clarification: "How much was the sale? Example: \"Record sale 450 for 3 Spanish Latte, cash\".",
      };
    }
    let itemName = rest
      .replace(/^.*?\b(sale|sold|sell|benta|nabenta|kumita|transaction|transaksyon)\b/i, " ")
      .replace(/\b(record|add|log|create|new|i-record|ilagay)\b/gi, " ")
      .replace(/\b(for|of|ng|para sa)\b/gi, " ")
      .replace(/\b(cash|gcash|maya|card|bank transfer|ewallet|e-wallet)\b/gi, " ")
      .trim();
    itemName = cleanName(itemName.replace(/^[,:\-–]+/, " ")) || "Sale";
    // Try "3 Spanish Latte" quantity prefix.
    let quantity = 1;
    let name = itemName;
    const qtyMatch = itemName.match(/^(\d{1,5})\s+(?:x\s+)?(.+)$/i);
    if (qtyMatch && Number(qtyMatch[1]) > 0) {
      quantity = Number(qtyMatch[1]);
      name = qtyMatch[2].trim();
    }
    const paymentMethod = guessPaymentMethod(text);
    const payload: Record<string, unknown> = {
      transactionDate: today,
      items: [
        {
          itemType: "custom",
          itemName: (name || "Sale").slice(0, 160),
          quantity,
          unitPriceMinor: amountMinor,
          discountMinor: 0,
        },
      ],
      discountMinor: 0,
      paymentMethod,
      paymentStatus: "paid",
      notes: "Draft created from the AI Business Assistant. Review before approving.",
    };
    return {
      kind: "proposal",
      toolName: "create_business_transaction",
      payload,
      summary: `Record sale: ${quantity} × ${name || "Sale"} · ${formatMinor(amountMinor * quantity)} · ${paymentMethod.replace("_", " ")}`,
      language: lang,
      usedDate: today,
    };
  }

  return {
    kind: "clarify",
    language: lang,
    clarification:
      "I can draft a transaction, expense, customer, product, or report. Try: \"Add expense 1200 rent\", \"Add customer Ana Cruz\", \"Add product Spanish Latte price 150\", \"Record sale 300 for 2 Spanish Latte\", or \"Generate sales report for this month\".",
  };
}

// ============================================================================
// Phase 3 Document Intelligence → business expense proposal
// ============================================================================

export interface BusinessDocumentSuggestion {
  documentId: string;
  fileName: string;
  documentType: string;
  issuer: string | null;
  amountDueMinor: number | null;
  transactionDate: string | null;
  summary: string | null;
  isDemoExtraction: boolean;
  reviewStatus: string | null;
  suggestedCategory: BusinessExpenseCategory;
  suggestedTitle: string;
}

type ExtractionFieldMap = Record<string, unknown>;

function unwrapExtractionValue(value: unknown): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "number") return value;
  if (typeof value === "object" && "value" in (value as Record<string, unknown>)) {
    const inner = (value as Record<string, unknown>).value;
    if (typeof inner === "string" || typeof inner === "number") return inner;
  }
  return null;
}

function pickField(fields: ExtractionFieldMap, keys: string[]): string | number | null {
  for (const key of keys) {
    if (key in fields) {
      const v = unwrapExtractionValue(fields[key]);
      if (v !== null && String(v).trim() !== "") return v;
    }
  }
  return null;
}

function toAmountMinor(value: string | number | null): number | null {
  if (value === null) return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return null;
    return Math.round(value * 100);
  }
  const parsed = parseAmountToMinor(value);
  return parsed !== null && parsed > 0 ? parsed : null;
}

function toDateString(value: string | number | null): string | null {
  if (value === null) return null;
  const m = String(value).match(/(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[0] : null;
}

const BIZ_EXPENSE_CATEGORY_RULES: Array<[BusinessExpenseCategory, RegExp]> = [
  ["utilities", /\b(meralco|electric|kuryente|water|tubig|maynilad|manila water|utility|utilities)\b/i],
  ["internet", /\b(pldt|globe|smart|converge|internet|fiber|wifi|broadband)\b/i],
  ["rent", /\b(rent|lease|association dues|hoa|upa)\b/i],
  ["transportation", /\b(grab|angkas|taxi|fuel|gasoline|petron|shell|caltex|fare|delivery)\b/i],
  ["supplies", /\b(supplies|office|papel|packaging|grocer|ingredients)\b/i],
  ["equipment", /\b(equipment|laptop|printer|machine|hardware)\b/i],
  ["marketing", /\b(marketing|advertising|promo|boost|ads)\b/i],
  ["staff_costs", /\b(payroll|salary|wage|sweldo|staff)\b/i],
  ["maintenance", /\b(repair|maintenance|service fee|clean(ing)? service)\b/i],
];

function guessExpenseCategoryFromDocument(text: string): BusinessExpenseCategory {
  for (const [cat, re] of BIZ_EXPENSE_CATEGORY_RULES) if (re.test(text)) return cat;
  return "other";
}

/** Loads a business workspace document + its latest extraction (never another workspace's). */
async function loadBusinessDocument(db: BusinessDb, workspaceId: string, documentId: string) {
  const [doc] = await db
    .select()
    .from(documents)
    .where(
      and(eq(documents.id, documentId), eq(documents.workspaceId, workspaceId), isNull(documents.deletedAt))
    )
    .limit(1);
  if (!doc) return null;
  const [extraction] = await db
    .select()
    .from(documentExtractions)
    .where(
      and(
        eq(documentExtractions.documentId, doc.id),
        eq(documentExtractions.workspaceId, workspaceId)
      )
    )
    .orderBy(desc(documentExtractions.extractionVersion))
    .limit(1);
  return { doc, extraction: extraction ?? null };
}

export async function getBusinessDocumentSuggestion(
  db: BusinessDb,
  workspaceId: string,
  documentId: string
): Promise<BusinessDocumentSuggestion | null> {
  const loaded = await loadBusinessDocument(db, workspaceId, documentId);
  if (!loaded) return null;
  const { doc, extraction } = loaded;

  let fields: ExtractionFieldMap = {};
  let summary: string | null = doc.extractedSummary ?? null;
  if (extraction) {
    try {
      const parsed = JSON.parse(extraction.extractedDataJson) as { fields?: ExtractionFieldMap };
      if (parsed.fields && typeof parsed.fields === "object") fields = parsed.fields;
    } catch {
      fields = {};
    }
    if (extraction.summary) summary = extraction.summary;
  } else if (doc.extractedFields) {
    try {
      const parsed = JSON.parse(doc.extractedFields) as ExtractionFieldMap;
      if (parsed && typeof parsed === "object") fields = parsed;
    } catch {
      fields = {};
    }
  }

  const issuerRaw = pickField(fields, [
    "issuer", "issuer_name", "merchant", "merchant_name", "vendor", "supplier", "provider", "business_name", "from",
  ]);
  const amountRaw = pickField(fields, [
    "amount_due", "amountDue", "total", "amount", "total_amount", "amountPhp", "grand_total",
  ]);
  const dateRaw = pickField(fields, ["transaction_date", "issue_date", "invoice_date", "date", "receipt_date", "due_date"]);

  const issuer = issuerRaw !== null ? String(issuerRaw).replace(/\s*\(sample\)\s*/i, "").trim() : null;
  const fileName = doc.originalFilename || doc.fileName;
  const label = issuer || fileName.replace(/\.[a-z0-9]+$/i, "");
  const text = `${label} ${fileName} ${summary ?? ""}`;
  const category = guessExpenseCategoryFromDocument(text);
  return {
    documentId: doc.id,
    fileName,
    documentType: doc.documentType,
    issuer,
    amountDueMinor: toAmountMinor(amountRaw),
    transactionDate: toDateString(dateRaw),
    summary,
    isDemoExtraction: Boolean(doc.isDemoExtraction || extraction?.isDemoExtraction),
    reviewStatus: extraction?.reviewStatus ?? null,
    suggestedCategory: category,
    suggestedTitle: `${label} bill`.slice(0, 160),
  };
}

export interface DocumentProposalOverrides {
  title?: string;
  category?: BusinessExpenseCategory;
  amountMinor?: number;
  expenseDate?: string;
  paymentMethod?: (typeof BUSINESS_PAYMENT_METHODS)[number];
  vendorName?: string | null;
  notes?: string | null;
}

export async function createBusinessDocumentProposal(
  ctx: BusinessRequestContext,
  documentId: string,
  overrides: DocumentProposalOverrides = {}
): Promise<
  | { ok: true; proposal: ReturnType<typeof serializeProposal>; skipped: Array<{ type: string; reason: string }> }
  | { ok: false; status: 404 | 422; error: string }
> {
  const suggestion = await getBusinessDocumentSuggestion(ctx.db, ctx.workspaceId, documentId);
  if (!suggestion) return { ok: false, status: 404, error: "Document not found in this business workspace." };
  const amountMinor = overrides.amountMinor ?? suggestion.amountDueMinor;
  if (!amountMinor) {
    return {
      ok: false,
      status: 422,
      error: "No clear amount was found in this document's extracted fields. Enter the amount you reviewed and try again.",
    };
  }
  const today = dateStringInTz(new Date(), ctx.timezone);
  const title = overrides.title ?? suggestion.suggestedTitle;
  const category = overrides.category ?? suggestion.suggestedCategory;
  const expenseDate = overrides.expenseDate ?? suggestion.transactionDate ?? today;
  const paymentMethod = overrides.paymentMethod ?? "other";
  const vendorName = overrides.vendorName !== undefined ? overrides.vendorName : suggestion.issuer;
  const defaultNotes = `Created from document “${suggestion.fileName}”${suggestion.isDemoExtraction ? " (demo extraction — verify figures)" : ""}.`;
  const notes = overrides.notes !== undefined ? overrides.notes : defaultNotes;
  const payload: Record<string, unknown> = {
    title,
    category,
    amountMinor,
    expenseDate,
    paymentMethod,
    vendorName,
    documentId: suggestion.documentId,
    notes,
  };
  const parsed = expenseCreateSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, status: 422, error: "Extracted values could not be validated. Please review the document values." };
  }
  const row = await createBusinessProposal(ctx.db, ctx, {
    toolName: "create_business_expense",
    payload: parsed.data as unknown as Record<string, unknown>,
    summary: `Expense from document: ${title} · ${formatMinor(amountMinor)} · ${category.replace("_", " ")}`,
    language: ctx.language,
    source: "document",
    sourceDocumentId: suggestion.documentId,
  });
  return { ok: true, proposal: serializeProposal(row), skipped: [] };
}

/** Lists business documents (receipts/bills) belonging to this workspace. */
export async function listBusinessDocuments(db: BusinessDb, workspaceId: string) {
  const rows = await db
    .select()
    .from(documents)
    .where(and(eq(documents.workspaceId, workspaceId), isNull(documents.deletedAt)))
    .orderBy(desc(documents.createdAt))
    .limit(100);
  return rows.map((d) => ({
    id: d.id,
    fileName: d.originalFilename || d.fileName,
    mimeType: d.mimeType,
    fileSize: d.fileSize ?? d.sizeBytes,
    category: d.category,
    documentType: d.documentType,
    processingStatus: d.processingStatus,
    language: d.language,
    extractedSummary: d.extractedSummary,
    isDemoExtraction: Boolean(d.isDemoExtraction),
    uploadedAt: d.uploadedAt || d.createdAt,
    updatedAt: d.updatedAt,
  }));
}

export { parsePayload as parseBusinessProposalPayload };
export type { ProposalRow as BusinessProposalRow };

// Keeps TS aware that this export is used by the routes for transaction types.
export type { TransactionCreateInput };
