import { Hono } from "hono";
import { and, desc, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { DocumentQueueMessage, Env, SolviaQueueMessage } from "../worker-configuration";
import { createAuth } from "./auth/better-auth";
import {
  aiUsage,
  auditLogs,
  businessTransactions,
  documents,
  personalExpenses,
  schema,
  tasks,
} from "./db/schema";
import { ensureDemoSeeded } from "./db/seed-demo";
import {
  authenticateRequest,
  AuthorizationError,
  authorizeWorkspaceAccess,
} from "./lib/auth-guard";
import { phase1Routes } from "../src/server/routes/phase1-routes";
import { assistantRoutes } from "../src/server/routes/assistant-routes";
import { documentRoutes } from "../src/server/routes/document-routes";
import { personalRoutes } from "../src/server/personal/personal-routes";
import { businessRoutes } from "../src/server/business/routes";
import { phase6Routes } from "../src/server/business/phase6-routes";
import { phase7Routes } from "../src/server/automation/phase7-routes";
import { phase8Routes } from "../src/server/billing/phase8-routes";
import { phase10Routes } from "../src/server/beta/phase10-routes";
import { phase11Routes } from "../src/server/global/phase11-routes";
import { createBusinessTransaction } from "../src/server/business/transactions";
import { insertExpense } from "../src/server/business/proposals";
import { businessExpenses, businessProducts } from "./db/schema";
import { enqueueDueReminders, processReminderDelivery } from "../src/server/personal/reminder-service";
import { parseAmountToMinor } from "../src/lib/personal/money";
import { executeDocumentProcessingJob } from "../src/lib/documents/document-processing";
import { checkKvRateLimit } from "./lib/rate-limit";
import { verifyTurnstileToken } from "./lib/turnstile";
import { runAIService } from "../src/lib/ai/ai-service";
import {
  aiChatRequestSchema,
  businessExpenseSchema,
  businessSaleSchema,
  personalExpenseSchema,
  productSchema,
  taskCreateSchema,
} from "../src/lib/validation/schemas";
import { validateDocumentFile } from "../src/features/documents/document-processor";
import { sanitizeFileName } from "../src/lib/security/sanitize";

export const app = new Hono<{ Bindings: Env }>();

// Security headers, request correlation ID, and structured observability logs
app.use("/api/*", async (c, next) => {
  const requestId = c.req.header("x-request-id") || crypto.randomUUID();
  const startedAt = Date.now();
  c.header("X-Request-Id", requestId);
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");

  const durationMs = Date.now() - startedAt;
  if (c.res.status >= 400 || c.env.APP_ENV === "production") {
    console.log(
      JSON.stringify({
        event: "api.request",
        requestId,
        method: c.req.method,
        path: new URL(c.req.url).pathname,
        status: c.res.status,
        durationMs,
      })
    );
  }
});

// Global error handler for AuthorizationError & safe errors (no stack leaks)
app.onError((err, c) => {
  const requestId = c.res.headers.get("X-Request-Id") || crypto.randomUUID();
  if (err instanceof AuthorizationError) {
    return c.json({ error: err.message, requestId }, err.status);
  }
  console.error(
    JSON.stringify({
      event: "api.unhandled_error",
      requestId,
      method: c.req.method,
      path: new URL(c.req.url).pathname,
      message: err instanceof Error ? err.message : "unknown_error",
    })
  );
  return c.json(
    { error: "An internal error occurred. Please try again shortly.", requestId },
    500
  );
});

// =============================================================================
// 1. Health & Cloudflare Binding Status
// =============================================================================
app.get("/api/health", (c) => {
  const aiProvider = (c.env.AI_PROVIDER || "demo").toLowerCase();
  return c.json({
    status: "ok",
    app: c.env.APP_NAME || "SOLVIA AI",
    environment: c.env.APP_ENV || "development",
    timezone: c.env.DEFAULT_TIMEZONE || "Asia/Manila",
    currency: c.env.DEFAULT_CURRENCY || "PHP",
    mode: c.env.DEMO_MODE === "true" ? "demo" : "live",
    stack: "cloudflare-workers-hono-d1-r2-kv-queues-workers-ai",
    bindings: {
      d1: Boolean(c.env.DB),
      r2: Boolean(c.env.R2),
      kv: Boolean(c.env.SOLVIA_CACHE),
      queues: Boolean(c.env.SOLVIA_DOCUMENT_QUEUE),
      workersAi: aiProvider === "workers_ai" && Boolean(c.env.AI)
        ? `configured (${c.env.AI_MODEL})`
        : "demo_provider (Workers AI binding ready)",
      betterAuth: "d1_drizzle",
      turnstile: c.env.TURNSTILE_SECRET_KEY ? "configured" : "dev_test_mode",
      payments: "disabled_phase_0",
    },
    timestamp: new Date().toISOString(),
  });
});

// =============================================================================
// 2. Better Auth + Cloudflare Turnstile Verification
// =============================================================================
app.post("/api/auth/verify-turnstile", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { token?: string };
  const ip = c.req.header("cf-connecting-ip") || null;
  const result = await verifyTurnstileToken(body.token, ip, c.env);
  if (!result.success) {
    return c.json(
      { success: false, error: "Turnstile verification failed.", codes: result.errorCodes },
      400
    );
  }
  return c.json(result);
});

