import { Hono } from "hono";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import type { Env } from "../../../worker-configuration";
import {
  documentExtractions,
  documentPages,
  documentProcessingJobs,
  documents,
  schema,
} from "../../../worker/db/schema";
import {
  requireAuthMiddleware,
  type AuthVariables,
} from "../middleware/auth-middleware";
import { requireWorkspaceMembership } from "../permissions/workspace-permissions";
import { AuthorizationError } from "../../../worker/lib/auth-guard";
import { getActiveWorkspace } from "../workspaces/workspace-service";
import { recordWorkspaceAudit } from "../audit/audit-service";
import { checkKvRateLimit } from "../../../worker/lib/rate-limit";
import {
  BUSINESS_DOCUMENT_CATEGORIES,
  PERSONAL_DOCUMENT_CATEGORIES,
  type DocumentKind,
  type StructuredDocumentExtraction,
} from "../../lib/documents/document-types";
import {
  computeSha256Hex,
  detectSensitiveDocumentWarning,
  validateUploadMetadataAndBytes,
} from "../../lib/documents/document-validator";
import {
  buildDocumentPageImageR2Key,
  buildOriginalDocumentR2Key,
} from "../../lib/documents/document-storage";
import {
  buildDocumentExplanation,
  runArithmeticValidation,
  structuredExtractionSchema,
} from "../../lib/documents/document-extraction";
import { executeDocumentProcessingJob } from "../../lib/documents/document-processing";
import { sanitizeFileName } from "../../lib/security/sanitize";
import type { LanguageCode } from "@/types/domain";

export const documentRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

documentRoutes.use("*", requireAuthMiddleware);

const explainSchema = z.object({
  language: z.enum(["en", "fil", "taglish"]).default("en"),
});

const patchExtractionSchema = z.object({
  extraction: structuredExtractionSchema.optional(),
  category: z.string().trim().min(1).max(60).optional(),
  confirm: z.boolean().optional(),
});

function inferDocumentTypeFromCategory(category: string): DocumentKind {
  const all = [...PERSONAL_DOCUMENT_CATEGORIES, ...BUSINESS_DOCUMENT_CATEGORIES];
  const found = all.find((c) => c.id === category);
  if (found) return found.documentType;
  if (category === "receipt") return "receipt";
  if (category === "invoice") return "invoice";
  return "general_document";
}

async function authorizeDocumentAccess(
  db: ReturnType<typeof drizzle<typeof schema>>,
  authUser: AuthVariables["authUser"],
  documentId: string
) {
  const rows = await db
    .select()
    .from(documents)
    .where(and(eq(documents.id, documentId), isNull(documents.deletedAt)))
    .limit(1);

  const doc = rows[0];
  if (!doc || doc.processingStatus === "deleted") {
    throw new AuthorizationError(404, "Document not found.");
  }

  // Strictly verify user belongs to the document's workspace (prevents IDOR!)
  const wsCtx = await requireWorkspaceMembership(db, authUser, doc.workspaceId);
  return { doc, wsCtx };
}

// =============================================================================
// 1. Categories (MUST be before /:id)
// =============================================================================
documentRoutes.get("/categories", (c) => {
  return c.json({
    personal: PERSONAL_DOCUMENT_CATEGORIES,
    business: BUSINESS_DOCUMENT_CATEGORIES,
  });
});

