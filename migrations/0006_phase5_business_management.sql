-- =============================================================================
-- SOLVIA AI — Phase 5 Forward-Only Cloudflare D1 Migration
-- Business Management System: customers, product & service catalogue,
-- transactions with line items / payments / refunds, additional income,
-- expenses (with optional Phase 3 document reference), audit logs and
-- AI action proposals awaiting explicit human approval.
--
-- All tables are workspace-scoped. Money is stored as INTEGER minor units
-- (PHP peso = 100 centavos). Legacy Phase 0 business data is preserved:
--   * customers   -> business_customers
--   * products    -> business_products (no stock columns; inventory is Phase 6)
--   * business_transactions (sale)    -> rebuilt business_transactions + items
--   * business_transactions (expense) -> business_expenses
-- Legacy `customers`, `products` and `inventory_movements` tables are kept
-- untouched; no personal/Auth/Document table is modified.
--
-- Rollback strategy: D1 migrations are forward-only. Export before applying in
-- production (`wrangler d1 export DB --remote --output backup.sql`); the legacy
-- source rows are retained in their original tables except business_transactions,
-- which is copied (sales + expense rows) before the old table is dropped.
-- =============================================================================

PRAGMA foreign_keys = ON;

-- -----------------------------------------------------------------------------
-- 1. business_customers
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS business_customers (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  phone TEXT,
  email TEXT,
  address TEXT,
  customer_type TEXT NOT NULL DEFAULT 'individual' CHECK (customer_type IN ('individual', 'business', 'other')),
  notes TEXT,
  created_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  archived_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_biz_customers_ws ON business_customers(workspace_id, archived_at);
CREATE INDEX IF NOT EXISTS idx_biz_customers_ws_name ON business_customers(workspace_id, name);

-- -----------------------------------------------------------------------------
-- 2. business_products (catalogue only — no stock/inventory in Phase 5)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS business_products (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description TEXT,
  sku TEXT,
  category TEXT NOT NULL DEFAULT 'General',
  selling_price_minor INTEGER NOT NULL DEFAULT 0 CHECK (selling_price_minor >= 0),
  image_key TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_biz_products_ws_sku
  ON business_products(workspace_id, sku) WHERE sku IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_biz_products_ws_active ON business_products(workspace_id, is_active);
CREATE INDEX IF NOT EXISTS idx_biz_products_ws_name ON business_products(workspace_id, name);

-- -----------------------------------------------------------------------------
-- 3. business_services
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS business_services (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description TEXT,
  category TEXT NOT NULL DEFAULT 'General',
  price_minor INTEGER NOT NULL DEFAULT 0 CHECK (price_minor >= 0),
  estimated_duration_minutes INTEGER CHECK (estimated_duration_minutes IS NULL OR (estimated_duration_minutes >= 0 AND estimated_duration_minutes <= 1440)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_biz_services_ws_active ON business_services(workspace_id, is_active);
CREATE INDEX IF NOT EXISTS idx_biz_services_ws_name ON business_services(workspace_id, name);

-- -----------------------------------------------------------------------------
-- 4. business_transactions (rebuilt: integer minor units, server totals)
--    Legacy sale rows are copied below before the old table is dropped.
-- -----------------------------------------------------------------------------
PRAGMA foreign_keys = OFF;

CREATE TABLE IF NOT EXISTS business_transactions_v5 (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  customer_id TEXT REFERENCES business_customers(id) ON DELETE SET NULL,
  transaction_reference TEXT NOT NULL CHECK (length(trim(transaction_reference)) > 0),
  transaction_date TEXT NOT NULL CHECK (length(transaction_date) = 10),
  subtotal_minor INTEGER NOT NULL CHECK (subtotal_minor >= 0),
  discount_minor INTEGER NOT NULL DEFAULT 0 CHECK (discount_minor >= 0 AND discount_minor <= subtotal_minor),
  total_minor INTEGER NOT NULL CHECK (total_minor >= 0),
  amount_paid_minor INTEGER NOT NULL DEFAULT 0 CHECK (amount_paid_minor >= 0 AND amount_paid_minor <= total_minor),
  balance_minor INTEGER NOT NULL DEFAULT 0 CHECK (balance_minor >= 0),
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'bank_transfer', 'ewallet', 'card', 'other')),
  payment_status TEXT NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'partially_paid', 'unpaid', 'refunded')),
  notes TEXT,
  idempotency_key TEXT,
  created_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (total_minor = subtotal_minor - discount_minor),
  CHECK (balance_minor = total_minor - amount_paid_minor)
);

CREATE TABLE IF NOT EXISTS business_legacy_items_tmp AS
SELECT
  id AS transaction_id,
  workspace_id,
  description AS item_name
FROM business_transactions
WHERE type = 'sale'
  AND deleted_at IS NULL
  AND CAST(ROUND(total_amount * 100) AS INTEGER) > 0;

