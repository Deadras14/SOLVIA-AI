// Deterministic natural-language → structured action planner for the Personal Desk.
// It NEVER writes records. It returns a draft proposal that must be explicitly
// approved by the user, or a clarification question when the request is ambiguous.
// Supports English, Filipino, and Taglish.

import type { LanguageCode } from "@/types/domain";
import type {
  PaymentMethod,
  PersonalCategory,
  RepeatRule,
  TaskCategory,
  TaskPriority,
} from "@/lib/personal/constants";
import {
  addDaysToDateString,
  dateStringInTz,
  formatDateFriendly,
  isValidDateString,
  localDateTimeToUtcIso,
  monthRangeOfMonthString,
  weekdayOfDateString,
} from "@/lib/personal/timezone";
import { parseAmountToMinor } from "@/lib/personal/money";
import { detectMessageLanguage } from "@/lib/ai/ai-language";

export interface NLParseContext {
  now: Date;
  timezone: string;
  language?: LanguageCode;
  fallbackLanguage?: LanguageCode;
  currency?: string;
}

export type NLParseResult =
  | {
      kind: "proposal";
      toolName: "create_personal_task" | "create_personal_expense" | "create_personal_reminder";
      payload: Record<string, unknown>;
      summary: string;
      language: LanguageCode;
      assumptions: string[];
      reply: string;
    }
  | { kind: "clarification"; question: string; language: LanguageCode }
  | { kind: "no_action"; reply: string; language: LanguageCode };

function pick(lang: LanguageCode, en: string, fil: string, taglish: string): string {
  if (lang === "fil") return fil;
  if (lang === "taglish") return taglish;
  return en;
}

