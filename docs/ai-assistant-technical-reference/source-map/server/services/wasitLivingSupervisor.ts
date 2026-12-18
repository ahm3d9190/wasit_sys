import type { BotWorkerHealthRecord } from "../../src/shared/types.ts";
import { getStore, saveStore } from "../store.ts";
import { processScheduledWhatsAppMessages } from "../whatsapp/whatsappManager.ts";
import { recordBotForensicAudit } from "./wasitBotAudit.ts";
import { runSelfLearningCycle } from "./wasitSelfLearningEngine.ts";
import { processPendingWorkflowQueue } from "./wasitBotWorkflow.ts";
import { evaluateWhatsAppAutomationRules, runWatchdogSweep } from "./watchdogService.ts";
import { escalateOverdueBotTasks, processBotLearningQueue } from "./wasitBotV3Engine.ts";
import { checkAndRunScheduledEodDispatch } from "./executiveReportingService.ts";

export interface SupervisorWorkerSpec {
  workerId: string;
  nameAr: string;
  intervalMs: number;
  timeoutMs: number;
  run: () => Promise<unknown> | unknown;
}

const DEFAULT_HEARTBEAT_MS = 10_000;
const MAX_CONSECUTIVE_FAILURES = 5;

const lastRunAtMs = new Map<string, number>();
let supervisorTimer: ReturnType<typeof setInterval> | null = null;
let supervisorRunning = false;
let supervisorStartedAt: string | null = null;
let learningLastRunMs = 0;

function getWorkerSpecs(): SupervisorWorkerSpec[] {
  return [
    {
      workerId: "watchdog_sweep",
      nameAr: "مراقب المهام والتصعيد (Watchdog)",
      intervalMs: 60_000,
      timeoutMs: 15_000,
      run: () => runWatchdogSweep(false),
    },
    {
      workerId: "whatsapp_scheduled_dispatcher",
      nameAr: "مُرسِل رسائل واتساب المجدولة",
      intervalMs: 15_000,
      timeoutMs: 20_000,
      run: () => processScheduledWhatsAppMessages(),
    },
    {
      workerId: "whatsapp_automation_rules",
      nameAr: "محرك قواعد أتمتة واتساب",
      intervalMs: 30_000,
      timeoutMs: 15_000,
      run: () => evaluateWhatsAppAutomationRules({ dryRun: false }),
    },
    {
      workerId: "workflow_queue_processor",
      nameAr: "معالج طابور تدفقات العمل",
      intervalMs: 10_000,
      timeoutMs: 20_000,
      run: () => processPendingWorkflowQueue(),
    },
    {
      workerId: "self_learning_scheduler",
      nameAr: "محرك التعلم المؤسسي الذاتي",
      intervalMs: 15 * 60_000,
      timeoutMs: 25_000,
      run: () => {
        const now = Date.now();
        if (now - learningLastRunMs < 15 * 60_000) return { skipped: true };
        learningLastRunMs = now;
        return runSelfLearningCycle();
      },
    },
    {
      workerId: "learning_queue_processor",
      nameAr: "معالج طابور التعلّم وتقطير المهارات",
      intervalMs: 20_000,
      timeoutMs: 20_000,
      run: () => processBotLearningQueue(),
    },
    {
      workerId: "task_escalation_monitor",
      nameAr: "مراقب تصعيد مهام الموظفين",
      intervalMs: 30_000,
      timeoutMs: 10_000,
      run: () => escalateOverdueBotTasks(),
    },
    {
      workerId: "eod_report_scheduler",
      nameAr: "مجدول تقارير نهاية اليوم والتقارير الفردية",
      intervalMs: 60_000,
      timeoutMs: 15_000,
      run: () => checkAndRunScheduledEodDispatch(),
    },
  ];
}

function ensureWorkerHealthRecord(
  store: ReturnType<typeof getStore>,
  spec: SupervisorWorkerSpec
): BotWorkerHealthRecord {
  if (!Array.isArray(store.botWorkerHealth)) store.botWorkerHealth = [];
  let rec = store.botWorkerHealth.find((w) => w.workerId === spec.workerId);
  if (!rec) {
    rec = {
      workerId: spec.workerId,
      nameAr: spec.nameAr,
      status: "HEALTHY",
      lastHeartbeatAt: null,
      lastSuccessAt: null,
      lastDurationMs: 0,
      restartCount: 0,
      consecutiveFailures: 0,
      lastError: null,
    };
    store.botWorkerHealth.push(rec);
  }
  return rec;
}

