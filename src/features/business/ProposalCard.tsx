import React, { useState } from "react";
import { Link } from "react-router-dom";
import {
  Check,
  Coins,
  FileText,
  Package,
  Receipt,
  ShieldAlert,
  UserPlus,
  X,
} from "lucide-react";
import { ConfirmDialog } from "@/features/personal/ui";
import { businessErrorMessage, approveProposal, cancelProposal, type BusinessProposal } from "@/lib/business/api";
import { BUSINESS_TOOL_LABELS, type BusinessActionTool } from "@/lib/business/constants";
import { bizMoney, bizDateTime, useBizT } from "@/lib/business/i18n";
import { expenseCategoryLabel, paymentMethodLabel, paymentStatusLabel } from "./labels";
import { statusPillClass } from "./form-ui";
import type { BusinessFlash } from "./BusinessNotice";
import { cn } from "@/lib/utilities/cn";

function toolIcon(tool: string) {
  switch (tool) {
    case "create_business_transaction":
      return <Receipt className="h-4 w-4" />;
    case "create_business_expense":
      return <Coins className="h-4 w-4" />;
    case "create_business_customer":
      return <UserPlus className="h-4 w-4" />;
    case "create_business_product":
      return <Package className="h-4 w-4" />;
    default:
      return <FileText className="h-4 w-4" />;
  }
}

function resultLink(proposal: BusinessProposal): { to: string; label: string } | null {
  if (!proposal.resultResourceId) return null;
  switch (proposal.resultResourceType) {
    case "transaction":
      return { to: `/app/business/transactions?tx=${proposal.resultResourceId}`, label: "" };
    case "customer":
      return { to: `/app/business/customers?customer=${proposal.resultResourceId}`, label: "" };
    case "expense":
      return { to: "/app/business/expenses", label: "" };
    case "product":
      return { to: "/app/business/products", label: "" };
    default:
      return null;
  }
}

function sourceLabel(source: string, t: (s: string) => string): string {
  switch (source) {
    case "document":
      return t("From a document");
    case "natural_language":
      return t("From your instructions");
    default:
      return t("From the assistant");
  }
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v : null;
}

