import React, { useCallback, useEffect, useState } from "react";
import { Activity, Bell, CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/features/workspaces/workspace-context";
import { autoReq } from "@/lib/automation/api";
import { cn } from "@/lib/utilities/cn";

interface ExecRow {
  id: string;
  workflowName: string;
  triggerType: string;
  status: string;
  errorMessage: string | null;
  createdAt: string;
}

interface NotifRow {
  id: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export default function ActivityCenterPage({ mode = "activity" }: { mode?: "activity" | "settings" }) {
  const { activeWorkspace } = useWorkspace();
  const wsId = activeWorkspace?.id ?? "";
  const [execs, setExecs] = useState<ExecRow[]>([]);
  const [notifs, setNotifs] = useState<NotifRow[]>([]);
  const [statusFilter, setStatusFilter] = useState("all");

  const load = useCallback(async () => {
    if (!wsId) return;
    const [e, n] = await Promise.all([
      autoReq<{ executions: ExecRow[] }>(wsId, `/executions?status=${statusFilter}`),
      autoReq<{ notifications: NotifRow[] }>(wsId, "/notifications"),
    ]);
    setExecs(e.executions);
    setNotifs(n.notifications);
  }, [wsId, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  async function readAll() {
    if (!wsId) return;
    await autoReq(wsId, "/notifications/read-all", { method: "POST" });
    await load();
  }

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#101014] px-3 py-1 text-[11px] font-semibold text-[#B6F184]">
            <Activity className="h-3 w-3" /> {mode === "settings" ? "AI Settings" : "Activity & Notifications"}
          </span>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight text-[#101014] sm:text-3xl">
            {mode === "settings" ? "AI & Automation Settings" : "Automation Activity Center"}
          </h1>
          <p className="mt-1 text-sm text-[#777780]">
            Track workflow executions, approval gates, and workspace notifications. External emails/SMS stay disabled unless configured.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={readAll}>
          <CheckCheck className="h-3.5 w-3.5" /> Mark all notifications read
        </Button>
      </header>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <div className="flex flex-wrap gap-1.5">
            {["all", "completed", "awaiting_approval", "skipped", "failed", "cancelled"].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatusFilter(s)}
                className={cn(
                  "cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold capitalize",
                  statusFilter === s ? "bg-[#101014] text-[#B6F184]" : "border border-[#E8E8E3] bg-white text-[#4b4b55]"
                )}
              >
                {s.replace("_", " ")}
              </button>
            ))}
          </div>
          <div className="rounded-3xl border border-[#E8E8E3] bg-white p-5">
            {execs.length === 0 ? (
              <p className="text-sm text-[#777780]">No workflow executions recorded yet.</p>
            ) : (
              <div className="divide-y divide-[#E8E8E3] text-xs">
                {execs.map((e) => (
                  <div key={e.id} className="flex items-center justify-between gap-3 py-3">
                    <div>
                      <p className="font-semibold text-[#101014]">{e.workflowName}</p>
                      <p className="text-[#777780]">{e.triggerType} {e.errorMessage ? `· ${e.errorMessage}` : ""}</p>
                    </div>
                    <span className="rounded-full bg-[#F1F1EC] px-2.5 py-0.5 text-[10px] font-semibold uppercase text-[#4b4b55]">
                      {e.status.replace("_", " ")}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <aside className="rounded-3xl border border-[#E8E8E3] bg-white p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[#101014]">
            <Bell className="h-4 w-4" /> In-App Notifications
          </h2>
          {notifs.length === 0 ? (
            <p className="mt-3 text-xs text-[#777780]">No notifications yet.</p>
          ) : (
            <div className="mt-3 space-y-2.5 text-xs">
              {notifs.map((n) => (
                <div key={n.id} className={cn("rounded-2xl border p-3", n.isRead ? "border-[#E8E8E3] bg-white opacity-70" : "border-[#B6F184] bg-[#B6F184]/15")}>
                  <p className="font-semibold text-[#101014]">{n.title}</p>
                  <p className="mt-0.5 text-[#4b4b55]">{n.message}</p>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
