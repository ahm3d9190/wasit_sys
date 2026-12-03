import crypto from "crypto";
import type {
  BotEmployeeTask,
  BotInternalActivityLog,
  BotKnowledgeSource,
  BotLearnedSkill,
  BotSkillStatus,
} from "../../src/shared/types.ts";
import { normalizeArabicNlu } from "../../src/shared/arabicNluDictionary.ts";
import { scrubSensitiveText } from "../ai/securityScrubber.ts";
import { appendAuditLog, getStore, saveStore } from "../store.ts";
import { resolveArabicIntent } from "./wasitLocalBrain.ts";
import { saveBotMemoryNote } from "./wasitBotMemory.ts";
import { emitDomainEvent } from "./wasitEventEngine.ts";

// ---------------------------------------------------------------------------
// 1. Dedicated Internal Bot Activity Ledger
// ---------------------------------------------------------------------------
export function recordBotInternalLog(params: {
  eventCategory: BotInternalActivityLog["eventCategory"];
  actorUserId: string;
  actorName: string;
  relatedUserId?: string | null;
  conversationId?: string | null;
  entityRef?: string | null;
  skillId?: string | null;
  status: BotInternalActivityLog["status"];
  summaryAr: string;
  correlationId?: string;
}): BotInternalActivityLog {
  const store = getStore();
  if (!Array.isArray(store.botInternalActivityLog)) store.botInternalActivityLog = [];
  const entry: BotInternalActivityLog = {
    id: crypto.randomUUID(),
    correlationId: params.correlationId || crypto.randomUUID().slice(0, 12),
    eventCategory: params.eventCategory,
    actorUserId: params.actorUserId,
    actorName: params.actorName,
    relatedUserId: params.relatedUserId || null,
    conversationId: params.conversationId || null,
    entityRef: params.entityRef || null,
    skillId: params.skillId || null,
    status: params.status,
    summaryAr: scrubSensitiveText(params.summaryAr, { maskPhones: true }).slice(0, 400),
    createdAt: new Date().toISOString(),
  };
  store.botInternalActivityLog.unshift(entry);
  if (store.botInternalActivityLog.length > 1500) {
    store.botInternalActivityLog.length = 1500;
  }
  saveStore();
  return entry;
}

export function queryBotInternalLog(filters: {
  eventCategory?: string;
  userId?: string;
  status?: string;
  entityRef?: string;
  q?: string;
  limit?: number;
} = {}): BotInternalActivityLog[] {
  const store = getStore();
  const limit = Math.min(Math.max(Number(filters.limit) || 50, 1), 200);
  const qNorm = filters.q ? normalizeArabicNlu(filters.q) : "";
  return (store.botInternalActivityLog || [])
    .filter((item) => {
      if (filters.eventCategory && filters.eventCategory !== "ALL" && item.eventCategory !== filters.eventCategory) {
        return false;
      }
      if (filters.userId && item.actorUserId !== filters.userId && item.relatedUserId !== filters.userId) {
        return false;
      }
      if (filters.status && filters.status !== "ALL" && item.status !== filters.status) {
        return false;
      }
      if (filters.entityRef && item.entityRef !== filters.entityRef) {
        return false;
      }
      if (qNorm && !normalizeArabicNlu(`${item.summaryAr} ${item.entityRef || ""} ${item.actorName}`).includes(qNorm)) {
        return false;
      }
      return true;
    })
    .slice(0, limit);
}

