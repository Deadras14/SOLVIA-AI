// Daily & weekly personal insights. Summaries are built strictly from records
// in the authenticated user's Personal Desk. AI narrative (Workers AI when
// live) is validated so it cannot introduce peso amounts that are not present
// in the authoritative snapshot; otherwise the deterministic record-based
// summary is used. Every generation records an ai_usage row.

import { and, eq, sql } from "drizzle-orm";
import { personalInsights, aiUsage } from "../../../worker/db/schema";
import type { Env } from "../../../worker-configuration";
import type { LanguageCode } from "@/types/domain";
import { estimateCostUsd, estimateTokens } from "@/lib/ai/ai-usage";
import { formatMinor } from "@/lib/personal/money";
import {
  formatDateFriendly,
  normalizeTimeZone,
  weekRangeOfDateString,
} from "@/lib/personal/timezone";
import {
  buildDailySnapshot,
  buildWeeklySnapshot,
  getLatestStoredInsight,
  type DailySnapshot,
  type PersonalContext,
  type PersonalDb,
  type WeeklySnapshot,
} from "./queries";
import { serializeInsight } from "./serialize";

function pick(lang: LanguageCode, en: string, fil: string, taglish: string): string {
  if (lang === "fil") return fil;
  if (lang === "taglish") return taglish;
  return en;
}

function signedAmount(minor: number, currency: string): string {
  return `${minor < 0 ? "-" : ""}${formatMinor(Math.abs(minor), currency)}`;
}

function budgetLine(
  b: {
    name: string;
    totalLimitMinor: number;
    spentMinor: number;
    remainingMinor: number;
    overBudget: boolean;
  },
  lang: LanguageCode,
  currency: string
): string {
  const used = formatMinor(b.spentMinor, currency);
  const limit = formatMinor(b.totalLimitMinor, currency);
  if (b.overBudget) {
    return pick(
      lang,
      `Budget “${b.name}”: ${used} spent of ${limit} — over budget by ${formatMinor(Math.abs(b.remainingMinor), currency)}.`,
      `Budget “${b.name}”: ${used} ang nagastos sa ${limit} — lampas ng ${formatMinor(Math.abs(b.remainingMinor), currency)}.`,
      `Budget “${b.name}”: ${used} spent out of ${limit} — over budget by ${formatMinor(Math.abs(b.remainingMinor), currency)}.`
    );
  }
  return pick(
    lang,
    `Budget “${b.name}”: ${used} spent of ${limit}, ${formatMinor(b.remainingMinor, currency)} remaining.`,
    `Budget “${b.name}”: ${used} ang nagastos sa ${limit}, ${formatMinor(b.remainingMinor, currency)} ang natitira.`,
    `Budget “${b.name}”: ${used} spent out of ${limit}, ${formatMinor(b.remainingMinor, currency)} remaining.`
  );
}

