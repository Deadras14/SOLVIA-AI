-- SOLVIA Phase 4 demo fixture (dev only): a reviewed, demo-extracted Meralco bill in the
-- demo user's Personal Desk workspace so the Expenses → Personal documents bridge can be previewed.
-- Apply to the local D1 database after running `npm run db:migrate:local`.
-- Safe to re-run (deletes and re-inserts the same fixture ids).
DELETE FROM document_extractions WHERE document_id = 'demo-doc-meralco-dec';
DELETE FROM documents WHERE id = 'demo-doc-meralco-dec';

INSERT INTO documents (
  id, workspace_id, uploaded_by, owner_user_id, file_name, original_filename, r2_key, mime_type, size_bytes,
  category, document_type, processing_status, page_count, language, extracted_summary, is_demo_extraction,
  created_at, updated_at
) VALUES (
  'demo-doc-meralco-dec',
  '00000000-0000-4000-8000-000000000011',
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'meralco-dec-2026.pdf',
  'Meralco December Bill.pdf',
  'personal/00000000-0000-4000-8000-000000000011/demo-doc-meralco-dec.pdf',
  'application/pdf',
  48213,
  'bills_utilities',
  'bill',
  'completed',
  1,
  'en',
  'Meralco electricity bill for December 2026 (demo extraction).',
  1,
  strftime('%Y-%m-%dT%H:%M:%fZ','now'),
  strftime('%Y-%m-%dT%H:%M:%fZ','now')
);

INSERT INTO document_extractions (
  id, document_id, workspace_id, extraction_version, extracted_data_json, summary, language,
  review_status, is_demo_extraction, model_id, warnings_json, created_at, updated_at
) VALUES (
  'demo-ext-meralco-dec',
  'demo-doc-meralco-dec',
  '00000000-0000-4000-8000-000000000011',
  1,
  '{"fields":{"issuer_name":{"value":"Meralco","confidence":0.95,"needs_review":false},"amount_due":{"value":"1,875.40","confidence":0.9,"needs_review":false},"due_date":{"value":"2027-01-15","confidence":0.9,"needs_review":false},"transaction_date":{"value":"2026-12-22","confidence":0.85,"needs_review":false}}}',
  'Meralco electricity bill for December 2026 (demo extraction).',
  'en',
  'confirmed',
  1,
  'demo-extractor-v1',
  '[]',
  strftime('%Y-%m-%dT%H:%M:%fZ','now'),
  strftime('%Y-%m-%dT%H:%M:%fZ','now')
);
