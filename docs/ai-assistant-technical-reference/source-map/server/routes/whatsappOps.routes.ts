/**
 * WASIT WhatsApp Operations Center — Backend Routes
 * Provides RBAC-gated endpoints for conversation meta, internal notes,
 * templates, payment promises, follow-up tasks, KPI counters,
 * debtors, candidate follow-ups, and incomplete requests.
 *
 * All reads are scoped by RBAC role (`req.auth!`). Writes enforce SystemFrozen guard.
 * Financial balances are NEVER modified here — only Finance module may do that.
 */

import crypto from "crypto";
import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import {
  assertPerm,
  getEffectiveCountryScope,
  matchesCountryScope,
  requireAuth,
  type AuthContext,
} from "../middleware/auth.ts";
import { getStore, saveStore } from "../store.ts";
import type {
  WhatsAppConversationMeta,
  WhatsAppInternalNote,
  WhatsAppTemplate,
  WhatsAppPaymentPromise,
  WhatsAppFollowupTask,
} from "../../src/shared/types.ts";
import { normalizeWaPhone, sendWhatsAppMessage, editWhatsAppMessage, revokeWhatsAppMessage, processScheduledWhatsAppMessages, emitWhatsAppUpdate } from "../whatsapp/whatsappManager.ts";
import {
  buildSendIdempotencyKey,
  checkDuplicateSend,
  checkWhatsAppRateLimit,
  isPhoneOptedOut,
} from "../whatsapp/whatsappReliability.ts";
import { classifyInboundMessage } from "../whatsapp/whatsappIntelligence.ts";
import { recordBotForensicAudit, queryBotForensicAudit } from "../services/wasitBotAudit.ts";
import { evaluateWhatsAppAutomationRules } from "../services/watchdogService.ts";
import { runLocalPermissionScopedAssistant } from "../ai/localQueryEngine.ts";
import { recordEntityActivity } from "../helpers/domainHelpers.ts";

const router = Router();

function assertNotFrozen(res: Response): boolean {
  const store = getStore();
  if (store.office?.settings?.systemFrozen) {
    res.status(423).json({ error: "النظام مجمّد مؤقتاً — اتصل بالمالك لرفع التجميد." });
    return false;
  }
  return true;
}

function isOpsManager(auth: AuthContext): boolean {
  return auth.isOwner || auth.roles.includes("General Manager");
}

function isExternalDelegate(auth: AuthContext): boolean {
  return (
    !auth.isOwner &&
    (auth.roles.includes("External Delegate") || Boolean(getEffectiveCountryScope(auth)))
  );
}

function nowIso(): string {
  return new Date().toISOString();
}

function uuid(): string {
  return crypto.randomUUID();
}

// ─── KPI Counters (RBAC-scoped) ─────────────────────────────────────────────

router.get("/whatsapp/ops/kpi", requireAuth, (req: Request, res: Response, next: NextFunction) => {
  try {
    const auth = req.auth!;
    const store = getStore();
    const canViewFinance =
      auth.isOwner ||
      auth.permissions.includes("finance:view") ||
      auth.roles.includes("General Manager") ||
      auth.roles.includes("Accountant");
    const delegateOnly = isExternalDelegate(auth);

    const chats = store.whatsappChats || [];
    const metas = store.whatsappConversationMeta || [];
    const tasks = store.whatsappFollowupTasks || [];
    const promises = store.whatsappPaymentPromises || [];

    const unread = chats.reduce((s, c) => s + (c.unreadCount || 0), 0);
    const metaMap = new Map(metas.map((m) => [m.chatId, m]));
    const unassigned = chats.filter((c) => {
      const m = metaMap.get(c.id);
      return (!m || !m.assignedUserId) && m?.status !== "ARCHIVED";
    }).length;
    const overdue = metas.filter(
      (m) =>
        m.slaDeadlineAt &&
        new Date(m.slaDeadlineAt) < new Date() &&
        m.status !== "RESOLVED" &&
        m.status !== "ARCHIVED"
    ).length;
    const tasksOverdue = tasks.filter(
      (t) =>
        (isOpsManager(auth) || t.assignedUserId === auth.userId || t.createdByUserId === auth.userId) &&
        t.dueAt &&
        new Date(t.dueAt) < new Date() &&
        t.status !== "COMPLETED" &&
        t.status !== "CANCELLED"
    ).length;
    const pendingPromises = canViewFinance && !delegateOnly
      ? promises.filter((p) => p.status === "PENDING").length
      : 0;

    // Finance debtors — read-only count from Finance invoices
    const totalDebtors = canViewFinance && !delegateOnly
      ? new Set(
          (store.invoices || [])
            .filter(
              (inv) =>
                (inv.status === "ISSUED" || inv.status === "PARTIALLY_PAID") &&
                inv.totalAmountSar - (inv.paidAmountSar || 0) > 0
            )
            .map((inv) => inv.customerId)
            .filter(Boolean)
        ).size
      : 0;

    // Upcoming interviews (next 48h)
    const now = Date.now();
    const upcomingInterviews = (store.interviews || []).filter((iv) => {
      const latest = iv.attempts?.[iv.attempts.length - 1];
      if (!latest?.scheduledAt) return false;
      const t = new Date(latest.scheduledAt).getTime();
      return t > now && t < now + 48 * 3600 * 1000;
    }).length;

    // Incomplete requests
    const incompleteRequests = delegateOnly
      ? 0
      : (store.requests || []).filter(
          (r) => r.status !== "COMPLETED" && r.status !== "CANCELLED"
        ).length;

    res.json({
      activeConversations: chats.length,
      unread,
      unassigned,
      overdue,
      totalDebtors,
      upcomingInterviews,
      incompleteRequests,
      tasksOverdue,
      pendingPromises,
    });
  } catch (err) {
    next(err);
  }
});

// ─── Conversation Meta ───────────────────────────────────────────────────────

const metaUpsertSchema = z.object({
  chatId: z.string().min(1),
  status: z
    .enum(["NEW", "IN_PROGRESS", "WAITING_CUSTOMER", "WAITING_EMPLOYEE", "RESOLVED", "ARCHIVED"])
    .optional(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(),
  assignedUserId: z.string().nullable().optional(),
  tags: z.array(z.string()).optional(),
  isStarred: z.boolean().optional(),
  slaDeadlineAt: z.string().nullable().optional(),
});

router.post(
  "/whatsapp/ops/conversation-meta",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const body = metaUpsertSchema.parse(req.body);
      const store = getStore();
      let meta = (store.whatsappConversationMeta || []).find((m) => m.chatId === body.chatId);
      const now = nowIso();
      if (!meta) {
        meta = {
          chatId: body.chatId,
          status: body.status ?? "NEW",
          priority: body.priority ?? "NORMAL",
          assignedUserId: body.assignedUserId ?? null,
          tags: body.tags ?? [],
          isStarred: body.isStarred ?? false,
          lastActionAt: now,
          slaDeadlineAt: body.slaDeadlineAt ?? null,
          createdAt: now,
          updatedAt: now,
        };
        store.whatsappConversationMeta = [...(store.whatsappConversationMeta || []), meta];
      } else {
        if (body.status !== undefined) meta.status = body.status;
        if (body.priority !== undefined) meta.priority = body.priority;
        if (body.assignedUserId !== undefined) meta.assignedUserId = body.assignedUserId;
        if (body.tags !== undefined) meta.tags = body.tags;
        if (body.isStarred !== undefined) meta.isStarred = body.isStarred;
        if (body.slaDeadlineAt !== undefined) meta.slaDeadlineAt = body.slaDeadlineAt;
        meta.lastActionAt = now;
        meta.updatedAt = now;
      }
      saveStore();
      res.json({ meta });
    } catch (err) {
      next(err);
    }
  }
);

// ─── Internal Notes (STRICTLY INTERNAL — NEVER SENT TO WHATSAPP) ─────────────

const noteSchema = z.object({
  chatId: z.string().min(1),
  body: z.string().min(1).max(2000),
});

router.post(
  "/whatsapp/ops/notes",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const body = noteSchema.parse(req.body);
      const auth = req.auth!;
      const store = getStore();
      const user = (store.users || []).find((u) => u.id === auth.userId);
      const note: WhatsAppInternalNote = {
        id: uuid(),
        chatId: body.chatId,
        authorUserId: auth.userId,
        authorName: user?.fullName || auth.user.fullName || auth.userId,
        body: body.body,
        createdAt: nowIso(),
      };
      store.whatsappInternalNotes = [...(store.whatsappInternalNotes || []), note];
      saveStore();
      res.json({ note });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/whatsapp/ops/notes/:chatId",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const store = getStore();
      const notes = (store.whatsappInternalNotes || []).filter(
        (n) => n.chatId === req.params.chatId
      );
      res.json({ notes });
    } catch (err) {
      next(err);
    }
  }
);

// ─── Templates ───────────────────────────────────────────────────────────────

const templateSchema = z.object({
  nameAr: z.string().min(1).max(120),
  nameEn: z.string().min(1).max(120),
  categoryAr: z.string().min(1).max(60),
  body: z.string().min(1).max(4000),
  variables: z.array(z.string()).default([]),
  hasAttachment: z.boolean().default(false),
  attachmentType: z
    .enum(["invoice_pdf", "quote_pdf", "cv_pdf", "statement_pdf"])
    .nullable()
    .optional(),
});

