// Verifies that a document belongs to the authenticated owner's Personal Desk
// workspace before it can be referenced by a reminder, expense, or proposal.
import { and, eq, isNull } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { documents, schema } from "../../../worker/db/schema";

export async function isPersonalDocumentOwned(
  db: DrizzleD1Database<typeof schema>,
  workspaceId: string,
  ownerUserId: string,
  documentId: string
): Promise<boolean> {
  const rows = await db
    .select({ id: documents.id })
    .from(documents)
    .where(
      and(
        eq(documents.id, documentId),
        eq(documents.workspaceId, workspaceId),
        eq(documents.uploadedBy, ownerUserId),
        isNull(documents.deletedAt)
      )
    )
    .limit(1);
  return Boolean(rows[0]);
}
