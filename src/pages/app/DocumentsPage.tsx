import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  Camera,
  Download,
  ExternalLink,
  FileText,
  Grid,
  List,
  Lock,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/common/brand";
import { useWorkspace } from "@/features/workspaces/workspace-context";
import {
  BUSINESS_DOCUMENT_CATEGORIES,
  DOCUMENT_STATUS_LABELS,
  PERSONAL_DOCUMENT_CATEGORIES,
} from "@/lib/documents/document-types";
import { DOCUMENT_LIMITS } from "@/lib/documents/document-validator";
import { processPdfInBrowser } from "@/lib/documents/processors/pdf-processor";
import { formatBytes, formatManilaDateTime } from "@/lib/utilities/format";

interface DocumentListItem {
  id: string;
  workspaceId: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  category: string;
  documentType: string;
  processingStatus: string;
  pageCount: number;
  extractedSummary?: string | null;
  isDemoExtraction: boolean;
  sensitiveWarning?: string | null;
  uploadedAt: string;
}

export default function DocumentsPage() {
  const { activeWorkspace } = useWorkspace();
  const categories =
    activeWorkspace.type === "business"
      ? BUSINESS_DOCUMENT_CATEGORIES
      : PERSONAL_DOCUMENT_CATEGORIES;

  const [docs, setDocs] = useState<DocumentListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [sortBy, setSortBy] = useState("newest");

  // Upload dialog state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadCategory, setUploadCategory] = useState<string>(categories[0].id);
  const [uploadStage, setUploadStage] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        workspaceId: activeWorkspace.id,
        status: statusFilter,
        sort: sortBy,
        ...(searchQuery.trim() ? { q: searchQuery.trim() } : {}),
        ...(categoryFilter !== "all" ? { category: categoryFilter } : {}),
      });
      const res = await fetch(`/api/documents?${qs.toString()}`, {
        headers: { "X-Solvia-Demo": "true" },
        credentials: "include",
      });
      if (res.ok) {
        const data = (await res.json()) as { documents: DocumentListItem[] };
        setDocs(data.documents || []);
      }
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace.id, statusFilter, sortBy, searchQuery, categoryFilter]);

  useEffect(() => {
    setUploadCategory(categories[0].id);
    setCategoryFilter("all");
  }, [activeWorkspace.id, categories]);

  useEffect(() => {
    loadDocuments();
  }, [loadDocuments]);

  function handleFilePicked(file: File | null) {
    if (!file) return;
    setUploadError(null);
    if (file.size > DOCUMENT_LIMITS.maxFileSizeBytes) {
      setUploadError("File exceeds the 10 MB upload limit.");
      return;
    }
    setSelectedFile(file);
    setUploadOpen(true);
  }

  async function handleUploadSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedFile || uploadStage) return;
    setUploadError(null);

    try {
      const formData = new FormData();
      formData.append("workspaceId", activeWorkspace.id);
      formData.append("category", uploadCategory);
      formData.append("file", selectedFile);

      if (selectedFile.type === "application/pdf") {
        setUploadStage("Inspecting PDF pages & extracting selectable text...");
        try {
          const pdfResult = await processPdfInBrowser(selectedFile);
          formData.append("pageCount", String(pdfResult.pageCount));
          formData.append(
            "pagesMeta",
            JSON.stringify(
              pdfResult.pages.map((p) => ({
                pageNumber: p.pageNumber,
                extractedText: p.extractedText,
              }))
            )
          );
          for (const p of pdfResult.pages) {
            if (p.needsImageOcr && p.jpegBlob) {
              formData.append(`pageImage_${p.pageNumber}`, p.jpegBlob, `page_${p.pageNumber}.jpg`);
            }
          }
        } catch (pdfErr) {
          setUploadError(
            pdfErr instanceof Error
              ? pdfErr.message
              : "Could not read this PDF file. It may be corrupted or exceed 10 pages."
          );
          setUploadStage(null);
          return;
        }
      } else {
        formData.append("pageCount", "1");
      }

      setUploadStage("Uploading privately to Cloudflare R2...");
      const res = await fetch("/api/documents/upload", {
        method: "POST",
        headers: { "X-Solvia-Demo": "true" },
        credentials: "include",
        body: formData,
      });

      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        document?: DocumentListItem;
      };

      if (!res.ok) {
        setUploadError(body.error || "Document upload failed.");
        return;
      }

      setSelectedFile(null);
      setUploadOpen(false);
      await loadDocuments();
    } catch {
      setUploadError("Network error while uploading document.");
    } finally {
      setUploadStage(null);
    }
  }

  async function handleDownload(doc: DocumentListItem) {
    const res = await fetch(`/api/documents/${doc.id}/download`, {
      headers: { "X-Solvia-Demo": "true" },
      credentials: "include",
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = doc.originalFilename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleDelete(doc: DocumentListItem) {
    const res = await fetch(`/api/documents/${doc.id}`, {
      method: "DELETE",
      headers: { "X-Solvia-Demo": "true" },
      credentials: "include",
    });
    if (res.ok) {
      setDocs((prev) => prev.filter((d) => d.id !== doc.id));
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <Badge variant={activeWorkspace.type === "business" ? "navy" : "info"}>
            {activeWorkspace.name} · Private Cloudflare R2 Library
          </Badge>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-[#0f294a]">
            My Documents
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Upload, organize and understand your documents with AI.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            onChange={(e) => {
              handleFilePicked(e.target.files?.[0] || null);
              e.target.value = "";
            }}
            className="hidden"
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/jpeg,image/png"
            capture="environment"
            onChange={(e) => {
              handleFilePicked(e.target.files?.[0] || null);
              e.target.value = "";
            }}
            className="hidden"
          />
          <Button variant="outline" onClick={() => cameraInputRef.current?.click()}>
            <Camera className="h-4 w-4" />
            Scan Photo
          </Button>
          <Button onClick={() => setUploadOpen(true)}>
            <Upload className="h-4 w-4" />
            Upload Document
          </Button>
        </div>
      </div>

      {/* Privacy & Sensitive Document Notice */}
      <div className="flex items-start gap-2.5 rounded-2xl border border-blue-200/80 bg-blue-50/50 px-4 py-3 text-xs text-slate-700">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#0f294a]" />
        <p>
          <strong>Private AI Processing:</strong> Documents are validated by file signature,
          stored privately in Cloudflare R2 (never public), and processed via Cloudflare
          Queues. Do not upload government IDs, passports, bank credentials, or sensitive
          medical records in Phase 3.
        </p>
      </div>

      {/* Drag-and-Drop Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          handleFilePicked(e.dataTransfer.files?.[0] || null);
        }}
        onClick={() => fileInputRef.current?.click()}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-8 text-center transition-colors ${
          dragActive
            ? "border-[#0f294a] bg-blue-50/70"
            : "border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50/60"
        }`}
      >
        <Upload className="h-6 w-6 text-[#0f294a]" />
        <p className="mt-2 text-sm font-semibold text-slate-800">
          Drag &amp; drop a PDF, JPG, or PNG here, or click to browse
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Max 10 MB · Up to 10 PDF pages · PDF text extracted automatically before vision AI
        </p>
      </div>

      {/* Upload Dialog Panel */}
      {uploadOpen && (
        <Card className="border-[#0f294a]/30 shadow-md">
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="text-sm">Upload Document to {activeWorkspace.name}</CardTitle>
            <button
              type="button"
              onClick={() => {
                if (!uploadStage) {
                  setUploadOpen(false);
                  setSelectedFile(null);
                  setUploadError(null);
                }
              }}
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
              aria-label="Close upload dialog"
            >
              <X className="h-4 w-4" />
            </button>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleUploadSubmit} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Selected File
                  </label>
                  {selectedFile ? (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                      <p className="truncate font-semibold text-slate-900">
                        {selectedFile.name}
                      </p>
                      <p className="mt-0.5 text-slate-500">
                        {selectedFile.type || "unknown"} · {formatBytes(selectedFile.size)}
                      </p>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      Choose PDF, JPG, or PNG
                    </Button>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Document Category
                  </label>
                  <Select
                    value={uploadCategory}
                    onChange={(e) => setUploadCategory(e.target.value)}
                    disabled={Boolean(uploadStage)}
                  >
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              {uploadStage && (
                <p className="rounded-xl bg-blue-50 px-3.5 py-2.5 text-xs font-medium text-[#0f294a]">
                  {uploadStage}
                </p>
              )}

              {uploadError && (
                <p role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                  {uploadError}
                </p>
              )}

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={Boolean(uploadStage)}
                  onClick={() => {
                    setUploadOpen(false);
                    setSelectedFile(null);
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={!selectedFile || Boolean(uploadStage)}>
                  <Upload className="h-4 w-4" />
                  {uploadStage ? "Processing..." : "Upload & Analyze"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Search, Filters & View Toggle */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by filename or extracted summary..."
            className="pl-9"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-36 text-xs"
          >
            <option value="all">All Statuses</option>
            <option value="processing">Processing</option>
            <option value="needs_review">Needs Review</option>
            <option value="completed">Completed</option>
            <option value="failed">Failed</option>
          </Select>

          <Select
            aria-label="Sort documents"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="w-32 text-xs"
          >
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
            <option value="name">Name (A-Z)</option>
          </Select>

          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              className={`rounded-lg p-1.5 cursor-pointer ${
                viewMode === "grid" ? "bg-[#0f294a] text-white" : "text-slate-500"
              }`}
              aria-label="Grid view"
            >
              <Grid className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={`rounded-lg p-1.5 cursor-pointer ${
                viewMode === "list" ? "bg-[#0f294a] text-white" : "text-slate-500"
              }`}
              aria-label="List view"
            >
              <List className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Document Library */}
      {loading ? (
        <p className="text-xs text-slate-500">Loading documents from Cloudflare D1...</p>
      ) : docs.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-5 w-5" />}
          title="No documents found"
          description="Upload a PDF, receipt, bill, or invoice above to extract and review fields with AI."
          action={
            <Button size="sm" onClick={() => setUploadOpen(true)}>
              <Upload className="h-4 w-4" />
              Upload First Document
            </Button>
          }
        />
      ) : viewMode === "grid" ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {docs.map((doc) => {
            const st = DOCUMENT_STATUS_LABELS[doc.processingStatus] || {
              label: doc.processingStatus,
              tone: "default" as const,
            };
            return (
              <Card key={doc.id} className="flex flex-col justify-between">
                <CardContent className="space-y-3 p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        to={`/app/documents/${doc.id}`}
                        className="block truncate text-sm font-semibold text-[#0f294a] hover:underline"
                      >
                        {doc.originalFilename}
                      </Link>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {doc.documentType.replace("_", " ")} · {formatBytes(doc.fileSize)} ·{" "}
                        {doc.pageCount} page(s)
                      </p>
                    </div>
                    <Badge variant={st.tone}>{st.label}</Badge>
                  </div>

                  {doc.sensitiveWarning && (
                    <div className="flex items-start gap-1.5 rounded-lg bg-amber-50 p-2 text-[11px] text-amber-900">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{doc.sensitiveWarning}</span>
                    </div>
                  )}

                  <p className="line-clamp-3 text-xs text-slate-600">
                    {doc.extractedSummary || "Waiting for AI document extraction..."}
                  </p>

                  <div className="flex items-center justify-between border-t border-slate-100 pt-3">
                    <span className="text-[11px] text-slate-400">
                      {formatManilaDateTime(doc.uploadedAt)}
                    </span>
                    <div className="flex items-center gap-1">
                      <Link to={`/app/documents/${doc.id}`}>
                        <Button size="sm" variant="outline">
                          <ExternalLink className="h-3.5 w-3.5" />
                          Review
                        </Button>
                      </Link>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDownload(doc)}
                        aria-label={`Download ${doc.originalFilename}`}
                      >
                        <Download className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDelete(doc)}
                        aria-label={`Delete ${doc.originalFilename}`}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card>
          <CardContent className="divide-y divide-slate-100 p-0">
            {docs.map((doc) => {
              const st = DOCUMENT_STATUS_LABELS[doc.processingStatus] || {
                label: doc.processingStatus,
                tone: "default" as const,
              };
              return (
                <div
                  key={doc.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
                >
                  <div className="min-w-0 flex-1">
                    <Link
                      to={`/app/documents/${doc.id}`}
                      className="truncate text-sm font-semibold text-[#0f294a] hover:underline"
                    >
                      {doc.originalFilename}
                    </Link>
                    <p className="text-xs text-slate-500">
                      {doc.documentType.replace("_", " ")} · {formatBytes(doc.fileSize)} ·{" "}
                      {formatManilaDateTime(doc.uploadedAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={st.tone}>{st.label}</Badge>
                    <Link to={`/app/documents/${doc.id}`}>
                      <Button size="sm" variant="outline">
                        Review
                      </Button>
                    </Link>
                    <Button size="sm" variant="ghost" onClick={() => handleDownload(doc)}>
                      <Download className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => handleDelete(doc)}>
                      <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
