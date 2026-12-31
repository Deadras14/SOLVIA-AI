# SOLVIA AI — Phase 5 Implementation Plan (Business Management System)

**Date:** 2026-12-31 · **Predecessor:** Phase 4 complete (80/80 tests, report in `docs/PHASE_4_IMPLEMENTATION_REPORT.md`)
**Stack (unchanged):** React + TypeScript + Vite + Tailwind → Cloudflare Workers (Hono) + D1 + R2 + Workers AI + Queues + Better Auth. No new backend, no new npm dependencies for charts (lightweight SVG charts).

> Visibility note: this environment has no Antigravity GUI (no editor/terminal/browser panel). The Vite dev server at `http://localhost:5173` is kept running with HMR; every file change is shown in the session; each stage is verified with typecheck, automated tests, API calls, and headless-Chrome screenshots.

## 1. What exists today (Stage 1 inspection)

| Layer | Existing asset | Phase 5 use |
| --- | --- | --- |
| Auth / tenancy | `worker/lib/auth-guard.ts` (`authenticateRequest`, `authorizeWorkspaceAccess` with `requiredType`, `minRole`, role weights member < admin < owner), `requireAuthMiddleware` | Reused unchanged. Every business route authenticates, resolves and authorizes the business workspace server-side. |
| Workspaces | Phase 1 `/api/workspaces` (list, create, detail, PATCH, archive/restore), `workspaces.type='business'`, `workspace_members.role` | Business Desk workspace selector reads `/api/workspaces`; settings page uses `/api/workspaces/:id` for owner edits. |
| Documents | Phase 3 `documents`, `document_extractions`, `document_routes` (`/api/documents/upload`, list `?workspaceId=`, review) + R2 | Business expense receipts/bills: list workspace business documents, read reviewed extraction, propose expense, approve, keep `document_id`; uploads reuse `/api/documents/upload` with `workspaceId`. |
| AI | `resolvePhase2AIProvider(env)` (`AI_MODE=mock` → MockAIProvider, `live` → CloudflareWorkersAIProvider), `getAIRuntimeConfig`, `ai_usage` table | Business assistant uses live Workers AI only when explicitly configured (`AI_MODE=live` / `AI_PROVIDER=workers_ai`); mock/deterministic mode otherwise. |
| UI | Design tokens (`#101014`, `#FAFAF7`, `#B6F184`), `src/features/personal/ui.tsx` primitives, `src/lib/personal/{money,timezone,format}.ts`, `PersonalI18nProvider` | Reused: UI primitives, money/timezone helpers, language provider (business keys added to the shared dictionaries). |
| Business data (legacy) | Tables `business_transactions` (Phase 0: type sale/expense, float amounts, no items), `products`, `customers`, `inventory_movements`; localStorage business pages; legacy endpoints `/api/workspaces/:ws/business-transactions` and `/products` | Rebuilt into Phase 5 tables with legacy rows migrated; legacy endpoints kept compatible (same approach as Phase 4 `personal-expenses`). Old localStorage business pages are replaced by API-backed pages; `/app/business/inventory` stays routable but is removed from the sidebar until Phase 6. |

No existing table other than `business_transactions` is modified. `personal_*`, `documents`, `tasks`, `reminders`, auth and workspace tables are untouched.

## 2. Migration 0006 — `migrations/0006_phase5_business_management.sql`

New tables (all workspace-scoped, FKs to `workspaces(id) ON DELETE CASCADE`, integer minor units for money, CHECK constraints):

