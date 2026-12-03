import {
  DEFAULT_EXTERNAL_PROCEDURE_TEMPLATES,
  type ExternalProcedure,
  type ExternalProcedureSettings,
  type ExternalProcedureStage,
  type ExternalProcedureTemplates,
  type ProcedureCancellationReason,
  type ProcedureTimelineEntry,
} from "../shared/types";

export interface ProcedureAttachmentItem {
  id: string;
  docType: string;
  category: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedByUserId: string;
  uploadedByName?: string;
  createdAt: string;
  isHandoverPrimary: boolean;
}

export interface ProcedureTimelineItem extends ProcedureTimelineEntry {
  index: number;
  actorName: string;
  editedByName: string | null;
}

export interface ProcedureSlaInfo {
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
}

export interface DelegateScorecard {
  activeCount: number;
  delayedCount: number;
  unresponsiveCount: number;
  otherAgencyCount: number;
  completedCount: number;
  reliabilityScore: number;
}

export interface EnrichedProcedure extends Omit<ExternalProcedure, "timeline"> {
  candidateCode: string;
  candidateName: string;
  candidateNationality: string;
  candidateProfession: string;
  candidateStatus: string;
  candidateHasOperationalBlock: boolean;
  customerName: string;
  customerIdentifier: string;
  customerHijriDobOrIqamaExpiry?: string | null;
  customerPhone: string | null;
  customerPhoneRaw: string | null;
  customerConsentNotifications: boolean;
  candidateWhatsappPhoneRaw: string | null;
  requestCode: string;
  representativeName: string;
  representativePhone: string | null;
  sla: ProcedureSlaInfo;
  delegateScorecard: DelegateScorecard;
  attachments: ProcedureAttachmentItem[];
  timeline: ProcedureTimelineItem[];
}

export interface ProcedureRbac {
  canView: boolean;
  canUpdateStage: boolean;
  canSendPing: boolean;
  canCompleteHandover: boolean;
  canCancel: boolean;
  canEditRecords: boolean;
  canManageAttachments: boolean;
  canManageTemplates: boolean;
  canManageSettings: boolean;
  canVerifyMusaned?: boolean;
  hideClientPhones: boolean;
  hideFinancialAmounts: boolean;
  countryScopedAccess: boolean;
  delegateCountry: string | null;
}

export interface ProcedureDelegateOption {
  id: string;
  fullName: string;
  phone: string | null;
  roles: string[];
  delegateCountry: string | null;
}

export interface ProcedureKpiCounts {
  active: number;
  overdueSla: number;
  unresponsive: number;
  awaitingHandover: number;
  handedOver: number;
}

export interface ProceduresApiPayload {
  procedures: EnrichedProcedure[];
  settings: ExternalProcedureSettings;
  rbac: ProcedureRbac;
  delegates: ProcedureDelegateOption[];
  kpiCounts: ProcedureKpiCounts;
}

export interface ClientRescuePayload {
  requestId: string;
  lineItemId: string;
  requestCode: string;
  customerName: string;
  customerPhoneRaw: string | null;
  candidateName: string;
  procedureCode: string;
  cancellationReason: ProcedureCancellationReason;
}

export type ProcedurePresetKey =
  | "ALL"
  | "ACTIVE"
  | "OVERDUE_SLA"
  | "UNRESPONSIVE"
  | "AWAITING_HANDOVER"
  | "HANDED_OVER"
  | "CANCELLED_OTHER_AGENCY";

export interface PipelineMilestone {
  key: ExternalProcedureStage;
  labelAr: string;
  labelEn: string;
}

export const PIPELINE_MILESTONES: PipelineMilestone[] = [
  { key: "GOV_AUTH_PENDING", labelAr: "مساند/التفويض", labelEn: "Musaned / Auth" },
  { key: "MEDICAL_CHECK", labelAr: "الفحص الطبي", labelEn: "Medical" },
  { key: "VISA_ISSUED", labelAr: "التأشيرة", labelEn: "Visa" },
  { key: "TICKET_BOOKED", labelAr: "التذكرة", labelEn: "Ticket" },
  { key: "TRAVELLED", labelAr: "المغادرة", labelEn: "Departed" },
  { key: "ARRIVED_PENDING_HANDOVER", labelAr: "الوصول والتسليم", labelEn: "Arrival & Handover" },
];

export const CANCELLATION_REASON_LABELS: Record<
  ProcedureCancellationReason,
  { ar: string; en: string }
> = {
  TRAVELED_OTHER_AGENCY: {
    ar: "سافرت / قُبلت عبر مكتب آخر",
    en: "Traveled / Accepted via Other Agency",
  },
  CANDIDATE_WITHDREW: {
    ar: "اعتذار / انسحاب المرشحة",
    en: "Candidate Withdrew",
  },
  MEDICAL_UNFIT: {
    ar: "عدم اللياقة الطبية",
    en: "Medical Unfit",
  },
  CLIENT_CANCELLED: {
    ar: "إلغاء بطلب العميل",
    en: "Cancelled by Client",
  },
  OTHER: {
    ar: "سبب آخر",
    en: "Other Reason",
  },
};

