# SOLVIA AI — Deployment Report

**Date:** 2026-12-31
**Environment Deployed:** **Staging ONLY** (Production NOT deployed)

## Staging Deployment Details

- **Worker Name:** `solvia-ai-staging`
- **URL:** `https://solvia-ai-staging.solvia-ai-ph.workers.dev`
- **Current Version ID:** `936e0c7b-2291-44dc-9ae9-5f6efe32c143`
- **Upload Size:** `3168.29 KiB` / `570.91 KiB` gzip + 12 static assets
- **Startup Time:** `51 ms`
- **Edge PoP Verified:** `HKG`

## Live Smoke Test Results

- `GET /` → `HTTP 200`
- `GET /api/health` → `HTTP 200` (`status: "ok"`, `mode: "live"`, `environment: "staging"`, `d1: true`, `r2: true`, `kv: true`, `queues: true`, `workersAi: "configured (@cf/zai-org/glm-4.7-flash)"`)
- `GET /api/global/markets` → `HTTP 200` (live D1 query returning `cc_ph` active)
- `GET /api/billing/plans` → `HTTP 200`

## Pending Before Production Deploy

- SSL/TLS propagation confirmation on `workers.dev` (and/or custom domain).
- PayMongo merchant onboarding, sandbox webhook tests, and live approval.
- Provisioning `solvia-ai-production` D1, R2, KV, Queues, and secrets.
- Manual/automated responsive browser checks across 1440/1280/768/390/360 viewports.
- Explicit user authorization to deploy production.