INSERT INTO business_transactions_v5 (
  id, workspace_id, customer_id, transaction_reference, transaction_date,
  subtotal_minor, discount_minor, total_minor, amount_paid_minor, balance_minor,
  payment_method, payment_status, notes, idempotency_key, created_by, created_at, updated_at
)
SELECT
  id,
  workspace_id,
  NULL,
  'LEGACY-' || upper(substr(replace(id, '-', ''), 1, 10)),
  transaction_date,
  CAST(ROUND(total_amount * 100) AS INTEGER),
  0,
  CAST(ROUND(total_amount * 100) AS INTEGER),
  CAST(ROUND(total_amount * 100) AS INTEGER),
  0,
  'other',
  'paid',
  notes,
  NULL,
  created_by,
  created_at,
  updated_at
FROM business_transactions
WHERE type = 'sale'
  AND deleted_at IS NULL
  AND CAST(ROUND(total_amount * 100) AS INTEGER) > 0;

-- Legacy expense rows are preserved in business_expenses (created below).
CREATE TABLE IF NOT EXISTS business_expenses (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  category TEXT NOT NULL DEFAULT 'other' CHECK (category IN ('rent', 'utilities', 'internet', 'supplies', 'equipment', 'transportation', 'marketing', 'staff_costs', 'maintenance', 'other')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  expense_date TEXT NOT NULL CHECK (length(expense_date) = 10),
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'bank_transfer', 'ewallet', 'card', 'other')),
  vendor_name TEXT,
  document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  notes TEXT,
  created_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  archived_at TEXT
);

INSERT OR IGNORE INTO business_expenses (
  id, workspace_id, title, category, amount_minor, expense_date, payment_method,
  vendor_name, document_id, notes, created_by, created_at, updated_at, archived_at
)
SELECT
  id,
  workspace_id,
  description,
  'other',
  CAST(ROUND(total_amount * 100) AS INTEGER),
  transaction_date,
  'other',
  NULL,
  NULL,
  notes,
  created_by,
  created_at,
  updated_at,
  NULL
FROM business_transactions
WHERE type = 'expense'
  AND deleted_at IS NULL
  AND CAST(ROUND(total_amount * 100) AS INTEGER) > 0;

DROP TABLE business_transactions;
ALTER TABLE business_transactions_v5 RENAME TO business_transactions;

