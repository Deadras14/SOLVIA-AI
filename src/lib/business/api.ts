// Typed client for the Phase 5 Business Management API (`/api/business/*`).
// Same-origin session cookie + `X-Workspace-Id` (always verified server-side).
// Money values are integer minor units (centavos) in every request/response.

import { getClientTimeZone, PersonalApiError } from "@/lib/personal/api";
import type {
  BusinessActionTool,
  BusinessCustomerType,
  BusinessDatePreset,
  BusinessIncomeCategory,
  BusinessExpenseCategory,
  BusinessItemType,
  BusinessPaymentMethod,
  BusinessPaymentStatus,
  BusinessReportType,
} from "./constants";

export class BusinessApiError extends PersonalApiError {}

// ============================================================================
// Types
// ============================================================================

export interface WorkspaceSummary {
  id: string;
  name: string;
  type: "personal" | "business";
  role: "owner" | "admin" | "member";
  currency: string;
  businessCategory: string | null;
  businessType?: string | null;
  preferredLanguage: string | null;
  status?: string;
}

export interface BusinessCustomer {
  id: string;
  workspaceId: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  customerType: BusinessCustomerType;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  transactionCount?: number;
  totalPurchasesMinor?: number;
  lastTransactionDate?: string | null;
}

export interface BusinessProduct {
  id: string;
  workspaceId: string;
  name: string;
  description: string | null;
  sku: string | null;
  category: string;
  sellingPriceMinor: number;
  imageKey: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessService {
  id: string;
  workspaceId: string;
  name: string;
  description: string | null;
  category: string;
  priceMinor: number;
  estimatedDurationMinutes: number | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessCustomerStats {
  transactionCount: number;
  totalPurchasesMinor: number;
  amountPaidMinor: number;
  balanceMinor: number;
  refundsMinor: number;
  averagePurchaseMinor: number;
  lastTransactionDate: string | null;
}

export interface BusinessTransactionItem {
  id?: string;
  transactionId?: string;
  itemType: BusinessItemType;
  itemReferenceId: string | null;
  itemNameSnapshot?: string;
  itemName?: string;
  skuSnapshot?: string | null;
  quantity: number;
  unitPriceMinor: number;
  discountMinor: number;
  lineTotalMinor?: number;
}

export interface BusinessRefund {
  id: string;
  transactionId: string;
  amountMinor: number;
  reason: string | null;
  refundDate: string;
  createdBy: string;
  createdAt: string;
}

export interface BusinessTransaction {
  id: string;
  workspaceId: string;
  customerId: string | null;
  customerName: string | null;
  transactionReference: string;
  transactionDate: string;
  subtotalMinor: number;
  discountMinor: number;
  totalMinor: number;
  amountPaidMinor: number;
  balanceMinor: number;
  paymentMethod: BusinessPaymentMethod;
  paymentStatus: BusinessPaymentStatus;
  notes: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  items?: BusinessTransactionItem[];
  refunds?: BusinessRefund[];
  refundedTotalMinor?: number;
  itemCount?: number;
}

export interface BusinessIncome {
  id: string;
  workspaceId: string;
  description: string;
  category: BusinessIncomeCategory;
  amountMinor: number;
  receivedDate: string;
  paymentMethod: BusinessPaymentMethod;
  customerId: string | null;
  customerName: string | null;
  notes: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessExpense {
  id: string;
  workspaceId: string;
  title: string;
  category: BusinessExpenseCategory;
  amountMinor: number;
  expenseDate: string;
  paymentMethod: BusinessPaymentMethod;
  vendorName: string | null;
  documentId: string | null;
  documentName: string | null;
  notes: string | null;
  archivedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessProposal {
  id: string;
  workspaceId: string;
  toolName: BusinessActionTool;
  payload: Record<string, unknown>;
  summary: string;
  language: string;
  source: "natural_language" | "document" | "assistant";
  sourceDocumentId: string | null;
  status: "pending" | "approved" | "cancelled" | "failed";
  resultResourceType: string | null;
  resultResourceId: string | null;
  errorMessage: string | null;
  resolvedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessDocument {
  id: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  category: string;
  documentType: string;
  processingStatus: string;
  language: string;
  extractedSummary: string | null;
  isDemoExtraction: boolean;
  uploadedAt: string;
  updatedAt: string;
}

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

export interface BusinessRange {
  preset: string;
  from: string;
  to: string;
  label: string;
  timezone: string;
}

export interface BusinessSummary {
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

export interface BusinessOverview {
  workspace: {
    id: string;
    name: string;
    businessType: string | null;
    businessCategory: string | null;
    role: "owner" | "admin" | "member";
    isOwner: boolean;
    currency: string;
    timezone: string;
    language: string;
  };
  user: { id: string; name: string };
  range: BusinessRange;
  generatedAt: string;
  summary: BusinessSummary;
  previous: {
    from: string;
    to: string;
    netSalesMinor: number;
    expensesMinor: number;
    netOperatingResultMinor: number;
    transactionCount: number;
  };
  series: Array<{
    key: string;
    label: string;
    from: string;
    to: string;
    salesMinor: number;
    refundsMinor: number;
    netSalesMinor: number;
    otherIncomeMinor: number;
    incomeMinor: number;
    expensesMinor: number;
    transactionCount: number;
  }>;
  topItems: Array<{ itemType: string; itemId: string | null; name: string; quantity: number; revenueMinor: number }>;
  recentTransactions: Array<{
    id: string;
    transactionReference: string;
    transactionDate: string;
    totalMinor: number;
    balanceMinor: number;
    paymentStatus: BusinessPaymentStatus;
    paymentMethod: BusinessPaymentMethod;
    customerName: string | null;
    itemCount: number;
  }>;
  recentCustomers: Array<{ id: string; name: string; customerType: string; createdAt: string }>;
  activity: Array<{ id: string; action: string; entityType: string; entityId: string | null; actorId: string | null; metadata: Record<string, unknown>; createdAt: string }>;
  expensesByCategory: Array<{ category: string; totalMinor: number; count: number }>;
  incomeByCategory: Array<{ category: string; totalMinor: number; count: number }>;
  hasAnyRecords: boolean;
  counts: { transactions: number; customers: number; products: number; services: number; income: number; expenses: number };
  pendingProposals: number;
  insightCard: { title: string; body: string; kind: "summary" | "suggestion" };
}

export interface BusinessReport {
  type: BusinessReportType;
  range: BusinessRange;
  generatedAt: string;
  filters: Record<string, string | null>;
  summary: Record<string, unknown>;
  series?: Array<Record<string, unknown>>;
  rows?: Array<Record<string, unknown>>;
  expensesByCategory?: Array<{ category: string; totalMinor: number; count: number }>;
  incomeByCategory?: Array<{ category: string; totalMinor: number; count: number }>;
  notes: string[];
}

export interface BusinessAssistantAnswer {
  intent: string;
  language: string;
  question: string;
  answer: string;
  facts: string[];
  suggestions: string[];
  calculations: Array<{ label: string; formula: string; valueMinor?: number; valueNumber?: number }>;
  dateRange: BusinessRange;
  previousRange: { from: string; to: string };
  provider: "demo" | "workers_ai";
  model: string;
  isDemo: boolean;
  mode: "deterministic" | "live_ai";
  fallbackReason?: string;
  disclaimers: string[];
  generatedAt: string;
}

export interface BusinessSettings {
  workspace: {
    id: string;
    name: string;
    type: string;
    businessType: string | null;
    businessCategory: string | null;
    currency: string;
    timezone: string;
  };
  me: { userId: string; name: string; role: "owner" | "admin" | "member"; isOwner: boolean };
  members: Array<{ userId: string; role: string; name: string; email: string; joinedAt: string }>;
  roleCapabilities: Record<string, string[]>;
  counts: Record<string, number>;
  language: string;
}

// ============================================================================
// Core request helper
// ============================================================================

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  workspaceId?: string | null;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

function firstFieldError(details: unknown): string | null {
  if (!details || typeof details !== "object") return null;
  const rec = details as Record<string, unknown>;
  const pools = [rec.fieldErrors, rec.formErrors];
  for (const pool of pools) {
    if (pool && typeof pool === "object") {
      for (const value of Object.values(pool as Record<string, unknown>)) {
        if (Array.isArray(value) && typeof value[0] === "string" && value[0].trim()) {
          return value[0];
        }
      }
    }
  }
  return null;
}

function toQuery(params: Record<string, string | number | boolean | null | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
  }
  const s = qs.toString();
  return s ? `?${s}` : "";
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {
    "X-Solvia-Demo": "true",
    "X-Timezone": getClientTimeZone(),
    ...(options.headers ?? {}),
  };
  if (options.workspaceId) headers["X-Workspace-Id"] = options.workspaceId;
  let body: BodyInit | undefined;
  if (options.body instanceof FormData) {
    body = options.body;
  } else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }
  let res: Response;
  try {
    res = await fetch(`/api/business${path}`, {
      method: options.method ?? "GET",
      headers,
      credentials: "include",
      body,
      signal: options.signal,
    });
  } catch {
    throw new BusinessApiError(0, "Network error. Please check your connection and try again.");
  }
  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  if (!res.ok) {
    const err = (json ?? {}) as { error?: string; code?: string; details?: unknown };
    const message =
      firstFieldError(err.details) ||
      err.error ||
      (res.status === 401
        ? "Please sign in to use the Business Desk."
        : res.status === 403
          ? "You do not have access to this business workspace."
          : `Request failed (${res.status}).`);
    throw new BusinessApiError(res.status, message, err.code, err.details);
  }
  return json as T;
}

export function businessErrorMessage(error: unknown): string {
  if (error instanceof PersonalApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}

export function businessErrorCode(error: unknown): string | undefined {
  return error instanceof PersonalApiError ? error.code : undefined;
}

// ============================================================================
// Workspaces / overview / settings / activity
// ============================================================================

export async function listWorkspaces(): Promise<WorkspaceSummary[]> {
  const res = await fetch("/api/workspaces", {
    headers: { "X-Solvia-Demo": "true" },
    credentials: "include",
  });
  if (!res.ok) throw new BusinessApiError(res.status, "Could not load your workspaces.");
  const json = (await res.json()) as { workspaces: WorkspaceSummary[] };
  return json.workspaces;
}

export const getOverview = (workspaceId: string, params: { preset?: string; from?: string; to?: string }) =>
  request<BusinessOverview>(`/overview${toQuery(params)}`, { workspaceId });

export const getSettings = (workspaceId: string) =>
  request<BusinessSettings>("/settings", { workspaceId });

export const updateSettings = (workspaceId: string, body: { name?: string; businessCategory?: string | null }) =>
  request<{ ok: true }>("/settings", { method: "PATCH", workspaceId, body });

export const listActivity = (workspaceId: string, limit = 30) =>
  request<{ activity: BusinessOverview["activity"] }>(`/activity${toQuery({ limit })}`, { workspaceId });

// ============================================================================
// Customers
// ============================================================================

export interface CustomerListParams {
  q?: string;
  type?: BusinessCustomerType | "";
  sort?: "recent" | "name" | "newest";
  includeArchived?: boolean;
}

export const listCustomers = (workspaceId: string, params: CustomerListParams = {}) =>
  request<{ customers: BusinessCustomer[]; count: number }>(
    `/customers${toQuery({ q: params.q, type: params.type || undefined, sort: params.sort, includeArchived: params.includeArchived ? "true" : undefined })}`,
    { workspaceId }
  );

export const createCustomer = (workspaceId: string, body: Record<string, unknown>) =>
  request<{ customer: BusinessCustomer }>("/customers", { method: "POST", workspaceId, body });

export const getCustomer = (workspaceId: string, id: string) =>
  request<{
    customer: BusinessCustomer;
    stats: BusinessCustomerStats;
    transactions: Array<{
      id: string;
      transactionReference: string;
      transactionDate: string;
      totalMinor: number;
      amountPaidMinor: number;
      balanceMinor: number;
      paymentStatus: BusinessPaymentStatus;
      paymentMethod: BusinessPaymentMethod;
      refundedTotalMinor: number;
    }>;
    income: BusinessIncome[];
  }>(`/customers/${id}`, { workspaceId });

export const updateCustomer = (workspaceId: string, id: string, body: Record<string, unknown>) =>
  request<{ customer: BusinessCustomer }>(`/customers/${id}`, { method: "PATCH", workspaceId, body });

// ============================================================================
// Products & services
// ============================================================================

export interface CatalogListParams {
  q?: string;
  category?: string;
  status?: "active" | "inactive" | "all";
  sort?: "name" | "price_asc" | "price_desc" | "newest";
}

export const listProducts = (workspaceId: string, params: CatalogListParams = {}) =>
  request<{ products: BusinessProduct[]; categories: string[]; count: number }>(
    `/products${toQuery({ ...params })}`,
    { workspaceId }
  );

export const createProduct = (workspaceId: string, body: Record<string, unknown>) =>
  request<{ product: BusinessProduct }>("/products", { method: "POST", workspaceId, body });

export const updateProduct = (workspaceId: string, id: string, body: Record<string, unknown>) =>
  request<{ product: BusinessProduct }>(`/products/${id}`, { method: "PATCH", workspaceId, body });

export const archiveProduct = (workspaceId: string, id: string) =>
  request<{ product: BusinessProduct }>(`/products/${id}/archive`, { method: "POST", workspaceId });

export const restoreProduct = (workspaceId: string, id: string) =>
  request<{ product: BusinessProduct }>(`/products/${id}/restore`, { method: "POST", workspaceId });

export const uploadProductImage = (workspaceId: string, id: string, file: File) => {
  const fd = new FormData();
  fd.append("file", file);
  return request<{ product: BusinessProduct; imageUrl: string }>(`/products/${id}/image`, {
    method: "POST",
    workspaceId,
    body: fd,
  });
};

export const productImageUrl = (workspaceId: string, id: string, version: string) =>
  `/api/business/products/${id}/image?workspaceId=${encodeURIComponent(workspaceId)}&v=${encodeURIComponent(version)}`;

export const listServices = (workspaceId: string, params: CatalogListParams = {}) =>
  request<{ services: BusinessService[]; categories: string[]; count: number }>(
    `/services${toQuery({ ...params })}`,
    { workspaceId }
  );

export const createService = (workspaceId: string, body: Record<string, unknown>) =>
  request<{ service: BusinessService }>("/services", { method: "POST", workspaceId, body });

export const updateService = (workspaceId: string, id: string, body: Record<string, unknown>) =>
  request<{ service: BusinessService }>(`/services/${id}`, { method: "PATCH", workspaceId, body });

export const archiveService = (workspaceId: string, id: string) =>
  request<{ service: BusinessService }>(`/services/${id}/archive`, { method: "POST", workspaceId });

export const restoreService = (workspaceId: string, id: string) =>
  request<{ service: BusinessService }>(`/services/${id}/restore`, { method: "POST", workspaceId });

export const getCatalog = (workspaceId: string) =>
  request<{ products: BusinessProduct[]; services: BusinessService[]; customers: BusinessCustomer[] }>(
    "/catalog",
    { workspaceId }
  );

// ============================================================================
// Transactions
// ============================================================================

export interface TransactionListParams {
  preset?: string;
  from?: string;
  to?: string;
  q?: string;
  status?: BusinessPaymentStatus | "";
  paymentMethod?: BusinessPaymentMethod | "";
  customerId?: string;
  sort?: "date_desc" | "date_asc" | "total_desc" | "total_asc";
  page?: number;
  pageSize?: number;
}

export const listTransactions = (workspaceId: string, params: TransactionListParams = {}) =>
  request<{
    transactions: BusinessTransaction[];
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
    range: { preset: string; from: string | null; to: string | null; label: string; timezone: string };
  }>(`/transactions${toQuery({ ...params })}`, { workspaceId });

export const createTransaction = (
  workspaceId: string,
  body: Record<string, unknown>,
  idempotencyKey: string
) =>
  request<{ transaction: BusinessTransaction; duplicate: boolean }>("/transactions", {
    method: "POST",
    workspaceId,
    body,
    headers: { "Idempotency-Key": idempotencyKey },
  });

export const getTransaction = (workspaceId: string, id: string) =>
  request<{
    transaction: BusinessTransaction;
    viewer: { userId: string; role: "owner" | "admin" | "member" };
  }>(`/transactions/${id}`, { workspaceId });

export const updateTransaction = (workspaceId: string, id: string, body: Record<string, unknown>) =>
  request<{ transaction: BusinessTransaction }>(`/transactions/${id}`, { method: "PATCH", workspaceId, body });

export const createRefund = (
  workspaceId: string,
  id: string,
  body: { amountMinor: number; reason?: string | null; refundDate: string }
) =>
  request<{
    refundId: string;
    refundedTotalMinor: number;
    fullyRefunded: boolean;
    transaction: BusinessTransaction;
  }>(`/transactions/${id}/refunds`, { method: "POST", workspaceId, body });

// ============================================================================
// Income
// ============================================================================

export interface IncomeListParams {
  preset?: string;
  from?: string;
  to?: string;
  category?: BusinessIncomeCategory | "";
  paymentMethod?: BusinessPaymentMethod | "";
  customerId?: string;
  q?: string;
}

export const listIncome = (workspaceId: string, params: IncomeListParams = {}) =>
  request<{
    income: BusinessIncome[];
    summary: {
      totalMinor: number;
      count: number;
      byCategory: Array<{ category: string; totalMinor: number; count: number }>;
    };
    range: { preset: string; from: string | null; to: string | null; label: string; timezone: string };
    note: string;
  }>(`/income${toQuery({ ...params })}`, { workspaceId });

export const createIncome = (workspaceId: string, body: Record<string, unknown>) =>
  request<{ income: BusinessIncome }>("/income", { method: "POST", workspaceId, body });

export const updateIncome = (workspaceId: string, id: string, body: Record<string, unknown>) =>
  request<{ income: BusinessIncome }>(`/income/${id}`, { method: "PATCH", workspaceId, body });

export const deleteIncome = (workspaceId: string, id: string) =>
  request<{ ok: true; deletedId: string }>(`/income/${id}`, { method: "DELETE", workspaceId });

// ============================================================================
// Expenses & documents
// ============================================================================

export interface ExpenseListParams {
  preset?: string;
  from?: string;
  to?: string;
  category?: BusinessExpenseCategory | "";
  paymentMethod?: BusinessPaymentMethod | "";
  q?: string;
  includeArchived?: boolean;
}

export const listExpenses = (workspaceId: string, params: ExpenseListParams = {}) =>
  request<{
    expenses: BusinessExpense[];
    summary: {
      totalMinor: number;
      count: number;
      archivedCount: number;
      byCategory: Array<{ category: string; totalMinor: number; count: number }>;
    };
    range: { preset: string; from: string | null; to: string | null; label: string; timezone: string };
  }>(`/expenses${toQuery({ ...params, includeArchived: params.includeArchived ? "true" : undefined })}`, {
    workspaceId,
  });

export const getExpenseSummary = (workspaceId: string, month?: string) =>
  request<{
    month: string;
    monthTotalMinor: number;
    monthCount: number;
    monthByCategory: Array<{ category: string; totalMinor: number; count: number }>;
    months: Array<{ month: string; totalMinor: number; count: number }>;
  }>(`/expenses/summary${toQuery({ month })}`, { workspaceId });

export const createExpense = (workspaceId: string, body: Record<string, unknown>) =>
  request<{ expense: BusinessExpense }>("/expenses", { method: "POST", workspaceId, body });

export const updateExpense = (workspaceId: string, id: string, body: Record<string, unknown>) =>
  request<{ expense: BusinessExpense }>(`/expenses/${id}`, { method: "PATCH", workspaceId, body });

export const archiveExpense = (workspaceId: string, id: string) =>
  request<{ expense: BusinessExpense }>(`/expenses/${id}/archive`, { method: "POST", workspaceId });

export const restoreExpense = (workspaceId: string, id: string) =>
  request<{ expense: BusinessExpense }>(`/expenses/${id}/restore`, { method: "POST", workspaceId });

export const listBusinessDocuments = (workspaceId: string) =>
  request<{ documents: BusinessDocument[] }>("/documents", { workspaceId });

export const getDocumentSuggestion = (workspaceId: string, documentId: string) =>
  request<{ suggestion: BusinessDocumentSuggestion }>(`/documents/${documentId}/suggestion`, { workspaceId });

export interface DocumentProposalOverrides {
  title?: string;
  category?: BusinessExpenseCategory;
  amountMinor?: number;
  expenseDate?: string;
  paymentMethod?: BusinessPaymentMethod;
  vendorName?: string | null;
  notes?: string | null;
}

export const createDocumentExpenseProposal = (
  workspaceId: string,
  documentId: string,
  overrides: DocumentProposalOverrides = {}
) =>
  request<{ proposal: BusinessProposal; skipped: Array<{ type: string; reason: string }> }>(
    `/documents/${documentId}/proposals`,
    { method: "POST", workspaceId, body: overrides }
  );

// ============================================================================
// Reports
// ============================================================================

export interface ReportParams {
  type?: BusinessReportType;
  preset?: string;
  from?: string;
  to?: string;
  customerId?: string;
  itemType?: BusinessItemType | "";
  itemId?: string;
  status?: BusinessPaymentStatus | "";
  paymentMethod?: BusinessPaymentMethod | "";
}

export const getBusinessReport = (workspaceId: string, params: ReportParams = {}) =>
  request<{ report: BusinessReport; workspace: { id: string; name: string; currency: string } }>(
    `/reports${toQuery({ ...params })}`,
    { workspaceId }
  );

export function reportExportUrl(workspaceId: string, params: ReportParams): string {
  return `/api/business/reports/export${toQuery({ ...params })}`;
}

/** Triggers an authenticated CSV download (fetch → blob, so headers are sent). */
export async function downloadReportCsv(workspaceId: string, params: ReportParams): Promise<string> {
  const res = await fetch(reportExportUrl(workspaceId, params), {
    headers: {
      "X-Solvia-Demo": "true",
      "X-Timezone": getClientTimeZone(),
      "X-Workspace-Id": workspaceId,
    },
    credentials: "include",
  });
  if (!res.ok) throw new BusinessApiError(res.status, "Could not export the report CSV.");
  const blob = await res.blob();
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const match = disposition.match(/filename="([^"]+)"/);
  const filename = match?.[1] ?? `solvia-report-${params.type ?? "report"}.csv`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return filename;
}

// ============================================================================
// AI assistant & proposals
// ============================================================================

export const askAssistant = (
  workspaceId: string,
  body: { question: string; language?: string; preset?: string; from?: string; to?: string }
) =>
  request<{ answer: BusinessAssistantAnswer }>("/assistant/ask", {
    method: "POST",
    workspaceId,
    body,
  });

export const proposeAction = (
  workspaceId: string,
  body: { message: string; language?: string }
) =>
  request<{ proposal: BusinessProposal | null; clarification: string | null; language: string }>(
    "/actions/propose",
    { method: "POST", workspaceId, body }
  );

export const listProposals = (workspaceId: string, status: "pending" | "approved" | "cancelled" | "failed" | "all" = "all") =>
  request<{ proposals: BusinessProposal[] }>(`/actions${toQuery({ status })}`, { workspaceId });

export const approveProposal = (workspaceId: string, id: string) =>
  request<{
    proposal: BusinessProposal;
    resource: { type: string; id: string; record: Record<string, unknown> };
  }>(`/actions/${id}/approve`, { method: "POST", workspaceId });

export const cancelProposal = (workspaceId: string, id: string) =>
  request<{ proposal: BusinessProposal }>(`/actions/${id}/cancel`, { method: "POST", workspaceId });

export function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `sale-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export type { BusinessDatePreset };
