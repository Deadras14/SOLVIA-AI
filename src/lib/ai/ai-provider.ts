import { demoAIProvider } from "./demo-provider";
import {
  WorkersAIProvider,
  type WorkersAIBindingLike,
} from "./workers-ai-provider";
import type { AIProvider } from "./ai-types";

export interface AIProviderRuntimeConfig {
  providerId?: string;
  model?: string;
  workersAiBinding?: WorkersAIBindingLike;
}

const DEFAULT_WORKERS_AI_MODEL = "@cf/meta/llama-3.1-8b-instruct";

/**
 * Provider-independent AI factory.
 * - Uses Cloudflare Workers AI when `AI_PROVIDER=workers_ai` and `env.AI` is bound.
 * - Falls back to the clearly labeled `demoAIProvider` in local Demo Mode.
 * Models are never hardcoded in business logic; change `AI_MODEL` in wrangler.jsonc.
 */
export function resolveAIProvider(config?: AIProviderRuntimeConfig): AIProvider {
  const providerId = (config?.providerId || "demo").toLowerCase();
  const model = config?.model || DEFAULT_WORKERS_AI_MODEL;

  if (providerId === "workers_ai" && config?.workersAiBinding) {
    return new WorkersAIProvider(config.workersAiBinding, model);
  }

  return demoAIProvider;
}
