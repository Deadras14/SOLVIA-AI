/// <reference types="@cloudflare/workers-types" />

export interface DocumentQueueMessage {
  document_id: string;
  workspace_id: string;
  owner_user_id: string;
  processing_job_id: string;
  // Backward-compatible aliases for Phase 0 tests
  documentId?: string;
  workspaceId?: string;
  userId?: string;
  r2Key?: string;
  fileName?: string;
  mimeType?: string;
  category?: string;
  enqueuedAt?: string;
}

export interface ReminderQueueMessage {
  type: "personal_reminder.deliver";
  reminderId: string;
  workspaceId: string;
  ownerUserId: string;
  occurrenceIso: string;
  enqueuedAt: string;
}

export type SolviaQueueMessage = DocumentQueueMessage | ReminderQueueMessage;

export interface Env {
  // Cloudflare Bindings
  DB: D1Database;
  R2: R2Bucket;
  AI: Ai;
  SOLVIA_CACHE: KVNamespace;
  SOLVIA_DOCUMENT_QUEUE: Queue<DocumentQueueMessage>;
  SOLVIA_REMINDER_QUEUE?: Queue<ReminderQueueMessage>;
  ASSETS?: Fetcher;

  // Non-secret config vars (wrangler.jsonc)
  APP_NAME: string;
  APP_ENV: "development" | "staging" | "production";
  APP_URL: string;
  DEFAULT_TIMEZONE: string;
  DEFAULT_CURRENCY: string;
  DEMO_MODE: string;
  AI_MODE?: "mock" | "live";
  AI_PROVIDER: string;
  AI_CHAT_MODEL?: string;
  AI_SECONDARY_MODEL?: string;
  AI_MODEL: string;
  AI_MAX_OUTPUT_TOKENS?: string;
  AI_MAX_HISTORY_MESSAGES?: string;
  AI_MAX_TOOL_CALLS?: string;
  AI_DAILY_REQUEST_LIMIT?: string;
  DOCUMENT_AI_MODE?: "mock" | "live";
  DOCUMENT_AI_MODEL?: string;
  DOCUMENT_SECONDARY_MODEL?: string;
  DOCUMENT_MAX_PAGES?: string;
  DOCUMENT_MAX_FILE_SIZE_MB?: string;
  TURNSTILE_SITE_KEY?: string;

  // Worker Secrets (wrangler secret put / .dev.vars)
  BETTER_AUTH_SECRET?: string;
  TURNSTILE_SECRET_KEY?: string;
  EMAIL_PROVIDER_API_KEY?: string;
  EMAIL_FROM?: string;
  TRUSTED_ORIGINS?: string;
  EXTERNAL_AI_API_KEY?: string;
  EXTERNAL_AI_BASE_URL?: string;
}
