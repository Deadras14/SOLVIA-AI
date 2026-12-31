// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, beforeEach, expect, vi } from "vitest";
import { drizzle } from "drizzle-orm/d1";
import { app } from "../../worker/index";
import { schema } from "../../worker/db/schema";
import { checkUsageLimit, recordUsage, requireEntitlement } from "../../src/server/billing/entitlements";
import {
  createTestD1Database,
  createTestKV,
  createTestR2Bucket,
} from "../helpers/cloudflare-shims";

const WEBHOOK_SECRET = "whsec_test_solvia_paymongo_secret_12345";
const DEMO_USER_ID = "00000000-0000-4000-8000-000000000001";

function createEnv() {
  const { d1 } = createTestD1Database();
  const { r2 } = createTestR2Bucket();
  const { kv } = createTestKV();
  return {
    DB: d1,
    R2: r2,
    SOLVIA_CACHE: kv,
    AI: { run: vi.fn().mockResolvedValue({ response: "ok" }) },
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
    BETTER_AUTH_SECRET: "phase8-test-secret-with-at-least-32-characters-xyz",
    PAYMONGO_WEBHOOK_SECRET: WEBHOOK_SECRET,
    BILLING_ADMIN_EMAILS: "maria.santos@demo.solvia.ai",
  };
}

async function signPaymongo(rawBody: string, secret: string, ts = "1700000000"): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${ts}.${rawBody}`));
  const hex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `t=${ts},te=${hex},li=`;
}

describe("Phase 8 — Subscriptions, Billing, Entitlements & PayMongo Webhooks", () => {
  let env: ReturnType<typeof createEnv>;
  const headers = { "X-Solvia-Demo": "true", "Content-Type": "application/json" };

  beforeEach(() => {
    env = createEnv();
  });

  it("serves database-driven PHP subscription plans", async () => {
    const res = await app.fetch(new Request("http://localhost:5173/api/billing/plans"), env);
    expect(res.status).toBe(200);
    const json = (await res.json()) as any;
    expect(json.plans.length).toBe(4);
    expect(json.plans.map((p: any) => p.slug)).toEqual([
      "free",
      "personal-plus",
      "business-pro",
      "business-premium",
    ]);
  });

  it("activates Free plan, enforces entitlements & idempotent usage limits", async () => {
    const act = await app.fetch(
      new Request("http://localhost:5173/api/billing/checkout", {
        method: "POST",
        headers,
        body: JSON.stringify({ planId: "plan_free" }),
      }),
      env
    );
    expect(act.status).toBe(200);
    const actJson = (await act.json()) as any;
    expect(actJson.activated).toBe(true);
    expect(actJson.status).toBe("free");

    const db = drizzle(env.DB, { schema });
    const invCheck = await requireEntitlement(db, DEMO_USER_ID, "inventory_features");
    expect(invCheck.allowed).toBe(false);

    // Record usage idempotently twice with same key -> counts only once
    await recordUsage({ db, userId: DEMO_USER_ID, usageType: "ai_messages", quantity: 10, idempotencyKey: "msg-1" });
    await recordUsage({ db, userId: DEMO_USER_ID, usageType: "ai_messages", quantity: 10, idempotencyKey: "msg-1" });
    const usage = await checkUsageLimit(db, DEMO_USER_ID, "ai_messages", 25);
    expect(usage.used).toBe(10);
    expect(usage.limit).toBe(30);
    expect(usage.allowed).toBe(false); // 10 + 25 > 30
  });

  it("never activates paid plans directly, rejects bad webhook sigs, activates on verified HMAC, deduplicates, and computes admin MRR", async () => {
    // 1. Checkout creates pending transaction ONLY
    const co = await app.fetch(
      new Request("http://localhost:5173/api/billing/checkout", {
        method: "POST",
        headers,
        body: JSON.stringify({ planId: "plan_business_pro" }),
      }),
      env
    );
    expect(co.status).toBe(202);
    const coJson = (await co.json()) as any;
    expect(coJson.activated).toBe(false);
    expect(coJson.status).toBe("pending_payment");
    const txId = coJson.transactionId;

    // 2. Reject invalid webhook signature
    const payload = JSON.stringify({
      data: {
        id: "evt_pm_001",
        attributes: {
          type: "checkout_session.payment.paid",
          data: {
            id: "pay_pm_001",
            attributes: {
              amount: 49900,
              currency: "PHP",
              payment_method_used: "gcash",
              metadata: {
                transactionId: txId,
                userId: DEMO_USER_ID,
                planId: "plan_business_pro",
              },
            },
          },
        },
      },
    });
    const badRes = await app.fetch(
      new Request("http://localhost:5173/api/billing/webhooks/paymongo", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Paymongo-Signature": "t=1700000000,te=deadbeef,li=" },
        body: payload,
      }),
      env
    );
    expect(badRes.status).toBe(401);

    // 3. Valid HMAC-SHA256 signature activates subscription & creates invoice
    const sig = await signPaymongo(payload, WEBHOOK_SECRET);
    const okRes = await app.fetch(
      new Request("http://localhost:5173/api/billing/webhooks/paymongo", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Paymongo-Signature": sig },
        body: payload,
      }),
      env
    );
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as any;
    expect(okJson.processed).toBe(true);

    // 4. Duplicate webhook event is safely ignored
    const dupRes = await app.fetch(
      new Request("http://localhost:5173/api/billing/webhooks/paymongo", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Paymongo-Signature": sig },
        body: payload,
      }),
      env
    );
    expect(dupRes.status).toBe(200);
    expect(((await dupRes.json()) as any).duplicate).toBe(true);

    // 5. Entitlement now granted + invoice created
    const db = drizzle(env.DB, { schema });
    expect((await requireEntitlement(db, DEMO_USER_ID, "inventory_features")).allowed).toBe(true);

    const invRes = await app.fetch(new Request("http://localhost:5173/api/billing/invoices", { headers }), env);
    expect(((await invRes.json()) as any).invoices.length).toBe(1);

    // 6. Admin MRR reflects confirmed Business Pro (₱499.00 = 49900 centavos)
    const adminRes = await app.fetch(new Request("http://localhost:5173/api/billing/admin/overview", { headers }), env);
    expect(adminRes.status).toBe(200);
    const adminJson = (await adminRes.json()) as any;
    expect(adminJson.metrics.activePaidSubscriptions).toBe(1);
    expect(adminJson.metrics.mrrMinor).toBe(49900);

    // 7. Cancel & reactivate lifecycle
    const cancelRes = await app.fetch(
      new Request("http://localhost:5173/api/billing/subscription/cancel", { method: "POST", headers }),
      env
    );
    expect(((await cancelRes.json()) as any).status).toBe("cancelled");
    const reactRes = await app.fetch(
      new Request("http://localhost:5173/api/billing/subscription/reactivate", { method: "POST", headers }),
      env
    );
    expect(((await reactRes.json()) as any).status).toBe("active");
  });
});