export function buildDeterministicDailySummary(snapshot: DailySnapshot, lang: LanguageCode): string {
  const currency = snapshot.expenses.currency || "PHP";
  const dateLabel = formatDateFriendly(snapshot.date);
  const lines: string[] = [];
  lines.push(
    pick(
      lang,
      `Daily summary for ${dateLabel} (${snapshot.timezone}).`,
      `Buod ng araw para sa ${dateLabel} (${snapshot.timezone}).`,
      `Daily summary para sa ${dateLabel} (${snapshot.timezone}).`
    )
  );

  const sched = snapshot.tasksScheduled;
  lines.push(
    pick(
      lang,
      `Tasks scheduled: ${sched.count}${sched.count > 0 ? ` (${sched.completedCount} already completed)` : ""}.`,
      `Mga naka-schedule na task: ${sched.count}${sched.count > 0 ? ` (${sched.completedCount} ang tapos na)` : ""}.`,
      `Tasks scheduled: ${sched.count}${sched.count > 0 ? ` (${sched.completedCount} done na)` : ""}.`
    )
  );
  if (sched.items.length > 0) {
    lines.push(`• ${sched.items.slice(0, 5).map((t) => `${t.title} [${t.status}]`).join("; ")}`);
  }

  lines.push(
    pick(
      lang,
      `Completed tasks: ${snapshot.tasksCompleted.count}.`,
      `Mga natapos na task: ${snapshot.tasksCompleted.count}.`,
      `Completed tasks: ${snapshot.tasksCompleted.count}.`
    )
  );
  if (snapshot.tasksCompleted.items.length > 0) {
    lines.push(`• ${snapshot.tasksCompleted.items.slice(0, 5).map((t) => t.title).join("; ")}`);
  }

  lines.push(
    pick(
      lang,
      `Upcoming reminders: ${snapshot.remindersUpcoming.count}.`,
      `Mga paparating na paalala: ${snapshot.remindersUpcoming.count}.`,
      `Upcoming reminders: ${snapshot.remindersUpcoming.count}.`
    )
  );
  if (snapshot.remindersUpcoming.items.length > 0) {
    lines.push(`• ${snapshot.remindersUpcoming.items.slice(0, 5).map((r) => r.title).join("; ")}`);
  }

  const exp = snapshot.expenses;
  if (exp.count === 0) {
    lines.push(
      pick(
        lang,
        "Recorded expenses: none recorded for this day.",
        "Mga naitalang gastos: walang naitala sa araw na ito.",
        "Recorded expenses: wala pang naitala for this day."
      )
    );
  } else {
    lines.push(
      pick(
        lang,
        `Recorded expenses: ${formatMinor(exp.totalMinor, currency)} across ${exp.count} ${exp.count === 1 ? "entry" : "entries"}.`,
        `Mga naitalang gastos: ${formatMinor(exp.totalMinor, currency)} sa ${exp.count} na entry.`,
        `Recorded expenses: ${formatMinor(exp.totalMinor, currency)} across ${exp.count} ${exp.count === 1 ? "entry" : "entries"}.`
      )
    );
    lines.push(
      `• ${exp.byCategory
        .slice(0, 5)
        .map((c) => `${c.category}: ${formatMinor(c.totalMinor, currency)} (${c.count})`)
        .join("; ")}`
    );
  }

  if (snapshot.budgets.length === 0) {
    lines.push(
      pick(
        lang,
        "Budget: no active budget covers this date.",
        "Budget: walang aktibong budget para sa petsang ito.",
        "Budget: walang active budget na cover ang date na ito."
      )
    );
  } else {
    for (const b of snapshot.budgets.slice(0, 2)) {
      lines.push(budgetLine(b, lang, currency));
    }
  }
  return lines.join("\n");
}

export function buildDeterministicWeeklySummary(snapshot: WeeklySnapshot, lang: LanguageCode): string {
  const currency = snapshot.spending.currency || "PHP";
  const range = `${formatDateFriendly(snapshot.weekStart)} – ${formatDateFriendly(snapshot.weekEnd)}`;
  const lines: string[] = [];
  lines.push(
    pick(
      lang,
      `Weekly summary for ${range} (${snapshot.timezone}).`,
      `Lingguhang buod para sa ${range} (${snapshot.timezone}).`,
      `Weekly summary for ${range} (${snapshot.timezone}).`
    )
  );
  lines.push(
    pick(
      lang,
      `Tasks completed: ${snapshot.tasksCompleted.count}.`,
      `Mga natapos na task: ${snapshot.tasksCompleted.count}.`,
      `Tasks completed: ${snapshot.tasksCompleted.count}.`
    )
  );
  if (snapshot.tasksCompleted.items.length > 0) {
    lines.push(`• ${snapshot.tasksCompleted.items.slice(0, 5).map((t) => t.title).join("; ")}`);
  }
  lines.push(
    pick(
      lang,
      `Remaining open tasks: ${snapshot.remainingTasks.count}.`,
      `Mga natitirang open task: ${snapshot.remainingTasks.count}.`,
      `Remaining open tasks: ${snapshot.remainingTasks.count}.`
    )
  );
  lines.push(
    pick(
      lang,
      `Upcoming deadlines (this week and next 7 days): ${snapshot.upcomingDeadlines.count}.`,
      `Mga paparating na deadline (ngayong linggo at susunod na 7 araw): ${snapshot.upcomingDeadlines.count}.`,
      `Upcoming deadlines (this week at next 7 days): ${snapshot.upcomingDeadlines.count}.`
    )
  );
  if (snapshot.upcomingDeadlines.items.length > 0) {
    lines.push(
      `• ${snapshot.upcomingDeadlines.items
        .slice(0, 6)
        .map((d) => `${d.title}${d.dueAt ? ` (${formatDateFriendly(d.dueAt.slice(0, 10))})` : ""}`)
        .join("; ")}`
    );
  }
  const sp = snapshot.spending;
  if (sp.count === 0) {
    lines.push(
      pick(
        lang,
        "Recorded spending: none recorded for this week.",
        "Mga naitalang gastos: walang naitala ngayong linggo.",
        "Recorded spending: walang naitala for this week."
      )
    );
  } else {
    lines.push(
      pick(
        lang,
        `Recorded spending: ${formatMinor(sp.totalMinor, currency)} across ${sp.count} ${sp.count === 1 ? "entry" : "entries"}.`,
        `Mga naitalang gastos: ${formatMinor(sp.totalMinor, currency)} sa ${sp.count} na entry.`,
        `Recorded spending: ${formatMinor(sp.totalMinor, currency)} across ${sp.count} ${sp.count === 1 ? "entry" : "entries"}.`
      )
    );
    lines.push(
      `• ${sp.byCategory
        .slice(0, 5)
        .map((c) => `${c.category}: ${formatMinor(c.totalMinor, currency)} (${c.count})`)
        .join("; ")}`
    );
  }
  if (snapshot.budgetProgress.length === 0) {
    lines.push(
      pick(
        lang,
        "Budget progress: no active budget overlaps this week.",
        "Progreso ng budget: walang aktibong budget na sumasaklaw sa linggong ito.",
        "Budget progress: walang active budget na overlap sa week na ito."
      )
    );
  } else {
    for (const b of snapshot.budgetProgress.slice(0, 2)) {
      lines.push(budgetLine(b, lang, currency));
    }
  }
  return lines.join("\n");
}

