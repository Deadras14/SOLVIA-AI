import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Archive,
  ArchiveRestore,
  Coins,
  FileCheck2,
  FileText,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ConfirmDialog,
  ErrorBlock,
  Field,
  LoadingBlock,
  MiniEmpty,
  Modal,
  SectionCard,
  StatCard,
} from "@/features/personal/ui";
import { BusinessLayout } from "@/features/business/BusinessLayout";
import { useBusiness } from "@/features/business/context";
import { useBusinessData } from "@/features/business/use-business";
import { useDebouncedValue } from "@/features/business/use-debounced";
import { BusinessNotice, type BusinessFlash } from "@/features/business/BusinessNotice";
import { DateRangeControl, useBizRange } from "@/features/business/DateRangeControl";
import { ProposalCard } from "@/features/business/ProposalCard";
import { HorizontalBars } from "@/features/business/charts";
import { filterBarClass, inputClass, selectClass, textareaClass } from "@/features/business/form-ui";
import { expenseCategoryLabel, paymentMethodLabel } from "@/features/business/labels";
import { bizDate, bizMoney, parsePesoInput, toPesoInput, useBizT } from "@/lib/business/i18n";
import {
  BUSINESS_EXPENSE_CATEGORIES,
  BUSINESS_PAYMENT_METHODS,
  MAX_BUSINESS_AMOUNT_MINOR,
  type BusinessExpenseCategory,
  type BusinessPaymentMethod,
} from "@/lib/business/constants";
import {
  archiveExpense,
  businessErrorMessage,
  createDocumentExpenseProposal,
  createExpense,
  getDocumentSuggestion,
  getExpenseSummary,
  listBusinessDocuments,
  listExpenses,
  listProposals,
  restoreExpense,
  updateExpense,
  type BusinessDocument,
  type BusinessDocumentSuggestion,
  type BusinessExpense,
  type BusinessProposal,
} from "@/lib/business/api";
import { getClientTimeZone } from "@/lib/personal/api";
import { dateStringInTz } from "@/lib/personal/timezone";
import { cn } from "@/lib/utilities/cn";

// ============================================================================
// Expense form modal (create / edit)
// ============================================================================

interface ExpenseFormValues {
  title: string;
  category: BusinessExpenseCategory;
  amount: string;
  expenseDate: string;
  paymentMethod: BusinessPaymentMethod;
  vendorName: string;
  documentId: string;
  notes: string;
}

