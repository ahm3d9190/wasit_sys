import crypto from "crypto";
import { getStore, saveStore } from "../store.ts";
import {
  type EventActorContext,
  correlateOperationalEvents,
  emitDomainEvent,
  getActorCountryScope,
  isDomainAllowedForActor,
  isItemInActorScope,
  registerEventIntelligenceHook,
} from "./wasitEventEngine.ts";
import { executeGovernedBotTool } from "./wasitBotEngine.ts";
import { enqueueBotWorkflow } from "./wasitBotWorkflow.ts";
import * as botMemoryMod from "./wasitBotMemory.ts";
import { recordEpisodicEvent } from "./wasitBotMemory.ts";
import { recordBotForensicAudit } from "./wasitBotAudit.ts";
import { createBotEmployeeTask, recordBotInternalLog } from "./wasitBotV3Engine.ts";
import type { AiAuthActor } from "../ai/rbacPolicy.ts";
import { isPhoneOptedOut } from "../whatsapp/whatsappReliability.ts";
import type {
  BotCustomPromptCategory,
  BotCustomPromptsContextPreview,
  BotPilotMode,
  OperationalIncident,
  OperationalIncidentCategory,
  OperationalIncidentStatus,
  PermissionCode,
  UniversalAwarenessSnapshot,
  WasitEventDomain,
} from "../../src/shared/types.ts";

let cycleInFlight = false;
let eventTriggerTimer: ReturnType<typeof setTimeout> | null = null;
const incidentApprovalsInFlight = new Set<string>();
let lastIntelligenceCycleLatencyMs = 0;
let lastIntelligenceCycleAt: string | null = null;
let invoiceScanCursor = 0;
let taskScanCursor = 0;

export interface AutonomousActionRecord {
  triggerId: string;
  correlationId: string;
  actorIdentity: {
    userId: string;
    userName: string;
    roles: string[];
    isOwner: boolean;
    countryScope: string | null;
    technicalIdentity: string;
  };
  decisionRecord: {
    incidentId: string;
    dedupKey: string;
    pilotMode: BotPilotMode;
    actionType: string;
    toolName: string | null;
    rationale: string;
    decidedAt: string;
  };
  authorizationResult: {
    allowed: boolean;
    reason: string;
    riskTier: "TIER_1" | "TIER_2" | "TIER_3";
    countryScopeVerified: boolean;
  };
  approvalRecord: {
    required: boolean;
    approved: boolean;
    approvedBy: string | null;
    approvedAt: string | null;
  };
  executionResult: {
    status: "SUCCESS" | "FAILED" | "SKIPPED" | "DENIED";
    workflowExecutionId?: string | null;
    outputSummary?: string | null;
    error?: string | null;
    executedAt: string;
  };
  verificationResult: {
    verified: boolean;
    note: string;
    verifiedAt: string;
  };
  auditRecord: {
    forensicAuditId: string;
    correlationId: string;
    recordedAt: string;
  };
}

const autonomousActionHistory: AutonomousActionRecord[] = [];

export function getAutonomousActionHistory(limit = 50): AutonomousActionRecord[] {
  return autonomousActionHistory.slice(0, Math.max(1, limit));
}

function tryRecordExperienceMemory(params: {
  triggerEventIds: string[];
  detectedProblem: string;
  hypothesis: string;
  decision: string;
  authorizedAction: string;
  executionResult: string;
  verificationResult: string;
  lessonsLearned: string;
  confidence: number;
  countryScope: string | null;
  status: "RAW_OBSERVATION" | "UNVERIFIED_HYPOTHESIS" | "VERIFIED_EXPERIENCE" | "APPROVED_KNOWLEDGE";
}): void {
  try {
    const fn = (botMemoryMod as Record<string, unknown>).recordExperienceMemory;
    if (typeof fn === "function") {
      (fn as (arg: Record<string, unknown>) => unknown)({
        ...params,
        humanFeedback: null,
        provenance: {
          source: "central-intelligence",
          reliability: params.confidence,
          version: 1,
          reviewStatus: params.status === "VERIFIED_EXPERIENCE" ? "VERIFIED" : "PENDING",
          expiresAt: null,
        },
      });
    }
  } catch {
    // Non-fatal: experience memory recording must never block incident resolution
  }
}

function recordAutonomousActionTrace(params: {
  incident: OperationalIncident;
  triggerId: string;
  correlationId?: string;
  actorIdentity: AutonomousActionRecord["actorIdentity"];
  actionType: string;
  toolName: string | null;
  rationale: string;
  riskTier: "TIER_1" | "TIER_2" | "TIER_3";
  proposedArgs?: Record<string, unknown>;
  authorizationResult: AutonomousActionRecord["authorizationResult"];
  approvalRecord: AutonomousActionRecord["approvalRecord"];
  executionResult: AutonomousActionRecord["executionResult"];
  verificationResult: AutonomousActionRecord["verificationResult"];
}): AutonomousActionRecord {
  const correlationId = params.correlationId || crypto.randomUUID();
  const auditEntry = recordBotForensicAudit({
    correlationId,
    workflowId: params.executionResult.workflowExecutionId || null,
    userId: params.actorIdentity.userId,
    userRole: params.actorIdentity.roles[0] || "SYSTEM",
    technicalIdentity: params.actorIdentity.technicalIdentity,
    channel: "API",
    toolName: params.toolName || params.actionType,
    riskTier: params.riskTier,
    targetEntityType: "OperationalIncident",
    targetEntityId: params.incident.id,
    originalRequest: `${params.incident.titleAr} — ${params.rationale}`,
    proposedActionArgs: params.proposedArgs || {},
    securityDecision: {
      allowed: params.authorizationResult.allowed,
      reason: params.authorizationResult.reason,
      approvalIdentity: params.approvalRecord.approvedBy,
    },
    observedEffect: {
      result:
        params.executionResult.status === "SUCCESS"
          ? "SUCCESS"
          : params.executionResult.status === "DENIED"
            ? "DENIED"
            : "FAILED",
      failureReason: params.executionResult.error || null,
      afterState: {
        incidentStatus: params.incident.status,
        verified: params.verificationResult.verified,
        pilotMode: getPilotMode(),
      },
    },
  });

  const record: AutonomousActionRecord = {
    triggerId: params.triggerId,
    correlationId: auditEntry.correlationId,
    actorIdentity: params.actorIdentity,
    decisionRecord: {
      incidentId: params.incident.id,
      dedupKey: params.incident.dedupKey,
      pilotMode: getPilotMode(),
      actionType: params.actionType,
      toolName: params.toolName,
      rationale: params.rationale,
      decidedAt: new Date().toISOString(),
    },
    authorizationResult: params.authorizationResult,
    approvalRecord: params.approvalRecord,
    executionResult: params.executionResult,
    verificationResult: params.verificationResult,
    auditRecord: {
      forensicAuditId: auditEntry.id,
      correlationId: auditEntry.correlationId,
      recordedAt: auditEntry.timestamp,
    },
  };

  const incWithActions = params.incident as OperationalIncident & {
    autonomousActions?: AutonomousActionRecord[];
  };
  if (!Array.isArray(incWithActions.autonomousActions)) {
    incWithActions.autonomousActions = [];
  }
  incWithActions.autonomousActions.unshift(record);
  if (incWithActions.autonomousActions.length > 20) {
    incWithActions.autonomousActions.length = 20;
  }

  autonomousActionHistory.unshift(record);
  if (autonomousActionHistory.length > 200) {
    autonomousActionHistory.length = 200;
  }

  return record;
}

