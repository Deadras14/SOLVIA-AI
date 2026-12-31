-- =============================================================================
-- SOLVIA AI — Phase 1 D1 Migration
-- Application-owned tables & columns for Profiles, User Preferences,
-- Workspaces (status/archive/categories), Workspace Members, and Audit Logs.
-- Better Auth-owned tables (user, session, account, verification) remain separate.
-- =============================================================================

PRAGMA foreign_keys = ON;

-- Extend profiles with Phase 1 fields
ALTER TABLE profiles ADD COLUMN user_id TEXT;
ALTER TABLE profiles ADD COLUMN display_name TEXT NOT NULL DEFAULT '';
ALTER TABLE profiles ADD COLUMN avatar_key TEXT;
ALTER TABLE profiles ADD COLUMN country_code TEXT NOT NULL DEFAULT 'PH';
ALTER TABLE profiles ADD COLUMN language TEXT NOT NULL DEFAULT 'en';
ALTER TABLE profiles ADD COLUMN onboarding_step INTEGER NOT NULL DEFAULT 1;
ALTER TABLE profiles ADD COLUMN onboarding_draft TEXT;

UPDATE profiles SET user_id = id WHERE user_id IS NULL;
UPDATE profiles SET display_name = full_name WHERE display_name = '';
UPDATE profiles SET language = preferred_language WHERE language = 'en' AND preferred_language != 'en';

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_user_id ON profiles(user_id);

-- Extend workspaces with Phase 1 fields (status, archival, category, description)
ALTER TABLE workspaces ADD COLUMN owner_user_id TEXT;
ALTER TABLE workspaces ADD COLUMN country_code TEXT NOT NULL DEFAULT 'PH';
ALTER TABLE workspaces ADD COLUMN business_category TEXT;
ALTER TABLE workspaces ADD COLUMN description TEXT;
ALTER TABLE workspaces ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived'));
ALTER TABLE workspaces ADD COLUMN archived_at TEXT;

UPDATE workspaces SET owner_user_id = owner_id WHERE owner_user_id IS NULL;
UPDATE workspaces SET business_category = business_type WHERE business_category IS NULL AND business_type IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_workspaces_owner_status ON workspaces(owner_user_id, status);

-- Guarantee at most ONE active Personal Desk per user at the database layer
CREATE UNIQUE INDEX IF NOT EXISTS uq_one_active_personal_workspace_per_user
  ON workspaces(owner_id)
  WHERE type = 'personal' AND status = 'active' AND deleted_at IS NULL;

-- Extend workspace_members with status for future team membership foundation
ALTER TABLE workspace_members ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'invited', 'removed'));

-- New Phase 1 table: user_preferences
CREATE TABLE IF NOT EXISTS user_preferences (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES user(id) ON DELETE CASCADE,
  active_workspace_id TEXT REFERENCES workspaces(id) ON DELETE SET NULL,
  language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'fil', 'taglish')),
  currency TEXT NOT NULL DEFAULT 'PHP',
  theme TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
  timezone TEXT NOT NULL DEFAULT 'Asia/Manila',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_preferences_user_id ON user_preferences(user_id);

-- New Phase 1 table: workspace_audit_logs
CREATE TABLE IF NOT EXISTS workspace_audit_logs (
  id TEXT PRIMARY KEY,
  workspace_id TEXT REFERENCES workspaces(id) ON DELETE CASCADE,
  actor_user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_workspace_audit_logs_ws_created ON workspace_audit_logs(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_workspace_audit_logs_actor ON workspace_audit_logs(actor_user_id, created_at DESC);
