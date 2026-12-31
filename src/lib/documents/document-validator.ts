export const DOCUMENT_LIMITS = {
  maxFileSizeBytes: 10 * 1024 * 1024, // 10 MB
  maxPdfPages: 10,
  allowedMimeTypes: ["application/pdf", "image/jpeg", "image/png"] as const,
  allowedExtensions: [".pdf", ".jpg", ".jpeg", ".png"] as const,
};

export interface MagicByteValidationResult {
  valid: boolean;
  detectedMime?: "application/pdf" | "image/jpeg" | "image/png";
  error?: string;
}

/**
 * Inspects actual file header magic bytes so we NEVER rely solely on browser-supplied MIME types.
 */
export function verifyFileMagicBytes(bytes: Uint8Array): MagicByteValidationResult {
  if (bytes.length < 8) {
    return {
      valid: false,
      error: "File appears corrupted or empty (too small to verify file signature).",
    };
  }

  // PDF: "%PDF-" (25 50 44 46 2D)
  if (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return { valid: true, detectedMime: "application/pdf" };
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { valid: true, detectedMime: "image/jpeg" };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { valid: true, detectedMime: "image/png" };
  }

  return {
    valid: false,
    error:
      "File signature does not match a valid PDF, JPEG, or PNG document. Executable or renamed files are rejected.",
  };
}

export function validateUploadMetadataAndBytes(input: {
  fileName: string;
  declaredMime: string;
  sizeBytes: number;
  bytes: Uint8Array;
  pageCount?: number;
}): {
  valid: boolean;
  detectedMime?: "application/pdf" | "image/jpeg" | "image/png";
  error?: string;
} {
  const lowerName = input.fileName.trim().toLowerCase();
  if (!lowerName) {
    return { valid: false, error: "Filename is required." };
  }

  const hasAllowedExt = DOCUMENT_LIMITS.allowedExtensions.some((ext) =>
    lowerName.endsWith(ext)
  );
  if (!hasAllowedExt) {
    return {
      valid: false,
      error: "Unsupported file extension. Only PDF, JPG, JPEG, and PNG files are allowed.",
    };
  }

  if (
    !DOCUMENT_LIMITS.allowedMimeTypes.includes(
      input.declaredMime as (typeof DOCUMENT_LIMITS.allowedMimeTypes)[number]
    )
  ) {
    return {
      valid: false,
      error: "Unsupported MIME type. Only PDF, JPEG, and PNG files are allowed.",
    };
  }

  if (input.sizeBytes <= 0) {
    return { valid: false, error: "Uploaded file is empty." };
  }
  if (input.sizeBytes > DOCUMENT_LIMITS.maxFileSizeBytes) {
    return {
      valid: false,
      error: "File exceeds the 10 MB maximum size limit.",
    };
  }

  const magic = verifyFileMagicBytes(input.bytes);
  if (!magic.valid || !magic.detectedMime) {
    return { valid: false, error: magic.error };
  }

  if (magic.detectedMime !== input.declaredMime) {
    return {
      valid: false,
      error: `File content (${magic.detectedMime}) does not match declared type (${input.declaredMime}).`,
    };
  }

  if (
    input.pageCount !== undefined &&
    (input.pageCount < 1 || input.pageCount > DOCUMENT_LIMITS.maxPdfPages)
  ) {
    return {
      valid: false,
      error: `PDF exceeds the maximum allowed ${DOCUMENT_LIMITS.maxPdfPages} pages.`,
    };
  }

  return { valid: true, detectedMime: magic.detectedMime };
}

/**
 * Detects highly sensitive personal documents (government IDs, passports, bank credentials,
 * medical records) to warn users and avoid unnecessary MVP processing.
 */
export function detectSensitiveDocumentWarning(
  fileName: string,
  extractedText?: string
): string | null {
  const combined = `${fileName} ${extractedText || ""}`.toLowerCase();
  if (
    /\b(passport|driver'?s license|umid|philhealth id|sss id|tin id|national id|philsys|government id)\b/.test(
      combined
    )
  ) {
    return "Warning: This file appears to reference a government ID or passport. Please avoid uploading government IDs in the Phase 3 MVP.";
  }
  if (/\b(cvv|card security code|pin number|bank login|online banking password)\b/.test(combined)) {
    return "Warning: Sensitive banking credentials detected. Remove this document immediately; SOLVIA never collects banking logins or card security codes.";
  }
  if (/\b(medical record|lab result|diagnosis|prescription|patient chart)\b/.test(combined)) {
    return "Warning: This appears to be a sensitive medical document. SOLVIA MVP is not intended for storing medical records.";
  }
  return null;
}

export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
