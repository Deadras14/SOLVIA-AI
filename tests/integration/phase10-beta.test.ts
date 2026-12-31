// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, beforeEach, expect, vi } from "vitest";
import { app } from "../../worker/index";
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
    BETTER_AUTH_SECRET: "phase10-test-secret-with-at-least-32-characters-xyz",
    BILLING_ADMIN_EMAILS: "maria.santos@demo.solvia.ai",
  };
}

describe("Phase 10 — Pilot Launch, Beta Invitations, Feedback, Voting & Analytics", () => {
  let env: ReturnType<typeof createEnv>;
  const headers = { "X-Solvia-Demo": "true", "Content-Type": "application/json" };

  beforeEach(() => {
    env = createEnv();
  });

  it("creates hashed beta invites, redeems once, blocks double-redeem, and supports revocation", async () => {
    const createRes = await app.fetch(
      new Request("http://localhost:5173/api/beta/admin/invitations", {
        method: "POST",
        headers,
        body: JSON.stringify({ email: "pilot1@example.com", expiresInDays: 7 }),
      }),
      env
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as any;
    expect(created.oneTimeToken).toBeTruthy();

    // Admin overview never exposes tokenHash
    const ov = await app.fetch(new Request("http://localhost:5173/api/beta/admin/overview", { headers }), env);
    expect(ov.status).toBe(200);
    const ovJson = (await ov.json()) as any;
    expect(ovJson.invitations[0].tokenHash).toBeUndefined();

    // Redeem once -> active participant
    const r1 = await app.fetch(
      new Request("http://localhost:5173/api/beta/invitations/redeem", {
        method: "POST",
        headers,
        body: JSON.stringify({ token: created.oneTimeToken }),
      }),
      env
    );
    expect(r1.status).toBe(200);

    // Second redeem is blocked (one-time use)
    const r2 = await app.fetch(
      new Request("http://localhost:5173/api/beta/invitations/redeem", {
        method: "POST",
        headers,
        body: JSON.stringify({ token: created.oneTimeToken }),
      }),
      env
    );
    expect(r2.status).toBe(409);

    // Revoke blocks redemption
    const c2 = await app.fetch(
      new Request("http://localhost:5173/api/beta/admin/invitations", {
        method: "POST",
        headers,
        body: JSON.stringify({ email: "pilot2@example.com" }),
      }),
      env
    );
    const j2 = (await c2.json()) as any;
    await app.fetch(
      new Request(`http://localhost:5173/api/beta/admin/invitations/${j2.invitation.id}/revoke`, {
        method: "POST",
        headers,
      }),
      env
    );
    const rRevoked = await app.fetch(
      new Request("http://localhost:5173/api/beta/invitations/redeem", {
        method: "POST",
        headers,
        body: JSON.stringify({ token: j2.oneTimeToken }),
      }),
      env
    );
    expect(rRevoked.status).toBe(403);
  });

  it("handles feedback, bug reports, feature requests, duplicate vote prevention, analytics allowlist, and release notes", async () => {
    const fb = await app.fetch(
      new Request("http://localhost:5173/api/beta/feedback", {
        method: "POST",
        headers,
        body: JSON.stringify({
          category: "bug",
          title: "Mobile button spacing",
          description: "Spacing is tight at 360px on Reports.",
          reproSteps: "Open /app/business/reports at 360px width.",
        }),
      }),
      env
    );
    expect(fb.status).toBe(201);

    // Feature request + vote + duplicate vote blocked + unvote
    const fr = await app.fetch(
      new Request("http://localhost:5173/api/beta/feature-requests", {
        method: "POST",
        headers,
        body: JSON.stringify({
          title: "Dark mode toggle",
          description: "Allow switching between warm light and dark themes.",
        }),
      }),
      env
    );
    const frId = ((await fr.json()) as any).request.id;
    expect((await app.fetch(new Request(`http://localhost:5173/api/beta/feature-requests/${frId}/vote`, { method: "POST", headers }), env)).status).toBe(201);
    expect((await app.fetch(new Request(`http://localhost:5173/api/beta/feature-requests/${frId}/vote`, { method: "POST", headers }), env)).status).toBe(409);
    expect((await app.fetch(new Request(`http://localhost:5173/api/beta/feature-requests/${frId}/vote`, { method: "DELETE", headers }), env)).status).toBe(200);

    // Analytics allowlist accepts valid event & rejects unknown event
    expect((await app.fetch(new Request("http://localhost:5173/api/beta/analytics/event", { method: "POST", headers, body: JSON.stringify({ eventName: "personal.task_created" }) }), env)).status).toBe(201);
    expect((await app.fetch(new Request("http://localhost:5173/api/beta/analytics/event", { method: "POST", headers, body: JSON.stringify({ eventName: "leak.password_dump" }) }), env)).status).toBe(400);

    // Public release notes
    const rel = await app.fetch(new Request("http://localhost:5173/api/beta/releases"), env);
    expect(rel.status).toBe(200);
    expect(((await rel.json()) as any).releases.length).toBeGreaterThanOrEqual(1);
  });
});
