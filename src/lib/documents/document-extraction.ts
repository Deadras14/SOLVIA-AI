import { z } from "zod";
import type { LanguageCode } from "@/types/domain";
import type {
  DocumentKind,
  ExtractedFieldValue,
  StructuredDocumentExtraction,
} from "./document-types";

const fieldSchema = z.object({
  value: z.union([z.string(), z.number(), z.array(z.string()), z.null()]),
  confidence: z.enum(["high", "medium", "low", "unknown"]),
  source_page: z.number().int().min(1).nullable(),
  source_excerpt: z.string().max(300).nullable(),
  needs_review: z.boolean(),
});

const lineItemSchema = z.object({
  description: z.string().min(1).max(200),
  quantity: z.number().nullable(),
  unit_price: z.number().nullable(),
  line_total: z.number().nullable(),
});

export const structuredExtractionSchema = z.object({
  document_type: z.enum(["receipt", "bill", "invoice", "general_document"]),
  fields: z.record(fieldSchema),
  line_items: z.array(lineItemSchema).optional(),
  summary: z.string().min(1).max(1200),
  warnings: z.array(z.string()).default([]),
});

/**
 * Checks arithmetic consistency (subtotal + tax - discount vs total)
 * WITHOUT silently modifying extracted amounts.
 */
export function runArithmeticValidation(
  extraction: StructuredDocumentExtraction
): StructuredDocumentExtraction {
  const subtotal = Number(extraction.fields.subtotal?.value);
  const tax = Number(extraction.fields.tax?.value || 0);
  const discount = Number(extraction.fields.discount?.value || 0);
  const total = Number(
    extraction.fields.total?.value ?? extraction.fields.amount_due?.value
  );

  if (!Number.isFinite(subtotal) || !Number.isFinite(total)) {
    return extraction;
  }

  const computed = Number((subtotal + tax - discount).toFixed(2));
  const diff = Math.abs(computed - total);
  const matches = diff <= 0.02;

  const warnings = [...(extraction.warnings || [])];
  if (!matches) {
    const msg = `Arithmetic mismatch: Subtotal (${subtotal.toFixed(2)}) + Tax (${tax.toFixed(
      2
    )}) - Discount (${discount.toFixed(2)}) = ${computed.toFixed(
      2
    )}, which differs from extracted total (${total.toFixed(
      2
    )}). Please verify against the original document.`;
    if (!warnings.includes(msg)) warnings.push(msg);
  }

  return {
    ...extraction,
    warnings,
    arithmetic_check: {
      checked: true,
      matches,
      computed_total: computed,
      extracted_total: total,
      message: matches ? "Extracted subtotal, tax, discount, and total align." : warnings[warnings.length - 1],
    },
  };
}

function field<T extends string | number | string[] | null>(
  value: T,
  confidence: ExtractedFieldValue["confidence"],
  sourcePage: number | null,
  sourceExcerpt: string | null,
  needsReview = confidence !== "high"
): ExtractedFieldValue<T> {
  return {
    value,
    confidence,
    source_page: sourcePage,
    source_excerpt: sourceExcerpt,
    needs_review: needsReview,
  };
}

/**
 * Generates clearly labeled synthetic DEMO MODE extractions based on filename,
 * category, or extracted PDF text. Never pretends demo output is real OCR.
 */
