# SOLVIA AI — Security & Privacy Plan (Cloudflare Stack)

1. **Authentication:** Better Auth + Cloudflare D1 with secure cookies (`useSecureCookies: true` in production) and `BETTER_AUTH_SECRET` stored as a Wrangler secret.
2. **Backend Tenant Isolation:** `worker/lib/auth-guard.ts` enforces authentication, `workspace_members` verification, role checks, and `personal` vs `business` workspace type checks on every protected query. Verified by automated tests in `tests/security/workspace-isolation.test.ts`.
3. **Bot Protection & Rate Limiting:** Cloudflare Turnstile Siteverify validation (`worker/lib/turnstile.ts`) on auth flows and Cloudflare KV (`SOLVIA_CACHE`) rate limiting (`worker/lib/rate-limit.ts`).
4. **Private R2 Storage:** Document bucket `R2` is private. Uploads validate MIME type (PDF, JPG, JPEG, PNG) and size (≤ 10 MB). Downloads stream through authorized Worker routes with `Cache-Control: private, no-store`.
5. **No Private Data in KV:** KV is restricted exclusively to ephemeral rate-limit/cache counters.
6. **AI Privacy & Safety:** Common contact PII is redacted before AI calls; API secrets never reach frontend bundles; high-stakes tax/legal/medical prompts include explicit non-professional disclaimers.
