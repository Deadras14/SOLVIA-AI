import {
  resolveAIProvider,
  type AIProviderRuntimeConfig,
} from "./ai-provider";
import {
  aiStructuredResponseSchema,
  type AIRequest,
  type AIResponse,
} from "./ai-types";
import { recordAIUsage } from "./ai-usage";
import { demoAIProvider } from "./demo-provider";

const DEFAULT_TIMEOUT_MS = 20_000;

export async function runAIService(
  request: AIRequest,
  runtimeConfig?: AIProviderRuntimeConfig
): Promise<AIResponse> {
  const provider = resolveAIProvider(runtimeConfig);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  try {
    const rawResponse = await provider.generate(request, controller.signal);

    // Enforce workspace boundary: never allow a proposed action targeting a different workspace type
    if (
      rawResponse.proposedAction &&
      rawResponse.proposedAction.workspaceType !== request.workspaceType
    ) {
      rawResponse.proposedAction = undefined;
    }

    const validated = aiStructuredResponseSchema.parse(rawResponse);
    recordAIUsage(request.workspaceId, validated.usage);
    return validated;
  } catch (error) {
    // If Workers AI fails (e.g., local offline dev without Cloudflare remote AI auth),
    // fall back transparently to Demo AI and clearly disclose it.
    if (!provider.isDemo) {
      const fallback = await demoAIProvider.generate(request);
      const reason =
        error instanceof Error && error.name === "AbortError"
          ? "Workers AI request timed out."
          : "Workers AI is not connected in this local environment.";
      const safeFallback: AIResponse = {
        ...fallback,
        reply: `[Fallback Notice: ${reason} Showing clearly labeled Demo AI output instead.]\n\n${fallback.reply}`,
      };
      recordAIUsage(request.workspaceId, safeFallback.usage);
      return safeFallback;
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
