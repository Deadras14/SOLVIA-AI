// Phase 8 Hono API routes mounted under `/api/billing`.
// Supports database-driven plans, entitlement & usage metering, PayMongo
// checkout adapter, HMAC-SHA256 verified idempotent webhooks, invoices,
// subscription lifecycle (activate Free, cancel, reactivate), and Admin dashboard.

import { Hono } from "hono";
import { and, asc, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import type { Env } from "../../../worker-configuration";
import type { AuthVariables } from "../middleware/auth-middleware";
import { requireAuthMiddleware } from "../middleware/auth-middleware";
import { ensureDemoSeeded } from "../../../worker/db/seed-demo";
import {
  billingAuditLogs,
  billingInvoices,
  paymentTransactions,
  paymentWebhookEvents,
  subscriptionPlans,
  userSubscriptions,
  schema,
} from "../../../worker/db/schema";
import {
  checkUsageLimit,
  getSubscriptionStatus,
  sha256Hex,
  verifyPaymongoSignature,
} from "./entitlements";

export const phase8Routes = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

function uid(): string {
  return crypto.randomUUID();
}

function getBillingEnv(env: Env) {
  const e = env as unknown as Record<string, string | undefined>;
  return {
    paymongoSecretKey: e.PAYMONGO_SECRET_KEY || "",
    paymongoWebhookSecret: e.PAYMONGO_WEBHOOK_SECRET || "",
    billingAdminEmails: (e.BILLING_ADMIN_EMAILS || "maria.santos@demo.solvia.ai")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    paymentMode: e.PAYMONGO_SECRET_KEY ? "paymongo_sandbox_or_live" : "unconfigured_sandbox",
  };
}

// =============================================================================
// 1. Public Plan Listing (database-driven — zero hardcoded prices in UI)
// =============================================================================
phase8Routes.get("/plans", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const includeInactive = c.req.query("includeInactive") === "true";
  const rows = await db
    .select()
    .from(subscriptionPlans)
    .where(includeInactive ? undefined : eq(subscriptionPlans.isActive, true))
    .orderBy(asc(subscriptionPlans.displayOrder));

  const envInfo = getBillingEnv(c.env);
  return c.json({
    provider: "paymongo",
    providerConfigured: Boolean(envInfo.paymongoSecretKey),
    supportedPaymentMethods: ["gcash", "paymaya", "card"],
    plans: rows.map((p) => ({
      ...p,
      features: JSON.parse(p.featuresJson || "[]"),
      entitlements: JSON.parse(p.entitlementsJson || "{}"),
    })),
  });
});

