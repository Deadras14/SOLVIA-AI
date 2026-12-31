interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateLimitBucket>();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

export function checkRateLimit(
  key: string,
  maxRequests = Number(process.env.RATE_LIMIT_MAX_REQUESTS || 60),
  windowMs = Number(process.env.RATE_LIMIT_WINDOW_MS || 60_000)
): RateLimitResult {
  const now = Date.now();
  const current = buckets.get(key);

  if (!current || current.resetAt <= now) {
    const next: RateLimitBucket = {
      count: 1,
      resetAt: now + windowMs,
    };
    buckets.set(key, next);
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - 1),
      resetAt: next.resetAt,
    };
  }

  if (current.count >= maxRequests) {
    return {
      allowed: false,
      remaining: 0,
      resetAt: current.resetAt,
    };
  }

  current.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - current.count),
    resetAt: current.resetAt,
  };
}

export function resetRateLimitStore(): void {
  buckets.clear();
}
