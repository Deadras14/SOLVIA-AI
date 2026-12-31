import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Briefcase,
  Coins,
  Package,
  Receipt,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useBizT, bizMoney, bizDate, bizDateTime } from "@/lib/business/i18n";
import { BUSINESS_PRESET_LABELS } from "@/lib/business/dates";
import type { BusinessDatePreset } from "@/lib/business/constants";
import type { BusinessOverview } from "@/lib/business/api";
import {
  ErrorBlock,
  LoadingBlock,
  MiniEmpty,
  SectionCard,
  StatCard,
  InlineNotice,
} from "@/features/personal/ui";
import { BusinessLayout } from "@/features/business/BusinessLayout";
import { useBusiness } from "@/features/business/context";
import { useBusinessData } from "@/features/business/use-business";
import { BarChart, ChartLegend, HorizontalBars } from "@/features/business/charts";
import {
  activityText,
  expenseCategoryLabel,
  paymentMethodLabel,
  paymentStatusLabel,
} from "@/features/business/labels";
import { cn } from "@/lib/utilities/cn";

const PRESETS: BusinessDatePreset[] = [
  "today",
  "this_week",
  "this_month",
  "last_month",
  "this_year",
  "custom",
];

function greetingFor(timezone: string, language: string): string {
  let hour = new Date().getHours();
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hour: "numeric",
      hour12: false,
    }).formatToParts(new Date());
    const h = Number(parts.find((p) => p.type === "hour")?.value ?? hour);
    if (Number.isFinite(h)) hour = h % 24;
  } catch {
    /* fall back to local hour */
  }
  const english = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  if (language === "fil") {
    return hour < 12 ? "Magandang umaga" : hour < 18 ? "Magandang hapon" : "Magandang gabi";
  }
  return english;
}

function StatusBadge({ status, t }: { status: string; t: ReturnType<typeof useBizT>["bt"] }) {
  const tone: Record<string, string> = {
    paid: "border-[#B6F184] bg-[#B6F184]/25 text-[#101014]",
    partially_paid: "border-amber-200 bg-amber-50 text-amber-900",
    unpaid: "border-rose-200 bg-rose-50 text-rose-700",
    refunded: "border-[#E8E8E3] bg-[#F1F1EC] text-[#4b4b55]",
  };
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold",
        tone[status] ?? "border-[#E8E8E3] bg-[#F7F7F3] text-[#4b4b55]"
      )}
    >
      {paymentStatusLabel(status, t)}
    </span>
  );
}

