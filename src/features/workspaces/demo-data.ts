import type {
  AIUsageSummary,
  AuditLogEntry,
  BusinessTransaction,
  ChatMessage,
  CustomerRecord,
  DocumentItem,
  PersonalExpense,
  ProductItem,
  ReminderItem,
  SubscriptionRecord,
  TaskItem,
  UserProfile,
  Workspace,
} from "@/types/domain";

export const DEMO_PERSONAL_WORKSPACE_ID = "00000000-0000-4000-8000-000000000011";
export const DEMO_BUSINESS_WORKSPACE_ID = "00000000-0000-4000-8000-000000000012";

export const DEMO_USER: UserProfile = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "maria.santos@demo.solvia.ai",
  fullName: "Maria Santos (Demo User)",
  preferredLanguage: "en",
  country: "Philippines",
  timezone: "Asia/Manila",
  currency: "PHP",
  onboardingCompleted: true,
  createdAt: "2026-12-01T08:00:00+08:00",
};

export const DEMO_WORKSPACES: Workspace[] = [
  {
    id: DEMO_PERSONAL_WORKSPACE_ID,
    name: "Personal Desk",
    type: "personal",
    currency: "PHP",
    preferredLanguage: "en",
    createdAt: "2026-12-01T08:00:00+08:00",
  },
  {
    id: DEMO_BUSINESS_WORKSPACE_ID,
    name: "Kapehan ni Maria",
    type: "business",
    businessType: "Food & Beverage / Small Cafe",
    currency: "PHP",
    preferredLanguage: "taglish",
    createdAt: "2026-12-02T09:00:00+08:00",
  },
];

export const DEMO_TASKS: TaskItem[] = [
  {
    id: "task_1",
    workspaceId: DEMO_PERSONAL_WORKSPACE_ID,
    title: "Pay Meralco electricity bill",
    description: "Check due date on the December statement before Friday.",
    status: "todo",
    priority: "high",
    dueDate: "2027-01-03",
    createdAt: "2026-12-28T09:00:00+08:00",
    updatedAt: "2026-12-28T09:00:00+08:00",
  },
  {
    id: "task_2",
    workspaceId: DEMO_PERSONAL_WORKSPACE_ID,
    title: "Prepare weekly grocery list",
    description: "Include rice, vegetables, drinking water, and laundry soap.",
    status: "in_progress",
    priority: "medium",
    dueDate: "2027-01-02",
    createdAt: "2026-12-29T10:30:00+08:00",
    updatedAt: "2026-12-29T10:30:00+08:00",
  },
  {
    id: "task_3",
    workspaceId: DEMO_PERSONAL_WORKSPACE_ID,
    title: "Organize December internet and mobile receipts",
    status: "done",
    priority: "low",
    dueDate: "2026-12-30",
    createdAt: "2026-12-26T14:00:00+08:00",
    updatedAt: "2026-12-30T11:00:00+08:00",
  },
];

export const DEMO_REMINDERS: ReminderItem[] = [
  {
    id: "rem_1",
    workspaceId: DEMO_PERSONAL_WORKSPACE_ID,
    title: "Renew fiber internet promo",
    remindAt: "2027-01-04T09:00",
    completed: false,
    notes: "Sample reminder in Demo Mode.",
  },
  {
    id: "rem_2",
    workspaceId: DEMO_PERSONAL_WORKSPACE_ID,
    title: "Call dentist for quarterly checkup schedule",
    remindAt: "2027-01-06T14:00",
    completed: false,
  },
];

export const DEMO_PERSONAL_EXPENSES: PersonalExpense[] = [
  {
    id: "pexp_1",
    workspaceId: DEMO_PERSONAL_WORKSPACE_ID,
    description: "Weekly public market groceries",
    amount: 1450,
    category: "Groceries",
    expenseDate: "2026-12-29",
    notes: "Sample personal expense record",
    createdAt: "2026-12-29T17:15:00+08:00",
  },
  {
    id: "pexp_2",
    workspaceId: DEMO_PERSONAL_WORKSPACE_ID,
    description: "Commute & Grab fare",
    amount: 380,
    category: "Transport",
    expenseDate: "2026-12-30",
    createdAt: "2026-12-30T19:00:00+08:00",
  },
  {
    id: "pexp_3",
    workspaceId: DEMO_PERSONAL_WORKSPACE_ID,
    description: "Home fiber internet monthly bill",
    amount: 1699,
    category: "Utilities",
    expenseDate: "2026-12-27",
    createdAt: "2026-12-27T11:20:00+08:00",
  },
];

