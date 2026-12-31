import { and, desc, eq, isNull } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import {
  profiles,
  schema,
  userPreferences,
  workspaceMembers,
  workspaces,
} from "../../../worker/db/schema";
import { AuthorizationError, type AuthenticatedUser } from "../../../worker/lib/auth-guard";
import { recordWorkspaceAudit } from "../audit/audit-service";
import {
  requireWorkspaceMembership,
  requireWorkspaceOwner,
  requireWorkspaceRole,
} from "../permissions/workspace-permissions";

export const BUSINESS_CATEGORIES = [
  "Retail",
  "Food and beverage",
  "Online selling",
  "Freelancing",
  "Beauty and wellness",
  "Professional services",
  "Education",
  "Other",
] as const;

export async function ensureUserProfileAndPreferences(
  db: DrizzleD1Database<typeof schema>,
  authUser: AuthenticatedUser
) {
  const nowIso = new Date().toISOString();

  await db
    .insert(profiles)
    .values({
      id: authUser.id,
      userId: authUser.id,
      email: authUser.email,
      fullName: authUser.name,
      displayName: authUser.name,
      preferredLanguage: "en",
      language: "en",
      country: "Philippines",
      countryCode: "PH",
      timezone: "Asia/Manila",
      currency: "PHP",
      onboardingCompleted: false,
      onboardingStep: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    })
    .onConflictDoNothing();

  await db
    .insert(userPreferences)
    .values({
      id: crypto.randomUUID(),
      userId: authUser.id,
      language: "en",
      currency: "PHP",
      theme: "system",
      timezone: "Asia/Manila",
      createdAt: nowIso,
      updatedAt: nowIso,
    })
    .onConflictDoNothing();
}

/**
 * Idempotently creates or returns the user's single default Personal Desk.
 * Prevents duplicate personal workspace creation if onboarding is repeated.
 */
