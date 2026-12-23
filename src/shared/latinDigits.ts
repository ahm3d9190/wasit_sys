export const LATIN_AR_LOCALE = "ar-SA-u-nu-latn";

/**
 * Converts all Arabic-Indic (٠-٩) and Persian (۰-۹) digits to ASCII Latin digits (0-9).
 */
export function toLatinDigits(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
}

/**
 * Sanitizes numeric input strings in real time, converting Arabic-Indic/Persian digits
 * to Latin 0-9 and stripping invalid characters while preserving a single decimal point.
 */
export function sanitizeLatinNumberInput(
  value: string | number | null | undefined,
  allowDecimal = true
): string {
  const latin = toLatinDigits(value);
  let out = "";
  let seenDot = false;
  for (let i = 0; i < latin.length; i++) {
    const ch = latin[i];
    if (ch >= "0" && ch <= "9") {
      out += ch;
    } else if (allowDecimal && ch === "." && !seenDot) {
      seenDot = true;
      out += ch;
    }
  }
  return out;
}

export function formatLatinNumber(
  value: number | string | null | undefined,
  options?: Intl.NumberFormatOptions
): string {
  const num = typeof value === "number" ? value : Number(toLatinDigits(value));
  if (!Number.isFinite(num)) return "0";
  return toLatinDigits(new Intl.NumberFormat(LATIN_AR_LOCALE, options).format(num));
}

export function formatLatinCurrency(
  value: number | string | null | undefined,
  currencyLabel = "SAR"
): string {
  const formatted = formatLatinNumber(value, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return currencyLabel ? `${formatted} ${currencyLabel}` : formatted;
}

export function formatLatinDate(
  value: string | number | Date | null | undefined,
  options?: Intl.DateTimeFormatOptions
): string {
  if (!value) return "-";
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) return toLatinDigits(String(value));
  return toLatinDigits(
    dt.toLocaleDateString(LATIN_AR_LOCALE, options || { year: "numeric", month: "2-digit", day: "2-digit" })
  );
}

export function formatLatinTime(
  value: string | number | Date | null | undefined,
  options?: Intl.DateTimeFormatOptions
): string {
  if (!value) return "-";
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) return toLatinDigits(String(value));
  return toLatinDigits(
    dt.toLocaleTimeString(LATIN_AR_LOCALE, options || { hour: "2-digit", minute: "2-digit", hour12: false })
  );
}

export function formatLatinDateTime(
  value: string | number | Date | null | undefined,
  options?: Intl.DateTimeFormatOptions
): string {
  if (!value) return "-";
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) return toLatinDigits(String(value));
  return toLatinDigits(
    dt.toLocaleString(
      LATIN_AR_LOCALE,
      options || { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }
    )
  );
}