app.all("/api/auth/*", async (c) => {
  const auth = createAuth(c.env);
  return auth.handler(c.req.raw);
});

// =============================================================================
// 3. Phase 1 Routes: Profile, Preferences, Onboarding, Workspaces & Switcher
// =============================================================================
// Mount /api/billing BEFORE phase1Routes so public /plans and HMAC-verified
// /webhooks/paymongo are not intercepted by phase1's wildcard auth middleware.
app.route("/api/billing", phase8Routes);
app.route("/api/beta", phase10Routes);
app.route("/api/global", phase11Routes);
app.route("/api", phase1Routes);
app.route("/api/assistant", assistantRoutes);
app.route("/api/documents", documentRoutes);
app.route("/api/personal", personalRoutes);
app.route("/api/business", phase6Routes);
app.route("/api/business", businessRoutes);
app.route("/api/automation", phase7Routes);

// =============================================================================
// 4. AI Chat (Workers AI / Demo Provider + D1 Usage Tracking + Workspace Guard)
// =============================================================================
app.post("/api/ai/chat", async (c) => {
  const clientIp =
    c.req.header("cf-connecting-ip") ||
    c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
    "local";

  const limit = await checkKvRateLimit(c.env, `ai_chat:${clientIp}`, 60, 60);
  if (!limit.allowed) {
    return c.json(
      { error: "Too many AI requests. Please wait a moment before trying again." },
      429
    );
  }

  const body = await c.req.json().catch(() => null);
  const parsed = aiChatRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request payload.", details: parsed.error.flatten().fieldErrors },
      400
    );
  }

  const db = drizzle(c.env.DB, { schema });
  const authUser = await authenticateRequest(c.req.raw, c.env);
  if (authUser.isDemo) await ensureDemoSeeded(db);

  // Strict backend workspace authorization — never trust client workspaceId without DB check
  const ctx = await authorizeWorkspaceAccess(db, authUser, parsed.data.workspaceId, {
    requiredType: parsed.data.workspaceType,
  });

  const aiResponse = await runAIService(
    {
      workspaceId: ctx.workspaceId,
      workspaceType: ctx.workspaceType,
      workspaceName: ctx.workspaceName,
      language: parsed.data.language,
      message: parsed.data.message,
    },
    {
      providerId: c.env.AI_PROVIDER,
      model: c.env.AI_MODEL,
      workersAiBinding: c.env.AI,
    }
  );

  // Persist AI usage metrics in D1
  const nowIso = new Date().toISOString();
  await db.insert(aiUsage).values({
    id: crypto.randomUUID(),
    workspaceId: ctx.workspaceId,
    userId: authUser.id,
    provider: aiResponse.usage.provider,
    model: aiResponse.usage.model,
    inputTokens: aiResponse.usage.inputTokens,
    outputTokens: aiResponse.usage.outputTokens,
    estimatedCostUsd: aiResponse.usage.estimatedCostUsd,
    isDemo: aiResponse.isDemo,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  return c.json(aiResponse);
});