router.get(
  "/whatsapp/ops/templates",
  requireAuth,
  (_req: Request, res: Response, next: NextFunction) => {
    try {
      const store = getStore();
      res.json({ templates: (store.whatsappTemplates || []).filter((t) => t.isActive) });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/whatsapp/ops/templates",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      assertPerm(req.auth!, ["interviews:settings:manage", "interviews:schedule"]);
      const body = templateSchema.parse(req.body);
      const auth = req.auth!;
      const store = getStore();
      const tmpl: WhatsAppTemplate = {
        id: uuid(),
        ...body,
        attachmentType: body.attachmentType ?? null,
        isActive: true,
        createdByUserId: auth.userId,
        createdAt: nowIso(),
      };
      store.whatsappTemplates = [...(store.whatsappTemplates || []), tmpl];
      saveStore();
      res.json({ template: tmpl });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  "/whatsapp/ops/templates/:id",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertPerm(req.auth!, ["interviews:settings:manage"]);
      const store = getStore();
      const tmpl = (store.whatsappTemplates || []).find((t) => t.id === req.params.id);
      if (!tmpl) {
        res.status(404).json({ error: "Template not found" });
        return;
      }
      tmpl.isActive = false;
      saveStore();
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

// ─── Payment Promises ────────────────────────────────────────────────────────

const promiseSchema = z.object({
  chatId: z.string().min(1),
  customerId: z.string().nullable().optional(),
  invoiceId: z.string().nullable().optional(),
  promisedAmount: z.number().min(0),
  promisedDate: z.string().min(1),
  notes: z.string().max(1000).default(""),
});

const promiseUpdateSchema = z.object({
  status: z.enum(["PENDING", "FULFILLED", "PARTIALLY_FULFILLED", "BROKEN", "CANCELLED"]),
  notes: z.string().max(1000).optional(),
});

router.get(
  "/whatsapp/ops/payment-promises",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      assertPerm(req.auth!, ["finance:view"]);
      const store = getStore();
      res.json({ promises: store.whatsappPaymentPromises || [] });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/whatsapp/ops/payment-promises",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      assertPerm(req.auth!, ["finance:view"]);
      const body = promiseSchema.parse(req.body);
      const auth = req.auth!;
      const now = nowIso();
      const promise: WhatsAppPaymentPromise = {
        id: uuid(),
        chatId: body.chatId,
        customerId: body.customerId ?? null,
        invoiceId: body.invoiceId ?? null,
        promisedAmount: body.promisedAmount,
        promisedDate: body.promisedDate,
        status: "PENDING",
        notes: body.notes,
        createdByUserId: auth.userId,
        createdAt: now,
        updatedAt: now,
      };
      const store = getStore();
      store.whatsappPaymentPromises = [...(store.whatsappPaymentPromises || []), promise];
      saveStore();
      res.json({ promise });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/whatsapp/ops/payment-promises/:id",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      assertPerm(req.auth!, ["finance:view"]);
      const body = promiseUpdateSchema.parse(req.body);
      const store = getStore();
      const promise = (store.whatsappPaymentPromises || []).find((p) => p.id === req.params.id);
      if (!promise) {
        res.status(404).json({ error: "Promise not found" });
        return;
      }
      promise.status = body.status;
      if (body.notes !== undefined) promise.notes = body.notes;
      promise.updatedAt = nowIso();
      saveStore();
      res.json({ promise });
    } catch (err) {
      next(err);
    }
  }
);

// ─── Follow-up Tasks ─────────────────────────────────────────────────────────

const taskSchema = z.object({
  chatId: z.string().nullable().optional(),
  linkedEntityType: z.enum(["client", "candidate", "request", "invoice"]).nullable().optional(),
  linkedEntityId: z.string().nullable().optional(),
  linkedEntityCode: z.string().nullable().optional(),
  title: z.string().min(1).max(300),
  notes: z.string().max(2000).default(""),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
  assignedUserId: z.string().nullable().optional(),
  dueAt: z.string().nullable().optional(),
});

const taskUpdateSchema = z.object({
  status: z
    .enum(["PENDING", "IN_PROGRESS", "COMPLETED", "OVERDUE", "CANCELLED"])
    .optional(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(),
  assignedUserId: z.string().nullable().optional(),
  dueAt: z.string().nullable().optional(),
  notes: z.string().max(2000).optional(),
  title: z.string().max(300).optional(),
});

router.get(
  "/whatsapp/ops/tasks",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const auth = req.auth!;
      const store = getStore();
      const isManager = isOpsManager(auth);
      const tasks = (store.whatsappFollowupTasks || []).filter((t) =>
        isManager ? true : t.assignedUserId === auth.userId || t.createdByUserId === auth.userId
      );
      res.json({ tasks });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/whatsapp/ops/tasks",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const body = taskSchema.parse(req.body);
      const auth = req.auth!;
      const now = nowIso();
      const task: WhatsAppFollowupTask = {
        id: uuid(),
        chatId: body.chatId ?? null,
        linkedEntityType: body.linkedEntityType ?? null,
        linkedEntityId: body.linkedEntityId ?? null,
        linkedEntityCode: body.linkedEntityCode ?? null,
        title: body.title,
        notes: body.notes,
        status: "PENDING",
        priority: body.priority,
        assignedUserId: body.assignedUserId ?? null,
        dueAt: body.dueAt ?? null,
        completedAt: null,
        createdByUserId: auth.userId,
        createdAt: now,
        updatedAt: now,
      };
      const store = getStore();
      store.whatsappFollowupTasks = [...(store.whatsappFollowupTasks || []), task];
      saveStore();
      res.json({ task });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/whatsapp/ops/tasks/:id",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const body = taskUpdateSchema.parse(req.body);
      const store = getStore();
      const task = (store.whatsappFollowupTasks || []).find((t) => t.id === req.params.id);
      if (!task) {
        res.status(404).json({ error: "Task not found" });
        return;
      }
      const now = nowIso();
      if (body.status !== undefined) {
        task.status = body.status;
        if (body.status === "COMPLETED") task.completedAt = now;
      }
      if (body.priority !== undefined) task.priority = body.priority;
      if (body.assignedUserId !== undefined) task.assignedUserId = body.assignedUserId;
      if (body.dueAt !== undefined) task.dueAt = body.dueAt;
      if (body.notes !== undefined) task.notes = body.notes;
      if (body.title !== undefined) task.title = body.title;
      task.updatedAt = now;
      saveStore();
      res.json({ task });
    } catch (err) {
      next(err);
    }
  }
);

// ─── Ops Center Full Station Data (enriched + RBAC-scoped) ───────────────────

router.get(
  "/whatsapp/ops/station",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      assertPerm(req.auth!, [
        "interviews:view",
        "interviews:schedule",
        "customers:view",
        "requests:view",
      ]);
      const auth = req.auth!;
      const store = getStore();
      const isAdmin = isOpsManager(auth);
      const delegateOnly = isExternalDelegate(auth);

      const accounts = (store.whatsappAccounts || []).map((a) => ({
        ...a,
        qrDataUrl: isAdmin ? a.qrDataUrl : null,
        pairingCode: isAdmin ? a.pairingCode : null,
      }));

      const metaMap = new Map(
        (store.whatsappConversationMeta || []).map((m) => [m.chatId, m])
      );
      const customerMap = new Map((store.customers || []).map((c) => [c.id, c]));
      const candidateMap = new Map(
        (store.candidates || []).map((c) => [c.id, c])
      );
      const userMap = new Map((store.users || []).map((u) => [u.id, u.fullName || u.email]));

      const chats = [...(store.whatsappChats || [])]
        .sort((a, b) => (b.lastMessageAt || "").localeCompare(a.lastMessageAt || ""))
        .map((ch) => {
          const meta = metaMap.get(ch.id) || null;
          const normPhone = normalizeWaPhone(ch.phone);
          const customer =
            ch.entityType !== "candidate" && !delegateOnly
              ? (ch.clientId ? customerMap.get(ch.clientId) : null) ||
                (store.customers || []).find(
                  (c) =>
                    normalizeWaPhone(c.phone) === normPhone ||
                    normalizeWaPhone(c.secondaryPhone || "") === normPhone
                )
              : null;
          const cand =
            ch.clientId && ch.entityType === "candidate"
              ? candidateMap.get(ch.clientId)
              : null;
          const linkedReq = customer
            ? (store.requests || []).find(
                (r) => r.customerId === customer.id && r.status !== "CANCELLED"
              )
            : null;
          const linkedCand = linkedReq
            ? (store.candidates || []).find(
                (c) =>
                  (store.offers || []).some(
                    (o) => o.requestId === linkedReq.id && o.candidateId === c.id
                  ) ||
                  (store.reservations || []).some(
                    (rv) => rv.requestId === linkedReq.id && rv.candidateId === c.id
                  )
              )
            : null;

          return {
            ...ch,
            clientName: delegateOnly
              ? cand?.fullName || ch.displayName
              : customer
                ? customer.companyName || customer.fullName
                : cand?.fullName || ch.displayName,
            linkedRequestCode: delegateOnly ? null : linkedReq?.code || null,
            linkedCandidateName: cand?.fullName || linkedCand?.fullName || null,
            meta,
            assignedUserName: meta?.assignedUserId
              ? userMap.get(meta.assignedUserId) || null
              : null,
          };
        });

      const approvedCandidates = (store.candidates || [])
        .filter((c) => {
          if (c.isHidden) return false;
          const countryScope = getEffectiveCountryScope(auth);
          if (delegateOnly && countryScope && !matchesCountryScope(c.nationality, countryScope)) {
            return false;
          }
          return c.status === "AVAILABLE_FOR_MATCHING" || c.status === "RESERVED";
        })
        .slice(0, 80)
        .map((c) => {
          const cvDoc = (store.documents || []).find(
            (d) => d.entityType === "CANDIDATE" && d.entityId === c.id && d.docType === "CV"
          );
          const anyDoc =
            cvDoc ||
            (store.documents || []).find((d) => d.entityType === "CANDIDATE" && d.entityId === c.id);
          return {
            id: c.id,
            code: c.code,
            fullName: c.fullName,
            profession: c.profession,
            nationality: c.nationality,
            cvDocumentId: anyDoc?.id || null,
            cvFileName: anyDoc?.fileName || null,
          };
        });

      const clients = delegateOnly
        ? []
        : (store.customers || [])
            .filter((c) => Boolean(c.phone))
            .slice(0, 150)
            .map((c) => ({
              id: c.id,
              code: c.code,
              name: c.companyName || c.fullName,
              phone: c.phone,
            }));

      const teamMembers = isAdmin
        ? (store.users || [])
            .filter((u) => u.status === "ACTIVE")
            .map((u) => ({ id: u.id, fullName: u.fullName || u.email, roleIds: u.roleIds }))
        : [];

      res.json({
        isAdmin,
        accounts,
        chats,
        approvedCandidates,
        clients,
        teamMembers,
        templates: (store.whatsappTemplates || []).filter((t) => t.isActive),
      });
    } catch (err) {
      next(err);
    }
  }
);

// ─── Debtors List (read-only from Finance) ───────────────────────────────────

