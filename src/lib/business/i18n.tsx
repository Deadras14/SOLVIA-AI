// Business Desk UI language helper. Reuses the shared PersonalI18nProvider
// language state (en / fil / taglish stored in localStorage). Business strings
// are keyed by their English text so pages stay readable; Filipino translations
// live in one table and Taglish inherits English except for a few common terms.

import { useCallback } from "react";
import { usePersonalI18n } from "@/features/personal/context";
import type { UiLanguage } from "@/lib/personal/i18n";
import { formatMinor, parseAmountToMinor } from "@/lib/personal/money";
import { formatDate, formatDateTime, localeFor, shortMonthLabel, monthLabel } from "@/lib/personal/format";

const FIL: Record<string, string> = {
  // Navigation / layout
  "Business Desk": "Business Desk",
  "Business Overview": "Buod ng Negosyo",
  "Sales": "Mga Benta",
  "Transactions": "Mga Transaksyon",
  "Income": "Kita",
  "Expenses": "Mga Gastos",
  "Customers": "Mga Kliyente",
  "Products": "Mga Produkto",
  "Services": "Mga Serbisyo",
  "Reports": "Mga Ulat",
  "AI Assistant": "AI Assistant",
  "Settings": "Mga Setting",
  "Isolated business workspace": "Hiwalay na business workspace",
  "Business workspace": "Business workspace",
  "Language": "Wika",
  "Switch business workspace": "Lumipat ng business workspace",
  "Loading business workspace…": "Nino-load ang business workspace…",
  "No business workspace yet": "Wala pang business workspace",
  "Create a business workspace from Workspaces to start recording sales, expenses, and customers.":
    "Gumawa ng business workspace sa Workspaces para makapag-record ng benta, gastos, at kliyente.",
  "Go to Workspaces": "Pumunta sa Workspaces",
  "Read-only access": "Read-only na access",
  "Ask AI": "Magtanong sa AI",
  "Record sale": "I-record ang benta",
  "New sale": "Bagong benta",
  "New transaction": "Bagong transaksyon",
  "Add customer": "Magdagdag ng kliyente",
  "Add product": "Magdagdag ng produkto",
  "Add service": "Magdagdag ng serbisyo",
  "Add income": "Magdagdag ng kita",
  "Add expense": "Magdagdag ng gastos",
  "Save": "I-save",
  "Saving…": "Sine-save…",
  "Cancel": "Kanselahin",
  "Close": "Isara",
  "Edit": "I-edit",
  "Delete": "Tanggalin",
  "Archive": "I-archive",
  "Restore": "Ibalik",
  "View": "Tingnan",
  "Retry": "Subukan muli",
  "Search": "Maghanap",
  "Filter": "I-filter",
  "Clear": "Burahin",
  "All": "Lahat",
  "Loading…": "Nino-load…",
  "Print": "I-print",
  "Export CSV": "I-export ang CSV",
  "Today": "Ngayon",
  "This week": "Ngayong linggo",
  "This month": "Ngayong buwan",
  "Last month": "Nakaraang buwan",
  "This year": "Ngayong taon",
  "Custom": "Custom",
  "All dates": "Lahat ng petsa",
  "All statuses": "Lahat ng status",
  "All methods": "Lahat ng paraan",
  "All categories": "Lahat ng kategorya",
  "All types": "Lahat ng uri",
  "Date range": "Saklaw ng petsa",
  "From": "Mula",
  "To": "Hanggang",
  // Dashboard
  "Total sales": "Kabuuang benta",
  "Total income": "Kabuuang kita",
  "Total expenses": "Kabuuang gastos",
  "Net operating result": "Net operating result",
  "Transactions recorded": "Mga naitalang transaksyon",
  "Avg. transaction value": "Average na halaga ng transaksyon",
  "Net sales": "Net sales",
  "Gross sales": "Gross sales",
  "Discounts": "Mga diskwento",
  "Refunds": "Mga refund",
  "Other income": "Ibang kita",
  "Recorded expenses": "Mga naitalang gastos",
  "Receivables": "Mga natitirang bayad",
  "Sales trend": "Trend ng benta",
  "Income vs expenses": "Kita vs gastos",
  "Top-selling products & services": "Pinakamabentang produkto at serbisyo",
  "Recent transactions": "Kamakailang transaksyon",
  "Recent customers": "Kamakailang kliyente",
  "Business activity": "Aktibidad ng negosyo",
  "AI insight": "AI insight",
  "No sales recorded in this date range yet.": "Wala pang naitalang benta sa saklaw ng petsa na ito.",
  "No transactions yet": "Wala pang transaksyon",
  "Record your first sale and your dashboard will fill with real numbers from your records.":
    "I-record ang unang benta at mapupuno ang dashboard ng totoong numero mula sa iyong mga record.",
  "Record first transaction": "I-record ang unang transaksyon",
  "No customers yet": "Wala pang kliyente",
  "No activity yet": "Wala pang aktibidad",
  "Pending AI drafts": "Mga pending na AI draft",
  "Review drafts": "Tingnan ang mga draft",
  "Ask the assistant": "Magtanong sa assistant",
  "Failed to load the dashboard.": "Hindi na-load ang dashboard.",
  "Net sales after refunds + other income − recorded expenses": "Net sales after refunds + ibang kita − naitalang gastos",
  "from": "mula sa",
  "prev. period": "nakaraang panahon",
  "recorded": "naitala",
  // Statuses & methods
  "Paid": "Bayad",
  "Partially paid": "Bahagyang bayad",
  "Unpaid": "Hindi pa bayad",
  "Refunded": "Na-refund",
  "Cash": "Cash",
  "Bank transfer": "Bank transfer",
  "E-wallet": "E-wallet",
  "Card": "Card",
  "Other": "Iba pa",
  "Walk-in customer": "Walk-in na kliyente",
  "Individual": "Indibidwal",
  "Business": "Negosyo",
  "Active": "Aktibo",
  "Inactive": "Hindi aktibo",
  "Archived": "Naka-archive",
  // Customers
  "Search customers by name, phone, or email": "Maghanap ng kliyente sa pangalan, telepono, o email",
  "Customer": "Kliyente",
  "Type": "Uri",
  "Phone": "Telepono",
  "Email": "Email",
  "Address": "Address",
  "Notes": "Mga tala",
  "Purchases": "Mga binili",
  "Last purchase": "Huling bili",
  "Total purchases": "Kabuuang binili",
  "Outstanding balance": "Natitirang balanse",
  "Transaction history": "Kasaysayan ng transaksyon",
  "Customer profile": "Profile ng kliyente",
  "Added": "Naidagdag",
  "No customers found.": "Walang nahanap na kliyente.",
  "Add your first customer to start tracking repeat purchases.": "Idagdag ang unang kliyente para masubaybayan ang mga pagbili.",
  "Name is required.": "Kailangan ang pangalan.",
  "Enter a valid email address or leave it blank.": "Maglagay ng valid na email o iwanang blangko.",
  "Customer saved.": "Na-save ang kliyente.",
  "Customer updated.": "Na-update ang kliyente.",
  "Customer archived.": "Na-archive ang kliyente.",
  "Customer restored.": "Naibalik ang kliyente.",
  "Show archived": "Ipakita ang naka-archive",
  "Most recent activity": "Pinakabagong aktibidad",
  "Name (A–Z)": "Pangalan (A–Z)",
  "Newest added": "Pinakabagong idinagdag",
  // Catalogue
  "Search products": "Maghanap ng produkto",
  "Search services": "Maghanap ng serbisyo",
  "Selling price": "Presyo ng benta",
  "Price": "Presyo",
  "SKU": "SKU",
  "Category": "Kategorya",
  "Description": "Paglalarawan",
  "Duration (minutes)": "Tagal (minuto)",
  "Product": "Produkto",
  "Service": "Serbisyo",
  "Catalogue only — no stock quantities or inventory tracking in Phase 5. Price changes never alter previously recorded transactions.":
    "Catalogue lang — walang stock quantity o inventory tracking sa Phase 5. Ang pagbabago ng presyo ay hindi nagbabago sa mga naitalang transaksyon.",
  "No products yet.": "Wala pang produkto.",
  "No services yet.": "Wala pang serbisyo.",
  "Add products you sell so recording a sale is faster.": "Idagdag ang mga produktong ibinebenta para mas mabilis mag-record ng benta.",
  "Add services you offer so you can add them to a sale.": "Idagdag ang mga serbisyong inaalok para maidagdag sa benta.",
  "Product saved.": "Na-save ang produkto.",
  "Product updated.": "Na-update ang produkto.",
  "Service saved.": "Na-save ang serbisyo.",
  "Service updated.": "Na-update ang serbisyo.",
  "Optional image": "Opsyonal na larawan",
  "Upload image": "Mag-upload ng larawan",
  "Only JPG, PNG, or WebP up to 2 MB.": "JPG, PNG, o WebP lang hanggang 2 MB.",
  "Duration": "Tagal",
  "minutes": "minuto",
  // Transactions / sales
  "Record a sale": "Mag-record ng benta",
  "Customer (optional)": "Kliyente (opsyonal)",
  "Walk-in / no customer": "Walk-in / walang kliyente",
  "New customer": "Bagong kliyente",
  "Transaction date": "Petsa ng transaksyon",
  "Add item": "Magdagdag ng item",
  "Add custom item": "Magdagdag ng custom na item",
  "Item": "Item",
  "Qty": "Qty",
  "Unit price": "Presyo bawat isa",
  "Line discount": "Diskwento sa linya",
  "Line total": "Total ng linya",
  "Remove": "Alisin",
  "Subtotal": "Subtotal",
  "Transaction discount": "Diskwento sa transaksyon",
  "Total": "Total",
  "Payment method": "Paraan ng bayad",
  "Payment status": "Status ng bayad",
  "Amount paid": "Bayad na halaga",
  "Balance": "Balanse",
  "Notes (optional)": "Mga tala (opsyonal)",
  "Select a product or service, or add a custom item.": "Pumili ng produkto o serbisyo, o magdagdag ng custom na item.",
  "At least one item is required.": "Kailangan ng kahit isang item.",
  "Quantity must be a whole number of at least 1.": "Ang dami ay dapat buong numero na hindi bababa sa 1.",
  "Enter a valid amount.": "Maglagay ng valid na halaga.",
  "Discount cannot be greater than the subtotal.": "Ang diskwento ay hindi dapat lumampas sa subtotal.",
  "For partially paid, amount paid must be more than 0 and less than the total.":
    "Para sa bahagyang bayad, ang bayad ay dapat higit sa 0 at mas mababa sa total.",
  "Sale recorded": "Naitala ang benta",
  "Sale recorded.": "Naitala ang benta.",
  "Duplicate submission prevented — showing the already recorded transaction.":
    "Naiwasan ang doble — ipinapakita ang naitalang transaksyon.",
  "Transaction saved.": "Na-save ang transaksyon.",
  "Transaction updated.": "Na-update ang transaksyon.",
  "Transaction details": "Detalye ng transaksyon",
  "Reference": "Reference",
  "Items": "Mga item",
  "Snapshot of name and price at the time of sale": "Snapshot ng pangalan at presyo noong naitala",
  "Payments & refunds": "Bayad at refund",
  "Record refund": "Mag-record ng refund",
  "Refund amount": "Halaga ng refund",
  "Refund date": "Petsa ng refund",
  "Reason (optional)": "Dahilan (opsyonal)",
  "Refund recorded. Original transaction totals were not rewritten.": "Naitala ang refund. Hindi binago ang orihinal na total ng transaksyon.",
  "Refund recorded.": "Naitala ang refund.",
  "Refunded so far": "Na-refund hanggang ngayon",
  "Search reference, customer, item, notes": "Maghanap ng reference, kliyente, item, o notes",
  "No transactions found.": "Walang nahanap na transaksyon.",
  "Try a different date range or clear the filters.": "Subukan ang ibang petsa o burahin ang mga filter.",
  "Showing": "Ipinapakita",
  "of": "sa",
  "Previous": "Nakaraan",
  "Next": "Susunod",
  "Page": "Pahina",
  "Sales this period": "Benta sa panahong ito",
  "Sales are recorded as transactions with line items. They are reported under Sales/Transactions and never copied into Income, so revenue is counted once.":
    "Ang benta ay naitala bilang transaksyon na may mga item. Ito ay nasa Sales/Transactions at hindi kinokopya sa Income, kaya isang beses lang binibilang ang kita.",
  "Sell products or services": "Magbenta ng produkto o serbisyo",
  "Select from catalogue": "Pumili sa catalogue",
  "Custom item": "Custom na item",
  "Add": "Idagdag",
  "Edit transaction": "I-edit ang transaksyon",
  "Editing a transaction recalculates totals on the server. Record a refund instead of lowering the total below the amount already paid.":
    "Ang pag-edit ng transaksyon ay muling kinokompute ang total sa server. Mag-record ng refund sa halip na babaan ang total kaysa nabayaran na.",
  "Only admins and owners can edit transactions with refunds or edit other users' transactions.":
    "Admin at owner lang ang puwedeng mag-edit ng transaksyong may refund o ng transaksyon ng ibang user.",
  "Saved changes keep the original audit trail.": "Ang mga pagbabago ay may audit trail.",
  // Income
  "Additional business income": "Karagdagang kita ng negosyo",
  "Log income that is not a sales transaction — for example commissions, interest, rent received, or other business income.":
    "I-record ang kitang hindi galing sa benta — halimbawa komisyon, interes, upa na natanggap, o ibang kita ng negosyo.",
  "Sales recorded under Sales are not repeated here. Reports add both only when computing total income.":
    "Ang mga bentang nakalista sa Sales ay hindi inuulit dito. Sa Reports lang pinagsasama ang dalawa kapag kinokompute ang kabuuang kita.",
  "Description is required.": "Kailangan ang paglalarawan.",
  "Received date": "Petsa natanggap",
  "Income saved.": "Na-save ang kita.",
  "Income updated.": "Na-update ang kita.",
  "Income record deleted. A permanent audit log entry was kept.": "Natanggal ang income record. May permanenteng audit log entry.",
  "Delete this income record?": "Tanggalin ang income record na ito?",
  "This removes the manual income record from reports. An audit log entry is kept. This cannot be undone.":
    "Aalisin nito ang manual income record sa mga ulap. Mananatili ang audit log entry. Hindi na ito maibabalik.",
  "No additional income recorded for this period.": "Walang karagdagang kitang naitala sa panahong ito.",
  "Product sales": "Benta ng produkto",
  "Service revenue": "Kita sa serbisyo",
  "Other business income": "Ibang kita ng negosyo",
  "Miscellaneous income": "Iba't ibang kita",
  // Expenses
  "Expense title": "Pamagat ng gastos",
  "Vendor / payee": "Vendor / pinagbayaran",
  "Linked receipt / document": "Naka-link na resibo / dokumento",
  "No document linked": "Walang naka-link na dokumento",
  "Expense saved.": "Na-save ang gastos.",
  "Expense updated.": "Na-update ang gastos.",
  "Expense archived.": "Na-archive ang gastos.",
  "Expense restored.": "Naibalik ang gastos.",
  "Monthly summary": "Buod kada buwan",
  "This month's expenses": "Gastos ngayong buwan",
  "Rent": "Upa (Rent)",
  "Utilities": "Utilities",
  "Internet": "Internet",
  "Supplies": "Supplies",
  "Equipment": "Kagamitan",
  "Transportation": "Transportasyon",
  "Marketing": "Marketing",
  "Staff costs": "Sahod ng staff",
  "Maintenance": "Maintenance",
  "From Documents": "Mula sa Dokumento",
  "Receipts & bills in this workspace": "Mga resibo at bill sa workspace na ito",
  "Review extracted values, correct them if needed, then create a draft for your approval. Nothing is saved to Expenses until you approve it.":
    "Tingnan ang mga na-extract na value, i-correct kung kailangan, tapos gumawa ng draft para sa iyong approval. Walang mase-save sa Expenses hanggang aprubahan mo.",
  "Extract suggestion": "Kunin ang suggestion",
  "Create expense draft": "Gumawa ng expense draft",
  "Draft created — review and approve it below.": "Nagawa ang draft — tingnan at aprubahan sa ibaba.",
  "No business documents found. Upload receipts or bills in Documents (R2) while inside this business workspace.":
    "Walang dokumento sa business workspace na ito. Mag-upload ng resibo o bill sa Documents (R2) habang nasa business workspace na ito.",
  "Extracted values (review before creating a draft)": "Mga na-extract na value (tingnan bago gumawa ng draft)",
  "Suggested title": "Imungkahing pamagat",
  "Suggested category": "Imungkahing kategorya",
  "Amount": "Halaga",
  "Document date": "Petsa sa dokumento",
  "Issuer / vendor": "Nagbigay / vendor",
  "Demo extraction — please verify all figures.": "Demo extraction — paki-verify ang lahat ng numero.",
  "This document has no clear amount extracted. You can still add the expense manually.":
    "Walang malinaw na halaga na na-extract sa dokumentong ito. Puwede mo pa ring idagdag ang gastos nang manwal.",
  "Open original document": "Buksan ang orihinal na dokumento",
  // Reports
  "Profit & loss overview": "Buod ng kita at gastos",
  "Sales report": "Ulat ng benta",
  "Income report": "Ulat ng kita",
  "Expense report": "Ulat ng gastos",
  "Transactions report": "Ulat ng transaksyon",
  "Customer activity": "Aktibidad ng kliyente",
  "Product & service performance": "Performance ng produkto at serbisyo",
  "Filters": "Mga filter",
  "Generate report": "Gumawa ng ulat",
  "Calculations & notes": "Mga kalkulasyon at paalala",
  "Simplified report from recorded data — not audited financial statements and not official taxable income.":
    "Simpleng ulat mula sa mga naitalang datos — hindi audited financial statements at hindi opisyal na taxable income.",
  "Print report": "I-print ang ulat",
  "Open print view": "Buksan ang print view",
  "All customers": "Lahat ng kliyente",
  "All products & services": "Lahat ng produkto at serbisyo",
  "Report generated": "Nagawa ang ulat",
  // AI
  "Ask about your business records": "Magtanong tungkol sa mga record ng negosyo",
  "Ask a question about recorded sales, expenses, customers, or products. Answers use only this workspace's saved records for the date range shown.":
    "Magtanong tungkol sa mga naitalang benta, gastos, kliyente, o produkto. Ang sagot ay mula lang sa mga naka-save na record ng workspace na ito sa petsang ipinakita.",
  "Ask": "Magtanong",
  "Thinking…": "Nag-iisip…",
  "Draft an action (needs your approval)": "Gumawa ng draft na aksyon (kailangan ng approval mo)",
  "Describe an action, for example: \"Add expense 1200 rent\" or \"Add customer Ana Cruz\".":
    "Ilarawan ang aksyon, halimbawa: \"Add expense 1200 rent\" o \"Add customer Ana Cruz\".",
  "Create draft": "Gumawa ng draft",
  "Pending approvals": "Mga pending na approval",
  "No pending approvals.": "Walang pending na approval.",
  "Approve": "Aprubahan",
  "Approve & save": "Aprubahan at i-save",
  "Reject": "Tanggihan",
  "Approved and saved.": "Naaprubahan at na-save.",
  "Draft rejected.": "Tinanggihan ang draft.",
  "Only admins and owners can approve drafts that save records.": "Admin at owner lang ang puwedeng mag-apruba ng draft na nagse-save ng record.",
  "Recorded facts": "Mga nakatalang facts",
  "Suggestions": "Mga mungkahi",
  "How it was calculated": "Paano kinompute",
  "Date range used": "Petsang ginamit",
  "Model": "Model",
  "Deterministic (no live AI call)": "Deterministic (walang live AI call)",
  "Live AI rewrite (figures verified)": "Live AI rewrite (na-verify ang numero)",
  "Try asking": "Subukang itanong",
  "What were my sales this month?": "Magkano ang benta ko ngayong buwan?",
  "What are my biggest expense categories?": "Ano ang pinakamalaking kategorya ng gastos ko?",
  "Which products or services earn the most?": "Aling produkto o serbisyo ang pinakamalaki ang kita?",
  "Compare this month with last month": "Ikumpara ang buwang ito sa nakaraang buwan",
  "Which customers have no recent purchase?": "Sino ang mga kliyenteng walang bagong bili?",
  "What is my expense trend?": "Ano ang trend ng gastos ko?",
  "How can I organize my business records?": "Paano ko aayusin ang mga record ng negosyo ko?",
  "Summarize this week's transactions": "Ibuod ang mga transaksyon ngayong linggo",
  "Recently approved": "Kamakailang naaprubahan",
  // Settings
  "Business profile": "Profile ng negosyo",
  "Workspace name": "Pangalan ng workspace",
  "Business category": "Kategorya ng negosyo",
  "Only the workspace owner can edit these settings.": "Ang owner lang ng workspace ang puwedeng mag-edit ng settings na ito.",
  "Settings saved.": "Na-save ang settings.",
  "Team & roles": "Team at mga role",
  "Role": "Role",
  "Owner": "Owner",
  "Admin": "Admin",
  "Member": "Member",
  "What each role can do": "Kayang gawin ng bawat role",
  "Data in this workspace": "Datos sa workspace na ito",
  "Money is stored in integer centavos. Financial records are archived or refunded, never silently deleted. Every change is written to the audit log.":
    "Ang pera ay naka-store sa integer centavos. Ang mga financial record ayina-archive o nire-refund, hindi tahimik na dine-delete. Bawat pagbabago ay nasusulat sa audit log.",
  "Workspace isolation": "Isolation ng workspace",
  "Records in this business workspace are never shown in your Personal Desk or in other business workspaces. The server verifies membership and role on every request.":
    "Ang mga record sa business workspace na ito ay hindi ipinapakita sa Personal Desk o sa ibang business workspace. Bine-verify ng server ang membership at role sa bawat request.",
  "Records": "Mga record",
  // Misc
  "Saved.": "Na-save.",
  "Something went wrong. Please try again.": "May nangyaring mali. Pakisubukan muli.",
  "You do not have permission for this action.": "Wala kang permiso para sa aksyong ito.",
  "Business Plan": "Business Plan",
};

