"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  Bot,
  Check,
  Edit3,
  FlaskConical,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Select } from "@/components/ui/input";
import { useWorkspace } from "@/features/workspaces/workspace-context";
import type { ChatMessage, LanguageCode, ProposedAIAction, WorkspaceType } from "@/types/domain";
import type { AIResponse } from "@/lib/ai/ai-types";
import { formatPhp } from "@/lib/utilities/format";

const PERSONAL_PROMPTS = [
  "Help me organize my weekly tasks.",
  "Summarize this document.",
  "Help me prepare a checklist for next week.",
  "Spent 320 for groceries",
  "Add task Pay water bill on Monday",
];

const BUSINESS_PROMPTS = [
  "I sold 8 drinks for 85 pesos each.",
  "Spent 450 for ice and cups",
  "Nabenta ko 6 iced coffee at 95 each",
  "Check what I should prioritize in inventory.",
];

function ProposedActionCard({
  message,
  onConfirm,
  onCancel,
}: {
  message: ChatMessage;
  onConfirm: (edited?: ProposedAIAction) => void;
  onCancel: () => void;
}) {
  const action = message.proposedAction;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<ProposedAIAction | undefined>(action);

  if (!action || !draft) return null;

  const isDone = message.actionStatus === "confirmed";
  const isCancelled = message.actionStatus === "cancelled";

  return (
    <div className="mt-3 rounded-xl border border-blue-200 bg-white p-4 text-xs shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#0f294a]">
          <ShieldCheck className="h-4 w-4 text-blue-600" />
          Proposed Record — Confirmation Required
        </span>
        {isDone && <Badge variant="success">Confirmed &amp; Saved</Badge>}
        {isCancelled && <Badge variant="default">Cancelled</Badge>}
        {!isDone && !isCancelled && <Badge variant="warning">Awaiting Confirmation</Badge>}
      </div>

      {draft.kind === "create_business_sale" && (
        <div className="mt-3 space-y-2">
          {editing ? (
            <div className="grid gap-2 sm:grid-cols-3">
              <Input
                value={draft.product}
                onChange={(e) => setDraft({ ...draft, product: e.target.value })}
                aria-label="Product"
              />
              <Input
                type="number"
                min={1}
                value={draft.quantity}
                onChange={(e) => {
                  const qty = Number(e.target.value) || 0;
                  setDraft({
                    ...draft,
                    quantity: qty,
                    totalAmount: Number((qty * draft.unitPrice).toFixed(2)),
                  });
                }}
                aria-label="Quantity"
              />
              <Input
                type="number"
                min={0}
                step="0.01"
                value={draft.unitPrice}
                onChange={(e) => {
                  const price = Number(e.target.value) || 0;
                  setDraft({
                    ...draft,
                    unitPrice: price,
                    totalAmount: Number((draft.quantity * price).toFixed(2)),
                  });
                }}
                aria-label="Unit Price"
              />
            </div>
          ) : (
            <div className="grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-4">
              <div>
                <p className="text-[11px] text-slate-500">Product</p>
                <p className="font-semibold text-slate-900">{draft.product}</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Quantity</p>
                <p className="font-semibold text-slate-900">{draft.quantity}</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Unit Price</p>
                <p className="font-semibold text-slate-900">{formatPhp(draft.unitPrice)}</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Total Amount</p>
                <p className="font-bold text-[#0f294a]">{formatPhp(draft.totalAmount)}</p>
              </div>
            </div>
          )}
        </div>
      )}

      {draft.kind === "create_business_expense" && (
        <div className="mt-3 grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-3">
          <div>
            <p className="text-[11px] text-slate-500">Expense</p>
            <p className="font-semibold text-slate-900">{draft.description}</p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">Category</p>
            <p className="font-semibold text-slate-900">{draft.category}</p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">Amount</p>
            <p className="font-bold text-[#0f294a]">{formatPhp(draft.amount)}</p>
          </div>
        </div>
      )}

      {draft.kind === "create_personal_task" && (
        <div className="mt-3 rounded-lg bg-slate-50 p-3">
          <p className="text-[11px] text-slate-500">Task Title</p>
          <p className="font-semibold text-slate-900">{draft.title}</p>
          <p className="mt-1 text-[11px] text-slate-500">
            Priority: <span className="capitalize">{draft.priority}</span>
          </p>
        </div>
      )}

      {draft.kind === "create_personal_expense" && (
        <div className="mt-3 grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-3">
          <div>
            <p className="text-[11px] text-slate-500">Description</p>
            <p className="font-semibold text-slate-900">{draft.description}</p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">Category</p>
            <p className="font-semibold text-slate-900">{draft.category}</p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">Amount</p>
            <p className="font-bold text-[#0f294a]">{formatPhp(draft.amount)}</p>
          </div>
        </div>
      )}

      {!isDone && !isCancelled && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={() => {
              setEditing(false);
              onConfirm(draft);
            }}
          >
            <Check className="h-3.5 w-3.5" />
            Confirm &amp; Save
          </Button>
          {draft.kind === "create_business_sale" && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setEditing((v) => !v)}
            >
              <Edit3 className="h-3.5 w-3.5" />
              {editing ? "Done Editing" : "Edit"}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={onCancel}>
            <X className="h-3.5 w-3.5" />
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
}

export function AssistantPanel({
  forcedWorkspaceType,
}: {
  forcedWorkspaceType?: WorkspaceType;
}) {
  const {
    state,
    activeWorkspace,
    personalWorkspace,
    businessWorkspace,
    appendMessage,
    confirmProposedAction,
    cancelProposedAction,
    recordClientUsage,
  } = useWorkspace();

  const targetWorkspace =
    forcedWorkspaceType === "personal"
      ? personalWorkspace || activeWorkspace
      : forcedWorkspaceType === "business"
      ? businessWorkspace || activeWorkspace
      : activeWorkspace;

  const [language, setLanguage] = useState<LanguageCode>(
    targetWorkspace.preferredLanguage || "en"
  );
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const scopedMessages = state.messages.filter(
    (m) => m.workspaceId === targetWorkspace.id
  );
  const samplePrompts =
    targetWorkspace.type === "business" ? BUSINESS_PROMPTS : PERSONAL_PROMPTS;

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    setError(null);
    setInput("");
    appendMessage({
      workspaceId: targetWorkspace.id,
      role: "user",
      content: trimmed,
      language,
    });

    setSending(true);
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Solvia-Demo": "true",
        },
        body: JSON.stringify({
          workspaceId: targetWorkspace.id,
          workspaceType: targetWorkspace.type,
          language,
          message: trimmed,
        }),
      });

      const data = (await res.json()) as Partial<AIResponse> & { error?: string };
      if (!res.ok) {
        setError(data.error || "Unable to get a response.");
        return;
      }

      const ai = data as AIResponse;
      appendMessage({
        workspaceId: targetWorkspace.id,
        role: "assistant",
        content: ai.reply,
        language: ai.language,
        isDemoResponse: ai.isDemo,
        providerLabel: ai.providerLabel,
        proposedAction: ai.proposedAction,
        actionStatus: ai.proposedAction ? "pending" : undefined,
        disclaimer: ai.disclaimer,
      });

      recordClientUsage(
        ai.usage.inputTokens,
        ai.usage.outputTokens,
        ai.usage.estimatedCostUsd
      );
    } catch {
      setError("Network error while contacting the SOLVIA AI service.");
    } finally {
      setSending(false);
    }
  }

  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-blue-600" />
            {targetWorkspace.type === "business"
              ? `AI Business Assistant — ${targetWorkspace.name}`
              : `Personal AI Assistant — ${targetWorkspace.name}`}
          </CardTitle>
          <p className="mt-1 text-xs text-slate-500">
            Strictly scoped to your{" "}
            <strong className="capitalize">{targetWorkspace.type}</strong> workspace.
            Financial and task drafts require your confirmation before saving.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Select
            aria-label="Response language"
            value={language}
            onChange={(e) => setLanguage(e.target.value as LanguageCode)}
            className="h-9 w-36 text-xs"
          >
            <option value="en">English</option>
            <option value="fil">Filipino</option>
            <option value="taglish">Taglish</option>
          </Select>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="flex items-center gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-xs text-amber-950">
          <FlaskConical className="h-3.5 w-3.5 shrink-0 text-amber-700" />
          <span>
            <strong>Workers AI Adapter (Demo Mode):</strong> Simulated responses for Phase 0
            local testing. Set <code>AI_PROVIDER=&quot;workers_ai&quot;</code> in{" "}
            <code>wrangler.jsonc</code> to invoke live Cloudflare Workers AI models.
          </span>
        </div>

        {/* Sample Prompts */}
        <div className="flex flex-wrap gap-2">
          {samplePrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => sendMessage(prompt)}
              className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-[#0f294a] cursor-pointer"
            >
              {prompt}
            </button>
          ))}
        </div>

        {/* Messages */}
        <div className="max-h-[420px] space-y-3 overflow-y-auto rounded-2xl border border-slate-100 bg-slate-50/70 p-4">
          {scopedMessages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${
                msg.role === "user" ? "items-end" : "items-start"
              }`}
            >
              <div
                className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-relaxed sm:max-w-[80%] ${
                  msg.role === "user"
                    ? "bg-[#0f294a] text-white"
                    : "border border-slate-200/80 bg-white text-slate-800 shadow-2xs"
                }`}
              >
                {msg.role === "assistant" && (
                  <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                    <Bot className="h-3.5 w-3.5 text-blue-600" />
                    <span>{msg.providerLabel || "SOLVIA Assistant"}</span>
                  </div>
                )}
                <p className="whitespace-pre-line">{msg.content}</p>

                {msg.disclaimer && (
                  <div className="mt-2.5 flex items-start gap-2 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{msg.disclaimer}</span>
                  </div>
                )}

                {msg.proposedAction && (
                  <ProposedActionCard
                    message={msg}
                    onConfirm={(edited) => confirmProposedAction(msg.id, edited)}
                    onCancel={() => cancelProposedAction(msg.id)}
                  />
                )}
              </div>
            </div>
          ))}
          {sending && (
            <p className="text-xs text-slate-500">SOLVIA is preparing a response...</p>
          )}
        </div>

        {error && (
          <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </p>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="flex gap-2"
        >
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              targetWorkspace.type === "business"
                ? 'Tell SOLVIA what happened (e.g., "I sold 8 drinks for 85 pesos each")'
                : 'Ask SOLVIA in English, Filipino, or Taglish...'
            }
            aria-label="Message SOLVIA AI"
          />
          <Button type="submit" disabled={sending || !input.trim()}>
            <Send className="h-4 w-4" />
            <span className="hidden sm:inline">Send</span>
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
