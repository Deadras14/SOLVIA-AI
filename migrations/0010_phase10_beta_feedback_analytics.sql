-- =============================================================================
-- SOLVIA AI — Phase 10 Forward-Only Cloudflare D1 Migration
-- Pilot Launch, Beta Invitations (hashed tokens), Product Tours, User Feedback,
-- Bug Reports, Feature Requests & Voting, Privacy-Conscious Analytics,
-- Release Notes & In-App Announcements.
--
-- Preserves all Phase 0–9 tables and rows.
-- =============================================================================

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS beta_invitations (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'expired', 'revoked')),
  expires_at TEXT NOT NULL,
  redeemed_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  redeemed_at TEXT,
  created_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_beta_inv_email ON beta_invitations(email, status);

CREATE TABLE IF NOT EXISTS beta_participants (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'removed')),
  joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  removed_at TEXT
);

CREATE TABLE IF NOT EXISTS user_product_tours (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  tour_name TEXT NOT NULL,
  completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
  completed_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_tour ON user_product_tours(user_id, tour_name);

CREATE TABLE IF NOT EXISTS user_feedback (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  workspace_id TEXT REFERENCES workspaces(id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK (category IN ('general', 'bug', 'feature_request', 'usability', 'performance', 'other')),
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  description TEXT NOT NULL CHECK (length(trim(description)) > 0),
  page_or_feature TEXT,
  repro_steps TEXT,
  expected_behavior TEXT,
  actual_behavior TEXT,
  app_version TEXT,
  request_id TEXT,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'under_review', 'planned', 'in_progress', 'resolved', 'declined')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_feedback_user ON user_feedback(user_id, created_at);

CREATE TABLE IF NOT EXISTS feature_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  description TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  status TEXT NOT NULL DEFAULT 'under_consideration' CHECK (status IN ('under_consideration', 'planned', 'in_development', 'released', 'not_planned')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS feature_request_votes (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES feature_requests(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_feat_vote ON feature_request_votes(request_id, user_id);

CREATE TABLE IF NOT EXISTS product_analytics_events (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  workspace_id TEXT REFERENCES workspaces(id) ON DELETE SET NULL,
  event_name TEXT NOT NULL,
  properties_json TEXT NOT NULL DEFAULT '{}',
  session_identifier TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_analytics_event_time ON product_analytics_events(event_name, created_at);

CREATE TABLE IF NOT EXISTS application_releases (
  id TEXT PRIMARY KEY,
  version TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  release_notes TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'development',
  published_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO application_releases (id, version, title, release_notes, environment)
VALUES (
  'rel_0_10_0',
  '0.10.0-beta',
  'SOLVIA AI Pilot Beta Release',
  'Includes Phases 0–10: Personal Desk, Business Desk, Document Intelligence (R2), Inventory & CRM, AI Insights & Automation, PayMongo-ready Billing, Security Hardening, and Beta Feedback Center.',
  'development'
);

CREATE TABLE IF NOT EXISTS in_app_announcements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  target_audience TEXT NOT NULL DEFAULT 'all_beta' CHECK (target_audience IN ('all_beta', 'personal', 'business', 'paid')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  published_at TEXT,
  created_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
