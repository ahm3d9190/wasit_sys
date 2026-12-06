import express from "express";
import crypto from "crypto";
import { z } from "zod";
import { registerProcedureAttachmentRoutes } from "./proceduresAttachments.routes.ts";
import { registerProcedureMusanedRoutes } from "./proceduresMusaned.routes.ts";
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
  allocateNextCodeNumber,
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
  PROCEDURE_STAGE_AR,
  createNotification,
  notifyProcedureStageChange,
  EXTERNAL_ANY_VIEW_PERMS,
  getExternalProcedureSettings,
  canManageExternalSettings,
  canManageExternalTemplates,
  isProcedureInCountryScope,
  getProcedureStageEnteredAt,
  computeProcedureSlaMetrics,
  computeDelegateScorecard,
  syncOfficeDelayAlerts,
  getRequestManagerUserIds,
  readOptionalDeleteReason,
  recordEntityActivity,
  moveToRecycleBin,
  enqueueOutbox,
} from "../helpers/domainHelpers.ts";

const SEQUENTIAL_STAGE_ORDER: ExternalProcedureStage[] = [
  "GOV_AUTH_PENDING",
  "MEDICAL_CHECK",
  "VISA_ISSUED",
  "TICKET_BOOKED",
  "TRAVELLED",
  "ARRIVED_PENDING_HANDOVER",
];

