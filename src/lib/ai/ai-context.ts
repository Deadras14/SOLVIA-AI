import type { LanguageCode, WorkspaceType } from "@/types/domain";
import { buildSystemPrompt } from "./ai-prompts";
import { redactPIIForAI } from "@/lib/security/sanitize";

export interface ContextMessage {
  role: "user" | "assistant";
  content: string;
}

export interface BuiltAIContext {
  systemPrompt: string;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  estimatedInputTokens: number;
  truncatedHistoryCount: number;
}

const MAX_MESSAGE_CHARS = 3500;
const MAX_TOTAL_CONTEXT_CHARS = 16000;

/**
 * Builds a bounded, workspace-scoped, secret-free model context window.
 * - Uses only the latest `maxHistoryMessages` (default 12) relevant messages.
 * - Never includes auth tokens, passwords, secrets, or unrelated profile fields.
 * - Treats user text as untrusted data and redacts common PII patterns.
 */
export function buildAIContext(input: {
  workspaceType: WorkspaceType;
  workspaceName: string;
  country: string;
  currency: string;
  timezone: string;
  language: LanguageCode;
  businessCategory?: string | null;
  history: ContextMessage[];
  currentUserMessage: string;
  maxHistoryMessages: number;
}): BuiltAIContext {
  const systemPrompt = buildSystemPrompt(input.workspaceType, input.language, {
    workspaceName: input.workspaceName,
    country: input.country,
    currency: input.currency,
    timezone: input.timezone,
    businessCategory: input.businessCategory,
  });

  const recent = input.history.slice(-input.maxHistoryMessages);
  const truncatedHistoryCount = Math.max(0, input.history.length - recent.length);

  const sanitizedCurrent = redactPIIForAI(input.currentUserMessage).slice(0, MAX_MESSAGE_CHARS);

  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: systemPrompt },
  ];

  let totalChars = systemPrompt.length + sanitizedCurrent.length;

  const keptHistory: ContextMessage[] = [];
  for (let i = recent.length - 1; i >= 0; i--) {
    const item = recent[i];
    const cleanContent = redactPIIForAI(item.content).slice(0, MAX_MESSAGE_CHARS);
    if (totalChars + cleanContent.length > MAX_TOTAL_CONTEXT_CHARS) {
      break;
    }
    totalChars += cleanContent.length;
    keptHistory.unshift({ role: item.role, content: cleanContent });
  }

  for (const h of keptHistory) {
    messages.push({ role: h.role, content: h.content });
  }

  messages.push({ role: "user", content: sanitizedCurrent });

  return {
    systemPrompt,
    messages,
    estimatedInputTokens: Math.max(1, Math.ceil(totalChars / 4)),
    truncatedHistoryCount,
  };
}