function capitalize(text: string): string {
  const t = text.trim();
  if (!t) return t;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function escapeRegExp(lit: string): string {
  return lit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function formatTimeLabel(hour: number, minute: number): string {
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const suffix = hour < 12 ? "AM" : "PM";
  return `${h12}:${String(minute).padStart(2, "0")} ${suffix}`;
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9,
  september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

const WEEKDAYS: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
  lunes: 1, martes: 2, miyerkules: 3, huwebes: 4, biyernes: 5, sabado: 6,
};

const MONTH_PATTERN =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";

const WEEKDAY_PATTERN = "sunday|monday|tuesday|wednesday|thursday|friday|saturday|lunes|martes|miyerkules|huwebes|biyernes|sabado";

interface DateParse {
  status: "none" | "date" | "ambiguous";
  date?: string;
  matched: string[];
  question?: string;
  assumption?: string;
}

function parseDateReference(message: string, now: Date, tz: string, lang: LanguageCode): DateParse {
  const today = dateStringInTz(now, tz);
  const text = message;
  const matched: string[] = [];

  // 1. Explicit ISO date YYYY-MM-DD
  const iso = /\b(\d{4}-\d{2}-\d{2})\b/.exec(text);
  if (iso && isValidDateString(iso[1])) {
    return { status: "date", date: iso[1], matched: [iso[0]] };
  }

  // 2. Slash dates are ambiguous (MM/DD vs DD/MM) → never guess
  const slash = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(text);
  if (slash) {
    return {
      status: "ambiguous",
      matched: [slash[0]],
      question: pick(
        lang,
        `I don't want to guess the date “${slash[0]}”. Is it month/day or day/month? Please say it like “January 5, 2027” or “2027-01-05”.`,
        `Ayokong hulaan ang petsang “${slash[0]}”. Ito ba ay buwan/araw o araw/buwan? Sabihin halimbawa na “January 5, 2027” o “2027-01-05”.`,
        `Hindi ko gustong hulaan ang date na “${slash[0]}”. Month/day ba o day/month ito? Sabihin na lang halimbawa na “January 5, 2027” o “2027-01-05”.`
      ),
    };
  }

  // 3. Relative words
  const rel = /\b(day after tomorrow|makalawa|sa makalawa|tomorrow|bukas|today|ngayon|ngayong araw|ngayong gabi|mamayang gabi|tonight|yesterday|kahapon)\b/i.exec(text);
  if (rel) {
    const word = rel[1].toLowerCase();
    let delta = 0;
    if (word === "tomorrow" || word === "bukas") delta = 1;
    else if (word === "day after tomorrow" || word === "makalawa" || word === "sa makalawa") delta = 2;
    else if (word === "yesterday" || word === "kahapon") delta = -1;
    return { status: "date", date: addDaysToDateString(today, delta), matched: [rel[0]] };
  }

  // 4. Month name + day ("January 5, 2027" / "Jan 5" / "5 January")
  const monthDay = new RegExp(`\\b(${MONTH_PATTERN})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(\\d{4}))?\\b`, "i").exec(text);
  const dayMonth = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_PATTERN})(?:,?\\s*(\\d{4}))?\\b`, "i").exec(text);
  const md = monthDay
    ? { month: MONTHS[monthDay[1].toLowerCase()], day: Number(monthDay[2]), year: monthDay[3] ? Number(monthDay[3]) : null, raw: monthDay[0] }
    : dayMonth
    ? { month: MONTHS[dayMonth[2].toLowerCase()], day: Number(dayMonth[1]), year: dayMonth[3] ? Number(dayMonth[3]) : null, raw: dayMonth[0] }
    : null;
  if (md) {
    const todayYear = Number(today.slice(0, 4));
    let year = md.year ?? todayYear;
    let candidate = `${year}-${String(md.month).padStart(2, "0")}-${String(md.day).padStart(2, "0")}`;
    let assumption: string | undefined;
    if (!md.year) {
      if (!isValidDateString(candidate)) return { status: "ambiguous", matched: [md.raw], question: pick(lang, `“${md.raw}” is not a valid calendar date. What date did you mean?`, `Hindi valid na petsa ang “${md.raw}”. Anong petsa ang ibig mong sabihin?`, `Hindi valid date ang “${md.raw}”. Anong date ang gusto mo?`) };
      if (candidate < today) {
        year += 1;
        candidate = `${year}-${String(md.month).padStart(2, "0")}-${String(md.day).padStart(2, "0")}`;
        assumption = pick(lang, `No year was mentioned, so ${year} was assumed.`, `Walang taon na nabanggit, kaya ${year} ang ginamit.`, `Walang year na nabanggit, kaya ${year} ang assumed.`);
      }
    }
    if (!isValidDateString(candidate)) {
      return { status: "ambiguous", matched: [md.raw], question: pick(lang, `“${md.raw}” is not a valid calendar date. What date did you mean?`, `Hindi valid na petsa ang “${md.raw}”. Anong petsa ang ibig mong sabihin?`, `Hindi valid date ang “${md.raw}”. Anong date ang gusto mo?`) };
    }
    return { status: "date", date: candidate, matched: [md.raw], assumption };
  }

  // 5. Weekday references
  const wd = new RegExp(`\\b(?:(next|this|coming|sa)\\s+)?(${WEEKDAY_PATTERN})\\b`, "i").exec(text);
  if (wd) {
    const prefix = (wd[1] || "").toLowerCase();
    const target = WEEKDAYS[wd[2].toLowerCase()];
    const todayWd = weekdayOfDateString(today);
    const base = addDaysToDateString(today, (target - todayWd + 7) % 7);
    if (prefix === "next") {
      const alternative = addDaysToDateString(base, 7);
      return {
        status: "ambiguous",
        matched: [wd[0]],
        question: pick(
          lang,
          `Does “${wd[0].trim()}” mean ${formatDateFriendly(base)} or ${formatDateFriendly(alternative)}? Please use the exact date (e.g. ${base}) so I don't guess.`,
          `Ang “${wd[0].trim()}” ba ay ${formatDateFriendly(base)} o ${formatDateFriendly(alternative)}? Pakisulat ang eksaktong petsa (hal. ${base}) para hindi ako maghula.`,
          `Yung “${wd[0].trim()}” ba ay ${formatDateFriendly(base)} o ${formatDateFriendly(alternative)}? Isulat na lang yung exact date (e.g. ${base}) para hindi ako mag-guess.`
        ),
      };
    }
    return { status: "date", date: base, matched: [wd[0]] };
  }

  // 6. Vague expressions → ask for exact date
  const vague = /\b(next week|next month|next year|soon|later|mamaya|susunod na linggo|sa susunod|some time next|this weekend)\b/i.exec(text);
  if (vague) {
    return {
      status: "ambiguous",
      matched: [vague[0]],
      question: pick(
        lang,
        `“${vague[0]}” is not an exact date. Which day should I use? For example: “tomorrow at 9 AM” or “2027-01-05 at 14:00”.`,
        `Hindi eksaktong petsa ang “${vague[0]}”. Anong araw ang gagamitin ko? Halimbawa: “bukas ng 9 AM” o “2027-01-05 at 14:00”.`,
        `Hindi exact date ang “${vague[0]}”. Anong day ba? Halimbawa: “tomorrow at 9 AM” o “2027-01-05 at 14:00”.`
      ),
    };
  }

  // 7. "in N days/weeks"
  const inN = /\bin\s+(\d{1,2})\s+(day|days|week|weeks)\b/i.exec(text);
  if (inN) {
    const n = Number(inN[1]);
    const days = /week/i.test(inN[2]) ? n * 7 : n;
    return { status: "date", date: addDaysToDateString(today, days), matched: [inN[0]] };
  }

  // 8. End of month
  const eom = /\b(end of (?:the )?month|katapusan ng buwan)\b/i.exec(text);
  if (eom) {
    const range = monthRangeOfMonthString(today.slice(0, 7));
    return { status: "date", date: range.end, matched: [eom[0]] };
  }

  return { status: "none", matched };
}