export function getPilotMode(): BotPilotMode {
  return getStore().botPilotMode || "GOVERNED_AUTONOMOUS";
}

export function setPilotMode(mode: BotPilotMode, actor: AiAuthActor): BotPilotMode {
  if (!actor.isOwner) {
    throw new Error("تغيير وضع التشغيل التجريبي (Pilot Mode) حصري لمالك المكتب فقط");
  }
  const store = getStore();
  const prevMode = store.botPilotMode || "GOVERNED_AUTONOMOUS";
  store.botPilotMode = mode;
  saveStore();
  recordBotInternalLog({
    eventCategory: "TOOL_EXECUTION",
    actorUserId: actor.userId,
    actorName: actor.userName,
    status: "SUCCESS",
    summaryAr: `تحديث وضع التشغيل التجريبي إلى ${mode}`,
  });
  recordBotForensicAudit({
    userId: actor.userId,
    userRole: actor.roles[0] || "OWNER",
    technicalIdentity: "wasit-central-intelligence",
    channel: "API",
    toolName: "set_pilot_mode",
    riskTier: "TIER_3",
    targetEntityType: "OfficeSettings",
    targetEntityId: store.office?.id || "office",
    originalRequest: `تغيير وضع التشغيل التجريبي إلى ${mode}`,
    proposedActionArgs: { mode },
    securityDecision: {
      allowed: true,
      reason: "Owner governance verified",
      approvalIdentity: actor.userId,
    },
    observedEffect: {
      result: "SUCCESS",
      beforeState: { botPilotMode: prevMode },
      afterState: { botPilotMode: mode },
    },
  });
  return mode;
}

function takeFairPage<T>(items: T[], cursor: number, pageSize: number): { page: T[]; nextCursor: number } {
  if (items.length === 0) return { page: [], nextCursor: 0 };
  if (items.length <= pageSize) return { page: items, nextCursor: 0 };
  const start = cursor % items.length;
  const end = start + pageSize;
  const page =
    end <= items.length
      ? items.slice(start, end)
      : [...items.slice(start), ...items.slice(0, end - items.length)];
  return { page, nextCursor: end % items.length };
}

export function getCentralIntelligenceTelemetry(): {
  lastCycleLatencyMs: number;
  lastCycleAt: string | null;
  cycleInFlight: boolean;
  invoiceScanCursor: number;
  taskScanCursor: number;
  pilotMode: BotPilotMode;
} {
  return {
    lastCycleLatencyMs: lastIntelligenceCycleLatencyMs,
    lastCycleAt: lastIntelligenceCycleAt,
    cycleInFlight,
    invoiceScanCursor,
    taskScanCursor,
    pilotMode: getPilotMode(),
  };
}

/**
 * Connects the Central Intelligence engine directly to real-time domain events
 * with bounded 250ms batching so important events are processed promptly without blocking HTTP writes.
 */
export function initCentralIntelligenceEventListener(): void {
  registerEventIntelligenceHook(() => {
    if (eventTriggerTimer || cycleInFlight) return;
    eventTriggerTimer = setTimeout(() => {
      eventTriggerTimer = null;
      try {
        runCentralIntelligenceCycle({ autoExecuteLowRisk: true });
      } catch {
        // Periodic supervisor cycle acts as recovery safety net
      }
    }, 250);
    if (typeof eventTriggerTimer.unref === "function") {
      eventTriggerTimer.unref();
    }
  });
}

function matchesScope(val: string | null | undefined, scope: string | null): boolean {
  if (!scope) return true;
  if (!val) return false;
  const a = val.trim().toLowerCase();
  const b = scope.trim().toLowerCase();
  return a === b || a.includes(b) || b.includes(a);
}

function transitionIncident(
  inc: OperationalIncident,
  toStatus: OperationalIncidentStatus,
  note: string,
  actorId?: string | null
): void {
  const nowIso = new Date().toISOString();
  inc.status = toStatus;
  inc.updatedAt = nowIso;
  if (toStatus === "RESOLVED") {
    inc.resolvedAt = nowIso;
  } else if (toStatus === "REOPENED") {
    inc.resolvedAt = null;
  }
  inc.timeline.push({
    status: toStatus,
    note,
    at: nowIso,
    actorId: actorId ?? null,
  });
  if (inc.timeline.length > 40) {
    inc.timeline = inc.timeline.slice(-40);
  }
}

/**
 * Builds an authoritative, RBAC- & countryScope-filtered Universal System Awareness snapshot
 * directly from verified ERP records and durable events.
 */
