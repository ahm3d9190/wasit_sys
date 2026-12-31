import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { AiAuthActor } from "../ai/rbacPolicy.ts";
import { getActiveStorageDir } from "../store.ts";
import { BOT_TOOL_HANDLER_CLASSIFICATION, WASIT_BOT_TOOL_CATALOG } from "./wasitBotTools.ts";
import { queryBotInternalLog } from "./wasitBotV3Engine.ts";
import { getWalLifecycleStats } from "./wasitEventEngine.ts";
import { getSupervisorHealthSnapshot } from "./wasitLivingSupervisor.ts";

export type EngineeringIssueCategory =
  | "DEAD_LETTER_GROWTH"
  | "SLOW_INTELLIGENCE_CYCLE"
  | "UNIMPLEMENTED_TOOL_CATALOG"
  | "STALE_WAL"
  | "WORKER_INSTABILITY"
  | "INTERNAL_ERROR_SPIKE";

export type EngineeringSeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface EngineeringDiagnosticIssue {
  id: string;
  category: EngineeringIssueCategory;
  severity: EngineeringSeverity;
  titleAr: string;
  summary: string;
  evidence: string[];
  suggestedTargetFiles: string[];
}

export type EngineeringProposalStatus =
  | "PENDING_OWNER_REVIEW"
  | "APPROVED_FOR_MANUAL_APPLY"
  | "REJECTED";

export interface EngineeringProposal {
  id: string;
  issueCategory: EngineeringIssueCategory;
  severity: EngineeringSeverity;
  title: string;
  rationale: string;
  targetFiles: string[];
  proposedPatchPreview: string;
  rollbackPlan: string;
  verificationChecklist: string[];
  status: EngineeringProposalStatus;
  autoApplied: false;
  createdAt: string;
  createdBy: string;
  reviewedAt?: string | null;
  reviewedByUserId?: string | null;
  reviewNote?: string | null;
}

const FORBIDDEN_TARGET_PATTERNS = [
  /auth/i,
  /rbac/i,
  /security/i,
  /taxCalculator/i,
  /finance/i,
  /ledger/i,
  /approvalEngine/i,
  /store\.ts$/i,
  /\.env/i,
];

const IMPLEMENTED_LEGACY_TOOLS = new Set([
  "search_candidates",
  "get_candidate_summary",
  "compare_candidates",
  "search_requests",
  "recommend_candidates_for_request",
  "search_customers",
  "list_procedures_status",
  "get_interviews_schedule",
  "get_finance_summary",
  "list_my_reminders_alerts",
  "draft_customer_message",
  "propose_create_reminder",
  "propose_add_customer_interaction",
  "propose_update_procedure_stage",
  "propose_adjust_request_quantity",
]);

function getProposalsFilePath(): string {
  return path.join(getActiveStorageDir(), "engineering_proposals.json");
}

function readProposals(): EngineeringProposal[] {
  const filePath = getProposalsFilePath();
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as EngineeringProposal[]) : [];
  } catch {
    return [];
  }
}

function writeProposals(proposals: EngineeringProposal[]): void {
  const filePath = getProposalsFilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(proposals.slice(0, 200), null, 2), "utf8");
}

export function assertSafeEngineeringTargetFiles(files: string[]): void {
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error("Engineering proposal must specify at least one target file.");
  }
  for (const file of files) {
    for (const pattern of FORBIDDEN_TARGET_PATTERNS) {
      if (pattern.test(file)) {
        throw new Error(
          `FORBIDDEN_TARGET_DOMAIN: Engineering Agent cannot propose patches touching '${file}' (auth/RBAC/security/financial/store rules are protected).`
        );
      }
    }
  }
}

/**
 * Read-only diagnostic inspection of live supervisor health, WAL lifecycle,
 * internal bot logs, and tool catalog coverage. Never mutates production state.
 */