// =============================================================================
// 2. List & Search Documents (Strictly Workspace-Scoped)
// =============================================================================
documentRoutes.get("/", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");

  let targetWsId = c.req.query("workspaceId");
  if (!targetWsId) {
    const active = await getActiveWorkspace(db, authUser);
    targetWsId = active.activeWorkspace?.id;
  }
  if (!targetWsId) {
    return c.json({ documents: [] });
  }

  const wsCtx = await requireWorkspaceMembership(db, authUser, targetWsId);
  const categoryFilter = c.req.query("category");
  const statusFilter = c.req.query("status");
  const q = c.req.query("q")?.trim().toLowerCase() || "";
  const sort = c.req.query("sort") || "newest";

  const rows = await db
    .select()
    .from(documents)
    .where(and(eq(documents.workspaceId, wsCtx.workspaceId), isNull(documents.deletedAt)))
    .orderBy(sort === "oldest" ? asc(documents.createdAt) : desc(documents.createdAt));

  let filtered = rows.filter((d) => d.processingStatus !== "deleted");
  if (categoryFilter && categoryFilter !== "all") {
    filtered = filtered.filter((d) => d.category === categoryFilter);
  }
  if (statusFilter && statusFilter !== "all") {
    filtered = filtered.filter((d) => {
      if (statusFilter === "needs_review") {
        return d.processingStatus === "awaiting_review" || d.processingStatus === "demo_extracted";
      }
      if (statusFilter === "processing") {
        return d.processingStatus === "queued" || d.processingStatus === "processing";
      }
      return d.processingStatus === statusFilter;
    });
  }
  if (q) {
    filtered = filtered.filter((d) => {
      const hay = `${d.originalFilename || d.fileName} ${d.extractedSummary || ""} ${d.category}`.toLowerCase();
      return hay.includes(q);
    });
  }
  if (sort === "name") {
    filtered.sort((a, b) =>
      (a.originalFilename || a.fileName).localeCompare(b.originalFilename || b.fileName)
    );
  }

  return c.json({
    documents: filtered.map((d) => ({
      id: d.id,
      workspaceId: d.workspaceId,
      originalFilename: d.originalFilename || d.fileName,
      mimeType: d.mimeType,
      fileSize: d.fileSize ?? d.sizeBytes,
      category: d.category,
      documentType: d.documentType,
      processingStatus: d.processingStatus,
      pageCount: d.pageCount,
      language: d.language,
      extractedSummary: d.extractedSummary,
      isDemoExtraction: d.isDemoExtraction,
      sensitiveWarning: d.sensitiveWarning,
      uploadedAt: d.uploadedAt || d.createdAt,
      updatedAt: d.updatedAt,
    })),
  });
});

