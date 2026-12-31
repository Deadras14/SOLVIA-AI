// IANA timezone utilities built on Intl (available in Cloudflare Workers and browsers).
// All stored timestamps are UTC ISO-8601 strings; calendar dates are local
// "YYYY-MM-DD" strings in the user's timezone (default Asia/Manila).

import { DEFAULT_TIMEZONE } from "./constants";

export interface ZonedDateParts {
  year: number;
  month: number; // 1–12
  day: number; // 1–31
  hour: number; // 0–23
  minute: number;
  second: number;
  /** 0 = Sunday … 6 = Saturday */
  weekday: number;
}

export interface WallTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second?: number;
}

export function isValidTimeZone(tz: string | null | undefined): tz is string {
  if (!tz || typeof tz !== "string" || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimeZone(tz: string | null | undefined, fallback = DEFAULT_TIMEZONE): string {
  return isValidTimeZone(tz) ? tz : fallback;
}

const partsFormatters = new Map<string, Intl.DateTimeFormat>();

function getPartsFormatter(tz: string): Intl.DateTimeFormat {
  let fmt = partsFormatters.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    partsFormatters.set(tz, fmt);
  }
  return fmt;
}

/** Returns the wall-clock date/time of an instant in the given timezone. */
export function getZonedParts(date: Date, tz: string): ZonedDateParts {
  const safeTz = normalizeTimeZone(tz);
  const parts = getPartsFormatter(safeTz).formatToParts(date);
  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = Number(p.value);
  }
  const year = map.year;
  const month = map.month;
  const day = map.day;
  const hour = map.hour % 24;
  const minute = map.minute;
  const second = map.second;
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return { year, month, day, hour, minute, second, weekday };
}

