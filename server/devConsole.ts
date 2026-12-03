import crypto from "crypto";
import express, { type NextFunction, type Request, type Response } from "express";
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
import { executeGuardedSql } from "./devSqlEngine.ts";
import { registerDevVaultRoutes } from "./devVaultController.ts";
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
  CSRF_COOKIE_NAME,
  generateSecureToken,
  hashPasswordSync,
  hashToken,
  parseCookies,
  SESSION_COOKIE_NAME,
  timingSafeStringEqual,
  verifyPasswordSync,
} from "./security.ts";
import {
  appendAuditLog,
  getStore,
  isOfficeInitialized,
  registerSessionInIndex,
  saveStore,
  type InternalSession,
} from "./store.ts";

const DEV_SESSION_COOKIE = "wasit_dev_session";
const DEV_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const SUPPORT_ACCESS_TTL_MS = 15 * 60 * 1000; // Strictly 15 minutes

const devLoginLimiter = new BruteForceLimiter({
  maxAttempts: 5,
  windowMs: 15 * 60 * 1000,
  lockMs: 15 * 60 * 1000,
});

function isHttpsRequest(req: Request): boolean {
  const proto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
  return req.secure || proto === "https";
}

function buildCookieString(name: string, value: string, maxAgeSeconds: number, isHttps: boolean): string {
  const parts = [`${name}=${encodeURIComponent(value)}`, "Path=/", "HttpOnly", `Max-Age=${maxAgeSeconds}`];
  if (isHttps) {
    parts.push("SameSite=None", "Secure", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  return parts.join("; ");
}

function resolveConfiguredDevAuth(): {
  envConfigured: boolean;
  email: string | null;
  passwordHash: string | null;
} {
  const envEmail = (process.env.DEV_PORTAL_EMAIL || "").trim().toLowerCase();
  const envHash = (process.env.DEV_PORTAL_PASSWORD_HASH || "").trim();
  if (envEmail && envHash) {
    return { envConfigured: true, email: envEmail, passwordHash: envHash };
  }
  const store = getStore();
  if (store.devPortal.credentials) {
    return {
      envConfigured: false,
      email: store.devPortal.credentials.email.trim().toLowerCase(),
      passwordHash: store.devPortal.credentials.passwordHash,
    };
  }
  return { envConfigured: false, email: null, passwordHash: null };
}

interface DevAuthenticatedRequest extends Request {
  devSession?: DevPortalSessionRecord;
}

function requireDevAuth(req: DevAuthenticatedRequest, res: Response, next: NextFunction): void {
  const store = getStore();
  const cookies = parseCookies(req.headers.cookie);
  const authHeader = req.headers.authorization || "";
  const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const rawToken = bearerToken || cookies[DEV_SESSION_COOKIE] || "";

  if (!rawToken) {
    res.status(401).json({ code: "DEV_UNAUTHORIZED", message: "يرجى تسجيل الدخول للوحة تحكم المطور." });
    return;
  }

  const tokenHash = hashToken(rawToken);
  const session = store.devPortal.sessions.find((s) => s.tokenHash === tokenHash && !s.isRevoked);
  if (!session || new Date(session.expiresAt).getTime() <= Date.now()) {
    res.status(401).json({ code: "DEV_SESSION_EXPIRED", message: "انتهت صلاحية جلسة المطور. يرجى إعادة الدخول." });
    return;
  }

  // CSRF & Origin guard for state-mutating developer actions
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method.toUpperCase())) {
    if (!verifySameOriginRequest(req)) {
      res.status(403).json({ code: "CSRF_ORIGIN_MISMATCH", message: "مصدر الطلب غير مصرح به." });
      return;
    }
    const headerCsrf = String(req.headers["x-dev-csrf-token"] || "");
    if (!bearerToken && (!headerCsrf || !timingSafeStringEqual(headerCsrf, session.csrfToken))) {
      res.status(403).json({ code: "DEV_CSRF_INVALID", message: "رمز الحماية (CSRF) للوحة المطور غير صالح." });
      return;
    }
  }

  req.devSession = session;
  next();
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

  // ------------------------------------------------------------------
  // 1. ISOLATED DEVELOPER AUTHENTICATION (CLAIM / LOGIN / STATUS / LOGOUT)
  // ------------------------------------------------------------------

  router.get("/auth/status", (req, res) => {
    const cfg = resolveConfiguredDevAuth();
    const store = getStore();
    const cookies = parseCookies(req.headers.cookie);
    const authHeader = req.headers.authorization || "";
    const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const rawToken = bearerToken || cookies[DEV_SESSION_COOKIE] || "";

    let authenticated = false;
    let email: string | null = null;
    let csrfToken: string | null = null;

    if (rawToken) {
      const tokenHash = hashToken(rawToken);
      const sess = store.devPortal.sessions.find(
        (s) => s.tokenHash === tokenHash && !s.isRevoked && new Date(s.expiresAt).getTime() > Date.now()
      );
      if (sess) {
        authenticated = true;
        email = sess.email;
        csrfToken = sess.csrfToken;
      }
    }

    const vault = store.devPortal.vault;
    const totpEnabled = Boolean(vault?.totpEnabled && vault?.totpSecretEncrypted);
    const masterRecoveryConfigured = Boolean(
      (process.env.DEV_MASTER_RECOVERY_KEY || "").trim() || vault?.masterRecoveryKeyHash
    );

    res.json({
      authenticated,
      email,
      csrfToken,
      envConfigured: cfg.envConfigured,
      needsInitialSetup: !cfg.envConfigured && !cfg.email,
      totpEnabled,
      masterRecoveryConfigured,
    });
  });

  // One-time atomic local developer claim (strictly disabled in production and once claimed OR when env vars are set)
  router.post("/auth/claim", (req, res) => {
    if (process.env.NODE_ENV === "production") {
      res.status(403).json({
        code: "DEV_CLAIM_DISABLED_IN_PROD",
        message: "التهيئة المباشرة لحساب المطور معطلة في بيئة الإنتاج. يرجى ضبط متغيرات البيئة DEV_PORTAL_EMAIL و DEV_PORTAL_PASSWORD_HASH.",
      });
      return;
    }

    const requiredClaimToken = (process.env.DEV_CLAIM_TOKEN || "").trim();
    if (requiredClaimToken) {
      const providedClaimToken = String(req.body?.claimToken || "").trim();
      if (!providedClaimToken || !timingSafeStringEqual(providedClaimToken, requiredClaimToken)) {
        res.status(403).json({
          code: "DEV_CLAIM_TOKEN_INVALID",
          message: "رمز التأسيس الأولي للمطور (DEV_CLAIM_TOKEN) غير صحيح.",
        });
        return;
      }
    }

    const cfg = resolveConfiguredDevAuth();
    if (cfg.envConfigured || cfg.email) {
      res.status(403).json({
        code: "DEV_ALREADY_CONFIGURED",
        message: "تم إعداد حساب المطور مسبقاً ولا يمكن إعادة التهيئة من الواجهة.",
      });
      return;
    }

    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    if (!email || !email.includes("@")) {
      res.status(400).json({ message: "يرجى إدخال بريد إلكتروني صحيح للمطور." });
      return;
    }
    if (password.length < 10) {
      res.status(400).json({ message: "يجب أن تتكون كلمة مرور المطور من 10 أحرف على الأقل." });
      return;
    }

    const store = getStore();
    const passwordHash = hashPasswordSync(password);
    store.devPortal.credentials = {
      email,
      passwordHash,
      claimedAt: new Date().toISOString(),
    };

    const rawToken = generateSecureToken();
    const csrfToken = generateSecureToken();
    const session: DevPortalSessionRecord = {
      id: crypto.randomUUID(),
      email,
      tokenHash: hashToken(rawToken),
      csrfToken,
      ipAddress: getClientIp(req),
      userAgent: String(req.headers["user-agent"] || "unknown").slice(0, 200),
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + DEV_SESSION_TTL_MS).toISOString(),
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
    saveStore();

    res.setHeader(
      "Set-Cookie",
      buildCookieString(DEV_SESSION_COOKIE, rawToken, Math.floor(DEV_SESSION_TTL_MS / 1000), isHttpsRequest(req))
    );
    res.status(201).json({
      authenticated: true,
      email,
      csrfToken,
      devToken: rawToken,
      envHashHelper: passwordHash,
      message: "تم إنشاء وتأمين حساب المطور بنجاح.",
    });
  });

  router.post("/auth/login", (req, res) => {
    const cfg = resolveConfiguredDevAuth();
    if (!cfg.email || !cfg.passwordHash) {
      res.status(400).json({
        code: "DEV_SETUP_REQUIRED",
        message: "لم يتم تهيئة حساب المطور بعد. استخدم نموذج التهيئة الأولية.",
      });
      return;
    }

    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const ip = getClientIp(req);

    const limitCheck = devLoginLimiter.check(ip, email || "dev");
    if (limitCheck.blocked) {
      res.status(429).json({
        code: "DEV_RATE_LIMITED",
        message: `تم تعليق محاولات الدخول مؤقتاً للحماية من التخمين. حاول مجدداً بعد ${Math.ceil(limitCheck.retryAfterSeconds / 60)} دقيقة.`,
      });
      return;
    }

    const validEmail = email === cfg.email;
    const validPass =
      verifyPasswordSync(password, cfg.passwordHash) ||
      verifySaltedSha256(password, cfg.passwordHash) ||
      (cfg.envConfigured && verifyConstantTimeSecret(password, cfg.passwordHash));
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
        saveStore();
      }
      res.status(401).json({
        code: "DEV_INVALID_CREDENTIALS",
        message: "بيانات دخول المطور غير صحيحة.",
      });
      return;
    }

    devLoginLimiter.recordSuccess(ip, email);

    const store = getStore();
    const rawToken = generateSecureToken();
    const csrfToken = generateSecureToken();
    const session: DevPortalSessionRecord = {
      id: crypto.randomUUID(),
      email,
      tokenHash: hashToken(rawToken),
      csrfToken,
      ipAddress: ip,
      userAgent: String(req.headers["user-agent"] || "unknown").slice(0, 200),
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + DEV_SESSION_TTL_MS).toISOString(),
      isRevoked: false,
    };
    store.devPortal.sessions = [session, ...store.devPortal.sessions.filter((s) => !s.isRevoked).slice(0, 14)];

    appendAuditLog({
      actorUserId: null,
      action: "DEV_PORTAL_LOGIN",
      entityName: "VendorControls",
      entityId: session.id,
      ipAddress: ip,
      newValues: { email },
    });
    saveStore();

    res.setHeader(
      "Set-Cookie",
      buildCookieString(DEV_SESSION_COOKIE, rawToken, Math.floor(DEV_SESSION_TTL_MS / 1000), isHttpsRequest(req))
    );
    res.json({
      authenticated: true,
      email,
      csrfToken,
      devToken: rawToken,
    });
  });

  router.post("/auth/logout", requireDevAuth, (req: DevAuthenticatedRequest, res) => {
    if (req.devSession) {
      req.devSession.isRevoked = true;
      saveStore();
    }
    res.setHeader("Set-Cookie", buildCookieString(DEV_SESSION_COOKIE, "", 0, isHttpsRequest(req)));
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

  router.post("/support-access/exchange", requireDevAuth, (req: DevAuthenticatedRequest, res) => {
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
      res.status(401).json({
        code: "INVALID_OR_EXPIRED_OTP",
        message: "رمز الدعم الفني غير صحيح أو منتهي الصلاحية أو تم استخدامه مسبقاً.",
      });
      return;
    }

    const targetUser = store.users.find((u) => u.id === otpRecord.grantedByUserId && !u.deletedAt);
    if (!targetUser) {
      res.status(404).json({ message: "حساب مانح الصلاحية غير متاح حالياً." });
      return;
    }

    otpRecord.usedAt = new Date(now).toISOString();

    const rawAgencyToken = generateSecureToken();
    const agencyCsrf = generateSecureToken();
    const supportExpiresAt = new Date(now + SUPPORT_ACCESS_TTL_MS).toISOString();

    const supportSession: InternalSession = {
      id: crypto.randomUUID(),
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
    saveStore();

    // Set agency session + CSRF cookies scoped strictly to 15 minutes
    const https = isHttpsRequest(req);
    const maxAgeSec = Math.floor(SUPPORT_ACCESS_TTL_MS / 1000);
    const csrfCookieParts = [
      `${CSRF_COOKIE_NAME}=${encodeURIComponent(agencyCsrf)}`,
      "Path=/",
      `Max-Age=${maxAgeSec}`,
      https ? "SameSite=None; Secure; Partitioned" : "SameSite=Lax",
    ];
    res.setHeader("Set-Cookie", [
      buildCookieString(SESSION_COOKIE_NAME, rawAgencyToken, maxAgeSec, https),
      csrfCookieParts.join("; "),
    ]);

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
    const sql = String(req.body?.sql || "").trim();
    const params = Array.isArray(req.body?.params) ? req.body.params : [];
    const confirmDestructive = Boolean(req.body?.confirmDestructive);
    const store = getStore();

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

  // Mount Zero-Trust Vault Shield, TOTP 2FA, Granular Reset, Credential Rescue & Safe Backup/Restore routes
  registerDevVaultRoutes(router, {
    requireDevAuth,
    resolveConfiguredDevAuth,
    devLoginLimiter,
  });

  return router;
}
