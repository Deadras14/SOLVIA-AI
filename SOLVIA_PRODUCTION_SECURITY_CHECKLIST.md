# SOLVIA AI — Production Security Checklist

## Verified in Staging / Codebase

- [x] `DEMO_MODE` set to `"false"` in both `staging` and `production` (`wrangler.jsonc`)
- [x] `BETTER_AUTH_SECRET` generated locally and uploaded via `wrangler secret put` (never committed)
- [x] Zero hardcoded secrets, API keys, or tokens in `src/`, `worker/`, or `public/`
- [x] Private R2 bucket (`solvia-documents-staging`) with zero public access
- [x] Security headers active on live staging (`Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-Request-Id`)
- [x] Workspace isolation enforced in backend via `authorizeWorkspaceAccess()`
- [x] Zero `dangerouslySetInnerHTML`, `innerHTML`, `eval(`, `new Function`, or `sql.raw`
- [x] `/api/billing/webhooks/paymongo` uses HMAC signature verification

## Pending Before Public Production Launch

- [ ] Confirm HTTPS/SSL active with zero browser warnings on custom domain
- [ ] Replace dev Turnstile test key with real Cloudflare Turnstile sitekey + `TURNSTILE_SECRET_KEY`
- [ ] Configure PayMongo webhook signing secret in staging & production
- [ ] Verify backup / D1 Time Travel recovery drill before accepting paying customers
- [ ] Configure separate `solvia-ai-production` resources and secrets
- [ ] Explicit user approval before deploying production
