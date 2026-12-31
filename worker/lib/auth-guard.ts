import { and, eq, isNull } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { Env } from "../../worker-configuration";
import { createAuth } from "../auth/better-auth";
import { schema, workspaceMembers, workspaces } from "../db/schema";

export type WorkspaceRole = "owner" | "admin" | "member";
export type WorkspaceType = "personal" | "business";

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  isDemo: boolean;
}

export interface AuthorizedWorkspaceContext {
  user: AuthenticatedUser;
  workspaceId: string;
  workspaceType: WorkspaceType;
  workspaceName: string;
  role: WorkspaceRole;
  isOwner: boolean;
}

export class AuthorizationError extends Error {
  readonly status: 401 | 403 | 404;

  constructor(status: 401 | 403 | 404, message: string) {
    super(message);
    this.status = status;
  }
}

export const DEMO_USER_ID = "00000000-0000-4000-8000-000000000001";
export const DEMO_PERSONAL_WORKSPACE_ID = "00000000-0000-4000-8000-000000000011";
export const DEMO_BUSINESS_WORKSPACE_ID = "00000000-0000-4000-8000-000000000012";

/**
 * Step 1 of mandatory tenant isolation:
 * Authenticate the current user via Better Auth session cookie.
 * In development DEMO_MODE, if no session cookie is present and the client explicitly
 * sends `X-Solvia-Demo: true`, falls back to the seeded demo user.
 */
export async function authenticateRequest(
  request: Request,
  env: Env
): Promise<AuthenticatedUser> {
  try {
    const auth = createAuth(env);
    const sessionData = await auth.api.getSession({
      headers: request.headers,
    });
    if (sessionData?.user) {
      return {
        id: sessionData.user.id,
        email: sessionData.user.email,
        name: sessionData.user.name,
        isDemo: false,
      };
    }
  } catch {
    // Continue to check if development demo session is permitted
  }

  const demoAllowed = env.DEMO_MODE === "true" && env.APP_ENV === "development";
  if (demoAllowed && request.headers.get("x-solvia-demo") === "true") {
    return {
      id: DEMO_USER_ID,
      email: "maria.santos@demo.solvia.ai",
      name: "Maria Santos (Demo User)",
      isDemo: true,
    };
  }

  throw new AuthorizationError(401, "Authentication required.");
}

const ROLE_WEIGHT: Record<WorkspaceRole, number> = {
  member: 1,
  admin: 2,
  owner: 3,
};

/**
 * Steps 2–6 of mandatory tenant isolation (replaces PostgreSQL RLS in D1):
 * - Verifies workspace exists and is not soft-deleted.
 * - Verifies current user is an active member in `workspace_members`.
 * - Verifies role / ownership requirements.
 * - Verifies workspace type ('personal' vs 'business') if required.
 * - Never trusts browser-supplied workspaceId without D1 verification.
 */
export async function authorizeWorkspaceAccess(
  db: DrizzleD1Database<typeof schema>,
  user: AuthenticatedUser,
  requestedWorkspaceId: string,
  options?: {
    requiredType?: WorkspaceType;
    minRole?: WorkspaceRole;
    requireOwner?: boolean;
  }
): Promise<AuthorizedWorkspaceContext> {
  if (!requestedWorkspaceId || typeof requestedWorkspaceId !== "string") {
    throw new AuthorizationError(403, "A valid workspace ID is required.");
  }

  const rows = await db
    .select({
      workspaceId: workspaces.id,
      workspaceType: workspaces.type,
      workspaceName: workspaces.name,
      ownerId: workspaces.ownerId,
      memberRole: workspaceMembers.role,
    })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
    .where(
      and(
        eq(workspaceMembers.workspaceId, requestedWorkspaceId),
        eq(workspaceMembers.userId, user.id),
        isNull(workspaces.deletedAt)
      )
    )
    .limit(1);

  const match = rows[0];
  if (!match) {
    throw new AuthorizationError(
      403,
      "Access denied: you do not have permission to access this workspace."
    );
  }

  const role = match.memberRole as WorkspaceRole;
  const workspaceType = match.workspaceType as WorkspaceType;
  const isOwner = match.ownerId === user.id || role === "owner";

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
  };
}
