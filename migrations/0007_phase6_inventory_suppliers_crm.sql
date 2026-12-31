-- =============================================================================
-- SOLVIA AI — Phase 6 Forward-Only Cloudflare D1 Migration
-- Inventory, Stock Management, Suppliers, Purchase Orders & Advanced CRM.
--
-- Preserves all Phase 0–5 tables and rows. Adds workspace-scoped inventory,
-- multi-location balances, auditable stock movement ledger, product batches,
-- alerts, suppliers, purchase orders & receiving, customer tags & follow-ups.
--
-- Money is stored as INTEGER minor units (PHP centavos).
-- Quantities support safe decimal precision for measured units (kg, g, L, mL).
-- =============================================================================

PRAGMA foreign_keys = ON;

-- -----------------------------------------------------------------------------
-- 1. Extend business_products with optional inventory tracking metadata
-- -----------------------------------------------------------------------------
ALTER TABLE business_products ADD COLUMN track_inventory INTEGER NOT NULL DEFAULT 0 CHECK (track_inventory IN (0, 1));
ALTER TABLE business_products ADD COLUMN unit_of_measure TEXT NOT NULL DEFAULT 'pieces';
ALTER TABLE business_products ADD COLUMN min_stock_level REAL NOT NULL DEFAULT 5 CHECK (min_stock_level >= 0);
ALTER TABLE business_products ADD COLUMN reorder_quantity REAL NOT NULL DEFAULT 10 CHECK (reorder_quantity >= 0);
ALTER TABLE business_products ADD COLUMN cost_per_unit_minor INTEGER NOT NULL DEFAULT 0 CHECK (cost_per_unit_minor >= 0);
ALTER TABLE business_products ADD COLUMN barcode TEXT;
ALTER TABLE business_products ADD COLUMN default_supplier_id TEXT;

CREATE INDEX IF NOT EXISTS idx_biz_products_ws_track ON business_products(workspace_id, track_inventory, is_active);

