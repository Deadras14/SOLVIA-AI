import React, { useState } from "react";
import { Calculator, Info, Lightbulb, Send, ShieldCheck, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorBlock, LoadingBlock, MiniEmpty, SectionCard } from "@/features/personal/ui";
import { BusinessLayout } from "@/features/business/BusinessLayout";
import { useBusiness } from "@/features/business/context";
import { useBusinessData } from "@/features/business/use-business";
import { BusinessNotice, type BusinessFlash } from "@/features/business/BusinessNotice";
import { DateRangeControl, useBizRange } from "@/features/business/DateRangeControl";
import { ProposalCard } from "@/features/business/ProposalCard";
import { inputClass, selectClass, textareaClass } from "@/features/business/form-ui";
import { bizMoney, useBizT } from "@/lib/business/i18n";
import {
  askAssistant,
  businessErrorMessage,
  listProposals,
  proposeAction,
  type BusinessAssistantAnswer,
} from "@/lib/business/api";
import { cn } from "@/lib/utilities/cn";

type AiLang = "auto" | "en" | "fil" | "taglish";

const QUESTION_PROMPTS = [
  "How much did my business record in sales this month?",
  "What were my biggest expense categories?",
  "Which products generated the most recorded revenue?",
  "Compare this month with last month.",
  "Summarize my business performance.",
  "Which customers have not made a recent purchase?",
  "Create a summary of this week's transactions.",
];

const DRAFT_PROMPTS = [
  "I sold 8 drinks for 85 pesos each",
  "Add expense: electricity bill 3200 pesos",
  "Add customer Maria Santos",
  "Add product Iced Coffee 120 pesos",
];

