import React, { useEffect, useState } from "react";
import { AlertTriangle, Check, Cloud, FlaskConical, Gauge } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PLAN_DEFINITIONS, type PlanId } from "@/config/app";
import { useWorkspace } from "@/features/workspaces/workspace-context";
import { formatManilaDateTime } from "@/lib/utilities/format";

interface AssistantUsagePayload {
  usage?: {
    mode: "mock" | "live";
    provider: string;
    selectedModel: string;
    selectedModelLabel: string;
    totalRequests: number;
    requestsToday: number;
    requestsThisMonth: number;
    dailyLimit: number;
    remainingToday: number;
    providerErrors: number;
    totalInputTokens: number;
    totalOutputTokens: number;
    totalEstimatedCostUsd: number;
    recentActivity: Array<{
      id: string;
      provider: string;
      modelId: string;
      requestStatus: string;
      inputTokens: number;
      outputTokens: number;
      estimatedCostUsd: number;
      isDemo: boolean;
      createdAt: string;
    }>;
  };
}

export default function SettingsUsagePage() {
  const { state, setDemoPlanPreview } = useWorkspace();
  const [serverUsage, setServerUsage] = useState<AssistantUsagePayload["usage"] | null>(
    null
  );

  useEffect(() => {
    fetch("/api/assistant/usage", {
      headers: { "X-Solvia-Demo": "true" },
      credentials: "include",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => {
        const data = raw as AssistantUsagePayload | null;
        if (data?.usage) setServerUsage(data.usage);
      })
      .catch(() => null);
  }, []);

  const requestsToday = serverUsage?.requestsToday ?? 0;
  const dailyLimit = serverUsage?.dailyLimit ?? 10;
  const dailyPct = Math.min(100, Math.round((requestsToday / dailyLimit) * 100));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0f294a]">
          AI Usage, Cost Control &amp; Cloudflare Bindings
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Real Cloudflare D1 usage metrics, daily request limits, model selection, and
          provider error tracking.
        </p>
      </div>

      {/* Real D1 AI Usage Summary */}
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Gauge className="h-4 w-4 text-blue-600" />
            AI Usage &amp; Daily Limit ({serverUsage?.selectedModelLabel || "GLM-4.7-Flash"})
          </CardTitle>
          <Badge variant={serverUsage?.mode === "live" ? "success" : "warning"}>
            {serverUsage?.mode === "live" ? "LIVE AI" : "DEMO MODE (Mock AI)"}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700">
                Daily AI Requests (Server-Enforced)
              </span>
              <span className="font-semibold text-[#0f294a]">
                {requestsToday} / {dailyLimit} ({dailyPct}%)
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-[#0f294a]"
                style={{ width: `${dailyPct}%` }}
              />
            </div>
          </div>

          <div className="grid gap-3 text-xs sm:grid-cols-4">
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-slate-500">Total Requests (D1)</p>
              <p className="mt-1 text-base font-bold text-slate-900">
                {serverUsage?.totalRequests ?? 0}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-slate-500">Requests This Month</p>
              <p className="mt-1 text-base font-bold text-slate-900">
                {serverUsage?.requestsThisMonth ?? 0}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-slate-500">Estimated Cost</p>
              <p className="mt-1 text-base font-bold text-slate-900">
                ${(serverUsage?.totalEstimatedCostUsd ?? 0).toFixed(4)}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-slate-500">Provider Errors</p>
              <p className="mt-1 flex items-center gap-1 text-base font-bold text-slate-900">
                {(serverUsage?.providerErrors ?? 0) > 0 && (
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                )}
                {serverUsage?.providerErrors ?? 0}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-4 py-3 text-xs text-slate-600">
            <strong>Configured Model:</strong>{" "}
            <code className="text-[#0f294a]">
              {serverUsage?.selectedModel || "@cf/zai-org/glm-4.7-flash"}
            </code>{" "}
            · Tokens tracked: {(serverUsage?.totalInputTokens ?? 0).toLocaleString()} in /{" "}
            {(serverUsage?.totalOutputTokens ?? 0).toLocaleString()} out
          </div>
        </CardContent>
      </Card>

      {/* Recent AI Activity from D1 */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Cloud className="h-4 w-4 text-blue-600" />
            Recent AI Activity (D1 Log)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          {!serverUsage || serverUsage.recentActivity.length === 0 ? (
            <p className="text-slate-500">
              No AI requests logged in D1 yet. Send a message in Ask SOLVIA to record usage.
            </p>
          ) : (
            serverUsage.recentActivity.slice(0, 10).map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-4 py-2.5"
              >
                <div>
                  <span className="font-mono text-[11px] font-semibold text-[#0f294a]">
                    {item.modelId}
                  </span>
                  <p className="text-[11px] text-slate-500">
                    {item.inputTokens} in / {item.outputTokens} out ·{" "}
                    {formatManilaDateTime(item.createdAt)}
                  </p>
                </div>
                <Badge
                  variant={
                    item.requestStatus === "completed"
                      ? item.isDemo
                        ? "warning"
                        : "success"
                      : "danger"
                  }
                >
                  {item.requestStatus}
                </Badge>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Proposed Plans Preview */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Proposed Subscription Plans (Demo Preview Only)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-950">
            <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <p>{state.subscription.billingNotice}</p>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {(Object.keys(PLAN_DEFINITIONS) as PlanId[]).map((planId) => {
              const plan = PLAN_DEFINITIONS[planId];
              const isCurrent = state.subscription.tier === planId;
              return (
                <div
                  key={planId}
                  className={`flex flex-col justify-between rounded-2xl border p-4 ${
                    isCurrent ? "border-[#0f294a] bg-blue-50/30" : "border-slate-200 bg-white"
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-slate-900">{plan.name}</h3>
                      {isCurrent && <Badge variant="navy">Active Preview</Badge>}
                    </div>
                    <p className="mt-1.5 text-lg font-bold text-[#0f294a]">{plan.priceLabel}</p>
                    <ul className="mt-3 space-y-1.5 text-xs text-slate-600">
                      {plan.features.map((f) => (
                        <li key={f} className="flex items-start gap-1.5">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <Button
                    size="sm"
                    variant={isCurrent ? "secondary" : "outline"}
                    className="mt-4 w-full"
                    disabled={isCurrent}
                    onClick={() => setDemoPlanPreview(planId)}
                  >
                    {isCurrent ? "Selected Preview" : "Preview Plan Limits"}
                  </Button>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
