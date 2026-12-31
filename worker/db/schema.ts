import { integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

// =============================================================================
// Better Auth Core Tables (SQLite / Cloudflare D1)
// =============================================================================
export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
  image: text("image"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
});

export const session = sqliteTable("session", {
  id: text("id").primaryKey(),
  expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const account = sqliteTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: integer("access_token_expires_at", { mode: "timestamp" }),
  refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "timestamp" }),
  scope: text("scope"),
  password: text("password"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
});

export const verification = sqliteTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp" }),
  updatedAt: integer("updated_at", { mode: "timestamp" }),
});

// =============================================================================
// SOLVIA AI Domain Tables (16 Tables)
// =============================================================================
export const profiles = sqliteTable("profiles", {
  id: text("id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  userId: text("user_id"),
  email: text("email").notNull().unique(),
  fullName: text("full_name").notNull().default(""),
  displayName: text("display_name").notNull().default(""),
  avatarKey: text("avatar_key"),
  preferredLanguage: text("preferred_language").notNull().default("en"),
  language: text("language").notNull().default("en"),
  country: text("country").notNull().default("Philippines"),
  countryCode: text("country_code").notNull().default("PH"),
  timezone: text("timezone").notNull().default("Asia/Manila"),
  currency: text("currency").notNull().default("PHP"),
  onboardingCompleted: integer("onboarding_completed", { mode: "boolean" })
    .notNull()
    .default(false),
  onboardingStep: integer("onboarding_step").notNull().default(1),
  onboardingDraft: text("onboarding_draft"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const workspaces = sqliteTable("workspaces", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  ownerUserId: text("owner_user_id"),
  name: text("name").notNull(),
  type: text("type").notNull(), // 'personal' | 'business'
  businessType: text("business_type"),
  businessCategory: text("business_category"),
  description: text("description"),
  countryCode: text("country_code").notNull().default("PH"),
  currency: text("currency").notNull().default("PHP"),
  preferredLanguage: text("preferred_language").notNull().default("en"),
  status: text("status").notNull().default("active"), // 'active' | 'archived'
  archivedAt: text("archived_at"),
  deletedAt: text("deleted_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const workspaceMembers = sqliteTable(
  "workspace_members",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("owner"), // 'owner' | 'admin' | 'member'
    status: text("status").notNull().default("active"), // 'active' | 'invited' | 'removed'
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [uniqueIndex("uq_workspace_member").on(table.workspaceId, table.userId)]
);

export const userPreferences = sqliteTable("user_preferences", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .unique()
    .references(() => user.id, { onDelete: "cascade" }),
  activeWorkspaceId: text("active_workspace_id").references(() => workspaces.id, {
    onDelete: "set null",
  }),
  language: text("language").notNull().default("en"),
  currency: text("currency").notNull().default("PHP"),
  theme: text("theme").notNull().default("system"),
  timezone: text("timezone").notNull().default("Asia/Manila"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const workspaceAuditLogs = sqliteTable("workspace_audit_logs", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").references(() => workspaces.id, {
    onDelete: "cascade",
  }),
  actorUserId: text("actor_user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  action: text("action").notNull(),
  resourceType: text("resource_type").notNull(),
  resourceId: text("resource_id"),
  metadata: text("metadata").notNull().default("{}"),
  createdAt: text("created_at").notNull(),
});

export const conversations = sqliteTable("conversations", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  ownerUserId: text("owner_user_id"),
  title: text("title").notNull().default("New Conversation"),
  status: text("status").notNull().default("active"),
  modelId: text("model_id"),
  language: text("language").notNull().default("auto"),
  deletedAt: text("deleted_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const messages = sqliteTable("messages", {
  id: text("id").primaryKey(),
  conversationId: text("conversation_id")
    .notNull()
    .references(() => conversations.id, { onDelete: "cascade" }),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  senderUserId: text("sender_user_id"),
  role: text("role").notNull(),
  content: text("content").notNull(),
  language: text("language").notNull().default("en"),
  status: text("status").notNull().default("completed"),
  modelId: text("model_id"),
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  errorCode: text("error_code"),
  structuredPayload: text("structured_payload"),
  feedback: text("feedback"),
  clientRequestId: text("client_request_id"),
  proposedAction: text("proposed_action"),
  actionStatus: text("action_status"),
  isDemoResponse: integer("is_demo_response", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const documents = sqliteTable("documents", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  uploadedBy: text("uploaded_by")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  ownerUserId: text("owner_user_id"),
  fileName: text("file_name").notNull(),
  originalFilename: text("original_filename"),
  r2Key: text("r2_key").notNull().unique(),
  storageKey: text("storage_key"),
  mimeType: text("mime_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  fileSize: integer("file_size"),
  checksum: text("checksum"),
  category: text("category").notNull().default("other"),
  documentType: text("document_type").notNull().default("general_document"),
  processingStatus: text("processing_status").notNull().default("queued"),
  pageCount: integer("page_count").notNull().default(1),
  language: text("language").notNull().default("en"),
  extractedSummary: text("extracted_summary"),
  extractedFields: text("extracted_fields"),
  isDemoExtraction: integer("is_demo_extraction", { mode: "boolean" })
    .notNull()
    .default(true),
  sensitiveWarning: text("sensitive_warning"),
  uploadedAt: text("uploaded_at"),
  deletedAt: text("deleted_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const documentPages = sqliteTable(
  "document_pages",
  {
    id: text("id").primaryKey(),
    documentId: text("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    pageNumber: integer("page_number").notNull(),
    extractedText: text("extracted_text"),
    pageImageKey: text("page_image_key"),
    extractionStatus: text("extraction_status").notNull().default("pending"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [uniqueIndex("uq_doc_page").on(table.documentId, table.pageNumber)]
);

export const documentExtractions = sqliteTable(
  "document_extractions",
  {
    id: text("id").primaryKey(),
    documentId: text("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    extractionVersion: integer("extraction_version").notNull().default(1),
    extractedDataJson: text("extracted_data_json").notNull(),
    summary: text("summary"),
    language: text("language").notNull().default("en"),
    reviewStatus: text("review_status").notNull().default("awaiting_review"),
    isDemoExtraction: integer("is_demo_extraction", { mode: "boolean" })
      .notNull()
      .default(true),
    modelId: text("model_id"),
    warningsJson: text("warnings_json").notNull().default("[]"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [uniqueIndex("uq_doc_extraction_ver").on(table.documentId, table.extractionVersion)]
);

export const documentProcessingJobs = sqliteTable("document_processing_jobs", {
  id: text("id").primaryKey(),
  documentId: text("document_id")
    .notNull()
    .references(() => documents.id, { onDelete: "cascade" }),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("queued"),
  attempts: integer("attempts").notNull().default(0),
  errorCode: text("error_code"),
  startedAt: text("started_at"),
  completedAt: text("completed_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const tasks = sqliteTable("tasks", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  createdBy: text("created_by")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description"),
  status: text("status").notNull().default("todo"),
  priority: text("priority").notNull().default("medium"),
  dueDate: text("due_date"),
  deletedAt: text("deleted_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const reminders = sqliteTable("reminders", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  createdBy: text("created_by")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  remindAt: text("remind_at").notNull(),
  completed: integer("completed", { mode: "boolean" }).notNull().default(false),
  notes: text("notes"),
  deletedAt: text("deleted_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const personalExpenses = sqliteTable("personal_expenses", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  ownerUserId: text("owner_user_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  description: text("description").notNull(),
  amountMinor: integer("amount_minor").notNull(),
  currency: text("currency").notNull().default("PHP"),
  category: text("category").notNull(),
  paymentMethod: text("payment_method").notNull().default("other"),
  transactionDate: text("transaction_date").notNull(),
  documentId: text("document_id").references(() => documents.id, { onDelete: "set null" }),
  notes: text("notes"),
  deletedAt: text("deleted_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

// =============================================================================
// Phase 4 — Personal Life Management Tables
// =============================================================================
export const personalTasks = sqliteTable("personal_tasks", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  ownerUserId: text("owner_user_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description"),
  category: text("category").notNull().default("Other"),
  priority: text("priority").notNull().default("medium"),
  status: text("status").notNull().default("pending"),
  dueAt: text("due_at"),
  completedAt: text("completed_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const personalReminders = sqliteTable("personal_reminders", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  ownerUserId: text("owner_user_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description"),
  remindAt: text("remind_at").notNull(),
  timezone: text("timezone").notNull().default("Asia/Manila"),
  repeatRule: text("repeat_rule").notNull().default('{"frequency":"none"}'),
  status: text("status").notNull().default("scheduled"),
  documentId: text("document_id").references(() => documents.id, { onDelete: "set null" }),
  completedAt: text("completed_at"),
  lastNotifiedAt: text("last_notified_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const personalReminderPreferences = sqliteTable("personal_reminder_preferences", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  ownerUserId: text("owner_user_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  inAppEnabled: integer("in_app_enabled", { mode: "boolean" }).notNull().default(true),
  browserEnabled: integer("browser_enabled", { mode: "boolean" }).notNull().default(false),
  emailEnabled: integer("email_enabled", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const personalReminderDeliveries = sqliteTable("personal_reminder_deliveries", {
  id: text("id").primaryKey(),
  reminderId: text("reminder_id")
    .notNull()
    .references(() => personalReminders.id, { onDelete: "cascade" }),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  ownerUserId: text("owner_user_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  channel: text("channel").notNull(),
  scheduledFor: text("scheduled_for").notNull(),
  status: text("status").notNull().default("queued"),
  attemptCount: integer("attempt_count").notNull().default(0),
  lastError: text("last_error"),
  sentAt: text("sent_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const personalBudgets = sqliteTable("personal_budgets", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  ownerUserId: text("owner_user_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  periodStart: text("period_start").notNull(),
  periodEnd: text("period_end").notNull(),
  totalLimitMinor: integer("total_limit_minor").notNull(),
  currency: text("currency").notNull().default("PHP"),
  status: text("status").notNull().default("active"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const personalBudgetCategories = sqliteTable("personal_budget_categories", {
  id: text("id").primaryKey(),
  budgetId: text("budget_id")
    .notNull()
    .references(() => personalBudgets.id, { onDelete: "cascade" }),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  category: text("category").notNull(),
  limitMinor: integer("limit_minor").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const personalActivities = sqliteTable("personal_activities", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  ownerUserId: text("owner_user_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description"),
  category: text("category").notNull().default("Personal"),
  location: text("location"),
  startsAt: text("starts_at").notNull(),
  endsAt: text("ends_at"),
  allDay: integer("all_day", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const assistantActionProposals = sqliteTable("assistant_action_proposals", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  ownerUserId: text("owner_user_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  toolName: text("tool_name").notNull(),
  payloadJson: text("payload_json").notNull(),
  summary: text("summary").notNull().default(""),
  language: text("language").notNull().default("en"),
  source: text("source").notNull().default("natural_language"),
  sourceDocumentId: text("source_document_id").references(() => documents.id, {
    onDelete: "set null",
  }),
  status: text("status").notNull().default("pending"),
  resultResourceId: text("result_resource_id"),
  errorMessage: text("error_message"),
  resolvedAt: text("resolved_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const personalInsights = sqliteTable(
  "personal_insights",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    periodStart: text("period_start").notNull(),
    periodEnd: text("period_end").notNull(),
    language: text("language").notNull().default("en"),
    snapshotJson: text("snapshot_json").notNull(),
    summaryText: text("summary_text").notNull(),
    provider: text("provider").notNull().default("demo"),
    model: text("model").notNull().default("solvia-deterministic-v1"),
    isDemo: integer("is_demo", { mode: "boolean" }).notNull().default(true),
    generationCount: integer("generation_count").notNull().default(1),
    generatedAt: text("generated_at").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("uq_personal_insights_period").on(
      table.workspaceId,
      table.ownerUserId,
      table.kind,
      table.periodStart,
      table.periodEnd,
      table.language
    ),
  ]
);

// Phase 5 Business Management tables (integer minor units, workspace scoped)
export const businessCustomers = sqliteTable("business_customers", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  phone: text("phone"),
  email: text("email"),
  address: text("address"),
  customerType: text("customer_type").notNull().default("individual"),
  notes: text("notes"),
  createdBy: text("created_by").references(() => profiles.id, { onDelete: "set null" }),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  archivedAt: text("archived_at"),
});

export const businessProducts = sqliteTable("business_products", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  sku: text("sku"),
  category: text("category").notNull().default("General"),
  sellingPriceMinor: integer("selling_price_minor").notNull().default(0),
  imageKey: text("image_key"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  // Phase 6 inventory tracking metadata
  trackInventory: integer("track_inventory", { mode: "boolean" }).notNull().default(false),
  unitOfMeasure: text("unit_of_measure").notNull().default("pieces"),
  minStockLevel: real("min_stock_level").notNull().default(5),
  reorderQuantity: real("reorder_quantity").notNull().default(10),
  costPerUnitMinor: integer("cost_per_unit_minor").notNull().default(0),
  barcode: text("barcode"),
  defaultSupplierId: text("default_supplier_id"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const businessServices = sqliteTable("business_services", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  category: text("category").notNull().default("General"),
  priceMinor: integer("price_minor").notNull().default(0),
  estimatedDurationMinutes: integer("estimated_duration_minutes"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const businessTransactions = sqliteTable("business_transactions", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  customerId: text("customer_id").references(() => businessCustomers.id, {
    onDelete: "set null",
  }),
  transactionReference: text("transaction_reference").notNull(),
  transactionDate: text("transaction_date").notNull(),
  subtotalMinor: integer("subtotal_minor").notNull(),
  discountMinor: integer("discount_minor").notNull().default(0),
  totalMinor: integer("total_minor").notNull(),
  amountPaidMinor: integer("amount_paid_minor").notNull().default(0),
  balanceMinor: integer("balance_minor").notNull().default(0),
  paymentMethod: text("payment_method").notNull().default("cash"),
  paymentStatus: text("payment_status").notNull().default("paid"),
  notes: text("notes"),
  idempotencyKey: text("idempotency_key"),
  createdBy: text("created_by")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const businessTransactionItems = sqliteTable("business_transaction_items", {
  id: text("id").primaryKey(),
  transactionId: text("transaction_id")
    .notNull()
    .references(() => businessTransactions.id, { onDelete: "cascade" }),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  itemType: text("item_type").notNull(),
  itemReferenceId: text("item_reference_id"),
  itemNameSnapshot: text("item_name_snapshot").notNull(),
  skuSnapshot: text("sku_snapshot"),
  quantity: integer("quantity").notNull(),
  unitPriceMinor: integer("unit_price_minor").notNull(),
  discountMinor: integer("discount_minor").notNull().default(0),
  lineTotalMinor: integer("line_total_minor").notNull(),
});

export const businessIncome = sqliteTable("business_income", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  description: text("description").notNull(),
  category: text("category").notNull().default("other_business_income"),
  amountMinor: integer("amount_minor").notNull(),
  receivedDate: text("received_date").notNull(),
  paymentMethod: text("payment_method").notNull().default("cash"),
  customerId: text("customer_id").references(() => businessCustomers.id, {
    onDelete: "set null",
  }),
  notes: text("notes"),
  createdBy: text("created_by")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const businessExpenses = sqliteTable("business_expenses", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  category: text("category").notNull().default("other"),
  amountMinor: integer("amount_minor").notNull(),
  expenseDate: text("expense_date").notNull(),
  paymentMethod: text("payment_method").notNull().default("cash"),
  vendorName: text("vendor_name"),
  documentId: text("document_id").references(() => documents.id, {
    onDelete: "set null",
  }),
  notes: text("notes"),
  createdBy: text("created_by")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  archivedAt: text("archived_at"),
});

export const businessRefunds = sqliteTable("business_refunds", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  transactionId: text("transaction_id")
    .notNull()
    .references(() => businessTransactions.id, { onDelete: "restrict" }),
  amountMinor: integer("amount_minor").notNull(),
  reason: text("reason"),
  refundDate: text("refund_date").notNull(),
  createdBy: text("created_by")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  createdAt: text("created_at").notNull(),
});

export const businessAuditLogs = sqliteTable("business_audit_logs", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  actorId: text("actor_id").references(() => profiles.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id"),
  metadataJson: text("metadata_json").notNull().default("{}"),
  createdAt: text("created_at").notNull(),
});

export const businessActionProposals = sqliteTable("business_action_proposals", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  toolName: text("tool_name").notNull(),
  payloadJson: text("payload_json").notNull(),
  summary: text("summary").notNull(),
  language: text("language").notNull().default("en"),
  source: text("source").notNull().default("natural_language"),
  sourceDocumentId: text("source_document_id").references(() => documents.id, {
    onDelete: "set null",
  }),
  status: text("status").notNull().default("pending"),
  resultResourceType: text("result_resource_type"),
  resultResourceId: text("result_resource_id"),
  errorMessage: text("error_message"),
  resolvedAt: text("resolved_at"),
  createdBy: text("created_by")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const products = sqliteTable("products", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  sku: text("sku"),
  quantity: integer("quantity").notNull().default(0),
  unitPrice: real("unit_price").notNull().default(0),
  lowStockThreshold: integer("low_stock_threshold").notNull().default(5),
  deletedAt: text("deleted_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const inventoryMovements = sqliteTable("inventory_movements", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  productId: text("product_id")
    .notNull()
    .references(() => products.id, { onDelete: "cascade" }),
  createdBy: text("created_by")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  changeQuantity: integer("change_quantity").notNull(),
  reason: text("reason").notNull(),
  notes: text("notes"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const customers = sqliteTable("customers", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  contact: text("contact"),
  notes: text("notes"),
  deletedAt: text("deleted_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const aiUsage = sqliteTable("ai_usage", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  conversationId: text("conversation_id").references(() => conversations.id, {
    onDelete: "set null",
  }),
  messageId: text("message_id").references(() => messages.id, {
    onDelete: "set null",
  }),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  modelId: text("model_id"),
  requestStatus: text("request_status").notNull().default("completed"),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  neuronUsage: real("neuron_usage"),
  estimatedCostUsd: real("estimated_cost_usd").notNull().default(0),
  estimatedCost: real("estimated_cost"),
  clientRequestId: text("client_request_id"),
  isDemo: integer("is_demo", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const subscriptions = sqliteTable("subscriptions", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  workspaceId: text("workspace_id").references(() => workspaces.id, {
    onDelete: "set null",
  }),
  tier: text("tier").notNull().default("free"),
  status: text("status").notNull().default("demo"),
  currentPeriodStart: text("current_period_start"),
  currentPeriodEnd: text("current_period_end"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const auditLogs = sqliteTable("audit_logs", {
  id: text("id").primaryKey(),
  userId: text("user_id").references(() => profiles.id, { onDelete: "set null" }),
  workspaceId: text("workspace_id").references(() => workspaces.id, {
    onDelete: "set null",
  }),
  action: text("action").notNull(),
  resourceType: text("resource_type").notNull(),
  resourceId: text("resource_id"),
  metadata: text("metadata").notNull().default("{}"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

// =============================================================================
// Phase 6 — Inventory, Stock Management, Suppliers, Purchase Orders & CRM
// =============================================================================

export const businessInventorySettings = sqliteTable("business_inventory_settings", {
  workspaceId: text("workspace_id")
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  costingMethod: text("costing_method").notNull().default("weighted_average"),
  allowBackorders: integer("allow_backorders", { mode: "boolean" }).notNull().default(false),
  defaultLocationId: text("default_location_id"),
  updatedAt: text("updated_at").notNull(),
});

export const businessInventoryLocations = sqliteTable("business_inventory_locations", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const businessInventoryBalances = sqliteTable(
  "business_inventory_balances",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    productId: text("product_id")
      .notNull()
      .references(() => businessProducts.id, { onDelete: "cascade" }),
    locationId: text("location_id")
      .notNull()
      .references(() => businessInventoryLocations.id, { onDelete: "cascade" }),
    quantity: real("quantity").notNull().default(0),
    averageCostMinor: integer("average_cost_minor").notNull().default(0),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [uniqueIndex("uq_biz_inv_bal").on(table.workspaceId, table.productId, table.locationId)]
);

export const businessStockMovements = sqliteTable("business_stock_movements", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  productId: text("product_id")
    .notNull()
    .references(() => businessProducts.id, { onDelete: "cascade" }),
  locationId: text("location_id")
    .notNull()
    .references(() => businessInventoryLocations.id, { onDelete: "cascade" }),
  movementType: text("movement_type").notNull(),
  quantityDelta: real("quantity_delta").notNull(),
  previousQuantity: real("previous_quantity").notNull(),
  newQuantity: real("new_quantity").notNull(),
  unitCostMinor: integer("unit_cost_minor").notNull().default(0),
  referenceType: text("reference_type"),
  referenceId: text("reference_id"),
  reason: text("reason").notNull(),
  createdBy: text("created_by")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  createdAt: text("created_at").notNull(),
});

export const businessProductBatches = sqliteTable("business_product_batches", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  productId: text("product_id")
    .notNull()
    .references(() => businessProducts.id, { onDelete: "cascade" }),
  locationId: text("location_id")
    .notNull()
    .references(() => businessInventoryLocations.id, { onDelete: "cascade" }),
  batchReference: text("batch_reference").notNull(),
  quantity: real("quantity").notNull().default(0),
  expiryDate: text("expiry_date"),
  receivedDate: text("received_date").notNull(),
  createdAt: text("created_at").notNull(),
});

export const businessInventoryAlerts = sqliteTable("business_inventory_alerts", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  productId: text("product_id").references(() => businessProducts.id, { onDelete: "cascade" }),
  locationId: text("location_id").references(() => businessInventoryLocations.id, { onDelete: "set null" }),
  alertType: text("alert_type").notNull(),
  title: text("title").notNull(),
  message: text("message").notNull(),
  isRead: integer("is_read", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
});

export const businessSuppliers = sqliteTable("business_suppliers", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  contactPerson: text("contact_person"),
  phone: text("phone"),
  email: text("email"),
  address: text("address"),
  notes: text("notes"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const businessPurchaseOrders = sqliteTable("business_purchase_orders", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  supplierId: text("supplier_id")
    .notNull()
    .references(() => businessSuppliers.id, { onDelete: "restrict" }),
  purchaseReference: text("purchase_reference").notNull(),
  orderDate: text("order_date").notNull(),
  expectedDeliveryDate: text("expected_delivery_date"),
  status: text("status").notNull().default("draft"),
  subtotalMinor: integer("subtotal_minor").notNull().default(0),
  additionalCostMinor: integer("additional_cost_minor").notNull().default(0),
  totalMinor: integer("total_minor").notNull().default(0),
  notes: text("notes"),
  createdBy: text("created_by")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const businessPurchaseOrderItems = sqliteTable("business_purchase_order_items", {
  id: text("id").primaryKey(),
  purchaseOrderId: text("purchase_order_id")
    .notNull()
    .references(() => businessPurchaseOrders.id, { onDelete: "cascade" }),
  productId: text("product_id")
    .notNull()
    .references(() => businessProducts.id, { onDelete: "restrict" }),
  orderedQuantity: real("ordered_quantity").notNull(),
  receivedQuantity: real("received_quantity").notNull().default(0),
  unitCostMinor: integer("unit_cost_minor").notNull().default(0),
  lineTotalMinor: integer("line_total_minor").notNull().default(0),
});

export const businessPurchaseReceipts = sqliteTable("business_purchase_receipts", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  purchaseOrderId: text("purchase_order_id")
    .notNull()
    .references(() => businessPurchaseOrders.id, { onDelete: "cascade" }),
  locationId: text("location_id")
    .notNull()
    .references(() => businessInventoryLocations.id, { onDelete: "restrict" }),
  receiptReference: text("receipt_reference").notNull(),
  receivedDate: text("received_date").notNull(),
  receivedBy: text("received_by")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  notes: text("notes"),
  createdAt: text("created_at").notNull(),
});

export const businessPurchaseReceiptItems = sqliteTable("business_purchase_receipt_items", {
  id: text("id").primaryKey(),
  receiptId: text("receipt_id")
    .notNull()
    .references(() => businessPurchaseReceipts.id, { onDelete: "cascade" }),
  productId: text("product_id")
    .notNull()
    .references(() => businessProducts.id, { onDelete: "restrict" }),
  receivedQuantity: real("received_quantity").notNull(),
  acceptedQuantity: real("accepted_quantity").notNull(),
  damagedQuantity: real("damaged_quantity").notNull().default(0),
  unitCostMinor: integer("unit_cost_minor").notNull().default(0),
});

export const businessCustomerTags = sqliteTable(
  "business_customer_tags",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [uniqueIndex("uq_biz_cust_tags_ws_name").on(table.workspaceId, table.name)]
);

export const businessCustomerTagAssignments = sqliteTable(
  "business_customer_tag_assignments",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    customerId: text("customer_id")
      .notNull()
      .references(() => businessCustomers.id, { onDelete: "cascade" }),
    tagId: text("tag_id")
      .notNull()
      .references(() => businessCustomerTags.id, { onDelete: "cascade" }),
    createdAt: text("created_at").notNull(),
  },
  (table) => [uniqueIndex("uq_biz_cust_tag_assign").on(table.workspaceId, table.customerId, table.tagId)]
);

export const businessCustomerFollowups = sqliteTable("business_customer_followups", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  customerId: text("customer_id")
    .notNull()
    .references(() => businessCustomers.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  purpose: text("purpose").notNull().default("general"),
  dueDate: text("due_date").notNull(),
  priority: text("priority").notNull().default("medium"),
  status: text("status").notNull().default("pending"),
  notes: text("notes"),
  createdBy: text("created_by")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

// =============================================================================
// Phase 7 — AI Insights, Intelligent Automation, Approvals & Notifications
// =============================================================================

export const aiInsights = sqliteTable("ai_insights", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  category: text("category").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  priority: text("priority").notNull().default("informational"),
  evidenceJson: text("evidence_json").notNull().default("{}"),
  dateRangeStart: text("date_range_start"),
  dateRangeEnd: text("date_range_end"),
  recommendationJson: text("recommendation_json").notNull().default("{}"),
  status: text("status").notNull().default("active"),
  generatedAt: text("generated_at").notNull(),
  createdAt: text("created_at").notNull(),
});

export const aiRecommendations = sqliteTable("ai_recommendations", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  insightId: text("insight_id").references(() => aiInsights.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  description: text("description").notNull(),
  actionType: text("action_type").notNull(),
  proposedActionJson: text("proposed_action_json").notNull().default("{}"),
  status: text("status").notNull().default("pending"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const automationWorkflows = sqliteTable("automation_workflows", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  triggerType: text("trigger_type").notNull(),
  triggerConfigJson: text("trigger_config_json").notNull().default("{}"),
  conditionConfigJson: text("condition_config_json").notNull().default('{"logic":"AND","conditions":[]}'),
  actionConfigJson: text("action_config_json").notNull().default("[]"),
  status: text("status").notNull().default("draft"),
  createdBy: text("created_by")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const automationExecutions = sqliteTable(
  "automation_executions",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    workflowId: text("workflow_id")
      .notNull()
      .references(() => automationWorkflows.id, { onDelete: "cascade" }),
    triggerEventId: text("trigger_event_id"),
    idempotencyKey: text("idempotency_key").notNull(),
    status: text("status").notNull().default("queued"),
    startedAt: text("started_at"),
    completedAt: text("completed_at"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    retryCount: integer("retry_count").notNull().default(0),
    createdAt: text("created_at").notNull(),
  },
  (table) => [uniqueIndex("uq_auto_exec_idem").on(table.workspaceId, table.idempotencyKey)]
);

export const automationActionExecutions = sqliteTable("automation_action_executions", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  executionId: text("execution_id")
    .notNull()
    .references(() => automationExecutions.id, { onDelete: "cascade" }),
  actionType: text("action_type").notNull(),
  actionConfigJson: text("action_config_json").notNull().default("{}"),
  status: text("status").notNull().default("queued"),
  resultJson: text("result_json").notNull().default("{}"),
  errorMessage: text("error_message"),
  createdAt: text("created_at").notNull(),
  completedAt: text("completed_at"),
});

export const aiActionApprovals = sqliteTable("ai_action_approvals", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  executionId: text("execution_id").references(() => automationExecutions.id, { onDelete: "set null" }),
  actionExecutionId: text("action_execution_id").references(() => automationActionExecutions.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  actionType: text("action_type").notNull(),
  proposedActionJson: text("proposed_action_json").notNull().default("{}"),
  status: text("status").notNull().default("pending"),
  requestedBy: text("requested_by").references(() => profiles.id, { onDelete: "set null" }),
  reviewedBy: text("reviewed_by").references(() => profiles.id, { onDelete: "set null" }),
  reviewedAt: text("reviewed_at"),
  expiresAt: text("expires_at"),
  createdAt: text("created_at").notNull(),
});

export const automationSchedules = sqliteTable("automation_schedules", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  workflowId: text("workflow_id")
    .notNull()
    .references(() => automationWorkflows.id, { onDelete: "cascade" }),
  scheduleType: text("schedule_type").notNull(),
  scheduleConfigJson: text("schedule_config_json").notNull().default("{}"),
  timezone: text("timezone").notNull().default("Asia/Manila"),
  nextRunAt: text("next_run_at"),
  lastRunAt: text("last_run_at"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const aiGeneratedReports = sqliteTable("ai_generated_reports", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  reportType: text("report_type").notNull(),
  title: text("title").notNull(),
  parametersJson: text("parameters_json").notNull().default("{}"),
  metricsJson: text("metrics_json").notNull().default("{}"),
  narrative: text("narrative").notNull(),
  generatedBy: text("generated_by")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  createdAt: text("created_at").notNull(),
});

export const inAppNotifications = sqliteTable("in_app_notifications", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  category: text("category").notNull().default("general"),
  title: text("title").notNull(),
  message: text("message").notNull(),
  isRead: integer("is_read", { mode: "boolean" }).notNull().default(false),
  linkPath: text("link_path"),
  createdAt: text("created_at").notNull(),
});

// =============================================================================
// Phase 8 — Subscriptions, Billing, Plans, Usage Metering & Webhooks
// =============================================================================

export const subscriptionPlans = sqliteTable("subscription_plans", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  description: text("description").notNull(),
  priceMinor: integer("price_minor").notNull().default(0),
  currency: text("currency").notNull().default("PHP"),
  billingInterval: text("billing_interval").notNull().default("monthly"),
  featuresJson: text("features_json").notNull().default("[]"),
  entitlementsJson: text("entitlements_json").notNull().default("{}"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  displayOrder: integer("display_order").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const userSubscriptions = sqliteTable("user_subscriptions", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  workspaceId: text("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
  planId: text("plan_id")
    .notNull()
    .references(() => subscriptionPlans.id, { onDelete: "restrict" }),
  provider: text("provider").notNull().default("none"),
  providerSubscriptionId: text("provider_subscription_id"),
  status: text("status").notNull().default("free"),
  currentPeriodStart: text("current_period_start").notNull(),
  currentPeriodEnd: text("current_period_end"),
  cancelAtPeriodEnd: integer("cancel_at_period_end", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const paymentCustomers = sqliteTable(
  "payment_customers",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    providerCustomerId: text("provider_customer_id").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [uniqueIndex("uq_pay_cust_user_prov").on(table.userId, table.provider)]
);

export const paymentTransactions = sqliteTable("payment_transactions", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  subscriptionId: text("subscription_id").references(() => userSubscriptions.id, { onDelete: "set null" }),
  planId: text("plan_id").references(() => subscriptionPlans.id, { onDelete: "set null" }),
  provider: text("provider").notNull(),
  providerPaymentId: text("provider_payment_id"),
  providerCheckoutId: text("provider_checkout_id"),
  amountMinor: integer("amount_minor").notNull(),
  currency: text("currency").notNull().default("PHP"),
  status: text("status").notNull().default("pending"),
  paymentMethod: text("payment_method"),
  paidAt: text("paid_at"),
  createdAt: text("created_at").notNull(),
});

export const paymentWebhookEvents = sqliteTable(
  "payment_webhook_events",
  {
    id: text("id").primaryKey(),
    provider: text("provider").notNull(),
    providerEventId: text("provider_event_id").notNull(),
    eventType: text("event_type").notNull(),
    processingStatus: text("processing_status").notNull().default("received"),
    payloadHash: text("payload_hash").notNull(),
    errorMessage: text("error_message"),
    receivedAt: text("received_at").notNull(),
    processedAt: text("processed_at"),
  },
  (table) => [uniqueIndex("uq_pay_wh_event").on(table.provider, table.providerEventId)]
);

export const subscriptionUsage = sqliteTable("subscription_usage", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  workspaceId: text("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
  subscriptionId: text("subscription_id").references(() => userSubscriptions.id, { onDelete: "set null" }),
  usageType: text("usage_type").notNull(),
  quantity: integer("quantity").notNull(),
  idempotencyKey: text("idempotency_key"),
  periodStart: text("period_start").notNull(),
  periodEnd: text("period_end").notNull(),
  createdAt: text("created_at").notNull(),
});

export const billingInvoices = sqliteTable("billing_invoices", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  subscriptionId: text("subscription_id").references(() => userSubscriptions.id, { onDelete: "set null" }),
  providerInvoiceId: text("provider_invoice_id"),
  invoiceNumber: text("invoice_number").notNull().unique(),
  amountMinor: integer("amount_minor").notNull(),
  currency: text("currency").notNull().default("PHP"),
  status: text("status").notNull().default("open"),
  issuedAt: text("issued_at").notNull(),
  dueAt: text("due_at"),
  paidAt: text("paid_at"),
});

export const billingAuditLogs = sqliteTable("billing_audit_logs", {
  id: text("id").primaryKey(),
  actorId: text("actor_id"),
  userId: text("user_id"),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id"),
  metadataJson: text("metadata_json").notNull().default("{}"),
  createdAt: text("created_at").notNull(),
});

// =============================================================================
// Phase 10 — Pilot Launch, Beta Invitations, Feedback, Votes, Analytics & Releases
// =============================================================================

export const betaInvitations = sqliteTable("beta_invitations", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  status: text("status").notNull().default("pending"),
  expiresAt: text("expires_at").notNull(),
  redeemedBy: text("redeemed_by").references(() => profiles.id, { onDelete: "set null" }),
  redeemedAt: text("redeemed_at"),
  createdBy: text("created_by").references(() => profiles.id, { onDelete: "set null" }),
  createdAt: text("created_at").notNull(),
});

export const betaParticipants = sqliteTable("beta_participants", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .unique()
    .references(() => profiles.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("active"),
  joinedAt: text("joined_at").notNull(),
  removedAt: text("removed_at"),
});

export const userProductTours = sqliteTable(
  "user_product_tours",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    tourName: text("tour_name").notNull(),
    completed: integer("completed", { mode: "boolean" }).notNull().default(false),
    completedAt: text("completed_at"),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [uniqueIndex("uq_user_tour").on(table.userId, table.tourName)]
);

export const userFeedback = sqliteTable("user_feedback", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  workspaceId: text("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
  category: text("category").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  pageOrFeature: text("page_or_feature"),
  reproSteps: text("repro_steps"),
  expectedBehavior: text("expected_behavior"),
  actualBehavior: text("actual_behavior"),
  appVersion: text("app_version"),
  requestId: text("request_id"),
  status: text("status").notNull().default("submitted"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const featureRequests = sqliteTable("feature_requests", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description").notNull(),
  category: text("category").notNull().default("general"),
  status: text("status").notNull().default("under_consideration"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const featureRequestVotes = sqliteTable(
  "feature_request_votes",
  {
    id: text("id").primaryKey(),
    requestId: text("request_id")
      .notNull()
      .references(() => featureRequests.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    createdAt: text("created_at").notNull(),
  },
  (table) => [uniqueIndex("uq_feat_vote").on(table.requestId, table.userId)]
);

export const productAnalyticsEvents = sqliteTable("product_analytics_events", {
  id: text("id").primaryKey(),
  userId: text("user_id").references(() => profiles.id, { onDelete: "set null" }),
  workspaceId: text("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
  eventName: text("event_name").notNull(),
  propertiesJson: text("properties_json").notNull().default("{}"),
  sessionIdentifier: text("session_identifier"),
  createdAt: text("created_at").notNull(),
});

export const applicationReleases = sqliteTable("application_releases", {
  id: text("id").primaryKey(),
  version: text("version").notNull().unique(),
  title: text("title").notNull(),
  releaseNotes: text("release_notes").notNull(),
  environment: text("environment").notNull().default("development"),
  publishedAt: text("published_at").notNull(),
  createdAt: text("created_at").notNull(),
});

export const inAppAnnouncements = sqliteTable("in_app_announcements", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  content: text("content").notNull(),
  targetAudience: text("target_audience").notNull().default("all_beta"),
  status: text("status").notNull().default("draft"),
  publishedAt: text("published_at"),
  createdBy: text("created_by").references(() => profiles.id, { onDelete: "set null" }),
  createdAt: text("created_at").notNull(),
});

// =============================================================================
// Phase 11 — Global Expansion, Localization, Referrals, Support & Blog CMS
// =============================================================================

export const countryConfigurations = sqliteTable("country_configurations", {
  id: text("id").primaryKey(),
  countryCode: text("country_code").notNull().unique(),
  countryName: text("country_name").notNull(),
  defaultLanguage: text("default_language").notNull().default("en"),
  defaultCurrency: text("default_currency").notNull().default("PHP"),
  defaultTimezone: text("default_timezone").notNull().default("Asia/Manila"),
  supportedLanguagesJson: text("supported_languages_json").notNull().default('["en"]'),
  supportedCurrenciesJson: text("supported_currencies_json").notNull().default('["PHP"]'),
  paymentMethodsJson: text("payment_methods_json").notNull().default("[]"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(false),
});

export const localizedPricing = sqliteTable("localized_pricing", {
  id: text("id").primaryKey(),
  planId: text("plan_id")
    .notNull()
    .references(() => subscriptionPlans.id, { onDelete: "cascade" }),
  countryCode: text("country_code").notNull(),
  currency: text("currency").notNull(),
  priceMinor: integer("price_minor").notNull(),
  billingInterval: text("billing_interval").notNull().default("monthly"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
});

export const userLocalePreferences = sqliteTable("user_locale_preferences", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .unique()
    .references(() => profiles.id, { onDelete: "cascade" }),
  countryCode: text("country_code").notNull().default("PH"),
  language: text("language").notNull().default("en"),
  currency: text("currency").notNull().default("PHP"),
  timezone: text("timezone").notNull().default("Asia/Manila"),
  dateFormat: text("date_format").notNull().default("YYYY-MM-DD"),
  numberFormat: text("number_format").notNull().default("en-PH"),
  updatedAt: text("updated_at").notNull(),
});

export const referralCodes = sqliteTable("referral_codes", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .unique()
    .references(() => profiles.id, { onDelete: "cascade" }),
  referralCode: text("referral_code").notNull().unique(),
  status: text("status").notNull().default("active"),
  createdAt: text("created_at").notNull(),
});

export const referrals = sqliteTable("referrals", {
  id: text("id").primaryKey(),
  referralCodeId: text("referral_code_id")
    .notNull()
    .references(() => referralCodes.id, { onDelete: "cascade" }),
  referredUserId: text("referred_user_id")
    .notNull()
    .unique()
    .references(() => profiles.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("attributed"),
  attributedAt: text("attributed_at").notNull(),
  qualifiedAt: text("qualified_at"),
  createdAt: text("created_at").notNull(),
});

export const referralRewards = sqliteTable("referral_rewards", {
  id: text("id").primaryKey(),
  referralId: text("referral_id")
    .notNull()
    .references(() => referrals.id, { onDelete: "cascade" }),
  rewardType: text("reward_type").notNull(),
  rewardValueJson: text("reward_value_json").notNull().default("{}"),
  status: text("status").notNull().default("pending"),
  approvedBy: text("approved_by").references(() => profiles.id, { onDelete: "set null" }),
  approvedAt: text("approved_at"),
  createdAt: text("created_at").notNull(),
});

export const marketingConsents = sqliteTable(
  "marketing_consents",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    channel: text("channel").notNull(),
    consentStatus: text("consent_status").notNull().default("opted_out"),
    consentSource: text("consent_source").notNull().default("settings"),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [uniqueIndex("uq_mkt_consent").on(table.userId, table.channel)]
);

export const supportTickets = sqliteTable("support_tickets", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  workspaceId: text("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
  subject: text("subject").notNull(),
  description: text("description").notNull(),
  priority: text("priority").notNull().default("medium"),
  status: text("status").notNull().default("open"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const supportTicketMessages = sqliteTable("support_ticket_messages", {
  id: text("id").primaryKey(),
  ticketId: text("ticket_id")
    .notNull()
    .references(() => supportTickets.id, { onDelete: "cascade" }),
  senderId: text("sender_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  message: text("message").notNull(),
  createdAt: text("created_at").notNull(),
});

export const blogArticles = sqliteTable("blog_articles", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  slug: text("slug").notNull().unique(),
  summary: text("summary").notNull(),
  content: text("content").notNull(),
  language: text("language").notNull().default("en"),
  category: text("category").notNull().default("guides"),
  status: text("status").notNull().default("draft"),
  authorId: text("author_id").references(() => profiles.id, { onDelete: "set null" }),
  publishedAt: text("published_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const schema = {
  user,
  session,
  account,
  verification,
  profiles,
  workspaces,
  workspaceMembers,
  userPreferences,
  workspaceAuditLogs,
  conversations,
  messages,
  documents,
  documentPages,
  documentExtractions,
  documentProcessingJobs,
  tasks,
  reminders,
  personalExpenses,
  personalTasks,
  personalReminders,
  personalReminderPreferences,
  personalReminderDeliveries,
  personalBudgets,
  personalBudgetCategories,
  personalActivities,
  assistantActionProposals,
  personalInsights,
  businessTransactions,
  businessTransactionItems,
  businessCustomers,
  businessProducts,
  businessServices,
  businessIncome,
  businessExpenses,
  businessRefunds,
  businessAuditLogs,
  businessActionProposals,
  businessInventorySettings,
  businessInventoryLocations,
  businessInventoryBalances,
  businessStockMovements,
  businessProductBatches,
  businessInventoryAlerts,
  businessSuppliers,
  businessPurchaseOrders,
  businessPurchaseOrderItems,
  businessPurchaseReceipts,
  businessPurchaseReceiptItems,
  businessCustomerTags,
  businessCustomerTagAssignments,
  businessCustomerFollowups,
  aiInsights,
  aiRecommendations,
  automationWorkflows,
  automationExecutions,
  automationActionExecutions,
  aiActionApprovals,
  automationSchedules,
  aiGeneratedReports,
  inAppNotifications,
  subscriptionPlans,
  userSubscriptions,
  paymentCustomers,
  paymentTransactions,
  paymentWebhookEvents,
  subscriptionUsage,
  billingInvoices,
  billingAuditLogs,
  betaInvitations,
  betaParticipants,
  userProductTours,
  userFeedback,
  featureRequests,
  featureRequestVotes,
  productAnalyticsEvents,
  applicationReleases,
  inAppAnnouncements,
  countryConfigurations,
  localizedPricing,
  userLocalePreferences,
  referralCodes,
  referrals,
  referralRewards,
  marketingConsents,
  supportTickets,
  supportTicketMessages,
  blogArticles,
  products,
  inventoryMovements,
  customers,
  aiUsage,
  subscriptions,
  auditLogs,
};
