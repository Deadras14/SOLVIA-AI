// Phase 7 shared constants: allowlisted triggers, condition operators, actions,
// safe AND/OR condition evaluator, and ready-to-use workflow templates.

export const INSIGHT_PRIORITIES = ["critical", "high", "medium", "low", "informational"] as const;
export type InsightPriority = (typeof INSIGHT_PRIORITIES)[number];

export const TRIGGER_TYPES = [
  // Time-based
  "schedule.daily",
  "schedule.weekly",
  "schedule.monthly",
  "schedule.specific_date",
  // Personal Desk
  "personal.task_created",
  "personal.task_completed",
  "personal.task_overdue",
  "personal.reminder_approaching",
  "personal.expense_recorded",
  "personal.budget_threshold",
  // Business Desk
  "business.sale_recorded",
  "business.payment_status_changed",
  "business.expense_approved",
  "business.low_stock",
  "business.out_of_stock",
  "business.po_received",
  "business.customer_created",
  "business.followup_due",
  // Documents
  "document.uploaded",
  "document.processing_completed",
  "document.approved",
] as const;
export type TriggerType = (typeof TRIGGER_TYPES)[number];

export const TRIGGER_LABELS: Record<TriggerType, { label: string; group: "Time-Based" | "Personal Desk" | "Business Desk" | "Documents" }> = {
  "schedule.daily": { label: "Daily schedule", group: "Time-Based" },
  "schedule.weekly": { label: "Weekly schedule", group: "Time-Based" },
  "schedule.monthly": { label: "Monthly schedule", group: "Time-Based" },
  "schedule.specific_date": { label: "Specific date", group: "Time-Based" },
  "personal.task_created": { label: "New task created", group: "Personal Desk" },
  "personal.task_completed": { label: "Task completed", group: "Personal Desk" },
  "personal.task_overdue": { label: "Task overdue", group: "Personal Desk" },
  "personal.reminder_approaching": { label: "Reminder approaching", group: "Personal Desk" },
  "personal.expense_recorded": { label: "Personal expense recorded", group: "Personal Desk" },
  "personal.budget_threshold": { label: "Budget threshold reached", group: "Personal Desk" },
  "business.sale_recorded": { label: "New sale recorded", group: "Business Desk" },
  "business.payment_status_changed": { label: "Transaction payment status changed", group: "Business Desk" },
  "business.expense_approved": { label: "Business expense approved", group: "Business Desk" },
  "business.low_stock": { label: "Product stock reaches minimum", group: "Business Desk" },
  "business.out_of_stock": { label: "Product becomes out of stock", group: "Business Desk" },
  "business.po_received": { label: "Purchase order received", group: "Business Desk" },
  "business.customer_created": { label: "New customer recorded", group: "Business Desk" },
  "business.followup_due": { label: "Customer follow-up due", group: "Business Desk" },
  "document.uploaded": { label: "Document uploaded", group: "Documents" },
  "document.processing_completed": { label: "Document processing completed", group: "Documents" },
  "document.approved": { label: "Document approved", group: "Documents" },
};

export const CONDITION_OPERATORS = [
  "equals",
  "not_equals",
  "gt",
  "lt",
  "gte",
  "lte",
  "contains",
  "is_empty",
  "is_not_empty",
  "date_before",
  "date_after",
] as const;
export type ConditionOperator = (typeof CONDITION_OPERATORS)[number];

export const ALLOWLISTED_CONDITION_FIELDS = [
  "amountMinor",
  "category",
  "status",
  "priority",
  "stockQuantity",
  "minStockLevel",
  "isActive",
  "trackInventory",
  "paymentStatus",
  "paymentMethod",
  "documentType",
  "dueDate",
  "title",
] as const;

export interface WorkflowCondition {
  field: string;
  operator: ConditionOperator;
  value?: string | number | boolean | null;
}

export interface ConditionConfig {
  logic: "AND" | "OR";
  conditions: WorkflowCondition[];
}

export const ACTION_TYPES = [
  // General (non-consequential)
  "general.notify",
  "general.generate_summary",
  "general.request_approval",
  "general.update_insight",
  // Personal
  "personal.create_task_draft",
  "personal.create_reminder",
  "personal.generate_summary",
  "personal.prepare_expense_review",
  // Business
  "business.create_expense_draft",
  "business.create_po_draft",
  "business.create_followup",
  "business.generate_report",
  "business.create_low_stock_alert",
  "business.generate_sales_summary",
] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

export const ACTION_REGISTRY: Record<
  ActionType,
  { label: string; description: string; requiresApproval: boolean }
