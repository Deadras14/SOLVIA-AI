// Phase 10 Hono API routes mounted under `/api/beta`.
// Covers Beta Invitations (SHA-256 hashed tokens, one-time redeem, revoke, expiry),
// Product Tour persistence, User Feedback & Bug Reports (private per user),
// Feature Requests & duplicate-proof Voting, Privacy-conscious Analytics,
// Release Notes, In-App Announcements, and Admin Beta Analytics.

import { Hono } from "hono";
import { and, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import type { Env } from "../../../worker-configuration";
import type { AuthVariables } from "../middleware/auth-middleware";
import { requireAuthMiddleware } from "../middleware/auth-middleware";
import { ensureDemoSeeded } from "../../../worker/db/seed-demo";
import {
  applicationReleases,
  betaInvitations,
  betaParticipants,
  featureRequests,
  featureRequestVotes,
  inAppAnnouncements,
  productAnalyticsEvents,
  profiles,
  schema,
  userFeedback,
  userProductTours,
} from "../../../worker/db/schema";

export const phase10Routes = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

function uid(): string {
  return crypto.randomUUID();
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomTokenHex(bytes = 24): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return [...arr].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function isAdmin(env: Env, email: string): boolean {
  const raw = (env as unknown as Record<string, string | undefined>).BILLING_ADMIN_EMAILS || "maria.santos@demo.solvia.ai";
  const allow = raw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return allow.includes(email.toLowerCase());
}

// Public release notes & published announcements
phase10Routes.get("/releases", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const releases = await db.select().from(applicationReleases).orderBy(desc(applicationReleases.publishedAt));
  return c.json({ releases });
});

phase10Routes.get("/announcements", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const rows = await db
    .select()
    .from(inAppAnnouncements)
    .where(eq(inAppAnnouncements.status, "published"))
    .orderBy(desc(inAppAnnouncements.publishedAt));
  return c.json({ announcements: rows });
});

// Require auth on all remaining endpoints
phase10Routes.use("/invitations/*", requireAuthMiddleware);
phase10Routes.use("/tours", requireAuthMiddleware);
phase10Routes.use("/tours/*", requireAuthMiddleware);
phase10Routes.use("/feedback", requireAuthMiddleware);
phase10Routes.use("/feedback/*", requireAuthMiddleware);
phase10Routes.use("/feature-requests", requireAuthMiddleware);
phase10Routes.use("/feature-requests/*", requireAuthMiddleware);
phase10Routes.use("/analytics/*", requireAuthMiddleware);
phase10Routes.use("/admin/*", requireAuthMiddleware);

// =============================================================================
// 1. Beta Invitation Redemption (one-time, expiring, hashed token)
// =============================================================================
phase10Routes.post("/invitations/redeem", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  if (authUser.isDemo) await ensureDemoSeeded(db);

  const parsed = z.object({ token: z.string().trim().min(10) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Valid invitation token is required." }, 400);

  const tokenHash = await sha256Hex(parsed.data.token);
  const [inv] = await db.select().from(betaInvitations).where(eq(betaInvitations.tokenHash, tokenHash)).limit(1);
  if (!inv) return c.json({ error: "Invalid invitation token." }, 404);
  if (inv.status === "revoked") return c.json({ error: "This invitation has been revoked." }, 403);
  if (inv.status === "accepted") return c.json({ error: "This invitation has already been redeemed." }, 409);

  const now = new Date().toISOString();
  if (inv.expiresAt < now) {
    await db.update(betaInvitations).set({ status: "expired" }).where(eq(betaInvitations.id, inv.id));
    return c.json({ error: "This invitation has expired." }, 410);
  }

  await db
    .update(betaInvitations)
    .set({ status: "accepted", redeemedBy: authUser.id, redeemedAt: now })
    .where(eq(betaInvitations.id, inv.id));

  await db
    .insert(betaParticipants)
    .values({ id: uid(), userId: authUser.id, status: "active", joinedAt: now, removedAt: null })
    .onConflictDoNothing();

  return c.json({ ok: true, status: "active" });
});

// =============================================================================
// 2. Guided Product Tours
// =============================================================================
phase10Routes.get("/tours", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const rows = await db.select().from(userProductTours).where(eq(userProductTours.userId, authUser.id));
  return c.json({ tours: rows });
});

phase10Routes.post("/tours/:name/complete", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const tourName = c.req.param("name").slice(0, 60);
  const now = new Date().toISOString();
  const [existing] = await db
    .select()
    .from(userProductTours)
    .where(and(eq(userProductTours.userId, authUser.id), eq(userProductTours.tourName, tourName)))
    .limit(1);
  if (existing) {
    await db.update(userProductTours).set({ completed: true, completedAt: now, updatedAt: now }).where(eq(userProductTours.id, existing.id));
  } else {
    await db.insert(userProductTours).values({
      id: uid(),
      userId: authUser.id,
      tourName,
      completed: true,
      completedAt: now,
      updatedAt: now,
    });
  }
  return c.json({ ok: true, tourName, completed: true });
});

