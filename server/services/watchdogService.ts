import crypto from "crypto";
import fs from "fs";
import path from "path";
import { getStore, saveStore } from "../store.ts";
import { getFinanceOwnerAndManagerIds } from "../helpers/rbacHelpers.ts";
import { recordBotForensicAudit } from "./wasitBotAudit.ts";
import { isPhoneOptedOut } from "../whatsapp/whatsappReliability.ts";
import { emitDomainEvent } from "./wasitEventEngine.ts";

const WATCHDOG_STATE_FILE = path.resolve(process.cwd(), "storage", "watchdog_state.json");
const SWEEP_MIN_INTERVAL_MS = 5 * 60 * 1000;
const ESCALATION_COOLDOWN_MS = 4 * 60 * 60 * 1000;

export type EscalationLevel = 1 | 2 | 3 | 4;

export interface WatchdogFinding {
  key: string;
  category:
    | "OVERDUE_INVOICE"
    | "UNANSWERED_WHATSAPP"
    | "WHATSAPP_DISCONNECTED"
    | "UNMATCHED_REQUEST"
    | "DELAYED_INTERVIEW"
    | "STALLED_PROCEDURE";
  titleAr: string;
  detailsAr: string;
  ownerUserId?: string | null;
  escalationLevel: EscalationLevel;
  overdueHours: number;
  linkedSection: string;
  entityCode?: string;
}

interface WatchdogPersistedState {
  lastSweepAtMs: number;
  notifiedKeys: Record<string, { level: EscalationLevel; lastNotifiedMs: number }>;
}

function readWatchdogState(): WatchdogPersistedState {
  try {
    if (!fs.existsSync(WATCHDOG_STATE_FILE)) {
      return { lastSweepAtMs: 0, notifiedKeys: {} };
    }
    const parsed = JSON.parse(fs.readFileSync(WATCHDOG_STATE_FILE, "utf8"));
    return {
      lastSweepAtMs: Number(parsed?.lastSweepAtMs || 0),
      notifiedKeys: parsed?.notifiedKeys && typeof parsed.notifiedKeys === "object" ? parsed.notifiedKeys : {},
    };
  } catch {
    return { lastSweepAtMs: 0, notifiedKeys: {} };
  }
}

function writeWatchdogState(state: WatchdogPersistedState): void {
  try {
    fs.mkdirSync(path.dirname(WATCHDOG_STATE_FILE), { recursive: true });
    fs.writeFileSync(WATCHDOG_STATE_FILE, JSON.stringify(state, null, 2), "utf8");
  } catch {
    // non-fatal
  }
}

function computeEscalationLevel(overdueHours: number): EscalationLevel {
  if (overdueHours >= 72) return 4;
  if (overdueHours >= 24) return 3;
  if (overdueHours >= 6) return 2;
  return 1;
}