// ---------------------------------------------------------------------------
// 2. Conversation Archival & Asynchronous Offline Distillation
// ---------------------------------------------------------------------------
export function finalizeAndEnqueueConversation(params: {
  previousThreadId: string;
  actorUserId: string;
  actorName: string;
}): { finalized: boolean; queuedJobId: string | null } {
  const store = getStore();
  const thread = (store.aiThreads || []).find((t) => t.id === params.previousThreadId);
  if (!thread || thread.userId !== params.actorUserId) {
    return { finalized: false, queuedJobId: null };
  }

  const now = new Date().toISOString();
  const alreadyArchived = Boolean(thread.archivedAt);
  if (!alreadyArchived) {
    thread.archivedAt = now;
    thread.updatedAt = now;
  }

  if (!Array.isArray(store.botLearningQueue)) store.botLearningQueue = [];
  const existingJob = store.botLearningQueue.find(
    (j) => j.threadId === thread.id && (j.status === "QUEUED" || j.status === "PROCESSING" || j.status === "COMPLETED")
  );
  if (existingJob) {
    saveStore();
    return { finalized: !alreadyArchived, queuedJobId: existingJob.id };
  }

  const jobId = crypto.randomUUID();
  store.botLearningQueue.unshift({
    id: jobId,
    threadId: thread.id,
    userId: params.actorUserId,
    status: "QUEUED",
    retryCount: 0,
    createdAt: now,
    updatedAt: now,
  });
  if (store.botLearningQueue.length > 300) store.botLearningQueue.length = 300;
  saveStore();

  recordBotInternalLog({
    eventCategory: "CONVERSATION_ARCHIVED",
    actorUserId: params.actorUserId,
    actorName: params.actorName,
    conversationId: thread.id,
    status: "QUEUED",
    summaryAr: `أرشفة المحادثة «${thread.title.slice(0, 50)}» وإدراجها في طابور التعلّم المحلي`,
  });

  setImmediate(() => {
    void processBotLearningQueue();
  });

  return { finalized: true, queuedJobId: jobId };
}

export function distillConversationOffline(threadId: string): {
  extractedCount: number;
  skillId: string | null;
} {
  const store = getStore();
  const thread = (store.aiThreads || []).find((t) => t.id === threadId);
  if (!thread) return { extractedCount: 0, skillId: null };

  const msgs = (store.aiMessages || []).filter((m) => m.threadId === threadId);
  if (msgs.length === 0) return { extractedCount: 0, skillId: null };

  let extractedCount = 0;
  let createdSkillId: string | null = null;

  for (const m of msgs) {
    if (m.role !== "USER") continue;
    const safeText = scrubSensitiveText(m.content, { maskPhones: true });
    if (/password|token|secret|api[_-]?key|كلمة المرور/i.test(safeText)) continue;

    const intent = resolveArabicIntent(safeText);
    if (intent.intent === "TEACH_RULE") {
      saveBotMemoryNote({
        userId: thread.userId,
        scope: "USER",
        factType: "OPERATIONAL_PREFERENCE",
        content: safeText,
        sourceRef: `thread:${thread.id}`,
      });
      extractedCount += 1;
    }
  }

  // Extract tool sequences from successful assistant turns
  const assistantTools = msgs
    .filter((m) => m.role === "ASSISTANT" && Array.isArray(m.toolTraces) && m.toolTraces.length > 0)
    .flatMap((m) => (m.toolTraces || []).filter((t) => t.status === "OK").map((t) => t.toolName));

  const firstUserMsg = msgs.find((m) => m.role === "USER");
  if (assistantTools.length > 0 && firstUserMsg) {
    const intent = resolveArabicIntent(firstUserMsg.content);
    if (!intent.uncertain) {
      const skill = distillExternalExecutionToOfflineSkill({
        rawText: firstUserMsg.content,
        intent: intent.intent,
        domain: intent.domain,
        toolSequence: Array.from(new Set(assistantTools)).slice(0, 4),
        requiredPermissions: [],
        riskLevel: intent.intent === "QUERY" ? 0 : 1,
        sourceProvider: "offline_conversation_distiller",
      });
      createdSkillId = skill?.id || null;
      if (createdSkillId) extractedCount += 1;
    }
  }

  return { extractedCount, skillId: createdSkillId };
}

