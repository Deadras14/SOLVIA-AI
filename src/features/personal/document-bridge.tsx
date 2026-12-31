import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  FileText,
  Info,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  errorMessage,
  getClientTimeZone,
  getDocumentSuggestion,
  listPersonalDocuments,
  proposeFromDocument,
  type DocumentProposalResponse,
  type DocumentSuggestion,
  type PersonalDocumentItem,
} from "@/lib/personal/api";
import {
  documentTypeLabel,
  formatDate,
  formatMoney,
  humanizeCode,
} from "@/lib/personal/format";
import { usePersonalI18n } from "./context";
import { InlineNotice, LoadingBlock, ErrorBlock, SectionCard } from "./ui";

type DraftType = "expense" | "reminder" | "task";
type TypeSelection = Record<DraftType, boolean>;

const DRAFT_TYPES: DraftType[] = ["expense", "reminder", "task"];

function defaultTypes(suggestion: DocumentSuggestion | null): TypeSelection {
  if (!suggestion) return { expense: false, reminder: false, task: true };
  return {
    expense: suggestion.amountDueMinor !== null,
    reminder: suggestion.dueDate !== null,
    task: true,
  };
}

function SuggestionDetails({ suggestion }: { suggestion: DocumentSuggestion }) {
  const { t, language } = usePersonalI18n();

  const rows: Array<{ label: string; value: React.ReactNode }> = [
    {
      label: t("docs.issuer"),
      value: suggestion.issuer ?? <span className="text-[#777780]">{t("docs.notExtracted")}</span>,
    },
    {
      label: t("docs.amountDue"),
      value:
        suggestion.amountDueMinor !== null ? (
          <span className="font-semibold">{formatMoney(suggestion.amountDueMinor)}</span>
        ) : (
          <span className="text-[#777780]">{t("docs.notExtracted")}</span>
        ),
    },
    {
      label: t("docs.dueDate"),
      value: suggestion.dueDate ? (
        formatDate(suggestion.dueDate, language)
      ) : (
        <span className="text-[#777780]">{t("docs.notExtracted")}</span>
      ),
    },
    {
      label: t("docs.txnDate"),
      value: suggestion.transactionDate ? (
        formatDate(suggestion.transactionDate, language)
      ) : (
        <span className="text-[#777780]">{t("docs.notExtracted")}</span>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      {suggestion.isDemoExtraction && (
        <InlineNotice tone="warning" className="px-3 py-2 text-xs">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{t("docs.demoExtraction")}</span>
        </InlineNotice>
      )}

      <div className="rounded-2xl bg-[#FAFAF7] p-4">
        <p className="text-[11px] font-semibold tracking-wide text-[#777780]">
          {t("docs.extracted")}
        </p>
        <dl className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {rows.map((row) => (
            <div key={row.label} className="min-w-0">
              <dt className="text-[11px] font-semibold tracking-wide text-[#777780]">
                {row.label}
              </dt>
              <dd className="mt-0.5 break-words text-sm text-[#101014]">{row.value}</dd>
            </div>
          ))}
        </dl>
        {suggestion.summary && (
          <p className="mt-3 border-t border-[#E8E8E3] pt-3 text-xs leading-relaxed text-[#4b4b55]">
            {suggestion.summary}
          </p>
        )}
        {!suggestion.summary &&
          suggestion.amountDueMinor === null &&
          !suggestion.dueDate &&
          !suggestion.transactionDate &&
          !suggestion.issuer && (
            <p className="mt-3 text-xs text-[#777780]">{t("docs.noFields")}</p>
          )}
      </div>
    </div>
  );
}

export function DocumentBridge({
  onChanged,
  onDraftsCreated,
}: {
  onChanged?: () => void;
  onDraftsCreated?: (count: number) => void;
}) {
  const { t, language } = usePersonalI18n();
  const [docs, setDocs] = useState<PersonalDocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [selection, setSelection] = useState<Record<string, TypeSelection>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [docErrors, setDocErrors] = useState<Record<string, string | undefined>>({});
  const [results, setResults] = useState<Record<string, DocumentProposalResponse | undefined>>({});

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const list = await listPersonalDocuments();
      setDocs(list);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function toggleDoc(doc: PersonalDocumentItem) {
    setExpandedId((current) => {
      const next = current === doc.id ? null : doc.id;
      if (next) {
        setSelection((prev) =>
          prev[doc.id] ? prev : { ...prev, [doc.id]: defaultTypes(doc.suggestion) }
        );
      }
      return next;
    });
  }

  function toggleType(docId: string, type: DraftType) {
    setSelection((prev) => {
      const current = prev[docId] ?? { expense: false, reminder: false, task: false };
      return { ...prev, [docId]: { ...current, [type]: !current[type] } };
    });
  }

  async function handleRefreshSuggestion(docId: string) {
    setDocErrors((prev) => ({ ...prev, [docId]: undefined }));
    try {
      const suggestion = await getDocumentSuggestion(docId);
      setDocs((prev) =>
        prev.map((doc) => (doc.id === docId ? { ...doc, suggestion } : doc))
      );
    } catch (err) {
      setDocErrors((prev) => ({ ...prev, [docId]: errorMessage(err) }));
    }
  }

  async function handlePropose(doc: PersonalDocumentItem) {
    const selected = selection[doc.id] ?? defaultTypes(doc.suggestion);
    const types = DRAFT_TYPES.filter((type) => selected[type]);
    if (types.length === 0) {
      setDocErrors((prev) => ({ ...prev, [doc.id]: t("docs.pickAtLeastOne") }));
      return;
    }
    setBusyId(doc.id);
    setDocErrors((prev) => ({ ...prev, [doc.id]: undefined }));
    try {
      const response = await proposeFromDocument(doc.id, types, getClientTimeZone());
      setResults((prev) => ({ ...prev, [doc.id]: response }));
      if (response.proposals.length > 0) {
        onDraftsCreated?.(response.proposals.length);
        onChanged?.();
      }
    } catch (err) {
      setDocErrors((prev) => ({ ...prev, [doc.id]: errorMessage(err) }));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <SectionCard
      title={
        <span className="inline-flex items-center gap-2">
          <FileText className="h-4 w-4" />
          {t("docs.title")}
        </span>
      }
      description={t("docs.subtitle")}
      action={
        <Button
          variant="outline"
          size="sm"
          onClick={() => void load(true)}
          disabled={refreshing || loading}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          {t("docs.refresh")}
        </Button>
      }
    >
      <div className="space-y-4">
        <InlineNotice tone="info" className="px-3 py-2.5 text-xs">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t("docs.noAutoSave")}</span>
        </InlineNotice>

        {loading ? (
          <LoadingBlock />
        ) : error ? (
          <ErrorBlock message={error} onRetry={() => void load()} />
        ) : docs.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#E8E8E3] bg-[#FAFAF7] px-5 py-10 text-center">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-[#101014] text-[#B6F184]">
              <FileText className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-[#101014]">{t("docs.empty")}</p>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-[#777780]">
              {t("docs.emptyHint")}
            </p>
            <Link to="/app/documents" className="mt-4">
              <Button variant="outline" size="sm">
                {t("docs.viewInDocuments")}
              </Button>
            </Link>
          </div>
        ) : (
          <ul className="space-y-3">
            {docs.map((doc) => {
              const expanded = expandedId === doc.id;
              const docSelection = selection[doc.id] ?? defaultTypes(doc.suggestion);
              const docResult = results[doc.id];
              const docError = docErrors[doc.id];
              const busy = busyId === doc.id;

              return (
                <li
                  key={doc.id}
                  className="overflow-hidden rounded-2xl border border-[#E8E8E3] bg-white"
                >
                  <button
                    type="button"
                    onClick={() => toggleDoc(doc)}
                    aria-expanded={expanded}
                    className="flex w-full cursor-pointer items-start justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#FAFAF7]"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F1F1EC] text-[#101014]">
                        <FileText className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#101014]">
                          {doc.fileName}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <Badge variant="default">
                            {documentTypeLabel(doc.documentType)}
                          </Badge>
                          <Badge variant="info">
                            {humanizeCode(doc.processingStatus)}
                          </Badge>
                          {doc.pageCount !== null && (
                            <span className="text-[11px] text-[#777780]">
                              {doc.pageCount} page(s)
                            </span>
                          )}
                          {doc.isDemoExtraction && (
                            <Badge variant="warning">{t("docs.demoTag")}</Badge>
                          )}
                        </div>
                      </div>
                    </div>
                    <span className="mt-1 flex shrink-0 items-center gap-1 text-xs font-semibold text-[#4b4b55]">
                      {expanded ? t("docs.closeDoc") : t("docs.selectDoc")}
                      {expanded ? (
                        <ChevronUp className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                    </span>
                  </button>

                  {expanded && (
                    <div className="space-y-4 border-t border-[#E8E8E3] bg-[#FDFDFB] px-4 py-4">
                      {doc.suggestion ? (
                        <>
                          <SuggestionDetails suggestion={doc.suggestion} />
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs text-[#777780]">
                              {t("docs.processingStatus")}:{" "}
                              <span className="font-medium text-[#101014]">
                                {humanizeCode(doc.processingStatus)}
                              </span>
                            </p>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => void handleRefreshSuggestion(doc.id)}
                              disabled={busy}
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              {t("docs.refreshFields")}
                            </Button>
                          </div>

                          <div>
                            <p className="mb-2 text-xs font-semibold text-[#101014]">
                              {t("docs.proposeTypes")}
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {DRAFT_TYPES.map((type) => (
                                <label
                                  key={type}
                                  className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                                    docSelection[type]
                                      ? "border-[#101014] bg-[#101014] text-[#FAFAF7]"
                                      : "border-[#E8E8E3] bg-white text-[#4b4b55] hover:border-[#101014]/30"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    className="h-3.5 w-3.5 accent-[#B6F184]"
                                    checked={docSelection[type]}
                                    onChange={() => toggleType(doc.id, type)}
                                  />
                                  {t(`docs.type.${type}`)}
                                </label>
                              ))}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              variant="accent"
                              size="sm"
                              onClick={() => void handlePropose(doc)}
                              disabled={busy}
                            >
                              <Sparkles className="h-3.5 w-3.5" />
                              {busy ? t("docs.drafting") : t("docs.propose")}
                            </Button>
                            <span className="text-[11px] text-[#777780]">
                              {t("docs.oneApprovalEach")}
                            </span>
                          </div>
                        </>
                      ) : (
                        <p className="text-xs text-[#777780]">{t("docs.noFields")}</p>
                      )}

                      {docError && (
                        <InlineNotice tone="danger" className="px-3 py-2 text-xs">
                          {docError}
                        </InlineNotice>
                      )}

                      {docResult && (
                        <div className="space-y-2">
                          {docResult.proposals.length > 0 && (
                            <InlineNotice tone="success" className="px-3 py-2 text-xs">
                              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                              <span>{t("docs.draftsCreated")}</span>
                            </InlineNotice>
                          )}
                          {docResult.skipped.length > 0 && (
                            <InlineNotice tone="warning" className="px-3 py-2 text-xs">
                              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                              <div>
                                <p className="font-semibold">{t("docs.skipped")}</p>
                                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                                  {docResult.skipped.map((s, i) => (
                                    <li key={i}>
                                      <span className="font-medium">
                                        {t(`docs.type.${s.type}`)}
                                      </span>
                                      : {s.reason}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            </InlineNotice>
                          )}
                          <p className="text-[11px] leading-relaxed text-[#777780]">
                            {docResult.reviewNotice}
                          </p>
                        </div>
                      )}

                      <p className="text-[11px] text-[#777780]">
                        {formatDate(doc.createdAt.slice(0, 10), language)}
                      </p>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </SectionCard>
  );
}
