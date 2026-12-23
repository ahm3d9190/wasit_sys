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
  getEffectiveCountryScope,
  getEffectiveFieldMasking,
  isRequestInCountryScope,
  matchesCountryScope,
} from "../middleware/auth.ts";
import {
  EXTERNAL_ANY_VIEW_PERMS,
  FINANCE_ANY_VIEW_PERMS,
  canManageExternalSettings,
  canManageExternalTemplates,
  canManageInterviewSettings,
  getCountryScopedProcedureRecipients,
  getFinanceAlertRecipientIds,
  getFinanceOwnerAndManagerIds,
  getInterviewAlertRecipients,
  getRequestManagerUserIds,
  isFinanceOwnerOrManager,
  isInterviewInCountryScope,
  isProcedureInCountryScope,
} from "./rbacHelpers.ts";
import {
  PROCEDURE_STAGE_AR,
  PROCEDURE_STAGE_EN,
  computeDelegateScorecard,
  computeProcedureSlaMetrics,
  getExternalProcedureSettings,
  getProcedureStageEnteredAt,
} from "./slaHelpers.ts";
import {
  computeRequestProfitabilityAndDelegateDues,
  computeVatBreakdown,
  findDuplicateBankReference,
  getFinanceSettings,
  roundSar,
} from "./profitabilityHelpers.ts";

export {
  EXTERNAL_ANY_VIEW_PERMS,
  FINANCE_ANY_VIEW_PERMS,
  canManageExternalSettings,
  canManageExternalTemplates,
  canManageInterviewSettings,
  getCountryScopedProcedureRecipients,
  getFinanceAlertRecipientIds,
  getFinanceOwnerAndManagerIds,
  getInterviewAlertRecipients,
  getRequestManagerUserIds,
  isFinanceOwnerOrManager,
  isInterviewInCountryScope,
  isProcedureInCountryScope,
  PROCEDURE_STAGE_AR,
  PROCEDURE_STAGE_EN,
  computeDelegateScorecard,
  computeProcedureSlaMetrics,
  getExternalProcedureSettings,
  getProcedureStageEnteredAt,
  computeRequestProfitabilityAndDelegateDues,
  computeVatBreakdown,
  findDuplicateBankReference,
  getFinanceSettings,
  roundSar,
};

export function getNotificationSettings(store: DatabaseState): NotificationSystemSettings {
  if (!store.notificationSettings) {
    store.notificationSettings = createDefaultNotificationSettings();
  }
  return store.notificationSettings;
}

export function resolveNotificationSoundType(params: {
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  category: string;
  soundType?: NotificationSoundType;
}): NotificationSoundType {
  if (params.soundType) return params.soundType;
  const cat = (params.category || "").toUpperCase();
  if (cat === "REMINDER" || cat === "REMINDER_DUE") return "reminder";
  if (
    params.priority === "URGENT" ||
    params.priority === "HIGH" ||
    cat.includes("DELAY") ||
    cat.includes("OVERDUE") ||
    cat.includes("URGENT")
  ) {
    return "urgent";
  }
  return "standard";
}

export function createNotification(params: {
  userIds: string[];
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  category: string;
  linkedSection: string;
  isSystemSmartAlert?: boolean;
  soundType?: NotificationSoundType;
  countryScope?: string | null;
  sourceKey?: string;
  actionTarget?: NotificationActionTarget;
}): number {
  const store = getStore();
  const settings = getNotificationSettings(store);
  const dedupWindowMs = Math.max(1, Math.min(60, settings.dedupWindowMinutes || 10)) * 60_000;
  const nowMs = Date.now();
  const cleanTitleAr = sanitizeArabicNotificationText(params.titleAr);
  const cleanBodyAr = sanitizeArabicNotificationText(params.bodyAr);
  const soundType = resolveNotificationSoundType(params);
  const uniqueIds = Array.from(new Set(params.userIds));
  let created = 0;

  for (const uid of uniqueIds) {
    const u = store.users.find((x) => x.id === uid && x.status === "ACTIVE" && !x.deletedAt);
    if (!u) continue;
    // System smart alerts MUST remain active and cannot be disabled by user-level preferences
    if (!params.isSystemSmartAlert && !u.notificationPrefs.inApp) continue;

    // Country-scoped delegate check when alert carries a country scope
    if (
      params.countryScope &&
      u.countryScopedAccess &&
      u.delegateCountry &&
      !matchesCountryScope(params.countryScope, u.delegateCountry)
    ) {
      continue;
    }

    // 1) Exact sourceKey deduplication
    if (
      params.sourceKey &&
      store.notifications.some((n) => n.userId === uid && n.sourceKey === params.sourceKey)
    ) {
      continue;
    }

    // 2) Smart rolling-window deduplication (prevents duplicate consecutive identical alerts)
    const targetHighlight = params.actionTarget?.highlight || "";
    const hasRecentDuplicate = store.notifications.some((n) => {
      if (n.userId !== uid) return false;
      const ageMs = nowMs - new Date(n.createdAt).getTime();
      if (ageMs < 0 || ageMs > dedupWindowMs) return false;
      const existingHighlight = n.actionTarget?.highlight || "";
      return (
        n.category === params.category &&
        n.linkedSection === params.linkedSection &&
        n.titleAr === cleanTitleAr &&
        n.bodyAr === cleanBodyAr &&
        existingHighlight === targetHighlight
      );
    });
    if (hasRecentDuplicate) continue;

    store.notifications.unshift({
      id: crypto.randomUUID(),
      userId: uid,
      titleAr: cleanTitleAr,
      titleEn: params.titleEn,
      bodyAr: cleanBodyAr,
      bodyEn: params.bodyEn,
      priority: params.priority,
      category: params.category,
      linkedSection: params.linkedSection,
      isRead: false,
      isSystemSmartAlert: Boolean(params.isSystemSmartAlert),
      soundType,
      countryScope: params.countryScope || null,
      sourceKey: params.sourceKey,
      ...(params.actionTarget ? { actionTarget: params.actionTarget } : {}),
      createdAt: new Date(nowMs).toISOString(),
    });
    created++;
  }
  if (store.notifications.length > 600) store.notifications.length = 600;
  return created;
}

