// AI Business Assistant for Phase 5.
//
// Facts are ALWAYS computed from the caller's authorised business workspace
// (every query is scoped by workspaceId). The deterministic composer runs in
// every mode; a live Workers AI model is only called when explicitly configured
// (AI_PROVIDER=workers_ai or AI_MODE=live with the env.AI binding) and its
// narrative is only used if it passes a figure + safety guard. Mock mode
// (AI_MODE=mock, used by automated tests) never calls a live model.

import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import {
  aiUsage,
  businessCustomers,
  businessTransactions,
} from "../../../worker/db/schema";
import type { BusinessRequestContext } from "./context";
import {
  getBusinessOverview,
} from "./queries";
import {
  previousBusinessRange,
  resolveBusinessRange,
  type ResolvedBusinessRange,
} from "@/lib/business/dates";
import type { BusinessDatePreset } from "@/lib/business/constants";
import { formatMinor } from "@/lib/personal/money";
import { addDaysToDateString, dateStringInTz } from "@/lib/personal/timezone";
import { resolvePhase2AIProvider } from "@/lib/ai/phase2-provider-factory";
import { estimateTokens } from "@/lib/ai/ai-usage";
import type { LanguageCode } from "@/types/domain";

export type BusinessAssistantIntent =
  | "sales_summary"
  | "expense_categories"
  | "top_products"
  | "compare_periods"
  | "inactive_customers"
  | "expense_trends"
  | "organizing_tips"
  | "week_transactions"
  | "performance_summary"
  | "explain_calculation"
  | "out_of_scope";

export interface BusinessCalculation {
  label: string;
  formula: string;
  valueMinor?: number;
  valueNumber?: number;
}

export interface BusinessAssistantAnswer {
  intent: BusinessAssistantIntent;
  language: LanguageCode;
  question: string;
  answer: string;
  facts: string[];
  suggestions: string[];
  calculations: BusinessCalculation[];
  dateRange: { preset: string; from: string; to: string; label: string; timezone: string };
  previousRange: { from: string; to: string };
  provider: "demo" | "workers_ai";
  model: string;
  isDemo: boolean;
  mode: "deterministic" | "live_ai";
  fallbackReason?: string;
  disclaimers: string[];
  generatedAt: string;
}

const DISCLAIMERS = [
  "Recorded facts come only from this business workspace's saved records for the date range shown.",
  "This is a simplified operating summary, not audited financial statements and not official tax or legal advice.",
];

