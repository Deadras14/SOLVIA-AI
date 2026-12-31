import type { DrizzleD1Database } from "drizzle-orm/d1";
import { auditLogs, schema, workspaceAuditLogs } from "../../../worker/db/schema";

export async function recordWorkspaceAudit(
  db: DrizzleD1Database<typeof schema>,
  input: {
    actorUserId: string;
    workspaceId?: string | null;
    action: string;
    resourceType: string;
    resourceId?: string | null;
    metadata?: Record<string, unknown>;
  }
) {
  const nowIso = new Date().toISOString();
  const metaJson = JSON.stringify(input.metadata ?? {});

  await db.insert(workspaceAuditLogs).values({
    id: crypto.randomUUID(),
    workspaceId: input.workspaceId ?? null,
    actorUserId: input.actorUserId,
    action: input.action,
    resourceType: input.resourceType,
    resourceId: input.resourceId ?? null,
    metadata: metaJson,
    createdAt: nowIso,
  });

  await db.insert(auditLogs).values({
    id: crypto.randomUUID(),
    userId: input.actorUserId,
    workspaceId: input.workspaceId ?? null,
    action: input.action,
    resourceType: input.resourceType,
    resourceId: input.resourceId ?? null,
    metadata: metaJson,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
}
