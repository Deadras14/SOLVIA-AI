export type SSEEventName = "meta" | "token" | "structured" | "done" | "error";

export function formatSSEEvent(event: SSEEventName, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export function encodeSSEChunk(event: SSEEventName, data: unknown): Uint8Array {
  return new TextEncoder().encode(formatSSEEvent(event, data));
}

/**
 * Extracts text tokens from a Cloudflare Workers AI SSE line (`data: {"response":"..."}`
 * or OpenAI-compatible `data: {"choices":[{"delta":{"content":"..."}}]}`).
 */
export function extractTokenFromWorkersAILine(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("data:")) return null;
  const payload = trimmed.slice(5).trim();
  if (!payload || payload === "[DONE]") return null;

  try {
    const parsed = JSON.parse(payload) as {
      response?: string;
      choices?: Array<{ delta?: { content?: string } }>;
    };
    if (typeof parsed.response === "string") return parsed.response;
    const delta = parsed.choices?.[0]?.delta?.content;
    if (typeof delta === "string") return delta;
  } catch {
    return null;
  }
  return null;
}
