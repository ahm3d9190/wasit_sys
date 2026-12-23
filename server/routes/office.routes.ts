import express, { type Request, type Response, type NextFunction } from "express";
import crypto from "crypto";
import { z } from "zod";
import { ROLE_DEFAULT_PERMISSIONS } from "../../src/shared/permissionCatalog.ts";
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
  timingSafeStringEqual,
  validatePasswordStrength,
  validatePermissionOverridePolicy,
  validateRoleAssignmentHierarchy,
  verifyPasswordSync,
} from "../security.ts";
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
import { isPostgresConfigured } from "../db/postgresPool.ts";
import { listUserActiveSessionsInPostgres } from "../db/postgresPersistence.ts";
import {
  appendAuditLog,
  createDefaultNotificationSettings,
  findSessionByTokenHash,
  getStore,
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
  toPublicUser,
  type DatabaseState,
  type InternalUser,
} from "../store.ts";
import {
  getGatewayCapabilities,
  getOfficeSecurityOtpSettings,
  maskEmailAddress,
  maskPhoneNumber,
  resolveUserEmailTarget,
  resolveUserWhatsappTarget,
} from "../services/authDeliveryService.ts";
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
  revokeAllUserSessions,
  setAuthCookies,
} from "../middleware/auth.ts";
import {
  createNotification,
  getReportSettings,
  getFinanceSettings,
  getExternalProcedureSettings,
  getInterviewFeatures,
} from "../helpers/domainHelpers.ts";