export function scanWatchdogFindings(nowMs = Date.now()): WatchdogFinding[] {
  const store = getStore();
  const findings: WatchdogFinding[] = [];

  for (const inv of store.invoices || []) {
    if (inv.status === "PAID" || inv.status === "VOIDED" || inv.status === "REFUNDED") continue;
    const dueMs = inv.dueDate ? new Date(inv.dueDate).getTime() : NaN;
    if (Number.isFinite(dueMs) && dueMs < nowMs) {
      const overdueHours = Math.max(1, Math.round((nowMs - dueMs) / 3_600_000));
      const custName = store.customers.find((c) => c.id === inv.customerId)?.fullName || inv.customerId;
      findings.push({
        key: `inv:${inv.id}`,
        category: "OVERDUE_INVOICE",
        titleAr: `فاتورة متأخرة السداد: ${inv.code}`,
        detailsAr: `العميل: ${custName} — متأخرة منذ ${overdueHours} ساعة`,
        ownerUserId: inv.createdByUserId || null,
        escalationLevel: computeEscalationLevel(overdueHours),
        overdueHours,
        linkedSection: "finance",
        entityCode: inv.code,
      });
    }
  }

  for (const chat of store.whatsappChats || []) {
    if ((chat.unreadCount || 0) > 0 && chat.lastMessageAt) {
      const msgMs = new Date(chat.lastMessageAt).getTime();
      if (Number.isFinite(msgMs) && nowMs - msgMs > 4 * 3_600_000) {
        const overdueHours = Math.round((nowMs - msgMs) / 3_600_000);
        findings.push({
          key: `wa-unread:${chat.id}`,
          category: "UNANSWERED_WHATSAPP",
          titleAr: `محادثة واتساب بدون رد: ${chat.displayName || chat.phone}`,
          detailsAr: `${chat.unreadCount} رسائل غير مقروءة منذ ${overdueHours} ساعة`,
          escalationLevel: computeEscalationLevel(overdueHours),
          overdueHours,
          linkedSection: "interviews",
          entityCode: chat.entityCode || undefined,
        });
      }
    }
  }

  for (const acc of store.whatsappAccounts || []) {
    if (acc.status === "DISCONNECTED" && acc.lastConnectedAt) {
      findings.push({
        key: `wa-disc:${acc.id}`,
        category: "WHATSAPP_DISCONNECTED",
        titleAr: `حساب واتساب غير متصل: ${acc.label}`,
        detailsAr: `الحساب (${acc.department || "العام"}) منقطع عن الاتصال ويحتاج إعادة ربط.`,
        escalationLevel: 4,
        overdueHours: 1,
        linkedSection: "interviews",
      });
    }
  }

  for (const req of store.requests || []) {
    const fulfilledQty = (req.lineItems || []).reduce((s, li) => s + (li.quantities?.aaq || 0), 0);
    if (req.status === "OPEN" && fulfilledQty === 0 && req.createdAt) {
      const createdMs = new Date(req.createdAt).getTime();
      if (Number.isFinite(createdMs) && nowMs - createdMs > 48 * 3_600_000) {
        const overdueHours = Math.round((nowMs - createdMs) / 3_600_000);
        const custName = store.customers.find((c) => c.id === req.customerId)?.fullName || req.customerId;
        findings.push({
          key: `req-unmatched:${req.id}`,
          category: "UNMATCHED_REQUEST",
          titleAr: `طلب استقدام مفتوح دون ترشيح: ${req.code}`,
          detailsAr: `العميل: ${custName} — مفتوح منذ ${overdueHours} ساعة`,
          ownerUserId: req.assignedUserId || null,
          escalationLevel: computeEscalationLevel(overdueHours),
          overdueHours,
          linkedSection: "requests",
          entityCode: req.code,
        });
      }
    }
  }

  for (const iv of store.interviews || []) {
    const latestAttempt = iv.attempts?.[iv.attempts.length - 1];
    if (latestAttempt && !latestAttempt.startedAt && latestAttempt.scheduledAt) {
      const schedMs = new Date(latestAttempt.scheduledAt).getTime();
      if (Number.isFinite(schedMs) && schedMs < nowMs - 2 * 3_600_000) {
        const overdueHours = Math.round((nowMs - schedMs) / 3_600_000);
        findings.push({
          key: `iv-delayed:${iv.id}`,
          category: "DELAYED_INTERVIEW",
          titleAr: `مقابلة متأخرة عن موعدها: ${iv.id.slice(0, 8)}`,
          detailsAr: `تجاوزت موعدها المحدد بـ ${overdueHours} ساعة دون تحديث النتيجة.`,
          ownerUserId: iv.coordinatorUserId || null,
          escalationLevel: computeEscalationLevel(overdueHours),
          overdueHours,
          linkedSection: "interviews",
        });
      }
    }
  }

  return findings;
}

