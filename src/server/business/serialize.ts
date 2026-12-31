// Row → API serializers for the Phase 5 Business Management API.
// Amounts are emitted as integer minor units (`*Minor` fields) only.

import type {
  businessActionProposals,
  businessCustomers,
  businessExpenses,
  businessIncome,
  businessProducts,
  businessRefunds,
  businessServices,
  businessTransactionItems,
  businessTransactions,
} from "../../../worker/db/schema";

type Row<T extends { $inferSelect: unknown }> = T["$inferSelect"];

export function serializeCustomer(row: Row<typeof businessCustomers>) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    name: row.name,
    phone: row.phone,
    email: row.email,
    address: row.address,
    customerType: row.customerType,
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    archivedAt: row.archivedAt,
  };
}

export function serializeProduct(row: Row<typeof businessProducts>) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    name: row.name,
    description: row.description,
    sku: row.sku,
    category: row.category,
    sellingPriceMinor: row.sellingPriceMinor,
    imageKey: row.imageKey,
    isActive: Boolean(row.isActive),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function serializeService(row: Row<typeof businessServices>) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    name: row.name,
    description: row.description,
    category: row.category,
    priceMinor: row.priceMinor,
    estimatedDurationMinutes: row.estimatedDurationMinutes,
    isActive: Boolean(row.isActive),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function serializeTransactionItem(row: Row<typeof businessTransactionItems>) {
  return {
    id: row.id,
    transactionId: row.transactionId,
    itemType: row.itemType,
    itemReferenceId: row.itemReferenceId,
    itemNameSnapshot: row.itemNameSnapshot,
    skuSnapshot: row.skuSnapshot,
    quantity: row.quantity,
    unitPriceMinor: row.unitPriceMinor,
    discountMinor: row.discountMinor,
    lineTotalMinor: row.lineTotalMinor,
  };
}

export function serializeRefund(row: Row<typeof businessRefunds>) {
  return {
    id: row.id,
    transactionId: row.transactionId,
    amountMinor: row.amountMinor,
    reason: row.reason,
    refundDate: row.refundDate,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
  };
}

export function serializeTransaction(
  row: Row<typeof businessTransactions>,
  extras: {
    customerName?: string | null;
    items?: Array<Row<typeof businessTransactionItems>>;
    refunds?: Array<Row<typeof businessRefunds>>;
    refundedTotalMinor?: number;
    itemCount?: number;
  } = {}
) {
  const base = {
    id: row.id,
    workspaceId: row.workspaceId,
    customerId: row.customerId,
    customerName: extras.customerName ?? null,
    transactionReference: row.transactionReference,
    transactionDate: row.transactionDate,
    subtotalMinor: row.subtotalMinor,
    discountMinor: row.discountMinor,
    totalMinor: row.totalMinor,
    amountPaidMinor: row.amountPaidMinor,
    balanceMinor: row.balanceMinor,
    paymentMethod: row.paymentMethod,
    paymentStatus: row.paymentStatus,
    notes: row.notes,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
  return {
    ...base,
    ...(extras.items ? { items: extras.items.map(serializeTransactionItem) } : {}),
    ...(extras.refunds ? { refunds: extras.refunds.map(serializeRefund) } : {}),
    ...(extras.refundedTotalMinor !== undefined
      ? { refundedTotalMinor: extras.refundedTotalMinor }
      : {}),
    ...(extras.itemCount !== undefined ? { itemCount: extras.itemCount } : {}),
  };
}

export function serializeIncome(
  row: Row<typeof businessIncome>,
  customerName: string | null = null
) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    description: row.description,
    category: row.category,
    amountMinor: row.amountMinor,
    receivedDate: row.receivedDate,
    paymentMethod: row.paymentMethod,
    customerId: row.customerId,
    customerName,
    notes: row.notes,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function serializeExpense(
  row: Row<typeof businessExpenses>,
  documentName: string | null = null
) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    title: row.title,
    category: row.category,
    amountMinor: row.amountMinor,
    expenseDate: row.expenseDate,
    paymentMethod: row.paymentMethod,
    vendorName: row.vendorName,
    documentId: row.documentId,
    documentName,
    notes: row.notes,
    archivedAt: row.archivedAt,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function serializeProposal(row: Row<typeof businessActionProposals>) {
  let payload: unknown = {};
  try {
    payload = JSON.parse(row.payloadJson);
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
    resultResourceType: row.resultResourceType,
    resultResourceId: row.resultResourceId,
    errorMessage: row.errorMessage,
    resolvedAt: row.resolvedAt,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export type SerializedCustomer = ReturnType<typeof serializeCustomer>;
export type SerializedProduct = ReturnType<typeof serializeProduct>;
export type SerializedService = ReturnType<typeof serializeService>;
export type SerializedTransaction = ReturnType<typeof serializeTransaction>;
export type SerializedRefund = ReturnType<typeof serializeRefund>;
export type SerializedIncome = ReturnType<typeof serializeIncome>;
export type SerializedExpense = ReturnType<typeof serializeExpense>;
export type SerializedProposal = ReturnType<typeof serializeProposal>;
