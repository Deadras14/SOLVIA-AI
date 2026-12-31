import React, { useState } from "react";
import { CalendarCheck, Check, Plus, RefreshCw, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorBlock, Field, LoadingBlock, MiniEmpty, Modal, SectionCard } from "@/features/personal/ui";
import { BusinessLayout } from "@/features/business/BusinessLayout";
import { useBusiness } from "@/features/business/context";
import { useBusinessData } from "@/features/business/use-business";
import { BusinessNotice, type BusinessFlash } from "@/features/business/BusinessNotice";
import { inputClass, selectClass } from "@/features/business/form-ui";
import { bizMoney, useBizT } from "@/lib/business/i18n";
import { businessErrorMessage, listCustomers } from "@/lib/business/api";
import {
  createCustomerFollowup,
  deleteCustomerFollowup,
  getCustomerSegments,
  listCustomerFollowups,
  updateCustomerFollowup,
} from "@/lib/business/phase6-api";
import { FOLLOWUP_PRIORITIES, FOLLOWUP_PURPOSES, type FollowupPriority, type FollowupPurpose } from "@/lib/business/phase6-constants";
import { cn } from "@/lib/utilities/cn";

export default function BusinessCustomerSegmentsPage({ initialTab = "segments" }: { initialTab?: "segments" | "follow-ups" }) {
  const { activeWorkspaceId } = useBusiness();
  const { language } = useBizT();
  const [tab, setTab] = useState<"segments" | "follow-ups">(initialTab);
  const [flash, setFlash] = useState<BusinessFlash | null>(null);
  const [open, setOpen] = useState(false);

  const [customerId, setCustomerId] = useState("");
  const [title, setTitle] = useState("");
  const [purpose, setPurpose] = useState<FollowupPurpose>("general");
  const [dueDate, setDueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [priority, setPriority] = useState<FollowupPriority>("medium");

  const segReq = useBusinessData((ws) => getCustomerSegments(ws), []);
  const fuReq = useBusinessData((ws) => listCustomerFollowups(ws), []);
  const custReq = useBusinessData((ws) => listCustomers(ws), []);

  const segments = segReq.data?.segments ?? {};
  const rules = segReq.data?.rules ?? {};
  const followups = fuReq.data?.followups ?? [];
  const customers = custReq.data?.customers ?? [];

  async function submitFollowup(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspaceId) return;
    try {
      await createCustomerFollowup(activeWorkspaceId, {
        customerId,
        title: title.trim(),
        purpose,
        dueDate,
        priority,
      });
      setFlash({ tone: "success", text: "Follow-up reminder created. SOLVIA never contacts customers automatically." });
      setOpen(false);
      setTitle("");
      fuReq.reload();
    } catch (err) {
      setFlash({ tone: "danger", text: businessErrorMessage(err) });
    }
  }

  async function completeFollowup(id: string) {
    if (!activeWorkspaceId) return;
    await updateCustomerFollowup(activeWorkspaceId, id, { status: "completed" });
    fuReq.reload();
  }

  async function removeFollowup(id: string) {
    if (!activeWorkspaceId) return;
    await deleteCustomerFollowup(activeWorkspaceId, id);
    fuReq.reload();
  }

  return (
    <BusinessLayout
      page="customers"
      title="CRM Segments & Follow-ups"
      subtitle="Rule-based customer segments and manual follow-up reminders from recorded transaction history."
      actions={
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => { segReq.reload(); fuReq.reload(); }}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          <Button variant="accent" size="sm" onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" /> Add Follow-up
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        <BusinessNotice flash={flash} onDismiss={() => setFlash(null)} />
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setTab("segments")}
            className={cn(
              "cursor-pointer rounded-full px-4 py-2 text-xs font-semibold",
              tab === "segments" ? "bg-[#101014] text-[#B6F184]" : "border border-[#E8E8E3] bg-white text-[#4b4b55]"
            )}
          >
            Customer Segments
          </button>
          <button
            type="button"
            onClick={() => setTab("follow-ups")}
            className={cn(
              "cursor-pointer rounded-full px-4 py-2 text-xs font-semibold",
              tab === "follow-ups" ? "bg-[#101014] text-[#B6F184]" : "border border-[#E8E8E3] bg-white text-[#4b4b55]"
            )}
          >
            Follow-ups ({followups.filter((f) => f.status === "pending").length})
          </button>
        </div>

        {tab === "segments" ? (
          segReq.loading ? (
            <LoadingBlock label="Computing customer segments…" />
          ) : segReq.error ? (
            <ErrorBlock message={segReq.error} onRetry={segReq.reload} />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {(["new", "returning", "frequent", "inactive", "high_value"] as const).map((key) => {
                const list = segments[key] ?? [];
                return (
                  <SectionCard key={key} title={`${key.replace("_", " ").toUpperCase()} (${list.length})`} description={rules[key]}>
                    {list.length === 0 ? (
                      <MiniEmpty icon={<Users className="h-4 w-4" />} title="No customers in this segment yet" />
                    ) : (
                      <ul className="divide-y divide-[#E8E8E3] text-xs">
                        {list.slice(0, 8).map((c) => (
                          <li key={c.id} className="flex items-center justify-between py-2">
                            <div>
                              <p className="font-semibold text-[#101014]">{c.name}</p>
                              <p className="text-[#777780]">{c.count} order(s) {c.lastDate ? `· last ${c.lastDate}` : ""}</p>
                            </div>
                            <span className="font-semibold tabular-nums">{bizMoney(c.totalMinor, language)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </SectionCard>
                );
              })}
            </div>
          )
        ) : (
          <SectionCard title="Customer follow-up reminders" description="Track manual outreach. No messages are sent automatically.">
            {fuReq.loading ? (
              <LoadingBlock label="Loading follow-ups…" />
            ) : followups.length === 0 ? (
              <MiniEmpty
                icon={<CalendarCheck className="h-4 w-4" />}
                title="No follow-ups scheduled"
                description="Create a follow-up reminder to check in on a customer."
                action={<Button size="sm" onClick={() => setOpen(true)}>Add Follow-up</Button>}
              />
            ) : (
              <div className="divide-y divide-[#E8E8E3]">
                {followups.map((f) => (
                  <div key={f.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className={cn("text-sm font-semibold", f.status === "completed" ? "line-through text-[#777780]" : "text-[#101014]")}>
                        {f.title}
                      </p>
                      <p className="text-xs text-[#777780]">
                        {f.customerName} · Due {f.dueDate} · {f.purpose.replace("_", " ")} · {f.priority}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {f.status === "pending" && (
                        <Button size="sm" variant="outline" onClick={() => completeFollowup(f.id)}>
                          <Check className="h-3.5 w-3.5" /> Complete
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => removeFollowup(f.id)} aria-label="Delete follow-up">
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        )}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Create customer follow-up">
        <form onSubmit={submitFollowup} className="space-y-4">
          <Field label="Customer">
            <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className={selectClass} required>
              <option value="">Select customer…</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Title">
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Check satisfaction on last order" className={inputClass} required />
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Purpose">
              <select value={purpose} onChange={(e) => setPurpose(e.target.value as FollowupPurpose)} className={selectClass}>
                {FOLLOWUP_PURPOSES.map((p) => <option key={p} value={p}>{p.replace("_", " ")}</option>)}
              </select>
            </Field>
            <Field label="Due date">
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputClass} required />
            </Field>
            <Field label="Priority">
              <select value={priority} onChange={(e) => setPriority(e.target.value as FollowupPriority)} className={selectClass}>
                {FOLLOWUP_PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit">Save follow-up</Button>
          </div>
        </form>
      </Modal>
    </BusinessLayout>
  );
}
