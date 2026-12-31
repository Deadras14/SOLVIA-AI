-- =============================================================================
-- SOLVIA AI — Phase 7 Forward-Only Cloudflare D1 Migration
-- AI Insights, Recommendations, Visual Automation Workflows, Execution History,
-- Approval Center, Templates, Schedules, AI Reports & In-App Notifications.
--
-- Preserves all Phase 0–6 tables and rows. Every record is workspace-scoped.
-- =============================================================================

PRAGMA foreign_keys = ON;

-- -----------------------------------------------------------------------------
-- 1. ai_insights (Personal & Business grounded insights)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_insights (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  category TEXT NOT NULL, -- 'personal' | 'business' | 'inventory' | 'finance' | 'tasks' | 'crm'
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'informational' CHECK (priority IN ('critical', 'high', 'medium', 'low', 'informational')),
  evidence_json TEXT NOT NULL DEFAULT '{}',
  date_range_start TEXT,
  date_range_end TEXT,
  recommendation_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'dismissed', 'resolved')),
  generated_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ai_insights_ws ON ai_insights(workspace_id, status, generated_at);

-- -----------------------------------------------------------------------------
-- 2. ai_recommendations
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_recommendations (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  insight_id TEXT REFERENCES ai_insights(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  action_type TEXT NOT NULL,
  proposed_action_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'dismissed', 'saved')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ai_recs_ws ON ai_recommendations(workspace_id, status);

-- -----------------------------------------------------------------------------
-- 3. automation_workflows
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS automation_workflows (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description TEXT,
  trigger_type TEXT NOT NULL,
  trigger_config_json TEXT NOT NULL DEFAULT '{}',
  condition_config_json TEXT NOT NULL DEFAULT '{"logic":"AND","conditions":[]}',
  action_config_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused', 'disabled')),
  created_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_auto_wf_ws ON automation_workflows(workspace_id, status);

-- -----------------------------------------------------------------------------
-- 4. automation_executions
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS automation_executions (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  workflow_id TEXT NOT NULL REFERENCES automation_workflows(id) ON DELETE CASCADE,
  trigger_event_id TEXT,
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN (
    'queued', 'running', 'awaiting_approval', 'completed', 'failed', 'cancelled', 'skipped'
  )),
  started_at TEXT,
  completed_at TEXT,
  error_code TEXT,
  error_message TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_auto_exec_idem ON automation_executions(workspace_id, idempotency_key);
CREATE INDEX IF NOT EXISTS idx_auto_exec_wf ON automation_executions(workspace_id, workflow_id, created_at);

-- -----------------------------------------------------------------------------
-- 5. automation_action_executions
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS automation_action_executions (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  execution_id TEXT NOT NULL REFERENCES automation_executions(id) ON DELETE CASCADE,
  action_type TEXT NOT NULL,
  action_config_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'awaiting_approval', 'completed', 'failed', 'cancelled', 'skipped')),
  result_json TEXT NOT NULL DEFAULT '{}',
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_auto_act_exec ON automation_action_executions(execution_id);

-- -----------------------------------------------------------------------------
-- 6. ai_action_approvals (Approval Center)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_action_approvals (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  execution_id TEXT REFERENCES automation_executions(id) ON DELETE SET NULL,
  action_execution_id TEXT REFERENCES automation_action_executions(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  action_type TEXT NOT NULL,
  proposed_action_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
  requested_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  reviewed_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  reviewed_at TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ai_approvals_ws ON ai_action_approvals(workspace_id, status, created_at);

-- -----------------------------------------------------------------------------
-- 7. automation_schedules (Cron-backed schedules)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS automation_schedules (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  workflow_id TEXT NOT NULL REFERENCES automation_workflows(id) ON DELETE CASCADE,
  schedule_type TEXT NOT NULL CHECK (schedule_type IN ('daily', 'weekly', 'monthly', 'once')),
  schedule_config_json TEXT NOT NULL DEFAULT '{}',
  timezone TEXT NOT NULL DEFAULT 'Asia/Manila',
  next_run_at TEXT,
  last_run_at TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_auto_sched_ws ON automation_schedules(workspace_id, is_active, next_run_at);

-- -----------------------------------------------------------------------------
-- 8. ai_generated_reports
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_generated_reports (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  report_type TEXT NOT NULL,
  title TEXT NOT NULL,
  parameters_json TEXT NOT NULL DEFAULT '{}',
  metrics_json TEXT NOT NULL DEFAULT '{}',
  narrative TEXT NOT NULL,
  generated_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ai_reports_ws ON ai_generated_reports(workspace_id, created_at);

-- -----------------------------------------------------------------------------
-- 9. in_app_notifications
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS in_app_notifications (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT 'general',
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  link_path TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_notif_user ON in_app_notifications(workspace_id, user_id, is_read, created_at);
