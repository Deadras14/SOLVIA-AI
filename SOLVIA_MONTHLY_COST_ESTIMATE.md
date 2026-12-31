# SOLVIA AI — Monthly Cost Estimate (Initial PH Launch)

> Estimates use typical Cloudflare & registrar published pricing. Always verify current pricing at checkout before purchasing.

| Service | Free Allowance | Paid Plan / Pricing | Credit Card Required? | Can Postpone? |
|---|---|---|---|---|
| **Cloudflare Workers** | 100,000 req/day | Workers Paid: **\$5/month** (10M req/mo + higher limits) | For paid/R2/Queues | Initially free; \$5/mo recommended for production |
| **Cloudflare D1** | 5 GB storage, 5M reads/day, 100K writes/day | Included in Workers Paid + usage overages | No (Free) | No — core database |
| **Cloudflare R2** | 10 GB/mo, 1M Class A ops, 10M Class B ops, **\$0 egress** | \$0.015/GB-month above free tier | **Yes (card on file)** | Optional until uploads launch (already enabled!) |
| **Cloudflare KV** | 100K reads/day, 1K writes/day, 1 GB | Included in Workers Paid + usage | No (Free) | No — rate limits/cache |
| **Cloudflare Queues** | Free tier available in current Cloudflare plan | Workers Paid (\$5/mo) + ops overage | Depending on account tier | Optional initially |
| **Cloudflare Workers AI** | Free daily neuron allocation (10,000 neurons/day) | Pay-as-you-go above free allocation | For overage | Can stay within free allocation in beta |
| **MongoDB** | N/A | **\$0 (NOT USED)** | No | Not needed (D1 is primary DB) |
| **Custom Domain (`.com`)** | — | ~\$10–\$15/year (~₱50–₱75/month) | Yes | Can use `workers.dev` during staging |
| **Custom Domain (`.ai`)** | — | ~\$60–\$80+/year (often 2-year minimum) | Yes | Optional |
| **PayMongo / Xendit** | \$0 fixed monthly fee | Per-transaction % + fixed fee (verify at sign-up) | Merchant KYC | Postpone until ready to charge |
| **GitHub** | Free private repos | \$0 | No | Already connected |

## Realistic Initial Budget Summary

- **Current Staging / Early Beta:** **\$0/month** (within Cloudflare free allowances + free `workers.dev`).
- **Low-Cost Production Launch:** **~\$6–\$8/month** (Workers Paid \$5/mo + `.com` domain amortized ~\$1/mo + per-transaction payment fees only when customers pay).