export function runEngineeringDiagnostics(): {
  scannedAt: string;
  issues: EngineeringDiagnosticIssue[];
  metrics: {
    deadLetterEvents: number;
    walSizeBytes: number;
    intelligenceCycleLatencyMs: number;
    unimplementedCatalogTools: number;
    degradedWorkers: number;
    recentInternalFailures: number;
  };
} {
  const health = getSupervisorHealthSnapshot();
  const walStats = getWalLifecycleStats();
  const internalLogs = queryBotInternalLog({ status: "FAILED", limit: 100 });
  const issues: EngineeringDiagnosticIssue[] = [];

  // 1. Dead-letter queue growth
  const deadLetterEvents = health.observability.deadLetterEvents;
  if (deadLetterEvents > 0) {
    issues.push({
      id: `eng-dlq-${deadLetterEvents}`,
      category: "DEAD_LETTER_GROWTH",
      severity: deadLetterEvents >= 10 ? "HIGH" : "MEDIUM",
      titleAr: "نمو طابور الأحداث المتعثرة (Dead-Letter)",
      summary: `Detected ${deadLetterEvents} event(s) in eventDeadLetters requiring transport inspection or replay.`,
      evidence: [`deadLetterEvents=${deadLetterEvents}`, `failedEvents=${health.observability.failedEvents}`],
      suggestedTargetFiles: ["server/services/wasitEventEngine.ts"],
    });
  }

  // 2. Slow Central Intelligence cycle
  const cycleLatency = health.observability.intelligenceCycleLatencyMs || 0;
  if (cycleLatency > 500) {
    issues.push({
      id: `eng-slow-ci-${cycleLatency}`,
      category: "SLOW_INTELLIGENCE_CYCLE",
      severity: cycleLatency > 2000 ? "HIGH" : "MEDIUM",
      titleAr: "بطء دورة الذكاء التنفيذي",
      summary: `Central Intelligence cycle latency reached ${cycleLatency}ms (threshold: 500ms).`,
      evidence: [`intelligenceCycleLatencyMs=${cycleLatency}`],
      suggestedTargetFiles: ["server/services/wasitLivingSupervisor.ts"],
    });
  }

  // 3. Stale or oversized WAL
  const walSizeBytes = health.observability.walHealth.sizeBytes;
  if (walSizeBytes > 5 * 1024 * 1024 || (walStats.sizeBytes > 1024 * 1024 && walStats.checkpoint.segments.length === 0)) {
    issues.push({
      id: `eng-wal-${walSizeBytes}`,
      category: "STALE_WAL",
      severity: walSizeBytes > 5 * 1024 * 1024 ? "HIGH" : "LOW",
      titleAr: "تضخم سجل الأحداث (WAL) دون أرشفة",
      summary: `WAL file size is ${walSizeBytes} bytes with ${walStats.checkpoint.segments.length} archive segments.`,
      evidence: [`walSizeBytes=${walSizeBytes}`, `archiveSegments=${walStats.checkpoint.segments.length}`],
      suggestedTargetFiles: ["server/services/wasitEventEngine.ts"],
    });
  }

  // 4. Unimplemented catalog tools
  const missingTools = WASIT_BOT_TOOL_CATALOG.filter(
    (t) => !BOT_TOOL_HANDLER_CLASSIFICATION[t.name] && !IMPLEMENTED_LEGACY_TOOLS.has(t.name)
  ).map((t) => t.name);
  if (missingTools.length > 0) {
    issues.push({
      id: `eng-tools-${missingTools.length}`,
      category: "UNIMPLEMENTED_TOOL_CATALOG",
      severity: missingTools.length > 15 ? "HIGH" : "MEDIUM",
      titleAr: "أدوات مسجلة في الكتالوج بدون معالج تنفيذي",
      summary: `${missingTools.length} of ${WASIT_BOT_TOOL_CATALOG.length} cataloged tools currently fall through to TOOL_NOT_IMPLEMENTED.`,
      evidence: missingTools.slice(0, 10),
      suggestedTargetFiles: ["server/services/wasitBotTools.ts"],
    });
  }

  // 5. Degraded supervisor workers
  const degradedWorkers = health.workers.filter((w) => w.status === "STALLED" || w.status === "RECOVERING");
  if (degradedWorkers.length > 0) {
    issues.push({
      id: `eng-workers-${degradedWorkers.length}`,
      category: "WORKER_INSTABILITY",
      severity: degradedWorkers.some((w) => w.status === "STALLED") ? "CRITICAL" : "HIGH",
      titleAr: "تعثر أو إعادة تشغيل عمال الخلفية",
      summary: `${degradedWorkers.length} supervisor worker(s) in STALLED/RECOVERING state.`,
      evidence: degradedWorkers.map((w) => `${w.workerId}:${w.status}(failures=${w.consecutiveFailures})`),
      suggestedTargetFiles: ["server/services/wasitLivingSupervisor.ts"],
    });
  }

  // 6. Internal error spike
  if (internalLogs.length >= 5) {
    issues.push({
      id: `eng-logs-${internalLogs.length}`,
      category: "INTERNAL_ERROR_SPIKE",
      severity: "MEDIUM",
      titleAr: "ارتفاع أخطاء التنفيذ الداخلية للمساعد",
      summary: `Found ${internalLogs.length} recent FAILED entries in botInternalLog.`,
      evidence: internalLogs.slice(0, 5).map((l) => `${l.eventCategory}:${l.summaryAr}`),
      suggestedTargetFiles: ["server/services/wasitBotV3Engine.ts"],
    });
  }

  return {
    scannedAt: new Date().toISOString(),
    issues,
    metrics: {
      deadLetterEvents,
      walSizeBytes,
      intelligenceCycleLatencyMs: cycleLatency,
      unimplementedCatalogTools: missingTools.length,
      degradedWorkers: degradedWorkers.length,
      recentInternalFailures: internalLogs.length,
    },
  };
}