export function buildUniversalAwarenessSnapshot(
  actor: EventActorContext
): UniversalAwarenessSnapshot {
  const store = getStore();
  if (!Array.isArray(store.operationalIncidents)) store.operationalIncidents = [];
  if (!Array.isArray(store.eventJournal)) store.eventJournal = [];
  const effectiveScope = getActorCountryScope(actor);
  const perms = new Set<string>(actor.permissions || []);

  const canSeeEmployees =
    actor.isOwner ||
    perms.has("employees:view") ||
    perms.has("office:view") ||
    perms.has("logs:employee_tasks:view");
  const canSeeRecruitment =
    actor.isOwner ||
    perms.has("requests:view") ||
    perms.has("candidates:view") ||
    perms.has("external:procedures:view");
  const canSeeFinance =
    !effectiveScope &&
    (actor.isOwner || perms.has("finance:view") || perms.has("finance:invoices:view"));
  const canSeeComm =
    actor.isOwner ||
    perms.has("customers:view") ||
    perms.has("interviews:view") ||
    perms.has("whatsapp:view");

  const visibleIncidents = store.operationalIncidents.filter(
    (inc) =>
      inc.domains.some((d) => isDomainAllowedForActor(d, actor)) &&
      isItemInActorScope(inc.countryScope, inc.responsibleUserId, actor, effectiveScope)
  );
  const activeIncidents = visibleIncidents.filter(
    (i) => i.status !== "RESOLVED" && i.status !== "DISMISSED"
  );
  const criticalIncidents = activeIncidents.filter((i) => i.severity === "CRITICAL");
  const pendingApprovals = activeIncidents.filter((i) => i.status === "APPROVAL_PENDING");

  const nowMs = Date.now();
  const activeTasks = (store.botEmployeeTasks || []).filter((t) => t.status !== "COMPLETED");
  const overdueTasks = activeTasks.filter(
    (t) => t.dueDate && Number.isFinite(Date.parse(t.dueDate)) && Date.parse(t.dueDate) < nowMs
  );
  const escalatedTasks = activeTasks.filter((t) => t.status === "OVERDUE" || Boolean(t.escalatedAt));

  const scopedRequests = (store.requests || []).filter(
    (r) =>
      !effectiveScope ||
      r.lineItems.some((li) => matchesScope(li.nationality, effectiveScope))
  );
  const activeOrders = scopedRequests.filter(
    (r) => r.status !== "COMPLETED" && r.status !== "CANCELLED"
  );
  const delayedOrders = activeOrders.filter(
    (r) => nowMs - Date.parse(r.updatedAt || r.createdAt) > 3 * 86_400_000
  );
  const scopedCandidates = (store.candidates || []).filter(
    (c) => !c.rejectedAt && !c.isHidden && matchesScope(c.nationality, effectiveScope)
  );
  const missingReqCandidates = scopedCandidates.filter(
    (c) => c.medicalStatus !== "FIT" || !c.passportMasked
  );

  const validInvoices = (store.invoices || []).filter(
    (inv) => inv.status !== "VOIDED" && inv.status !== "REFUNDED"
  );
  const totalInvoiced = validInvoices.reduce((s, inv) => s + Number(inv.totalAmountSar || 0), 0);
  const totalPaid = validInvoices.reduce((s, inv) => s + Number(inv.paidAmountSar || 0), 0);
  const overdueInvoices = validInvoices.filter(
    (inv) =>
      inv.status !== "PAID" &&
      inv.dueDate &&
      Number.isFinite(Date.parse(inv.dueDate)) &&
      Date.parse(inv.dueDate) < nowMs
  );
  const overduePromises = (store.whatsappPaymentPromises || []).filter(
    (p) =>
      p.status === "PENDING" &&
      p.promisedDate &&
      Number.isFinite(Date.parse(p.promisedDate)) &&
      Date.parse(p.promisedDate) < nowMs
  );

  const unansweredChats = (store.whatsappChats || []).filter((c) => (c.unreadCount || 0) > 0);
  const failedWa = (store.whatsappMessages || []).filter((m) => m.status === "FAILED");
  const pendingFollowups = (store.whatsappFollowupTasks || []).filter(
    (t) => t.status === "PENDING" || t.status === "OVERDUE"
  );
  const optedOutCount = (store.customers || []).filter((c) => isPhoneOptedOut(c.phone)).length;

  const healthyWorkers = (store.botWorkerHealth || []).filter(
    (w) => w.status === "HEALTHY"
  ).length;
  const wfPending = (store.botWorkflowExecutions || []).filter(
    (w) => w.status === "PENDING_APPROVAL"
  ).length;
  const wfDone = (store.botWorkflowExecutions || []).filter(
    (w) => w.status === "COMPLETED"
  ).length;
  const wfFail = (store.botWorkflowExecutions || []).filter(
    (w) => w.status === "FAILED" || w.status === "DEAD_LETTER"
  ).length;

  const healthStatus: "HEALTHY" | "ATTENTION" | "CRITICAL" =
    criticalIncidents.length > 0
      ? "CRITICAL"
      : activeIncidents.length > 0
      ? "ATTENTION"
      : "HEALTHY";

  return {
    generatedAt: new Date().toISOString(),
    analysisMode: store.eventSyncState?.online ? "HYBRID" : "OFFLINE_DETERMINISTIC",
    scopedCountry: effectiveScope,
    organizationalPulse: {
      healthStatus,
      activeIncidentsCount: activeIncidents.length,
      criticalIncidentsCount: criticalIncidents.length,
      pendingApprovalsCount: pendingApprovals.length + wfPending,
      recentEventsCount: store.eventJournal.filter((ev) =>
        isDomainAllowedForActor(ev.domain, actor)
      ).length,
    },
    employeeOperations: canSeeEmployees
      ? {
          visible: true,
          activeTasksCount: activeTasks.length,
          overdueTasksCount: overdueTasks.length,
          escalatedTasksCount: escalatedTasks.length,
          unassignedRequestsCount: activeOrders.filter((r) =>
            r.lineItems.some((li) => li.quantities.erq > 0)
          ).length,
        }
      : {
          visible: false,
          activeTasksCount: 0,
          overdueTasksCount: 0,
          escalatedTasksCount: 0,
          unassignedRequestsCount: 0,
        },
    recruitmentIntelligence: canSeeRecruitment
      ? {
          visible: true,
          activeOrdersCount: activeOrders.length,
          delayedOrdersCount: delayedOrders.length,
          availableCandidatesCount: scopedCandidates.filter(
            (c) => c.status === "AVAILABLE_FOR_MATCHING"
          ).length,
          missingRequirementsCount: missingReqCandidates.length,
        }
      : {
          visible: false,
          activeOrdersCount: 0,
          delayedOrdersCount: 0,
          availableCandidatesCount: 0,
          missingRequirementsCount: 0,
        },
    financialIntelligence: canSeeFinance
      ? {
          visible: true,
          outstandingReceivablesSar: Math.max(0, totalInvoiced - totalPaid),
          overdueInvoicesCount: overdueInvoices.length,
          overduePromisesCount: overduePromises.length,
          reconciliationAlertsCount: (store.eventJournal || []).filter(
            (e) =>
              (e.domain === "finance" || e.domain === "payments") &&
              (e.status === "CONFLICT" || e.status === "DEAD_LETTER")
          ).length,
        }
      : {
          visible: false,
          outstandingReceivablesSar: 0,
          overdueInvoicesCount: 0,
          overduePromisesCount: 0,
          reconciliationAlertsCount: 0,
        },
    communicationIntelligence: canSeeComm
      ? {
          visible: true,
          unansweredChatsCount: unansweredChats.length,
          failedMessagesCount: failedWa.length,
          pendingFollowupsCount: pendingFollowups.length,
          optedOutCount,
        }
      : {
          visible: false,
          unansweredChatsCount: 0,
          failedMessagesCount: 0,
          pendingFollowupsCount: 0,
          optedOutCount: 0,
        },
    aiOperations: {
      activeWorkersCount: healthyWorkers,
      eventsProcessedCount: store.eventJournal.length,
      incidentsDetectedCount: visibleIncidents.length,
      actionsAwaitingApprovalCount: pendingApprovals.length + wfPending,
      executedActionsCount: wfDone,
      failedActionsCount: wfFail,
    },
  };
}

interface CandidateIncidentSpec {
  dedupKey: string;
  category?: OperationalIncidentCategory;
  severity: OperationalIncident["severity"];
  escalationLevel?: 0 | 1 | 2 | 3;
  titleAr: string;
  titleEn: string;
  summaryAr: string;
  summaryEn: string;
  rootCauseHypothesisAr?: string | null;
  domains: WasitEventDomain[];
  entityRefs: OperationalIncident["entityRefs"];
  sourceEventIds: string[];
  evidence: string[];
  countryScope: string | null;
  responsibleUserId: string | null;
  proposedAction: OperationalIncident["proposedAction"];
}

