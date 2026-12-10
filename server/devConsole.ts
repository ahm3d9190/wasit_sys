import crypto from "crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import {
  computeExpiryForPlan,
  DEFAULT_VENDOR_FEATURE_FLAGS,
  evaluateLicenseStatus,
  LICENSE_PLAN_DAYS,
} from "../src/core/licensing/licenseEngine.ts";
import type {
  DevPortalSessionRecord,
  LicensePlanType,
  RuntimePolicyResponse,
  TelemetryErrorEntry,
  TelemetryErrorSource,
  VendorBroadcast,
  VendorBroadcastSeverity,
} from "../src/shared/types.ts";
import {
  BruteForceLimiter,
  getClientIp,
  hashSaltedSha256,
  verifyConstantTimeSecret,
  verifySaltedSha256,
  verifySameOriginRequest,
} from "./core/security/serverHardening.ts";
import { assertNotProtectedRecord } from "./core/security/protectedRecords.ts";
import { executeGuardedSql } from "./devSqlEngine.ts";
import { registerDevVaultRoutes, verifyZeroTrustVaultGate } from "./devVaultController.ts";
import {
  createTableSnapshot,
  getDatabaseHealthSummary,
  getTableRowsRef,
  MANAGED_TABLES,
  maskRowForDisplay,
  resolveTableDescriptor,
  restoreTableSnapshot,
} from "./repositories/storeRepository.ts";
import {
  AppError,
  CSRF_COOKIE_NAME,
  DEV_SESSION_COOKIE_NAME,
  LEGACY_DEV_SESSION_COOKIE_NAME,
  ValidationError,
  generateSecureToken,
  hashPasswordSync,
  hashToken,
  isProductionRuntime,
  parseCookies,
  SESSION_COOKIE_NAME,
  signDeveloperSessionToken,
  signSessionToken,
  timingSafeStringEqual,
  validatePasswordStrength,
  verifyPasswordSync,
  verifySignedDeveloperSessionToken,
} from "./security.ts";
import { isPostgresConfigured } from "./db/postgresPool.ts";
import {
  appendAuditLog,
  createDefaultDevVaultState,
  getDevVaultPassword,
  getStore,
  isOfficeInitialized,
  persistSessionAsync,
  registerSessionInIndex,
  saveStore,
  saveStoreAndFlush,
  setDevVaultPassword,
  syncStoreFromPostgresIfStale,
  toPublicUser,
  type InternalSession,
  type InternalUser,
} from "./store.ts";
import {
  markDevOwnerBridgeRequest,
  revokeAllUserSessions,
  type AuthContext,
} from "./middleware/auth.ts";
import { createNotification } from "./helpers/domainHelpers.ts";
import { createAiRouter } from "./ai/aiRoutes.ts";
import { registerBotControlCenterRoutes } from "./routes/botControlCenterRoutes.ts";
import { registerWhatsAppRoutes } from "./routes/whatsapp.routes.ts";
import { registerWhatsAppOpsRoutes } from "./routes/whatsappOps.routes.ts";
import { broadcastDataChange } from "./sse.ts";
import {
  normalizeDigitsToLatin,
  normalizePasswordInput,
} from "../src/shared/inputSanitizers.ts";
import { PERMISSION_CATALOG_LIST } from "../src/shared/permissionCatalog.ts";
import { ALL_ASSISTANT_MANAGER_PERMISSIONS, type AiAuthActor } from "./ai/rbacPolicy.ts";
import { executeGovernedBotTool, getBotCircuitBreakerStatus, queryBotForensicAudit } from "./services/wasitBotEngine.ts";
import { WASIT_BOT_TOOL_CATALOG } from "./services/wasitBotTools.ts";
import { validateLearnedSkillsCompatibility } from "./services/wasitBotV3Engine.ts";

const DEV_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const SUPPORT_ACCESS_TTL_MS = 15 * 60 * 1000; // Strictly 15 minutes

const devLoginLimiter = new BruteForceLimiter({
  maxAttempts: 5,
  windowMs: 15 * 60 * 1000,
  lockMs: 15 * 60 * 1000,
});

const devSupportOtpLimiter = new BruteForceLimiter({
  maxAttempts: 5,
  windowMs: 15 * 60 * 1000,
  lockMs: 15 * 60 * 1000,
});

function isHttpsRequest(req: Request): boolean {
  const proto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
  const origin = String(req.headers.origin || "").toLowerCase();
  const referer = String(req.headers.referer || "").toLowerCase();
  return (
    req.secure ||
    proto === "https" ||
    origin.startsWith("https://") ||
    referer.startsWith("https://") ||
    isProductionRuntime()
  );
}

function setDevAuthCookies(req: Request, res: Response, rawToken: string): void {
  const isHttps = isHttpsRequest(req);
  res.cookie(DEV_SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: isHttps,
    sameSite: "lax",
    path: "/",
    maxAge: DEV_SESSION_TTL_MS,
  });
  // Clean up any legacy cookie name so only developer_session stays active
  if (req.headers.cookie && req.headers.cookie.includes(LEGACY_DEV_SESSION_COOKIE_NAME)) {
    res.clearCookie(LEGACY_DEV_SESSION_COOKIE_NAME, {
      httpOnly: true,
      secure: isHttps,
      sameSite: "lax",
      path: "/",
    });
  }
}

function clearDevAuthCookies(req: Request, res: Response): void {
  const isHttps = isHttpsRequest(req);
  res.clearCookie(DEV_SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: isHttps,
    sameSite: "lax",
    path: "/",
  });
  res.clearCookie(LEGACY_DEV_SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: isHttps,
    sameSite: "lax",
    path: "/",
  });
}

export interface ResolvedDevAuthConfig {
  envConfigured: boolean;
  envPartial: boolean;
  missingEnvVars: string[];
  source: "ENV" | "ENV_RECOVERY_OVERRIDE" | "DB_CLAIMED" | "UNCONFIGURED";
  email: string | null;
  passwordHash: string | null;
  allowPlainSecret: boolean;
  allowHexSha256: boolean;
  envSecretFingerprint: string;
}

function resolveEnvPasswordCandidate(): {
  value: string;
  allowPlainSecret: boolean;
  allowHexSha256: boolean;
} | null {
  const devPassHash = (process.env.DEVELOPER_PASSWORD_HASH || "").trim();
  if (devPassHash) {
    return { value: devPassHash, allowPlainSecret: true, allowHexSha256: true };
  }
  const devPass = (process.env.DEVELOPER_PASSWORD || "").trim();
  if (devPass) {
    return { value: devPass, allowPlainSecret: true, allowHexSha256: false };
  }
  const legacyHash = (process.env.DEV_PORTAL_PASSWORD_HASH || "").trim();
  if (legacyHash) {
    return { value: legacyHash, allowPlainSecret: true, allowHexSha256: true };
  }
  const legacyPass = (process.env.DEV_PORTAL_PASSWORD || "").trim();
  if (legacyPass) {
    return { value: legacyPass, allowPlainSecret: true, allowHexSha256: false };
  }
  return null;
}

function resolveConfiguredDevAuth(): ResolvedDevAuthConfig {
  const envEmail = (process.env.DEVELOPER_EMAIL || process.env.DEV_PORTAL_EMAIL || "").trim().toLowerCase();
  const envSecret = resolveEnvPasswordCandidate();
  const store = getStore();
  const override = store.devPortal.recoveryOverride;

  if (envEmail && envSecret) {
    const fingerprint = hashToken(envSecret.value);
    if (
      override &&
      override.email === envEmail &&
      override.envSecretFingerprint === fingerprint &&
      store.devPortal.credentials?.email?.trim().toLowerCase() === envEmail &&
      store.devPortal.credentials?.passwordHash
    ) {
      return {
        envConfigured: true,
        envPartial: false,
        missingEnvVars: [],
        source: "ENV_RECOVERY_OVERRIDE",
        email: envEmail,
        passwordHash: store.devPortal.credentials.passwordHash,
        allowPlainSecret: false,
        allowHexSha256: true,
        envSecretFingerprint: fingerprint,
      };
    }
    return {
      envConfigured: true,
      envPartial: false,
      missingEnvVars: [],
      source: "ENV",
      email: envEmail,
      passwordHash: envSecret.value,
      allowPlainSecret: envSecret.allowPlainSecret,
      allowHexSha256: envSecret.allowHexSha256,
      envSecretFingerprint: fingerprint,
    };
  }

  if (envEmail && !envSecret) {
    if (
      override &&
      override.email === envEmail &&
      override.envSecretFingerprint === "MISSING_ENV_PASSWORD" &&
      store.devPortal.credentials?.email?.trim().toLowerCase() === envEmail &&
      store.devPortal.credentials?.passwordHash
    ) {
      return {
        envConfigured: true,
        envPartial: false,
        missingEnvVars: [],
        source: "ENV_RECOVERY_OVERRIDE",
        email: envEmail,
        passwordHash: store.devPortal.credentials.passwordHash,
        allowPlainSecret: false,
        allowHexSha256: true,
        envSecretFingerprint: "MISSING_ENV_PASSWORD",
      };
    }
    return {
      envConfigured: false,
      envPartial: true,
      missingEnvVars: ["DEVELOPER_PASSWORD"],
      source: "UNCONFIGURED",
      email: envEmail,
      passwordHash: null,
      allowPlainSecret: false,
      allowHexSha256: false,
      envSecretFingerprint: "MISSING_ENV_PASSWORD",
    };
  }

  if (!envEmail && envSecret) {
    return {
      envConfigured: false,
      envPartial: true,
      missingEnvVars: ["DEVELOPER_EMAIL"],
      source: "UNCONFIGURED",
      email: null,
      passwordHash: null,
      allowPlainSecret: false,
      allowHexSha256: false,
      envSecretFingerprint: hashToken(envSecret.value),
    };
  }

  if (store.devPortal.credentials?.email && store.devPortal.credentials?.passwordHash) {
    return {
      envConfigured: false,
      envPartial: false,
      missingEnvVars: [],
      source: "DB_CLAIMED",
      email: store.devPortal.credentials.email.trim().toLowerCase(),
      passwordHash: store.devPortal.credentials.passwordHash,
      allowPlainSecret: false,
      allowHexSha256: true,
      envSecretFingerprint: "",
    };
  }

  return {
    envConfigured: false,
    envPartial: false,
    missingEnvVars: ["DEVELOPER_EMAIL", "DEVELOPER_PASSWORD"],
    source: "UNCONFIGURED",
    email: null,
    passwordHash: null,
    allowPlainSecret: false,
    allowHexSha256: false,
    envSecretFingerprint: "",
  };
}

function verifyDevPasswordSecret(
  rawPassword: string,
  storedSecret: string,
  options: { allowPlainSecret: boolean; allowHexSha256: boolean }
): boolean {
  const trimmedInput = String(rawPassword ?? "").trim();
  const trimmedStored = String(storedSecret ?? "").trim();
  if (!trimmedInput || !trimmedStored) return false;

  if (trimmedStored.startsWith("scrypt$")) {
    return verifyPasswordSync(trimmedInput, trimmedStored);
  }
  if (trimmedStored.startsWith("sha256$")) {
    return verifySaltedSha256(trimmedInput, trimmedStored);
  }
  if (options.allowHexSha256 && /^[a-f0-9]{64}$/i.test(trimmedStored)) {
    return verifySaltedSha256(trimmedInput, trimmedStored);
  }
  if (options.allowPlainSecret) {
    return verifyConstantTimeSecret(trimmedInput, trimmedStored);
  }
  return false;
}

