import React, { useState } from "react";
import { Link } from "react-router-dom";
import {
  Bell,
  BellRing,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Plus,
  Receipt,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ActionsPanel } from "@/features/personal/actions-panel";
import { usePersonalI18n } from "@/features/personal/context";
import { DocumentBridge } from "@/features/personal/document-bridge";
import { PersonalLayout } from "@/features/personal/PersonalLayout";
import {
  DeliveryStatusBadge,
  ErrorBlock,
  InlineNotice,
  LoadingBlock,
  MiniEmpty,
  PriorityBadge,
  ProgressBar,
  SectionCard,
  StatCard,
} from "@/features/personal/ui";
import { useAsyncData } from "@/features/personal/use-async";
import {
  errorMessage,
  getClientTimeZone,
  getOverview,
  updateTask,
  type PersonalOverview,
  type PersonalTask,
} from "@/lib/personal/api";
import {
  dayHeading,
  deliveryReasonLabel,
  formatDate,
  formatDateTime,
  formatMoney,
  formatTime,
  monthLabel,
  paymentMethodLabel,
  repeatRuleLabel,
} from "@/lib/personal/format";
import { dateStringInTz } from "@/lib/personal/timezone";

export default function PersonalOverviewPage() {
  const { t, language } = usePersonalI18n();
  const tz = getClientTimeZone();

  const data = useAsyncData<PersonalOverview>(() => getOverview(), []);
  const reload = data.reload;
  const overview = data.data;

  const [draftsToken, setDraftsToken] = useState(0);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [actionError, setActionError] = useState<string | null>(null);

  async function toggleTask(task: PersonalTask) {
    setBusyIds((prev) => new Set(prev).add(task.id));
    setActionError(null);
    try {
      await updateTask(task.id, {
        status: task.status === "completed" ? "pending" : "completed",
      });
      reload();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(task.id);
        return next;
      });
    }
  }

  function refreshAll() {
    reload();
  }

  return (
    <PersonalLayout
      page="overview"
      title={t("page.overview.title")}
      subtitle={t("page.overview.subtitle")}
      actions={
        <>
          <Link to="/app/personal/tasks">
            <Button variant="accent" size="sm">
              <Plus className="h-4 w-4" />
              {t("tasks.add")}
            </Button>
          </Link>
          <Link to="/expenses">
            <Button variant="outline" size="sm">
              <Receipt className="h-4 w-4" />
              {t("expenses.add")}
            </Button>
          </Link>
        </>
      }
    >
      {actionError && (
        <InlineNotice tone="danger" className="px-3 py-2 text-xs">
          {actionError}
        </InlineNotice>
      )}

      {data.loading ? (
        <LoadingBlock />
      ) : data.error && !overview ? (
        <ErrorBlock message={data.error} onRetry={reload} />
      ) : overview ? (
        <div className={data.refreshing ? "space-y-6 opacity-70" : "space-y-6"}>
          <p className="text-sm text-[#777780]">
            {t("overview.greeting", { date: formatDate(overview.today, language) })}
          </p>

          {/* Stat cards */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label={t("overview.tasksDueToday")}
              value={overview.cards.tasksDueToday}
              hint={t("overview.openToday")}
              icon={<CheckCircle2 className="h-4 w-4" />}
              tone="accent"
            />
            <StatCard
              label={t("overview.completedTasks")}
              value={overview.cards.completedTasks.total}
              hint={`${overview.cards.completedTasks.thisWeek} ${t("overview.thisWeek")}`}
              icon={<Check className="h-4 w-4" />}
            />
            <StatCard
              label={t("overview.upcomingReminders")}
              value={overview.cards.upcomingReminders.count}
              hint={
                overview.cards.upcomingReminders.overdue > 0
                  ? `${overview.cards.upcomingReminders.overdue} ${t("overview.overdue")}`
                  : t("overview.scheduled")
              }
              icon={<Bell className="h-4 w-4" />}
              tone={overview.cards.upcomingReminders.overdue > 0 ? "warning" : "default"}
            />
            <StatCard
              label={t("overview.monthSpend")}
              value={formatMoney(
                overview.cards.monthlyExpenses.totalMinor,
                overview.cards.monthlyExpenses.currency
              )}
              hint={`${t("overview.entries", {
                count: overview.cards.monthlyExpenses.count,
              })} · ${monthLabel(overview.month, language)}`}
              icon={<Wallet className="h-4 w-4" />}
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            {/* Main column */}
            <div className="space-y-6 lg:col-span-2">
              {/* Today's tasks */}
              <SectionCard
                title={t("overview.todayTasks")}
                action={
                  <Link
                    to="/app/personal/tasks"
                    className="text-xs font-semibold text-[#101014] underline underline-offset-2 hover:text-[#4b4b55]"
                  >
                    {t("common.viewAll")}
                  </Link>
                }
              >
                {overview.todayTasks.length === 0 ? (
                  <MiniEmpty
                    icon={<CheckCircle2 className="h-4 w-4" />}
                    title={t("overview.noTodayTasks")}
                    description={t("overview.noTodayTasksHint")}
                    action={
                      <Link to="/app/personal/tasks">
                        <Button variant="accent" size="sm">
                          <Plus className="h-3.5 w-3.5" />
                          {t("tasks.add")}
                        </Button>
                      </Link>
                    }
                  />
                ) : (
                  <ul className="divide-y divide-[#E8E8E3]">
                    {overview.todayTasks.map((task) => {
                      const completed = task.status === "completed";
                      const busy = busyIds.has(task.id);
                      return (
                        <li
                          key={task.id}
                          className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                        >
                          <div className="flex min-w-0 items-start gap-3">
                            <button
                              type="button"
                              onClick={() => void toggleTask(task)}
                              disabled={busy}
                              aria-label={
                                completed
                                  ? `${t("tasks.reopen")}: ${task.title}`
                                  : `${t("tasks.complete")}: ${task.title}`
                              }
                              className={`mt-0.5 flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors ${
                                completed
                                  ? "border-[#101014] bg-[#B6F184] text-[#101014]"
                                  : "border-[#C9C9C2] bg-white text-transparent hover:border-[#101014]"
                              }`}
                            >
                              <Check className="h-3 w-3" />
                            </button>
                            <div className="min-w-0">
                              <p
                                className={`truncate text-sm font-medium ${
                                  completed
                                    ? "text-[#777780] line-through"
                                    : "text-[#101014]"
                                }`}
                              >
                                {task.title}
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                <PriorityBadge priority={task.priority} />
                                <span className="text-[11px] text-[#777780]">
                                  {task.category}
                                  {task.dueAt
                                    ? ` · ${formatTime(task.dueAt, tz, language)}`
                                    : ""}
                                </span>
                              </div>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </SectionCard>

              {/* Budget snapshot */}
              <SectionCard
                title={t("overview.budgetSnapshot")}
                action={
                  <Link
                    to="/budget"
                    className="text-xs font-semibold text-[#101014] underline underline-offset-2 hover:text-[#4b4b55]"
                  >
                    {t("nav.budget")}
                  </Link>
                }
              >
                {overview.budgets.length === 0 ? (
                  <MiniEmpty
                    icon={<TrendingUp className="h-4 w-4" />}
                    title={t("overview.noBudgets")}
                    description={t("overview.noBudgetsHint")}
                  />
                ) : (
                  <ul className="space-y-4">
                    {overview.budgets.map((budget) => {
                      const p = budget.progress;
                      return (
                        <li key={budget.id}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-[#101014]">
                                {budget.name}
                              </span>
                              {p.overBudget && (
                                <Badge variant="danger">{t("budget.over")}</Badge>
                              )}
                            </div>
                            <span
                              className={`text-xs font-medium tabular-nums ${
                                p.overBudget ? "text-rose-700" : "text-[#4b4b55]"
                              }`}
                            >
                              {formatMoney(p.totalSpentMinor, budget.currency)} /{" "}
                              {formatMoney(p.totalLimitMinor, budget.currency)}
                            </span>
                          </div>
                          <ProgressBar
                            percent={p.percentUsed ?? 0}
                            tone={
                              p.overBudget
                                ? "danger"
                                : (p.percentUsed ?? 0) >= 80
                                ? "warning"
                                : "normal"
                            }
                            className="mt-2"
                          />
                          <p className="mt-1 text-[11px] text-[#777780]">
                            {formatDate(budget.periodStart, language)} –{" "}
                            {formatDate(budget.periodEnd, language)} ·{" "}
                            {p.overBudget
                              ? t("budget.overBy", {
                                  amount: formatMoney(
                                    Math.abs(p.remainingMinor),
                                    budget.currency
                                  ),
                                })
                              : `${t("budget.remaining")}: ${formatMoney(
                                  p.remainingMinor,
                                  budget.currency
                                )}`}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </SectionCard>

              {/* Monthly category breakdown */}
              <SectionCard
                title={t("overview.categoryBreakdown")}
                description={monthLabel(overview.month, language)}
                action={
                  <Link
                    to="/expenses"
                    className="text-xs font-semibold text-[#101014] underline underline-offset-2 hover:text-[#4b4b55]"
                  >
                    {t("nav.expenses")}
                  </Link>
                }
              >
                {overview.monthCategoryBreakdown.length === 0 ? (
                  <MiniEmpty
                    icon={<Wallet className="h-4 w-4" />}
                    title={t("overview.noExpenses")}
                  />
                ) : (
                  <ul className="space-y-3">
                    {overview.monthCategoryBreakdown.map((cat) => {
                      const total = overview.cards.monthlyExpenses.totalMinor;
                      const percent = total > 0 ? Math.round((cat.totalMinor / total) * 100) : 0;
                      return (
                        <li key={cat.category}>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-[#101014]">{cat.category}</span>
                            <span className="text-[#4b4b55]">
                              {formatMoney(
                                cat.totalMinor,
                                overview.cards.monthlyExpenses.currency
                              )}{" "}
                              · {percent}% · {cat.count}
                            </span>
                          </div>
                          <ProgressBar percent={percent} className="mt-1.5 h-1.5" />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </SectionCard>

              {/* Recent expenses */}
              <SectionCard
                title={t("overview.recentExpenses")}
                action={
                  <Link
                    to="/expenses"
                    className="text-xs font-semibold text-[#101014] underline underline-offset-2 hover:text-[#4b4b55]"
                  >
                    {t("common.viewAll")}
                  </Link>
                }
              >
                {overview.recentExpenses.length === 0 ? (
                  <MiniEmpty
                    icon={<Receipt className="h-4 w-4" />}
                    title={t("expenses.noExpenses")}
                    description={t("expenses.noExpensesHint")}
                  />
                ) : (
                  <ul className="divide-y divide-[#E8E8E3]">
                    {overview.recentExpenses.map((expense) => (
                      <li
                        key={expense.id}
                        className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[#101014]">
                            {expense.description}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#777780]">
                            {formatDate(expense.transactionDate, language)} ·{" "}
                            {expense.category} · {paymentMethodLabel(expense.paymentMethod)}
                          </p>
                        </div>
                        <span className="shrink-0 text-sm font-semibold tabular-nums text-[#101014]">
                          {formatMoney(expense.amountMinor, expense.currency)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </SectionCard>
            </div>

            {/* Side column */}
            <div className="space-y-6">
              {/* Upcoming reminders */}
              <SectionCard
                title={t("overview.upcomingTitle")}
                action={
                  <Link
                    to="/reminders"
                    className="text-xs font-semibold text-[#101014] underline underline-offset-2 hover:text-[#4b4b55]"
                  >
                    {t("common.viewAll")}
                  </Link>
                }
              >
                {overview.upcomingReminders.length === 0 ? (
                  <MiniEmpty
                    icon={<Bell className="h-4 w-4" />}
                    title={t("overview.noUpcomingReminders")}
                    description={t("overview.noUpcomingRemindersHint")}
                  />
                ) : (
                  <ul className="space-y-3">
                    {overview.upcomingReminders.map((reminder) => (
                      <li key={reminder.id} className="flex items-start gap-2.5">
                        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#101014] text-[#B6F184]">
                          <Bell className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#101014]">{reminder.title}</p>
                          <p className="mt-0.5 text-[11px] text-[#777780]">
                            {formatDateTime(reminder.remindAt, tz, language)}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#777780]">
                            {repeatRuleLabel(reminder.repeatRule)}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </SectionCard>

              {/* Next 7 days */}
              <SectionCard title={t("overview.next7Days")}>
                {overview.upcomingEvents.length === 0 ? (
                  <MiniEmpty
                    icon={<CalendarDays className="h-4 w-4" />}
                    title={t("overview.noEvents")}
                  />
                ) : (
                  <ul className="space-y-2.5">
                    {overview.upcomingEvents.map((event) => {
                      const eventDate = dateStringInTz(new Date(event.startAt), tz);
                      return (
                        <li key={`${event.kind}-${event.id}`} className="flex items-start gap-2.5">
                          <span
                            className={`mt-1 inline-block h-2.5 w-2.5 shrink-0 rounded-full ${
                              event.kind === "task"
                                ? "bg-[#101014]"
                                : event.kind === "reminder"
                                ? "bg-[#B6F184] ring-1 ring-[#101014]/20"
                                : "border border-[#C9C9C2] bg-white"
                            }`}
                          />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-[#101014]">
                              {event.title}
                            </p>
                            <p className="mt-0.5 text-[11px] text-[#777780]">
                              {dayHeading(eventDate, overview.today, language, {
                                today: t("common.today"),
                                tomorrow: t("common.tomorrow"),
                                yesterday: t("common.yesterday"),
                              })}{" "}
                              {event.allDay
                                ? ` · ${t("calendar.allDay")}`
                                : ` · ${formatTime(event.startAt, tz, language)}`}{" "}
                              · {t(`calendar.legend.${event.kind}`)}
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </SectionCard>

              {/* Recent deliveries */}
              <SectionCard title={t("overview.deliveries")}>
                {overview.recentDeliveries.length === 0 ? (
                  <MiniEmpty
                    icon={<BellRing className="h-4 w-4" />}
                    title={t("overview.noDeliveries")}
                  />
                ) : (
                  <ul className="space-y-3">
                    {overview.recentDeliveries.map((delivery) => (
                      <li key={delivery.id}>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="default">
                            {t(`reminders.delivery.${delivery.channel}`)}
                          </Badge>
                          <DeliveryStatusBadge status={delivery.status} />
                          <span className="text-[11px] text-[#777780]">
                            {formatDateTime(delivery.scheduledFor, tz, language)}
                          </span>
                        </div>
                        {delivery.title && (
                          <p className="mt-1 text-xs font-medium text-[#101014]">
                            {delivery.title}
                          </p>
                        )}
                        {delivery.lastError && (
                          <p className="mt-0.5 text-[11px] leading-relaxed text-[#777780]">
                            {deliveryReasonLabel(delivery.lastError)}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-3 inline-flex items-center gap-1.5 text-[11px] text-[#777780]">
                  <Clock className="h-3 w-3" />
                  {t("overview.deliveriesNote")}
                </p>
              </SectionCard>
            </div>
          </div>

          <ActionsPanel onChanged={refreshAll} refreshToken={draftsToken} />
          <DocumentBridge
            onChanged={refreshAll}
            onDraftsCreated={() => setDraftsToken((n) => n + 1)}
          />
        </div>
      ) : null}
    </PersonalLayout>
  );
}
