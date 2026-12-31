// Shared constants for SOLVIA Personal Life Management (Phase 4).
// Safe to import from both the Cloudflare Worker and the React client.

export const PERSONAL_CATEGORIES = [
  "Food",
  "Groceries",
  "Transportation",
  "Housing",
  "Utilities",
  "Education",
  "Healthcare",
  "Shopping",
  "Entertainment",
  "Savings",
  "Other",
] as const;
export type PersonalCategory = (typeof PERSONAL_CATEGORIES)[number];

export const PAYMENT_METHODS = [
  "cash",
  "gcash",
  "maya",
  "credit_card",
  "debit_card",
  "bank_transfer",
  "other",
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: "Cash",
  gcash: "GCash",
  maya: "Maya",
  credit_card: "Credit Card",
  debit_card: "Debit Card",
  bank_transfer: "Bank Transfer",
  other: "Unspecified",
};

export const TASK_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_STATUSES = ["pending", "in_progress", "completed", "archived"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_CATEGORIES = [
  "Bills",
  "Errands",
  "Home",
  "Work",
  "Health",
  "Education",
  "Finance",
  "Personal",
  "Other",
] as const;
export type TaskCategory = (typeof TASK_CATEGORIES)[number];

export const REMINDER_STATUSES = ["scheduled", "completed", "paused"] as const;
export type ReminderStatus = (typeof REMINDER_STATUSES)[number];

export const ACTIVITY_CATEGORIES = [
  "Personal",
  "Work",
  "Health",
  "Family",
  "Social",
  "Errand",
  "Rest",
  "Other",
] as const;
export type ActivityCategory = (typeof ACTIVITY_CATEGORIES)[number];

export type RepeatFrequency = "none" | "daily" | "weekly" | "monthly" | "custom";
export type RepeatUnit = "day" | "week" | "month";

export interface RepeatRule {
  frequency: RepeatFrequency;
  /** Used only when frequency === "custom" (1–365 for days/weeks, 1–12 for months). */
  interval?: number;
  unit?: RepeatUnit;
}

export const DEFAULT_REPEAT_RULE: RepeatRule = { frequency: "none" };

export type ProposalStatus = "pending" | "approved" | "cancelled" | "failed";

export type PersonalToolName =
  | "create_personal_task"
  | "create_personal_expense"
  | "create_personal_reminder";

export const PERSONAL_TOOL_LABELS: Record<PersonalToolName, string> = {
  create_personal_task: "Create Task",
  create_personal_expense: "Record Expense",
  create_personal_reminder: "Create Reminder",
};

export const DEFAULT_TIMEZONE = "Asia/Manila";
export const DEFAULT_CURRENCY = "PHP";
