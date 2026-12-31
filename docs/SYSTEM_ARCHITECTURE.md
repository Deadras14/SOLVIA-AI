# SOLVIA AI — System Architecture (Cloudflare-Only Backend)

## 1. Technology Stack
- **Frontend:** React 19, TypeScript, Vite, React Router, Tailwind CSS v4 (`@tailwindcss/vite`), Lucide Icons, PWA manifest (`public/manifest.json`).
- **Backend:** Cloudflare Workers + Hono API framework (`worker/index.ts`), served alongside static assets via Workers Static Assets (`wrangler.jsonc`).
- **Database:** Cloudflare D1 (SQLite-compatible SQL) + Drizzle ORM (`worker/db/schema.ts`, `migrations/0001_initial_schema.sql`).
- **Authentication:** Better Auth (`worker/auth/better-auth.ts`) backed by Cloudflare D1 with secure HTTP-only cookie sessions.
- **File Storage:** Cloudflare R2 private document bucket (`R2` binding). Buckets are never public; all reads/writes stream through authenticated Worker routes.
- **AI Layer:** Provider-independent adapter in `src/lib/ai/` supporting Cloudflare Workers AI (`workers-ai-provider.ts`) and a clearly labeled Demo AI Provider (`demo-provider.ts`).
- **Background Processing:** Cloudflare Queues (`SOLVIA_DOCUMENT_QUEUE`) producer & Worker `queue()` consumer for asynchronous document processing.
- **Caching & Rate Limiting:** Cloudflare KV (`SOLVIA_CACHE`) for ephemeral rate-limiting counters (never primary storage for private transactions or documents).
- **Security:** Cloudflare Turnstile (`worker/lib/turnstile.ts`), Zod server-side validation, Worker-enforced tenant isolation (`worker/lib/auth-guard.ts`), and Wrangler secrets.