// =============================================================================
// 3. Upload Document (Magic-Byte Validation + Private R2 + D1 + Queue)
// =============================================================================
documentRoutes.post("/upload", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");

  const limit = await checkKvRateLimit(c.env, `doc_upload:${authUser.id}`, 20, 60);
  if (!limit.allowed) {
    return c.json({ error: "Upload rate limit reached. Please wait a moment." }, 429);
  }

  const formData = await c.req.formData().catch(() => null);
  if (!formData) {
    return c.json({ error: "Expected multipart/form-data upload." }, 400);
  }

  let workspaceId = String(formData.get("workspaceId") || "").trim();
  if (!workspaceId) {
    const active = await getActiveWorkspace(db, authUser);
    workspaceId = active.activeWorkspace?.id || "";
  }
  const wsCtx = await requireWorkspaceMembership(db, authUser, workspaceId);

  const rawFile = formData.get("file");
  const isFileLike = (
    v: unknown
  ): v is { name: string; type: string; size: number; arrayBuffer: () => Promise<ArrayBuffer> } =>
    typeof v === "object" && v !== null && "arrayBuffer" in v && "name" in v && "type" in v && "size" in v;

  if (!isFileLike(rawFile)) {
    return c.json({ error: "A document file is required." }, 400);
  }

  const pageCountRaw = Number(formData.get("pageCount") || 1);
  const pageCount = Number.isFinite(pageCountRaw) ? Math.floor(pageCountRaw) : 1;
  const arrayBuffer = await rawFile.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);

  const validation = validateUploadMetadataAndBytes({
    fileName: rawFile.name,
    declaredMime: rawFile.type,
    sizeBytes: bytes.byteLength,
    bytes,
    pageCount,
  });

  if (!validation.valid || !validation.detectedMime) {
    return c.json({ error: validation.error || "Invalid document file." }, 400);
  }

  const category = String(formData.get("category") || "other").trim();
  const documentType = inferDocumentTypeFromCategory(category);
  const docId = crypto.randomUUID();
  const storageKey = buildOriginalDocumentR2Key(authUser.id, wsCtx.workspaceId, docId);
  const checksum = await computeSha256Hex(bytes);
  const nowIso = new Date().toISOString();

  // Parse optional client-extracted PDF page text metadata
  let clientPages: Array<{ pageNumber: number; extractedText?: string }> = [];
  const rawPagesJson = formData.get("pagesMeta");
  if (typeof rawPagesJson === "string" && rawPagesJson.trim()) {
    try {
      const parsedPages = JSON.parse(rawPagesJson) as Array<{
        pageNumber: number;
        extractedText?: string;
      }>;
      if (Array.isArray(parsedPages)) clientPages = parsedPages.slice(0, 10);
    } catch {
      // Ignore invalid client metadata
    }
  }

  const combinedText = clientPages.map((p) => p.extractedText || "").join(" ");
  const sensitiveWarning = detectSensitiveDocumentWarning(rawFile.name, combinedText);

  // Store original file privately in Cloudflare R2 (never using user-supplied path)
  await c.env.R2.put(storageKey, arrayBuffer, {
    httpMetadata: { contentType: validation.detectedMime },
    customMetadata: {
      documentId: docId,
      workspaceId: wsCtx.workspaceId,
      ownerUserId: authUser.id,
      checksum,
    },
  });

  // Persist document record in D1
  // Note: legacy `category` CHECK in 0001 accepts receipt|invoice|personal_note|business_record|other;
  // map safely while keeping rich category in `document_type` / metadata if needed
  const legacyCategory =
    documentType === "receipt"
      ? "receipt"
      : documentType === "invoice"
      ? "invoice"
      : wsCtx.workspaceType === "business"
      ? "business_record"
      : "personal_note";

  await db.insert(documents).values({
    id: docId,
    workspaceId: wsCtx.workspaceId,
    uploadedBy: authUser.id,
    ownerUserId: authUser.id,
    fileName: rawFile.name,
    originalFilename: rawFile.name,
    r2Key: storageKey,
    storageKey,
    mimeType: validation.detectedMime,
    sizeBytes: bytes.byteLength,
    fileSize: bytes.byteLength,
    checksum,
    category: legacyCategory,
    documentType,
    processingStatus: "queued",
    pageCount,
    language: "en",
    isDemoExtraction: (c.env.DOCUMENT_AI_MODE || "mock") !== "live",
    sensitiveWarning,
    uploadedAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  // Store page records + any scanned page JPEG uploads to private R2
  for (let p = 1; p <= pageCount; p++) {
    const pageMeta = clientPages.find((cp) => cp.pageNumber === p);
    const pageImg = formData.get(`pageImage_${p}`);
    let pageImageKey: string | null = null;

    if (isFileLike(pageImg) && pageImg.size > 0 && pageImg.size <= 3 * 1024 * 1024) {
      pageImageKey = buildDocumentPageImageR2Key(authUser.id, wsCtx.workspaceId, docId, p);
      await c.env.R2.put(pageImageKey, await pageImg.arrayBuffer(), {
        httpMetadata: { contentType: "image/jpeg" },
      });
    }

    await db.insert(documentPages).values({
      id: crypto.randomUUID(),
      documentId: docId,
      workspaceId: wsCtx.workspaceId,
      pageNumber: p,
      extractedText: pageMeta?.extractedText?.slice(0, 12000) || null,
      pageImageKey,
      extractionStatus: pageMeta?.extractedText
        ? "text_extracted"
        : pageImageKey
        ? "image_rendered"
        : "pending",
      createdAt: nowIso,
    });
  }

  // Create processing job & enqueue minimal identifier-only message to Cloudflare Queues
  const jobId = crypto.randomUUID();
  await db.insert(documentProcessingJobs).values({
    id: jobId,
    documentId: docId,
    workspaceId: wsCtx.workspaceId,
    status: "queued",
    attempts: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  const queueMessage = {
    document_id: docId,
    workspace_id: wsCtx.workspaceId,
    owner_user_id: authUser.id,
    processing_job_id: jobId,
  };

  if (c.env.SOLVIA_DOCUMENT_QUEUE) {
    await c.env.SOLVIA_DOCUMENT_QUEUE.send(queueMessage).catch(() => null);
  }

  // In local mock mode, execute the idempotent job immediately so local dev preview works seamlessly
  if ((c.env.DOCUMENT_AI_MODE || "mock") === "mock") {
    await executeDocumentProcessingJob(c.env, queueMessage);
  }

  await recordWorkspaceAudit(db, {
    actorUserId: authUser.id,
    workspaceId: wsCtx.workspaceId,
    action: "document.uploaded",
    resourceType: "document",
    resourceId: docId,
    metadata: { fileSize: bytes.byteLength, mimeType: validation.detectedMime, pageCount },
  });

  const fresh = await db.select().from(documents).where(eq(documents.id, docId)).limit(1);
  return c.json(
    {
      document: {
        id: fresh[0].id,
        workspaceId: fresh[0].workspaceId,
        originalFilename: fresh[0].originalFilename || fresh[0].fileName,
        mimeType: fresh[0].mimeType,
        fileSize: fresh[0].fileSize ?? fresh[0].sizeBytes,
        category: fresh[0].category,
        documentType: fresh[0].documentType,
        processingStatus: fresh[0].processingStatus,
        pageCount: fresh[0].pageCount,
        extractedSummary: fresh[0].extractedSummary,
        isDemoExtraction: fresh[0].isDemoExtraction,
        sensitiveWarning: fresh[0].sensitiveWarning,
        uploadedAt: fresh[0].uploadedAt || fresh[0].createdAt,
      },
      jobId,
    },
    201
  );
});

// =============================================================================
// 4. Single Document Metadata, Status, Preview & Download
// =============================================================================
documentRoutes.get("/:id", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const { doc } = await authorizeDocumentAccess(db, authUser, c.req.param("id"));

  const pages = await db
    .select()
    .from(documentPages)
    .where(and(eq(documentPages.documentId, doc.id), eq(documentPages.workspaceId, doc.workspaceId)))
    .orderBy(asc(documentPages.pageNumber));

  return c.json({
    document: {
      id: doc.id,
      workspaceId: doc.workspaceId,
      originalFilename: doc.originalFilename || doc.fileName,
      mimeType: doc.mimeType,
      fileSize: doc.fileSize ?? doc.sizeBytes,
      category: doc.category,
      documentType: doc.documentType,
      processingStatus: doc.processingStatus,
      pageCount: doc.pageCount,
      language: doc.language,
      extractedSummary: doc.extractedSummary,
      isDemoExtraction: doc.isDemoExtraction,
      sensitiveWarning: doc.sensitiveWarning,
      uploadedAt: doc.uploadedAt || doc.createdAt,
      updatedAt: doc.updatedAt,
    },
    pages,
  });
});

documentRoutes.get("/:id/status", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const { doc } = await authorizeDocumentAccess(db, authUser, c.req.param("id"));

  const latestJob = await db
    .select()
    .from(documentProcessingJobs)
    .where(eq(documentProcessingJobs.documentId, doc.id))
    .orderBy(desc(documentProcessingJobs.createdAt))
    .limit(1);

  return c.json({
    documentId: doc.id,
    processingStatus: doc.processingStatus,
    latestJob: latestJob[0] || null,
  });
});

