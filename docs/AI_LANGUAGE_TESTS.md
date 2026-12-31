# SOLVIA AI — Multilingual Language Tests (English, Filipino & Taglish)

## Automated Language Detection & Response Test Cases
Verified in `tests/integration/phase2-assistant.test.ts`:
1. **English:** `"Help me organize my weekly schedule."` → Detected as `en`, responds in clear numbered English steps.
2. **Filipino:** `"Paano ko aayusin ang mga gawain ko ngayong linggo?"` → Detected as `fil`, responds in natural conversational Filipino.
3. **Taglish:** `"Help me organize yung business tasks ko for this week."` → Detected as `taglish`, responds in natural Taglish.
4. **Explicit Override:** Selecting `Filipino` in the UI overrides auto-detection even for English input.

## Live Model Benchmarking
Run `CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... npx tsx scripts/benchmark-workers-ai.ts` to evaluate live response quality and latency between `@cf/zai-org/glm-4.7-flash` and `@cf/aisingapore/gemma-sea-lion-v4-27b-it` before promoting a model to production.
