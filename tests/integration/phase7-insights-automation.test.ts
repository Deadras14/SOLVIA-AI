// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, beforeEach, expect, vi } from "vitest";
import { app } from "../../worker/index";
import { evaluateConditions } from "../../src/lib/automation/constants";
import {
  createTestD1Database,
  createTestKV,
  createTestR2Bucket,
} from "../helpers/cloudflare-shims";

const AUTO = "/api/automation";
const BIZ = "/api/business";
const BIZ_WS = "00000000-0000-4000-8000-000000000012";
const OTHER_WS = "00000000-0000-4000-8000-000000000013";

function createEnv() {
  const { d1 } = createTestD1Database();
  const { r2 } = createTestR2Bucket();
  const { kv } = createTestKV();
  return {
    DB: d1,
    R2: r2,
    SOLVIA_CACHE: kv,
    AI: { run: vi.fn().mockResolvedValue({ response: "AI ok" }) },
    SOLVIA_DOCUMENT_QUEUE: { send: vi.fn(async () => {}) },
    SOLVIA_REMINDER_QUEUE: { send: vi.fn(async () => {}) },
    APP_NAME: "SOLVIA AI",
    APP_ENV: "development",
    APP_URL: "http://localhost:5173",
    DEFAULT_TIMEZONE: "Asia/Manila",
    DEFAULT_CURRENCY: "PHP",
    DEMO_MODE: "true",
    AI_MODE: "mock",
    AI_PROVIDER: "demo",
    AI_CHAT_MODEL: "@cf/zai-org/glm-4.7-flash",
    AI_SECONDARY_MODEL: "@cf/aisingapore/gemma-sea-lion-v4-27b-it",
    AI_MODEL: "@cf/zai-org/glm-4.7-flash",
    AI_MAX_OUTPUT_TOKENS: "800",
    AI_MAX_HISTORY_MESSAGES: "12",
    AI_MAX_TOOL_CALLS: "3",
    AI_DAILY_REQUEST_LIMIT: "100",
    BETTER_AUTH_SECRET: "phase7-test-secret-with-at-least-32-characters-xyz",
  };
}

