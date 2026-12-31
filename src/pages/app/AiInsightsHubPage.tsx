import React, { useCallback, useEffect, useState } from "react";
import { Download, FileText, Lightbulb, RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/features/workspaces/workspace-context";
import { autoReq } from "@/lib/automation/api";
import { cn } from "@/lib/utilities/cn";

interface InsightRow {
  id: string;
  category: string;
  title: string;
  description: string;
  priority: string;
  dateRangeStart: string | null;
  dateRangeEnd: string | null;
  generatedAt: string;
  evidence?: { facts?: string[]; dataSource?: string };
  recommendation?: { nextAction?: string };
}

interface RecRow {
  id: string;
  title: string;
  description: string;
  actionType: string;
  status: string;
}

interface ReportRow {
  id: string;
  title: string;
  narrative: string;
  createdAt: string;
}

function priorityPill(p: string) {
  switch (p) {
    case "critical":
      return "bg-rose-100 text-rose-800 border-rose-200";
    case "high":
      return "bg-amber-50 text-amber-900 border-amber-200";
    case "medium":
      return "bg-[#B6F184]/30 text-[#101014] border-[#B6F184]";
    default:
      return "bg-[#F1F1EC] text-[#4b4b55] border-[#E8E8E3]";
  }
}

export default function AiInsightsHubPage({ initialScope = "all" }: { initialScope?: "all" | "personal" | "business" | "reports" }) {
  const { activeWorkspace } = useWorkspace();
  const wsId = activeWorkspace?.id ?? "";
  const [tab, setTab] = useState(initialScope);
  const [insights, setInsights] = useState<InsightRow[]>([]);
  const [recs, setRecs] = useState<RecRow[]>([]);
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!wsId) return;
    const [i, r, rep] = await Promise.all([
      autoReq<{ insights: InsightRow[] }>(wsId, "/insights"),
      autoReq<{ recommendations: RecRow[] }>(wsId, "/recommendations"),
      autoReq<{ reports: ReportRow[] }>(wsId, "/reports"),
    ]);
    setInsights(i.insights);
    setRecs(r.recommendations);
    setReports(rep.reports);
  }, [wsId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function generateInsights() {
    if (!wsId || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const scope = tab === "personal" ? "personal" : tab === "business" ? "business" : "auto";
      await autoReq(wsId, "/insights/generate", { method: "POST", body: { scope } });
      setMsg("Insights generated from your authorized workspace records.");
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Failed to generate insights.");
    } finally {
      setBusy(false);
    }
  }

  async function updateRec(id: string, status: "accepted" | "dismissed" | "saved") {
    if (!wsId) return;
    await autoReq(wsId, `/recommendations/${id}`, { method: "PATCH", body: { status } });
    await load();
  }

  async function generateReport(e: React.FormEvent) {
    e.preventDefault();
    if (!wsId || busy) return;
    setBusy(true);
    try {
      await autoReq(wsId, "/reports/generate", {
        method: "POST",
        body: { prompt: prompt.trim() || "Summarize my workspace performance" },
      });
      setPrompt("");
      setMsg("Informational AI report saved.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  const visibleInsights = insights.filter((i) => {
    if (tab === "personal" || tab === "business") return i.category === tab;
    return true;
  });

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#101014] px-3 py-1 text-[11px] font-semibold text-[#B6F184]">
            <Sparkles className="h-3 w-3" /> Phase 7 · AI Insights Engine
          </span>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight text-[#101014] sm:text-3xl">AI Insights & Reports</h1>
          <p className="mt-1 text-sm text-[#777780]">
            Grounded summaries and recommendations calculated deterministically from your authorized {activeWorkspace?.name ?? "workspace"} records.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={load}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          <Button variant="accent" size="sm" onClick={generateInsights} disabled={busy}>
            <Sparkles className="h-3.5 w-3.5" /> {busy ? "Analyzing…" : "Generate Insights"}
          </Button>
        </div>
      </header>

      {msg && (
        <div className="rounded-2xl border border-[#B6F184] bg-[#B6F184]/20 px-4 py-3 text-xs font-medium text-[#101014]">
          {msg}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ["all", "All Insights"],
            ["personal", "Personal"],
            ["business", "Business"],
            ["reports", "AI Reports"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={cn(
              "cursor-pointer rounded-full px-4 py-2 text-xs font-semibold",
              tab === k ? "bg-[#101014] text-[#B6F184]" : "border border-[#E8E8E3] bg-white text-[#4b4b55]"
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {tab !== "reports" ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            {visibleInsights.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-[#E8E8E3] bg-white p-10 text-center">
                <Sparkles className="mx-auto h-6 w-6 text-[#101014]" />
                <p className="mt-3 text-sm font-semibold text-[#101014]">No insights generated yet</p>
                <p className="mt-1 text-xs text-[#777780]">Click Generate Insights to analyze your real workspace data.</p>
              </div>
            ) : (
              visibleInsights.map((ins) => (
                <article key={ins.id} className="rounded-3xl border border-[#E8E8E3] bg-white p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className={cn("rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase", priorityPill(ins.priority))}>
                      {ins.priority}
                    </span>
                    <span className="text-[11px] text-[#777780]">
                      {ins.dateRangeStart} → {ins.dateRangeEnd}
                    </span>
                  </div>
                  <h2 className="mt-2.5 text-base font-semibold text-[#101014]">{ins.title}</h2>
                  <p className="mt-1 text-sm text-[#4b4b55]">{ins.description}</p>
                  {(ins.evidence?.facts ?? []).length > 0 && (
                    <ul className="mt-3 list-disc space-y-1 rounded-2xl bg-[#FAFAF7] px-6 py-3 text-xs text-[#4b4b55]">
                      {ins.evidence!.facts!.map((f, idx) => <li key={idx}>{f}</li>)}
                    </ul>
                  )}
                  {ins.recommendation?.nextAction && (
                    <p className="mt-3 text-xs font-medium text-[#101014]">
                      Suggested next step: <span className="text-[#4b4b55]">{ins.recommendation.nextAction}</span>
                    </p>
                  )}
                </article>
              ))
            )}
          </div>

          <aside className="space-y-4">
            <div className="rounded-3xl border border-[#E8E8E3] bg-white p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[#101014]">
                <Lightbulb className="h-4 w-4" /> Recommendations
              </h2>
              {recs.filter((r) => r.status === "pending").length === 0 ? (
                <p className="mt-3 text-xs text-[#777780]">No pending recommendations right now.</p>
              ) : (
                <div className="mt-3 space-y-3">
                  {recs.filter((r) => r.status === "pending").map((r) => (
                    <div key={r.id} className="rounded-2xl border border-[#E8E8E3] bg-[#FAFAF7] p-3.5 text-xs">
                      <p className="font-semibold text-[#101014]">{r.title}</p>
                      <p className="mt-1 text-[#777780]">{r.description}</p>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        <Button size="sm" onClick={() => updateRec(r.id, "accepted")}>Accept</Button>
                        <Button size="sm" variant="outline" onClick={() => updateRec(r.id, "saved")}>Save</Button>
                        <Button size="sm" variant="ghost" onClick={() => updateRec(r.id, "dismissed")}>Dismiss</Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      ) : (
        <div className="space-y-6">
          <form onSubmit={generateReport} className="flex flex-col gap-2 rounded-3xl border border-[#E8E8E3] bg-white p-5 sm:flex-row">
            <input
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g. Summarize my business this month"
              className="h-10 flex-1 rounded-xl border border-[#E8E8E3] px-3 text-sm focus:border-[#101014] focus:outline-none"
            />
            <Button type="submit" disabled={busy}>
              <FileText className="h-4 w-4" /> Generate Report
            </Button>
          </form>

          <div className="space-y-3">
            {reports.map((rep) => (
              <div key={rep.id} className="rounded-3xl border border-[#E8E8E3] bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#101014]">{rep.title}</h3>
                  <a
                    href={`/api/automation/reports/${rep.id}/csv?workspaceId=${encodeURIComponent(wsId)}`}
                    className="inline-flex items-center gap-1 rounded-full border border-[#E8E8E3] px-3 py-1 text-xs font-medium text-[#101014] hover:bg-[#FAFAF7]"
                  >
                    <Download className="h-3.5 w-3.5" /> CSV
                  </a>
                </div>
                <p className="mt-2 text-sm text-[#4b4b55]">{rep.narrative}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
