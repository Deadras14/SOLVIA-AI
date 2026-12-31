# SOLVIA AI — AI Provider Configuration

## Environment Variables (`wrangler.jsonc`)
| Variable | Dev Default | Staging / Prod | Purpose |
| :--- | :--- | :--- | :--- |
| `AI_MODE` | `mock` | `live` | Switches between Mock AI Provider (DEMO MODE) and live Cloudflare Workers AI |
| `AI_CHAT_MODEL` | `@cf/zai-org/glm-4.7-flash` | `@cf/zai-org/glm-4.7-flash` | Primary evaluation model |
| `AI_SECONDARY_MODEL` | `@cf/aisingapore/gemma-sea-lion-v4-27b-it` | `@cf/aisingapore/gemma-sea-lion-v4-27b-it` | Secondary Southeast Asian language evaluation model |
| `AI_MAX_OUTPUT_TOKENS` | `800` | `800` | Max generated tokens per reply |
| `AI_MAX_HISTORY_MESSAGES` | `12` | `12` | Bounded conversation context window |
| `AI_MAX_TOOL_CALLS` | `3` | `3` | Max tool invocations per user request |
| `AI_DAILY_REQUEST_LIMIT` | `10` | `100` / `500` | Per-user daily AI request cap enforced in D1 |

## Enabling Live Workers AI
1. Run `npx wrangler login` to authenticate with your Cloudflare account.
2. Ensure `"ai": { "binding": "AI" }` is enabled for your target environment in `wrangler.jsonc` (already configured for `staging` and `production`).
3. Set `AI_MODE="live"`.
4. Run the optional benchmark script (`scripts/benchmark-workers-ai.ts`) to compare GLM-4.7-Flash and SEA-LION v4 27B before selecting your production default.
