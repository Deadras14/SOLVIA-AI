# SOLVIA AI — Phase 4 Implementation Report (Personal Life Management)

**Status:** Complete and verified locally. Phase 5 has **not** been started.
**Date:** 2026-12-31 · **Locale defaults:** Philippines · PHP (₱) · Asia/Manila · English / Filipino / Taglish
**Stack:** React + TypeScript + Vite + Tailwind frontend → Cloudflare Workers (Hono) + D1 + Workers AI + Queues + R2 + existing Better Auth. No Supabase / Firebase / PostgreSQL / Vercel backend.
**Preview (local dev):** `http://localhost:5173/app/personal` (dev server PID in `/tmp/solvia-dev.pid`, log `/tmp/solvia-dev.log`)
**New dependencies:** none (no `package.json` changes were required for Phase 4).

Screenshots of every page with demo data: `docs/screenshots/phase4/01-overview.png` … `07-insights.png`.

---

## 1. What was built — feature by feature

| Area | Delivered (working against D1 through `/api/personal/*`) |
| --- | --- |
| **Personal Overview** (`/app/personal`) | Stat cards (tasks due today, completed this week, upcoming reminders, monthly expenses), today's tasks, budget snapshot with progress, month category breakdown, upcoming reminders & events, recent expenses, delivery ledger snapshot, Ask SOLVIA composer and Personal Documents bridge. |
| **My Tasks** (`/app/personal/tasks`) | Create / edit / delete, complete / reopen, status `pending · in_progress · completed · archived`, priority `low · medium · high · urgent`, category, due date+time, description. Views **All / Today / Upcoming / Completed**, layouts **List / Board / Calendar**, search, status/priority/category filters, sort (due soonest, priority, newest…). |
| **Ask SOLVIA (natural language)** | Free-text draft in English, Filipino or Taglish → structured proposal card → explicit **Approve & save** or **Discard**; edit draft before approving. Ambiguous dates return a clarification question instead of guessing; tasks never get an invented deadline. Nothing is saved until approval. |
| **Calendar** (`/calendar`) | Month grid, Week view, Day **Agenda**; prev/next/Today navigation; shows task deadlines, reminder occurrences and personal activities in the user's timezone. Activity CRUD (title, description, category, location, start/end, all-day). Task/reminder entries are read-only links to their own pages. No Google Calendar integration. |
| **Reminders** (`/reminders`) | CRUD, local date/time + IANA timezone, repeat `none · daily · weekly · monthly · custom`, mark done / reopen, Upcoming vs Completed views, notification preferences (in-app / browser / email), browser notification permission state, delivery ledger, and the Cloudflare delivery pipeline (section 6). |
| **Expenses** (`/expenses`) | CRUD (description, amount, category, transaction date, payment method, notes, optional linked personal document), search, category / payment-method / month / date-range filters, sort, monthly totals and category breakdown with bars. All money stored as integer minor units (`amount_minor`, ₱1 = 100 centavos). The 11 required categories are enforced. |
| **Budget Planner** (`/budget`) | Monthly budgets with period, name, total limit, per-category limits (add/remove rows, live allocation preview), progress vs recorded spending, remaining amounts, over-budget warnings, archive / restore, delete, and 6-month spending trend bars. Budgets are user-defined; no moralising. |
| **AI Insights** (`/insights`) | Daily and weekly (Mon–Sun) summaries with date navigation, explicit **period shown**, "Figures behind this summary" cards, source/mode badges, generate / regenerate button, generation counter. Built only from the signed-in user's own Personal Desk records and never generated in the background. |
| **Document connection** (`/expenses` → Personal documents) | Lists personal documents, opens a reviewed extraction with extracted fields (issuer, amount due, due date, transaction date, demo-extraction tag), lets the user tick expense / reminder / task drafts, creates **pending** proposals only, and requires a separate approval for each one. Never auto-pays and never claims authenticity verification. |
| **Sidebar / navigation** | Global SOLVIA shell kept intact (workspace selector, Personal/Business desks). Personal section: Overview, My Tasks, Calendar, Reminders, Expenses, Budget Planner, AI Insights. Legacy `/app/personal/expenses` and `/app/personal/reminders` redirect to the canonical routes. |
| **UI language** | English / Filipino / Taglish selector on every Personal Desk page, persisted in `localStorage` (`solvia_personal_ui_language_v1`). `en` and `fil` dictionaries both have 484 keys; `taglish` inherits `en` with overrides and falls back to English for any missing string. |

