// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/d1";
import { app } from "../../worker/index";
import type { DocumentQueueMessage, Env } from "../../worker-configuration";
import { schema } from "../../worker/db/schema";
import { detectMessageLanguage } from "../../src/lib/ai/ai-language";
import { resolveModelSpec } from "../../src/lib/ai/ai-model-config";
import { validateStructuredAIOutput } from "../../src/lib/ai/ai-validation";
import { executeRegisteredTool } from "../../src/lib/ai/tools/tool-registry";
import {
  createTestD1Database,
  createTestKV,
  createTestR2Bucket,
} from "../helpers/cloudflare-shims";

function createPhase2Env(overrides?: Partial<Env>) {
  const { d1 } = createTestD1Database();
  const { r2 } = createTestR2Bucket();
  const { kv } = createTestKV();

  const env: Env = {
    DB: d1,
    R2: r2,
    SOLVIA_CACHE: kv,
    AI: {
      run: vi.fn().mockResolvedValue({ response: "Live Workers AI test response." }),
    } as unknown as Ai,
    SOLVIA_DOCUMENT_QUEUE: {
      send: vi.fn(async () => undefined),
    } as unknown as Queue<DocumentQueueMessage>,
    APP_NAME: "SOLVIA AI",
    APP_ENV: "development",
    APP_URL: "http://localhost:5173",
    DEFAULT_TIMEZONE: "Asia/Manila",
    DEFAULT_CURRENCY: "PHP",
    DEMO_MODE: "false",
    AI_MODE: "mock",
    AI_PROVIDER: "demo",
    AI_CHAT_MODEL: "@cf/zai-org/glm-4.7-flash",
    AI_SECONDARY_MODEL: "@cf/aisingapore/gemma-sea-lion-v4-27b-it",
    AI_MODEL: "@cf/zai-org/glm-4.7-flash",
    AI_MAX_OUTPUT_TOKENS: "800",
    AI_MAX_HISTORY_MESSAGES: "12",
    AI_MAX_TOOL_CALLS: "3",
    AI_DAILY_REQUEST_LIMIT: "10",
    BETTER_AUTH_SECRET: "phase2-test-secret-with-at-least-32-characters-xyz",
    ...overrides,
  };

  return { env, db: drizzle(d1, { schema }) };
}

function extractCookie(res: Response): string {
  const getSetCookie = (res.headers as unknown as { getSetCookie?: () => string[] })
    .getSetCookie;
  const raw = getSetCookie
    ? getSetCookie.call(res.headers)
    : [res.headers.get("set-cookie") || ""];
  return raw
    .filter(Boolean)
    .map((c) => c.split(";")[0])
    .join("; ");
}

async function setupUserWithWorkspaces(
  env: Env,
  email: string,
  name: string,
  bizName: string
) {
  const reg = await app.fetch(
    new Request("http://localhost:5173/api/auth/sign-up/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password: "Password123" }),
    }),
    env
  );
  const cookie = extractCookie(reg);
  const regJson = (await reg.json()) as { user: { id: string } };

  const onb = await app.fetch(
    new Request("http://localhost:5173/api/onboarding", {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        step: 8,
        completed: true,
        workspaceChoice: "both",
        businessName: bizName,
        businessCategory: "Online selling",
      }),
    }),
    env
  );
  const onbJson = (await onb.json()) as {
    workspaces: Array<{ id: string; type: string; name: string }>;
  };

  return {
    userId: regJson.user.id,
    cookie,
    personalWs: onbJson.workspaces.find((w) => w.type === "personal")!,
    businessWs: onbJson.workspaces.find((w) => w.type === "business")!,
  };
}

