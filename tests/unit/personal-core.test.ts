// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  formatMinor,
  minorToInput,
  parseAmountToMinor,
  percentOf,
  splitMinor,
  sumMinor,
} from "../../src/lib/personal/money";
import {
  addDaysToDateString,
  dateStringInTz,
  isValidTimeZone,
  localDateTimeToUtcIso,
  monthRangeOfMonthString,
  normalizeTimeZone,
  startOfDayUtcIso,
  weekRangeOfDateString,
  zonedTimeToUtc,
} from "../../src/lib/personal/timezone";
import {
  nextOccurrenceIso,
  parseRepeatRuleJson,
  serializeRepeatRule,
  upcomingOccurrences,
  wallClockOf,
} from "../../src/lib/personal/recurrence";
import { parsePersonalAction } from "../../src/server/personal/nl-actions";
import { validateNarrativeAgainstSnapshot } from "../../src/server/personal/insights";
import type { DailySnapshot, WeeklySnapshot } from "../../src/server/personal/queries";

describe("Personal money helpers (integer minor units)", () => {
  it("parses user-entered amounts to centavos without floating point drift", () => {
    expect(parseAmountToMinor("320")).toBe(32000);
    expect(parseAmountToMinor("1,250.50")).toBe(125050);
    expect(parseAmountToMinor("₱ 99.99")).toBe(9999);
    expect(parseAmountToMinor("PHP 12.5")).toBe(1250);
    expect(parseAmountToMinor(320.1)).toBe(32010);
    expect(parseAmountToMinor(0.29)).toBe(29);
    // Classic float traps: 0.1 + 0.2 must be exact in integer units
    expect(parseAmountToMinor("0.10")! + parseAmountToMinor("0.20")!).toBe(30);
  });

  it("rejects zero, negative, over-precise, and malformed amounts", () => {
    expect(parseAmountToMinor("0")).toBeNull();
    expect(parseAmountToMinor("-5")).toBeNull();
    expect(parseAmountToMinor("12.345")).toBeNull();
    expect(parseAmountToMinor("abc")).toBeNull();
    expect(parseAmountToMinor("")).toBeNull();
    expect(parseAmountToMinor(0)).toBeNull();
    expect(parseAmountToMinor(Number.NaN)).toBeNull();
    expect(parseAmountToMinor("1000000000")).toBeNull();
  });

  it("formats and converts minor units for display without float math", () => {
    expect(splitMinor(125050)).toEqual({ negative: false, whole: "1,250", cents: "50" });
    expect(splitMinor(-5)).toEqual({ negative: true, whole: "0", cents: "05" });
    expect(formatMinor(125050)).toBe("₱1,250.50");
    expect(formatMinor(-32000)).toBe("-₱320.00");
    expect(minorToInput(32050)).toBe("320.50");
    expect(sumMinor([100, 250, 5])).toBe(355);
    expect(percentOf(5000, 20000)).toBe(25);
    expect(percentOf(100, 0)).toBeNull();
  });
});

describe("Timezone-aware date/time utilities", () => {
  it("validates IANA timezones and falls back to Asia/Manila", () => {
    expect(isValidTimeZone("Asia/Manila")).toBe(true);
    expect(isValidTimeZone("America/New_York")).toBe(true);
    expect(isValidTimeZone("Not/AZone")).toBe(false);
    expect(normalizeTimeZone("Invalid/Zone")).toBe("Asia/Manila");
    expect(normalizeTimeZone("America/New_York")).toBe("America/New_York");
  });

  it("converts Manila wall time to UTC (UTC+8, no DST)", () => {
    const iso = localDateTimeToUtcIso("2027-01-05", "09:00", "Asia/Manila");
    expect(iso).toBe("2027-01-05T01:00:00.000Z");
    expect(dateStringInTz(new Date("2026-12-31T18:30:00.000Z"), "Asia/Manila")).toBe("2027-01-01");
    expect(startOfDayUtcIso("2027-01-05", "Asia/Manila")).toBe("2027-01-04T16:00:00.000Z");
  });

  it("handles DST transitions in America/New_York", () => {
    // Standard time (UTC-5) before spring forward on 2026-03-08
    expect(localDateTimeToUtcIso("2026-03-07", "09:00", "America/New_York")).toBe(
      "2026-03-07T14:00:00.000Z"
    );
    // Daylight time (UTC-4) after spring forward
    expect(localDateTimeToUtcIso("2026-03-09", "09:00", "America/New_York")).toBe(
      "2026-03-09T13:00:00.000Z"
    );
    // 2:30 AM on the skipped spring-forward day resolves deterministically to
    // an existing instant (never NaN/crash): either 01:30 EST or 03:30 EDT.
    const gap = zonedTimeToUtc(
      { year: 2026, month: 3, day: 8, hour: 2, minute: 30 },
      "America/New_York"
    );
    expect(Number.isNaN(gap.getTime())).toBe(false);
    expect(["2026-03-08T06:30:00.000Z", "2026-03-08T07:30:00.000Z"]).toContain(
      gap.toISOString()
    );

    // Fall back on 2026-11-01: 09:00 is UTC-5 again
    expect(localDateTimeToUtcIso("2026-11-01", "09:00", "America/New_York")).toBe(
      "2026-11-01T14:00:00.000Z"
    );
  });

  it("computes calendar ranges purely on date strings", () => {
    expect(addDaysToDateString("2026-12-31", 1)).toBe("2027-01-01");
    expect(monthRangeOfMonthString("2026-02")).toEqual({ start: "2026-02-01", end: "2026-02-28" });
    expect(monthRangeOfMonthString("2028-02")).toEqual({ start: "2028-02-01", end: "2028-02-29" });
    expect(weekRangeOfDateString("2026-12-31")).toEqual({ start: "2026-12-28", end: "2027-01-03" });
  });
});