| Table | Key columns & rules |
| --- | --- |
| `business_customers` | name, phone, email, address, customer_type ∈ (individual, business, other), notes, created_by, created_at, updated_at, archived_at. Index `(workspace_id, name)`, `(workspace_id, archived_at)`. Legacy `customers` rows copied (contact → phone, type `other`). |
| `business_products` | name, description, sku, category, `selling_price_minor ≥ 0`, image_key, is_active, created_at, updated_at. Unique `(workspace_id, sku)` where sku not null. Legacy `products` copied (unit_price×100 → selling_price_minor, deleted_at → is_active=0). |
| `business_services` | name, description, category, `price_minor ≥ 0`, estimated_duration_minutes ≥ 0 null, is_active, timestamps. |
| `business_transactions` (rebuilt) | customer_id → business_customers ON DELETE SET NULL, unique `(workspace_id, transaction_reference)`, transaction_date, subtotal_minor, discount_minor, total_minor (= subtotal − discount, CHECK), amount_paid_minor, balance_minor (= total − paid, CHECK), payment_method ∈ (cash, bank_transfer, ewallet, card, other), payment_status ∈ (paid, partially_paid, unpaid, refunded), notes, idempotency_key (unique per workspace when present), created_by, timestamps. No `deleted_at` (financial records are never deleted). Legacy sale rows copied with one line item each; legacy expense rows copied into `business_expenses`; legacy refs `LEGACY-<id>`. |
| `business_transaction_items` | transaction_id → business_transactions ON DELETE CASCADE, workspace_id, item_type ∈ (product, service, custom), item_reference_id (logical reference, no FK), item_name_snapshot, sku_snapshot, quantity (INTEGER > 0), unit_price_minor ≥ 0, discount_minor ≥ 0, line_total_minor ≥ 0. Line totals and names are snapshots — later price changes never rewrite history. |
| `business_income` | description, category ∈ (product_sales, service_revenue, other_business_income, miscellaneous_income), amount_minor > 0, received_date, payment_method, customer_id nullable, notes, created_by, timestamps. Manual/additional income only — sales are never mirrored here (no double counting). |
| `business_expenses` | title, category ∈ (rent, utilities, internet, supplies, equipment, transportation, marketing, staff_costs, maintenance, other), amount_minor > 0, expense_date, payment_method, vendor_name, document_id → documents ON DELETE SET NULL, notes, created_by, timestamps, archived_at. |
| `business_refunds` | transaction_id → business_transactions ON DELETE RESTRICT, amount_minor > 0, reason, refund_date, created_by, created_at. |
| `business_audit_logs` | actor_id, action, entity_type, entity_id, metadata_json, created_at. Index `(workspace_id, created_at DESC)`. |
| `business_action_proposals` | tool_name CHECK in (create_business_transaction, create_business_expense, create_business_customer, create_business_product, generate_business_report), payload_json, summary, language, source, source_document_id, status ∈ (pending, approved, cancelled, failed), result_resource_type/id, error_message, resolved_at, created_by, timestamps. |

**Rollback strategy:** D1 migrations are forward-only; before `wrangler d1 migrations apply --remote` take an export (`wrangler d1 export DB --remote --output backup.sql`). The migration copies legacy rows before dropping only `business_transactions`; legacy `products` / `customers` tables are retained untouched, so a restore only needs the backup. A manual down script and recovery steps are documented in the Phase 5 report.

## 3. API design — `/api/business/*` (Hono)

Context resolution (`resolveBusinessContext`): `authenticateRequest` → target workspace id from `X-Workspace-Id` header or `workspaceId` query → if absent, first non-deleted business workspace where the caller is a member → `authorizeWorkspaceAccess(db, user, wsId, { requiredType: "business" })` → 403 when not a member, not a business workspace, or role insufficient. Client-supplied `user_id`, `created_by`, totals, balances are ignored; every query filters by `workspace_id = ctx.workspaceId`.

**Role matrix** (weights member 1 < admin 2 < owner 3):

| Capability | member | admin | owner |
| --- | --- | --- | --- |
| Read dashboard, lists, reports, assistant, documents | ✔ | ✔ | ✔ |
| Create/edit customers, record transactions, income, expenses, create proposals/ask assistant | ✔ | ✔ | ✔ |
| Archive/restore customers, products, services, expenses; delete income; edit transactions that have refunds/reduce paid amounts; issue refunds; approve/cancel AI proposals | — | ✔ | ✔ |
| Workspace settings (name, category, timezone) via Phase 1 endpoint | — | — | ✔ (existing rule) |

Endpoints: `/overview`, `/customers`, `/customers/:id`, `/products`, `/products/:id`, `/services`, `/services/:id`, `/transactions` (+ `/:id`, `/:id/refunds`), `/income` (+ `/:id`), `/expenses` (+ `/:id`), `/reports`, `/reports/export`, `/assistant/ask`, `/actions/propose`, `/actions`, `/actions/:id`, `/actions/:id/approve`, `/actions/:id/cancel`, `/documents`, `/documents/:id/suggestion`, `/documents/:id/proposals`, `/settings`, `/activity`.

Error format `{ error, code?, details? }`, statuses 400/401/403/404/409/422.

## 4. Calculation rules (documented once, reused by reports + AI)

