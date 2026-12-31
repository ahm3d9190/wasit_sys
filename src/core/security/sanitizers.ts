/**
 * Client-safe XSS & URL sanitization helpers.
 * Always use React JSX escaping for rendering and these helpers when validating URLs or exporting text.
 */

const DANGEROUS_TAG_RE = /<\s*\/?\s*(script|iframe|object|embed|form|meta|link|style)[^>]*>/gi;
const INLINE_HANDLER_RE = /\bon[a-z]+\s*=\s*(['"]).*?\1/gi;
const JAVASCRIPT_PROTO_RE = /javascript\s*:/gi;

export function sanitizePlainText(input: string, maxLength = 4000): string {
  if (typeof input !== "string") return "";
  return input
    .replace(DANGEROUS_TAG_RE, "")
    .replace(INLINE_HANDLER_RE, "")
    .replace(JAVASCRIPT_PROTO_RE, "")
    .slice(0, maxLength);
}

export function escapeHtml(input: string): string {
  return String(input || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function isSafeHttpUrl(url: string): boolean {
  const trimmed = (url || "").trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/")) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function isSafeIdentifier(name: string): boolean {
  return /^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/.test(name);
}