export async function processBotLearningQueue(): Promise<number> {
  const store = getStore();
  if (!Array.isArray(store.botLearningQueue)) return 0;
  let processed = 0;

  for (const job of store.botLearningQueue) {
    if (job.status !== "QUEUED") continue;
    job.status = "PROCESSING";
    job.updatedAt = new Date().toISOString();
    try {
      const res = distillConversationOffline(job.threadId);
      job.status = "COMPLETED";
      job.updatedAt = new Date().toISOString();
      processed += 1;
      recordBotInternalLog({
        eventCategory: "LEARNING_JOB",
        actorUserId: "system-learning-worker",
        actorName: "عامل التعلّم المحلي",
        relatedUserId: job.userId,
        conversationId: job.threadId,
        skillId: res.skillId,
        status: "SUCCESS",
        summaryAr: `اكتمال تحليل المحادثة محلياً (استخراج ${res.extractedCount} عناصر معرفة)`,
      });
    } catch (err) {
      job.retryCount += 1;
      job.lastError = (err as Error)?.message || "Distillation failed";
      job.status = job.retryCount >= 3 ? "FAILED" : "QUEUED";
      job.updatedAt = new Date().toISOString();
      recordBotInternalLog({
        eventCategory: "LEARNING_JOB",
        actorUserId: "system-learning-worker",
        actorName: "عامل التعلّم المحلي",
        relatedUserId: job.userId,
        conversationId: job.threadId,
        status: "FAILED",
        summaryAr: `تعذر تحليل المحادثة: ${job.lastError}`,
      });
    }
  }
  if (processed > 0) saveStore();
  return processed;
}

// ---------------------------------------------------------------------------
// 3. Cross-Model Skill Distillation, Versioning & Rollback
// ---------------------------------------------------------------------------
export function distillExternalExecutionToOfflineSkill(params: {
  rawText: string;
  intent: string;
  domain: string;
  toolSequence: string[];
  requiredPermissions: string[];
  riskLevel: 0 | 1 | 2;
  sourceProvider: string;
}): BotLearnedSkill | null {
  const store = getStore();
  if (!Array.isArray(store.botLearnedSkills)) store.botLearnedSkills = [];
  const norm = normalizeArabicNlu(scrubSensitiveText(params.rawText, { maskPhones: true }));
  if (!norm || params.toolSequence.length === 0) return null;

  const existing = store.botLearnedSkills.find(
    (s) => s.normalizedIntent === `${params.intent}:${params.domain}:${params.toolSequence.join(",")}`
  );
  const now = new Date().toISOString();

  if (existing) {
    existing.previousVersionSnapshot = {
      version: existing.version,
      toolSequence: [...existing.toolSequence],
      status: existing.status,
    };
    existing.version += 1;
    if (!existing.expressionVariants.includes(norm)) {
      existing.expressionVariants = [...existing.expressionVariants, norm].slice(0, 15);
    }
    existing.lastValidatedAt = now;
    existing.updatedAt = now;
    saveStore();
    return existing;
  }

  // Low-risk read-only deterministic skills auto-activate; mutating ones stay CANDIDATE until approved
  const status: BotSkillStatus = params.riskLevel === 0 ? "ACTIVE" : "CANDIDATE";
  const skill: BotLearnedSkill = {
    id: crypto.randomUUID(),
    version: 1,
    nameAr: `${params.domain} — ${params.toolSequence[0]}`,
    normalizedIntent: `${params.intent}:${params.domain}:${params.toolSequence.join(",")}`,
    expressionVariants: [norm],
    domain: params.domain,
    toolSequence: params.toolSequence,
    requiredPermissions: params.requiredPermissions,
    riskLevel: params.riskLevel,
    confidence: params.riskLevel === 0 ? 0.9 : 0.78,
    status,
    usageCount: 0,
    successCount: 0,
    failureCount: 0,
    sourceProvider: params.sourceProvider,
    lastValidatedAt: now,
    previousVersionSnapshot: null,
    createdAt: now,
    updatedAt: now,
  };
  store.botLearnedSkills.unshift(skill);
  saveStore();

  recordBotInternalLog({
    eventCategory: "SKILL_DISTILLED",
    actorUserId: "system-skill-distiller",
    actorName: "مقطّر المهارات",
    skillId: skill.id,
    status: "SUCCESS",
    summaryAr: `تقطير مهارة جديدة (${skill.nameAr}) بحالة ${skill.status}`,
  });

  return skill;
}

