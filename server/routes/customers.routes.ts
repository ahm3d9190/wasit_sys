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
  readOptionalDeleteReason,
  moveToRecycleBin,
} from "../helpers/domainHelpers.ts";

export function registerCustomerRoutes(router: express.Router): void {
  // -------------------------------------------------------------------------
  router.get("/customers", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["customers:view", "customers:manage"]);
      const store = getStore();
      const auth = req.auth!;
      const masking = getEffectiveFieldMasking(auth);
      const countryScope = getEffectiveCountryScope(auth);

      // Compute shared family phone counts strictly server-side before applying any RBAC phone masking
      const normalizePhoneKey = (raw: string | null | undefined): string => {
        if (!raw) return "";
        const e164 = normalizeToE164(raw);
        const digits = (e164 || raw).replace(/\D/g, "");
        if (digits.startsWith("9665") && digits.length >= 12) return digits.slice(3, 12);
        if (digits.startsWith("05") && digits.length >= 10) return digits.slice(1, 10);
        if (digits.startsWith("5") && digits.length === 9) return digits;
        return digits;
      };
      const phoneGroups = new Map<
        string,
        Array<{ id: string; code: string; fullName: string; customerType: "INDIVIDUAL" | "COMPANY"; city: string }>
      >();
      for (const cust of store.customers) {
        const key = normalizePhoneKey(cust.phone);
        if (!key) continue;
        const arr = phoneGroups.get(key) || [];
        arr.push({
          id: cust.id,
          code: cust.code,
          fullName: cust.companyName || cust.fullName,
          customerType: cust.customerType,
          city: cust.city,
        });
        phoneGroups.set(key, arr);
      }

      // Strictly approved & available candidates ONLY:
      // Excludes NEW, UNDER_REVIEW, INTERVIEWED_INTERNALLY, REJECTED_INTERNALLY, WITHDRAWN, RESERVED, HIRED,
      // operationally blocked, actively reserved, or in any active external procedure
      const activeReservedCandidateIds = new Set(
        store.reservations.filter((rv) => rv.status === "ACTIVE").map((rv) => rv.candidateId)
      );
      const activeProcedureCandidateIds = new Set(
        store.procedures
          .filter((ep) => !["HANDED_OVER", "CANCELLED", "FILE_CANCELLED"].includes(ep.stage))
          .map((ep) => ep.candidateId)
      );
      const approvedAvailableCandidates = store.candidates.filter(
        (cand) =>
          cand.status === "AVAILABLE_FOR_MATCHING" &&
          !cand.hasOperationalBlock &&
          !activeReservedCandidateIds.has(cand.id) &&
          !activeProcedureCandidateIds.has(cand.id) &&
          (!countryScope || matchesCountryScope(cand.nationality, countryScope))
      );

      const candidateById = new Map(store.candidates.map((cand) => [cand.id, cand]));
      const requestById = new Map(store.requests.map((r) => [r.id, r]));

      const toWhatsappDigits = (raw: string | null | undefined): string | null => {
        if (!raw) return null;
        const e164 = normalizeToE164(raw) || raw;
        const digits = e164.replace(/\D/g, "");
        if (!digits || digits.length < 8) return null;
        if (digits.startsWith("05") && digits.length === 10) return `966${digits.slice(1)}`;
        if (digits.startsWith("5") && digits.length === 9) return `966${digits}`;
        return digits;
      };

      const enriched = store.customers.map((c) => {
        const custRequests = store.requests.filter((r) => r.customerId === c.id);
        const activeRequests = custRequests.filter(
          (r) => !["COMPLETED", "CANCELLED"].includes(r.status)
        );
        const custOffers = store.offers.filter((o) => o.customerId === c.id);
        const custReservations = store.reservations.filter((rv) => rv.customerId === c.id);
        const custProcedures = store.procedures.filter((ep) => ep.customerId === c.id);
        const custInvoices = store.invoices.filter((i) => i.customerId === c.id && i.status !== "VOIDED");

        const requestCodes = custRequests.map((r) => r.code);

        // Active requested professions & nationalities (for structured filtering)
        const activeProfSet = new Set<string>();
        const activeNatSet = new Set<string>();
        const allNatSet = new Set<string>();
        let totalEffectiveRequestedQty = 0;
        let totalRemainingUnfilledQty = 0;
        let totalDeliveredQty = 0;

        for (const r of custRequests) {
          const isActiveReq = !["COMPLETED", "CANCELLED"].includes(r.status);
          for (const li of r.lineItems) {
            const nat = (li.nationality || "").trim();
            const prof = (li.profession || "").trim();
            if (nat && nat !== "غير محددة") allNatSet.add(nat);
            if (isActiveReq) {
              if (prof) activeProfSet.add(prof);
              if (nat && nat !== "غير محددة") activeNatSet.add(nat);
              totalEffectiveRequestedQty += li.quantities.erq;
              totalRemainingUnfilledQty += li.quantities.ruq;
            }
            totalDeliveredQty += li.quantities.dhq;
          }
          if (isActiveReq && r.stageRows?.length) {
            for (const sr of r.stageRows) {
              if (sr.isBackout) continue;
              const prof = (sr.specialization || "").trim();
              const nat = (sr.nationality || "").trim();
              if (prof) activeProfSet.add(prof);
              if (nat && nat !== "غير محددة") {
                activeNatSet.add(nat);
                allNatSet.add(nat);
              }
            }
          }
        }

        // Collect unique nominated / linked candidates (by code + fullName) for multi-field search
        const nominatedMap = new Map<string, { id: string; code: string; fullName: string }>();
        const addCandById = (candId: string) => {
          const cand = candidateById.get(candId);
          if (cand && !nominatedMap.has(cand.id)) {
            nominatedMap.set(cand.id, { id: cand.id, code: cand.code, fullName: cand.fullName });
          }
        };
        for (const o of custOffers) addCandById(o.candidateId);
        for (const rv of custReservations) addCandById(rv.candidateId);
        for (const ep of custProcedures) addCandById(ep.candidateId);
        for (const r of custRequests) {
          for (const sr of r.stageRows || []) {
            if (sr.linkedCandidateId) {
              addCandById(sr.linkedCandidateId);
            } else if ((sr.candidateName || "").trim() || (sr.candidateNumber || "").trim()) {
              const synthKey = `stage:${sr.candidateNumber || sr.candidateName}`;
              if (!nominatedMap.has(synthKey)) {
                nominatedMap.set(synthKey, {
                  id: synthKey,
                  code: (sr.candidateNumber || "").trim(),
                  fullName: (sr.candidateName || "").trim(),
                });
              }
            }
          }
        }

        // Derive operational & nomination statuses
        const statusSet = new Set<string>();
        const activePendingOffers = custOffers.filter((o) =>
          ["OFFERED", "INTERVIEW_SCHEDULED"].includes(o.status)
        );
        const awaitingReplyOffers = activePendingOffers.filter((o) => {
          const latestFeedback = o.feedbacks[o.feedbacks.length - 1];
          if (!latestFeedback) return true;
          return latestFeedback.feedbackType === "PENDING" || latestFeedback.feedbackType === "REQUEST_INTERVIEW";
        });
        const validNominatedOffers = custOffers.filter((o) =>
          ["OFFERED", "INTERVIEW_SCHEDULED", "ACCEPTED_BY_CUSTOMER", "COMPLETED"].includes(o.status)
        );
        const activeReservations = custReservations.filter((rv) => rv.status === "ACTIVE");
        const activeProcedures = custProcedures.filter(
          (ep) => !["HANDED_OVER", "CANCELLED", "FILE_CANCELLED"].includes(ep.stage)
        );
        const hasDelivered =
          custProcedures.some((ep) => ep.stage === "HANDED_OVER") ||
          custReservations.some((rv) => rv.status === "COMPLETED_HIRED") ||
          custRequests.some((r) => r.status === "COMPLETED") ||
          totalDeliveredQty > 0;

        if (activeRequests.length === 0) {
          statusSet.add("NO_ACTIVE_REQUEST");
        } else if (
          totalRemainingUnfilledQty > 0 &&
          (activePendingOffers.length === 0 || totalRemainingUnfilledQty > activePendingOffers.length)
        ) {
          statusSet.add("AWAITING_NOMINATION");
        }
        if (validNominatedOffers.length > 0) statusSet.add("NOMINATED");
        if (awaitingReplyOffers.length > 0) statusSet.add("AWAITING_CLIENT_RESPONSE");
        if (activeReservations.length > 0) statusSet.add("RESERVED");
        if (activeProcedures.length > 0) statusSet.add("IN_EXTERNAL_PROCEDURES");
        if (hasDelivered) statusSet.add("DELIVERED");

        // Primary display status for compact client cards
        let primaryStatus: string = "NO_ACTIVE_REQUEST";
        if (statusSet.has("IN_EXTERNAL_PROCEDURES")) primaryStatus = "IN_EXTERNAL_PROCEDURES";
        else if (statusSet.has("RESERVED")) primaryStatus = "RESERVED";
        else if (statusSet.has("AWAITING_CLIENT_RESPONSE")) primaryStatus = "AWAITING_CLIENT_RESPONSE";
        else if (statusSet.has("NOMINATED")) primaryStatus = "NOMINATED";
        else if (statusSet.has("AWAITING_NOMINATION")) primaryStatus = "AWAITING_NOMINATION";
        else if (statusSet.has("DELIVERED")) primaryStatus = "DELIVERED";

        // Build enriched pipeline entries (procedures -> reservations -> offers)
        const pipelineEntries: Array<{
          id: string;
          type: "OFFER" | "RESERVATION" | "PROCEDURE";
          code: string;
          status: string;
          stage: string | null;
          candidateId: string;
          candidateCode: string;
          candidateName: string;
          candidateNationality: string;
          candidateProfession: string;
          requestCode: string;
          matchScore: number | null;
          updatedAt: string;
        }> = [];

        for (const ep of custProcedures) {
          const cand = candidateById.get(ep.candidateId);
          const reqObj = requestById.get(ep.requestId);
          pipelineEntries.push({
            id: ep.id,
            type: "PROCEDURE",
            code: ep.code,
            status: ep.stage,
            stage: ep.stage,
            candidateId: ep.candidateId,
            candidateCode: cand?.code || "—",
            candidateName: cand?.fullName || "—",
            candidateNationality: cand?.nationality || "—",
            candidateProfession: cand?.profession || "—",
            requestCode: reqObj?.code || "—",
            matchScore: null,
            updatedAt: ep.updatedAt,
          });
        }
        for (const rv of custReservations) {
          if (custProcedures.some((ep) => ep.reservationId === rv.id)) continue;
          const cand = candidateById.get(rv.candidateId);
          const reqObj = requestById.get(rv.requestId);
          pipelineEntries.push({
            id: rv.id,
            type: "RESERVATION",
            code: rv.code,
            status: rv.status,
            stage: null,
            candidateId: rv.candidateId,
            candidateCode: cand?.code || "—",
            candidateName: cand?.fullName || "—",
            candidateNationality: cand?.nationality || "—",
            candidateProfession: cand?.profession || "—",
            requestCode: reqObj?.code || "—",
            matchScore: null,
            updatedAt: rv.updatedAt,
          });
        }
        for (const o of validNominatedOffers) {
          if (custReservations.some((rv) => rv.offerId === o.id)) continue;
          const cand = candidateById.get(o.candidateId);
          const reqObj = requestById.get(o.requestId);
          pipelineEntries.push({
            id: o.id,
            type: "OFFER",
            code: o.code,
            status: o.status,
            stage: null,
            candidateId: o.candidateId,
            candidateCode: cand?.code || "—",
            candidateName: cand?.fullName || "—",
            candidateNationality: cand?.nationality || "—",
            candidateProfession: cand?.profession || "—",
            requestCode: reqObj?.code || "—",
            matchScore: typeof o.matchScore === "number" ? o.matchScore : null,
            updatedAt: o.updatedAt,
          });
        }
        pipelineEntries.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));

        // Build strictly approved-only, non-withdrawn, available suggested candidates
        // Strictly excludes passport numbers and external agency / CV source
        const activeOfferKeySet = new Set(
          custOffers
            .filter((o) => ["OFFERED", "INTERVIEW_SCHEDULED", "ACCEPTED_BY_CUSTOMER"].includes(o.status))
            .map((o) => `${o.lineItemId}:${o.candidateId}`)
        );
        const suggestedByCandId = new Map<
          string,
          {
            candidateId: string;
            candidateCode: string;
            fullName: string;
            nationality: string;
            profession: string;
            age: number;
            religion: string;
            experienceYears: number;
            gccExperience: boolean;
            skills: string[];
            hasVideo: boolean;
            expectedSalarySar: number | null;
            matchScore: number;
            matchReasonsAr: string[];
            matchReasonsEn: string[];
            requestId: string;
            requestCode: string;
            lineItemId: string;
            requestedProfession: string;
            requestedNationality: string;
            requestedReligion: string | null;
            requestedRequireGcc: boolean;
            requestedNotes: string | null;
            requestedMaxSalarySar: number | null;
          }
        >();

        for (const r of activeRequests) {
          for (const li of r.lineItems) {
            if (li.quantities.ruq <= 0) continue;
            if (countryScope && !matchesCountryScope(li.nationality, countryScope)) continue;
            for (const cand of approvedAvailableCandidates) {
              if (activeOfferKeySet.has(`${li.id}:${cand.id}`)) continue;
              const ev = evaluateCandidateMatch(sanitizeCandidate(cand), li);
              const natMatches =
                !li.nationality ||
                li.nationality === "غير محددة" ||
                matchesCountryScope(cand.nationality, li.nationality);
              const profMatches =
                ev.matchScore >= 50 ||
                cand.profession.trim().toLowerCase() === li.profession.trim().toLowerCase();
              if (!natMatches || !profMatches) continue;

              const existing = suggestedByCandId.get(cand.id);
              if (!existing || ev.matchScore > existing.matchScore) {
                suggestedByCandId.set(cand.id, {
                  candidateId: cand.id,
                  candidateCode: cand.code,
                  fullName: cand.fullName,
                  nationality: cand.nationality,
                  profession: cand.profession,
                  age: ev.candidate.age,
                  religion: cand.religion,
                  experienceYears: cand.experienceYears,
                  gccExperience: cand.gccExperience,
                  skills: cand.skills || [],
                  hasVideo: Boolean(cand.hasVideo),
                  expectedSalarySar: masking.hideFinancialAmounts ? null : cand.expectedSalarySar,
                  matchScore: ev.matchScore,
                  matchReasonsAr: ev.matchReasonsAr,
                  matchReasonsEn: ev.matchReasonsEn,
                  requestId: r.id,
                  requestCode: r.code,
                  lineItemId: li.id,
                  requestedProfession: li.profession,
                  requestedNationality: li.nationality,
                  requestedReligion: li.religion || null,
                  requestedRequireGcc: Boolean(li.requireGccExperience),
                  requestedNotes: li.notes || r.notes || null,
                  requestedMaxSalarySar: masking.hideFinancialAmounts ? null : li.maxSalarySar,
                });
              }
            }
          }
        }

        const suggestedCandidates = Array.from(suggestedByCandId.values())
          .sort((a, b) => b.matchScore - a.matchScore)
          .slice(0, 6);

        const readyMatchingCandidatesCount = suggestedByCandId.size;

        const requestsSummary = custRequests.map((r) => {
          const erq = r.lineItems.reduce((s, li) => s + li.quantities.erq, 0);
          const dhq = r.lineItems.reduce((s, li) => s + li.quantities.dhq, 0);
          const ruq = r.lineItems.reduce((s, li) => s + li.quantities.ruq, 0);
          const ipq = r.lineItems.reduce((s, li) => s + li.quantities.ipq, 0);
          return {
            id: r.id,
            code: r.code,
            status: r.status,
            priority: r.priority,
            notes: r.notes,
            createdAt: r.createdAt,
            erq,
            dhq,
            ruq,
            ipq,
            lineItems: r.lineItems.map((li) => ({
              id: li.id,
              profession: li.profession,
              nationality: li.nationality,
              religion: li.religion,
              maxSalarySar: masking.hideFinancialAmounts ? null : li.maxSalarySar,
              requireGccExperience: li.requireGccExperience,
              notes: li.notes,
              erq: li.quantities.erq,
              dhq: li.quantities.dhq,
              ruq: li.quantities.ruq,
            })),
          };
        });

        const invoicesSummary = masking.hideFinancialAmounts
          ? []
          : custInvoices.map((inv) => {
              const reqObj = requestById.get(inv.requestId);
              const paidOnInv = store.payments
                .filter((p) => p.invoiceId === inv.id)
                .reduce((s, p) => s + (p.isReversal ? -p.amountSar : p.amountSar), 0);
              return {
                id: inv.id,
                code: inv.code,
                requestCode: reqObj?.code || "—",
                status: inv.status,
                totalAmountSar: inv.totalAmountSar,
                paidAmountSar: paidOnInv,
                remainingSar: Math.max(0, inv.totalAmountSar - paidOnInv),
                issuedAt: inv.createdAt,
                dueDate: inv.dueDate || null,
              };
            });

        const rawTotalInvoicedSar = custInvoices.reduce((s, i) => s + i.totalAmountSar, 0);
        const rawTotalBillableExpensesSar = store.expenses
          .filter((e) => e.customerId === c.id && e.chargeToClient && e.approvalStatus !== "PENDING_APPROVAL" && e.approvalStatus !== "REJECTED")
          .reduce((s, e) => s + (e.isReversal ? -e.amountSar : e.amountSar), 0);
        const rawTotalPaidSar = store.payments
          .filter((p) => p.customerId === c.id)
          .reduce((s, p) => s + (p.isReversal ? -p.amountSar : p.amountSar), 0);
        const rawOutstandingSar = Math.max(0, rawTotalInvoicedSar + rawTotalBillableExpensesSar - rawTotalPaidSar);

        const phoneKey = normalizePhoneKey(c.phone);
        const familyGroup = phoneKey ? phoneGroups.get(phoneKey) || [] : [];
        const linkedFamilyMembers = familyGroup.filter((m) => m.id !== c.id);
        const sharedCount = familyGroup.length || 1;

        const isMultiWorkerOrCorporate =
          c.customerType === "COMPANY" ||
          totalEffectiveRequestedQty > 1 ||
          allNatSet.size > 1 ||
          activeRequests.length > 1;

        return {
          ...c,
          phone: masking.hideClientPhones ? maskPhoneValue(c.phone) : c.phone,
          secondaryPhone: masking.hideClientPhones
            ? c.secondaryPhone
              ? maskPhoneValue(c.secondaryPhone)
              : null
            : c.secondaryPhone,
          whatsappPhoneDigits: masking.hideClientPhones ? null : toWhatsappDigits(c.phone),
          phoneMasked: masking.hideClientPhones,
          financialsMasked: masking.hideFinancialAmounts,
          requestsCount: custRequests.length,
          activeRequestsCount: activeRequests.length,
          offersCount: custOffers.length,
          totalInvoicedSar: masking.hideFinancialAmounts ? 0 : rawTotalInvoicedSar,
          totalBillableExpensesSar: masking.hideFinancialAmounts ? 0 : rawTotalBillableExpensesSar,
          totalPaidSar: masking.hideFinancialAmounts ? 0 : rawTotalPaidSar,
          outstandingBalanceSar: masking.hideFinancialAmounts ? 0 : rawOutstandingSar,
          hasOutstandingBalance: masking.hideFinancialAmounts ? false : rawOutstandingSar > 0,
          isFullyPaid: masking.hideFinancialAmounts
            ? false
            : (rawTotalInvoicedSar + rawTotalBillableExpensesSar) > 0 && rawOutstandingSar <= 0,
          isSharedFamilyPhone: sharedCount > 1,
          sharedFamilyCount: sharedCount,
          linkedFamilyMembers,
          requestCodes,
          nominatedCandidates: Array.from(nominatedMap.values()),
          activeRequestedProfessions: Array.from(activeProfSet),
          activeRequestedNationalities: Array.from(activeNatSet),
          operationalStatuses: Array.from(statusSet),
          primaryStatus,
          pipelineEntries,
          suggestedCandidates,
          requestsSummary,
          invoicesSummary,
          readyMatchingCandidatesCount,
          readyForImmediateNomination:
            statusSet.has("AWAITING_NOMINATION") && readyMatchingCandidatesCount > 0,
          isMultiWorkerOrCorporate,
          totalEffectiveRequestedQty,
        };
      });

      res.json({
        customers: enriched,
        rbac: {
          hideClientPhones: masking.hideClientPhones,
          hideFinancialAmounts: masking.hideFinancialAmounts,
        },
        office: {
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
            qrSettings: store.office.settings.qrSettings,
            reportSettings: store.office.settings.reportSettings,
          },
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/customers", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["customers:manage"]);
      const schema = z.object({
        customerType: z.enum(["INDIVIDUAL", "COMPANY"]),
        fullName: z.string().trim().min(3),
        companyName: z.string().trim().nullable().optional(),
        nationalIdOrIqama: z.string().trim().nullable().optional(),
        hijriDobOrIqamaExpiry: z.string().trim().max(32).nullable().optional(),
        crNumber: z.string().trim().nullable().optional(),
        phone: z.string().trim().min(8),
        secondaryPhone: z.string().trim().nullable().optional(),
        email: z.union([z.string().trim().email(), z.literal(""), z.null()]).optional(),
        city: z.string().trim().min(2),
        address: z.string().trim().nullable().optional(),
        consentNotifications: z.boolean().default(true),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات العميل غير مكتملة");

      const d = parsed.data;
      if (d.customerType === "INDIVIDUAL" && !d.nationalIdOrIqama) {
        throw new ValidationError("رقم الهوية الوطنية أو الإقامة مطلوب للعميل الفرد (منفصل عن السجل التجاري)");
      }
      if (d.customerType === "COMPANY" && (!d.crNumber || !d.companyName)) {
        throw new ValidationError("اسم المنشأة ورقم السجل التجاري مطلوبان لعملاء الشركات");
      }

      const store = getStore();
      if (d.customerType === "INDIVIDUAL" && d.nationalIdOrIqama) {
        const dup = store.customers.find((c) => c.nationalIdOrIqama === d.nationalIdOrIqama);
        if (dup) throw new ValidationError(`يوجد عميل مسجل مسبقاً بنفس رقم الهوية (${dup.fullName} — ${dup.code})`);
      }
      if (d.customerType === "COMPANY" && d.crNumber) {
        const dup = store.customers.find((c) => c.crNumber === d.crNumber);
        if (dup) throw new ValidationError(`توجد منشأة مسجلة مسبقاً بنفس السجل التجاري (${dup.companyName} — ${dup.code})`);
      }

      const customerSeq = await allocateNextCodeNumber("customer");
      const e164 = normalizeToE164(d.phone) || d.phone;
      const customer = {
        id: crypto.randomUUID(),
        code: `CUS-2026-${String(customerSeq).padStart(3, "0")}`,
        customerType: d.customerType,
        fullName: d.fullName,
        companyName: d.customerType === "COMPANY" ? d.companyName || null : null,
        nationalIdOrIqama: d.customerType === "INDIVIDUAL" ? d.nationalIdOrIqama || null : null,
        hijriDobOrIqamaExpiry: d.hijriDobOrIqamaExpiry || null,
        crNumber: d.customerType === "COMPANY" ? d.crNumber || null : null,
        phone: e164,
        secondaryPhone: d.secondaryPhone || null,
        email: d.email || null,
        city: d.city,
        address: d.address || null,
        consentNotifications: d.consentNotifications,
        interactions: [],
        createdAt: new Date().toISOString(),
      };
      store.customers.unshift(customer);
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "CUSTOMER_CREATED",
        entityName: "Customer",
        entityId: customer.id,
        ipAddress: getClientIp(req),
        newValues: { code: customer.code, type: customer.customerType, fullName: customer.fullName },
      });
      saveStore();
      res.status(201).json({ customer });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/customers/:id", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["customers:manage"]);
      const schema = z.object({
        customerType: z.enum(["INDIVIDUAL", "COMPANY"]),
        fullName: z.string().trim().min(3),
        companyName: z.string().trim().nullable().optional(),
        nationalIdOrIqama: z.string().trim().nullable().optional(),
        hijriDobOrIqamaExpiry: z.string().trim().max(32).nullable().optional(),
        crNumber: z.string().trim().nullable().optional(),
        phone: z.string().trim().min(6),
        secondaryPhone: z.string().trim().nullable().optional(),
        email: z.union([z.string().trim().email(), z.literal(""), z.null()]).optional(),
        city: z.string().trim().min(2),
        address: z.string().trim().nullable().optional(),
        consentNotifications: z.boolean().default(true),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات تعديل العميل غير مكتملة");

      const store = getStore();
      const customer = store.customers.find((c) => c.id === req.params.id);
      if (!customer) throw new NotFoundError("العميل");

      const d = parsed.data;
      if (d.customerType === "INDIVIDUAL" && !d.nationalIdOrIqama) {
        throw new ValidationError("رقم الهوية الوطنية أو الإقامة مطلوب للعميل الفرد");
      }
      if (d.customerType === "COMPANY" && (!d.crNumber || !d.companyName)) {
        throw new ValidationError("اسم المنشأة ورقم السجل التجاري مطلوبان لعملاء الشركات");
      }
      if (d.customerType === "INDIVIDUAL" && d.nationalIdOrIqama) {
        const dup = store.customers.find(
          (c) => c.id !== customer.id && c.nationalIdOrIqama === d.nationalIdOrIqama
        );
        if (dup) throw new ValidationError(`يوجد عميل آخر مسجل بنفس رقم الهوية (${dup.fullName} — ${dup.code})`);
      }
      if (d.customerType === "COMPANY" && d.crNumber) {
        const dup = store.customers.find(
          (c) => c.id !== customer.id && c.crNumber === d.crNumber
        );
        if (dup) throw new ValidationError(`توجد منشأة أخرى مسجلة بنفس السجل التجاري (${dup.companyName} — ${dup.code})`);
      }

      const masking = getEffectiveFieldMasking(req.auth!);
      const nextPhone =
        masking.hideClientPhones || d.phone.includes("•")
          ? customer.phone
          : normalizeToE164(d.phone) || d.phone;

      const oldSnapshot = {
        customerType: customer.customerType,
        fullName: customer.fullName,
        companyName: customer.companyName,
        city: customer.city,
        consentNotifications: customer.consentNotifications,
      };

      customer.customerType = d.customerType;
      customer.fullName = d.fullName;
      customer.companyName = d.customerType === "COMPANY" ? d.companyName || null : null;
      customer.nationalIdOrIqama = d.customerType === "INDIVIDUAL" ? d.nationalIdOrIqama || null : null;
      if (d.hijriDobOrIqamaExpiry !== undefined) {
        customer.hijriDobOrIqamaExpiry = d.hijriDobOrIqamaExpiry || null;
      }
      customer.crNumber = d.customerType === "COMPANY" ? d.crNumber || null : null;
      customer.phone = nextPhone;
      customer.secondaryPhone = masking.hideClientPhones
        ? customer.secondaryPhone
        : d.secondaryPhone || null;
      customer.email = d.email || null;
      customer.city = d.city;
      customer.address = d.address || null;
      customer.consentNotifications = d.consentNotifications;

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "CUSTOMER_UPDATED",
        entityName: "Customer",
        entityId: customer.id,
        ipAddress: getClientIp(req),
        oldValues: oldSnapshot,
        newValues: {
          customerType: customer.customerType,
          fullName: customer.fullName,
          companyName: customer.companyName,
          city: customer.city,
          consentNotifications: customer.consentNotifications,
        },
      });
      saveStore();
      res.json({ customer });
    } catch (err) {
      next(err);
    }
  });

  router.post("/customers/:id/nominate-whatsapp", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["customers:manage", "requests:manage"]);
      const schema = z.object({
        requestId: z.string().min(1),
        lineItemId: z.string().min(1),
        candidateId: z.string().min(1),
        note: z.string().trim().max(500).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات ترشيح واتساب غير مكتملة");

      const store = getStore();
      const auth = req.auth!;
      const countryScope = getEffectiveCountryScope(auth);

      const customer = store.customers.find((c) => c.id === req.params.id);
      if (!customer) throw new NotFoundError("العميل");

      const request = store.requests.find(
        (r) => r.id === parsed.data.requestId && r.customerId === customer.id
      );
      if (!request) throw new NotFoundError("الطلب");
      if (!isRequestInCountryScope(request, auth)) {
        throw new AuthorizationError("هذا الطلب خارج النطاق الجغرافي المصرح لحسابك");
      }

      const lineItem = request.lineItems.find((li) => li.id === parsed.data.lineItemId);
      if (!lineItem) throw new NotFoundError("بند الطلب");

      const cand = store.candidates.find((c) => c.id === parsed.data.candidateId);
      if (!cand) throw new NotFoundError("المرشح");
      if (countryScope && !matchesCountryScope(cand.nationality, countryScope)) {
        throw new AuthorizationError("المرشح خارج النطاق الجغرافي المصرح لحسابك");
      }
      if (cand.status !== "AVAILABLE_FOR_MATCHING" || cand.hasOperationalBlock) {
        throw new ValidationError("يُسمح بترشيح المرشحات المعتمدات والمتاحات للمطابقة فقط");
      }
      if (store.reservations.some((rv) => rv.candidateId === cand.id && rv.status === "ACTIVE")) {
        throw new ConcurrencyConflictError("المرشحة مرتبطة بحجز نشط بالفعل");
      }
      if (
        store.procedures.some(
          (ep) =>
            ep.candidateId === cand.id &&
            !["HANDED_OVER", "CANCELLED", "FILE_CANCELLED"].includes(ep.stage)
        )
      ) {
        throw new ConcurrencyConflictError("المرشحة قيد إجراء خارجي نشط لعميل آخر");
      }

      const now = new Date().toISOString();
      let offer = store.offers.find(
        (o) =>
          o.lineItemId === lineItem.id &&
          o.candidateId === cand.id &&
          ["OFFERED", "INTERVIEW_SCHEDULED", "ACCEPTED_BY_CUSTOMER"].includes(o.status)
      );

      if (!offer && lineItem.quantities.ruq > 0) {
        const match = evaluateCandidateMatch(sanitizeCandidate(cand), lineItem);
        const offerSeq = await allocateNextCodeNumber("offer");
        const validityDays = Math.max(1, Number(store.office.settings.offerValidityDays || 5));
        const expiresAt = new Date(Date.now() + validityDays * 86_400_000).toISOString();
        offer = {
          id: crypto.randomUUID(),
          code: `OFF-2026-${offerSeq}`,
          requestId: request.id,
          lineItemId: lineItem.id,
          customerId: customer.id,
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
      }

      const interaction = {
        id: crypto.randomUUID(),
        note:
          parsed.data.note ||
          `تم إرسال ترشيح المرشحة المعتمدة (${cand.fullName} — ${cand.code}) عبر واتساب لطلب الاستقدام (${request.code}) — ${lineItem.profession} (${lineItem.nationality}).`,
        channel: "WhatsApp",
        actorUserId: auth.userId,
        createdAt: now,
      };
      customer.interactions.unshift(interaction);

      appendAuditLog({
        actorUserId: auth.userId,
        action: "CUSTOMER_WHATSAPP_NOMINATION_SENT",
        entityName: "Customer",
        entityId: customer.id,
        ipAddress: getClientIp(req),
        newValues: {
          requestCode: request.code,
          candidateCode: cand.code,
          offerCode: offer?.code || null,
        },
      });
      saveStore();
      res.status(201).json({ success: true, offer: offer || null, interaction });
    } catch (err) {
      next(err);
    }
  });

  router.post("/customers/:id/interactions", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["customers:manage"]);
      const schema = z.object({ note: z.string().trim().min(3), channel: z.string().trim().min(2) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("يرجى كتابة تفاصيل التفاعل");
      const store = getStore();
      const customer = store.customers.find((c) => c.id === req.params.id);
      if (!customer) throw new NotFoundError("العميل");
      customer.interactions.unshift({
        id: crypto.randomUUID(),
        note: parsed.data.note,
        channel: parsed.data.channel,
        actorUserId: req.auth!.userId,
        createdAt: new Date().toISOString(),
      });
      saveStore();
      res.json({ customer });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/customers/:id", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["customers:manage"]);
      const store = getStore();
      const idx = store.customers.findIndex((c) => c.id === req.params.id);
      if (idx === -1) throw new NotFoundError("العميل");
      const cust = store.customers[idx];
      const activeReqs = store.requests.filter(
        (r) => r.customerId === cust.id && !["COMPLETED", "CANCELLED"].includes(r.status)
      );
      if (activeReqs.length > 0) {
        throw new ValidationError("لا يمكن حذف عميل لديه طلبات استقدام نشطة");
      }
      store.customers.splice(idx, 1);
      const deletionReason = readOptionalDeleteReason(req);
      const binItem = moveToRecycleBin(store, {
        entityType: "CUSTOMER",
        entityId: cust.id,
        displayTitle: `${cust.companyName || cust.fullName} (${cust.code})`,
        displaySubtitle: `${cust.city} — ${cust.phone}`,
        deletionReason: deletionReason || "حذف سجل عميل",
        deletedByUserId: req.auth!.userId,
        deletedByName: req.auth!.user.fullName,
        payload: cust as unknown as Record<string, unknown>,
      });
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "CUSTOMER_SOFT_DELETED",
        entityName: "Customer",
        entityId: cust.id,
        ipAddress: getClientIp(req),
        oldValues: { code: cust.code, fullName: cust.fullName },
      });
      saveStore();
      res.json({ success: true, recycleBinItem: binItem });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // Recruitment Requests + Unified Quantity Engine + Bulk Import
}
