import type { Env } from "../../../worker-configuration";
import { getAIRuntimeConfig, resolveModelSpec } from "./ai-model-config";
import { MockAIProvider, type Phase2AIProvider } from "./providers/mock-ai-provider";
import { CloudflareWorkersAIProvider } from "./providers/workers-ai-provider";

const mockProviderSingleton = new MockAIProvider();

export function resolvePhase2AIProvider(env: Env): {
  provider: Phase2AIProvider;
  config: ReturnType<typeof getAIRuntimeConfig>;
  modelSpec: ReturnType<typeof resolveModelSpec>;
} {
  const config = getAIRuntimeConfig(env);
  const modelSpec = resolveModelSpec(config.chatModel);

  if (config.mode === "live") {
    return {
      provider: new CloudflareWorkersAIProvider(env.AI),
      config,
      modelSpec,
    };
  }

  return {
    provider: mockProviderSingleton,
    config,
    modelSpec,
  };
}
