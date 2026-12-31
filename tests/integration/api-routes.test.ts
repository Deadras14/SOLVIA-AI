// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { app } from "../../worker/index";
import type { DocumentQueueMessage, Env } from "../../worker-configuration";
import {
  DEMO_BUSINESS_WORKSPACE_ID,
  DEMO_PERSONAL_WORKSPACE_ID,
} from "../../worker/lib/auth-guard";
import {
  createTestD1Database,
  createTestKV,
  createTestR2Bucket,
} from "../helpers/cloudflare-shims";

function createTestEnv() {
  const { d1 } = createTestD1Database();
  const { r2, store } = createTestR2Bucket();
  const { kv } = createTestKV();
  const queuedMessages: DocumentQueueMessage[] = [];

  const env: Env = {
    DB: d1,
    R2: r2,
    SOLVIA_CACHE: kv,
    AI: {
      run: vi.fn().mockResolvedValue({ response: "Mock Workers AI" }),
    } as unknown as Ai,
    SOLVIA_DOCUMENT_QUEUE: {
      send: vi.fn(async (msg: DocumentQueueMessage) => {
        queuedMessages.push(msg);
      }),
    } as unknown as Queue<DocumentQueueMessage>,
    APP_NAME: "SOLVIA AI",
    APP_ENV: "development",
    APP_URL: "http://localhost:5173",
    DEFAULT_TIMEZONE: "Asia/Manila",
    DEFAULT_CURRENCY: "PHP",
    DEMO_MODE: "true",
    AI_PROVIDER: "demo",
    AI_MODEL: "@cf/meta/llama-3.1-8b-instruct",
    BETTER_AUTH_SECRET: "test-secret-for-vitest-at-least-32-characters",
  };

  return { env, r2Store: store, queuedMessages };
}

describe("Cloudflare Worker Hono API Integration Tests", () => {
  it("GET /api/health returns Cloudflare bindings and Asia/Manila config", async () => {
    const { env } = createTestEnv();
    const res = await app.fetch(new Request("http://localhost:5173/api/health"), env);
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      status: string;
      timezone: string;
      bindings: { d1: boolean; r2: boolean; kv: boolean; queues: boolean };
    };
    expect(json.status).toBe("ok");
    expect(json.timezone).toBe("Asia/Manila");
    expect(json.bindings.d1).toBe(true);
    expect(json.bindings.r2).toBe(true);
    expect(json.bindings.kv).toBe(true);
    expect(json.bindings.queues).toBe(true);
  });

  it("rejects unauthenticated requests to protected workspace endpoints with 401", async () => {
    const { env } = createTestEnv();
    const res = await app.fetch(
      new Request(`http://localhost:5173/api/workspaces/${DEMO_PERSONAL_WORKSPACE_ID}/tasks`),
      env
    );
    expect(res.status).toBe(401);
  });

  it("POST /api/ai/chat enforces workspace type and returns proposed sale draft", async () => {
    const { env } = createTestEnv();

    // Cross-type violation: Business prompt sent to Personal workspace ID -> 403
    const badRes = await app.fetch(
      new Request("http://localhost:5173/api/ai/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Solvia-Demo": "true",
        },
        body: JSON.stringify({
          workspaceId: DEMO_PERSONAL_WORKSPACE_ID,
          workspaceType: "business",
          language: "en",
          message: "I sold 8 drinks for 85 pesos each.",
        }),
      }),
      env
    );
    expect(badRes.status).toBe(403);

    // Authorized Business Desk call -> 200 with proposedAction
    const okRes = await app.fetch(
      new Request("http://localhost:5173/api/ai/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Solvia-Demo": "true",
        },
        body: JSON.stringify({
          workspaceId: DEMO_BUSINESS_WORKSPACE_ID,
          workspaceType: "business",
          language: "en",
          message: "I sold 8 drinks for 85 pesos each.",
        }),
      }),
      env
    );
    expect(okRes.status).toBe(200);
    const data = (await okRes.json()) as {
      proposedAction: { kind: string; totalAmount: number };
    };
    expect(data.proposedAction.kind).toBe("create_business_sale");
    expect(data.proposedAction.totalAmount).toBe(680);
  });

  it("uploads a private document to R2, enqueues a Queue job, streams download, and blocks cross-workspace download", async () => {
    const { env, r2Store, queuedMessages } = createTestEnv();

    const formData = new FormData();
    formData.append(
      "file",
      new File(["%PDF-1.4 sample receipt"], "meralco.pdf", {
        type: "application/pdf",
      })
    );
    formData.append("category", "receipt");

    const uploadRes = await app.fetch(
      new Request(
        `http://localhost:5173/api/workspaces/${DEMO_PERSONAL_WORKSPACE_ID}/documents`,
        {
          method: "POST",
          headers: { "X-Solvia-Demo": "true" },
          body: formData,
        }
      ),
      env
    );
    expect(uploadRes.status).toBe(201);
    const { document } = (await uploadRes.json()) as {
      document: { id: string; fileName: string };
    };
    expect(document.fileName).toBe("meralco.pdf");
    expect(r2Store.size).toBe(1);
    expect(queuedMessages.length).toBe(1);

    // Authorized download from Personal workspace succeeds
    const dlRes = await app.fetch(
      new Request(
        `http://localhost:5173/api/workspaces/${DEMO_PERSONAL_WORKSPACE_ID}/documents/${document.id}/download`,
        { headers: { "X-Solvia-Demo": "true" } }
      ),
      env
    );
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers.get("Cache-Control")).toContain("private");

    // Cross-workspace download attempt using Business workspace ID returns 404
    const crossRes = await app.fetch(
      new Request(
        `http://localhost:5173/api/workspaces/${DEMO_BUSINESS_WORKSPACE_ID}/documents/${document.id}/download`,
        { headers: { "X-Solvia-Demo": "true" } }
      ),
      env
    );
    expect(crossRes.status).toBe(404);

    // Delete removes object from R2
    const delRes = await app.fetch(
      new Request(
        `http://localhost:5173/api/workspaces/${DEMO_PERSONAL_WORKSPACE_ID}/documents/${document.id}`,
        { method: "DELETE", headers: { "X-Solvia-Demo": "true" } }
      ),
      env
    );
    expect(delRes.status).toBe(200);
    expect(r2Store.size).toBe(0);
  });
});
