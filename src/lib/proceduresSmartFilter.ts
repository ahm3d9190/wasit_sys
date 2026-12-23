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
  MUSANED_REPORT: { ar: "تقرير مساند الجاهز", en: "Musaned Report" },
  MUSANED_CONTRACT: { ar: "عقد مساند", en: "Musaned Contract" },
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

export const SEQUENTIAL_STAGE_ORDER: ExternalProcedureStage[] = [
  "GOV_AUTH_PENDING",
  "MEDICAL_CHECK",
  "VISA_ISSUED",
  "TICKET_BOOKED",
  "TRAVELLED",
  "ARRIVED_PENDING_HANDOVER",
];

/**
 * Deterministic smart classifier for External Procedure attachments
 * (matches Protected Vault classifier speed & reliability).
 */
export function classifyProcedureAttachment(
  fileName: string,
  mimeType = "",
  fallbackCategory = "OTHER"
): { category: string; matched: boolean; confidence: "HIGH" | "LOW" } {
  const name = (fileName || "").toLowerCase();
  const mime = (mimeType || "").toLowerCase();
  void mime;

  if (/(unfit|failed|مرفوض|غير\s*لائق|راسب.*طبي)/i.test(name)) {
    return { category: "MEDICAL_FAILED", matched: true, confidence: "HIGH" };
  }
  if (/(handover|delivery|receipt|محضر|تسليم|استلام)/i.test(name)) {
    return { category: "HANDOVER_MINUTES", matched: true, confidence: "HIGH" };
  }
  if (/(musaned|مساند|wakala|delegation|تفويض|وكالة|وكاله|tawfeed|توثيق|contract|عقد)/i.test(name)) {
    if (/(report|تقرير|pdf|ready|جاهز)/i.test(name)) {
      return { category: "MUSANED_REPORT", matched: true, confidence: "HIGH" };
    }
    return { category: "GOV_AUTH_PENDING", matched: true, confidence: "HIGH" };
  }
  if (/(medical|gamca|wafid|health|lab|fit|فحص|طبي|مختبر|تحليل|مستشفى|عيادة|لائق)/i.test(name)) {
    return { category: "MEDICAL_CHECK", matched: true, confidence: "HIGH" };
  }
  if (/(visa|evisa|e-visa|تأشيرة|تاشيرة|فيزا|تاشيره)/i.test(name)) {
    return { category: "VISA_ISSUED", matched: true, confidence: "HIGH" };
  }
  if (/(boarding|departure|exit|بوردنق|صعود|مغادرة|مغادره|خروج)/i.test(name)) {
    return { category: "TRAVELLED", matched: true, confidence: "HIGH" };
  }
  if (/(ticket|itinerary|booking|flight|pnr|eticket|تذكرة|تذكره|حجز|طيران|رحلة|رحله)/i.test(name)) {
    return { category: "TICKET_BOOKED", matched: true, confidence: "HIGH" };
  }
  if (/(arrival|airport|stamp|وصول|مطار|ختم)/i.test(name)) {
    return { category: "ARRIVED_PENDING_HANDOVER", matched: true, confidence: "HIGH" };
  }
  return { category: fallbackCategory, matched: false, confidence: "LOW" };
}

export interface StageTaskGuide {
  titleAr: string;
  titleEn: string;
  tasksAr: string[];
  tasksEn: string[];
  quickNotesAr: string[];
  quickNotesEn: string[];
  expectedDocCategory: string;
}