export function notifyNewCandidateAdded(
  cand: {
    id: string;
    code: string;
    fullName: string;
    profession: string;
    nationality: string;
  },
  actorLabel: string,
  excludeUserId?: string | null
): number {
  const store = getStore();
  const officeRoleNames = new Set([
    "Office Owner",
    "General Manager",
    "Operations Manager",
    "Supervisor",
    "Candidate Officer",
    "Customer Service",
  ]);
  const recipientIds = store.users
    .filter((u) => {
      if (u.status !== "ACTIVE" || u.deletedAt) return false;
      if (excludeUserId && u.id === excludeUserId) return false;
      const userRoles = store.roles.filter((r) => u.roleIds.includes(r.id));
      if (userRoles.some((r) => r.id === "role-owner" || officeRoleNames.has(r.name))) {
        return true;
      }
      if (userRoles.some((r) => r.name === "Representative") && u.delegateCountry) {
        return matchesCountryScope(cand.nationality, u.delegateCountry);
      }
      return false;
    })
    .map((u) => u.id);

  if (recipientIds.length === 0) return 0;

  const created = createNotification({
    userIds: recipientIds,
    titleAr: "تم إضافة مرشح جديد",
    titleEn: "New Candidate Added",
    bodyAr: `تم إضافة مرشح جديد: ${cand.fullName} (${cand.profession} - ${cand.nationality}) بواسطة ${actorLabel}`,
    bodyEn: `New candidate added: ${cand.fullName} (${cand.profession} - ${cand.nationality}) by ${actorLabel}`,
    priority: "HIGH",
    category: "NEW_CANDIDATE",
    linkedSection: "candidates",
    isSystemSmartAlert: true,
    soundType: "standard",
    countryScope: cand.nationality,
    sourceKey: `new-cand-${cand.id}`,
    actionTarget: {
      section: "candidates",
      highlight: cand.code,
    },
  });

  // Also dispatch external OS-level Web Push / optional channels governed by DB notification rules
  void import("../services/webPushService.ts")
    .then(({ dispatchEventNotification }) =>
      dispatchEventNotification({
        eventKey: "NEW_CANDIDATE",
        titleAr: "مرشح جديد في النظام",
        titleEn: "New Candidate Added",
        bodyAr: `تمت إضافة ملف مرشح جديد (${cand.profession || "بدون مهنة"} - ${cand.nationality || "غير محدد"}).`,
        bodyEn: `New candidate added (${cand.profession || "unspecified"} - ${cand.nationality || "unspecified"}).`,
        excludeUserId,
        countryScope: cand.nationality,
        deepLinkUrl: `/?section=candidates&highlight=${encodeURIComponent(cand.code)}`,
        sourceKey: `new-cand-${cand.id}`,
        highlight: cand.code,
        isSystemSmartAlert: true,
      })
    )
    .catch(() => {
      // Safe fallback: in-app notification already created synchronously
    });

  return created;
}

function inferLogModule(actionType: string, entityType: string): import("../../src/shared/types.ts").EntityActivityModule {
  const act = (actionType || "").toUpperCase();
  if (act.startsWith("SYNC_") || entityType === "system") return "sync";
  if (act.startsWith("FINANCE_")) return "finance";
  if (act.startsWith("INTERVIEW_")) return "interviews";
  if (act.startsWith("PROCEDURE_") || act.startsWith("EXTERNAL_")) return "procedures";
  if (act.startsWith("WHATSAPP_")) return "whatsapp";
  if (act.startsWith("REQUEST_") || act.startsWith("OFFER_") || act.startsWith("MATCH_")) return "requests";
  if (act.startsWith("CANDIDATE_")) return "candidates";
  if (entityType === "client") return "clients";
  if (entityType === "employee" || entityType === "manager") return "office";
  return "candidates";
}

export function recordEntityActivity(params: {
  entityType: import("../../src/shared/types.ts").EntityActivityType;
  entityId: string;
  entityName?: string | null;
  entityCode?: string | null;
  module?: import("../../src/shared/types.ts").EntityActivityModule;
  actionType: string;
  importance?: "important" | "normal";
  summaryAr: string;
  notes?: string | null;
  actorId: string;
  actorName: string;
  actorRole?: string | null;
  taskRefId?: string | null;
  taskLifecycleStage?: "STARTED" | "IN_PROGRESS" | "COMPLETED" | "DELAYED" | "CANCELLED" | null;
  durationMinutes?: number | null;
  metadataJson?: Record<string, unknown> | null;
}): void {
  if (!params.entityId) return;
  const store = getStore();
  if (!Array.isArray(store.entityActivityLogs)) {
    store.entityActivityLogs = [];
  }
  const actor = store.users.find((u) => u.id === params.actorId);
  const resolvedRole =
    params.actorRole ||
    (actor
      ? store.roles
          .filter((r) => actor.roleIds.includes(r.id))
          .map((r) => r.name)
          .join("، ") || null
      : null);

  store.entityActivityLogs.unshift({
    id: crypto.randomUUID(),
    entityType: params.entityType,
    entityId: params.entityId,
    entityName: params.entityName || null,
    entityCode: params.entityCode || null,
    module: params.module || inferLogModule(params.actionType, params.entityType),
    actionType: params.actionType,
    importance: params.importance || "normal",
    summaryAr: params.summaryAr,
    notes: params.notes || null,
    actorId: params.actorId,
    actorName: params.actorName,
    actorRole: resolvedRole,
    taskRefId: params.taskRefId || null,
    taskLifecycleStage: params.taskLifecycleStage || null,
    durationMinutes: params.durationMinutes ?? null,
    metadataJson: params.metadataJson || null,
    createdAt: new Date().toISOString(),
  });
  if (store.entityActivityLogs.length > 5000) {
    store.entityActivityLogs.length = 5000;
  }
}

export function advanceReminderTimestamp(currentIso: string, recurrence: ReminderRecurrence): string {
  const dt = new Date(currentIso);
  if (Number.isNaN(dt.getTime())) return new Date(Date.now() + 86400_000).toISOString();
  const next = new Date(dt.getTime());
  const nowMs = Date.now();
  let guard = 0;
  while (next.getTime() <= nowMs && guard < 60) {
    if (recurrence === "DAILY") next.setDate(next.getDate() + 1);
    else if (recurrence === "WEEKLY") next.setDate(next.getDate() + 7);
    else if (recurrence === "MONTHLY") next.setMonth(next.getMonth() + 1);
    else break;
    guard++;
  }
  return next.toISOString();
}

