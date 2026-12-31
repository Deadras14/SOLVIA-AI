import React, { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Pencil,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ErrorBlock,
  Field,
  LoadingBlock,
  MiniEmpty,
  Modal,
  SectionCard,
} from "@/features/personal/ui";
import { BusinessLayout } from "@/features/business/BusinessLayout";
import { useBusiness } from "@/features/business/context";
import { useBusinessData } from "@/features/business/use-business";
import { useDebouncedValue } from "@/features/business/use-debounced";
import { BusinessNotice, type BusinessFlash } from "@/features/business/BusinessNotice";
import { SaleForm, type SaleCatalog } from "@/features/business/SaleForm";
import { filterBarClass, inputClass, selectClass, statusPillClass, textareaClass } from "@/features/business/form-ui";
import { paymentMethodLabel, paymentStatusLabel } from "@/features/business/labels";
import { exportTransactionsCsv, printTransactionSummary } from "@/features/business/transaction-export";
import { bizDate, bizDateTime, bizMoney, parsePesoInput, toPesoInput, useBizT } from "@/lib/business/i18n";
import { BUSINESS_PAYMENT_METHODS, BUSINESS_PAYMENT_STATUSES } from "@/lib/business/constants";
import {
  businessErrorMessage,
  createRefund,
  getCatalog,
  getTransaction,
  listCustomers,
  listTransactions,
  type BusinessCustomer,
  type BusinessTransaction,
} from "@/lib/business/api";
import { getClientTimeZone } from "@/lib/personal/api";
import { dateStringInTz } from "@/lib/personal/timezone";
import { cn } from "@/lib/utilities/cn";

type PresetChoice = "today" | "this_week" | "this_month" | "last_month" | "this_year" | "all" | "custom";

