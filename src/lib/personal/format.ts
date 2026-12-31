// Display formatting helpers for the Personal Desk UI (no money math here —
// all amounts stay integer minor units; see `money.ts`).

import { formatMinor } from "@/lib/personal/money";
import type { RepeatRule } from "@/lib/personal/constants";
import {
  addDaysToDateString,
  dateStringInTz,
  formatDateFriendly,
  formatDateTimeInTz,
  formatTimeInTz,
  isValidDateString,
  timeStringInTz,
} from "@/lib/personal/timezone";
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from "@/lib/personal/constants";

export type UiLanguage = "en" | "fil" | "taglish";

export function localeFor(language: string): string {
  if (language === "fil") return "fil-PH";
  return "en-PH";
}

export function formatMoney(minor: number, currency = "PHP"): string {
  return formatMinor(minor, currency);
}

export function formatDate(dateStr: string, language: string = "en"): string {
  return formatDateFriendly(dateStr, localeFor(language));
}

export function formatDateShort(dateStr: string): string {
  if (!isValidDateString(dateStr)) return dateStr;
  const [, m, d] = dateStr.split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[m - 1]} ${d}`;
}

export function formatDateTime(iso: string | null | undefined, tz: string, language = "en"): string {
  if (!iso) return "";
  return formatDateTimeInTz(iso, tz, localeFor(language));
}

export function formatTime(iso: string | null | undefined, tz: string, language = "en"): string {
  if (!iso) return "";
  return formatTimeInTz(iso, tz, localeFor(language));
}

/** `YYYY-MM-DD` of an instant in the given timezone (for `<input type="date">`). */
export function dateInputValue(iso: string | null | undefined, tz: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return dateStringInTz(d, tz);
}

/** `HH:mm` of an instant in the given timezone (for `<input type="time">`). */
export function timeInputValue(iso: string | null | undefined, tz: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return timeStringInTz(d, tz).slice(0, 5);
}

/** Combines a date input + time input into a local `YYYY-MM-DDTHH:mm` value. */
export function combineLocal(date: string, time: string, fallbackTime = "09:00"): string {
  if (!date) return "";
  return `${date}T${time || fallbackTime}`;
}

/** Human day heading like "Today · Thu, Dec 31" (uses the viewer's language). */
export function dayHeading(
  dateStr: string,
  todayStr: string,
  language: string,
  labels: { today: string; tomorrow: string; yesterday: string }
): string {
  let prefix = "";
  if (dateStr === todayStr) prefix = labels.today;
  else if (dateStr === addDaysToDateString(todayStr, 1)) prefix = labels.tomorrow;
  else if (dateStr === addDaysToDateString(todayStr, -1)) prefix = labels.yesterday;
  const friendly = formatDate(dateStr, language);
  return prefix ? `${prefix} · ${friendly}` : friendly;
}

export function monthLabel(monthStr: string, language = "en"): string {
  const [y, m] = monthStr.split("-").map(Number);
  if (!y || !m) return monthStr;
  try {
    return new Intl.DateTimeFormat(localeFor(language), {
      timeZone: "UTC",
      year: "numeric",
      month: "long",
    }).format(new Date(Date.UTC(y, m - 1, 15)));
  } catch {
    return monthStr;
  }
}

export function shortMonthLabel(monthStr: string): string {
  const [y, m] = monthStr.split("-").map(Number);
  if (!y || !m) return monthStr;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[m - 1]} ${String(y).slice(2)}`;
}

export function addMonthsToMonthString(monthStr: string, delta: number): string {
  const [y, m] = monthStr.split("-").map(Number);
  const total = y * 12 + (m - 1) + delta;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${String(nm).padStart(2, "0")}`;
}

export function paymentMethodLabel(method: string | null | undefined): string {
  if (!method) return PAYMENT_METHOD_LABELS.other;
  return PAYMENT_METHOD_LABELS[method as PaymentMethod] ?? method;
}

export function repeatRuleLabel(rule: RepeatRule | null | undefined): string {
  const r = rule ?? { frequency: "none" as const };
  const unitWord = (u?: string) => (u === "week" ? "weeks" : u === "month" ? "months" : "days");
  switch (r.frequency) {
    case "daily":
      return "Every day";
    case "weekly":
      return "Every week";
    case "monthly":
      return "Every month";
    case "custom": {
      const n = r.interval ?? 1;
      return `Every ${n} ${unitWord(r.unit)}`;
    }
    default:
      return "Does not repeat";
  }
}

export function humanizeCode(code: string | null | undefined): string {
  if (!code) return "";
  return code
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Honest, readable explanations for delivery ledger error/status codes. */
export function deliveryReasonLabel(code: string | null | undefined): string {
  if (!code) return "";
  switch (code) {
    case "browser_notifications_require_client_permission":
      return "Skipped — browser notifications need the open app's permission (no push service connected).";
    case "email_provider_not_configured":
      return "Skipped — email provider is not configured on this deployment.";
    case "queue_send_failed":
      return "Failed to enqueue — will retry on a later scheduled tick.";
    case "reminder_queue_binding_missing":
      return "Failed — reminder queue binding is missing on this deployment.";
    case "no_channels_enabled":
      return "Skipped — all notification channels are turned off.";
    default:
      return humanizeCode(code);
  }
}

/** Best-effort title for a personal document category id. */
export function documentTypeLabel(type: string | null | undefined): string {
  if (!type) return "Document";
  const map: Record<string, string> = {
    bill: "Bill",
    receipt: "Receipt",
    invoice: "Invoice",
    bank_statement: "Bank statement",
    government_id: "Government ID",
    medical_record: "Medical record",
    general_document: "Document",
  };
  return map[type] ?? humanizeCode(type);
}

export function toolLabel(toolName: string): string {
  switch (toolName) {
    case "create_personal_task":
      return "Create task";
    case "create_personal_expense":
      return "Record expense";
    case "create_personal_reminder":
      return "Create reminder";
    default:
      return humanizeCode(toolName);
  }
}