function upsertIncident(
  store: ReturnType<typeof getStore>,
  spec: CandidateIncidentSpec,
  autoExecuteLowRisk: boolean
): { incident: OperationalIncident; created: boolean; reopened: boolean } {
  const nowIso = new Date().toISOString();
  const existing = store.operationalIncidents!.find((i) => i.dedupKey === spec.dedupKey);
  if (existing) {
    existing.evidence = spec.evidence;
    existing.sourceEventIds = Array.from(new Set([...existing.sourceEventIds, ...spec.sourceEventIds])).slice(-20);
    if (existing.status === "RESOLVED") {
      transitionIncident(existing, "REOPENED", "Risk condition recurred on subsequent verification");
      return { incident: existing, created: false, reopened: true };
    }
    return { incident: existing, created: false, reopened: false };
  }

  const requiresApproval = Boolean(spec.proposedAction?.requiresApproval);
  const initialStatus: OperationalIncidentStatus = spec.proposedAction
    ? requiresApproval
      ? "APPROVAL_PENDING"
      : "ACTION_PROPOSED"
    : "DETECTED";

  const inc: OperationalIncident = {
    id: `inc-${crypto.randomUUID().slice(0, 10)}`,
    dedupKey: spec.dedupKey,
    category: spec.category || "SYSTEM_HEALTH",
    severity: spec.severity,
    escalationLevel: spec.escalationLevel ?? (spec.severity === "CRITICAL" ? 2 : 1),
    titleAr: spec.titleAr,
    titleEn: spec.titleEn,
    summaryAr: spec.summaryAr,
    summaryEn: spec.summaryEn,
    rootCauseHypothesisAr: spec.rootCauseHypothesisAr ?? null,
    verificationResult: null,
    domains: spec.domains,
    entityRefs: spec.entityRefs,
    sourceEventIds: spec.sourceEventIds.slice(-20),
    evidence: spec.evidence,
    countryScope: spec.countryScope,
    responsibleUserId: spec.responsibleUserId,
    status: initialStatus,
    proposedAction: spec.proposedAction,
    workflowExecutionId: null,
    timeline: [
      { status: "DETECTED", note: "Incident detected by Central Intelligence", at: nowIso },
      ...(initialStatus !== "DETECTED"
        ? [{ status: initialStatus, note: spec.proposedAction?.labelAr || "Action proposed", at: nowIso }]
        : []),
    ],
    createdAt: nowIso,
    updatedAt: nowIso,
    resolvedAt: null,
  };

  // Graduated autonomy: low-risk internal task creation only when explicitly permitted & not frozen
  if (
    autoExecuteLowRisk &&
    !store.office?.settings?.systemFrozen &&
    !store.botMaintenanceMode &&
    spec.proposedAction &&
    !spec.proposedAction.requiresApproval &&
    spec.proposedAction.riskTier === "TIER_1" &&
    spec.responsibleUserId
  ) {
    const emp = store.users.find((u) => u.id === spec.responsibleUserId && !u.deletedAt);
    if (emp) {
      const createdTask = createBotEmployeeTask({
        title: spec.titleAr,
        description: spec.summaryAr,
        assigneeUserId: emp.id,
        assigneeName: emp.fullName,
        creatorUserId: "central-intelligence",
        creatorName: "الذكاء التنفيذي المركزي",
        priority: spec.severity === "CRITICAL" ? "URGENT" : "HIGH",
        dueDate: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
        source: "BOT_WORKFLOW",
      });
      transitionIncident(inc, "IN_PROGRESS", `Auto-created internal follow-up task for ${emp.fullName}`);
      const execTime = new Date().toISOString();
      recordAutonomousActionTrace({
        incident: inc,
        triggerId: spec.sourceEventIds[0] || `auto:${inc.dedupKey}`,
        actorIdentity: {
          userId: "central-intelligence",
          userName: "الذكاء التنفيذي المركزي",
          roles: ["SYSTEM_AUTOPILOT"],
          isOwner: false,
          countryScope: inc.countryScope,
          technicalIdentity: "wasit-central-intelligence",
        },
        actionType: "AUTO_CREATE_INTERNAL_TASK",
        toolName: spec.proposedAction.toolName,
        rationale: spec.proposedAction.labelAr,
        riskTier: "TIER_1",
        proposedArgs: { taskId: createdTask.id, assigneeUserId: emp.id },
        authorizationResult: {
          allowed: true,
          reason: "Graduated autonomy TIER_1 internal task in GOVERNED_AUTONOMOUS mode",
          riskTier: "TIER_1",
          countryScopeVerified: true,
        },
        approvalRecord: {
          required: false,
          approved: true,
          approvedBy: "central-intelligence",
          approvedAt: execTime,
        },
        executionResult: {
          status: "SUCCESS",
          outputSummary: `Created internal task ${createdTask.id} for ${emp.fullName}`,
          executedAt: execTime,
        },
        verificationResult: {
          verified: true,
          note: "Internal follow-up task persisted in store",
          verifiedAt: execTime,
        },
      });
    }
  }

  store.operationalIncidents!.unshift(inc);
  if (store.operationalIncidents!.length > 300) {
    store.operationalIncidents!.length = 300;
  }

  emitDomainEvent({
    eventType: "OPERATIONAL_INCIDENT_DETECTED",
    domain: "system_health",
    entityType: "OperationalIncident",
    entityId: inc.id,
    actorUserId: "central-intelligence",
    countryScope: inc.countryScope,
    dedupKey: `inc-evt:${inc.dedupKey}:${inc.timeline.length}`,
    payload: { severity: inc.severity, domains: inc.domains, status: inc.status },
  });

  return { incident: inc, created: true, reopened: false };
}

/**
 * Runs one deterministic, offline-capable Central Intelligence orchestration cycle:
 * correlates cross-module events & records, creates/updates incidents, auto-resolves cleared
 * incidents, and prepares governed actions without requiring Cloud LLM availability.
 */
