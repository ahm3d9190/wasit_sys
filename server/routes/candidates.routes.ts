import express, { type Request, type Response, type NextFunction } from "express";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import { z } from "zod";
import { GoogleGenAI } from "@google/genai";
import { resolveWorkingGeminiModel } from "../ai/geminiModelResolver.ts";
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
  saveStoreAndFlush,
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
  createNotification,
  findDuplicateCandidate,
  getRequestManagerUserIds,
  notifyNewCandidateAdded,
  readOptionalDeleteReason,
  recordEntityActivity,
  moveToRecycleBin,
} from "../helpers/domainHelpers.ts";
import { dispatchEventNotification } from "../services/webPushService.ts";
import { sendWhatsAppMessage } from "../whatsapp/whatsappManager.ts";

function purgeExpiredRejectedQrCandidates(store: ReturnType<typeof getStore>): number {
  const nowMs = Date.now();
  const before = store.candidates.length;
  store.candidates = store.candidates.filter((c) => {
    if (c.pipelineStage !== "REJECTED_QR" || !c.autoDeleteAt) return true;
    const expMs = new Date(c.autoDeleteAt).getTime();
    return Number.isNaN(expMs) || nowMs < expMs;
  });
  return before - store.candidates.length;
}

const EXTRA_CANDIDATE_ZOD_FIELDS = {
  gender: z.enum(["FEMALE", "MALE"]).nullable().optional(),
  placeOfBirth: z.string().trim().max(120).nullable().optional(),
  maritalStatus: z.string().trim().max(60).nullable().optional(),
  childrenCount: z.number().int().min(0).max(20).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  whatsapp: z.string().trim().max(40).nullable().optional(),
  email: z.string().trim().email("صيغة البريد الإلكتروني غير صحيحة").or(z.literal("")).nullable().optional(),
  currentCountry: z.string().trim().max(80).nullable().optional(),
  currentCity: z.string().trim().max(100).nullable().optional(),
  currentAddress: z.string().trim().max(260).nullable().optional(),
  emergencyContactName: z.string().trim().max(120).nullable().optional(),
  emergencyContactRelation: z.string().trim().max(60).nullable().optional(),
  emergencyContactPhone: z.string().trim().max(40).nullable().optional(),
  passportIssueDate: z.string().trim().max(30).nullable().optional(),
  passportExpiryDate: z.string().trim().max(30).nullable().optional(),
  passportIssuePlace: z.string().trim().max(100).nullable().optional(),
  secondaryProfession: z.string().trim().max(120).nullable().optional(),
  previousCountries: z.string().trim().max(200).nullable().optional(),
  educationLevel: z.string().trim().max(80).nullable().optional(),
  availabilityToTravel: z.string().trim().max(60).nullable().optional(),
  hasDrivingLicense: z.boolean().optional(),
  serviceDeliveryType: z.enum(["HOME_SERVICE", "SALON_ONLY", "MULTI"]).nullable().optional(),
  arabicLevel: z.string().trim().max(60).nullable().optional(),
  englishLevel: z.string().trim().max(60).nullable().optional(),
  otherLanguages: z.string().trim().max(160).nullable().optional(),
  applicantNotes: z.string().trim().max(1500).nullable().optional(),
};

function normalizeIsoDateString(raw: string): string {
  const s = raw.trim();
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) return s;
  return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
}

function formatCandidateZodError(err: z.ZodError): string {
  const fieldNamesAr: Record<string, string> = {
    fullName: "الاسم الكامل",
    nationality: "الجنسية",
    profession: "المهنة",
    dateOfBirth: "تاريخ الميلاد",
    religion: "الديانة",
    passportNumber: "رقم جواز السفر",
    experienceYears: "سنوات الخبرة",
    expectedSalarySar: "الراتب المتوقع",
    heightCm: "الطول",
    weightKg: "الوزن",
    cvSource: "مصدر السيرة الذاتية",
    email: "البريد الإلكتروني",
    phone: "رقم الجوال",
    whatsapp: "رقم الواتساب",
    childrenCount: "عدد الأطفال",
    serviceDeliveryType: "نوع الخدمة",
  };
  const first = err.issues[0];
  if (!first) return "بيانات تعديل المرشح غير صالحة";
  const key = String(first.path[0] || "");
  const label = fieldNamesAr[key] || key;
  return label ? `يرجى التحقق من حقل (${label}): ${first.message}` : first.message;
}

function cleanNullableStr(val: string | null | undefined): string | null {
  const s = typeof val === "string" ? val.trim() : "";
  return s ? s : null;
}

