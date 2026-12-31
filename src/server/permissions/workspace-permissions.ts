import { and, eq, isNull } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { Env } from "../../../worker-configuration";
import {
  authenticateRequest,
  AuthorizationError,
  type AuthenticatedUser,
  type AuthorizedWorkspaceContext,
  type WorkspaceRole,
  type WorkspaceType,
} from "../../../worker/lib/auth-guard";
import { schema, workspaceMembers, workspaces } from "../../../worker/db/schema";

const ROLE_WEIGHT: Record<WorkspaceRole, number> = {
  member: 1,
  admin: 2,
  owner: 3,
};

/**
 * Authenticates the current user strictly from the server-validated Better Auth session.
 * Never accepts user_id from request bodies.
 */
export async function requireAuthenticatedUser(
  request: Request,
  env: Env
): Promise<AuthenticatedUser> {
  return authenticateRequest(request, env);
}

/**
 * Verifies the user is an active member of `workspaceId` in Cloudflare D1.
 * By default allows active workspaces; set `allowArchived: true` for restore/settings views.
 */
export async function requireWorkspaceMembership(
  db: DrizzleD1Database<typeof schema>,
  user: AuthenticatedUser,
  workspaceId: string,
  options?: {
    requiredType?: WorkspaceType;
    minRole?: WorkspaceRole;
    requireOwner?: boolean;
    allowArchived?: boolean;
  }
): Promise<AuthorizedWorkspaceContext & { status: "active" | "archived" }> {
  if (!workspaceId || typeof workspaceId !== "string") {
    throw new AuthorizationError(403, "A valid workspace ID is required.");
  }

  const rows = await db
    .select({
      workspaceId: workspaces.id,
      workspaceType: workspaces.type,
      workspaceName: workspaces.name,
      ownerId: workspaces.ownerId,
      ownerUserId: workspaces.ownerUserId,
      workspaceStatus: workspaces.status,
      memberRole: workspaceMembers.role,
      memberStatus: workspaceMembers.status,
    })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
    .where(
      and(
        eq(workspaceMembers.workspaceId, workspaceId),
        eq(workspaceMembers.userId, user.id),
        isNull(workspaces.deletedAt)
      )
    )
    .limit(1);

  const match = rows[0];
  if (!match || match.memberStatus === "removed") {
    throw new AuthorizationError(
      403,
      "Access denied: you do not have permission to access this workspace."
    );
  }

  const wsStatus = (match.workspaceStatus || "active") as "active" | "archived";
  if (!options?.allowArchived && wsStatus === "archived") {
    throw new AuthorizationError(
      403,
      "This workspace is archived. Restore it before making changes."
    );
  }

  const role = match.memberRole as WorkspaceRole;
  const workspaceType = match.workspaceType as WorkspaceType;
  const isOwner =
    match.ownerId === user.id || match.ownerUserId === user.id || role === "owner";

  if (options?.requireOwner && !isOwner) {
    throw new AuthorizationError(403, "Workspace owner permission is required.");
  }

  if (options?.minRole && ROLE_WEIGHT[role] < ROLE_WEIGHT[options.minRole]) {
    throw new AuthorizationError(
      403,
      `Insufficient workspace permissions (requires ${options.minRole}).`
    );
  }

  if (options?.requiredType && workspaceType !== options.requiredType) {
    throw new AuthorizationError(
      403,
      `Workspace boundary violation: expected ${options.requiredType} workspace.`
    );
  }

  return {
    user,
    workspaceId: match.workspaceId,
    workspaceType,
    workspaceName: match.workspaceName,
    role,
    isOwner,
    status: wsStatus,
  };
}

export async function requireWorkspaceOwner(
  db: DrizzleD1Database<typeof schema>,
  user: AuthenticatedUser,
  workspaceId: string,
  options?: { allowArchived?: boolean }
) {
  return requireWorkspaceMembership(db, user, workspaceId, {
    requireOwner: true,
    allowArchived: options?.allowArchived,
  });
}

export async function requireWorkspaceRole(
  db: DrizzleD1Database<typeof schema>,
  user: AuthenticatedUser,
  workspaceId: string,
  minRole: WorkspaceRole,
  options?: { allowArchived?: boolean }
) {
  return requireWorkspaceMembership(db, user, workspaceId, {
    minRole,
    allowArchived: options?.allowArchived,
  });
}
