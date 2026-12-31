import React, { useCallback, useEffect, useState } from "react";
import { ArrowDown, Pause, Play, Plus, Trash2, Workflow, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/features/workspaces/workspace-context";
import { autoReq } from "@/lib/automation/api";
import {
  ACTION_REGISTRY,
  ACTION_TYPES,
  ALLOWLISTED_CONDITION_FIELDS,
  AUTOMATION_TEMPLATES,
  CONDITION_OPERATORS,
  TRIGGER_LABELS,
  TRIGGER_TYPES,
  type ActionType,
  type AutomationTemplate,
  type ConditionOperator,
  type TriggerType,
} from "@/lib/automation/constants";
import { cn } from "@/lib/utilities/cn";

interface WorkflowRow {
  id: string;
  name: string;
  description: string | null;
  triggerType: TriggerType;
  status: "draft" | "active" | "paused" | "disabled";
  conditionConfig?: { logic: "AND" | "OR"; conditions: Array<{ field: string; operator: ConditionOperator; value?: string }> };
  actions?: Array<{ type: ActionType; title?: string }>;
}

export default function AutomationsPage({ initialTab = "list" }: { initialTab?: "list" | "builder" | "templates" }) {
  const { activeWorkspace } = useWorkspace();
  const wsId = activeWorkspace?.id ?? "";
  const [tab, setTab] = useState(initialTab);
  const [workflows, setWorkflows] = useState<WorkflowRow[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  // Visual Builder State: TRIGGER -> CONDITIONS -> ACTIONS
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [triggerType, setTriggerType] = useState<TriggerType>("business.low_stock");
  const [logic, setLogic] = useState<"AND" | "OR">("AND");
  const [condField, setCondField] = useState<string>("isActive");
  const [condOp, setCondOp] = useState<ConditionOperator>("equals");
  const [condVal, setCondVal] = useState<string>("true");
  const [useCond, setUseCond] = useState(false);
  const [actionType, setActionType] = useState<ActionType>("general.notify");
  const [actionTitle, setActionTitle] = useState("");

  const load = useCallback(async () => {
    if (!wsId) return;
    const res = await autoReq<{ workflows: WorkflowRow[] }>(wsId, "/workflows");
    setWorkflows(res.workflows);
  }, [wsId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveWorkflow(status: "draft" | "active") {
    if (!wsId || !name.trim()) {
      setMsg("Please enter a workflow name.");
      return;
    }
    try {
      await autoReq(wsId, "/workflows", {
        method: "POST",
        body: {
          name: name.trim(),
          description: description.trim() || null,
          triggerType,
          conditionConfig: {
            logic,
            conditions: useCond ? [{ field: condField, operator: condOp, value: condVal }] : [],
          },
          actions: [{ type: actionType, title: actionTitle.trim() || ACTION_REGISTRY[actionType].label }],
          status,
        },
      });
      setName("");
      setDescription("");
      setActionTitle("");
      setMsg(`Workflow saved as ${status}.`);
      setTab("list");
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not save workflow.");
    }
  }

  async function applyTemplate(tpl: AutomationTemplate) {
    if (!wsId) return;
    await autoReq(wsId, "/workflows", {
      method: "POST",
      body: {
        name: tpl.name,
        description: tpl.description,
        triggerType: tpl.triggerType,
        conditionConfig: tpl.conditions,
        actions: tpl.actions,
        status: "draft", // Templates never auto-activate!
      },
    });
    setMsg(`Template "${tpl.name}" added as a draft. Review and activate when ready.`);
    setTab("list");
    await load();
  }

  async function toggleStatus(wf: WorkflowRow) {
    if (!wsId) return;
    const next = wf.status === "active" ? "paused" : "active";
    await autoReq(wsId, `/workflows/${wf.id}`, { method: "PATCH", body: { status: next } });
    await load();
  }

  async function testRun(wf: WorkflowRow) {
    if (!wsId) return;
    const res = await autoReq<{ execution: { status: string }; awaitingApproval?: boolean }>(wsId, `/workflows/${wf.id}/run`, {
      method: "POST",
      body: { payload: { isActive: true, trackInventory: true, status: "pending", priority: "high", category: "utilities" } },
    });
    setMsg(
      res.awaitingApproval
        ? `Workflow "${wf.name}" ran and sent a proposal to Approval Center.`
        : `Workflow "${wf.name}" finished with status: ${res.execution.status}.`
    );
  }

  async function removeWf(id: string) {
    if (!wsId) return;
    await autoReq(wsId, `/workflows/${id}`, { method: "DELETE" });
    await load();
  }

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#101014] px-3 py-1 text-[11px] font-semibold text-[#B6F184]">
            <Zap className="h-3 w-3" /> Automation Center
          </span>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight text-[#101014] sm:text-3xl">Automations</h1>
          <p className="mt-1 text-sm text-[#777780]">
            Build safe, allowlisted workflows with Trigger → Conditions → Actions. Consequential actions always require approval.
          </p>
        </div>
        <Button variant="accent" size="sm" onClick={() => setTab("builder")}>
          <Plus className="h-4 w-4" /> New Workflow
        </Button>
      </header>

      {msg && (
        <div className="rounded-2xl border border-[#B6F184] bg-[#B6F184]/20 px-4 py-3 text-xs font-medium text-[#101014]">
          {msg}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ["list", `My Workflows (${workflows.length})`],
            ["builder", "Visual Builder"],
            ["templates", `Templates (${AUTOMATION_TEMPLATES.length})`],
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

      {tab === "list" && (
        <div className="space-y-3">
          {workflows.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-[#E8E8E3] bg-white p-10 text-center">
              <Workflow className="mx-auto h-6 w-6 text-[#101014]" />
              <p className="mt-3 text-sm font-semibold text-[#101014]">No workflows yet</p>
              <p className="mt-1 text-xs text-[#777780]">Create one in the Visual Builder or start from a template.</p>
            </div>
          ) : (
            workflows.map((wf) => (
              <div key={wf.id} className="flex flex-col gap-3 rounded-3xl border border-[#E8E8E3] bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold text-[#101014]">{wf.name}</h2>
                    <span className={cn(
                      "rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase",
                      wf.status === "active" ? "bg-[#B6F184] text-[#101014]" : "bg-[#F1F1EC] text-[#4b4b55]"
                    )}>
                      {wf.status}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#777780]">
                    When: <span className="font-medium text-[#101014]">{TRIGGER_LABELS[wf.triggerType]?.label ?? wf.triggerType}</span>
                    {wf.description ? ` · ${wf.description}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => testRun(wf)}>Test Run</Button>
                  <Button size="sm" variant="outline" onClick={() => toggleStatus(wf)}>
                    {wf.status === "active" ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {wf.status === "active" ? "Pause" : "Activate"}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => removeWf(wf.id)} aria-label="Delete workflow">
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === "builder" && (
        <div className="mx-auto max-w-2xl space-y-4">
          <div className="rounded-3xl border border-[#E8E8E3] bg-white p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[#101014]">Workflow details</h2>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Workflow name (e.g. Low-stock alert)" className="h-10 w-full rounded-xl border border-[#E8E8E3] px-3 text-sm" />
            <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short description (optional)" className="h-10 w-full rounded-xl border border-[#E8E8E3] px-3 text-sm" />
          </div>

          <div className="rounded-3xl border border-[#101014] bg-[#101014] p-5 text-white">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#B6F184]">1. Trigger (When)</p>
            <select value={triggerType} onChange={(e) => setTriggerType(e.target.value as TriggerType)} className="mt-2 h-10 w-full rounded-xl bg-[#1B1B22] px-3 text-sm text-white">
              {TRIGGER_TYPES.map((t) => (
                <option key={t} value={t}>{TRIGGER_LABELS[t].group} — {TRIGGER_LABELS[t].label}</option>
              ))}
            </select>
          </div>

          <ArrowDown className="mx-auto h-5 w-5 text-[#777780]" />

          <div className="rounded-3xl border border-[#E8E8E3] bg-white p-5 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#777780]">2. Conditions (Optional)</p>
              <label className="flex items-center gap-2 text-xs font-medium">
                <input type="checkbox" checked={useCond} onChange={(e) => setUseCond(e.target.checked)} /> Enable condition
              </label>
            </div>
            {useCond && (
              <div className="grid gap-2 sm:grid-cols-4">
                <select value={logic} onChange={(e) => setLogic(e.target.value as "AND" | "OR")} className="h-9 rounded-xl border border-[#E8E8E3] px-2 text-xs">
                  <option value="AND">AND</option>
                  <option value="OR">OR</option>
                </select>
                <select value={condField} onChange={(e) => setCondField(e.target.value)} className="h-9 rounded-xl border border-[#E8E8E3] px-2 text-xs">
                  {ALLOWLISTED_CONDITION_FIELDS.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
                <select value={condOp} onChange={(e) => setCondOp(e.target.value as ConditionOperator)} className="h-9 rounded-xl border border-[#E8E8E3] px-2 text-xs">
                  {CONDITION_OPERATORS.map((op) => <option key={op} value={op}>{op}</option>)}
                </select>
                <input value={condVal} onChange={(e) => setCondVal(e.target.value)} placeholder="value" className="h-9 rounded-xl border border-[#E8E8E3] px-2 text-xs" />
              </div>
            )}
          </div>

          <ArrowDown className="mx-auto h-5 w-5 text-[#777780]" />

          <div className="rounded-3xl border border-[#B6F184] bg-[#B6F184]/15 p-5 space-y-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#101014]">3. Action (Then)</p>
            <select value={actionType} onChange={(e) => setActionType(e.target.value as ActionType)} className="h-10 w-full rounded-xl border border-[#E8E8E3] bg-white px-3 text-sm">
              {ACTION_TYPES.map((a) => (
                <option key={a} value={a}>
                  {ACTION_REGISTRY[a].label} {ACTION_REGISTRY[a].requiresApproval ? "(requires approval)" : ""}
                </option>
              ))}
            </select>
            <input value={actionTitle} onChange={(e) => setActionTitle(e.target.value)} placeholder="Action label / notification title" className="h-10 w-full rounded-xl border border-[#E8E8E3] bg-white px-3 text-sm" />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => saveWorkflow("draft")}>Save Draft</Button>
            <Button variant="accent" onClick={() => saveWorkflow("active")}>Activate Workflow</Button>
          </div>
        </div>
      )}

      {tab === "templates" && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {AUTOMATION_TEMPLATES.map((tpl) => (
            <div key={tpl.id} className="flex flex-col justify-between rounded-3xl border border-[#E8E8E3] bg-white p-5">
              <div>
                <span className="rounded-full bg-[#F1F1EC] px-2.5 py-0.5 text-[10px] font-semibold uppercase text-[#4b4b55]">
                  {tpl.category}
                </span>
                <h3 className="mt-2.5 text-sm font-semibold text-[#101014]">{tpl.name}</h3>
                <p className="mt-1 text-xs text-[#777780]">{tpl.description}</p>
              </div>
              <Button size="sm" variant="outline" className="mt-4 w-full" onClick={() => applyTemplate(tpl)}>
                Add as Draft
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
