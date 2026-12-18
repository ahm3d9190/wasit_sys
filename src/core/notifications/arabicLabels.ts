/**
 * Shared Arabic localization & sanitizer for WASIT Notifications, Reminders & Outbound Dispatch Queue.
 * Ensures zero raw English enum or template codes leak into Arabic UI messages.
 */

export const ARABIC_ENUM_LABELS: Record<string, string> = {
  // Interview statuses
  SCHEDULED: "مجدولة",
  RESCHEDULED: "أُعيد جدولتها",
  PENDING_DECISION: "بانتظار قرار العميل",
  COMPLETED_ACCEPTED: "مقبول مبدئياً",
  COMPLETED_REJECTED: "مرفوض",
  NO_SHOW: "عدم حضور",
  CANDIDATE_WITHDREW: "انسحاب المرشح",
  CANCELLED: "ملغاة",

  // Outbound template codes
  INTERVIEW_REMINDER: "تذكير موعد مقابلة",
  INTERVIEW_SCHEDULED: "تأكيد جدولة مقابلة",
  INTERVIEW_RESCHEDULED: "إشعار إعادة جدولة مقابلة",
  INTERVIEW_FOLLOWUP: "متابعة قرار المقابلة",
  ARRIVAL_NOTICE: "إشعار وصول عامل",
  HANDOVER_NOTICE: "إشعار جاهزية التسليم",
  HANDOVER_READY: "جاهز للتسليم",
  STAGE_UPDATE: "تحديث مرحلة إجراء خارجي",
  DELEGATE_PING: "تذكير متابعة للمندوب",
  DELAY_ALERT: "تنبيه تأخر إجراء (SLA)",
  CANDIDATE_OFFER: "عرض مرشح جديد للعميل",
  OFFER_EXPIRING: "تنبيه قرب انتهاء عرض مرشح",
  PAYMENT_REMINDER: "تذكير سداد فاتورة",
  PAYMENT_OVERDUE: "تنبيه فاتورة متأخرة",
  INVOICE_ISSUED: "إشعار إصدار فاتورة",
  RECEIPT_ISSUED: "إشعار سند قبض",
  REMINDER_DUE: "موعد تذكير يدوي",
  SUPPORT_ALERT: "تنبيه تذكرة دعم فني",

  // External procedure stages
  INITIATED: "بدء الإجراء الخارجي",
  GOV_AUTH_PENDING: "بانتظار التفويض الحكومي",
  MEDICAL_CHECK: "الفحص الطبي",
  MEDICAL_FAILED: "فشل الفحص الطبي",
  VISA_ISSUED: "تم إصدار التأشيرة",
  TICKET_BOOKED: "تم حجز التذكرة",
  TRAVELLED: "تم السفر",
  ARRIVED_PENDING_HANDOVER: "وصل وبانتظار التسليم",
  HANDED_OVER: "تم التسليم الرسمي",
  FILE_CANCELLED: "تم إلغاء الملف",

  // Offers & Requests
  OFFERED: "معروض على العميل",
  INTERVIEW_SCHEDULED_OFFER: "مقابلة مجدولة",
  ACCEPTED_BY_CUSTOMER: "مقبول من العميل",
  REJECTED_BY_CUSTOMER: "مرفوض من العميل",
  AUTO_SUPERSEDED: "ملغى تلقائياً لقبول مرشح آخر",
  EXPIRED: "منتهي الصلاحية",
  CANCELLED_AFTER_ACCEPTANCE: "ملغى بعد القبول",
  PARTIALLY_FULFILLED: "مكتمل جزئياً",
  IN_PROGRESS: "قيد التنفيذ",
  COMPLETED: "مكتمل",
  OPEN: "مفتوح",

  // Invoices & Finance
  PARTIALLY_PAID: "مدفوعة جزئياً",
  ISSUED: "صادرة",
  PAID: "مدفوعة بالكامل",
  REFUNDED: "مستردة",
  VOIDED: "ملغاة",
  DRAFT: "مسودة",

  // Outbox statuses
  PENDING: "قيد الانتظار",
  PROCESSING: "جارٍ الإرسال",
  SENT: "تم الإرسال",
  FAILED: "فشل الإرسال",
  DEAD_LETTER: "تعذر نهائياً",

  // Channels
  WHATSAPP: "واتساب",
  SMS: "رسالة نصية (SMS)",
  IN_APP: "إشعار داخلي",

  // Reminder recurrence & priority
  ONCE: "مرة واحدة",
  DAILY: "يومي",
  WEEKLY: "أسبوعي",
  MONTHLY: "شهري",
  NORMAL: "عادي",
  IMPORTANT: "مهم",
  URGENT: "عاجل",
  HIGH: "عالي",
  MEDIUM: "متوسط",
  LOW: "منخفض",
};

