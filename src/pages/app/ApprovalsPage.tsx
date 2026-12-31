import React, { useCallback, useEffect, useState } from "react";
import { Check, ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/features/workspaces/workspace-context";
import { autoReq } from "@/lib/automation/api";
import { cn } from "@/lib/utilities/cn";

interface ApprovalRow {
  id: string;
  title: string;
  actionType: string;
  status: string;
  createdAt: string;
  proposedAction?: Record<string, unknown>;
}

export default function ApprovalsPage() {
  const { activeWorkspace } = useWorkspace();
  const wsId = activeWorkspace?.id ?? "";
  const [filter, setFilter] = useState("pending");
  const [items, setItems] = useState<ApprovalRow[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!wsId) return;
    const res = await autoReq<{ approvals: ApprovalRow[] }>(wsId, `/approvals?status=${filter}`);
    setItems(res.approvals);
  }, [wsId, filter]);

  useEffect(() => {
    void load();
  }, [load]);

  async function decide(id: string, action: "approve" | "reject") {
    if (!wsId) return;
    try {
      await autoReq(wsId, `/approvals/${id}/${action}`, { method: "POST" });
      setMsg(action === "approve" ? "Action approved and recorded." : "Proposal rejected.");
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not update approval.");
    }
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#101014] px-3 py-1 text-[11px] font-semibold text-[#B6F184]">
          <ShieldCheck className="h-3 w-3" /> Approval Center
        </span>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-[#101014] sm:text-3xl">Pending Approvals</h1>
        <p className="mt-1 text-sm text-[#777780]">Consequential AI and automation actions never execute without your explicit approval.</p>
      </header>

      {msg && (
        <div className="rounded-2xl border border-[#B6F184] bg-[#B6F184]/20 px-4 py-3 text-xs font-medium text-[#101014]">
          {msg}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {["pending", "approved", "rejected", "expired", "all"].map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={cn(
              "cursor-pointer rounded-full px-4 py-2 text-xs font-semibold capitalize",
              filter === f ? "bg-[#101014] text-[#B6F184]" : "border border-[#E8E8E3] bg-white text-[#4b4b55]"
            )}
          >
            {f}
          </button>
        ))}
      </div>

      {items.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[#E8E8E3] bg-white p-10 text-center text-sm text-[#777780]">
          No {filter === "all" ? "" : filter} approvals right now.
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((a) => (
            <div key={a.id} className="flex flex-col gap-3 rounded-3xl border border-[#E8E8E3] bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-[#101014]">{a.title}</p>
                <p className="mt-0.5 text-xs text-[#777780]">{a.actionType} · {a.status}</p>
              </div>
              {a.status === "pending" && (
                <div className="flex gap-2">
                  <Button size="sm" variant="accent" onClick={() => decide(a.id, "approve")}>
                    <Check className="h-3.5 w-3.5" /> Approve
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => decide(a.id, "reject")}>
                    <X className="h-3.5 w-3.5" /> Reject
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