describe("Phase 2: Core AI Assistant, Multilingual Intelligence, Streaming, Tools & Security", () => {
  it("detects English, Filipino, and Taglish accurately and respects explicit language selection", () => {
    expect(detectMessageLanguage("Help me organize my weekly schedule.", "auto")).toBe("en");
    expect(
      detectMessageLanguage("Paano ko aayusin ang mga gawain ko ngayong linggo?", "auto")
    ).toBe("fil");
    expect(
      detectMessageLanguage("Help me organize yung business tasks ko for this week.", "auto")
    ).toBe("taglish");
    expect(
      detectMessageLanguage("Help me organize my weekly schedule.", "fil")
    ).toBe("fil");
  });

  it("validates model catalog, rejects unknown models, and strips internal reasoning from structured output", () => {
    expect(resolveModelSpec("@cf/zai-org/glm-4.7-flash").supportsToolCalls).toBe(true);
    expect(resolveModelSpec("@cf/aisingapore/gemma-sea-lion-v4-27b-it").role).toBe("secondary");
    expect(() => resolveModelSpec("@cf/invalid/unknown-model")).toThrow();

    const validated = validateStructuredAIOutput({
      response_type: "checklist",
      message: "Here is your checklist",
      language: "en",
      suggested_actions: ["Review"],
      requires_confirmation: false,
      reasoning: "HIDDEN INTERNAL THOUGHTS MUST BE STRIPPED",
      checklist: {
        title: "Daily Checklist",
        items: ["Pay bill", "Check inventory"],
      },
    });
    expect(validated.response_type).toBe("checklist");
    expect("reasoning" in validated).toBe(false);
  });

  it("rejects unauthenticated access to /api/assistant/health and /conversations", async () => {
    const { env } = createPhase2Env();
    const healthRes = await app.fetch(
      new Request("http://localhost:5173/api/assistant/health"),
      env
    );
    expect(healthRes.status).toBe(401);

    const listRes = await app.fetch(
      new Request("http://localhost:5173/api/assistant/conversations"),
      env
    );
    expect(listRes.status).toBe(401);
  });

  it("streams SSE tokens, persists conversation history in D1, supports rename/feedback/delete, and prevents cross-tenant access", async () => {
    const { env } = createPhase2Env();
    const userA = await setupUserWithWorkspaces(env, "a2@example.com", "Alice", "Alice Shop");
    const userB = await setupUserWithWorkspaces(env, "b2@example.com", "Bob", "Bob Shop");

    // Create conversation in Alice's Personal Desk
    const createRes = await app.fetch(
      new Request("http://localhost:5173/api/assistant/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: userA.cookie },
        body: JSON.stringify({ workspaceId: userA.personalWs.id }),
      }),
      env
    );
    expect(createRes.status).toBe(201);
    const { conversation } = (await createRes.json()) as {
      conversation: { id: string; workspaceId: string };
    };

    // Stream SSE response for Taglish prompt
    const streamRes = await app.fetch(
      new Request(
        `http://localhost:5173/api/assistant/conversations/${conversation.id}/messages/stream`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: userA.cookie },
          body: JSON.stringify({
            content: "Help me organize yung tasks ko this week?",
            language: "auto",
            clientRequestId: "req_unique_001",
          }),
        }
      ),
      env
    );
    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get("Content-Type")).toContain("text/event-stream");
    const sseText = await streamRes.text();
    expect(sseText).toContain("event: meta");
    expect(sseText).toContain("event: token");
    expect(sseText).toContain("event: structured");
    expect(sseText).toContain("event: done");

    // Duplicate clientRequestId returns deduplicated stream and does NOT double-charge usage
    const dupRes = await app.fetch(
      new Request(
        `http://localhost:5173/api/assistant/conversations/${conversation.id}/messages/stream`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: userA.cookie },
          body: JSON.stringify({
            content: "Help me organize yung tasks ko this week?",
            language: "auto",
            clientRequestId: "req_unique_001",
          }),
        }
      ),
      env
    );
    expect(dupRes.status).toBe(200);
    expect(await dupRes.text()).toContain('"deduplicated":true');

    // Verify usage count is 1 (not 2!)
    const usageRes = await app.fetch(
      new Request("http://localhost:5173/api/assistant/usage", {
        headers: { Cookie: userA.cookie },
      }),
      env
    );
    const usageJson = (await usageRes.json()) as {
      usage: { requestsToday: number; totalRequests: number };
    };
    expect(usageJson.usage.requestsToday).toBe(1);

    // Verify history persisted in D1 + auto-titled from first message
    const histRes = await app.fetch(
      new Request(`http://localhost:5173/api/assistant/conversations/${conversation.id}`, {
        headers: { Cookie: userA.cookie },
      }),
      env
    );
    expect(histRes.status).toBe(200);
    const histJson = (await histRes.json()) as {
      conversation: { title: string };
      messages: Array<{ id: string; role: string; status: string }>;
    };
    expect(histJson.conversation.title).toContain("Help me organize");
    expect(histJson.messages.length).toBe(2);
    expect(histJson.messages[1].status).toBe("completed");

    // Feedback on assistant message
    const fbRes = await app.fetch(
      new Request(
        `http://localhost:5173/api/assistant/conversations/${conversation.id}/messages/${histJson.messages[1].id}/feedback`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: userA.cookie },
          body: JSON.stringify({ feedback: "up" }),
        }
      ),
      env
    );
    expect(fbRes.status).toBe(200);

    // Cross-tenant security: User B MUST NOT read or stream to User A's conversation
    const bobRead = await app.fetch(
      new Request(`http://localhost:5173/api/assistant/conversations/${conversation.id}`, {
        headers: { Cookie: userB.cookie },
      }),
      env
    );
    expect(bobRead.status).toBe(403);

    // Workspace isolation: Alice's Business Desk conversation list must NOT contain Personal Desk conversation
    const bizConvsRes = await app.fetch(
      new Request(
        `http://localhost:5173/api/assistant/conversations?workspaceId=${userA.businessWs.id}`,
        { headers: { Cookie: userA.cookie } }
      ),
      env
    );
    const bizConvs = (await bizConvsRes.json()) as {
      conversations: Array<{ id: string }>;
    };
    expect(bizConvs.conversations.some((c) => c.id === conversation.id)).toBe(false);

    // Rename & Delete conversation
    const renameRes = await app.fetch(
      new Request(`http://localhost:5173/api/assistant/conversations/${conversation.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: userA.cookie },
        body: JSON.stringify({ title: "Weekly Plan Chat" }),
      }),
      env
    );
    expect(renameRes.status).toBe(200);

    const delRes = await app.fetch(
      new Request(`http://localhost:5173/api/assistant/conversations/${conversation.id}`, {
        method: "DELETE",
        headers: { Cookie: userA.cookie },
      }),
      env
    );
    expect(delRes.status).toBe(200);
  });

  it("enforces daily request limits, oversized input rejection, and non-silent live AI failure", async () => {
    const { env } = createPhase2Env({ AI_DAILY_REQUEST_LIMIT: "1" });
    const userA = await setupUserWithWorkspaces(env, "limit@example.com", "Lim", "Lim Store");

    const createRes = await app.fetch(
      new Request("http://localhost:5173/api/assistant/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: userA.cookie },
        body: JSON.stringify({ workspaceId: userA.businessWs.id }),
      }),
      env
    );
    const { conversation } = (await createRes.json()) as { conversation: { id: string } };

    // Oversized input rejected with 400
    const hugeRes = await app.fetch(
      new Request(
        `http://localhost:5173/api/assistant/conversations/${conversation.id}/messages/stream`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: userA.cookie },
          body: JSON.stringify({ content: "a".repeat(5000) }),
        }
      ),
      env
    );
    expect(hugeRes.status).toBe(400);

    // 1st request succeeds
    const r1 = await app.fetch(
      new Request(
        `http://localhost:5173/api/assistant/conversations/${conversation.id}/messages/stream`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: userA.cookie },
          body: JSON.stringify({ content: "Give me marketing ideas." }),
        }
      ),
      env
    );
    expect(r1.status).toBe(200);
    await r1.text();

    // 2nd request exceeds daily limit -> 429
    const r2 = await app.fetch(
      new Request(
        `http://localhost:5173/api/assistant/conversations/${conversation.id}/messages/stream`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: userA.cookie },
          body: JSON.stringify({ content: "Another question" }),
        }
      ),
      env
    );
    expect(r2.status).toBe(429);

    // Live AI failure NEVER silently returns mock output — emits SSE error event
    const liveFail = createPhase2Env({
      AI_MODE: "live",
      AI: {
        run: vi.fn().mockRejectedValue(new Error("Simulated Workers AI outage")),
      } as unknown as Ai,
    });
    const liveUser = await setupUserWithWorkspaces(
      liveFail.env,
      "live@example.com",
      "Live",
      "Live Shop"
    );
    const liveConvRes = await app.fetch(
      new Request("http://localhost:5173/api/assistant/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: liveUser.cookie },
        body: JSON.stringify({ workspaceId: liveUser.personalWs.id }),
      }),
      liveFail.env
    );
    const { conversation: liveConv } = (await liveConvRes.json()) as {
      conversation: { id: string };
    };
    const liveStreamRes = await app.fetch(
      new Request(
        `http://localhost:5173/api/assistant/conversations/${liveConv.id}/messages/stream`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: liveUser.cookie },
          body: JSON.stringify({ content: "Hello" }),
        }
      ),
      liveFail.env
    );
    const liveSse = await liveStreamRes.text();
    expect(liveSse).toContain("event: error");
    expect(liveSse).not.toContain("event: done");
  });

  it("enforces Tool Registry security: executes allowed read-only tools and rejects unknown/excess tool calls", async () => {
    const { env, db } = createPhase2Env();
    const userA = await setupUserWithWorkspaces(env, "tool@example.com", "Tool", "Tool Biz");

    const ctx = {
      db,
      conversationId: "conv_1",
      workspace: {
        user: { id: userA.userId, email: "tool@example.com", name: "Tool", isDemo: false },
        workspaceId: userA.businessWs.id,
        workspaceType: "business" as const,
        workspaceName: userA.businessWs.name,
        role: "owner" as const,
        isOwner: true,
      },
    };

    const wsResult = await executeRegisteredTool("get_current_workspace", {}, ctx);
    expect((wsResult.workspace as { id: string }).id).toBe(userA.businessWs.id);

    const proposal = await executeRegisteredTool(
      "propose_user_action",
      {
        actionType: "plan_review",
        summary: "Review weekly business plan",
        steps: ["Check stock", "Log sales"],
      },
      ctx
    );
    expect((proposal.proposal as { executed: boolean }).executed).toBe(false);

    // Reject unknown/write tools
    await expect(
      executeRegisteredTool("execute_raw_sql", { sql: "DROP TABLE users" }, ctx)
    ).rejects.toThrow();

    // Reject excess tool calls
    await expect(
      executeRegisteredTool("get_current_workspace", {}, ctx, {
        currentCallCount: 3,
        maxToolCalls: 3,
      })
    ).rejects.toThrow();
  });
});
