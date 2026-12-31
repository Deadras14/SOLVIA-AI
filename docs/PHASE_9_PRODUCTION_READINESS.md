# SOLVIA AI — Phase 9 Security Audit, Performance & Production Readiness Runbook

## 1. Architecture Summary (Cloudflare-Only)
- **Frontend:** React 19, TypeScript, Vite (`manualChunks` vendor splitting), Tailwind CSS v4
- **API / Backend:** Cloudflare Workers + Hono (`worker/index.ts`)
- **Database:** Cloudflare D1 (SQLite) + Drizzle ORM — 9 forward-only migrations (`0001`–`0009`)
- **Storage:** Cloudflare R2 private bucket (`documents/{user_id}/{workspace_id}/{document_id}/original`)
- **AI:** Cloudflare Workers AI adapter (`src/lib/ai/`) — mock mode locally, live mode in staging/production
- **Queues & Cron:** `SOLVIA_DOCUMENT_QUEUE`, `SOLVIA_REMINDER_QUEUE`, 1-minute Cron trigger
- **Auth:** Better Auth (D1 Drizzle adapter, `cookieCache.enabled: false` for immediate logout revocation)
- **Billing:** PayMongo adapter with HMAC-SHA256 webhook verification (`Paymongo-Signature`)
- **Zero forbidden dependencies:** No Supabase, Firebase, PostgreSQL, or Vercel backend.

## 2. Security Audit Findings & Status
| Severity | Finding | Status | Evidence |
|---|---|---|---|
| **High** | Legacy `DashboardPage` and `AppShell` displayed static `demo-data.ts` arrays instead of live D1 records | **Fixed** | Rewritten to fetch `/api/profile`, `/api/workspaces`, `/api/personal/overview`, `/api/business/overview`, `/api/documents`, `/api/assistant/usage`, `/api/automation/notifications` |
| **High** | `phase1Routes` wildcard auth middleware intercepted public `/api/billing/plans` & HMAC webhook `/api/billing/webhooks/paymongo` | **Fixed** | Mounted `/api/billing` ahead of `phase1Routes` in `worker/index.ts`; verified in `phase8-billing.test.ts` |
| **Medium** | `POST /api/billing/subscription/reactivate` fell back to `plan_free` on cancelled paid plans | **Fixed** | Reads actual `planId` directly from `subscriptionPlans` |
| **Medium** | API responses lacked `X-Request-Id`, `Permissions-Policy`, HSTS, and structured error correlation | **Fixed** | Added correlation ID + JSON structured logging + HSTS/Permissions-Policy in `worker/index.ts` |
| **Low** | Missing `robots.txt` / `sitemap.xml` to block indexing of private `/app/` & `/api/` paths | **Fixed** | Added `public/robots.txt` and `public/sitemap.xml` |
| **Low** | Large single JS bundle chunk (`~1.1 MB`) | **Improved** | Added `manualChunks` (`react-vendor`, `ui-icons`, `validation`) in `vite.config.ts` |
| **Info** | Unused `src/features/business/StagePlaceholder.tsx` file remains | Open (safe) | Not imported anywhere |

## 3. Backup & Disaster Recovery Strategy
> **Note:** Remote backups require an authenticated Cloudflare account and provisioned production D1/R2 resources. No automated remote backup exists until deployed.

### D1 Database Backup & Restore
```bash
# Export backup before any production migration
npx wrangler d1 export DB --remote --output backup-$(date +%Y%m%d-%H%M%S).sql

# Verify D1 Time Travel restore point (Cloudflare built-in)
npx wrangler d1 time-travel info DB --timestamp="2026-12-31T00:00:00Z"

# Restore from exported SQL (staging/DR only, never blind-overwrite prod)
npx wrangler d1 execute DB --remote --file=backup-YYYYMMDD-HHMMSS.sql
```

### R2 Document Recovery
- Enable **R2 Object Versioning / Lifecycle Policies** on the production bucket once provisioned.
- Keep `documents` metadata in D1 synchronized with `documents/{user_id}/{workspace_id}/{document_id}/original` object keys.

### Application Rollback
```bash
# List recent Worker deployments and roll back immediately if smoke checks fail
npx wrangler deployments list
npx wrangler rollback <deployment-id>
```

## 4. Controlled Deployment Pipeline
1. **Local checks:** `npm run typecheck && npm run lint && npm test && npm run build`
2. **Replace placeholder IDs** in `wrangler.jsonc` (`staging` and `production` D1 `database_id`, KV `id`, R2 bucket names).
3. **Set Worker secrets** (never commit secrets):
   - `BETTER_AUTH_SECRET`
   - `TURNSTILE_SECRET_KEY`
   - `PAYMONGO_SECRET_KEY`
   - `PAYMONGO_WEBHOOK_SECRET`
   - `BILLING_ADMIN_EMAILS`
4. **Apply migrations to staging:** `npx wrangler d1 migrations apply DB --env staging --remote`
5. **Deploy staging & smoke test:** `npx wrangler deploy --env staging` → check `/api/health`
6. **Production approval** → backup D1 → apply migrations → `npx wrangler deploy --env production` → verify `/api/health`.

## 5. Production Readiness Checklist
| Category | Status | Notes |
|---|---|---|
| Real D1 Integration | **Passed (Local)** | Verified via API + direct `wrangler d1 execute` SELECT/UPDATE/DELETE |
| Authentication & Logout Revocation | **Passed** | Better Auth + `cookieCache.enabled: false` verified in `phase1` tests |
| Tenant & Workspace Isolation | **Passed** | Verified across `workspace-isolation.test.ts` + Phases 4–8 suites |
| API Validation & Security Headers | **Passed** | Zod schemas, `X-Request-Id`, `nosniff`, `DENY`, `HSTS`, `Permissions-Policy` |
| Payment Webhook Security | **Passed (Unit/Integration)** | HMAC-SHA256 verified, bad sig `401`, duplicate event deduplicated |
| AI Action Approval & Allowlists | **Passed** | Consequential actions require explicit user approval (`phase4`–`phase7`) |
| SEO & Private Route `Disallow` | **Passed** | `public/robots.txt` + `public/sitemap.xml` added |
| TypeScript / ESLint / Build | **Passed** | 0 errors, 0 warnings |
| Automated Test Suite | **Passed** | 13/13 files, 104/104 tests |
| Live PayMongo Sandbox Credentials | **Not Tested** | Awaiting `PAYMONGO_SECRET_KEY` / `PAYMONGO_WEBHOOK_SECRET` |
| Remote Cloudflare Staging/Prod Deploy | **Not Tested** | Awaiting real D1/KV/R2 IDs and explicit user authorization |
| Automated Chrome Viewport QA | **Not Tested** | Blocked by macOS `DevToolsActivePort` permission |
