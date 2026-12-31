# SOLVIA AI — Infrastructure Setup Guide & Status

**Date:** 2026-12-31
**Cloudflare Account:** `ralphalmarez29@gmail.com` (`ce29fc7f8807778fa1a5efa09ddf6013`)
**Staging URL:** `https://solvia-ai-staging.solvia-ai-ph.workers.dev` (Version `936e0c7b-2291-44dc-9ae9-5f6efe32c143`)

## Current Infrastructure Status

| Component | Service | Status | Notes |
|---|---|---|---|
| Source Control | GitHub (`Deadras14/SOLVIA-AI`) | **COMPLETED** | Private/remote `origin/main` connected |
| Hosting & API | Cloudflare Workers + Hono + Static Assets | **STAGING LIVE** | HTTP `200` on `HKG` edge; HTTPS cert propagating |
| Main Database | Cloudflare D1 (APAC) | **STAGING LIVE** | `solvia-ai-staging` (`dc357dca-5869-4af9-af60-7743370a17e7`), 11 migrations, 96 tables |
| MongoDB | Not used | **NOT APPLICABLE** | D1 is already integrated as the single source of truth |
| File Storage | Cloudflare R2 (private) | **STAGING LIVE** | `solvia-documents-staging` (Standard, private) |
| Cache / Rate Limits | Cloudflare KV | **STAGING LIVE** | `staging-SOLVIA_CACHE` (`3ceae834c86145a2aa8493c5a5b7b69f`) |
| AI | Cloudflare Workers AI | **STAGING CONFIGURED** | `@cf/zai-org/glm-4.7-flash` (`AI_MODE=live`) |
| Background Jobs | Cloudflare Queues | **STAGING LIVE** | `solvia-document-queue-staging` & `solvia-reminder-delivery-staging` |
| Scheduled Jobs | Cloudflare Cron Triggers | **STAGING LIVE** | `* * * * *` |
| Auth Secret | `BETTER_AUTH_SECRET` | **STAGING SET** | Generated locally & uploaded via `wrangler secret put` |
| Custom Domain & DNS | Not yet purchased/connected | **PENDING** | Waiting for user domain choice |
| Payment Provider | PayMongo / Xendit | **BLOCKED (ONBOARDING)** | Merchant account, KYC, & sandbox/live keys pending |
| Production Env | `solvia-ai-production` | **NOT DEPLOYED** | Placeholder IDs in `wrangler.jsonc`; requires explicit approval |
