# SOLVIA AI — Phase Roadmap (Cloudflare-Native)

## Phase 0 — Cloudflare Foundation & Initialization (Current)
- React + TypeScript + Vite + Tailwind CSS frontend.
- Cloudflare Workers + Hono API + Workers Static Assets.
- Cloudflare D1 SQLite migrations + Drizzle ORM + Better Auth.
- Worker-enforced tenant & workspace isolation + automated cross-workspace security tests.
- Private Cloudflare R2 uploads/downloads + Cloudflare Queues consumer.
- Cloudflare Workers AI provider adapter + Demo Mode fallback.
- Cloudflare KV rate limiting + Turnstile Siteverify validation.

## Phase 1 — Live Workers AI Benchmarking & Real Document Extraction
- Benchmark Workers AI models on English, Filipino, and Taglish prompts.
- Enable live Workers AI vision/OCR pipeline in the `SOLVIA_DOCUMENT_QUEUE` consumer.
- Connect transactional email for Better Auth password recovery.

## Phase 2 — Automation, Reminders & Analytics
- Cloudflare Cron Triggers for `Asia/Manila` reminder notifications.
- Exportable internal CSV/PDF business summaries (non-BIR).

## Phase 3 — Billing & International Expansion
- Philippine merchant onboarding (GCash, Maya, cards) via Worker webhooks.
- International currency & localization expansion.