// =============================================================================
// 2. PayMongo Webhook Endpoint (PUBLIC — secured via HMAC-SHA256 signature)
// =============================================================================
phase8Routes.post("/webhooks/paymongo", async (c) => {
  const rawBody = await c.req.text();
  const sigHeader = c.req.header("paymongo-signature") || c.req.header("Paymongo-Signature");
  const { paymongoWebhookSecret } = getBillingEnv(c.env);

  if (!paymongoWebhookSecret) {
    return c.json({ error: "Webhook secret is not configured on this server." }, 503);
  }

  const valid = await verifyPaymongoSignature(rawBody, sigHeader, paymongoWebhookSecret, "test");
  if (!valid) {
    return c.json({ error: "Invalid webhook signature." }, 401);
  }

  const db = drizzle(c.env.DB, { schema });
  let event: {
    data?: {
      id?: string;
      attributes?: {
        type?: string;
        data?: {
          id?: string;
          attributes?: {
            amount?: number;
            currency?: string;
            status?: string;
            payment_method_used?: string;
            metadata?: {
              transactionId?: string;
              userId?: string;
              planId?: string;
            };
          };
        };
      };
    };
  };

  try {
    event = JSON.parse(rawBody);
  } catch {
    return c.json({ error: "Invalid JSON payload." }, 400);
  }

  const eventId = event.data?.id;
  const eventType = event.data?.attributes?.type || "unknown";
  if (!eventId) return c.json({ error: "Missing provider event id." }, 400);

  // Deduplicate event IDs
  const [existingEv] = await db
    .select()
    .from(paymentWebhookEvents)
    .where(and(eq(paymentWebhookEvents.provider, "paymongo"), eq(paymentWebhookEvents.providerEventId, eventId)))
    .limit(1);
  if (existingEv) {
    return c.json({ received: true, duplicate: true, status: existingEv.processingStatus }, 200);
  }

  const now = new Date().toISOString();
  const hash = await sha256Hex(rawBody);
  const whRowId = uid();
  await db.insert(paymentWebhookEvents).values({
    id: whRowId,
    provider: "paymongo",
    providerEventId: eventId,
    eventType,
    processingStatus: "received",
    payloadHash: hash,
    receivedAt: now,
    processedAt: null,
  });

  try {
    const inner = event.data?.attributes?.data?.attributes;
    const providerPaymentId = event.data?.attributes?.data?.id || eventId;
    const txId = inner?.metadata?.transactionId;
    const userId = inner?.metadata?.userId;
    const planId = inner?.metadata?.planId;
    const paidAmount = Number(inner?.amount ?? 0);
    const currency = (inner?.currency || "PHP").toUpperCase();

    if (eventType === "checkout_session.payment.paid" || eventType === "payment.paid") {
      if (!txId || !userId || !planId) {
        await db.update(paymentWebhookEvents).set({ processingStatus: "ignored", processedAt: now, errorMessage: "Missing metadata references." }).where(eq(paymentWebhookEvents.id, whRowId));
        return c.json({ received: true, ignored: true });
      }

      const [tx] = await db.select().from(paymentTransactions).where(eq(paymentTransactions.id, txId)).limit(1);
      const [plan] = await db.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, planId)).limit(1);
      if (!tx || !plan) {
        throw new Error("Referenced transaction or plan does not exist.");
      }

      // Strict amount & currency verification
      if (paidAmount !== plan.priceMinor || currency !== plan.currency.toUpperCase()) {
        throw new Error(`Amount/currency mismatch: received ${paidAmount} ${currency}, expected ${plan.priceMinor} ${plan.currency}.`);
      }

      const periodEnd = new Date(Date.now() + (plan.billingInterval === "annual" ? 365 : 30) * 86400_000).toISOString();
      let subId = tx.subscriptionId;
      if (!subId) {
        subId = uid();
        await db.insert(userSubscriptions).values({
          id: subId,
          userId,
          planId: plan.id,
          provider: "paymongo",
          providerSubscriptionId: providerPaymentId,
          status: "active",
          currentPeriodStart: now,
          currentPeriodEnd: periodEnd,
          cancelAtPeriodEnd: false,
          createdAt: now,
          updatedAt: now,
        });
      } else {
        await db
          .update(userSubscriptions)
          .set({
            planId: plan.id,
            provider: "paymongo",
            providerSubscriptionId: providerPaymentId,
            status: "active",
            currentPeriodStart: now,
            currentPeriodEnd: periodEnd,
            cancelAtPeriodEnd: false,
            updatedAt: now,
          })
          .where(eq(userSubscriptions.id, subId));
      }

      await db
        .update(paymentTransactions)
        .set({
          subscriptionId: subId,
          providerPaymentId,
          status: "paid",
          paymentMethod: inner?.payment_method_used || "paymongo",
          paidAt: now,
        })
        .where(eq(paymentTransactions.id, tx.id));

      await db.insert(billingInvoices).values({
        id: uid(),
        userId,
        subscriptionId: subId,
        providerInvoiceId: providerPaymentId,
        invoiceNumber: `INV-${new Date().getFullYear()}-${Date.now().toString(36).toUpperCase().slice(-6)}`,
        amountMinor: paidAmount,
        currency,
        status: "paid",
        issuedAt: now,
        dueAt: now,
        paidAt: now,
      });

      await db.insert(billingAuditLogs).values({
        id: uid(),
        actorId: "paymongo_webhook",
        userId,
        action: "subscription.activated",
        entityType: "user_subscription",
        entityId: subId,
        metadataJson: JSON.stringify({ eventId, planId: plan.id, amountMinor: paidAmount, currency }),
        createdAt: now,
      });
    } else if (eventType === "payment.failed") {
      if (txId) {
        await db.update(paymentTransactions).set({ status: "failed" }).where(eq(paymentTransactions.id, txId));
      }
    }

    await db
      .update(paymentWebhookEvents)
      .set({ processingStatus: "processed", processedAt: new Date().toISOString() })
      .where(eq(paymentWebhookEvents.id, whRowId));

    return c.json({ received: true, processed: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Webhook processing failed.";
    await db
      .update(paymentWebhookEvents)
      .set({ processingStatus: "failed", processedAt: new Date().toISOString(), errorMessage: message })
      .where(eq(paymentWebhookEvents.id, whRowId));
    return c.json({ error: message }, 400);
  }
});