export function matchAndRecordOfflineSkill(params: {
  rawText: string;
  userPermissions: string[];
  isOwner: boolean;
}): BotLearnedSkill | null {
  const store = getStore();
  const norm = normalizeArabicNlu(params.rawText);
  const skills = (store.botLearnedSkills || []).filter(
    (s) => s.status === "ACTIVE" || s.status === "APPROVED"
  );

  for (const skill of skills) {
    const matched = skill.expressionVariants.some((v) => norm.includes(v) || v.includes(norm));
    if (!matched) continue;

    // Always recheck permissions before offline execution
    const hasPerms =
      params.isOwner ||
      skill.requiredPermissions.every((p) => params.userPermissions.includes(p));
    if (!hasPerms) return null;

    skill.usageCount += 1;
    skill.successCount += 1;
    skill.updatedAt = new Date().toISOString();
    saveStore();
    return skill;
  }
  return null;
}

export function updateBotSkillState(params: {
  skillId: string;
  action: "APPROVE" | "SUSPEND" | "REACTIVATE" | "ARCHIVE" | "ROLLBACK";
  actorUserId: string;
  actorName: string;
}): BotLearnedSkill | null {
  const store = getStore();
  const skill = (store.botLearnedSkills || []).find((s) => s.id === params.skillId);
  if (!skill) return null;

  const now = new Date().toISOString();
  if (params.action === "ROLLBACK" && skill.previousVersionSnapshot) {
    skill.version = skill.previousVersionSnapshot.version;
    skill.toolSequence = [...skill.previousVersionSnapshot.toolSequence];
    skill.status = skill.previousVersionSnapshot.status;
    skill.previousVersionSnapshot = null;
  } else if (params.action === "APPROVE") {
    skill.status = "ACTIVE";
    skill.lastValidatedAt = now;
  } else if (params.action === "SUSPEND") {
    skill.status = "SUSPENDED";
  } else if (params.action === "REACTIVATE") {
    skill.status = "ACTIVE";
  } else if (params.action === "ARCHIVE") {
    skill.status = "ARCHIVED";
  }
  skill.updatedAt = now;
  saveStore();

  recordBotInternalLog({
    eventCategory: "SKILL_STATE_CHANGED",
    actorUserId: params.actorUserId,
    actorName: params.actorName,
    skillId: skill.id,
    status: "SUCCESS",
    summaryAr: `تحديث حالة المهارة (${skill.nameAr}) إلى ${skill.status}`,
  });

  return skill;
}

// ---------------------------------------------------------------------------
// 4. Institutional Knowledge Base (`bot_knowledge_sources`)
// ---------------------------------------------------------------------------
export function syncInstitutionalKnowledgeBase(actorName = "نظام الفهرسة"): BotKnowledgeSource[] {
  const store = getStore();
  if (!Array.isArray(store.botKnowledgeSources)) store.botKnowledgeSources = [];
  const now = new Date().toISOString();

  const coreRules: Array<Omit<BotKnowledgeSource, "id" | "createdAt" | "updatedAt">> = [
    {
      sourceType: "TAX_POLICY",
      sourceId: "core:vat-15",
      domain: "finance",
      titleAr: "سياسة ضريبة القيمة المضافة 15%",
      contentAr: "تُحتسب ضريبة القيمة المضافة بنسبة 15% عبر calculateFinanceTaxSummary ولا تُحذف القيود المالية المرحلة بل تُعكس بقيود عكسية معتمدة.",
      version: 1,
      scope: "INSTITUTION",
      ownerName: actorName,
      validationStatus: "APPROVED",
      confidence: 1,
    },
    {
      sourceType: "BUSINESS_RULE",
      sourceId: "core:profession-match",
      domain: "candidates",
      titleAr: "قاعدة تطابق المهن الإلزامية (isProfessionMatch)",
      contentAr: "يُمنع ترشيح أو مطابقة أي مرشح لطلب استقدام ما لم تتطابق مهنته مع مهنة الطلب وفق isProfessionMatch.",
      version: 1,
      scope: "INSTITUTION",
      ownerName: actorName,
      validationStatus: "APPROVED",
      confidence: 1,
    },
    {
      sourceType: "MUSANED",
      sourceId: "core:musaned-procedure",
      domain: "procedures",
      titleAr: "ضوابط الإجراءات الخارجية ومساند",
      contentAr: "يلزم التحقق من مساند ومراحل التأشيرة والفحص الطبي قبل اعتماد محضر التسليم الرسمي، مع عزل المناديب حسب الدولة.",
      version: 1,
      scope: "INSTITUTION",
      ownerName: actorName,
      validationStatus: "APPROVED",
      confidence: 1,
    },
  ];

  for (const rule of coreRules) {
    const existing = store.botKnowledgeSources.find((k) => k.sourceId === rule.sourceId);
    if (!existing) {
      store.botKnowledgeSources.push({
        ...rule,
        id: crypto.randomUUID(),
        createdAt: now,
        updatedAt: now,
      });
    } else if (existing.contentAr !== rule.contentAr) {
      existing.contentAr = rule.contentAr;
      existing.version += 1;
      existing.updatedAt = now;
    }
  }

  saveStore();
  recordBotInternalLog({
    eventCategory: "KNOWLEDGE_SYNC",
    actorUserId: "system-knowledge",
    actorName,
    status: "SUCCESS",
    summaryAr: `مزامنة قاعدة المعرفة المؤسسية (${store.botKnowledgeSources.length} مصادر معتمدة)`,
  });
  return store.botKnowledgeSources;
}