export function runWatchdogSweep(force = false): {
  executed: boolean;
  findingsCount: number;
  escalatedCount: number;
  findings: WatchdogFinding[];
} {
  const nowMs = Date.now();
  const state = readWatchdogState();

  if (!force && nowMs - state.lastSweepAtMs < SWEEP_MIN_INTERVAL_MS) {
    return { executed: false, findingsCount: 0, escalatedCount: 0, findings: [] };
  }

  // Quiet hours guard (00:00 - 06:00) unless forced
  const hour = new Date(nowMs).getHours();
  if (!force && hour >= 0 && hour < 6) {
    return { executed: false, findingsCount: 0, escalatedCount: 0, findings: [] };
  }

  state.lastSweepAtMs = nowMs;
  const findings = scanWatchdogFindings(nowMs);
  const store = getStore();
  const mgmtIds = getFinanceOwnerAndManagerIds(store);
  let escalatedCount = 0;

  for (const f of findings) {
    const prev = state.notifiedKeys[f.key];
    const cooledDown = !prev || nowMs - prev.lastNotifiedMs >= ESCALATION_COOLDOWN_MS || f.escalationLevel > prev.level;
    if (!cooledDown) continue;

    const recipients =
      f.escalationLevel >= 4 || !f.ownerUserId
        ? mgmtIds
        : Array.from(new Set([f.ownerUserId, ...mgmtIds.slice(0, 1)]));

    for (const userId of recipients.slice(0, 4)) {
      store.notifications.unshift({
        id: crypto.randomUUID(),
        userId,
        titleAr: `[مراقب وسيط L${f.escalationLevel}] ${f.titleAr}`,
        titleEn: `[Watchdog L${f.escalationLevel}] ${f.category}`,
        bodyAr: f.detailsAr,
        bodyEn: f.detailsAr,
        priority: f.escalationLevel >= 3 ? "HIGH" : "MEDIUM",
        category: `WATCHDOG_${f.category}`,
        linkedSection: f.linkedSection,
        isRead: false,
        isSystemSmartAlert: true,
        sourceKey: f.key,
        actionTarget: f.entityCode
          ? { section: f.linkedSection, highlight: f.entityCode }
          : { section: f.linkedSection },
        createdAt: new Date(nowMs).toISOString(),
      });
    }

    state.notifiedKeys[f.key] = { level: f.escalationLevel, lastNotifiedMs: nowMs };
    escalatedCount += 1;
  }

  if (escalatedCount > 0) {
    saveStore();
    recordBotForensicAudit({
      userId: "system-watchdog",
      userRole: "SYSTEM",
      technicalIdentity: "wasit-watchdog-24x7",
      channel: "WATCHDOG",
      toolName: "watchdog_sweep",
      riskTier: "TIER_1",
      originalRequest: "Automated 24/7 operational watchdog sweep",
      proposedActionArgs: { force, findingsCount: findings.length },
      securityDecision: { allowed: true, reason: "System watchdog policy" },
      observedEffect: {
        result: "SUCCESS",
        afterState: { escalatedCount, findingsCount: findings.length },
      },
    });
  }

  writeWatchdogState(state);
  return { executed: true, findingsCount: findings.length, escalatedCount, findings };
}

export interface EmployeeDisciplineMetric {
  userId: string;
  fullName: string;
  assignedRequests: number;
  fulfilledRequests: number;
  overdueRequests: number;
  slaScore: number;
  workloadStatus: "OVERLOADED" | "BALANCED" | "SPARE_CAPACITY";
}

export function computeEmployeeAccountabilityMetrics(): {
  employees: EmployeeDisciplineMetric[];
  reassignmentSuggestions: Array<{
    fromUserId: string;
    fromName: string;
    toUserId: string;
    toName: string;
    reasonAr: string;
  }>;
} {
  const store = getStore();
  const nowMs = Date.now();
  const activeUsers = (store.users || []).filter((u) => u.status === "ACTIVE");

  const metrics: EmployeeDisciplineMetric[] = activeUsers.map((u) => {
    const reqs = (store.requests || []).filter((r) => r.assignedUserId === u.id);
    const fulfilled = reqs.filter((r) => r.status === "COMPLETED").length;
    const overdue = reqs.filter((r) => {
      if (r.status !== "OPEN") return false;
      const fulfilledQty = (r.lineItems || []).reduce((s, li) => s + (li.quantities?.aaq || 0), 0);
      const ageH = r.createdAt ? (nowMs - new Date(r.createdAt).getTime()) / 3_600_000 : 0;
      return ageH > 48 && fulfilledQty === 0;
    }).length;
    const openCount = reqs.filter((r) => r.status === "OPEN" || r.status === "IN_PROGRESS").length;
    const slaScore = Math.max(0, Math.min(100, 100 - overdue * 12 + Math.min(10, fulfilled * 2)));
    const workloadStatus: EmployeeDisciplineMetric["workloadStatus"] =
      openCount >= 12 ? "OVERLOADED" : openCount <= 2 ? "SPARE_CAPACITY" : "BALANCED";

    return {
      userId: u.id,
      fullName: u.fullName,
      assignedRequests: reqs.length,
      fulfilledRequests: fulfilled,
      overdueRequests: overdue,
      slaScore,
      workloadStatus,
    };
  });

  const overloaded = metrics.filter((m) => m.workloadStatus === "OVERLOADED");
  const spare = metrics.filter((m) => m.workloadStatus === "SPARE_CAPACITY");
  const suggestions = overloaded.flatMap((src, idx) => {
    const target = spare[idx % Math.max(1, spare.length)];
    if (!target) return [];
    return [
      {
        fromUserId: src.userId,
        fromName: src.fullName,
        toUserId: target.userId,
        toName: target.fullName,
        reasonAr: `تخفيف الضغط عن ${src.fullName} (${src.assignedRequests} طلبات، ${src.overdueRequests} متأخرة) وتحويل الفائض إلى ${target.fullName}.`,
      },
    ];
  });

  return { employees: metrics, reassignmentSuggestions: suggestions };
}