function buildMissingDevEnvMessage(missingEnvVars: string[]): string {
  const joined = missingEnvVars.join(" و ");
  return `إعدادات دخول المطور غير مكتملة على الخادم: متغير البيئة (${joined}) غير مضبوط. يرجى إضافته في إعدادات البيئة (Vercel Environment Variables) ثم إعادة النشر.`;
}

interface DevAuthenticatedRequest extends Request {
  devSession?: DevPortalSessionRecord;
}

async function resolveDevSessionFromRequest(
  req: Request
): Promise<{ session: DevPortalSessionRecord | null; viaCookie: boolean; expiredOrRevoked: boolean }> {
  const cookies = parseCookies(req.headers.cookie);
  const authHeader = req.headers.authorization || "";
  const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const cookieToken =
    (cookies[DEV_SESSION_COOKIE_NAME] || cookies[LEGACY_DEV_SESSION_COOKIE_NAME] || "").trim();

  const candidates: Array<{ rawToken: string; viaCookie: boolean }> = [];
  if (bearerToken) candidates.push({ rawToken: bearerToken, viaCookie: false });
  if (cookieToken && cookieToken !== bearerToken) {
    candidates.push({ rawToken: cookieToken, viaCookie: true });
  }
  if (candidates.length === 0) {
    return { session: null, viaCookie: false, expiredOrRevoked: false };
  }

  let sawExpiredOrRevoked = false;
  let store = getStore();
  let syncedOnce = false;

  for (const candidate of candidates) {
    const tokenHash = hashToken(candidate.rawToken);
    const signed = verifySignedDeveloperSessionToken(candidate.rawToken);

    let dbSession = (store.devPortal.sessions || []).find(
      (s) => s.tokenHash === tokenHash || (signed && s.id === signed.sid)
    );
    if (!dbSession && !syncedOnce && isPostgresConfigured()) {
      syncedOnce = true;
      await syncStoreFromPostgresIfStale().catch(() => {});
      store = getStore();
      dbSession = (store.devPortal.sessions || []).find(
        (s) => s.tokenHash === tokenHash || (signed && s.id === signed.sid)
      );
    }

    if (dbSession) {
      if (dbSession.isRevoked || new Date(dbSession.expiresAt).getTime() <= Date.now()) {
        sawExpiredOrRevoked = true;
        continue;
      }
      return { session: dbSession, viaCookie: candidate.viaCookie, expiredOrRevoked: false };
    }

    if (signed) {
      const credsUpdatedMs = store.devPortal.credentialsUpdatedAt
        ? new Date(store.devPortal.credentialsUpdatedAt).getTime()
        : 0;
      if (credsUpdatedMs > 0 && signed.iat < credsUpdatedMs) {
        sawExpiredOrRevoked = true;
        continue;
      }
      const reconstructed: DevPortalSessionRecord = {
        id: signed.sid,
        email: signed.email,
        tokenHash,
        csrfToken: signed.csrf,
        ipAddress: getClientIp(req),
        userAgent: String(req.headers["user-agent"] || "unknown").slice(0, 200),
        createdAt: new Date(signed.iat).toISOString(),
        expiresAt: new Date(signed.exp).toISOString(),
        isRevoked: false,
      };
      return { session: reconstructed, viaCookie: candidate.viaCookie, expiredOrRevoked: false };
    }

    sawExpiredOrRevoked = true;
  }

  return { session: null, viaCookie: false, expiredOrRevoked: sawExpiredOrRevoked };
}

async function requireDevAuth(req: DevAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const resolved = await resolveDevSessionFromRequest(req);

    if (!resolved.session) {
      if (resolved.expiredOrRevoked) {
        res.status(401).json({
          code: "DEV_SESSION_EXPIRED",
          message: "انتهت صلاحية جلسة المطور أو تم إنهاؤها. يرجى إعادة تسجيل الدخول.",
        });
        return;
      }
      res.status(401).json({
        code: "DEV_UNAUTHORIZED",
        message: "يرجى تسجيل الدخول للوحة تحكم المطور.",
      });
      return;
    }

    // CSRF & Origin guard for state-mutating developer actions
    if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method.toUpperCase())) {
      const hasOriginOrReferer = Boolean(req.headers.origin || req.headers.referer);
      if ((resolved.viaCookie || hasOriginOrReferer) && !verifySameOriginRequest(req)) {
        res.status(403).json({ code: "CSRF_ORIGIN_MISMATCH", message: "مصدر الطلب غير مصرح به." });
        return;
      }
      const headerCsrf = String(req.headers["x-dev-csrf-token"] || "");
      if (resolved.viaCookie && (!headerCsrf || !timingSafeStringEqual(headerCsrf, resolved.session.csrfToken))) {
        res.status(403).json({ code: "DEV_CSRF_INVALID", message: "رمز الحماية (CSRF) للوحة المطور غير صالح." });
        return;
      }
    }

    req.devSession = resolved.session;
    next();
  } catch {
    res.status(500).json({ code: "DEV_AUTH_CHECK_ERROR", message: "تعذر التحقق من جلسة المطور." });
  }
}

export function buildPublicRuntimePolicy(): RuntimePolicyResponse {
  const store = getStore();
  const license = store.devPortal.license;
  const evaluated = evaluateLicenseStatus(license);
  const now = Date.now();
  const activeBroadcasts = (store.devPortal.broadcasts || []).filter((b) => {
    if (!b.active) return false;
    if (b.expiresAt && new Date(b.expiresAt).getTime() <= now) return false;
    return true;
  });

  return {
    locked: evaluated.isLocked,
    lockReason: evaluated.lockReason,
    plan: evaluated.plan,
    remainingDays: evaluated.remainingDays,
    expiresAt: evaluated.expiresAt,
    devToolsLockEnabled: Boolean(license.devToolsLockEnabled),
    lockScreenTitleAr: license.lockScreenTitleAr,
    lockScreenMessageAr: license.lockScreenMessageAr,
    developerContactName: license.developerContactName,
    developerContactPhone: license.developerContactPhone,
    developerContactEmail: license.developerContactEmail,
    featureFlags: { ...DEFAULT_VENDOR_FEATURE_FLAGS, ...(store.devPortal.featureFlags || {}) },
    broadcasts: activeBroadcasts,
  };
}

