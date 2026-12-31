import type { Env } from "../../worker-configuration";

export interface KvRateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

const memoryFallback = new Map<string, { count: number; resetAt: number }>();

/**
 * Rate limiter backed by Cloudflare KV (`SOLVIA_CACHE`) for ephemeral counters.
 * Never stores private transaction or document data in KV.
 */
export async function checkKvRateLimit(
  env: Pick<Env, "SOLVIA_CACHE">,
  key: string,
  maxRequests = 60,
  windowSeconds = 60
): Promise<KvRateLimitResult> {
  const now = Date.now();
  const cacheKey = `rl:${key}`;

  if (env.SOLVIA_CACHE) {
    try {
      const raw = await env.SOLVIA_CACHE.get(cacheKey);
      const parsed = raw
        ? (JSON.parse(raw) as { count: number; resetAt: number })
        : null;

      if (!parsed || parsed.resetAt <= now) {
        const next = { count: 1, resetAt: now + windowSeconds * 1000 };
        await env.SOLVIA_CACHE.put(cacheKey, JSON.stringify(next), {
          expirationTtl: Math.max(60, windowSeconds),
        });
        return {
          allowed: true,
          remaining: Math.max(0, maxRequests - 1),
          resetAt: next.resetAt,
        };
      }

      if (parsed.count >= maxRequests) {
        return { allowed: false, remaining: 0, resetAt: parsed.resetAt };
      }

      const updated = { count: parsed.count + 1, resetAt: parsed.resetAt };
      await env.SOLVIA_CACHE.put(cacheKey, JSON.stringify(updated), {
        expirationTtl: Math.max(60, Math.ceil((parsed.resetAt - now) / 1000)),
      });
      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - updated.count),
        resetAt: updated.resetAt,
      };
    } catch {
      // Fall through safely to in-memory fallback
    }
  }

  const current = memoryFallback.get(cacheKey);
  if (!current || current.resetAt <= now) {
    const next = { count: 1, resetAt: now + windowSeconds * 1000 };
    memoryFallback.set(cacheKey, next);
    return { allowed: true, remaining: Math.max(0, maxRequests - 1), resetAt: next.resetAt };
  }
  if (current.count >= maxRequests) {
    return { allowed: false, remaining: 0, resetAt: current.resetAt };
  }
  current.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - current.count),
    resetAt: current.resetAt,
  };
}
