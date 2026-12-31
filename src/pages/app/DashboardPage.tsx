import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Briefcase,
  CheckSquare,
  FileText,
  Gauge,
  Loader2,
  MessageSquare,
  RefreshCw,
  Sparkles,
  User,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/features/workspaces/workspace-context";
import { formatManilaDate, formatManilaDateTime } from "@/lib/utilities/format";
import { formatMinor } from "@/lib/personal/money";

interface ApiWorkspace {
  id: string;
  name: string;
  type: "personal" | "business";
  currency: string;
}

interface ApiProfile {
  fullName: string;
  displayName?: string | null;
  email: string;
  timezone: string;
}

interface PersonalOverviewData {
  cards: {
    tasksDueToday: number;
    completedTasks: { total: number; thisWeek: number };
    upcomingReminders: { count: number; overdue: number };
    monthlyExpenses: { totalMinor: number; count: number; month: string; currency: string };
  };
  todayTasks: Array<{
    id: string;
    title: string;
    priority: string;
    status: string;
    dueAt: string | null;
  }>;
}

interface BusinessOverviewData {
  summary: {
    grossSalesMinor: number;
    netSalesAfterRefundsMinor: number;
    otherIncomeMinor: number;
    expensesMinor: number;
    netOperatingResultMinor: number;
    transactionCount: number;
  };
  counts: {
    transactions: number;
    customers: number;
    products: number;
    services: number;
    income: number;
    expenses: number;
  };
  activity: Array<{
    id: string;
    action: string;
    entityType: string;
    createdAt: string;
  }>;
}

interface DocumentRow {
  id: string;
  fileName?: string;
  originalFilename?: string;
  documentCategory?: string;
  category?: string;
  processingStatus?: string;
  status?: string;
}

interface UsageData {
  mode: "mock" | "live";
  requestsThisMonth: number;
  requestsToday: number;
  dailyLimit: number;
  selectedModelLabel: string;
}

const DEMO_HEADERS = { "X-Solvia-Demo": "true" };

async function fetchJson<T>(url: string, extraHeaders?: Record<string, string>): Promise<T | null> {
  const res = await fetch(url, {
    credentials: "include",
    headers: { ...DEMO_HEADERS, ...(extraHeaders ?? {}) },
  });
  if (!res.ok) return null;
  return (await res.json()) as T;
}