documentRoutes.get("/:id/preview", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const { doc } = await authorizeDocumentAccess(db, authUser, c.req.param("id"));

  const obj = await c.env.R2.get(doc.storageKey || doc.r2Key);
  if (!obj) {
    return c.json({ error: "Document object not found in private R2 storage." }, 404);
  }

  return new Response(obj.body, {
    headers: {
      "Content-Type": doc.mimeType,
      "Content-Disposition": `inline; filename="${sanitizeFileName(doc.originalFilename || doc.fileName)}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox",
    },
  });
});

documentRoutes.get("/:id/download", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const { doc } = await authorizeDocumentAccess(db, authUser, c.req.param("id"));

  const obj = await c.env.R2.get(doc.storageKey || doc.r2Key);
  if (!obj) {
    return c.json({ error: "Document object not found in private R2 storage." }, 404);
  }

  return new Response(obj.body, {
    headers: {
      "Content-Type": doc.mimeType,
      "Content-Disposition": `attachment; filename="${sanitizeFileName(doc.originalFilename || doc.fileName)}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

// =============================================================================
// 5. Extractions (GET & PATCH), Explain (POST), Reprocess (POST), Delete (DELETE)
// =============================================================================
documentRoutes.get("/:id/extractions", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const { doc } = await authorizeDocumentAccess(db, authUser, c.req.param("id"));

  const rows = await db
    .select()
    .from(documentExtractions)
    .where(
      and(
        eq(documentExtractions.documentId, doc.id),
        eq(documentExtractions.workspaceId, doc.workspaceId)
      )
    )
    .orderBy(desc(documentExtractions.extractionVersion));

  return c.json({
    extractions: rows.map((r) => ({
      id: r.id,
      version: r.extractionVersion,
      data: JSON.parse(r.extractedDataJson) as StructuredDocumentExtraction,
      summary: r.summary,
      language: r.language,
      reviewStatus: r.reviewStatus,
      isDemoExtraction: r.isDemoExtraction,
      modelId: r.modelId,
      warnings: JSON.parse(r.warningsJson || "[]") as string[],
      updatedAt: r.updatedAt,
    })),
  });
});

documentRoutes.patch("/:id/extractions", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const { doc } = await authorizeDocumentAccess(db, authUser, c.req.param("id"));

  const body = await c.req.json().catch(() => null);
  const parsed = patchExtractionSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: "Invalid extraction update.", details: parsed.error.flatten().fieldErrors },
      400
    );
  }

  const latestRows = await db
    .select()
    .from(documentExtractions)
    .where(
      and(
        eq(documentExtractions.documentId, doc.id),
        eq(documentExtractions.workspaceId, doc.workspaceId)
      )
    )
    .orderBy(desc(documentExtractions.extractionVersion))
    .limit(1);

  if (!latestRows[0]) {
    return c.json({ error: "No extraction exists for this document yet." }, 404);
  }

  const nowIso = new Date().toISOString();
  const nextExtraction = parsed.data.extraction
    ? runArithmeticValidation(parsed.data.extraction as StructuredDocumentExtraction)
    : (JSON.parse(latestRows[0].extractedDataJson) as StructuredDocumentExtraction);

  const nextReviewStatus = parsed.data.confirm ? "confirmed" : "edited";

  await db
    .update(documentExtractions)
    .set({
      extractedDataJson: JSON.stringify(nextExtraction),
      summary: nextExtraction.summary,
      warningsJson: JSON.stringify(nextExtraction.warnings || []),
      reviewStatus: nextReviewStatus,
      updatedAt: nowIso,
    })
    .where(eq(documentExtractions.id, latestRows[0].id));

  await db
    .update(documents)
    .set({
      ...(parsed.data.confirm ? { processingStatus: "completed" } : {}),
      extractedSummary: nextExtraction.summary,
      extractedFields: JSON.stringify(nextExtraction.fields),
      updatedAt: nowIso,
    })
    .where(eq(documents.id, doc.id));

  await recordWorkspaceAudit(db, {
    actorUserId: authUser.id,
    workspaceId: doc.workspaceId,
    action: parsed.data.confirm ? "document.extraction_confirmed" : "document.extraction_edited",
    resourceType: "document",
    resourceId: doc.id,
  });

  return c.json({
    saved: true,
    reviewStatus: nextReviewStatus,
    extraction: nextExtraction,
  });
});

