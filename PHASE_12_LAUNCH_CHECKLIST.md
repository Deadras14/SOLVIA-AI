# SOLVIA AI — Phase 12 Launch Checklist

## Completed Locally (PASS)

- [x] Cloudflare-only architecture verified (no Supabase, Firebase, PostgreSQL, or Vercel backend)
- [x] Zero TypeScript errors (`npm run typecheck`)
- [x] Zero ESLint errors or warnings (`npm run lint`)
- [x] All automated tests passing (`15/15` files, `109/109` tests via `vitest run`)
- [x] Production Worker + Static Assets build verified (`npm run build`)
- [x] Local D1 migrations `0001`–`0011` applied (`No migrations to apply!`)
- [x] Security headers, `X-Request-Id`, and masked error handling enabled in `worker/index.ts`
- [x] Hardcoded fake data scan clean; demo seeding gated to dev + explicit header
- [x] Secret scan clean (zero hardcoded API keys or secrets)
- [x] `public/robots.txt` and `public/sitemap.xml` present
- [x] Multi-currency integer minor-unit math verified (0-decimal `JPY`/`KRW` + 2-decimal `PHP`/etc.)
- [x] Only `PH` (`PHP`) active in `country_configurations`

## Required Before Staging Deploy (BLOCKED)

- [ ] Provision real staging D1 database, R2 bucket, KV namespace, and Queues on Cloudflare
- [ ] Replace `REPLACE_WITH_STAGING_*` placeholders in `wrangler.jsonc`
- [ ] Set Wrangler secrets for staging (`BETTER_AUTH_SECRET`, `TURNSTILE_SECRET_KEY`, optional PayMongo sandbox keys)
- [ ] Run `npx wrangler d1 migrations apply DB --remote --env staging`
- [ ] Verify live Workers AI model availability (`@cf/zai-org/glm-4.7-flash`) on staging
- [ ] Verify PayMongo sandbox checkout & HMAC webhook end-to-end

## Required Before Production Launch (BLOCKED — Requires Explicit Approval)

- [ ] Provision real production D1 database, R2 bucket, KV namespace, and Queues on Cloudflare
- [ ] Replace `REPLACE_WITH_PRODUCTION_*` placeholders in `wrangler.jsonc`
- [ ] Configure production Wrangler secrets (`BETTER_AUTH_SECRET`, `TURNSTILE_SECRET_KEY`, PayMongo live keys)
- [ ] Complete manual/automated responsive browser QA across `1440×900`, `1280×800`, `768×1024`, `390×844`, and `360×800`
- [ ] Configure D1 Time Travel / scheduled export backup verification
- [ ] Commit & push Phases 9–12 changes to `origin/main` after review
- [ ] Obtain explicit user authorization before running `wrangler deploy --env production`
