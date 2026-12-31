// Business date-range presets resolved on date strings in the user's timezone.
// All functions are pure and shared by the worker and the client.

import {
  addDaysToDateString,
  dateStringInTz,
  isValidDateString,
  monthRangeOfMonthString,
  monthStringOfDate,
  normalizeTimeZone,
  weekRangeOfDateString,
} from "@/lib/personal/timezone";
import type { BusinessDatePreset } from "./constants";

export interface ResolvedBusinessRange {
  preset: BusinessDatePreset;
  from: string;
  to: string;
  label: string;
  timezone: string;
}

export function isValidIsoDate(value: unknown): value is string {
  return typeof value === "string" && isValidDateString(value);
}

export function monthBoundsOfDate(dateStr: string): { from: string; to: string } {
  const range = monthRangeOfMonthString(monthStringOfDate(dateStr));
  return { from: range.start, to: range.end };
}

/**
 * Resolves a preset (or explicit custom from/to) to inclusive calendar dates
 * (`YYYY-MM-DD`) in the given IANA timezone. Custom ranges are validated and
 * capped so accidental 10-year scans cannot be requested.
 */
export function resolveBusinessRange(input: {
  preset?: string | null;
  from?: string | null;
  to?: string | null;
  now?: Date;
  timezone?: string | null;
}): ResolvedBusinessRange {
  const tz = normalizeTimeZone(input.timezone);
  const now = input.now ?? new Date();
  const today = dateStringInTz(now, tz);

  const rawPreset = (input.preset || "").trim();
  const from = isValidIsoDate(input.from) ? input.from : null;
  const to = isValidIsoDate(input.to) ? input.to : null;

  const preset: BusinessDatePreset =
    rawPreset === "custom" || (from && to && !rawPreset)
      ? "custom"
      : rawPreset === "today" ||
        rawPreset === "this_week" ||
        rawPreset === "this_month" ||
        rawPreset === "last_month" ||
        rawPreset === "this_year"
      ? rawPreset
      : "this_month";

  if (preset === "custom") {
    let start = from ?? today;
    let end = to ?? today;
    if (start > end) [start, end] = [end, start];
    // Cap custom windows at 366 days (inclusive) to keep aggregates bounded.
    const maxEnd = addDaysToDateString(start, 365);
    if (end > maxEnd) end = maxEnd;
    return { preset, from: start, to: end, label: `${start} – ${end}`, timezone: tz };
  }

  if (preset === "today") {
    return { preset, from: today, to: today, label: today, timezone: tz };
  }
  if (preset === "this_week") {
    const { start, end } = weekRangeOfDateString(today);
    return { preset, from: start, to: end, label: `${start} – ${end}`, timezone: tz };
  }
  if (preset === "last_month") {
    const firstOfThisMonth = `${monthStringOfDate(today)}-01`;
    const lastMonthDay = addDaysToDateString(firstOfThisMonth, -1);
    const { from: start, to: end } = monthBoundsOfDate(lastMonthDay);
    return { preset, from: start, to: end, label: `${start} – ${end}`, timezone: tz };
  }
  if (preset === "this_year") {
    const year = today.slice(0, 4);
    return { preset, from: `${year}-01-01`, to: `${year}-12-31`, label: year, timezone: tz };
  }
  const { from: start, to: end } = monthBoundsOfDate(today);
  return { preset: "this_month", from: start, to: end, label: `${start} – ${end}`, timezone: tz };
}

/** Previous period of equal calendar shape (previous month for month presets). */
export function previousBusinessRange(range: ResolvedBusinessRange): { from: string; to: string } {
  if (range.preset === "this_month" || range.preset === "last_month") {
    const dayBefore = addDaysToDateString(range.from, -1);
    const prev = monthBoundsOfDate(dayBefore);
    return { from: prev.from, to: prev.to };
  }
  if (range.preset === "this_week") {
    return {
      from: addDaysToDateString(range.from, -7),
      to: addDaysToDateString(range.to, -7),
    };
  }
  if (range.preset === "this_year") {
    const year = Number(range.from.slice(0, 4)) - 1;
    return { from: `${year}-01-01`, to: `${year}-12-31` };
  }
  if (range.preset === "today") {
    const yesterday = addDaysToDateString(range.from, -1);
    return { from: yesterday, to: yesterday };
  }
  const days = Math.max(1, daysInclusive(range.from, range.to));
  return {
    from: addDaysToDateString(range.from, -days),
    to: addDaysToDateString(range.to, -days),
  };
}

export function daysInclusive(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86_400_000) + 1;
}

/** Inclusive list of dates between from..to capped at `maxDays` (for daily series). */
export function datesBetween(from: string, to: string, maxDays = 400): string[] {
  const out: string[] = [];
  if (!isValidDateString(from) || !isValidDateString(to) || from > to) return out;
  let cur = from;
  while (cur <= to && out.length < maxDays) {
    out.push(cur);
    cur = addDaysToDateString(cur, 1);
  }
  return out;
}

export const BUSINESS_PRESET_LABELS: Record<BusinessDatePreset, string> = {
  today: "Today",
  this_week: "This week",
  this_month: "This month",
  last_month: "Last month",
  this_year: "This year",
  custom: "Custom range",
};
