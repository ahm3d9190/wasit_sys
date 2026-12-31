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
  getNotificationSettings,
  resolveNotificationSoundType,
  createNotification,
  processDueManualReminders,
  syncOfficeDelayAlerts,
  syncMatchingSmartAlerts,
  syncInterviewSmartAlerts,
  readOptionalDeleteReason,
  moveToRecycleBin,
} from "../helpers/domainHelpers.ts";
import { dispatchEventNotification } from "../services/webPushService.ts";
import { isPostgresConfigured } from "../db/postgresPool.ts";
import {
  pollNotificationsFromPostgres,
  resolveNotificationScopeHintsFromPostgres,
} from "../db/postgresPersistence.ts";

export function registerNotificationRoutes(router: express.Router): void {
  // Notifications Center, Office-Wide Delay Alerts, Audio Policy & Manual Reminders
  // -------------------------------------------------------------------------
  let lastSmartSlaPollAtMs = 0;

  const canManageNotificationSettings = (auth: AuthContext): boolean => {
    if (auth.isOwner) return true;
    return hasAnyPermission(auth, ["settings:notifications:manage", "notifications:settings:manage", "office:manage"]);
  };

  const canAssignRemindersToStaff = (auth: AuthContext, store: DatabaseState): boolean => {
    if (auth.isOwner) return true;
    if (hasAnyPermission(auth, ["notifications:settings:manage", "office:manage", "employees:view"])) return true;
    const roleNames = store.roles
      .filter((r) => auth.user.roleIds.includes(r.id))
      .map((r) => r.name);
    return roleNames.some((n) => ["General Manager", "Operations Manager", "Supervisor"].includes(n));
  };

  const inferCountryScopeFromRecord = (
    store: DatabaseState,
    linkedType: ReminderLinkedType,
    linkedId: string | null | undefined
  ): string | null => {
    if (!linkedId) return null;
    if (linkedType === "CANDIDATE") {
      return store.candidates.find((c) => c.id === linkedId)?.nationality || null;
    }
    if (linkedType === "REQUEST") {
      const r = store.requests.find((x) => x.id === linkedId);
      return r?.lineItems?.[0]?.nationality || null;
    }
    if (linkedType === "PROCEDURE") {
      const p = store.procedures.find((x) => x.id === linkedId);
      if (!p) return null;
      return store.candidates.find((c) => c.id === p.candidateId)?.nationality || null;
    }
    return null;
  };

  const isNotificationVisibleForScope = (
    n: DatabaseState["notifications"][number],
    store: DatabaseState,
    auth: AuthContext,
    countryScope: string | null
  ): boolean => {
    // Enforce section-level RBAC visibility so users never receive notifications for restricted sections
    const vis = computeModuleVisibility(auth.permissions, auth.isOwner);
    const targetSec = (n.actionTarget?.section || n.linkedSection || "") as keyof typeof vis | "notifications" | "";
    if (targetSec && targetSec !== "notifications" && targetSec in vis) {
      if (!vis[targetSec as keyof typeof vis]) return false;
    }

    if (!countryScope) return true;
    if (n.countryScope) return matchesCountryScope(n.countryScope, countryScope);
    // If linked to a specific candidate/procedure/request, verify its country scope
    const hl = n.actionTarget?.highlight;
    if (hl) {
      const cand = store.candidates.find((c) => c.id === hl || c.code === hl);
      if (cand) return matchesCountryScope(cand.nationality, countryScope);
      const proc = store.procedures.find((p) => p.id === hl || p.code === hl);
      if (proc) {
        const procCand = store.candidates.find((c) => c.id === proc.candidateId);
        if (procCand) return matchesCountryScope(procCand.nationality, countryScope);
      }
      const reqObj = store.requests.find((r) => r.id === hl || r.code === hl);
      if (reqObj) return reqObj.lineItems.some((li) => matchesCountryScope(li.nationality, countryScope));
    }
    return true;
  };

  const sanitizeNotificationForClient = (
    n: DatabaseState["notifications"][number],
    auth: AuthContext
  ) => {
    const masking = getEffectiveFieldMasking(auth);
    const cleanActionTarget = n.actionTarget ? { ...n.actionTarget } : undefined;
    if (cleanActionTarget && masking.hideClientPhones && cleanActionTarget.whatsappPhone) {
      cleanActionTarget.whatsappPhone = maskPhoneValue(cleanActionTarget.whatsappPhone);
    }
    return {
      ...n,
      titleAr: sanitizeArabicNotificationText(n.titleAr),
      bodyAr: sanitizeArabicNotificationText(n.bodyAr),
      soundType:
        n.soundType ||
        resolveNotificationSoundType({
          priority: n.priority,
          category: n.category,
        }),
      ...(cleanActionTarget ? { actionTarget: cleanActionTarget } : {}),
      phoneMasked: masking.hideClientPhones,
    };
  };

  const sanitizeOutboxForClient = (
    msg: DatabaseState["outbox"][number],
    auth: AuthContext
  ) => {
    const masking = getEffectiveFieldMasking(auth);
    const maskedPhone = masking.hideClientPhones
      ? msg.recipientPhoneE164
        ? maskPhoneValue(msg.recipientPhoneE164)
        : null
      : msg.recipientPhoneE164;
    return {
      ...msg,
      recipientPhoneE164: maskedPhone,
      templateLabelAr: getOutboxTemplateLabelAr(msg.templateCode),
      safePreview: sanitizeArabicNotificationText(msg.safePreview),
      phoneMasked: masking.hideClientPhones,
    };
  };

  const unsnoozeExpiredForUser = (store: DatabaseState, userId: string): boolean => {
    const nowMs = Date.now();
    let changed = false;
    for (const n of store.notifications) {
      if (n.userId !== userId || !n.snoozedUntil) continue;
      if (new Date(n.snoozedUntil).getTime() <= nowMs) {
        n.snoozedUntil = null;
        n.isRead = false;
        changed = true;
      }
    }
    return changed;
  };

  const isNotificationVisibleForDirectPoll = (
    n: DatabaseState["notifications"][number],
    auth: AuthContext,
    countryScope: string | null,
    scopeHints: Map<string, string>
  ): boolean => {
    const vis = computeModuleVisibility(auth.permissions, auth.isOwner);
    const targetSec = (n.actionTarget?.section || n.linkedSection || "") as keyof typeof vis | "notifications" | "";
    if (targetSec && targetSec !== "notifications" && targetSec in vis) {
      if (!vis[targetSec as keyof typeof vis]) return false;
    }

    if (!countryScope) return true;
    if (n.countryScope) return matchesCountryScope(n.countryScope, countryScope);
    const hl = n.actionTarget?.highlight;
    if (hl && scopeHints.has(hl)) {
      return matchesCountryScope(scopeHints.get(hl), countryScope);
    }
    return true;
  };

  // Lightweight background poll for Global Audio Notification Engine & Header Bell Dropdown
  router.get("/notifications/poll", requireAuth, async (req, res, next) => {
    try {
      const countryScope = getEffectiveCountryScope(req.auth!);

      if (isPostgresConfigured()) {
        const pgPoll = await pollNotificationsFromPostgres({
          userId: req.auth!.userId,
          userInAppEnabled: req.auth!.user.notificationPrefs?.inApp !== false,
          limit: 250,
        });
        const settings: NotificationSystemSettings =
          pgPoll.notificationSettings || createDefaultNotificationSettings();

        let scopeHints = new Map<string, string>();
        if (countryScope) {
          const missingTokens = pgPoll.notifications
            .filter((n) => !n.countryScope && Boolean(n.actionTarget?.highlight))
            .map((n) => n.actionTarget!.highlight!)
            .filter(Boolean);
          if (missingTokens.length > 0) {
            scopeHints = await resolveNotificationScopeHintsFromPostgres(missingTokens);
          }
        }

        const activeNotifications = pgPoll.notifications
          .filter((n) => isNotificationVisibleForDirectPoll(n, req.auth!, countryScope, scopeHints))
          .map((n) => sanitizeNotificationForClient(n, req.auth!))
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

        const unreadItems = activeNotifications.filter((n) => !n.isRead);
        res.json({
          unreadCount: unreadItems.length,
          dueTriggeredCount: pgPoll.dueTriggeredCount,
          recentNotifications: activeNotifications.slice(0, 8),
          unreadNotifications: unreadItems.slice(0, 12).map((n) => ({
            id: n.id,
            soundType: n.soundType,
            priority: n.priority,
            titleAr: n.titleAr,
            bodyAr: n.bodyAr,
            category: n.category,
            createdAt: n.createdAt,
          })),
          notificationSettings: settings,
        });
        return;
      }

      const store = getStore();
      const settings = getNotificationSettings(store);
      const intervalMs = Math.max(5, Math.min(180, settings.slaCheckIntervalMinutes || 15)) * 60_000;
      const nowMs = Date.now();
      let dirty = false;

      if (nowMs - lastSmartSlaPollAtMs >= intervalMs) {
        lastSmartSlaPollAtMs = nowMs;
        const d = syncOfficeDelayAlerts(store);
        const m = syncMatchingSmartAlerts(store);
        const iv = syncInterviewSmartAlerts(store);
        if (d.createdCount > 0 || m.createdCount > 0 || iv.createdCount > 0) dirty = true;
      }

      const dueTriggeredCount = processDueManualReminders(store);
      if (dueTriggeredCount > 0) dirty = true;
      if (unsnoozeExpiredForUser(store, req.auth!.userId)) dirty = true;
      if (dirty) saveStore();

      const activeNotifications = store.notifications
        .filter((n) => {
          if (n.userId !== req.auth!.userId) return false;
          if (n.snoozedUntil && new Date(n.snoozedUntil).getTime() > nowMs) return false;
          return isNotificationVisibleForScope(n, store, req.auth!, countryScope);
        })
        .map((n) => sanitizeNotificationForClient(n, req.auth!))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      const unreadItems = activeNotifications.filter((n) => !n.isRead);
      res.json({
        unreadCount: unreadItems.length,
        dueTriggeredCount,
        recentNotifications: activeNotifications.slice(0, 8),
        unreadNotifications: unreadItems.slice(0, 12).map((n) => ({
          id: n.id,
          soundType: n.soundType,
          priority: n.priority,
          titleAr: n.titleAr,
          bodyAr: n.bodyAr,
          category: n.category,
          createdAt: n.createdAt,
        })),
        notificationSettings: settings,
      });
    } catch (err) {
      if (err instanceof AppError) {
        next(err);
        return;
      }
      const rawMsg = err instanceof Error ? err.message : String(err);
      const scrubbed = rawMsg.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[REDACTED_DB_URI]");
      console.error("[WASIT NOTIFICATIONS POLL] Error:", scrubbed);
      res.status(503).json({
        error: "تعذر تحديث الإشعارات مؤقتاً — يرجى المحاولة بعد لحظات",
        code: "NOTIFICATIONS_POLL_UNAVAILABLE",
        degraded: true,
      });
    }
  });

  router.get("/notifications", requireAuth, (req, res) => {
    const store = getStore();
    const settings = getNotificationSettings(store);
    const delaySync = syncOfficeDelayAlerts(store);
    const matchingSync = syncMatchingSmartAlerts(store);
    const interviewSync = syncInterviewSmartAlerts(store);
    const dueTriggered = processDueManualReminders(store);
    const unsnoozed = unsnoozeExpiredForUser(store, req.auth!.userId);
    if (
      delaySync.createdCount > 0 ||
      matchingSync.createdCount > 0 ||
      interviewSync.createdCount > 0 ||
      dueTriggered > 0 ||
      unsnoozed
    ) {
      saveStore();
    }

    const nowMs = Date.now();
    const countryScope = getEffectiveCountryScope(req.auth!);
    const masking = getEffectiveFieldMasking(req.auth!);
    const myNotifications = store.notifications
      .filter((n) => {
        if (n.userId !== req.auth!.userId) return false;
        if (n.snoozedUntil && new Date(n.snoozedUntil).getTime() > nowMs) return false;
        return isNotificationVisibleForScope(n, store, req.auth!, countryScope);
      })
      .map((n) => sanitizeNotificationForClient(n, req.auth!))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const snoozedCount = store.notifications.filter(
      (n) =>
        n.userId === req.auth!.userId &&
        Boolean(n.snoozedUntil && new Date(n.snoozedUntil).getTime() > nowMs)
    ).length;

    const myReminders = (store.reminders || []).filter((r) => {
      const isMineOrAssigned =
        r.userId === req.auth!.userId || r.assignedToUserId === req.auth!.userId;
      if (!isMineOrAssigned) return false;
      if (countryScope && r.countryScope && !matchesCountryScope(r.countryScope, countryScope)) {
        return false;
      }
      return true;
    });

    const canSeeOutbox = hasAnyPermission(req.auth!, ["office:view", "audit:view", "settings:view"]);
    const filteredOutbox = canSeeOutbox
      ? store.outbox
          .filter((msg) => {
            if (!countryScope) return true;
            if (!msg.countryScope) return true;
            return matchesCountryScope(msg.countryScope, countryScope);
          })
          .map((msg) => sanitizeOutboxForClient(msg, req.auth!))
      : [];

    const allowAssign = canAssignRemindersToStaff(req.auth!, store);
    const staffOptions = allowAssign
      ? store.users
          .filter((u) => u.status === "ACTIVE" && !u.deletedAt)
          .map((u) => {
            const isOwnerUser = store.office.ownerId === u.id;
            const roleNames = store.roles
              .filter((r) => u.roleIds.includes(r.id))
              .map((r) => r.displayNameAr || r.name);
            return {
              id: u.id,
              fullName: u.fullName,
              roleLabel: isOwnerUser ? "مالك المكتب" : roleNames.join(" · ") || "موظف",
            };
          })
      : [];

    res.json({
      notifications: myNotifications,
      snoozedCount,
      outbox: filteredOutbox,
      reminders: myReminders,
      delayedProceduresCount: delaySync.delayedCount,
      notificationSettings: settings,
      canManageSettings: canManageNotificationSettings(req.auth!),
      canAssignStaff: allowAssign,
      phoneMasked: masking.hideClientPhones,
      countryScope,
      staffOptions,
      customers: store.customers.map((c) => ({
        id: c.id,
        code: c.code,
        name: c.companyName || c.fullName,
      })),
      candidates: store.candidates
        .filter((c) => !countryScope || matchesCountryScope(c.nationality, countryScope))
        .map((c) => ({
          id: c.id,
          code: c.code,
          name: c.fullName,
        })),
      requests: store.requests
        .filter((r) => isRequestInCountryScope(r, req.auth!))
        .map((r) => {
          const cust = store.customers.find((c) => c.id === r.customerId);
          return {
            id: r.id,
            code: r.code,
            name: `${r.code} — ${cust?.companyName || cust?.fullName || "عميل"}`,
          };
        }),
      procedures: store.procedures
        .filter((p) => {
          if (!countryScope) return true;
          const cand = store.candidates.find((c) => c.id === p.candidateId);
          return !cand || matchesCountryScope(cand.nationality, countryScope);
        })
        .map((p) => {
          const cand = store.candidates.find((c) => c.id === p.candidateId);
          return {
            id: p.id,
            code: p.code,
            name: `${p.code} — ${cand?.fullName || "مرشح"}`,
          };
        }),
      invoices: masking.hideFinancialAmounts
        ? []
        : store.invoices.map((inv) => {
            const cust = store.customers.find((c) => c.id === inv.customerId);
            return {
              id: inv.id,
              code: inv.code,
              name: `${inv.code} — ${cust?.companyName || cust?.fullName || "فاتورة"}`,
            };
          }),
    });
  });

  router.post("/notifications/scan-delays", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, [
        "external:procedures:view",
        "external:procedures:manage",
        "office:view",
        "office:manage",
      ]);
      const store = getStore();
      const result = syncOfficeDelayAlerts(store);
      const dueTriggered = processDueManualReminders(store);
      if (result.createdCount > 0 || dueTriggered > 0) saveStore();
      res.json({ success: true, ...result, dueTriggered });
    } catch (err) {
      next(err);
    }
  });

  router.post("/notifications/:id/read", requireAuth, (req, res) => {
    const store = getStore();
    const n = store.notifications.find((x) => x.id === req.params.id && x.userId === req.auth!.userId);
    if (n) {
      n.isRead = true;
      saveStore();
    }
    res.json({ success: true });
  });

  router.post("/notifications/:id/snooze", requireAuth, (req, res, next) => {
    try {
      const schema = z.object({
        preset: z.enum(["1h", "tomorrow_9am"]).default("1h"),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) throw new ValidationError("خيار التأجيل غير صالح");
      const store = getStore();
      const n = store.notifications.find(
        (x) => x.id === req.params.id && x.userId === req.auth!.userId
      );
      if (!n) throw new NotFoundError("الإشعار");

      const until = new Date();
      if (parsed.data.preset === "1h") {
        until.setTime(until.getTime() + 60 * 60_000);
      } else {
        until.setDate(until.getDate() + 1);
        until.setHours(9, 0, 0, 0);
      }
      n.snoozedUntil = until.toISOString();
      n.isRead = true;
      saveStore();
      res.json({ success: true, snoozedUntil: n.snoozedUntil });
    } catch (err) {
      next(err);
    }
  });

  router.post("/notifications/read-all", requireAuth, (req, res) => {
    const store = getStore();
    for (const n of store.notifications) {
      if (n.userId === req.auth!.userId) n.isRead = true;
    }
    saveStore();
    res.json({ success: true });
  });

  router.delete("/notifications/clear-read", requireAuth, (req, res) => {
    const store = getStore();
    const before = store.notifications.length;
    store.notifications = store.notifications.filter(
      (n) => !(n.userId === req.auth!.userId && n.isRead)
    );
    const removedCount = before - store.notifications.length;
    if (removedCount > 0) saveStore();
    res.json({ success: true, removedCount });
  });

  // Manager Notification & Audio Settings (strictly Owner / Office Manager)
  router.get("/notifications/settings", requireAuth, (req, res, next) => {
    try {
      const store = getStore();
      const settings = getNotificationSettings(store);
      res.json({
        settings,
        canManageSettings: canManageNotificationSettings(req.auth!),
      });
    } catch (err) {
      next(err);
    }
  });

  router.put("/notifications/settings", requireAuth, (req, res, next) => {
    try {
      if (!canManageNotificationSettings(req.auth!)) {
        throw new AuthorizationError(
          "تعديل إعدادات الإشعارات والصوت مقصور على مالك المكتب ومدير المكتب فقط"
        );
      }
      const schema = z.object({
        enforceAllNotificationsSound: z.boolean().optional(),
        defaultSoundVolume: z.number().int().min(0).max(100).optional(),
        slaCheckIntervalMinutes: z.number().int().min(5).max(180).optional(),
        dedupWindowMinutes: z.number().int().min(1).max(60).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("قيم إعدادات الإشعارات والصوت غير صالحة");
      }

      const store = getStore();
      const prev = { ...getNotificationSettings(store) };
      const nextSettings: NotificationSystemSettings = {
        ...prev,
        ...(parsed.data.enforceAllNotificationsSound !== undefined
          ? { enforceAllNotificationsSound: parsed.data.enforceAllNotificationsSound }
          : {}),
        ...(parsed.data.defaultSoundVolume !== undefined
          ? { defaultSoundVolume: parsed.data.defaultSoundVolume }
          : {}),
        ...(parsed.data.slaCheckIntervalMinutes !== undefined
          ? { slaCheckIntervalMinutes: parsed.data.slaCheckIntervalMinutes }
          : {}),
        ...(parsed.data.dedupWindowMinutes !== undefined
          ? { dedupWindowMinutes: parsed.data.dedupWindowMinutes }
          : {}),
        updatedAt: new Date().toISOString(),
        updatedByUserId: req.auth!.userId,
        updatedByName: req.auth!.user.fullName,
      };
      store.notificationSettings = nextSettings;

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "NOTIFICATION_SETTINGS_UPDATED",
        entityName: "NotificationSystemSettings",
        entityId: "office-notification-settings",
        ipAddress: getClientIp(req),
        oldValues: {
          enforceAllNotificationsSound: prev.enforceAllNotificationsSound,
          defaultSoundVolume: prev.defaultSoundVolume,
          slaCheckIntervalMinutes: prev.slaCheckIntervalMinutes,
          dedupWindowMinutes: prev.dedupWindowMinutes,
        },
        newValues: {
          enforceAllNotificationsSound: nextSettings.enforceAllNotificationsSound,
          defaultSoundVolume: nextSettings.defaultSoundVolume,
          slaCheckIntervalMinutes: nextSettings.slaCheckIntervalMinutes,
          dedupWindowMinutes: nextSettings.dedupWindowMinutes,
        },
      });
      saveStore();
      res.json({ success: true, settings: nextSettings });
    } catch (err) {
      next(err);
    }
  });

  // Manual Custom Reminders (strictly scoped; muting/pausing ONLY affects individual manual reminders)
  router.get("/reminders", requireAuth, (req, res) => {
    const store = getStore();
    const countryScope = getEffectiveCountryScope(req.auth!);
    const myReminders = (store.reminders || []).filter((r) => {
      if (r.userId !== req.auth!.userId && r.assignedToUserId !== req.auth!.userId) return false;
      if (countryScope && r.countryScope && !matchesCountryScope(r.countryScope, countryScope)) {
        return false;
      }
      return true;
    });
    res.json({ reminders: myReminders });
  });

  const resolveReminderLink = (
    store: DatabaseState,
    linkedType: ReminderLinkedType,
    linkedId: string | null | undefined
  ): { linkedId: string | null; linkedName: string | null; countryScope: string | null } => {
    if (linkedType === "GENERAL" || !linkedId) {
      return { linkedId: null, linkedName: null, countryScope: null };
    }
    if (linkedType === "CUSTOMER") {
      const cust = store.customers.find((c) => c.id === linkedId);
      if (!cust) throw new NotFoundError("العميل المرتبط");
      return {
        linkedId: cust.id,
        linkedName: `${cust.companyName || cust.fullName} (${cust.code})`,
        countryScope: null,
      };
    }
    if (linkedType === "CANDIDATE") {
      const cand = store.candidates.find((c) => c.id === linkedId);
      if (!cand) throw new NotFoundError("المرشح المرتبط");
      return {
        linkedId: cand.id,
        linkedName: `${cand.fullName} (${cand.code})`,
        countryScope: cand.nationality || null,
      };
    }
    if (linkedType === "REQUEST") {
      const reqObj = store.requests.find((r) => r.id === linkedId);
      if (!reqObj) throw new NotFoundError("طلب الاستقدام المرتبط");
      const cust = store.customers.find((c) => c.id === reqObj.customerId);
      return {
        linkedId: reqObj.id,
        linkedName: `${reqObj.code} — ${cust?.companyName || cust?.fullName || "طلب"}`,
        countryScope: reqObj.lineItems?.[0]?.nationality || null,
      };
    }
    if (linkedType === "PROCEDURE") {
      const proc = store.procedures.find((p) => p.id === linkedId);
      if (!proc) throw new NotFoundError("الإجراء الخارجي المرتبط");
      const cand = store.candidates.find((c) => c.id === proc.candidateId);
      return {
        linkedId: proc.id,
        linkedName: `${proc.code} — ${cand?.fullName || "إجراء خارجي"}`,
        countryScope: cand?.nationality || null,
      };
    }
    if (linkedType === "INVOICE") {
      const inv = store.invoices.find((i) => i.id === linkedId);
      if (!inv) throw new NotFoundError("الفاتورة المرتبطة");
      const cust = store.customers.find((c) => c.id === inv.customerId);
      return {
        linkedId: inv.id,
        linkedName: `${inv.code} — ${cust?.companyName || cust?.fullName || "فاتورة"}`,
        countryScope: null,
      };
    }
    return {
      linkedId: null,
      linkedName: null,
      countryScope: inferCountryScopeFromRecord(store, linkedType, linkedId),
    };
  };

  router.post("/reminders", requireAuth, (req, res, next) => {
    try {
      const schema = z.object({
        title: z.string().trim().min(2).max(200),
        notes: z.string().trim().max(1000).default(""),
        remindAt: z.string().min(10),
        linkedType: z
          .enum(["CUSTOMER", "CANDIDATE", "REQUEST", "PROCEDURE", "INVOICE", "GENERAL"])
          .default("GENERAL"),
        linkedId: z.string().nullable().optional(),
        recurrence: z.enum(["ONCE", "DAILY", "WEEKLY", "MONTHLY"]).default("ONCE"),
        priority: z.enum(["NORMAL", "IMPORTANT", "URGENT"]).default("NORMAL"),
        assignedToUserId: z.string().nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("يرجى إدخال عنوان التذكير وموعد التنبيه");

      const store = getStore();
      const linkInfo = resolveReminderLink(store, parsed.data.linkedType, parsed.data.linkedId);

      // Staff assignment strictly allowed only for Owner / Manager / Supervisor
      let assignedToUserId = req.auth!.userId;
      let assignedToName = req.auth!.user.fullName;
      if (
        parsed.data.assignedToUserId &&
        parsed.data.assignedToUserId !== req.auth!.userId
      ) {
        if (!canAssignRemindersToStaff(req.auth!, store)) {
          throw new AuthorizationError("إسناد التذكيرات لموظفين آخرين متاح للمدراء والمشرفين فقط");
        }
        const assignee = store.users.find(
          (u) => u.id === parsed.data.assignedToUserId && u.status === "ACTIVE" && !u.deletedAt
        );
        if (!assignee) throw new NotFoundError("الموظف المُسند إليه");
        assignedToUserId = assignee.id;
        assignedToName = assignee.fullName;
      }

      const now = new Date().toISOString();
      const reminder: ManualReminder = {
        id: crypto.randomUUID(),
        userId: req.auth!.userId,
        createdByName: req.auth!.user.fullName,
        assignedToUserId,
        assignedToName,
        title: parsed.data.title,
        notes: parsed.data.notes,
        remindAt: parsed.data.remindAt,
        recurrence: parsed.data.recurrence,
        priority: parsed.data.priority,
        linkedType: parsed.data.linkedType,
        linkedId: linkInfo.linkedId,
        linkedName: linkInfo.linkedName,
        countryScope: linkInfo.countryScope || getEffectiveCountryScope(req.auth!) || null,
        lastTriggeredAt: null,
        isMuted: false,
        isPaused: false,
        isCompleted: false,
        createdAt: now,
        updatedAt: now,
      };
      if (!Array.isArray(store.reminders)) store.reminders = [];
      store.reminders.unshift(reminder);

      // If assigned to another staff member, notify them immediately
      if (assignedToUserId !== req.auth!.userId) {
        createNotification({
          userIds: [assignedToUserId],
          titleAr: `تم إسناد تذكير جديد إليك: ${reminder.title}`,
          titleEn: `New Reminder Assigned: ${reminder.title}`,
          bodyAr: `أسند إليك ${req.auth!.user.fullName} تذكيراً بموعد ${new Date(reminder.remindAt).toLocaleString("ar-SA-u-nu-latn")}${reminder.linkedName ? ` — مرتبط بـ ${reminder.linkedName}` : ""}.`,
          bodyEn: `${req.auth!.user.fullName} assigned you a reminder due ${reminder.remindAt}.`,
          priority: reminder.priority === "URGENT" ? "URGENT" : reminder.priority === "IMPORTANT" ? "HIGH" : "MEDIUM",
          category: "REMINDER",
          linkedSection: "notifications",
          soundType: "reminder",
          countryScope: reminder.countryScope,
          actionTarget: { section: "notifications", tab: "reminders", highlight: reminder.id },
        });
        if (reminder.priority === "URGENT" || reminder.priority === "IMPORTANT") {
          void dispatchEventNotification({
            eventKey: "URGENT_ASSIGNMENT",
            explicitUserIds: [assignedToUserId],
            titleAr: `مهمة/تذكير عاجل مسند إليك`,
            titleEn: `Urgent Assignment`,
            bodyAr: `${req.auth!.user.fullName} أسند إليك تذكيراً بأولوية ${reminder.priority === "URGENT" ? "عاجلة" : "مهمة"}.`,
            bodyEn: `${req.auth!.user.fullName} assigned you an urgent reminder.`,
            deepLinkUrl: `/?section=notifications&tab=reminders&highlight=${encodeURIComponent(reminder.id)}`,
            sourceKey: `urgent-reminder-${reminder.id}`,
            highlight: reminder.id,
            priorityOverride: reminder.priority === "URGENT" ? "URGENT" : "HIGH",
          });
        }
      }

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "MANUAL_REMINDER_CREATED",
        entityName: "ManualReminder",
        entityId: reminder.id,
        ipAddress: getClientIp(req),
        newValues: {
          title: reminder.title,
          linkedType: reminder.linkedType,
          linkedName: reminder.linkedName,
          assignedToName: reminder.assignedToName,
          recurrence: reminder.recurrence,
          priority: reminder.priority,
        },
      });
      saveStore();
      res.status(201).json({ reminder });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/reminders/:id", requireAuth, (req, res, next) => {
    try {
      const schema = z.object({
        title: z.string().trim().min(2).max(200).optional(),
        notes: z.string().trim().max(1000).optional(),
        remindAt: z.string().min(10).optional(),
        linkedType: z
          .enum(["CUSTOMER", "CANDIDATE", "REQUEST", "PROCEDURE", "INVOICE", "GENERAL"])
          .optional(),
        linkedId: z.string().nullable().optional(),
        recurrence: z.enum(["ONCE", "DAILY", "WEEKLY", "MONTHLY"]).optional(),
        priority: z.enum(["NORMAL", "IMPORTANT", "URGENT"]).optional(),
        assignedToUserId: z.string().nullable().optional(),
        isMuted: z.boolean().optional(),
        isPaused: z.boolean().optional(),
        isCompleted: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات تحديث التذكير غير صالحة");

      const store = getStore();
      const reminder = (store.reminders || []).find((r) => r.id === req.params.id);
      if (!reminder) throw new NotFoundError("التذكير");
      const isCreator = reminder.userId === req.auth!.userId;
      const isAssignee = reminder.assignedToUserId === req.auth!.userId;
      if (!isCreator && !isAssignee) {
        throw new AuthorizationError("يمكنك تعديل أو إيقاف التذكيرات الخاصة بك أو المُسندة إليك فقط");
      }
      const expectedUpdatedAt =
        req.headers["x-expected-updated-at"]?.toString().trim() ||
        (typeof req.body?.expectedUpdatedAt === "string" ? req.body.expectedUpdatedAt.trim() : "");
      if (expectedUpdatedAt && reminder.updatedAt && reminder.updatedAt !== expectedUpdatedAt) {
        throw new ConcurrencyConflictError(
          "تعارض مزامنة: تم تعديل هذا التذكير مسبقاً على الخادم. يرجى تحديث القائمة ومراجعة التعديل."
        );
      }

      if (parsed.data.title !== undefined) reminder.title = parsed.data.title;
      if (parsed.data.notes !== undefined) reminder.notes = parsed.data.notes;
      if (parsed.data.remindAt !== undefined) {
        reminder.remindAt = parsed.data.remindAt;
        // Reset lastTriggeredAt when rescheduled into the future so it triggers at the new time
        if (new Date(parsed.data.remindAt).getTime() > Date.now()) {
          reminder.lastTriggeredAt = null;
        }
      }
      if (parsed.data.recurrence !== undefined) reminder.recurrence = parsed.data.recurrence;
      if (parsed.data.priority !== undefined) reminder.priority = parsed.data.priority;

      if (parsed.data.linkedType !== undefined || parsed.data.linkedId !== undefined) {
        const nextType: ReminderLinkedType = parsed.data.linkedType || reminder.linkedType;
        const nextId =
          parsed.data.linkedId !== undefined ? parsed.data.linkedId : reminder.linkedId;
        const linkInfo = resolveReminderLink(store, nextType, nextId);
        reminder.linkedType = nextType;
        reminder.linkedId = linkInfo.linkedId;
        reminder.linkedName = linkInfo.linkedName;
        if (linkInfo.countryScope) reminder.countryScope = linkInfo.countryScope;
      }

      if (parsed.data.assignedToUserId !== undefined) {
        const targetId = parsed.data.assignedToUserId || req.auth!.userId;
        if (targetId !== reminder.assignedToUserId) {
          if (targetId !== req.auth!.userId && !canAssignRemindersToStaff(req.auth!, store)) {
            throw new AuthorizationError("إسناد التذكيرات لموظفين آخرين متاح للمدراء والمشرفين فقط");
          }
          const assignee = store.users.find(
            (u) => u.id === targetId && u.status === "ACTIVE" && !u.deletedAt
          );
          if (!assignee) throw new NotFoundError("الموظف المُسند إليه");
          reminder.assignedToUserId = assignee.id;
          reminder.assignedToName = assignee.fullName;
        }
      }

      if (parsed.data.isMuted !== undefined) reminder.isMuted = parsed.data.isMuted;
      if (parsed.data.isPaused !== undefined) reminder.isPaused = parsed.data.isPaused;
      if (parsed.data.isCompleted !== undefined) reminder.isCompleted = parsed.data.isCompleted;
      reminder.updatedAt = new Date().toISOString();

      saveStore();
      res.json({ reminder });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/reminders/:id", requireAuth, (req, res, next) => {
    try {
      const store = getStore();
      const idx = (store.reminders || []).findIndex((r) => r.id === req.params.id);
      if (idx === -1) throw new NotFoundError("التذكير");
      const target = store.reminders[idx];
      if (
        target.userId !== req.auth!.userId &&
        target.assignedToUserId !== req.auth!.userId &&
        !canManageNotificationSettings(req.auth!)
      ) {
        throw new AuthorizationError("يمكنك حذف التذكيرات اليدوية الخاصة بك فقط");
      }
      store.reminders.splice(idx, 1);
      const deletionReason = readOptionalDeleteReason(req);
      const binItem = moveToRecycleBin(store, {
        entityType: "MANUAL_REMINDER",
        entityId: target.id,
        displayTitle: target.title,
        displaySubtitle: sanitizeRecycleSubtitle(target.linkedName || target.remindAt),
        deletionReason: deletionReason || "حذف تذكير يدوي",
        deletedByUserId: req.auth!.userId,
        deletedByName: req.auth!.user.fullName,
        payload: target as unknown as Record<string, unknown>,
      });
      saveStore();
      res.json({ success: true, recycleBinItem: binItem });
    } catch (err) {
      next(err);
    }
  });

  router.post("/outbox/process", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:view", "office:manage", "settings:view"]);
      const store = getStore();
      const now = new Date();
      let processed = 0;
      for (const msg of store.outbox) {
        const stuckProcessing =
          msg.status === "PROCESSING" && msg.leaseExpiresAt && new Date(msg.leaseExpiresAt) < now;
        if (msg.status === "PENDING" || msg.status === "FAILED" || stuckProcessing) {
          assertSafeNotificationPayload(msg.safePreview);
          if (msg.attempts >= msg.maxAttempts) {
            msg.status = "DEAD_LETTER";
            continue;
          }
          msg.attempts += 1;
          msg.status = "SENT";
          msg.leaseExpiresAt = null;
          msg.lastError = null;
          processed++;
        }
      }
      saveStore();
      res.json({
        processed,
        outbox: store.outbox.map((m) => sanitizeOutboxForClient(m, req.auth!)),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/outbox/:id/retry", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:view", "office:manage", "settings:view"]);
      const store = getStore();
      const msg = store.outbox.find((m) => m.id === req.params.id);
      if (!msg) throw new NotFoundError("رسالة صف الإرسال");
      assertSafeNotificationPayload(msg.safePreview);
      msg.status = "PENDING";
      msg.attempts = 0;
      msg.lastError = null;
      msg.cancelledAt = null;
      msg.cancelledBy = null;
      msg.nextAttemptAt = new Date().toISOString();
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "OUTBOX_MESSAGE_RETRIED",
        entityName: "OutboxMessage",
        entityId: msg.id,
        ipAddress: getClientIp(req),
        newValues: { templateCode: msg.templateCode, status: msg.status },
      });
      saveStore();
      res.json({ success: true, message: sanitizeOutboxForClient(msg, req.auth!) });
    } catch (err) {
      next(err);
    }
  });

  router.post("/outbox/:id/cancel", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:view", "office:manage", "settings:view"]);
      const store = getStore();
      const msg = store.outbox.find((m) => m.id === req.params.id);
      if (!msg) throw new NotFoundError("رسالة صف الإرسال");
      msg.status = "CANCELLED";
      msg.leaseExpiresAt = null;
      msg.cancelledAt = new Date().toISOString();
      msg.cancelledBy = req.auth!.user.fullName;
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "OUTBOX_MESSAGE_CANCELLED",
        entityName: "OutboxMessage",
        entityId: msg.id,
        ipAddress: getClientIp(req),
        newValues: { templateCode: msg.templateCode, status: "CANCELLED" },
      });
      saveStore();
      res.json({ success: true, message: sanitizeOutboxForClient(msg, req.auth!) });
    } catch (err) {
      next(err);
    }
  });

  router.post("/outbox/:id/send-whatsapp", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:view", "office:manage", "settings:view"]);
      const store = getStore();
      const msg = store.outbox.find((m) => m.id === req.params.id);
      if (!msg) throw new NotFoundError("رسالة صف الإرسال");
      const masking = getEffectiveFieldMasking(req.auth!);
      if (masking.hideClientPhones) {
        throw new AuthorizationError(
          "صلاحية حسابك تُخفي أرقام الهواتف؛ لا يمكن فتح رابط واتساب مباشر لهذا المستلم"
        );
      }
      // Enforce mandatory PII scrubber (blocks passport numbers & confidential external CV agencies)
      const cleanPreview = sanitizeArabicNotificationText(msg.safePreview);
      assertSafeNotificationPayload(cleanPreview);
      const whatsappUrl = buildSafeWhatsAppUrl(msg.recipientPhoneE164, cleanPreview);
      if (!whatsappUrl) {
        throw new ValidationError("لا يوجد رقم هاتف صالح مسجل لهذه الرسالة لإرسالها عبر واتساب");
      }
      msg.attempts += 1;
      msg.status = "SENT";
      msg.leaseExpiresAt = null;
      msg.lastError = null;
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "OUTBOX_WHATSAPP_DISPATCHED",
        entityName: "OutboxMessage",
        entityId: msg.id,
        ipAddress: getClientIp(req),
        newValues: { templateCode: msg.templateCode, channel: "WHATSAPP" },
      });
      saveStore();
      res.json({
        success: true,
        whatsappUrl,
        message: sanitizeOutboxForClient(msg, req.auth!),
      });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
}
