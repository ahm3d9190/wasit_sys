import crypto from "crypto";
import { appendAuditLog, getStore, saveStore } from "../store.ts";
import { computeEmployeeAccountabilityMetrics, scanWatchdogFindings } from "./watchdogService.ts";
import { queryBotForensicAudit } from "./wasitBotAudit.ts";
import { toLatinDigits } from "../../src/shared/latinDigits.ts";
import { emitDomainEvent } from "./wasitEventEngine.ts";

export interface ExecutiveInsight {
  id: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
  titleAr: string;
  evidenceAr: string;
  supportingCodes: string[];
  suggestedActionAr: string;
  linkedSection: string;
  confidence: "VERIFIED_FACT" | "ESTIMATE";
}

export interface DailyExecutiveDigest {
  generatedAt: string;
  period: { from: string; to: string };
  finance: {
    totalInvoicedSar: number;
    totalCollectedSar: number;
    outstandingReceivablesSar: number;
    overdueInvoicesCount: number;
    totalExpensesSar: number;
    estimatedNetCashflowSar: number;
    cashflowLabel: "ESTIMATE";
  };
  recruitment: {
    openRequestsCount: number;
    availableCandidatesCount: number;
    totalInterviewsCount: number;
    activeProceduresCount: number;
  };
  whatsapp: {
    totalThreads: number;
    unreadThreadsCount: number;
    connectedAccountsCount: number;
    totalAccountsCount: number;
  };
  bot: {
    recentForensicActionsCount: number;
    failedActionsCount: number;
  };
  watchdogSummary: {
    totalFindings: number;
    criticalL4Count: number;
  };
  employeeAccountability: ReturnType<typeof computeEmployeeAccountabilityMetrics>;
  insights: ExecutiveInsight[];
}