- Money is integer minor units (centavos). `line_total_minor = quantity × unit_price_minor − line_discount_minor`.
- `subtotal_minor = Σ line_total_minor`; `discount_minor = transaction discount` (≤ subtotal); `total_minor = subtotal_minor − discount_minor` (server computed).
- `balance_minor = total_minor − amount_paid_minor` (0 ≤ paid ≤ total).
- `payment_status`: user picks paid / partially_paid / unpaid; server enforces consistency with amount paid. `refunded` is set only by an approved refund record.
- Refund: amount ≤ amount_paid − already_refunded; inserts `business_refunds` row + audit log; transaction totals and paid amount are never rewritten. When cumulative refunds equal `amount_paid_minor` and paid > 0 → status `refunded`.
- Report terms (always labelled "simplified / not audited, not tax advice"):
  - Gross sales = Σ `subtotal_minor` of transactions dated in the period.
  - Discounts = Σ `discount_minor`; **Net sales** = Gross sales − Discounts (= Σ `total_minor`).
  - Refunds = Σ `business_refunds.amount_minor` where `refund_date` in period. **Net sales after refunds** = Net sales − Refunds.
  - Other income = Σ `business_income.amount_minor` with `received_date` in period (manual records only; sales are not duplicated in income).
  - Recorded expenses = Σ `business_expenses.amount_minor` with `expense_date` in period and `archived_at IS NULL`.
  - **Net operating result** = Net sales after refunds + Other income − Recorded expenses.
  - Receivables = Σ `balance_minor` of period transactions not refunded.
- Date presets: today, this_week (Mon–Sun), this_month, last_month, this_year, custom (Asia/Manila default, user timezone conversion helpers).

## 5. AI assistant plan

- **Answers:** deterministic engine computes a snapshot for the requested/implied date range (default this month) from the caller's authorized business workspace only: sales, discounts, refunds, other income, expenses by category, top items, top customers, inactive customers (no purchase in 60 days), recent transactions, budget-free comparisons (this month vs last month), suggestions (rule-based, clearly labelled). Live Workers AI (`AI_MODE=live`/`AI_PROVIDER=workers_ai` + `env.AI`) may rewrite the narrative in English/Filipino/Taglish, validated against snapshot figures (same guard approach as Phase 4). Mock mode (`AI_MODE=mock`) returns the deterministic composition and states the mode. Every ask records an `ai_usage` row. Facts vs suggestions are separate fields; date range and calculations are always returned.
- **Actions:** `POST /actions/propose` parses business intents deterministically (EN/FIL/Taglish) into pending proposals for: create transaction draft, add expense, create customer, create product, generate report. Ambiguity → clarification, never invented amounts. Approval executes a whitelisted tool (Zod re-validation, role check, single-use transition, audit log); document-reviewed receipt → expense proposal requires explicit approval too.

## 6. Frontend plan

`src/features/business/`: `context.tsx` (business workspace resolution via `/api/workspaces` + switch selector), `BusinessLayout.tsx` (header, workspace chip, language, 11 tabs), `charts.tsx` (SVG bar/stacked/line charts), `business-actions-panel.tsx`, `business-document-bridge.tsx`. Reuses `src/features/personal/ui.tsx`.
Pages in `src/pages/app/`: `BusinessOverviewPage` (rebuilt), `BusinessSalesPage` (rebuilt, also exports shared transactions view), `BusinessTransactionsPage`, `BusinessIncomePage`, `BusinessExpensesPage` (rebuilt), `BusinessCustomersPage` (rebuilt), `BusinessProductsPage`, `BusinessServicesPage`, `BusinessReportsPage` (rebuilt), `BusinessAiPage`, `BusinessSettingsPage`. Sidebar `BUSINESS_NAV` → 11 required entries; routes added under `/app/business/*`; `/app/business/inventory` kept routable (Phase 6) but removed from the sidebar.
Responsive targets: 360 / 390 / 768 / 1440 / 1920 px; tables collapse to cards on mobile; modals scroll; charts scale with viewBox.

## 7. Stages and exit criteria (in order)

1. Inspect repo, plan (this document). ✅
2. Migration 0006 + schema + route shell + Business Layout/nav + dashboard (real data, empty states) → tsc + screenshot.
3. Customers backend + page.
4. Products & services backend + pages.
5. Sales/transactions backend (items, totals, refs, idempotency, partial payments, refunds, edit) + Sales & Transactions pages.
6. Income backend + page.
7. Expenses backend + page + Phase 3 document bridge.
8. Reports backend (all 7 reports, CSV, filters) + Reports page (charts, print).
9. AI assistant (ask + proposals + approvals) + AI page.
10. Settings page + security/role/isolation integration tests (two workspaces, multiple users, member/admin/owner), docs.
11. Responsive screenshots (360/390/768/1440/1920), regression tests, demo seed, final report and cleanup.
