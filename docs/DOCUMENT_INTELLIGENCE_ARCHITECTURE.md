# SOLVIA AI — Document Intelligence Architecture (Phase 3)

## Pipeline Overview
1. **Client-Side Validation & PDF.js (`src/lib/documents/processors/pdf-processor.ts`)**: Loads PDFs in the browser, enforces the 10-page limit, extracts selectable text first, and renders ONLY scanned pages (< 40 selectable characters) into compressed JPEG images.
2. **Server-Side Magic-Byte Validation (`src/lib/documents/document-validator.ts`)**: Inspects actual header bytes (`%PDF-`, JPEG `FF D8 FF`, PNG `89 50 4E 47`), enforces 10 MB limit, computes SHA-256 checksum, and flags sensitive documents (government IDs, passports, bank credentials, medical records).
3. **Private Cloudflare R2 Storage (`src/lib/documents/document-storage.ts`)**: Stores original files at `documents/{user_id}/{workspace_id}/{document_id}/original` and scanned page JPEGs at `.../pages/{page_number}.jpg`. Original filenames are never used as R2 keys.
4. **Cloudflare Queues (`SOLVIA_DOCUMENT_QUEUE` + DLQ)**: Enqueues minimal identifier-only payloads (`document_id`, `workspace_id`, `owner_user_id`, `processing_job_id`). `executeDocumentProcessingJob()` enforces idempotency and verifies the document was not deleted before persisting extractions.
5. **Workers AI Analysis & Review UI**: Supports `DOCUMENT_AI_MODE=mock` (clearly labeled demo extractions) and `DOCUMENT_AI_MODE=live` (`@cf/google/gemma-4-26b-a4b-it`). Users review, edit, and explicitly confirm extracted fields in `/app/documents/:id`.
