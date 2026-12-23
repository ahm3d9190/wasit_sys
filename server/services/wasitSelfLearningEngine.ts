import { isProfessionMatch } from "../../src/shared/referenceCatalog.ts";
import type {
  BotCustomPromptCategory,
  BotLearnedPattern,
  BotLearnedPatternDomain,
} from "../../src/shared/types.ts";
import { getStore, saveStore } from "../store.ts";
import { queryBotForensicAudit } from "./wasitBotAudit.ts";
import { computeEmployeeAccountabilityMetrics } from "./watchdogService.ts";

const ALGORITHM_VERSION = "wasit-local-learn-v1.1";

export type CausalConfidenceLevel =
  | "CORRELATION_ONLY"
  | "PROBABLE_CONTRIBUTOR"
  | "VERIFIED_ROOT_CAUSE";

export interface PatternCausalAssessment {
  patternKey: string;
  relationshipType: CausalConfidenceLevel;
  correlationStrength: number; // 0..1
  causalEvidenceCount: number;
  confounders: string[];
  distinctionNote: string;
  recommendedVerification: string;
  assessedAt: string;
}

export interface LearnedPatternWithCausal extends BotLearnedPattern {
  causalAssessment: PatternCausalAssessment | null;
}

export interface LearningEvaluationSample {
  id: string;
  domain: BotLearnedPatternDomain;
  patternType: string;
  groundTruthPositive: boolean;
  predictedPositive: boolean;
  predictedConfidence: number; // 0..1 (or 0..100, auto-normalized)
  humanFeedbackScore?: number | null; // 1..5
}

export interface LearningEvaluationCalibrationBin {
  range: string;
  count: number;
  avgConfidence: number;
  empiricalPositiveRate: number;
  calibrationGap: number;
}

export interface LearningEvaluationReport {
  evaluatedAt: string;
  algorithmVersion: string;
  isSyntheticEvaluation: true;
  honestyDisclaimer: string;
  sampleSize: number;
  confusionMatrix: {
    tp: number;
    fp: number;
    tn: number;
    fn: number;
  };
  precision: number;
  recall: number;
  f1Score: number;
  falsePositiveRate: number;
  falseNegativeRate: number;
  confidenceCalibration: {
    expectedCalibrationError: number;
    brierScore: number;
    meanPredictedConfidence: number;
    empiricalPositiveRate: number;
    bins: LearningEvaluationCalibrationBin[];
  };
  humanFeedback: {
    ratedCount: number;
    meanScoreOutOf5: number | null;
    normalizedScore: number | null;
  };
  byDomain: Record<
    string,
    {
      sampleSize: number;
      precision: number;
      recall: number;
      fpr: number;
      fnr: number;
    }
  >;
}

interface StoreWithLearningExtensions {
  botPatternCausalAssessments?: Record<string, PatternCausalAssessment>;
}

function getPatternKey(patternType: string, entityRef: string): string {
  return `${patternType}::${entityRef}`;
}

function saveCausalAssessment(
  store: ReturnType<typeof getStore>,
  assessment: PatternCausalAssessment
): void {
  const ext = store as unknown as StoreWithLearningExtensions;
  if (!ext.botPatternCausalAssessments || typeof ext.botPatternCausalAssessments !== "object") {
    ext.botPatternCausalAssessments = {};
  }
  ext.botPatternCausalAssessments[assessment.patternKey] = assessment;
}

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
 * Runs a deterministic local institutional learning cycle across all 6 WASIT domains,
 * covering recruitment delays, missing candidate docs, employee workload bottlenecks,
 * customer follow-up delays, financial collection delays, WhatsApp delivery failures,
 * and workflow errors, with explicit correlation-vs-causation distinction.
 * Never mutates financial balances, RBAC permissions, or candidate eligibility gates.
 */