export const ATTACHMENT_CATEGORY_LABELS: Record<string, { ar: string; en: string }> = {
  GOV_AUTH_PENDING: { ar: "عقد مساند / تفويض", en: "Musaned / Gov Auth" },
  MEDICAL_CHECK: { ar: "نتيجة الفحص الطبي", en: "Medical Result" },
  MEDICAL_FAILED: { ar: "تقرير عدم اللياقة الطبية", en: "Medical Unfit Report" },
  VISA_ISSUED: { ar: "نسخة التأشيرة", en: "Visa Copy" },
  TICKET_BOOKED: { ar: "تذكرة الطيران", en: "Flight Ticket" },
  TRAVELLED: { ar: "إثبات المغادرة", en: "Departure Proof" },
  ARRIVED_PENDING_HANDOVER: { ar: "إثبات الوصول للمطار", en: "Airport Arrival Proof" },
  HANDOVER_MINUTES: { ar: "محضر التسليم الرسمي الموقع", en: "Signed Handover Minutes" },
  MEDICAL: { ar: "مرفق طبي", en: "Medical Document" },
  OTHER: { ar: "مرفق إضافي", en: "Additional Proof" },
};

export function getPipelineProgress(stage: ExternalProcedureStage): {
  currentIndex: number;
  isHandedOver: boolean;
  isMedicalFailed: boolean;
  isCancelled: boolean;
} {
  if (stage === "HANDED_OVER") {
    return { currentIndex: 6, isHandedOver: true, isMedicalFailed: false, isCancelled: false };
  }
  if (stage === "CANCELLED" || stage === "FILE_CANCELLED") {
    return { currentIndex: -1, isHandedOver: false, isMedicalFailed: false, isCancelled: true };
  }
  if (stage === "MEDICAL_FAILED") {
    return { currentIndex: 1, isHandedOver: false, isMedicalFailed: true, isCancelled: false };
  }
  if (stage === "INITIATED" || stage === "GOV_AUTH_PENDING") {
    return { currentIndex: 0, isHandedOver: false, isMedicalFailed: false, isCancelled: false };
  }
  const idx = PIPELINE_MILESTONES.findIndex((m) => m.key === stage);
  return {
    currentIndex: idx >= 0 ? idx : 0,
    isHandedOver: false,
    isMedicalFailed: false,
    isCancelled: false,
  };
}

/**
 * Cleanly formats raw ISO timestamps (e.g. `2026-11-21T09:23:52.266Z`) or date-only strings
 * into human-readable Arabic/English format so raw ISO timestamps never appear in the UI.
 */
export function formatArrivalDateReadable(
  rawDate: string | null | undefined,
  lang: "ar" | "en"
): string {
  if (!rawDate) return "";
  const trimmed = rawDate.trim();
  if (!trimmed) return "";

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return trimmed;
  }

  const hasTimeComponent = /T\d{2}:\d{2}/.test(trimmed) || /\s\d{2}:\d{2}/.test(trimmed);
  const locale = lang === "ar" ? "ar-SA-u-nu-latn" : "en-US";

  try {
    if (hasTimeComponent) {
      return new Intl.DateTimeFormat(locale, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }).format(parsed);
    }
    return new Intl.DateTimeFormat(locale, {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(parsed);
  } catch {
    return parsed.toISOString().slice(0, 10);
  }
}

export function formatFlightAndArrival(
  flightNumber: string | null | undefined,
  arrivalDate: string | null | undefined,
  lang: "ar" | "en"
): { flightCode: string; formattedDate: string; displayText: string; hasAny: boolean } {
  const flightCode = (flightNumber || "").trim();
  const formattedDate = formatArrivalDateReadable(arrivalDate, lang);
  const hasAny = Boolean(flightCode || formattedDate);

  if (!hasAny) {
    return {
      flightCode: "",
      formattedDate: "",
      displayText: "-",
      hasAny: false,
    };
  }

  const flightPart = flightCode
    ? lang === "ar"
      ? `رحلة ${flightCode}`
      : `Flight ${flightCode}`
    : "";

  const displayText =
    flightPart && formattedDate
      ? `${flightPart} · ${formattedDate}`
      : flightPart || formattedDate;

  return {
    flightCode,
    formattedDate,
    displayText,
    hasAny: true,
  };
}

