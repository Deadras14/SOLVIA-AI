// Context resolution for Phase 5 Business Management API (`/api/business/*`).
//
// Security model (mirrors the Phase 4 Personal Desk):
//   1. requireAuthMiddleware authenticates the Better Auth session (or explicit
//      demo header in development DEMO_MODE).
//   2. Target workspace comes from `X-Workspace-Id` header or `workspaceId`
//      query param. When omitted, the caller's first active business workspace
//      is used. It is always verified server-side with
//      authorizeWorkspaceAccess(..., { requiredType: "business" }).
//   3. Every query filters by the resolved workspace_id. Client-supplied
//      workspace ids, user ids, totals and balances are never trusted.
//   4. Role rules: member < admin < owner (ROLE_WEIGHT in auth-guard).

import type { Context } from "hono";
import { and, asc, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { Env } from "../../../worker-configuration";
import {
  profiles,
  schema,
  workspaceMembers,
  workspaces,
} from "../../../worker/db/schema";
import type { AuthVariables } from "../middleware/auth-middleware";
import { AuthorizationError, authorizeWorkspaceAccess } from "../../../worker/lib/auth-guard";
import { ensureDemoSeeded } from "../../../worker/db/seed-demo";
import type { LanguageCode } from "@/types/domain";
import { isValidTimeZone, normalizeTimeZone } from "@/lib/personal/timezone";

export type BusinessHonoContext = Context<{ Bindings: Env; Variables: AuthVariables }>;
export type BusinessDb = ReturnType<typeof drizzle<typeof schema>>;
export type BusinessRole = "owner" | "admin" | "member";

export interface BusinessRequestContext {
  db: BusinessDb;
  workspaceId: string;
  workspaceName: string;
  workspaceType: string;
  businessType: string | null;
  businessCategory: string | null;
  ownerUserId: string;
  role: BusinessRole;
  isOwner: boolean;
  actorUserId: string;
  actorName: string;
  timezone: string;
  currency: string;
  language: LanguageCode;
  env: Env;
}

const ROLE_RANK: Record<BusinessRole, number> = { member: 1, admin: 2, owner: 3 };

export function roleAtLeast(role: string, minimum: BusinessRole): boolean {
  return (ROLE_RANK[(role as BusinessRole) ?? "member"] ?? 0) >= ROLE_RANK[minimum];
}

/**
 * Resolves and authorizes the business workspace for the current request.
 * `options.minRole` allows routes to require a higher role (e.g. admin/owner).
 */
export async function resolveBusinessContext(
  c: BusinessHonoContext,
  options: { minRole?: BusinessRole } = {}
): Promise<BusinessRequestContext> {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  if (authUser.isDemo) await ensureDemoSeeded(db);

  let requestedWsId = c.req.query("workspaceId") || c.req.header("x-workspace-id") || null;
  if (!requestedWsId) {
    const rows = await db
      .select({ workspaceId: workspaces.id })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .where(
        and(
          eq(workspaceMembers.userId, authUser.id),
          eq(workspaces.type, "business"),
          isNull(workspaces.deletedAt)
        )
      )
      .orderBy(asc(workspaces.createdAt))
      .limit(1);
    requestedWsId = rows[0]?.workspaceId ?? null;
  }
  if (!requestedWsId) {
    throw new AuthorizationError(403, "No business workspace is available for this account.");
  }

  const wsCtx = await authorizeWorkspaceAccess(db, authUser, requestedWsId, {
    requiredType: "business",
    minRole: options.minRole,
  });

  const [profile] = await db
    .select({
      timezone: profiles.timezone,
      currency: profiles.currency,
      preferredLanguage: profiles.preferredLanguage,
      name: profiles.fullName,
    })
    .from(profiles)
    .where(eq(profiles.id, authUser.id))
    .limit(1);

  const [wsRow] = await db
    .select({
      name: workspaces.name,
      type: workspaces.type,
      businessType: workspaces.businessType,
      businessCategory: workspaces.businessCategory,
    })
    .from(workspaces)
    .where(eq(workspaces.id, wsCtx.workspaceId))
    .limit(1);

  const headerTz = c.req.header("x-timezone");
  const timezone = normalizeTimeZone(
    (isValidTimeZone(headerTz) ? headerTz : undefined) ??
      c.req.query("timezone") ??
      profile?.timezone ??
      c.env.DEFAULT_TIMEZONE
  );

  return {
    db,
    workspaceId: wsCtx.workspaceId,
    workspaceName: wsRow?.name ?? wsCtx.workspaceName,
    workspaceType: wsCtx.workspaceType,
    businessType: wsRow?.businessType ?? null,
    businessCategory: wsRow?.businessCategory ?? null,
    ownerUserId: wsCtx.user.id,
    role: wsCtx.role as BusinessRole,
    isOwner: wsCtx.role === "owner",
    actorUserId: authUser.id,
    actorName: profile?.name || authUser.name || authUser.email,
    timezone,
    currency: profile?.currency || "PHP",
    language: (profile?.preferredLanguage as LanguageCode) || "en",
    env: c.env,
  };
}

export function requireMinRole(ctx: BusinessRequestContext, minimum: BusinessRole, action: string): void {
  if (!roleAtLeast(ctx.role, minimum)) {
    throw new AuthorizationError(
      403,
      `Your role (${ctx.role}) is not allowed to ${action}. Ask a workspace admin or owner.`
    );
  }
}

export function validationError(
  c: BusinessHonoContext,
  error: { flatten: () => unknown },
  message = "Please check the highlighted fields."
) {
  return c.json({ error: message, code: "VALIDATION_ERROR", details: error.flatten() }, 400);
}

export function notFound(c: BusinessHonoContext, message = "Record not found.") {
  return c.json({ error: message, code: "NOT_FOUND" }, 404);
}

export function conflict(c: BusinessHonoContext, message: string, code = "CONFLICT") {
  return c.json({ error: message, code }, 409);
}