const SORTED_TOKEN_KEYS = Object.keys(ARABIC_ENUM_LABELS).sort((a, b) => b.length - a.length);
const RAW_TOKEN_REGEX = new RegExp(`\\b(${SORTED_TOKEN_KEYS.join("|")})\\b`, "g");

/**
 * Translates a single status, template, or enum code into clean Arabic.
 */
export function translateCodeToArabic(code: string | null | undefined, fallback?: string): string {
  const key = (code || "").trim().toUpperCase();
  if (!key) return fallback || "";
  if (ARABIC_ENUM_LABELS[key]) return ARABIC_ENUM_LABELS[key];
  return fallback || code || "";
}

/**
 * Replaces any raw UPPERCASE_ENUM_TOKEN embedded inside Arabic notification titles/bodies
 * with its proper Arabic label, while leaving record codes (REQ-2026-0001, CND-0001, INV-0001) untouched.
 */
export function sanitizeArabicNotificationText(text: string | null | undefined): string {
  if (!text) return "";
  return text.replace(RAW_TOKEN_REGEX, (match) => ARABIC_ENUM_LABELS[match] || match);
}

export function getOutboxTemplateLabelAr(templateCode: string | null | undefined): string {
  const clean = (templateCode || "").trim().toUpperCase();
  if (!clean) return "إشعار خارجي";
  return ARABIC_ENUM_LABELS[clean] || clean.replace(/_/g, " ");
}

export function getOutboxStatusLabelAr(status: string | null | undefined): string {
  const clean = (status || "").trim().toUpperCase();
  return ARABIC_ENUM_LABELS[clean] || status || "";
}

export function getNotificationCategoryLabelAr(category: string | null | undefined, isSystemSmartAlert?: boolean): string {
  const c = (category || "").trim().toUpperCase();
  if (c === "DELAY_ALERT" || c === "SLA_DELAY") return "تنبيه SLA إلزامي";
  if (c.includes("INTERVIEW")) return "المقابلات";
  if (c.includes("PROCEDURE") || c.includes("EXTERNAL") || c.includes("HANDOVER") || c.includes("ARRIVAL")) {
    return "الإجراءات الخارجية";
  }
  if (c.includes("FINANCE") || c.includes("INVOICE") || c.includes("PAYMENT")) return "الحسابات والمالية";
  if (c.includes("REMINDER")) return "تذكير يدوي";
  if (c.includes("SUPPORT")) return "الدعم الفني";
  if (c.includes("MATCH") || c.includes("OFFER") || c.includes("RESERVATION")) return "المطابقة والعروض";
  if (c.includes("REQUEST")) return "طلبات الاستقدام";
  if (c.includes("CANDIDATE")) return "المرشحين";
  if (isSystemSmartAlert) return "تنبيه نظام ذكي";
  return "إشعار نظام";
}

export function getReminderLinkedTypeLabelAr(type: string | null | undefined): string {
  switch (type) {
    case "CUSTOMER":
      return "عميل (CUS)";
    case "CANDIDATE":
      return "مرشح (CND)";
    case "REQUEST":
      return "طلب استقدام (REQ)";
    case "PROCEDURE":
      return "إجراء خارجي (EXT)";
    case "INVOICE":
      return "فاتورة (INV)";
    default:
      return "تذكير عام";
  }
}

export function getReminderLinkedSection(type: string | null | undefined): string {
  switch (type) {
    case "CUSTOMER":
      return "customers";
    case "CANDIDATE":
      return "candidates";
    case "REQUEST":
      return "requests";
    case "PROCEDURE":
      return "procedures";
    case "INVOICE":
      return "finance";
    default:
      return "notifications";
  }
}

/**
 * Safely builds a WhatsApp wa.me link using digits only (blocks javascript: and non-HTTPS schemes).
 */
export function buildSafeWhatsAppUrl(phone: string | null | undefined, message?: string | null): string | null {
  const digits = (phone || "").replace(/[^\d]/g, "");
  if (digits.length < 7 || digits.length > 16) return null;
  const textParam = message ? `?text=${encodeURIComponent(message)}` : "";
  return `https://wa.me/${digits}${textParam}`;
}
