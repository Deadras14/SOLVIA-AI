import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Pencil,
  PiggyBank,
  Plus,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Select } from "@/components/ui/input";
import { usePersonalI18n } from "@/features/personal/context";
import { PersonalLayout } from "@/features/personal/PersonalLayout";
import {
  ConfirmDialog,
  ErrorBlock,
  Field,
  InlineNotice,
  LoadingBlock,
  MiniEmpty,
  Modal,
  ProgressBar,
  SectionCard,
} from "@/features/personal/ui";
import { useAsyncData } from "@/features/personal/use-async";
import {
  createBudget,
  deleteBudget,
  errorMessage,
  getClientTimeZone,
  listBudgets,
  updateBudget,
  type BudgetInput,
  type BudgetListResponse,
  type PersonalBudget,
} from "@/lib/personal/api";
import { PERSONAL_CATEGORIES } from "@/lib/personal/constants";
import {
  formatDate,
  formatMoney,
  shortMonthLabel,
} from "@/lib/personal/format";
import { minorToInput, parseAmountToMinor } from "@/lib/personal/money";
import { monthRangeOfMonthString, todayInTz } from "@/lib/personal/timezone";

interface CategoryRow {
  key: string;
  category: string;
  limit: string;
}

function newRow(category: string): CategoryRow {
  return { key: crypto.randomUUID(), category, limit: "" };
}

function progressTone(percentUsed: number | null, overBudget: boolean): "normal" | "warning" | "danger" {
  if (overBudget) return "danger";
  if (percentUsed !== null && percentUsed >= 80) return "warning";
  return "normal";
}

