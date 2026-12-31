import type { Env } from "../../../../worker-configuration";
import type { DocumentKind, StructuredDocumentExtraction } from "../document-types";
import {
  buildDemoDocumentExtraction,
  runArithmeticValidation,
  structuredExtractionSchema,
} from "../document-extraction";

export interface DocumentAnalysisResult {
  extraction: StructuredDocumentExtraction;
  isDemo: boolean;
  modelId: string;
}

/**
 * Analyzes document text / images using either:
 * - DOCUMENT_AI_MODE=mock: clearly labeled sample extraction (never calls Cloudflare AI)
 * - DOCUMENT_AI_MODE=live: Cloudflare Workers AI (`@cf/google/gemma-4-26b-a4b-it`)
 *   and NEVER silently fakes a live OCR result if the provider fails.
 */
export async function analyzeDocumentContent(
  env: Env,
  input: {
    fileName: string;
    documentType: DocumentKind;
    extractedText?: string;
    imageBytes?: Uint8Array;
    imageMimeType?: string;
  }
): Promise<DocumentAnalysisResult> {
  const mode = (env.DOCUMENT_AI_MODE || "mock").toLowerCase();
  const modelId = env.DOCUMENT_AI_MODEL || "@cf/google/gemma-4-26b-a4b-it";

  if (mode !== "live") {
    return {
      extraction: buildDemoDocumentExtraction({
        fileName: input.fileName,
        documentType: input.documentType,
        extractedText: input.extractedText,
      }),
      isDemo: true,
      modelId: `${modelId} (mock)`,
    };
  }

  if (!env.AI || typeof env.AI.run !== "function") {
    throw new Error(
      "DOCUMENT_AI_MODE is set to live, but Cloudflare env.AI binding is not available."
    );
  }

  const prompt = `Extract structured JSON for this ${input.documentType} document.
Return ONLY valid JSON with keys: document_type, fields (each with value, confidence: high|medium|low|unknown, source_page, source_excerpt, needs_review), line_items (optional), summary, warnings.
Do not invent absent values; return null if unclear.
${input.extractedText ? `Extracted text:\n${input.extractedText.slice(0, 6000)}` : "Analyze the attached document image."}`;

  const raw = (await env.AI.run(modelId as Parameters<Ai["run"]>[0], {
    messages: [
      {
        role: "system",
        content:
          "You are SOLVIA Document Intelligence. Extract factual fields only. Never invent missing values.",
      },
      { role: "user", content: prompt },
    ],
    max_tokens: 1000,
  })) as { response?: string | Record<string, unknown> };

  const parsedJson =
    typeof raw?.response === "string" ? JSON.parse(raw.response) : raw?.response;
  const validated = structuredExtractionSchema.parse(parsedJson);

  return {
    extraction: runArithmeticValidation(validated as StructuredDocumentExtraction),
    isDemo: false,
    modelId,
  };
}
