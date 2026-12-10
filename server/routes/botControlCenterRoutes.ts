import express from "express";
import { z } from "zod";
import { AppError, ValidationError } from "../security.ts";
import { appendAuditLog, getStore, saveStore } from "../store.ts";
import { assertPerm, getClientIp, requireAuth } from "../middleware/auth.ts";
import { getPublicBotEngineConfig } from "../services/wasitMultiModelOrchestrator.ts";
import {
  buildActiveCustomPromptsContext,
  createBotCustomPrompt,
  deleteBotCustomPrompt,
  importBotCustomPrompts,
  listBotCustomPrompts,
  listTaughtSynonyms,
  queryEpisodicMemory,
  reviewTaughtSynonym,
  updateBotCustomPrompt,
} from "../services/wasitBotMemory.ts";
import {
  completeBotEmployeeTask,
  createBotEmployeeTask,
  createInstitutionalKnowledgeSource,
  deleteInstitutionalKnowledgeSource,
  finalizeAndEnqueueConversation,
  getBotFloatingPresence,
  listAuditableEmployeeThreads,
  listBotEmployeeTasks,
  listInstitutionalKnowledgeSources,
  queryBotInternalLog,
  readAuditedThreadMessages,
  searchInstitutionalKnowledge,
  syncInstitutionalKnowledgeBase,
  updateBotSkillState,
  updateInstitutionalKnowledgeSource,
} from "../services/wasitBotV3Engine.ts";
import {
  computeEmployeeAccountabilityMetrics,
  runWatchdogSweep,
  scanWatchdogFindings,
} from "../services/watchdogService.ts";
import { queryBotForensicAudit } from "../services/wasitBotAudit.ts";
import {
  listBotMemoryNotes,
  listRegisteredBotActions,
  saveBotMemoryNote,
} from "../services/wasitBotEngine.ts";
import { generateDailyExecutiveDigest } from "../services/executiveReportingService.ts";
import {
  getSupervisorHealthSnapshot,
  setSupervisorMaintenanceMode,
} from "../services/wasitLivingSupervisor.ts";
import {
  getConnectivityMode,
  getEventCoverageMatrix,
  getSyncControlCenterSnapshot,
  processEventOutbox,
  reconcileEventJournal,
  setConnectivityMode,
} from "../services/wasitEventEngine.ts";
import {
  approveIncidentAction,
  dismissIncident,
  getExecutiveIntelligenceOverview,
  getPilotMode,
  runCentralIntelligenceCycle,
  setPilotMode,
} from "../services/wasitCentralIntelligence.ts";
import {
  deleteLearnedPattern,
  listLearnedPatterns,
  reviewLearnedPattern,
  runSelfLearningCycle,
  syncCustomPromptsIntoLearningEngine,
} from "../services/wasitSelfLearningEngine.ts";
import { generatePredictiveAlerts } from "../services/wasitPredictiveIntelligence.ts";
import {
  approveAndResumeWorkflowExecution,
  cancelWorkflowExecution,
  listWorkflowExecutions,
  retryWorkflowExecution,
} from "../services/wasitBotWorkflow.ts";
import { planOperationalCommand } from "../services/wasitLocalBrain.ts";
import { resolveContextualReference } from "../services/wasitContextMemory.ts";

