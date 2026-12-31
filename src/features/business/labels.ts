// Human-friendly labels for Business Desk codes (statuses, methods, categories,
// audit actions). Every English label is passed through the translate function
// so Filipino strings live in src/lib/business/i18n.tsx.

import {
  businessExpenseCategoryLabel,
  businessIncomeCategoryLabel,
  type BusinessCustomerType,
  type BusinessPaymentMethod,
  type BusinessPaymentStatus,
} from "@/lib/business/constants";
import type { BizTranslate } from "@/lib/business/i18n";

export function paymentStatusLabel(status: string, t: BizTranslate): string {
  const map: Record<BusinessPaymentStatus, string> = {
    paid: "Paid",
    partially_paid: "Partially paid",
    unpaid: "Unpaid",
    refunded: "Refunded",
  };
  return t(map[status as BusinessPaymentStatus] ?? status);
}

export function paymentMethodLabel(method: string, t: BizTranslate): string {
  const map: Record<BusinessPaymentMethod, string> = {
    cash: "Cash",
    bank_transfer: "Bank transfer",
    ewallet: "E-wallet",
    card: "Card",
    other: "Other",
  };
  return t(map[method as BusinessPaymentMethod] ?? method);
}

export function customerTypeLabel(type: string, t: BizTranslate): string {
  const map: Record<BusinessCustomerType, string> = {
    individual: "Individual",
    business: "Business",
    other: "Other",
  };
  return t(map[type as BusinessCustomerType] ?? type);
}

export function incomeCategoryLabel(category: string, t: BizTranslate): string {
  return t(businessIncomeCategoryLabel(category));
}

export function expenseCategoryLabel(category: string, t: BizTranslate): string {
  return t(businessExpenseCategoryLabel(category));
}

export function roleLabel(role: string, t: BizTranslate): string {
  const map: Record<string, string> = { owner: "Owner", admin: "Admin", member: "Member" };
  return t(map[role] ?? role);
}

const ACTION_LABELS: Record<string, string> = {
  "customer.created": "Added customer {name}",
  "customer.updated": "Updated customer {name}",
  "customer.archived": "Archived customer {name}",
  "customer.restored": "Restored customer {name}",
  "product.created": "Added product {name}",
  "product.updated": "Updated product {name}",
  "product.archived": "Archived product {name}",
  "product.restored": "Restored product {name}",
  "service.created": "Added service {name}",
  "service.updated": "Updated service {name}",
  "service.archived": "Archived service {name}",
  "service.restored": "Restored service {name}",
  "transaction.created": "Recorded sale {reference}",
  "transaction.updated": "Edited sale {reference}",
  "transaction.refunded": "Recorded refund on {reference}",
  "income.created": "Added income {description}",
  "income.updated": "Updated income {description}",
  "income.deleted": "Deleted income record {description}",
  "expense.created": "Added expense {title}",
  "expense.updated": "Updated expense {title}",
  "expense.archived": "Archived expense {title}",
  "expense.restored": "Restored expense {title}",
  "proposal.created": "Drafted action: {summary}",
  "proposal.approved": "Approved draft: {summary}",
  "proposal.cancelled": "Rejected draft: {summary}",
  "proposal.failed": "Draft failed: {summary}",
  "settings.updated": "Updated business settings",
};

export function activityText(
  action: string,
  metadata: Record<string, unknown> | null | undefined,
  t: BizTranslate
): string {
  const template = ACTION_LABELS[action];
  const meta = metadata ?? {};
  if (!template) return action;
  const vars: Record<string, string> = {};
  for (const key of ["name", "reference", "description", "title", "summary"]) {
    const v = meta[key];
    vars[key] = typeof v === "string" && v ? v : "—";
  }
  const english = template.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? "—");
  return t(english);
}
