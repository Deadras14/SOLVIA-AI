import React, { useState } from "react";
import { Check, ClipboardList, Edit3, Eye, ShieldCheck, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { StructuredAIOutput } from "@/lib/ai/ai-validation";

export function StructuredResponseCard({
  structured,
}: {
  structured: StructuredAIOutput;
}) {
  const [status, setStatus] = useState<"pending" | "reviewed" | "cancelled">("pending");
  const [editing, setEditing] = useState(false);

  const initialItems =
    structured.plan?.steps ||
    structured.checklist?.items ||
    (Array.isArray(structured.action_proposal?.payload?.steps)
      ? (structured.action_proposal?.payload?.steps as string[])
      : []);

  const [items, setItems] = useState<string[]>(initialItems);

  if (
    structured.response_type !== "plan" &&
    structured.response_type !== "checklist" &&
    structured.response_type !== "action_proposal"
  ) {
    return null;
  }

  const label =
    structured.response_type === "plan"
      ? "PROPOSED PLAN"
      : structured.response_type === "checklist"
      ? "PROPOSED CHECKLIST"
      : "ACTION PROPOSAL";

  const title =
    structured.plan?.title ||
    structured.checklist?.title ||
    structured.action_proposal?.summary ||
    label;

  const subtitle =
    structured.plan?.goal ||
    structured.checklist?.description ||
    "Review or customize before using. Not automatically saved to records in Phase 2.";

  return (
    <div className="mt-3 rounded-2xl border border-blue-200/90 bg-slate-50/90 p-4 text-xs shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-[#0f294a]">
          <ClipboardList className="h-4 w-4 text-blue-600" />
          {label}
        </span>
        {status === "reviewed" && <Badge variant="success">Reviewed (Draft Only)</Badge>}
        {status === "cancelled" && <Badge variant="default">Cancelled</Badge>}
        {status === "pending" && (
          <Badge variant="info">
            <ShieldCheck className="h-3 w-3" />
            Not Saved Automatically
          </Badge>
        )}
      </div>

      <h4 className="mt-2 text-sm font-semibold text-slate-900">{title}</h4>
      <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
      {structured.plan?.estimated_duration && (
        <p className="mt-1 text-[11px] font-medium text-blue-700">
          Estimated time: {structured.plan.estimated_duration}
        </p>
      )}

      {status !== "cancelled" && items.length > 0 && (
        <ol className="mt-3 space-y-2">
          {items.map((step, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white text-[11px] font-bold text-[#0f294a] ring-1 ring-slate-200">
                {idx + 1}
              </span>
              {editing ? (
                <Input
                  value={step}
                  onChange={(e) => {
                    const next = [...items];
                    next[idx] = e.target.value;
                    setItems(next);
                  }}
                  className="h-8 text-xs"
                />
              ) : (
                <span className="pt-0.5 text-xs text-slate-800">{step}</span>
              )}
            </li>
          ))}
        </ol>
      )}

      {status !== "cancelled" && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-3">
          <Button
            size="sm"
            variant={status === "reviewed" ? "secondary" : "primary"}
            onClick={() => {
              setEditing(false);
              setStatus("reviewed");
            }}
          >
            {status === "reviewed" ? (
              <>
                <Check className="h-3.5 w-3.5" />
                Reviewed
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5" />
                Review
              </>
            )}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setEditing((v) => !v)}>
            <Edit3 className="h-3.5 w-3.5" />
            {editing ? "Done Editing" : "Edit"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setStatus("cancelled")}>
            <X className="h-3.5 w-3.5" />
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
}