> = {
  "general.notify": {
    label: "Send in-app notification",
    description: "Adds an unread notification in this workspace.",
    requiresApproval: false,
  },
  "general.generate_summary": {
    label: "Generate AI summary",
    description: "Produces a grounded summary from authorized workspace records.",
    requiresApproval: false,
  },
  "general.request_approval": {
    label: "Send to Approval Center",
    description: "Queues a proposed action awaiting explicit human approval.",
    requiresApproval: true,
  },
  "general.update_insight": {
    label: "Refresh AI insights",
    description: "Refreshes workspace insights based on latest records.",
    requiresApproval: false,
  },
  "personal.create_task_draft": {
    label: "Create task draft",
    description: "Prepares a personal task for user approval.",
    requiresApproval: true,
  },
  "personal.create_reminder": {
    label: "Create in-app reminder",
    description: "Adds a reminder in Personal Desk.",
    requiresApproval: false,
  },
  "personal.generate_summary": {
    label: "Generate personal summary",
    description: "Summarizes tasks, expenses, and budgets.",
    requiresApproval: false,
  },
  "personal.prepare_expense_review": {
    label: "Prepare expense review",
    description: "Flags a personal expense for review.",
    requiresApproval: true,
  },
  "business.create_expense_draft": {
    label: "Create expense draft",
    description: "Proposes a business expense awaiting approval.",
    requiresApproval: true,
  },
  "business.create_po_draft": {
    label: "Create purchase order draft",
    description: "Prepares a PO draft for approval — never orders automatically.",
    requiresApproval: true,
  },
  "business.create_followup": {
    label: "Create customer follow-up",
    description: "Schedules a manual follow-up reminder in CRM.",
    requiresApproval: false,
  },
  "business.generate_report": {
    label: "Generate business report",
    description: "Saves an informational business report snapshot.",
    requiresApproval: false,
  },
  "business.create_low_stock_alert": {
    label: "Create low-stock alert",
    description: "Adds an inventory alert inside Business Desk.",
    requiresApproval: false,
  },
  "business.generate_sales_summary": {
    label: "Generate sales summary",
    description: "Creates a sales summary grounded in recorded transactions.",
    requiresApproval: false,
  },
};

export interface WorkflowActionConfig {
  type: ActionType;
  title?: string;
  message?: string;
  params?: Record<string, unknown>;
}

/** Safe, non-code-executing condition evaluator supporting AND/OR logic. */
export function evaluateConditions(
  config: ConditionConfig,
  payload: Record<string, unknown>
): boolean {
  const list = config.conditions ?? [];
  if (list.length === 0) return true;

  const checkOne = (cond: WorkflowCondition): boolean => {
    if (!ALLOWLISTED_CONDITION_FIELDS.includes(cond.field as (typeof ALLOWLISTED_CONDITION_FIELDS)[number])) {
      return false;
    }
    const actual = payload[cond.field];
    const target = cond.value;
    switch (cond.operator) {
      case "equals":
        return String(actual ?? "") === String(target ?? "");
      case "not_equals":
        return String(actual ?? "") !== String(target ?? "");
      case "gt":
        return Number(actual) > Number(target);
      case "lt":
        return Number(actual) < Number(target);
      case "gte":
        return Number(actual) >= Number(target);
      case "lte":
        return Number(actual) <= Number(target);
      case "contains":
        return String(actual ?? "").toLowerCase().includes(String(target ?? "").toLowerCase());
      case "is_empty":
        return actual === null || actual === undefined || String(actual).trim() === "";
      case "is_not_empty":
        return actual !== null && actual !== undefined && String(actual).trim() !== "";
      case "date_before":
        return Boolean(actual && target && String(actual) < String(target));
      case "date_after":
        return Boolean(actual && target && String(actual) > String(target));
      default:
        return false;
    }
  };

  return config.logic === "OR" ? list.some(checkOne) : list.every(checkOne);
}

export interface AutomationTemplate {
  id: string;
  name: string;
  category: "personal" | "business" | "document";
  description: string;
  triggerType: TriggerType;
  conditions: ConditionConfig;
  actions: WorkflowActionConfig[];
}

