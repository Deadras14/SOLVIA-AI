import type { AIProvider, AIRequest, AIResponse } from "./ai-types";
import { buildSystemPrompt } from "./ai-prompts";
import { estimateCostUsd, estimateTokens } from "./ai-usage";
import { detectHighStakesDomain, redactPIIForAI } from "@/lib/security/sanitize";

export interface WorkersAIBindingLike {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

/**
 * Cloudflare Workers AI Provider Adapter.
 * Model name is injected via Wrangler configuration (`AI_MODEL`) so models can be
 * benchmarked (English, Filipino, Taglish) and swapped without changing business logic.
 */
export class WorkersAIProvider implements AIProvider {
  readonly id = "workers_ai";
  readonly label: string;
  readonly isDemo = false;
  private readonly ai: WorkersAIBindingLike;
  private readonly model: string;

  constructor(ai: WorkersAIBindingLike, model: string) {
    this.ai = ai;
    this.model = model;
    this.label = `Cloudflare Workers AI (${model})`;
  }

  async generate(request: AIRequest): Promise<AIResponse> {
    const start = Date.now();
    const sanitized = redactPIIForAI(request.message);
    const systemPrompt = buildSystemPrompt(request.workspaceType, request.language);
    const disclaimer = detectHighStakesDomain(request.message) ?? undefined;

    const raw = (await this.ai.run(this.model, {
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: sanitized },
      ],
      max_tokens: 700,
    })) as { response?: string; result?: { response?: string } };

    const reply =
      raw?.response?.trim() ||
      raw?.result?.response?.trim() ||
      "I could not generate a response from Workers AI right now. Please try again.";

    const inputTokens = estimateTokens(systemPrompt + sanitized);
    const outputTokens = estimateTokens(reply);

    return {
      reply,
      language: request.language,
      workspaceType: request.workspaceType,
      disclaimer,
      isDemo: false,
      providerLabel: this.label,
      usage: {
        provider: this.id,
        model: this.model,
        inputTokens,
        outputTokens,
        estimatedCostUsd: estimateCostUsd(inputTokens, outputTokens, false),
        latencyMs: Date.now() - start,
        isDemo: false,
      },
    };
  }
}