export function generateDailyExecutiveDigest(params?: {
  from?: string;
  to?: string;
}): DailyExecutiveDigest {
  const store = getStore();
  const now = new Date();
  const toIso = params?.to || now.toISOString();
  const fromIso =
    params?.from || new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();

  const validInvoices = (store.invoices || []).filter(
    (inv) => inv.status !== "VOIDED" && inv.status !== "REFUNDED"
  );
  const totalInvoicedSar = validInvoices.reduce((s, inv) => s + Number(inv.totalAmountSar || 0), 0);
  const totalCollectedSar = (store.payments || []).reduce((s, p) => s + Number(p.amountSar || 0), 0);
  const totalExpensesSar = (store.expenses || []).reduce((s, e) => s + Number(e.amountSar || 0), 0);
  const outstandingReceivablesSar = Math.max(0, totalInvoicedSar - totalCollectedSar);

  const nowMs = now.getTime();
  const overdueInvoices = validInvoices.filter((inv) => {
    if (inv.status === "PAID") return false;
    const dueMs = inv.dueDate ? new Date(inv.dueDate).getTime() : NaN;
    return Number.isFinite(dueMs) && dueMs < nowMs;
  });

  const openRequests = (store.requests || []).filter(
    (r) => r.status === "OPEN" || r.status === "IN_PROGRESS"
  );
  const availableCandidates = (store.candidates || []).filter(
    (c) => c.status === "AVAILABLE_FOR_MATCHING"
  );
  const activeProcedures = (store.procedures || []).filter(
    (p) => p.stage !== "HANDED_OVER" && p.stage !== "CANCELLED" && p.stage !== "FILE_CANCELLED"
  );

  const unreadChats = (store.whatsappChats || []).filter((c) => (c.unreadCount || 0) > 0);
  const connectedAccs = (store.whatsappAccounts || []).filter((a) => a.status === "CONNECTED");
  const findings = scanWatchdogFindings(nowMs);
  const forensic = queryBotForensicAudit({ limit: 200 });
  const accountability = computeEmployeeAccountabilityMetrics();

  const insights: ExecutiveInsight[] = [];

  if (overdueInvoices.length > 0) {
    insights.push({
      id: "insight-overdue-invoices",
      severity: "CRITICAL",
      titleAr: `${overdueInvoices.length} فواتير متأخرة السداد`,
      evidenceAr: `تجاوزت تاريخ الاستحقاق بإجمالي مستحقات قائمة قدره ${outstandingReceivablesSar.toLocaleString("en-US")} ر.س.`,
      supportingCodes: overdueInvoices.slice(0, 6).map((i) => i.code),
      suggestedActionAr: "مراجعة الفواتير المتأخرة وإرسال تذكير سداد رسمي للعملاء.",
      linkedSection: "finance",
      confidence: "VERIFIED_FACT",
    });
  }

  if (unreadChats.length > 0) {
    insights.push({
      id: "insight-unread-whatsapp",
      severity: unreadChats.length >= 5 ? "WARNING" : "INFO",
      titleAr: `${unreadChats.length} محادثات واتساب بانتظار الرد`,
      evidenceAr: "توجد محادثات عملاء أو مرشحين غير مقروءة في محطة واتساب.",
      supportingCodes: unreadChats.slice(0, 5).map((c) => c.entityCode || c.phone),
      suggestedActionAr: "فتح محطة واتساب والرد على المحادثات المعلقة.",
      linkedSection: "interviews",
      confidence: "VERIFIED_FACT",
    });
  }

  const expiringQuotes = (store.quotes || []).filter((q) => {
    if (q.status !== "SENT" && q.status !== "DRAFT") return false;
    const validMs = q.validUntil ? new Date(q.validUntil).getTime() : NaN;
    return Number.isFinite(validMs) && validMs > nowMs && validMs - nowMs <= 48 * 3_600_000;
  });
  if (expiringQuotes.length > 0) {
    insights.push({
      id: "insight-expiring-quotes",
      severity: "WARNING",
      titleAr: `${expiringQuotes.length} عروض أسعار تنتهي خلال 48 ساعة`,
      evidenceAr: "عروض أسعار نشطة قاربت صلاحيتها على الانتهاء دون اعتماد نهائي.",
      supportingCodes: expiringQuotes.slice(0, 5).map((q) => q.code),
      suggestedActionAr: "متابعة العملاء لتحويل العروض إلى فواتير قبل انتهاء الصلاحية.",
      linkedSection: "finance",
      confidence: "VERIFIED_FACT",
    });
  }

  return {
    generatedAt: now.toISOString(),
    period: { from: fromIso, to: toIso },
    finance: {
      totalInvoicedSar,
      totalCollectedSar,
      outstandingReceivablesSar,
      overdueInvoicesCount: overdueInvoices.length,
      totalExpensesSar,
      estimatedNetCashflowSar: totalCollectedSar - totalExpensesSar,
      cashflowLabel: "ESTIMATE",
    },
    recruitment: {
      openRequestsCount: openRequests.length,
      availableCandidatesCount: availableCandidates.length,
      totalInterviewsCount: (store.interviews || []).length,
      activeProceduresCount: activeProcedures.length,
    },
    whatsapp: {
      totalThreads: (store.whatsappChats || []).length,
      unreadThreadsCount: unreadChats.length,
      connectedAccountsCount: connectedAccs.length,
      totalAccountsCount: (store.whatsappAccounts || []).length,
    },
    bot: {
      recentForensicActionsCount: forensic.length,
      failedActionsCount: forensic.filter((f) => f.observedEffect.result === "FAILED").length,
    },
    watchdogSummary: {
      totalFindings: findings.length,
      criticalL4Count: findings.filter((f) => f.escalationLevel === 4).length,
    },
    employeeAccountability: accountability,
    insights,
  };
}

export interface EmployeeDailyIndividualReport {
  userId: string;
  fullName: string;
  dateYmd: string;
  actionsToday: number;
  completedTasksToday: number;
  pendingTasksCount: number;
  overdueTasksCount: number;
  interviewsHandledToday: number;
  offersToday: number;
  summaryTextAr: string;
}

/**
 * Generates an employee-isolated End-of-Day performance & task report.
 * Strictly scopes all queries to `userId` — never leaks other employees' metrics or company-wide financials.
 */