// =============================================================================
// 3. Feedback & Bug Reports (strictly private per user unless admin)
// =============================================================================
phase10Routes.get("/feedback", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const rows = await db
    .select()
    .from(userFeedback)
    .where(eq(userFeedback.userId, authUser.id))
    .orderBy(desc(userFeedback.createdAt));
  return c.json({ feedback: rows });
});

const feedbackSchema = z.object({
  category: z.enum(["general", "bug", "feature_request", "usability", "performance", "other"]),
  title: z.string().trim().min(2).max(140),
  description: z.string().trim().min(5).max(2000),
  pageOrFeature: z.string().trim().max(120).optional(),
  reproSteps: z.string().trim().max(2000).optional(),
  expectedBehavior: z.string().trim().max(1000).optional(),
  actualBehavior: z.string().trim().max(1000).optional(),
  appVersion: z.string().trim().max(40).optional(),
  requestId: z.string().trim().max(80).optional(),
});

phase10Routes.post("/feedback", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  if (authUser.isDemo) await ensureDemoSeeded(db);

  const parsed = feedbackSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Please complete all required feedback fields.", details: parsed.error.flatten() }, 400);

  const now = new Date().toISOString();
  const row = {
    id: uid(),
    userId: authUser.id,
    workspaceId: c.req.header("x-workspace-id") || null,
    category: parsed.data.category,
    title: parsed.data.title,
    description: parsed.data.description,
    pageOrFeature: parsed.data.pageOrFeature ?? null,
    reproSteps: parsed.data.reproSteps ?? null,
    expectedBehavior: parsed.data.expectedBehavior ?? null,
    actualBehavior: parsed.data.actualBehavior ?? null,
    appVersion: parsed.data.appVersion ?? "0.10.0-beta",
    requestId: parsed.data.requestId ?? null,
    status: "submitted",
    createdAt: now,
    updatedAt: now,
  };
  await db.insert(userFeedback).values(row);
  return c.json({ feedback: row }, 201);
});

// =============================================================================
// 4. Feature Requests & Duplicate-Proof Voting
// =============================================================================
phase10Routes.get("/feature-requests", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const [reqs, votes] = await Promise.all([
    db.select().from(featureRequests).orderBy(desc(featureRequests.createdAt)),
    db.select().from(featureRequestVotes),
  ]);
  const counts = new Map<string, number>();
  const myVotes = new Set<string>();
  for (const v of votes) {
    counts.set(v.requestId, (counts.get(v.requestId) ?? 0) + 1);
    if (v.userId === authUser.id) myVotes.add(v.requestId);
  }
  return c.json({
    requests: reqs.map((r) => ({
      ...r,
      voteCount: counts.get(r.id) ?? 0,
      hasVoted: myVotes.has(r.id),
    })),
  });
});

phase10Routes.post("/feature-requests", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  if (authUser.isDemo) await ensureDemoSeeded(db);

  const parsed = z
    .object({
      title: z.string().trim().min(3).max(120),
      description: z.string().trim().min(5).max(1500),
      category: z.string().trim().max(40).default("general"),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid feature request." }, 400);

  const now = new Date().toISOString();
  const row = {
    id: uid(),
    userId: authUser.id,
    title: parsed.data.title,
    description: parsed.data.description,
    category: parsed.data.category,
    status: "under_consideration",
    createdAt: now,
    updatedAt: now,
  };
  await db.insert(featureRequests).values(row);
  return c.json({ request: row }, 201);
});

phase10Routes.post("/feature-requests/:id/vote", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const requestId = c.req.param("id");
  const [existing] = await db
    .select()
    .from(featureRequestVotes)
    .where(and(eq(featureRequestVotes.requestId, requestId), eq(featureRequestVotes.userId, authUser.id)))
    .limit(1);
  if (existing) {
    return c.json({ error: "You have already voted for this request.", code: "DUPLICATE_VOTE" }, 409);
  }
  await db.insert(featureRequestVotes).values({
    id: uid(),
    requestId,
    userId: authUser.id,
    createdAt: new Date().toISOString(),
  });
  return c.json({ ok: true, voted: true }, 201);
});

phase10Routes.delete("/feature-requests/:id/vote", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const requestId = c.req.param("id");
  await db
    .delete(featureRequestVotes)
    .where(and(eq(featureRequestVotes.requestId, requestId), eq(featureRequestVotes.userId, authUser.id)));
  return c.json({ ok: true, voted: false });
});