function PayloadDetails({ proposal }: { proposal: BusinessProposal }) {
  const { language, bt } = useBizT();
  const p = proposal.payload;
  const rows: Array<{ label: string; value: React.ReactNode }> = [];

  if (proposal.toolName === "create_business_expense") {
    rows.push({ label: bt("Expense"), value: str(p.title) ?? "—" });
    rows.push({ label: bt("Amount"), value: bizMoney(num(p.amountMinor), language) });
    rows.push({ label: bt("Category"), value: expenseCategoryLabel(String(p.category ?? "other"), bt) });
    rows.push({ label: bt("Date"), value: String(p.expenseDate ?? "—") });
    if (str(p.vendorName)) rows.push({ label: bt("Vendor / payee"), value: str(p.vendorName) });
    if (str(p.paymentMethod)) rows.push({ label: bt("Payment method"), value: paymentMethodLabel(String(p.paymentMethod), bt) });
    if (Array.isArray(p.items)) {
      const items = p.items as Array<Record<string, unknown>>;
      rows.push({
        label: bt("Items"),
        value: (
          <ul className="space-y-1">
            {items.map((it, idx) => (
              <li key={idx}>
                {num(it.quantity)} × {str(it.itemName) ?? str(it.itemNameSnapshot) ?? bt("Catalogue item")} @{" "}
                {bizMoney(num(it.unitPriceMinor), language)}
                {num(it.discountMinor) > 0 ? ` − ${bizMoney(num(it.discountMinor), language)}` : ""}
              </li>
            ))}
          </ul>
        ),
      });
    }
  } else if (proposal.toolName === "create_business_transaction") {
    rows.push({ label: bt("Date"), value: String(p.transactionDate ?? "—") });
    const items = Array.isArray(p.items) ? (p.items as Array<Record<string, unknown>>) : [];
    rows.push({
      label: bt("Items"),
      value: (
        <ul className="space-y-1">
          {items.map((it, idx) => (
            <li key={idx}>
              {num(it.quantity)} × {str(it.itemName) ?? str(it.itemNameSnapshot) ?? bt("Catalogue item")} @{" "}
              {bizMoney(num(it.unitPriceMinor), language)}
              {num(it.discountMinor) > 0 ? ` − ${bizMoney(num(it.discountMinor), language)}` : ""}
            </li>
          ))}
        </ul>
      ),
    });
    if (num(p.discountMinor) > 0) rows.push({ label: bt("Transaction discount"), value: bizMoney(num(p.discountMinor), language) });
    rows.push({ label: bt("Payment method"), value: paymentMethodLabel(String(p.paymentMethod ?? "cash"), bt) });
    rows.push({ label: bt("Payment status"), value: paymentStatusLabel(String(p.paymentStatus ?? "paid"), bt) });
  } else if (proposal.toolName === "create_business_customer") {
    rows.push({ label: bt("Name"), value: str(p.name) ?? "—" });
    rows.push({ label: bt("Type"), value: String(p.customerType ?? "individual") });
    if (str(p.phone)) rows.push({ label: bt("Phone"), value: str(p.phone) });
    if (str(p.email)) rows.push({ label: bt("Email"), value: str(p.email) });
  } else if (proposal.toolName === "create_business_product") {
    rows.push({ label: bt("Product"), value: str(p.name) ?? "—" });
    rows.push({ label: bt("Selling price"), value: bizMoney(num(p.sellingPriceMinor), language) });
    if (str(p.category)) rows.push({ label: bt("Category"), value: str(p.category) });
    if (str(p.sku)) rows.push({ label: bt("SKU"), value: str(p.sku) });
  } else if (proposal.toolName === "generate_business_report") {
    rows.push({ label: bt("Report"), value: String(p.reportType ?? "profit_loss") });
    rows.push({ label: bt("Date range"), value: String(p.preset ?? "this_month") });
  } else {
    rows.push({ label: bt("Details"), value: JSON.stringify(p) });
  }

  const notes = str(p.notes);
  const documentId = str(p.documentId) ?? proposal.sourceDocumentId;

  return (
    <div className="mt-2">
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
        {rows.map((r) => (
          <div key={r.label} className="flex items-start justify-between gap-3 border-b border-dashed border-[#E8E8E3] py-1 last:border-0">
            <dt className="shrink-0 text-[#777780]">{r.label}</dt>
            <dd className="min-w-0 text-right font-medium text-[#101014]">{r.value}</dd>
          </div>
        ))}
      </dl>
      {notes && <p className="mt-2 rounded-xl bg-[#FAFAF7] px-3 py-2 text-[11px] leading-relaxed text-[#4b4b55]">{notes}</p>}
      {documentId && (
        <Link
          to={`/app/documents/${documentId}`}
          className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#101014] underline-offset-2 hover:underline"
        >
          <FileText className="h-3 w-3" />
          {bt("View original document")}
        </Link>
      )}
    </div>
  );
}

