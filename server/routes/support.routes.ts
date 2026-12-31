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
  readOptionalDeleteReason,
  moveToRecycleBin,
} from "../helpers/domainHelpers.ts";

export function registerSupportRoutes(router: express.Router): void {
  // Help & Support Center (Threaded Tickets, Record Links, Vault Attachments, Editable SOP Guide & Settings)
  // -------------------------------------------------------------------------
  const SUPPORT_ANY_VIEW_PERMS: PermissionCode[] = [
    "support:view",
    "support:tickets:create",
    "support:create",
    "support:reply",
    "support:assign",
    "support:close",
    "support:guide:manage",
    "support:settings:manage",
  ];

  const getActorRoleLabel = (auth: AuthContext, store: DatabaseState): string => {
    if (auth.isOwner) return "مالك المكتب";
    const matched = store.roles
      .filter((r) => auth.user.roleIds.includes(r.id))
      .map((r) => r.displayNameAr || r.name);
    return matched.join(" · ") || "موظف";
  };

  router.get("/support/tickets", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, SUPPORT_ANY_VIEW_PERMS);
      const store = getStore();
      if (!Array.isArray(store.supportGuideArticles) || store.supportGuideArticles.length === 0) {
        store.supportGuideArticles = createDefaultSupportGuideArticles();
        saveStore();
      }
      const settings = getSupportSettings(store);
      const capabilities = getSupportCapabilities(req.auth!, store);
      const tickets = store.supportTickets.map((t) => enrichTicketWithAttachments(store, t));
      const guideArticles = [...store.supportGuideArticles].sort((a, b) => a.order - b.order);
      const staffOptions = store.users
        .filter((u) => u.status === "ACTIVE")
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
        });
      const unreadSupportAlerts = store.notifications.filter(
        (n) =>
          n.userId === req.auth!.userId &&
          !n.isRead &&
          (n.category === "SUPPORT_URGENT_TICKET" ||
            n.category === "SUPPORT_TICKET_REPLY" ||
            n.category === "SUPPORT_TICKET_RESOLVED")
      );
      res.json({
        tickets,
        guideArticles,
        settings,
        capabilities,
        staffOptions,
        unreadSupportAlerts,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/support/linkable-records", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, SUPPORT_ANY_VIEW_PERMS);
      const store = getStore();
      const q = typeof req.query.q === "string" ? req.query.q : "";
      const typeParam = typeof req.query.type === "string" ? req.query.type : "ALL";
      const validTypes = new Set([
        "ALL",
        "REQUEST",
        "INVOICE",
        "QUOTE",
        "CANDIDATE",
        "CUSTOMER",
        "OFFER",
        "PROCEDURE",
      ]);
      const typeFilter = (validTypes.has(typeParam) ? typeParam : "ALL") as
        | "ALL"
        | "REQUEST"
        | "INVOICE"
        | "QUOTE"
        | "CANDIDATE"
        | "CUSTOMER"
        | "OFFER"
        | "PROCEDURE";
      const records = searchLinkableRecords(store, req.auth!, q, typeFilter);
      res.json({ records });
    } catch (err) {
      next(err);
    }
  });

  router.post("/support/tickets", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["support:create", "support:tickets:create", "office:manage"]);
      const schema = z.object({
        title: z.string().trim().min(4).max(200),
        category: z.enum(["TECHNICAL", "OPERATIONAL", "ACCESS", "BILLING"]),
        priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).default("MEDIUM"),
        description: z.string().trim().min(8).max(4000),
        linkedRecord: z
          .object({
            entityType: z.enum([
              "REQUEST",
              "INVOICE",
              "QUOTE",
              "CANDIDATE",
              "CUSTOMER",
              "OFFER",
              "PROCEDURE",
            ]),
            entityId: z.string().trim().min(1),
          })
          .nullable()
          .optional(),
        attachment: z
          .object({
            fileName: z.string().trim().min(3).max(200),
            contentBase64: z.string().min(4),
          })
          .nullable()
          .optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("يرجى تعبئة عنوان ووصف التذكرة بشكل صحيح");

      const store = getStore();
      const ticketId = crypto.randomUUID();
      const now = new Date().toISOString();
      const linkedRecord = parsed.data.linkedRecord
        ? resolveLinkableRecord(
            store,
            req.auth!,
            parsed.data.linkedRecord.entityType,
            parsed.data.linkedRecord.entityId
          )
        : null;

      const attachmentIds: string[] = [];
      if (parsed.data.attachment) {
        const meta = attachSupportDocument({
          store,
          auth: req.auth!,
          ticketId,
          fileName: parsed.data.attachment.fileName,
          contentBase64: parsed.data.attachment.contentBase64,
          ipAddress: getClientIp(req),
        });
        attachmentIds.push(meta.id);
      }

      const ticketSeq = await allocateNextCodeNumber("ticket");
      const ticket: SupportTicket = {
        id: ticketId,
        code: `SUP-2026-${String(ticketSeq).padStart(3, "0")}`,
        title: parsed.data.title,
        category: parsed.data.category,
        priority: parsed.data.priority,
        status: "OPEN",
        description: parsed.data.description,
        createdByUserId: req.auth!.userId,
        createdByName: req.auth!.user.fullName,
        assignedToUserId: null,
        assignedToName: null,
        linkedRecord,
        attachmentDocumentIds: attachmentIds,
        replies: [],
        escalatedAt: parsed.data.priority === "URGENT" ? now : null,
        reopenedAt: null,
        resolutionNote: null,
        createdAt: now,
        updatedAt: now,
      };
      store.supportTickets.unshift(ticket);

      if (ticket.priority === "URGENT") {
        notifyUrgentSupportTicket({
          store,
          ticket,
          actorUserId: req.auth!.userId,
          actorName: req.auth!.user.fullName,
          isEscalation: false,
        });
      }

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "SUPPORT_TICKET_CREATED",
        entityName: "SupportTicket",
        entityId: ticket.id,
        ipAddress: getClientIp(req),
        newValues: {
          code: ticket.code,
          priority: ticket.priority,
          category: ticket.category,
          linkedCode: linkedRecord?.code || null,
          hasAttachment: attachmentIds.length > 0,
        },
      });
      saveStore();
      res.status(201).json({ ticket: enrichTicketWithAttachments(store, ticket) });
    } catch (err) {
      next(err);
    }
  });

  router.post("/support/tickets/:id/replies", requireAuth, (req, res, next) => {
    try {
      const store = getStore();
      const caps = getSupportCapabilities(req.auth!, store);
      const ticket = store.supportTickets.find((t) => t.id === req.params.id);
      if (!ticket) throw new NotFoundError("تذكرة الدعم");

      if (!caps.canReply && ticket.createdByUserId !== req.auth!.userId) {
        throw new AuthorizationError("ليس لديك صلاحية الرد على تذاكر الدعم");
      }

      const schema = z.object({
        message: z.string().trim().min(2).max(4000),
        nextStatus: z
          .enum(["OPEN", "IN_PROGRESS", "AWAITING_STAFF_REPLY", "RESOLVED"])
          .optional(),
        attachment: z
          .object({
            fileName: z.string().trim().min(3).max(200),
            contentBase64: z.string().min(4),
          })
          .nullable()
          .optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("يرجى كتابة نص الرد بشكل صحيح");

      if (parsed.data.nextStatus === "RESOLVED" && !caps.canClose) {
        throw new AuthorizationError("يتطلب إغلاق التذكرة كمحلولة صلاحية إغلاق تذاكر الدعم");
      }

      const now = new Date().toISOString();
      let attachedMeta: ReturnType<typeof attachSupportDocument> | null = null;
      if (parsed.data.attachment) {
        attachedMeta = attachSupportDocument({
          store,
          auth: req.auth!,
          ticketId: ticket.id,
          fileName: parsed.data.attachment.fileName,
          contentBase64: parsed.data.attachment.contentBase64,
          ipAddress: getClientIp(req),
        });
        ticket.attachmentDocumentIds = Array.from(
          new Set([...(ticket.attachmentDocumentIds || []), attachedMeta.id])
        );
      }

      const reply = {
        id: crypto.randomUUID(),
        authorUserId: req.auth!.userId,
        authorName: req.auth!.user.fullName,
        authorRoleLabel: getActorRoleLabel(req.auth!, store),
        message: parsed.data.message,
        attachmentDocumentId: attachedMeta?.id || null,
        attachmentFileName: attachedMeta?.fileName || null,
        attachmentMimeType: attachedMeta?.mimeType || null,
        attachmentSizeBytes: attachedMeta?.sizeBytes || null,
        createdAt: now,
      };
      ticket.replies = [...(ticket.replies || []), reply];
      ticket.updatedAt = now;

      const prevStatus = ticket.status;
      if (parsed.data.nextStatus) {
        if (prevStatus === "RESOLVED" && parsed.data.nextStatus !== "RESOLVED" && !caps.canReopenClosed) {
          throw new AuthorizationError("إعادة فتح التذاكر المغلقة معطّلة من إعدادات الإدارة");
        }
        ticket.status = parsed.data.nextStatus;
        if (parsed.data.nextStatus === "RESOLVED") {
          ticket.resolutionNote = parsed.data.message;
        }
      } else if (ticket.status === "OPEN" && (caps.canAssign || caps.canClose)) {
        ticket.status = "IN_PROGRESS";
      }

      if (ticket.status === "RESOLVED" && prevStatus !== "RESOLVED") {
        notifyTicketCreatorOnUpdate({
          store,
          ticket,
          kind: "RESOLVED",
          actorUserId: req.auth!.userId,
          actorName: req.auth!.user.fullName,
          previewText: parsed.data.message,
        });
        appendAuditLog({
          actorUserId: req.auth!.userId,
          action: "SUPPORT_TICKET_RESOLVED",
          entityName: "SupportTicket",
          entityId: ticket.id,
          ipAddress: getClientIp(req),
          oldValues: { status: prevStatus },
          newValues: { status: ticket.status, resolutionNote: ticket.resolutionNote },
        });
      } else {
        notifyTicketCreatorOnUpdate({
          store,
          ticket,
          kind: "REPLY",
          actorUserId: req.auth!.userId,
          actorName: req.auth!.user.fullName,
          previewText: parsed.data.message,
        });
      }

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "SUPPORT_TICKET_REPLIED",
        entityName: "SupportTicket",
        entityId: ticket.id,
        ipAddress: getClientIp(req),
        newValues: {
          code: ticket.code,
          status: ticket.status,
          hasAttachment: Boolean(attachedMeta),
        },
      });
      saveStore();
      res.status(201).json({ ticket: enrichTicketWithAttachments(store, ticket), reply });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/support/tickets/:id", requireAuth, (req, res, next) => {
    try {
      const store = getStore();
      const caps = getSupportCapabilities(req.auth!, store);
      const ticket = store.supportTickets.find((t) => t.id === req.params.id);
      if (!ticket) throw new NotFoundError("تذكرة الدعم");

      const schema = z.object({
        status: z.enum(["OPEN", "IN_PROGRESS", "AWAITING_STAFF_REPLY", "RESOLVED"]).optional(),
        priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
        assignedToUserId: z.string().trim().nullable().optional(),
        resolutionNote: z.string().trim().max(2000).nullable().optional(),
        reopenReason: z.string().trim().max(500).optional(),
        linkedRecord: z
          .object({
            entityType: z.enum([
              "REQUEST",
              "INVOICE",
              "QUOTE",
              "CANDIDATE",
              "CUSTOMER",
              "OFFER",
              "PROCEDURE",
            ]),
            entityId: z.string().trim().min(1),
          })
          .nullable()
          .optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات تحديث التذكرة غير صالحة");

      const now = new Date().toISOString();
      const prevStatus = ticket.status;
      const prevPriority = ticket.priority;
      const prevAssignee = ticket.assignedToName;
      const actorRole = getActorRoleLabel(req.auth!, store);

      if (parsed.data.assignedToUserId !== undefined) {
        if (!caps.canAssign) {
          throw new AuthorizationError("يتطلب إسناد التذاكر صلاحية الإسناد والتصعيد");
        }
        if (parsed.data.assignedToUserId === null || parsed.data.assignedToUserId === "") {
          ticket.assignedToUserId = null;
          ticket.assignedToName = null;
        } else {
          const assignee = store.users.find(
            (u) => u.id === parsed.data.assignedToUserId && u.status === "ACTIVE"
          );
          if (!assignee) throw new ValidationError("الموظف المحدد للإسناد غير متاح");
          ticket.assignedToUserId = assignee.id;
          ticket.assignedToName = assignee.fullName;
        }
        if (ticket.assignedToName !== prevAssignee) {
          ticket.replies = [
            ...(ticket.replies || []),
            {
              id: crypto.randomUUID(),
              authorUserId: req.auth!.userId,
              authorName: req.auth!.user.fullName,
              authorRoleLabel: actorRole,
              message: ticket.assignedToName
                ? `تم إسناد التذكرة ومتابعتها إلى: ${ticket.assignedToName}`
                : "تم إلغاء تعيين المسؤول عن التذكرة",
              isStatusChange: true,
              createdAt: now,
            },
          ];
          appendAuditLog({
            actorUserId: req.auth!.userId,
            action: "SUPPORT_TICKET_ASSIGNED",
            entityName: "SupportTicket",
            entityId: ticket.id,
            ipAddress: getClientIp(req),
            oldValues: { assignedToName: prevAssignee || null },
            newValues: { assignedToName: ticket.assignedToName || null },
          });
        }
      }

      if (parsed.data.linkedRecord !== undefined) {
        const canEditLink =
          caps.canAssign || caps.canClose || ticket.createdByUserId === req.auth!.userId;
        if (!canEditLink) {
          throw new AuthorizationError("غير مصرح لك بتعديل السجل المرتبط بهذه التذكرة");
        }
        ticket.linkedRecord = parsed.data.linkedRecord
          ? resolveLinkableRecord(
              store,
              req.auth!,
              parsed.data.linkedRecord.entityType,
              parsed.data.linkedRecord.entityId
            )
          : null;
      }

      if (parsed.data.priority && parsed.data.priority !== prevPriority) {
        const isEscalatingToUrgent = parsed.data.priority === "URGENT" && prevPriority !== "URGENT";
        if (isEscalatingToUrgent) {
          const canEscalate =
            caps.canAssign ||
            caps.canClose ||
            caps.canReply ||
            ticket.createdByUserId === req.auth!.userId;
          if (!canEscalate) {
            throw new AuthorizationError("غير مصرح لك بتصعيد هذه التذكرة");
          }
          ticket.priority = "URGENT";
          ticket.escalatedAt = now;
          ticket.replies = [
            ...(ticket.replies || []),
            {
              id: crypto.randomUUID(),
              authorUserId: req.auth!.userId,
              authorName: req.auth!.user.fullName,
              authorRoleLabel: actorRole,
              message: "تم تصعيد التذكرة كـ «عاجلة» وإرسال تنبيه فوري لإدارة المكتب.",
              isEscalation: true,
              createdAt: now,
            },
          ];
          notifyUrgentSupportTicket({
            store,
            ticket,
            actorUserId: req.auth!.userId,
            actorName: req.auth!.user.fullName,
            isEscalation: true,
          });
          appendAuditLog({
            actorUserId: req.auth!.userId,
            action: "SUPPORT_TICKET_ESCALATED",
            entityName: "SupportTicket",
            entityId: ticket.id,
            ipAddress: getClientIp(req),
            oldValues: { priority: prevPriority },
            newValues: { priority: "URGENT", escalatedAt: now },
          });
        } else {
          if (!caps.canAssign && !caps.canClose) {
            throw new AuthorizationError("تعديل الأولوية يتطلب صلاحية إدارة التذاكر");
          }
          ticket.priority = parsed.data.priority;
        }
      }

      if (parsed.data.resolutionNote !== undefined) {
        ticket.resolutionNote = parsed.data.resolutionNote;
      }

      if (parsed.data.status && parsed.data.status !== prevStatus) {
        const nextStatus = parsed.data.status;
        if (prevStatus === "RESOLVED" && nextStatus !== "RESOLVED") {
          if (!caps.canReopenClosed) {
            throw new AuthorizationError(
              "إعادة فتح التذاكر المغلقة مقيدة حالياً وفق إعدادات إدارة المكتب"
            );
          }
          ticket.status = nextStatus;
          ticket.reopenedAt = now;
          const reasonTxt = parsed.data.reopenReason?.trim();
          ticket.replies = [
            ...(ticket.replies || []),
            {
              id: crypto.randomUUID(),
              authorUserId: req.auth!.userId,
              authorName: req.auth!.user.fullName,
              authorRoleLabel: actorRole,
              message: reasonTxt
                ? `تمت إعادة فتح التذكرة — السبب: ${reasonTxt}`
                : "تمت إعادة فتح التذكرة للمتابعة.",
              isStatusChange: true,
              createdAt: now,
            },
          ];
          appendAuditLog({
            actorUserId: req.auth!.userId,
            action: "SUPPORT_TICKET_REOPENED",
            entityName: "SupportTicket",
            entityId: ticket.id,
            ipAddress: getClientIp(req),
            oldValues: { status: prevStatus },
            newValues: { status: nextStatus, reopenReason: reasonTxt || null },
          });
        } else if (nextStatus === "RESOLVED") {
          if (!caps.canClose) {
            throw new AuthorizationError("يتطلب إغلاق التذكرة كمحلولة صلاحية إغلاق تذاكر الدعم");
          }
          ticket.status = "RESOLVED";
          const noteTxt = parsed.data.resolutionNote || ticket.resolutionNote || "تمت المعالجة والإغلاق";
          ticket.resolutionNote = noteTxt;
          ticket.replies = [
            ...(ticket.replies || []),
            {
              id: crypto.randomUUID(),
              authorUserId: req.auth!.userId,
              authorName: req.auth!.user.fullName,
              authorRoleLabel: actorRole,
              message: `تم إغلاق التذكرة كمحلولة — ${noteTxt}`,
              isStatusChange: true,
              createdAt: now,
            },
          ];
          notifyTicketCreatorOnUpdate({
            store,
            ticket,
            kind: "RESOLVED",
            actorUserId: req.auth!.userId,
            actorName: req.auth!.user.fullName,
            previewText: noteTxt,
          });
          appendAuditLog({
            actorUserId: req.auth!.userId,
            action: "SUPPORT_TICKET_RESOLVED",
            entityName: "SupportTicket",
            entityId: ticket.id,
            ipAddress: getClientIp(req),
            oldValues: { status: prevStatus },
            newValues: { status: "RESOLVED", resolutionNote: noteTxt },
          });
        } else {
          if (!caps.canAssign && !caps.canClose && !caps.canReply) {
            throw new AuthorizationError("غير مصرح لك بتحديث حالة هذه التذكرة");
          }
          ticket.status = nextStatus;
          appendAuditLog({
            actorUserId: req.auth!.userId,
            action: "SUPPORT_TICKET_UPDATED",
            entityName: "SupportTicket",
            entityId: ticket.id,
            ipAddress: getClientIp(req),
            oldValues: { status: prevStatus },
            newValues: { status: nextStatus },
          });
        }
      }

      ticket.updatedAt = now;
      saveStore();
      res.json({ ticket: enrichTicketWithAttachments(store, ticket) });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/support/tickets/:id", requireAuth, (req, res, next) => {
    try {
      const store = getStore();
      const idx = store.supportTickets.findIndex((t) => t.id === req.params.id);
      if (idx === -1) throw new NotFoundError("تذكرة الدعم");
      const target = store.supportTickets[idx];
      const caps = getSupportCapabilities(req.auth!, store);
      const canDel =
        target.createdByUserId === req.auth!.userId ||
        caps.canClose ||
        hasAnyPermission(req.auth!, ["office:manage", "office:profile:update"]);
      if (!canDel) throw new AuthorizationError("غير مصرح لك بحذف هذه التذكرة");

      store.supportTickets.splice(idx, 1);
      const deletionReason = readOptionalDeleteReason(req);
      const binItem = moveToRecycleBin(store, {
        entityType: "SUPPORT_TICKET",
        entityId: target.id,
        displayTitle: `${target.code} — ${target.title}`,
        displaySubtitle: `${target.category} · ${target.status}`,
        deletionReason: deletionReason || "حذف تذكرة دعم فني",
        deletedByUserId: req.auth!.userId,
        deletedByName: req.auth!.user.fullName,
        payload: target as unknown as Record<string, unknown>,
      });
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "SUPPORT_TICKET_SOFT_DELETED",
        entityName: "SupportTicket",
        entityId: target.id,
        ipAddress: getClientIp(req),
      });
      saveStore();
      res.json({ success: true, recycleBinItem: binItem });
    } catch (err) {
      next(err);
    }
  });

  // Editable Operational Guide / SOP Knowledge Base
  router.get("/support/guide", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, SUPPORT_ANY_VIEW_PERMS);
      const store = getStore();
      if (!Array.isArray(store.supportGuideArticles) || store.supportGuideArticles.length === 0) {
        store.supportGuideArticles = createDefaultSupportGuideArticles();
        saveStore();
      }
      const guideArticles = [...store.supportGuideArticles].sort((a, b) => a.order - b.order);
      res.json({ guideArticles });
    } catch (err) {
      next(err);
    }
  });

  router.post("/support/guide", requireAuth, (req, res, next) => {
    try {
      const store = getStore();
      const caps = getSupportCapabilities(req.auth!, store);
      if (!caps.canManageGuide) {
        throw new AuthorizationError("تحرير وإضافة بنود الدليل التشغيلي متاح للإدارة والمصرح لهم فقط");
      }
      const schema = z.object({
        titleAr: z.string().trim().min(3).max(200),
        titleEn: z.string().trim().max(200).optional(),
        category: z.enum([
          "GOVERNANCE",
          "RECRUITMENT_MUSANED",
          "CLIENTS_INTERVIEWS",
          "FINANCE_BILLING",
          "GENERAL",
        ]),
        bodyAr: z.string().trim().min(6).max(4000),
        bodyEn: z.string().trim().max(4000).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("يرجى إدخال عنوان ومحتوى البند التشغيلي");

      if (!Array.isArray(store.supportGuideArticles)) {
        store.supportGuideArticles = createDefaultSupportGuideArticles();
      }
      const maxOrder = store.supportGuideArticles.reduce((m, a) => Math.max(m, a.order || 0), 0);
      const now = new Date().toISOString();
      const article = {
        id: `sop-${crypto.randomUUID().slice(0, 8)}`,
        titleAr: parsed.data.titleAr,
        titleEn: parsed.data.titleEn?.trim() || parsed.data.titleAr,
        category: parsed.data.category,
        bodyAr: parsed.data.bodyAr,
        bodyEn: parsed.data.bodyEn?.trim() || parsed.data.bodyAr,
        order: maxOrder + 1,
        isCoreGovernance: false,
        createdByUserId: req.auth!.userId,
        createdByName: req.auth!.user.fullName,
        createdAt: now,
        updatedAt: now,
      };
      store.supportGuideArticles.push(article);
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "SUPPORT_GUIDE_ARTICLE_CREATED",
        entityName: "SupportGuideArticle",
        entityId: article.id,
        ipAddress: getClientIp(req),
        newValues: { titleAr: article.titleAr, category: article.category },
      });
      saveStore();
      res.status(201).json({
        article,
        guideArticles: [...store.supportGuideArticles].sort((a, b) => a.order - b.order),
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/support/guide/:id", requireAuth, (req, res, next) => {
    try {
      const store = getStore();
      const caps = getSupportCapabilities(req.auth!, store);
      if (!caps.canManageGuide) {
        throw new AuthorizationError("تعديل الدليل التشغيلي متاح للإدارة والمصرح لهم فقط");
      }
      const list = store.supportGuideArticles || [];
      const article = list.find((a) => a.id === req.params.id);
      if (!article) throw new NotFoundError("بند الدليل التشغيلي");

      const schema = z.object({
        titleAr: z.string().trim().min(3).max(200).optional(),
        titleEn: z.string().trim().min(2).max(200).optional(),
        category: z
          .enum([
            "GOVERNANCE",
            "RECRUITMENT_MUSANED",
            "CLIENTS_INTERVIEWS",
            "FINANCE_BILLING",
            "GENERAL",
          ])
          .optional(),
        bodyAr: z.string().trim().min(6).max(4000).optional(),
        bodyEn: z.string().trim().min(2).max(4000).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات تعديل الدليل التشغيلي غير صالحة");

      const oldSnapshot = { titleAr: article.titleAr, category: article.category };
      if (parsed.data.titleAr !== undefined) article.titleAr = parsed.data.titleAr;
      if (parsed.data.titleEn !== undefined) article.titleEn = parsed.data.titleEn;
      if (parsed.data.category !== undefined) article.category = parsed.data.category;
      if (parsed.data.bodyAr !== undefined) article.bodyAr = parsed.data.bodyAr;
      if (parsed.data.bodyEn !== undefined) article.bodyEn = parsed.data.bodyEn;
      article.updatedAt = new Date().toISOString();

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "SUPPORT_GUIDE_ARTICLE_UPDATED",
        entityName: "SupportGuideArticle",
        entityId: article.id,
        ipAddress: getClientIp(req),
        oldValues: oldSnapshot,
        newValues: { titleAr: article.titleAr, category: article.category },
      });
      saveStore();
      res.json({
        article,
        guideArticles: [...list].sort((a, b) => a.order - b.order),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/support/guide/:id/reorder", requireAuth, (req, res, next) => {
    try {
      const store = getStore();
      const caps = getSupportCapabilities(req.auth!, store);
      if (!caps.canManageGuide) {
        throw new AuthorizationError("إعادة ترتيب الدليل التشغيلي متاح للإدارة والمصرح لهم فقط");
      }
      const schema = z.object({ direction: z.enum(["UP", "DOWN"]) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("اتجاه الترتيب غير صالح");

      const sorted = [...(store.supportGuideArticles || [])].sort((a, b) => a.order - b.order);
      const idx = sorted.findIndex((a) => a.id === req.params.id);
      if (idx === -1) throw new NotFoundError("بند الدليل التشغيلي");

      const swapIdx = parsed.data.direction === "UP" ? idx - 1 : idx + 1;
      if (swapIdx >= 0 && swapIdx < sorted.length) {
        const temp = sorted[idx];
        sorted[idx] = sorted[swapIdx];
        sorted[swapIdx] = temp;
      }
      sorted.forEach((item, i) => {
        item.order = i + 1;
      });
      store.supportGuideArticles = sorted;
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "SUPPORT_GUIDE_ARTICLE_REORDERED",
        entityName: "SupportGuideArticle",
        entityId: req.params.id,
        ipAddress: getClientIp(req),
        newValues: { direction: parsed.data.direction },
      });
      saveStore();
      res.json({ guideArticles: sorted });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/support/guide/:id", requireAuth, (req, res, next) => {
    try {
      const store = getStore();
      const caps = getSupportCapabilities(req.auth!, store);
      if (!caps.canManageGuide) {
        throw new AuthorizationError("حذف بنود الدليل التشغيلي متاح للإدارة والمصرح لهم فقط");
      }
      const list = store.supportGuideArticles || [];
      const idx = list.findIndex((a) => a.id === req.params.id);
      if (idx === -1) throw new NotFoundError("بند الدليل التشغيلي");
      const target = list[idx];
      if (target.isCoreGovernance) {
        throw new ValidationError(
          "لا يمكن حذف قواعد الحوكمة الأساسية الأربعة لنظام وسيط — يمكنك تعديل صياغتها فقط"
        );
      }
      list.splice(idx, 1);
      list.sort((a, b) => a.order - b.order).forEach((item, i) => {
        item.order = i + 1;
      });
      store.supportGuideArticles = list;
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "SUPPORT_GUIDE_ARTICLE_DELETED",
        entityName: "SupportGuideArticle",
        entityId: target.id,
        ipAddress: getClientIp(req),
        oldValues: { titleAr: target.titleAr, category: target.category },
      });
      saveStore();
      res.json({ success: true, guideArticles: list });
    } catch (err) {
      next(err);
    }
  });

  // Manager Support Settings
  router.get("/support/settings", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, SUPPORT_ANY_VIEW_PERMS);
      const store = getStore();
      res.json({ settings: getSupportSettings(store) });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/support/settings", requireAuth, (req, res, next) => {
    try {
      const store = getStore();
      const caps = getSupportCapabilities(req.auth!, store);
      if (!caps.canManageSettings) {
        throw new AuthorizationError("تحديث إعدادات الدعم الفني والدليل حصري لمالك المكتب ومدير المكتب");
      }
      const schema = z.object({
        urgentAudioAlertsEnabled: z.boolean().optional(),
        allowStaffReopenClosed: z.boolean().optional(),
        allowSupervisorsEditGuide: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("إعدادات الدعم الفني غير صالحة");

      const current = getSupportSettings(store);
      const nextSettings = {
        ...current,
        ...parsed.data,
        updatedAt: new Date().toISOString(),
      };
      store.office.settings.supportSettings = nextSettings;
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "SUPPORT_SETTINGS_UPDATED",
        entityName: "SupportSettings",
        entityId: store.office.id,
        ipAddress: getClientIp(req),
        oldValues: { ...current },
        newValues: { ...nextSettings },
      });
      saveStore();
      res.json({
        settings: nextSettings,
        capabilities: getSupportCapabilities(req.auth!, store),
      });
    } catch (err) {
      next(err);
    }
  });

  // Recycle Bin (Soft-Deleted Records across all modules with Preview, Cascade Restore, Retention Policy & Authorized Purge)
  const canAccessRecycleBin = (auth: AuthContext): boolean =>
    auth.isOwner ||
    hasAnyPermission(auth, [
      "recycle:view",
      "recycle:restore",
      "recycle:purge",
      "recycle:settings:manage",
      "office:manage",
    ]);

  const canSeeAllRecycleItems = (auth: AuthContext): boolean =>
    auth.isOwner ||
    auth.roles.includes("General Manager") ||
    auth.roles.includes("Operations Manager") ||
    hasAnyPermission(auth, ["audit:view", "office:manage"]);

  const canPurgeOperationalRecycleItems = (auth: AuthContext): boolean =>
    (auth.isOwner || auth.roles.includes("General Manager")) &&
    (auth.isOwner || hasAnyPermission(auth, ["recycle:purge", "office:manage"]));

  const canManageRecycleSettings = (auth: AuthContext): boolean =>
    (auth.isOwner || auth.roles.includes("General Manager")) &&
    (auth.isOwner || hasAnyPermission(auth, ["recycle:settings:manage", "office:manage"]));

  const canRestoreSpecificItem = (auth: AuthContext, item: RecycleBinItem): void => {
    const isAdmin = canSeeAllRecycleItems(auth);
    if (!auth.isOwner && !hasAnyPermission(auth, ["recycle:restore", "office:manage"])) {
      throw new AuthorizationError("ليس لديك صلاحية استعادة السجلات من سلة المهملات");
    }
    if (!isAdmin && item.deletedByUserId !== auth.userId) {
      throw new AuthorizationError("غير مصرح لك باستعادة هذا العنصر");
    }
    const store = getStore();
    const scope = getEffectiveCountryScope(auth);
    if (
      scope &&
      !isRecycleItemInCountryScope(item, store, scope, matchesCountryScope, auth.userId)
    ) {
      throw new AuthorizationError("هذا السجل خارج النطاق الجغرافي المصرح لحسابك");
    }

    if (item.entityType === "CANDIDATE" && !isAdmin) assertPerm(auth, ["candidates:manage", "recycle:restore"]);
    if (item.entityType === "CUSTOMER" && !isAdmin) assertPerm(auth, ["customers:manage", "recycle:restore"]);
    if (item.entityType === "REQUEST" && !isAdmin) assertPerm(auth, ["requests:manage", "recycle:restore"]);
    if (item.entityType === "CUSTOM_REPORT" && !isAdmin) assertPerm(auth, ["reports:view", "recycle:restore"]);
    if (
      item.entityType === "DAILY_BACKUP" &&
      !auth.isOwner &&
      !auth.roles.includes("General Manager") &&
      !hasAnyPermission(auth, ["office:manage"])
    ) {
      throw new AuthorizationError("استعادة النسخ الاحتياطية اليومية مخصصة لمالك المكتب أو المدير العام");
    }
    if (item.entityType === "MANUAL_REMINDER") {
      const rem = item.payload as unknown as ManualReminder;
      if (rem.userId !== auth.userId && !isAdmin) {
        throw new AuthorizationError("غير مصرح لك باستعادة تذكير شخصي لموظف آخر");
      }
    }
  };

  router.get("/recycle-bin", requireAuth, (req, res, next) => {
    try {
      if (!canAccessRecycleBin(req.auth!)) {
        throw new AuthorizationError("ليس لديك صلاحية عرض سلة المهملات");
      }
      const store = getStore();
      const autoPurgedCount = purgeExpiredRecycleBinItems(store, req.auth!.userId);
      if (autoPurgedCount > 0) saveStore();

      const settings = getRecycleBinSettings(store);
      const canSeeAll = canSeeAllRecycleItems(req.auth!);
      const canManageBackups =
        req.auth!.isOwner ||
        req.auth!.roles.includes("General Manager") ||
        hasAnyPermission(req.auth!, ["office:manage"]);
      const scope = getEffectiveCountryScope(req.auth!);
      const masking = getEffectiveFieldMasking(req.auth!);

      const visible = (store.recycleBin || []).filter((item) => {
        if (item.entityType === "DAILY_BACKUP" && !canManageBackups) return false;
        if (!canSeeAll && item.deletedByUserId !== req.auth!.userId) return false;
        if (
          scope &&
          !isRecycleItemInCountryScope(item, store, scope, matchesCountryScope, req.auth!.userId)
        ) {
          return false;
        }
        return true;
      });

      const items = visible.map((item) => {
        const deps = findMissingParentDependencies(item, store);
        const passportConflict =
          item.entityType === "CANDIDATE" ? checkCandidatePassportConflict(item, store) : null;
        let subtitle = sanitizeRecycleSubtitle(item.displaySubtitle);
        if (masking.hideFinancialAmounts && (item.entityType === "FINANCE_QUOTE" || item.entityType === "FINANCE_INVOICE" || item.entityType === "FINANCE_EXPENSE")) {
          subtitle = subtitle.replace(/[\d,]+(?:\.\d+)?\s*(?:ر\.س|SAR)/g, "•••••• ر.س");
        }
        if (masking.hideClientPhones && item.entityType === "CUSTOMER") {
          subtitle = subtitle.replace(/\+?\d[\d\s-]{6,}\d/g, "••••••");
        }
        return {
          id: item.id,
          entityType: item.entityType,
          categoryTab: getRecycleCategoryTab(item.entityType),
          entityId: item.entityId,
          displayTitle: item.displayTitle,
          displaySubtitle: subtitle,
          deletionReason: item.deletionReason || null,
          countryHint: item.countryHint || null,
          deletedByUserId: item.deletedByUserId,
          deletedByName: item.deletedByName,
          deletedAt: item.deletedAt,
          remainingDays: computeRemainingRetentionDays(item.deletedAt, settings.retentionDays),
          parentDependenciesCount: deps.length,
          hasPassportConflict: Boolean(passportConflict),
        };
      });

      res.json({
        items,
        settings,
        autoPurgedCount,
        canSeeAll,
        canRestore: req.auth!.isOwner || hasAnyPermission(req.auth!, ["recycle:restore", "office:manage"]),
        canPermanentDelete: canPurgeOperationalRecycleItems(req.auth!),
        canEmptyBin: req.auth!.isOwner,
        canManageSettings: canManageRecycleSettings(req.auth!),
        countryScope: scope,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/recycle-bin/settings", requireAuth, (req, res, next) => {
    try {
      if (!canManageRecycleSettings(req.auth!)) {
        throw new AuthorizationError("إعدادات سلة المهملات والاحتفاظ التلقائي متاحة فقط لمالك المكتب أو المدير العام");
      }
      const store = getStore();
      res.json({ settings: getRecycleBinSettings(store) });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/recycle-bin/settings", requireAuth, (req, res, next) => {
    try {
      if (!canManageRecycleSettings(req.auth!)) {
        throw new AuthorizationError("إعدادات سلة المهملات والاحتفاظ التلقائي متاحة فقط لمالك المكتب أو المدير العام");
      }
      const schema = z.object({
        retentionDays: z.union([z.literal(30), z.literal(60), z.literal(90), z.literal(0)]),
        requirePasswordForPurge: z.boolean(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات إعدادات سلة المهملات غير صالحة");

      const store = getStore();
      const prev = getRecycleBinSettings(store);
      const nextSettings: RecycleBinSettings = {
        retentionDays: parsed.data.retentionDays as RecycleBinRetentionDays,
        requirePasswordForPurge: parsed.data.requirePasswordForPurge,
        updatedAt: new Date().toISOString(),
      };
      store.office.settings.recycleBinSettings = nextSettings;
      const autoPurgedCount = purgeExpiredRecycleBinItems(store, req.auth!.userId);

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "RECYCLE_BIN_SETTINGS_UPDATED",
        entityName: "RecycleBinSettings",
        entityId: store.office.id,
        ipAddress: getClientIp(req),
        oldValues: { retentionDays: prev.retentionDays, requirePasswordForPurge: prev.requirePasswordForPurge },
        newValues: {
          retentionDays: nextSettings.retentionDays,
          requirePasswordForPurge: nextSettings.requirePasswordForPurge,
          autoPurgedCount,
        },
      });
      saveStore();
      res.json({ settings: nextSettings, autoPurgedCount });
    } catch (err) {
      next(err);
    }
  });

  router.get("/recycle-bin/:id/preview", requireAuth, (req, res, next) => {
    try {
      if (!canAccessRecycleBin(req.auth!)) {
        throw new AuthorizationError("ليس لديك صلاحية معاينة سجلات سلة المهملات");
      }
      const store = getStore();
      const item = (store.recycleBin || []).find((i) => i.id === req.params.id);
      if (!item) throw new NotFoundError("العنصر المحذوف");

      const canManageBackups =
        req.auth!.isOwner ||
        req.auth!.roles.includes("General Manager") ||
        hasAnyPermission(req.auth!, ["office:manage"]);
      if (item.entityType === "DAILY_BACKUP" && !canManageBackups) {
        throw new AuthorizationError("معاينة النسخ الاحتياطية المحذوفة مخصصة لمالك المكتب أو المدير العام");
      }
      const canSeeAll = canSeeAllRecycleItems(req.auth!);
      if (!canSeeAll && item.deletedByUserId !== req.auth!.userId) {
        throw new AuthorizationError("غير مصرح لك بمعاينة هذا السجل");
      }
      const scope = getEffectiveCountryScope(req.auth!);
      if (
        scope &&
        !isRecycleItemInCountryScope(item, store, scope, matchesCountryScope, req.auth!.userId)
      ) {
        throw new AuthorizationError("هذا السجل خارج النطاق الجغرافي المصرح لحسابك");
      }

      const masking = getEffectiveFieldMasking(req.auth!);
      const preview = buildMaskedRecyclePreview(item, store, masking);
      res.json({ preview });
    } catch (err) {
      next(err);
    }
  });

  router.post("/recycle-bin/:id/restore", requireAuth, async (req, res, next) => {
    try {
      const store = getStore();
      const item = (store.recycleBin || []).find((i) => i.id === req.params.id);
      if (!item) throw new NotFoundError("العنصر المحذوف");
      canRestoreSpecificItem(req.auth!, item);

      const cascadeParent = Boolean(req.body?.cascadeParent);

      // 1. Candidate Duplicate Passport Guard
      const passportConflict = checkCandidatePassportConflict(item, store);
      if (passportConflict) {
        throw new ConcurrencyConflictError(passportConflict.reasonAr);
      }

      // 2. Parent Dependency Cascade Check
      const missingParents = findMissingParentDependencies(item, store);
      if (missingParents.length > 0 && !cascadeParent) {
        res.status(409).json({
          error: `هذا السجل مرتبط بسجل أب موجود في سلة المهملات (${missingParents.map((p) => p.displayTitle).join("، ")})`,
          code: "PARENT_IN_RECYCLE_BIN",
          requiresCascade: true,
          missingParents,
        });
        return;
      }

      const cascadeRestored: Array<{ id: string; entityType: RecycleBinEntityType; displayTitle: string }> = [];
      for (const dep of missingParents) {
        const depIdx = store.recycleBin.findIndex((x) => x.id === dep.recycleId);
        if (depIdx === -1) continue;
        const depItem = store.recycleBin[depIdx];
        // Also validate no duplicate passport if parent is a Candidate
        const depConflict = checkCandidatePassportConflict(depItem, store);
        if (depConflict) {
          throw new ConcurrencyConflictError(depConflict.reasonAr);
        }
        applySinglePayloadRestore(depItem, store);
        store.recycleBin.splice(depIdx, 1);
        cascadeRestored.push({
          id: depItem.entityId,
          entityType: depItem.entityType,
          displayTitle: depItem.displayTitle,
        });
      }

      const idx = store.recycleBin.findIndex((i) => i.id === item.id);
      if (idx !== -1) store.recycleBin.splice(idx, 1);
      const summary = applySinglePayloadRestore(item, store);

      const restoredCode =
        item.payload && typeof (item.payload as Record<string, unknown>).code === "string"
          ? String((item.payload as Record<string, unknown>).code)
          : undefined;

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: cascadeRestored.length > 0 ? "RECYCLE_BIN_CASCADE_RESTORED" : "RECYCLE_BIN_RESTORED",
        entityName: item.entityType,
        entityId: item.entityId,
        ipAddress: getClientIp(req),
        newValues: {
          displayTitle: item.displayTitle,
          code: restoredCode,
          cascadeRestoredCount: cascadeRestored.length,
          cascadeParents: cascadeRestored.map((p) => p.displayTitle),
        },
      });
      await saveStoreAndFlush();
      res.json({
        success: true,
        restored: {
          id: item.entityId,
          entityType: item.entityType,
          displayTitle: item.displayTitle,
          code: restoredCode,
        },
        cascadeRestored,
        recalculatedSummaryAr: summary.recalculatedSummaryAr,
        recalculatedSummaryEn: summary.recalculatedSummaryEn,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/recycle-bin/bulk-restore", requireAuth, async (req, res, next) => {
    try {
      const schema = z.object({
        ids: z.array(z.string().min(1)).min(1).max(200),
        cascadeParent: z.boolean().default(true),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("يرجى تحديد سجل واحد على الأقل للاستعادة");

      const store = getStore();
      const restoredIds: string[] = [];
      const skipped: Array<{ id: string; displayTitle: string; reason: string }> = [];
      let cascadeRestoredCount = 0;

      for (const recId of parsed.data.ids) {
        const item = (store.recycleBin || []).find((i) => i.id === recId);
        if (!item) continue;
        try {
          canRestoreSpecificItem(req.auth!, item);
        } catch (err) {
          skipped.push({
            id: item.id,
            displayTitle: item.displayTitle,
            reason: err instanceof Error ? err.message : "غير مصرح",
          });
          continue;
        }
        const conflict = checkCandidatePassportConflict(item, store);
        if (conflict) {
          skipped.push({ id: item.id, displayTitle: item.displayTitle, reason: conflict.reasonAr });
          continue;
        }
        const deps = findMissingParentDependencies(item, store);
        if (deps.length > 0 && !parsed.data.cascadeParent) {
          skipped.push({
            id: item.id,
            displayTitle: item.displayTitle,
            reason: `مرتبط بسجل أب محذوف (${deps.map((d) => d.displayTitle).join("، ")})`,
          });
          continue;
        }
        let depFailed = false;
        for (const dep of deps) {
          const depIdx = store.recycleBin.findIndex((x) => x.id === dep.recycleId);
          if (depIdx === -1) continue;
          const depItem = store.recycleBin[depIdx];
          const depConflict = checkCandidatePassportConflict(depItem, store);
          if (depConflict) {
            skipped.push({ id: item.id, displayTitle: item.displayTitle, reason: depConflict.reasonAr });
            depFailed = true;
            break;
          }
          applySinglePayloadRestore(depItem, store);
          store.recycleBin.splice(depIdx, 1);
          cascadeRestoredCount += 1;
        }
        if (depFailed) continue;

        const curIdx = store.recycleBin.findIndex((x) => x.id === item.id);
        if (curIdx !== -1) store.recycleBin.splice(curIdx, 1);
        applySinglePayloadRestore(item, store);
        restoredIds.push(item.id);
      }

      if (restoredIds.length > 0) {
        appendAuditLog({
          actorUserId: req.auth!.userId,
          action: "RECYCLE_BIN_BULK_RESTORED",
          entityName: "RecycleBin",
          entityId: "bulk-restore",
          ipAddress: getClientIp(req),
          newValues: {
            restoredCount: restoredIds.length,
            cascadeRestoredCount,
            skippedCount: skipped.length,
          },
        });
        await saveStoreAndFlush();
      }
      res.json({ success: true, restoredIds, skipped, cascadeRestoredCount });
    } catch (err) {
      next(err);
    }
  });

  const verifyPurgePasswordIfRequired = (
    auth: AuthContext,
    store: DatabaseState,
    currentPassword: unknown,
    isOwnReminderOnly: boolean,
    alwaysRequire = false
  ): void => {
    const settings = getRecycleBinSettings(store);
    if (!alwaysRequire && (!settings.requirePasswordForPurge || isOwnReminderOnly)) return;
    const pwd = typeof currentPassword === "string" ? currentPassword : "";
    if (!pwd) {
      throw new ValidationError("يرجى إدخال كلمة المرور الحالية لتأكيد الحذف النهائي");
    }
    if (!auth.user.passwordHash || !verifyPasswordSync(pwd, auth.user.passwordHash)) {
      throw new AuthenticationError("كلمة المرور الحالية غير صحيحة — تعذر تنفيذ الحذف النهائي");
    }
  };

  router.delete("/recycle-bin/:id", requireAuth, (req, res, next) => {
    try {
      const store = getStore();
      const idx = (store.recycleBin || []).findIndex((i) => i.id === req.params.id);
      if (idx === -1) throw new NotFoundError("العنصر المحذوف");
      const item = store.recycleBin[idx];

      const isTopAdmin = canPurgeOperationalRecycleItems(req.auth!);
      const isOwnReminder =
        item.entityType === "MANUAL_REMINDER" && item.deletedByUserId === req.auth!.userId;

      if (!isTopAdmin && !isOwnReminder) {
        throw new AuthorizationError("الحذف النهائي من سلة المهملات حصري لمالك المكتب والمدير العام فقط");
      }

      verifyPurgePasswordIfRequired(req.auth!, store, req.body?.currentPassword, isOwnReminder);

      store.recycleBin.splice(idx, 1);
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "RECYCLE_BIN_PURGED",
        entityName: item.entityType,
        entityId: item.entityId,
        ipAddress: getClientIp(req),
        oldValues: { displayTitle: item.displayTitle, deletionReason: item.deletionReason || null },
      });
      saveStore();
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  });

  router.post("/recycle-bin/bulk-purge", requireAuth, (req, res, next) => {
    try {
      if (!canPurgeOperationalRecycleItems(req.auth!)) {
        throw new AuthorizationError("الحذف النهائي الجماعي متاح فقط لمالك المكتب والمدير العام");
      }
      const schema = z.object({
        ids: z.array(z.string().min(1)).min(1).max(200),
        currentPassword: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("يرجى تحديد عناصر للحذف النهائي");

      const store = getStore();
      verifyPurgePasswordIfRequired(req.auth!, store, parsed.data.currentPassword, false);

      const idSet = new Set(parsed.data.ids);
      const removed: RecycleBinItem[] = [];
      store.recycleBin = (store.recycleBin || []).filter((item) => {
        if (idSet.has(item.id)) {
          removed.push(item);
          return false;
        }
        return true;
      });

      if (removed.length > 0) {
        appendAuditLog({
          actorUserId: req.auth!.userId,
          action: "RECYCLE_BIN_BULK_PURGED",
          entityName: "RecycleBin",
          entityId: "bulk-purge",
          ipAddress: getClientIp(req),
          oldValues: {
            purgedCount: removed.length,
            titles: removed.slice(0, 15).map((r) => r.displayTitle),
          },
        });
        saveStore();
      }
      res.json({ success: true, purgedCount: removed.length });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/recycle-bin", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        throw new AuthorizationError("إفراغ سلة المهملات بالكامل صلاحية سيادية حصرية لمالك المكتب فقط");
      }
      const store = getStore();
      const settings = getRecycleBinSettings(store);
      verifyPurgePasswordIfRequired(
        req.auth!,
        store,
        req.body?.currentPassword,
        false,
        settings.requirePasswordForPurge
      );
      if (!settings.requirePasswordForPurge && req.body?.confirmEmpty !== true) {
        throw new ValidationError("يرجى تأكيد إفراغ سلة المهملات بالكامل");
      }

      const count = (store.recycleBin || []).length;
      store.recycleBin = [];
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "RECYCLE_BIN_EMPTIED",
        entityName: "RecycleBin",
        entityId: store.office.id,
        ipAddress: getClientIp(req),
        oldValues: { purgedCount: count },
      });
      saveStore();
      res.json({ success: true, purgedCount: count });
    } catch (err) {
      next(err);
    }
  });

  router.get("/audit-logs", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["audit:view"]);
      const store = getStore();
      const q = (req.query.q?.toString() || "").trim().toLowerCase();
      const actorFilter = (req.query.actor?.toString() || "").trim();
      const actionFilter = (req.query.action?.toString() || "").trim();
      const fromStr = (req.query.from?.toString() || "").trim();
      const toStr = (req.query.to?.toString() || "").trim();
      const rawLimit = Number(req.query.limit || 250);
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(10, rawLimit), 500) : 250;

      const fromMs = fromStr ? Date.parse(`${fromStr}T00:00:00.000Z`) : NaN;
      const toMs = toStr ? Date.parse(`${toStr}T23:59:59.999Z`) : NaN;

      const filtered = store.auditLogs.filter((entry) => {
        if (actorFilter && entry.actorName !== actorFilter && entry.actorUserId !== actorFilter) {
          return false;
        }
        if (actionFilter && entry.action !== actionFilter) {
          return false;
        }
        if (Number.isFinite(fromMs) || Number.isFinite(toMs)) {
          const t = Date.parse(entry.createdAt);
          if (Number.isFinite(fromMs) && t < fromMs) return false;
          if (Number.isFinite(toMs) && t > toMs) return false;
        }
        if (q) {
          const hay = [
            String(entry.sequenceNumber),
            entry.action,
            entry.actorName,
            entry.entityName,
            entry.entityId,
            entry.ipAddress,
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const actors = Array.from(new Set(store.auditLogs.map((l) => l.actorName).filter(Boolean)));
      const actions = Array.from(new Set(store.auditLogs.map((l) => l.action).filter(Boolean)));

      const deletedUserIds = new Set(
        store.users.filter((u) => Boolean(u.deletedAt)).map((u) => u.id)
      );
      const auditLogs = filtered.slice(0, limit).map((entry) => ({
        ...entry,
        actorDeleted: entry.actorUserId ? deletedUserIds.has(entry.actorUserId) : false,
      }));

      res.json({
        auditLogs,
        totalMatching: filtered.length,
        totalLogs: store.auditLogs.length,
        actors,
        actions,
      });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // WASIT / ESNAD AI Operational Assistant (/api/ai/* & /api/assistant/*)
}