export type BizTranslate = (english: string, vars?: Record<string, string | number>) => string;

export function translateBiz(language: UiLanguage, english: string, vars?: Record<string, string | number>): string {
  let out = language === "fil" ? FIL[english] ?? english : english;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      out = out.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
    }
  }
  return out;
}

export function useBizT() {
  const { language, setLanguage } = usePersonalI18n();
  const bt = useCallback<BizTranslate>((english, vars) => translateBiz(language, english, vars), [language]);
  return { language, setLanguage, bt };
}

export function bizLocale(language: UiLanguage): string {
  return localeFor(language);
}

export function bizMoney(minor: number, language: UiLanguage = "en"): string {
  return formatMinor(minor, "PHP", localeFor(language));
}

export function bizDate(dateStr: string | null | undefined, language: UiLanguage = "en"): string {
  if (!dateStr) return "—";
  return formatDate(dateStr.slice(0, 10), language);
}

export function bizDateTime(iso: string | null | undefined, language: UiLanguage = "en"): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return formatDateTime(iso, "Asia/Manila", language);
  } catch {
    return d.toLocaleString(localeFor(language));
  }
}

export function bizMonthLabel(monthStr: string, language: UiLanguage = "en"): string {
  return language === "fil" || language === "taglish" ? shortMonthLabel(monthStr) : monthLabel(monthStr, language);
}

/**
 * Parses a non-negative peso amount (e.g. "150", "0", "1,299.50") into integer
 * centavos WITHOUT floating point. Returns null when the text is invalid.
 * Zero is allowed (e.g. free item or zero-price catalogue entry).
 */
export function parsePesoInput(raw: string): number | null {
  const s = raw.trim().replace(/₱/g, "").replace(/,/g, "").replace(/\s+/g, "");
  if (!s) return null;
  if (/^(0|0\.0{1,2})$/.test(s)) return 0;
  return parseAmountToMinor(s);
}

export function toPesoInput(minor: number): string {
  const safe = Math.max(0, Math.round(minor));
  const whole = Math.floor(safe / 100);
  const cents = safe % 100;
  return cents === 0 ? String(whole) : `${whole}.${String(cents).padStart(2, "0")}`;
}