export const DEMO_BUSINESS_TRANSACTIONS: BusinessTransaction[] = [
  {
    id: "btx_1",
    workspaceId: DEMO_BUSINESS_WORKSPACE_ID,
    type: "sale",
    description: "Iced Spanish Latte (16oz)",
    quantity: 14,
    unitPrice: 95,
    totalAmount: 1330,
    transactionDate: "2026-12-31",
    notes: "Morning rush sample sales entry",
    createdAt: "2026-12-31T08:45:00+08:00",
  },
  {
    id: "btx_2",
    workspaceId: DEMO_BUSINESS_WORKSPACE_ID,
    type: "sale",
    description: "Matcha Oat Latte (16oz)",
    quantity: 6,
    unitPrice: 110,
    totalAmount: 660,
    transactionDate: "2026-12-30",
    notes: "Walk-in orders (sample)",
    createdAt: "2026-12-30T15:20:00+08:00",
  },
  {
    id: "btx_3",
    workspaceId: DEMO_BUSINESS_WORKSPACE_ID,
    type: "sale",
    description: "Ham & Cheese Pandesal Box",
    quantity: 5,
    unitPrice: 160,
    totalAmount: 800,
    transactionDate: "2026-12-29",
    createdAt: "2026-12-29T10:15:00+08:00",
  },
  {
    id: "btx_4",
    workspaceId: DEMO_BUSINESS_WORKSPACE_ID,
    type: "expense",
    description: "Whole milk cartons & condensed milk",
    category: "Ingredients",
    totalAmount: 720,
    transactionDate: "2026-12-31",
    notes: "Local grocery restock (sample)",
    createdAt: "2026-12-31T07:30:00+08:00",
  },
  {
    id: "btx_5",
    workspaceId: DEMO_BUSINESS_WORKSPACE_ID,
    type: "expense",
    description: "16oz PET cups, lids & straws",
    category: "Packaging",
    totalAmount: 480,
    transactionDate: "2026-12-29",
    createdAt: "2026-12-29T13:00:00+08:00",
  },
];

export const DEMO_PRODUCTS: ProductItem[] = [
  {
    id: "prod_1",
    workspaceId: DEMO_BUSINESS_WORKSPACE_ID,
    name: "Arabica Espresso Beans (1kg)",
    sku: "BEAN-001",
    quantity: 3,
    unitPrice: 680,
    lowStockThreshold: 4,
    updatedAt: "2026-12-31T08:00:00+08:00",
  },
  {
    id: "prod_2",
    workspaceId: DEMO_BUSINESS_WORKSPACE_ID,
    name: "16oz Cold Cups (Pack of 50)",
    sku: "PKG-016",
    quantity: 2,
    unitPrice: 145,
    lowStockThreshold: 5,
    updatedAt: "2026-12-30T16:00:00+08:00",
  },
  {
    id: "prod_3",
    workspaceId: DEMO_BUSINESS_WORKSPACE_ID,
    name: "Oat Milk Barista Edition (1L)",
    sku: "MLK-003",
    quantity: 12,
    unitPrice: 165,
    lowStockThreshold: 6,
    updatedAt: "2026-12-30T16:00:00+08:00",
  },
  {
    id: "prod_4",
    workspaceId: DEMO_BUSINESS_WORKSPACE_ID,
    name: "Ceremonial Matcha Powder (250g)",
    sku: "MTC-004",
    quantity: 6,
    unitPrice: 420,
    lowStockThreshold: 3,
    updatedAt: "2026-12-29T12:00:00+08:00",
  },
];