Design language preserved: deep charcoal `#101014`, warm white `#FAFAF7`, lime `#B6F184`, rounded cards, Inter, responsive grids, subtle motion; shared Personal Desk primitives (`SectionCard`, `StatCard`, `Modal`, `EmptyState`, `InlineNotice`, badges, progress bars) rather than a new design system.

---

## 2. Routes

| URL | Page component | Sidebar label |
| --- | --- | --- |
| `/app/personal` | `src/pages/app/PersonalOverviewPage.tsx` | Overview |
| `/app/personal/tasks` | `src/pages/app/PersonalTasksPage.tsx` | My Tasks |
| `/calendar` | `src/pages/app/PersonalCalendarPage.tsx` | Calendar |
| `/reminders` | `src/pages/app/PersonalRemindersPage.tsx` | Reminders |
| `/expenses` | `src/pages/app/PersonalExpensesPage.tsx` | Expenses |
| `/budget` | `src/pages/app/PersonalBudgetPage.tsx` | Budget Planner |
| `/insights` | `src/pages/app/PersonalInsightsPage.tsx` | AI Insights |
| `/app/personal/expenses`, `/app/personal/reminders` | redirect → `/expenses`, `/reminders` | — |

`PersonalI18nProvider` wraps the router in `src/App.tsx`; the canonical personal routes sit inside the existing `AppShell` (borderless pathless route) so the global top bar and workspace selector remain.

---

## 3. Database — forward-only migration `0005`

File: `migrations/0005_phase4_personal_life_management.sql` (applied after 0001–0004; all 5 migrations are applied to the local D1). The legacy `tasks` and `reminders` tables are untouched. The only existing table changed is `personal_expenses`, which is rebuilt (copy → drop → rename) so legacy Phase 0 rows are preserved.

| Table | Columns (beyond `id`, `workspace_id → workspaces`, `owner_user_id → profiles`, timestamps) | Keys / checks / indexes |
| --- | --- | --- |
| `personal_tasks` | `title`, `description`, `category`, `priority`, `status`, `due_at`, `completed_at` | PK `id`; FKs cascade; CHECKs on title length, priority ∈ 4 values, status ∈ 4 values; indexes `(workspace_id, due_at)`, `(workspace_id, status)`, `(owner_user_id, workspace_id)` |
| `personal_reminders` | `title`, `description`, `remind_at`, `timezone`, `repeat_rule`, `status`, `document_id → documents`, `completed_at`, `last_notified_at` | PK, FKs, status/repeat checks; indexes `(workspace_id, remind_at)`, `(status, remind_at)` for the cron claim, `(owner_user_id, workspace_id)` |
| `personal_reminder_preferences` | `in_app_enabled`, `browser_enabled`, `email_enabled` | unique `(workspace_id, owner_user_id)` |
| `personal_reminder_deliveries` | `reminder_id → personal_reminders`, `channel`, `scheduled_for`, `status`, `attempt_count`, `last_error`, `sent_at` | PK, FKs, unique `(reminder_id, channel, scheduled_for)` for idempotent enqueue; index `(owner_user_id, status)` |
| `personal_expenses` (rebuilt) | `description`, `amount_minor` (INTEGER > 0), `currency` (default `PHP`), `category`, `payment_method`, `transaction_date`, `document_id → documents ON DELETE SET NULL`, `notes`, `deleted_at` | Legacy rows copied as `ROUND(amount * 100)`; legacy `created_by → owner_user_id`; legacy category map (`Transport→Transportation`, `Dining→Food`, `Health→Healthcare`, `Everyday Living→Other`); indexes on `(workspace_id, transaction_date DESC)`, `(workspace_id, category)`, `(owner_user_id, workspace_id, transaction_date DESC)`, `(document_id)` |
| `personal_budgets` | `name`, `period_start`, `period_end`, `total_limit_minor`, `currency`, `status` (`active` / `archived`) | PK, FKs; index `(workspace_id, period_start)` and owner index |
| `personal_budget_categories` | `budget_id → personal_budgets ON DELETE CASCADE`, `category`, `limit_minor` | PK, FKs, unique `(budget_id, category)`; indexes on `budget_id`, `workspace_id` |
| `personal_activities` | `title`, `description`, `category`, `location`, `starts_at`, `ends_at`, `all_day` | PK, FKs; indexes `(workspace_id, starts_at)` and owner |
| `assistant_action_proposals` | `tool_name`, `payload_json`, `summary`, `language`, `source`, `source_document_id`, `status`, `result_resource_id`, `error_message`, `resolved_at` | CHECK `tool_name IN ('create_personal_task','create_personal_reminder','create_personal_expense')`; CHECKs on `status` (`pending/approved/cancelled/failed`) and `source`; indexes `(workspace_id, status)`, `(source_document_id)` |
| `personal_insights` | `kind`, `period_start`, `period_end`, `language`, `snapshot_json`, `summary_text`, `provider`, `model`, `is_demo`, `generation_count`, `generated_at` | unique `(workspace_id, owner_user_id, kind, period_start, period_end, language)`; index `(workspace_id, kind)` |