// All remaining routes require authentication (keep /plans & /webhooks/paymongo public)
phase8Routes.use("/subscription", requireAuthMiddleware);
phase8Routes.use("/subscription/*", requireAuthMiddleware);
phase8Routes.use("/checkout", requireAuthMiddleware);
phase8Routes.use("/invoices", requireAuthMiddleware);
phase8Routes.use("/history", requireAuthMiddleware);
phase8Routes.use("/admin/*", requireAuthMiddleware);

// =============================================================================
// 3. Current Subscription, Usage & Billing History
// =============================================================================
phase8Routes.get("/subscription", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  if (authUser.isDemo) await ensureDemoSeeded(db);

  const status = await getSubscriptionStatus(db, authUser.id);
  const [aiUsage, docUsage, storageUsage, wfUsage] = await Promise.all([
    checkUsageLimit(db, authUser.id, "ai_messages", 0),
    checkUsageLimit(db, authUser.id, "documents", 0),
    checkUsageLimit(db, authUser.id, "storage_mb", 0),
    checkUsageLimit(db, authUser.id, "workflow_runs", 0),
  ]);

  return c.json({
    ...status,
    usage: {
      ai_messages: aiUsage,
      documents: docUsage,
      storage_mb: storageUsage,
      workflow_runs: wfUsage,
    },
  });
});

phase8Routes.get("/invoices", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const invoices = await db
    .select()
    .from(billingInvoices)
    .where(eq(billingInvoices.userId, authUser.id))
    .orderBy(desc(billingInvoices.issuedAt));
  return c.json({ invoices });
});

phase8Routes.get("/history", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const transactions = await db
    .select()
    .from(paymentTransactions)
    .where(eq(paymentTransactions.userId, authUser.id))
    .orderBy(desc(paymentTransactions.createdAt));
  return c.json({ transactions });
});