export function processDueManualReminders(store: DatabaseState): number {
  if (!Array.isArray(store.reminders) || store.reminders.length === 0) return 0;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  let triggered = 0;

  for (const r of store.reminders) {
    if (r.isCompleted || r.isPaused) continue;
    const dueMs = new Date(r.remindAt).getTime();
    if (Number.isNaN(dueMs) || dueMs > nowMs) continue;
    const lastTrigMs = r.lastTriggeredAt ? new Date(r.lastTriggeredAt).getTime() : 0;
    if (lastTrigMs >= dueMs) continue;

    const targetUserId = r.assignedToUserId || r.userId;
    const recurrence: ReminderRecurrence = r.recurrence || "ONCE";
    const mappedPriority: "LOW" | "MEDIUM" | "HIGH" | "URGENT" =
      r.priority === "URGENT" ? "URGENT" : r.priority === "IMPORTANT" ? "HIGH" : "MEDIUM";

    if (!r.isMuted) {
      const linkedSection = getReminderLinkedSection(r.linkedType);
      const created = createNotification({
        userIds: [targetUserId],
        titleAr: `موعد تذكير: ${r.title}`,
        titleEn: `Reminder Due: ${r.title}`,
        bodyAr:
          (r.notes ? `${r.notes} — ` : "") +
          (r.linkedName ? `مرتبط بـ: ${r.linkedName}` : "تذكير يدوي مجدول حان موعده الآن."),
        bodyEn:
          (r.notes ? `${r.notes} — ` : "") +
          (r.linkedName ? `Linked to: ${r.linkedName}` : "Scheduled manual reminder is now due."),
        priority: mappedPriority,
        category: "REMINDER",
        linkedSection,
        isSystemSmartAlert: false,
        soundType: "reminder",
        countryScope: r.countryScope || null,
        sourceKey: `reminder-due:${r.id}:${r.remindAt}`,
        actionTarget: {
          section: linkedSection,
          ...(r.linkedId ? { highlight: r.linkedId } : {}),
        },
      });
      if (created > 0) triggered += created;
    }

    r.lastTriggeredAt = nowIso;
    if (recurrence !== "ONCE") {
      r.remindAt = advanceReminderTimestamp(r.remindAt, recurrence);
    }
    r.updatedAt = nowIso;
  }

  return triggered;
}