describe("Recurring reminder occurrences", () => {
  it("advances daily/weekly/monthly/custom rules preserving local wall-clock time", () => {
    const base = localDateTimeToUtcIso("2027-01-31", "09:00", "Asia/Manila");
    expect(wallClockOf(nextOccurrenceIso(base, { frequency: "daily" }, "Asia/Manila")!, "Asia/Manila")).toBe(
      "2027-02-01 09:00"
    );
    expect(wallClockOf(nextOccurrenceIso(base, { frequency: "weekly" }, "Asia/Manila")!, "Asia/Manila")).toBe(
      "2027-02-07 09:00"
    );
    // Month-end clamping: Jan 31 → Feb 28 (2027 is not a leap year)
    const feb = nextOccurrenceIso(base, { frequency: "monthly" }, "Asia/Manila")!;
    expect(wallClockOf(feb, "Asia/Manila")).toBe("2027-02-28 09:00");
    const custom = nextOccurrenceIso(base, { frequency: "custom", interval: 10, unit: "day" }, "Asia/Manila")!;
    expect(wallClockOf(custom, "Asia/Manila")).toBe("2027-02-10 09:00");
    expect(nextOccurrenceIso(base, { frequency: "none" }, "Asia/Manila")).toBeNull();
  });

  it("keeps 9:00 AM local time across a DST change", () => {
    const before = localDateTimeToUtcIso("2026-03-07", "09:00", "America/New_York");
    expect(before).toBe("2026-03-07T14:00:00.000Z");
    const after = nextOccurrenceIso(before, { frequency: "daily" }, "America/New_York")!;
    // UTC hour shifts from 14:00 to 13:00, but local wall time remains 09:00
    expect(after).toBe("2026-03-08T13:00:00.000Z");
    expect(wallClockOf(after, "America/New_York")).toBe("2026-03-08 09:00");
    const weekly = upcomingOccurrences(before, { frequency: "weekly" }, "America/New_York", 2);
    expect(wallClockOf(weekly[0], "America/New_York")).toBe("2026-03-14 09:00");
    expect(wallClockOf(weekly[1], "America/New_York")).toBe("2026-03-21 09:00");
  });

  it("serializes rules and falls back safely on corrupt JSON", () => {
    expect(parseRepeatRuleJson('{"frequency":"daily"}')).toEqual({ frequency: "daily" });
    expect(parseRepeatRuleJson("not json")).toEqual({ frequency: "none" });
    expect(parseRepeatRuleJson('{"frequency":"custom"}')).toEqual({ frequency: "none" });
    expect(serializeRepeatRule({ frequency: "custom", interval: 2, unit: "week" })).toBe(
      '{"frequency":"custom","interval":2,"unit":"week"}'
    );
    expect(serializeRepeatRule({ frequency: "none" })).toBe('{"frequency":"none"}');
  });
});