// =============================================================================
// 4. Checkout Session Creation & Free Plan Activation
//    IMPORTANT: Paid plans NEVER activate here — only via verified webhook!
// =============================================================================
phase8Routes.post("/checkout", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  if (authUser.isDemo) await ensureDemoSeeded(db);

  const parsed = z.object({ planId: z.string().trim().min(1) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "planId is required." }, 400);

  const [plan] = await db
    .select()
    .from(subscriptionPlans)
    .where(and(eq(subscriptionPlans.id, parsed.data.planId), eq(subscriptionPlans.isActive, true)))
    .limit(1);
  if (!plan) return c.json({ error: "Selected plan not found or inactive." }, 404);

  const now = new Date().toISOString();

  // Free plan activates immediately in D1
  if (plan.priceMinor === 0) {
    const existing = await getSubscriptionStatus(db, authUser.id);
    let subId = existing.subscription?.id;
    if (subId) {
      await db
        .update(userSubscriptions)
        .set({ planId: plan.id, provider: "none", status: "free", cancelAtPeriodEnd: false, updatedAt: now })
        .where(eq(userSubscriptions.id, subId));
    } else {
      subId = uid();
      await db.insert(userSubscriptions).values({
        id: subId,
        userId: authUser.id,
        planId: plan.id,
        provider: "none",
        status: "free",
        currentPeriodStart: now,
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
        createdAt: now,
        updatedAt: now,
      });
    }
    await db.insert(billingAuditLogs).values({
      id: uid(),
      actorId: authUser.id,
      userId: authUser.id,
      action: "subscription.free_activated",
      entityType: "user_subscription",
      entityId: subId,
      metadataJson: JSON.stringify({ planId: plan.id }),
      createdAt: now,
    });
    return c.json({ activated: true, status: "free", planId: plan.id });
  }

  // Paid plan: create a pending transaction (NEVER activates subscription directly)
  const txId = uid();
  await db.insert(paymentTransactions).values({
    id: txId,
    userId: authUser.id,
    subscriptionId: null,
    planId: plan.id,
    provider: "paymongo",
    providerPaymentId: null,
    providerCheckoutId: null,
    amountMinor: plan.priceMinor,
    currency: plan.currency,
    status: "pending",
    paymentMethod: null,
    paidAt: null,
    createdAt: now,
  });

  const { paymongoSecretKey } = getBillingEnv(c.env);
  if (!paymongoSecretKey) {
    return c.json({
      activated: false,
      status: "pending_payment",
      transactionId: txId,
      amountMinor: plan.priceMinor,
      currency: plan.currency,
      provider: "paymongo",
      providerConfigured: false,
      message:
        "PayMongo credentials (PAYMONGO_SECRET_KEY / PAYMONGO_WEBHOOK_SECRET) are not configured yet. Your pending checkout intent was recorded in D1. No charge was made and the paid plan was NOT activated.",
    }, 202);
  }

  // Real PayMongo Checkout Session creation (when secret key is configured)
  const authHeader = `Basic ${btoa(`${paymongoSecretKey}:`)}`;
  const appUrl = c.env.APP_URL || "http://localhost:5173";
  const pmRes = await fetch("https://api.paymongo.com/v1/checkout_sessions", {
    method: "POST",
    headers: {
      Authorization: authHeader,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      data: {
        attributes: {
          description: `SOLVIA AI — ${plan.name} Plan`,
          payment_method_types: ["gcash", "paymaya", "card"],
          line_items: [
            {
              name: `SOLVIA AI ${plan.name}`,
              amount: plan.priceMinor,
              currency: plan.currency,
              quantity: 1,
            },
          ],
          success_url: `${appUrl}/app/billing/subscription?checkout=returned`,
          cancel_url: `${appUrl}/app/billing/plans?checkout=cancelled`,
          metadata: {
            transactionId: txId,
            userId: authUser.id,
            planId: plan.id,
          },
        },
      },
    }),
  });

  if (!pmRes.ok) {
    const errText = await pmRes.text();
    await db.update(paymentTransactions).set({ status: "failed" }).where(eq(paymentTransactions.id, txId));
    return c.json({ error: "PayMongo checkout creation failed.", details: errText.slice(0, 300) }, 502);
  }

  const pmJson = (await pmRes.json()) as { data?: { id?: string; attributes?: { checkout_url?: string } } };
  const checkoutId = pmJson.data?.id || null;
  const checkoutUrl = pmJson.data?.attributes?.checkout_url || null;

  await db
    .update(paymentTransactions)
    .set({ providerCheckoutId: checkoutId })
    .where(eq(paymentTransactions.id, txId));

  return c.json({
    activated: false,
    status: "pending_payment",
    transactionId: txId,
    checkoutId,
    checkoutUrl,
    message: "Redirecting to PayMongo checkout. Subscription activates strictly after verified webhook confirmation.",
  }, 201);
});

phase8Routes.post("/subscription/cancel", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const status = await getSubscriptionStatus(db, authUser.id);
  if (!status.subscription) return c.json({ error: "No active subscription found." }, 404);
  const now = new Date().toISOString();
  await db
    .update(userSubscriptions)
    .set({ cancelAtPeriodEnd: true, status: "cancelled", updatedAt: now })
    .where(eq(userSubscriptions.id, status.subscription.id));
  await db.insert(billingAuditLogs).values({
    id: uid(),
    actorId: authUser.id,
    userId: authUser.id,
    action: "subscription.cancelled",
    entityType: "user_subscription",
    entityId: status.subscription.id,
    metadataJson: "{}",
    createdAt: now,
  });
  return c.json({ ok: true, status: "cancelled" });
});

