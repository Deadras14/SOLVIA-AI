-- =============================================================================
-- SOLVIA AI — Phase 2 Forward-Only Cloudflare D1 Migration
-- Extends existing conversations, messages, and ai_usage tables for streaming,
-- multilingual persistence, structured proposals, feedback, and cost control.
-- =============================================================================

PRAGMA foreign_keys = ON;

-- Extend conversations
ALTER TABLE conversations ADD COLUMN owner_user_id TEXT;
ALTER TABLE conversations ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived'));
ALTER TABLE conversations ADD COLUMN model_id TEXT;
ALTER TABLE conversations ADD COLUMN language TEXT NOT NULL DEFAULT 'auto' CHECK (language IN ('auto', 'en', 'fil', 'taglish'));

UPDATE conversations SET owner_user_id = user_id WHERE owner_user_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_conversations_ws_updated ON conversations(workspace_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_owner ON conversations(owner_user_id, workspace_id);

-- Extend messages
ALTER TABLE messages ADD COLUMN sender_user_id TEXT;
ALTER TABLE messages ADD COLUMN status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'streaming', 'completed', 'failed', 'cancelled'));
ALTER TABLE messages ADD COLUMN model_id TEXT;
ALTER TABLE messages ADD COLUMN input_tokens INTEGER;
ALTER TABLE messages ADD COLUMN output_tokens INTEGER;
ALTER TABLE messages ADD COLUMN error_code TEXT;
ALTER TABLE messages ADD COLUMN structured_payload TEXT;
ALTER TABLE messages ADD COLUMN feedback TEXT CHECK (feedback IS NULL OR feedback IN ('up', 'down'));
ALTER TABLE messages ADD COLUMN client_request_id TEXT;

CREATE INDEX IF NOT EXISTS idx_messages_conv_created ON messages(conversation_id, created_at ASC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_messages_conv_client_req
  ON messages(conversation_id, role, client_request_id)
  WHERE client_request_id IS NOT NULL;

-- Extend ai_usage
ALTER TABLE ai_usage ADD COLUMN conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL;
ALTER TABLE ai_usage ADD COLUMN message_id TEXT REFERENCES messages(id) ON DELETE SET NULL;
ALTER TABLE ai_usage ADD COLUMN model_id TEXT;
ALTER TABLE ai_usage ADD COLUMN request_status TEXT NOT NULL DEFAULT 'completed' CHECK (request_status IN ('completed', 'failed', 'cancelled', 'rate_limited'));
ALTER TABLE ai_usage ADD COLUMN neuron_usage REAL;
ALTER TABLE ai_usage ADD COLUMN estimated_cost REAL;
ALTER TABLE ai_usage ADD COLUMN client_request_id TEXT;

UPDATE ai_usage SET model_id = model WHERE model_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_ai_usage_user_created ON ai_usage(user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_usage_client_req
  ON ai_usage(user_id, client_request_id)
  WHERE client_request_id IS NOT NULL;