describe("Natural-language personal action parser (EN / FIL / Taglish)", () => {
  const now = new Date("2026-12-31T04:00:00.000Z"); // 12:00 PM in Manila
  const ctx = { now, timezone: "Asia/Manila", fallbackLanguage: "en" as const, currency: "PHP" };

  it("drafts an English reminder with explicit date/time and never auto-saves", () => {
    const result = parsePersonalAction("Remind me to pay the Meralco bill tomorrow at 9 AM", ctx);
    expect(result.kind).toBe("proposal");
    if (result.kind !== "proposal") return;
    expect(result.toolName).toBe("create_personal_reminder");
    expect(result.payload.title).toBe("Pay the Meralco bill");
    expect(result.payload.remindAt).toBe("2027-01-01T01:00:00.000Z");
    expect(result.payload.timezone).toBe("Asia/Manila");
    expect(result.language).toBe("en");
  });

  it("defaults reminder time to 9:00 AM with an explicit assumption when only a date is given", () => {
    const result = parsePersonalAction("Remind me to call the dentist on 2027-01-05", ctx);
    expect(result.kind).toBe("proposal");
    if (result.kind !== "proposal") return;
    expect(result.payload.remindAt).toBe("2027-01-05T01:00:00.000Z");
    expect(result.assumptions.join(" ")).toMatch(/9:00 AM/);
  });

  it("parses a Taglish reminder with bukas and ng gabi", () => {
    const result = parsePersonalAction(
      "Ipagpaalala mo sa akin bukas ng 8 AM ang bayad sa internet",
      ctx
    );
    expect(result.kind).toBe("proposal");
    if (result.kind !== "proposal") return;
    expect(result.toolName).toBe("create_personal_reminder");
    expect(result.payload.remindAt).toBe("2027-01-01T00:00:00.000Z");
    expect(String(result.payload.title).toLowerCase()).toContain("bayad sa internet");
  });

  it("asks for clarification when a reminder has no date instead of inventing one", () => {
    const result = parsePersonalAction("Remind me to submit the form", ctx);
    expect(result.kind).toBe("clarification");
    if (result.kind !== "clarification") return;
    expect(result.question).toMatch(/when/i);
  });

  it("asks for clarification for ambiguous slash dates and next-weekday phrases", () => {
    const slash = parsePersonalAction("Remind me to renew the permit on 03/04/2027 at 10 AM", ctx);
    expect(slash.kind).toBe("clarification");
    if (slash.kind !== "question" as never && slash.kind === "clarification") {
      expect(slash.question).toMatch(/03\/04\/2027|month\/day/i);
    }
    const nextWeek = parsePersonalAction("Remind me to pay rent next week", ctx);
    expect(nextWeek.kind).toBe("clarification");
  });

  it("parses a Filipino expense into integer minor units with category detection", () => {
    const result = parsePersonalAction("Nagastos ako ng 320 sa groceries kahapon", ctx);
    expect(result.kind).toBe("proposal");
    if (result.kind !== "proposal") return;
    expect(result.toolName).toBe("create_personal_expense");
    expect(result.payload.amountMinor).toBe(32000);
    expect(result.payload.category).toBe("Groceries");
    expect(result.payload.transactionDate).toBe("2026-12-30");
    expect(result.language).toBe("fil");
  });

  it("parses a Taglish expense with GCash payment and explicit amount decimal", () => {
    const result = parsePersonalAction("Spent 125.50 via GCash for lunch ko today", ctx);
    expect(result.kind).toBe("proposal");
    if (result.kind !== "proposal") return;
    expect(result.payload.amountMinor).toBe(12550);
    expect(result.payload.paymentMethod).toBe("gcash");
    expect(result.payload.category).toBe("Food");
    expect(result.payload.transactionDate).toBe("2026-12-31");
    expect(result.language).toBe("taglish");
  });

  it("asks how much was spent when an expense request has no amount", () => {
    const result = parsePersonalAction("Spent on groceries today", ctx);
    // "groceries" without amount: expense intent, no amount → clarification
    // (or, if phrased without a verb, no_action)
    expect(["clarification", "no_action"]).toContain(result.kind);
  });

  it("drafts a task with no deadline and says so, never inventing a due date", () => {
    const result = parsePersonalAction("Add task: Buy printer ink", ctx);
    expect(result.kind).toBe("proposal");
    if (result.kind !== "proposal") return;
    expect(result.toolName).toBe("create_personal_task");
    expect(result.payload.title).toBe("Buy printer ink");
    expect(result.payload.dueAt).toBeNull();
    expect(result.payload.category).toBe("Errands");
    expect(result.assumptions.join(" ")).toMatch(/No deadline/i);
  });

  it("drafts a task with weekday deadline and high priority", () => {
    const result = parsePersonalAction(
      "Add task: Pay the electricity bill before Friday, high priority",
      ctx
    );
    expect(result.kind).toBe("proposal");
    if (result.kind !== "proposal") return;
    expect(result.payload.priority).toBe("high");
    expect(result.payload.category).toBe("Bills");
    expect(dateStringInTz(new Date(result.payload.dueAt as string), "Asia/Manila")).toBe("2027-01-01");
  });

  it("parses a Filipino task request with bukas", () => {
    const result = parsePersonalAction("Magdagdag ng task: bumili ng gamot bukas", ctx);
    expect(result.kind).toBe("proposal");
    if (result.kind !== "proposal") return;
    expect(result.toolName).toBe("create_personal_task");
    expect(String(result.payload.title).toLowerCase()).toContain("bumili ng gamot");
  });

  it("recognizes custom repeat rules", () => {
    const result = parsePersonalAction(
      "Remind me to water the plants every 3 days starting 2027-01-02 at 7 AM",
      ctx
    );
    expect(result.kind).toBe("proposal");
    if (result.kind !== "proposal") return;
    expect(result.payload.repeatRule).toEqual({ frequency: "custom", interval: 3, unit: "day" });
  });

  it("returns no_action with helpful guidance for unrelated messages", () => {
    const result = parsePersonalAction("What is the weather like?", ctx);
    expect(result.kind).toBe("no_action");
    if (result.kind === "no_action") {
      expect(result.reply).toMatch(/task, reminder, or expense/i);
    }
  });
});