export function runCentralIntelligenceCycle(options?: {
  autoExecuteLowRisk?: boolean;
  dryRun?: boolean;
  maxBatchSize?: number;
}): {
  skipped: boolean;
  dryRun: boolean;
  pilotMode: BotPilotMode;
  createdCount: number;
  reopenedCount: number;
  resolvedCount: number;
  activeIncidentsCount: number;
} {
  const pilotMode = getPilotMode();
  const dryRun = Boolean(options?.dryRun);
  if (cycleInFlight) {
    return {
      skipped: true,
      dryRun,
      pilotMode,
      createdCount: 0,
      reopenedCount: 0,
      resolvedCount: 0,
      activeIncidentsCount: 0,
    };
  }
  cycleInFlight = true;
  const cycleStartMs = Date.now();
  try {
    const store = getStore();
    if (!Array.isArray(store.operationalIncidents)) store.operationalIncidents = [];
    const autoExec =
      !dryRun &&
      pilotMode === "GOVERNED_AUTONOMOUS" &&
      options?.autoExecuteLowRisk !== false;
    const nowMs = Date.now();
    const batchLimit = Math.max(10, Math.min(200, options?.maxBatchSize ?? 100));

    correlateOperationalEvents(store);

    const activeDedupKeys = new Set<string>();
    let createdCount = 0;
    let reopenedCount = 0;
    let resolvedCount = 0;

    const recentEvents = (store.eventJournal || []).slice(-batchLimit);
    const defaultOwner =
      store.users.find((u) => u.id === store.office?.ownerId && !u.deletedAt) ||
      store.users.find((u) => u.status === "ACTIVE" && !u.deletedAt) ||
      null;

    // 1. Cross-module Recruitment + Candidate Docs + Order Deadline + Employee Follow-up
    for (const req of (store.requests || []).slice(0, 50)) {
      if (req.status === "COMPLETED" || req.status === "CANCELLED") continue;
      const openQty = req.lineItems.reduce((s, li) => s + Number(li.quantities?.erq || 0), 0);
      if (openQty <= 0) continue;

      const reqNat = req.lineItems[0]?.nationality || null;
      const relatedProcs = (store.procedures || []).filter(
        (p) => p.requestId === req.id && p.stage !== "HANDED_OVER" && p.stage !== "CANCELLED"
      );
      const missingDocCand = relatedProcs
        .map((p) => store.candidates.find((c) => c.id === p.candidateId))
        .find((c) => c && (c.medicalStatus !== "FIT" || !c.passportMasked));

      const ageDays = (nowMs - Date.parse(req.updatedAt || req.createdAt)) / 86_400_000;
      if (missingDocCand || ageDays >= 3) {
        const key = `intel:req-risk:${req.id}`;
        activeDedupKeys.add(key);
        const cust = store.customers.find((c) => c.id === req.customerId);
        const relatedEvtIds = recentEvents
          .filter((e) => e.entityId === req.id || e.entityId === missingDocCand?.id)
          .map((e) => e.id);
        const res = upsertIncident(
          store,
          {
            dedupKey: key,
            category: "RECRUITMENT",
            severity: missingDocCand && ageDays >= 5 ? "CRITICAL" : "HIGH",
            rootCauseHypothesisAr: missingDocCand
              ? "فرضية تحليلية: تأخر استكمال الفحص الطبي أو الوثائق الأساسية للمرشح يعطّل تقدم الطلب."
              : "فرضية تحليلية: الطلب مفتوح دون ترشيح أو متابعة منذ أكثر من 3 أيام.",
            titleAr: `مخاطرة مترابطة للطلب ${req.code}`,
            titleEn: `Connected Risk for Request ${req.code}`,
            summaryAr: missingDocCand
              ? `الطلب ${req.code} للعميل (${cust?.fullName || "-"}) متأخر ومرتبط بمرشح (${missingDocCand.fullName}) تنقصه متطلبات طبية/وثائق.`
              : `الطلب ${req.code} مفتوح ومتبقي ${openQty} شاغر دون تحديث منذ ${Math.floor(ageDays)} أيام.`,
            summaryEn: `Request ${req.code} has ${openQty} open slot(s) requiring follow-up.`,
            domains: missingDocCand
              ? ["requests", "candidates", "documents", "employees"]
              : ["requests", "employees"],
            entityRefs: [
              { entityType: "RecruitmentRequest", entityId: req.id, code: req.code, label: cust?.fullName },
              ...(missingDocCand
                ? [{ entityType: "Candidate", entityId: missingDocCand.id, code: missingDocCand.code, label: missingDocCand.fullName }]
                : []),
            ],
            sourceEventIds: relatedEvtIds,
            evidence: [
              `الطلب ${req.code}: متبقي ${openQty} شاغر`,
              ...(missingDocCand ? [`المرشح ${missingDocCand.code}: الحالة الطبية ${missingDocCand.medicalStatus || "PENDING"}`] : []),
            ],
            countryScope: reqNat,
            responsibleUserId: defaultOwner?.id || null,
            proposedAction: {
              toolName: "create_followup_task",
              args: { requestId: req.id, code: req.code },
              riskTier: "TIER_1",
              labelAr: `متابعة الطلب ${req.code} واستكمال المتطلبات`,
              requiresApproval: false,
            },
          },
          autoExec
        );
        if (res.created) createdCount++;
        if (res.reopened) reopenedCount++;
      }
    }

    // 2. Finance + Promise-to-Pay + WhatsApp (Fair cursor-based pagination prevents starvation)
    const invPage = takeFairPage(store.invoices || [], invoiceScanCursor, 50);
    invoiceScanCursor = invPage.nextCursor;
    for (const inv of invPage.page) {
      if (inv.status === "VOIDED" || inv.status === "PAID" || inv.status === "REFUNDED") continue;
      const dueMs = inv.dueDate ? Date.parse(inv.dueDate) : NaN;
      const remaining = Math.max(0, Number(inv.totalAmountSar || 0) - Number(inv.paidAmountSar || 0));
      if (!Number.isFinite(dueMs) || dueMs >= nowMs || remaining <= 0) continue;

      const cust = store.customers.find((c) => c.id === inv.customerId);
      const promise = (store.whatsappPaymentPromises || []).find(
        (p) => p.invoiceId === inv.id && p.status === "PENDING"
      );
      const key = `intel:fin-overdue:${inv.id}`;
      activeDedupKeys.add(key);
      const res = upsertIncident(
        store,
        {
          dedupKey: key,
          category: "FINANCE",
          severity: promise ? "CRITICAL" : "HIGH",
          rootCauseHypothesisAr: promise
            ? "فرضية تحليلية: تجاوز موعد السداد الموعود دون تحصيل فعلي يتطلب تذكيراً معتمداً."
            : "فرضية تحليلية: فاتورة مستحقة متأخرة السداد.",
          titleAr: `تأخر سداد فاتورة ${inv.code}`,
          titleEn: `Overdue Invoice ${inv.code}`,
          summaryAr: `الفاتورة ${inv.code} للعميل ${cust?.fullName || "-"} متأخرة برصيد ${remaining} ر.س${promise ? ` مع وعد سداد معلق بتاريخ ${promise.promisedDate.slice(0, 10)}` : ""}.`,
          summaryEn: `Invoice ${inv.code} overdue (${remaining} SAR).`,
          domains: promise ? ["finance", "payments", "whatsapp"] : ["finance", "customers"],
          entityRefs: [
            { entityType: "Invoice", entityId: inv.id, code: inv.code, label: cust?.fullName },
          ],
          sourceEventIds: recentEvents.filter((e) => e.entityId === inv.id).map((e) => e.id),
          evidence: [`المتبقي: ${remaining} ر.س`, `تاريخ الاستحقاق: ${inv.dueDate?.slice(0, 10) || "-"}`],
          countryScope: null,
          responsibleUserId: defaultOwner?.id || null,
          proposedAction:
            cust?.phone && !isPhoneOptedOut(cust.phone)
              ? {
                  toolName: "send_whatsapp_message",
                  args: {
                    phone: cust.phone,
                    text: `مرحباً ${cust.fullName}، تذكير ودي بخصوص الفاتورة رقم ${inv.code} بمبلغ متبقي ${remaining} ر.س.`,
                  },
                  riskTier: "TIER_3",
                  labelAr: `إرسال تذكير سداد واتساب للفاتورة ${inv.code} (يتطلب اعتماد)`,
                  requiresApproval: true,
                }
              : null,
        },
        autoExec
      );
      if (res.created) createdCount++;
      if (res.reopened) reopenedCount++;
    }

    // 3. Employee Operations: Overdue Tasks & Escalations (Fair cursor-based pagination)
    const taskPage = takeFairPage(store.botEmployeeTasks || [], taskScanCursor, 50);
    taskScanCursor = taskPage.nextCursor;
    for (const task of taskPage.page) {
      if (task.status === "COMPLETED" || task.status === "ARCHIVED") continue;
      const dueMs = task.dueDate ? Date.parse(task.dueDate) : NaN;
      if (!Number.isFinite(dueMs) || dueMs >= nowMs) continue;
      const key = `intel:emp-task-overdue:${task.id}`;
      activeDedupKeys.add(key);
      const res = upsertIncident(
        store,
        {
          dedupKey: key,
          category: "EMPLOYEE_OPS",
          severity: task.priority === "URGENT" ? "CRITICAL" : "HIGH",
          escalationLevel: task.escalatedAt ? 2 : 1,
          titleAr: `مهمة موظف متأخرة: ${task.title}`,
          titleEn: `Overdue Employee Task: ${task.title}`,
          summaryAr: `المهمة المسندة إلى ${task.assigneeName} تجاوزت الموعد المحدد (${task.dueDate}).`,
          summaryEn: `Task assigned to ${task.assigneeName} is overdue (${task.dueDate}).`,
          rootCauseHypothesisAr: "فرضية تحليلية: تراكم مهام أو عدم استكمال المتابعة قبل الموعد.",
          domains: ["employees"],
          entityRefs: [{ entityType: "BotEmployeeTask", entityId: task.id, label: task.assigneeName }],
          sourceEventIds: recentEvents.filter((e) => e.entityId === task.id).map((e) => e.id),
          evidence: [`المكلف: ${task.assigneeName}`, `الموعد: ${task.dueDate}`, `الحالة: ${task.status}`],
          countryScope: null,
          responsibleUserId: task.assigneeUserId || defaultOwner?.id || null,
          proposedAction: null,
        },
        autoExec
      );
      if (res.created) createdCount++;
      if (res.reopened) reopenedCount++;
    }

    // 4. Customer & WhatsApp Operations: Unanswered Customer Chats (>24h) & Failed Messages
    const failedWaMsgs = (store.whatsappMessages || []).filter((m) => m.status === "FAILED").slice(0, 20);
    if (failedWaMsgs.length > 0) {
      const key = "intel:wa-failed-deliveries";
      activeDedupKeys.add(key);
      const res = upsertIncident(
        store,
        {
          dedupKey: key,
          category: "CUSTOMER_WHATSAPP",
          severity: "HIGH",
          escalationLevel: 1,
          titleAr: `إخفاق تسليم رسائل واتساب (${failedWaMsgs.length})`,
          titleEn: `Failed WhatsApp Deliveries (${failedWaMsgs.length})`,
          summaryAr: `تعذّر إرسال ${failedWaMsgs.length} رسالة واتساب وتحتاج مراجعة الاتصال أو الرقم.`,
          summaryEn: `${failedWaMsgs.length} WhatsApp message(s) failed.`,
          rootCauseHypothesisAr: "فرضية تحليلية: انقطاع جلسة Baileys أو رقم غير مسجل في واتساب.",
          domains: ["whatsapp", "customers"],
          entityRefs: failedWaMsgs.slice(0, 5).map((m) => ({ entityType: "WhatsAppMessage", entityId: m.id })),
          sourceEventIds: recentEvents.filter((e) => e.domain === "whatsapp").slice(0, 5).map((e) => e.id),
          evidence: [`عدد الرسائل الفاشلة: ${failedWaMsgs.length}`],
          countryScope: null,
          responsibleUserId: defaultOwner?.id || null,
          proposedAction: null,
        },
        autoExec
      );
      if (res.created) createdCount++;
      if (res.reopened) reopenedCount++;
    }

    // 5. System Health: Dead-Letter or Sync Conflicts
    const deadOrConflict = (store.eventDeadLetters || []).concat(
      (store.eventJournal || []).filter((e) => e.status === "CONFLICT")
    );
    if (deadOrConflict.length > 0) {
      const key = "intel:sys-sync-anomalies";
      activeDedupKeys.add(key);
      const res = upsertIncident(
        store,
        {
          dedupKey: key,
          category: "SYSTEM_HEALTH",
          severity: "HIGH",
          titleAr: `أحداث متعارضة أو متعثرة في المزامنة (${deadOrConflict.length})`,
          titleEn: `Sync Conflicts / Dead-Letter Events (${deadOrConflict.length})`,
          summaryAr: `يوجد ${deadOrConflict.length} حدث يتطلب مراجعة وتسوية في مركز المزامنة.`,
          summaryEn: `${deadOrConflict.length} event(s) require reconciliation.`,
          domains: ["system_health"],
          entityRefs: deadOrConflict.slice(0, 5).map((e) => ({
            entityType: e.entityType,
            entityId: e.entityId,
            label: e.eventType,
          })),
          sourceEventIds: deadOrConflict.slice(0, 10).map((e) => e.id),
          evidence: deadOrConflict.slice(0, 5).map((e) => `${e.eventType}: ${e.lastError || e.conflictDetails || e.status}`),
          countryScope: null,
          responsibleUserId: defaultOwner?.id || null,
          proposedAction: null,
        },
        autoExec
      );
      if (res.created) createdCount++;
      if (res.reopened) reopenedCount++;
    }

    // 6. Verify resolution for active incidents whose conditions cleared (with direct check for paginated items)
    for (const inc of store.operationalIncidents) {
      if (
        inc.status !== "RESOLVED" &&
        inc.status !== "DISMISSED" &&
        !activeDedupKeys.has(inc.dedupKey)
      ) {
        if (inc.dedupKey.startsWith("intel:fin-overdue:")) {
          const invId = inc.dedupKey.slice("intel:fin-overdue:".length);
          const inv = (store.invoices || []).find((i) => i.id === invId);
          if (
            inv &&
            inv.status !== "VOIDED" &&
            inv.status !== "PAID" &&
            inv.status !== "REFUNDED" &&
            inv.dueDate &&
            Date.parse(inv.dueDate) < nowMs &&
            Number(inv.totalAmountSar || 0) - Number(inv.paidAmountSar || 0) > 0
          ) {
            continue;
          }
        } else if (inc.dedupKey.startsWith("intel:emp-task-overdue:")) {
          const taskId = inc.dedupKey.slice("intel:emp-task-overdue:".length);
          const task = (store.botEmployeeTasks || []).find((t) => t.id === taskId);
          if (
            task &&
            task.status !== "COMPLETED" &&
            task.status !== "ARCHIVED" &&
            task.dueDate &&
            Date.parse(task.dueDate) < nowMs
          ) {
            continue;
          }
        }
        const verifiedAt = new Date().toISOString();
        inc.verificationResult = {
          verified: true,
          note: "Underlying operational condition verified cleared",
          verifiedAt,
        };
        transitionIncident(inc, "RESOLVED", "Underlying operational condition verified cleared");
        resolvedCount++;
        recordEpisodicEvent({
          eventType: "INCIDENT_RESOLVED",
          entityType: "OperationalIncident",
          entityId: inc.id,
          entityCode: inc.entityRefs[0]?.code || null,
          actorUserId: inc.responsibleUserId || "central-intelligence",
          actorName: "الذكاء التنفيذي المركزي",
          summaryAr: `تم التحقق من معالجة الحادثة: ${inc.titleAr}`,
          assignedCountry: inc.countryScope,
        });
        recordAutonomousActionTrace({
          incident: inc,
          triggerId: inc.sourceEventIds[0] || `verify:${inc.dedupKey}`,
          actorIdentity: {
            userId: "central-intelligence",
            userName: "الذكاء التنفيذي المركزي",
            roles: ["SYSTEM_AUTOPILOT"],
            isOwner: false,
            countryScope: inc.countryScope,
            technicalIdentity: "wasit-central-intelligence",
          },
          actionType: "AUTO_RESOLUTION_VERIFICATION",
          toolName: inc.proposedAction?.toolName || null,
          rationale: "Verified underlying operational condition cleared",
          riskTier: inc.proposedAction?.riskTier || "TIER_1",
          authorizationResult: {
            allowed: true,
            reason: "Deterministic state verification",
            riskTier: inc.proposedAction?.riskTier || "TIER_1",
            countryScopeVerified: true,
          },
          approvalRecord: {
            required: false,
            approved: true,
            approvedBy: "central-intelligence",
            approvedAt: verifiedAt,
          },
          executionResult: {
            status: "SUCCESS",
            workflowExecutionId: inc.workflowExecutionId || null,
            outputSummary: "Incident condition verified cleared and transitioned to RESOLVED",
            executedAt: verifiedAt,
          },
          verificationResult: inc.verificationResult,
        });
        tryRecordExperienceMemory({
          triggerEventIds: inc.sourceEventIds,
          detectedProblem: `${inc.titleAr}: ${inc.summaryAr}`,
          hypothesis: inc.rootCauseHypothesisAr || inc.summaryAr,
          decision: inc.proposedAction?.labelAr || "Auto-verify condition clearance",
          authorizedAction: inc.proposedAction?.toolName || "state_verification",
          executionResult: "RESOLVED",
          verificationResult: inc.verificationResult.note,
          lessonsLearned: `تمت معالجة الحادثة (${inc.category}) والتحقق من زوال السبب التشغيلي`,
          confidence: 0.9,
          countryScope: inc.countryScope,
          status: "VERIFIED_EXPERIENCE",
        });
      }
    }

    saveStore();
    return {
      skipped: false,
      dryRun,
      pilotMode,
      createdCount,
      reopenedCount,
      resolvedCount,
      activeIncidentsCount: store.operationalIncidents.filter(
        (i) => i.status !== "RESOLVED" && i.status !== "DISMISSED"
      ).length,
    };
  } finally {
    lastIntelligenceCycleLatencyMs = Date.now() - cycleStartMs;
    lastIntelligenceCycleAt = new Date().toISOString();
    cycleInFlight = false;
  }
}

