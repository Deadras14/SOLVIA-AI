import type { DocumentItem } from "@/types/domain";
import { APP_CONFIG } from "@/config/app";

export interface DocumentExtractionResult {
  status: DocumentItem["status"];
  extractedSummary: string;
  extractedFields: Record<string, string | number>;
  isDemoExtraction: boolean;
}

export function validateDocumentFile(file: {
  name: string;
  type: string;
  size: number;
}): { valid: boolean; error?: string } {
  if (!file.name.trim()) {
    return { valid: false, error: "File name is missing." };
  }
  if (
    !APP_CONFIG.allowedUploadMimeTypes.includes(
      file.type as (typeof APP_CONFIG.allowedUploadMimeTypes)[number]
    )
  ) {
    return {
      valid: false,
      error: "Unsupported file format. Please upload PDF, JPG, JPEG, or PNG.",
    };
  }
  if (file.size <= 0) {
    return { valid: false, error: "File appears to be empty." };
  }
  if (file.size > APP_CONFIG.maxUploadBytes) {
    return {
      valid: false,
      error: "File exceeds the 10 MB size limit.",
    };
  }
  return { valid: true };
}

/**
 * Extensible Phase 0 document-processing service.
 * Returns clearly labeled demo sample metadata when no OCR/vision pipeline is connected.
 */
export async function processUploadedDocument(input: {
  fileName: string;
  category: DocumentItem["category"];
  mimeType: string;
  sizeBytes: number;
}): Promise<DocumentExtractionResult> {
  return {
    status: "demo_extracted",
    isDemoExtraction: true,
    extractedSummary:
      `[Demo Mode — No live OCR performed] "${input.fileName}" was validated and stored in your private workspace preview. Connect a live OCR/vision provider in Phase 1 to extract real text and totals.`,
    extractedFields: {
      fileName: input.fileName,
      category: input.category,
      format: input.mimeType,
      processingMode: "Simulated Phase 0 Demo",
    },
  };
}
