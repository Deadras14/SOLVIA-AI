import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Archive,
  Briefcase,
  CheckCircle2,
  Plus,
  RotateCcw,
  Settings,
  User,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useWorkspace } from "@/features/workspaces/workspace-context";

interface ServerWorkspace {
  id: string;
  name: string;
  type: "personal" | "business";
  businessCategory?: string | null;
  description?: string | null;
  countryCode: string;
  currency: string;
  status: "active" | "archived";
  role: "owner" | "admin" | "member";
  archivedAt?: string | null;
}

export default function WorkspacesListPage() {
  const { activeWorkspace, switchWorkspace } = useWorkspace();
  const [workspaces, setWorkspaces] = useState<ServerWorkspace[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadWorkspaces() {
    setLoading(true);
    try {
      const res = await fetch("/api/workspaces?includeArchived=true", {
        headers: { "X-Solvia-Demo": "true" },
        credentials: "include",
      });
      if (res.ok) {
        const data = (await res.json()) as { workspaces: ServerWorkspace[] };
        setWorkspaces(data.workspaces);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadWorkspaces();
  }, []);

  async function handleSwitch(ws: ServerWorkspace) {
    setBusyId(ws.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/workspaces/active", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-Solvia-Demo": "true",
        },
        credentials: "include",
        body: JSON.stringify({ workspaceId: ws.id }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error || "Could not switch workspace.");
        return;
      }
      switchWorkspace(ws.id);
      setNotice(`Switched active workspace to "${ws.name}".`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleArchiveToggle(ws: ServerWorkspace) {
    setBusyId(ws.id);
    setError(null);
    setNotice(null);
    const endpoint =
      ws.status === "archived"
        ? `/api/workspaces/${ws.id}/restore`
        : `/api/workspaces/${ws.id}/archive`;
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "X-Solvia-Demo": "true" },
        credentials: "include",
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(body.error || "Operation failed.");
        return;
      }
      setNotice(
        ws.status === "archived"
          ? `Restored workspace "${ws.name}".`
          : `Archived workspace "${ws.name}".`
      );
      await loadWorkspaces();
    } finally {
      setBusyId(null);
    }
  }

  const activeList = workspaces.filter((w) => w.status !== "archived");
  const archivedList = workspaces.filter((w) => w.status === "archived");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0f294a]">
            Workspaces
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage your default Personal Desk and multiple isolated Business workspaces.
          </p>
        </div>
        <Link to="/app/workspaces/create">
          <Button>
            <Plus className="h-4 w-4" />
            New Business Workspace
          </Button>
        </Link>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-xs text-rose-700">
          {error}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Active Workspaces ({activeList.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {loading ? (
            <p className="text-xs text-slate-500">Loading workspaces from Cloudflare D1...</p>
          ) : (
            activeList.map((ws) => {
              const isCurrent = ws.id === activeWorkspace.id;
              return (
                <div
                  key={ws.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4 sm:flex-row sm:items-center"
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                        ws.type === "business"
                          ? "bg-[#0f294a] text-white"
                          : "bg-blue-50 text-[#0f294a]"
                      }`}
                    >
                      {ws.type === "business" ? (
                        <Briefcase className="h-5 w-5" />
                      ) : (
                        <User className="h-5 w-5" />
                      )}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-slate-900">{ws.name}</h3>
                        <Badge variant={ws.type === "business" ? "navy" : "info"}>
                          {ws.type}
                        </Badge>
                        <Badge variant="default" className="capitalize">
                          {ws.role}
                        </Badge>
                        {isCurrent && <Badge variant="success">Active</Badge>}
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {ws.businessCategory ? `${ws.businessCategory} · ` : ""}
                        {ws.countryCode} · {ws.currency}
                        {ws.description ? ` — ${ws.description}` : ""}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!isCurrent && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyId === ws.id}
                        onClick={() => handleSwitch(ws)}
                      >
                        Switch
                      </Button>
                    )}
                    <Link to={`/app/workspaces/${ws.id}/settings`}>
                      <Button size="sm" variant="outline">
                        <Settings className="h-3.5 w-3.5" />
                        Settings
                      </Button>
                    </Link>
                    {ws.type === "business" && ws.role === "owner" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busyId === ws.id}
                        onClick={() => handleArchiveToggle(ws)}
                      >
                        <Archive className="h-3.5 w-3.5 text-slate-500" />
                        Archive
                      </Button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {archivedList.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">
              Archived Workspaces ({archivedList.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {archivedList.map((ws) => (
              <div
                key={ws.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/40 p-4"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-600">{ws.name}</h3>
                    <Badge variant="warning">Archived</Badge>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {ws.businessCategory || "Business"} · {ws.currency}
                  </p>
                </div>
                {ws.role === "owner" && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyId === ws.id}
                    onClick={() => handleArchiveToggle(ws)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Restore
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