export const DEMO_CUSTOMERS: CustomerRecord[] = [
  {
    id: "cust_1",
    workspaceId: DEMO_BUSINESS_WORKSPACE_ID,
    name: "Carlo Mendoza",
    contact: "Preferred: Messenger order pickup",
    notes: "Regular morning Spanish Latte order (sample customer)",
    createdAt: "2026-12-15T09:00:00+08:00",
  },
  {
    id: "cust_2",
    workspaceId: DEMO_BUSINESS_WORKSPACE_ID,
    name: "Bayanihan Coworking Office",
    contact: "Group pantry orders every Friday",
    notes: "Usually orders 6–10 drinks",
    createdAt: "2026-12-20T11:00:00+08:00",
  },
];

export const DEMO_DOCUMENTS: DocumentItem[] = [
  {
    id: "doc_p1",
    workspaceId: DEMO_PERSONAL_WORKSPACE_ID,
    fileName: "Meralco_Statement_Dec2026_Sample.pdf",
    mimeType: "application/pdf",
    sizeBytes: 245_120,
    category: "receipt",
    status: "demo_extracted",
    isDemoExtraction: true,
    extractedSummary:
      "[Sample Demo Extraction — No live OCR] Utility bill sample showing due date Jan 3, 2027 and sample amount ₱2,480.00.",
    extractedFields: {
      provider: "Meralco (Sample)",
      dueDate: "2027-01-03",
      amountPhp: 2480,
      processingMode: "Simulated Phase 0 Demo",
    },
    uploadedAt: "2026-12-28T09:10:00+08:00",
  },
  {
    id: "doc_b1",
    workspaceId: DEMO_BUSINESS_WORKSPACE_ID,
    fileName: "Supplier_Packaging_Receipt_Sample.jpg",
    mimeType: "image/jpeg",
    sizeBytes: 512_400,
    category: "business_record",
    status: "demo_extracted",
    isDemoExtraction: true,
    extractedSummary:
      "[Sample Demo Extraction — No live OCR] Sample packaging supplier receipt for 16oz cups and lids totaling ₱480.00.",
    extractedFields: {
      supplier: "Metro Pack Supplies (Sample)",
      date: "2026-12-29",
      amountPhp: 480,
      processingMode: "Simulated Phase 0 Demo",
    },
    uploadedAt: "2026-12-29T13:05:00+08:00",
  },
];

export const DEMO_MESSAGES: ChatMessage[] = [
  {
    id: "msg_p1",
    workspaceId: DEMO_PERSONAL_WORKSPACE_ID,
    role: "assistant",
    content:
      "Welcome to your Personal Desk! Tell me what happened or ask me to organize tasks, reminders, documents, or personal expenses. (Running in Demo Mode with simulated AI responses.)",
    language: "en",
    createdAt: "2026-12-31T08:00:00+08:00",
    isDemoResponse: true,
    providerLabel: "Demo AI Provider",
  },
  {
    id: "msg_b1",
    workspaceId: DEMO_BUSINESS_WORKSPACE_ID,
    role: "assistant",
    content:
      "Welcome to Kapehan ni Maria (Business Desk)! Try typing \"I sold 8 drinks for 85 pesos each\" to see how SOLVIA drafts a transaction for your confirmation before saving. Business data is strictly separated from your Personal Desk.",
    language: "en",
    createdAt: "2026-12-31T08:05:00+08:00",
    isDemoResponse: true,
    providerLabel: "Demo AI Provider",
  },
];

export const DEMO_AI_USAGE: AIUsageSummary = {
  requestsThisMonth: 12,
  monthlyLimit: 50,
  inputTokens: 1840,
  outputTokens: 3290,
  estimatedCostUsd: 0,
  providerMode: "demo",
};

export const DEMO_SUBSCRIPTION: SubscriptionRecord = {
  tier: "free",
  status: "demo",
  billingNotice:
    "Phase 0 Demo Mode — Live payments are intentionally disabled until merchant onboarding.",
};

export const DEMO_AUDIT_LOGS: AuditLogEntry[] = [
  {
    id: "aud_1",
    workspaceId: DEMO_PERSONAL_WORKSPACE_ID,
    action: "workspace.session.started",
    summary: "Started Phase 0 Cloudflare Demo Mode session (D1 + R2 + Workers AI architecture).",
    createdAt: "2026-12-31T08:00:00+08:00",
  },
];
