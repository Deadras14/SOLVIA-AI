// Typed API client for Phase 7: AI Insights, Automations, Approvals, Reports & Notifications.

export async function autoReq<T>(
  workspaceId: string,
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    "X-Solvia-Demo": "true",
    "X-Workspace-Id": workspaceId,
  };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`/api/automation${path}`, {
    method: options.method ?? "GET",
    headers,
    credentials: "include",
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const json = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok) throw new Error(json?.error || `Request failed (${res.status})`);
  return json as T;
}