export function runSelfLearningCycle(): {
  ranAt: string;
  patternsUpdated: number;
  totalPatterns: number;
} {
  const store = getStore();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  let updated = 0;

  // Pre-compute open request customer IDs for confounder analysis
  const customersWithOpenRequests = new Set(
    (store.requests || [])
      .filter((r) => !["COMPLETED", "CANCELLED"].includes(r.status))
      .map((r) => r.customerId)
  );

  // 1. CUSTOMER DOMAIN: Repeated overdue invoices (Financial collection delays)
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
      const entityRef = cust?.code || custId;
      upsertPattern(store, {
        domain: "CUSTOMER",
        patternType: "REPEATED_PAYMENT_DELAY",
        entityRef,
        evidenceCount: invCodes.length,
        confidenceScore: Math.min(95, 55 + invCodes.length * 12),
        supportingRefs: invCodes,
        summaryAr: `العميل ${cust?.companyName || cust?.fullName || custId} لديه ${invCodes.length} فواتير متأخرة السداد (${invCodes.slice(0, 3).join("، ")})؛ يُوصى بمتابعة التحصيل المبكر.`,
        algorithmVersion: ALGORITHM_VERSION,
      });
      const hasOpenReq = customersWithOpenRequests.has(custId);
      saveCausalAssessment(store, {
        patternKey: getPatternKey("REPEATED_PAYMENT_DELAY", entityRef),
        relationshipType: hasOpenReq ? "CORRELATION_ONLY" : "PROBABLE_CONTRIBUTOR",
        correlationStrength: Math.min(0.95, 0.5 + invCodes.length * 0.12),
        causalEvidenceCount: invCodes.length,
        confounders: hasOpenReq
          ? ["open_unfulfilled_request", "possible_delivery_dispute"]
          : ["billing_reminder_cadence"],
        distinctionNote: hasOpenReq
          ? "Overdue invoices correlate with an open recruitment request; payment delay may be caused by pending delivery rather than customer default."
          : "Repeated overdue invoices across cycles without open unfulfilled requests suggest a probable collection bottleneck.",
        recommendedVerification: "Verify customer dispute log and WhatsApp payment promise status before escalating.",
        assessedAt: nowIso,
      });
      updated++;
    }
  }

  // 1b. CUSTOMER DOMAIN: Customer follow-up delays (WhatsApp SLA / follow-up tasks)
  const overdueFollowupsByChat = new Map<string, string[]>();
  for (const meta of store.whatsappConversationMeta || []) {
    if (meta.isDeleted || meta.status === "RESOLVED" || meta.status === "ARCHIVED") continue;
    if (meta.status === "WAITING_EMPLOYEE" && meta.slaDeadlineAt) {
      const slaMs = new Date(meta.slaDeadlineAt).getTime();
      if (Number.isFinite(slaMs) && slaMs < nowMs) {
        const list = overdueFollowupsByChat.get(meta.chatId) || [];
        list.push(`sla:${meta.chatId}`);
        overdueFollowupsByChat.set(meta.chatId, list);
      }
    }
  }
  for (const task of store.whatsappFollowupTasks || []) {
    if (task.status !== "COMPLETED" && task.status !== "CANCELLED" && task.dueAt) {
      const dueMs = new Date(task.dueAt).getTime();
      if (Number.isFinite(dueMs) && dueMs < nowMs) {
        const key = task.chatId || task.id;
        const list = overdueFollowupsByChat.get(key) || [];
        list.push(task.id);
        overdueFollowupsByChat.set(key, list);
      }
    }
  }
  for (const [chatId, refs] of overdueFollowupsByChat.entries()) {
    upsertPattern(store, {
      domain: "CUSTOMER",
      patternType: "CUSTOMER_FOLLOWUP_DELAY",
      entityRef: chatId,
      evidenceCount: refs.length,
      confidenceScore: Math.min(90, 62 + refs.length * 10),
      supportingRefs: refs,
      summaryAr: `تأخر متابعة العميل في المحادثة ${chatId} (${refs.length} مؤشرات تجاوز SLA/مهام متابعة متأخرة).`,
      algorithmVersion: ALGORITHM_VERSION,
    });
    saveCausalAssessment(store, {
      patternKey: getPatternKey("CUSTOMER_FOLLOWUP_DELAY", chatId),
      relationshipType: "CORRELATION_ONLY",
      correlationStrength: Math.min(0.9, 0.55 + refs.length * 0.1),
      causalEvidenceCount: refs.length,
      confounders: ["employee_workload_bottleneck", "unassigned_chat"],
      distinctionNote: "Follow-up delay may be a symptom of employee SLA overload or unassigned queue routing rather than individual negligence.",
      recommendedVerification: "Cross-check assigned employee workload metrics and chat assignment history.",
      assessedAt: nowIso,
    });
    updated++;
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
      saveCausalAssessment(store, {
        patternKey: getPatternKey("EMPLOYEE_SLA_BOTTLENECK", emp.userId),
        relationshipType: emp.overdueRequests >= 3 ? "PROBABLE_CONTRIBUTOR" : "CORRELATION_ONLY",
        correlationStrength: Math.min(0.92, 0.55 + emp.overdueRequests * 0.1),
        causalEvidenceCount: Math.max(1, emp.overdueRequests),
        confounders: ["external_delegate_delay", "missing_candidate_documents", "uneven_queue_assignment"],
        distinctionNote: "Low SLA score correlates with overdue requests, which may stem from external embassy/delegate bottlenecks rather than employee throughput.",
        recommendedVerification: "Inspect stage-level dwell time on overdue requests to isolate internal vs external delay.",
        assessedAt: nowIso,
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
      saveCausalAssessment(store, {
        patternKey: getPatternKey("DELEGATE_PROCEDURE_ANOMALY", delId),
        relationshipType: "CORRELATION_ONLY",
        correlationStrength: Math.min(0.9, 0.5 + procCodes.length * 0.1),
        causalEvidenceCount: procCodes.length,
        confounders: ["country_medical_screening_strictness", "candidate_pre_screening_gap"],
        distinctionNote: "Delegate failure count is correlational; regional medical clinic standards or intake pre-screening may be the underlying driver.",
        recommendedVerification: "Compare failure rate against country baseline and intake document completeness.",
        assessedAt: nowIso,
      });
      updated++;
    }
  }

  // 4. RECRUITMENT DOMAIN: Profession Shortage & Recruitment Delays & Missing Candidate Docs
  const openRequestsByProf = new Map<string, string[]>();
  const DELAY_THRESHOLD_MS = 7 * 24 * 60 * 60 * 1000;
  for (const req of store.requests || []) {
    if (["COMPLETED", "CANCELLED"].includes(req.status)) continue;
    const ageMs = nowMs - new Date(req.createdAt).getTime();
    if (Number.isFinite(ageMs) && ageMs > DELAY_THRESHOLD_MS) {
      upsertPattern(store, {
        domain: "RECRUITMENT",
        patternType: "RECRUITMENT_DELAY_BOTTLENECK",
        entityRef: req.code,
        evidenceCount: 1,
        confidenceScore: Math.min(90, 65 + Math.floor(ageMs / DELAY_THRESHOLD_MS) * 5),
        supportingRefs: [req.code],
        summaryAr: `تأخر في طلب الاستقدام ${req.code}: مفتوح منذ ${Math.floor(ageMs / (24 * 60 * 60 * 1000))} يومًا بحالة ${req.status}.`,
        algorithmVersion: ALGORITHM_VERSION,
      });
      saveCausalAssessment(store, {
        patternKey: getPatternKey("RECRUITMENT_DELAY_BOTTLENECK", req.code),
        relationshipType: "CORRELATION_ONLY",
        correlationStrength: 0.68,
        causalEvidenceCount: 1,
        confounders: ["profession_shortage", "missing_candidate_docs", "customer_approval_wait"],
        distinctionNote: "Request age alone indicates delay duration, not root cause; shortage or pending customer approval may be responsible.",
        recommendedVerification: "Check candidate matching pool for requested profession and last customer interaction.",
        assessedAt: nowIso,
      });
      updated++;
    }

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
      saveCausalAssessment(store, {
        patternKey: getPatternKey("PROFESSION_CANDIDATE_SHORTAGE", prof),
        relationshipType: "PROBABLE_CONTRIBUTOR",
        correlationStrength: 0.85,
        causalEvidenceCount: reqCodes.length,
        confounders: ["unverified_raw_candidates", "blocked_candidate_docs"],
        distinctionNote: "Supply-demand deficit in AVAILABLE_FOR_MATCHING pool is a probable direct contributor to recruitment delays for this profession.",
        recommendedVerification: "Inspect RAW_INTAKE candidates for this profession that are blocked by missing documents.",
        assessedAt: nowIso,
      });
      updated++;
    }
  }

  // 4b. RECRUITMENT DOMAIN: Missing Candidate Docs
  const missingDocCandidates: string[] = [];
  for (const cand of store.candidates || []) {
    if (cand.rejectedAt || cand.isHidden) continue;
    const missingPassport = !cand.passportMasked || !cand.passportMasked.trim();
    const missingCv = !cand.cvFileName && !cand.cvMarkdown;
    const pendingMedical = cand.medicalStatus === "PENDING";
    if (missingPassport || missingCv || pendingMedical || cand.hasOperationalBlock) {
      missingDocCandidates.push(cand.code);
    }
  }
  if (missingDocCandidates.length >= 2) {
    upsertPattern(store, {
      domain: "RECRUITMENT",
      patternType: "MISSING_CANDIDATE_DOCS",
      entityRef: "CANDIDATE_DOC_COMPLETENESS",
      evidenceCount: missingDocCandidates.length,
      confidenceScore: Math.min(92, 60 + missingDocCandidates.length * 4),
      supportingRefs: missingDocCandidates.slice(0, 12),
      summaryAr: `رُصد ${missingDocCandidates.length} مرشحين نشطين تنقصهم مستندات/فحوصات أساسية أو لديهم إيقاف تشغيلي (${missingDocCandidates.slice(0, 3).join("، ")}).`,
      algorithmVersion: ALGORITHM_VERSION,
    });
    saveCausalAssessment(store, {
      patternKey: getPatternKey("MISSING_CANDIDATE_DOCS", "CANDIDATE_DOC_COMPLETENESS"),
      relationshipType: "PROBABLE_CONTRIBUTOR",
      correlationStrength: 0.82,
      causalEvidenceCount: missingDocCandidates.length,
      confounders: ["delegate_upload_lag", "medical_center_backlog"],
      distinctionNote: "Incomplete candidate documentation blocks eligibility gating and directly reduces matchable supply.",
      recommendedVerification: "Audit intake source (delegate upload vs QR portal) for affected candidate codes.",
      assessedAt: nowIso,
    });
    updated++;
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
      saveCausalAssessment(store, {
        patternKey: getPatternKey("MARGIN_DETERIORATION_SIGNAL", req.code),
        relationshipType: "CORRELATION_ONLY",
        correlationStrength: 0.78,
        causalEvidenceCount: 1,
        confounders: ["unbilled_additional_services", "replacement_candidate_cost"],
        distinctionNote: "High expense-to-invoice ratio may reflect timing lag in issuing supplemental invoices rather than true margin loss.",
        recommendedVerification: "Review pending quotes/unbilled expenses linked to the request.",
        assessedAt: nowIso,
      });
      updated++;
    }
  }

  // 6. LANGUAGE / OPERATIONS DOMAIN: Frequent Operational Commands, WhatsApp Delivery Failures & Workflow Errors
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
      saveCausalAssessment(store, {
        patternKey: getPatternKey("FREQUENT_WORKFLOW_COMMAND", toolName),
        relationshipType: "CORRELATION_ONLY",
        correlationStrength: 0.7,
        causalEvidenceCount: count,
        confounders: ["ui_discoverability_gap", "batch_retry_behavior"],
        distinctionNote: "High invocation count reflects usage frequency, not necessarily user preference over UI workflows.",
        recommendedVerification: "Check tool success rate before promoting to quick-action shortcut.",
        assessedAt: nowIso,
      });
      updated++;
    }
  }

  // 6b. WhatsApp delivery failures
  const failedWaByAccount = new Map<string, string[]>();
  for (const msg of store.whatsappMessages || []) {
    if (
      msg.status === "FAILED" ||
      msg.deliveryState === "FAILED" ||
      msg.deliveryState === "RECONCILIATION_REQUIRED"
    ) {
      const acct = msg.accountId || "default";
      const list = failedWaByAccount.get(acct) || [];
      list.push(msg.id);
      failedWaByAccount.set(acct, list);
    }
  }
  for (const [acctId, msgIds] of failedWaByAccount.entries()) {
    if (msgIds.length >= 1) {
      upsertPattern(store, {
        domain: "CUSTOMER",
        patternType: "WHATSAPP_DELIVERY_FAILURE",
        entityRef: acctId,
        evidenceCount: msgIds.length,
        confidenceScore: Math.min(94, 65 + msgIds.length * 8),
        supportingRefs: msgIds.slice(0, 12),
        summaryAr: `رُصد ${msgIds.length} فشل/حاجة لمطابقة تسليم رسائل واتساب على الحساب ${acctId}.`,
        algorithmVersion: ALGORITHM_VERSION,
      });
      saveCausalAssessment(store, {
        patternKey: getPatternKey("WHATSAPP_DELIVERY_FAILURE", acctId),
        relationshipType: msgIds.length >= 3 ? "PROBABLE_CONTRIBUTOR" : "CORRELATION_ONLY",
        correlationStrength: Math.min(0.92, 0.6 + msgIds.length * 0.08),
        causalEvidenceCount: msgIds.length,
        confounders: ["baileys_session_disconnect", "invalid_recipient_phone", "rate_limiting"],
        distinctionNote: "Delivery failures may originate from account session disconnection or invalid recipient numbers.",
        recommendedVerification: "Inspect WhatsApp account connection state and recipient number formatting.",
        assessedAt: nowIso,
      });
      updated++;
    }
  }

  // 6c. Workflow execution errors
  const failedWorkflows = (store.botWorkflowExecutions || []).filter(
    (wf) => wf.status === "FAILED" || wf.status === "DEAD_LETTER" || wf.status === "PARTIAL_STOPPED"
  );
  if (failedWorkflows.length >= 1) {
    const refs = failedWorkflows.map((wf) => wf.id).slice(0, 12);
    upsertPattern(store, {
      domain: "LANGUAGE",
      patternType: "WORKFLOW_EXECUTION_FAILURE",
      entityRef: "BOT_WORKFLOW_ENGINE",
      evidenceCount: failedWorkflows.length,
      confidenceScore: Math.min(93, 68 + failedWorkflows.length * 6),
      supportingRefs: refs,
      summaryAr: `رُصد ${failedWorkflows.length} إخفاقات/توقفات جزئية في محرك سير العمل (${failedWorkflows[0]?.lastError || failedWorkflows[0]?.status}).`,
      algorithmVersion: ALGORITHM_VERSION,
    });
    saveCausalAssessment(store, {
      patternKey: getPatternKey("WORKFLOW_EXECUTION_FAILURE", "BOT_WORKFLOW_ENGINE"),
      relationshipType: "PROBABLE_CONTRIBUTOR",
      correlationStrength: 0.84,
      causalEvidenceCount: failedWorkflows.length,
      confounders: ["transient_downstream_timeout", "validation_rejection", "missing_approval"],
      distinctionNote: "Workflow failures aggregate step errors; individual step logs distinguish transient timeouts from policy rejections.",
      recommendedVerification: "Inspect failed step error codes and retry/compensation history.",
      assessedAt: nowIso,
    });
    updated++;
  }

  // 7. CUSTOM PROMPTS KNOWLEDGE DOMAIN: Sync active prompts with learnContinuously enabled
  updated += syncCustomPromptsToPatternsInternal(store, nowIso);

  saveStore();
  return {
    ranAt: nowIso,
    patternsUpdated: updated,
    totalPatterns: (store.botLearnedPatterns || []).length,
  };
}