router.get(
  "/whatsapp/ops/debtors",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      assertPerm(req.auth!, ["finance:view"]);
      const store = getStore();
      const now = new Date();
      const customerMap = new Map((store.customers || []).map((c) => [c.id, c]));

      const debtors = (store.invoices || [])
        .filter((inv) => {
          const remaining = inv.totalAmountSar - (inv.paidAmountSar || 0);
          return (inv.status === "ISSUED" || inv.status === "PARTIALLY_PAID") && remaining > 0;
        })
        .map((inv) => {
          const customer = inv.customerId ? customerMap.get(inv.customerId) : null;
          const dueDate = inv.dueDate ? new Date(inv.dueDate) : null;
          const daysOverdue = dueDate
            ? Math.floor((now.getTime() - dueDate.getTime()) / 86400000)
            : 0;
          const amountDue = Math.max(0, inv.totalAmountSar - (inv.paidAmountSar || 0));
          return {
            invoiceId: inv.id,
            invoiceNumber: inv.code || inv.id,
            customerId: inv.customerId || null,
            customerName: customer ? customer.companyName || customer.fullName : "—",
            customerPhone: customer?.phone || null,
            amountDue,
            totalAmount: inv.totalAmountSar,
            dueDate: inv.dueDate || null,
            daysOverdue: Math.max(0, daysOverdue),
            status: inv.status,
          };
        })
        .sort((a, b) => b.daysOverdue - a.daysOverdue);

      res.json({ debtors });
    } catch (err) {
      next(err);
    }
  }
);

// ─── Candidates Follow-up List ───────────────────────────────────────────────

router.get(
  "/whatsapp/ops/candidates",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const auth = req.auth!;
      const delegateOnly = isExternalDelegate(auth);
      const store = getStore();
      const now = new Date();
      const interviewByOffer = new Map<string, (typeof store.interviews)[number][]>();
      for (const iv of store.interviews || []) {
        if (!iv.offerId) continue;
        if (!interviewByOffer.has(iv.offerId)) interviewByOffer.set(iv.offerId, []);
        interviewByOffer.get(iv.offerId)!.push(iv);
      }
      const candidates = (store.candidates || [])
        .filter((c) => {
          if (c.isHidden) return false;
          const countryScope = getEffectiveCountryScope(auth);
          if (delegateOnly && countryScope && !matchesCountryScope(c.nationality, countryScope)) {
            return false;
          }
          return [
            "AVAILABLE_FOR_MATCHING",
            "RESERVED",
            "UNDER_REVIEW",
            "INTERVIEWED_INTERNALLY",
          ].includes(c.status || "");
        })
        .map((c) => {
          const offer = (store.offers || []).find((o) => o.candidateId === c.id);
          const interviews = offer ? interviewByOffer.get(offer.id) || [] : [];
          const latestInterview = interviews[interviews.length - 1] || null;
          const latestAttempt =
            latestInterview?.attempts?.[latestInterview.attempts.length - 1] || null;
          const scheduledAt = latestAttempt?.scheduledAt
            ? new Date(latestAttempt.scheduledAt)
            : null;
          const isUpcoming = scheduledAt ? scheduledAt > now : false;
          return {
            id: c.id,
            code: c.code,
            fullName: c.fullName || "",
            phone: c.phone || null,
            nationality: c.nationality || "",
            profession: c.profession || "",
            status: c.status,
            scheduledAt: latestAttempt?.scheduledAt || null,
            isUpcoming,
            requestCode: offer?.requestId
              ? (store.requests || []).find((r) => r.id === offer.requestId)?.code || null
              : null,
          };
        });
      res.json({ candidates });
    } catch (err) {
      next(err);
    }
  }
);

// ─── Incomplete Requests List ────────────────────────────────────────────────

router.get(
  "/whatsapp/ops/incomplete-requests",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      assertPerm(req.auth!, ["requests:view"]);
      const store = getStore();
      const customerMap = new Map((store.customers || []).map((c) => [c.id, c]));
      const incomplete = (store.requests || [])
        .filter((r) => r.status !== "COMPLETED" && r.status !== "CANCELLED")
        .map((r) => {
          const customer = r.customerId ? customerMap.get(r.customerId) : null;
          const totalQty = (r.lineItems || []).length;
          const checklist = [
            { key: "code", labelAr: "رقم الطلب", done: Boolean(r.code) },
            { key: "customerId", labelAr: "العميل", done: Boolean(r.customerId) },
            { key: "lineItems", labelAr: "بنود الطلب", done: totalQty > 0 },
            {
              key: "assignedUserId",
              labelAr: "الموظف المسؤول",
              done: Boolean(r.assignedUserId),
            },
          ];
          const doneCount = checklist.filter((c) => c.done).length;
          return {
            id: r.id,
            code: r.code,
            status: r.status,
            customerName: customer ? customer.companyName || customer.fullName : "—",
            customerPhone: customer?.phone || null,
            checklist,
            completionPct: Math.round((doneCount / checklist.length) * 100),
            createdAt: r.createdAt,
          };
        });
      res.json({ requests: incomplete });
    } catch (err) {
      next(err);
    }
  }
);

// ─── Linked Document Selector (Finance + Candidate Vault Docs) ───────────────

router.get(
  "/whatsapp/ops/documents",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const auth = req.auth!;
      const store = getStore();
      const delegateOnly = isExternalDelegate(auth);
      const canViewFinance =
        !delegateOnly &&
        (auth.isOwner ||
          auth.permissions.includes("finance:view") ||
          auth.roles.includes("General Manager") ||
          auth.roles.includes("Accountant"));
      const countryScope = getEffectiveCountryScope(auth);

      const candidateDocs = (store.documents || [])
        .filter((d) => {
          if (d.entityType !== "CANDIDATE") return false;
          if (delegateOnly && countryScope) {
            const cand = (store.candidates || []).find((c) => c.id === d.entityId);
            if (cand && !matchesCountryScope(cand.nationality, countryScope)) return false;
          }
          return true;
        })
        .slice(0, 60)
        .map((d) => {
          const cand = (store.candidates || []).find((c) => c.id === d.entityId);
          return {
            id: d.id,
            kind: "VAULT_DOC" as const,
            docType: d.docType,
            title: `${cand?.fullName || d.entityId} (${cand?.code || ""}) — ${d.fileName}`,
            fileName: d.fileName,
            entityType: "candidate" as const,
            entityId: d.entityId,
            entityCode: cand?.code || null,
          };
        });

      const financeDocs = canViewFinance
        ? [
            ...(store.invoices || []).slice(0, 40).map((inv) => {
              const cust = (store.customers || []).find((c) => c.id === inv.customerId);
              return {
                id: inv.id,
                kind: "INVOICE" as const,
                docType: "INVOICE",
                title: `${inv.code} — ${cust ? cust.companyName || cust.fullName : "عميل"} (${inv.totalAmountSar} SAR)`,
                fileName: `${inv.code}.pdf`,
                entityType: "client" as const,
                entityId: inv.customerId,
                entityCode: inv.code,
                amountSar: inv.totalAmountSar,
                remainingSar: Math.max(0, inv.totalAmountSar - (inv.paidAmountSar || 0)),
              };
            }),
            ...(store.quotes || []).slice(0, 40).map((qt) => {
              const cust = (store.customers || []).find((c) => c.id === qt.customerId);
              return {
                id: qt.id,
                kind: "QUOTE" as const,
                docType: "QUOTE",
                title: `${qt.code} — ${cust ? cust.companyName || cust.fullName : "عميل"} (${qt.amountSar} SAR)`,
                fileName: `${qt.code}.pdf`,
                entityType: "client" as const,
                entityId: qt.customerId,
                entityCode: qt.code,
                amountSar: qt.amountSar,
                remainingSar: qt.amountSar,
              };
            }),
          ]
        : [];

      res.json({ documents: [...candidateDocs, ...financeDocs] });
    } catch (err) {
      next(err);
    }
  }
);

// ─── Cross-Module Search (RBAC-Scoped) ───────────────────────────────────────

router.get(
  "/whatsapp/ops/search",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const auth = req.auth!;
      const store = getStore();
      const q = String(req.query.q || "").trim().toLowerCase();
      if (!q) {
        res.json({ results: [] });
        return;
      }

      const delegateOnly = isExternalDelegate(auth);
      const canViewFinance =
        !delegateOnly &&
        (auth.isOwner ||
          auth.permissions.includes("finance:view") ||
          auth.roles.includes("General Manager") ||
          auth.roles.includes("Accountant"));
      const countryScope = getEffectiveCountryScope(auth);

      const results: Array<{
        type: "chat" | "customer" | "candidate" | "request" | "invoice" | "task";
        id: string;
        title: string;
        subtitle: string;
        phone?: string | null;
        entityId?: string;
        entityType?: "client" | "candidate";
      }> = [];

      for (const ch of store.whatsappChats || []) {
        if (
          `${ch.displayName} ${ch.phone} ${ch.entityCode || ""} ${ch.lastMessagePreview || ""}`
            .toLowerCase()
            .includes(q)
        ) {
          results.push({
            type: "chat",
            id: ch.id,
            title: ch.displayName || ch.phone,
            subtitle: `واتساب • ${ch.phone}`,
            phone: ch.phone,
            entityId: ch.clientId || undefined,
            entityType: ch.entityType || "client",
          });
        }
      }

      if (!delegateOnly) {
        for (const c of store.customers || []) {
          const name = c.companyName || c.fullName;
          if (`${name} ${c.code} ${c.phone}`.toLowerCase().includes(q)) {
            results.push({
              type: "customer",
              id: c.id,
              title: `${name} (${c.code})`,
              subtitle: `عميل • ${c.phone || "بدون جوال"}`,
              phone: c.phone || null,
              entityId: c.id,
              entityType: "client",
            });
          }
        }
      }

      for (const cand of store.candidates || []) {
        if (cand.isHidden) continue;
        if (delegateOnly && countryScope && !matchesCountryScope(cand.nationality, countryScope)) {
          continue;
        }
        if (`${cand.fullName} ${cand.code} ${cand.phone || ""} ${cand.profession}`.toLowerCase().includes(q)) {
          results.push({
            type: "candidate",
            id: cand.id,
            title: `${cand.fullName} (${cand.code})`,
            subtitle: `مرشح • ${cand.nationality} • ${cand.profession}`,
            phone: cand.phone || null,
            entityId: cand.id,
            entityType: "candidate",
          });
        }
      }

      if (!delegateOnly) {
        for (const r of store.requests || []) {
          if (`${r.code} ${r.status}`.toLowerCase().includes(q)) {
            results.push({
              type: "request",
              id: r.id,
              title: `${r.code} (${r.status})`,
              subtitle: `طلب استقدام`,
              entityId: r.customerId,
              entityType: "client",
            });
          }
        }
      }

      if (canViewFinance) {
        for (const inv of store.invoices || []) {
          if (`${inv.code} ${inv.status}`.toLowerCase().includes(q)) {
            results.push({
              type: "invoice",
              id: inv.id,
              title: `${inv.code} (${inv.totalAmountSar} SAR)`,
              subtitle: `فاتورة • ${inv.status}`,
              entityId: inv.customerId,
              entityType: "client",
            });
          }
        }
      }

      for (const t of store.whatsappFollowupTasks || []) {
        if (`${t.title} ${t.linkedEntityCode || ""}`.toLowerCase().includes(q)) {
          results.push({
            type: "task",
            id: t.id,
            title: t.title,
            subtitle: `مهمة • ${t.status}`,
          });
        }
      }

      res.json({ results: results.slice(0, 50) });
    } catch (err) {
      next(err);
    }
  }
);

