import { isProfessionMatch } from "../../src/shared/referenceCatalog.ts";
import type {
  BotLearnedPattern,
  BotLearnedPatternDomain,
} from "../../src/shared/types.ts";
import { getStore, saveStore } from "../store.ts";
import { queryBotForensicAudit } from "./wasitBotAudit.ts";
import { computeEmployeeAccountabilityMetrics } from "./watchdogService.ts";

const ALGORITHM_VERSION = "wasit-local-learn-v1.0";

function upsertPattern(
  store: ReturnType<typeof getStore>,
  candidate: Omit<BotLearnedPattern, "id" | "firstObservedAt" | "lastUpdatedAt" | "status">
): BotLearnedPattern {
  if (!Array.isArray(store.botLearnedPatterns)) store.botLearnedPatterns = [];
  const nowIso = new Date().toISOString();
  const existing = store.botLearnedPatterns.find(
    (p) => p.patternType === candidate.patternType && p.entityRef === candidate.entityRef
  );
  if (existing) {
    existing.evidenceCount = candidate.evidenceCount;
    existing.confidenceScore = candidate.confidenceScore;
    existing.lastUpdatedAt = nowIso;
    existing.supportingRefs = candidate.supportingRefs.slice(0, 12);
    if (existing.status !== "APPROVED") {
      existing.summaryAr = candidate.summaryAr;
    }
    existing.algorithmVersion = candidate.algorithmVersion;
    return existing;
  }

  const created: BotLearnedPattern = {
    ...candidate,
    id: `pat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    firstObservedAt: nowIso,
    lastUpdatedAt: nowIso,
    status: "PENDING_REVIEW",
  };
  store.botLearnedPatterns.unshift(created);
  if (store.botLearnedPatterns.length > 300) {
    store.botLearnedPatterns.length = 300;
  }
  return created;
}

/**
 * Runs a deterministic local institutional learning cycle across all 6 WASIT domains.
 * Never mutates financial balances, RBAC permissions, or candidate eligibility gates.
 */
export function runSelfLearningCycle(): {
  ranAt: string;
  patternsUpdated: number;
  totalPatterns: number;
} {
  const store = getStore();
  const nowMs = Date.now();
  let updated = 0;

  // 1. CUSTOMER DOMAIN: Repeated overdue invoices
  const overdueByCustomer = new Map<string, string[]>();
  for (const inv of store.invoices || []) {
    if (inv.status === "PAID" || inv.status === "VOIDED") continue;
    const rem = inv.totalAmountSar - inv.paidAmountSar;
    if (rem > 0.01 && new Date(inv.dueDate).getTime() < nowMs) {
      const list = overdueByCustomer.get(inv.customerId) || [];
      list.push(inv.code);
      overdueByCustomer.set(inv.customerId, list);
    }
  }
  for (const [custId, invCodes] of overdueByCustomer.entries()) {
    if (invCodes.length >= 2) {
      const cust = store.customers.find((c) => c.id === custId);
      upsertPattern(store, {
        domain: "CUSTOMER",
        patternType: "REPEATED_PAYMENT_DELAY",
        entityRef: cust?.code || custId,
        evidenceCount: invCodes.length,
        confidenceScore: Math.min(95, 55 + invCodes.length * 12),
        supportingRefs: invCodes,
        summaryAr: `العميل ${cust?.companyName || cust?.fullName || custId} لديه ${invCodes.length} فواتير متأخرة السداد (${invCodes.slice(0, 3).join("، ")})؛ يُوصى بمتابعة التحصيل المبكر.`,
        algorithmVersion: ALGORITHM_VERSION,
      });
      updated++;
    }
  }

  // 2. EMPLOYEE DOMAIN: SLA Overload & Bottlenecks
  const { employees } = computeEmployeeAccountabilityMetrics();
  for (const emp of employees) {
    if (emp.overdueRequests >= 2 || emp.slaScore < 75) {
      upsertPattern(store, {
        domain: "EMPLOYEE",
        patternType: "EMPLOYEE_SLA_BOTTLENECK",
        entityRef: emp.userId,
        evidenceCount: Math.max(1, emp.overdueRequests),
        confidenceScore: Math.min(92, 60 + emp.overdueRequests * 10),
        supportingRefs: [emp.userId],
        summaryAr: `الموظف ${emp.fullName} لديه ${emp.overdueRequests} طلبات متأخرة ومؤشر التزام SLA ${emp.slaScore}% (${emp.workloadStatus}).`,
        algorithmVersion: ALGORITHM_VERSION,
      });
      updated++;
    }
  }

  // 3. DELEGATE DOMAIN: Medical Failures & Stalled Procedures by Country
  const delegateFailures = new Map<string, string[]>();
  for (const proc of store.procedures || []) {
    if (proc.stage === "MEDICAL_FAILED" || proc.stage === "FILE_CANCELLED") {
      const key = proc.representativeUserId || "unassigned";
      const list = delegateFailures.get(key) || [];
      list.push(proc.code);
      delegateFailures.set(key, list);
    }
  }
  for (const [delId, procCodes] of delegateFailures.entries()) {
    if (delId !== "unassigned" && procCodes.length >= 2) {
      const del = store.users.find((u) => u.id === delId);
      upsertPattern(store, {
        domain: "DELEGATE",
        patternType: "DELEGATE_PROCEDURE_ANOMALY",
        entityRef: delId,
        evidenceCount: procCodes.length,
        confidenceScore: Math.min(90, 55 + procCodes.length * 10),
        supportingRefs: procCodes,
        summaryAr: `المندوب ${del?.fullName || delId} سُجّل لديه ${procCodes.length} إجراءات فاشلة/ملغاة (${procCodes.slice(0, 3).join("، ")}).`,
        algorithmVersion: ALGORITHM_VERSION,
      });
      updated++;
    }
  }

  // 4. RECRUITMENT DOMAIN: Profession Shortage (strictly enforcing isProfessionMatch)
  const openRequestsByProf = new Map<string, string[]>();
  for (const req of store.requests || []) {
    if (["COMPLETED", "CANCELLED"].includes(req.status)) continue;
    for (const li of req.lineItems || []) {
      if ((li.quantities?.ruq ?? 0) <= 0) continue;
      const prof = (li.profession || "").trim();
      if (!prof) continue;
      const list = openRequestsByProf.get(prof) || [];
      if (!list.includes(req.code)) list.push(req.code);
      openRequestsByProf.set(prof, list);
    }
  }
  for (const [prof, reqCodes] of openRequestsByProf.entries()) {
    const matchingReady = (store.candidates || []).filter(
      (c) =>
        !c.rejectedAt &&
        !c.isHidden &&
        c.status === "AVAILABLE_FOR_MATCHING" &&
        !c.hasOperationalBlock &&
        isProfessionMatch(c.profession, prof)
    ).length;
    if (reqCodes.length > matchingReady) {
      upsertPattern(store, {
        domain: "RECRUITMENT",
        patternType: "PROFESSION_CANDIDATE_SHORTAGE",
        entityRef: prof,
        evidenceCount: reqCodes.length,
        confidenceScore: 85,
        supportingRefs: reqCodes,
        summaryAr: `عجز في مهنة «${prof}»: يوجد ${reqCodes.length} طلبات مفتوحة مقابل ${matchingReady} مرشحين متاحين مطابقين للمهنة.`,
        algorithmVersion: ALGORITHM_VERSION,
      });
      updated++;
    }
  }

  // 5. FINANCE DOMAIN: Read-Only Expense-to-Revenue Margin Warning
  for (const req of store.requests || []) {
    const invoiced = (store.invoices || [])
      .filter((i) => i.requestId === req.id && i.status !== "VOIDED")
      .reduce((s, i) => s + i.totalAmountSar, 0);
    if (invoiced <= 0) continue;
    const expenses = (store.expenses || [])
      .filter((e) => e.requestId === req.id && e.approvalStatus !== "REJECTED")
      .reduce((s, e) => s + (e.isReversal ? -e.amountSar : e.amountSar), 0);
    if (expenses >= invoiced * 0.8) {
      upsertPattern(store, {
        domain: "FINANCE",
        patternType: "MARGIN_DETERIORATION_SIGNAL",
        entityRef: req.code,
        evidenceCount: 1,
        confidenceScore: 88,
        supportingRefs: [req.code],
        summaryAr: `تنبيه هامش ربح على الطلب ${req.code}: المصروفات (${expenses} SAR) وصلت إلى ${Math.round((expenses / invoiced) * 100)}% من قيمة الفواتير (${invoiced} SAR).`,
        algorithmVersion: ALGORITHM_VERSION,
      });
      updated++;
    }
  }

  // 6. LANGUAGE DOMAIN: Frequent Operational Commands from Forensic Audit
  const auditRows = queryBotForensicAudit({ limit: 200 });
  const toolCounts = new Map<string, number>();
  for (const row of auditRows) {
    toolCounts.set(row.toolName, (toolCounts.get(row.toolName) || 0) + 1);
  }
  for (const [toolName, count] of toolCounts.entries()) {
    if (count >= 3) {
      upsertPattern(store, {
        domain: "LANGUAGE",
        patternType: "FREQUENT_WORKFLOW_COMMAND",
        entityRef: toolName,
        evidenceCount: count,
        confidenceScore: Math.min(95, 65 + count * 4),
        supportingRefs: [toolName],
        summaryAr: `العملية «${toolName}» تكررت ${count} مرات في سجل المساعد؛ يُنصح بإبقائها كاختصار سريع للموظفين.`,
        algorithmVersion: ALGORITHM_VERSION,
      });
      updated++;
    }
  }

  saveStore();
  return {
    ranAt: new Date().toISOString(),
    patternsUpdated: updated,
    totalPatterns: (store.botLearnedPatterns || []).length,
  };
}

export function listLearnedPatterns(filter?: {
  domain?: BotLearnedPatternDomain;
  status?: BotLearnedPattern["status"];
}): BotLearnedPattern[] {
  const store = getStore();
  return (store.botLearnedPatterns || []).filter((p) => {
    if (filter?.domain && p.domain !== filter.domain) return false;
    if (filter?.status && p.status !== filter.status) return false;
    return true;
  });
}

export function reviewLearnedPattern(params: {
  id: string;
  status: "APPROVED" | "REJECTED";
  summaryAr?: string;
  reviewerUserId: string;
}): BotLearnedPattern | null {
  const store = getStore();
  const pat = (store.botLearnedPatterns || []).find((p) => p.id === params.id);
  if (!pat) return null;
  pat.status = params.status;
  if (params.summaryAr && params.summaryAr.trim()) {
    pat.summaryAr = params.summaryAr.trim();
  }
  pat.reviewedByUserId = params.reviewerUserId;
  pat.reviewedAt = new Date().toISOString();
  pat.lastUpdatedAt = pat.reviewedAt;
  saveStore();
  return pat;
}

export function deleteLearnedPattern(id: string): boolean {
  const store = getStore();
  const list = store.botLearnedPatterns || [];
  const idx = list.findIndex((p) => p.id === id);
  if (idx === -1) return false;
  list.splice(idx, 1);
  saveStore();
  return true;
}