export async function approveIncidentAction(
  incidentId: string,
  approverActor: AiAuthActor
): Promise<OperationalIncident | null> {
  if (incidentApprovalsInFlight.has(incidentId)) {
    throw new Error("عملية اعتماد وتنفيذ هذه الحادثة قيد التنفيذ بالفعل");
  }
  const store = getStore();
  if (!Array.isArray(store.operationalIncidents)) store.operationalIncidents = [];
  const inc = store.operationalIncidents.find((i) => i.id === incidentId);
  if (!inc) return null;
  if (store.office?.settings?.systemFrozen) {
    throw new Error("النظام في حالة تجميد حالياً — لا يمكن تنفيذ إجراءات");
  }
  if (getPilotMode() === "OBSERVE_ONLY") {
    throw new Error("النظام في وضع المراقبة فقط (OBSERVE_ONLY) — يمنع تنفيذ الإجراءات الخارجية أو التشغيلية");
  }
  if (inc.status === "DISMISSED") {
    throw new Error("تم إلغاء/رفض هذه الحادثة مسبقاً — لا يمكن تنفيذ إجرائها");
  }
  if (inc.status === "RESOLVED" || inc.status === "IN_PROGRESS") {
    throw new Error(`الحادثة في حالة (${inc.status}) ولا يمكن إعادة تنفيذها`);
  }
  const ageMs = Date.now() - Date.parse(inc.createdAt || new Date().toISOString());
  if (Number.isFinite(ageMs) && ageMs > 7 * 24 * 60 * 60_000) {
    throw new Error("انتهت صلاحية طلب الاعتماد لهذه الحادثة — يرجى إعادة التقييم");
  }
  if (!inc.proposedAction) {
    throw new Error("لا يوجد إجراء مقترح مرتبط بهذه الحادثة");
  }

  // Revalidate countryScope at execution time
  const actorCtx: EventActorContext = {
    userId: approverActor.userId,
    isOwner: approverActor.isOwner,
    roles: approverActor.roles,
    permissions: approverActor.permissions,
    user: {
      countryScopedAccess: Boolean(approverActor.assignedCountry),
      delegateCountry: approverActor.assignedCountry,
    },
  };
  if (!isItemInActorScope(inc.countryScope, inc.responsibleUserId, actorCtx, getActorCountryScope(actorCtx))) {
    throw new Error("لا تملك صلاحية النطاق الجغرافي لاعتماد هذه الحادثة");
  }

  incidentApprovalsInFlight.add(incidentId);
  try {
    transitionIncident(inc, "IN_PROGRESS", "Approved by authorized operator", approverActor.userId);
  const { execution } = enqueueBotWorkflow({
    idempotencyKey: `inc-approve:${inc.id}`,
    userId: approverActor.userId,
    userRole: approverActor.roles[0] || "OWNER",
    channel: "API",
    originalRequest: inc.proposedAction.labelAr,
    requiresApproval: false,
    steps: [
      {
        stepKey: "inc_action_1",
        labelAr: inc.proposedAction.labelAr,
        toolName: inc.proposedAction.toolName,
        args: inc.proposedAction.args,
      },
    ],
  });
  inc.workflowExecutionId = execution.id;

  try {
    const out = await executeGovernedBotTool(inc.proposedAction.toolName, inc.proposedAction.args, {
      actor: approverActor,
      threadId: `inc-thread-${inc.id}`,
      messageId: `inc-msg-${inc.id}`,
      language: "ar",
      richCards: [],
      proposals: [],
      traces: [],
      channel: "API",
      originalRequest: inc.proposedAction.labelAr,
      idempotencyKey: `inc-exec:${inc.id}`,
    });
    if (out && typeof out === "object" && (out as { ok?: unknown }).ok === false) {
      const msg = String((out as { errorAr?: unknown; errorCode?: unknown }).errorAr || "Execution failed");
      const verifiedAt = new Date().toISOString();
      inc.verificationResult = { verified: false, note: msg, verifiedAt };
      transitionIncident(inc, "FAILED", msg, approverActor.userId);
      recordAutonomousActionTrace({
        incident: inc,
        triggerId: inc.sourceEventIds[0] || `approve:${inc.id}`,
        actorIdentity: {
          userId: approverActor.userId,
          userName: approverActor.userName,
          roles: approverActor.roles,
          isOwner: approverActor.isOwner,
          countryScope: approverActor.assignedCountry,
          technicalIdentity: "wasit-central-intelligence",
        },
        actionType: "APPROVED_INCIDENT_EXECUTION",
        toolName: inc.proposedAction.toolName,
        rationale: inc.proposedAction.labelAr,
        riskTier: inc.proposedAction.riskTier,
        proposedArgs: inc.proposedAction.args,
        authorizationResult: {
          allowed: true,
          reason: "Authorized operator approved incident action within countryScope",
          riskTier: inc.proposedAction.riskTier,
          countryScopeVerified: true,
        },
        approvalRecord: {
          required: true,
          approved: true,
          approvedBy: approverActor.userId,
          approvedAt: verifiedAt,
        },
        executionResult: {
          status: "FAILED",
          workflowExecutionId: execution.id,
          error: msg,
          executedAt: verifiedAt,
        },
        verificationResult: inc.verificationResult,
      });
    } else {
      const verifiedAt = new Date().toISOString();
      inc.verificationResult = {
        verified: true,
        note: "Approved action executed & verified via governed tool engine",
        verifiedAt,
      };
      transitionIncident(inc, "RESOLVED", "Approved action executed & verified", approverActor.userId);
      recordBotInternalLog({
        eventCategory: "TOOL_EXECUTION",
        actorUserId: approverActor.userId,
        actorName: approverActor.userName,
        status: "SUCCESS",
        summaryAr: `تنفيذ إجراء حادثة معتمد: ${inc.titleAr}`,
      });
      recordAutonomousActionTrace({
        incident: inc,
        triggerId: inc.sourceEventIds[0] || `approve:${inc.id}`,
        actorIdentity: {
          userId: approverActor.userId,
          userName: approverActor.userName,
          roles: approverActor.roles,
          isOwner: approverActor.isOwner,
          countryScope: approverActor.assignedCountry,
          technicalIdentity: "wasit-central-intelligence",
        },
        actionType: "APPROVED_INCIDENT_EXECUTION",
        toolName: inc.proposedAction.toolName,
        rationale: inc.proposedAction.labelAr,
        riskTier: inc.proposedAction.riskTier,
        proposedArgs: inc.proposedAction.args,
        authorizationResult: {
          allowed: true,
          reason: "Authorized operator approved incident action within countryScope",
          riskTier: inc.proposedAction.riskTier,
          countryScopeVerified: true,
        },
        approvalRecord: {
          required: true,
          approved: true,
          approvedBy: approverActor.userId,
          approvedAt: verifiedAt,
        },
        executionResult: {
          status: "SUCCESS",
          workflowExecutionId: execution.id,
          outputSummary: `Executed ${inc.proposedAction.toolName} successfully`,
          executedAt: verifiedAt,
        },
        verificationResult: inc.verificationResult,
      });
      tryRecordExperienceMemory({
        triggerEventIds: inc.sourceEventIds,
        detectedProblem: `${inc.titleAr}: ${inc.summaryAr}`,
        hypothesis: inc.rootCauseHypothesisAr || inc.summaryAr,
        decision: inc.proposedAction.labelAr,
        authorizedAction: inc.proposedAction.toolName,
        executionResult: "SUCCESS",
        verificationResult: inc.verificationResult.note,
        lessonsLearned: `اعتماد وتنفيذ ${inc.proposedAction.toolName} لمعالجة ${inc.titleAr}`,
        confidence: 0.92,
        countryScope: inc.countryScope,
        status: "VERIFIED_EXPERIENCE",
      });
    }
  } catch (err) {
    transitionIncident(
      inc,
      "FAILED",
      err instanceof Error ? err.message : String(err),
      approverActor.userId
    );
  }
  } finally {
    incidentApprovalsInFlight.delete(incidentId);
  }

  saveStore();
  return inc;
}