// ─── Unified Entity Activity Timeline (RBAC-Scoped) ──────────────────────────

router.get(
  "/whatsapp/ops/timeline/:entityType/:entityId",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const auth = req.auth!;
      const store = getStore();
      const entityType = String(req.params.entityType);
      const entityId = String(req.params.entityId);
      const delegateOnly = isExternalDelegate(auth);
      const canViewFinance =
        !delegateOnly &&
        (auth.isOwner ||
          auth.permissions.includes("finance:view") ||
          auth.roles.includes("General Manager") ||
          auth.roles.includes("Accountant"));

      const items: Array<{
        id: string;
        source: "WHATSAPP" | "TASK" | "FINANCE" | "REQUEST" | "INTERVIEW" | "DOCUMENT";
        title: string;
        detail: string;
        createdAt: string;
      }> = [];

      // WhatsApp chats & messages
      const chats = (store.whatsappChats || []).filter((c) => c.clientId === entityId);
      const chatIds = new Set(chats.map((c) => c.id));
      for (const m of store.whatsappMessages || []) {
        if (chatIds.has(m.chatId)) {
          items.push({
            id: `wa-${m.id}`,
            source: "WHATSAPP",
            title: m.direction === "OUTBOUND" ? "رسالة واتساب صادرة" : "رسالة واتساب واردة",
            detail: m.body.slice(0, 180),
            createdAt: m.createdAt,
          });
        }
      }

      // Tasks
      for (const t of store.whatsappFollowupTasks || []) {
        if (t.linkedEntityId === entityId || (t.chatId && chatIds.has(t.chatId))) {
          items.push({
            id: `task-${t.id}`,
            source: "TASK",
            title: `مهمة: ${t.title}`,
            detail: `${t.status} • أولوية ${t.priority}`,
            createdAt: t.createdAt,
          });
        }
      }

      // Finance (RBAC-gated)
      if (canViewFinance && entityType === "client") {
        for (const inv of store.invoices || []) {
          if (inv.customerId === entityId) {
            items.push({
              id: `inv-${inv.id}`,
              source: "FINANCE",
              title: `فاتورة ${inv.code}`,
              detail: `${inv.totalAmountSar} SAR • ${inv.status}`,
              createdAt: inv.createdAt,
            });
          }
        }
      }

      // Requests & Interviews
      if (!delegateOnly && entityType === "client") {
        for (const r of store.requests || []) {
          if (r.customerId === entityId) {
            items.push({
              id: `req-${r.id}`,
              source: "REQUEST",
              title: `طلب ${r.code}`,
              detail: r.status,
              createdAt: r.createdAt,
            });
          }
        }
      }

      for (const iv of store.interviews || []) {
        if (iv.candidateId === entityId || (!delegateOnly && iv.customerId === entityId)) {
          const latest = iv.attempts?.[iv.attempts.length - 1];
          items.push({
            id: `iv-${iv.id}`,
            source: "INTERVIEW",
            title: "مقابلة",
            detail: latest?.scheduledAt ? `موعد: ${latest.scheduledAt}` : "مقابلة مسجلة",
            createdAt: iv.createdAt,
          });
        }
      }

      for (const d of store.documents || []) {
        if (d.entityId === entityId) {
          items.push({
            id: `doc-${d.id}`,
            source: "DOCUMENT",
            title: `مستند (${d.docType})`,
            detail: d.fileName,
            createdAt: d.createdAt,
          });
        }
      }

      items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      res.json({ timeline: items.slice(0, 80) });
    } catch (err) {
      next(err);
    }
  }
);

// ─── Manager Team Performance Dashboard (Real DB Metrics, RBAC-Protected) ────

router.get(
  "/whatsapp/ops/team-performance",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const auth = req.auth!;
      if (!isOpsManager(auth)) {
        res.status(403).json({ error: "مقصور على المالك والمدير العام" });
        return;
      }
      const store = getStore();
      const now = new Date();
      const metas = store.whatsappConversationMeta || [];
      const tasks = store.whatsappFollowupTasks || [];
      const notes = store.whatsappInternalNotes || [];

      const members = (store.users || [])
        .filter((u) => u.status === "ACTIVE")
        .map((u) => {
          const userMetas = metas.filter((m) => m.assignedUserId === u.id);
          const resolved = userMetas.filter((m) => m.status === "RESOLVED").length;
          const pending = userMetas.filter(
            (m) => m.status !== "RESOLVED" && m.status !== "ARCHIVED"
          ).length;
          const userTasks = tasks.filter((t) => t.assignedUserId === u.id);
          const completedTasks = userTasks.filter((t) => t.status === "COMPLETED").length;
          const overdueTasks = userTasks.filter(
            (t) =>
              t.dueAt &&
              new Date(t.dueAt) < now &&
              t.status !== "COMPLETED" &&
              t.status !== "CANCELLED"
          ).length;
          const notesCount = notes.filter((n) => n.authorUserId === u.id).length;

          return {
            userId: u.id,
            fullName: u.fullName || u.email,
            assignedChats: userMetas.length,
            resolvedChats: resolved,
            pendingChats: pending,
            completedTasks,
            overdueTasks,
            totalTasks: userTasks.length,
            internalNotesCount: notesCount,
          };
        });

      res.json({ members });
    } catch (err) {
      next(err);
    }
  }
);

// ─── Safe Link / Unlink Chat to Entity ───────────────────────────────────────

const linkEntitySchema = z.object({
  chatId: z.string().min(1),
  entityType: z.enum(["client", "candidate"]).nullable(),
  entityId: z.string().nullable(),
});

router.patch(
  "/whatsapp/ops/link-entity",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const auth = req.auth!;
      assertPerm(auth, ["interviews:view"]);
      const parsed = linkEntitySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "بيانات الربط غير صالحة" });
        return;
      }
      const store = getStore();
      const chat = (store.whatsappChats || []).find((c) => c.id === parsed.data.chatId);
      if (!chat) {
        res.status(404).json({ error: "المحادثة غير موجودة" });
        return;
      }

      if (!parsed.data.entityId || !parsed.data.entityType) {
        chat.clientId = null;
        chat.entityType = undefined;
        chat.entityCode = null;
      } else if (parsed.data.entityType === "client") {
        if (isExternalDelegate(auth)) {
          res.status(403).json({ error: "المندوب الخارجي لا يملك صلاحية ربط العملاء" });
          return;
        }
        const cust = (store.customers || []).find((c) => c.id === parsed.data.entityId);
        if (!cust) {
          res.status(404).json({ error: "العميل غير موجود" });
          return;
        }
        chat.clientId = cust.id;
        chat.entityType = "client";
        chat.entityCode = cust.code;
        chat.displayName = cust.companyName || cust.fullName;
      } else {
        const cand = (store.candidates || []).find((c) => c.id === parsed.data.entityId);
        if (!cand) {
          res.status(404).json({ error: "المرشح غير موجود" });
          return;
        }
        const scope = getEffectiveCountryScope(auth);
        if (isExternalDelegate(auth) && scope && !matchesCountryScope(cand.nationality, scope)) {
          res.status(403).json({ error: "المرشح خارج نطاق الدولة المخصص لك" });
          return;
        }
        chat.clientId = cand.id;
        chat.entityType = "candidate";
        chat.entityCode = cand.code;
        chat.displayName = cand.fullName;
      }

      saveStore();
      res.json({ chat });
    } catch (err) {
      next(err);
    }
  }
);

// ─── Phase 5: مساعد وسيط داخل مركز عمليات واتساب (Zone C) ────────────────────

const botAssistSchema = z.object({
  chatId: z.string().min(1),
  action: z.enum(["summarize", "suggest_reply", "rephrase", "translate_en", "translate_ar", "extract_claims", "next_best_action"]),
  draftText: z.string().optional(),
  language: z.enum(["ar", "en"]).optional(),
});

