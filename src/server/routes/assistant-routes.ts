import { Hono } from "hono";
import { and, asc, desc, eq, gte, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import type { Env } from "../../../worker-configuration";
import {
  aiUsage,
  conversations,
  messages,
  profiles,
  schema,
  workspaces,
} from "../../../worker/db/schema";
import {
  requireAuthMiddleware,
  type AuthVariables,
} from "../middleware/auth-middleware";
import { requireWorkspaceMembership } from "../permissions/workspace-permissions";
import { AuthorizationError } from "../../../worker/lib/auth-guard";
import { checkKvRateLimit } from "../../../worker/lib/rate-limit";
import { getActiveWorkspace } from "../workspaces/workspace-service";
import { buildAIContext } from "../../lib/ai/ai-context";
import { AIError } from "../../lib/ai/ai-errors";
import { detectMessageLanguage } from "../../lib/ai/ai-language";
import { encodeSSEChunk } from "../../lib/ai/ai-stream";
import { resolvePhase2AIProvider } from "../../lib/ai/phase2-provider-factory";
import { listRegisteredTools } from "../../lib/ai/tools/tool-registry";
import type { LanguageCode, WorkspaceType } from "@/types/domain";

export const assistantRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

// All assistant endpoints require authentication (never expose internal provider config to unauthenticated users)
assistantRoutes.use("*", requireAuthMiddleware);

const createConversationSchema = z.object({
  workspaceId: z.string().min(1).optional(),
  title: z.string().trim().min(1).max(120).optional(),
  language: z.enum(["auto", "en", "fil", "taglish"]).default("auto"),
});

const updateConversationSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  language: z.enum(["auto", "en", "fil", "taglish"]).optional(),
  status: z.enum(["active", "archived"]).optional(),
});

const streamMessageSchema = z.object({
  content: z.string().trim().min(1, "Please enter a message."),
  language: z.enum(["auto", "en", "fil", "taglish"]).default("auto"),
  clientRequestId: z.string().trim().min(4).max(80).optional(),
  regenerate: z.boolean().optional(),
});

const feedbackSchema = z.object({
  feedback: z.enum(["up", "down"]),
});

function buildConversationTitle(firstMessage: string): string {
  const clean = firstMessage.replace(/\s+/g, " ").trim();
  if (clean.length <= 54) return clean;
  return `${clean.slice(0, 51)}...`;
}

async function authorizeConversation(
  db: ReturnType<typeof drizzle<typeof schema>>,
  authUser: AuthVariables["authUser"],
  conversationId: string
) {
  const rows = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.id, conversationId), isNull(conversations.deletedAt)))
    .limit(1);

  const conv = rows[0];
  if (!conv) {
    throw new AuthorizationError(404, "Conversation not found.");
  }

  // Verify user owns this conversation AND is an active member of its workspace
  const ownerId = conv.ownerUserId || conv.userId;
  if (ownerId !== authUser.id) {
    throw new AuthorizationError(
      403,
      "Access denied: you do not have permission to access this conversation."
    );
  }

  const wsCtx = await requireWorkspaceMembership(db, authUser, conv.workspaceId);
  return { conv, wsCtx };
}

// =============================================================================
// 1. Authenticated AI Health & Provider Status
// =============================================================================
assistantRoutes.get("/health", async (c) => {
  const { provider, config, modelSpec } = resolvePhase2AIProvider(c.env);
  const check = await provider.validateProviderConnection();
  return c.json({
    ok: check.ok,
    mode: config.mode,
    provider: provider.id,
    providerLabel: provider.label,
    isDemo: provider.isDemo,
    chatModel: modelSpec.id,
    secondaryModel: config.secondaryModel,
    dailyRequestLimit: config.dailyRequestLimit,
    maxOutputTokens: config.maxOutputTokens,
    maxHistoryMessages: config.maxHistoryMessages,
    activeTools: listRegisteredTools(),
    details: check.details,
  });
});

