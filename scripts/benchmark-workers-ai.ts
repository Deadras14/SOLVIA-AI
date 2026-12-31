/**
 * Optional Live Cloudflare Workers AI Model Benchmark Script
 * Compares:
 *   1. @cf/zai-org/glm-4.7-flash (Primary Evaluation Model)
 *   2. @cf/aisingapore/gemma-sea-lion-v4-27b-it (Secondary Evaluation Model)
 *
 * Usage (requires CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN env vars):
 *   CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... npx tsx scripts/benchmark-workers-ai.ts
 *
 * Never runs automatically during `npm test` to avoid unintended remote inference costs.
 */

import fs from "fs";
import path from "path";

const MODELS = [
  { id: "@cf/zai-org/glm-4.7-flash", supportsTools: true },
  { id: "@cf/aisingapore/gemma-sea-lion-v4-27b-it", supportsTools: false },
];

const PROMPTS = [
  {
    id: "en_personal_week",
    language: "en",
    prompt: "Help me organize my weekly schedule.",
  },
  {
    id: "fil_personal_week",
    language: "fil",
    prompt: "Paano ko aayusin ang mga gawain ko ngayong linggo?",
  },
  {
    id: "taglish_business_tasks",
    language: "taglish",
    prompt: "Help me organize yung business tasks ko for this week.",
  },
  {
    id: "fil_business_expenses",
    language: "fil",
    prompt: "Paano ko maayos yung mga expenses ng maliit kong business?",
  },
];

async function runBenchmark() {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken = process.env.CLOUDFLARE_API_TOKEN;

  if (!accountId || !apiToken) {
    console.log(
      "Skipping live Cloudflare Workers AI benchmark: set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to execute."
    );
    return;
  }

  const results: Array<Record<string, unknown>> = [];

  for (const model of MODELS) {
    for (const testCase of PROMPTS) {
      const start = Date.now();
      const res = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model.id}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiToken}`,
          },
          body: JSON.stringify({
            messages: [
              {
                role: "system",
                content:
                  "You are SOLVIA AI. Reply naturally in the user's language (English, Filipino, or Taglish) with clear numbered steps.",
              },
              { role: "user", content: testCase.prompt },
            ],
            max_tokens: 400,
          }),
        }
      );

      const latencyMs = Date.now() - start;
      const body = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        result?: { response?: string };
        errors?: unknown[];
      };

      results.push({
        model: model.id,
        supportsTools: model.supportsTools,
        promptId: testCase.id,
        language: testCase.language,
        ok: res.ok && Boolean(body.success),
        latencyMs,
        responsePreview: body.result?.response?.slice(0, 260) || null,
        errors: body.errors || null,
      });
    }
  }

  const outDir = path.resolve(process.cwd(), "docs/benchmarks");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, `workers-ai-benchmark-${Date.now()}.json`);
  fs.writeFileSync(outPath, JSON.stringify({ ranAt: new Date().toISOString(), results }, null, 2));
  console.log(`Saved benchmark report to ${outPath}`);
}

runBenchmark().catch((err) => {
  console.error("Benchmark failed:", err);
  process.exit(1);
});
