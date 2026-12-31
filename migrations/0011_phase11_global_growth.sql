-- =============================================================================
-- SOLVIA AI — Phase 11 Forward-Only Cloudflare D1 Migration
-- Global Markets, Multi-Currency Localized Pricing, User Locale Preferences,
-- Referral Program (fraud & self-referral guards), Marketing Consents,
-- Customer Support Tickets & Messages, and Blog CMS.
--
-- Preserves all Phase 0–10 tables and rows.
-- =============================================================================

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS country_configurations (
  id TEXT PRIMARY KEY,
  country_code TEXT NOT NULL UNIQUE,
  country_name TEXT NOT NULL,
  default_language TEXT NOT NULL DEFAULT 'en',
  default_currency TEXT NOT NULL DEFAULT 'PHP',
  default_timezone TEXT NOT NULL DEFAULT 'Asia/Manila',
  supported_languages_json TEXT NOT NULL DEFAULT '["en"]',
  supported_currencies_json TEXT NOT NULL DEFAULT '["PHP"]',
  payment_methods_json TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1))
);

-- Philippines is active (initial launch market); other markets are pre-configured (inactive until legal/payment verified)
INSERT OR IGNORE INTO country_configurations (
  id, country_code, country_name, default_language, default_currency, default_timezone, supported_languages_json, supported_currencies_json, payment_methods_json, is_active
) VALUES
('cc_ph', 'PH', 'Philippines', 'en', 'PHP', 'Asia/Manila', '["en","fil"]', '["PHP"]', '["gcash","paymaya","card"]', 1),
('cc_us', 'US', 'United States', 'en', 'USD', 'America/New_York', '["en"]', '["USD"]', '[]', 0),
('cc_gb', 'GB', 'United Kingdom', 'en', 'GBP', 'Europe/London', '["en"]', '["GBP"]', '[]', 0),
('cc_ca', 'CA', 'Canada', 'en', 'CAD', 'America/Toronto', '["en","fr"]', '["CAD"]', '[]', 0),
('cc_au', 'AU', 'Australia', 'en', 'AUD', 'Australia/Sydney', '["en"]', '["AUD"]', '[]', 0),
('cc_sg', 'SG', 'Singapore', 'en', 'SGD', 'Asia/Singapore', '["en"]', '["SGD"]', '[]', 0),
('cc_my', 'MY', 'Malaysia', 'en', 'MYR', 'Asia/Kuala_Lumpur', '["en","ms"]', '["MYR"]', '[]', 0),
('cc_jp', 'JP', 'Japan', 'ja', 'JPY', 'Asia/Tokyo', '["ja","en"]', '["JPY"]', '[]', 0),
('cc_kr', 'KR', 'South Korea', 'ko', 'KRW', 'Asia/Seoul', '["ko","en"]', '["KRW"]', '[]', 0);

CREATE TABLE IF NOT EXISTS localized_pricing (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES subscription_plans(id) ON DELETE CASCADE,
  country_code TEXT NOT NULL,
  currency TEXT NOT NULL,
  price_minor INTEGER NOT NULL CHECK (price_minor >= 0),
  billing_interval TEXT NOT NULL DEFAULT 'monthly',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_localized_price ON localized_pricing(plan_id, country_code, currency, billing_interval);

INSERT OR IGNORE INTO localized_pricing (id, plan_id, country_code, currency, price_minor, billing_interval, is_active) VALUES
('lp_ph_free', 'plan_free', 'PH', 'PHP', 0, 'free', 1),
('lp_ph_plus', 'plan_personal_plus', 'PH', 'PHP', 19900, 'monthly', 1),
('lp_ph_pro', 'plan_business_pro', 'PH', 'PHP', 49900, 'monthly', 1),
('lp_ph_prem', 'plan_business_premium', 'PH', 'PHP', 99900, 'monthly', 1),
('lp_us_plus', 'plan_personal_plus', 'US', 'USD', 500, 'monthly', 0),
('lp_us_pro', 'plan_business_pro', 'US', 'USD', 1200, 'monthly', 0),
('lp_jp_plus', 'plan_personal_plus', 'JP', 'JPY', 700, 'monthly', 0);

CREATE TABLE IF NOT EXISTS user_locale_preferences (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
  country_code TEXT NOT NULL DEFAULT 'PH',
  language TEXT NOT NULL DEFAULT 'en',
  currency TEXT NOT NULL DEFAULT 'PHP',
  timezone TEXT NOT NULL DEFAULT 'Asia/Manila',
  date_format TEXT NOT NULL DEFAULT 'YYYY-MM-DD',
  number_format TEXT NOT NULL DEFAULT 'en-PH',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS referral_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
  referral_code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS referrals (
  id TEXT PRIMARY KEY,
  referral_code_id TEXT NOT NULL REFERENCES referral_codes(id) ON DELETE CASCADE,
  referred_user_id TEXT NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'attributed' CHECK (status IN ('attributed', 'qualified', 'rewarded', 'rejected')),
  attributed_at TEXT NOT NULL DEFAULT (datetime('now')),
  qualified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS referral_rewards (
  id TEXT PRIMARY KEY,
  referral_id TEXT NOT NULL REFERENCES referrals(id) ON DELETE CASCADE,
  reward_type TEXT NOT NULL, -- 'ai_usage_bonus' | 'trial_extension' | 'credit'
  reward_value_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  approved_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  approved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS marketing_consents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'in_app', 'sms')),
  consent_status TEXT NOT NULL DEFAULT 'opted_out' CHECK (consent_status IN ('opted_in', 'opted_out')),
  consent_source TEXT NOT NULL DEFAULT 'settings',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mkt_consent ON marketing_consents(user_id, channel);

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  workspace_id TEXT REFERENCES workspaces(id) ON DELETE SET NULL,
  subject TEXT NOT NULL CHECK (length(trim(subject)) > 0),
  description TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting_for_user', 'resolved', 'closed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS support_ticket_messages (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS blog_articles (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  summary TEXT NOT NULL,
  content TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en',
  category TEXT NOT NULL DEFAULT 'guides',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  author_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  published_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO blog_articles (id, title, slug, summary, content, language, category, status, published_at)
VALUES (
  'blog_welcome_ph',
  'Organizing Your Small Business in the Philippines with SOLVIA AI',
  'organizing-small-business-philippines',
  'A practical guide to separating personal finances from business sales, tracking inventory, and using AI safely.',
  'Keeping personal and business records separate is one of the simplest habits for clarity. Inside SOLVIA AI, Personal Desk and Business Desk stay isolated while sharing one intelligent assistant. Every AI-proposed record requires your explicit confirmation before saving.',
  'en',
  'guides',
  'published',
  datetime('now')
);
