// Shared sale / transaction form used by:
//   - /app/business/sales  (create mode, inline)
//   - /app/business/transactions  (edit mode, inside a modal)
//
// All money is handled as integer centavos in state once parsed; the displayed
// peso totals here are only a preview. The server recalculates and validates
// every line total, discount, total, amount paid and balance.

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Trash2, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/features/personal/ui";
import { inputClass, selectClass, textareaClass } from "./form-ui";
import { bizMoney, parsePesoInput, toPesoInput, useBizT } from "@/lib/business/i18n";
import {
  BUSINESS_PAYMENT_METHODS,
  BUSINESS_PAYABLE_STATUSES,
  MAX_ITEM_QUANTITY,
  MAX_TRANSACTION_ITEMS,
  type BusinessPaymentMethod,
} from "@/lib/business/constants";
import {
  businessErrorMessage,
  createCustomer,
  newIdempotencyKey,
  createTransaction as postTransaction,
  updateTransaction,
  type BusinessCustomer,
  type BusinessProduct,
  type BusinessService,
  type BusinessTransaction,
} from "@/lib/business/api";
import { dateStringInTz } from "@/lib/personal/timezone";
import { paymentMethodLabel, paymentStatusLabel } from "./labels";
import { cn } from "@/lib/utilities/cn";

export interface SaleCatalog {
  products: BusinessProduct[];
  services: BusinessService[];
  customers: BusinessCustomer[];
}

type DraftType = "product" | "service" | "custom";

interface DraftItem {
  key: string;
  itemType: DraftType;
  itemReferenceId: string | null;
  itemName: string;
  sku: string | null;
  quantity: string;
  unitPrice: string;
  discount: string;
}

export interface AddRequest {
  kind: "product" | "service";
  id: string;
}

export interface SaleFormProps {
  mode: "create" | "edit";
  workspaceId: string;
  catalog: SaleCatalog;
  timezone: string;
  initial?: BusinessTransaction | null;
  transactionId?: string;
  addRequest?: AddRequest | null;
  onAddRequestConsumed?: () => void;
  onCustomerCreated?: (customer: BusinessCustomer) => void;
  onDone: (result: { transaction: BusinessTransaction; duplicate: boolean }) => void;
  onCancel?: () => void;
}

