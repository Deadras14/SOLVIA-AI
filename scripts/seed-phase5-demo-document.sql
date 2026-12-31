-- SOLVIA Phase 5 demo fixture: a reviewed, demo-extracted Meralco bill in the
-- demo user's Business Desk workspace ("Kapehan ni Maria", workspace_id 00000000-0000-4000-8000-000000000012)
-- so the Phase 5 Document Intelligence bridge (Document -> Review values -> Propose expense -> Approve) can be previewed live and tested.

DELETE FROM document_extractions WHERE document_id = 'demo-doc-biz-meralco-dec';
DELETE FROM documents WHERE id = 'demo-doc-biz-meralco-dec';

INSERT INTO documents (
  id, workspace_id, uploaded_by, owner_user_id, file_name, original_filename, r2_key, mime_type, size_bytes,
  category, document_type, processing_status, page_count, language, extracted_summary, is_demo_extraction,
  created_at, updated_at
) VALUES (
  'demo-doc-biz-meralco-dec',
  '00000000-0000-4000-8000-000000000012',
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'meralco-biz-dec-2026.pdf',
  'Meralco Store Electricity Bill Dec 2026.pdf',
  'business/00000000-0000-4000-8000-000000000012/demo-doc-biz-meralco-dec.pdf',
  'application/pdf',
  52140,
  'bills_utilities',
  'bill',
  'completed',
  1,
  'en',
  'Meralco electricity bill for Kapehan ni Maria (December 2026).',
  1,
  strftime('%Y-%m-%dT%H:%M:%fZ','now'),
  strftime('%Y-%m-%dT%H:%M:%fZ','now')
);

INSERT INTO document_extractions (
  id, document_id, workspace_id, extraction_version, extracted_data_json, summary, language,
  review_status, is_demo_extraction, model_id, warnings_json, created_at, updated_at
) VALUES (
  'demo-ext-biz-meralco-dec',
  'demo-doc-biz-meralco-dec',
  '00000000-0000-4000-8000-000000000012',
  1,
  '{"fields":{"issuer_name":{"value":"Meralco","confidence":0.95,"needs_review":false},"amount_due":{"value":"4,820.50","confidence":0.92,"needs_review":false},"due_date":{"value":"2027-01-15","confidence":0.9,"needs_review":false},"transaction_date":{"value":"2026-12-24","confidence":0.88,"needs_review":false}}}',
  'Meralco electricity bill for Kapehan ni Maria (December 2026).',
  'en',
  'confirmed',
  1,
  'demo-extractor-v1',
  '[]',
  strftime('%Y-%m-%dT%H:%M:%fZ','now'),
  strftime('%Y-%m-%dT%H:%M:%fZ','now')
);