async function runWithTimeout<T>(fn: () => Promise<T> | T, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Worker timeout after ${timeoutMs}ms`)), timeoutMs);
    Promise.resolve(fn())
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

export async function runSupervisorTick(): Promise<void> {
  if (supervisorRunning) return;
  supervisorRunning = true;
  try {
    const store = getStore();
    const specs = getWorkerSpecs();

    if (store.botMaintenanceMode || store.office?.settings?.systemFrozen) {
      for (const spec of specs) {
        const rec = ensureWorkerHealthRecord(store, spec);
        rec.status = "STOPPED";
        rec.lastHeartbeatAt = new Date().toISOString();
      }
      saveStore();
      return;
    }

    const nowMs = Date.now();
    for (const spec of specs) {
      const rec = ensureWorkerHealthRecord(store, spec);
      const lastMs = lastRunAtMs.get(spec.workerId) || 0;
      if (nowMs - lastMs < spec.intervalMs) {
        rec.lastHeartbeatAt = new Date().toISOString();
        continue;
      }

      // Exponential backoff if failing
      if (rec.consecutiveFailures > 0) {
        const backoffMs = Math.min(300_000, 5_000 * Math.pow(2, rec.consecutiveFailures - 1));
        if (nowMs - lastMs < backoffMs) continue;
      }

      lastRunAtMs.set(spec.workerId, nowMs);
      const start = Date.now();
      try {
        await runWithTimeout(spec.run, spec.timeoutMs);
        const wasDegraded = rec.consecutiveFailures > 0;
        rec.status = "HEALTHY";
        rec.lastHeartbeatAt = new Date().toISOString();
        rec.lastSuccessAt = rec.lastHeartbeatAt;
        rec.lastDurationMs = Date.now() - start;
        rec.consecutiveFailures = 0;
        rec.lastError = null;
        if (wasDegraded) {
          recordBotForensicAudit({
            userId: "system-supervisor",
            userRole: "SUPERVISOR",
            technicalIdentity: "wasit-living-supervisor",
            channel: "WATCHDOG",
            toolName: `worker_recovered_${spec.workerId}`,
            riskTier: "TIER_1",
            originalRequest: `استعادة تلقائية للعامل ${spec.nameAr}`,
            proposedActionArgs: { workerId: spec.workerId, restartCount: rec.restartCount },
            securityDecision: { allowed: true, reason: "Automatic supervisor recovery" },
            observedEffect: { result: "SUCCESS", afterState: { status: "HEALTHY" } },
          });
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        rec.consecutiveFailures += 1;
        rec.restartCount += 1;
        rec.lastHeartbeatAt = new Date().toISOString();
        rec.lastDurationMs = Date.now() - start;
        rec.lastError = errMsg;
        rec.status = rec.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES ? "STALLED" : "RECOVERING";

        recordBotForensicAudit({
          userId: "system-supervisor",
          userRole: "SUPERVISOR",
          technicalIdentity: "wasit-living-supervisor",
          channel: "WATCHDOG",
          toolName: `worker_failure_${spec.workerId}`,
          riskTier: "TIER_2",
          originalRequest: `تعثر العامل الخلفي ${spec.nameAr}`,
          proposedActionArgs: {
            workerId: spec.workerId,
            consecutiveFailures: rec.consecutiveFailures,
          },
          securityDecision: { allowed: true, reason: "Supervisor failure detection" },
          observedEffect: { result: "FAILED", failureReason: errMsg },
        });
      }
    }
    saveStore();
  } finally {
    supervisorRunning = false;
  }
}

export function startLivingSupervisor(heartbeatMs = DEFAULT_HEARTBEAT_MS): void {
  if (supervisorTimer) return;
  supervisorStartedAt = new Date().toISOString();
  void runSupervisorTick();
  supervisorTimer = setInterval(() => {
    void runSupervisorTick();
  }, Math.max(5_000, heartbeatMs));
  if (typeof supervisorTimer.unref === "function") {
    supervisorTimer.unref();
  }
}

export function stopLivingSupervisor(): void {
  if (supervisorTimer) {
    clearInterval(supervisorTimer);
    supervisorTimer = null;
  }
}

export function setSupervisorMaintenanceMode(params: {
  enabled: boolean;
  actorUserId: string;
  actorRole: string;
}): { maintenanceMode: boolean } {
  const store = getStore();
  store.botMaintenanceMode = params.enabled;
  saveStore();
  recordBotForensicAudit({
    userId: params.actorUserId,
    userRole: params.actorRole,
    technicalIdentity: "wasit-living-supervisor",
    channel: "API",
    toolName: params.enabled ? "supervisor_pause_maintenance" : "supervisor_resume_operations",
    riskTier: "TIER_3",
    originalRequest: params.enabled ? "إيقاف صيانة للعوامل الخلفية" : "استئناف تشغيل العوامل الخلفية",
    proposedActionArgs: { enabled: params.enabled },
    securityDecision: { allowed: true, reason: "Owner governance verified", approvalIdentity: params.actorUserId },
    observedEffect: { result: "SUCCESS", afterState: { botMaintenanceMode: params.enabled } },
  });
  return { maintenanceMode: params.enabled };
}

export function getSupervisorHealthSnapshot() {
  const store = getStore();
  const specs = getWorkerSpecs();
  const workers = specs.map((spec) => ensureWorkerHealthRecord(store, spec));
  const pendingJobs = (store.botWorkflowExecutions || []).filter(
    (w) => w.status === "QUEUED" || w.status === "RUNNING" || w.status === "PENDING_APPROVAL"
  ).length;
  const failedJobs = (store.botWorkflowExecutions || []).filter(
    (w) => w.status === "FAILED" || w.status === "DEAD_LETTER"
  ).length;
  return {
    active: Boolean(supervisorTimer),
    startedAt: supervisorStartedAt,
    heartbeatIntervalMs: DEFAULT_HEARTBEAT_MS,
    maintenanceMode: Boolean(store.botMaintenanceMode),
    systemFrozen: Boolean(store.office?.settings?.systemFrozen),
    operatingMode: store.botOperatingMode || "DIRECT_COMMAND",
    pendingJobs,
    failedJobs,
    workers,
  };
}