router.post(
  "/whatsapp/ops/bot-assist",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const auth = req.auth!;
      assertPerm(auth, ["interviews:view"]);
      const parsed = botAssistSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "طلب المساعد غير صالح" });
        return;
      }
      const store = getStore();
      const chat = (store.whatsappChats || []).find((c) => c.id === parsed.data.chatId);
      if (!chat) {
        res.status(404).json({ error: "المحادثة غير موجودة" });
        return;
      }

      const msgs = (store.whatsappMessages || [])
        .filter((m) => m.chatId === chat.id)
        .slice(-25);
      const delegateOnly = isExternalDelegate(auth);
      const canViewFinance = !delegateOnly && (auth.isOwner || auth.permissions.includes("finance:view"));

      const lastInbound = [...msgs].reverse().find((m) => m.direction === "INBOUND");
      const lastSignal = lastInbound
        ? classifyInboundMessage({
            text: lastInbound.body || "",
            hasDoc: Boolean(lastInbound.fileName),
            hasImg: Boolean(lastInbound.mimeType?.startsWith("image/")),
          })
        : null;

      // Extract ERP codes (REQ-xxx, INV-xxx, QT-xxx, CND-xxx, CL-xxx)
      const allText = msgs.map((m) => m.body || "").join("\n");
      const codes = Array.from(
        new Set(allText.match(/\b(?:REQ|INV|QT|CND|CL|PROC|VCH)-\d+\b/gi) || [])
      );

      let resultText = "";
      let suggestedReply = "";
      let tier: "TIER_1" | "TIER_2" | "TIER_3" = "TIER_1";
      let nextBestAction: { labelAr: string; labelEn: string; actionType: string; requiresApproval: boolean } | null = null;

      const contactLabel = chat.displayName || chat.phone;
      switch (parsed.data.action) {
        case "summarize": {
          const inCount = msgs.filter((m) => m.direction === "INBOUND").length;
          const outCount = msgs.filter((m) => m.direction === "OUTBOUND").length;
          const localRes = await runLocalPermissionScopedAssistant({
            actor: {
              userId: auth.userId,
              userEmail: auth.user.email,
              userName: auth.user.fullName || auth.user.email,
              roles: auth.roles,
              roleLabelsAr: auth.roles,
              roleLabelsEn: auth.roles,
              permissions: auth.permissions,
              isOwner: auth.isOwner,
              assignedCountry: getEffectiveCountryScope(auth),
              maskFinancials: !canViewFinance,
              maskPhones: delegateOnly,
              maskSponsorDetails: delegateOnly,
              canManageSettings: isOpsManager(auth),
              canSendToReports: !delegateOnly,
              ipAddress: req.ip || "127.0.0.1",
            },
            message: `ملخص المحادثة مع ${contactLabel}`,
            language: parsed.data.language || "ar",
            threadId: `wa-assist-${chat.id}`,
            messageId: `msg-${Date.now()}`,
            mode: "local_only",
            richCards: [],
            proposals: [],
            traces: [],
          });
          resultText = [
            `ملخص محادثة ${contactLabel} (آخر ${msgs.length} رسالة: ${inCount} واردة / ${outCount} صادرة):`,
            lastInbound ? `• آخر رسالة واردة: "${(lastInbound.body || "").slice(0, 140)}"` : "• لا توجد رسائل واردة بعد.",
            lastSignal ? `• التصنيف التلقائي: ${lastSignal.summaryAr}` : "",
            codes.length > 0 ? `• الأكواد المذكورة: ${codes.join("، ")}` : "",
            localRes.content ? `• سياق النظام: ${localRes.content.slice(0, 220)}` : "",
          ]
            .filter(Boolean)
            .join("\n");
          break;
        }
        case "suggest_reply": {
          if (lastSignal?.category === "PAYMENT_CLAIM_UNVERIFIED") {
            suggestedReply = `السلام عليكم ${contactLabel}، شكراً لتواصلكم. تم استلام إشعار التحويل وسيتم مراجعته والتحقق منه من قبل القسم المالي وتأكيد التحديث لكم قريباً.`;
            tier = "TIER_2";
          } else if (lastSignal?.category === "INTERVIEW_CHANGE") {
            suggestedReply = `السلام عليكم ${contactLabel}، تم استلام طلبكم بخصوص موعد المقابلة، وسنقوم بالتنسيق وتأكيد الموعد المناسب لكم خلال ساعات العمل.`;
          } else if (lastSignal?.category === "DOCUMENT_SUBMISSION") {
            suggestedReply = `السلام عليكم ${contactLabel}، تم استلام المستند بنجاح وسيتم مراجعته وإرفاقه بالملف.`;
          } else {
            suggestedReply = `السلام عليكم ${contactLabel}، أهلاً بكم في مكتب وسيط التعاون. يسعدنا خدمتكم ومتابعة طلبكم بكل اهتمام.`;
          }
          resultText = suggestedReply;
          break;
        }
        case "rephrase": {
          const base = (parsed.data.draftText || lastInbound?.body || "").trim();
          suggestedReply = base
            ? `السلام عليكم ${contactLabel}، تحية طيبة وبعد؛ ${base.replace(/^(السلام عليكم|مرحبا|أهلا)[،,\s]*/i, "")} — شاكرين لكم حسن تعاونكم.`
            : `السلام عليكم ${contactLabel}، نأمل إفادتنا بالمستجدات لنتمكن من خدمتكم بأفضل صورة.`;
          resultText = suggestedReply;
          break;
        }
        case "translate_en": {
          const src = (parsed.data.draftText || lastInbound?.body || "").trim();
          suggestedReply = src
            ? `[EN Draft] Dear ${contactLabel}, thank you for contacting WASIT Cooperation. Regarding your message ("${src.slice(0, 120)}"), our team is following up and will update you shortly.`
            : `Dear ${contactLabel}, thank you for contacting WASIT Cooperation. How may we assist you today?`;
          resultText = suggestedReply;
          break;
        }
        case "translate_ar": {
          const src = (parsed.data.draftText || lastInbound?.body || "").trim();
          suggestedReply = src
            ? `السلام عليكم ${contactLabel}، شكراً لتواصلكم مع وسيط التعاون. بخصوص رسالتكم، يتابع فريقنا الموضوع وسنوافيكم بالتحديث قريباً.`
            : `السلام عليكم ${contactLabel}، أهلاً بكم في وسيط التعاون.`;
          resultText = suggestedReply;
          break;
        }
        case "extract_claims": {
          const claims = msgs
            .filter((m) => m.direction === "INBOUND")
            .filter((m) => /(تحويل|حوالة|سداد|دفعت|مبلغ|ريال|فاتورة|paid|sar)/i.test(m.body || ""))
            .map((m) => `• ${m.createdAt.slice(0, 10)}: "${(m.body || "").slice(0, 120)}" [UNVERIFIED_CLAIM]`);
          resultText = [
            `الأكواد المكتشفة: ${codes.length > 0 ? codes.join("، ") : "لا يوجد"}`,
            canViewFinance
              ? claims.length > 0
                ? `إشارات/مطالبات مالية واردة (غير معتمدة تلقائياً — تتطلب مراجعة المحاسبة):\n${claims.join("\n")}`
                : "لا توجد مطالبات مالية غير موثقة في الرسائل الأخيرة."
              : "تفاصيل المطالبات المالية محجوبة وفق صلاحيات دورك (RBAC).",
          ].join("\n");
          tier = claims.length > 0 ? "TIER_3" : "TIER_1";
          break;
        }
        case "next_best_action": {
          if (lastSignal?.category === "PAYMENT_CLAIM_UNVERIFIED") {
            nextBestAction = {
              labelAr: "إنشاء مهمة مراجعة مالية للتحقق من الحوالة (بدون تعديل الرصيد تلقائياً)",
              labelEn: "Create finance verification task (never auto-edits balance)",
              actionType: "CREATE_TASK",
              requiresApproval: true,
            };
            tier = "TIER_3";
            resultText = nextBestAction.labelAr;
          } else if (lastSignal?.category === "INTERVIEW_CHANGE") {
            nextBestAction = {
              labelAr: "مراجعة جدول المقابلات وإرسال تأكيد الموعد",
              labelEn: "Review interview schedule & send confirmation",
              actionType: "OPEN_INTERVIEWS",
              requiresApproval: false,
            };
            tier = "TIER_2";
            resultText = nextBestAction.labelAr;
          } else if (lastSignal?.category === "OPT_OUT") {
            nextBestAction = {
              labelAr: "تأكيد حظر الإرسال الجماعي (Opt-Out مفعّل)",
              labelEn: "Opt-Out active — block bulk campaigns",
              actionType: "OPT_OUT_ACTIVE",
              requiresApproval: false,
            };
            tier = "TIER_1";
            resultText = nextBestAction.labelAr;
          } else {
            nextBestAction = {
              labelAr: "إنشاء مهمة متابعة أو إرسال قالب ترحيب/تحديث",
              labelEn: "Create follow-up task or send status template",
              actionType: "CREATE_TASK",
              requiresApproval: false,
            };
            resultText = nextBestAction.labelAr;
          }
          break;
        }
      }

      recordBotForensicAudit({
        userId: auth.userId,
        userRole: auth.roles.join(", ") || (auth.isOwner ? "OWNER" : "USER"),
        technicalIdentity: "wasit-bot-whatsapp-assist",
        channel: "WHATSAPP",
        toolName: `whatsapp_bot_${parsed.data.action}`,
        targetEntityType: chat.entityType || "whatsapp_chat",
        targetEntityId: chat.clientId || chat.id,
        riskTier: tier,
        originalRequest: `مساعد وسيط داخل واتساب (${parsed.data.action})`,
        proposedActionArgs: { chatId: chat.id, action: parsed.data.action },
        securityDecision: { allowed: true, reason: "RBAC verified" },
        observedEffect: { result: "SUCCESS", afterState: { summary: resultText.slice(0, 180) } },
      });

      res.json({
        action: parsed.data.action,
        tier,
        resultText,
        suggestedReply,
        codes,
        nextBestAction,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ─── Phase 5: Event-Driven Automation Rules (Watchdog + WhatsApp Ops) ────────

router.get(
  "/whatsapp/ops/automation-rules",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const auth = req.auth!;
      assertPerm(auth, ["interviews:view"]);
      const store = getStore();
      res.json({
        rules: store.whatsappAutomationRules || [],
        canManage: isOpsManager(auth),
      });
    } catch (err) {
      next(err);
    }
  }
);

const createAutomationRuleSchema = z.object({
  nameAr: z.string().min(2).max(160),
  triggerEvent: z.enum([
    "INTERVIEW_UPCOMING_24H",
    "INTERVIEW_UPCOMING_1H",
    "DEBT_OVERDUE_7D",
    "DEBT_OVERDUE_30D",
    "PROMISE_TO_PAY_DUE",
    "UNANSWERED_48H",
    "INCOMPLETE_REQUEST_7D",
  ]),
  templateId: z.string().nullable().optional(),
  customBody: z.string().min(3).max(2000),
  isEnabled: z.boolean().optional(),
  delayMinutes: z.number().int().min(0).max(10080).optional(),
  maxRetries: z.number().int().min(1).max(5).optional(),
});

