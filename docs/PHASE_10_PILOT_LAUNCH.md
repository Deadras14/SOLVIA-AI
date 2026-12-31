# SOLVIA AI — Phase 10 Pilot Launch Plan & Beta Readiness

> **Honest Status:** Real-world beta validation has **not** started yet because no external human testers have been invited and no remote staging/production Cloudflare resources have been deployed.

## Pilot Test Journeys (Automated / Local Ready)
| # | Journey | Status |
|---|---|---|
| 1 | Register, log in, and complete onboarding | Verified in `phase1` tests |
| 2 | Create personal tasks and reminders | Verified in `phase4` tests |
| 3 | Record expenses and review budget | Verified in `phase4` tests |
| 4 | Create a business workspace | Verified in `phase1` + `phase5` tests |
| 5 | Create products and customers | Verified in `phase5` tests |
| 6 | Record sales and business expenses | Verified in `phase5` tests |
| 7 | Manage inventory and suppliers | Verified in `phase6` tests |
| 8 | Ask AI to analyze actual records | Verified in `phase2`, `phase5`, `phase7` tests |
| 9 | Create and approve an automation | Verified in `phase7` tests |
| 10 | View subscription plans and billing status | Verified in `phase8` tests |

## Launch Blockers Before Inviting External Beta Users
1. Provision real Cloudflare D1, R2, and KV IDs in `wrangler.jsonc` (`staging` and `production`).
2. Set Worker secrets (`BETTER_AUTH_SECRET`, `TURNSTILE_SECRET_KEY`, `PAYMONGO_SECRET_KEY`, `PAYMONGO_WEBHOOK_SECRET`, `BILLING_ADMIN_EMAILS`).
3. Apply migrations `0001`–`0010` to remote staging D1 and run smoke checks.
4. Perform manual responsive QA across `360px`, `390px`, `768px`, `1440px`, and `1920px`.
5. Configure transactional email provider for live verification and reminder emails.