// =============================================================================
// 2. AI Usage & Cost Control Dashboard Endpoint
// =============================================================================
assistantRoutes.get("/usage", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const { provider, config, modelSpec } = resolvePhase2AIProvider(c.env);

  const workspaceIdParam = c.req.query("workspaceId");
  let authorizedWorkspaceId: string | null = null;
  if (workspaceIdParam) {
    const wsCtx = await requireWorkspaceMembership(db, authUser, workspaceIdParam);
    authorizedWorkspaceId = wsCtx.workspaceId;
  }

  const now = new Date();
  const startOfDayIso = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  ).toISOString();
  const startOfMonthIso = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
  ).toISOString();

  const whereBase = authorizedWorkspaceId
    ? and(
        eq(aiUsage.userId, authUser.id),
        eq(aiUsage.workspaceId, authorizedWorkspaceId)
      )
    : eq(aiUsage.userId, authUser.id);

  const recentRows = await db
    .select()
    .from(aiUsage)
    .where(whereBase)
    .orderBy(desc(aiUsage.createdAt))
    .limit(20);

  const allUserRows = await db
    .select({
      createdAt: aiUsage.createdAt,
      requestStatus: aiUsage.requestStatus,
      inputTokens: aiUsage.inputTokens,
      outputTokens: aiUsage.outputTokens,
      estimatedCost: aiUsage.estimatedCost,
      estimatedCostUsd: aiUsage.estimatedCostUsd,
    })
    .from(aiUsage)
    .where(whereBase);

  const totalRequests = allUserRows.length;
  const requestsToday = allUserRows.filter(
    (r) => r.createdAt >= startOfDayIso && r.requestStatus !== "rate_limited"
  ).length;
  const requestsThisMonth = allUserRows.filter(
    (r) => r.createdAt >= startOfMonthIso
  ).length;
  const providerErrors = allUserRows.filter(
    (r) => r.requestStatus === "failed"
  ).length;
  const totalInputTokens = allUserRows.reduce((s, r) => s + (r.inputTokens || 0), 0);
  const totalOutputTokens = allUserRows.reduce((s, r) => s + (r.outputTokens || 0), 0);
  const totalEstimatedCostUsd = Number(
    allUserRows
      .reduce((s, r) => s + (r.estimatedCost ?? r.estimatedCostUsd ?? 0), 0)
      .toFixed(6)
  );

  return c.json({
    usage: {
      mode: config.mode,
      provider: provider.id,
      selectedModel: modelSpec.id,
      selectedModelLabel: modelSpec.label,
      totalRequests,
      requestsToday,
      requestsThisMonth,
      dailyLimit: config.dailyRequestLimit,
      remainingToday: Math.max(0, config.dailyRequestLimit - requestsToday),
      providerErrors,
      totalInputTokens,
      totalOutputTokens,
      totalEstimatedCostUsd,
      recentActivity: recentRows.map((r) => ({
        id: r.id,
        workspaceId: r.workspaceId,
        conversationId: r.conversationId,
        provider: r.provider,
        modelId: r.modelId || r.model,
        requestStatus: r.requestStatus,
        inputTokens: r.inputTokens,
        outputTokens: r.outputTokens,
        estimatedCostUsd: r.estimatedCost ?? r.estimatedCostUsd,
        isDemo: r.isDemo,
        createdAt: r.createdAt,
      })),
    },
  });
});