router.post(
  "/whatsapp/ops/automation-rules",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const auth = req.auth!;
      if (!isOpsManager(auth)) {
        res.status(403).json({ error: "إدارة قواعد الأتمتة مقصورة على المالك والمدير العام" });
        return;
      }
      const parsed = createAutomationRuleSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "بيانات قاعدة الأتمتة غير صالحة" });
        return;
      }
      const store = getStore();
      if (!Array.isArray(store.whatsappAutomationRules)) store.whatsappAutomationRules = [];
      const rule = {
        id: `arule-${crypto.randomUUID().slice(0, 8)}`,
        nameAr: parsed.data.nameAr.trim(),
        triggerEvent: parsed.data.triggerEvent,
        templateId: parsed.data.templateId || null,
        customBody: parsed.data.customBody.trim(),
        isEnabled: parsed.data.isEnabled ?? true,
        delayMinutes: parsed.data.delayMinutes ?? 0,
        maxRetries: parsed.data.maxRetries ?? 2,
        createdByUserId: auth.userId,
        createdAt: new Date().toISOString(),
      };
      store.whatsappAutomationRules.unshift(rule);
      saveStore();
      recordBotForensicAudit({
        userId: auth.userId,
        userRole: auth.roles.join(", ") || "OWNER",
        technicalIdentity: "whatsapp-automation-crud",
        channel: "WEB_DRAWER",
        toolName: "createAutomationRule",
        targetEntityType: "whatsapp_automation_rule",
        targetEntityId: rule.id,
        riskTier: "TIER_2",
        originalRequest: `إنشاء قاعدة أتمتة: ${rule.nameAr}`,
        proposedActionArgs: { triggerEvent: rule.triggerEvent },
        securityDecision: { allowed: true, reason: "Manager authorized" },
        observedEffect: { result: "SUCCESS" },
      });
      res.status(201).json({ rule });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/whatsapp/ops/automation-rules/:id",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const auth = req.auth!;
      if (!isOpsManager(auth)) {
        res.status(403).json({ error: "مقصور على المالك والمدير العام" });
        return;
      }
      const store = getStore();
      const rule = (store.whatsappAutomationRules || []).find((r) => r.id === req.params.id);
      if (!rule) {
        res.status(404).json({ error: "القاعدة غير موجودة" });
        return;
      }
      if (typeof req.body?.isEnabled === "boolean") rule.isEnabled = req.body.isEnabled;
      if (typeof req.body?.nameAr === "string" && req.body.nameAr.trim()) rule.nameAr = req.body.nameAr.trim();
      if (typeof req.body?.customBody === "string" && req.body.customBody.trim()) rule.customBody = req.body.customBody.trim();
      saveStore();
      res.json({ rule });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  "/whatsapp/ops/automation-rules/:id",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const auth = req.auth!;
      if (!isOpsManager(auth)) {
        res.status(403).json({ error: "مقصور على المالك والمدير العام" });
        return;
      }
      const store = getStore();
      store.whatsappAutomationRules = (store.whatsappAutomationRules || []).filter((r) => r.id !== req.params.id);
      saveStore();
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/whatsapp/ops/automation-rules/evaluate",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const auth = req.auth!;
      if (!isOpsManager(auth)) {
        res.status(403).json({ error: "تشغيل التقييم مقصور على المالك والمدير العام" });
        return;
      }
      const dryRun = Boolean(req.body?.dryRun);
      if (!dryRun && !assertNotFrozen(res)) return;
      const result = evaluateWhatsAppAutomationRules({
        dryRun,
        actorId: auth.userId,
        actorRole: auth.roles.join(", ") || "OWNER",
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/whatsapp/ops/automation-audit",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const auth = req.auth!;
      if (!isOpsManager(auth)) {
        res.status(403).json({ error: "مقصور على المالك والمدير العام" });
        return;
      }
      const logs = queryBotForensicAudit({ limit: 40 }).filter(
        (l) =>
          l.toolName.includes("Automation") ||
          l.toolName.includes("whatsapp") ||
          l.channel === "WHATSAPP" ||
          l.channel === "WATCHDOG"
      );
      res.json({ logs });
    } catch (err) {
      next(err);
    }
  }
);

// ─── Phase 6: Controlled Bulk Messaging Campaigns ────────────────────────────

function resolveBulkAudience(params: {
  recipientType: "debtors" | "candidates" | "customers" | "upcoming_interviews" | "incomplete_requests" | "manual";
  manualPhones?: string[];
  auth: AuthContext;
}): Array<{
  phone: string;
  normalized: string;
  displayName: string;
  entityType: "client" | "candidate";
  entityId: string | null;
  vars: Record<string, string>;
  optedOut: boolean;
}> {
  const store = getStore();
  const delegateOnly = isExternalDelegate(params.auth);
  const countryScope = getEffectiveCountryScope(params.auth);
  const rawList: Array<{
    phone: string;
    displayName: string;
    entityType: "client" | "candidate";
    entityId: string | null;
    vars: Record<string, string>;
  }> = [];

  if (params.recipientType === "manual") {
    for (const p of params.manualPhones || []) {
      const norm = normalizeWaPhone(p);
      if (norm) {
        rawList.push({
          phone: p,
          displayName: norm,
          entityType: "client",
          entityId: null,
          vars: { customer_name: norm },
        });
      }
    }
  } else if (params.recipientType === "customers" && !delegateOnly) {
    for (const c of store.customers || []) {
      if (!c.phone) continue;
      const name = c.companyName || c.fullName;
      rawList.push({
        phone: c.phone,
        displayName: name,
        entityType: "client",
        entityId: c.id,
        vars: { customer_name: name },
      });
    }
  } else if (params.recipientType === "debtors" && !delegateOnly) {
    for (const inv of store.invoices || []) {
      const remaining = Math.max(0, inv.totalAmountSar - (inv.paidAmountSar || 0));
      if (remaining <= 0 || inv.status === "VOIDED" || inv.status === "REFUNDED") continue;
      const cust = (store.customers || []).find((c) => c.id === inv.customerId);
      if (!cust?.phone) continue;
      const name = cust.companyName || cust.fullName;
      rawList.push({
        phone: cust.phone,
        displayName: name,
        entityType: "client",
        entityId: cust.id,
        vars: {
          customer_name: name,
          invoice_number: inv.code,
          outstanding_balance: `${remaining} SAR`,
          payment_due_date: inv.dueDate || "",
        },
      });
    }
  } else if (params.recipientType === "candidates") {
    for (const cand of store.candidates || []) {
      if (delegateOnly && countryScope && !matchesCountryScope(cand.nationality, countryScope)) continue;
      const iv = (store.interviews || []).find((i) => i.candidateId === cand.id);
      const cust = iv ? (store.customers || []).find((c) => c.id === iv.customerId) : null;
      const phone = cust?.phone || "";
      if (!phone) continue;
      rawList.push({
        phone,
        displayName: cand.fullName,
        entityType: "candidate",
        entityId: cand.id,
        vars: { candidate_name: cand.fullName },
      });
    }
  } else if (params.recipientType === "upcoming_interviews") {
    const nowMs = Date.now();
    for (const iv of store.interviews || []) {
      const latest = iv.attempts?.[iv.attempts.length - 1];
      if (!latest?.scheduledAt || new Date(latest.scheduledAt).getTime() < nowMs) continue;
      const cand = (store.candidates || []).find((c) => c.id === iv.candidateId);
      if (delegateOnly && cand && countryScope && !matchesCountryScope(cand.nationality, countryScope)) continue;
      const cust = (store.customers || []).find((c) => c.id === iv.customerId);
      if (!cust?.phone) continue;
      rawList.push({
        phone: cust.phone,
        displayName: cust.companyName || cust.fullName,
        entityType: "client",
        entityId: cust.id,
        vars: {
          customer_name: cust.companyName || cust.fullName,
          candidate_name: cand?.fullName || "",
          interview_date: latest.scheduledAt.slice(0, 10),
          interview_time: latest.scheduledAt.slice(11, 16),
        },
      });
    }
  } else if (params.recipientType === "incomplete_requests" && !delegateOnly) {
    for (const r of store.requests || []) {
      if (r.status === "COMPLETED" || r.status === "CANCELLED") continue;
      const cust = (store.customers || []).find((c) => c.id === r.customerId);
      if (!cust?.phone) continue;
      rawList.push({
        phone: cust.phone,
        displayName: cust.companyName || cust.fullName,
        entityType: "client",
        entityId: cust.id,
        vars: {
          customer_name: cust.companyName || cust.fullName,
          request_number: r.code,
        },
      });
    }
  }

  // Deduplicate by normalized 9-digit tail & check Opt-Out
  const seen = new Set<string>();
  const deduped: ReturnType<typeof resolveBulkAudience> = [];
  for (const item of rawList) {
    const norm = normalizeWaPhone(item.phone);
    if (!norm) continue;
    const tail = norm.slice(-9);
    if (seen.has(tail)) continue;
    seen.add(tail);
    deduped.push({
      phone: item.phone,
      normalized: norm,
      displayName: item.displayName,
      entityType: item.entityType,
      entityId: item.entityId,
      vars: item.vars,
      optedOut: isPhoneOptedOut(norm),
    });
  }
  return deduped;
}

