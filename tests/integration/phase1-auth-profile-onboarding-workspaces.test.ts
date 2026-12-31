// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/d1";
import { app } from "../../worker/index";
import type { DocumentQueueMessage, Env } from "../../worker-configuration";
import { schema, workspaceMembers } from "../../worker/db/schema";
import {
  clearDevEmailInbox,
  getDevEmailInboxForTests,
} from "../../src/server/email/email-service";
import { signupSchema } from "../../src/lib/validation/schemas";
import {
  createTestD1Database,
  createTestKV,
  createTestR2Bucket,
} from "../helpers/cloudflare-shims";

function createPhase1TestEnv() {
  const { d1 } = createTestD1Database();
  const { r2 } = createTestR2Bucket();
  const { kv } = createTestKV();

  const env: Env = {
    DB: d1,
    R2: r2,
    SOLVIA_CACHE: kv,
    AI: { run: vi.fn().mockResolvedValue({ response: "Mock AI" }) } as unknown as Ai,
    SOLVIA_DOCUMENT_QUEUE: {
      send: vi.fn(async () => undefined),
    } as unknown as Queue<DocumentQueueMessage>,
    APP_NAME: "SOLVIA AI",
    APP_ENV: "development",
    APP_URL: "http://localhost:5173",
    DEFAULT_TIMEZONE: "Asia/Manila",
    DEFAULT_CURRENCY: "PHP",
    DEMO_MODE: "false", // Enforce real Better Auth sessions in Phase 1 tests
    AI_PROVIDER: "demo",
    AI_MODEL: "@cf/meta/llama-3.1-8b-instruct",
    BETTER_AUTH_SECRET: "phase1-test-secret-with-at-least-32-characters-123",
  };

  return { env, db: drizzle(d1, { schema }) };
}

function extractCookieHeader(res: Response): string {
  const getSetCookie = (res.headers as unknown as { getSetCookie?: () => string[] })
    .getSetCookie;
  const rawCookies = getSetCookie
    ? getSetCookie.call(res.headers)
    : [res.headers.get("set-cookie") || ""];

  return rawCookies
    .filter(Boolean)
    .map((c) => c.split(";")[0])
    .join("; ");
}