export function generateEmployeeDailyIndividualReport(
  userId: string,
  params?: { dateYmd?: string }
): EmployeeDailyIndividualReport | null {
  const store = getStore();
  const user = (store.users || []).find((u) => u.id === userId && !u.deletedAt);
  if (!user) return null;

  const now = new Date();
  const dateYmd =
    params?.dateYmd ||
    toLatinDigits(
      `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
    );
  const dayStartMs = new Date(`${dateYmd}T00:00:00`).getTime();
  const dayEndMs = dayStartMs + 24 * 3_600_000;
  const inDay = (iso?: string | null): boolean => {
    if (!iso) return false;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) && ms >= dayStartMs && ms < dayEndMs;
  };

  const myAuditToday = (store.auditLogs || []).filter(
    (a) => a.actorUserId === userId && inDay(a.createdAt)
  );
  const myTasks = (store.whatsappFollowupTasks || []).filter(
    (t) => t.assignedUserId === userId || (!t.assignedUserId && t.createdByUserId === userId)
  );
  const completedTasksToday = myTasks.filter(
    (t) => t.status === "COMPLETED" && inDay(t.completedAt || t.updatedAt)
  ).length;
  const pendingTasks = myTasks.filter((t) => t.status === "PENDING" || t.status === "IN_PROGRESS" || t.status === "OVERDUE");
  const overdueTasksCount = pendingTasks.filter((t) => {
    const dueMs = t.dueAt ? Date.parse(t.dueAt) : NaN;
    return Number.isFinite(dueMs) && dueMs < now.getTime();
  }).length;

  const offersToday = (store.offers || []).filter(
    (o) => o.offeredByUserId === userId && inDay(o.createdAt)
  ).length;

  let interviewsHandledToday = 0;
  for (const intv of store.interviews || []) {
    for (const att of intv.attempts || []) {
      const actor = att.recordedByUserId || intv.coordinatorUserId;
      if (actor === userId && inDay(att.createdAt)) {
        interviewsHandledToday += 1;
      }
    }
  }

  const actionsToday = myAuditToday.length;
  const summaryTextAr = toLatinDigits(
    `ملخص يومك (${dateYmd}) — ${user.fullName}: أنجزت ${completedTasksToday} مهمة، سجلت ${actionsToday} إجراء، وقدمت ${offersToday} عرض/ترشيح و${interviewsHandledToday} مقابلة. المتبقي قيد المتابعة: ${pendingTasks.length} مهمة (منها ${overdueTasksCount} متأخرة).`
  );

  return {
    userId: user.id,
    fullName: user.fullName,
    dateYmd,
    actionsToday,
    completedTasksToday,
    pendingTasksCount: pendingTasks.length,
    overdueTasksCount,
    interviewsHandledToday,
    offersToday,
    summaryTextAr,
  };
}

export interface EodDispatchResult {
  skipped: boolean;
  reason?: string;
  dateYmd: string;
  managementRecipientsCount: number;
  employeeReportsCount: number;
  digest: DailyExecutiveDigest;
}

/**
 * Dispatches the End-of-Day company executive report to authorized management recipients
 * and optional isolated individual reports to each active employee.
 * Enforces daily idempotency for automatic runs via `office.settings.eodLastDispatchedDate`.
 */
export function dispatchEndOfDayReports(options?: {
  manual?: boolean;
  actorUserId?: string;
}): EodDispatchResult {
  const store = getStore();
  const now = new Date();
  const dateYmd = toLatinDigits(
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
  );
  const digest = generateDailyExecutiveDigest();

  if (!options?.manual && store.office.settings.eodLastDispatchedDate === dateYmd) {
    return {
      skipped: true,
      reason: "ALREADY_DISPATCHED_TODAY",
      dateYmd,
      managementRecipientsCount: 0,
      employeeReportsCount: 0,
      digest,
    };
  }

  const configuredIds = Array.isArray(store.office.settings.eodReportRecipientUserIds)
    ? store.office.settings.eodReportRecipientUserIds.filter(Boolean)
    : [];
  const activeUsers = (store.users || []).filter((u) => u.status === "ACTIVE" && !u.deletedAt);

  const mgmtRecipients =
    configuredIds.length > 0
      ? activeUsers.filter((u) => configuredIds.includes(u.id))
      : activeUsers.filter(
          (u) =>
            u.id === store.office.ownerId ||
            u.roleIds.includes("role-owner") ||
            u.roleIds.includes("role-gm")
        );

  const companyBodyAr = toLatinDigits(
    `الملخص التنفيذي لنهاية اليوم (${dateYmd}): الطلبات المفتوحة ${digest.recruitment.openRequestsCount}، الإجراءات النشطة ${digest.recruitment.activeProceduresCount}، المحصّل ${digest.finance.totalCollectedSar.toLocaleString("en-US")} ر.س، الفواتير المتأخرة ${digest.finance.overdueInvoicesCount}، محادثات واتساب غير المقروءة ${digest.whatsapp.unreadThreadsCount}.`
  );

  for (const recipient of mgmtRecipients) {
    store.notifications.unshift({
      id: crypto.randomUUID(),
      userId: recipient.id,
      titleAr: `تقرير نهاية اليوم التنفيذي — ${dateYmd}`,
      titleEn: `End-of-Day Executive Report — ${dateYmd}`,
      bodyAr: companyBodyAr,
      bodyEn: `EOD Digest (${dateYmd}): Open requests ${digest.recruitment.openRequestsCount}, active procedures ${digest.recruitment.activeProceduresCount}, collected ${digest.finance.totalCollectedSar} SAR.`,
      priority: "MEDIUM",
      category: "EOD_EXECUTIVE_REPORT",
      linkedSection: "reports",
      isRead: false,
      createdAt: now.toISOString(),
      actionTarget: {
        section: "reports",
      },
    });
  }

  let employeeReportsCount = 0;
  const includeEmployees = store.office.settings.eodIncludeEmployeeIndividualReports !== false;
  if (includeEmployees) {
    for (const emp of activeUsers) {
      const empReport = generateEmployeeDailyIndividualReport(emp.id, { dateYmd });
      if (!empReport) continue;
      store.notifications.unshift({
        id: crypto.randomUUID(),
        userId: emp.id,
        titleAr: `ملخص أدائك اليومي — ${dateYmd}`,
        titleEn: `Your Daily Performance Summary — ${dateYmd}`,
        bodyAr: empReport.summaryTextAr,
        bodyEn: `Daily Summary (${dateYmd}): Completed ${empReport.completedTasksToday} tasks, ${empReport.actionsToday} actions, ${empReport.pendingTasksCount} pending.`,
        priority: "MEDIUM",
        category: "EOD_EMPLOYEE_REPORT",
        linkedSection: "dashboard",
        isRead: false,
        createdAt: now.toISOString(),
        actionTarget: {
          section: "dashboard",
        },
      });
      employeeReportsCount += 1;
    }
  }

  store.office.settings.eodLastDispatchedDate = dateYmd;
  appendAuditLog({
    actorUserId: options?.actorUserId || "system-eod",
    action: "EOD_REPORT_DISPATCHED",
    entityName: "OfficeProfile",
    entityId: store.office.id,
    ipAddress: "127.0.0.1",
    newValues: {
      dateYmd,
      manual: Boolean(options?.manual),
      managementRecipientsCount: mgmtRecipients.length,
      employeeReportsCount,
    },
  });
  saveStore();
  emitDomainEvent({
    eventType: "EOD_REPORT_DISPATCHED",
    domain: "system_health",
    entityType: "OfficeProfile",
    entityId: store.office.id,
    actorUserId: options?.actorUserId || "system-eod",
    dedupKey: `eod-dispatch:${dateYmd}:${options?.manual ? Date.now() : "auto"}`,
    payload: { dateYmd, managementRecipientsCount: mgmtRecipients.length, employeeReportsCount },
  });

  return {
    skipped: false,
    dateYmd,
    managementRecipientsCount: mgmtRecipients.length,
    employeeReportsCount,
    digest,
  };
}

/**
 * Called by Living Supervisor on heartbeat; triggers automatic EOD dispatch once per day
 * when current local time >= configured `office.settings.eodReportTime` (default 18:00).
 */
export function checkAndRunScheduledEodDispatch(): { triggered: boolean; dateYmd?: string } {
  const store = getStore();
  if (!store.office.settings.eodReportEnabled) {
    return { triggered: false };
  }
  const now = new Date();
  const dateYmd = toLatinDigits(
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
  );
  if (store.office.settings.eodLastDispatchedDate === dateYmd) {
    return { triggered: false, dateYmd };
  }
  const targetTime = store.office.settings.eodReportTime || "18:00";
  const [hhStr, mmStr] = targetTime.split(":");
  const targetMinutes = Number(hhStr) * 60 + Number(mmStr);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  if (!Number.isFinite(targetMinutes) || nowMinutes < targetMinutes) {
    return { triggered: false, dateYmd };
  }
  const res = dispatchEndOfDayReports({ manual: false });
  return { triggered: !res.skipped, dateYmd };
}
