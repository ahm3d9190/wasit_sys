import {
  DEFAULT_EXTERNAL_PROCEDURE_FEATURES,
  DEFAULT_EXTERNAL_PROCEDURE_SLA_DAYS,
  DEFAULT_EXTERNAL_PROCEDURE_TEMPLATES,
  type ExternalProcedure,
  type ExternalProcedureSettings,
} from "../../src/shared/types.ts";
import { getStore } from "../store.ts";

export const PROCEDURE_STAGE_AR: Record<string, string> = {
  INITIATED: "بدء الإجراء",
  GOV_AUTH_PENDING: "بانتظار التفويض الحكومي / مساند",
  MEDICAL_CHECK: "الفحص الطبي",
  MEDICAL_FAILED: "فشل الفحص الطبي",
  VISA_ISSUED: "صدور التأشيرة",
  TICKET_BOOKED: "حجز التذكرة",
  TRAVELLED: "غادر في طريقه للمملكة",
  ARRIVED_PENDING_HANDOVER: "وصل وبانتظار التسليم",
  HANDED_OVER: "تم التسليم الرسمي",
  FILE_CANCELLED: "إلغاء الملف أو المرشحة",
  CANCELLED: "ملغي",
};

export const PROCEDURE_STAGE_EN: Record<string, string> = {
  INITIATED: "Initiated",
  GOV_AUTH_PENDING: "Gov / Musaned Authorization",
  MEDICAL_CHECK: "Medical Check",
  MEDICAL_FAILED: "Medical Failed",
  VISA_ISSUED: "Visa Issued",
  TICKET_BOOKED: "Ticket Booked",
  TRAVELLED: "Travelled",
  ARRIVED_PENDING_HANDOVER: "Arrived — Pending Handover",
  HANDED_OVER: "Handed Over",
  FILE_CANCELLED: "Cancel File / Candidate",
  CANCELLED: "Cancelled",
};

export function getExternalProcedureSettings(
  store: ReturnType<typeof getStore>
): ExternalProcedureSettings {
  const saved = store.office.settings.externalProcedureSettings;
  return {
    features: {
      ...DEFAULT_EXTERNAL_PROCEDURE_FEATURES,
      ...(saved?.features || {}),
    },
    slaDays: {
      ...DEFAULT_EXTERNAL_PROCEDURE_SLA_DAYS,
      ...(saved?.slaDays || {}),
    },
    templates: {
      ...DEFAULT_EXTERNAL_PROCEDURE_TEMPLATES,
      ...(saved?.templates || {}),
    },
  };
}

export function getProcedureStageEnteredAt(proc: ExternalProcedure): string {
  if (proc.stageEnteredAt) return proc.stageEnteredAt;
  const matchingStageEntry = proc.timeline.find(
    (entry) =>
      entry.stage === proc.stage &&
      (!entry.entryType || entry.entryType === "STAGE_UPDATE" || entry.entryType === "HANDOVER")
  );
  return matchingStageEntry?.timestamp || proc.updatedAt || proc.createdAt;
}

export function computeProcedureSlaMetrics(
  proc: ExternalProcedure,
  settings: ExternalProcedureSettings,
  nowMs = Date.now()
): {
  stageEnteredAt: string;
  stageAgeHours: number;
  stageAgeDays: number;
  slaLimitDays: number;
  slaStatus: "OK" | "WARNING" | "OVERDUE" | "CLOSED";
  pingCountInStage: number;
  lastPingAt: string | null;
  firstPingInStageAt: string | null;
  hoursSinceFirstPing: number;
  isUnresponsiveEscalated: boolean;
} {
  const stageEnteredAt = getProcedureStageEnteredAt(proc);
  const enteredMs = new Date(stageEnteredAt).getTime() || nowMs;
  const stageAgeHours = Math.max(0, Math.floor((nowMs - enteredMs) / 3_600_000));
  const stageAgeDays = Math.floor(stageAgeHours / 24);

  const isClosed =
    proc.stage === "HANDED_OVER" ||
    proc.stage === "CANCELLED" ||
    proc.stage === "FILE_CANCELLED";

  const slaKey = proc.stage as keyof typeof settings.slaDays;
  const slaLimitDays =
    typeof settings.slaDays[slaKey] === "number" && settings.slaDays[slaKey] > 0
      ? settings.slaDays[slaKey]
      : 4;

  let slaStatus: "OK" | "WARNING" | "OVERDUE" | "CLOSED" = "CLOSED";
  if (!isClosed) {
    const limitHours = slaLimitDays * 24;
    if (stageAgeHours >= limitHours) {
      slaStatus = "OVERDUE";
    } else if (stageAgeHours >= Math.max(12, Math.floor(limitHours * 0.7))) {
      slaStatus = "WARNING";
    } else {
      slaStatus = "OK";
    }
  }

  const pingsInStage = (proc.followUpPings || []).filter(
    (ping) =>
      ping.stageAtPing === proc.stage &&
      new Date(ping.sentAt).getTime() >= enteredMs - 60_000
  );
  const sortedPings = [...pingsInStage].sort(
    (a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime()
  );
  const firstPingInStageAt = sortedPings.length > 0 ? sortedPings[0].sentAt : null;
  const lastPingAt =
    sortedPings.length > 0 ? sortedPings[sortedPings.length - 1].sentAt : null;
  const hoursSinceFirstPing = firstPingInStageAt
    ? Math.max(0, Math.floor((nowMs - new Date(firstPingInStageAt).getTime()) / 3_600_000))
    : 0;

  const isUnresponsiveEscalated =
    !isClosed &&
    settings.features.smartPingEscalationEnabled &&
    sortedPings.length >= 2 &&
    (hoursSinceFirstPing >= 24 || stageAgeHours >= 24);

  return {
    stageEnteredAt,
    stageAgeHours,
    stageAgeDays,
    slaLimitDays,
    slaStatus,
    pingCountInStage: sortedPings.length,
    lastPingAt,
    firstPingInStageAt,
    hoursSinceFirstPing,
    isUnresponsiveEscalated,
  };
}

export function computeDelegateScorecard(
  store: ReturnType<typeof getStore>,
  delegateUserId: string,
  settings: ExternalProcedureSettings,
  nowMs = Date.now()
): {
  activeCount: number;
  delayedCount: number;
  unresponsiveCount: number;
  otherAgencyCount: number;
  completedCount: number;
  reliabilityScore: number;
} {
  const mine = store.procedures.filter((p) => p.representativeUserId === delegateUserId);
  let activeCount = 0;
  let delayedCount = 0;
  let unresponsiveCount = 0;
  let otherAgencyCount = 0;
  let completedCount = 0;

  for (const p of mine) {
    if (p.otherAgencyIncident || p.cancellationReason === "TRAVELED_OTHER_AGENCY") {
      otherAgencyCount += 1;
    }
    if (p.stage === "HANDED_OVER") {
      completedCount += 1;
      continue;
    }
    if (p.stage === "CANCELLED" || p.stage === "FILE_CANCELLED") {
      continue;
    }
    activeCount += 1;
    const sla = computeProcedureSlaMetrics(p, settings, nowMs);
    if (sla.slaStatus === "OVERDUE") delayedCount += 1;
    if (sla.isUnresponsiveEscalated) unresponsiveCount += 1;
  }

  const penalty = delayedCount * 12 + unresponsiveCount * 20 + otherAgencyCount * 25;
  const reliabilityScore = Math.max(15, Math.min(100, 100 - penalty));

  return {
    activeCount,
    delayedCount,
    unresponsiveCount,
    otherAgencyCount,
    completedCount,
    reliabilityScore,
  };
}