export function detectBusinessIntent(question: string): BusinessAssistantIntent {
  const q = question.toLowerCase();
  if (/\b(bir|tax|taxable|audited|audit|legal|compliance|vat|withholding|income tax|permit|dti|mayor'?s permit)\b/.test(q)) {
    return "out_of_scope";
  }
  if (/\b(how did you (calculate|compute|get)|how (is|was) .* (calculated|computed)|paano mo (nakuha|kinompute|kinuwenta|nakuha)|explain (the )?calculation|formula|calculation)\b/.test(q)) {
    return "explain_calculation";
  }
  if (/\b(without (a )?(recent )?purchas|no (recent )?(purchase|transaction)|inactive customer|hindi (pa)?bumili|walang (bagong )?bili|dormant|follow up customer|customers? (na )?walang)\b/.test(q)) {
    return "inactive_customers";
  }
  if (/\b(compare|comparison|ikukumpara|ikumpara|vs\.?|versus|kumpara|last month)\b/.test(q)) {
    return "compare_periods";
  }
  if (/\b(top|best[- ]?sell|pinakamabenta|pinakamalaking kita|highest revenue|top revenue|bestseller|best seller|product performance|service performance)\b/.test(q)) {
    return "top_products";
  }
  if (/\b(biggest expense|largest expense|expense categor|where (is|did) .*spend|pinakamalaki(ng)? gastos|saan (napupunta|pumupunta) .*gastos|gastos.*categor)\b/.test(q)) {
    return "expense_categories";
  }
  if (/\b(expense trend|spending trend|gastos trend|trend ng gastos|expense pattern|pagtaas.*gastos)\b/.test(q)) {
    return "expense_trends";
  }
  if (/\b(tips?|organi[sz]e|organi[sz]ing|paano .*(ayusin|organisahin|i-organize)|payo|advice|mungkahi|suggestion)\b/.test(q)) {
    return "organizing_tips";
  }
  if (/\b(this week|ngayong linggo|linggong ito|week'?s transactions|transactions? (this|ngayong) week|weekly (sales|summary))\b/.test(q)) {
    return "week_transactions";
  }
  if (/\b(sales|revenue|benta|kita|tubo|income|how much|magkano)\b/.test(q)) {
    return "sales_summary";
  }
  if (/\b(performance|summary|overview|how('?s| is) (my|the) business|kumusta|buod)\b/.test(q)) {
    return "performance_summary";
  }
  // Default: a general checked summary from the selected range.
  return "performance_summary";
}

function resolveQuestionRange(
  question: string,
  input: { preset?: string | null; from?: string | null; to?: string | null; timezone: string; now: Date }
): ResolvedBusinessRange {
  // Explicit request parameters win.
  if (input.preset || (input.from && input.to)) {
    return resolveBusinessRange({
      preset: input.preset,
      from: input.from,
      to: input.to,
      timezone: input.timezone,
      now: input.now,
    });
  }
  const q = question.toLowerCase();
  const preset: BusinessDatePreset = /\b(last month|nakaraang buwan|noong nakaraang buwan)\b/.test(q)
    ? "last_month"
    : /\b(this week|ngayong linggo|linggong ito)\b/.test(q)
      ? "this_week"
      : /\b(this year|ngayong taon|sa taong ito|for the year)\b/.test(q)
        ? "this_year"
        : /\b(today|ngayon|ngayong araw)\b/.test(q)
          ? "today"
          : "this_month";
  return resolveBusinessRange({ preset, timezone: input.timezone, now: input.now });
}

export async function askBusinessAssistant(
  ctx: BusinessRequestContext,
  input: {
    question: string;
    language: "auto" | "en" | "fil" | "taglish";
    preset?: string;
    from?: string;
    to?: string;
    timezone?: string;
    now?: Date;
  }
): Promise<BusinessAssistantAnswer> {
  const { db, workspaceId, env } = ctx;
  const now = input.now ?? new Date();
  const timezone = input.timezone || ctx.timezone;
  const lang: LanguageCode =
    input.language === "auto" ? ctx.language : input.language;
  const question = input.question.trim();
  const intent = detectBusinessIntent(question);

  const range = resolveQuestionRange(question, {
    preset: input.preset,
    from: input.from,
    to: input.to,
    timezone,
    now,
  });
  const previous = previousBusinessRange(range);

  const overview = await getBusinessOverview(db, workspaceId, range, previous, now);
  const summary = overview.summary;
  const prev = overview.previous;

  // ---- Inactive customers (no purchase in the last 60 days) -----------------
  const today = dateStringInTz(now, timezone);
  const cutoff = addDaysToDateString(today, -60);
  const activeCustomers = await db
    .select({ id: businessCustomers.id, name: businessCustomers.name, createdAt: businessCustomers.createdAt })
    .from(businessCustomers)
    .where(and(eq(businessCustomers.workspaceId, workspaceId), isNull(businessCustomers.archivedAt)));
  const lastPurchaseRows = await db
    .select({ customerId: businessTransactions.customerId, transactionDate: businessTransactions.transactionDate })
    .from(businessTransactions)
    .where(and(eq(businessTransactions.workspaceId, workspaceId), isNotNull(businessTransactions.customerId)))
    .orderBy(desc(businessTransactions.transactionDate));
  const lastPurchase = new Map<string, string>();
  for (const row of lastPurchaseRows) {
    if (row.customerId && !lastPurchase.has(row.customerId)) {
      lastPurchase.set(row.customerId, row.transactionDate);
    }
  }
  const inactiveCustomers = activeCustomers
    .map((c) => ({ ...c, lastPurchaseDate: lastPurchase.get(c.id) ?? null }))
    .filter((c) => !c.lastPurchaseDate || c.lastPurchaseDate < cutoff)
    .sort((a, b) => (a.lastPurchaseDate ?? "").localeCompare(b.lastPurchaseDate ?? ""))
    .slice(0, 10);

  // ---- Deterministic composition per intent --------------------------------
  const money = (minor: number) => formatMinor(minor, "PHP");
  const facts: string[] = [];
  const suggestions: string[] = [];
  const calculations: BusinessCalculation[] = [];
  const fil = lang === "fil";
  const factsHeading = lang === "taglish" ? "Nakatalang facts" : fil ? "Mga nakatalang facts" : "Recorded facts";
  const suggHeading = lang === "taglish" ? "Mga mungkahi" : fil ? "Mga mungkahi" : "Suggestions";

  const baseCalculations: BusinessCalculation[] = [
    { label: "Net sales", formula: "Gross sales − Discounts (= sum of recorded transaction totals)", valueMinor: summary.netSalesMinor },
    { label: "Net sales after refunds", formula: "Net sales − Refunds recorded in period", valueMinor: summary.netSalesAfterRefundsMinor },
    { label: "Other income", formula: "Sum of manually recorded additional income in period", valueMinor: summary.otherIncomeMinor },
    { label: "Recorded expenses", formula: "Sum of non-archived expenses dated in period", valueMinor: summary.expensesMinor },
    {
      label: "Net operating result",
      formula: "Net sales after refunds + Other income − Recorded expenses",
      valueMinor: summary.netOperatingResultMinor,
    },
  ];

  facts.push(
    lang === "fil"
      ? `Saklaw ng petsa: ${range.from} hanggang ${range.to} (timezone ${range.timezone}).`
      : `Date range used: ${range.from} to ${range.to} (${range.timezone}).`
  );
  facts.push(
    `Net sales: ${money(summary.netSalesMinor)} from ${summary.transactionCount} recorded transaction${summary.transactionCount === 1 ? "" : "s"} (gross ${money(summary.grossSalesMinor)}, discounts ${money(summary.discountsMinor)}).`
  );
  if (summary.refundsMinor > 0) facts.push(`Refunds recorded in period: ${money(summary.refundsMinor)}.`);
  facts.push(`Additional income recorded: ${money(summary.otherIncomeMinor)}.`);
  facts.push(`Recorded expenses: ${money(summary.expensesMinor)}.`);
  facts.push(`Net operating result (simplified): ${money(summary.netOperatingResultMinor)}.`);
  if (summary.receivablesMinor > 0) facts.push(`Outstanding balances (receivables): ${money(summary.receivablesMinor)}.`);

  let answerFocus = "";

  if (overview.counts.transactions + overview.counts.income + overview.counts.expenses === 0) {
    answerFocus =
      lang === "fil"
        ? "Wala pang naka-record na sales, income, o expenses sa business workspace na ito. Mag-record muna ng unang transaksyon para makabuo ako ng buod mula sa totoong datos."
        : "No sales, income, or expenses have been recorded in this business workspace yet. Record your first transaction and I can summarize real numbers for you.";
    suggestions.push(
      "Open Business → Sales (New sale) to record your first transaction. Everything I report will then come from saved records."
    );
    return finalizeAnswer(ctx, {
      intent,
      language: lang,
      question,
      range,
      previous,
      facts,
      suggestions,
      calculations: baseCalculations,
      answer: composeAnswer({ lang, factsHeading, suggHeading, focus: answerFocus, facts, suggestions }),
      env,
      now,
      snapshotForGuard: { summary, counts: overview.counts },
      skipLive: true,
    });
  }

  if (intent === "sales_summary" || intent === "week_transactions") {
    answerFocus =
      lang === "fil"
        ? `Sa ${range.from}–${range.to}, ang net sales ay ${money(summary.netSalesMinor)} mula sa ${summary.transactionCount} transaksyon.`
        : `For ${range.from}–${range.to}, net sales were ${money(summary.netSalesMinor)} from ${summary.transactionCount} recorded transaction${summary.transactionCount === 1 ? "" : "s"} (average ${money(summary.averageTransactionMinor)} each).`;
    const active = overview.series.filter((s) => s.transactionCount > 0);
    if (active.length > 0) {
      const topDay = [...active].sort((a, b) => b.netSalesMinor - a.netSalesMinor)[0];
      facts.push(`Highest sales bucket: ${topDay.label} (${topDay.from}) with ${money(topDay.netSalesMinor)} net sales.`);
    }
    if (overview.topItems.length > 0) {
      facts.push(
        `Top item by recorded line revenue: ${overview.topItems[0].name} (${money(overview.topItems[0].revenueMinor)}, qty ${overview.topItems[0].quantity}).`
      );
    }
    if (summary.transactionCount === 0) {
      suggestions.push("No transactions fall inside this date range. Try another date range or record the sale first.");
    } else if (summary.receivablesMinor > 0) {
      suggestions.push(`You have ${money(summary.receivablesMinor)} in unpaid balances — review Transactions filtered by Partially paid / Unpaid.`);
    }
  } else if (intent === "expense_categories") {
    const cats = overview.expensesByCategory;
    answerFocus = lang === "fil"
      ? `Ang naka-record na gastos sa ${range.from}–${range.to} ay ${money(summary.expensesMinor)}.`
      : `Recorded expenses for ${range.from}–${range.to} total ${money(summary.expensesMinor)} across ${cats.length} categor${cats.length === 1 ? "y" : "ies"}.`;
    if (cats.length === 0) {
      facts.push("No non-archived expenses are recorded in this date range.");
      suggestions.push("Record recurring costs (rent, utilities, internet) as expenses so category breakdowns are complete.");
    } else {
      for (const c of cats.slice(0, 5)) {
        const share = summary.expensesMinor > 0 ? Math.round((c.totalMinor / summary.expensesMinor) * 100) : 0;
        facts.push(`${c.category.replace(/_/g, " ")}: ${money(c.totalMinor)} (${c.count} record${c.count === 1 ? "" : "s"}, ${share}% of recorded expenses).`);
      }
      if (cats[0]) {
        suggestions.push(`Largest category is ${cats[0].category.replace(/_/g, " ")} (${money(cats[0].totalMinor)}). Review whether any receipts for it can be linked to documents for better records.`);
      }
    }
    calculations.push({ label: "Largest category share", formula: "Category total ÷ Recorded expenses", valueNumber: cats[0] && summary.expensesMinor > 0 ? Math.round((cats[0].totalMinor / summary.expensesMinor) * 100) : 0 });
  } else if (intent === "top_products") {
    answerFocus = lang === "fil"
      ? `Narito ang mga pinakamabentang item batay sa mga naka-record na line items (${range.from}–${range.to}).`
      : `Top items by recorded line revenue for ${range.from}–${range.to}:`;
    if (overview.topItems.length === 0) {
      facts.push("No product or service line items were recorded in this date range.");
      suggestions.push("Record sales with products or services selected so item performance is tracked automatically.");
    } else {
      for (const [i, item] of overview.topItems.entries()) {
        facts.push(
          `${i + 1}. ${item.name} (${item.itemType}) — ${money(item.revenueMinor)} revenue, ${item.quantity} sold.`
        );
      }
      suggestions.push("Keep selling prices in the Products/Services catalogue updated; recorded transactions keep their original price snapshots.");
    }
    calculations.push({ label: "Item revenue", formula: "Sum of line totals (qty × unit price − line discount) from saved transaction items, before transaction-level discounts", valueMinor: overview.topItems.reduce((s, i) => s + i.revenueMinor, 0) });
  } else if (intent === "compare_periods") {
    const diff = summary.netSalesMinor - prev.netSalesMinor;
    const pct = prev.netSalesMinor > 0 ? Math.round((diff / prev.netSalesMinor) * 100) : null;
    answerFocus = lang === "fil"
      ? `Paghahambing ng ${range.from}–${range.to} laban sa nakaraang panahon (${previous.from}–${previous.to}).`
      : `Comparing ${range.from}–${range.to} with the previous period ${previous.from}–${previous.to}:`;
    facts.push(`Net sales: ${money(summary.netSalesMinor)} now vs ${money(prev.netSalesMinor)} previous (${diff >= 0 ? "+" : "−"}${money(Math.abs(diff))}${pct !== null ? `, ${pct >= 0 ? "+" : ""}${pct}%` : ", no previous sales to compare"}).`);
    facts.push(`Transactions: ${summary.transactionCount} now vs ${prev.transactionCount} previous.`);
    facts.push(`Recorded expenses: ${money(summary.expensesMinor)} now vs ${money(prev.expensesMinor)} previous.`);
    facts.push(`Net operating result: ${money(summary.netOperatingResultMinor)} now vs ${money(prev.netOperatingResultMinor)} previous.`);
    calculations.push({ label: "Change vs previous period", formula: "Current net sales − Previous period net sales", valueMinor: diff });
    if (pct !== null) calculations.push({ label: "Percent change", formula: "(Current − Previous) ÷ Previous × 100", valueNumber: pct });
    suggestions.push("Use the Reports page to export both periods to CSV if you need to review the comparison in detail.");
  } else if (intent === "inactive_customers") {
    answerFocus = lang === "fil"
      ? `Mga customer na walang purchase sa nakaraang 60 araw (hanggang ${today}):`
      : `Active customers with no recorded purchase in the last 60 days (as of ${today}):`;
    facts.push(`Reference date: ${today}; inactive threshold: last purchase before ${cutoff} or never purchased.`);
    if (inactiveCustomers.length === 0) {
      facts.push("Every active customer has a recorded purchase within the last 60 days (or no active customers exist yet).");
    } else {
      for (const c of inactiveCustomers) {
        facts.push(
          c.lastPurchaseDate
            ? `${c.name} — last recorded purchase ${c.lastPurchaseDate}.`
            : `${c.name} — no recorded purchase yet (customer added ${c.createdAt.slice(0, 10)}).`
        );
      }
      suggestions.push("Consider a simple follow-up message to these customers. This list is based only on recorded transactions in this workspace.");
    }
    calculations.push({ label: "Inactive threshold date", formula: "Today − 60 days", valueNumber: 60 });
    calculations.push({ label: "Active customers checked", formula: "Non-archived customers in this workspace", valueNumber: activeCustomers.length });
  } else if (intent === "expense_trends") {
    const withExpenses = overview.series.filter((s) => s.expensesMinor > 0);
    answerFocus = lang === "fil"
      ? `Trend ng naka-record na gastos sa ${range.from}–${range.to} (kabuuan ${money(summary.expensesMinor)}).`
      : `Recorded expense trend for ${range.from}–${range.to} (total ${money(summary.expensesMinor)}):`;
    if (withExpenses.length === 0) {
      facts.push("No expenses are recorded in this date range, so there is no trend to show yet.");
    } else {
      const peak = [...withExpenses].sort((a, b) => b.expensesMinor - a.expensesMinor)[0];
      const avg = Math.round(summary.expensesMinor / overview.series.length);
      for (const s of withExpenses.slice(0, 8)) facts.push(`${s.label} (${s.from}): ${money(s.expensesMinor)}.`);
      if (withExpenses.length > 8) facts.push(`…and ${withExpenses.length - 8} more buckets with expenses.`);
      facts.push(`Peak bucket: ${peak.label} (${peak.from}) at ${money(peak.expensesMinor)}. Average per bucket: ${money(avg)}.`);
    }
    calculations.push({ label: "Average expense per bucket", formula: "Recorded expenses ÷ Number of buckets in range", valueMinor: overview.series.length > 0 ? Math.round(summary.expensesMinor / overview.series.length) : 0 });
    suggestions.push("Record expenses on the date they were paid so trends line up with your sales periods.");
  } else if (intent === "organizing_tips") {
    answerFocus = lang === "fil"
      ? "Mga mungkahi para mas maayos ang business records (hindi ito tax o legal na payo):"
      : "Practical organizing suggestions based on what is missing in this workspace's records (not tax or legal advice):";
    if (overview.counts.transactions === 0) suggestions.push("Record sales as transactions with line items so reports and dashboards populate automatically.");
    if (overview.counts.expenses === 0) suggestions.push("Start recording recurring costs (rent, utilities, internet) under Expenses, and attach receipts from Documents.");
    if (overview.counts.customers === 0) suggestions.push("Add repeat customers so you can track purchase history and follow-ups.");
    if (overview.counts.products + overview.counts.services === 0) suggestions.push("Add your products and services to the catalogue so sales are faster to record and item performance is tracked.");
    if (summary.receivablesMinor > 0) suggestions.push(`Follow up on ${money(summary.receivablesMinor)} in outstanding balances shown under partially paid or unpaid transactions.`);
    suggestions.push("Review pending AI/document drafts before approving them; nothing is saved to your records without approval.");
    suggestions.push("Use Reports → Export CSV or Print at month end as a personal record-keeping habit. Consider a qualified accountant for official tax filings.");
    facts.push(`Current workspace totals: ${overview.counts.transactions} transactions, ${overview.counts.customers} active customers, ${overview.counts.products} products, ${overview.counts.services} services, ${overview.counts.expenses} expense records, ${overview.counts.income} income records.`);
  } else if (intent === "explain_calculation") {
    answerFocus = lang === "fil"
      ? "Narito ang mga formula na ginamit ko para sa mga numerong ito:"
      : "Here is how each figure was calculated from saved records:";
    for (const calc of baseCalculations) {
      facts.push(`${calc.label} = ${calc.formula} → ${calc.valueMinor !== undefined ? money(calc.valueMinor) : calc.valueNumber}.`);
    }
  } else if (intent === "out_of_scope") {
    answerFocus = lang === "fil"
      ? "Hindi ako nagbibigay ng tax, legal, o compliance na payo at hindi ako nag-ce-certify ng BIR compliance. Narito lamang ang mga naka-record na numero para sa iyong sanggunian; kumonsulta sa kwalipikadong accountant para sa opisyal na tax filing."
      : "I can't give tax, legal, or BIR compliance conclusions. I can only show the figures recorded in this workspace for reference — please consult a qualified accountant or tax professional for official filings.";
    facts.push(`For reference only (${range.from}–${range.to}): net sales ${money(summary.netSalesMinor)}, additional income ${money(summary.otherIncomeMinor)}, recorded expenses ${money(summary.expensesMinor)}, net operating result ${money(summary.netOperatingResultMinor)}.`);
    suggestions.push("Bring the Reports → Profit & loss overview export to your accountant for official tax computation.");
  } else {
    // performance_summary (default)
    answerFocus = lang === "fil"
      ? `Buod ng performance ng business para sa ${range.from}–${range.to}:`
      : `Business performance summary for ${range.from}–${range.to}:`;
    if (overview.expensesByCategory[0]) {
      facts.push(`Biggest expense category: ${overview.expensesByCategory[0].category.replace(/_/g, " ")} (${money(overview.expensesByCategory[0].totalMinor)}).`);
    }
    if (overview.topItems[0]) {
      facts.push(`Top item by recorded revenue: ${overview.topItems[0].name} (${money(overview.topItems[0].revenueMinor)}, qty ${overview.topItems[0].quantity}).`);
    }
    if (summary.transactionCount > 0) {
      suggestions.push("Ask me to compare this period with the previous one, show top products, or identify customers without a recent purchase.");
    } else {
      suggestions.push("There are no sales transactions in this date range; try This month or This year in the date selector.");
    }
  }

  const answer = composeAnswer({ lang, factsHeading, suggHeading, focus: answerFocus, facts, suggestions });

  return finalizeAnswer(ctx, {
    intent,
    language: lang,
    question,
    range,
    previous,
    facts,
    suggestions,
    calculations: baseCalculations.length > 0 ? baseCalculations : calculations,
    answer,
    env,
    now,
    snapshotForGuard: { summary, previous: overview.previous, topItems: overview.topItems, expensesByCategory: overview.expensesByCategory, range: { from: range.from, to: range.to } },
    skipLive: intent === "out_of_scope",
    extraCalculations: calculations,
  });
}

function composeAnswer(input: {
  lang: LanguageCode;
  factsHeading: string;
  suggHeading: string;
  focus: string;
  facts: string[];
  suggestions: string[];
}): string {
  const { lang, factsHeading, suggHeading, focus, facts, suggestions } = input;
  const lines: string[] = [focus, "", `${factsHeading}:`];
  for (const f of facts) lines.push(`• ${f}`);
  if (suggestions.length > 0) {
    lines.push("", `${suggHeading}:`);
    for (const s of suggestions) lines.push(`• ${s}`);
  }
  if (lang === "fil") {
    lines.push("", "Paalala: Ang mga numerong ito ay mula lamang sa mga naka-record na transaksyon, kita, refund, at gastos sa itaas na saklaw ng petsa. Hindi ito audited financial statement o opisyal na payo sa buwis.");
  } else if (lang === "taglish") {
    lines.push("", "Paalala: Ang numbers na ito ay galing lang sa mga naka-record na transactions, income, refunds, at expenses sa date range sa itaas. Hindi ito audited financial statement o official tax advice.");
  } else {
    lines.push("", "Note: These figures come only from the saved transactions, income, refunds, and expenses in the date range above. This is a simplified summary, not an audited financial statement or official tax advice.");
  }
  return lines.join("\n");
}

async function finalizeAnswer(
  ctx: BusinessRequestContext,
  input: {
    intent: BusinessAssistantIntent;
    language: LanguageCode;
    question: string;
    range: ResolvedBusinessRange;
    previous: { from: string; to: string };
    facts: string[];
    suggestions: string[];
    calculations: BusinessCalculation[];
    extraCalculations?: BusinessCalculation[];
    answer: string;
    env: BusinessRequestContext["env"];
    now: Date;
    snapshotForGuard: unknown;
    skipLive?: boolean;
  }
): Promise<BusinessAssistantAnswer> {
  const { env } = ctx;
  const base = resolvePhase2AIProvider(env);
  const config = base.config;
  let answerText = input.answer;
  let provider: "demo" | "workers_ai" = "demo";
  let model = "solvia-business-deterministic-v1";
  let isDemo = true;
  let mode: "deterministic" | "live_ai" = "deterministic";
  let fallbackReason: string | undefined;
  const inputTokens = estimateTokens(JSON.stringify(input.snapshotForGuard));
  let outputTokens = estimateTokens(answerText);
  let requestStatus: "completed" | "failed" = "completed";

  const liveConfigured =
    config.mode === "live" && Boolean(env.AI) && !input.skipLive && base.provider.id === "workers_ai";

  if (liveConfigured) {
    const systemPrompt = [
      "You are SOLVIA AI's Business Assistant for a small business in the Philippines.",
      "Rewrite the provided deterministic business answer so it reads naturally in the requested language.",
      "Hard rules:",
      "1. Use ONLY the facts and numbers in the JSON provided. Never invent amounts, counts, customers, products, or dates.",
      "2. Every peso amount you mention must be copied exactly from the JSON 'facts' or 'answer' fields.",
      "3. Keep recorded facts and suggestions clearly separated.",
      "4. Do not give tax, legal, BIR compliance, or audited-profit conclusions.",
      `5. Requested language: ${input.language === "fil" ? "Filipino (Tagalog)" : input.language === "taglish" ? "Taglish (mixed Filipino and English)" : "English"}.`,
      "6. Plain text only, concise, no markdown headings.",
    ].join("\n");
    try {
      const result = await base.provider.generateResponse({
        modelId: config.chatModel,
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: JSON.stringify({
              question: input.question,
              intent: input.intent,
              dateRange: input.range,
              answer: input.answer,
              facts: input.facts,
              suggestions: input.suggestions,
              calculations: input.calculations,
            }),
          },
        ],
        workspaceType: "business",
        workspaceName: ctx.workspaceName,
        language: input.language,
        maxOutputTokens: 800,
      });
      const rawText = (result.content || "").trim();
      const check = validateBusinessNarrative(rawText, input.answer, input.facts);
      if (check.ok) {
        answerText = rawText;
        provider = "workers_ai";
        model = config.chatModel;
        isDemo = false;
        mode = "live_ai";
        outputTokens = estimateTokens(rawText);
      } else {
        fallbackReason = check.reason;
        requestStatus = "failed";
      }
    } catch {
      fallbackReason = "Workers AI request failed; the record-based answer was used instead.";
      requestStatus = "failed";
    }
  } else {
    fallbackReason = input.skipLive
      ? "This topic is answered deterministically from recorded data only (no live AI rewrite)."
      : "AI_MODE is not live — the answer was composed deterministically from saved records without calling a live model.";
  }

  const nowIso = input.now.toISOString();
  await ctx.db
    .insert(aiUsage)
    .values({
      id: crypto.randomUUID(),
      workspaceId: ctx.workspaceId,
      userId: ctx.actorUserId,
      provider: mode === "live_ai" ? "workers_ai" : "demo_business_assistant",
      model,
      modelId: model,
      requestStatus,
      inputTokens,
      outputTokens,
      estimatedCostUsd: mode === "live_ai" ? 0 : 0,
      estimatedCost: 0,
      isDemo: mode !== "live_ai",
      createdAt: nowIso,
      updatedAt: nowIso,
    })
    .catch(() => null);

  return {
    intent: input.intent,
    language: input.language,
    question: input.question,
    answer: answerText,
    facts: input.facts,
    suggestions: input.suggestions,
    calculations: [...(input.extraCalculations ?? [])].length > 0
      ? dedupeCalculations([...input.calculations, ...(input.extraCalculations ?? [])])
      : input.calculations,
    dateRange: {
      preset: input.range.preset,
      from: input.range.from,
      to: input.range.to,
      label: input.range.label,
      timezone: input.range.timezone,
    },
    previousRange: input.previous,
    provider,
    model,
    isDemo,
    mode,
    fallbackReason,
    disclaimers: DISCLAIMERS,
    generatedAt: nowIso,
  };
}

function dedupeCalculations(list: BusinessCalculation[]): BusinessCalculation[] {
  const seen = new Set<string>();
  const out: BusinessCalculation[] = [];
  for (const c of list) {
    const key = `${c.label}|${c.formula}|${c.valueMinor ?? ""}|${c.valueNumber ?? ""}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(c);
    }
  }
  return out;
}

/**
 * Guards a live-AI rewrite of a business answer:
 * - no tax / BIR / legal / audited-profit claims;
 * - must not be empty or huge;
 * - every peso amount mentioned must already appear in the deterministic
 *   answer/facts (which themselves come from scoped DB records).
 */
export function validateBusinessNarrative(
  narrative: string,
  deterministicAnswer: string,
  facts: string[]
): { ok: true } | { ok: false; reason: string } {
  const text = narrative.trim();
  if (text.length < 20) return { ok: false, reason: "AI response was too short." };
  if (text.length > 6000) return { ok: false, reason: "AI response was too long." };
  if (/\b(bir|bureau of internal revenue|taxable income|audited profit|tax compliance|file your taxes|withholding tax)\b/i.test(text)) {
    return { ok: false, reason: "AI response made a tax/compliance claim; record-based answer used instead." };
  }
  const allowedMinor = new Set<number>();
  const amountRegex = /(?:₱|PHP\s*|php\s*)(\d[\d,]*(?:\.\d{1,2})?)|(\d[\d,]*(?:\.\d{1,2})?)\s*(?:pesos?|PHP)\b/gi;
  const source = `${deterministicAnswer}\n${facts.join("\n")}`;
  let m: RegExpExecArray | null;
  while ((m = amountRegex.exec(source)) !== null) {
    const raw = (m[1] ?? m[2]).replace(/,/g, "");
    const [whole, frac = ""] = raw.split(".");
    allowedMinor.add(Number(whole) * 100 + Number((frac + "00").slice(0, 2)));
  }
  amountRegex.lastIndex = 0;
  while ((m = amountRegex.exec(text)) !== null) {
    const raw = (m[1] ?? m[2]).replace(/,/g, "");
    const [whole, frac = ""] = raw.split(".");
    const minor = Number(whole) * 100 + Number((frac + "00").slice(0, 2));
    if (!allowedMinor.has(minor)) {
      return { ok: false, reason: `AI narrative introduced an unverified amount (${m[0]}).` };
    }
  }
  return { ok: true };
}
