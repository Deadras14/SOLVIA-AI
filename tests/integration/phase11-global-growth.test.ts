// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, beforeEach, expect, vi } from "vitest";
import { app } from "../../worker/index";
import { formatGlobalCurrency, getCurrencyExponent } from "../../src/lib/global/currency";
import {
  createTestD1Database,
  createTestKV,
  createTestR2Bucket,
} from "../helpers/cloudflare-shims";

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
    BETTER_AUTH_SECRET: "phase11-test-secret-with-at-least-32-characters-xyz",
    BILLING_ADMIN_EMAILS: "maria.santos@demo.solvia.ai",
  };
}

describe("Phase 11 — Global Expansion, Multi-Currency, Referrals, Support & Blog", () => {
  let env: ReturnType<typeof createEnv>;
  const headers = { "X-Solvia-Demo": "true", "Content-Type": "application/json" };

  beforeEach(() => {
    env = createEnv();
  });

  it("handles 2-decimal and 0-decimal currencies accurately", () => {
    expect(getCurrencyExponent("PHP")).toBe(2);
    expect(getCurrencyExponent("JPY")).toBe(0);
    expect(getCurrencyExponent("KRW")).toBe(0);
    expect(formatGlobalCurrency(49900, "PHP", "en-PH")).toContain("499.00");
    expect(formatGlobalCurrency(700, "JPY", "ja-JP")).not.toContain(".00");
  });

  it("serves country configurations (only PH active) and DB-driven localized pricing", async () => {
    const mRes = await app.fetch(new Request("http://localhost:5173/api/global/markets"), env);
    expect(mRes.status).toBe(200);
    const mJson = (await mRes.json()) as any;
    expect(mJson.markets.find((m: any) => m.countryCode === "PH").isActive).toBe(true);
    expect(mJson.markets.find((m: any) => m.countryCode === "US").isActive).toBe(false);

    const pRes = await app.fetch(new Request("http://localhost:5173/api/global/pricing?country=PH"), env);
    const pJson = (await pRes.json()) as any;
    expect(pJson.pricing.length).toBe(4);
    expect(pJson.pricing.find((p: any) => p.planSlug === "business-pro").priceMinor).toBe(49900);
  });

  it("blocks self-referrals, saves locale & marketing consent, creates support tickets, serves blog, and guards global admin", async () => {
    // Self-referral blocked
    const refRes = await app.fetch(new Request("http://localhost:5173/api/global/referrals", { headers }), env);
    const myCode = ((await refRes.json()) as any).code.referralCode;
    const self = await app.fetch(
      new Request("http://localhost:5173/api/global/referrals/redeem", {
        method: "POST",
        headers,
        body: JSON.stringify({ code: myCode }),
      }),
      env
    );
    expect(self.status).toBe(400);

    // Locale preference save & read
    await app.fetch(
      new Request("http://localhost:5173/api/global/locale", {
        method: "PUT",
        headers,
        body: JSON.stringify({ countryCode: "SG", language: "en", currency: "SGD", timezone: "Asia/Singapore" }),
      }),
      env
    );
    const loc = await app.fetch(new Request("http://localhost:5173/api/global/locale", { headers }), env);
    expect(((await loc.json()) as any).locale.currency).toBe("SGD");

    // Marketing consent
    const consent = await app.fetch(
      new Request("http://localhost:5173/api/global/consents", {
        method: "PUT",
        headers,
        body: JSON.stringify({ channel: "email", consentStatus: "opted_in" }),
      }),
      env
    );
    expect(consent.status).toBe(200);

    // Support ticket + reply
    const tRes = await app.fetch(
      new Request("http://localhost:5173/api/global/support/tickets", {
        method: "POST",
        headers,
        body: JSON.stringify({ subject: "Billing question", description: "Need help with Maya checkout." }),
      }),
      env
    );
    expect(tRes.status).toBe(201);
    const ticketId = ((await tRes.json()) as any).ticket.id;
    const msgRes = await app.fetch(
      new Request(`http://localhost:5173/api/global/support/tickets/${ticketId}/messages`, {
        method: "POST",
        headers,
        body: JSON.stringify({ message: "Adding invoice number." }),
      }),
      env
    );
    expect(msgRes.status).toBe(201);

    // Public blog
    const blogRes = await app.fetch(new Request("http://localhost:5173/api/global/blog"), env);
    expect(((await blogRes.json()) as any).articles.length).toBeGreaterThanOrEqual(1);

    // Global admin metrics
    const admRes = await app.fetch(new Request("http://localhost:5173/api/global/admin/global", { headers }), env);
    expect(admRes.status).toBe(200);
    const admJson = (await admRes.json()) as any;
    expect(admJson.metrics.activeMarkets).toBe(1);
    expect(admJson.metrics.openSupportTickets).toBe(1);
  });
});
