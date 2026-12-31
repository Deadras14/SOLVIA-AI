// Shared constants for the Phase 5 Business Management System (frontend + worker).

export const BUSINESS_PAYMENT_METHODS = [
  "cash",
  "bank_transfer",
  "ewallet",
  "card",
  "other",
] as const;
export type BusinessPaymentMethod = (typeof BUSINESS_PAYMENT_METHODS)[number];

export const BUSINESS_PAYMENT_STATUSES = [
  "paid",
  "partially_paid",
  "unpaid",
  "refunded",
] as const;
export type BusinessPaymentStatus = (typeof BUSINESS_PAYMENT_STATUSES)[number];

export const BUSINESS_PAYABLE_STATUSES = ["paid", "partially_paid", "unpaid"] as const;

export const BUSINESS_CUSTOMER_TYPES = ["individual", "business", "other"] as const;
export type BusinessCustomerType = (typeof BUSINESS_CUSTOMER_TYPES)[number];

export const BUSINESS_INCOME_CATEGORIES = [
  { id: "product_sales", label: "Product sales" },
  { id: "service_revenue", label: "Service revenue" },
  { id: "other_business_income", label: "Other business income" },
  { id: "miscellaneous_income", label: "Miscellaneous income" },
] as const;
export type BusinessIncomeCategory = (typeof BUSINESS_INCOME_CATEGORIES)[number]["id"];
export const BUSINESS_INCOME_CATEGORY_IDS = BUSINESS_INCOME_CATEGORIES.map((c) => c.id) as [
  BusinessIncomeCategory,
  ...BusinessIncomeCategory[],
];

export const BUSINESS_EXPENSE_CATEGORIES = [
  { id: "rent", label: "Rent" },
  { id: "utilities", label: "Utilities" },
  { id: "internet", label: "Internet" },
  { id: "supplies", label: "Supplies" },
  { id: "equipment", label: "Equipment" },
  { id: "transportation", label: "Transportation" },
  { id: "marketing", label: "Marketing" },
  { id: "staff_costs", label: "Staff costs" },
  { id: "maintenance", label: "Maintenance" },
  { id: "other", label: "Other" },
] as const;
export type BusinessExpenseCategory = (typeof BUSINESS_EXPENSE_CATEGORIES)[number]["id"];
export const BUSINESS_EXPENSE_CATEGORY_IDS = BUSINESS_EXPENSE_CATEGORIES.map((c) => c.id) as [
  BusinessExpenseCategory,
  ...BusinessExpenseCategory[],
];

export const BUSINESS_ITEM_TYPES = ["product", "service", "custom"] as const;
export type BusinessItemType = (typeof BUSINESS_ITEM_TYPES)[number];

export const BUSINESS_REPORT_TYPES = [
  "sales",
  "income",
  "expenses",
  "profit_loss",
  "transactions",
  "customers",
  "performance",
] as const;
export type BusinessReportType = (typeof BUSINESS_REPORT_TYPES)[number];

export const BUSINESS_DATE_PRESETS = [
  "today",
  "this_week",
  "this_month",
  "last_month",
  "this_year",
  "custom",
] as const;
export type BusinessDatePreset = (typeof BUSINESS_DATE_PRESETS)[number];

export const BUSINESS_ACTION_TOOLS = [
  "create_business_transaction",
  "create_business_expense",
  "create_business_customer",
  "create_business_product",
  "generate_business_report",
] as const;
export type BusinessActionTool = (typeof BUSINESS_ACTION_TOOLS)[number];

export const BUSINESS_TOOL_LABELS: Record<BusinessActionTool, string> = {
  create_business_transaction: "Create transaction draft",
  create_business_expense: "Add expense draft",
  create_business_customer: "Create customer draft",
  create_business_product: "Create product draft",
  generate_business_report: "Generate business report",
};

// Limits shared by validation (server) and input hints (client). All money is
// integer minor units (PHP centavos); PHP 1.00 = 100.
export const MAX_BUSINESS_AMOUNT_MINOR = 999_999_999_999; // ₱9,999,999,999.99
export const MAX_ITEM_QUANTITY = 100_000;
export const MAX_TRANSACTION_ITEMS = 50;

export const BUSINESS_PRODUCT_DEFAULT_CATEGORY = "General";

export function businessIncomeCategoryLabel(id: string): string {
  return BUSINESS_INCOME_CATEGORIES.find((c) => c.id === id)?.label ?? id;
}

export function businessExpenseCategoryLabel(id: string): string {
  return BUSINESS_EXPENSE_CATEGORIES.find((c) => c.id === id)?.label ?? id;
}