/**
 * Rejects AI narrative that mentions peso amounts not present in the snapshot.
 * Prevents fabricated financial figures from reaching the user.
 */
export function validateNarrativeAgainstSnapshot(
  narrative: string,
  snapshot: DailySnapshot | WeeklySnapshot
): { ok: true } | { ok: false; reason: string } {
  const text = narrative.trim();
  if (text.length < 20) return { ok: false, reason: "AI response was too short." };
  if (text.length > 4000) return { ok: false, reason: "AI response was too long." };

  const allowedMinor = new Set<number>();
  const visit = (value: unknown, key?: string) => {
    if (typeof value === "number" && key && /Minor$/.test(key)) {
      allowedMinor.add(Math.abs(Math.round(value)));
    } else if (Array.isArray(value)) {
      value.forEach((v) => visit(v, key));
    } else if (value && typeof value === "object") {
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) visit(v, k);
    }
  };
  visit(snapshot);

  const amountRegex = /(?:₱|PHP\s*|php\s*)(\d[\d,]*(?:\.\d{1,2})?)|(\d[\d,]*(?:\.\d{1,2})?)\s*(?:pesos?|PHP)\b/gi;
  let match: RegExpExecArray | null;
  while ((match = amountRegex.exec(text)) !== null) {
    const raw = (match[1] ?? match[2]).replace(/,/g, "");
    const [whole, frac = ""] = raw.split(".");
    const minor = Number(whole) * 100 + Number((frac + "00").slice(0, 2));
    if (!allowedMinor.has(minor)) {
      return { ok: false, reason: `AI narrative introduced an unverified amount (${match[0]}).` };
    }
  }
  return { ok: true };
}

function buildInsightPrompt(kind: "daily" | "weekly", language: LanguageCode): string {
  const langName = language === "fil" ? "Filipino (Tagalog)" : language === "taglish" ? "Taglish (mixed Filipino and English)" : "English";
  return [
    "You are SOLVIA AI's personal insights writer.",
    "Write a short, calm, practical summary using ONLY the JSON snapshot provided.",
    "Hard rules:",
    "1. Never invent tasks, reminders, expenses, budgets, amounts, counts, or dates that are not in the JSON.",
    "2. Every peso amount you mention must appear in the JSON. Do not compute new totals.",
    "3. If a list is empty, say there are no records for it.",
    "4. Do not judge spending categories as good or bad; describe them neutrally.",
    "5. Do not give medical, legal, or financial advice.",
    `6. Write in ${langName}.`,
    `7. This is a ${kind} summary. Output plain text with short lines/bullets only, no markdown headings.`,
  ].join("\n");
}

