// Recurring reminder calculations. Occurrences preserve the user's local
// wall-clock time in the reminder's IANA timezone (so 9:00 AM Asia/Manila stays
// 9:00 AM and DST-observing zones stay at the same local hour across changes).

import { z } from "zod";
import type { RepeatRule } from "./constants";
import {
  addDaysToDateString,
  addMonthsToDateString,
  dateStringInTz,
  getZonedParts,
  normalizeTimeZone,
  timeStringInTz,
  zonedTimeToUtc,
} from "./timezone";

export const repeatRuleSchema = z
  .object({
    frequency: z.enum(["none", "daily", "weekly", "monthly", "custom"]),
    interval: z.number().int().min(1).max(365).optional(),
    unit: z.enum(["day", "week", "month"]).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.frequency === "custom") {
      if (!val.interval) {
        ctx.addIssue({ code: "custom", message: "Custom repeat requires an interval." });
      }
      if (!val.unit) {
        ctx.addIssue({ code: "custom", message: "Custom repeat requires a unit (day, week, month)." });
      }
      if (val.unit === "month" && val.interval && val.interval > 12) {
        ctx.addIssue({ code: "custom", message: "Monthly custom intervals are limited to 12." });
      }
    }
  });

export function parseRepeatRuleJson(json: string | null | undefined): RepeatRule {
  if (!json) return { frequency: "none" };
  try {
    const parsed = repeatRuleSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : { frequency: "none" };
  } catch {
    return { frequency: "none" };
  }
}

export function serializeRepeatRule(rule: RepeatRule | undefined | null): string {
  if (!rule || rule.frequency === "none") return JSON.stringify({ frequency: "none" });
  const parsed = repeatRuleSchema.safeParse(rule);
  if (!parsed.success) return JSON.stringify({ frequency: "none" });
  return JSON.stringify(parsed.data);
}

export function isRecurring(rule: RepeatRule): boolean {
  return rule.frequency !== "none";
}

export function describeRepeatRule(rule: RepeatRule): string {
  switch (rule.frequency) {
    case "daily":
      return "Every day";
    case "weekly":
      return "Every week";
    case "monthly":
      return "Every month";
    case "custom": {
      const n = rule.interval ?? 1;
      const unit = rule.unit ?? "day";
      return `Every ${n} ${unit}${n === 1 ? "" : "s"}`;
    }
    default:
      return "Never";
  }
}

/**
 * Computes the next occurrence after `fromIso`, preserving the local time-of-day
 * in `tz`. Month-end dates are clamped (Jan 31 → Feb 28/29 → Mar 31 uses the
 * original day-of-month when stepping from the occurrence itself).
 */
export function nextOccurrenceIso(fromIso: string, rule: RepeatRule, tz: string): string | null {
  if (!isRecurring(rule)) return null;
  const safeTz = normalizeTimeZone(tz);
  const from = new Date(fromIso);
  if (Number.isNaN(from.getTime())) return null;

  const localDate = dateStringInTz(from, safeTz);
  const localTime = timeStringInTz(from, safeTz);
  const [hour, minute] = localTime.split(":").map(Number);

  let nextDate: string;
  switch (rule.frequency) {
    case "daily":
      nextDate = addDaysToDateString(localDate, 1);
      break;
    case "weekly":
      nextDate = addDaysToDateString(localDate, 7);
      break;
    case "monthly":
      nextDate = addMonthsToDateString(localDate, 1);
      break;
    case "custom": {
      const n = Math.max(1, rule.interval ?? 1);
      if (rule.unit === "week") nextDate = addDaysToDateString(localDate, 7 * n);
      else if (rule.unit === "month") nextDate = addMonthsToDateString(localDate, n);
      else nextDate = addDaysToDateString(localDate, n);
      break;
    }
    default:
      return null;
  }

  const [year, month, day] = nextDate.split("-").map(Number);
  return zonedTimeToUtc({ year, month, day, hour, minute, second: 0 }, safeTz).toISOString();
}

/** Returns the next `count` occurrences starting after `fromIso`. */
export function upcomingOccurrences(fromIso: string, rule: RepeatRule, tz: string, count = 5): string[] {
  const out: string[] = [];
  let cursor = fromIso;
  for (let i = 0; i < count; i += 1) {
    const next = nextOccurrenceIso(cursor, rule, tz);
    if (!next) break;
    out.push(next);
    cursor = next;
  }
  return out;
}

/** Human description of a UTC instant's wall time in tz (used in tests/debug). */
export function wallClockOf(iso: string, tz: string): string {
  const d = new Date(iso);
  const p = getZonedParts(d, tz);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")} ${String(
    p.hour
  ).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}
