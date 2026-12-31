export type DocumentProcessingState =
  | "pending_upload"
  | "uploaded"
  | "queued"
  | "processing"
  | "awaiting_review"
  | "completed"
  | "failed"
  | "deletion_pending"
  | "deleted";

export type DocumentKind = "receipt" | "bill" | "invoice" | "general_document";
export type FieldConfidence = "high" | "medium" | "low" | "unknown";

export const PERSONAL_DOCUMENT_CATEGORIES = [
  { id: "bills", label: "Bills", documentType: "bill" as DocumentKind },
  { id: "receipts", label: "Receipts", documentType: "receipt" as DocumentKind },
  { id: "letters", label: "Letters", documentType: "general_document" as DocumentKind },
  { id: "general_documents", label: "General Documents", documentType: "general_document" as DocumentKind },
  { id: "other", label: "Other", documentType: "general_document" as DocumentKind },
] as const;

export const BUSINESS_DOCUMENT_CATEGORIES = [
  { id: "sales_receipts", label: "Sales Receipts", documentType: "receipt" as DocumentKind },
  { id: "supplier_invoices", label: "Supplier Invoices", documentType: "invoice" as DocumentKind },
  { id: "purchase_receipts", label: "Purchase Receipts", documentType: "receipt" as DocumentKind },
  { id: "expense_receipts", label: "Expense Receipts", documentType: "receipt" as DocumentKind },
  { id: "customer_documents", label: "Customer Documents", documentType: "general_document" as DocumentKind },
  { id: "business_letters", label: "Business Letters", documentType: "general_document" as DocumentKind },
  { id: "general_business_documents", label: "General Business Documents", documentType: "general_document" as DocumentKind },
  { id: "other", label: "Other", documentType: "general_document" as DocumentKind },
] as const;

export interface ExtractedFieldValue<T = string | number | null> {
  value: T;
  confidence: FieldConfidence;
  source_page: number | null;
  source_excerpt: string | null;
  needs_review: boolean;
}

export interface ExtractedLineItem {
  description: string;
  quantity: number | null;
  unit_price: number | null;
  line_total: number | null;
}

export interface StructuredDocumentExtraction {
  document_type: DocumentKind;
  fields: Record<string, ExtractedFieldValue<string | number | string[] | null>>;
  line_items?: ExtractedLineItem[];
  summary: string;
  warnings: string[];
  arithmetic_check?: {
    checked: boolean;
    matches: boolean;
    computed_total: number | null;
    extracted_total: number | null;
    message?: string;
  };
}

export interface DocumentStatusMeta {
  label: string;
  tone: "default" | "info" | "warning" | "success" | "danger";
}

export const DOCUMENT_STATUS_LABELS: Record<string, DocumentStatusMeta> = {
  pending_upload: { label: "Uploading...", tone: "info" },
  uploaded: { label: "Uploaded", tone: "info" },
  queued: { label: "Waiting for AI...", tone: "info" },
  processing: { label: "Extracting document information...", tone: "info" },
  awaiting_review: { label: "Ready for your review", tone: "warning" },
  demo_extracted: { label: "Ready for your review (Demo)", tone: "warning" },
  completed: { label: "Completed", tone: "success" },
  failed: { label: "Processing failed", tone: "danger" },
  deletion_pending: { label: "Deleting...", tone: "warning" },
  deleted: { label: "Deleted", tone: "default" },
};