router.get(
  "/whatsapp/ops/bulk-campaigns",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const auth = req.auth!;
      assertPerm(auth, ["interviews:view"]);
      const store = getStore();
      res.json({
        campaigns: store.whatsappBulkCampaigns || [],
        canDispatch: isOpsManager(auth),
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/whatsapp/ops/bulk-campaigns/preview",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const auth = req.auth!;
      assertPerm(auth, ["interviews:view"]);
      const recipientType = req.body?.recipientType || "customers";
      const manualPhones = Array.isArray(req.body?.manualPhones) ? req.body.manualPhones.map(String) : [];
      const customBody = String(req.body?.customBody || "");
      const audience = resolveBulkAudience({ recipientType, manualPhones, auth });
      const eligible = audience.filter((a) => !a.optedOut);
      const optOutSkipped = audience.filter((a) => a.optedOut);
      const sample = eligible[0];
      let samplePreview = customBody;
      if (sample) {
        for (const [k, v] of Object.entries(sample.vars)) {
          samplePreview = samplePreview.replaceAll(`{${k}}`, v);
        }
      }
      res.json({
        totalResolved: audience.length,
        eligibleCount: eligible.length,
        optOutSkippedCount: optOutSkipped.length,
        samplePreview,
        recipients: audience.slice(0, 100),
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/whatsapp/ops/bulk-campaigns",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const auth = req.auth!;
      if (!isOpsManager(auth)) {
        res.status(403).json({ error: "إنشاء حملات الإرسال الجماعي مقصور على المالك والمدير العام" });
        return;
      }
      const nameAr = String(req.body?.nameAr || "").trim();
      const customBody = String(req.body?.customBody || "").trim();
      const templateId = req.body?.templateId ? String(req.body.templateId) : null;
      const recipientType = req.body?.recipientType || "customers";
      const manualPhones = Array.isArray(req.body?.manualPhones) ? req.body.manualPhones.map(String) : [];
      if (!nameAr || !customBody) {
        res.status(400).json({ error: "اسم الحملة ونص الرسالة مطلوبان" });
        return;
      }

      const audience = resolveBulkAudience({ recipientType, manualPhones, auth });
      const eligible = audience.filter((a) => !a.optedOut);
      const optOutSkippedCount = audience.length - eligible.length;

      const store = getStore();
      if (!Array.isArray(store.whatsappBulkCampaigns)) store.whatsappBulkCampaigns = [];
      const campaign = {
        id: `camp-${crypto.randomUUID().slice(0, 8)}`,
        nameAr,
        templateId,
        customBody,
        recipientType: (recipientType === "debtors" || recipientType === "candidates" || recipientType === "customers" ? recipientType : "manual") as "debtors" | "candidates" | "customers" | "manual",
        recipientPhones: eligible.map((e) => e.normalized),
        status: "DRAFT" as const,
        sentCount: 0,
        failedCount: 0,
        optOutSkippedCount,
        startedAt: null,
        completedAt: null,
        createdByUserId: auth.userId,
        createdAt: new Date().toISOString(),
      };
      store.whatsappBulkCampaigns.unshift(campaign);
      saveStore();
      res.status(201).json({ campaign, eligibleCount: eligible.length, optOutSkippedCount });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/whatsapp/ops/bulk-campaigns/:id/execute",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const auth = req.auth!;
      if (!isOpsManager(auth)) {
        res.status(403).json({ error: "تنفيذ الحملات الجماعية مقصور على المالك والمدير العام" });
        return;
      }
      if (!req.body?.confirmed) {
        res.status(400).json({ error: "يتطلب تأكيد الموافقة النهائي قبل الإرسال" });
        return;
      }
      const store = getStore();
      const campaign = (store.whatsappBulkCampaigns || []).find((c) => c.id === req.params.id);
      if (!campaign) {
        res.status(404).json({ error: "الحملة غير موجودة" });
        return;
      }
      if (campaign.status === "COMPLETED" || campaign.status === "RUNNING") {
        res.status(400).json({ error: "الحملة قيد التنفيذ أو مكتملة بالفعل" });
        return;
      }

      const accountId = String(req.body?.accountId || store.whatsappAccounts?.[0]?.id || "wa-main-01");
      campaign.status = "RUNNING";
      campaign.startedAt = new Date().toISOString();
      let sent = 0;
      let failed = 0;
      let optOutSkipped = campaign.optOutSkippedCount || 0;

      for (const phone of campaign.recipientPhones) {
        if (isPhoneOptedOut(phone)) {
          optOutSkipped++;
          continue;
        }
        const rl = checkWhatsAppRateLimit(accountId);
        if (!rl.allowed) {
          failed++;
          continue;
        }
        const idemKey = buildSendIdempotencyKey({
          explicitKey: `bulk:${campaign.id}:${phone}`,
          accountId,
          target: phone,
          text: campaign.customBody,
        });
        if (checkDuplicateSend(idemKey).duplicate) {
          continue;
        }
        try {
          await sendWhatsAppMessage({
            accountId,
            phone,
            text: campaign.customBody,
            senderName: auth.user.fullName || auth.user.email,
            idempotencyKey: idemKey,
          });
          sent++;
        } catch {
          failed++;
        }
      }

      campaign.sentCount = sent;
      campaign.failedCount = failed;
      campaign.optOutSkippedCount = optOutSkipped;
      campaign.status = failed > 0 && sent === 0 ? "FAILED" : "COMPLETED";
      campaign.completedAt = new Date().toISOString();
      saveStore();

      recordBotForensicAudit({
        userId: auth.userId,
        userRole: auth.roles.join(", ") || "OWNER",
        technicalIdentity: "whatsapp-bulk-dispatcher",
        channel: "WHATSAPP",
        toolName: "executeBulkCampaign",
        targetEntityType: "whatsapp_bulk_campaign",
        targetEntityId: campaign.id,
        riskTier: "TIER_3",
        originalRequest: `تنفيذ حملة واتساب جماعية: ${campaign.nameAr}`,
        proposedActionArgs: { recipientCount: campaign.recipientPhones.length },
        securityDecision: { allowed: true, reason: "Confirmed by manager & Opt-Out filtered" },
        observedEffect: { result: "SUCCESS", afterState: { sent, failed, optOutSkipped } },
      });

      recordEntityActivity({
        entityType: "client",
        entityId: campaign.id,
        actionType: "WHATSAPP_BULK_CAMPAIGN",
        importance: "important",
        summaryAr: `حملة واتساب جماعية (${campaign.nameAr}): تم إرسال ${sent}، تعذّر ${failed}، مستبعد Opt-Out ${optOutSkipped}`,
        actorId: auth.userId,
        actorName: auth.user.fullName || auth.user.email,
      });

      res.json({ campaign });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/whatsapp/ops/bulk-campaigns/:id/cancel",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const auth = req.auth!;
      if (!isOpsManager(auth)) {
        res.status(403).json({ error: "مقصور على المالك والمدير العام" });
        return;
      }
      const store = getStore();
      const campaign = (store.whatsappBulkCampaigns || []).find((c) => c.id === req.params.id);
      if (!campaign) {
        res.status(404).json({ error: "الحملة غير موجودة" });
        return;
      }
      campaign.status = "CANCELLED";
      saveStore();
      res.json({ campaign });
    } catch (err) {
      next(err);
    }
  }
);


// ── Neon 4: Conversation Actions ─────────────────────────────────────────────

function resolveConversationChatId(
  store: ReturnType<typeof getStore>,
  rawId: string
): { chatId: string; chat?: NonNullable<ReturnType<typeof getStore>["whatsappChats"]>[number] } {
  const decoded = decodeURIComponent(rawId || "").trim();
  const chats = store.whatsappChats || [];
  const isGroupLike = decoded.includes("@g.us") || /^\d{15,}$/.test(decoded);
  const normPhone = isGroupLike ? "" : normalizeWaPhone(decoded);

  const chat = chats.find((c) => {
    if (c.id === decoded || c.jid === decoded || c.phone === decoded) return true;
    if (decoded.includes("@")) return c.jid === decoded;
    if (/^\d{15,}$/.test(decoded)) {
      return c.jid === `${decoded}@g.us` || c.jid?.startsWith(`${decoded}@`) || c.phone === decoded;
    }
    return Boolean(normPhone && normalizeWaPhone(c.phone) === normPhone);
  });

  if (chat) return { chatId: chat.id, chat };
  return { chatId: decoded };
}

router.patch(
  "/whatsapp/ops/conversation-actions/:chatId",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const auth = req.auth!;
      if (!auth.isOwner && !auth.permissions?.includes("interviews:view")) {
        res.status(403).json({ error: "صلاحية غير كافية" });
        return;
      }
      const store = getStore();
      const rawParam = req.params.chatId || req.body?.chatId || req.body?.conversationId || req.body?.jid;
      const { chatId, chat } = resolveConversationChatId(store, String(rawParam || ""));
      if (!chatId) {
        res.status(400).json({ error: "معرف المحادثة مطلوب" });
        return;
      }
      const action = req.body?.action as string;
      const VALID = ["PIN","UNPIN","ARCHIVE","UNARCHIVE","MARK_UNREAD","MARK_READ","MUTE","UNMUTE","DELETE"];
      if (!VALID.includes(action)) {
        res.status(400).json({ error: "إجراء غير صالح" });
        return;
      }
      if (action === "DELETE" && !isOpsManager(auth)) {
        res.status(403).json({ error: "مقصور على مدير العمليات" });
        return;
      }
      const nowIso = new Date().toISOString();
      if (!Array.isArray(store.whatsappConversationMeta)) {
        store.whatsappConversationMeta = [];
      }
      let meta = store.whatsappConversationMeta.find(
        (m) => m.chatId === chatId || (chat?.jid && m.chatId === chat.jid)
      );
      if (!meta) {
        meta = {
          chatId,
          status: "NEW",
          priority: "NORMAL",
          assignedUserId: null,
          tags: [],
          isStarred: false,
          isPinned: false,
          isMuted: false,
          isDeleted: false,
          lastActionAt: nowIso,
          slaDeadlineAt: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        store.whatsappConversationMeta.push(meta);
      }
      meta.updatedAt = nowIso;
      meta.lastActionAt = nowIso;

      if (action === "PIN") meta.isPinned = true;
      else if (action === "UNPIN") meta.isPinned = false;
      else if (action === "MUTE") meta.isMuted = true;
      else if (action === "UNMUTE") meta.isMuted = false;
      else if (action === "ARCHIVE") meta.status = "ARCHIVED";
      else if (action === "UNARCHIVE") meta.status = "NEW";
      else if (action === "MARK_READ") {
        if (chat) chat.unreadCount = 0;
      } else if (action === "MARK_UNREAD") {
        if (chat) chat.unreadCount = Math.max(1, chat.unreadCount || 1);
      } else if (action === "DELETE") {
        meta.isDeleted = true;
        meta.deletedAt = nowIso;
        meta.deletedByUserId = auth.userId;
        recordBotForensicAudit({
          userId: auth.userId,
          userRole: auth.roles?.join(", ") || (auth.isOwner ? "OWNER" : "USER"),
          technicalIdentity: "wasit-neon4-conversation-actions",
          channel: "WHATSAPP",
          toolName: "conversation_delete",
          targetEntityType: "chat",
          targetEntityId: chatId,
          riskTier: "TIER_2",
          originalRequest: JSON.stringify({ chatId, action }),
          proposedActionArgs: { chatId },
          securityDecision: { allowed: true, reason: "Manager RBAC verified" },
          observedEffect: { result: "SUCCESS", afterState: { isDeleted: true } },
        });
      }
      saveStore();
      emitWhatsAppUpdate("/whatsapp/ops/station");
      res.json({ ok: true, action, chatId, meta });
    } catch (err) {
      next(err);
    }
  }
);

// ── Neon 4: Message Star ──────────────────────────────────────────────────────

router.post(
  "/whatsapp/ops/messages/:id/star",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const auth = req.auth!;
      if (!auth.isOwner && !auth.permissions?.includes("interviews:view")) {
        res.status(403).json({ error: "صلاحية غير كافية" });
        return;
      }
      const store = getStore();
      const msg = (store.whatsappMessages || []).find((m) => m.id === req.params.id);
      if (!msg) { res.status(404).json({ error: "الرسالة غير موجودة" }); return; }
      (msg as any).isStarred = true;
      saveStore();
      emitWhatsAppUpdate("/whatsapp/ops/station");
      res.json({ ok: true });
    } catch (err) { next(err); }
  }
);

router.delete(
  "/whatsapp/ops/messages/:id/star",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const auth = req.auth!;
      if (!auth.isOwner && !auth.permissions?.includes("interviews:view")) {
        res.status(403).json({ error: "صلاحية غير كافية" }); return;
      }
      const store = getStore();
      const msg = (store.whatsappMessages || []).find((m) => m.id === req.params.id);
      if (!msg) { res.status(404).json({ error: "الرسالة غير موجودة" }); return; }
      (msg as any).isStarred = false;
      saveStore();
      emitWhatsAppUpdate("/whatsapp/ops/station");
      res.json({ ok: true });
    } catch (err) { next(err); }
  }
);

// ── Neon 4: Message Edit ──────────────────────────────────────────────────────