export function registerBotControlCenterRoutes(router: express.Router): void {
  // Note: watchdog_sweep & whatsapp_automation_rules are owned exclusively by wasitLivingSupervisor.

  router.get("/watchdog/findings", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "reports:view"]);
      res.json({ findings: scanWatchdogFindings() });
    } catch (err) {
      next(err);
    }
  });

  router.post("/watchdog/run", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      res.json(runWatchdogSweep(true));
    } catch (err) {
      next(err);
    }
  });

  router.get("/watchdog/accountability", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "reports:view"]);
      res.json(computeEmployeeAccountabilityMetrics());
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/forensic-audit", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const limit = Number(req.query.limit || 100);
      res.json({ records: queryBotForensicAudit({ limit: Number.isFinite(limit) ? limit : 100 }) });
    } catch (err) {
      next(err);
    }
  });

  router.get("/reports/executive-digest", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["reports:view"]);
      const from = typeof req.query.from === "string" ? req.query.from : undefined;
      const to = typeof req.query.to === "string" ? req.query.to : undefined;
      res.json(generateDailyExecutiveDigest({ from, to }));
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/control-center", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const store = getStore();
      const intelOverview = getExecutiveIntelligenceOverview({
        userId: req.auth!.userId,
        isOwner: req.auth!.isOwner,
        roles: req.auth!.roles,
        permissions: req.auth!.permissions as any,
        user: {
          countryScopedAccess: req.auth!.user.countryScopedAccess,
          delegateCountry: req.auth!.user.delegateCountry,
        },
      });
      res.json({
        pilotMode: getPilotMode(),
        incidents: intelOverview.incidents,
        awareness: intelOverview.awareness,
        digest: generateDailyExecutiveDigest(),
        forensicAudit: queryBotForensicAudit({ limit: 50 }),
        actionRegistry: listRegisteredBotActions(),
        watchdogFindings: scanWatchdogFindings(),
        memoryNotes: listBotMemoryNotes({ userId: req.auth!.user.id, limit: 50 }),
        supervisor: getSupervisorHealthSnapshot(),
        learnedPatterns: listLearnedPatterns(),
        predictiveAlerts: generatePredictiveAlerts(),
        workflows: listWorkflowExecutions(40),
        operatingMode: store.botOperatingMode || "DIRECT_COMMAND",
        maintenanceMode: Boolean(store.botMaintenanceMode),
        aiProviderConfigured: Boolean(process.env.GEMINI_API_KEY?.trim() || store.aiSettings?.encryptedApiKey),
        engineConfig: getPublicBotEngineConfig(),
        episodicMemory: queryEpisodicMemory({ limit: 30 }),
        taughtSynonyms: listTaughtSynonyms(),
        learnedSkills: store.botLearnedSkills || [],
        knowledgeSources: searchInstitutionalKnowledge("", 50),
        customPrompts: listBotCustomPrompts(),
        customPromptsContextPreview: buildActiveCustomPromptsContext(),
        internalLogs: queryBotInternalLog({ limit: 80 }),
        employeeTasks: listBotEmployeeTasks({ isManager: true }),
        auditableThreads: listAuditableEmployeeThreads({
          userId: req.auth!.userId,
          userName: req.auth!.user.fullName,
          isOwner: req.auth!.isOwner,
          roles: req.auth!.roles,
          permissions: req.auth!.permissions as string[],
        }),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/conversations/new", requireAuth, (req, res, next) => {
    try {
      const prevId = typeof req.body?.previousThreadId === "string" ? req.body.previousThreadId : "";
      const result = prevId
        ? finalizeAndEnqueueConversation({
            previousThreadId: prevId,
            actorUserId: req.auth!.userId,
            actorName: req.auth!.user.fullName,
          })
        : { finalized: false, queuedJobId: null };
      res.json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/internal-log", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "audit:view"]);
      const logs = queryBotInternalLog({
        eventCategory: typeof req.query.category === "string" ? req.query.category : undefined,
        userId: typeof req.query.userId === "string" ? req.query.userId : undefined,
        status: typeof req.query.status === "string" ? req.query.status : undefined,
        q: typeof req.query.q === "string" ? req.query.q : undefined,
        limit: Number(req.query.limit || 80),
      });
      res.json({ logs });
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/skills", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "assistant:settings:manage"]);
      res.json({ skills: getStore().botLearnedSkills || [] });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/bot/skills/:id", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner && !req.auth!.roles.includes("General Manager")) {
        res.status(403).json({ error: "إدارة المهارات مقصورة على المالك أو المدير العام" });
        return;
      }
      const action = req.body?.action as "APPROVE" | "SUSPEND" | "REACTIVATE" | "ARCHIVE" | "ROLLBACK";
      const updated = updateBotSkillState({
        skillId: req.params.id,
        action,
        actorUserId: req.auth!.userId,
        actorName: req.auth!.user.fullName,
      });
      if (!updated) {
        res.status(404).json({ error: "المهارة غير موجودة" });
        return;
      }
      res.json({ skill: updated });
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/knowledge", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "assistant:settings:manage"]);
      const q = typeof req.query.q === "string" ? req.query.q : "";
      const domain = typeof req.query.domain === "string" ? req.query.domain : undefined;
      const sourceType = typeof req.query.sourceType === "string" ? req.query.sourceType : undefined;
      const sourceOrigin = typeof req.query.sourceOrigin === "string" ? req.query.sourceOrigin : undefined;
      const validationStatus =
        typeof req.query.validationStatus === "string" ? req.query.validationStatus : undefined;
      const sources =
        domain || sourceType || sourceOrigin || validationStatus
          ? listInstitutionalKnowledgeSources({
              query: q,
              domain,
              sourceType,
              sourceOrigin,
              validationStatus,
              limit: 100,
            })
          : listInstitutionalKnowledgeSources({ query: q, limit: 100 });
      res.json({ sources });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/knowledge", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "assistant:settings:manage"]);
      const schema = z.object({
        sourceType: z.enum(["BUSINESS_RULE", "WORKFLOW_STAGE", "TAX_POLICY", "MUSANED", "TAUGHT_RULE", "SKILL"]),
        domain: z.string().trim().min(2).max(60),
        titleAr: z.string().trim().min(3).max(200),
        contentAr: z.string().trim().min(6).max(2500),
        scope: z.enum(["INSTITUTION", "DEPARTMENT", "USER"]).optional(),
        validationStatus: z.enum(["APPROVED", "CONFLICT", "OBSOLETE"]).optional(),
        sourceOrigin: z
          .enum([
            "SYSTEM_INSTRUCTION",
            "CUSTOM_INSTRUCTION",
            "INTERNAL_KNOWLEDGE",
            "UPLOADED_DOCUMENT",
            "EXTERNAL_PROVIDER",
          ])
          .optional(),
      });
      const body = schema.parse(req.body || {});
      const source = createInstitutionalKnowledgeSource(body, {
        userId: req.auth!.userId,
        userName: req.auth!.user.fullName,
        ipAddress: getClientIp(req),
      });
      res.status(201).json({ source });
    } catch (err) {
      next(err);
    }
  });

  router.put("/bot/knowledge/:id", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "assistant:settings:manage"]);
      const schema = z.object({
        sourceType: z
          .enum(["BUSINESS_RULE", "WORKFLOW_STAGE", "TAX_POLICY", "MUSANED", "TAUGHT_RULE", "SKILL"])
          .optional(),
        domain: z.string().trim().min(2).max(60).optional(),
        titleAr: z.string().trim().min(3).max(200).optional(),
        contentAr: z.string().trim().min(6).max(2500).optional(),
        scope: z.enum(["INSTITUTION", "DEPARTMENT", "USER"]).optional(),
        validationStatus: z.enum(["APPROVED", "CONFLICT", "OBSOLETE"]).optional(),
        sourceOrigin: z
          .enum([
            "SYSTEM_INSTRUCTION",
            "CUSTOM_INSTRUCTION",
            "INTERNAL_KNOWLEDGE",
            "UPLOADED_DOCUMENT",
            "EXTERNAL_PROVIDER",
          ])
          .optional(),
      });
      const body = schema.parse(req.body || {});
      const updated = updateInstitutionalKnowledgeSource(req.params.id, body, {
        userId: req.auth!.userId,
        userName: req.auth!.user.fullName,
        ipAddress: getClientIp(req),
      });
      if (!updated) {
        res.status(404).json({ error: "المصدر المعرفي غير موجود" });
        return;
      }
      res.json({ source: updated });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/bot/knowledge/:id", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "assistant:settings:manage"]);
      const result = deleteInstitutionalKnowledgeSource(req.params.id, {
        userId: req.auth!.userId,
        userName: req.auth!.user.fullName,
        ipAddress: getClientIp(req),
      });
      if (result.blockedReason === "CORE_RULE_PROTECTED") {
        res.status(400).json({ error: "لا يمكن حذف تعليمات النظام الأساسية المحمية" });
        return;
      }
      if (!result.deleted) {
        res.status(404).json({ error: "المصدر المعرفي غير موجود" });
        return;
      }
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/knowledge/sync", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "assistant:settings:manage"]);
      const sources = syncInstitutionalKnowledgeBase(
        req.auth!.user.fullName,
        req.auth!.userId,
        getClientIp(req)
      );
      res.json({ count: sources.length, sources });
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/tasks", requireAuth, (req, res, next) => {
    try {
      const isManager =
        req.auth!.isOwner ||
        req.auth!.roles.includes("General Manager") ||
        req.auth!.permissions.includes("employees:view");
      const statusFilter = typeof req.query.status === "string" ? req.query.status : undefined;
      res.json({
        tasks: listBotEmployeeTasks({
          userId: req.auth!.userId,
          isManager: req.query.scope === "all" && isManager,
          statusFilter,
        }),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/tasks", requireAuth, (req, res, next) => {
    try {
      const isManager =
        req.auth!.isOwner ||
        req.auth!.roles.includes("General Manager") ||
        req.auth!.permissions.includes("employees:view");
      const store = getStore();
      const targetUserId = isManager && req.body?.assigneeUserId ? String(req.body.assigneeUserId) : req.auth!.userId;
      const targetUser = store.users.find((u) => u.id === targetUserId);
      const task = createBotEmployeeTask({
        title: String(req.body?.title || ""),
        description: String(req.body?.description || ""),
        assigneeUserId: targetUserId,
        assigneeName: targetUser?.fullName || req.auth!.user.fullName,
        creatorUserId: req.auth!.userId,
        creatorName: req.auth!.user.fullName,
        priority: req.body?.priority || "NORMAL",
        dueDate: String(req.body?.dueDate || new Date(Date.now() + 86_400_000).toISOString()),
        entityType: req.body?.entityType || null,
        entityCode: req.body?.entityCode || null,
        source: isManager ? "MANUAL" : "BOT_WORKFLOW",
      });
      res.status(201).json({ task });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/bot/tasks/:id/complete", requireAuth, (req, res, next) => {
    try {
      const isManager = req.auth!.isOwner || req.auth!.roles.includes("General Manager");
      const evidence = String(req.body?.evidence || "").trim();
      if (!evidence) {
        res.status(400).json({ error: "يلزم إدخال مرجع أو إثبات إتمام المهمة" });
        return;
      }
      const task = completeBotEmployeeTask({
        taskId: req.params.id,
        actorUserId: req.auth!.userId,
        actorName: req.auth!.user.fullName,
        evidence,
        isManager,
      });
      if (!task) {
        res.status(404).json({ error: "المهمة غير موجودة" });
        return;
      }
      res.json({ task });
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/audit-conversations", requireAuth, (req, res, next) => {
    try {
      const authorized =
        req.auth!.isOwner ||
        req.auth!.roles.includes("General Manager") ||
        req.auth!.permissions.includes("audit:view");
      if (!authorized) {
        res.status(403).json({ error: "غير مصرح بمراجعة محادثات الموظفين" });
        return;
      }
      const threads = listAuditableEmployeeThreads({
        userId: req.auth!.userId,
        userName: req.auth!.user.fullName,
        isOwner: req.auth!.isOwner,
        roles: req.auth!.roles,
        permissions: req.auth!.permissions as string[],
      });
      res.json({ threads });
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/audit-conversations/:threadId", requireAuth, (req, res, next) => {
    try {
      const authorized =
        req.auth!.isOwner ||
        req.auth!.roles.includes("General Manager") ||
        req.auth!.permissions.includes("audit:view");
      if (!authorized) {
        res.status(403).json({ error: "غير مصرح بمراجعة محادثة الموظف" });
        return;
      }
      const filter =
        req.query.filter === "IMPORTANT" || req.query.filter === "NOTES" ? req.query.filter : "ALL";
      const data = readAuditedThreadMessages({
        actorUserId: req.auth!.userId,
        actorName: req.auth!.user.fullName,
        isOwner: req.auth!.isOwner,
        roles: req.auth!.roles,
        permissions: req.auth!.permissions as string[],
        ipAddress: getClientIp(req),
        threadId: req.params.threadId,
        filter,
      });
      if (!data) {
        res.status(404).json({ error: "المحادثة غير موجودة" });
        return;
      }
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/presence", requireAuth, (req, res, next) => {
    try {
      res.json(getBotFloatingPresence(req.auth!.userId));
    } catch (err) {
      next(err);
    }
  });

  router.patch("/bot/synonyms/:id", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        res.status(403).json({ error: "اعتماد المرادفات المتعلّمة مقصور على مالك المكتب فقط" });
        return;
      }
      const status = req.body?.status === "APPROVED" ? "APPROVED" : "DISABLED";
      const updated = reviewTaughtSynonym(req.params.id, status);
      if (!updated) {
        res.status(404).json({ error: "المرادف غير موجود" });
        return;
      }
      res.json({ synonym: updated });
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/supervisor/health", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      res.json(getSupervisorHealthSnapshot());
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/sync-center", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        assertPerm(req.auth!, ["office:view", "reports:view", "audit:view"]);
      }
      const snapshot = getSyncControlCenterSnapshot({
        userId: req.auth!.userId,
        isOwner: req.auth!.isOwner,
        roles: req.auth!.roles,
        permissions: req.auth!.permissions,
        user: {
          countryScopedAccess: req.auth!.user.countryScopedAccess,
          delegateCountry: req.auth!.user.delegateCountry,
        },
      });
      res.json(snapshot);
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/events/sync", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const result = await processEventOutbox();
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/events/reconcile", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const result = reconcileEventJournal();
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/events/connectivity", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const schema = z.object({ online: z.boolean().optional() });
      const parsed = schema.parse(req.body ?? {});
      const nextOnline = typeof parsed.online === "boolean" ? parsed.online : !getConnectivityMode();
      const syncState = setConnectivityMode(nextOnline);
      res.json({ ok: true, online: syncState.online, syncState });
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/events/coverage", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:view", "audit:view"]);
      res.json({ domains: getEventCoverageMatrix() });
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/intelligence/overview", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        assertPerm(req.auth!, ["office:view", "reports:view", "audit:view"]);
      }
      const overview = getExecutiveIntelligenceOverview({
        userId: req.auth!.userId,
        isOwner: req.auth!.isOwner,
        roles: req.auth!.roles,
        permissions: req.auth!.permissions,
        user: {
          countryScopedAccess: req.auth!.user.countryScopedAccess,
          delegateCountry: req.auth!.user.delegateCountry,
        },
      });
      res.json(overview);
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/intelligence/run", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const result = runCentralIntelligenceCycle({ autoExecuteLowRisk: true });
      res.json({ ok: true, result });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/intelligence/incidents/:id/approve", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const auth = req.auth!;
      const inc = await approveIncidentAction(String(req.params.id), {
        userId: auth.userId,
        userEmail: auth.user.email,
        userName: auth.user.fullName,
        isOwner: auth.isOwner,
        roles: auth.roles,
        roleLabelsAr: auth.roles,
        roleLabelsEn: auth.roles,
        permissions: auth.permissions,
        assignedCountry: auth.user.countryScopedAccess ? auth.user.delegateCountry || null : null,
        maskFinancials: false,
        maskPhones: false,
        maskSponsorDetails: false,
        canManageSettings: auth.isOwner,
        canSendToReports: auth.isOwner,
        ipAddress: getClientIp(req),
      });
      if (!inc) {
        res.status(404).json({ error: "الحادثة غير موجودة" });
        return;
      }
      res.json({ ok: true, incident: inc });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/intelligence/incidents/:id/dismiss", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const reason = typeof req.body?.reason === "string" ? req.body.reason : undefined;
      const inc = dismissIncident(String(req.params.id), req.auth!.userId, reason);
      if (!inc) {
        res.status(404).json({ error: "الحادثة غير موجودة" });
        return;
      }
      res.json({ ok: true, incident: inc });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/supervisor/maintenance", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        res.status(403).json({ error: "تفعيل أو إيقاف وضع الصيانة مقصور على مالك المكتب فقط" });
        return;
      }
      const enabled = Boolean(req.body?.enabled);
      const result = setSupervisorMaintenanceMode({
        enabled,
        actorUserId: req.auth!.userId,
        actorRole: "OWNER",
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/operating-mode", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        res.status(403).json({ error: "تغيير وضع التشغيل الذاتي مقصور على مالك المكتب فقط" });
        return;
      }
      const schema = z.object({
        mode: z.enum(["DIRECT_COMMAND", "AUTOPILOT_24_7", "STRICT_AUDITOR", "LOCAL_SOVEREIGN"]),
      });
      const parsed = schema.parse(req.body);
      const store = getStore();
      store.botOperatingMode = parsed.mode;
      saveStore();
      res.json({ ok: true, operatingMode: parsed.mode });
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/pilot-mode", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        res.status(403).json({ error: "عرض وضع التشغيل التجريبي (Pilot Mode) مقصور على مالك المكتب فقط" });
        return;
      }
      res.json({ pilotMode: getPilotMode() });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/pilot-mode", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        res.status(403).json({ error: "تغيير وضع التشغيل التجريبي (Pilot Mode) مقصور على مالك المكتب فقط" });
        return;
      }
      const schema = z.object({
        mode: z.enum(["OBSERVE_ONLY", "RECOMMEND_ONLY", "APPROVAL_REQUIRED", "GOVERNED_AUTONOMOUS"]),
      });
      const parsed = schema.parse(req.body);
      const updated = setPilotMode(parsed.mode, {
        userId: req.auth!.userId,
        userEmail: req.auth!.user.email,
        userName: req.auth!.user.fullName,
        isOwner: true,
        roles: req.auth!.roles,
        roleLabelsAr: req.auth!.roles,
        roleLabelsEn: req.auth!.roles,
        permissions: req.auth!.permissions as any,
        assignedCountry: null,
        maskFinancials: false,
        maskPhones: false,
        maskSponsorDetails: false,
        canManageSettings: true,
        canSendToReports: true,
        ipAddress: getClientIp(req),
      });
      res.json({ ok: true, pilotMode: updated });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/learning/run", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const out = runSelfLearningCycle();
      res.json({ ok: true, ...out, patterns: listLearnedPatterns() });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/bot/learning/patterns/:id", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        res.status(403).json({ error: "اعتماد أو رفض الأنماط المتعلّمة مقصور على مالك المكتب" });
        return;
      }
      const schema = z.object({
        status: z.enum(["APPROVED", "REJECTED"]),
        summaryAr: z.string().trim().min(3).max(500).optional(),
      });
      const parsed = schema.parse(req.body);
      const updated = reviewLearnedPattern({
        id: String(req.params.id),
        status: parsed.status,
        summaryAr: parsed.summaryAr,
        reviewerUserId: req.auth!.userId,
      });
      if (!updated) {
        res.status(404).json({ error: "النمط غير موجود" });
        return;
      }
      res.json({ ok: true, pattern: updated });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/bot/learning/patterns/:id", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        res.status(403).json({ error: "حذف الأنماط المتعلّمة مقصور على مالك المكتب" });
        return;
      }
      const deleted = deleteLearnedPattern(String(req.params.id));
      if (!deleted) {
        res.status(404).json({ error: "النمط غير موجود" });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/workflows/:id/approve", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const wf = await approveAndResumeWorkflowExecution(String(req.params.id), req.auth!.userId);
      if (!wf) {
        res.status(404).json({ error: "تدفق العمل غير موجود" });
        return;
      }
      res.json({ ok: true, workflow: wf });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/workflows/:id/retry", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const wf = retryWorkflowExecution(String(req.params.id));
      if (!wf) {
        res.status(404).json({ error: "تدفق العمل غير موجود" });
        return;
      }
      res.json({ ok: true, workflow: wf });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/workflows/:id/cancel", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const wf = cancelWorkflowExecution(String(req.params.id), req.auth!.userId);
      if (!wf) {
        res.status(404).json({ error: "تدفق العمل غير موجود" });
        return;
      }
      res.json({ ok: true, workflow: wf });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/brain/plan", requireAuth, (req, res, next) => {
    try {
      const text = String(req.body?.text || "").trim();
      if (!text) {
        res.status(400).json({ error: "النص مطلوب" });
        return;
      }
      const threadId = String(req.body?.threadId || "default");
      const store = getStore();
      const mode = store.botOperatingMode === "LOCAL_SOVEREIGN" ? "OFFLINE-CORE" : "LOCAL-FIRST";
      const plan = planOperationalCommand(text, mode);
      const contextResolution = resolveContextualReference({
        userId: req.auth!.userId,
        threadId,
        rawText: text,
      });
      res.json({ plan, contextResolution });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/memory", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const schema = z.object({
        scope: z.enum(["USER", "ENTITY", "OFFICE_POLICY"]).default("OFFICE_POLICY"),
        entityType: z.string().optional(),
        entityId: z.string().optional(),
        factType: z
          .enum(["CONFIRMED_FACT", "HISTORICAL_DECISION", "OPERATIONAL_PREFERENCE"])
          .default("CONFIRMED_FACT"),
        content: z.string().min(3).max(600),
        sourceRef: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const note = saveBotMemoryNote({
        userId: req.auth!.user.id,
        scope: body.scope,
        entityType: body.entityType || null,
        entityId: body.entityId || null,
        factType: body.factType,
        content: body.content,
        sourceRef: body.sourceRef || null,
      });
      res.json({ note });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // Custom Prompts & Knowledge Base CRUD (`/bot/custom-prompts`)
  // -------------------------------------------------------------------------
  const botCustomPromptCategoryEnum = z.enum([
    "general",
    "customers",
    "candidates",
    "interviews",
    "whatsapp",
    "operations",
  ]);
  const botCustomPromptPriorityEnum = z.enum(["normal", "high"]);

  router.get("/bot/custom-prompts", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "assistant:settings:manage"]);
      const category = typeof req.query.category === "string" ? req.query.category : "ALL";
      const activeOnly = req.query.activeOnly === "true";
      const search = typeof req.query.search === "string" ? req.query.search : "";
      res.json({
        prompts: listBotCustomPrompts({
          category: category as "ALL" | "general" | "customers" | "candidates" | "interviews" | "whatsapp" | "operations",
          activeOnly,
          search,
        }),
        contextPreview: buildActiveCustomPromptsContext(),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/custom-prompts", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "assistant:settings:manage"]);
      const schema = z.object({
        title: z.string().trim().max(140).optional(),
        content: z.string().trim().min(3, "يرجى إدخال نص الموجه (3 أحرف على الأقل)").max(3000),
        category: botCustomPromptCategoryEnum.optional().default("general"),
        isActive: z.boolean().optional().default(true),
        learnContinuously: z.boolean().optional().default(true),
        priority: botCustomPromptPriorityEnum.optional().default("normal"),
      });
      const body = schema.parse(req.body || {});
      const created = createBotCustomPrompt(body);
      syncCustomPromptsIntoLearningEngine();
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "BOT_CUSTOM_PROMPT_CREATED",
        entityName: "BotCustomPrompt",
        entityId: created.prompt.id,
        ipAddress: getClientIp(req),
        newValues: {
          title: created.prompt.title,
          category: created.prompt.category,
          priority: created.prompt.priority,
          isActive: created.prompt.isActive,
          learnContinuously: created.prompt.learnContinuously,
        },
      });
      saveStore();
      res.status(201).json({
        prompt: created.prompt,
        warningAr: created.warningAr,
        contextPreview: buildActiveCustomPromptsContext(),
      });
    } catch (err) {
      if (err instanceof Error && !(err instanceof AppError) && !(err instanceof z.ZodError)) {
        next(new ValidationError(err.message));
        return;
      }
      next(err);
    }
  });

  router.post("/bot/custom-prompts/import", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "assistant:settings:manage"]);
      const itemSchema = z.object({
        title: z.string().trim().max(140).optional(),
        content: z.string().trim().min(3).max(3000),
        category: botCustomPromptCategoryEnum.optional().default("general"),
        isActive: z.boolean().optional().default(true),
        learnContinuously: z.boolean().optional().default(true),
        priority: botCustomPromptPriorityEnum.optional().default("normal"),
      });
      const schema = z.object({
        prompts: z.array(itemSchema).min(1).max(50),
      });
      const body = schema.parse(req.body || {});
      const result = importBotCustomPrompts(body.prompts);
      syncCustomPromptsIntoLearningEngine();
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "BOT_CUSTOM_PROMPTS_IMPORTED",
        entityName: "BotCustomPrompt",
        entityId: "batch",
        ipAddress: getClientIp(req),
        newValues: {
          importedCount: result.importedCount,
          skippedCount: result.skippedCount,
        },
      });
      saveStore();
      res.status(201).json({
        ...result,
        allPrompts: listBotCustomPrompts(),
        contextPreview: buildActiveCustomPromptsContext(),
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/bot/custom-prompts/:id", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "assistant:settings:manage"]);
      const schema = z.object({
        title: z.string().trim().min(1).max(140).optional(),
        content: z.string().trim().min(3).max(3000).optional(),
        category: botCustomPromptCategoryEnum.optional(),
        isActive: z.boolean().optional(),
        learnContinuously: z.boolean().optional(),
        priority: botCustomPromptPriorityEnum.optional(),
      });
      const body = schema.parse(req.body || {});
      const updated = updateBotCustomPrompt(String(req.params.id), body);
      if (!updated) {
        res.status(404).json({ error: "الموجه المخصص غير موجود" });
        return;
      }
      syncCustomPromptsIntoLearningEngine();
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "BOT_CUSTOM_PROMPT_UPDATED",
        entityName: "BotCustomPrompt",
        entityId: updated.prompt.id,
        ipAddress: getClientIp(req),
        newValues: {
          title: updated.prompt.title,
          category: updated.prompt.category,
          priority: updated.prompt.priority,
          isActive: updated.prompt.isActive,
          learnContinuously: updated.prompt.learnContinuously,
        },
      });
      saveStore();
      res.json({
        prompt: updated.prompt,
        warningAr: updated.warningAr,
        contextPreview: buildActiveCustomPromptsContext(),
      });
    } catch (err) {
      if (err instanceof Error && !(err instanceof AppError) && !(err instanceof z.ZodError)) {
        next(new ValidationError(err.message));
        return;
      }
      next(err);
    }
  });

  router.delete("/bot/custom-prompts/:id", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "assistant:settings:manage"]);
      const removed = deleteBotCustomPrompt(String(req.params.id));
      if (!removed) {
        res.status(404).json({ error: "الموجه المخصص غير موجود" });
        return;
      }
      syncCustomPromptsIntoLearningEngine();
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "BOT_CUSTOM_PROMPT_DELETED",
        entityName: "BotCustomPrompt",
        entityId: removed.id,
        ipAddress: getClientIp(req),
        oldValues: { title: removed.title, category: removed.category },
      });
      saveStore();
      res.json({
        success: true,
        deletedId: removed.id,
        contextPreview: buildActiveCustomPromptsContext(),
      });
    } catch (err) {
      next(err);
    }
  });
}