// =============================================================================
// 3. Conversations CRUD (Strictly Workspace-Isolated)
// =============================================================================
assistantRoutes.get("/conversations", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");

  let targetWorkspaceId = c.req.query("workspaceId");
  if (!targetWorkspaceId) {
    const active = await getActiveWorkspace(db, authUser);
    targetWorkspaceId = active.activeWorkspace?.id;
  }
  if (!targetWorkspaceId) {
    return c.json({ conversations: [] });
  }

  const wsCtx = await requireWorkspaceMembership(db, authUser, targetWorkspaceId);
  const search = c.req.query("q")?.trim().toLowerCase() || "";

  const rows = await db
    .select()
    .from(conversations)
    .where(
      and(
        eq(conversations.workspaceId, wsCtx.workspaceId),
        eq(conversations.userId, authUser.id),
        isNull(conversations.deletedAt)
      )
    )
    .orderBy(desc(conversations.updatedAt));

  const filtered = search
    ? rows.filter((r) => r.title.toLowerCase().includes(search))
    : rows;

  return c.json({ conversations: filtered });
});

assistantRoutes.post("/conversations", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");

  const body = await c.req.json().catch(() => ({}));
  const parsed = createConversationSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: "Invalid conversation payload.", details: parsed.error.flatten().fieldErrors },
      400
    );
  }

  let targetWorkspaceId = parsed.data.workspaceId;
  if (!targetWorkspaceId) {
    const active = await getActiveWorkspace(db, authUser);
    targetWorkspaceId = active.activeWorkspace?.id;
  }
  if (!targetWorkspaceId) {
    return c.json({ error: "No active workspace found." }, 400);
  }

  const wsCtx = await requireWorkspaceMembership(db, authUser, targetWorkspaceId);
  const { config } = resolvePhase2AIProvider(c.env);

  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const title = parsed.data.title || "New Conversation";

  await db.insert(conversations).values({
    id,
    workspaceId: wsCtx.workspaceId,
    userId: authUser.id,
    ownerUserId: authUser.id,
    title,
    status: "active",
    modelId: config.chatModel,
    language: parsed.data.language,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  const created = await db
    .select()
    .from(conversations)
    .where(eq(conversations.id, id))
    .limit(1);

  return c.json({ conversation: created[0] }, 201);
});

assistantRoutes.get("/conversations/:id", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const { conv, wsCtx } = await authorizeConversation(db, authUser, c.req.param("id"));

  const msgRows = await db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, conv.id),
        eq(messages.workspaceId, wsCtx.workspaceId)
      )
    )
    .orderBy(asc(messages.createdAt));

  return c.json({
    conversation: conv,
    messages: msgRows.map((m) => ({
      ...m,
      structuredPayload: m.structuredPayload ? JSON.parse(m.structuredPayload) : null,
    })),
  });
});

assistantRoutes.patch("/conversations/:id", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const { conv } = await authorizeConversation(db, authUser, c.req.param("id"));

  const body = await c.req.json().catch(() => null);
  const parsed = updateConversationSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: "Invalid update payload.", details: parsed.error.flatten().fieldErrors },
      400
    );
  }

  const nowIso = new Date().toISOString();
  await db
    .update(conversations)
    .set({
      ...(parsed.data.title ? { title: parsed.data.title } : {}),
      ...(parsed.data.language ? { language: parsed.data.language } : {}),
      ...(parsed.data.status ? { status: parsed.data.status } : {}),
      updatedAt: nowIso,
    })
    .where(eq(conversations.id, conv.id));

  const updated = await db
    .select()
    .from(conversations)
    .where(eq(conversations.id, conv.id))
    .limit(1);

  return c.json({ conversation: updated[0] });
});

assistantRoutes.delete("/conversations/:id", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const { conv } = await authorizeConversation(db, authUser, c.req.param("id"));

  const nowIso = new Date().toISOString();
  await db
    .update(conversations)
    .set({ deletedAt: nowIso, updatedAt: nowIso })
    .where(eq(conversations.id, conv.id));

  return c.json({ deleted: true, id: conv.id });
});

