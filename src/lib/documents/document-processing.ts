import { and, desc, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { DocumentQueueMessage, Env } from "../../../worker-configuration";
import {
  aiUsage,
  documentExtractions,
  documentPages,
  documentProcessingJobs,
  documents,
  schema,
} from "../../../worker/db/schema";
import { analyzeDocumentContent } from "./processors/ai-document-analyzer";
import type { DocumentKind } from "./document-types";

/**
 * Idempotent document processing job executor (used by Cloudflare Queues consumer
 * and local dev synchronous fallback).
 *
 * Security & Idempotency Guarantees:
 * 1. Verifies the document still exists and has NOT been deleted or marked deletion_pending.
 * 2. Prevents duplicate extraction if the job is already completed or superseded.
 * 3. Never recreates extracted data for a deleted document on queue retry.
 */
export async function executeDocumentProcessingJob(
  env: Env,
  payload: DocumentQueueMessage
): Promise<{ status: "completed" | "skipped_deleted" | "skipped_duplicate" | "failed" }> {
  const db = drizzle(env.DB, { schema });
  const docId = payload.document_id || payload.documentId;
  const wsId = payload.workspace_id || payload.workspaceId;
  const jobId = payload.processing_job_id;

  if (!docId || !wsId) {
    return { status: "failed" };
  }

  // 1. Check document still exists and is NOT deleted / deletion_pending
  const docRows = await db
    .select()
    .from(documents)
    .where(and(eq(documents.id, docId), eq(documents.workspaceId, wsId)))
    .limit(1);

  const doc = docRows[0];
  if (
    !doc ||
    doc.deletedAt !== null ||
    doc.processingStatus === "deleted" ||
    doc.processingStatus === "deletion_pending"
  ) {
    if (jobId) {
      await db
        .update(documentProcessingJobs)
        .set({ status: "cancelled", updatedAt: new Date().toISOString() })
        .where(eq(documentProcessingJobs.id, jobId))
        .catch(() => null);
    }
    return { status: "skipped_deleted" };
  }

  // 2. Duplicate job protection
  if (jobId) {
    const jobRows = await db
      .select()
      .from(documentProcessingJobs)
      .where(eq(documentProcessingJobs.id, jobId))
      .limit(1);
    const job = jobRows[0];
    if (job && (job.status === "completed" || job.status === "cancelled")) {
      return { status: "skipped_duplicate" };
    }

    const startIso = new Date().toISOString();
    await db
      .update(documentProcessingJobs)
      .set({
        status: "processing",
        attempts: (job?.attempts ?? 0) + 1,
        startedAt: startIso,
        updatedAt: startIso,
      })
      .where(eq(documentProcessingJobs.id, jobId));
  }

  await db
    .update(documents)
    .set({ processingStatus: "processing", updatedAt: new Date().toISOString() })
    .where(and(eq(documents.id, docId), eq(documents.workspaceId, wsId), isNull(documents.deletedAt)));

  try {
    // 3. Retrieve original R2 object and any extracted page text from D1
    const storageKey = doc.storageKey || doc.r2Key;
    const objHead = await env.R2.head(storageKey);
    if (!objHead) {
      throw new Error("R2_OBJECT_MISSING");
    }

    const pageRows = await db
      .select()
      .from(documentPages)
      .where(and(eq(documentPages.documentId, docId), eq(documentPages.workspaceId, wsId)));

    const combinedText = pageRows
      .map((p) => p.extractedText || "")
      .filter(Boolean)
      .join("\n\n");

    const analysis = await analyzeDocumentContent(env, {
      fileName: doc.originalFilename || doc.fileName,
      documentType: (doc.documentType as DocumentKind) || "general_document",
      extractedText: combinedText || undefined,
    });

    // Re-verify document was NOT deleted while AI was running!
    const freshDocRows = await db
      .select({ deletedAt: documents.deletedAt, processingStatus: documents.processingStatus })
      .from(documents)
      .where(eq(documents.id, docId))
      .limit(1);

    if (
      !freshDocRows[0] ||
      freshDocRows[0].deletedAt !== null ||
      freshDocRows[0].processingStatus === "deleted" ||
      freshDocRows[0].processingStatus === "deletion_pending"
    ) {
      return { status: "skipped_deleted" };
    }

    // Determine next extraction version
    const latestExt = await db
      .select({ extractionVersion: documentExtractions.extractionVersion })
      .from(documentExtractions)
      .where(eq(documentExtractions.documentId, docId))
      .orderBy(desc(documentExtractions.extractionVersion))
      .limit(1);
    const nextVersion = (latestExt[0]?.extractionVersion ?? 0) + 1;

    const doneIso = new Date().toISOString();
    await db.insert(documentExtractions).values({
      id: crypto.randomUUID(),
      documentId: docId,
      workspaceId: wsId,
      extractionVersion: nextVersion,
      extractedDataJson: JSON.stringify(analysis.extraction),
      summary: analysis.extraction.summary,
      language: doc.language || "en",
      reviewStatus: "awaiting_review",
      isDemoExtraction: analysis.isDemo,
      modelId: analysis.modelId,
      warningsJson: JSON.stringify(analysis.extraction.warnings || []),
      createdAt: doneIso,
      updatedAt: doneIso,
    });

    await db
      .update(documents)
      .set({
        processingStatus: "awaiting_review",
        extractedSummary: analysis.extraction.summary,
        extractedFields: JSON.stringify(analysis.extraction.fields),
        isDemoExtraction: analysis.isDemo,
        updatedAt: doneIso,
      })
      .where(and(eq(documents.id, docId), eq(documents.workspaceId, wsId)));

    if (jobId) {
      await db
        .update(documentProcessingJobs)
        .set({ status: "completed", completedAt: doneIso, updatedAt: doneIso })
        .where(eq(documentProcessingJobs.id, jobId));
    }

    // Track AI processing usage in D1
    await db.insert(aiUsage).values({
      id: crypto.randomUUID(),
      workspaceId: wsId,
      userId: doc.ownerUserId || doc.uploadedBy,
      provider: analysis.isDemo ? "mock" : "workers_ai",
      model: analysis.modelId,
      modelId: analysis.modelId,
      requestStatus: "completed",
      inputTokens: Math.max(50, Math.ceil((combinedText.length || 400) / 4)),
      outputTokens: Math.max(80, Math.ceil(analysis.extraction.summary.length / 4)),
      estimatedCostUsd: 0,
      estimatedCost: analysis.isDemo ? 0 : null,
      isDemo: analysis.isDemo,
      createdAt: doneIso,
      updatedAt: doneIso,
    });

    return { status: "completed" };
  } catch (err) {
    const failIso = new Date().toISOString();
    const errorCode = err instanceof Error ? err.message.slice(0, 60) : "PROCESSING_FAILED";
    await db
      .update(documents)
      .set({ processingStatus: "failed", updatedAt: failIso })
      .where(and(eq(documents.id, docId), eq(documents.workspaceId, wsId)));

    if (jobId) {
      await db
        .update(documentProcessingJobs)
        .set({ status: "failed", errorCode, updatedAt: failIso })
        .where(eq(documentProcessingJobs.id, jobId));
    }
    return { status: "failed" };
  }
}