interface TimeParse {
  status: "none" | "time" | "ambiguous";
  hour?: number;
  minute?: number;
  matched: string[];
  question?: string;
  assumption?: string;
}

function parseTimeReference(message: string, lang: LanguageCode): TimeParse {
  // 1. 12-hour clock with am/pm
  const ampm = /\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i.exec(message);
  if (ampm) {
    let hour = Number(ampm[1]);
    const minute = Number(ampm[2] || "0");
    const isPm = /^p/i.test(ampm[3]);
    if (hour < 1 || hour > 12 || minute > 59) {
      return { status: "ambiguous", matched: [ampm[0]], question: pick(lang, `“${ampm[0]}” is not a valid time. What time did you mean?`, `Hindi valid na oras ang “${ampm[0]}”. Anong oras ang ibig mong sabihin?`, `Hindi valid time ang “${ampm[0]}”. Anong oras gusto mo?`) };
    }
    hour = (hour % 12) + (isPm ? 12 : 0);
    return { status: "time", hour, minute, matched: [ampm[0]] };
  }

  // 2. 24-hour clock HH:mm
  const hhmm = /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(message);
  if (hhmm) {
    return { status: "time", hour: Number(hhmm[1]), minute: Number(hhmm[2]), matched: [hhmm[0]] };
  }

  // 3. Word times
  const words: Array<[RegExp, number, number, string?]> = [
    [/\b(noon|tanghali)\b/i, 12, 0],
    [/\b(midnight|hatinggabi)\b/i, 0, 0],
    [/\b(tonight|ngayong gabi|mamayang gabi)\b/i, 20, 0],
    [/\b(in the morning|this morning|ng umaga|umaga)\b/i, 9, 0],
    [/\b(in the afternoon|this afternoon|hapon|hapon)\b/i, 15, 0],
    [/\b(in the evening|this evening|gabi)\b/i, 19, 0],
  ];
  for (const [regex, hour, minute] of words) {
    const m = regex.exec(message);
    if (m) {
      return {
        status: "time",
        hour,
        minute,
        matched: [m[0]],
        assumption: pick(lang, `No exact time was mentioned, so ${formatTimeLabel(hour, minute)} was used.`, `Walang eksaktong oras na nabanggit, kaya ${formatTimeLabel(hour, minute)} ang ginamit.`, `Walang exact time na nabanggit, kaya ${formatTimeLabel(hour, minute)} ang ginamit.`),
      };
    }
  }

  // 4. Bare "at 3" → AM/PM ambiguous
  const bare = /\bat\s+(\d{1,2})\b(?!\s*(?:am|pm|a\.m|p\.m|:))/i.exec(message);
  if (bare) {
    const n = Number(bare[1]);
    if (n >= 1 && n <= 12) {
      return {
        status: "ambiguous",
        matched: [bare[0]],
        question: pick(lang, `Did you mean ${n}:00 AM or ${n}:00 PM?`, `Ang ibig mo bang sabihin ay ${n}:00 AM o ${n}:00 PM?`, `Did you mean ${n}:00 AM or ${n}:00 PM?`),
      };
    }
  }

  return { status: "none", matched: [] };
}