export function recordTelemetryError(input: {
  source: TelemetryErrorSource;
  errorType: string;
  message: string;
  filePath?: string;
  functionName?: string;
  lineNumber?: number | null;
  columnNumber?: number | null;
  route?: string;
  stackTrace?: string;
  meta?: Record<string, unknown>;
}): TelemetryErrorEntry {
  const store = getStore();
  const nowIso = new Date().toISOString();
  const filePath = (input.filePath || "unknown").slice(0, 300);
  const functionName = (input.functionName || "<anonymous>").slice(0, 160);
  const errorType = (input.errorType || "Error").slice(0, 120);
  const message = (input.message || "Unexpected error").slice(0, 800);
  const lineNumber = typeof input.lineNumber === "number" && Number.isFinite(input.lineNumber) ? input.lineNumber : null;
  const columnNumber =
    typeof input.columnNumber === "number" && Number.isFinite(input.columnNumber) ? input.columnNumber : null;

  const existing = store.devPortal.errorLogs.find(
    (e) =>
      e.status === "NEW" &&
      e.source === input.source &&
      e.filePath === filePath &&
      e.lineNumber === lineNumber &&
      e.message === message
  );

  if (existing) {
    existing.occurrences += 1;
    existing.lastSeenAt = nowIso;
    if (input.stackTrace) existing.stackTrace = input.stackTrace.slice(0, 6000);
    saveStore();
    return existing;
  }

  const entry: TelemetryErrorEntry = {
    id: `ERR-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
    source: input.source,
    errorType,
    message,
    filePath,
    functionName,
    lineNumber,
    columnNumber,
    route: (input.route || "/").slice(0, 300),
    stackTrace: (input.stackTrace || "").slice(0, 6000),
    occurrences: 1,
    status: "NEW",
    firstSeenAt: nowIso,
    lastSeenAt: nowIso,
    resolvedAt: null,
    meta: input.meta,
  };

  store.devPortal.errorLogs.unshift(entry);
  if (store.devPortal.errorLogs.length > 250) {
    store.devPortal.errorLogs = store.devPortal.errorLogs.slice(0, 250);
  }
  saveStore();
  return entry;
}

export function parseBackendErrorStack(err: unknown): {
  errorType: string;
  message: string;
  filePath: string;
  functionName: string;
  lineNumber: number | null;
  columnNumber: number | null;
  stackTrace: string;
} {
  const errorObj = err instanceof Error ? err : new Error(String(err || "Unknown backend error"));
  const stack = errorObj.stack || "";
  const lines = stack
    .split("\n")
    .map((l) => l.trim())
    .slice(1);

  for (const line of lines) {
    if (line.includes("node_modules") || line.includes("node:internal")) continue;
    const m = line.match(/^at\s+(?:(.+?)\s+\()?((?:file:\/\/)?[^():\s]+):(\d+):(\d+)\)?$/);
    if (m) {
      return {
        errorType: errorObj.name || "BackendError",
        message: errorObj.message || "Unhandled server error",
        functionName: (m[1] || "<anonymous>").trim(),
        filePath: m[2].replace(/^file:\/\//, "").replace(process.cwd(), "").replace(/^\/+/, ""),
        lineNumber: Number(m[3]),
        columnNumber: Number(m[4]),
        stackTrace: stack,
      };
    }
  }

  return {
    errorType: errorObj.name || "BackendError",
    message: errorObj.message || "Unhandled server error",
    filePath: "server/routes.ts",
    functionName: "<handler>",
    lineNumber: null,
    columnNumber: null,
    stackTrace: stack,
  };
}

export function createDevConsoleRouter(): express.Router {
  const router = express.Router();

  // Strictly forbid CDN/browser caching across all isolated Developer Portal endpoints
  router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    next();
  });

  // ------------------------------------------------------------------
  // 1. ISOLATED DEVELOPER AUTHENTICATION (CLAIM / LOGIN / STATUS / LOGOUT)
  // ------------------------------------------------------------------

  router.get("/auth/status", async (req, res) => {
    if (isPostgresConfigured()) {
      await syncStoreFromPostgresIfStale().catch(() => {});
    }
    const cfg = resolveConfiguredDevAuth();
    const store = getStore();
    const resolved = await resolveDevSessionFromRequest(req);

    const authenticated = Boolean(resolved.session);
    const email = resolved.session?.email ?? null;
    const csrfToken = resolved.session?.csrfToken ?? null;

    const vault = store.devPortal.vault;
    const totpEnabled = Boolean(vault?.totpEnabled && vault?.totpSecretEncrypted);
    const masterRecoveryConfigured = Boolean(
      (process.env.DEVELOPER_RECOVERY_KEY || process.env.DEV_MASTER_RECOVERY_KEY || "").trim() ||
        vault?.masterRecoveryKeyHash
    );
    const isProd = isProductionRuntime();
    const needsInitialSetup = !isProd && !cfg.envConfigured && !cfg.envPartial && !cfg.email;
    const envMissingInProduction =
      (isProd && (!cfg.envConfigured || cfg.envPartial)) || cfg.envPartial;

    res.json({
      authenticated,
      email,
      csrfToken,
      envConfigured: cfg.envConfigured,
      envPartial: cfg.envPartial,
      envMissingInProduction,
      missingEnvVars: cfg.missingEnvVars,
      needsInitialSetup,
      totpEnabled,
      masterRecoveryConfigured,
    });
  });

  // One-time atomic local developer claim.
  // Hardened: always disabled on production hosts, and outside an explicit
  // local development runtime a DEV_CLAIM_TOKEN is mandatory.
  router.post("/auth/claim", async (req, res) => {
    if (isProductionRuntime()) {
      res.status(403).json({
        code: "DEV_CLAIM_DISABLED_IN_PROD",
        message:
          "التهيئة المباشرة لحساب المطور معطلة في بيئة الإنتاج. يرجى ضبط متغيرات البيئة DEVELOPER_EMAIL و DEVELOPER_PASSWORD في Vercel.",
      });
      return;
    }

    const nodeEnv = (process.env.NODE_ENV || "").trim().toLowerCase();
    const clientIp = getClientIp(req);
    const claimLimit = devLoginLimiter.check(clientIp, "dev-claim");
    if (claimLimit.blocked) {
      res.status(429).json({
        code: "DEV_RATE_LIMITED",
        message: "تم تعليق محاولات التهيئة مؤقتاً للحماية الأمنية.",
      });
      return;
    }
    const isLoopbackRequest =
      clientIp === "127.0.0.1" || clientIp === "::1" || clientIp === "::ffff:127.0.0.1";
    const tokenlessClaimAllowed = nodeEnv === "development" && isLoopbackRequest;
    const requiredClaimToken = (process.env.DEV_CLAIM_TOKEN || "").trim();

    if (!requiredClaimToken && !tokenlessClaimAllowed) {
      res.status(403).json({
        code: "DEV_CLAIM_TOKEN_REQUIRED",
        message:
          "تأسيس حساب المطور يتطلب ضبط DEV_CLAIM_TOKEN ما لم تكن تعمل في بيئة تطوير محلية (NODE_ENV=development) عبر loopback.",
      });
      return;
    }

    if (requiredClaimToken) {
      const providedClaimToken = String(req.body?.claimToken || "").trim();
      if (!providedClaimToken || !timingSafeStringEqual(providedClaimToken, requiredClaimToken)) {
        devLoginLimiter.recordFailure(clientIp, "dev-claim");
        res.status(403).json({
          code: "DEV_CLAIM_TOKEN_INVALID",
          message: "رمز التأسيس الأولي للمطور (DEV_CLAIM_TOKEN) غير صحيح.",
        });
        return;
      }
      devLoginLimiter.recordSuccess(clientIp, "dev-claim");
    }

    const cfg = resolveConfiguredDevAuth();
    if (cfg.envConfigured || cfg.envPartial || cfg.email) {
      res.status(403).json({
        code: "DEV_ALREADY_CONFIGURED",
        message: "تم إعداد حساب المطور مسبقاً ولا يمكن إعادة التهيئة من الواجهة.",
      });
      return;
    }

    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "").trim();
    if (!email || !email.includes("@")) {
      res.status(400).json({ message: "يرجى إدخال بريد إلكتروني صحيح للمطور." });
      return;
    }
    if (password.length < 10) {
      res.status(400).json({ message: "يجب أن تتكون كلمة مرور المطور من 10 أحرف على الأقل." });
      return;
    }

    const store = getStore();
    const nowIso = new Date().toISOString();
    const passwordHash = hashPasswordSync(password);
    store.devPortal.credentials = {
      email,
      passwordHash,
      claimedAt: nowIso,
    };
    store.devPortal.credentialsUpdatedAt = nowIso;

    const sessionId = crypto.randomUUID();
    const csrfToken = generateSecureToken();
    const iat = Date.now();
    const exp = iat + DEV_SESSION_TTL_MS;
    const rawToken = signDeveloperSessionToken({
      v: 1,
      aud: "DEVELOPER_PORTAL",
      sid: sessionId,
      email,
      csrf: csrfToken,
      iat,
      exp,
    });
    const session: DevPortalSessionRecord = {
      id: sessionId,
      email,
      tokenHash: hashToken(rawToken),
      csrfToken,
      ipAddress: getClientIp(req),
      userAgent: String(req.headers["user-agent"] || "unknown").slice(0, 200),
      createdAt: new Date(iat).toISOString(),
      expiresAt: new Date(exp).toISOString(),
      isRevoked: false,
    };
    store.devPortal.sessions.unshift(session);
    appendAuditLog({
      actorUserId: null,
      action: "DEV_PORTAL_LOGIN",
      entityName: "VendorControls",
      entityId: session.id,
      ipAddress: session.ipAddress,
      newValues: { event: "INITIAL_DEV_PORTAL_CLAIM", email },
    });
    await saveStoreAndFlush();

    setDevAuthCookies(req, res, rawToken);
    res.status(201).json({
      authenticated: true,
      email,
      csrfToken,
      devToken: rawToken,
      envHashHelper: passwordHash,
      message: "تم إنشاء وتأمين حساب المطور بنجاح.",
    });
  });

  router.post("/auth/login", async (req, res) => {
    if (isPostgresConfigured()) {
      await syncStoreFromPostgresIfStale().catch(() => {});
    }
    const cfg = resolveConfiguredDevAuth();

    if (cfg.envPartial) {
      res.status(503).json({
        code: "DEV_ENV_PARTIAL",
        missingEnvVars: cfg.missingEnvVars,
        message: buildMissingDevEnvMessage(cfg.missingEnvVars),
      });
      return;
    }

    if (!cfg.email || !cfg.passwordHash) {
      if (isProductionRuntime()) {
        res.status(503).json({
          code: "DEV_ENV_NOT_CONFIGURED",
          missingEnvVars: cfg.missingEnvVars,
          message: buildMissingDevEnvMessage(["DEVELOPER_EMAIL", "DEVELOPER_PASSWORD"]),
        });
        return;
      }
      res.status(400).json({
        code: "DEV_SETUP_REQUIRED",
        missingEnvVars: cfg.missingEnvVars,
        message: "لم يتم تهيئة حساب المطور بعد. استخدم نموذج التهيئة الأولية أو اضبط متغيرات البيئة DEVELOPER_EMAIL و DEVELOPER_PASSWORD.",
      });
      return;
    }

    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "").trim();
    const ip = getClientIp(req);

    const limitCheck = devLoginLimiter.check(ip, email || "dev");
    if (limitCheck.blocked) {
      res.status(429).json({
        code: "DEV_RATE_LIMITED",
        message: `تم تعليق محاولات الدخول مؤقتاً للحماية من التخمين. حاول مجدداً بعد ${Math.ceil(limitCheck.retryAfterSeconds / 60)} دقيقة.`,
      });
      return;
    }

    if (!email || !password) {
      res.status(400).json({
        code: "DEV_CREDENTIALS_EMPTY",
        message: "يرجى إدخال البريد الإلكتروني وكلمة المرور للمطور.",
      });
      return;
    }

    const validEmail = timingSafeStringEqual(email, cfg.email);
    const validPass = verifyDevPasswordSecret(password, cfg.passwordHash, {
      allowPlainSecret: cfg.allowPlainSecret,
      allowHexSha256: cfg.allowHexSha256,
    });
    if (!validEmail || !validPass) {
      const failState = devLoginLimiter.recordFailure(ip, email || "dev");
      if (failState.lockedNow) {
        appendAuditLog({
          actorUserId: null,
          action: "DEV_PORTAL_LOGIN_BLOCKED",
          entityName: "VendorControls",
          entityId: email || "unknown",
          ipAddress: ip,
          newValues: { failedAttempts: failState.attempts, lockedSeconds: failState.retryAfterSeconds },
        });
        await saveStoreAndFlush();
      }
      res.status(401).json({
        code: "DEV_INVALID_CREDENTIALS",
        message: cfg.envConfigured
          ? "بيانات دخول المطور غير صحيحة. تأكد من مطابقة البريد الإلكتروني وكلمة المرور مع القيم المضبوطة في متغيرات البيئة على الخادم."
          : "بيانات دخول المطور غير صحيحة.",
      });
      return;
    }

    devLoginLimiter.recordSuccess(ip, email);

    const store = getStore();
    const sessionId = crypto.randomUUID();
    const csrfToken = generateSecureToken();
    const iat = Date.now();
    const exp = iat + DEV_SESSION_TTL_MS;
    const rawToken = signDeveloperSessionToken({
      v: 1,
      aud: "DEVELOPER_PORTAL",
      sid: sessionId,
      email: cfg.email,
      csrf: csrfToken,
      iat,
      exp,
    });
    const session: DevPortalSessionRecord = {
      id: sessionId,
      email: cfg.email,
      tokenHash: hashToken(rawToken),
      csrfToken,
      ipAddress: ip,
      userAgent: String(req.headers["user-agent"] || "unknown").slice(0, 200),
      createdAt: new Date(iat).toISOString(),
      expiresAt: new Date(exp).toISOString(),
      isRevoked: false,
    };
    store.devPortal.sessions = [
      session,
      ...(store.devPortal.sessions || []).filter((s) => !s.isRevoked).slice(0, 14),
    ];

    appendAuditLog({
      actorUserId: null,
      action: "DEV_PORTAL_LOGIN",
      entityName: "VendorControls",
      entityId: session.id,
      ipAddress: ip,
      newValues: { email: cfg.email, authSource: cfg.source },
    });
    await saveStoreAndFlush();

    setDevAuthCookies(req, res, rawToken);
    res.json({
      authenticated: true,
      email: cfg.email,
      csrfToken,
      devToken: rawToken,
    });
  });

  router.post("/auth/logout", requireDevAuth, async (req: DevAuthenticatedRequest, res) => {
    if (req.devSession) {
      const store = getStore();
      const target = (store.devPortal.sessions || []).find((s) => s.id === req.devSession!.id);
      if (target) {
        target.isRevoked = true;
      } else {
        store.devPortal.sessions = [
          { ...req.devSession, isRevoked: true },
          ...(store.devPortal.sessions || []).slice(0, 14),
        ];
      }
      await saveStoreAndFlush();
    }
    clearDevAuthCookies(req, res);
    res.json({ success: true });
  });

  // ------------------------------------------------------------------
  // 2. OVERVIEW & SYSTEM HEALTH
  // ------------------------------------------------------------------

  router.get("/overview", requireDevAuth, (_req, res) => {
    const store = getStore();
    const license = store.devPortal.license;
    const evaluatedLicense = evaluateLicenseStatus(license);
    const dbHealth = getDatabaseHealthSummary();
    const now = Date.now();

    const activeSupportSessions = store.sessions
      .filter(
        (s) =>
          s.isSupportAccess &&
          !s.isRevoked &&
          s.supportExpiresAt &&
          new Date(s.supportExpiresAt).getTime() > now
      )
      .map((s) => {
        const user = store.users.find((u) => u.id === s.userId);
        return {
          sessionId: s.id,
          targetUserName: user?.fullName || "مستخدم المكتب",
          targetUserEmail: user?.email || "",
          grantedByName: s.supportGrantedByName || "المالك / المشرف",
          createdAt: s.createdAt,
          expiresAt: s.supportExpiresAt,
        };
      });

    const unresolvedErrors = store.devPortal.errorLogs.filter((e) => e.status === "NEW").length;

    res.json({
      officeNameAr: store.office.nameAr,
      license,
      evaluatedLicense,
      dbHealth,
      featureFlags: { ...DEFAULT_VENDOR_FEATURE_FLAGS, ...store.devPortal.featureFlags },
      broadcasts: store.devPortal.broadcasts,
      activeSupportSessions,
      telemetrySummary: {
        totalErrors: store.devPortal.errorLogs.length,
        unresolvedErrors,
        resolvedErrors: store.devPortal.errorLogs.length - unresolvedErrors,
      },
      snapshotsCount: store.devPortal.sqlSnapshots.length,
    });
  });

  // ------------------------------------------------------------------
  // 3. SUBSCRIPTION, LICENSING & REMOTE KILL-SWITCH
  // ------------------------------------------------------------------

  router.patch("/license", requireDevAuth, (req: DevAuthenticatedRequest, res) => {
    const store = getStore();
    const license = store.devPortal.license;
    const body = req.body || {};
    const prevSnapshot = {
      plan: license.plan,
      expiresAt: license.expiresAt,
      killSwitchActive: license.killSwitchActive,
      devToolsLockEnabled: license.devToolsLockEnabled,
    };

    const allowedPlans: LicensePlanType[] = ["TRIAL_30D", "MONTHLY", "ANNUAL", "LIFETIME"];
    if (body.plan && allowedPlans.includes(body.plan)) {
      license.plan = body.plan;
      if (body.resetPeriodFromNow !== false) {
        const now = new Date();
        license.startedAt = now.toISOString();
        license.expiresAt = computeExpiryForPlan(body.plan, now);
      }
    }

    if (typeof body.customExpiryIso === "string") {
      if (body.customExpiryIso.trim() === "") {
        license.expiresAt = null;
      } else {
        const parsed = new Date(body.customExpiryIso);
        if (!Number.isNaN(parsed.getTime())) {
          license.expiresAt = parsed.toISOString();
        }
      }
    }

    if (typeof body.extendDays === "number" && Number.isFinite(body.extendDays) && body.extendDays !== 0) {
      const baseMs =
        license.expiresAt && new Date(license.expiresAt).getTime() > Date.now()
          ? new Date(license.expiresAt).getTime()
          : Date.now();
      license.expiresAt = new Date(baseMs + body.extendDays * 24 * 60 * 60 * 1000).toISOString();
    }

    let killSwitchChanged = false;
    if (typeof body.killSwitchActive === "boolean" && body.killSwitchActive !== license.killSwitchActive) {
      license.killSwitchActive = body.killSwitchActive;
      killSwitchChanged = true;
    }
    if (typeof body.killSwitchReason === "string") {
      license.killSwitchReason = body.killSwitchReason.trim().slice(0, 400);
    }
    if (typeof body.devToolsLockEnabled === "boolean") {
      license.devToolsLockEnabled = body.devToolsLockEnabled;
    }
    if (typeof body.lockScreenTitleAr === "string" && body.lockScreenTitleAr.trim()) {
      license.lockScreenTitleAr = body.lockScreenTitleAr.trim().slice(0, 220);
    }
    if (typeof body.lockScreenMessageAr === "string" && body.lockScreenMessageAr.trim()) {
      license.lockScreenMessageAr = body.lockScreenMessageAr.trim().slice(0, 600);
    }
    if (typeof body.developerContactName === "string") {
      license.developerContactName = body.developerContactName.trim().slice(0, 120);
    }
    if (typeof body.developerContactPhone === "string") {
      license.developerContactPhone = body.developerContactPhone.trim().slice(0, 60);
    }
    if (typeof body.developerContactEmail === "string") {
      license.developerContactEmail = body.developerContactEmail.trim().slice(0, 120);
    }

    license.updatedAt = new Date().toISOString();

    appendAuditLog({
      actorUserId: null,
      action: killSwitchChanged ? "DEV_KILL_SWITCH_TOGGLED" : "DEV_LICENSE_UPDATED",
      entityName: "SystemLicense",
      entityId: "PRIMARY_LICENSE",
      ipAddress: getClientIp(req),
      oldValues: prevSnapshot,
      newValues: {
        plan: license.plan,
        expiresAt: license.expiresAt,
        killSwitchActive: license.killSwitchActive,
        devToolsLockEnabled: license.devToolsLockEnabled,
        updatedByDev: req.devSession?.email,
      },
    });
    saveStore();

    res.json({
      license,
      evaluatedLicense: evaluateLicenseStatus(license),
      message: "تم تحديث إعدادات الترخيص والحماية بنجاح.",
    });
  });

  router.post("/license/generate-key", requireDevAuth, (req: DevAuthenticatedRequest, res) => {
    const store = getStore();
    const allowedPlans: LicensePlanType[] = ["TRIAL_30D", "MONTHLY", "ANNUAL", "LIFETIME"];
    const plan: LicensePlanType = allowedPlans.includes(req.body?.plan) ? req.body.plan : "MONTHLY";
    const seg1 = crypto.randomBytes(2).toString("hex").toUpperCase();
    const seg2 = crypto.randomBytes(2).toString("hex").toUpperCase();
    const seg3 = crypto.randomBytes(2).toString("hex").toUpperCase();
    const keyCode = `WASIT-LIC-${seg1}-${seg2}-${seg3}`;

    const keyRecord = {
      id: crypto.randomUUID(),
      keyCode,
      plan,
      durationDays: LICENSE_PLAN_DAYS[plan],
      createdAt: new Date().toISOString(),
      redeemedAt: null,
      redeemedByEmail: null,
    };

    store.devPortal.license.renewalKeys.unshift(keyRecord);
    if (store.devPortal.license.renewalKeys.length > 30) {
      store.devPortal.license.renewalKeys = store.devPortal.license.renewalKeys.slice(0, 30);
    }
    saveStore();

    res.status(201).json({ key: keyRecord, message: "تم توليد مفتاح التجديد بنجاح." });
  });

  // ------------------------------------------------------------------
  // 4. CONSENT-BASED TEMPORARY SUPPORT ACCESS (6-DIGIT OTP EXCHANGE)
  // ------------------------------------------------------------------

  router.post("/support-access/exchange", requireDevAuth, async (req: DevAuthenticatedRequest, res) => {
    const ip = getClientIp(req);
    const sessionKey = req.devSession?.id || "dev";
    const otpLimit = devSupportOtpLimiter.check(ip, sessionKey);
    if (otpLimit.blocked) {
      res.status(429).json({
        code: "OTP_RATE_LIMITED",
        message: `تم تعليق محاولات رمز الدعم المؤقت للحماية الأمنية. حاول بعد ${Math.ceil(otpLimit.retryAfterSeconds / 60)} دقيقة.`,
      });
      return;
    }

    const code = String(req.body?.code || "").replace(/\s+/g, "");
    if (!/^\d{6}$/.test(code)) {
      res.status(400).json({ message: "يرجى إدخال رمز الدعم المؤقت المكون من 6 أرقام." });
      return;
    }

    const store = getStore();
    const now = Date.now();
    const codeHash = hashToken(code);

    const otpRecord = store.devPortal.supportOtps.find(
      (o) =>
        o.codeHash === codeHash &&
        !o.usedAt &&
        !o.revokedAt &&
        new Date(o.expiresAt).getTime() > now
    );

    if (!otpRecord) {
      const fail = devSupportOtpLimiter.recordFailure(ip, sessionKey);
      if (fail.lockedNow) {
        // Auto-revoke active unused OTPs on brute-force attempt
        for (const o of store.devPortal.supportOtps) {
          if (!o.usedAt && !o.revokedAt) {
            o.revokedAt = new Date(now).toISOString();
          }
        }
        saveStore();
      }
      res.status(401).json({
        code: "INVALID_OR_EXPIRED_OTP",
        message: "رمز الدعم الفني غير صحيح أو منتهي الصلاحية أو تم استخدامه مسبقاً.",
      });
      return;
    }

    devSupportOtpLimiter.recordSuccess(ip, sessionKey);

    const targetUser = store.users.find((u) => u.id === otpRecord.grantedByUserId && !u.deletedAt);
    if (!targetUser) {
      res.status(404).json({ message: "حساب مانح الصلاحية غير متاح حالياً." });
      return;
    }

    otpRecord.usedAt = new Date(now).toISOString();

    const sessionId = crypto.randomUUID();
    const agencyCsrf = generateSecureToken();
    const supportExpiresAt = new Date(now + SUPPORT_ACCESS_TTL_MS).toISOString();
    const expiresMs = now + SUPPORT_ACCESS_TTL_MS;
    const rawAgencyToken = signSessionToken({
      v: 1,
      sid: sessionId,
      uid: targetUser.id,
      csrf: agencyCsrf,
      iat: now,
      exp: expiresMs,
      abs: expiresMs,
      sup: {
        by: otpRecord.grantedByName,
        exp: supportExpiresAt,
      },
    });

    const supportSession: InternalSession = {
      id: sessionId,
      userId: targetUser.id,
      tokenHash: hashToken(rawAgencyToken),
      csrfToken: agencyCsrf,
      ipAddress: getClientIp(req),
      userAgent: `WASIT-SupportAccess (${req.devSession?.email || "dev"})`,
      expiresAt: supportExpiresAt,
      absoluteExpiresAt: supportExpiresAt,
      isRevoked: false,
      createdAt: new Date(now).toISOString(),
      isSupportAccess: true,
      supportGrantedByUserId: otpRecord.grantedByUserId,
      supportGrantedByName: otpRecord.grantedByName,
      supportExpiresAt,
    };

    store.sessions.push(supportSession);
    registerSessionInIndex(supportSession);

    appendAuditLog({
      actorUserId: targetUser.id,
      action: "SUPPORT_ACCESS_SESSION_STARTED",
      entityName: "SupportAccessSession",
      entityId: supportSession.id,
      ipAddress: getClientIp(req),
      newValues: {
        grantedByName: otpRecord.grantedByName,
        grantedByRole: otpRecord.grantedByRole,
        developerEmail: req.devSession?.email,
        expiresAt: supportExpiresAt,
      },
    });
    await persistSessionAsync(supportSession);
    saveStore();

    // Set agency session + CSRF cookies scoped strictly to 15 minutes
    res.cookie(SESSION_COOKIE_NAME, rawAgencyToken, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: SUPPORT_ACCESS_TTL_MS,
    });
    res.cookie(CSRF_COOKIE_NAME, agencyCsrf, {
      httpOnly: false,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: SUPPORT_ACCESS_TTL_MS,
    });

    res.json({
      success: true,
      sessionId: supportSession.id,
      grantedByName: otpRecord.grantedByName,
      expiresAt: supportExpiresAt,
      redirectUrl: "/",
      message: "تم فتح جلسة دعم فني مرخّصة لمدة 15 دقيقة بنجاح.",
    });
  });

  router.post("/support-access/revoke/:sessionId", requireDevAuth, (req: DevAuthenticatedRequest, res) => {
    const store = getStore();
    const sess = store.sessions.find((s) => s.id === req.params.sessionId && s.isSupportAccess);
    if (!sess) {
      res.status(404).json({ message: "جلسة الدعم الفني غير موجودة." });
      return;
    }
    sess.isRevoked = true;
    appendAuditLog({
      actorUserId: sess.supportGrantedByUserId || null,
      action: "SUPPORT_ACCESS_SESSION_REVOKED",
      entityName: "SupportAccessSession",
      entityId: sess.id,
      ipAddress: getClientIp(req),
      newValues: { revokedBy: `developer:${req.devSession?.email || "dev"}` },
    });
    saveStore();
    res.json({ success: true, message: "تم إنهاء جلسة الدعم الفني فوراً." });
  });

  // ------------------------------------------------------------------
  // 4B. ONE-TIME OFFICE OWNER RECOVERY TOKEN (WHEN OWNER LOSES RECOVERY KEY)
  // ------------------------------------------------------------------
  const DEV_RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const DEV_OWNER_RECOVERY_TTL_MS = 30 * 60 * 1000;

  router.get("/owner-recovery/status", requireDevAuth, (_req, res) => {
    const store = getStore();
    const owner = store.users.find((u) => u.id === store.office.ownerId && !u.deletedAt);
    const tokens = (store.devPortal.ownerRecoveryTokens || []).slice(0, 10).map((t) => ({
      id: t.id,
      issuedByEmail: t.issuedByEmail,
      createdAt: t.createdAt,
      expiresAt: t.expiresAt,
      usedAt: t.usedAt,
      revokedAt: t.revokedAt,
    }));
    res.json({
      isOfficeInitialized: isOfficeInitialized(store),
      ownerName: owner?.fullName || null,
      ownerEmail: owner?.email || null,
      hasPermanentRecoveryKey: Boolean(store.ownerRecoveryKeyHash),
      ownerRecoveryKeyUpdatedAt: store.office.ownerRecoveryKeyUpdatedAt || null,
      tokens,
    });
  });

  router.post("/owner-recovery/generate", requireDevAuth, (req: DevAuthenticatedRequest, res) => {
    const store = getStore();
    const owner = store.users.find(
      (u) => u.id === store.office.ownerId && !u.deletedAt && u.status === "ACTIVE"
    );
    if (!owner) {
      res.status(404).json({
        message: "لا يوجد حساب مالك مكتب نشط حالياً لإصدار رمز استرداد له.",
      });
      return;
    }

    if (!Array.isArray(store.devPortal.ownerRecoveryTokens)) {
      store.devPortal.ownerRecoveryTokens = [];
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    // Revoke any previous unused recovery tokens to enforce single active token
    for (const old of store.devPortal.ownerRecoveryTokens) {
      if (!old.usedAt && !old.revokedAt) {
        old.revokedAt = nowIso;
      }
    }

    const seg = () => {
      let s = "";
      for (let i = 0; i < 4; i++) {
        s += DEV_RECOVERY_ALPHABET[crypto.randomInt(0, DEV_RECOVERY_ALPHABET.length)];
      }
      return s;
    };
    const rawCode = `WASIT-DEV-${seg()}-${seg()}-${seg()}`;
    const expiresAt = new Date(nowMs + DEV_OWNER_RECOVERY_TTL_MS).toISOString();

    const record = {
      id: crypto.randomUUID(),
      tokenHash: hashToken(rawCode.toUpperCase()),
      issuedByEmail: req.devSession?.email || "developer",
      createdAt: nowIso,
      expiresAt,
      usedAt: null,
      revokedAt: null,
    };
    store.devPortal.ownerRecoveryTokens.unshift(record);
    if (store.devPortal.ownerRecoveryTokens.length > 25) {
      store.devPortal.ownerRecoveryTokens = store.devPortal.ownerRecoveryTokens.slice(0, 25);
    }

    appendAuditLog({
      actorUserId: owner.id,
      action: "DEV_OWNER_RECOVERY_TOKEN_ISSUED",
      entityName: "User",
      entityId: owner.id,
      ipAddress: getClientIp(req),
      newValues: {
        ownerEmail: owner.email,
        issuedByDeveloper: record.issuedByEmail,
        expiresAt,
      },
    });
    saveStore();

    res.status(201).json({
      code: rawCode,
      expiresAt,
      ownerName: owner.fullName,
      ownerEmail: owner.email,
      message: "تم إصدار رمز استرداد طارئ لمرة واحدة لمالك المكتب (صالح لمدة 30 دقيقة).",
    });
  });

  // ------------------------------------------------------------------
  // 5. DATABASE MONITOR, TABLE EXPLORER & GUARDED SQL CONSOLE
  // ------------------------------------------------------------------

  router.get("/db/tables", requireDevAuth, (_req, res) => {
    res.json(getDatabaseHealthSummary());
  });

  router.get("/db/tables/:tableName", requireDevAuth, (req, res) => {
    const desc = resolveTableDescriptor(req.params.tableName);
    if (!desc) {
      res.status(404).json({ message: "الجدول المطلوب غير موجود." });
      return;
    }
    const store = getStore();
    const rawRows = getTableRowsRef(store, desc.name);
    const search = String(req.query.q || "").trim().toLowerCase();
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 50));

    let rows = rawRows.map((r) => maskRowForDisplay(r, desc));
    if (search) {
      rows = rows.filter((r) => JSON.stringify(r).toLowerCase().includes(search));
    }

    const totalMatched = rows.length;
    const sliced = rows.slice(0, limit);
    const columns = Array.from(new Set(sliced.flatMap((r) => Object.keys(r))));

    res.json({
      table: {
        name: desc.name,
        labelAr: desc.labelAr,
        readOnly: Boolean(desc.readOnly),
        maskedFields: desc.maskedFields || [],
      },
      totalRows: rawRows.length,
      totalMatched,
      columns,
      rows: sliced,
    });
  });

  router.post("/db/tables/:tableName/rows", requireDevAuth, (req: DevAuthenticatedRequest, res) => {
    if (!verifyZeroTrustVaultGate(req, res, "DB_ROW_INSERT")) return;
    const desc = resolveTableDescriptor(req.params.tableName);
    if (!desc) {
      res.status(404).json({ message: "الجدول غير موجود." });
      return;
    }
    if (desc.readOnly) {
      res.status(403).json({ message: "هذا الجدول محمي للقراءة فقط (Audit Log)." });
      return;
    }
    const payload = req.body?.row;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      res.status(400).json({ message: "يجب إرسال بيانات السجل ككائن JSON صالح." });
      return;
    }

    const store = getStore();
    const snap = createTableSnapshot(desc.name, `TABLE_EXPLORER INSERT ${desc.name}`);
    const rows = getTableRowsRef(store, desc.name);
    const created: Record<string, unknown> = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ...payload,
    };
    rows.unshift(created);

    appendAuditLog({
      actorUserId: null,
      action: "DEV_TABLE_ROW_MUTATED",
      entityName: "DatabaseTable",
      entityId: `${desc.name}:${String(created.id)}`,
      ipAddress: getClientIp(req),
      newValues: { op: "INSERT", table: desc.name, snapshotId: snap.id, dev: req.devSession?.email },
    });
    saveStore();

    res.status(201).json({
      row: maskRowForDisplay(created, desc),
      snapshotId: snap.id,
      message: "تم إضافة السجل بنجاح مع حفظ نسخة احتياطية تلقائية.",
    });
  });

  router.patch("/db/tables/:tableName/rows/:rowId", requireDevAuth, (req: DevAuthenticatedRequest, res) => {
    if (!verifyZeroTrustVaultGate(req, res, "DB_ROW_UPDATE")) return;
    const desc = resolveTableDescriptor(req.params.tableName);
    if (!desc) {
      res.status(404).json({ message: "الجدول غير موجود." });
      return;
    }
    if (desc.readOnly) {
      res.status(403).json({ message: "هذا الجدول محمي للقراءة فقط (Audit Log)." });
      return;
    }
    const updates = req.body?.updates;
    if (!updates || typeof updates !== "object" || Array.isArray(updates)) {
      res.status(400).json({ message: "بيانات التعديل غير صالحة." });
      return;
    }

    const store = getStore();
    const rows = getTableRowsRef(store, desc.name);
    const target = rows.find((r) => String(r.id) === req.params.rowId);
    if (!target) {
      res.status(404).json({ message: "السجل المطلوب غير موجود في الجدول." });
      return;
    }
    try {
      assertNotProtectedRecord(store, { tableName: desc.name, row: target }, "تعديل السجل");
    } catch (guardErr) {
      res.status(403).json({
        message: guardErr instanceof Error ? guardErr.message : "السجل محمي ولا يمكن تعديله.",
      });
      return;
    }

    const snap = createTableSnapshot(desc.name, `TABLE_EXPLORER UPDATE ${desc.name} id=${req.params.rowId}`);
    for (const [k, v] of Object.entries(updates as Record<string, unknown>)) {
      if (k === "id" || desc.maskedFields?.includes(k)) continue;
      target[k] = v;
    }

    appendAuditLog({
      actorUserId: null,
      action: "DEV_TABLE_ROW_MUTATED",
      entityName: "DatabaseTable",
      entityId: `${desc.name}:${req.params.rowId}`,
      ipAddress: getClientIp(req),
      newValues: { op: "UPDATE", table: desc.name, snapshotId: snap.id, dev: req.devSession?.email },
    });
    saveStore();

    res.json({
      row: maskRowForDisplay(target, desc),
      snapshotId: snap.id,
      message: "تم تحديث السجل بنجاح مع حفظ نسخة احتياطية تلقائية.",
    });
  });

  router.delete("/db/tables/:tableName/rows/:rowId", requireDevAuth, (req: DevAuthenticatedRequest, res) => {
    if (!verifyZeroTrustVaultGate(req, res, "DB_ROW_DELETE")) return;
    const desc = resolveTableDescriptor(req.params.tableName);
    if (!desc) {
      res.status(404).json({ message: "الجدول غير موجود." });
      return;
    }
    if (desc.readOnly) {
      res.status(403).json({ message: "هذا الجدول محمي للقراءة فقط (Audit Log)." });
      return;
    }

    const store = getStore();
    const rows = getTableRowsRef(store, desc.name);
    const idx = rows.findIndex((r) => String(r.id) === req.params.rowId);
    if (idx === -1) {
      res.status(404).json({ message: "السجل المطلوب غير موجود." });
      return;
    }
    try {
      assertNotProtectedRecord(store, { tableName: desc.name, row: rows[idx] }, "حذف السجل");
    } catch (guardErr) {
      res.status(403).json({
        message: guardErr instanceof Error ? guardErr.message : "السجل محمي ولا يمكن حذفه.",
      });
      return;
    }

    const snap = createTableSnapshot(desc.name, `TABLE_EXPLORER DELETE ${desc.name} id=${req.params.rowId}`);
    rows.splice(idx, 1);

    appendAuditLog({
      actorUserId: null,
      action: "DEV_TABLE_ROW_MUTATED",
      entityName: "DatabaseTable",
      entityId: `${desc.name}:${req.params.rowId}`,
      ipAddress: getClientIp(req),
      newValues: { op: "DELETE", table: desc.name, snapshotId: snap.id, dev: req.devSession?.email },
    });
    saveStore();

    res.json({
      success: true,
      snapshotId: snap.id,
      message: "تم حذف السجل وحفظ نسخة احتياطية تلقائية للاستعادة.",
    });
  });

  router.post("/sql/execute", requireDevAuth, (req: DevAuthenticatedRequest, res) => {
    if (!verifyZeroTrustVaultGate(req, res, "SQL_EXECUTE")) return;
    const sql = String(req.body?.sql || "").trim();
    const params = Array.isArray(req.body?.params) ? req.body.params : [];
    const confirmDestructive = Boolean(req.body?.confirmDestructive);
    const store = getStore();
    if (
      /\b(update|delete|insert|truncate)\b/i.test(sql) &&
      /(CUS-2026-005|REQ-2026-090)/i.test(sql)
    ) {
      res.status(403).json({
        message: "محظور أمنياً: لا يمكن تنفيذ تعديلات SQL على السجلات المحمية CUS-2026-005 أو REQ-2026-090.",
      });
      return;
    }

    try {
      const result = executeGuardedSql({ sql, params, confirmDestructive });

      if (!result.requiresConfirmation) {
        store.devPortal.sqlHistory.unshift({
          id: crypto.randomUUID(),
          sql: sql.slice(0, 1200),
          paramsPreview: params.length ? JSON.stringify(params).slice(0, 300) : "[]",
          kind: result.kind,
          tableName: result.tableName,
          rowCount: result.rowCount,
          durationMs: result.durationMs,
          success: true,
          errorMessage: null,
          snapshotId: result.snapshotId,
          executedAt: new Date().toISOString(),
        });
        if (store.devPortal.sqlHistory.length > 60) {
          store.devPortal.sqlHistory = store.devPortal.sqlHistory.slice(0, 60);
        }

        if (result.kind === "MUTATION") {
          appendAuditLog({
            actorUserId: null,
            action: "DEV_SQL_MUTATION_EXECUTED",
            entityName: "DatabaseTable",
            entityId: result.tableName || "SQL_CONSOLE",
            ipAddress: getClientIp(req),
            newValues: {
              sql: sql.slice(0, 300),
              affectedRows: result.rowCount,
              snapshotId: result.snapshotId,
              dev: req.devSession?.email,
            },
          });
        }
        saveStore();
      }

      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "خطأ أثناء تنفيذ استعلام SQL.";
      store.devPortal.sqlHistory.unshift({
        id: crypto.randomUUID(),
        sql: sql.slice(0, 1200),
        paramsPreview: params.length ? JSON.stringify(params).slice(0, 300) : "[]",
        kind: "READ",
        tableName: null,
        rowCount: 0,
        durationMs: 0,
        success: false,
        errorMessage: msg,
        snapshotId: null,
        executedAt: new Date().toISOString(),
      });
      if (store.devPortal.sqlHistory.length > 60) {
        store.devPortal.sqlHistory = store.devPortal.sqlHistory.slice(0, 60);
      }
      saveStore();
      res.status(400).json({ message: msg });
    }
  });

  router.get("/sql/meta", requireDevAuth, (_req, res) => {
    const store = getStore();
    res.json({
      history: store.devPortal.sqlHistory,
      snapshots: store.devPortal.sqlSnapshots.map(({ rowsJson: _r, ...meta }) => meta),
      tables: MANAGED_TABLES.map((t) => ({ name: t.name, labelAr: t.labelAr, readOnly: Boolean(t.readOnly) })),
    });
  });

  router.post("/sql/snapshots/:snapshotId/restore", requireDevAuth, (req: DevAuthenticatedRequest, res) => {
    if (!verifyZeroTrustVaultGate(req, res, "SQL_SNAPSHOT_RESTORE")) return;
    try {
      const { snapshot, restoredCount } = restoreTableSnapshot(req.params.snapshotId);
      appendAuditLog({
        actorUserId: null,
        action: "DEV_SQL_SNAPSHOT_RESTORED",
        entityName: "DatabaseTable",
        entityId: `${snapshot.tableName}:${snapshot.id}`,
        ipAddress: getClientIp(req),
        newValues: { tableName: snapshot.tableName, restoredCount, dev: req.devSession?.email },
      });
      saveStore();
      res.json({
        success: true,
        tableName: snapshot.tableName,
        restoredCount,
        message: `تمت استعادة جدول ${snapshot.tableName} (${restoredCount} سجل) من النسخة ${snapshot.id}.`,
      });
    } catch (err) {
      res.status(400).json({ message: err instanceof Error ? err.message : "تعذر استعادة النسخة الاحتياطية." });
    }
  });

  // ------------------------------------------------------------------
  // 6. AUTOMATIC BUG & ERROR TELEMETRY
  // ------------------------------------------------------------------

  router.get("/telemetry/errors", requireDevAuth, (req, res) => {
    const store = getStore();
    const statusFilter = String(req.query.status || "ALL").toUpperCase();
    const sourceFilter = String(req.query.source || "ALL").toUpperCase();
    let list = store.devPortal.errorLogs;
    if (statusFilter === "NEW" || statusFilter === "RESOLVED") {
      list = list.filter((e) => e.status === statusFilter);
    }
    if (sourceFilter !== "ALL") {
      list = list.filter((e) => e.source === sourceFilter);
    }
    res.json({
      items: list,
      summary: {
        total: store.devPortal.errorLogs.length,
        newCount: store.devPortal.errorLogs.filter((e) => e.status === "NEW").length,
        resolvedCount: store.devPortal.errorLogs.filter((e) => e.status === "RESOLVED").length,
      },
    });
  });

  router.patch("/telemetry/errors/:id", requireDevAuth, (req, res) => {
    const store = getStore();
    const entry = store.devPortal.errorLogs.find((e) => e.id === req.params.id);
    if (!entry) {
      res.status(404).json({ message: "سجل الخطأ غير موجود." });
      return;
    }
    const nextStatus = req.body?.status === "RESOLVED" ? "RESOLVED" : "NEW";
    entry.status = nextStatus;
    entry.resolvedAt = nextStatus === "RESOLVED" ? new Date().toISOString() : null;
    saveStore();
    res.json({ entry });
  });

  router.delete("/telemetry/errors", requireDevAuth, (_req, res) => {
    const store = getStore();
    const before = store.devPortal.errorLogs.length;
    store.devPortal.errorLogs = store.devPortal.errorLogs.filter((e) => e.status !== "RESOLVED");
    const removed = before - store.devPortal.errorLogs.length;
    saveStore();
    res.json({ removed, message: `تم تنظيف ${removed} سجل خطأ تم إصلاحه.` });
  });

  // ------------------------------------------------------------------
  // 7. VENDOR FEATURE FLAGS, BROADCASTS & ONE-CLICK FULL BACKUP
  // ------------------------------------------------------------------

  router.patch("/feature-flags", requireDevAuth, (req: DevAuthenticatedRequest, res) => {
    const store = getStore();
    const incoming = req.body?.featureFlags || req.body || {};
    const prev = { ...store.devPortal.featureFlags };
    const keys = Object.keys(DEFAULT_VENDOR_FEATURE_FLAGS) as Array<keyof typeof DEFAULT_VENDOR_FEATURE_FLAGS>;
    for (const k of keys) {
      if (typeof incoming[k] === "boolean") {
        store.devPortal.featureFlags[k] = incoming[k];
      }
    }
    appendAuditLog({
      actorUserId: null,
      action: "DEV_FEATURE_FLAGS_UPDATED",
      entityName: "VendorControls",
      entityId: "FEATURE_FLAGS",
      ipAddress: getClientIp(req),
      oldValues: prev,
      newValues: { ...store.devPortal.featureFlags, dev: req.devSession?.email },
    });
    saveStore();
    res.json({
      featureFlags: store.devPortal.featureFlags,
      message: "تم تحديث تفعيل الوحدات التشغيلية بنجاح.",
    });
  });

  router.post("/broadcasts", requireDevAuth, (req: DevAuthenticatedRequest, res) => {
    const titleAr = String(req.body?.titleAr || "").trim();
    const messageAr = String(req.body?.messageAr || "").trim();
    const allowedSev: VendorBroadcastSeverity[] = ["INFO", "WARNING", "MAINTENANCE"];
    const severity: VendorBroadcastSeverity = allowedSev.includes(req.body?.severity) ? req.body.severity : "INFO";
    const expiresInHours = Number(req.body?.expiresInHours) || 0;

    if (!titleAr || !messageAr) {
      res.status(400).json({ message: "يرجى إدخال عنوان ونص الإشعار." });
      return;
    }

    const store = getStore();
    const item: VendorBroadcast = {
      id: `BRD-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
      titleAr: titleAr.slice(0, 160),
      messageAr: messageAr.slice(0, 600),
      severity,
      active: true,
      createdAt: new Date().toISOString(),
      expiresAt: expiresInHours > 0 ? new Date(Date.now() + expiresInHours * 60 * 60 * 1000).toISOString() : null,
    };

    store.devPortal.broadcasts.unshift(item);
    appendAuditLog({
      actorUserId: null,
      action: "DEV_BROADCAST_PUBLISHED",
      entityName: "VendorControls",
      entityId: item.id,
      ipAddress: getClientIp(req),
      newValues: { titleAr: item.titleAr, severity: item.severity, dev: req.devSession?.email },
    });
    saveStore();
    res.status(201).json({ broadcast: item, message: "تم نشر تنبيه المزوّد للمكتب بنجاح." });
  });

  router.patch("/broadcasts/:id", requireDevAuth, (req, res) => {
    const store = getStore();
    const item = store.devPortal.broadcasts.find((b) => b.id === req.params.id);
    if (!item) {
      res.status(404).json({ message: "التنبيه غير موجود." });
      return;
    }
    if (typeof req.body?.active === "boolean") {
      item.active = req.body.active;
    }
    saveStore();
    res.json({ broadcast: item });
  });

  router.delete("/broadcasts/:id", requireDevAuth, (req, res) => {
    const store = getStore();
    const idx = store.devPortal.broadcasts.findIndex((b) => b.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ message: "التنبيه غير موجود." });
      return;
    }
    store.devPortal.broadcasts.splice(idx, 1);
    saveStore();
    res.json({ success: true });
  });

  // Legacy unguarded download endpoint is locked behind Zero-Trust Vault Shield (POST /backup/export)
  router.get("/backup/download", requireDevAuth, (_req: DevAuthenticatedRequest, res) => {
    res.status(403).json({
      code: "VAULT_REQUIRED",
      message:
        "تم قفل التنزيل المباشر للنسخة الاحتياطية أمنياً. يرجى استخدام «مركز التهيئة والنسخ» مع التحقق عبر درع الخزنة (Vault Key + TOTP).",
    });
  });

  // ---------------------------------------------------------------------------
  // System Accounts Manager (View, Reveal/Change Password, Create Account, Status)
  // ---------------------------------------------------------------------------
  router.get("/accounts", requireDevAuth, (_req: DevAuthenticatedRequest, res) => {
    const store = getStore();
    const accounts = store.users
      .filter((u) => !u.deletedAt)
      .map((u) => {
        const pub = toPublicUser(u, store);
        return {
          id: pub.id,
          fullName: pub.fullName,
          username: pub.username || null,
          email: pub.email,
          phone: pub.phone ? normalizeDigitsToLatin(pub.phone) : null,
          status: pub.status,
          isOwner: pub.isOfficeOwner,
          roleIds: pub.roleIds,
          roles: pub.roles,
          delegateCountry: pub.delegateCountry || null,
          countryScopedAccess: Boolean(pub.countryScopedAccess),
          lastLoginAt: pub.lastLoginAt,
          createdAt: pub.createdAt,
          hasVaultPassword: Boolean(getDevVaultPassword(store, u.id)),
          vaultUpdatedAt: store.devPortal?.devCredentialVault?.[u.id]?.updatedAt || null,
        };
      });

    res.json({
      accounts,
      roles: store.roles.map((r) => ({
        id: r.id,
        name: r.name,
        displayNameAr: r.displayNameAr,
        descriptionAr: r.descriptionAr,
      })),
      countries: store.delegateCountries || [],
    });
  });

  router.post("/accounts/:userId/reveal-password", requireDevAuth, (req: DevAuthenticatedRequest, res) => {
    if (!verifyZeroTrustVaultGate(req, res, "DEV_ACCOUNT_PASSWORD_REVEAL")) return;
    const store = getStore();
    const user = store.users.find((u) => u.id === req.params.userId && !u.deletedAt);
    if (!user) {
      res.status(404).json({ message: "الحساب غير موجود." });
      return;
    }

    const vaultPassword = getDevVaultPassword(store, user.id);
    if (!store.devPortal.vault) {
      store.devPortal.vault = createDefaultDevVaultState();
    }
    const vaultState = store.devPortal.vault;
    vaultState.securityAuditLog.unshift({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      action: "DEV_ACCOUNT_PASSWORD_REVEALED",
      outcome: "ALLOWED",
      actorEmail: req.devSession?.email || "dev-console",
      ipAddress: getClientIp(req),
      userAgent: String(req.headers["user-agent"] || "dev-console").slice(0, 120),
      details: `Revealed credential status for ${user.email} (${user.id})`,
    });
    if (vaultState.securityAuditLog.length > 200) {
      vaultState.securityAuditLog = vaultState.securityAuditLog.slice(0, 200);
    }
    appendAuditLog({
      actorUserId: "dev-console",
      action: "DEV_ACCOUNT_PASSWORD_REVEALED",
      entityName: "User",
      entityId: user.id,
      ipAddress: getClientIp(req),
      newValues: { hasVaultPassword: Boolean(vaultPassword) },
    });
    saveStore();

    if (!vaultPassword) {
      res.json({
        hasVaultPassword: false,
        password: null,
        message: "مشفرة (اضغط تعيين كلمة سر جديدة)",
      });
      return;
    }

    res.json({
      hasVaultPassword: true,
      password: vaultPassword,
    });
  });

  router.post("/accounts/:userId/set-password", requireDevAuth, (req: DevAuthenticatedRequest, res) => {
    if (!verifyZeroTrustVaultGate(req, res, "DEV_ACCOUNT_PASSWORD_SET")) return;
    const store = getStore();
    const user = store.users.find((u) => u.id === req.params.userId && !u.deletedAt);
    if (!user) {
      res.status(404).json({ message: "الحساب غير موجود." });
      return;
    }

    const rawPwd = typeof req.body?.password === "string" ? req.body.password : "";
    const normalizedPwd = normalizePasswordInput(rawPwd);
    const strength = validatePasswordStrength(normalizedPwd);
    if (!strength.isValid) {
      res.status(400).json({ message: strength.errors.join(" — ") });
      return;
    }

    user.passwordHash = hashPasswordSync(normalizedPwd);
    if (req.body?.activate === true || user.status === "PENDING_ACTIVATION") {
      user.status = "ACTIVE";
    }
    setDevVaultPassword(store, user.id, normalizedPwd, req.devSession?.email || "dev-console");
    revokeAllUserSessions(user.id);
    store.loginAttempts = store.loginAttempts.filter(
      (a) => a.identifierNormalized !== user.email.toLowerCase()
    );

    appendAuditLog({
      actorUserId: "dev-console",
      action: "DEV_ACCOUNT_PASSWORD_CHANGED",
      entityName: "User",
      entityId: user.id,
      ipAddress: getClientIp(req),
    });
    saveStore();
    broadcastDataChange({
      scope: "office",
      method: "POST",
      path: `/api/dev/accounts/${user.id}/set-password`,
      timestamp: new Date().toISOString(),
    });

    res.json({
      success: true,
      userId: user.id,
      hasVaultPassword: true,
      message: "تم تحديث كلمة المرور بنجاح وحفظها في خزنة المطور.",
    });
  });

  router.post("/accounts", requireDevAuth, (req: DevAuthenticatedRequest, res) => {
    const store = getStore();
    const fullName = String(req.body?.fullName || "").trim();
    const username = req.body?.username ? String(req.body.username).trim() : null;
    const rawEmail = String(req.body?.email || "").trim().toLowerCase();
    const phone = req.body?.phone ? normalizeDigitsToLatin(String(req.body.phone).trim()) : null;
    const roleIds = Array.isArray(req.body?.roleIds) ? req.body.roleIds.map(String) : [];
    const rawPwd = typeof req.body?.password === "string" ? req.body.password : "";
    const normalizedPwd = normalizePasswordInput(rawPwd);
    const status = req.body?.status === "SUSPENDED" ? "SUSPENDED" : "ACTIVE";
    const delegateCountry = req.body?.delegateCountry ? String(req.body.delegateCountry).trim() : null;
    const countryScopedAccess = Boolean(req.body?.countryScopedAccess && delegateCountry);

    if (fullName.length < 2) {
      res.status(400).json({ message: "يرجى إدخال الاسم الكامل (حرفين على الأقل)." });
      return;
    }
    if (!rawEmail || !rawEmail.includes("@")) {
      res.status(400).json({ message: "يرجى إدخال بريد إلكتروني صحيح." });
      return;
    }
    const strength = validatePasswordStrength(normalizedPwd);
    if (!strength.isValid) {
      res.status(400).json({ message: strength.errors.join(" — ") });
      return;
    }
    if (store.users.some((u) => !u.deletedAt && u.email.toLowerCase() === rawEmail)) {
      res.status(409).json({ message: "البريد الإلكتروني مسجل لحساب آخر بالفعل." });
      return;
    }
    if (username && store.users.some((u) => !u.deletedAt && u.username?.toLowerCase() === username.toLowerCase())) {
      res.status(409).json({ message: "اسم المستخدم مسجل لحساب آخر بالفعل." });
      return;
    }

    const validRoles = store.roles.filter((r) => roleIds.includes(r.id));
    if (validRoles.length === 0) {
      res.status(400).json({ message: "يرجى اختيار دور وظيفي واحد على الأقل." });
      return;
    }

    const newUserId = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const newUser: InternalUser = {
      id: newUserId,
      email: rawEmail,
      username,
      passwordHash: hashPasswordSync(normalizedPwd),
      fullName,
      phone,
      status,
      roleIds: validRoles.map((r) => r.id),
      delegateCountry,
      countryScopedAccess,
      lastLoginAt: null,
      createdAt: nowIso,
      deletedAt: null,
      notificationPrefs: {
        inApp: true,
        whatsapp: true,
        sms: false,
        consentGiven: true,
        quietHoursStart: "23:00",
        quietHoursEnd: "07:00",
      },
    };

    store.users.push(newUser);
    setDevVaultPassword(store, newUserId, normalizedPwd, req.devSession?.email || "dev-console");
    appendAuditLog({
      actorUserId: "dev-console",
      action: "DEV_ACCOUNT_CREATED",
      entityName: "User",
      entityId: newUserId,
      ipAddress: getClientIp(req),
      newValues: { email: rawEmail, username, roleIds: newUser.roleIds, status },
    });
    saveStore();
    broadcastDataChange({
      scope: "office",
      method: "POST",
      path: "/api/dev/accounts",
      timestamp: nowIso,
    });

    const pub = toPublicUser(newUser, store);
    res.status(201).json({
      account: {
        id: pub.id,
        fullName: pub.fullName,
        username: pub.username || null,
        email: pub.email,
        phone: pub.phone,
        status: pub.status,
        isOwner: pub.isOfficeOwner,
        roleIds: pub.roleIds,
        roles: pub.roles,
        delegateCountry: pub.delegateCountry || null,
        countryScopedAccess: Boolean(pub.countryScopedAccess),
        lastLoginAt: pub.lastLoginAt,
        createdAt: pub.createdAt,
        hasVaultPassword: true,
      },
    });
  });

  router.patch("/accounts/:userId/status", requireDevAuth, (req: DevAuthenticatedRequest, res) => {
    const store = getStore();
    const user = store.users.find((u) => u.id === req.params.userId && !u.deletedAt);
    if (!user) {
      res.status(404).json({ message: "الحساب غير موجود." });
      return;
    }
    const nextStatus = req.body?.status === "SUSPENDED" ? "SUSPENDED" : "ACTIVE";
    if (user.id === store.office?.ownerId && nextStatus === "SUSPENDED") {
      res.status(400).json({ message: "لا يمكن تعليق حساب مالك المكتب الأساسي." });
      return;
    }
    user.status = nextStatus;
    if (nextStatus === "SUSPENDED") {
      revokeAllUserSessions(user.id);
    }
    appendAuditLog({
      actorUserId: "dev-console",
      action: "DEV_ACCOUNT_STATUS_CHANGED",
      entityName: "User",
      entityId: user.id,
      ipAddress: getClientIp(req),
      newValues: { status: nextStatus },
    });
    saveStore();
    broadcastDataChange({
      scope: "office",
      method: "PATCH",
      path: `/api/dev/accounts/${user.id}/status`,
      timestamp: new Date().toISOString(),
    });
    res.json({ success: true, status: nextStatus });
  });

  // ---------------------------------------------------------------------------
  // Embedded Unrestricted Developer AI Assistant («مساعد المطور الشامل»)
  // ---------------------------------------------------------------------------
  function buildDeveloperGodActor(req: DevAuthenticatedRequest): AiAuthActor {
    return {
      userId: "dev-console",
      userEmail: req.devSession?.email || "dev@wasit.local",
      userName: "Developer God Mode",
      isOwner: true,
      isDeveloperGodMode: true,
      roles: ["DEVELOPER_GOD_MODE", "OWNER", "General Manager"],
      roleLabelsAr: ["مطور النظام الشامل"],
      roleLabelsEn: ["Developer God Mode"],
      permissions: PERMISSION_CATALOG_LIST.map((p) => p.code),
      assignedCountry: null,
      maskFinancials: false,
      maskPhones: false,
      maskSponsorDetails: false,
      canManageSettings: true,
      canSendToReports: true,
      ipAddress: getClientIp(req),
    };
  }

  router.get("/ai/tools", requireDevAuth, (_req: DevAuthenticatedRequest, res) => {
    const devTools = [
      { name: "inspect_system_diagnostics", module: "developer", labelAr: "فحص تشخيصات النظام" },
      { name: "analyze_account_and_rbac_issues", module: "developer", labelAr: "تحليل وإصلاح الحسابات والصلاحيات" },
      { name: "inspect_and_patch_store_records", module: "developer", labelAr: "فحص وتعديل سجلات المستودع" },
      { name: "analyze_codebase_and_logs", module: "developer", labelAr: "تحليل السجلات والأخطاء" },
      { name: "run_system_health_repair", module: "developer", labelAr: "تشغيل الإصلاح الذاتي للنظام" },
    ];
    const erpTools = WASIT_BOT_TOOL_CATALOG.map((t) => ({
      name: t.name,
      module: t.module,
      labelAr: t.descriptionAr,
    }));
    res.json({
      mode: "DEVELOPER_GOD_MODE",
      totalTools: devTools.length + erpTools.length,
      tools: [...devTools, ...erpTools],
    });
  });

  router.get("/ai/observability", requireDevAuth, (_req: DevAuthenticatedRequest, res) => {
    const store = getStore();
    const audits = queryBotForensicAudit({ limit: 500 });
    const totalExecutions = audits.length;
    const successCount = audits.filter((a) => a.observedEffect?.result === "SUCCESS").length;
    const successRatePct = totalExecutions > 0 ? Math.round((successCount / totalExecutions) * 100) : 100;
    const activeSkills = (store.botLearnedSkills || []).filter((s) => s.status === "ACTIVE").length;
    const totalSkills = (store.botLearnedSkills || []).length;
    const overdueInvoices = (store.invoices || []).filter(
      (i) => i.status === "ISSUED" || i.status === "PARTIALLY_PAID"
    ).length;
    const stalledRequests = (store.requests || []).filter((r) => r.status === "OPEN").length;
    const pendingTasks = (store.botEmployeeTasks || []).filter((t) => t.status === "PENDING").length;
    const validToolNames = new Set(WASIT_BOT_TOOL_CATALOG.map((t) => t.name));
    const skillHealth = validateLearnedSkillsCompatibility(validToolNames);

    res.json({
      successRatePct,
      totalExecutions,
      activeSkills,
      totalSkills,
      skillHealth,
      circuitBreakers: getBotCircuitBreakerStatus(),
      proactiveBottlenecks: {
        overdueInvoices,
        stalledRequests,
        pendingTasks,
      },
    });
  });

  router.post("/ai/chat", requireDevAuth, async (req: DevAuthenticatedRequest, res) => {
    try {
      const message = String(req.body?.message || "").trim();
      const explicitTool = req.body?.toolName ? String(req.body.toolName).trim() : null;
      const explicitArgs =
        req.body?.args && typeof req.body.args === "object"
          ? (req.body.args as Record<string, unknown>)
          : {};
      const engineMode = req.body?.engineMode === "CUSTOM_MULTI_MODEL" ? "CUSTOM_MULTI_MODEL" : "OFFLINE_LOCAL";
      const language = req.body?.language === "en" ? "en" : "ar";

      if (!message && !explicitTool) {
        res.status(400).json({ message: "يرجى كتابة أمر أو تحديد أداة للتنفيذ." });
        return;
      }

      const actor = buildDeveloperGodActor(req);
      const threadId = `dev-ai-${crypto.randomUUID()}`;
      const messageId = `dev-msg-${crypto.randomUUID()}`;
      const executedTools: Array<{ toolName: string; result: unknown }> = [];

      const runTool = async (tName: string, tArgs: Record<string, unknown>) => {
        const result = await executeGovernedBotTool(tName, tArgs, {
          actor,
          threadId,
          messageId,
          language,
          richCards: [],
          proposals: [],
          traces: [],
          channel: "API",
          originalRequest: message || tName,
        });
        executedTools.push({ toolName: tName, result });
        return result;
      };

      if (explicitTool) {
        const out = await runTool(explicitTool, explicitArgs);
        const summary =
          (out as { summaryAr?: string; summaryEn?: string })?.summaryAr ||
          JSON.stringify(out, null, 2);
        res.json({
          reply: summary,
          engineMode,
          godMode: true,
          executedTools,
        });
        return;
      }

      const lower = message.toLowerCase();
      const replies: string[] = [];

      if (/إصلاح|اصلاح|repair|heal|فك تجميد|unfreeze/.test(lower)) {
        if (/حساب|مستخدم|مالك|مدير|owner|gm|account|login|دخول/.test(lower)) {
          const out = (await runTool("analyze_account_and_rbac_issues", {
            identifier: /gm|مدير/.test(lower) ? "gm" : "owner",
            autoRepair: true,
          })) as { summaryAr?: string };
          if (out?.summaryAr) replies.push(out.summaryAr);
        } else {
          const out = (await runTool("run_system_health_repair", {
            unfreeze: /تجميد|unfreeze/.test(lower),
          })) as { summaryAr?: string };
          if (out?.summaryAr) replies.push(out.summaryAr);
        }
      } else if (/مؤشرات|تحليل|احصائيات|إحصائيات|kpi|analytics/.test(lower)) {
        const out = (await runTool("analyze_operations_kpis", {})) as { summaryAr?: string; messageAr?: string };
        replies.push(out?.summaryAr || out?.messageAr || "تم تحليل مؤشرات الأداء الشاملة.");
      } else if (/سلة|محذوفات|استعادة|recycle|restore/.test(lower)) {
        const out = (await runTool("list_recycle_bin", {})) as { summaryAr?: string; items?: unknown[] };
        replies.push(
          out?.summaryAr ||
            `سلة المهملات: تم العثور على ${(out?.items || []).length} عناصر قابلة للاستعادة.`
        );
      } else if (/واتساب|whatsapp/.test(lower)) {
        const out = (await runTool("search_whatsapp_chats", { query: "" })) as { summaryAr?: string; chats?: unknown[] };
        replies.push(
          out?.summaryAr ||
            `محادثات واتساب: ${(out?.chats || []).length} محادثة متاحة. لإرسال رسالة مباشرة استخدم أداة send_whatsapp_message.`
        );
      } else if (/تنبيه|إشعار|اشعار|notification/.test(lower)) {
        const out = (await runTool("send_in_app_notification", {
          title: "تنبيه من وحدة المطور",
          body: message,
          targetRole: "ALL",
        })) as { summaryAr?: string; messageAr?: string };
        replies.push(out?.summaryAr || out?.messageAr || "تم إرسال الإشعار الداخلي بنجاح.");
      } else if (/مهمة|متابعة|تذكير|task|followup|reminder/.test(lower)) {
        const out = (await runTool("create_followup_task", {
          title: message.slice(0, 120),
        })) as { summaryAr?: string; messageAr?: string };
        replies.push(out?.summaryAr || out?.messageAr || "تم إنشاء مهمة المتابعة بنجاح.");
      } else if (/حساب|صلاحيات|مالك|مدير|account|rbac|owner|gm/.test(lower)) {
        const out = (await runTool("analyze_account_and_rbac_issues", {
          identifier: /gm|مدير عام|المدير/.test(lower) ? "gm" : "owner",
          autoRepair: false,
        })) as { summaryAr?: string };
        if (out?.summaryAr) replies.push(out.summaryAr);
      } else if (/سجل|أخطاء|اخطاء|log|error|audit|تدقيق/.test(lower)) {
        const out = (await runTool("analyze_codebase_and_logs", {})) as { summaryAr?: string };
        if (out?.summaryAr) replies.push(out.summaryAr);
      } else if (/جدول|بيانات|سجلات|table|record|patch|store|users|customers|candidates/.test(lower)) {
        const tableMatch = lower.match(/\b(users|customers|candidates|requests|invoices|procedures|whatsappchats)\b/);
        const out = (await runTool("inspect_and_patch_store_records", {
          tableName: tableMatch ? tableMatch[1] : "users",
        })) as { summaryAr?: string };
        if (out?.summaryAr) replies.push(out.summaryAr);
      } else {
        // Default: comprehensive system diagnostics
        const diag = (await runTool("inspect_system_diagnostics", {})) as { summaryAr?: string };
        if (diag?.summaryAr) replies.push(diag.summaryAr);
      }

      res.json({
        reply:
          replies.join("\n\n") ||
          "تم تنفيذ طلب المطور بنجاح بصلاحية DEVELOPER_GOD_MODE الكاملة.",
        engineMode,
        godMode: true,
        executedTools,
      });
    } catch (err) {
      res.status(500).json({
        message: err instanceof Error ? err.message : "تعذر تنفيذ أمر مساعد المطور",
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Full WASIT Smart Assistant & Control Center Bridge (`/api/dev/assistant-bridge/*`)
  // Authenticates exclusively via verified Developer Console session + mounts full
  // Office Owner / Manager Smart Assistant, Control Center, Custom Prompts & WhatsApp Ops.
  // ---------------------------------------------------------------------------
  const assistantBridgeRouter = express.Router();
  assistantBridgeRouter.use(requireDevAuth);
  assistantBridgeRouter.use((req: DevAuthenticatedRequest, _res, next) => {
    const store = getStore();
    const ownerUser =
      (store.office?.ownerId
        ? store.users.find((u) => u.id === store.office.ownerId && !u.deletedAt)
        : undefined) ||
      store.users.find((u) => !u.deletedAt && u.status === "ACTIVE") ||
      ({
        id: "dev-console",
        email: req.devSession?.email || "dev@wasit.local",
        username: "dev-console",
        passwordHash: "",
        fullName: "Developer God Mode (Office Manager)",
        phone: null,
        status: "ACTIVE",
        roleIds: [],
        delegateCountry: null,
        countryScopedAccess: false,
        lastLoginAt: null,
        createdAt: new Date().toISOString(),
        deletedAt: null,
        notificationPrefs: {
          inApp: true,
          whatsapp: true,
          sms: false,
          consentGiven: true,
          quietHoursStart: "22:00",
          quietHoursEnd: "08:00",
        },
      } as InternalUser);

    const bridgeAuth: AuthContext = {
      userId: "dev-console",
      sessionId: `dev-bridge-${req.devSession?.id || "active"}`,
      csrfToken: "",
      user: {
        ...ownerUser,
        id: "dev-console",
        fullName: "Developer / Office Manager",
        email: req.devSession?.email || ownerUser.email,
        countryScopedAccess: false,
        delegateCountry: null,
      },
      isOwner: true,
      roles: ["OWNER", "General Manager", "DEVELOPER_GOD_MODE"],
      permissions: ALL_ASSISTANT_MANAGER_PERMISSIONS,
    };
    markDevOwnerBridgeRequest(req, bridgeAuth);
    next();
  });

  const devNotifyManagement = (params: {
    titleAr: string;
    titleEn: string;
    bodyAr: string;
    bodyEn: string;
    priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
    category: string;
    linkedSection: string;
  }) => {
    const store = getStore();
    const targetRoleIds = new Set(
      store.roles
        .filter((r) => ["General Manager", "Supervisor", "Operations Manager"].includes(r.name))
        .map((r) => r.id)
    );
    const recipients = store.users
      .filter(
        (u) =>
          u.status === "ACTIVE" &&
          !u.deletedAt &&
          (u.id === store.office.ownerId || u.roleIds.some((rid) => targetRoleIds.has(rid)))
      )
      .map((u) => u.id);
    createNotification({
      userIds: recipients,
      titleAr: params.titleAr,
      titleEn: params.titleEn,
      bodyAr: params.bodyAr,
      bodyEn: params.bodyEn,
      priority: params.priority,
      category: params.category,
      linkedSection: params.linkedSection,
      isSystemSmartAlert: true,
    });
  };

  const devAiRouter = createAiRouter({
    requireAuth: requireDevAuth,
    getClientIp,
    notifyManagement: devNotifyManagement,
    getActorOverride: (req) => buildDeveloperGodActor(req as DevAuthenticatedRequest),
  });

  assistantBridgeRouter.use("/ai", devAiRouter);
  assistantBridgeRouter.use("/assistant", devAiRouter);
  registerBotControlCenterRoutes(assistantBridgeRouter);
  registerWhatsAppRoutes(assistantBridgeRouter);
  registerWhatsAppOpsRoutes(assistantBridgeRouter);

  assistantBridgeRouter.post("/office/system-freeze", (req: DevAuthenticatedRequest, res, next) => {
    try {
      const schema = z.object({
        frozen: z.boolean(),
        reason: z.string().trim().max(300).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات تجميد النظام غير صالحة");
      const store = getStore();
      const now = new Date().toISOString();
      const prevFrozen = Boolean(store.office.settings.systemFrozen);
      store.office.settings.systemFrozen = parsed.data.frozen;
      store.office.settings.systemFrozenAt = parsed.data.frozen ? now : null;
      store.office.settings.systemFrozenReason = parsed.data.frozen
        ? parsed.data.reason || "تجميد تشغيلي مؤقت من لوحة تحكم المطور"
        : null;
      store.office.updatedAt = now;

      let revokedSessionsCount = 0;
      if (parsed.data.frozen) {
        for (const sess of store.sessions) {
          if (sess.userId !== store.office.ownerId && !sess.isRevoked) {
            sess.isRevoked = true;
            revokedSessionsCount += 1;
          }
        }
      }

      appendAuditLog({
        actorUserId: "dev-console",
        action: parsed.data.frozen ? "OFFICE_SYSTEM_FROZEN" : "OFFICE_SYSTEM_UNFROZEN",
        entityName: "OfficeProfile",
        entityId: store.office.id,
        ipAddress: getClientIp(req),
        oldValues: { systemFrozen: prevFrozen },
        newValues: {
          systemFrozen: parsed.data.frozen,
          reason: store.office.settings.systemFrozenReason,
          revokedSessionsCount,
          via: "DEV_CONSOLE_ASSISTANT_BRIDGE",
        },
      });
      saveStore();
      res.json({ office: store.office, revokedSessionsCount });
    } catch (err) {
      next(err);
    }
  });

  assistantBridgeRouter.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        error: err.userMessage,
        message: err.userMessage,
        code: err.code,
      });
      return;
    }
    if (err instanceof z.ZodError) {
      const msg = err.issues[0]?.message || "بيانات الإدخال غير صالحة";
      res.status(400).json({ error: msg, message: msg, code: "VALIDATION_ERROR" });
      return;
    }
    res.status(500).json({
      error: "حدث خطأ داخلي في مساعد المطور",
      message: "حدث خطأ داخلي في مساعد المطور",
      code: "INTERNAL_ERROR",
    });
  });

  router.use("/assistant-bridge", assistantBridgeRouter);

  // Mount Zero-Trust Vault Shield, TOTP 2FA, Granular Reset, Credential Rescue & Safe Backup/Restore routes
  registerDevVaultRoutes(router, {
    requireDevAuth,
    resolveConfiguredDevAuth,
    devLoginLimiter,
  });

  return router;
}
