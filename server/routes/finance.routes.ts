import express, { type Request, type Response, type NextFunction } from "express";
import crypto from "crypto";
import { z } from "zod";
import {
  calculateFinanceTaxSummary,
  normalizeTaxMode,
  type FinanceLineItem,
  type TaxMode,
} from "../../src/shared/taxCalculator.ts";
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

function generateOperationNo(method: PaymentMethod): string {
  const prefix = method === "BANK_TRANSFER" ? "OP-BNK" : method === "CASH" ? "OP-CSH" : "OP-OTH";
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${day}-${rand}`;
}

function resolveMethodTransactionFields(input: {
  method: PaymentMethod;
  referenceNo?: string | null;
  methodNote?: string | null;
  responsibleEmployeeName?: string | null;
  fallbackActorName: string;
}) {
  const operationNo = generateOperationNo(input.method);
  const cleanNote = (input.methodNote || "").trim() || null;
  const cleanRef = (input.referenceNo || "").trim();
  const cleanCustodian = (input.responsibleEmployeeName || "").trim() || input.fallbackActorName;

  if (input.method === "BANK_TRANSFER") {
    if (cleanRef.length < 2) {
      throw new ValidationError("يرجى إدخال الرقم المرجعي / رقم الحوالة للتحويل البنكي");
    }
    return {
      operationNo,
      resolvedReferenceNo: cleanRef,
      methodNote: cleanNote,
      responsibleEmployeeName: input.responsibleEmployeeName?.trim() || null,
    };
  }
  if (input.method === "OTHER") {
    if (!cleanNote || cleanNote.length < 3) {
      throw new ValidationError("يرجى كتابة توضيح / ملاحظة طريقة الصرف عند اختيار (أخرى)");
    }
    return {
      operationNo,
      resolvedReferenceNo: cleanRef || operationNo,
      methodNote: cleanNote,
      responsibleEmployeeName: input.responsibleEmployeeName?.trim() || null,
    };
  }
  // CASH
  return {
    operationNo,
    resolvedReferenceNo: operationNo,
    methodNote: cleanNote,
    responsibleEmployeeName: cleanCustodian,
  };
}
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
  FINANCE_ANY_VIEW_PERMS,
  getFinanceSettings,
  isFinanceOwnerOrManager,
  getFinanceOwnerAndManagerIds,
  roundSar,
  computeVatBreakdown,
  findDuplicateBankReference,
  syncFinanceSmartAlerts,
  computeRequestProfitabilityAndDelegateDues,
  readOptionalDeleteReason,
  moveToRecycleBin,
  recordEntityActivity,
} from "../helpers/domainHelpers.ts";
import type { FinanceAuditEntityType, JournalEntryLine, JournalEntryRecord } from "../../src/shared/types.ts";

function resolveTreasuryAccount(
  treasuryAccountId: string | null | undefined,
  method?: string
) {
  const store = getStore();
  const accounts = store.treasuryAccounts || [];
  if (treasuryAccountId) {
    const found = accounts.find((a) => a.id === treasuryAccountId && a.isActive);
    if (found) return found;
  }
  const preferredType = method === "CASH" ? "CASH" : "BANK";
  return accounts.find((a) => a.type === preferredType && a.isActive) || accounts[0] || null;
}

function adjustTreasuryBalance(
  treasuryAccountId: string | null | undefined,
  deltaSar: number,
  method?: string
): string | null {
  const acct = resolveTreasuryAccount(treasuryAccountId, method);
  if (!acct) return null;
  acct.currentBalanceSar = roundSar(acct.currentBalanceSar + deltaSar);
  return acct.id;
}

function appendAutoJournalEntry(params: {
  sourceType: JournalEntryRecord["sourceType"];
  sourceId: string;
  description: string;
  lines: JournalEntryLine[];
  createdByUserId: string;
}): void {
  const store = getStore();
  if (!Array.isArray(store.journalEntries)) {
    store.journalEntries = [];
  }
  const cleanLines = params.lines.filter((l) => l.debitSar > 0 || l.creditSar > 0);
  if (cleanLines.length === 0) return;
  const totalDebit = roundSar(cleanLines.reduce((s, l) => s + l.debitSar, 0));
  const totalCredit = roundSar(cleanLines.reduce((s, l) => s + l.creditSar, 0));
  if (Math.abs(totalDebit - totalCredit) > 0.05) return;

  const seq = store.journalEntries.length + 1;
  const now = new Date().toISOString();
  store.journalEntries.unshift({
    id: crypto.randomUUID(),
    code: `JRN-2026-${seq}`,
    date: now,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    description: params.description,
    lines: cleanLines,
    createdByUserId: params.createdByUserId,
    createdAt: now,
  });
  if (store.journalEntries.length > 5000) {
    store.journalEntries.length = 5000;
  }
}

function recordFinanceAuditAndEntityLog(params: {
  actionType: string;
  entityType: FinanceAuditEntityType;
  entityId: string;
  entityCode: string;
  amountSar: number;
  customerId?: string | null;
  delegateUserId?: string | null;
  requestId?: string | null;
  actorId: string;
  actorName: string;
  beforeAfterSummary: string;
  notes?: string | null;
}): void {
  const store = getStore();
  if (!Array.isArray(store.financeAuditLogs)) {
    store.financeAuditLogs = [];
  }
  const now = new Date().toISOString();
  store.financeAuditLogs.unshift({
    id: crypto.randomUUID(),
    actionType: params.actionType,
    entityType: params.entityType,
    entityId: params.entityId,
    entityCode: params.entityCode,
    amountSar: params.amountSar,
    customerId: params.customerId || null,
    delegateUserId: params.delegateUserId || null,
    requestId: params.requestId || null,
    actorId: params.actorId,
    actorName: params.actorName,
    beforeAfterSummary: params.beforeAfterSummary,
    notes: params.notes || null,
    createdAt: now,
  });
  if (store.financeAuditLogs.length > 5000) {
    store.financeAuditLogs.length = 5000;
  }

  const meta = {
    source: "finance",
    actionType: params.actionType,
    entityType: params.entityType,
    entityCode: params.entityCode,
    amountSar: params.amountSar,
    requestId: params.requestId || null,
  };

  if (params.customerId) {
    recordEntityActivity({
      entityType: "client",
      entityId: params.customerId,
      actionType: params.actionType,
      importance: "important",
      summaryAr: `${params.beforeAfterSummary} (${params.entityCode})`,
      notes: params.notes || null,
      actorId: params.actorId,
      actorName: params.actorName,
      metadataJson: meta,
    });
  }
  if (params.delegateUserId) {
    recordEntityActivity({
      entityType: "employee",
      entityId: params.delegateUserId,
      actionType: params.actionType,
      importance: "important",
      summaryAr: `${params.beforeAfterSummary} (${params.entityCode})`,
      notes: params.notes || null,
      actorId: params.actorId,
      actorName: params.actorName,
      metadataJson: meta,
    });
  }
  if (params.requestId) {
    const linkedCandidateIds = new Set<string>();
    for (const res of store.reservations) {
      if (res.requestId === params.requestId && res.status === "ACTIVE") {
        linkedCandidateIds.add(res.candidateId);
      }
    }
    for (const off of store.offers) {
      if (off.requestId === params.requestId && off.status === "ACCEPTED_BY_CUSTOMER") {
        linkedCandidateIds.add(off.candidateId);
      }
    }
    for (const candId of linkedCandidateIds) {
      recordEntityActivity({
        entityType: "candidate",
        entityId: candId,
        actionType: params.actionType,
        importance: "important",
        summaryAr: `${params.beforeAfterSummary} (${params.entityCode})`,
        notes: params.notes || null,
        actorId: params.actorId,
        actorName: params.actorName,
        metadataJson: meta,
      });
    }
  }
}

export function registerFinanceRoutes(router: express.Router): void {
  // -------------------------------------------------------------------------
  router.get("/finance/settings", requireAuth, (req, res, next) => {
    try {
      if (!isFinanceOwnerOrManager(req.auth!)) {
        throw new AuthorizationError("إعدادات الحسابات والقوالب حصرية لمالك المكتب أو مدير المكتب");
      }
      const store = getStore();
      res.json({ settings: getFinanceSettings(store) });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/finance/settings", requireAuth, (req, res, next) => {
    try {
      if (!isFinanceOwnerOrManager(req.auth!)) {
        throw new AuthorizationError("تعديل إعدادات الحسابات والقوالب حصري لمالك المكتب أو مدير المكتب");
      }
      const schema = z.object({
        features: z
          .object({
            vatCalculatorEnabled: z.boolean().optional(),
            quoteToInvoiceEnabled: z.boolean().optional(),
            whatsappFinanceRemindersEnabled: z.boolean().optional(),
            requestProfitabilityEnabled: z.boolean().optional(),
            receiptAttachmentsEnabled: z.boolean().optional(),
            audioNotificationsEnabled: z.boolean().optional(),
          })
          .optional(),
        defaultVatRate: z.number().min(0).max(50).optional(),
        defaultInvoiceDueDays: z.number().int().min(1).max(90).optional(),
        defaultQuoteValidityDays: z.number().int().min(1).max(90).optional(),
        officeTaxNumber: z.string().trim().max(40).nullable().optional(),
        officeIban: z.string().trim().max(50).nullable().optional(),
        templates: z
          .object({
            QUOTE_SHARE: z.string().trim().min(5).max(1200).optional(),
            PAYMENT_REMINDER: z.string().trim().min(5).max(1200).optional(),
            RECEIPT_DELIVERY: z.string().trim().min(5).max(1200).optional(),
          })
          .optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات إعدادات الحسابات غير صالحة");

      const store = getStore();
      const prev = getFinanceSettings(store);

      const nextTemplates = {
        QUOTE_SHARE: parsed.data.templates?.QUOTE_SHARE ?? prev.templates.QUOTE_SHARE,
        PAYMENT_REMINDER: parsed.data.templates?.PAYMENT_REMINDER ?? prev.templates.PAYMENT_REMINDER,
        RECEIPT_DELIVERY: parsed.data.templates?.RECEIPT_DELIVERY ?? prev.templates.RECEIPT_DELIVERY,
      };
      for (const tplVal of Object.values(nextTemplates)) {
        assertSafeNotificationPayload(tplVal);
      }

      const nextSettings: FinanceSettings = {
        features: {
          ...prev.features,
          ...(parsed.data.features || {}),
        },
        defaultVatRate: parsed.data.defaultVatRate ?? prev.defaultVatRate,
        defaultInvoiceDueDays: parsed.data.defaultInvoiceDueDays ?? prev.defaultInvoiceDueDays,
        defaultQuoteValidityDays: parsed.data.defaultQuoteValidityDays ?? prev.defaultQuoteValidityDays,
        officeTaxNumber:
          parsed.data.officeTaxNumber !== undefined
            ? parsed.data.officeTaxNumber || null
            : prev.officeTaxNumber,
        officeIban:
          parsed.data.officeIban !== undefined
            ? parsed.data.officeIban || null
            : prev.officeIban,
        templates: nextTemplates,
      };

      store.office.settings.financeSettings = nextSettings;
      store.office.updatedAt = new Date().toISOString();

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "FINANCE_SETTINGS_UPDATED",
        entityName: "FINANCE",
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

  router.get("/finance", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, FINANCE_ANY_VIEW_PERMS);
      const store = getStore();
      const auth = req.auth!;
      const settings = getFinanceSettings(store);
      const alertSync = syncFinanceSmartAlerts(store);
      if (alertSync.createdCount > 0) saveStore();

      const masking = getEffectiveFieldMasking(auth);
      const maskedMoney = Boolean(masking.hideFinancialAmounts);
      const maskedPhones = Boolean(masking.hideClientPhones);

      const totalInvoicedSar = roundSar(
        store.invoices
          .filter((i) => i.status !== "VOIDED")
          .reduce((s, i) => s + i.totalAmountSar, 0)
      );
      const totalCollectedSar = roundSar(
        store.payments.reduce((s, p) => s + (p.isReversal ? -p.amountSar : p.amountSar), 0)
      );
      const totalExpensesSar = roundSar(
        store.expenses.reduce((s, e) => s + (e.isReversal ? -e.amountSar : e.amountSar), 0)
      );

      const rbac = {
        canView: true,
        canCreateQuote: hasAnyPermission(auth, ["finance:quote:create", "requests:manage", "office:manage"]),
        canCreateInvoice: hasAnyPermission(auth, ["finance:invoice:create", "requests:manage", "office:manage"]),
        canRecordPayment: hasAnyPermission(auth, ["finance:payment:record", "requests:manage", "office:manage"]),
        canRecordExpense: hasAnyPermission(auth, ["finance:expense:record", "requests:manage", "office:manage"]),
        canReversePayment: auth.isOwner || hasAnyPermission(auth, ["finance:reversal:create", "office:manage"]),
        canManageAttachments: hasAnyPermission(auth, ["finance:attachments:manage", "office:manage"]),
        canEditMetadata: hasAnyPermission(auth, ["finance:metadata:edit", "office:manage"]),
        canManageSettings: isFinanceOwnerOrManager(auth),
        canViewAuditLog: auth.isOwner || hasAnyPermission(auth, ["finance:audit_log:view", "office:manage"]),
        canViewStatement: auth.isOwner || hasAnyPermission(auth, ["finance:statement:view", "office:manage"]),
        canViewProfitability: auth.isOwner || hasAnyPermission(auth, ["finance:profitability:view", "office:manage"]),
        canDeleteInvoice: auth.isOwner || hasAnyPermission(auth, ["finance:invoice:delete", "office:manage"]),
        canApproveExpense: auth.isOwner || hasAnyPermission(auth, ["finance:expense:approve", "office:manage"]),
        canExport: !maskedMoney && (auth.isOwner || hasAnyPermission(auth, ["finance:export", "reports:export", "office:manage"])),
        canViewActor: auth.isOwner || hasAnyPermission(auth, ["finance:actor:view", "office:manage"]),
        canManageTreasury: auth.isOwner || hasAnyPermission(auth, ["finance:treasury:manage", "office:manage"]),
        canViewJournal: auth.isOwner || hasAnyPermission(auth, ["finance:journal:view", "office:manage"]),
        canViewVat: auth.isOwner || hasAnyPermission(auth, ["finance:vat:view", "office:manage"]),
        canViewCandidateLedger: auth.isOwner || hasAnyPermission(auth, ["finance:candidate_ledger:view", "office:manage"]),
        canManageCandidateLedger: auth.isOwner || hasAnyPermission(auth, ["finance:candidate_ledger:manage", "office:manage"]),
        canViewPayroll: auth.isOwner || hasAnyPermission(auth, ["finance:payroll:view", "office:manage"]),
        canManagePayroll: auth.isOwner || hasAnyPermission(auth, ["finance:payroll:manage", "office:manage"]),
        financialMasked: maskedMoney,
        phonesMasked: maskedPhones,
      };

      // Gather FINANCE attachments grouped by entityId (e.g. "PAYMENT:<id>", "EXPENSE:<id>", "INVOICE:<id>", "QUOTE:<id>")
      const attachmentsByEntity: Record<
        string,
        Array<{
          id: string;
          entityId: string;
          docType: string;
          fileName: string;
          mimeType: string;
          sizeBytes: number;
          uploadedByUserId: string;
          uploadedByName: string;
          createdAt: string;
        }>
      > = {};
      if (!maskedMoney) {
        for (const doc of store.documents) {
          if (doc.entityType !== "FINANCE") continue;
          const uploader = store.users.find((u) => u.id === doc.uploadedByUserId);
          if (!attachmentsByEntity[doc.entityId]) attachmentsByEntity[doc.entityId] = [];
          attachmentsByEntity[doc.entityId].push({
            id: doc.id,
            entityId: doc.entityId,
            docType: doc.docType,
            fileName: doc.fileName,
            mimeType: doc.mimeType,
            sizeBytes: doc.sizeBytes,
            uploadedByUserId: doc.uploadedByUserId,
            uploadedByName: uploader?.fullName || "-",
            createdAt: doc.createdAt,
          });
        }
      }

      const { profitability, delegateDues } = maskedMoney
        ? { profitability: [], delegateDues: [] }
        : computeRequestProfitabilityAndDelegateDues(store);

      const safeAmount = (val: number | undefined) => (maskedMoney ? 0 : val ?? 0);

      const requestsList = store.requests.map((r) => {
        const c = store.customers.find((x) => x.id === r.customerId);
        return {
          id: r.id,
          code: r.code,
          customerId: r.customerId,
          customerName: c?.companyName || c?.fullName || "-",
          customerPhone: c?.phone ? (maskedPhones ? maskPhoneValue(c.phone) : c.phone) : "",
          customerPhoneRaw: maskedPhones ? "" : c?.phone || "",
          customerTaxNumber: c?.taxNumber || null,
          customerConsentNotifications: c?.consentNotifications !== false,
        };
      });

      const delegatesList = store.users
        .filter((u) => u.status === "ACTIVE" && !u.deletedAt)
        .map((u) => {
          const roles = store.roles.filter((r) => u.roleIds.includes(r.id)).map((r) => r.name);
          return {
            id: u.id,
            fullName: u.fullName,
            roles,
            delegateCountry: u.delegateCountry || null,
          };
        })
        .filter((u) => u.roles.includes("Representative") || Boolean(u.delegateCountry));

      const candidatesList = (store.candidates || []).map((cand) => {
        const totalCharged = (store.expenses || [])
          .filter(
            (e) =>
              e.candidateId === cand.id &&
              e.chargeToCandidate &&
              e.approvalStatus !== "PENDING_APPROVAL" &&
              e.approvalStatus !== "REJECTED"
          )
          .reduce((s, e) => s + (e.isReversal ? -e.amountSar : e.amountSar), 0);
        const totalRepaid = (store.candidateRepayments || [])
          .filter((r) => r.candidateId === cand.id)
          .reduce((s, r) => s + r.amountSar, 0);
        return {
          id: cand.id,
          code: cand.code,
          fullName: cand.fullName,
          nationality: cand.nationality,
          passportNumber: null,
          currentDebtSar: safeAmount(Math.max(0, roundSar(totalCharged - totalRepaid))),
        };
      });

      const staffOptions = store.users
        .filter((u) => u.status === "ACTIVE" && !u.deletedAt)
        .map((u) => {
          const roles = store.roles.filter((r) => u.roleIds.includes(r.id)).map((r) => r.name);
          return {
            id: u.id,
            fullName: u.fullName,
            roleLabel: roles.join("، ") || "موظف",
          };
        });

      res.json({
        summary: {
          currency: "SAR",
          totalInvoicedSar: safeAmount(totalInvoicedSar),
          totalCollectedSar: safeAmount(totalCollectedSar),
          outstandingReceivablesSar: safeAmount(Math.max(0, totalInvoicedSar - totalCollectedSar)),
          totalExpensesSar: safeAmount(totalExpensesSar),
          operationalCashSurplusSar: safeAmount(totalCollectedSar - totalExpensesSar), // Explicitly Operational Cash Surplus, NOT Accounting Net Profit
        },
        quotes: store.quotes.map((q) => ({
          ...q,
          amountSar: safeAmount(q.amountSar),
          baseAmountSar: q.baseAmountSar !== undefined ? safeAmount(q.baseAmountSar) : undefined,
          exemptGovFeesSar: q.exemptGovFeesSar !== undefined ? safeAmount(q.exemptGovFeesSar) : undefined,
          vatAmountSar: q.vatAmountSar !== undefined ? safeAmount(q.vatAmountSar) : undefined,
        })),
        invoices: store.invoices.map((i) => ({
          ...i,
          totalAmountSar: safeAmount(i.totalAmountSar),
          paidAmountSar: safeAmount(i.paidAmountSar),
          baseAmountSar: i.baseAmountSar !== undefined ? safeAmount(i.baseAmountSar) : undefined,
          exemptGovFeesSar: i.exemptGovFeesSar !== undefined ? safeAmount(i.exemptGovFeesSar) : undefined,
          vatAmountSar: i.vatAmountSar !== undefined ? safeAmount(i.vatAmountSar) : undefined,
        })),
        payments: store.payments.map((p) => ({
          ...p,
          amountSar: safeAmount(p.amountSar),
        })),
        expenses: store.expenses.map((e) => ({
          ...e,
          amountSar: safeAmount(e.amountSar),
        })),
        vouchers: store.vouchers.map((v) => ({
          ...v,
          amountSar: safeAmount(v.amountSar),
        })),
        attachmentsByEntity,
        actorNameByUserId: rbac.canViewActor
          ? Object.fromEntries(store.users.map((u) => [u.id, u.fullName]))
          : {},
        treasuryAccounts: (store.treasuryAccounts || []).map((a) => ({
          ...a,
          openingBalanceSar: safeAmount(a.openingBalanceSar),
          currentBalanceSar: safeAmount(a.currentBalanceSar),
        })),
        profitability,
        delegateDues,
        activeAlerts: maskedMoney
          ? []
          : alertSync.activeAlerts.map((a) => ({
              ...a,
              customerPhone: maskedPhones ? (a.customerPhone ? maskPhoneValue(a.customerPhone) : null) : a.customerPhone,
              customerPhoneRaw: maskedPhones ? "" : a.customerPhone || "",
            })),
        settings,
        rbac,
        nextVoucherCode: `RCV-2026-${store.codeCounters.voucher + 1}`,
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
          taxNumber: settings.officeTaxNumber || null,
          iban: settings.officeIban || null,
        },
        requests: requestsList,
        delegates: delegatesList,
        candidates: candidatesList,
        staffOptions,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/finance/quotes", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["finance:quote:create", "requests:manage", "office:manage"]);
      const schema = z.object({
        requestId: z.string().min(1),
        amountSar: z.number().positive().optional(),
        baseAmountSar: z.number().nonnegative().optional(),
        exemptGovFeesSar: z.number().nonnegative().default(0),
        vatIncluded: z.boolean().default(true),
        vatRate: z.number().min(0).max(50).optional(),
        lineItems: z
          .array(
            z.object({
              id: z.string().min(1),
              amount: z.number().nonnegative(),
              note: z.string().max(500).default(""),
              addVatOverride: z.boolean().optional(),
            })
          )
          .optional(),
        taxMode: z.enum(["ADD_VAT", "INCLUSIVE_VAT", "NO_BREAKDOWN", "ADD_TAX", "INCLUSIVE"]).optional(),
        customPerItemVat: z.boolean().optional(),
        originalEnteredTotalSar: z.number().nonnegative().optional(),
        validDays: z.number().int().min(1).max(90).optional(),
        clientTaxNumber: z.string().trim().max(40).nullable().optional(),
        notes: z.string().trim().max(1000).nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات عرض السعر غير صالحة");

      const store = getStore();
      const settings = getFinanceSettings(store);
      const request = store.requests.find((r) => r.id === parsed.data.requestId);
      if (!request) throw new NotFoundError("الطلب");
      const customer = store.customers.find((c) => c.id === request.customerId);

      const normalizedTaxMode: TaxMode = normalizeTaxMode(parsed.data.taxMode);
      const hasLineItems = Array.isArray(parsed.data.lineItems) && parsed.data.lineItems.length > 0;
      const taxSummary = hasLineItems
        ? calculateFinanceTaxSummary(
            parsed.data.lineItems as FinanceLineItem[],
            normalizedTaxMode,
            Boolean(parsed.data.customPerItemVat),
            parsed.data.vatRate ?? settings.defaultVatRate ?? 15
          )
        : null;

      const vatCalc = taxSummary
        ? {
            baseAmountSar: taxSummary.netBeforeVat,
            exemptGovFeesSar: 0,
            vatRate: taxSummary.hideVatBreakdown ? 0 : Math.round(taxSummary.vatRate * 100),
            vatAmountSar: taxSummary.vatAmount,
            vatIncluded: !taxSummary.hideVatBreakdown,
            totalAmountSar: taxSummary.grandTotal,
          }
        : computeVatBreakdown({
            baseAmountSar: parsed.data.baseAmountSar,
            exemptGovFeesSar: parsed.data.exemptGovFeesSar,
            vatIncluded: parsed.data.vatIncluded,
            vatRate: parsed.data.vatRate ?? settings.defaultVatRate,
            fallbackTotalSar: parsed.data.amountSar,
          });
      if (vatCalc.totalAmountSar <= 0) {
        throw new ValidationError("يجب أن يكون إجمالي عرض السعر أكبر من صفر");
      }

      const validDays = parsed.data.validDays ?? settings.defaultQuoteValidityDays;
      const clientTax = parsed.data.clientTaxNumber?.trim() || customer?.taxNumber || null;
      if (clientTax && customer && !customer.taxNumber) {
        customer.taxNumber = clientTax;
      }

      const quoteSeq = await allocateNextCodeNumber("quote");
      const now = new Date().toISOString();
      const quote = {
        id: crypto.randomUUID(),
        code: `QUO-2026-${quoteSeq}`,
        requestId: request.id,
        customerId: request.customerId,
        amountSar: vatCalc.totalAmountSar,
        baseAmountSar: vatCalc.baseAmountSar,
        exemptGovFeesSar: vatCalc.exemptGovFeesSar,
        vatRate: vatCalc.vatRate,
        vatAmountSar: vatCalc.vatAmountSar,
        vatIncluded: vatCalc.vatIncluded,
        ...(taxSummary
          ? {
              lineItems: taxSummary.items.map((item) => ({
                id: item.id,
                amount: item.amount,
                note: item.note,
                addVatOverride: item.addVatOverride,
              })),
              taxMode: taxSummary.taxMode,
              customPerItemVat: taxSummary.customPerItemVat,
              originalEnteredTotalSar: taxSummary.originalEnteredTotal,
            }
          : {}),
        status: "SENT" as const,
        validUntil: new Date(Date.now() + validDays * 86400_000).toISOString(),
        convertedInvoiceId: null,
        clientTaxNumber: clientTax,
        notes: parsed.data.notes || null,
        createdByUserId: req.auth!.userId,
        createdAt: now,
        updatedAt: now,
      };
      store.quotes.unshift(quote);
      recordFinanceAuditAndEntityLog({
        actionType: "FINANCE_QUOTE_CREATED",
        entityType: "quote",
        entityId: quote.id,
        entityCode: quote.code,
        amountSar: quote.amountSar,
        customerId: quote.customerId,
        requestId: quote.requestId,
        actorId: req.auth!.userId,
        actorName: req.auth!.user.fullName,
        beforeAfterSummary: `إنشاء عرض سعر مالي بقيمة ${quote.amountSar} ر.س`,
        notes: quote.notes,
      });
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "FINANCE_QUOTE_CREATED",
        entityName: "Quote",
        entityId: quote.id,
        ipAddress: getClientIp(req),
        newValues: {
          code: quote.code,
          amountSar: quote.amountSar,
          baseAmountSar: quote.baseAmountSar,
          exemptGovFeesSar: quote.exemptGovFeesSar,
          vatAmountSar: quote.vatAmountSar,
        },
      });
      saveStore();
      res.status(201).json({ quote });
    } catch (err) {
      next(err);
    }
  });

  // One-click Quote-to-Invoice atomic conversion
  router.post("/finance/quotes/:id/convert", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["finance:invoice:create", "requests:manage", "office:manage"]);
      const store = getStore();
      const settings = getFinanceSettings(store);
      if (!settings.features.quoteToInvoiceEnabled) {
        throw new AuthorizationError("ميزة تحويل عرض السعر إلى فاتورة معطلة حالياً من إعدادات الإدارة");
      }
      const dueDaysSchema = z.object({
        dueDays: z.number().int().min(1).max(90).optional(),
        notes: z.string().trim().max(1000).nullable().optional(),
      });
      const parsed = dueDaysSchema.safeParse(req.body || {});
      if (!parsed.success) throw new ValidationError("بيانات التحويل غير صالحة");

      const result = await withOrderedLocks([{ entity: "Finance", id: req.params.id }], async () => {
        const quote = store.quotes.find((q) => q.id === req.params.id);
        if (!quote) throw new NotFoundError("عرض السعر");
        if (quote.convertedInvoiceId) {
          throw new ConcurrencyConflictError("تم تحويل عرض السعر هذا إلى فاتورة مسبقاً");
        }
        if (quote.status === "REJECTED" || quote.status === "EXPIRED") {
          throw new ValidationError("لا يمكن تحويل عرض سعر مرفوض أو منتهي الصلاحية");
        }

        const dueDays = parsed.data.dueDays ?? settings.defaultInvoiceDueDays;
        const now = new Date().toISOString();
        const invSeq = await allocateNextCodeNumber("invoice");
        const hasQuoteItems = Array.isArray(quote.lineItems) && quote.lineItems.length > 0;
        const quoteTaxSummary = hasQuoteItems
          ? calculateFinanceTaxSummary(
              quote.lineItems!,
              normalizeTaxMode(quote.taxMode),
              Boolean(quote.customPerItemVat),
              quote.vatRate ?? settings.defaultVatRate ?? 15
            )
          : null;
        const vatCalc = quoteTaxSummary
          ? {
              baseAmountSar: quoteTaxSummary.netBeforeVat,
              exemptGovFeesSar: 0,
              vatRate: quoteTaxSummary.hideVatBreakdown ? 0 : Math.round(quoteTaxSummary.vatRate * 100),
              vatAmountSar: quoteTaxSummary.vatAmount,
              vatIncluded: !quoteTaxSummary.hideVatBreakdown,
              totalAmountSar: quoteTaxSummary.grandTotal,
            }
          : computeVatBreakdown({
              baseAmountSar: quote.baseAmountSar,
              exemptGovFeesSar: quote.exemptGovFeesSar,
              vatIncluded: quote.vatIncluded,
              vatRate: quote.vatRate ?? settings.defaultVatRate,
              fallbackTotalSar: quote.amountSar,
            });

        const invoice = {
          id: crypto.randomUUID(),
          code: `INV-2026-${invSeq}`,
          requestId: quote.requestId,
          customerId: quote.customerId,
          quoteId: quote.id,
          totalAmountSar: quoteTaxSummary ? quoteTaxSummary.grandTotal : quote.amountSar,
          baseAmountSar: vatCalc.baseAmountSar,
          exemptGovFeesSar: vatCalc.exemptGovFeesSar,
          vatRate: vatCalc.vatRate,
          vatAmountSar: vatCalc.vatAmountSar,
          vatIncluded: vatCalc.vatIncluded,
          ...(quoteTaxSummary
            ? {
                lineItems: quoteTaxSummary.items.map((item) => ({
                  id: item.id,
                  amount: item.amount,
                  note: item.note,
                  addVatOverride: item.addVatOverride,
                })),
                taxMode: quoteTaxSummary.taxMode,
                customPerItemVat: quoteTaxSummary.customPerItemVat,
                originalEnteredTotalSar: quoteTaxSummary.originalEnteredTotal,
              }
            : {}),
          paidAmountSar: 0,
          status: "ISSUED" as const,
          dueDate: new Date(Date.now() + dueDays * 86400_000).toISOString(),
          clientTaxNumber: quote.clientTaxNumber || null,
          notes: parsed.data.notes ?? quote.notes ?? `فاتورة محوّلة من عرض السعر ${quote.code}`,
          createdByUserId: req.auth!.userId,
          createdAt: now,
          updatedAt: now,
        };

        quote.status = "ACCEPTED";
        quote.convertedInvoiceId = invoice.id;
        quote.updatedAt = now;
        store.invoices.unshift(invoice);
        appendAutoJournalEntry({
          sourceType: "INVOICE",
          sourceId: invoice.id,
          description: `إصدار فاتورة ${invoice.code} (محوّلة من عرض السعر ${quote.code})`,
          createdByUserId: req.auth!.userId,
          lines: [
            { accountCode: "1120", accountName: "الذمم المدينة (العملاء)", debitSar: invoice.totalAmountSar, creditSar: 0 },
            {
              accountCode: "4100",
              accountName: "إيرادات خدمات الاستقدام",
              debitSar: 0,
              creditSar: roundSar((invoice.baseAmountSar ?? invoice.totalAmountSar) + (invoice.exemptGovFeesSar ?? 0)),
            },
            ...((invoice.vatAmountSar ?? 0) > 0
              ? [{ accountCode: "2130", accountName: "ضريبة القيمة المضافة المستحقة (15%)", debitSar: 0, creditSar: invoice.vatAmountSar ?? 0 }]
              : []),
          ],
        });
        recordFinanceAuditAndEntityLog({
          actionType: "FINANCE_QUOTE_CONVERTED_TO_INVOICE",
          entityType: "invoice",
          entityId: invoice.id,
          entityCode: invoice.code,
          amountSar: invoice.totalAmountSar,
          customerId: invoice.customerId,
          requestId: invoice.requestId,
          actorId: req.auth!.userId,
          actorName: req.auth!.user.fullName,
          beforeAfterSummary: `تحويل عرض السعر ${quote.code} إلى فاتورة بقيمة ${invoice.totalAmountSar} ر.س`,
          notes: invoice.notes,
        });

        appendAuditLog({
          actorUserId: req.auth!.userId,
          action: "FINANCE_QUOTE_CONVERTED_TO_INVOICE",
          entityName: "Invoice",
          entityId: invoice.id,
          ipAddress: getClientIp(req),
          newValues: {
            quoteId: quote.id,
            quoteCode: quote.code,
            invoiceCode: invoice.code,
            totalAmountSar: invoice.totalAmountSar,
          },
        });
        saveStore();
        return { quote, invoice };
      });

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post("/finance/invoices", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["finance:invoice:create", "office:manage"]);
      const schema = z.object({
        requestId: z.string().min(1),
        quoteId: z.string().nullable().optional(),
        totalAmountSar: z.number().positive().optional(),
        baseAmountSar: z.number().nonnegative().optional(),
        exemptGovFeesSar: z.number().nonnegative().default(0),
        vatIncluded: z.boolean().default(true),
        vatRate: z.number().min(0).max(50).optional(),
        lineItems: z
          .array(
            z.object({
              id: z.string().min(1),
              amount: z.number().nonnegative(),
              note: z.string().max(500).default(""),
              addVatOverride: z.boolean().optional(),
            })
          )
          .optional(),
        taxMode: z.enum(["ADD_VAT", "INCLUSIVE_VAT", "NO_BREAKDOWN", "ADD_TAX", "INCLUSIVE"]).optional(),
        customPerItemVat: z.boolean().optional(),
        originalEnteredTotalSar: z.number().nonnegative().optional(),
        dueDays: z.number().int().min(1).max(90).optional(),
        clientTaxNumber: z.string().trim().max(40).nullable().optional(),
        notes: z.string().trim().max(1000).nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات المطالبة المالية غير صالحة");
      const store = getStore();
      const settings = getFinanceSettings(store);
      const request = store.requests.find((r) => r.id === parsed.data.requestId);
      if (!request) throw new NotFoundError("الطلب");
      const customer = store.customers.find((c) => c.id === request.customerId);

      const normalizedTaxMode: TaxMode = normalizeTaxMode(parsed.data.taxMode);
      const hasLineItems = Array.isArray(parsed.data.lineItems) && parsed.data.lineItems.length > 0;
      const taxSummary = hasLineItems
        ? calculateFinanceTaxSummary(
            parsed.data.lineItems as FinanceLineItem[],
            normalizedTaxMode,
            Boolean(parsed.data.customPerItemVat),
            parsed.data.vatRate ?? settings.defaultVatRate ?? 15
          )
        : null;

      const vatCalc = taxSummary
        ? {
            baseAmountSar: taxSummary.netBeforeVat,
            exemptGovFeesSar: 0,
            vatRate: taxSummary.hideVatBreakdown ? 0 : Math.round(taxSummary.vatRate * 100),
            vatAmountSar: taxSummary.vatAmount,
            vatIncluded: !taxSummary.hideVatBreakdown,
            totalAmountSar: taxSummary.grandTotal,
          }
        : computeVatBreakdown({
            baseAmountSar: parsed.data.baseAmountSar,
            exemptGovFeesSar: parsed.data.exemptGovFeesSar,
            vatIncluded: parsed.data.vatIncluded,
            vatRate: parsed.data.vatRate ?? settings.defaultVatRate,
            fallbackTotalSar: parsed.data.totalAmountSar,
          });
      if (vatCalc.totalAmountSar <= 0) {
        throw new ValidationError("يجب أن يكون إجمالي الفاتورة أكبر من صفر");
      }

      const dueDays = parsed.data.dueDays ?? settings.defaultInvoiceDueDays;
      const clientTax = parsed.data.clientTaxNumber?.trim() || customer?.taxNumber || null;
      if (clientTax && customer && !customer.taxNumber) {
        customer.taxNumber = clientTax;
      }

      const invSeq = await allocateNextCodeNumber("invoice");
      const now = new Date().toISOString();
      const invYear = new Date().getFullYear();
      const invoice = {
        id: crypto.randomUUID(),
        code: `INV-${invYear}-${invSeq}`,
        requestId: request.id,
        customerId: request.customerId,
        quoteId: parsed.data.quoteId || null,
        totalAmountSar: vatCalc.totalAmountSar,
        baseAmountSar: vatCalc.baseAmountSar,
        exemptGovFeesSar: vatCalc.exemptGovFeesSar,
        vatRate: vatCalc.vatRate,
        vatAmountSar: vatCalc.vatAmountSar,
        vatIncluded: vatCalc.vatIncluded,
        ...(taxSummary
          ? {
              lineItems: taxSummary.items.map((item) => ({
                id: item.id,
                amount: item.amount,
                note: item.note,
                addVatOverride: item.addVatOverride,
              })),
              taxMode: taxSummary.taxMode,
              customPerItemVat: taxSummary.customPerItemVat,
              originalEnteredTotalSar: taxSummary.originalEnteredTotal,
            }
          : {}),
        paidAmountSar: 0,
        status: "ISSUED" as const,
        dueDate: new Date(Date.now() + dueDays * 86400_000).toISOString(),
        clientTaxNumber: clientTax,
        notes: parsed.data.notes || null,
        createdByUserId: req.auth!.userId,
        createdAt: now,
        updatedAt: now,
      };
      store.invoices.unshift(invoice);
      appendAutoJournalEntry({
        sourceType: "INVOICE",
        sourceId: invoice.id,
        description: `إصدار فاتورة ${invoice.code}`,
        createdByUserId: req.auth!.userId,
        lines: [
          { accountCode: "1120", accountName: "الذمم المدينة (العملاء)", debitSar: invoice.totalAmountSar, creditSar: 0 },
          {
            accountCode: "4100",
            accountName: "إيرادات خدمات الاستقدام",
            debitSar: 0,
            creditSar: roundSar((invoice.baseAmountSar ?? invoice.totalAmountSar) + (invoice.exemptGovFeesSar ?? 0)),
          },
          ...((invoice.vatAmountSar ?? 0) > 0
            ? [{ accountCode: "2130", accountName: "ضريبة القيمة المضافة المستحقة (15%)", debitSar: 0, creditSar: invoice.vatAmountSar ?? 0 }]
            : []),
        ],
      });
      recordFinanceAuditAndEntityLog({
        actionType: "FINANCE_INVOICE_ISSUED",
        entityType: "invoice",
        entityId: invoice.id,
        entityCode: invoice.code,
        amountSar: invoice.totalAmountSar,
        customerId: invoice.customerId,
        requestId: invoice.requestId,
        actorId: req.auth!.userId,
        actorName: req.auth!.user.fullName,
        beforeAfterSummary: `إصدار فاتورة جديدة بقيمة ${invoice.totalAmountSar} ر.س`,
        notes: invoice.notes,
      });
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "FINANCE_INVOICE_ISSUED",
        entityName: "Invoice",
        entityId: invoice.id,
        ipAddress: getClientIp(req),
        newValues: {
          code: invoice.code,
          totalAmountSar: invoice.totalAmountSar,
          baseAmountSar: invoice.baseAmountSar,
          exemptGovFeesSar: invoice.exemptGovFeesSar,
          vatAmountSar: invoice.vatAmountSar,
        },
      });
      saveStore();
      res.status(201).json({ invoice });
    } catch (err) {
      next(err);
    }
  });

  router.post("/finance/payments", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["finance:payment:record", "office:manage"]);
      const schema = z.object({
        invoiceId: z.string().min(1),
        amountSar: z.number().finite().positive().max(10_000_000),
        paymentType: z.enum(["FULL", "PARTIAL", "ADVANCE", "MILESTONE"]),
        method: z.enum(["CASH", "BANK_TRANSFER", "OTHER"]),
        treasuryAccountId: z.string().nullable().optional(),
        referenceNo: z.string().trim().max(120).optional(),
        paymentNotes: z.string().trim().max(500).nullable().optional(),
        methodNote: z.string().trim().max(500).nullable().optional(),
        responsibleEmployeeName: z.string().trim().max(160).nullable().optional(),
        proofFileName: z.string().trim().max(200).optional(),
        proofFileBase64: z.string().max(11_500_000).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات الدفعة غير صالحة");

      const methodMeta = resolveMethodTransactionFields({
        method: parsed.data.method,
        referenceNo: parsed.data.referenceNo,
        methodNote: parsed.data.methodNote ?? parsed.data.paymentNotes,
        responsibleEmployeeName: parsed.data.responsibleEmployeeName,
        fallbackActorName: req.auth!.user.fullName,
      });

      const store = getStore();
      const settings = getFinanceSettings(store);
      const idempKey = req.headers["idempotency-key"]?.toString();
      const { body, replayed } = await runWithIdempotency({
        records: store.idempotencyRecords,
        key: idempKey,
        endpoint: "POST /api/finance/payments",
        userId: req.auth!.userId,
        persist: saveStore,
        execute: async () =>
          withOrderedLocks([{ entity: "Finance", id: parsed.data.invoiceId }], async () => {
            const invoice = store.invoices.find((i) => i.id === parsed.data.invoiceId);
            if (!invoice) throw new NotFoundError("الفاتورة");
            if (invoice.status === "VOIDED" || invoice.status === "PAID") {
              throw new ValidationError("لا يمكن تسجيل دفعة على فاتورة مسددة بالكامل أو ملغاة");
            }
            const paymentAmountSar = roundSar(parsed.data.amountSar);
            if (paymentAmountSar <= 0) {
              throw new ValidationError("مبلغ الدفعة يجب أن يكون أكبر من صفر (هللة واحدة على الأقل)");
            }
            const remaining = roundSar(invoice.totalAmountSar - invoice.paidAmountSar);
            if (remaining <= 0) {
              throw new ValidationError("لا يمكن تسجيل دفعة لأن المتبقي على الفاتورة مسدد بالكامل (0 ر.س)");
            }
            if (paymentAmountSar > remaining) {
              throw new ValidationError(`المبلغ المدخل (${paymentAmountSar} ر.س) يتجاوز المتبقي على الفاتورة (${remaining} ر.س)`);
            }

            // Strict Duplicate Bank Transfer Reference Guard
            if (parsed.data.method === "BANK_TRANSFER" && parsed.data.referenceNo) {
              const dup = findDuplicateBankReference(store, parsed.data.referenceNo);
              if (dup) {
                throw new ConcurrencyConflictError(
                  `رقم الحوالة المرجعي (${parsed.data.referenceNo.trim()}) مستخدم مسبقاً في السجل المالي (${dup.code}) — لا يسمح بتكرار المرجع البنكي`
                );
              }
            }

            // Validate optional proof attachment before mutating ledger
            let preparedAttachment: { fileName: string; mimeType: string; contentBase64: string; sizeBytes: number } | null = null;
            if (parsed.data.proofFileName && parsed.data.proofFileBase64) {
              if (!settings.features.receiptAttachmentsEnabled) {
                throw new AuthorizationError("ميزة مرفقات إثباتات التحويل معطلة من إعدادات الإدارة");
              }
              const safeMime = resolveSafeMimeType(parsed.data.proofFileName);
              if (!safeMime) {
                throw new ValidationError("نوع مرفق إثبات التحويل غير مدعوم — يُسمح فقط بملفات PDF و PNG و JPG و WEBP");
              }
              const cleanBase64 = parsed.data.proofFileBase64.replace(/^data:[^;]+;base64,/, "");
              const sizeBytes = Buffer.byteLength(cleanBase64, "base64");
              if (sizeBytes > 8 * 1024 * 1024) {
                throw new ValidationError("حجم مرفق إثبات التحويل يتجاوز الحد الأقصى المسموح (8 ميجابايت)");
              }
              preparedAttachment = {
                fileName: parsed.data.proofFileName,
                mimeType: safeMime,
                contentBase64: cleanBase64,
                sizeBytes,
              };
            }

            const customer = store.customers.find((c) => c.id === invoice.customerId);
            const now = new Date().toISOString();
            const paySeq = await allocateNextCodeNumber("payment");
            const vchSeq = await allocateNextCodeNumber("voucher");
            const payId = crypto.randomUUID();
            const vchId = crypto.randomUUID();
            const voucherCode = `RCV-2026-${vchSeq}`;
            const resolvedRef =
              parsed.data.method === "BANK_TRANSFER"
                ? methodMeta.resolvedReferenceNo
                : methodMeta.operationNo;
            const cleanNotes = methodMeta.methodNote || parsed.data.paymentNotes?.trim() || null;

            const voucher = {
              id: vchId,
              code: voucherCode,
              type: "RECEIPT" as const,
              status: "APPROVED" as const,
              amountSar: roundSar(parsed.data.amountSar),
              method: parsed.data.method as PaymentMethod,
              partyName: customer?.companyName || customer?.fullName || "-",
              description: cleanNotes
                ? `سند قبض (${parsed.data.paymentType}) للفاتورة ${invoice.code} — ${cleanNotes}`
                : `سند قبض (${parsed.data.paymentType}) للفاتورة ${invoice.code}`,
              referenceNo: resolvedRef,
              operationNo: methodMeta.operationNo,
              methodNote: methodMeta.methodNote,
              responsibleEmployeeName: methodMeta.responsibleEmployeeName,
              paymentNotes: cleanNotes,
              linkedEntityId: payId,
              issuedByUserId: req.auth!.userId,
              createdAt: now,
            };
            const pmtYear = new Date().getFullYear();
            const payment = {
              id: payId,
              code: `PMT-${pmtYear}-${paySeq}`,
              invoiceId: invoice.id,
              requestId: invoice.requestId,
              customerId: invoice.customerId,
              amountSar: roundSar(parsed.data.amountSar),
              paymentType: parsed.data.paymentType as PaymentType,
              method: parsed.data.method as PaymentMethod,
              referenceNo: resolvedRef,
              operationNo: methodMeta.operationNo,
              methodNote: methodMeta.methodNote,
              responsibleEmployeeName: methodMeta.responsibleEmployeeName,
              paymentNotes: cleanNotes,
              receiptVoucherId: vchId,
              isReversal: false,
              reversedPaymentId: null,
              recordedByUserId: req.auth!.userId,
              createdAt: now,
              updatedAt: now,
            };

            invoice.paidAmountSar = roundSar(invoice.paidAmountSar + payment.amountSar);
            invoice.status = roundSar(invoice.totalAmountSar - invoice.paidAmountSar) <= 0 ? "PAID" : "PARTIALLY_PAID";
            invoice.updatedAt = now;
            const resolvedTreasuryId = adjustTreasuryBalance(
              parsed.data.treasuryAccountId,
              payment.amountSar,
              parsed.data.method
            );
            (payment as { treasuryAccountId?: string | null }).treasuryAccountId = resolvedTreasuryId;
            store.vouchers.unshift(voucher);
            store.payments.unshift(payment);
            appendAutoJournalEntry({
              sourceType: "PAYMENT",
              sourceId: payment.id,
              description: `تحصيل دفعة ${payment.code} للفاتورة ${invoice.code}`,
              createdByUserId: req.auth!.userId,
              lines: [
                { accountCode: "1110", accountName: "الصندوق والبنوك (الخزينة)", debitSar: payment.amountSar, creditSar: 0 },
                { accountCode: "1120", accountName: "الذمم المدينة (العملاء)", debitSar: 0, creditSar: payment.amountSar },
              ],
            });

            let attachmentDocId: string | null = null;
            if (preparedAttachment) {
              const docId = crypto.randomUUID();
              attachmentDocId = docId;
              store.documents.unshift({
                id: docId,
                entityType: "FINANCE",
                entityId: `PAYMENT:${payId}`,
                docType: "PAYMENT_PROOF",
                fileName: preparedAttachment.fileName,
                mimeType: preparedAttachment.mimeType,
                sizeBytes: preparedAttachment.sizeBytes,
                contentBase64: preparedAttachment.contentBase64,
                uploadedByUserId: req.auth!.userId,
                createdAt: now,
              });
            }

            // Smart Notification with sound trigger to Office Owner & Manager
            const ownerManagers = getFinanceOwnerAndManagerIds(store);
            if (ownerManagers.length > 0) {
              const custLabel = customer?.companyName || customer?.fullName || "-";
              createNotification({
                userIds: ownerManagers,
                titleAr: `تم استلام دفعة جديدة (${voucher.code})`,
                titleEn: `New Payment Received (${voucher.code})`,
                bodyAr: `تم تسجيل دفعة بمبلغ ${payment.amountSar.toLocaleString("en-US")} ر.س من العميل ${custLabel} على الفاتورة ${invoice.code} (المرجع: ${payment.referenceNo}).`,
                bodyEn: `Recorded ${payment.amountSar.toLocaleString("en-US")} SAR from ${custLabel} for invoice ${invoice.code} (Ref: ${payment.referenceNo}).`,
                priority: "HIGH",
                category: "FINANCE_PAYMENT_RECEIVED",
                linkedSection: "finance",
                isSystemSmartAlert: true,
                sourceKey: `fin-pay-rcvd:${payment.id}`,
                actionTarget: { section: "finance", highlight: payment.code },
              });
            }

            recordFinanceAuditAndEntityLog({
              actionType: "FINANCE_PAYMENT_RECORDED",
              entityType: "payment",
              entityId: payment.id,
              entityCode: payment.code,
              amountSar: payment.amountSar,
              customerId: payment.customerId,
              requestId: payment.requestId,
              actorId: req.auth!.userId,
              actorName: req.auth!.user.fullName,
              beforeAfterSummary: `تسجيل دفعة (${voucher.code}) بقيمة ${payment.amountSar} ر.س للفاتورة ${invoice.code}`,
              notes: cleanNotes,
            });
            appendAuditLog({
              actorUserId: req.auth!.userId,
              action: "FINANCE_PAYMENT_RECORDED",
              entityName: "Payment",
              entityId: payment.id,
              ipAddress: getClientIp(req),
              newValues: {
                code: payment.code,
                amountSar: payment.amountSar,
                method: payment.method,
                referenceNo: payment.referenceNo,
                paymentNotes: cleanNotes,
                voucherCode: voucher.code,
                attachmentDocId,
              },
            });
            saveStore();
            return { payment, voucher, invoice, attachmentDocId };
          }),
      });
      res.status(201).json({ ...body, idempotencyReplayed: replayed });
    } catch (err) {
      next(err);
    }
  });

  // Compensating Reversal / Refund (Locked + Idempotent — RBAC finance:reversal:create)
  router.post("/finance/payments/:id/reverse", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["finance:reversal:create", "office:manage"]);
      const parsedReason = z.string().trim().min(4).max(500).safeParse(req.body?.reason);
      if (!parsedReason.success) {
        throw new ValidationError("يرجى توثيق سبب العكس أو الاسترداد (4 أحرف على الأقل)");
      }
      const reason = parsedReason.data;
      const store = getStore();
      const lookupOrig = store.payments.find((p) => p.id === req.params.id);
      if (!lookupOrig) throw new NotFoundError("الدفعة");

      const idemKey = req.headers["idempotency-key"]?.toString();
      const result = await runWithIdempotency({
        records: store.idempotencyRecords,
        key: idemKey,
        endpoint: `POST /api/finance/payments/${req.params.id}/reverse`,
        userId: req.auth!.userId,
        persist: saveStore,
        execute: async () =>
          withOrderedLocks([{ entity: "Finance", id: lookupOrig.invoiceId }], async () => {
            const orig = store.payments.find((p) => p.id === req.params.id);
            if (!orig) throw new NotFoundError("الدفعة");
            if (orig.isReversal) throw new ValidationError("لا يمكن عكس قيد عكسي");
            if (store.payments.some((p) => p.reversedPaymentId === orig.id)) {
              throw new ConcurrencyConflictError("تم عكس/استرداد هذه الدفعة مسبقاً");
            }

            const invoice = store.invoices.find((i) => i.id === orig.invoiceId);
            const customer = store.customers.find((c) => c.id === orig.customerId);
            const now = new Date().toISOString();
            const paySeq = await allocateNextCodeNumber("payment");
            const vchSeq = await allocateNextCodeNumber("voucher");
            const revId = crypto.randomUUID();
            const vchId = crypto.randomUUID();

            const revYear = new Date().getFullYear();
            const voucher = {
              id: vchId,
              code: `PAY-${revYear}-${vchSeq}`,
              type: "PAYMENT" as const,
              status: "APPROVED" as const,
              amountSar: orig.amountSar,
              method: orig.method,
              partyName: customer?.companyName || customer?.fullName || "-",
              description: `سند صرف استرداد/عكس للدفعة ${orig.code} — السبب: ${reason}`,
              referenceNo: `REV-${orig.referenceNo}`,
              linkedEntityId: revId,
              issuedByUserId: req.auth!.userId,
              createdAt: now,
            };
            const reversal = {
              id: revId,
              code: `PMT-${revYear}-${paySeq}`,
              invoiceId: orig.invoiceId,
              requestId: orig.requestId,
              customerId: orig.customerId,
              amountSar: orig.amountSar,
              paymentType: "REFUND" as const,
              method: orig.method,
              referenceNo: `REV-${orig.referenceNo}`,
              paymentNotes: reason,
              receiptVoucherId: vchId,
              isReversal: true,
              reversedPaymentId: orig.id,
              recordedByUserId: req.auth!.userId,
              createdAt: now,
              updatedAt: now,
            };

            if (invoice) {
              invoice.paidAmountSar = roundSar(Math.max(0, invoice.paidAmountSar - orig.amountSar));
              invoice.status =
                invoice.paidAmountSar <= 0
                  ? "ISSUED"
                  : roundSar(invoice.totalAmountSar - invoice.paidAmountSar) <= 0
                    ? "PAID"
                    : "PARTIALLY_PAID";
              invoice.updatedAt = now;
            }
            const reversedTreasuryId = adjustTreasuryBalance(orig.treasuryAccountId, -orig.amountSar, orig.method);
            (reversal as { treasuryAccountId?: string | null }).treasuryAccountId = reversedTreasuryId;
            store.vouchers.unshift(voucher);
            store.payments.unshift(reversal);
            appendAutoJournalEntry({
              sourceType: "REVERSAL",
              sourceId: reversal.id,
              description: `قيد عكسي / استرداد ${reversal.code} للدفعة ${orig.code}`,
              createdByUserId: req.auth!.userId,
              lines: [
                { accountCode: "1120", accountName: "الذمم المدينة (العملاء)", debitSar: orig.amountSar, creditSar: 0 },
                { accountCode: "1110", accountName: "الصندوق والبنوك (الخزينة)", debitSar: 0, creditSar: orig.amountSar },
              ],
            });

            // Urgent Smart Notification to Office Owner & Manager
            const ownerManagers = getFinanceOwnerAndManagerIds(store);
            if (ownerManagers.length > 0) {
              const custLabel = customer?.companyName || customer?.fullName || "-";
              createNotification({
                userIds: ownerManagers,
                titleAr: `إصدار قيد عكسي / استرداد (${reversal.code})`,
                titleEn: `Financial Reversal Issued (${reversal.code})`,
                bodyAr: `تم عكس الدفعة ${orig.code} بمبلغ ${orig.amountSar.toLocaleString("en-US")} ر.س للعميل ${custLabel} — السبب: ${reason}`,
                bodyEn: `Reversed payment ${orig.code} (${orig.amountSar.toLocaleString("en-US")} SAR) for ${custLabel} — Reason: ${reason}`,
                priority: "URGENT",
                category: "FINANCE_REVERSAL_ISSUED",
                linkedSection: "finance",
                isSystemSmartAlert: true,
                sourceKey: `fin-rev-issued:${reversal.id}`,
                actionTarget: { section: "finance", highlight: reversal.code },
              });
            }

            recordFinanceAuditAndEntityLog({
              actionType: "FINANCE_PAYMENT_REVERSED",
              entityType: "reversal",
              entityId: reversal.id,
              entityCode: reversal.code,
              amountSar: orig.amountSar,
              customerId: reversal.customerId,
              requestId: reversal.requestId,
              actorId: req.auth!.userId,
              actorName: req.auth!.user.fullName,
              beforeAfterSummary: `قيد عكسي واسترداد للدفعة ${orig.code} بقيمة ${orig.amountSar} ر.س (${voucher.code})`,
              notes: reason,
            });
            appendAuditLog({
              actorUserId: req.auth!.userId,
              action: "FINANCE_PAYMENT_REVERSED",
              entityName: "Payment",
              entityId: reversal.id,
              ipAddress: getClientIp(req),
              newValues: { reversedPaymentId: orig.id, reversedPaymentCode: orig.code, amountSar: orig.amountSar, reason },
            });
            saveStore();
            return { reversal, voucher };
          }),
      });

      res.status(result.replayed ? 200 : 201).json(result.body);
    } catch (err) {
      next(err);
    }
  });

  router.post("/finance/expenses", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["finance:expense:record", "requests:manage", "office:manage"]);
      const schema = z.object({
        requestId: z.string().nullable().optional(),
        customerId: z.string().nullable().optional(),
        chargeToClient: z.boolean().optional().default(false),
        candidateId: z.string().nullable().optional(),
        chargeToCandidate: z.boolean().optional().default(false),
        delegateUserId: z.string().nullable().optional(),
        procedureId: z.string().nullable().optional(),
        category: z.string().trim().min(2).max(120),
        description: z.string().trim().min(3).max(500),
        amountSar: z.number().finite().positive().max(10_000_000),
        method: z.enum(["CASH", "BANK_TRANSFER", "OTHER"]),
        treasuryAccountId: z.string().nullable().optional(),
        referenceNo: z.string().trim().max(120).optional(),
        methodNote: z.string().trim().max(500).nullable().optional(),
        responsibleEmployeeName: z.string().trim().max(160).nullable().optional(),
        proofFileName: z.string().trim().max(200).optional(),
        proofFileBase64: z.string().max(11_500_000).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات المصروف غير مكتملة أو غير صالحة");

      const methodMeta = resolveMethodTransactionFields({
        method: parsed.data.method,
        referenceNo: parsed.data.referenceNo,
        methodNote: parsed.data.methodNote,
        responsibleEmployeeName: parsed.data.responsibleEmployeeName,
        fallbackActorName: req.auth!.user.fullName,
      });

      const store = getStore();
      const settings = getFinanceSettings(store);
      const linkedRequest = parsed.data.requestId
        ? store.requests.find((r) => r.id === parsed.data.requestId)
        : undefined;
      if (parsed.data.requestId && !linkedRequest) {
        throw new NotFoundError("طلب الاستقدام المرتبط بالمصروف");
      }
      if (parsed.data.chargeToClient && parsed.data.chargeToCandidate) {
        throw new ValidationError("لا يمكن تحميل المصروف على العميل والمرشح في آنٍ واحد");
      }
      const resolvedCustomerId = parsed.data.chargeToClient
        ? linkedRequest?.customerId || parsed.data.customerId || null
        : parsed.data.customerId || null;
      if (parsed.data.chargeToClient && !resolvedCustomerId) {
        throw new ValidationError("لتحميل المصروف على حساب العميل يرجى ربطه بطلب استقدام أو اختيار العميل");
      }
      const resolvedCandidateId = parsed.data.chargeToCandidate ? parsed.data.candidateId || null : null;
      const linkedCandidate = resolvedCandidateId
        ? (store.candidates || []).find((c) => c.id === resolvedCandidateId)
        : undefined;
      if (parsed.data.chargeToCandidate && !linkedCandidate) {
        throw new ValidationError("لتحميل المصروف على ذمة المرشح يرجى اختيار المرشح أولاً");
      }

      const idemKey = req.headers["idempotency-key"]?.toString();
      const result = await runWithIdempotency({
        records: store.idempotencyRecords,
        key: idemKey,
        endpoint: "POST /api/finance/expenses",
        userId: req.auth!.userId,
        persist: saveStore,
        execute: async () =>
          withOrderedLocks(
            [{ entity: "Finance", id: parsed.data.requestId || "OFFICE_EXPENSES" }],
            async () => {
              // Strict Duplicate Bank Transfer Reference Guard
              if (parsed.data.method === "BANK_TRANSFER") {
                const dup = findDuplicateBankReference(store, methodMeta.resolvedReferenceNo);
                if (dup) {
                  throw new ConcurrencyConflictError(
                    `رقم الحوالة المرجعي (${methodMeta.resolvedReferenceNo}) مستخدم مسبقاً في السجل المالي (${dup.code}) — لا يسمح بتكرار المرجع البنكي`
                  );
                }
              }

              let preparedAttachment: { fileName: string; mimeType: string; contentBase64: string; sizeBytes: number } | null = null;
              if (parsed.data.proofFileName && parsed.data.proofFileBase64) {
                if (!settings.features.receiptAttachmentsEnabled) {
                  throw new AuthorizationError("ميزة مرفقات إثباتات التحويل والفواتير معطلة من إعدادات الإدارة");
                }
                const safeMime = resolveSafeMimeType(parsed.data.proofFileName);
                if (!safeMime) {
                  throw new ValidationError("نوع المرفق غير مدعوم — يُسمح فقط بملفات PDF و PNG و JPG و WEBP");
                }
                const cleanBase64 = parsed.data.proofFileBase64.replace(/^data:[^;]+;base64,/, "");
                const sizeBytes = Buffer.byteLength(cleanBase64, "base64");
                if (sizeBytes > 8 * 1024 * 1024) {
                  throw new ValidationError("حجم المرفق يتجاوز الحد الأقصى المسموح (8 ميجابايت)");
                }
                preparedAttachment = {
                  fileName: parsed.data.proofFileName,
                  mimeType: safeMime,
                  contentBase64: cleanBase64,
                  sizeBytes,
                };
              }

              const now = new Date().toISOString();
              const expSeq = await allocateNextCodeNumber("expense");
              const vchSeq = await allocateNextCodeNumber("voucher");
              const expId = crypto.randomUUID();
              const vchId = crypto.randomUUID();

              const canAutoApprove =
                req.auth!.isOwner || hasAnyPermission(req.auth!, ["finance:expense:approve", "office:manage"]);
              const expAmount = roundSar(parsed.data.amountSar);
              const targetTreasury = resolveTreasuryAccount(parsed.data.treasuryAccountId, parsed.data.method);
              if (canAutoApprove && targetTreasury) {
                targetTreasury.currentBalanceSar = roundSar(targetTreasury.currentBalanceSar - expAmount);
              }
              const voucher = {
                id: vchId,
                code: `PAY-2026-${vchSeq}`,
                type: "PAYMENT" as const,
                status: canAutoApprove ? ("APPROVED" as const) : ("ISSUED" as const),
                amountSar: expAmount,
                method: parsed.data.method as PaymentMethod,
                partyName: parsed.data.category,
                description: parsed.data.description,
                referenceNo: methodMeta.resolvedReferenceNo,
                operationNo: methodMeta.operationNo,
                methodNote: methodMeta.methodNote,
                responsibleEmployeeName: methodMeta.responsibleEmployeeName,
                linkedEntityId: expId,
                issuedByUserId: req.auth!.userId,
                createdAt: now,
              };
              const expense = {
                id: expId,
                code: `EXP-2026-${expSeq}`,
                requestId: parsed.data.requestId || null,
                customerId: resolvedCustomerId,
                chargeToClient: Boolean(parsed.data.chargeToClient),
                candidateId: resolvedCandidateId,
                chargeToCandidate: Boolean(parsed.data.chargeToCandidate),
                delegateUserId: parsed.data.delegateUserId || null,
                procedureId: parsed.data.procedureId || null,
                category: parsed.data.category,
                description: parsed.data.description,
                amountSar: expAmount,
                method: parsed.data.method as PaymentMethod,
                referenceNo: methodMeta.resolvedReferenceNo,
                operationNo: methodMeta.operationNo,
                methodNote: methodMeta.methodNote,
                responsibleEmployeeName: methodMeta.responsibleEmployeeName,
                paymentVoucherId: vchId,
                treasuryAccountId: targetTreasury?.id || null,
                approvalStatus: canAutoApprove ? ("APPROVED" as const) : ("PENDING_APPROVAL" as const),
                approvedByUserId: canAutoApprove ? req.auth!.userId : null,
                approvedByName: canAutoApprove ? req.auth!.user.fullName : null,
                approvedAt: canAutoApprove ? now : null,
                rejectionReason: null,
                isReversal: false,
                recordedByUserId: req.auth!.userId,
                createdAt: now,
                updatedAt: now,
              };
              store.vouchers.unshift(voucher);
              store.expenses.unshift(expense);
              if (canAutoApprove) {
                appendAutoJournalEntry({
                  sourceType: "EXPENSE",
                  sourceId: expense.id,
                  description: `اعتماد وصرف مصروف ${expense.code} (${expense.category})`,
                  createdByUserId: req.auth!.userId,
                  lines: [
                    { accountCode: "5100", accountName: "المصروفات التشغيلية", debitSar: expAmount, creditSar: 0 },
                    { accountCode: "1110", accountName: "الصندوق والبنوك (الخزينة)", debitSar: 0, creditSar: expAmount },
                  ],
                });
              }

              let attachmentDocId: string | null = null;
              if (preparedAttachment) {
                const docId = crypto.randomUUID();
                attachmentDocId = docId;
                store.documents.unshift({
                  id: docId,
                  entityType: "FINANCE",
                  entityId: `EXPENSE:${expId}`,
                  docType: "PAYMENT_PROOF",
                  fileName: preparedAttachment.fileName,
                  mimeType: preparedAttachment.mimeType,
                  sizeBytes: preparedAttachment.sizeBytes,
                  contentBase64: preparedAttachment.contentBase64,
                  uploadedByUserId: req.auth!.userId,
                  createdAt: now,
                });
              }

              recordFinanceAuditAndEntityLog({
                actionType: "FINANCE_EXPENSE_RECORDED",
                entityType: "expense",
                entityId: expense.id,
                entityCode: expense.code,
                amountSar: expense.amountSar,
                customerId: expense.chargeToClient ? expense.customerId : null,
                delegateUserId: expense.delegateUserId,
                requestId: expense.requestId,
                actorId: req.auth!.userId,
                actorName: req.auth!.user.fullName,
                beforeAfterSummary: `تسجيل مصروف تشغيلي (${expense.category}) بقيمة ${expense.amountSar} ر.س (${voucher.code} · عملية ${methodMeta.operationNo})${methodMeta.responsibleEmployeeName ? ` — المسؤول: ${methodMeta.responsibleEmployeeName}` : ""}${expense.chargeToClient ? " — محمّل على ذمة العميل" : expense.chargeToCandidate && linkedCandidate ? ` — محمّل على ذمة المرشح (${linkedCandidate.fullName})` : ""}`,
                notes: methodMeta.methodNote ? `${expense.description} | توضيح: ${methodMeta.methodNote}` : expense.description,
              });
              if (expense.chargeToCandidate && linkedCandidate) {
                recordEntityActivity({
                  entityType: "candidate",
                  entityId: linkedCandidate.id,
                  actionType: "FINANCE_CANDIDATE_EXPENSE_CHARGED",
                  summaryAr: `تحميل مصروف / سلفة (${expense.code}) بمبلغ ${expense.amountSar.toLocaleString("en-US")} ر.س`,
                  notes: `${expense.category} — ${expense.description}`,
                  actorId: req.auth!.userId,
                  actorName: req.auth!.user.fullName,
                });
              }
              appendAuditLog({
                actorUserId: req.auth!.userId,
                action: "FINANCE_EXPENSE_RECORDED",
                entityName: "Expense",
                entityId: expense.id,
                ipAddress: getClientIp(req),
                newValues: {
                  code: expense.code,
                  amountSar: expense.amountSar,
                  category: expense.category,
                  requestId: expense.requestId,
                  delegateUserId: expense.delegateUserId,
                  attachmentDocId,
                },
              });
              saveStore();
              return { expense, voucher, attachmentDocId };
            }
          ),
      });

      res.status(result.replayed ? 200 : 201).json(result.body);
    } catch (err) {
      next(err);
    }
  });

  // Non-Ledger Metadata Edit ONLY (Strictly locks posted monetary amounts, voucher codes, and reversals!)
  router.patch("/finance/metadata/:entityType/:id", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["finance:metadata:edit", "office:manage"]);
      const forbiddenLedgerKeys = [
        "amountSar",
        "totalAmountSar",
        "paidAmountSar",
        "baseAmountSar",
        "exemptGovFeesSar",
        "vatAmountSar",
        "vatRate",
        "code",
        "status",
        "isReversal",
        "referenceNo",
        "method",
      ];
      for (const k of forbiddenLedgerKeys) {
        if (req.body && Object.prototype.hasOwnProperty.call(req.body, k)) {
          throw new ValidationError(
            "لا يسمح بتعديل المبالغ المالية أو أرقام السندات أو حالة الترحيل — استخدم القيد العكسي للتصحيح المحاسبي"
          );
        }
      }

      const entityType = String(req.params.entityType || "").toUpperCase();
      const store = getStore();
      const now = new Date().toISOString();

      if (entityType === "INVOICE") {
        const schema = z.object({
          notes: z.string().trim().max(1000).nullable().optional(),
          dueDate: z.string().trim().min(8).max(40).optional(),
          clientTaxNumber: z.string().trim().max(40).nullable().optional(),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) throw new ValidationError("بيانات التعديل الوصفي غير صالحة");
        const inv = store.invoices.find((i) => i.id === req.params.id);
        if (!inv) throw new NotFoundError("الفاتورة");
        const oldValues = { notes: inv.notes, dueDate: inv.dueDate, clientTaxNumber: inv.clientTaxNumber || null };

        if (parsed.data.dueDate !== undefined) {
          if (inv.status === "PAID" || inv.status === "VOIDED") {
            throw new ValidationError("لا يمكن تعديل تاريخ الاستحقاق لفاتورة مسددة بالكامل أو ملغاة");
          }
          const ts = Date.parse(parsed.data.dueDate);
          if (!Number.isFinite(ts)) throw new ValidationError("تاريخ الاستحقاق غير صالح");
          inv.dueDate = new Date(ts).toISOString();
        }
        if (parsed.data.notes !== undefined) inv.notes = parsed.data.notes || null;
        if (parsed.data.clientTaxNumber !== undefined) {
          inv.clientTaxNumber = parsed.data.clientTaxNumber || null;
          const cust = store.customers.find((c) => c.id === inv.customerId);
          if (cust && parsed.data.clientTaxNumber) cust.taxNumber = parsed.data.clientTaxNumber;
        }
        inv.updatedAt = now;

        appendAuditLog({
          actorUserId: req.auth!.userId,
          action: "FINANCE_METADATA_EDITED",
          entityName: "Invoice",
          entityId: inv.id,
          ipAddress: getClientIp(req),
          oldValues,
          newValues: { notes: inv.notes, dueDate: inv.dueDate, clientTaxNumber: inv.clientTaxNumber || null },
        });
        saveStore();
        return res.json({ invoice: inv });
      }

      if (entityType === "QUOTE") {
        const schema = z.object({
          notes: z.string().trim().max(1000).nullable().optional(),
          validUntil: z.string().trim().min(8).max(40).optional(),
          clientTaxNumber: z.string().trim().max(40).nullable().optional(),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) throw new ValidationError("بيانات التعديل الوصفي غير صالحة");
        const q = store.quotes.find((x) => x.id === req.params.id);
        if (!q) throw new NotFoundError("عرض السعر");
        const oldValues = { notes: q.notes, validUntil: q.validUntil, clientTaxNumber: q.clientTaxNumber || null };

        if (parsed.data.validUntil !== undefined) {
          const ts = Date.parse(parsed.data.validUntil);
          if (!Number.isFinite(ts)) throw new ValidationError("تاريخ صلاحية العرض غير صالح");
          q.validUntil = new Date(ts).toISOString();
        }
        if (parsed.data.notes !== undefined) q.notes = parsed.data.notes || null;
        if (parsed.data.clientTaxNumber !== undefined) q.clientTaxNumber = parsed.data.clientTaxNumber || null;
        q.updatedAt = now;

        appendAuditLog({
          actorUserId: req.auth!.userId,
          action: "FINANCE_METADATA_EDITED",
          entityName: "Quote",
          entityId: q.id,
          ipAddress: getClientIp(req),
          oldValues,
          newValues: { notes: q.notes, validUntil: q.validUntil, clientTaxNumber: q.clientTaxNumber || null },
        });
        saveStore();
        return res.json({ quote: q });
      }

      if (entityType === "PAYMENT") {
        const schema = z.object({
          paymentNotes: z.string().trim().max(500).nullable().optional(),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) throw new ValidationError("بيانات التعديل الوصفي غير صالحة");
        const pay = store.payments.find((p) => p.id === req.params.id);
        if (!pay) throw new NotFoundError("الدفعة");
        const oldValues = { paymentNotes: pay.paymentNotes || null };
        pay.paymentNotes = parsed.data.paymentNotes || null;
        pay.updatedAt = now;
        const linkedVch = store.vouchers.find((v) => v.id === pay.receiptVoucherId);
        if (linkedVch) linkedVch.paymentNotes = pay.paymentNotes;

        appendAuditLog({
          actorUserId: req.auth!.userId,
          action: "FINANCE_METADATA_EDITED",
          entityName: "Payment",
          entityId: pay.id,
          ipAddress: getClientIp(req),
          oldValues,
          newValues: { paymentNotes: pay.paymentNotes },
        });
        saveStore();
        return res.json({ payment: pay });
      }

      if (entityType === "EXPENSE") {
        const schema = z.object({
          category: z.string().trim().min(2).max(120).optional(),
          description: z.string().trim().min(3).max(500).optional(),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) throw new ValidationError("بيانات التعديل الوصفي غير صالحة");
        const exp = store.expenses.find((e) => e.id === req.params.id);
        if (!exp) throw new NotFoundError("المصروف");
        const oldValues = { category: exp.category, description: exp.description };
        if (parsed.data.category !== undefined) exp.category = parsed.data.category;
        if (parsed.data.description !== undefined) exp.description = parsed.data.description;
        exp.updatedAt = now;
        const linkedVch = store.vouchers.find((v) => v.id === exp.paymentVoucherId);
        if (linkedVch) {
          linkedVch.partyName = exp.category;
          linkedVch.description = exp.description;
        }

        appendAuditLog({
          actorUserId: req.auth!.userId,
          action: "FINANCE_METADATA_EDITED",
          entityName: "Expense",
          entityId: exp.id,
          ipAddress: getClientIp(req),
          oldValues,
          newValues: { category: exp.category, description: exp.description },
        });
        saveStore();
        return res.json({ expense: exp });
      }

      throw new ValidationError("نوع السجل المالي غير مدعوم للتعديل الوصفي");
    } catch (err) {
      next(err);
    }
  });

  // Finance Proof Attachments Manager (Upload / Replace / Delete)
  router.post("/finance/attachments", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["finance:attachments:manage", "finance:payment:record", "finance:expense:record", "office:manage"]);
      const store = getStore();
      const settings = getFinanceSettings(store);
      if (!settings.features.receiptAttachmentsEnabled) {
        throw new AuthorizationError("ميزة مرفقات إثباتات التحويل والفواتير معطلة من إعدادات الإدارة");
      }
      const schema = z.object({
        targetType: z.enum(["PAYMENT", "EXPENSE", "INVOICE", "QUOTE"]),
        targetId: z.string().min(1),
        fileName: z.string().trim().min(3).max(200),
        contentBase64: z.string().min(10).max(11_500_000),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات المرفق المالي غير مكتملة");

      // Verify target record exists
      const exists =
        (parsed.data.targetType === "PAYMENT" && store.payments.some((p) => p.id === parsed.data.targetId)) ||
        (parsed.data.targetType === "EXPENSE" && store.expenses.some((e) => e.id === parsed.data.targetId)) ||
        (parsed.data.targetType === "INVOICE" && store.invoices.some((i) => i.id === parsed.data.targetId)) ||
        (parsed.data.targetType === "QUOTE" && store.quotes.some((q) => q.id === parsed.data.targetId));
      if (!exists) throw new NotFoundError("السجل المالي المرتبط بالمرفق");

      const safeMime = resolveSafeMimeType(parsed.data.fileName);
      if (!safeMime) {
        throw new ValidationError("نوع الملف غير مدعوم — يُسمح فقط بملفات PDF و PNG و JPG و WEBP");
      }
      const cleanBase64 = parsed.data.contentBase64.replace(/^data:[^;]+;base64,/, "");
      const sizeBytes = Buffer.byteLength(cleanBase64, "base64");
      if (sizeBytes > 8 * 1024 * 1024) {
        throw new ValidationError("حجم الملف يتجاوز الحد الأقصى المسموح (8 ميجابايت)");
      }

      const entityKey = `${parsed.data.targetType}:${parsed.data.targetId}`;
      const doc = {
        id: crypto.randomUUID(),
        entityType: "FINANCE" as const,
        entityId: entityKey,
        docType: "PAYMENT_PROOF" as const,
        fileName: parsed.data.fileName,
        mimeType: safeMime,
        sizeBytes,
        contentBase64: cleanBase64,
        uploadedByUserId: req.auth!.userId,
        createdAt: new Date().toISOString(),
      };
      store.documents.unshift(doc);
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "FINANCE_ATTACHMENT_UPLOADED",
        entityName: "FINANCE",
        entityId: doc.id,
        ipAddress: getClientIp(req),
        newValues: { entityKey, fileName: doc.fileName, sizeBytes: doc.sizeBytes },
      });
      saveStore();
      res.status(201).json({
        document: {
          id: doc.id,
          entityId: doc.entityId,
          docType: doc.docType,
          fileName: doc.fileName,
          mimeType: doc.mimeType,
          sizeBytes: doc.sizeBytes,
          createdAt: doc.createdAt,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/finance/attachments/:docId", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["finance:attachments:manage", "office:manage"]);
      const schema = z.object({
        fileName: z.string().trim().min(3).max(200),
        contentBase64: z.string().min(10).max(11_500_000),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات استبدال المرفق غير مكتملة");

      const store = getStore();
      const doc = store.documents.find((d) => d.id === req.params.docId && d.entityType === "FINANCE");
      if (!doc) throw new NotFoundError("المرفق المالي");

      const safeMime = resolveSafeMimeType(parsed.data.fileName);
      if (!safeMime) {
        throw new ValidationError("نوع الملف غير مدعوم — يُسمح فقط بملفات PDF و PNG و JPG و WEBP");
      }
      const cleanBase64 = parsed.data.contentBase64.replace(/^data:[^;]+;base64,/, "");
      const sizeBytes = Buffer.byteLength(cleanBase64, "base64");
      if (sizeBytes > 8 * 1024 * 1024) {
        throw new ValidationError("حجم الملف يتجاوز الحد الأقصى المسموح (8 ميجابايت)");
      }

      const oldFileName = doc.fileName;
      doc.fileName = parsed.data.fileName;
      doc.mimeType = safeMime;
      doc.sizeBytes = sizeBytes;
      doc.contentBase64 = cleanBase64;
      doc.uploadedByUserId = req.auth!.userId;

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "FINANCE_ATTACHMENT_REPLACED",
        entityName: "FINANCE",
        entityId: doc.id,
        ipAddress: getClientIp(req),
        oldValues: { fileName: oldFileName },
        newValues: { fileName: doc.fileName, sizeBytes },
      });
      saveStore();
      res.json({
        document: {
          id: doc.id,
          entityId: doc.entityId,
          docType: doc.docType,
          fileName: doc.fileName,
          mimeType: doc.mimeType,
          sizeBytes: doc.sizeBytes,
          createdAt: doc.createdAt,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/finance/attachments/:docId", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["finance:attachments:manage", "office:manage"]);
      const store = getStore();
      const idx = store.documents.findIndex((d) => d.id === req.params.docId && d.entityType === "FINANCE");
      if (idx === -1) throw new NotFoundError("المرفق المالي");
      const [removed] = store.documents.splice(idx, 1);
      const deletionReason = readOptionalDeleteReason(req);
      const binItem = moveToRecycleBin(store, {
        entityType: "DOCUMENT",
        entityId: removed.id,
        displayTitle: removed.fileName,
        displaySubtitle: `مرفق مالي · ${removed.entityId}`,
        deletionReason: deletionReason || "حذف مرفق إثبات مالي",
        deletedByUserId: req.auth!.userId,
        deletedByName: req.auth!.user.fullName,
        payload: removed as unknown as Record<string, unknown>,
      });

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "FINANCE_ATTACHMENT_SOFT_DELETED",
        entityName: "FINANCE",
        entityId: removed.id,
        ipAddress: getClientIp(req),
        oldValues: { entityId: removed.entityId, fileName: removed.fileName },
      });
      saveStore();
      res.json({ deletedId: removed.id, recycleBinItem: binItem });
    } catch (err) {
      next(err);
    }
  });

  // Safe Soft-Delete for Quotes (unconverted) & Unsettled Draft/Voided Invoices (preserves posted payment ledger integrity!)
  router.delete("/finance/quotes/:id", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["finance:invoice:delete", "office:manage"]);
      const store = getStore();
      const idx = store.quotes.findIndex((q) => q.id === req.params.id);
      if (idx === -1) throw new NotFoundError("عرض السعر");
      const target = store.quotes[idx];
      const cust = store.customers.find((c) => c.id === target.customerId);
      const linkedReq = store.requests.find((r) => r.id === target.requestId);
      if (cust?.code === "CUS-2026-005" || linkedReq?.code === "REQ-2026-090") {
        throw new ValidationError("سجل محمي: لا يمكن حذف سجل مرتبط بـ CUS-2026-005 أو REQ-2026-090");
      }
      if (target.convertedInvoiceId) {
        throw new ValidationError("لا يمكن حذف عرض سعر محوّل إلى فاتورة — تم قفل السجل لأغراض المراجعة المالية");
      }
      store.quotes.splice(idx, 1);
      const deletionReason = readOptionalDeleteReason(req);
      const binItem = moveToRecycleBin(store, {
        entityType: "FINANCE_QUOTE",
        entityId: target.id,
        displayTitle: `${target.code} — ${cust ? cust.companyName || cust.fullName : "عميل"}`,
        displaySubtitle: `عرض سعر مالي · ${target.amountSar} ر.س`,
        deletionReason: deletionReason || "نقل عرض السعر إلى سلة المهملات",
        deletedByUserId: req.auth!.userId,
        deletedByName: req.auth!.user.fullName,
        payload: target as unknown as Record<string, unknown>,
      });
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "FINANCE_QUOTE_SOFT_DELETED",
        entityName: "Quote",
        entityId: target.id,
        ipAddress: getClientIp(req),
        oldValues: { code: target.code, amountSar: target.amountSar },
      });
      saveStore();
      res.json({ success: true, recycleBinItem: binItem });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/finance/invoices/:id", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["finance:invoice:delete", "office:manage"]);
      const store = getStore();
      const idx = store.invoices.findIndex((i) => i.id === req.params.id);
      if (idx === -1) throw new NotFoundError("الفاتورة");
      const target = store.invoices[idx];
      const cust = store.customers.find((c) => c.id === target.customerId);
      const linkedReq = store.requests.find((r) => r.id === target.requestId);
      if (cust?.code === "CUS-2026-005" || linkedReq?.code === "REQ-2026-090") {
        throw new ValidationError("سجل محمي: لا يمكن حذف سجل مرتبط بـ CUS-2026-005 أو REQ-2026-090");
      }
      const hasLinkedPayments = store.payments.some((p) => p.invoiceId === target.id);
      if (hasLinkedPayments || target.paidAmountSar > 0 || target.status === "PAID" || target.status === "PARTIALLY_PAID" || target.status === "REFUNDED") {
        throw new ValidationError(
          "لا يمكن حذف فاتورة مرتبطة بدفعات مرحلة أو سندات قبض — استخدم القيد العكسي فقط حفاظاً على نزاهة دفتر الأستاذ"
        );
      }
      store.invoices.splice(idx, 1);
      if (target.quoteId) {
        const linkedQuote = store.quotes.find((q) => q.id === target.quoteId);
        if (linkedQuote && linkedQuote.convertedInvoiceId === target.id) {
          linkedQuote.convertedInvoiceId = null;
        }
      }
      const deletionReason = readOptionalDeleteReason(req);
      const binItem = moveToRecycleBin(store, {
        entityType: "FINANCE_INVOICE",
        entityId: target.id,
        displayTitle: `${target.code} — ${cust ? cust.companyName || cust.fullName : "عميل"}`,
        displaySubtitle: `فاتورة مالية (${target.status}) · ${target.totalAmountSar} ر.س`,
        deletionReason: deletionReason || "نقل فاتورة غير مسددة إلى سلة المهملات",
        deletedByUserId: req.auth!.userId,
        deletedByName: req.auth!.user.fullName,
        payload: target as unknown as Record<string, unknown>,
      });
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "FINANCE_INVOICE_SOFT_DELETED",
        entityName: "Invoice",
        entityId: target.id,
        ipAddress: getClientIp(req),
        oldValues: { code: target.code, totalAmountSar: target.totalAmountSar, status: target.status },
      });
      saveStore();
      res.json({ success: true, recycleBinItem: binItem });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // Detailed Financial Activity Log (GET /api/finance/audit-log)
  // -------------------------------------------------------------------------
  router.get("/finance/audit-log", requireAuth, (req, res, next) => {
    try {
      const auth = req.auth!;
      if (!auth.isOwner && !hasAnyPermission(auth, ["finance:audit_log:view", "office:manage"])) {
        throw new AuthorizationError("عرض سجل الحركة المالية التفصيلي مقصور على المصرح لهم فقط");
      }
      const store = getStore();
      const masking = getEffectiveFieldMasking(auth);
      const maskedMoney = !auth.isOwner && Boolean(masking.hideFinancialAmounts);
      const actionType = String(req.query.actionType || "").trim();
      const actorId = String(req.query.actorId || "").trim();
      const partyId = String(req.query.partyId || "").trim();
      const from = String(req.query.from || "").trim();
      const to = String(req.query.to || "").trim();
      const q = String(req.query.q || "").trim().toLowerCase();

      let logs = store.financeAuditLogs || [];
      if (actionType) logs = logs.filter((l) => l.actionType === actionType);
      if (actorId) logs = logs.filter((l) => l.actorId === actorId);
      if (partyId) logs = logs.filter((l) => l.customerId === partyId || l.delegateUserId === partyId);
      if (from) logs = logs.filter((l) => l.createdAt.slice(0, 10) >= from);
      if (to) logs = logs.filter((l) => l.createdAt.slice(0, 10) <= to);
      if (q) {
        logs = logs.filter(
          (l) =>
            l.entityCode.toLowerCase().includes(q) ||
            l.beforeAfterSummary.toLowerCase().includes(q) ||
            l.actorName.toLowerCase().includes(q) ||
            (l.notes || "").toLowerCase().includes(q)
        );
      }

      const custMap = new Map(store.customers.map((c) => [c.id, c.companyName || c.fullName]));
      const userMap = new Map(store.users.map((u) => [u.id, u.fullName]));

      res.json({
        logs: logs.slice(0, 300).map((l) => ({
          ...l,
          amountSar: maskedMoney ? 0 : l.amountSar,
          customerName: l.customerId ? custMap.get(l.customerId) || null : null,
          delegateName: l.delegateUserId ? userMap.get(l.delegateUserId) || null : null,
        })),
        actors: Array.from(new Map(logs.map((l) => [l.actorId, { id: l.actorId, name: l.actorName }])).values()),
        customers: store.customers.map((c) => ({ id: c.id, name: c.companyName || c.fullName })),
        delegates: store.users
          .filter((u) => u.status === "ACTIVE" && !u.deletedAt)
          .map((u) => ({ id: u.id, name: u.fullName })),
      });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // Customer & Delegate Account Statement (GET /api/finance/statement)
  // -------------------------------------------------------------------------
  router.get("/finance/statement", requireAuth, (req, res, next) => {
    try {
      const auth = req.auth!;
      if (!auth.isOwner && !hasAnyPermission(auth, ["finance:statement:view", "office:manage"])) {
        throw new AuthorizationError("عرض كشف الحساب التفصيلي مقصور على المصرح لهم فقط");
      }
      const masking = getEffectiveFieldMasking(auth);
      if (!auth.isOwner && masking.hideFinancialAmounts) {
        throw new AuthorizationError("كشف الحساب محجوب عند تفعيل إخفاء المبالغ المالية");
      }

      const partyType = String(req.query.partyType || "customer") as "customer" | "delegate" | "candidate";
      const partyId = String(req.query.partyId || "").trim();
      const from = String(req.query.from || "").trim();
      const to = String(req.query.to || "").trim();
      if (!partyId) {
        throw new ValidationError("يرجى اختيار العميل أو المندوب أو المرشح لعرض كشف الحساب");
      }

      const store = getStore();
      type RawEntry = {
        id: string;
        date: string;
        code: string;
        description: string;
        debit: number;
        credit: number;
        kind: string;
      };
      const entries: RawEntry[] = [];
      let partyName = "-";

      if (partyType === "customer") {
        const cust = store.customers.find((c) => c.id === partyId);
        if (!cust) throw new NotFoundError("العميل");
        partyName = cust.companyName || cust.fullName;

        for (const inv of store.invoices) {
          if (inv.customerId !== partyId || inv.status === "VOIDED") continue;
          entries.push({
            id: inv.id,
            date: inv.createdAt,
            code: inv.code,
            description: `فاتورة مبيعات/خدمات${inv.notes ? ` — ${inv.notes}` : ""}`,
            debit: roundSar(inv.totalAmountSar),
            credit: 0,
            kind: "INVOICE",
          });
        }
        for (const pmt of store.payments) {
          if (pmt.customerId !== partyId) continue;
          entries.push({
            id: pmt.id,
            date: pmt.createdAt,
            code: pmt.code,
            description: pmt.isReversal
              ? `قيد عكسي / استرداد دفعة (${pmt.referenceNo})`
              : `دفعة مستلمة (${pmt.method} · ${pmt.referenceNo})`,
            debit: pmt.isReversal ? roundSar(pmt.amountSar) : 0,
            credit: pmt.isReversal ? 0 : roundSar(pmt.amountSar),
            kind: pmt.isReversal ? "REVERSAL" : "PAYMENT",
          });
        }
        for (const exp of store.expenses) {
          if (exp.customerId !== partyId || !exp.chargeToClient) continue;
          if (exp.approvalStatus === "PENDING_APPROVAL" || exp.approvalStatus === "REJECTED") continue;
          entries.push({
            id: exp.id,
            date: exp.createdAt,
            code: exp.code,
            description: `مصروف محمّل على العميل (${exp.category}) — ${exp.description}`,
            debit: exp.isReversal ? 0 : roundSar(exp.amountSar),
            credit: exp.isReversal ? roundSar(exp.amountSar) : 0,
            kind: "BILLABLE_EXPENSE",
          });
        }
      } else if (partyType === "candidate") {
        const cand = (store.candidates || []).find((c) => c.id === partyId);
        if (!cand) throw new NotFoundError("المرشح");
        partyName = `${cand.fullName} (${cand.code})`;

        for (const exp of store.expenses) {
          if (exp.candidateId !== partyId || !exp.chargeToCandidate) continue;
          if (exp.approvalStatus === "PENDING_APPROVAL" || exp.approvalStatus === "REJECTED") continue;
          entries.push({
            id: exp.id,
            date: exp.createdAt,
            code: exp.code,
            description: `مصروف / سلفة على المرشح (${exp.category}) — ${exp.description}`,
            debit: exp.isReversal ? 0 : roundSar(exp.amountSar),
            credit: exp.isReversal ? roundSar(exp.amountSar) : 0,
            kind: exp.isReversal ? "REVERSAL" : "CANDIDATE_EXPENSE",
          });
        }
        for (const rep of store.candidateRepayments || []) {
          if (rep.candidateId !== partyId) continue;
          entries.push({
            id: rep.id,
            date: rep.createdAt,
            code: rep.voucherCode || rep.code,
            description: `سداد من المرشح (${rep.method} · ${rep.referenceNo})${rep.notes ? ` — ${rep.notes}` : ""}`,
            debit: 0,
            credit: roundSar(rep.amountSar),
            kind: "CANDIDATE_REPAYMENT",
          });
        }
      } else {
        const del = store.users.find((u) => u.id === partyId);
        if (!del) throw new NotFoundError("المندوب");
        partyName = del.fullName;

        for (const exp of store.expenses) {
          if (exp.delegateUserId !== partyId) continue;
          entries.push({
            id: exp.id,
            date: exp.createdAt,
            code: exp.code,
            description: `${exp.category} — ${exp.description}`,
            debit: exp.isReversal ? 0 : roundSar(exp.amountSar),
            credit: exp.isReversal ? roundSar(exp.amountSar) : 0,
            kind: exp.isReversal ? "REVERSAL" : "EXPENSE",
          });
        }
      }

      entries.sort((a, b) => a.date.localeCompare(b.date));

      let openingBalance = 0;
      const inRange: RawEntry[] = [];
      for (const e of entries) {
        const day = e.date.slice(0, 10);
        if (from && day < from) {
          openingBalance = roundSar(openingBalance + e.debit - e.credit);
        } else if (!to || day <= to) {
          inRange.push(e);
        }
      }

      let running = openingBalance;
      const rows = inRange.map((e) => {
        running = roundSar(running + e.debit - e.credit);
        return {
          ...e,
          runningBalance: running,
        };
      });

      res.json({
        partyType,
        partyId,
        partyName,
        from: from || null,
        to: to || null,
        openingBalance,
        closingBalance: running,
        totalDebit: roundSar(rows.reduce((s, r) => s + r.debit, 0)),
        totalCredit: roundSar(rows.reduce((s, r) => s + r.credit, 0)),
        rows,
      });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // Delegated Expense Approval / Rejection (finance:expense:approve)
  // -------------------------------------------------------------------------
  router.post("/finance/expenses/:id/approve", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["finance:expense:approve", "office:manage"]);
      const store = getStore();
      const exp = store.expenses.find((e) => e.id === req.params.id);
      if (!exp) throw new NotFoundError("المصروف");
      if (exp.approvalStatus === "APPROVED") {
        throw new ValidationError("المصروف معتمد بالفعل");
      }
      if (exp.approvalStatus === "REJECTED") {
        throw new ValidationError("لا يمكن اعتماد مصروف مرفوض");
      }
      const now = new Date().toISOString();
      exp.approvalStatus = "APPROVED";
      exp.approvedByUserId = req.auth!.userId;
      exp.approvedByName = req.auth!.user.fullName;
      exp.approvedAt = now;
      exp.updatedAt = now;

      const voucher = store.vouchers.find((v) => v.id === exp.paymentVoucherId);
      if (voucher) voucher.status = "APPROVED";

      const resolvedTreasuryId = adjustTreasuryBalance(exp.treasuryAccountId, -exp.amountSar, exp.method);
      exp.treasuryAccountId = resolvedTreasuryId;

      appendAutoJournalEntry({
        sourceType: "EXPENSE",
        sourceId: exp.id,
        description: `اعتماد وصرف مصروف ${exp.code} (${exp.category})`,
        createdByUserId: req.auth!.userId,
        lines: [
          { accountCode: "5100", accountName: "المصروفات التشغيلية", debitSar: exp.amountSar, creditSar: 0 },
          { accountCode: "1110", accountName: "الصندوق والبنوك (الخزينة)", debitSar: 0, creditSar: exp.amountSar },
        ],
      });

      recordFinanceAuditAndEntityLog({
        actionType: "FINANCE_EXPENSE_APPROVED",
        entityType: "expense",
        entityId: exp.id,
        entityCode: exp.code,
        amountSar: exp.amountSar,
        customerId: exp.chargeToClient ? exp.customerId : null,
        delegateUserId: exp.delegateUserId,
        requestId: exp.requestId,
        actorId: req.auth!.userId,
        actorName: req.auth!.user.fullName,
        beforeAfterSummary: `اعتماد المصروف ${exp.code} (${exp.amountSar} ر.س) — اعتمد بواسطة: ${req.auth!.user.fullName}`,
        notes: exp.description,
      });
      saveStore();
      res.json({ expense: exp });
    } catch (err) {
      next(err);
    }
  });

  router.post("/finance/expenses/:id/reject", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["finance:expense:approve", "office:manage"]);
      const reason = z.string().trim().min(2).max(500).parse(req.body?.reason || "مرفوض من الإدارة");
      const store = getStore();
      const exp = store.expenses.find((e) => e.id === req.params.id);
      if (!exp) throw new NotFoundError("المصروف");
      if (exp.approvalStatus === "APPROVED") {
        throw new ValidationError("لا يمكن رفض مصروف معتمد ومصروف بالفعل");
      }
      const now = new Date().toISOString();
      exp.approvalStatus = "REJECTED";
      exp.approvedByUserId = req.auth!.userId;
      exp.approvedByName = req.auth!.user.fullName;
      exp.approvedAt = now;
      exp.rejectionReason = reason;
      exp.updatedAt = now;

      const voucher = store.vouchers.find((v) => v.id === exp.paymentVoucherId);
      if (voucher) voucher.status = "VOIDED";

      recordFinanceAuditAndEntityLog({
        actionType: "FINANCE_EXPENSE_REJECTED",
        entityType: "expense",
        entityId: exp.id,
        entityCode: exp.code,
        amountSar: exp.amountSar,
        customerId: exp.chargeToClient ? exp.customerId : null,
        delegateUserId: exp.delegateUserId,
        requestId: exp.requestId,
        actorId: req.auth!.userId,
        actorName: req.auth!.user.fullName,
        beforeAfterSummary: `رفض المصروف ${exp.code} (${exp.amountSar} ر.س) — رُفض بواسطة: ${req.auth!.user.fullName}`,
        notes: reason,
      });
      saveStore();
      res.json({ expense: exp });
    } catch (err) {
      next(err);
    }
  });

  // Safe Soft-Delete for PENDING_APPROVAL / REJECTED unposted expenses only
  router.delete("/finance/expenses/:id", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["finance:invoice:delete", "finance:expense:approve", "office:manage"]);
      const store = getStore();
      const idx = store.expenses.findIndex((e) => e.id === req.params.id);
      if (idx === -1) throw new NotFoundError("المصروف");
      const target = store.expenses[idx];
      const cust = target.customerId ? store.customers.find((c) => c.id === target.customerId) : undefined;
      const linkedReq = target.requestId ? store.requests.find((r) => r.id === target.requestId) : undefined;
      if (cust?.code === "CUS-2026-005" || linkedReq?.code === "REQ-2026-090") {
        throw new ValidationError("سجل محمي: لا يمكن حذف سجل مرتبط بـ CUS-2026-005 أو REQ-2026-090");
      }
      if (target.approvalStatus === "APPROVED" || target.isReversal) {
        throw new ValidationError(
          "لا يمكن حذف مصروف معتمد ومقيد في دفتر الأستاذ — استخدم القيد العكسي فقط حفاظاً على نزاهة الخزينة"
        );
      }
      store.expenses.splice(idx, 1);
      if (target.paymentVoucherId) {
        const vIdx = store.vouchers.findIndex(
          (v) => v.id === target.paymentVoucherId && v.status !== "APPROVED"
        );
        if (vIdx !== -1) store.vouchers.splice(vIdx, 1);
      }
      const deletionReason = readOptionalDeleteReason(req);
      const binItem = moveToRecycleBin(store, {
        entityType: "FINANCE_EXPENSE",
        entityId: target.id,
        displayTitle: `${target.code} — ${target.category}`,
        displaySubtitle: `مصروف تشغيلي (${target.approvalStatus}) · ${target.amountSar} ر.س`,
        deletionReason: deletionReason || "نقل مصروف غير معتمد إلى سلة المهملات",
        deletedByUserId: req.auth!.userId,
        deletedByName: req.auth!.user.fullName,
        payload: target as unknown as Record<string, unknown>,
      });
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "FINANCE_EXPENSE_SOFT_DELETED",
        entityName: "Expense",
        entityId: target.id,
        ipAddress: getClientIp(req),
        oldValues: {
          code: target.code,
          amountSar: target.amountSar,
          approvalStatus: target.approvalStatus,
        },
      });
      saveStore();
      res.json({ success: true, recycleBinItem: binItem });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // Treasury: Cashboxes, Bank Accounts & Internal Transfers
  // -------------------------------------------------------------------------
  router.get("/finance/treasury", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["finance:view", "finance:treasury:manage", "office:manage"]);
      const store = getStore();
      const masking = getEffectiveFieldMasking(req.auth!);
      const maskedMoney = !req.auth!.isOwner && Boolean(masking.hideFinancialAmounts);
      const accounts = (store.treasuryAccounts || []).map((a) => ({
        ...a,
        openingBalanceSar: maskedMoney ? 0 : a.openingBalanceSar,
        currentBalanceSar: maskedMoney ? 0 : a.currentBalanceSar,
      }));
      const movements = (store.financeAuditLogs || [])
        .filter((l) => ["FINANCE_PAYMENT_RECORDED", "FINANCE_PAYMENT_REVERSED", "FINANCE_EXPENSE_RECORDED", "FINANCE_EXPENSE_APPROVED", "FINANCE_TREASURY_TRANSFER"].includes(l.actionType))
        .slice(0, 40)
        .map((m) => ({
          ...m,
          amountSar: maskedMoney ? 0 : m.amountSar,
        }));
      res.json({ accounts, movements });
    } catch (err) {
      next(err);
    }
  });

  router.post("/finance/treasury", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["finance:treasury:manage", "office:manage"]);
      const schema = z.object({
        name: z.string().trim().min(2).max(120),
        type: z.enum(["CASH", "BANK"]),
        accountNumber: z.string().trim().max(80).nullable().optional(),
        openingBalanceSar: z.number().finite().min(0).max(100_000_000).default(0),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات الخزينة / الحساب البنكي غير صالحة");
      const store = getStore();
      if (!Array.isArray(store.treasuryAccounts)) store.treasuryAccounts = [];
      const seq = store.treasuryAccounts.length + 1;
      const now = new Date().toISOString();
      const account = {
        id: crypto.randomUUID(),
        code: `${parsed.data.type === "CASH" ? "TR-CASH" : "TR-BANK"}-${String(seq).padStart(2, "0")}`,
        name: parsed.data.name,
        type: parsed.data.type,
        accountNumber: parsed.data.accountNumber || null,
        openingBalanceSar: roundSar(parsed.data.openingBalanceSar),
        currentBalanceSar: roundSar(parsed.data.openingBalanceSar),
        isActive: true,
        createdAt: now,
      };
      store.treasuryAccounts.push(account);
      recordFinanceAuditAndEntityLog({
        actionType: "FINANCE_TREASURY_CREATED",
        entityType: "voucher",
        entityId: account.id,
        entityCode: account.code,
        amountSar: account.openingBalanceSar,
        actorId: req.auth!.userId,
        actorName: req.auth!.user.fullName,
        beforeAfterSummary: `إضافة ${account.type === "CASH" ? "صندوق نقدي" : "حساب بنكي"}: ${account.name} برصيد افتتاحي ${account.openingBalanceSar} ر.س`,
      });
      saveStore();
      res.status(201).json({ account });
    } catch (err) {
      next(err);
    }
  });

  router.post("/finance/treasury/transfer", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["finance:treasury:manage", "office:manage"]);
      const schema = z.object({
        fromAccountId: z.string().min(1),
        toAccountId: z.string().min(1),
        amountSar: z.number().finite().positive().max(100_000_000),
        notes: z.string().trim().max(300).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success || parsed.data.fromAccountId === parsed.data.toAccountId) {
        throw new ValidationError("يرجى اختيار حسابين مختلفين ومبلغ تحويل صحيح");
      }

      const result = await withOrderedLocks(
        [{ entity: "Finance", id: "TREASURY_TRANSFER" }],
        async () => {
          const store = getStore();
          const accounts = store.treasuryAccounts || [];
          const fromAcct = accounts.find((a) => a.id === parsed.data.fromAccountId);
          const toAcct = accounts.find((a) => a.id === parsed.data.toAccountId);
          if (!fromAcct || !toAcct) throw new NotFoundError("حساب الخزينة");
          if (!fromAcct.isActive || !toAcct.isActive) {
            throw new ValidationError("لا يمكن التحويل من أو إلى حساب خزينة غير نشط");
          }
          const amt = roundSar(parsed.data.amountSar);
          if (amt <= 0) {
            throw new ValidationError("مبلغ التحويل يجب أن يكون أكبر من صفر (هللة واحدة على الأقل)");
          }
          const availableFromSar = roundSar(fromAcct.currentBalanceSar);
          if (availableFromSar < amt) {
            throw new ValidationError(
              `رصيد الحساب المصدر (${fromAcct.name}) البالغ ${availableFromSar} ر.س غير كافٍ لإتمام التحويل (${amt} ر.س)`
            );
          }

          fromAcct.currentBalanceSar = roundSar(availableFromSar - amt);
          toAcct.currentBalanceSar = roundSar(toAcct.currentBalanceSar + amt);

          const trId = crypto.randomUUID();
          const trCode = `TRF-TR-${Date.now().toString().slice(-6)}`;
          appendAutoJournalEntry({
            sourceType: "TRANSFER",
            sourceId: trId,
            description: `تحويل داخلي من (${fromAcct.name}) إلى (${toAcct.name})`,
            createdByUserId: req.auth!.userId,
            lines: [
              { accountCode: toAcct.code, accountName: toAcct.name, debitSar: amt, creditSar: 0 },
              { accountCode: fromAcct.code, accountName: fromAcct.name, debitSar: 0, creditSar: amt },
            ],
          });
          recordFinanceAuditAndEntityLog({
            actionType: "FINANCE_TREASURY_TRANSFER",
            entityType: "voucher",
            entityId: trId,
            entityCode: trCode,
            amountSar: amt,
            actorId: req.auth!.userId,
            actorName: req.auth!.user.fullName,
            beforeAfterSummary: `تحويل داخلي ${amt} ر.س من ${fromAcct.name} إلى ${toAcct.name}`,
            notes: parsed.data.notes || null,
          });
          saveStore();
          return { success: true, fromAcct, toAcct };
        }
      );

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // Auto Double-Entry Journal Entries & VAT Return Summary
  // -------------------------------------------------------------------------
  router.get("/finance/journal", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["finance:journal:view", "office:manage"]);
      const masking = getEffectiveFieldMasking(req.auth!);
      const maskedMoney = !req.auth!.isOwner && Boolean(masking.hideFinancialAmounts);
      const store = getStore();
      const userMap = new Map(store.users.map((u) => [u.id, u.fullName]));
      const entries = (store.journalEntries || []).slice(0, 300).map((j) => ({
        ...j,
        createdByName: userMap.get(j.createdByUserId) || "-",
        lines: j.lines.map((l) => ({
          ...l,
          debitSar: maskedMoney ? 0 : l.debitSar,
          creditSar: maskedMoney ? 0 : l.creditSar,
        })),
      }));
      res.json({ entries });
    } catch (err) {
      next(err);
    }
  });

  router.get("/finance/vat-summary", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["finance:vat:view", "office:manage"]);
      const masking = getEffectiveFieldMasking(req.auth!);
      if (!req.auth!.isOwner && masking.hideFinancialAmounts) {
        throw new AuthorizationError("ملخص الضريبة محجوب عند تفعيل إخفاء المبالغ المالية");
      }
      const from = String(req.query.from || "").trim();
      const to = String(req.query.to || "").trim();
      const store = getStore();
      const custMap = new Map(store.customers.map((c) => [c.id, c.companyName || c.fullName]));

      const invoices = store.invoices.filter((i) => {
        if (i.status === "VOIDED") return false;
        const d = i.createdAt.slice(0, 10);
        if (from && d < from) return false;
        if (to && d > to) return false;
        return true;
      });

      const taxableBaseSar = roundSar(
        invoices.reduce((s, i) => s + (i.taxMode === "NO_BREAKDOWN" ? 0 : (i.baseAmountSar ?? 0)), 0)
      );
      const exemptGovFeesSar = roundSar(invoices.reduce((s, i) => s + (i.exemptGovFeesSar ?? 0), 0));
      const outputVatSar = roundSar(
        invoices.reduce((s, i) => s + (i.taxMode === "NO_BREAKDOWN" ? 0 : (i.vatAmountSar ?? 0)), 0)
      );
      const totalInvoicedSar = roundSar(invoices.reduce((s, i) => s + i.totalAmountSar, 0));

      res.json({
        from: from || null,
        to: to || null,
        invoiceCount: invoices.length,
        taxableBaseSar,
        exemptGovFeesSar,
        outputVatSar,
        netVatPayableSar: outputVatSar,
        totalInvoicedSar,
        rows: invoices.map((i) => ({
          id: i.id,
          code: i.code,
          date: i.createdAt.slice(0, 10),
          customerName: custMap.get(i.customerId) || "-",
          clientTaxNumber: i.clientTaxNumber || "-",
          baseAmountSar: i.baseAmountSar ?? 0,
          exemptGovFeesSar: i.exemptGovFeesSar ?? 0,
          vatAmountSar: i.vatAmountSar ?? 0,
          totalAmountSar: i.totalAmountSar,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // Candidate Receivable / Advance Accounts (ذمم وحسابات المرشحين)
  // =========================================================================
  function computeCandidateDebtBalance(store: ReturnType<typeof getStore>, candidateId: string) {
    const expenses = (store.expenses || [])
      .filter(
        (e) =>
          e.candidateId === candidateId &&
          e.chargeToCandidate &&
          e.approvalStatus !== "PENDING_APPROVAL" &&
          e.approvalStatus !== "REJECTED"
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const repayments = (store.candidateRepayments || [])
      .filter((r) => r.candidateId === candidateId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const totalChargedSar = roundSar(
      expenses.reduce((s, e) => s + (e.isReversal ? -e.amountSar : e.amountSar), 0)
    );
    const totalRepaidSar = roundSar(repayments.reduce((s, r) => s + r.amountSar, 0));
    const netBalanceSar = roundSar(totalChargedSar - totalRepaidSar);
    return { expenses, repayments, totalChargedSar, totalRepaidSar, netBalanceSar };
  }

  router.get("/finance/candidate-accounts", requireAuth, (req, res, next) => {
    try {
      const auth = req.auth!;
      assertPerm(auth, ["finance:candidate_ledger:view", "office:manage"]);
      const masking = getEffectiveFieldMasking(auth);
      if (!auth.isOwner && masking.hideFinancialAmounts) {
        throw new AuthorizationError("حسابات المرشحين محجوبة عند تفعيل إخفاء المبالغ المالية");
      }

      const store = getStore();
      const accounts = (store.candidates || []).map((cand) => {
        const { expenses, repayments, totalChargedSar, totalRepaidSar, netBalanceSar } =
          computeCandidateDebtBalance(store, cand.id);

        const ledger = [
          ...expenses.map((e) => ({
            id: e.id,
            date: e.createdAt,
            code: e.code,
            type: "EXPENSE" as const,
            category: e.category,
            description: e.description,
            debitSar: e.isReversal ? 0 : roundSar(e.amountSar),
            creditSar: e.isReversal ? roundSar(e.amountSar) : 0,
            method: e.method,
            referenceNo: e.referenceNo,
            operationNo: e.operationNo || null,
            methodNote: e.methodNote || null,
            responsibleEmployeeName: e.responsibleEmployeeName || null,
          })),
          ...repayments.map((r) => ({
            id: r.id,
            date: r.createdAt,
            code: r.voucherCode || r.code,
            type: "REPAYMENT" as const,
            category: "سداد ذمة مرشح",
            description: r.notes || `سداد من المرشح (${r.referenceNo})`,
            debitSar: 0,
            creditSar: roundSar(r.amountSar),
            method: r.method,
            referenceNo: r.referenceNo,
            operationNo: r.operationNo || null,
            methodNote: r.methodNote || null,
            responsibleEmployeeName: r.responsibleEmployeeName || null,
          })),
        ].sort((a, b) => b.date.localeCompare(a.date));

        return {
          candidateId: cand.id,
          candidateCode: cand.code,
          fullName: cand.fullName,
          nationality: cand.nationality,
          passportNumber: null,
          status: cand.status,
          totalChargedSar,
          totalRepaidSar,
          netBalanceSar,
          ledgerCount: ledger.length,
          ledger,
        };
      });

      const withActivityOrDebt = accounts
        .filter((a) => a.ledgerCount > 0 || a.netBalanceSar !== 0)
        .sort((a, b) => b.netBalanceSar - a.netBalanceSar);

      res.json({
        summary: {
          totalCandidatesWithDebt: withActivityOrDebt.filter((a) => a.netBalanceSar > 0).length,
          totalChargedSar: roundSar(accounts.reduce((s, a) => s + a.totalChargedSar, 0)),
          totalRepaidSar: roundSar(accounts.reduce((s, a) => s + a.totalRepaidSar, 0)),
          totalOutstandingSar: roundSar(accounts.reduce((s, a) => s + Math.max(0, a.netBalanceSar), 0)),
        },
        accounts: withActivityOrDebt,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/finance/candidate-accounts/:candidateId/repayments", requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      assertPerm(auth, ["finance:candidate_ledger:manage", "office:manage"]);
      const candidateId = String(req.params.candidateId || "").trim();
      const schema = z.object({
        amountSar: z.number().finite().positive().max(10_000_000),
        method: z.enum(["CASH", "BANK_TRANSFER", "OTHER"]),
        treasuryAccountId: z.string().nullable().optional(),
        referenceNo: z.string().trim().max(120).optional(),
        methodNote: z.string().trim().max(500).nullable().optional(),
        responsibleEmployeeName: z.string().trim().max(160).nullable().optional(),
        notes: z.string().trim().max(400).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات سداد المرشح غير مكتملة أو غير صالحة");

      const methodMeta = resolveMethodTransactionFields({
        method: parsed.data.method,
        referenceNo: parsed.data.referenceNo,
        methodNote: parsed.data.methodNote,
        responsibleEmployeeName: parsed.data.responsibleEmployeeName,
        fallbackActorName: auth.user.fullName,
      });

      const store = getStore();
      const cand = (store.candidates || []).find((c) => c.id === candidateId);
      if (!cand) throw new NotFoundError("المرشح");

      if (parsed.data.method === "BANK_TRANSFER") {
        const dup = findDuplicateBankReference(store, methodMeta.resolvedReferenceNo);
        if (dup) {
          throw new ConcurrencyConflictError(
            `رقم الحوالة المرجعي (${methodMeta.resolvedReferenceNo}) مستخدم مسبقاً في السجل المالي (${dup.code})`
          );
        }
      }

      const result = await withOrderedLocks(
        [{ entity: "Finance", id: `CAND_REPAY:${candidateId}` }],
        async () => {
          const now = new Date().toISOString();
          const amountSar = roundSar(parsed.data.amountSar);
          if (amountSar <= 0) {
            throw new ValidationError("مبلغ السداد يجب أن يكون أكبر من صفر (هللة واحدة على الأقل)");
          }
          const { netBalanceSar } = computeCandidateDebtBalance(store, cand.id);
          if (netBalanceSar <= 0) {
            throw new ValidationError(`لا يوجد رصيد مستحق على المرشح (${cand.fullName}) للسداد`);
          }
          if (amountSar > netBalanceSar) {
            throw new ValidationError(
              `المبلغ المدخل (${amountSar} ر.س) يتجاوز الرصيد المستحق على المرشح (${netBalanceSar} ر.س)`
            );
          }

          const vchSeq = await allocateNextCodeNumber("voucher");
          const vchId = crypto.randomUUID();
          const repId = crypto.randomUUID();
          const voucherCode = `RCV-2026-${vchSeq}`;
          const repYear = new Date().getFullYear();
          const maxRepSeq = (store.candidateRepayments || []).reduce((max, r) => {
            const m = String(r.code || "").match(/(\d+)$/);
            return m ? Math.max(max, Number(m[1]) || 0) : max;
          }, 0);
          const repCode = `CREP-${repYear}-${maxRepSeq + 1}`;
          const targetTreasury = resolveTreasuryAccount(parsed.data.treasuryAccountId, parsed.data.method);
          if (targetTreasury) {
            targetTreasury.currentBalanceSar = roundSar(targetTreasury.currentBalanceSar + amountSar);
          }

          const voucher = {
            id: vchId,
            code: voucherCode,
            type: "RECEIPT" as const,
            status: "APPROVED" as const,
            amountSar,
            method: parsed.data.method as PaymentMethod,
            partyName: `${cand.fullName} (${cand.code})`,
            description: parsed.data.notes || `سداد ذمة مرشح (${cand.code})`,
            referenceNo: methodMeta.resolvedReferenceNo,
            operationNo: methodMeta.operationNo,
            methodNote: methodMeta.methodNote,
            responsibleEmployeeName: methodMeta.responsibleEmployeeName,
            linkedEntityId: repId,
            issuedByUserId: auth.userId,
            createdAt: now,
          };

          const repayment = {
            id: repId,
            code: repCode,
            candidateId: cand.id,
            amountSar,
            method: parsed.data.method as PaymentMethod,
            treasuryAccountId: targetTreasury?.id || null,
            referenceNo: methodMeta.resolvedReferenceNo,
            operationNo: methodMeta.operationNo,
            methodNote: methodMeta.methodNote,
            responsibleEmployeeName: methodMeta.responsibleEmployeeName,
            voucherId: vchId,
            voucherCode,
            notes: parsed.data.notes?.trim() || null,
            paidAt: now,
            recordedByUserId: auth.userId,
            createdAt: now,
          };

          store.vouchers.unshift(voucher);
          if (!store.candidateRepayments) store.candidateRepayments = [];
          store.candidateRepayments.unshift(repayment);

          appendAutoJournalEntry({
            sourceType: "CANDIDATE_REPAYMENT",
            sourceId: repayment.id,
            description: `سداد ذمة مرشح ${cand.fullName} (${cand.code}) — ${voucherCode}`,
            createdByUserId: auth.userId,
            lines: [
              { accountCode: "1110", accountName: "الصندوق والبنوك (الخزينة)", debitSar: amountSar, creditSar: 0 },
              { accountCode: "1140", accountName: "ذمم وحسابات المرشحين", debitSar: 0, creditSar: amountSar },
            ],
          });

          recordFinanceAuditAndEntityLog({
            actionType: "FINANCE_CANDIDATE_REPAYMENT",
            entityType: "candidate_repayment",
            entityId: repayment.id,
            entityCode: voucherCode,
            amountSar,
            actorId: auth.userId,
            actorName: auth.user.fullName,
            beforeAfterSummary: `تحصيل سداد من المرشح ${cand.fullName} (${cand.code}) بمبلغ ${amountSar} ر.س (${voucherCode})`,
            notes: repayment.notes || undefined,
          });
          recordEntityActivity({
            entityType: "candidate",
            entityId: cand.id,
            actionType: "FINANCE_CANDIDATE_REPAYMENT",
            summaryAr: `تحصيل سداد ذمة (${voucherCode}) بمبلغ ${amountSar.toLocaleString("en-US")} ر.س`,
            notes: repayment.notes || `سداد ${parsed.data.method} مرجع ${repayment.referenceNo}`,
            actorId: auth.userId,
            actorName: auth.user.fullName,
          });
          saveStore();
          return { repayment, voucher };
        }
      );

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // Employee Payroll (رواتب الموظفين)
  // =========================================================================
  router.get("/finance/payroll", requireAuth, (req, res, next) => {
    try {
      const auth = req.auth!;
      assertPerm(auth, ["finance:payroll:view", "office:manage"]);
      const masking = getEffectiveFieldMasking(auth);
      if (!auth.isOwner && masking.hideFinancialAmounts) {
        throw new AuthorizationError("رواتب الموظفين محجوبة عند تفعيل إخفاء المبالغ المالية");
      }

      const store = getStore();
      const month = String(req.query.month || new Date().toISOString().slice(0, 7)).trim();
      const rows = (store.payrolls || [])
        .filter((p) => !month || p.month === month)
        .sort((a, b) => a.employeeName.localeCompare(b.employeeName, "ar"));

      res.json({
        month,
        summary: {
          totalEmployees: rows.length,
          paidCount: rows.filter((r) => r.status === "PAID").length,
          pendingCount: rows.filter((r) => r.status !== "PAID").length,
          totalNetSar: roundSar(rows.reduce((s, r) => s + r.netSalarySar, 0)),
          totalPaidSar: roundSar(rows.filter((r) => r.status === "PAID").reduce((s, r) => s + r.netSalarySar, 0)),
          totalPendingSar: roundSar(rows.filter((r) => r.status !== "PAID").reduce((s, r) => s + r.netSalarySar, 0)),
        },
        payrolls: rows,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/finance/payroll", requireAuth, (req, res, next) => {
    try {
      const auth = req.auth!;
      assertPerm(auth, ["finance:payroll:manage", "office:manage"]);
      const schema = z.object({
        month: z.string().regex(/^\d{4}-\d{2}$/, "صيغة الشهر غير صالحة (YYYY-MM)"),
        generateMonthlyRun: z.boolean().optional().default(false),
        employeeUserId: z.string().optional(),
        baseSalarySar: z.number().finite().min(0).max(500_000).optional(),
        allowancesSar: z.number().finite().min(0).max(500_000).optional().default(0),
        deductionsSar: z.number().finite().min(0).max(500_000).optional().default(0),
        notes: z.string().trim().max(400).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات مسيّر الرواتب غير مكتملة أو غير صالحة");

      const store = getStore();
      if (!store.payrolls) store.payrolls = [];
      const now = new Date().toISOString();
      const created: typeof store.payrolls = [];

      if (parsed.data.generateMonthlyRun) {
        const activeStaff = store.users.filter((u) => u.status === "ACTIVE" && !u.deletedAt);
        for (const u of activeStaff) {
          const exists = store.payrolls.some((p) => p.month === parsed.data.month && p.employeeUserId === u.id);
          if (exists) continue;
          const prev = store.payrolls.find((p) => p.employeeUserId === u.id);
          const roles = store.roles.filter((r) => u.roleIds.includes(r.id)).map((r) => r.name);
          const base = roundSar(prev?.baseSalarySar ?? parsed.data.baseSalarySar ?? 0);
          const allow = roundSar(prev?.allowancesSar ?? 0);
          const ded = 0;
          const net = Math.max(0, roundSar(base + allow - ded));
          const rec = {
            id: crypto.randomUUID(),
            code: `PRL-${parsed.data.month.replace("-", "")}-${store.payrolls.length + created.length + 1}`,
            month: parsed.data.month,
            employeeUserId: u.id,
            employeeName: u.fullName,
            roleLabel: roles.join("، ") || "موظف",
            baseSalarySar: base,
            allowancesSar: allow,
            commissionsSar: 0,
            deductionsSar: ded,
            netSalarySar: net,
            status: "DRAFT" as const,
            notes: parsed.data.notes?.trim() || null,
            createdByUserId: auth.userId,
            createdAt: now,
          };
          created.push(rec);
        }
        store.payrolls.unshift(...created);
      } else {
        const empId = String(parsed.data.employeeUserId || "").trim();
        const emp = store.users.find((u) => u.id === empId && !u.deletedAt);
        if (!emp) throw new NotFoundError("الموظف");
        const base = roundSar(parsed.data.baseSalarySar ?? 0);
        const allow = roundSar(parsed.data.allowancesSar ?? 0);
        const ded = roundSar(parsed.data.deductionsSar ?? 0);
        const net = roundSar(base + allow - ded);
        if (net <= 0) throw new ValidationError("يجب أن يكون صافي الراتب أكبر من صفر");

        const existing = store.payrolls.find((p) => p.month === parsed.data.month && p.employeeUserId === emp.id);
        if (existing) {
          if (existing.status === "PAID") {
            throw new ConcurrencyConflictError("تم صرف راتب هذا الموظف لهذا الشهر مسبقاً ولا يمكن تعديله");
          }
          existing.baseSalarySar = base;
          existing.allowancesSar = allow;
          existing.deductionsSar = ded;
          existing.netSalarySar = net;
          existing.notes = parsed.data.notes?.trim() || existing.notes || null;
          created.push(existing);
        } else {
          const roles = store.roles.filter((r) => emp.roleIds.includes(r.id)).map((r) => r.name);
          const rec = {
            id: crypto.randomUUID(),
            code: `PRL-${parsed.data.month.replace("-", "")}-${store.payrolls.length + 1}`,
            month: parsed.data.month,
            employeeUserId: emp.id,
            employeeName: emp.fullName,
            roleLabel: roles.join("، ") || "موظف",
            baseSalarySar: base,
            allowancesSar: allow,
            commissionsSar: 0,
            deductionsSar: ded,
            netSalarySar: net,
            status: "DRAFT" as const,
            notes: parsed.data.notes?.trim() || null,
            createdByUserId: auth.userId,
            createdAt: now,
          };
          store.payrolls.unshift(rec);
          created.push(rec);
        }
      }

      saveStore();
      res.status(201).json({ createdCount: created.length, payrolls: created });
    } catch (err) {
      next(err);
    }
  });

  router.post("/finance/payroll/:id/pay", requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      assertPerm(auth, ["finance:payroll:manage", "office:manage"]);
      const payrollId = String(req.params.id || "").trim();
      const schema = z.object({
        method: z.enum(["CASH", "BANK_TRANSFER", "OTHER"]),
        treasuryAccountId: z.string().nullable().optional(),
        referenceNo: z.string().trim().max(120).optional(),
        methodNote: z.string().trim().max(500).nullable().optional(),
        responsibleEmployeeName: z.string().trim().max(160).nullable().optional(),
        notes: z.string().trim().max(400).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات صرف الراتب غير مكتملة أو غير صالحة");

      const methodMeta = resolveMethodTransactionFields({
        method: parsed.data.method,
        referenceNo: parsed.data.referenceNo,
        methodNote: parsed.data.methodNote,
        responsibleEmployeeName: parsed.data.responsibleEmployeeName,
        fallbackActorName: auth.user.fullName,
      });

      const store = getStore();
      const rec = (store.payrolls || []).find((p) => p.id === payrollId);
      if (!rec) throw new NotFoundError("بند الراتب");
      if (rec.status === "PAID") {
        throw new ConcurrencyConflictError("تم صرف هذا الراتب مسبقاً");
      }
      if (rec.netSalarySar <= 0) {
        throw new ValidationError("صافي الراتب يجب أن يكون أكبر من صفر قبل الصرف");
      }

      if (parsed.data.method === "BANK_TRANSFER") {
        const dup = findDuplicateBankReference(store, methodMeta.resolvedReferenceNo);
        if (dup) {
          throw new ConcurrencyConflictError(
            `رقم الحوالة المرجعي (${methodMeta.resolvedReferenceNo}) مستخدم مسبقاً في السجل المالي (${dup.code})`
          );
        }
      }

      const result = await withOrderedLocks(
        [{ entity: "Finance", id: `PAYROLL:${payrollId}` }],
        async () => {
          const now = new Date().toISOString();
          const amountSar = roundSar(rec.netSalarySar);
          const vchSeq = await allocateNextCodeNumber("voucher");
          const vchId = crypto.randomUUID();
          const voucherCode = `PAY-2026-${vchSeq}`;
          const targetTreasury = resolveTreasuryAccount(parsed.data.treasuryAccountId, parsed.data.method);
          if (targetTreasury) {
            targetTreasury.currentBalanceSar = roundSar(targetTreasury.currentBalanceSar - amountSar);
          }

          const voucher = {
            id: vchId,
            code: voucherCode,
            type: "PAYMENT" as const,
            status: "APPROVED" as const,
            amountSar,
            method: parsed.data.method as PaymentMethod,
            partyName: rec.employeeName,
            description: `صرف راتب شهر ${rec.month} — ${rec.employeeName} (${rec.code})`,
            referenceNo: methodMeta.resolvedReferenceNo,
            operationNo: methodMeta.operationNo,
            methodNote: methodMeta.methodNote,
            responsibleEmployeeName: methodMeta.responsibleEmployeeName,
            linkedEntityId: rec.id,
            issuedByUserId: auth.userId,
            createdAt: now,
          };

          store.vouchers.unshift(voucher);
          rec.status = "PAID";
          rec.paymentMethod = parsed.data.method as PaymentMethod;
          rec.treasuryAccountId = targetTreasury?.id || null;
          rec.referenceNo = methodMeta.resolvedReferenceNo;
          rec.operationNo = methodMeta.operationNo;
          rec.methodNote = methodMeta.methodNote;
          rec.responsibleEmployeeName = methodMeta.responsibleEmployeeName;
          rec.paymentVoucherId = vchId;
          rec.voucherCode = voucherCode;
          rec.approvedByUserId = auth.userId;
          rec.approvedByName = auth.user.fullName;
          rec.paidAt = now;
          if (parsed.data.notes) rec.notes = parsed.data.notes.trim();

          appendAutoJournalEntry({
            sourceType: "PAYROLL",
            sourceId: rec.id,
            description: `صرف راتب ${rec.employeeName} عن شهر ${rec.month} (${voucherCode})`,
            createdByUserId: auth.userId,
            lines: [
              { accountCode: "5200", accountName: "مصروف الرواتب والأجور", debitSar: amountSar, creditSar: 0 },
              { accountCode: "1110", accountName: "الصندوق والبنوك (الخزينة)", debitSar: 0, creditSar: amountSar },
            ],
          });

          recordFinanceAuditAndEntityLog({
            actionType: "FINANCE_PAYROLL_PAID",
            entityType: "payroll",
            entityId: rec.id,
            entityCode: voucherCode,
            amountSar,
            actorId: auth.userId,
            actorName: auth.user.fullName,
            beforeAfterSummary: `صرف راتب ${rec.employeeName} (${rec.month}) بمبلغ ${amountSar} ر.س (${voucherCode})`,
            notes: rec.notes || undefined,
          });
          recordEntityActivity({
            entityType: "employee",
            entityId: rec.employeeUserId,
            actionType: "FINANCE_PAYROLL_PAID",
            summaryAr: `صرف راتب شهر ${rec.month} (${voucherCode}) بمبلغ ${amountSar.toLocaleString("en-US")} ر.س`,
            notes: `صافي الراتب: ${amountSar} ر.س — المرجع: ${rec.referenceNo}`,
            actorId: auth.userId,
            actorName: auth.user.fullName,
          });
          saveStore();
          return { payroll: rec, voucher };
        }
      );

      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // Protected Document Vault (Strictly outside public/, audited on every access!)
}