let watchdogIntervalHandle: ReturnType<typeof setInterval> | null = null;
let watchdogManagedBySupervisor = false;

export function setWatchdogManagedBySupervisor(managed: boolean): void {
  watchdogManagedBySupervisor = managed;
  if (managed) {
    stopWatchdogScheduler();
  }
}

export function isWatchdogSchedulerRunning(): boolean {
  return watchdogIntervalHandle !== null;
}

export function startWatchdogScheduler(): void {
  // wasitLivingSupervisor owns watchdog_sweep & whatsapp_automation_rules when active.
  if (watchdogManagedBySupervisor || watchdogIntervalHandle) return;
  watchdogIntervalHandle = setInterval(() => {
    try {
      runWatchdogSweep(false);
      evaluateWhatsAppAutomationRules({ dryRun: false });
      // Scheduled WhatsApp dispatch is owned exclusively by wasitLivingSupervisor (whatsapp_scheduled_dispatcher)
    } catch (err) {
      console.error("[WASIT Watchdog] Sweep error:", err);
    }
  }, SWEEP_MIN_INTERVAL_MS);
  if (typeof watchdogIntervalHandle.unref === "function") {
    watchdogIntervalHandle.unref();
  }
}

export function stopWatchdogScheduler(): void {
  if (watchdogIntervalHandle) {
    clearInterval(watchdogIntervalHandle);
    watchdogIntervalHandle = null;
  }
}

// ── WhatsApp Ops Event-Driven Automation Evaluator ────────────────────────────

const AUTOMATION_DEDUP_FILE = path.resolve(process.cwd(), "storage", "whatsapp_automation_dedup.json");

export interface AutomationExecutionLogEntry {
  id: string;
  ruleId: string;
  ruleNameAr: string;
  triggerEvent: string;
  entityType: "client" | "candidate" | "request" | "chat";
  entityId: string;
  entityLabel: string;
  phone: string | null;
  dedupKey: string;
  status: "DRY_RUN" | "QUEUED" | "SKIPPED_OPT_OUT" | "SKIPPED_DEDUP" | "SKIPPED_NO_PHONE";
  previewText: string;
  evaluatedAt: string;
}

