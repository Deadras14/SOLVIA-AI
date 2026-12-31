// Integer minor-unit money helpers. All financial calculations in Phase 4 use
// integer minor units (for PHP: 1 peso = 100 centavos). Floating point is used
// only for human-readable display formatting.

export const MINOR_UNIT_FACTOR = 100;
export const MAX_AMOUNT_MINOR = 99_999_999_999; // ₱999,999,999.99

/**
 * Parses a human-entered amount (e.g. "1,250.50", "₱320", 320.5) into integer
 * minor units WITHOUT floating-point arithmetic. Returns null when invalid.
 */
export function parseAmountToMinor(input: string | number): number | null {
  if (typeof input === "number") {
    if (!Number.isFinite(input) || input <= 0) return null;
    // Convert via fixed string so 320.1 → "320.10" → 32010 (no 32009.999…)
    const fixed = input.toFixed(2);
    return parseDecimalString(fixed);
  }
  if (typeof input !== "string") return null;
  return parseDecimalString(input);
}

function parseDecimalString(raw: string): number | null {
  let s = raw.trim();
  if (!s) return null;
  // Strip currency symbols/commas/spaces and a leading PHP / P marker
  s = s.replace(/₱/g, "").replace(/,/g, "").replace(/\s+/g, "");
  s = s.replace(/^php/i, "").replace(/^p(?=\d)/i, "");
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  const cents = (frac + "00").slice(0, 2);
  const minor = Number(whole) * MINOR_UNIT_FACTOR + Number(cents);
  if (!Number.isSafeInteger(minor) || minor <= 0 || minor > MAX_AMOUNT_MINOR) return null;
  return minor;
}

/** Splits integer minor units into whole + cents strings without floats. */
export function splitMinor(minor: number): { negative: boolean; whole: string; cents: string } {
  const safe = Number.isFinite(minor) ? Math.trunc(minor) : 0;
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const whole = Math.floor(abs / MINOR_UNIT_FACTOR);
  const cents = abs % MINOR_UNIT_FACTOR;
  return {
    negative,
    whole: whole.toLocaleString("en-US"),
    cents: String(cents).padStart(2, "0"),
  };
}

/** Formats integer minor units as ₱1,234.50 (display only). */
export function formatMinor(minor: number, currency = "PHP", locale = "en-PH"): string {
  const { negative, whole, cents } = splitMinor(minor);
  try {
    const symbol =
      new Intl.NumberFormat(locale, {
        style: "currency",
        currency,
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      })
        .formatToParts(0)
        .find((p) => p.type === "currency")?.value ?? currency;
    return `${negative ? "-" : ""}${symbol}${whole}.${cents}`;
  } catch {
    return `${negative ? "-" : ""}${currency} ${whole}.${cents}`;
  }
}

/** Formats minor units as a plain decimal string for <input> fields ("320.50"). */
export function minorToInput(minor: number): string {
  const { negative, whole, cents } = splitMinor(minor);
  return `${negative ? "-" : ""}${whole.replace(/,/g, "")}.${cents}`;
}

/** Safe integer summation of minor units. */
export function sumMinor(values: number[]): number {
  return values.reduce((sum, v) => sum + (Number.isFinite(v) ? Math.trunc(v) : 0), 0);
}

/** Percentage (0–∞, rounded to 1 decimal) of minor amount vs limit; null when limit <= 0. */
export function percentOf(amountMinor: number, limitMinor: number): number | null {
  if (!Number.isFinite(limitMinor) || limitMinor <= 0) return null;
  return Math.round((amountMinor * 1000) / limitMinor) / 10;
}

/** Integer-safe multiply for "quantity × unit price in minor units". */
export function multiplyMinor(unitPriceMinor: number, quantity: number): number {
  return Math.round(unitPriceMinor * quantity);
}