/** Offset in ms such that: localWallClockAsUtc = instantUtc + offset. */
export function getTimeZoneOffsetMs(tz: string, date: Date): number {
  const p = getZonedParts(date, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const truncated = Math.floor(date.getTime() / 1000) * 1000;
  return asUtc - truncated;
}

/**
 * Converts a wall-clock time in `tz` to the corresponding UTC instant.
 * Handles DST offsets by iterating the offset lookup (spring-forward gap times
 * normalize to the next valid wall time; fall-back ambiguous times resolve to
 * the earlier offset deterministically).
 */
export function zonedTimeToUtc(wall: WallTime, tz: string): Date {
  const safeTz = normalizeTimeZone(tz);
  const target = Date.UTC(
    wall.year,
    wall.month - 1,
    wall.day,
    wall.hour,
    wall.minute,
    wall.second ?? 0
  );
  let offset = getTimeZoneOffsetMs(safeTz, new Date(target));
  let utc = target - offset;
  for (let i = 0; i < 3; i += 1) {
    const nextOffset = getTimeZoneOffsetMs(safeTz, new Date(utc));
    if (nextOffset === offset) break;
    offset = nextOffset;
    utc = target - offset;
  }
  return new Date(utc);
}

export function isValidDateString(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidMonthString(value: string | null | undefined): value is string {
  return !!value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function isValidTimeString(value: string | null | undefined): value is string {
  return !!value && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/** "YYYY-MM-DD" of the instant in tz. */
export function dateStringInTz(date: Date, tz: string): string {
  const p = getZonedParts(date, tz);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

export function timeStringInTz(date: Date, tz: string): string {
  const p = getZonedParts(date, tz);
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

export function todayInTz(tz: string, now: Date = new Date()): string {
  return dateStringInTz(now, tz);
}

/** Pure calendar arithmetic on "YYYY-MM-DD" strings (no timezone drift). */
export function addDaysToDateString(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(
    dt.getUTCDate()
  ).padStart(2, "0")}`;
}

export function addMonthsToDateString(dateStr: string, months: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const lastDay = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  const nd = Math.min(d, lastDay);
  return `${ny}-${String(nm).padStart(2, "0")}-${String(nd).padStart(2, "0")}`;
}

export function weekdayOfDateString(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function daysBetweenDateStrings(from: string, to: string): number {
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  return Math.round(
    (Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000
  );
}

/** First instant of the local day, as ISO UTC. */
export function startOfDayUtcIso(dateStr: string, tz: string): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  return zonedTimeToUtc({ year, month, day, hour: 0, minute: 0, second: 0 }, tz).toISOString();
}

/** First instant of the NEXT local day (exclusive end), as ISO UTC. */
export function endOfDayExclusiveUtcIso(dateStr: string, tz: string): string {
  return startOfDayUtcIso(addDaysToDateString(dateStr, 1), tz);
}

/** Combines a local date + time in tz into an ISO UTC instant. */
export function localDateTimeToUtcIso(dateStr: string, timeStr: string, tz: string): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  const [hour, minute] = timeStr.split(":").map(Number);
  return zonedTimeToUtc({ year, month, day, hour, minute, second: 0 }, tz).toISOString();
}

/** ISO UTC → "YYYY-MM-DDTHH:mm" wall time in tz (for datetime-local inputs). */
export function isoToLocalDateTimeInput(iso: string, tz: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${dateStringInTz(d, tz)}T${timeStringInTz(d, tz)}`;
}

/** Parses "YYYY-MM-DDTHH:mm" (optionally with seconds) as wall time in tz → ISO UTC. */
export function localInputToUtcIso(local: string, tz: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2})?$/.exec(local.trim());
  if (!m) return null;
  const [, dateStr, timeStr] = m;
  if (!isValidDateString(dateStr) || !isValidTimeString(timeStr)) return null;
  return localDateTimeToUtcIso(dateStr, timeStr, tz);
}

/** Monday-based week containing dateStr: [monday, sunday]. */
export function weekRangeOfDateString(dateStr: string): { start: string; end: string } {
  const weekday = weekdayOfDateString(dateStr); // 0 Sun … 6 Sat
  const offset = (weekday + 6) % 7;
  const start = addDaysToDateString(dateStr, -offset);
  return { start, end: addDaysToDateString(start, 6) };
}

/** Calendar month range for "YYYY-MM". */
export function monthRangeOfMonthString(monthStr: string): { start: string; end: string } {
  const [y, m] = monthStr.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    start: `${monthStr}-01`,
    end: `${monthStr}-${String(lastDay).padStart(2, "0")}`,
  };
}

/** "YYYY-MM" of a "YYYY-MM-DD" date. */
export function monthStringOfDate(dateStr: string): string {
  return dateStr.slice(0, 7);
}

/** Calendar grid for a month view: 42 local dates starting Monday. */
export function buildMonthGrid(monthStr: string): string[] {
  const { start } = monthRangeOfMonthString(monthStr);
  const weekday = weekdayOfDateString(start);
  const gridStart = addDaysToDateString(start, -((weekday + 6) % 7));
  return Array.from({ length: 42 }, (_, i) => addDaysToDateString(gridStart, i));
}

/** ISO weekday (1 = Monday … 7 = Sunday) of a local date string. */
export function isoWeekdayOfDateString(dateStr: string): number {
  const wd = weekdayOfDateString(dateStr);
  return wd === 0 ? 7 : wd;
}

export function formatDateFriendly(dateStr: string, locale = "en-PH"): string {
  if (!isValidDateString(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split("-").map(Number);
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: "UTC",
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(new Date(Date.UTC(y, m - 1, d, 12)));
  } catch {
    return dateStr;
  }
}

export function formatDateTimeInTz(iso: string, tz: string, locale = "en-PH"): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: normalizeTimeZone(tz),
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(d);
  } catch {
    return iso;
  }
}

export function formatTimeInTz(iso: string, tz: string, locale = "en-PH"): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: normalizeTimeZone(tz),
      hour: "numeric",
      minute: "2-digit",
    }).format(d);
  } catch {
    return iso;
  }
}