function extractWorkersAIResponse(result: unknown): string {
  if (!result || typeof result !== "object") return "";
  const r = result as Record<string, unknown>;
  if (typeof r.response === "string") return r.response;
  if (Array.isArray(r.choices) && r.choices[0]) {
    const choice = r.choices[0] as { message?: { content?: unknown } };
    if (typeof choice.message?.content === "string") return choice.message.content;
  }
  if (typeof r.result === "string") return r.result;
  return "";
}

export interface InsightView {
  kind: "daily" | "weekly";
  periodStart: string;
  periodEnd: string;
  language: LanguageCode;
  summaryText: string;
  snapshot: DailySnapshot | WeeklySnapshot;
  provider: string;
  model: string;
  isDemo: boolean;
  generatedAt: string | null;
  generated: boolean;
  generationCount: number;
  fallbackReason?: string;
}

export async function readInsightView(
  db: PersonalDb,
  ctx: PersonalContext,
  input: { kind: "daily" | "weekly"; date: string; language: LanguageCode; timezone: string }
): Promise<InsightView> {
  const tz = normalizeTimeZone(input.timezone);
  const snapshot =
    input.kind === "daily"
      ? await buildDailySnapshot(db, ctx, input.date, tz)
      : await buildWeeklySnapshot(db, ctx, input.date, tz);
  const periodStart = input.kind === "daily" ? input.date : (snapshot as WeeklySnapshot).weekStart;
  const periodEnd = input.kind === "daily" ? input.date : (snapshot as WeeklySnapshot).weekEnd;

  const stored = await getLatestStoredInsight(
    db,
    ctx,
    input.kind,
    periodStart,
    periodEnd,
    input.language
  );
  if (stored) {
    return {
      kind: input.kind,
      periodStart,
      periodEnd,
      language: input.language,
      summaryText: stored.summaryText,
      snapshot: stored.snapshot as unknown as DailySnapshot | WeeklySnapshot,
      provider: stored.provider,
      model: stored.model,
      isDemo: stored.isDemo,
      generatedAt: stored.generatedAt,
      generated: true,
      generationCount: stored.generationCount,
    };
  }

  const deterministic =
    input.kind === "daily"
      ? buildDeterministicDailySummary(snapshot as DailySnapshot, input.language)
      : buildDeterministicWeeklySummary(snapshot as WeeklySnapshot, input.language);

  return {
    kind: input.kind,
    periodStart,
    periodEnd,
    language: input.language,
    summaryText: deterministic,
    snapshot,
    provider: "records_only",
    model: "solvia-deterministic-v1",
    isDemo: true,
    generatedAt: null,
    generated: false,
    generationCount: 0,
  };
}

