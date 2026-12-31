// Transaction write logic for Phase 5 (sales, line items, partial payments,
// refunds). All totals are recalculated here on the server from integer minor
// units; client-supplied totals/balances/workspace ids are ignored.

import { and, eq, inArray } from "drizzle-orm";
import {
  businessCustomers,
  businessProducts,
  businessRefunds,
  businessServices,
  businessTransactionItems,
  businessTransactions,
} from "../../../worker/db/schema";
import type { BusinessDb, BusinessRequestContext } from "./context";
import { writeBusinessAudit } from "./queries";
import type {
  RefundCreateInput,
  TransactionCreateInput,
  TransactionItemInput,
} from "./validation";
import { dateStringInTz } from "@/lib/personal/timezone";

export class BusinessRuleError extends Error {
  readonly status: 400 | 403 | 404 | 409 | 422;
  readonly code: string;
  constructor(status: 400 | 403 | 404 | 409 | 422, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface PricedItem {
  itemType: "product" | "service" | "custom";
  itemReferenceId: string | null;
  itemNameSnapshot: string;
  skuSnapshot: string | null;
  quantity: number;
  unitPriceMinor: number;
  discountMinor: number;
  lineTotalMinor: number;
}

export interface PricedTransaction {
  items: PricedItem[];
  subtotalMinor: number;
  discountMinor: number;
  totalMinor: number;
  amountPaidMinor: number;
  balanceMinor: number;
  paymentStatus: "paid" | "partially_paid" | "unpaid";
}

/**
 * Validates and prices line items against the workspace catalogue.
 * - product/service items must belong to the workspace (IDOR-safe lookup);
 * - inactive/archived catalogue items are rejected for new lines unless they
 *   were already present on the transaction being edited (`allowInactiveIds`);
 * - names/SKUs are snapshotted from the server-side catalogue row, never from
 *   the request, so later catalogue renames never rewrite history either.
 */
export async function priceTransactionItems(
  db: BusinessDb,
  workspaceId: string,
  rawItems: TransactionItemInput[],
  options: { allowInactiveIds?: Set<string> } = {}
): Promise<PricedItem[]> {
  const productIds = rawItems
    .filter((i) => i.itemType === "product" && i.itemReferenceId)
    .map((i) => i.itemReferenceId as string);
  const serviceIds = rawItems
    .filter((i) => i.itemType === "service" && i.itemReferenceId)
    .map((i) => i.itemReferenceId as string);

  const productRows =
    productIds.length > 0
      ? await db
          .select()
          .from(businessProducts)
          .where(
            and(
              eq(businessProducts.workspaceId, workspaceId),
              inArray(businessProducts.id, [...new Set(productIds)])
            )
          )
      : [];
  const serviceRows =
    serviceIds.length > 0
      ? await db
          .select()
          .from(businessServices)
          .where(
            and(
              eq(businessServices.workspaceId, workspaceId),
              inArray(businessServices.id, [...new Set(serviceIds)])
            )
          )
      : [];
  const productById = new Map(productRows.map((p) => [p.id, p]));
  const serviceById = new Map(serviceRows.map((s) => [s.id, s]));

  const priced: PricedItem[] = [];
  for (const [index, item] of rawItems.entries()) {
    const line = index + 1;
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      throw new BusinessRuleError(422, "INVALID_QUANTITY", `Line ${line}: quantity must be a whole number of at least 1.`);
    }
    if (!Number.isInteger(item.unitPriceMinor) || item.unitPriceMinor < 0) {
      throw new BusinessRuleError(422, "INVALID_PRICE", `Line ${line}: unit price must be zero or greater.`);
    }
    const lineGross = item.quantity * item.unitPriceMinor;
    if (!Number.isSafeInteger(lineGross) || lineGross > 999_999_999_999) {
      throw new BusinessRuleError(422, "AMOUNT_TOO_LARGE", `Line ${line}: line amount is too large.`);
    }
    if (item.discountMinor < 0 || item.discountMinor > lineGross) {
      throw new BusinessRuleError(422, "INVALID_DISCOUNT", `Line ${line}: discount cannot exceed the line amount.`);
    }

    if (item.itemType === "product") {
      if (!item.itemReferenceId) {
        throw new BusinessRuleError(422, "MISSING_PRODUCT", `Line ${line}: choose a product.`);
      }
      const product = productById.get(item.itemReferenceId);
      if (!product) {
        throw new BusinessRuleError(404, "PRODUCT_NOT_FOUND", `Line ${line}: the selected product was not found in this business workspace.`);
      }
      if (!product.isActive && !options.allowInactiveIds?.has(product.id)) {
        throw new BusinessRuleError(422, "PRODUCT_ARCHIVED", `Line ${line}: "${product.name}" is archived. Reactivate it or remove it from the sale.`);
      }
      priced.push({
        itemType: "product",
        itemReferenceId: product.id,
        itemNameSnapshot: product.name,
        skuSnapshot: product.sku,
        quantity: item.quantity,
        unitPriceMinor: item.unitPriceMinor,
        discountMinor: item.discountMinor,
        lineTotalMinor: lineGross - item.discountMinor,
      });
      continue;
    }

    if (item.itemType === "service") {
      if (!item.itemReferenceId) {
        throw new BusinessRuleError(422, "MISSING_SERVICE", `Line ${line}: choose a service.`);
      }
      const service = serviceById.get(item.itemReferenceId);
      if (!service) {
        throw new BusinessRuleError(404, "SERVICE_NOT_FOUND", `Line ${line}: the selected service was not found in this business workspace.`);
      }
      if (!service.isActive && !options.allowInactiveIds?.has(service.id)) {
        throw new BusinessRuleError(422, "SERVICE_ARCHIVED", `Line ${line}: "${service.name}" is archived. Reactivate it or remove it from the sale.`);
      }
      priced.push({
        itemType: "service",
        itemReferenceId: service.id,
        itemNameSnapshot: service.name,
        skuSnapshot: null,
        quantity: item.quantity,
        unitPriceMinor: item.unitPriceMinor,
        discountMinor: item.discountMinor,
        lineTotalMinor: lineGross - item.discountMinor,
      });
      continue;
    }

    const name = (item.itemName || "").trim();
    if (!name) {
      throw new BusinessRuleError(422, "MISSING_ITEM_NAME", `Line ${line}: describe the item or service sold.`);
    }
    priced.push({
      itemType: "custom",
      itemReferenceId: null,
      itemNameSnapshot: name.slice(0, 160),
      skuSnapshot: null,
      quantity: item.quantity,
      unitPriceMinor: item.unitPriceMinor,
      discountMinor: item.discountMinor,
      lineTotalMinor: lineGross - item.discountMinor,
    });
  }
  return priced;
}

export interface PaymentInput {
  discountMinor: number;
  paymentMethod: string;
  paymentStatus: "paid" | "partially_paid" | "unpaid";
  amountPaidMinor?: number;
}

/** Computes totals + payment fields from priced items and payment intent. */
export function computeTransactionTotals(
  items: PricedItem[],
  payment: PaymentInput
): PricedTransaction {
  const subtotalMinor = items.reduce((s, i) => s + i.lineTotalMinor, 0);
  if (!Number.isSafeInteger(subtotalMinor) || subtotalMinor > 999_999_999_999) {
    throw new BusinessRuleError(422, "AMOUNT_TOO_LARGE", "Transaction total is too large.");
  }
  const discountMinor = payment.discountMinor;
  if (!Number.isInteger(discountMinor) || discountMinor < 0) {
    throw new BusinessRuleError(422, "INVALID_DISCOUNT", "Transaction discount cannot be negative.");
  }
  if (discountMinor > subtotalMinor) {
    throw new BusinessRuleError(422, "INVALID_DISCOUNT", "Transaction discount cannot be greater than the subtotal.");
  }
  const totalMinor = subtotalMinor - discountMinor;

  let amountPaidMinor: number;
  if (payment.paymentStatus === "paid") {
    if (payment.amountPaidMinor !== undefined && payment.amountPaidMinor !== totalMinor) {
      throw new BusinessRuleError(422, "PAYMENT_MISMATCH", "A paid transaction must have amount paid equal to the total.");
    }
    amountPaidMinor = totalMinor;
  } else if (payment.paymentStatus === "unpaid") {
    if (payment.amountPaidMinor !== undefined && payment.amountPaidMinor !== 0) {
      throw new BusinessRuleError(422, "PAYMENT_MISMATCH", "An unpaid transaction must have zero amount paid.");
    }
    if (totalMinor === 0) {
      throw new BusinessRuleError(422, "PAYMENT_STATUS", "A zero-total transaction is already paid. Choose Paid.");
    }
    amountPaidMinor = 0;
  } else {
    const paid = payment.amountPaidMinor;
    if (paid === undefined || !Number.isInteger(paid) || paid <= 0 || paid >= totalMinor) {
      throw new BusinessRuleError(
        422,
        "PARTIAL_PAYMENT_AMOUNT",
        "For a partially paid transaction, amount paid must be greater than 0 and less than the total."
      );
    }
    amountPaidMinor = paid;
  }

  return {
    items,
    subtotalMinor,
    discountMinor,
    totalMinor,
    amountPaidMinor,
    balanceMinor: totalMinor - amountPaidMinor,
    paymentStatus: payment.paymentStatus,
  };
}

async function resolveCustomer(
  db: BusinessDb,
  workspaceId: string,
  customerId: string | null | undefined
): Promise<string | null> {
  if (!customerId) return null;
  const [row] = await db
    .select({ id: businessCustomers.id, name: businessCustomers.name, archivedAt: businessCustomers.archivedAt })
    .from(businessCustomers)
    .where(and(eq(businessCustomers.workspaceId, workspaceId), eq(businessCustomers.id, customerId)))
    .limit(1);
  if (!row) {
    throw new BusinessRuleError(404, "CUSTOMER_NOT_FOUND", "The selected customer was not found in this business workspace.");
  }
  if (row.archivedAt) {
    throw new BusinessRuleError(422, "CUSTOMER_ARCHIVED", `Customer "${row.name}" is archived. Restore the customer or record a walk-in sale.`);
  }
  return row.id;
}

/** Generates a unique, human-readable transaction reference: TXN-YYYYMMDD-XXXXXX. */
async function generateReference(
  db: BusinessDb,
  workspaceId: string,
  transactionDate: string
): Promise<string> {
  const day = transactionDate.replace(/-/g, "");
  for (let attempt = 0; attempt < 6; attempt++) {
    const bytes = new Uint8Array(3);
    crypto.getRandomValues(bytes);
    const suffix = Array.from(bytes)
      .map((b) => b.toString(36).toUpperCase().padStart(2, "0"))
      .join("")
      .slice(0, 5);
    const reference = `TXN-${day}-${suffix}`;
    const [existing] = await db
      .select({ id: businessTransactions.id })
      .from(businessTransactions)
      .where(
        and(
          eq(businessTransactions.workspaceId, workspaceId),
          eq(businessTransactions.transactionReference, reference)
        )
      )
      .limit(1);
    if (!existing) return reference;
  }
  throw new BusinessRuleError(409, "REFERENCE_GENERATION_FAILED", "Could not allocate a unique transaction reference. Please try again.");
}

export interface CreateTransactionOptions {
  idempotencyKey?: string | null;
  now?: Date;
}

export interface CreateTransactionResult {
  transactionId: string;
  duplicate: boolean;
}

export async function createBusinessTransaction(
  ctx: BusinessRequestContext,
  input: TransactionCreateInput,
  options: CreateTransactionOptions = {}
): Promise<CreateTransactionResult> {
  const { db, workspaceId } = ctx;
  const idempotencyKey = options.idempotencyKey?.trim() || null;

  if (idempotencyKey) {
    if (idempotencyKey.length > 120) {
      throw new BusinessRuleError(400, "INVALID_IDEMPOTENCY_KEY", "Idempotency key is too long.");
    }
    const [existing] = await db
      .select({ id: businessTransactions.id })
      .from(businessTransactions)
      .where(
        and(
          eq(businessTransactions.workspaceId, workspaceId),
          eq(businessTransactions.idempotencyKey, idempotencyKey)
        )
      )
      .limit(1);
    if (existing) {
      return { transactionId: existing.id, duplicate: true };
    }
  }

  const customerId = await resolveCustomer(db, workspaceId, input.customerId);
  const pricedItems = await priceTransactionItems(db, workspaceId, input.items);
  const totals = computeTransactionTotals(pricedItems, {
    discountMinor: input.discountMinor,
    paymentMethod: input.paymentMethod,
    paymentStatus: input.paymentStatus,
    amountPaidMinor: input.amountPaidMinor,
  });

  const nowIso = (options.now ?? new Date()).toISOString();
  const id = crypto.randomUUID();
  const reference = await generateReference(db, workspaceId, input.transactionDate);

  try {
    await db.insert(businessTransactions).values({
      id,
      workspaceId,
      customerId,
      transactionReference: reference,
      transactionDate: input.transactionDate,
      subtotalMinor: totals.subtotalMinor,
      discountMinor: totals.discountMinor,
      totalMinor: totals.totalMinor,
      amountPaidMinor: totals.amountPaidMinor,
      balanceMinor: totals.balanceMinor,
      paymentMethod: input.paymentMethod,
      paymentStatus: totals.paymentStatus,
      notes: input.notes ?? null,
      idempotencyKey,
      createdBy: ctx.actorUserId,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    await db.insert(businessTransactionItems).values(
      totals.items.map((item) => ({
        id: crypto.randomUUID(),
        transactionId: id,
        workspaceId,
        itemType: item.itemType,
        itemReferenceId: item.itemReferenceId,
        itemNameSnapshot: item.itemNameSnapshot,
        skuSnapshot: item.skuSnapshot,
        quantity: item.quantity,
        unitPriceMinor: item.unitPriceMinor,
        discountMinor: item.discountMinor,
        lineTotalMinor: item.lineTotalMinor,
      }))
    );
  } catch (error) {
    // Concurrent duplicate submission with the same idempotency key: the unique
    // index rejects the second insert; return the already-recorded transaction.
    if (idempotencyKey) {
      const [existing] = await db
        .select({ id: businessTransactions.id })
        .from(businessTransactions)
        .where(
          and(
            eq(businessTransactions.workspaceId, workspaceId),
            eq(businessTransactions.idempotencyKey, idempotencyKey)
          )
        )
        .limit(1);
      if (existing) return { transactionId: existing.id, duplicate: true };
    }
    throw error;
  }

  await writeBusinessAudit(db, {
    workspaceId,
    actorId: ctx.actorUserId,
    action: "transaction.created",
    entityType: "transaction",
    entityId: id,
    metadata: {
      reference,
      totalMinor: totals.totalMinor,
      amountPaidMinor: totals.amountPaidMinor,
      paymentStatus: totals.paymentStatus,
      itemCount: totals.items.length,
    },
  });

  return { transactionId: id, duplicate: false };
}

export async function loadTransactionWithRelations(db: BusinessDb, workspaceId: string, transactionId: string) {
  const [row] = await db
    .select()
    .from(businessTransactions)
    .where(
      and(
        eq(businessTransactions.workspaceId, workspaceId),
        eq(businessTransactions.id, transactionId)
      )
    )
    .limit(1);
  if (!row) return null;
  const items = await db
    .select()
    .from(businessTransactionItems)
    .where(eq(businessTransactionItems.transactionId, row.id));
  const refunds = await db
    .select()
    .from(businessRefunds)
    .where(eq(businessRefunds.transactionId, row.id));
  let customerName: string | null = null;
  if (row.customerId) {
    const [customer] = await db
      .select({ name: businessCustomers.name })
      .from(businessCustomers)
      .where(
        and(
          eq(businessCustomers.workspaceId, workspaceId),
          eq(businessCustomers.id, row.customerId)
        )
      )
      .limit(1);
    customerName = customer?.name ?? null;
  }
  return { transaction: row, items, refunds, customerName };
}

export async function updateBusinessTransaction(
  ctx: BusinessRequestContext,
  transactionId: string,
  input: {
    customerId?: string | null;
    transactionDate?: string;
    items?: TransactionItemInput[];
    discountMinor?: number;
    paymentMethod?: string;
    paymentStatus?: "paid" | "partially_paid" | "unpaid";
    amountPaidMinor?: number;
    notes?: string | null;
  }
): Promise<void> {
  const { db, workspaceId } = ctx;
  const loaded = await loadTransactionWithRelations(db, workspaceId, transactionId);
  if (!loaded) {
    throw new BusinessRuleError(404, "TRANSACTION_NOT_FOUND", "Transaction not found.");
  }
  const existing = loaded.transaction;
  const refundedTotal = loaded.refunds.reduce((s, r) => s + r.amountMinor, 0);

  // Members may only edit transactions they recorded themselves and that have
  // no refunds. Admins/owners may edit any transaction.
  if (ctx.role === "member") {
    if (existing.createdBy !== ctx.actorUserId) {
      throw new BusinessRuleError(403, "FORBIDDEN", "Members can only edit transactions they recorded.");
    }
    if (refundedTotal > 0) {
      throw new BusinessRuleError(403, "FORBIDDEN", "Transactions with refunds can only be edited by an admin or owner.");
    }
  }

  let nextItems: PricedItem[];
  if (input.items) {
    const allowInactiveIds = new Set(
      loaded.items
        .map((i) => i.itemReferenceId)
        .filter((v): v is string => Boolean(v))
    );
    nextItems = await priceTransactionItems(db, workspaceId, input.items, { allowInactiveIds });
  } else {
    nextItems = loaded.items.map((i) => ({
      itemType: i.itemType as PricedItem["itemType"],
      itemReferenceId: i.itemReferenceId,
      itemNameSnapshot: i.itemNameSnapshot,
      skuSnapshot: i.skuSnapshot,
      quantity: i.quantity,
      unitPriceMinor: i.unitPriceMinor,
      discountMinor: i.discountMinor,
      lineTotalMinor: i.lineTotalMinor,
    }));
  }

  const paymentStatus = (input.paymentStatus ?? existing.paymentStatus) as
    | "paid"
    | "partially_paid"
    | "unpaid"
    | "refunded";
  if (paymentStatus === "refunded") {
    throw new BusinessRuleError(422, "INVALID_STATUS", "Refunded status is set by recording a refund, not by editing.");
  }

  let amountPaidInput = input.amountPaidMinor;
  const statusChanged = input.paymentStatus !== undefined && input.paymentStatus !== existing.paymentStatus;
  if (amountPaidInput === undefined && statusChanged) {
    if (paymentStatus === "unpaid") amountPaidInput = 0;
    else if (paymentStatus === "paid") amountPaidInput = undefined; // filled with total by compute
  }
  if (amountPaidInput === undefined && !input.paymentStatus && input.items === undefined && input.discountMinor === undefined) {
    // Keep the recorded amount paid when only metadata (notes/date/customer) changes.
    amountPaidInput = existing.amountPaidMinor;
  }

  const totals = computeTransactionTotals(nextItems, {
    discountMinor: input.discountMinor ?? existing.discountMinor,
    paymentMethod: input.paymentMethod ?? existing.paymentMethod,
    paymentStatus,
    amountPaidMinor: statusChanged ? amountPaidInput : input.amountPaidMinor,
  });

  // Never let an edit make the transaction inconsistent with money already paid/refunded.
  if (totals.totalMinor < existing.amountPaidMinor) {
    throw new BusinessRuleError(
      422,
      "TOTAL_BELOW_PAID",
      "The new total cannot be lower than the amount already recorded as paid. Record a refund instead."
    );
  }
  if (refundedTotal > 0 && totals.totalMinor < existing.amountPaidMinor) {
    throw new BusinessRuleError(422, "REFUND_CONFLICT", "The new total conflicts with refunds already recorded.");
  }

  const customerId =
    input.customerId !== undefined
      ? await resolveCustomer(db, workspaceId, input.customerId)
      : existing.customerId;

  const nowIso = new Date().toISOString();

  await db
    .update(businessTransactions)
    .set({
      customerId,
      transactionDate: input.transactionDate ?? existing.transactionDate,
      subtotalMinor: totals.subtotalMinor,
      discountMinor: totals.discountMinor,
      totalMinor: totals.totalMinor,
      amountPaidMinor: totals.amountPaidMinor,
      balanceMinor: totals.balanceMinor,
      paymentMethod: input.paymentMethod ?? existing.paymentMethod,
      paymentStatus:
        existing.paymentStatus === "refunded" && refundedTotal > 0
          ? "refunded"
          : totals.paymentStatus,
      notes: input.notes !== undefined ? input.notes : existing.notes,
      updatedAt: nowIso,
    })
    .where(and(eq(businessTransactions.workspaceId, workspaceId), eq(businessTransactions.id, transactionId)));

  if (input.items) {
    await db
      .delete(businessTransactionItems)
      .where(eq(businessTransactionItems.transactionId, transactionId));
    await db.insert(businessTransactionItems).values(
      totals.items.map((item) => ({
        id: crypto.randomUUID(),
        transactionId,
        workspaceId,
        itemType: item.itemType,
        itemReferenceId: item.itemReferenceId,
        itemNameSnapshot: item.itemNameSnapshot,
        skuSnapshot: item.skuSnapshot,
        quantity: item.quantity,
        unitPriceMinor: item.unitPriceMinor,
        discountMinor: item.discountMinor,
        lineTotalMinor: item.lineTotalMinor,
      }))
    );
  }

  await writeBusinessAudit(db, {
    workspaceId,
    actorId: ctx.actorUserId,
    action: "transaction.updated",
    entityType: "transaction",
    entityId: transactionId,
    metadata: {
      reference: existing.transactionReference,
      previousTotalMinor: existing.totalMinor,
      totalMinor: totals.totalMinor,
      previousAmountPaidMinor: existing.amountPaidMinor,
      amountPaidMinor: totals.amountPaidMinor,
    },
  });
}

export async function recordBusinessRefund(
  ctx: BusinessRequestContext,
  transactionId: string,
  input: RefundCreateInput
): Promise<{ refundId: string; refundedTotalMinor: number; fullyRefunded: boolean }> {
  const { db, workspaceId } = ctx;
  const loaded = await loadTransactionWithRelations(db, workspaceId, transactionId);
  if (!loaded) {
    throw new BusinessRuleError(404, "TRANSACTION_NOT_FOUND", "Transaction not found.");
  }
  const tx = loaded.transaction;
  const alreadyRefunded = loaded.refunds.reduce((s, r) => s + r.amountMinor, 0);
  const refundable = tx.amountPaidMinor - alreadyRefunded;
  if (refundable <= 0) {
    throw new BusinessRuleError(422, "NOTHING_TO_REFUND", "This transaction has no refundable paid amount remaining.");
  }
  if (input.amountMinor > refundable) {
    throw new BusinessRuleError(
      422,
      "REFUND_TOO_LARGE",
      `Refund cannot exceed the remaining paid amount.`
    );
  }

  const refundId = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  await db.insert(businessRefunds).values({
    id: refundId,
    workspaceId,
    transactionId,
    amountMinor: input.amountMinor,
    reason: input.reason ?? null,
    refundDate: input.refundDate,
    createdBy: ctx.actorUserId,
    createdAt: nowIso,
  });

  const refundedTotalMinor = alreadyRefunded + input.amountMinor;
  const fullyRefunded = refundedTotalMinor === tx.amountPaidMinor && tx.amountPaidMinor > 0;

  await db
    .update(businessTransactions)
    .set({
      paymentStatus: fullyRefunded ? "refunded" : tx.paymentStatus === "refunded" ? "refunded" : tx.paymentStatus,
      updatedAt: nowIso,
    })
    .where(and(eq(businessTransactions.workspaceId, workspaceId), eq(businessTransactions.id, transactionId)));

  await writeBusinessAudit(db, {
    workspaceId,
    actorId: ctx.actorUserId,
    action: "transaction.refunded",
    entityType: "transaction",
    entityId: transactionId,
    metadata: {
      refundId,
      reference: tx.transactionReference,
      amountMinor: input.amountMinor,
      refundedTotalMinor,
      fullyRefunded,
    },
  });

  return { refundId, refundedTotalMinor, fullyRefunded };
}

export function todayInBusinessTz(ctx: { timezone: string }): string {
  return dateStringInTz(new Date(), ctx.timezone);
}
