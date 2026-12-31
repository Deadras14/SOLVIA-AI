import React, { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  DOCUMENT_STATUS_LABELS,
  type StructuredDocumentExtraction,
} from "@/lib/documents/document-types";
import { formatBytes, formatManilaDateTime } from "@/lib/utilities/format";
import type { LanguageCode } from "@/types/domain";

interface DocDetail {
  id: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  category: string;
  documentType: string;
  processingStatus: string;
  pageCount: number;
  isDemoExtraction: boolean;
  sensitiveWarning?: string | null;
  uploadedAt: string;
}

interface ExplanationPayload {
  language: LanguageCode;
  isDemo: boolean;
  sections: {
    whatItIs: string;
    mainInformation: string;
    importantDates: string[];
    importantAmounts: string[];
    mainPoints: string[];
    possibleNextActions: string[];
  };
  disclaimer: string;
}

export default function DocumentReviewPage() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [doc, setDoc] = useState<DocDetail | null>(null);
  const [extraction, setExtraction] = useState<StructuredDocumentExtraction | null>(null);
  const [reviewStatus, setReviewStatus] = useState<string>("awaiting_review");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [explainLang, setExplainLang] = useState<LanguageCode>("en");
  const [explaining, setExplaining] = useState(false);
  const [explanation, setExplanation] = useState<ExplanationPayload | null>(null);

  const loadData = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [docRes, extRes] = await Promise.all([
        fetch(`/api/documents/${id}`, {
          headers: { "X-Solvia-Demo": "true" },
          credentials: "include",
        }),
        fetch(`/api/documents/${id}/extractions`, {
          headers: { "X-Solvia-Demo": "true" },
          credentials: "include",
        }),
      ]);

      if (!docRes.ok) {
        setError("Document not found or access denied.");
        return;
      }

      const docData = (await docRes.json()) as { document: DocDetail };
      setDoc(docData.document);

      if (extRes.ok) {
        const extData = (await extRes.json()) as {
          extractions: Array<{
            data: StructuredDocumentExtraction;
            reviewStatus: string;
          }>;
        };
        if (extData.extractions[0]) {
          setExtraction(extData.extractions[0].data);
          setReviewStatus(extData.extractions[0].reviewStatus);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function updateFieldValue(key: string, nextVal: string) {
    if (!extraction) return;
    const prevField = extraction.fields[key];
    const parsedVal =
      typeof prevField?.value === "number" && nextVal !== "" && !Number.isNaN(Number(nextVal))
        ? Number(nextVal)
        : nextVal || null;
    setExtraction({
      ...extraction,
      fields: {
        ...extraction.fields,
        [key]: {
          ...prevField,
          value: parsedVal,
          needs_review: false,
        },
      },
    });
  }

  function removeField(key: string) {
    if (!extraction) return;
    const nextFields = { ...extraction.fields };
    delete nextFields[key];
    setExtraction({ ...extraction, fields: nextFields });
  }

  async function saveExtraction(confirm: boolean) {
    if (!id || !extraction) return;
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch(`/api/documents/${id}/extractions`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Solvia-Demo": "true",
        },
        credentials: "include",
        body: JSON.stringify({ extraction, confirm }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        extraction?: StructuredDocumentExtraction;
        reviewStatus?: string;
      };
      if (!res.ok) {
        setError(body.error || "Could not save extraction changes.");
        return;
      }
      if (body.extraction) setExtraction(body.extraction);
      if (body.reviewStatus) setReviewStatus(body.reviewStatus);
      setNotice(
        confirm
          ? "Extraction confirmed and saved. (Note: confirmation does not certify legal authenticity of the source file.)"
          : "Extraction edits saved."
      );
      await loadData();
    } finally {
      setSaving(false);
    }
  }

  async function handleExplain() {
    if (!id) return;
    setExplaining(true);
    try {
      const res = await fetch(`/api/documents/${id}/explain`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Solvia-Demo": "true",
        },
        credentials: "include",
        body: JSON.stringify({ language: explainLang }),
      });
      if (res.ok) {
        const data = (await res.json()) as { explanation: ExplanationPayload };
        setExplanation(data.explanation);
      }
    } finally {
      setExplaining(false);
    }
  }

  async function handleReprocess() {
    if (!id) return;
    setSaving(true);
    try {
      await fetch(`/api/documents/${id}/reprocess`, {
        method: "POST",
        headers: { "X-Solvia-Demo": "true" },
        credentials: "include",
      });
      await loadData();
      setNotice("Document reprocessed.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!id) return;
    const res = await fetch(`/api/documents/${id}`, {
      method: "DELETE",
      headers: { "X-Solvia-Demo": "true" },
      credentials: "include",
    });
    if (res.ok) navigate("/app/documents");
  }

  if (loading) {
    return <p className="text-sm text-slate-500">Loading document review workspace...</p>;
  }

  if (!doc) {
    return (
      <div className="space-y-4">
        <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error || "Document not found."}
        </p>
        <Link to="/app/documents">
          <Button variant="outline">Back to My Documents</Button>
        </Link>
      </div>
    );
  }

  const st = DOCUMENT_STATUS_LABELS[doc.processingStatus] || {
    label: doc.processingStatus,
    tone: "default" as const,
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            to="/app/documents"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-[#0f294a]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to My Documents
          </Link>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-[#0f294a]">{doc.originalFilename}</h1>
            <Badge variant={st.tone}>{st.label}</Badge>
            <Badge variant={doc.isDemoExtraction ? "warning" : "success"}>
              {doc.isDemoExtraction ? "Demo Extraction" : "Live Workers AI"}
            </Badge>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            {doc.documentType.replace("_", " ")} · {formatBytes(doc.fileSize)} ·{" "}
            {doc.pageCount} page(s) · Uploaded {formatManilaDateTime(doc.uploadedAt)}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={handleReprocess} disabled={saving}>
            <RefreshCw className="h-3.5 w-3.5" />
            Reprocess
          </Button>
          <a
            href={`/api/documents/${doc.id}/download`}
            target="_blank"
            rel="noreferrer"
          >
            <Button size="sm" variant="outline">
              <Download className="h-3.5 w-3.5" />
              Download
            </Button>
          </a>
          <Button size="sm" variant="danger" onClick={handleDelete}>
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </Button>
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <p className="rounded-xl bg-rose-50 px-4 py-3 text-xs text-rose-700">{error}</p>
      )}

      {/* Split-Screen Review Layout (stacks vertically on mobile) */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* LEFT: Private R2 Document Preview */}
        <Card className="overflow-hidden">
          <CardHeader>
            <CardTitle className="text-sm">Original Document Preview (Private R2)</CardTitle>
          </CardHeader>
          <CardContent className="p-4">
            {doc.mimeType.startsWith("image/") ? (
              <img
                src={`/api/documents/${doc.id}/preview`}
                alt={doc.originalFilename}
                className="max-h-[600px] w-full rounded-xl border border-slate-200 object-contain bg-slate-50"
              />
            ) : (
              <iframe
                title={doc.originalFilename}
                src={`/api/documents/${doc.id}/preview`}
                sandbox=""
                className="h-[560px] w-full rounded-xl border border-slate-200 bg-slate-50"
              />
            )}
          </CardContent>
        </Card>

        {/* RIGHT: AI-Extracted Information + Review/Edit + Explain */}
        <div className="space-y-5">
          {extraction && (
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle className="text-sm">Extracted Information</CardTitle>
                <Badge variant={reviewStatus === "confirmed" ? "success" : "warning"}>
                  {reviewStatus.replace("_", " ")}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-4">
                {extraction.warnings.length > 0 && (
                  <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-950">
                    {extraction.warnings.map((w, idx) => (
                      <p key={idx} className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                        <span>{w}</span>
                      </p>
                    ))}
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Summary
                  </label>
                  <Textarea
                    rows={3}
                    value={extraction.summary}
                    onChange={(e) =>
                      setExtraction({ ...extraction, summary: e.target.value })
                    }
                  />
                </div>

                <div className="space-y-3">
                  {Object.entries(extraction.fields).map(([key, f]) => (
                    <div
                      key={key}
                      className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3"
                    >
                      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold capitalize text-slate-800">
                          {key.replace(/_/g, " ")}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Badge
                            variant={
                              f.confidence === "high"
                                ? "success"
                                : f.confidence === "medium"
                                ? "info"
                                : "warning"
                            }
                          >
                            {f.confidence}
                          </Badge>
                          {f.source_page && (
                            <span className="text-[10px] text-slate-400">
                              p.{f.source_page}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => removeField(key)}
                            className="text-[11px] text-rose-600 hover:underline cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                      <Input
                        value={
                          Array.isArray(f.value)
                            ? f.value.join("; ")
                            : f.value === null
                            ? ""
                            : String(f.value)
                        }
                        onChange={(e) => updateFieldValue(key, e.target.value)}
                        placeholder="Null / not detected"
                        className="h-9 bg-white text-xs"
                      />
                      {f.source_excerpt && (
                        <p className="mt-1 text-[11px] text-slate-400">
                          Source excerpt: &ldquo;{f.source_excerpt}&rdquo;
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={saving}
                    onClick={() => saveExtraction(false)}
                  >
                    <Save className="h-3.5 w-3.5" />
                    Save Changes
                  </Button>
                  <Button
                    size="sm"
                    disabled={saving}
                    onClick={() => saveExtraction(true)}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Confirm &amp; Mark Completed
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Explain This Document */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm">
                <Sparkles className="h-4 w-4 text-blue-600" />
                Explain This Document
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={explainLang}
                  onChange={(e) => setExplainLang(e.target.value as LanguageCode)}
                  className="w-40 text-xs"
                >
                  <option value="en">Simple English</option>
                  <option value="fil">Filipino</option>
                  <option value="taglish">Taglish</option>
                </Select>
                <Button size="sm" onClick={handleExplain} disabled={explaining}>
                  <Sparkles className="h-3.5 w-3.5" />
                  {explaining ? "Explaining..." : "Explain this document"}
                </Button>
              </div>

              {explanation && (
                <div className="space-y-3 rounded-xl border border-blue-200/80 bg-blue-50/40 p-4 text-xs text-slate-700">
                  <p>
                    <strong>1. What this document is:</strong> {explanation.sections.whatItIs}
                  </p>
                  <p>
                    <strong>2. Main information:</strong> {explanation.sections.mainInformation}
                  </p>
                  <div>
                    <strong>3. Important dates:</strong>
                    <ul className="mt-1 list-disc pl-5">
                      {explanation.sections.importantDates.map((d, i) => (
                        <li key={i}>{d}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <strong>4. Important amounts:</strong>
                    <ul className="mt-1 list-disc pl-5">
                      {explanation.sections.importantAmounts.map((a, i) => (
                        <li key={i}>{a}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <strong>5. Main points:</strong>
                    <ul className="mt-1 list-disc pl-5">
                      {explanation.sections.mainPoints.map((p, i) => (
                        <li key={i}>{p}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <strong>6. Possible next actions:</strong>
                    <ul className="mt-1 list-disc pl-5">
                      {explanation.sections.possibleNextActions.map((n, i) => (
                        <li key={i}>{n}</li>
                      ))}
                    </ul>
                  </div>
                  <p className="border-t border-blue-200/60 pt-2 text-[11px] text-slate-500">
                    {explanation.disclaimer}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
