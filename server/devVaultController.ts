import crypto from "crypto";
import type { Request, Response, Router } from "express";
import QRCode from "qrcode";
import { z } from "zod";
import type {
  DevPortalSessionRecord,
  DevSecurityAuditEntry,
  DevSecurityAuditOutcome,
  DevVaultSecurityState,
  DevVaultStatusResponse,
  GranularResetMode,
  GranularResetModuleKey,
} from "../src/shared/types.ts";
import {
  BruteForceLimiter,
  getClientIp,
  hashSaltedSha256,
  verifyConstantTimeSecret,
  verifySaltedSha256,
} from "./core/security/serverHardening.ts";
import {
  buildTotpOtpAuthUri,
  generateFormattedVaultKey,
  generateStrongTemporaryPassword,
  generateTotpBase32Secret,
  verifyTotpCode,
} from "./core/security/totpEngine.ts";
import {
  decryptSensitiveField,
  encryptSensitiveField,
  hashPasswordSync,
  hashToken,
  timingSafeStringEqual,
  validatePasswordStrength,
} from "./security.ts";
import { isPostgresConfigured } from "./db/postgresPool.ts";
import {
  appendAuditLog,
  createDefaultDevVaultState,
  getStore,
  isOfficeInitialized,
  restoreStoreState,
  saveStore,
  saveStoreAndFlush,
  syncStoreFromPostgresIfStale,
  type DatabaseState,
} from "./store.ts";

export interface DevVaultRouterDeps {
  requireDevAuth: (req: Request, res: Response, next: () => void) => void | Promise<void>;
  resolveConfiguredDevAuth: () => {
    envConfigured: boolean;
    email: string | null;
    passwordHash: string | null;
    envSecretFingerprint?: string;
  };
  devLoginLimiter: BruteForceLimiter;
}

function getConfiguredRecoveryEnvKey(): string {
  return (process.env.DEVELOPER_RECOVERY_KEY || process.env.DEV_MASTER_RECOVERY_KEY || "").trim();
}

const TOTP_VAULT_ENC_PREFIX = "dv1:";

function resolveTotpVaultEncryptionKey(): Buffer | null {
  const vaultEnv = (process.env.DEV_VAULT_SECRET || "").trim();
  if (!vaultEnv) return null;
  return crypto.createHash("sha256").update(vaultEnv, "utf8").digest();
}

