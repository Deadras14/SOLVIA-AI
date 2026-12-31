import type { LanguageCode } from "@/types/domain";

export type RequestedLanguage = "auto" | LanguageCode;

const FILIPINO_MARKERS =
  /\b(ako|ko|ka|mo|ang|mga|sa|ng|naman|po|opo|paano|ano|saan|kailan|bakit|pwede|puwede|ayusin|aayusin|gawain|gastos|benta|nabenta|tulong|paki|bukas|ngayon|ngayong|linggo|magkano|bayad|tindahan|maliit|kong|pera|yung|yun|para|mas|madali|kailangan|gusto|plano|negosyo)\b/gi;

const ENGLISH_MARKERS =
  /\b(help|organize|schedule|weekly|business|expenses|tasks|plan|checklist|marketing|ideas|explain|simple|language|message|customer|write|create|daily|week|this|for|with|my|how|can|you|please|budget|summary|goals|operations|sold|drinks|pesos)\b/gi;

/**
 * Detects English, Filipino, or natural Taglish from a user message.
 * Respects explicit user selection when requestedLanguage !== 'auto'.
 */
export function detectMessageLanguage(
  message: string,
  requestedLanguage: RequestedLanguage = "auto",
  fallback: LanguageCode = "en"
): LanguageCode {
  if (requestedLanguage !== "auto") {
    return requestedLanguage;
  }

  const filMatches = message.match(FILIPINO_MARKERS) || [];
  const engMatches = message.match(ENGLISH_MARKERS) || [];

  const filCount = filMatches.length;
  const engCount = engMatches.length;

  if (filCount >= 1 && engCount >= 1) {
    // Mixed Filipino + English -> Taglish
    return "taglish";
  }
  if (filCount >= 2 && engCount === 0) {
    return "fil";
  }
  if (filCount >= 1 && engCount === 0) {
    return "fil";
  }
  if (engCount >= 1 && filCount === 0) {
    return "en";
  }

  return fallback;
}

export function getLanguageLabel(lang: LanguageCode | "auto"): string {
  switch (lang) {
    case "fil":
      return "Filipino";
    case "taglish":
      return "Taglish";
    case "en":
      return "English";
    default:
      return "Auto-detect";
  }
}
