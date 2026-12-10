import crypto from "crypto";
import type { BotWorkflowExecution, BotWorkflowStepRecord, PermissionCode } from "../../src/shared/types.ts";
import { getStore, saveStore, toPublicUser } from "../store.ts";
import { recordBotForensicAudit, type BotRiskTier } from "./wasitBotAudit.ts";
import { getBotActionPolicy } from "./wasitBotActionRegistry.ts";
import { executeGovernedBotTool } from "./wasitBotEngine.ts";
import type { AiAuthActor } from "../ai/rbacPolicy.ts";

export interface WorkflowStepInput<TResult = unknown> {
  stepKey: string;
  labelAr: string;
  toolName: string;
  targetEntityType?: string;
  targetEntityId?: string;
  args?: Record<string, unknown>;
  execute: () => Promise<TResult> | TResult;
}

export interface WorkflowStepOutcome {
  stepKey: string;
  labelAr: string;
  toolName: string;
  riskTier: BotRiskTier;
  status: "COMPLETED" | "FAILED" | "SKIPPED_DEPENDENCY";
  result?: unknown;
  error?: string;
}

export interface MultiStepWorkflowResult {
  workflowId: string;
  overallStatus: "COMPLETED" | "PARTIAL_STOPPED" | "FAILED";
  completedCount: number;
  failedCount: number;
  skippedCount: number;
  steps: WorkflowStepOutcome[];
}

export async function executeMultiStepBotWorkflow(params: {
  userId: string;
  userRole: string;
  channel: "WEB_DRAWER" | "VOICE" | "WHATSAPP" | "WATCHDOG" | "API";
  originalRequest: string;
  steps: WorkflowStepInput[];
}): Promise<MultiStepWorkflowResult> {
  const workflowId = crypto.randomUUID();
  const outcomes: WorkflowStepOutcome[] = [];
  let halted = false;

  for (const step of params.steps) {
    const policy = getBotActionPolicy(step.toolName);
    if (halted) {
      outcomes.push({
        stepKey: step.stepKey,
        labelAr: step.labelAr,
        toolName: step.toolName,
        riskTier: policy.riskTier,
        status: "SKIPPED_DEPENDENCY",
        error: "تم إيقاف هذه الخطوة تلقائياً بسبب تعثر خطوة سابقة معتمدة عليها.",
      });
      continue;
    }

    try {
      const result = await step.execute();
      outcomes.push({
        stepKey: step.stepKey,
        labelAr: step.labelAr,
        toolName: step.toolName,
        riskTier: policy.riskTier,
        status: "COMPLETED",
        result,
      });

      recordBotForensicAudit({
        workflowId,
        userId: params.userId,
        userRole: params.userRole,
        technicalIdentity: "wasit-bot-workflow",
        channel: params.channel,
        toolName: step.toolName,
        riskTier: policy.riskTier,
        targetEntityType: step.targetEntityType || null,
        targetEntityId: step.targetEntityId || null,
        originalRequest: params.originalRequest,
        proposedActionArgs: step.args || {},
        securityDecision: {
          allowed: true,
          reason: `Workflow step ${step.stepKey} authorized`,
          approvalIdentity: params.userId,
        },
        observedEffect: {
          result: "SUCCESS",
          afterState: { stepKey: step.stepKey },
        },
      });
    } catch (err) {
      halted = true;
      const errMsg = (err as Error)?.message || "فشل تنفيذ الخطوة";
      outcomes.push({
        stepKey: step.stepKey,
        labelAr: step.labelAr,
        toolName: step.toolName,
        riskTier: policy.riskTier,
        status: "FAILED",
        error: errMsg,
      });

      recordBotForensicAudit({
        workflowId,
        userId: params.userId,
        userRole: params.userRole,
        technicalIdentity: "wasit-bot-workflow",
        channel: params.channel,
        toolName: step.toolName,
        riskTier: policy.riskTier,
        targetEntityType: step.targetEntityType || null,
        targetEntityId: step.targetEntityId || null,
        originalRequest: params.originalRequest,
        proposedActionArgs: step.args || {},
        securityDecision: {
          allowed: true,
          reason: `Workflow step ${step.stepKey} failed during execution`,
          approvalIdentity: params.userId,
        },
        observedEffect: {
          result: "FAILED",
          failureReason: errMsg,
        },
      });
    }
  }

  const completedCount = outcomes.filter((s) => s.status === "COMPLETED").length;
  const failedCount = outcomes.filter((s) => s.status === "FAILED").length;
  const skippedCount = outcomes.filter((s) => s.status === "SKIPPED_DEPENDENCY").length;

  const overallStatus =
    failedCount === 0
      ? "COMPLETED"
      : completedCount > 0
      ? "PARTIAL_STOPPED"
      : "FAILED";

  return {
    workflowId,
    overallStatus,
    completedCount,
    failedCount,
    skippedCount,
    steps: outcomes,
  };
}

