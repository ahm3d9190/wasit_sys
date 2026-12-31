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
  syncFinanceSmartAlerts,
  syncOfficeDelayAlerts,
} from "../helpers/domainHelpers.ts";

export interface ScopedUrgentAlert {
  id: string;
  severity: "URGENT" | "HIGH" | "MEDIUM";
  titleAr: string;
  titleEn: string;
  detailAr: string;
  detailEn: string;
  section: "procedures" | "interviews" | "requests" | "finance";
  targetId: string;
  recordCode: string;
  filterStage: string;
  scheduledAt: string;
  phone: string | null;
  customerName: string | null;
  candidateName: string | null;
  contactKind: "HANDOVER_NOTICE" | "MEDICAL_FOLLOWUP" | "INTERVIEW_REMINDER" | "REQUEST_FOLLOWUP" | "FINANCE_REMINDER";
}

/**
 * Builds operational dashboard alerts strictly scoped by RBAC module visibility,
 * countryScope (delegates), and phone masking rules.
 */
export function buildScopedUrgentAlerts(params: {
  store: ReturnType<typeof getStore>;
  auth: AuthContext;
  overviewVis: ModuleVisibilityMap;
  canViewFinance: boolean;
  maskPhones?: boolean;
  scopedProcedures: ExternalProcedure[];
  scopedInterviews: ReturnType<typeof getStore>["interviews"];
  scopedRequests: RecruitmentRequest[];
}): ScopedUrgentAlert[] {
  const {
    store,
    auth,
    overviewVis,
    canViewFinance,
    maskPhones = false,
    scopedProcedures,
    scopedInterviews,
    scopedRequests,
  } = params;
  const countryScope = getEffectiveCountryScope(auth);
  const safePhone = (p?: string | null): string | null => {
    if (!p) return null;
    return maskPhones ? maskPhoneValue(p) : p;
  };
  const inProcOrInterviewScope = (candidateId?: string | null, requestId?: string | null): boolean => {
    if (!countryScope) return true;
    const cand = candidateId ? store.candidates.find((c) => c.id === candidateId) : undefined;
    if (cand && isCandidateInCountryScope(cand, auth)) return true;
    const reqObj = requestId ? store.requests.find((r) => r.id === requestId) : undefined;
    if (reqObj && isRequestInCountryScope(reqObj, auth)) return true;
    return false;
  };

  const alerts: ScopedUrgentAlert[] = [];

  if (overviewVis.procedures) {
    for (const p of scopedProcedures) {
      if (!inProcOrInterviewScope(p.candidateId, p.requestId)) continue;
      if (p.stage === "ARRIVED_PENDING_HANDOVER") {
        const cust = store.customers.find((c) => c.id === p.customerId);
        const cand = store.candidates.find((c) => c.id === p.candidateId);
        alerts.push({
          id: `alert-handover-${p.id}`,
          severity: "URGENT",
          titleAr: `وصول عامل بانتظار محضر التسليم`,
          titleEn: `Worker Arrived Pending Handover`,
          detailAr: `المرشح وصل ولم يُعتمد كمسلّم بعد — يجب رفع محضر التسليم وتأكيد هوية المستلم.`,
          detailEn: `Arrived worker is NOT HIRED until signed handover minutes and recipient ID are verified.`,
          section: "procedures",
          targetId: p.id,
          recordCode: p.code,
          filterStage: "ARRIVED_PENDING_HANDOVER",
          scheduledAt: p.arrivalDate || p.updatedAt,
          phone: safePhone(cust?.phone),
          customerName: cust ? cust.companyName || cust.fullName : null,
          candidateName: cand?.fullName || null,
          contactKind: "HANDOVER_NOTICE",
        });
      } else if (p.stage === "MEDICAL_FAILED") {
        const cust = store.customers.find((c) => c.id === p.customerId);
        const cand = store.candidates.find((c) => c.id === p.candidateId);
        alerts.push({
          id: `alert-med-${p.id}`,
          severity: "HIGH",
          titleAr: `فشل فحص طبي يتطلب قرار استبدال يدوي`,
          titleEn: `Medical Check Failed — Manual Replacement Needed`,
          detailAr: `يلزم مراجعة الإدارة لاختيار بديل يدوياً وفق سياسة NOA-2.`,
          detailEn: `Requires management review for manual replacement per NOA-2 policy.`,
          section: "procedures",
          targetId: p.id,
          recordCode: p.code,
          filterStage: "MEDICAL_FAILED",
          scheduledAt: p.updatedAt,
          phone: safePhone(cust?.phone),
          customerName: cust ? cust.companyName || cust.fullName : null,
          candidateName: cand?.fullName || null,
          contactKind: "MEDICAL_FOLLOWUP",
        });
      }
    }
  }

  if (overviewVis.interviews) {
    for (const i of scopedInterviews) {
      if (!inProcOrInterviewScope(i.candidateId, i.requestId)) continue;
      const cand = store.candidates.find((c) => c.id === i.candidateId);
      const cust = store.customers.find((c) => c.id === i.customerId);
      const customerName = cust ? cust.companyName || cust.fullName : null;
      for (const a of i.attempts) {
        if (a.status !== "SCHEDULED") continue;
        alerts.push({
          id: `alert-intv-${a.id}`,
          severity: "MEDIUM",
          titleAr: `مقابلة WhatsApp مجدولة (محاولة #${a.attemptNumber})`,
          titleEn: `Scheduled WhatsApp Interview (Attempt #${a.attemptNumber})`,
          detailAr: cand ? `المرشح: ${cand.fullName}` : `مقابلة مجدولة مع العميل`,
          detailEn: cand ? `Candidate: ${cand.fullName}` : `Scheduled client interview`,
          section: "interviews",
          targetId: i.id,
          recordCode: cand?.code || `INT-${a.attemptNumber}`,
          filterStage: "SCHEDULED",
          scheduledAt: a.scheduledAt,
          phone: safePhone(a.whatsappPhone || cust?.phone),
          customerName,
          candidateName: cand?.fullName || null,
          contactKind: "INTERVIEW_REMINDER",
        });
      }
    }
  }

  if (overviewVis.requests) {
    for (const r of scopedRequests) {
      if (!isRequestInCountryScope(r, auth)) continue;
      if (r.status !== "OPEN") continue;
      const totalE = r.lineItems.reduce((s, li) => s + li.quantities.erq, 0);
      if (totalE <= 0) continue;
      const cust = store.customers.find((c) => c.id === r.customerId);
      alerts.push({
        id: `alert-req-${r.id}`,
        severity: "MEDIUM",
        titleAr: `طلب مفتوح بانتظار الترشيح (${r.code})`,
        titleEn: `Open Request Awaiting Candidates (${r.code})`,
        detailAr: `متبقي ${totalE} شاغر للتنفيذ — يتطلب ترشيح أو متابعة.`,
        detailEn: `${totalE} open slot(s) remaining — requires matching or follow-up.`,
        section: "requests",
        targetId: r.id,
        recordCode: r.code,
        filterStage: "OPEN",
        scheduledAt: r.updatedAt || r.createdAt,
        phone: safePhone(cust?.phone),
        customerName: cust ? cust.companyName || cust.fullName : null,
        candidateName: null,
        contactKind: "REQUEST_FOLLOWUP",
      });
    }
  }

  if (canViewFinance && !countryScope) {
    const nowMs = Date.now();
    for (const inv of store.invoices || []) {
      if (inv.status === "VOIDED" || inv.status === "PAID" || inv.status === "REFUNDED") continue;
      const dueMs = inv.dueDate ? Date.parse(inv.dueDate) : NaN;
      if (!Number.isFinite(dueMs) || dueMs >= nowMs) continue;
      const remaining = Math.max(0, Number(inv.totalAmountSar || 0) - Number(inv.paidAmountSar || 0));
      if (remaining <= 0) continue;
      const cust = store.customers.find((c) => c.id === inv.customerId);
      alerts.push({
        id: `alert-inv-${inv.id}`,
        severity: "HIGH",
        titleAr: `فاتورة متأخرة السداد (${inv.code})`,
        titleEn: `Overdue Invoice (${inv.code})`,
        detailAr: `المبلغ المتبقي ${remaining.toLocaleString("en-US")} ر.س — مستحقة منذ ${inv.dueDate?.slice(0, 10) || ""}.`,
        detailEn: `Remaining ${remaining.toLocaleString("en-US")} SAR — due since ${inv.dueDate?.slice(0, 10) || ""}.`,
        section: "finance",
        targetId: inv.id,
        recordCode: inv.code,
        filterStage: "OVERDUE",
        scheduledAt: inv.dueDate || inv.createdAt,
        phone: safePhone(cust?.phone),
        customerName: cust ? cust.companyName || cust.fullName : null,
        candidateName: null,
        contactKind: "FINANCE_REMINDER",
      });
    }
    for (const prom of store.whatsappPaymentPromises || []) {
      if (prom.status !== "PENDING") continue;
      const promMs = prom.promisedDate ? Date.parse(prom.promisedDate) : NaN;
      if (!Number.isFinite(promMs) || promMs > nowMs + 24 * 3600_000) continue;
      const cust = prom.customerId ? store.customers.find((c) => c.id === prom.customerId) : undefined;
      const inv = prom.invoiceId ? store.invoices.find((i) => i.id === prom.invoiceId) : undefined;
      const custDisplay = cust ? cust.companyName || cust.fullName : "";
      alerts.push({
        id: `alert-prom-${prom.id}`,
        severity: promMs < nowMs ? "URGENT" : "MEDIUM",
        titleAr: `وعد سداد مستحق (${custDisplay || inv?.code || prom.id.slice(0, 8)})`,
        titleEn: `Payment Promise Due (${custDisplay || inv?.code || prom.id.slice(0, 8)})`,
        detailAr: `المبلغ الموعود ${Number(prom.promisedAmount || 0).toLocaleString("en-US")} ر.س بتاريخ ${prom.promisedDate.slice(0, 10)}.`,
        detailEn: `Promised ${Number(prom.promisedAmount || 0).toLocaleString("en-US")} SAR on ${prom.promisedDate.slice(0, 10)}.`,
        section: "finance",
        targetId: prom.invoiceId || prom.id,
        recordCode: inv?.code || prom.id.slice(0, 8),
        filterStage: "PROMISED",
        scheduledAt: prom.promisedDate,
        phone: safePhone(cust?.phone),
        customerName: custDisplay || null,
        candidateName: null,
        contactKind: "FINANCE_REMINDER",
      });
    }
  }

  return alerts;
}

