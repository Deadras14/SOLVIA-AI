import React, { useEffect, useMemo, useState } from "react";
import {
  FileText,
  Pencil,
  Plus,
  Receipt,
  Search,
  Trash2,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Select, Textarea } from "@/components/ui/input";
import { ActionsPanel } from "@/features/personal/actions-panel";
import { usePersonalI18n } from "@/features/personal/context";
import { DocumentBridge } from "@/features/personal/document-bridge";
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
  StatCard,
} from "@/features/personal/ui";
import { useAsyncData } from "@/features/personal/use-async";
import {
  createExpense,
  deleteExpense,
  errorMessage,
  getClientTimeZone,
  listExpenses,
  listPersonalDocuments,
  updateExpense,
  type ExpenseInput,
  type ExpenseListParams,
  type ExpenseListResponse,
  type PersonalDocumentItem,
  type PersonalExpense,
} from "@/lib/personal/api";
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  PERSONAL_CATEGORIES,
} from "@/lib/personal/constants";
import {
  formatDate,
  formatMoney,
  monthLabel,
  paymentMethodLabel,
} from "@/lib/personal/format";
import { minorToInput, parseAmountToMinor } from "@/lib/personal/money";
import { todayInTz } from "@/lib/personal/timezone";

type ExpenseSort = NonNullable<ExpenseListParams["sort"]>;

