// Multi-currency precision helper (Phase 11).
// Never assumes every currency has 2 decimal places (e.g., JPY and KRW use 0).

export const CURRENCY_EXPONENTS: Record<string, number> = {
  PHP: 2,
  USD: 2,
  GBP: 2,
  EUR: 2,
  CAD: 2,
  AUD: 2,
  SGD: 2,
  MYR: 2,
  JPY: 0,
  KRW: 0,
};

export function getCurrencyExponent(currency: string): number {
  return CURRENCY_EXPONENTS[currency.toUpperCase()] ?? 2;
}

export function formatGlobalCurrency(
  amountMinor: number,
  currency: string,
  locale = "en-PH"
): string {
  const code = currency.toUpperCase();
  const exponent = getCurrencyExponent(code);
  const divisor = Math.pow(10, exponent);
  const value = amountMinor / divisor;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: code,
    minimumFractionDigits: exponent,
    maximumFractionDigits: exponent,
  }).format(value);
}