let lastDashboardAlertSyncAt = 0;
const DASHBOARD_ALERT_SYNC_TTL_MS = 60_000;

export function registerDashboardRoutes(router: express.Router): void {
  // -------------------------------------------------------------------------
  // Dashboard Overview (Live computed metrics, zero hardcoded mock data!)
  // Reuses the existing unified quantity engine fields verbatim.
  // Supports ?scope=core | secondary | full (default: full)
  // -------------------------------------------------------------------------
  router.get("/dashboard/overview", requireAuth, (req, res) => {
    const reqStartMs = performance.now();
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    const store = getStore();

    const rawScope = (req.query.scope?.toString() || "full").toLowerCase();
    const scope: "core" | "secondary" | "full" =
      rawScope === "core" || rawScope === "secondary" ? rawScope : "full";

    // Never block GET /dashboard/overview with synchronous alert scans or 11MB saveStore() disk writes.
    // Throttle alert sync to at most once per 60s and run asynchronously after response dispatch.
    const nowEpoch = Date.now();
    if (scope !== "secondary" && nowEpoch - lastDashboardAlertSyncAt >= DASHBOARD_ALERT_SYNC_TTL_MS) {
      lastDashboardAlertSyncAt = nowEpoch;
      setImmediate(() => {
        try {
          const delaySync = syncOfficeDelayAlerts(store);
          const finSync = syncFinanceSmartAlerts(store);
          if (delaySync.createdCount > 0 || finSync.createdCount > 0) {
            scheduleDebouncedSave(1000);
          }
        } catch {
          // Non-fatal background alert sync
        }
      });
    }

    const rawPeriod = (req.query.period?.toString() || "all").toLowerCase();
    const period: "today" | "week" | "month" | "all" =
      rawPeriod === "today" || rawPeriod === "week" || rawPeriod === "month"
        ? rawPeriod
        : "all";

    const now = new Date();
    const nowMs = now.getTime();
    let periodStartMs: number | null = null;
    if (period === "today") {
      periodStartMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    } else if (period === "week") {
      periodStartMs = nowMs - 7 * 24 * 3600_000;
    } else if (period === "month") {
      periodStartMs = nowMs - 30 * 24 * 3600_000;
    }

    const inPeriod = (iso?: string | null): boolean => {
      if (periodStartMs === null) return true;
      if (!iso) return false;
      const t = Date.parse(iso);
      return Number.isFinite(t) && t >= periodStartMs;
    };

    const scopedRequests = store.requests.filter(
      (r) => inPeriod(r.createdAt) || inPeriod(r.updatedAt)
    );
    const scopedProcedures = store.procedures.filter(
      (p) => inPeriod(p.updatedAt) || inPeriod(p.createdAt)
    );
    const scopedOffers = store.offers.filter(
      (o) => inPeriod(o.updatedAt) || inPeriod(o.createdAt)
    );
    const scopedInterviews = store.interviews.filter(
      (i) =>
        inPeriod(i.createdAt) ||
        i.attempts.some((a) => inPeriod(a.scheduledAt) || inPeriod(a.createdAt))
    );
    const scopedCandidatesCreated = store.candidates.filter((c) => inPeriod(c.createdAt));

    const includeCore = scope !== "secondary";
    const includeSecondary = scope !== "core";

    const candidateById = new Map(store.candidates.map((c) => [c.id, c]));
    const customerById = new Map(store.customers.map((c) => [c.id, c]));
    const requestById = new Map(store.requests.map((r) => [r.id, r]));

    // Unified quantity calculation logic preserved verbatim (reusing li.quantities)
    const totals = scopedRequests.reduce(
      (acc, r) => {
        for (const li of r.lineItems) {
          acc.orq += li.quantities.orq;
          acc.cq += li.quantities.cq;
          acc.erq += li.quantities.erq;
          acc.aaq += li.quantities.aaq;
          acc.dhq += li.quantities.dhq;
          acc.ipq += li.quantities.ipq;
          acc.ruq += li.quantities.ruq;
        }
        return acc;
      },
      { orq: 0, cq: 0, erq: 0, aaq: 0, dhq: 0, ipq: 0, ruq: 0 }
    );

    const overviewVis = computeModuleVisibility(req.auth!.permissions, req.auth!.isOwner);
    const overviewMasking = getEffectiveFieldMasking(req.auth!);
    const canViewFinance = overviewVis.finance && !overviewMasking.hideFinancialAmounts;
    const canViewAudit = overviewVis.audit;

    let totalInvoicedSar = 0;
    let totalCollectedSar = 0;
    let totalExpensesSar = 0;
    if (includeCore && canViewFinance) {
      const scopedInvoices = store.invoices.filter((i) => inPeriod(i.createdAt));
      const scopedPayments = store.payments.filter((p) => inPeriod(p.createdAt));
      const scopedExpenses = store.expenses.filter((e) => inPeriod(e.createdAt));

      totalInvoicedSar = scopedInvoices
        .filter((i) => i.status !== "VOIDED")
        .reduce((s, i) => s + i.totalAmountSar, 0);
      totalCollectedSar = scopedPayments.reduce(
        (s, p) => s + (p.isReversal ? -p.amountSar : p.amountSar),
        0
      );
      totalExpensesSar = scopedExpenses.reduce(
        (s, e) => s + (e.isReversal ? -e.amountSar : e.amountSar),
        0
      );
    }

    let jobRoleBreakdown: Array<{
      roleKey: string;
      profession: string;
      aliases: string[];
      requestCount: number;
      quantities: { orq: number; cq: number; erq: number; aaq: number; ipq: number; dhq: number; ruq: number };
      candidates: { total: number; available: number; reserved: number; hired: number; addedInPeriod: number };
    }> = [];
    let supplyDemandGap: unknown = undefined;
    let slaTracking: unknown = undefined;
    let conversionMetrics: unknown = undefined;
    let stageDistribution: Array<{ stage: ExternalProcedureStage; count: number }> = [];
    let requestProgressSeries: Array<Record<string, unknown>> = [];

    if (includeSecondary) {
    // Aggregate unified quantities per canonical job role / profession
    // (reusing exact li.quantities; merges spelling/bilingual variants into existing cards
    // without duplicates and automatically creates new cards for brand-new roles)
    const roleMap = new Map<
      string,
      {
        roleKey: string;
        profession: string;
        aliases: Set<string>;
        requestIds: Set<string>;
        orq: number;
        cq: number;
        erq: number;
        aaq: number;
        ipq: number;
        dhq: number;
        ruq: number;
        totalCandidates: number;
        availableCandidates: number;
        reservedCandidates: number;
        hiredCandidates: number;
        addedInPeriod: number;
      }
    >();

    const normalizeProfText = (raw: string) =>
      raw
        .trim()
        .toLowerCase()
        .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
        .replace(/[أإآ]/g, "ا")
        .replace(/ة/g, "ه")
        .replace(/ى/g, "ي")
        .replace(/[_\-/]+/g, " ")
        .replace(/\s+/g, " ");

    const CANONICAL_JOB_ROLES: Array<{ key: string; displayAr: string; patterns: RegExp[] }> = [
      {
        key: "role:domestic_female",
        displayAr: "عاملة منزلية",
        patterns: [/^عامله منزليه$/, /^خادمه منزليه$/, /^housemaid$/i, /^domestic worker$/i, /^maid$/i],
      },
      {
        key: "role:domestic_male",
        displayAr: "عامل منزلي",
        patterns: [/^عامل منزلي$/, /^male domestic worker$/i, /^domestic male worker$/i],
      },
      {
        key: "role:housekeeper",
        displayAr: "ربة منزل",
        patterns: [/^ربه منزل$/, /^مدبره منزل$/, /^housekeeper$/i, /^homemaker$/i],
      },
      {
        key: "role:private_driver",
        displayAr: "سائق خاص",
        patterns: [/^سائق خاص$/, /^سواق خاص$/, /^private driver$/i, /^driver$/i],
      },
      {
        key: "role:home_cook",
        displayAr: "طاهية منزلية",
        patterns: [/^طاهيه منزليه$/, /^طباخه منزليه$/, /^طباخ منزلي$/, /^طباخ$/, /^طاهي$/, /^home cook$/i, /^cook$/i, /^chef$/i],
      },
      {
        key: "role:home_nurse",
        displayAr: "ممرضة رعاية منزلية",
        patterns: [/^ممرضه رعايه منزليه$/, /^ممرضه منزليه$/, /^ممرض منزلي$/, /^home nurse$/i, /^home care nurse$/i, /^nurse$/i],
      },
      {
        key: "role:nanny",
        displayAr: "مربية أطفال",
        patterns: [/^مربيه اطفال$/, /^حاضنه اطفال$/, /^nanny$/i, /^babysitter$/i],
      },
      {
        key: "role:cleaner",
        displayAr: "عامل نظافة",
        patterns: [/^عامل نظافه$/, /^عامله نظافه$/, /^cleaner$/i],
      },
      {
        key: "role:waiter",
        displayAr: "مقدم طعام",
        patterns: [/^مقدم طعام$/, /^مقدمه طعام$/, /^waiter$/i, /^waitress$/i, /^server$/i],
      },
      {
        key: "role:beautician",
        displayAr: "أخصائية تجميل",
        patterns: [/^اخصائيه تجميل$/, /^beauty specialist$/i, /^beautician$/i],
      },
      {
        key: "role:nail_care",
        displayAr: "أخصائية عناية بالأظافر",
        patterns: [/^اخصائيه عنايه بالاظافر$/, /^nail care specialist$/i],
      },
      {
        key: "role:massage",
        displayAr: "أخصائية مساج",
        patterns: [/^اخصائيه مساج$/, /^massage specialist$/i, /^massage$/i],
      },
      {
        key: "role:packing",
        displayAr: "عامل تعبئة وتغليف",
        patterns: [/^عامل تعبئه وتغليف$/, /^pack(?:ing|aging) worker$/i],
      },
      {
        key: "role:auto_mechanic",
        displayAr: "ميكانيكي سيارات",
        patterns: [/^ميكانيكي سيارات$/, /^auto mechanic$/i],
      },
    ];

    const resolveCanonicalRole = (rawProfession: string) => {
      const clean = (rawProfession || "").trim() || "غير محدد";
      const norm = normalizeProfText(clean);
      for (const spec of CANONICAL_JOB_ROLES) {
        if (spec.patterns.some((re) => re.test(norm))) {
          return { roleKey: spec.key, display: spec.displayAr, raw: clean };
        }
      }
      return { roleKey: `custom:${norm || "unspecified"}`, display: clean, raw: clean };
    };

    const ensureRoleBucket = (rawProfession: string) => {
      const resolved = resolveCanonicalRole(rawProfession);
      let bucket = roleMap.get(resolved.roleKey);
      if (!bucket) {
        bucket = {
          roleKey: resolved.roleKey,
          profession: resolved.display,
          aliases: new Set<string>([resolved.display, resolved.raw]),
          requestIds: new Set<string>(),
          orq: 0,
          cq: 0,
          erq: 0,
          aaq: 0,
          ipq: 0,
          dhq: 0,
          ruq: 0,
          totalCandidates: 0,
          availableCandidates: 0,
          reservedCandidates: 0,
          hiredCandidates: 0,
          addedInPeriod: 0,
        };
        roleMap.set(resolved.roleKey, bucket);
      } else {
        bucket.aliases.add(resolved.raw);
      }
      return bucket;
    };

    for (const r of scopedRequests) {
      for (const li of r.lineItems) {
        const bucket = ensureRoleBucket(li.profession);
        bucket.requestIds.add(r.id);
        bucket.orq += li.quantities.orq;
        bucket.cq += li.quantities.cq;
        bucket.erq += li.quantities.erq;
        bucket.aaq += li.quantities.aaq;
        bucket.ipq += li.quantities.ipq;
        bucket.dhq += li.quantities.dhq;
        bucket.ruq += li.quantities.ruq;
      }
    }

    // Keep live matching candidate pool per role so supply vs. demand is always accurate,
    // while tracking newly added candidates within the selected period.
    for (const c of store.candidates) {
      const bucket = ensureRoleBucket(c.profession);
      bucket.totalCandidates += 1;
      if (c.status === "AVAILABLE_FOR_MATCHING") bucket.availableCandidates += 1;
      else if (c.status === "RESERVED") bucket.reservedCandidates += 1;
      else if (c.status === "HIRED") bucket.hiredCandidates += 1;
      if (inPeriod(c.createdAt)) bucket.addedInPeriod += 1;
    }

    jobRoleBreakdown = Array.from(roleMap.values())
      .map((b) => ({
        roleKey: b.roleKey,
        profession: b.profession,
        aliases: Array.from(b.aliases),
        requestCount: b.requestIds.size,
        quantities: {
          orq: b.orq,
          cq: b.cq,
          erq: b.erq,
          aaq: b.aaq,
          ipq: b.ipq,
          dhq: b.dhq,
          ruq: b.ruq,
        },
        candidates: {
          total: b.totalCandidates,
          available: b.availableCandidates,
          reserved: b.reservedCandidates,
          hired: b.hiredCandidates,
          addedInPeriod: b.addedInPeriod,
        },
      }))
      .sort(
        (a, b) =>
          b.quantities.erq - a.quantities.erq ||
          b.quantities.orq - a.quantities.orq ||
          b.candidates.total - a.candidates.total ||
          a.profession.localeCompare(b.profession, "ar")
      );

    // -----------------------------------------------------------------------
    // Supply vs. Demand Gap Indicator (مؤشر العجز والفائض حسب المهنة)
    // Compares remaining unfilled demand (ruq) against available matching candidates
    // -----------------------------------------------------------------------
    const gapItems = jobRoleBreakdown
      .filter((r) => r.quantities.ruq > 0 || r.candidates.available > 0)
      .map((r) => {
        const remainingDemand = r.quantities.ruq;
        const availableSupply = r.candidates.available;
        const delta = availableSupply - remainingDemand;
        const status: "SHORTAGE" | "SURPLUS" | "BALANCED" =
          delta < 0 ? "SHORTAGE" : delta > 0 ? "SURPLUS" : "BALANCED";
        return {
          roleKey: r.roleKey,
          profession: r.profession,
          aliases: r.aliases,
          remainingDemand,
          availableSupply,
          delta,
          status,
        };
      })
      .sort((a, b) => a.delta - b.delta || b.remainingDemand - a.remainingDemand);

    supplyDemandGap = {
      summary: {
        totalRemainingDemand: gapItems.reduce((s, x) => s + x.remainingDemand, 0),
        totalAvailableSupply: gapItems.reduce((s, x) => s + x.availableSupply, 0),
        netDelta: gapItems.reduce((s, x) => s + x.delta, 0),
        shortageRolesCount: gapItems.filter((x) => x.status === "SHORTAGE").length,
        surplusRolesCount: gapItems.filter((x) => x.status === "SURPLUS").length,
        balancedRolesCount: gapItems.filter((x) => x.status === "BALANCED").length,
      },
      items: gapItems,
    };

    // -----------------------------------------------------------------------
    // SLA / Delay Follow-up Summary (متابعة الالتزام والمهل الزمنية)
    // -----------------------------------------------------------------------
    interface SlaCaseItem {
      id: string;
      category: "HANDOVER_DELAY" | "MEDICAL_REPLACEMENT" | "PROCEDURE_DELAY" | "CLIENT_RESPONSE";
      recordCode: string;
      titleAr: string;
      titleEn: string;
      detailAr: string;
      detailEn: string;
      stage: string;
      section: "procedures" | "matching" | "interviews" | "requests";
      targetId: string;
      elapsedHours: number;
      slaHours: number;
      status: "OVERDUE" | "AT_RISK" | "ON_TRACK";
      sinceAt: string;
    }

    const computeElapsedHours = (iso?: string | null): number => {
      if (!iso) return 0;
      const ms = Date.parse(iso);
      if (!Number.isFinite(ms)) return 0;
      return Math.max(0, Math.round((nowMs - ms) / 3600_000));
    };

    const classifySla = (elapsed: number, sla: number): "OVERDUE" | "AT_RISK" | "ON_TRACK" => {
      if (elapsed > sla) return "OVERDUE";
      if (elapsed >= Math.round(sla * 0.65)) return "AT_RISK";
      return "ON_TRACK";
    };

    const slaCases: SlaCaseItem[] = [];

    for (const p of scopedProcedures) {
      if (["HANDED_OVER", "CANCELLED", "FILE_CANCELLED"].includes(p.stage)) continue;
      const cand = store.candidates.find((c) => c.id === p.candidateId);
      const cust = store.customers.find((c) => c.id === p.customerId);
      const custName = cust ? cust.companyName || cust.fullName : "-";
      const sinceAt =
        p.stage === "ARRIVED_PENDING_HANDOVER"
          ? p.arrivalDate || p.updatedAt || p.createdAt
          : p.updatedAt || p.createdAt;
      const elapsedHours = computeElapsedHours(sinceAt);

      if (p.stage === "ARRIVED_PENDING_HANDOVER") {
        const slaHours = 24;
        slaCases.push({
          id: `sla-proc-${p.id}`,
          category: "HANDOVER_DELAY",
          recordCode: p.code,
          titleAr: `بانتظار محضر التسليم — ${cand?.fullName || p.code}`,
          titleEn: `Awaiting Handover Minutes — ${cand?.fullName || p.code}`,
          detailAr: `العميل: ${custName}`,
          detailEn: `Client: ${custName}`,
          stage: p.stage,
          section: "procedures",
          targetId: p.id,
          elapsedHours,
          slaHours,
          status: classifySla(elapsedHours, slaHours),
          sinceAt,
        });
      } else if (p.stage === "MEDICAL_FAILED") {
        const slaHours = 24;
        slaCases.push({
          id: `sla-med-${p.id}`,
          category: "MEDICAL_REPLACEMENT",
          recordCode: p.code,
          titleAr: `فشل فحص طبي يتطلب بديل — ${cand?.fullName || p.code}`,
          titleEn: `Medical Failed Replacement — ${cand?.fullName || p.code}`,
          detailAr: `العميل: ${custName}`,
          detailEn: `Client: ${custName}`,
          stage: p.stage,
          section: "procedures",
          targetId: p.id,
          elapsedHours,
          slaHours,
          status: classifySla(elapsedHours, slaHours),
          sinceAt,
        });
      } else {
        const slaHours = p.stage === "VISA_ISSUED" || p.stage === "TICKET_BOOKED" ? 96 : 72;
        slaCases.push({
          id: `sla-stage-${p.id}`,
          category: "PROCEDURE_DELAY",
          recordCode: p.code,
          titleAr: `متابعة إجراء خارجي — ${cand?.fullName || p.code}`,
          titleEn: `External Procedure Follow-up — ${cand?.fullName || p.code}`,
          detailAr: `العميل: ${custName}`,
          detailEn: `Client: ${custName}`,
          stage: p.stage,
          section: "procedures",
          targetId: p.id,
          elapsedHours,
          slaHours,
          status: classifySla(elapsedHours, slaHours),
          sinceAt,
        });
      }
    }

    for (const o of scopedOffers) {
      if (o.status !== "OFFERED") continue;
      const cand = store.candidates.find((c) => c.id === o.candidateId);
      const cust = store.customers.find((c) => c.id === o.customerId);
      const custName = cust ? cust.companyName || cust.fullName : "-";
      const sinceAt = o.updatedAt || o.createdAt;
      const elapsedHours = computeElapsedHours(sinceAt);
      const slaHours = 48;
      slaCases.push({
        id: `sla-offer-${o.id}`,
        category: "CLIENT_RESPONSE",
        recordCode: o.code,
        titleAr: `بانتظار رد العميل على العرض — ${custName}`,
        titleEn: `Awaiting Client Offer Decision — ${custName}`,
        detailAr: `المرشح: ${cand?.fullName || o.candidateId}`,
        detailEn: `Candidate: ${cand?.fullName || o.candidateId}`,
        stage: o.status,
        section: "matching",
        targetId: o.id,
        elapsedHours,
        slaHours,
        status: classifySla(elapsedHours, slaHours),
        sinceAt,
      });
    }

    for (const i of scopedInterviews) {
      const latest = i.attempts[i.attempts.length - 1];
      if (!latest || latest.status !== "PENDING_DECISION") continue;
      const cand = store.candidates.find((c) => c.id === i.candidateId);
      const cust = store.customers.find((c) => c.id === i.customerId);
      const custName = cust ? cust.companyName || cust.fullName : "-";
      const sinceAt = latest.scheduledAt || latest.createdAt;
      const elapsedHours = computeElapsedHours(sinceAt);
      const slaHours = 24;
      slaCases.push({
        id: `sla-intv-${i.id}`,
        category: "CLIENT_RESPONSE",
        recordCode: cand?.code || `INT-${latest.attemptNumber}`,
        titleAr: `بانتظار قرار المقابلة — ${cand?.fullName || custName}`,
        titleEn: `Pending Interview Decision — ${cand?.fullName || custName}`,
        detailAr: `العميل: ${custName}`,
        detailEn: `Client: ${custName}`,
        stage: "PENDING_DECISION",
        section: "interviews",
        targetId: i.id,
        elapsedHours,
        slaHours,
        status: classifySla(elapsedHours, slaHours),
        sinceAt,
      });
    }

    const severityRank = (s: SlaCaseItem["status"]) =>
      s === "OVERDUE" ? 0 : s === "AT_RISK" ? 1 : 2;
    slaCases.sort(
      (a, b) => severityRank(a.status) - severityRank(b.status) || b.elapsedHours - a.elapsedHours
    );

    const overdueCount = slaCases.filter((c) => c.status === "OVERDUE").length;
    const atRiskCount = slaCases.filter((c) => c.status === "AT_RISK").length;
    const onTrackCount = slaCases.filter((c) => c.status === "ON_TRACK").length;
    slaTracking = {
      summary: {
        totalTracked: slaCases.length,
        overdueCount,
        atRiskCount,
        onTrackCount,
        complianceRatePct:
          slaCases.length > 0
            ? Math.round(((slaCases.length - overdueCount) / slaCases.length) * 100)
            : 100,
        byCategory: {
          handoverDelay: slaCases.filter(
            (c) => c.category === "HANDOVER_DELAY" && c.status !== "ON_TRACK"
          ).length,
          medicalReplacement: slaCases.filter((c) => c.category === "MEDICAL_REPLACEMENT").length,
          procedureDelay: slaCases.filter(
            (c) => c.category === "PROCEDURE_DELAY" && c.status !== "ON_TRACK"
          ).length,
          clientResponseDelay: slaCases.filter(
            (c) => c.category === "CLIENT_RESPONSE" && c.status !== "ON_TRACK"
          ).length,
        },
      },
      items: slaCases.slice(0, 6),
    };

    // -----------------------------------------------------------------------
    // Conversion & Acceptance Rate Indicator (معدل التحويل والقبول)
    // -----------------------------------------------------------------------
    const acceptedOffers = scopedOffers.filter((o) => o.status === "ACCEPTED_BY_CUSTOMER").length;
    const rejectedOffers = scopedOffers.filter((o) => o.status === "REJECTED_BY_CUSTOMER").length;
    const pendingOffers = scopedOffers.filter(
      (o) => o.status === "OFFERED" || o.status === "INTERVIEW_SCHEDULED"
    ).length;
    const decidedOffers = acceptedOffers + rejectedOffers;
    const offerAcceptanceRatePct =
      decidedOffers > 0 ? Math.round((acceptedOffers / decidedOffers) * 100) : null;

    const allAttempts = scopedInterviews.flatMap((i) => i.attempts);
    const acceptedInterviews = allAttempts.filter((a) => a.status === "COMPLETED_ACCEPTED").length;
    const rejectedInterviews = allAttempts.filter(
      (a) => a.status === "COMPLETED_REJECTED" || a.status === "NO_SHOW"
    ).length;
    const completedInterviews = acceptedInterviews + rejectedInterviews;
    const interviewPassRatePct =
      completedInterviews > 0 ? Math.round((acceptedInterviews / completedInterviews) * 100) : null;

    const evalPool = period === "all" ? store.candidates : scopedCandidatesCreated.length > 0 ? scopedCandidatesCreated : store.candidates;
    const approvedEvaluations = evalPool.filter((c) =>
      ["AVAILABLE_FOR_MATCHING", "RESERVED", "HIRED"].includes(c.status)
    ).length;
    const rejectedEvaluations = evalPool.filter((c) => c.status === "REJECTED_INTERNALLY").length;
    const totalEvaluated = approvedEvaluations + rejectedEvaluations;
    const evaluationApprovalRatePct =
      totalEvaluated > 0 ? Math.round((approvedEvaluations / totalEvaluated) * 100) : null;

    const allocationRatePct =
      totals.erq > 0 ? Math.round((totals.aaq / totals.erq) * 100) : 0;
    const deliveryRatePct =
      totals.erq > 0 ? Math.round((totals.dhq / totals.erq) * 100) : 0;

    const headlineAcceptancePct =
      offerAcceptanceRatePct ?? interviewPassRatePct ?? evaluationApprovalRatePct ?? allocationRatePct;

    conversionMetrics = {
      headlineAcceptancePct,
      offerAcceptanceRatePct,
      acceptedOffers,
      rejectedOffers,
      pendingOffers,
      totalOffers: scopedOffers.length,
      interviewPassRatePct,
      acceptedInterviews,
      rejectedInterviews,
      completedInterviews,
      evaluationApprovalRatePct,
      approvedEvaluations,
      rejectedEvaluations,
      allocationRatePct,
      deliveryRatePct,
    };

    // Concise pipeline stage distribution across external procedures
    const stageOrder: ExternalProcedureStage[] = [
      "INITIATED",
      "GOV_AUTH_PENDING",
      "MEDICAL_CHECK",
      "VISA_ISSUED",
      "TICKET_BOOKED",
      "TRAVELLED",
      "ARRIVED_PENDING_HANDOVER",
      "HANDED_OVER",
      "MEDICAL_FAILED",
      "FILE_CANCELLED",
    ];
    stageDistribution = stageOrder
      .map((stage) => ({
        stage,
        count: scopedProcedures.filter((p) => p.stage === stage).length,
      }))
      .filter((s) => s.count > 0);

    // Chronological recruitment request progress series for concise executive chart
    requestProgressSeries = [...scopedRequests]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(-8)
      .map((r) => {
        const cust = customerById.get(r.customerId);
        return {
          id: r.id,
          code: r.code,
          customerName: cust ? cust.companyName || cust.fullName : "-",
          createdAt: r.createdAt,
          status: r.status,
          erq: r.lineItems.reduce((s, li) => s + li.quantities.erq, 0),
          aaq: r.lineItems.reduce((s, li) => s + li.quantities.aaq, 0),
          ipq: r.lineItems.reduce((s, li) => s + li.quantities.ipq, 0),
          dhq: r.lineItems.reduce((s, li) => s + li.quantities.dhq, 0),
          ruq: r.lineItems.reduce((s, li) => s + li.quantities.ruq, 0),
        };
      });
    }

    const urgentAlerts = includeCore
      ? buildScopedUrgentAlerts({
          store,
          auth: req.auth!,
          overviewVis,
          canViewFinance,
          maskPhones: overviewMasking.hideClientPhones,
          scopedProcedures,
          scopedInterviews,
          scopedRequests,
        })
      : [];

    // -----------------------------------------------------------------------
    // Feature 2: Today & Tomorrow Arrivals Strip (وصولات واستلامات اليوم والغد)
    // -----------------------------------------------------------------------
    let todayTomorrowArrivals: unknown = undefined;
    if (includeCore) {
    const toLocalYmd = (d: Date): string => {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    };
    const extractYmd = (iso?: string | null): string | null => {
      if (!iso) return null;
      const trimmed = iso.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
      const parsed = new Date(trimmed);
      if (!Number.isFinite(parsed.getTime())) return null;
      return toLocalYmd(parsed);
    };

    const todayDate = toLocalYmd(now);
    const tomorrowObj = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const tomorrowDate = toLocalYmd(tomorrowObj);

    const arrivalItems = store.procedures
      .filter((p) => !["HANDED_OVER", "CANCELLED", "FILE_CANCELLED"].includes(p.stage))
      .map((p) => {
        const refDate =
          p.arrivalDate || (p.stage === "ARRIVED_PENDING_HANDOVER" ? p.updatedAt : null);
        const dateYmd = extractYmd(refDate);
        if (!dateYmd || (dateYmd !== todayDate && dateYmd !== tomorrowDate)) return null;
        const cand = store.candidates.find((c) => c.id === p.candidateId);
        const cust = store.customers.find((c) => c.id === p.customerId);
        const reqRec = store.requests.find((r) => r.id === p.requestId);
        return {
          id: p.id,
          code: p.code,
          requestCode: reqRec?.code || null,
          candidateName: cand?.fullName || p.code,
          profession: cand?.profession || "",
          customerName: cust ? cust.companyName || cust.fullName : "-",
          customerPhone: cust?.phone || null,
          flightNumber: p.flightNumber || null,
          arrivalDate: refDate || p.updatedAt,
          dateYmd,
          dayBucket: (dateYmd === todayDate ? "TODAY" : "TOMORROW") as "TODAY" | "TOMORROW",
          stage: p.stage,
          arrivalProofVerified: p.arrivalProofVerified,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => {
        if (a.dayBucket !== b.dayBucket) return a.dayBucket === "TODAY" ? -1 : 1;
        return a.arrivalDate.localeCompare(b.arrivalDate);
      });

    todayTomorrowArrivals = {
      todayDate,
      tomorrowDate,
      todayCount: arrivalItems.filter((x) => x.dayBucket === "TODAY").length,
      tomorrowCount: arrivalItems.filter((x) => x.dayBucket === "TOMORROW").length,
      items: arrivalItems,
    };
    }

    // -----------------------------------------------------------------------
    // Feature 3: Team Activity Snapshot (أداء الموظفين والمشرفين)
    // -----------------------------------------------------------------------
    let teamActivitySnapshot: unknown = undefined;
    let financialMedicalHolds: unknown = undefined;
    if (includeSecondary) {
    const canViewFullTeam =
      req.auth!.isOwner ||
      hasAnyPermission(req.auth!, ["employees:view"]) ||
      overviewVis.audit ||
      overviewVis.reports;
    const todayStartMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const weekStartMs = nowMs - 7 * 24 * 3600_000;

    const targetUsers = store.users.filter((u) => {
      if (u.status !== "ACTIVE") return false;
      if (!canViewFullTeam) return u.id === req.auth!.userId;
      return true;
    });

    const roleById = new Map(store.roles.map((r) => [r.id, r]));
    const staffStats = new Map<
      string,
      {
        userId: string;
        fullName: string;
        roleLabelAr: string;
        roleLabelEn: string;
        cvsReviewedOrPresented: number;
        interviewsHandled: number;
        requestsAndProcedures: number;
        totalActionsToday: number;
        totalActionsWeek: number;
        lastActiveAt: string | null;
        seenKeys: Set<string>;
      }
    >();

    for (const u of targetUsers) {
      const roleRec = u.roleIds.map((rid) => roleById.get(rid)).find(Boolean);
      const isOfficeOwner = store.office.ownerId === u.id;
      staffStats.set(u.id, {
        userId: u.id,
        fullName: u.fullName,
        roleLabelAr: isOfficeOwner ? "مالك المكتب" : roleRec?.displayNameAr || "موظف",
        roleLabelEn: isOfficeOwner ? "Office Owner" : roleRec?.name || "Staff",
        cvsReviewedOrPresented: 0,
        interviewsHandled: 0,
        requestsAndProcedures: 0,
        totalActionsToday: 0,
        totalActionsWeek: 0,
        lastActiveAt: null,
        seenKeys: new Set<string>(),
      });
    }

    const recordStaffAction = (
      userId: string | null | undefined,
      iso: string | null | undefined,
      category: "CV" | "INTERVIEW" | "REQ_PROC" | "OTHER",
      dedupeKey: string
    ) => {
      if (!userId || !iso) return;
      const bucket = staffStats.get(userId);
      if (!bucket) return;
      const ms = Date.parse(iso);
      if (!Number.isFinite(ms) || ms < weekStartMs) return;
      if (bucket.seenKeys.has(dedupeKey)) return;
      bucket.seenKeys.add(dedupeKey);

      bucket.totalActionsWeek += 1;
      if (ms >= todayStartMs) bucket.totalActionsToday += 1;
      if (category === "CV") bucket.cvsReviewedOrPresented += 1;
      else if (category === "INTERVIEW") bucket.interviewsHandled += 1;
      else if (category === "REQ_PROC") bucket.requestsAndProcedures += 1;

      if (!bucket.lastActiveAt || iso > bucket.lastActiveAt) {
        bucket.lastActiveAt = iso;
      }
    };

    for (const log of store.auditLogs) {
      const act = (log.action || "").toUpperCase();
      let cat: "CV" | "INTERVIEW" | "REQ_PROC" | "OTHER" = "OTHER";
      if (/CANDIDATE|CV|OFFER|EVALUATION|DOCUMENT/.test(act)) cat = "CV";
      else if (/INTERVIEW/.test(act)) cat = "INTERVIEW";
      else if (/REQUEST|RESERVATION|PROCEDURE|HANDOVER|CUSTOMER/.test(act)) cat = "REQ_PROC";
      recordStaffAction(log.actorUserId, log.createdAt, cat, `audit:${log.id}`);
    }

    for (const o of store.offers) {
      recordStaffAction(o.offeredByUserId, o.createdAt, "CV", `offer:${o.id}`);
    }
    for (const i of store.interviews) {
      for (const att of i.attempts) {
        recordStaffAction(
          att.recordedByUserId || i.coordinatorUserId,
          att.createdAt,
          "INTERVIEW",
          `intv-att:${att.id}`
        );
      }
    }
    for (const p of store.procedures) {
      for (const tl of p.timeline) {
        recordStaffAction(
          tl.actorUserId,
          tl.timestamp,
          "REQ_PROC",
          `proc-tl:${p.id}:${tl.stage}:${tl.timestamp}`
        );
      }
    }

    const staffMembersAll = Array.from(staffStats.values())
      .map(({ seenKeys: _omit, ...rest }) => rest)
      .sort(
        (a, b) =>
          b.totalActionsToday - a.totalActionsToday ||
          b.totalActionsWeek - a.totalActionsWeek ||
          (b.lastActiveAt || "").localeCompare(a.lastActiveAt || "")
      );

    const activeStaffMembers = staffMembersAll.filter((m) => m.totalActionsWeek > 0);
    const displayStaffMembers = (
      activeStaffMembers.length > 0 ? activeStaffMembers : staffMembersAll
    ).slice(0, 6);

    teamActivitySnapshot = {
      canViewFullTeam,
      summary: {
        activeStaffCount: activeStaffMembers.length,
        totalActionsToday: staffMembersAll.reduce((s, m) => s + m.totalActionsToday, 0),
        totalActionsWeek: staffMembersAll.reduce((s, m) => s + m.totalActionsWeek, 0),
        cvsWeek: staffMembersAll.reduce((s, m) => s + m.cvsReviewedOrPresented, 0),
        interviewsWeek: staffMembersAll.reduce((s, m) => s + m.interviewsHandled, 0),
        requestsProceduresWeek: staffMembersAll.reduce((s, m) => s + m.requestsAndProcedures, 0),
      },
      members: displayStaffMembers,
    };

    // -----------------------------------------------------------------------
    // Feature 4: Financial & Medical Hold Alert (الذمم المالية والفحوصات الطبية المعلقة)
    // Distinguishes internal accounting/medical holds from external agency delays
    // -----------------------------------------------------------------------
    interface FinancialMedicalHoldItem {
      id: string;
      holdType: "FINANCIAL_DUE" | "MEDICAL_HOLD";
      recordCode: string;
      linkedCode: string | null;
      titleAr: string;
      titleEn: string;
      reasonAr: string;
      reasonEn: string;
      amountSar: number | null;
      isOverdue: boolean;
      status: string;
      section: "finance" | "procedures" | "candidates" | "requests";
      targetId: string;
      filterStage?: string;
      customerName: string | null;
      candidateName: string | null;
      customerPhone: string | null;
    }

    const holdItems: FinancialMedicalHoldItem[] = [];
    let totalHoldUnpaidSar = 0;

    // A. Financial Dues Holds (unpaid / partially paid / overdue invoices on active requests)
    for (const inv of store.invoices) {
      if (inv.status === "PAID" || inv.status === "VOIDED") continue;
      const remainingSar = Math.max(0, inv.totalAmountSar - inv.paidAmountSar);
      if (remainingSar <= 0) continue;
      const reqRec = store.requests.find((r) => r.id === inv.requestId);
      if (reqRec && ["COMPLETED", "CANCELLED"].includes(reqRec.status)) continue;

      const cust = store.customers.find((c) => c.id === inv.customerId);
      const custName = cust ? cust.companyName || cust.fullName : "-";
      const dueMs = inv.dueDate ? Date.parse(inv.dueDate) : NaN;
      const isOverdue = Number.isFinite(dueMs) && dueMs < nowMs;
      totalHoldUnpaidSar += remainingSar;

      const invStatusAr =
        inv.status === "PARTIALLY_PAID" ? "مسددة جزئياً" : isOverdue ? "متأخرة السداد" : "غير مسددة";
      const invStatusEn =
        inv.status === "PARTIALLY_PAID" ? "Partially Paid" : isOverdue ? "Overdue" : "Unpaid";

      holdItems.push({
        id: `hold-fin-${inv.id}`,
        holdType: "FINANCIAL_DUE",
        recordCode: inv.code,
        linkedCode: reqRec?.code || null,
        titleAr: `ذمة مالية معلقة — ${custName}`,
        titleEn: `Pending Financial Due — ${custName}`,
        reasonAr: canViewFinance
          ? `فاتورة ${invStatusAr} للطلب ${reqRec?.code || "-"} (${inv.notes || "بانتظار استكمال الدفعة المستحقة"})`
          : `ملف موقوف مالياً (${invStatusAr}) للطلب ${reqRec?.code || "-"} بانتظار اعتماد التحصيل`,
        reasonEn: canViewFinance
          ? `${invStatusEn} invoice for ${reqRec?.code || "-"} (${inv.notes || "Awaiting remaining balance"})`
          : `Financially held (${invStatusEn}) for ${reqRec?.code || "-"} pending payment clearance`,
        amountSar: canViewFinance ? remainingSar : null,
        isOverdue,
        status: inv.status,
        section: canViewFinance ? "finance" : "requests",
        targetId: canViewFinance ? inv.id : reqRec?.id || inv.requestId,
        customerName: custName,
        candidateName: null,
        customerPhone: cust?.phone || null,
      });
    }

    // B. Medical Exam & Cost Deduction Holds
    const coveredCandidateIds = new Set<string>();
    for (const p of store.procedures) {
      if (["HANDED_OVER", "CANCELLED", "FILE_CANCELLED"].includes(p.stage)) continue;
      const isMedicalHold =
        p.stage === "MEDICAL_CHECK" ||
        p.stage === "MEDICAL_FAILED" ||
        p.medicalStatus === "PENDING" ||
        p.medicalStatus === "FAILED";
      if (!isMedicalHold) continue;

      const cand = store.candidates.find((c) => c.id === p.candidateId);
      const cust = store.customers.find((c) => c.id === p.customerId);
      const custName = cust ? cust.companyName || cust.fullName : "-";
      const candName = cand?.fullName || p.code;
      if (cand) coveredCandidateIds.add(cand.id);

      const medRef = `MED-FAIL-${p.code}`;
      const linkedMedExp = store.expenses.find(
        (e) =>
          !e.isReversal &&
          (e.referenceNo === medRef ||
            (e.requestId === p.requestId &&
              /(فحص|طبي|medical)/i.test(`${e.category} ${e.description}`)))
      );

      const isFailed = p.stage === "MEDICAL_FAILED" || p.medicalStatus === "FAILED";
      holdItems.push({
        id: `hold-med-${p.id}`,
        holdType: "MEDICAL_HOLD",
        recordCode: p.code,
        linkedCode: cand?.code || null,
        titleAr: isFailed ? `فشل فحص طبي وحسم تكلفة — ${candName}` : `فحص طبي معلق — ${candName}`,
        titleEn: isFailed
          ? `Medical Failed / Cost Deduction — ${candName}`
          : `Pending Medical Exam — ${candName}`,
        reasonAr:
          p.medicalNotes ||
          (isFailed
            ? `غير لائق طبياً — يتطلب اعتماد الاستبدال ومراجعة تكاليف الفحص الطبي للعميل ${custName}`
            : `بانتظار صدور واعتماد نتيجة الفحص الطبي للعميل ${custName}`),
        reasonEn: isFailed
          ? `Unfit medically — requires manual replacement and medical fee deduction review (${custName})`
          : `Awaiting approved medical clearance for client ${custName}`,
        amountSar: canViewFinance && linkedMedExp ? linkedMedExp.amountSar : null,
        isOverdue: isFailed,
        status: p.stage,
        section: "procedures",
        targetId: p.id,
        filterStage: p.stage,
        customerName: custName,
        candidateName: candName,
        customerPhone: cust?.phone || null,
      });
    }

    for (const c of store.candidates) {
      if (coveredCandidateIds.has(c.id)) continue;
      if (!c.hasOperationalBlock && c.medicalStatus !== "UNFIT") continue;
      holdItems.push({
        id: `hold-cand-med-${c.id}`,
        holdType: "MEDICAL_HOLD",
        recordCode: c.code,
        linkedCode: null,
        titleAr: `حظر تشغيلي / فحص طبي — ${c.fullName}`,
        titleEn: `Medical / Operational Block — ${c.fullName}`,
        reasonAr: c.operationalBlockReason || "المرشح غير لائق طبياً أو موقوف تشغيلياً بانتظار المراجعة",
        reasonEn: c.operationalBlockReason || "Candidate medically unfit or operationally blocked",
        amountSar: null,
        isOverdue: true,
        status: c.medicalStatus || "UNFIT",
        section: "candidates",
        targetId: c.id,
        customerName: null,
        candidateName: c.fullName,
        customerPhone: null,
      });
    }

    holdItems.sort((a, b) => {
      if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
      if (a.holdType !== b.holdType) return a.holdType === "FINANCIAL_DUE" ? -1 : 1;
      return a.recordCode.localeCompare(b.recordCode);
    });

    financialMedicalHolds = {
      summary: {
        totalHeldFiles: holdItems.length,
        financialHoldCount: holdItems.filter((h) => h.holdType === "FINANCIAL_DUE").length,
        medicalHoldCount: holdItems.filter((h) => h.holdType === "MEDICAL_HOLD").length,
        totalUnpaidSar: canViewFinance ? totalHoldUnpaidSar : null,
      },
      items: holdItems.slice(0, 8),
    };
    }

    const totalMs = +(performance.now() - reqStartMs).toFixed(2);
    res.setHeader("X-Response-Time", `${totalMs}ms`);

    if (scope === "secondary") {
      res.json({
        period,
        scope,
        jobRoleBreakdown,
        supplyDemandGap,
        slaTracking,
        conversionMetrics,
        stageDistribution,
        requestProgressSeries,
        teamActivitySnapshot,
        financialMedicalHolds,
        telemetry: { totalMs, scope },
      });
      return;
    }

    const quickActions = {
      canUploadCandidate:
        req.auth!.isOwner || hasAnyPermission(req.auth!, ["candidates:manage"]),
      canCreateRequest:
        req.auth!.isOwner || hasAnyPermission(req.auth!, ["requests:manage"]),
      canAddCustomer:
        req.auth!.isOwner || hasAnyPermission(req.auth!, ["customers:manage"]),
      canOpenInterviews: overviewVis.interviews,
      canOpenMatching: overviewVis.matching,
    };

    const recentRequestsPayload = scopedRequests.slice(0, 6).map((r) => {
      const cust = customerById.get(r.customerId);
      if (scope === "core") {
        return {
          id: r.id,
          code: r.code,
          status: r.status,
          customerId: r.customerId,
          customerName: cust ? cust.companyName || cust.fullName : "-",
          customerPhone: cust?.phone || null,
          lineItems: r.lineItems.map((li) => ({
            id: li.id,
            profession: li.profession,
            quantities: li.quantities,
          })),
        };
      }
      return {
        ...r,
        customerName: cust ? cust.companyName || cust.fullName : "-",
        customerPhone: cust?.phone || null,
      };
    });

    const corePayload = {
      period,
      scope,
      office:
        scope === "core"
          ? {
              id: store.office.id,
              nameAr: store.office.nameAr,
              nameEn: store.office.nameEn,
            }
          : store.office,
      canViewFinance,
      canViewAudit,
      quickActions,
      kpis: {
        activeRequests: scopedRequests.filter((r) => !["COMPLETED", "CANCELLED"].includes(r.status)).length,
        totalRequests: scopedRequests.length,
        availableCandidates: store.candidates.filter((c) => c.status === "AVAILABLE_FOR_MATCHING").length,
        reservedCandidates: store.candidates.filter((c) => c.status === "RESERVED").length,
        hiredCandidates: store.candidates.filter((c) => c.status === "HIRED").length,
        candidatesAddedInPeriod: scopedCandidatesCreated.length,
        totalCustomers: store.customers.length,
        activeProcedures: scopedProcedures.filter((p) => !["HANDED_OVER", "CANCELLED", "FILE_CANCELLED"].includes(p.stage)).length,
        pendingHandovers: scopedProcedures.filter((p) => p.stage === "ARRIVED_PENDING_HANDOVER").length,
        scheduledInterviews: scopedInterviews.reduce(
          (acc, i) => acc + i.attempts.filter((a) => a.status === "SCHEDULED").length,
          0
        ),
        totalInvoicedSar,
        totalCollectedSar,
        outstandingReceivablesSar: canViewFinance ? Math.max(0, totalInvoicedSar - totalCollectedSar) : 0,
        totalExpensesSar,
        operationalCashBalanceSar: canViewFinance ? totalCollectedSar - totalExpensesSar : 0,
        quantities: totals,
      },
      todayTomorrowArrivals,
      urgentAlerts,
      recentRequests: recentRequestsPayload,
      recentAudit: canViewAudit
        ? store.auditLogs.filter((a) => inPeriod(a.createdAt)).slice(0, 8)
        : [],
      telemetry: { totalMs, scope },
    };

    if (scope === "core") {
      res.json(corePayload);
      return;
    }

    res.json({
      ...corePayload,
      jobRoleBreakdown,
      supplyDemandGap,
      slaTracking,
      conversionMetrics,
      stageDistribution,
      requestProgressSeries,
      teamActivitySnapshot,
      financialMedicalHolds,
    });
  });

  // -------------------------------------------------------------------------
  // Global Smart Command Search (RBAC-enforced, never leaks unmasked passports)
  // -------------------------------------------------------------------------
  router.get("/search/global", requireAuth, (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    const store = getStore();
    const auth = req.auth!;
    const rawQuery = (req.query.q?.toString() || "").trim().slice(0, 100);
    const qNorm = rawQuery
      .toLowerCase()
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي");
    const qDigits = rawQuery.replace(/\D/g, "");

    const norm = (val: string | null | undefined) =>
      (val || "")
        .toLowerCase()
        .replace(/[أإآ]/g, "ا")
        .replace(/ة/g, "ه")
        .replace(/ى/g, "ي");

    const textMatches = (...fields: Array<string | null | undefined>): boolean => {
      if (!qNorm) return false;
      for (const f of fields) {
        if (!f) continue;
        if (norm(f).includes(qNorm)) return true;
        if (qDigits.length >= 2 && f.replace(/\D/g, "").includes(qDigits)) return true;
      }
      return false;
    };

    type GlobalSearchResultItem = {
      id: string;
      entityType: "CANDIDATE" | "REQUEST" | "CUSTOMER" | "PROCEDURE" | "INTERVIEW" | "INVOICE" | "SECTION";
      section: string;
      code: string;
      title: string;
      subtitle: string;
      meta: string[];
      status?: string;
      highlightId: string;
      highlightCode?: string;
      roleFilter?: string;
    };

    const results: GlobalSearchResultItem[] = [];
    const vis = computeModuleVisibility(auth.permissions, auth.isOwner);

    // 1. Permitted System Sections (always searchable, and returned as quick jump when query is empty)
    const sectionDirectory: Array<{
      key: keyof typeof vis | "notifications";
      titleAr: string;
      titleEn: string;
      keywords: string;
    }> = [
      { key: "dashboard", titleAr: "لوحة التحكم التشغيلية (الرئيسية)", titleEn: "Operational Dashboard (Home)", keywords: "home dashboard رئيسية لوحة تحكم مؤشرات كميات" },
      { key: "candidates", titleAr: "إدارة المرشحين والسير الذاتية", titleEn: "Candidates & CVs", keywords: "candidates مرشحون مرشحات سيرة ذاتية جواز عمالة" },
      { key: "requests", titleAr: "طلبات الاستقدام ومتابعة الأعداد", titleEn: "Recruitment Requests & Quotas", keywords: "requests طلبات استقدام كميات فعلي متبقي محجوز" },
      { key: "customers", titleAr: "سجل العملاء والأفراد والشركات", titleEn: "Customers & Companies", keywords: "customers clients عملاء شركات افراد" },
      { key: "matching", titleAr: "محرك المطابقة والعروض والحجوزات", titleEn: "Matching, Offers & Reservations", keywords: "matching offers مطابقة عروض حجوزات" },
      { key: "interviews", titleAr: "جدول المقابلات وتنسيق واتساب", titleEn: "WhatsApp Interviews", keywords: "interviews مقابلات واتساب whatsapp" },
      { key: "procedures", titleAr: "الإجراءات الخارجية والتسليم الرسمي", titleEn: "External Procedures & Handover", keywords: "procedures اجراءات خارجية تأشيرة مساند فحص طبي وصول تسليم" },
      { key: "finance", titleAr: "الحسابات والفواتير والدفعات", titleEn: "Finance, Invoices & Payments", keywords: "finance حسابات فواتير دفعات مصروفات مالية" },
      { key: "reports", titleAr: "التقارير التنفيذية والتحليلات", titleEn: "Executive Reports & Analytics", keywords: "reports تقارير تحليلات تصدير" },
      { key: "office", titleAr: "إدارة المكتب والموظفين وسجل التدقيق", titleEn: "Office Management, Staff & Audit", keywords: "office مكتب موظفين ادوار صلاحيات تدقيق" },
      { key: "notifications", titleAr: "مركز الإشعارات والتذكيرات", titleEn: "Notifications & Reminders", keywords: "notifications reminders اشعارات تنبيهات تذكيرات" },
      { key: "settings", titleAr: "إعدادات الحساب والأمان", titleEn: "Account & Security Settings", keywords: "settings اعدادات امان جلسات" },
      { key: "recycleBin", titleAr: "سلة المهملات والاستعادة", titleEn: "Recycle Bin", keywords: "recycle bin سلة المهملات محذوفات" },
      { key: "support", titleAr: "المساعدة والدعم الفني", titleEn: "Help & Support", keywords: "support دعم مساعدة تذاكر" },
    ];

    for (const sec of sectionDirectory) {
      const allowed = sec.key === "notifications" ? true : Boolean(vis[sec.key]);
      if (!allowed) continue;
      if (!qNorm || textMatches(sec.titleAr, sec.titleEn, sec.keywords, String(sec.key))) {
        results.push({
          id: `sec-${sec.key}`,
          entityType: "SECTION",
          section: String(sec.key),
          code: String(sec.key).toUpperCase(),
          title: sec.titleAr,
          subtitle: sec.titleEn,
          meta: ["قسم نظام"],
          highlightId: "",
        });
      }
    }

    if (qNorm) {
      // 2. Candidates (strictly RBAC-gated; passport search never exposes plaintext passport)
      if (hasAnyPermission(auth, ["candidates:view", "candidates:manage"])) {
        for (const c of store.candidates) {
          let passportHit = textMatches(c.passportMasked);
          if (!passportHit && qNorm.length >= 3) {
            try {
              const plain = decryptSensitiveField(c.encryptedPassport);
              if (norm(plain).includes(qNorm) || (qDigits.length >= 3 && plain.replace(/\D/g, "").includes(qDigits))) {
                passportHit = true;
              }
            } catch {
              // ignore decryption error
            }
          }
          if (
            passportHit ||
            textMatches(c.code, c.fullName, c.nationality, c.profession, c.religion, c.skills.join(" "))
          ) {
            results.push({
              id: `cand-${c.id}`,
              entityType: "CANDIDATE",
              section: "candidates",
              code: c.code,
              title: c.fullName,
              subtitle: `${c.profession} · ${c.nationality}`,
              meta: [
                c.passportMasked,
                `${c.expectedSalarySar} SAR`,
                passportHit ? "مطابقة جواز السفر" : `${c.experienceYears} yrs`,
              ],
              status: c.status,
              highlightId: c.id,
              highlightCode: c.code,
              roleFilter: c.profession,
            });
          }
        }
      }

      // 3. Recruitment Requests
      if (hasAnyPermission(auth, ["requests:view", "requests:manage"])) {
        const masking = getEffectiveFieldMasking(auth);
        for (const r of store.requests) {
          if (!isRequestInCountryScope(r, auth)) continue;
          const cust = store.customers.find((c) => c.id === r.customerId);
          const custName = cust ? cust.companyName || cust.fullName : "-";
          const profs = r.lineItems.map((li) => li.profession).join(" · ");
          const nats = r.lineItems.map((li) => li.nationality).join(" · ");
          const erq = r.lineItems.reduce((s, li) => s + li.quantities.erq, 0);
          const dhq = r.lineItems.reduce((s, li) => s + li.quantities.dhq, 0);
          const ruq = r.lineItems.reduce((s, li) => s + li.quantities.ruq, 0);

          if (
            textMatches(
              r.code,
              custName,
              masking.hideClientPhones ? null : cust?.phone,
              masking.hideSponsorDetails ? null : cust?.nationalIdOrIqama,
              masking.hideSponsorDetails ? null : cust?.crNumber,
              r.location,
              r.officerName,
              profs,
              nats,
              r.notes
            )
          ) {
            results.push({
              id: `req-${r.id}`,
              entityType: "REQUEST",
              section: "requests",
              code: r.code,
              title: custName,
              subtitle: profs || r.location || r.code,
              meta: [`الفعلي ${erq}`, `المسلّم ${dhq}`, `المتبقي ${ruq}`],
              status: r.status,
              highlightId: r.id,
              highlightCode: r.code,
            });
          }
        }
      }

      // 4. Customers
      if (vis.customers) {
        for (const c of store.customers) {
          const legalId = c.customerType === "COMPANY" ? c.crNumber : c.nationalIdOrIqama;
          if (
            textMatches(
              c.code,
              c.fullName,
              c.companyName,
              c.phone,
              c.nationalIdOrIqama,
              c.crNumber,
              c.city,
              c.email
            )
          ) {
            results.push({
              id: `cust-${c.id}`,
              entityType: "CUSTOMER",
              section: "customers",
              code: c.code,
              title: c.companyName || c.fullName,
              subtitle: c.companyName ? c.fullName : c.city,
              meta: [c.phone, c.city, legalId || ""].filter(Boolean),
              status: c.customerType,
              highlightId: c.id,
              highlightCode: c.code,
            });
          }
        }
      }

      // 5. External Procedures
      if (hasAnyPermission(auth, ["external:procedures:view", "external:procedures:manage"])) {
        for (const p of store.procedures) {
          const cand = store.candidates.find((c) => c.id === p.candidateId);
          const cust = store.customers.find((c) => c.id === p.customerId);
          const reqObj = store.requests.find((r) => r.id === p.requestId);
          const custName = cust ? cust.companyName || cust.fullName : "-";
          if (
            textMatches(
              p.code,
              p.visaNumber,
              p.musanedContractNo,
              p.flightNumber,
              cand?.fullName,
              cand?.code,
              cand?.profession,
              custName,
              reqObj?.code,
              p.stage
            )
          ) {
            results.push({
              id: `proc-${p.id}`,
              entityType: "PROCEDURE",
              section: "procedures",
              code: p.code,
              title: cand?.fullName || p.code,
              subtitle: `${custName} · ${reqObj?.code || ""}`,
              meta: [p.visaNumber || p.musanedContractNo || p.stage].filter(Boolean) as string[],
              status: p.stage,
              highlightId: p.id,
              highlightCode: p.code,
            });
          }
        }
      }

      // 6. Interviews
      if (vis.interviews) {
        for (const i of store.interviews) {
          const cand = store.candidates.find((c) => c.id === i.candidateId);
          const cust = store.customers.find((c) => c.id === i.customerId);
          const reqObj = store.requests.find((r) => r.id === i.requestId);
          const latestAttempt = i.attempts[i.attempts.length - 1];
          const custName = cust ? cust.companyName || cust.fullName : "-";
          if (
            textMatches(
              cand?.fullName,
              cand?.code,
              custName,
              reqObj?.code,
              latestAttempt?.whatsappPhone,
              latestAttempt?.status
            )
          ) {
            results.push({
              id: `intv-${i.id}`,
              entityType: "INTERVIEW",
              section: "interviews",
              code: reqObj?.code || cand?.code || "INTV",
              title: cand?.fullName || custName,
              subtitle: custName,
              meta: [latestAttempt?.whatsappPhone || "", latestAttempt?.scheduledAt || ""].filter(Boolean),
              status: latestAttempt?.status || "SCHEDULED",
              highlightId: i.id,
              highlightCode: cand?.code || reqObj?.code,
            });
          }
        }
      }

      // 7. Operational Finance Records (Invoices, Quotes, Payments, Expenses, Vouchers — respects hideFinancialAmounts)
      if (vis.finance) {
        const finMask = getEffectiveFieldMasking(auth).hideFinancialAmounts;
        const fmtAmt = (val: number) => (finMask ? "••• SAR" : `${val.toLocaleString("en-US")} SAR`);
        for (const inv of store.invoices) {
          const cust = store.customers.find((c) => c.id === inv.customerId);
          const reqObj = store.requests.find((r) => r.id === inv.requestId);
          const custName = cust ? cust.companyName || cust.fullName : "-";
          if (textMatches(inv.code, custName, reqObj?.code, inv.status, inv.notes)) {
            results.push({
              id: `inv-${inv.id}`,
              entityType: "INVOICE",
              section: "finance",
              code: inv.code,
              title: custName,
              subtitle: fmtAmt(inv.totalAmountSar),
              meta: [reqObj?.code || "", inv.dueDate.slice(0, 10)].filter(Boolean),
              status: inv.status,
              highlightId: inv.id,
              highlightCode: inv.code,
            });
          }
        }
        for (const q of store.quotes) {
          const cust = store.customers.find((c) => c.id === q.customerId);
          const reqObj = store.requests.find((r) => r.id === q.requestId);
          const custName = cust ? cust.companyName || cust.fullName : "-";
          if (textMatches(q.code, custName, reqObj?.code, q.status, q.notes)) {
            results.push({
              id: `quo-${q.id}`,
              entityType: "INVOICE",
              section: "finance",
              code: q.code,
              title: `${custName} (عرض سعر)`,
              subtitle: fmtAmt(q.amountSar),
              meta: [reqObj?.code || "", q.validUntil.slice(0, 10)].filter(Boolean),
              status: q.status,
              highlightId: q.id,
              highlightCode: q.code,
            });
          }
        }
        for (const p of store.payments) {
          const cust = store.customers.find((c) => c.id === p.customerId);
          const custName = cust ? cust.companyName || cust.fullName : "-";
          if (textMatches(p.code, p.referenceNo, custName, p.paymentNotes)) {
            results.push({
              id: `pmt-${p.id}`,
              entityType: "INVOICE",
              section: "finance",
              code: p.code,
              title: `${custName} (${p.isReversal ? "قيد عكسي" : "دفعة"})`,
              subtitle: `${p.isReversal ? "-" : "+"}${fmtAmt(p.amountSar)}`,
              meta: [p.referenceNo].filter(Boolean),
              status: p.isReversal ? "REFUND" : p.paymentType,
              highlightId: p.id,
              highlightCode: p.code,
            });
          }
        }
        for (const v of store.vouchers) {
          if (textMatches(v.code, v.referenceNo, v.partyName, v.description)) {
            results.push({
              id: `vch-${v.id}`,
              entityType: "INVOICE",
              section: "finance",
              code: v.code,
              title: v.partyName,
              subtitle: fmtAmt(v.amountSar),
              meta: [v.referenceNo].filter(Boolean),
              status: v.status,
              highlightId: v.id,
              highlightCode: v.code,
            });
          }
        }
        for (const e of store.expenses) {
          const reqObj = e.requestId ? store.requests.find((r) => r.id === e.requestId) : null;
          if (textMatches(e.code, e.referenceNo, e.category, e.description, reqObj?.code)) {
            results.push({
              id: `exp-${e.id}`,
              entityType: "INVOICE",
              section: "finance",
              code: e.code,
              title: e.category,
              subtitle: fmtAmt(e.amountSar),
              meta: [reqObj?.code || "عام", e.referenceNo].filter(Boolean),
              status: e.method,
              highlightId: e.id,
              highlightCode: e.code,
            });
          }
        }
      }
    }

    // Prioritize exact code matches first, then entity records ahead of generic sections when searching
    const sorted = results.sort((a, b) => {
      if (qNorm) {
        const aExact = norm(a.code) === qNorm ? 0 : 1;
        const bExact = norm(b.code) === qNorm ? 0 : 1;
        if (aExact !== bExact) return aExact - bExact;
        const aIsSec = a.entityType === "SECTION" ? 1 : 0;
        const bIsSec = b.entityType === "SECTION" ? 1 : 0;
        if (aIsSec !== bIsSec) return aIsSec - bIsSec;
      }
      return 0;
    });

    const capped = sorted.slice(0, 40);
    const countsByCategory: Record<string, number> = {};
    for (const item of sorted) {
      countsByCategory[item.entityType] = (countsByCategory[item.entityType] || 0) + 1;
    }

    res.json({
      query: rawQuery,
      totalCount: sorted.length,
      countsByCategory,
      results: capped,
    });
  });

  // -------------------------------------------------------------------------
  // Office Profile, Branding, Delegate Countries & Sovereign Governance
}
