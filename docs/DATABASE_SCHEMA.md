# SOLVIA AI — Cloudflare D1 Database Schema (SQLite)

Migrations live in `migrations/0001_initial_schema.sql` and are mirrored in Drizzle ORM at `worker/db/schema.ts`.

## Better Auth Tables
- `user`, `session`, `account`, `verification`

## SOLVIA AI Domain Tables (16)
1. `profiles`
2. `workspaces`
3. `workspace_members`
4. `conversations`
5. `messages`
6. `documents` (references private R2 object key `r2_key`)
7. `tasks`
8. `reminders`
9. `personal_expenses`
10. `business_transactions`
11. `products`
12. `inventory_movements`
13. `customers`
14. `ai_usage`
15. `subscriptions`
16. `audit_logs`

## Tenant Isolation Without PostgreSQL RLS
Cloudflare D1 does not provide PostgreSQL Row Level Security. Every protected Worker endpoint calls:
1. `authenticateRequest(request, env)` — authenticates the Better Auth cookie session.
2. `authorizeWorkspaceAccess(db, user, workspaceId, options)` — verifies `workspace_members` membership, role/ownership, and workspace `type` (`personal` vs `business`).
3. Scopes every SQL query strictly to `ctx.workspaceId`.
