# SOLVIA AI — OCR & AI Document Extraction

- **Text-First Cost Optimization:** Selectable PDF text is extracted in the browser via `pdfjs-dist` before upload. Vision AI is invoked only for scanned PDF pages or uploaded images.
- **Model Configuration:**
  - `DOCUMENT_AI_MODE`: `mock` (dev default) | `live`
  - Primary model candidate: `@cf/google/gemma-4-26b-a4b-it`
  - Optional secondary model: `@cf/moondream/moondream3.1-9B-A2B`
- **Extraction Schemas:** Receipt, Bill, Invoice, and General Document — each field carries `value`, `confidence` (`high|medium|low|unknown`), `source_page`, `source_excerpt`, and `needs_review`.
- **Arithmetic Verification:** `runArithmeticValidation()` compares `subtotal + tax - discount` against `total` and surfaces warnings without silently altering extracted numbers.
- **Multilingual Explanations:** `POST /api/documents/:id/explain` explains documents in Simple English, Filipino, or Taglish with explicit non-professional disclaimers.