export function formatShortTimestamp(
  iso: string | null | undefined,
  lang: "ar" | "en"
): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(lang === "ar" ? "ar-SA-u-nu-latn" : "en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(d);
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getTemplateForStage(
  templates: ExternalProcedureTemplates | undefined,
  stage: ExternalProcedureStage
): string {
  const t = templates || DEFAULT_EXTERNAL_PROCEDURE_TEMPLATES;
  switch (stage) {
    case "INITIATED":
    case "GOV_AUTH_PENDING":
      return t.GOV_AUTH_PENDING;
    case "MEDICAL_CHECK":
    case "MEDICAL_FAILED":
      return t.MEDICAL_CHECK;
    case "VISA_ISSUED":
      return t.VISA_ISSUED;
    case "TICKET_BOOKED":
      return t.TICKET_BOOKED;
    case "TRAVELLED":
      return t.TRAVELLED;
    case "ARRIVED_PENDING_HANDOVER":
      return t.ARRIVED_PENDING_HANDOVER;
    default:
      return t.GOV_AUTH_PENDING;
  }
}

export function renderProcedureTemplate(
  template: string,
  params: {
    candidateName?: string;
    delegateName?: string;
    procedureCode?: string;
    musanedNo?: string | null;
    visaNo?: string | null;
    flightNo?: string | null;
    customerName?: string;
    requestCode?: string;
    officeName?: string;
  }
): string {
  return template
    .replace(/\{candidateName\}/g, params.candidateName || "-")
    .replace(/\{delegateName\}/g, params.delegateName || "المندوب")
    .replace(/\{procedureCode\}/g, params.procedureCode || "-")
    .replace(/\{musanedNo\}/g, params.musanedNo || "غير مسجل")
    .replace(/\{visaNo\}/g, params.visaNo || "غير مسجل")
    .replace(/\{flightNo\}/g, params.flightNo || "غير مسجل")
    .replace(/\{customerName\}/g, params.customerName || "-")
    .replace(/\{requestCode\}/g, params.requestCode || "-")
    .replace(/\{officeName\}/g, params.officeName || "وسيط التعاون للاستقدام");
}

export function buildSafeWhatsAppHref(
  rawPhone: string | null | undefined,
  message: string
): string | null {
  if (!rawPhone || rawPhone.includes("*")) return null;
  let digits = rawPhone.replace(/[^\d]/g, "");
  if (!digits || digits.length < 8) return null;
  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  } else if (digits.startsWith("05") && digits.length === 10) {
    digits = `966${digits.slice(1)}`;
  } else if (digits.startsWith("5") && digits.length === 9) {
    digits = `966${digits}`;
  }
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function filterProceduresList(
  procedures: EnrichedProcedure[],
  preset: ProcedurePresetKey,
  rawQuery: string
): EnrichedProcedure[] {
  const q = rawQuery.trim().toLowerCase();

  return procedures.filter((p) => {
    // 1. Preset filter
    if (preset === "ACTIVE") {
      if (p.stage === "HANDED_OVER" || p.stage === "CANCELLED" || p.stage === "FILE_CANCELLED") {
        return false;
      }
    } else if (preset === "OVERDUE_SLA") {
      if (p.sla.slaStatus !== "OVERDUE") return false;
    } else if (preset === "UNRESPONSIVE") {
      if (!p.sla.isUnresponsiveEscalated) return false;
    } else if (preset === "AWAITING_HANDOVER") {
      if (p.stage !== "ARRIVED_PENDING_HANDOVER") return false;
    } else if (preset === "HANDED_OVER") {
      if (p.stage !== "HANDED_OVER") return false;
    } else if (preset === "CANCELLED_OTHER_AGENCY") {
      if (
        p.stage !== "FILE_CANCELLED" &&
        p.stage !== "CANCELLED" &&
        p.stage !== "MEDICAL_FAILED" &&
        !p.otherAgencyIncident
      ) {
        return false;
      }
    }

    if (!q) return true;

    // 2. Natural Arabic & English smart intent tokens
    if (
      q.includes("متأخر") ||
      q.includes("تأخير") ||
      q.includes("overdue") ||
      q.includes("delayed") ||
      q.includes("sla")
    ) {
      if (p.sla.slaStatus === "OVERDUE") return true;
    }
    if (
      q.includes("لا يرد") ||
      q.includes("تصعيد") ||
      q.includes("unresponsive") ||
      q.includes("escalat")
    ) {
      if (p.sla.isUnresponsiveEscalated) return true;
    }
    if (
      q.includes("بانتظار محضر") ||
      q.includes("بانتظار التسليم") ||
      q.includes("وصل") ||
      q.includes("handover")
    ) {
      if (p.stage === "ARRIVED_PENDING_HANDOVER") return true;
    }
    if (
      q.includes("سافرت") ||
      q.includes("مكتب آخر") ||
      q.includes("ملغ") ||
      q.includes("other agency") ||
      q.includes("cancel")
    ) {
      if (
        p.stage === "FILE_CANCELLED" ||
        p.stage === "CANCELLED" ||
        p.otherAgencyIncident
      ) {
        return true;
      }
    }
    if (q.includes("تم التسليم") || q.includes("مسلم") || q.includes("handed")) {
      if (p.stage === "HANDED_OVER") return true;
    }
    if (q.includes("فحص طبي") || q.includes("غير لائق") || q.includes("medical")) {
      if (p.stage === "MEDICAL_CHECK" || p.stage === "MEDICAL_FAILED") return true;
    }

    // 3. Direct field substring match across codes, numbers, and names
    const haystack = [
      p.code,
      p.requestCode,
      p.musanedContractNo || "",
      p.visaNumber || "",
      p.flightNumber || "",
      p.candidateName,
      p.candidateCode,
      p.candidateNationality,
      p.candidateProfession,
      p.customerName,
      p.representativeName,
    ]
      .join(" ")
      .toLowerCase();

    return haystack.includes(q);
  });
}