const RANGE_OPTIONS: Array<{ value: PresetChoice; label: string }> = [
  { value: "today", label: "Today" },
  { value: "this_week", label: "This week" },
  { value: "this_month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "this_year", label: "This year" },
  { value: "all", label: "All dates" },
  { value: "custom", label: "Custom range" },
];

interface AppliedRange {
  preset: PresetChoice;
  from?: string;
  to?: string;
}

const PAGE_SIZE = 15;

// ============================================================================
// Edit modal (wraps the shared SaleForm in edit mode)
// ============================================================================

function EditTransactionModal({
  workspaceId,
  transaction,
  onClose,
  onSaved,
}: {
  workspaceId: string;
  transaction: BusinessTransaction;
  onClose: () => void;
  onSaved: (tx: BusinessTransaction) => void;
}) {
  const { bt } = useBizT();
  const timezone = getClientTimeZone();

  const catalogQuery = useBusinessData<SaleCatalog>(async (ws) => {
    const [catalog, customers] = await Promise.all([
      getCatalog(ws),
      listCustomers(ws, { includeArchived: true, sort: "name" }),
    ]);
    return {
      products: catalog.products,
      services: catalog.services,
      // Include archived customers so a historical transaction keeps its customer.
      customers: customers.customers,
    };
  }, [transaction.id]);

  return (
    <Modal
      open
      onClose={() => {
        /* footer buttons handle closing while saving */
        onClose();
      }}
      size="xl"
      title={bt("Edit transaction")}
      description={`${transaction.transactionReference} · ${bt(
        "Changes are logged to the audit trail. The server recalculates totals, paid amount and balance."
      )}`}
    >
      {catalogQuery.loading && !catalogQuery.data ? (
        <LoadingBlock label={bt("Loading catalogue…")} />
      ) : catalogQuery.error && !catalogQuery.data ? (
        <ErrorBlock message={catalogQuery.error} onRetry={catalogQuery.reload} />
      ) : catalogQuery.data ? (
        <SaleForm
          mode="edit"
          workspaceId={workspaceId}
          transactionId={transaction.id}
          initial={transaction}
          catalog={catalogQuery.data}
          timezone={timezone}
          onDone={(res) => onSaved(res.transaction)}
          onCancel={onClose}
        />
      ) : null}
    </Modal>
  );
}

// ============================================================================
// Refund modal
// ============================================================================

function RefundModal({
  workspaceId,
  transaction,
  onClose,
  onRefunded,
}: {
  workspaceId: string;
  transaction: BusinessTransaction;
  onClose: () => void;
  onRefunded: (result: { fullyRefunded: boolean; amountMinor: number }) => void;
}) {
  const { language, bt } = useBizT();
  const timezone = getClientTimeZone();
  const refunded = transaction.refundedTotalMinor ?? 0;
  const refundable = Math.max(0, transaction.amountPaidMinor - refunded);

  const [amount, setAmount] = useState(toPesoInput(refundable));
  const [refundDate, setRefundDate] = useState(dateStringInTz(new Date(), timezone));
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{ amount?: string; refundDate?: string; reason?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    const next: typeof errors = {};
    const amountMinor = parsePesoInput(amount);
    if (amountMinor === null || amountMinor <= 0) next.amount = bt("Enter a refund amount greater than zero.");
    else if (amountMinor > refundable) {
      next.amount = `${bt("Refund cannot exceed the remaining refundable amount")} (${bizMoney(refundable, language)}).`;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(refundDate)) next.refundDate = bt("Choose a refund date.");
    if (reason.trim().length > 300) next.reason = bt("Reason must be 300 characters or fewer.");
    setErrors(next);
    if (Object.keys(next).length > 0 || amountMinor === null) return;

    setSaving(true);
    try {
      const res = await createRefund(workspaceId, transaction.id, {
        amountMinor,
        refundDate,
        reason: reason.trim() || null,
      });
      onRefunded({ fullyRefunded: res.fullyRefunded, amountMinor });
    } catch (err) {
      setFormError(businessErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={() => {
        if (!saving) onClose();
      }}
      title={bt("Record a refund")}
      description={`${transaction.transactionReference} · ${bt(
        "Refunds are saved as separate records. The original sale is never rewritten or deleted."
      )}`}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>
            {bt("Cancel")}
          </Button>
          <Button type="submit" form="refund-form" size="sm" disabled={saving}>
            {saving ? bt("Saving…") : bt("Record refund")}
          </Button>
        </>
      }
    >
      <form id="refund-form" onSubmit={handleSubmit} className="space-y-4" noValidate>
        {formError && (
          <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {formError}
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-[#E8E8E3] bg-[#FAFAF7] px-4 py-3 text-xs leading-relaxed text-[#4b4b55] sm:col-span-2">
            <div className="flex items-center justify-between gap-3">
              <span>{bt("Amount paid")}</span>
              <span className="font-semibold tabular-nums text-[#101014]">{bizMoney(transaction.amountPaidMinor, language)}</span>
            </div>
            <div className="mt-1 flex items-center justify-between gap-3">
              <span>{bt("Already refunded")}</span>
              <span className="font-semibold tabular-nums text-[#101014]">{bizMoney(refunded, language)}</span>
            </div>
            <div className="mt-1 flex items-center justify-between gap-3 border-t border-[#E8E8E3] pt-1">
              <span>{bt("Refundable now")}</span>
              <span className="font-semibold tabular-nums text-[#101014]">{bizMoney(refundable, language)}</span>
            </div>
          </div>
          <Field label={bt("Refund amount (₱)")} htmlFor="refund-amount" error={errors.amount} hint={bt("Up to the refundable amount above.")}>
            <input
              id="refund-amount"
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(e) => { setAmount(e.target.value); setErrors((x) => ({ ...x, amount: undefined })); }}
              className={cn(inputClass, "tabular-nums", errors.amount && "border-rose-300")}
              autoFocus
            />
          </Field>
          <Field label={bt("Refund date")} htmlFor="refund-date" error={errors.refundDate}>
            <input
              id="refund-date"
              type="date"
              value={refundDate}
              max="2100-12-31"
              onChange={(e) => { setRefundDate(e.target.value); setErrors((x) => ({ ...x, refundDate: undefined })); }}
              className={inputClass}
            />
          </Field>
          <Field label={bt("Reason (optional)")} htmlFor="refund-reason" error={errors.reason} className="sm:col-span-2">
            <textarea
              id="refund-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={bt("e.g. Wrong item delivered, customer cancelled order")}
              className={textareaClass}
              maxLength={300}
            />
          </Field>
        </div>
        <p className="text-[11px] leading-relaxed text-[#777780]">
          {bt("When the cumulative refunded amount equals the amount paid, the transaction status becomes Refunded. Partial refunds keep the original payment status.")}
        </p>
      </form>
    </Modal>
  );
}

// ============================================================================
// Transaction detail modal
// ============================================================================

function TransactionDetailModal({
  workspaceId,
  transactionId,
  workspaceName,
  onClose,
  onChanged,
}: {
  workspaceId: string;
  transactionId: string;
  workspaceName: string;
  onClose: () => void;
  onChanged: (flash: BusinessFlash) => void;
}) {
  const { language, bt } = useBizT();
  const [nonce, setNonce] = useState(0);
  const detail = useBusinessData<Awaited<ReturnType<typeof getTransaction>>>(
    (ws) => getTransaction(ws, transactionId),
    [transactionId, nonce]
  );
  const [editing, setEditing] = useState(false);
  const [refunding, setRefunding] = useState(false);
  const [printError, setPrintError] = useState<string | null>(null);

  const tx = detail.data?.transaction;
  const viewer = detail.data?.viewer;
  const refunded = tx ? tx.refundedTotalMinor ?? 0 : 0;
  const refundable = tx ? Math.max(0, tx.amountPaidMinor - refunded) : 0;

  const canEdit = Boolean(
    tx &&
      viewer &&
      tx.paymentStatus !== "refunded" &&
      (viewer.role === "owner" ||
        viewer.role === "admin" ||
        (tx.createdBy === viewer.userId && refunded === 0))
  );
  const canRefund = Boolean(viewer && (viewer.role === "owner" || viewer.role === "admin") && refundable > 0);

  function handlePrint() {
    if (!tx) return;
    setPrintError(null);
    try {
      printTransactionSummary({
        workspaceName,
        tx,
        money: (minor) => bizMoney(minor, language),
        dateLabel: (iso) => bizDate(iso, language),
        dateTimeLabel: (iso) => bizDateTime(iso, language),
        labels: {
          title: bt("Transaction summary"),
          workspace: bt("Business workspace"),
          reference: bt("Reference"),
          date: bt("Transaction date"),
          customer: bt("Customer"),
          walkIn: bt("Walk-in customer"),
          paymentMethod: bt("Payment method"),
          status: bt("Status"),
          recorded: bt("Recorded"),
          updated: bt("Last updated"),
          items: bt("Items"),
          item: bt("Item"),
          qty: bt("Qty"),
          unitPrice: bt("Unit price"),
          lineDiscount: bt("Line discount"),
          lineTotal: bt("Line total"),
          subtotal: bt("Subtotal"),
          discount: bt("Discount"),
          total: bt("Total"),
          amountPaid: bt("Amount paid"),
          balance: bt("Balance"),
          refunded: bt("Total refunded"),
          refundable: bt("Still refundable"),
          refunds: bt("Refund records"),
          refundDate: bt("Refund date"),
          amount: bt("Amount"),
          reason: bt("Reason"),
          notes: bt("Notes"),
          disclaimer: bt(
            "Summary of recorded data only. Not an official receipt, not audited financial statements, and not tax advice."
          ),
          printed: bt("Printed"),
        },
      });
    } catch {
      setPrintError(bt("Printing is not available in this browser."));
    }
  }

  return (
    <>
      <Modal
        open
        onClose={onClose}
        size="xl"
        title={tx ? tx.transactionReference : bt("Transaction details")}
        description={
          tx
            ? `${bizDate(tx.transactionDate, language)} · ${tx.customerName || bt("Walk-in customer")} · ${paymentMethodLabel(tx.paymentMethod, bt)}`
            : bt("Loading transaction…")
        }
        footer={
          tx ? (
            <>
              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-[#E8E8E3] bg-white px-3.5 text-xs font-semibold text-[#101014] transition-colors hover:bg-[#FAFAF7]"
              >
                <Printer className="h-3.5 w-3.5" />
                {bt("Print summary")}
              </button>
              {canEdit && (
                <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                  <Pencil className="h-3.5 w-3.5" />
                  {bt("Edit")}
                </Button>
              )}
              {canRefund && (
                <Button variant="outline" size="sm" onClick={() => setRefunding(true)}>
                  <RotateCcw className="h-3.5 w-3.5" />
                  {bt("Record refund")}
                </Button>
              )}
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
          <LoadingBlock label={bt("Loading transaction…")} />
        ) : detail.error && !detail.data ? (
          <ErrorBlock message={detail.error} onRetry={detail.reload} />
        ) : tx ? (
          <div className="space-y-5">
            {printError && (
              <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                {printError}
              </div>
            )}

            {/* Meta */}
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  "inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold",
                  statusPillClass(tx.paymentStatus)
                )}
              >
                {paymentStatusLabel(tx.paymentStatus, bt)}
              </span>
              <span className="rounded-full bg-[#F1F1EC] px-2.5 py-1 text-[11px] font-medium text-[#4b4b55]">
                {paymentMethodLabel(tx.paymentMethod, bt)}
              </span>
              <span className="text-[11px] text-[#777780]">
                {bt("Recorded")} {bizDateTime(tx.createdAt, language)}
                {tx.updatedAt !== tx.createdAt ? ` · ${bt("Updated")} ${bizDateTime(tx.updatedAt, language)}` : ""}
              </span>
            </div>

            {/* Items */}
            <div>
              <h3 className="text-sm font-semibold text-[#101014]">{bt("Items")}</h3>
              <div className="mt-2 overflow-hidden rounded-2xl border border-[#E8E8E3]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAFAF7] text-[11px] uppercase tracking-wide text-[#777780]">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold">{bt("Item")}</th>
                      <th className="px-2 py-2.5 text-right font-semibold">{bt("Qty")}</th>
                      <th className="hidden px-2 py-2.5 text-right font-semibold sm:table-cell">{bt("Unit price")}</th>
                      <th className="hidden px-2 py-2.5 text-right font-semibold sm:table-cell">{bt("Discount")}</th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">{bt("Line total")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E8E8E3]">
                    {(tx.items ?? []).map((item, idx) => (
                      <tr key={item.id ?? idx} className="align-top">
                        <td className="px-3.5 py-2.5">
                          <p className="font-semibold text-[#101014]">{item.itemNameSnapshot ?? item.itemName ?? "—"}</p>
                          <p className="mt-0.5 text-[11px] text-[#777780]">
                            {item.itemType === "product"
                              ? bt("Product")
                              : item.itemType === "service"
                                ? bt("Service")
                                : bt("Custom item")}
                            {item.skuSnapshot ? ` · SKU ${item.skuSnapshot}` : ""}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#777780] sm:hidden">
                            {item.quantity} × {bizMoney(item.unitPriceMinor, language)}
                            {item.discountMinor > 0 ? ` − ${bizMoney(item.discountMinor, language)}` : ""}
                          </p>
                        </td>
                        <td className="px-2 py-2.5 text-right tabular-nums">{item.quantity}</td>
                        <td className="hidden px-2 py-2.5 text-right tabular-nums sm:table-cell">
                          {bizMoney(item.unitPriceMinor, language)}
                        </td>
                        <td className="hidden px-2 py-2.5 text-right tabular-nums sm:table-cell">
                          {item.discountMinor > 0 ? `− ${bizMoney(item.discountMinor, language)}` : "—"}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums text-[#101014]">
                          {bizMoney(
                            item.lineTotalMinor ?? item.quantity * item.unitPriceMinor - item.discountMinor,
                            language
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Totals */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl bg-[#101014] p-4 text-[#FAFAF7]">
                <dl className="space-y-2 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-white/70">{bt("Subtotal")}</dt>
                    <dd className="tabular-nums">{bizMoney(tx.subtotalMinor, language)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-white/70">{bt("Transaction discount")}</dt>
                    <dd className="tabular-nums">− {bizMoney(tx.discountMinor, language)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-t border-white/15 pt-2">
                    <dt className="font-semibold text-[#B6F184]">{bt("Total")}</dt>
                    <dd className="text-base font-semibold tabular-nums text-[#B6F184]">
                      {bizMoney(tx.totalMinor, language)}
                    </dd>
                  </div>
                </dl>
              </div>
              <div className="rounded-2xl border border-[#E8E8E3] bg-white p-4">
                <dl className="space-y-2 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[#777780]">{bt("Amount paid")}</dt>
                    <dd className="font-semibold tabular-nums text-[#101014]">{bizMoney(tx.amountPaidMinor, language)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[#777780]">{bt("Balance")}</dt>
                    <dd className={cn("font-semibold tabular-nums", tx.balanceMinor > 0 ? "text-amber-700" : "text-[#101014]")}>
                      {bizMoney(tx.balanceMinor, language)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[#777780]">{bt("Total refunded")}</dt>
                    <dd className="font-semibold tabular-nums text-[#101014]">{bizMoney(refunded, language)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-t border-[#E8E8E3] pt-2">
                    <dt className="text-[#777780]">{bt("Still refundable")}</dt>
                    <dd className="font-semibold tabular-nums text-[#101014]">{bizMoney(refundable, language)}</dd>
                  </div>
                </dl>
              </div>
            </div>

            {/* Refunds */}
            {(tx.refunds ?? []).length > 0 && (
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-[#101014]">
                  <RotateCcw className="h-4 w-4" />
                  {bt("Refund records")}
                  <span className="rounded-full bg-[#F1F1EC] px-2 py-0.5 text-[11px] font-medium text-[#4b4b55]">
                    {(tx.refunds ?? []).length}
                  </span>
                </h3>
                <ul className="mt-2 divide-y divide-[#E8E8E3] overflow-hidden rounded-2xl border border-[#E8E8E3]">
                  {(tx.refunds ?? []).map((r) => (
                    <li key={r.id} className="flex items-start justify-between gap-3 px-3.5 py-2.5">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#101014]">{bizDate(r.refundDate, language)}</p>
                        <p className="mt-0.5 text-[11px] text-[#777780]">
                          {r.reason || bt("No reason recorded")} · {bt("Recorded")} {bizDateTime(r.createdAt, language)}
                        </p>
                      </div>
                      <span className="shrink-0 text-xs font-semibold tabular-nums text-rose-700">
                        − {bizMoney(r.amountMinor, language)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {tx.notes && (
              <div className="rounded-2xl border border-[#E8E8E3] bg-[#FAFAF7] px-4 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#777780]">{bt("Notes")}</p>
                <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-[#101014]">{tx.notes}</p>
              </div>
            )}

            {viewer?.role === "member" && !canEdit && tx.paymentStatus !== "refunded" && (
              <p className="text-[11px] leading-relaxed text-[#777780]">
                {tx.createdBy !== viewer.userId
                  ? bt("Only the member who recorded this sale, or an admin/owner, can edit it.")
                  : bt("Sales with refunds can only be edited by an admin or owner.")}
              </p>
            )}
          </div>
        ) : null}
      </Modal>

      {editing && tx && (
        <EditTransactionModal
          workspaceId={workspaceId}
          transaction={tx}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            setNonce((n) => n + 1);
            onChanged({ tone: "success", text: bt("Transaction updated.") });
          }}
        />
      )}

      {refunding && tx && (
        <RefundModal
          workspaceId={workspaceId}
          transaction={tx}
          onClose={() => setRefunding(false)}
          onRefunded={({ fullyRefunded, amountMinor }) => {
            setRefunding(false);
            setNonce((n) => n + 1);
            onChanged({
              tone: "success",
              text: fullyRefunded
                ? bt("Refund recorded. The transaction is now fully refunded.")
                : `${bt("Refund recorded")}: ${bizMoney(amountMinor, language)}.`,
            });
          }}
        />
      )}
    </>
  );
}

// ============================================================================
// Page
// ============================================================================

export default function BusinessTransactionsPage() {
  const { language, bt } = useBizT();
  const { activeWorkspace, activeWorkspaceId } = useBusiness();

  const [searchParams, setSearchParams] = useSearchParams();
  const openTxId = searchParams.get("tx");

  const [searchInput, setSearchInput] = useState("");
  const search = useDebouncedValue(searchInput, 280);
  const [presetChoice, setPresetChoice] = useState<PresetChoice>("this_month");
  const [applied, setApplied] = useState<AppliedRange>({ preset: "this_month" });
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [customError, setCustomError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [methodFilter, setMethodFilter] = useState("");
  const [customerFilter, setCustomerFilter] = useState("");
  const [sort, setSort] = useState<"date_desc" | "date_asc" | "total_desc" | "total_asc">("date_desc");
  const [page, setPage] = useState(1);

  const [flash, setFlash] = useState<BusinessFlash | null>(null);
  const [exporting, setExporting] = useState(false);

  const filtersKey = `${search}|${applied.preset}|${applied.from ?? ""}|${applied.to ?? ""}|${statusFilter}|${methodFilter}|${customerFilter}|${sort}`;
  useEffect(() => {
    setPage(1);
  }, [filtersKey]);

  const params = useMemo(
    () => ({
      q: search || undefined,
      preset: applied.preset,
      from: applied.preset === "custom" ? applied.from : undefined,
      to: applied.preset === "custom" ? applied.to : undefined,
      status: (statusFilter || undefined) as never,
      paymentMethod: (methodFilter || undefined) as never,
      customerId: customerFilter || undefined,
      sort,
      page,
      pageSize: PAGE_SIZE,
    }),
    [search, applied, statusFilter, methodFilter, customerFilter, sort, page]
  );

  const list = useBusinessData(
    (ws) => listTransactions(ws, params),
    [params.q, params.preset, params.from, params.to, params.status, params.paymentMethod, params.customerId, params.sort, params.page]
  );

  const customersQuery = useBusinessData(
    (ws) => listCustomers(ws, { includeArchived: true, sort: "name" }),
    []
  );
  const customers: BusinessCustomer[] = customersQuery.data?.customers ?? [];

  const transactions = list.data?.transactions ?? [];
  const pagination = list.data?.pagination;
  const rangeLabel = list.data?.range?.label ?? "";
  const hasFilters = Boolean(
    search || presetChoice !== "this_month" || applied.preset !== "this_month" || statusFilter || methodFilter || customerFilter || sort !== "date_desc"
  );

  function applyPreset(next: PresetChoice) {
    setPresetChoice(next);
    setCustomError(null);
    if (next !== "custom") setApplied({ preset: next });
  }

  function applyCustom() {
    const from = customFrom.trim();
    const to = customTo.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      setCustomError(bt("Choose both a start and end date."));
      return;
    }
    if (from > to) {
      setCustomError(bt("The start date must be on or before the end date."));
      return;
    }
    setCustomError(null);
    setApplied({ preset: "custom", from, to });
  }

  function clearFilters() {
    setSearchInput("");
    setPresetChoice("this_month");
    setApplied({ preset: "this_month" });
    setCustomFrom("");
    setCustomTo("");
    setCustomError(null);
    setStatusFilter("");
    setMethodFilter("");
    setCustomerFilter("");
    setSort("date_desc");
  }

  function openDetail(id: string) {
    const next = new URLSearchParams(searchParams);
    next.set("tx", id);
    setSearchParams(next, { replace: true });
  }
  function closeDetail() {
    const next = new URLSearchParams(searchParams);
    next.delete("tx");
    setSearchParams(next, { replace: true });
  }

  async function handleExport() {
    if (!activeWorkspaceId || exporting) return;
    setExporting(true);
    try {
      const result = await exportTransactionsCsv(activeWorkspaceId, activeWorkspace?.name ?? "", params, {
        allDates: bt("All dates"),
        title: bt("Transactions summary"),
        generated: bt("Generated"),
        note: bt("Simplified summary from recorded data. Not audited financial statements and not official tax advice."),
      });
      setFlash({
        tone: "success",
        text: result.truncated
          ? `${bt("Exported the first")} ${result.rowCount} ${bt("transactions")} (${result.filename}).`
          : `${bt("Exported")} ${result.rowCount} ${bt("transactions")} → ${result.filename}`,
      });
    } catch (err) {
      setFlash({ tone: "danger", text: businessErrorMessage(err) });
    } finally {
      setExporting(false);
    }
  }

  return (
    <BusinessLayout
      page="transactions"
      title={bt("Transactions")}
      subtitle={bt(
        "Every recorded sale with its totals, payment status, balance and refunds. Financial records are never deleted — edit eligible sales or record an auditable refund."
      )}
      actions={
        <>
          <button
            type="button"
            onClick={handleExport}
            disabled={exporting || !activeWorkspaceId}
            className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-[#E8E8E3] bg-white px-4 text-xs font-semibold text-[#101014] transition-colors hover:bg-[#FAFAF7] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            {exporting ? bt("Exporting…") : bt("Export CSV")}
          </button>
          <Link
            to="/app/business/sales"
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#101014] px-4 text-xs font-semibold text-[#B6F184] transition-colors hover:bg-[#1B1B22]"
          >
            <Plus className="h-3.5 w-3.5" />
            {bt("Record a sale")}
          </Link>
        </>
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
            placeholder={bt("Search by reference, customer, item, or notes")}
            aria-label={bt("Search transactions")}
            className={cn(inputClass, "pl-9")}
          />
        </div>
        <select
          value={presetChoice}
          onChange={(e) => applyPreset(e.target.value as PresetChoice)}
          aria-label={bt("Date range")}
          className={cn(selectClass, "sm:w-40")}
        >
          {RANGE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {bt(o.label)}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label={bt("Payment status")}
          className={cn(selectClass, "sm:w-40")}
        >
          <option value="">{bt("All statuses")}</option>
          {BUSINESS_PAYMENT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {paymentStatusLabel(s, bt)}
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
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as typeof sort)}
          aria-label={bt("Sort")}
          className={cn(selectClass, "sm:w-44")}
        >
          <option value="date_desc">{bt("Newest first")}</option>
          <option value="date_asc">{bt("Oldest first")}</option>
          <option value="total_desc">{bt("Total: high to low")}</option>
          <option value="total_asc">{bt("Total: low to high")}</option>
        </select>
        <Button
          variant="outline"
          size="sm"
          className="h-10"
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
            className="inline-flex h-10 cursor-pointer items-center gap-1 rounded-full px-3 text-xs font-semibold text-[#777780] hover:bg-[#F1F1EC] hover:text-[#101014]"
          >
            <X className="h-3.5 w-3.5" />
            {bt("Clear")}
          </button>
        )}
        {presetChoice === "custom" && (
          <div className="flex w-full flex-col gap-2 border-t border-[#E8E8E3] pt-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1 sm:max-w-44">
              <label htmlFor="tx-from" className="mb-1 block text-[11px] font-semibold text-[#4b4b55]">
                {bt("From")}
              </label>
              <input
                id="tx-from"
                type="date"
                value={customFrom}
                max="2100-12-31"
                onChange={(e) => setCustomFrom(e.target.value)}
                className={inputClass}
              />
            </div>
            <div className="min-w-0 flex-1 sm:max-w-44">
              <label htmlFor="tx-to" className="mb-1 block text-[11px] font-semibold text-[#4b4b55]">
                {bt("To")}
              </label>
              <input
                id="tx-to"
                type="date"
                value={customTo}
                max="2100-12-31"
                onChange={(e) => setCustomTo(e.target.value)}
                className={inputClass}
              />
            </div>
            <button
              type="button"
              onClick={applyCustom}
              className="inline-flex h-10 cursor-pointer items-center justify-center rounded-full bg-[#101014] px-4 text-xs font-semibold text-[#B6F184] transition-colors hover:bg-[#1B1B22]"
            >
              {bt("Apply range")}
            </button>
            {customError && (
              <p role="alert" className="text-xs font-medium text-rose-600 sm:pb-2.5">
                {customError}
              </p>
            )}
            {applied.preset === "custom" && !customError && (
              <p className="text-[11px] text-[#777780] sm:pb-2.5">
                {bt("Showing")}: {applied.from} – {applied.to}
              </p>
            )}
          </div>
        )}
      </div>

      {list.loading && !list.data ? (
        <LoadingBlock label={bt("Loading transactions…")} />
      ) : list.error && !list.data ? (
        <ErrorBlock message={list.error} onRetry={list.reload} />
      ) : list.data && pagination ? (
        <SectionCard
          title={
            <span className="inline-flex items-center gap-2">
              <Receipt className="h-4 w-4" />
              {bt("Transaction list")}
              <span className="rounded-full bg-[#F1F1EC] px-2 py-0.5 text-[11px] font-semibold text-[#4b4b55]">
                {pagination.total}
              </span>
            </span>
          }
          description={`${bt("Date range")}: ${rangeLabel} · ${bt("Newest first is the default. Select a row for items, refunds, printing and editing.")}`}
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
          {transactions.length === 0 ? (
            <div className="p-5 sm:p-6">
              {hasFilters ? (
                <MiniEmpty
                  icon={<Search className="h-4 w-4" />}
                  title={bt("No transactions match these filters.")}
                  description={bt("Try a different date range, status, customer, or search term.")}
                  action={
                    <Button variant="outline" size="sm" onClick={clearFilters}>
                      {bt("Clear filters")}
                    </Button>
                  }
                />
              ) : (
                <MiniEmpty
                  icon={<Receipt className="h-4 w-4" />}
                  title={bt("No transactions yet")}
                  description={bt("Record your first sale to start tracking sales, balances and refunds.")}
                  action={
                    <Link
                      to="/app/business/sales"
                      className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#101014] px-4 text-xs font-semibold text-[#B6F184]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {bt("Record first transaction")}
                    </Link>
                  }
                />
              )}
            </div>
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#FAFAF7] text-[11px] uppercase tracking-wide text-[#777780]">
                    <tr>
                      <th className="px-6 py-2.5 font-semibold">{bt("Date")}</th>
                      <th className="px-3 py-2.5 font-semibold">{bt("Reference")}</th>
                      <th className="px-3 py-2.5 font-semibold">{bt("Customer")}</th>
                      <th className="px-3 py-2.5 font-semibold">{bt("Payment")}</th>
                      <th className="px-3 py-2.5 text-right font-semibold">{bt("Total")}</th>
                      <th className="px-3 py-2.5 text-right font-semibold">{bt("Balance")}</th>
                      <th className="px-6 py-2.5 text-right font-semibold">{bt("Status")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E8E8E3]">
                    {transactions.map((tx) => (
                      <tr
                        key={tx.id}
                        onClick={() => openDetail(tx.id)}
                        className="cursor-pointer transition-colors hover:bg-[#FAFAF7]"
                      >
                        <td className="whitespace-nowrap px-6 py-3 text-xs text-[#4b4b55]">
                          {bizDate(tx.transactionDate, language)}
                        </td>
                        <td className="px-3 py-3">
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); openDetail(tx.id); }}
                            className="cursor-pointer text-xs font-semibold text-[#101014] underline-offset-2 hover:underline"
                          >
                            {tx.transactionReference}
                          </button>
                          <p className="mt-0.5 text-[11px] text-[#777780]">
                            {tx.itemCount ?? 0} {bt("items")}
                            {(tx.refundedTotalMinor ?? 0) > 0
                              ? ` · ${bt("Refunded")} ${bizMoney(tx.refundedTotalMinor ?? 0, language)}`
                              : ""}
                          </p>
                        </td>
                        <td className="max-w-[180px] truncate px-3 py-3 text-xs text-[#101014]">
                          {tx.customerName || <span className="text-[#777780]">{bt("Walk-in customer")}</span>}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-xs text-[#4b4b55]">
                          {paymentMethodLabel(tx.paymentMethod, bt)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right text-xs font-semibold tabular-nums text-[#101014]">
                          {bizMoney(tx.totalMinor, language)}
                        </td>
                        <td
                          className={cn(
                            "whitespace-nowrap px-3 py-3 text-right text-xs tabular-nums",
                            tx.balanceMinor > 0 ? "font-semibold text-amber-700" : "text-[#777780]"
                          )}
                        >
                          {bizMoney(tx.balanceMinor, language)}
                        </td>
                        <td className="whitespace-nowrap px-6 py-3 text-right">
                          <span
                            className={cn(
                              "inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                              statusPillClass(tx.paymentStatus)
                            )}
                          >
                            {paymentStatusLabel(tx.paymentStatus, bt)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile cards */}
              <ul className="divide-y divide-[#E8E8E3] md:hidden">
                {transactions.map((tx) => (
                  <li key={tx.id}>
                    <button
                      type="button"
                      onClick={() => openDetail(tx.id)}
                      className="flex w-full cursor-pointer flex-col gap-2 px-4 py-3.5 text-left transition-colors hover:bg-[#FAFAF7]"
                    >
                      <span className="flex items-start justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold text-[#101014]">
                            {tx.customerName || bt("Walk-in customer")}
                          </span>
                          <span className="mt-0.5 block text-[11px] text-[#777780]">
                            {tx.transactionReference} · {bizDate(tx.transactionDate, language)}
                          </span>
                        </span>
                        <span
                          className={cn(
                            "inline-flex shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                            statusPillClass(tx.paymentStatus)
                          )}
                        >
                          {paymentStatusLabel(tx.paymentStatus, bt)}
                        </span>
                      </span>
                      <span className="flex items-end justify-between gap-3">
                        <span className="text-[11px] text-[#777780]">
                          {paymentMethodLabel(tx.paymentMethod, bt)} · {tx.itemCount ?? 0} {bt("items")}
                        </span>
                        <span className="text-right">
                          <span className="block text-sm font-semibold tabular-nums text-[#101014]">
                            {bizMoney(tx.totalMinor, language)}
                          </span>
                          {tx.balanceMinor > 0 && (
                            <span className="block text-[11px] font-medium text-amber-700">
                              {bt("Balance")}: {bizMoney(tx.balanceMinor, language)}
                            </span>
                          )}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>

              {/* Pagination */}
              {pagination.totalPages > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E8E8E3] px-4 py-3 sm:px-6">
                  <p className="text-xs text-[#777780]">
                    {bt("Page")} {pagination.page} {bt("of")} {pagination.totalPages} · {pagination.total} {bt("transactions")}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={pagination.page <= 1 || list.refreshing}
                      className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-full border border-[#E8E8E3] bg-white px-3.5 text-xs font-semibold text-[#101014] transition-colors hover:bg-[#FAFAF7] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      {bt("Previous")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                      disabled={pagination.page >= pagination.totalPages || list.refreshing}
                      className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-full border border-[#E8E8E3] bg-white px-3.5 text-xs font-semibold text-[#101014] transition-colors hover:bg-[#FAFAF7] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {bt("Next")}
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </SectionCard>
      ) : null}

      {activeWorkspaceId && openTxId && (
        <TransactionDetailModal
          key={openTxId}
          workspaceId={activeWorkspaceId}
          transactionId={openTxId}
          workspaceName={activeWorkspace?.name ?? ""}
          onClose={closeDetail}
          onChanged={(nextFlash) => {
            setFlash(nextFlash);
            list.reload();
          }}
        />
      )}
    </BusinessLayout>
  );
}