export function ProposalCard({
  workspaceId,
  proposal,
  canApprove,
  onChanged,
  className,
}: {
  workspaceId: string;
  proposal: BusinessProposal;
  canApprove: boolean;
  onChanged: (flash: BusinessFlash, opts?: { reload?: boolean }) => void;
  className?: string;
}) {
  const { language, bt } = useBizT();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<"approve" | "cancel" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const isPending = proposal.status === "pending";
  const link = resultLink(proposal);
  const toolLabel = bt(BUSINESS_TOOL_LABELS[proposal.toolName as BusinessActionTool] ?? proposal.toolName);

  async function handleApprove() {
    if (busy) return;
    setBusy("approve");
    setActionError(null);
    try {
      await approveProposal(workspaceId, proposal.id);
      setConfirming(false);
      onChanged({
        tone: "success",
        text: bt("Approved and saved. The new record is now part of your business data."),
      });
    } catch (err) {
      setConfirming(false);
      setActionError(businessErrorMessage(err));
      onChanged({ tone: "danger", text: businessErrorMessage(err) }, { reload: true });
    } finally {
      setBusy(null);
    }
  }

  async function handleCancel() {
    if (busy) return;
    setBusy("cancel");
    setActionError(null);
    try {
      await cancelProposal(workspaceId, proposal.id);
      onChanged({ tone: "info", text: bt("Draft cancelled. Nothing was saved.") });
    } catch (err) {
      setActionError(businessErrorMessage(err));
      onChanged({ tone: "danger", text: businessErrorMessage(err) }, { reload: true });
    } finally {
      setBusy(null);
    }
  }

  const confirmBody =
    proposal.toolName === "create_business_expense"
      ? bt("Approve and save this expense? It becomes a real recorded expense in this workspace. You can edit or archive it later.")
      : proposal.toolName === "create_business_transaction"
      ? bt("Approve and save this sale? It becomes a real recorded transaction. Totals are recalculated by the server when saved.")
      : proposal.toolName === "create_business_customer"
      ? bt("Approve and create this customer record in this workspace?")
      : proposal.toolName === "create_business_product"
      ? bt("Approve and add this product to the catalogue in this workspace?")
      : bt("Approve this draft? The requested report will be prepared from your recorded data.");

  return (
    <div
      className={cn(
        "rounded-2xl border bg-white p-4",
        isPending ? "border-amber-200 shadow-[0_1px_2px_rgba(16,16,20,0.03)]" : "border-[#E8E8E3]",
        className
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl",
            isPending ? "bg-amber-100 text-amber-900" : "bg-[#F1F1EC] text-[#101014]"
          )}
        >
          {toolIcon(proposal.toolName)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[#777780]">{toolLabel}</span>
            <span className="rounded-full bg-[#F1F1EC] px-2 py-0.5 text-[10px] font-medium text-[#4b4b55]">
              {sourceLabel(proposal.source, bt)}
            </span>
            <span
              className={cn(
                "inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                statusPillClass(proposal.status)
              )}
            >
              {proposal.status === "pending"
                ? bt("Pending approval")
                : proposal.status === "approved"
                  ? bt("Approved")
                  : proposal.status === "cancelled"
                    ? bt("Cancelled")
                    : bt("Failed")}
            </span>
          </div>
          <p className="mt-1 text-sm font-semibold text-[#101014]">{proposal.summary}</p>
          <p className="mt-0.5 text-[11px] text-[#777780]">
            {bt("Drafted")} {bizDateTime(proposal.createdAt, language)}
            {proposal.resolvedAt ? ` · ${bt("Resolved")} ${bizDateTime(proposal.resolvedAt, language)}` : ""}
          </p>

          <PayloadDetails proposal={proposal} />

          {proposal.status === "failed" && proposal.errorMessage && (
            <p role="alert" className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {proposal.errorMessage}
            </p>
          )}
          {actionError && (
            <p role="alert" className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {actionError}
            </p>
          )}

          {proposal.status === "approved" && link && (
            <Link
              to={link.to}
              className="mt-2.5 inline-flex h-8 items-center gap-1.5 rounded-full bg-[#101014] px-3.5 text-[11px] font-semibold text-[#B6F184] transition-colors hover:bg-[#1B1B22]"
            >
              {bt("Open saved record")}
            </Link>
          )}

          {isPending && (
            <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
              {canApprove ? (
                <>
                  <button
                    type="button"
                    onClick={() => setConfirming(true)}
                    disabled={busy !== null}
                    className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#101014] px-4 text-xs font-semibold text-[#B6F184] transition-colors hover:bg-[#1B1B22] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" />
                    {busy === "approve" ? bt("Saving…") : bt("Approve & save")}
                  </button>
                  <button
                    type="button"
                    onClick={handleCancel}
                    disabled={busy !== null}
                    className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[#E8E8E3] bg-white px-4 text-xs font-semibold text-[#101014] transition-colors hover:bg-[#FAFAF7] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <X className="h-3.5 w-3.5" />
                    {bt("Reject")}
                  </button>
                </>
              ) : (
                <span className="inline-flex items-start gap-1.5 rounded-xl bg-[#FAFAF7] px-3 py-2 text-[11px] leading-relaxed text-[#4b4b55]">
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  {bt(
                    "Nothing is saved yet. An owner or admin must approve this draft before it becomes a record. You can still reject it."
                  )}
                  <button
                    type="button"
                    onClick={handleCancel}
                    disabled={busy !== null}
                    className="ml-1 cursor-pointer font-semibold text-[#101014] underline underline-offset-2 disabled:opacity-50"
                  >
                    {bt("Reject")}
                  </button>
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirming}
        title={bt("Approve this draft?")}
        body={`${confirmBody} ${bt("This action is recorded in the audit trail.")}`}
        confirmLabel={bt("Approve & save")}
        confirmVariant="primary"
        busy={busy === "approve"}
        onConfirm={handleApprove}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