export function registerCandidateRoutes(router: express.Router): void {
  try {
    const bootStore = getStore();
    if (purgeExpiredRejectedQrCandidates(bootStore) > 0) saveStore();
  } catch {
    // ignore startup purge if store not yet initialized
  }
  // Candidates Module (CV Auto-Parsing, Markdown Conversion, Matching Suggestions, RBAC Scoping & Masking)
  // -------------------------------------------------------------------------
  router.get("/candidates", requireAuth, (req, res, next) => {
    try {
      const store = getStore();
      if (purgeExpiredRejectedQrCandidates(store) > 0) saveStore();
      const countryScope = getEffectiveCountryScope(req.auth!);
      const masking = getEffectiveFieldMasking(req.auth!);

      const scopedCandidates = store.candidates.filter((c) =>
        countryScope ? matchesCountryScope(c.nationality, countryScope) : true
      );

      // Pre-collect open/active requests with remaining unfilled slots (RUQ > 0) within user's country scope
      const activeRequests = store.requests.filter(
        (r) =>
          ["OPEN", "IN_PROGRESS", "PARTIALLY_FULFILLED"].includes(r.status) &&
          isRequestInCountryScope(r, req.auth!) &&
          r.lineItems.some((li) => li.quantities.ruq > 0)
      );
      const customersById = new Map(store.customers.map((c) => [c.id, c]));

      const enrichedCandidates = scopedCandidates.map((rawCand) => {
        const base = sanitizeCandidate(rawCand);
        const isHidden = Boolean(rawCand.isHidden);

        // Compute smart matching client suggestions for non-hidden, active-pool candidates
        const matchingClients: Array<{
          customerId: string;
          customerCode: string;
          customerName: string;
          customerType: string;
          requestId: string;
          requestCode: string;
          lineItemId: string;
          profession: string;
          nationality: string;
          ruq: number;
          matchScore: number;
          matchReasonsAr: string[];
          matchReasonsEn: string[];
          mismatchReasonsAr: string[];
          mismatchReasonsEn: string[];
          alreadyProposed: boolean;
        }> = [];

        if (
          !isHidden &&
          !rawCand.hasOperationalBlock &&
          rawCand.status === "AVAILABLE_FOR_MATCHING"
        ) {
          for (const reqObj of activeRequests) {
            const customer = customersById.get(reqObj.customerId);
            if (!customer) continue;
            for (const li of reqObj.lineItems) {
              if (li.quantities.ruq <= 0) continue;
              if (countryScope && !matchesCountryScope(li.nationality, countryScope)) continue;
              const evalRes = evaluateCandidateMatch(base, li);
              if (evalRes.matchScore < 55) continue;

              const alreadyProposed = store.offers.some(
                (o) =>
                  o.requestId === reqObj.id &&
                  o.lineItemId === li.id &&
                  o.candidateId === rawCand.id &&
                  ["OFFERED", "INTERVIEW_SCHEDULED", "ACCEPTED_BY_CUSTOMER"].includes(o.status)
              );

              // Filter out salary details from reasons if financial masking is active
              const safeReasonsAr = masking.hideFinancialAmounts
                ? evalRes.matchReasonsAr.filter((r) => !r.includes("الراتب"))
                : evalRes.matchReasonsAr;
              const safeReasonsEn = masking.hideFinancialAmounts
                ? evalRes.matchReasonsEn.filter((r) => !r.toLowerCase().includes("salary"))
                : evalRes.matchReasonsEn;

              matchingClients.push({
                customerId: customer.id,
                customerCode: customer.code,
                customerName: customer.companyName || customer.fullName,
                customerType: customer.customerType,
                requestId: reqObj.id,
                requestCode: reqObj.code,
                lineItemId: li.id,
                profession: li.profession,
                nationality: li.nationality,
                ruq: li.quantities.ruq,
                matchScore: evalRes.matchScore,
                matchReasonsAr: safeReasonsAr,
                matchReasonsEn: safeReasonsEn,
                mismatchReasonsAr: evalRes.mismatchReasonsAr,
                mismatchReasonsEn: evalRes.mismatchReasonsEn,
                alreadyProposed,
              });
            }
          }
          matchingClients.sort((a, b) => b.matchScore - a.matchScore || b.ruq - a.ruq);
        }

        // Build or reuse structured Markdown CV (redacting salary if financial amounts are masked)
        const rawMd =
          rawCand.cvMarkdown && rawCand.cvMarkdown.trim().length > 0
            ? rawCand.cvMarkdown
            : buildStructuredCvMarkdown({
                fullName: base.fullName,
                profession: base.profession,
                nationality: base.nationality,
                religion: base.religion,
                dateOfBirth: base.dateOfBirth,
                age: base.age,
                experienceYears: base.experienceYears,
                gccExperience: base.gccExperience,
                expectedSalarySar: masking.hideFinancialAmounts ? null : base.expectedSalarySar,
                heightCm: base.heightCm,
                weightKg: base.weightKg,
                medicalStatus: base.medicalStatus,
                hasVideo: base.hasVideo,
                skills: base.skills,
                fileName: rawCand.cvFileName || null,
                internalInterviewScore: base.internalInterviewScore,
                internalInterviewNotes: base.internalInterviewNotes,
              });

        const safeMarkdown = masking.hideFinancialAmounts
          ? rawMd.replace(/^-\s*\*\*الراتب المتوقع:\*\*.*$/gm, "- **الراتب المتوقع:** محجوب وفق الصلاحية")
          : rawMd;

        const chargedDebt = (store.expenses || [])
          .filter(
            (e) =>
              e.candidateId === rawCand.id &&
              e.chargeToCandidate &&
              e.approvalStatus !== "PENDING_APPROVAL" &&
              e.approvalStatus !== "REJECTED"
          )
          .reduce((s, e) => s + (e.isReversal ? -e.amountSar : e.amountSar), 0);
        const repaidDebt = (store.candidateRepayments || [])
          .filter((r) => r.candidateId === rawCand.id)
          .reduce((s, r) => s + r.amountSar, 0);
        const candidateDebtSar = masking.hideFinancialAmounts
          ? 0
          : Math.max(0, Math.round((chargedDebt - repaidDebt) * 100) / 100);

        const inExternalProcedures = (store.procedures || []).some(
          (p) => p.candidateId === rawCand.id && p.stage !== "CANCELLED"
        );
        const canSeeSuggestions =
          req.auth!.isOwner || req.auth!.permissions.includes("candidates:matching_suggestions:view");

        return {
          ...base,
          isHidden,
          hiddenAt: rawCand.hiddenAt || null,
          hiddenByUserId: rawCand.hiddenByUserId || null,
          cvMarkdown: safeMarkdown,
          cvFileName: rawCand.cvFileName || null,
          expectedSalarySar: masking.hideFinancialAmounts ? 0 : base.expectedSalarySar,
          salaryMasked: masking.hideFinancialAmounts,
          candidateDebtSar,
          inExternalProcedures,
          cvSource: masking.hideSponsorDetails ? "محجوب وفق الصلاحية" : base.cvSource,
          sourceMasked: masking.hideSponsorDetails,
          matchingClients: canSeeSuggestions ? matchingClients.slice(0, 5) : [],
        };
      });

      const visibleIds = new Set(scopedCandidates.map((c) => c.id));
      const documents = store.documents
        .filter((d) => d.entityType === "CANDIDATE" && visibleIds.has(d.entityId))
        .map(({ contentBase64: _c, ...meta }) => meta);

      const officeBranding = {
        nameAr: store.office.nameAr,
        nameEn: store.office.nameEn,
        crNumber: store.office.crNumber,
        licenseNumber: store.office.licenseNumber,
        phone: store.office.phone,
        email: store.office.email,
        addressAr: store.office.addressAr,
        addressEn: store.office.addressEn,
        logoDataUrl: store.office.logoDataUrl || null,
        stampDataUrl: store.office.stampDataUrl || null,
        settings: {
          qrSettings: store.office.settings?.qrSettings || DEFAULT_QR_CODE_SETTINGS,
          reportSettings: store.office.settings?.reportSettings || DEFAULT_REPORT_SETTINGS,
        },
      };

      const documentsByCandidateId: Record<string, typeof documents> = {};
      for (const doc of documents) {
        if (!documentsByCandidateId[doc.entityId]) documentsByCandidateId[doc.entityId] = [];
        documentsByCandidateId[doc.entityId].push(doc);
      }

      res.json({
        candidates: enrichedCandidates,
        documents,
        documentsByCandidateId,
        driveSyncEmail:
          store.office.settings?.googleDriveSyncEmail ||
          store.office.email ||
          "wasitaltaoun@gmail.com",
        intakeTokens: store.intakeTokens || [],
        rbac: {
          hideFinancialAmounts: masking.hideFinancialAmounts,
          hideClientPhones: masking.hideClientPhones,
          hideSponsorDetails: masking.hideSponsorDetails,
          countryScope,
        },
        office: officeBranding,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/candidates/parse-cv", requireAuth, async (req, res, next) => {
    try {
      const schema = z.object({
        fileName: z.string().trim().min(2).max(200),
        mimeType: z.string().trim().min(3).max(160),
        contentBase64: z.string().min(4),
      });
      const parsedBody = schema.safeParse(req.body);
      if (!parsedBody.success) {
        throw new ValidationError("يرجى إرفاق ملف سيرة ذاتية صالح للتحليل");
      }

      const allowedExts = /\.(pdf|docx|doc|txt|csv|png|jpg|jpeg|webp)$/i;
      if (!allowedExts.test(parsedBody.data.fileName)) {
        throw new ValidationError("صيغة الملف غير مدعومة (المسموح: PDF, DOCX, DOC, TXT, صور)");
      }
      const buffer = Buffer.from(parsedBody.data.contentBase64, "base64");
      if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
        throw new ValidationError("حجم الملف يجب ألا يتجاوز 5 ميجابايت");
      }

      const extracted = await parseCandidateCv({
        fileName: parsedBody.data.fileName,
        mimeType: parsedBody.data.mimeType,
        contentBase64: parsedBody.data.contentBase64,
      });

      const store = getStore();
      const dup = findDuplicateCandidate(store, {
        contentSha256: extracted.contentSha256,
        passportNumber: extracted.passportNumber,
        fullName: extracted.fullName,
        dateOfBirth: extracted.dateOfBirth,
        nationality: extracted.nationality,
      });

      res.json({
        parsed: extracted,
        duplicate: dup
          ? {
              exists: true,
              candidateId: dup.candidate.id,
              candidateCode: dup.candidate.code,
              candidateName: dup.candidate.fullName,
              reasonAr: dup.reasonAr,
              reasonEn: dup.reasonEn,
            }
          : { exists: false },
      });
    } catch (err) {
      next(err);
    }
  });

  const cvAttachmentSchema = z.object({
    fileName: z.string().trim().min(2).max(200),
    mimeType: z.string().trim().min(3).max(160),
    contentBase64: z.string().min(4),
    driveFileId: z.string().trim().max(200).nullable().optional(),
    driveWebViewLink: z.string().trim().max(500).nullable().optional(),
    driveAccountEmail: z.string().trim().max(200).nullable().optional(),
  });

  router.post("/candidates/upload-cv", requireAuth, async (req, res, next) => {
    try {
      // Any authenticated staff member can upload candidate CVs (enforcing country scope if restricted)
      const schema = z.object({
        fileName: z.string().trim().min(2).max(200),
        mimeType: z.string().trim().min(3).max(160),
        contentBase64: z.string().min(4),
        fullName: z.string().trim().max(200).nullable().optional(),
        nationality: z.string().trim().max(120).nullable().optional(),
        profession: z.string().trim().max(120).nullable().optional(),
        dateOfBirth: z.string().trim().max(32).nullable().optional(),
        religion: z.string().trim().max(80).nullable().optional(),
        passportNumber: z.string().trim().max(30).nullable().optional(),
        experienceYears: z.number().min(0).max(40).nullable().optional(),
        gccExperience: z.boolean().nullable().optional(),
        hasVideo: z.boolean().nullable().optional(),
        skills: z.array(z.string()).optional(),
        expectedSalarySar: z.number().min(0).max(25000).nullable().optional(),
        heightCm: z.number().min(100).max(230).nullable().optional(),
        weightKg: z.number().min(30).max(180).nullable().optional(),
        cvSource: z.string().trim().max(120).nullable().optional(),
        cvMarkdown: z.string().max(40000).nullable().optional(),
        medicalStatus: z.enum(["PENDING", "FIT", "UNFIT"]).nullable().optional(),
        driveFileId: z.string().trim().max(200).nullable().optional(),
        driveWebViewLink: z.string().trim().max(500).nullable().optional(),
        driveAccountEmail: z.string().trim().max(200).nullable().optional(),
        mergeSkills: z.boolean().optional(),
        ...EXTRA_CANDIDATE_ZOD_FIELDS,
      });
      const parsedBody = schema.safeParse(req.body);
      if (!parsedBody.success) {
        throw new ValidationError("بيانات رفع السيرة الذاتية غير مكتملة أو غير صالحة");
      }

      const d = parsedBody.data;
      const allowedExts = /\.(pdf|docx|doc|txt|csv|png|jpg|jpeg|webp)$/i;
      if (!allowedExts.test(d.fileName)) {
        throw new ValidationError("صيغة ملف السيرة الذاتية غير مسموح بها أمنياً");
      }
      const buf = Buffer.from(d.contentBase64, "base64");
      if (buf.length === 0 || buf.length > 5 * 1024 * 1024) {
        throw new ValidationError("حجم الملف يتجاوز الحد الأقصى المسموح (5MB)");
      }

      const extracted = await parseCandidateCv({
        fileName: d.fileName,
        mimeType: d.mimeType,
        contentBase64: d.contentBase64,
      });

      const fullName =
        (d.fullName && d.fullName.trim()) ||
        extracted.fullName ||
        d.fileName.replace(/\.[^.]+$/, "").trim();
      const nationality = (d.nationality && d.nationality.trim()) || extracted.nationality || "";
      const countryScope = getEffectiveCountryScope(req.auth!);
      if (countryScope && nationality && !matchesCountryScope(nationality, countryScope)) {
        throw new AuthorizationError(
          `لا يُسمح برفع سيرة ذاتية لجنسية (${nationality}) خارج نطاق بلدك المخصص (${countryScope})`
        );
      }

      const profession = (d.profession && d.profession.trim()) || extracted.profession || "";
      const dateOfBirth = (d.dateOfBirth && d.dateOfBirth.trim()) || extracted.dateOfBirth || "";
      const religion = (d.religion && d.religion.trim()) || extracted.religion || "";
      const passportNumber = (d.passportNumber && d.passportNumber.trim()) || extracted.passportNumber || "";
      const experienceYears =
        d.experienceYears !== undefined && d.experienceYears !== null
          ? d.experienceYears
          : (extracted.experienceYears ?? 0);
      const gccExperience =
        d.gccExperience !== undefined && d.gccExperience !== null
          ? d.gccExperience
          : Boolean(extracted.gccExperience);
      const hasVideo =
        d.hasVideo !== undefined && d.hasVideo !== null
          ? d.hasVideo
          : Boolean(extracted.hasVideo);
      const skills = d.skills && d.skills.length > 0
        ? (d.mergeSkills
            ? Array.from(new Set([...(extracted.skills || []), ...d.skills])).slice(0, 30)
            : d.skills)
        : extracted.skills;
      const expectedSalarySar =
        d.expectedSalarySar !== undefined && d.expectedSalarySar !== null
          ? d.expectedSalarySar
          : (extracted.expectedSalarySar ?? 0);
      const cvSource = (d.cvSource && d.cvSource.trim()) || "رفع سيرة ذاتية";
      const medicalStatus: "FIT" | "PENDING" | "UNFIT" | null =
        d.medicalStatus !== undefined ? d.medicalStatus : extracted.medicalStatus;

      const store = getStore();
      const dup = findDuplicateCandidate(store, {
        contentSha256: extracted.contentSha256,
        passportNumber: passportNumber || null,
        fullName,
        dateOfBirth: dateOfBirth || null,
        nationality: nationality || null,
      });
      if (dup) {
        throw new ConcurrencyConflictError(
          `تم منع الرفع لتكرار السيرة الذاتية: ${dup.reasonAr}`
        );
      }

      const candSeq = await allocateNextCodeNumber("candidate");
      const now = new Date().toISOString();
      const candId = crypto.randomUUID();
      const docId = crypto.randomUUID();

      const safeMime = resolveSafeMimeType(d.fileName) || "application/octet-stream";
      const safeDriveLink = sanitizeSafeHttpsUrl(d.driveWebViewLink);
      const cleanFileName = d.fileName.replace(/[^\w.\-\u0600-\u06FF ]/g, "_");
      const doc: ProtectedDocument = {
        id: docId,
        entityType: "CANDIDATE",
        entityId: candId,
        docType: "CV",
        fileName: cleanFileName,
        mimeType: safeMime,
        sizeBytes: buf.length,
        contentSha256: extracted.contentSha256,
        driveFileId: d.driveFileId || null,
        driveWebViewLink: safeDriveLink,
        driveArchivedAt: d.driveFileId ? now : null,
        driveAccountEmail: d.driveAccountEmail || null,
        uploadedByUserId: req.auth!.userId,
        createdAt: now,
      };
      store.documents.unshift({ ...doc, contentBase64: d.contentBase64 });

      const age = dateOfBirth ? computeAgeFromDob(dateOfBirth) : (extracted.age ?? 0);
      const cvMarkdown =
        d.cvMarkdown?.trim() ||
        extracted.markdown ||
        buildStructuredCvMarkdown({
          fullName,
          profession: profession || null,
          nationality: nationality || null,
          religion: religion || null,
          dateOfBirth: dateOfBirth || null,
          age: age || null,
          experienceYears: d.experienceYears ?? extracted.experienceYears,
          gccExperience: d.gccExperience ?? extracted.gccExperience,
          expectedSalarySar: d.expectedSalarySar ?? extracted.expectedSalarySar,
          heightCm: d.heightCm !== undefined ? d.heightCm : extracted.heightCm,
          weightKg: d.weightKg !== undefined ? d.weightKg : extracted.weightKg,
          medicalStatus,
          hasVideo: d.hasVideo ?? extracted.hasVideo,
          skills,
          fileName: cleanFileName,
        });

      const candCode = `CND-${new Date().getFullYear()}-${candSeq}`;
      const isDelegate = req.auth!.roles.includes("Representative") || Boolean(req.auth!.user.delegateCountry);
      const requestedSource =
        req.body?.intakeSource === "BULK_FOLDER"
          ? ("BULK_FOLDER" as const)
          : isDelegate
            ? ("DELEGATE_UPLOAD" as const)
            : ("STAFF_UPLOAD" as const);

      const cand = {
        id: candId,
        code: candCode,
        fullName,
        nationality,
        profession,
        dateOfBirth,
        age,
        religion,
        passportMasked: maskPassportNumber(passportNumber),
        encryptedPassport: encryptSensitiveField(passportNumber),
        experienceYears,
        gccExperience,
        skills,
        expectedSalarySar,
        heightCm: d.heightCm !== undefined ? d.heightCm : extracted.heightCm,
        weightKg: d.weightKg !== undefined ? d.weightKg : extracted.weightKg,
        cvSource,
        email: cleanNullableStr(d.email) || extracted.email || null,
        phone: cleanNullableStr(d.phone) || extracted.phone || null,
        whatsapp: cleanNullableStr(d.whatsapp) || cleanNullableStr(d.phone) || extracted.phone || null,
        gender: d.gender ?? null,
        placeOfBirth: cleanNullableStr(d.placeOfBirth),
        maritalStatus: cleanNullableStr(d.maritalStatus),
        childrenCount: d.childrenCount ?? null,
        currentCountry: cleanNullableStr(d.currentCountry),
        currentCity: cleanNullableStr(d.currentCity),
        currentAddress: cleanNullableStr(d.currentAddress),
        emergencyContactName: cleanNullableStr(d.emergencyContactName),
        emergencyContactRelation: cleanNullableStr(d.emergencyContactRelation),
        emergencyContactPhone: cleanNullableStr(d.emergencyContactPhone),
        passportIssueDate: cleanNullableStr(d.passportIssueDate),
        passportExpiryDate: cleanNullableStr(d.passportExpiryDate),
        passportIssuePlace: cleanNullableStr(d.passportIssuePlace),
        secondaryProfession: cleanNullableStr(d.secondaryProfession),
        previousCountries: cleanNullableStr(d.previousCountries),
        educationLevel: cleanNullableStr(d.educationLevel),
        availabilityToTravel: cleanNullableStr(d.availabilityToTravel),
        hasDrivingLicense: Boolean(d.hasDrivingLicense),
        serviceDeliveryType: d.serviceDeliveryType ?? null,
        arabicLevel: cleanNullableStr(d.arabicLevel),
        englishLevel: cleanNullableStr(d.englishLevel),
        otherLanguages: cleanNullableStr(d.otherLanguages),
        applicantNotes: cleanNullableStr(d.applicantNotes),
        hasVideo,
        internalInterviewScore: null,
        internalInterviewNotes: null,
        medicalStatus,
        status: "UNDER_REVIEW" as const,
        pipelineStage: "RAW_FILES" as const,
        intakeSource: requestedSource,
        uploadedByDelegateName: isDelegate ? req.auth!.user.fullName : null,
        uploadedByUserId: req.auth!.userId,
        intakeToken: null,
        trackingToken: `TRK-${candCode}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
        verifiedByUserId: null,
        verifiedAt: null,
        hasOperationalBlock: false,
        operationalBlockReason: null,
        isHidden: false,
        hiddenAt: null,
        hiddenByUserId: null,
        cvMarkdown,
        cvFileName: cleanFileName,
        documentIds: [docId],
        createdAt: now,
        updatedAt: now,
      };
      store.candidates.unshift(cand);
      notifyNewCandidateAdded(cand, req.auth!.user.fullName, req.auth!.userId);
      recordEntityActivity({
        entityType: "candidate",
        entityId: cand.id,
        actionType: "CANDIDATE_UPLOADED",
        summaryAr: `إضافة ملف مرشح (${cand.code}) عبر رفع السيرة الذاتية — تتبع: ${cand.trackingToken}`,
        actorId: req.auth!.userId,
        actorName: req.auth!.user.fullName,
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

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "CANDIDATE_CV_UPLOADED_AND_PARSED",
        entityName: "Candidate",
        entityId: cand.id,
        ipAddress: getClientIp(req),
        newValues: {
          code: cand.code,
          fullName: cand.fullName,
          fileName: doc.fileName,
          driveArchived: Boolean(doc.driveFileId),
          markdownParsed: Boolean(cvMarkdown),
          extractedFields: extracted.extractedFields,
          experienceSource: extracted.experienceSource,
          experienceCalculationNote: extracted.experienceCalculationNote || null,
        },
      });
      saveStore();
      void dispatchEventNotification({
        eventKey: "CV_PARSED",
        titleAr: "اكتمل تفريغ سيرة ذاتية للمراجعة",
        titleEn: "CV Parsed for Review",
        bodyAr: `تم استخراج ${extracted.extractedFields.length} حقول صريحة للمرشح (${cand.code}) بانتظار المراجعة اليدوية.`,
        bodyEn: `Extracted ${extracted.extractedFields.length} explicit fields for candidate (${cand.code}). Ready for manual review.`,
        excludeUserId: req.auth!.userId,
        countryScope: cand.nationality,
        deepLinkUrl: `/?section=candidates&highlight=${encodeURIComponent(cand.code)}`,
        sourceKey: `cv-parsed-${cand.id}`,
        highlight: cand.code,
      });
      res.status(201).json({ candidate: sanitizeCandidate(cand), document: doc });
    } catch (err) {
      next(err);
    }
  });

  router.post("/candidates", requireAuth, async (req, res, next) => {
    try {
      const schema = z.object({
        fullName: z.string().trim().min(2),
        nationality: z.string().trim().max(120).optional().default(""),
        profession: z.string().trim().max(120).optional().default(""),
        dateOfBirth: z.string().trim().max(32).optional().default(""),
        religion: z.string().trim().max(80).optional().default(""),
        passportNumber: z.string().trim().max(30).optional().default(""),
        experienceYears: z.number().min(0).max(40).nullable().optional(),
        gccExperience: z.boolean().optional().default(false),
        skills: z.array(z.string()).default([]),
        expectedSalarySar: z.number().min(0).max(25000).nullable().optional(),
        heightCm: z.number().nullable().optional(),
        weightKg: z.number().nullable().optional(),
        cvSource: z.string().trim().max(120).optional().default(""),
        hasVideo: z.boolean().default(false),
        medicalStatus: z.enum(["PENDING", "FIT", "UNFIT"]).nullable().optional(),
        cvMarkdown: z.string().max(40000).optional(),
        cvFile: cvAttachmentSchema.nullable().optional(),
        ...EXTRA_CANDIDATE_ZOD_FIELDS,
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات المرشح غير مكتملة أو غير صالحة");

      // Any staff member can add a candidate when uploading a CV; otherwise require candidates:manage
      if (!parsed.data.cvFile) {
        assertPerm(req.auth!, ["candidates:manage"]);
      }

      const countryScope = getEffectiveCountryScope(req.auth!);
      if (countryScope && parsed.data.nationality && !matchesCountryScope(parsed.data.nationality, countryScope)) {
        throw new AuthorizationError(
          `لا يُسمح بإضافة مرشح لجنسية (${parsed.data.nationality}) خارج نطاق بلدك المخصص (${countryScope})`
        );
      }

      const store = getStore();
      let cvBuf: Buffer | null = null;
      let cvSha256: string | null = null;
      if (parsed.data.cvFile) {
        const allowedExts = /\.(pdf|docx|doc|txt|csv|png|jpg|jpeg|webp)$/i;
        if (!allowedExts.test(parsed.data.cvFile.fileName)) {
          throw new ValidationError("صيغة ملف السيرة الذاتية غير مسموح بها أمنياً");
        }
        cvBuf = Buffer.from(parsed.data.cvFile.contentBase64, "base64");
        if (cvBuf.length === 0 || cvBuf.length > 5 * 1024 * 1024) {
          throw new ValidationError("حجم السيرة الذاتية يتجاوز الحد الأقصى (5MB)");
        }
        cvSha256 = crypto.createHash("sha256").update(cvBuf).digest("hex");
      }

      const dup = findDuplicateCandidate(store, {
        contentSha256: cvSha256,
        passportNumber: parsed.data.passportNumber,
        fullName: parsed.data.fullName,
        dateOfBirth: parsed.data.dateOfBirth,
        nationality: parsed.data.nationality,
      });
      if (dup) {
        throw new ConcurrencyConflictError(
          `لا يمكن الحفظ لوجود سجل مكرر: ${dup.reasonAr}`
        );
      }

      const candSeqManual = await allocateNextCodeNumber("candidate");
      const now = new Date().toISOString();
      const candId = crypto.randomUUID();
      const documentIds: string[] = [];
      let uploadedDoc: ProtectedDocument | null = null;

      if (parsed.data.cvFile && cvBuf && cvSha256) {
        const docId = crypto.randomUUID();
        const safeMime = resolveSafeMimeType(parsed.data.cvFile.fileName) || "application/octet-stream";
        const safeDriveLink = sanitizeSafeHttpsUrl(parsed.data.cvFile.driveWebViewLink);
        uploadedDoc = {
          id: docId,
          entityType: "CANDIDATE",
          entityId: candId,
          docType: "CV",
          fileName: parsed.data.cvFile.fileName.replace(/[^\w.\-\u0600-\u06FF ]/g, "_"),
          mimeType: safeMime,
          sizeBytes: cvBuf.length,
          contentSha256: cvSha256,
          driveFileId: parsed.data.cvFile.driveFileId || null,
          driveWebViewLink: safeDriveLink,
          driveArchivedAt: parsed.data.cvFile.driveFileId ? now : null,
          driveAccountEmail: parsed.data.cvFile.driveAccountEmail || null,
          uploadedByUserId: req.auth!.userId,
          createdAt: now,
        };
        store.documents.unshift({ ...uploadedDoc, contentBase64: parsed.data.cvFile.contentBase64 });
        documentIds.push(docId);
        store.documentAccessLogs.unshift({
          id: crypto.randomUUID(),
          documentId: docId,
          userId: req.auth!.userId,
          userName: req.auth!.user.fullName,
          action: "UPLOAD",
          ipAddress: getClientIp(req),
          createdAt: now,
        });
      }

      const age = parsed.data.dateOfBirth ? computeAgeFromDob(parsed.data.dateOfBirth) : 0;
      const cvMarkdown =
        parsed.data.cvMarkdown?.trim() ||
        buildStructuredCvMarkdown({
          fullName: parsed.data.fullName,
          profession: parsed.data.profession || null,
          nationality: parsed.data.nationality || null,
          religion: parsed.data.religion || null,
          dateOfBirth: parsed.data.dateOfBirth || null,
          age: age || null,
          experienceYears: parsed.data.experienceYears ?? null,
          gccExperience: parsed.data.gccExperience,
          expectedSalarySar: parsed.data.expectedSalarySar ?? null,
          heightCm: parsed.data.heightCm ?? null,
          weightKg: parsed.data.weightKg ?? null,
          medicalStatus: parsed.data.medicalStatus ?? null,
          hasVideo: parsed.data.hasVideo,
          skills: parsed.data.skills,
          fileName: uploadedDoc?.fileName || null,
        });

      const candCodeManual = `CND-${new Date().getFullYear()}-${candSeqManual}`;
      const isDelegateManual = req.auth!.roles.includes("Representative") || Boolean(req.auth!.user.delegateCountry);
      const cand = {
        id: candId,
        code: candCodeManual,
        fullName: parsed.data.fullName,
        nationality: parsed.data.nationality,
        profession: parsed.data.profession,
        dateOfBirth: parsed.data.dateOfBirth,
        age,
        religion: parsed.data.religion,
        passportMasked: maskPassportNumber(parsed.data.passportNumber),
        encryptedPassport: encryptSensitiveField(parsed.data.passportNumber),
        experienceYears: parsed.data.experienceYears ?? 0,
        gccExperience: parsed.data.gccExperience,
        skills: parsed.data.skills,
        expectedSalarySar: parsed.data.expectedSalarySar ?? 0,
        heightCm: parsed.data.heightCm ?? null,
        weightKg: parsed.data.weightKg ?? null,
        cvSource: parsed.data.cvSource,
        email: cleanNullableStr(parsed.data.email),
        phone: cleanNullableStr(parsed.data.phone),
        whatsapp: cleanNullableStr(parsed.data.whatsapp) || cleanNullableStr(parsed.data.phone),
        gender: parsed.data.gender ?? null,
        placeOfBirth: cleanNullableStr(parsed.data.placeOfBirth),
        maritalStatus: cleanNullableStr(parsed.data.maritalStatus),
        childrenCount: parsed.data.childrenCount ?? null,
        currentCountry: cleanNullableStr(parsed.data.currentCountry),
        currentCity: cleanNullableStr(parsed.data.currentCity),
        currentAddress: cleanNullableStr(parsed.data.currentAddress),
        emergencyContactName: cleanNullableStr(parsed.data.emergencyContactName),
        emergencyContactRelation: cleanNullableStr(parsed.data.emergencyContactRelation),
        emergencyContactPhone: cleanNullableStr(parsed.data.emergencyContactPhone),
        passportIssueDate: cleanNullableStr(parsed.data.passportIssueDate),
        passportExpiryDate: cleanNullableStr(parsed.data.passportExpiryDate),
        passportIssuePlace: cleanNullableStr(parsed.data.passportIssuePlace),
        secondaryProfession: cleanNullableStr(parsed.data.secondaryProfession),
        previousCountries: cleanNullableStr(parsed.data.previousCountries),
        educationLevel: cleanNullableStr(parsed.data.educationLevel),
        availabilityToTravel: cleanNullableStr(parsed.data.availabilityToTravel),
        hasDrivingLicense: Boolean(parsed.data.hasDrivingLicense),
        serviceDeliveryType: parsed.data.serviceDeliveryType ?? null,
        arabicLevel: cleanNullableStr(parsed.data.arabicLevel),
        englishLevel: cleanNullableStr(parsed.data.englishLevel),
        otherLanguages: cleanNullableStr(parsed.data.otherLanguages),
        applicantNotes: cleanNullableStr(parsed.data.applicantNotes),
        hasVideo: parsed.data.hasVideo,
        internalInterviewScore: null,
        internalInterviewNotes: null,
        medicalStatus: parsed.data.medicalStatus ?? null,
        status: "UNDER_REVIEW" as const,
        pipelineStage: "RAW_FILES" as const,
        intakeSource: isDelegateManual ? ("DELEGATE_UPLOAD" as const) : ("MANUAL" as const),
        uploadedByDelegateName: isDelegateManual ? req.auth!.user.fullName : null,
        uploadedByUserId: req.auth!.userId,
        intakeToken: null,
        trackingToken: `TRK-${candCodeManual}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
        verifiedByUserId: null,
        verifiedAt: null,
        hasOperationalBlock: false,
        operationalBlockReason: null,
        isHidden: false,
        hiddenAt: null,
        hiddenByUserId: null,
        cvMarkdown,
        cvFileName: uploadedDoc?.fileName || null,
        documentIds,
        createdAt: now,
        updatedAt: now,
      };
      store.candidates.unshift(cand);
      notifyNewCandidateAdded(cand, req.auth!.user.fullName, req.auth!.userId);
      recordEntityActivity({
        entityType: "candidate",
        entityId: cand.id,
        actionType: "CANDIDATE_CREATED",
        summaryAr: `إنشاء ملف مرشح (${cand.code}) — تتبع: ${cand.trackingToken}`,
        actorId: req.auth!.userId,
        actorName: req.auth!.user.fullName,
      });
      recordEntityActivity({
        entityType: "candidate",
        entityId: cand.id,
        actionType: "CANDIDATE_UPLOADED",
        summaryAr: `إضافة ملف مرشح (${cand.code}) عبر رفع السيرة الذاتية — تتبع: ${cand.trackingToken}`,
        actorId: req.auth!.userId,
        actorName: req.auth!.user.fullName,
      });
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "CANDIDATE_CREATED",
        entityName: "Candidate",
        entityId: cand.id,
        ipAddress: getClientIp(req),
        newValues: { code: cand.code, fullName: cand.fullName, nationality: cand.nationality, profession: cand.profession },
      });
      saveStore();
      res.status(201).json({ candidate: sanitizeCandidate(cand), document: uploadedDoc });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/candidates/:id", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["candidates:manage"]);
      const schema = z.object({
        fullName: z.string().trim().min(2).max(200).optional(),
        nationality: z.string().trim().max(120).optional(),
        profession: z.string().trim().max(120).optional(),
        dateOfBirth: z.string().trim().max(32).optional(),
        religion: z.string().trim().max(80).optional(),
        passportNumber: z.string().trim().min(3).max(40).optional(),
        experienceYears: z.number().min(0).max(60).optional(),
        gccExperience: z.boolean().optional(),
        skills: z.array(z.string()).optional(),
        expectedSalarySar: z.number().min(0).max(100000).optional(),
        heightCm: z.number().min(80).max(250).nullable().optional(),
        weightKg: z.number().min(25).max(220).nullable().optional(),
        cvSource: z.string().trim().max(200).optional(),
        cvMarkdown: z.string().max(40000).optional(),
        isHidden: z.boolean().optional(),
        hasVideo: z.boolean().optional(),
        medicalStatus: z.enum(["PENDING", "FIT", "UNFIT"]).nullable().optional(),
        status: z
          .enum(["UNDER_REVIEW", "AVAILABLE_FOR_MATCHING", "REJECTED_INTERNALLY", "WITHDRAWN"])
          .optional(),
        ...EXTRA_CANDIDATE_ZOD_FIELDS,
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError(formatCandidateZodError(parsed.error));

      const store = getStore();
      const cand = store.candidates.find((c) => c.id === req.params.id);
      if (!cand) throw new NotFoundError("المرشح");
      if (!isCandidateInCountryScope(cand, req.auth!)) {
        throw new AuthorizationError("هذا المرشح خارج النطاق الجغرافي المصرح لحسابك");
      }

      const countryScope = getEffectiveCountryScope(req.auth!);
      const masking = getEffectiveFieldMasking(req.auth!);
      if (countryScope && !matchesCountryScope(cand.nationality, countryScope)) {
        throw new AuthorizationError("لا تملك صلاحية تعديل مرشح خارج نطاق بلدك المخصص");
      }

      const expectedUpdatedAt =
        req.headers["x-expected-updated-at"]?.toString().trim() ||
        (typeof req.body?.expectedUpdatedAt === "string" ? req.body.expectedUpdatedAt.trim() : "");
      if (expectedUpdatedAt && cand.updatedAt && cand.updatedAt !== expectedUpdatedAt) {
        throw new ConcurrencyConflictError(
          "تعارض مزامنة: تم تعديل ملف المرشح على الخادم من مستخدم آخر أثناء انقطاع الاتصال. يرجى مراجعة البيانات المحدثة."
        );
      }

      const d = parsed.data;
      if (countryScope && d.nationality && !matchesCountryScope(d.nationality, countryScope)) {
        throw new AuthorizationError(`لا يمكن تغيير جنسية المرشح إلى جنسية خارج نطاقك (${countryScope})`);
      }
      if (
        d.status === "AVAILABLE_FOR_MATCHING" &&
        (cand.pipelineStage || "APPROVED_MATCHING") !== "APPROVED_MATCHING"
      ) {
        throw new ValidationError(
          "لا يمكن نقل المرشح إلى «متاح للمطابقة» قبل إتمام الفحص والاعتماد النهائي من قسم الملفات الخام"
        );
      }

      const dup = findDuplicateCandidate(store, {
        passportNumber: d.passportNumber || null,
        fullName: d.fullName || cand.fullName,
        dateOfBirth: d.dateOfBirth || cand.dateOfBirth,
        nationality: d.nationality || cand.nationality,
        excludeCandidateId: cand.id,
      });
      if (dup) {
        throw new ConcurrencyConflictError(`يتعارض التعديل مع سجل موجود مسبقاً: ${dup.reasonAr}`);
      }

      const oldValues = {
        fullName: cand.fullName,
        nationality: cand.nationality,
        profession: cand.profession,
        expectedSalarySar: cand.expectedSalarySar,
        medicalStatus: cand.medicalStatus ?? null,
        status: cand.status,
        isHidden: Boolean(cand.isHidden),
      };

      if (d.fullName !== undefined) cand.fullName = d.fullName;
      if (d.nationality !== undefined) cand.nationality = d.nationality;
      if (d.profession !== undefined) cand.profession = d.profession;
      if (d.dateOfBirth !== undefined) {
        const normDob = normalizeIsoDateString(d.dateOfBirth);
        cand.dateOfBirth = normDob;
        cand.age = computeAgeFromDob(normDob);
      }
      if (d.religion !== undefined) cand.religion = d.religion;
      if (d.passportNumber !== undefined) {
        cand.passportMasked = maskPassportNumber(d.passportNumber);
        cand.encryptedPassport = encryptSensitiveField(d.passportNumber);
      }
      if (d.experienceYears !== undefined) cand.experienceYears = d.experienceYears;
      if (d.gccExperience !== undefined) cand.gccExperience = d.gccExperience;
      if (d.skills !== undefined) cand.skills = d.skills;
      if (d.expectedSalarySar !== undefined && !masking.hideFinancialAmounts) {
        cand.expectedSalarySar = d.expectedSalarySar;
      }
      if (d.heightCm !== undefined) cand.heightCm = d.heightCm;
      if (d.weightKg !== undefined) cand.weightKg = d.weightKg;
      if (d.cvSource !== undefined && !masking.hideSponsorDetails) {
        cand.cvSource = d.cvSource;
      }
      if (d.cvMarkdown !== undefined) {
        cand.cvMarkdown = d.cvMarkdown.trim() || null;
      }
      if (d.isHidden !== undefined) {
        cand.isHidden = d.isHidden;
        cand.hiddenAt = d.isHidden ? new Date().toISOString() : null;
        cand.hiddenByUserId = d.isHidden ? req.auth!.userId : null;
      }
      if (d.hasVideo !== undefined) cand.hasVideo = d.hasVideo;
      if (d.medicalStatus !== undefined) cand.medicalStatus = d.medicalStatus;
      if (d.gender !== undefined) cand.gender = d.gender;
      if (d.placeOfBirth !== undefined) cand.placeOfBirth = cleanNullableStr(d.placeOfBirth);
      if (d.maritalStatus !== undefined) cand.maritalStatus = cleanNullableStr(d.maritalStatus);
      if (d.childrenCount !== undefined) cand.childrenCount = d.childrenCount;
      if (d.phone !== undefined) cand.phone = cleanNullableStr(d.phone);
      if (d.whatsapp !== undefined) cand.whatsapp = cleanNullableStr(d.whatsapp);
      if (d.email !== undefined) cand.email = cleanNullableStr(d.email);
      if (d.currentCountry !== undefined) cand.currentCountry = cleanNullableStr(d.currentCountry);
      if (d.currentCity !== undefined) cand.currentCity = cleanNullableStr(d.currentCity);
      if (d.currentAddress !== undefined) cand.currentAddress = cleanNullableStr(d.currentAddress);
      if (d.emergencyContactName !== undefined) cand.emergencyContactName = cleanNullableStr(d.emergencyContactName);
      if (d.emergencyContactRelation !== undefined) cand.emergencyContactRelation = cleanNullableStr(d.emergencyContactRelation);
      if (d.emergencyContactPhone !== undefined) cand.emergencyContactPhone = cleanNullableStr(d.emergencyContactPhone);
      if (d.passportIssueDate !== undefined) cand.passportIssueDate = cleanNullableStr(d.passportIssueDate);
      if (d.passportExpiryDate !== undefined) cand.passportExpiryDate = cleanNullableStr(d.passportExpiryDate);
      if (d.passportIssuePlace !== undefined) cand.passportIssuePlace = cleanNullableStr(d.passportIssuePlace);
      if (d.secondaryProfession !== undefined) cand.secondaryProfession = cleanNullableStr(d.secondaryProfession);
      if (d.previousCountries !== undefined) cand.previousCountries = cleanNullableStr(d.previousCountries);
      if (d.educationLevel !== undefined) cand.educationLevel = cleanNullableStr(d.educationLevel);
      if (d.availabilityToTravel !== undefined) cand.availabilityToTravel = cleanNullableStr(d.availabilityToTravel);
      if (d.hasDrivingLicense !== undefined) cand.hasDrivingLicense = d.hasDrivingLicense;
      if (d.serviceDeliveryType !== undefined) cand.serviceDeliveryType = d.serviceDeliveryType;
      if (d.arabicLevel !== undefined) cand.arabicLevel = cleanNullableStr(d.arabicLevel);
      if (d.englishLevel !== undefined) cand.englishLevel = cleanNullableStr(d.englishLevel);
      if (d.otherLanguages !== undefined) cand.otherLanguages = cleanNullableStr(d.otherLanguages);
      if (d.applicantNotes !== undefined) cand.applicantNotes = cleanNullableStr(d.applicantNotes);
      if (d.status !== undefined && cand.status !== "RESERVED" && cand.status !== "HIRED") {
        cand.status = d.status;
      }
      cand.updatedAt = new Date().toISOString();

      // Step 3.4: Candidate Withdrawal or Medical Unfit Risk Alert for active reservations / open offers
      const becameWithdrawn = oldValues.status !== "WITHDRAWN" && cand.status === "WITHDRAWN";
      const becameMedicalUnfit = oldValues.medicalStatus !== "UNFIT" && cand.medicalStatus === "UNFIT";
      if (becameWithdrawn || becameMedicalUnfit) {
        const affectedReservations = store.reservations.filter(
          (rv) => rv.candidateId === cand.id && rv.status === "ACTIVE"
        );
        const affectedOffers = store.offers.filter(
          (o) => o.candidateId === cand.id && ["OFFERED", "INTERVIEW_SCHEDULED"].includes(o.status)
        );
        for (const rv of affectedReservations) {
          const reqObj = store.requests.find((r) => r.id === rv.requestId);
          const cust = store.customers.find((c) => c.id === rv.customerId);
          const recipients = Array.from(
            new Set([
              ...(reqObj?.assignedUserId ? [reqObj.assignedUserId] : []),
              ...getRequestManagerUserIds(store, cand.nationality),
            ])
          );
          createNotification({
            userIds: recipients,
            titleAr: becameMedicalUnfit
              ? `تنبيه طبي عاجل: عدم لياقة مرشح محجوز (${rv.code})`
              : `تنبيه عاجل: انسحاب مرشح محجوز (${rv.code})`,
            titleEn: becameMedicalUnfit
              ? `Urgent Medical Alert: Reserved Candidate Unfit (${rv.code})`
              : `Urgent Alert: Reserved Candidate Withdrawn (${rv.code})`,
            bodyAr: `تغيّرت حالة المرشح/ـة ${cand.fullName} المرتبط بالحجز ${rv.code} للعميل ${
              cust ? cust.companyName || cust.fullName : "-"
            } (${becameMedicalUnfit ? "غير لائق طبياً" : "منسحب"}). يرجى مراجعة الحجز وتحرير الكمية لترشيح بديل فوري.`,
            bodyEn: `Reserved candidate ${cand.fullName} (${rv.code}) changed to ${
              becameMedicalUnfit ? "Medically Unfit" : "Withdrawn"
            }. Review reservation and nominate a replacement.`,
            priority: "URGENT",
            category: "CANDIDATE_RISK",
            linkedSection: "matching",
            isSystemSmartAlert: true,
            sourceKey: `cand-risk-rv:${rv.id}:${becameMedicalUnfit ? "unfit" : "withdrawn"}`,
            actionTarget: {
              section: "matching",
              tab: "reservations",
              highlight: rv.code,
              reservationId: rv.id,
              requestId: rv.requestId,
              lineItemId: rv.lineItemId,
            },
          });
        }
        for (const off of affectedOffers) {
          const reqObj = store.requests.find((r) => r.id === off.requestId);
          const recipients = Array.from(
            new Set([
              off.offeredByUserId,
              ...(reqObj?.assignedUserId ? [reqObj.assignedUserId] : []),
              ...getRequestManagerUserIds(store, cand.nationality),
            ])
          );
          createNotification({
            userIds: recipients,
            titleAr: `تنبيه مرشح بعرض مفتوح (${off.code}) — ${becameMedicalUnfit ? "غير لائق طبياً" : "منسحب"}`,
            titleEn: `Open Offer Candidate Alert (${off.code}) — ${becameMedicalUnfit ? "Medically Unfit" : "Withdrawn"}`,
            bodyAr: `المرشح/ـة ${cand.fullName} في العرض المفتوح ${off.code} أصبح ${
              becameMedicalUnfit ? "غير لائق طبياً" : "منسحباً"
            }. يرجى ترشيح بديل متاح للطلب ${reqObj?.code || ""}.`,
            bodyEn: `Candidate ${cand.fullName} on open offer ${off.code} is now ${
              becameMedicalUnfit ? "Medically Unfit" : "Withdrawn"
            }. Nominate an available replacement for ${reqObj?.code || ""}.`,
            priority: "HIGH",
            category: "CANDIDATE_RISK",
            linkedSection: "matching",
            isSystemSmartAlert: true,
            sourceKey: `cand-risk-off:${off.id}:${becameMedicalUnfit ? "unfit" : "withdrawn"}`,
            actionTarget: {
              section: "matching",
              tab: "match",
              requestId: off.requestId,
              lineItemId: off.lineItemId,
              highlight: reqObj?.code || off.code,
            },
          });
        }
      }

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "CANDIDATE_UPDATED",
        entityName: "Candidate",
        entityId: cand.id,
        ipAddress: getClientIp(req),
        oldValues,
        newValues: {
          fullName: cand.fullName,
          nationality: cand.nationality,
          profession: cand.profession,
          expectedSalarySar: cand.expectedSalarySar,
          medicalStatus: cand.medicalStatus,
          status: cand.status,
        },
      });
      saveStore();
      if (oldValues.status !== cand.status || oldValues.medicalStatus !== cand.medicalStatus) {
        void dispatchEventNotification({
          eventKey: "CANDIDATE_STATUS_CHANGE",
          titleAr: `تحديث حالة مرشح (${cand.code})`,
          titleEn: `Candidate Status Updated (${cand.code})`,
          bodyAr: `تم تغيير حالة الملف ${cand.code} (${cand.status}${cand.medicalStatus ? ` • طبي: ${cand.medicalStatus}` : ""}).`,
          bodyEn: `Candidate ${cand.code} updated to ${cand.status}${cand.medicalStatus ? ` • Medical: ${cand.medicalStatus}` : ""}.`,
          excludeUserId: req.auth!.userId,
          countryScope: cand.nationality,
          deepLinkUrl: `/?section=candidates&highlight=${encodeURIComponent(cand.code)}`,
          sourceKey: `cand-status-${cand.id}-${cand.status}-${cand.medicalStatus || "none"}-${cand.updatedAt}`,
          highlight: cand.code,
        });
      }
      res.json({ candidate: sanitizeCandidate(cand) });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/candidates/:id/visibility", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["candidates:manage"]);
      const parsed = z.object({ isHidden: z.boolean() }).safeParse(req.body);
      if (!parsed.success) throw new ValidationError("يرجى تحديد حالة الإخفاء أو الإظهار");

      const store = getStore();
      const cand = store.candidates.find((c) => c.id === req.params.id);
      if (!cand) throw new NotFoundError("المرشح");
      if (!isCandidateInCountryScope(cand, req.auth!)) {
        throw new AuthorizationError("هذا المرشح خارج النطاق الجغرافي المصرح لحسابك");
      }

      const countryScope = getEffectiveCountryScope(req.auth!);
      if (countryScope && !matchesCountryScope(cand.nationality, countryScope)) {
        throw new AuthorizationError("لا تملك صلاحية تعديل ظهور مرشح خارج نطاق بلدك المخصص");
      }

      const prevHidden = Boolean(cand.isHidden);
      cand.isHidden = parsed.data.isHidden;
      cand.hiddenAt = parsed.data.isHidden ? new Date().toISOString() : null;
      cand.hiddenByUserId = parsed.data.isHidden ? req.auth!.userId : null;
      cand.updatedAt = new Date().toISOString();

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: parsed.data.isHidden ? "CANDIDATE_HIDDEN" : "CANDIDATE_UNHIDDEN",
        entityName: "Candidate",
        entityId: cand.id,
        ipAddress: getClientIp(req),
        oldValues: { isHidden: prevHidden },
        newValues: { isHidden: cand.isHidden, code: cand.code, fullName: cand.fullName },
      });
      saveStore();
      res.json({ candidate: sanitizeCandidate(cand) });
    } catch (err) {
      next(err);
    }
  });

  router.post("/candidates/:id/propose-client", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["candidates:manage", "requests:manage"]);
      const parsed = z
        .object({
          requestId: z.string().min(1),
          lineItemId: z.string().min(1),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("يرجى تحديد طلب العميل والبند المطلوب للترشيح");
      }

      const { requestId, lineItemId } = parsed.data;
      const candidateId = req.params.id;

      const offer = await withOrderedLocks(
        [
          { entity: "RecruitmentRequest", id: requestId },
          { entity: "RequestLineItem", id: lineItemId },
          { entity: "Candidate", id: candidateId },
        ],
        async () => {
          const store = getStore();
          const cand = store.candidates.find((c) => c.id === candidateId);
          if (!cand) throw new NotFoundError("المرشح");

          const countryScope = getEffectiveCountryScope(req.auth!);
          if (countryScope && !matchesCountryScope(cand.nationality, countryScope)) {
            throw new AuthorizationError("لا يمكنك ترشيح مرشح خارج نطاق بلدك المخصص");
          }

          if (cand.isHidden) {
            throw new ValidationError("لا يمكن ترشيح مرشح مخفي — يرجى إظهاره أولاً");
          }
          if (cand.status !== "AVAILABLE_FOR_MATCHING" || cand.hasOperationalBlock) {
            throw new ValidationError("المرشح غير متاح حالياً للمطابقة والترشيح");
          }
          const activeReservation = store.reservations.find(
            (r) => r.candidateId === cand.id && r.status === "ACTIVE"
          );
          if (activeReservation) {
            throw new ConcurrencyConflictError("المرشح مرتبط بحجز نشط بالفعل");
          }

          const reqObj = store.requests.find((r) => r.id === requestId);
          if (!reqObj) throw new NotFoundError("طلب الاستقدام");
          if (!isRequestInCountryScope(reqObj, req.auth!)) {
            throw new AuthorizationError("طلب الاستقدام خارج نطاق بلدك المخصص");
          }
          if (!["OPEN", "IN_PROGRESS", "PARTIALLY_FULFILLED"].includes(reqObj.status)) {
            throw new ValidationError("طلب الاستقدام مغلق أو مكتمل ولا يقبل ترشيحات جديدة");
          }

          const lineItem = reqObj.lineItems.find((li) => li.id === lineItemId);
          if (!lineItem) throw new NotFoundError("بند الطلب");
          if (countryScope && !matchesCountryScope(lineItem.nationality, countryScope)) {
            throw new AuthorizationError("بند الطلب خارج نطاق بلدك المخصص");
          }
          if (lineItem.quantities.ruq <= 0) {
            throw new ConcurrencyConflictError("اكتملت الكمية المتبقية (RUQ = 0) لهذا البند");
          }

          const dupOffer = store.offers.find(
            (o) =>
              o.requestId === reqObj.id &&
              o.lineItemId === lineItem.id &&
              o.candidateId === cand.id &&
              ["OFFERED", "INTERVIEW_SCHEDULED", "ACCEPTED_BY_CUSTOMER"].includes(o.status)
          );
          if (dupOffer) {
            throw new ConcurrencyConflictError(`المرشح مرشّح بالفعل على هذا الطلب (${dupOffer.code})`);
          }

          const evalRes = evaluateCandidateMatch(sanitizeCandidate(cand), lineItem);
          const offerSeq = await allocateNextCodeNumber("offer");
          const now = new Date().toISOString();
          const newOffer = {
            id: crypto.randomUUID(),
            code: `OFF-2026-${offerSeq}`,
            requestId: reqObj.id,
            lineItemId: lineItem.id,
            customerId: reqObj.customerId,
            candidateId: cand.id,
            status: "OFFERED" as const,
            offeredByUserId: req.auth!.userId,
            matchScore: evalRes.matchScore,
            matchReasons: evalRes.matchReasonsAr,
            mismatchReasons: evalRes.mismatchReasonsAr,
            feedbacks: [],
            softHoldUntil: null,
            scheduledInterviewAt: null,
            expiresAt: null,
            createdAt: now,
            updatedAt: now,
          };
          store.offers.unshift(newOffer);
          if (reqObj.status === "OPEN") {
            reqObj.status = "IN_PROGRESS";
            reqObj.updatedAt = now;
          }

          const customer = store.customers.find((c) => c.id === reqObj.customerId);
          appendAuditLog({
            actorUserId: req.auth!.userId,
            action: "CANDIDATE_PROPOSED_FROM_CARD",
            entityName: "CandidateOffer",
            entityId: newOffer.id,
            ipAddress: getClientIp(req),
            newValues: {
              offerCode: newOffer.code,
              candidateCode: cand.code,
              requestCode: reqObj.code,
              customerName: customer ? customer.companyName || customer.fullName : "",
              matchScore: evalRes.matchScore,
            },
          });
          saveStore();
          return newOffer;
        }
      );

      res.status(201).json({ offer });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/candidates/:id", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["candidates:manage"]);
      const store = getStore();
      const idx = store.candidates.findIndex((c) => c.id === req.params.id);
      if (idx === -1) throw new NotFoundError("المرشح");
      const cand = store.candidates[idx];
      const countryScope = getEffectiveCountryScope(req.auth!);
      if (countryScope && !matchesCountryScope(cand.nationality, countryScope)) {
        throw new AuthorizationError("لا تملك صلاحية حذف مرشح خارج نطاق بلدك المخصص");
      }
      if (cand.status === "RESERVED") {
        throw new ValidationError("لا يمكن حذف مرشح محجوز حالياً — يجب فك الحجز أولاً");
      }
      const protectedCustomerIds = new Set(
        store.customers.filter((c) => c.code === "CUS-2026-005").map((c) => c.id)
      );
      const protectedRequestIds = new Set(
        store.requests
          .filter((r) => r.code === "REQ-2026-090" || protectedCustomerIds.has(r.customerId))
          .map((r) => r.id)
      );
      const linkedToProtectedRecord =
        cand.code === "CUS-2026-005" ||
        cand.code === "REQ-2026-090" ||
        store.reservations.some(
          (r) =>
            r.candidateId === cand.id &&
            (protectedRequestIds.has(r.requestId) || protectedCustomerIds.has(r.customerId))
        ) ||
        store.offers.some(
          (o) =>
            o.candidateId === cand.id &&
            (protectedRequestIds.has(o.requestId) || protectedCustomerIds.has(o.customerId))
        ) ||
        store.interviews.some(
          (iv) =>
            iv.candidateId === cand.id &&
            (protectedRequestIds.has(iv.requestId) || protectedCustomerIds.has(iv.customerId))
        ) ||
        store.procedures.some(
          (pr) =>
            pr.candidateId === cand.id &&
            (protectedRequestIds.has(pr.requestId) || protectedCustomerIds.has(pr.customerId))
        );
      if (linkedToProtectedRecord) {
        throw new ValidationError(
          "سجل محمي: لا يمكن حذف مرشح مرتبط بالسجلات المحمية CUS-2026-005 أو REQ-2026-090"
        );
      }
      const clonedPayload = structuredClone(cand) as unknown as Record<string, unknown>;
      store.candidates.splice(idx, 1);
      const deletionReason = readOptionalDeleteReason(req);
      const binItem = moveToRecycleBin(store, {
        entityType: "CANDIDATE",
        entityId: cand.id,
        displayTitle: `${cand.fullName} (${cand.code})`,
        displaySubtitle: `${cand.profession} — ${cand.nationality}`,
        deletionReason: deletionReason || "حذف سجل مرشح من قاعدة المرشحين",
        countryHint: cand.nationality,
        deletedByUserId: req.auth!.userId,
        deletedByName: req.auth!.user.fullName,
        payload: clonedPayload,
      });
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "CANDIDATE_SOFT_DELETED",
        entityName: "Candidate",
        entityId: cand.id,
        ipAddress: getClientIp(req),
        oldValues: { code: cand.code, fullName: cand.fullName },
      });
      await saveStoreAndFlush();
      res.json({ success: true, recycleBinItem: binItem });
    } catch (err) {
      next(err);
    }
  });

  router.post("/candidates/:id/internal-interview", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["candidates:internal_interview:manage", "candidates:manage"]);
      const canConduct =
        req.auth!.isOwner || req.auth!.permissions.includes("candidates:internal_interview:manage");
      if (!canConduct) {
        throw new AuthorizationError("ليس لديك صلاحية إجراء المقابلة الداخلية");
      }

      const schema = z.object({
        score: z.number().min(0).max(100).optional(),
        notes: z.string().trim().optional().default(""),
        channel: z.string().trim().max(80).optional(),
        aiFollowUpEnabled: z.boolean().optional(),
        decision: z.enum(["NOTE_ONLY", "AVAILABLE_FOR_MATCHING", "REJECTED_INTERNALLY"]).optional().default("AVAILABLE_FOR_MATCHING"),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات المقابلة الداخلية غير صالحة");

      const store = getStore();
      const cand = store.candidates.find((c) => c.id === req.params.id);
      if (!cand) throw new NotFoundError("المرشح");
      if (!isCandidateInCountryScope(cand, req.auth!)) {
        throw new AuthorizationError("هذا المرشح خارج النطاق الجغرافي المصرح لحسابك");
      }
      if (cand.status === "RESERVED" || cand.status === "HIRED") {
        throw new ValidationError("لا يمكن تعديل تقييم المقابلة الداخلية لمرشح محجوز أو تم توظيفه بالفعل");
      }

      const now = new Date().toISOString();
      const oldStatus = cand.status;
      if (parsed.data.aiFollowUpEnabled !== undefined) {
        cand.aiFollowUpEnabled = parsed.data.aiFollowUpEnabled;
      }
      if (parsed.data.score !== undefined) {
        cand.internalInterviewScore = parsed.data.score;
      }
      if (parsed.data.channel) {
        cand.internalInterviewChannel = parsed.data.channel;
      }

      if (parsed.data.decision === "NOTE_ONLY") {
        if (parsed.data.notes.length < 2) {
          throw new ValidationError("يرجى كتابة ملاحظة المقابلة أو التواصل الخارجي");
        }
        if (!Array.isArray(cand.internalInterviewLogs)) cand.internalInterviewLogs = [];
        const logEntry = {
          id: crypto.randomUUID(),
          channel: parsed.data.channel || "تواصل خارجي",
          notes: parsed.data.notes,
          rating: parsed.data.score ?? null,
          authorUserId: req.auth!.userId,
          authorName: req.auth!.user.fullName,
          createdAt: now,
          updatedAt: null,
        };
        cand.internalInterviewLogs.unshift(logEntry);
        cand.internalInterviewNotes = parsed.data.notes;
        cand.updatedAt = now;
        recordEntityActivity({
          entityType: "candidate",
          entityId: cand.id,
          actionType: "CANDIDATE_INTERNAL_INTERVIEW_NOTE",
          summaryAr: `ملاحظة مقابلة داخلية (${logEntry.channel}): ${parsed.data.notes}`,
          actorId: req.auth!.userId,
          actorName: req.auth!.user.fullName,
        });
      } else if (parsed.data.decision === "REJECTED_INTERNALLY") {
        if (parsed.data.notes.length < 3) {
          throw new ValidationError("يرجى كتابة سبب الرفض الإلزامي قبل نقل المرشح إلى المرشحين الملغيين");
        }
        cand.preRejectStage = cand.pipelineStage || "RAW_FILES";
        cand.pipelineStage = "REJECTED_INTERNALLY";
        cand.status = "REJECTED_INTERNALLY";
        cand.rejectedAt = now;
        cand.rejectedByUserId = req.auth!.userId;
        cand.rejectedByName = req.auth!.user.fullName;
        cand.rejectionReason = parsed.data.notes;
        cand.internalInterviewNotes = parsed.data.notes;
        if (!Array.isArray(cand.internalInterviewLogs)) cand.internalInterviewLogs = [];
        cand.internalInterviewLogs.unshift({
          id: crypto.randomUUID(),
          channel: parsed.data.channel || "مقابلة داخلية (رفض)",
          notes: parsed.data.notes,
          rating: parsed.data.score ?? null,
          authorUserId: req.auth!.userId,
          authorName: req.auth!.user.fullName,
          createdAt: now,
          updatedAt: null,
        });
        cand.updatedAt = now;

        recordEntityActivity({
          entityType: "candidate",
          entityId: cand.id,
          actionType: "CANDIDATE_REJECTED_INTERNALLY",
          importance: "important",
          summaryAr: `رفض وإلغاء المرشح (${cand.code}) — السبب: ${parsed.data.notes}`,
          actorId: req.auth!.userId,
          actorName: req.auth!.user.fullName,
        });
        if (cand.uploadedByUserId && cand.uploadedByUserId !== req.auth!.userId) {
          createNotification({
            userIds: [cand.uploadedByUserId],
            titleAr: `تم رفض المرشح (${cand.code})`,
            titleEn: `Candidate Rejected (${cand.code})`,
            bodyAr: `تم رفض ${cand.fullName} من المقابلة الداخلية. السبب: ${parsed.data.notes}`,
            bodyEn: `${cand.fullName} was rejected internally. Reason: ${parsed.data.notes}`,
            priority: "HIGH",
            category: "CANDIDATE_REJECTED",
            linkedSection: "candidates",
            actionTarget: { section: "candidates", highlight: cand.code },
          });
        }
      } else {
        // AVAILABLE_FOR_MATCHING
        if (parsed.data.notes) {
          cand.internalInterviewNotes = parsed.data.notes;
          if (!Array.isArray(cand.internalInterviewLogs)) cand.internalInterviewLogs = [];
          cand.internalInterviewLogs.unshift({
            id: crypto.randomUUID(),
            channel: parsed.data.channel || "مقابلة داخلية (اعتماد)",
            notes: parsed.data.notes,
            rating: parsed.data.score ?? null,
            authorUserId: req.auth!.userId,
            authorName: req.auth!.user.fullName,
            createdAt: now,
            updatedAt: null,
          });
        }
        cand.pipelineStage = "APPROVED_MATCHING";
        cand.status = "AVAILABLE_FOR_MATCHING";
        cand.verifiedByUserId = req.auth!.userId;
        cand.verifiedAt = now;
        cand.updatedAt = now;

        recordEntityActivity({
          entityType: "candidate",
          entityId: cand.id,
          actionType: "CANDIDATE_APPROVED_TO_MATCHING",
          importance: "important",
          summaryAr: `اعتماد ونقل المرشح (${cand.code}) إلى متاح للمطابقة${cand.internalInterviewScore !== null ? ` (تقييم الاستجابة: ${cand.internalInterviewScore}/100)` : ""}`,
          actorId: req.auth!.userId,
          actorName: req.auth!.user.fullName,
        });
        if (cand.uploadedByUserId && cand.uploadedByUserId !== req.auth!.userId) {
          createNotification({
            userIds: [cand.uploadedByUserId],
            titleAr: `اعتماد المرشح (${cand.code}) للمطابقة`,
            titleEn: `Candidate Approved (${cand.code})`,
            bodyAr: `تم اعتماد ${cand.fullName} ونقله إلى متاح للمطابقة`,
            bodyEn: `${cand.fullName} is now available for matching`,
            priority: "MEDIUM",
            category: "CANDIDATE_APPROVED",
            linkedSection: "candidates",
            actionTarget: { section: "candidates", highlight: cand.code },
          });
        }
      }

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "CANDIDATE_INTERNAL_INTERVIEW_EVALUATED",
        entityName: "Candidate",
        entityId: cand.id,
        ipAddress: getClientIp(req),
        oldValues: { status: oldStatus },
        newValues: { status: cand.status, pipelineStage: cand.pipelineStage, score: cand.internalInterviewScore },
      });
      saveStore();
      res.json({ candidate: sanitizeCandidate(cand) });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/candidates/:id/internal-interview/logs/:logId", requireAuth, (req, res, next) => {
    try {
      const canConduct =
        req.auth!.isOwner || req.auth!.permissions.includes("candidates:internal_interview:manage");
      if (!canConduct) throw new AuthorizationError("ليس لديك صلاحية تعديل ملاحظات المقابلة الداخلية");
      const notes = String(req.body?.notes || "").trim();
      const channel = String(req.body?.channel || "").trim();
      if (notes.length < 2) throw new ValidationError("يرجى إدخال نص الملاحظة");

      const store = getStore();
      const cand = store.candidates.find((c) => c.id === req.params.id);
      if (!cand) throw new NotFoundError("المرشح");
      const log = (cand.internalInterviewLogs || []).find((l) => l.id === req.params.logId);
      if (!log) throw new NotFoundError("الملاحظة");

      log.notes = notes;
      if (channel) log.channel = channel;
      log.updatedAt = new Date().toISOString();
      cand.internalInterviewNotes = notes;
      cand.updatedAt = log.updatedAt;

      recordEntityActivity({
        entityType: "candidate",
        entityId: cand.id,
        actionType: "CANDIDATE_INTERVIEW_NOTE_EDITED",
        summaryAr: `تعديل ملاحظة مقابلة داخلية (${log.channel}): ${notes}`,
        actorId: req.auth!.userId,
        actorName: req.auth!.user.fullName,
      });
      saveStore();
      res.json({ candidate: sanitizeCandidate(cand) });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/candidates/:id/internal-interview/logs/:logId", requireAuth, (req, res, next) => {
    try {
      const canConduct =
        req.auth!.isOwner || req.auth!.permissions.includes("candidates:internal_interview:manage");
      if (!canConduct) throw new AuthorizationError("ليس لديك صلاحية حذف ملاحظات المقابلة الداخلية");

      const store = getStore();
      const cand = store.candidates.find((c) => c.id === req.params.id);
      if (!cand) throw new NotFoundError("المرشح");
      const idx = (cand.internalInterviewLogs || []).findIndex((l) => l.id === req.params.logId);
      if (idx === -1) throw new NotFoundError("الملاحظة");
      const removed = cand.internalInterviewLogs!.splice(idx, 1)[0];
      cand.internalInterviewNotes = cand.internalInterviewLogs![0]?.notes || null;
      cand.updatedAt = new Date().toISOString();

      recordEntityActivity({
        entityType: "candidate",
        entityId: cand.id,
        actionType: "CANDIDATE_INTERVIEW_NOTE_DELETED",
        summaryAr: `حذف ملاحظة مقابلة داخلية (${removed.channel})`,
        actorId: req.auth!.userId,
        actorName: req.auth!.user.fullName,
      });
      saveStore();
      res.json({ candidate: sanitizeCandidate(cand) });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/candidates/:id/ai-followup", requireAuth, (req, res, next) => {
    try {
      const canConduct =
        req.auth!.isOwner || req.auth!.permissions.includes("candidates:internal_interview:manage");
      if (!canConduct) throw new AuthorizationError("ليس لديك صلاحية تفعيل متابعة مساعد وسيط");
      const store = getStore();
      const cand = store.candidates.find((c) => c.id === req.params.id);
      if (!cand) throw new NotFoundError("المرشح");
      cand.aiFollowUpEnabled = Boolean(req.body?.aiFollowUpEnabled);
      cand.updatedAt = new Date().toISOString();
      recordEntityActivity({
        entityType: "candidate",
        entityId: cand.id,
        actionType: "CANDIDATE_AI_FOLLOWUP_TOGGLED",
        summaryAr: cand.aiFollowUpEnabled
          ? `تفعيل متابعة مساعد وسيط تلقائياً للمرشح (${cand.code})`
          : `إيقاف متابعة مساعد وسيط للمرشح (${cand.code})`,
        actorId: req.auth!.userId,
        actorName: req.auth!.user.fullName,
      });
      saveStore();
      res.json({ candidate: sanitizeCandidate(cand) });
    } catch (err) {
      next(err);
    }
  });

  router.post("/candidates/:id/restore", requireAuth, (req, res, next) => {
    try {
      const canManageRejected =
        req.auth!.isOwner || req.auth!.permissions.includes("candidates:rejected:manage");
      if (!canManageRejected) {
        throw new AuthorizationError("ليس لديك صلاحية استعادة المرشحين الملغيين أو المرفوضين");
      }
      const store = getStore();
      const cand = store.candidates.find((c) => c.id === req.params.id);
      if (!cand) throw new NotFoundError("المرشح");
      const now = new Date().toISOString();
      const targetStage = cand.pipelineStage === "REJECTED_QR" ? "INCOMING_QR" : "RAW_FILES";
      cand.pipelineStage = targetStage;
      cand.status = "UNDER_REVIEW";
      cand.rejectedAt = null;
      cand.rejectedByUserId = null;
      cand.rejectedByName = null;
      cand.rejectionReason = null;
      cand.autoDeleteAt = null;
      cand.updatedAt = now;

      recordEntityActivity({
        entityType: "candidate",
        entityId: cand.id,
        actionType: "CANDIDATE_RESTORED",
        importance: "important",
        summaryAr: `استعادة المرشح (${cand.code}) إلى ${targetStage === "INCOMING_QR" ? "طلبات الوارد QR" : "الملفات الخام"}`,
        actorId: req.auth!.userId,
        actorName: req.auth!.user.fullName,
      });
      saveStore();
      res.json({ candidate: sanitizeCandidate(cand) });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/candidates/:id/permanent", requireAuth, (req, res, next) => {
    try {
      const canManageRejected =
        req.auth!.isOwner || req.auth!.permissions.includes("candidates:rejected:manage");
      if (!canManageRejected) {
        throw new AuthorizationError("ليس لديك صلاحية الحذف النهائي للمرشحين الملغيين");
      }
      const store = getStore();
      const idx = store.candidates.findIndex((c) => c.id === req.params.id);
      if (idx === -1) throw new NotFoundError("المرشح");
      const cand = store.candidates[idx];
      if (cand.status === "RESERVED" || cand.status === "HIRED") {
        throw new ValidationError("لا يمكن حذف مرشح محجوز أو موظف نهائياً");
      }
      store.candidates.splice(idx, 1);
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "CANDIDATE_PERMANENTLY_DELETED",
        entityName: "Candidate",
        entityId: cand.id,
        ipAddress: getClientIp(req),
        oldValues: { code: cand.code, fullName: cand.fullName },
      });
      saveStore();
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  });

  router.post("/candidates/:id/reveal-passport", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["candidates:manage", "external:procedures:manage"]);
      const store = getStore();
      const cand = store.candidates.find((c) => c.id === req.params.id);
      if (!cand) throw new NotFoundError("المرشح");
      if (!isCandidateInCountryScope(cand, req.auth!)) {
        throw new AuthorizationError("هذا المرشح خارج النطاق الجغرافي المصرح لحسابك");
      }
      const countryScope = getEffectiveCountryScope(req.auth!);
      if (countryScope && !matchesCountryScope(cand.nationality, countryScope)) {
        throw new AuthorizationError("لا تملك صلاحية كشف رقم جواز مرشح خارج نطاق بلدك المخصص");
      }

      const plainPassport = decryptSensitiveField(cand.encryptedPassport);
      store.documentAccessLogs.unshift({
        id: crypto.randomUUID(),
        documentId: `passport:${cand.id}`,
        userId: req.auth!.userId,
        userName: req.auth!.user.fullName,
        action: "PASSPORT_REVEAL",
        ipAddress: getClientIp(req),
        createdAt: new Date().toISOString(),
      });
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "SENSITIVE_PASSPORT_ACCESSED",
        entityName: "Candidate",
        entityId: cand.id,
        ipAddress: getClientIp(req),
      });
      saveStore();
      res.json({ passportNumber: plainPassport });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // QR Intake Token Generator + 3-Stage Verification Pipeline Endpoints
  // -------------------------------------------------------------------------
  router.get("/candidates/intake-tokens", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["candidates:view", "candidates:manage"]);
      const store = getStore();
      res.json({ intakeTokens: store.intakeTokens || [] });
    } catch (err) {
      next(err);
    }
  });

  router.post("/candidates/intake-tokens", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["candidates:manage"]);
      const schema = z.object({
        labelAr: z.string().trim().min(2).max(120),
        delegateName: z.string().trim().max(120).nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات رابط الاستقبال غير صالحة");

      const store = getStore();
      if (!Array.isArray(store.intakeTokens)) store.intakeTokens = [];
      const token = `INT-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
      const record = {
        token,
        labelAr: parsed.data.labelAr,
        delegateName: parsed.data.delegateName?.trim() || null,
        createdByUserId: req.auth!.userId,
        createdAt: new Date().toISOString(),
        active: true,
      };
      store.intakeTokens.unshift(record);
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "CANDIDATE_INTAKE_QR_CREATED",
        entityName: "IntakeToken",
        entityId: token,
        ipAddress: getClientIp(req),
        newValues: { labelAr: record.labelAr, delegateName: record.delegateName },
      });
      saveStore();
      res.status(201).json({ intakeToken: record });
    } catch (err) {
      next(err);
    }
  });

  // Stage 1 -> Stage 2 (NEVER moves to APPROVED_MATCHING; strictly to RAW_FILES)
  router.post("/candidates/:id/qr-decision", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["candidates:manage"]);
      const decision = z.enum(["ACCEPT_TO_RAW", "REJECT"]).parse(req.body?.decision);
      const reason = String(req.body?.reason || "").trim();
      if (decision === "REJECT" && reason.length < 3) {
        throw new ValidationError("يرجى كتابة سبب رفض طلب الوارد QR");
      }
      const store = getStore();
      const cand = store.candidates.find((c) => c.id === req.params.id);
      if (!cand) throw new NotFoundError("المرشح");
      if (!isCandidateInCountryScope(cand, req.auth!)) {
        throw new AuthorizationError("هذا المرشح خارج النطاق الجغرافي المصرح لحسابك");
      }

      const stage = cand.pipelineStage || "APPROVED_MATCHING";
      if (stage !== "INCOMING_QR") {
        throw new ValidationError("هذا الإجراء متاح فقط لطلبات الوارد القادمة من بوابة QR");
      }

      const now = new Date().toISOString();
      if (decision === "ACCEPT_TO_RAW") {
        cand.pipelineStage = "RAW_FILES";
        cand.status = "UNDER_REVIEW";
        if (!cand.trackingToken) {
          cand.trackingToken = `TRK-${cand.code}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
        }
        recordEntityActivity({
          entityType: "candidate",
          entityId: cand.id,
          actionType: "CANDIDATE_QR_ACCEPTED_TO_RAW",
          summaryAr: `قبول طلب الوارد QR (${cand.code}) ونقله إلى الملفات الخام (بانتظار اعتماد الإدارة)`,
          actorId: req.auth!.userId,
          actorName: req.auth!.user.fullName,
        });
      } else {
        cand.pipelineStage = "REJECTED_QR";
        cand.status = "REJECTED_INTERNALLY";
        cand.preRejectStage = "INCOMING_QR";
        cand.rejectedAt = now;
        cand.rejectedByUserId = req.auth!.userId;
        cand.rejectedByName = req.auth!.user.fullName;
        cand.rejectionReason = reason;
        cand.autoDeleteAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();

        const msgText = `مرحباً ${cand.fullName}، نعتذر عن عدم قبول طلبكم (${cand.code}) في الوقت الحالي.\nسبب الرفض: ${reason}\nمكتب ${store.office?.nameAr || "وسيط التعاون للاستقدام"}`;
        if (cand.phone) {
          try {
            await sendWhatsAppMessage({
              phone: cand.phone,
              text: msgText,
              senderName: req.auth!.user.fullName,
            });
          } catch {
            // WhatsApp disconnected or unavailable: logged in entity_activity_logs below
          }
        }
        recordEntityActivity({
          entityType: "candidate",
          entityId: cand.id,
          actionType: "CANDIDATE_QR_REJECTED",
          importance: "important",
          summaryAr: `رفض طلب الوارد QR (${cand.code}) — سيتم الحذف التلقائي بعد 48 ساعة. السبب: ${reason}`,
          notes: `إشعار المرشح: ${cand.phone || cand.email || "مسجل في السجل"}`,
          actorId: req.auth!.userId,
          actorName: req.auth!.user.fullName,
        });
      }
      cand.updatedAt = now;

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: decision === "ACCEPT_TO_RAW" ? "CANDIDATE_QR_ACCEPTED_TO_RAW" : "CANDIDATE_QR_REJECTED",
        entityName: "Candidate",
        entityId: cand.id,
        ipAddress: getClientIp(req),
        newValues: { pipelineStage: cand.pipelineStage, status: cand.status, rejectionReason: cand.rejectionReason || null },
      });
      saveStore();
      res.json({ candidate: sanitizeCandidate(cand) });
    } catch (err) {
      next(err);
    }
  });

  // Duplicate Passport Check (Active Candidates + Recycle Bin)
  router.post("/candidates/:id/check-passport", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["candidates:view", "candidates:manage"]);
      const passportNumber = String(req.body?.passportNumber || "").trim();
      const store = getStore();
      const cand = store.candidates.find((c) => c.id === req.params.id);
      if (!cand) throw new NotFoundError("المرشح");
      if (!isCandidateInCountryScope(cand, req.auth!)) {
        throw new AuthorizationError("هذا المرشح خارج النطاق الجغرافي المصرح لحسابك");
      }

      let targetPassport = passportNumber;
      if (!targetPassport) {
        try {
          targetPassport = decryptSensitiveField(cand.encryptedPassport);
        } catch {
          targetPassport = "";
        }
      }
      if (!targetPassport) {
        res.json({ duplicate: false, reasonAr: null });
        return;
      }

      const norm = targetPassport.replace(/\s+/g, "").toUpperCase();
      for (const other of store.candidates) {
        if (other.id === cand.id) continue;
        try {
          const otherPlain = decryptSensitiveField(other.encryptedPassport).replace(/\s+/g, "").toUpperCase();
          if (otherPlain && otherPlain === norm) {
            res.json({
              duplicate: true,
              source: "ACTIVE",
              reasonAr: `رقم الجواز مسجل مسبقاً للمرشح ${other.fullName} (${other.code})`,
            });
            return;
          }
        } catch {
          // ignore
        }
      }

      const recycleDup = (store.recycleBin || []).find((item) => {
        if (item.entityType !== "CANDIDATE") return false;
        const enc = item.payload?.encryptedPassport;
        if (typeof enc !== "string") return false;
        try {
          return decryptSensitiveField(enc).replace(/\s+/g, "").toUpperCase() === norm;
        } catch {
          return false;
        }
      });

      if (recycleDup) {
        res.json({
          duplicate: true,
          source: "RECYCLE_BIN",
          reasonAr: `رقم الجواز موجود في سلة المهملات (${recycleDup.displayTitle})`,
        });
        return;
      }

      res.json({ duplicate: false, reasonAr: null });
    } catch (err) {
      next(err);
    }
  });

  // Stage 2 -> Stage 3 (Final Approval & Move to Available for Matching)
  router.post("/candidates/:id/approve-matching", requireAuth, (req, res, next) => {
    try {
      const canApprove =
        req.auth!.isOwner ||
        req.auth!.permissions.includes("candidates:approve_raw_to_matching");
      if (!canApprove) {
        throw new AuthorizationError("ليس لديك صلاحية الاعتماد النهائي للمرشحين — يتطلب اعتماد الإدارة");
      }

      const store = getStore();
      const cand = store.candidates.find((c) => c.id === req.params.id);
      if (!cand) throw new NotFoundError("المرشح");
      if (!isCandidateInCountryScope(cand, req.auth!)) {
        throw new AuthorizationError("هذا المرشح خارج النطاق الجغرافي المصرح لحسابك");
      }

      const schema = z.object({
        fullName: z.string().trim().min(2).max(200).optional(),
        nationality: z.string().trim().min(2).max(120).optional(),
        profession: z.string().trim().min(2).max(120).optional(),
        dateOfBirth: z.string().min(4).optional(),
        religion: z.string().trim().min(2).max(80).optional(),
        passportNumber: z.string().trim().min(4).max(30).optional(),
        experienceYears: z.number().min(0).max(40).optional(),
        skills: z.array(z.string()).optional(),
        heightCm: z.number().min(100).max(230).nullable().optional(),
        weightKg: z.number().min(30).max(180).nullable().optional(),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) throw new ValidationError("بيانات التحقق غير صالحة");
      const d = parsed.data;

      if (d.fullName) cand.fullName = d.fullName;
      if (d.nationality) cand.nationality = d.nationality;
      if (d.profession) cand.profession = d.profession;
      if (d.dateOfBirth) {
        cand.dateOfBirth = d.dateOfBirth;
        cand.age = computeAgeFromDob(d.dateOfBirth);
      }
      if (d.religion) cand.religion = d.religion;
      if (d.experienceYears !== undefined) cand.experienceYears = d.experienceYears;
      if (d.skills) cand.skills = d.skills;
      if (d.heightCm !== undefined) cand.heightCm = d.heightCm;
      if (d.weightKg !== undefined) cand.weightKg = d.weightKg;
      if (d.passportNumber) {
        cand.passportMasked = maskPassportNumber(d.passportNumber);
        cand.encryptedPassport = encryptSensitiveField(d.passportNumber);
      }

      const now = new Date().toISOString();
      cand.pipelineStage = "APPROVED_MATCHING";
      cand.status = "AVAILABLE_FOR_MATCHING";
      cand.verifiedByUserId = req.auth!.userId;
      cand.verifiedAt = now;
      cand.updatedAt = now;

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "CANDIDATE_APPROVED_FOR_MATCHING",
        entityName: "Candidate",
        entityId: cand.id,
        ipAddress: getClientIp(req),
        newValues: { code: cand.code, fullName: cand.fullName, pipelineStage: cand.pipelineStage },
      });
      saveStore();
      res.json({ candidate: sanitizeCandidate(cand) });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // Send Privacy-Safe Tracking QR Link via Email (POST /api/tracking/send-email)
  // -------------------------------------------------------------------------
  router.post("/tracking/send-email", requireAuth, (req, res, next) => {
    try {
      const parsed = z
        .object({
          candidateId: z.string().trim().min(1),
          email: z.string().trim().email("يرجى إدخال بريد إلكتروني صالح").optional(),
          trackingUrl: z.string().trim().min(4).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message || "بيانات الإرسال غير صالحة");
      }

      const store = getStore();
      const cand = store.candidates.find((c) => c.id === parsed.data.candidateId);
      if (!cand) throw new NotFoundError("المرشح");

      // Target ONLY the candidate's personal email (from record or CV Markdown) or explicit input — NEVER fall back to office email
      const mdEmailMatch = cand.cvMarkdown?.match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/);
      const cvExtractedEmail =
        mdEmailMatch && !/wasitaltaoun@gmail\.com/i.test(mdEmailMatch[0]) ? mdEmailMatch[0].toLowerCase() : "";
      const targetEmail = (parsed.data.email || cand.email || cvExtractedEmail || "").trim().toLowerCase();

      if (!targetEmail || !targetEmail.includes("@")) {
        throw new ValidationError("لا يوجد بريد مسجل للمرشح في السيرة الذاتية — يرجى إدخال بريد المرشح أولاً");
      }

      const token = cand.trackingToken || `TRK-${cand.code}`;
      const trackingUrl = parsed.data.trackingUrl || `/track/${encodeURIComponent(token)}`;
      const now = new Date().toISOString();

      store.outbox.unshift({
        id: `out-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        channel: "EMAIL",
        recipientPhoneE164: null,
        recipientUserId: null,
        templateCode: "CANDIDATE_TRACKING_QR",
        safePreview: `${targetEmail} — رابط متابعة حالة ملف المرشح (${cand.code}): ${trackingUrl}`,
        status: "SENT",
        attempts: 1,
        maxAttempts: 3,
        nextAttemptAt: now,
        leaseExpiresAt: null,
        lastError: null,
        dedupeKey: `trk-email-${cand.id}-${Date.now()}`,
        createdAt: now,
      });

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "TRACKING_QR_EMAIL_SENT",
        entityName: "Candidate",
        entityId: cand.id,
        ipAddress: getClientIp(req),
        newValues: { code: cand.code, email: targetEmail, trackingUrl },
      });
      saveStore();

      res.json({ sent: true, email: targetEmail, trackingUrl });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // AI Smart Document Verification & Auto-Extraction (POST /api/candidates/verify-document)
  // -------------------------------------------------------------------------
  router.post("/candidates/verify-document", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["candidates:manage"]);
      const parsed = z
        .object({
          candidateId: z.string().trim().min(1),
          docType: z
            .enum([
              "CV",
              "PASSPORT",
              "PHOTO",
              "MEDICAL",
              "EXPERIENCE_CERT",
              "DRIVING_LICENSE",
              "POLICE_CLEARANCE",
              "PORTFOLIO",
              "VIDEO",
              "OTHER",
            ])
            .optional()
            .default("OTHER"),
          autoClassify: z.boolean().optional().default(false),
          fileName: z.string().trim().min(1).max(200),
          mimeType: z.string().trim().min(3).max(120),
          contentBase64: z.string().min(4),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("بيانات التحقق من المستند غير صالحة");
      }

      const { docType, autoClassify, fileName } = parsed.data;
      const lowerFileName = fileName.toLowerCase();
      let mimeType = parsed.data.mimeType;
      if (lowerFileName.endsWith(".pdf")) mimeType = "application/pdf";
      else if (lowerFileName.endsWith(".png")) mimeType = "image/png";
      else if (lowerFileName.endsWith(".jpg") || lowerFileName.endsWith(".jpeg")) mimeType = "image/jpeg";
      else if (lowerFileName.endsWith(".webp")) mimeType = "image/webp";

      const cleanBase64 = parsed.data.contentBase64.replace(/^data:[^;]+;base64,/i, "").trim();
      const docTypeLabelAr: Record<string, string> = {
        CV: "السيرة الذاتية",
        PASSPORT: "جواز السفر",
        PHOTO: "الصورة الشخصية",
        MEDICAL: "الفحص الطبي",
        EXPERIENCE_CERT: "شهادة الخبرة",
        DRIVING_LICENSE: "رخصة القيادة",
        POLICE_CLEARANCE: "خلو السوابق",
        PORTFOLIO: "الأعمال السابقة (صور / فيديو)",
        VIDEO: "فيديو تعريفي",
        OTHER: "مستند",
      };
      const expectedAr = docTypeLabelAr[docType] || "المستند";
      const extMatch = fileName.toLowerCase().match(/\.[a-z0-9]+$/);
      const ext = extMatch ? extMatch[0] : "";

      // Strict Video validation (client & server)
      if (docType === "VIDEO" && !autoClassify) {
        const isVideoMime = mimeType.toLowerCase().startsWith("video/");
        const isVideoExt = [".mp4", ".webm", ".mov"].includes(ext);
        if (!isVideoMime || !isVideoExt) {
          res.json({
            verified: false,
            reasonAr: "يرجى رفع ملف فيديو صالح فقط (MP4 / WebM / MOV)",
          });
          return;
        }
        res.json({ verified: true, detectedDocType: "VIDEO", extracted: null });
        return;
      }

      if (autoClassify && mimeType.toLowerCase().startsWith("video/") && [".mp4", ".webm", ".mov"].includes(ext)) {
        res.json({ verified: true, detectedDocType: "VIDEO", extracted: null });
        return;
      }

      const apiKey = (process.env.GEMINI_API_KEY || "").trim();
      const isInspectableMime =
        mimeType.toLowerCase().startsWith("image/") || mimeType.toLowerCase() === "application/pdf";

      if (!isInspectableMime) {
        res.json({
          verified: true,
          skippedAi: true,
          detectedDocType: docType === "OTHER" ? "CV" : docType,
          extracted: null,
        });
        return;
      }

      // CRITICAL — Fail-Closed Policy: never auto-approve images/PDFs when GEMINI_API_KEY is missing
      if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
        const envLocal = path.resolve(process.cwd(), ".env.local");
        if (fs.existsSync(envLocal)) dotenv.config({ path: envLocal, override: true });
      }
      const resolvedApiKey = (process.env.GEMINI_API_KEY || "").trim();
      if (!resolvedApiKey || resolvedApiKey === "MY_GEMINI_API_KEY") {
        res.json({
          verified: false,
          pendingAiVerification: true,
          verificationStatus: "pending_ai_verification",
          detectedDocType: docType,
          reasonAr: "خدمة الفحص الذكي غير متاحة حالياً — تم حفظ المستند وبانتظار الفحص عند عودة الإنترنت",
        });
        return;
      }

      const mapDetectedToDocType = (det?: string): string => {
        switch ((det || "").toLowerCase()) {
          case "cv":
            return "CV";
          case "passport":
            return "PASSPORT";
          case "personal_photo":
            return "PHOTO";
          case "medical":
            return "MEDICAL";
          case "experience":
            return "EXPERIENCE_CERT";
          case "driving_license":
            return "DRIVING_LICENSE";
          case "police_clearance":
            return "POLICE_CLEARANCE";
          default:
            return "OTHER";
        }
      };

      try {
        const activeModel = await resolveWorkingGeminiModel(resolvedApiKey);
        const ai = new GoogleGenAI({ apiKey: resolvedApiKey, apiVersion: "v1beta" });
        const prompt = `You are a real visual recruitment document scanner. Inspect the actual pixel/document content of the attached file (ignore the filename completely).
${autoClassify ? "Mode: Auto-classify the document into one of the recruitment categories." : `Expected category: ${docType} (${expectedAr}).`}

Respond ONLY with valid JSON (no markdown fences):
{
  "detectedType": "cv" | "passport" | "personal_photo" | "medical" | "experience" | "driving_license" | "police_clearance" | "irrelevant_screenshot",
  "confidence": 0.0,
  "reasonAr": "Clear Arabic explanation",
  "extractedFields": {
    "fullName": string | null,
    "passportNumber": string | null,
    "nationality": string | null,
    "birthDate": "YYYY-MM-DD" | null,
    "expiryDate": "YYYY-MM-DD" | null
  }
}

Strict rules:
- If the image is a software/phone/browser UI screenshot, chat screenshot, meme, blank page, or random irrelevant photo, ALWAYS set detectedType to "irrelevant_screenshot" and write a clear Arabic reasonAr.
- For "personal_photo": must be a real portrait/ID photo of a person (not a screenshot or document).
- For "passport": must be an actual passport bio-data page; extract fullName, passportNumber, nationality, birthDate, expiryDate.`;

        const aiRes = await ai.models.generateContent({
          model: activeModel,
          contents: [
            {
              role: "user",
              parts: [
                { inlineData: { mimeType, data: cleanBase64 } },
                { text: prompt },
              ],
            },
          ],
        });

        const rawText = (aiRes.text || "").trim().replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
        const result = JSON.parse(rawText) as {
          detectedType?: string;
          confidence?: number;
          reasonAr?: string;
          extractedFields?: {
            fullName?: string | null;
            passportNumber?: string | null;
            nationality?: string | null;
            birthDate?: string | null;
            expiryDate?: string | null;
          } | null;
        };

        if (result.detectedType === "irrelevant_screenshot") {
          res.status(422).json({
            verified: false,
            isScreenshot: true,
            detectedType: "irrelevant_screenshot",
            error:
              result.reasonAr ||
              "الملف المرفوع يبدو كلقطة شاشة أو صورة غير مرتبطة بوثائق التوظيف — يرجى رفع مستند حقيقي وواضح.",
            reasonAr:
              result.reasonAr ||
              "الملف المرفوع يبدو كلقطة شاشة أو صورة غير مرتبطة بوثائق التوظيف — يرجى رفع مستند حقيقي وواضح.",
          });
          return;
        }

        const mappedDocType = mapDetectedToDocType(result.detectedType);
        const extracted = result.extractedFields
          ? {
              fullName: result.extractedFields.fullName || null,
              passportNumber: result.extractedFields.passportNumber || null,
              nationality: result.extractedFields.nationality || null,
              dateOfBirth: result.extractedFields.birthDate || null,
              expiryDate: result.extractedFields.expiryDate || null,
            }
          : null;

        if (!autoClassify && docType !== "OTHER" && mappedDocType !== "OTHER" && mappedDocType !== docType) {
          const detectedAr = docTypeLabelAr[mappedDocType] || mappedDocType;
          res.status(422).json({
            verified: false,
            detectedDocType: mappedDocType,
            canAutoRoute: true,
            extracted,
            error: `هذا الملف يبدو كـ (${detectedAr}) وليس (${expectedAr})`,
            reasonAr: `هذا الملف يبدو كـ (${detectedAr}) وليس (${expectedAr})`,
          });
          return;
        }

        res.json({
          verified: true,
          detectedDocType: mappedDocType === "OTHER" ? docType : mappedDocType,
          confidence: result.confidence ?? 0.9,
          extracted,
        });
      } catch (geminiErr) {
        const errDetail = geminiErr instanceof Error ? geminiErr.message : String(geminiErr || "Unknown error");
        console.error("[verify-document] Gemini Vision error (deferring):", errDetail);
        res.json({
          verified: false,
          pendingAiVerification: true,
          verificationStatus: "pending_ai_verification",
          detectedDocType: docType,
          reasonAr: "تعذّر الوصول لخدمة الفحص الذكي حالياً — تم حفظ المستند وبانتظار الفحص عند عودة الإنترنت",
        });
      }
    } catch (err) {
      next(err);
    }
  });
}
