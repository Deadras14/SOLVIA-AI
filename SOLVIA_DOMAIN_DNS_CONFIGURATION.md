# SOLVIA AI — Domain & DNS Configuration

## Current Status

- **Temporary Staging URL:** `https://solvia-ai-staging.solvia-ai-ph.workers.dev` (DNS live on Cloudflare `HKG`; TLS cert propagating right after initial subdomain registration).
- **Custom Domain:** **PENDING** — no custom domain has been purchased or attached yet.

## Recommended Domain Options (Check Live Availability Before Buying)

1. `solviaapp.com` — budget-friendly (typically ~\$10–\$15/year at Cloudflare Registrar at wholesale cost).
2. `solvia.ai` — strong brand fit for an AI SaaS (typically higher renewal cost — `.ai` domains are commonly ~\$60–\$80+/year with a 2-year minimum).
3. `solvia.com` — likely taken or aftermarket (check before budgeting).

**Recommended Registrar:** [Cloudflare Registrar](https://dash.cloudflare.com/) (at-cost renewal pricing, zero markup, built-in DNS + free Universal SSL/TLS + Workers Custom Domains).

## Planned Subdomain Routing

| Hostname | Purpose |
|---|---|
| `www.<yourdomain>` | Public marketing website & landing page |
| `app.<yourdomain>` | Authenticated SOLVIA AI web app |
| `api.<yourdomain>` | Optional dedicated API hostname (not required when `/api/*` runs on the same Worker) |
| `staging.<yourdomain>` | Optional staging custom domain |

No DNS changes will be made without explicit approval.