export function searchInstitutionalKnowledge(query: string, limit = 10): BotKnowledgeSource[] {
  const store = getStore();
  if (!store.botKnowledgeSources || store.botKnowledgeSources.length === 0) {
    syncInstitutionalKnowledgeBase("التهيئة التلقائية");
  }
  const qNorm = normalizeArabicNlu(query);
  return (store.botKnowledgeSources || [])
    .filter((k) => {
      if (k.validationStatus !== "APPROVED") return false;
      if (!qNorm) return true;
      return normalizeArabicNlu(`${k.titleAr} ${k.contentAr} ${k.domain}`).includes(qNorm);
    })
    .slice(0, limit);
}

// ---------------------------------------------------------------------------
// 5. Employee Tasks & Escalation (`bot_employee_tasks`)
// ---------------------------------------------------------------------------
export function createBotEmployeeTask(params: {
  title: string;
  description?: string;
  assigneeUserId: string;
  assigneeName: string;
  creatorUserId: string;
  creatorName: string;
  priority?: BotEmployeeTask["priority"];
  dueDate: string;
  entityType?: string | null;
  entityCode?: string | null;
  conversationId?: string | null;
  source?: BotEmployeeTask["source"];
}): BotEmployeeTask {
  const store = getStore();
  if (!Array.isArray(store.botEmployeeTasks)) store.botEmployeeTasks = [];
  const now = new Date().toISOString();
  const task: BotEmployeeTask = {
    id: crypto.randomUUID(),
    title: params.title.trim(),
    description: (params.description || "").trim(),
    assigneeUserId: params.assigneeUserId,
    assigneeName: params.assigneeName,
    creatorUserId: params.creatorUserId,
    creatorName: params.creatorName,
    priority: params.priority || "NORMAL",
    status: "PENDING",
    dueDate: params.dueDate,
    entityType: params.entityType || null,
    entityCode: params.entityCode || null,
    conversationId: params.conversationId || null,
    source: params.source || "MANUAL",
    completionEvidence: null,
    escalatedAt: null,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
  };
  store.botEmployeeTasks.unshift(task);
  saveStore();

  recordBotInternalLog({
    eventCategory: "TASK_EVENT",
    actorUserId: params.creatorUserId,
    actorName: params.creatorName,
    relatedUserId: params.assigneeUserId,
    entityRef: params.entityCode || null,
    status: "SUCCESS",
    summaryAr: `إنشاء مهمة «${task.title}» وإسنادها إلى ${task.assigneeName}`,
  });

  return task;
}

export function listBotEmployeeTasks(params: {
  userId?: string;
  isManager?: boolean;
  statusFilter?: string;
} = {}): BotEmployeeTask[] {
  const store = getStore();
  const nowMs = Date.now();
  return (store.botEmployeeTasks || [])
    .map((t) => {
      if ((t.status === "PENDING" || t.status === "IN_PROGRESS") && new Date(t.dueDate).getTime() < nowMs) {
        return { ...t, status: "OVERDUE" as const };
      }
      return t;
    })
    .filter((t) => {
      if (!params.isManager && params.userId && t.assigneeUserId !== params.userId) return false;
      if (params.statusFilter && params.statusFilter !== "ALL" && t.status !== params.statusFilter) return false;
      return true;
    });
}

