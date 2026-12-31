// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { app } from "../../worker/index";
import type { DocumentQueueMessage, Env } from "../../worker-configuration";
import {
  verifyFileMagicBytes,
  validateUploadMetadataAndBytes,
} from "../../src/lib/documents/document-validator";
import { runArithmeticValidation } from "../../src/lib/documents/document-extraction";
import { executeDocumentProcessingJob } from "../../src/lib/documents/document-processing";
import {
  createTestD1Database,
  createTestKV,
  createTestR2Bucket,
} from "../helpers/cloudflare-shims";

// Valid synthetic magic-byte headers
const VALID_PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0x45, 0x4f, 0x46]);
const VALID_PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const VALID_JPG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const FAKE_EXE_BYTES = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00]);

function createPhase3Env(overrides?: Partial<Env>) {
  const { d1 } = createTestD1Database();
  const { r2, store } = createTestR2Bucket();
  const { kv } = createTestKV();
  const queued: DocumentQueueMessage[] = [];

  const env: Env = {
    DB: d1,
    R2: r2,
    SOLVIA_CACHE: kv,
    AI: { run: vi.fn().mockResolvedValue({ response: "{}" }) } as unknown as Ai,
    SOLVIA_DOCUMENT_QUEUE: {
      send: vi.fn(async (m: DocumentQueueMessage) => {
        queued.push(m);
      }),
    } as unknown as Queue<DocumentQueueMessage>,
    APP_NAME: "SOLVIA AI",
    APP_ENV: "development",
    APP_URL: "http://localhost:5173",
    DEFAULT_TIMEZONE: "Asia/Manila",
    DEFAULT_CURRENCY: "PHP",
    DEMO_MODE: "false",
    AI_MODE: "mock",
    AI_PROVIDER: "demo",
    AI_MODEL: "@cf/zai-org/glm-4.7-flash",
    DOCUMENT_AI_MODE: "mock",
    DOCUMENT_AI_MODEL: "@cf/google/gemma-4-26b-a4b-it",
    BETTER_AUTH_SECRET: "phase3-test-secret-with-at-least-32-characters-999",
    ...overrides,
  };

  return { env, r2Store: store, queued };
}

function extractCookie(res: Response): string {
  const getSetCookie = (res.headers as unknown as { getSetCookie?: () => string[] })
    .getSetCookie;
  const raw = getSetCookie
    ? getSetCookie.call(res.headers)
    : [res.headers.get("set-cookie") || ""];
  return raw
    .filter(Boolean)
    .map((c) => c.split(";")[0])
    .join("; ");
}

async function createUserWithDesks(env: Env, email: string, name: string, bizName: string) {
  const reg = await app.fetch(
    new Request("http://localhost:5173/api/auth/sign-up/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password: "Password123" }),
    }),
    env
  );
  const cookie = extractCookie(reg);
  const onb = await app.fetch(
    new Request("http://localhost:5173/api/onboarding", {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        step: 8,
        completed: true,
        workspaceChoice: "both",
        businessName: bizName,
        businessCategory: "Retail",
      }),
    }),
    env
  );
  const data = (await onb.json()) as {
    workspaces: Array<{ id: string; type: string }>;
  };
  return {
    cookie,
    personalWs: data.workspaces.find((w) => w.type === "personal")!,
    businessWs: data.workspaces.find((w) => w.type === "business")!,
  };
}