/**
 * Creates an isolated, non-auto-applying patch proposal for explicit Owner review.
 */
export function createIsolatedEngineeringProposal(
  input: {
    issueCategory: EngineeringIssueCategory;
    severity: EngineeringSeverity;
    title: string;
    rationale: string;
    targetFiles: string[];
    proposedPatchPreview: string;
    rollbackPlan: string;
    verificationChecklist?: string[];
  },
  actor: Pick<AiAuthActor, "userId" | "userName">
): EngineeringProposal {
  assertSafeEngineeringTargetFiles(input.targetFiles);

  if (!input.title.trim() || !input.proposedPatchPreview.trim()) {
    throw new Error("Proposal title and proposedPatchPreview are required.");
  }

  const proposals = readProposals();
  const proposal: EngineeringProposal = {
    id: `eng-prop-${crypto.randomUUID().slice(0, 10)}`,
    issueCategory: input.issueCategory,
    severity: input.severity,
    title: input.title.trim(),
    rationale: input.rationale.trim(),
    targetFiles: [...input.targetFiles],
    proposedPatchPreview: input.proposedPatchPreview,
    rollbackPlan: input.rollbackPlan.trim() || "Revert proposed patch commit before deployment.",
    verificationChecklist: input.verificationChecklist || ["npm run lint", "Relevant verify-*.ts suite"],
    status: "PENDING_OWNER_REVIEW",
    autoApplied: false,
    createdAt: new Date().toISOString(),
    createdBy: actor.userId,
    reviewedAt: null,
    reviewedByUserId: null,
    reviewNote: null,
  };

  proposals.unshift(proposal);
  writeProposals(proposals);
  return proposal;
}

export function listEngineeringProposals(status?: EngineeringProposalStatus): EngineeringProposal[] {
  return readProposals().filter((p) => !status || p.status === status);
}

export function reviewEngineeringProposal(
  proposalId: string,
  decision: "APPROVED_FOR_MANUAL_APPLY" | "REJECTED",
  note: string | undefined,
  actor: Pick<AiAuthActor, "userId" | "isOwner">
): EngineeringProposal {
  if (!actor.isOwner) {
    throw new Error("مراجعة واعتماد المقترحات الهندسية مقصور على مالك المكتب فقط (Owner-only).");
  }
  const proposals = readProposals();
  const prop = proposals.find((p) => p.id === proposalId);
  if (!prop) {
    throw new Error(`Engineering proposal '${proposalId}' not found.`);
  }
  prop.status = decision;
  prop.reviewedAt = new Date().toISOString();
  prop.reviewedByUserId = actor.userId;
  prop.reviewNote = note ? note.slice(0, 400) : null;
  writeProposals(proposals);
  return prop;
}