export function buildDemoDocumentExtraction(input: {
  fileName: string;
  documentType: DocumentKind;
  extractedText?: string;
}): StructuredDocumentExtraction {
  const lower = `${input.fileName} ${input.extractedText || ""}`.toLowerCase();

  if (input.documentType === "bill" || /\b(meralco|maynilad|pldt|globe|bill|utility)\b/.test(lower)) {
    return runArithmeticValidation({
      document_type: "bill",
      summary:
        "[DEMO EXTRACTION — No live OCR] Sample electricity/utility bill showing billing period, due date, and PHP amount due. Verify against the original document.",
      warnings: [
        "Demo Mode active: sample extraction generated without live Workers AI vision.",
      ],
      fields: {
        issuer: field("Manila Electric Company (Sample)", "medium", 1, "MERALCO Statement", true),
        customer_reference: field("MARIA SANTOS", "medium", 1, "Customer Name", true),
        account_reference: field("****-****-4821", "high", 1, "CAN Masked", false),
        issue_date: field("2026-12-20", "medium", 1, "Bill Date: Dec 20, 2026", true),
        due_date: field("2027-01-05", "high", 1, "Due Date: Jan 05, 2027", true),
        billing_period: field("Nov 20 – Dec 19, 2026", "medium", 1, "Billing Period", true),
        amount_due: field(2480.5, "medium", 1, "Total Amount Due: PHP 2,480.50", true),
        currency: field("PHP", "high", 1, "PHP", false),
        payment_reference: field("REF-DEMO-90821", "low", 1, "Payment Ref", true),
      },
    });
  }

  if (input.documentType === "invoice" || /\b(invoice|supplier|wholesale)\b/.test(lower)) {
    return runArithmeticValidation({
      document_type: "invoice",
      summary:
        "[DEMO EXTRACTION — No live OCR] Sample supplier invoice with line items, subtotal, tax, and total in PHP. Internal tracking preview only — not a BIR tax verification.",
      warnings: [
        "Demo Mode active: sample extraction generated without live Workers AI vision.",
      ],
      fields: {
        issuer_name: field("Metro Coffee & Pack Supplies (Sample)", "medium", 1, "Supplier Header", true),
        invoice_number: field("INV-2026-1042", "medium", 1, "Invoice #1042", true),
        invoice_date: field("2026-12-28", "high", 1, "Date: 2026-12-28", false),
        due_date: field("2027-01-12", "medium", 1, "Net 15", true),
        customer_name: field("Kapehan ni Maria", "medium", 1, "Bill To", true),
        currency: field("PHP", "high", 1, "PHP", false),
        subtotal: field(2500, "medium", 1, "Subtotal 2,500.00", true),
        tax: field(300, "medium", 1, "VAT 300.00", true),
        total: field(2800, "medium", 1, "Total 2,800.00", true),
      },
      line_items: [
        { description: "Arabica Beans 1kg", quantity: 3, unit_price: 600, line_total: 1800 },
        { description: "16oz Cold Cups Pack (50s)", quantity: 5, unit_price: 140, line_total: 700 },
      ],
    });
  }

  if (input.documentType === "receipt" || /\b(receipt|grocery|mart|pos)\b/.test(lower)) {
    return runArithmeticValidation({
      document_type: "receipt",
      summary:
        "[DEMO EXTRACTION — No live OCR] Sample grocery/purchase receipt with itemized PHP amounts. Please review and edit before confirming.",
      warnings: [
        "Demo Mode active: sample extraction generated without live Workers AI vision.",
      ],
      fields: {
        merchant_name: field("Bayanihan Fresh Mart (Sample)", "medium", 1, "Merchant Header", true),
        receipt_number: field("OR-DEMO-7741", "low", 1, "Receipt #", true),
        transaction_date: field("2026-12-30", "high", 1, "Date: 12/30/2026", false),
        transaction_time: field("14:25", "medium", 1, "Time: 2:25 PM", true),
        currency: field("PHP", "high", 1, "PHP", false),
        subtotal: field(850, "medium", 1, "Subtotal 850.00", true),
        tax: field(0, "unknown", 1, null, true),
        discount: field(50, "medium", 1, "Promo Discount -50.00", true),
        total: field(800, "medium", 1, "TOTAL PHP 800.00", true),
        payment_method: field("GCash", "medium", 1, "Paid via GCash", true),
      },
      line_items: [
        { description: "Fresh Whole Milk 1L", quantity: 4, unit_price: 125, line_total: 500 },
        { description: "Brown Sugar 2kg", quantity: 2, unit_price: 175, line_total: 350 },
      ],
    });
  }

  // General document
  const textSnippet = input.extractedText?.trim().slice(0, 220) || null;
  return {
    document_type: "general_document",
    summary: textSnippet
      ? `[DEMO SUMMARY] Extracted selectable PDF text preview: "${textSnippet}..."`
      : "[DEMO EXTRACTION — No live OCR] General document sample summary. Review fields and edit as needed.",
    warnings: [
      "Demo Mode active: sample extraction generated without live Workers AI vision.",
    ],
    fields: {
      document_title: field(input.fileName.replace(/\.[^.]+$/, ""), "high", 1, input.fileName, false),
      document_type: field("General Document / Notice", "medium", 1, null, true),
      issuing_organization: field(null, "unknown", null, null, true),
      document_date: field("2026-12-31", "low", 1, null, true),
      relevant_dates: field(["2027-01-15"], "low", 1, null, true),
      important_points: field(
        [
          "Review the original preview on the left to verify all details.",
          "Edit any missing or unclear fields before confirming.",
        ],
        "medium",
        1,
        textSnippet,
        true
      ),
      possible_actions: field(
        ["Confirm extracted fields", "Set a personal reminder if a deadline applies"],
        "medium",
        1,
        null,
        true
      ),
    },
  };
}

