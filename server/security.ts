import crypto from "crypto";
import fs from "fs";
import path from "path";
import {
  SOVEREIGN_PERMISSIONS,
  type ModuleVisibilityMap,
  type PermissionCode,
  type RoleRecord,
} from "../src/shared/types.ts";

const SOVEREIGN_SET = new Set<string>(SOVEREIGN_PERMISSIONS);

/**
 * Positive production detection.
 *
 * `NODE_ENV` is the authoritative signal. Hosting platforms that are known to
 * run production workloads are also treated as production so that a missing
 * `NODE_ENV` cannot silently disable production-only security guards.
 */
export function isProductionRuntime(): boolean {
  const nodeEnv = (process.env.NODE_ENV || "").trim().toLowerCase();
  if (nodeEnv === "production") return true;
  if (nodeEnv === "development" || nodeEnv === "test") return false;
  const railway = (process.env.RAILWAY_ENVIRONMENT || "").trim().toLowerCase();
  if (railway === "production") return true;
  const vercel = (process.env.VERCEL_ENV || "").trim().toLowerCase();
  if (vercel === "production") return true;
  return false;
}

/**
 * Generates a high-entropy temporary password that satisfies the office
 * password policy (letters + digits + symbol, 8-128 chars).
 */
export function generateSecureRandomPassword(): string {
  return `${crypto.randomBytes(18).toString("base64url")}Aa1!`;
}

export function isSovereignPermission(code: PermissionCode): boolean {
  return SOVEREIGN_SET.has(code);
}

// ---------------------------------------------------------------------------
// Custom Error Classes — FIXED: ValidationError preserves exact userMessage!
// ---------------------------------------------------------------------------
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly userMessage: string;
  public readonly code: string;

  constructor(
    message: string,
    statusCode = 500,
    userMessage?: string,
    code = "INTERNAL_ERROR"
  ) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.userMessage = userMessage || message;
    this.code = code;
  }
}

export class ValidationError extends AppError {
  public readonly fieldErrors?: Record<string, string>;
  constructor(message: string, fieldErrors?: Record<string, string>) {
    // FIX: Preserve specific validation message instead of swallowing with generic text
    super(message, 400, message, "VALIDATION_ERROR");
    this.fieldErrors = fieldErrors;
  }
}

export class AuthenticationError extends AppError {
  constructor(message = "بيانات الاعتماد غير صحيحة أو انتهت صلاحية الجلسة") {
    super(message, 401, message, "AUTHENTICATION_ERROR");
  }
}

export class AuthorizationError extends AppError {
  constructor(message = "ليس لديك الصلاحيات الكافية لتنفيذ هذا الإجراء") {
    super(message, 403, message, "AUTHORIZATION_ERROR");
  }
}

export class NotFoundError extends AppError {
  constructor(entityName = "السجل المطلوب") {
    super(`${entityName} غير موجود`, 404, `${entityName} غير موجود`, "NOT_FOUND");
  }
}

export class ConcurrencyConflictError extends AppError {
  constructor(message = "يوجد تعارض تزامن أو قفل نشط على هذا السجل") {
    super(message, 409, message, "CONCURRENCY_CONFLICT");
  }
}

// ---------------------------------------------------------------------------
// Password Policy & Memory-Hard Scrypt Hashing (Timing-Safe)
// ---------------------------------------------------------------------------
import { normalizePasswordInput } from "../src/shared/inputSanitizers.ts";

