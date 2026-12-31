import type { AIUsageMetrics } from "./ai-types";

export interface UsageLogRecord extends AIUsageMetrics {
  id: string;
  workspaceId: string;
  createdAt: string;
}

const usageRecords: UsageLogRecord[] = [];

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.trim().length / 4));
}

export function estimateCostUsd(
  inputTokens: number,
  outputTokens: number,
  isDemo: boolean
): number {
  if (isDemo) return 0;
  // Conservative placeholder estimate ($0.15 / 1M input, $0.60 / 1M output)
  const cost = (inputTokens * 0.15 + outputTokens * 0.6) / 1_000_000;
  return Number(cost.toFixed(6));
}

export function recordAIUsage(
  workspaceId: string,
  metrics: AIUsageMetrics
): UsageLogRecord {
  const entry: UsageLogRecord = {
    ...metrics,
    id: `usage_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    workspaceId,
    createdAt: new Date().toISOString(),
  };
  usageRecords.unshift(entry);
  if (usageRecords.length > 200) {
    usageRecords.pop();
  }
  return entry;
}

export function getRecordedAIUsage(workspaceId?: string): UsageLogRecord[] {
  if (!workspaceId) return [...usageRecords];
  return usageRecords.filter((item) => item.workspaceId === workspaceId);
}
