import { z } from "zod";
import type { LanguageCode, ProposedAIAction, WorkspaceType } from "@/types/domain";

export interface AIRequest {
  workspaceId: string;
  workspaceType: WorkspaceType;
  language: LanguageCode;
  message: string;
  workspaceName?: string;
}

export interface AIUsageMetrics {
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  latencyMs: number;
  isDemo: boolean;
}

export interface AIResponse {
  reply: string;
  language: LanguageCode;
  workspaceType: WorkspaceType;
  proposedAction?: ProposedAIAction;
  disclaimer?: string;
  isDemo: boolean;
  providerLabel: string;
  usage: AIUsageMetrics;
}

export interface AIProvider {
  readonly id: string;
  readonly label: string;
  readonly isDemo: boolean;
  generate(request: AIRequest, signal?: AbortSignal): Promise<AIResponse>;
}

export const proposedActionSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("create_business_sale"),
    workspaceType: z.literal("business"),
    product: z.string().min(1),
    quantity: z.number().positive(),
    unitPrice: z.number().nonnegative(),
    totalAmount: z.number().nonnegative(),
    transactionDate: z.string().min(1),
    notes: z.string().optional(),
  }),
  z.object({
    kind: z.literal("create_business_expense"),
    workspaceType: z.literal("business"),
    description: z.string().min(1),
    amount: z.number().positive(),
    category: z.string().min(1),
    transactionDate: z.string().min(1),
    notes: z.string().optional(),
  }),
  z.object({
    kind: z.literal("create_personal_task"),
    workspaceType: z.literal("personal"),
    title: z.string().min(1),
    priority: z.enum(["low", "medium", "high"]),
    dueDate: z.string().optional(),
  }),
  z.object({
    kind: z.literal("create_personal_expense"),
    workspaceType: z.literal("personal"),
    description: z.string().min(1),
    amount: z.number().positive(),
    category: z.string().min(1),
    expenseDate: z.string().min(1),
  }),
]);

export const aiStructuredResponseSchema = z.object({
  reply: z.string().min(1),
  language: z.enum(["en", "fil", "taglish"]),
  workspaceType: z.enum(["personal", "business"]),
  proposedAction: proposedActionSchema.optional(),
  disclaimer: z.string().optional(),
  isDemo: z.boolean(),
  providerLabel: z.string().min(1),
  usage: z.object({
    provider: z.string(),
    model: z.string(),
    inputTokens: z.number().int().nonnegative(),
    outputTokens: z.number().int().nonnegative(),
    estimatedCostUsd: z.number().nonnegative(),
    latencyMs: z.number().nonnegative(),
    isDemo: z.boolean(),
  }),
});