function parseRepeatRule(message: string): { rule: RepeatRule | null; matched: string[] } {
  const everyN = /\bevery\s+(\d{1,3})\s+(day|days|week|weeks|month|months)\b/i.exec(message);
  if (everyN) {
    const n = Number(everyN[1]);
    const unit = everyN[2].toLowerCase().startsWith("day")
      ? "day"
      : everyN[2].toLowerCase().startsWith("week")
      ? "week"
      : "month";
    if (n >= 1 && (unit !== "month" || n <= 12) && n <= 365) {
      return { rule: { frequency: "custom", interval: n, unit }, matched: [everyN[0]] };
    }
  }
  const daily = /\b(every day|daily|araw-araw|every single day)\b/i.exec(message);
  if (daily) return { rule: { frequency: "daily" }, matched: [daily[0]] };
  const weekly = /\b(every week|weekly|linggo-linggo|every (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/i.exec(message);
  if (weekly) return { rule: { frequency: "weekly" }, matched: [weekly[0]] };
  const monthly = /\b(every month|monthly|buwan-buwan)\b/i.exec(message);
  if (monthly) return { rule: { frequency: "monthly" }, matched: [monthly[0]] };
  return { rule: null, matched: [] };
}

function parsePriority(message: string): { priority: TaskPriority; matched: string[] } {
  const urgent = /\b(urgent|asap|emergency|agad-agad|ngayon na|right now|super important)\b/i.exec(message);
  if (urgent) return { priority: "urgent", matched: [urgent[0]] };
  const high = /\b(high priority|important|mahalaga|priority|prioritize|priority: high)\b/i.exec(message);
  if (high) return { priority: "high", matched: [high[0]] };
  const low = /\b(low priority|not urgent|hindi urgent|priority: low|mababa)\b/i.exec(message);
  if (low) return { priority: "low", matched: [low[0]] };
  return { priority: "medium", matched: [] };
}

const CATEGORY_KEYWORDS: Array<[PersonalCategory, RegExp]> = [
  ["Groceries", /\b(grocery|groceries|palengke|pamilihan|market|supermarket|gatas|bigas|rice|vegetables|gulay)\b/i],
  ["Food", /\b(food|lunch|dinner|breakfast|snack|kain|kumain|fastfood|jollibee|mcdo|coffee|kape|milk tea|milktea|restaurant|karinderya|meal|merienda)\b/i],
  ["Transportation", /\b(fare|pamasahe|transport|grab|angkas|joyride|jeep|bus|mrt|lrt|taxi|gas|gasolina|fuel|toll|parking)\b/i],
  ["Housing", /\b(rent|upa|upahan|housing|condo|apartment|mortgage|boarding house)\b/i],
  ["Utilities", /\b(electric|electricity|kuryente|meralco|water|tubig|internet|wifi|fiber|pldt|globe|smart|converge|load|bill|utility|utilities)\b/i],
  ["Education", /\b(tuition|school|eskwela|books|libro|uniform|enrollment|course|seminar)\b/i],
  ["Healthcare", /\b(medicine|gamot|doctor|doktor|hospital|checkup|health|dental|dentist|pharmacy|vitamins|consultation)\b/i],
  ["Shopping", /\b(shopping|shopee|lazada|clothes|damit|shoes|sapatos|gadget|mall|bili|binili|purchase)\b/i],
  ["Entertainment", /\b(movie|cinema|netflix|spotify|game|gaming|concert|outing|gala|bar|inom|beer)\b/i],
  ["Savings", /\b(savings|ipon|nakatabi|emergency fund|invest|investment)\b/i],
];

function detectExpenseCategory(text: string): PersonalCategory {
  for (const [category, regex] of CATEGORY_KEYWORDS) {
    if (regex.test(text)) return category;
  }
  return "Other";
}

function detectTaskCategory(text: string): TaskCategory {
  if (/\b(bill|bills|bayad|bayaran|meralco|electric|kuryente|water|tubig|internet|wifi|rent|upa|utilities|credit card|loan|billing)\b/i.test(text)) return "Bills";
  if (/\b(buy|bili|bumili|grocery|groceries|palengke|errand|errands|pick up|kunin|hatid|dalhin)\b/i.test(text)) return "Errands";
  if (/\b(clean|laba|laundry|linis|repair|ayos|house|bahay|home|garden|halaman)\b/i.test(text)) return "Home";
  if (/\b(work|office|meeting|report|client|email|presentation|proposal|deadline)\b/i.test(text)) return "Work";
  if (/\b(doctor|dentist|checkup|gym|exercise|medicine|gamot|health|bakuna|vaccine)\b/i.test(text)) return "Health";
  if (/\b(study|school|exam|quiz|homework|assignment|tuition|enroll|aral|eskwela)\b/i.test(text)) return "Education";
  if (/\b(pay|bayad|budget|tax|taxes|bills|insurance|savings|ipon)\b/i.test(text)) return "Finance";
  if (/\b(call|text|tawag|message|birthday|gift|regalo|family|pamilya|friend|kaibigan)\b/i.test(text)) return "Personal";
  return "Other";
}

function detectPaymentMethod(message: string): { method: PaymentMethod; matched: string[] } {
  const patterns: Array<[PaymentMethod, RegExp]> = [
    ["gcash", /\b(gcash|g-cash|gc ash)\b/i],
    ["maya", /\b(maya|paymaya|pay maya)\b/i],
    ["credit_card", /\b(credit card|creditcard|cc)\b/i],
    ["debit_card", /\b(debit card|debitcard)\b/i],
    ["bank_transfer", /\b(bank transfer|online banking|instapay|pesonet)\b/i],
    ["cash", /\b(cash|pera|bills? na papel)\b/i],
  ];
  const matched: string[] = [];
  let found: PaymentMethod = "other";
  for (const [method, regex] of patterns) {
    const m = regex.exec(message);
    if (m) {
      if (found === "other") found = method;
      matched.push(m[0]);
    }
  }
  return { method: found, matched };
}

function cleanTitle(input: string, removePhrases: string[]): string {
  let s = input;
  const sorted = [...new Set(removePhrases.filter(Boolean))].sort((a, b) => b.length - a.length);
  for (const phrase of sorted) {
    s = s.replace(new RegExp(escapeRegExp(phrase), "gi"), " ");
  }
  s = s.replace(/\s+/g, " ").trim();
  // strip payment clauses like "via gcash", "using cash"
  s = s.replace(/\b(?:via|using|with|through|gamit ang|gamit|sa pamamagitan ng)\s+(gcash|g-cash|maya|paymaya|cash|credit card|debit card|bank transfer|online banking|instapay|pesonet)\b/gi, " ");
  s = s.replace(/\s+/g, " ").trim();
  // remove dangling connector words at start/end & duplicated connectors in the middle
  const connectors = "on|at|by|before|due(?:\\s+on)?|for|this|next|coming|sa|ng|para sa|starting|from";
  let prev = "";
  while (prev !== s) {
    prev = s;
    s = s
      .replace(new RegExp(`^(?:of\\s+)?(?:${connectors})\\b[\\s,]*`, "i"), "")
      .replace(new RegExp(`[\\s,]+(?:${connectors})\\b[\\s,]*$`, "i"), "")
      .replace(new RegExp(`\\b(?:${connectors})\\b\\s+(?=(?:${connectors})\\b)`, "gi"), "")
      .replace(/\s+/g, " ")
      .trim();
  }
  s = s.replace(/^[\s,;:\-–—]+|[\s,;:\-–—]+$/g, "");
  s = s.replace(/[.?!]+$/g, "").trim();
  return s;
}

const TASK_INTENT =
  /\b(?:add|create|new|make|log)\b[^.?!]{0,20}\b(?:task|to-?do)\b|\btask\s*:|\bto-?do\s*:|\b(?:magdagdag|idagdag|i-add|maglagay|ilagay|ilista|i-save|gumawa)\b[^.?!]{0,24}\b(?:task|gawain|to-?do|listahan)\b|\bilista mo\b/i;

const REMINDER_INTENT =
  /\bremind me\b|\breminder\s*(?::|to|for|about)\b|\bset (?:a |an )?reminder\b|\bpaalala\b|\bipagpaalala\b|\bpa-?remind\b|\bpaalalahanan mo ako\b|\bpagpaalala\b/i;

const EXPENSE_INTENT =
  /\b(?:spent|paid|bought|purchased?|gastos|nagastos|gumastos|nagbayad|binayaran|bumili|binili|gasto)\b/i;

function extractTaskTitle(message: string): string {
  const patterns = [
    /\btask\s*:\s*(.+)$/i,
    /\bto-?do\s*:\s*(.+)$/i,
    /\b(?:add|create|new|make|log)\b[^.?!]{0,20}\b(?:task|to-?do)\b(?:\s+(?:to|na|for|about|titled|called|named))?\s*[:,-]?\s*(.+)$/i,
    /\b(?:magdagdag|idagdag|i-add|maglagay|ilagay|ilista|i-save|gumawa)\b[^.?!]{0,24}\b(?:ng\s+|nang\s+)?(?:task|gawain|to-?do)\b(?:\s+(?:na|tungkol sa|para sa))?\s*[:,-]?\s*(.+)$/i,
    /\bilista mo(?:\s+(?:ng|ang|na))?\s*[:,-]?\s*(.+)$/i,
  ];
  for (const p of patterns) {
    const m = p.exec(message);
    if (m && m[1]?.trim()) return m[1].trim();
  }
  return "";
}

function extractReminderTitle(message: string): string {
  const patterns = [
    /\breminder\s*:\s*(.+)$/i,
    /\bremind me\s+(?:to|that|about|for|na|tungkol sa|para sa)\s+(.+)$/i,
    /\bremind me\s*[:,-]?\s*(.+)$/i,
    /\bset (?:a |an )?reminder\s+(?:to|for|about|that)\s+(.+)$/i,
    /\b(?:ipagpaalala|pagpaalala)\s+(?:mo\s+)?(?:sa akin|sa'yo|ako)?\s*(?:na\s+|tungkol sa\s+|para sa\s+)?(.+)$/i,
    /\bpaalalahanan mo ako\s+(?:na\s+|tungkol sa\s+|para sa\s+)?(.+)$/i,
    /\bpa-?remind\s+(?:mo ako\s+)?(?:na\s+|tungkol sa\s+|para sa\s+)?(.+)$/i,
    /\bpaalala\s*(?::|na|tungkol sa|para sa)?\s*(.+)$/i,
  ];
  for (const p of patterns) {
    const m = p.exec(message);
    if (m && m[1]?.trim()) return m[1].trim();
  }
  return "";
}

function helpReply(lang: LanguageCode): string {
  return pick(
    lang,
    "I can draft a personal task, reminder, or expense for your review before anything is saved. Try: “Remind me to pay the electricity bill tomorrow at 9 AM”, “Add task Pay Meralco bill before Friday”, or “Spent 320 for groceries”.",
    "Maaari akong mag-draft ng personal na task, paalala, o gastos para sa iyong pagsusuri bago i-save. Subukan: “Ipagpaalala mo sa akin bukas ng 9 AM ang bayad sa kuryente”, “Magdagdag ng task: Bayaran ang Meralco bill”, o “Nagastos ako ng 320 sa groceries”.",
    "Pwede akong mag-draft ng personal task, reminder, o expense for review bago i-save. Try: “Remind me to pay the electricity bill tomorrow at 9 AM”, “Add task Pay Meralco bill before Friday”, or “Spent 320 for groceries”."
  );
}

export function parsePersonalAction(message: string, ctx: NLParseContext): NLParseResult {
  const raw = message.trim();
  if (!raw) {
    return { kind: "no_action", reply: helpReply(ctx.language ?? "en"), language: ctx.language ?? "en" };
  }
  const language = detectMessageLanguage(raw, ctx.language ?? "auto", ctx.fallbackLanguage ?? "en");
  const tz = ctx.timezone;
  const now = ctx.now;
  const lowerMessage = raw;
  const today = dateStringInTz(now, tz);

  // ===========================================================================
  // 1. REMINDERS (checked first: "Remind me to ..." is a reminder request)
  // ===========================================================================
  if (REMINDER_INTENT.test(lowerMessage)) {
    const rawTitle = extractReminderTitle(raw);
    const dateParse = parseDateReference(raw, now, tz, language);
    const timeParse = parseTimeReference(raw, language);
    const repeat = parseRepeatRule(raw);
    const removePhrases = [...dateParse.matched, ...timeParse.matched, ...repeat.matched];
    const title = cleanTitle(rawTitle, removePhrases);

    if (!title) {
      return {
        kind: "clarification",
        language,
        question: pick(language, "What should I remind you about?", "Ano ang ipapaalala ko sa iyo?", "Ano ang ipapa-remind ko sa'yo?"),
      };
    }
    if (dateParse.status === "ambiguous") {
      return { kind: "clarification", language, question: dateParse.question! };
    }
    if (timeParse.status === "ambiguous") {
      return { kind: "clarification", language, question: timeParse.question! };
    }
    if (dateParse.status === "none") {
      return {
        kind: "clarification",
        language,
        question: pick(
          language,
          `When should I remind you to “${title}”? I don't want to guess a deadline — try “tomorrow at 9 AM” or “2027-01-05 at 15:00”.`,
          `Kailan kita ipapaalala tungkol sa “${title}”? Ayokong maghula ng petsa — subukan ang “bukas ng 9 AM” o “2027-01-05 at 15:00”.`,
          `Kailan kita ire-remind about “${title}”? Ayokong mag-guess ng date — try “tomorrow at 9 AM” o “2027-01-05 at 15:00”.`
        ),
      };
    }

    const assumptions: string[] = [];
    if (dateParse.assumption) assumptions.push(dateParse.assumption);
    let hour: number;
    let minute: number;
    if (timeParse.status === "time") {
      hour = timeParse.hour!;
      minute = timeParse.minute!;
      if (timeParse.assumption) assumptions.push(timeParse.assumption);
    } else {
      hour = 9;
      minute = 0;
      assumptions.push(
        pick(
          language,
          "No time was mentioned, so 9:00 AM was used. You can change it before approving.",
          "Walang oras na nabanggit, kaya 9:00 AM ang ginamit. Maaari mo itong palitan bago i-approve.",
          "Walang time na nabanggit, kaya 9:00 AM ang ginamit. Pwede mo itong palitan bago mag-approve."
        )
      );
    }

    const remindAt = localDateTimeToUtcIso(dateParse.date!, `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`, tz);
    if (new Date(remindAt).getTime() <= now.getTime()) {
      return {
        kind: "clarification",
        language,
        question: pick(
          language,
          `That reminder time (${formatDateFriendly(dateParse.date!)} at ${formatTimeLabel(hour, minute)}) has already passed. What future date and time should I use?`,
          `Nakalipas na ang oras na iyon (${formatDateFriendly(dateParse.date!)} ng ${formatTimeLabel(hour, minute)}). Anong susunod na petsa at oras ang gusto mo?`,
          `Lampas na yung time na yun (${formatDateFriendly(dateParse.date!)} at ${formatTimeLabel(hour, minute)}). Anong future date at time ang gusto mo?`
        ),
      };
    }

    const payload: Record<string, unknown> = {
      title: capitalize(title),
      description: null,
      remindAt,
      timezone: tz,
      repeatRule: repeat.rule ?? { frequency: "none" },
    };
    const dateLabel = formatDateFriendly(dateParse.date!);
    const timeLabel = formatTimeLabel(hour, minute);
    const repeatLabel = repeat.rule && repeat.rule.frequency !== "none" ? ` · ${repeat.rule.frequency}` : "";
    return {
      kind: "proposal",
      toolName: "create_personal_reminder",
      payload,
      language,
      assumptions,
      summary: `Reminder: ${payload.title} · ${dateLabel} ${timeLabel} (${tz})${repeatLabel}`,
      reply: pick(
        language,
        `I drafted a reminder: “${payload.title}” for ${dateLabel} at ${timeLabel} (${tz}). Please review and approve before I save it.`,
        `Nag-draft ako ng paalala: “${payload.title}” sa ${dateLabel} ng ${timeLabel} (${tz}). Paki-review at i-approve bago ko i-save.`,
        `Nag-draft ako ng reminder: “${payload.title}” sa ${dateLabel} at ${timeLabel} (${tz}). Please review and approve bago ko i-save.`
      ),
    };
  }

  // ===========================================================================
  // 2. EXPENSES
  // ===========================================================================
  if (EXPENSE_INTENT.test(lowerMessage) && !TASK_INTENT.test(lowerMessage)) {
    const amountRegexes = [
      /(?:spent|paid|bought|purchased?|gastos|nagastos|gumastos|nagbayad|binayaran|bumili|binili|gasto)\b[^\d]{0,24}?(?:php|₱|p)?\s*(\d[\d,]*(?:\.\d+)?)/i,
      /(?:₱|php)\s*(\d[\d,]*(?:\.\d+)?)/i,
      /(\d[\d,]*(?:\.\d+)?)\s*(?:pesos?|php|₱)\b/i,
    ];
    let amountRaw: string | null = null;
    let amountMatched = "";
    for (const regex of amountRegexes) {
      const m = regex.exec(raw);
      if (m) {
        amountRaw = m[1];
        amountMatched = m[0];
        break;
      }
    }
    if (!amountRaw) {
      return {
        kind: "clarification",
        language,
        question: pick(language, "How much did you spend? Please include the amount, e.g. “Spent 320 for groceries”.", "Magkano ang ginastos mo? Isama ang halaga, hal. “Nagastos ako ng 320 sa groceries”.", "Magkano yung spend? Isama yung amount, e.g. “Spent 320 for groceries”."),
      };
    }
    const amountMinor = parseAmountToMinor(amountRaw);
    if (amountMinor === null) {
      return {
        kind: "clarification",
        language,
        question: pick(language, `“${amountRaw}” doesn't look like a valid peso amount. Please give an amount with at most 2 decimal places.`, `Mukhang hindi valid na halaga ang “${amountRaw}”. Magbigay ng halaga na may hanggang 2 decimal places.`, `Mukhang hindi valid amount yung “${amountRaw}”. Bigay ng amount na may max 2 decimal places.`),
      };
    }

    const dateParse = parseDateReference(raw, now, tz, language);
    const payment = detectPaymentMethod(raw);
    const repeat = parseRepeatRule(raw);
    const removePhrases = [...dateParse.matched, ...payment.matched, ...repeat.matched, amountMatched];
    // Description = text after the amount (or after "for/on/sa" following the amount)
    const afterAmount = raw.slice((raw.indexOf(amountRaw) + amountRaw.length) || 0);
    let descSource = afterAmount.replace(/^\s*(?:pesos?|php|₱)\b/i, "").trim();
    descSource = descSource.replace(/^\s*(?:for|on|sa|para sa|ng)\b\s*/i, "").replace(/^[\s,:-]+/, "");
    if (!descSource) {
      // fallback: text before the amount, after the verb
      descSource = raw
        .replace(amountMatched, " ")
        .replace(/\b(?:i\s+)?(?:spent|paid|bought|purchased?|gastos|nagastos|gumastos|nagbayad|binayaran|bumili|binili|gasto)\b(?:\s+(?:ako|po|ng|nin)?)?/i, " ");
    }
    const description = cleanTitle(descSource, removePhrases);

    if (dateParse.status === "ambiguous") {
      return { kind: "clarification", language, question: dateParse.question! };
    }
    if (!description) {
      return {
        kind: "clarification",
        language,
        question: pick(language, `What was the ${amountRaw} spent on? For example: “Spent ${amountRaw} for groceries”.`, `Ano ang binayaran sa halagang ${amountRaw}? Halimbawa: “Nagastos ako ng ${amountRaw} sa groceries”.`, `Ano yung pinag-gastusan ng ${amountRaw}? For example: “Spent ${amountRaw} for groceries”.`),
      };
    }

    const assumptions: string[] = [];
    let transactionDate: string;
    if (dateParse.status === "date") {
      transactionDate = dateParse.date!;
      if (dateParse.assumption) assumptions.push(dateParse.assumption);
    } else {
      transactionDate = today;
      assumptions.push(pick(language, `No date was mentioned, so today (${today}) was used. You can change it before approving.`, `Walang petsa na nabanggit, kaya ngayon (${today}) ang ginamit. Maaari mo itong palitan bago i-approve.`, `Walang date na nabanggit, kaya today (${today}) ang ginamit. Pwede mo itong palitan bago mag-approve.`));
    }
    if (payment.method === "other") {
      assumptions.push(pick(language, "No payment method was mentioned, so it is marked “Unspecified”.", "Walang paraan ng pagbabayad na nabanggit, kaya naka-markang “Unspecified”.", "Walang payment method na nabanggit, kaya naka-mark as “Unspecified”."));
    }

    const category = detectExpenseCategory(description);
    const payload: Record<string, unknown> = {
      description: capitalize(description),
      amountMinor,
      currency: ctx.currency ?? "PHP",
      category,
      paymentMethod: payment.method,
      transactionDate,
      notes: null,
      documentId: null,
    };
    return {
      kind: "proposal",
      toolName: "create_personal_expense",
      payload,
      language,
      assumptions,
      summary: `Expense: ${payload.description} · ₱${amountRaw} · ${category} · ${transactionDate}`,
      reply: pick(
        language,
        `I drafted an expense: “${payload.description}” for ₱${amountRaw} (${category}) dated ${transactionDate}. Please review and approve before I save it.`,
        `Nag-draft ako ng gastos: “${payload.description}” na ₱${amountRaw} (${category}) noong ${transactionDate}. Paki-review at i-approve bago ko i-save.`,
        `Nag-draft ako ng expense: “${payload.description}” na ₱${amountRaw} (${category}) dated ${transactionDate}. Please review and approve bago i-save.`
      ),
    };
  }

  // ===========================================================================
  // 3. TASKS
  // ===========================================================================
  if (TASK_INTENT.test(lowerMessage)) {
    const rawTitle = extractTaskTitle(raw);
    const dateParse = parseDateReference(raw, now, tz, language);
    const timeParse = parseTimeReference(raw, language);
    const priority = parsePriority(raw);
    const removePhrases = [...dateParse.matched, ...timeParse.matched, ...priority.matched];
    const title = cleanTitle(rawTitle, removePhrases);

    if (!title) {
      return {
        kind: "clarification",
        language,
        question: pick(language, "What should the task be called?", "Ano ang pangalan ng task?", "Ano yung title ng task?"),
      };
    }
    if (dateParse.status === "ambiguous") {
      return { kind: "clarification", language, question: dateParse.question! };
    }
    if (timeParse.status === "ambiguous") {
      return { kind: "clarification", language, question: timeParse.question! };
    }

    const assumptions: string[] = [];
    let dueAt: string | null = null;
    if (dateParse.status === "date") {
      if (dateParse.assumption) assumptions.push(dateParse.assumption);
      let hour = 23;
      let minute = 59;
      if (timeParse.status === "time") {
        hour = timeParse.hour!;
        minute = timeParse.minute!;
        if (timeParse.assumption) assumptions.push(timeParse.assumption);
      } else {
        assumptions.push(
          pick(
            language,
            `No due time was mentioned, so ${formatDateFriendly(dateParse.date!)} at 11:59 PM was used. You can edit it.`,
            `Walang oras ng deadline na nabanggit, kaya ${formatDateFriendly(dateParse.date!)} ng 11:59 PM ang ginamit. Maaari mo itong i-edit.`,
            `Walang due time na nabanggit, kaya ${formatDateFriendly(dateParse.date!)} at 11:59 PM ang ginamit. Pwede mo itong i-edit.`
          )
        );
      }
      dueAt = localDateTimeToUtcIso(dateParse.date!, `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`, tz);
    } else {
      assumptions.push(
        pick(
          language,
          "No deadline was mentioned, so no due date was set. You can add one before approving.",
          "Walang deadline na nabanggit, kaya walang due date na nilagay. Maaari kang magdagdag bago i-approve.",
          "Walang deadline na nabanggit, kaya no due date muna. Pwede kang mag-add bago mag-approve."
        )
      );
    }

    const payload: Record<string, unknown> = {
      title: capitalize(title),
      description: null,
      category: detectTaskCategory(title),
      priority: priority.priority,
      status: "pending",
      dueAt,
    };
    const dueLabel = dueAt
      ? formatDateFriendly(dateStringInTz(new Date(dueAt), tz)) +
        (timeParse.status === "time" ? ` ${formatTimeLabel(timeParse.hour!, timeParse.minute!)}` : "")
      : pick(language, "no deadline", "walang deadline", "walang deadline");
    return {
      kind: "proposal",
      toolName: "create_personal_task",
      payload,
      language,
      assumptions,
      summary: `Task: ${payload.title} · ${payload.priority} priority · ${dueLabel}`,
      reply: pick(
        language,
        `I drafted a task: “${payload.title}” (${payload.priority} priority, ${dueLabel}). Please review and approve before I add it to My Tasks.`,
        `Nag-draft ako ng task: “${payload.title}” (${payload.priority} priority, ${dueLabel}). Paki-review at i-approve bago ko ito idagdag sa My Tasks.`,
        `Nag-draft ako ng task: “${payload.title}” (${payload.priority} priority, ${dueLabel}). Please review and approve bago ko idagdag sa My Tasks.`
      ),
    };
  }

  return { kind: "no_action", reply: helpReply(language), language };
}