async function registerAndGetCookie(
  env: Env,
  input: { name: string; email: string; password: string }
) {
  const res = await app.fetch(
    new Request("http://localhost:5173/api/auth/sign-up/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    }),
    env
  );
  const body = (await res.json()) as { user?: { id: string; email: string } };
  return { res, body, cookie: extractCookieHeader(res) };
}

describe("Phase 1: Better Auth, Profiles, Onboarding, Workspaces & Cross-Tenant Isolation", () => {
  beforeEach(() => {
    clearDevEmailInbox();
  });

  it("validates registration rules: rejects invalid email, weak password, and mismatched passwords", () => {
    expect(
      signupSchema.safeParse({
        fullName: "Maria",
        email: "bad-email",
        password: "Password1",
        confirmPassword: "Password1",
      }).success
    ).toBe(false);

    expect(
      signupSchema.safeParse({
        fullName: "Maria",
        email: "maria@example.com",
        password: "short",
        confirmPassword: "short",
      }).success
    ).toBe(false);

    expect(
      signupSchema.safeParse({
        fullName: "Maria",
        email: "maria@example.com",
        password: "Password1",
        confirmPassword: "Password2",
      }).success
    ).toBe(false);
  });

  it("supports full Better Auth lifecycle: register, email verification, login, bad login, password reset, and logout", async () => {
    const { env } = createPhase1TestEnv();

    // Unauthenticated request must be rejected with 401
    const unauthRes = await app.fetch(
      new Request("http://localhost:5173/api/profile"),
      env
    );
    expect(unauthRes.status).toBe(401);

    // Register User
    const { res: regRes, cookie } = await registerAndGetCookie(env, {
      name: "Maria Santos",
      email: "maria.p1@example.com",
      password: "Password123",
    });
    expect(regRes.status).toBe(200);
    expect(cookie).toContain("better-auth.session_token");

    // Email verification email was logged via dev email adapter
    const inbox = getDevEmailInboxForTests();
    const verifyMail = inbox.find((m) => m.kind === "email_verification");
    expect(verifyMail).toBeDefined();
    expect(verifyMail?.actionUrl).toContain("/verify-email?token=");

    // Verify email token through Better Auth
    const token = new URL(verifyMail!.actionUrl!).searchParams.get("token")!;
    const verifyRes = await app.fetch(
      new Request(
        `http://localhost:5173/api/auth/verify-email?token=${encodeURIComponent(token)}`
      ),
      env
    );
    expect(verifyRes.status).toBe(200);

    // Reject incorrect credentials
    const badLogin = await app.fetch(
      new Request("http://localhost:5173/api/auth/sign-in/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "maria.p1@example.com",
          password: "WrongPassword99",
        }),
      }),
      env
    );
    expect(badLogin.status).toBe(401);

    // Successful login
    const goodLogin = await app.fetch(
      new Request("http://localhost:5173/api/auth/sign-in/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "maria.p1@example.com",
          password: "Password123",
        }),
      }),
      env
    );
    expect(goodLogin.status).toBe(200);
    const loginCookie = extractCookieHeader(goodLogin);

    // Password recovery workflow
    const forgotRes = await app.fetch(
      new Request("http://localhost:5173/api/auth/request-password-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "maria.p1@example.com",
          redirectTo: "http://localhost:5173/reset-password",
        }),
      }),
      env
    );
    expect(forgotRes.status).toBe(200);

    const resetMail = getDevEmailInboxForTests().find((m) => m.kind === "password_reset");
    expect(resetMail?.actionUrl).toContain("/reset-password?token=");
    const resetToken = new URL(resetMail!.actionUrl!).searchParams.get("token")!;

    const resetRes = await app.fetch(
      new Request("http://localhost:5173/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: resetToken,
          newPassword: "NewPassword456",
        }),
      }),
      env
    );
    expect(resetRes.status).toBe(200);

    // Logout invalidates session
    const logoutRes = await app.fetch(
      new Request("http://localhost:5173/api/auth/sign-out", {
        method: "POST",
        headers: { Cookie: loginCookie },
      }),
      env
    );
    expect(logoutRes.status).toBe(200);

    const afterLogout = await app.fetch(
      new Request("http://localhost:5173/api/profile", {
        headers: { Cookie: loginCookie },
      }),
      env
    );
    expect(afterLogout.status).toBe(401);
  });

  it("supports Profile, Preferences, and resumable/idempotent Onboarding without duplicate Personal Desk", async () => {
    const { env } = createPhase1TestEnv();
    const { cookie } = await registerAndGetCookie(env, {
      name: "Juan Dela Cruz",
      email: "juan@example.com",
      password: "Password123",
    });

    // Read & update profile
    const getProf = await app.fetch(
      new Request("http://localhost:5173/api/profile", {
        headers: { Cookie: cookie },
      }),
      env
    );
    expect(getProf.status).toBe(200);
    const profData = (await getProf.json()) as {
      profile: { countryCode: string; currency: string; timezone: string };
    };
    expect(profData.profile.countryCode).toBe("PH");
    expect(profData.profile.currency).toBe("PHP");
    expect(profData.profile.timezone).toBe("Asia/Manila");

    // Reject invalid currency
    const badProf = await app.fetch(
      new Request("http://localhost:5173/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ currency: "INVALID" }),
      }),
      env
    );
    expect(badProf.status).toBe(400);

    // Update profile & preferences
    const okProf = await app.fetch(
      new Request("http://localhost:5173/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ displayName: "Kuya Juan", language: "fil", currency: "PHP" }),
      }),
      env
    );
    expect(okProf.status).toBe(200);

    const prefRes = await app.fetch(
      new Request("http://localhost:5173/api/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ theme: "dark", language: "fil" }),
      }),
      env
    );
    expect(prefRes.status).toBe(200);

    // Save mid-onboarding progress (step 4) and resume
    const saveMid = await app.fetch(
      new Request("http://localhost:5173/api/onboarding", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ step: 4, language: "fil", countryCode: "PH", currency: "PHP" }),
      }),
      env
    );
    expect(saveMid.status).toBe(200);

    const resume = await app.fetch(
      new Request("http://localhost:5173/api/onboarding", {
        headers: { Cookie: cookie },
      }),
      env
    );
    const resumeData = (await resume.json()) as {
      onboarding: { step: number; completed: boolean };
    };
    expect(resumeData.onboarding.step).toBe(4);
    expect(resumeData.onboarding.completed).toBe(false);

    // Complete onboarding twice — must NOT create duplicate Personal Desk
    for (let i = 0; i < 2; i++) {
      const done = await app.fetch(
        new Request("http://localhost:5173/api/onboarding", {
          method: "PUT",
          headers: { "Content-Type": "application/json", Cookie: cookie },
          body: JSON.stringify({
            step: 8,
            completed: true,
            language: "fil",
            country: "Philippines",
            countryCode: "PH",
            currency: "PHP",
            workspaceChoice: "both",
            businessName: "Juan Sari-Sari Store",
            businessCategory: "Retail",
          }),
        }),
        env
      );
      expect(done.status).toBe(200);
    }

    const wsListRes = await app.fetch(
      new Request("http://localhost:5173/api/workspaces", {
        headers: { Cookie: cookie },
      }),
      env
    );
    const wsList = (await wsListRes.json()) as {
      workspaces: Array<{ id: string; type: string; name: string }>;
    };
    expect(wsList.workspaces.filter((w) => w.type === "personal").length).toBe(1);
    expect(wsList.workspaces.filter((w) => w.type === "business").length).toBe(1);
  });

  it("enforces strict Cross-Tenant Security and Role Permissions via direct API requests between User A and User B", async () => {
    const { env, db } = createPhase1TestEnv();

    const userA = await registerAndGetCookie(env, {
      name: "User A",
      email: "user.a@example.com",
      password: "Password123",
    });
    const userB = await registerAndGetCookie(env, {
      name: "User B",
      email: "user.b@example.com",
      password: "Password123",
    });

    // User A completes onboarding -> Personal Desk A + Business Workspace A
    const onbA = await app.fetch(
      new Request("http://localhost:5173/api/onboarding", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: userA.cookie },
        body: JSON.stringify({
          step: 8,
          completed: true,
          workspaceChoice: "both",
          businessName: "User A Bakery",
          businessCategory: "Food and beverage",
        }),
      }),
      env
    );
    const onbAData = (await onbA.json()) as {
      workspaces: Array<{ id: string; type: string; name: string }>;
    };
    const personalA = onbAData.workspaces.find((w) => w.type === "personal")!;
    const businessA = onbAData.workspaces.find((w) => w.type === "business")!;

    // User A creates a SECOND business workspace (multiple business workspaces supported)
    const biz2Res = await app.fetch(
      new Request("http://localhost:5173/api/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: userA.cookie },
        body: JSON.stringify({
          name: "User A Online Shop",
          type: "business",
          businessCategory: "Online selling",
          currency: "PHP",
        }),
      }),
      env
    );
    expect(biz2Res.status).toBe(201);
    const { workspace: businessA2 } = (await biz2Res.json()) as {
      workspace: { id: string };
    };

    // User A switches, renames, archives, and restores Business A2
    const swRes = await app.fetch(
      new Request("http://localhost:5173/api/workspaces/active", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: userA.cookie },
        body: JSON.stringify({ workspaceId: businessA2.id }),
      }),
      env
    );
    expect(swRes.status).toBe(200);

    const renameRes = await app.fetch(
      new Request(`http://localhost:5173/api/workspaces/${businessA2.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: userA.cookie },
        body: JSON.stringify({ name: "User A Renamed Shop" }),
      }),
      env
    );
    expect(renameRes.status).toBe(200);

    const archRes = await app.fetch(
      new Request(`http://localhost:5173/api/workspaces/${businessA2.id}/archive`, {
        method: "POST",
        headers: { Cookie: userA.cookie },
      }),
      env
    );
    expect(archRes.status).toBe(200);

    const restRes = await app.fetch(
      new Request(`http://localhost:5173/api/workspaces/${businessA2.id}/restore`, {
        method: "POST",
        headers: { Cookie: userA.cookie },
      }),
      env
    );
    expect(restRes.status).toBe(200);

    // =========================================================================
    // CROSS-TENANT ATTACKS: User B tries to access User A's workspaces & profile
    // =========================================================================
    const bReadA = await app.fetch(
      new Request(`http://localhost:5173/api/workspaces/${businessA.id}`, {
        headers: { Cookie: userB.cookie },
      }),
      env
    );
    expect(bReadA.status).toBe(403);

    const bPatchA = await app.fetch(
      new Request(`http://localhost:5173/api/workspaces/${businessA.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: userB.cookie },
        body: JSON.stringify({ name: "Hacked by User B" }),
      }),
      env
    );
    expect(bPatchA.status).toBe(403);

    const bSwitchToA = await app.fetch(
      new Request("http://localhost:5173/api/workspaces/active", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: userB.cookie },
        body: JSON.stringify({ workspaceId: businessA.id }),
      }),
      env
    );
    expect(bSwitchToA.status).toBe(403);

    const bTasksA = await app.fetch(
      new Request(`http://localhost:5173/api/workspaces/${personalA.id}/tasks`, {
        headers: { Cookie: userB.cookie },
      }),
      env
    );
    expect(bTasksA.status).toBe(403);

    // User B attempting to spoof userId in PATCH /api/profile only updates User B, never User A
    await app.fetch(
      new Request("http://localhost:5173/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: userB.cookie },
        body: JSON.stringify({
          userId: userA.body.user?.id,
          displayName: "Spoofed Name",
        }),
      }),
      env
    );
    const checkProfileA = await app.fetch(
      new Request("http://localhost:5173/api/profile", {
        headers: { Cookie: userA.cookie },
      }),
      env
    );
    const profAJson = (await checkProfileA.json()) as {
      profile: { displayName: string };
    };
    expect(profAJson.profile.displayName).not.toBe("Spoofed Name");

    // MEMBER ROLE LIMITATION: Add User B as a 'member' in Business A
    const nowIso = new Date().toISOString();
    await db.insert(workspaceMembers).values({
      id: crypto.randomUUID(),
      workspaceId: businessA.id,
      userId: userB.body.user!.id,
      role: "member",
      status: "active",
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    // Member can read workspace details, but CANNOT edit settings or archive
    const memberRead = await app.fetch(
      new Request(`http://localhost:5173/api/workspaces/${businessA.id}`, {
        headers: { Cookie: userB.cookie },
      }),
      env
    );
    expect(memberRead.status).toBe(200);

    const memberEdit = await app.fetch(
      new Request(`http://localhost:5173/api/workspaces/${businessA.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: userB.cookie },
        body: JSON.stringify({ name: "Member Trying To Rename" }),
      }),
      env
    );
    expect(memberEdit.status).toBe(403);

    const memberArchive = await app.fetch(
      new Request(`http://localhost:5173/api/workspaces/${businessA.id}/archive`, {
        method: "POST",
        headers: { Cookie: userB.cookie },
      }),
      env
    );
    expect(memberArchive.status).toBe(403);
  });
});
