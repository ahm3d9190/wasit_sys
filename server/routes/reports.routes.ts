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
  getFinanceSettings,
  getReportSettings,
  roundSar,
  getExternalProcedureSettings,
  isProcedureInCountryScope,
  computeProcedureSlaMetrics,
  readOptionalDeleteReason,
  moveToRecycleBin,
} from "../helpers/domainHelpers.ts";

export function registerReportRoutes(router: express.Router): void {
  // Reports, Visual Analytics, Universal Print Hub & Official Letterhead CRUD
  // -------------------------------------------------------------------------
  const REPORTS_ANY_VIEW_PERMS: PermissionCode[] = [
    "reports:view",
    "reports:customize",
    "reports:letterhead:manage",
    "reports:print:universal",
    "reports:export",
  ];

  function isReportOwnerOrManager(auth: AuthContext): boolean {
    return auth.isOwner || auth.roles.includes("General Manager");
  }

  function inDateWindow(iso: string | null | undefined, fromMs: number | null, toMs: number | null): boolean {
    if (fromMs === null && toMs === null) return true;
    if (!iso) return false;
    const ms = new Date(iso).getTime();
    if (Number.isNaN(ms)) return false;
    if (fromMs !== null && ms < fromMs) return false;
    if (toMs !== null && ms > toMs) return false;
    return true;
  }

  router.get("/reports/settings", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, REPORTS_ANY_VIEW_PERMS);
      const store = getStore();
      res.json({
        settings: getReportSettings(store),
        canManageSettings: isReportOwnerOrManager(req.auth!),
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/reports/settings", requireAuth, (req, res, next) => {
    try {
      if (!isReportOwnerOrManager(req.auth!)) {
        throw new AuthorizationError("تعديل إعدادات التقارير والطباعة مقصور على مالك المكتب والمدير العام فقط");
      }
      const schema = z.object({
        features: z
          .object({
            visualChartsEnabled: z.boolean().optional(),
            universalPrintHubEnabled: z.boolean().optional(),
            analyticalContentEditEnabled: z.boolean().optional(),
            officialStampDefaultOn: z.boolean().optional(),
          })
          .optional(),
        defaultLetterheadFooterAr: z.string().trim().min(3).max(400).optional(),
        defaultLetterheadFooterEn: z.string().trim().min(3).max(400).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("بيانات إعدادات التقارير والطباعة غير صالحة");
      }
      const store = getStore();
      const prev = getReportSettings(store);
      const updated: ReportSettings = {
        features: {
          ...prev.features,
          ...(parsed.data.features || {}),
        },
        defaultLetterheadFooterAr:
          parsed.data.defaultLetterheadFooterAr !== undefined
            ? parsed.data.defaultLetterheadFooterAr
            : prev.defaultLetterheadFooterAr,
        defaultLetterheadFooterEn:
          parsed.data.defaultLetterheadFooterEn !== undefined
            ? parsed.data.defaultLetterheadFooterEn
            : prev.defaultLetterheadFooterEn,
      };
      store.office.settings.reportSettings = updated;
      store.office.updatedAt = new Date().toISOString();
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "REPORT_SETTINGS_UPDATED",
        entityName: "ReportSettings",
        entityId: store.office.id,
        ipAddress: getClientIp(req),
        oldValues: prev as unknown as Record<string, unknown>,
        newValues: updated as unknown as Record<string, unknown>,
      });
      saveStore();
      res.json({ settings: updated });
    } catch (err) {
      next(err);
    }
  });

  router.get("/reports/overview", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, REPORTS_ANY_VIEW_PERMS);
      const auth = req.auth!;
      const store = getStore();
      const masking = getEffectiveFieldMasking(auth);
      const reportSettings = getReportSettings(store);
      const procSettings = getExternalProcedureSettings(store);
      const effectiveScope = getEffectiveCountryScope(auth);

      const fromStr = req.query.fromDate?.toString().trim() || "";
      const toStr = req.query.toDate?.toString().trim() || "";
      const rawCountryFilter = req.query.country?.toString().trim() || "";
      const staffFilter = req.query.staffId?.toString().trim() || "";
      const effectiveCountryFilter = effectiveScope || rawCountryFilter;

      const fromMs = fromStr ? new Date(`${fromStr}T00:00:00.000Z`).getTime() : null;
      const toMs = toStr ? new Date(`${toStr}T23:59:59.999Z`).getTime() : null;
      const validFromMs = fromMs !== null && !Number.isNaN(fromMs) ? fromMs : null;
      const validToMs = toMs !== null && !Number.isNaN(toMs) ? toMs : null;

      // Filtered Requests (unified quantities + country + staff + date)
      const scopedRequests = store.requests.filter((r) => {
        if (!isRequestInCountryScope(r, auth)) return false;
        if (!inDateWindow(r.createdAt, validFromMs, validToMs)) return false;
        if (staffFilter && r.assignedUserId !== staffFilter) return false;
        if (
          effectiveCountryFilter &&
          !r.lineItems.some((li) => matchesCountryScope(li.nationality, effectiveCountryFilter)) &&
          !(r.stageRows || []).some((sr) => matchesCountryScope(sr.nationality, effectiveCountryFilter))
        ) {
          return false;
        }
        return true;
      });
      const reqIdSet = new Set(scopedRequests.map((r) => r.id));

      // Filtered Candidates
      const scopedCandidates = store.candidates.filter((c) => {
        if (effectiveScope && !matchesCountryScope(c.nationality, effectiveScope)) return false;
        if (effectiveCountryFilter && !matchesCountryScope(c.nationality, effectiveCountryFilter)) return false;
        if (!inDateWindow(c.createdAt, validFromMs, validToMs)) return false;
        return true;
      });

      // Filtered Offers & Interviews & Reservations
      const scopedOffers = store.offers.filter((o) => {
        if (!inDateWindow(o.createdAt, validFromMs, validToMs)) return false;
        if (staffFilter && o.offeredByUserId !== staffFilter) return false;
        if (effectiveCountryFilter && !reqIdSet.has(o.requestId)) {
          const cand = store.candidates.find((c) => c.id === o.candidateId);
          if (!cand || !matchesCountryScope(cand.nationality, effectiveCountryFilter)) return false;
        }
        return true;
      });

      const scopedInterviews = store.interviews.filter((iv) => {
        if (!inDateWindow(iv.createdAt, validFromMs, validToMs)) return false;
        if (staffFilter && iv.coordinatorUserId !== staffFilter) return false;
        if (effectiveCountryFilter) {
          const cand = store.candidates.find((c) => c.id === iv.candidateId);
          if (!cand || !matchesCountryScope(cand.nationality, effectiveCountryFilter)) return false;
        }
        return true;
      });

      const scopedReservations = store.reservations.filter((resv) => {
        if (!inDateWindow(resv.createdAt, validFromMs, validToMs)) return false;
        if (staffFilter && resv.approvedByUserId !== staffFilter) return false;
        if (effectiveCountryFilter) {
          const cand = store.candidates.find((c) => c.id === resv.candidateId);
          if (!cand || !matchesCountryScope(cand.nationality, effectiveCountryFilter)) return false;
        }
        return true;
      });

      // Filtered Procedures + SLA metrics
      const nowMs = Date.now();
      const scopedProcedures = store.procedures.filter((p) => {
        if (!isProcedureInCountryScope(p, store, auth)) return false;
        if (!inDateWindow(p.createdAt, validFromMs, validToMs)) return false;
        if (staffFilter && p.representativeUserId !== staffFilter) return false;
        if (effectiveCountryFilter) {
          const cand = store.candidates.find((c) => c.id === p.candidateId);
          if (!cand || !matchesCountryScope(cand.nationality, effectiveCountryFilter)) return false;
        }
        return true;
      });

      let slaOnTimeCount = 0;
      let slaOverdueCount = 0;
      let slaUnresponsiveCount = 0;
      for (const p of scopedProcedures) {
        const sla = computeProcedureSlaMetrics(p, procSettings, nowMs);
        if (p.stage !== "CANCELLED" && p.stage !== "FILE_CANCELLED") {
          if (sla.isUnresponsiveEscalated) {
            slaUnresponsiveCount += 1;
            slaOverdueCount += 1;
          } else if (sla.slaStatus === "OVERDUE") {
            slaOverdueCount += 1;
          } else {
            slaOnTimeCount += 1;
          }
        }
      }
      const activeOrHandedProcs = scopedProcedures.filter(
        (p) => p.stage !== "CANCELLED" && p.stage !== "FILE_CANCELLED"
      ).length;
      const slaComplianceRate =
        activeOrHandedProcs > 0 ? Math.round((slaOnTimeCount / activeOrHandedProcs) * 100) : 100;

      // Exact unified quantity formulas across scopedRequests (preserving ERQ=ORQ-CQ, IPQ=AAQ-DHQ, RUQ=ERQ-AAQ)
      let totalOrq = 0;
      let totalCq = 0;
      let totalErq = 0;
      let totalBookedAaq = 0;
      let totalDeliveredDhq = 0;
      let totalInProgressIpq = 0;
      let totalRemainingRuq = 0;

      const natCounts: Record<string, number> = {};
      const profCounts: Record<string, number> = {};

      for (const r of scopedRequests) {
        for (const li of r.lineItems) {
          const q = li.quantities;
          const erq = q.orq - q.cq;
          const ipq = Math.max(0, q.aaq - q.dhq);
          const ruq = Math.max(0, erq - q.aaq);
          totalOrq += q.orq;
          totalCq += q.cq;
          totalErq += erq;
          totalBookedAaq += q.aaq;
          totalDeliveredDhq += q.dhq;
          totalInProgressIpq += ipq;
          totalRemainingRuq += ruq;

          if (li.nationality?.trim()) {
            natCounts[li.nationality.trim()] = (natCounts[li.nationality.trim()] || 0) + Math.max(1, erq);
          }
          if (li.profession?.trim()) {
            profCounts[li.profession.trim()] = (profCounts[li.profession.trim()] || 0) + Math.max(1, erq);
          }
        }
      }
      if (Object.keys(natCounts).length === 0) {
        for (const c of scopedCandidates) {
          if (c.nationality?.trim()) natCounts[c.nationality.trim()] = (natCounts[c.nationality.trim()] || 0) + 1;
          if (c.profession?.trim()) profCounts[c.profession.trim()] = (profCounts[c.profession.trim()] || 0) + 1;
        }
      }

      const topNationalities = Object.entries(natCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([label, count]) => ({ label, count }));
      const topProfessions = Object.entries(profCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([label, count]) => ({ label, count }));

      const byStatus = {
        OPEN: scopedRequests.filter((r) => r.status === "OPEN").length,
        IN_PROGRESS: scopedRequests.filter((r) => r.status === "IN_PROGRESS").length,
        PARTIALLY_FULFILLED: scopedRequests.filter((r) => r.status === "PARTIALLY_FULFILLED").length,
        COMPLETED: scopedRequests.filter((r) => r.status === "COMPLETED").length,
        CANCELLED: scopedRequests.filter((r) => r.status === "CANCELLED").length,
      };
      const totalOffers = scopedOffers.length;
      const acceptedOffers = scopedOffers.filter((o) => ["ACCEPTED_BY_CUSTOMER", "COMPLETED"].includes(o.status)).length;
      const acceptanceRate = totalOffers > 0 ? Math.round((acceptedOffers / totalOffers) * 100) : 0;

      // 6-stage recruitment funnel
      const openRequestCount = scopedRequests.filter((r) => r.status !== "CANCELLED").length;
      const activeReservationCount = scopedReservations.filter((r) => r.status !== "CANCELLED_RELEASED").length;
      const handedOverProcsCount = scopedProcedures.filter((p) => p.stage === "HANDED_OVER").length;
      const pipelineFunnel = [
        { key: "OPEN_REQUESTS", labelAr: "طلبات مفتوحة ونشطة", labelEn: "Open & Active Requests", count: openRequestCount },
        { key: "OFFERS_MATCHING", labelAr: "عروض ومطابقة", labelEn: "Matching & Offers", count: totalOffers },
        { key: "WHATSAPP_INTERVIEWS", labelAr: "مقابلات واتساب", labelEn: "WhatsApp Interviews", count: scopedInterviews.length },
        { key: "ACTIVE_RESERVATIONS", labelAr: "حجوزات نشطة ومعتمدة", labelEn: "Active Reservations", count: activeReservationCount },
        { key: "EXTERNAL_PROCEDURES", labelAr: "إجراءات خارجية", labelEn: "External Procedures", count: activeOrHandedProcs },
        { key: "OFFICIAL_HANDOVER", labelAr: "تم التسليم الرسمي", labelEn: "Official Handover Gate", count: handedOverProcsCount },
      ];

      // Finance & Monthly Cashflow (strictly masked when hideFinancialAmounts is true)
      let financeSummary: {
        totalInvoicedSar: number;
        totalCollectedSar: number;
        totalExpensesSar: number;
        cashSurplusSar: number;
        monthlyCashflow: Array<{
          period: string;
          labelAr: string;
          labelEn: string;
          invoicedSar: number;
          collectedSar: number;
          expensesSar: number;
          cashSurplusSar: number;
        }>;
      } | null = null;

      if (!masking.hideFinancialAmounts) {
        const scopedInvoices = store.invoices.filter(
          (i) =>
            i.status !== "VOIDED" &&
            inDateWindow(i.createdAt, validFromMs, validToMs) &&
            (!effectiveCountryFilter || reqIdSet.has(i.requestId))
        );
        const scopedPayments = store.payments.filter(
          (p) =>
            inDateWindow(p.createdAt, validFromMs, validToMs) &&
            (!effectiveCountryFilter || reqIdSet.has(p.requestId))
        );
        const scopedExpenses = store.expenses.filter(
          (e) =>
            inDateWindow(e.createdAt, validFromMs, validToMs) &&
            (!effectiveCountryFilter || !e.requestId || reqIdSet.has(e.requestId))
        );

        const totalInvoicedSar = roundSar(scopedInvoices.reduce((s, i) => s + i.totalAmountSar, 0));
        const totalCollectedSar = roundSar(
          scopedPayments.reduce((s, p) => s + (p.isReversal ? -p.amountSar : p.amountSar), 0)
        );
        const totalExpensesSar = roundSar(
          scopedExpenses.reduce((s, e) => s + (e.isReversal ? -e.amountSar : e.amountSar), 0)
        );
        const cashSurplusSar = roundSar(totalCollectedSar - totalExpensesSar);

        const bucketMap = new Map<
          string,
          { invoicedSar: number; collectedSar: number; expensesSar: number }
        >();
        const ensureBucket = (iso: string) => {
          const d = new Date(iso);
          const key = Number.isNaN(d.getTime())
            ? new Date().toISOString().slice(0, 7)
            : `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
          let b = bucketMap.get(key);
          if (!b) {
            b = { invoicedSar: 0, collectedSar: 0, expensesSar: 0 };
            bucketMap.set(key, b);
          }
          return b;
        };

        for (const inv of scopedInvoices) ensureBucket(inv.createdAt).invoicedSar += inv.totalAmountSar;
        for (const pay of scopedPayments) {
          ensureBucket(pay.createdAt).collectedSar += pay.isReversal ? -pay.amountSar : pay.amountSar;
        }
        for (const exp of scopedExpenses) {
          ensureBucket(exp.createdAt).expensesSar += exp.isReversal ? -exp.amountSar : exp.amountSar;
        }

        const monthlyCashflow = Array.from(bucketMap.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .slice(-6)
          .map(([period, vals]) => {
            const [yr, mo] = period.split("-").map(Number);
            const dt = new Date(Date.UTC(yr || 2026, (mo || 1) - 1, 1));
            return {
              period,
              labelAr: dt.toLocaleDateString("ar-SA-u-nu-latn", { month: "short", year: "numeric" }),
              labelEn: dt.toLocaleDateString("en-US", { month: "short", year: "2-digit" }),
              invoicedSar: roundSar(vals.invoicedSar),
              collectedSar: roundSar(vals.collectedSar),
              expensesSar: roundSar(vals.expensesSar),
              cashSurplusSar: roundSar(vals.collectedSar - vals.expensesSar),
            };
          });

        financeSummary = {
          totalInvoicedSar,
          totalCollectedSar,
          totalExpensesSar,
          cashSurplusSar,
          monthlyCashflow,
        };
      }

      const employeePerformance = store.users
        .filter((u) => !u.deletedAt && (!staffFilter || u.id === staffFilter))
        .map((u) => ({
          id: u.id,
          fullName: u.fullName,
          role: store.office.ownerId === u.id ? "Owner" : toPublicUser(u, store).roles[0] || "-",
          requestsAssigned: scopedRequests.filter((r) => r.assignedUserId === u.id).length,
          offersCreated: scopedOffers.filter((o) => o.offeredByUserId === u.id).length,
          interviewsCoordinated: scopedInterviews.filter((iv) => iv.coordinatorUserId === u.id).length,
          proceduresHandled: scopedProcedures.filter((p) => p.representativeUserId === u.id).length,
          auditActions: store.auditLogs.filter(
            (a) => a.actorUserId === u.id && inDateWindow(a.createdAt, validFromMs, validToMs)
          ).length,
        }));

      const delegatePerformance = store.users
        .filter((u) => {
          if (u.deletedAt) return false;
          if (staffFilter && u.id !== staffFilter) return false;
          const pub = toPublicUser(u, store);
          const hasProcs = scopedProcedures.some((p) => p.representativeUserId === u.id);
          return pub.roles.includes("Representative") || Boolean(pub.delegateCountry) || hasProcs;
        })
        .map((u) => {
          const pub = toPublicUser(u, store);
          const myProcs = scopedProcedures.filter(
            (p) =>
              p.representativeUserId === u.id &&
              p.stage !== "CANCELLED" &&
              p.stage !== "FILE_CANCELLED"
          );
          let onTimeCount = 0;
          let overdueCount = 0;
          let unresponsiveCount = 0;
          let handedOverCount = 0;
          for (const p of myProcs) {
            if (p.stage === "HANDED_OVER") handedOverCount += 1;
            const sla = computeProcedureSlaMetrics(p, procSettings, nowMs);
            if (sla.isUnresponsiveEscalated) {
              unresponsiveCount += 1;
              overdueCount += 1;
            } else if (sla.slaStatus === "OVERDUE") {
              overdueCount += 1;
            } else {
              onTimeCount += 1;
            }
          }
          const complianceRate =
            myProcs.length > 0 ? Math.round((onTimeCount / myProcs.length) * 100) : 100;
          return {
            id: u.id,
            fullName: u.fullName,
            country: pub.delegateCountry || null,
            totalProcedures: myProcs.length,
            onTimeCount,
            overdueCount,
            unresponsiveCount,
            handedOverCount,
            complianceRate,
          };
        });

      const allCountries = Array.from(
        new Set([
          ...(store.delegateCountries || []).map((d) => d.nameAr),
          ...store.requests.flatMap((r) => r.lineItems.map((li) => li.nationality)).filter(Boolean),
          ...store.candidates.map((c) => c.nationality).filter(Boolean),
        ])
      ).sort((a, b) => a.localeCompare(b, "ar"));

      const hasPerm = (perm: PermissionCode) => auth.isOwner || auth.permissions.includes(perm);
      const rbac = {
        canView: hasPerm("reports:view") || hasPerm("reports:customize") || hasPerm("reports:letterhead:manage"),
        canCustomize: hasPerm("reports:customize"),
        canManageLetterhead: hasPerm("reports:letterhead:manage"),
        canUniversalPrint: hasPerm("reports:print:universal") || hasPerm("reports:view"),
        canExport: hasPerm("reports:export") || hasPerm("reports:view"),
        canManageSettings: isReportOwnerOrManager(auth),
        hideFinancialAmounts: masking.hideFinancialAmounts,
        hideClientPhones: masking.hideClientPhones,
        countryScopedAccess: Boolean(effectiveScope),
        delegateCountry: effectiveScope,
      };

      res.json({
        office: store.office,
        settings: reportSettings,
        rbac,
        filterOptions: {
          countries: effectiveScope ? [effectiveScope] : allCountries,
          staff: store.users
            .filter((u) => !u.deletedAt && u.status === "ACTIVE")
            .map((u) => ({
              id: u.id,
              fullName: u.fullName,
              role: store.office.ownerId === u.id ? "Owner" : toPublicUser(u, store).roles[0] || "-",
            })),
        },
        vitalKpis: {
          totalRequests: scopedRequests.length,
          activeRequests: scopedRequests.filter((r) => !["COMPLETED", "CANCELLED"].includes(r.status)).length,
          totalOrq,
          totalCq,
          totalErq,
          totalBookedAaq,
          totalInProgressIpq,
          totalDeliveredDhq,
          totalRemainingRuq,
          offersAcceptanceRate: acceptanceRate,
          acceptedOffers,
          totalOffers,
          totalProcedures: activeOrHandedProcs,
          slaOnTimeCount,
          slaOverdueCount,
          slaUnresponsiveCount,
          slaComplianceRate,
        },
        requestsByStatus: byStatus,
        offersMetrics: { totalOffers, acceptedOffers, acceptanceRate },
        candidatesByStatus: {
          AVAILABLE_FOR_MATCHING: scopedCandidates.filter((c) => c.status === "AVAILABLE_FOR_MATCHING").length,
          UNDER_REVIEW: scopedCandidates.filter((c) => c.status === "UNDER_REVIEW").length,
          RESERVED: scopedCandidates.filter((c) => c.status === "RESERVED").length,
          HIRED: scopedCandidates.filter((c) => c.status === "HIRED").length,
        },
        proceduresByStage: {
          INITIATED: scopedProcedures.filter((p) => p.stage === "INITIATED").length,
          GOV_AUTH_PENDING: scopedProcedures.filter((p) => p.stage === "GOV_AUTH_PENDING").length,
          MEDICAL_CHECK: scopedProcedures.filter((p) => p.stage === "MEDICAL_CHECK").length,
          VISA_ISSUED: scopedProcedures.filter((p) => p.stage === "VISA_ISSUED").length,
          TICKET_BOOKED: scopedProcedures.filter((p) => p.stage === "TICKET_BOOKED").length,
          TRAVELLED: scopedProcedures.filter((p) => p.stage === "TRAVELLED").length,
          ARRIVED_PENDING_HANDOVER: scopedProcedures.filter((p) => p.stage === "ARRIVED_PENDING_HANDOVER").length,
          HANDED_OVER: handedOverProcsCount,
        },
        pipelineFunnel,
        topNationalities,
        topProfessions,
        finance: financeSummary,
        employeePerformance,
        delegatePerformance,
        documentAccessLogs: store.documentAccessLogs
          .filter((l) => inDateWindow(l.createdAt, validFromMs, validToMs))
          .slice(0, 20),
        liveSnapshot: {
          activeRequests: scopedRequests.slice(0, 12).map((r) => {
            const cust = store.customers.find((c) => c.id === r.customerId);
            const tot = r.lineItems.reduce(
              (acc, li) => {
                const erq = li.quantities.orq - li.quantities.cq;
                acc.orq += li.quantities.orq;
                acc.erq += erq;
                acc.aaq += li.quantities.aaq;
                acc.dhq += li.quantities.dhq;
                acc.ruq += Math.max(0, erq - li.quantities.aaq);
                return acc;
              },
              { orq: 0, erq: 0, aaq: 0, dhq: 0, ruq: 0 }
            );
            return {
              code: r.code,
              customerName: cust?.companyName || cust?.fullName || "-",
              professionSummary: r.lineItems.map((li) => `${li.profession} (${li.nationality})`).join("، "),
              status: r.status,
              ...tot,
            };
          }),
          activeProcedures: scopedProcedures
            .filter((p) => p.stage !== "CANCELLED" && p.stage !== "FILE_CANCELLED")
            .slice(0, 12)
            .map((p) => {
              const cand = store.candidates.find((c) => c.id === p.candidateId);
              const cust = store.customers.find((c) => c.id === p.customerId);
              const rep = store.users.find((u) => u.id === p.representativeUserId);
              const sla = computeProcedureSlaMetrics(p, procSettings, nowMs);
              return {
                code: p.code,
                candidateName: cand?.fullName || "-",
                customerName: cust?.companyName || cust?.fullName || "-",
                delegateName: rep?.fullName || "-",
                stage: p.stage,
                slaStatus: sla.isUnresponsiveEscalated ? "DELEGATE_NO_RESPONSE" : sla.slaStatus,
                stageAgeDays: sla.stageAgeDays,
              };
            }),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/reports/export", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["reports:export", "reports:view"]);
      const scope = (req.query.scope?.toString() || "requests") as
        | "requests"
        | "finance"
        | "staff"
        | "procedures";
      const store = getStore();
      const masking = getEffectiveFieldMasking(req.auth!);
      const procSettings = getExternalProcedureSettings(store);

      if (scope === "finance" && masking.hideFinancialAmounts) {
        throw new AuthorizationError("حسابك مقيد عن تصدير البيانات والمبالغ المالية");
      }

      let csv = "";
      if (scope === "finance") {
        csv = "\uFEFFCode,Type,Amount_SAR,Method,Party,Reference,Date\n";
        for (const v of store.vouchers) {
          csv +=
            [
              sanitizeCsvCell(v.code),
              sanitizeCsvCell(v.type),
              v.amountSar,
              sanitizeCsvCell(v.method),
              sanitizeCsvCell(v.partyName),
              sanitizeCsvCell(v.referenceNo),
              sanitizeCsvCell(v.createdAt),
            ].join(",") + "\n";
        }
      } else if (scope === "staff") {
        csv = "\uFEFFEmployee,Role,RequestsAssigned,OffersCreated,ProceduresHandled,AuditActions\n";
        for (const u of store.users.filter((x) => !x.deletedAt)) {
          csv +=
            [
              sanitizeCsvCell(u.fullName),
              sanitizeCsvCell(store.office.ownerId === u.id ? "Owner" : toPublicUser(u, store).roles[0] || "-"),
              store.requests.filter((r) => r.assignedUserId === u.id).length,
              store.offers.filter((o) => o.offeredByUserId === u.id).length,
              store.procedures.filter((p) => p.representativeUserId === u.id).length,
              store.auditLogs.filter((a) => a.actorUserId === u.id).length,
            ].join(",") + "\n";
        }
      } else if (scope === "procedures") {
        csv = "\uFEFFProcedureCode,RequestCode,Candidate,Nationality,Customer,Delegate,Stage,SLA_Status,StageAgeDays\n";
        for (const p of store.procedures.filter((proc) => isProcedureInCountryScope(proc, store, req.auth!))) {
          const cand = store.candidates.find((c) => c.id === p.candidateId);
          const cust = store.customers.find((c) => c.id === p.customerId);
          const rep = store.users.find((u) => u.id === p.representativeUserId);
          const reqObj = store.requests.find((r) => r.id === p.requestId);
          const sla = computeProcedureSlaMetrics(p, procSettings);
          csv +=
            [
              sanitizeCsvCell(p.code),
              sanitizeCsvCell(reqObj?.code || "-"),
              sanitizeCsvCell(cand?.fullName || "-"),
              sanitizeCsvCell(cand?.nationality || "-"),
              sanitizeCsvCell(cust?.companyName || cust?.fullName || "-"),
              sanitizeCsvCell(rep?.fullName || "-"),
              sanitizeCsvCell(p.stage),
              sanitizeCsvCell(sla.isUnresponsiveEscalated ? "DELEGATE_NO_RESPONSE" : sla.slaStatus),
              sla.stageAgeDays,
            ].join(",") + "\n";
        }
      } else {
        csv = "\uFEFFRequestCode,Customer,Profession,Nationality,ORQ,CQ,ERQ,AAQ,DHQ,IPQ,RUQ,Status\n";
        for (const r of store.requests.filter((reqItem) => isRequestInCountryScope(reqItem, req.auth!))) {
          const cust = store.customers.find((c) => c.id === r.customerId);
          for (const li of r.lineItems) {
            const q = li.quantities;
            const erq = q.orq - q.cq;
            const ipq = Math.max(0, q.aaq - q.dhq);
            const ruq = Math.max(0, erq - q.aaq);
            csv +=
              [
                sanitizeCsvCell(r.code),
                sanitizeCsvCell(cust?.companyName || cust?.fullName || ""),
                sanitizeCsvCell(li.profession),
                sanitizeCsvCell(li.nationality),
                q.orq,
                q.cq,
                erq,
                q.aaq,
                q.dhq,
                ipq,
                ruq,
                sanitizeCsvCell(r.status),
              ].join(",") + "\n";
          }
        }
      }

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "SENSITIVE_REPORT_EXPORTED",
        entityName: "Report",
        entityId: scope,
        ipAddress: getClientIp(req),
        newValues: { scope, format: "CSV" },
      });
      saveStore();
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="wasit_${scope}_report.csv"`);
      res.send(csv);
    } catch (err) {
      next(err);
    }
  });

  // Universal Document Print Center Index & Sanitized Fetch
  router.get("/reports/universal-print/index", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["reports:print:universal", "reports:view"]);
      const store = getStore();
      const auth = req.auth!;
      const settings = getReportSettings(store);
      const masking = getEffectiveFieldMasking(auth);

      if (!settings.features.universalPrintHubEnabled && !isReportOwnerOrManager(auth)) {
        res.json({
          enabled: false,
          items: [],
          rbac: {
            hideFinancialAmounts: masking.hideFinancialAmounts,
            hideClientPhones: masking.hideClientPhones,
            countryScopedAccess: Boolean(getEffectiveCountryScope(auth)),
          },
        });
        return;
      }

      interface UniversalPrintCatalogItem {
        id: string;
        category:
          | "INVOICE"
          | "QUOTE"
          | "RECEIPT_VOUCHER"
          | "PAYMENT_VOUCHER"
          | "CUSTOMER_STATEMENT"
          | "REQUEST"
          | "CUSTOMER"
          | "CANDIDATE"
          | "PROCEDURE"
          | "CUSTOM_REPORT"
          | "ANALYTICS_PRESET";
        group: "FINANCIAL" | "OPERATIONAL" | "REPORTS";
        code: string;
        titleAr: string;
        titleEn: string;
        subtitleAr: string;
        subtitleEn: string;
        status: string;
        date: string;
      }

      const items: UniversalPrintCatalogItem[] = [];
      const effectiveScope = getEffectiveCountryScope(auth);

      if (!masking.hideFinancialAmounts) {
        for (const inv of store.invoices) {
          const cust = store.customers.find((c) => c.id === inv.customerId);
          const reqObj = store.requests.find((r) => r.id === inv.requestId);
          if (reqObj && !isRequestInCountryScope(reqObj, auth)) continue;
          items.push({
            id: inv.id,
            category: "INVOICE",
            group: "FINANCIAL",
            code: inv.code,
            titleAr: `فاتورة ضريبية — ${cust?.companyName || cust?.fullName || "-"}`,
            titleEn: `Tax Invoice — ${cust?.companyName || cust?.fullName || "-"}`,
            subtitleAr: `طلب ${reqObj?.code || "-"} · الإجمالي ${inv.totalAmountSar} ر.س`,
            subtitleEn: `Request ${reqObj?.code || "-"} · Total SAR ${inv.totalAmountSar}`,
            status: inv.status,
            date: inv.createdAt,
          });
        }

        for (const q of store.quotes) {
          const cust = store.customers.find((c) => c.id === q.customerId);
          const reqObj = store.requests.find((r) => r.id === q.requestId);
          if (reqObj && !isRequestInCountryScope(reqObj, auth)) continue;
          items.push({
            id: q.id,
            category: "QUOTE",
            group: "FINANCIAL",
            code: q.code,
            titleAr: `عرض سعر — ${cust?.companyName || cust?.fullName || "-"}`,
            titleEn: `Quotation — ${cust?.companyName || cust?.fullName || "-"}`,
            subtitleAr: `طلب ${reqObj?.code || "-"} · القيمة ${q.amountSar} ر.س`,
            subtitleEn: `Request ${reqObj?.code || "-"} · Amount SAR ${q.amountSar}`,
            status: q.status,
            date: q.createdAt,
          });
        }

        for (const v of store.vouchers) {
          items.push({
            id: v.id,
            category: v.type === "RECEIPT" ? "RECEIPT_VOUCHER" : "PAYMENT_VOUCHER",
            group: "FINANCIAL",
            code: v.code,
            titleAr: `${v.type === "RECEIPT" ? "سند قبض" : "سند صرف"} — ${v.partyName}`,
            titleEn: `${v.type === "RECEIPT" ? "Receipt Voucher" : "Payment Voucher"} — ${v.partyName}`,
            subtitleAr: `${v.amountSar} ر.س · مرجع: ${v.referenceNo || v.code}`,
            subtitleEn: `SAR ${v.amountSar} · Ref: ${v.referenceNo || v.code}`,
            status: v.status,
            date: v.createdAt,
          });
        }

        for (const cust of store.customers) {
          items.push({
            id: cust.id,
            category: "CUSTOMER_STATEMENT",
            group: "FINANCIAL",
            code: cust.code,
            titleAr: `كشف حساب مالي للعميل — ${cust.companyName || cust.fullName}`,
            titleEn: `Client Financial Statement — ${cust.companyName || cust.fullName}`,
            subtitleAr: `المدينة: ${cust.city}`,
            subtitleEn: `City: ${cust.city}`,
            status: cust.customerType,
            date: cust.createdAt,
          });
        }
      }

      for (const reqObj of store.requests.filter((r) => isRequestInCountryScope(r, auth))) {
        const cust = store.customers.find((c) => c.id === reqObj.customerId);
        const erqSum = reqObj.lineItems.reduce((s, li) => s + (li.quantities.orq - li.quantities.cq), 0);
        items.push({
          id: reqObj.id,
          category: "REQUEST",
          group: "OPERATIONAL",
          code: reqObj.code,
          titleAr: `أمر عمل طلب استقدام — ${cust?.companyName || cust?.fullName || "-"}`,
          titleEn: `Recruitment Request Work Order — ${cust?.companyName || cust?.fullName || "-"}`,
          subtitleAr: `العدد الفعلي: ${erqSum} · ${reqObj.lineItems.map((li) => li.profession).slice(0, 2).join("، ")}`,
          subtitleEn: `Net Quota: ${erqSum} · ${reqObj.lineItems.map((li) => li.profession).slice(0, 2).join(", ")}`,
          status: reqObj.status,
          date: reqObj.createdAt,
        });
      }

      for (const cust of store.customers) {
        if (effectiveScope) {
          const hasScopedReq = store.requests.some(
            (r) => r.customerId === cust.id && isRequestInCountryScope(r, auth)
          );
          if (!hasScopedReq) continue;
        }
        items.push({
          id: cust.id,
          category: "CUSTOMER",
          group: "OPERATIONAL",
          code: cust.code,
          titleAr: `ملف عميل 360° — ${cust.companyName || cust.fullName}`,
          titleEn: `Client 360° Profile — ${cust.companyName || cust.fullName}`,
          subtitleAr: `${cust.city} · ${masking.hideClientPhones ? "هاتف محجوب" : cust.phone}`,
          subtitleEn: `${cust.city} · ${masking.hideClientPhones ? "Phone Masked" : cust.phone}`,
          status: cust.customerType,
          date: cust.createdAt,
        });
      }

      for (const cand of store.candidates) {
        if (effectiveScope && !matchesCountryScope(cand.nationality, effectiveScope)) continue;
        items.push({
          id: cand.id,
          category: "CANDIDATE",
          group: "OPERATIONAL",
          code: cand.code,
          titleAr: `ملف مرشح معتمد — ${cand.fullName}`,
          titleEn: `Candidate Profile — ${cand.fullName}`,
          subtitleAr: `${cand.nationality} · ${cand.profession} (بدون جواز/مصدر خارجي)`,
          subtitleEn: `${cand.nationality} · ${cand.profession} (Passport & Source Masked)`,
          status: cand.status,
          date: cand.createdAt,
        });
      }

      for (const proc of store.procedures.filter((p) => isProcedureInCountryScope(p, store, auth))) {
        const cand = store.candidates.find((c) => c.id === proc.candidateId);
        const cust = store.customers.find((c) => c.id === proc.customerId);
        items.push({
          id: proc.id,
          category: "PROCEDURE",
          group: "OPERATIONAL",
          code: proc.code,
          titleAr: `ملف إجراء خارجي وتسليم — ${cand?.fullName || "-"}`,
          titleEn: `External Procedure & Handover Sheet — ${cand?.fullName || "-"}`,
          subtitleAr: `العميل: ${cust?.companyName || cust?.fullName || "-"} · ${proc.musanedContractNo || "-"}`,
          subtitleEn: `Client: ${cust?.companyName || cust?.fullName || "-"} · ${proc.musanedContractNo || "-"}`,
          status: proc.stage,
          date: proc.updatedAt,
        });
      }

      for (const rep of store.customReports || []) {
        items.push({
          id: rep.id,
          category: "CUSTOM_REPORT",
          group: "REPORTS",
          code: rep.refNumber || "RT-DOC",
          titleAr: rep.title,
          titleEn: rep.title,
          subtitleAr: `إلى: ${rep.recipient || "عام"} · تاريخ: ${rep.reportDate}`,
          subtitleEn: `To: ${rep.recipient || "General"} · Date: ${rep.reportDate}`,
          status: "APPROVED",
          date: rep.updatedAt,
        });
      }

      const presetItems: UniversalPrintCatalogItem[] = [
        {
          id: "ANALYTICS_FULL",
          category: "ANALYTICS_PRESET",
          group: "REPORTS",
          code: "RPT-FULL",
          titleAr: "التقرير التحليلي التشغيلي والمالي الشامل",
          titleEn: "Comprehensive Operations & Finance Report",
          subtitleAr: "المؤشرات الحيوية + قمع التحويل + التوزيعات + أداء الموظفين",
          subtitleEn: "Vital KPIs + Recruitment Funnel + Breakdowns + Staff Performance",
          status: "ACTIVE",
          date: new Date().toISOString(),
        },
        ...(!masking.hideFinancialAmounts
          ? [
              {
                id: "ANALYTICS_FINANCE",
                category: "ANALYTICS_PRESET" as const,
                group: "REPORTS" as const,
                code: "RPT-FIN",
                titleAr: "تقرير الملخص المالي والتدفقات النقدية",
                titleEn: "Financial Summary & Cashflow Report",
                subtitleAr: "المفوتر + المحصّل + المصروفات + الفائض النقدي التشغيلي",
                subtitleEn: "Invoiced + Collected + Expenses + Operational Cash Surplus",
                status: "ACTIVE",
                date: new Date().toISOString(),
              },
            ]
          : []),
        {
          id: "ANALYTICS_STAFF",
          category: "ANALYTICS_PRESET",
          group: "REPORTS",
          code: "RPT-STAFF",
          titleAr: "تقرير أداء وإنتاجية فريق العمل",
          titleEn: "Staff Productivity & Audit Report",
          subtitleAr: "توزيع الطلبات والعروض والمقابلات والإجراءات والعمليات الموثقة",
          subtitleEn: "Assigned Requests, Offers, Interviews, Procedures & Audited Actions",
          status: "ACTIVE",
          date: new Date().toISOString(),
        },
        {
          id: "ANALYTICS_DELEGATES",
          category: "ANALYTICS_PRESET",
          group: "REPORTS",
          code: "RPT-SLA",
          titleAr: "تقرير التزام المناديب بمدد الإنجاز (SLA) والتأخيرات",
          titleEn: "External Delegates SLA & Delay Compliance Report",
          subtitleAr: "معدلات الالتزام بالمواعيد والتأخيرات وحالات عدم الرد",
          subtitleEn: "On-time compliance, stage delays, and unresponsive escalations",
          status: "ACTIVE",
          date: new Date().toISOString(),
        },
      ];

      res.json({
        enabled: true,
        items: [...presetItems, ...items],
        rbac: {
          hideFinancialAmounts: masking.hideFinancialAmounts,
          hideClientPhones: masking.hideClientPhones,
          countryScopedAccess: Boolean(effectiveScope),
          delegateCountry: effectiveScope,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/reports/universal-print/document/:category/:id", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["reports:print:universal", "reports:view"]);
      const auth = req.auth!;
      const store = getStore();
      const settings = getReportSettings(store);
      const masking = getEffectiveFieldMasking(auth);
      const category = String(req.params.category || "").toUpperCase();
      const id = String(req.params.id || "");

      if (!settings.features.universalPrintHubEnabled && !isReportOwnerOrManager(auth)) {
        throw new AuthorizationError("مركز الطباعة الشامل معطّل حالياً من إعدادات الإدارة");
      }

      const finSettings = getFinanceSettings(store);
      const officeBrand = {
        ...store.office,
        taxNumber: finSettings.officeTaxNumber,
        iban: finSettings.officeIban,
      };
      const showStamp = settings.features.officialStampDefaultOn;

      const financialCats = new Set([
        "INVOICE",
        "QUOTE",
        "RECEIPT_VOUCHER",
        "PAYMENT_VOUCHER",
        "CUSTOMER_STATEMENT",
      ]);
      if (financialCats.has(category) && masking.hideFinancialAmounts) {
        throw new AuthorizationError("لا تملك صلاحية استعراض أو طباعة المستندات والمبالغ المالية");
      }

      let payload: Record<string, unknown>;
      let auditCode = id;

      if (category === "INVOICE") {
        const inv = store.invoices.find((i) => i.id === id);
        if (!inv) throw new NotFoundError("الفاتورة");
        const reqObj = store.requests.find((r) => r.id === inv.requestId);
        if (reqObj && !isRequestInCountryScope(reqObj, auth)) {
          throw new AuthorizationError("خارج النطاق الجغرافي المصرح به");
        }
        const cust = store.customers.find((c) => c.id === inv.customerId);
        const payments = store.payments.filter((p) => p.invoiceId === inv.id);
        auditCode = inv.code;
        payload = {
          category,
          invoice: inv,
          customerName: cust?.companyName || cust?.fullName || "-",
          customerPhone: masking.hideClientPhones ? maskPhoneValue(cust?.phone) : cust?.phone || "",
          requestCode: reqObj?.code || "-",
          payments,
        };
      } else if (category === "QUOTE") {
        const q = store.quotes.find((x) => x.id === id);
        if (!q) throw new NotFoundError("عرض السعر");
        const reqObj = store.requests.find((r) => r.id === q.requestId);
        if (reqObj && !isRequestInCountryScope(reqObj, auth)) {
          throw new AuthorizationError("خارج النطاق الجغرافي المصرح به");
        }
        const cust = store.customers.find((c) => c.id === q.customerId);
        auditCode = q.code;
        payload = {
          category,
          quote: q,
          customerName: cust?.companyName || cust?.fullName || "-",
          customerPhone: masking.hideClientPhones ? maskPhoneValue(cust?.phone) : cust?.phone || "",
          requestCode: reqObj?.code || "-",
        };
      } else if (category === "RECEIPT_VOUCHER" || category === "PAYMENT_VOUCHER") {
        const v = store.vouchers.find((x) => x.id === id);
        if (!v) throw new NotFoundError("السند المالي");
        let linkedInvoice = null;
        if (v.type === "RECEIPT") {
          const pay = store.payments.find((p) => p.id === v.linkedEntityId);
          linkedInvoice = pay ? store.invoices.find((i) => i.id === pay.invoiceId) || null : null;
        }
        auditCode = v.code;
        payload = {
          category,
          voucher: v,
          linkedInvoice,
        };
      } else if (category === "CUSTOMER_STATEMENT") {
        const cust = store.customers.find((c) => c.id === id);
        if (!cust) throw new NotFoundError("العميل");
        const invoices = store.invoices.filter((i) => i.customerId === cust.id && i.status !== "VOIDED");
        const payments = store.payments.filter((p) => p.customerId === cust.id);
        const totalInvoicedSar = roundSar(invoices.reduce((s, i) => s + i.totalAmountSar, 0));
        const totalPaidSar = roundSar(
          payments.reduce((s, p) => s + (p.isReversal ? -p.amountSar : p.amountSar), 0)
        );
        auditCode = cust.code;
        payload = {
          category,
          customer: {
            code: cust.code,
            name: cust.companyName || cust.fullName,
            customerType: cust.customerType,
            city: cust.city,
            phone: masking.hideClientPhones ? maskPhoneValue(cust.phone) : cust.phone,
            taxNumber: cust.taxNumber || null,
          },
          invoices,
          payments,
          totals: {
            totalInvoicedSar,
            totalPaidSar,
            remainingSar: roundSar(Math.max(0, totalInvoicedSar - totalPaidSar)),
          },
        };
      } else if (category === "REQUEST") {
        const reqObj = store.requests.find((r) => r.id === id);
        if (!reqObj) throw new NotFoundError("طلب الاستقدام");
        if (!isRequestInCountryScope(reqObj, auth)) {
          throw new AuthorizationError("خارج النطاق الجغرافي المصرح به");
        }
        const cust = store.customers.find((c) => c.id === reqObj.customerId);
        const assignee = store.users.find((u) => u.id === reqObj.assignedUserId);
        const linkedCandidatesByLineItem: Record<string, Array<{
          candidateCode: string;
          candidateName: string;
          candidateNationality: string;
          candidateProfession: string;
          candidateStatus: string;
          reservationCode?: string | null;
          procedureCode?: string | null;
          procedureStage?: string | null;
          visaNumber?: string | null;
        }>> = {};
        for (const resv of store.reservations.filter(
          (rv) => rv.requestId === reqObj.id && rv.status !== "CANCELLED_RELEASED"
        )) {
          const cand = store.candidates.find((c) => c.id === resv.candidateId);
          const proc = store.procedures.find((p) => p.reservationId === resv.id);
          if (!cand) continue;
          const list = linkedCandidatesByLineItem[resv.lineItemId] || [];
          list.push({
            candidateCode: cand.code,
            candidateName: cand.fullName,
            candidateNationality: cand.nationality,
            candidateProfession: cand.profession,
            candidateStatus: cand.status,
            reservationCode: resv.code,
            procedureCode: proc?.code || null,
            procedureStage: proc?.stage || null,
            visaNumber: proc?.visaNumber || null,
          });
          linkedCandidatesByLineItem[resv.lineItemId] = list;
        }
        auditCode = reqObj.code;
        payload = {
          category,
          hideClientPhones: masking.hideClientPhones,
          hideFinancialAmounts: masking.hideFinancialAmounts,
          request: {
            code: reqObj.code,
            status: reqObj.status,
            priority: reqObj.priority,
            customerName: cust?.companyName || cust?.fullName || "-",
            customerCode: cust?.code || "",
            customerPhone: masking.hideClientPhones ? maskPhoneValue(cust?.phone) : cust?.phone || "",
            customerPhoneMasked: masking.hideClientPhones,
            customerType: cust?.customerType || "INDIVIDUAL",
            location: reqObj.location,
            jobOrderDate: reqObj.jobOrderDate,
            assignedUserName: assignee?.fullName || "-",
            officerName: reqObj.officerName,
            notes: reqObj.notes,
            createdAt: reqObj.createdAt,
            lineItems: reqObj.lineItems.map((li) => ({
              ...li,
              maxSalarySar: masking.hideFinancialAmounts ? null : li.maxSalarySar,
            })),
            linkedCandidatesByLineItem,
          },
        };
      } else if (category === "CUSTOMER") {
        const cust = store.customers.find((c) => c.id === id);
        if (!cust) throw new NotFoundError("العميل");
        const custRequests = store.requests
          .filter((r) => r.customerId === cust.id && isRequestInCountryScope(r, auth))
          .map((r) => ({
            code: r.code,
            status: r.status,
            createdAt: r.createdAt,
            erq: r.lineItems.reduce((s, li) => s + (li.quantities.orq - li.quantities.cq), 0),
            dhq: r.lineItems.reduce((s, li) => s + li.quantities.dhq, 0),
          }));
        const custProcedures = store.procedures
          .filter((p) => p.customerId === cust.id && isProcedureInCountryScope(p, store, auth))
          .map((p) => ({
            code: p.code,
            stage: p.stage,
            candidateName: store.candidates.find((c) => c.id === p.candidateId)?.fullName || "-",
            updatedAt: p.updatedAt,
          }));
        auditCode = cust.code;
        payload = {
          category,
          hideClientPhones: masking.hideClientPhones,
          hideFinancialAmounts: masking.hideFinancialAmounts,
          customer: {
            code: cust.code,
            customerType: cust.customerType,
            name: cust.companyName || cust.fullName,
            nationalIdOrIqama: masking.hideSponsorDetails ? "••••••••" : cust.nationalIdOrIqama,
            crNumber: masking.hideSponsorDetails ? "••••••••" : cust.crNumber,
            phone: masking.hideClientPhones ? maskPhoneValue(cust.phone) : cust.phone,
            secondaryPhone:
              masking.hideClientPhones && cust.secondaryPhone
                ? maskPhoneValue(cust.secondaryPhone)
                : cust.secondaryPhone,
            email: cust.email,
            city: cust.city,
            address: cust.address,
            taxNumber: cust.taxNumber || null,
            createdAt: cust.createdAt,
          },
          requests: custRequests,
          procedures: custProcedures,
          financialSummary: masking.hideFinancialAmounts
            ? null
            : {
                invoicedSar: roundSar(
                  store.invoices
                    .filter((i) => i.customerId === cust.id && i.status !== "VOIDED")
                    .reduce((s, i) => s + i.totalAmountSar, 0)
                ),
                paidSar: roundSar(
                  store.payments
                    .filter((p) => p.customerId === cust.id)
                    .reduce((s, p) => s + (p.isReversal ? -p.amountSar : p.amountSar), 0)
                ),
              },
        };
      } else if (category === "CANDIDATE") {
        const cand = store.candidates.find((c) => c.id === id);
        if (!cand) throw new NotFoundError("المرشح");
        const scope = getEffectiveCountryScope(auth);
        if (scope && !matchesCountryScope(cand.nationality, scope)) {
          throw new AuthorizationError("خارج النطاق الجغرافي المصرح به");
        }
        // Strictly mask passport number & external agency source (cvSource)
        auditCode = cand.code;
        payload = {
          category,
          candidate: {
            code: cand.code,
            fullName: cand.fullName,
            nationality: cand.nationality,
            profession: cand.profession,
            age: cand.age,
            religion: cand.religion,
            experienceYears: cand.experienceYears,
            gccExperience: cand.gccExperience,
            skills: cand.skills,
            expectedSalarySar: masking.hideFinancialAmounts ? null : cand.expectedSalarySar,
            heightCm: cand.heightCm,
            weightKg: cand.weightKg,
            hasVideo: cand.hasVideo,
            internalInterviewScore: cand.internalInterviewScore,
            internalInterviewNotes: cand.internalInterviewNotes,
            medicalStatus: cand.medicalStatus || "PENDING",
            status: cand.status,
            passportNumber: "محجوب / Masked",
            externalSource: "محجوب / Masked",
          },
        };
      } else if (category === "PROCEDURE") {
        const proc = store.procedures.find((p) => p.id === id);
        if (!proc) throw new NotFoundError("الإجراء الخارجي");
        if (!isProcedureInCountryScope(proc, store, auth)) {
          throw new AuthorizationError("خارج النطاق الجغرافي المصرح به");
        }
        const cand = store.candidates.find((c) => c.id === proc.candidateId);
        const cust = store.customers.find((c) => c.id === proc.customerId);
        const reqObj = store.requests.find((r) => r.id === proc.requestId);
        const rep = store.users.find((u) => u.id === proc.representativeUserId);
        auditCode = proc.code;
        payload = {
          category,
          hideClientPhones: masking.hideClientPhones,
          procedure: {
            code: proc.code,
            requestCode: reqObj?.code || "-",
            customerName: cust?.companyName || cust?.fullName || "-",
            customerPhone: masking.hideClientPhones ? maskPhoneValue(cust?.phone) : cust?.phone || "-",
            candidateCode: cand?.code || "-",
            candidateName: cand?.fullName || "-",
            candidateNationality: cand?.nationality || "-",
            candidateProfession: cand?.profession || "-",
            delegateName: rep?.fullName || "-",
            stage: proc.stage,
            musanedContractNo: proc.musanedContractNo,
            visaNumber: proc.visaNumber,
            medicalStatus: proc.medicalStatus,
            medicalNotes: proc.medicalNotes,
            flightNumber: proc.flightNumber,
            arrivalDate: proc.arrivalDate,
            arrivalProofVerified: proc.arrivalProofVerified,
            handover: proc.handover
              ? {
                  completedAt: proc.handover.completedAt,
                  recipientName: proc.handover.recipientName,
                  recipientNationalId: masking.hideSponsorDetails
                    ? "••••••••"
                    : proc.handover.recipientNationalId,
                  recipientIdVerified: proc.handover.recipientIdVerified,
                  signedMinutesConfirmed: proc.handover.signedMinutesConfirmed,
                }
              : null,
            timeline: proc.timeline.slice(-10).map((t) => ({
              stage: t.stage,
              note: t.note,
              timestamp: t.timestamp,
              actorName: store.users.find((u) => u.id === t.actorUserId)?.fullName || "-",
            })),
          },
        };
      } else if (category === "CUSTOM_REPORT") {
        const rep = (store.customReports || []).find((r) => r.id === id);
        if (!rep) throw new NotFoundError("التقرير الرسمي المحفوظ");
        auditCode = rep.refNumber || rep.id;
        payload = {
          category,
          report: rep,
        };
      } else {
        throw new ValidationError("نوع المستند المطلوب طباعته غير معروف");
      }

      appendAuditLog({
        actorUserId: auth.userId,
        action: "UNIVERSAL_PRINT_EXECUTED",
        entityName: category,
        entityId: auditCode,
        ipAddress: getClientIp(req),
        newValues: { category, id, code: auditCode },
      });
      saveStore();

      res.json({
        ...payload,
        office: officeBrand,
        showStamp,
        reportSettings: settings,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/reports/universal-print/audit", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, REPORTS_ANY_VIEW_PERMS);
      const schema = z.object({
        category: z.string().trim().min(1).max(60),
        targetId: z.string().trim().min(1).max(120),
        format: z.enum(["PRINT", "PDF", "HTML"]).default("PRINT"),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات توثيق الطباعة غير صالحة");
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "UNIVERSAL_PRINT_EXECUTED",
        entityName: parsed.data.category,
        entityId: parsed.data.targetId,
        ipAddress: getClientIp(req),
        newValues: parsed.data,
      });
      saveStore();
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  });

  // Custom Official Letterhead Reports CRUD (Full Control Editor + Tables + Save/Duplicate/Delete)
  const customBlockSchema = z.object({
    id: z.string().min(1),
    blockType: z.enum(["TEXT", "TABLE"]).optional().default("TEXT"),
    text: z.string().max(15000).default(""),
    tableHeaders: z.array(z.string().max(200)).max(12).optional(),
    tableRows: z.array(z.array(z.string().max(500)).max(12)).max(60).optional(),
    fontSize: z.number().int().min(10).max(40).default(15),
    bold: z.boolean().default(false),
    italic: z.boolean().default(false),
    underline: z.boolean().default(false),
    align: z.enum(["right", "center", "left", "justify"]).default("right"),
    color: z.string().regex(/^#[0-9a-fA-F]{3,8}$/, "اللون يجب أن يكون بصيغة Hex صالحة").default("#17243A"),
    listType: z.enum(["none", "bullet", "number"]).default("none"),
  });

  const customReportSchema = z.object({
    title: z.string().trim().min(1).max(240),
    refNumber: z.string().trim().max(80).default(""),
    reportDate: z.string().trim().max(40).default(() => new Date().toISOString().slice(0, 10)),
    hijriDate: z.string().trim().max(60).optional().default(""),
    subject: z.string().trim().max(240).optional().default(""),
    recipient: z.string().trim().max(240).default(""),
    signatoryName: z.string().trim().max(180).default(""),
    signatoryTitle: z.string().trim().max(180).default(""),
    showLetterhead: z.boolean().optional().default(true),
    showStamp: z.boolean().optional().default(true),
    showSignature: z.boolean().optional().default(true),
    showFooter: z.boolean().optional().default(true),
    customFooterAr: z.string().trim().max(400).optional().default(""),
    customFooterEn: z.string().trim().max(400).optional().default(""),
    blocks: z.array(customBlockSchema).min(1).max(60),
  });

  router.get("/reports/custom", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, REPORTS_ANY_VIEW_PERMS);
      const store = getStore();
      res.json({ reports: store.customReports || [] });
    } catch (err) {
      next(err);
    }
  });

  router.post("/reports/custom", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["reports:letterhead:manage", "reports:view"]);
      const parsed = customReportSchema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("يرجى إدخال عنوان التقرير ومحتوى صالح");
      const store = getStore();
      const now = new Date().toISOString();
      const record: CustomOfficeReport = {
        id: crypto.randomUUID(),
        ...parsed.data,
        createdByUserId: req.auth!.userId,
        createdByName: req.auth!.user.fullName,
        createdAt: now,
        updatedAt: now,
      };
      store.customReports.unshift(record);
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "CUSTOM_OFFICIAL_REPORT_CREATED",
        entityName: "CustomOfficeReport",
        entityId: record.id,
        ipAddress: getClientIp(req),
        newValues: { title: record.title, refNumber: record.refNumber },
      });
      saveStore();
      res.status(201).json({ report: record });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/reports/custom/:id", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["reports:letterhead:manage", "reports:view"]);
      const parsed = customReportSchema.partial().safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات تحديث التقرير غير صالحة");
      const store = getStore();
      const target = store.customReports.find((r) => r.id === req.params.id);
      if (!target) throw new NotFoundError("التقرير المخصص");
      Object.assign(target, parsed.data, { updatedAt: new Date().toISOString() });
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "CUSTOM_OFFICIAL_REPORT_UPDATED",
        entityName: "CustomOfficeReport",
        entityId: target.id,
        ipAddress: getClientIp(req),
        newValues: { title: target.title, refNumber: target.refNumber },
      });
      saveStore();
      res.json({ report: target });
    } catch (err) {
      next(err);
    }
  });

  router.post("/reports/custom/:id/duplicate", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["reports:letterhead:manage", "reports:view"]);
      const store = getStore();
      const source = store.customReports.find((r) => r.id === req.params.id);
      if (!source) throw new NotFoundError("التقرير المخصص");
      const now = new Date().toISOString();
      const copy: CustomOfficeReport = {
        ...JSON.parse(JSON.stringify(source)),
        id: crypto.randomUUID(),
        title: `${source.title} (نسخة)`,
        refNumber: `RT-${new Date().getFullYear()}-${String(store.customReports.length + 1).padStart(3, "0")}`,
        createdByUserId: req.auth!.userId,
        createdByName: req.auth!.user.fullName,
        createdAt: now,
        updatedAt: now,
      };
      store.customReports.unshift(copy);
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "CUSTOM_OFFICIAL_REPORT_DUPLICATED",
        entityName: "CustomOfficeReport",
        entityId: copy.id,
        ipAddress: getClientIp(req),
        newValues: { sourceId: source.id, title: copy.title },
      });
      saveStore();
      res.status(201).json({ report: copy });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/reports/custom/:id", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["reports:letterhead:manage", "reports:view"]);
      const store = getStore();
      const idx = store.customReports.findIndex((r) => r.id === req.params.id);
      if (idx === -1) throw new NotFoundError("التقرير المخصص");
      const [removed] = store.customReports.splice(idx, 1);
      const deletionReason = readOptionalDeleteReason(req);
      const binItem = moveToRecycleBin(store, {
        entityType: "CUSTOM_REPORT",
        entityId: removed.id,
        displayTitle: removed.title,
        displaySubtitle: `${removed.refNumber || "-"} · ${removed.reportDate}`,
        deletionReason: deletionReason || "حذف تقرير رسمي",
        deletedByUserId: req.auth!.userId,
        deletedByName: req.auth!.user.fullName,
        payload: removed as unknown as Record<string, unknown>,
      });
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "CUSTOM_OFFICIAL_REPORT_SOFT_DELETED",
        entityName: "CustomOfficeReport",
        entityId: removed.id,
        ipAddress: getClientIp(req),
        oldValues: { title: removed.title },
      });
      saveStore();
      res.json({ success: true, recycleBinItem: binItem });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
}