export async function ensurePersonalWorkspace(
  db: DrizzleD1Database<typeof schema>,
  authUser: AuthenticatedUser,
  options?: { countryCode?: string; currency?: string; language?: string }
) {
  await ensureUserProfileAndPreferences(db, authUser);

  const existing = await db
    .select()
    .from(workspaces)
    .where(
      and(
        eq(workspaces.ownerId, authUser.id),
        eq(workspaces.type, "personal"),
        isNull(workspaces.deletedAt)
      )
    )
    .limit(1);

  if (existing[0]) {
    return existing[0];
  }

  const nowIso = new Date().toISOString();
  const wsId = crypto.randomUUID();

  await db.insert(workspaces).values({
    id: wsId,
    ownerId: authUser.id,
    ownerUserId: authUser.id,
    name: "Personal Desk",
    type: "personal",
    countryCode: options?.countryCode || "PH",
    currency: options?.currency || "PHP",
    preferredLanguage: options?.language || "en",
    status: "active",
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  await db.insert(workspaceMembers).values({
    id: crypto.randomUUID(),
    workspaceId: wsId,
    userId: authUser.id,
    role: "owner",
    status: "active",
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  await recordWorkspaceAudit(db, {
    actorUserId: authUser.id,
    workspaceId: wsId,
    action: "workspace.personal_created",
    resourceType: "workspace",
    resourceId: wsId,
  });

  const created = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.id, wsId))
    .limit(1);
  return created[0];
}

export async function createBusinessWorkspace(
  db: DrizzleD1Database<typeof schema>,
  authUser: AuthenticatedUser,
  input: {
    name: string;
    businessCategory: string;
    countryCode?: string;
    currency?: string;
    description?: string;
    preferredLanguage?: string;
  }
) {
  await ensureUserProfileAndPreferences(db, authUser);

  const nowIso = new Date().toISOString();
  const wsId = crypto.randomUUID();

  await db.insert(workspaces).values({
    id: wsId,
    ownerId: authUser.id,
    ownerUserId: authUser.id,
    name: input.name.trim(),
    type: "business",
    businessType: input.businessCategory,
    businessCategory: input.businessCategory,
    description: input.description?.trim() || null,
    countryCode: input.countryCode || "PH",
    currency: input.currency || "PHP",
    preferredLanguage: input.preferredLanguage || "en",
    status: "active",
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  await db.insert(workspaceMembers).values({
    id: crypto.randomUUID(),
    workspaceId: wsId,
    userId: authUser.id,
    role: "owner",
    status: "active",
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  await recordWorkspaceAudit(db, {
    actorUserId: authUser.id,
    workspaceId: wsId,
    action: "workspace.business_created",
    resourceType: "workspace",
    resourceId: wsId,
    metadata: { name: input.name.trim(), businessCategory: input.businessCategory },
  });

  const created = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.id, wsId))
    .limit(1);
  return created[0];
}

export async function listUserWorkspaces(
  db: DrizzleD1Database<typeof schema>,
  authUser: AuthenticatedUser,
  includeArchived = true
) {
  const rows = await db
    .select({
      id: workspaces.id,
      name: workspaces.name,
      type: workspaces.type,
      ownerUserId: workspaces.ownerId,
      countryCode: workspaces.countryCode,
      currency: workspaces.currency,
      businessCategory: workspaces.businessCategory,
      businessType: workspaces.businessType,
      description: workspaces.description,
      preferredLanguage: workspaces.preferredLanguage,
      status: workspaces.status,
      archivedAt: workspaces.archivedAt,
      role: workspaceMembers.role,
      memberStatus: workspaceMembers.status,
      createdAt: workspaces.createdAt,
      updatedAt: workspaces.updatedAt,
    })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
    .where(
      and(
        eq(workspaceMembers.userId, authUser.id),
        isNull(workspaces.deletedAt)
      )
    )
    .orderBy(desc(workspaces.createdAt));

  return rows.filter(
    (r) =>
      r.memberStatus !== "removed" &&
      (includeArchived || r.status !== "archived")
  );
}

export async function getWorkspaceDetails(
  db: DrizzleD1Database<typeof schema>,
  authUser: AuthenticatedUser,
  workspaceId: string
) {
  const ctx = await requireWorkspaceMembership(db, authUser, workspaceId, {
    allowArchived: true,
  });

  const wsRows = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.id, ctx.workspaceId))
    .limit(1);

  const members = await db
    .select({
      id: workspaceMembers.id,
      userId: workspaceMembers.userId,
      role: workspaceMembers.role,
      status: workspaceMembers.status,
      fullName: profiles.fullName,
      displayName: profiles.displayName,
      email: profiles.email,
      createdAt: workspaceMembers.createdAt,
    })
    .from(workspaceMembers)
    .innerJoin(profiles, eq(workspaceMembers.userId, profiles.id))
    .where(eq(workspaceMembers.workspaceId, ctx.workspaceId));

  return {
    workspace: wsRows[0],
    currentUserRole: ctx.role,
    isOwner: ctx.isOwner,
    members,
  };
}

export async function updateWorkspaceDetails(
  db: DrizzleD1Database<typeof schema>,
  authUser: AuthenticatedUser,
  workspaceId: string,
  patch: {
    name?: string;
    businessCategory?: string;
    description?: string;
    countryCode?: string;
    currency?: string;
    preferredLanguage?: string;
  }
) {
  // Only owners or admins may edit workspace settings (members are rejected with 403)
  const ctx = await requireWorkspaceRole(db, authUser, workspaceId, "admin", {
    allowArchived: false,
  });

  const nowIso = new Date().toISOString();
  await db
    .update(workspaces)
    .set({
      ...(patch.name ? { name: patch.name.trim() } : {}),
      ...(patch.businessCategory !== undefined
        ? {
            businessCategory: patch.businessCategory,
            businessType: patch.businessCategory,
          }
        : {}),
      ...(patch.description !== undefined
        ? { description: patch.description.trim() || null }
        : {}),
      ...(patch.countryCode ? { countryCode: patch.countryCode } : {}),
      ...(patch.currency ? { currency: patch.currency } : {}),
      ...(patch.preferredLanguage
        ? { preferredLanguage: patch.preferredLanguage }
        : {}),
      updatedAt: nowIso,
    })
    .where(eq(workspaces.id, ctx.workspaceId));

  await recordWorkspaceAudit(db, {
    actorUserId: authUser.id,
    workspaceId: ctx.workspaceId,
    action: "workspace.updated",
    resourceType: "workspace",
    resourceId: ctx.workspaceId,
    metadata: patch as Record<string, unknown>,
  });

  const updated = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.id, ctx.workspaceId))
    .limit(1);
  return updated[0];
}