function mapCustomPromptCategoryToPatternDomain(
  category: BotCustomPromptCategory
): BotLearnedPatternDomain {
  switch (category) {
    case "customers":
    case "whatsapp":
    case "interviews":
      return "CUSTOMER";
    case "candidates":
      return "RECRUITMENT";
    case "operations":
    case "general":
    default:
      return "LANGUAGE";
  }
}

function syncCustomPromptsToPatternsInternal(
  store: ReturnType<typeof getStore>,
  nowIso: string
): number {
  if (!Array.isArray(store.botLearnedPatterns)) store.botLearnedPatterns = [];
  const activeLearningPrompts = (store.botCustomPrompts || [])
    .filter((p) => p.isActive && p.learnContinuously)
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority === "high" ? -1 : 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    })
    .slice(0, 25);

  const activeIds = new Set(activeLearningPrompts.map((p) => p.id));
  const ext = store as unknown as StoreWithLearningExtensions;

  // Prune patterns originating from custom prompts that were deleted, paused, or disabled for learning
  store.botLearnedPatterns = store.botLearnedPatterns.filter((pat) => {
    if (pat.patternType !== "CUSTOM_PROMPT_KNOWLEDGE") return true;
    const keep = activeIds.has(pat.entityRef);
    if (!keep && ext.botPatternCausalAssessments) {
      delete ext.botPatternCausalAssessments[getPatternKey(pat.patternType, pat.entityRef)];
    }
    return keep;
  });

  let updated = 0;
  for (const cp of activeLearningPrompts) {
    const domain = mapCustomPromptCategoryToPatternDomain(cp.category);
    const snippet = cp.content.replace(/\r?\n+/g, " ").replace(/\s+/g, " ").trim().slice(0, 260);
    const summaryAr = `[موجه مخصص · ${cp.category}] ${cp.title}: ${snippet}`;
    const existing = store.botLearnedPatterns.find(
      (p) => p.patternType === "CUSTOM_PROMPT_KNOWLEDGE" && p.entityRef === cp.id
    );
    const createdOrUpdated = upsertPattern(store, {
      domain,
      patternType: "CUSTOM_PROMPT_KNOWLEDGE",
      entityRef: cp.id,
      evidenceCount: existing ? existing.evidenceCount + 1 : 1,
      confidenceScore: cp.priority === "high" ? 96 : 86,
      supportingRefs: [cp.id, `category:${cp.category}`, `priority:${cp.priority}`],
      summaryAr,
      algorithmVersion: ALGORITHM_VERSION,
    });
    if (createdOrUpdated.status === "PENDING_REVIEW") {
      createdOrUpdated.status = "APPROVED";
      createdOrUpdated.reviewedAt = nowIso;
    }
    saveCausalAssessment(store, {
      patternKey: getPatternKey("CUSTOM_PROMPT_KNOWLEDGE", cp.id),
      relationshipType: "VERIFIED_ROOT_CAUSE",
      correlationStrength: cp.priority === "high" ? 0.96 : 0.86,
      causalEvidenceCount: createdOrUpdated.evidenceCount,
      confounders: ["explicit_office_prompt_directive"],
      distinctionNote: "Explicitly authored office prompt with continuous learning enabled.",
      recommendedVerification: "Review active custom prompts in Memory & Learning tab.",
      assessedAt: nowIso,
    });
    updated++;
  }
  return updated;
}