export default function PersonalExpensesPage() {
  const { t, language } = usePersonalI18n();
  const tz = getClientTimeZone();
  const today = todayInTz(tz);
  const currentMonth = today.slice(0, 7);

  // Filters
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [category, setCategory] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [month, setMonth] = useState(currentMonth);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState<ExpenseSort>("date_desc");

  useEffect(() => {
    const handle = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(handle);
  }, [search]);

  const usingRange = Boolean(from || to);
  const effectiveMonth = usingRange ? undefined : month || undefined;

  const params: ExpenseListParams = {
    q: debouncedSearch || undefined,
    category: category || undefined,
    paymentMethod: paymentMethod || undefined,
    month: effectiveMonth,
    from: from || undefined,
    to: to || undefined,
    sort,
  };

  const data = useAsyncData<ExpenseListResponse>(
    () => listExpenses(params),
    [debouncedSearch, category, paymentMethod, effectiveMonth, from, to, sort]
  );
  const reload = data.reload;

  // Personal documents (for the optional attachment reference)
  const docsState = useAsyncData<PersonalDocumentItem[]>(
    () => listPersonalDocuments(),
    []
  );
  const docs = useMemo(() => docsState.data ?? [], [docsState.data]);

  // Draft token shared with the AI actions panel
  const [draftsToken, setDraftsToken] = useState(0);

  // UI feedback
  const [flash, setFlash] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<PersonalExpense | null>(null);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [formCategory, setFormCategory] = useState<string>("Food");
  const [formPayment, setFormPayment] = useState<string>("cash");
  const [transactionDate, setTransactionDate] = useState(today);
  const [notes, setNotes] = useState("");
  const [documentId, setDocumentId] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Delete confirm
  const [deletingExpense, setDeletingExpense] = useState<PersonalExpense | null>(null);
  const [deleting, setDeleting] = useState(false);

  const expenses = data.data?.expenses ?? [];
  const summary = data.data?.summary;

  function openCreate() {
    setEditingExpense(null);
    setDescription("");
    setAmount("");
    setFormCategory("Food");
    setFormPayment("cash");
    setTransactionDate(today);
    setNotes("");
    setDocumentId("");
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(expense: PersonalExpense) {
    setEditingExpense(expense);
    setDescription(expense.description);
    setAmount(minorToInput(expense.amountMinor));
    setFormCategory(expense.category);
    setFormPayment(expense.paymentMethod);
    setTransactionDate(expense.transactionDate);
    setNotes(expense.notes ?? "");
    setDocumentId(expense.documentId ?? "");
    setFormError(null);
    setModalOpen(true);
  }

  function closeModal() {
    if (saving) return;
    setModalOpen(false);
  }

  async function handleSave() {
    const trimmedDescription = description.trim();
    if (!trimmedDescription) {
      setFormError(t("expenses.descriptionRequired"));
      return;
    }
    const amountMinor = parseAmountToMinor(amount);
    if (amountMinor === null) {
      setFormError(t("expenses.amountInvalid"));
      return;
    }
    if (!transactionDate) {
      setFormError(t("expenses.dateRequired"));
      return;
    }
    const payload: ExpenseInput = {
      description: trimmedDescription,
      amountMinor,
      category: formCategory,
      paymentMethod: formPayment,
      transactionDate,
      notes: notes.trim() || null,
      documentId: documentId || null,
    };
    setSaving(true);
    setFormError(null);
    try {
      if (editingExpense) {
        await updateExpense(editingExpense.id, payload);
        setFlash(t("expenses.updated"));
      } else {
        await createExpense(payload);
        setFlash(t("expenses.created"));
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
    if (!deletingExpense) return;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteExpense(deletingExpense.id);
      setDeletingExpense(null);
      setFlash(t("expenses.deleted"));
      reload();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  }

  function clearFilters() {
    setSearch("");
    setDebouncedSearch("");
    setCategory("");
    setPaymentMethod("");
    setMonth(currentMonth);
    setFrom("");
    setTo("");
    setSort("date_desc");
  }

  const docNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const doc of docs) map.set(doc.id, doc.fileName);
    return map;
  }, [docs]);

  const hasNonDefaultFilters = Boolean(
    debouncedSearch ||
      category ||
      paymentMethod ||
      from ||
      to ||
      sort !== "date_desc" ||
      month !== currentMonth
  );

  const periodLabel = usingRange
    ? `${from ? formatDate(from, language) : "…"} – ${to ? formatDate(to, language) : "…"}`
    : month
    ? monthLabel(month, language)
    : t("common.all");

  return (
    <PersonalLayout
      page="expenses"
      title={t("page.expenses.title")}
      subtitle={t("page.expenses.subtitle")}
      actions={
        <Button variant="accent" size="sm" onClick={openCreate}>
          <Plus className="h-4 w-4" />
          {t("expenses.add")}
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

      {/* Summary */}
      <div className="grid gap-4 lg:grid-cols-3">
        <StatCard
          label={t("expenses.totalShown")}
          value={
            summary ? (
              formatMoney(summary.totalMinor, summary.currency)
            ) : (
              <span className="text-[#B0B0AA]">—</span>
            )
          }
          hint={
            summary
              ? `${t("expenses.entries", { count: summary.count })} · ${periodLabel}`
              : undefined
          }
          icon={<Wallet className="h-4 w-4" />}
          tone="accent"
        />
        <div className="rounded-3xl border border-[#E8E8E3] bg-white p-5 lg:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold tracking-wide text-[#777780]">
              {t("expenses.breakdown")}
            </h2>
            <span className="text-[11px] text-[#777780]">{periodLabel}</span>
          </div>
          {summary && summary.byCategory.length > 0 ? (
            <ul className="mt-3 grid gap-x-8 gap-y-3 sm:grid-cols-2">
              {summary.byCategory.map((cat) => {
                const percent =
                  summary.totalMinor > 0
                    ? Math.round((cat.totalMinor / summary.totalMinor) * 100)
                    : 0;
                return (
                  <li key={cat.category}>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[#101014]">{cat.category}</span>
                      <span className="text-[#4b4b55]">
                        {formatMoney(cat.totalMinor, summary.currency)}{" "}
                        <span className="text-[#777780]">
                          · {percent}% · {cat.count}
                        </span>
                      </span>
                    </div>
                    <ProgressBar percent={percent} className="mt-1.5 h-1.5" />
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-3 text-xs text-[#777780]">{t("expenses.noBreakdown")}</p>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-3xl border border-[#E8E8E3] bg-white p-4">
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#777780]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("expenses.searchPlaceholder")}
              aria-label={t("common.search")}
              className="pl-9"
            />
          </div>
          <Select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label={t("common.category")}
          >
            <option value="">{t("expenses.allCategories")}</option>
            {PERSONAL_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
          <Select
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value)}
            aria-label={t("expenses.paymentMethod")}
          >
            <option value="">{t("expenses.allPayments")}</option>
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {PAYMENT_METHOD_LABELS[m]}
              </option>
            ))}
          </Select>
          <Select
            value={sort}
            onChange={(e) => setSort(e.target.value as ExpenseSort)}
            aria-label={t("expenses.sort.label")}
          >
            <option value="date_desc">{t("expenses.sort.date_desc")}</option>
            <option value="date_asc">{t("expenses.sort.date_asc")}</option>
            <option value="amount_desc">{t("expenses.sort.amount_desc")}</option>
            <option value="amount_asc">{t("expenses.sort.amount_asc")}</option>
          </Select>
        </div>
        <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="expenses-month" className="mb-1 block text-[11px] font-semibold text-[#777780]">
              {t("expenses.month")}
            </label>
            <Input
              id="expenses-month"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              disabled={usingRange}
              className={usingRange ? "opacity-50" : ""}
            />
          </div>
          <div>
            <label htmlFor="expenses-from" className="mb-1 block text-[11px] font-semibold text-[#777780]">
              {t("expenses.from")}
            </label>
            <Input
              id="expenses-from"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="expenses-to" className="mb-1 block text-[11px] font-semibold text-[#777780]">
              {t("expenses.to")}
            </label>
            <Input
              id="expenses-to"
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
          <div className="flex items-end">
            <p className="pb-1 text-[11px] leading-relaxed text-[#777780]">
              {t("expenses.dateRangeHint")}
            </p>
          </div>
        </div>
        {hasNonDefaultFilters && (
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              onClick={clearFilters}
              className="cursor-pointer text-xs font-semibold text-[#101014] underline underline-offset-2 hover:text-[#4b4b55]"
            >
              {t("expenses.resetFilters")}
            </button>
          </div>
        )}
      </div>

      {/* Expense list */}
      {data.loading ? (
        <LoadingBlock />
      ) : data.error && !data.data ? (
        <ErrorBlock message={data.error} onRetry={reload} />
      ) : expenses.length === 0 ? (
        <div className="rounded-3xl border border-[#E8E8E3] bg-white p-5">
          <MiniEmpty
            icon={<Receipt className="h-4 w-4" />}
            title={t("expenses.noExpenses")}
            description={t("expenses.noExpensesHint")}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="accent" size="sm" onClick={openCreate}>
                  <Plus className="h-4 w-4" />
                  {t("expenses.add")}
                </Button>
                {hasNonDefaultFilters && (
                  <Button variant="outline" size="sm" onClick={clearFilters}>
                    {t("expenses.resetFilters")}
                  </Button>
                )}
              </div>
            }
          />
        </div>
      ) : (
        <div
          className={`overflow-hidden rounded-3xl border border-[#E8E8E3] bg-white ${
            data.refreshing ? "opacity-70" : ""
          }`}
        >
          <ul className="divide-y divide-[#E8E8E3]">
            {expenses.map((expense) => (
              <li
                key={expense.id}
                className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F1F1EC] text-[#101014]">
                    <Receipt className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#101014]">
                      {expense.description}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <Badge variant="default">{expense.category}</Badge>
                      <span className="text-[11px] text-[#777780]">
                        {formatDate(expense.transactionDate, language)} ·{" "}
                        {paymentMethodLabel(expense.paymentMethod)}
                      </span>
                      {expense.documentId && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[#4b4b55]">
                          <FileText className="h-3 w-3" />
                          {docNameById.get(expense.documentId) ?? t("expenses.linkedDoc")}
                        </span>
                      )}
                    </div>
                    {expense.notes && (
                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#777780]">
                        {expense.notes}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 sm:justify-end">
                  <span className="text-sm font-semibold tabular-nums text-[#101014]">
                    {formatMoney(expense.amountMinor, expense.currency)}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(expense)}
                      aria-label={`${t("common.edit")}: ${expense.description}`}
                      title={t("common.edit")}
                      className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#777780] transition-colors hover:bg-[#F1F1EC] hover:text-[#101014]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingExpense(expense)}
                      aria-label={`${t("common.delete")}: ${expense.description}`}
                      title={t("common.delete")}
                      className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#777780] transition-colors hover:bg-rose-50 hover:text-rose-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* AI drafts & document bridge */}
      <ActionsPanel onChanged={reload} refreshToken={draftsToken} />
      <DocumentBridge
        onChanged={() => {
          reload();
          docsState.reload();
        }}
        onDraftsCreated={() => setDraftsToken((n) => n + 1)}
      />

      {/* Create / edit expense modal */}
      <Modal
        open={modalOpen}
        title={editingExpense ? t("expenses.edit") : t("expenses.new")}
        description={t("expenses.modalHint")}
        onClose={closeModal}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={closeModal} disabled={saving}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" form="expense-form" variant="accent" size="sm" disabled={saving}>
              {saving ? t("common.saving") : editingExpense ? t("common.save") : t("expenses.add")}
            </Button>
          </>
        }
      >
        <form
          id="expense-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSave();
          }}
        >
          <Field label={t("common.description")} htmlFor="expense-description">
            <Input
              id="expense-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("expenses.descriptionPlaceholder")}
              maxLength={200}
              autoFocus
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={t("expenses.amount")}
              htmlFor="expense-amount"
              hint={t("expenses.amountHint")}
            >
              <Input
                id="expense-amount"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
              />
            </Field>
            <Field label={t("expenses.transactionDate")} htmlFor="expense-date">
              <Input
                id="expense-date"
                type="date"
                value={transactionDate}
                onChange={(e) => setTransactionDate(e.target.value)}
              />
            </Field>
            <Field label={t("common.category")} htmlFor="expense-category">
              <Select
                id="expense-category"
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value)}
              >
                {PERSONAL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("expenses.paymentMethod")} htmlFor="expense-payment">
              <Select
                id="expense-payment"
                value={formPayment}
                onChange={(e) => setFormPayment(e.target.value)}
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {PAYMENT_METHOD_LABELS[m]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field
            label={t("expenses.chooseDoc")}
            htmlFor="expense-document"
            hint={t("expenses.linkedDocHint")}
          >
            <Select
              id="expense-document"
              value={documentId}
              onChange={(e) => setDocumentId(e.target.value)}
            >
              <option value="">{t("expenses.noLinkedDoc")}</option>
              {docs.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.fileName}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label={`${t("common.notes")} (${t("common.optional")})`}
            htmlFor="expense-notes"
          >
            <Textarea
              id="expense-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={1000}
            />
          </Field>
          {formError && (
            <InlineNotice tone="danger" className="px-3 py-2 text-xs">
              {formError}
            </InlineNotice>
          )}
        </form>
      </Modal>

      <ConfirmDialog
        open={deletingExpense !== null}
        title={t("expenses.deleteConfirm")}
        body={t("expenses.deleteBody", {
          description: deletingExpense?.description ?? "",
        })}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        busy={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => {
          if (!deleting) setDeletingExpense(null);
        }}
      />
    </PersonalLayout>
  );
}
