import type { Env } from "../../worker-configuration";

export interface TurnstileVerificationResult {
  success: boolean;
  isDemoBypass: boolean;
  errorCodes?: string[];
}

const TEST_SECRET_PASS = "1x0000000000000000000000000000000AA";
const usedTokensFallback = new Set<string>();

/**
 * Server-side Cloudflare Turnstile Siteverify validation.
 * - Tracks used tokens in KV (`SOLVIA_CACHE`) to reject duplicate token replay.
 * - Never allows a bypass in staging or production.
 */
export async function verifyTurnstileToken(
  token: string | undefined,
  remoteIp: string | null,
  env: Env
): Promise<TurnstileVerificationResult> {
  const secret = env.TURNSTILE_SECRET_KEY;

  if (!secret || (env.APP_ENV === "development" && secret === TEST_SECRET_PASS)) {
    if (env.APP_ENV === "development") {
      if (token === "expired-token") {
        return {
          success: false,
          isDemoBypass: false,
          errorCodes: ["timeout-or-duplicate"],
        };
      }
      return { success: true, isDemoBypass: true };
    }
    return {
      success: false,
      isDemoBypass: false,
      errorCodes: ["missing-turnstile-secret"],
    };
  }

  if (!token || token.trim().length < 5) {
    return {
      success: false,
      isDemoBypass: false,
      errorCodes: ["missing-input-response"],
    };
  }

  // Reject duplicate token reuse
  const tokenKey = `ts_used:${token.slice(0, 64)}`;
  if (env.SOLVIA_CACHE) {
    const alreadyUsed = await env.SOLVIA_CACHE.get(tokenKey);
    if (alreadyUsed) {
      return {
        success: false,
        isDemoBypass: false,
        errorCodes: ["timeout-or-duplicate"],
      };
    }
  } else if (usedTokensFallback.has(tokenKey)) {
    return {
      success: false,
      isDemoBypass: false,
      errorCodes: ["timeout-or-duplicate"],
    };
  }

  const formData = new FormData();
  formData.append("secret", secret);
  formData.append("response", token);
  if (remoteIp) {
    formData.append("remoteip", remoteIp);
  }

  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: formData,
  });

  if (!res.ok) {
    return {
      success: false,
      isDemoBypass: false,
      errorCodes: [`http-${res.status}`],
    };
  }

  const data = (await res.json()) as {
    success: boolean;
    "error-codes"?: string[];
  };

  if (data.success) {
    if (env.SOLVIA_CACHE) {
      await env.SOLVIA_CACHE.put(tokenKey, "1", { expirationTtl: 300 });
    } else {
      usedTokensFallback.add(tokenKey);
    }
  }

  return {
    success: Boolean(data.success),
    isDemoBypass: false,
    errorCodes: data["error-codes"],
  };
}