// =============================================================================
// 5. Privacy-Conscious Product Analytics
// =============================================================================
const ALLOWED_ANALYTICS_EVENTS = new Set([
  "account.registration_completed",
  "account.login_completed",
  "account.onboarding_completed",
  "personal.task_created",
  "personal.reminder_created",
  "personal.expense_created",
  "personal.budget_created",
  "business.transaction_created",
  "business.expense_created",
  "business.customer_created",
  "business.product_created",
  "business.po_created",
  "ai.request_completed",
  "ai.request_failed",
  "ai.recommendation_approved",
  "ai.recommendation_dismissed",
  "automation.workflow_created",
  "automation.workflow_activated",
  "automation.workflow_executed",
  "automation.workflow_failed",
  "billing.plan_viewed",
  "billing.checkout_initiated",
  "billing.payment_confirmed",
  "billing.subscription_changed",
]);

phase10Routes.post("/analytics/event", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const parsed = z
    .object({
      eventName: z.string().trim(),
      sessionIdentifier: z.string().trim().max(80).optional(),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success || !ALLOWED_ANALYTICS_EVENTS.has(parsed.data.eventName)) {
    return c.json({ error: "Event name is not in the privacy allowlist." }, 400);
  }
  await db.insert(productAnalyticsEvents).values({
    id: uid(),
    userId: authUser.id,
    workspaceId: c.req.header("x-workspace-id") || null,
    eventName: parsed.data.eventName,
    propertiesJson: "{}", // Intentionally strips free-form payloads to avoid PII leakage
    sessionIdentifier: parsed.data.sessionIdentifier ?? null,
    createdAt: new Date().toISOString(),
  });
  return c.json({ recorded: true }, 201);
});

// =============================================================================
// 6. Admin Beta Management & Analytics (Admin-Only)
// =============================================================================
phase10Routes.get("/admin/overview", async (c) => {
  const authUser = c.get("authUser");
  if (!isAdmin(c.env, authUser.email)) {
    return c.json({ error: "Platform administrator access required." }, 403);
  }
  const db = drizzle(c.env.DB, { schema });
  const [allProfiles, invs, parts, fbs, events] = await Promise.all([
    db.select({ id: profiles.id }).from(profiles),
    db.select().from(betaInvitations).orderBy(desc(betaInvitations.createdAt)),
    db.select().from(betaParticipants),
    db.select().from(userFeedback).orderBy(desc(userFeedback.createdAt)),
    db.select().from(productAnalyticsEvents).orderBy(desc(productAnalyticsEvents.createdAt)).limit(500),
  ]);

  const featureCounts: Record<string, number> = {};
  for (const e of events) {
    featureCounts[e.eventName] = (featureCounts[e.eventName] ?? 0) + 1;
  }

  return c.json({
    metrics: {
      totalRegisteredAccounts: allProfiles.length,
      activeBetaParticipants: parts.filter((p) => p.status === "active").length,
      pendingInvitations: invs.filter((i) => i.status === "pending").length,
      feedbackCount: fbs.length,
      bugReportCount: fbs.filter((f) => f.category === "bug").length,
      analyticsEventCount: events.length,
    },
    featureAdoption: featureCounts,
    invitations: invs.map((i) => ({ ...i, tokenHash: undefined })), // Never expose token hashes to UI
    feedback: fbs,
  });
});

phase10Routes.post("/admin/invitations", async (c) => {
  const authUser = c.get("authUser");
  if (!isAdmin(c.env, authUser.email)) {
    return c.json({ error: "Platform administrator access required." }, 403);
  }
  const parsed = z
    .object({
      email: z.string().trim().email(),
      expiresInDays: z.number().int().min(1).max(90).default(14),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Valid email is required." }, 400);

  const rawToken = randomTokenHex(24);
  const tokenHash = await sha256Hex(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + parsed.data.expiresInDays * 86400_000).toISOString();
  const db = drizzle(c.env.DB, { schema });
  const id = uid();
  await db.insert(betaInvitations).values({
    id,
    email: parsed.data.email.toLowerCase(),
    tokenHash,
    status: "pending",
    expiresAt,
    redeemedBy: null,
    redeemedAt: null,
    createdBy: authUser.id,
    createdAt: now.toISOString(),
  });
  return c.json({
    invitation: { id, email: parsed.data.email.toLowerCase(), status: "pending", expiresAt },
    oneTimeToken: rawToken, // Returned ONCE at creation; only hash is persisted in D1
  }, 201);
});

phase10Routes.post("/admin/invitations/:id/revoke", async (c) => {
  const authUser = c.get("authUser");
  if (!isAdmin(c.env, authUser.email)) {
    return c.json({ error: "Platform administrator access required." }, 403);
  }
  const db = drizzle(c.env.DB, { schema });
  await db.update(betaInvitations).set({ status: "revoked" }).where(eq(betaInvitations.id, c.req.param("id")));
  return c.json({ ok: true, status: "revoked" });
});
