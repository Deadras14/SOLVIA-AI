export type WorkspaceType = "personal" | "business";
export type LanguageCode = "en" | "fil" | "taglish";
export type SubscriptionTier = "free" | "personal_plus" | "business_solo";
export type SubscriptionStatus = "demo" | "active" | "trialing" | "past_due" | "canceled";

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  preferredLanguage: LanguageCode;
  country: string;
  timezone: string;
  currency: string;
  onboardingCompleted: boolean;
  createdAt: string;
}

export interface Workspace {
  id: string;
  name: string;
  type: WorkspaceType;
  currency: string;
  preferredLanguage: LanguageCode;
  businessType?: string;
  createdAt: string;
}

export interface TaskItem {
  id: string;
  workspaceId: string;
  title: string;
  description?: string;
  status: "todo" | "in_progress" | "done";
  priority: "low" | "medium" | "high";
  dueDate?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReminderItem {
  id: string;
  workspaceId: string;
  title: string;
  remindAt: string;
  completed: boolean;
  notes?: string;
}

export interface PersonalExpense {
  id: string;
  workspaceId: string;
  description: string;
  amount: number;
  category: string;
  expenseDate: string;
  notes?: string;
  createdAt: string;
}

export interface BusinessTransaction {
  id: string;
  workspaceId: string;
  type: "sale" | "expense";
  description: string;
  category?: string;
  quantity?: number;
  unitPrice?: number;
  totalAmount: number;
  transactionDate: string;
  notes?: string;
  createdAt: string;
}

export interface ProductItem {
  id: string;
  workspaceId: string;
  name: string;
  sku?: string;
  quantity: number;
  unitPrice: number;
  lowStockThreshold: number;
  updatedAt: string;
}

export interface CustomerRecord {
  id: string;
  workspaceId: string;
  name: string;
  contact?: string;
  notes?: string;
  createdAt: string;
}

export type DocumentProcessingStatus = "uploaded" | "demo_extracted" | "pending_ocr" | "failed";

export interface DocumentItem {
  id: string;
  workspaceId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  category: "receipt" | "invoice" | "personal_note" | "business_record" | "other";
  status: DocumentProcessingStatus;
  extractedSummary?: string;
  extractedFields?: Record<string, string | number>;
  isDemoExtraction: boolean;
  uploadedAt: string;
}

export interface ProposedBusinessSaleAction {
  kind: "create_business_sale";
  workspaceType: "business";
  product: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  transactionDate: string;
  notes?: string;
}

export interface ProposedBusinessExpenseAction {
  kind: "create_business_expense";
  workspaceType: "business";
  description: string;
  amount: number;
  category: string;
  transactionDate: string;
  notes?: string;
}

export interface ProposedPersonalTaskAction {
  kind: "create_personal_task";
  workspaceType: "personal";
  title: string;
  priority: "low" | "medium" | "high";
  dueDate?: string;
}

export interface ProposedPersonalExpenseAction {
  kind: "create_personal_expense";
  workspaceType: "personal";
  description: string;
  amount: number;
  category: string;
  expenseDate: string;
}

export type ProposedAIAction =
  | ProposedBusinessSaleAction
  | ProposedBusinessExpenseAction
  | ProposedPersonalTaskAction
  | ProposedPersonalExpenseAction;

export interface ChatMessage {
  id: string;
  workspaceId: string;
  role: "user" | "assistant";
  content: string;
  language: LanguageCode;
  createdAt: string;
  isDemoResponse?: boolean;
  providerLabel?: string;
  proposedAction?: ProposedAIAction;
  actionStatus?: "pending" | "confirmed" | "cancelled";
  disclaimer?: string;
}

export interface AIUsageSummary {
  requestsThisMonth: number;
  monthlyLimit: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  providerMode: "demo" | "live";
}

export interface AuditLogEntry {
  id: string;
  workspaceId?: string;
  action: string;
  summary: string;
  createdAt: string;
}

export interface SubscriptionRecord {
  tier: SubscriptionTier;
  status: SubscriptionStatus;
  billingNotice: string;
}