function loadAutomationDedup(): Record<string, string> {
  try {
    if (!fs.existsSync(AUTOMATION_DEDUP_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(AUTOMATION_DEDUP_FILE, "utf8"));
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveAutomationDedup(map: Record<string, string>): void {
  try {
    fs.mkdirSync(path.dirname(AUTOMATION_DEDUP_FILE), { recursive: true });
    fs.writeFileSync(AUTOMATION_DEDUP_FILE, JSON.stringify(map, null, 2), "utf8");
  } catch {
    // ignore
  }
}

export function evaluateWhatsAppAutomationRules(params?: {
  dryRun?: boolean;
  actorId?: string;
  actorRole?: string;
}): {
  skippedFrozen: boolean;
  matched: number;
  executed: number;
  entries: AutomationExecutionLogEntry[];
} {
  const store = getStore();
  const dryRun = Boolean(params?.dryRun);
  if (!dryRun && store.office?.settings?.systemFrozen) {
    return { skippedFrozen: true, matched: 0, executed: 0, entries: [] };
  }

  const rules = (store.whatsappAutomationRules || []).filter((r) => r.isEnabled);
  const dedup = loadAutomationDedup();
  const now = new Date();
  const nowMs = now.getTime();
  const dateBucket = now.toISOString().slice(0, 10);
  const entries: AutomationExecutionLogEntry[] = [];
  let executed = 0;

  const customers = store.customers || [];
  const candidates = store.candidates || [];
  const templates = store.whatsappTemplates || [];

  const pushMatch = (
    rule: NonNullable<typeof store.whatsappAutomationRules>[number],
    entityType: AutomationExecutionLogEntry["entityType"],
    entityId: string,
    entityLabel: string,
    phone: string | null,
    vars: Record<string, string>
  ) => {
    const dedupKey = `${rule.id}:${entityId}:${dateBucket}`;
    if (!dryRun && dedup[dedupKey]) {
      entries.push({
        id: `auto-${crypto.randomUUID().slice(0, 8)}`,
        ruleId: rule.id,
        ruleNameAr: rule.nameAr,
        triggerEvent: rule.triggerEvent,
        entityType,
        entityId,
        entityLabel,
        phone,
        dedupKey,
        status: "SKIPPED_DEDUP",
        previewText: "",
        evaluatedAt: now.toISOString(),
      });
      return;
    }

    const tmpl = rule.templateId ? templates.find((t) => t.id === rule.templateId) : null;
    let text = (rule.customBody || tmpl?.body || rule.nameAr).trim();
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, v);
    }

    let status: AutomationExecutionLogEntry["status"] = dryRun ? "DRY_RUN" : "QUEUED";
    if (!phone) {
      status = "SKIPPED_NO_PHONE";
    } else if (isPhoneOptedOut(phone)) {
      status = "SKIPPED_OPT_OUT";
    } else if (!dryRun) {
      dedup[dedupKey] = now.toISOString();
      executed++;
      // Create follow-up task in WhatsApp Ops (never alters financial balances)
      if (!Array.isArray(store.whatsappFollowupTasks)) {
        store.whatsappFollowupTasks = [];
      }
      const autoTaskId = `task-auto-${crypto.randomUUID().slice(0, 8)}`;
      store.whatsappFollowupTasks.unshift({
        id: autoTaskId,
        chatId: null,
        linkedEntityType: entityType === "candidate" ? "candidate" : "client",
        linkedEntityId: entityId,
        linkedEntityCode: entityLabel,
        title: `[أتمتة] ${rule.nameAr} — ${entityLabel}`,
        notes: text,
        priority: rule.triggerEvent.includes("30D") || rule.triggerEvent.includes("1H") ? "HIGH" : "NORMAL",
        status: "PENDING",
        assignedUserId: rule.createdByUserId || null,
        dueAt: now.toISOString(),
        completedAt: null,
        createdByUserId: params?.actorId || "automation-engine",
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      });
      emitDomainEvent({
        eventType: "AUTOMATION_FOLLOWUP_TASK_CREATED",
        domain: entityType === "candidate" ? "candidates" : "customers",
        entityType: "WhatsAppFollowupTask",
        entityId: autoTaskId,
        actorUserId: params?.actorId || "automation-engine",
        dedupKey: `auto-task:${dedupKey}`,
        payload: { ruleId: rule.id, triggerEvent: rule.triggerEvent, linkedEntityId: entityId },
      });
    }

    entries.push({
      id: `auto-${crypto.randomUUID().slice(0, 8)}`,
      ruleId: rule.id,
      ruleNameAr: rule.nameAr,
      triggerEvent: rule.triggerEvent,
      entityType,
      entityId,
      entityLabel,
      phone,
      dedupKey,
      status,
      previewText: text,
      evaluatedAt: now.toISOString(),
    });
  };

  for (const rule of rules) {
    switch (rule.triggerEvent) {
      case "INTERVIEW_UPCOMING_24H":
      case "INTERVIEW_UPCOMING_1H": {
        const horizonHours = rule.triggerEvent === "INTERVIEW_UPCOMING_1H" ? 1.5 : 24;
        for (const iv of store.interviews || []) {
          const latest = iv.attempts?.[iv.attempts.length - 1];
          if (!latest?.scheduledAt) continue;
          const diffH = (new Date(latest.scheduledAt).getTime() - nowMs) / 3_600_000;
          if (diffH > 0 && diffH <= horizonHours) {
            const cand = candidates.find((c) => c.id === iv.candidateId);
            const cust = customers.find((c) => c.id === iv.customerId);
            pushMatch(
              rule,
              "candidate",
              iv.candidateId,
              cand?.fullName || iv.candidateId,
              cust?.phone || null,
              {
                candidate_name: cand?.fullName || "المرشح",
                customer_name: cust ? cust.companyName || cust.fullName : "العميل",
                interview_date: latest.scheduledAt.slice(0, 10),
                interview_time: latest.scheduledAt.slice(11, 16),
              }
            );
          }
        }
        break;
      }
      case "DEBT_OVERDUE_7D":
      case "DEBT_OVERDUE_30D": {
        const minDays = rule.triggerEvent === "DEBT_OVERDUE_30D" ? 30 : 7;
        for (const inv of store.invoices || []) {
          const remaining = Math.max(0, inv.totalAmountSar - (inv.paidAmountSar || 0));
          if (remaining <= 0 || inv.status === "VOIDED" || inv.status === "REFUNDED") continue;
          const overdueDays = inv.dueDate ? (nowMs - new Date(inv.dueDate).getTime()) / 86_400_000 : 0;
          if (overdueDays >= minDays) {
            const cust = customers.find((c) => c.id === inv.customerId);
            pushMatch(
              rule,
              "client",
              inv.customerId,
              `${inv.code} — ${cust ? cust.companyName || cust.fullName : "عميل"}`,
              cust?.phone || null,
              {
                customer_name: cust ? cust.companyName || cust.fullName : "العميل",
                invoice_number: inv.code,
                outstanding_balance: `${remaining} SAR`,
                payment_due_date: inv.dueDate || "",
              }
            );
          }
        }
        break;
      }
      case "PROMISE_TO_PAY_DUE": {
        for (const p of store.whatsappPaymentPromises || []) {
          if (p.status !== "PENDING") continue;
          if (new Date(p.promisedDate).getTime() <= nowMs + 86_400_000) {
            const cust = customers.find((c) => c.id === p.customerId);
            pushMatch(
              rule,
              "client",
              p.customerId || p.id,
              cust ? cust.companyName || cust.fullName : p.customerId || p.id,
              cust?.phone || null,
              {
                customer_name: cust ? cust.companyName || cust.fullName : "العميل",
                outstanding_balance: `${p.promisedAmount} SAR`,
                payment_due_date: p.promisedDate.slice(0, 10),
              }
            );
          }
        }
        break;
      }
      case "UNANSWERED_48H": {
        for (const ch of store.whatsappChats || []) {
          if (!ch.unreadCount || ch.unreadCount <= 0) continue;
          const ageH = ch.lastMessageAt ? (nowMs - new Date(ch.lastMessageAt).getTime()) / 3_600_000 : 0;
          if (ageH >= 48) {
            pushMatch(rule, "chat", ch.id, ch.displayName || ch.phone, ch.phone, {
              customer_name: ch.displayName || ch.phone,
            });
          }
        }
        break;
      }
      case "INCOMPLETE_REQUEST_7D": {
        for (const req of store.requests || []) {
          if (req.status === "COMPLETED" || req.status === "CANCELLED") continue;
          const ageD = req.createdAt ? (nowMs - new Date(req.createdAt).getTime()) / 86_400_000 : 0;
          if (ageD >= 7) {
            const cust = customers.find((c) => c.id === req.customerId);
            pushMatch(
              rule,
              "request",
              req.id,
              `${req.code} — ${cust ? cust.companyName || cust.fullName : "عميل"}`,
              cust?.phone || null,
              {
                customer_name: cust ? cust.companyName || cust.fullName : "العميل",
                request_number: req.code,
              }
            );
          }
        }
        break;
      }
    }
  }

  if (!dryRun && executed > 0) {
    saveAutomationDedup(dedup);
    saveStore();
  }

  recordBotForensicAudit({
    userId: params?.actorId || "automation-engine",
    userRole: params?.actorRole || "SYSTEM",
    technicalIdentity: "watchdog-whatsapp-automation",
    channel: "WATCHDOG",
    toolName: "evaluateWhatsAppAutomationRules",
    targetEntityType: "whatsapp_automation",
    riskTier: dryRun ? "TIER_1" : "TIER_2",
    originalRequest: dryRun ? "معاينة تجريبية لقواعد الأتمتة" : `تقييم وتشغيل قواعد الأتمتة (${executed} إجراء)`,
    proposedActionArgs: { dryRun },
    securityDecision: { allowed: true, reason: "Watchdog policy" },
    observedEffect: { result: "SUCCESS", afterState: { matched: entries.length, executed } },
  });

  return { skippedFrozen: false, matched: entries.length, executed, entries };
}
