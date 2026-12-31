import React from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  Briefcase,
  CheckSquare,
  FileText,
  Gauge,
  MessageSquare,
  Sparkles,
  User,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/features/workspaces/workspace-context";
import { formatManilaDate, formatManilaDateTime, formatPhp } from "@/lib/utilities/format";

export default function DashboardPage() {
  const { state, activeWorkspace, personalWorkspace, businessWorkspace, switchWorkspace } =
    useWorkspace();

  const personalTasks = state.tasks.filter(
    (t) => t.workspaceId === personalWorkspace?.id
  );
  const openTasks = personalTasks.filter((t) => t.status !== "done");
  const personalExpenseTotal = state.personalExpenses
    .filter((e) => e.workspaceId === personalWorkspace?.id)
    .reduce((sum, e) => sum + e.amount, 0);

  const bizTransactions = state.businessTransactions.filter(
    (t) => t.workspaceId === businessWorkspace?.id
  );
  const bizSales = bizTransactions
    .filter((t) => t.type === "sale")
    .reduce((sum, t) => sum + t.totalAmount, 0);
  const bizExpenses = bizTransactions
    .filter((t) => t.type === "expense")
    .reduce((sum, t) => sum + t.totalAmount, 0);
  const lowStockCount = state.products.filter(
    (p) => p.workspaceId === businessWorkspace?.id && p.quantity <= p.lowStockThreshold
  ).length;

  const activeDocs = state.documents.filter((d) => d.workspaceId === activeWorkspace.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="info">Asia/Manila · {formatManilaDate()}</Badge>
            <Badge variant="warning">Cloudflare Local Demo</Badge>
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-[-0.025em] text-[#101014] sm:text-3xl">
            Welcome back, {state.user.fullName.split(" ")[0]}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Active workspace: <strong>{activeWorkspace.name}</strong> (
            <span className="capitalize">{activeWorkspace.type}</span> — Worker-enforced
            isolation)
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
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

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-medium">Tasks Due (Personal)</span>
              <CheckSquare className="h-4 w-4 text-blue-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">{openTasks.length}</p>
            <p className="mt-1 text-xs text-slate-500">{personalTasks.length} total tasks</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-medium">Workspace Documents</span>
              <FileText className="h-4 w-4 text-blue-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">{activeDocs.length}</p>
            <p className="mt-1 text-xs text-slate-500">Private R2 · {activeWorkspace.name}</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-medium">Recent Activities</span>
              <Activity className="h-4 w-4 text-blue-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">{state.auditLogs.length}</p>
            <p className="mt-1 text-xs text-slate-500">Audit log events</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-medium">AI Usage (Demo)</span>
              <Gauge className="h-4 w-4 text-blue-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">
              {state.aiUsage.requestsThisMonth} / {state.aiUsage.monthlyLimit}
            </p>
            <p className="mt-1 text-xs text-slate-500">Workers AI adapter</p>
          </CardContent>
        </Card>
      </div>

      <Card className="border-[#1B1B22] bg-[#101014] text-[#FAFAF7]">
        <CardContent className="flex flex-col items-start justify-between gap-4 p-6 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B6F184]">
              <MessageSquare className="h-3.5 w-3.5" />
              ASK SOLVIA ({activeWorkspace.type.toUpperCase()} DESK)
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
                {personalWorkspace?.name || "Personal Workspace"} · Isolated personal records
              </CardDescription>
            </div>
            {personalWorkspace && activeWorkspace.id !== personalWorkspace.id && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => switchWorkspace(personalWorkspace.id)}
              >
                Switch here
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-slate-50 p-3.5">
                <p className="text-xs text-slate-500">Pending Tasks</p>
                <p className="mt-1 text-lg font-bold text-slate-900">{openTasks.length}</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3.5">
                <p className="text-xs text-slate-500">Personal Expenses</p>
                <p className="mt-1 text-lg font-bold text-slate-900">
                  {formatPhp(personalExpenseTotal)}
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
                {businessWorkspace?.name || "Business Workspace"} · Isolated business records
              </CardDescription>
            </div>
            {businessWorkspace && activeWorkspace.id !== businessWorkspace.id && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => switchWorkspace(businessWorkspace.id)}
              >
                Switch here
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl bg-slate-50 p-3">
                <p className="text-[11px] text-slate-500">Recorded Sales</p>
                <p className="mt-1 text-sm font-bold text-[#0f294a]">{formatPhp(bizSales)}</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <p className="text-[11px] text-slate-500">Expenses</p>
                <p className="mt-1 text-sm font-bold text-slate-800">{formatPhp(bizExpenses)}</p>
              </div>
              <div className="rounded-xl bg-amber-50 p-3">
                <p className="text-[11px] text-amber-800">Low Stock</p>
                <p className="mt-1 text-sm font-bold text-amber-900">{lowStockCount} item(s)</p>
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
            <CardTitle className="text-sm">Recent Documents ({activeWorkspace.name})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {activeDocs.length === 0 ? (
              <p className="text-xs text-slate-500">No documents in this workspace yet.</p>
            ) : (
              activeDocs.slice(0, 3).map((doc) => (
                <div key={doc.id} className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                  <p className="truncate text-xs font-semibold text-slate-900">{doc.fileName}</p>
                  <p className="mt-1 text-[11px] text-slate-500 capitalize">
                    {doc.category.replace("_", " ")} · {doc.status}
                  </p>
                </div>
              ))
            )}
            <Link to="/app/documents" className="inline-block text-xs font-semibold text-blue-700 hover:underline">
              View all documents →
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Upcoming Personal Tasks</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {openTasks.length === 0 ? (
              <p className="text-xs text-slate-500">All personal tasks completed.</p>
            ) : (
              openTasks.slice(0, 3).map((task) => (
                <div
                  key={task.id}
                  className="flex items-start justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-900">{task.title}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Due: {task.dueDate || "No due date"}
                    </p>
                  </div>
                  <Badge variant={task.priority === "high" ? "danger" : "info"}>
                    {task.priority}
                  </Badge>
                </div>
              ))
            )}
            <Link to="/app/personal/tasks" className="inline-block text-xs font-semibold text-blue-700 hover:underline">
              Go to My Tasks →
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Recent Activity</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {state.auditLogs.slice(0, 4).map((log) => (
              <div key={log.id} className="border-b border-slate-100 pb-2.5 last:border-0 last:pb-0">
                <p className="text-xs font-medium text-slate-800">{log.summary}</p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  {formatManilaDateTime(log.createdAt)}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
