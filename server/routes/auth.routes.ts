import express, { type Request, type Response, type NextFunction } from "express";
import crypto from "crypto";
import { z } from "zod";
import {
  DEFAULT_APPEARANCE_SETTINGS,
  DEFAULT_BRANDING_CONTENT,
  DEFAULT_EXTERNAL_PROCEDURE_FEATURES,
  DEFAULT_EXTERNAL_PROCEDURE_SETTINGS,
  DEFAULT_EXTERNAL_PROCEDURE_SLA_DAYS,
  DEFAULT_EXTERNAL_PROCEDURE_TEMPLATES,
  DEFAULT_FINANCE_FEATURES,
  DEFAULT_FINANCE_SETTINGS,
  DEFAULT_FINANCE_TEMPLATES,
  DEFAULT_INTERVIEW_FEATURES,
  DEFAULT_QR_CODE_SETTINGS,
  DEFAULT_RECYCLE_BIN_SETTINGS,
  DEFAULT_REPORT_FEATURES,
  DEFAULT_REPORT_SETTINGS,
  SOVEREIGN_PERMISSIONS,
  type AppearanceSettings,
  type ArchivedRequestSnapshot,
  type BrandingCardIconKey,
  type BrandingContentSettings,
  type CancellationReasonCategory,
  type CandidateRecord,
  type CandidateStatus,
  type CustomOfficeReport,
  type ExternalProcedure,
  type ExternalProcedureSettings,
  type ExternalProcedureStage,
  type FinanceSettings,
  type IdleTimeoutMinutes,
  type ImportConflictItem,
  type InterviewFeatureFlags,
  type ManualReminder,
  type ModuleVisibilityMap,
  type NotificationActionTarget,
  type NotificationSoundType,
  type NotificationSystemSettings,
  type OfferFeedbackType,
  type PaymentMethod,
  type PaymentType,
  type PermissionCode,
  type ProcedureCancellationReason,
  type ProtectedDocument,
  type QrCodeSettings,
  type RecruitmentRequest,
  type ReminderLinkedType,
  type ReminderPriority,
  type ReminderRecurrence,
  type RecruitmentStageRow,
  type RecycleBinEntityType,
  type RecycleBinItem,
  type RecycleBinRetentionDays,
  type RecycleBinSettings,
  type ReportSettings,
  type RequestDocumentCategory,
  type RequestLinkedCandidate,
  type ServiceHubConfig,
  type SupportTicket,
  type TelemetryErrorSource,
} from "../../src/shared/types.ts";
import {
  applyVendorFlagsToVisibility,
  computeExpiryForPlan,
  evaluateLicenseStatus,
} from "../../src/core/licensing/licenseEngine.ts";
import { BruteForceLimiter, sanitizeJsonBodyMiddleware } from "../core/security/serverHardening.ts";
import {
  buildPublicRuntimePolicy,
  createDevConsoleRouter,
  parseBackendErrorStack,
  recordTelemetryError,
} from "../devConsole.ts";
import {
  AppError,
  AuthenticationError,
  AuthorizationError,
  ConcurrencyConflictError,
  CSRF_COOKIE_NAME,
  NotFoundError,
  SESSION_ABSOLUTE_MS,
  SESSION_COOKIE_NAME,
  SESSION_IDLE_MS,
  ValidationError,
  assertSafeNotificationPayload,
  computeModuleVisibility,
  decryptSensitiveField,
  encryptSensitiveField,
  generateSecureToken,
  hashPasswordSync,
  hashToken,
  isSovereignPermission,
  maskPassportNumber,
  normalizeToE164,
  parseCookies,
  resolveSafeMimeType,
  sanitizeCsvCell,
  sanitizeSafeHttpsUrl,
  signSessionToken,
  timingSafeStringEqual,
  validatePasswordStrength,
  validatePermissionOverridePolicy,
  validateRoleAssignmentHierarchy,
  verifyPasswordSync,
  verifySignedSessionToken,
} from "../security.ts";
import { isPostgresConfigured } from "../db/postgresPool.ts";
import { findAllUsersInPostgres, findOfficeKvInPostgres, loadDatabaseStateFromPostgres } from "../db/postgresPersistence.ts";
import {
  adjustLineItemQuantity,
  applyCancellationReleaseToLineItem,
  applyHandoverHiredToLineItem,
  applyReservationToLineItem,
  buildInitialQuantities,
  computeAgeFromDob,
  deriveRequestStatus,
  evaluateCandidateMatch,
  runWithIdempotency,
  withOrderedLocks,
} from "../engine.ts";
import {
  appendAuditLog,
  createDefaultNotificationSettings,
  findSessionAuthoritative,
  findSessionByTokenHash,
  findUserAuthoritative,
  getStore,
  hydrateStoreState,
  isOfficeInitialized,
  persistSessionAsync,
  persistUserAsync,
  readDocumentBuffer,
  registerSessionInIndex,
  restoreStoreState,
  revokeSessionAuthoritative,
  revokeUserSessionsAuthoritative,
  sanitizeCandidate,
  saveStore,
  saveStoreAndFlush,
  scheduleDebouncedSave,
  setDevVaultPassword,
  syncUserIntoCache,
  toPublicUser,
  type DatabaseState,
  type InternalUser,
} from "../store.ts";
import {
  normalizeAuthIdentifier,
  normalizePasswordInput,
  normalizePhoneIdentifier,
} from "../../src/shared/inputSanitizers.ts";
import {
  buildSafeWhatsAppUrl,
  getOutboxTemplateLabelAr,
  getReminderLinkedSection,
  sanitizeArabicNotificationText,
} from "../../src/core/notifications/arabicLabels.ts";
import * as XLSX from "xlsx";
import { parseRecruitmentDocument } from "../documentParser.ts";
import { buildStructuredCvMarkdown, parseCandidateCv } from "../cvParser.ts";
import { createAiRouter } from "../ai/aiRoutes.ts";
import {
  applySinglePayloadRestore,
  buildMaskedRecyclePreview,
  checkCandidatePassportConflict,
  computeRemainingRetentionDays,
  findMissingParentDependencies,
  getRecycleBinSettings,
  getRecycleCategoryTab,
  inferRecycleItemCountryHint,
  isRecycleItemInCountryScope,
  purgeExpiredRecycleBinItems,
  sanitizeRecycleSubtitle,
} from "../recycleBin.ts";
import {
  attachSupportDocument,
  createDefaultSupportGuideArticles,
  enrichTicketWithAttachments,
  getSupportCapabilities,
  getSupportSettings,
  notifyTicketCreatorOnUpdate,
  notifyUrgentSupportTicket,
  resolveLinkableRecord,
  searchLinkableRecords,
} from "../support.ts";

import {
  type AuthContext,
  assertPerm,
  clearAuthCookies,
  extractSessionToken,
  getClientIp,
  getEffectiveCountryScope,
  getEffectiveFieldMasking,
  hasAnyPermission,
  isCandidateInCountryScope,
  isHttpsRequest,
  isRequestInCountryScope,
  maskPhoneValue,
  matchesCountryScope,
  normCountryToken,
  requireAuth,
  resolveAuthenticatedSession,
  revokeAllUserSessions,
  setAuthCookies,
} from "../middleware/auth.ts";
import {
  syncOfficeDelayAlerts,
} from "../helpers/domainHelpers.ts";

