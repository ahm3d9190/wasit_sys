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
  type InterviewConflictItem,
  createNotification,
  getRequestManagerUserIds,
  getInterviewFeatures,
  canManageInterviewSettings,
  isInterviewInCountryScope,
  findInterviewScheduleConflicts,
  buildSafeCandidateInterviewMarkdown,
  syncInterviewSmartAlerts,
  notifyInterviewEvent,
  enqueueOutbox,
  recordEntityActivity,
} from "../helpers/domainHelpers.ts";

export function registerInterviewRoutes(router: express.Router): void {
  // -------------------------------------------------------------------------
  // Interviews & WhatsApp Coordination (Enhanced RBAC, Manager Controls, Conflict Detector, Batch & Live Companion)
  // -------------------------------------------------------------------------
  router.get("/interviews/settings", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, [
        "interviews:view",
        "interviews:schedule",
        "interviews:reschedule",
        "interviews:outcome:record",
        "interviews:cancel",
        "interviews:settings:manage",
      ]);
      const store = getStore();
      res.json({
        features: getInterviewFeatures(store),
        canManageSettings: canManageInterviewSettings(req.auth!),
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/interviews/settings", requireAuth, (req, res, next) => {
    try {
      if (!canManageInterviewSettings(req.auth!)) {
        throw new AuthorizationError("تعديل إعدادات ميزات المقابلات حصري لمالك المكتب أو مدير المكتب أو أصحاب صلاحية (interviews:settings:manage)");
      }
      const schema = z.object({
        conflictDetectorEnabled: z.boolean().optional(),
        batchSchedulingEnabled: z.boolean().optional(),
        quickRescheduleEnabled: z.boolean().optional(),
        liveCompanionEnabled: z.boolean().optional(),
        noShowRetryEnabled: z.boolean().optional(),
        directAtomicBookingEnabled: z.boolean().optional(),
        smartRemindersEnabled: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("بيانات إعدادات ميزات المقابلات غير صالحة");
      }

      const store = getStore();
      const prevFeatures = getInterviewFeatures(store);
      const nextFeatures: InterviewFeatureFlags = {
        ...prevFeatures,
        ...parsed.data,
      };
      store.office.settings.interviewFeatures = nextFeatures;
      store.office.updatedAt = new Date().toISOString();

      const oldChanged: Record<string, unknown> = {};
      const newChanged: Record<string, unknown> = {};
      for (const key of Object.keys(nextFeatures) as Array<keyof InterviewFeatureFlags>) {
        if (prevFeatures[key] !== nextFeatures[key]) {
          oldChanged[key] = prevFeatures[key];
          newChanged[key] = nextFeatures[key];
        }
      }

      if (Object.keys(newChanged).length > 0) {
        appendAuditLog({
          actorUserId: req.auth!.userId,
          action: "INTERVIEW_FEATURES_UPDATED",
          entityName: "OfficeSettings",
          entityId: store.office.id,
          ipAddress: getClientIp(req),
          oldValues: oldChanged,
          newValues: newChanged,
        });
      }
      saveStore();
      res.json({ features: nextFeatures });
    } catch (err) {
      next(err);
    }
  });

  router.get("/interviews", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, [
        "interviews:view",
        "interviews:schedule",
        "interviews:reschedule",
        "interviews:outcome:record",
        "interviews:cancel",
        "interviews:settings:manage",
      ]);
      const store = getStore();
      const alertSync = syncInterviewSmartAlerts(store);
      if (alertSync.createdCount > 0) saveStore();

      const features = getInterviewFeatures(store);
      const hidePhones = Boolean(req.auth!.user.fieldMasking?.hideClientPhones);
      const countryScope = getEffectiveCountryScope(req.auth!);

      const scopedInterviews = store.interviews.filter((iv) =>
        isInterviewInCountryScope(iv, store, req.auth!)
      );

      const interviews = scopedInterviews.map((i) => {
        const cand = store.candidates.find((c) => c.id === i.candidateId);
        const cust = store.customers.find((c) => c.id === i.customerId);
        const offer = store.offers.find((o) => o.id === i.offerId);
        const reqObj = store.requests.find((r) => r.id === i.requestId);
        const coord = store.users.find((u) => u.id === i.coordinatorUserId);
        const reservation = store.reservations.find(
          (rv) => rv.offerId === i.offerId && rv.status !== "CANCELLED_RELEASED"
        );
        const candDocs = cand
          ? store.documents.filter(
            (d) => d.entityType === "CANDIDATE" && d.entityId === cand.id && d.docType !== "PASSPORT"
          )
          : [];
        const rawCustomerPhone = cust?.phone || "";
        const displayCustomerPhone = hidePhones ? maskPhoneValue(rawCustomerPhone) : rawCustomerPhone;

        const maskedAttempts = i.attempts.map((a) => ({
          ...a,
          whatsappPhone: hidePhones ? maskPhoneValue(a.whatsappPhone) : a.whatsappPhone,
          whatsappPhoneRaw: hidePhones ? "" : a.whatsappPhone,
        }));

        return {
          ...i,
          attempts: maskedAttempts,
          candidateCode: cand?.code || "-",
          candidateName: cand?.fullName || "-",
          candidateNationality: cand?.nationality || "-",
          candidateProfession: cand?.profession || "-",
          candidateAge: cand?.age ?? null,
          candidateReligion: cand?.religion || "-",
          candidateExperienceYears: cand?.experienceYears ?? 0,
          candidateGccExperience: Boolean(cand?.gccExperience),
          candidateSkills: cand?.skills || [],
          candidateExpectedSalarySar: cand?.expectedSalarySar ?? 0,
          candidateHasVideo: Boolean(cand?.hasVideo),
          candidateInternalScore: cand?.internalInterviewScore ?? null,
          candidateInternalNotes: cand?.internalInterviewNotes || null,
          candidateMedicalStatus: cand?.medicalStatus || "PENDING",
          candidateStatus: cand?.status || "-",
          candidateSafeMarkdown: buildSafeCandidateInterviewMarkdown(cand),
          candidateSafeDocuments: candDocs.map((d) => ({
            id: d.id,
            docType: d.docType,
            fileName: d.fileName,
            mimeType: d.mimeType,
          })),
          customerCode: cust?.code || "-",
          customerName: cust ? cust.companyName || cust.fullName : "-",
          customerType: cust?.customerType || "INDIVIDUAL",
          customerPhone: displayCustomerPhone,
          customerPhoneRaw: hidePhones ? "" : rawCustomerPhone,
          customerPhoneMasked: hidePhones,
          customerConsentNotifications: cust?.consentNotifications ?? true,
          offerCode: offer?.code || "-",
          offerStatus: offer?.status || "-",
          lineItemId: offer?.lineItemId || "",
          requestCode: reqObj?.code || "-",
          coordinatorName: coord?.fullName || "-",
          reservationId: reservation?.id || null,
          reservationCode: reservation?.code || null,
        };
      });

      const openOffers = store.offers
        .filter((o) => ["OFFERED", "INTERVIEW_SCHEDULED"].includes(o.status))
        .filter((o) => {
          if (!countryScope) return true;
          const cand = store.candidates.find((c) => c.id === o.candidateId);
          if (cand && matchesCountryScope(cand.nationality, countryScope)) return true;
          const reqObj = store.requests.find((r) => r.id === o.requestId);
          if (reqObj && isRequestInCountryScope(reqObj, req.auth!)) return true;
          return false;
        })
        .map((o) => {
          const cand = store.candidates.find((c) => c.id === o.candidateId);
          const cust = store.customers.find((c) => c.id === o.customerId);
          const reqObj = store.requests.find((r) => r.id === o.requestId);
          const existingIv = store.interviews.find((iv) => iv.offerId === o.id);
          const hasActiveScheduled = Boolean(
            existingIv?.attempts.some((a) => a.status === "SCHEDULED")
          );
          const rawPhone = cust?.phone || "";
          return {
            id: o.id,
            code: o.code,
            status: o.status,
            requestId: o.requestId,
            requestCode: reqObj?.code || "-",
            lineItemId: o.lineItemId,
            customerId: o.customerId,
            customerName: cust ? cust.companyName || cust.fullName : "-",
            customerPhone: hidePhones ? maskPhoneValue(rawPhone) : rawPhone,
            customerPhoneRaw: hidePhones ? "" : rawPhone,
            customerConsentNotifications: cust?.consentNotifications ?? true,
            candidateId: o.candidateId,
            candidateName: cand?.fullName || "-",
            candidateNationality: cand?.nationality || "-",
            candidateProfession: cand?.profession || "-",
            hasActiveScheduled,
          };
        });

      const now = new Date();
      const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      const nowMs = now.getTime();
      let today = 0;
      let upcoming = 0;
      let awaitingOutcome = 0;
      let acceptedPendingBooking = 0;

      for (const iv of interviews) {
        const latest = iv.attempts[0];
        if (!latest) continue;
        const d = new Date(latest.scheduledAt);
        const key = Number.isFinite(d.getTime())
          ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
          : "";
        if (latest.status === "SCHEDULED") {
          if (key === todayKey) today += 1;
          if (d.getTime() >= nowMs) {
            upcoming += 1;
          } else {
            awaitingOutcome += 1;
          }
        } else if (latest.status === "PENDING_DECISION") {
          awaitingOutcome += 1;
        } else if (
          latest.status === "COMPLETED_ACCEPTED" &&
          iv.offerStatus !== "ACCEPTED_BY_CUSTOMER" &&
          !iv.reservationId
        ) {
          acceptedPendingBooking += 1;
        }
      }

      const rbac = {
        canView: true,
        canSchedule: hasAnyPermission(req.auth!, ["interviews:schedule"]),
        canReschedule: hasAnyPermission(req.auth!, ["interviews:reschedule"]),
        canRecordOutcome: hasAnyPermission(req.auth!, ["interviews:outcome:record"]),
        canCancel: hasAnyPermission(req.auth!, ["interviews:cancel"]),
        canManageSettings: canManageInterviewSettings(req.auth!),
        canManageRequests: hasAnyPermission(req.auth!, ["requests:manage"]),
        hideClientPhones: hidePhones,
        countryScopedAccess: Boolean(req.auth!.user.countryScopedAccess),
        delegateCountry: countryScope,
      };

      res.json({
        interviews,
        openOffers,
        features,
        rbac,
        kpiCounts: { today, upcoming, awaitingOutcome, acceptedPendingBooking },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/interviews/check-conflicts", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["interviews:schedule", "interviews:reschedule"]);
      const schema = z.object({
        scheduledAt: z.string().min(10),
        offerId: z.string().optional(),
        interviewId: z.string().optional(),
        delegateWhatsappPhone: z.string().optional().nullable(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("يرجى تحديد الموعد المطلوب فحصه");

      const store = getStore();
      const features = getInterviewFeatures(store);
      if (!features.conflictDetectorEnabled) {
        return res.json({ enabled: false, conflicts: [], suggestedSlot: null });
      }

      let customerId = "";
      let candidateId = "";
      if (parsed.data.interviewId) {
        const iv = store.interviews.find((x) => x.id === parsed.data.interviewId);
        if (iv) {
          customerId = iv.customerId;
          candidateId = iv.candidateId;
        }
      } else if (parsed.data.offerId) {
        const offer = store.offers.find((o) => o.id === parsed.data.offerId);
        if (offer) {
          customerId = offer.customerId;
          candidateId = offer.candidateId;
        }
      }

      if (!customerId || !candidateId) {
        return res.json({ enabled: true, conflicts: [], suggestedSlot: null });
      }

      const result = findInterviewScheduleConflicts(store, {
        scheduledAt: parsed.data.scheduledAt,
        customerId,
        candidateId,
        delegateWhatsappPhone: parsed.data.delegateWhatsappPhone || null,
        excludeInterviewId: parsed.data.interviewId,
      });
      res.json({ enabled: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  const assertFutureInterviewDate = (isoValue: string, fieldLabelAr = "موعد المقابلة"): number => {
    const ms = new Date(isoValue).getTime();
    if (!Number.isFinite(ms)) {
      throw new ValidationError(`تنسيق ${fieldLabelAr} غير صالح`);
    }
    if (ms <= Date.now()) {
      throw new ValidationError(
        `لا يمكن تحديد ${fieldLabelAr} في تاريخ أو وقت ماضٍ — يرجى اختيار تاريخ ووقت مستقبلي`
      );
    }
    return ms;
  };

  router.post("/interviews/schedule", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["interviews:schedule"]);
      const schema = z.object({
        offerId: z.string().min(1),
        scheduledAt: z.string().min(10),
        whatsappPhone: z.string().trim().min(5).optional(),
        delegateWhatsappPhone: z.string().trim().max(32).optional().nullable(),
        meetingUrl: z.string().trim().max(500).optional().nullable(),
        forceIgnoreConflicts: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("يرجى تحديد العرض وموعد المقابلة ورقم واتساب");
      assertFutureInterviewDate(parsed.data.scheduledAt, "موعد المقابلة");

      const store = getStore();
      const features = getInterviewFeatures(store);
      const offer = store.offers.find((o) => o.id === parsed.data.offerId);
      if (!offer) throw new NotFoundError("العرض");
      if (!["OFFERED", "INTERVIEW_SCHEDULED"].includes(offer.status)) {
        throw new ValidationError("لا يمكن جدولة مقابلة لعرض غير مفتوح");
      }

      const countryScope = getEffectiveCountryScope(req.auth!);
      const candObj = store.candidates.find((c) => c.id === offer.candidateId);
      const reqObj = store.requests.find((r) => r.id === offer.requestId);
      if (
        countryScope &&
        (!candObj || !matchesCountryScope(candObj.nationality, countryScope)) &&
        (!reqObj || !isRequestInCountryScope(reqObj, req.auth!))
      ) {
        throw new AuthorizationError("غير مصرح لك بجدولة مقابلات خارج نطاق الدولة المحددة لحسابك");
      }

      const custObj = store.customers.find((c) => c.id === offer.customerId);
      // If client phones are masked for this user and they didn't enter a full phone, fallback to customer's stored phone server-side
      const hidePhones = Boolean(req.auth!.user.fieldMasking?.hideClientPhones);
      const effectiveRawPhone =
        hidePhones && (!parsed.data.whatsappPhone || parsed.data.whatsappPhone.includes("*"))
          ? custObj?.phone || ""
          : parsed.data.whatsappPhone || custObj?.phone || "";
      const e164 = normalizeToE164(effectiveRawPhone);
      if (!e164) throw new ValidationError("رقم WhatsApp غير صالح — يجب أن يكون بصيغة دولية أو سعودية صحيحة (05XXXXXXXX / +966...)");

      let delegateE164: string | null = null;
      if (parsed.data.delegateWhatsappPhone && parsed.data.delegateWhatsappPhone.trim()) {
        delegateE164 = normalizeToE164(parsed.data.delegateWhatsappPhone);
        if (!delegateE164) {
          throw new ValidationError("رقم واتساب المندوب الخارجي / المرشحة غير صالح — يجب أن يكون بصيغة دولية صحيحة (+...)");
        }
      }

      let safeMeetingUrl: string | null = null;
      if (parsed.data.meetingUrl && parsed.data.meetingUrl.trim()) {
        safeMeetingUrl = sanitizeSafeHttpsUrl(parsed.data.meetingUrl.trim());
        if (!safeMeetingUrl) {
          throw new ValidationError("رابط مكالمة المقابلة غير صالح — يجب أن يكون رابط https:// آمن");
        }
      }

      let interview = store.interviews.find((i) => i.offerId === offer.id);
      if (interview && interview.attempts.some((a) => a.status === "SCHEDULED")) {
        throw new ConcurrencyConflictError(
          "يوجد موعد مقابلة مجدول قائم بالفعل لهذا العرض. استخدم خيار إعادة الجدولة لتحديث الموعد دون تعارض."
        );
      }

      if (features.conflictDetectorEnabled && !parsed.data.forceIgnoreConflicts) {
        const conflictCheck = findInterviewScheduleConflicts(store, {
          scheduledAt: parsed.data.scheduledAt,
          customerId: offer.customerId,
          candidateId: offer.candidateId,
          delegateWhatsappPhone: delegateE164,
          excludeInterviewId: interview?.id,
        });
        if (conflictCheck.conflicts.length > 0) {
          return res.status(409).json({
            error: "تم رصد تعارض في موعد المقابلة ضمن نطاق ±30 دقيقة. يمكنك اختيار أقرب موعد متاح أو المتابعة بتجاوز التعارض.",
            code: "SCHEDULE_CONFLICT",
            conflicts: conflictCheck.conflicts,
            suggestedSlot: conflictCheck.suggestedSlot,
          });
        }
      }

      const now = new Date().toISOString();
      if (!interview) {
        interview = {
          id: crypto.randomUUID(),
          offerId: offer.id,
          requestId: offer.requestId,
          customerId: offer.customerId,
          candidateId: offer.candidateId,
          coordinatorUserId: req.auth!.userId,
          attempts: [],
          createdAt: now,
        };
        store.interviews.unshift(interview);
      }

      const attemptNum = interview.attempts.length + 1;
      const attempt = {
        id: crypto.randomUUID(),
        attemptNumber: attemptNum,
        scheduledAt: parsed.data.scheduledAt,
        whatsappPhone: e164,
        delegateWhatsappPhone: delegateE164,
        meetingUrl: safeMeetingUrl,
        startedAt: null,
        nextFollowUpAt: null,
        noShowCount: 0,
        batchGroupId: null,
        status: "SCHEDULED" as const,
        rescheduleReason: null,
        requestedBy: null,
        outcomeNotes: null,
        recordedByUserId: req.auth!.userId,
        createdAt: now,
      };
      interview.attempts.unshift(attempt);
      offer.status = "INTERVIEW_SCHEDULED";
      offer.scheduledInterviewAt = parsed.data.scheduledAt;
      offer.updatedAt = now;

      enqueueOutbox({
        channel: "WHATSAPP",
        phone: e164,
        templateCode: "INTERVIEW_SCHEDULED",
        safePreview: `تأكيد موعد مقابلة WhatsApp للعرض ${offer.code} (محاولة #${attemptNum}) — وسيط التعاون للاستقدام`,
        dedupeKey: `interview-sched-${attempt.id}`,
      });

      const schedLabelAr = new Date(parsed.data.scheduledAt).toLocaleString("ar-SA-u-nu-latn");
      const schedLabelEn = new Date(parsed.data.scheduledAt).toLocaleString("en-US");
      notifyInterviewEvent(store, {
        coordinatorUserId: req.auth!.userId,
        titleAr: `تذكير مقابلة WhatsApp مجدولة — ${candObj?.fullName || offer.code}`,
        titleEn: `Scheduled WhatsApp Interview Reminder — ${candObj?.fullName || offer.code}`,
        bodyAr: `تمت جدولة مقابلة WhatsApp للعميل (${custObj?.companyName || custObj?.fullName || "-"}) مع المرشحة (${candObj?.fullName || "-"}) في الموعد ${schedLabelAr}.`,
        bodyEn: `WhatsApp interview scheduled for client (${custObj?.companyName || custObj?.fullName || "-"}) with candidate (${candObj?.fullName || "-"}) on ${schedLabelEn}.`,
        priority: "HIGH",
        countryFilter: candObj?.nationality,
        actionTarget: { section: "interviews", highlight: offer.code, offerId: offer.id },
      });

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "INTERVIEW_SCHEDULED",
        entityName: "Interview",
        entityId: interview.id,
        ipAddress: getClientIp(req),
        newValues: {
          offerId: offer.id,
          offerCode: offer.code,
          attemptNumber: attemptNum,
          scheduledAt: parsed.data.scheduledAt,
          hasDelegatePhone: Boolean(delegateE164),
          hasMeetingUrl: Boolean(safeMeetingUrl),
        },
      });
      saveStore();
      res.status(201).json({ interview });
    } catch (err) {
      next(err);
    }
  });

  router.post("/interviews/schedule-batch", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["interviews:schedule"]);
      const store = getStore();
      const features = getInterviewFeatures(store);
      if (!features.batchSchedulingEnabled) {
        throw new AuthorizationError("خدمة الجدولة المتتالية لعدة مرشحات معطلة حالياً من إعدادات مدير المكتب");
      }

      const schema = z.object({
        offerIds: z.array(z.string().min(1)).min(2).max(3),
        startScheduledAt: z.string().min(10),
        intervalMinutes: z.union([z.literal(15), z.literal(20)]).default(15),
        whatsappPhone: z.string().trim().min(5).optional(),
        delegateWhatsappPhone: z.string().trim().max(32).optional().nullable(),
        meetingUrl: z.string().trim().max(500).optional().nullable(),
        forceIgnoreConflicts: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("يرجى اختيار 2 إلى 3 عروض مفتوحة لنفس العميل وتحديد وقت البدء والفاصل الزمني (15 أو 20 دقيقة)");
      }
      const startMs = assertFutureInterviewDate(parsed.data.startScheduledAt, "وقت بدء المقابلة");

      const uniqueOfferIds = Array.from(new Set(parsed.data.offerIds));
      if (uniqueOfferIds.length < 2 || uniqueOfferIds.length > 3) {
        throw new ValidationError("يجب اختيار 2 أو 3 عروض مختلفة للجدولة المتتالية");
      }

      const offers = uniqueOfferIds.map((oid) => {
        const o = store.offers.find((x) => x.id === oid);
        if (!o) throw new NotFoundError("العرض");
        if (!["OFFERED", "INTERVIEW_SCHEDULED"].includes(o.status)) {
          throw new ValidationError(`العرض ${o.code} غير مفتوح للجدولة`);
        }
        const existingIv = store.interviews.find((iv) => iv.offerId === o.id);
        if (existingIv && existingIv.attempts.some((a) => a.status === "SCHEDULED")) {
          throw new ConcurrencyConflictError(`العرض ${o.code} لديه موعد مجدول قائم بالفعل`);
        }
        return o;
      });

      const sharedCustomerId = offers[0].customerId;
      if (offers.some((o) => o.customerId !== sharedCustomerId)) {
        throw new ValidationError("يجب أن تعود جميع العروض المختارة في الجدولة المتتالية لنفس العميل");
      }

      const countryScope = getEffectiveCountryScope(req.auth!);
      for (const o of offers) {
        const candObj = store.candidates.find((c) => c.id === o.candidateId);
        const reqObj = store.requests.find((r) => r.id === o.requestId);
        if (
          countryScope &&
          (!candObj || !matchesCountryScope(candObj.nationality, countryScope)) &&
          (!reqObj || !isRequestInCountryScope(reqObj, req.auth!))
        ) {
          throw new AuthorizationError(`العرض ${o.code} خارج نطاق الدولة المحددة لحسابك`);
        }
      }

      const custObj = store.customers.find((c) => c.id === sharedCustomerId);
      const hidePhones = Boolean(req.auth!.user.fieldMasking?.hideClientPhones);
      const effectiveRawPhone =
        hidePhones && (!parsed.data.whatsappPhone || parsed.data.whatsappPhone.includes("*"))
          ? custObj?.phone || ""
          : parsed.data.whatsappPhone || custObj?.phone || "";
      const e164 = normalizeToE164(effectiveRawPhone);
      if (!e164) throw new ValidationError("رقم WhatsApp للعميل غير صالح");

      let delegateE164: string | null = null;
      if (parsed.data.delegateWhatsappPhone && parsed.data.delegateWhatsappPhone.trim()) {
        delegateE164 = normalizeToE164(parsed.data.delegateWhatsappPhone);
        if (!delegateE164) throw new ValidationError("رقم واتساب المندوب الخارجي غير صالح");
      }

      let safeMeetingUrl: string | null = null;
      if (parsed.data.meetingUrl && parsed.data.meetingUrl.trim()) {
        safeMeetingUrl = sanitizeSafeHttpsUrl(parsed.data.meetingUrl.trim());
        if (!safeMeetingUrl) throw new ValidationError("رابط الاجتماع غير صالح — يجب أن يبدأ بـ https://");
      }

      // Conflict detection across all planned slots
      if (features.conflictDetectorEnabled && !parsed.data.forceIgnoreConflicts) {
        const allConflicts: InterviewConflictItem[] = [];
        let firstSuggested: string | null = null;
        for (let idx = 0; idx < offers.length; idx++) {
          const slotIso = new Date(startMs + idx * parsed.data.intervalMinutes * 60_000).toISOString();
          const check = findInterviewScheduleConflicts(store, {
            scheduledAt: slotIso,
            customerId: sharedCustomerId,
            candidateId: offers[idx].candidateId,
            delegateWhatsappPhone: delegateE164,
          });
          if (check.conflicts.length > 0) {
            allConflicts.push(...check.conflicts);
            if (!firstSuggested && check.suggestedSlot) firstSuggested = check.suggestedSlot;
          }
        }
        if (allConflicts.length > 0) {
          return res.status(409).json({
            error: "تم رصد تعارض في أحد مواعيد الجدولة المتتالية ضمن نطاق ±30 دقيقة.",
            code: "SCHEDULE_CONFLICT",
            conflicts: allConflicts,
            suggestedSlot: firstSuggested,
          });
        }
      }

      const batchGroupId = crypto.randomUUID();
      const now = new Date().toISOString();
      const scheduledSlots: Array<{
        interviewId: string;
        offerId: string;
        offerCode: string;
        candidateName: string;
        candidateNationality: string;
        candidateProfession: string;
        scheduledAt: string;
      }> = [];

      for (let idx = 0; idx < offers.length; idx++) {
        const offer = offers[idx];
        const slotIso = new Date(startMs + idx * parsed.data.intervalMinutes * 60_000).toISOString();
        let interview = store.interviews.find((i) => i.offerId === offer.id);
        if (!interview) {
          interview = {
            id: crypto.randomUUID(),
            offerId: offer.id,
            requestId: offer.requestId,
            customerId: offer.customerId,
            candidateId: offer.candidateId,
            coordinatorUserId: req.auth!.userId,
            attempts: [],
            createdAt: now,
          };
          store.interviews.unshift(interview);
        }
        const attemptNum = interview.attempts.length + 1;
        interview.attempts.unshift({
          id: crypto.randomUUID(),
          attemptNumber: attemptNum,
          scheduledAt: slotIso,
          whatsappPhone: e164,
          delegateWhatsappPhone: delegateE164,
          meetingUrl: safeMeetingUrl,
          startedAt: null,
          nextFollowUpAt: null,
          noShowCount: 0,
          batchGroupId,
          status: "SCHEDULED",
          rescheduleReason: null,
          requestedBy: null,
          outcomeNotes: null,
          recordedByUserId: req.auth!.userId,
          createdAt: now,
        });
        offer.status = "INTERVIEW_SCHEDULED";
        offer.scheduledInterviewAt = slotIso;
        offer.updatedAt = now;

        const candObj = store.candidates.find((c) => c.id === offer.candidateId);
        scheduledSlots.push({
          interviewId: interview.id,
          offerId: offer.id,
          offerCode: offer.code,
          candidateName: candObj?.fullName || "-",
          candidateNationality: candObj?.nationality || "-",
          candidateProfession: candObj?.profession || "-",
          scheduledAt: slotIso,
        });
      }

      enqueueOutbox({
        channel: "WHATSAPP",
        phone: e164,
        templateCode: "INTERVIEW_BATCH_SCHEDULED",
        safePreview: `تأكيد جدول ${scheduledSlots.length} مقابلات متتالية للعميل ${custObj?.companyName || custObj?.fullName || "-"} — وسيط التعاون للاستقدام`,
        dedupeKey: `interview-batch-${batchGroupId}`,
      });

      notifyInterviewEvent(store, {
        coordinatorUserId: req.auth!.userId,
        titleAr: `جدولة متتالية (${scheduledSlots.length} مقابلات) — ${custObj?.companyName || custObj?.fullName || "-"}`,
        titleEn: `Batch Interview Session (${scheduledSlots.length} slots) — ${custObj?.companyName || custObj?.fullName || "-"}`,
        bodyAr: `تمت جدولة ${scheduledSlots.length} مقابلات متتالية بفاصل ${parsed.data.intervalMinutes} دقيقة للعميل (${custObj?.companyName || custObj?.fullName || "-"}).`,
        bodyEn: `Scheduled ${scheduledSlots.length} sequential interviews (${parsed.data.intervalMinutes}m apart) for ${custObj?.companyName || custObj?.fullName || "-"}.`,
        priority: "HIGH",
        actionTarget: { section: "interviews", highlight: scheduledSlots[0]?.offerCode },
      });

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "INTERVIEW_BATCH_SCHEDULED",
        entityName: "Interview",
        entityId: batchGroupId,
        ipAddress: getClientIp(req),
        newValues: {
          batchGroupId,
          customerId: sharedCustomerId,
          intervalMinutes: parsed.data.intervalMinutes,
          offerCodes: scheduledSlots.map((s) => s.offerCode),
        },
      });
      saveStore();

      res.status(201).json({
        batchGroupId,
        customerName: custObj ? custObj.companyName || custObj.fullName : "-",
        customerPhone: hidePhones ? maskPhoneValue(e164) : e164,
        customerPhoneRaw: hidePhones ? "" : e164,
        customerConsentNotifications: custObj?.consentNotifications ?? true,
        meetingUrl: safeMeetingUrl,
        scheduledSlots,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/interviews/:id/reschedule", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["interviews:reschedule"]);
      const schema = z.object({
        newScheduledAt: z.string().min(10),
        reason: z.string().trim().min(3),
        requestedBy: z.enum(["CUSTOMER", "CANDIDATE", "OFFICE"]),
        delegateWhatsappPhone: z.string().trim().max(32).optional().nullable(),
        meetingUrl: z.string().trim().max(500).optional().nullable(),
        isQuickShortcut: z.boolean().optional(),
        forceIgnoreConflicts: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("يرجى تحديد الموعد الجديد وسبب إعادة الجدولة والطرف الطالب");
      assertFutureInterviewDate(parsed.data.newScheduledAt, "الموعد الجديد للمقابلة");

      const store = getStore();
      const features = getInterviewFeatures(store);
      if (parsed.data.isQuickShortcut && !features.quickRescheduleEnabled) {
        throw new AuthorizationError("ميزة إعادة الجدولة السريعة بضغطة زر معطلة حالياً من إعدادات مدير المكتب");
      }

      const interview = store.interviews.find((i) => i.id === req.params.id);
      if (!interview) throw new NotFoundError("المقابلة");
      if (!isInterviewInCountryScope(interview, store, req.auth!)) {
        throw new AuthorizationError("غير مصرح لك بإعادة جدولة مقابلة خارج نطاق الدولة المحددة لحسابك");
      }

      const offer = store.offers.find((o) => o.id === interview.offerId);
      if (offer && offer.status === "ACCEPTED_BY_CUSTOMER") {
        throw new ValidationError("لا يمكن إعادة جدولة مقابلة لعرض تم حجزه واعتماده نهائياً");
      }

      const currentScheduled = interview.attempts.find((a) => a.status === "SCHEDULED");
      const fallbackAttempt = interview.attempts[0];
      const baseAttempt = currentScheduled || fallbackAttempt;
      if (!baseAttempt) throw new ValidationError("لا توجد محاولة سابقة لإعادة جدولتها");

      let delegateE164: string | null = baseAttempt.delegateWhatsappPhone || null;
      if (parsed.data.delegateWhatsappPhone !== undefined) {
        if (parsed.data.delegateWhatsappPhone && parsed.data.delegateWhatsappPhone.trim()) {
          delegateE164 = normalizeToE164(parsed.data.delegateWhatsappPhone);
          if (!delegateE164) throw new ValidationError("رقم واتساب المندوب الخارجي غير صالح");
        } else {
          delegateE164 = null;
        }
      }

      let safeMeetingUrl: string | null = baseAttempt.meetingUrl || null;
      if (parsed.data.meetingUrl !== undefined) {
        if (parsed.data.meetingUrl && parsed.data.meetingUrl.trim()) {
          safeMeetingUrl = sanitizeSafeHttpsUrl(parsed.data.meetingUrl.trim());
          if (!safeMeetingUrl) throw new ValidationError("رابط الاجتماع غير صالح — يجب أن يبدأ بـ https://");
        } else {
          safeMeetingUrl = null;
        }
      }

      if (features.conflictDetectorEnabled && !parsed.data.forceIgnoreConflicts) {
        const conflictCheck = findInterviewScheduleConflicts(store, {
          scheduledAt: parsed.data.newScheduledAt,
          customerId: interview.customerId,
          candidateId: interview.candidateId,
          delegateWhatsappPhone: delegateE164,
          excludeInterviewId: interview.id,
        });
        if (conflictCheck.conflicts.length > 0) {
          return res.status(409).json({
            error: "تم رصد تعارض في الموعد الجديد ضمن نطاق ±30 دقيقة.",
            code: "SCHEDULE_CONFLICT",
            conflicts: conflictCheck.conflicts,
            suggestedSlot: conflictCheck.suggestedSlot,
          });
        }
      }

      if (currentScheduled) {
        currentScheduled.status = "RESCHEDULED";
        currentScheduled.rescheduleReason = parsed.data.reason;
        currentScheduled.requestedBy = parsed.data.requestedBy;
      }

      const nextNum = interview.attempts.length + 1;
      const newAttempt = {
        id: crypto.randomUUID(),
        attemptNumber: nextNum,
        scheduledAt: parsed.data.newScheduledAt,
        whatsappPhone: baseAttempt.whatsappPhone,
        delegateWhatsappPhone: delegateE164,
        meetingUrl: safeMeetingUrl,
        startedAt: null,
        nextFollowUpAt: null,
        noShowCount: baseAttempt.noShowCount || 0,
        batchGroupId: null,
        status: "SCHEDULED" as const,
        rescheduleReason: null,
        requestedBy: null,
        outcomeNotes: null,
        recordedByUserId: req.auth!.userId,
        createdAt: new Date().toISOString(),
      };
      interview.attempts.unshift(newAttempt);

      if (offer && offer.status !== "ACCEPTED_BY_CUSTOMER") {
        offer.status = "INTERVIEW_SCHEDULED";
        offer.scheduledInterviewAt = parsed.data.newScheduledAt;
        offer.updatedAt = new Date().toISOString();
      }

      enqueueOutbox({
        channel: "WHATSAPP",
        phone: baseAttempt.whatsappPhone,
        templateCode: "INTERVIEW_RESCHEDULED",
        safePreview: `تم تحديث موعد مقابلة WhatsApp إلى المحاولة #${nextNum} — وسيط التعاون للاستقدام`,
        dedupeKey: `interview-resched-${newAttempt.id}`,
      });

      const candObj = store.candidates.find((c) => c.id === interview.candidateId);
      const custObj = store.customers.find((c) => c.id === interview.customerId);
      const requestedByAr =
        parsed.data.requestedBy === "CUSTOMER"
          ? "العميل"
          : parsed.data.requestedBy === "CANDIDATE"
            ? "المرشحة"
            : "المكتب";
      const reschedSummary = `إعادة جدولة مقابلة WhatsApp (${offer?.code || interview.id}) إلى ${new Date(parsed.data.newScheduledAt).toLocaleString("ar-SA-u-nu-latn")} — بطلب من: ${requestedByAr} — المسؤول: ${req.auth!.user.fullName}`;
      if (candObj) {
        recordEntityActivity({
          entityType: "candidate",
          entityId: candObj.id,
          entityName: candObj.fullName,
          entityCode: offer?.code || candObj.code,
          module: "interviews",
          taskRefId: interview.id,
          actionType: "INTERVIEW_RESCHEDULED",
          importance: "important",
          summaryAr: reschedSummary,
          notes: `الملاحظة: ${parsed.data.reason}`,
          actorId: req.auth!.userId,
          actorName: req.auth!.user.fullName,
          metadataJson: {
            interviewId: interview.id,
            offerCode: offer?.code || null,
            requestedBy: parsed.data.requestedBy,
            newScheduledAt: parsed.data.newScheduledAt,
          },
        });
      }
      if (custObj) {
        recordEntityActivity({
          entityType: "client",
          entityId: custObj.id,
          entityName: custObj.companyName || custObj.fullName,
          entityCode: offer?.code || custObj.code,
          module: "interviews",
          taskRefId: interview.id,
          actionType: "INTERVIEW_RESCHEDULED",
          importance: "important",
          summaryAr: `${reschedSummary} (${candObj?.fullName || "-"})`,
          notes: `الملاحظة: ${parsed.data.reason}`,
          actorId: req.auth!.userId,
          actorName: req.auth!.user.fullName,
          metadataJson: {
            interviewId: interview.id,
            offerCode: offer?.code || null,
            candidateId: candObj?.id || null,
            requestedBy: parsed.data.requestedBy,
            newScheduledAt: parsed.data.newScheduledAt,
          },
        });
      }
      res.locals.activityLogged = true;
      notifyInterviewEvent(store, {
        coordinatorUserId: interview.coordinatorUserId,
        titleAr: `تذكير: إعادة جدولة مقابلة WhatsApp (#${nextNum}) — ${candObj?.fullName || ""}`,
        titleEn: `Reminder: WhatsApp Interview Rescheduled (#${nextNum}) — ${candObj?.fullName || ""}`,
        bodyAr: `تم تحديث موعد المقابلة للعميل (${custObj?.companyName || custObj?.fullName || "-"}) إلى ${new Date(parsed.data.newScheduledAt).toLocaleString("ar-SA-u-nu-latn")}. السبب: ${parsed.data.reason}`,
        bodyEn: `Interview for client (${custObj?.companyName || custObj?.fullName || "-"}) rescheduled to ${new Date(parsed.data.newScheduledAt).toLocaleString("en-US")}. Reason: ${parsed.data.reason}`,
        priority: "HIGH",
        countryFilter: candObj?.nationality,
        actionTarget: { section: "interviews", highlight: offer?.code, offerId: offer?.id },
      });

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: parsed.data.isQuickShortcut ? "INTERVIEW_QUICK_RESCHEDULED" : "INTERVIEW_RESCHEDULED",
        entityName: "Interview",
        entityId: interview.id,
        ipAddress: getClientIp(req),
        newValues: {
          attemptNumber: nextNum,
          newScheduledAt: parsed.data.newScheduledAt,
          reason: parsed.data.reason,
          requestedBy: parsed.data.requestedBy,
          isQuickShortcut: Boolean(parsed.data.isQuickShortcut),
        },
      });
      saveStore();
      res.json({ interview });
    } catch (err) {
      next(err);
    }
  });

  router.post("/interviews/:id/start", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["interviews:view", "interviews:schedule", "interviews:outcome:record"]);
      const store = getStore();
      const interview = store.interviews.find((i) => i.id === req.params.id);
      if (!interview) throw new NotFoundError("المقابلة");
      if (!isInterviewInCountryScope(interview, store, req.auth!)) {
        throw new AuthorizationError("غير مصرح لك بالوصول لهذه المقابلة خارج نطاق الدولة المحددة لحسابك");
      }

      const active = interview.attempts.find((a) => a.status === "SCHEDULED") || interview.attempts[0];
      if (!active) throw new ValidationError("لا توجد محاولة مقابلة نشطة");

      const startedAt = new Date().toISOString();
      active.startedAt = startedAt;

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "INTERVIEW_CALL_STARTED",
        entityName: "Interview",
        entityId: interview.id,
        ipAddress: getClientIp(req),
        newValues: { attemptNumber: active.attemptNumber, startedAt },
      });
      saveStore();
      res.json({ interview, startedAt });
    } catch (err) {
      next(err);
    }
  });

  const INTERVIEW_OUTCOME_AR: Record<string, string> = {
    SCHEDULED: "مجدولة",
    COMPLETED_ACCEPTED: "مقبول بعد المقابلة",
    COMPLETED_REJECTED: "مرفوض بعد المقابلة",
    PENDING_DECISION: "بانتظار قرار العميل",
    NO_SHOW: "لم يتم الرد — إعادة محاولة",
    CANDIDATE_WITHDREW: "انسحبت المرشحة",
    CANCELLED: "ملغاة",
  };

  router.post("/interviews/:id/outcome", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["interviews:outcome:record"]);
      const schema = z.object({
        attemptId: z.string().optional(),
        outcome: z.enum([
          "SCHEDULED",
          "COMPLETED_ACCEPTED",
          "COMPLETED_REJECTED",
          "PENDING_DECISION",
          "NO_SHOW",
          "CANDIDATE_WITHDREW",
          "CANCELLED",
        ]),
        notes: z.string().trim().min(2),
        rejectingParty: z.enum(["CUSTOMER", "CANDIDATE", "OFFICE"]).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("يرجى اختيار نتيجة المقابلة وكتابة الملاحظات");
      const isRejectionOrCancel = ["CANCELLED", "COMPLETED_REJECTED", "CANDIDATE_WITHDREW"].includes(
        parsed.data.outcome
      );
      if (isRejectionOrCancel && parsed.data.notes.trim().length < 2) {
        throw new ValidationError("يرجى كتابة سبب الإلغاء أو الرفض بوضوح");
      }

      const store = getStore();
      const features = getInterviewFeatures(store);
      if (parsed.data.outcome === "NO_SHOW" && !features.noShowRetryEnabled) {
        throw new AuthorizationError("نظام المحاولات عند عدم الرد معطّل حالياً من إعدادات مدير المكتب");
      }

      const lookupInterview = store.interviews.find((i) => i.id === req.params.id);
      if (!lookupInterview) throw new NotFoundError("المقابلة");
      if (!isInterviewInCountryScope(lookupInterview, store, req.auth!)) {
        throw new AuthorizationError("غير مصرح لك بتسجيل نتيجة مقابلة خارج نطاق الدولة المحددة لحسابك");
      }

      const resultPayload = await withOrderedLocks(
        [
          { entity: "Candidate", id: lookupInterview.candidateId },
          { entity: "CandidateOffer", id: lookupInterview.offerId },
        ],
        async () => {
          const currentInterview = store.interviews.find((i) => i.id === req.params.id);
          if (!currentInterview) throw new NotFoundError("المقابلة");

          const offer = store.offers.find((o) => o.id === currentInterview.offerId);
          if (offer && offer.status === "ACCEPTED_BY_CUSTOMER") {
            throw new ValidationError("لا يمكن تعديل نتيجة مقابلة لعرض تم حجزه واعتماده نهائياً بالفعل");
          }

          const targetAttempt = parsed.data.attemptId
            ? currentInterview.attempts.find((a) => a.id === parsed.data.attemptId)
            : currentInterview.attempts.find((a) => a.status === "SCHEDULED") || currentInterview.attempts[0];
          if (!targetAttempt) throw new ValidationError("لا توجد محاولة مقابلة لتحديث نتيجتها");

          const nowIso = new Date().toISOString();
          const previousStatus = targetAttempt.status;
          targetAttempt.status = parsed.data.outcome;
          targetAttempt.outcomeNotes = parsed.data.notes;
          targetAttempt.recordedByUserId = req.auth!.userId;

          const candObj = store.candidates.find((c) => c.id === currentInterview.candidateId);
          const custObj = store.customers.find((c) => c.id === currentInterview.customerId);
          const outcomeLabelAr = INTERVIEW_OUTCOME_AR[parsed.data.outcome] || parsed.data.outcome;

          // No-Show Retry tracking: increment counter & schedule 2-hour follow-up without cancelling offer
          if (parsed.data.outcome === "NO_SHOW") {
            const existingNoShows = currentInterview.attempts.filter((a) => a.status === "NO_SHOW").length;
            targetAttempt.noShowCount = Math.max(1, existingNoShows);
            targetAttempt.nextFollowUpAt = new Date(Date.now() + 2 * 3600_000).toISOString();
          } else {
            targetAttempt.nextFollowUpAt = null;
          }

          // Strict Governance: recording outcome NEVER creates an atomic reservation.
          // Verbal approval syncs to offer feedbacks & client interaction log, and notifies Request Managers.
          if (offer) {
            const feedbackType: OfferFeedbackType =
              parsed.data.outcome === "COMPLETED_ACCEPTED"
                ? "ACCEPTED"
                : parsed.data.outcome === "COMPLETED_REJECTED" || parsed.data.outcome === "CANDIDATE_WITHDREW"
                  ? "REJECTED"
                  : "PENDING";

            offer.feedbacks.unshift({
              id: crypto.randomUUID(),
              feedbackType,
              notes: `[${previousStatus === "SCHEDULED" ? "نتيجة" : "تعديل نتيجة"} مقابلة WhatsApp #${targetAttempt.attemptNumber} — ${outcomeLabelAr}] ${parsed.data.notes}`,
              recordedByUserId: req.auth!.userId,
              recordedByName: req.auth!.user.fullName,
              createdAt: nowIso,
            });

            if (parsed.data.outcome === "COMPLETED_REJECTED") {
              offer.status = "REJECTED_BY_CUSTOMER";
              if (candObj && candObj.status === "RESERVED") {
                const hasOtherActiveRes = store.reservations.some(
                  (r) => r.candidateId === candObj.id && r.status === "ACTIVE" && r.offerId !== offer.id
                );
                if (!hasOtherActiveRes) {
                  candObj.status = "AVAILABLE_FOR_MATCHING";
                  candObj.updatedAt = nowIso;
                }
              }
            } else if (parsed.data.outcome === "CANDIDATE_WITHDREW") {
              offer.status = "CANCELLED";
              if (candObj && candObj.status !== "RESERVED" && candObj.status !== "HIRED") {
                candObj.status = "WITHDRAWN";
                candObj.updatedAt = nowIso;
              }
            } else if (parsed.data.outcome === "CANCELLED") {
              offer.status = "OFFERED";
              if (candObj && candObj.status === "RESERVED") {
                const hasOtherActiveRes = store.reservations.some(
                  (r) => r.candidateId === candObj.id && r.status === "ACTIVE" && r.offerId !== offer.id
                );
                if (!hasOtherActiveRes) {
                  candObj.status = "AVAILABLE_FOR_MATCHING";
                  candObj.updatedAt = nowIso;
                }
              }
            } else if (parsed.data.outcome === "NO_SHOW") {
              // Explicitly keep offer open for retry
              offer.status = "INTERVIEW_SCHEDULED";
            } else if (offer.status === "REJECTED_BY_CUSTOMER" || offer.status === "CANCELLED") {
              // Re-open offer if edited away from rejection/withdrawal
              offer.status = "INTERVIEW_SCHEDULED";
            }
            offer.updatedAt = nowIso;
          }

          // Cross-module sync: append client interaction log & unified entity_activity_logs
          const partyAr =
            parsed.data.rejectingParty === "CUSTOMER"
              ? "العميل"
              : parsed.data.rejectingParty === "CANDIDATE"
                ? "المرشحة"
                : parsed.data.rejectingParty === "OFFICE"
                  ? "المكتب"
                  : null;
          const isImportantOutcome = [
            "COMPLETED_ACCEPTED",
            "COMPLETED_REJECTED",
            "CANDIDATE_WITHDREW",
            "CANCELLED",
          ].includes(parsed.data.outcome);
          const logSummary = `[مقابلة ${offer?.code || ""}] ${outcomeLabelAr}${partyAr ? ` (الطرف: ${partyAr})` : ""} — المسؤول: ${req.auth!.user.fullName}`;

          if (candObj) {
            recordEntityActivity({
              entityType: "candidate",
              entityId: candObj.id,
              entityName: candObj.fullName,
              entityCode: offer?.code || candObj.code,
              module: "interviews",
              taskRefId: currentInterview.id,
              actionType: `INTERVIEW_${parsed.data.outcome}`,
              importance: isImportantOutcome ? "important" : "normal",
              summaryAr: logSummary,
              notes: parsed.data.notes ? `الملاحظة: ${parsed.data.notes}` : null,
              actorId: req.auth!.userId,
              actorName: req.auth!.user.fullName,
              metadataJson: {
                interviewId: currentInterview.id,
                offerCode: offer?.code || null,
                requestId: currentInterview.requestId,
                outcome: parsed.data.outcome,
                rejectingParty: parsed.data.rejectingParty || null,
              },
            });
          }
          if (custObj) {
            recordEntityActivity({
              entityType: "client",
              entityId: custObj.id,
              entityName: custObj.companyName || custObj.fullName,
              entityCode: offer?.code || custObj.code,
              module: "interviews",
              taskRefId: currentInterview.id,
              actionType: `INTERVIEW_${parsed.data.outcome}`,
              importance: isImportantOutcome ? "important" : "normal",
              summaryAr: `${logSummary} · المرشحة: ${candObj?.fullName || "-"}`,
              notes: parsed.data.notes ? `الملاحظة: ${parsed.data.notes}` : null,
              actorId: req.auth!.userId,
              actorName: req.auth!.user.fullName,
              metadataJson: {
                interviewId: currentInterview.id,
                offerCode: offer?.code || null,
                requestId: currentInterview.requestId,
                candidateId: candObj?.id || null,
                outcome: parsed.data.outcome,
                rejectingParty: parsed.data.rejectingParty || null,
              },
            });
          }
          res.locals.activityLogged = true;
          if (custObj && ["COMPLETED_ACCEPTED", "COMPLETED_REJECTED", "CANDIDATE_WITHDREW", "CANCELLED", "NO_SHOW", "PENDING_DECISION"].includes(parsed.data.outcome)) {
            custObj.interactions.unshift({
              id: crypto.randomUUID(),
              note: `[مقابلة واتساب ${offer?.code || ""} — ${candObj?.fullName || "-"} — ${outcomeLabelAr}${partyAr ? ` · الطرف: ${partyAr}` : ""}] ${parsed.data.notes}`,
              channel: "WhatsApp",
              actorUserId: req.auth!.userId,
              createdAt: nowIso,
            });
          }

          // Notifications: when COMPLETED_ACCEPTED, notify Request Managers for official atomic reservation
          if (parsed.data.outcome === "COMPLETED_ACCEPTED" && offer) {
            const reqObj = store.requests.find((r) => r.id === currentInterview.requestId);
            const notifyIds = Array.from(
              new Set([
                ...getRequestManagerUserIds(store, candObj?.nationality),
                ...(candObj?.uploadedByUserId ? [candObj.uploadedByUserId] : []),
                ...(reqObj?.assignedUserId ? [reqObj.assignedUserId] : []),
              ])
            );
            createNotification({
              userIds: notifyIds,
              titleAr: `موافقة شفهية بعد المقابلة (${offer.code}) — بانتظار اعتماد الحجز الذري`,
              titleEn: `Verbal Approval After Interview (${offer.code}) — Awaiting Atomic Booking`,
              bodyAr: `وافق العميل (${custObj?.companyName || custObj?.fullName || "-"}) شفهياً على المرشحة (${candObj?.fullName || "-"}) بعد مقابلة WhatsApp. يرجى مراجعة العرض واعتماد الحجز الذري رسمياً.`,
              bodyEn: `Client (${custObj?.companyName || custObj?.fullName || "-"}) verbally accepted ${candObj?.fullName || "-"} after WhatsApp interview. Please approve official atomic reservation.`,
              priority: "URGENT",
              category: "INTERVIEW_REMINDER",
              linkedSection: "matching",
              isSystemSmartAlert: true,
              actionTarget: { section: "matching", tab: "offers", highlight: offer.code, offerId: offer.id },
            });
          } else {
            notifyInterviewEvent(store, {
              coordinatorUserId: currentInterview.coordinatorUserId,
              titleAr: `تحديث حالة مقابلة WhatsApp — ${candObj?.fullName || ""}`,
              titleEn: `WhatsApp Interview Status Updated — ${candObj?.fullName || ""}`,
              bodyAr: `تم ${previousStatus === "SCHEDULED" ? "تسجيل" : "تعديل"} نتيجة المحاولة #${targetAttempt.attemptNumber} إلى (${outcomeLabelAr}). الملاحظات: ${parsed.data.notes}`,
              bodyEn: `Attempt #${targetAttempt.attemptNumber} status updated to (${parsed.data.outcome}). Notes: ${parsed.data.notes}`,
              priority: parsed.data.outcome === "NO_SHOW" ? "HIGH" : "MEDIUM",
              countryFilter: candObj?.nationality,
              actionTarget: { section: "interviews", highlight: offer?.code, offerId: offer?.id },
            });
          }

          appendAuditLog({
            actorUserId: req.auth!.userId,
            action: previousStatus === "SCHEDULED" ? "INTERVIEW_OUTCOME_RECORDED" : "INTERVIEW_OUTCOME_UPDATED",
            entityName: "Interview",
            entityId: currentInterview.id,
            ipAddress: getClientIp(req),
            oldValues: { status: previousStatus },
            newValues: {
              outcome: parsed.data.outcome,
              attemptNumber: targetAttempt.attemptNumber,
              noShowCount: targetAttempt.noShowCount || 0,
              nextFollowUpAt: targetAttempt.nextFollowUpAt || null,
            },
          });
          saveStore();
          return {
            interview: currentInterview,
            offerId: offer?.id || currentInterview.offerId,
            offerCode: offer?.code || "-",
            requestId: currentInterview.requestId,
            lineItemId: offer?.lineItemId || "",
            canDirectAtomicBook:
              features.directAtomicBookingEnabled && hasAnyPermission(req.auth!, ["requests:manage"]),
          };
        }
      );

      res.json(resultPayload);
    } catch (err) {
      next(err);
    }
  });

  router.post("/interviews/:id/cancel", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["interviews:cancel"]);
      const schema = z.object({
        reason: z.string().trim().min(2).max(500).default("تم إلغاء الموعد بناءً على طلب المنسق"),
      });
      const parsed = schema.safeParse(req.body || {});
      const reason = parsed.success ? parsed.data.reason : "تم إلغاء الموعد";

      const store = getStore();
      const interview = store.interviews.find((i) => i.id === req.params.id);
      if (!interview) throw new NotFoundError("المقابلة");
      if (!isInterviewInCountryScope(interview, store, req.auth!)) {
        throw new AuthorizationError("غير مصرح لك بإلغاء مقابلة خارج نطاق الدولة المحددة لحسابك");
      }
      const current = interview.attempts.find((a) => a.status === "SCHEDULED");
      if (!current) throw new ValidationError("لا توجد محاولة مجدولة حالياً لإلغائها");

      current.status = "CANCELLED";
      current.outcomeNotes = reason;
      current.recordedByUserId = req.auth!.userId;

      const offer = store.offers.find((o) => o.id === interview.offerId);
      if (offer && offer.status === "INTERVIEW_SCHEDULED") {
        offer.status = "OFFERED";
        offer.updatedAt = new Date().toISOString();
      }

      enqueueOutbox({
        channel: "WHATSAPP",
        phone: current.whatsappPhone,
        templateCode: "INTERVIEW_CANCELLED",
        safePreview: `تم إلغاء موعد مقابلة WhatsApp (#${current.attemptNumber}) — وسيط التعاون للاستقدام`,
        dedupeKey: `interview-cancel-${current.id}-${Date.now()}`,
      });

      const candObj = store.candidates.find((c) => c.id === interview.candidateId);
      const custObj = store.customers.find((c) => c.id === interview.customerId);
      const clientDisplayName = custObj ? custObj.companyName || custObj.fullName : "-";
      const scheduledWhen = new Date(current.scheduledAt).toLocaleString("ar-SA-u-nu-latn");
      const cancelSummary = `إلغاء موعد مقابلة #${current.attemptNumber} (${offer?.code || interview.id}) — المرشحة: ${candObj?.fullName || "-"} (${candObj?.code || "-"}) · العميل: ${clientDisplayName} · الموعد: ${scheduledWhen} — المسؤول: ${req.auth!.user.fullName}`;

      if (candObj) {
        recordEntityActivity({
          entityType: "candidate",
          entityId: candObj.id,
          entityName: candObj.fullName,
          entityCode: offer?.code || candObj.code,
          module: "interviews",
          taskRefId: interview.id,
          actionType: "INTERVIEW_CANCELLED",
          importance: "important",
          summaryAr: cancelSummary,
          notes: `الملاحظة: ${reason}`,
          actorId: req.auth!.userId,
          actorName: req.auth!.user.fullName,
          metadataJson: {
            interviewId: interview.id,
            attemptNumber: current.attemptNumber,
            offerCode: offer?.code || null,
            reason,
          },
        });
      }
      if (custObj) {
        recordEntityActivity({
          entityType: "client",
          entityId: custObj.id,
          entityName: clientDisplayName,
          entityCode: offer?.code || custObj.code,
          module: "interviews",
          taskRefId: interview.id,
          actionType: "INTERVIEW_CANCELLED",
          importance: "important",
          summaryAr: cancelSummary,
          notes: `الملاحظة: ${reason}`,
          actorId: req.auth!.userId,
          actorName: req.auth!.user.fullName,
          metadataJson: {
            interviewId: interview.id,
            attemptNumber: current.attemptNumber,
            offerCode: offer?.code || null,
            candidateId: candObj?.id || null,
            reason,
          },
        });
      }
      res.locals.activityLogged = true;

      notifyInterviewEvent(store, {
        coordinatorUserId: interview.coordinatorUserId,
        titleAr: `إلغاء مقابلة WhatsApp مجدولة — ${candObj?.fullName || ""}`,
        titleEn: `Scheduled WhatsApp Interview Cancelled — ${candObj?.fullName || ""}`,
        bodyAr: `تم إلغاء موعد المقابلة المجدولة (#${current.attemptNumber}) مع المرشحة ${candObj?.fullName || "-"}. السبب: ${reason}`,
        bodyEn: `Scheduled interview (#${current.attemptNumber}) with ${candObj?.fullName || "-"} was cancelled. Reason: ${reason}`,
        priority: "MEDIUM",
        countryFilter: candObj?.nationality,
        actionTarget: { section: "interviews", highlight: offer?.code, offerId: offer?.id },
      });

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "INTERVIEW_CANCELLED",
        entityName: "Interview",
        entityId: interview.id,
        ipAddress: getClientIp(req),
        newValues: { attemptNumber: current.attemptNumber, reason },
      });
      saveStore();
      res.json({ interview });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // External Procedures & STRICT Handover-to-HIRED Gate
}