export async function archiveWorkspace(
  db: DrizzleD1Database<typeof schema>,
  authUser: AuthenticatedUser,
  workspaceId: string
) {
  // Only workspace owner may archive
  const ctx = await requireWorkspaceOwner(db, authUser, workspaceId, {
    allowArchived: true,
  });

  if (ctx.workspaceType === "personal") {
    throw new AuthorizationError(
      403,
      "Your default Personal Desk cannot be archived."
    );
  }

  const nowIso = new Date().toISOString();
  await db
    .update(workspaces)
    .set({ status: "archived", archivedAt: nowIso, updatedAt: nowIso })
    .where(eq(workspaces.id, ctx.workspaceId));

  // If archived workspace was active, switch active workspace back to another active workspace
  const activeWs = await listUserWorkspaces(db, authUser, false);
  const fallbackId = activeWs[0]?.id ?? null;
  await db
    .update(userPreferences)
    .set({ activeWorkspaceId: fallbackId, updatedAt: nowIso })
    .where(
      and(
        eq(userPreferences.userId, authUser.id),
        eq(userPreferences.activeWorkspaceId, ctx.workspaceId)
      )
    );

  await recordWorkspaceAudit(db, {
    actorUserId: authUser.id,
    workspaceId: ctx.workspaceId,
    action: "workspace.archived",
    resourceType: "workspace",
    resourceId: ctx.workspaceId,
  });

  return { id: ctx.workspaceId, status: "archived" as const, archivedAt: nowIso };
}

export async function restoreWorkspace(
  db: DrizzleD1Database<typeof schema>,
  authUser: AuthenticatedUser,
  workspaceId: string
) {
  const ctx = await requireWorkspaceOwner(db, authUser, workspaceId, {
    allowArchived: true,
  });

  const nowIso = new Date().toISOString();
  await db
    .update(workspaces)
    .set({ status: "active", archivedAt: null, updatedAt: nowIso })
    .where(eq(workspaces.id, ctx.workspaceId));

  await recordWorkspaceAudit(db, {
    actorUserId: authUser.id,
    workspaceId: ctx.workspaceId,
    action: "workspace.restored",
    resourceType: "workspace",
    resourceId: ctx.workspaceId,
  });

  return { id: ctx.workspaceId, status: "active" as const };
}

export async function getActiveWorkspace(
  db: DrizzleD1Database<typeof schema>,
  authUser: AuthenticatedUser
) {
  await ensureUserProfileAndPreferences(db, authUser);

  const prefRows = await db
    .select()
    .from(userPreferences)
    .where(eq(userPreferences.userId, authUser.id))
    .limit(1);

  const activeWorkspaces = await listUserWorkspaces(db, authUser, false);
  const preferredId = prefRows[0]?.activeWorkspaceId;

  const matched =
    activeWorkspaces.find((w) => w.id === preferredId) || activeWorkspaces[0] || null;

  return {
    activeWorkspace: matched,
    workspaces: activeWorkspaces,
  };
}

export async function setActiveWorkspace(
  db: DrizzleD1Database<typeof schema>,
  authUser: AuthenticatedUser,
  workspaceId: string
) {
  // Verify membership & active status on the backend — never trust browser workspaceId
  const ctx = await requireWorkspaceMembership(db, authUser, workspaceId, {
    allowArchived: false,
  });

  await ensureUserProfileAndPreferences(db, authUser);

  const nowIso = new Date().toISOString();
  await db
    .update(userPreferences)
    .set({ activeWorkspaceId: ctx.workspaceId, updatedAt: nowIso })
    .where(eq(userPreferences.userId, authUser.id));

  await recordWorkspaceAudit(db, {
    actorUserId: authUser.id,
    workspaceId: ctx.workspaceId,
    action: "workspace.switched",
    resourceType: "workspace",
    resourceId: ctx.workspaceId,
  });

  return {
    activeWorkspaceId: ctx.workspaceId,
    workspaceType: ctx.workspaceType,
    workspaceName: ctx.workspaceName,
  };
}
