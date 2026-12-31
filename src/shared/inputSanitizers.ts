/**
 * Unified Frontend + Backend Input Normalization & Digit Sanitization
 * - Supports full UTF-8 Arabic characters, Latin letters, all symbols, and digits.
 * - Normalizes Arabic-Indic (٠-٩) and Persian (۰-۹) digits to Latin (0-9).
 * - Preserves 100% of Arabic letters and special symbols inside passwords.
 */

export function normalizeDigitsToLatin(value: string): string {
  return (value || "")
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/**
 * Normalizes login identifiers (username, fullName, email):
 * - Trims and collapses whitespace
 * - Normalizes Arabic Alef/Teh-Marbuta/Alef-Maksura variants & removes tatweel
 * - Converts Arabic/Persian digits to Latin 0-9
 * - Lowercases Latin characters
 */
export function normalizeAuthIdentifier(value: string): string {
  return normalizeDigitsToLatin(value || "")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\u0640/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .toLowerCase();
}

/**
 * Normalizes phone identifiers for reliable Saudi/international lookup.
 */
export function normalizePhoneIdentifier(value: string): string {
  const digits = normalizeDigitsToLatin(value || "").replace(/[^\d]/g, "");
  if (!digits) return "";
  if (digits.startsWith("00966")) return `0${digits.slice(5)}`;
  if (digits.startsWith("966") && digits.length >= 11) return `0${digits.slice(3)}`;
  if (digits.length === 9 && digits.startsWith("5")) return `0${digits}`;
  return digits;
}

/**
 * Normalizes password input:
 * - Converts Arabic-Indic (٠-٩) / Persian (۰-۹) digits to Latin (0-9)
 * - NEVER strips or alters Arabic letters, Latin letters, spaces, or special symbols
 */
export function normalizePasswordInput(value: string): string {
  return normalizeDigitsToLatin(value || "");
}

