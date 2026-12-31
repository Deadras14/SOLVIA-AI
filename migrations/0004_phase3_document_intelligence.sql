-- =============================================================================
-- SOLVIA AI — Phase 3 Forward-Only Cloudflare D1 Migration
-- AI Document Intelligence: widens documents.processing_status CHECK constraint
-- (preserving all existing rows), adds Phase 3 columns, and creates
-- document_pages, document_extractions, and document_processing_jobs.
-- =============================================================================

PRAGMA foreign_keys = OFF;

CREATE TABLE IF NOT EXISTS documents_v3 (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  uploaded_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  owner_user_id TEXT,
  file_name TEXT NOT NULL,
  original_filename TEXT,
  r2_key TEXT NOT NULL UNIQUE,
  storage_key TEXT,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  file_size INTEGER,
  checksum TEXT,
  category TEXT NOT NULL DEFAULT 'other',
  document_type TEXT NOT NULL DEFAULT 'general_document' CHECK (document_type IN ('receipt', 'bill', 'invoice', 'general_document')),
  processing_status TEXT NOT NULL DEFAULT 'queued' CHECK (
    processing_status IN (
      'pending_upload', 'uploaded', 'queued', 'processing',
      'awaiting_review', 'demo_extracted', 'processed', 'completed',
      'failed', 'deletion_pending', 'deleted'
    )
  ),
  page_count INTEGER NOT NULL DEFAULT 1,
  language TEXT NOT NULL DEFAULT 'en',
  extracted_summary TEXT,
  extracted_fields TEXT,
  is_demo_extraction INTEGER NOT NULL DEFAULT 1,
  sensitive_warning TEXT,
  uploaded_at TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO documents_v3 (
  id, workspace_id, uploaded_by, owner_user_id, file_name, original_filename,
  r2_key, storage_key, mime_type, size_bytes, file_size, category,
  processing_status, extracted_summary, extracted_fields, is_demo_extraction,
  uploaded_at, deleted_at, created_at, updated_at
)
SELECT
  id, workspace_id, uploaded_by, uploaded_by, file_name, file_name,
  r2_key, r2_key, mime_type, size_bytes, size_bytes, category,
  processing_status, extracted_summary, extracted_fields, is_demo_extraction,
  created_at, deleted_at, created_at, updated_at
FROM documents;

DROP TABLE documents;
ALTER TABLE documents_v3 RENAME TO documents;

CREATE INDEX IF NOT EXISTS idx_documents_workspace_id ON documents(workspace_id);
CREATE INDEX IF NOT EXISTS idx_documents_ws_status ON documents(workspace_id, processing_status);
CREATE INDEX IF NOT EXISTS idx_documents_owner ON documents(owner_user_id, workspace_id);

PRAGMA foreign_keys = ON;

-- 1. document_pages
CREATE TABLE IF NOT EXISTS document_pages (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  page_number INTEGER NOT NULL CHECK (page_number >= 1 AND page_number <= 10),
  extracted_text TEXT,
  page_image_key TEXT,
  extraction_status TEXT NOT NULL DEFAULT 'pending' CHECK (extraction_status IN ('pending', 'text_extracted', 'image_rendered', 'ocr_completed', 'failed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (document_id, page_number)
);
CREATE INDEX IF NOT EXISTS idx_document_pages_doc ON document_pages(document_id, page_number);

-- 2. document_extractions
CREATE TABLE IF NOT EXISTS document_extractions (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  extraction_version INTEGER NOT NULL DEFAULT 1,
  extracted_data_json TEXT NOT NULL,
  summary TEXT,
  language TEXT NOT NULL DEFAULT 'en',
  review_status TEXT NOT NULL DEFAULT 'awaiting_review' CHECK (review_status IN ('awaiting_review', 'confirmed', 'edited')),
  is_demo_extraction INTEGER NOT NULL DEFAULT 1,
  model_id TEXT,
  warnings_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (document_id, extraction_version)
);
CREATE INDEX IF NOT EXISTS idx_document_extractions_doc ON document_extractions(document_id, extraction_version DESC);

-- 3. document_processing_jobs
CREATE TABLE IF NOT EXISTS document_processing_jobs (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'completed', 'failed', 'cancelled', 'dead_lettered')),
  attempts INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  started_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_document_jobs_doc ON document_processing_jobs(document_id, created_at DESC);