CREATE UNIQUE INDEX IF NOT EXISTS uq_biz_tx_ws_reference ON business_transactions(workspace_id, transaction_reference);
CREATE UNIQUE INDEX IF NOT EXISTS uq_biz_tx_ws_idempotency ON business_transactions(workspace_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_biz_tx_ws_date ON business_transactions(workspace_id, transaction_date DESC);
CREATE INDEX IF NOT EXISTS idx_biz_tx_ws_customer ON business_transactions(workspace_id, customer_id);
CREATE INDEX IF NOT EXISTS idx_biz_tx_ws_status ON business_transactions(workspace_id, payment_status);
CREATE INDEX IF NOT EXISTS idx_biz_tx_ws_created ON business_transactions(workspace_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 5. business_transaction_items (price/name snapshots — never rewritten when
--    a catalogue price changes later)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS business_transaction_items (
  id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL REFERENCES business_transactions(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('product', 'service', 'custom')),
  item_reference_id TEXT,
  item_name_snapshot TEXT NOT NULL CHECK (length(trim(item_name_snapshot)) > 0),
  sku_snapshot TEXT,
  quantity INTEGER NOT NULL CHECK (quantity > 0 AND quantity <= 100000),
  unit_price_minor INTEGER NOT NULL CHECK (unit_price_minor >= 0 AND unit_price_minor <= 999999999999),
  discount_minor INTEGER NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
  line_total_minor INTEGER NOT NULL CHECK (line_total_minor >= 0 AND line_total_minor <= 999999999999),
  CHECK (discount_minor <= quantity * unit_price_minor),
  CHECK (line_total_minor = quantity * unit_price_minor - discount_minor)
);

INSERT OR IGNORE INTO business_transaction_items (
  id, transaction_id, workspace_id, item_type, item_reference_id, item_name_snapshot,
  sku_snapshot, quantity, unit_price_minor, discount_minor, line_total_minor
)
SELECT
  'legacy-item-' || tmp.transaction_id,
  tmp.transaction_id,
  tmp.workspace_id,
  'custom',
  NULL,
  tmp.item_name,
  NULL,
  1,
  t.total_minor,
  0,
  t.total_minor
FROM business_legacy_items_tmp tmp
INNER JOIN business_transactions t ON t.id = tmp.transaction_id;

DROP TABLE business_legacy_items_tmp;

CREATE INDEX IF NOT EXISTS idx_biz_tx_items_tx ON business_transaction_items(transaction_id);
CREATE INDEX IF NOT EXISTS idx_biz_tx_items_ws ON business_transaction_items(workspace_id);
CREATE INDEX IF NOT EXISTS idx_biz_tx_items_ref ON business_transaction_items(workspace_id, item_type, item_reference_id);

-- -----------------------------------------------------------------------------
-- 6. business_income (manual / additional income only — sales are never
--    mirrored here, so revenue is never double counted)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS business_income (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  description TEXT NOT NULL CHECK (length(trim(description)) > 0),
  category TEXT NOT NULL DEFAULT 'other_business_income' CHECK (category IN ('product_sales', 'service_revenue', 'other_business_income', 'miscellaneous_income')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0 AND amount_minor <= 999999999999),
  received_date TEXT NOT NULL CHECK (length(received_date) = 10),
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'bank_transfer', 'ewallet', 'card', 'other')),
  customer_id TEXT REFERENCES business_customers(id) ON DELETE SET NULL,
  notes TEXT,
  created_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_biz_income_ws_date ON business_income(workspace_id, received_date DESC);
CREATE INDEX IF NOT EXISTS idx_biz_income_ws_category ON business_income(workspace_id, category);

CREATE INDEX IF NOT EXISTS idx_biz_expenses_ws_date ON business_expenses(workspace_id, expense_date DESC);
CREATE INDEX IF NOT EXISTS idx_biz_expenses_ws_category ON business_expenses(workspace_id, category);
CREATE INDEX IF NOT EXISTS idx_biz_expenses_ws_archived ON business_expenses(workspace_id, archived_at);
CREATE INDEX IF NOT EXISTS idx_biz_expenses_document ON business_expenses(document_id);

-- -----------------------------------------------------------------------------
-- 7. business_refunds (auditable adjustments — original transactions are never
--    rewritten or deleted)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS business_refunds (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  transaction_id TEXT NOT NULL REFERENCES business_transactions(id) ON DELETE RESTRICT,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  reason TEXT,
  refund_date TEXT NOT NULL CHECK (length(refund_date) = 10),
  created_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_biz_refunds_ws_date ON business_refunds(workspace_id, refund_date DESC);
CREATE INDEX IF NOT EXISTS idx_biz_refunds_tx ON business_refunds(transaction_id);

-- -----------------------------------------------------------------------------
-- 8. business_audit_logs
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS business_audit_logs (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  actor_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_biz_audit_ws_created ON business_audit_logs(workspace_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 9. business_action_proposals (AI drafts awaiting explicit approval)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS business_action_proposals (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  tool_name TEXT NOT NULL CHECK (tool_name IN (
    'create_business_transaction',
    'create_business_expense',
    'create_business_customer',
    'create_business_product',
    'generate_business_report'
  )),
  payload_json TEXT NOT NULL,
  summary TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'fil', 'taglish')),
  source TEXT NOT NULL DEFAULT 'natural_language' CHECK (source IN ('natural_language', 'document', 'assistant')),
  source_document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'cancelled', 'failed')),
  result_resource_type TEXT,
  result_resource_id TEXT,
  error_message TEXT,
  resolved_at TEXT,
  created_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_biz_proposals_ws_status ON business_action_proposals(workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_biz_proposals_ws_created ON business_action_proposals(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_biz_proposals_doc ON business_action_proposals(source_document_id);

-- -----------------------------------------------------------------------------
-- 10. Copy legacy customers / products into the Phase 5 tables
--     (legacy `customers` and `products` tables stay untouched for rollback).
-- -----------------------------------------------------------------------------
INSERT OR IGNORE INTO business_customers (
  id, workspace_id, name, phone, customer_type, notes, created_by, created_at, updated_at, archived_at
)
SELECT
  c.id,
  c.workspace_id,
  c.name,
  NULLIF(TRIM(c.contact), ''),
  'other',
  c.notes,
  w.owner_id,
  c.created_at,
  c.updated_at,
  c.deleted_at
FROM customers c
INNER JOIN workspaces w ON w.id = c.workspace_id
WHERE w.type = 'business';

INSERT OR IGNORE INTO business_products (
  id, workspace_id, name, sku, selling_price_minor, is_active, created_at, updated_at
)
SELECT
  p.id,
  p.workspace_id,
  p.name,
  CASE
    WHEN NULLIF(TRIM(p.sku), '') IS NULL THEN NULL
    WHEN EXISTS (
      SELECT 1 FROM products p2
      WHERE p2.workspace_id = p.workspace_id
        AND NULLIF(TRIM(p2.sku), '') = NULLIF(TRIM(p.sku), '')
        AND p2.id < p.id
    ) THEN TRIM(p.sku) || '-' || substr(p.id, 1, 4)
    ELSE TRIM(p.sku)
  END,
  CAST(ROUND(p.unit_price * 100) AS INTEGER),
  CASE WHEN p.deleted_at IS NULL THEN 1 ELSE 0 END,
  p.created_at,
  p.updated_at
FROM products p
INNER JOIN workspaces w ON w.id = p.workspace_id
WHERE w.type = 'business';

PRAGMA foreign_keys = ON;
