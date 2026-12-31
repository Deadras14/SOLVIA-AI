# SOLVIA AI — Payment Provider Setup (PH)

**Current Status:** **BLOCKED (Merchant Onboarding Required)** — Phase 8 billing architecture and HMAC webhook verification are implemented locally, but no live or sandbox merchant account is connected yet.

## Option A vs. Option B (Philippines)

| Criterion | PayMongo (`https://www.paymongo.com/`) | Xendit (`https://www.xendit.co/`) |
|---|---|---|
| PH Eligibility | Built specifically for PH businesses (DTI/SEC/BIR or eligible sole prop) | PH entity / eligible registered business |
| GCash / Maya | Yes (verify current recurring/tokenization eligibility during onboarding) | Yes (eWallet linking/one-time; verify recurring support per merchant tier) |
| Cards (Visa/Mastercard) | Yes | Yes |
| Webhooks & API | REST API + HMAC-signed webhooks (**already integrated in Phase 8!**) | REST API + callback token webhooks |
| Existing SOLVIA Integration | **Ready in `src/server/billing/phase8-routes.ts`** (`/api/billing/webhooks/paymongo`) | Would require adding a Xendit adapter |
| Transaction Fees | Per-transaction (no fixed monthly fee on standard plan; verify current rates at sign-up) | Per-transaction (verify current rates at sign-up) |

> **Recommendation:** Start with **PayMongo** because SOLVIA AI's Phase 8 billing backend and HMAC webhook verification are already built for PayMongo. Verify GCash/Maya recurring support and current fees directly with PayMongo before activating auto-renewal.

## Merchant Onboarding Steps (User Action Required)

1. Create an account at [PayMongo](https://www.paymongo.com/) (or [Xendit](https://www.xendit.co/)).
2. Enable **Test / Sandbox Mode** first (no business approval needed for initial sandbox exploration where permitted).
3. Prepare required PH business verification documents (valid ID, DTI/SEC registration, BIR 2303, bank account) before requesting **Live Mode**.
4. Create **test** secret key & webhook signing secret in the dashboard.
5. Configure them **only** via Wrangler secrets (`wrangler secret put`) — never paste secrets into chat or commit them to Git.
6. Set webhook URL to `https://<your-domain-or-staging>/api/billing/webhooks/paymongo`.

## Proposed Plans (Configured in D1, Not Yet Charging Real Users)

- Free: ₱0
- Personal Plus: ₱199/month
- Business Pro: ₱499/month
- Business Premium: ₱999/month