// =============================================================================
// 5. Personal Desk — Tasks & Personal Expenses (Strictly Personal Workspace)
// =============================================================================
app.get("/api/workspaces/:workspaceId/tasks", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = await authenticateRequest(c.req.raw, c.env);
  if (authUser.isDemo) await ensureDemoSeeded(db);

  const ctx = await authorizeWorkspaceAccess(db, authUser, c.req.param("workspaceId"), {
    requiredType: "personal",
  });

  const rows = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.workspaceId, ctx.workspaceId), isNull(tasks.deletedAt)))
    .orderBy(desc(tasks.createdAt));

  return c.json({ tasks: rows });
});

app.post("/api/workspaces/:workspaceId/tasks", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = await authenticateRequest(c.req.raw, c.env);
  if (authUser.isDemo) await ensureDemoSeeded(db);

  const ctx = await authorizeWorkspaceAccess(db, authUser, c.req.param("workspaceId"), {
    requiredType: "personal",
  });

  const body = await c.req.json().catch(() => ({}));
  const parsed = taskCreateSchema.safeParse({ ...body, workspaceId: ctx.workspaceId });
  if (!parsed.success) {
    return c.json(
      { error: "Invalid task data.", details: parsed.error.flatten().fieldErrors },
      400
    );
  }

  const nowIso = new Date().toISOString();
  const id = crypto.randomUUID();
  await db.insert(tasks).values({
    id,
    workspaceId: ctx.workspaceId,
    createdBy: authUser.id,
    title: parsed.data.title,
    description: parsed.data.description ?? null,
    status: parsed.data.status,
    priority: parsed.data.priority,
    dueDate: parsed.data.dueDate ?? null,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  return c.json({ id, workspaceId: ctx.workspaceId, title: parsed.data.title }, 201);
});

app.get("/api/workspaces/:workspaceId/personal-expenses", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = await authenticateRequest(c.req.raw, c.env);
  if (authUser.isDemo) await ensureDemoSeeded(db);

  const ctx = await authorizeWorkspaceAccess(db, authUser, c.req.param("workspaceId"), {
    requiredType: "personal",
  });

  const rows = await db
    .select()
    .from(personalExpenses)
    .where(
      and(
        eq(personalExpenses.workspaceId, ctx.workspaceId),
        eq(personalExpenses.ownerUserId, authUser.id),
        isNull(personalExpenses.deletedAt)
      )
    )
    .orderBy(desc(personalExpenses.transactionDate));

  // Legacy-compatible shape (amount in pesos as a display convenience).
  return c.json({
    expenses: rows.map((row) => ({
      id: row.id,
      workspaceId: row.workspaceId,
      description: row.description,
      amount: row.amountMinor / 100,
      amountMinor: row.amountMinor,
      currency: row.currency,
      category: row.category,
      paymentMethod: row.paymentMethod,
      expenseDate: row.transactionDate,
      transactionDate: row.transactionDate,
      notes: row.notes,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })),
  });
});

