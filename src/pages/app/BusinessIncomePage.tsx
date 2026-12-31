import React, { useEffect, useState } from "react";
import {
  Coins,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  TrendingUp,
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
import { HorizontalBars } from "@/features/business/charts";
import { filterBarClass, inputClass, selectClass, textareaClass } from "@/features/business/form-ui";
import { incomeCategoryLabel, paymentMethodLabel } from "@/features/business/labels";
import { bizDate, bizDateTime, bizMoney, parsePesoInput, toPesoInput, useBizT } from "@/lib/business/i18n";
import {
  BUSINESS_INCOME_CATEGORIES,
  BUSINESS_PAYMENT_METHODS,
  MAX_BUSINESS_AMOUNT_MINOR,
  type BusinessIncomeCategory,
  type BusinessPaymentMethod,
} from "@/lib/business/constants";
import {
  businessErrorMessage,
  createIncome,
  deleteIncome,
  listCustomers,
  listIncome,
  updateIncome,
  type BusinessCustomer,
  type BusinessIncome,
} from "@/lib/business/api";
import { getClientTimeZone } from "@/lib/personal/api";
import { dateStringInTz } from "@/lib/personal/timezone";
import { cn } from "@/lib/utilities/cn";

// ============================================================================
// Income form modal (create / edit)
// ============================================================================

interface IncomeFormValues {
  description: string;
  category: BusinessIncomeCategory;
  amount: string;
  receivedDate: string;
  paymentMethod: BusinessPaymentMethod;
  customerId: string;
  notes: string;
}

function IncomeFormModal({
  workspaceId,
  open,
  editing,
  customers,
  onClose,
  onSaved,
}: {
  workspaceId: string;
  open: boolean;
  editing: BusinessIncome | null;
  customers: BusinessCustomer[];
  onClose: () => void;
  onSaved: (income: BusinessIncome, mode: "created" | "updated") => void;
}) {
  const { bt } = useBizT();
  const timezone = getClientTimeZone();
  const today = dateStringInTz(new Date(), timezone);

  const [values, setValues] = useState<IncomeFormValues>({
    description: "",
    category: "other_business_income",
    amount: "",
    receivedDate: today,
    paymentMethod: "cash",
    customerId: "",
    notes: "",
  });
  const [errors, setErrors] = useState<Partial<Record<keyof IncomeFormValues, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    setSaving(false);
    if (editing) {
      setValues({
        description: editing.description,
        category: editing.category,
        amount: toPesoInput(editing.amountMinor),
        receivedDate: editing.receivedDate,
        paymentMethod: editing.paymentMethod,
        customerId: editing.customerId ?? "",
        notes: editing.notes ?? "",
      });
    } else {
      setValues({
        description: "",
        category: "other_business_income",
        amount: "",
        receivedDate: dateStringInTz(new Date(), timezone),
        paymentMethod: "cash",
        customerId: "",
        notes: "",
      });
    }
  }, [open, editing, timezone]);

  function set<K extends keyof IncomeFormValues>(key: K, value: IncomeFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  }

  // Keep the linked customer selectable even when archived.
  const customerOptions = (() => {
    const active = customers.filter((c) => !c.archivedAt);
    if (values.customerId && !active.some((c) => c.id === values.customerId)) {
      const linked = customers.find((c) => c.id === values.customerId);
      if (linked) return [...active, linked];
    }
    return active;
  })();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    const next: typeof errors = {};
    const description = values.description.trim();
    const amountMinor = parsePesoInput(values.amount);
    if (!description) next.description = bt("Description is required.");
    else if (description.length > 200) next.description = bt("Description must be 200 characters or fewer.");
    if (amountMinor === null || amountMinor < 1) next.amount = bt("Enter an amount greater than zero (for example 1500 or 149.50).");
    else if (amountMinor > MAX_BUSINESS_AMOUNT_MINOR) next.amount = bt("Amount is too large.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(values.receivedDate)) next.receivedDate = bt("Choose the date the income was received.");
    if (values.notes.trim().length > 1000) next.notes = bt("Notes must be 1000 characters or fewer.");
    setErrors(next);
    if (Object.keys(next).length > 0 || amountMinor === null) return;

    const payload = {
      description,
      category: values.category,
      amountMinor,
      receivedDate: values.receivedDate,
      paymentMethod: values.paymentMethod,
      customerId: values.customerId || null,
      notes: values.notes.trim() || null,
    };
    setSaving(true);
    try {
      if (editing) {
        const res = await updateIncome(workspaceId, editing.id, payload);
        onSaved(res.income, "updated");
      } else {
        const res = await createIncome(workspaceId, payload);
        onSaved(res.income, "created");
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
      title={editing ? bt("Edit income") : bt("Add income")}
      description={bt(
        "Record income that is not a sale — for example rent received, commissions, or interest. Sales belong on the Record a sale page so revenue is counted once."
      )}
      size="lg"
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>
            {bt("Cancel")}
          </Button>
          <Button type="submit" form="income-form" size="sm" disabled={saving}>
            {saving ? bt("Saving…") : editing ? bt("Save changes") : bt("Add income")}
          </Button>
        </>
      }
    >
      <form id="income-form" onSubmit={handleSubmit} className="space-y-4" noValidate>
        {formError && (
          <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {formError}
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={bt("Description")} htmlFor="income-description" error={errors.description} className="sm:col-span-2">
            <input
              id="income-description"
              type="text"
              value={values.description}
              onChange={(e) => set("description", e.target.value)}
              placeholder={bt("e.g. Stall rental for December, or Referral commission")}
              className={inputClass}
              maxLength={200}
              autoFocus
              required
            />
          </Field>
          <Field label={bt("Category")} htmlFor="income-category" error={errors.category}>
            <select
              id="income-category"
              value={values.category}
              onChange={(e) => set("category", e.target.value as BusinessIncomeCategory)}
              className={selectClass}
            >
              {BUSINESS_INCOME_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {incomeCategoryLabel(c.id, bt)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={bt("Amount (₱)")} htmlFor="income-amount" error={errors.amount} hint={bt("Use up to two decimal places, e.g. 2500 or 149.50.")}>
            <input
              id="income-amount"
              type="text"
              inputMode="decimal"
              value={values.amount}
              onChange={(e) => set("amount", e.target.value)}
              placeholder="0.00"
              className={cn(inputClass, "tabular-nums", errors.amount && "border-rose-300")}
              required
            />
          </Field>
          <Field label={bt("Received date")} htmlFor="income-date" error={errors.receivedDate}>
            <input
              id="income-date"
              type="date"
              value={values.receivedDate}
              max="2100-12-31"
              onChange={(e) => set("receivedDate", e.target.value)}
              className={inputClass}
              required
            />
          </Field>
          <Field label={bt("Payment method")} htmlFor="income-method">
            <select
              id="income-method"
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
          <Field
            label={bt("Related customer (optional)")}
            htmlFor="income-customer"
            hint={bt("Link this income to a customer record if it came from them.")}
            className="sm:col-span-2"
          >
            <select
              id="income-customer"
              value={values.customerId}
              onChange={(e) => set("customerId", e.target.value)}
              className={selectClass}
            >
              <option value="">{bt("No linked customer")}</option>
              {customerOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.archivedAt ? ` (${bt("Archived")})` : ""}
                </option>
              ))}
            </select>
          </Field>
          <Field label={bt("Notes (optional)")} htmlFor="income-notes" error={errors.notes} className="sm:col-span-2">
            <textarea
              id="income-notes"
              value={values.notes}
              onChange={(e) => set("notes", e.target.value)}
              placeholder={bt("Reference number, terms, or other details")}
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
// Income detail modal (view + actions)
// ============================================================================

function IncomeDetailModal({
  income,
  canDelete,
  onClose,
  onEdit,
  onDelete,
}: {
  income: BusinessIncome;
  canDelete: boolean;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { language, bt } = useBizT();
  return (
    <Modal
      open
      onClose={onClose}
      title={income.description}
      description={`${incomeCategoryLabel(income.category, bt)} · ${bizDate(income.receivedDate, language)}`}
      size="md"
      footer={
        <>
          {canDelete && (
            <Button variant="outline" size="sm" onClick={onDelete} className="text-rose-700">
              <Trash2 className="h-3.5 w-3.5" />
              {bt("Delete")}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={onEdit}>
            <Pencil className="h-3.5 w-3.5" />
            {bt("Edit")}
          </Button>
          <Button size="sm" onClick={onClose}>
            {bt("Close")}
          </Button>
        </>
      }
    >
      <dl className="space-y-3 text-sm">
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#101014] px-4 py-3.5 text-[#FAFAF7]">
          <dt className="text-xs font-semibold uppercase tracking-wide text-white/60">{bt("Amount received")}</dt>
          <dd className="text-xl font-semibold tabular-nums text-[#B6F184]">{bizMoney(income.amountMinor, language)}</dd>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <DetailRow label={bt("Category")} value={incomeCategoryLabel(income.category, bt)} />
          <DetailRow label={bt("Received date")} value={bizDate(income.receivedDate, language)} />
          <DetailRow label={bt("Payment method")} value={paymentMethodLabel(income.paymentMethod, bt)} />
          <DetailRow label={bt("Related customer")} value={income.customerName || bt("No linked customer")} />
        </div>
        {income.notes && (
          <div className="rounded-2xl border border-[#E8E8E3] bg-[#FAFAF7] px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#777780]">{bt("Notes")}</p>
            <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-[#101014]">{income.notes}</p>
          </div>
        )}
        <p className="text-[11px] text-[#777780]">
          {bt("Recorded")} {bizDateTime(income.createdAt, language)}
          {income.updatedAt !== income.createdAt ? ` · ${bt("Updated")} ${bizDateTime(income.updatedAt, language)}` : ""}
        </p>
      </dl>
    </Modal>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-[#E8E8E3] bg-white px-3.5 py-2.5">
      <p className="text-[11px] font-medium text-[#777780]">{label}</p>
      <p className="mt-0.5 truncate text-sm text-[#101014]">{value}</p>
    </div>
  );
}

// ============================================================================
// Page
// ============================================================================

export default function BusinessIncomePage() {
  const { language, bt } = useBizT();
  const { activeWorkspace, activeWorkspaceId } = useBusiness();
  const canDelete = activeWorkspace?.role === "owner" || activeWorkspace?.role === "admin";
  const range = useBizRange("this_month");

  const [searchInput, setSearchInput] = useState("");
  const search = useDebouncedValue(searchInput, 280);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [methodFilter, setMethodFilter] = useState("");
  const [customerFilter, setCustomerFilter] = useState("");

  const [flash, setFlash] = useState<BusinessFlash | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<BusinessIncome | null>(null);
  const [viewing, setViewing] = useState<BusinessIncome | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BusinessIncome | null>(null);
  const [deleting, setDeleting] = useState(false);

  const list = useBusinessData(
    (ws) =>
      listIncome(ws, {
        preset: range.applied.preset,
        from: range.applied.preset === "custom" ? range.applied.from : undefined,
        to: range.applied.preset === "custom" ? range.applied.to : undefined,
        category: categoryFilter as BusinessIncomeCategory | "",
        paymentMethod: methodFilter as BusinessPaymentMethod | "",
        customerId: customerFilter || undefined,
        q: search || undefined,
      }),
    [range.rangeKey, categoryFilter, methodFilter, customerFilter, search]
  );

  const customersQuery = useBusinessData((ws) => listCustomers(ws, { includeArchived: true, sort: "name" }), []);
  const customers = customersQuery.data?.customers ?? [];
  const income = list.data?.income ?? [];
  const summary = list.data?.summary;
  const hasFilters = Boolean(
    search || categoryFilter || methodFilter || customerFilter || range.applied.preset !== "this_month"
  );

  function clearFilters() {
    setSearchInput("");
    setCategoryFilter("");
    setMethodFilter("");
    setCustomerFilter("");
    range.reset();
  }

  function handleSaved(item: BusinessIncome, mode: "created" | "updated") {
    setFormOpen(false);
    setEditing(null);
    if (viewing) setViewing(item);
    setFlash({
      tone: "success",
      text: mode === "created" ? bt("Income recorded.") : bt("Income updated."),
    });
    list.reload();
  }

  async function handleDelete() {
    if (!deleteTarget || !activeWorkspaceId || deleting) return;
    setDeleting(true);
    try {
      await deleteIncome(activeWorkspaceId, deleteTarget.id);
      setDeleteTarget(null);
      setViewing(null);
      setFlash({ tone: "success", text: bt("Income record deleted. The deletion was written to the audit trail.") });
      list.reload();
    } catch (err) {
      setDeleteTarget(null);
      setFlash({ tone: "danger", text: businessErrorMessage(err) });
    } finally {
      setDeleting(false);
    }
  }

  const avgMinor = summary && summary.count > 0 ? Math.round(summary.totalMinor / summary.count) : 0;
  const topCategory = summary?.byCategory[0];

  return (
    <BusinessLayout
      page="income"
      title={bt("Income")}
      subtitle={bt(
        "Additional business income that is not a sale — rentals, commissions, interest, and similar. Sales are tracked separately so revenue is never counted twice."
      )}
      actions={
        <Button
          size="sm"
          className="h-10"
          onClick={() => { setEditing(null); setFormOpen(true); }}
          disabled={!activeWorkspaceId}
        >
          <Plus className="h-4 w-4" />
          {bt("Add income")}
        </Button>
      }
    >
      <BusinessNotice flash={flash} onDismiss={() => setFlash(null)} />

      <div className="flex flex-col gap-2 rounded-2xl border border-[#E8E8E3] bg-[#FAFAF7] px-4 py-3 text-xs leading-relaxed text-[#4b4b55]">
        <span className="inline-flex items-start gap-2">
          <TrendingUp className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {bt(
            "Sales recorded on the Sales page are reported under Sales/Transactions and are never copied here. This page only lists manually recorded additional income, so the two never overlap."
          )}
        </span>
      </div>

      {/* Filters */}
      <div className={filterBarClass}>
        <div className="relative min-w-0 flex-1 sm:min-w-[200px]">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#9a9aa2]" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={bt("Search income by description, customer, or notes")}
            aria-label={bt("Search income")}
            className={cn(inputClass, "pl-9")}
          />
        </div>
        <DateRangeControl range={range} />
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label={bt("Category")}
          className={cn(selectClass, "sm:w-48")}
        >
          <option value="">{bt("All categories")}</option>
          {BUSINESS_INCOME_CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {incomeCategoryLabel(c.id, bt)}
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
        <select
          value={customerFilter}
          onChange={(e) => setCustomerFilter(e.target.value)}
          aria-label={bt("Customer")}
          className={cn(selectClass, "sm:w-44")}
        >
          <option value="">{bt("All customers")}</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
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
        <LoadingBlock label={bt("Loading income…")} />
      ) : list.error && !list.data ? (
        <ErrorBlock message={list.error} onRetry={list.reload} />
      ) : list.data && summary ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard
              label={bt("Additional income")}
              value={bizMoney(summary.totalMinor, language)}
              hint={`${summary.count} ${bt("records")}`}
              tone="accent"
              icon={<Coins className="h-4 w-4" />}
            />
            <StatCard
              label={bt("Average per record")}
              value={bizMoney(avgMinor, language)}
              hint={bt("Total additional income ÷ records")}
            />
            <StatCard
              label={bt("Top category")}
              value={topCategory ? incomeCategoryLabel(topCategory.category, bt) : "—"}
              hint={topCategory ? `${bizMoney(topCategory.totalMinor, language)} · ${topCategory.count} ${bt("records")}` : undefined}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <SectionCard
              title={bt("Income by category")}
              description={bt("Manual income in the selected date range")}
              className="lg:col-span-1"
            >
              <HorizontalBars
                items={summary.byCategory.map((c) => ({
                  label: incomeCategoryLabel(c.category, bt),
                  valueMinor: c.totalMinor,
                  sublabel: `${c.count} ${bt("records")}`,
                }))}
                formatValue={(m) => bizMoney(m, language)}
                color="#101014"
                emptyLabel={bt("No additional income in this range.")}
              />
            </SectionCard>

            <SectionCard
              title={
                <span className="inline-flex items-center gap-2">
                  <Coins className="h-4 w-4" />
                  {bt("Income records")}
                  <span className="rounded-full bg-[#F1F1EC] px-2 py-0.5 text-[11px] font-semibold text-[#4b4b55]">
                    {income.length}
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
              {income.length === 0 ? (
                <div className="p-5 sm:p-6">
                  {hasFilters ? (
                    <MiniEmpty
                      icon={<Search className="h-4 w-4" />}
                      title={bt("No income matches these filters.")}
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
                      title={bt("No additional income yet")}
                      description={bt("Log non-sales income such as commissions, rent received, or interest.")}
                      action={
                        <Button size="sm" onClick={() => { setEditing(null); setFormOpen(true); }}>
                          <Plus className="h-3.5 w-3.5" />
                          {bt("Add income")}
                        </Button>
                      }
                    />
                  )}
                </div>
              ) : (
                <ul className="divide-y divide-[#E8E8E3]">
                  {income.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => setViewing(item)}
                        className="flex w-full cursor-pointer items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#FAFAF7] sm:items-center sm:px-6"
                      >
                        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-[#F1F1EC] text-[#101014] sm:mt-0">
                          <Coins className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-[#101014]">{item.description}</span>
                          <span className="mt-0.5 block truncate text-xs text-[#777780]">
                            {bizDate(item.receivedDate, language)} · {incomeCategoryLabel(item.category, bt)} ·{" "}
                            {paymentMethodLabel(item.paymentMethod, bt)}
                            {item.customerName ? ` · ${item.customerName}` : ""}
                          </span>
                        </span>
                        <span className="shrink-0 text-sm font-semibold tabular-nums text-[#101014]">
                          + {bizMoney(item.amountMinor, language)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          </div>
        </>
      ) : null}

      {activeWorkspaceId && (
        <IncomeFormModal
          workspaceId={activeWorkspaceId}
          open={formOpen}
          editing={editing}
          customers={customers}
          onClose={() => {
            setFormOpen(false);
            setEditing(null);
          }}
          onSaved={handleSaved}
        />
      )}

      {viewing && (
        <IncomeDetailModal
          income={viewing}
          canDelete={canDelete}
          onClose={() => setViewing(null)}
          onEdit={() => {
            setEditing(viewing);
            setFormOpen(true);
          }}
          onDelete={() => setDeleteTarget(viewing)}
        />
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={bt("Delete this income record?")}
        body={bt(
          "Only use this to correct a mistaken manual income entry. The deletion is kept in the audit trail, but the record will no longer appear in reports. This cannot be undone."
        )}
        confirmLabel={bt("Delete income")}
        busy={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </BusinessLayout>
  );
}
