// Phase 11 Hono API routes mounted under `/api/global`.
// Covers Global Market Configurations, Localized DB-Driven Pricing, User Locale
// Preferences, Referral Program (self-referral & duplicate guards + approval),
// Marketing Consent, Support Tickets, Blog CMS, and Global Admin Analytics.

import { Hono } from "hono";
import { and, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import type { Env } from "../../../worker-configuration";
import type { AuthVariables } from "../middleware/auth-middleware";
import { requireAuthMiddleware } from "../middleware/auth-middleware";
import { ensureDemoSeeded } from "../../../worker/db/seed-demo";
import {
  blogArticles,
  countryConfigurations,
  localizedPricing,
  marketingConsents,
  profiles,
  referralCodes,
  referralRewards,
  referrals,
  schema,
  subscriptionPlans,
  supportTicketMessages,
  supportTickets,
  userLocalePreferences,
  userSubscriptions,
} from "../../../worker/db/schema";

export const phase11Routes = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

function uid(): string {
  return crypto.randomUUID();
}

function isAdmin(env: Env, email: string): boolean {
  const raw = (env as unknown as Record<string, string | undefined>).BILLING_ADMIN_EMAILS || "maria.santos@demo.solvia.ai";
  return raw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean).includes(email.toLowerCase());
}

// Public endpoints: markets, localized pricing, published blog articles
phase11Routes.get("/markets", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const rows = await db.select().from(countryConfigurations);
  return c.json({
    markets: rows.map((m) => ({
      ...m,
      supportedLanguages: JSON.parse(m.supportedLanguagesJson || "[]"),
      supportedCurrencies: JSON.parse(m.supportedCurrenciesJson || "[]"),
      paymentMethods: JSON.parse(m.paymentMethodsJson || "[]"),
    })),
  });
});

phase11Routes.get("/pricing", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const country = (c.req.query("country") || "PH").toUpperCase();
  const [prices, plans] = await Promise.all([
    db.select().from(localizedPricing).where(and(eq(localizedPricing.countryCode, country), eq(localizedPricing.isActive, true))),
    db.select().from(subscriptionPlans),
  ]);
  const pMap = new Map(plans.map((p) => [p.id, p]));
  return c.json({
    country,
    pricing: prices.map((pr) => ({
      ...pr,
      planName: pMap.get(pr.planId)?.name ?? pr.planId,
      planSlug: pMap.get(pr.planId)?.slug ?? pr.planId,
    })),
  });
});

phase11Routes.get("/blog", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const articles = await db
    .select()
    .from(blogArticles)
    .where(eq(blogArticles.status, "published"))
    .orderBy(desc(blogArticles.publishedAt));
  return c.json({ articles });
});

phase11Routes.get("/blog/:slug", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const [article] = await db
    .select()
    .from(blogArticles)
    .where(and(eq(blogArticles.slug, c.req.param("slug")), eq(blogArticles.status, "published")))
    .limit(1);
  if (!article) return c.json({ error: "Article not found." }, 404);
  return c.json({ article });
});

// Protected routes
phase11Routes.use("/locale", requireAuthMiddleware);
phase11Routes.use("/referrals", requireAuthMiddleware);
phase11Routes.use("/referrals/*", requireAuthMiddleware);
phase11Routes.use("/consents", requireAuthMiddleware);
phase11Routes.use("/support/*", requireAuthMiddleware);
phase11Routes.use("/admin/*", requireAuthMiddleware);

// User Locale Preferences
phase11Routes.get("/locale", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const [prefs] = await db.select().from(userLocalePreferences).where(eq(userLocalePreferences.userId, authUser.id)).limit(1);
  return c.json({
    locale: prefs ?? {
      countryCode: "PH",
      language: "en",
      currency: "PHP",
      timezone: "Asia/Manila",
      dateFormat: "YYYY-MM-DD",
      numberFormat: "en-PH",
    },
  });
});

