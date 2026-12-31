# SOLVIA AI — Database Configuration

## Primary Database Decision

- **Selected Database:** Cloudflare D1 (SQLite) + Drizzle ORM
- **MongoDB:** **Not used / not needed.** D1 is already integrated across all 11 migrations and 96 tables. Introducing MongoDB would duplicate sources of truth and increase cost/complexity.

## Environments

| Environment | Database Name | Database ID | Status |
|---|---|---|---|
| Local Dev | `solvia-ai-dev` | `00000000-0000-0000-0000-000000000001` | ✅ 11 migrations applied locally |
| Staging | `solvia-ai-staging` | `dc357dca-5869-4af9-af60-7743370a17e7` (APAC) | ✅ 11 migrations applied (**96 tables live**) |
| Production | `solvia-ai-production` | `REPLACE_WITH_PRODUCTION_D1_DATABASE_ID` | ⏳ Pending provisioning & approval |

## Verified Live Staging Query

- Total tables: `96`
- `country_configurations`: `PH` (`Philippines`) is `is_active = 1`; `AU`, `CA`, `GB`, `JP`, `KR`, `MY`, `SG`, `US` are `0`.
- Query latency observed from Wrangler remote API: `0.29ms`.

## Safety

- No destructive migrations executed.
- Staging and local D1 are strictly separated.