Every table is workspace-scoped **and** owner-scoped; every query filters on both the authorised personal workspace and the authenticated owner.

---

## 4. API routes (mounted at `/api/personal` in `worker/index.ts`)

All handlers live in `src/server/personal/personal-routes.ts`. Responses are JSON; errors are `{ "error": string, "code"?: string, "details"?: ZodFlattened }` with 400 / 401 / 403 / 404 / 409 / 422 status codes. Create returns `201`, delete returns `{ deleted: true, id }`.

| Method + path | Purpose |
| --- | --- |
| `GET /overview` | Personal Desk dashboard aggregate (cards, today's tasks, upcoming reminders/events, budgets, breakdown, recent expenses, recent deliveries) |
| `GET /tasks` · `POST /tasks` · `GET /tasks/:id` · `PATCH /tasks/:id` · `DELETE /tasks/:id` | Task CRUD, complete/reopen, `q`, `view`, `status`, `priority`, `category`, `sort` |
| `GET /reminders` · `POST /reminders` · `GET /reminders/:id` · `PATCH /reminders/:id` · `DELETE /reminders/:id` · `POST /reminders/:id/complete` | Reminder CRUD, complete/reopen, upcoming/completed views |
| `GET /reminders/preferences` · `PATCH /reminders/preferences` | Channel preferences + honest delivery capabilities |
| `GET /reminders/deliveries` | Delivery ledger for the owner |
| `GET /expenses` · `POST /expenses` · `GET /expenses/:id` · `PATCH /expenses/:id` · `DELETE /expenses/:id` | Expense CRUD (integer minor units), search/filter/sort, includes `summary { totalMinor, count, currency, byCategory }` |
| `GET /expenses/summary` | Totals + category breakdown for filters/month |
| `GET /budgets` · `POST /budgets` · `GET /budgets/:id` · `PATCH /budgets/:id` · `DELETE /budgets/:id` | Budget CRUD with category limits; `includeTrends=true` adds 6-month trends; each budget carries live `progress` (spent, remaining, over-budget, per-category) |
| `GET /calendar?from&to` | Combined timezone-aware feed of task deadlines, reminder occurrences and activities |
| `GET /activities` · `POST /activities` · `GET /activities/:id` · `PATCH /activities/:id` · `DELETE /activities/:id` | Personal calendar activity CRUD |
| `POST /actions/propose` | Natural-language draft → `201 { type: "proposal", mode: "deterministic_parser", reply, assumptions, proposal }`, or `200 clarification` / `no_action` |
| `GET /actions` · `GET /actions/:id` | List / read the owner's proposals (`status` filter) |
| `POST /actions/:id/approve` | Validate payload, execute the tool once, `200 { proposal, resource }`; `409` if already resolved |
| `POST /actions/:id/cancel` | Cancel a pending proposal (idempotent on cancelled; `409` if already approved/failed) |
| `GET /documents` · `GET /documents/:id/suggestion` | Owned personal documents + reviewed extraction suggestion |
| `POST /documents/:id/proposals` | `201 { proposals, skipped, reviewNotice }` — creates pending proposals per requested type; never creates records |
| `GET /insights/daily` · `GET /insights/weekly` · `POST /insights/generate` | Stored insight or deterministic records-only view; generation persists + records usage and returns `201 { insight, generation }` |

**Legacy compatibility:** `GET/POST /api/workspaces/:workspaceId/personal-expenses` in `worker/index.ts` now reads/writes the rebuilt table, still returns `amount` (pesos = `minor / 100`) alongside `amountMinor`, and rejects invalid POST amounts with `400`. Covered by an integration test. All new endpoints live under `/api/personal/*`.

---

## 5. AI results

### 5.1 Natural-language drafting (`src/server/personal/nl-actions.ts`)
- **Mode:** deterministic rule-based parser (`mode: "deterministic_parser"`), no live model call, so no fabricated data and no paid usage for drafting. Covers English, Filipino and Taglish (e.g. *"Remind me to pay the Meralco bill bukas ng 9 AM"* → reminder proposal; *"Nagastos ako ng 320 sa groceries kahapon"* → expense proposal in minor units; *"Add task bukas: magbayad ng tubig, high priority"* → task proposal with `high` priority and due tomorrow).
- **Clarification instead of guessing:** reminder with a date but no time defaults to **9:00 AM local** with an explicit assumption shown; reminder with no date → clarification; ambiguous slash dates (`next week`, `next Friday`, bare times without a date) → clarification; expense with no amount → asks how much.
- **Never invents deadlines:** a task with no date is proposed with no due date and an assumption that says so; dates are resolved in the user's timezone.
- **Proposals only:** `POST /actions/propose` stores a `pending` row in `assistant_action_proposals` and returns it; no task / reminder / expense exists until `POST /actions/:id/approve`. Approval runs `executePersonalTool` with `approved: true`, guards `status = 'pending'` in the update (race → rollback + `409`), validates the payload with Zod, and writes an audit log. A DB CHECK constraint limits `tool_name` to the three personal tools; unknown tools and AI-invented invalid payloads are rejected (tested).

### 5.2 Insights (`src/server/personal/insights.ts`)
- **Scope:** daily snapshot = tasks scheduled that day, tasks completed, upcoming reminders for the day, recorded expenses that day, budgets active that day; weekly = Monday–Sunday anchored period with tasks completed, tasks remaining, upcoming deadlines, spending and budget progress. Only the authenticated user's own personal-workspace rows contribute.
- **No background generation:** insights are only composed when generated; `GET /insights/daily|weekly` returns the stored version for the period/language or a deterministic records-only view (`generated: false`, `provider: "records_only"`). Regenerating is allowed and increments `generationCount`.
- **Demo mode result (measured locally, `AI_MODE=demo`):**
  `{"usedLiveModel":false,"provider":"demo","model":"solvia-deterministic-v1","isDemo":true,"fallbackReason":"AI_MODE is demo — the summary was composed deterministically from your records without calling a live model.","usageRecorded":true}`
  Each generate call still writes an `ai_usage` row, and the stored daily + weekly insights are what the UI shows (badge "Demo summary (deterministic)").
- **Live Workers AI path (not exercised locally, covered by tests with a mocked binding):** enabled only when `AI_PROVIDER=workers_ai` or `AI_MODE=live` **and** the `AI` binding exists; default model `@cf/zai-org/glm-4.7-flash`, override with `AI_MODEL`. The model's narrative is validated against the snapshot: every peso amount it mentions must exist in the snapshot (no invented or miscalculated figures, bounded length), otherwise SOLVIA falls back to the verified deterministic summary and explains why. The UI labels source, model, language, period, generation time and count.
- **Honesty in UI:** generated-at timestamp, "figures behind this summary" cards, and the note that nothing runs in the background.

### 5.3 Document → expense / reminder / task (`src/server/personal/proposals.ts`)
- `GET /documents` lists only documents owned by the caller in the personal workspace (verified by `isPersonalDocumentOwned`), with the latest extraction's review status and a suggestion (`issuer`, `amountDueMinor`, `dueDate`, `transactionDate`, `isDemoExtraction`, `summary`).
- `POST /documents/:id/proposals` creates one **pending** proposal per requested type: expense (with `documentId`, category inferred from issuer/file), reminder (due date, 9:00 AM local, `documentId`), task (no deadline, `sourceDocumentId` only). Missing amount/due date or a past due date is skipped with a reason in `skipped[]`; nothing is auto-created, auto-paid, or declared authentic — the demo note "verify figures" travels with the card.
- **Verified locally:** with the demo Meralco bill fixture, drafting produced 3 pending cards and **no** new expense; approving only the expense created `Meralco bill · ₱1,875.40 · Utilities · 2026-12-22` with `documentId = demo-doc-meralco-dec`; the reminder and task proposals stayed pending.

---

## 6. Reminder delivery configuration

**Cloudflare resources (`wrangler.jsonc`)** — added for all three environments:

| Environment | Queue (binding `SOLVIA_REMINDER_QUEUE`) | Consumer (dev/staging) | DLQ | Cron |
| --- | --- | --- | --- | --- |
| dev | `solvia-reminder-delivery-dev` | `max_batch_size 10`, `max_batch_timeout 5`, `max_retries 3` | `solvia-reminder-delivery-dlq-dev` | `* * * * *` |
| staging | `solvia-reminder-delivery-staging` | `max_batch_size 10`, `max_batch_timeout 10` | (Cloudflare default) | `* * * * *` |
| production | `solvia-reminder-delivery-production` | `max_batch_size 10`, `max_batch_timeout 10` | (Cloudflare default) | `* * * * *` |

**Code path:** `worker/index.ts` `scheduled()` → `enqueueDueReminders(env, now)` every minute. The queue consumer checks `body.type === "personal_reminder.deliver"` → `processReminderDelivery(...)`, otherwise it runs the existing Phase 3 document-processing job. `Env.SOLVIA_REMINDER_QUEUE` is optional so environments without the binding still boot (the enqueuer then records `reminder_queue_binding_missing` honestly).

**Enqueue (producer) — `src/server/personal/reminder-service.ts`:**
1. Claims reminders with `status = 'scheduled'`, `remind_at <= now`, and no notification for the current occurrence (`last_notified_at IS NULL OR last_notified_at < remind_at`).
2. For each enabled channel inserts a delivery row (`queued`) with a unique `(reminder_id, channel, scheduled_for)`; conflicts are ignored so the same occurrence is never queued twice. If no channel is enabled, one `in_app` row is recorded `skipped` / `no_channels_enabled`.
3. Sends one queue message per reminder (`{ type: "personal_reminder.deliver", reminderId, workspaceId, ownerUserId, occurrenceIso, deliveryIds }`) and marks rows as queued. If the queue send fails, rows become `failed` (`queue_send_failed` or `reminder_queue_binding_missing`), the reminder is **not** advanced, and the next tick retries (up to 3 attempts) or repairs a previously failed enqueue. A reminder with only failed rows and a logged error is never reported as delivered.

**Consume (consumer) — honest per-channel outcomes:**

| Channel | Outcome recorded | Notes |
| --- | --- | --- |
| `in_app` | `sent` | Ledger row shown in the Reminders page and Overview. This is the only channel that is fully delivered by Cloudflare alone today. |
| `browser` | `skipped` / `browser_notifications_require_client_permission` | Browser notifications require the user's permission; there is no Web Push subscription / VAPID delivery worker, so the pipeline never claims a browser push was delivered. The Reminders page shows the browser permission state (`Notification.permission`) and only requests permission on an explicit click. |
| `email` | `skipped` / `email_provider_not_configured` (or `no_account_email`) when `EMAIL_PROVIDER_API_KEY` + `EMAIL_FROM` are absent; otherwise sent via Resend (`https://api.resend.com/emails`) | HTTP/network failure → `failed`, reminder not advanced, retried up to 3 attempts (then DLQ). |

**Completing an occurrence:** once every channel is terminal (`sent` or `skipped`), repeating reminders advance to the next occurrence computed in the reminder's own IANA timezone (`nextOccurrenceIso`, preserving local wall-clock time across DST — unit-tested with America/New_York, and missed occurrences in the past are skipped); one-off reminders stay `scheduled` with `last_notified_at` set so they are not notified again. Stale or already-processed occurrences are no-ops (idempotent).

**Timezones/DST:** reminders and activities store UTC instants plus the originating IANA timezone; local input → UTC conversion and recurrence use `Intl`-based helpers (`src/lib/personal/timezone.ts`, `recurrence.ts`), never fixed offsets. Default timezone is `Asia/Manila`.

**Tests covering this:** "enqueues due reminders once and records honest per-channel delivery outcomes", "handles recurring reminders by advancing in local time and skipping past missed occurrences", "records failure honestly when enqueueing fails, does not advance the reminder, and retries later", "records a skipped delivery when no notification channels are enabled and advances the reminder", and the scheduled-handler/queue-routing test.

---

## 7. Security results

**Enforcement points**
- **Authentication:** the existing `auth-guard` middleware runs on `/api/personal/*`. A request without a valid Better Auth session gets `401` — except in local development where `DEMO_MODE=true` and `APP_ENV=development`, in which case only a request explicitly sending `X-Solvia-Demo: true` falls back to the seeded demo user. `worker/lib/auth-guard.ts` was **not** modified in Phase 4 (the guarded fallback already existed).
- **Workspace authorisation:** `resolvePersonalContext` in `personal-routes.ts` resolves the authenticated user's personal workspace from `workspace_members` joined to `workspaces` with `type = 'personal'`, then calls `authorizeWorkspaceAccess(..., { requiredType: "personal" })`. It never reads `user_id` or `workspace_id` from a request body; a client-supplied workspace header/query is only accepted if the same membership + personal-type check passes. Business workspaces are rejected with `403` even for their own members. The frontend API client accordingly sends only `X-Solvia-Demo`, `X-Timezone` and cookies, never ids.
- **Record ownership:** every select/update/delete in `src/server/personal/queries.ts` and the handlers filters by both `workspaceId` (authorised personal workspace) and `ownerUserId` (authenticated user). Cross-user ids return `404`/`403` without revealing existence. Soft-deleted rows are excluded.
- **Document access:** expenses, reminders and document proposals accept a `documentId` only after `isPersonalDocumentOwned` confirms the document is in the caller's personal workspace and uploaded by the caller.
- **AI data boundary:** proposals and insight snapshots are built from queries scoped to the caller's personal workspace/owner; tools executed on approval re-use the authenticated context, not payload ids. Insight narratives are checked against the snapshot to prevent invented peso figures.
- **Approval integrity:** proposals are owned and scoped; approval is a single-use transition guarded by `status = 'pending'` (double approval → `409`, concurrent approval rolls back), `tool_name` is limited by a DB CHECK constraint, payloads are re-validated with Zod before execution, and audit entries are written on create/approve/cancel.

**Evidence**
- Integration test *"requires authentication for every Personal Desk endpoint"* iterates the whole `/api/personal` route list unauthenticated and asserts `401`.
- Integration test *"blocks Business Desk access and never crosses workspace type boundaries"*: personal endpoints reject a business workspace, business endpoints never expose personal records.
- Integration test *"enforces strict cross-user isolation across resources, documents, proposals, insights and overview"*: user B cannot read/update/delete user A's tasks, reminders, expenses, budgets, activities, proposals, insights, deliveries, or link user A's document.
- Unit tests cover money parsing without float drift, timezone/DST conversion, recurrence, NL parsing and the insight figure guard.
- API smoke run: unauthenticated `GET` on tasks, reminders, expenses, budgets, insights/daily, overview → `401` (6/6).

---

## 8. Test and verification results

| Check | Command | Result |
| --- | --- | --- |
| TypeScript | `npm run typecheck` | Clean (0 errors) |
| Automated tests | `npm test` | **9 files, 80/80 tests passed** — includes 21 new Phase 4 integration tests and 27 new Phase 4 unit tests (32 existing tests from earlier phases still pass) |
| Production build | `npm run build` | Success — client + worker bundles built; only the pre-existing Rollup chunk-size warning (main client bundle 827.89 kB, pdf worker 1.27 MB) |
| API smoke test | `scripts/smoke-phase4-api.mjs` (run from `/tmp` copy against the dev server, empty Personal Desk) | 48/49 checks on first run; the single failure was a wrong path in the test script itself (`/api/personal/actions/proposals` instead of `/api/personal/actions`), verified manually and corrected in the repo copy. Covered 401s, tasks/reminders/expenses/budgets/activities CRUD and validation, reminder prefs/deliveries, proposal approve → 409 on re-approve, ambiguous → clarification, Taglish task approval, expense proposal cancel, documents list, insights GET daily/weekly + generate + regenerate (generation count increments), overview reflection, cleanup deletes |
| Browser E2E (headless Chrome via DevTools Protocol, ad-hoc script) | 1440×1200, against `/app/personal`, `/app/personal/tasks`, `/calendar`, `/reminders`, `/expenses`, `/budget`, `/insights` | **15/15 steps passed, no console/page errors**: tasks empty state → create via modal → Board → Calendar layout → List → start → complete → reopen → complete → Completed view → search/no-match/Clear filters → AI draft → review card → approve creates task → delete; calendar activity create → Agenda → edit → delete; reminder create (monthly) → complete → Completed view → reopen → Upcoming → delete; expense create (₱125.50) → total shown → edit to ₱150 → delete; budget create with 2 category limits → live allocation preview → progress → archive → show archived → restore → delete (this run exposed a missing `budget.archivedMsg`/`budget.restoredMsg` i18n key pair, which was added in `en` and `fil`); insights daily ↔ weekly → generate → demo-mode notice → generation count; overview sections; legacy URL redirects |
| Document bridge E2E (headless Chrome, ad-hoc script) | against seeded demo state with the Meralco bill fixture | 4/5 assertions passed; the one failure was the test's own query (`q=Meralco`) matching both the seeded "Meralco electricity" expense and the new one. Verified directly via API: the approved expense is `Meralco bill`, `amountMinor 187540`, `documentId demo-doc-meralco-dec`; 2 proposals remain `pending`; no reminder/task was auto-created; no expense existed before approval |
| i18n parity | key check script | `en` 484 keys, `fil` 484 keys, 0 missing on either side; `taglish` inherits `en` |
| Screenshots | headless Chrome `--screenshot` on all 7 pages with demo data | `docs/screenshots/phase4/01-overview.png` … `07-insights.png` (136–242 KB each), visually reviewed for Overview, My Tasks, Calendar, Expenses, Budget and Insights |

**Local demo state used for the preview/screenshots** (seeded with `scripts/seed-phase4-demo.mjs` + `scripts/seed-phase4-demo-document.sql`, dev-only): 5 tasks (1 completed), 3 reminders, 15 expenses including the document-approved Meralco bill, 2 budgets (December 2026 + January 2027), 3 activities, 1 reviewed demo-extracted Meralco bill, stored daily + weekly insights for 2026-12-31, and 2 pending document proposals (reminder + task) awaiting approval. The earlier empty-state screenshots were taken before seeding and are not kept.

---

## 9. Files created / modified

**Created — backend**
- `migrations/0005_phase4_personal_life_management.sql`
- `src/server/personal/personal-routes.ts` (all `/api/personal/*` handlers)
- `src/server/personal/queries.ts` (scoped data access, budget progress, trends, calendar, overview)
- `src/server/personal/validation.ts`, `serialize.ts`
- `src/server/personal/nl-actions.ts` (EN/FIL/Taglish deterministic parser)
- `src/server/personal/tools.ts` (`create_personal_task` / `_reminder` / `_expense` with approval gate)
- `src/server/personal/proposals.ts` (proposal lifecycle, audit, document suggestions/proposals)
- `src/server/personal/insights.ts` (snapshots, deterministic summaries, Workers AI path, figure guard)
- `src/server/personal/reminder-service.ts` (preferences, enqueue, queue consumer processing, ledger)
- `src/server/personal/document-access.ts` (personal document ownership check)

**Created — shared libs**
- `src/lib/personal/api.ts` (typed client for `/api/personal/*`), `constants.ts`, `format.ts`, `i18n.ts` (en / fil / taglish), `money.ts` (integer minor units), `recurrence.ts`, `timezone.ts`

**Created — frontend**
- `src/features/personal/PersonalLayout.tsx`, `actions-panel.tsx`, `context.tsx`, `document-bridge.tsx`, `ui.tsx`, `use-async.ts`
- `src/pages/app/PersonalOverviewPage.tsx`, `PersonalTasksPage.tsx`, `PersonalCalendarPage.tsx`, `PersonalRemindersPage.tsx`, `PersonalExpensesPage.tsx`, `PersonalBudgetPage.tsx`, `PersonalInsightsPage.tsx`

**Created — tests, scripts, docs**
- `tests/unit/personal-core.test.ts` (27 tests), `tests/integration/phase4-personal-life.test.ts` (21 tests)
- `scripts/smoke-phase4-api.mjs` (API smoke, dev only, empty Personal Desk), `scripts/seed-phase4-demo.mjs` (demo seeder, dev only), `scripts/seed-phase4-demo-document.sql` (demo bill fixture for local D1)
- `docs/PHASE_4_IMPLEMENTATION_REPORT.md`, `docs/screenshots/phase4/*.png`

**Modified**
- `worker/index.ts` — mounts `app.route("/api/personal", personalRoutes)`, updates legacy `/api/workspaces/:workspaceId/personal-expenses` to minor units, adds `scheduled()` reminder tick and queue-consumer routing for `personal_reminder.deliver`, seeds demo state for demo-auth requests
- `worker/db/schema.ts` — Drizzle definitions for the Phase 4 tables and the rebuilt `personal_expenses`
- `wrangler.jsonc` — `crons: ["* * * * *"]`, `SOLVIA_REMINDER_QUEUE` producer + consumers, dev DLQ (dev, staging, production)
- `worker-configuration.d.ts` — regenerated worker env types
- `src/App.tsx` — `PersonalI18nProvider`, personal routes, legacy redirects, pathless `AppShell` route for `/calendar`, `/reminders`, `/expenses`, `/budget`, `/insights`
- `src/components/layout/app-shell.tsx` — `PERSONAL_NAV` (7 items) and exact-match active state

**Not modified / reused:** `worker/lib/auth-guard.ts`, `worker/db/seed-demo.ts`, legacy `tasks` and `reminders` tables, all other Phase 0–3 tables and routes; no npm packages added.

---

## 10. Completed vs. demo vs. external dependencies

**Completed and working end-to-end locally (real code, real D1 persistence, verified in browser and API)**
- All seven Personal Desk pages, CRUD, filters, views, layouts, calendar feeds, budget progress and trends, notification preferences and delivery ledger, approval cards, document bridge, i18n, navigation and route redirects.
- Backend: migration 0005, all `/api/personal/*` endpoints, ownership/workspace security, legacy expense compatibility, reminder enqueue/consumer logic, insight snapshot + deterministic summaries + figure guard, audit logging.
- Automated tests (80/80), typecheck, build, API smoke, browser E2E.

**Demo mode (clearly labelled, deterministic, no paid calls)**
- Natural-language drafting: rule-based parser, `mode: "deterministic_parser"` — this is the production design for drafting (no live model call), not a placeholder.
- Insight generation locally: `provider: "demo"`, `model: "solvia-deterministic-v1"`, `isDemo: true`, `fallbackReason: "AI_MODE is demo — the summary was composed deterministically from your records without calling a live model."` The UI shows the "Demo summary (deterministic)" badge. Every generation still records an `ai_usage` row.
- Local authentication in the preview: the app runs with `DEMO_MODE=true` + `APP_ENV=development` and the API client sends `X-Solvia-Demo: true` so pages can be used without signing in; this fallback is inactive outside development.
- Demo document fixture: `scripts/seed-phase4-demo-document.sql` inserts a reviewed, demo-extracted Meralco bill (`is_demo_extraction = 1`) so the document bridge can be previewed. It is labelled "Demo extraction — verify figures" in the UI.

**External dependencies / not active in this local environment**
- **Workers AI live insights:** requires the `AI` binding (present in `wrangler.jsonc`) plus `AI_PROVIDER=workers_ai` or `AI_MODE=live` (and Cloudflare account auth for remote). Default model `@cf/zai-org/glm-4.7-flash`, overridable with `AI_MODEL`. Covered by integration tests with a mocked binding, not exercised against live Workers AI locally.
- **Email delivery:** requires `EMAIL_PROVIDER_API_KEY` and `EMAIL_FROM` (Resend). Without them, email-channel deliveries are recorded `skipped` / `email_provider_not_configured` — never reported as sent.
- **Browser notifications:** the pipeline records browser pushes as `skipped` (`browser_notifications_require_client_permission`) because there is no Web Push subscription / VAPID delivery worker; the UI exposes permission state and asks for permission only on user action.
- **Real user sign-in:** the preview uses the dev demo fallback; production uses the existing Better Auth session. Cross-account isolation is proven by integration tests, not by a browser sign-in test.

---

## 11. Outstanding issues and notes

No blocking defects are known; everything in the Phase 4 scope is implemented and passing.

1. **No git repository** in the workspace — nothing is committed; all Phase 4 changes exist as working-tree files.
2. **Browser push and email transports** are intentionally not faked: browser channel is recorded as skipped until a Web Push provider/subscription exists; email sends only when Resend credentials are configured (the DLQ protects failed deliveries).
3. **Preview auth** is the dev-only demo fallback; a browser test against a real signed-in session was not performed (API integration tests cover cross-user/cross-workspace/business-desk isolation).
4. **Bundle size:** Rollup reports chunks > 500 kB (827.89 kB main client bundle, 1.27 MB pdf worker) — pre-existing pdf.js weight, build succeeds; code-splitting is a future optimisation, not a Phase 4 regression.
5. **Ad-hoc browser E2E scripts** (CDP over headless Chrome) and the original API smoke run lived in `/tmp`; the repo keeps reproducible `scripts/smoke-phase4-api.mjs` (expects an empty Personal Desk), `scripts/seed-phase4-demo.mjs`, and `scripts/seed-phase4-demo-document.sql` (dev only).
6. **Demo seeder scope:** `scripts/seed-phase4-demo.mjs` replaces the demo Personal Desk records through the API; the document fixture is a separate SQL file applied to the local D1 because real upload/extraction belongs to the Phase 2–3 Document Intelligence pipeline.
7. **Phase 5** has not been started, per the instruction to finish and verify Phase 4 first.