phase11Routes.put("/locale", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  if (authUser.isDemo) await ensureDemoSeeded(db);

  const parsed = z
    .object({
      countryCode: z.string().trim().length(2).default("PH"),
      language: z.string().trim().min(2).max(10).default("en"),
      currency: z.string().trim().length(3).default("PHP"),
      timezone: z.string().trim().min(1).max(80).default("Asia/Manila"),
      dateFormat: z.string().trim().max(20).default("YYYY-MM-DD"),
      numberFormat: z.string().trim().max(20).default("en-PH"),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid locale preferences." }, 400);

  const now = new Date().toISOString();
  const [existing] = await db.select().from(userLocalePreferences).where(eq(userLocalePreferences.userId, authUser.id)).limit(1);
  if (existing) {
    await db.update(userLocalePreferences).set({ ...parsed.data, updatedAt: now }).where(eq(userLocalePreferences.id, existing.id));
  } else {
    await db.insert(userLocalePreferences).values({ id: uid(), userId: authUser.id, ...parsed.data, updatedAt: now });
  }
  return c.json({ ok: true, locale: parsed.data });
});

// Referral System (with self-referral & duplicate prevention)
phase11Routes.get("/referrals", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  if (authUser.isDemo) await ensureDemoSeeded(db);

  let [code] = await db.select().from(referralCodes).where(eq(referralCodes.userId, authUser.id)).limit(1);
  if (!code) {
    const newCode = `SOLVIA-${authUser.id.slice(0, 6).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
    code = { id: uid(), userId: authUser.id, referralCode: newCode, status: "active", createdAt: new Date().toISOString() };
    await db.insert(referralCodes).values(code).onConflictDoNothing();
    const [refetched] = await db.select().from(referralCodes).where(eq(referralCodes.userId, authUser.id)).limit(1);
    if (refetched) code = refetched;
  }
  const refs = await db.select().from(referrals).where(eq(referrals.referralCodeId, code.id)).orderBy(desc(referrals.createdAt));
  return c.json({ code, referrals: refs });
});

phase11Routes.post("/referrals/redeem", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  if (authUser.isDemo) await ensureDemoSeeded(db);

  const parsed = z.object({ code: z.string().trim().min(4) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Referral code is required." }, 400);

  const [refCode] = await db.select().from(referralCodes).where(eq(referralCodes.referralCode, parsed.data.code.toUpperCase())).limit(1);
  if (!refCode || refCode.status !== "active") return c.json({ error: "Invalid or inactive referral code." }, 404);

  // Prevent self-referral
  if (refCode.userId === authUser.id) {
    return c.json({ error: "You cannot redeem your own referral code.", code: "SELF_REFERRAL" }, 400);
  }

  // Prevent duplicate attribution
  const [existing] = await db.select().from(referrals).where(eq(referrals.referredUserId, authUser.id)).limit(1);
  if (existing) {
    return c.json({ error: "A referral code has already been applied to this account.", code: "DUPLICATE_REFERRAL" }, 409);
  }

  const now = new Date().toISOString();
  const refId = uid();
  await db.insert(referrals).values({
    id: refId,
    referralCodeId: refCode.id,
    referredUserId: authUser.id,
    status: "attributed",
    attributedAt: now,
    qualifiedAt: null,
    createdAt: now,
  });
  await db.insert(referralRewards).values({
    id: uid(),
    referralId: refId,
    rewardType: "ai_usage_bonus",
    rewardValueJson: JSON.stringify({ extraAiMessages: 50 }),
    status: "pending", // Rewards require explicit admin approval
    approvedBy: null,
    approvedAt: null,
    createdAt: now,
  });

  return c.json({ ok: true, referralId: refId, status: "attributed" }, 201);
});

phase11Routes.post("/admin/referrals/:id/approve", async (c) => {
  const authUser = c.get("authUser");
  if (!isAdmin(c.env, authUser.email)) return c.json({ error: "Admin access required." }, 403);
  const db = drizzle(c.env.DB, { schema });
  const refId = c.req.param("id");
  const now = new Date().toISOString();
  await db.update(referrals).set({ status: "rewarded", qualifiedAt: now }).where(eq(referrals.id, refId));
  await db.update(referralRewards).set({ status: "approved", approvedBy: authUser.id, approvedAt: now }).where(eq(referralRewards.referralId, refId));
  return c.json({ ok: true, status: "approved" });
});

// Marketing Consents
phase11Routes.get("/consents", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const rows = await db.select().from(marketingConsents).where(eq(marketingConsents.userId, authUser.id));
  return c.json({ consents: rows });
});

phase11Routes.put("/consents", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const parsed = z
    .object({
      channel: z.enum(["email", "in_app", "sms"]),
      consentStatus: z.enum(["opted_in", "opted_out"]),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid consent payload." }, 400);
  const now = new Date().toISOString();
  const [existing] = await db
    .select()
    .from(marketingConsents)
    .where(and(eq(marketingConsents.userId, authUser.id), eq(marketingConsents.channel, parsed.data.channel)))
    .limit(1);
  if (existing) {
    await db.update(marketingConsents).set({ consentStatus: parsed.data.consentStatus, updatedAt: now }).where(eq(marketingConsents.id, existing.id));
  } else {
    await db.insert(marketingConsents).values({
      id: uid(),
      userId: authUser.id,
      channel: parsed.data.channel,
      consentStatus: parsed.data.consentStatus,
      consentSource: "settings",
      updatedAt: now,
    });
  }
  return c.json({ ok: true });
});

// Customer Support Tickets
phase11Routes.get("/support/tickets", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const tickets = await db
    .select()
    .from(supportTickets)
    .where(eq(supportTickets.userId, authUser.id))
    .orderBy(desc(supportTickets.updatedAt));
  return c.json({ tickets });
});

phase11Routes.post("/support/tickets", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  if (authUser.isDemo) await ensureDemoSeeded(db);

  const parsed = z
    .object({
      subject: z.string().trim().min(3).max(160),
      description: z.string().trim().min(5).max(3000),
      priority: z.enum(["low", "medium", "high"]).default("medium"),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid ticket payload." }, 400);

  const now = new Date().toISOString();
  const ticket = {
    id: uid(),
    userId: authUser.id,
    workspaceId: c.req.header("x-workspace-id") || null,
    subject: parsed.data.subject,
    description: parsed.data.description,
    priority: parsed.data.priority,
    status: "open",
    createdAt: now,
    updatedAt: now,
  };
  await db.insert(supportTickets).values(ticket);
  return c.json({ ticket }, 201);
});

phase11Routes.post("/support/tickets/:id/messages", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const ticketId = c.req.param("id");
  const [ticket] = await db.select().from(supportTickets).where(and(eq(supportTickets.id, ticketId), eq(supportTickets.userId, authUser.id))).limit(1);
  if (!ticket) return c.json({ error: "Ticket not found." }, 404);
  const parsed = z.object({ message: z.string().trim().min(1).max(2000) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Message is required." }, 400);
  const msg = { id: uid(), ticketId, senderId: authUser.id, message: parsed.data.message, createdAt: new Date().toISOString() };
  await db.insert(supportTicketMessages).values(msg);
  return c.json({ message: msg }, 201);
});

// Admin Blog Publishing
phase11Routes.post("/admin/blog", async (c) => {
  const authUser = c.get("authUser");
  if (!isAdmin(c.env, authUser.email)) return c.json({ error: "Admin access required." }, 403);
  const parsed = z
    .object({
      title: z.string().trim().min(3).max(160),
      slug: z.string().trim().min(3).max(120).regex(/^[a-z0-9-]+$/),
      summary: z.string().trim().min(5).max(300),
      content: z.string().trim().min(10),
      language: z.string().default("en"),
      status: z.enum(["draft", "published"]).default("published"),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid article payload." }, 400);
  const now = new Date().toISOString();
  const row = {
    id: uid(),
    ...parsed.data,
    category: "guides",
    authorId: authUser.id,
    publishedAt: parsed.data.status === "published" ? now : null,
    createdAt: now,
    updatedAt: now,
  };
  await drizzle(c.env.DB, { schema }).insert(blogArticles).values(row);
  return c.json({ article: row }, 201);
});

// Admin Global Operations Dashboard (aggregate real DB records only)
phase11Routes.get("/admin/global", async (c) => {
  const authUser = c.get("authUser");
  if (!isAdmin(c.env, authUser.email)) return c.json({ error: "Admin access required." }, 403);
  const db = drizzle(c.env.DB, { schema });
  const [allProfiles, allLocales, allSubs, allRefs, allTickets, markets] = await Promise.all([
    db.select({ id: profiles.id }).from(profiles),
    db.select().from(userLocalePreferences),
    db.select().from(userSubscriptions),
    db.select().from(referrals),
    db.select().from(supportTickets),
    db.select().from(countryConfigurations),
  ]);

  const byCountry: Record<string, number> = { PH: 0 };
  for (const l of allLocales) {
    byCountry[l.countryCode] = (byCountry[l.countryCode] ?? 0) + 1;
  }
  if (allLocales.length === 0 && allProfiles.length > 0) byCountry.PH = allProfiles.length;

  return c.json({
    metrics: {
      totalAccounts: allProfiles.length,
      activeMarkets: markets.filter((m) => m.isActive).length,
      configuredMarkets: markets.length,
      totalSubscriptions: allSubs.length,
      totalReferrals: allRefs.length,
      openSupportTickets: allTickets.filter((t) => t.status === "open" || t.status === "in_progress").length,
    },
    accountsByCountry: byCountry,
  });
});