export function completeBotEmployeeTask(params: {
  taskId: string;
  actorUserId: string;
  actorName: string;
  evidence: string;
  isManager?: boolean;
}): BotEmployeeTask | null {
  const store = getStore();
  const task = (store.botEmployeeTasks || []).find((t) => t.id === params.taskId);
  if (!task) return null;
  if (!params.isManager && task.assigneeUserId !== params.actorUserId) {
    throw new Error("غير مصرح لك بإغلاق مهمة موظف آخر");
  }
  if (!params.evidence.trim()) {
    throw new Error("يلزم إثبات أو مرجع فعلي لإتمام المهمة");
  }
  const now = new Date().toISOString();
  task.status = "COMPLETED";
  task.completionEvidence = params.evidence.trim();
  task.completedAt = now;
  task.updatedAt = now;
  saveStore();

  recordBotInternalLog({
    eventCategory: "TASK_EVENT",
    actorUserId: params.actorUserId,
    actorName: params.actorName,
    relatedUserId: task.assigneeUserId,
    entityRef: task.entityCode || null,
    status: "SUCCESS",
    summaryAr: `إتمام المهمة «${task.title}» (${task.completionEvidence})`,
  });
  emitDomainEvent({
    eventType: "EMPLOYEE_TASK_COMPLETED",
    domain: "employees",
    entityType: "BotEmployeeTask",
    entityId: task.id,
    actorUserId: params.actorUserId,
    dedupKey: `bot-task-done:${task.id}`,
    payload: { title: task.title, assigneeUserId: task.assigneeUserId },
  });
  return task;
}

export function escalateOverdueBotTasks(): number {
  const store = getStore();
  if (!Array.isArray(store.botEmployeeTasks)) return 0;
  const nowMs = Date.now();
  let escalated = 0;
  for (const t of store.botEmployeeTasks) {
    if ((t.status === "PENDING" || t.status === "IN_PROGRESS") && new Date(t.dueDate).getTime() < nowMs) {
      t.status = "OVERDUE";
      if (!t.escalatedAt) {
        t.escalatedAt = new Date().toISOString();
        escalated += 1;
        emitDomainEvent({
          eventType: "EMPLOYEE_TASK_ESCALATED",
          domain: "employees",
          entityType: "BotEmployeeTask",
          entityId: t.id,
          actorUserId: "wasit-supervisor",
          dedupKey: `bot-task-esc:${t.id}:${t.escalatedAt.slice(0, 10)}`,
          payload: { title: t.title, assigneeUserId: t.assigneeUserId, dueDate: t.dueDate },
        });
      }
      t.updatedAt = new Date().toISOString();
    }
  }
  if (escalated > 0) saveStore();
  return escalated;
}

// ---------------------------------------------------------------------------
// 6. Authorized Employee AI Conversation Audit (Transparent & Auditable)
// ---------------------------------------------------------------------------
export function listAuditableEmployeeThreads(actor: {
  userId: string;
  userName: string;
  isOwner: boolean;
  roles: string[];
  permissions: string[];
}) {
  const authorized =
    actor.isOwner ||
    actor.roles.includes("General Manager") ||
    actor.permissions.includes("audit:view");
  if (!authorized) {
    throw new Error("غير مصرح بمراجعة محادثات الموظفين");
  }
  const store = getStore();
  return (store.aiThreads || []).slice(0, 100).map((t) => {
    const ownerUser = (store.users || []).find((u) => u.id === t.userId);
    const msgs = (store.aiMessages || []).filter((m) => m.threadId === t.id);
    const toolCount = msgs.reduce((s, m) => s + (m.toolTraces?.length || 0), 0);
    return {
      threadId: t.id,
      userId: t.userId,
      userName: ownerUser?.fullName || t.userId,
      title: t.title,
      lastSection: t.lastSection,
      messageCount: t.messageCount,
      executedToolsCount: toolCount,
      archivedAt: t.archivedAt || null,
      updatedAt: t.updatedAt,
    };
  });
}

