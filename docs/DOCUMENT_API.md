# SOLVIA AI — Document API Reference (Phase 3)

All routes require authentication and workspace membership verification.

- `GET /api/documents/categories` — Personal & Business document category definitions.
- `GET /api/documents` — List/search/filter/sort workspace documents (`workspaceId`, `category`, `status`, `q`, `sort`).
- `POST /api/documents/upload` — Multipart upload with magic-byte validation, R2 storage, D1 metadata, and Queue dispatch.
- `GET /api/documents/:id` — Single document metadata and page records.
- `GET /api/documents/:id/status` — Current processing status and latest job record.
- `GET /api/documents/:id/preview` — Authorized inline private R2 stream (`CSP: sandbox`).
- `GET /api/documents/:id/download` — Authorized attachment download (`Cache-Control: private, no-store`).
- `GET /api/documents/:id/extractions` — Versioned AI extraction records.
- `PATCH /api/documents/:id/extractions` — Save user edits and/or explicitly confirm extraction.
- `POST /api/documents/:id/explain` — Generate Simple English, Filipino, or Taglish document explanation.
- `POST /api/documents/:id/reprocess` — Queue a fresh extraction job.
- `DELETE /api/documents/:id` — Secure multi-stage R2 + D1 + job cancellation deletion.