export function registerProcedureRoutes(router: express.Router): void {
  registerProcedureAttachmentRoutes(router);
  registerProcedureMusanedRoutes(router);
  // -------------------------------------------------------------------------
  router.get("/procedures/settings", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, EXTERNAL_ANY_VIEW_PERMS);
      const store = getStore();
      res.json({
        settings: getExternalProcedureSettings(store),
        canManageSettings: canManageExternalSettings(req.auth!),
        canManageTemplates: canManageExternalTemplates(req.auth!),
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/procedures/settings", requireAuth, (req, res, next) => {
    try {
      const canSettings = canManageExternalSettings(req.auth!);
      const canTemplates = canManageExternalTemplates(req.auth!);
      if (!canSettings && !canTemplates) {
        throw new AuthorizationError("تعديل إعدادات المتابعة والقوالب مقتصر على المالك ومدير المكتب والمشرف المخوّل");
      }

      const schema = z.object({
        features: z
          .object({
            slaRadarEnabled: z.boolean().optional(),
            smartPingEscalationEnabled: z.boolean().optional(),
            stageProofAttachmentsEnabled: z.boolean().optional(),
            clientRescueFlowEnabled: z.boolean().optional(),
            delegateScorecardEnabled: z.boolean().optional(),
            smartDelayAlertsEnabled: z.boolean().optional(),
          })
          .optional(),
        slaDays: z
          .object({
            INITIATED: z.number().int().min(1).max(90).optional(),
            GOV_AUTH_PENDING: z.number().int().min(1).max(90).optional(),
            MEDICAL_CHECK: z.number().int().min(1).max(90).optional(),
            VISA_ISSUED: z.number().int().min(1).max(90).optional(),
            TICKET_BOOKED: z.number().int().min(1).max(90).optional(),
            TRAVELLED: z.number().int().min(1).max(90).optional(),
            ARRIVED_PENDING_HANDOVER: z.number().int().min(1).max(90).optional(),
          })
          .optional(),
        templates: z
          .object({
            GOV_AUTH_PENDING: z.string().trim().min(5).max(1500).optional(),
            MEDICAL_CHECK: z.string().trim().min(5).max(1500).optional(),
            VISA_ISSUED: z.string().trim().min(5).max(1500).optional(),
            TICKET_BOOKED: z.string().trim().min(5).max(1500).optional(),
            TRAVELLED: z.string().trim().min(5).max(1500).optional(),
            ARRIVED_PENDING_HANDOVER: z.string().trim().min(5).max(1500).optional(),
            CLIENT_RESCUE_APOLOGY: z.string().trim().min(5).max(1500).optional(),
            CANDIDATE_DIRECT_CHECK: z.string().trim().min(5).max(1500).optional(),
          })
          .optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("قيم إعدادات الإجراءات الخارجية أو القوالب غير صالحة");
      }

      // If user only has template permission (not full settings), forbid mutating features/slaDays
      if (!canSettings && (parsed.data.features || parsed.data.slaDays)) {
        throw new AuthorizationError("تعديل المفاتيح ومدد SLA يتطلب صلاحية إدارة إعدادات الإجراءات الخارجية");
      }

      if (parsed.data.templates) {
        for (const tpl of Object.values(parsed.data.templates)) {
          if (typeof tpl === "string") assertSafeNotificationPayload(tpl);
        }
      }

      const store = getStore();
      const prev = getExternalProcedureSettings(store);
      const nextSettings: ExternalProcedureSettings = {
        features: {
          ...prev.features,
          ...(parsed.data.features || {}),
        },
        slaDays: {
          ...prev.slaDays,
          ...(parsed.data.slaDays || {}),
        },
        templates: {
          ...prev.templates,
          ...(parsed.data.templates || {}),
        },
      };

      store.office.settings.externalProcedureSettings = nextSettings;
      store.office.updatedAt = new Date().toISOString();

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "EXTERNAL_PROCEDURE_SETTINGS_UPDATED",
        entityName: "OfficeProfile",
        entityId: store.office.id,
        ipAddress: getClientIp(req),
        oldValues: prev as unknown as Record<string, unknown>,
        newValues: nextSettings as unknown as Record<string, unknown>,
      });
      saveStore();

      res.json({ settings: nextSettings });
    } catch (err) {
      next(err);
    }
  });

  router.get("/procedures", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, EXTERNAL_ANY_VIEW_PERMS);
      const store = getStore();
      const settings = getExternalProcedureSettings(store);

      // Sync configurable SLA delay & 24h delegate no-response smart alerts
      const alertSync = syncOfficeDelayAlerts(store);
      if (alertSync.createdCount > 0) {
        saveStore();
      }

      const auth = req.auth!;
      const isExternalDelegate =
        !auth.isOwner &&
        (Boolean(auth.user.countryScopedAccess) || (auth.roles || []).includes("Representative"));
      const hideClientPhones = Boolean(auth.user.fieldMasking?.hideClientPhones) && !auth.isOwner;
      const hideFinancialAmounts = Boolean(auth.user.fieldMasking?.hideFinancialAmounts) && !auth.isOwner;
      const nowMs = Date.now();

      const scopedProcs = store.procedures.filter((p) => isProcedureInCountryScope(p, store, auth));

      // Cache delegate scorecards per delegateUserId
      const scorecardCache = new Map<string, ReturnType<typeof computeDelegateScorecard>>();
      const getScorecard = (repId: string) => {
        let sc = scorecardCache.get(repId);
        if (!sc) {
          sc = computeDelegateScorecard(store, repId, settings, nowMs);
          scorecardCache.set(repId, sc);
        }
        return sc;
      };

      let activeCount = 0;
      let overdueSlaCount = 0;
      let unresponsiveCount = 0;
      let awaitingHandoverCount = 0;
      let handedOverCount = 0;

      const procedures = scopedProcs.map((p) => {
        const cand = store.candidates.find((c) => c.id === p.candidateId);
        const cust = store.customers.find((c) => c.id === p.customerId);
        const reqObj = store.requests.find((r) => r.id === p.requestId);
        const rep = store.users.find((u) => u.id === p.representativeUserId);
        const sla = computeProcedureSlaMetrics(p, settings, nowMs);
        const delegateScorecard = getScorecard(p.representativeUserId);

        if (p.stage === "HANDED_OVER") {
          handedOverCount += 1;
        } else if (p.stage !== "CANCELLED" && p.stage !== "FILE_CANCELLED") {
          activeCount += 1;
          if (sla.slaStatus === "OVERDUE") overdueSlaCount += 1;
          if (sla.isUnresponsiveEscalated) unresponsiveCount += 1;
          if (p.stage === "ARRIVED_PENDING_HANDOVER") awaitingHandoverCount += 1;
        }

        const rawCustomerPhone = cust?.phone || null;
        const rawCandidatePhone = p.candidateWhatsappPhone || null;
        const rawDelegatePhone = p.delegateWhatsappPhone || rep?.phone || null;

        const attachments = store.documents
          .filter((d) => d.entityType === "PROCEDURE_HANDOVER" && d.entityId === p.id)
          .map((d) => {
            const uploader = store.users.find((u) => u.id === d.uploadedByUserId);
            return {
              id: d.id,
              docType: d.docType,
              category: d.category || d.docType,
              fileName: d.fileName,
              mimeType: d.mimeType,
              sizeBytes: d.sizeBytes,
              uploadedByUserId: d.uploadedByUserId,
              uploadedByName: uploader?.fullName || "-",
              createdAt: d.createdAt,
              isHandoverPrimary: p.handover?.handoverProofDocumentId === d.id,
            };
          });

        const enrichedTimeline = p.timeline.map((entry, index) => {
          const actor = store.users.find((u) => u.id === entry.actorUserId);
          const editor = entry.editedByUserId
            ? store.users.find((u) => u.id === entry.editedByUserId)
            : null;
          return {
            ...entry,
            index,
            actorName: actor?.fullName || "-",
            editedByName: editor?.fullName || null,
          };
        });

        return {
          ...p,
          candidateCode: cand?.code || "-",
          candidateName: cand?.fullName || "-",
          candidateNationality: cand?.nationality || "-",
          candidateProfession: cand?.profession || "-",
          candidateStatus: cand?.status || "-",
          candidateHasOperationalBlock: Boolean(cand?.hasOperationalBlock),
          customerName: cust ? (cust.companyName || cust.fullName) : "-",
          customerIdentifier: isExternalDelegate ? "" : (cust?.nationalIdOrIqama || cust?.crNumber || ""),
          customerHijriDobOrIqamaExpiry: isExternalDelegate ? null : (cust?.hijriDobOrIqamaExpiry || null),
          customerPhone: hideClientPhones ? maskPhoneValue(rawCustomerPhone) : rawCustomerPhone,
          customerPhoneRaw: hideClientPhones ? null : rawCustomerPhone,
          customerConsentNotifications: Boolean(cust?.consentNotifications),
          candidateWhatsappPhone: hideClientPhones
            ? maskPhoneValue(rawCandidatePhone)
            : rawCandidatePhone,
          candidateWhatsappPhoneRaw: hideClientPhones ? null : rawCandidatePhone,
          delegateWhatsappPhone: rawDelegatePhone,
          requestCode: reqObj?.code || "-",
          representativeName: rep?.fullName || "-",
          representativePhone: rawDelegatePhone,
          sla,
          delegateScorecard,
          attachments,
          timeline: enrichedTimeline,
        };
      });

      const delegates = store.users
        .filter((u) => !u.deletedAt && u.status === "ACTIVE")
        .map((u) => {
          const pub = toPublicUser(u, store);
          return {
            id: u.id,
            fullName: u.fullName,
            phone: u.phone,
            roles: pub.roles,
            delegateCountry: pub.delegateCountry || null,
          };
        });

      const hasPerm = (perm: PermissionCode) =>
        auth.isOwner || auth.permissions.includes(perm);

      const rbac = {
        canView: hasPerm("external:view") || hasPerm("external:procedures:view") || hasPerm("external:procedures:manage"),
        canUpdateStage: hasPerm("external:stage:update") || hasPerm("external:procedures:manage"),
        canSendPing: hasPerm("external:ping:send") || hasPerm("external:procedures:manage"),
        canCompleteHandover: hasPerm("external:handover:complete") || hasPerm("external:procedures:manage"),
        canCancel: hasPerm("external:cancel") || hasPerm("external:procedures:manage"),
        canEditRecords: hasPerm("external:records:edit"),
        canManageAttachments: hasPerm("external:attachments:manage"),
        canManageTemplates: canManageExternalTemplates(auth),
        canManageSettings: canManageExternalSettings(auth),
        canVerifyMusaned:
          !isExternalDelegate &&
          (hasPerm("external:procedures:manage") ||
            hasPerm("external:records:edit") ||
            hasPerm("external:stage:update")),
        hideClientPhones,
        hideFinancialAmounts,
        countryScopedAccess: Boolean(auth.user.countryScopedAccess) && !auth.isOwner,
        delegateCountry: auth.user.delegateCountry || null,
      };

      res.json({
        procedures,
        settings,
        rbac,
        delegates,
        kpiCounts: {
          active: activeCount,
          overdueSla: overdueSlaCount,
          unresponsive: unresponsiveCount,
          awaitingHandover: awaitingHandoverCount,
          handedOver: handedOverCount,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/procedures/:id/stage", requireAuth, async (req, res, next) => {
    try {
      const schema = z.object({
        stage: z.enum([
          "GOV_AUTH_PENDING",
          "MEDICAL_CHECK",
          "MEDICAL_FAILED",
          "VISA_ISSUED",
          "TICKET_BOOKED",
          "TRAVELLED",
          "ARRIVED_PENDING_HANDOVER",
          "FILE_CANCELLED",
        ]),
        note: z.string().trim().min(3).max(2000),
        musanedContractNo: z.string().trim().max(120).optional(),
        musanedRequestNo: z.string().trim().max(120).optional(),
        visaNumber: z.string().trim().max(120).optional(),
        flightNumber: z.string().trim().max(80).optional(),
        arrivalDate: z.string().trim().max(80).optional(),
        arrivalProofVerified: z.boolean().optional(),
        medicalFeeSar: z.number().positive().max(50_000).optional(),
        cancellationReason: z
          .enum([
            "TRAVELED_OTHER_AGENCY",
            "CANDIDATE_WITHDREW",
            "MEDICAL_UNFIT",
            "CLIENT_CANCELLED",
            "OTHER",
          ])
          .optional(),
        proofFileName: z.string().trim().min(3).max(240).optional(),
        proofFileBase64: z.string().min(10).optional(),
        proofLabel: z.string().trim().max(120).optional(),
        skipPreviousStages: z.boolean().optional(),
        skipReason: z.string().trim().max(1000).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات تحديث مرحلة الإجراء الخارجي غير صالحة");

      if (parsed.data.stage === "FILE_CANCELLED") {
        assertPerm(req.auth!, ["external:cancel", "external:procedures:manage"]);
      } else {
        assertPerm(req.auth!, ["external:stage:update", "external:procedures:manage"]);
      }

      const store = getStore();
      const settings = getExternalProcedureSettings(store);
      const lookupProc = store.procedures.find((p) => p.id === req.params.id);
      if (!lookupProc) throw new NotFoundError("الإجراء الخارجي");
      if (!isProcedureInCountryScope(lookupProc, store, req.auth!)) {
        throw new AuthorizationError("هذا الإجراء الخارجي خارج النطاق الجغرافي المصرح لحسابك");
      }

      if (parsed.data.proofFileBase64 && parsed.data.proofFileName) {
        if (!settings.features.stageProofAttachmentsEnabled) {
          throw new ValidationError("ميزة رفع مرفقات إثبات المراحل معطّلة حالياً من إعدادات الإدارة");
        }
        const safeMime = resolveSafeMimeType(parsed.data.proofFileName);
        if (!safeMime) {
          throw new ValidationError("نوع ملف الإثبات غير مدعوم. يُسمح بملفات PDF والصور فقط.");
        }
        const sizeBytes = Buffer.from(parsed.data.proofFileBase64, "base64").length;
        if (sizeBytes > 8 * 1024 * 1024) {
          throw new ValidationError("حجم مرفق إثبات المرحلة يتجاوز الحد الأقصى (8 ميجابايت)");
        }
      }

      const locks: Array<{ entity: "RecruitmentRequest" | "RequestLineItem" | "Candidate" | "CandidateReservation" | "ExternalProcedure" | "Finance"; id: string }> = [
        { entity: "RecruitmentRequest", id: lookupProc.requestId },
        { entity: "RequestLineItem", id: lookupProc.lineItemId },
        { entity: "Candidate", id: lookupProc.candidateId },
        { entity: "CandidateReservation", id: lookupProc.reservationId },
        { entity: "ExternalProcedure", id: lookupProc.id },
      ];
      if (parsed.data.stage === "MEDICAL_FAILED" && parsed.data.medicalFeeSar) {
        locks.push({ entity: "Finance", id: lookupProc.requestId });
      }

      const result = await withOrderedLocks(locks, async () => {
        const proc = store.procedures.find((p) => p.id === req.params.id);
        if (!proc) throw new NotFoundError("الإجراء الخارجي");
        if (proc.stage === "HANDED_OVER" || proc.stage === "CANCELLED" || proc.stage === "FILE_CANCELLED") {
          throw new ValidationError("لا يمكن تعديل إجراء خارجي مكتمل أو ملغى");
        }
        const expectedUpdatedAt =
          req.headers["x-expected-updated-at"]?.toString().trim() ||
          (typeof req.body?.expectedUpdatedAt === "string" ? req.body.expectedUpdatedAt.trim() : "");
        if (expectedUpdatedAt && proc.updatedAt && proc.updatedAt !== expectedUpdatedAt) {
          throw new ConcurrencyConflictError(
            "تعارض مزامنة: تم تحديث مرحلة هذا الإجراء الخارجي على الخادم أثناء انقطاع الاتصال. يرجى مراجعة المرحلة الحالية قبل إعادة التطبيق."
          );
        }

        const oldStage = proc.stage;
        const now = new Date().toISOString();
        const cand = store.candidates.find((c) => c.id === proc.candidateId);
        const cust = store.customers.find((c) => c.id === proc.customerId);
        const reqObj = store.requests.find((r) => r.id === proc.requestId);

        // Strict Sequential Stage Gating across the 6 ordered stages
        const targetSeqIdx = SEQUENTIAL_STAGE_ORDER.indexOf(parsed.data.stage);
        const currentSeqIdx = SEQUENTIAL_STAGE_ORDER.indexOf(oldStage);
        if (targetSeqIdx > 0 && targetSeqIdx > currentSeqIdx + 1) {
          const skippedMap = proc.skippedStages || {};
          const missingPriorStages: ExternalProcedureStage[] = [];
          for (let i = Math.max(0, currentSeqIdx + 1); i < targetSeqIdx; i++) {
            const st = SEQUENTIAL_STAGE_ORDER[i];
            if (skippedMap[st]?.status !== "skipped_with_note") {
              missingPriorStages.push(st);
            }
          }
          if (missingPriorStages.length > 0) {
            const skipReason = (parsed.data.skipReason || "").trim();
            if (!parsed.data.skipPreviousStages || skipReason.length < 3) {
              throw new ValidationError(
                "لا يمكن تجاوز المرحلة السابقة قبل إكمالها أو تخطيها مع توثيق سبب التخطي"
              );
            }
            if (!proc.skippedStages) proc.skippedStages = {};
            for (const st of missingPriorStages) {
              proc.skippedStages[st] = {
                status: "skipped_with_note",
                skipReason,
                skippedByUserId: req.auth!.userId,
                skippedByName: req.auth!.user.fullName,
                skippedAt: now,
              };
              const stAr = PROCEDURE_STAGE_AR[st] || st;
              if (cand) {
                recordEntityActivity({
                  entityType: "candidate",
                  entityId: cand.id,
                  actionType: "STAGE_SKIPPED",
                  importance: "important",
                  summaryAr: `تم تخطي مرحلة «${stAr}» في الإجراء ${proc.code}`,
                  notes: skipReason,
                  actorId: req.auth!.userId,
                  actorName: req.auth!.user.fullName,
                });
              }
              if (cust) {
                recordEntityActivity({
                  entityType: "client",
                  entityId: cust.id,
                  actionType: "STAGE_SKIPPED",
                  importance: "important",
                  summaryAr: `تم تخطي مرحلة «${stAr}» للمرشح ${cand?.fullName || proc.code}`,
                  notes: skipReason,
                  actorId: req.auth!.userId,
                  actorName: req.auth!.user.fullName,
                });
              }
            }
          }
        }

        proc.stage = parsed.data.stage;
        if (oldStage !== parsed.data.stage) {
          proc.stageEnteredAt = now;
        }
        const stageAr = PROCEDURE_STAGE_AR[parsed.data.stage] || parsed.data.stage;
        if (cand) {
          recordEntityActivity({
            entityType: "candidate",
            entityId: cand.id,
            actionType: "PROCEDURE_STAGE_UPDATED",
            importance: "important",
            summaryAr: `تحديث مرحلة الإجراء ${proc.code} إلى «${stageAr}»`,
            notes: parsed.data.note,
            actorId: req.auth!.userId,
            actorName: req.auth!.user.fullName,
          });
        }
        if (cust) {
          recordEntityActivity({
            entityType: "client",
            entityId: cust.id,
            actionType: "PROCEDURE_STAGE_UPDATED",
            importance: "normal",
            summaryAr: `تحديث مرحلة إجراء المرشح ${cand?.fullName || proc.code} إلى «${stageAr}»`,
            notes: parsed.data.note,
            actorId: req.auth!.userId,
            actorName: req.auth!.user.fullName,
          });
        }
        if (proc.representativeUserId) {
          recordEntityActivity({
            entityType: "employee",
            entityId: proc.representativeUserId,
            actionType: "PROCEDURE_STAGE_UPDATED",
            importance: "normal",
            summaryAr: `تحديث الإجراء ${proc.code} إلى «${stageAr}»`,
            notes: parsed.data.note,
            actorId: req.auth!.userId,
            actorName: req.auth!.user.fullName,
          });
        }
        if (parsed.data.musanedContractNo) proc.musanedContractNo = parsed.data.musanedContractNo;
        const isDelegateActor =
          !req.auth!.isOwner &&
          (Boolean(req.auth!.user.countryScopedAccess) ||
            (req.auth!.roles || []).includes("Representative"));
        if (!isDelegateActor && parsed.data.musanedRequestNo !== undefined) {
          proc.musanedRequestNo = parsed.data.musanedRequestNo || null;
        }
        if (parsed.data.visaNumber) proc.visaNumber = parsed.data.visaNumber;
        if (parsed.data.flightNumber) proc.flightNumber = parsed.data.flightNumber;
        if (parsed.data.arrivalDate) proc.arrivalDate = parsed.data.arrivalDate;
        if (parsed.data.arrivalProofVerified !== undefined) proc.arrivalProofVerified = parsed.data.arrivalProofVerified;

        let uploadedProofDocId: string | null = null;
        if (parsed.data.proofFileBase64 && parsed.data.proofFileName) {
          const docId = crypto.randomUUID();
          const safeMime = resolveSafeMimeType(parsed.data.proofFileName) || "application/octet-stream";
          const sizeBytes = Buffer.from(parsed.data.proofFileBase64, "base64").length;
          store.documents.unshift({
            id: docId,
            entityType: "PROCEDURE_HANDOVER",
            entityId: proc.id,
            docType: parsed.data.stage === "MEDICAL_CHECK" || parsed.data.stage === "MEDICAL_FAILED" ? "MEDICAL" : "OTHER",
            category: parsed.data.proofLabel || parsed.data.stage,
            fileName: parsed.data.proofFileName,
            mimeType: safeMime,
            sizeBytes,
            uploadedByUserId: req.auth!.userId,
            contentBase64: parsed.data.proofFileBase64,
            createdAt: now,
          });
          store.documentAccessLogs.unshift({
            id: crypto.randomUUID(),
            documentId: docId,
            userId: req.auth!.userId,
            userName: req.auth!.user.fullName,
            action: "UPLOAD",
            ipAddress: getClientIp(req),
            createdAt: now,
          });
          uploadedProofDocId = docId;
        }

        let medicalExpenseId: string | null = null;
        let rescueInfo: {
          requestId: string;
          lineItemId: string;
          requestCode: string;
          customerName: string;
          customerPhoneRaw: string | null;
          candidateName: string;
          procedureCode: string;
          cancellationReason: ProcedureCancellationReason;
        } | null = null;

        if (parsed.data.stage === "MEDICAL_FAILED") {
          proc.medicalStatus = "FAILED";
          proc.medicalNotes = parsed.data.note;
          if (cand) {
            cand.medicalStatus = "UNFIT";
            cand.hasOperationalBlock = true;
            cand.operationalBlockReason = "فشل الفحص الطبي — يتطلب قرار استبدال يدوي (NOA-2)";
            cand.updatedAt = now;
          }
          if (parsed.data.medicalFeeSar && parsed.data.medicalFeeSar > 0) {
            const medRef = `MED-FAIL-${proc.code}`;
            const alreadyRecorded = store.expenses.some((e) => e.referenceNo === medRef);
            if (!alreadyRecorded) {
              const expSeq = await allocateNextCodeNumber("expense");
              const vchSeq = await allocateNextCodeNumber("voucher");
              const expId = crypto.randomUUID();
              const vchId = crypto.randomUUID();
              const desc = `خصم تكلفة فحص طبي غير لائق للملف ${proc.code} (${cand?.fullName || ""}) — ${parsed.data.note}`;
              store.vouchers.unshift({
                id: vchId,
                code: `PAY-2026-${vchSeq}`,
                type: "PAYMENT" as const,
                status: "APPROVED" as const,
                amountSar: parsed.data.medicalFeeSar,
                method: "CASH" as const,
                partyName: "الفحص الطبي / Medical Exam",
                description: desc,
                referenceNo: medRef,
                linkedEntityId: expId,
                issuedByUserId: req.auth!.userId,
                createdAt: now,
              });
              store.expenses.unshift({
                id: expId,
                code: `EXP-2026-${expSeq}`,
                requestId: proc.requestId,
                category: "رسوم فحص طبي",
                description: desc,
                amountSar: parsed.data.medicalFeeSar,
                method: "CASH" as const,
                referenceNo: medRef,
                paymentVoucherId: vchId,
                isReversal: false,
                recordedByUserId: req.auth!.userId,
                createdAt: now,
              });
              medicalExpenseId = expId;
            }
          }
        } else if (parsed.data.stage === "VISA_ISSUED") {
          proc.medicalStatus = "PASSED";
          if (cand && cand.medicalStatus === "PENDING") {
            cand.medicalStatus = "FIT";
            cand.updatedAt = now;
          }
        } else if (parsed.data.stage === "FILE_CANCELLED") {
          const cancelReason: ProcedureCancellationReason =
            parsed.data.cancellationReason || "OTHER";
          proc.cancellationReason = cancelReason;
          if (cancelReason === "TRAVELED_OTHER_AGENCY") {
            proc.otherAgencyIncident = true;
          }

          // Release active reservation & open slot back on the recruitment request
          const reservation = store.reservations.find((r) => r.id === proc.reservationId);
          if (reservation && reservation.status === "ACTIVE") {
            reservation.status = "CANCELLED_RELEASED";
            reservation.updatedAt = now;
            const offer = store.offers.find((o) => o.id === reservation.offerId);
            if (offer && offer.status === "ACCEPTED_BY_CUSTOMER") {
              offer.status = "CANCELLED_AFTER_ACCEPTANCE";
              offer.updatedAt = now;
            }
            const lineItem = reqObj?.lineItems.find((li) => li.id === proc.lineItemId);
            if (reqObj && lineItem && lineItem.quantities.ipq > 0) {
              const reasonPrefix =
                cancelReason === "TRAVELED_OTHER_AGENCY"
                  ? "سافرت / قُبلت عبر مكتب آخر"
                  : "إلغاء الملف أو المرشحة";
              applyCancellationReleaseToLineItem(
                lineItem,
                req.auth!.userId,
                `${reasonPrefix} (${cand?.fullName || proc.code}): ${parsed.data.note}`
              );
              reqObj.status = deriveRequestStatus(reqObj);
              reqObj.updatedAt = now;
            }
          }
          if (cand) {
            cand.status = "WITHDRAWN";
            if (cancelReason === "TRAVELED_OTHER_AGENCY") {
              cand.hasOperationalBlock = true;
              cand.operationalBlockReason = "سافرت / قُبلت عبر مكتب آخر — محظور إعادة ترشيحها";
            }
            cand.updatedAt = now;
          }

          const hidePhones = Boolean(req.auth!.user.fieldMasking?.hideClientPhones) && !req.auth!.isOwner;
          rescueInfo = {
            requestId: proc.requestId,
            lineItemId: proc.lineItemId,
            requestCode: reqObj?.code || "-",
            customerName: cust ? cust.companyName || cust.fullName : "-",
            customerPhoneRaw: hidePhones ? null : cust?.phone || null,
            candidateName: cand?.fullName || proc.code,
            procedureCode: proc.code,
            cancellationReason: cancelReason,
          };
        }

        proc.timeline.unshift({
          id: crypto.randomUUID(),
          stage: proc.stage,
          note:
            parsed.data.stage === "FILE_CANCELLED" &&
            parsed.data.cancellationReason === "TRAVELED_OTHER_AGENCY"
              ? `[سافرت / قُبلت عبر مكتب آخر] ${parsed.data.note}`
              : parsed.data.note,
          actorUserId: req.auth!.userId,
          timestamp: now,
          entryType: parsed.data.stage === "FILE_CANCELLED" ? "CANCELLATION" : "STAGE_UPDATE",
        });
        proc.updatedAt = now;

        if (proc.stage === "ARRIVED_PENDING_HANDOVER") {
          if (cust && cust.consentNotifications) {
            enqueueOutbox({
              channel: "SMS",
              phone: cust.phone,
              templateCode: "WORKER_ARRIVED",
              safePreview: `وصل العامل المرتبط بطلبكم (${proc.code}). يرجى التنسيق مع المندوب لإتمام محضر التسليم والاستلام.`,
              dedupeKey: `arrived-${proc.id}`,
            });
          }
          const rvObj = store.reservations.find((r) => r.id === proc.reservationId);
          const handoverRecipients = Array.from(
            new Set([
              proc.representativeUserId,
              ...(reqObj?.assignedUserId ? [reqObj.assignedUserId] : []),
              ...getRequestManagerUserIds(store, cand?.nationality || null),
            ])
          );
          createNotification({
            userIds: handoverRecipients,
            titleAr: `جاهز لمحضر التسليم (${proc.code}) — ${cand?.fullName || ""}`,
            titleEn: `Ready for Handover Minutes (${proc.code}) — ${cand?.fullName || ""}`,
            bodyAr: `وصل المرشح/ـة ${cand?.fullName || ""} (${rvObj?.code || proc.code}) للعميل ${
              cust ? cust.companyName || cust.fullName : "-"
            } وبانتظار توثيق محضر التسليم الرسمي.`,
            bodyEn: `Candidate ${cand?.fullName || ""} (${rvObj?.code || proc.code}) arrived and awaits signed handover minutes.`,
            priority: "HIGH",
            category: "HANDOVER_READY",
            linkedSection: "procedures",
            isSystemSmartAlert: true,
            sourceKey: `handover-ready:${proc.id}`,
            actionTarget: {
              section: "procedures",
              highlight: proc.code,
              reservationId: proc.reservationId,
            },
          });
        } else if (proc.stage === "MEDICAL_FAILED") {
          const rvObj = store.reservations.find((r) => r.id === proc.reservationId);
          const riskRecipients = Array.from(
            new Set([
              ...(reqObj?.assignedUserId ? [reqObj.assignedUserId] : []),
              ...getRequestManagerUserIds(store, cand?.nationality || null),
            ])
          );
          createNotification({
            userIds: riskRecipients,
            titleAr: `تنبيه فحص طبي غير لائق (${rvObj?.code || proc.code}) — يتطلب بديلاً`,
            titleEn: `Medical Exam Failed (${rvObj?.code || proc.code}) — Replacement Needed`,
            bodyAr: `تعذّرت اللياقة الطبية للمرشح/ـة ${cand?.fullName || ""} على الطلب ${
              reqObj?.code || ""
            }. يرجى مراجعة الحجز وتحرير الكمية لترشيح بديل فوري.`,
            bodyEn: `Candidate ${cand?.fullName || ""} failed medical exam for ${
              reqObj?.code || ""
            }. Review reservation and nominate a replacement.`,
            priority: "URGENT",
            category: "CANDIDATE_RISK",
            linkedSection: "matching",
            isSystemSmartAlert: true,
            sourceKey: `med-fail-alert:${proc.id}`,
            actionTarget: {
              section: "matching",
              tab: "reservations",
              highlight: rvObj?.code || proc.code,
              reservationId: proc.reservationId,
              requestId: proc.requestId,
              lineItemId: proc.lineItemId,
            },
          });
        } else if (proc.stage === "FILE_CANCELLED") {
          const isOtherAgency = parsed.data.cancellationReason === "TRAVELED_OTHER_AGENCY";
          const riskRecipients = Array.from(
            new Set([
              ...(reqObj?.assignedUserId ? [reqObj.assignedUserId] : []),
              ...getRequestManagerUserIds(store, cand?.nationality || null),
            ])
          );
          createNotification({
            userIds: riskRecipients,
            titleAr: isOtherAgency
              ? `عاجل: سافرت عبر مكتب آخر (${reqObj?.code || proc.code}) — إنقاذ طلب العميل`
              : `إلغاء ملف وتحرير كمية للطلب (${reqObj?.code || proc.code})`,
            titleEn: isOtherAgency
              ? `Urgent: Traveled via Other Agency (${reqObj?.code || proc.code}) — Client Rescue`
              : `File Cancelled & Slot Released (${reqObj?.code || proc.code})`,
            bodyAr: isOtherAgency
              ? `المرشحة ${cand?.fullName || ""} سافرت/قُبلت عبر مكتب آخر. تم حظرها تلقائياً وتحرير المقعد على الطلب ${
                  reqObj?.code || ""
                } — اضغط لترشيح بديل معتمد فوراً.`
              : `تم إلغاء ملف المرشح/ـة ${cand?.fullName || ""} وتحرير الكمية على الطلب ${
                  reqObj?.code || ""
                }. اضغط للانتقال إلى محرك المطابقة الذكي لترشيح بديل.`,
            bodyEn: isOtherAgency
              ? `Candidate ${cand?.fullName || ""} traveled via another agency. Blocked from re-nomination & slot released on ${
                  reqObj?.code || ""
                }. Click to nominate a replacement now.`
              : `Candidate ${cand?.fullName || ""} file was cancelled and slot released on ${
                  reqObj?.code || ""
                }. Click to nominate a replacement.`,
            priority: isOtherAgency ? "URGENT" : "HIGH",
            category: "CANDIDATE_RISK",
            linkedSection: "matching",
            isSystemSmartAlert: true,
            sourceKey: `file-cancel-alert:${proc.id}`,
            actionTarget: {
              section: "matching",
              tab: "match",
              requestId: proc.requestId,
              lineItemId: proc.lineItemId,
              highlight: reqObj?.code || proc.code,
            },
          });
        }

        const notifiedCount = notifyProcedureStageChange(store, {
          actorName: req.auth!.user.fullName,
          candidateName: cand?.fullName || proc.code,
          procedureCode: proc.code,
          newStage: proc.stage,
          note: parsed.data.note,
        });

        appendAuditLog({
          actorUserId: req.auth!.userId,
          action:
            proc.stage === "FILE_CANCELLED"
              ? "EXTERNAL_PROCEDURE_FILE_CANCELLED"
              : "EXTERNAL_PROCEDURE_STAGE_UPDATED",
          entityName: "ExternalProcedure",
          entityId: proc.id,
          ipAddress: getClientIp(req),
          oldValues: { stage: oldStage },
          newValues: {
            stage: proc.stage,
            note: parsed.data.note,
            cancellationReason: proc.cancellationReason || null,
            otherAgencyIncident: Boolean(proc.otherAgencyIncident),
            uploadedProofDocId,
            notifiedManagementCount: notifiedCount,
            ...(medicalExpenseId ? { medicalExpenseId } : {}),
          },
        });
        saveStore();
        return {
          procedure: proc,
          notifiedManagementCount: notifiedCount,
          uploadedProofDocId,
          rescueInfo,
        };
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Delegate Follow-Up Ping & Escalation Logger
  router.post("/procedures/:id/ping", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["external:ping:send", "external:procedures:manage"]);
      const schema = z.object({
        message: z.string().trim().min(5).max(1500),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("نص رسالة التذكير والمتابعة غير صالح");
      assertSafeNotificationPayload(parsed.data.message);

      const store = getStore();
      const settings = getExternalProcedureSettings(store);
      if (!settings.features.smartPingEscalationEnabled) {
        throw new ValidationError("ميزة التذكير والمتابعة الذكية للمندوب معطّلة حالياً من إعدادات الإدارة");
      }

      const proc = store.procedures.find((p) => p.id === req.params.id);
      if (!proc) throw new NotFoundError("الإجراء الخارجي");
      if (!isProcedureInCountryScope(proc, store, req.auth!)) {
        throw new AuthorizationError("هذا الإجراء الخارجي خارج النطاق الجغرافي المصرح لحسابك");
      }
      if (proc.stage === "HANDED_OVER" || proc.stage === "CANCELLED" || proc.stage === "FILE_CANCELLED") {
        throw new ValidationError("لا يمكن إرسال تذكير متابعة لملف مكتمل أو ملغى");
      }

      const now = new Date().toISOString();
      const enteredAt = getProcedureStageEnteredAt(proc);
      const enteredMs = new Date(enteredAt).getTime() || Date.now();
      const prevPings = (proc.followUpPings || []).filter(
        (p) => p.stageAtPing === proc.stage && new Date(p.sentAt).getTime() >= enteredMs - 60_000
      );
      const attemptNumber = prevPings.length + 1;

      const pingRecord = {
        id: crypto.randomUUID(),
        attemptNumber,
        stageAtPing: proc.stage,
        message: parsed.data.message,
        sentByUserId: req.auth!.userId,
        sentByName: req.auth!.user.fullName,
        sentAt: now,
      };
      if (!proc.followUpPings) proc.followUpPings = [];
      proc.followUpPings.unshift(pingRecord);

      proc.timeline.unshift({
        id: crypto.randomUUID(),
        stage: proc.stage,
        note: `تذكير متابعة #${attemptNumber} للمندوب: ${parsed.data.message}`,
        actorUserId: req.auth!.userId,
        timestamp: now,
        entryType: "FOLLOW_UP_PING",
      });
      proc.updatedAt = now;

      const cand = store.candidates.find((c) => c.id === proc.candidateId);
      const stageAr = PROCEDURE_STAGE_AR[proc.stage] || proc.stage;

      createNotification({
        userIds: [proc.representativeUserId],
        titleAr: `تذكير متابعة #${attemptNumber} (${proc.code}) — ${cand?.fullName || ""}`,
        titleEn: `Follow-Up Ping #${attemptNumber} (${proc.code}) — ${cand?.fullName || ""}`,
        bodyAr: `أرسل (${req.auth!.user.fullName}) تذكير متابعة على مرحلة "${stageAr}": ${parsed.data.message}`,
        bodyEn: `${req.auth!.user.fullName} sent follow-up ping #${attemptNumber} on stage "${proc.stage}": ${parsed.data.message}`,
        priority: attemptNumber >= 2 ? "URGENT" : "HIGH",
        category: "PROCEDURE_UPDATE",
        linkedSection: "procedures",
        actionTarget: {
          section: "procedures",
          highlight: proc.code,
          reservationId: proc.reservationId,
        },
      });

      const updatedSla = computeProcedureSlaMetrics(proc, settings);

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "EXTERNAL_PROCEDURE_DELEGATE_PING",
        entityName: "ExternalProcedure",
        entityId: proc.id,
        ipAddress: getClientIp(req),
        newValues: {
          attemptNumber,
          stage: proc.stage,
          representativeUserId: proc.representativeUserId,
          isUnresponsiveEscalated: updatedSla.isUnresponsiveEscalated,
        },
      });
      saveStore();

      res.json({ ping: pingRecord, sla: updatedSla, procedure: proc });
    } catch (err) {
      next(err);
    }
  });

  // Full Manager / Supervisor Record Edit (NEVER allows bypassing Official Handover Gate to HANDED_OVER)
  router.patch("/procedures/:id/record", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["external:records:edit"]);
      const schema = z.object({
        musanedContractNo: z.string().trim().max(120).nullable().optional(),
        musanedRequestNo: z.string().trim().max(120).nullable().optional(),
        visaNumber: z.string().trim().max(120).nullable().optional(),
        flightNumber: z.string().trim().max(80).nullable().optional(),
        arrivalDate: z.string().trim().max(80).nullable().optional(),
        representativeUserId: z.string().trim().min(1).optional(),
        candidateWhatsappPhone: z.string().trim().max(32).nullable().optional(),
        delegateWhatsappPhone: z.string().trim().max(32).nullable().optional(),
        stage: z
          .enum([
            "INITIATED",
            "GOV_AUTH_PENDING",
            "MEDICAL_CHECK",
            "MEDICAL_FAILED",
            "VISA_ISSUED",
            "TICKET_BOOKED",
            "TRAVELLED",
            "ARRIVED_PENDING_HANDOVER",
            "HANDED_OVER",
            "FILE_CANCELLED",
            "CANCELLED",
          ])
          .optional(),
        editReason: z.string().trim().min(3).max(500),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("بيانات التعديل الشامل غير صالحة (يرجى كتابة سبب التعديل من 3 أحرف على الأقل)");
      }

      if (parsed.data.stage === "HANDED_OVER") {
        throw new ValidationError(
          "لا يمكن التحويل إلى «تم التسليم» من نافذة التعديل الشامل — يجب إتمام بوابة التسليم الرسمي الموثّقة فقط"
        );
      }

      const store = getStore();
      const proc = store.procedures.find((p) => p.id === req.params.id);
      if (!proc) throw new NotFoundError("الإجراء الخارجي");
      if (!isProcedureInCountryScope(proc, store, req.auth!)) {
        throw new AuthorizationError("هذا الإجراء الخارجي خارج النطاق الجغرافي المصرح لحسابك");
      }

      if (proc.stage === "HANDED_OVER" && parsed.data.stage) {
        throw new ValidationError("لا يمكن تغيير حالة ملف تم تسليمه رسمياً وتوظيفه");
      }

      if (parsed.data.representativeUserId) {
        const repExists = store.users.some(
          (u) => u.id === parsed.data.representativeUserId && !u.deletedAt && u.status === "ACTIVE"
        );
        if (!repExists) throw new ValidationError("المندوب المختار غير موجود أو غير نشط");
      }

      const now = new Date().toISOString();
      const oldValues: Record<string, unknown> = {
        musanedContractNo: proc.musanedContractNo,
        visaNumber: proc.visaNumber,
        flightNumber: proc.flightNumber,
        arrivalDate: proc.arrivalDate,
        representativeUserId: proc.representativeUserId,
        candidateWhatsappPhone: proc.candidateWhatsappPhone || null,
        delegateWhatsappPhone: proc.delegateWhatsappPhone || null,
        stage: proc.stage,
      };

      const changedFields: string[] = [];
      if (parsed.data.musanedContractNo !== undefined && parsed.data.musanedContractNo !== proc.musanedContractNo) {
        proc.musanedContractNo = parsed.data.musanedContractNo || null;
        changedFields.push("عقد مساند");
      }
      if (parsed.data.musanedRequestNo !== undefined && parsed.data.musanedRequestNo !== (proc.musanedRequestNo || null)) {
        proc.musanedRequestNo = parsed.data.musanedRequestNo || null;
        changedFields.push("رقم طلب مساند");
      }
      if (parsed.data.visaNumber !== undefined && parsed.data.visaNumber !== proc.visaNumber) {
        proc.visaNumber = parsed.data.visaNumber || null;
        changedFields.push("رقم التأشيرة");
      }
      if (parsed.data.flightNumber !== undefined && parsed.data.flightNumber !== proc.flightNumber) {
        proc.flightNumber = parsed.data.flightNumber || null;
        changedFields.push("رقم الرحلة");
      }
      if (parsed.data.arrivalDate !== undefined && parsed.data.arrivalDate !== proc.arrivalDate) {
        proc.arrivalDate = parsed.data.arrivalDate || null;
        changedFields.push("موعد الوصول");
      }
      if (parsed.data.representativeUserId && parsed.data.representativeUserId !== proc.representativeUserId) {
        proc.representativeUserId = parsed.data.representativeUserId;
        changedFields.push("المندوب المسؤول");
      }
      if (parsed.data.candidateWhatsappPhone !== undefined && parsed.data.candidateWhatsappPhone !== (proc.candidateWhatsappPhone || null)) {
        proc.candidateWhatsappPhone = parsed.data.candidateWhatsappPhone
          ? normalizeToE164(parsed.data.candidateWhatsappPhone) || parsed.data.candidateWhatsappPhone
          : null;
        changedFields.push("واتساب المرشحة");
      }
      if (parsed.data.delegateWhatsappPhone !== undefined && parsed.data.delegateWhatsappPhone !== (proc.delegateWhatsappPhone || null)) {
        proc.delegateWhatsappPhone = parsed.data.delegateWhatsappPhone
          ? normalizeToE164(parsed.data.delegateWhatsappPhone) || parsed.data.delegateWhatsappPhone
          : null;
        changedFields.push("واتساب المندوب");
      }
      if (parsed.data.stage && parsed.data.stage !== proc.stage) {
        if (parsed.data.stage === "FILE_CANCELLED" || parsed.data.stage === "CANCELLED") {
          throw new ValidationError("يرجى استخدام خيار إلغاء الملف من نافذة تحديث المرحلة لضمان تحرير المقعد ذرياً");
        }
        proc.stage = parsed.data.stage;
        proc.stageEnteredAt = now;
        changedFields.push("المرحلة");
      }

      proc.timeline.unshift({
        id: crypto.randomUUID(),
        stage: proc.stage,
        note: `تعديل إداري (${changedFields.length > 0 ? changedFields.join("، ") : "مراجعة"}): ${parsed.data.editReason}`,
        actorUserId: req.auth!.userId,
        timestamp: now,
        entryType: "RECORD_EDIT",
      });
      proc.updatedAt = now;

      const newValues: Record<string, unknown> = {
        musanedContractNo: proc.musanedContractNo,
        visaNumber: proc.visaNumber,
        flightNumber: proc.flightNumber,
        arrivalDate: proc.arrivalDate,
        representativeUserId: proc.representativeUserId,
        candidateWhatsappPhone: proc.candidateWhatsappPhone || null,
        delegateWhatsappPhone: proc.delegateWhatsappPhone || null,
        stage: proc.stage,
        editReason: parsed.data.editReason,
      };

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "EXTERNAL_PROCEDURE_RECORD_EDITED",
        entityName: "ExternalProcedure",
        entityId: proc.id,
        ipAddress: getClientIp(req),
        oldValues,
        newValues,
      });
      saveStore();

      res.json({ procedure: proc });
    } catch (err) {
      next(err);
    }
  });

  // Edit / Correct Timeline Note (Manager / Supervisor)
  router.patch("/procedures/:id/timeline/:entryIdx", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["external:records:edit"]);
      const schema = z.object({
        note: z.string().trim().min(3).max(2000),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("نص الملاحظة المعدّلة غير صالح");

      const store = getStore();
      const proc = store.procedures.find((p) => p.id === req.params.id);
      if (!proc) throw new NotFoundError("الإجراء الخارجي");
      if (!isProcedureInCountryScope(proc, store, req.auth!)) {
        throw new AuthorizationError("هذا الإجراء الخارجي خارج النطاق الجغرافي المصرح لحسابك");
      }

      const rawParam = req.params.entryIdx;
      let targetEntry = proc.timeline.find((e) => e.id && e.id === rawParam);
      if (!targetEntry) {
        const idx = Number(rawParam);
        if (Number.isInteger(idx) && idx >= 0 && idx < proc.timeline.length) {
          targetEntry = proc.timeline[idx];
        }
      }
      if (!targetEntry) throw new NotFoundError("سجل الملاحظة في الجدول الزمني");

      const oldNote = targetEntry.note;
      const now = new Date().toISOString();
      targetEntry.note = parsed.data.note;
      targetEntry.editedAt = now;
      targetEntry.editedByUserId = req.auth!.userId;
      proc.updatedAt = now;

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "EXTERNAL_PROCEDURE_TIMELINE_EDITED",
        entityName: "ExternalProcedure",
        entityId: proc.id,
        ipAddress: getClientIp(req),
        oldValues: { note: oldNote, stage: targetEntry.stage },
        newValues: { note: targetEntry.note, stage: targetEntry.stage },
      });
      saveStore();

      res.json({ entry: targetEntry });
    } catch (err) {
      next(err);
    }
  });

  // STRICT HANDOVER-TO-HIRED GATE: Cannot become HIRED without Arrival + Signed Minutes + Uploaded Doc + Recipient ID Match!
  router.post("/procedures/:id/complete-handover", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["external:handover:complete", "external:procedures:manage"]);
      const schema = z.object({
        recipientName: z.string().trim().min(3),
        recipientNationalId: z.string().trim().min(6),
        arrivalProofVerified: z.literal(true),
        signedMinutesConfirmed: z.literal(true),
        recipientIdVerified: z.literal(true),
        handoverFileName: z.string().trim().min(3),
        handoverFileBase64: z.string().min(10),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError(
          "لا يمكن التحويل إلى HIRED إلا بتحقق جميع الشروط الإلزامية: إثبات الوصول + توقيع محضر التسليم + رفع المستند + مطابقة هوية المستلم"
        );
      }

      const store = getStore();
      const proc = store.procedures.find((p) => p.id === req.params.id);
      if (!proc) throw new NotFoundError("الإجراء الخارجي");
      if (!isProcedureInCountryScope(proc, store, req.auth!)) {
        throw new AuthorizationError("هذا الإجراء الخارجي خارج النطاق الجغرافي المصرح لحسابك");
      }
      if (proc.stage !== "ARRIVED_PENDING_HANDOVER") {
        throw new ValidationError("يجب أن يكون العامل في حالة وصل وبانتظار التسليم (ARRIVED_PENDING_HANDOVER) أولاً");
      }

      const safeHandoverMime = resolveSafeMimeType(parsed.data.handoverFileName) || "application/octet-stream";
      const handoverSizeBytes = Buffer.from(parsed.data.handoverFileBase64, "base64").length;
      if (handoverSizeBytes > 8 * 1024 * 1024) {
        throw new ValidationError("حجم محضر التسليم يتجاوز الحد الأقصى (8 ميجابايت)");
      }

      await withOrderedLocks(
        [
          { entity: "RecruitmentRequest", id: proc.requestId },
          { entity: "RequestLineItem", id: proc.lineItemId },
          { entity: "RequestQuantityTracker", id: proc.lineItemId },
          { entity: "Candidate", id: proc.candidateId },
          { entity: "CandidateReservation", id: proc.reservationId },
          { entity: "ExternalProcedure", id: proc.id },
        ],
        async () => {
          const request = store.requests.find((r) => r.id === proc.requestId);
          const lineItem = request?.lineItems.find((li) => li.id === proc.lineItemId);
          const reservation = store.reservations.find((r) => r.id === proc.reservationId);
          const candidate = store.candidates.find((c) => c.id === proc.candidateId);
          if (!request || !lineItem || !reservation || !candidate) {
            throw new NotFoundError("سجلات الحجز أو الطلب المرتبطة");
          }

          const now = new Date().toISOString();
          const docId = crypto.randomUUID();
          store.documents.unshift({
            id: docId,
            entityType: "PROCEDURE_HANDOVER",
            entityId: proc.id,
            docType: "HANDOVER_MINUTES",
            category: "HANDOVER_MINUTES",
            fileName: parsed.data.handoverFileName,
            mimeType: safeHandoverMime,
            sizeBytes: handoverSizeBytes,
            uploadedByUserId: req.auth!.userId,
            contentBase64: parsed.data.handoverFileBase64,
            createdAt: now,
          });
          store.documentAccessLogs.unshift({
            id: crypto.randomUUID(),
            documentId: docId,
            userId: req.auth!.userId,
            userName: req.auth!.user.fullName,
            action: "UPLOAD",
            ipAddress: getClientIp(req),
            createdAt: now,
          });

          // Quantity Engine: IPQ -= 1, DHQ += 1 (AAQ stays intact!)
          applyHandoverHiredToLineItem(
            lineItem,
            req.auth!.userId,
            `إتمام التسليم الرسمي وتوقيع المحضر للمرشح ${candidate.fullName} (${proc.code})`
          );

          proc.arrivalProofVerified = true;
          proc.stage = "HANDED_OVER";
          proc.stageEnteredAt = now;
          proc.handover = {
            completedAt: now,
            recipientName: parsed.data.recipientName,
            recipientNationalId: parsed.data.recipientNationalId,
            recipientIdVerified: true,
            signedMinutesConfirmed: true,
            handoverProofDocumentId: docId,
            completedByUserId: req.auth!.userId,
          };
          proc.timeline.unshift({
            id: crypto.randomUUID(),
            stage: "HANDED_OVER",
            note: `تم التسليم للمستلم (${parsed.data.recipientName}) والتحويل النهائي إلى HIRED`,
            actorUserId: req.auth!.userId,
            timestamp: now,
            entryType: "HANDOVER",
          });
          proc.updatedAt = now;

          reservation.status = "COMPLETED_HIRED";
          reservation.updatedAt = now;

          const offer = store.offers.find((o) => o.id === reservation.offerId);
          if (offer) {
            offer.status = "COMPLETED";
            offer.updatedAt = now;
          }

          candidate.status = "HIRED";
          candidate.updatedAt = now;

          request.status = deriveRequestStatus(request);
          request.updatedAt = now;

          appendAuditLog({
            actorUserId: req.auth!.userId,
            action: "CANDIDATE_HANDED_OVER_HIRED",
            entityName: "ExternalProcedure",
            entityId: proc.id,
            ipAddress: getClientIp(req),
            newValues: {
              candidateId: candidate.id,
              handoverProofDocumentId: docId,
              quantities: lineItem.quantities,
              requestStatus: request.status,
            },
          });
          saveStore();
        }
      );

      res.json({ procedure: proc });
    } catch (err) {
      next(err);
    }
  });
}