export function normalizeNameForDup(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export function findDuplicateCandidate(
  store: ReturnType<typeof getStore>,
  params: {
    contentSha256?: string | null;
    passportNumber?: string | null;
    fullName?: string | null;
    dateOfBirth?: string | null;
    nationality?: string | null;
    excludeCandidateId?: string | null;
  }
): {
  candidate: ReturnType<typeof sanitizeCandidate>;
  reasonAr: string;
  reasonEn: string;
} | null {
  if (params.contentSha256) {
    const existingDoc = store.documents.find(
      (d) =>
        d.entityType === "CANDIDATE" &&
        d.docType === "CV" &&
        d.contentSha256 === params.contentSha256 &&
        (!params.excludeCandidateId || d.entityId !== params.excludeCandidateId)
    );
    if (existingDoc) {
      const existingCand = store.candidates.find((c) => c.id === existingDoc.entityId);
      if (existingCand) {
        return {
          candidate: sanitizeCandidate(existingCand),
          reasonAr: `ملف السيرة الذاتية مرفوع مسبقاً للمرشح ${existingCand.fullName} (${existingCand.code})`,
          reasonEn: `This exact CV file was already uploaded for candidate ${existingCand.fullName} (${existingCand.code})`,
        };
      }
    }
  }

  const cleanPass = (params.passportNumber || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (cleanPass.length >= 6 && !cleanPass.startsWith("AUTO")) {
    for (const c of store.candidates) {
      if (params.excludeCandidateId && c.id === params.excludeCandidateId) continue;
      try {
        const plain = decryptSensitiveField(c.encryptedPassport).trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
        if (plain && plain === cleanPass) {
          return {
            candidate: sanitizeCandidate(c),
            reasonAr: `رقم جواز السفر مسجل مسبقاً للمرشح ${c.fullName} (${c.code})`,
            reasonEn: `Passport number already belongs to candidate ${c.fullName} (${c.code})`,
          };
        }
      } catch {
        // Ignore decryption failure
      }
    }
  }

  if (params.fullName && params.fullName.trim().length >= 3) {
    const normName = normalizeNameForDup(params.fullName);
    const normNat = (params.nationality || "").trim().toLowerCase();
    for (const c of store.candidates) {
      if (params.excludeCandidateId && c.id === params.excludeCandidateId) continue;
      if (normalizeNameForDup(c.fullName) === normName) {
        const dobMatch = Boolean(params.dateOfBirth && c.dateOfBirth === params.dateOfBirth);
        const natMatch = Boolean(normNat && c.nationality.trim().toLowerCase() === normNat);
        if (dobMatch || natMatch) {
          return {
            candidate: sanitizeCandidate(c),
            reasonAr: `المرشح (${c.fullName} — ${c.code}) مسجل مسبقاً بنفس الاسم وبيانات الهوية`,
            reasonEn: `Candidate (${c.fullName} — ${c.code}) already exists with matching name and identity details`,
          };
        }
      }
    }
  }

  return null;
}

export function notifyProcedureStageChange(
  store: ReturnType<typeof getStore>,
  params: {
    actorName: string;
    candidateName: string;
    procedureCode: string;
    newStage: string;
    note?: string;
  }
): number {
  // Route specifically to General Manager, Supervisor, and Operations Manager
  const TARGET_ROLES = new Set(["General Manager", "Supervisor", "Operations Manager"]);
  const targetRoleIds = new Set(
    store.roles.filter((r) => TARGET_ROLES.has(r.name)).map((r) => r.id)
  );
  const recipientUserIds = store.users
    .filter(
      (u) =>
        !u.deletedAt &&
        u.status === "ACTIVE" &&
        u.roleIds.some((rid) => targetRoleIds.has(rid))
    )
    .map((u) => u.id);

  if (recipientUserIds.length === 0) return 0;

  const stageAr = PROCEDURE_STAGE_AR[params.newStage] || params.newStage;
  const stageEn = PROCEDURE_STAGE_EN[params.newStage] || params.newStage;
  const isUrgent = params.newStage === "FILE_CANCELLED" || params.newStage === "MEDICAL_FAILED";

  return createNotification({
    userIds: recipientUserIds,
    titleAr: `تحديث حالة إجراء (${params.procedureCode}) — ${params.candidateName}`,
    titleEn: `Procedure Status Update (${params.procedureCode}) — ${params.candidateName}`,
    bodyAr: `قام الموظف (${params.actorName}) بتحديث ملف المرشح/ـة (${params.candidateName} — ${params.procedureCode}) إلى الحالة الجديدة: «${stageAr}».${params.note ? ` ملاحظة: ${params.note}` : ""}`,
    bodyEn: `Employee (${params.actorName}) updated candidate (${params.candidateName} — ${params.procedureCode}) to status: "${stageEn}".${params.note ? ` Note: ${params.note}` : ""}`,
    priority: isUrgent ? "URGENT" : "HIGH",
    category: "PROCEDURE_UPDATE",
    linkedSection: "procedures",
  });
}

export function syncFinanceSmartAlerts(store: ReturnType<typeof getStore>): {
  createdCount: number;
  activeAlerts: Array<{
    id: string;
    type: "FINANCE_INVOICE_OVERDUE" | "FINANCE_QUOTE_EXPIRING" | "FINANCE_REVERSAL_ISSUED" | "FINANCE_PAYMENT_RECEIVED";
    severity: "URGENT" | "HIGH" | "MEDIUM";
    code: string;
    entityId: string;
    titleAr: string;
    titleEn: string;
    bodyAr: string;
    bodyEn: string;
    customerName: string;
    customerPhone: string | null;
    customerConsent: boolean;
    requestCode: string;
    amountSar: number;
    dueDate: string | null;
    createdAt: string;
  }>;
} {
  const now = Date.now();
  const dayKey = new Date(now).toISOString().slice(0, 10);
  const recipients = getFinanceAlertRecipientIds(store);
  let createdCount = 0;
  const activeAlerts: Array<{
    id: string;
    type: "FINANCE_INVOICE_OVERDUE" | "FINANCE_QUOTE_EXPIRING" | "FINANCE_REVERSAL_ISSUED" | "FINANCE_PAYMENT_RECEIVED";
    severity: "URGENT" | "HIGH" | "MEDIUM";
    code: string;
    entityId: string;
    titleAr: string;
    titleEn: string;
    bodyAr: string;
    bodyEn: string;
    customerName: string;
    customerPhone: string | null;
    customerConsent: boolean;
    requestCode: string;
    amountSar: number;
    dueDate: string | null;
    createdAt: string;
  }> = [];

  for (const inv of store.invoices) {
    if (inv.status === "PAID" || inv.status === "VOIDED" || inv.status === "REFUNDED") continue;
    const remaining = roundSar(Math.max(0, inv.totalAmountSar - inv.paidAmountSar));
    if (remaining <= 0.01) continue;
    const dueMs = Date.parse(inv.dueDate);
    if (!Number.isFinite(dueMs) || dueMs > now + 24 * 3600_000) continue;

    const isOverdue = dueMs < now;
    const cust = store.customers.find((c) => c.id === inv.customerId);
    const reqObj = store.requests.find((r) => r.id === inv.requestId);
    const customerName = cust?.companyName || cust?.fullName || "-";
    const requestCode = reqObj?.code || "-";
    const dueDateStr = inv.dueDate.slice(0, 10);

    const titleAr = isOverdue
      ? `فاتورة متأخرة السداد: ${inv.code}`
      : `فاتورة مستحقة اليوم: ${inv.code}`;
    const titleEn = isOverdue
      ? `Overdue Invoice: ${inv.code}`
      : `Invoice Due Today: ${inv.code}`;
    const bodyAr = `العميل ${customerName} (${requestCode}) — المتبقي ${remaining.toLocaleString("en-US")} ر.س، تاريخ الاستحقاق ${dueDateStr}.`;
    const bodyEn = `Client ${customerName} (${requestCode}) — Remaining ${remaining.toLocaleString("en-US")} SAR, due ${dueDateStr}.`;

    activeAlerts.push({
      id: `alert-inv-${inv.id}`,
      type: "FINANCE_INVOICE_OVERDUE",
      severity: isOverdue ? "URGENT" : "HIGH",
      code: inv.code,
      entityId: inv.id,
      titleAr,
      titleEn,
      bodyAr,
      bodyEn,
      customerName,
      customerPhone: cust?.phone || null,
      customerConsent: cust?.consentNotifications !== false,
      requestCode,
      amountSar: remaining,
      dueDate: inv.dueDate,
      createdAt: inv.dueDate,
    });

    if (recipients.length > 0) {
      createdCount += createNotification({
        userIds: recipients,
        titleAr,
        titleEn,
        bodyAr,
        bodyEn,
        priority: isOverdue ? "URGENT" : "HIGH",
        category: "FINANCE_INVOICE_OVERDUE",
        linkedSection: "finance",
        isSystemSmartAlert: true,
        sourceKey: `fin-inv-overdue:${inv.id}:${dayKey}`,
        actionTarget: { section: "finance", highlight: inv.code },
      });
    }
  }

  for (const q of store.quotes) {
    if (q.status === "ACCEPTED" || q.status === "REJECTED" || q.status === "EXPIRED" || q.convertedInvoiceId) {
      continue;
    }
    const validMs = Date.parse(q.validUntil);
    if (!Number.isFinite(validMs)) continue;
    const hoursLeft = (validMs - now) / 3600_000;
    if (hoursLeft <= 0 || hoursLeft > 48) continue;

    const cust = store.customers.find((c) => c.id === q.customerId);
    const reqObj = store.requests.find((r) => r.id === q.requestId);
    const customerName = cust?.companyName || cust?.fullName || "-";
    const requestCode = reqObj?.code || "-";
    const hrs = Math.max(1, Math.round(hoursLeft));

    const titleAr = `عرض سعر قارب على الانتهاء: ${q.code}`;
    const titleEn = `Quote Expiring Soon: ${q.code}`;
    const bodyAr = `ينتهي عرض السعر للعميل ${customerName} (${requestCode}) خلال ${hrs} ساعة بمبلغ ${q.amountSar.toLocaleString("en-US")} ر.س.`;
    const bodyEn = `Quote for ${customerName} (${requestCode}) expires in ${hrs}h (${q.amountSar.toLocaleString("en-US")} SAR).`;

    activeAlerts.push({
      id: `alert-quo-${q.id}`,
      type: "FINANCE_QUOTE_EXPIRING",
      severity: "MEDIUM",
      code: q.code,
      entityId: q.id,
      titleAr,
      titleEn,
      bodyAr,
      bodyEn,
      customerName,
      customerPhone: cust?.phone || null,
      customerConsent: cust?.consentNotifications !== false,
      requestCode,
      amountSar: q.amountSar,
      dueDate: q.validUntil,
      createdAt: q.createdAt,
    });

    if (recipients.length > 0) {
      createdCount += createNotification({
        userIds: recipients,
        titleAr,
        titleEn,
        bodyAr,
        bodyEn,
        priority: "MEDIUM",
        category: "FINANCE_QUOTE_EXPIRING",
        linkedSection: "finance",
        isSystemSmartAlert: true,
        sourceKey: `fin-quo-expiring:${q.id}:${dayKey}`,
        actionTarget: { section: "finance", highlight: q.code },
      });
    }
  }

  return { createdCount, activeAlerts };
}

export function syncOfficeDelayAlerts(store: ReturnType<typeof getStore>): {
  createdCount: number;
  delayedCount: number;
} {
  const settings = getExternalProcedureSettings(store);
  if (!settings.features.smartDelayAlertsEnabled) {
    return { createdCount: 0, delayedCount: 0 };
  }

  const nowMs = Date.now();
  let createdCount = 0;
  let delayedCount = 0;

  for (const proc of store.procedures) {
    if (proc.stage === "HANDED_OVER" || proc.stage === "CANCELLED" || proc.stage === "FILE_CANCELLED") continue;
    const sla = computeProcedureSlaMetrics(proc, settings, nowMs);
    const rep = store.users.find((u) => u.id === proc.representativeUserId);
    const cand = store.candidates.find((c) => c.id === proc.candidateId);
    const cust = store.customers.find((c) => c.id === proc.customerId);
    const stageAr = PROCEDURE_STAGE_AR[proc.stage] || proc.stage;
    const repName = rep?.fullName || "المندوب المسؤول";
    const candName = cand?.fullName || proc.code;
    const custName = cust ? cust.companyName || cust.fullName : "-";
    const recipients = getCountryScopedProcedureRecipients(
      store,
      cand?.nationality || null,
      [proc.representativeUserId]
    );

    if (sla.slaStatus === "OVERDUE") {
      delayedCount++;
      const daysElapsed = Math.max(1, sla.stageAgeDays);
      createdCount += createNotification({
        userIds: recipients,
        titleAr: `تأخر عن مدة المرحلة (${proc.code}) — ${candName}`,
        titleEn: `SLA Stage Delay Alert (${proc.code}) — ${candName}`,
        bodyAr: `تجاوز ملف المرشحة ${candName} (العميل: ${custName}) المدة المحددة لمرحلة "${stageAr}" (${sla.slaLimitDays} يوم) — مضى ${daysElapsed} يوم لدى المندوب (${repName}).`,
        bodyEn: `Candidate ${candName} (Client: ${custName}) exceeded SLA (${sla.slaLimitDays}d) in stage "${proc.stage}" (${daysElapsed}d elapsed, delegate: ${repName}).`,
        priority: proc.stage === "ARRIVED_PENDING_HANDOVER" || daysElapsed >= sla.slaLimitDays + 3 ? "URGENT" : "HIGH",
        category: "DELAY_ALERT",
        linkedSection: "procedures",
        isSystemSmartAlert: true,
        sourceKey: `delay:${proc.id}:${proc.stage}`,
        actionTarget: {
          section: "procedures",
          highlight: proc.code,
          reservationId: proc.reservationId,
        },
      });
    }

    if (sla.isUnresponsiveEscalated) {
      const managementIds = getCountryScopedProcedureRecipients(
        store,
        cand?.nationality || null,
        getRequestManagerUserIds(store, cand?.nationality || null)
      );
      createdCount += createNotification({
        userIds: managementIds,
        titleAr: `تصعيد: المندوب لا يرد (${proc.code}) — ${candName}`,
        titleEn: `Escalation: Delegate Unresponsive (${proc.code}) — ${candName}`,
        bodyAr: `تم إرسال ${sla.pingCountInStage} تذكيرات للمندوب (${repName}) على مرحلة "${stageAr}" للمرشحة ${candName} دون تحديث لأكثر من 24 ساعة. يُنصح بالتصعيد والتواصل المباشر مع المرشحة.`,
        bodyEn: `${sla.pingCountInStage} follow-up pings sent to delegate (${repName}) in stage "${proc.stage}" for ${candName} with >24h no update. Escalate or contact candidate directly.`,
        priority: "URGENT",
        category: "DELEGATE_NO_RESPONSE",
        linkedSection: "procedures",
        isSystemSmartAlert: true,
        sourceKey: `delegate-no-resp:${proc.id}:${proc.stage}`,
        actionTarget: {
          section: "procedures",
          highlight: proc.code,
          reservationId: proc.reservationId,
        },
      });
    }
  }

  return { createdCount, delayedCount };
}

export function syncMatchingSmartAlerts(store: ReturnType<typeof getStore>): {
  createdCount: number;
} {
  const nowMs = Date.now();
  const validityDays = Math.max(1, Number(store.office.settings.offerValidityDays || 5));
  let createdCount = 0;

  // 1. Offer Expiration Warning (within 24h or expired) & Upcoming WhatsApp Interviews
  for (const offer of store.offers) {
    if (!["OFFERED", "INTERVIEW_SCHEDULED"].includes(offer.status)) continue;
    const cand = store.candidates.find((c) => c.id === offer.candidateId);
    const cust = store.customers.find((c) => c.id === offer.customerId);
    const reqObj = store.requests.find((r) => r.id === offer.requestId);
    const candName = cand?.fullName || offer.code;
    const custName = cust ? cust.companyName || cust.fullName : "-";
    const countryRef = cand?.nationality || reqObj?.lineItems[0]?.nationality || null;

    const recipients = Array.from(
      new Set([
        offer.offeredByUserId,
        ...(reqObj?.assignedUserId ? [reqObj.assignedUserId] : []),
        ...getRequestManagerUserIds(store, countryRef),
      ])
    );

    const createdMs = new Date(offer.createdAt).getTime();
    const expiresAtIso =
      offer.expiresAt || new Date(createdMs + validityDays * 86_400_000).toISOString();
    const msLeft = new Date(expiresAtIso).getTime() - nowMs;

    if (msLeft <= 0) {
      createdCount += createNotification({
        userIds: recipients,
        titleAr: `انتهت صلاحية عرض مرشح (${offer.code}) — ${candName}`,
        titleEn: `Offer Expired (${offer.code}) — ${candName}`,
        bodyAr: `تجاوز العرض ${offer.code} للمرشح/ـة ${candName} لدى العميل ${custName} مدة الصلاحية المعتمدة (${validityDays} أيام). يرجى المتابعة الفورية أو تحرير العرض.`,
        bodyEn: `Offer ${offer.code} for ${candName} (Client: ${custName}) exceeded the ${validityDays}-day validity window. Follow up or release the offer.`,
        priority: "HIGH",
        category: "OFFER_EXPIRY",
        linkedSection: "matching",
        isSystemSmartAlert: true,
        sourceKey: `offer-expired:${offer.id}`,
        actionTarget: {
          section: "matching",
          tab: "offers",
          highlight: offer.code,
          offerId: offer.id,
        },
      });
    } else if (msLeft <= 24 * 3_600_000) {
      const hoursLeft = Math.max(1, Math.ceil(msLeft / 3_600_000));
      createdCount += createNotification({
        userIds: recipients,
        titleAr: `عرض يوشك على انتهاء الصلاحية (${offer.code})`,
        titleEn: `Offer Expiring Soon (${offer.code})`,
        bodyAr: `يتبقى قرابة ${hoursLeft} ساعة على انتهاء صلاحية العرض ${offer.code} للمرشح/ـة ${candName} لدى العميل ${custName}.`,
        bodyEn: `About ${hoursLeft}h remaining before offer ${offer.code} for ${candName} (${custName}) expires.`,
        priority: "MEDIUM",
        category: "OFFER_EXPIRY",
        linkedSection: "matching",
        isSystemSmartAlert: true,
        sourceKey: `offer-expiring-soon:${offer.id}`,
        actionTarget: {
          section: "matching",
          tab: "offers",
          highlight: offer.code,
          offerId: offer.id,
        },
      });
    }

    // 2. Upcoming WhatsApp Interview Reminder (within 24 hours ahead or 2h window)
    const linkedIntv = store.interviews.find((i) => i.offerId === offer.id);
    const scheduledAttempt = linkedIntv?.attempts.find((a) => a.status === "SCHEDULED");
    const scheduledIso = scheduledAttempt?.scheduledAt || offer.scheduledInterviewAt || null;
    if (scheduledIso) {
      const schedMs = new Date(scheduledIso).getTime();
      if (Number.isFinite(schedMs)) {
        const diffMs = schedMs - nowMs;
        if (diffMs >= -2 * 3_600_000 && diffMs <= 24 * 3_600_000) {
          const hrs = Math.max(0, Math.round(diffMs / 3_600_000));
          createdCount += createNotification({
            userIds: recipients,
            titleAr: `تذكير مقابلة واتساب قريبة (${offer.code}) — ${candName}`,
            titleEn: `Upcoming WhatsApp Interview (${offer.code}) — ${candName}`,
            bodyAr:
              diffMs <= 0
                ? `موعد مقابلة واتساب للعميل ${custName} مع المرشح/ـة ${candName} (${offer.code}) حان الآن. يرجى التأكيد والمتابعة.`
                : `مقابلة واتساب مجدولة للعميل ${custName} مع المرشح/ـة ${candName} (${offer.code}) خلال ${hrs} ساعة.`,
            bodyEn:
              diffMs <= 0
                ? `Scheduled WhatsApp interview for ${custName} with ${candName} (${offer.code}) is starting now.`
                : `WhatsApp interview for ${custName} with ${candName} (${offer.code}) is scheduled in ${hrs}h.`,
            priority: "HIGH",
            category: "INTERVIEW_REMINDER",
            linkedSection: "matching",
            isSystemSmartAlert: true,
            sourceKey: `intv-upcoming:${offer.id}:${scheduledIso.slice(0, 16)}`,
            actionTarget: {
              section: "matching",
              tab: "offers",
              highlight: offer.code,
              offerId: offer.id,
            },
          });
        }
      }
    }
  }

  // 3. Handover Readiness Alerts (ARRIVED_PENDING_HANDOVER)
  for (const proc of store.procedures) {
    if (proc.stage !== "ARRIVED_PENDING_HANDOVER") continue;
    const rv = store.reservations.find((r) => r.id === proc.reservationId);
    if (!rv || rv.status !== "ACTIVE") continue;
    const cand = store.candidates.find((c) => c.id === proc.candidateId);
    const cust = store.customers.find((c) => c.id === proc.customerId);
    const reqObj = store.requests.find((r) => r.id === proc.requestId);
    const countryRef = cand?.nationality || null;

    const recipients = Array.from(
      new Set([
        proc.representativeUserId,
        ...(reqObj?.assignedUserId ? [reqObj.assignedUserId] : []),
        ...getRequestManagerUserIds(store, countryRef),
      ])
    );

    createdCount += createNotification({
      userIds: recipients,
      titleAr: `جاهز لمحضر التسليم (${proc.code}) — ${cand?.fullName || rv.code}`,
      titleEn: `Ready for Handover Minutes (${proc.code}) — ${cand?.fullName || rv.code}`,
      bodyAr: `وصل المرشح/ـة ${cand?.fullName || ""} المرتبط بالحجز ${rv.code} للعميل ${
        cust ? cust.companyName || cust.fullName : "-"
      } وبانتظار توثيق محضر التسليم الرسمي.`,
      bodyEn: `Candidate ${cand?.fullName || ""} (${rv.code}, Client: ${
        cust ? cust.companyName || cust.fullName : "-"
      }) has arrived and awaits signed handover minutes.`,
      priority: "HIGH",
      category: "HANDOVER_READY",
      linkedSection: "procedures",
      isSystemSmartAlert: true,
      sourceKey: `handover-ready:${proc.id}`,
      actionTarget: {
        section: "procedures",
        highlight: proc.code,
        reservationId: rv.id,
      },
    });
  }

  return { createdCount };
}

export function getInterviewFeatures(store: ReturnType<typeof getStore>): InterviewFeatureFlags {
  return {
    ...DEFAULT_INTERVIEW_FEATURES,
    ...(store.office?.settings?.interviewFeatures || {}),
  };
}

export interface InterviewConflictItem {
  interviewId: string;
  offerCode: string;
  candidateName: string;
  customerName: string;
  scheduledAt: string;
  conflictType: "CLIENT" | "CANDIDATE" | "DELEGATE";
  diffMinutes: number;
}

export function findInterviewScheduleConflicts(
  store: ReturnType<typeof getStore>,
  params: {
    scheduledAt: string;
    customerId: string;
    candidateId: string;
    delegateWhatsappPhone?: string | null;
    excludeInterviewId?: string;
    additionalBusySlots?: Array<{ scheduledAt: string; customerId: string; candidateId: string; delegateWhatsappPhone?: string | null }>;
  }
): { conflicts: InterviewConflictItem[]; suggestedSlot: string | null } {
  const targetMs = new Date(params.scheduledAt).getTime();
  if (!Number.isFinite(targetMs)) {
    return { conflicts: [], suggestedSlot: null };
  }
  const normalizedDelegate = params.delegateWhatsappPhone
    ? normalizeToE164(params.delegateWhatsappPhone) || params.delegateWhatsappPhone.trim()
    : null;

  const checkAtMs = (ms: number): InterviewConflictItem[] => {
    const found: InterviewConflictItem[] = [];
    const windowMs = 30 * 60 * 1000;
    for (const iv of store.interviews) {
      if (params.excludeInterviewId && iv.id === params.excludeInterviewId) continue;
      const active = iv.attempts.find((a) => a.status === "SCHEDULED");
      if (!active) continue;
      const ivMs = new Date(active.scheduledAt).getTime();
      if (!Number.isFinite(ivMs)) continue;
      const diffMs = Math.abs(ivMs - ms);
      if (diffMs >= windowMs) continue;

      const sameClient = iv.customerId === params.customerId;
      const sameCandidate = iv.candidateId === params.candidateId;
      const activeDelegate = active.delegateWhatsappPhone
        ? normalizeToE164(active.delegateWhatsappPhone) || active.delegateWhatsappPhone.trim()
        : null;
      const sameDelegate = Boolean(normalizedDelegate && activeDelegate && normalizedDelegate === activeDelegate);

      if (!sameClient && !sameCandidate && !sameDelegate) continue;
      const offer = store.offers.find((o) => o.id === iv.offerId);
      const cand = store.candidates.find((c) => c.id === iv.candidateId);
      const cust = store.customers.find((c) => c.id === iv.customerId);
      found.push({
        interviewId: iv.id,
        offerCode: offer?.code || "-",
        candidateName: cand?.fullName || "-",
        customerName: cust ? cust.companyName || cust.fullName : "-",
        scheduledAt: active.scheduledAt,
        conflictType: sameCandidate ? "CANDIDATE" : sameClient ? "CLIENT" : "DELEGATE",
        diffMinutes: Math.round(diffMs / 60_000),
      });
    }
    if (params.additionalBusySlots) {
      for (const extra of params.additionalBusySlots) {
        const exMs = new Date(extra.scheduledAt).getTime();
        if (!Number.isFinite(exMs)) continue;
        const diffMs = Math.abs(exMs - ms);
        if (diffMs >= windowMs) continue;
        if (extra.customerId === params.customerId || extra.candidateId === params.candidateId) {
          found.push({
            interviewId: "batch-slot",
            offerCode: "BATCH",
            candidateName: "-",
            customerName: "-",
            scheduledAt: extra.scheduledAt,
            conflictType: extra.candidateId === params.candidateId ? "CANDIDATE" : "CLIENT",
            diffMinutes: Math.round(diffMs / 60_000),
          });
        }
      }
    }
    return found;
  };

  const conflicts = checkAtMs(targetMs);
  if (conflicts.length === 0) {
    return { conflicts: [], suggestedSlot: null };
  }

  let suggestedSlot: string | null = null;
  for (let step = 1; step <= 48; step++) {
    const candidateMs = targetMs + step * 30 * 60 * 1000;
    if (checkAtMs(candidateMs).length === 0) {
      suggestedSlot = new Date(candidateMs).toISOString();
      break;
    }
  }
  return { conflicts, suggestedSlot };
}

export function buildSafeCandidateInterviewMarkdown(cand: CandidateRecord | undefined): string {
  if (!cand) return "";
  const lines: string[] = [
    `# ${cand.fullName}`,
    `## البيانات الأساسية`,
    `- رمز المرشحة: ${cand.code}`,
    `- الجنسية: ${cand.nationality}`,
    `- المهنة: ${cand.profession}`,
    `- العمر: ${cand.age} سنة`,
    `- الديانة: ${cand.religion}`,
    `- سنوات الخبرة: ${cand.experienceYears} سنوات`,
    `- خبرة الخليج: ${cand.gccExperience ? "نعم — لديها خبرة خليجية سابقة" : "لا — خبرة جديدة / غير خليجية"}`,
    `- الراتب المتوقع: ${cand.expectedSalarySar} ريال سعودي`,
    `- الحالة الطبية: ${cand.medicalStatus === "FIT" ? "لائقة طبياً" : cand.medicalStatus === "UNFIT" ? "غير لائقة" : "قيد الانتظار"}`,
    `- الفيديو التعريفي: ${cand.hasVideo ? "متوفر للمراجعة" : "غير مرفق حالياً"}`,
  ];
  if (cand.heightCm || cand.weightKg) {
    lines.push(
      `- الطول والوزن: ${cand.heightCm ? `${cand.heightCm} سم` : "-"} / ${cand.weightKg ? `${cand.weightKg} كجم` : "-"}`
    );
  }
  if (cand.skills.length > 0) {
    lines.push("", `## المهارات والكفاءات`);
    for (const sk of cand.skills) {
      lines.push(`- ${sk}`);
    }
  }
  if (cand.internalInterviewScore !== null || cand.internalInterviewNotes) {
    lines.push("", `## تقييم المقابلة الداخلية`);
    if (cand.internalInterviewScore !== null) {
      lines.push(`- التقييم الداخلي: ${cand.internalInterviewScore} / 100`);
    }
    if (cand.internalInterviewNotes) {
      lines.push(`- ملاحظات المقابلة الداخلية: ${cand.internalInterviewNotes}`);
    }
  }
  return lines.join("\n");
}

export function syncInterviewSmartAlerts(store: ReturnType<typeof getStore>): { createdCount: number } {
  const features = getInterviewFeatures(store);
  if (!features.smartRemindersEnabled) {
    return { createdCount: 0 };
  }
  let createdCount = 0;
  const nowMs = Date.now();

  for (const iv of store.interviews) {
    const offer = store.offers.find((o) => o.id === iv.offerId);
    if (!offer || ["ACCEPTED_BY_CUSTOMER", "COMPLETED", "CANCELLED", "AUTO_SUPERSEDED"].includes(offer.status)) {
      continue;
    }
    const cand = store.candidates.find((c) => c.id === iv.candidateId);
    const cust = store.customers.find((c) => c.id === iv.customerId);
    const custName = cust ? cust.companyName || cust.fullName : "-";
    const candName = cand?.fullName || "-";
    const recipients = getInterviewAlertRecipients(store, iv.coordinatorUserId, cand?.nationality);
    if (recipients.length === 0) continue;

    const latestAttempt = iv.attempts[0];
    if (!latestAttempt) continue;
    const schedMs = new Date(latestAttempt.scheduledAt).getTime();

    // (a) 30-min pre-interview reminder
    if (latestAttempt.status === "SCHEDULED" && Number.isFinite(schedMs)) {
      const minsUntil = (schedMs - nowMs) / 60_000;
      if (minsUntil > 0 && minsUntil <= 30) {
        createdCount += createNotification({
          userIds: recipients,
          titleAr: `تذكير: مقابلة بعد ${Math.max(1, Math.round(minsUntil))} دقيقة — ${candName}`,
          titleEn: `Reminder: Interview in ${Math.max(1, Math.round(minsUntil))} min — ${candName}`,
          bodyAr: `موعد مقابلة العرض ${offer.code} للعميل (${custName}) مع المرشحة (${candName}) يقترب. جهّز رابط الاتصال وتأكيد الحضور.`,
          bodyEn: `Interview for offer ${offer.code} (Client: ${custName}, Candidate: ${candName}) starts soon.`,
          priority: "URGENT",
          category: "INTERVIEW_PRE_30M",
          linkedSection: "interviews",
          isSystemSmartAlert: true,
          sourceKey: `interview-pre30:${latestAttempt.id}`,
          actionTarget: { section: "interviews", highlight: offer.code, offerId: offer.id },
        });
      }

      // (b) Overdue interview awaiting outcome (> 30 mins past scheduled time)
      if (nowMs - schedMs >= 30 * 60_000) {
        createdCount += createNotification({
          userIds: recipients,
          titleAr: `مقابلة بانتظار تسجيل النتيجة (${offer.code}) — ${candName}`,
          titleEn: `Interview Awaiting Outcome (${offer.code}) — ${candName}`,
          bodyAr: `تجاوز موعد مقابلة العميل (${custName}) مع المرشحة (${candName}) أكثر من 30 دقيقة ولم تُسجّل النتيجة بعد.`,
          bodyEn: `Scheduled interview for ${custName} with ${candName} passed 30+ minutes ago with no outcome recorded.`,
          priority: "HIGH",
          category: "INTERVIEW_OVERDUE_OUTCOME",
          linkedSection: "interviews",
          isSystemSmartAlert: true,
          sourceKey: `interview-overdue:${latestAttempt.id}`,
          actionTarget: { section: "interviews", highlight: offer.code, offerId: offer.id },
        });
      }
    }

    // (c) 24-hour follow-up nudge for PENDING_DECISION
    if (latestAttempt.status === "PENDING_DECISION") {
      const refMs = new Date(offer.updatedAt || latestAttempt.createdAt).getTime();
      if (Number.isFinite(refMs) && nowMs - refMs >= 24 * 3600_000) {
        createdCount += createNotification({
          userIds: recipients,
          titleAr: `متابعة قرار العميل بعد 24 ساعة (${offer.code}) — ${custName}`,
          titleEn: `24h Client Decision Follow-Up (${offer.code}) — ${custName}`,
          bodyAr: `مضت أكثر من 24 ساعة على مقابلة المرشحة (${candName}) للعميل (${custName}) بحالة «بانتظار قرار العميل». يُنصح بالتواصل لتحديث النتيجة.`,
          bodyEn: `Over 24 hours elapsed since ${candName}'s interview for ${custName} (Pending Decision). Please follow up.`,
          priority: "HIGH",
          category: "INTERVIEW_FOLLOWUP_24H",
          linkedSection: "interviews",
          isSystemSmartAlert: true,
          sourceKey: `interview-followup24:${latestAttempt.id}`,
          actionTarget: { section: "interviews", highlight: offer.code, offerId: offer.id },
        });
      }
    }

    // (d) No-Show 2-hour retry reminder
    if (features.noShowRetryEnabled && latestAttempt.status === "NO_SHOW" && latestAttempt.nextFollowUpAt) {
      const followUpMs = new Date(latestAttempt.nextFollowUpAt).getTime();
      if (Number.isFinite(followUpMs) && nowMs >= followUpMs) {
        createdCount += createNotification({
          userIds: recipients,
          titleAr: `حان موعد إعادة محاولة المقابلة (${offer.code}) — ${candName}`,
          titleEn: `Time to Retry No-Show Interview (${offer.code}) — ${candName}`,
          bodyAr: `مرّت ساعتان على عدم الرد في مقابلة العميل (${custName}) مع المرشحة (${candName}) — المحاولة #${latestAttempt.noShowCount || latestAttempt.attemptNumber}. يمكنك إعادة الجدولة أو الاتصال مجدداً.`,
          bodyEn: `2-hour follow-up window reached for No-Show interview (${offer.code}, ${custName} / ${candName}).`,
          priority: "HIGH",
          category: "INTERVIEW_NO_SHOW_RETRY",
          linkedSection: "interviews",
          isSystemSmartAlert: true,
          sourceKey: `interview-noshow-retry:${latestAttempt.id}`,
          actionTarget: { section: "interviews", highlight: offer.code, offerId: offer.id },
        });
      }
    }
  }

  return { createdCount };
}

export function notifyInterviewEvent(
  store: ReturnType<typeof getStore>,
  params: {
    coordinatorUserId: string;
    titleAr: string;
    titleEn: string;
    bodyAr: string;
    bodyEn: string;
    priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
    countryFilter?: string | null;
    actionTarget?: NotificationActionTarget;
  }
): void {
  const recipients = getInterviewAlertRecipients(store, params.coordinatorUserId, params.countryFilter);

  createNotification({
    userIds: recipients,
    titleAr: params.titleAr,
    titleEn: params.titleEn,
    bodyAr: params.bodyAr,
    bodyEn: params.bodyEn,
    priority: params.priority || "MEDIUM",
    category: "INTERVIEW_REMINDER",
    linkedSection: "interviews",
    isSystemSmartAlert: true,
    actionTarget: params.actionTarget,
  });
}

export function readOptionalDeleteReason(req: Request): string | null {
  const fromBody = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
  const fromQuery = typeof req.query?.reason === "string" ? req.query.reason.trim() : "";
  const raw = fromBody || fromQuery;
  return raw ? raw.slice(0, 300) : null;
}

export function getReportSettings(store: ReturnType<typeof getStore>): ReportSettings {
  const saved = store.office?.settings?.reportSettings;
  return {
    features: {
      ...DEFAULT_REPORT_FEATURES,
      ...(saved?.features || {}),
    },
    defaultLetterheadFooterAr:
      saved?.defaultLetterheadFooterAr?.trim() || DEFAULT_REPORT_SETTINGS.defaultLetterheadFooterAr,
    defaultLetterheadFooterEn:
      saved?.defaultLetterheadFooterEn?.trim() || DEFAULT_REPORT_SETTINGS.defaultLetterheadFooterEn,
  };
}

export function moveToRecycleBin(
  store: ReturnType<typeof getStore>,
  params: {
    entityType: RecycleBinEntityType;
    entityId: string;
    displayTitle: string;
    displaySubtitle: string;
    deletionReason?: string | null;
    countryHint?: string | null;
    deletedByUserId: string;
    deletedByName: string;
    payload: Record<string, unknown>;
  }
): RecycleBinItem {
  const item: RecycleBinItem = {
    id: crypto.randomUUID(),
    entityType: params.entityType,
    entityId: params.entityId,
    displayTitle: params.displayTitle,
    displaySubtitle: sanitizeRecycleSubtitle(params.displaySubtitle),
    deletionReason: params.deletionReason ? params.deletionReason.trim().slice(0, 300) : null,
    countryHint:
      params.countryHint !== undefined
        ? params.countryHint
        : inferRecycleItemCountryHint(params.entityType, params.payload, store),
    deletedByUserId: params.deletedByUserId,
    deletedByName: params.deletedByName,
    deletedAt: new Date().toISOString(),
    payload: params.payload,
  };
  if (!Array.isArray(store.recycleBin)) store.recycleBin = [];
  store.recycleBin.unshift(item);
  if (store.recycleBin.length > 500) store.recycleBin.length = 500;
  return item;
}

export function enqueueOutbox(params: {
  channel: "WHATSAPP" | "SMS";
  phone: string;
  templateCode: string;
  safePreview: string;
  dedupeKey: string;
  recipientUserId?: string | null;
}): void {
  assertSafeNotificationPayload(params.safePreview);
  const store = getStore();
  if (store.outbox.some((m) => m.dedupeKey === params.dedupeKey)) return;
  const e164 = normalizeToE164(params.phone);
  if (!e164) return;
  store.outbox.unshift({
    id: crypto.randomUUID(),
    channel: params.channel,
    recipientPhoneE164: e164,
    recipientUserId: params.recipientUserId ?? null,
    templateCode: params.templateCode,
    safePreview: params.safePreview,
    status: "PENDING",
    attempts: 0,
    maxAttempts: 3,
    nextAttemptAt: new Date().toISOString(),
    leaseExpiresAt: null,
    lastError: null,
    dedupeKey: params.dedupeKey,
    createdAt: new Date().toISOString(),
  });
}