/**
 * Generates a structured plain-language explanation in Simple English, Filipino, or Taglish.
 */
export function buildDocumentExplanation(
  extraction: StructuredDocumentExtraction,
  fileName: string,
  language: LanguageCode,
  isDemo: boolean
): {
  language: LanguageCode;
  isDemo: boolean;
  sections: {
    whatItIs: string;
    mainInformation: string;
    importantDates: string[];
    importantAmounts: string[];
    mainPoints: string[];
    possibleNextActions: string[];
  };
  disclaimer: string;
} {
  const f = extraction.fields;
  const dates: string[] = [];
  for (const key of ["transaction_date", "issue_date", "due_date", "invoice_date", "document_date"]) {
    if (f[key]?.value) dates.push(`${key.replace(/_/g, " ")}: ${String(f[key].value)}`);
  }

  const amounts: string[] = [];
  const currency = String(f.currency?.value || "PHP");
  for (const key of ["subtotal", "tax", "discount", "total", "amount_due"]) {
    if (f[key]?.value !== null && f[key]?.value !== undefined) {
      amounts.push(`${key.replace(/_/g, " ")}: ${currency} ${String(f[key].value)}`);
    }
  }

  const disclaimer =
    "This explanation separates information read from the document from AI interpretation. SOLVIA is not a lawyer, CPA, or tax advisor; please verify deadlines and amounts against the original file.";

  if (language === "fil") {
    return {
      language,
      isDemo,
      sections: {
        whatItIs: `Ang "${fileName}" ay mukhang isang ${extraction.document_type.replace("_", " ")}.`,
        mainInformation: extraction.summary,
        importantDates: dates.length ? dates : ["Walang tiyak na petsang nakita — pakitingnan ang orihinal na dokumento."],
        importantAmounts: amounts.length ? amounts : ["Walang tiyak na halagang nakita sa dokumento."],
        mainPoints: [
          "Suriin ang mga field sa kanan at ikumpara sa preview sa kaliwa.",
          "Ang mga field na may mababang confidence ay kailangang i-check muna.",
        ],
        possibleNextActions: [
          "I-edit ang anumang maling detalye at pindutin ang Save & Confirm.",
          "Itabi ang dokumento para sa personal o business record mo.",
        ],
      },
      disclaimer,
    };
  }

  if (language === "taglish") {
    return {
      language,
      isDemo,
      sections: {
        whatItIs: `Base sa review, ang "${fileName}" ay isang ${extraction.document_type.replace("_", " ")}.`,
        mainInformation: extraction.summary,
        importantDates: dates.length ? dates : ["No clear dates detected — paki-double check sa original preview."],
        importantAmounts: amounts.length ? amounts : ["No specific amounts detected."],
        mainPoints: [
          "I-compare ang extracted fields sa original document preview sa left side.",
          "I-edit muna ang mga fields na naka-mark na Needs Review bago i-confirm.",
        ],
        possibleNextActions: [
          "Review and edit fields if needed, then click Save & Confirm.",
          "Download a copy anytime from your private R2 vault.",
        ],
      },
      disclaimer,
    };
  }

  return {
    language,
    isDemo,
    sections: {
      whatItIs: `"${fileName}" is categorized as a ${extraction.document_type.replace("_", " ")}.`,
      mainInformation: extraction.summary,
      importantDates: dates.length ? dates : ["No explicit dates were extracted — check the original document preview."],
      importantAmounts: amounts.length ? amounts : ["No explicit currency amounts were extracted."],
      mainPoints: [
        "Compare each extracted field against the original document preview.",
        "Fields marked 'Needs review' or with low/medium confidence should be verified manually.",
      ],
      possibleNextActions: [
        "Correct any inaccurate text, dates, or amounts, then click Save & Confirm.",
        "Keep this document organized in your isolated workspace library.",
      ],
    },
    disclaimer,
  };
}