export default function PersonalBudgetPage() {
  const { t, language } = usePersonalI18n();
  const tz = getClientTimeZone();
  const today = todayInTz(tz);
  const currentMonth = today.slice(0, 7);

  const [showArchived, setShowArchived] = useState(false);
  const data = useAsyncData<BudgetListResponse>(
    () => listBudgets({ status: showArchived ? "all" : "active", includeTrends: true }),
    [showArchived]
  );
  const reload = data.reload;
  const budgets = data.data?.budgets ?? [];
  const trends = useMemo(() => data.data?.trends ?? [], [data.data?.trends]);

  // Feedback
  const [flash, setFlash] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState<PersonalBudget | null>(null);
  const [name, setName] = useState("");
  const [periodStart, setPeriodStart] = useState(() => monthRangeOfMonthString(currentMonth).start);
  const [periodEnd, setPeriodEnd] = useState(() => monthRangeOfMonthString(currentMonth).end);
  const [totalLimit, setTotalLimit] = useState("");
  const [rows, setRows] = useState<CategoryRow[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Delete confirm
  const [deletingBudget, setDeletingBudget] = useState<PersonalBudget | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  function openCreate() {
    const range = monthRangeOfMonthString(currentMonth);
    setEditingBudget(null);
    setName("");
    setPeriodStart(range.start);
    setPeriodEnd(range.end);
    setTotalLimit("");
    setRows([]);
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(budget: PersonalBudget) {
    setEditingBudget(budget);
    setName(budget.name);
    setPeriodStart(budget.periodStart);
    setPeriodEnd(budget.periodEnd);
    setTotalLimit(minorToInput(budget.totalLimitMinor));
    setRows(
      budget.categories.map((c) => ({
        key: c.id ?? crypto.randomUUID(),
        category: c.category,
        limit: minorToInput(c.limitMinor),
      }))
    );
    setFormError(null);
    setModalOpen(true);
  }

  function closeModal() {
    if (saving) return;
    setModalOpen(false);
  }

  const usedCategories = useMemo(() => new Set(rows.map((r) => r.category)), [rows]);
  const nextAvailableCategory = useMemo(
    () => PERSONAL_CATEGORIES.find((c) => !usedCategories.has(c)) ?? null,
    [usedCategories]
  );

  function addCategoryRow() {
    if (!nextAvailableCategory) return;
    setRows((prev) => [...prev, newRow(nextAvailableCategory)]);
  }

  function removeCategoryRow(key: string) {
    setRows((prev) => prev.filter((r) => r.key !== key));
  }

  function updateCategoryRow(key: string, patch: Partial<CategoryRow>) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  async function handleSave() {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError(t("budget.nameRequired"));
      return;
    }
    if (!periodStart || !periodEnd) {
      setFormError(t("budget.periodRequired"));
      return;
    }
    if (periodEnd < periodStart) {
      setFormError(t("budget.periodInvalid"));
      return;
    }
    const totalLimitMinor = parseAmountToMinor(totalLimit);
    if (totalLimitMinor === null) {
      setFormError(t("budget.totalInvalid"));
      return;
    }
    const categories: Array<{ category: string; limitMinor: number }> = [];
    for (const row of rows) {
      const limitMinor = parseAmountToMinor(row.limit);
      if (limitMinor === null) {
        setFormError(t("budget.categoryLimitInvalid", { category: row.category }));
        return;
      }
      categories.push({ category: row.category, limitMinor });
    }
    if (new Set(categories.map((c) => c.category)).size !== categories.length) {
      setFormError(t("budget.dupError"));
      return;
    }
    const allocated = categories.reduce((sum, c) => sum + c.limitMinor, 0);
    if (allocated > totalLimitMinor) {
      setFormError(t("budget.allocError"));
      return;
    }

    const payload: BudgetInput = {
      name: trimmedName,
      periodStart,
      periodEnd,
      totalLimitMinor,
      currency: "PHP",
      categories,
    };
    setSaving(true);
    setFormError(null);
    try {
      if (editingBudget) {
        await updateBudget(editingBudget.id, payload);
        setFlash(t("budget.updated"));
      } else {
        await createBudget(payload);
        setFlash(t("budget.created"));
      }
      setModalOpen(false);
      reload();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deletingBudget) return;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteBudget(deletingBudget.id);
      setDeletingBudget(null);
      setFlash(t("budget.deleted"));
      reload();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  }

  async function handleToggleArchive(budget: PersonalBudget) {
    setBusyId(budget.id);
    setActionError(null);
    setFlash(null);
    try {
      const nextStatus = budget.status === "archived" ? "active" : "archived";
      await updateBudget(budget.id, { status: nextStatus });
      setFlash(t(nextStatus === "archived" ? "budget.archivedMsg" : "budget.restoredMsg"));
      reload();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  const draftAllocated = useMemo(() => {
    let sum = 0;
    for (const row of rows) {
      const minor = parseAmountToMinor(row.limit);
      if (minor !== null) sum += minor;
    }
    return sum;
  }, [rows]);

  const draftTotalMinor = useMemo(() => parseAmountToMinor(totalLimit), [totalLimit]);
  const draftUnallocated =
    draftTotalMinor !== null ? draftTotalMinor - draftAllocated : null;

  const trendsMax = useMemo(
    () => Math.max(1, ...trends.map((m) => m.totalMinor)),
    [trends]
  );
  const trendsAllZero = trends.every((m) => m.totalMinor === 0);

  return (
    <PersonalLayout
      page="budget"
      title={t("page.budget.title")}
      subtitle={t("page.budget.subtitle")}
      actions={
        <Button variant="accent" size="sm" onClick={openCreate}>
          <Plus className="h-4 w-4" />
          {t("budget.add")}
        </Button>
      }
    >
      {flash && (
        <InlineNotice tone="success" className="px-3 py-2 text-xs">
          {flash}
        </InlineNotice>
      )}
      {actionError && (
        <InlineNotice tone="danger" className="px-3 py-2 text-xs">
          {actionError}
        </InlineNotice>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[#777780]">
          {t("budget.countLabel", { count: budgets.length })}
        </p>
        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#4b4b55]">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
            className="h-4 w-4 accent-[#101014]"
          />
          {t("budget.showArchived")}
        </label>
      </div>

      {data.loading ? (
        <LoadingBlock />
      ) : data.error && !data.data ? (
        <ErrorBlock message={data.error} onRetry={reload} />
      ) : budgets.length === 0 ? (
        <div className="rounded-3xl border border-[#E8E8E3] bg-white p-5">
          <MiniEmpty
            icon={<PiggyBank className="h-4 w-4" />}
            title={t("budget.emptyTitle")}
            description={t("budget.emptyHint")}
            action={
              <Button variant="accent" size="sm" onClick={openCreate}>
                <Plus className="h-4 w-4" />
                {t("budget.add")}
              </Button>
            }
          />
        </div>
      ) : (
        <div className={`space-y-5 ${data.refreshing ? "opacity-70" : ""}`}>
          {budgets.map((budget) => {
            const progress = budget.progress;
            const over = progress.overBudget;
            const percent = progress.percentUsed ?? 0;
            const tone = progressTone(progress.percentUsed, over);
            const isActivePeriod = budget.periodStart <= today && budget.periodEnd >= today;
            return (
              <section
                key={budget.id}
                className={`rounded-3xl border bg-white p-5 shadow-[0_1px_2px_rgba(16,16,20,0.03)] sm:p-6 ${
                  over ? "border-rose-200" : "border-[#E8E8E3]"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold tracking-tight text-[#101014]">
                        {budget.name}
                      </h2>
                      <Badge variant={budget.status === "archived" ? "default" : "accent"}>
                        {t(`budget.${budget.status}`)}
                      </Badge>
                      {isActivePeriod && budget.status === "active" && (
                        <Badge variant="info">{t("budget.currentPeriod")}</Badge>
                      )}
                      {over && (
                        <Badge variant="danger">
                          <AlertTriangle className="h-3 w-3" />
                          {t("budget.over")}
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-[#777780]">
                      {t("budget.period")}: {formatDate(budget.periodStart, language)} –{" "}
                      {formatDate(budget.periodEnd, language)} ·{" "}
                      {t("budget.transactions", { count: progress.transactionCount })}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleToggleArchive(budget)}
                      disabled={busyId === budget.id}
                      aria-label={`${
                        budget.status === "archived"
                          ? t("budget.restore")
                          : t("budget.archive")
                      }: ${budget.name}`}
                      title={
                        budget.status === "archived"
                          ? t("budget.restore")
                          : t("budget.archive")
                      }
                      className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#777780] transition-colors hover:bg-[#F1F1EC] hover:text-[#101014] disabled:opacity-50"
                    >
                      {budget.status === "archived" ? (
                        <ArchiveRestore className="h-4 w-4" />
                      ) : (
                        <Archive className="h-4 w-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(budget)}
                      aria-label={`${t("common.edit")}: ${budget.name}`}
                      title={t("common.edit")}
                      className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#777780] transition-colors hover:bg-[#F1F1EC] hover:text-[#101014]"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingBudget(budget)}
                      aria-label={`${t("common.delete")}: ${budget.name}`}
                      title={t("common.delete")}
                      className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#777780] transition-colors hover:bg-rose-50 hover:text-rose-700"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Totals */}
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <div className="rounded-2xl bg-[#FAFAF7] p-4">
                    <p className="text-[11px] font-semibold tracking-wide text-[#777780]">
                      {t("budget.spent")}
                    </p>
                    <p
                      className={`mt-1 text-xl font-semibold tracking-tight ${
                        over ? "text-rose-700" : "text-[#101014]"
                      }`}
                    >
                      {formatMoney(progress.totalSpentMinor, budget.currency)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#777780]">
                      {t("budget.ofTotal", {
                        total: formatMoney(progress.totalLimitMinor, budget.currency),
                      })}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[#FAFAF7] p-4">
                    <p className="text-[11px] font-semibold tracking-wide text-[#777780]">
                      {over ? t("budget.over") : t("budget.remaining")}
                    </p>
                    <p
                      className={`mt-1 text-xl font-semibold tracking-tight ${
                        over ? "text-rose-700" : "text-[#101014]"
                      }`}
                    >
                      {formatMoney(Math.abs(progress.remainingMinor), budget.currency)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#777780]">
                      {over
                        ? t("budget.overBy", {
                            amount: formatMoney(
                              Math.abs(progress.remainingMinor),
                              budget.currency
                            ),
                          })
                        : t("budget.used", { percent: Math.round(percent) })}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[#FAFAF7] p-4">
                    <p className="text-[11px] font-semibold tracking-wide text-[#777780]">
                      {t("budget.allocated")} / {t("budget.unallocated")}
                    </p>
                    <p className="mt-1 text-xl font-semibold tracking-tight text-[#101014]">
                      {formatMoney(progress.unallocatedMinor, budget.currency)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#777780]">
                      {t("budget.allocated")}:{" "}
                      {formatMoney(progress.allocatedMinor, budget.currency)}
                    </p>
                  </div>
                </div>

                <div className="mt-4">
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="font-medium text-[#4b4b55]">
                      {t("budget.used", { percent: Math.round(percent) })}
                    </span>
                    {over && (
                      <span className="font-semibold text-rose-700">
                        {t("budget.overBy", {
                          amount: formatMoney(
                            Math.abs(progress.remainingMinor),
                            budget.currency
                          ),
                        })}
                      </span>
                    )}
                  </div>
                  <ProgressBar percent={percent} tone={tone} />
                </div>

                {/* Category limits */}
                <div className="mt-5">
                  <h3 className="text-xs font-semibold tracking-wide text-[#4b4b55]">
                    {t("budget.categoryLimits")}
                  </h3>
                  {budget.categories.length === 0 ? (
                    <p className="mt-2 rounded-2xl border border-dashed border-[#E8E8E3] bg-[#FAFAF7] px-4 py-3 text-xs text-[#777780]">
                      {t("budget.noCategoryLimits")}
                    </p>
                  ) : (
                    <ul className="mt-2.5 grid gap-x-8 gap-y-4 md:grid-cols-2">
                      {progress.categories.map((cat) => {
                        const catTone = progressTone(cat.percentUsed, cat.overAllocation);
                        const catOverBy = Math.max(0, -cat.remainingMinor);
                        return (
                          <li key={cat.category}>
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-[#101014]">
                                {cat.category}
                              </span>
                              <span
                                className={`tabular-nums ${
                                  cat.overAllocation
                                    ? "font-semibold text-rose-700"
                                    : "text-[#4b4b55]"
                                }`}
                              >
                                {formatMoney(cat.spentMinor, budget.currency)} /{" "}
                                {formatMoney(cat.limitMinor, budget.currency)}
                              </span>
                            </div>
                            <ProgressBar
                              percent={cat.percentUsed ?? 0}
                              tone={catTone}
                              className="mt-1.5 h-1.5"
                            />
                            <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              {cat.overAllocation ? (
                                <span className="font-medium text-rose-700">
                                  {t("budget.overLimit", {
                                    amount: formatMoney(catOverBy, budget.currency),
                                  })}
                                </span>
                              ) : (
                                <span className="text-[#777780]">
                                  {t("budget.remaining")}:{" "}
                                  {formatMoney(cat.remainingMinor, budget.currency)}
                                </span>
                              )}
                              <span className="text-[#777780]">
                                {cat.percentUsed !== null
                                  ? t("budget.used", {
                                      percent: Math.round(cat.percentUsed),
                                    })
                                  : t("budget.noLimit")}
                              </span>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {progress.spentWithoutCategoryLimit.length > 0 && (
                    <div className="mt-3 rounded-2xl bg-[#FAFAF7] px-4 py-3">
                      <p className="text-[11px] font-semibold tracking-wide text-[#777780]">
                        {t("budget.spentWithoutLimit")}
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#4b4b55]">
                        {progress.spentWithoutCategoryLimit.map((s) => (
                          <span key={s.category}>
                            {s.category}:{" "}
                            <span className="font-semibold text-[#101014]">
                              {formatMoney(s.spentMinor, budget.currency)}
                            </span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Spending trend */}
      <SectionCard
        title={
          <span className="inline-flex items-center gap-2">
            <TrendingUp className="h-4 w-4" />
            {t("budget.trends")}
          </span>
        }
        description={t("budget.trendsHint")}
      >
        {trends.length === 0 ? (
          <p className="text-xs text-[#777780]">{t("budget.trendsEmpty")}</p>
        ) : (
          <>
            <div className="flex h-44 items-end gap-2 sm:gap-4" role="img" aria-label={t("budget.trends")}>
              {trends.map((month) => {
                const heightPercent =
                  month.totalMinor > 0
                    ? Math.max(4, Math.round((month.totalMinor / trendsMax) * 100))
                    : 0;
                return (
                  <div key={month.month} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                    <span className="text-[10px] font-medium tabular-nums text-[#4b4b55] sm:text-[11px]">
                      {month.totalMinor > 0
                        ? formatMoney(month.totalMinor).replace(".00", "")
                        : "—"}
                    </span>
                    <div className="flex h-full w-full max-w-[56px] items-end overflow-hidden rounded-t-xl bg-[#F1F1EC]">
                      <div
                        className={`w-full rounded-t-xl transition-[height] duration-300 ${
                          month.month === currentMonth ? "bg-[#101014]" : "bg-[#B6F184]"
                        }`}
                        style={{ height: `${heightPercent}%` }}
                        title={`${monthLabelSafe(month.month)}: ${formatMoney(month.totalMinor)}`}
                      />
                    </div>
                    <span className="text-[10px] font-semibold text-[#777780] sm:text-[11px]">
                      {shortMonthLabel(month.month)}
                    </span>
                  </div>
                );
              })}
            </div>
            {trendsAllZero && (
              <p className="mt-3 text-xs text-[#777780]">{t("budget.trendsEmpty")}</p>
            )}
          </>
        )}
      </SectionCard>

      {/* Create / edit budget modal */}
      <Modal
        open={modalOpen}
        title={editingBudget ? t("budget.edit") : t("budget.add")}
        description={t("budget.modalHint")}
        onClose={closeModal}
        size="lg"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={closeModal} disabled={saving}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" form="budget-form" variant="accent" size="sm" disabled={saving}>
              {saving ? t("common.saving") : editingBudget ? t("common.save") : t("budget.add")}
            </Button>
          </>
        }
      >
        <form
          id="budget-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSave();
          }}
        >
          <Field label={t("budget.name")} htmlFor="budget-name">
            <Input
              id="budget-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("budget.namePlaceholder")}
              maxLength={80}
              autoFocus
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("budget.periodStart")} htmlFor="budget-period-start">
              <Input
                id="budget-period-start"
                type="date"
                value={periodStart}
                onChange={(e) => setPeriodStart(e.target.value)}
              />
            </Field>
            <Field label={t("budget.periodEnd")} htmlFor="budget-period-end">
              <Input
                id="budget-period-end"
                type="date"
                value={periodEnd}
                onChange={(e) => setPeriodEnd(e.target.value)}
              />
            </Field>
          </div>
          <Field
            label={t("budget.total")}
            htmlFor="budget-total"
            hint={t("budget.totalHint")}
          >
            <Input
              id="budget-total"
              inputMode="decimal"
              value={totalLimit}
              onChange={(e) => setTotalLimit(e.target.value)}
              placeholder="0.00"
            />
          </Field>

          <div className="rounded-2xl border border-[#E8E8E3] bg-[#FAFAF7] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[#101014]">
                  {t("budget.categoryLimits")}
                </p>
                <p className="mt-0.5 text-[11px] text-[#777780]">
                  {t("budget.categoryLimitsHint")}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={addCategoryRow}
                disabled={!nextAvailableCategory}
              >
                <Plus className="h-3.5 w-3.5" />
                {t("budget.addCategory")}
              </Button>
            </div>

            {rows.length === 0 ? (
              <p className="mt-3 text-xs text-[#777780]">{t("budget.noCategoryLimits")}</p>
            ) : (
              <div className="mt-3 space-y-2">
                {rows.map((row) => (
                  <div key={row.key} className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <Select
                      value={row.category}
                      onChange={(e) =>
                        updateCategoryRow(row.key, { category: e.target.value })
                      }
                      aria-label={t("common.category")}
                      className="sm:w-48"
                    >
                      {PERSONAL_CATEGORIES.filter(
                        (c) => c === row.category || !usedCategories.has(c)
                      ).map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </Select>
                    <Input
                      inputMode="decimal"
                      value={row.limit}
                      onChange={(e) =>
                        updateCategoryRow(row.key, { limit: e.target.value })
                      }
                      placeholder={t("budget.limitPlaceholder")}
                      aria-label={`${t("budget.limitFor")}: ${row.category}`}
                      className="sm:flex-1"
                    />
                    <button
                      type="button"
                      onClick={() => removeCategoryRow(row.key)}
                      aria-label={`${t("budget.removeCategory")}: ${row.category}`}
                      title={t("budget.removeCategory")}
                      className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#777780] transition-colors hover:bg-rose-50 hover:text-rose-700"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-[#E8E8E3] pt-3 text-[11px] text-[#777780]">
              <span>
                {t("budget.allocated")}:{" "}
                <strong className="text-[#101014]">{formatMoney(draftAllocated)}</strong>
              </span>
              <span>
                {t("budget.unallocated")}:{" "}
                <strong
                  className={
                    draftUnallocated !== null && draftUnallocated < 0
                      ? "text-rose-700"
                      : "text-[#101014]"
                  }
                >
                  {draftUnallocated !== null ? formatMoney(draftUnallocated) : "—"}
                </strong>
              </span>
            </div>
          </div>

          {formError && (
            <InlineNotice tone="danger" className="px-3 py-2 text-xs">
              {formError}
            </InlineNotice>
          )}
        </form>
      </Modal>

      <ConfirmDialog
        open={deletingBudget !== null}
        title={t("budget.deleteConfirm")}
        body={t("budget.deleteBody", { name: deletingBudget?.name ?? "" })}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        busy={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => {
          if (!deleting) setDeletingBudget(null);
        }}
      />
    </PersonalLayout>
  );
}

function monthLabelSafe(month: string): string {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return month;
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: "UTC",
    year: "numeric",
    month: "long",
  }).format(new Date(Date.UTC(y, m - 1, 15)));
}
