-- =============================================================================
-- SOLVIA AI — Phase 4 Forward-Only Cloudflare D1 Migration
-- Personal Life Management: Personal Desk tasks, reminders (+ delivery
-- architecture), expenses (integer minor currency units), budgets with
-- per-category limits, calendar activities, AI action proposals awaiting
-- explicit user approval, and persisted daily/weekly insights.
--
-- All tables are workspace-scoped and owner-scoped. No existing Phase 0–3
-- table other than personal_expenses (rebuilt to add minor-unit money columns)
-- is modified.
-- =============================================================================

PRAGMA foreign_keys = ON;

-- -----------------------------------------------------------------------------
-- 1. personal_tasks
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS personal_tasks (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  owner_user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  description TEXT,
  category TEXT NOT NULL DEFAULT 'Other',
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed', 'archived')),
  due_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_personal_tasks_ws_due ON personal_tasks(workspace_id, due_at);
CREATE INDEX IF NOT EXISTS idx_personal_tasks_ws_status ON personal_tasks(workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_personal_tasks_owner ON personal_tasks(owner_user_id, workspace_id);

-- -----------------------------------------------------------------------------
-- 2. personal_reminders
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS personal_reminders (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  owner_user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  description TEXT,
  remind_at TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Manila',
  repeat_rule TEXT NOT NULL DEFAULT '{"frequency":"none"}',
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'paused')),
  document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  completed_at TEXT,
  last_notified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_personal_reminders_ws_time ON personal_reminders(workspace_id, remind_at);
CREATE INDEX IF NOT EXISTS idx_personal_reminders_due ON personal_reminders(status, remind_at);
CREATE INDEX IF NOT EXISTS idx_personal_reminders_owner ON personal_reminders(owner_user_id, workspace_id);

-- -----------------------------------------------------------------------------
-- 3. personal_reminder_preferences (notification channel preferences)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS personal_reminder_preferences (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  owner_user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  in_app_enabled INTEGER NOT NULL DEFAULT 1,
  browser_enabled INTEGER NOT NULL DEFAULT 0,
  email_enabled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (workspace_id, owner_user_id)
);

-- -----------------------------------------------------------------------------
-- 4. personal_reminder_deliveries (honest per-channel delivery ledger)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS personal_reminder_deliveries (
  id TEXT PRIMARY KEY,
  reminder_id TEXT NOT NULL REFERENCES personal_reminders(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  owner_user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('in_app', 'browser', 'email')),
  scheduled_for TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed', 'skipped')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (reminder_id, scheduled_for, channel)
);
CREATE INDEX IF NOT EXISTS idx_reminder_deliveries_owner_status
  ON personal_reminder_deliveries(owner_user_id, workspace_id, status, sent_at);

-- -----------------------------------------------------------------------------
-- 5. personal_expenses (rebuilt with integer minor currency units)
--    Legacy Phase 0 rows are preserved and converted: amount -> amount_minor.
-- -----------------------------------------------------------------------------
PRAGMA foreign_keys = OFF;

CREATE TABLE IF NOT EXISTS personal_expenses_v4 (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  owner_user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  description TEXT NOT NULL CHECK (length(trim(description)) > 0),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL DEFAULT 'PHP',
  category TEXT NOT NULL DEFAULT 'Other',
  payment_method TEXT NOT NULL DEFAULT 'other',
  transaction_date TEXT NOT NULL,
  document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

INSERT INTO personal_expenses_v4 (
  id, workspace_id, owner_user_id, description, amount_minor, currency, category,
  payment_method, transaction_date, document_id, notes, created_at, updated_at, deleted_at
)
SELECT
  id,
  workspace_id,
  created_by,
  description,
  CAST(ROUND(amount * 100) AS INTEGER),
  'PHP',
  CASE category
    WHEN 'Transport' THEN 'Transportation'
    WHEN 'Dining' THEN 'Food'
    WHEN 'Health' THEN 'Healthcare'
    WHEN 'Everyday Living' THEN 'Other'
    ELSE category
  END,
  'other',
  expense_date,
  NULL,
  notes,
  created_at,
  updated_at,
  deleted_at
FROM personal_expenses
WHERE CAST(ROUND(amount * 100) AS INTEGER) > 0;

DROP TABLE personal_expenses;
ALTER TABLE personal_expenses_v4 RENAME TO personal_expenses;

CREATE INDEX IF NOT EXISTS idx_personal_expenses_workspace_date
  ON personal_expenses(workspace_id, transaction_date DESC);
CREATE INDEX IF NOT EXISTS idx_personal_expenses_ws_category
  ON personal_expenses(workspace_id, category);
CREATE INDEX IF NOT EXISTS idx_personal_expenses_owner
  ON personal_expenses(owner_user_id, workspace_id, transaction_date DESC);
CREATE INDEX IF NOT EXISTS idx_personal_expenses_document
  ON personal_expenses(document_id);

PRAGMA foreign_keys = ON;

-- -----------------------------------------------------------------------------
-- 6. personal_budgets
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS personal_budgets (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  owner_user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  total_limit_minor INTEGER NOT NULL CHECK (total_limit_minor > 0),
  currency TEXT NOT NULL DEFAULT 'PHP',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (period_end >= period_start)
);
CREATE INDEX IF NOT EXISTS idx_personal_budgets_ws_period
  ON personal_budgets(workspace_id, period_start, period_end);
CREATE INDEX IF NOT EXISTS idx_personal_budgets_owner
  ON personal_budgets(owner_user_id, workspace_id);

-- -----------------------------------------------------------------------------
-- 7. personal_budget_categories
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS personal_budget_categories (
  id TEXT PRIMARY KEY,
  budget_id TEXT NOT NULL REFERENCES personal_budgets(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  limit_minor INTEGER NOT NULL CHECK (limit_minor >= 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (budget_id, category)
);
CREATE INDEX IF NOT EXISTS idx_budget_categories_budget ON personal_budget_categories(budget_id);
CREATE INDEX IF NOT EXISTS idx_budget_categories_ws ON personal_budget_categories(workspace_id);

-- -----------------------------------------------------------------------------
-- 8. personal_activities (calendar entries created by the user)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS personal_activities (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  owner_user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  description TEXT,
  category TEXT NOT NULL DEFAULT 'Personal',
  location TEXT,
  starts_at TEXT NOT NULL,
  ends_at TEXT,
  all_day INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_personal_activities_ws_starts
  ON personal_activities(workspace_id, starts_at);
CREATE INDEX IF NOT EXISTS idx_personal_activities_owner
  ON personal_activities(owner_user_id, workspace_id, starts_at);

-- -----------------------------------------------------------------------------
-- 9. assistant_action_proposals (pending AI actions; never auto-executed)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS assistant_action_proposals (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  owner_user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  tool_name TEXT NOT NULL CHECK (tool_name IN ('create_personal_task', 'create_personal_expense', 'create_personal_reminder')),
  payload_json TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'fil', 'taglish')),
  source TEXT NOT NULL DEFAULT 'natural_language' CHECK (source IN ('natural_language', 'document', 'assistant')),
  source_document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'cancelled', 'failed')),
  result_resource_id TEXT,
  error_message TEXT,
  resolved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_action_proposals_ws_status
  ON assistant_action_proposals(workspace_id, owner_user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_action_proposals_doc
  ON assistant_action_proposals(source_document_id);

-- -----------------------------------------------------------------------------
-- 10. personal_insights (persisted daily/weekly summaries, generated on demand)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS personal_insights (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  owner_user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('daily', 'weekly')),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'fil', 'taglish')),
  snapshot_json TEXT NOT NULL,
  summary_text TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'demo',
  model TEXT NOT NULL DEFAULT 'solvia-deterministic-v1',
  is_demo INTEGER NOT NULL DEFAULT 1,
  generation_count INTEGER NOT NULL DEFAULT 1,
  generated_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (workspace_id, owner_user_id, kind, period_start, period_end, language)
);
CREATE INDEX IF NOT EXISTS idx_personal_insights_ws_kind
  ON personal_insights(workspace_id, owner_user_id, kind, period_end DESC);
