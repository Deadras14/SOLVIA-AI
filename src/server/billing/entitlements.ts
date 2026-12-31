// Phase 8 Centralized Entitlement Engine, Usage Metering & PayMongo Signature Verifier.
// Enforces server-side plan limits and webhook security using Web Crypto (Workers-native).

import { and, desc, eq, gte, lte } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import {
  subscriptionPlans,
  subscriptionUsage,
  userSubscriptions,
  schema,
} from "../../../worker/db/schema";

export type BillingDb = ReturnType<typeof drizzle<typeof schema>>;

export interface PlanEntitlements {
  ai_messages_monthly: number;
  documents_monthly: number;
  storage_mb: number;
  active_automations: number;
  workflow_runs_monthly: number;
  business_workspaces: number;
  team_members: number;
  advanced_reports: boolean;
  inventory_features: boolean;
  advanced_crm: boolean;
  ai_insights: boolean;
}

export type BooleanEntitlementKey =
  | "advanced_reports"
  | "inventory_features"
  | "advanced_crm"
  | "ai_insights";

export type UsageType = "ai_messages" | "documents" | "storage_mb" | "workflow_runs";

const USAGE_LIMIT_KEY: Record<UsageType, keyof PlanEntitlements> = {
  ai_messages: "ai_messages_monthly",
  documents: "documents_monthly",
  storage_mb: "storage_mb",
  workflow_runs: "workflow_runs_monthly",
};

export function currentMonthPeriod(now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59));
  return {
    periodStart: start.toISOString(),
    periodEnd: end.toISOString(),
  };
}

export async function getSubscriptionStatus(db: BillingDb, userId: string) {
  const [sub] = await db
    .select()
    .from(userSubscriptions)
    .where(eq(userSubscriptions.userId, userId))
    .orderBy(desc(userSubscriptions.updatedAt))
    .limit(1);

  const planId = sub && ["active", "trial", "free", "past_due"].includes(sub.status) ? sub.planId : "plan_free";
  const [plan] = await db
    .select()
    .from(subscriptionPlans)
    .where(eq(subscriptionPlans.id, planId))
    .limit(1);

  const fallbackPlan =
    plan ??
    (
      await db
        .select()
        .from(subscriptionPlans)
        .where(eq(subscriptionPlans.slug, "free"))
        .limit(1)
    )[0];

  const entitlements = JSON.parse(fallbackPlan?.entitlementsJson || "{}") as PlanEntitlements;
  const features = JSON.parse(fallbackPlan?.featuresJson || "[]") as string[];

  return {
    subscription: sub ?? null,
    plan: fallbackPlan
      ? {
          id: fallbackPlan.id,
          name: fallbackPlan.name,
          slug: fallbackPlan.slug,
          description: fallbackPlan.description,
          priceMinor: fallbackPlan.priceMinor,
          currency: fallbackPlan.currency,
          billingInterval: fallbackPlan.billingInterval,
          features,
          entitlements,
        }
      : null,
    effectiveStatus: sub?.status ?? "free",
    entitlements,
  };
}

export async function requireEntitlement(
  db: BillingDb,
  userId: string,
  feature: BooleanEntitlementKey
): Promise<{ allowed: boolean; planName: string }> {
  const status = await getSubscriptionStatus(db, userId);
  const allowed = Boolean(status.entitlements[feature]);
  return { allowed, planName: status.plan?.name ?? "Free" };
}

export async function checkUsageLimit(
  db: BillingDb,
  userId: string,
  usageType: UsageType,
  requestedDelta = 1
) {
  const status = await getSubscriptionStatus(db, userId);
  const limitKey = USAGE_LIMIT_KEY[usageType];
  const limit = Number(status.entitlements[limitKey] ?? 0);
  const { periodStart, periodEnd } = currentMonthPeriod();

  const rows = await db
    .select({ quantity: subscriptionUsage.quantity })
    .from(subscriptionUsage)
    .where(
      and(
        eq(subscriptionUsage.userId, userId),
        eq(subscriptionUsage.usageType, usageType),
        gte(subscriptionUsage.periodStart, periodStart.slice(0, 10)),
        lte(subscriptionUsage.periodEnd, periodEnd)
      )
    );

  const used = rows.reduce((sum, r) => sum + r.quantity, 0);
  const remaining = Math.max(0, limit - used);
  return {
    usageType,
    used,
    limit,
    remaining,
    allowed: used + requestedDelta <= limit,
    periodStart,
    periodEnd,
    planName: status.plan?.name ?? "Free",
  };
}

export async function recordUsage(input: {
  db: BillingDb;
  userId: string;
  workspaceId?: string | null;
  usageType: UsageType;
  quantity?: number;
  idempotencyKey?: string | null;
}) {
  const qty = Math.max(1, Math.round(input.quantity ?? 1));
  const { periodStart, periodEnd } = currentMonthPeriod();
  const status = await getSubscriptionStatus(input.db, input.userId);

  await input.db
    .insert(subscriptionUsage)
    .values({
      id: crypto.randomUUID(),
      userId: input.userId,
      workspaceId: input.workspaceId ?? null,
      subscriptionId: status.subscription?.id ?? null,
      usageType: input.usageType,
      quantity: qty,
      idempotencyKey: input.idempotencyKey ?? null,
      periodStart,
      periodEnd,
      createdAt: new Date().toISOString(),
    })
    .onConflictDoNothing();

  return checkUsageLimit(input.db, input.userId, input.usageType, 0);
}

/**
 * Verifies a PayMongo `Paymongo-Signature` header (`t=<ts>,te=<test_sig>,li=<live_sig>`)
 * using HMAC-SHA256 via Web Crypto and constant-time comparison.
 */
export async function verifyPaymongoSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  webhookSecret: string,
  mode: "test" | "live" = "test"
): Promise<boolean> {
  if (!signatureHeader || !webhookSecret) return false;
  const parts: Record<string, string> = {};
  for (const segment of signatureHeader.split(",")) {
    const [k, v] = segment.split("=");
    if (k && v) parts[k.trim()] = v.trim();
  }
  const timestamp = parts.t;
  const expected = mode === "live" ? parts.li : parts.te || parts.li;
  if (!timestamp || !expected) return false;

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(webhookSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signedBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${rawBody}`));
  const computedHex = [...new Uint8Array(signedBuf)].map((b) => b.toString(16).padStart(2, "0")).join("");

  if (computedHex.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < computedHex.length; i++) {
    diff |= computedHex.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