export function registerAuthRoutes(router: express.Router): void {
  // -------------------------------------------------------------------------
  // Health Check
  // -------------------------------------------------------------------------
  router.get("/health", (_req, res) => {
    const store = getStore();
    res.json({
      status: "healthy",
      service: "ESNAD 2 Core ERP",
      office: store.office.nameAr,
      timestamp: new Date().toISOString(),
    });
  });

  // Lightweight authenticated sync handshake (verifies session & refreshes CSRF before offline replay)
  router.get("/sync/ping", requireAuth, (req, res) => {
    res.json({
      ok: true,
      serverTime: new Date().toISOString(),
      userId: req.auth!.userId,
      csrfToken: req.auth!.csrfToken,
    });
  });

  // -------------------------------------------------------------------------
  // Auth: Login (Supports Email, Arabic/English Username, Full Name, or Phone + Full UTF-8 Password)
  // -------------------------------------------------------------------------
  router.post("/auth/login", async (req, res, next) => {
    try {
      const schema = z
        .object({
          email: z.string().trim().min(2).optional(),
          identifier: z.string().trim().min(2).optional(),
          username: z.string().trim().min(2).optional(),
          password: z.string().min(1),
        })
        .refine((v) => Boolean(v.email || v.identifier || v.username), {
          message: "يرجى إدخال البريد الإلكتروني أو اسم المستخدم أو رقم الجوال",
        });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("يرجى إدخال معرف الدخول (البريد / اسم المستخدم / الجوال) وكلمة المرور");
      }

      const rawIdentifier = (parsed.data.email || parsed.data.identifier || parsed.data.username || "").trim();
      let store = getStore();
      if (isPostgresConfigured()) {
        try {
          if (!isOfficeInitialized(store)) {
            const pgOffice = await findOfficeKvInPostgres();
            if (pgOffice?.isInitialized) {
              const freshState = await loadDatabaseStateFromPostgres();
              if (freshState) {
                hydrateStoreState(freshState);
                store = getStore();
              }
            }
          }
          const [pgUsers, pgOffice] = await Promise.all([
            findAllUsersInPostgres(),
            findOfficeKvInPostgres(),
          ]);
          if (pgUsers.length > 0) {
            for (const pgUser of pgUsers) {
              syncUserIntoCache(pgUser);
            }
          }
          if (pgOffice) {
            store.office = {
              ...store.office,
              ...(pgOffice as unknown as typeof store.office),
            };
          }
        } catch {
          // Continue with cached store if transient read fails
        }
      }
      const normalizedId = normalizeAuthIdentifier(rawIdentifier);
      const normalizedPhone = normalizePhoneIdentifier(rawIdentifier);
      const normalizedPassword = normalizePasswordInput(parsed.data.password);
      const clientIp = getClientIp(req);
      const userAgent = (req.headers["user-agent"] || "unknown").slice(0, 255);

      // Rate limit check (normalized identifier + IP)
      const windowStart = Date.now() - 15 * 60 * 1000;
      const recentFails = store.loginAttempts.filter(
        (a) =>
          !a.success &&
          new Date(a.attemptedAt).getTime() >= windowStart &&
          (a.identifierNormalized === normalizedId || a.ipAddress === clientIp)
      ).length;
      if (recentFails >= 8) {
        throw new AppError(
          "تم حظر المحاولات مؤقتاً بسبب كثرة المحاولات الخاطئة. يرجى الانتظار 15 دقيقة.",
          429
        );
      }

      const findMatchingUser = (): InternalUser | undefined => {
        const activePool = store.users.filter((u) => !u.deletedAt);
        // 1. Exact email match
        const byEmail = activePool.find((u) => normalizeAuthIdentifier(u.email) === normalizedId);
        if (byEmail) return byEmail;
        // 2. Username match (Arabic or English)
        const byUsername = activePool.find(
          (u) => u.username && normalizeAuthIdentifier(u.username) === normalizedId
        );
        if (byUsername) return byUsername;
        // 3. Unique fullName match (Arabic or English)
        const byName = activePool.filter((u) => normalizeAuthIdentifier(u.fullName) === normalizedId);
        if (byName.length === 1) return byName[0];
        // 4. Phone match (supports 05xxxxxxxx, 9665xxxxxxxx, +9665xxxxxxxx, and Arabic-Indic digits)
        if (normalizedPhone && normalizedPhone.length >= 8) {
          const byPhone = activePool.filter(
            (u) => u.phone && normalizePhoneIdentifier(u.phone) === normalizedPhone
          );
          if (byPhone.length === 1) return byPhone[0];
        }
        // 5. Email local-part match if unique
        const byLocalPart = activePool.filter(
          (u) => normalizeAuthIdentifier(u.email.split("@")[0] || "") === normalizedId
        );
        if (byLocalPart.length === 1) return byLocalPart[0];
        return undefined;
      };

      const user = findMatchingUser();

      const recordFailedAttempt = (reasonCode: string, userId?: string) => {
        store.loginAttempts.push({
          identifierNormalized: normalizedId,
          ipAddress: clientIp,
          success: false,
          attemptedAt: new Date().toISOString(),
        });
        if (store.loginAttempts.length > 500) store.loginAttempts.splice(0, 100);
        appendAuditLog({
          actorUserId: userId || "anonymous",
          action: "AUTH_LOGIN_FAILED",
          entityName: "User",
          entityId: userId || normalizedId.slice(0, 64),
          ipAddress: clientIp,
          newValues: { reasonCode, identifier: rawIdentifier.slice(0, 64) },
        });
        saveStore();
      };

      // Uniform failure for unknown identifiers and wrong passwords so the
      // response cannot be used to enumerate valid staff accounts.
      const validPassword = user?.passwordHash
        ? verifyPasswordSync(normalizedPassword, user.passwordHash)
        : false;
      if (!user || !validPassword) {
        recordFailedAttempt(user ? "INVALID_PASSWORD" : "ACCOUNT_NOT_FOUND", user?.id);
        throw new AuthenticationError(
          "بيانات الدخول غير صحيحة. يرجى التحقق من المعرف وكلمة المرور."
        );
      }

      // Account status is only revealed after the correct password is supplied.
      if (user.status !== "ACTIVE") {
        recordFailedAttempt(`ACCOUNT_STATUS_${user.status}`, user.id);
        throw new AuthenticationError(
          user.status === "PENDING_ACTIVATION"
            ? "الحساب بانتظار التفعيل — يرجى تفعيل الحساب أولاً أو التواصل مع الإدارة."
            : "الحساب موقوف أو غير نشط حالياً — يرجى التواصل مع مالك المكتب أو وحدة المطور."
        );
      }

      // Enforce systemFrozen lock (423 Locked) for non-Owner logins while preserving Owner emergency access
      if (store.office?.settings?.systemFrozen && user.id !== store.office.ownerId) {
        res.status(423).json({
          code: "SYSTEM_FROZEN",
          error: "النظام مجمّد مؤقتاً بأمر مالك المكتب",
          message:
            store.office.settings.systemFrozenReason ||
            "تم تجميد النظام مؤقتاً — يرجى التواصل مع مالك المكتب لرفع التجميد",
        });
        return;
      }

      // Revoke any previous session cookie on the same browser to prevent orphaned sessions
      const cookies = parseCookies(req.headers.cookie);
      if (cookies[SESSION_COOKIE_NAME]) {
        const prevToken = cookies[SESSION_COOKIE_NAME];
        const oldHash = hashToken(prevToken);
        const oldSigned = verifySignedSessionToken(prevToken);
        const oldSess = await findSessionAuthoritative(oldHash, oldSigned?.sid);
        if (oldSess) {
          await revokeSessionAuthoritative(oldSess.id);
        }
      }

      // Clear failed attempts for this normalized identifier upon successful login
      store.loginAttempts = store.loginAttempts.filter(
        (a) => a.identifierNormalized !== normalizedId || a.success
      );
      store.loginAttempts.push({
        identifierNormalized: normalizedId,
        ipAddress: clientIp,
        success: true,
        attemptedAt: new Date().toISOString(),
      });

      const sessionId = crypto.randomUUID();
      const csrfToken = generateSecureToken(24);
      const now = new Date();
      const loginIdleMs =
        user.idleTimeoutMinutes === 0
          ? SESSION_ABSOLUTE_MS
          : typeof user.idleTimeoutMinutes === "number" && [15, 30, 60, 120].includes(user.idleTimeoutMinutes)
            ? user.idleTimeoutMinutes * 60_000
            : SESSION_IDLE_MS;
      const absoluteExpiresAt = new Date(now.getTime() + SESSION_ABSOLUTE_MS);
      const rawIdleExpiry = new Date(now.getTime() + loginIdleMs);
      const expiresAt = rawIdleExpiry > absoluteExpiresAt ? absoluteExpiresAt : rawIdleExpiry;
      const rawToken = signSessionToken({
        v: 1,
        sid: sessionId,
        uid: user.id,
        csrf: csrfToken,
        iat: now.getTime(),
        exp: expiresAt.getTime(),
        abs: absoluteExpiresAt.getTime(),
      });

      const newSession = {
        id: sessionId,
        userId: user.id,
        tokenHash: hashToken(rawToken),
        csrfToken,
        ipAddress: clientIp,
        userAgent,
        expiresAt: expiresAt.toISOString(),
        absoluteExpiresAt: absoluteExpiresAt.toISOString(),
        isRevoked: false,
        createdAt: now.toISOString(),
      };
      store.sessions.unshift(newSession);
      registerSessionInIndex(newSession);
      user.lastLoginAt = now.toISOString();

      appendAuditLog({
        actorUserId: user.id,
        action: "AUTH_LOGIN_SUCCESS",
        entityName: "User",
        entityId: user.id,
        ipAddress: clientIp,
      });
      await persistSessionAsync(newSession);
      await persistUserAsync(user);
      saveStore();

      setAuthCookies(req, res, rawToken, csrfToken, expiresAt);
      const pub = toPublicUser(user, store);
      const baseVisibility = computeModuleVisibility(pub.permissions, pub.isOfficeOwner, pub.lockedSections);
      const effectiveVisibility = applyVendorFlagsToVisibility(baseVisibility, store.devPortal.featureFlags);
      const unreadNotifications = store.notifications.filter(
        (n) => n.userId === user.id && !n.isRead
      ).length;
      res.json({
        user: pub,
        sessionToken: rawToken,
        csrfToken,
        office: store.office,
        visibility: effectiveVisibility,
        unreadNotifications,
        runtimePolicy: buildPublicRuntimePolicy(),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/auth/logout", requireAuth, async (req, res, next) => {
    try {
      await revokeSessionAuthoritative(req.auth!.sessionId);
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "AUTH_LOGOUT",
        entityName: "Session",
        entityId: req.auth!.sessionId,
        ipAddress: getClientIp(req),
      });
      saveStore();
      clearAuthCookies(req, res);
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  });

  const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  const generateRecoveryKey = (prefix: "WASIT-REC" | "WASIT-DEV"): string => {
    const seg = () => {
      let s = "";
      for (let i = 0; i < 4; i++) {
        s += RECOVERY_ALPHABET[crypto.randomInt(0, RECOVERY_ALPHABET.length)];
      }
      return s;
    };
    return `${prefix}-${seg()}-${seg()}-${seg()}`;
  };

  const normalizeRecoveryKeyInput = (raw: string): string =>
    raw.trim().toUpperCase().replace(/\s+/g, "");

  const generateTempStaffPassword = (): string => {
    const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    const lower = "abcdefghjkmnpqrstuvwxyz";
    const digits = "23456789";
    const special = "@#$%&*!";
    const all = upper + lower + digits + special;
    const chars: string[] = [
      upper[crypto.randomInt(0, upper.length)],
      lower[crypto.randomInt(0, lower.length)],
      digits[crypto.randomInt(0, digits.length)],
      special[crypto.randomInt(0, special.length)],
    ];
    for (let i = 0; i < 8; i++) {
      chars.push(all[crypto.randomInt(0, all.length)]);
    }
    // Fisher-Yates shuffle with cryptographic randomness
    for (let i = chars.length - 1; i > 0; i--) {
      const j = crypto.randomInt(0, i + 1);
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join("");
  };

  const passwordResetRateBucket = new Map<string, number[]>();

  const enforceSlidingRateLimit = (keys: string[], maxRequests = 5, windowMs = 15 * 60 * 1000) => {
    const nowMs = Date.now();
    if (passwordResetRateBucket.size > 1000) {
      for (const [bucketKey, timestamps] of passwordResetRateBucket) {
        const filtered = timestamps.filter((ts) => nowMs - ts < windowMs);
        if (filtered.length === 0) passwordResetRateBucket.delete(bucketKey);
        else passwordResetRateBucket.set(bucketKey, filtered);
      }
    }
    for (const key of keys) {
      const recent = (passwordResetRateBucket.get(key) || []).filter((ts) => nowMs - ts < windowMs);
      if (recent.length >= maxRequests) {
        throw new AppError(
          "تم تجاوز الحد المسموح للمحاولات. يرجى الانتظار 15 دقيقة والمحاولة مرة أخرى.",
          429,
          undefined,
          "RATE_LIMITED"
        );
      }
      recent.push(nowMs);
      passwordResetRateBucket.set(key, recent);
    }
  };

  router.get("/auth/me", async (req, res) => {
    let store = getStore();
    if (isPostgresConfigured() && !isOfficeInitialized(store)) {
      try {
        const pgOffice = await findOfficeKvInPostgres();
        if (pgOffice?.isInitialized) {
          const freshState = await loadDatabaseStateFromPostgres();
          if (freshState) {
            hydrateStoreState(freshState);
            store = getStore();
          }
        }
      } catch {
        // ignore transient read error and continue with current store
      }
    }
    const initialized = isOfficeInitialized(store);
    const allowDemoAccounts =
      process.env.NODE_ENV !== "production" && process.env.ENABLE_DEMO_ACCOUNTS === "true";
    // Never expose staff directory emails to unauthenticated callers unless explicitly enabled for local demo
    const demoAccounts =
      !allowDemoAccounts || !initialized
        ? []
        : store.users
            .filter((u) => !u.deletedAt && u.status === "ACTIVE")
            .map((u) => {
              const pub = toPublicUser(u, store);
              return {
                email: u.email,
                fullName: u.fullName,
                roleLabel: pub.isOfficeOwner ? "Office Owner" : pub.roles[0] || "Staff",
              };
            });

    try {
      const { rawToken, viaCookie, session } = await resolveAuthenticatedSession(req);
      if (!rawToken || !session || session.isRevoked) {
        res.json({
          authenticated: false,
          isOfficeInitialized: initialized,
          office: store.office,
          demoAccounts,
          runtimePolicy: buildPublicRuntimePolicy(),
        });
        return;
      }
      const user = await findUserAuthoritative(session.userId);
      if (!user || user.status !== "ACTIVE" || user.deletedAt) {
        res.json({
          authenticated: false,
          isOfficeInitialized: initialized,
          office: store.office,
          demoAccounts,
          runtimePolicy: buildPublicRuntimePolicy(),
        });
        return;
      }
      const cookies = parseCookies(req.headers.cookie);
      const existingCookieToken = cookies[SESSION_COOKIE_NAME]?.trim();
      if (!viaCookie && existingCookieToken !== rawToken) {
        setAuthCookies(req, res, rawToken, session.csrfToken, new Date(session.expiresAt));
      }
      const pub = toPublicUser(user, store);
      const delaySync = syncOfficeDelayAlerts(store);
      if (delaySync.createdCount > 0) saveStore();
      const unreadNotifications = store.notifications.filter(
        (n) => n.userId === user.id && !n.isRead
      ).length;
      const baseVisibility = computeModuleVisibility(pub.permissions, pub.isOfficeOwner, pub.lockedSections);
      const effectiveVisibility = applyVendorFlagsToVisibility(baseVisibility, store.devPortal.featureFlags);
      const supportSession = session.isSupportAccess
        ? {
            active: true,
            sessionId: session.id,
            grantedByName: session.supportGrantedByName || "المالك / المشرف",
            expiresAt: session.supportExpiresAt || session.expiresAt,
          }
        : null;
      res.json({
        authenticated: true,
        isOfficeInitialized: initialized,
        user: pub,
        sessionToken: rawToken,
        csrfToken: session.csrfToken,
        office: store.office,
        visibility: effectiveVisibility,
        unreadNotifications,
        demoAccounts,
        runtimePolicy: buildPublicRuntimePolicy(),
        supportSession,
      });
    } catch {
      res.json({
        authenticated: false,
        isOfficeInitialized: initialized,
        office: store.office,
        demoAccounts,
        runtimePolicy: buildPublicRuntimePolicy(),
      });
    }
  });

  // -------------------------------------------------------------------------
  // One-Time First-Time Office Setup Wizard (Permanently Locked After Init)
  // -------------------------------------------------------------------------
  router.post("/auth/setup-office", async (req, res, next) => {
    try {
      let store = getStore();
      if (isPostgresConfigured() && !isOfficeInitialized(store)) {
        try {
          const pgOffice = await findOfficeKvInPostgres();
          if (pgOffice?.isInitialized) {
            const freshState = await loadDatabaseStateFromPostgres();
            if (freshState) {
              hydrateStoreState(freshState);
              store = getStore();
            }
          }
        } catch {
          // continue
        }
      }
      if (isOfficeInitialized(store)) {
        throw new AppError(
          "تمت تهيئة المكتب مسبقاً وتم قفل معالج التأسيس نهائياً.",
          403,
          undefined,
          "OFFICE_ALREADY_INITIALIZED"
        );
      }

      const clientIp = getClientIp(req);
      enforceSlidingRateLimit([`setup:${clientIp}`], 10, 15 * 60 * 1000);

      const schema = z.object({
        officeNameAr: z.string().trim().min(2, "يرجى إدخال اسم المكتب"),
        officeNameEn: z.string().trim().max(160).optional().default(""),
        crOrLicenseNumber: z.string().trim().min(2, "يرجى إدخال رقم السجل التجاري أو الترخيص").max(80),
        licenseNumber: z.string().trim().max(80).optional().default(""),
        phone: z.string().trim().min(6, "يرجى إدخال رقم هاتف المكتب").max(40),
        officeEmail: z.string().trim().email("يرجى إدخال بريد إلكتروني صحيح للمكتب"),
        city: z.string().trim().min(2, "يرجى إدخال المدينة").max(80),
        ownerFullName: z.string().trim().min(2, "يرجى إدخال الاسم الكامل لمالك المكتب").max(120),
        ownerEmail: z.string().trim().min(3, "يرجى إدخال البريد الإلكتروني أو اسم المستخدم للمالك").max(160),
        password: z.string().min(10, "كلمة المرور يجب ألا تقل عن 10 أحرف").max(128),
        confirmPassword: z.string().min(10).max(128),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message || "يرجى التحقق من جميع الحقول المطلوبة");
      }

      const data = parsed.data;
      if (data.password !== data.confirmPassword) {
        throw new ValidationError("كلمتا المرور غير متطابقتين");
      }

      const pwdCheck = validatePasswordStrength(data.password);
      if (!pwdCheck.isValid) {
        throw new ValidationError(
          pwdCheck.errors[0] || "كلمة المرور لا تستوفي متطلبات الأمان المطلوبة"
        );
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const normalizedOwnerEmail = data.ownerEmail.toLowerCase();
      const existingOwner = store.office.ownerId
        ? store.users.find((u) => u.id === store.office.ownerId && !u.deletedAt)
        : undefined;

      // Prevent email collision with another non-owner staff user
      const duplicateOtherUser = store.users.find(
        (u) =>
          !u.deletedAt &&
          u.email.toLowerCase() === normalizedOwnerEmail &&
          (!existingOwner || u.id !== existingOwner.id)
      );
      if (duplicateOtherUser) {
        throw new ValidationError("البريد الإلكتروني للمالك مستخدم مسبقاً لحساب موظف آخر.");
      }

      const ownerId = existingOwner ? existingOwner.id : `user-owner-${crypto.randomBytes(4).toString("hex")}`;
      const recoveryKey = generateRecoveryKey("WASIT-REC");
      const recoveryKeyHash = hashToken(normalizeRecoveryKeyInput(recoveryKey));

      let ownerUser: InternalUser;
      if (existingOwner) {
        existingOwner.email = normalizedOwnerEmail;
        existingOwner.passwordHash = hashPasswordSync(data.password);
        existingOwner.fullName = data.ownerFullName;
        existingOwner.phone = data.phone;
        existingOwner.status = "ACTIVE";
        existingOwner.lastLoginAt = nowIso;
        existingOwner.deletedAt = null;
        ownerUser = existingOwner;
      } else {
        ownerUser = {
          id: ownerId,
          email: normalizedOwnerEmail,
          passwordHash: hashPasswordSync(data.password),
          fullName: data.ownerFullName,
          phone: data.phone,
          status: "ACTIVE",
          roleIds: [],
          lastLoginAt: nowIso,
          createdAt: nowIso,
          deletedAt: null,
          notificationPrefs: {
            inApp: true,
            whatsapp: true,
            sms: false,
            consentGiven: true,
            quietHoursStart: "22:30",
            quietHoursEnd: "07:30",
          },
        };
        store.users.unshift(ownerUser);
      }

      store.office.nameAr = data.officeNameAr;
      store.office.nameEn = data.officeNameEn || data.officeNameAr;
      store.office.crNumber = data.crOrLicenseNumber;
      store.office.licenseNumber = data.licenseNumber || data.crOrLicenseNumber;
      store.office.phone = data.phone;
      store.office.email = data.officeEmail.toLowerCase();
      store.office.city = data.city;
      store.office.addressAr = `المملكة العربية السعودية — ${data.city}`;
      store.office.addressEn = `Saudi Arabia — ${data.city}`;
      store.office.ownerId = ownerId;
      store.office.isInitialized = true;
      store.office.claimedAt = nowIso;
      store.office.ownerRecoveryKeyUpdatedAt = nowIso;
      store.office.updatedAt = nowIso;
      store.ownerRecoveryKeyHash = recoveryKeyHash;

      // Revoke any stale sessions
      await revokeUserSessionsAuthoritative(ownerUser.id);
      for (const s of store.sessions) {
        s.isRevoked = true;
      }

      const sessionId = crypto.randomUUID();
      const csrfToken = generateSecureToken(24);
      const absoluteExpiresAt = new Date(now.getTime() + SESSION_ABSOLUTE_MS);
      const expiresAt = new Date(now.getTime() + SESSION_IDLE_MS);
      const rawToken = signSessionToken({
        v: 1,
        sid: sessionId,
        uid: ownerUser.id,
        csrf: csrfToken,
        iat: now.getTime(),
        exp: expiresAt.getTime(),
        abs: absoluteExpiresAt.getTime(),
      });
      const newSession = {
        id: sessionId,
        userId: ownerUser.id,
        tokenHash: hashToken(rawToken),
        csrfToken,
        ipAddress: clientIp,
        userAgent: (req.headers["user-agent"] || "unknown").slice(0, 255),
        expiresAt: expiresAt.toISOString(),
        absoluteExpiresAt: absoluteExpiresAt.toISOString(),
        isRevoked: false,
        createdAt: nowIso,
      };
      store.sessions.unshift(newSession);
      registerSessionInIndex(newSession);

      appendAuditLog({
        actorUserId: ownerUser.id,
        action: "OFFICE_FIRST_TIME_INITIALIZED",
        entityName: "OfficeProfile",
        entityId: store.office.id,
        ipAddress: clientIp,
        newValues: {
          officeNameAr: store.office.nameAr,
          city: store.office.city,
          ownerEmail: ownerUser.email,
          ownerFullName: ownerUser.fullName,
          initializedAt: nowIso,
        },
      });
      await persistUserAsync(ownerUser);
      await persistSessionAsync(newSession);
      await saveStoreAndFlush();

      setAuthCookies(req, res, rawToken, csrfToken, expiresAt);
      const pub = toPublicUser(ownerUser, store);
      const baseVisibility = computeModuleVisibility(pub.permissions, pub.isOfficeOwner, pub.lockedSections);
      const effectiveVisibility = applyVendorFlagsToVisibility(baseVisibility, store.devPortal.featureFlags);

      res.status(201).json({
        success: true,
        isOfficeInitialized: true,
        recoveryKey,
        user: pub,
        sessionToken: rawToken,
        csrfToken,
        office: store.office,
        visibility: effectiveVisibility,
      });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // Consent-Based Temporary Support Access OTP (Owner / General Manager / Supervisor Only)
  // -------------------------------------------------------------------------
  const canManageSupportAccess = (req: Request): boolean => {
    if (!req.auth) return false;
    if (req.auth.isOwner) return true;
    return req.auth.roles.some((r) =>
      ["General Manager", "Supervisor", "المدير العام", "المشرف"].includes(r)
    );
  };

  router.get("/account/support-access/status", requireAuth, (req, res, next) => {
    try {
      if (!canManageSupportAccess(req)) {
        throw new AuthorizationError("هذه الميزة مخصصة لمالك المكتب أو المدير العام أو المشرف فقط.");
      }
      const store = getStore();
      const now = Date.now();
      const activeOtp = store.devPortal.supportOtps.find(
        (o) => !o.usedAt && !o.revokedAt && new Date(o.expiresAt).getTime() > now
      );
      const activeSessions = store.sessions
        .filter(
          (s) =>
            s.isSupportAccess &&
            !s.isRevoked &&
            s.supportExpiresAt &&
            new Date(s.supportExpiresAt).getTime() > now
        )
        .map((s) => ({
          sessionId: s.id,
          grantedByName: s.supportGrantedByName || "المالك / المشرف",
          createdAt: s.createdAt,
          expiresAt: s.supportExpiresAt || s.expiresAt,
        }));

      res.json({
        hasActiveOtp: Boolean(activeOtp),
        activeOtpExpiresAt: activeOtp?.expiresAt || null,
        activeSessions,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/account/support-access/generate-otp", requireAuth, (req, res, next) => {
    try {
      if (!canManageSupportAccess(req)) {
        throw new AuthorizationError("فقط مالك المكتب أو المدير العام أو المشرف يمكنه إصدار رمز الدعم الفني المؤقت.");
      }
      const store = getStore();
      const now = Date.now();
      // Revoke any previous unused OTPs to enforce single active code
      for (const old of store.devPortal.supportOtps) {
        if (!old.usedAt && !old.revokedAt) {
          old.revokedAt = new Date(now).toISOString();
        }
      }

      const rawCode = String(crypto.randomInt(100000, 1000000));
      const expiresAt = new Date(now + 15 * 60 * 1000).toISOString();
      const otpRecord = {
        id: crypto.randomUUID(),
        codeHash: hashToken(rawCode),
        grantedByUserId: req.auth!.userId,
        grantedByName: req.auth!.user.fullName,
        grantedByRole: req.auth!.isOwner ? "Office Owner" : req.auth!.roles[0] || "Supervisor",
        createdAt: new Date(now).toISOString(),
        expiresAt,
        usedAt: null,
        revokedAt: null,
      };
      store.devPortal.supportOtps.unshift(otpRecord);
      if (store.devPortal.supportOtps.length > 30) {
        store.devPortal.supportOtps = store.devPortal.supportOtps.slice(0, 30);
      }

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "SUPPORT_ACCESS_OTP_GENERATED",
        entityName: "SupportAccessSession",
        entityId: otpRecord.id,
        ipAddress: getClientIp(req),
        newValues: { grantedByName: otpRecord.grantedByName, expiresAt },
      });
      saveStore();

      res.status(201).json({
        code: rawCode,
        expiresAt,
        message: "تم إصدار رمز الدعم الفني المؤقت بنجاح (صالح لمدة 15 دقيقة ولمرة واحدة فقط).",
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/account/support-access/revoke", requireAuth, async (req, res, next) => {
    try {
      const store = getStore();
      const currentSess = store.sessions.find((s) => s.id === req.auth!.sessionId);
      const isCurrentSupportSession = Boolean(currentSess?.isSupportAccess);
      if (!canManageSupportAccess(req) && !isCurrentSupportSession) {
        throw new AuthorizationError("غير مصرح لك بإنهاء جلسات الدعم الفني.");
      }

      const nowIso = new Date().toISOString();
      let revokedSessions = 0;
      for (const s of store.sessions) {
        if (s.isSupportAccess && !s.isRevoked) {
          await revokeSessionAuthoritative(s.id);
          revokedSessions += 1;
        }
      }
      for (const o of store.devPortal.supportOtps) {
        if (!o.usedAt && !o.revokedAt) {
          o.revokedAt = nowIso;
        }
      }

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "SUPPORT_ACCESS_SESSION_REVOKED",
        entityName: "SupportAccessSession",
        entityId: req.auth!.sessionId,
        ipAddress: getClientIp(req),
        newValues: { revokedSessions, revokedBy: req.auth!.user.fullName },
      });
      await saveStoreAndFlush();

      if (isCurrentSupportSession) {
        clearAuthCookies(req, res);
      }

      res.json({
        success: true,
        revokedSessions,
        endedCurrentSession: isCurrentSupportSession,
        message: "تم إنهاء جميع جلسات ورموز الدعم الفني المؤقتة فوراً.",
      });
    } catch (err) {
      next(err);
    }
  });

  // Password Reset (Non-Enumerating + Sliding-Window Rate Limit + Safe Outbox Token Boundary)
  router.post("/auth/forgot-password", (req, res, next) => {
    try {
      const parsedEmail = z.string().trim().email().safeParse(req.body?.email);
      if (!parsedEmail.success) {
        throw new ValidationError("يرجى إدخال بريد إلكتروني صالح");
      }
      const email = parsedEmail.data.toLowerCase();
      const clientIp = getClientIp(req);
      const nowMs = Date.now();
      const windowMs = 15 * 60 * 1000;

      for (const key of [`ip:${clientIp}`, `email:${email}`]) {
        const recent = (passwordResetRateBucket.get(key) || []).filter((ts) => nowMs - ts < windowMs);
        if (recent.length >= 5) {
          throw new AppError(
            "تم تجاوز الحد المسموح لطلبات إعادة تعيين كلمة المرور. يرجى المحاولة بعد 15 دقيقة.",
            429,
            undefined,
            "RATE_LIMITED"
          );
        }
        recent.push(nowMs);
        passwordResetRateBucket.set(key, recent);
      }

      const store = getStore();
      const user = store.users.find((u) => u.email.toLowerCase() === email && u.status === "ACTIVE" && !u.deletedAt);
      let devResetLink: string | null = null;
      if (user) {
        for (const t of store.passwordResetTokens) {
          if (t.userId === user.id && !t.isUsed) t.isUsed = true;
        }
        const rawToken = generateSecureToken(32);
        store.passwordResetTokens.unshift({
          id: crypto.randomUUID(),
          userId: user.id,
          tokenHash: hashToken(rawToken),
          // Encrypted at rest; the raw token is returned only to the caller.
          rawTokenForDevPreview: encryptSensitiveField(rawToken),
          expiresAt: new Date(nowMs + 60 * 60 * 1000).toISOString(),
          isUsed: false,
          createdAt: new Date(nowMs).toISOString(),
        });
        devResetLink = `/reset-password/${rawToken}`;
        appendAuditLog({
          actorUserId: user.id,
          action: "ACCOUNT_PASSWORD_RESET_REQUESTED",
          entityName: "User",
          entityId: user.id,
          ipAddress: clientIp,
        });
        saveStore();
      }
      // Never return raw reset tokens in HTTP responses unless explicitly opted in for local sandbox testing
      const allowSandboxPreview =
        process.env.NODE_ENV !== "production" && process.env.ENABLE_SANDBOX_RESET_PREVIEW === "true";
      res.json({
        success: true,
        message: "إذا كان البريد مسجلاً لدينا، فقد تم إنشاء رابط إعادة التعيين الصالح لمدة 60 دقيقة.",
        sandboxOutboxResetLink: allowSandboxPreview ? devResetLink : null,
      });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // Role-Aware Forgot Password Flow
  // 1) Regular Staff -> Pending Manager Approval Request inside Office Management
  // 2) Office Owner -> Immediate Reset via Backup Recovery Key or /dev-console Token
  // -------------------------------------------------------------------------
  router.post("/auth/forgot-password/staff", (req, res, next) => {
    try {
      const rawIdentifier = String(req.body?.identifier || "").trim();
      if (rawIdentifier.length < 2 || rawIdentifier.length > 160) {
        throw new ValidationError("يرجى إدخال البريد الإلكتروني أو اسم المستخدم المسجّل");
      }
      const normalized = rawIdentifier.toLowerCase();
      const clientIp = getClientIp(req);
      enforceSlidingRateLimit([`staff-reset-ip:${clientIp}`, `staff-reset-id:${normalized}`], 5, 15 * 60 * 1000);

      const store = getStore();
      if (!Array.isArray(store.staffPasswordResetRequests)) {
        store.staffPasswordResetRequests = [];
      }

      // Match active non-Owner staff ONLY (Owner must use Recovery Key / Dev token, never manager reset)
      const activeNonOwnerStaff = store.users.filter(
        (u) => !u.deletedAt && u.status === "ACTIVE" && u.id !== store.office.ownerId
      );
      let matchedUser = activeNonOwnerStaff.find((u) => u.email.toLowerCase() === normalized);
      if (!matchedUser) {
        const localMatches = activeNonOwnerStaff.filter(
          (u) => u.email.toLowerCase().split("@")[0] === normalized
        );
        if (localMatches.length === 1) matchedUser = localMatches[0];
      }
      if (!matchedUser) {
        const nameMatches = activeNonOwnerStaff.filter(
          (u) => u.fullName.trim().toLowerCase() === normalized
        );
        if (nameMatches.length === 1) matchedUser = nameMatches[0];
      }

      if (matchedUser) {
        const nowIso = new Date().toISOString();
        const pub = toPublicUser(matchedUser, store);
        const existingPending = store.staffPasswordResetRequests.find(
          (r) => r.userId === matchedUser!.id && r.status === "PENDING"
        );
        if (existingPending) {
          existingPending.createdAt = nowIso;
          existingPending.requestedIdentifier = rawIdentifier;
        } else {
          store.staffPasswordResetRequests.unshift({
            id: crypto.randomUUID(),
            userId: matchedUser.id,
            userName: matchedUser.fullName,
            userEmail: matchedUser.email,
            userRoles: pub.roles,
            requestedIdentifier: rawIdentifier,
            status: "PENDING",
            createdAt: nowIso,
            resolvedAt: null,
            resolvedByUserId: null,
            resolvedByName: null,
          });
          if (store.staffPasswordResetRequests.length > 100) {
            store.staffPasswordResetRequests = store.staffPasswordResetRequests.slice(0, 100);
          }
        }

        // Notify Office Owner & General Managers in-app
        const managerRoleIds = new Set(
          store.roles.filter((r) => r.name === "General Manager").map((r) => r.id)
        );
        const managers = store.users.filter(
          (u) =>
            !u.deletedAt &&
            u.status === "ACTIVE" &&
            (u.id === store.office.ownerId || u.roleIds.some((rid) => managerRoleIds.has(rid)))
        );
        for (const mgr of managers) {
          store.notifications.unshift({
            id: crypto.randomUUID(),
            userId: mgr.id,
            titleAr: "طلب إعادة تعيين كلمة مرور لموظف",
            titleEn: "Staff Password Reset Request",
            bodyAr: `طلب الموظف (${matchedUser.fullName}) إعادة تعيين كلمة المرور من شاشة الدخول. يمكنك تعيين كلمة مرور مؤقتة من قسم إدارة المكتب.`,
            bodyEn: `Employee (${matchedUser.fullName}) requested a password reset from the login screen. Issue a temporary password in Office Management.`,
            category: "ACCOUNT",
            linkedSection: "office",
            priority: "HIGH",
            soundType: "urgent",
            isRead: false,
            actionTarget: { section: "office" },
            createdAt: nowIso,
          });
        }

        appendAuditLog({
          actorUserId: matchedUser.id,
          action: "STAFF_PASSWORD_RESET_REQUESTED",
          entityName: "User",
          entityId: matchedUser.id,
          ipAddress: clientIp,
          newValues: { requestedIdentifier: rawIdentifier },
        });
        saveStore();
      }

      // Anti-enumeration: identical neutral response regardless of account existence
      res.json({
        success: true,
        message:
          "تم استلام طلبك بنجاح وإحالته إلى إدارة المكتب. في حال تطابق بياناتك مع حساب موظف نشط، سيقوم مالك المكتب أو المدير العام بتزويدك بكلمة مرور مؤقتة.",
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/auth/forgot-password/owner-recovery", async (req, res, next) => {
    try {
      const schema = z.object({
        identifier: z.string().trim().min(2, "يرجى إدخال البريد الإلكتروني أو اسم المستخدم لمالك المكتب").max(160),
        recoveryKey: z.string().trim().min(6, "يرجى إدخال مفتاح الاسترداد الاحتياطي أو رمز المطور").max(128),
        newPassword: z.string().min(10, "كلمة المرور الجديدة يجب ألا تقل عن 10 أحرف").max(128),
        confirmPassword: z.string().min(10).max(128),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message || "يرجى التحقق من جميع الحقول المطلوبة");
      }

      const { identifier, recoveryKey, newPassword, confirmPassword } = parsed.data;
      if (newPassword !== confirmPassword) {
        throw new ValidationError("كلمتا المرور غير متطابقتين");
      }
      const pwdCheck = validatePasswordStrength(newPassword);
      if (!pwdCheck.isValid) {
        throw new ValidationError(
          pwdCheck.errors[0] || "كلمة المرور الجديدة لا تستوفي متطلبات الأمان المطلوبة"
        );
      }

      const clientIp = getClientIp(req);
      const normalizedId = identifier.toLowerCase();
      enforceSlidingRateLimit([`owner-rec-ip:${clientIp}`, `owner-rec-id:${normalizedId}`], 5, 15 * 60 * 1000);

      const store = getStore();
      const owner = store.users.find(
        (u) => u.id === store.office.ownerId && !u.deletedAt && u.status === "ACTIVE"
      );

      const ownerMatches =
        Boolean(owner) &&
        (owner!.email.toLowerCase() === normalizedId ||
          owner!.email.toLowerCase().split("@")[0] === normalizedId ||
          owner!.fullName.trim().toLowerCase() === normalizedId);

      const providedHash = hashToken(normalizeRecoveryKeyInput(recoveryKey));
      let matchedPermanentKey = false;
      let matchedDevTokenId: string | null = null;

      if (ownerMatches && store.ownerRecoveryKeyHash) {
        if (timingSafeStringEqual(providedHash, store.ownerRecoveryKeyHash)) {
          matchedPermanentKey = true;
        }
      }

      const nowMs = Date.now();
      if (ownerMatches && !matchedPermanentKey && Array.isArray(store.devPortal?.ownerRecoveryTokens)) {
        const matchedTok = store.devPortal.ownerRecoveryTokens.find(
          (t) =>
            !t.usedAt &&
            !t.revokedAt &&
            new Date(t.expiresAt).getTime() > nowMs &&
            timingSafeStringEqual(providedHash, t.tokenHash)
        );
        if (matchedTok) {
          matchedDevTokenId = matchedTok.id;
        }
      }

      if (!owner || !ownerMatches || (!matchedPermanentKey && !matchedDevTokenId)) {
        throw new AuthenticationError(
          "تعذر التحقق من بيانات المالك أو مفتاح الاسترداد. تأكد من صحة البريد ومفتاح الاسترداد الاحتياطي (أو رمز المطور لمرة واحدة)."
        );
      }

      const nowIso = new Date(nowMs).toISOString();
      owner.passwordHash = hashPasswordSync(newPassword);
      await revokeUserSessionsAuthoritative(owner.id);

      // Clear failed login attempts for owner
      const ownerEmailLower = owner.email.toLowerCase();
      store.loginAttempts = store.loginAttempts.filter(
        (a) => a.identifierNormalized !== ownerEmailLower || a.success
      );

      if (matchedDevTokenId && Array.isArray(store.devPortal?.ownerRecoveryTokens)) {
        const tok = store.devPortal.ownerRecoveryTokens.find((t) => t.id === matchedDevTokenId);
        if (tok) tok.usedAt = nowIso;
      }

      // Rotate & issue a brand-new Owner Recovery Key upon successful reset
      const newRecoveryKey = generateRecoveryKey("WASIT-REC");
      store.ownerRecoveryKeyHash = hashToken(normalizeRecoveryKeyInput(newRecoveryKey));
      store.office.ownerRecoveryKeyUpdatedAt = nowIso;
      store.office.updatedAt = nowIso;

      appendAuditLog({
        actorUserId: owner.id,
        action: matchedDevTokenId
          ? "OWNER_PASSWORD_RESET_BY_DEV_TOKEN"
          : "OWNER_PASSWORD_RESET_BY_RECOVERY_KEY",
        entityName: "User",
        entityId: owner.id,
        ipAddress: clientIp,
        newValues: {
          ownerEmail: owner.email,
          recoveryKeyRotatedAt: nowIso,
          method: matchedDevTokenId ? "DEV_ONE_TIME_TOKEN" : "OWNER_BACKUP_KEY",
        },
      });
      await persistUserAsync(owner);
      await saveStoreAndFlush();

      res.json({
        success: true,
        ownerEmail: owner.email,
        newRecoveryKey,
        usedDevToken: Boolean(matchedDevTokenId),
        message:
          "تم إعادة تعيين كلمة مرور مالك المكتب بنجاح وإلغاء جميع الجلسات السابقة وتوليد مفتاح استرداد احتياطي جديد.",
      });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // Manager / Owner Approval Queue for Staff Password Reset Requests (Office Management)
  // -------------------------------------------------------------------------
  const canManageStaffPasswordResets = (req: Request): boolean => {
    if (!req.auth) return false;
    return (
      req.auth.isOwner ||
      req.auth.roles.includes("General Manager") ||
      req.auth.permissions.includes("users:manage")
    );
  };

  router.get("/office/password-reset-requests", requireAuth, (req, res, next) => {
    try {
      if (!canManageStaffPasswordResets(req)) {
        throw new AuthorizationError("عرض وإدارة طلبات إعادة تعيين كلمات المرور محصور بمالك المكتب أو مدير المكتب.");
      }
      const store = getStore();
      const list = Array.isArray(store.staffPasswordResetRequests)
        ? store.staffPasswordResetRequests
        : [];
      const pending = list.filter((r) => r.status === "PENDING");
      const recentResolved = list.filter((r) => r.status !== "PENDING").slice(0, 15);
      res.json({
        pendingCount: pending.length,
        requests: [...pending, ...recentResolved],
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/office/password-reset-requests/:id/issue-temp-password", requireAuth, async (req, res, next) => {
    try {
      if (!canManageStaffPasswordResets(req)) {
        throw new AuthorizationError("تعيين كلمة مرور مؤقتة للموظفين محصور بمالك المكتب أو مدير المكتب.");
      }
      const store = getStore();
      if (!Array.isArray(store.staffPasswordResetRequests)) {
        store.staffPasswordResetRequests = [];
      }
      const resetReq = store.staffPasswordResetRequests.find((r) => r.id === req.params.id);
      if (!resetReq) {
        throw new NotFoundError("طلب إعادة التعيين غير موجود.");
      }
      if (resetReq.status !== "PENDING") {
        throw new ValidationError("تمت معالجة هذا الطلب مسبقاً.");
      }

      const targetUser = store.users.find((u) => u.id === resetReq.userId && !u.deletedAt);
      if (!targetUser) {
        throw new NotFoundError("حساب الموظف غير موجود.");
      }
      if (targetUser.id === store.office.ownerId) {
        throw new AuthorizationError("لا يمكن إعادة تعيين كلمة مرور مالك المكتب عبر طلبات الموظفين.");
      }
      if (targetUser.id === req.auth!.userId) {
        throw new AuthorizationError("لا يمكنك تعيين كلمة مرور مؤقتة لحسابك الشخصي من هذه القائمة.");
      }
      const targetPub = toPublicUser(targetUser, store);
      if (!req.auth!.isOwner && targetPub.roles.includes("General Manager")) {
        throw new AuthorizationError("فقط مالك المكتب يمكنه إعادة تعيين كلمة مرور المدير العام.");
      }

      const tempPassword = generateTempStaffPassword();
      const nowIso = new Date().toISOString();
      targetUser.passwordHash = hashPasswordSync(tempPassword);
      await revokeUserSessionsAuthoritative(targetUser.id);
      store.loginAttempts = store.loginAttempts.filter(
        (a) => a.identifierNormalized !== targetUser.email.toLowerCase() || a.success
      );

      resetReq.status = "COMPLETED";
      resetReq.resolvedAt = nowIso;
      resetReq.resolvedByUserId = req.auth!.userId;
      resetReq.resolvedByName = req.auth!.user.fullName;

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "STAFF_TEMP_PASSWORD_ISSUED",
        entityName: "User",
        entityId: targetUser.id,
        ipAddress: getClientIp(req),
        newValues: {
          requestId: resetReq.id,
          targetEmail: targetUser.email,
          targetName: targetUser.fullName,
          issuedBy: req.auth!.user.fullName,
        },
      });
      await persistUserAsync(targetUser);
      saveStore();

      res.json({
        success: true,
        request: resetReq,
        tempPassword,
        targetEmail: targetUser.email,
        targetName: targetUser.fullName,
        message: "تم تعيين كلمة مرور مؤقتة وإلغاء جلسات الموظف السابقة بنجاح.",
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/office/password-reset-requests/:id/dismiss", requireAuth, (req, res, next) => {
    try {
      if (!canManageStaffPasswordResets(req)) {
        throw new AuthorizationError("إدارة طلبات إعادة تعيين كلمات المرور محصورة بمالك المكتب أو مدير المكتب.");
      }
      const store = getStore();
      const resetReq = (store.staffPasswordResetRequests || []).find((r) => r.id === req.params.id);
      if (!resetReq) {
        throw new NotFoundError("طلب إعادة التعيين غير موجود.");
      }
      if (resetReq.status !== "PENDING") {
        throw new ValidationError("تمت معالجة هذا الطلب مسبقاً.");
      }
      const nowIso = new Date().toISOString();
      resetReq.status = "DISMISSED";
      resetReq.resolvedAt = nowIso;
      resetReq.resolvedByUserId = req.auth!.userId;
      resetReq.resolvedByName = req.auth!.user.fullName;

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "STAFF_PASSWORD_RESET_DISMISSED",
        entityName: "User",
        entityId: resetReq.userId,
        ipAddress: getClientIp(req),
        newValues: { requestId: resetReq.id, targetEmail: resetReq.userEmail },
      });
      saveStore();

      res.json({ success: true, request: resetReq });
    } catch (err) {
      next(err);
    }
  });

  router.post("/auth/reset-password", async (req, res, next) => {
    try {
      const clientIp = getClientIp(req);
      enforceSlidingRateLimit([`reset-complete-ip:${clientIp}`], 8, 15 * 60 * 1000);

      const schema = z.object({
        token: z.string().min(16),
        newPassword: z.string().min(8).max(128),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات إعادة التعيين غير صالحة");

      const strength = validatePasswordStrength(parsed.data.newPassword);
      if (!strength.isValid) throw new ValidationError(strength.errors.join(" — "));

      const store = getStore();
      const tokenHash = hashToken(parsed.data.token);
      const record = store.passwordResetTokens.find((t) => t.tokenHash === tokenHash);
      if (!record || record.isUsed || new Date(record.expiresAt) < new Date()) {
        throw new ValidationError("الرمز غير صحيح أو منتهي الصلاحية");
      }
      const user = store.users.find((u) => u.id === record.userId && u.status === "ACTIVE" && !u.deletedAt);
      if (!user) throw new ValidationError("الرمز غير صحيح أو منتهي الصلاحية");

      user.passwordHash = hashPasswordSync(parsed.data.newPassword);
      setDevVaultPassword(store, user.id, parsed.data.newPassword, `reset-password:${user.id}`);
      record.isUsed = true;
      await revokeUserSessionsAuthoritative(user.id);
      appendAuditLog({
        actorUserId: user.id,
        action: "ACCOUNT_PASSWORD_RESET_COMPLETED",
        entityName: "User",
        entityId: user.id,
        ipAddress: clientIp,
      });
      await persistUserAsync(user);
      saveStore();
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  });

  // Employee Activation Completion (FIXED: raw token actually generated & delivered!)
  router.post("/auth/activate", (req, res, next) => {
    try {
      const clientIp = getClientIp(req);
      enforceSlidingRateLimit([`activate-ip:${clientIp}`], 10, 15 * 60 * 1000);

      const schema = z.object({
        token: z.string().min(16),
        password: z.string().min(8).max(128),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات التفعيل غير صالحة");

      const strength = validatePasswordStrength(parsed.data.password);
      if (!strength.isValid) throw new ValidationError(strength.errors.join(" — "));

      const store = getStore();
      const tokenHash = hashToken(parsed.data.token);
      const tokenRec = store.activationTokens.find((t) => t.tokenHash === tokenHash);
      if (!tokenRec || tokenRec.usedAt || tokenRec.revokedAt || new Date(tokenRec.expiresAt) < new Date()) {
        throw new ValidationError("رابط التفعيل غير صالح أو منتهي الصلاحية أو تم إبطاله");
      }

      const user = store.users.find((u) => u.id === tokenRec.userId && !u.deletedAt);
      if (!user || user.status !== "PENDING_ACTIVATION") {
        throw new ValidationError("حساب الموظف غير مؤهل للتفعيل");
      }

      user.passwordHash = hashPasswordSync(parsed.data.password);
      setDevVaultPassword(store, user.id, parsed.data.password, `activate:${user.id}`);
      user.status = "ACTIVE";
      tokenRec.usedAt = new Date().toISOString();

      appendAuditLog({
        actorUserId: user.id,
        action: "EMPLOYEE_ACTIVATION_COMPLETED",
        entityName: "User",
        entityId: user.id,
        ipAddress: getClientIp(req),
      });
      saveStore();
      res.json({ success: true, email: user.email, fullName: user.fullName });
    } catch (err) {
      next(err);
    }
  });

}
