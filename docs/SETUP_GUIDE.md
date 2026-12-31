# SOLVIA AI — Cloudflare Setup & Deployment Guide

## 1. Local Development (Zero Paid Credentials Required)
```bash
npm install
cp .env.example .env.local
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run dev
```
Open `http://localhost:5173`. Vite + `@cloudflare/vite-plugin` runs the React frontend and the Hono Worker with local Miniflare D1, R2, KV, and Queues bindings.

## 2. Provisioning Cloudflare Account Resources
Authenticate Wrangler once (`npx wrangler login`), then create resources per environment (`dev`, `staging`, `production`):

### A. Create D1 Databases
```bash
npx wrangler d1 create solvia-ai-staging
npx wrangler d1 create solvia-ai-production
```
Copy the returned `database_id` values into `wrangler.jsonc`, then apply migrations:
```bash
npx wrangler d1 migrations apply DB --env staging --remote
npx wrangler d1 migrations apply DB --env production --remote
```

### B. Create Private R2 Buckets
```bash
npx wrangler r2 bucket create solvia-documents-staging
npx wrangler r2 bucket create solvia-documents-production
```
Keep public access **disabled** on all document buckets.

### C. Create KV Namespaces (`SOLVIA_CACHE`)
```bash
npx wrangler kv namespace create SOLVIA_CACHE --env staging
npx wrangler kv namespace create SOLVIA_CACHE --env production
```
Copy the returned namespace IDs into `wrangler.jsonc`.

### D. Create Cloudflare Queues (`SOLVIA_DOCUMENT_QUEUE`)
```bash
npx wrangler queues create solvia-document-queue-staging
npx wrangler queues create solvia-document-queue-production
```

### E. Configure Workers AI & Benchmark Models
The `AI` binding is already declared in `wrangler.jsonc`. Before enabling a model in production, benchmark candidate models (`AI_MODEL`) with English, Filipino, and Taglish prompts and update `AI_MODEL` in `wrangler.jsonc` without rewriting business logic.

### F. Add Worker Secrets (Never Commit to Git)
```bash
npx wrangler secret put BETTER_AUTH_SECRET --env production
npx wrangler secret put TURNSTILE_SECRET_KEY --env production
```

## 3. Deploy to `workers.dev` & Connect a Custom Domain
*(Do not deploy without explicit authorization.)*
```bash
npm run deploy
# Or target staging/production:
npx vite build && npx wrangler deploy --env staging
npx vite build && npx wrangler deploy --env production
```
To connect a custom domain (e.g., `app.solvia.ai`):
1. Open the Cloudflare Dashboard → **Workers & Pages** → select `solvia-ai-production`.
2. Go to **Settings → Domains & Routes → Add Custom Domain**.
3. Enter `app.solvia.ai` (on a Cloudflare-managed DNS zone) and update `APP_URL` in `wrangler.jsonc`.

## 4. Verification Commands
```bash
npm run typecheck
npm run lint
npm test
npm run build
```