export const STAGE_TASK_GUIDES: Partial<Record<ExternalProcedureStage, StageTaskGuide>> = {
  GOV_AUTH_PENDING: {
    titleAr: "مهام مرحلة مساند / التفويض",
    titleEn: "Musaned & Authorization Tasks",
    tasksAr: [
      "توثيق رقم عقد مساند أو رفع تقرير مساند جاهز (بدون اشتراط رقم الهوية).",
      "التأكد من اعتماد التفويض الإلكتروني ومطابقة اسم المرشح والجواز.",
    ],
    tasksEn: [
      "Record Musaned contract number or upload a ready Musaned report (ID optional).",
      "Verify electronic authorization and candidate passport details.",
    ],
    quickNotesAr: [
      "تم توثيق عقد مساند واعتماد التفويض",
      "تم استلام ورفع تقرير مساند الجاهز",
      "بانتظار اعتماد التفويض من منصة مساند",
    ],
    quickNotesEn: [
      "Musaned contract verified and authorized",
      "Ready Musaned report received and uploaded",
      "Awaiting authorization approval on Musaned",
    ],
    expectedDocCategory: "MUSANED_REPORT",
  },
  MEDICAL_CHECK: {
    titleAr: "مهام مرحلة الفحص الطبي",
    titleEn: "Medical Examination Tasks",
    tasksAr: [
      "إحالة المرشح للمركز الطبي المعتمد (Wafid / Gamca).",
      "مطابقة نتيجة الفحص مع رقم جواز السفر وإرفاق تقرير اللياقة الطبية.",
    ],
    tasksEn: [
      "Refer candidate to an accredited medical center (Wafid / Gamca).",
      "Match result against passport details and attach the medical report.",
    ],
    quickNotesAr: [
      "تم إحالة المرشح للمركز الطبي المعتمد",
      "صدرت نتيجة الفحص الطبي — لائق طبياً",
      "بانتظار ظهور نتيجة الفحص الطبي",
    ],
    quickNotesEn: [
      "Candidate referred to accredited medical center",
      "Medical check passed — FIT",
      "Awaiting medical test results",
    ],
    expectedDocCategory: "MEDICAL_CHECK",
  },
  MEDICAL_FAILED: {
    titleAr: "مهام حالة عدم اللياقة الطبية",
    titleEn: "Medical Unfit Handling Tasks",
    tasksAr: [
      "إرفاق تقرير عدم اللياقة الطبية الرسمي.",
      "تسجيل أي رسوم فحص مدفوعة (إن وجدت) وتنبيه العميل لترشيح بديل.",
    ],
    tasksEn: [
      "Attach the official medical unfit report.",
      "Record any sunk medical fee (if applicable) and prepare a replacement.",
    ],
    quickNotesAr: [
      "غير لائق طبياً وفق التقرير المرفق — جاري ترشيح بديل للعميل",
    ],
    quickNotesEn: [
      "Medically unfit per attached report — replacement in progress",
    ],
    expectedDocCategory: "MEDICAL_FAILED",
  },
  VISA_ISSUED: {
    titleAr: "مهام مرحلة إصدار التأشيرة",
    titleEn: "Visa Issuance Tasks",
    tasksAr: [
      "إدخال رقم التأشيرة الصادرة والتأكد من مطابقة المهنة والجنسية.",
      "إرفاق صورة التأشيرة للتحقق والاعتماد قبل حجز التذكرة.",
    ],
    tasksEn: [
      "Enter the issued visa number and verify profession and nationality.",
      "Attach a copy of the visa before proceeding to ticket booking.",
    ],
    quickNotesAr: [
      "تم إصدار التأشيرة ومطابقة البيانات بنجاح",
      "تم رفع نسخة التأشيرة والتجهيز لحجز التذكرة",
    ],
    quickNotesEn: [
      "Visa issued and details verified",
      "Visa copy uploaded and ready for ticket booking",
    ],
    expectedDocCategory: "VISA_ISSUED",
  },
  TICKET_BOOKED: {
    titleAr: "مهام مرحلة حجز تذكرة السفر",
    titleEn: "Flight Ticket Booking Tasks",
    tasksAr: [
      "إدخال رقم الرحلة وتاريخ ووقت الوصول المتوقع بدقة.",
      "إرفاق تذكرة الطيران وإبلاغ العميل والمرشح بموعد السفر.",
    ],
    tasksEn: [
      "Enter flight number and exact expected arrival date/time.",
      "Attach the flight ticket and notify client & candidate.",
    ],
    quickNotesAr: [
      "تم حجز وتأكيد تذكرة السفر وإبلاغ جميع الأطراف",
      "تم رفع نسخة التذكرة — بانتظار موعد المغادرة",
    ],
    quickNotesEn: [
      "Flight ticket booked and confirmed with all parties",
      "Ticket uploaded — awaiting departure",
    ],
    expectedDocCategory: "TICKET_BOOKED",
  },
  TRAVELLED: {
    titleAr: "مهام مرحلة المغادرة والسفر",
    titleEn: "Departure & Travel Tasks",
    tasksAr: [
      "تأكيد صعود المرشح للطائرة وإرفاق بطاقة الصعود (Boarding Pass).",
      "تحديث موعد الوصول إن طرأ تغيير وإشعار العميل للاستعداد للاستقبال.",
    ],
    tasksEn: [
      "Confirm boarding and attach the boarding pass / departure proof.",
      "Update arrival time if changed and notify the client.",
    ],
    quickNotesAr: [
      "تمت المغادرة بنجاح وتأكيد صعود المرشح للطائرة",
      "المرشح في طريقه إلى المملكة وفق موعد الرحلة المحدد",
    ],
    quickNotesEn: [
      "Departure confirmed and candidate boarded the flight",
      "Candidate en route per scheduled flight",
    ],
    expectedDocCategory: "TRAVELLED",
  },
  ARRIVED_PENDING_HANDOVER: {
    titleAr: "مهام مرحلة الوصول والتسليم",
    titleEn: "Arrival & Handover Preparation Tasks",
    tasksAr: [
      "توثيق الوصول الفعلي للمطار وتأكيد إثبات الوصول.",
      "التحقق من الجواز والمستندات تمهيداً لفتح بوابة التسليم الرسمي.",
    ],
    tasksEn: [
      "Record actual airport arrival and verify arrival proof.",
      "Check passport and documents ahead of the Official Handover Gate.",
    ],
    quickNotesAr: [
      "وصل المرشح للمطار بسلام وتم التحقق من إثبات الوصول",
      "جاهز لتنفيذ محضر التسليم الرسمي للعميل",
    ],
    quickNotesEn: [
      "Candidate arrived safely and arrival proof verified",
      "Ready to complete official handover minutes",
    ],
    expectedDocCategory: "ARRIVED_PENDING_HANDOVER",
  },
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