documentRoutes.post("/:id/explain", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const { doc } = await authorizeDocumentAccess(db, authUser, c.req.param("id"));

  const body = await c.req.json().catch(() => ({}));
  const parsed = explainSchema.safeParse(body);
  const lang: LanguageCode = parsed.success ? parsed.data.language : "en";

  const latestRows = await db
    .select()
    .from(documentExtractions)
    .where(
      and(
        eq(documentExtractions.documentId, doc.id),
        eq(documentExtractions.workspaceId, doc.workspaceId)
      )
    )
    .orderBy(desc(documentExtractions.extractionVersion))
    .limit(1);

  if (!latestRows[0]) {
    return c.json({ error: "Document extraction is not ready yet." }, 400);
  }

  const extraction = JSON.parse(latestRows[0].extractedDataJson) as StructuredDocumentExtraction;
  const explanation = buildDocumentExplanation(
    extraction,
    doc.originalFilename || doc.fileName,
    lang,
    Boolean(latestRows[0].isDemoExtraction)
  );

  return c.json({ explanation });
});

documentRoutes.post("/:id/reprocess", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const { doc } = await authorizeDocumentAccess(db, authUser, c.req.param("id"));

  const jobId = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  await db.insert(documentProcessingJobs).values({
    id: jobId,
    documentId: doc.id,
    workspaceId: doc.workspaceId,
    status: "queued",
    attempts: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  await db
    .update(documents)
    .set({ processingStatus: "queued", updatedAt: nowIso })
    .where(eq(documents.id, doc.id));

  const msg = {
    document_id: doc.id,
    workspace_id: doc.workspaceId,
    owner_user_id: authUser.id,
    processing_job_id: jobId,
  };

  if (c.env.SOLVIA_DOCUMENT_QUEUE) {
    await c.env.SOLVIA_DOCUMENT_QUEUE.send(msg).catch(() => null);
  }
  if ((c.env.DOCUMENT_AI_MODE || "mock") === "mock") {
    await executeDocumentProcessingJob(c.env, msg);
  }

  return c.json({ queued: true, jobId });
});

documentRoutes.delete("/:id", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const { doc } = await authorizeDocumentAccess(db, authUser, c.req.param("id"));

  const nowIso = new Date().toISOString();
  // 1. Mark deletion_pending immediately so any in-flight queue job stops
  await db
    .update(documents)
    .set({ processingStatus: "deletion_pending", updatedAt: nowIso })
    .where(eq(documents.id, doc.id));

  // 2. Delete original R2 object and all page images from R2
  const pages = await db
    .select({ pageImageKey: documentPages.pageImageKey })
    .from(documentPages)
    .where(eq(documentPages.documentId, doc.id));

  await c.env.R2.delete(doc.storageKey || doc.r2Key);
  for (const p of pages) {
    if (p.pageImageKey) {
      await c.env.R2.delete(p.pageImageKey);
    }
  }

  // 3. Cancel pending processing jobs & remove extraction/page rows + mark document deleted
  await db
    .update(documentProcessingJobs)
    .set({ status: "cancelled", updatedAt: nowIso })
    .where(eq(documentProcessingJobs.documentId, doc.id));

  await db.delete(documentExtractions).where(eq(documentExtractions.documentId, doc.id));
  await db.delete(documentPages).where(eq(documentPages.documentId, doc.id));

  await db
    .update(documents)
    .set({
      processingStatus: "deleted",
      deletedAt: nowIso,
      extractedSummary: null,
      extractedFields: null,
      updatedAt: nowIso,
    })
    .where(eq(documents.id, doc.id));

  await recordWorkspaceAudit(db, {
    actorUserId: authUser.id,
    workspaceId: doc.workspaceId,
    action: "document.deleted",
    resourceType: "document",
    resourceId: doc.id,
  });

  return c.json({ deleted: true, id: doc.id, status: "deleted" });
});
