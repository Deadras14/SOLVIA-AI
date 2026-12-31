# SOLVIA AI — Cloudflare R2 Document Storage

- **Bucket:** Private Cloudflare R2 binding (`R2` in `wrangler.jsonc`, never publicly accessible).
- **Object Key Convention:**
  - Original file: `documents/{user_id}/{workspace_id}/{document_id}/original`
  - Scanned page JPEG: `documents/{user_id}/{workspace_id}/{document_id}/pages/{page_number}.jpg`
- **Access Control:** Every preview (`/api/documents/:id/preview`) and download (`/api/documents/:id/download`) authenticates the user and verifies workspace membership in D1 before streaming from R2 with `Cache-Control: private, no-store` and `Content-Security-Policy: sandbox` (for inline previews).
- **Retention & Deletion:** Deleting a document marks `deletion_pending`, removes original and page R2 objects, cancels pending jobs, deletes extraction rows, and marks the document `deleted` so stale queue retries cannot restore it.