export default function DashboardPage() {
  const { activeWorkspace: ctxWorkspace, switchWorkspace } = useWorkspace();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<ApiProfile | null>(null);
  const [workspaces, setWorkspaces] = useState<ApiWorkspace[]>([]);
  const [personal, setPersonal] = useState<PersonalOverviewData | null>(null);
  const [business, setBusiness] = useState<BusinessOverviewData | null>(null);
  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [usage, setUsage] = useState<UsageData | null>(null);
  const [lowStockCount, setLowStockCount] = useState<number>(0);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [profRes, wsRes, usageRes] = await Promise.all([
        fetchJson<{ profile: ApiProfile }>("/api/profile"),
        fetchJson<{ workspaces: ApiWorkspace[] }>("/api/workspaces"),
        fetchJson<{ usage: UsageData }>("/api/assistant/usage"),
      ]);

      if (!wsRes?.workspaces) {
        throw new Error("Could not load workspaces from the Cloudflare D1 database.");
      }

      setProfile(profRes?.profile ?? null);
      setWorkspaces(wsRes.workspaces);
      setUsage(usageRes?.usage ?? null);

      const personalWs = wsRes.workspaces.find((w) => w.type === "personal");
      const businessWs = wsRes.workspaces.find((w) => w.type === "business");
      const currentWsId =
        wsRes.workspaces.find((w) => w.id === ctxWorkspace.id)?.id ??
        wsRes.workspaces[0]?.id;

      const [pRes, bRes, invRes, docRes] = await Promise.all([
        personalWs
          ? fetchJson<{ overview: PersonalOverviewData }>("/api/personal/overview", {
              "X-Workspace-Id": personalWs.id,
            })
          : Promise.resolve(null),
        businessWs
          ? fetchJson<BusinessOverviewData>("/api/business/overview", {
              "X-Workspace-Id": businessWs.id,
            })
          : Promise.resolve(null),
        businessWs
          ? fetchJson<{ summary: { lowStockCount: number } }>("/api/business/inventory/overview", {
              "X-Workspace-Id": businessWs.id,
            })
          : Promise.resolve(null),
        currentWsId
          ? fetchJson<{ documents: DocumentRow[] }>(
              `/api/documents?workspaceId=${encodeURIComponent(currentWsId)}`,
              { "X-Workspace-Id": currentWsId }
            )
          : Promise.resolve(null),
      ]);

      setPersonal(pRes?.overview ?? null);
      setBusiness(bRes ?? null);
      setLowStockCount(invRes?.summary?.lowStockCount ?? 0);
      setDocuments(docRes?.documents ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load live dashboard data.");
    } finally {
      setLoading(false);
    }
  }, [ctxWorkspace.id]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const personalWs = workspaces.find((w) => w.type === "personal");
  const businessWs = workspaces.find((w) => w.type === "business");
  const activeWs =
    workspaces.find((w) => w.id === ctxWorkspace.id) ?? workspaces[0] ?? ctxWorkspace;
  const firstName = (profile?.displayName || profile?.fullName || "there").split(" ")[0];

  const openTasks = personal?.cards.tasksDueToday ?? 0;
  const completedTasks = personal?.cards.completedTasks.total ?? 0;
  const personalExpenseMinor = personal?.cards.monthlyExpenses.totalMinor ?? 0;
  const bizSalesMinor = business?.summary.grossSalesMinor ?? 0;
  const bizExpensesMinor = business?.summary.expensesMinor ?? 0;
  const activityFeed = business?.activity ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="info">
              {profile?.timezone || "Asia/Manila"} · {formatManilaDate()}
            </Badge>
            <Badge variant="success">Live D1 Database</Badge>
            {usage?.mode === "mock" && <Badge variant="warning">AI: Mock Mode</Badge>}
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-[-0.025em] text-[#101014] sm:text-3xl">
            Welcome back, {firstName}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Active workspace: <strong>{activeWs.name}</strong> (
            <span className="capitalize">{activeWs.type}</span> — Worker-enforced isolation)
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadDashboard()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Link to="/app/assistant">
            <Button variant="accent">
              <Sparkles className="h-4 w-4" />
              Ask SOLVIA
            </Button>
          </Link>
          <Link to="/app/documents">
            <Button variant="outline">
              <FileText className="h-4 w-4" />
              Upload to R2
            </Button>
          </Link>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && !personal && !business ? (
        <div className="flex items-center justify-center gap-2 rounded-3xl border border-[#E8E8E3] bg-white py-16 text-sm text-[#777780]">
          <Loader2 className="h-5 w-5 animate-spin text-[#101014]" />
          Loading real records from Cloudflare D1…
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardContent className="p-5">
                <div className="flex items-center justify-between text-slate-500">
                  <span className="text-xs font-medium">Tasks Due Today (Personal)</span>
                  <CheckSquare className="h-4 w-4 text-blue-600" />
                </div>
                <p className="mt-2 text-2xl font-bold text-slate-900">{openTasks}</p>
                <p className="mt-1 text-xs text-slate-500">{completedTasks} completed total</p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5">
                <div className="flex items-center justify-between text-slate-500">
                  <span className="text-xs font-medium">Workspace Documents</span>
                  <FileText className="h-4 w-4 text-blue-600" />
                </div>
                <p className="mt-2 text-2xl font-bold text-slate-900">{documents.length}</p>
                <p className="mt-1 text-xs text-slate-500">Private R2 · {activeWs.name}</p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5">
                <div className="flex items-center justify-between text-slate-500">
                  <span className="text-xs font-medium">Business Transactions</span>
                  <Activity className="h-4 w-4 text-blue-600" />
                </div>
                <p className="mt-2 text-2xl font-bold text-slate-900">
                  {business?.counts.transactions ?? 0}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {business?.counts.customers ?? 0} customers · {business?.counts.products ?? 0} products
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5">
                <div className="flex items-center justify-between text-slate-500">
                  <span className="text-xs font-medium">AI Usage (D1 Logged)</span>
                  <Gauge className="h-4 w-4 text-blue-600" />
                </div>
                <p className="mt-2 text-2xl font-bold text-slate-900">
                  {usage ? `${usage.requestsToday} / ${usage.dailyLimit}` : "0 / 10"}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {usage ? `${usage.requestsThisMonth} this month · ${usage.selectedModelLabel}` : "No requests yet"}
                </p>
              </CardContent>
            </Card>
          </div>

          <Card className="border-[#1B1B22] bg-[#101014] text-[#FAFAF7]">
            <CardContent className="flex flex-col items-start justify-between gap-4 p-6 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B6F184]">
                  <MessageSquare className="h-3.5 w-3.5" />
                  ASK SOLVIA ({activeWs.type.toUpperCase()} DESK)
                </div>
                <h2 className="text-lg font-bold tracking-tight">
                  Tell the AI what happened in English, Filipino, or Taglish.
                </h2>
                <p className="text-xs text-[#777780]">
                  Draft plans, organize tasks, or review uploaded documents — always with
                  explicit confirmation before saving.
                </p>
              </div>
              <Link to="/app/assistant" className="shrink-0">
                <Button variant="accent">
                  Open Assistant
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <User className="h-4 w-4 text-blue-600" />
                    Personal Desk
                  </CardTitle>
                  <CardDescription>
                    {personalWs?.name || "Personal Workspace"} · Isolated D1 records
                  </CardDescription>
                </div>
                {personalWs && activeWs.id !== personalWs.id && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => switchWorkspace(personalWs.id)}
                  >
                    Switch here
                  </Button>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl bg-slate-50 p-3.5">
                    <p className="text-xs text-slate-500">Tasks Due Today</p>
                    <p className="mt-1 text-lg font-bold text-slate-900">{openTasks}</p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3.5">
                    <p className="text-xs text-slate-500">
                      Expenses ({personal?.cards.monthlyExpenses.month ?? "This month"})
                    </p>
                    <p className="mt-1 text-lg font-bold text-slate-900">
                      {formatMinor(personalExpenseMinor, "PHP")}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link to="/app/personal">
                    <Button size="sm">Open Personal Desk</Button>
                  </Link>
                  <Link to="/app/personal/tasks">
                    <Button size="sm" variant="outline">
                      Manage Tasks
                    </Button>
                  </Link>
                  <Link to="/app/personal/expenses">
                    <Button size="sm" variant="outline">
                      Log Expense
                    </Button>
                  </Link>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Briefcase className="h-4 w-4 text-[#0f294a]" />
                    Business Desk
                  </CardTitle>
                  <CardDescription>
                    {businessWs?.name || "Business Workspace"} · Isolated D1 records
                  </CardDescription>
                </div>
                {businessWs && activeWs.id !== businessWs.id && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => switchWorkspace(businessWs.id)}
                  >
                    Switch here
                  </Button>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-xl bg-slate-50 p-3">
                    <p className="text-[11px] text-slate-500">Recorded Sales</p>
                    <p className="mt-1 text-sm font-bold text-[#0f294a]">
                      {formatMinor(bizSalesMinor, "PHP")}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3">
                    <p className="text-[11px] text-slate-500">Expenses</p>
                    <p className="mt-1 text-sm font-bold text-slate-800">
                      {formatMinor(bizExpensesMinor, "PHP")}
                    </p>
                  </div>
                  <div className="rounded-xl bg-amber-50 p-3">
                    <p className="text-[11px] text-amber-800">Low Stock</p>
                    <p className="mt-1 text-sm font-bold text-amber-900">
                      {lowStockCount} item(s)
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link to="/app/business">
                    <Button size="sm">Open Business Desk</Button>
                  </Link>
                  <Link to="/app/business/sales">
                    <Button size="sm" variant="outline">
                      Record Sale
                    </Button>
                  </Link>
                  <Link to="/app/business/inventory">
                    <Button size="sm" variant="outline">
                      Inventory
                    </Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Recent Documents ({activeWs.name})</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {documents.length === 0 ? (
                  <p className="text-xs text-slate-500">No documents in this workspace yet.</p>
                ) : (
                  documents.slice(0, 3).map((doc) => (
                    <Link
                      key={doc.id}
                      to={`/app/documents/${doc.id}`}
                      className="block rounded-xl border border-slate-100 bg-slate-50 p-3 hover:bg-slate-100"
                    >
                      <p className="truncate text-xs font-semibold text-slate-900">
                        {doc.originalFilename || doc.fileName || "Document"}
                      </p>
                      <p className="mt-1 text-[11px] capitalize text-slate-500">
                        {(doc.documentCategory || doc.category || "general").replace("_", " ")} ·{" "}
                        {doc.processingStatus || doc.status || "uploaded"}
                      </p>
                    </Link>
                  ))
                )}
                <Link
                  to="/app/documents"
                  className="inline-block text-xs font-semibold text-blue-700 hover:underline"
                >
                  View all documents →
                </Link>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Today&apos;s Personal Tasks</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {(personal?.todayTasks ?? []).length === 0 ? (
                  <p className="text-xs text-slate-500">No personal tasks due today.</p>
                ) : (
                  (personal?.todayTasks ?? []).slice(0, 4).map((task) => (
                    <div
                      key={task.id}
                      className="flex items-start justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-slate-900">
                          {task.title}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {task.dueAt ? `Due: ${formatManilaDateTime(task.dueAt)}` : "No due date"}
                        </p>
                      </div>
                      <Badge variant={task.priority === "high" || task.priority === "urgent" ? "danger" : "info"}>
                        {task.priority}
                      </Badge>
                    </div>
                  ))
                )}
                <Link
                  to="/app/personal/tasks"
                  className="inline-block text-xs font-semibold text-blue-700 hover:underline"
                >
                  Go to My Tasks →
                </Link>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Recent Business Activity (D1)</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {activityFeed.length === 0 ? (
                  <p className="text-xs text-slate-500">No activity recorded yet.</p>
                ) : (
                  activityFeed.slice(0, 4).map((log) => (
                    <div
                      key={log.id}
                      className="border-b border-slate-100 pb-2.5 last:border-0 last:pb-0"
                    >
                      <p className="text-xs font-medium text-slate-800">
                        {log.action.replace(".", " · ")}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {formatManilaDateTime(log.createdAt)}
                      </p>
                    </div>
                  ))
                )}
                <Link
                  to="/app/activity"
                  className="inline-block text-xs font-semibold text-blue-700 hover:underline"
                >
                  View Automation Activity →
                </Link>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