export async function generateInsight(
  db: PersonalDb,
  env: Env,
  ctx: PersonalContext,
  input: { kind: "daily" | "weekly"; date: string; language: LanguageCode; timezone: string; now: Date }
) {
  const tz = normalizeTimeZone(input.timezone);
  const snapshot =
    input.kind === "daily"
      ? await buildDailySnapshot(db, ctx, input.date, tz)
      : await buildWeeklySnapshot(db, ctx, input.date, tz);
  const periodStart = input.kind === "daily" ? input.date : (snapshot as WeeklySnapshot).weekStart;
  const periodEnd = input.kind === "daily" ? input.date : (snapshot as WeeklySnapshot).weekEnd;

  const deterministic =
    input.kind === "daily"
      ? buildDeterministicDailySummary(snapshot as DailySnapshot, input.language)
      : buildDeterministicWeeklySummary(snapshot as WeeklySnapshot, input.language);

  const nowIso = input.now.toISOString();
  const liveRequested = (env.AI_PROVIDER || "").toLowerCase() === "workers_ai" || env.AI_MODE === "live";
  const modelId = env.AI_MODEL || "@cf/zai-org/glm-4.7-flash";

  let summaryText = deterministic;
  let provider = "demo";
  let model = "solvia-deterministic-v1";
  let isDemo = true;
  let fallbackReason: string | undefined;
  let inputTokens = estimateTokens(JSON.stringify(snapshot));
  let outputTokens = estimateTokens(deterministic);
  let requestStatus: "completed" | "failed" = "completed";
  let usedLiveModel = false;

  if (liveRequested && env.AI) {
    const prompt = buildInsightPrompt(input.kind, input.language);
    try {
      const result = await env.AI.run(modelId as keyof AiModels, {
        messages: [
          { role: "system", content: prompt },
          { role: "user", content: JSON.stringify(snapshot) },
        ],
        max_tokens: 600,
        temperature: 0.2,
      } as never);
      const rawText = extractWorkersAIResponse(result).trim();
      const check = validateNarrativeAgainstSnapshot(rawText, snapshot);
      if (rawText && check.ok) {
        summaryText = rawText;
        provider = "workers_ai";
        model = modelId;
        isDemo = false;
        usedLiveModel = true;
        inputTokens = estimateTokens(prompt + JSON.stringify(snapshot));
        outputTokens = estimateTokens(rawText);
      } else {
        fallbackReason = check.ok ? "Workers AI returned an empty response." : check.reason;
        requestStatus = "failed";
      }
    } catch {
      fallbackReason = "Workers AI request failed; the record-based summary was used instead.";
      requestStatus = "failed";
    }
  } else {
    fallbackReason = "AI_MODE is demo — the summary was composed deterministically from your records without calling a live model.";
  }

  // Track actual AI usage (including demo-mode generations so usage is visible).
  await db
    .insert(aiUsage)
    .values({
      id: crypto.randomUUID(),
      workspaceId: ctx.workspaceId,
      userId: ctx.ownerUserId,
      provider: usedLiveModel ? provider : "demo_insights",
      model,
      modelId: model,
      requestStatus,
      inputTokens,
      outputTokens,
      estimatedCostUsd: usedLiveModel ? estimateCostUsd(inputTokens, outputTokens, false) : 0,
      estimatedCost: usedLiveModel ? estimateCostUsd(inputTokens, outputTokens, false) : 0,
      isDemo: !usedLiveModel,
      createdAt: nowIso,
      updatedAt: nowIso,
    })
    .catch(() => null);

  const snapshotJson = JSON.stringify(snapshot);
  const existing = await db
    .select({ id: personalInsights.id, generationCount: personalInsights.generationCount })
    .from(personalInsights)
    .where(
      and(
        eq(personalInsights.workspaceId, ctx.workspaceId),
        eq(personalInsights.ownerUserId, ctx.ownerUserId),
        eq(personalInsights.kind, input.kind),
        eq(personalInsights.periodStart, periodStart),
        eq(personalInsights.periodEnd, periodEnd),
        eq(personalInsights.language, input.language)
      )
    )
    .limit(1);

  if (existing[0]) {
    await db
      .update(personalInsights)
      .set({
        snapshotJson,
        summaryText,
        provider,
        model,
        isDemo,
        generationCount: sql`${personalInsights.generationCount} + 1`,
        generatedAt: nowIso,
        updatedAt: nowIso,
      })
      .where(eq(personalInsights.id, existing[0].id));
  } else {
    await db.insert(personalInsights).values({
      id: crypto.randomUUID(),
      workspaceId: ctx.workspaceId,
      ownerUserId: ctx.ownerUserId,
      kind: input.kind,
      periodStart,
      periodEnd,
      language: input.language,
      snapshotJson,
      summaryText,
      provider,
      model,
      isDemo,
      generationCount: 1,
      generatedAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  const rows = await db
    .select()
    .from(personalInsights)
    .where(
      and(
        eq(personalInsights.workspaceId, ctx.workspaceId),
        eq(personalInsights.ownerUserId, ctx.ownerUserId),
        eq(personalInsights.kind, input.kind),
        eq(personalInsights.periodStart, periodStart),
        eq(personalInsights.periodEnd, periodEnd),
        eq(personalInsights.language, input.language)
      )
    )
    .limit(1);
  const saved = serializeInsight(rows[0]);

  return {
    insight: {
      ...saved,
      periodStart,
      periodEnd,
      generated: true,
      language: input.language,
      snapshot,
    } as InsightView & Record<string, unknown>,
    generation: {
      usedLiveModel,
      provider,
      model,
      isDemo,
      fallbackReason: fallbackReason ?? null,
      usageRecorded: true,
    },
  };
}

export function resolveInsightPeriod(kind: "daily" | "weekly", date: string) {
  if (kind === "daily") return { start: date, end: date };
  const w = weekRangeOfDateString(date);
  return { start: w.start, end: w.end };
}

export function unusedSignedAmountHelper(minor: number, currency: string) {
  return signedAmount(minor, currency);
}