export function validatePasswordStrength(password: string): {
  isValid: boolean;
  errors: string[];
} {
  const normalized = normalizePasswordInput(password || "");
  const errors: string[] = [];
  if (normalized.length < 8) errors.push("يجب ألا تقل كلمة المرور عن 8 أحرف");
  if (normalized.length > 128) errors.push("يجب ألا تتجاوز كلمة المرور 128 حرفاً");
  const hasLetter = /[A-Za-z\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(normalized);
  const hasDigit = /[0-9]/.test(normalized);
  const hasSymbol = /[^A-Za-z0-9\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\s]/.test(normalized);
  const classesCount = [hasLetter, hasDigit, hasSymbol].filter(Boolean).length;
  if (!hasLetter && !hasDigit) {
    errors.push("يجب أن تحتوي كلمة المرور على أحرف (عربية أو إنجليزية) أو أرقام");
  }
  if (classesCount < 2) {
    errors.push("يجب أن تجمع كلمة المرور بين فئتين على الأقل (أحرف عربية/إنجليزية، أرقام، أو رموز خاصة)");
  }
  return { isValid: errors.length === 0, errors };
}

export function hashPasswordSync(plainPassword: string): string {
  const normalized = normalizePasswordInput(plainPassword || "");
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(normalized, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt}$${derived.toString("hex")}`;
}

function verifyScryptDigest(candidate: string, salt: string, expected: Buffer): boolean {
  const derived = crypto.scryptSync(candidate, salt, 64, { N: 16384, r: 8, p: 1 });
  if (expected.length !== derived.length) return false;
  return crypto.timingSafeEqual(expected, derived);
}

export function verifyPasswordSync(plainPassword: string, storedHash: string): boolean {
  try {
    const parts = storedHash.split("$");
    if (parts.length !== 3 || parts[0] !== "scrypt") return false;
    const [, salt, hexHash] = parts;
    const expected = Buffer.from(hexHash, "hex");
    const normalized = normalizePasswordInput(plainPassword || "");
    if (verifyScryptDigest(normalized, salt, expected)) return true;
    // Backward compatibility if a legacy password was hashed with raw Arabic/Persian digits
    if (normalized !== plainPassword && verifyScryptDigest(plainPassword, salt, expected)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// SHA-256 Token Hashing & AES-256-GCM Field Encryption (Passport Protection)
// ---------------------------------------------------------------------------
export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function generateSecureToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("hex");
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a, "utf8").digest();
  const hashB = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

const SAFE_MIME_BY_EXT: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".doc": "application/msword",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xls": "application/vnd.ms-excel",
  ".csv": "text/csv; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
};

export function resolveSafeMimeType(fileName: string): string | null {
  const clean = (fileName || "").trim().toLowerCase();
  const dotIdx = clean.lastIndexOf(".");
  if (dotIdx === -1) return null;
  const ext = clean.slice(dotIdx);
  return SAFE_MIME_BY_EXT[ext] || null;
}

export function sanitizeSafeHttpsUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") {
      throw new ValidationError("يجب أن يبدأ رابط المستند الخارجي ببروتوكول https:// الآمن فقط");
    }
    return parsed.toString();
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ValidationError("رابط المستند الخارجي غير صالح");
  }
}

export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? "");
  const neutralized = /^[\t\r ]*[=+\-@]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function isValidHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{3,8}$/.test((value || "").trim());
}

function resolveRuntimeEncryptionKey(): Buffer {
  const envSecret = (process.env.SESSION_SECRET || "").trim();
  if (envSecret) {
    return crypto.createHash("sha256").update(envSecret).digest();
  }
  const storageBase = process.env.STORAGE_DIR
    ? path.resolve(process.env.STORAGE_DIR)
    : path.resolve(process.cwd(), "storage");
  const secretFile = path.join(storageBase, ".runtime_secret");
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, "utf8").trim();
      if (existing.length >= 32) {
        return crypto.createHash("sha256").update(existing).digest();
      }
    }
    const generated = crypto.randomBytes(32).toString("hex");
    fs.mkdirSync(path.dirname(secretFile), { recursive: true });
    fs.writeFileSync(secretFile, generated, { encoding: "utf8", mode: 0o600 });
    return crypto.createHash("sha256").update(generated).digest();
  } catch {
    return crypto.randomBytes(32);
  }
}

const RUNTIME_ENC_KEY = resolveRuntimeEncryptionKey();
const LEGACY_LOCAL_ENC_KEY = crypto
  .createHash("sha256")
  .update("esnad2-wasit-local-vault-key-2026")
  .digest();

// ---------------------------------------------------------------------------
// Stateless HMAC-SHA256 Signed Session Tokens (Serverless Cold-Start Safe)
// ---------------------------------------------------------------------------
const SIGNED_TOKEN_PREFIX = "wsk1";

export interface SignedSessionPayload {
  v: 1;
  sid: string;
  uid: string;
  csrf: string;
  iat: number;
  exp: number;
  abs: number;
  sup?: {
    by?: string;
    exp?: string;
  };
}

function resolveSessionSigningSecret(): string | Buffer {
  const envSecret = (process.env.SESSION_SECRET || "").trim();
  if (envSecret.length > 0) return envSecret;
  return RUNTIME_ENC_KEY;
}

export function signSessionToken(payload: SignedSessionPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signingInput = `${SIGNED_TOKEN_PREFIX}.${encoded}`;
  const sig = crypto
    .createHmac("sha256", resolveSessionSigningSecret())
    .update(signingInput, "utf8")
    .digest("base64url");
  return `${signingInput}.${sig}`;
}

export function verifySignedSessionToken(rawToken: string): SignedSessionPayload | null {
  if (!rawToken || typeof rawToken !== "string") return null;
  const parts = rawToken.trim().split(".");
  if (parts.length !== 3 || parts[0] !== SIGNED_TOKEN_PREFIX) return null;
  const [, encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;
  try {
    const signingInput = `${SIGNED_TOKEN_PREFIX}.${encoded}`;
    const expectedSig = crypto
      .createHmac("sha256", resolveSessionSigningSecret())
      .update(signingInput, "utf8")
      .digest("base64url");
    const providedBuf = Buffer.from(providedSig, "utf8");
    const expectedBuf = Buffer.from(expectedSig, "utf8");
    if (providedBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

    const decoded = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as Partial<SignedSessionPayload>;
    if (
      decoded.v !== 1 ||
      typeof decoded.sid !== "string" ||
      !decoded.sid ||
      typeof decoded.uid !== "string" ||
      !decoded.uid ||
      typeof decoded.csrf !== "string" ||
      !decoded.csrf ||
      typeof decoded.exp !== "number" ||
      !Number.isFinite(decoded.exp) ||
      typeof decoded.abs !== "number" ||
      !Number.isFinite(decoded.abs)
    ) {
      return null;
    }
    const nowMs = Date.now();
    if (nowMs > decoded.abs || nowMs > decoded.exp) {
      return null;
    }
    return decoded as SignedSessionPayload;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Isolated Stateless HMAC-SHA256 Developer Portal Tokens (wdv1)
// Completely segregated from office staff/owner tokens (wsk1).
// ---------------------------------------------------------------------------
const DEV_SIGNED_TOKEN_PREFIX = "wdv1";

export interface SignedDeveloperSessionPayload {
  v: 1;
  aud: "DEVELOPER_PORTAL";
  sid: string;
  email: string;
  csrf: string;
  iat: number;
  exp: number;
}

export function signDeveloperSessionToken(payload: SignedDeveloperSessionPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signingInput = `${DEV_SIGNED_TOKEN_PREFIX}.${encoded}`;
  const sig = crypto
    .createHmac("sha256", resolveSessionSigningSecret())
    .update(signingInput, "utf8")
    .digest("base64url");
  return `${signingInput}.${sig}`;
}

export function verifySignedDeveloperSessionToken(rawToken: string): SignedDeveloperSessionPayload | null {
  if (!rawToken || typeof rawToken !== "string") return null;
  const parts = rawToken.trim().split(".");
  if (parts.length !== 3 || parts[0] !== DEV_SIGNED_TOKEN_PREFIX) return null;
  const [, encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;
  try {
    const signingInput = `${DEV_SIGNED_TOKEN_PREFIX}.${encoded}`;
    const expectedSig = crypto
      .createHmac("sha256", resolveSessionSigningSecret())
      .update(signingInput, "utf8")
      .digest("base64url");
    const providedBuf = Buffer.from(providedSig, "utf8");
    const expectedBuf = Buffer.from(expectedSig, "utf8");
    if (providedBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

    const decoded = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as Partial<SignedDeveloperSessionPayload>;
    if (
      decoded.v !== 1 ||
      decoded.aud !== "DEVELOPER_PORTAL" ||
      typeof decoded.sid !== "string" ||
      !decoded.sid ||
      typeof decoded.email !== "string" ||
      !decoded.email ||
      typeof decoded.csrf !== "string" ||
      !decoded.csrf ||
      typeof decoded.iat !== "number" ||
      !Number.isFinite(decoded.iat) ||
      typeof decoded.exp !== "number" ||
      !Number.isFinite(decoded.exp)
    ) {
      return null;
    }
    if (Date.now() > decoded.exp) {
      return null;
    }
    return decoded as SignedDeveloperSessionPayload;
  } catch {
    return null;
  }
}

export function encryptSensitiveField(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", RUNTIME_ENC_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptSensitiveField(payload: string): string {
  const [ivHex, tagHex, cipherHex] = payload.split(":");
  if (!ivHex || !tagHex || !cipherHex) {
    throw new AppError("Malformed encrypted value", 500);
  }
  const iv = Buffer.from(ivHex, "hex");
  const tag = Buffer.from(tagHex, "hex");
  const cipherBuf = Buffer.from(cipherHex, "hex");
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", RUNTIME_ENC_KEY, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(cipherBuf), decipher.final()]).toString("utf8");
  } catch {
    // Backward-compatible read fallback for pre-existing local seed records
    const legacyDecipher = crypto.createDecipheriv("aes-256-gcm", LEGACY_LOCAL_ENC_KEY, iv);
    legacyDecipher.setAuthTag(tag);
    return Buffer.concat([legacyDecipher.update(cipherBuf), legacyDecipher.final()]).toString("utf8");
  }
}

/**
 * Attempts to decrypt a field using ONLY the legacy hard-coded local key.
 * Returns null when the payload was not encrypted with that key. Used by the
 * boot migration that upgrades legacy ciphertext to the runtime key so the
 * legacy key can eventually be retired.
 */
export function tryDecryptLegacySensitiveField(payload: string): string | null {
  const [ivHex, tagHex, cipherHex] = payload.split(":");
  if (!ivHex || !tagHex || !cipherHex) return null;
  try {
    const iv = Buffer.from(ivHex, "hex");
    const tag = Buffer.from(tagHex, "hex");
    const cipherBuf = Buffer.from(cipherHex, "hex");
    const decipher = crypto.createDecipheriv("aes-256-gcm", LEGACY_LOCAL_ENC_KEY, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(cipherBuf), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export function maskPassportNumber(passport: string): string {
  const clean = passport.trim();
  if (clean.length <= 4) return "****";
  return `${"*".repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
}

// ---------------------------------------------------------------------------
// E.164 Phone Normalization & Sensitive Data Scrubber for Outbox
// ---------------------------------------------------------------------------
export function normalizeToE164(phone: string): string | null {
  const digits = phone.replace(/[^\d+]/g, "");
  if (/^\+\d{10,15}$/.test(digits)) return digits;
  if (/^05\d{8}$/.test(digits)) return `+966${digits.slice(1)}`;
  if (/^5\d{8}$/.test(digits)) return `+966${digits}`;
  if (/^9665\d{8}$/.test(digits)) return `+${digits}`;
  return null;
}

export function assertSafeNotificationPayload(text: string): void {
  // Never allow passport-like tokens or IBANs into external SMS/WhatsApp bodies
  if (/\bSA\d{22}\b/i.test(text)) {
    throw new ValidationError("يحظر تضمين أرقام الآيبان أو البيانات المالية الحساسة في رسائل الإشعارات");
  }
  if (/جواز\s*رقم\s*[:#]?\s*[A-Z0-9]{6,}/i.test(text) || /passport\s*[:#]?\s*[A-Z0-9]{6,}/i.test(text)) {
    throw new ValidationError("يحظر تضمين أرقام الجوازات داخل نص رسائل WhatsApp أو SMS");
  }
}

// ---------------------------------------------------------------------------
// Cookie Parsing & RBAC Visibility + Role Assignment Hierarchy
// ---------------------------------------------------------------------------
export const SESSION_COOKIE_NAME = "esnad2_session_token";
export const CSRF_COOKIE_NAME = "esnad2_csrf_token";
export const DEV_SESSION_COOKIE_NAME = "developer_session";
export const LEGACY_DEV_SESSION_COOKIE_NAME = "wasit_dev_session";
export const SESSION_IDLE_MS = 30 * 60 * 1000; // 30 minutes
export const SESSION_ABSOLUTE_MS = 12 * 60 * 60 * 1000; // 12 hours

export function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

export function computeModuleVisibility(
  permissions: PermissionCode[],
  isOwner: boolean,
  lockedSections?: Array<keyof ModuleVisibilityMap>
): ModuleVisibilityMap {
  if (isOwner) {
    return {
      dashboard: true,
      office: true,
      candidates: true,
      customers: true,
      requests: true,
      matching: true,
      interviews: true,
      procedures: true,
      finance: true,
      reports: true,
      settings: true,
      support: true,
      audit: true,
      recycleBin: true,
    };
  }
  const pSet = new Set<PermissionCode>(permissions);
  const locked = new Set<keyof ModuleVisibilityMap>(lockedSections || []);
  const vis: ModuleVisibilityMap = {
    dashboard: pSet.has("dashboard:view") || pSet.has("auth:login"),
    office:
      pSet.has("office:view") ||
      pSet.has("office:manage") ||
      pSet.has("office:profile:update") ||
      pSet.has("employees:view") ||
      pSet.has("roles:view"),
    candidates:
      pSet.has("candidates:view") ||
      pSet.has("candidates:manage") ||
      pSet.has("auth:login"),
    customers: pSet.has("customers:view") || pSet.has("customers:manage"),
    requests: pSet.has("requests:view") || pSet.has("requests:manage"),
    matching:
      pSet.has("requests:view") ||
      pSet.has("requests:manage") ||
      pSet.has("candidates:view_matching"),
    interviews:
      pSet.has("interviews:view") ||
      pSet.has("interviews:schedule") ||
      pSet.has("interviews:reschedule") ||
      pSet.has("interviews:outcome:record") ||
      pSet.has("interviews:cancel") ||
      pSet.has("interviews:settings:manage"),
    procedures:
      pSet.has("external:procedures:view") ||
      pSet.has("external:procedures:manage") ||
      pSet.has("external:view") ||
      pSet.has("external:stage:update") ||
      pSet.has("external:ping:send") ||
      pSet.has("external:handover:complete") ||
      pSet.has("external:cancel") ||
      pSet.has("external:records:edit") ||
      pSet.has("external:attachments:manage") ||
      pSet.has("external:templates:manage") ||
      pSet.has("external:settings:manage"),
    finance:
      pSet.has("finance:view") ||
      pSet.has("finance:quote:create") ||
      pSet.has("finance:invoice:create") ||
      pSet.has("finance:payment:record") ||
      pSet.has("finance:expense:record") ||
      pSet.has("finance:reversal:create") ||
      pSet.has("finance:attachments:manage") ||
      pSet.has("finance:metadata:edit") ||
      pSet.has("finance:settings:manage") ||
      pSet.has("finance:audit_log:view") ||
      pSet.has("finance:statement:view") ||
      pSet.has("finance:profitability:view") ||
      pSet.has("finance:invoice:delete") ||
      pSet.has("finance:expense:approve") ||
      pSet.has("finance:export") ||
      pSet.has("finance:actor:view") ||
      pSet.has("finance:treasury:manage") ||
      pSet.has("finance:journal:view") ||
      pSet.has("finance:vat:view") ||
      pSet.has("finance:candidate_ledger:view") ||
      pSet.has("finance:candidate_ledger:manage") ||
      pSet.has("finance:payroll:view") ||
      pSet.has("finance:payroll:manage"),
    reports:
      pSet.has("reports:view") ||
      pSet.has("reports:customize") ||
      pSet.has("reports:letterhead:manage") ||
      pSet.has("reports:print:universal") ||
      pSet.has("reports:export"),
    settings: pSet.has("settings:view") || pSet.has("auth:login"),
    support:
      pSet.has("support:view") ||
      pSet.has("support:tickets:create") ||
      pSet.has("support:create") ||
      pSet.has("support:reply") ||
      pSet.has("support:assign") ||
      pSet.has("support:close") ||
      pSet.has("support:guide:manage") ||
      pSet.has("support:settings:manage"),
    audit: pSet.has("audit:view"),
    recycleBin:
      pSet.has("recycle:view") ||
      pSet.has("recycle:restore") ||
      pSet.has("recycle:purge") ||
      pSet.has("recycle:settings:manage") ||
      pSet.has("office:manage"),
  };

  for (const key of locked) {
    if (key in vis) {
      vis[key] = false;
    }
  }
  return vis;
}

export function validateRoleAssignmentHierarchy(params: {
  actorUserId: string;
  actorIsOwner: boolean;
  actorRoleNames: string[];
  actorPermissions: PermissionCode[];
  targetUserId: string;
  targetIsOwner: boolean;
  targetRoles: RoleRecord[];
}): void {
  const {
    actorUserId,
    actorIsOwner,
    actorRoleNames,
    actorPermissions,
    targetUserId,
    targetIsOwner,
    targetRoles,
  } = params;

  if (actorUserId === targetUserId) {
    throw new AuthorizationError("لا يمكنك تعديل أدوارك الخاصة منعاً لتصعيد الصلاحيات");
  }
  if (targetIsOwner) {
    throw new AuthorizationError("حساب مالك المكتب محمي ولا يمكن تعديل أدواره عبر تعيين الأدوار الوظيفية");
  }
  if (targetRoles.length === 0) {
    throw new ValidationError("يجب اختيار دور وظيفي واحد على الأقل");
  }
  if (targetRoles.some((r) => r.isSystem)) {
    throw new AuthorizationError("يحظر إسناد الأدوار النظامية (isSystem: true) للموظفين");
  }

  // Nobody (not even via custom role) can grant sovereign permissions to a non-owner account
  for (const r of targetRoles) {
    for (const perm of r.permissionCodes) {
      if (isSovereignPermission(perm)) {
        throw new AuthorizationError(
          `الصلاحية (${perm}) صلاحية سيادية حصرية لمالك المكتب ولا يمكن منحها عبر الأدوار`
        );
      }
    }
  }

  // Office Owner can assign any operational or custom role (including General Manager)
  if (actorIsOwner) {
    return;
  }

  const pSet = new Set(actorPermissions);
  if (!pSet.has("roles:assign") && !pSet.has("roles:manage")) {
    throw new AuthorizationError("غير مصرح لك بإسناد الأدوار للموظفين (الصلاحية المطلوبة: roles:assign)");
  }

  // Nobody except Owner can assign General Manager / Office Manager seat
  if (targetRoles.some((r) => r.name === "General Manager")) {
    throw new AuthorizationError("تعيين دور مدير المكتب / المدير العام حصري لمالك المكتب فقط");
  }

  const actorSet = new Set(actorRoleNames);
  if (actorSet.has("General Manager")) {
    // Office Manager / GM can assign all non-GM operational & custom roles
  } else if (actorSet.has("Operations Manager")) {
    const allowedForOM = new Set([
      "Supervisor",
      "Representative",
      "Candidate Officer",
      "Customer Service",
    ]);
    for (const r of targetRoles) {
      if (!r.isCustom && !allowedForOM.has(r.name)) {
        throw new AuthorizationError(
          `مدير العمليات لا يملك صلاحية إسناد الدور (${r.name}). مسموح له بإسناد الأدوار التشغيلية والمخصصة فقط`
        );
      }
    }
  } else {
    throw new AuthorizationError("دورك الوظيفي الحالي لا يخولك إسناد الأدوار للموظفين");
  }

  // Anti-privilege escalation: actor cannot grant any permission they don't hold
  for (const r of targetRoles) {
    for (const perm of r.permissionCodes) {
      if (!pSet.has(perm)) {
        throw new AuthorizationError(
          `لا يمكنك منح الدور (${r.name}) لأنه يحتوي على صلاحية لا تملكها (${perm})`
        );
      }
    }
  }
}

export function validatePermissionOverridePolicy(params: {
  actorIsOwner: boolean;
  actorPermissions: PermissionCode[];
  granted: PermissionCode[];
  revoked: PermissionCode[];
}): void {
  const { actorIsOwner, actorPermissions, granted } = params;
  const actorSet = new Set(actorPermissions);
  for (const perm of granted) {
    if (isSovereignPermission(perm)) {
      throw new AuthorizationError(
        `الصلاحية (${perm}) سيادية حصرية لمالك المكتب ولا يمكن منحها لأي موظف`
      );
    }
    if (!actorIsOwner && !actorSet.has(perm)) {
      throw new AuthorizationError(
        `لا يمكنك منح الصلاحية (${perm}) لأنها غير متاحة ضمن صلاحياتك الحالية`
      );
    }
  }
}