export function registerOfficeRoutes(router: express.Router): void {
  // -------------------------------------------------------------------------
  const SAFE_BRAND_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;
  const MAX_BRAND_DATA_URL_LEN = 650_000;
  const LOCKABLE_SECTION_KEYS: Array<keyof ModuleVisibilityMap> = [
    "dashboard",
    "office",
    "candidates",
    "customers",
    "requests",
    "matching",
    "interviews",
    "procedures",
    "finance",
    "reports",
    "settings",
    "support",
    "audit",
    "recycleBin",
  ];

  const validateSafeBrandDataUrl = (val: string | null | undefined, label: string): string | null | undefined => {
    if (val === undefined) return undefined;
    if (val === null || val === "") return null;
    if (val.length > MAX_BRAND_DATA_URL_LEN) {
      throw new ValidationError(`حجم صورة ${label} يتجاوز الحد المسموح (450 كيلوبايت)`);
    }
    if (!SAFE_BRAND_IMAGE_RE.test(val)) {
      throw new ValidationError(`صيغة صورة ${label} غير مدعومة (يُسمح فقط بـ PNG أو JPG أو WEBP)`);
    }
    return val;
  };

  router.get("/office", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:view", "office:manage", "office:profile:update", "settings:view"]);
      const store = getStore();
      const owner = store.users.find((u) => u.id === store.office.ownerId);
      res.json({
        office: store.office,
        owner: owner
          ? { id: owner.id, fullName: owner.fullName, email: owner.email }
          : null,
        canEditProfile: hasAnyPermission(req.auth!, ["office:profile:update", "office:manage"]),
        isOwner: req.auth!.isOwner,
        delegateCountries: store.delegateCountries || [],
        sovereignSummary: {
          systemFrozen: Boolean(store.office.settings.systemFrozen),
          systemFrozenAt: store.office.settings.systemFrozenAt || null,
          systemFrozenReason: store.office.settings.systemFrozenReason || null,
          sovereignPermissions: [...SOVEREIGN_PERMISSIONS],
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/office", requireAuth, (req, res, next) => {
    try {
      // FIXED BUG: General Manager holds office:profile:update!
      assertPerm(req.auth!, ["office:profile:update", "office:manage"]);
      const schema = z.object({
        nameAr: z.string().trim().min(2).max(200).optional(),
        nameEn: z.string().trim().min(2).max(200).optional(),
        crNumber: z.string().trim().max(50).nullable().optional(),
        licenseNumber: z.string().trim().max(50).nullable().optional(),
        phone: z.string().trim().max(30).nullable().optional(),
        email: z.union([z.string().trim().email(), z.literal(""), z.null()]).optional(),
        addressAr: z.string().trim().max(400).nullable().optional(),
        addressEn: z.string().trim().max(400).nullable().optional(),
        logoDataUrl: z.string().nullable().optional(),
        stampDataUrl: z.string().nullable().optional(),
        managerName: z.string().trim().max(150).nullable().optional(),
        managerSignatureDataUrl: z.string().nullable().optional(),
        settings: z
          .object({
            quietHoursStart: z.string().optional(),
            quietHoursEnd: z.string().optional(),
            whatsappEnabled: z.boolean().optional(),
            smsEnabled: z.boolean().optional(),
            offerValidityDays: z.number().int().min(1).max(90).nullable().optional(),
            eodReportEnabled: z.boolean().optional(),
            eodReportTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
            eodIncludeEmployeeIndividualReports: z.boolean().optional(),
            eodReportRecipientUserIds: z.array(z.string().min(1)).max(50).optional(),
          })
          .optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات ملف المكتب غير صالحة");

      const store = getStore();
      const d = parsed.data;
      const safeLogo = validateSafeBrandDataUrl(d.logoDataUrl, "شعار المكتب");
      const safeStamp = validateSafeBrandDataUrl(d.stampDataUrl, "الختم الرسمي");
      const safeManagerSig = validateSafeBrandDataUrl(d.managerSignatureDataUrl, "توقيع المدير");

      const oldValues = {
        nameAr: store.office.nameAr,
        phone: store.office.phone,
        email: store.office.email,
        addressAr: store.office.addressAr,
        hasLogo: Boolean(store.office.logoDataUrl),
        hasStamp: Boolean(store.office.stampDataUrl),
      };
      if (d.nameAr !== undefined) store.office.nameAr = d.nameAr;
      if (d.nameEn !== undefined) store.office.nameEn = d.nameEn;
      // FIXED BUG: allow clearing optional fields ("" -> null)
      if (d.crNumber !== undefined) store.office.crNumber = d.crNumber || null;
      if (d.licenseNumber !== undefined) store.office.licenseNumber = d.licenseNumber || null;
      if (d.phone !== undefined) store.office.phone = d.phone || null;
      if (d.email !== undefined) store.office.email = d.email || null;
      if (d.addressAr !== undefined) store.office.addressAr = d.addressAr || null;
      if (d.addressEn !== undefined) store.office.addressEn = d.addressEn || null;

      let brandingChanged = false;
      if (safeLogo !== undefined) {
        brandingChanged = brandingChanged || store.office.logoDataUrl !== safeLogo;
        store.office.logoDataUrl = safeLogo;
      }
      if (safeStamp !== undefined) {
        brandingChanged = brandingChanged || store.office.stampDataUrl !== safeStamp;
        store.office.stampDataUrl = safeStamp;
      }
      if (d.managerName !== undefined) {
        brandingChanged = brandingChanged || store.office.managerName !== (d.managerName || null);
        store.office.managerName = d.managerName || null;
      }
      if (safeManagerSig !== undefined) {
        brandingChanged = brandingChanged || store.office.managerSignatureDataUrl !== safeManagerSig;
        store.office.managerSignatureDataUrl = safeManagerSig;
      }
      if (d.settings) {
        store.office.settings = { ...store.office.settings, ...d.settings };
      }
      store.office.updatedAt = new Date().toISOString();

      const sanitizedAuditNew: Record<string, unknown> = {
        ...d,
        logoDataUrl: safeLogo !== undefined ? (safeLogo ? "[UPDATED_IMAGE]" : null) : undefined,
        stampDataUrl: safeStamp !== undefined ? (safeStamp ? "[UPDATED_IMAGE]" : null) : undefined,
        managerSignatureDataUrl: safeManagerSig !== undefined ? (safeManagerSig ? "[UPDATED_IMAGE]" : null) : undefined,
      };

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: brandingChanged && Object.keys(d).every((k) => k === "logoDataUrl" || k === "stampDataUrl")
          ? "OFFICE_BRANDING_UPDATED"
          : "OFFICE_PROFILE_UPDATED",
        entityName: "OfficeProfile",
        entityId: store.office.id,
        ipAddress: getClientIp(req),
        oldValues,
        newValues: sanitizedAuditNew,
      });
      saveStore();
      res.json({ office: store.office });
    } catch (err) {
      next(err);
    }
  });

  // Manual End-of-Day Report Dispatch (Upgrade 6)
  router.post("/office/eod-report/dispatch", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "office:profile:update", "reports:view"]);
      const { dispatchEndOfDayReports } = await import("../services/executiveReportingService.ts");
      const result = dispatchEndOfDayReports({
        manual: true,
        actorUserId: req.auth!.userId,
      });
      res.json({ ok: true, result });
    } catch (err) {
      next(err);
    }
  });

  router.post("/office/system-freeze", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        throw new AuthorizationError("تجميد النظام إجراء سيادي حصري لمالك المكتب فقط");
      }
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
        ? parsed.data.reason || "تجميد تشغيلي مؤقت بأمر مالك المكتب"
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
        actorUserId: req.auth!.userId,
        action: parsed.data.frozen ? "OFFICE_SYSTEM_FROZEN" : "OFFICE_SYSTEM_UNFROZEN",
        entityName: "OfficeProfile",
        entityId: store.office.id,
        ipAddress: getClientIp(req),
        oldValues: { systemFrozen: prevFrozen },
        newValues: {
          systemFrozen: parsed.data.frozen,
          reason: store.office.settings.systemFrozenReason,
          revokedSessionsCount,
        },
      });
      saveStore();
      res.json({ office: store.office, revokedSessionsCount });
    } catch (err) {
      next(err);
    }
  });

  router.get("/office/countries", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:view", "employees:view", "roles:view", "employees:create"]);
      const store = getStore();
      res.json({ countries: store.delegateCountries || [] });
    } catch (err) {
      next(err);
    }
  });

  router.post("/office/countries", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, [
        "employees:create",
        "employees:update",
        "roles:assign",
        "roles:manage",
        "office:profile:update",
        "office:manage",
      ]);
      const schema = z.object({
        nameAr: z.string().trim().min(2).max(80),
        nameEn: z.string().trim().max(80).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("يرجى إدخال اسم الدولة بشكل صحيح");

      const store = getStore();
      if (!Array.isArray(store.delegateCountries)) store.delegateCountries = [];
      const normAr = parsed.data.nameAr.trim().toLowerCase();
      const normEn = (parsed.data.nameEn || parsed.data.nameAr).trim().toLowerCase();
      const duplicate = store.delegateCountries.find(
        (c) => c.nameAr.trim().toLowerCase() === normAr || c.nameEn.trim().toLowerCase() === normEn
      );
      if (duplicate) {
        res.status(200).json({ country: duplicate, countries: store.delegateCountries, alreadyExists: true });
        return;
      }

      const newCountry = {
        id: `ctry-${crypto.randomUUID().slice(0, 8)}`,
        nameAr: parsed.data.nameAr.trim(),
        nameEn: (parsed.data.nameEn || parsed.data.nameAr).trim(),
        createdAt: new Date().toISOString(),
        createdByUserId: req.auth!.userId,
      };
      store.delegateCountries.push(newCountry);

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "DELEGATE_COUNTRY_ADDED",
        entityName: "DelegateCountry",
        entityId: newCountry.id,
        ipAddress: getClientIp(req),
        newValues: { nameAr: newCountry.nameAr, nameEn: newCountry.nameEn },
      });
      saveStore();
      res.status(201).json({ country: newCountry, countries: store.delegateCountries });
    } catch (err) {
      next(err);
    }
  });

  // Owner / General Manager only: update default Google Drive Sync Email
  router.patch("/office/drive-sync-email", requireAuth, (req, res, next) => {
    try {
      const isGm = req.auth!.roles.includes("General Manager");
      if (!req.auth!.isOwner && !isGm) {
        throw new AuthorizationError("تعديل بريد مزامنة Google Drive مقصور على مالك المكتب أو المدير العام");
      }
      const parsed = z.object({ email: z.string().trim().email("يرجى إدخال بريد إلكتروني صالح") }).safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message || "بريد إلكتروني غير صالح");
      }
      const store = getStore();
      if (!store.office.settings) {
        store.office.settings = {
          quietHoursStart: "22:00",
          quietHoursEnd: "08:00",
          whatsappProvider: "cloud-api",
          smsProvider: "unifonic",
          whatsappEnabled: true,
          smsEnabled: false,
          offerValidityDays: 7,
          medicalFailureReplacementMode: "MANUAL_REQUIRED",
          storageMode: "LOCAL_VAULT",
        };
      }
      const oldEmail = store.office.settings.googleDriveSyncEmail || store.office.email || "wasitaltaoun@gmail.com";
      store.office.settings.googleDriveSyncEmail = parsed.data.email.toLowerCase();
      store.office.updatedAt = new Date().toISOString();

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "OFFICE_DRIVE_SYNC_EMAIL_UPDATED",
        entityName: "OfficeProfile",
        entityId: store.office.id,
        ipAddress: getClientIp(req),
        oldValues: { googleDriveSyncEmail: oldEmail },
        newValues: { googleDriveSyncEmail: store.office.settings.googleDriveSyncEmail },
      });
      saveStore();
      res.json({ googleDriveSyncEmail: store.office.settings.googleDriveSyncEmail });
    } catch (err) {
      next(err);
    }
  });

  // Owner-only purge of expired Idempotency-Key records older than 30 days
  router.delete("/office/idempotency/expired", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        throw new AuthorizationError("تنظيف سجلات منع التكرار المنتهية مقصور على مالك المكتب فقط");
      }
      const store = getStore();
      const cutoffMs = Date.now() - 30 * 86400_000;
      const before = store.idempotencyRecords.length;
      store.idempotencyRecords = store.idempotencyRecords.filter((rec) => {
        const ts = new Date(rec.createdAt).getTime();
        return Number.isNaN(ts) || ts >= cutoffMs;
      });
      const purgedCount = before - store.idempotencyRecords.length;
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "IDEMPOTENCY_RECORDS_PURGED",
        entityName: "IdempotencyRecord",
        entityId: store.office.id,
        ipAddress: getClientIp(req),
        newValues: { purgedCount, remainingCount: store.idempotencyRecords.length },
      });
      saveStore();
      res.json({
        purgedCount,
        remainingCount: store.idempotencyRecords.length,
        idempotencyRecords: store.idempotencyRecords.slice(0, 100),
      });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // Unified Manager Service Control Hub & System Backup / Restore
  // -------------------------------------------------------------------------
  const buildServiceHubConfig = (store: ReturnType<typeof getStore>): ServiceHubConfig => ({
    interviewFeatures: getInterviewFeatures(store),
    externalProcedureFeatures: getExternalProcedureSettings(store).features,
    financeFeatures: getFinanceSettings(store).features,
    reportFeatures: getReportSettings(store).features,
    assistantBotVisible: store.office?.settings?.assistantBotVisible !== false,
  });

  router.get("/settings/service-hub", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner && !req.auth!.roles.includes("General Manager")) {
        throw new AuthorizationError("لوحة التحكم الموحدة بالخدمات مقصورة على مالك المكتب والمدير العام");
      }
      const store = getStore();
      res.json({ config: buildServiceHubConfig(store) });
    } catch (err) {
      next(err);
    }
  });

  const getOfficeQrSettings = (store: DatabaseState): QrCodeSettings => {
    const existing = store.office?.settings?.qrSettings;
    return {
      ...DEFAULT_QR_CODE_SETTINGS,
      ...(existing || {}),
      qrOnTaxInvoices: true, // Strictly locked ON for ZATCA compliance
    };
  };

  const canManageQrSettings = (auth: AuthContext): boolean => {
    if (auth.isOwner) return true;
    if (auth.roles.includes("General Manager")) return true;
    return hasAnyPermission(auth, ["office:manage"]);
  };

  router.get("/settings/qr", requireAuth, (req, res, next) => {
    try {
      const store = getStore();
      res.json({
        qrSettings: getOfficeQrSettings(store),
        canManageQr: canManageQrSettings(req.auth!),
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/settings/qr", requireAuth, (req, res, next) => {
    try {
      if (!canManageQrSettings(req.auth!)) {
        throw new AuthorizationError(
          "تعديل إعدادات رموز QR مقصور على مالك المكتب ومدير المكتب فقط"
        );
      }
      const schema = z.object({
        qrOnReports: z.boolean().optional(),
        qrOnCandidateProposals: z.boolean().optional(),
        qrOnVouchers: z.boolean().optional(),
        placement: z.enum(["bottom_signatures", "top_header_left"]).optional(),
        contentMode: z.enum(["reference_verify", "official_url"]).optional(),
        customBaseUrl: z.string().trim().max(300).optional(),
        sizePx: z.union([z.literal(72), z.literal(84), z.literal(96)]).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("بيانات إعدادات رموز QR غير صالحة");
      }

      let safeBaseUrl: string | undefined;
      if (parsed.data.customBaseUrl !== undefined) {
        const rawUrl = parsed.data.customBaseUrl.trim();
        if (!rawUrl) {
          safeBaseUrl = "";
        } else {
          try {
            const urlObj = new URL(rawUrl);
            if (urlObj.protocol !== "https:" && urlObj.protocol !== "http:") {
              throw new Error("Invalid protocol");
            }
            safeBaseUrl = urlObj.toString().replace(/\/+$/, "");
          } catch {
            throw new ValidationError(
              "رابط التحقق الرسمي يجب أن يبدأ بـ https:// أو http:// بشكل صحيح"
            );
          }
        }
      }

      const store = getStore();
      const prev = getOfficeQrSettings(store);
      const nextQr: QrCodeSettings = {
        ...prev,
        ...(parsed.data.qrOnReports !== undefined ? { qrOnReports: parsed.data.qrOnReports } : {}),
        ...(parsed.data.qrOnCandidateProposals !== undefined
          ? { qrOnCandidateProposals: parsed.data.qrOnCandidateProposals }
          : {}),
        ...(parsed.data.qrOnVouchers !== undefined ? { qrOnVouchers: parsed.data.qrOnVouchers } : {}),
        qrOnTaxInvoices: true, // Always locked ON for ZATCA compliance
        ...(parsed.data.placement !== undefined ? { placement: parsed.data.placement } : {}),
        ...(parsed.data.contentMode !== undefined ? { contentMode: parsed.data.contentMode } : {}),
        ...(safeBaseUrl !== undefined ? { customBaseUrl: safeBaseUrl } : {}),
        ...(parsed.data.sizePx !== undefined ? { sizePx: parsed.data.sizePx } : {}),
        updatedAt: new Date().toISOString(),
        updatedByUserId: req.auth!.userId,
        updatedByName: req.auth!.user.fullName,
      };
      store.office.settings.qrSettings = nextQr;

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "QR_SETTINGS_UPDATED",
        entityName: "QrCodeSettings",
        entityId: "office-qr-settings",
        ipAddress: getClientIp(req),
        oldValues: {
          qrOnReports: prev.qrOnReports,
          qrOnCandidateProposals: prev.qrOnCandidateProposals,
          qrOnVouchers: prev.qrOnVouchers,
          placement: prev.placement,
          contentMode: prev.contentMode,
          customBaseUrl: prev.customBaseUrl,
          sizePx: prev.sizePx,
        },
        newValues: {
          qrOnReports: nextQr.qrOnReports,
          qrOnCandidateProposals: nextQr.qrOnCandidateProposals,
          qrOnVouchers: nextQr.qrOnVouchers,
          qrOnTaxInvoices: true,
          placement: nextQr.placement,
          contentMode: nextQr.contentMode,
          customBaseUrl: nextQr.customBaseUrl,
          sizePx: nextQr.sizePx,
        },
      });
      saveStore();
      res.json({
        success: true,
        qrSettings: nextQr,
        office: store.office,
      });
    } catch (err) {
      next(err);
    }
  });

  // ===========================================================================
  // Dynamic Welcome & Login Screen Branding Content (Public Read; Owner & Manager Edit Only)
  // ===========================================================================
  const BRANDING_ICON_ALLOWLIST: [BrandingCardIconKey, ...BrandingCardIconKey[]] = [
    "clipboard",
    "users",
    "plane",
    "fileText",
    "shield",
    "building",
    "sparkles",
    "checkCircle",
    "briefcase",
    "award",
    "globe",
    "clock",
  ];

  const getOfficeBrandingContent = (store: ReturnType<typeof getStore>): BrandingContentSettings => {
    const saved = store.office?.settings?.brandingContent;
    const savedCards = Array.isArray(saved?.welcomeCards) && saved.welcomeCards.length === 4
      ? saved.welcomeCards
      : DEFAULT_BRANDING_CONTENT.welcomeCards;
    return {
      ...DEFAULT_BRANDING_CONTENT,
      ...(saved || {}),
      welcomeCards: savedCards.map((card, idx) => ({
        id: card.id || DEFAULT_BRANDING_CONTENT.welcomeCards[idx]?.id || `card-${idx + 1}`,
        title: card.title || DEFAULT_BRANDING_CONTENT.welcomeCards[idx]?.title || "",
        description: card.description || DEFAULT_BRANDING_CONTENT.welcomeCards[idx]?.description || "",
        icon: BRANDING_ICON_ALLOWLIST.includes(card.icon)
          ? card.icon
          : DEFAULT_BRANDING_CONTENT.welcomeCards[idx]?.icon || "clipboard",
      })),
    };
  };

  const canManageBrandingContent = (auth: AuthContext): boolean =>
    auth.isOwner || auth.roles.includes("General Manager");

  // Public pre-login read of Welcome & Login texts only (zero PII or internal data)
  router.get("/branding-content", (_req, res, next) => {
    try {
      const store = getStore();
      res.json({
        brandingContent: getOfficeBrandingContent(store),
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/settings/branding-content", requireAuth, (req, res, next) => {
    try {
      if (!canManageBrandingContent(req.auth!)) {
        throw new AuthorizationError(
          "تعديل نصوص شاشة الترحيب وتسجيل الدخول مقصور حصرياً على مالك المكتب ومدير المكتب"
        );
      }

      const cardSchema = z.object({
        id: z.string().trim().min(1).max(60).optional(),
        title: z.string().trim().min(1).max(120),
        description: z.string().trim().min(1).max(280),
        icon: z.enum(BRANDING_ICON_ALLOWLIST),
      });

      const schema = z.object({
        welcomeHeadingPrimary: z.string().trim().min(1).max(140),
        welcomeHeadingAccent: z.string().trim().min(1).max(140),
        welcomeSubtitle: z.string().trim().min(1).max(520),
        welcomeCtaLabel: z.string().trim().min(1).max(80),
        welcomeCards: z.array(cardSchema).length(4),
        loginTitle: z.string().trim().min(1).max(120),
        loginSubtitle: z.string().trim().min(1).max(260),
        loginSecurityNote: z.string().trim().min(1).max(240),
        loginButtonLabel: z.string().trim().min(1).max(80),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("يرجى التحقق من اكتمال جميع الحقول وألا تتجاوز الطول المسموح");
      }

      const store = getStore();
      const prev = getOfficeBrandingContent(store);
      const nextBranding: BrandingContentSettings = {
        welcomeHeadingPrimary: parsed.data.welcomeHeadingPrimary,
        welcomeHeadingAccent: parsed.data.welcomeHeadingAccent,
        welcomeSubtitle: parsed.data.welcomeSubtitle,
        welcomeCtaLabel: parsed.data.welcomeCtaLabel,
        welcomeCards: parsed.data.welcomeCards.map((c, idx) => ({
          id: c.id || DEFAULT_BRANDING_CONTENT.welcomeCards[idx]?.id || `card-${idx + 1}`,
          title: c.title,
          description: c.description,
          icon: c.icon,
        })),
        loginTitle: parsed.data.loginTitle,
        loginSubtitle: parsed.data.loginSubtitle,
        loginSecurityNote: parsed.data.loginSecurityNote,
        loginButtonLabel: parsed.data.loginButtonLabel,
        updatedAt: new Date().toISOString(),
        updatedByUserId: req.auth!.userId,
        updatedByName: req.auth!.user.fullName,
      };

      store.office.settings.brandingContent = nextBranding;

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "BRANDING_CONTENT_UPDATED",
        entityName: "BrandingContentSettings",
        entityId: "office-branding-content",
        ipAddress: getClientIp(req),
        oldValues: {
          welcomeHeadingPrimary: prev.welcomeHeadingPrimary,
          welcomeHeadingAccent: prev.welcomeHeadingAccent,
          welcomeCtaLabel: prev.welcomeCtaLabel,
          loginTitle: prev.loginTitle,
          loginButtonLabel: prev.loginButtonLabel,
        },
        newValues: {
          welcomeHeadingPrimary: nextBranding.welcomeHeadingPrimary,
          welcomeHeadingAccent: nextBranding.welcomeHeadingAccent,
          welcomeCtaLabel: nextBranding.welcomeCtaLabel,
          loginTitle: nextBranding.loginTitle,
          loginButtonLabel: nextBranding.loginButtonLabel,
        },
      });
      saveStore();

      res.json({
        success: true,
        brandingContent: nextBranding,
        office: store.office,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/settings/branding-content/reset", requireAuth, (req, res, next) => {
    try {
      if (!canManageBrandingContent(req.auth!)) {
        throw new AuthorizationError(
          "استعادة نصوص شاشة الترحيب وتسجيل الدخول مقصورة حصرياً على مالك المكتب ومدير المكتب"
        );
      }

      const store = getStore();
      const prev = getOfficeBrandingContent(store);
      const resetBranding: BrandingContentSettings = {
        ...DEFAULT_BRANDING_CONTENT,
        welcomeCards: DEFAULT_BRANDING_CONTENT.welcomeCards.map((c) => ({ ...c })),
        updatedAt: new Date().toISOString(),
        updatedByUserId: req.auth!.userId,
        updatedByName: req.auth!.user.fullName,
      };
      store.office.settings.brandingContent = resetBranding;

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "BRANDING_CONTENT_RESET",
        entityName: "BrandingContentSettings",
        entityId: "office-branding-content",
        ipAddress: getClientIp(req),
        oldValues: {
          welcomeHeadingPrimary: prev.welcomeHeadingPrimary,
          loginTitle: prev.loginTitle,
        },
        newValues: {
          welcomeHeadingPrimary: resetBranding.welcomeHeadingPrimary,
          loginTitle: resetBranding.loginTitle,
        },
      });
      saveStore();

      res.json({
        success: true,
        brandingContent: resetBranding,
        office: store.office,
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/settings/service-hub", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner && !req.auth!.roles.includes("General Manager")) {
        throw new AuthorizationError("تعديل إعدادات الخدمات الموحدة مقصور على مالك المكتب والمدير العام");
      }
      const schema = z.object({
        interviewFeatures: z
          .object({
            conflictDetectorEnabled: z.boolean().optional(),
            batchSchedulingEnabled: z.boolean().optional(),
            quickRescheduleEnabled: z.boolean().optional(),
            liveCompanionEnabled: z.boolean().optional(),
            noShowRetryEnabled: z.boolean().optional(),
            directAtomicBookingEnabled: z.boolean().optional(),
            smartRemindersEnabled: z.boolean().optional(),
          })
          .optional(),
        externalProcedureFeatures: z
          .object({
            slaRadarEnabled: z.boolean().optional(),
            smartPingEscalationEnabled: z.boolean().optional(),
            stageProofAttachmentsEnabled: z.boolean().optional(),
            clientRescueFlowEnabled: z.boolean().optional(),
            delegateScorecardEnabled: z.boolean().optional(),
            smartDelayAlertsEnabled: z.boolean().optional(),
          })
          .optional(),
        financeFeatures: z
          .object({
            vatCalculatorEnabled: z.boolean().optional(),
            quoteToInvoiceEnabled: z.boolean().optional(),
            whatsappFinanceRemindersEnabled: z.boolean().optional(),
            requestProfitabilityEnabled: z.boolean().optional(),
            receiptAttachmentsEnabled: z.boolean().optional(),
            audioNotificationsEnabled: z.boolean().optional(),
          })
          .optional(),
        reportFeatures: z
          .object({
            visualChartsEnabled: z.boolean().optional(),
            universalPrintHubEnabled: z.boolean().optional(),
            analyticalContentEditEnabled: z.boolean().optional(),
            officialStampDefaultOn: z.boolean().optional(),
          })
          .optional(),
        assistantBotVisible: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("بيانات لوحة التحكم بالخدمات غير صالحة");
      }

      const store = getStore();
      const prevConfig = buildServiceHubConfig(store);

      if (parsed.data.interviewFeatures) {
        store.office.settings.interviewFeatures = {
          ...prevConfig.interviewFeatures,
          ...parsed.data.interviewFeatures,
        };
      }
      if (parsed.data.externalProcedureFeatures) {
        const procSettings = getExternalProcedureSettings(store);
        store.office.settings.externalProcedureSettings = {
          ...procSettings,
          features: {
            ...procSettings.features,
            ...parsed.data.externalProcedureFeatures,
          },
        };
      }
      if (parsed.data.financeFeatures) {
        const finSettings = getFinanceSettings(store);
        store.office.settings.financeSettings = {
          ...finSettings,
          features: {
            ...finSettings.features,
            ...parsed.data.financeFeatures,
          },
        };
      }
      if (parsed.data.reportFeatures) {
        const repSettings = getReportSettings(store);
        store.office.settings.reportSettings = {
          ...repSettings,
          features: {
            ...repSettings.features,
            ...parsed.data.reportFeatures,
          },
        };
      }
      if (parsed.data.assistantBotVisible !== undefined) {
        store.office.settings.assistantBotVisible = parsed.data.assistantBotVisible;
      }

      store.office.updatedAt = new Date().toISOString();
      const nextConfig = buildServiceHubConfig(store);

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "SERVICE_HUB_UPDATED",
        entityName: "ServiceHub",
        entityId: store.office.id,
        ipAddress: getClientIp(req),
        oldValues: prevConfig as unknown as Record<string, unknown>,
        newValues: nextConfig as unknown as Record<string, unknown>,
      });
      saveStore();
      res.json({ config: nextConfig, office: store.office });
    } catch (err) {
      next(err);
    }
  });

  router.get("/settings/backup/export", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        throw new AuthorizationError("تصدير النسخة الاحتياطية للنظام حصري لمالك المكتب فقط");
      }
      const store = getStore();
      const exportedAt = new Date().toISOString();
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "SYSTEM_BACKUP_EXPORTED",
        entityName: "SystemBackup",
        entityId: store.office.id,
        ipAddress: getClientIp(req),
        newValues: {
          exportedAt,
          usersCount: store.users.length,
          requestsCount: store.requests.length,
          candidatesCount: store.candidates.length,
          customersCount: store.customers.length,
          invoicesCount: store.invoices.length,
        },
      });
      saveStore();

      // Exclude volatile session tokens & login attempts from exported backup for safety
      const safeBackup: DatabaseState = {
        ...store,
        sessions: [],
        loginAttempts: [],
        passwordResetTokens: [],
        activationTokens: [],
      };

      res.json({
        format: "WASIT_FULL_BACKUP_V1",
        exportedAt,
        officeName: store.office.nameAr,
        summary: {
          users: store.users.length,
          customers: store.customers.length,
          candidates: store.candidates.length,
          requests: store.requests.length,
          procedures: store.procedures.length,
          invoices: store.invoices.length,
          auditLogs: store.auditLogs.length,
        },
        backup: safeBackup,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/settings/backup/restore", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        throw new AuthorizationError("استعادة النسخة الاحتياطية للنظام حصري لمالك المكتب فقط");
      }
      const schema = z.object({
        currentPassword: z.string().min(1),
        backup: z.object({
          version: z.number(),
          auditSeq: z.number().int().min(0),
          codeCounters: z.object({
            customer: z.number().int().min(0),
            candidate: z.number().int().min(0),
            request: z.number().int().min(0),
            offer: z.number().int().min(0),
            reservation: z.number().int().min(0),
            procedure: z.number().int().min(0),
            quote: z.number().int().min(0),
            invoice: z.number().int().min(0),
            payment: z.number().int().min(0),
            expense: z.number().int().min(0),
            voucher: z.number().int().min(0),
            ticket: z.number().int().min(0),
          }),
          office: z.object({
            id: z.string().min(1),
            nameAr: z.string().min(1),
            nameEn: z.string().min(1),
            settings: z.record(z.string(), z.unknown()),
          }).passthrough(),
          permissions: z.array(z.unknown()),
          roles: z.array(z.unknown()),
          users: z.array(z.unknown()).min(1),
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
          documents: z.array(z.unknown()),
          documentAccessLogs: z.array(z.unknown()),
          notifications: z.array(z.unknown()),
          outbox: z.array(z.unknown()),
          auditLogs: z.array(z.unknown()),
          supportTickets: z.array(z.unknown()),
          closureRequests: z.array(z.unknown()),
          idempotencyRecords: z.array(z.unknown()),
        }).passthrough(),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("ملف النسخة الاحتياطية غير صالح أو تنسيقه غير مكتمل");
      }
      if (
        !req.auth!.user.passwordHash ||
        !verifyPasswordSync(parsed.data.currentPassword, req.auth!.user.passwordHash)
      ) {
        throw new AuthenticationError("كلمة المرور الحالية غير صحيحة — تعذر تأكيد الاستعادة");
      }

      const currentStore = getStore();
      const activeSession = currentStore.sessions.find((s) => s.id === req.auth!.sessionId);
      const activeOwner = req.auth!.user;

      const incoming = parsed.data.backup as unknown as DatabaseState;
      const restoredState: DatabaseState = {
        ...incoming,
        sessions: activeSession ? [activeSession] : [],
        loginAttempts: [],
        activationTokens: Array.isArray(incoming.activationTokens) ? incoming.activationTokens : [],
        passwordResetTokens: [],
        customReports: Array.isArray(incoming.customReports) ? incoming.customReports : [],
        reminders: Array.isArray(incoming.reminders) ? incoming.reminders : [],
        recycleBin: Array.isArray(incoming.recycleBin) ? incoming.recycleBin : [],
        supportGuideArticles:
          Array.isArray((incoming as { supportGuideArticles?: unknown[] }).supportGuideArticles) &&
          (incoming as { supportGuideArticles: unknown[] }).supportGuideArticles.length > 0
            ? (incoming as DatabaseState).supportGuideArticles
            : createDefaultSupportGuideArticles(),
        aiThreads: Array.isArray(incoming.aiThreads) ? incoming.aiThreads : [],
        aiMessages: Array.isArray(incoming.aiMessages) ? incoming.aiMessages : [],
        aiProposals: Array.isArray(incoming.aiProposals) ? incoming.aiProposals : [],
        aiUsageRecords: Array.isArray(incoming.aiUsageRecords) ? incoming.aiUsageRecords : [],
        delegateCountries: Array.isArray(incoming.delegateCountries)
          ? incoming.delegateCountries
          : currentStore.delegateCountries,
      };

      // Guarantee the executing Owner stays active & retains ownership (Last-Owner protection)
      const ownerInRestored = restoredState.users.find(
        (u) => u.id === activeOwner.id || u.email.toLowerCase() === activeOwner.email.toLowerCase()
      );
      if (!ownerInRestored) {
        restoredState.users.unshift({ ...activeOwner });
        restoredState.office.ownerId = activeOwner.id;
      } else {
        ownerInRestored.status = "ACTIVE";
        ownerInRestored.deletedAt = null;
        restoredState.office.ownerId = ownerInRestored.id;
        if (activeSession) activeSession.userId = ownerInRestored.id;
      }

      restoreStoreState(restoredState);
      appendAuditLog({
        actorUserId: restoredState.office.ownerId,
        action: "SYSTEM_BACKUP_RESTORED",
        entityName: "SystemBackup",
        entityId: restoredState.office.id,
        ipAddress: getClientIp(req),
        newValues: {
          restoredAt: new Date().toISOString(),
          usersCount: restoredState.users.length,
          requestsCount: restoredState.requests.length,
          candidatesCount: restoredState.candidates.length,
          invoicesCount: restoredState.invoices.length,
        },
      });
      saveStore();

      res.json({
        success: true,
        office: restoredState.office,
        summary: {
          users: restoredState.users.length,
          customers: restoredState.customers.length,
          candidates: restoredState.candidates.length,
          requests: restoredState.requests.length,
          procedures: restoredState.procedures.length,
          invoices: restoredState.invoices.length,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // Roles & Employees Management (Hierarchy, Custom Roles, Overrides, Masking)
  // -------------------------------------------------------------------------
  const buildRolesPayload = (store: ReturnType<typeof getStore>) => {
    const operationalCount = store.permissions.filter((p) => p.category === "OPERATIONAL").length;
    const foundationCount = store.permissions.filter((p) => p.category === "FOUNDATION").length;
    const sovereignCount = store.permissions.filter((p) => p.isSovereign).length;
    const customRolesCount = store.roles.filter((r) => Boolean(r.isCustom)).length;
    return {
      roles: store.roles,
      permissions: store.permissions,
      sovereignPermissions: [...SOVEREIGN_PERMISSIONS],
      counts: {
        totalRoles: store.roles.length,
        canonicalRolesCount: store.roles.length - customRolesCount,
        customRolesCount,
        totalPermissions: store.permissions.length,
        operationalPermissionsCount: operationalCount,
        foundationPermissionsCount: foundationCount,
        sovereignPermissionsCount: sovereignCount,
      },
    };
  };

  router.get("/roles", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["roles:view", "roles:assign", "roles:manage", "employees:view"]);
      const store = getStore();
      res.json(buildRolesPayload(store));
    } catch (err) {
      next(err);
    }
  });

  router.post("/roles", requireAuth, (req, res, next) => {
    try {
      const canManageRoles =
        req.auth!.isOwner ||
        req.auth!.roles.includes("General Manager") ||
        hasAnyPermission(req.auth!, ["roles:manage", "roles:assign"]);
      if (!canManageRoles) {
        throw new AuthorizationError("إنشاء الأدوار المخصصة متاح لمالك المكتب أو مدير المكتب فقط");
      }

      const schema = z.object({
        displayNameAr: z.string().trim().min(2).max(80),
        name: z.string().trim().min(2).max(80).optional(),
        descriptionAr: z.string().trim().max(300).optional(),
        descriptionEn: z.string().trim().max(300).optional(),
        permissionCodes: z.array(z.string()).min(1),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("يرجى إدخال اسم الدور واختيار صلاحية واحدة على الأقل");

      const store = getStore();
      const validPermSet = new Set(store.permissions.map((p) => p.code));
      const actorPermSet = new Set(req.auth!.permissions);
      const requestedPerms = Array.from(new Set(parsed.data.permissionCodes)) as PermissionCode[];

      for (const code of requestedPerms) {
        if (!validPermSet.has(code)) {
          throw new ValidationError(`الصلاحية غير معروفة: ${code}`);
        }
        if (isSovereignPermission(code)) {
          throw new AuthorizationError(`لا يمكن تضمين الصلاحية السيادية (${code}) في الأدوار المخصصة`);
        }
        if (!req.auth!.isOwner && !actorPermSet.has(code)) {
          throw new AuthorizationError(`لا يمكنك منح الصلاحية (${code}) لعدم امتلاكها`);
        }
      }
      if (!requestedPerms.includes("auth:login")) requestedPerms.unshift("auth:login");

      const roleName = (parsed.data.name || parsed.data.displayNameAr).trim();
      const dup = store.roles.find(
        (r) =>
          r.name.toLowerCase() === roleName.toLowerCase() ||
          r.displayNameAr.trim().toLowerCase() === parsed.data.displayNameAr.trim().toLowerCase()
      );
      if (dup) throw new ValidationError("يوجد دور بنفس الاسم بالفعل");

      const newRole = {
        id: `role-custom-${crypto.randomUUID().slice(0, 8)}`,
        name: roleName,
        displayNameAr: parsed.data.displayNameAr.trim(),
        descriptionAr: parsed.data.descriptionAr?.trim() || "دور وظيفي مخصص بصلاحيات محددة",
        descriptionEn: parsed.data.descriptionEn?.trim() || "Custom operational role with tailored permissions",
        isSystem: false,
        isCustom: true,
        hierarchyTier: "CUSTOM" as const,
        permissionCodes: requestedPerms,
      };
      store.roles.push(newRole);

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "CUSTOM_ROLE_CREATED",
        entityName: "Role",
        entityId: newRole.id,
        ipAddress: getClientIp(req),
        newValues: {
          name: newRole.name,
          displayNameAr: newRole.displayNameAr,
          permissionCodes: newRole.permissionCodes,
        },
      });
      saveStore();
      res.status(201).json({ role: newRole, ...buildRolesPayload(store) });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/roles/:id", requireAuth, (req, res, next) => {
    try {
      const isOfficeMgr = req.auth!.roles.includes("General Manager");
      if (!req.auth!.isOwner && !isOfficeMgr && !hasAnyPermission(req.auth!, ["roles:manage"])) {
        throw new AuthorizationError("تعديل صلاحيات الأدوار متاح لمالك المكتب أو مدير المكتب فقط");
      }

      const store = getStore();
      const role = store.roles.find((r) => r.id === req.params.id);
      if (!role) throw new NotFoundError("الدور الوظيفي");
      if (role.isSystem) throw new AuthorizationError("لا يمكن تعديل الأدوار النظامية");
      if (role.name === "General Manager" && !req.auth!.isOwner) {
        throw new AuthorizationError("تعديل صلاحيات مدير المكتب حصري لمالك المكتب فقط");
      }

      const schema = z.object({
        displayNameAr: z.string().trim().min(2).max(80).optional(),
        descriptionAr: z.string().trim().max(300).optional(),
        permissionCodes: z.array(z.string()).min(1),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات تعديل الدور غير صالحة");

      const validPermSet = new Set(store.permissions.map((p) => p.code));
      const actorPermSet = new Set(req.auth!.permissions);
      const nextPerms = Array.from(new Set(parsed.data.permissionCodes)) as PermissionCode[];

      for (const code of nextPerms) {
        if (!validPermSet.has(code)) throw new ValidationError(`الصلاحية غير معروفة: ${code}`);
        if (isSovereignPermission(code)) {
          throw new AuthorizationError(`الصلاحية (${code}) سيادية وحصرية لمالك المكتب فقط`);
        }
        if (!req.auth!.isOwner && !actorPermSet.has(code)) {
          throw new AuthorizationError(`لا يمكنك منح الصلاحية (${code}) لعدم امتلاكها`);
        }
      }
      if (!nextPerms.includes("auth:login")) nextPerms.unshift("auth:login");

      const oldPerms = [...role.permissionCodes];
      const addedPermissions = nextPerms.filter((p) => !oldPerms.includes(p));
      const removedPermissions = oldPerms.filter((p) => !nextPerms.includes(p));

      if (parsed.data.displayNameAr && role.isCustom) {
        role.displayNameAr = parsed.data.displayNameAr;
      }
      if (parsed.data.descriptionAr !== undefined) {
        role.descriptionAr = parsed.data.descriptionAr;
      }
      role.permissionCodes = nextPerms;

      // Revoke active sessions for affected employees so new permissions take effect immediately
      for (const u of store.users) {
        if (!u.deletedAt && u.id !== store.office.ownerId && u.roleIds.includes(role.id)) {
          revokeAllUserSessions(u.id);
        }
      }

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "ROLE_PERMISSIONS_UPDATED",
        entityName: "Role",
        entityId: role.id,
        ipAddress: getClientIp(req),
        oldValues: { permissionCodes: oldPerms },
        newValues: {
          roleName: role.name,
          displayNameAr: role.displayNameAr,
          addedPermissions,
          removedPermissions,
          permissionCodes: nextPerms,
        },
      });
      saveStore();
      res.json({ role, ...buildRolesPayload(store) });
    } catch (err) {
      next(err);
    }
  });

  router.post("/roles/:id/reset-defaults", requireAuth, (req, res, next) => {
    try {
      const isOfficeMgr = req.auth!.roles.includes("General Manager");
      if (
        !req.auth!.isOwner &&
        !isOfficeMgr &&
        !hasAnyPermission(req.auth!, ["roles:manage", "roles:assign"])
      ) {
        throw new AuthorizationError("صلاحيات إدارة الأدوار مطلوبة لاستعادة الصلاحيات الافتراضية");
      }
      const store = getStore();
      const role = store.roles.find((r) => r.id === req.params.id);
      if (!role) throw new NotFoundError("الدور غير موجود");
      const defaults = (ROLE_DEFAULT_PERMISSIONS as Record<string, PermissionCode[]>)[role.name];
      if (!defaults || role.isCustom) {
        throw new ValidationError("لا توجد صلاحيات افتراضية قياسية لهذا الدور المخصص");
      }
      const oldPerms = [...role.permissionCodes];
      role.permissionCodes = [...defaults];
      appendAuditLog({
        actorUserId: req.auth!.user.id,
        action: "ROLE_PERMISSIONS_RESET_TO_DEFAULTS",
        entityName: "Role",
        entityId: role.id,
        ipAddress: getClientIp(req),
        oldValues: { permissionCodes: oldPerms },
        newValues: { roleName: role.name, permissionCodes: role.permissionCodes },
      });
      saveStore();
      res.json({ role, ...buildRolesPayload(store) });
    } catch (err) {
      next(err);
    }
  });

  const governanceInputSchema = z.object({
    delegateCountry: z.string().trim().max(80).nullable().optional(),
    countryScopedAccess: z.boolean().optional(),
    permissionOverrides: z
      .object({
        granted: z.array(z.string()).default([]),
        revoked: z.array(z.string()).default([]),
      })
      .optional(),
    lockedSections: z.array(z.string()).optional(),
    fieldMasking: z
      .object({
        hideFinancialAmounts: z.boolean().optional(),
        hideClientPhones: z.boolean().optional(),
        hideSponsorDetails: z.boolean().optional(),
      })
      .optional(),
  });

  const sanitizeGovernancePayload = (
    store: ReturnType<typeof getStore>,
    actor: AuthContext,
    raw: z.infer<typeof governanceInputSchema>
  ) => {
    const validPermSet = new Set(store.permissions.map((p) => p.code));
    const validSectionSet = new Set<string>(LOCKABLE_SECTION_KEYS);

    const granted = Array.from(
      new Set((raw.permissionOverrides?.granted || []).filter((p) => validPermSet.has(p as PermissionCode)))
    ) as PermissionCode[];
    const revoked = Array.from(
      new Set(
        (raw.permissionOverrides?.revoked || []).filter(
          (p) => validPermSet.has(p as PermissionCode) && p !== "auth:login"
        )
      )
    ) as PermissionCode[];

    if (granted.length > 0 || revoked.length > 0) {
      validatePermissionOverridePolicy({
        actorIsOwner: actor.isOwner,
        actorPermissions: actor.permissions,
        granted,
        revoked,
      });
    }

    const lockedSections = Array.from(
      new Set((raw.lockedSections || []).filter((s) => validSectionSet.has(s)))
    ) as Array<keyof ModuleVisibilityMap>;

    return {
      delegateCountry: raw.delegateCountry ? raw.delegateCountry.trim() : null,
      countryScopedAccess: Boolean(raw.countryScopedAccess && raw.delegateCountry),
      permissionOverrides: { granted, revoked },
      lockedSections,
      fieldMasking: {
        hideFinancialAmounts: Boolean(raw.fieldMasking?.hideFinancialAmounts),
        hideClientPhones: Boolean(raw.fieldMasking?.hideClientPhones),
        hideSponsorDetails: Boolean(raw.fieldMasking?.hideSponsorDetails),
      },
    };
  };

  router.get("/employees", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["employees:view", "users:manage"]);
      const store = getStore();
      const canSeeInvites = hasAnyPermission(req.auth!, ["employees:invitation:manage", "users:manage"]);
      const employees = store.users
        .filter((u) => !u.deletedAt)
        .map((u) => toPublicUser(u, store, canSeeInvites));
      const summary = {
        total: employees.length,
        active: employees.filter((e) => e.status === "ACTIVE").length,
        suspended: employees.filter((e) => e.status === "SUSPENDED").length,
        pendingInvitations: employees.filter((e) => e.status === "PENDING_ACTIVATION").length,
      };
      res.json({
        employees,
        roles: store.roles,
        delegateCountries: store.delegateCountries || [],
        summary,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/employees", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["employees:create", "users:manage"]);
      assertPerm(req.auth!, ["roles:assign", "roles:manage"]);
      const schema = governanceInputSchema.extend({
        fullName: z.string().trim().min(3),
        email: z.string().trim().email(),
        username: z.string().trim().min(2).max(80).nullable().optional(),
        phone: z.string().trim().max(30).nullable().optional(),
        roleIds: z.array(z.string()).min(1),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات الموظف غير مكتملة أو غير صالحة");

      const store = getStore();
      const targetRoles = store.roles.filter((r) => parsed.data.roleIds.includes(r.id));
      if (targetRoles.length !== parsed.data.roleIds.length) {
        throw new ValidationError("أحد الأدوار المحددة غير موجود");
      }

      const gov = sanitizeGovernancePayload(store, req.auth!, parsed.data);

      const isGM = targetRoles.some((r) => r.name === "General Manager");
      const result = await withOrderedLocks(
        isGM ? [{ entity: "GeneralManagerSeat", id: "singleton" }] : [],
        async () => {
          const emailNorm = parsed.data.email.toLowerCase();
          if (store.users.some((u) => u.email.toLowerCase() === emailNorm)) {
            throw new ValidationError("البريد الإلكتروني مسجل لموظف آخر بالفعل");
          }

          const newUserId = crypto.randomUUID();
          validateRoleAssignmentHierarchy({
            actorUserId: req.auth!.userId,
            actorIsOwner: req.auth!.isOwner,
            actorRoleNames: req.auth!.roles,
            actorPermissions: req.auth!.permissions,
            targetUserId: newUserId,
            targetIsOwner: false,
            targetRoles,
          });

          // Enforce single General Manager seat (ACTIVE or PENDING_ACTIVATION)
          if (isGM) {
            const gmRole = store.roles.find((r) => r.name === "General Manager");
            const existingGm = store.users.find(
              (u) =>
                !u.deletedAt &&
                (u.status === "ACTIVE" || u.status === "PENDING_ACTIVATION") &&
                gmRole &&
                u.roleIds.includes(gmRole.id)
            );
            if (existingGm) {
              throw new ConcurrencyConflictError(
                `مقعد مدير المكتب (المدير العام) مشغول بالفعل بواسطة (${existingGm.fullName}). لا يسمح بأكثر من مدير عام نشط أو قيد التفعيل.`
              );
            }
          }

          const newUser: InternalUser = {
            id: newUserId,
            email: emailNorm,
            username: parsed.data.username || null,
            passwordHash: null,
            fullName: parsed.data.fullName,
            phone: parsed.data.phone || null,
            status: "PENDING_ACTIVATION",
            roleIds: targetRoles.map((r) => r.id),
            delegateCountry: gov.delegateCountry,
            countryScopedAccess: gov.countryScopedAccess,
            permissionOverrides: gov.permissionOverrides,
            lockedSections: gov.lockedSections,
            fieldMasking: gov.fieldMasking,
            lastLoginAt: null,
            createdAt: new Date().toISOString(),
            deletedAt: null,
            notificationPrefs: {
              inApp: true,
              whatsapp: false,
              sms: false,
              consentGiven: true,
              quietHoursStart: "22:30",
              quietHoursEnd: "07:30",
            },
          };
          store.users.unshift(newUser);

          // FIXED BUG: generate raw UTF-8 hex token, store SHA-256 hash AND return invite URL!
          const rawToken = generateSecureToken(32);
          const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
          store.activationTokens.unshift({
            id: crypto.randomUUID(),
            userId: newUser.id,
            tokenHash: hashToken(rawToken),
            rawTokenForDevPreview: encryptSensitiveField(rawToken),
            expiresAt,
            usedAt: null,
            revokedAt: null,
            createdAt: new Date().toISOString(),
          });

          appendAuditLog({
            actorUserId: req.auth!.userId,
            action: "EMPLOYEE_CREATED",
            entityName: "User",
            entityId: newUser.id,
            ipAddress: getClientIp(req),
            newValues: {
              email: newUser.email,
              fullName: newUser.fullName,
              roles: targetRoles.map((r) => r.name),
              delegateCountry: gov.delegateCountry,
              countryScopedAccess: gov.countryScopedAccess,
              lockedSections: gov.lockedSections,
              fieldMasking: gov.fieldMasking,
            },
          });
          saveStore();
          return {
            employee: toPublicUser(newUser, store, true),
            activationUrl: `/activate/${rawToken}`,
          };
        }
      );

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.patch("/employees/:id", requireAuth, async (req, res, next) => {
    try {
      const store = getStore();
      const target = store.users.find((u) => u.id === req.params.id && !u.deletedAt);
      if (!target) throw new NotFoundError("الموظف");

      const targetIsOwner = store.office.ownerId === target.id;
      const schema = governanceInputSchema.extend({
        fullName: z.string().trim().min(3).optional(),
        phone: z.string().trim().max(30).nullable().optional(),
        roleIds: z.array(z.string()).min(1).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات التحديث غير صالحة");

      const hasGovernanceEdits =
        parsed.data.roleIds !== undefined ||
        parsed.data.delegateCountry !== undefined ||
        parsed.data.countryScopedAccess !== undefined ||
        parsed.data.permissionOverrides !== undefined ||
        parsed.data.lockedSections !== undefined ||
        parsed.data.fieldMasking !== undefined;

      if (req.auth!.userId !== target.id) {
        assertPerm(req.auth!, ["employees:update", "users:manage", "roles:assign"]);
        if (targetIsOwner) {
          throw new AuthorizationError("حساب مالك المكتب محمي ولا يمكن تعديله بواسطة أي حساب آخر");
        }
      }
      if (hasGovernanceEdits) {
        if (targetIsOwner) {
          throw new AuthorizationError("لا يمكن تقييد أو تعديل صلاحيات حساب مالك المكتب السيادي");
        }
        if (req.auth!.userId === target.id) {
          throw new AuthorizationError("لا يمكنك تعديل صلاحياتك أو أدوارك الشخصية");
        }
        assertPerm(req.auth!, ["roles:assign", "roles:manage"]);
      }

      const prevPublic = toPublicUser(target, store, false);
      const oldValues = {
        fullName: target.fullName,
        phone: target.phone,
        roleIds: [...target.roleIds],
        roles: prevPublic.roles,
        delegateCountry: target.delegateCountry || null,
        countryScopedAccess: Boolean(target.countryScopedAccess),
        lockedSections: target.lockedSections || [],
        fieldMasking: target.fieldMasking || null,
      };

      const nextRoleIds = parsed.data.roleIds || target.roleIds;
      const targetRoles = store.roles.filter((r) => nextRoleIds.includes(r.id));
      if (parsed.data.roleIds && targetRoles.length !== parsed.data.roleIds.length) {
        throw new ValidationError("أحد الأدوار المحددة غير موجود");
      }

      const willBeGm = parsed.data.roleIds
        ? targetRoles.some((r) => r.name === "General Manager")
        : false;

      await withOrderedLocks(
        willBeGm ? [{ entity: "GeneralManagerSeat", id: "singleton" }] : [],
        async () => {
          if (parsed.data.roleIds) {
            validateRoleAssignmentHierarchy({
              actorUserId: req.auth!.userId,
              actorIsOwner: req.auth!.isOwner,
              actorRoleNames: req.auth!.roles,
              actorPermissions: req.auth!.permissions,
              targetUserId: target.id,
              targetIsOwner,
              targetRoles,
            });
            if (willBeGm) {
              const gmRole = store.roles.find((r) => r.name === "General Manager");
              const otherGm = store.users.find(
                (u) =>
                  u.id !== target.id &&
                  !u.deletedAt &&
                  (u.status === "ACTIVE" || u.status === "PENDING_ACTIVATION") &&
                  gmRole &&
                  u.roleIds.includes(gmRole.id)
              );
              if (otherGm) {
                throw new ConcurrencyConflictError(
                  `مقعد مدير المكتب (المدير العام) مشغول بالفعل بواسطة (${otherGm.fullName})`
                );
              }
            }
            target.roleIds = targetRoles.map((r) => r.id);
          }

          if (hasGovernanceEdits) {
            const gov = sanitizeGovernancePayload(store, req.auth!, {
              delegateCountry:
                parsed.data.delegateCountry !== undefined
                  ? parsed.data.delegateCountry
                  : target.delegateCountry,
              countryScopedAccess:
                parsed.data.countryScopedAccess !== undefined
                  ? parsed.data.countryScopedAccess
                  : target.countryScopedAccess,
              permissionOverrides:
                parsed.data.permissionOverrides !== undefined
                  ? parsed.data.permissionOverrides
                  : target.permissionOverrides,
              lockedSections:
                parsed.data.lockedSections !== undefined
                  ? parsed.data.lockedSections
                  : target.lockedSections,
              fieldMasking:
                parsed.data.fieldMasking !== undefined
                  ? parsed.data.fieldMasking
                  : target.fieldMasking,
            });
            target.delegateCountry = gov.delegateCountry;
            target.countryScopedAccess = gov.countryScopedAccess;
            target.permissionOverrides = gov.permissionOverrides;
            target.lockedSections = gov.lockedSections;
            target.fieldMasking = gov.fieldMasking;
          }

          if (parsed.data.fullName !== undefined) target.fullName = parsed.data.fullName;
          if (parsed.data.phone !== undefined) target.phone = parsed.data.phone || null;

          const nextPublic = toPublicUser(target, store, true);
          const addedPermissions = nextPublic.permissions.filter(
            (p) => !prevPublic.permissions.includes(p)
          );
          const removedPermissions = prevPublic.permissions.filter(
            (p) => !nextPublic.permissions.includes(p)
          );

          if (hasGovernanceEdits) {
            revokeAllUserSessions(target.id);
          }

          appendAuditLog({
            actorUserId: req.auth!.userId,
            action: parsed.data.roleIds
              ? "EMPLOYEE_ROLES_UPDATED"
              : hasGovernanceEdits
                ? "EMPLOYEE_GOVERNANCE_UPDATED"
                : "EMPLOYEE_PROFILE_UPDATED",
            entityName: "User",
            entityId: target.id,
            ipAddress: getClientIp(req),
            oldValues,
            newValues: {
              fullName: target.fullName,
              phone: target.phone,
              roleIds: target.roleIds,
              roles: nextPublic.roles,
              addedPermissions,
              removedPermissions,
              delegateCountry: target.delegateCountry || null,
              countryScopedAccess: Boolean(target.countryScopedAccess),
              lockedSections: target.lockedSections || [],
              fieldMasking: target.fieldMasking || null,
            },
          });
          saveStore();
        }
      );

      res.json({ employee: toPublicUser(target, store, true) });
    } catch (err) {
      next(err);
    }
  });

  router.post("/employees/:id/roles", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["roles:assign", "roles:manage"]);
      const schema = governanceInputSchema.extend({
        roleIds: z.array(z.string()).min(1),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات الأدوار غير صالحة");
      const roleIds = parsed.data.roleIds;
      const store = getStore();
      const target = store.users.find((u) => u.id === req.params.id && !u.deletedAt);
      if (!target) throw new NotFoundError("الموظف");
      const targetRoles = store.roles.filter((r) => roleIds.includes(r.id));
      if (targetRoles.length !== roleIds.length) throw new ValidationError("أحد الأدوار غير موجود");

      const willBeGm = targetRoles.some((r) => r.name === "General Manager");
      await withOrderedLocks(
        willBeGm ? [{ entity: "GeneralManagerSeat", id: "singleton" }] : [],
        async () => {
          validateRoleAssignmentHierarchy({
            actorUserId: req.auth!.userId,
            actorIsOwner: req.auth!.isOwner,
            actorRoleNames: req.auth!.roles,
            actorPermissions: req.auth!.permissions,
            targetUserId: target.id,
            targetIsOwner: store.office.ownerId === target.id,
            targetRoles,
          });

          if (willBeGm) {
            const gmRole = store.roles.find((r) => r.name === "General Manager");
            const otherGm = store.users.find(
              (u) =>
                u.id !== target.id &&
                !u.deletedAt &&
                (u.status === "ACTIVE" || u.status === "PENDING_ACTIVATION") &&
                gmRole &&
                u.roleIds.includes(gmRole.id)
            );
            if (otherGm) {
              throw new ConcurrencyConflictError(
                `مقعد مدير المكتب (المدير العام) مشغول بالفعل بواسطة (${otherGm.fullName})`
              );
            }
          }

          const prevPublic = toPublicUser(target, store, false);
          const oldRoleIds = [...target.roleIds];
          target.roleIds = targetRoles.map((r) => r.id);

          if (
            parsed.data.delegateCountry !== undefined ||
            parsed.data.countryScopedAccess !== undefined ||
            parsed.data.permissionOverrides !== undefined ||
            parsed.data.lockedSections !== undefined ||
            parsed.data.fieldMasking !== undefined
          ) {
            const gov = sanitizeGovernancePayload(store, req.auth!, parsed.data);
            target.delegateCountry = gov.delegateCountry;
            target.countryScopedAccess = gov.countryScopedAccess;
            target.permissionOverrides = gov.permissionOverrides;
            target.lockedSections = gov.lockedSections;
            target.fieldMasking = gov.fieldMasking;
          }

          const nextPublic = toPublicUser(target, store, false);
          const addedPermissions = nextPublic.permissions.filter(
            (p) => !prevPublic.permissions.includes(p)
          );
          const removedPermissions = prevPublic.permissions.filter(
            (p) => !nextPublic.permissions.includes(p)
          );

          // Atomically revoke sessions inside same state mutation
          revokeAllUserSessions(target.id);
          appendAuditLog({
            actorUserId: req.auth!.userId,
            action: "EMPLOYEE_ROLES_UPDATED",
            entityName: "User",
            entityId: target.id,
            ipAddress: getClientIp(req),
            oldValues: { roleIds: oldRoleIds, roleNames: prevPublic.roles },
            newValues: {
              roleIds: target.roleIds,
              roleNames: targetRoles.map((r) => r.name),
              addedPermissions,
              removedPermissions,
            },
          });
          saveStore();
        }
      );

      res.json({ employee: toPublicUser(target, store, true) });
    } catch (err) {
      next(err);
    }
  });

  router.post("/employees/:id/status", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["employees:status:update", "users:manage"]);
      const status = z.enum(["SUSPENDED", "ACTIVE"]).parse(req.body?.status);
      const store = getStore();
      const target = store.users.find((u) => u.id === req.params.id && !u.deletedAt);
      if (!target) throw new NotFoundError("الموظف");
      if (target.id === req.auth!.userId) throw new AuthorizationError("لا يمكنك تغيير حالة حسابك الشخصي");
      if (store.office.ownerId === target.id) throw new AuthorizationError("لا يمكن تعليق حساب مالك المكتب");

      // Hierarchy check: non-owner cannot suspend General Manager
      const gmRole = store.roles.find((r) => r.name === "General Manager");
      if (!req.auth!.isOwner && gmRole && target.roleIds.includes(gmRole.id)) {
        throw new AuthorizationError("تغيير حالة المدير العام حصري لمالك المكتب فقط");
      }

      if (status === "ACTIVE" && target.status === "PENDING_ACTIVATION") {
        throw new ValidationError("الموظف لم يكمل تفعيل حسابه بعد؛ يرجى استخدام إعادة إصدار رابط التفعيل");
      }
      if (status === "ACTIVE" && gmRole && target.roleIds.includes(gmRole.id)) {
        const otherGm = store.users.find(
          (u) =>
            u.id !== target.id &&
            !u.deletedAt &&
            (u.status === "ACTIVE" || u.status === "PENDING_ACTIVATION") &&
            u.roleIds.includes(gmRole.id)
        );
        if (otherGm) {
          throw new ConcurrencyConflictError("لا يمكن إعادة تنشيط المدير العام لأن المقعد مشغول حالياً");
        }
      }

      const oldStatus = target.status;
      target.status = status;
      if (status === "SUSPENDED") revokeAllUserSessions(target.id);

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: status === "SUSPENDED" ? "EMPLOYEE_SUSPENDED" : "EMPLOYEE_REACTIVATED",
        entityName: "User",
        entityId: target.id,
        ipAddress: getClientIp(req),
        oldValues: { status: oldStatus },
        newValues: { status },
      });
      saveStore();
      res.json({ employee: toPublicUser(target, store, true) });
    } catch (err) {
      next(err);
    }
  });

  router.post("/employees/:id/invitation", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["employees:invitation:manage", "users:manage"]);
      const action = z.enum(["REISSUE", "REVOKE"]).parse(req.body?.action);
      const store = getStore();
      const target = store.users.find((u) => u.id === req.params.id && !u.deletedAt);
      if (!target) throw new NotFoundError("الموظف");
      if (target.status !== "PENDING_ACTIVATION") {
        throw new ValidationError("إدارة الدعوات متاحة فقط للموظفين في حالة قيد التفعيل");
      }

      const now = new Date().toISOString();
      for (const t of store.activationTokens) {
        if (t.userId === target.id && !t.usedAt && !t.revokedAt) {
          t.revokedAt = now;
        }
      }

      let activationUrl: string | null = null;
      if (action === "REISSUE") {
        const rawToken = generateSecureToken(32);
        store.activationTokens.unshift({
          id: crypto.randomUUID(),
          userId: target.id,
          tokenHash: hashToken(rawToken),
          rawTokenForDevPreview: encryptSensitiveField(rawToken),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          usedAt: null,
          revokedAt: null,
          createdAt: now,
        });
        activationUrl = `/activate/${rawToken}`;
      }

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: action === "REISSUE" ? "EMPLOYEE_INVITATION_REISSUED" : "EMPLOYEE_INVITATION_REVOKED",
        entityName: "User",
        entityId: target.id,
        ipAddress: getClientIp(req),
      });
      saveStore();
      res.json({ employee: toPublicUser(target, store, true), activationUrl });
    } catch (err) {
      next(err);
    }
  });

  // Safe Credential-Only Employee Deletion (Owner Only — preserves 100% of historical transactions & audit logs)
  router.delete("/employees/:id", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        throw new AuthorizationError("حذف حسابات الموظفين مقصور على مالك المكتب فقط");
      }
      const store = getStore();
      const target = store.users.find((u) => u.id === req.params.id && !u.deletedAt);
      if (!target) throw new NotFoundError("الموظف");
      if (target.id === req.auth!.userId || store.office.ownerId === target.id) {
        throw new AuthorizationError("لا يمكن حذف حساب مالك المكتب");
      }

      const now = new Date().toISOString();
      const oldEmail = target.email;

      revokeAllUserSessions(target.id);
      for (const tok of store.activationTokens) {
        if (tok.userId === target.id && !tok.usedAt && !tok.revokedAt) {
          tok.revokedAt = now;
        }
      }
      for (const rtok of store.passwordResetTokens) {
        if (rtok.userId === target.id && !rtok.isUsed) {
          rtok.isUsed = true;
        }
      }

      // Strip credentials only; retain fullName & id for historical records and audit logs
      target.email = "";
      target.passwordHash = null;
      target.phone = null;
      target.status = "SUSPENDED";
      target.deletedAt = now;

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "EMPLOYEE_CREDENTIALS_DELETED",
        entityName: "User",
        entityId: target.id,
        ipAddress: getClientIp(req),
        oldValues: { email: oldEmail, fullName: target.fullName },
        newValues: { deletedAt: now, credentialsRevoked: true, historyPreserved: true },
      });
      saveStore();
      res.json({ success: true, deletedEmployeeId: target.id });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // Account & Session Self-Service Settings
  // -------------------------------------------------------------------------
  router.get("/account/sessions", requireAuth, async (req, res, next) => {
    try {
      const store = getStore();
      const now = new Date();
      const sourceSessions = isPostgresConfigured()
        ? await listUserActiveSessionsInPostgres(req.auth!.userId)
        : store.sessions.filter(
            (s) => s.userId === req.auth!.userId && !s.isRevoked && new Date(s.expiresAt) > now
          );
      const sessions = sourceSessions.map((s) => ({
        id: s.id,
        ipAddress: s.ipAddress,
        userAgent: s.userAgent,
        createdAt: s.createdAt,
        expiresAt: s.expiresAt,
        absoluteExpiresAt: s.absoluteExpiresAt,
        isCurrent: s.id === req.auth!.sessionId,
      }));
      const closureRequests = store.closureRequests.filter((c) => c.requestedById === req.auth!.userId);
      res.json({ sessions, closureRequests, idempotencyRecords: store.idempotencyRecords.slice(0, 100) });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/account/appearance", requireAuth, (req, res, next) => {
    try {
      const schema = z.object({
        themeId: z.string().trim().min(1).max(60),
        mode: z.enum(["light", "dark"]),
        primaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
        secondaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
        accentColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
        fontFamily: z.enum(["tajawal", "cairo", "ibm-plex", "almarai", "noto-kufi", "system"]),
        displayScale: z.union([z.literal(0.85), z.literal(0.95), z.literal(1), z.literal(1.1), z.literal(1.2)]),
        density: z.enum(["compact", "balanced", "spacious"]),
        enforceOfficeWide: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("بيانات إعدادات المظهر أو الألوان غير صالحة");
      }

      const isManagerOrOwner = req.auth!.isOwner || req.auth!.roles.includes("General Manager");
      if (parsed.data.enforceOfficeWide && !isManagerOrOwner) {
        throw new AuthorizationError("تعميم المظهر على جميع موظفي المكتب مقصور على مالك المكتب والمدير العام فقط");
      }

      const store = getStore();
      const nowIso = new Date().toISOString();
      const nextAppearance: AppearanceSettings = {
        themeId: parsed.data.themeId,
        mode: parsed.data.mode,
        primaryColor: parsed.data.primaryColor.toUpperCase(),
        secondaryColor: parsed.data.secondaryColor.toUpperCase(),
        accentColor: parsed.data.accentColor.toUpperCase(),
        fontFamily: parsed.data.fontFamily,
        displayScale: parsed.data.displayScale,
        density: parsed.data.density,
        enforceOfficeWide: Boolean(parsed.data.enforceOfficeWide),
        updatedAt: nowIso,
      };

      const prevPersonal = req.auth!.user.appearancePrefs || DEFAULT_APPEARANCE_SETTINGS;
      req.auth!.user.appearancePrefs = {
        ...nextAppearance,
        enforceOfficeWide: false,
      };

      if (isManagerOrOwner && parsed.data.enforceOfficeWide !== undefined) {
        if (parsed.data.enforceOfficeWide) {
          store.office.settings.appearanceSettings = nextAppearance;
          store.office.updatedAt = nowIso;
        } else if (store.office.settings.appearanceSettings) {
          store.office.settings.appearanceSettings = {
            ...store.office.settings.appearanceSettings,
            enforceOfficeWide: false,
            updatedAt: nowIso,
          };
          store.office.updatedAt = nowIso;
        }
      }

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "APPEARANCE_SETTINGS_UPDATED",
        entityName: "AppearanceSettings",
        entityId: parsed.data.enforceOfficeWide ? store.office.id : req.auth!.userId,
        ipAddress: getClientIp(req),
        oldValues: prevPersonal as unknown as Record<string, unknown>,
        newValues: nextAppearance as unknown as Record<string, unknown>,
      });
      saveStore();

      res.json({
        appearancePrefs: req.auth!.user.appearancePrefs,
        officeAppearance: store.office.settings.appearanceSettings || null,
        office: store.office,
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/account/idle-timeout", requireAuth, async (req, res, next) => {
    try {
      const schema = z.object({
        minutes: z.union([z.literal(15), z.literal(30), z.literal(60), z.literal(120), z.literal(0)]),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("قيمة مدة الخمول التلقائي غير صالحة");
      }

      const prevMinutes = req.auth!.user.idleTimeoutMinutes ?? 30;
      const minutes: IdleTimeoutMinutes = parsed.data.minutes;
      req.auth!.user.idleTimeoutMinutes = minutes;

      const store = getStore();
      const session = store.sessions.find((s) => s.id === req.auth!.sessionId);
      const now = new Date();
      let newExpiresAt = now.toISOString();

      if (session) {
        const idleMs = minutes === 0 ? SESSION_ABSOLUTE_MS : minutes * 60_000;
        const absDate = new Date(session.absoluteExpiresAt);
        const candidate = new Date(now.getTime() + idleMs);
        const capped = candidate > absDate ? absDate : candidate;
        session.expiresAt = capped.toISOString();
        newExpiresAt = session.expiresAt;
        await persistSessionAsync(session);
        const { token: rawToken } = extractSessionToken(req);
        if (rawToken) {
          setAuthCookies(req, res, rawToken, session.csrfToken, capped);
        }
      }

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "IDLE_TIMEOUT_UPDATED",
        entityName: "Session",
        entityId: req.auth!.sessionId,
        ipAddress: getClientIp(req),
        oldValues: { idleTimeoutMinutes: prevMinutes },
        newValues: { idleTimeoutMinutes: minutes },
      });
      await persistUserAsync(req.auth!.user);
      saveStore();

      res.json({
        idleTimeoutMinutes: minutes,
        expiresAt: newExpiresAt,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/account/change-password", requireAuth, async (req, res, next) => {
    try {
      const schema = z.object({
        currentPassword: z.string().min(1),
        newPassword: z.string().min(8).max(128),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات تغيير كلمة المرور غير مكتملة");
      if (!req.auth!.user.passwordHash || !verifyPasswordSync(parsed.data.currentPassword, req.auth!.user.passwordHash)) {
        throw new AuthenticationError("كلمة المرور الحالية غير صحيحة");
      }
      const strength = validatePasswordStrength(parsed.data.newPassword);
      if (!strength.isValid) throw new ValidationError(strength.errors.join(" — "));

      req.auth!.user.passwordHash = hashPasswordSync(parsed.data.newPassword);
      setDevVaultPassword(getStore(), req.auth!.userId, parsed.data.newPassword, `self:${req.auth!.userId}`);
      const revoked = await revokeUserSessionsAuthoritative(req.auth!.userId);
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "ACCOUNT_PASSWORD_CHANGED",
        entityName: "User",
        entityId: req.auth!.userId,
        ipAddress: getClientIp(req),
        newValues: { revokedSessions: revoked },
      });
      await persistUserAsync(req.auth!.user);
      saveStore();
      clearAuthCookies(req, res);
      res.json({ success: true, reloginRequired: true });
    } catch (err) {
      next(err);
    }
  });

  router.post("/account/sessions/:id/revoke", requireAuth, async (req, res, next) => {
    try {
      const store = getStore();
      let target = store.sessions.find((s) => s.id === req.params.id && s.userId === req.auth!.userId);
      if (!target && isPostgresConfigured()) {
        const pgSessions = await listUserActiveSessionsInPostgres(req.auth!.userId);
        target = pgSessions.find((s) => s.id === req.params.id);
      }
      if (!target) throw new NotFoundError("الجلسة");
      await revokeSessionAuthoritative(target.id);
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "SESSION_REVOKED",
        entityName: "Session",
        entityId: target.id,
        ipAddress: getClientIp(req),
      });
      saveStore();
      if (target.id === req.auth!.sessionId) clearAuthCookies(req, res);
      res.json({ success: true, revokedCurrent: target.id === req.auth!.sessionId });
    } catch (err) {
      next(err);
    }
  });

  router.post("/account/sessions/revoke-others", requireAuth, async (req, res, next) => {
    try {
      const count = await revokeUserSessionsAuthoritative(req.auth!.userId, req.auth!.sessionId);
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "ALL_OTHER_SESSIONS_REVOKED",
        entityName: "Session",
        entityId: req.auth!.userId,
        ipAddress: getClientIp(req),
        newValues: { revokedCount: count },
      });
      saveStore();
      res.json({ success: true, revokedCount: count });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/account/notification-prefs", requireAuth, (req, res, next) => {
    try {
      const schema = z.object({
        inApp: z.boolean().optional(),
        whatsapp: z.boolean().optional(),
        sms: z.boolean().optional(),
        consentGiven: z.boolean().optional(),
        quietHoursStart: z.string().optional(),
        quietHoursEnd: z.string().optional(),
        modulePreferences: z
          .object({
            requests: z.boolean().optional(),
            matching: z.boolean().optional(),
            interviews: z.boolean().optional(),
            procedures: z.boolean().optional(),
            finance: z.boolean().optional(),
            reports: z.boolean().optional(),
          })
          .optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("تفضيلات الإشعارات غير صالحة");
      const currentPrefs = req.auth!.user.notificationPrefs;
      const mergedModulePrefs = parsed.data.modulePreferences
        ? { ...(currentPrefs.modulePreferences || {}), ...parsed.data.modulePreferences }
        : currentPrefs.modulePreferences;
      req.auth!.user.notificationPrefs = {
        ...currentPrefs,
        ...parsed.data,
        ...(mergedModulePrefs ? { modulePreferences: mergedModulePrefs } : {}),
      };
      // If consent withdrawn, immediately disable external channels
      if (parsed.data.consentGiven === false) {
        req.auth!.user.notificationPrefs.whatsapp = false;
        req.auth!.user.notificationPrefs.sms = false;
      }
      saveStore();
      res.json({ notificationPrefs: req.auth!.user.notificationPrefs });
    } catch (err) {
      next(err);
    }
  });

  router.post("/account/notifications/test", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["settings:notifications:manage", "notifications:settings:manage", "office:manage"]);
      const store = getStore();
      createNotification({
        userIds: [req.auth!.userId],
        titleAr: "إشعار تجريبي — جاهزية التنبيهات",
        titleEn: "Test Notification — Alert Channel Verified",
        bodyAr: "تم التحقق بنجاح من استلام التنبيهات داخل النظام والصوت التفاعلي في حسابك.",
        bodyEn: "In-app alert banner and audio chime verification succeeded for your account.",
        priority: "MEDIUM",
        category: "SYSTEM_TEST",
        linkedSection: "settings",
        isSystemSmartAlert: true,
      });
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "TEST_NOTIFICATION_SENT",
        entityName: "User",
        entityId: req.auth!.userId,
        ipAddress: getClientIp(req),
      });
      saveStore();
      const unreadNotifications = store.notifications.filter(
        (n) => n.userId === req.auth!.userId && !n.isRead
      ).length;
      res.json({ success: true, unreadNotifications });
    } catch (err) {
      next(err);
    }
  });

  router.post("/account/close-request", requireAuth, (req, res, next) => {
    try {
      if (req.auth!.isOwner) {
        throw new AuthorizationError("لا يمكن إغلاق حساب المالك (Last-Owner Invariant). يجب نقل الملكية أولاً.");
      }
      const schema = z.object({
        reason: z.string().trim().max(500).optional(),
        currentPassword: z.string().min(1),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("يرجى تأكيد كلمة المرور الحالية لتقديم طلب الإغلاق");
      if (!req.auth!.user.passwordHash || !verifyPasswordSync(parsed.data.currentPassword, req.auth!.user.passwordHash)) {
        throw new AuthenticationError("كلمة المرور الحالية غير صحيحة");
      }

      const store = getStore();
      // FIXED BUG: Prevent duplicate pending closure requests
      if (store.closureRequests.some((c) => c.requestedById === req.auth!.userId && c.status === "PENDING_REVIEW")) {
        throw new ValidationError("يوجد لديك طلب إغلاق حساب قيد المراجعة بالفعل");
      }

      const coolingOffEnds = new Date(Date.now() + 7 * 86400_000).toISOString();
      const item = {
        id: crypto.randomUUID(),
        requestedById: req.auth!.userId,
        requestedByName: req.auth!.user.fullName,
        reason: parsed.data.reason || null,
        status: "PENDING_REVIEW" as const,
        coolingOffEnds,
        createdAt: new Date().toISOString(),
      };
      store.closureRequests.unshift(item);
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "ACCOUNT_CLOSURE_REQUESTED",
        entityName: "AccountClosureRequest",
        entityId: item.id,
        ipAddress: getClientIp(req),
      });
      saveStore();
      res.status(201).json({ request: item });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // Office Manager / Owner 2FA OTP Security Settings
  // -------------------------------------------------------------------------
  const canManageOfficeSecurityOtp = (req: Request): boolean => {
    if (!req.auth) return false;
    return req.auth.isOwner || req.auth.roles.includes("General Manager");
  };

  router.get("/office/security-otp", requireAuth, (req, res, next) => {
    try {
      if (!canManageOfficeSecurityOtp(req)) {
        throw new AuthorizationError("إدارة التحقق الثنائي للمدير محصورة بمالك المكتب أو المدير العام فقط.");
      }
      const store = getStore();
      const settings = getOfficeSecurityOtpSettings(store);
      const capabilities = getGatewayCapabilities(store);
      const owner = store.users.find((u) => u.id === store.office.ownerId && !u.deletedAt);
      const currentUser = store.users.find((u) => u.id === req.auth!.userId && !u.deletedAt);
      const targetUser = owner || currentUser;

      const emailTarget = targetUser ? resolveUserEmailTarget(targetUser, store) : null;
      const waTarget = targetUser ? resolveUserWhatsappTarget(targetUser, store, true) : null;

      res.json({
        settings,
        capabilities,
        ownerEmailMasked: maskEmailAddress(emailTarget),
        ownerWhatsappMasked: maskPhoneNumber(waTarget),
        currentUserEmailMasked: currentUser ? maskEmailAddress(resolveUserEmailTarget(currentUser, store)) : null,
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/office/security-otp", requireAuth, async (req, res, next) => {
    try {
      if (!canManageOfficeSecurityOtp(req)) {
        throw new AuthorizationError("تعديل إعدادات التحقق الثنائي للمدير محصور بمالك المكتب أو المدير العام فقط.");
      }
      const schema = z.object({
        managerOtpEnabled: z.boolean().optional(),
        defaultChannel: z.enum(["EMAIL", "WHATSAPP"]).optional(),
        approvedWhatsappNumber: z.union([z.string().trim().max(40), z.null()]).optional(),
        otpTtlMinutes: z.number().int().min(5).max(10).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("بيانات إعدادات التحقق الثنائي غير صالحة");
      }

      const store = getStore();
      const current = getOfficeSecurityOtpSettings(store);

      let nextWaNumber = current.approvedWhatsappNumber;
      if (parsed.data.approvedWhatsappNumber !== undefined) {
        const raw = (parsed.data.approvedWhatsappNumber || "").trim();
        if (!raw) {
          nextWaNumber = null;
        } else {
          const e164 = normalizeToE164(raw);
          if (!e164) {
            throw new ValidationError("رقم الواتساب المعتمد غير صالح. يرجى إدخال رقم دولي مثل +9665xxxxxxxx أو 05xxxxxxxx");
          }
          nextWaNumber = e164;
        }
      }

      const nowIso = new Date().toISOString();
      const updatedSettings = {
        managerOtpEnabled:
          parsed.data.managerOtpEnabled !== undefined
            ? parsed.data.managerOtpEnabled
            : current.managerOtpEnabled,
        defaultChannel: parsed.data.defaultChannel || current.defaultChannel,
        approvedWhatsappNumber: nextWaNumber,
        otpTtlMinutes:
          parsed.data.otpTtlMinutes !== undefined
            ? Math.max(5, Math.min(10, parsed.data.otpTtlMinutes))
            : current.otpTtlMinutes,
        updatedAt: nowIso,
        updatedByName: req.auth!.user.fullName,
      };

      store.office.settings = {
        ...store.office.settings,
        securityOtp: updatedSettings,
      };
      store.office.updatedAt = nowIso;

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "OFFICE_SECURITY_OTP_UPDATED",
        entityName: "OfficeProfile",
        entityId: store.office.id,
        ipAddress: getClientIp(req),
        oldValues: {
          managerOtpEnabled: current.managerOtpEnabled,
          defaultChannel: current.defaultChannel,
          hasApprovedWhatsapp: Boolean(current.approvedWhatsappNumber),
          otpTtlMinutes: current.otpTtlMinutes,
        },
        newValues: {
          managerOtpEnabled: updatedSettings.managerOtpEnabled,
          defaultChannel: updatedSettings.defaultChannel,
          hasApprovedWhatsapp: Boolean(updatedSettings.approvedWhatsappNumber),
          otpTtlMinutes: updatedSettings.otpTtlMinutes,
        },
      });
      await saveStoreAndFlush();

      res.json({
        success: true,
        settings: updatedSettings,
        capabilities: getGatewayCapabilities(store),
        office: store.office,
      });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
}
