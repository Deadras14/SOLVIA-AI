import { AIError } from "./ai-errors";

export interface ModelSpec {
  id: string;
  label: string;
  role: "primary" | "secondary" | "legacy";
  supportsStreaming: boolean;
  supportsJsonMode: boolean;
  supportsToolCalls: boolean;
  deprecated?: boolean;
  maxOutputTokens: number;
  estimatedInputUsdPerMillion: number;
  estimatedOutputUsdPerMillion: number;
}

export const PRIMARY_EVALUATION_MODEL = "@cf/zai-org/glm-4.7-flash";
export const SECONDARY_EVALUATION_MODEL = "@cf/aisingapore/gemma-sea-lion-v4-27b-it";

export const MODEL_CATALOG: Record<string, ModelSpec> = {
  [PRIMARY_EVALUATION_MODEL]: {
    id: PRIMARY_EVALUATION_MODEL,
    label: "GLM-4.7-Flash (Primary)",
    role: "primary",
    supportsStreaming: true,
    supportsJsonMode: true,
    supportsToolCalls: true,
    maxOutputTokens: 2048,
    estimatedInputUsdPerMillion: 0.06,
    estimatedOutputUsdPerMillion: 0.4,
  },
  [SECONDARY_EVALUATION_MODEL]: {
    id: SECONDARY_EVALUATION_MODEL,
    label: "SEA-LION v4 27B IT (Secondary)",
    role: "secondary",
    supportsStreaming: true,
    supportsJsonMode: true,
    supportsToolCalls: false, // Do not assume secondary model supports identical function calling
    maxOutputTokens: 2048,
    estimatedInputUsdPerMillion: 0.35,
    estimatedOutputUsdPerMillion: 0.56,
  },
  "@cf/meta/llama-3.1-8b-instruct": {
    id: "@cf/meta/llama-3.1-8b-instruct",
    label: "Llama 3.1 8B Instruct (Fallback)",
    role: "legacy",
    supportsStreaming: true,
    supportsJsonMode: true,
    supportsToolCalls: false,
    maxOutputTokens: 1536,
    estimatedInputUsdPerMillion: 0.28,
    estimatedOutputUsdPerMillion: 0.83,
  },
};

export interface AIRuntimeConfig {
  mode: "mock" | "live";
  chatModel: string;
  secondaryModel: string;
  maxOutputTokens: number;
  maxHistoryMessages: number;
  maxToolCalls: number;
  dailyRequestLimit: number;
  maxInputChars: number;
}

export function getAIRuntimeConfig(env?: {
  AI_MODE?: string;
  AI_CHAT_MODEL?: string;
  AI_SECONDARY_MODEL?: string;
  AI_MODEL?: string;
  AI_MAX_OUTPUT_TOKENS?: string;
  AI_MAX_HISTORY_MESSAGES?: string;
  AI_MAX_TOOL_CALLS?: string;
  AI_DAILY_REQUEST_LIMIT?: string;
}): AIRuntimeConfig {
  const mode = (env?.AI_MODE || "mock").toLowerCase() === "live" ? "live" : "mock";
  const chatModel = env?.AI_CHAT_MODEL || env?.AI_MODEL || PRIMARY_EVALUATION_MODEL;
  const secondaryModel = env?.AI_SECONDARY_MODEL || SECONDARY_EVALUATION_MODEL;

  return {
    mode,
    chatModel,
    secondaryModel,
    maxOutputTokens: Math.min(2048, Math.max(128, Number(env?.AI_MAX_OUTPUT_TOKENS || 800))),
    maxHistoryMessages: Math.min(30, Math.max(2, Number(env?.AI_MAX_HISTORY_MESSAGES || 12))),
    maxToolCalls: Math.min(5, Math.max(1, Number(env?.AI_MAX_TOOL_CALLS || 3))),
    dailyRequestLimit: Math.max(1, Number(env?.AI_DAILY_REQUEST_LIMIT || 10)),
    maxInputChars: 4000,
  };
}

export function resolveModelSpec(modelId: string): ModelSpec {
  const spec = MODEL_CATALOG[modelId];
  if (!spec) {
    throw new AIError(
      "MODEL_UNAVAILABLE",
      400,
      `The configured AI model "${modelId}" is not supported.`,
      `Unsupported model ID: ${modelId}`
    );
  }
  if (spec.deprecated) {
    throw new AIError(
      "MODEL_UNAVAILABLE",
      400,
      `The configured AI model "${modelId}" is deprecated. Please switch to an active model.`
    );
  }
  return spec;
}
