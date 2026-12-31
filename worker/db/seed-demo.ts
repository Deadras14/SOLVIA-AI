import { eq } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import {
  DEMO_BUSINESS_WORKSPACE_ID,
  DEMO_PERSONAL_WORKSPACE_ID,
  DEMO_USER_ID,
} from "../lib/auth-guard";
import {
  profiles,
  schema,
  subscriptions,
  user,
  userPreferences,
  workspaceMembers,
  workspaces,
} from "./schema";

/**
 * Ensures the Demo Mode user, Personal Desk, and Business Desk exist in local D1
 * so that D1 queries, Better Auth tables, R2 uploads, and workspace isolation
 * can be tested immediately without external credentials.
 */
export async function ensureDemoSeeded(db: DrizzleD1Database<typeof schema>) {
  const existing = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.id, DEMO_USER_ID))
    .limit(1);

  if (existing.length > 0) return;

  const nowDate = new Date();
  const nowIso = nowDate.toISOString();

  await db
    .insert(user)
    .values({
      id: DEMO_USER_ID,
      name: "Maria Santos (Demo User)",
      email: "maria.santos@demo.solvia.ai",
      emailVerified: true,
      createdAt: nowDate,
      updatedAt: nowDate,
    })
    .onConflictDoNothing();

  await db
    .insert(profiles)
    .values({
      id: DEMO_USER_ID,
      userId: DEMO_USER_ID,
      email: "maria.santos@demo.solvia.ai",
      fullName: "Maria Santos (Demo User)",
      displayName: "Maria Santos",
      preferredLanguage: "en",
      language: "en",
      country: "Philippines",
      countryCode: "PH",
      timezone: "Asia/Manila",
      currency: "PHP",
      onboardingCompleted: true,
      onboardingStep: 8,
      createdAt: nowIso,
      updatedAt: nowIso,
    })
    .onConflictDoNothing();

  await db
    .insert(workspaces)
    .values([
      {
        id: DEMO_PERSONAL_WORKSPACE_ID,
        ownerId: DEMO_USER_ID,
        ownerUserId: DEMO_USER_ID,
        name: "Personal Desk",
        type: "personal",
        countryCode: "PH",
        currency: "PHP",
        preferredLanguage: "en",
        status: "active",
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: DEMO_BUSINESS_WORKSPACE_ID,
        ownerId: DEMO_USER_ID,
        ownerUserId: DEMO_USER_ID,
        name: "Kapehan ni Maria",
        type: "business",
        businessType: "Food and beverage",
        businessCategory: "Food and beverage",
        description: "Neighborhood specialty coffee & pandesal shop (Demo Sample).",
        countryCode: "PH",
        currency: "PHP",
        preferredLanguage: "taglish",
        status: "active",
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(workspaceMembers)
    .values([
      {
        id: "00000000-0000-4000-8000-000000000021",
        workspaceId: DEMO_PERSONAL_WORKSPACE_ID,
        userId: DEMO_USER_ID,
        role: "owner",
        status: "active",
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: "00000000-0000-4000-8000-000000000022",
        workspaceId: DEMO_BUSINESS_WORKSPACE_ID,
        userId: DEMO_USER_ID,
        role: "owner",
        status: "active",
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(userPreferences)
    .values({
      id: "00000000-0000-4000-8000-000000000041",
      userId: DEMO_USER_ID,
      activeWorkspaceId: DEMO_PERSONAL_WORKSPACE_ID,
      language: "en",
      currency: "PHP",
      theme: "light",
      timezone: "Asia/Manila",
      createdAt: nowIso,
      updatedAt: nowIso,
    })
    .onConflictDoNothing();

  await db
    .insert(subscriptions)
    .values({
      id: "00000000-0000-4000-8000-000000000031",
      userId: DEMO_USER_ID,
      tier: "free",
      status: "demo",
      createdAt: nowIso,
      updatedAt: nowIso,
    })
    .onConflictDoNothing();
}
