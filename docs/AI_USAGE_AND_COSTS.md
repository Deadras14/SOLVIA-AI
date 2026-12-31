# SOLVIA AI — AI Usage & Cost Control

## Server-Side Enforcement
All usage controls are enforced on the Cloudflare Worker backend (never solely in the browser):
1. **Per-minute rate limiting:** Enforced via Cloudflare KV (`SOLVIA_CACHE`, 20 requests/min per user+IP).
2. **Per-user daily request limit:** Enforced via Cloudflare D1 `ai_usage` count (`AI_DAILY_REQUEST_LIMIT`, default `10/day` in development).
3. **Input length & output token caps:** Maximum `4,000` input characters and `AI_MAX_OUTPUT_TOKENS` (`800`).
4. **Duplicate request protection:** Requests carrying `clientRequestId` are deduplicated via unique D1 index `uq_ai_usage_client_req` so retries never double-charge usage.
5. **Nullable metrics:** When a provider does not supply neuron counts or exact costs, `neuron_usage` and `estimated_cost` remain nullable rather than fabricated.