-- -----------------------------------------------------------------------------
-- 2. business_inventory_settings (per business workspace)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS business_inventory_settings (
  workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  costing_method TEXT NOT NULL DEFAULT 'weighted_average' CHECK (costing_method IN ('weighted_average')),
  allow_backorders INTEGER NOT NULL DEFAULT 0 CHECK (allow_backorders IN (0, 1)),
  default_location_id TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- -----------------------------------------------------------------------------
-- 3. business_inventory_locations
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS business_inventory_locations (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description TEXT,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_biz_inv_loc_ws ON business_inventory_locations(workspace_id, is_active);

-- -----------------------------------------------------------------------------
-- 4. business_inventory_balances (current stock per product + location)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS business_inventory_balances (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES business_products(id) ON DELETE CASCADE,
  location_id TEXT NOT NULL REFERENCES business_inventory_locations(id) ON DELETE CASCADE,
  quantity REAL NOT NULL DEFAULT 0,
  average_cost_minor INTEGER NOT NULL DEFAULT 0 CHECK (average_cost_minor >= 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_biz_inv_bal ON business_inventory_balances(workspace_id, product_id, location_id);
CREATE INDEX IF NOT EXISTS idx_biz_inv_bal_prod ON business_inventory_balances(workspace_id, product_id);
CREATE INDEX IF NOT EXISTS idx_biz_inv_bal_loc ON business_inventory_balances(workspace_id, location_id);

-- -----------------------------------------------------------------------------
-- 5. business_stock_movements (immutable auditable ledger)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS business_stock_movements (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES business_products(id) ON DELETE CASCADE,
  location_id TEXT NOT NULL REFERENCES business_inventory_locations(id) ON DELETE CASCADE,
  movement_type TEXT NOT NULL CHECK (movement_type IN (
    'opening_stock',
    'stock_received',
    'sale_deduction',
    'customer_return',
    'supplier_return',
    'manual_adjustment',
    'damaged_stock',
    'expired_stock',
    'transfer_in',
    'transfer_out'
  )),
  quantity_delta REAL NOT NULL,
  previous_quantity REAL NOT NULL,
  new_quantity REAL NOT NULL,
  unit_cost_minor INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_minor >= 0),
  reference_type TEXT,
  reference_id TEXT,
  reason TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_biz_stock_mov_ws ON business_stock_movements(workspace_id, created_at);
CREATE INDEX IF NOT EXISTS idx_biz_stock_mov_prod ON business_stock_movements(workspace_id, product_id, created_at);
CREATE INDEX IF NOT EXISTS idx_biz_stock_mov_loc ON business_stock_movements(workspace_id, location_id, created_at);
CREATE INDEX IF NOT EXISTS idx_biz_stock_mov_ref ON business_stock_movements(workspace_id, reference_type, reference_id);

-- -----------------------------------------------------------------------------
-- 6. business_product_batches (optional expiry & batch tracking)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS business_product_batches (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES business_products(id) ON DELETE CASCADE,
  location_id TEXT NOT NULL REFERENCES business_inventory_locations(id) ON DELETE CASCADE,
  batch_reference TEXT NOT NULL,
  quantity REAL NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  expiry_date TEXT,
  received_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_biz_batches_ws ON business_product_batches(workspace_id, expiry_date);
CREATE INDEX IF NOT EXISTS idx_biz_batches_prod ON business_product_batches(workspace_id, product_id);

-- -----------------------------------------------------------------------------
-- 7. business_inventory_alerts
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS business_inventory_alerts (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  product_id TEXT REFERENCES business_products(id) ON DELETE CASCADE,
  location_id TEXT REFERENCES business_inventory_locations(id) ON DELETE SET NULL,
  alert_type TEXT NOT NULL CHECK (alert_type IN (
    'low_stock',
    'out_of_stock',
    'expiring',
    'expired',
    'unusual_adjustment'
  )),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_biz_alerts_ws ON business_inventory_alerts(workspace_id, is_read, created_at);

-- -----------------------------------------------------------------------------
-- 8. business_suppliers
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS business_suppliers (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  contact_person TEXT,
  phone TEXT,
  email TEXT,
  address TEXT,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_biz_suppliers_ws ON business_suppliers(workspace_id, is_active);

-- -----------------------------------------------------------------------------
-- 9. business_purchase_orders & items
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS business_purchase_orders (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  supplier_id TEXT NOT NULL REFERENCES business_suppliers(id) ON DELETE RESTRICT,
  purchase_reference TEXT NOT NULL CHECK (length(trim(purchase_reference)) > 0),
  order_date TEXT NOT NULL CHECK (length(order_date) = 10),
  expected_delivery_date TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ordered', 'partially_received', 'received', 'cancelled')),
  subtotal_minor INTEGER NOT NULL DEFAULT 0 CHECK (subtotal_minor >= 0),
  additional_cost_minor INTEGER NOT NULL DEFAULT 0 CHECK (additional_cost_minor >= 0),
  total_minor INTEGER NOT NULL DEFAULT 0 CHECK (total_minor >= 0),
  notes TEXT,
  created_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_biz_po_ref ON business_purchase_orders(workspace_id, purchase_reference);
CREATE INDEX IF NOT EXISTS idx_biz_po_ws ON business_purchase_orders(workspace_id, status, order_date);

CREATE TABLE IF NOT EXISTS business_purchase_order_items (
  id TEXT PRIMARY KEY,
  purchase_order_id TEXT NOT NULL REFERENCES business_purchase_orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES business_products(id) ON DELETE RESTRICT,
  ordered_quantity REAL NOT NULL CHECK (ordered_quantity > 0),
  received_quantity REAL NOT NULL DEFAULT 0 CHECK (received_quantity >= 0),
  unit_cost_minor INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_minor >= 0),
  line_total_minor INTEGER NOT NULL DEFAULT 0 CHECK (line_total_minor >= 0)
);
CREATE INDEX IF NOT EXISTS idx_biz_po_items_po ON business_purchase_order_items(purchase_order_id);

-- -----------------------------------------------------------------------------
-- 10. business_purchase_receipts & items
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS business_purchase_receipts (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  purchase_order_id TEXT NOT NULL REFERENCES business_purchase_orders(id) ON DELETE CASCADE,
  location_id TEXT NOT NULL REFERENCES business_inventory_locations(id) ON DELETE RESTRICT,
  receipt_reference TEXT NOT NULL,
  received_date TEXT NOT NULL CHECK (length(received_date) = 10),
  received_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_biz_po_rcpt_po ON business_purchase_receipts(purchase_order_id);

CREATE TABLE IF NOT EXISTS business_purchase_receipt_items (
  id TEXT PRIMARY KEY,
  receipt_id TEXT NOT NULL REFERENCES business_purchase_receipts(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES business_products(id) ON DELETE RESTRICT,
  received_quantity REAL NOT NULL CHECK (received_quantity >= 0),
  accepted_quantity REAL NOT NULL CHECK (accepted_quantity >= 0),
  damaged_quantity REAL NOT NULL DEFAULT 0 CHECK (damaged_quantity >= 0),
  unit_cost_minor INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_minor >= 0)
);
CREATE INDEX IF NOT EXISTS idx_biz_po_rcpt_items_rcpt ON business_purchase_receipt_items(receipt_id);

-- -----------------------------------------------------------------------------
-- 11. Advanced CRM: customer tags, assignments & follow-ups
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS business_customer_tags (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_biz_cust_tags_ws_name ON business_customer_tags(workspace_id, name);

CREATE TABLE IF NOT EXISTS business_customer_tag_assignments (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES business_customers(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES business_customer_tags(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_biz_cust_tag_assign ON business_customer_tag_assignments(workspace_id, customer_id, tag_id);

CREATE TABLE IF NOT EXISTS business_customer_followups (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES business_customers(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  purpose TEXT NOT NULL DEFAULT 'general' CHECK (purpose IN (
    'satisfaction',
    'product_inquiry',
    'service_inquiry',
    'reorder_reminder',
    'general'
  )),
  due_date TEXT NOT NULL CHECK (length(due_date) = 10),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'cancelled')),
  notes TEXT,
  created_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_biz_cust_followups_ws ON business_customer_followups(workspace_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_biz_cust_followups_cust ON business_customer_followups(workspace_id, customer_id);