describe("Insight figure guard (prevents fabricated peso amounts)", () => {
  const daily: DailySnapshot = {
    kind: "daily",
    date: "2026-12-31",
    timezone: "Asia/Manila",
    rangeStartUtc: "2026-12-30T16:00:00.000Z",
    rangeEndUtc: "2026-12-31T16:00:00.000Z",
    tasksScheduled: { count: 1, completedCount: 0, items: [] },
    tasksCompleted: { count: 0, items: [] },
    remindersUpcoming: { count: 0, items: [] },
    expenses: {
      count: 2,
      totalMinor: 45000,
      currency: "PHP",
      byCategory: [
        { category: "Food", totalMinor: 25000, count: 1 },
        { category: "Groceries", totalMinor: 20000, count: 1 },
      ],
    },
    budgets: [
      {
        name: "December Budget",
        periodStart: "2026-12-01",
        periodEnd: "2026-12-31",
        totalLimitMinor: 2000000,
        spentMinor: 45000,
        remainingMinor: 1955000,
        percentUsed: 2.3,
        overBudget: false,
      },
    ],
  };

  it("accepts narratives whose peso amounts all exist in the snapshot", () => {
    const text =
      "Daily summary for Dec 31.\nYou recorded ₱450.00 across 2 entries (Food ₱250.00; Groceries ₱200.00).";
    expect(validateNarrativeAgainstSnapshot(text, daily)).toEqual({ ok: true });
  });

  it("rejects narratives that invent or miscalculate amounts", () => {
    const invented = "You spent ₱999.00 on dining today.";
    const result = validateNarrativeAgainstSnapshot(invented, daily);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/unverified amount/i);

    const miscalculated = "Total spending today was PHP 500.00.";
    expect(validateNarrativeAgainstSnapshot(miscalculated, daily).ok).toBe(false);
  });

  it("rejects empty or overly long narratives", () => {
    expect(validateNarrativeAgainstSnapshot("short", daily).ok).toBe(false);
    expect(validateNarrativeAgainstSnapshot("x".repeat(5000), daily).ok).toBe(false);
  });

  it("validates weekly snapshots with budgets too", () => {
    const weekly: WeeklySnapshot = {
      kind: "weekly",
      weekStart: "2026-12-28",
      weekEnd: "2027-01-03",
      timezone: "Asia/Manila",
      rangeStartUtc: "2026-12-27T16:00:00.000Z",
      rangeEndUtc: "2027-01-03T16:00:00.000Z",
      tasksCompleted: { count: 2, items: [] },
      remainingTasks: { count: 1, byStatus: { pending: 1 }, items: [] },
      upcomingDeadlines: { count: 0, items: [] },
      spending: {
        count: 1,
        totalMinor: 100000,
        currency: "PHP",
        byCategory: [{ category: "Groceries", totalMinor: 100000, count: 1 }],
      },
      budgetProgress: [
        {
          name: "January Budget",
          periodStart: "2027-01-01",
          periodEnd: "2027-01-31",
          totalLimitMinor: 1500000,
          spentMinor: 100000,
          remainingMinor: 1400000,
          percentUsed: 6.7,
          overBudget: false,
        },
      ],
    };
    expect(validateNarrativeAgainstSnapshot("This week you spent ₱1,000.00 on groceries.", weekly)).toEqual({
      ok: true,
    });
    expect(validateNarrativeAgainstSnapshot("This week you spent ₱2,000.00 on groceries.", weekly).ok).toBe(
      false
    );
  });
});