export function dismissIncident(
  incidentId: string,
  actorUserId: string,
  reason = "Dismissed by authorized manager"
): OperationalIncident | null {
  const store = getStore();
  if (!Array.isArray(store.operationalIncidents)) store.operationalIncidents = [];
  const inc = store.operationalIncidents.find((i) => i.id === incidentId);
  if (!inc) return null;
  if (inc.status === "RESOLVED") {
    throw new Error("لا يمكن رفض حادثة تم التحقق من معالجتها مسبقاً");
  }
  if (inc.status === "DISMISSED") return inc;
  transitionIncident(inc, "DISMISSED", reason, actorUserId);
  saveStore();
  return inc;
}

export function getCentralIntelligenceCustomPromptContext(
  category?: BotCustomPromptCategory,
  queryText?: string
): BotCustomPromptsContextPreview {
  return botMemoryMod.buildActiveCustomPromptsContext({ category, queryText });
}

export function getExecutiveIntelligenceOverview(actor: EventActorContext): {
  awareness: UniversalAwarenessSnapshot;
  incidents: OperationalIncident[];
  customPromptsContext: BotCustomPromptsContextPreview;
} {
  const store = getStore();
  if (!Array.isArray(store.operationalIncidents)) store.operationalIncidents = [];
  const effectiveScope = getActorCountryScope(actor);
  const awareness = buildUniversalAwarenessSnapshot(actor);
  const incidents = store.operationalIncidents
    .filter(
      (inc) =>
        inc.domains.some((d) => isDomainAllowedForActor(d, actor)) &&
        isItemInActorScope(inc.countryScope, inc.responsibleUserId, actor, effectiveScope)
    )
    .slice(0, 80);

  return {
    awareness,
    incidents,
    customPromptsContext: botMemoryMod.buildActiveCustomPromptsContext(),
  };
}