export const AUTOMATION_TEMPLATES: AutomationTemplate[] = [
  // Personal (5)
  {
    id: "tpl-personal-daily-tasks",
    name: "Daily task summary",
    category: "personal",
    description: "Every morning, generate a summary of tasks due today and overdue items.",
    triggerType: "schedule.daily",
    conditions: { logic: "AND", conditions: [] },
    actions: [{ type: "personal.generate_summary", title: "Daily Task Summary" }, { type: "general.notify", title: "Your daily summary is ready" }],
  },
  {
    id: "tpl-personal-upcoming-reminder",
    name: "Upcoming task reminder",
    category: "personal",
    description: "Notify you when a high-priority task deadline is approaching.",
    triggerType: "personal.reminder_approaching",
    conditions: { logic: "AND", conditions: [{ field: "priority", operator: "equals", value: "high" }] },
    actions: [{ type: "general.notify", title: "High-priority task approaching" }],
  },
  {
    id: "tpl-personal-weekly-expenses",
    name: "Weekly expense summary",
    category: "personal",
    description: "Every week, summarize recorded personal expenses by category.",
    triggerType: "schedule.weekly",
    conditions: { logic: "AND", conditions: [] },
    actions: [{ type: "personal.generate_summary", title: "Weekly Expense Summary" }],
  },
  {
    id: "tpl-personal-monthly-budget",
    name: "Monthly budget review",
    category: "personal",
    description: "Remind you at month-end to review spending against your budget limits.",
    triggerType: "schedule.monthly",
    conditions: { logic: "AND", conditions: [] },
    actions: [{ type: "general.notify", title: "Monthly budget review reminder" }],
  },
  {
    id: "tpl-personal-overdue-alert",
    name: "Overdue task notification",
    category: "personal",
    description: "Send an in-app notification when a task passes its due date while incomplete.",
    triggerType: "personal.task_overdue",
    conditions: { logic: "AND", conditions: [{ field: "status", operator: "not_equals", value: "completed" }] },
    actions: [{ type: "general.notify", title: "You have an overdue task" }],
  },
  // Business (7)
  {
    id: "tpl-biz-low-stock",
    name: "Low-stock alert & reorder proposal",
    category: "business",
    description: "When stock reaches minimum level on an active tracked product, create an alert and propose a PO draft for approval.",
    triggerType: "business.low_stock",
    conditions: { logic: "AND", conditions: [{ field: "isActive", operator: "equals", value: true }, { field: "trackInventory", operator: "equals", value: true }] },
    actions: [{ type: "business.create_low_stock_alert", title: "Low stock detected" }, { type: "business.create_po_draft", title: "Draft Purchase Order for reorder" }],
  },
  {
    id: "tpl-biz-weekly-sales",
    name: "Weekly sales summary",
    category: "business",
    description: "Generate a grounded weekly sales summary from recorded transactions.",
    triggerType: "schedule.weekly",
    conditions: { logic: "AND", conditions: [] },
    actions: [{ type: "business.generate_sales_summary", title: "Weekly Sales Summary" }],
  },
  {
    id: "tpl-biz-monthly-perf",
    name: "Monthly business performance summary",
    category: "business",
    description: "Save a monthly business management report comparing sales, income, and expenses.",
    triggerType: "schedule.monthly",
    conditions: { logic: "AND", conditions: [] },
    actions: [{ type: "business.generate_report", title: "Monthly Performance Report" }],
  },
  {
    id: "tpl-biz-expense-utilities",
    name: "Utilities expense review",
    category: "business",
    description: "When a Utilities expense is approved, refresh business insights and notify you.",
    triggerType: "business.expense_approved",
    conditions: { logic: "AND", conditions: [{ field: "category", operator: "equals", value: "utilities" }] },
    actions: [{ type: "general.update_insight", title: "Refresh utilities insight" }, { type: "general.notify", title: "Utilities expense approved" }],
  },
  {
    id: "tpl-biz-customer-followup",
    name: "Customer follow-up reminder",
    category: "business",
    description: "Notify your workspace when a scheduled customer follow-up is due.",
    triggerType: "business.followup_due",
    conditions: { logic: "AND", conditions: [] },
    actions: [{ type: "general.notify", title: "Customer follow-up due today" }],
  },
  {
    id: "tpl-biz-po-prep",
    name: "Out-of-stock PO draft",
    category: "business",
    description: "Send a purchase order draft to the Approval Center whenever a product hits zero stock.",
    triggerType: "business.out_of_stock",
    conditions: { logic: "AND", conditions: [] },
    actions: [{ type: "business.create_po_draft", title: "Urgent PO Draft (Out of Stock)" }],
  },
  {
    id: "tpl-biz-daily-tx",
    name: "Daily transaction summary",
    category: "business",
    description: "At the end of each day, summarize recorded business transactions.",
    triggerType: "schedule.daily",
    conditions: { logic: "AND", conditions: [] },
    actions: [{ type: "business.generate_sales_summary", title: "Daily Transaction Summary" }],
  },
  // Documents (3)
  {
    id: "tpl-doc-review-receipts",
    name: "Review newly uploaded receipts",
    category: "document",
    description: "Add a notification whenever a new document is uploaded for review.",
    triggerType: "document.uploaded",
    conditions: { logic: "AND", conditions: [] },
    actions: [{ type: "general.notify", title: "New document ready for review" }],
  },
  {
    id: "tpl-doc-processing-done",
    name: "Notify on document processing",
    category: "document",
    description: "Send an in-app notification once OCR/AI extraction finishes.",
    triggerType: "document.processing_completed",
    conditions: { logic: "AND", conditions: [] },
    actions: [{ type: "general.notify", title: "Document extraction completed" }],
  },
  {
    id: "tpl-doc-expense-draft",
    name: "Prepare expense draft from approved doc",
    category: "document",
    description: "Queue an expense draft in the Approval Center whenever a document is approved.",
    triggerType: "document.approved",
    conditions: { logic: "AND", conditions: [] },
    actions: [{ type: "business.create_expense_draft", title: "Expense draft from approved document" }],
  },
];