app.post("/api/workspaces/:workspaceId/personal-expenses", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = await authenticateRequest(c.req.raw, c.env);
  if (authUser.isDemo) await ensureDemoSeeded(db);

  const ctx = await authorizeWorkspaceAccess(db, authUser, c.req.param("workspaceId"), {
    requiredType: "personal",
  });

  const body = await c.req.json().catch(() => ({}));
  const parsed = personalExpenseSchema.safeParse({
    ...body,
    workspaceId: ctx.workspaceId,
  });
  if (!parsed.success) {
    return c.json(
      { error: "Invalid expense data.", details: parsed.error.flatten().fieldErrors },
      400
    );
  }

  const amountMinor = parseAmountToMinor(parsed.data.amount);
  if (amountMinor === null) {
    return c.json(
      { error: "Amount must be a positive value with at most 2 decimal places." },
      400
    );
  }

  const nowIso = new Date().toISOString();
  const id = crypto.randomUUID();
  await db.insert(personalExpenses).values({
    id,
    workspaceId: ctx.workspaceId,
    ownerUserId: authUser.id,
    description: parsed.data.description,
    amountMinor,
    currency: c.env.DEFAULT_CURRENCY || "PHP",
    category: parsed.data.category,
    paymentMethod: "other",
    transactionDate: parsed.data.expenseDate,
    documentId: null,
    notes: parsed.data.notes ?? null,
    deletedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  return c.json({ id, workspaceId: ctx.workspaceId, amountMinor }, 201);
});

// =============================================================================
// 6. Business Desk — Transactions & Products (Strictly Business Workspace)
// =============================================================================
app.get("/api/workspaces/:workspaceId/business-transactions", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = await authenticateRequest(c.req.raw, c.env);
  if (authUser.isDemo) await ensureDemoSeeded(db);

  const ctx = await authorizeWorkspaceAccess(db, authUser, c.req.param("workspaceId"), {
    requiredType: "business",
  });

  // Business Desk records now live in the Phase 5 tables. Sales and expenses
  // are returned in a combined, backwards-compatible shape.
  const sales = await db
    .select()
    .from(businessTransactions)
    .where(eq(businessTransactions.workspaceId, ctx.workspaceId))
    .orderBy(desc(businessTransactions.transactionDate));
  const expenses = await db
    .select()
    .from(businessExpenses)
    .where(eq(businessExpenses.workspaceId, ctx.workspaceId))
    .orderBy(desc(businessExpenses.expenseDate));

  const transactions = [
    ...sales.map((t) => ({
      id: t.id,
      workspaceId: t.workspaceId,
      type: "sale" as const,
      description: t.transactionReference,
      transactionDate: t.transactionDate,
      totalAmountMinor: t.totalMinor,
      totalAmount: t.totalMinor / 100,
      paymentStatus: t.paymentStatus,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    })),
    ...expenses.map((e) => ({
      id: e.id,
      workspaceId: e.workspaceId,
      type: "expense" as const,
      description: e.title,
      category: e.category,
      transactionDate: e.expenseDate,
      totalAmountMinor: e.amountMinor,
      totalAmount: e.amountMinor / 100,
      createdAt: e.createdAt,
      updatedAt: e.updatedAt,
      deletedAt: e.archivedAt,
    })),
  ].sort((a, b) => b.transactionDate.localeCompare(a.transactionDate));

  return c.json({ transactions });
});

app.post("/api/workspaces/:workspaceId/business-transactions", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = await authenticateRequest(c.req.raw, c.env);
  if (authUser.isDemo) await ensureDemoSeeded(db);

  const ctx = await authorizeWorkspaceAccess(db, authUser, c.req.param("workspaceId"), {
    requiredType: "business",
  });

  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const txType = body.type === "expense" ? "expense" : "sale";
  const bizCtx = {
    db,
    workspaceId: ctx.workspaceId,
    workspaceName: ctx.workspaceName,
    workspaceType: ctx.workspaceType,
    businessType: null,
    businessCategory: null,
    ownerUserId: ctx.user.id,
    role: ctx.role as "owner" | "admin" | "member",
    isOwner: ctx.isOwner,
    actorUserId: authUser.id,
    actorName: authUser.name,
    timezone: c.env.DEFAULT_TIMEZONE || "Asia/Manila",
    currency: c.env.DEFAULT_CURRENCY || "PHP",
    language: "en" as const,
    env: c.env,
  };

  if (txType === "sale") {
    const parsed = businessSaleSchema.safeParse({ ...body, workspaceId: ctx.workspaceId });
    if (!parsed.success) {
      return c.json(
        { error: "Invalid sale entry.", details: parsed.error.flatten().fieldErrors },
        400
      );
    }
    const unitPriceMinor = Math.round(parsed.data.unitPrice * 100);
    const dateMatch = parsed.data.transactionDate.match(/^\d{4}-\d{2}-\d{2}/);
    if (unitPriceMinor < 0 || !Number.isInteger(unitPriceMinor) || !Number.isFinite(parsed.data.quantity) || !dateMatch) {
      return c.json({ error: "Invalid sale entry." }, 400);
    }
    try {
      const result = await createBusinessTransaction(
        {
          ...bizCtx,
          db: db as never,
        },
        {
          transactionDate: dateMatch[0],
          items: [
            {
              itemType: "custom",
              itemReferenceId: null,
              itemName: parsed.data.description,
              quantity: Math.max(1, Math.round(parsed.data.quantity)),
              unitPriceMinor,
              discountMinor: 0,
            },
          ],
          discountMinor: 0,
          paymentMethod: "other",
          paymentStatus: "paid",
          notes: parsed.data.notes ?? null,
        }
      );
      return c.json({ id: result.transactionId, workspaceId: ctx.workspaceId }, 201);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "Invalid sale entry." }, 400);
    }
  }

  const parsed = businessExpenseSchema.safeParse({
    ...body,
    workspaceId: ctx.workspaceId,
  });
  if (!parsed.success) {
    return c.json(
      { error: "Invalid business expense.", details: parsed.error.flatten().fieldErrors },
      400
    );
  }
  const dateMatch = parsed.data.transactionDate.match(/^\d{4}-\d{2}-\d{2}/);
  const amountMinor = Math.round(parsed.data.amount * 100);
  if (!dateMatch || amountMinor <= 0) {
    return c.json({ error: "Invalid business expense." }, 400);
  }
  const row = await insertExpense(
    { ...bizCtx, db: db as never, role: bizCtx.role },
    {
      title: parsed.data.description,
      category: "other",
      amountMinor,
      expenseDate: dateMatch[0],
      paymentMethod: "other",
      notes: parsed.data.notes ?? null,
    }
  );
  return c.json({ id: row.id, totalAmount: parsed.data.amount, workspaceId: ctx.workspaceId }, 201);
});