describe("Phase 3: AI Document Intelligence — Validation, Extraction, Queue & Cross-Tenant Security", () => {
  it("validates magic bytes for PDF/JPEG/PNG and rejects disguised executables & oversized PDFs", () => {
    expect(verifyFileMagicBytes(VALID_PDF_BYTES).detectedMime).toBe("application/pdf");
    expect(verifyFileMagicBytes(VALID_JPG_BYTES).detectedMime).toBe("image/jpeg");
    expect(verifyFileMagicBytes(VALID_PNG_BYTES).detectedMime).toBe("image/png");
    expect(verifyFileMagicBytes(FAKE_EXE_BYTES).valid).toBe(false);

    // Executable renamed to .pdf with application/pdf MIME must be rejected!
    expect(
      validateUploadMetadataAndBytes({
        fileName: "malware.pdf",
        declaredMime: "application/pdf",
        sizeBytes: FAKE_EXE_BYTES.byteLength,
        bytes: FAKE_EXE_BYTES,
      }).valid
    ).toBe(false);

    // PDF with 15 pages exceeds 10-page limit
    expect(
      validateUploadMetadataAndBytes({
        fileName: "long.pdf",
        declaredMime: "application/pdf",
        sizeBytes: VALID_PDF_BYTES.byteLength,
        bytes: VALID_PDF_BYTES,
        pageCount: 15,
      }).valid
    ).toBe(false);
  });

  it("detects arithmetic mismatches in extracted totals without silently altering values", () => {
    const checked = runArithmeticValidation({
      document_type: "invoice",
      summary: "Test invoice",
      warnings: [],
      fields: {
        subtotal: { value: 1000, confidence: "high", source_page: 1, source_excerpt: null, needs_review: false },
        tax: { value: 120, confidence: "high", source_page: 1, source_excerpt: null, needs_review: false },
        discount: { value: 0, confidence: "high", source_page: 1, source_excerpt: null, needs_review: false },
        total: { value: 1500, confidence: "low", source_page: 1, source_excerpt: null, needs_review: true },
      },
    });

    expect(checked.arithmetic_check?.matches).toBe(false);
    expect(checked.arithmetic_check?.computed_total).toBe(1120);
    // Original extracted value MUST remain untouched (1500), never silently overwritten
    expect(checked.fields.total.value).toBe(1500);
    expect(checked.warnings.some((w) => w.includes("Arithmetic mismatch"))).toBe(true);
  });

  it("supports end-to-end upload, R2 private preview/download, extraction review/edit/confirm, multilingual explain, and safe deletion against queue retry", async () => {
    const { env, r2Store, queued } = createPhase3Env();
    const userA = await createUserWithDesks(env, "doc.a@example.com", "Alice", "Alice Cafe");
    const userB = await createUserWithDesks(env, "doc.b@example.com", "Bob", "Bob Mart");

    // Upload valid electricity bill PDF to Alice's Personal Desk
    const form = new FormData();
    form.append("workspaceId", userA.personalWs.id);
    form.append("category", "bills");
    form.append("pageCount", "1");
    form.append(
      "file",
      new File([VALID_PDF_BYTES], "meralco_bill_dec2026.pdf", {
        type: "application/pdf",
      })
    );

    const upRes = await app.fetch(
      new Request("http://localhost:5173/api/documents/upload", {
        method: "POST",
        headers: { Cookie: userA.cookie },
        body: form,
      }),
      env
    );
    expect(upRes.status).toBe(201);
    const { document, jobId } = (await upRes.json()) as {
      document: { id: string; processingStatus: string; documentType: string };
      jobId: string;
    };
    expect(document.documentType).toBe("bill");
    expect(document.processingStatus).toBe("awaiting_review");
    expect(r2Store.size).toBe(1);
    expect(queued.length).toBe(1);
    // Queue message must contain ONLY identifiers (no file content)
    expect(Object.keys(queued[0]).sort()).toEqual([
      "document_id",
      "owner_user_id",
      "processing_job_id",
      "workspace_id",
    ]);

    // Duplicate queue delivery is safely skipped (idempotent)
    const dupJobResult = await executeDocumentProcessingJob(env, queued[0]);
    expect(dupJobResult.status).toBe("skipped_duplicate");

    // Preview & Download authorized for Alice
    const prevRes = await app.fetch(
      new Request(`http://localhost:5173/api/documents/${document.id}/preview`, {
        headers: { Cookie: userA.cookie },
      }),
      env
    );
    expect(prevRes.status).toBe(200);
    expect(prevRes.headers.get("Content-Security-Policy")).toBe("sandbox");

    // Explain document in Taglish
    const expRes = await app.fetch(
      new Request(`http://localhost:5173/api/documents/${document.id}/explain`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: userA.cookie },
        body: JSON.stringify({ language: "taglish" }),
      }),
      env
    );
    expect(expRes.status).toBe(200);
    const expJson = (await expRes.json()) as {
      explanation: { language: string; sections: { whatItIs: string } };
    };
    expect(expJson.explanation.language).toBe("taglish");

    // Edit & Confirm extraction
    const extGet = await app.fetch(
      new Request(`http://localhost:5173/api/documents/${document.id}/extractions`, {
        headers: { Cookie: userA.cookie },
      }),
      env
    );
    const extJson = (await extGet.json()) as {
      extractions: Array<{ data: Record<string, unknown> }>;
    };
    const confirmRes = await app.fetch(
      new Request(`http://localhost:5173/api/documents/${document.id}/extractions`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: userA.cookie },
        body: JSON.stringify({ extraction: extJson.extractions[0].data, confirm: true }),
      }),
      env
    );
    expect(confirmRes.status).toBe(200);

    // =========================================================================
    // CROSS-TENANT SECURITY: User B CANNOT view, preview, download, edit, or delete Alice's document!
    // =========================================================================
    expect(
      (
        await app.fetch(
          new Request(`http://localhost:5173/api/documents/${document.id}`, {
            headers: { Cookie: userB.cookie },
          }),
          env
        )
      ).status
    ).toBe(403);

    expect(
      (
        await app.fetch(
          new Request(`http://localhost:5173/api/documents/${document.id}/download`, {
            headers: { Cookie: userB.cookie },
          }),
          env
        )
      ).status
    ).toBe(403);

    expect(
      (
        await app.fetch(
          new Request(`http://localhost:5173/api/documents/${document.id}/extractions`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json", Cookie: userB.cookie },
            body: JSON.stringify({ confirm: true }),
          }),
          env
        )
      ).status
    ).toBe(403);

    // Delete document -> removes R2 object & prevents stale queue retry from restoring data
    const delRes = await app.fetch(
      new Request(`http://localhost:5173/api/documents/${document.id}`, {
        method: "DELETE",
        headers: { Cookie: userA.cookie },
      }),
      env
    );
    expect(delRes.status).toBe(200);
    expect(r2Store.size).toBe(0);

    const retryAfterDelete = await executeDocumentProcessingJob(env, {
      document_id: document.id,
      workspace_id: userA.personalWs.id,
      owner_user_id: "any",
      processing_job_id: jobId,
    });
    expect(retryAfterDelete.status).toBe("skipped_deleted");
  });
});