export default function BusinessAiInsightsPage() {
  const { activeWorkspace, activeWorkspaceId } = useBusiness();
  const { language, bt } = useBizT();
  const range = useBizRange("this_month", { allowAll: false });

  const [mode, setMode] = useState<"ask" | "draft">("ask");
  const [aiLang, setAiLang] = useState<AiLang>("auto");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<BusinessFlash | null>(null);
  const [answer, setAnswer] = useState<BusinessAssistantAnswer | null>(null);
  const [clarification, setClarification] = useState<string | null>(null);

  const canApprove = activeWorkspace?.role === "owner" || activeWorkspace?.role === "admin";
  const proposals = useBusinessData((ws) => listProposals(ws, "all"), []);

  async function submit(message: string) {
    const msg = message.trim();
    if (!activeWorkspaceId || !msg || busy) return;
    setBusy(true);
    setError(null);
    setClarification(null);
    try {
      if (mode === "ask") {
        const res = await askAssistant(activeWorkspaceId, {
          question: msg,
          language: aiLang,
          preset: range.applied.preset,
          from: range.applied.preset === "custom" ? range.applied.from : undefined,
          to: range.applied.preset === "custom" ? range.applied.to : undefined,
        });
        setAnswer(res.answer);
      } else {
        const res = await proposeAction(activeWorkspaceId, { message: msg, language: aiLang });
        if (res.proposal) {
          setFlash({ tone: "info", text: bt("Draft created below. Nothing is saved until you approve it.") });
          setText("");
          proposals.reload();
        } else {
          setClarification(res.clarification ?? bt("I could not turn that into a draft. Please add more detail."));
        }
      }
    } catch (err) {
      setError(businessErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const prompts = mode === "ask" ? QUESTION_PROMPTS : DRAFT_PROMPTS;
  const list = proposals.data?.proposals ?? [];
  const pending = list.filter((p) => p.status === "pending");
  const resolved = list.filter((p) => p.status !== "pending").slice(0, 5);

  return (
    <BusinessLayout
      page="ai"
      title={bt("AI Business Assistant")}
      subtitle={bt("Ask questions answered from your recorded business data, or draft records that need your approval.")}
    >
      <div className="space-y-6">
        <BusinessNotice flash={flash} onDismiss={() => setFlash(null)} />

        <div className="flex items-start gap-2.5 rounded-2xl border border-[#E8E8E3] bg-[#FAFAF7] px-4 py-3 text-xs text-[#4b4b55]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#101014]" />
          <p>
            {bt(
              "Answers use only records in this business workspace. The assistant never saves anything on its own, does not give tax or legal conclusions, and does not claim BIR compliance."
            )}
          </p>
        </div>

        <SectionCard title={mode === "ask" ? bt("Ask about your business") : bt("Draft a record")}>
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5" role="tablist">
              {(["ask", "draft"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => setMode(m)}
                  className={cn(
                    "cursor-pointer rounded-full px-4 py-2 text-xs font-semibold transition-colors",
                    mode === m
                      ? "bg-[#101014] text-[#B6F184]"
                      : "border border-[#E8E8E3] bg-white text-[#4b4b55] hover:bg-[#FAFAF7]"
                  )}
                >
                  {m === "ask" ? bt("Ask a question") : bt("Draft an action")}
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              {mode === "ask" && <DateRangeControl range={range} compact />}
              <select
                value={aiLang}
                onChange={(e) => setAiLang(e.target.value as AiLang)}
                aria-label={bt("Response language")}
                className={cn(selectClass, "sm:w-44")}
              >
                <option value="auto">{bt("Auto-detect language")}</option>
                <option value="en">English</option>
                <option value="fil">Filipino</option>
                <option value="taglish">Taglish</option>
              </select>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit(text);
              }}
              className="flex flex-col gap-2 sm:flex-row"
            >
              {mode === "ask" ? (
                <input
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={bt("e.g. How much did I record in sales this month?")}
                  className={inputClass}
                  maxLength={1000}
                />
              ) : (
                <textarea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={bt("e.g. I sold 8 drinks for 85 pesos each")}
                  className={cn(textareaClass, "min-h-[44px]")}
                  rows={2}
                  maxLength={1000}
                />
              )}
              <Button type="submit" disabled={busy || text.trim().length < 2}>
                <Send className="h-4 w-4" />
                {busy ? bt("Working…") : mode === "ask" ? bt("Ask") : bt("Create draft")}
              </Button>
            </form>

            <div className="flex flex-wrap gap-2">
              {prompts.map((p) => (
                <button
                  key={p}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setText(p);
                    void submit(p);
                  }}
                  className="cursor-pointer rounded-full border border-[#E8E8E3] bg-white px-3 py-1.5 text-[11px] font-medium text-[#4b4b55] transition-colors hover:bg-[#FAFAF7] hover:text-[#101014] disabled:opacity-50"
                >
                  {bt(p)}
                </button>
              ))}
            </div>
          </div>
        </SectionCard>

        {error && <ErrorBlock message={error} />}
        {clarification && (
          <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {clarification}
          </div>
        )}
        {busy && mode === "ask" && <LoadingBlock label={bt("Reading your recorded data…")} />}

        {answer && mode === "ask" && !busy && (
          <SectionCard
            title={bt("Answer")}
            description={`${bt("Date range used")}: ${answer.dateRange.from} → ${answer.dateRange.to} (${answer.dateRange.timezone})`}
            action={
              <span
                className={cn(
                  "inline-flex rounded-full border px-2.5 py-1 text-[10px] font-semibold",
                  answer.isDemo
                    ? "border-amber-200 bg-amber-50 text-amber-900"
                    : "border-[#B6F184] bg-[#B6F184]/25 text-[#101014]"
                )}
              >
                {answer.isDemo ? bt("DEMO · rule-based, not live AI") : bt("LIVE AI")} · {answer.model}
              </span>
            }
          >
            <div className="space-y-4 text-sm">
              <p className="whitespace-pre-line leading-relaxed text-[#101014]">{answer.answer}</p>
              {answer.fallbackReason && (
                <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">{answer.fallbackReason}</p>
              )}
              {answer.facts.length > 0 && (
                <div>
                  <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#777780]">
                    <Info className="h-3.5 w-3.5" /> {bt("Recorded facts")}
                  </p>
                  <ul className="list-disc space-y-1 pl-5 text-[#101014]">
                    {answer.facts.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                </div>
              )}
              {answer.calculations.length > 0 && (
                <div>
                  <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#777780]">
                    <Calculator className="h-3.5 w-3.5" /> {bt("How it was calculated")}
                  </p>
                  <ul className="space-y-1 text-xs text-[#4b4b55]">
                    {answer.calculations.map((c, i) => (
                      <li key={i}>
                        <span className="font-semibold text-[#101014]">{c.label}:</span> {c.formula}
                        {typeof c.valueMinor === "number" ? ` = ${bizMoney(c.valueMinor, language)}` : ""}
                        {typeof c.valueNumber === "number" ? ` = ${c.valueNumber}` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {answer.suggestions.length > 0 && (
                <div>
                  <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#777780]">
                    <Lightbulb className="h-3.5 w-3.5" /> {bt("Suggestions (not recorded facts)")}
                  </p>
                  <ul className="list-disc space-y-1 pl-5 text-[#4b4b55]">
                    {answer.suggestions.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}
              {answer.disclaimers.map((d, i) => (
                <p key={i} className="text-[11px] text-[#777780]">
                  {d}
                </p>
              ))}
            </div>
          </SectionCard>
        )}

        <SectionCard
          title={bt("Drafts awaiting approval")}
          description={bt("Nothing here is saved to your records until an owner or admin approves it.")}
        >
          {proposals.loading ? (
            <LoadingBlock label={bt("Loading drafts…")} />
          ) : proposals.error ? (
            <ErrorBlock message={proposals.error} onRetry={proposals.reload} />
          ) : pending.length === 0 ? (
            <MiniEmpty
              icon={<Sparkles className="h-4 w-4" />}
              title={bt("No pending drafts")}
              description={bt("Use “Draft an action” above to prepare a transaction, expense, customer or product.")}
            />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {pending.map((p) => (
                <ProposalCard
                  key={p.id}
                  workspaceId={activeWorkspaceId ?? ""}
                  proposal={p}
                  canApprove={canApprove}
                  onChanged={(f) => {
                    setFlash(f);
                    proposals.reload();
                  }}
                />
              ))}
            </div>
          )}
          {resolved.length > 0 && (
            <div className="mt-5 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#777780]">{bt("Recently resolved")}</p>
              <div className="grid gap-3 md:grid-cols-2">
                {resolved.map((p) => (
                  <ProposalCard
                    key={p.id}
                    workspaceId={activeWorkspaceId ?? ""}
                    proposal={p}
                    canApprove={false}
                    onChanged={() => proposals.reload()}
                  />
                ))}
              </div>
            </div>
          )}
        </SectionCard>
      </div>
    </BusinessLayout>
  );
}