// ── Persistent Workflow Queue, Idempotency, Checkpoints & DLQ (Phase 5) ─────

export function enqueueBotWorkflow(params: {
  idempotencyKey: string;
  userId: string;
  userRole: string;
  channel: "WEB_DRAWER" | "VOICE" | "WHATSAPP" | "WATCHDOG" | "API";
  originalRequest: string;
  requiresApproval?: boolean;
  steps: Array<{
    stepKey: string;
    labelAr: string;
    toolName: string;
    args?: Record<string, unknown>;
  }>;
}): { execution: BotWorkflowExecution; duplicate: boolean } {
  const store = getStore();
  if (!Array.isArray(store.botWorkflowExecutions)) store.botWorkflowExecutions = [];
  const existing = store.botWorkflowExecutions.find(
    (w) => w.idempotencyKey === params.idempotencyKey && w.status !== "CANCELLED"
  );
  if (existing) {
    return { execution: existing, duplicate: true };
  }

  const nowIso = new Date().toISOString();
  const execution: BotWorkflowExecution = {
    id: `wf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    idempotencyKey: params.idempotencyKey,
    userId: params.userId,
    userRole: params.userRole,
    channel: params.channel,
    originalRequest: params.originalRequest,
    status: params.requiresApproval ? "PENDING_APPROVAL" : "QUEUED",
    retryCount: 0,
    maxRetries: 3,
    checkpointStepIndex: 0,
    steps: params.steps.map((s): BotWorkflowStepRecord => ({
      stepKey: s.stepKey,
      labelAr: s.labelAr,
      toolName: s.toolName,
      riskTier: getBotActionPolicy(s.toolName).riskTier,
      status: "PENDING",
      args: s.args || {},
    })),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  store.botWorkflowExecutions.unshift(execution);
  if (store.botWorkflowExecutions.length > 250) {
    store.botWorkflowExecutions.length = 250;
  }
  saveStore();
  return { execution, duplicate: false };
}

export function listWorkflowExecutions(limit = 50): BotWorkflowExecution[] {
  const store = getStore();
  return (store.botWorkflowExecutions || []).slice(0, Math.min(200, limit));
}

function resolveAiActorForUserId(userId: string): AiAuthActor | null {
  const store = getStore();
  const user = store.users.find((u) => u.id === userId && !u.deletedAt && u.status === "ACTIVE");
  if (!user) return null;
  const pub = toPublicUser(user, store);
  const roleObjs = store.roles.filter((r) => user.roleIds.includes(r.id));
  const perms = pub.permissions as PermissionCode[];
  const permSet = new Set<string>(perms);
  return {
    userId: user.id,
    userEmail: user.email,
    userName: user.fullName,
    isOwner: pub.isOfficeOwner,
    roles: pub.roles,
    roleLabelsAr: roleObjs.map((r) => r.displayNameAr || r.name),
    roleLabelsEn: roleObjs.map((r) => r.name),
    permissions: perms,
    assignedCountry:
      !pub.isOfficeOwner && pub.countryScopedAccess && pub.delegateCountry?.trim()
        ? pub.delegateCountry.trim()
        : null,
    maskFinancials: !pub.isOfficeOwner && Boolean(pub.fieldMasking?.hideFinancialAmounts),
    maskPhones: !pub.isOfficeOwner && Boolean(pub.fieldMasking?.hideClientPhones),
    maskSponsorDetails: !pub.isOfficeOwner && Boolean(pub.fieldMasking?.hideSponsorDetails),
    canManageSettings: pub.isOfficeOwner || permSet.has("assistant:settings:manage") || permSet.has("office:manage"),
    canSendToReports: pub.isOfficeOwner || permSet.has("reports:letterhead:manage"),
    ipAddress: "workflow-queue",
  };
}

function pushWorkflowStateTransition(
  wf: BotWorkflowExecution,
  toStatus: BotWorkflowExecution["status"],
  reason: string,
  actorId?: string
): void {
  const fromStatus = wf.status;
  if (!Array.isArray(wf.stateHistory)) wf.stateHistory = [];
  wf.stateHistory.push({
    from: fromStatus,
    to: toStatus,
    reason,
    at: new Date().toISOString(),
    actorId,
  });
  wf.status = toStatus;
  wf.updatedAt = new Date().toISOString();
}

async function runWorkflowStepsFromCheckpoint(
  wf: BotWorkflowExecution,
  actor: AiAuthActor,
  allowCurrentApprovedTier3: boolean
): Promise<void> {
  for (let i = wf.checkpointStepIndex; i < wf.steps.length; i++) {
    const step = wf.steps[i];
    if (step.status === "COMPLETED") {
      wf.checkpointStepIndex = i + 1;
      continue;
    }
    const policy = getBotActionPolicy(step.toolName);
    const isApprovedCurrent = allowCurrentApprovedTier3 && i === wf.checkpointStepIndex;
    if (policy.riskTier === "TIER_3" && !isApprovedCurrent) {
      pushWorkflowStateTransition(wf, "PENDING_APPROVAL", `Step ${step.stepKey} (${step.toolName}) requires TIER_3 approval`);
      wf.checkpointStepIndex = i;
      return;
    }

    const out = await Promise.race([
      executeGovernedBotTool(step.toolName, step.args || {}, {
        actor,
        threadId: `wf-thread-${wf.id}`,
        messageId: `wf-step-${step.stepKey}`,
        language: "ar",
        richCards: [],
        proposals: [],
        traces: [],
        channel: wf.channel,
        originalRequest: wf.originalRequest,
        idempotencyKey: `${wf.idempotencyKey}:${step.stepKey}`,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`Tool execution timeout after 30000ms (${step.toolName})`)), 30_000)
      ),
    ]);

    if (out && typeof out === "object" && (out as { ok?: unknown }).ok === false) {
      const errMsg = String(
        (out as { errorAr?: unknown; errorCode?: unknown }).errorAr ||
          (out as { errorCode?: unknown }).errorCode ||
          "Tool execution returned ok:false"
      );
      step.status = "FAILED";
      step.error = errMsg;
      throw new Error(errMsg);
    }

    step.status = "COMPLETED";
    step.error = null;
    step.completedAt = new Date().toISOString();
    step.resultSummary =
      out && typeof out === "object"
        ? JSON.stringify(out).slice(0, 240)
        : "تم التنفيذ والتحقق عبر طابور العمليات";
    wf.checkpointStepIndex = i + 1;
  }

  pushWorkflowStateTransition(wf, "COMPLETED", "All workflow steps executed & verified", actor.userId);
  wf.completedAt = wf.updatedAt;
}

let workflowQueueInFlight: Promise<{ processed: number; completed: number; failed: number }> | null = null;

export async function processPendingWorkflowQueue(): Promise<{ processed: number; completed: number; failed: number }> {
  if (workflowQueueInFlight) return workflowQueueInFlight;
  workflowQueueInFlight = (async () => {
    const store = getStore();
    if (store.botMaintenanceMode || store.office?.settings?.systemFrozen) {
      return { processed: 0, completed: 0, failed: 0 };
    }

  // Stuck-workflow recovery: RUNNING > 5 minutes -> FAILED or DEAD_LETTER
  const nowMs = Date.now();
  for (const wf of store.botWorkflowExecutions || []) {
    if (wf.status === "RUNNING" && nowMs - Date.parse(wf.updatedAt || wf.createdAt) > 5 * 60_000) {
      wf.retryCount += 1;
      wf.lastError = "Workflow execution timed out (stuck in RUNNING)";
      pushWorkflowStateTransition(
        wf,
        wf.retryCount >= wf.maxRetries ? "DEAD_LETTER" : "FAILED",
        "Stuck RUNNING recovery"
      );
    }
  }

  const queue = (store.botWorkflowExecutions || []).filter((w) => w.status === "QUEUED");
  let completed = 0;
  let failed = 0;

  for (const wf of queue.slice(0, 10)) {
    pushWorkflowStateTransition(wf, "RUNNING", "Picked up by workflow queue processor");
    try {
      const actor = resolveAiActorForUserId(wf.userId);
      if (!actor) {
        wf.retryCount = wf.maxRetries;
        wf.lastError = "Workflow initiator user is inactive or missing";
        pushWorkflowStateTransition(wf, "DEAD_LETTER", "Missing or inactive user actor");
        failed++;
        continue;
      }

      await runWorkflowStepsFromCheckpoint(wf, actor, Boolean(wf.approvedByUserId));

      if (wf.status === "COMPLETED") {
        completed++;
        recordBotForensicAudit({
          workflowId: wf.id,
          userId: wf.userId,
          userRole: wf.userRole,
          technicalIdentity: "wasit-workflow-queue",
          channel: wf.channel,
          toolName: "workflow_queue_complete",
          riskTier: "TIER_1",
          originalRequest: wf.originalRequest,
          proposedActionArgs: { steps: wf.steps.length },
          securityDecision: { allowed: true, reason: "Queue execution verified & completed" },
          observedEffect: { result: "SUCCESS", afterState: { status: "COMPLETED" } },
        });
      }
    } catch (err) {
      wf.retryCount += 1;
      wf.lastError = err instanceof Error ? err.message : String(err);
      pushWorkflowStateTransition(
        wf,
        wf.retryCount >= wf.maxRetries ? "DEAD_LETTER" : "FAILED",
        wf.lastError
      );
      failed++;
    }
  }

    if (queue.length > 0) saveStore();
    return { processed: Math.min(10, queue.length), completed, failed };
  })();
  try {
    return await workflowQueueInFlight;
  } finally {
    workflowQueueInFlight = null;
  }
}

export async function approveAndResumeWorkflowExecution(
  workflowId: string,
  approverUserId: string
): Promise<BotWorkflowExecution | null> {
  const store = getStore();
  if (store.office?.settings?.systemFrozen) {
    throw new Error("النظام في حالة تجميد حالياً — لا يمكن اعتماد أو تنفيذ تدفقات العمل");
  }
  const wf = (store.botWorkflowExecutions || []).find((w) => w.id === workflowId);
  if (!wf) return null;
  if (wf.status !== "PENDING_APPROVAL") {
    throw new Error(`لا يمكن اعتماد تدفق عمل في حالة (${wf.status})`);
  }
  const actor = resolveAiActorForUserId(wf.userId);
  if (!actor) {
    throw new Error("المستخدم المنشئ للتدفق غير نشط أو غير موجود");
  }

  wf.approvedByUserId = approverUserId;
  wf.approvedAt = new Date().toISOString();
  pushWorkflowStateTransition(wf, "RUNNING", "Explicitly approved & resumed", approverUserId);

  try {
    await runWorkflowStepsFromCheckpoint(wf, actor, true);
  } catch (err) {
    wf.retryCount += 1;
    wf.lastError = err instanceof Error ? err.message : String(err);
    pushWorkflowStateTransition(
      wf,
      wf.retryCount >= wf.maxRetries ? "DEAD_LETTER" : "FAILED",
      wf.lastError,
      approverUserId
    );
  }
  saveStore();
  return wf;
}

export function retryWorkflowExecution(workflowId: string): BotWorkflowExecution | null {
  const store = getStore();
  const wf = (store.botWorkflowExecutions || []).find((w) => w.id === workflowId);
  if (!wf) return null;
  if (wf.status === "CANCELLED" || wf.status === "COMPLETED") return wf;
  wf.status = "QUEUED";
  wf.lastError = null;
  wf.updatedAt = new Date().toISOString();
  saveStore();
  return wf;
}

export function cancelWorkflowExecution(workflowId: string, actorUserId: string): BotWorkflowExecution | null {
  const store = getStore();
  const wf = (store.botWorkflowExecutions || []).find((w) => w.id === workflowId);
  if (!wf) return null;
  if (wf.status === "COMPLETED") return wf;
  for (const step of wf.steps) {
    if (step.status === "PENDING") step.status = "COMPENSATED";
  }
  wf.status = "CANCELLED";
  wf.updatedAt = new Date().toISOString();
  saveStore();
  const actor = resolveAiActorForUserId(actorUserId);
  recordBotForensicAudit({
    workflowId: wf.id,
    userId: actorUserId,
    userRole: actor?.roles[0] || "UNKNOWN",
    technicalIdentity: "wasit-workflow-queue",
    channel: "API",
    toolName: "workflow_cancel",
    riskTier: "TIER_2",
    originalRequest: `إلغاء تدفق العمل ${wf.id}`,
    proposedActionArgs: { workflowId },
    securityDecision: { allowed: true, reason: "Authorized cancellation", approvalIdentity: actorUserId },
    observedEffect: { result: "SUCCESS", afterState: { status: "CANCELLED" } },
  });
  return wf;
}


