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
import {
  appendAuditLog,
  createDefaultNotificationSettings,
  findSessionByTokenHash,
  getStore,
  isOfficeInitialized,
  readDocumentBuffer,
  registerSessionInIndex,
  restoreStoreState,
  sanitizeCandidate,
  saveStore,
  scheduleDebouncedSave,
  toPublicUser,
  type DatabaseState,
  type InternalUser,
} from "../store.ts";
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
  findDuplicateCandidate,
  EXTERNAL_ANY_VIEW_PERMS,
  FINANCE_ANY_VIEW_PERMS,
  isProcedureInCountryScope,
  readOptionalDeleteReason,
  moveToRecycleBin,
} from "../helpers/domainHelpers.ts";

export function registerDocumentRoutes(router: express.Router): void {
  // -------------------------------------------------------------------------
  router.post("/documents/upload", requireAuth, (req, res, next) => {
    try {
      const schema = z.object({
        entityType: z.enum(["CANDIDATE", "PROCEDURE_HANDOVER", "FINANCE", "CUSTOMER", "REQUEST"]),
        entityId: z.string().min(1),
        docType: z.enum([
          "CV",
          "PASSPORT",
          "PHOTO",
          "MEDICAL",
          "EXPERIENCE_CERT",
          "DRIVING_LICENSE",
          "POLICE_CLEARANCE",
          "PORTFOLIO",
          "VIDEO",
          "HANDOVER_MINUTES",
          "PAYMENT_PROOF",
          "REQUEST_FILE",
          "OTHER",
        ]),
        category: z
          .enum(["MUSANED_CONTRACT", "DELEGATION", "VISA", "HANDOVER_MINUTES", "REQUEST_FILE", "OTHER"])
          .nullable()
          .optional(),
        fileName: z.string().trim().min(2).max(160),
        mimeType: z.string().trim().min(3),
        contentBase64: z.string().min(4),
        driveFileId: z.string().trim().max(200).nullable().optional(),
        driveWebViewLink: z.string().trim().max(500).nullable().optional(),
        driveAccountEmail: z.string().trim().max(200).nullable().optional(),
        verificationStatus: z
          .enum(["verified", "pending_ai_verification", "rejected"])
          .nullable()
          .optional(),
        verificationReasonAr: z.string().trim().max(500).nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات المستند غير صالحة");

      if (parsed.data.entityType === "CANDIDATE") {
        assertPerm(req.auth!, ["candidates:manage"]);
      }
      if (parsed.data.entityType === "PROCEDURE_HANDOVER") assertPerm(req.auth!, ["external:procedures:manage"]);
      if (parsed.data.entityType === "CUSTOMER") assertPerm(req.auth!, ["customers:manage"]);
      if (parsed.data.entityType === "REQUEST") assertPerm(req.auth!, ["requests:manage"]);
      if (parsed.data.entityType === "FINANCE") assertPerm(req.auth!, ["requests:manage", "office:manage"]);

      const safeMime = resolveSafeMimeType(parsed.data.fileName);
      if (!safeMime) {
        throw new ValidationError("نوع الملف غير مسموح به أمنياً");
      }
      if (parsed.data.docType === "VIDEO") {
        const lowerName = parsed.data.fileName.toLowerCase();
        const isVideoMime = parsed.data.mimeType.toLowerCase().startsWith("video/");
        const isVideoExt = [".mp4", ".webm", ".mov"].some((ext) => lowerName.endsWith(ext));
        if (!isVideoMime || !isVideoExt) {
          throw new ValidationError("يرجى رفع ملف فيديو صالح فقط (MP4 / WebM / MOV)");
        }
      }
      const safeDriveLink = sanitizeSafeHttpsUrl(parsed.data.driveWebViewLink);
      const cleanBase64 = parsed.data.contentBase64.replace(/^data:[^;]+;base64,/i, "").trim();
      const buf = Buffer.from(cleanBase64, "base64");
      if (buf.length === 0 || buf.length > 5 * 1024 * 1024) {
        throw new ValidationError("حجم الملف يتجاوز الحد الأقصى المسموح (5MB)");
      }
      const contentSha256 = crypto.createHash("sha256").update(buf).digest("hex");

      const store = getStore();
      if (parsed.data.entityType === "CANDIDATE") {
        const targetCand = store.candidates.find((c) => c.id === parsed.data.entityId);
        if (targetCand && !isCandidateInCountryScope(targetCand, req.auth!)) {
          throw new AuthorizationError("هذا المرشح خارج النطاق الجغرافي المصرح لحسابك");
        }
      }
      if (parsed.data.entityType === "REQUEST") {
        const targetReq = store.requests.find((r) => r.id === parsed.data.entityId);
        if (!targetReq) throw new NotFoundError("طلب الاستقدام");
        if (!isRequestInCountryScope(targetReq, req.auth!)) {
          throw new AuthorizationError("هذا الطلب خارج النطاق الجغرافي المصرح لحسابك");
        }
      }
      if (parsed.data.entityType === "CANDIDATE" && parsed.data.docType === "CV") {
        const dup = findDuplicateCandidate(store, { contentSha256 });
        if (dup) {
          throw new ConcurrencyConflictError(
            `تم منع الرفع لتكرار ملف السيرة الذاتية: ${dup.reasonAr}`
          );
        }
      }

      const now = new Date().toISOString();
      const doc: ProtectedDocument = {
        id: crypto.randomUUID(),
        entityType: parsed.data.entityType,
        entityId: parsed.data.entityId,
        docType: parsed.data.docType,
        category: (parsed.data.category as RequestDocumentCategory | undefined) || null,
        fileName: parsed.data.fileName.replace(/[^\w.\-\u0600-\u06FF ]/g, "_"),
        mimeType: safeMime,
        sizeBytes: buf.length,
        contentSha256,
        driveFileId: parsed.data.driveFileId || null,
        driveWebViewLink: safeDriveLink,
        driveArchivedAt: parsed.data.driveFileId ? now : null,
        driveAccountEmail: parsed.data.driveAccountEmail || null,
        verificationStatus: parsed.data.verificationStatus || "verified",
        verificationReasonAr: parsed.data.verificationReasonAr || null,
        uploadedByUserId: req.auth!.userId,
        createdAt: now,
      };
      store.documents.unshift({ ...doc, contentBase64: parsed.data.contentBase64 });
      if (parsed.data.entityType === "CANDIDATE") {
        const cand = store.candidates.find((c) => c.id === parsed.data.entityId);
        if (cand) cand.documentIds.push(doc.id);
      }
      store.documentAccessLogs.unshift({
        id: crypto.randomUUID(),
        documentId: doc.id,
        userId: req.auth!.userId,
        userName: req.auth!.user.fullName,
        action: "UPLOAD",
        ipAddress: getClientIp(req),
        createdAt: now,
      });
      saveStore();
      res.status(201).json({ document: doc });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/documents/:id/drive-archive", requireAuth, (req, res, next) => {
    try {
      const schema = z.object({
        driveFileId: z.string().trim().min(2).max(200),
        driveWebViewLink: z.string().trim().url().max(500),
        driveAccountEmail: z.string().trim().email().max(200).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات أرشفة Google Drive غير صالحة");
      const safeDriveLink = sanitizeSafeHttpsUrl(parsed.data.driveWebViewLink);
      if (!safeDriveLink) throw new ValidationError("رابط أرشفة Google Drive يجب أن يستخدم بروتوكول https://");

      const store = getStore();
      const doc = store.documents.find((d) => d.id === req.params.id);
      if (!doc) throw new NotFoundError("المستند");

      if (doc.entityType === "CANDIDATE") {
        assertPerm(req.auth!, ["candidates:manage"]);
        const targetCand = store.candidates.find((c) => c.id === doc.entityId);
        if (targetCand && !isCandidateInCountryScope(targetCand, req.auth!)) {
          throw new AuthorizationError("هذا المستند خارج النطاق الجغرافي المصرح لحسابك");
        }
      } else if (doc.entityType === "PROCEDURE_HANDOVER") {
        assertPerm(req.auth!, ["external:procedures:manage", "external:attachments:manage"]);
        const targetProc = store.procedures.find((p) => p.id === doc.entityId);
        if (targetProc && !isProcedureInCountryScope(targetProc, store, req.auth!)) {
          throw new AuthorizationError("هذا المستند خارج النطاق الجغرافي المصرح لحسابك");
        }
      } else if (doc.entityType === "CUSTOMER") {
        assertPerm(req.auth!, ["customers:manage"]);
      } else if (doc.entityType === "REQUEST") {
        assertPerm(req.auth!, ["requests:manage"]);
        const targetReq = store.requests.find((r) => r.id === doc.entityId);
        if (targetReq && !isRequestInCountryScope(targetReq, req.auth!)) {
          throw new AuthorizationError("هذا المستند خارج النطاق الجغرافي المصرح لحسابك");
        }
      } else if (doc.entityType === "FINANCE") {
        assertPerm(req.auth!, ["finance:attachments:manage", "finance:settings:manage", "office:manage"]);
      } else {
        const canArchive =
          doc.uploadedByUserId === req.auth!.userId ||
          hasAnyPermission(req.auth!, ["office:manage"]);
        if (!canArchive) throw new AuthorizationError("غير مصرح لك بتحديث أرشفة هذا المستند");
      }

      doc.driveFileId = parsed.data.driveFileId;
      doc.driveWebViewLink = safeDriveLink;
      doc.driveAccountEmail = parsed.data.driveAccountEmail || null;
      doc.driveArchivedAt = new Date().toISOString();

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "DOCUMENT_ARCHIVED_TO_GOOGLE_DRIVE",
        entityName: "ProtectedDocument",
        entityId: doc.id,
        ipAddress: getClientIp(req),
        newValues: { driveFileId: doc.driveFileId, account: doc.driveAccountEmail },
      });
      saveStore();
      const { contentBase64: _c, ...meta } = doc;
      res.json({ document: meta });
    } catch (err) {
      next(err);
    }
  });

  router.get("/documents/:id/download", requireAuth, (req, res, next) => {
    try {
      const store = getStore();
      const doc = store.documents.find((d) => d.id === req.params.id);
      if (!doc) throw new NotFoundError("المستند");

      // Record-level authorization including country scope for Candidates
      if (doc.entityType === "CANDIDATE") {
        assertPerm(req.auth!, ["candidates:view", "candidates:manage"]);
        const targetCand = store.candidates.find((c) => c.id === doc.entityId);
        if (targetCand && !isCandidateInCountryScope(targetCand, req.auth!)) {
          throw new AuthorizationError("هذا المستند خارج النطاق الجغرافي المصرح لحسابك");
        }
      }
      if (doc.entityType === "PROCEDURE_HANDOVER") {
        assertPerm(req.auth!, EXTERNAL_ANY_VIEW_PERMS);
        const targetProc = store.procedures.find((p) => p.id === doc.entityId);
        if (targetProc && !isProcedureInCountryScope(targetProc, store, req.auth!)) {
          throw new AuthorizationError("هذا المستند خارج النطاق الجغرافي المصرح لحسابك");
        }
      }
      if (doc.entityType === "CUSTOMER") assertPerm(req.auth!, ["customers:view", "customers:manage"]);
      if (doc.entityType === "REQUEST") {
        assertPerm(req.auth!, ["requests:view", "requests:manage"]);
        const targetReq = store.requests.find((r) => r.id === doc.entityId);
        if (targetReq && !isRequestInCountryScope(targetReq, req.auth!)) {
          throw new AuthorizationError("هذا المستند خارج النطاق الجغرافي المصرح لحسابك");
        }
      }
      if (doc.entityType === "FINANCE") {
        assertPerm(req.auth!, FINANCE_ANY_VIEW_PERMS);
        if (getEffectiveFieldMasking(req.auth!).hideFinancialAmounts) {
          throw new AuthorizationError("حسابك خاضع لحجب البيانات المالية — لا يمكن تحميل المرفقات المالية");
        }
      }
      if (doc.entityType === "SUPPORT_TICKET") {
        assertPerm(req.auth!, [
          "support:view",
          "support:tickets:create",
          "support:create",
          "support:reply",
          "support:assign",
          "support:close",
          "office:manage",
        ]);
      }

      const isInlinePreview = req.query.inline === "1" || req.query.inline === "true";

      store.documentAccessLogs.unshift({
        id: crypto.randomUUID(),
        documentId: doc.id,
        userId: req.auth!.userId,
        userName: req.auth!.user.fullName,
        action: isInlinePreview ? "VIEW" : "DOWNLOAD",
        ipAddress: getClientIp(req),
        createdAt: new Date().toISOString(),
      });
      scheduleDebouncedSave();

      const buf = readDocumentBuffer(doc);
      if (!buf || buf.length === 0) {
        throw new NotFoundError("محتوى الملف غير متوفر في الخزنة");
      }

      // Smart magic-byte MIME detection so valid images (e.g. JPEG saved with .png name) serve cleanly
      const detectMagicMime = (b: Buffer): string | null => {
        if (b.length >= 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) {
          return "application/pdf";
        }
        if (b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
          return "image/png";
        }
        if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
          return "image/jpeg";
        }
        if (
          b.length >= 12 &&
          b.subarray(0, 4).toString("ascii") === "RIFF" &&
          b.subarray(8, 12).toString("ascii") === "WEBP"
        ) {
          return "image/webp";
        }
        return null;
      };

      const detectedMime = detectMagicMime(buf);
      const safeMime = detectedMime || resolveSafeMimeType(doc.fileName) || "application/octet-stream";
      const safeAsciiName = doc.fileName.replace(/[^\w.\-]/g, "_") || "document";
      res.setHeader("Content-Type", safeMime);
      res.setHeader("Content-Length", String(buf.length));
      res.setHeader("Content-Security-Policy", "sandbox");
      res.setHeader(
        "Content-Disposition",
        `${isInlinePreview ? "inline" : "attachment"}; filename="${safeAsciiName}"; filename*=UTF-8''${encodeURIComponent(doc.fileName)}`
      );
      res.end(buf);
    } catch (err) {
      next(err);
    }
  });

  router.delete("/documents/:id", requireAuth, (req, res, next) => {
    try {
      const store = getStore();
      const idx = store.documents.findIndex((d) => d.id === req.params.id);
      if (idx === -1) throw new NotFoundError("المستند");
      const doc = store.documents[idx];

      if (doc.entityType === "REQUEST") {
        assertPerm(req.auth!, ["requests:manage"]);
        const targetReq = store.requests.find((r) => r.id === doc.entityId);
        if (targetReq && !isRequestInCountryScope(targetReq, req.auth!)) {
          throw new AuthorizationError("هذا المستند خارج النطاق الجغرافي المصرح لحسابك");
        }
      } else if (doc.entityType === "CANDIDATE") {
        assertPerm(req.auth!, ["candidates:manage"]);
        const targetCand = store.candidates.find((c) => c.id === doc.entityId);
        if (targetCand && !isCandidateInCountryScope(targetCand, req.auth!)) {
          throw new AuthorizationError("هذا المستند خارج النطاق الجغرافي المصرح لحسابك");
        }
      } else if (doc.entityType === "CUSTOMER") {
        assertPerm(req.auth!, ["customers:manage"]);
      } else if (doc.entityType === "PROCEDURE_HANDOVER") {
        assertPerm(req.auth!, ["external:attachments:manage", "external:procedures:manage"]);
        const targetProc = store.procedures.find((p) => p.id === doc.entityId);
        if (targetProc && !isProcedureInCountryScope(targetProc, store, req.auth!)) {
          throw new AuthorizationError("هذا المستند خارج النطاق الجغرافي المصرح لحسابك");
        }
        if (
          targetProc &&
          targetProc.stage === "HANDED_OVER" &&
          targetProc.handover?.handoverProofDocumentId === doc.id
        ) {
          throw new ValidationError("لا يمكن حذف محضر التسليم الرسمي لملف مكتمل التوظيف");
        }
      } else if (doc.entityType === "FINANCE") {
        assertPerm(req.auth!, ["finance:attachments:manage", "office:manage"]);
      } else if (doc.entityType === "SUPPORT_TICKET") {
        const canDelSupDoc =
          doc.uploadedByUserId === req.auth!.userId ||
          hasAnyPermission(req.auth!, ["support:close", "support:assign", "office:manage"]);
        if (!canDelSupDoc) {
          throw new AuthorizationError("غير مصرح لك بحذف مرفق تذكرة الدعم");
        }
      } else {
        assertPerm(req.auth!, ["office:manage"]);
      }

      store.documents.splice(idx, 1);
      if (doc.entityType === "CANDIDATE") {
        const cand = store.candidates.find((c) => c.id === doc.entityId);
        if (cand) {
          cand.documentIds = cand.documentIds.filter((id) => id !== doc.id);
        }
      }
      const deletionReason = readOptionalDeleteReason(req);
      const binItem = moveToRecycleBin(store, {
        entityType: "DOCUMENT",
        entityId: doc.id,
        displayTitle: doc.fileName,
        displaySubtitle: `${doc.entityType} · ${doc.docType}`,
        deletionReason: deletionReason || "حذف مستند من الأرشيف المحمي",
        deletedByUserId: req.auth!.userId,
        deletedByName: req.auth!.user.fullName,
        payload: doc as unknown as Record<string, unknown>,
      });
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "DOCUMENT_SOFT_DELETED",
        entityName: "ProtectedDocument",
        entityId: doc.id,
        ipAddress: getClientIp(req),
        oldValues: { fileName: doc.fileName, entityType: doc.entityType, entityId: doc.entityId, category: doc.category || null },
      });
      saveStore();
      res.json({ success: true, recycleBinItem: binItem });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
}