function encryptTotpSecretWithVaultKey(secretBase32: string): string {
  const vaultKey = resolveTotpVaultEncryptionKey();
  if (!vaultKey) {
    return encryptSensitiveField(secretBase32);
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", vaultKey, iv);
  const encrypted = Buffer.concat([cipher.update(secretBase32, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${TOTP_VAULT_ENC_PREFIX}${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

function decryptTotpSecretWithVaultKey(payload: string): string {
  if (!payload) {
    throw new Error("Empty encrypted TOTP secret");
  }
  if (payload.startsWith(TOTP_VAULT_ENC_PREFIX)) {
    const raw = payload.slice(TOTP_VAULT_ENC_PREFIX.length);
    const [ivHex, tagHex, cipherHex] = raw.split(":");
    if (!ivHex || !tagHex || !cipherHex) {
      throw new Error("Malformed dv1 encrypted TOTP payload");
    }
    const vaultKey = resolveTotpVaultEncryptionKey();
    if (!vaultKey) {
      throw new Error("DEV_VAULT_SECRET is missing");
    }
    const decipher = crypto.createDecipheriv("aes-256-gcm", vaultKey, Buffer.from(ivHex, "hex"));
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    return Buffer.concat([
      decipher.update(Buffer.from(cipherHex, "hex")),
      decipher.final(),
    ]).toString("utf8");
  }
  return decryptSensitiveField(payload);
}

export interface DevAuthedReq extends Request {
  devSession?: DevPortalSessionRecord;
}

const VAULT_MAX_FAILED_ATTEMPTS = 3;
const VAULT_FREEZE_DURATION_MS = 30 * 60 * 1000; // 30 minutes
const VAULT_AUDIT_LOG_CAP = 500;
const BACKUP_FORMAT_TAG = "WASIT_AGENCY_BACKUP_V2";

const VALID_RESET_MODULES: GranularResetModuleKey[] = [
  "requests",
  "candidates",
  "customers",
  "interviews_matching",
  "procedures",
  "finance",
  "reports_audit",
  "notifications_recycle",
];

function ensureVaultState(store: DatabaseState): DevVaultSecurityState {
  if (!store.devPortal.vault) {
    store.devPortal.vault = createDefaultDevVaultState();
  }
  if (!Array.isArray(store.devPortal.vault.securityAuditLog)) {
    store.devPortal.vault.securityAuditLog = [];
  }
  return store.devPortal.vault;
}

function appendVaultAudit(
  store: DatabaseState,
  req: Request,
  params: {
    action: string;
    outcome: DevSecurityAuditOutcome;
    actorEmail?: string;
    details: string;
  }
): DevSecurityAuditEntry {
  const vault = ensureVaultState(store);
  const entry: DevSecurityAuditEntry = {
    id: `VLT-AUD-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
    timestamp: new Date().toISOString(),
    action: params.action,
    outcome: params.outcome,
    actorEmail: params.actorEmail || (req as DevAuthedReq).devSession?.email || "unauthenticated",
    ipAddress: getClientIp(req),
    userAgent: String(req.headers["user-agent"] || "unknown").slice(0, 220),
    details: params.details.slice(0, 400),
  };
  vault.securityAuditLog.unshift(entry);
  if (vault.securityAuditLog.length > VAULT_AUDIT_LOG_CAP) {
    vault.securityAuditLog = vault.securityAuditLog.slice(0, VAULT_AUDIT_LOG_CAP);
  }
  return entry;
}

function getFreezeStatus(vault: DevVaultSecurityState): {
  isFrozen: boolean;
  remainingFreezeSeconds: number;
  frozenUntil: string | null;
} {
  if (!vault.frozenUntil) {
    return { isFrozen: false, remainingFreezeSeconds: 0, frozenUntil: null };
  }
  const untilMs = new Date(vault.frozenUntil).getTime();
  const nowMs = Date.now();
  if (Number.isNaN(untilMs) || untilMs <= nowMs) {
    vault.frozenUntil = null;
    vault.failedAttempts = 0;
    return { isFrozen: false, remainingFreezeSeconds: 0, frozenUntil: null };
  }
  return {
    isFrozen: true,
    remainingFreezeSeconds: Math.max(1, Math.ceil((untilMs - nowMs) / 1000)),
    frozenUntil: vault.frozenUntil,
  };
}

function verifySecretAgainstEnvOrHash(
  provided: string,
  envValue: string | undefined,
  storedHash: string | null
): { configured: boolean; matched: boolean } {
  const trimmedEnv = (envValue || "").trim();
  const normalizedProvided = provided.trim();

  if (trimmedEnv) {
    if (!normalizedProvided) return { configured: true, matched: false };
    const matched = trimmedEnv.startsWith("sha256$")
      ? verifySaltedSha256(normalizedProvided, trimmedEnv)
      : verifyConstantTimeSecret(normalizedProvided, trimmedEnv);
    return { configured: true, matched };
  }

  if (storedHash) {
    if (!normalizedProvided) return { configured: true, matched: false };
    return { configured: true, matched: verifySaltedSha256(normalizedProvided, storedHash) };
  }

  return { configured: false, matched: false };
}

function recordVaultFailureAndMaybeFreeze(
  store: DatabaseState,
  req: Request,
  action: string,
  reason: string,
  actorEmail?: string
): {
  frozenNow: boolean;
  failedAttempts: number;
  remainingFreezeSeconds: number;
  frozenUntil: string | null;
} {
  const vault = ensureVaultState(store);
  vault.failedAttempts = (vault.failedAttempts || 0) + 1;

  if (vault.failedAttempts >= VAULT_MAX_FAILED_ATTEMPTS) {
    const frozenUntil = new Date(Date.now() + VAULT_FREEZE_DURATION_MS).toISOString();
    vault.frozenUntil = frozenUntil;
    appendVaultAudit(store, req, {
      action,
      outcome: "FROZEN",
      actorEmail,
      details: `${reason} — تم تفعيل التجميد التلقائي للخزنة لمدة 30 دقيقة بعد ${vault.failedAttempts} محاولات فاشلة متتالية.`,
    });
    saveStore();
    return {
      frozenNow: true,
      failedAttempts: vault.failedAttempts,
      remainingFreezeSeconds: Math.ceil(VAULT_FREEZE_DURATION_MS / 1000),
      frozenUntil,
    };
  }

  appendVaultAudit(store, req, {
    action,
    outcome: "DENIED",
    actorEmail,
    details: `${reason} (محاولة فاشلة ${vault.failedAttempts} من ${VAULT_MAX_FAILED_ATTEMPTS}).`,
  });
  saveStore();
  return {
    frozenNow: false,
    failedAttempts: vault.failedAttempts,
    remainingFreezeSeconds: 0,
    frozenUntil: null,
  };
}

/**
 * Zero-Trust Vault Gate:
 * Enforces BOTH Server Vault Key (`DEV_VAULT_SECRET` or hashed local Vault Key)
 * AND 6-digit RFC 6238 TOTP code, plus 3-strike 30-minute Intrusion Freeze.
 */
export function verifyZeroTrustVaultGate(
  req: DevAuthedReq,
  res: Response,
  actionName: string
): boolean {
  const store = getStore();
  const vault = ensureVaultState(store);

  // 1. Check Intrusion Freeze first (before any cryptographic evaluation)
  const freeze = getFreezeStatus(vault);
  if (freeze.isFrozen) {
    appendVaultAudit(store, req, {
      action: actionName,
      outcome: "FROZEN",
      details: `محاولة تنفيذ إجراء حساس أثناء فترة التجميد الأمني (المتبقي ${freeze.remainingFreezeSeconds} ثانية).`,
    });
    saveStore();
    res.status(423).json({
      code: "VAULT_FROZEN",
      frozenUntil: freeze.frozenUntil,
      remainingFreezeSeconds: freeze.remainingFreezeSeconds,
      message: `درع الخزنة مجمد أمنياً بعد 3 محاولات فاشلة متتالية. يرجى الانتظار ${Math.ceil(freeze.remainingFreezeSeconds / 60)} دقيقة قبل المحاولة مجدداً.`,
    });
    return false;
  }

  // 2. Ensure both Vault Key and TOTP 2FA are configured
  const vaultKeyConfigured = Boolean((process.env.DEV_VAULT_SECRET || "").trim() || vault.vaultSecretHash);
  const totpConfigured = Boolean(vault.totpEnabled && vault.totpSecretEncrypted);

  if (!vaultKeyConfigured || !totpConfigured) {
    res.status(412).json({
      code: "VAULT_SETUP_REQUIRED",
      missingVaultKey: !vaultKeyConfigured,
      missingTotp: !totpConfigured,
      message:
        "يجب تفعيل درع الخزنة أولاً (إعداد مفتاح الخزنة + ربط تطبيق المصادقة الثنائية TOTP) من تبويب «الأمان والخزنة» قبل تنفيذ أي إجراء حساس.",
    });
    return false;
  }

  // 3. Extract Vault Key and TOTP Code from body or headers
  const vaultKey = String(req.body?.vaultKey ?? req.headers["x-dev-vault-key"] ?? "").trim();
  const totpCode = String(req.body?.totpCode ?? req.headers["x-dev-totp-code"] ?? "").trim();

  if (!vaultKey || !totpCode) {
    res.status(400).json({
      code: "VAULT_CREDENTIALS_MISSING",
      message: "يرجى إدخال كلٍّ من مفتاح الخزنة (Vault Key) ورمز التحقق المؤقت (TOTP 6 أرقام).",
    });
    return false;
  }

  // 4. Verify Server Vault Key
  const keyCheck = verifySecretAgainstEnvOrHash(
    vaultKey,
    process.env.DEV_VAULT_SECRET,
    vault.vaultSecretHash
  );
  if (!keyCheck.matched) {
    const fail = recordVaultFailureAndMaybeFreeze(
      store,
      req,
      actionName,
      "مفتاح الخزنة (Vault Key) غير صحيح"
    );
    if (fail.frozenNow) {
      res.status(423).json({
        code: "VAULT_FROZEN",
        frozenUntil: fail.frozenUntil,
        remainingFreezeSeconds: fail.remainingFreezeSeconds,
        failedAttempts: fail.failedAttempts,
        message: "تم رصد 3 محاولات فاشلة متتالية! تم تجميد جميع الإجراءات الحساسة لمدة 30 دقيقة تلقائياً.",
      });
      return false;
    }
    res.status(403).json({
      code: "VAULT_AUTH_FAILED",
      failedAttempts: fail.failedAttempts,
      remainingAttempts: Math.max(0, VAULT_MAX_FAILED_ATTEMPTS - fail.failedAttempts),
      message: `مفتاح الخزنة غير صحيح. المحاولات المتبقية قبل التجميد التلقائي: ${Math.max(0, VAULT_MAX_FAILED_ATTEMPTS - fail.failedAttempts)}.`,
    });
    return false;
  }

  // 5. Verify 6-digit TOTP Code
  let totpSecretPlain = "";
  try {
    totpSecretPlain = decryptTotpSecretWithVaultKey(vault.totpSecretEncrypted!);
  } catch {
    res.status(500).json({
      code: "VAULT_TOTP_DECRYPT_ERROR",
      message: "تعذر فك تشفير سر المصادقة الثنائية TOTP. يرجى إعادة ربط التطبيق من إعدادات الأمان.",
    });
    return false;
  }

  const totpValid = verifyTotpCode(totpSecretPlain, totpCode, { window: 1 });
  if (!totpValid) {
    const fail = recordVaultFailureAndMaybeFreeze(
      store,
      req,
      actionName,
      "رمز المصادقة الثنائية (TOTP) غير صحيح أو منتهي الصلاحية"
    );
    if (fail.frozenNow) {
      res.status(423).json({
        code: "VAULT_FROZEN",
        frozenUntil: fail.frozenUntil,
        remainingFreezeSeconds: fail.remainingFreezeSeconds,
        failedAttempts: fail.failedAttempts,
        message: "تم رصد 3 محاولات فاشلة متتالية! تم تجميد جميع الإجراءات الحساسة لمدة 30 دقيقة تلقائياً.",
      });
      return false;
    }
    res.status(403).json({
      code: "VAULT_AUTH_FAILED",
      failedAttempts: fail.failedAttempts,
      remainingAttempts: Math.max(0, VAULT_MAX_FAILED_ATTEMPTS - fail.failedAttempts),
      message: `رمز التحقق الثنائي (TOTP) غير صحيح. المحاولات المتبقية قبل التجميد التلقائي: ${Math.max(0, VAULT_MAX_FAILED_ATTEMPTS - fail.failedAttempts)}.`,
    });
    return false;
  }

  // 6. Both factors passed -> reset consecutive failures
  vault.failedAttempts = 0;
  vault.frozenUntil = null;
  return true;
}

/**
 * Recursively clones plain JSON data while stripping prototype-pollution keys
 * (`__proto__`, `constructor`, `prototype`).
 */
function sanitizePlainJson<T>(input: T, depth = 0): T {
  if (depth > 25 || input === null || typeof input !== "object") {
    return input;
  }
  if (Array.isArray(input)) {
    return input.map((item) => sanitizePlainJson(item, depth + 1)) as unknown as T;
  }
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
    clean[k] = sanitizePlainJson(v, depth + 1);
  }
  return clean as T;
}

/**
 * Builds a complete restorable agency backup snapshot while strictly redacting
 * `/dev-console` secrets, vault hashes, TOTP keys, and active sessions.
 */
function buildRedactedAgencyBackup(store: DatabaseState, reason: string) {
  const exportedAt = new Date().toISOString();
  const agencyState = {
    version: store.version,
    auditSeq: store.auditSeq,
    codeCounters: { ...store.codeCounters },
    office: sanitizePlainJson(store.office),
    permissions: sanitizePlainJson(store.permissions),
    roles: sanitizePlainJson(store.roles),
    users: sanitizePlainJson(store.users),
    ownerRecoveryKeyHash: store.ownerRecoveryKeyHash ?? null,
    staffPasswordResetRequests: sanitizePlainJson(store.staffPasswordResetRequests || []),
    customers: sanitizePlainJson(store.customers),
    candidates: sanitizePlainJson(store.candidates),
    requests: sanitizePlainJson(store.requests),
    offers: sanitizePlainJson(store.offers),
    reservations: sanitizePlainJson(store.reservations),
    interviews: sanitizePlainJson(store.interviews),
    procedures: sanitizePlainJson(store.procedures),
    quotes: sanitizePlainJson(store.quotes),
    invoices: sanitizePlainJson(store.invoices),
    payments: sanitizePlainJson(store.payments),
    expenses: sanitizePlainJson(store.expenses),
    vouchers: sanitizePlainJson(store.vouchers),
    documents: sanitizePlainJson(store.documents),
    documentAccessLogs: sanitizePlainJson(store.documentAccessLogs),
    notifications: sanitizePlainJson(store.notifications),
    outbox: sanitizePlainJson(store.outbox),
    auditLogs: sanitizePlainJson(store.auditLogs),
    supportTickets: sanitizePlainJson(store.supportTickets),
    supportGuideArticles: sanitizePlainJson(store.supportGuideArticles),
    closureRequests: sanitizePlainJson(store.closureRequests),
    customReports: sanitizePlainJson(store.customReports),
    reminders: sanitizePlainJson(store.reminders),
    recycleBin: sanitizePlainJson(store.recycleBin),
    delegateCountries: sanitizePlainJson(store.delegateCountries),
    notificationSettings: sanitizePlainJson(store.notificationSettings),
    aiSettings: sanitizePlainJson(store.aiSettings),
    aiCustomKbEntries: sanitizePlainJson(store.aiCustomKbEntries),
  };

  const integritySha256 = crypto
    .createHash("sha256")
    .update(JSON.stringify(agencyState), "utf8")
    .digest("hex");

  return {
    format: BACKUP_FORMAT_TAG,
    exportedAt,
    reason,
    schemaVersion: store.version,
    integritySha256,
    summary: {
      officeNameAr: store.office.nameAr || "غير مسمى",
      users: store.users.length,
      customers: store.customers.length,
      candidates: store.candidates.length,
      requests: store.requests.length,
      procedures: store.procedures.length,
      invoices: store.invoices.length,
    },
    agencyState,
  };
}

const backupRestoreSchema = z.object({
  format: z.literal(BACKUP_FORMAT_TAG),
  exportedAt: z.string().min(8),
  schemaVersion: z.number().int().min(1),
  integritySha256: z.string().length(64).optional(),
  agencyState: z.object({
    version: z.number().int().min(1),
    auditSeq: z.number().int().min(0),
    codeCounters: z.record(z.string(), z.number()),
    office: z.object({
      id: z.string().min(1),
      nameAr: z.string(),
      settings: z.record(z.string(), z.unknown()),
    }).passthrough(),
    permissions: z.array(z.unknown()),
    roles: z.array(z.unknown()),
    users: z.array(z.unknown()),
    customers: z.array(z.unknown()),
    candidates: z.array(z.unknown()),
    requests: z.array(z.unknown()),
    offers: z.array(z.unknown()),
    reservations: z.array(z.unknown()),
    interviews: z.array(z.unknown()),
    procedures: z.array(z.unknown()),
    quotes: z.array(z.unknown()),
    invoices: z.array(z.unknown()),
    payments: z.array(z.unknown()),
    expenses: z.array(z.unknown()),
    vouchers: z.array(z.unknown()),
    documents: z.array(z.unknown()).optional().default([]),
    documentAccessLogs: z.array(z.unknown()).optional().default([]),
    notifications: z.array(z.unknown()).optional().default([]),
    outbox: z.array(z.unknown()).optional().default([]),
    auditLogs: z.array(z.unknown()).optional().default([]),
    supportTickets: z.array(z.unknown()).optional().default([]),
    supportGuideArticles: z.array(z.unknown()).optional(),
    closureRequests: z.array(z.unknown()).optional().default([]),
    customReports: z.array(z.unknown()).optional().default([]),
    reminders: z.array(z.unknown()).optional().default([]),
    recycleBin: z.array(z.unknown()).optional().default([]),
    delegateCountries: z.array(z.unknown()).optional(),
    staffPasswordResetRequests: z.array(z.unknown()).optional().default([]),
    ownerRecoveryKeyHash: z.string().nullable().optional(),
    notificationSettings: z.unknown().optional(),
    aiSettings: z.unknown().optional(),
    aiCustomKbEntries: z.array(z.unknown()).optional().default([]),
  }),
});

export function buildVaultStatusResponse(
  store: DatabaseState,
  devCfg: { envConfigured: boolean; email: string | null }
): DevVaultStatusResponse {
  const vault = ensureVaultState(store);
  const freeze = getFreezeStatus(vault);
  const vaultKeyViaEnv = Boolean((process.env.DEV_VAULT_SECRET || "").trim());
  const vaultKeyConfigured = vaultKeyViaEnv || Boolean(vault.vaultSecretHash);
  const masterRecoveryViaEnv = Boolean(getConfiguredRecoveryEnvKey());
  const masterRecoveryConfigured = masterRecoveryViaEnv || Boolean(vault.masterRecoveryKeyHash);
  const totpEnabled = Boolean(vault.totpEnabled && vault.totpSecretEncrypted);

  const owner = store.office.ownerId
    ? store.users.find((u) => u.id === store.office.ownerId && !u.deletedAt) || null
    : null;
  const nowMs = Date.now();
  const activeSupportOtpCount = (store.devPortal.supportOtps || []).filter(
    (o) => !o.usedAt && !o.revokedAt && new Date(o.expiresAt).getTime() > nowMs
  ).length;

  return {
    vaultKeyConfigured,
    vaultKeyViaEnv,
    vaultSecretUpdatedAt: vault.vaultSecretUpdatedAt,
    masterRecoveryConfigured,
    masterRecoveryViaEnv,
    masterRecoveryUpdatedAt: vault.masterRecoveryUpdatedAt,
    totpEnabled,
    totpActivatedAt: vault.totpActivatedAt,
    vaultReady: vaultKeyConfigured && totpEnabled,
    isFrozen: freeze.isFrozen,
    frozenUntil: freeze.frozenUntil,
    remainingFreezeSeconds: freeze.remainingFreezeSeconds,
    failedAttempts: vault.failedAttempts || 0,
    maxFailedAttempts: VAULT_MAX_FAILED_ATTEMPTS,
    ownerAccount: {
      exists: Boolean(owner),
      id: owner?.id || null,
      fullName: owner?.fullName || null,
      email: owner?.email || null,
      phone: owner?.phone || null,
      officeInitialized: isOfficeInitialized(store),
      activeSupportOtpCount,
    },
    devAccount: {
      email: devCfg.email,
      envConfigured: devCfg.envConfigured,
    },
    securityAuditLog: vault.securityAuditLog.slice(0, 60),
  };
}

export function registerDevVaultRoutes(router: Router, deps: DevVaultRouterDeps): void {
  const { requireDevAuth, resolveConfiguredDevAuth, devLoginLimiter } = deps;

  // ------------------------------------------------------------------
  // A. VAULT STATUS & SETUP (VAULT KEY, TOTP 2FA QR WIZARD, MASTER KEY)
  // ------------------------------------------------------------------

  router.get("/vault/status", requireDevAuth, async (_req, res) => {
    if (isPostgresConfigured()) {
      await syncStoreFromPostgresIfStale().catch(() => {});
    }
    const store = getStore();
    const devCfg = resolveConfiguredDevAuth();
    res.json(buildVaultStatusResponse(store, devCfg));
  });

  // One-time setup (or Vault-gated rotation) of local Server Vault Key for preview environments
  router.post("/vault/setup-key", requireDevAuth, (req: DevAuthedReq, res) => {
    const store = getStore();
    const vault = ensureVaultState(store);

    if ((process.env.DEV_VAULT_SECRET || "").trim()) {
      res.status(409).json({
        code: "VAULT_MANAGED_BY_ENV",
        message: "مفتاح الخزنة مُدار حالياً عبر متغير البيئة السيرفري (DEV_VAULT_SECRET) ولا يمكن استبداله من الواجهة.",
      });
      return;
    }

    // If a local Vault Key AND TOTP are already active, rotating the key requires passing the existing Vault Gate
    const alreadyActive = Boolean(vault.vaultSecretHash && vault.totpEnabled && vault.totpSecretEncrypted);
    if (alreadyActive) {
      if (!verifyZeroTrustVaultGate(req, res, "VAULT_KEY_ROTATION")) return;
    }

    const customKey = String(req.body?.customKey || "").trim();
    if (customKey && customKey.length < 12) {
      res.status(400).json({ message: "يجب ألا يقل مفتاح الخزنة المخصص عن 12 حرفاً." });
      return;
    }

    const plainKey = customKey || generateFormattedVaultKey("WASIT-VLT");
    vault.vaultSecretHash = hashSaltedSha256(plainKey);
    vault.vaultSecretUpdatedAt = new Date().toISOString();
    vault.failedAttempts = 0;

    appendVaultAudit(store, req, {
      action: alreadyActive ? "VAULT_KEY_ROTATED" : "VAULT_KEY_INITIALIZED",
      outcome: "ALLOWED",
      details: alreadyActive
        ? "تم تدوير مفتاح الخزنة وتخزينه كبصمة مشفرة (Salted SHA-256) على الخادم."
        : "تم إعداد مفتاح الخزنة لأول مرة وتخزينه كبصمة مشفرة (Salted SHA-256) على الخادم.",
    });
    saveStore();

    res.status(201).json({
      vaultKey: plainKey,
      envVarName: "DEV_VAULT_SECRET",
      envHashHelper: vault.vaultSecretHash,
      message: "تم إنشاء مفتاح الخزنة بنجاح. احفظه في مكان آمن الآن — لن يتم عرضه مرة أخرى.",
      status: buildVaultStatusResponse(store, resolveConfiguredDevAuth()),
    });
  });

  // One-time setup (or Vault-gated rotation) of Master Recovery Key for Developer Forgot Password
  router.post("/vault/setup-master-recovery", requireDevAuth, (req: DevAuthedReq, res) => {
    const store = getStore();
    const vault = ensureVaultState(store);

    if (getConfiguredRecoveryEnvKey()) {
      res.status(409).json({
        code: "MASTER_RECOVERY_MANAGED_BY_ENV",
        message: "مفتاح الاسترداد الرئيسي مُدار حالياً عبر متغير البيئة (DEVELOPER_RECOVERY_KEY).",
      });
      return;
    }

    const alreadyActive = Boolean(
      vault.masterRecoveryKeyHash && vault.vaultSecretHash && vault.totpEnabled && vault.totpSecretEncrypted
    );
    if (alreadyActive) {
      if (!verifyZeroTrustVaultGate(req, res, "MASTER_RECOVERY_KEY_ROTATION")) return;
    }

    const plainKey = generateFormattedVaultKey("WASIT-MREC");
    vault.masterRecoveryKeyHash = hashSaltedSha256(plainKey);
    vault.masterRecoveryUpdatedAt = new Date().toISOString();

    appendVaultAudit(store, req, {
      action: alreadyActive ? "MASTER_RECOVERY_KEY_ROTATED" : "MASTER_RECOVERY_KEY_INITIALIZED",
      outcome: "ALLOWED",
      details: "تم إصدار مفتاح الاسترداد الرئيسي للمطور (DEVELOPER_RECOVERY_KEY) وتخزين بصمته المشفرة.",
    });
    saveStore();

    res.status(201).json({
      masterRecoveryKey: plainKey,
      envVarName: "DEVELOPER_RECOVERY_KEY",
      envHashHelper: vault.masterRecoveryKeyHash,
      message: "تم إصدار مفتاح الاسترداد الرئيسي للمطور بنجاح. احفظه خارج النظام — يُعرض مرة واحدة فقط.",
      status: buildVaultStatusResponse(store, resolveConfiguredDevAuth()),
    });
  });

  // Step 1 of TOTP 2FA QR Wizard: generate Base32 secret & otpauth:// URI (requires Vault Gate if re-binding)
  router.post("/vault/totp/init", requireDevAuth, async (req: DevAuthedReq, res) => {
    if (isPostgresConfigured()) {
      await syncStoreFromPostgresIfStale().catch(() => {});
    }
    const store = getStore();
    const vault = ensureVaultState(store);

    if (vault.totpEnabled && vault.totpSecretEncrypted) {
      if (!verifyZeroTrustVaultGate(req, res, "TOTP_REBIND_INIT")) return;
    }

    const secretBase32 = generateTotpBase32Secret(20);
    const accountEmail = req.devSession?.email || resolveConfiguredDevAuth().email || "developer@wasit.local";
    const issuer = "WASIT DevConsole";
    const otpauthUri = buildTotpOtpAuthUri({
      accountEmail,
      secretBase32,
      issuer,
    });
    const qrCodeDataUrl = await QRCode.toDataURL(otpauthUri, {
      width: 240,
      margin: 3,
      errorCorrectionLevel: "M",
      color: {
        dark: "#0F1828",
        light: "#FFFFFF",
      },
    });

    vault.pendingTotpSecretEncrypted = encryptTotpSecretWithVaultKey(secretBase32);
    appendVaultAudit(store, req, {
      action: "TOTP_SETUP_INITIATED",
      outcome: "INFO",
      details: "تم بدء معالج ربط تطبيق المصادقة الثنائية (Google Authenticator / Authy).",
    });
    await saveStoreAndFlush();

    res.json({
      secretBase32,
      otpauthUri,
      qrCodeDataUrl,
      accountEmail,
      issuer,
      algorithm: "SHA1",
      digits: 6,
      period: 30,
      message: "امسح رمز QR عبر تطبيق Google Authenticator أو Authy ثم أدخل الرمز المكون من 6 أرقام لتأكيد الربط.",
    });
  });

  // Step 2 of TOTP 2FA QR Wizard: verify 6-digit code and activate TOTP
  router.post("/vault/totp/confirm", requireDevAuth, async (req: DevAuthedReq, res) => {
    if (isPostgresConfigured()) {
      await syncStoreFromPostgresIfStale().catch(() => {});
    }
    const store = getStore();
    const vault = ensureVaultState(store);

    if (!vault.pendingTotpSecretEncrypted) {
      res.status(400).json({
        message: "لا توجد جلسة إعداد TOTP معلّقة. ابدأ بإنشاء رمز QR أولاً.",
      });
      return;
    }

    const code = String(req.body?.code || "").trim();
    let pendingSecret = "";
    try {
      pendingSecret = decryptTotpSecretWithVaultKey(vault.pendingTotpSecretEncrypted);
    } catch {
      res.status(500).json({ message: "تعذر قراءة مفتاح TOTP المعلّق. يرجى إعادة البدء." });
      return;
    }

    if (!verifyTotpCode(pendingSecret, code, { window: 1 })) {
      appendVaultAudit(store, req, {
        action: "TOTP_SETUP_CONFIRM_FAILED",
        outcome: "DENIED",
        details: "فشل تأكيد رمز التحقق الثنائي (6 أرقام غير مطابقة أثناء تفعيل TOTP).",
      });
      await saveStoreAndFlush();
      res.status(400).json({
        message: "رمز التحقق غير صحيح. تأكد من ضبط وقت الهاتف وأدخل الرمز الحالي المكون من 6 أرقام.",
      });
      return;
    }

    vault.totpSecretEncrypted = encryptTotpSecretWithVaultKey(pendingSecret);
    vault.pendingTotpSecretEncrypted = null;
    vault.totpEnabled = true;
    vault.totpActivatedAt = new Date().toISOString();
    vault.failedAttempts = 0;

    appendVaultAudit(store, req, {
      action: "TOTP_2FA_ACTIVATED",
      outcome: "ALLOWED",
      details: "تم تفعيل المصادقة الثنائية (RFC 6238 TOTP) بنجاح وتشفير المفتاح عبر AES-256-GCM.",
    });
    await saveStoreAndFlush();

    res.json({
      success: true,
      message: "تم ربط وتفعيل المصادقة الثنائية (TOTP 2FA) لدرع الخزنة بنجاح.",
      status: buildVaultStatusResponse(store, resolveConfiguredDevAuth()),
    });
  });

  // ------------------------------------------------------------------
  // B. DEVELOPER FORGOT PASSWORD RECOVERY (PUBLIC ON /dev-console LOGIN)
  // ------------------------------------------------------------------

  router.post("/auth/forgot-password", async (req, res) => {
    if (isPostgresConfigured()) {
      await syncStoreFromPostgresIfStale().catch(() => {});
    }
    const cfg = resolveConfiguredDevAuth();
    if (!cfg.email) {
      res.status(400).json({
        code: "DEV_EMAIL_NOT_CONFIGURED",
        message: "لم يتم ضبط البريد الإلكتروني للمطور (DEVELOPER_EMAIL) على الخادم بعد.",
      });
      return;
    }

    const ip = getClientIp(req);
    const email = String(req.body?.email || "").trim().toLowerCase();
    const masterRecoveryKey = String(req.body?.masterRecoveryKey || "").trim();
    const totpCode = String(req.body?.totpCode || "").trim();
    const newPassword = String(req.body?.newPassword || "").trim();
    const confirmPassword = String(req.body?.confirmPassword || "").trim();

    const limitCheck = devLoginLimiter.check(ip, `dev-forgot:${email || "unknown"}`);
    if (limitCheck.blocked) {
      res.status(429).json({
        code: "DEV_RATE_LIMITED",
        message: `تم تعليق محاولات الاسترداد مؤقتاً. حاول مجدداً بعد ${Math.ceil(limitCheck.retryAfterSeconds / 60)} دقيقة.`,
      });
      return;
    }

    const store = getStore();
    const vault = ensureVaultState(store);

    // Check Vault Intrusion Freeze
    const freeze = getFreezeStatus(vault);
    if (freeze.isFrozen) {
      res.status(423).json({
        code: "VAULT_FROZEN",
        frozenUntil: freeze.frozenUntil,
        remainingFreezeSeconds: freeze.remainingFreezeSeconds,
        message: `تم تجميد الاسترداد الأمني مؤقتاً لمدة ${Math.ceil(freeze.remainingFreezeSeconds / 60)} دقيقة بسبب محاولات فاشلة متكررة.`,
      });
      return;
    }

    // Verify Recovery Key configuration exists (DEVELOPER_RECOVERY_KEY / DEV_MASTER_RECOVERY_KEY or Vault Hash)
    const masterCheck = verifySecretAgainstEnvOrHash(
      masterRecoveryKey,
      getConfiguredRecoveryEnvKey(),
      vault.masterRecoveryKeyHash
    );
    if (!masterCheck.configured) {
      res.status(412).json({
        code: "MASTER_RECOVERY_NOT_CONFIGURED",
        message:
          "مفتاح استرداد المطور (DEVELOPER_RECOVERY_KEY) غير مهيأ على الخادم. يرجى تعيينه في متغيرات البيئة (Vercel) أو من إعدادات الأمان.",
      });
      return;
    }

    if (!timingSafeStringEqual(email, cfg.email) || !masterCheck.matched) {
      devLoginLimiter.recordFailure(ip, `dev-forgot:${email || "unknown"}`);
      const fail = recordVaultFailureAndMaybeFreeze(
        store,
        req,
        "DEV_FORGOT_PASSWORD",
        "فشل التحقق من بريد المطور أو مفتاح الاسترداد (DEVELOPER_RECOVERY_KEY)",
        email || "unknown"
      );
      if (fail.frozenNow) {
        res.status(423).json({
          code: "VAULT_FROZEN",
          frozenUntil: fail.frozenUntil,
          remainingFreezeSeconds: fail.remainingFreezeSeconds,
          message: "تم رصد 3 محاولات فاشلة متتالية! تم تجميد الاسترداد والخزنة لمدة 30 دقيقة تلقائياً.",
        });
        return;
      }
      res.status(403).json({
        code: "DEV_RECOVERY_INVALID",
        message: "البريد الإلكتروني أو مفتاح الاسترداد غير صحيح.",
      });
      return;
    }

    // When TOTP 2FA is active, a valid 6-digit TOTP code is strictly mandatory
    if (vault.totpEnabled && vault.totpSecretEncrypted) {
      let totpSecretPlain = "";
      try {
        totpSecretPlain = decryptTotpSecretWithVaultKey(vault.totpSecretEncrypted);
      } catch {
        res.status(500).json({ message: "تعذر التحقق من سر المصادقة الثنائية على الخادم." });
        return;
      }
      if (!verifyTotpCode(totpSecretPlain, totpCode, { window: 1 })) {
        devLoginLimiter.recordFailure(ip, `dev-forgot:${email}`);
        const fail = recordVaultFailureAndMaybeFreeze(
          store,
          req,
          "DEV_FORGOT_PASSWORD",
          "رمز التحقق الثنائي (TOTP) غير صحيح أثناء استرداد كلمة مرور المطور",
          email
        );
        if (fail.frozenNow) {
          res.status(423).json({
            code: "VAULT_FROZEN",
            frozenUntil: fail.frozenUntil,
            remainingFreezeSeconds: fail.remainingFreezeSeconds,
            message: "تم رصد 3 محاولات فاشلة متتالية! تم تجميد الاسترداد والخزنة لمدة 30 دقيقة تلقائياً.",
          });
          return;
        }
        res.status(403).json({
          code: "DEV_TOTP_INVALID",
          message: "رمز المصادقة الثنائية (TOTP 6 أرقام) غير صحيح أو منتهي الصلاحية.",
        });
        return;
      }
    }

    if (newPassword !== confirmPassword) {
      res.status(400).json({ message: "كلمتا المرور غير متطابقتين." });
      return;
    }
    const pwdCheck = validatePasswordStrength(newPassword);
    if (!pwdCheck.isValid) {
      res.status(400).json({ message: pwdCheck.errors[0] || "كلمة المرور الجديدة ضعيفة." });
      return;
    }

    const nowIso = new Date().toISOString();
    const newHash = hashSaltedSha256(newPassword);
    vault.failedAttempts = 0;
    vault.frozenUntil = null;
    devLoginLimiter.recordSuccess(ip, `dev-forgot:${email}`);
    devLoginLimiter.recordSuccess(ip, email);

    // Update credentials store, bind recovery override if env password was active, and revoke ALL developer sessions
    store.devPortal.credentials = {
      email: cfg.email,
      passwordHash: newHash,
      claimedAt: store.devPortal.credentials?.claimedAt || nowIso,
    };
    store.devPortal.credentialsUpdatedAt = nowIso;
    if (cfg.envConfigured || cfg.envSecretFingerprint) {
      store.devPortal.recoveryOverride = {
        email: cfg.email,
        envSecretFingerprint: cfg.envSecretFingerprint || "MISSING_ENV_PASSWORD",
        updatedAt: nowIso,
      };
    }
    for (const s of store.devPortal.sessions || []) {
      s.isRevoked = true;
    }

    appendVaultAudit(store, req, {
      action: "DEV_PASSWORD_RECOVERED",
      outcome: "ALLOWED",
      actorEmail: cfg.email,
      details:
        "تمت إعادة تعيين كلمة مرور المطور بنجاح عبر مفتاح الاسترداد وإنهاء كافة الجلسات السابقة.",
    });
    await saveStoreAndFlush();

    res.json({
      success: true,
      envConfigured: cfg.envConfigured,
      envHashHelper: newHash,
      message: cfg.envConfigured
        ? "تمت إعادة تعيين كلمة مرور المطور وتفعيلها فوراً! يمكنك تسجيل الدخول الآن بالكلمة الجديدة (كما يمكنك نسخ البصمة أدناه لتحديث متغير البيئة عند الحاجة)."
        : "تم تحديث كلمة مرور بوابة المطور بنجاح وإنهاء كافة الجلسات السابقة. يمكنك الآن تسجيل الدخول بكلمة المرور الجديدة.",
    });
  });

  // ------------------------------------------------------------------
  // C. VAULT-PROTECTED DEVELOPER PASSWORD CHANGE
  // ------------------------------------------------------------------

  router.post("/credentials/dev-password", requireDevAuth, async (req: DevAuthedReq, res) => {
    if (!verifyZeroTrustVaultGate(req, res, "DEV_PASSWORD_CHANGE")) return;

    const newPassword = String(req.body?.newPassword || "").trim();
    const confirmPassword = String(req.body?.confirmPassword || "").trim();

    if (newPassword !== confirmPassword) {
      res.status(400).json({ message: "كلمتا المرور غير متطابقتين." });
      return;
    }
    const pwdCheck = validatePasswordStrength(newPassword);
    if (!pwdCheck.isValid) {
      res.status(400).json({ message: pwdCheck.errors[0] || "كلمة المرور الجديدة لا تستوفي متطلبات القوة." });
      return;
    }

    const store = getStore();
    const cfg = resolveConfiguredDevAuth();
    const nowIso = new Date().toISOString();
    const newHash = hashSaltedSha256(newPassword);
    const devEmail = req.devSession?.email || cfg.email || "developer@wasit.local";

    store.devPortal.credentials = {
      email: devEmail,
      passwordHash: newHash,
      claimedAt: store.devPortal.credentials?.claimedAt || nowIso,
    };
    store.devPortal.credentialsUpdatedAt = nowIso;
    if (cfg.envConfigured || cfg.envSecretFingerprint) {
      store.devPortal.recoveryOverride = {
        email: devEmail,
        envSecretFingerprint: cfg.envSecretFingerprint || "MISSING_ENV_PASSWORD",
        updatedAt: nowIso,
      };
    }

    // Revoke all other active dev sessions while keeping current session alive
    const currentSessionId = req.devSession?.id;
    for (const s of store.devPortal.sessions || []) {
      if (s.id !== currentSessionId) s.isRevoked = true;
    }

    appendVaultAudit(store, req, {
      action: "DEV_PASSWORD_CHANGED",
      outcome: "ALLOWED",
      details: "تم تغيير كلمة مرور بوابة المطور وتفعيلها مع إنهاء كافة جلسات المطور الأخرى.",
    });
    await saveStoreAndFlush();

    res.json({
      success: true,
      envConfigured: cfg.envConfigured,
      envHashHelper: newHash,
      message: "تم تغيير كلمة مرور المطور بنجاح وإنهاء جميع الجلسات الأخرى.",
      status: buildVaultStatusResponse(store, resolveConfiguredDevAuth()),
    });
  });

  // ------------------------------------------------------------------
  // D. VAULT-PROTECTED OFFICE OWNER CREDENTIAL RESCUE (EMAIL/PASSWORD + OPTIONAL DUAL-CUSTODY)
  // ------------------------------------------------------------------

  router.post("/credentials/owner-rescue", requireDevAuth, (req: DevAuthedReq, res) => {
    if (!verifyZeroTrustVaultGate(req, res, "OWNER_CREDENTIAL_RESCUE")) return;

    const store = getStore();
    const owner = store.office.ownerId
      ? store.users.find((u) => u.id === store.office.ownerId && !u.deletedAt)
      : null;

    if (!owner) {
      res.status(404).json({
        message: "لا يوجد حساب مالك مكتب نشط حالياً. يمكنك فتح شاشة تهيئة المكتب لإنشاء حساب مالك جديد.",
      });
      return;
    }

    const requireDualCustody = Boolean(req.body?.requireDualCustody);
    const ownerConsentCode = String(req.body?.ownerConsentCode || "").trim();

    if (requireDualCustody) {
      if (!/^\d{6}$/.test(ownerConsentCode)) {
        res.status(400).json({
          code: "OWNER_CONSENT_REQUIRED",
          message: "تم تفعيل وضع الموافقة المزدوجة — يرجى إدخال رمز موافقة المالك المكون من 6 أرقام.",
        });
        return;
      }
      const nowMs = Date.now();
      const expectedCodeHash = hashToken(ownerConsentCode);
      const matchedOtp = (store.devPortal.supportOtps || []).find(
        (otp) =>
          !otp.usedAt &&
          !otp.revokedAt &&
          new Date(otp.expiresAt).getTime() > nowMs &&
          timingSafeStringEqual(otp.codeHash, expectedCodeHash)
      );
      if (!matchedOtp) {
        appendVaultAudit(store, req, {
          action: "OWNER_CREDENTIAL_RESCUE",
          outcome: "DENIED",
          details: "فشل التحقق من رمز موافقة المالك (Dual-Custody Consent Code) — الرمز غير صحيح أو منتهي الصلاحية.",
        });
        saveStore();
        res.status(403).json({
          code: "OWNER_CONSENT_INVALID",
          message: "رمز موافقة المالك غير صحيح أو منتهي الصلاحية. اطلب من المالك توليد رمز جديد من الإعدادات.",
        });
        return;
      }
      matchedOtp.usedAt = new Date().toISOString();
    }

    const rawNewEmail = String(req.body?.newEmail || "").trim().toLowerCase();
    const rawNewPassword = String(req.body?.newPassword || "");
    const issueTempPassword = Boolean(req.body?.issueTempPassword);

    if (!rawNewEmail && !rawNewPassword && !issueTempPassword) {
      res.status(400).json({
        message: "يرجى إدخال بريد إلكتروني جديد أو كلمة مرور جديدة أو اختيار إصدار كلمة مرور مؤقتة.",
      });
      return;
    }

    const changes: string[] = [];
    const oldEmail = owner.email;

    if (rawNewEmail && rawNewEmail !== owner.email.toLowerCase()) {
      if (rawNewEmail.length < 3 || rawNewEmail.length > 160) {
        res.status(400).json({ message: "صيغة البريد الإلكتروني أو اسم المستخدم غير صالحة." });
        return;
      }
      const collision = store.users.find(
        (u) => !u.deletedAt && u.id !== owner.id && u.email.toLowerCase() === rawNewEmail
      );
      if (collision) {
        res.status(409).json({
          message: `البريد الإلكتروني (${rawNewEmail}) مستخدم مسبقاً لحساب موظف آخر (${collision.fullName}).`,
        });
        return;
      }
      owner.email = rawNewEmail;
      changes.push(`تغيير البريد: ${oldEmail} -> ${rawNewEmail}`);
    }

    let generatedTempPassword: string | null = null;
    if (issueTempPassword) {
      generatedTempPassword = generateStrongTemporaryPassword();
      owner.passwordHash = hashPasswordSync(generatedTempPassword);
      owner.status = "ACTIVE";
      changes.push("إصدار كلمة مرور مؤقتة عالية الأمان");
    } else if (rawNewPassword) {
      const pwdCheck = validatePasswordStrength(rawNewPassword);
      if (!pwdCheck.isValid) {
        res.status(400).json({ message: pwdCheck.errors[0] || "كلمة مرور المالك الجديدة ضعيفة." });
        return;
      }
      owner.passwordHash = hashPasswordSync(rawNewPassword);
      owner.status = "ACTIVE";
      changes.push("تعيين كلمة مرور جديدة للمالك");
    }

    // Revoke all active office sessions for the owner & clear failed login attempts
    for (const sess of store.sessions) {
      if (sess.userId === owner.id) {
        sess.isRevoked = true;
      }
    }
    store.loginAttempts = store.loginAttempts.filter(
      (a) =>
        a.identifierNormalized.toLowerCase() !== oldEmail.toLowerCase() &&
        a.identifierNormalized.toLowerCase() !== owner.email.toLowerCase()
    );

    const summaryText = `${changes.join(" | ")}${requireDualCustody ? " (بموافقة المالك المزدوجة Dual-Custody)" : ""}`;

    appendVaultAudit(store, req, {
      action: "OWNER_CREDENTIALS_UPDATED",
      outcome: "ALLOWED",
      details: `إنقاذ بيانات مالك المكتب (${owner.fullName}): ${summaryText}`,
    });
    appendAuditLog({
      actorUserId: null,
      action: "DEV_OWNER_CREDENTIAL_RESCUE",
      entityName: "User",
      entityId: owner.id,
      ipAddress: getClientIp(req),
      newValues: {
        ownerEmail: owner.email,
        dualCustodyVerified: requireDualCustody,
        changesCount: changes.length,
        executedByDev: req.devSession?.email,
      },
    });
    saveStore();

    res.json({
      success: true,
      ownerEmail: owner.email,
      ownerFullName: owner.fullName,
      temporaryPassword: generatedTempPassword,
      dualCustodyVerified: requireDualCustody,
      message: generatedTempPassword
        ? "تم تحديث بيانات مالك المكتب وإصدار كلمة مرور مؤقتة. انسخها وسلمها للمالك بأمان — تُعرض مرة واحدة فقط."
        : "تم تحديث بيانات دخول مالك المكتب بنجاح وإنهاء كافة جلساته النشطة.",
      status: buildVaultStatusResponse(store, resolveConfiguredDevAuth()),
    });
  });

  // ------------------------------------------------------------------
  // E. GRANULAR SYSTEM RESET & SETUP WIZARD CONTROLLER (3 MODES)
  // ------------------------------------------------------------------

  router.post("/system/reset", requireDevAuth, (req: DevAuthedReq, res) => {
    const mode = String(req.body?.mode || "") as GranularResetMode;
    const confirmationText = String(req.body?.confirmationText || "").trim();
    const rawModules = Array.isArray(req.body?.modules) ? req.body.modules : [];

    if (!["FULL_FACTORY", "SELECTIVE_MODULES", "REOPEN_SETUP_WIZARD"].includes(mode)) {
      res.status(400).json({ message: "يرجى اختيار نمط تهيئة صالح." });
      return;
    }

    if (confirmationText !== "RESET-WASIT") {
      res.status(400).json({
        code: "RESET_CONFIRMATION_MISMATCH",
        message: 'يرجى كتابة عبارة التأكيد "RESET-WASIT" بدقة للمتابعة.',
      });
      return;
    }

    const selectedModules = rawModules.filter((m: unknown): m is GranularResetModuleKey =>
      typeof m === "string" && VALID_RESET_MODULES.includes(m as GranularResetModuleKey)
    );
    if (mode === "SELECTIVE_MODULES" && selectedModules.length === 0) {
      res.status(400).json({
        message: "يرجى تحديد قسم واحد على الأقل للتهيئة الانتقائية.",
      });
      return;
    }

    // Enforce Zero-Trust Vault Gate (Vault Key + TOTP + Intrusion Freeze)
    if (!verifyZeroTrustVaultGate(req, res, `SYSTEM_RESET_${mode}`)) return;

    const store = getStore();
    const nowIso = new Date().toISOString();

    // ALWAYS generate an automatic emergency pre-reset JSON snapshot BEFORE wiping anything!
    const emergencyBackup = buildRedactedAgencyBackup(store, `PRE_RESET_EMERGENCY_${mode}`);
    const emergencyBackupFilename = `wasit-emergency-pre-reset-${mode.toLowerCase()}-${nowIso.slice(0, 19).replace(/[:T]/g, "-")}.json`;

    const clearedSummary: string[] = [];

    if (mode === "FULL_FACTORY") {
      // Wipe ALL operational data, staff, Office Profile, and Owner — NEVER wipe store.devPortal!
      store.users = [];
      store.sessions = [];
      store.loginAttempts = [];
      store.activationTokens = [];
      store.passwordResetTokens = [];
      store.staffPasswordResetRequests = [];
      store.ownerRecoveryKeyHash = null;

      store.customers = [];
      store.candidates = [];
      store.requests = [];
      store.offers = [];
      store.reservations = [];
      store.interviews = [];
      store.procedures = [];
      store.quotes = [];
      store.invoices = [];
      store.payments = [];
      store.expenses = [];
      store.vouchers = [];
      store.documents = [];
      store.documentAccessLogs = [];
      store.notifications = [];
      store.outbox = [];
      store.auditLogs = [];
      store.auditSeq = 0;
      store.supportTickets = [];
      store.closureRequests = [];
      store.idempotencyRecords = [];
      store.customReports = [];
      store.reminders = [];
      store.recycleBin = [];
      store.aiThreads = [];
      store.aiMessages = [];
      store.aiProposals = [];
      store.aiUsageRecords = [];
      store.aiCustomKbEntries = [];

      store.codeCounters = {
        customer: 0,
        candidate: 0,
        request: 0,
        offer: 0,
        reservation: 0,
        procedure: 0,
        quote: 0,
        invoice: 0,
        payment: 0,
        expense: 0,
        voucher: 0,
        ticket: 0,
      };

      store.office.nameAr = "";
      store.office.nameEn = "";
      store.office.crNumber = null;
      store.office.licenseNumber = null;
      store.office.phone = null;
      store.office.email = null;
      store.office.city = null;
      store.office.addressAr = null;
      store.office.addressEn = null;
      store.office.ownerId = null;
      store.office.isInitialized = false;
      store.office.claimedAt = null;
      store.office.claimSecretHash = null;
      store.office.claimKeyIssuedAt = null;
      store.office.ownerRecoveryKeyUpdatedAt = null;
      store.office.updatedAt = nowIso;

      clearedSummary.push(
        "تم تصفير كافة السجلات التشغيلية والموظفين وملف المكتب وحساب المالك — النظام جاهز الآن لشاشة التهيئة لأول مرة (عميل جديد)."
      );
      restoreStoreState(store);
    } else if (mode === "SELECTIVE_MODULES") {
      const set = new Set<GranularResetModuleKey>(selectedModules);
      if (set.has("requests")) {
        store.requests = [];
        store.codeCounters.request = 0;
        clearedSummary.push("طلبات الاستقدام");
      }
      if (set.has("candidates")) {
        store.candidates = [];
        store.codeCounters.candidate = 0;
        clearedSummary.push("المرشحون");
      }
      if (set.has("customers")) {
        store.customers = [];
        store.codeCounters.customer = 0;
        clearedSummary.push("العملاء");
      }
      if (set.has("interviews_matching")) {
        store.offers = [];
        store.reservations = [];
        store.interviews = [];
        store.codeCounters.offer = 0;
        store.codeCounters.reservation = 0;
        clearedSummary.push("المقابلات والمطابقة");
      }
      if (set.has("procedures")) {
        store.procedures = [];
        store.codeCounters.procedure = 0;
        clearedSummary.push("الإجراءات الخارجية");
      }
      if (set.has("finance")) {
        store.quotes = [];
        store.invoices = [];
        store.payments = [];
        store.expenses = [];
        store.vouchers = [];
        store.codeCounters.quote = 0;
        store.codeCounters.invoice = 0;
        store.codeCounters.payment = 0;
        store.codeCounters.expense = 0;
        store.codeCounters.voucher = 0;
        clearedSummary.push("الحسابات والفواتير");
      }
      if (set.has("reports_audit")) {
        store.customReports = [];
        store.auditLogs = [];
        store.auditSeq = 0;
        clearedSummary.push("التقارير وسجل التدقيق");
      }
      if (set.has("notifications_recycle")) {
        store.notifications = [];
        store.outbox = [];
        store.reminders = [];
        store.recycleBin = [];
        clearedSummary.push("الإشعارات وسلة المهملات");
      }
    } else if (mode === "REOPEN_SETUP_WIZARD") {
      store.office.isInitialized = false;
      store.office.updatedAt = nowIso;
      for (const s of store.sessions) {
        s.isRevoked = true;
      }
      clearedSummary.push(
        "تمت إعادة فتح شاشة تهيئة المكتب لأول مرة (isOfficeInitialized = false) مع الاحتفاظ بكافة البيانات التشغيلية دون حذف."
      );
      restoreStoreState(store);
    }

    appendVaultAudit(store, req, {
      action: `SYSTEM_RESET_${mode}`,
      outcome: "ALLOWED",
      details: `تم تنفيذ التهيئة بنمط (${mode}) مع حفظ نسخة طوارئ تلقائية: ${clearedSummary.join("، ")}`,
    });
    saveStore();

    res.json({
      success: true,
      mode,
      clearedSummary,
      isOfficeInitialized: isOfficeInitialized(store),
      emergencyBackupFilename,
      emergencyBackup,
      message:
        mode === "FULL_FACTORY"
          ? "تمت تهيئة النظام بالكامل (إعداد المصنع) وحفظ نسخة الطوارئ التلقائية. التطبيق الآن جاهز لعميل جديد."
          : mode === "REOPEN_SETUP_WIZARD"
            ? "تمت إعادة فتح معالج تهيئة المكتب مع الاحتفاظ بكافة البيانات التشغيلية."
            : `تمت تهيئة الأقسام المحددة بنجاح: ${clearedSummary.join("، ")}.`,
      status: buildVaultStatusResponse(store, resolveConfiguredDevAuth()),
    });
  });

  // ------------------------------------------------------------------
  // F. MANUAL 1-CLICK BACKUP EXPORT & SCHEMA-VALIDATED SAFE RESTORE
  // ------------------------------------------------------------------

  router.post("/backup/export", requireDevAuth, (req: DevAuthedReq, res) => {
    if (!verifyZeroTrustVaultGate(req, res, "SYSTEM_BACKUP_EXPORT")) return;

    const store = getStore();
    const snapshot = buildRedactedAgencyBackup(store, "MANUAL_VAULT_EXPORT");
    const filename = `wasit-full-backup-${snapshot.exportedAt.slice(0, 19).replace(/[:T]/g, "-")}.json`;

    appendVaultAudit(store, req, {
      action: "SYSTEM_BACKUP_EXPORTED",
      outcome: "ALLOWED",
      details: `تم تنزيل نسخة احتياطية كاملة (${filename}) — بصمة التحقق: ${snapshot.integritySha256.slice(0, 16)}...`,
    });
    appendAuditLog({
      actorUserId: null,
      action: "SYSTEM_BACKUP_EXPORTED",
      entityName: "SystemBackup",
      entityId: snapshot.exportedAt,
      ipAddress: getClientIp(req),
      newValues: { exportedByDev: req.devSession?.email, filename },
    });
    saveStore();

    res.json({
      success: true,
      filename,
      backup: snapshot,
      message: "تم إنشاء وتنزيل النسخة الاحتياطية الكاملة بنجاح (مع حجب أسرار بوابة المطور والخزنة).",
      status: buildVaultStatusResponse(store, resolveConfiguredDevAuth()),
    });
  });

  router.post("/backup/restore", requireDevAuth, (req: DevAuthedReq, res) => {
    if (!verifyZeroTrustVaultGate(req, res, "SYSTEM_BACKUP_RESTORE")) return;

    const rawBackup = req.body?.backup;
    if (!rawBackup || typeof rawBackup !== "object") {
      res.status(400).json({
        message: "يرجى رفع ملف نسخة احتياطية JSON صالح.",
      });
      return;
    }

    const sanitizedPayload = sanitizePlainJson(rawBackup);
    const parsed = backupRestoreSchema.safeParse(sanitizedPayload);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      res.status(400).json({
        code: "BACKUP_SCHEMA_INVALID",
        message: `فشل التحقق من هيكل ملف النسخة الاحتياطية: ${issue ? `${issue.path.join(".")} — ${issue.message}` : "صيغة الملف غير متوافقة مع WASIT_AGENCY_BACKUP_V2"}.`,
      });
      return;
    }

    const backupData = parsed.data;

    // Optional integrity hash verification if present in file
    if (backupData.integritySha256) {
      const recomputed = crypto
        .createHash("sha256")
        .update(JSON.stringify((sanitizedPayload as Record<string, unknown>).agencyState), "utf8")
        .digest("hex");
      if (!timingSafeStringEqual(recomputed, backupData.integritySha256)) {
        res.status(400).json({
          code: "BACKUP_INTEGRITY_MISMATCH",
          message: "فشل التحقق من سلامة ملف النسخة الاحتياطية (توقيع SHA-256 غير مطابق — قد يكون الملف تالفاً أو تم التلاعب به).",
        });
        return;
      }
    }

    const currentStore = getStore();
    const preservedDevPortal = currentStore.devPortal; // Strictly preserve dev credentials, sessions, vault, TOTP, audit log, license!
    const incoming = backupData.agencyState as unknown as Partial<DatabaseState>;

    const nextState: DatabaseState = {
      ...currentStore,
      version: incoming.version ?? currentStore.version,
      auditSeq: incoming.auditSeq ?? 0,
      codeCounters: {
        ...currentStore.codeCounters,
        ...(incoming.codeCounters || {}),
      },
      office: incoming.office || currentStore.office,
      permissions:
        Array.isArray(incoming.permissions) && incoming.permissions.length > 0
          ? incoming.permissions
          : currentStore.permissions,
      roles:
        Array.isArray(incoming.roles) && incoming.roles.length > 0
          ? incoming.roles
          : currentStore.roles,
      users: Array.isArray(incoming.users) ? incoming.users : [],
      // Never restore stale sessions or transient auth tokens
      sessions: [],
      loginAttempts: [],
      activationTokens: [],
      passwordResetTokens: [],
      staffPasswordResetRequests: Array.isArray(incoming.staffPasswordResetRequests)
        ? incoming.staffPasswordResetRequests
        : [],
      ownerRecoveryKeyHash:
        incoming.ownerRecoveryKeyHash !== undefined
          ? incoming.ownerRecoveryKeyHash
          : currentStore.ownerRecoveryKeyHash,
      customers: Array.isArray(incoming.customers) ? incoming.customers : [],
      candidates: Array.isArray(incoming.candidates) ? incoming.candidates : [],
      requests: Array.isArray(incoming.requests) ? incoming.requests : [],
      offers: Array.isArray(incoming.offers) ? incoming.offers : [],
      reservations: Array.isArray(incoming.reservations) ? incoming.reservations : [],
      interviews: Array.isArray(incoming.interviews) ? incoming.interviews : [],
      procedures: Array.isArray(incoming.procedures) ? incoming.procedures : [],
      quotes: Array.isArray(incoming.quotes) ? incoming.quotes : [],
      invoices: Array.isArray(incoming.invoices) ? incoming.invoices : [],
      payments: Array.isArray(incoming.payments) ? incoming.payments : [],
      expenses: Array.isArray(incoming.expenses) ? incoming.expenses : [],
      vouchers: Array.isArray(incoming.vouchers) ? incoming.vouchers : [],
      documents: Array.isArray(incoming.documents) ? incoming.documents : [],
      documentAccessLogs: Array.isArray(incoming.documentAccessLogs) ? incoming.documentAccessLogs : [],
      notifications: Array.isArray(incoming.notifications) ? incoming.notifications : [],
      outbox: Array.isArray(incoming.outbox) ? incoming.outbox : [],
      auditLogs: Array.isArray(incoming.auditLogs) ? incoming.auditLogs : [],
      supportTickets: Array.isArray(incoming.supportTickets) ? incoming.supportTickets : [],
      supportGuideArticles:
        Array.isArray(incoming.supportGuideArticles) && incoming.supportGuideArticles.length > 0
          ? incoming.supportGuideArticles
          : currentStore.supportGuideArticles,
      closureRequests: Array.isArray(incoming.closureRequests) ? incoming.closureRequests : [],
      idempotencyRecords: [],
      customReports: Array.isArray(incoming.customReports) ? incoming.customReports : [],
      reminders: Array.isArray(incoming.reminders) ? incoming.reminders : [],
      recycleBin: Array.isArray(incoming.recycleBin) ? incoming.recycleBin : [],
      delegateCountries:
        Array.isArray(incoming.delegateCountries) && incoming.delegateCountries.length > 0
          ? incoming.delegateCountries
          : currentStore.delegateCountries,
      notificationSettings: incoming.notificationSettings || currentStore.notificationSettings,
      aiSettings: incoming.aiSettings || currentStore.aiSettings,
      aiCustomKbEntries: Array.isArray(incoming.aiCustomKbEntries) ? incoming.aiCustomKbEntries : [],
      aiThreads: [],
      aiMessages: [],
      aiProposals: [],
      aiUsageRecords: [],
      devPortal: preservedDevPortal,
    };

    restoreStoreState(nextState);

    appendVaultAudit(nextState, req, {
      action: "SYSTEM_BACKUP_RESTORED",
      outcome: "ALLOWED",
      details: `تمت استعادة النسخة الاحتياطية المؤرخة (${backupData.exportedAt}) بنجاح مع الحفاظ الكامل على إعدادات الخزنة والمطور.`,
    });
    saveStore();

    res.json({
      success: true,
      restoredFrom: backupData.exportedAt,
      summary: {
        officeNameAr: nextState.office.nameAr || "غير مسمى",
        users: nextState.users.length,
        customers: nextState.customers.length,
        candidates: nextState.candidates.length,
        requests: nextState.requests.length,
        invoices: nextState.invoices.length,
      },
      message: "تمت استعادة النسخة الاحتياطية بنجاح بعد التحقق الكامل من البنية وسلامة البيانات.",
      status: buildVaultStatusResponse(nextState, resolveConfiguredDevAuth()),
    });
  });
}
