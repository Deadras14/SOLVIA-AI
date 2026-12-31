import React, { useMemo, useState } from "react";
import {
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Info,
  RefreshCw,
  Sparkles,
  TrendingDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { usePersonalI18n } from "@/features/personal/context";
import { PersonalLayout } from "@/features/personal/PersonalLayout";
import {
  ErrorBlock,
  InlineNotice,
  LoadingBlock,
  ProgressBar,
  SectionCard,
  SegmentedTabs,
} from "@/features/personal/ui";
import { useAsyncData } from "@/features/personal/use-async";
import {
  errorMessage,
  generateInsight,
  getDailyInsight,
  getClientTimeZone,
  getWeeklyInsight,
  type DailySnapshot,
  type InsightGenerationInfo,
  type InsightView,
  type SnapshotTaskItem,
  type WeeklySnapshot,
} from "@/lib/personal/api";
import { formatDate, formatDateTime, formatMoney } from "@/lib/personal/format";
import { addDaysToDateString, todayInTz } from "@/lib/personal/timezone";

type InsightKind = "daily" | "weekly";

function itemMeta(kind: "task" | "reminder", item: Record<string, unknown>, tz: string, language: string): string {
  if (kind === "task") {
    const parts: string[] = [];
    if (typeof item.priority === "string") parts.push(item.priority);
    if (typeof item.status === "string") parts.push(item.status.replace(/_/g, " "));
    if (typeof item.dueAt === "string" && item.dueAt) {
      parts.push(`due ${formatDateTime(item.dueAt, tz, language)}`);
    }
    if (typeof item.completedAt === "string" && item.completedAt) {
      parts.push(`done ${formatDateTime(item.completedAt, tz, language)}`);
    }
    return parts.join(" · ");
  }
  const remindAt = typeof item.remindAt === "string" ? item.remindAt : "";
  return remindAt ? formatDateTime(remindAt, tz, language) : "";
}

function SnapshotItems({
  items,
  emptyLabel,
  kind,
  tz,
  language,
}: {
  items: Array<SnapshotTaskItem | { title: string; remindAt?: string; status?: string }>;
  emptyLabel: string;
  kind: "task" | "reminder";
  tz: string;
  language: string;
}) {
  if (items.length === 0) {
    return <p className="text-xs text-[#777780]">{emptyLabel}</p>;
  }
  return (
    <ul className="space-y-1.5">
      {items.map((item, index) => {
        const meta = itemMeta(kind, item as Record<string, unknown>, tz, language);
        return (
          <li
            key={`${item.title}-${index}`}
            className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs"
          >
            <span className="font-medium text-[#101014]">{item.title}</span>
            {meta && <span className="text-[#777780]">{meta}</span>}
          </li>
        );
      })}
    </ul>
  );
}

function CategoryBars({
  categories,
  totalMinor,
  currency,
}: {
  categories: Array<{ category: string; totalMinor: number; count?: number }>;
  totalMinor: number;
  currency: string;
}) {
  if (categories.length === 0) return null;
  return (
    <ul className="space-y-2">
      {categories.map((cat) => {
        const percent = totalMinor > 0 ? Math.round((cat.totalMinor / totalMinor) * 100) : 0;
        return (
          <li key={cat.category}>
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#101014]">{cat.category}</span>
              <span className="text-[#4b4b55]">
                {formatMoney(cat.totalMinor, currency)} · {percent}%
              </span>
            </div>
            <ProgressBar percent={percent} className="mt-1 h-1.5" />
          </li>
        );
      })}
    </ul>
  );
}

function BudgetBars({
  budgets,
  currency,
  t,
}: {
  budgets: Array<{
    name: string;
    periodStart: string;
    periodEnd: string;
    totalLimitMinor: number;
    spentMinor: number;
    remainingMinor: number;
    percentUsed: number | null;
    overBudget: boolean;
  }>;
  currency: string;
  t: (key: string, vars?: Record<string, string | number>) => string;
}) {
  if (budgets.length === 0) {
    return <p className="text-xs text-[#777780]">{t("insights.noBudgets")}</p>;
  }
  return (
    <ul className="space-y-3">
      {budgets.map((budget) => (
        <li key={`${budget.name}-${budget.periodStart}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#101014]">
              {budget.name}{" "}
              <span className="font-normal text-[#777780]">
                ({budget.periodStart} – {budget.periodEnd})
              </span>
            </span>
            <span className={budget.overBudget ? "font-semibold text-rose-700" : "text-[#4b4b55]"}>
              {formatMoney(budget.spentMinor, currency)} /{" "}
              {formatMoney(budget.totalLimitMinor, currency)}
            </span>
          </div>
          <ProgressBar
            percent={budget.percentUsed ?? 0}
            tone={budget.overBudget ? "danger" : (budget.percentUsed ?? 0) >= 80 ? "warning" : "normal"}
            className="mt-1.5 h-1.5"
          />
          <p className="mt-1 text-[11px] text-[#777780]">
            {budget.overBudget
              ? t("budget.overBy", {
                  amount: formatMoney(Math.abs(budget.remainingMinor), currency),
                })
              : `${t("budget.remaining")}: ${formatMoney(budget.remainingMinor, currency)} · ${t(
                  "budget.used",
                  { percent: Math.round(budget.percentUsed ?? 0) }
                )}`}
          </p>
        </li>
      ))}
    </ul>
  );
}

function DailySnapshotView({
  snapshot,
  tz,
  language,
  t,
}: {
  snapshot: DailySnapshot;
  tz: string;
  language: string;
  t: (key: string, vars?: Record<string, string | number>) => string;
}) {
  const currency = snapshot.expenses.currency;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="rounded-2xl border border-[#E8E8E3] bg-white p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-[#4b4b55]">
            {t("insights.tasksScheduled")}
          </h3>
          <Badge variant="default">
            {snapshot.tasksScheduled.count} · {snapshot.tasksScheduled.completedCount}{" "}
            {t("insights.done")}
          </Badge>
        </div>
        <div className="mt-3">
          <SnapshotItems
            items={snapshot.tasksScheduled.items}
            emptyLabel={t("insights.noneScheduled")}
            kind="task"
            tz={tz}
            language={language}
          />
        </div>
      </div>

      <div className="rounded-2xl border border-[#E8E8E3] bg-white p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-[#4b4b55]">
            {t("insights.tasksCompleted")}
          </h3>
          <Badge variant="success">{snapshot.tasksCompleted.count}</Badge>
        </div>
        <div className="mt-3">
          <SnapshotItems
            items={snapshot.tasksCompleted.items}
            emptyLabel={t("insights.noneCompleted")}
            kind="task"
            tz={tz}
            language={language}
          />
        </div>
      </div>

      <div className="rounded-2xl border border-[#E8E8E3] bg-white p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-[#4b4b55]">
            {t("insights.remindersUpcoming")}
          </h3>
          <Badge variant="default">{snapshot.remindersUpcoming.count}</Badge>
        </div>
        <div className="mt-3">
          <SnapshotItems
            items={snapshot.remindersUpcoming.items}
            emptyLabel={t("insights.noneReminders")}
            kind="reminder"
            tz={tz}
            language={language}
          />
        </div>
      </div>

      <div className="rounded-2xl border border-[#E8E8E3] bg-white p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-[#4b4b55]">
            {t("insights.expenses")}
          </h3>
          <Badge variant="accent">
            {formatMoney(snapshot.expenses.totalMinor, currency)}
          </Badge>
        </div>
        <p className="mt-1.5 text-[11px] text-[#777780]">
          {t("insights.entries", { count: snapshot.expenses.count })}
        </p>
        {snapshot.expenses.count === 0 ? (
          <p className="mt-3 text-xs text-[#777780]">{t("insights.noExpenses")}</p>
        ) : (
          <div className="mt-3">
            <CategoryBars
              categories={snapshot.expenses.byCategory}
              totalMinor={snapshot.expenses.totalMinor}
              currency={currency}
            />
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-[#E8E8E3] bg-white p-4 lg:col-span-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-[#4b4b55]">
            {t("insights.budgets")}
          </h3>
          <Badge variant="default">{snapshot.budgets.length}</Badge>
        </div>
        <div className="mt-3">
          <BudgetBars budgets={snapshot.budgets} currency={currency} t={t} />
        </div>
      </div>
    </div>
  );
}

function WeeklySnapshotView({
  snapshot,
  tz,
  language,
  t,
}: {
  snapshot: WeeklySnapshot;
  tz: string;
  language: string;
  t: (key: string, vars?: Record<string, string | number>) => string;
}) {
  const currency = snapshot.spending.currency;
  const statusEntries = Object.entries(snapshot.remainingTasks.byStatus);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="rounded-2xl border border-[#E8E8E3] bg-white p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-[#4b4b55]">
            {t("insights.tasksCompleted")}
          </h3>
          <Badge variant="success">{snapshot.tasksCompleted.count}</Badge>
        </div>
        <div className="mt-3">
          <SnapshotItems
            items={snapshot.tasksCompleted.items}
            emptyLabel={t("insights.noneCompleted")}
            kind="task"
            tz={tz}
            language={language}
          />
        </div>
      </div>

      <div className="rounded-2xl border border-[#E8E8E3] bg-white p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-[#4b4b55]">
            {t("insights.remainingTasks")}
          </h3>
          <Badge variant="default">{snapshot.remainingTasks.count}</Badge>
        </div>
        {statusEntries.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {statusEntries.map(([status, count]) => (
              <span
                key={status}
                className="rounded-full bg-[#F1F1EC] px-2.5 py-0.5 text-[11px] font-medium text-[#4b4b55]"
              >
                {status.replace(/_/g, " ")}: {count}
              </span>
            ))}
          </div>
        )}
        <div className="mt-3">
          <SnapshotItems
            items={snapshot.remainingTasks.items}
            emptyLabel={t("insights.noneRemaining")}
            kind="task"
            tz={tz}
            language={language}
          />
        </div>
      </div>

      <div className="rounded-2xl border border-[#E8E8E3] bg-white p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-[#4b4b55]">
            {t("insights.upcomingDeadlines")}
          </h3>
          <Badge variant="default">{snapshot.upcomingDeadlines.count}</Badge>
        </div>
        <div className="mt-3">
          <SnapshotItems
            items={snapshot.upcomingDeadlines.items}
            emptyLabel={t("insights.noneDeadlines")}
            kind="task"
            tz={tz}
            language={language}
          />
        </div>
      </div>

      <div className="rounded-2xl border border-[#E8E8E3] bg-white p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-[#4b4b55]">
            {t("insights.spending")}
          </h3>
          <Badge variant="accent">{formatMoney(snapshot.spending.totalMinor, currency)}</Badge>
        </div>
        <p className="mt-1.5 text-[11px] text-[#777780]">
          {t("insights.entries", { count: snapshot.spending.count })}
        </p>
        {snapshot.spending.count === 0 ? (
          <p className="mt-3 text-xs text-[#777780]">{t("insights.noExpenses")}</p>
        ) : (
          <div className="mt-3">
            <CategoryBars
              categories={snapshot.spending.byCategory}
              totalMinor={snapshot.spending.totalMinor}
              currency={currency}
            />
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-[#E8E8E3] bg-white p-4 lg:col-span-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-[#4b4b55]">
            {t("insights.budgets")}
          </h3>
          <Badge variant="default">{snapshot.budgetProgress.length}</Badge>
        </div>
        <div className="mt-3">
          <BudgetBars budgets={snapshot.budgetProgress} currency={currency} t={t} />
        </div>
      </div>
    </div>
  );
}

export default function PersonalInsightsPage() {
  const { t, language } = usePersonalI18n();
  const tz = getClientTimeZone();
  const today = todayInTz(tz);

  const [kind, setKind] = useState<InsightKind>("daily");
  const [date, setDate] = useState(today);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [generation, setGeneration] = useState<InsightGenerationInfo | null>(null);

  const data = useAsyncData<InsightView>(
    () =>
      kind === "daily"
        ? getDailyInsight({ date, language })
        : getWeeklyInsight({ date, language }),
    [kind, date, language]
  );
  const reload = data.reload;
  const setData = data.setData;
  const insight: InsightView | null = data.data ?? null;

  function shiftDate(direction: -1 | 1) {
    setGeneration(null);
    setGenError(null);
    setDate((d) => addDaysToDateString(d, direction * (kind === "daily" ? 1 : 7)));
  }

  function changeKind(next: InsightKind) {
    setKind(next);
    setGeneration(null);
    setGenError(null);
  }

  async function handleGenerate() {
    setGenerating(true);
    setGenError(null);
    setGeneration(null);
    try {
      const response = await generateInsight({ kind, date, language });
      setData(response.insight);
      setGeneration(response.generation);
    } catch (err) {
      setGenError(errorMessage(err));
    } finally {
      setGenerating(false);
    }
  }

  const modeLabel = useMemo(() => {
    if (!insight) return "";
    if (!insight.generated) return t("insights.mode.records");
    if (insight.provider === "workers_ai") return t("insights.mode.live");
    return t("insights.mode.demo");
  }, [insight, t]);

  const periodLabel = useMemo(() => {
    if (!insight) return "";
    if (insight.periodStart === insight.periodEnd) {
      return formatDate(insight.periodStart, language);
    }
    return `${formatDate(insight.periodStart, language)} – ${formatDate(
      insight.periodEnd,
      language
    )}`;
  }, [insight, language]);

  const isLive = insight?.generated && insight.provider === "workers_ai";

  return (
    <PersonalLayout
      page="insights"
      title={t("page.insights.title")}
      subtitle={t("page.insights.subtitle")}
      actions={
        <Button
          variant="accent"
          size="sm"
          onClick={() => void handleGenerate()}
          disabled={generating || data.loading}
        >
          {insight?.generated && !generating ? (
            <RefreshCw className="h-4 w-4" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
          {generating
            ? t("insights.generating")
            : insight?.generated
            ? t("insights.regenerate")
            : t("insights.generate")}
        </Button>
      }
    >
      {genError && (
        <InlineNotice tone="danger" className="px-3 py-2 text-xs">
          {genError}
        </InlineNotice>
      )}

      {/* Controls */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <SegmentedTabs<InsightKind>
          ariaLabel={t("page.insights.title")}
          value={kind}
          onChange={changeKind}
          options={[
            { value: "daily", label: t("insights.daily") },
            { value: "weekly", label: t("insights.weekly") },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => shiftDate(-1)}
            aria-label={kind === "daily" ? t("insights.prevDay") : t("insights.prevWeek")}
            title={kind === "daily" ? t("insights.prevDay") : t("insights.prevWeek")}
            className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-[#E8E8E3] bg-white text-[#101014] transition-colors hover:bg-[#F1F1EC]"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div>
            <label htmlFor="insight-date" className="sr-only">
              {t("insights.forDate")}
            </label>
            <Input
              id="insight-date"
              type="date"
              value={date}
              onChange={(e) => {
                if (e.target.value) {
                  setDate(e.target.value);
                  setGeneration(null);
                  setGenError(null);
                }
              }}
              className="h-10 w-auto rounded-full"
            />
          </div>
          <button
            type="button"
            onClick={() => shiftDate(1)}
            aria-label={kind === "daily" ? t("insights.nextDay") : t("insights.nextWeek")}
            title={kind === "daily" ? t("insights.nextDay") : t("insights.nextWeek")}
            className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-[#E8E8E3] bg-white text-[#101014] transition-colors hover:bg-[#F1F1EC]"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setDate(today);
              setGeneration(null);
              setGenError(null);
            }}
          >
            {t("common.today")}
          </Button>
        </div>
      </div>

      {data.loading ? (
        <LoadingBlock />
      ) : data.error && !data.data ? (
        <ErrorBlock message={data.error} onRetry={reload} />
      ) : insight ? (
        <div className={data.refreshing ? "space-y-6 opacity-70" : "space-y-6"}>
          {/* Summary card */}
          <section className="rounded-3xl border border-[#E8E8E3] bg-white p-5 shadow-[0_1px_2px_rgba(16,16,20,0.03)] sm:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={isLive ? "accent" : insight.generated ? "info" : "default"}>
                <Sparkles className="h-3 w-3" />
                {modeLabel}
              </Badge>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4b4b55]">
                <CalendarRange className="h-3.5 w-3.5" />
                {t("insights.period")}: {periodLabel}
              </span>
              <span className="rounded-full bg-[#F1F1EC] px-2.5 py-0.5 text-[11px] font-medium text-[#4b4b55]">
                {t(`insights.kind.${kind}`)}
              </span>
            </div>

            <p className="mt-4 whitespace-pre-line text-[15px] leading-relaxed text-[#101014]">
              {insight.summaryText}
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-[#E8E8E3] pt-3 text-[11px] text-[#777780]">
              <span>
                {t("insights.languageLabel")}:{" "}
                {language === "fil" ? "Filipino" : language === "taglish" ? "Taglish" : "English"}
              </span>
              <span>
                {t("insights.providerLabel")}: {insight.provider} · {insight.model}
              </span>
              {insight.generatedAt && (
                <span>
                  {t("insights.generatedAt")}:{" "}
                  {formatDateTime(insight.generatedAt, tz, language)}
                </span>
              )}
              <span>
                {t("insights.generationCount")}: {insight.generationCount}
              </span>
            </div>

            {!insight.generated && (
              <InlineNotice tone="info" className="mt-4 px-3 py-2.5 text-xs">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{t("insights.notGenerated")}</span>
              </InlineNotice>
            )}

            {generation && (
              <InlineNotice
                tone={generation.usedLiveModel ? "success" : "info"}
                className="mt-4 px-3 py-2.5 text-xs"
              >
                {generation.usedLiveModel ? (
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <Info className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <div>
                  <p>
                    {generation.usedLiveModel
                      ? t("insights.liveGenerated", {
                          model: generation.model,
                        })
                      : t("insights.demoGenerated")}
                  </p>
                  {!generation.usedLiveModel && generation.fallbackReason && (
                    <p className="mt-0.5 opacity-80">{generation.fallbackReason}</p>
                  )}
                  {generation.usageRecorded && (
                    <p className="mt-0.5">{t("insights.usageRecorded")}</p>
                  )}
                </div>
              </InlineNotice>
            )}

            <p className="mt-4 text-[11px] leading-relaxed text-[#777780]">
              {t("insights.deterministicNote")} {t("insights.noBackground")}
            </p>
          </section>

          {/* Figures behind the summary */}
          <SectionCard
            title={
              <span className="inline-flex items-center gap-2">
                <TrendingDown className="h-4 w-4" />
                {t("insights.snapshot")}
              </span>
            }
            description={t("insights.snapshotHint", { period: periodLabel })}
          >
            {insight.snapshot.kind === "daily" ? (
              <DailySnapshotView
                snapshot={insight.snapshot}
                tz={tz}
                language={language}
                t={t}
              />
            ) : (
              <WeeklySnapshotView
                snapshot={insight.snapshot}
                tz={tz}
                language={language}
                t={t}
              />
            )}
          </SectionCard>
        </div>
      ) : null}
    </PersonalLayout>
  );
}