export function syncCustomPromptsIntoLearningEngine(): {
  patternsUpdated: number;
  totalPatterns: number;
} {
  const store = getStore();
  const nowIso = new Date().toISOString();
  const updated = syncCustomPromptsToPatternsInternal(store, nowIso);
  saveStore();
  return {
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
  const [removed] = list.splice(idx, 1);
  const ext = store as unknown as StoreWithLearningExtensions;
  if (removed && ext.botPatternCausalAssessments) {
    delete ext.botPatternCausalAssessments[getPatternKey(removed.patternType, removed.entityRef)];
  }
  saveStore();
  return true;
}

export function getPatternCausalAssessment(
  patternType: string,
  entityRef: string
): PatternCausalAssessment | null {
  const store = getStore() as unknown as StoreWithLearningExtensions;
  const map = store.botPatternCausalAssessments;
  if (!map || typeof map !== "object") return null;
  return map[getPatternKey(patternType, entityRef)] || null;
}

export function listLearnedPatternsWithCausal(filter?: {
  domain?: BotLearnedPatternDomain;
  status?: BotLearnedPattern["status"];
}): LearnedPatternWithCausal[] {
  return listLearnedPatterns(filter).map((pat) => ({
    ...pat,
    causalAssessment: getPatternCausalAssessment(pat.patternType, pat.entityRef),
  }));
}

function round4(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Number(n.toFixed(4));
}

function normalizeConfidence01(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  const scaled = raw > 1 ? raw / 100 : raw;
  return Math.max(0, Math.min(1, scaled));
}

/**
 * Evaluates self-learning pattern classification effectiveness on a labeled synthetic dataset.
 * Computes precision, recall, F1, FPR, FNR, confidence calibration (ECE & Brier score),
 * and human feedback score. Explicitly marks results as synthetic (never claims 100% real-world accuracy).
 */
export function evaluateLearningEffectiveness(
  dataset: LearningEvaluationSample[]
): LearningEvaluationReport {
  const samples = Array.isArray(dataset) ? dataset : [];
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  let brierSum = 0;
  let confSum = 0;
  let posTruthSum = 0;
  let feedbackSum = 0;
  let feedbackCount = 0;

  const binDefs = [
    { label: "0.0-0.2", min: 0.0, max: 0.2 },
    { label: "0.2-0.4", min: 0.2, max: 0.4 },
    { label: "0.4-0.6", min: 0.4, max: 0.6 },
    { label: "0.6-0.8", min: 0.6, max: 0.8 },
    { label: "0.8-1.0", min: 0.8, max: 1.0001 },
  ];
  const binStats = binDefs.map((b) => ({ ...b, count: 0, confSum: 0, truthSum: 0 }));

  const domainAccum = new Map<string, { tp: number; fp: number; tn: number; fn: number }>();

  for (const s of samples) {
    const truth = Boolean(s.groundTruthPositive);
    const pred = Boolean(s.predictedPositive);
    const conf = normalizeConfidence01(s.predictedConfidence);
    const outcome = truth ? 1 : 0;

    if (truth && pred) tp += 1;
    else if (!truth && pred) fp += 1;
    else if (!truth && !pred) tn += 1;
    else fn += 1;

    brierSum += (conf - outcome) ** 2;
    confSum += conf;
    posTruthSum += outcome;

    if (typeof s.humanFeedbackScore === "number" && Number.isFinite(s.humanFeedbackScore)) {
      const clamped = Math.max(1, Math.min(5, s.humanFeedbackScore));
      feedbackSum += clamped;
      feedbackCount += 1;
    }

    for (const bin of binStats) {
      if (conf >= bin.min && conf < bin.max) {
        bin.count += 1;
        bin.confSum += conf;
        bin.truthSum += outcome;
        break;
      }
    }

    const domKey = String(s.domain || "UNKNOWN");
    const d = domainAccum.get(domKey) || { tp: 0, fp: 0, tn: 0, fn: 0 };
    if (truth && pred) d.tp += 1;
    else if (!truth && pred) d.fp += 1;
    else if (!truth && !pred) d.tn += 1;
    else d.fn += 1;
    domainAccum.set(domKey, d);
  }

  const n = samples.length;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1Score = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const falsePositiveRate = fp + tn > 0 ? fp / (fp + tn) : 0;
  const falseNegativeRate = fn + tp > 0 ? fn / (fn + tp) : 0;

  let ece = 0;
  const bins: LearningEvaluationCalibrationBin[] = binStats.map((b) => {
    const avgConf = b.count > 0 ? b.confSum / b.count : 0;
    const empRate = b.count > 0 ? b.truthSum / b.count : 0;
    const gap = Math.abs(avgConf - empRate);
    if (n > 0 && b.count > 0) {
      ece += (b.count / n) * gap;
    }
    return {
      range: b.label,
      count: b.count,
      avgConfidence: round4(avgConf),
      empiricalPositiveRate: round4(empRate),
      calibrationGap: round4(gap),
    };
  });

  const byDomain: LearningEvaluationReport["byDomain"] = {};
  for (const [dom, d] of domainAccum.entries()) {
    const domSize = d.tp + d.fp + d.tn + d.fn;
    byDomain[dom] = {
      sampleSize: domSize,
      precision: round4(d.tp + d.fp > 0 ? d.tp / (d.tp + d.fp) : 0),
      recall: round4(d.tp + d.fn > 0 ? d.tp / (d.tp + d.fn) : 0),
      fpr: round4(d.fp + d.tn > 0 ? d.fp / (d.fp + d.tn) : 0),
      fnr: round4(d.fn + d.tp > 0 ? d.fn / (d.fn + d.tp) : 0),
    };
  }

  const meanFeedback = feedbackCount > 0 ? feedbackSum / feedbackCount : null;

  return {
    evaluatedAt: new Date().toISOString(),
    algorithmVersion: ALGORITHM_VERSION,
    isSyntheticEvaluation: true,
    honestyDisclaimer:
      "Synthetic labeled benchmark evaluation; metrics reflect controlled test cases and do not claim 100% real-world production accuracy.",
    sampleSize: n,
    confusionMatrix: { tp, fp, tn, fn },
    precision: round4(precision),
    recall: round4(recall),
    f1Score: round4(f1Score),
    falsePositiveRate: round4(falsePositiveRate),
    falseNegativeRate: round4(falseNegativeRate),
    confidenceCalibration: {
      expectedCalibrationError: round4(ece),
      brierScore: round4(n > 0 ? brierSum / n : 0),
      meanPredictedConfidence: round4(n > 0 ? confSum / n : 0),
      empiricalPositiveRate: round4(n > 0 ? posTruthSum / n : 0),
      bins,
    },
    humanFeedback: {
      ratedCount: feedbackCount,
      meanScoreOutOf5: meanFeedback !== null ? round4(meanFeedback) : null,
      normalizedScore: meanFeedback !== null ? round4(meanFeedback / 5) : null,
    },
    byDomain,
  };
}

// ---------------------------------------------------------------------------
// Phase 9: Evaluation-Driven Learning Promotion & Rollback
// ---------------------------------------------------------------------------

export function evaluateAndPromotePattern(params: {
  patternId: string;
  evaluationSamples: LearningEvaluationSample[];
  minPrecision?: number;
  minF1?: number;
  actorUserId: string;
  isOwner: boolean;
}): {
  promoted: boolean;
  pattern: BotLearnedPattern | null;
  evaluation: LearningEvaluationReport;
  reason: string;
} {
  const evaluation = evaluateLearningEffectiveness(params.evaluationSamples);
  const minPrecision = params.minPrecision ?? 0.75;
  const minF1 = params.minF1 ?? 0.7;
  const store = getStore();
  const pattern = (store.botLearnedPatterns || []).find((p) => p.id === params.patternId) || null;
  if (!pattern) {
    return { promoted: false, pattern: null, evaluation, reason: "PATTERN_NOT_FOUND" };
  }
  if (!params.isOwner) {
    return { promoted: false, pattern, evaluation, reason: "OWNER_APPROVAL_REQUIRED" };
  }
  if (evaluation.sampleSize < 4 || evaluation.precision < minPrecision || evaluation.f1Score < minF1) {
    return {
      promoted: false,
      pattern,
      evaluation,
      reason: `EVALUATION_THRESHOLD_NOT_MET (precision=${evaluation.precision}, f1=${evaluation.f1Score})`,
    };
  }
  const prevStatus = pattern.status;
  pattern.status = "APPROVED";
  pattern.reviewedByUserId = params.actorUserId;
  pattern.reviewedAt = new Date().toISOString();
  (pattern as unknown as Record<string, unknown>).previousStatusBeforePromotion = prevStatus;
  (pattern as unknown as Record<string, unknown>).lastEvaluationSummary = {
    precision: evaluation.precision,
    recall: evaluation.recall,
    f1Score: evaluation.f1Score,
    sampleSize: evaluation.sampleSize,
  };
  saveStore();
  return { promoted: true, pattern, evaluation, reason: "PROMOTED_AFTER_EVALUATION" };
}

export function rollbackPromotedPattern(params: {
  patternId: string;
  actorUserId: string;
  isOwner: boolean;
  reason: string;
}): { rolledBack: boolean; pattern: BotLearnedPattern | null; reason: string } {
  if (!params.isOwner) {
    return { rolledBack: false, pattern: null, reason: "OWNER_APPROVAL_REQUIRED" };
  }
  const store = getStore();
  const pattern = (store.botLearnedPatterns || []).find((p) => p.id === params.patternId) || null;
  if (!pattern) {
    return { rolledBack: false, pattern: null, reason: "PATTERN_NOT_FOUND" };
  }
  const prev = (pattern as unknown as Record<string, unknown>).previousStatusBeforePromotion;
  pattern.status = prev === "REJECTED" ? "REJECTED" : "PENDING_REVIEW";
  pattern.reviewedByUserId = params.actorUserId;
  pattern.reviewedAt = new Date().toISOString();
  (pattern as unknown as Record<string, unknown>).rollbackReason = params.reason;
  saveStore();
  return { rolledBack: true, pattern, reason: "ROLLED_BACK" };
}