app.get("/api/workspaces/:workspaceId/products", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = await authenticateRequest(c.req.raw, c.env);
  if (authUser.isDemo) await ensureDemoSeeded(db);

  const ctx = await authorizeWorkspaceAccess(db, authUser, c.req.param("workspaceId"), {
    requiredType: "business",
  });

  const rows = await db
    .select()
    .from(businessProducts)
    .where(and(eq(businessProducts.workspaceId, ctx.workspaceId), eq(businessProducts.isActive, true)));

  return c.json({
    products: rows.map((p) => ({
      id: p.id,
      workspaceId: p.workspaceId,
      name: p.name,
      description: p.description,
      sku: p.sku,
      category: p.category,
      sellingPriceMinor: p.sellingPriceMinor,
      unitPrice: p.sellingPriceMinor / 100,
      isActive: Boolean(p.isActive),
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    })),
  });
});

app.post("/api/workspaces/:workspaceId/products", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = await authenticateRequest(c.req.raw, c.env);
  if (authUser.isDemo) await ensureDemoSeeded(db);

  const ctx = await authorizeWorkspaceAccess(db, authUser, c.req.param("workspaceId"), {
    requiredType: "business",
  });

  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const parsed = productSchema.safeParse({ ...body, workspaceId: ctx.workspaceId });
  if (!parsed.success) {
    return c.json(
      { error: "Invalid product data.", details: parsed.error.flatten().fieldErrors },
      400
    );
  }

  const sku = parsed.data.sku?.trim() || null;
  if (sku) {
    const [dup] = await db
      .select({ id: businessProducts.id })
      .from(businessProducts)
      .where(and(eq(businessProducts.workspaceId, ctx.workspaceId), eq(businessProducts.sku, sku)))
      .limit(1);
    if (dup) return c.json({ error: "A product with this SKU already exists." }, 409);
  }

  const nowIso = new Date().toISOString();
  const id = crypto.randomUUID();
  // Stock/inventory fields from the legacy API are intentionally NOT stored in
  // Phase 5 (inventory management belongs to Phase 6).
  await db.insert(businessProducts).values({
    id,
    workspaceId: ctx.workspaceId,
    name: parsed.data.name,
    description: null,
    sku,
    category: "General",
    sellingPriceMinor: Math.round(parsed.data.unitPrice * 100),
    imageKey: null,
    isActive: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  return c.json({ id, workspaceId: ctx.workspaceId }, 201);
});

// =============================================================================
// 7. Private Documents (Cloudflare R2 + D1 Metadata + Cloudflare Queues)
// =============================================================================
app.get("/api/workspaces/:workspaceId/documents", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = await authenticateRequest(c.req.raw, c.env);
  if (authUser.isDemo) await ensureDemoSeeded(db);

  const ctx = await authorizeWorkspaceAccess(db, authUser, c.req.param("workspaceId"));

  const rows = await db
    .select()
    .from(documents)
    .where(and(eq(documents.workspaceId, ctx.workspaceId), isNull(documents.deletedAt)))
    .orderBy(desc(documents.createdAt));

  return c.json({
    documents: rows.map((row) => ({
      id: row.id,
      workspaceId: row.workspaceId,
      fileName: row.fileName,
      mimeType: row.mimeType,
      sizeBytes: row.sizeBytes,
      category: row.category,
      status: row.processingStatus,
      extractedSummary: row.extractedSummary,
      extractedFields: row.extractedFields ? JSON.parse(row.extractedFields) : undefined,
      isDemoExtraction: row.isDemoExtraction,
      uploadedAt: row.createdAt,
    })),
  });
});