function ExpenseFormModal({
  workspaceId,
  open,
  editing,
  documents,
  onClose,
  onSaved,
}: {
  workspaceId: string;
  open: boolean;
  editing: BusinessExpense | null;
  documents: BusinessDocument[];
  onClose: () => void;
  onSaved: (expense: BusinessExpense, mode: "created" | "updated") => void;
}) {
  const { bt } = useBizT();
  const timezone = getClientTimeZone();
  const today = dateStringInTz(new Date(), timezone);

  const [values, setValues] = useState<ExpenseFormValues>({
    title: "",
    category: "other",
    amount: "",
    expenseDate: today,
    paymentMethod: "cash",
    vendorName: "",
    documentId: "",
    notes: "",
  });
  const [errors, setErrors] = useState<Partial<Record<keyof ExpenseFormValues, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    setSaving(false);
    if (editing) {
      setValues({
        title: editing.title,
        category: editing.category,
        amount: toPesoInput(editing.amountMinor),
        expenseDate: editing.expenseDate,
        paymentMethod: editing.paymentMethod,
        vendorName: editing.vendorName ?? "",
        documentId: editing.documentId ?? "",
        notes: editing.notes ?? "",
      });
    } else {
      setValues({
        title: "",
        category: "other",
        amount: "",
        expenseDate: dateStringInTz(new Date(), timezone),
        paymentMethod: "cash",
        vendorName: "",
        documentId: "",
        notes: "",
      });
    }
  }, [open, editing, timezone]);

  function set<K extends keyof ExpenseFormValues>(key: K, value: ExpenseFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    const next: typeof errors = {};
    const title = values.title.trim();
    const amountMinor = parsePesoInput(values.amount);
    if (!title) next.title = bt("Title is required.");
    else if (title.length > 160) next.title = bt("Title must be 160 characters or fewer.");
    if (amountMinor === null || amountMinor < 1) next.amount = bt("Enter an amount greater than zero (for example 850 or 149.50).");
    else if (amountMinor > MAX_BUSINESS_AMOUNT_MINOR) next.amount = bt("Amount is too large.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(values.expenseDate)) next.expenseDate = bt("Choose the date the expense was incurred.");
    if (values.vendorName.trim().length > 160) next.vendorName = bt("Vendor name must be 160 characters or fewer.");
    if (values.notes.trim().length > 1000) next.notes = bt("Notes must be 1000 characters or fewer.");
    setErrors(next);
    if (Object.keys(next).length > 0 || amountMinor === null) return;

    const payload = {
      title,
      category: values.category,
      amountMinor,
      expenseDate: values.expenseDate,
      paymentMethod: values.paymentMethod,
      vendorName: values.vendorName.trim() || null,
      documentId: values.documentId || null,
      notes: values.notes.trim() || null,
    };
    setSaving(true);
    try {
      if (editing) {
        const res = await updateExpense(workspaceId, editing.id, payload);
        onSaved(res.expense, "updated");
      } else {
        const res = await createExpense(workspaceId, payload);
        onSaved(res.expense, "created");
      }
    } catch (err) {
      setFormError(businessErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      title={editing ? bt("Edit expense") : bt("Add expense")}
      description={bt(
        "Log a business expense with its category, date, and payment method. Link a receipt document if uploaded."
      )}
      size="lg"
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>
            {bt("Cancel")}
          </Button>
          <Button type="submit" form="expense-form" size="sm" disabled={saving}>
            {saving ? bt("Saving…") : editing ? bt("Save changes") : bt("Add expense")}
          </Button>
        </>
      }
    >
      <form id="expense-form" onSubmit={handleSubmit} className="space-y-4" noValidate>
        {formError && (
          <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {formError}
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={bt("Title")} htmlFor="expense-title" error={errors.title} className="sm:col-span-2">
            <input
              id="expense-title"
              type="text"
              value={values.title}
              onChange={(e) => set("title", e.target.value)}
              placeholder={bt("e.g. Meralco December bill, or Coffee beans restock")}
              className={inputClass}
              maxLength={160}
              autoFocus
              required
            />
          </Field>
          <Field label={bt("Category")} htmlFor="expense-category" error={errors.category}>
            <select
              id="expense-category"
              value={values.category}
              onChange={(e) => set("category", e.target.value as BusinessExpenseCategory)}
              className={selectClass}
            >
              {BUSINESS_EXPENSE_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {expenseCategoryLabel(c.id, bt)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={bt("Amount (₱)")} htmlFor="expense-amount" error={errors.amount} hint={bt("Use up to two decimal places, e.g. 1875.40.")}>
            <input
              id="expense-amount"
              type="text"
              inputMode="decimal"
              value={values.amount}
              onChange={(e) => set("amount", e.target.value)}
              placeholder="0.00"
              className={cn(inputClass, "tabular-nums", errors.amount && "border-rose-300")}
              required
            />
          </Field>
          <Field label={bt("Expense date")} htmlFor="expense-date" error={errors.expenseDate}>
            <input
              id="expense-date"
              type="date"
              value={values.expenseDate}
              max="2100-12-31"
              onChange={(e) => set("expenseDate", e.target.value)}
              className={inputClass}
              required
            />
          </Field>
          <Field label={bt("Payment method")} htmlFor="expense-method">
            <select
              id="expense-method"
              value={values.paymentMethod}
              onChange={(e) => set("paymentMethod", e.target.value as BusinessPaymentMethod)}
              className={selectClass}
            >
              {BUSINESS_PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {paymentMethodLabel(m, bt)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={bt("Vendor / payee (optional)")} htmlFor="expense-vendor" error={errors.vendorName}>
            <input
              id="expense-vendor"
              type="text"
              value={values.vendorName}
              onChange={(e) => set("vendorName", e.target.value)}
              placeholder={bt("e.g. Meralco, Shopee, or Landlord")}
              className={inputClass}
              maxLength={160}
            />
          </Field>
          <Field label={bt("Linked document (optional)")} htmlFor="expense-document" hint={bt("Link a receipt or bill uploaded to Documents.")}>
            <select
              id="expense-document"
              value={values.documentId}
              onChange={(e) => set("documentId", e.target.value)}
              className={selectClass}
            >
              <option value="">{bt("No receipt linked")}</option>
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.fileName} ({d.category})
                </option>
              ))}
            </select>
          </Field>
          <Field label={bt("Notes (optional)")} htmlFor="expense-notes" error={errors.notes} className="sm:col-span-2">
            <textarea
              id="expense-notes"
              value={values.notes}
              onChange={(e) => set("notes", e.target.value)}
              placeholder={bt("e.g. Official receipt #12345, OR received")}
              className={textareaClass}
              maxLength={1000}
            />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

// ============================================================================
// Document Intelligence Review Modal (Bridge: extract -> review -> draft proposal)
// ============================================================================

function DocumentBridgeModal({
  workspaceId,
  document,
  suggestion,
  onClose,
  onDrafted,
}: {
  workspaceId: string;
  document: BusinessDocument;
  suggestion: BusinessDocumentSuggestion;
  onClose: () => void;
  onDrafted: (proposal: BusinessProposal) => void;
}) {
  const { bt } = useBizT();
  const timezone = getClientTimeZone();
  const today = dateStringInTz(new Date(), timezone);

  const [title, setTitle] = useState(suggestion.suggestedTitle);
  const [category, setCategory] = useState<BusinessExpenseCategory>(suggestion.suggestedCategory);
  const [amount, setAmount] = useState(toPesoInput(suggestion.amountDueMinor ?? 0));
  const [date, setDate] = useState(suggestion.transactionDate ?? today);
  const [method, setMethod] = useState<BusinessPaymentMethod>("other");
  const [vendor, setVendor] = useState(suggestion.issuer ?? "");
  const [notes, setNotes] = useState(
    `Created from document “${suggestion.fileName}”${suggestion.isDemoExtraction ? " (demo extraction — verify figures)" : ""}.`
  );

  const [errors, setErrors] = useState<{ title?: string; amount?: string; date?: string }>( {});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleDraftProposal(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);
    const next: typeof errors = {};
    const cleanTitle = title.trim();
    const amountMinor = parsePesoInput(amount);
    if (!cleanTitle) next.title = bt("Expense title is required.");
    if (amountMinor === null || amountMinor < 1) next.amount = bt("Enter an amount greater than zero.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) next.date = bt("Choose a valid date.");
    setErrors(next);
    if (Object.keys(next).length > 0 || amountMinor === null) return;

    setSubmitting(true);
    try {
      const res = await createDocumentExpenseProposal(workspaceId, document.id, {
        title: cleanTitle,
        category,
        amountMinor,
        expenseDate: date,
        paymentMethod: method,
        vendorName: vendor.trim() || null,
        notes: notes.trim() || null,
      });
      onDrafted(res.proposal);
    } catch (err) {
      setFormError(businessErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open
      onClose={() => {
        if (!submitting) onClose();
      }}
      title={bt("Review document extraction")}
      description={`${document.fileName} · ${bt(
        "Verify the extracted figures and make any corrections. Submitting creates a draft proposal that requires explicit approval before saving."
      )}`}
      size="lg"
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={submitting}>
            {bt("Cancel")}
          </Button>
          <Button type="submit" form="doc-bridge-form" size="sm" disabled={submitting}>
            {submitting ? bt("Creating draft…") : bt("Create expense draft")}
          </Button>
        </>
      }
    >
      <form id="doc-bridge-form" onSubmit={handleDraftProposal} className="space-y-4" noValidate>
        {formError && (
          <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {formError}
          </div>
        )}
        {suggestion.isDemoExtraction && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900">
            {bt("Demo extraction — please review amounts and dates carefully before proposing a draft.")}
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={bt("Expense title")} htmlFor="bridge-title" error={errors.title} className="sm:col-span-2">
            <input
              id="bridge-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={inputClass}
              maxLength={160}
              required
            />
          </Field>
          <Field label={bt("Category")} htmlFor="bridge-category">
            <select
              id="bridge-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as BusinessExpenseCategory)}
              className={selectClass}
            >
              {BUSINESS_EXPENSE_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {expenseCategoryLabel(c.id, bt)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={bt("Extracted amount (₱)")} htmlFor="bridge-amount" error={errors.amount}>
            <input
              id="bridge-amount"
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className={cn(inputClass, "tabular-nums", errors.amount && "border-rose-300")}
              required
            />
          </Field>
          <Field label={bt("Expense date")} htmlFor="bridge-date" error={errors.date}>
            <input
              id="bridge-date"
              type="date"
              value={date}
              max="2100-12-31"
              onChange={(e) => setDate(e.target.value)}
              className={inputClass}
              required
            />
          </Field>
          <Field label={bt("Payment method")} htmlFor="bridge-method">
            <select
              id="bridge-method"
              value={method}
              onChange={(e) => setMethod(e.target.value as BusinessPaymentMethod)}
              className={selectClass}
            >
              {BUSINESS_PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {paymentMethodLabel(m, bt)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={bt("Vendor / payee")} htmlFor="bridge-vendor" className="sm:col-span-2">
            <input
              id="bridge-vendor"
              type="text"
              value={vendor}
              onChange={(e) => setVendor(e.target.value)}
              className={inputClass}
              maxLength={160}
            />
          </Field>
          <Field label={bt("Proposal notes")} htmlFor="bridge-notes" className="sm:col-span-2">
            <textarea
              id="bridge-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={textareaClass}
              maxLength={1000}
            />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

// ============================================================================
// Page
// ============================================================================

export default function BusinessExpensesPage() {
  const { language, bt } = useBizT();
  const { activeWorkspace, activeWorkspaceId } = useBusiness();
  const canArchive = activeWorkspace?.role === "owner" || activeWorkspace?.role === "admin";
  const range = useBizRange("this_month");

  const [searchInput, setSearchInput] = useState("");
  const search = useDebouncedValue(searchInput, 280);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [methodFilter, setMethodFilter] = useState("");
  const [showArchived, setShowArchived] = useState(false);

  const [flash, setFlash] = useState<BusinessFlash | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<BusinessExpense | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<BusinessExpense | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Document bridge state
  const [selectedDocId, setSelectedDocId] = useState("");
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [bridgeTarget, setBridgeTarget] = useState<{ document: BusinessDocument; suggestion: BusinessDocumentSuggestion } | null>(null);

  const list = useBusinessData(
    (ws) =>
      listExpenses(ws, {
        preset: range.applied.preset,
        from: range.applied.preset === "custom" ? range.applied.from : undefined,
        to: range.applied.preset === "custom" ? range.applied.to : undefined,
        category: categoryFilter as BusinessExpenseCategory | "",
        paymentMethod: methodFilter as BusinessPaymentMethod | "",
        q: search || undefined,
        includeArchived: showArchived,
      }),
    [range.rangeKey, categoryFilter, methodFilter, search, showArchived]
  );

  const summaryData = useBusinessData((ws) => getExpenseSummary(ws), []);
  const documentsData = useBusinessData((ws) => listBusinessDocuments(ws), []);
  const proposalsData = useBusinessData((ws) => listProposals(ws, "pending"), []);

  const expenses = list.data?.expenses ?? [];
  const summary = list.data?.summary;
  const documents = documentsData.data?.documents ?? [];
  const pendingProposals = proposalsData.data?.proposals ?? [];

  const hasFilters = Boolean(
    search || categoryFilter || methodFilter || showArchived || range.applied.preset !== "this_month"
  );

  function clearFilters() {
    setSearchInput("");
    setCategoryFilter("");
    setMethodFilter("");
    setShowArchived(false);
    range.reset();
  }

  function handleSaved(expense: BusinessExpense, mode: "created" | "updated") {
    setFormOpen(false);
    setEditing(null);
    setFlash({
      tone: "success",
      text: mode === "created" ? bt("Expense recorded.") : bt("Expense updated."),
    });
    list.reload();
    summaryData.reload();
  }

  async function handleArchiveToggle() {
    if (!archiveTarget || !activeWorkspaceId) return;
    setBusyId(archiveTarget.id);
    try {
      const isArchived = Boolean(archiveTarget.archivedAt);
      if (isArchived) await restoreExpense(activeWorkspaceId, archiveTarget.id);
      else await archiveExpense(activeWorkspaceId, archiveTarget.id);
      setFlash({
        tone: "success",
        text: isArchived ? bt("Expense restored.") : bt("Expense archived."),
      });
      setArchiveTarget(null);
      list.reload();
      summaryData.reload();
    } catch (err) {
      setFlash({ tone: "danger", text: businessErrorMessage(err) });
      setArchiveTarget(null);
    } finally {
      setBusyId(null);
    }
  }

  async function handleStartBridge() {
    if (!selectedDocId || !activeWorkspaceId || loadingDoc) return;
    setLoadingDoc(true);
    try {
      const doc = documents.find((d) => d.id === selectedDocId);
      if (!doc) return;
      const res = await getDocumentSuggestion(activeWorkspaceId, doc.id);
      setBridgeTarget({ document: doc, suggestion: res.suggestion });
    } catch (err) {
      setFlash({ tone: "danger", text: businessErrorMessage(err) });
    } finally {
      setLoadingDoc(false);
    }
  }

  const avgMinor = summary && summary.count > 0 ? Math.round(summary.totalMinor / summary.count) : 0;
  const topCategory = summary?.byCategory[0];

  return (
    <BusinessLayout
      page="expenses"
      title={bt("Expenses")}
      subtitle={bt(
        "Track operating expenses with vendor details, categories, and original document references. Use Phase 3 Document Intelligence to review extracted receipt figures and propose draft expenses."
      )}
      actions={
        <Button
          size="sm"
          className="h-10"
          onClick={() => { setEditing(null); setFormOpen(true); }}
          disabled={!activeWorkspaceId}
        >
          <Plus className="h-4 w-4" />
          {bt("Add expense")}
        </Button>
      }
    >
      <BusinessNotice flash={flash} onDismiss={() => setFlash(null)} />

      {/* Document Intelligence bridge card */}
      <div className="rounded-3xl border border-[#E8E8E3] bg-[#101014] p-5 text-[#FAFAF7] shadow-[0_1px_2px_rgba(16,16,20,0.03)] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-[#B6F184] text-[#101014]">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-semibold text-[#FAFAF7]">{bt("Document Intelligence bridge")}</h2>
              <p className="text-xs text-white/70">
                {bt("Extract receipt values → review & correct figures → create an expense proposal → explicit approval")}
              </p>
            </div>
          </div>
          <Link
            to="/app/documents"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/20 bg-transparent px-3.5 text-xs font-semibold text-white transition-colors hover:bg-white/10"
          >
            <FileText className="h-3.5 w-3.5" />
            {bt("Manage documents")}
          </Link>
        </div>

        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <select
            value={selectedDocId}
            onChange={(e) => setSelectedDocId(e.target.value)}
            className="h-10 w-full rounded-xl border border-white/20 bg-white/10 px-3 text-xs font-medium text-white transition-colors focus:border-[#B6F184] focus:outline-none sm:flex-1"
          >
            <option value="" className="bg-[#101014] text-white">
              {documents.length === 0 ? bt("No documents in this business workspace yet") : bt("Select a business document / receipt…")}
            </option>
            {documents.map((d) => (
              <option key={d.id} value={d.id} className="bg-[#101014] text-white">
                {d.fileName} ({d.documentType})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleStartBridge}
            disabled={!selectedDocId || loadingDoc}
            className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#B6F184] px-4 text-xs font-semibold text-[#101014] transition-colors hover:bg-[#a5e66f] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <FileCheck2 className="h-3.5 w-3.5" />
            {loadingDoc ? bt("Extracting…") : bt("Extract & review suggestion")}
          </button>
        </div>
      </div>

      {/* Pending proposals */}
      {pendingProposals.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-amber-600" />
            <h2 className="text-sm font-semibold text-[#101014]">{bt("Pending action proposals")}</h2>
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
              {pendingProposals.length}
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {pendingProposals.map((prop) => (
              <ProposalCard
                key={prop.id}
                workspaceId={activeWorkspaceId!}
                proposal={prop}
                canApprove={activeWorkspace?.role === "owner" || activeWorkspace?.role === "admin"}
                onChanged={(flash, opts) => {
                  setFlash(flash);
                  if (opts?.reload) proposalsData.reload();
                  else {
                    proposalsData.reload();
                    list.reload();
                    summaryData.reload();
                  }
                }}
              />
            ))}
          </div>
        </div>
      )}

      {/* Filters */}
      <div className={filterBarClass}>
        <div className="relative min-w-0 flex-1 sm:min-w-[200px]">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#9a9aa2]" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={bt("Search expenses by title, vendor, or notes")}
            aria-label={bt("Search expenses")}
            className={cn(inputClass, "pl-9")}
          />
        </div>
        <DateRangeControl range={range} />
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label={bt("Category")}
          className={cn(selectClass, "sm:w-44")}
        >
          <option value="">{bt("All categories")}</option>
          {BUSINESS_EXPENSE_CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {expenseCategoryLabel(c.id, bt)}
            </option>
          ))}
        </select>
        <select
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value)}
          aria-label={bt("Payment method")}
          className={cn(selectClass, "sm:w-40")}
        >
          <option value="">{bt("All methods")}</option>
          {BUSINESS_PAYMENT_METHODS.map((m) => (
            <option key={m} value={m}>
              {paymentMethodLabel(m, bt)}
            </option>
          ))}
        </select>
        <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-[#E8E8E3] bg-white px-3 text-xs font-medium text-[#4b4b55]">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
            className="h-4 w-4 accent-[#101014]"
          />
          {bt("Show archived")}
        </label>
        <Button
          variant="outline"
          size="sm"
          className="h-10 self-start sm:self-auto"
          onClick={list.reload}
          disabled={list.loading || list.refreshing}
          aria-label={bt("Refresh")}
        >
          <RefreshCw className={cn("h-3.5 w-3.5", list.refreshing && "animate-spin")} />
        </Button>
        {hasFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex h-10 cursor-pointer items-center gap-1 self-start rounded-full px-3 text-xs font-semibold text-[#777780] hover:bg-[#F1F1EC] hover:text-[#101014] sm:self-auto"
          >
            <X className="h-3.5 w-3.5" />
            {bt("Clear")}
          </button>
        )}
      </div>

      {list.loading && !list.data ? (
        <LoadingBlock label={bt("Loading expenses…")} />
      ) : list.error && !list.data ? (
        <ErrorBlock message={list.error} onRetry={list.reload} />
      ) : list.data && summary ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard
              label={bt("Recorded expenses")}
              value={bizMoney(summary.totalMinor, language)}
              hint={`${summary.count} ${bt("records")}${summary.archivedCount > 0 ? ` (${summary.archivedCount} ${bt("archived")})` : ""}`}
              tone="warning"
              icon={<Coins className="h-4 w-4" />}
            />
            <StatCard
              label={bt("Average per expense")}
              value={bizMoney(avgMinor, language)}
              hint={bt("Total expenses ÷ active records")}
            />
            <StatCard
              label={bt("Top category")}
              value={topCategory ? expenseCategoryLabel(topCategory.category, bt) : "—"}
              hint={topCategory ? `${bizMoney(topCategory.totalMinor, language)} · ${topCategory.count} ${bt("expenses")}` : undefined}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <SectionCard
              title={bt("Expenses by category")}
              description={bt("Active expenses in the selected date range")}
              className="lg:col-span-1"
            >
              <HorizontalBars
                items={summary.byCategory.map((c) => ({
                  label: expenseCategoryLabel(c.category, bt),
                  valueMinor: c.totalMinor,
                  sublabel: `${c.count} ${bt("expenses")}`,
                }))}
                formatValue={(m) => bizMoney(m, language)}
                color="#101014"
                emptyLabel={bt("No expenses in this range.")}
              />
            </SectionCard>

            <SectionCard
              title={
                <span className="inline-flex items-center gap-2">
                  <Coins className="h-4 w-4" />
                  {bt("Expense list")}
                  <span className="rounded-full bg-[#F1F1EC] px-2 py-0.5 text-[11px] font-semibold text-[#4b4b55]">
                    {expenses.length}
                  </span>
                </span>
              }
              description={
                list.data.range.label ? `${bt("Date range")}: ${list.data.range.label}` : undefined
              }
              action={list.refreshing ? <span className="text-[11px] text-[#777780]">{bt("Updating…")}</span> : undefined}
              className="lg:col-span-2"
              contentClassName="p-0 sm:p-0"
            >
              {list.error && (
                <div className="px-5 pt-4 sm:px-6">
                  <BusinessNotice flash={{ tone: "warning", text: list.error }} onDismiss={list.reload} />
                </div>
              )}
              {expenses.length === 0 ? (
                <div className="p-5 sm:p-6">
                  {hasFilters ? (
                    <MiniEmpty
                      icon={<Search className="h-4 w-4" />}
                      title={bt("No expenses match these filters.")}
                      description={bt("Try a different date range, category, or search term.")}
                      action={
                        <Button variant="outline" size="sm" onClick={clearFilters}>
                          {bt("Clear filters")}
                        </Button>
                      }
                    />
                  ) : (
                    <MiniEmpty
                      icon={<Coins className="h-4 w-4" />}
                      title={bt("No expenses yet")}
                      description={bt("Log expenses manually or use Document Intelligence on receipts.")}
                      action={
                        <Button size="sm" onClick={() => { setEditing(null); setFormOpen(true); }}>
                          <Plus className="h-3.5 w-3.5" />
                          {bt("Add expense")}
                        </Button>
                      }
                    />
                  )}
                </div>
              ) : (
                <ul className="divide-y divide-[#E8E8E3]">
                  {expenses.map((item) => (
                    <li key={item.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:gap-4 sm:px-6">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-[#F1F1EC] text-[#101014] sm:mt-0">
                          <Coins className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-semibold text-[#101014]">{item.title}</span>
                            <span className="rounded-full bg-[#F1F1EC] px-2 py-0.5 text-[10px] font-medium text-[#4b4b55]">
                              {expenseCategoryLabel(item.category, bt)}
                            </span>
                            {item.archivedAt && (
                              <span className="rounded-full border border-[#E8E8E3] bg-white px-2 py-0.5 text-[10px] font-medium text-[#777780]">
                                {bt("Archived")}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-[#777780]">
                            {bizDate(item.expenseDate, language)} · {paymentMethodLabel(item.paymentMethod, bt)}
                            {item.vendorName ? ` · ${item.vendorName}` : ""}
                            {item.documentId ? ` · ${item.documentName || bt("Receipt linked")}` : ""}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center justify-between gap-3 pl-12 sm:justify-end sm:pl-0">
                        <span className="text-sm font-semibold tabular-nums text-[#101014]">
                          {bizMoney(item.amountMinor, language)}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {item.documentId && (
                            <Link
                              to={`/app/documents/${item.documentId}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#E8E8E3] bg-white text-[#101014] transition-colors hover:bg-[#FAFAF7]"
                              title={bt("View receipt document")}
                            >
                              <FileText className="h-3.5 w-3.5" />
                            </Link>
                          )}
                          <button
                            type="button"
                            onClick={() => { setEditing(item); setFormOpen(true); }}
                            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#E8E8E3] bg-white text-[#101014] transition-colors hover:bg-[#FAFAF7]"
                            aria-label={`${bt("Edit")} ${item.title}`}
                            title={bt("Edit")}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          {canArchive && (
                            <button
                              type="button"
                              onClick={() => setArchiveTarget(item)}
                              disabled={busyId === item.id}
                              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#E8E8E3] bg-white text-[#101014] transition-colors hover:bg-[#FAFAF7] disabled:opacity-50"
                              aria-label={`${item.archivedAt ? bt("Restore") : bt("Archive")} ${item.title}`}
                              title={item.archivedAt ? bt("Restore") : bt("Archive")}
                            >
                              {item.archivedAt ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
                            </button>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          </div>
        </>
      ) : null}

      {activeWorkspaceId && (
        <ExpenseFormModal
          workspaceId={activeWorkspaceId}
          open={formOpen}
          editing={editing}
          documents={documents}
          onClose={() => {
            setFormOpen(false);
            setEditing(null);
          }}
          onSaved={handleSaved}
        />
      )}

      {activeWorkspaceId && bridgeTarget && (
        <DocumentBridgeModal
          workspaceId={activeWorkspaceId}
          document={bridgeTarget.document}
          suggestion={bridgeTarget.suggestion}
          onClose={() => setBridgeTarget(null)}
          onDrafted={(proposal) => {
            setBridgeTarget(null);
            proposalsData.reload();
            setFlash({
              tone: "success",
              text: `${bt("Draft action created from document")}: “${proposal.summary}”. ${bt("Approve it above to save the expense.")}`,
            });
          }}
        />
      )}

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title={archiveTarget?.archivedAt ? bt("Restore this expense?") : bt("Archive this expense?")}
        body={
          archiveTarget?.archivedAt
            ? bt("Restoring makes this expense count towards totals and reports again.")
            : bt("Archived expenses are hidden from reports and totals, but keep their original document links. You can restore them anytime.")
        }
        confirmLabel={archiveTarget?.archivedAt ? bt("Restore") : bt("Archive")}
        busy={busyId === archiveTarget?.id}
        onConfirm={handleArchiveToggle}
        onCancel={() => setArchiveTarget(null)}
      />
    </BusinessLayout>
  );
}
