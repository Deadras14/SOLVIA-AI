// Print helpers for Business Desk documents (transaction summaries, reports).
// Renders a self-contained HTML document inside a hidden iframe so printing does
// not disturb the app and cannot be blocked as a pop-up.

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Opens the browser print dialog for a full HTML document. */
export function printHtmlDocument(html: string, title: string): void {
  const existing = document.getElementById("solvia-print-frame");
  if (existing) existing.remove();
  const iframe = document.createElement("iframe");
  iframe.id = "solvia-print-frame";
  iframe.setAttribute("aria-hidden", "true");
  iframe.setAttribute("title", title);
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.visibility = "hidden";
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (!doc) {
    iframe.remove();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  const win = iframe.contentWindow;
  if (!win) return;
  const cleanup = () => {
    window.setTimeout(() => {
      const el = document.getElementById("solvia-print-frame");
      if (el === iframe) el.remove();
    }, 1500);
  };
  win.addEventListener("afterprint", cleanup, { once: true });
  window.setTimeout(() => {
    try {
      win.focus();
      win.print();
    } catch {
      /* printing not available */
    }
    cleanup();
  }, 250);
}

export const PRINT_BASE_CSS = `
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #fff; color: #101014; }
  body { font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-size: 12px; line-height: 1.5; padding: 28px 32px; }
  h1 { font-size: 20px; margin: 0 0 2px; letter-spacing: -0.01em; }
  h2 { font-size: 13px; margin: 22px 0 8px; text-transform: uppercase; letter-spacing: 0.06em; color: #4b4b55; }
  .brand { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 2px solid #101014; padding-bottom: 12px; margin-bottom: 16px; }
  .brand .logo { font-weight: 700; font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; color: #777780; }
  .muted { color: #55555e; }
  .small { font-size: 10.5px; }
  .right { text-align: right; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 24px; margin-bottom: 6px; }
  .meta div { display: flex; justify-content: space-between; gap: 12px; border-bottom: 1px dotted #d9d9d4; padding: 3px 0; }
  .meta span:first-child { color: #55555e; }
  table { width: 100%; border-collapse: collapse; margin-top: 4px; }
  th { text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; color: #55555e; border-bottom: 1.5px solid #101014; padding: 6px 6px; }
  td { padding: 6px 6px; border-bottom: 1px solid #e8e8e3; vertical-align: top; }
  th.num, td.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  tr.total td { font-weight: 700; border-top: 1.5px solid #101014; border-bottom: none; }
  .totals { margin-left: auto; width: 300px; margin-top: 10px; }
  .totals div { display: flex; justify-content: space-between; padding: 4px 0; gap: 12px; }
  .totals .grand { border-top: 1.5px solid #101014; font-weight: 700; font-size: 14px; margin-top: 4px; padding-top: 8px; }
  .pill { display: inline-block; border: 1px solid #101014; border-radius: 999px; padding: 1px 8px; font-size: 10px; font-weight: 600; }
  .note { background: #f7f7f3; border: 1px solid #e8e8e3; border-radius: 8px; padding: 8px 10px; white-space: pre-line; }
  .footer { margin-top: 26px; border-top: 1px solid #e8e8e3; padding-top: 10px; font-size: 10px; color: #777780; }
  .print-actions { margin-bottom: 14px; }
  .print-actions button { cursor: pointer; border: 0; background: #101014; color: #b6f184; border-radius: 999px; padding: 8px 16px; font-size: 12px; font-weight: 600; }
  @media print { .print-actions { display: none; } body { padding: 0; } @page { margin: 16mm 14mm; } }
`;