app.post("/api/workspaces/:workspaceId/documents", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = await authenticateRequest(c.req.raw, c.env);
  if (authUser.isDemo) await ensureDemoSeeded(db);

  const ctx = await authorizeWorkspaceAccess(db, authUser, c.req.param("workspaceId"));

  const formData = await c.req.formData().catch(() => null);
  if (!formData) {
    return c.json({ error: "Expected multipart/form-data upload." }, 400);
  }

  const rawFile = formData.get("file");
  const category = String(formData.get("category") || "other");

  const isFileLike = (
    value: unknown
  ): value is {
    name: string;
    type: string;
    size: number;
    arrayBuffer: () => Promise<ArrayBuffer>;
  } =>
    typeof value === "object" &&
    value !== null &&
    "arrayBuffer" in value &&
    "name" in value &&
    "type" in value &&
    "size" in value;

  if (!isFileLike(rawFile)) {
    return c.json({ error: "File field is required." }, 400);
  }
  const file = rawFile;

  const validation = validateDocumentFile({
    name: file.name,
    type: file.type,
    size: file.size,
  });
  if (!validation.valid) {
    return c.json({ error: validation.error || "Invalid document." }, 400);
  }

  const allowedCategories = new Set([
    "receipt",
    "invoice",
    "personal_note",
    "business_record",
    "other",
  ]);
  const safeCategory = allowedCategories.has(category) ? category : "other";

  const docId = crypto.randomUUID();
  const r2Key = `${ctx.workspaceId}/${docId}_${sanitizeFileName(file.name)}`;
  const nowIso = new Date().toISOString();

  // Store privately in Cloudflare R2 (bucket is NEVER public)
  await c.env.R2.put(r2Key, await file.arrayBuffer(), {
    httpMetadata: { contentType: file.type },
    customMetadata: {
      workspaceId: ctx.workspaceId,
      uploadedBy: authUser.id,
      originalName: file.name,
    },
  });

  const isDemoExtraction = c.env.AI_PROVIDER !== "workers_ai";
  const initialSummary = isDemoExtraction
    ? `[Cloudflare R2 Private Upload · Demo Processing] "${file.name}" was stored privately in R2 and queued via Cloudflare Queues. No live OCR was executed in Demo Mode.`
    : `Uploaded to private Cloudflare R2 storage and queued for Workers AI processing.`;

  await db.insert(documents).values({
    id: docId,
    workspaceId: ctx.workspaceId,
    uploadedBy: authUser.id,
    fileName: file.name,
    r2Key,
    mimeType: file.type,
    sizeBytes: file.size,
    category: safeCategory,
    processingStatus: isDemoExtraction ? "demo_extracted" : "queued",
    extractedSummary: initialSummary,
    extractedFields: JSON.stringify({
      storage: "Cloudflare R2 (Private)",
      queue: "SOLVIA_DOCUMENT_QUEUE",
      category: safeCategory,
      format: file.type,
    }),
    isDemoExtraction,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  // Enqueue background document processing job on Cloudflare Queues
  if (c.env.SOLVIA_DOCUMENT_QUEUE) {
    try {
      await c.env.SOLVIA_DOCUMENT_QUEUE.send({
        document_id: docId,
        workspace_id: ctx.workspaceId,
        owner_user_id: authUser.id,
        processing_job_id: crypto.randomUUID(),
        documentId: docId,
        workspaceId: ctx.workspaceId,
        userId: authUser.id,
        r2Key,
        fileName: file.name,
        mimeType: file.type,
        category: safeCategory,
        enqueuedAt: nowIso,
      });
    } catch {
      // Queue send failure should not lose the already-stored R2 document
    }
  }

  await db.insert(auditLogs).values({
    id: crypto.randomUUID(),
    userId: authUser.id,
    workspaceId: ctx.workspaceId,
    action: "document.r2_uploaded",
    resourceType: "document",
    resourceId: docId,
    metadata: JSON.stringify({ fileName: file.name, sizeBytes: file.size }),
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  return c.json(
    {
      document: {
        id: docId,
        workspaceId: ctx.workspaceId,
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        category: safeCategory,
        status: isDemoExtraction ? "demo_extracted" : "queued",
        extractedSummary: initialSummary,
        extractedFields: {
          storage: "Cloudflare R2 (Private)",
          queue: "SOLVIA_DOCUMENT_QUEUE",
          category: safeCategory,
          format: file.type,
        },
        isDemoExtraction,
        uploadedAt: nowIso,
      },
    },
    201
  );
});

app.get("/api/workspaces/:workspaceId/documents/:docId/download", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = await authenticateRequest(c.req.raw, c.env);
  if (authUser.isDemo) await ensureDemoSeeded(db);

  const ctx = await authorizeWorkspaceAccess(db, authUser, c.req.param("workspaceId"));

  const rows = await db
    .select()
    .from(documents)
    .where(
      and(
        eq(documents.id, c.req.param("docId")),
        eq(documents.workspaceId, ctx.workspaceId),
        isNull(documents.deletedAt)
      )
    )
    .limit(1);

  const doc = rows[0];
  if (!doc) {
    return c.json({ error: "Document not found in this workspace." }, 404);
  }

  const object = await c.env.R2.get(doc.r2Key);
  if (!object) {
    return c.json({ error: "Document object missing from R2 storage." }, 404);
  }

  return new Response(object.body, {
    headers: {
      "Content-Type": doc.mimeType,
      "Content-Disposition": `attachment; filename="${sanitizeFileName(doc.fileName)}"`,
      "Cache-Control": "private, no-store",
    },
  });
});

app.delete("/api/workspaces/:workspaceId/documents/:docId", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = await authenticateRequest(c.req.raw, c.env);
  if (authUser.isDemo) await ensureDemoSeeded(db);

  const ctx = await authorizeWorkspaceAccess(db, authUser, c.req.param("workspaceId"));

  const rows = await db
    .select()
    .from(documents)
    .where(
      and(
        eq(documents.id, c.req.param("docId")),
        eq(documents.workspaceId, ctx.workspaceId),
        isNull(documents.deletedAt)
      )
    )
    .limit(1);

  const doc = rows[0];
  if (!doc) {
    return c.json({ error: "Document not found in this workspace." }, 404);
  }

  await c.env.R2.delete(doc.r2Key);
  const nowIso = new Date().toISOString();
  await db
    .update(documents)
    .set({ deletedAt: nowIso, updatedAt: nowIso })
    .where(and(eq(documents.id, doc.id), eq(documents.workspaceId, ctx.workspaceId)));

  return c.json({ deleted: true, id: doc.id });
});

// =============================================================================
// 8. Cloudflare Worker Export (HTTP + Queues Consumer)
// =============================================================================
const workerHandler: ExportedHandler<Env, SolviaQueueMessage> = {
  fetch(request, env, ctx) {
    return app.fetch(request, env, ctx);
  },

  async queue(batch, env) {
    for (const message of batch.messages) {
      try {
        const body = message.body;
        if (body && typeof body === "object" && "type" in body && body.type === "personal_reminder.deliver") {
          const result = await processReminderDelivery(env, body);
          if (result.status === "failed") {
            message.retry();
          } else {
            message.ack();
          }
        } else {
          const result = await executeDocumentProcessingJob(env, body as DocumentQueueMessage);
          if (result.status === "failed") {
            message.retry();
          } else {
            message.ack();
          }
        }
      } catch {
        message.retry();
      }
    }
  },

  async scheduled(controller, env) {
    // Cron trigger (every minute): enqueue due personal reminders for delivery.
    // Failures are logged and never crash the scheduled invocation; the
    // reminder rows remain scheduled and are retried on the next tick.
    try {
      const result = await enqueueDueReminders(env, new Date(controller.scheduledTime));
      if (result.dueCount > 0) {
        console.log(
          JSON.stringify({
            event: "personal_reminders.tick",
            due: result.dueCount,
            enqueued: result.enqueued.length,
            retried: result.retried.length,
            queueFailures: result.queueFailures.length,
          })
        );
      }
    } catch (error) {
      console.error("personal_reminders.tick_failed", error);
    }
  },
};

export default workerHandler;
