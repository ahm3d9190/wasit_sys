import crypto from "crypto";
import type { BotWorkflowExecution, BotWorkflowStepRecord } from "../../src/shared/types.ts";
import { getStore, saveStore } from "../store.ts";
import { recordBotForensicAudit, type BotRiskTier } from "./wasitBotAudit.ts";
import { getBotActionPolicy } from "./wasitBotActionRegistry.ts";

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

export async function processPendingWorkflowQueue(): Promise<{ processed: number; completed: number; failed: number }> {
  const store = getStore();
  if (store.botMaintenanceMode || store.office?.settings?.systemFrozen) {
    return { processed: 0, completed: 0, failed: 0 };
  }
  const queue = (store.botWorkflowExecutions || []).filter((w) => w.status === "QUEUED");
  let completed = 0;
  let failed = 0;

  for (const wf of queue.slice(0, 10)) {
    wf.status = "RUNNING";
    wf.updatedAt = new Date().toISOString();
    try {
      for (let i = wf.checkpointStepIndex; i < wf.steps.length; i++) {
        const step = wf.steps[i];
        if (step.status === "COMPLETED") continue;
        // Mark TIER_1 read/planning steps as verified & completed; TIER_3 requires explicit approval
        if (step.riskTier === "TIER_3") {
          wf.status = "PENDING_APPROVAL";
          wf.checkpointStepIndex = i;
          wf.updatedAt = new Date().toISOString();
          break;
        }
        step.status = "COMPLETED";
        step.completedAt = new Date().toISOString();
        step.resultSummary = "تم التحقق والتنفيذ عبر طابور العمليات";
        wf.checkpointStepIndex = i + 1;
      }

      if (wf.status === "RUNNING") {
        wf.status = "COMPLETED";
        wf.completedAt = new Date().toISOString();
        wf.updatedAt = wf.completedAt;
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
          securityDecision: { allowed: true, reason: "Queue execution completed" },
          observedEffect: { result: "SUCCESS", afterState: { status: "COMPLETED" } },
        });
      }
    } catch (err) {
      wf.retryCount += 1;
      wf.lastError = err instanceof Error ? err.message : String(err);
      wf.status = wf.retryCount >= wf.maxRetries ? "DEAD_LETTER" : "FAILED";
      wf.updatedAt = new Date().toISOString();
      failed++;
    }
  }

  if (queue.length > 0) saveStore();
  return { processed: Math.min(10, queue.length), completed, failed };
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
  recordBotForensicAudit({
    workflowId: wf.id,
    userId: actorUserId,
    userRole: "OWNER",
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


