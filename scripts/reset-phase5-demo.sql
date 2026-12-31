-- Local development helper: clears Phase 5 Business Desk demo records for the
-- seeded "Kapehan ni Maria" workspace so scripts/seed-phase5-demo.mjs can be re-run.
-- Personal Desk data, the workspace itself and uploaded documents are NOT touched.
-- Usage: npx wrangler d1 execute DB --local --file scripts/reset-phase5-demo.sql

DELETE FROM business_refunds WHERE workspace_id = '00000000-0000-4000-8000-000000000012';
DELETE FROM business_transaction_items WHERE transaction_id IN (
  SELECT id FROM business_transactions WHERE workspace_id = '00000000-0000-4000-8000-000000000012'
);
DELETE FROM business_transactions WHERE workspace_id = '00000000-0000-4000-8000-000000000012';
DELETE FROM business_action_proposals WHERE workspace_id = '00000000-0000-4000-8000-000000000012';
DELETE FROM business_income WHERE workspace_id = '00000000-0000-4000-8000-000000000012';
DELETE FROM business_expenses WHERE workspace_id = '00000000-0000-4000-8000-000000000012';
DELETE FROM business_services WHERE workspace_id = '00000000-0000-4000-8000-000000000012';
DELETE FROM business_products WHERE workspace_id = '00000000-0000-4000-8000-000000000012';
DELETE FROM business_customers WHERE workspace_id = '00000000-0000-4000-8000-000000000012';
DELETE FROM business_audit_logs WHERE workspace_id = '00000000-0000-4000-8000-000000000012';
