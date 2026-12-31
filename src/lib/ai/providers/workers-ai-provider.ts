import { AIError } from "../ai-errors";
import { resolveModelSpec } from "../ai-model-config";
import { extractTokenFromWorkersAILine } from "../ai-stream";
import { estimateTokens } from "../ai-usage";
import {
  validateStructuredAIOutput,
  type StructuredAIOutput,
} from "../ai-validation";
import { detectHighStakesDomain } from "@/lib/security/sanitize";
import type {
  Phase2AIProvider,
  ProviderGenerateInput,
  ProviderGenerateOutput,
  ProviderUsageMetadata,
} from "./mock-ai-provider";

export interface CloudflareAiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

/**
 * Live Cloudflare Workers AI Provider.
 * - Uses `env.AI.run(modelId, ...)` with configurable model IDs.
 * - Supports real SSE streaming (`stream: true`) and JSON Mode structured output.
 * - NEVER silently falls back to mock responses when live inference fails.
 */
export class CloudflareWorkersAIProvider implements Phase2AIProvider {
  readonly id = "workers_ai" as const;
  readonly label = "LIVE AI (Cloudflare Workers AI)";
  readonly isDemo = false;
  private readonly ai: CloudflareAiBinding | undefined;

  constructor(ai: CloudflareAiBinding | undefined) {
    this.ai = ai;
  }

  private ensureBinding(): CloudflareAiBinding {
    if (!this.ai || typeof this.ai.run !== "function") {
      throw new AIError(
        "LIVE_NOT_CONFIGURED",
        503,
        "Live Cloudflare Workers AI binding is not available in this environment. Switch to Mock Mode for local offline testing or authenticate Wrangler for live inference."
      );
    }
    return this.ai;
  }

  getUsageMetadata(
    modelId: string,
    inputTokens: number | null,
    outputTokens: number | null,
    latencyMs: number
  ): ProviderUsageMetadata {
    const spec = resolveModelSpec(modelId);
    const estimatedCostUsd =
      inputTokens !== null && outputTokens !== null
        ? Number(
            (
              (inputTokens * spec.estimatedInputUsdPerMillion +
                outputTokens * spec.estimatedOutputUsdPerMillion) /
              1_000_000
            ).toFixed(6)
          )
        : null;

    return {
      provider: "workers_ai",
      modelId,
      inputTokens,
      outputTokens,
      neuronUsage: null,
      estimatedCostUsd,
      latencyMs,
      isDemo: false,
    };
  }

  async validateProviderConnection() {
    if (!this.ai || typeof this.ai.run !== "function") {
      return {
        ok: false,
        details: "Cloudflare env.AI binding is not configured in this environment.",
      };
    }
    return {
      ok: true,
      details: "Cloudflare Workers AI binding (env.AI) is attached.",
    };
  }

  async generateResponse(input: ProviderGenerateInput): Promise<ProviderGenerateOutput> {
    const ai = this.ensureBinding();
    const spec = resolveModelSpec(input.modelId);
    const start = Date.now();
    const lastUser =
      [...input.messages].reverse().find((m) => m.role === "user")?.content || "";
    const disclaimer = detectHighStakesDomain(lastUser) ?? undefined;

    try {
      const raw = (await ai.run(spec.id, {
        messages: input.messages,
        max_tokens: Math.min(input.maxOutputTokens, spec.maxOutputTokens),
      })) as {
        response?: string;
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };

      const content =
        raw?.response?.trim() ||
        raw?.choices?.[0]?.message?.content?.trim() ||
        "";

      if (!content) {
        throw new AIError(
          "INVALID_RESPONSE",
          502,
          "Cloudflare Workers AI returned an empty response. Please try again."
        );
      }

      const inputTokens =
        raw?.usage?.prompt_tokens ??
        estimateTokens(input.messages.map((m) => m.content).join(" "));
      const outputTokens = raw?.usage?.completion_tokens ?? estimateTokens(content);

      return {
        content,
        language: input.language,
        disclaimer,
        usage: this.getUsageMetadata(
          spec.id,
          inputTokens,
          outputTokens,
          Date.now() - start
        ),
      };
    } catch (err) {
      if (err instanceof AIError) throw err;
      throw new AIError(
        "PROVIDER_UNAVAILABLE",
        502,
        "Cloudflare Workers AI could not complete your request right now. Please try again shortly.",
        err instanceof Error ? err.message : "Workers AI error"
      );
    }
  }

  async streamResponse(
    input: ProviderGenerateInput,
    onToken: (token: string) => void
  ): Promise<ProviderGenerateOutput> {
    const ai = this.ensureBinding();
    const spec = resolveModelSpec(input.modelId);
    const start = Date.now();
    const lastUser =
      [...input.messages].reverse().find((m) => m.role === "user")?.content || "";
    const disclaimer = detectHighStakesDomain(lastUser) ?? undefined;

    if (!spec.supportsStreaming) {
      const nonStreamed = await this.generateResponse(input);
      onToken(nonStreamed.content);
      return nonStreamed;
    }

    try {
      const raw = await ai.run(spec.id, {
        messages: input.messages,
        max_tokens: Math.min(input.maxOutputTokens, spec.maxOutputTokens),
        stream: true,
      });

      let fullContent = "";

      if (raw instanceof ReadableStream) {
        const reader = raw.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          if (input.signal?.aborted) {
            await reader.cancel();
            break;
          }
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            const token = extractTokenFromWorkersAILine(line);
            if (token) {
              fullContent += token;
              onToken(token);
            }
          }
        }
      } else {
        // Handle non-stream object return defensively
        const fallback = raw as {
          response?: string;
          choices?: Array<{ message?: { content?: string } }>;
        };
        const text =
          fallback?.response?.trim() ||
          fallback?.choices?.[0]?.message?.content?.trim() ||
          "";
        if (text) {
          fullContent = text;
          onToken(text);
        }
      }

      if (!fullContent.trim() && !input.signal?.aborted) {
        throw new AIError(
          "INVALID_RESPONSE",
          502,
          "Cloudflare Workers AI returned an empty stream. Please try again."
        );
      }

      const inputTokens = estimateTokens(input.messages.map((m) => m.content).join(" "));
      const outputTokens = estimateTokens(fullContent);

      return {
        content: fullContent,
        language: input.language,
        disclaimer,
        usage: this.getUsageMetadata(
          spec.id,
          inputTokens,
          outputTokens,
          Date.now() - start
        ),
      };
    } catch (err) {
      if (err instanceof AIError) throw err;
      throw new AIError(
        "PROVIDER_UNAVAILABLE",
        502,
        "Cloudflare Workers AI streaming failed. Please try again shortly.",
        err instanceof Error ? err.message : "Workers AI stream error"
      );
    }
  }

  async generateStructuredOutput(
    input: ProviderGenerateInput
  ): Promise<StructuredAIOutput> {
    const ai = this.ensureBinding();
    const spec = resolveModelSpec(input.modelId);

    const raw = (await ai.run(spec.id, {
      messages: input.messages,
      max_tokens: Math.min(input.maxOutputTokens, spec.maxOutputTokens),
      ...(spec.supportsJsonMode ? { response_format: { type: "json_object" } } : {}),
    })) as { response?: string | Record<string, unknown> };

    const parsed =
      typeof raw?.response === "string" ? JSON.parse(raw.response) : raw?.response;
    return validateStructuredAIOutput(parsed);
  }
}