export function readAuditedThreadMessages(params: {
  actorUserId: string;
  actorName: string;
  isOwner: boolean;
  roles: string[];
  permissions: string[];
  ipAddress: string;
  threadId: string;
  filter?: "ALL" | "IMPORTANT" | "NOTES";
}) {
  const authorized =
    params.isOwner ||
    params.roles.includes("General Manager") ||
    params.permissions.includes("audit:view");
  if (!authorized) {
    throw new Error("غير مصرح بمراجعة محتوى محادثة الموظف");
  }
  const store = getStore();
  const thread = (store.aiThreads || []).find((t) => t.id === params.threadId);
  if (!thread) return null;

  // Record transparent internal audit trail WITHOUT altering employee's read status
  recordBotInternalLog({
    eventCategory: "AUDIT_VIEW",
    actorUserId: params.actorUserId,
    actorName: params.actorName,
    relatedUserId: thread.userId,
    conversationId: thread.id,
    status: "SUCCESS",
    summaryAr: `مراجعة إدارية لمحادثة الموظف (${thread.title.slice(0, 45)})`,
  });
  appendAuditLog({
    actorUserId: params.actorUserId,
    action: "EMPLOYEE_AI_THREAD_AUDITED",
    entityName: "AiThread",
    entityId: thread.id,
    ipAddress: params.ipAddress,
    newValues: { targetUserId: thread.userId, filter: params.filter || "ALL" },
  });

  const allMsgs = (store.aiMessages || [])
    .filter((m) => m.threadId === thread.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const filtered = allMsgs.filter((m) => {
    if (params.filter === "IMPORTANT") {
      return (m.toolTraces && m.toolTraces.length > 0) || (m.proposalIds && m.proposalIds.length > 0);
    }
    if (params.filter === "NOTES") {
      return m.content.includes("تذكر") || m.content.includes("ملاحظة");
    }
    return true;
  });

  return {
    thread,
    messages: filtered.map((m) => ({
      id: m.id,
      role: m.role,
      content: scrubSensitiveText(m.content, { maskPhones: true }),
      toolTraces: m.toolTraces || [],
      createdAt: m.createdAt,
    })),
  };
}

// ---------------------------------------------------------------------------
// 7. Floating Living Presence Snapshot
// ---------------------------------------------------------------------------
export function getBotFloatingPresence(userId: string) {
  const tasks = listBotEmployeeTasks({ userId, isManager: false });
  const pending = tasks.filter((t) => t.status === "PENDING" || t.status === "IN_PROGRESS");
  const overdue = tasks.filter((t) => t.status === "OVERDUE");
  const completed = tasks.filter((t) => t.status === "COMPLETED");

  const store = getStore();
  const unreadNotifs = (store.notifications || []).filter(
    (n) => n.userId === userId && !n.isRead
  ).slice(0, 5);

  const tickerItems: Array<{ id: string; textAr: string; tone: "info" | "warn" | "danger" | "success" }> = [];
  if (overdue.length > 0) {
    tickerItems.push({
      id: "tick-overdue",
      textAr: `لديك ${overdue.length} مهام متأخرة تتطلب متابعة`,
      tone: "danger",
    });
  }
  if (pending.length > 0) {
    tickerItems.push({
      id: "tick-pending",
      textAr: `لديك ${pending.length} مهام قيد التنفيذ اليوم`,
      tone: "warn",
    });
  }
  for (const n of unreadNotifs.slice(0, 2)) {
    tickerItems.push({
      id: `notif-${n.id}`,
      textAr: n.titleAr,
      tone: n.priority === "URGENT" ? "danger" : "info",
    });
  }
  if (tickerItems.length === 0) {
    tickerItems.push({
      id: "tick-clear",
      textAr: "جميع المهام والمتابعات منتظمة",
      tone: "success",
    });
  }

  return {
    pendingCount: pending.length,
    overdueCount: overdue.length,
    completedCount: completed.length,
    unreadNotificationsCount: unreadNotifs.length,
    tickerItems,
    tasks: [...overdue, ...pending].slice(0, 8),
    reminders: unreadNotifs.map((n) => ({
      id: n.id,
      titleAr: n.titleAr,
      bodyAr: n.bodyAr,
      priority: n.priority,
      targetSection: n.linkedSection || null,
      targetEntityId: null,
    })),
  };
}
