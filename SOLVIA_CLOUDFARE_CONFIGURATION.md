# SOLVIA AI — Cloudflare Configuration

**Config File:** `wrangler.jsonc`
**Workers.dev Subdomain:** `solvia-ai-ph.workers.dev`
**Account ID:** `ce29fc7f8807778fa1a5efa09ddf6013`

## Staging Environment (`--env staging`) — LIVE

| Binding | Type | Resource / Value |
|---|---|---|
| `DB` | D1 Database | `solvia-ai-staging` (`dc357dca-5869-4af9-af60-7743370a17e7`, APAC) |
| `R2` | R2 Bucket | `solvia-documents-staging` (private, Standard) |
| `SOLVIA_CACHE` | KV Namespace | `3ceae834c86145a2aa8493c5a5b7b69f` |
| `AI` | Workers AI | Bound (`AI_MODE=live`, `@cf/zai-org/glm-4.7-flash`) |
| `SOLVIA_DOCUMENT_QUEUE` | Queue | `solvia-document-queue-staging` (producer + consumer) |
| `SOLVIA_REMINDER_QUEUE` | Queue | `solvia-reminder-delivery-staging` (producer + consumer) |
| `ASSETS` | Static Assets | `./dist/client` (`run_worker_first: ["/api/*"]`) |
| Cron | Trigger | `* * * * *` |
| Secret | Worker Secret | `BETTER_AUTH_SECRET` (set securely via CLI) |

## Production Environment (`--env production`) — PENDING

- `DB`, `R2`, `SOLVIA_CACHE`, `Queues`, and production secrets are **not provisioned yet** (`REPLACE_WITH_PRODUCTION_*` placeholders remain in `wrangler.jsonc`).
- `DEMO_MODE` is `"false"` and `AI_MODE` is `"live"`.
- Requires explicit user approval before provisioning or deploying.