phase8Routes.post("/subscription/reactivate", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const status = await getSubscriptionStatus(db, authUser.id);
  if (!status.subscription) return c.json({ error: "No subscription found." }, 404);
  const [actualPlan] = await db
    .select()
    .from(subscriptionPlans)
    .where(eq(subscriptionPlans.id, status.subscription.planId))
    .limit(1);
  const nextStatus = actualPlan && actualPlan.priceMinor > 0 ? "active" : "free";
  await db
    .update(userSubscriptions)
    .set({ cancelAtPeriodEnd: false, status: nextStatus, updatedAt: new Date().toISOString() })
    .where(eq(userSubscriptions.id, status.subscription.id));
  return c.json({ ok: true, status: nextStatus });
});

// =============================================================================
// 5. Admin Billing Dashboard (authorized platform admins only)
// =============================================================================
phase8Routes.get("/admin/overview", async (c) => {
  const authUser = c.get("authUser");
  const { billingAdminEmails } = getBillingEnv(c.env);
  if (!billingAdminEmails.includes(authUser.email.toLowerCase())) {
    return c.json({ error: "Platform administrator permission required." }, 403);
  }

  const db = drizzle(c.env.DB, { schema });
  const [subs, plans, txs, whEvents] = await Promise.all([
    db.select().from(userSubscriptions),
    db.select().from(subscriptionPlans),
    db.select().from(paymentTransactions).orderBy(desc(paymentTransactions.createdAt)).limit(50),
    db.select().from(paymentWebhookEvents).orderBy(desc(paymentWebhookEvents.receivedAt)).limit(30),
  ]);

  const planMap = new Map(plans.map((p) => [p.id, p]));
  let activePaid = 0;
  let freeAccounts = 0;
  let mrrMinor = 0;
  for (const s of subs) {
    const plan = planMap.get(s.planId);
    if (s.status === "active" && plan && plan.priceMinor > 0) {
      activePaid++;
      mrrMinor += plan.billingInterval === "annual" ? Math.round(plan.priceMinor / 12) : plan.priceMinor;
    } else if (s.status === "free") {
      freeAccounts++;
    }
  }

  return c.json({
    metrics: {
      totalSubscriptions: subs.length,
      activePaidSubscriptions: activePaid,
      freeAccounts,
      mrrMinor,
      arrEstimateMinor: mrrMinor * 12,
      failedPayments: txs.filter((t) => t.status === "failed").length,
      confirmedPaidTransactions: txs.filter((t) => t.status === "paid").length,
    },
    recentTransactions: txs,
    recentWebhookEvents: whEvents,
  });
});

phase8Routes.patch("/admin/plans/:id", async (c) => {
  const authUser = c.get("authUser");
  const { billingAdminEmails } = getBillingEnv(c.env);
  if (!billingAdminEmails.includes(authUser.email.toLowerCase())) {
    return c.json({ error: "Platform administrator permission required." }, 403);
  }

  const planId = c.req.param("id");
  const parsed = z
    .object({
      name: z.string().trim().min(1).max(80).optional(),
      description: z.string().trim().min(1).max(300).optional(),
      priceMinor: z.number().int().min(0).optional(),
      isActive: z.boolean().optional(),
      displayOrder: z.number().int().min(0).optional(),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid plan update." }, 400);

  const db = drizzle(c.env.DB, { schema });
  await db
    .update(subscriptionPlans)
    .set({ ...parsed.data, updatedAt: new Date().toISOString() })
    .where(eq(subscriptionPlans.id, planId));
  const [updated] = await db.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, planId)).limit(1);
  if (!updated) return c.json({ error: "Plan not found." }, 404);
  return c.json({ plan: updated });
});
