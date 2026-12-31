import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Archive,
  ArchiveRestore,
  ChevronRight,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  UserPlus,
  Users,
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
import { customerTypeLabel, paymentMethodLabel, paymentStatusLabel } from "@/features/business/labels";
import { filterBarClass, inputClass, selectClass, statusPillClass, textareaClass } from "@/features/business/form-ui";
import { bizDate, bizMoney, useBizT } from "@/lib/business/i18n";
import {
  businessErrorMessage,
  createCustomer,
  getCustomer,
  listCustomers,
  updateCustomer,
  type BusinessCustomer,
  type BusinessCustomerStats,
  type BusinessIncome,
} from "@/lib/business/api";
import { BUSINESS_CUSTOMER_TYPES } from "@/lib/business/constants";
import { cn } from "@/lib/utilities/cn";

// ============================================================================
// Customer form modal (create / edit)
// ============================================================================

interface CustomerFormValues {
  name: string;
  customerType: "individual" | "business" | "other";
  phone: string;
  email: string;
  address: string;
  notes: string;
}

const EMPTY_FORM: CustomerFormValues = {
  name: "",
  customerType: "individual",
  phone: "",
  email: "",
  address: "",
  notes: "",
};

function CustomerFormModal({
  open,
  workspaceId,
  editing,
  onClose,
  onSaved,
}: {
  open: boolean;
  workspaceId: string;
  editing: BusinessCustomer | null;
  onClose: () => void;
  onSaved: (customer: BusinessCustomer, mode: "created" | "updated") => void;
}) {
  const { bt } = useBizT();
  const [values, setValues] = useState<CustomerFormValues>(EMPTY_FORM);
  const [errors, setErrors] = useState<Partial<Record<keyof CustomerFormValues, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    setSaving(false);
    if (editing) {
      setValues({
        name: editing.name,
        customerType: editing.customerType,
        phone: editing.phone ?? "",
        email: editing.email ?? "",
        address: editing.address ?? "",
        notes: editing.notes ?? "",
      });
    } else {
      setValues(EMPTY_FORM);
    }
  }, [open, editing]);

  function set<K extends keyof CustomerFormValues>(key: K, value: CustomerFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  }

  function validate(): boolean {
    const next: Partial<Record<keyof CustomerFormValues, string>> = {};
    const name = values.name.trim();
    if (!name) next.name = bt("Name is required.");
    else if (name.length > 120) next.name = bt("Name must be 120 characters or fewer.");
    const email = values.email.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      next.email = bt("Enter a valid email address or leave it blank.");
    }
    const phone = values.phone.trim();
    if (phone && !/^[0-9+()\-.\s]{5,30}$/.test(phone)) {
      next.phone = bt("Enter a valid phone number or leave it blank.");
    }
    if (values.address.trim().length > 300) next.address = bt("Address must be 300 characters or fewer.");
    if (values.notes.trim().length > 1000) next.notes = bt("Notes must be 1000 characters or fewer.");
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    if (!validate()) return;
    setSaving(true);
    try {
      const payload = {
        name: values.name.trim(),
        customerType: values.customerType,
        phone: values.phone.trim() || null,
        email: values.email.trim() || null,
        address: values.address.trim() || null,
        notes: values.notes.trim() || null,
      };
      if (editing) {
        const res = await updateCustomer(workspaceId, editing.id, payload);
        onSaved({ ...editing, ...res.customer }, "updated");
      } else {
        const res = await createCustomer(workspaceId, payload);
        onSaved(res.customer, "created");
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
      title={editing ? bt("Edit customer") : bt("Add customer")}
      description={
        editing
          ? bt("Update this customer's contact details. Changes are logged to the business audit trail.")
          : bt("Only the name is required. Keep customer data minimal — add contact details only when useful.")
      }
      size="lg"
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>
            {bt("Cancel")}
          </Button>
          <Button type="submit" form="customer-form" size="sm" disabled={saving}>
            {saving ? bt("Saving…") : editing ? bt("Save changes") : bt("Add customer")}
          </Button>
        </>
      }
    >
      <form id="customer-form" onSubmit={handleSubmit} className="space-y-4" noValidate>
        {formError && (
          <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {formError}
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={bt("Name")} htmlFor="customer-name" error={errors.name} className="sm:col-span-2">
            <input
              id="customer-name"
              type="text"
              value={values.name}
              onChange={(e) => set("name", e.target.value)}
              placeholder={bt("e.g. Ana Reyes or Sofia's Cafe")}
              className={inputClass}
              autoFocus
              maxLength={120}
              required
            />
          </Field>
          <Field label={bt("Customer type")} htmlFor="customer-type">
            <select
              id="customer-type"
              value={values.customerType}
              onChange={(e) => set("customerType", e.target.value as CustomerFormValues["customerType"])}
              className={selectClass}
            >
              {BUSINESS_CUSTOMER_TYPES.map((t) => (
                <option key={t} value={t}>
                  {customerTypeLabel(t, bt)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={bt("Phone (optional)")} htmlFor="customer-phone" error={errors.phone}>
            <input
              id="customer-phone"
              type="tel"
              value={values.phone}
              onChange={(e) => set("phone", e.target.value)}
              placeholder="0917 123 4567"
              className={inputClass}
              maxLength={30}
            />
          </Field>
          <Field label={bt("Email (optional)")} htmlFor="customer-email" error={errors.email}>
            <input
              id="customer-email"
              type="email"
              value={values.email}
              onChange={(e) => set("email", e.target.value)}
              placeholder="name@example.com"
              className={inputClass}
              maxLength={160}
            />
          </Field>
          <Field label={bt("Address (optional)")} htmlFor="customer-address" error={errors.address}>
            <input
              id="customer-address"
              type="text"
              value={values.address}
              onChange={(e) => set("address", e.target.value)}
              placeholder={bt("Barangay, city")}
              className={inputClass}
              maxLength={300}
            />
          </Field>
          <Field
            label={bt("Notes (optional)")}
            htmlFor="customer-notes"
            error={errors.notes}
            className="sm:col-span-2"
            hint={bt("Private to this business workspace. Do not store sensitive personal information.")}
          >
            <textarea
              id="customer-notes"
              value={values.notes}
              onChange={(e) => set("notes", e.target.value)}
              placeholder={bt("Preferences, reminders for follow-up, etc.")}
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
// Customer profile modal
// ============================================================================

function CustomerProfileModal({
  workspaceId,
  customerId,
  canManage,
  onClose,
  onEdit,
  onChanged,
}: {
  workspaceId: string;
  customerId: string;
  canManage: boolean;
  onClose: () => void;
  onEdit: (customer: BusinessCustomer) => void;
  onChanged: (flash: BusinessFlash) => void;
}) {
  const { language, bt } = useBizT();
  const detail = useBusinessData<{
    customer: BusinessCustomer;
    stats: BusinessCustomerStats;
    transactions: Array<{
      id: string;
      transactionReference: string;
      transactionDate: string;
      totalMinor: number;
      amountPaidMinor: number;
      balanceMinor: number;
      paymentStatus: string;
      paymentMethod: string;
      refundedTotalMinor: number;
    }>;
    income: BusinessIncome[];
  }>((ws, signal) => {
    void signal;
    return getCustomer(ws, customerId);
  }, [customerId]);

  const [confirmArchive, setConfirmArchive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  async function toggleArchive() {
    if (!detail.data) return;
    setBusy(true);
    setActionError(null);
    try {
      const archived = Boolean(detail.data.customer.archivedAt);
      await updateCustomer(workspaceId, customerId, { archived: !archived });
      setConfirmArchive(false);
      detail.reload();
      onChanged({ tone: "success", text: archived ? bt("Customer restored.") : bt("Customer archived.") });
    } catch (err) {
      setActionError(businessErrorMessage(err));
      setConfirmArchive(false);
    } finally {
      setBusy(false);
    }
  }

  const customer = detail.data?.customer;
  const stats = detail.data?.stats;
  const archived = Boolean(customer?.archivedAt);

  return (
    <>
      <Modal
        open
        onClose={onClose}
        size="xl"
        title={customer?.name ?? bt("Customer profile")}
        description={
          customer
            ? `${customerTypeLabel(customer.customerType, bt)} · ${bt("Added")} ${bizDate(customer.createdAt.slice(0, 10), language)}${archived ? ` · ${bt("Archived")}` : ""}`
            : bt("Loading customer…")
        }
        footer={
          customer ? (
            <>
              {canManage && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setConfirmArchive(true)}
                  disabled={busy}
                >
                  {archived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
                  {archived ? bt("Restore customer") : bt("Archive customer")}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => onEdit(customer)}>
                <Pencil className="h-3.5 w-3.5" />
                {bt("Edit")}
              </Button>
              <Button size="sm" onClick={onClose}>
                {bt("Close")}
              </Button>
            </>
          ) : (
            <Button variant="outline" size="sm" onClick={onClose}>
              {bt("Close")}
            </Button>
          )
        }
      >
        {detail.loading && !detail.data ? (
          <LoadingBlock label={bt("Loading customer profile…")} />
        ) : detail.error && !detail.data ? (
          <ErrorBlock message={detail.error} onRetry={detail.reload} />
        ) : detail.data && customer && stats ? (
          <div className="space-y-5">
            {actionError && (
              <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {actionError}
              </div>
            )}
            {archived && (
              <div className="rounded-2xl border border-[#E8E8E3] bg-[#F7F7F3] px-4 py-3 text-xs text-[#4b4b55]">
                {bt("This customer is archived. Archived customers stay in past transactions but cannot be selected for new sales.")}
              </div>
            )}

            {/* Contact details */}
            <div className="grid gap-2 sm:grid-cols-2">
              <ContactRow icon={<Phone className="h-3.5 w-3.5" />} label={bt("Phone")} value={customer.phone} />
              <ContactRow icon={<Mail className="h-3.5 w-3.5" />} label={bt("Email")} value={customer.email} />
              <ContactRow
                icon={<MapPin className="h-3.5 w-3.5" />}
                label={bt("Address")}
                value={customer.address}
                className="sm:col-span-2"
              />
            </div>
            {customer.notes && (
              <div className="rounded-2xl border border-[#E8E8E3] bg-[#FAFAF7] px-4 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#777780]">{bt("Notes")}</p>
                <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-[#101014]">{customer.notes}</p>
              </div>
            )}

            {/* Stats */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard
                label={bt("Total purchases")}
                value={bizMoney(stats.totalPurchasesMinor, language)}
                tone="accent"
                hint={`${stats.transactionCount} ${bt("transactions")}`}
              />
              <StatCard label={bt("Amount paid")} value={bizMoney(stats.amountPaidMinor, language)} />
              <StatCard
                label={bt("Outstanding balance")}
                value={bizMoney(stats.balanceMinor, language)}
                tone={stats.balanceMinor > 0 ? "warning" : "default"}
              />
              <StatCard
                label={bt("Last purchase")}
                value={
                  <span className="text-base">
                    {stats.lastTransactionDate ? bizDate(stats.lastTransactionDate, language) : "—"}
                  </span>
                }
                hint={
                  stats.refundsMinor > 0
                    ? `${bt("Refunds")}: ${bizMoney(stats.refundsMinor, language)}`
                    : undefined
                }
              />
            </div>

            {/* Transaction history */}
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-[#101014]">
                <Receipt className="h-4 w-4" />
                {bt("Transaction history")}
                <span className="rounded-full bg-[#F1F1EC] px-2 py-0.5 text-[11px] font-medium text-[#4b4b55]">
                  {detail.data.transactions.length}
                </span>
              </h3>
              {detail.data.transactions.length === 0 ? (
                <p className="mt-2 rounded-2xl border border-dashed border-[#E8E8E3] bg-[#FAFAF7] px-4 py-5 text-center text-xs text-[#777780]">
                  {bt("No transactions recorded for this customer yet.")}
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-[#E8E8E3] overflow-hidden rounded-2xl border border-[#E8E8E3]">
                  {detail.data.transactions.map((t) => (
                    <li key={t.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[#101014]">{t.transactionReference}</p>
                        <p className="mt-0.5 text-[11px] text-[#777780]">
                          {bizDate(t.transactionDate, language)} · {paymentMethodLabel(t.paymentMethod, bt)}
                          {t.refundedTotalMinor > 0
                            ? ` · ${bt("Refunded")} ${bizMoney(t.refundedTotalMinor, language)}`
                            : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span className="text-xs font-semibold tabular-nums text-[#101014]">
                          {bizMoney(t.totalMinor, language)}
                        </span>
                        <span
                          className={cn(
                            "inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                            statusPillClass(t.paymentStatus)
                          )}
                        >
                          {paymentStatusLabel(t.paymentStatus, bt)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Linked additional income */}
            {detail.data.income.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-[#101014]">{bt("Linked additional income")}</h3>
                <ul className="mt-2 divide-y divide-[#E8E8E3] overflow-hidden rounded-2xl border border-[#E8E8E3]">
                  {detail.data.income.map((i) => (
                    <li key={i.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[#101014]">{i.description}</p>
                        <p className="mt-0.5 text-[11px] text-[#777780]">
                          {bizDate(i.receivedDate, language)} · {paymentMethodLabel(i.paymentMethod, bt)}
                        </p>
                      </div>
                      <span className="shrink-0 text-xs font-semibold tabular-nums text-[#101014]">
                        {bizMoney(i.amountMinor, language)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={confirmArchive}
        title={archived ? bt("Restore this customer?") : bt("Archive this customer?")}
        body={
          archived
            ? bt("Restoring makes this customer selectable for new sales again. Past transactions are unchanged.")
            : bt("Archiving hides this customer from new sales while keeping their transaction history and reports intact. You can restore them later.")
        }
        confirmLabel={archived ? bt("Restore customer") : bt("Archive customer")}
        busy={busy}
        onConfirm={toggleArchive}
        onCancel={() => setConfirmArchive(false)}
      />
    </>
  );
}

function ContactRow({
  icon,
  label,
  value,
  className,
}: {
  icon: React.ReactNode;
  label: string;
  value: string | null;
  className?: string;
}) {
  return (
    <div className={cn("flex items-start gap-2.5 rounded-2xl border border-[#E8E8E3] bg-white px-3.5 py-2.5", className)}>
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#F1F1EC] text-[#101014]">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-[11px] font-medium text-[#777780]">{label}</p>
        <p className="truncate text-sm text-[#101014]">{value || "—"}</p>
      </div>
    </div>
  );
}

// ============================================================================
// Page
// ============================================================================

export default function BusinessCustomersPage() {
  const { language, bt } = useBizT();
  const { activeWorkspace, activeWorkspaceId } = useBusiness();
  const canManage = activeWorkspace?.role === "owner" || activeWorkspace?.role === "admin";

  const [searchParams, setSearchParams] = useSearchParams();
  const openCustomerId = searchParams.get("customer");

  const [searchInput, setSearchInput] = useState("");
  const search = useDebouncedValue(searchInput, 280);
  const [typeFilter, setTypeFilter] = useState("");
  const [sort, setSort] = useState<"recent" | "name" | "newest">("recent");
  const [showArchived, setShowArchived] = useState(false);

  const [flash, setFlash] = useState<BusinessFlash | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<BusinessCustomer | null>(null);

  const list = useBusinessData<{ customers: BusinessCustomer[]; count: number }>(
    (ws) =>
      listCustomers(ws, {
        q: search,
        type: typeFilter as "" | "individual" | "business" | "other",
        sort,
        includeArchived: showArchived,
      }),
    [search, typeFilter, sort, showArchived]
  );

  const customers = useMemo(() => list.data?.customers ?? [], [list.data?.customers]);
  const archivedCount = useMemo(() => customers.filter((c) => c.archivedAt).length, [customers]);
  const hasFilters = Boolean(search || typeFilter || sort !== "recent" || showArchived);

  function openProfile(id: string) {
    const next = new URLSearchParams(searchParams);
    next.set("customer", id);
    setSearchParams(next, { replace: true });
  }
  function closeProfile() {
    const next = new URLSearchParams(searchParams);
    next.delete("customer");
    setSearchParams(next, { replace: true });
  }
  function clearFilters() {
    setSearchInput("");
    setTypeFilter("");
    setSort("recent");
    setShowArchived(false);
  }

  function handleSaved(customer: BusinessCustomer, mode: "created" | "updated") {
    setFormOpen(false);
    setEditing(null);
    setFlash({ tone: "success", text: mode === "created" ? bt("Customer saved.") : bt("Customer updated.") });
    list.reload();
    if (mode === "created") openProfile(customer.id);
  }

  return (
    <BusinessLayout
      page="customers"
      title={bt("Customers")}
      subtitle={bt(
        "A simple customer list with purchase history. Customer records are private to this business workspace."
      )}
      actions={
        <Button size="sm" className="h-10" onClick={() => { setEditing(null); setFormOpen(true); }} disabled={!activeWorkspaceId}>
          <Plus className="h-4 w-4" />
          {bt("Add customer")}
        </Button>
      }
    >
      <BusinessNotice flash={flash} onDismiss={() => setFlash(null)} />

      {/* Filters */}
      <div className={filterBarClass}>
        <div className="relative min-w-0 flex-1 sm:min-w-[220px]">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#9a9aa2]" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={bt("Search customers by name, phone, or email")}
            aria-label={bt("Search customers by name, phone, or email")}
            className={cn(inputClass, "pl-9")}
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          aria-label={bt("Type")}
          className={cn(selectClass, "sm:w-40")}
        >
          <option value="">{bt("All types")}</option>
          {BUSINESS_CUSTOMER_TYPES.map((t) => (
            <option key={t} value={t}>
              {customerTypeLabel(t, bt)}
            </option>
          ))}
        </select>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as typeof sort)}
          aria-label={bt("Sort")}
          className={cn(selectClass, "sm:w-48")}
        >
          <option value="recent">{bt("Most recent activity")}</option>
          <option value="name">{bt("Name (A–Z)")}</option>
          <option value="newest">{bt("Newest added")}</option>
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
        {hasFilters && (
          <button type="button" onClick={clearFilters} className="inline-flex h-10 items-center gap-1 rounded-full px-3 text-xs font-semibold text-[#777780] hover:bg-[#F1F1EC] hover:text-[#101014]">
            <X className="h-3.5 w-3.5" />
            {bt("Clear")}
          </button>
        )}
        <Button variant="outline" size="sm" className="h-10" onClick={list.reload} disabled={list.loading || list.refreshing} aria-label={bt("Refresh")}>
          <RefreshCw className={cn("h-3.5 w-3.5", list.refreshing && "animate-spin")} />
        </Button>
      </div>

      {list.loading && !list.data ? (
        <LoadingBlock label={bt("Loading customers…")} />
      ) : list.error && !list.data ? (
        <ErrorBlock message={list.error} onRetry={list.reload} />
      ) : list.data ? (
        <SectionCard
          title={
            <span className="inline-flex items-center gap-2">
              <Users className="h-4 w-4" />
              {bt("Customer list")}
              <span className="rounded-full bg-[#F1F1EC] px-2 py-0.5 text-[11px] font-semibold text-[#4b4b55]">
                {customers.length}
              </span>
              {showArchived && archivedCount > 0 && (
                <span className="text-[11px] font-medium text-[#777780]">
                  ({archivedCount} {bt("archived")})
                </span>
              )}
            </span>
          }
          description={bt("Sorted by most recent purchase by default. Open a customer to see their full purchase history.")}
          action={
            list.refreshing ? (
              <span className="text-[11px] font-medium text-[#777780]">{bt("Updating…")}</span>
            ) : undefined
          }
          contentClassName="p-0 sm:p-0"
        >
          {list.error && (
            <div className="px-5 pt-4 sm:px-6">
              <BusinessNotice flash={{ tone: "warning", text: list.error }} onDismiss={list.reload} />
            </div>
          )}
          {customers.length === 0 ? (
            <div className="p-5 sm:p-6">
              {hasFilters ? (
                <MiniEmpty
                  icon={<Search className="h-4 w-4" />}
                  title={bt("No customers found.")}
                  description={bt("Try a different search, type, or sort — or clear the filters.")}
                  action={
                    <Button variant="outline" size="sm" onClick={clearFilters}>
                      {bt("Clear filters")}
                    </Button>
                  }
                />
              ) : (
                <MiniEmpty
                  icon={<UserPlus className="h-4 w-4" />}
                  title={bt("No customers yet")}
                  description={bt("Add your first customer to start tracking repeat purchases.")}
                  action={
                    <Button size="sm" onClick={() => { setEditing(null); setFormOpen(true); }}>
                      <Plus className="h-3.5 w-3.5" />
                      {bt("Add customer")}
                    </Button>
                  }
                />
              )}
            </div>
          ) : (
            <ul className="divide-y divide-[#E8E8E3]">
              {customers.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => openProfile(c.id)}
                    className="flex w-full cursor-pointer items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#FAFAF7] sm:px-6"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#101014] text-xs font-semibold text-[#B6F184]">
                      {c.name.trim().charAt(0).toUpperCase() || "?"}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-[#101014]">{c.name}</span>
                        <span className="rounded-full bg-[#F1F1EC] px-2 py-0.5 text-[10px] font-medium text-[#4b4b55]">
                          {customerTypeLabel(c.customerType, bt)}
                        </span>
                        {c.archivedAt && (
                          <span className="rounded-full border border-[#E8E8E3] bg-white px-2 py-0.5 text-[10px] font-medium text-[#777780]">
                            {bt("Archived")}
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-[#777780]">
                        {[c.phone, c.email].filter(Boolean).join(" · ") || bt("No contact details")}
                        {" · "}
                        {c.lastTransactionDate
                          ? `${bt("Last purchase")}: ${bizDate(c.lastTransactionDate, language)}`
                          : bt("No purchases yet")}
                      </span>
                    </span>
                    <span className="hidden shrink-0 flex-col items-end sm:flex">
                      <span className="text-sm font-semibold tabular-nums text-[#101014]">
                        {bizMoney(c.totalPurchasesMinor ?? 0, language)}
                      </span>
                      <span className="text-[11px] text-[#777780]">
                        {c.transactionCount ?? 0} {bt("transactions")}
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[#9a9aa2]" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      ) : null}

      {activeWorkspaceId && (
        <CustomerFormModal
          open={formOpen}
          workspaceId={activeWorkspaceId}
          editing={editing}
          onClose={() => {
            setFormOpen(false);
            setEditing(null);
          }}
          onSaved={handleSaved}
        />
      )}

      {activeWorkspaceId && openCustomerId && (
        <CustomerProfileModal
          key={openCustomerId}
          workspaceId={activeWorkspaceId}
          customerId={openCustomerId}
          canManage={canManage}
          onClose={closeProfile}
          onEdit={(customer) => {
            setEditing(customer);
            setFormOpen(true);
          }}
          onChanged={(nextFlash) => {
            setFlash(nextFlash);
            list.reload();
          }}
        />
      )}
    </BusinessLayout>
  );
}
