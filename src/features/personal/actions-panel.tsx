import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  Pencil,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Select, Textarea } from "@/components/ui/input";
import {
  approveProposal,
  cancelProposal,
  errorMessage,
  getClientTimeZone,
  listProposals,
  proposeAction,
  type AssistantProposal,
  type LanguageCode,
  type ProposeResponse,
} from "@/lib/personal/api";
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  PERSONAL_CATEGORIES,
  TASK_CATEGORIES,
  TASK_PRIORITIES,
  type PaymentMethod,
} from "@/lib/personal/constants";
import {
  formatDate,
  formatDateTime,
  formatMoney,
  paymentMethodLabel,
  repeatRuleLabel,
  toolLabel,
} from "@/lib/personal/format";
import { minorToInput, parseAmountToMinor } from "@/lib/personal/money";
import type { RepeatRule } from "@/lib/personal/constants";
import { isoToLocalDateTimeInput, localInputToUtcIso } from "@/lib/personal/timezone";
import { usePersonalI18n } from "./context";
import { Field, InlineNotice, MiniEmpty, SectionCard, SourceBadge } from "./ui";

// ============================================================================
// Draft editing state
// ============================================================================

interface DraftState {
  title: string;
  description: string;
  category: string;
  priority: string;
  dueAtLocal: string;
  amount: string;
  paymentMethod: string;
  transactionDate: string;
  notes: string;
  remindAtLocal: string;
  repeatFrequency: "none" | "daily" | "weekly" | "monthly" | "custom";
  repeatInterval: string;
  repeatUnit: "day" | "week" | "month";
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function draftFromPayload(payload: Record<string, unknown>, tz: string): DraftState {
  const rawRepeat = payload.repeatRule as Partial<RepeatRule> | undefined;
  const frequency =
    rawRepeat?.frequency === "daily" ||
    rawRepeat?.frequency === "weekly" ||
    rawRepeat?.frequency === "monthly" ||
    rawRepeat?.frequency === "custom"
      ? rawRepeat.frequency
      : "none";
  const unit =
    rawRepeat?.unit === "week" || rawRepeat?.unit === "month" ? rawRepeat.unit : "day";
  const amountMinor = payload.amountMinor;
  return {
    title: asString(payload.title),
    description: asString(payload.description),
    category: asString(payload.category),
    priority: asString(payload.priority) || "medium",
    dueAtLocal:
      typeof payload.dueAt === "string" ? isoToLocalDateTimeInput(payload.dueAt, tz) : "",
    amount: typeof amountMinor === "number" ? minorToInput(amountMinor) : "",
    paymentMethod: asString(payload.paymentMethod) || "other",
    transactionDate: asString(payload.transactionDate),
    notes: asString(payload.notes),
    remindAtLocal:
      typeof payload.remindAt === "string"
        ? isoToLocalDateTimeInput(payload.remindAt, tz)
        : "",
    repeatFrequency: frequency,
    repeatInterval: String(rawRepeat?.interval ?? 1),
    repeatUnit: unit,
  };
}

function buildEditedPayload(
  proposal: AssistantProposal,
  draft: DraftState,
  tz: string
): { ok: true; payload: Record<string, unknown> } | { ok: false; error: string } {
  const base = { ...proposal.payload };
  delete base.amount;

  if (proposal.toolName === "create_personal_task") {
    const title = draft.title.trim();
    if (!title) return { ok: false, error: "Title is required." };
    let dueAt: string | null = null;
    if (draft.dueAtLocal) {
      dueAt = localInputToUtcIso(draft.dueAtLocal, tz);
      if (!dueAt) return { ok: false, error: "Please enter a valid due date and time." };
    }
    return {
      ok: true,
      payload: {
        ...base,
        title,
        description: draft.description.trim() || null,
        category: draft.category,
        priority: draft.priority,
        status: asString(base.status) || "pending",
        dueAt,
      },
    };
  }

  if (proposal.toolName === "create_personal_expense") {
    const description = draft.description.trim();
    if (!description) return { ok: false, error: "Description is required." };
    const amountMinor = parseAmountToMinor(draft.amount);
    if (amountMinor === null) {
      return { ok: false, error: "Enter a positive amount with at most 2 decimal places." };
    }
    if (!draft.transactionDate) {
      return { ok: false, error: "Transaction date is required." };
    }
    return {
      ok: true,
      payload: {
        ...base,
        description,
        amountMinor,
        category: draft.category,
        paymentMethod: draft.paymentMethod,
        transactionDate: draft.transactionDate,
        notes: draft.notes.trim() || null,
      },
    };
  }

  if (proposal.toolName === "create_personal_reminder") {
    const title = draft.title.trim();
    if (!title) return { ok: false, error: "Title is required." };
    if (!draft.remindAtLocal) {
      return { ok: false, error: "Please enter a reminder date and time." };
    }
    const remindAt = localInputToUtcIso(draft.remindAtLocal, tz);
    if (!remindAt) return { ok: false, error: "Please enter a valid reminder date and time." };
    let repeatRule: RepeatRule;
    if (draft.repeatFrequency === "custom") {
      const interval = Number(draft.repeatInterval);
      if (!Number.isInteger(interval) || interval < 1) {
        return { ok: false, error: "Repeat interval must be a whole number of at least 1." };
      }
      repeatRule = { frequency: "custom", interval, unit: draft.repeatUnit };
    } else {
      repeatRule = { frequency: draft.repeatFrequency };
    }
    return {
      ok: true,
      payload: {
        ...base,
        title,
        description: draft.description.trim() || null,
        remindAt,
        timezone: tz,
        repeatRule,
      },
    };
  }

  return { ok: false, error: "This draft type cannot be edited." };
}

// ============================================================================
// Single proposal review card
// ============================================================================

function DetailPair({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold tracking-wide text-[#777780]">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-[#101014]">{value}</dd>
    </div>
  );
}

function ProposalReviewCard({
  proposal,
  onResolved,
  onChanged,
}: {
  proposal: AssistantProposal;
  onResolved: (id: string, tone: "success" | "info" | "warning", message: string) => void;
  onChanged?: () => void;
}) {
  const { t, language } = usePersonalI18n();
  const tz = getClientTimeZone();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<DraftState>(() =>
    draftFromPayload(proposal.payload, tz)
  );
  const [busy, setBusy] = useState<"approve" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const payload = proposal.payload;
  const isTask = proposal.toolName === "create_personal_task";
  const isExpense = proposal.toolName === "create_personal_expense";
  const isReminder = proposal.toolName === "create_personal_reminder";

  function patchDraft(patch: Partial<DraftState>) {
    setDraft((prev) => ({ ...prev, ...patch }));
  }

  async function handleApprove() {
    setError(null);
    let editedPayload: Record<string, unknown> | undefined;
    if (editing) {
      const built = buildEditedPayload(proposal, draft, tz);
      if (!built.ok) {
        setError(built.error);
        return;
      }
      editedPayload = built.payload;
    }
    setBusy("approve");
    try {
      await approveProposal(proposal.id, editedPayload);
      onResolved(proposal.id, "success", t("ai.approved"));
      onChanged?.();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(null);
    }
  }

  async function handleCancel() {
    setError(null);
    setBusy("cancel");
    try {
      await cancelProposal(proposal.id);
      onResolved(proposal.id, "info", t("ai.discarded"));
    } catch (err) {
      setError(errorMessage(err));
      setBusy(null);
    }
  }

  const remindAtIso = asString(payload.remindAt);
  const dueAtIso = asString(payload.dueAt);
  const repeat = payload.repeatRule as RepeatRule | undefined;
  const linkedDocument = asString(payload.documentId);

  return (
    <article className="rounded-2xl border border-[#E8E8E3] bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="accent">{toolLabel(proposal.toolName)}</Badge>
            <SourceBadge source={proposal.source} />
            <Badge variant="warning">{t("ai.pendingBadge")}</Badge>
          </div>
          <p className="mt-2 text-sm font-medium leading-relaxed text-[#101014]">
            {proposal.summary}
          </p>
        </div>
      </div>

      {proposal.source === "document" && (
        <InlineNotice tone="warning" className="mt-3 px-3 py-2 text-xs">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{t("ai.fromDocNote")}</span>
        </InlineNotice>
      )}

      {!editing ? (
        <dl className="mt-4 grid gap-x-6 gap-y-3 rounded-2xl bg-[#FAFAF7] p-4 sm:grid-cols-2">
          {isTask && (
            <>
              <DetailPair label={t("common.title")} value={asString(payload.title)} />
              <DetailPair
                label={t("common.priority")}
                value={<span className="capitalize">{asString(payload.priority)}</span>}
              />
              <DetailPair label={t("common.category")} value={asString(payload.category)} />
              <DetailPair
                label={t("tasks.dueDate")}
                value={
                  dueAtIso
                    ? formatDateTime(dueAtIso, tz, language)
                    : t("tasks.noDeadline")
                }
              />
              {asString(payload.description) && (
                <div className="sm:col-span-2">
                  <DetailPair
                    label={t("common.description")}
                    value={asString(payload.description)}
                  />
                </div>
              )}
            </>
          )}
          {isExpense && (
            <>
              <DetailPair
                label={t("common.description")}
                value={asString(payload.description)}
              />
              <DetailPair
                label={t("expenses.amount")}
                value={
                  <span className="font-semibold">
                    {formatMoney(
                      typeof payload.amountMinor === "number" ? payload.amountMinor : 0,
                      asString(payload.currency) || "PHP"
                    )}
                  </span>
                }
              />
              <DetailPair label={t("common.category")} value={asString(payload.category)} />
              <DetailPair
                label={t("expenses.paymentMethod")}
                value={paymentMethodLabel(asString(payload.paymentMethod))}
              />
              <DetailPair
                label={t("expenses.transactionDate")}
                value={formatDate(asString(payload.transactionDate), language)}
              />
              {asString(payload.notes) && (
                <DetailPair label={t("common.notes")} value={asString(payload.notes)} />
              )}
            </>
          )}
          {isReminder && (
            <>
              <DetailPair label={t("common.title")} value={asString(payload.title)} />
              <DetailPair
                label={t("reminders.remindAt")}
                value={
                  remindAtIso ? formatDateTime(remindAtIso, tz, language) : "—"
                }
              />
              <DetailPair label={t("reminders.repeat")} value={repeatRuleLabel(repeat)} />
              <DetailPair
                label={t("common.timezone")}
                value={asString(payload.timezone) || tz}
              />
              {asString(payload.description) && (
                <div className="sm:col-span-2">
                  <DetailPair
                    label={t("common.description")}
                    value={asString(payload.description)}
                  />
                </div>
              )}
            </>
          )}
          {linkedDocument && (
            <p className="text-[11px] text-[#777780] sm:col-span-2">
              {t("ai.linkedDocument")}: {linkedDocument}
            </p>
          )}
        </dl>
      ) : (
        <div className="mt-4 space-y-4 rounded-2xl bg-[#FAFAF7] p-4">
          {(isTask || isReminder) && (
            <Field label={t("common.title")} htmlFor={`draft-title-${proposal.id}`}>
              <Input
                id={`draft-title-${proposal.id}`}
                value={draft.title}
                onChange={(e) => patchDraft({ title: e.target.value })}
                maxLength={160}
              />
            </Field>
          )}

          {isTask && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("common.priority")} htmlFor={`draft-priority-${proposal.id}`}>
                <Select
                  id={`draft-priority-${proposal.id}`}
                  value={draft.priority}
                  onChange={(e) => patchDraft({ priority: e.target.value })}
                >
                  {TASK_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p.charAt(0).toUpperCase() + p.slice(1)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("common.category")} htmlFor={`draft-category-${proposal.id}`}>
                <Select
                  id={`draft-category-${proposal.id}`}
                  value={draft.category}
                  onChange={(e) => patchDraft({ category: e.target.value })}
                >
                  {TASK_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label={t("ai.field.dueOptional")}
                htmlFor={`draft-due-${proposal.id}`}
                className="sm:col-span-2"
              >
                <Input
                  id={`draft-due-${proposal.id}`}
                  type="datetime-local"
                  value={draft.dueAtLocal}
                  onChange={(e) => patchDraft({ dueAtLocal: e.target.value })}
                />
              </Field>
            </div>
          )}

          {isExpense && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label={t("common.description")}
                htmlFor={`draft-desc-${proposal.id}`}
                className="sm:col-span-2"
              >
                <Input
                  id={`draft-desc-${proposal.id}`}
                  value={draft.description}
                  onChange={(e) => patchDraft({ description: e.target.value })}
                  maxLength={200}
                />
              </Field>
              <Field
                label={t("ai.field.amount")}
                htmlFor={`draft-amount-${proposal.id}`}
                hint={t("expenses.amountHint")}
              >
                <Input
                  id={`draft-amount-${proposal.id}`}
                  inputMode="decimal"
                  value={draft.amount}
                  onChange={(e) => patchDraft({ amount: e.target.value })}
                />
              </Field>
              <Field label={t("common.category")} htmlFor={`draft-category-${proposal.id}`}>
                <Select
                  id={`draft-category-${proposal.id}`}
                  value={draft.category}
                  onChange={(e) => patchDraft({ category: e.target.value })}
                >
                  {PERSONAL_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label={t("expenses.paymentMethod")}
                htmlFor={`draft-payment-${proposal.id}`}
              >
                <Select
                  id={`draft-payment-${proposal.id}`}
                  value={draft.paymentMethod}
                  onChange={(e) => patchDraft({ paymentMethod: e.target.value })}
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {PAYMENT_METHOD_LABELS[m as PaymentMethod]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label={t("expenses.transactionDate")}
                htmlFor={`draft-date-${proposal.id}`}
              >
                <Input
                  id={`draft-date-${proposal.id}`}
                  type="date"
                  value={draft.transactionDate}
                  onChange={(e) => patchDraft({ transactionDate: e.target.value })}
                />
              </Field>
            </div>
          )}

          {isReminder && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label={t("reminders.remindAt")}
                htmlFor={`draft-remind-${proposal.id}`}
                className="sm:col-span-2"
              >
                <Input
                  id={`draft-remind-${proposal.id}`}
                  type="datetime-local"
                  value={draft.remindAtLocal}
                  onChange={(e) => patchDraft({ remindAtLocal: e.target.value })}
                />
              </Field>
              <Field label={t("reminders.repeat")} htmlFor={`draft-repeat-${proposal.id}`}>
                <Select
                  id={`draft-repeat-${proposal.id}`}
                  value={draft.repeatFrequency}
                  onChange={(e) =>
                    patchDraft({
                      repeatFrequency: e.target.value as DraftState["repeatFrequency"],
                    })
                  }
                >
                  <option value="none">{t("reminders.repeat.none")}</option>
                  <option value="daily">{t("reminders.repeat.daily")}</option>
                  <option value="weekly">{t("reminders.repeat.weekly")}</option>
                  <option value="monthly">{t("reminders.repeat.monthly")}</option>
                  <option value="custom">{t("reminders.repeat.custom")}</option>
                </Select>
              </Field>
              {draft.repeatFrequency === "custom" && (
                <div className="grid grid-cols-2 gap-3">
                  <Field
                    label={t("reminders.repeat.interval")}
                    htmlFor={`draft-interval-${proposal.id}`}
                  >
                    <Input
                      id={`draft-interval-${proposal.id}`}
                      type="number"
                      min={1}
                      max={365}
                      value={draft.repeatInterval}
                      onChange={(e) => patchDraft({ repeatInterval: e.target.value })}
                    />
                  </Field>
                  <Field label={t("reminders.repeatUnit")} htmlFor={`draft-unit-${proposal.id}`}>
                    <Select
                      id={`draft-unit-${proposal.id}`}
                      value={draft.repeatUnit}
                      onChange={(e) =>
                        patchDraft({
                          repeatUnit: e.target.value as DraftState["repeatUnit"],
                        })
                      }
                    >
                      <option value="day">{t("reminders.repeat.unit.day")}</option>
                      <option value="week">{t("reminders.repeat.unit.week")}</option>
                      <option value="month">{t("reminders.repeat.unit.month")}</option>
                    </Select>
                  </Field>
                </div>
              )}
            </div>
          )}

          {(isTask || isReminder || isExpense) && (
            <Field
              label={
                isExpense
                  ? t("common.notes")
                  : `${t("common.description")} (${t("common.optional")})`
              }
              htmlFor={`draft-notes-${proposal.id}`}
            >
              <Textarea
                id={`draft-notes-${proposal.id}`}
                rows={2}
                value={isExpense ? draft.notes : draft.description}
                onChange={(e) =>
                  isExpense
                    ? patchDraft({ notes: e.target.value })
                    : patchDraft({ description: e.target.value })
                }
                maxLength={isExpense ? 1000 : 2000}
              />
            </Field>
          )}

          <p className="text-xs text-[#777780]">{t("ai.editNote")}</p>
        </div>
      )}

      {error && (
        <InlineNotice tone="danger" className="mt-3 px-3 py-2 text-xs">
          {error}
        </InlineNotice>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button variant="accent" size="sm" onClick={handleApprove} disabled={busy !== null}>
          <Check className="h-3.5 w-3.5" />
          {busy === "approve" ? t("ai.approving") : t("ai.approve")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setError(null);
            setDraft(draftFromPayload(proposal.payload, tz));
            setEditing((v) => !v);
          }}
          disabled={busy !== null}
        >
          <Pencil className="h-3.5 w-3.5" />
          {editing ? t("ai.hideEdit") : t("ai.editDraft")}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={handleCancel}
          disabled={busy !== null}
          className="ml-auto"
        >
          <Trash2 className="h-3.5 w-3.5" />
          {busy === "cancel" ? t("common.saving") : t("ai.cancelDraft")}
        </Button>
      </div>
    </article>
  );
}

// ============================================================================
// AI actions board (compose + pending review cards)
// ============================================================================

const EXAMPLE_KEYS = ["ai.example.1", "ai.example.2", "ai.example.3", "ai.example.4"];

export function ActionsPanel({
  onChanged,
  refreshToken = 0,
}: {
  onChanged?: () => void;
  refreshToken?: number;
}) {
  const { t } = usePersonalI18n();
  const [message, setMessage] = useState("");
  const [aiLanguage, setAiLanguage] = useState<"auto" | LanguageCode>("auto");
  const [composing, setComposing] = useState(false);
  const [result, setResult] = useState<ProposeResponse | null>(null);
  const [composeError, setComposeError] = useState<string | null>(null);

  const [pending, setPending] = useState<AssistantProposal[]>([]);
  const [pendingLoading, setPendingLoading] = useState(true);
  const [pendingError, setPendingError] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ tone: "success" | "info" | "warning"; message: string } | null>(
    null
  );

  const loadPending = useCallback(async () => {
    setPendingError(null);
    try {
      const list = await listProposals("pending");
      setPending(list);
    } catch (err) {
      setPendingError(errorMessage(err));
    } finally {
      setPendingLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPending();
  }, [loadPending, refreshToken]);

  const pendingCount = pending.length;

  async function handlePropose(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = message.trim();
    if (!trimmed) return;
    setComposing(true);
    setComposeError(null);
    setFlash(null);
    try {
      const response = await proposeAction({
        message: trimmed,
        language: aiLanguage,
        timezone: getClientTimeZone(),
      });
      setResult(response);
      if (response.type === "proposal") {
        setMessage("");
        await loadPending();
        setFlash({ tone: "info", message: t("ai.drafted") });
      }
    } catch (err) {
      setComposeError(errorMessage(err));
    } finally {
      setComposing(false);
    }
  }

  function handleResolved(
    id: string,
    tone: "success" | "info" | "warning",
    msg: string
  ) {
    setPending((prev) => prev.filter((p) => p.id !== id));
    setFlash({ tone, message: msg });
    // Re-sync with the server in the background (e.g. if another tab approved it).
    void loadPending();
  }

  const assumptions = useMemo(
    () => (result?.type === "proposal" ? result.assumptions : []),
    [result]
  );

  const examples = useMemo(
    () => [
      t("ai.example.1"),
      t("ai.example.2"),
      t("ai.example.3"),
      t("ai.example.4"),
    ],
    [t]
  );

  return (
    <SectionCard
      title={
        <span className="inline-flex items-center gap-2">
          <Sparkles className="h-4 w-4" />
          {t("ai.title")}
        </span>
      }
      description={t("ai.subtitle")}
      action={
        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadPending()}
          disabled={pendingLoading}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          {t("docs.refresh")}
        </Button>
      }
    >
      <div className="space-y-5">
        <form onSubmit={handlePropose} className="space-y-3">
          <label htmlFor="ai-compose-message" className="sr-only">
            {t("ai.title")}
          </label>
          <Textarea
            id="ai-compose-message"
            rows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={t("ai.placeholder")}
            maxLength={500}
          />
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="ai-compose-language" className="sr-only">
              {t("common.language")}
            </label>
            <Select
              id="ai-compose-language"
              value={aiLanguage}
              onChange={(e) => setAiLanguage(e.target.value as "auto" | LanguageCode)}
              className="h-9 w-auto min-w-[140px] rounded-full text-xs"
            >
              <option value="auto">{t("ai.language.auto")}</option>
              <option value="en">{t("ai.language.en")}</option>
              <option value="fil">{t("ai.language.fil")}</option>
              <option value="taglish">{t("ai.language.taglish")}</option>
            </Select>
            <Button
              type="submit"
              variant="accent"
              size="sm"
              disabled={composing || !message.trim()}
            >
              <Send className="h-3.5 w-3.5" />
              {composing ? t("ai.drafting") : t("ai.draft")}
            </Button>
            <span className="text-[11px] text-[#777780]">
              {t("ai.deterministicNote")}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-[#777780]">
              {t("ai.examples")}:
            </span>
            {examples.map((example, index) => (
              <button
                key={EXAMPLE_KEYS[index]}
                type="button"
                onClick={() => setMessage(example)}
                className="cursor-pointer rounded-full border border-[#E8E8E3] bg-[#FAFAF7] px-2.5 py-1 text-[11px] text-[#4b4b55] transition-colors hover:border-[#101014]/30 hover:text-[#101014]"
              >
                {example}
              </button>
            ))}
          </div>
        </form>

        {composeError && (
          <InlineNotice tone="danger" className="px-3 py-2 text-xs">
            {composeError}
          </InlineNotice>
        )}

        {result && (
          <div className="space-y-2">
            {result.type === "clarification" ? (
              <InlineNotice tone="warning">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">{t("ai.clarify")}</p>
                  <p className="mt-0.5">{result.question}</p>
                </div>
              </InlineNotice>
            ) : result.type === "no_action" ? (
              <InlineNotice tone="info">
                <span>{t("ai.noAction")}</span>
              </InlineNotice>
            ) : (
              <InlineNotice tone="success">
                <Check className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p>{result.reply}</p>
                  {assumptions.length > 0 && (
                    <div className="mt-2">
                      <p className="text-xs font-semibold">{t("ai.assumptions")}</p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
                        {assumptions.map((a, i) => (
                          <li key={i}>{a}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </InlineNotice>
            )}
          </div>
        )}

        {flash && (
          <InlineNotice tone={flash.tone} className="px-3 py-2 text-xs">
            {flash.message}
          </InlineNotice>
        )}

        <div>
          <div className="mb-2.5 flex items-center gap-2">
            <h3 className="text-sm font-semibold text-[#101014]">{t("ai.pending")}</h3>
            <Badge variant={pendingCount > 0 ? "accent" : "default"}>{pendingCount}</Badge>
          </div>

          {pendingError ? (
            <InlineNotice tone="danger" className="px-3 py-2 text-xs">
              <span className="flex-1">{pendingError}</span>
              <button
                type="button"
                onClick={() => void loadPending()}
                className="cursor-pointer font-semibold underline"
              >
                {t("common.retry")}
              </button>
            </InlineNotice>
          ) : pendingLoading && pending.length === 0 ? (
            <p className="text-xs text-[#777780]">{t("common.loading")}</p>
          ) : pending.length === 0 ? (
            <MiniEmpty title={t("ai.noPending")} />
          ) : (
            <div className="space-y-3">
              {pending.map((proposal) => (
                <ProposalReviewCard
                  key={proposal.id}
                  proposal={proposal}
                  onResolved={handleResolved}
                  onChanged={onChanged}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </SectionCard>
  );
}
