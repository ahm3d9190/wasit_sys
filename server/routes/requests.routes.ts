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
  getRequestManagerUserIds,
  syncMatchingSmartAlerts,
  readOptionalDeleteReason,
  recordEntityActivity,
  moveToRecycleBin,
} from "../helpers/domainHelpers.ts";

export function registerRequestRoutes(router: express.Router): void {
  // -------------------------------------------------------------------------
  router.get("/requests", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["requests:view", "requests:manage"]);
      const store = getStore();
      const auth = req.auth!;
      const countryScope = getEffectiveCountryScope(auth);
      const masking = getEffectiveFieldMasking(auth);

      // Strictly approved & available candidates (excluding NEW, UNDER_REVIEW, REJECTED_INTERNALLY, WITHDRAWN, RESERVED, HIRED, or blocked)
      const activeReservedCandidateIds = new Set(
        store.reservations.filter((rv) => rv.status === "ACTIVE").map((rv) => rv.candidateId)
      );
      const approvedAvailableCandidates = store.candidates
        .filter(
          (c) =>
            c.status === "AVAILABLE_FOR_MATCHING" &&
            !c.hasOperationalBlock &&
            !activeReservedCandidateIds.has(c.id) &&
            (!countryScope || matchesCountryScope(c.nationality, countryScope))
        )
        .map((c) => sanitizeCandidate(c));

      const scopedRequests = store.requests.filter((r) => isRequestInCountryScope(r, auth));
      const visibleReqIds = new Set(scopedRequests.map((r) => r.id));

      const enriched = scopedRequests.map((r) => {
        const cust = store.customers.find((c) => c.id === r.customerId);
        const assignee = store.users.find((u) => u.id === r.assignedUserId);

        const lineItemsSafe = r.lineItems.map((li) => ({
          ...li,
          maxSalarySar: masking.hideFinancialAmounts ? null : li.maxSalarySar,
        }));

        // Compute approved matching candidates per line item (RUQ > 0) and distinct total for request
        const matchedCandidateIdsForRequest = new Set<string>();
        const lineItemMatchCounts: Record<string, number> = {};
        const linkedCandidatesByLineItem: Record<string, RequestLinkedCandidate[]> = {};

        for (const li of r.lineItems) {
          // 1. Approved available matching candidates for vacant slots
          if (li.quantities.ruq > 0 && r.status !== "CANCELLED" && r.status !== "COMPLETED") {
            let lineMatches = 0;
            for (const cand of approvedAvailableCandidates) {
              if (countryScope && !matchesCountryScope(li.nationality, countryScope)) continue;
              const ev = evaluateCandidateMatch(cand, li);
              const natMatches =
                !li.nationality ||
                li.nationality === "غير محددة" ||
                matchesCountryScope(cand.nationality, li.nationality);
              const profMatches = ev.matchScore >= 50 || (
                cand.profession.trim().toLowerCase() === li.profession.trim().toLowerCase()
              );
              if (natMatches && profMatches) {
                lineMatches++;
                matchedCandidateIdsForRequest.add(cand.id);
              }
            }
            lineItemMatchCounts[li.id] = lineMatches;
          } else {
            lineItemMatchCounts[li.id] = 0;
          }

          // 2. Linked candidates (Active/Completed Reservations + Open Offers + Live External Procedures)
          const linkedMap = new Map<string, RequestLinkedCandidate>();

          const lineReservations = store.reservations.filter(
            (rv) => rv.requestId === r.id && rv.lineItemId === li.id && rv.status !== "CANCELLED_RELEASED"
          );
          for (const rv of lineReservations) {
            const cand = store.candidates.find((c) => c.id === rv.candidateId);
            if (!cand) continue;
            const proc = store.procedures.find((p) => p.reservationId === rv.id);
            const off = store.offers.find((o) => o.id === rv.offerId);
            linkedMap.set(cand.id, {
              candidateId: cand.id,
              candidateCode: cand.code,
              candidateName: cand.fullName,
              candidateNationality: cand.nationality,
              candidateProfession: cand.profession,
              candidateStatus: cand.status,
              offerId: off?.id || null,
              offerCode: off?.code || null,
              offerStatus: off?.status || null,
              reservationId: rv.id,
              reservationCode: rv.code,
              reservationStatus: rv.status,
              procedureId: proc?.id || null,
              procedureCode: proc?.code || null,
              procedureStage: proc?.stage || null,
              visaNumber: proc?.visaNumber || null,
              musanedContractNo: proc?.musanedContractNo || null,
              arrivalDate: proc?.arrivalDate || null,
            });
          }

          const lineOffers = store.offers.filter(
            (o) =>
              o.requestId === r.id &&
              o.lineItemId === li.id &&
              ["OFFERED", "INTERVIEW_SCHEDULED", "ACCEPTED_BY_CUSTOMER"].includes(o.status)
          );
          for (const off of lineOffers) {
            if (linkedMap.has(off.candidateId)) continue;
            const cand = store.candidates.find((c) => c.id === off.candidateId);
            if (!cand) continue;
            linkedMap.set(cand.id, {
              candidateId: cand.id,
              candidateCode: cand.code,
              candidateName: cand.fullName,
              candidateNationality: cand.nationality,
              candidateProfession: cand.profession,
              candidateStatus: cand.status,
              offerId: off.id,
              offerCode: off.code,
              offerStatus: off.status,
              reservationId: null,
              reservationCode: null,
              reservationStatus: null,
              procedureId: null,
              procedureCode: null,
              procedureStage: null,
              visaNumber: null,
              musanedContractNo: null,
              arrivalDate: null,
            });
          }

          linkedCandidatesByLineItem[li.id] = Array.from(linkedMap.values());
        }

        const rawPhone = cust?.phone || "";
        return {
          ...r,
          lineItems: lineItemsSafe,
          customerCode: cust?.code || "",
          customerName: cust ? (cust.companyName || cust.fullName) : "-",
          customerPhone: masking.hideClientPhones ? maskPhoneValue(rawPhone) : rawPhone,
          customerPhoneMasked: masking.hideClientPhones,
          customerType: cust?.customerType || "INDIVIDUAL",
          customerCity: cust?.city || r.location || "",
          customerConsentNotifications: cust ? Boolean(cust.consentNotifications) : true,
          assignedUserName: assignee?.fullName || r.officerName || "-",
          availableMatchCount: matchedCandidateIdsForRequest.size,
          lineItemMatchCounts,
          linkedCandidatesByLineItem,
        };
      });

      const safeCustomers = store.customers.map((c) => ({
        ...c,
        phone: masking.hideClientPhones ? maskPhoneValue(c.phone) : c.phone,
        secondaryPhone: masking.hideClientPhones && c.secondaryPhone ? maskPhoneValue(c.secondaryPhone) : c.secondaryPhone,
        nationalIdOrIqama: masking.hideSponsorDetails && c.nationalIdOrIqama ? "••••••••" : c.nationalIdOrIqama,
        crNumber: masking.hideSponsorDetails && c.crNumber ? "••••••••" : c.crNumber,
      }));

      const requestDocuments = store.documents
        .filter((d) => d.entityType === "REQUEST" && visibleReqIds.has(d.entityId))
        .map(({ contentBase64: _c, ...meta }) => meta);

      const staff = store.users
        .filter((u) => !u.deletedAt && u.status === "ACTIVE")
        .map((u) => {
          const pub = toPublicUser(u, store);
          return { id: u.id, fullName: u.fullName, roles: pub.roles };
        });

      res.json({
        requests: enriched,
        customers: safeCustomers,
        documents: requestDocuments,
        staff,
        rbac: {
          countryScope,
          fieldMasking: masking,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // Download a ready-to-use Excel (.xlsx) template matching the 14-column Wasit Al-Taoun Recruitment Stages sheet
  router.get("/requests/excel-template", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["requests:view", "requests:manage"]);
      const sampleRows = [
        [
          "Officer / الموظف",
          "location / الموقع",
          "Customer name / اسم العميل",
          "Job Order Date / تاريخ طلب التوظيف",
          "Candidate Name / اسم المرشحة",
          "Candidate Number / رقم المرشحة",
          "Specialization / التخصص",
          "Nationality / الجنسية",
          "procedures / إجراءات",
          "Date / التاريخ",
          "Visa type / نوع التأشيرة",
          "Visa No / رقم التأشيرة",
          "Deployment / الوصول والتسليم",
          "Status / الحالة",
          "Notes / ملاحظات",
        ],
        [
          "سلطان العتيبي",
          "Riyadh",
          "SAHAR SAUD ALSHAIBANI ESTABLISHMENT",
          "6/21/2026",
          "Jessica Martin",
          "9850533912",
          "NAIL CARE SPECIALIST",
          "الفلبين",
          "Medical Exam",
          "",
          "NAIL CARE SPECIALIST",
          "1306190239",
          "",
          "قيد الإجراء",
          "backout father passed away",
        ],
        [
          "سلطان العتيبي",
          "Riyadh",
          "SAHAR SAUD ALSHAIBANI ESTABLISHMENT",
          "6/21/2026",
          "",
          "",
          "NAIL CARE SPECIALIST",
          "الفلبين",
          "",
          "",
          "MASSAGE",
          "1306190239",
          "",
          "مقعد شاغر",
          "",
        ],
        [
          "تركي الحربي",
          "Jeddah",
          "ROSHANA PLASTIC AND PACKING INDUSTRIES CO",
          "6/28/2026",
          "Aryl Pagay",
          "",
          "Packing worker",
          "الفلبين",
          "Deployed",
          "07/27/2026",
          "Packaging Worker",
          "1306157341",
          "تم التسليم",
          "مكتمل",
          "",
        ],
      ];
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet(sampleRows);
      ws["!cols"] = [
        { wch: 16 },
        { wch: 14 },
        { wch: 36 },
        { wch: 18 },
        { wch: 22 },
        { wch: 16 },
        { wch: 24 },
        { wch: 14 },
        { wch: 18 },
        { wch: 14 },
        { wch: 22 },
        { wch: 16 },
        { wch: 18 },
        { wch: 14 },
        { wch: 28 },
      ];
      XLSX.utils.book_append_sheet(wb, ws, "مراحل الاستقدام");
      const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="wasit-recruitment-stages-template.xlsx"`
      );
      res.send(buf);
    } catch (err) {
      next(err);
    }
  });

  // Export current recruitment requests and stage rows in the 14-column Wasit Al-Taoun Excel layout
  router.get("/requests/export-stages-excel", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["requests:view", "requests:manage"]);
      const store = getStore();
      const outRows: Array<Array<string | number>> = [
        [
          "Officer / الموظف",
          "location / الموقع",
          "Customer name / اسم العميل",
          "Job Order Date / تاريخ طلب التوظيف",
          "Candidate Name / اسم المرشحة",
          "Candidate Number / رقم المرشحة",
          "Specialization / التخصص",
          "Nationality / الجنسية",
          "procedures / إجراءات",
          "Date / التاريخ",
          "Visa type / نوع التأشيرة",
          "Visa No / رقم التأشيرة",
          "Deployment / الوصول والتسليم",
          "Status / الحالة",
          "Notes / ملاحظات",
        ],
      ];

      for (const r of store.requests) {
        if (!isRequestInCountryScope(r, req.auth!)) continue;
        const cust = store.customers.find((c) => c.id === r.customerId);
        const assignee = store.users.find((u) => u.id === r.assignedUserId);
        const custName = cust ? cust.companyName || cust.fullName : "-";
        const loc = r.location || cust?.city || "";
        const officer = r.officerName || assignee?.fullName || "";
        const jobDate = r.jobOrderDate || r.createdAt.slice(0, 10);

        if (r.stageRows && r.stageRows.length > 0) {
          for (const sr of r.stageRows) {
            outRows.push([
              sr.officer || officer,
              sr.location || loc,
              sr.customerName || custName,
              sr.jobOrderDate || jobDate,
              sr.candidateName,
              sr.candidateNumber,
              sr.specialization,
              sr.nationality,
              sr.procedures,
              sr.procedureDate,
              sr.visaType,
              sr.visaNo,
              sr.deployment,
              sr.stageStatus,
              sr.notes,
            ]);
          }
        } else {
          for (const li of r.lineItems) {
            outRows.push([
              officer,
              loc,
              custName,
              jobDate,
              "",
              "",
              li.profession,
              li.nationality,
              "",
              "",
              li.profession,
              "",
              "",
              r.status,
              li.notes || r.notes || "",
            ]);
          }
        }
      }

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet(outRows);
      ws["!cols"] = [
        { wch: 18 },
        { wch: 14 },
        { wch: 34 },
        { wch: 16 },
        { wch: 22 },
        { wch: 16 },
        { wch: 24 },
        { wch: 14 },
        { wch: 18 },
        { wch: 14 },
        { wch: 22 },
        { wch: 16 },
        { wch: 18 },
        { wch: 14 },
        { wch: 28 },
      ];
      XLSX.utils.book_append_sheet(wb, ws, "مراحل الاستقدام");
      const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "RECRUITMENT_STAGES_EXCEL_EXPORTED",
        entityName: "RecruitmentRequest",
        entityId: "ALL",
        ipAddress: getClientIp(req),
        newValues: { rowCount: outRows.length - 1 },
      });
      saveStore();

      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="wasit-recruitment-stages-export.xlsx"`
      );
      res.send(buf);
    } catch (err) {
      next(err);
    }
  });

  // Parse uploaded PDF / Excel (.xlsx, .xls, .csv) file into previewable recruitment request rows
  router.post("/requests/parse-document", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["requests:manage"]);
      const schema = z.object({
        fileName: z.string().trim().min(3).max(180),
        contentBase64: z.string().min(4),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("يرجى اختيار ملف PDF أو Excel صالح");

      if (!/\.(pdf|xlsx|xls|csv)$/i.test(parsed.data.fileName)) {
        throw new ValidationError("الصيغ المدعومة للاستيراد هي PDF و Excel (.xlsx / .xls) و CSV فقط");
      }
      const buf = Buffer.from(parsed.data.contentBase64, "base64");
      if (buf.length > 5 * 1024 * 1024) {
        throw new ValidationError("حجم الملف يتجاوز الحد الأقصى المسموح (5MB)");
      }

      const result = await parseRecruitmentDocument(parsed.data.fileName, buf);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post("/requests", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["requests:manage"]);
      const lineSchema = z.object({
        profession: z.string().trim().min(2),
        nationality: z.string().trim().min(2),
        orq: z.number().int().min(1).max(50),
        religion: z.string().trim().nullable().optional(),
        minAge: z.number().int().min(18).max(65).nullable().optional(),
        maxAge: z.number().int().min(18).max(65).nullable().optional(),
        maxSalarySar: z.number().min(500).max(25000).nullable().optional(),
        requireGccExperience: z.boolean().default(false),
        serviceDeliveryType: z.enum(["HOME_SERVICE", "SALON_ONLY", "MULTI"]).nullable().optional(),
        minHeightCm: z.number().int().min(100).max(230).nullable().optional(),
        maxHeightCm: z.number().int().min(100).max(230).nullable().optional(),
        minWeightKg: z.number().int().min(30).max(180).nullable().optional(),
        maxWeightKg: z.number().int().min(30).max(180).nullable().optional(),
        notes: z.string().trim().nullable().optional(),
      });
      const schema = z.object({
        customerId: z.string().min(1),
        priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).default("MEDIUM"),
        notes: z.string().trim().nullable().optional(),
        lineItems: z.array(lineSchema).min(1),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("يرجى التحقق من بيانات الطلب وبنوده");

      const store = getStore();
      const countryScope = getEffectiveCountryScope(req.auth!);
      if (countryScope) {
        const outOfScope = parsed.data.lineItems.find((li) => !matchesCountryScope(li.nationality, countryScope));
        if (outOfScope) {
          throw new AuthorizationError(
            `حسابك مقيّد بدولة (${countryScope}) ولا يمكن إنشاء بند لجنسية (${outOfScope.nationality})`
          );
        }
      }
      const customer = store.customers.find((c) => c.id === parsed.data.customerId);
      if (!customer) throw new NotFoundError("العميل");

      const requestSeq = await allocateNextCodeNumber("request");
      const reqId = crypto.randomUUID();
      const now = new Date().toISOString();
      const newReq = {
        id: reqId,
        code: `REQ-2026-${String(requestSeq).padStart(3, "0")}`,
        customerId: customer.id,
        assignedUserId: req.auth!.userId,
        status: "OPEN" as const,
        priority: parsed.data.priority,
        notes: parsed.data.notes || null,
        lineItems: parsed.data.lineItems.map((li) => ({
          id: crypto.randomUUID(),
          requestId: reqId,
          profession: li.profession,
          nationality: li.nationality,
          religion: li.religion || null,
          minAge: li.minAge ?? null,
          maxAge: li.maxAge ?? null,
          maxSalarySar: li.maxSalarySar ?? null,
          requireGccExperience: li.requireGccExperience,
          serviceDeliveryType: li.serviceDeliveryType ?? null,
          minHeightCm: li.minHeightCm ?? null,
          maxHeightCm: li.maxHeightCm ?? null,
          minWeightKg: li.minWeightKg ?? null,
          maxWeightKg: li.maxWeightKg ?? null,
          notes: li.notes || null,
          quantities: buildInitialQuantities(li.orq),
          quantityHistory: [
            {
              id: crypto.randomUUID(),
              delta: li.orq,
              type: "INITIAL" as const,
              reason: "إنشاء بند الطلب الأساسي",
              actorUserId: req.auth!.userId,
              createdAt: now,
            },
          ],
        })),
        createdAt: now,
        updatedAt: now,
      };
      store.requests.unshift(newReq);
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "RECRUITMENT_REQUEST_CREATED",
        entityName: "RecruitmentRequest",
        entityId: newReq.id,
        ipAddress: getClientIp(req),
        newValues: { code: newReq.code, customerId: customer.id, lineItemsCount: newReq.lineItems.length },
      });
      saveStore();
      res.status(201).json({ request: newReq });
    } catch (err) {
      next(err);
    }
  });

  // Edit Request Details & Reassign Responsible Staff (Audited, preserves Quantity Engine invariants)
  router.patch("/requests/:id", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["requests:manage"]);
      const schema = z.object({
        priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
        notes: z.string().trim().max(2000).nullable().optional(),
        location: z.string().trim().max(120).nullable().optional(),
        jobOrderDate: z.string().trim().max(40).nullable().optional(),
        assignedUserId: z.string().trim().min(1).optional(),
        status: z.enum(["OPEN", "IN_PROGRESS", "PARTIALLY_FULFILLED", "COMPLETED", "CANCELLED"]).optional(),
        lineItemUpdates: z
          .array(
            z.object({
              id: z.string().min(1),
              profession: z.string().trim().min(2).max(120).optional(),
              nationality: z.string().trim().min(2).max(80).optional(),
              religion: z.string().trim().max(60).nullable().optional(),
              gender: z.enum(["FEMALE", "MALE", "ANY"]).nullable().optional(),
              minAge: z.number().int().min(18).max(70).nullable().optional(),
              maxAge: z.number().int().min(18).max(70).nullable().optional(),
              minExperienceYears: z.number().int().min(0).max(40).nullable().optional(),
              maxSalarySar: z.number().min(500).max(25000).nullable().optional(),
              requireGccExperience: z.boolean().optional(),
              serviceDeliveryType: z.enum(["HOME_SERVICE", "SALON_ONLY", "MULTI"]).nullable().optional(),
              requestedQty: z.number().int().min(1).max(500).optional(),
              notes: z.string().trim().max(500).nullable().optional(),
            })
          )
          .optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات تحديث الطلب غير صالحة");

      const store = getStore();
      const target = store.requests.find((r) => r.id === req.params.id);
      if (!target) throw new NotFoundError("طلب الاستقدام");
      if (!isRequestInCountryScope(target, req.auth!)) {
        throw new AuthorizationError("هذا الطلب خارج النطاق الجغرافي المصرح لحسابك");
      }

      const oldSnapshot = {
        priority: target.priority,
        notes: target.notes,
        location: target.location || null,
        jobOrderDate: target.jobOrderDate || null,
        assignedUserId: target.assignedUserId,
        officerName: target.officerName || null,
        status: target.status,
      };

      const d = parsed.data;
      let staffReassigned = false;

      if (d.assignedUserId && d.assignedUserId !== target.assignedUserId) {
        const nextStaff = store.users.find((u) => u.id === d.assignedUserId && !u.deletedAt && u.status === "ACTIVE");
        if (!nextStaff) throw new NotFoundError("الموظف المسؤول");
        target.assignedUserId = nextStaff.id;
        target.officerName = nextStaff.fullName;
        staffReassigned = true;
      }

      if (d.priority !== undefined) target.priority = d.priority;
      if (d.notes !== undefined) target.notes = d.notes || null;
      if (d.location !== undefined) target.location = d.location || null;
      if (d.jobOrderDate !== undefined) target.jobOrderDate = d.jobOrderDate || null;

      if (d.lineItemUpdates && d.lineItemUpdates.length > 0) {
        const countryScope = getEffectiveCountryScope(req.auth!);
        const masking = getEffectiveFieldMasking(req.auth!);
        for (const patchLi of d.lineItemUpdates) {
          const li = target.lineItems.find((item) => item.id === patchLi.id);
          if (!li) continue;
          if (patchLi.nationality !== undefined) {
            if (countryScope && !matchesCountryScope(patchLi.nationality, countryScope)) {
              throw new AuthorizationError("لا يمكن تغيير جنسية البند إلى دولة خارج نطاقك المصرح به");
            }
            li.nationality = patchLi.nationality;
          }
          if (patchLi.profession !== undefined) li.profession = patchLi.profession;
          if (patchLi.religion !== undefined) li.religion = patchLi.religion || null;
          if (patchLi.gender !== undefined) li.gender = patchLi.gender;
          if (patchLi.minAge !== undefined) li.minAge = patchLi.minAge;
          if (patchLi.maxAge !== undefined) li.maxAge = patchLi.maxAge;
          if (patchLi.minExperienceYears !== undefined) li.minExperienceYears = patchLi.minExperienceYears;
          if (!masking.hideFinancialAmounts && patchLi.maxSalarySar !== undefined) {
            li.maxSalarySar = patchLi.maxSalarySar;
          }
          if (patchLi.requireGccExperience !== undefined) li.requireGccExperience = patchLi.requireGccExperience;
          if (patchLi.serviceDeliveryType !== undefined) li.serviceDeliveryType = patchLi.serviceDeliveryType;
          if (patchLi.notes !== undefined) li.notes = patchLi.notes || null;
          if (patchLi.requestedQty !== undefined && patchLi.requestedQty !== li.quantities.orq) {
            const committed = li.quantities.aaq + li.quantities.ipq + li.quantities.dhq;
            const minAllowedOrq = li.quantities.cq + committed;
            if (patchLi.requestedQty < minAllowedOrq) {
              throw new ValidationError(
                `لا يمكن تقليل العدد المطلوب لبند (${li.profession}) أقل من المحجوز/المنفذ (${minAllowedOrq})`
              );
            }
            const delta = patchLi.requestedQty - li.quantities.orq;
            li.quantities.orq = patchLi.requestedQty;
            li.quantities.erq = li.quantities.orq - li.quantities.cq;
            li.quantities.ruq = li.quantities.erq - committed;
            li.quantityHistory.unshift({
              id: crypto.randomUUID(),
              delta,
              type: delta > 0 ? "ADDITION" : "REDUCTION",
              reason: "تعديل مباشر من نافذة تعديل البند",
              actorUserId: req.auth!.userId,
              createdAt: new Date().toISOString(),
            });
          }
        }
        if (target.status !== "CANCELLED") {
          target.status = deriveRequestStatus(target);
        }
      }

      if (d.status === "CANCELLED") {
        const hasActiveRes = store.reservations.some((rv) => rv.requestId === target.id && rv.status === "ACTIVE");
        if (hasActiveRes) {
          throw new ValidationError("لا يمكن إلغاء طلب مرتبط بحجوزات نشطة — يجب تحرير الحجوزات أولاً");
        }
        target.status = "CANCELLED";
      } else if (d.status && target.status === "CANCELLED") {
        // Re-open cancelled request and let unified quantity engine derive true status
        target.status = "OPEN";
        target.status = deriveRequestStatus(target);
      }

      target.updatedAt = new Date().toISOString();

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: staffReassigned ? "REQUEST_STAFF_REASSIGNED" : "RECRUITMENT_REQUEST_UPDATED",
        entityName: "RecruitmentRequest",
        entityId: target.id,
        ipAddress: getClientIp(req),
        oldValues: oldSnapshot,
        newValues: {
          priority: target.priority,
          notes: target.notes,
          location: target.location || null,
          jobOrderDate: target.jobOrderDate || null,
          assignedUserId: target.assignedUserId,
          officerName: target.officerName || null,
          status: target.status,
        },
      });
      saveStore();
      res.json({ request: target });
    } catch (err) {
      next(err);
    }
  });

  // Cross-Module Direct Nomination or Instant Reservation from Request Line Item
  // Syncs: Request Quantity Engine (ERQ/AAQ/IPQ/RUQ) + Candidate Status + Client Interaction Log + External Procedure
  router.post("/requests/:id/line-items/:lineItemId/nominate", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["requests:manage"]);
      const schema = z.object({
        candidateId: z.string().min(1),
        mode: z.enum(["NOMINATE_OFFER", "RESERVE_NOW"]).default("NOMINATE_OFFER"),
        notes: z.string().trim().max(500).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("يرجى اختيار مرشح معتمد وطريقة الترشيح");

      const store = getStore();
      const request = store.requests.find((r) => r.id === req.params.id);
      if (!request) throw new NotFoundError("طلب الاستقدام");
      if (!isRequestInCountryScope(request, req.auth!)) {
        throw new AuthorizationError("هذا الطلب خارج النطاق الجغرافي المصرح لحسابك");
      }
      const lineItem = request.lineItems.find((li) => li.id === req.params.lineItemId);
      if (!lineItem) throw new NotFoundError("بند الطلب");

      const idempKey = req.headers["idempotency-key"]?.toString();
      const { body, replayed } = await runWithIdempotency({
        records: store.idempotencyRecords,
        key: idempKey,
        endpoint: `POST /api/requests/${request.id}/line-items/${lineItem.id}/nominate`,
        userId: req.auth!.userId,
        persist: saveStore,
        execute: async () => {
          return withOrderedLocks(
            [
              { entity: "Customer", id: request.customerId },
              { entity: "RecruitmentRequest", id: request.id },
              { entity: "RequestLineItem", id: lineItem.id },
              { entity: "RequestQuantityTracker", id: lineItem.id },
              { entity: "Candidate", id: parsed.data.candidateId },
            ],
            async () => {
              if (request.status === "CANCELLED") {
                throw new ValidationError("لا يمكن الترشيح على طلب ملغى");
              }
              if (lineItem.quantities.ruq <= 0) {
                throw new ConcurrencyConflictError("لا توجد كمية متبقية شاغرة (المتبقي = 0) في هذا البند");
              }
              const cand = store.candidates.find((c) => c.id === parsed.data.candidateId);
              if (!cand) throw new NotFoundError("المرشح");
              const countryScope = getEffectiveCountryScope(req.auth!);
              if (countryScope && !matchesCountryScope(cand.nationality, countryScope)) {
                throw new AuthorizationError("المرشح خارج النطاق الجغرافي المصرح لحسابك");
              }
              if (cand.status !== "AVAILABLE_FOR_MATCHING" || cand.hasOperationalBlock) {
                throw new ValidationError("يسمح فقط بترشيح المرشحين المعتمدين والمتاحين للمطابقة دون عوائق تشغيلية");
              }
              if (store.reservations.some((rv) => rv.candidateId === cand.id && rv.status === "ACTIVE")) {
                throw new ConcurrencyConflictError("المرشح محجوز بالفعل لطلب آخر");
              }

              const customer = store.customers.find((c) => c.id === request.customerId);
              const now = new Date().toISOString();

              // Find or create Offer
              let offer = store.offers.find(
                (o) =>
                  o.lineItemId === lineItem.id &&
                  o.candidateId === cand.id &&
                  ["OFFERED", "INTERVIEW_SCHEDULED"].includes(o.status)
              );

              if (!offer) {
                const match = evaluateCandidateMatch(sanitizeCandidate(cand), lineItem);
                const offerSeq = await allocateNextCodeNumber("offer");
                offer = {
                  id: crypto.randomUUID(),
                  code: `OFF-2026-${offerSeq}`,
                  requestId: request.id,
                  lineItemId: lineItem.id,
                  customerId: request.customerId,
                  candidateId: cand.id,
                  status: "OFFERED" as const,
                  offeredByUserId: req.auth!.userId,
                  matchReasons: match.matchReasonsAr,
                  mismatchReasons: match.mismatchReasonsAr,
                  feedbacks: [],
                  createdAt: now,
                  updatedAt: now,
                };
                store.offers.unshift(offer);
              } else if (parsed.data.mode === "NOMINATE_OFFER") {
                throw new ValidationError("تم ترشيح هذا المرشح بالفعل على نفس بند الطلب");
              }

              if (parsed.data.mode === "NOMINATE_OFFER") {
                if (customer) {
                  customer.interactions.unshift({
                    id: crypto.randomUUID(),
                    note: `ترشيح المرشح المعتمد ${cand.fullName} (${cand.code}) على الطلب ${request.code} — ${lineItem.profession} (${offer.code})${parsed.data.notes ? ` · ${parsed.data.notes}` : ""}`,
                    channel: "RequestNomination",
                    actorUserId: req.auth!.userId,
                    createdAt: now,
                  });
                }
                appendAuditLog({
                  actorUserId: req.auth!.userId,
                  action: "CANDIDATE_NOMINATED_FROM_REQUEST",
                  entityName: "CandidateOffer",
                  entityId: offer.id,
                  ipAddress: getClientIp(req),
                  newValues: {
                    offerCode: offer.code,
                    requestCode: request.code,
                    candidateId: cand.id,
                    candidateCode: cand.code,
                    mode: "NOMINATE_OFFER",
                  },
                });
                saveStore();
                return { mode: "NOMINATE_OFFER", offer, request };
              }

              // MODE: RESERVE_NOW — Atomic Quantity Engine update + Candidate Lock + Reservation + External Procedure + Client Log
              applyReservationToLineItem(
                lineItem,
                req.auth!.userId,
                `ترشيح وحجز فوري من الطلب ${request.code} للمرشح ${cand.fullName} (${cand.code})`
              );
              request.status = deriveRequestStatus(request);
              request.updatedAt = now;

              cand.status = "RESERVED";
              cand.updatedAt = now;
              offer.status = "ACCEPTED_BY_CUSTOMER";
              offer.updatedAt = now;

              // Auto-supersede other open offers for same candidate
              const supersededOfferIds: string[] = [];
              for (const other of store.offers) {
                if (
                  other.id !== offer.id &&
                  other.candidateId === cand.id &&
                  ["OFFERED", "INTERVIEW_SCHEDULED"].includes(other.status)
                ) {
                  other.status = "AUTO_SUPERSEDED";
                  other.updatedAt = now;
                  supersededOfferIds.push(other.id);
                  const linkedIntv = store.interviews.find((i) => i.offerId === other.id);
                  if (linkedIntv) {
                    for (const att of linkedIntv.attempts) {
                      if (att.status === "SCHEDULED") {
                        att.status = "CANCELLED";
                        att.outcomeNotes = "تم استبدال العرض آلياً بسبب حجز المرشح لطلب آخر";
                      }
                    }
                  }
                }
              }

              const resSeq = await allocateNextCodeNumber("reservation");
              const reservation = {
                id: crypto.randomUUID(),
                code: `RSV-2026-${resSeq}`,
                offerId: offer.id,
                requestId: request.id,
                lineItemId: lineItem.id,
                customerId: request.customerId,
                candidateId: cand.id,
                status: "ACTIVE" as const,
                approvedByUserId: req.auth!.userId,
                cancellationRequest: null,
                createdAt: now,
                updatedAt: now,
              };
              store.reservations.unshift(reservation);

              const matchingReps = store.users.filter(
                (u) =>
                  u.status === "ACTIVE" &&
                  !u.deletedAt &&
                  (u.id === cand.uploadedByUserId ||
                    ((u.roleIds.includes("role-rep") || Boolean(u.delegateCountry)) &&
                      u.delegateCountry &&
                      matchesCountryScope(cand.nationality, u.delegateCountry)))
              );
              const repUser =
                matchingReps.find((u) => u.id === cand.uploadedByUserId) ||
                matchingReps[0] ||
                store.users.find((u) => u.roleIds.includes("role-rep") && u.status === "ACTIVE" && !u.deletedAt);
              const procSeq = await allocateNextCodeNumber("procedure");
              const procedure = {
                id: crypto.randomUUID(),
                code: `EXT-2026-${procSeq}`,
                reservationId: reservation.id,
                requestId: request.id,
                lineItemId: lineItem.id,
                customerId: request.customerId,
                candidateId: cand.id,
                representativeUserId: repUser?.id || req.auth!.userId,
                stage: "INITIATED" as ExternalProcedureStage,
                musanedContractNo: null,
                visaNumber: null,
                medicalStatus: "PENDING" as const,
                medicalNotes: null,
                flightNumber: null,
                arrivalDate: null,
                arrivalProofVerified: false,
                handover: null,
                timeline: [
                  {
                    stage: "INITIATED" as ExternalProcedureStage,
                    note: `بدء الإجراءات الخارجية تلقائياً بعد ترشيح وحجز المرشح ${cand.fullName} على الطلب ${request.code}`,
                    actorUserId: req.auth!.userId,
                    timestamp: now,
                  },
                ],
                createdAt: now,
                updatedAt: now,
              };
              store.procedures.unshift(procedure);

              if (customer) {
                customer.interactions.unshift({
                  id: crypto.randomUUID(),
                  note: `حجز واعتماد المرشح المعتمد ${cand.fullName} (${cand.code}) للطلب ${request.code} (${reservation.code}) وبدء الإجراء الخارجي ${procedure.code}${parsed.data.notes ? ` · ${parsed.data.notes}` : ""}`,
                  channel: "RequestReservation",
                  actorUserId: req.auth!.userId,
                  createdAt: now,
                });
              }

              createNotification({
                userIds: Array.from(
                  new Set([
                    procedure.representativeUserId,
                    ...matchingReps.map((u) => u.id),
                    store.office.ownerId || req.auth!.userId,
                  ])
                ),
                titleAr: `حجز مرشح معتمد وبدء إجراء خارجي (${procedure.code})`,
                titleEn: `Approved Candidate Reserved & External Procedure Initiated (${procedure.code})`,
                bodyAr: `تم ترشيح وحجز ${cand.fullName} للطلب ${request.code} وتحديث محرك الكميات (المتبقي الآن: ${lineItem.quantities.ruq}).`,
                bodyEn: `${cand.fullName} reserved for ${request.code}; Quantity Engine updated (Remaining: ${lineItem.quantities.ruq}).`,
                priority: "HIGH",
                category: "RESERVATION",
                linkedSection: "procedures",
              });

              appendAuditLog({
                actorUserId: req.auth!.userId,
                action: "CANDIDATE_RESERVED_FROM_REQUEST",
                entityName: "CandidateReservation",
                entityId: reservation.id,
                ipAddress: getClientIp(req),
                newValues: {
                  requestCode: request.code,
                  offerCode: offer.code,
                  reservationCode: reservation.code,
                  procedureCode: procedure.code,
                  candidateId: cand.id,
                  lineItemQuantities: lineItem.quantities,
                  supersededOfferIds,
                },
              });

              saveStore();
              return { mode: "RESERVE_NOW", offer, reservation, procedure, request };
            }
          );
        },
      });

      res.status(201).json({ ...body, idempotencyReplayed: replayed });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/requests/:id", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["requests:manage"]);
      const store = getStore();
      const idx = store.requests.findIndex((r) => r.id === req.params.id);
      if (idx === -1) throw new NotFoundError("طلب الاستقدام");
      const target = store.requests[idx];
      if (!isRequestInCountryScope(target, req.auth!)) {
        throw new AuthorizationError("هذا الطلب خارج النطاق الجغرافي المصرح لحسابك");
      }
      const hasActiveRes = store.reservations.some(
        (r) => r.requestId === target.id && r.status === "ACTIVE"
      );
      if (hasActiveRes) {
        throw new ValidationError("لا يمكن حذف طلب استقدام مرتبط بحجوزات نشطة");
      }
      const cust = store.customers.find((c) => c.id === target.customerId);
      const clonedPayload = structuredClone(target) as unknown as Record<string, unknown>;
      store.requests.splice(idx, 1);
      const deletionReason = readOptionalDeleteReason(req);
      const binItem = moveToRecycleBin(store, {
        entityType: "REQUEST",
        entityId: target.id,
        displayTitle: `${target.code} — ${cust ? cust.companyName || cust.fullName : "عميل"}`,
        displaySubtitle: `${target.lineItems.length} بنود · ${target.status}`,
        deletionReason: deletionReason || "حذف طلب استقدام",
        deletedByUserId: req.auth!.userId,
        deletedByName: req.auth!.user.fullName,
        payload: clonedPayload,
      });
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "REQUEST_SOFT_DELETED",
        entityName: "RecruitmentRequest",
        entityId: target.id,
        ipAddress: getClientIp(req),
        oldValues: { code: target.code },
      });
      await saveStoreAndFlush();
      res.json({ success: true, recycleBinItem: binItem });
    } catch (err) {
      next(err);
    }
  });

  router.post("/requests/:id/line-items/:lineItemId/adjust-quantity", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["requests:manage"]);
      const schema = z.object({
        mode: z.enum(["REDUCTION", "ADDITION"]),
        amount: z.number().int().min(1).max(50),
        reason: z.string().trim().min(4),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("يرجى إدخال نوع التعديل والمقدار وسبب موثق");

      const store = getStore();
      const request = store.requests.find((r) => r.id === req.params.id);
      if (!request) throw new NotFoundError("طلب الاستقدام");
      if (!isRequestInCountryScope(request, req.auth!)) {
        throw new AuthorizationError("هذا الطلب خارج النطاق الجغرافي المصرح لحسابك");
      }
      const lineItem = request.lineItems.find((li) => li.id === req.params.lineItemId);
      if (!lineItem) throw new NotFoundError("بند الطلب");

      await withOrderedLocks(
        [
          { entity: "RecruitmentRequest", id: request.id },
          { entity: "RequestLineItem", id: lineItem.id },
          { entity: "RequestQuantityTracker", id: lineItem.id },
        ],
        async () => {
          const before = { ...lineItem.quantities };
          adjustLineItemQuantity({
            item: lineItem,
            mode: parsed.data.mode,
            amount: parsed.data.amount,
            reason: parsed.data.reason,
            actorUserId: req.auth!.userId,
          });
          request.status = deriveRequestStatus(request);
          request.updatedAt = new Date().toISOString();
          appendAuditLog({
            actorUserId: req.auth!.userId,
            action: "REQUEST_QUANTITY_ADJUSTED",
            entityName: "RequestLineItem",
            entityId: lineItem.id,
            ipAddress: getClientIp(req),
            oldValues: before as unknown as Record<string, unknown>,
            newValues: { ...lineItem.quantities, mode: parsed.data.mode, reason: parsed.data.reason },
          });
          const cust = store.customers.find((c) => c.id === request.customerId);
          recordEntityActivity({
            entityType: "client",
            entityId: request.customerId,
            entityName: cust?.companyName || cust?.fullName || null,
            entityCode: request.code,
            module: "requests",
            actionType: parsed.data.mode === "REDUCTION" ? "REQUEST_ITEM_REDUCED" : "REQUEST_ITEM_INCREASED",
            importance: "important",
            summaryAr: `${parsed.data.mode === "REDUCTION" ? "تخفيض / إلغاء عدد من بند" : "زيادة عدد بند"} (${lineItem.profession} — ${lineItem.nationality}) في الطلب ${request.code} من ${before.orq} إلى ${lineItem.quantities.orq}`,
            notes: `السبب: ${parsed.data.reason}`,
            actorId: req.auth!.userId,
            actorName: req.auth!.user.fullName,
            taskRefId: request.id,
          });
          res.locals.activityLogged = true;
          saveStore();
        }
      );

      res.json({ request });
    } catch (err) {
      next(err);
    }
  });

  // Add a new profession line-item to an existing request (+ optional immediate candidate nomination)
  router.post("/requests/:id/line-items", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["requests:manage"]);
      const schema = z.object({
        profession: z.string().trim().min(2).max(120),
        nationality: z.string().trim().min(2).max(80),
        requestedQty: z.number().int().min(1).max(200),
        religion: z.string().trim().max(60).nullable().optional(),
        minAge: z.number().int().min(18).max(70).nullable().optional(),
        maxAge: z.number().int().min(18).max(70).nullable().optional(),
        minHeightCm: z.number().int().min(100).max(230).nullable().optional(),
        maxHeightCm: z.number().int().min(100).max(230).nullable().optional(),
        minWeightKg: z.number().int().min(30).max(180).nullable().optional(),
        maxWeightKg: z.number().int().min(30).max(180).nullable().optional(),
        minExperienceYears: z.number().int().min(0).max(40).nullable().optional(),
        requireGccExperience: z.boolean().optional().default(false),
        serviceDeliveryType: z.enum(["HOME_SERVICE", "SALON_ONLY", "MULTI"]).nullable().optional(),
        maxSalarySar: z.number().min(500).max(25000).nullable().optional(),
        notes: z.string().trim().max(500).nullable().optional(),
        candidateIds: z.array(z.string()).optional().default([]),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات المهنة الجديدة غير مكتملة أو غير صالحة");

      const store = getStore();
      const request = store.requests.find((r) => r.id === req.params.id);
      if (!request) throw new NotFoundError("طلب الاستقدام");
      if (!isRequestInCountryScope(request, req.auth!)) {
        throw new AuthorizationError("هذا الطلب خارج النطاق الجغرافي المصرح لحسابك");
      }
      const countryScope = getEffectiveCountryScope(req.auth!);
      if (countryScope && !matchesCountryScope(parsed.data.nationality, countryScope)) {
        throw new AuthorizationError("لا يمكن إضافة مهنة بجنسية خارج نطاقك الجغرافي المصرح به");
      }

      const d = parsed.data;
      const now = new Date().toISOString();
      const lineItemId = crypto.randomUUID();
      const newLineItem = {
        id: lineItemId,
        requestId: request.id,
        profession: d.profession,
        nationality: d.nationality,
        religion: d.religion || null,
        gender: "FEMALE" as const,
        minAge: d.minAge ?? null,
        maxAge: d.maxAge ?? null,
        minHeightCm: d.minHeightCm ?? null,
        maxHeightCm: d.maxHeightCm ?? null,
        minWeightKg: d.minWeightKg ?? null,
        maxWeightKg: d.maxWeightKg ?? null,
        minExperienceYears: d.minExperienceYears ?? null,
        maxSalarySar: d.maxSalarySar ?? null,
        requireGccExperience: Boolean(d.requireGccExperience),
        serviceDeliveryType: d.serviceDeliveryType ?? null,
        notes: d.notes || null,
        quantities: buildInitialQuantities(d.requestedQty),
        quantityHistory: [],
      };

      request.lineItems.push(newLineItem);
      const nominatedNames: string[] = [];

      for (const candId of d.candidateIds || []) {
        const cand = store.candidates.find((c) => c.id === candId && c.status === "AVAILABLE_FOR_MATCHING");
        if (!cand) continue;
        const offerSeq = await allocateNextCodeNumber("offer");
        const evalRes = evaluateCandidateMatch(cand, newLineItem);
        const offerId = crypto.randomUUID();
        const offerCode = `OFF-2026-${offerSeq}`;
        store.offers.unshift({
          id: offerId,
          code: offerCode,
          requestId: request.id,
          lineItemId,
          customerId: request.customerId,
          candidateId: cand.id,
          status: "OFFERED",
          offeredByUserId: req.auth!.userId,
          matchScore: evalRes.matchScore,
          matchReasons: evalRes.matchReasonsAr,
          mismatchReasons: evalRes.mismatchReasonsAr,
          feedbacks: [],
          createdAt: now,
          updatedAt: now,
        });
        nominatedNames.push(`${cand.fullName} (${cand.code})`);
        recordEntityActivity({
          entityType: "candidate",
          entityId: cand.id,
          entityName: cand.fullName,
          entityCode: cand.code,
          module: "requests",
          actionType: "CANDIDATE_NOMINATED_TO_REQUEST",
          importance: "important",
          summaryAr: `ترشيح المرشح (${cand.code}) لبند جديد (${d.profession} — ${d.nationality}) في الطلب ${request.code}`,
          actorId: req.auth!.userId,
          actorName: req.auth!.user.fullName,
          taskRefId: request.id,
        });
      }

      request.status = deriveRequestStatus(request);
      request.updatedAt = now;
      const cust = store.customers.find((c) => c.id === request.customerId);
      recordEntityActivity({
        entityType: "client",
        entityId: request.customerId,
        entityName: cust?.companyName || cust?.fullName || null,
        entityCode: request.code,
        module: "requests",
        actionType: "REQUEST_LINE_ITEM_ADDED",
        importance: "important",
        summaryAr: `إضافة مهنة جديدة (${d.profession} — ${d.nationality} · العدد: ${d.requestedQty}) إلى الطلب ${request.code}${nominatedNames.length > 0 ? ` وترشيح: ${nominatedNames.join("، ")}` : ""}`,
        notes: d.notes || null,
        actorId: req.auth!.userId,
        actorName: req.auth!.user.fullName,
        taskRefId: request.id,
      });
      res.locals.activityLogged = true;
      saveStore();
      res.status(201).json({ request, lineItem: newLineItem, nominatedCount: nominatedNames.length });
    } catch (err) {
      next(err);
    }
  });

  // Bulk Import for Multi-Customer / Multi-Profession Pasted CSV/Tab Data
  router.post("/requests/bulk-import", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["requests:manage", "customers:manage"]);
      const rowSchema = z.object({
        customerName: z.string().trim().min(2),
        customerType: z.enum(["INDIVIDUAL", "COMPANY"]).default("INDIVIDUAL"),
        identifier: z.string().trim().min(4), // National ID or CR
        phone: z.string().trim().min(8),
        city: z.string().trim().default("جدة"),
        profession: z.string().trim().min(2),
        nationality: z.string().trim().min(2),
        orq: z.number().int().min(1).max(30),
        maxSalarySar: z.number().nullable().optional(),
      });
      const rows = z.array(rowSchema).min(1).max(50).parse(req.body?.rows);
      const sourceDocSchema = z
        .object({
          fileName: z.string().trim().min(3).max(180),
          mimeType: z.string().trim().min(3),
          contentBase64: z.string().min(4),
        })
        .optional();
      const sourceDoc = req.body?.sourceDocument ? sourceDocSchema.parse(req.body.sourceDocument) : undefined;
      let sourceBuf: Buffer | null = null;
      if (sourceDoc) {
        if (!/\.(pdf|xlsx|xls|csv|doc|docx|png|jpg|jpeg)$/i.test(sourceDoc.fileName)) {
          throw new ValidationError("امتداد المستند المرفق غير مسموح به أمنياً");
        }
        sourceBuf = Buffer.from(sourceDoc.contentBase64, "base64");
        if (sourceBuf.length > 5 * 1024 * 1024) {
          throw new ValidationError("حجم المستند المرفق يتجاوز 5MB");
        }
      }

      const store = getStore();
      const now = new Date().toISOString();
      const createdRequests: string[] = [];
      const createdRequestIds: string[] = [];
      let reusedCustomers = 0;
      let createdCustomers = 0;
      let skippedDuplicates = 0;
      const skippedDetails: string[] = [];

      const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
      const seenBatchKeys = new Set<string>();

      // Group unique non-duplicate rows by identifier so one customer gets a multi-line-item request
      const grouped = new Map<string, typeof rows>();
      for (const row of rows) {
        const batchSig = `${row.customerType}:${norm(row.identifier)}:${norm(row.profession)}:${norm(row.nationality)}:${row.orq}`;
        if (seenBatchKeys.has(batchSig)) {
          skippedDuplicates++;
          skippedDetails.push(`${row.customerName} (${row.profession} - ${row.nationality}) — مكرر داخل نفس الدفعة`);
          continue;
        }
        seenBatchKeys.add(batchSig);

        // Check against existing non-cancelled requests for the same customer + profession + nationality
        const existingCustomer = store.customers.find((c) =>
          row.customerType === "COMPANY"
            ? c.crNumber === row.identifier
            : c.nationalIdOrIqama === row.identifier
        );
        if (existingCustomer) {
          const dupExisting = store.requests.find(
            (r) =>
              r.customerId === existingCustomer.id &&
              r.status !== "CANCELLED" &&
              r.lineItems.some(
                (li) =>
                  norm(li.profession) === norm(row.profession) &&
                  norm(li.nationality) === norm(row.nationality) &&
                  li.quantities.orq === row.orq
              )
          );
          if (dupExisting) {
            skippedDuplicates++;
            skippedDetails.push(
              `${row.customerName} (${row.profession} - ${row.nationality}) — موجود مسبقاً في ${dupExisting.code}`
            );
            continue;
          }
        }

        const key = `${row.customerType}:${row.identifier}`;
        const list = grouped.get(key) || [];
        list.push(row);
        grouped.set(key, list);
      }

      for (const [, groupRows] of grouped) {
        const first = groupRows[0];
        let customer = store.customers.find((c) =>
          first.customerType === "COMPANY"
            ? c.crNumber === first.identifier
            : c.nationalIdOrIqama === first.identifier
        );
        if (customer) {
          reusedCustomers++;
        } else {
          const custSeq = await allocateNextCodeNumber("customer");
          customer = {
            id: crypto.randomUUID(),
            code: `CUS-2026-${String(custSeq).padStart(3, "0")}`,
            customerType: first.customerType,
            fullName: first.customerName,
            companyName: first.customerType === "COMPANY" ? first.customerName : null,
            nationalIdOrIqama: first.customerType === "INDIVIDUAL" ? first.identifier : null,
            crNumber: first.customerType === "COMPANY" ? first.identifier : null,
            phone: normalizeToE164(first.phone) || first.phone,
            secondaryPhone: null,
            email: null,
            city: first.city,
            address: null,
            consentNotifications: true,
            interactions: [],
            createdAt: now,
          };
          store.customers.unshift(customer);
          createdCustomers++;
        }

        const reqSeq = await allocateNextCodeNumber("request");
        const reqId = crypto.randomUUID();
        const code = `REQ-2026-${String(reqSeq).padStart(3, "0")}`;
        store.requests.unshift({
          id: reqId,
          code,
          customerId: customer.id,
          assignedUserId: req.auth!.userId,
          status: "OPEN",
          priority: "MEDIUM",
          notes: sourceDoc
            ? `تم الاستيراد من مستند (${sourceDoc.fileName}) وحفظ نسخة في الخزنة المحمية`
            : "تم الاستيراد المجمع ومراجعة تطابق العملاء تلقائياً",
          lineItems: groupRows.map((r) => ({
            id: crypto.randomUUID(),
            requestId: reqId,
            profession: r.profession,
            nationality: r.nationality,
            religion: null,
            minAge: null,
            maxAge: null,
            maxSalarySar: r.maxSalarySar ?? null,
            requireGccExperience: false,
            minHeightCm: null,
            maxHeightCm: null,
            minWeightKg: null,
            maxWeightKg: null,
            notes: null,
            quantities: buildInitialQuantities(r.orq),
            quantityHistory: [
              {
                id: crypto.randomUUID(),
                delta: r.orq,
                type: "INITIAL",
                reason: sourceDoc ? `استيراد من ملف (${sourceDoc.fileName})` : "استيراد مجمع للطلبات",
                actorUserId: req.auth!.userId,
                createdAt: now,
              },
            ],
          })),
          createdAt: now,
          updatedAt: now,
        });
        createdRequests.push(code);
        createdRequestIds.push(reqId);
      }

      // Archive the uploaded PDF / Excel source file in the Protected Document Vault for each created request
      let attachedDocumentsCount = 0;
      if (sourceDoc && sourceBuf && createdRequestIds.length > 0) {
        const safeName = sourceDoc.fileName.replace(/[^\w.\-\u0600-\u06FF ]/g, "_");
        for (const reqId of createdRequestIds) {
          const docId = crypto.randomUUID();
          store.documents.unshift({
            id: docId,
            entityType: "REQUEST",
            entityId: reqId,
            docType: "REQUEST_FILE",
            fileName: safeName,
            mimeType: sourceDoc.mimeType,
            sizeBytes: sourceBuf.length,
            uploadedByUserId: req.auth!.userId,
            contentBase64: sourceDoc.contentBase64,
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
          attachedDocumentsCount++;
        }
      }

      if (createdRequests.length > 0) {
        appendAuditLog({
          actorUserId: req.auth!.userId,
          action: sourceDoc ? "REQUESTS_IMPORTED_FROM_DOCUMENT" : "REQUESTS_BULK_IMPORTED",
          entityName: "RecruitmentRequest",
          entityId: createdRequests.join(","),
          ipAddress: getClientIp(req),
          newValues: {
            createdRequests,
            createdCustomers,
            reusedCustomers,
            skippedDuplicates,
            sourceFileName: sourceDoc?.fileName || null,
            attachedDocumentsCount,
          },
        });
        saveStore();
      }

      res.status(createdRequests.length > 0 ? 201 : 200).json({
        createdRequests,
        createdCustomers,
        reusedCustomers,
        attachedDocumentsCount,
        skippedDuplicates,
        skippedDetails,
      });
    } catch (err) {
      next(err);
    }
  });

  // Helper: normalize customer name for accurate matching across uploads
  const normalizeKey = (s: string | null | undefined) =>
    (s || "")
      .toLowerCase()
      .replace(/[^\w\u0600-\u06FF]/g, "")
      .trim();

  const mapRawProcedureToStage = (rawProc: string, deployment: string, isBackout: boolean): ExternalProcedureStage => {
    if (isBackout) return "CANCELLED";
    const s = `${rawProc} ${deployment}`.toLowerCase();
    if (/(deploy|handover|handed|arrived|تسليم|وصل|وصول)/i.test(s)) return "HANDED_OVER";
    if (/(travel|flight|غادر|سفر)/i.test(s)) return "TRAVELLED";
    if (/(oec|ticket|تذكرة|حجز)/i.test(s)) return "TICKET_BOOKED";
    if (/(visa\s*stamp|stamping|biometric|بصم|تأشير|تختيم)/i.test(s)) return "VISA_ISSUED";
    if (/(medical|premed|mmr|ftw|vaccine|follow\s*up|فحص|طبي)/i.test(s)) return "MEDICAL_CHECK";
    return "GOV_AUTH_PENDING";
  };

  const mapRawProcedureToCandidateStatus = (
    rawProc: string,
    deployment: string,
    isBackout: boolean
  ): CandidateStatus => {
    if (isBackout) return "WITHDRAWN";
    const stage = mapRawProcedureToStage(rawProc, deployment, isBackout);
    if (stage === "HANDED_OVER") return "HIRED";
    return "RESERVED";
  };

  const smartRowSchema = z.object({
    rowId: z.string().default(() => crypto.randomUUID()),
    sourceFileName: z.string().default(""),
    officer: z.string().default(""),
    location: z.string().default(""),
    customerName: z.string().trim().min(1),
    customerType: z.enum(["INDIVIDUAL", "COMPANY"]).default("COMPANY"),
    identifier: z.string().default(""),
    phone: z.string().default(""),
    jobOrderDate: z.string().default(""),
    candidateName: z.string().default(""),
    candidateNumber: z.string().default(""),
    specialization: z.string().default(""),
    nationality: z.string().default(""),
    orq: z.number().int().min(1).max(100).default(1),
    maxSalarySar: z.number().nullable().optional(),
    procedures: z.string().default(""),
    procedureDate: z.string().default(""),
    visaType: z.string().default(""),
    visaNo: z.string().default(""),
    deployment: z.string().default(""),
    stageStatus: z.string().default(""),
    notes: z.string().default(""),
    isBackout: z.boolean().default(false),
  });

  // Detect conflicts between incoming parsed rows and existing requests/visas/candidates
  router.post("/requests/check-conflicts", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["requests:manage"]);
      const rows = z.array(smartRowSchema).min(1).max(200).parse(req.body?.rows);
      const store = getStore();
      const conflictMap = new Map<string, ImportConflictItem>();

      for (const row of rows) {
        const custNorm = normalizeKey(row.customerName);
        const visaClean = row.visaNo.trim();
        const candNorm = normalizeKey(row.candidateName);
        const candNum = row.candidateNumber.trim();

        let matchedReq = store.requests.find((existing) => {
          const existingCust = store.customers.find((c) => c.id === existing.customerId);
          const existingCustNorm = normalizeKey(existingCust?.companyName || existingCust?.fullName);
          const sameCustomer = existingCustNorm && existingCustNorm === custNorm;
          const sameJobDate =
            row.jobOrderDate.trim() && existing.jobOrderDate && existing.jobOrderDate.trim() === row.jobOrderDate.trim();
          const hasMatchingVisa =
            visaClean &&
            (existing.stageRows || []).some((sr) => sr.visaNo.trim() === visaClean);
          const hasMatchingCandidate =
            (candNum && (existing.stageRows || []).some((sr) => sr.candidateNumber.trim() === candNum)) ||
            (candNorm &&
              sameCustomer &&
              (existing.stageRows || []).some((sr) => normalizeKey(sr.candidateName) === candNorm));

          return Boolean(
            hasMatchingVisa ||
              hasMatchingCandidate ||
              (sameCustomer && sameJobDate) ||
              (sameCustomer && !row.jobOrderDate.trim() && (existing.stageRows?.length || 0) > 0)
          );
        });

        if (matchedReq) {
          const existingStages = matchedReq.stageRows || [];
          const matchedStage =
            existingStages.find(
              (sr) =>
                (candNum && sr.candidateNumber.trim() === candNum) ||
                (candNorm && normalizeKey(sr.candidateName) === candNorm) ||
                (visaClean && sr.visaNo.trim() === visaClean)
            ) || existingStages[0];

          const matchType: ImportConflictItem["matchType"] =
            visaClean && existingStages.some((sr) => sr.visaNo.trim() === visaClean)
              ? "VISA_NO"
              : candNorm && existingStages.some((sr) => normalizeKey(sr.candidateName) === candNorm)
                ? "CANDIDATE"
                : "CUSTOMER_JOB_DATE";

          const cKey = matchedReq.id;
          const existingItem = conflictMap.get(cKey);
          const newStageDesc = [
            row.candidateName || "مقعد شاغر",
            row.procedures || row.stageStatus || "جديد",
            row.visaNo ? `تأشيرة ${row.visaNo}` : "",
          ]
            .filter(Boolean)
            .join(" · ");

          if (existingItem) {
            existingItem.incomingRowIds.push(row.rowId);
            if (row.visaNo && !existingItem.visaNo) existingItem.visaNo = row.visaNo;
            if (row.candidateName && !existingItem.candidateName) existingItem.candidateName = row.candidateName;
            existingItem.newSummary = `${existingItem.incomingRowIds.length} صفوف واردة (مثل: ${newStageDesc})`;
          } else {
            const oldStageDesc = matchedStage
              ? [
                  `${existingStages.length} صف سابق`,
                  matchedStage.candidateName || "",
                  matchedStage.procedures || matchedStage.stageStatus || "",
                  matchedStage.visaNo ? `تأشيرة ${matchedStage.visaNo}` : "",
                ]
                  .filter(Boolean)
                  .join(" · ")
              : `${matchedReq.lineItems.length} بنود مسجلة (${matchedReq.status})`;

            conflictMap.set(cKey, {
              conflictKey: cKey,
              matchType,
              existingRequestId: matchedReq.id,
              existingRequestCode: matchedReq.code,
              customerName: row.customerName,
              visaNo: row.visaNo,
              candidateName: row.candidateName,
              oldSummary: oldStageDesc,
              newSummary: newStageDesc,
              incomingRowIds: [row.rowId],
            });
          }
        }
      }

      res.json({ conflicts: Array.from(conflictMap.values()) });
    } catch (err) {
      next(err);
    }
  });

  // Smart Multi-Module Import: populates Customers, Requests + StageRows, Candidates, and External Procedures
  // dynamically based on the uploaded data, with UPDATE / ARCHIVE_AND_REPLACE / SKIP_CONFLICTS resolution.
  router.post("/requests/smart-import", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["requests:manage"]);
      const bodySchema = z.object({
        rows: z.array(smartRowSchema).min(1).max(200),
        conflictResolution: z.enum(["UPDATE", "ARCHIVE_AND_REPLACE", "SKIP_CONFLICTS"]).default("UPDATE"),
        sourceDocuments: z
          .array(
            z.object({
              fileName: z.string().trim().min(3).max(180),
              mimeType: z.string().trim().min(3),
              contentBase64: z.string().min(4),
            })
          )
          .max(10)
          .optional(),
      });

      const parsed = bodySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("بيانات الاستيراد غير مكتملة؛ يرجى التأكد من اسم العميل في كافة الصفوف");
      }

      const { rows, conflictResolution, sourceDocuments = [] } = parsed.data;
      const decodedDocs: Array<{ fileName: string; mimeType: string; contentBase64: string; sizeBytes: number }> = [];
      for (const sd of sourceDocuments) {
        if (!/\.(pdf|xlsx|xls|csv|doc|docx|png|jpg|jpeg)$/i.test(sd.fileName)) {
          throw new ValidationError(`امتداد الملف غير مسموح به أمنياً: ${sd.fileName}`);
        }
        const buf = Buffer.from(sd.contentBase64, "base64");
        if (buf.length > 5 * 1024 * 1024) {
          throw new ValidationError(`حجم الملف يتجاوز 5MB: ${sd.fileName}`);
        }
        decodedDocs.push({
          fileName: sd.fileName.replace(/[^\w.\-\u0600-\u06FF ]/g, "_"),
          mimeType: sd.mimeType,
          contentBase64: sd.contentBase64,
          sizeBytes: buf.length,
        });
      }

      const store = getStore();
      const now = new Date().toISOString();

      // Group rows by normalized customer name + jobOrderDate
      const grouped = new Map<string, typeof rows>();
      for (const r of rows) {
        const key = `${normalizeKey(r.customerName)}::${r.jobOrderDate.trim() || "DEFAULT"}`;
        const list = grouped.get(key) || [];
        list.push(r);
        grouped.set(key, list);
      }

      const summary = {
        createdRequests: [] as string[],
        updatedRequests: [] as string[],
        archivedRequests: [] as string[],
        skippedRequests: [] as string[],
        createdCustomers: 0,
        reusedCustomers: 0,
        createdCandidates: 0,
        updatedCandidates: 0,
        createdProcedures: 0,
        updatedProcedures: 0,
        attachedDocumentsCount: 0,
      };
      const touchedRequestIds: Array<{ reqId: string; fileNames: Set<string> }> = [];

      for (const [, groupRows] of grouped) {
        const first = groupRows[0];
        const custNorm = normalizeKey(first.customerName);

        // 1. Find or create Customer
        let customer = store.customers.find(
          (c) =>
            (first.identifier &&
              (c.crNumber === first.identifier || c.nationalIdOrIqama === first.identifier)) ||
            normalizeKey(c.companyName || c.fullName) === custNorm
        );

        if (customer) {
          summary.reusedCustomers++;
          if (first.location && !customer.city) customer.city = first.location;
        } else {
          const custSeq = await allocateNextCodeNumber("customer");
          customer = {
            id: crypto.randomUUID(),
            code: `CUS-2026-${String(custSeq).padStart(3, "0")}`,
            customerType: first.customerType,
            fullName: first.customerName,
            companyName: first.customerType === "COMPANY" ? first.customerName : null,
            nationalIdOrIqama: first.customerType === "INDIVIDUAL" ? first.identifier || null : null,
            crNumber: first.customerType === "COMPANY" ? first.identifier || null : null,
            phone: normalizeToE164(first.phone) || first.phone || "",
            secondaryPhone: null,
            email: null,
            city: first.location || "جدة",
            address: null,
            consentNotifications: true,
            interactions: [],
            createdAt: now,
          };
          store.customers.unshift(customer);
          summary.createdCustomers++;
        }

        // 2. Check for existing matching Recruitment Request
        const groupVisas = new Set(groupRows.map((r) => r.visaNo.trim()).filter(Boolean));
        const existingReq = store.requests.find((existing) => {
          const sameCustomer = existing.customerId === customer!.id;
          const sameJobDate =
            first.jobOrderDate.trim() && existing.jobOrderDate?.trim() === first.jobOrderDate.trim();
          const overlappingVisa =
            groupVisas.size > 0 &&
            (existing.stageRows || []).some((sr) => sr.visaNo.trim() && groupVisas.has(sr.visaNo.trim()));
          return Boolean(
            overlappingVisa ||
              (sameCustomer && sameJobDate) ||
              (sameCustomer && !first.jobOrderDate.trim() && (existing.stageRows?.length || 0) > 0)
          );
        });

        if (existingReq && conflictResolution === "SKIP_CONFLICTS") {
          summary.skippedRequests.push(existingReq.code);
          continue;
        }

        // Archive previous revision snapshot if requested
        if (existingReq && conflictResolution === "ARCHIVE_AND_REPLACE") {
          const snapshot: ArchivedRequestSnapshot = {
            id: crypto.randomUUID(),
            archivedAt: now,
            archivedByUserId: req.auth!.userId,
            archivedByName: req.auth!.user.fullName,
            reason: `أرشفة تلقائية قبل اعتماد ملف محدث (${Array.from(new Set(groupRows.map((g) => g.sourceFileName).filter(Boolean))).join(", ") || "استيراد"})`,
            sourceFileName: groupRows[0]?.sourceFileName || null,
            status: existingReq.status,
            lineItems: JSON.parse(JSON.stringify(existingReq.lineItems)),
            stageRows: JSON.parse(JSON.stringify(existingReq.stageRows || [])),
          };
          existingReq.archivedRevisions = [snapshot, ...(existingReq.archivedRevisions || [])];
          summary.archivedRequests.push(existingReq.code);
        }

        const isUpdate = Boolean(existingReq);
        let targetReq = existingReq;
        if (!targetReq) {
          const reqSeq = await allocateNextCodeNumber("request");
          const newId = crypto.randomUUID();
          targetReq = {
            id: newId,
            code: `REQ-2026-${String(reqSeq).padStart(3, "0")}`,
            customerId: customer.id,
            assignedUserId: req.auth!.userId,
            status: "OPEN",
            priority: "MEDIUM",
            notes: `تم الاستيراد الذكي من ملف مراحل الاستقدام (${first.sourceFileName || "مستند"})`,
            jobOrderDate: first.jobOrderDate || null,
            location: first.location || customer.city || null,
            officerName: first.officer || req.auth!.user.fullName,
            lineItems: [],
            stageRows: [],
            archivedRevisions: [],
            createdAt: now,
            updatedAt: now,
          };
          store.requests.unshift(targetReq);
          summary.createdRequests.push(targetReq.code);
        } else {
          if (first.jobOrderDate) targetReq.jobOrderDate = first.jobOrderDate;
          if (first.location) targetReq.location = first.location;
          if (first.officer) targetReq.officerName = first.officer;
          targetReq.updatedAt = now;
          summary.updatedRequests.push(targetReq.code);
        }

        // Build LineItems grouped by (specialization + nationality) so Unified Quantity Engine stays 100% valid
        const specGroups = new Map<string, typeof groupRows>();
        for (const row of groupRows) {
          const spec = row.specialization.trim() || row.visaType.trim() || "تخصص غير محدد";
          const nat = row.nationality.trim() || "غير محددة";
          const sKey = `${normalizeKey(spec)}::${normalizeKey(nat)}`;
          const arr = specGroups.get(sKey) || [];
          arr.push(row);
          specGroups.set(sKey, arr);
        }

        const builtLineItems = [];
        const stageRowToLineItemId = new Map<string, string>();

        for (const [, sRows] of specGroups) {
          const spec = sRows[0].specialization.trim() || sRows[0].visaType.trim() || "تخصص غير محدد";
          const nat = sRows[0].nationality.trim() || "غير محددة";
          const totalOrq = sRows.reduce((acc, r) => acc + Math.max(1, r.orq || 1), 0);

          // Count active (non-backout) named candidates and delivered (Deployed) candidates
          let activeAllocated = 0;
          let deliveredCount = 0;
          for (const sr of sRows) {
            if (sr.candidateName.trim() && !sr.isBackout) {
              activeAllocated += 1;
              const stage = mapRawProcedureToStage(sr.procedures, sr.deployment, sr.isBackout);
              if (stage === "HANDED_OVER") deliveredCount += 1;
            }
          }
          const aaq = Math.min(totalOrq, activeAllocated);
          const dhq = Math.min(aaq, deliveredCount);
          const ipq = aaq - dhq;
          const ruq = totalOrq - aaq;

          const existingLi = targetReq.lineItems.find(
            (li) => normalizeKey(li.profession) === normalizeKey(spec) && normalizeKey(li.nationality) === normalizeKey(nat)
          );
          const lineItemId = existingLi ? existingLi.id : crypto.randomUUID();
          for (const sr of sRows) stageRowToLineItemId.set(sr.rowId, lineItemId);

          builtLineItems.push({
            id: lineItemId,
            requestId: targetReq.id,
            profession: spec,
            nationality: nat,
            religion: existingLi?.religion ?? null,
            minAge: existingLi?.minAge ?? null,
            maxAge: existingLi?.maxAge ?? null,
            maxSalarySar: sRows[0].maxSalarySar ?? existingLi?.maxSalarySar ?? null,
            requireGccExperience: existingLi?.requireGccExperience ?? false,
            notes: sRows.map((x) => x.visaNo).filter(Boolean)[0]
              ? `تأشيرة: ${Array.from(new Set(sRows.map((x) => x.visaNo).filter(Boolean))).join(" / ")}`
              : existingLi?.notes ?? null,
            quantities: {
              orq: totalOrq,
              cq: 0,
              erq: totalOrq,
              aaq,
              dhq,
              ipq,
              ruq,
            },
            quantityHistory: [
              ...(existingLi?.quantityHistory || []),
              {
                id: crypto.randomUUID(),
                delta: totalOrq,
                type: "INITIAL" as const,
                reason: isUpdate
                  ? `تحديث ذكي من ملف (${first.sourceFileName || "مستند"})`
                  : `استيراد ذكي من ملف (${first.sourceFileName || "مستند"})`,
                actorUserId: req.auth!.userId,
                createdAt: now,
              },
            ],
          });
        }

        targetReq.lineItems = builtLineItems;

        // 3. Smartly feed Candidates & External Procedures for rows containing candidate/procedure data
        const nextStageRows: RecruitmentStageRow[] = [];
        for (const r of groupRows) {
          let linkedCandidateId: string | null = null;
          let linkedProcedureId: string | null = null;
          const lineItemId = stageRowToLineItemId.get(r.rowId) || targetReq.lineItems[0]?.id || crypto.randomUUID();

          const hasCandidateData = Boolean(r.candidateName.trim() || r.candidateNumber.trim());
          if (hasCandidateData) {
            const candName = r.candidateName.trim() || `مرشحة #${r.candidateNumber.trim()}`;
            const candStatus = mapRawProcedureToCandidateStatus(r.procedures, r.deployment, r.isBackout);
            const candNorm = normalizeKey(candName);

            let cand = store.candidates.find(
              (c) =>
                (r.candidateNumber.trim() && c.code === r.candidateNumber.trim()) ||
                normalizeKey(c.fullName) === candNorm
            );

            if (cand) {
              cand.status = candStatus;
              if (r.specialization.trim()) cand.profession = r.specialization.trim();
              if (r.nationality.trim()) cand.nationality = r.nationality.trim();
              if (r.notes.trim()) cand.internalInterviewNotes = r.notes.trim();
              cand.updatedAt = now;
              summary.updatedCandidates++;
            } else {
              const candSeq = await allocateNextCodeNumber("candidate");
              const rawPassport = r.candidateNumber.trim() || `IMP${candSeq}`;
              cand = {
                id: crypto.randomUUID(),
                code: r.candidateNumber.trim() || `CND-2026-${String(candSeq).padStart(3, "0")}`,
                fullName: candName,
                nationality: r.nationality.trim() || "غير محددة",
                profession: r.specialization.trim() || r.visaType.trim() || "تخصص غير محدد",
                dateOfBirth: "1995-01-01",
                age: computeAgeFromDob("1995-01-01"),
                religion: "غير محدد",
                passportMasked: maskPassportNumber(rawPassport),
                encryptedPassport: encryptSensitiveField(rawPassport),
                experienceYears: 2,
                gccExperience: false,
                skills: r.visaType.trim() ? [r.visaType.trim()] : [],
                expectedSalarySar: r.maxSalarySar || 1500,
                heightCm: null,
                weightKg: null,
                cvSource: r.sourceFileName ? `استيراد ملف (${r.sourceFileName})` : "استيراد مباشر",
                hasVideo: false,
                internalInterviewScore: null,
                internalInterviewNotes: r.notes.trim() || null,
                status: candStatus,
                hasOperationalBlock: r.isBackout,
                operationalBlockReason: r.isBackout ? r.notes.trim() || "انسحاب مسجل في ملف المراحل" : null,
                documentIds: [],
                createdAt: now,
                updatedAt: now,
              };
              store.candidates.unshift(cand);
              summary.createdCandidates++;
            }
            linkedCandidateId = cand.id;

            // Feed External Procedures whenever procedure/visa/deployment data exists for this candidate
            const hasProcData = Boolean(r.procedures.trim() || r.visaNo.trim() || r.deployment.trim());
            if (hasProcData) {
              const mappedStage = mapRawProcedureToStage(r.procedures, r.deployment, r.isBackout);
              let proc = store.procedures.find(
                (p) => p.candidateId === cand!.id && p.requestId === targetReq!.id
              );

              if (proc) {
                const prevStage = proc.stage;
                proc.stage = mappedStage;
                if (r.visaNo.trim()) proc.visaNumber = r.visaNo.trim();
                if (r.procedureDate.trim()) proc.arrivalDate = r.procedureDate.trim();
                if (mappedStage === "MEDICAL_CHECK") proc.medicalStatus = "PENDING";
                if (mappedStage === "VISA_ISSUED" || mappedStage === "TICKET_BOOKED" || mappedStage === "HANDED_OVER") {
                  proc.medicalStatus = "PASSED";
                }
                proc.timeline.unshift({
                  stage: mappedStage,
                  note: `تحديث من ملف (${r.sourceFileName || "مستند"}): ${r.procedures || r.stageStatus || mappedStage}${r.notes ? ` — ${r.notes}` : ""}`,
                  actorUserId: req.auth!.userId,
                  timestamp: now,
                });
                proc.updatedAt = now;
                if (prevStage !== mappedStage) summary.updatedProcedures++;
                else summary.updatedProcedures++;
                linkedProcedureId = proc.id;
              } else {
                const resSeq = await allocateNextCodeNumber("reservation");
                const resId = crypto.randomUUID();
                store.reservations.unshift({
                  id: resId,
                  code: `RES-2026-${String(resSeq).padStart(3, "0")}`,
                  offerId: `IMP-OFF-${resSeq}`,
                  requestId: targetReq.id,
                  lineItemId,
                  customerId: customer.id,
                  candidateId: cand.id,
                  status:
                    mappedStage === "HANDED_OVER"
                      ? "COMPLETED_HIRED"
                      : mappedStage === "CANCELLED"
                        ? "CANCELLED_RELEASED"
                        : "ACTIVE",
                  approvedByUserId: req.auth!.userId,
                  cancellationRequest: null,
                  createdAt: now,
                  updatedAt: now,
                });

                const procSeq = await allocateNextCodeNumber("procedure");
                const procId = crypto.randomUUID();
                store.procedures.unshift({
                  id: procId,
                  code: `PRC-2026-${String(procSeq).padStart(3, "0")}`,
                  reservationId: resId,
                  requestId: targetReq.id,
                  lineItemId,
                  customerId: customer.id,
                  candidateId: cand.id,
                  representativeUserId: req.auth!.userId,
                  stage: mappedStage,
                  musanedContractNo: null,
                  visaNumber: r.visaNo.trim() || null,
                  medicalStatus:
                    mappedStage === "VISA_ISSUED" || mappedStage === "TICKET_BOOKED" || mappedStage === "HANDED_OVER"
                      ? "PASSED"
                      : "PENDING",
                  medicalNotes: r.notes.trim() || null,
                  flightNumber: null,
                  arrivalDate: r.procedureDate.trim() || null,
                  arrivalProofVerified: mappedStage === "HANDED_OVER",
                  handover: null,
                  timeline: [
                    {
                      stage: mappedStage,
                      note: `استيراد ذكي من ملف (${r.sourceFileName || "مستند"}): ${r.procedures || r.visaType || mappedStage}${r.notes ? ` — ${r.notes}` : ""}`,
                      actorUserId: req.auth!.userId,
                      timestamp: now,
                    },
                  ],
                  createdAt: now,
                  updatedAt: now,
                });
                summary.createdProcedures++;
                linkedProcedureId = procId;
              }
            }
          }

          nextStageRows.push({
            id: crypto.randomUUID(),
            officer: r.officer.trim() || first.officer.trim() || req.auth!.user.fullName,
            location: r.location.trim() || first.location.trim() || customer.city || "",
            customerName: r.customerName.trim(),
            jobOrderDate: r.jobOrderDate.trim() || first.jobOrderDate.trim() || "",
            candidateName: r.candidateName.trim(),
            candidateNumber: r.candidateNumber.trim(),
            specialization: r.specialization.trim() || r.visaType.trim(),
            nationality: r.nationality.trim() || "غير محددة",
            procedures: r.procedures.trim(),
            procedureDate: r.procedureDate.trim(),
            visaType: r.visaType.trim(),
            visaNo: r.visaNo.trim(),
            deployment: r.deployment.trim(),
            stageStatus: r.stageStatus.trim(),
            notes: r.notes.trim(),
            isBackout: r.isBackout,
            linkedCandidateId,
            linkedProcedureId,
            sourceFileName: r.sourceFileName || null,
          });
        }

        targetReq.stageRows = nextStageRows;
        targetReq.status = deriveRequestStatus(targetReq);
        targetReq.updatedAt = now;

        const fileNames = new Set(groupRows.map((g) => g.sourceFileName).filter(Boolean));
        touchedRequestIds.push({ reqId: targetReq.id, fileNames });
      }

      // Archive uploaded PDF / Excel files in the Protected Vault linked to touched requests
      for (const sd of decodedDocs) {
        const matchingReqs = touchedRequestIds.filter(
          (t) => t.fileNames.size === 0 || t.fileNames.has(sd.fileName) || decodedDocs.length === 1
        );
        const targets = matchingReqs.length > 0 ? matchingReqs : touchedRequestIds.slice(0, 1);
        for (const tr of targets) {
          const docId = crypto.randomUUID();
          store.documents.unshift({
            id: docId,
            entityType: "REQUEST",
            entityId: tr.reqId,
            docType: "REQUEST_FILE",
            fileName: sd.fileName,
            mimeType: sd.mimeType,
            sizeBytes: sd.sizeBytes,
            uploadedByUserId: req.auth!.userId,
            contentBase64: sd.contentBase64,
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
          summary.attachedDocumentsCount++;
        }
      }

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action:
          conflictResolution === "ARCHIVE_AND_REPLACE" && summary.archivedRequests.length > 0
            ? "REQUEST_ARCHIVED_AND_UPDATED"
            : "SMART_RECRUITMENT_STAGES_IMPORTED",
        entityName: "RecruitmentRequest",
        entityId: [...summary.createdRequests, ...summary.updatedRequests].join(",") || "BATCH",
        ipAddress: getClientIp(req),
        newValues: { ...summary, conflictResolution, files: decodedDocs.map((d) => d.fileName) },
      });
      saveStore();
      res.status(201).json(summary);
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // Matching, Offers, Customer Feedback vs Atomic Operational Acceptance
  // -------------------------------------------------------------------------
  router.get("/matching/suggestions/:requestId/:lineItemId", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["requests:view", "requests:manage", "candidates:view_matching"]);
      const store = getStore();
      const auth = req.auth!;
      const request = store.requests.find((r) => r.id === req.params.requestId);
      if (!request) throw new NotFoundError("الطلب");
      if (!isRequestInCountryScope(request, auth)) {
        throw new AuthorizationError("هذا الطلب خارج النطاق الجغرافي المصرح لحسابك");
      }
      const lineItem = request.lineItems.find((li) => li.id === req.params.lineItemId);
      if (!lineItem) throw new NotFoundError("بند الطلب");

      const countryScope = getEffectiveCountryScope(auth);
      const masking = getEffectiveFieldMasking(auth);
      const nowMs = Date.now();
      const activeReservedIds = new Set(
        store.reservations.filter((rv) => rv.status === "ACTIVE").map((rv) => rv.candidateId)
      );

      // Map active 24h soft holds for candidates currently in a scheduled client interview
      const activeSoftHoldMap = new Map<
        string,
        { offerId: string; offerCode: string; customerName: string; until: string }
      >();
      for (const o of store.offers) {
        if (!["OFFERED", "INTERVIEW_SCHEDULED"].includes(o.status)) continue;
        if (!o.softHoldUntil) continue;
        const holdMs = new Date(o.softHoldUntil).getTime();
        if (Number.isFinite(holdMs) && holdMs > nowMs) {
          const cust = store.customers.find((c) => c.id === o.customerId);
          activeSoftHoldMap.set(o.candidateId, {
            offerId: o.id,
            offerCode: o.code,
            customerName: cust ? cust.companyName || cust.fullName : "-",
            until: o.softHoldUntil,
          });
        }
      }

      const parseOptNum = (raw: unknown): number | null | undefined => {
        if (raw === undefined) return undefined;
        const s = String(raw).trim();
        if (!s) return null;
        const n = Number(s);
        return Number.isFinite(n) ? n : undefined;
      };
      const overrides = {
        minHeightCm: parseOptNum(req.query.minHeightCm),
        maxHeightCm: parseOptNum(req.query.maxHeightCm),
        minWeightKg: parseOptNum(req.query.minWeightKg),
        maxWeightKg: parseOptNum(req.query.maxWeightKg),
      };

      const suggestions = store.candidates
        .filter(
          (c) =>
            c.status === "AVAILABLE_FOR_MATCHING" &&
            !c.hasOperationalBlock &&
            !activeReservedIds.has(c.id) &&
            (!countryScope || matchesCountryScope(c.nationality, countryScope))
        )
        .map((c) => {
          const ev = evaluateCandidateMatch(sanitizeCandidate(c), lineItem, overrides);
          if (ev.matchScore <= 0) return null;
          const candidateOut = masking.hideFinancialAmounts
            ? { ...ev.candidate, expectedSalarySar: 0 }
            : ev.candidate;
          return {
            ...ev,
            candidate: candidateOut,
            activeSoftHold: activeSoftHoldMap.get(c.id) || null,
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
        .sort((a, b) => b.matchScore - a.matchScore);

      const cust = store.customers.find((c) => c.id === request.customerId);
      res.json({
        suggestions,
        lineItem: masking.hideFinancialAmounts ? { ...lineItem, maxSalarySar: null } : lineItem,
        requestContext: {
          requestId: request.id,
          requestCode: request.code,
          customerId: request.customerId,
          customerName: cust ? cust.companyName || cust.fullName : "-",
          customerPhone: masking.hideClientPhones ? null : cust?.phone || null,
          customerPhoneMasked: maskPhoneValue(cust?.phone),
          customerConsentNotifications: Boolean(cust?.consentNotifications),
        },
        rbac: {
          countryScope,
          hideClientPhones: masking.hideClientPhones,
          hideFinancialAmounts: masking.hideFinancialAmounts,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/offers", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["requests:view", "requests:manage", "candidates:view_matching"]);
      const store = getStore();
      const auth = req.auth!;
      const countryScope = getEffectiveCountryScope(auth);
      const masking = getEffectiveFieldMasking(auth);
      const nowMs = Date.now();
      const validityDays = Math.max(1, Number(store.office.settings.offerValidityDays || 5));

      const alertSync = syncMatchingSmartAlerts(store);
      if (alertSync.createdCount > 0) saveStore();

      const offers = store.offers
        .filter((o) => {
          if (!countryScope) return true;
          const cand = store.candidates.find((c) => c.id === o.candidateId);
          const reqObj = store.requests.find((r) => r.id === o.requestId);
          if (cand && matchesCountryScope(cand.nationality, countryScope)) return true;
          if (reqObj && isRequestInCountryScope(reqObj, auth)) return true;
          return false;
        })
        .map((o) => {
          const cand = store.candidates.find((c) => c.id === o.candidateId);
          const cust = store.customers.find((c) => c.id === o.customerId);
          const reqObj = store.requests.find((r) => r.id === o.requestId);
          const line = reqObj?.lineItems.find((li) => li.id === o.lineItemId);
          const offeredBy = store.users.find((u) => u.id === o.offeredByUserId);
          const linkedIntv = store.interviews.find((i) => i.offerId === o.id);
          const scheduledAttempt = linkedIntv?.attempts.find((a) => a.status === "SCHEDULED");
          const scheduledInterviewAt =
            scheduledAttempt?.scheduledAt || o.scheduledInterviewAt || null;

          const createdMs = new Date(o.createdAt).getTime();
          const expiresAt =
            o.expiresAt || new Date(createdMs + validityDays * 86_400_000).toISOString();
          const msLeft = new Date(expiresAt).getTime() - nowMs;
          const isOpenOffer = ["OFFERED", "INTERVIEW_SCHEDULED"].includes(o.status);
          const hoursUntilExpiry = Math.round(msLeft / 3_600_000);
          const isExpired = isOpenOffer && msLeft <= 0;
          const isExpiringSoon = isOpenOffer && msLeft > 0 && msLeft <= 24 * 3_600_000;

          const softHoldMs = o.softHoldUntil ? new Date(o.softHoldUntil).getTime() : 0;
          const isSoftHoldActive = isOpenOffer && Number.isFinite(softHoldMs) && softHoldMs > nowMs;

          let matchScore = o.matchScore;
          if (typeof matchScore !== "number" && cand && line) {
            matchScore = evaluateCandidateMatch(sanitizeCandidate(cand), line).matchScore;
          }

          return {
            ...o,
            matchScore: typeof matchScore === "number" ? matchScore : null,
            candidateName: cand?.fullName || "-",
            candidateCode: cand?.code || "-",
            candidateStatus: cand?.status || "-",
            candidateNationality: cand?.nationality || "-",
            candidateProfession: cand?.profession || "-",
            candidateAge: cand?.age ?? null,
            candidateExperienceYears: cand?.experienceYears ?? null,
            candidateInternalScore: cand?.internalInterviewScore ?? null,
            candidateExpectedSalarySar: masking.hideFinancialAmounts
              ? null
              : (cand?.expectedSalarySar ?? null),
            customerName: cust ? cust.companyName || cust.fullName : "-",
            customerPhone: masking.hideClientPhones ? null : cust?.phone || null,
            customerPhoneMasked: maskPhoneValue(cust?.phone),
            customerConsentNotifications: Boolean(cust?.consentNotifications),
            requestCode: reqObj?.code || "-",
            lineItemProfession: line?.profession || "-",
            lineItemNationality: line?.nationality || "-",
            lineItemRuq: line?.quantities.ruq ?? 0,
            offeredByName: offeredBy?.fullName || "-",
            scheduledInterviewAt,
            isSoftHoldActive,
            expiresAt,
            hoursUntilExpiry,
            isExpiringSoon,
            isExpired,
          };
        });

      const reservations = store.reservations
        .filter((rv) => {
          if (!countryScope) return true;
          const cand = store.candidates.find((c) => c.id === rv.candidateId);
          const reqObj = store.requests.find((r) => r.id === rv.requestId);
          if (cand && matchesCountryScope(cand.nationality, countryScope)) return true;
          if (reqObj && isRequestInCountryScope(reqObj, auth)) return true;
          return false;
        })
        .map((rv) => {
          const cand = store.candidates.find((c) => c.id === rv.candidateId);
          const cust = store.customers.find((c) => c.id === rv.customerId);
          const reqObj = store.requests.find((r) => r.id === rv.requestId);
          const line = reqObj?.lineItems.find((li) => li.id === rv.lineItemId);
          const proc = store.procedures.find((p) => p.reservationId === rv.id);
          const approvedBy = store.users.find((u) => u.id === rv.approvedByUserId);
          return {
            ...rv,
            candidateName: cand?.fullName || "-",
            candidateCode: cand?.code || "-",
            candidateStatus: cand?.status || "-",
            candidateMedicalStatus: cand?.medicalStatus || "PENDING",
            candidateNationality: cand?.nationality || "-",
            candidateProfession: cand?.profession || "-",
            customerName: cust ? cust.companyName || cust.fullName : "-",
            customerPhone: masking.hideClientPhones ? null : cust?.phone || null,
            customerPhoneMasked: maskPhoneValue(cust?.phone),
            requestCode: reqObj?.code || "-",
            lineItemProfession: line?.profession || "-",
            lineItemNationality: line?.nationality || "-",
            lineItemRuq: line?.quantities.ruq ?? 0,
            approvedByName: approvedBy?.fullName || "-",
            procedureId: proc?.id || null,
            procedureCode: proc?.code || null,
            procedureStage: proc?.stage || null,
            visaNumber: proc?.visaNumber || null,
            musanedContractNo: proc?.musanedContractNo || null,
            arrivalDate: proc?.arrivalDate || null,
          };
        });

      // Auto-Match Radar: open request lines with approved >= 85% available candidates
      const activeReservedIds = new Set(
        store.reservations.filter((rv) => rv.status === "ACTIVE").map((rv) => rv.candidateId)
      );
      const eligiblePool = store.candidates
        .filter(
          (c) =>
            c.status === "AVAILABLE_FOR_MATCHING" &&
            !c.hasOperationalBlock &&
            !activeReservedIds.has(c.id) &&
            (!countryScope || matchesCountryScope(c.nationality, countryScope))
        )
        .map((c) => sanitizeCandidate(c));

      const radarItems: Array<{
        requestId: string;
        requestCode: string;
        customerName: string;
        lineItemId: string;
        profession: string;
        nationality: string;
        ruq: number;
        highMatchCount: number;
        topScore: number;
        topCandidateName: string;
      }> = [];

      for (const reqObj of store.requests) {
        if (reqObj.status === "CANCELLED" || reqObj.status === "COMPLETED") continue;
        if (!isRequestInCountryScope(reqObj, auth)) continue;
        const cust = store.customers.find((c) => c.id === reqObj.customerId);
        const custName = cust ? cust.companyName || cust.fullName : "-";
        for (const li of reqObj.lineItems) {
          if (li.quantities.ruq <= 0) continue;
          if (countryScope && !matchesCountryScope(li.nationality, countryScope)) continue;
          let highMatchCount = 0;
          let topScore = 0;
          let topCandidateName = "";
          for (const cand of eligiblePool) {
            const ev = evaluateCandidateMatch(cand, li);
            if (ev.matchScore >= 85) {
              highMatchCount++;
              if (ev.matchScore > topScore) {
                topScore = ev.matchScore;
                topCandidateName = cand.fullName;
              }
            }
          }
          if (highMatchCount > 0) {
            radarItems.push({
              requestId: reqObj.id,
              requestCode: reqObj.code,
              customerName: custName,
              lineItemId: li.id,
              profession: li.profession,
              nationality: li.nationality,
              ruq: li.quantities.ruq,
              highMatchCount,
              topScore,
              topCandidateName,
            });
          }
        }
      }
      radarItems.sort((a, b) => b.topScore - a.topScore || b.highMatchCount - a.highMatchCount);

      const SMART_CATEGORIES = new Set([
        "OFFER",
        "OFFER_CONFLICT",
        "OFFER_EXPIRY",
        "INTERVIEW_REMINDER",
        "RESERVATION",
        "CANCELLATION_REQUEST",
        "CANDIDATE_RISK",
        "HANDOVER_READY",
      ]);
      const smartAlerts = store.notifications
        .filter((n) => n.userId === auth.userId && SMART_CATEGORIES.has(n.category))
        .slice(0, 25);

      res.json({
        offers,
        reservations,
        radarItems: radarItems.slice(0, 10),
        smartAlerts,
        offerValidityDays: validityDays,
        rbac: {
          countryScope,
          hideClientPhones: masking.hideClientPhones,
          hideFinancialAmounts: masking.hideFinancialAmounts,
          canManageRequests: hasAnyPermission(auth, ["requests:manage"]),
          canLogFeedback: hasAnyPermission(auth, ["customers:manage", "requests:manage"]),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/offers", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["requests:manage"]);
      const schema = z.object({
        requestId: z.string().min(1),
        lineItemId: z.string().min(1),
        candidateId: z.string().min(1),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات العرض غير مكتملة");

      const store = getStore();
      const auth = req.auth!;
      const countryScope = getEffectiveCountryScope(auth);
      const request = store.requests.find((r) => r.id === parsed.data.requestId);
      if (!request) throw new NotFoundError("الطلب");
      if (!isRequestInCountryScope(request, auth)) {
        throw new AuthorizationError("هذا الطلب خارج النطاق الجغرافي المصرح لحسابك");
      }
      const lineItem = request.lineItems.find((li) => li.id === parsed.data.lineItemId);
      if (!lineItem) throw new NotFoundError("بند الطلب");
      if (lineItem.quantities.ruq <= 0) {
        throw new ValidationError("الكمية المتبقية في هذا البند تساوي صفر (RUQ = 0)");
      }
      const cand = store.candidates.find((c) => c.id === parsed.data.candidateId);
      if (!cand) throw new NotFoundError("المرشح");
      if (countryScope && !matchesCountryScope(cand.nationality, countryScope)) {
        throw new AuthorizationError("المرشح خارج النطاق الجغرافي المصرح لحسابك");
      }
      if (cand.status !== "AVAILABLE_FOR_MATCHING" || cand.hasOperationalBlock) {
        throw new ValidationError("المرشح غير متاح للمطابقة حالياً (يُسمح بالمرشحين المعتمدين والمتاحين فقط)");
      }
      if (store.reservations.some((rv) => rv.candidateId === cand.id && rv.status === "ACTIVE")) {
        throw new ConcurrencyConflictError("المرشح مرتبط بحجز نشط بالفعل");
      }
      if (
        store.offers.some(
          (o) =>
            o.lineItemId === lineItem.id &&
            o.candidateId === cand.id &&
            ["OFFERED", "INTERVIEW_SCHEDULED", "ACCEPTED_BY_CUSTOMER"].includes(o.status)
        )
      ) {
        throw new ValidationError("تم عرض هذا المرشح بالفعل على نفس بند الطلب");
      }

      const match = evaluateCandidateMatch(sanitizeCandidate(cand), lineItem);
      const offerSeq = await allocateNextCodeNumber("offer");
      const now = new Date().toISOString();
      const validityDays = Math.max(1, Number(store.office.settings.offerValidityDays || 5));
      const expiresAt = new Date(Date.now() + validityDays * 86_400_000).toISOString();

      const offer = {
        id: crypto.randomUUID(),
        code: `OFF-2026-${offerSeq}`,
        requestId: request.id,
        lineItemId: lineItem.id,
        customerId: request.customerId,
        candidateId: cand.id,
        status: "OFFERED" as const,
        offeredByUserId: auth.userId,
        matchScore: match.matchScore,
        matchReasons: match.matchReasonsAr,
        mismatchReasons: match.mismatchReasonsAr,
        feedbacks: [],
        softHoldUntil: null,
        scheduledInterviewAt: null,
        expiresAt,
        createdAt: now,
        updatedAt: now,
      };
      store.offers.unshift(offer);
      appendAuditLog({
        actorUserId: auth.userId,
        action: "CANDIDATE_OFFER_CREATED",
        entityName: "CandidateOffer",
        entityId: offer.id,
        ipAddress: getClientIp(req),
        newValues: { code: offer.code, candidateId: cand.id, requestId: request.id, matchScore: match.matchScore },
      });
      saveStore();
      res.status(201).json({ offer });
    } catch (err) {
      next(err);
    }
  });

  // Customer Service Verbal Feedback — STRICTLY NEVER creates a reservation!
  router.post("/offers/:id/feedback", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["customers:manage", "requests:manage"]);
      const schema = z.object({
        feedbackType: z.enum(["ACCEPTED", "REJECTED", "REQUEST_INTERVIEW", "PENDING"]),
        notes: z.string().trim().min(3),
        interviewScheduledAt: z.string().trim().optional().nullable(),
        whatsappPhone: z.string().trim().optional().nullable(),
        enableSoftHold: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("يرجى إدخال نوع إفادة العميل والملاحظات");

      const store = getStore();
      const auth = req.auth!;
      const offer = store.offers.find((o) => o.id === req.params.id);
      if (!offer) throw new NotFoundError("العرض");
      const reqObj = store.requests.find((r) => r.id === offer.requestId);
      if (reqObj && !isRequestInCountryScope(reqObj, auth)) {
        throw new AuthorizationError("هذا العرض خارج النطاق الجغرافي المصرح لحسابك");
      }
      if (!["OFFERED", "INTERVIEW_SCHEDULED"].includes(offer.status)) {
        throw new ValidationError("لا يمكن تسجيل إفادة على عرض مغلق أو معتمد مسبقاً");
      }

      const now = new Date().toISOString();
      const feedbackId = crypto.randomUUID();
      offer.feedbacks.unshift({
        id: feedbackId,
        feedbackType: parsed.data.feedbackType as OfferFeedbackType,
        notes: parsed.data.notes,
        recordedByUserId: auth.userId,
        recordedByName: auth.user.fullName,
        createdAt: now,
      });
      offer.updatedAt = now;

      const cand = store.candidates.find((c) => c.id === offer.candidateId);
      const cust = store.customers.find((c) => c.id === offer.customerId);
      const candName = cand?.fullName || offer.code;
      const custName = cust ? cust.companyName || cust.fullName : "-";

      // Optional interactive WhatsApp interview scheduling + 24-hour Soft Hold (NEVER atomic reservation)
      let scheduledIso: string | null = null;
      if (parsed.data.feedbackType === "REQUEST_INTERVIEW" && parsed.data.interviewScheduledAt) {
        const dt = new Date(parsed.data.interviewScheduledAt);
        if (!Number.isFinite(dt.getTime())) {
          throw new ValidationError("تاريخ ووقت المقابلة غير صالح");
        }
        scheduledIso = dt.toISOString();
        offer.status = "INTERVIEW_SCHEDULED";
        offer.scheduledInterviewAt = scheduledIso;
        if (parsed.data.enableSoftHold !== false) {
          offer.softHoldUntil = new Date(Date.now() + 24 * 3_600_000).toISOString();
        }

        const waPhone = parsed.data.whatsappPhone?.trim() || cust?.phone || "+966500000000";
        let intv = store.interviews.find((i) => i.offerId === offer.id);
        if (!intv) {
          intv = {
            id: crypto.randomUUID(),
            offerId: offer.id,
            requestId: offer.requestId,
            customerId: offer.customerId,
            candidateId: offer.candidateId,
            coordinatorUserId: auth.userId,
            attempts: [],
            createdAt: now,
          };
          store.interviews.unshift(intv);
        }
        // Respect single-scheduled-attempt rule: mark any prior scheduled attempt rescheduled
        for (const att of intv.attempts) {
          if (att.status === "SCHEDULED") {
            att.status = "RESCHEDULED";
            att.rescheduleReason = "إعادة جدولة من شاشة المطابقة والعروض";
          }
        }
        intv.attempts.push({
          id: crypto.randomUUID(),
          attemptNumber: intv.attempts.length + 1,
          scheduledAt: scheduledIso,
          whatsappPhone: waPhone,
          status: "SCHEDULED",
          rescheduleReason: null,
          requestedBy: "CUSTOMER",
          outcomeNotes: parsed.data.notes,
          recordedByUserId: auth.userId,
          createdAt: now,
        });

        const recipients = Array.from(
          new Set([
            offer.offeredByUserId,
            auth.userId,
            ...(reqObj?.assignedUserId ? [reqObj.assignedUserId] : []),
            ...getRequestManagerUserIds(store, cand?.nationality || null),
          ])
        );
        createNotification({
          userIds: recipients,
          titleAr: `جدولة مقابلة واتساب + حجز مبدئي 24 ساعة (${offer.code})`,
          titleEn: `WhatsApp Interview Scheduled + 24h Soft Hold (${offer.code})`,
          bodyAr: `تمت جدولة مقابلة واتساب للعميل ${custName} مع المرشح/ـة ${candName} (${offer.code}) وتفعيل حجز مبدئي مؤقت لمدة 24 ساعة.`,
          bodyEn: `WhatsApp interview scheduled for ${custName} with ${candName} (${offer.code}) with a 24h temporary soft hold.`,
          priority: "MEDIUM",
          category: "INTERVIEW_REMINDER",
          linkedSection: "matching",
          isSystemSmartAlert: true,
          sourceKey: `intv-sched:${offer.id}:${feedbackId}`,
          actionTarget: {
            section: "matching",
            tab: "offers",
            highlight: offer.code,
            offerId: offer.id,
          },
        });
      }

      // Notify managers if customer verbally accepted so they can run operational approval
      if (parsed.data.feedbackType === "ACCEPTED") {
        const managers = getRequestManagerUserIds(store, cand?.nationality || null);
        createNotification({
          userIds: managers,
          titleAr: `إفادة قبول شفهية جاهزة للحجز الذري (${offer.code})`,
          titleEn: `Verbal Acceptance Ready for Atomic Booking (${offer.code})`,
          bodyAr: `سجّلت خدمة العملاء (${auth.user.fullName}) موافقة العميل ${custName} شفهياً على المرشح/ـة ${candName} (${offer.code}). يتطلب اعتماداً تشغيلياً بصلاحية requests:manage.`,
          bodyEn: `Customer Service (${auth.user.fullName}) logged verbal acceptance by ${custName} for ${candName} (${offer.code}). Operational approval (requests:manage) required.`,
          priority: "HIGH",
          category: "OFFER",
          linkedSection: "matching",
          isSystemSmartAlert: true,
          sourceKey: `verbal-accept:${offer.id}:${feedbackId}`,
          actionTarget: {
            section: "matching",
            tab: "offers",
            highlight: offer.code,
            offerId: offer.id,
          },
        });
      }

      appendAuditLog({
        actorUserId: auth.userId,
        action: "OFFER_FEEDBACK_RECORDED",
        entityName: "CandidateOffer",
        entityId: offer.id,
        ipAddress: getClientIp(req),
        newValues: {
          feedbackType: parsed.data.feedbackType,
          interviewScheduledAt: scheduledIso,
          softHoldUntil: offer.softHoldUntil || null,
        },
      });
      saveStore();
      res.json({ offer });
    } catch (err) {
      next(err);
    }
  });

  // Release / Close an open (or expired) offer cleanly without creating a reservation
  router.post("/offers/:id/release", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["requests:manage"]);
      const schema = z.object({
        status: z.enum(["EXPIRED", "REJECTED_BY_CUSTOMER"]).default("EXPIRED"),
        reason: z.string().trim().min(3).max(500).optional(),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) throw new ValidationError("بيانات تحرير العرض غير صالحة");

      const store = getStore();
      const auth = req.auth!;
      const offer = store.offers.find((o) => o.id === req.params.id);
      if (!offer) throw new NotFoundError("العرض");
      const reqObj = store.requests.find((r) => r.id === offer.requestId);
      if (reqObj && !isRequestInCountryScope(reqObj, auth)) {
        throw new AuthorizationError("هذا العرض خارج النطاق الجغرافي المصرح لحسابك");
      }
      if (!["OFFERED", "INTERVIEW_SCHEDULED"].includes(offer.status)) {
        throw new ValidationError("العرض مغلق بالفعل ولا يحتاج لتحرير");
      }

      const now = new Date().toISOString();
      const oldStatus = offer.status;
      offer.status = parsed.data.status;
      offer.softHoldUntil = null;
      offer.updatedAt = now;

      const linkedIntv = store.interviews.find((i) => i.offerId === offer.id);
      if (linkedIntv) {
        for (const att of linkedIntv.attempts) {
          if (att.status === "SCHEDULED") {
            att.status = "CANCELLED";
            att.outcomeNotes = parsed.data.reason || "تم تحرير العرض وإغلاق المقابلة";
          }
        }
      }

      appendAuditLog({
        actorUserId: auth.userId,
        action: "OFFER_RELEASED",
        entityName: "CandidateOffer",
        entityId: offer.id,
        ipAddress: getClientIp(req),
        oldValues: { status: oldStatus },
        newValues: { status: offer.status, reason: parsed.data.reason || null },
      });
      saveStore();
      res.json({ offer });
    } catch (err) {
      next(err);
    }
  });

  // ATOMIC Operational Acceptance & Reservation — STRICTLY requests:manage ONLY!
  router.post("/offers/:id/accept", requireAuth, async (req, res, next) => {
    try {
      // CANONICAL RULE: ONLY requests:manage (or Owner) — NEVER candidates:manage!
      assertPerm(req.auth!, ["requests:manage"]);
      const store = getStore();
      const auth = req.auth!;
      const offer = store.offers.find((o) => o.id === req.params.id);
      if (!offer) throw new NotFoundError("العرض");
      const preReq = store.requests.find((r) => r.id === offer.requestId);
      if (preReq && !isRequestInCountryScope(preReq, auth)) {
        throw new AuthorizationError("هذا العرض خارج النطاق الجغرافي المصرح لحسابك");
      }

      const idempKey = req.headers["idempotency-key"]?.toString();
      const { body, replayed } = await runWithIdempotency({
        records: store.idempotencyRecords,
        key: idempKey,
        endpoint: `POST /api/offers/${offer.id}/accept`,
        userId: auth.userId,
        persist: saveStore,
        execute: async () => {
          return withOrderedLocks(
            [
              { entity: "Customer", id: offer.customerId },
              { entity: "RecruitmentRequest", id: offer.requestId },
              { entity: "RequestLineItem", id: offer.lineItemId },
              { entity: "RequestQuantityTracker", id: offer.lineItemId },
              { entity: "Candidate", id: offer.candidateId },
              { entity: "CandidateOffer", id: offer.id },
            ],
            async () => {
              if (!["OFFERED", "INTERVIEW_SCHEDULED"].includes(offer.status)) {
                throw new ConcurrencyConflictError("هذا العرض لم يعد مفتوحاً للاعتماد أو تم اعتماده مسبقاً");
              }
              const request = store.requests.find((r) => r.id === offer.requestId);
              if (!request || request.status === "CANCELLED") {
                throw new ValidationError("الطلب غير صالح أو ملغى");
              }
              const lineItem = request.lineItems.find((li) => li.id === offer.lineItemId);
              if (!lineItem) throw new NotFoundError("بند الطلب");
              const candidate = store.candidates.find((c) => c.id === offer.candidateId);
              if (!candidate) throw new NotFoundError("المرشح");
              if (candidate.status !== "AVAILABLE_FOR_MATCHING" || candidate.hasOperationalBlock) {
                throw new ConcurrencyConflictError("المرشح لم يعد متاحاً للمطابقة");
              }
              if (store.reservations.some((rv) => rv.candidateId === candidate.id && rv.status === "ACTIVE")) {
                throw new ConcurrencyConflictError("المرشح محجوز بالفعل لطلب آخر (منع الحجز المزدوج)");
              }

              // 1. Atomic Quantity Engine update (AAQ+1, IPQ+1, RUQ-1)
              applyReservationToLineItem(
                lineItem,
                auth.userId,
                `اعتماد قبول العرض ${offer.code} وحجز المرشح ${candidate.fullName}`
              );
              request.status = deriveRequestStatus(request);
              const now = new Date().toISOString();
              request.updatedAt = now;

              // 2. Lock candidate & accept offer (clear temporary soft hold)
              candidate.status = "RESERVED";
              candidate.updatedAt = now;
              offer.status = "ACCEPTED_BY_CUSTOMER";
              offer.softHoldUntil = null;
              offer.updatedAt = now;

              // 3. Auto-supersede ALL other open offers for the same candidate & cancel their future scheduled interviews
              const supersededOfferIds: string[] = [];
              const supersededOffersMeta: Array<{
                offer: (typeof store.offers)[number];
                requestCode: string;
                customerName: string;
                assignedUserId?: string | null;
              }> = [];

              for (const other of store.offers) {
                if (
                  other.id !== offer.id &&
                  other.candidateId === candidate.id &&
                  ["OFFERED", "INTERVIEW_SCHEDULED"].includes(other.status)
                ) {
                  other.status = "AUTO_SUPERSEDED";
                  other.softHoldUntil = null;
                  other.updatedAt = now;
                  supersededOfferIds.push(other.id);
                  const otherReq = store.requests.find((r) => r.id === other.requestId);
                  const otherCust = store.customers.find((c) => c.id === other.customerId);
                  supersededOffersMeta.push({
                    offer: other,
                    requestCode: otherReq?.code || "-",
                    customerName: otherCust ? otherCust.companyName || otherCust.fullName : "-",
                    assignedUserId: otherReq?.assignedUserId || null,
                  });
                  const linkedIntv = store.interviews.find((i) => i.offerId === other.id);
                  if (linkedIntv) {
                    for (const att of linkedIntv.attempts) {
                      if (att.status === "SCHEDULED") {
                        att.status = "CANCELLED";
                        att.outcomeNotes = "تم استبدال العرض آلياً بسبب حجز المرشح لطلب آخر";
                      }
                    }
                  }
                }
              }

              // Step 3.4: Offer Conflict Smart Notification to staff handling competing offers
              for (const meta of supersededOffersMeta) {
                const conflictRecipients = Array.from(
                  new Set([
                    meta.offer.offeredByUserId,
                    ...(meta.assignedUserId ? [meta.assignedUserId] : []),
                    ...getRequestManagerUserIds(store, candidate.nationality),
                  ])
                );
                createNotification({
                  userIds: conflictRecipients,
                  titleAr: `تعارض عروض: تم حجز ${candidate.fullName} لطلب آخر (${meta.offer.code})`,
                  titleEn: `Offer Conflict: ${candidate.fullName} Reserved Elsewhere (${meta.offer.code})`,
                  bodyAr: `تم اعتماد حجز المرشح/ـة ${candidate.fullName} للطلب ${request.code}، وبالتالي تم استبدال العرض المنافس ${meta.offer.code} (العميل: ${meta.customerName} — ${meta.requestCode}) آلياً. اضغط للانتقال الفوري لاختيار بديل متاح.`,
                  bodyEn: `Candidate ${candidate.fullName} was atomically reserved for ${request.code}; competing offer ${meta.offer.code} (${meta.customerName} — ${meta.requestCode}) was auto-superseded. Click to nominate an available replacement.`,
                  priority: "HIGH",
                  category: "OFFER_CONFLICT",
                  linkedSection: "matching",
                  isSystemSmartAlert: true,
                  sourceKey: `offer-conflict:${meta.offer.id}`,
                  actionTarget: {
                    section: "matching",
                    tab: "match",
                    requestId: meta.offer.requestId,
                    lineItemId: meta.offer.lineItemId,
                    highlight: meta.requestCode,
                  },
                });
              }

              // 4. Create Active Reservation
              const resSeq = await allocateNextCodeNumber("reservation");
              const reservation = {
                id: crypto.randomUUID(),
                code: `RSV-2026-${resSeq}`,
                offerId: offer.id,
                requestId: request.id,
                lineItemId: lineItem.id,
                customerId: request.customerId,
                candidateId: candidate.id,
                status: "ACTIVE" as const,
                approvedByUserId: auth.userId,
                cancellationRequest: null,
                createdAt: now,
                updatedAt: now,
              };
              store.reservations.unshift(reservation);

              // 5. Auto-initiate External Procedure assigned to responsible Representative (by creator or country)
              const matchingReps = store.users.filter(
                (u) =>
                  u.status === "ACTIVE" &&
                  !u.deletedAt &&
                  (u.id === candidate.uploadedByUserId ||
                    ((u.roleIds.includes("role-rep") || Boolean(u.delegateCountry)) &&
                      u.delegateCountry &&
                      matchesCountryScope(candidate.nationality, u.delegateCountry)))
              );
              const repUser =
                matchingReps.find((u) => u.id === candidate.uploadedByUserId) ||
                matchingReps[0] ||
                store.users.find((u) => u.roleIds.includes("role-rep") && u.status === "ACTIVE" && !u.deletedAt);
              const procSeq = await allocateNextCodeNumber("procedure");
              const procedure = {
                id: crypto.randomUUID(),
                code: `EXT-2026-${procSeq}`,
                reservationId: reservation.id,
                requestId: request.id,
                lineItemId: lineItem.id,
                customerId: request.customerId,
                candidateId: candidate.id,
                representativeUserId: repUser?.id || auth.userId,
                stage: "INITIATED" as ExternalProcedureStage,
                musanedContractNo: null,
                visaNumber: null,
                medicalStatus: "PENDING" as const,
                medicalNotes: null,
                flightNumber: null,
                arrivalDate: null,
                arrivalProofVerified: false,
                handover: null,
                timeline: [
                  {
                    stage: "INITIATED" as ExternalProcedureStage,
                    note: `بدء الإجراءات الخارجية تلقائياً بعد اعتماد الحجز ${reservation.code}`,
                    actorUserId: auth.userId,
                    timestamp: now,
                  },
                ],
                createdAt: now,
                updatedAt: now,
              };
              store.procedures.unshift(procedure);

              createNotification({
                userIds: Array.from(
                  new Set([
                    procedure.representativeUserId,
                    ...matchingReps.map((u) => u.id),
                    store.office.ownerId || auth.userId,
                  ])
                ),
                titleAr: `اعتماد حجز جديد وبدء إجراء خارجي (${procedure.code})`,
                titleEn: `Reservation Approved & External Procedure Initiated (${procedure.code})`,
                bodyAr: `تم اعتماد المرشح ${candidate.fullName} للطلب ${request.code} وتحديث محرك الكميات.`,
                bodyEn: `Candidate ${candidate.fullName} reserved for ${request.code}; Quantity Engine updated.`,
                priority: "HIGH",
                category: "RESERVATION",
                linkedSection: "procedures",
                actionTarget: {
                  section: "procedures",
                  highlight: procedure.code,
                  reservationId: reservation.id,
                },
              });

              appendAuditLog({
                actorUserId: auth.userId,
                action: "OFFER_ACCEPTED_RESERVATION_CREATED",
                entityName: "CandidateReservation",
                entityId: reservation.id,
                ipAddress: getClientIp(req),
                newValues: {
                  offerId: offer.id,
                  candidateId: candidate.id,
                  lineItemQuantities: lineItem.quantities,
                  supersededOfferIds,
                  procedureId: procedure.id,
                },
              });
              saveStore();
              return {
                reservation,
                procedure,
                supersededCount: supersededOfferIds.length,
                autoSupersededCount: supersededOfferIds.length,
              };
            }
          );
        },
      });

      res.json({ ...body, idempotencyReplayed: replayed });
    } catch (err) {
      next(err);
    }
  });

  // Reservation Cancellation Workflow (Step 1: Request -> Step 2: Admin Atomic Approval)
  router.post("/reservations/:id/cancel-request", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["customers:manage", "requests:manage"]);
      const schema = z.object({
        reasonCategory: z
          .enum(["CANDIDATE_WITHDREW", "MEDICAL_UNFIT", "CLIENT_CANCELLED", "VISA_ISSUE", "OTHER"])
          .default("OTHER"),
        reason: z.string().trim().min(5, "يرجى إدخال سبب الإلغاء (5 أحرف على الأقل)").max(1000),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        throw new ValidationError("يرجى اختيار تصنيف سبب الإلغاء وكتابة التفاصيل (5 أحرف على الأقل)");
      }
      const { reasonCategory, reason } = parsed.data;

      const store = getStore();
      const auth = req.auth!;
      const rv = store.reservations.find((r) => r.id === req.params.id);
      if (!rv) throw new NotFoundError("الحجز");
      const reqObj = store.requests.find((r) => r.id === rv.requestId);
      if (reqObj && !isRequestInCountryScope(reqObj, auth)) {
        throw new AuthorizationError("هذا الحجز خارج النطاق الجغرافي المصرح لحسابك");
      }
      if (rv.status !== "ACTIVE") throw new ValidationError("لا يمكن طلب إلغاء حجز غير نشط");
      if (rv.cancellationRequest?.status === "PENDING_APPROVAL") {
        throw new ValidationError("يوجد طلب إلغاء معلق بالفعل لهذا الحجز");
      }

      const proc = store.procedures.find((p) => p.reservationId === rv.id);
      const govIssued = Boolean(proc?.visaNumber || proc?.musanedContractNo);

      rv.cancellationRequest = {
        id: crypto.randomUUID(),
        reasonCategory: reasonCategory as CancellationReasonCategory,
        reason,
        requestedByUserId: auth.userId,
        requestedAt: new Date().toISOString(),
        govCancellationRequired: govIssued,
        govCancellationNote: govIssued
          ? "تنبيه: تم إصدار تأشيرة/عقد مساند؛ الإلغاء الداخلي لا يلغي المعاملة الحكومية تلقائياً ويتطلب تسوية ميدانية من المندوب."
          : null,
        status: "PENDING_APPROVAL",
      };

      const cand = store.candidates.find((c) => c.id === rv.candidateId);
      const cust = store.customers.find((c) => c.id === rv.customerId);
      const managers = getRequestManagerUserIds(store, cand?.nationality || null);
      createNotification({
        userIds: managers,
        titleAr: `طلب إلغاء حجز بانتظار الاعتماد (${rv.code})`,
        titleEn: `Reservation Cancellation Pending Approval (${rv.code})`,
        bodyAr: `رفع ${auth.user.fullName} طلب إلغاء للحجز ${rv.code} (${cand?.fullName || ""} — ${
          cust ? cust.companyName || cust.fullName : "-"
        }). السبب: ${reason}`,
        bodyEn: `${auth.user.fullName} submitted a cancellation request for ${rv.code} (${
          cand?.fullName || ""
        }). Reason: ${reason}`,
        priority: govIssued ? "URGENT" : "HIGH",
        category: "CANCELLATION_REQUEST",
        linkedSection: "matching",
        isSystemSmartAlert: true,
        sourceKey: `cancel-req:${rv.id}:${rv.cancellationRequest.id}`,
        actionTarget: {
          section: "matching",
          tab: "reservations",
          highlight: rv.code,
          reservationId: rv.id,
        },
      });

      appendAuditLog({
        actorUserId: auth.userId,
        action: "RESERVATION_CANCELLATION_REQUESTED",
        entityName: "CandidateReservation",
        entityId: rv.id,
        ipAddress: getClientIp(req),
        newValues: { reasonCategory, reason, govCancellationRequired: govIssued },
      });
      saveStore();
      res.json({ reservation: rv });
    } catch (err) {
      next(err);
    }
  });

  router.post("/reservations/:id/approve-cancel", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["requests:manage"]);
      const schema = z.object({
        returnCandidateToAvailable: z.boolean().optional(),
        reasonCategory: z
          .enum(["CANDIDATE_WITHDREW", "MEDICAL_UNFIT", "CLIENT_CANCELLED", "VISA_ISSUE", "OTHER"])
          .optional(),
        reason: z.string().trim().max(1000).optional(),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) throw new ValidationError("بيانات اعتماد الإلغاء غير صالحة");

      const returnCandidateToAvailable = Boolean(parsed.data.returnCandidateToAvailable ?? true);
      const store = getStore();
      const auth = req.auth!;
      const rv = store.reservations.find((r) => r.id === req.params.id);
      if (!rv) throw new NotFoundError("الحجز");
      const preReq = store.requests.find((r) => r.id === rv.requestId);
      if (preReq && !isRequestInCountryScope(preReq, auth)) {
        throw new AuthorizationError("هذا الحجز خارج النطاق الجغرافي المصرح لحسابك");
      }

      const effectiveReason = (parsed.data.reason || rv.cancellationRequest?.reason || "").trim();
      if (effectiveReason.length < 5) {
        throw new ValidationError("يجب توثيق سبب الإلغاء (5 أحرف على الأقل) قبل اعتماد تحرير الكمية");
      }
      const effectiveCategory: CancellationReasonCategory =
        parsed.data.reasonCategory || rv.cancellationRequest?.reasonCategory || "OTHER";

      let requestCode = preReq?.code || "";

      await withOrderedLocks(
        [
          { entity: "RecruitmentRequest", id: rv.requestId },
          { entity: "RequestLineItem", id: rv.lineItemId },
          { entity: "RequestQuantityTracker", id: rv.lineItemId },
          { entity: "Candidate", id: rv.candidateId },
          { entity: "CandidateReservation", id: rv.id },
        ],
        async () => {
          if (rv.status !== "ACTIVE") throw new ValidationError("الحجز غير نشط");
          const request = store.requests.find((r) => r.id === rv.requestId);
          const lineItem = request?.lineItems.find((li) => li.id === rv.lineItemId);
          if (!request || !lineItem) throw new NotFoundError("بند الطلب");
          requestCode = request.code;

          const now = new Date().toISOString();
          const proc = store.procedures.find((p) => p.reservationId === rv.id);
          const govIssued = Boolean(proc?.visaNumber || proc?.musanedContractNo);

          rv.status = "CANCELLED_RELEASED";
          rv.updatedAt = now;
          if (rv.cancellationRequest) {
            rv.cancellationRequest.reasonCategory = effectiveCategory;
            rv.cancellationRequest.reason = effectiveReason;
            rv.cancellationRequest.status = "APPROVED";
            rv.cancellationRequest.reviewedByUserId = auth.userId;
            rv.cancellationRequest.reviewedAt = now;
          } else {
            rv.cancellationRequest = {
              id: crypto.randomUUID(),
              reasonCategory: effectiveCategory,
              reason: effectiveReason,
              requestedByUserId: auth.userId,
              requestedAt: now,
              govCancellationRequired: govIssued,
              govCancellationNote: govIssued
                ? "تنبيه: تم إصدار تأشيرة/عقد مساند؛ يتطلب متابعة إلغاء حكومي من المندوب."
                : null,
              status: "APPROVED",
              reviewedByUserId: auth.userId,
              reviewedAt: now,
            };
          }

          const offer = store.offers.find((o) => o.id === rv.offerId);
          if (offer) {
            offer.status = "CANCELLED_AFTER_ACCEPTANCE";
            offer.softHoldUntil = null;
            offer.updatedAt = now;
          }

          applyCancellationReleaseToLineItem(
            lineItem,
            auth.userId,
            `اعتماد إلغاء الحجز ${rv.code} وتحرير الكمية — السبب: ${effectiveReason}`
          );
          request.status = deriveRequestStatus(request);
          request.updatedAt = now;

          if (proc && proc.stage !== "HANDED_OVER") {
            proc.stage = "CANCELLED";
            proc.timeline.unshift({
              stage: "CANCELLED",
              note: rv.cancellationRequest?.govCancellationRequired
                ? `تم الإلغاء الداخلي (${effectiveReason}) — بانتظار استكمال المندوب لإجراءات الإلغاء الحكومية في مساند/السفارة`
                : `تم إلغاء الإجراء الخارجي تبعاً لإلغاء الحجز (${effectiveReason})`,
              actorUserId: auth.userId,
              timestamp: now,
            });
            proc.updatedAt = now;
          }

          const candidate = store.candidates.find((c) => c.id === rv.candidateId);
          if (candidate) {
            const hasOtherActive = store.reservations.some(
              (other) => other.id !== rv.id && other.candidateId === candidate.id && other.status === "ACTIVE"
            );
            if (effectiveCategory === "CANDIDATE_WITHDREW") {
              candidate.status = "WITHDRAWN";
            } else if (effectiveCategory === "MEDICAL_UNFIT") {
              candidate.medicalStatus = "UNFIT";
              candidate.hasOperationalBlock = true;
              candidate.operationalBlockReason = effectiveReason;
              candidate.status = "UNDER_REVIEW";
            } else if (returnCandidateToAvailable && !hasOtherActive && !candidate.hasOperationalBlock) {
              candidate.status = "AVAILABLE_FOR_MATCHING";
            } else {
              candidate.status = "UNDER_REVIEW";
            }
            candidate.updatedAt = now;
          }

          appendAuditLog({
            actorUserId: auth.userId,
            action: "RESERVATION_CANCELLED_RELEASED",
            entityName: "CandidateReservation",
            entityId: rv.id,
            ipAddress: getClientIp(req),
            newValues: {
              reasonCategory: effectiveCategory,
              reason: effectiveReason,
              quantities: lineItem.quantities,
              candidateStatus: candidate?.status,
            },
          });
          saveStore();
        }
      );

      res.json({
        reservation: rv,
        requestId: rv.requestId,
        lineItemId: rv.lineItemId,
        requestCode,
      });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // WhatsApp Interviews & Attempts (Strict Single-Scheduled-Attempt Guard)
}
