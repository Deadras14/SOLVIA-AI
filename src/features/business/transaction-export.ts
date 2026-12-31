// Transaction summary helpers: CSV export (all filtered rows, paginated) and a
// print-friendly single-transaction summary.

import {
  listTransactions,
  type BusinessTransaction,
  type TransactionListParams,
} from "@/lib/business/api";
import { paymentMethodLabel, paymentStatusLabel } from "./labels";
import { escapeHtml, printHtmlDocument, PRINT_BASE_CSS } from "./print";

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function csvLine(cells: unknown[]): string {
  return cells.map(csvCell).join(",");
}

const peso = (minor: number) => (minor / 100).toFixed(2);

export interface ExportResult {
  filename: string;
  rowCount: number;
  truncated: boolean;
}

/**
 * Downloads every transaction matching the current list filters as a CSV
 * "transaction summary" (totals row + line items). Pages through the API so
 * exports work for each date preset as well as "All dates".
 */
export async function exportTransactionsCsv(
  workspaceId: string,
  workspaceName: string,
  params: TransactionListParams,
  labels: { allDates: string; title: string; generated: string; note: string }
): Promise<ExportResult> {
  const pageSize = 100;
  const maxPages = 50; // hard stop: 5,000 rows
  const rows: BusinessTransaction[] = [];
  let rangeLabel = params.preset === "all" ? labels.allDates : "";
  let page = 1;
  let truncated = false;

  for (; page <= maxPages; page += 1) {
    const res = await listTransactions(workspaceId, { ...params, page, pageSize });
    rows.push(...res.transactions);
    if (res.range?.label) rangeLabel = res.range.label;
    if (page >= res.pagination.totalPages) break;
    if (res.transactions.length === 0) break;
  }
  if (page > maxPages) truncated = true;

  const totals = rows.reduce(
    (acc, t) => {
      acc.total += t.totalMinor;
      acc.paid += t.amountPaidMinor;
      acc.balance += t.balanceMinor;
      acc.refunds += t.refundedTotalMinor ?? 0;
      return acc;
    },
    { total: 0, paid: 0, balance: 0, refunds: 0 }
  );

  const lines: string[] = [];
  lines.push(csvLine(["SOLVIA AI — " + labels.title]));
  lines.push(csvLine(["Workspace", workspaceName]));
  lines.push(csvLine(["Date range", rangeLabel || labels.allDates]));
  lines.push(csvLine(["Generated", new Date().toISOString()]));
  if (truncated) lines.push(csvLine(["Note", "Export limited to the first 5,000 matching transactions."]));
  lines.push("");
  lines.push(csvLine(["Summary"]));
  lines.push(csvLine(["Transactions", rows.length]));
  lines.push(csvLine(["Total recorded (PHP)", peso(totals.total)]));
  lines.push(csvLine(["Amount paid (PHP)", peso(totals.paid)]));
  lines.push(csvLine(["Outstanding balance (PHP)", peso(totals.balance)]));
  lines.push(csvLine(["Refunds (PHP)", peso(totals.refunds)]));
  lines.push("");
  lines.push(
    csvLine([
      "Reference",
      "Date",
      "Customer",
      "Items",
      "Subtotal (PHP)",
      "Discount (PHP)",
      "Total (PHP)",
      "Paid (PHP)",
      "Balance (PHP)",
      "Refunded (PHP)",
      "Status",
      "Payment method",
      "Notes",
    ])
  );
  for (const t of rows) {
    lines.push(
      csvLine([
        t.transactionReference,
        t.transactionDate,
        t.customerName ?? "Walk-in",
        t.itemCount ?? "",
        peso(t.subtotalMinor),
        peso(t.discountMinor),
        peso(t.totalMinor),
        peso(t.amountPaidMinor),
        peso(t.balanceMinor),
        peso(t.refundedTotalMinor ?? 0),
        t.paymentStatus,
        t.paymentMethod,
        t.notes ?? "",
      ])
    );
  }
  lines.push("");
  lines.push(csvLine([labels.note]));

  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `solvia-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);

  return {
    filename: a.download,
    rowCount: rows.length,
    truncated,
  };
}

// ============================================================================
// Printable single-transaction summary
// ============================================================================

export interface PrintTransactionLabels {
  title: string;
  workspace: string;
  reference: string;
  date: string;
  customer: string;
  walkIn: string;
  paymentMethod: string;
  status: string;
  recorded: string;
  updated: string;
  items: string;
  item: string;
  qty: string;
  unitPrice: string;
  lineDiscount: string;
  lineTotal: string;
  subtotal: string;
  discount: string;
  total: string;
  amountPaid: string;
  balance: string;
  refunded: string;
  refundable: string;
  refunds: string;
  refundDate: string;
  amount: string;
  reason: string;
  notes: string;
  disclaimer: string;
  printed: string;
}

export function printTransactionSummary(input: {
  workspaceName: string;
  tx: BusinessTransaction;
  labels: PrintTransactionLabels;
  money: (minor: number) => string;
  dateLabel: (isoDate: string) => string;
  dateTimeLabel: (iso: string) => string;
}): void {
  const { workspaceName, tx, labels: L, money, dateLabel, dateTimeLabel } = input;
  const items = tx.items ?? [];
  const refunds = tx.refunds ?? [];
  const refunded = tx.refundedTotalMinor ?? refunds.reduce((s, r) => s + r.amountMinor, 0);
  const refundable = Math.max(0, tx.amountPaidMinor - refunded);

  const itemRows = items
    .map(
      (item) => `<tr>
        <td>${escapeHtml(item.itemNameSnapshot ?? item.itemName ?? "")}${
          item.skuSnapshot ? `<div class="small muted">SKU ${escapeHtml(item.skuSnapshot)}</div>` : ""
        }</td>
        <td class="num">${item.quantity}</td>
        <td class="num">${escapeHtml(money(item.unitPriceMinor))}</td>
        <td class="num">${item.discountMinor > 0 ? escapeHtml(money(item.discountMinor)) : "—"}</td>
        <td class="num">${escapeHtml(
          money(
            item.lineTotalMinor ??
              item.quantity * item.unitPriceMinor - item.discountMinor
          )
        )}</td>
      </tr>`
    )
    .join("");

  const refundRows =
    refunds.length > 0
      ? `<h2>${escapeHtml(L.refunds)}</h2>
        <table>
          <thead><tr><th>${escapeHtml(L.refundDate)}</th><th>${escapeHtml(L.reason)}</th><th class="num">${escapeHtml(L.amount)}</th></tr></thead>
          <tbody>${refunds
            .map(
              (r) =>
                `<tr><td>${escapeHtml(dateLabel(r.refundDate))}</td><td>${escapeHtml(r.reason || "—")}</td><td class="num">${escapeHtml(money(r.amountMinor))}</td></tr>`
            )
            .join("")}</tbody>
        </table>`
      : "";

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><title>${escapeHtml(tx.transactionReference)}</title>
<style>${PRINT_BASE_CSS}
  .tx-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 12px; }
  .tx-ref { font-size: 18px; font-weight: 700; letter-spacing: -0.01em; }
</style></head>
<body>
  <div class="brand">
    <div>
      <div class="logo">SOLVIA AI · ${escapeHtml(L.workspace)}</div>
      <h1>${escapeHtml(L.title)}</h1>
      <div class="muted">${escapeHtml(workspaceName)}</div>
    </div>
    <div class="right">
      <div class="tx-ref">${escapeHtml(tx.transactionReference)}</div>
      <div class="muted">${escapeHtml(dateLabel(tx.transactionDate))}</div>
      <div><span class="pill">${escapeHtml(L.status)}: ${escapeHtml(tx.paymentStatus)}</span></div>
    </div>
  </div>
  <div class="meta">
    <div><span>${escapeHtml(L.customer)}</span><span>${escapeHtml(tx.customerName || L.walkIn)}</span></div>
    <div><span>${escapeHtml(L.paymentMethod)}</span><span>${escapeHtml(tx.paymentMethod)}</span></div>
    <div><span>${escapeHtml(L.recorded)}</span><span>${escapeHtml(dateTimeLabel(tx.createdAt))}</span></div>
    <div><span>${escapeHtml(L.updated)}</span><span>${escapeHtml(dateTimeLabel(tx.updatedAt))}</span></div>
  </div>
  <h2>${escapeHtml(L.items)}</h2>
  <table>
    <thead><tr>
      <th>${escapeHtml(L.item)}</th><th class="num">${escapeHtml(L.qty)}</th><th class="num">${escapeHtml(L.unitPrice)}</th>
      <th class="num">${escapeHtml(L.lineDiscount)}</th><th class="num">${escapeHtml(L.lineTotal)}</th>
    </tr></thead>
    <tbody>${itemRows || `<tr><td colspan="5" class="muted">—</td></tr>`}</tbody>
  </table>
  <div class="totals">
    <div><span>${escapeHtml(L.subtotal)}</span><span>${escapeHtml(money(tx.subtotalMinor))}</span></div>
    <div><span>${escapeHtml(L.discount)}</span><span>− ${escapeHtml(money(tx.discountMinor))}</span></div>
    <div class="grand"><span>${escapeHtml(L.total)}</span><span>${escapeHtml(money(tx.totalMinor))}</span></div>
    <div><span>${escapeHtml(L.amountPaid)}</span><span>${escapeHtml(money(tx.amountPaidMinor))}</span></div>
    <div><span>${escapeHtml(L.balance)}</span><span>${escapeHtml(money(tx.balanceMinor))}</span></div>
    <div><span>${escapeHtml(L.refunded)}</span><span>${escapeHtml(money(refunded))}</span></div>
    <div><span>${escapeHtml(L.refundable)}</span><span>${escapeHtml(money(refundable))}</span></div>
  </div>
  ${refundRows}
  ${tx.notes ? `<h2>${escapeHtml(L.notes)}</h2><div class="note">${escapeHtml(tx.notes)}</div>` : ""}
  <div class="footer">
    ${escapeHtml(L.disclaimer)}<br/>
    ${escapeHtml(L.printed)} ${escapeHtml(dateTimeLabel(new Date().toISOString()))}
  </div>
</body></html>`;

  printHtmlDocument(html, tx.transactionReference);
}

export { paymentMethodLabel, paymentStatusLabel };
