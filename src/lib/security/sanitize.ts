const EMAIL_REGEX = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PH_PHONE_REGEX = /(?:\+63|0)9\d{9}\b/g;

/**
 * Strips common sensitive PII patterns before forwarding user text
 * to external AI providers.
 */
export function redactPIIForAI(input: string): string {
  return input
    .replace(EMAIL_REGEX, "[redacted-email]")
    .replace(PH_PHONE_REGEX, "[redacted-phone]");
}

/**
 * Detects high-stakes medical, legal, tax, or investment queries so SOLVIA
 * can attach an explicit non-professional disclaimer.
 */
export function detectHighStakesDomain(input: string): string | null {
  const normalized = input.toLowerCase();
  if (
    /\b(bir|tax filing|tax return|vat|percentage tax|income tax|withholding tax|accountant|audit)\b/.test(
      normalized
    )
  ) {
    return "SOLVIA AI provides general organization assistance only and is not a certified public accountant, tax advisor, or BIR-accredited invoicing system. Please consult a licensed professional for official tax or accounting advice.";
  }
  if (
    /\b(lawsuit|contract dispute|legal advice|attorney|lawyer|court|subpoena|kaso)\b/.test(
      normalized
    )
  ) {
    return "SOLVIA AI is not a lawyer and cannot provide legal advice. Please consult a qualified legal professional for legal matters.";
  }
  if (
    /\b(diagnosis|prescription|dosage|chest pain|symptom|gamot|doctor|medical advice)\b/.test(
      normalized
    )
  ) {
    return "SOLVIA AI is not a medical professional. Please consult a licensed physician or healthcare provider for medical concerns.";
  }
  if (
    /\b(stock tip|crypto investment|financial advisor|invest my savings|guaranteed return)\b/.test(
      normalized
    )
  ) {
    return "SOLVIA AI does not provide licensed financial or investment advice. Please verify decisions with a qualified advisor.";
  }
  return null;
}

export function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 180);
}