function newKey(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `row-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

function blankRow(): DraftItem {
  return {
    key: newKey(),
    itemType: "custom",
    itemReferenceId: null,
    itemName: "",
    sku: null,
    quantity: "1",
    unitPrice: "",
    discount: "",
  };
}

function rowFromReference(kind: "product" | "service", item: BusinessProduct | BusinessService): DraftItem {
  return {
    key: newKey(),
    itemType: kind,
    itemReferenceId: item.id,
    itemName: item.name,
    sku: kind === "product" ? (item as BusinessProduct).sku : null,
    quantity: "1",
    unitPrice: toPesoInput(kind === "product" ? (item as BusinessProduct).sellingPriceMinor : (item as BusinessService).priceMinor),
    discount: "",
  };
}

function rowsFromTransaction(tx: BusinessTransaction): DraftItem[] {
  return (tx.items ?? []).map((item) => ({
    key: newKey(),
    itemType: item.itemType,
    itemReferenceId: item.itemReferenceId,
    itemName: item.itemNameSnapshot ?? item.itemName ?? "",
    sku: item.skuSnapshot ?? null,
    quantity: String(item.quantity),
    unitPrice: toPesoInput(item.unitPriceMinor),
    discount: item.discountMinor > 0 ? toPesoInput(item.discountMinor) : "",
  }));
}

export function SaleForm({
  mode,
  workspaceId,
  catalog,
  timezone,
  initial,
  transactionId,
  addRequest,
  onAddRequestConsumed,
  onCustomerCreated,
  onDone,
  onCancel,
}: SaleFormProps) {
  const { language, bt } = useBizT();
  const isEdit = mode === "edit";

  const initialStatus = (initial?.paymentStatus === "refunded"
    ? "paid"
    : initial?.paymentStatus ?? "paid") as "paid" | "partially_paid" | "unpaid";

  const [customerId, setCustomerId] = useState<string>(initial?.customerId ?? "");
  const [date, setDate] = useState<string>(
    initial?.transactionDate ?? dateStringInTz(new Date(), timezone)
  );
  const [rows, setRows] = useState<DraftItem[]>(() =>
    initial ? rowsFromTransaction(initial) : [blankRow()]
  );
  const [txDiscount, setTxDiscount] = useState<string>(
    initial && initial.discountMinor > 0 ? toPesoInput(initial.discountMinor) : ""
  );
  const [paymentMethod, setPaymentMethod] = useState<BusinessPaymentMethod>(
    initial?.paymentMethod ?? "cash"
  );
  const [paymentStatus, setPaymentStatus] = useState<"paid" | "partially_paid" | "unpaid">(initialStatus);
  const [amountPaid, setAmountPaid] = useState<string>(
    initial && initialStatus === "partially_paid" ? toPesoInput(initial.amountPaidMinor) : ""
  );
  const [notes, setNotes] = useState<string>(initial?.notes ?? "");

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Idempotency key: one key per draft submission. It survives retries of the
  // same draft (so a double click / retry after a timeout cannot create two
  // sales) and is rotated only after a successful save or when the form is
  // reset by the parent (remount).
  const idempotencyKeyRef = useRef<string>(newIdempotencyKey());

  // Quick-add customer state
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickName, setQuickName] = useState("");
  const [quickPhone, setQuickPhone] = useState("");
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);

  // Append an item requested through `?add=product:<id>` once the catalogue is available.
  const consumedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!addRequest) return;
    const token = `${addRequest.kind}:${addRequest.id}`;
    if (consumedRef.current === token) return;
    if (addRequest.kind === "product") {
      const product = catalog.products.find((p) => p.id === addRequest.id);
      if (!product) return;
      consumedRef.current = token;
      setRows((prev) => {
        const existing = prev.findIndex(
          (r) => r.itemType === "product" && r.itemReferenceId === product.id
        );
        if (existing >= 0) {
          return prev.map((r, i) =>
            i === existing ? { ...r, quantity: String(Math.min(MAX_ITEM_QUANTITY, (parseInt(r.quantity, 10) || 0) + 1)) } : r
          );
        }
        const next = [...prev];
        // Replace an untouched blank custom row instead of stacking an empty line.
        if (next.length === 1 && next[0].itemType === "custom" && !next[0].itemName.trim() && !next[0].unitPrice.trim()) {
          next.splice(0, 1);
        }
        if (next.length >= MAX_TRANSACTION_ITEMS) return prev;
        return [...next, rowFromReference("product", product)];
      });
      onAddRequestConsumed?.();
    } else {
      const service = catalog.services.find((s) => s.id === addRequest.id);
      if (!service) return;
      consumedRef.current = token;
      setRows((prev) => {
        const existing = prev.findIndex(
          (r) => r.itemType === "service" && r.itemReferenceId === service.id
        );
        if (existing >= 0) {
          return prev.map((r, i) =>
            i === existing ? { ...r, quantity: String(Math.min(MAX_ITEM_QUANTITY, (parseInt(r.quantity, 10) || 0) + 1)) } : r
          );
        }
        const next = [...prev];
        if (next.length === 1 && next[0].itemType === "custom" && !next[0].itemName.trim() && !next[0].unitPrice.trim()) {
          next.splice(0, 1);
        }
        if (next.length >= MAX_TRANSACTION_ITEMS) return prev;
        return [...next, rowFromReference("service", service)];
      });
      onAddRequestConsumed?.();
    }
  }, [addRequest, catalog.products, catalog.services, onAddRequestConsumed]);

  // Active customers only (plus the currently selected one, which may be archived on an old transaction).
  const selectableCustomers = useMemo(() => {
    const active = catalog.customers.filter((c) => !c.archivedAt);
    if (customerId && !active.some((c) => c.id === customerId) && initial?.customerId === customerId) {
      const archived = catalog.customers.find((c) => c.id === customerId);
      if (archived) return [...active, archived];
    }
    return active;
  }, [catalog.customers, customerId, initial?.customerId]);

  // ---------------------------------------------------------------------------
  // Live preview totals (validated on the server anyway)
  // ---------------------------------------------------------------------------
  const parsed = useMemo(() => {
    let subtotal = 0;
    let valid = true;
    const lines = rows.map((row) => {
      const qty = Number(row.quantity);
      const qtyOk = Number.isInteger(qty) && qty >= 1 && qty <= MAX_ITEM_QUANTITY;
      const unit = parsePesoInput(row.unitPrice);
      const disc = row.discount.trim() === "" ? 0 : parsePesoInput(row.discount);
      const gross = qtyOk && unit !== null ? qty * unit : null;
      const discOk = disc !== null && disc >= 0 && gross !== null && disc <= gross;
      const lineTotal = gross !== null && discOk ? gross - disc : null;
      if (lineTotal === null) valid = false;
      else subtotal += lineTotal;
      return {
        qty,
        qtyOk,
        unit,
        disc: disc ?? 0,
        discOk,
        gross,
        lineTotal,
      };
    });
    const txDisc = txDiscount.trim() === "" ? 0 : parsePesoInput(txDiscount);
    const total = txDisc !== null && txDisc <= subtotal ? subtotal - txDisc : null;
    let paid: number | null = 0;
    if (paymentStatus === "paid") paid = total;
    else if (paymentStatus === "unpaid") paid = 0;
    else paid = parsePesoInput(amountPaid);
    const balance = total !== null && paid !== null ? total - paid : null;
    return { lines, subtotal, txDisc, total, paid, balance, valid };
  }, [rows, txDiscount, paymentStatus, amountPaid]);

  function updateRow(key: string, patch: Partial<DraftItem>) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setErrors({});
  }

  function addCatalogRow() {
    if (rows.length >= MAX_TRANSACTION_ITEMS) return;
    setRows((prev) => {
      // If the only row is a blank custom row, reuse it by pointing it at the first available product.
      const firstProduct = catalog.products[0];
      const firstService = catalog.services[0];
      if (firstProduct) return [...prev, rowFromReference("product", firstProduct)];
      if (firstService) return [...prev, rowFromReference("service", firstService)];
      return [...prev, blankRow()];
    });
  }

  function addCustomRow() {
    if (rows.length >= MAX_TRANSACTION_ITEMS) return;
    setRows((prev) => [...prev, blankRow()]);
  }

  function removeRow(key: string) {
    setRows((prev) => (prev.length <= 1 ? [blankRow()] : prev.filter((r) => r.key !== key)));
    setErrors({});
  }

  function handleReferenceChange(row: DraftItem, value: string) {
    if (value === "__custom__") {
      updateRow(row.key, { itemType: "custom", itemReferenceId: null, itemName: "", sku: null, unitPrice: "" });
      return;
    }
    const [kind, id] = value.split(":") as ["product" | "service", string];
    if (kind === "product") {
      const p = catalog.products.find((x) => x.id === id);
      if (p) updateRow(row.key, { itemType: "product", itemReferenceId: p.id, itemName: p.name, sku: p.sku, unitPrice: toPesoInput(p.sellingPriceMinor) });
    } else if (kind === "service") {
      const s = catalog.services.find((x) => x.id === id);
      if (s) updateRow(row.key, { itemType: "service", itemReferenceId: s.id, itemName: s.name, sku: null, unitPrice: toPesoInput(s.priceMinor) });
    }
  }

  function referenceValue(row: DraftItem): string {
    if (row.itemType === "custom" && !row.itemReferenceId) return "__custom__";
    if (row.itemReferenceId) return `${row.itemType}:${row.itemReferenceId}`;
    return "__custom__";
  }

  // ---------------------------------------------------------------------------
  // Quick-add customer
  // ---------------------------------------------------------------------------
  async function handleQuickAddCustomer() {
    const name = quickName.trim();
    if (!name) {
      setQuickError(bt("Name is required."));
      return;
    }
    setQuickBusy(true);
    setQuickError(null);
    try {
      const res = await createCustomer(workspaceId, {
        name,
        phone: quickPhone.trim() || null,
        customerType: "individual",
      });
      onCustomerCreated?.(res.customer);
      setCustomerId(res.customer.id);
      setQuickAddOpen(false);
      setQuickName("");
      setQuickPhone("");
    } catch (err) {
      setQuickError(businessErrorMessage(err));
    } finally {
      setQuickBusy(false);
    }
  }

  // ---------------------------------------------------------------------------
  // Validation + submit
  // ---------------------------------------------------------------------------
  function validate(): boolean {
    const next: Record<string, string> = {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) next.date = bt("Choose a transaction date.");
    if (rows.length === 0) next.items = bt("At least one item is required.");
    rows.forEach((row, idx) => {
      const n = idx + 1;
      if (row.itemType === "custom" && !row.itemName.trim()) {
        next[`item-${row.key}`] = bt("Enter a name for the custom item.");
      }
      if (row.itemType !== "custom" && !row.itemReferenceId) {
        next[`item-${row.key}`] = bt("Select a product or service.");
      }
      const p = parsed.lines[idx];
      if (!p?.qtyOk) next[`qty-${row.key}`] = bt("Quantity must be a whole number of at least 1.");
      if (row.unitPrice.trim() === "" || p?.unit === null) next[`price-${row.key}`] = bt("Enter a valid unit price.");
      if (row.discount.trim() !== "" && (!p?.discOk || p?.disc === null)) {
        next[`discount-${row.key}`] = bt("Discount must be a valid amount not greater than the line total.");
      }
      void n;
    });
    if (txDiscount.trim() !== "" && (parsed.txDisc === null || parsed.txDisc === undefined)) {
      next.txDiscount = bt("Enter a valid discount amount.");
    } else if (parsed.txDisc !== null && parsed.txDisc > parsed.subtotal) {
      next.txDiscount = bt("Discount cannot be greater than the subtotal.");
    }
    if (paymentStatus === "partially_paid") {
      if (parsed.total === null) {
        // already reported above
      } else if (parsed.paid === null || parsed.paid <= 0 || parsed.paid >= parsed.total) {
        next.amountPaid = bt("For partially paid, amount paid must be more than 0 and less than the total.");
      }
    }
    if (paymentStatus === "unpaid" && parsed.total !== null && parsed.total === 0) {
      next.amountPaid = bt("A zero-total sale is already paid. Choose Paid.");
    }
    if (notes.length > 2000) next.notes = bt("Notes must be 2000 characters or fewer.");
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    if (!validate()) {
      setFormError(bt("Please fix the highlighted fields before saving."));
      return;
    }
    const payloadItems = rows.map((row) => ({
      itemType: row.itemType,
      itemReferenceId: row.itemType === "custom" ? null : row.itemReferenceId,
      ...(row.itemType === "custom" ? { itemName: row.itemName.trim() } : {}),
      quantity: Number(row.quantity),
      unitPriceMinor: parsePesoInput(row.unitPrice) ?? 0,
      discountMinor: row.discount.trim() === "" ? 0 : (parsePesoInput(row.discount) ?? 0),
    }));
    const payload: Record<string, unknown> = {
      customerId: customerId || null,
      transactionDate: date,
      items: payloadItems,
      discountMinor: txDiscount.trim() === "" ? 0 : (parsePesoInput(txDiscount) ?? 0),
      paymentMethod,
      paymentStatus,
      notes: notes.trim() || null,
    };
    if (paymentStatus === "partially_paid") {
      payload.amountPaidMinor = parsePesoInput(amountPaid) ?? 0;
    }
    setSaving(true);
    try {
      if (isEdit && transactionId) {
        const res = await updateTransaction(workspaceId, transactionId, payload);
        onDone({ transaction: res.transaction, duplicate: false });
      } else {
        const res = await postTransaction(workspaceId, payload, idempotencyKeyRef.current);
        if (!res.duplicate) idempotencyKeyRef.current = newIdempotencyKey();
        onDone(res);
      }
    } catch (err) {
      setFormError(businessErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const totalForDisplay = parsed.total;
  const balanceForDisplay = parsed.balance;

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate id={isEdit ? "sale-edit-form" : "sale-create-form"}>
      {formError && (
        <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {formError}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={bt("Customer (optional)")} htmlFor="sale-customer" hint={bt("Leave as walk-in if no customer record is needed.")}>
          <div className="flex gap-2">
            <select
              id="sale-customer"
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className={selectClass}
            >
              <option value="">{bt("Walk-in / no customer")}</option>
              {selectableCustomers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.archivedAt ? ` (${bt("Archived")})` : ""}
                </option>
              ))}
            </select>
            {!isEdit && (
              <button
                type="button"
                onClick={() => { setQuickAddOpen((v) => !v); setQuickError(null); }}
                className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[#E8E8E3] bg-white px-3.5 text-xs font-semibold text-[#101014] hover:bg-[#FAFAF7]"
                aria-expanded={quickAddOpen}
              >
                {quickAddOpen ? <X className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
                {bt("New")}
              </button>
            )}
          </div>
        </Field>
        <Field label={bt("Transaction date")} htmlFor="sale-date" error={errors.date}>
          <input
            id="sale-date"
            type="date"
            value={date}
            max="2100-12-31"
            onChange={(e) => { setDate(e.target.value); setErrors((x) => ({ ...x, date: undefined as unknown as string })); }}
            className={inputClass}
            required
          />
        </Field>
      </div>

      {quickAddOpen && !isEdit && (
        <div className="rounded-2xl border border-[#E8E8E3] bg-[#FAFAF7] p-4">
          <p className="text-xs font-semibold text-[#101014]">{bt("Quick add customer")}</p>
          {quickError && (
            <p role="alert" className="mt-1.5 text-xs font-medium text-rose-600">{quickError}</p>
          )}
          <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={quickName}
              onChange={(e) => setQuickName(e.target.value)}
              placeholder={bt("Customer name (required)")}
              aria-label={bt("Customer name (required)")}
              className={cn(inputClass, "bg-white sm:flex-1")}
              maxLength={120}
            />
            <input
              type="tel"
              value={quickPhone}
              onChange={(e) => setQuickPhone(e.target.value)}
              placeholder={bt("Phone (optional)")}
              aria-label={bt("Phone (optional)")}
              className={cn(inputClass, "bg-white sm:w-44")}
              maxLength={30}
            />
            <Button type="button" size="sm" className="h-10" onClick={handleQuickAddCustomer} disabled={quickBusy}>
              {quickBusy ? bt("Saving…") : bt("Add & select")}
            </Button>
          </div>
        </div>
      )}

      {/* Items */}
      <div className={cn("rounded-2xl border p-3 sm:p-4", errors.items ? "border-rose-300 bg-rose-50/40" : "border-[#E8E8E3] bg-[#FAFAF7]")}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-[#101014]">{bt("Items")}</p>
            <p className="text-xs text-[#777780]">
              {bt("Select a product or service, or add a custom item. Prices are saved as a snapshot on this transaction.")}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={addCatalogRow}
              disabled={rows.length >= MAX_TRANSACTION_ITEMS}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-[#101014] px-3.5 text-xs font-semibold text-[#B6F184] transition-colors hover:bg-[#1B1B22] disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              {bt("Add product / service")}
            </button>
            <button
              type="button"
              onClick={addCustomRow}
              disabled={rows.length >= MAX_TRANSACTION_ITEMS}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-[#E8E8E3] bg-white px-3.5 text-xs font-semibold text-[#101014] transition-colors hover:bg-[#F1F1EC] disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              {bt("Add custom item")}
            </button>
          </div>
        </div>
        {errors.items && (
          <p role="alert" className="mt-2 text-xs font-medium text-rose-600">{errors.items}</p>
        )}

        <div className="mt-3 space-y-3">
          {rows.map((row, idx) => {
            const p = parsed.lines[idx];
            const rowErrors = {
              item: errors[`item-${row.key}`],
              qty: errors[`qty-${row.key}`],
              price: errors[`price-${row.key}`],
              discount: errors[`discount-${row.key}`],
            };
            const refValue = referenceValue(row);
            const referenceExistsInCatalog =
              row.itemType === "product"
                ? catalog.products.some((x) => x.id === row.itemReferenceId)
                : row.itemType === "service"
                  ? catalog.services.some((x) => x.id === row.itemReferenceId)
                  : true;
            return (
              <div key={row.key} className="rounded-2xl border border-[#E8E8E3] bg-white p-3">
                <div className="grid grid-cols-12 gap-2.5">
                  <div className="col-span-12 md:col-span-4">
                    <label htmlFor={`item-ref-${row.key}`} className="mb-1 block text-[11px] font-semibold text-[#4b4b55]">
                      {bt("Item")}
                    </label>
                    <select
                      id={`item-ref-${row.key}`}
                      value={refValue}
                      onChange={(e) => handleReferenceChange(row, e.target.value)}
                      className={cn(selectClass, rowErrors.item && "border-rose-300")}
                    >
                      <option value="__custom__">{bt("Custom item")}</option>
                      {catalog.products.length > 0 && (
                        <optgroup label={bt("Products")}>
                          {!referenceExistsInCatalog && row.itemType === "product" && row.itemReferenceId && (
                            <option value={`product:${row.itemReferenceId}`}>
                              {row.itemName} ({bt("archived")})
                            </option>
                          )}
                          {catalog.products.map((prod) => (
                            <option key={prod.id} value={`product:${prod.id}`}>
                              {prod.name}
                              {prod.sku ? ` · ${prod.sku}` : ""} — {bizMoney(prod.sellingPriceMinor, language)}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {catalog.services.length > 0 && (
                        <optgroup label={bt("Services")}>
                          {!referenceExistsInCatalog && row.itemType === "service" && row.itemReferenceId && (
                            <option value={`service:${row.itemReferenceId}`}>
                              {row.itemName} ({bt("archived")})
                            </option>
                          )}
                          {catalog.services.map((svc) => (
                            <option key={svc.id} value={`service:${svc.id}`}>
                              {svc.name} — {bizMoney(svc.priceMinor, language)}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                    {row.itemType === "custom" && (
                      <input
                        type="text"
                        value={row.itemName}
                        onChange={(e) => updateRow(row.key, { itemName: e.target.value })}
                        placeholder={bt("Custom item name (required)")}
                        aria-label={bt("Custom item name")}
                        maxLength={160}
                        className={cn(inputClass, "mt-1.5", rowErrors.item && "border-rose-300")}
                      />
                    )}
                    {rowErrors.item && <p role="alert" className="mt-1 text-[11px] font-medium text-rose-600">{rowErrors.item}</p>}
                    {row.itemType !== "custom" && !referenceExistsInCatalog && row.itemReferenceId && (
                      <p className="mt-1 text-[11px] text-[#777780]">
                        {bt("This catalogue item is archived. It stays on this transaction unchanged.")}
                      </p>
                    )}
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <label htmlFor={`item-qty-${row.key}`} className="mb-1 block text-[11px] font-semibold text-[#4b4b55]">
                      {bt("Qty")}
                    </label>
                    <input
                      id={`item-qty-${row.key}`}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={MAX_ITEM_QUANTITY}
                      step={1}
                      value={row.quantity}
                      onChange={(e) => updateRow(row.key, { quantity: e.target.value })}
                      className={cn(inputClass, "tabular-nums", rowErrors.qty && "border-rose-300")}
                      aria-invalid={Boolean(rowErrors.qty)}
                    />
                    {rowErrors.qty && <p role="alert" className="mt-1 text-[11px] font-medium text-rose-600">{rowErrors.qty}</p>}
                  </div>
                  <div className="col-span-8 sm:col-span-2">
                    <label htmlFor={`item-price-${row.key}`} className="mb-1 block text-[11px] font-semibold text-[#4b4b55]">
                      {bt("Unit price (₱)")}
                    </label>
                    <input
                      id={`item-price-${row.key}`}
                      type="text"
                      inputMode="decimal"
                      value={row.unitPrice}
                      onChange={(e) => updateRow(row.key, { unitPrice: e.target.value })}
                      placeholder="0.00"
                      className={cn(inputClass, "tabular-nums", rowErrors.price && "border-rose-300")}
                      aria-invalid={Boolean(rowErrors.price)}
                    />
                    {rowErrors.price && <p role="alert" className="mt-1 text-[11px] font-medium text-rose-600">{rowErrors.price}</p>}
                  </div>
                  <div className="col-span-6 sm:col-span-2">
                    <label htmlFor={`item-disc-${row.key}`} className="mb-1 block text-[11px] font-semibold text-[#4b4b55]">
                      {bt("Line discount (₱)")}
                    </label>
                    <input
                      id={`item-disc-${row.key}`}
                      type="text"
                      inputMode="decimal"
                      value={row.discount}
                      onChange={(e) => updateRow(row.key, { discount: e.target.value })}
                      placeholder="0"
                      className={cn(inputClass, "tabular-nums", rowErrors.discount && "border-rose-300")}
                      aria-invalid={Boolean(rowErrors.discount)}
                    />
                    {rowErrors.discount && <p role="alert" className="mt-1 text-[11px] font-medium text-rose-600">{rowErrors.discount}</p>}
                  </div>
                  <div className="col-span-6 sm:col-span-2">
                    <p className="mb-1 text-[11px] font-semibold text-[#4b4b55]">{bt("Line total")}</p>
                    <div className="flex h-10 items-center justify-between gap-1 rounded-xl border border-dashed border-[#E8E8E3] bg-[#FAFAF7] px-2.5">
                      <span className="truncate text-sm font-semibold tabular-nums text-[#101014]" data-testid={`line-total-${idx}`}>
                        {p?.lineTotal !== null && p?.lineTotal !== undefined ? bizMoney(p.lineTotal, language) : "—"}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeRow(row.key)}
                        aria-label={`${bt("Remove item")} ${idx + 1}`}
                        title={bt("Remove")}
                        className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#777780] transition-colors hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Totals + payment */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Field label={bt("Transaction discount (₱)")} htmlFor="sale-tx-discount" error={errors.txDiscount} hint={bt("Optional discount applied after line totals.")}>
            <input
              id="sale-tx-discount"
              type="text"
              inputMode="decimal"
              value={txDiscount}
              onChange={(e) => { setTxDiscount(e.target.value); setErrors((x) => ({ ...x, txDiscount: "" })); }}
              placeholder="0"
              className={cn(inputClass, "tabular-nums", errors.txDiscount && "border-rose-300")}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={bt("Payment method")} htmlFor="sale-method">
              <select
                id="sale-method"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as BusinessPaymentMethod)}
                className={selectClass}
              >
                {BUSINESS_PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {paymentMethodLabel(m, bt)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={bt("Payment status")} htmlFor="sale-status">
              <select
                id="sale-status"
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value as "paid" | "partially_paid" | "unpaid")}
                className={selectClass}
              >
                {BUSINESS_PAYABLE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {paymentStatusLabel(s, bt)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {paymentStatus === "partially_paid" && (
            <Field
              label={bt("Amount paid (₱)")}
              htmlFor="sale-amount-paid"
              error={errors.amountPaid}
              hint={bt("Must be more than 0 and less than the total. The remaining balance is tracked on the transaction.")}
            >
              <input
                id="sale-amount-paid"
                type="text"
                inputMode="decimal"
                value={amountPaid}
                onChange={(e) => { setAmountPaid(e.target.value); setErrors((x) => ({ ...x, amountPaid: "" })); }}
                placeholder="0.00"
                className={cn(inputClass, "tabular-nums", errors.amountPaid && "border-rose-300")}
              />
            </Field>
          )}
          <Field label={bt("Notes (optional)")} htmlFor="sale-notes" error={errors.notes}>
            <textarea
              id="sale-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={bt("e.g. Pickup on Friday, 50% deposit received")}
              className={textareaClass}
              maxLength={2000}
            />
          </Field>
        </div>

        <div className="h-fit rounded-2xl bg-[#101014] p-5 text-[#FAFAF7]">
          <p className="text-xs font-semibold uppercase tracking-wide text-white/60">{bt("Summary")}</p>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-white/70">{bt("Subtotal")}</dt>
              <dd className="font-semibold tabular-nums">{bizMoney(Math.max(0, parsed.subtotal), language)}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-white/70">{bt("Transaction discount")}</dt>
              <dd className="font-semibold tabular-nums">− {bizMoney(Math.max(0, parsed.txDisc ?? 0), language)}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-white/15 pt-2.5">
              <dt className="font-semibold text-[#B6F184]">{bt("Total")}</dt>
              <dd className="text-lg font-semibold tabular-nums text-[#B6F184]" data-testid="sale-total">
                {totalForDisplay !== null ? bizMoney(totalForDisplay, language) : "—"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-white/70">{bt("Amount paid")}</dt>
              <dd className="font-semibold tabular-nums">{parsed.paid !== null ? bizMoney(Math.max(0, parsed.paid), language) : "—"}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-white/70">{bt("Balance")}</dt>
              <dd className={cn("font-semibold tabular-nums", (balanceForDisplay ?? 0) > 0 ? "text-amber-300" : "text-white")} data-testid="sale-balance">
                {balanceForDisplay !== null ? bizMoney(balanceForDisplay, language) : "—"}
              </dd>
            </div>
          </dl>
          <p className="mt-4 text-[11px] leading-relaxed text-white/50">
            {bt("Preview only. Totals, discounts and balances are recalculated and validated on the server when you save.")}
          </p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#B6F184] px-5 text-sm font-semibold text-[#101014] transition-colors hover:bg-[#a5e66f] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving
                ? bt("Saving…")
                : isEdit
                  ? bt("Save changes")
                  : bt("Record sale")}
            </button>
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                disabled={saving}
                className="inline-flex h-11 cursor-pointer items-center justify-center rounded-full border border-white/20 px-5 text-sm font-semibold text-white transition-colors hover:bg-white/10 disabled:opacity-50"
              >
                {bt("Cancel")}
              </button>
            )}
          </div>
          {!isEdit && (
            <p className="mt-3 text-[11px] leading-relaxed text-white/50">
              {bt("Duplicate protection: double-clicking or retrying this draft will not create a second sale.")}
            </p>
          )}
        </div>
      </div>
    </form>
  );
}