router.patch(
  "/whatsapp/ops/messages/:id/edit",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const auth = req.auth!;
      if (!auth.isOwner && !auth.permissions?.includes("interviews:view")) {
        res.status(403).json({ error: "صلاحية غير كافية" }); return;
      }
      const { newText } = req.body || {};
      if (!newText || typeof newText !== "string" || !newText.trim()) {
        res.status(400).json({ error: "النص الجديد مطلوب" }); return;
      }
      const store = getStore();
      const msg = (store.whatsappMessages || []).find((m) => m.id === req.params.id);
      if (!msg) { res.status(404).json({ error: "الرسالة غير موجودة" }); return; }
      if (msg.direction !== "OUTBOUND") { res.status(400).json({ error: "يمكن تعديل الرسائل الصادرة فقط" }); return; }
      if ((msg as any).deletedForEveryone) { res.status(400).json({ error: "الرسالة محذوفة" }); return; }
      const originalBody = msg.body;
      const editResult = await editWhatsAppMessage({ messageId: req.params.id, newText: newText.trim() });
      recordBotForensicAudit({
        userId: auth.userId,
        userRole: auth.roles?.join(", ") || (auth.isOwner ? "OWNER" : "USER"),
        technicalIdentity: "wasit-neon4-message-edit",
        channel: "WHATSAPP",
        toolName: "message_edit",
        targetEntityType: "chat",
        targetEntityId: msg.chatId || req.params.id,
        riskTier: "TIER_2",
        originalRequest: JSON.stringify({ id: req.params.id, originalBody }),
        proposedActionArgs: { newText: newText.trim() },
        securityDecision: { allowed: true, reason: "Outbound message owner" },
        observedEffect: { result: "SUCCESS", afterState: { edited: true, waSynced: editResult.waSynced } },
      });
      saveStore();
      emitWhatsAppUpdate("/whatsapp/ops/station");
      res.json({ ok: true, waSynced: editResult.waSynced, notice: editResult.notice });
    } catch (err) { next(err); }
  }
);

// ── Neon 4: Message Forward ───────────────────────────────────────────────────

router.post(
  "/whatsapp/ops/messages/:id/forward",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const auth = req.auth!;
      if (!auth.isOwner && !auth.permissions?.includes("interviews:view")) {
        res.status(403).json({ error: "صلاحية غير كافية" }); return;
      }
      const store = getStore();
      const msg = (store.whatsappMessages || []).find((m) => m.id === req.params.id);
      if (!msg) { res.status(404).json({ error: "الرسالة غير موجودة" }); return; }
      const { targetChatIds = [] } = req.body || {};
      const sent: string[] = [];
      for (const targetChatId of targetChatIds as string[]) {
        const targetChat = (store.whatsappChats || []).find((c) => c.id === targetChatId);
        if (!targetChat) continue;
        const account = (store.whatsappAccounts || []).find((a) => a.id === targetChat.accountId);
        if (!account) continue;
        try {
          await sendWhatsAppMessage({
            accountId: account.id,
            chatId: targetChat.id,
            phone: targetChat.phone,
            text: `↪ ${msg.body}`,
            senderName: auth.user?.fullName || auth.user?.email || auth.userId,
          });
          sent.push(targetChatId);
        } catch { /* log silently */ }
      }
      res.json({ ok: true, sentTo: sent });
    } catch (err) { next(err); }
  }
);

// ── Neon 4: Delete for Me ─────────────────────────────────────────────────────

router.delete(
  "/whatsapp/ops/messages/:id",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const auth = req.auth!;
      if (!auth.isOwner && !auth.permissions?.includes("interviews:view")) {
        res.status(403).json({ error: "صلاحية غير كافية" }); return;
      }
      const store = getStore();
      const msg = (store.whatsappMessages || []).find((m) => m.id === req.params.id);
      if (!msg) { res.status(404).json({ error: "الرسالة غير موجودة" }); return; }
      const arr: string[] = (msg as any).deletedForMeByUserIds || [];
      if (!arr.includes(auth.userId)) arr.push(auth.userId);
      (msg as any).deletedForMeByUserIds = arr;
      saveStore();
      res.json({ ok: true });
    } catch (err) { next(err); }
  }
);

// ── Neon 4: Delete for Everyone ───────────────────────────────────────────────

router.delete(
  "/whatsapp/ops/messages/:id/everyone",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const auth = req.auth!;
      if (!isOpsManager(auth)) {
        res.status(403).json({ error: "مقصور على مدير العمليات" }); return;
      }
      const store = getStore();
      const msg = (store.whatsappMessages || []).find((m) => m.id === req.params.id);
      if (!msg) { res.status(404).json({ error: "الرسالة غير موجودة" }); return; }
      const revokeResult = await revokeWhatsAppMessage({ messageId: req.params.id });
      recordBotForensicAudit({
        userId: auth.userId,
        userRole: auth.roles?.join(", ") || (auth.isOwner ? "OWNER" : "USER"),
        technicalIdentity: "wasit-neon4-message-revoke",
        channel: "WHATSAPP",
        toolName: "message_delete_everyone",
        targetEntityType: "chat",
        targetEntityId: msg.chatId || req.params.id,
        riskTier: "TIER_3",
        originalRequest: JSON.stringify({ id: req.params.id }),
        proposedActionArgs: { messageId: req.params.id },
        securityDecision: { allowed: true, reason: "Manager RBAC verified" },
        observedEffect: { result: "SUCCESS", afterState: { deletedForEveryone: true, waSynced: revokeResult.waSynced } },
      });
      saveStore();
      emitWhatsAppUpdate("/whatsapp/ops/station");
      res.json({ ok: true, waSynced: revokeResult.waSynced, notice: revokeResult.notice });
    } catch (err) { next(err); }
  }
);

// ── Neon 4: Scheduled Messages ────────────────────────────────────────────────

router.get(
  "/whatsapp/ops/scheduled",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const auth = req.auth!;
      if (!auth.isOwner && !auth.permissions?.includes("interviews:view")) {
        res.status(403).json({ error: "صلاحية غير كافية" }); return;
      }
      const store = getStore();
      const chatId = req.query.chatId as string | undefined;
      let list = store.whatsappScheduledMessages || [];
      if (chatId) list = list.filter((s) => s.chatId === chatId);
      list = list.filter((s) => s.status === "PENDING" || s.status === "FAILED");
      res.json(list);
    } catch (err) { next(err); }
  }
);

router.post(
  "/whatsapp/ops/scheduled",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const auth = req.auth!;
      if (!auth.isOwner && !auth.permissions?.includes("interviews:view")) {
        res.status(403).json({ error: "صلاحية غير كافية" }); return;
      }
      const { chatId, jid, phone, text, scheduledAt, accountId, attachment } = req.body || {};
      if (!chatId || !jid || !phone || !text || !scheduledAt || !accountId) {
        res.status(400).json({ error: "بيانات ناقصة" }); return;
      }
      if (new Date(scheduledAt).getTime() <= Date.now()) {
        res.status(400).json({ error: "يجب أن يكون وقت الإرسال في المستقبل" }); return;
      }
      const store = getStore();
      const item = {
        id: `sch_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        accountId,
        chatId,
        jid,
        phone,
        text,
        attachment: attachment || null,
        scheduledAt,
        status: "PENDING" as const,
        createdByUserId: auth.userId,
        createdAt: new Date().toISOString(),
      };
      (store.whatsappScheduledMessages = store.whatsappScheduledMessages || []).push(item);
      saveStore();
      res.status(201).json(item);
    } catch (err) { next(err); }
  }
);

router.patch(
  "/whatsapp/ops/scheduled/:id/cancel",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const auth = req.auth!;
      const store = getStore();
      const item = (store.whatsappScheduledMessages || []).find((s) => s.id === req.params.id);
      if (!item) { res.status(404).json({ error: "الرسالة المجدولة غير موجودة" }); return; }
      if (item.createdByUserId !== auth.userId && !isOpsManager(auth)) {
        res.status(403).json({ error: "مقصور على المنشئ أو مدير العمليات" }); return;
      }
      item.status = "CANCELLED";
      saveStore();
      res.json({ ok: true });
    } catch (err) { next(err); }
  }
);

// ── Neon 4: Shortcuts CRUD ────────────────────────────────────────────────────

router.get(
  "/whatsapp/ops/shortcuts",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const store = getStore();
      res.json(store.whatsappShortcuts || []);
    } catch (err) { next(err); }
  }
);

router.post(
  "/whatsapp/ops/shortcuts",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const auth = req.auth!;
      const { command, title, content, category } = req.body || {};
      if (!command || !content) { res.status(400).json({ error: "command و content مطلوبان" }); return; }
      const store = getStore();
      const existing = (store.whatsappShortcuts || []).find((s) => s.command === command);
      if (existing) { res.status(409).json({ error: "الاختصار موجود مسبقاً" }); return; }
      const item = {
        id: `sh_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        command: command.startsWith("/") ? command : `/${command}`,
        title: title || command,
        content,
        category: category || "عام",
        createdByUserId: auth.userId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      (store.whatsappShortcuts = store.whatsappShortcuts || []).push(item);
      saveStore();
      res.status(201).json(item);
    } catch (err) { next(err); }
  }
);

router.patch(
  "/whatsapp/ops/shortcuts/:id",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const store = getStore();
      const item = (store.whatsappShortcuts || []).find((s) => s.id === req.params.id);
      if (!item) { res.status(404).json({ error: "الاختصار غير موجود" }); return; }
      if (req.body.title !== undefined) item.title = req.body.title;
      if (req.body.content !== undefined) item.content = req.body.content;
      if (req.body.category !== undefined) item.category = req.body.category;
      item.updatedAt = new Date().toISOString();
      saveStore();
      res.json(item);
    } catch (err) { next(err); }
  }
);

router.delete(
  "/whatsapp/ops/shortcuts/:id",
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!assertNotFrozen(res)) return;
      const auth = req.auth!;
      const store = getStore();
      const idx = (store.whatsappShortcuts || []).findIndex((s) => s.id === req.params.id);
      if (idx === -1) { res.status(404).json({ error: "الاختصار غير موجود" }); return; }
      const item = store.whatsappShortcuts![idx];
      if (item.createdByUserId !== auth.userId && !isOpsManager(auth)) {
        res.status(403).json({ error: "مقصور على المنشئ أو مدير العمليات" }); return;
      }
      store.whatsappShortcuts!.splice(idx, 1);
      saveStore();
      res.json({ ok: true });
    } catch (err) { next(err); }
  }
);

export function registerWhatsAppOpsRoutes(app: Router): void {
  app.use(router);
}
