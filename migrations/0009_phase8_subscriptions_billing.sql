-- =============================================================================
-- SOLVIA AI — Phase 8 Forward-Only Cloudflare D1 Migration
-- Subscriptions, Configurable SaaS Plans, Entitlements, Usage Metering,
-- Payment Provider (PayMongo adapter), Verified Webhooks, Invoices & Admin Audit.
--
-- Preserves all Phase 0–7 tables and rows. Prices are stored in INTEGER minor
-- units (PHP centavos; ₱1.00 = 100). Never stores raw card data or secrets.
-- =============================================================================

PRAGMA foreign_keys = ON;

-- -----------------------------------------------------------------------------
-- 1. subscription_plans (admin-configurable, seeded with initial proposed PHP plans)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS subscription_plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  price_minor INTEGER NOT NULL DEFAULT 0 CHECK (price_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'PHP',
  billing_interval TEXT NOT NULL DEFAULT 'monthly' CHECK (billing_interval IN ('monthly', 'annual', 'free')),
  features_json TEXT NOT NULL DEFAULT '[]',
  entitlements_json TEXT NOT NULL DEFAULT '{}',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Seed configurable initial plans (INSERT OR IGNORE keeps migrations idempotent)
INSERT OR IGNORE INTO subscription_plans (
  id, name, slug, description, price_minor, currency, billing_interval, features_json, entitlements_json, is_active, display_order
) VALUES
(
  'plan_free',
  'Free',
  'free',
  'Essential AI assistant and Personal Desk to get started.',
  0,
  'PHP',
  'free',
  '["Basic AI assistant allowance","Basic Personal Desk","Limited document processing","Basic business records","1 workspace"]',
  '{"ai_messages_monthly":30,"documents_monthly":5,"storage_mb":50,"active_automations":2,"workflow_runs_monthly":20,"business_workspaces":1,"team_members":1,"advanced_reports":false,"inventory_features":false,"advanced_crm":false,"ai_insights":false}',
  1,
  1
),
(
  'plan_personal_plus',
  'Personal Plus',
  'personal-plus',
  'Higher AI allowance, document intelligence, and personal automation.',
  19900,
  'PHP',
  'monthly',
  '["Higher AI assistant allowance","Advanced Personal Desk & budgets","More document processing","Personal AI insights","Personal workflow automation"]',
  '{"ai_messages_monthly":300,"documents_monthly":50,"storage_mb":500,"active_automations":10,"workflow_runs_monthly":200,"business_workspaces":1,"team_members":1,"advanced_reports":false,"inventory_features":false,"advanced_crm":false,"ai_insights":true}',
  1,
  2
),
(
  'plan_business_pro',
  'Business Pro',
  'business-pro',
  'Complete small-business suite: sales, expenses, inventory, CRM, and automation.',
  49900,
  'PHP',
  'monthly',
  '["Everything in Personal Plus","Sales, transactions & expenses","Inventory & multi-location stock","Suppliers & purchase orders","CRM segments & follow-ups","AI business insights & automation"]',
  '{"ai_messages_monthly":1000,"documents_monthly":200,"storage_mb":2048,"active_automations":25,"workflow_runs_monthly":1000,"business_workspaces":3,"team_members":5,"advanced_reports":true,"inventory_features":true,"advanced_crm":true,"ai_insights":true}',
  1,
  3
),
(
  'plan_business_premium',
  'Business Premium',
  'business-premium',
  'High-capacity AI, multi-workspace scaling, and advanced automation.',
  99900,
  'PHP',
  'monthly',
  '["Everything in Business Pro","High AI message & document limits","Up to 10 business workspaces","Up to 20 team seats","Unlimited workflow templates","Priority support when available"]',
  '{"ai_messages_monthly":5000,"documents_monthly":1000,"storage_mb":10240,"active_automations":100,"workflow_runs_monthly":5000,"business_workspaces":10,"team_members":20,"advanced_reports":true,"inventory_features":true,"advanced_crm":true,"ai_insights":true}',
  1,
  4
);

-- -----------------------------------------------------------------------------
-- 2. user_subscriptions
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  workspace_id TEXT REFERENCES workspaces(id) ON DELETE SET NULL,
  plan_id TEXT NOT NULL REFERENCES subscription_plans(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL DEFAULT 'none', -- 'none' | 'paymongo' | 'xendit' | 'sandbox'
  provider_subscription_id TEXT,
  status TEXT NOT NULL DEFAULT 'free' CHECK (status IN (
    'free', 'trial', 'active', 'past_due', 'cancelled', 'expired', 'pending_payment'
  )),
  current_period_start TEXT NOT NULL DEFAULT (datetime('now')),
  current_period_end TEXT,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0 CHECK (cancel_at_period_end IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_user_subs_user ON user_subscriptions(user_id, status);

-- -----------------------------------------------------------------------------
-- 3. payment_customers
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payment_customers (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  provider_customer_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pay_cust_user_prov ON payment_customers(user_id, provider);

-- -----------------------------------------------------------------------------
-- 4. payment_transactions
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payment_transactions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  subscription_id TEXT REFERENCES user_subscriptions(id) ON DELETE SET NULL,
  plan_id TEXT REFERENCES subscription_plans(id) ON DELETE SET NULL,
  provider TEXT NOT NULL,
  provider_payment_id TEXT,
  provider_checkout_id TEXT,
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'PHP',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'refunded', 'cancelled')),
  payment_method TEXT, -- 'gcash' | 'maya' | 'card' | 'dob' | 'free' | null
  paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_pay_tx_user ON payment_transactions(user_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pay_tx_prov_id ON payment_transactions(provider, provider_payment_id) WHERE provider_payment_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 5. payment_webhook_events (idempotent signature-verified log)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payment_webhook_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  processing_status TEXT NOT NULL DEFAULT 'received' CHECK (processing_status IN ('received', 'processed', 'ignored', 'failed')),
  payload_hash TEXT NOT NULL,
  error_message TEXT,
  received_at TEXT NOT NULL DEFAULT (datetime('now')),
  processed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pay_wh_event ON payment_webhook_events(provider, provider_event_id);

-- -----------------------------------------------------------------------------
-- 6. subscription_usage (idempotent backend usage metering)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS subscription_usage (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  workspace_id TEXT REFERENCES workspaces(id) ON DELETE SET NULL,
  subscription_id TEXT REFERENCES user_subscriptions(id) ON DELETE SET NULL,
  usage_type TEXT NOT NULL, -- 'ai_messages' | 'documents' | 'storage_mb' | 'workflow_runs'
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  idempotency_key TEXT,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sub_usage_idem ON subscription_usage(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sub_usage_period ON subscription_usage(user_id, usage_type, period_start, period_end);

-- -----------------------------------------------------------------------------
-- 7. billing_invoices
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS billing_invoices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  subscription_id TEXT REFERENCES user_subscriptions(id) ON DELETE SET NULL,
  provider_invoice_id TEXT,
  invoice_number TEXT NOT NULL UNIQUE,
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'PHP',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('draft', 'open', 'paid', 'void', 'uncollectible')),
  issued_at TEXT NOT NULL DEFAULT (datetime('now')),
  due_at TEXT,
  paid_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_billing_inv_user ON billing_invoices(user_id, issued_at);

-- -----------------------------------------------------------------------------
-- 8. billing_audit_logs
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS billing_audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  user_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_billing_audit_user ON billing_audit_logs(user_id, created_at);
