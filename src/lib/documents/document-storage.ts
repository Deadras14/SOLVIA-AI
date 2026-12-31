/**
 * Generates server-controlled Cloudflare R2 storage keys.
 * NEVER uses user-supplied paths or original filenames as storage keys.
 */
export function buildOriginalDocumentR2Key(
  userId: string,
  workspaceId: string,
  documentId: string
): string {
  return `documents/${userId}/${workspaceId}/${documentId}/original`;
}

export function buildDocumentPageImageR2Key(
  userId: string,
  workspaceId: string,
  documentId: string,
  pageNumber: number
): string {
  const safePage = Math.max(1, Math.min(10, Math.floor(pageNumber)));
  return `documents/${userId}/${workspaceId}/${documentId}/pages/${safePage}.jpg`;
}