function makeClient(env: ReturnType<typeof createEnv>, ws = BIZ_WS) {
  const headers = {
    "X-Solvia-Demo": "true",
    "X-Workspace-Id": ws,
    "Content-Type": "application/json",
  };
  const send = async (method: string, path: string, body?: unknown) => {
    const res = await app.fetch(
      new Request(`http://localhost:5173${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      }),
      env
    );
    const ct = res.headers.get("content-type") || "";
    const data = (ct.includes("json") ? await res.json().catch(() => null) : await res.text()) as any;
    return { status: res.status, data, headers: res.headers };
  };
  return {
    get: (p: string) => send("GET", p),
    post: (p: string, b?: unknown) => send("POST", p, b),
    patch: (p: string, b?: unknown) => send("PATCH", p, b),
    del: (p: string) => send("DELETE", p),
  };
}

describe("Phase 7 — AI Insights, Automations, Approvals & Reports", () => {
  let env: ReturnType<typeof createEnv>;
  let api: ReturnType<typeof makeClient>;
  let other: ReturnType<typeof makeClient>;

  beforeEach(() => {
    env = createEnv();
    api = makeClient(env, BIZ_WS);
    other = makeClient(env, OTHER_WS);
  });

  it("evaluates AND/OR allowlisted conditions safely and blocks unknown fields", () => {
    expect(
      evaluateConditions(
        {
          logic: "AND",
          conditions: [
            { field: "isActive", operator: "equals", value: true },
            { field: "stockQuantity", operator: "lte", value: 5 },
          ],
        },
        { isActive: true, stockQuantity: 3 }
      )
    ).toBe(true);

    expect(
      evaluateConditions(
        {
          logic: "OR",
          conditions: [
            { field: "category", operator: "equals", value: "utilities" },
            { field: "amountMinor", operator: "gt", value: 500000 },
          ],
        },
        { category: "rent", amountMinor: 600000 }
      )
    ).toBe(true);

    // Non-allowlisted field always evaluates to false (never runs arbitrary code).
    expect(
      evaluateConditions(
        { logic: "AND", conditions: [{ field: "passwordHash", operator: "is_not_empty" }] },
        { passwordHash: "secret" }
      )
    ).toBe(false);
  });

  it("generates grounded business insights from real records and enforces tenant isolation", async () => {
    await api.post(`${BIZ}/transactions`, {
      transactionDate: "2026-12-31",
      items: [{ itemType: "custom", itemName: "Catering Order", quantity: 1, unitPriceMinor: 250000 }],
      paymentStatus: "paid",
    });

    const gen = await api.post(`${AUTO}/insights/generate`, { scope: "business" });
    expect(gen.status).toBe(201);
    expect(gen.data.insights[0].description).toContain("2,500.00");

    // Cross-workspace access must be blocked.
    const forbidden = await other.get(`${AUTO}/insights`);
    expect(forbidden.status).toBe(403);
  });

  it("supports workflows, idempotent runs, approval gating, double-approve prevention, and notifications", async () => {
    const wf = await api.post(`${AUTO}/workflows`, {
      name: "Low-stock PO draft",
      triggerType: "business.low_stock",
      conditionConfig: {
        logic: "AND",
        conditions: [{ field: "isActive", operator: "equals", value: true }],
      },
      actions: [{ type: "business.create_po_draft", title: "Reorder Coffee Beans" }],
      status: "active",
    });
    expect(wf.status).toBe(201);
    const wfId = wf.data.workflow.id;

    // Condition fails -> skipped
    const skipped = await api.post(`${AUTO}/workflows/${wfId}/run`, {
      idempotencyKey: "run-skip-1",
      payload: { isActive: false },
    });
    expect(skipped.status).toBe(200);
    expect(skipped.data.execution.status).toBe("skipped");

    // Condition matches -> awaiting_approval
    const run = await api.post(`${AUTO}/workflows/${wfId}/run`, {
      idempotencyKey: "run-ok-1",
      payload: { isActive: true },
    });
    expect(run.status).toBe(201);
    expect(run.data.awaitingApproval).toBe(true);
    expect(run.data.execution.status).toBe("awaiting_approval");

    // Duplicate idempotencyKey returns existing execution without duplicating approval
    const dup = await api.post(`${AUTO}/workflows/${wfId}/run`, {
      idempotencyKey: "run-ok-1",
      payload: { isActive: true },
    });
    expect(dup.status).toBe(200);
    expect(dup.data.duplicate).toBe(true);

    const approvals = await api.get(`${AUTO}/approvals?status=pending`);
    expect(approvals.data.approvals.length).toBe(1);
    const approvalId = approvals.data.approvals[0].id;

    const approved = await api.post(`${AUTO}/approvals/${approvalId}/approve`);
    expect(approved.status).toBe(200);
    expect(approved.data.status).toBe("approved");

    // Double-approve is blocked
    const again = await api.post(`${AUTO}/approvals/${approvalId}/approve`);
    expect(again.status).toBe(409);

    // Notifications recorded
    const notifs = await api.get(`${AUTO}/notifications`);
    expect(notifs.data.unreadCount).toBeGreaterThanOrEqual(1);
    await api.post(`${AUTO}/notifications/read-all`);
    const notifsAfter = await api.get(`${AUTO}/notifications`);
    expect(notifsAfter.data.unreadCount).toBe(0);
  });

  it("generates AI management reports and exports CSV", async () => {
    const gen = await api.post(`${AUTO}/reports/generate`, {
      prompt: "Summarize my business this month",
    });
    expect(gen.status).toBe(201);
    const reportId = gen.data.report.id;
    expect(gen.data.report.narrative).toContain("Not an audited statement");

    const csv = await api.get(`${AUTO}/reports/${reportId}/csv`);
    expect(csv.status).toBe(200);
    expect(csv.headers.get("content-type")).toContain("text/csv");
    expect(String(csv.data)).toContain("Metric,Value");
  });
});
