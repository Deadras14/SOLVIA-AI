import { describe, expect, it, beforeEach } from "vitest";
import {
  businessSaleSchema,
  documentUploadMetaSchema,
  loginSchema,
  taskCreateSchema,
} from "@/lib/validation/schemas";
import { validateDocumentFile } from "@/features/documents/document-processor";
import { checkRateLimit, resetRateLimitStore } from "@/lib/security/rate-limit";

describe("Validation Schemas & Security Utilities", () => {
  beforeEach(() => {
    resetRateLimitStore();
  });

  it("validates business sales and rejects invalid quantities", () => {
    const ok = businessSaleSchema.safeParse({
      workspaceId: "ws_business_demo",
      description: "Spanish Latte",
      quantity: 4,
      unitPrice: 95,
      transactionDate: "2026-12-31",
    });
    expect(ok.success).toBe(true);

    const bad = businessSaleSchema.safeParse({
      workspaceId: "ws_business_demo",
      description: "Spanish Latte",
      quantity: 0,
      unitPrice: 95,
      transactionDate: "2026-12-31",
    });
    expect(bad.success).toBe(false);
  });

  it("validates document MIME types and rejects unsupported files", () => {
    expect(
      validateDocumentFile({
        name: "receipt.pdf",
        type: "application/pdf",
        size: 1024,
      }).valid
    ).toBe(true);

    expect(
      validateDocumentFile({
        name: "script.exe",
        type: "application/x-msdownload",
        size: 1024,
      }).valid
    ).toBe(false);

    const meta = documentUploadMetaSchema.safeParse({
      workspaceId: "ws_personal_demo",
      fileName: "huge.png",
      mimeType: "image/png",
      sizeBytes: 20 * 1024 * 1024,
      category: "receipt",
    });
    expect(meta.success).toBe(false);
  });

  it("validates login and task schemas", () => {
    expect(
      loginSchema.safeParse({ email: "not-an-email", password: "123" }).success
    ).toBe(false);
    expect(
      taskCreateSchema.safeParse({ workspaceId: "ws_1", title: "Pay bill" }).success
    ).toBe(true);
  });

  it("enforces per-key rate limits", () => {
    expect(checkRateLimit("test_ip", 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit("test_ip", 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit("test_ip", 2, 60_000).allowed).toBe(false);
  });
});