// ---------------------------------------------------------------------------
// Phase 9: Logical Task Role Multi-Step Orchestration (Zero Privilege Escalation)
// ---------------------------------------------------------------------------

export type LogicalAgentRole =
  | "RECRUITMENT_ANALYST"
  | "EMPLOYEE_OPS_ANALYST"
  | "FINANCE_MONITOR"
  | "CUSTOMER_FOLLOWUP"
  | "WHATSAPP_OPS"
  | "SYSTEM_RELIABILITY"
  | "REPORTING_ANALYST";

export async function orchestrateLogicalAgentTask(params: {
  role: LogicalAgentRole;
  titleAr: string;
  correlationId?: string;
  actor: AiAuthActor;
  steps: Array<{
    stepKey: string;
    labelAr: string;
    toolName: string;
    args: Record<string, unknown>;
  }>;
}): Promise<{
  ok: boolean;
  role: LogicalAgentRole;
  correlationId: string;
  completedSteps: number;
  failedStep: string | null;
  outputs: Array<{ stepKey: string; ok: boolean; result: unknown }>;
}> {
  const store = getStore();
  const correlationId = params.correlationId || `orch-${crypto.randomUUID().slice(0, 10)}`;
  if (store.office?.settings?.systemFrozen) {
    throw new Error("النظام في حالة تجميد حالياً — يمنع تنفيذ المهام المنسقة");
  }

  const outputs: Array<{ stepKey: string; ok: boolean; result: unknown }> = [];
  let completedSteps = 0;
  let failedStep: string | null = null;

  for (const step of params.steps) {
    try {
      const out = await Promise.race([
        executeGovernedBotTool(step.toolName, step.args, {
          actor: params.actor,
          threadId: `orch-${params.role}-${correlationId}`,
          messageId: `step-${step.stepKey}`,
          language: "ar",
          richCards: [],
          proposals: [],
          traces: [],
          channel: "API",
          originalRequest: `[${params.role}] ${params.titleAr}`,
          idempotencyKey: `${correlationId}:${step.stepKey}`,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Step timeout (${step.stepKey})`)), 20_000)
        ),
      ]);
      const stepFailed =
        out &&
        typeof out === "object" &&
        ((out as { ok?: unknown }).ok === false || (out as { allowed?: unknown }).allowed === false);
      if (stepFailed) {
        failedStep = step.stepKey;
        outputs.push({ stepKey: step.stepKey, ok: false, result: out });
        break;
      }
      outputs.push({ stepKey: step.stepKey, ok: true, result: out });
      completedSteps += 1;
    } catch (err) {
      failedStep = step.stepKey;
      outputs.push({
        stepKey: step.stepKey,
        ok: false,
        result: { ok: false, error: err instanceof Error ? err.message : String(err) },
      });
      break;
    }
  }

  return {
    ok: failedStep === null,
    role: params.role,
    correlationId,
    completedSteps,
    failedStep,
    outputs,
  };
}