export default function BusinessOverviewPage() {
  const { language, bt } = useBizT();
  const { activeWorkspace } = useBusiness();

  const [preset, setPreset] = useState<BusinessDatePreset>("this_month");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [appliedCustom, setAppliedCustom] = useState<{ from: string; to: string } | null>(null);
  const [customError, setCustomError] = useState<string | null>(null);

  const query = useMemo(() => {
    if (preset === "custom") {
      if (appliedCustom) return { preset: "custom", from: appliedCustom.from, to: appliedCustom.to };
      return { preset: "this_month" };
    }
    return { preset };
  }, [preset, appliedCustom]);

  const overview = useBusinessData<BusinessOverview>(
    (wsId) =>
      import("@/lib/business/api").then((api) =>
        api.getOverview(wsId, query)
      ),
    [query.preset, query.from ?? "", query.to ?? ""]
  );

  function applyCustomRange() {
    if (!customFrom || !customTo) {
      setCustomError(bt("Choose both a start and end date."));
      return;
    }
    if (customFrom > customTo) {
      setCustomError(bt("The start date must be on or before the end date."));
      return;
    }
    setCustomError(null);
    setAppliedCustom({ from: customFrom, to: customTo });
  }

  function selectPreset(next: BusinessDatePreset) {
    setPreset(next);
    setCustomError(null);
    if (next === "custom" && !appliedCustom && overview.data) {
      // Pre-fill with the currently displayed range so the user can adjust it.
      setCustomFrom(overview.data.range.from);
      setCustomTo(overview.data.range.to);
      setAppliedCustom({ from: overview.data.range.from, to: overview.data.range.to });
    }
  }

  const data = overview.data;

  function deltaText(current: number, previous: number): { text: string; up: boolean } | null {
    if (previous === 0) {
      if (current === 0) return null;
      return { text: bt("new vs previous"), up: true };
    }
    const pct = ((current - previous) / Math.abs(previous)) * 100;
    const sign = pct > 0 ? "+" : "";
    return { text: `${sign}${pct.toFixed(1)}% ${bt("vs prev. period")}`, up: pct >= 0 };
  }

  const firstName = (data?.user.name ?? "").split(/\s+/)[0] || "";
  const greeting = greetingFor(data?.workspace.timezone ?? "Asia/Manila", language);

  const headerTitle = firstName
    ? `${greeting}, ${firstName}`
    : bt("Business Overview");

  return (
    <BusinessLayout
      page="overview"
      title={headerTitle}
      subtitle={
        data
          ? `${bt("Here is how")} ${data.workspace.name} ${bt("is doing")} · ${data.range.from} – ${data.range.to} (${data.range.timezone})`
          : bt("A snapshot of sales, income and expenses from your recorded business data.")
      }
      actions={
        <Link
          to="/app/business/sales"
          className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#101014] px-4 text-xs font-semibold text-[#B6F184] transition-colors hover:bg-[#1B1B22]"
        >
          <ShoppingBag className="h-3.5 w-3.5" />
          {bt("Record sale")}
        </Link>
      }
    >
      {/* Date range selector */}
      <section className="rounded-3xl border border-[#E8E8E3] bg-white p-3 shadow-[0_1px_2px_rgba(16,16,20,0.03)] sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={bt("Date range")}>
            {PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => selectPreset(p)}
                aria-pressed={preset === p}
                className={cn(
                  "h-9 rounded-full px-3.5 text-xs font-semibold transition-colors",
                  preset === p
                    ? "bg-[#101014] text-[#B6F184]"
                    : "border border-[#E8E8E3] bg-white text-[#4b4b55] hover:border-[#101014]/25 hover:text-[#101014]"
                )}
              >
                {bt(BUSINESS_PRESET_LABELS[p])}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 text-xs text-[#777780]">
            {data && (
              <>
                <span className="hidden sm:inline">
                  {bt("Showing")}: <strong className="font-semibold text-[#101014]">{data.range.from}</strong> –{" "}
                  <strong className="font-semibold text-[#101014]">{data.range.to}</strong>
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={overview.reload}
                  disabled={overview.loading || overview.refreshing}
                  aria-label={bt("Refresh")}
                  title={bt("Refresh")}
                >
                  <RefreshCw
                    className={cn("h-3.5 w-3.5", overview.refreshing && "animate-spin")}
                  />
                  <span className="hidden sm:inline">{bt("Refresh")}</span>
                </Button>
              </>
            )}
          </div>
        </div>

        {preset === "custom" && (
          <div className="mt-3 flex flex-col gap-2 border-t border-[#E8E8E3] pt-3 sm:flex-row sm:flex-wrap sm:items-end">
            <div className="space-y-1">
              <label htmlFor="overview-from" className="block text-[11px] font-semibold text-[#4b4b55]">
                {bt("From")}
              </label>
              <input
                id="overview-from"
                type="date"
                value={customFrom}
                max={customTo || undefined}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="h-10 rounded-xl border border-[#E8E8E3] bg-white px-3 text-sm text-[#101014] focus:border-[#101014] focus:outline-none focus:ring-2 focus:ring-[#B6F184]/60"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="overview-to" className="block text-[11px] font-semibold text-[#4b4b55]">
                {bt("To")}
              </label>
              <input
                id="overview-to"
                type="date"
                value={customTo}
                min={customFrom || undefined}
                onChange={(e) => setCustomTo(e.target.value)}
                className="h-10 rounded-xl border border-[#E8E8E3] bg-white px-3 text-sm text-[#101014] focus:border-[#101014] focus:outline-none focus:ring-2 focus:ring-[#B6F184]/60"
              />
            </div>
            <Button size="sm" onClick={applyCustomRange} className="h-10">
              {bt("Apply range")}
            </Button>
            {customError && (
              <p className="text-xs font-medium text-rose-600 sm:ml-2" role="alert">
                {customError}
              </p>
            )}
          </div>
        )}
      </section>

      {overview.loading && !data ? (
        <LoadingBlock label={bt("Loading your business overview…")} />
      ) : overview.error && !data ? (
        <ErrorBlock message={overview.error} onRetry={overview.reload} />
      ) : data ? (
        !data.hasAnyRecords ? (
          <section className="relative overflow-hidden rounded-3xl border border-[#E8E8E3] bg-white p-6 shadow-[0_1px_2px_rgba(16,16,20,0.03)] sm:p-10">
            <div className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-[#B6F184]/25 blur-3xl" />
            <div className="relative max-w-2xl">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#101014] px-3 py-1 text-[11px] font-semibold text-[#B6F184]">
                <Briefcase className="h-3 w-3" />
                {data.workspace.name}
              </span>
              <h2 className="mt-4 text-2xl font-semibold tracking-tight text-[#101014] sm:text-3xl">
                {bt("Start with your first recorded sale")}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[#777480]">
                {bt(
                  "No transactions, income, or expenses are recorded in this workspace yet. Record your first sale or expense and this dashboard will fill with real totals, trends and insights from your own records."
                )}
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                <Link
                  to="/app/business/sales"
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-[#101014] px-5 text-sm font-semibold text-[#B6F184] transition-colors hover:bg-[#1B1B22]"
                >
                  <ShoppingBag className="h-4 w-4" />
                  {bt("Record first transaction")}
                </Link>
                <Link
                  to="/app/business/expenses"
                  className="inline-flex h-11 items-center gap-2 rounded-full border border-[#E8E8E3] bg-white px-5 text-sm font-semibold text-[#101014] transition-colors hover:bg-[#FAFAF7]"
                >
                  <Wallet className="h-4 w-4" />
                  {bt("Add an expense")}
                </Link>
                <Link
                  to="/app/business/customers"
                  className="inline-flex h-11 items-center gap-2 rounded-full border border-[#E8E8E3] bg-white px-5 text-sm font-semibold text-[#101014] transition-colors hover:bg-[#FAFAF7]"
                >
                  <Users className="h-4 w-4" />
                  {bt("Add a customer")}
                </Link>
              </div>

              <div className="mt-8 grid gap-3 sm:grid-cols-3">
                {[
                  {
                    icon: <Package className="h-4 w-4" />,
                    title: bt("Add products & services"),
                    body: bt("Build a small catalogue so recording a sale takes seconds."),
                    href: "/app/business/products",
                  },
                  {
                    icon: <Receipt className="h-4 w-4" />,
                    title: bt("Log expenses"),
                    body: bt("Track rent, utilities and supplies — or turn a receipt document into a draft."),
                    href: "/app/business/expenses",
                  },
                  {
                    icon: <Sparkles className="h-4 w-4" />,
                    title: bt("Ask the AI assistant"),
                    body: bt("Questions are answered only from this workspace's recorded data."),
                    href: "/app/business/ai-insights",
                  },
                ].map((item) => (
                  <Link
                    key={item.href}
                    to={item.href}
                    className="group rounded-2xl border border-[#E8E8E3] bg-[#FAFAF7] p-4 transition-colors hover:border-[#101014]/20 hover:bg-white"
                  >
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#101014] text-[#B6F184]">
                      {item.icon}
                    </span>
                    <p className="mt-3 text-sm font-semibold text-[#101014]">{item.title}</p>
                    <p className="mt-1 text-xs leading-relaxed text-[#777780]">{item.body}</p>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        ) : (
          <>
            {overview.error && (
              <InlineNotice tone="warning">{overview.error}</InlineNotice>
            )}
            {data.pendingProposals > 0 && (
              <InlineNotice tone="info">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="flex-1">
                  {bt("You have {count} draft action(s) waiting for approval. Nothing is saved until you approve them.", {
                    count: data.pendingProposals,
                  })}
                </span>
                <Link
                  to="/app/business/ai-insights"
                  className="shrink-0 font-semibold text-[#101014] underline underline-offset-2"
                >
                  {bt("Review drafts")}
                </Link>
              </InlineNotice>
            )}

            {/* KPI cards */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <StatCard
                label={bt("Total sales")}
                value={bizMoney(data.summary.netSalesAfterRefundsMinor, language)}
                icon={<ShoppingBag className="h-4 w-4" />}
                tone="accent"
                hint={
                  <div className="space-y-1">
                    <DeltaLine delta={deltaText(data.summary.netSalesAfterRefundsMinor, data.previous.netSalesMinor)} />
                    <p>
                      {bt("Gross sales")} {bizMoney(data.summary.grossSalesMinor, language)} · {bt("Discounts")}{" "}
                      {bizMoney(data.summary.discountsMinor, language)} · {bt("Refunds")}{" "}
                      {bizMoney(data.summary.refundsMinor, language)}
                    </p>
                  </div>
                }
              />
              <StatCard
                label={bt("Total income")}
                value={bizMoney(data.summary.totalIncomeMinor, language)}
                icon={<Coins className="h-4 w-4" />}
                hint={
                  <p>
                    {bt("Net sales after refunds + other income")} ({bizMoney(data.summary.otherIncomeMinor, language)})
                  </p>
                }
              />
              <StatCard
                label={bt("Total expenses")}
                value={bizMoney(data.summary.expensesMinor, language)}
                icon={<Wallet className="h-4 w-4" />}
                hint={
                  <DeltaLine delta={deltaText(data.summary.expensesMinor, data.previous.expensesMinor)} />
                }
              />
              <StatCard
                label={bt("Net operating result")}
                value={
                  <span
                    className={cn(
                      data.summary.netOperatingResultMinor < 0 && "text-rose-600"
                    )}
                  >
                    {bizMoney(data.summary.netOperatingResultMinor, language)}
                  </span>
                }
                icon={<TrendingUp className="h-4 w-4" />}
                tone={data.summary.netOperatingResultMinor < 0 ? "danger" : "default"}
                hint={
                  <div className="space-y-1">
                    <DeltaLine
                      delta={deltaText(
                        data.summary.netOperatingResultMinor,
                        data.previous.netOperatingResultMinor
                      )}
                    />
                    <p>{bt("Net sales after refunds + other income − recorded expenses")}</p>
                  </div>
                }
              />
              <StatCard
                label={bt("Transactions recorded")}
                value={data.summary.transactionCount.toLocaleString("en-PH")}
                icon={<Receipt className="h-4 w-4" />}
                hint={
                  <p>
                    {bt("Previous period")}: {data.previous.transactionCount.toLocaleString("en-PH")}
                  </p>
                }
              />
              <StatCard
                label={bt("Avg. transaction value")}
                value={bizMoney(data.summary.averageTransactionMinor, language)}
                icon={<BarChart3 className="h-4 w-4" />}
                hint={<p>{bt("Net sales ÷ number of transactions")}</p>}
              />
            </div>

            {/* Charts */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <SectionCard
                title={bt("Sales trend")}
                description={`${bt("Net sales after refunds per period")} · ${data.range.from} – ${data.range.to}`}
              >
                {data.summary.netSalesAfterRefundsMinor === 0 && data.summary.transactionCount === 0 ? (
                  <MiniEmpty
                    icon={<BarChart3 className="h-4 w-4" />}
                    title={bt("No sales recorded in this date range yet.")}
                    description={bt("Pick another date range or record a sale to see the trend.")}
                    action={
                      <Link
                        to="/app/business/sales"
                        className="inline-flex h-9 items-center rounded-full bg-[#101014] px-4 text-xs font-semibold text-[#B6F184]"
                      >
                        {bt("Record sale")}
                      </Link>
                    }
                  />
                ) : (
                  <BarChart
                    ariaLabel={bt("Sales trend chart")}
                    data={data.series.map((s) => ({
                      label: s.label,
                      valueMinor: s.salesMinor - s.refundsMinor,
                      hint: `${s.transactionCount} ${bt("transactions")}`,
                    }))}
                    formatValue={(m) => bizMoney(m, language)}
                    color="#B6F184"
                  />
                )}
              </SectionCard>

              <SectionCard
                title={bt("Income vs expenses")}
                description={bt("Total income (sales after refunds + other income) against recorded expenses")}
                action={
                  <ChartLegend
                    items={[
                      { label: bt("Income"), color: "#B6F184" },
                      { label: bt("Expenses"), color: "#101014" },
                    ]}
                  />
                }
              >
                {data.summary.totalIncomeMinor === 0 && data.summary.expensesMinor === 0 ? (
                  <MiniEmpty
                    icon={<BarChart3 className="h-4 w-4" />}
                    title={bt("No income or expenses in this range")}
                    description={bt("Recorded sales, additional income and expenses will appear here.")}
                  />
                ) : (
                  <BarChart
                    ariaLabel={bt("Income versus expenses chart")}
                    data={data.series.map((s) => ({
                      label: s.label,
                      valueMinor: s.incomeMinor,
                      secondaryMinor: s.expensesMinor,
                    }))}
                    formatValue={(m) => bizMoney(m, language)}
                    color="#B6F184"
                    secondaryColor="#101014"
                  />
                )}
              </SectionCard>
            </div>

            {/* Lists */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <SectionCard
                className="lg:col-span-2"
                title={bt("Recent transactions")}
                description={bt("Latest recorded sales in this date range")}
                action={
                  <Link
                    to="/app/business/transactions"
                    className="text-xs font-semibold text-[#101014] underline-offset-2 hover:underline"
                  >
                    {bt("View all transactions")}
                  </Link>
                }
                contentClassName="p-0 sm:p-0"
              >
                {data.recentTransactions.length === 0 ? (
                  <div className="p-5 sm:p-6">
                    <MiniEmpty
                      icon={<Receipt className="h-4 w-4" />}
                      title={bt("No transactions in this range")}
                      description={bt("Record a sale to see it listed here.")}
                    />
                  </div>
                ) : (
                  <ul className="divide-y divide-[#E8E8E3]">
                    {data.recentTransactions.map((tx) => (
                      <li key={tx.id}>
                        <Link
                          to={`/app/business/transactions?tx=${tx.id}`}
                          className="flex items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-[#FAFAF7] sm:px-6"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-[#101014]">
                              {tx.customerName || bt("Walk-in customer")}
                            </p>
                            <p className="mt-0.5 truncate text-xs text-[#777780]">
                              {tx.transactionReference} · {bizDate(tx.transactionDate, language)} ·{" "}
                              {paymentMethodLabel(tx.paymentMethod, bt)}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <span className="text-sm font-semibold tabular-nums text-[#101014]">
                              {bizMoney(tx.totalMinor, language)}
                            </span>
                            <StatusBadge status={tx.paymentStatus} t={bt} />
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </SectionCard>

              <SectionCard
                title={bt("AI insight")}
                description={
                  <span className="inline-flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5" />
                    {data.insightCard.kind === "summary"
                      ? bt("From your recorded data")
                      : bt("Suggestion")}
                  </span>
                }
                action={
                  <Link
                    to="/app/business/ai-insights"
                    className="text-xs font-semibold text-[#101014] underline-offset-2 hover:underline"
                  >
                    {bt("Ask the assistant")}
                  </Link>
                }
              >
                <div className="rounded-2xl bg-[#101014] p-4 text-[#FAFAF7]">
                  <p className="text-sm font-semibold text-[#B6F184]">{data.insightCard.title}</p>
                  <p className="mt-1.5 text-xs leading-relaxed text-white/80">{data.insightCard.body}</p>
                  <p className="mt-3 text-[10px] leading-relaxed text-white/50">
                    {bt("Computed from recorded data in this workspace for")} {data.range.from} –{" "}
                    {data.range.to}. {bt("No figures are invented.")}
                  </p>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-2xl border border-[#E8E8E3] bg-[#FAFAF7] p-3">
                    <p className="text-[11px] text-[#777780]">{bt("Other income")}</p>
                    <p className="mt-0.5 font-semibold tabular-nums text-[#101014]">
                      {bizMoney(data.summary.otherIncomeMinor, language)}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-[#E8E8E3] bg-[#FAFAF7] p-3">
                    <p className="text-[11px] text-[#777780]">{bt("Receivables")}</p>
                    <p className="mt-0.5 font-semibold tabular-nums text-[#101014]">
                      {bizMoney(data.summary.receivablesMinor, language)}
                    </p>
                  </div>
                </div>
              </SectionCard>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <SectionCard
                title={bt("Top-selling products & services")}
                description={bt("By recorded revenue from sale line items (price snapshots)")}
              >
                {data.topItems.length === 0 ? (
                  <MiniEmpty
                    icon={<Package className="h-4 w-4" />}
                    title={bt("No item sales in this range")}
                    description={bt("Top sellers appear from recorded sale items.")}
                  />
                ) : (
                  <HorizontalBars
                    items={data.topItems.map((item) => ({
                      label: item.name,
                      valueMinor: item.revenueMinor,
                      sublabel: `${item.quantity} ${bt("sold")} · ${item.itemType === "service" ? bt("Service") : item.itemType === "product" ? bt("Product") : bt("Custom item")}`,
                    }))}
                    formatValue={(m) => bizMoney(m, language)}
                    color="#101014"
                  />
                )}
              </SectionCard>

              <SectionCard
                title={bt("Recent customers")}
                description={bt("Newest customer records in this workspace")}
                action={
                  <Link
                    to="/app/business/customers"
                    className="text-xs font-semibold text-[#101014] underline-offset-2 hover:underline"
                  >
                    {bt("View all")}
                  </Link>
                }
              >
                {data.recentCustomers.length === 0 ? (
                  <MiniEmpty
                    icon={<Users className="h-4 w-4" />}
                    title={bt("No customers yet")}
                    description={bt("Add customers to track their purchase history.")}
                    action={
                      <Link
                        to="/app/business/customers"
                        className="inline-flex h-9 items-center rounded-full bg-[#101014] px-4 text-xs font-semibold text-[#B6F184]"
                      >
                        {bt("Add customer")}
                      </Link>
                    }
                  />
                ) : (
                  <ul className="space-y-2">
                    {data.recentCustomers.map((cust) => (
                      <li key={cust.id}>
                        <Link
                          to={`/app/business/customers?customer=${cust.id}`}
                          className="flex items-center justify-between gap-3 rounded-2xl border border-[#E8E8E3] bg-[#FAFAF7] px-3.5 py-2.5 transition-colors hover:border-[#101014]/20 hover:bg-white"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#101014] text-[11px] font-semibold text-[#B6F184]">
                              {cust.name.trim().charAt(0).toUpperCase() || "?"}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-[#101014]">{cust.name}</p>
                              <p className="text-[11px] text-[#777780]">
                                {bt("Added")} {bizDate(cust.createdAt.slice(0, 10), language)}
                              </p>
                            </div>
                          </div>
                          <Badge variant="info" className="shrink-0 text-[10px] capitalize">
                            {cust.customerType}
                          </Badge>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </SectionCard>

              <SectionCard
                title={bt("Business activity")}
                description={bt("Latest changes recorded in this workspace")}
              >
                {data.activity.length === 0 ? (
                  <MiniEmpty
                    icon={<Briefcase className="h-4 w-4" />}
                    title={bt("No activity yet")}
                    description={bt("Actions like adding a sale or customer are logged here.")}
                  />
                ) : (
                  <ol className="relative space-y-3 border-l border-[#E8E8E3] pl-4">
                    {data.activity.slice(0, 8).map((entry) => (
                      <li key={entry.id} className="relative">
                        <span className="absolute top-1.5 -left-[21px] h-2.5 w-2.5 rounded-full border-2 border-white bg-[#101014]" />
                        <p className="text-xs font-medium leading-relaxed text-[#101014]">
                          {activityText(entry.action, entry.metadata, bt)}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#777780]">
                          {bizDateTime(entry.createdAt, language)}
                        </p>
                      </li>
                    ))}
                  </ol>
                )}
              </SectionCard>
            </div>

            {/* Expense & income mix */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <SectionCard
                title={bt("Expenses by category")}
                description={`${bt("Recorded expenses")} · ${bizMoney(data.summary.expensesMinor, language)}`}
                action={
                  <Link
                    to="/app/business/expenses"
                    className="text-xs font-semibold text-[#101014] underline-offset-2 hover:underline"
                  >
                    {bt("Manage expenses")}
                  </Link>
                }
              >
                {data.expensesByCategory.length === 0 ? (
                  <MiniEmpty
                    icon={<Wallet className="h-4 w-4" />}
                    title={bt("No expenses in this range")}
                  />
                ) : (
                  <HorizontalBars
                    items={data.expensesByCategory.map((c) => ({
                      label: expenseCategoryLabel(c.category, bt),
                      valueMinor: c.totalMinor,
                      sublabel: `${c.count} ${bt("records")}`,
                    }))}
                    formatValue={(m) => bizMoney(m, language)}
                    color="#101014"
                  />
                )}
              </SectionCard>

              <SectionCard
                title={bt("Additional income by category")}
                description={`${bt("Manual income only — sales are reported under Sales")} · ${bizMoney(data.summary.otherIncomeMinor, language)}`}
                action={
                  <Link
                    to="/app/business/income"
                    className="text-xs font-semibold text-[#101014] underline-offset-2 hover:underline"
                  >
                    {bt("Manage income")}
                  </Link>
                }
              >
                {data.incomeByCategory.length === 0 ? (
                  <MiniEmpty
                    icon={<Coins className="h-4 w-4" />}
                    title={bt("No additional income in this range")}
                    description={bt("Log non-sales income such as commissions, rent received, or interest.")}
                  />
                ) : (
                  <HorizontalBars
                    items={data.incomeByCategory.map((c) => ({
                      label: c.category.replace(/_/g, " "),
                      valueMinor: c.totalMinor,
                      sublabel: `${c.count} ${bt("records")}`,
                    }))}
                    formatValue={(m) => bizMoney(m, language)}
                    color="#B6F184"
                  />
                )}
              </SectionCard>
            </div>

            <p className="px-1 pb-2 text-[11px] leading-relaxed text-[#777780]">
              {bt(
                "All figures are computed from recorded transactions, refunds, additional income and non-archived expenses for the selected period. Sales are counted once (as transactions) and are never duplicated in additional income. This is a simplified business overview, not audited financial statements or official tax advice."
              )}
            </p>
          </>
        )
      ) : activeWorkspace ? (
        <LoadingBlock label={bt("Loading your business overview…")} />
      ) : null}
    </BusinessLayout>
  );
}

function DeltaLine({
  delta,
}: {
  delta: { text: string; up: boolean } | null;
}) {
  if (!delta) return null;
  const Icon = delta.up ? ArrowUpRight : ArrowDownRight;
  const tone = delta.up ? "text-emerald-700" : "text-rose-600";
  return (
    <span className={cn("inline-flex items-center gap-1 text-[11px] font-semibold", tone)}>
      <Icon className="h-3.5 w-3.5" />
      {delta.text}
    </span>
  );
}