// =============================================================================
// 4. Message Feedback
// =============================================================================
assistantRoutes.post("/conversations/:id/messages/:messageId/feedback", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const { conv, wsCtx } = await authorizeConversation(db, authUser, c.req.param("id"));

  const body = await c.req.json().catch(() => null);
  const parsed = feedbackSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Feedback must be 'up' or 'down'." }, 400);
  }

  await db
    .update(messages)
    .set({ feedback: parsed.data.feedback, updatedAt: new Date().toISOString() })
    .where(
      and(
        eq(messages.id, c.req.param("messageId")),
        eq(messages.conversationId, conv.id),
        eq(messages.workspaceId, wsCtx.workspaceId)
      )
    );

  return c.json({ updated: true, feedback: parsed.data.feedback });
});

// =============================================================================
// 5. Streaming Assistant Response Endpoint (Server-Sent Events)
// =============================================================================
assistantRoutes.post("/conversations/:id/messages/stream", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const { conv, wsCtx } = await authorizeConversation(db, authUser, c.req.param("id"));

  let providerInfo;
  try {
    providerInfo = resolvePhase2AIProvider(c.env);
  } catch (err) {
    if (err instanceof AIError) {
      return c.json({ error: err.userMessage, code: err.code }, err.status as 400);
    }
    throw err;
  }

  const { provider, config, modelSpec } = providerInfo;

  // Validate request body & input length limit
  const body = await c.req.json().catch(() => null);
  const parsed = streamMessageSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: "Please enter a valid message.", details: parsed.error.flatten().fieldErrors },
      400
    );
  }

  if (parsed.data.content.length > config.maxInputChars) {
    return c.json(
      {
        error: `Message is too long (maximum ${config.maxInputChars} characters).`,
        code: "OVERSIZED_INPUT",
      },
      400
    );
  }

  // Duplicate request protection (prevents duplicate messages and double usage counting)
  if (parsed.data.clientRequestId) {
    const existingAssistant = await db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conv.id),
          eq(messages.role, "assistant"),
          eq(messages.clientRequestId, parsed.data.clientRequestId),
          eq(messages.status, "completed")
        )
      )
      .limit(1);

    if (existingAssistant[0]) {
      const existing = existingAssistant[0];
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encodeSSEChunk("meta", {
              conversationId: conv.id,
              messageId: existing.id,
              mode: config.mode,
              modelId: existing.modelId || modelSpec.id,
              language: existing.language,
              deduplicated: true,
            })
          );
          controller.enqueue(encodeSSEChunk("token", { text: existing.content }));
          if (existing.structuredPayload) {
            controller.enqueue(
              encodeSSEChunk("structured", JSON.parse(existing.structuredPayload))
            );
          }
          controller.enqueue(
            encodeSSEChunk("done", {
              messageId: existing.id,
              status: "completed",
              deduplicated: true,
            })
          );
          controller.close();
        },
      });
      return new Response(stream, {
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        },
      });
    }
  }

  // Per-minute KV rate limit
  const clientIp =
    c.req.header("cf-connecting-ip") ||
    c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
    authUser.id;
  const minuteLimit = await checkKvRateLimit(
    c.env,
    `assistant_stream:${authUser.id}:${clientIp}`,
    20,
    60
  );
  if (!minuteLimit.allowed) {
    return c.json(
      {
        error: "You are sending messages too quickly. Please wait a moment.",
        code: "RATE_LIMITED",
      },
      429
    );
  }

  // Backend-enforced daily request limit per user in D1
  const now = new Date();
  const startOfDayIso = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  ).toISOString();

  const countRows = await db
    .select({ count: sql<number>`count(*)` })
    .from(aiUsage)
    .where(
      and(
        eq(aiUsage.userId, authUser.id),
        gte(aiUsage.createdAt, startOfDayIso),
        eq(aiUsage.requestStatus, "completed")
      )
    );
  const usedToday = Number(countRows[0]?.count || 0);
  if (usedToday >= config.dailyRequestLimit) {
    return c.json(
      {
        error: `Daily AI request limit reached (${config.dailyRequestLimit} requests/day). Please try again tomorrow.`,
        code: "DAILY_LIMIT_REACHED",
      },
      429
    );
  }

  // Load workspace & user regional metadata + conversation history
  const wsRows = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.id, wsCtx.workspaceId))
    .limit(1);
  const profileRows = await db
    .select()
    .from(profiles)
    .where(eq(profiles.id, authUser.id))
    .limit(1);

  const wsMeta = wsRows[0];
  const profMeta = profileRows[0];
  const historyRows = await db
    .select({ role: messages.role, content: messages.content })
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, conv.id),
        eq(messages.workspaceId, wsCtx.workspaceId),
        eq(messages.status, "completed")
      )
    )
    .orderBy(asc(messages.createdAt));

  const effectiveLang = detectMessageLanguage(
    parsed.data.content,
    parsed.data.language,
    (profMeta?.language as LanguageCode) || "en"
  );

  // Persist user message (unless regenerating the last assistant turn)
  const nowIso = now.toISOString();
  if (!parsed.data.regenerate) {
    await db
      .insert(messages)
      .values({
        id: crypto.randomUUID(),
        conversationId: conv.id,
        workspaceId: wsCtx.workspaceId,
        senderUserId: authUser.id,
        role: "user",
        content: parsed.data.content,
        language: effectiveLang,
        status: "completed",
        clientRequestId: parsed.data.clientRequestId ?? null,
        isDemoResponse: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .onConflictDoNothing();

    // Auto-generate conversation title from first user message
    if (historyRows.length === 0 && conv.title === "New Conversation") {
      await db
        .update(conversations)
        .set({
          title: buildConversationTitle(parsed.data.content),
          language: effectiveLang,
          updatedAt: nowIso,
        })
        .where(eq(conversations.id, conv.id));
    }
  }

  // Insert assistant message placeholder with status = 'streaming'
  const assistantMessageId = crypto.randomUUID();
  await db.insert(messages).values({
    id: assistantMessageId,
    conversationId: conv.id,
    workspaceId: wsCtx.workspaceId,
    senderUserId: null,
    role: "assistant",
    content: "",
    language: effectiveLang,
    status: "streaming",
    modelId: modelSpec.id,
    clientRequestId: parsed.data.clientRequestId ?? null,
    isDemoResponse: provider.isDemo,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  const builtContext = buildAIContext({
    workspaceType: wsCtx.workspaceType as WorkspaceType,
    workspaceName: wsMeta?.name || wsCtx.workspaceName,
    country: profMeta?.country || "Philippines",
    currency: wsMeta?.currency || profMeta?.currency || "PHP",
    timezone: profMeta?.timezone || "Asia/Manila",
    language: effectiveLang,
    businessCategory: wsMeta?.businessCategory,
    history: historyRows
      .filter((h) => h.role === "user" || h.role === "assistant")
      .map((h) => ({ role: h.role as "user" | "assistant", content: h.content })),
    currentUserMessage: parsed.data.content,
    maxHistoryMessages: config.maxHistoryMessages,
  });

  const abortController = new AbortController();
  c.req.raw.signal?.addEventListener("abort", () => abortController.abort());

  const stream = new ReadableStream({
    async start(controller) {
      let accumulated = "";
      try {
        controller.enqueue(
          encodeSSEChunk("meta", {
            conversationId: conv.id,
            messageId: assistantMessageId,
            mode: config.mode,
            provider: provider.id,
            providerLabel: provider.label,
            isDemo: provider.isDemo,
            modelId: modelSpec.id,
            language: effectiveLang,
          })
        );

        const result = await provider.streamResponse(
          {
            modelId: modelSpec.id,
            messages: builtContext.messages,
            workspaceType: wsCtx.workspaceType as WorkspaceType,
            workspaceName: wsMeta?.name || wsCtx.workspaceName,
            language: effectiveLang,
            maxOutputTokens: config.maxOutputTokens,
            signal: abortController.signal,
          },
          (token) => {
            accumulated += token;
            controller.enqueue(encodeSSEChunk("token", { text: token }));
          }
        );

        const doneIso = new Date().toISOString();

        if (abortController.signal.aborted) {
          await db
            .update(messages)
            .set({
              content: accumulated,
              status: "cancelled",
              errorCode: "CANCELLED",
              updatedAt: doneIso,
            })
            .where(eq(messages.id, assistantMessageId));

          controller.enqueue(
            encodeSSEChunk("done", {
              messageId: assistantMessageId,
              status: "cancelled",
            })
          );
          controller.close();
          return;
        }

        const finalContent = result.disclaimer
          ? `${result.content}\n\n*Note: ${result.disclaimer}*`
          : result.content;

        if (result.disclaimer) {
          controller.enqueue(
            encodeSSEChunk("token", { text: `\n\n*Note: ${result.disclaimer}*` })
          );
        }

        if (result.structured) {
          controller.enqueue(encodeSSEChunk("structured", result.structured));
        }

        // Persist completed assistant message in D1
        await db
          .update(messages)
          .set({
            content: finalContent,
            language: result.language,
            status: "completed",
            modelId: result.usage.modelId,
            inputTokens: result.usage.inputTokens,
            outputTokens: result.usage.outputTokens,
            structuredPayload: result.structured
              ? JSON.stringify(result.structured)
              : null,
            updatedAt: doneIso,
          })
          .where(eq(messages.id, assistantMessageId));

        await db
          .update(conversations)
          .set({ updatedAt: doneIso })
          .where(eq(conversations.id, conv.id));

        // Record AI usage (deduplicated by clientRequestId if provided)
        await db
          .insert(aiUsage)
          .values({
            id: crypto.randomUUID(),
            workspaceId: wsCtx.workspaceId,
            userId: authUser.id,
            conversationId: conv.id,
            messageId: assistantMessageId,
            provider: result.usage.provider,
            model: result.usage.modelId,
            modelId: result.usage.modelId,
            requestStatus: "completed",
            inputTokens: result.usage.inputTokens ?? 0,
            outputTokens: result.usage.outputTokens ?? 0,
            neuronUsage: result.usage.neuronUsage,
            estimatedCostUsd: result.usage.estimatedCostUsd ?? 0,
            estimatedCost: result.usage.estimatedCostUsd,
            clientRequestId: parsed.data.clientRequestId ?? null,
            isDemo: result.usage.isDemo,
            createdAt: doneIso,
            updatedAt: doneIso,
          })
          .onConflictDoNothing();

        controller.enqueue(
          encodeSSEChunk("done", {
            messageId: assistantMessageId,
            status: "completed",
            language: result.language,
            usage: result.usage,
          })
        );
        controller.close();
      } catch (err) {
        const failIso = new Date().toISOString();
        const code = err instanceof AIError ? err.code : "PROVIDER_UNAVAILABLE";
        const userMessage =
          err instanceof AIError
            ? err.userMessage
            : "The AI assistant could not finish generating a response. Please try again.";

        await db
          .update(messages)
          .set({
            content: accumulated,
            status: "failed",
            errorCode: code,
            updatedAt: failIso,
          })
          .where(eq(messages.id, assistantMessageId))
          .catch(() => null);

        await db
          .insert(aiUsage)
          .values({
            id: crypto.randomUUID(),
            workspaceId: wsCtx.workspaceId,
            userId: authUser.id,
            conversationId: conv.id,
            messageId: assistantMessageId,
            provider: provider.id,
            model: modelSpec.id,
            modelId: modelSpec.id,
            requestStatus: "failed",
            inputTokens: builtContext.estimatedInputTokens,
            outputTokens: 0,
            estimatedCostUsd: 0,
            estimatedCost: 0,
            isDemo: provider.isDemo,
            createdAt: failIso,
            updatedAt: failIso,
          })
          .catch(() => null);

        controller.enqueue(
          encodeSSEChunk("error", {
            messageId: assistantMessageId,
            code,
            error: userMessage,
          })
        );
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
});
