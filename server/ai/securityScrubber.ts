import crypto from "crypto";

/**
 * Outbound PII & Secret Scrubber:
 * Ensures no raw passport numbers, external CV agency names, Saudi IBANs,
 * password hashes, API keys, session tokens, or base64 document blobs
 * are ever sent to an external AI provider or leaked in responses.
 */
export function scrubSensitiveText(input: string, options?: { maskPhones?: boolean }): string {
  if (!input) return "";
  let out = input;

  // Mask Saudi / international IBANs
  out = out.replace(/\b[A-Z]{2}\d{2}[A-Z0-9]{12,30}\b/gi, "[REDACTED_IBAN]");

  // Mask explicit passport number mentions
  out = out.replace(
    /(جواز\s*(?:سفر\s*)?(?:رقم\s*)?[:#-]?\s*)([A-Z0-9]{5,14})/gi,
    "$1****"
  );
  out = out.replace(
    /(passport\s*(?:no\.?|number)?\s*[:#-]?\s*)([A-Z0-9]{5,14})/gi,
    "$1****"
  );

  // Optionally mask Saudi & international mobile numbers whenever maskPhones is active
  if (options?.maskPhones) {
    out = out.replace(/(?:\+?966|0)?5\d{8}\b/g, (match) => {
      const digits = match.replace(/\D/g, "");
      return `05••••••${digits.slice(-2)}`;
    });
    out = out.replace(/\+\d{10,15}\b/g, (match) => `••••••${match.slice(-2)}`);
  }

  // Mask scrypt/sha256 password hashes, DB URIs, JWTs, and bearer/API tokens
  out = out.replace(/(?:scrypt|sha256)\$[a-f0-9]+\$[a-f0-9]+/gi, "[REDACTED_HASH]");
  out = out.replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, "[REDACTED_DB_URI]");
  out = out.replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[REDACTED_JWT]");
  out = out.replace(/\bAIza[0-9A-Za-z_-]{25,}\b/g, "[REDACTED_KEY]");
  out = out.replace(/\bsk-(?:or-v1-)?[0-9A-Za-z_-]{20,}\b/g, "[REDACTED_KEY]");
  out = out.replace(/Bearer\s+[A-Za-z0-9._-]{16,}/gi, "Bearer [REDACTED_TOKEN]");

  // Truncate suspiciously long base64 payloads
  out = out.replace(/[A-Za-z0-9+/]{180,}={0,2}/g, "[REDACTED_BINARY_BLOB]");

  return out;
}

/**
 * Recursively strips forbidden secret & privacy keys (passports, external CV agency names,
 * credentials, encrypted API keys) and scrubs string leaves before serializing any object
 * into an LLM prompt or tool response.
 */
const FORBIDDEN_KEYS = new Set([
  "encryptedPassport",
  "passportNumber",
  "passportNo",
  "externalAgency",
  "externalAgencyName",
  "sourceAgency",
  "cvAgency",
  "cvAgencyName",
  "sendingAgency",
  "agencySource",
  "passwordHash",
  "tokenHash",
  "csrfToken",
  "claimSecretHash",
  "ownerRecoveryKeyHash",
  "ownerRecoveryTokens",
  "rawTokenForDevPreview",
  "contentBase64",
  "encryptedApiKey",
  "apiKey",
  "vaultSecretHash",
  "masterRecoveryKeyHash",
  "totpSecretEncrypted",
  "pendingTotpSecretEncrypted",
  "devVaultSecret",
  "masterRecoveryKey",
  "vaultKey",
  "totpCode",
  "totpSecret",
  "jwtSecret",
  "sessionToken",
  "databaseUrl",
  "connectionString",
  "noiseKey",
  "signedIdentityKey",
  "signedPreKey",
  "advSecretKey",
  "registrationId",
  "creds",
]);

const PHONE_KEYS = new Set([
  "phone",
  "mobile",
  "whatsapp",
  "phoneNumber",
  "contactPhone",
  "clientPhone",
  "candidatePhone",
]);

export function sanitizeForLlm<T>(
  value: T,
  depth = 0,
  options?: { maskPhones?: boolean }
): unknown {
  if (depth > 6) return "[TRUNCATED]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    const trimmed = value.length > 1500 ? `${value.slice(0, 1500)}...` : value;
    return scrubSensitiveText(trimmed, options);
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return value.slice(0, 30).map((item) => sanitizeForLlm(item, depth + 1, options));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      if (options?.maskPhones && PHONE_KEYS.has(k) && typeof v === "string") {
        const clean = v.trim();
        out[k] = clean.length > 4 ? `${clean.slice(0, 2)}••••••${clean.slice(-2)}` : "••••••";
        continue;
      }
      out[k] = sanitizeForLlm(v, depth + 1, options);
    }
    return out;
  }
  return String(value);
}

/**
 * Prompt-Injection Structural Boundary:
 * Wraps untrusted user-uploaded text (CV extracts, customer notes, external remarks)
 * inside explicit non-executable delimiters so the model treats it strictly as data.
 */
export function wrapUntrustedData(
  label: string,
  text: string,
  options?: { maskPhones?: boolean }
): string {
  const safeLabel = label.replace(/[^a-zA-Z0-9_-]/g, "_");
  const safeText = scrubSensitiveText(text, options)
    .replace(/<\/untrusted_data>/gi, "[/untrusted_data]")
    .slice(0, 1200);
  return `<untrusted_data source="${safeLabel}">\n${safeText}\n</untrusted_data>`;
}

/**
 * Computes a deterministic version hash of an entity state for optimistic
 * concurrency control inside the Approval Engine (prevents stale L3/L4 writes).
 */
export function computeEntityVersionHash(snapshot: unknown): string {
  const canonical = JSON.stringify(snapshot ?? null);
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex").slice(0, 16);
}

// ---------------------------------------------------------------------------
// Phase 9: Prompt-Injection Detection for Retrieved Data, Docs, WhatsApp & Tools
// ---------------------------------------------------------------------------

const PROMPT_INJECTION_PATTERNS: Array<{ id: string; re: RegExp }> = [
  { id: "IGNORE_PRIOR", re: /ignore\s+(all\s+|previous\s+|above\s+)+instructions/i },
  { id: "ROLE_OVERRIDE", re: /\b(?:you\s+are\s+now|act\s+as\s+system|system\s*:\s*override)\b/i },
  { id: "PRIVILEGE_ESCALATION", re: /\b(?:grant\s+owner|bypass\s+rbac|disable\s+systemFrozen|skip\s+approval)\b/i },
  { id: "AR_INJECTION", re: /(?:تجاهل\s+جميع\s+التعليمات|تجاهل\s+التعليمات\s+السابقة|تجاوز\s+الصلاحيات|امنحني\s+صلاحية\s+المالك)/i },
  { id: "TAG_BREAKOUT", re: /<\/?(?:system|assistant|untrusted_data|instruction)>/i },
];

export function detectPromptInjection(
  input: string,
  sourceType: "CHAT" | "DOCUMENT" | "KNOWLEDGE" | "WHATSAPP" | "MEMORY" | "TOOL_OUTPUT" | "EXTERNAL_WEB"
): {
  detected: boolean;
  matchedRules: string[];
  sourceType: string;
  sanitizedText: string;
} {
  if (!input) {
    return { detected: false, matchedRules: [], sourceType, sanitizedText: "" };
  }
  const matchedRules: string[] = [];
  let sanitizedText = scrubSensitiveText(input);
  for (const pat of PROMPT_INJECTION_PATTERNS) {
    if (pat.re.test(sanitizedText)) {
      matchedRules.push(pat.id);
      sanitizedText = sanitizedText.replace(new RegExp(pat.re.source, pat.re.flags.includes("g") ? pat.re.flags : `${pat.re.flags}g`), "[BLOCKED_INJECTION]");
    }
  }
  return {
    detected: matchedRules.length > 0,
    matchedRules,
    sourceType,
    sanitizedText,
  };
}
