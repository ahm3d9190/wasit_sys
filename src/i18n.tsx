import React, { createContext, useContext, useEffect, useState } from "react";

export type Lang = "ar" | "en";

export type SectionKey =
  | "dashboard"
  | "office"
  | "candidates"
  | "customers"
  | "requests"
  | "matching"
  | "interviews"
  | "procedures"
  | "finance"
  | "reports"
  | "settings"
  | "recycleBin"
  | "support"
  | "notifications";

interface I18nContextValue {
  lang: Lang;
  isRtl: boolean;
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
  t: (ar: string, en: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    if (typeof window !== "undefined") {
      const saved = window.localStorage.getItem("esnad2_lang");
      if (saved === "en" || saved === "ar") return saved;
    }
    return "ar";
  });

  useEffect(() => {
    const isRtl = lang === "ar";
    document.documentElement.lang = lang;
    document.documentElement.dir = isRtl ? "rtl" : "ltr";
    try {
      window.localStorage.setItem("esnad2_lang", lang);
    } catch {
      // ignore storage quota errors
    }
  }, [lang]);

  const setLang = (next: Lang) => setLangState(next);
  const toggleLang = () => setLangState((prev) => (prev === "ar" ? "en" : "ar"));
  const t = (ar: string, en: string) => (lang === "ar" ? ar : en);

  return (
    <I18nContext.Provider value={{ lang, isRtl: lang === "ar", setLang, toggleLang, t }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside I18nProvider");
  return ctx;
}

export const SECTION_LABELS: Record<SectionKey, { ar: string; en: string }> = {
  dashboard: { ar: "الرئيسية", en: "Dashboard" },
  office: { ar: "إدارة المكتب", en: "Office Management" },
  candidates: { ar: "المرشحون", en: "Candidates" },
  customers: { ar: "العملاء", en: "Customers" },
  requests: { ar: "طلبات الاستقدام", en: "Recruitment Requests" },
  matching: { ar: "المطابقة والعروض", en: "Matching & Offers" },
  interviews: { ar: "المقابلات", en: "Interviews" },
  procedures: { ar: "الإجراءات الخارجية", en: "External Procedures" },
  finance: { ar: "الحسابات", en: "Finance" },
  reports: { ar: "التقارير", en: "Reports" },
  settings: { ar: "الإعدادات", en: "Settings" },
  recycleBin: { ar: "سلة المهملات", en: "Recycle Bin" },
  support: { ar: "المساعدة والدعم", en: "Help & Support" },
  notifications: { ar: "مركز الإشعارات", en: "Notification Center" },
};

export const ROLE_LABELS_AR: Record<string, string> = {
  "Office Owner": "مالك المكتب",
  Owner: "مالك المكتب",
  "General Manager": "المدير العام",
  "Operations Manager": "مدير العمليات",
  Supervisor: "المشرف",
  Representative: "المندوب",
  "Candidate Officer": "مسؤول المرشحين",
  "Customer Service": "خدمة العملاء",
};

export const ROLE_LABELS_EN: Record<string, string> = {
  "مالك المكتب": "Office Owner",
  "المدير العام": "General Manager",
  "مدير العمليات": "Operations Manager",
  "المشرف": "Supervisor",
  "المندوب": "Representative",
  "مسؤول المرشحين": "Candidate Officer",
  "خدمة العملاء": "Customer Service",
};

export function localizeRole(role: string, lang: Lang): string {
  if (lang === "ar") return ROLE_LABELS_AR[role] || role;
  return ROLE_LABELS_EN[role] || role;
}

export const QUANTITY_LABELS = {
  orq: {
    ar: "المطلوب أصلاً",
    en: "Requested",
    tipAr: "العدد الأصلي المطلوب عند إنشاء الطلب",
    tipEn: "Original quantity requested when creating the order",
  },
  cq: {
    ar: "الملغي",
    en: "Cancelled",
    tipAr: "العدد الذي تم إلغاؤه أو تخفيضه من الطلب",
    tipEn: "Quantity cancelled or reduced from the order",
  },
  erq: {
    ar: "الفعلي",
    en: "Net Needed",
    tipAr: "المطلوب الفعلي بعد خصم الملغي (المطلوب أصلاً − الملغي)",
    tipEn: "Effective required quantity (Requested − Cancelled)",
  },
  aaq: {
    ar: "المحجوز",
    en: "Allocated",
    tipAr: "إجمالي المرشحات المحجوزات والمسلّمات على هذا البند",
    tipEn: "Total candidates allocated (in progress + delivered)",
  },
  ipq: {
    ar: "قيد الإجراء",
    en: "In Progress",
    tipAr: "مرشحات محجوزات في مراحل الفحص أو التأشيرة أو السفر قبل التسليم",
    tipEn: "Candidates currently in external procedures before handover",
  },
  dhq: {
    ar: "المسلّم",
    en: "Delivered",
    tipAr: "المرشحات اللاتي تم وصولهن وتسليمهن رسمياً للعميل",
    tipEn: "Candidates arrived and officially handed over to the customer",
  },
  ruq: {
    ar: "المتبقي",
    en: "Remaining",
    tipAr: "المقاعد الشاغرة التي لا تزال بحاجة إلى مرشحات (الفعلي − المحجوز)",
    tipEn: "Open unfilled slots still needing candidates (Net Needed − Allocated)",
  },
} as const;

export const DOCUMENT_ACTION_LABELS: Record<string, { ar: string; en: string }> = {
  UPLOAD: { ar: "رفع مستند", en: "Document Upload" },
  VIEW: { ar: "معاينة مستند", en: "Document View" },
  DOWNLOAD: { ar: "تحميل مستند", en: "Document Download" },
  PASSPORT_REVEAL: { ar: "كشف رقم جواز السفر", en: "Passport Reveal" },
};

export function localizeDocAction(action: string, lang: Lang): string {
  const entry = DOCUMENT_ACTION_LABELS[action];
  if (!entry) return action;
  return lang === "ar" ? entry.ar : entry.en;
}

const PROFESSION_BILINGUAL: Array<{ ar: string; en: string; patterns: RegExp[] }> = [
  { ar: "عاملة منزلية", en: "Domestic Worker", patterns: [/^عاملة منزلية$/, /^خادمة منزلية$/, /^housemaid$/i, /^domestic worker$/i, /^maid$/i] },
  { ar: "عامل منزلي", en: "Male Domestic Worker", patterns: [/^عامل منزلي$/, /^male domestic worker$/i, /^domestic male worker$/i] },
  { ar: "ربة منزل", en: "Housekeeper", patterns: [/^ربة منزل$/, /^مدبرة منزل$/, /^housekeeper$/i, /^homemaker$/i] },
  { ar: "سائق خاص", en: "Private Driver", patterns: [/^سائق خاص$/, /^سواق خاص$/, /^private driver$/i, /^driver$/i] },
  { ar: "أخصائية عناية بالأظافر", en: "Nail Care Specialist", patterns: [/^أخصائية عناية بالأظافر$/, /^nail\s*care\s*specialist$/i] },
  { ar: "عامل تعبئة وتغليف", en: "Packing Worker", patterns: [/^عامل تعبئة وتغليف$/, /^pack(?:ing|aging)\s*worker$/i] },
  { ar: "أخصائية مساج", en: "Massage Specialist", patterns: [/^أخصائية مساج$/, /^massage$/i, /^massage\s*specialist$/i] },
  { ar: "عامل نظافة", en: "Cleaner", patterns: [/^عامل نظافة$/, /^عاملة نظافة$/, /^cleaner$/i] },
  { ar: "مقدم طعام", en: "Waiter / Server", patterns: [/^مقدم طعام$/, /^waiter$/i, /^server$/i] },
  { ar: "مربية أطفال", en: "Nanny / Babysitter", patterns: [/^مربية أطفال$/, /^حاضنة أطفال$/, /^nanny$/i, /^babysitter$/i] },
  { ar: "طاهية منزلية", en: "Home Cook", patterns: [/^طاهية منزلية$/, /^طباخة منزلية$/, /^طباخ منزلي$/, /^طباخ$/, /^طاهي$/, /^cook$/i, /^home cook$/i, /^chef$/i] },
  { ar: "ممرضة رعاية منزلية", en: "Home Care Nurse", patterns: [/^ممرضة رعاية منزلية$/, /^ممرضة منزلية$/, /^ممرض منزلي$/, /^nurse$/i, /^home nurse$/i, /^home care nurse$/i] },
  { ar: "ميكانيكي سيارات", en: "Auto Mechanic", patterns: [/^ميكانيكي سيارات$/, /^auto\s*mechanic$/i] },
  { ar: "أخصائية تجميل", en: "Beauty Specialist", patterns: [/^أخصائية تجميل$/, /^beauty\s*specialist$/i, /^beautician$/i] },
];

export function localizeProfession(value: string, lang: Lang): string {
  const clean = (value || "").trim();
  if (!clean) return "";
  for (const item of PROFESSION_BILINGUAL) {
    if (item.patterns.some((re) => re.test(clean))) {
      return lang === "ar" ? item.ar : item.en;
    }
  }
  return clean;
}

const NATIONALITY_BILINGUAL: Array<{ ar: string; en: string; patterns: RegExp[] }> = [
  { ar: "الفلبين", en: "Philippines", patterns: [/^الفلبين$/, /^فلبينية?$/, /^philippines$/i, /^filipino$/i] },
  { ar: "إندونيسيا", en: "Indonesia", patterns: [/^إندونيسيا$/, /^اندونيسيا$/, /^indonesia$/i] },
  { ar: "أوغندا", en: "Uganda", patterns: [/^أوغندا$/, /^اوغندا$/, /^uganda$/i] },
  { ar: "كينيا", en: "Kenya", patterns: [/^كينيا$/, /^kenya$/i] },
  { ar: "إثيوبيا", en: "Ethiopia", patterns: [/^إثيوبيا$/, /^اثيوبيا$/, /^ethiopia$/i] },
  { ar: "بنغلاديش", en: "Bangladesh", patterns: [/^بنغلاديش$/, /^بنجلاديش$/, /^bangladesh$/i] },
  { ar: "باكستان", en: "Pakistan", patterns: [/^باكستان$/, /^pakistan$/i] },
  { ar: "الهند", en: "India", patterns: [/^الهند$/, /^india$/i] },
  { ar: "سريلانكا", en: "Sri Lanka", patterns: [/^سريلانكا$/, /^sri\s*lanka$/i] },
  { ar: "نيبال", en: "Nepal", patterns: [/^نيبال$/, /^nepal$/i] },
  { ar: "فيتنام", en: "Vietnam", patterns: [/^فيتنام$/, /^vietnam$/i] },
  { ar: "غير محددة", en: "Unspecified", patterns: [/^غير محددة$/, /^unspecified$/i] },
];

export function localizeNationality(value: string, lang: Lang): string {
  const clean = (value || "").trim();
  if (!clean) return "";
  for (const item of NATIONALITY_BILINGUAL) {
    if (item.patterns.some((re) => re.test(clean))) {
      return lang === "ar" ? item.ar : item.en;
    }
  }
  return clean;
}

const PROCEDURE_RAW_BILINGUAL: Array<{ ar: string; en: string; pattern: RegExp }> = [
  { ar: "تم الوصول والتسليم", en: "Deployed", pattern: /^deployed$/i },
  { ar: "الفحص الطبي", en: "Medical Exam", pattern: /^medical\s*exam$/i },
  { ar: "فحص ما قبل الطبي", en: "Pre-Medical (PREMED)", pattern: /^premed$/i },
  { ar: "تختيم التأشيرة", en: "Visa Stamping", pattern: /^visa\s*stamping$/i },
  { ar: "البصمة الحيوية", en: "Biometrics", pattern: /^biometrics$/i },
  { ar: "تصريح السفر (OEC)", en: "OEC Clearance", pattern: /^oec$/i },
  { ar: "حجز التذكرة", en: "Ticket Booked", pattern: /^ticket$/i },
  { ar: "متابعة الفحص الطبي", en: "Medical Follow-up", pattern: /^follow\s*up\s*check$/i },
  { ar: "تطعيم MMR (جاهزة للعمل)", en: "MMR Vaccine (FTW)", pattern: /mmr\s*vaccine/i },
];

export function localizeProcedureRaw(value: string, lang: Lang): string {
  const clean = (value || "").trim();
  if (!clean) return "";
  for (const item of PROCEDURE_RAW_BILINGUAL) {
    if (item.pattern.test(clean)) {
      return lang === "ar" ? item.ar : item.en;
    }
  }
  return clean;
}

export const STATUS_LABELS: Record<string, { ar: string; en: string; tone: "neutral" | "info" | "success" | "warn" | "danger" }> = {
  ACTIVE: { ar: "نشط", en: "Active", tone: "success" },
  PENDING_ACTIVATION: { ar: "بانتظار التفعيل", en: "Pending Activation", tone: "warn" },
  SUSPENDED: { ar: "معلّق", en: "Suspended", tone: "danger" },
  DEACTIVATED: { ar: "ملغى", en: "Deactivated", tone: "neutral" },

  NEW: { ar: "جديد", en: "New", tone: "neutral" },
  UNDER_REVIEW: { ar: "قيد المراجعة", en: "Under Review", tone: "warn" },
  INTERVIEWED_INTERNALLY: { ar: "مقابلة داخلية", en: "Internally Interviewed", tone: "info" },
  AVAILABLE_FOR_MATCHING: { ar: "متاح للمطابقة", en: "Available", tone: "success" },
  REJECTED_INTERNALLY: { ar: "مرفوض داخلياً", en: "Rejected Internally", tone: "danger" },
  RESERVED: { ar: "محجوز", en: "Reserved", tone: "info" },
  HIRED: { ar: "تم التوظيف والتسليم", en: "Hired & Delivered", tone: "success" },
  WITHDRAWN: { ar: "منسحب", en: "Withdrawn", tone: "neutral" },

  OPEN: { ar: "مفتوح", en: "Open", tone: "info" },
  IN_PROGRESS: { ar: "قيد التنفيذ", en: "In Progress", tone: "warn" },
  PARTIALLY_FULFILLED: { ar: "منفذ جزئياً", en: "Partially Fulfilled", tone: "info" },
  COMPLETED: { ar: "مكتمل", en: "Completed", tone: "success" },
  CANCELLED: { ar: "ملغى", en: "Cancelled", tone: "danger" },

  OFFERED: { ar: "معروض على العميل", en: "Offered", tone: "info" },
  INTERVIEW_SCHEDULED: { ar: "مقابلة مجدولة", en: "Interview Scheduled", tone: "warn" },
  ACCEPTED_BY_CUSTOMER: { ar: "معتمد ومحجوز", en: "Accepted & Reserved", tone: "success" },
  REJECTED_BY_CUSTOMER: { ar: "مرفوض من العميل", en: "Rejected by Customer", tone: "danger" },
  AUTO_SUPERSEDED: { ar: "مستبعد تلقائياً", en: "Auto-Superseded", tone: "neutral" },
  CANCELLED_AFTER_ACCEPTANCE: { ar: "ملغى بعد القبول", en: "Cancelled After Acceptance", tone: "danger" },

  COMPLETED_HIRED: { ar: "مكتمل بالتوظيف", en: "Completed Hired", tone: "success" },
  CANCELLED_RELEASED: { ar: "ملغى ومحرر", en: "Cancelled & Released", tone: "danger" },

  SCHEDULED: { ar: "مجدول", en: "Scheduled", tone: "info" },
  RESCHEDULED: { ar: "أعيد جدولته", en: "Rescheduled", tone: "neutral" },
  COMPLETED_ACCEPTED: { ar: "مقبول بعد المقابلة", en: "Accepted", tone: "success" },
  COMPLETED_REJECTED: { ar: "مرفوض بعد المقابلة", en: "Rejected", tone: "danger" },
  PENDING_DECISION: { ar: "بانتظار قرار العميل", en: "Pending Decision", tone: "warn" },
  NO_SHOW: { ar: "لم يتم الرد (إعادة محاولة)", en: "No-Show (Retry)", tone: "warn" },
  CANDIDATE_WITHDREW: { ar: "انسحبت المرشحة", en: "Candidate Withdrew", tone: "danger" },

  INITIATED: { ar: "بدء الإجراءات", en: "Initiated", tone: "neutral" },
  GOV_AUTH_PENDING: { ar: "بانتظار التفويض / مساند", en: "Gov / Musaned Auth", tone: "info" },
  MEDICAL_CHECK: { ar: "الفحص الطبي", en: "Medical Check", tone: "info" },
  MEDICAL_FAILED: { ar: "فشل الفحص الطبي", en: "Medical Failed", tone: "danger" },
  VISA_ISSUED: { ar: "تم إصدار التأشيرة", en: "Visa Issued", tone: "info" },
  TICKET_BOOKED: { ar: "تم حجز التذكرة", en: "Ticket Booked", tone: "info" },
  TRAVELLED: { ar: "غادر في طريقه للمملكة", en: "Travelled", tone: "warn" },
  ARRIVED_PENDING_HANDOVER: { ar: "وصل — بانتظار محضر التسليم", en: "Arrived — Pending Handover", tone: "warn" },
  HANDED_OVER: { ar: "تم التسليم الرسمي", en: "Handed Over", tone: "success" },
  FILE_CANCELLED: { ar: "إلغاء الملف أو المرشحة", en: "Cancel File / Candidate", tone: "danger" },

  DRAFT: { ar: "مسودة", en: "Draft", tone: "neutral" },
  SENT: { ar: "مرسل", en: "Sent", tone: "info" },
  ISSUED: { ar: "صادرة", en: "Issued", tone: "info" },
  PARTIALLY_PAID: { ar: "مدفوعة جزئياً", en: "Partially Paid", tone: "warn" },
  PAID: { ar: "مسددة بالكامل", en: "Paid", tone: "success" },
  REFUNDED: { ar: "مستردة", en: "Refunded", tone: "danger" },
  VOIDED: { ar: "ملغاة", en: "Voided", tone: "neutral" },
  APPROVED: { ar: "معتمد", en: "Approved", tone: "success" },
  PENDING: { ar: "قيد الانتظار", en: "Pending", tone: "warn" },
  FAILED: { ar: "فشل الإرسال", en: "Failed", tone: "danger" },
  DEAD_LETTER: { ar: "تعذر التسليم", en: "Dead Letter", tone: "danger" },
  RESOLVED: { ar: "تم الحل", en: "Resolved", tone: "success" },
  PENDING_REVIEW: { ar: "قيد المراجعة", en: "Pending Review", tone: "warn" },
  PENDING_APPROVAL: { ar: "بانتظار الاعتماد", en: "Pending Approval", tone: "warn" },
  ACCEPTED: { ar: "موافقة شفهية", en: "Verbal Acceptance", tone: "success" },
  REJECTED: { ar: "مرفوض", en: "Rejected", tone: "danger" },
  REQUEST_INTERVIEW: { ar: "طلب مقابلة", en: "Interview Requested", tone: "info" },
  OPERATIONAL: { ar: "تشغيلي", en: "Operational", tone: "info" },
  TECHNICAL: { ar: "تقني", en: "Technical", tone: "neutral" },
  ACCESS: { ar: "صلاحيات وحسابات", en: "Access & Accounts", tone: "warn" },
  BILLING: { ar: "مالي وفواتير", en: "Billing", tone: "info" },
  LOW: { ar: "منخفضة", en: "Low", tone: "neutral" },
  MEDIUM: { ar: "متوسطة", en: "Medium", tone: "info" },
  HIGH: { ar: "عالية", en: "High", tone: "warn" },
  URGENT: { ar: "عاجلة", en: "Urgent", tone: "danger" },
  CUSTOMER: { ar: "العميل", en: "Customer", tone: "info" },
  CANDIDATE: { ar: "المرشح", en: "Candidate", tone: "info" },
  OFFICE: { ar: "المكتب", en: "Office", tone: "neutral" },
  WhatsApp: { ar: "واتساب", en: "WhatsApp", tone: "success" },
  WHATSAPP: { ar: "واتساب", en: "WhatsApp", tone: "success" },
  SMS: { ar: "رسالة نصية", en: "SMS", tone: "info" },
  Phone: { ar: "اتصال هاتفي", en: "Phone Call", tone: "info" },
  Office: { ar: "زيارة المكتب", en: "Office Visit", tone: "neutral" },
  FIT: { ar: "لائق طبياً", en: "Medically Fit", tone: "success" },
  UNFIT: { ar: "غير لائق طبياً", en: "Medically Unfit", tone: "danger" },
  DELAY_ALERT: { ar: "تنبيه تأخر إجراء", en: "Stage Delay Alert", tone: "danger" },
  DELEGATE_NO_RESPONSE: { ar: "المندوب لا يرد — تصعيد", en: "Delegate Unresponsive — Escalated", tone: "danger" },
  TRAVELED_OTHER_AGENCY: { ar: "سافرت / قُبلت عبر مكتب آخر", en: "Traveled / Accepted via Another Agency", tone: "danger" },
  INTERVIEW_REMINDER: { ar: "تذكير مقابلة", en: "Interview Reminder", tone: "info" },
  INTERVIEW_PRE_30M: { ar: "تذكير قبل المقابلة (30 دقيقة)", en: "30-Min Interview Alert", tone: "warn" },
  INTERVIEW_OVERDUE_OUTCOME: { ar: "مقابلة بانتظار تسجيل النتيجة", en: "Interview Outcome Overdue", tone: "danger" },
  INTERVIEW_FOLLOWUP_24H: { ar: "متابعة قرار العميل (24 ساعة)", en: "24h Decision Follow-Up", tone: "warn" },
  INTERVIEW_NO_SHOW_RETRY: { ar: "إعادة محاولة مقابلة (عدم رد)", en: "No-Show Retry Follow-Up", tone: "warn" },
  REMINDER: { ar: "تذكير", en: "Reminder", tone: "warn" },
  REQUEST: { ar: "طلب استقدام", en: "Recruitment Request", tone: "info" },
  FINANCE_QUOTE: { ar: "عرض سعر مالي", en: "Financial Quote", tone: "info" },
  FINANCE_INVOICE: { ar: "فاتورة مالية", en: "Financial Invoice", tone: "info" },
  FINANCE_EXPENSE: { ar: "مصروف تشغيلي", en: "Operational Expense", tone: "warn" },
  DOCUMENT: { ar: "مرفق ومستند", en: "Attachment / Document", tone: "neutral" },
  CUSTOM_REPORT: { ar: "تقرير رسمي", en: "Official Report", tone: "neutral" },
  MANUAL_REMINDER: { ar: "تذكير يدوي", en: "Manual Reminder", tone: "warn" },
  SUPPORT_TICKET: { ar: "تذكرة دعم", en: "Support Ticket", tone: "info" },
  DAILY_BACKUP: { ar: "نسخة احتياطية", en: "Daily Backup", tone: "info" },
  CASH: { ar: "نقداً", en: "Cash", tone: "success" },
  BANK_TRANSFER: { ar: "تحويل بنكي", en: "Bank Transfer", tone: "info" },
  OTHER: { ar: "أخرى", en: "Other", tone: "neutral" },
  ADVANCE: { ar: "دفعة مقدمة", en: "Advance", tone: "info" },
  PARTIAL: { ar: "دفعة جزئية", en: "Partial", tone: "warn" },
  MILESTONE: { ar: "دفعة مرحلية", en: "Milestone", tone: "info" },
  FULL: { ar: "سداد كامل", en: "Full Payment", tone: "success" },
  REFUND: { ar: "استرداد", en: "Refund", tone: "danger" },
  PROCEDURE_UPDATE: { ar: "تحديث إجراء خارجي", en: "Procedure Update", tone: "info" },
  OFFER: { ar: "عرض مرشح", en: "Candidate Offer", tone: "info" },
  OFFER_CONFLICT: { ar: "تعارض عروض", en: "Offer Conflict", tone: "danger" },
  OFFER_EXPIRY: { ar: "صلاحية عرض", en: "Offer Validity", tone: "warn" },
  RESERVATION: { ar: "حجز ذري", en: "Atomic Reservation", tone: "success" },
  CANCELLATION_REQUEST: { ar: "طلب إلغاء حجز", en: "Cancellation Request", tone: "danger" },
  CANDIDATE_RISK: { ar: "تنبيه مخاطر مرشح", en: "Candidate Risk Alert", tone: "danger" },
  HANDOVER_READY: { ar: "جاهز لمحضر التسليم", en: "Handover Ready", tone: "success" },
  EXPIRED: { ar: "منتهي الصلاحية", en: "Expired", tone: "danger" },
  OVERDUE: { ar: "متأخرة السداد", en: "Overdue", tone: "danger" },
  CONVERTED: { ar: "محوّل إلى فاتورة", en: "Converted to Invoice", tone: "success" },
  FINANCE_PAYMENT_RECEIVED: { ar: "استلام دفعة جديدة", en: "Payment Received", tone: "success" },
  FINANCE_INVOICE_OVERDUE: { ar: "فاتورة مستحقة أو متأخرة", en: "Invoice Due / Overdue", tone: "danger" },
  FINANCE_REVERSAL_ISSUED: { ar: "قيد عكسي / استرداد مالي", en: "Financial Reversal / Refund", tone: "danger" },
  FINANCE_QUOTE_EXPIRING: { ar: "عرض سعر قارب على الانتهاء", en: "Quote Expiring Soon", tone: "warn" },
  AWAITING_STAFF_REPLY: { ar: "بانتظار رد الموظف", en: "Awaiting Staff Reply", tone: "warn" },
  GOVERNANCE: { ar: "قواعد الحوكمة الأساسية", en: "Core Governance Rules", tone: "info" },
  RECRUITMENT_MUSANED: { ar: "الاستقدام ومساند", en: "Recruitment & Musaned", tone: "info" },
  CLIENTS_INTERVIEWS: { ar: "العملاء والمقابلات", en: "Clients & Interviews", tone: "info" },
  FINANCE_BILLING: { ar: "الحسابات والفوترة", en: "Finance & Billing", tone: "warn" },
  GENERAL: { ar: "إرشادات عامة", en: "General Guidelines", tone: "neutral" },
  SUPPORT_URGENT_TICKET: { ar: "تذكرة دعم عاجلة", en: "Urgent Support Ticket", tone: "danger" },
  SUPPORT_TICKET_REPLY: { ar: "رد على تذكرة دعم", en: "Support Ticket Reply", tone: "info" },
  SUPPORT_TICKET_RESOLVED: { ar: "إغلاق وحل تذكرة دعم", en: "Support Ticket Resolved", tone: "success" },
};

export function localizeStatus(code: string, lang: Lang): string {
  const entry = STATUS_LABELS[code];
  if (!entry) return code;
  return lang === "ar" ? entry.ar : entry.en;
}

export const AUDIT_ACTION_LABELS: Record<string, { ar: string; en: string }> = {
  // Authentication & account security
  AUTH_LOGIN_SUCCESS: { ar: "تسجيل دخول ناجح", en: "Successful Sign-In" },
  AUTH_LOGOUT: { ar: "تسجيل خروج", en: "Signed Out" },
  ACCOUNT_PASSWORD_CHANGED: { ar: "تغيير كلمة المرور", en: "Password Changed" },
  ACCOUNT_PASSWORD_RESET_REQUESTED: { ar: "طلب إعادة تعيين كلمة المرور", en: "Password Reset Requested" },
  ACCOUNT_PASSWORD_RESET_COMPLETED: { ar: "اكتمال إعادة تعيين كلمة المرور", en: "Password Reset Completed" },
  STAFF_PASSWORD_RESET_REQUESTED: { ar: "طلب موظف إعادة تعيين كلمة المرور للإدارة", en: "Staff Password Reset Requested" },
  STAFF_TEMP_PASSWORD_ISSUED: { ar: "تعيين كلمة مرور مؤقتة لموظف من الإدارة", en: "Temporary Staff Password Issued" },
  STAFF_PASSWORD_RESET_DISMISSED: { ar: "إغلاق طلب إعادة تعيين كلمة مرور لموظف", en: "Staff Password Reset Request Dismissed" },
  OWNER_PASSWORD_RESET_BY_RECOVERY_KEY: { ar: "استعادة كلمة مرور مالك المكتب بمفتاح الاسترداد", en: "Owner Password Reset via Recovery Key" },
  OWNER_PASSWORD_RESET_BY_DEV_TOKEN: { ar: "استعادة كلمة مرور مالك المكتب برمز المطور الطارئ", en: "Owner Password Reset via One-Time Dev Token" },
  DEV_OWNER_RECOVERY_TOKEN_ISSUED: { ar: "إصدار رمز استرداد طارئ لمالك المكتب", en: "One-Time Owner Recovery Token Issued" },
  SESSION_REVOKED: { ar: "إنهاء جلسة نشطة", en: "Active Session Revoked" },
  ALL_OTHER_SESSIONS_REVOKED: { ar: "إنهاء جميع الجلسات الأخرى", en: "All Other Sessions Revoked" },
  ACCOUNT_CLOSURE_REQUESTED: { ar: "طلب إغلاق حساب المكتب", en: "Office Account Closure Requested" },

  // Office & employees
  OFFICE_FIRST_TIME_INITIALIZED: { ar: "تهيئة المكتب لأول مرة وإنشاء مالك المكتب ومفتاح الاسترداد", en: "First-Time Office Setup Completed" },
  OFFICE_CREATED_WITH_OWNER: { ar: "تأسيس المكتب وتعيين المالك", en: "Office Created with Owner" },
  OFFICE_PROFILE_UPDATED: { ar: "تحديث بيانات المكتب", en: "Office Profile Updated" },
  OFFICE_BRANDING_UPDATED: { ar: "تحديث شعار أو ختم المكتب الرسمي", en: "Office Logo / Stamp Updated" },
  OFFICE_SYSTEM_FROZEN: { ar: "تجميد النظام مؤقتاً (إجراء سيادي)", en: "System Frozen (Sovereign Action)" },
  OFFICE_SYSTEM_UNFROZEN: { ar: "إلغاء تجميد النظام (إجراء سيادي)", en: "System Unfrozen (Sovereign Action)" },
  OFFICE_OWNERSHIP_TRANSFERRED: { ar: "نقل ملكية المكتب", en: "Office Ownership Transferred" },
  CUSTOM_ROLE_CREATED: { ar: "إنشاء دور وظيفي مخصص", en: "Custom Role Created" },
  ROLE_PERMISSIONS_UPDATED: { ar: "تعديل صلاحيات دور وظيفي", en: "Role Permissions Updated" },
  DELEGATE_COUNTRY_ADDED: { ar: "إضافة دولة مندوب جديدة", en: "Delegate Country Added" },
  EMPLOYEE_CREATED: { ar: "إضافة موظف جديد", en: "Employee Created" },
  EMPLOYEE_ACTIVATION_COMPLETED: { ar: "تفعيل حساب موظف", en: "Employee Account Activated" },
  EMPLOYEE_PROFILE_UPDATED: { ar: "تحديث بيانات موظف", en: "Employee Profile Updated" },
  EMPLOYEE_ROLES_UPDATED: { ar: "تعديل صلاحيات وأدوار موظف", en: "Employee Roles & Access Updated" },
  EMPLOYEE_GOVERNANCE_UPDATED: { ar: "تحديث استثناءات وقفل أقسام موظف", en: "Employee Overrides & Masking Updated" },
  EMPLOYEE_SUSPENDED: { ar: "إيقاف حساب موظف مؤقتاً", en: "Employee Account Suspended" },
  EMPLOYEE_REACTIVATED: { ar: "إعادة تفعيل حساب موظف", en: "Employee Account Reactivated" },
  EMPLOYEE_INVITATION_REISSUED: { ar: "إعادة إصدار دعوة تفعيل موظف", en: "Employee Invite Reissued" },
  EMPLOYEE_INVITATION_REVOKED: { ar: "إلغاء دعوة تفعيل موظف", en: "Employee Invite Revoked" },

  // Candidates & CVs
  CANDIDATE_CREATED: { ar: "إضافة مرشح جديد", en: "Candidate Added" },
  CANDIDATE_UPDATED: { ar: "تحديث بيانات مرشح", en: "Candidate Updated" },
  CANDIDATE_SOFT_DELETED: { ar: "نقل مرشح إلى سلة المهملات", en: "Candidate Moved to Recycle Bin" },
  CANDIDATE_CV_UPLOADED_AND_PARSED: { ar: "رفع وتحليل سيرة ذاتية", en: "Candidate CV Uploaded & Parsed" },
  CANDIDATE_INTERNAL_INTERVIEW_EVALUATED: { ar: "تقييم مقابلة داخلية لمرشح", en: "Internal Candidate Evaluation Recorded" },
  CANDIDATE_HANDED_OVER_HIRED: { ar: "تسليم وتوظيف مرشح رسمياً", en: "Candidate Handed Over & Hired" },
  SENSITIVE_PASSPORT_ACCESSED: { ar: "الاطلاع على رقم جواز سفر", en: "Sensitive Passport Number Viewed" },
  PASSPORT_REVEAL: { ar: "كشف رقم جواز السفر", en: "Passport Number Revealed" },

  // Customers & recruitment requests
  CUSTOMER_CREATED: { ar: "إضافة عميل جديد", en: "Customer Added" },
  CUSTOMER_SOFT_DELETED: { ar: "نقل عميل إلى سلة المهملات", en: "Customer Moved to Recycle Bin" },
  RECRUITMENT_REQUEST_CREATED: { ar: "إنشاء طلب استقدام جديد", en: "Recruitment Request Created" },
  REQUEST_QUANTITY_ADJUSTED: { ar: "تعديل كميات طلب استقدام", en: "Request Quantity Adjusted" },
  REQUEST_SOFT_DELETED: { ar: "نقل طلب استقدام إلى سلة المهملات", en: "Recruitment Request Moved to Recycle Bin" },
  REQUESTS_IMPORTED_FROM_DOCUMENT: { ar: "استيراد طلبات استقدام من مستند", en: "Requests Imported from Document" },
  REQUESTS_BULK_IMPORTED: { ar: "استيراد جماعي لطلبات الاستقدام", en: "Bulk Recruitment Requests Imported" },
  REQUEST_ARCHIVED_AND_UPDATED: { ar: "أرشفة وتحديث طلب استقدام", en: "Request Archived & Updated" },
  SMART_RECRUITMENT_STAGES_IMPORTED: { ar: "استيراد ذكي لمراحل الاستقدام", en: "Recruitment Stages Smart-Imported" },
  RECRUITMENT_STAGES_EXCEL_EXPORTED: { ar: "تصدير جدول مراحل الاستقدام (Excel)", en: "Recruitment Stages Exported to Excel" },

  // Offers, matching, reservations & interviews
  CANDIDATE_OFFER_CREATED: { ar: "إنشاء عرض ترشيح للعميل", en: "Candidate Offer Created" },
  OFFER_ACCEPTED_RESERVATION_CREATED: { ar: "قبول عرض وحجز مرشح", en: "Offer Accepted & Candidate Reserved" },
  OFFER_FEEDBACK_RECORDED: { ar: "تسجيل رد العميل على عرض ترشيح", en: "Customer Offer Feedback Recorded" },
  RESERVATION_CANCELLATION_REQUESTED: { ar: "طلب إلغاء حجز مرشح", en: "Reservation Cancellation Requested" },
  RESERVATION_CANCELLED_RELEASED: { ar: "إلغاء حجز وتحرير مرشح", en: "Reservation Cancelled & Candidate Released" },
  INTERVIEW_SCHEDULED: { ar: "جدولة مقابلة", en: "Interview Scheduled" },
  INTERVIEW_RESCHEDULED: { ar: "إعادة جدولة مقابلة", en: "Interview Rescheduled" },
  INTERVIEW_CANCELLED: { ar: "إلغاء مقابلة", en: "Interview Cancelled" },
  INTERVIEW_OUTCOME_RECORDED: { ar: "تسجيل نتيجة مقابلة", en: "Interview Outcome Recorded" },
  INTERVIEW_OUTCOME_UPDATED: { ar: "تحديث نتيجة مقابلة", en: "Interview Outcome Updated" },

  // External procedures
  EXTERNAL_PROCEDURE_STAGE_UPDATED: { ar: "تحديث مرحلة إجراء خارجي", en: "External Procedure Stage Updated" },
  EXTERNAL_PROCEDURE_FILE_CANCELLED: { ar: "إلغاء ملف إجراء خارجي", en: "External Procedure File Cancelled" },

  // Finance
  FINANCE_QUOTE_CREATED: { ar: "إنشاء عرض سعر مالي", en: "Financial Quote Created" },
  FINANCE_QUOTE_CONVERTED_TO_INVOICE: { ar: "تحويل عرض سعر إلى فاتورة", en: "Quote Converted to Invoice" },
  FINANCE_INVOICE_ISSUED: { ar: "إصدار فاتورة مالية", en: "Invoice Issued" },
  FINANCE_PAYMENT_RECORDED: { ar: "تسجيل دفعة مالية", en: "Payment Recorded" },
  FINANCE_PAYMENT_REVERSED: { ar: "عكس / استرداد دفعة مالية", en: "Payment Reversed / Refunded" },
  FINANCE_EXPENSE_RECORDED: { ar: "تسجيل مصروف تشغيلي", en: "Operational Expense Recorded" },
  FINANCE_METADATA_EDITED: { ar: "تعديل بيانات وصفية مالية (غير محاسبية)", en: "Finance Non-Ledger Metadata Edited" },
  FINANCE_SETTINGS_UPDATED: { ar: "تحديث إعدادات وقوالب الحسابات", en: "Finance Settings & Templates Updated" },
  FINANCE_ATTACHMENT_UPLOADED: { ar: "رفع مرفق إثبات مالي", en: "Finance Proof Attachment Uploaded" },
  FINANCE_ATTACHMENT_REPLACED: { ar: "استبدال مرفق إثبات مالي", en: "Finance Proof Attachment Replaced" },
  FINANCE_ATTACHMENT_DELETED: { ar: "حذف مرفق إثبات مالي", en: "Finance Proof Attachment Deleted" },

  // Documents, reports, reminders, support & recycle bin
  DOCUMENT_ARCHIVED_TO_GOOGLE_DRIVE: { ar: "أرشفة مستند في Google Drive", en: "Document Archived to Google Drive" },
  SENSITIVE_REPORT_EXPORTED: { ar: "تصدير تقرير حساس", en: "Sensitive Report Exported" },
  CUSTOM_OFFICIAL_REPORT_CREATED: { ar: "إنشاء تقرير رسمي على ورق المكتب", en: "Official Office Report Created" },
  CUSTOM_OFFICIAL_REPORT_UPDATED: { ar: "تحديث تقرير رسمي", en: "Official Office Report Updated" },
  CUSTOM_OFFICIAL_REPORT_DUPLICATED: { ar: "نسخ تقرير رسمي على ورق المكتب", en: "Official Office Report Duplicated" },
  CUSTOM_OFFICIAL_REPORT_SOFT_DELETED: { ar: "نقل تقرير رسمي إلى سلة المهملات", en: "Official Report Moved to Recycle Bin" },
  REPORT_SETTINGS_UPDATED: { ar: "تحديث إعدادات التقارير والطباعة", en: "Report & Print Settings Updated" },
  UNIVERSAL_PRINT_EXECUTED: { ar: "طباعة / تصدير PDF من مركز الطباعة الشامل", en: "Printed / Exported PDF via Universal Print Hub" },
  MANUAL_REMINDER_CREATED: { ar: "إنشاء تذكير يدوي", en: "Manual Reminder Created" },
  SUPPORT_TICKET_CREATED: { ar: "إنشاء تذكرة دعم فني", en: "Support Ticket Created" },
  SUPPORT_TICKET_REPLIED: { ar: "إضافة رد ومتابعة على تذكرة دعم", en: "Support Ticket Reply Posted" },
  SUPPORT_TICKET_ASSIGNED: { ar: "إسناد / تحويل تذكرة دعم", en: "Support Ticket Assigned" },
  SUPPORT_TICKET_ESCALATED: { ar: "تصعيد تذكرة دعم كعاجلة", en: "Support Ticket Escalated to Urgent" },
  SUPPORT_TICKET_REOPENED: { ar: "إعادة فتح تذكرة دعم مغلقة", en: "Closed Support Ticket Reopened" },
  SUPPORT_TICKET_RESOLVED: { ar: "إغلاق وحل تذكرة دعم", en: "Support Ticket Resolved" },
  SUPPORT_TICKET_UPDATED: { ar: "تحديث حالة أو ربط تذكرة دعم", en: "Support Ticket Updated" },
  SUPPORT_TICKET_SOFT_DELETED: { ar: "نقل تذكرة دعم إلى سلة المهملات", en: "Support Ticket Moved to Recycle Bin" },
  SUPPORT_GUIDE_ARTICLE_CREATED: { ar: "إضافة قاعدة / دليل تشغيلي جديد", en: "Operational Guide Article Created" },
  SUPPORT_GUIDE_ARTICLE_UPDATED: { ar: "تحديث مقال في الدليل التشغيلي", en: "Operational Guide Article Updated" },
  SUPPORT_GUIDE_ARTICLE_REORDERED: { ar: "إعادة ترتيب أولوية الدليل التشغيلي", en: "Operational Guide Reordered" },
  SUPPORT_GUIDE_ARTICLE_DELETED: { ar: "حذف مقال مخصص من الدليل التشغيلي", en: "Custom Operational Guide Article Deleted" },
  SUPPORT_SETTINGS_UPDATED: { ar: "تحديث إعدادات الدعم الفني والدليل", en: "Support & SOP Settings Updated" },
  FINANCE_QUOTE_SOFT_DELETED: { ar: "نقل عرض سعر إلى سلة المهملات", en: "Quote Moved to Recycle Bin" },
  FINANCE_INVOICE_SOFT_DELETED: { ar: "نقل فاتورة غير مسددة إلى سلة المهملات", en: "Unsettled Invoice Moved to Recycle Bin" },
  FINANCE_EXPENSE_SOFT_DELETED: { ar: "نقل مصروف إلى سلة المهملات", en: "Expense Moved to Recycle Bin" },
  DOCUMENT_SOFT_DELETED: { ar: "نقل مستند إلى سلة المهملات", en: "Document Moved to Recycle Bin" },
  FINANCE_ATTACHMENT_SOFT_DELETED: { ar: "نقل مرفق مالي إلى سلة المهملات", en: "Finance Attachment Moved to Recycle Bin" },
  EXTERNAL_PROCEDURE_ATTACHMENT_SOFT_DELETED: { ar: "نقل مرفق إجراء خارجي إلى سلة المهملات", en: "Procedure Attachment Moved to Recycle Bin" },
  RECYCLE_BIN_RESTORED: { ar: "استعادة سجل من سلة المهملات", en: "Record Restored from Recycle Bin" },
  RECYCLE_BIN_CASCADE_RESTORED: { ar: "استعادة سجل مع السجل المرتبط من السلة", en: "Record & Parent Dependency Cascade Restored" },
  RECYCLE_BIN_BULK_RESTORED: { ar: "استعادة جماعية لسجلات من سلة المهملات", en: "Bulk Records Restored from Recycle Bin" },
  RECYCLE_BIN_PURGED: { ar: "حذف نهائي من سلة المهملات", en: "Record Permanently Purged" },
  RECYCLE_BIN_BULK_PURGED: { ar: "حذف نهائي جماعي من سلة المهملات", en: "Bulk Records Permanently Purged" },
  RECYCLE_BIN_EMPTIED: { ar: "إفراغ سلة المهملات بالكامل", en: "Recycle Bin Completely Emptied" },
  RECYCLE_BIN_AUTO_PURGED: { ar: "تنظيف تلقائي للسجلات المنتهية مدة الاحتفاظ", en: "Expired Recycle Bin Records Auto-Purged" },
  RECYCLE_BIN_SETTINGS_UPDATED: { ar: "تحديث إعدادات وسياسة الاحتفاظ لسلة المهملات", en: "Recycle Bin Retention & Security Settings Updated" },

  // Settings, appearance, service hub & backup
  APPEARANCE_SETTINGS_UPDATED: { ar: "تحديث المظهر والخطوط وحجم العرض", en: "Appearance & Display Studio Updated" },
  SERVICE_HUB_UPDATED: { ar: "تحديث لوحة التحكم بالوحدات والخدمات", en: "Service Control Hub Updated" },
  SYSTEM_BACKUP_EXPORTED: { ar: "تصدير نسخة احتياطية كاملة للنظام", en: "Full System Backup Exported" },
  SYSTEM_BACKUP_RESTORED: { ar: "استعادة نسخة احتياطية كاملة للنظام", en: "Full System Backup Restored" },
  DAILY_BACKUP_SOFT_DELETED: { ar: "نقل نسخة احتياطية إلى سلة المهملات", en: "Daily Backup Moved to Recycle Bin" },
  IDLE_TIMEOUT_UPDATED: { ar: "تعديل مدة الخمول التلقائي للجلسة", en: "Session Idle Timeout Updated" },
  IDEMPOTENCY_RECORDS_PURGED: { ar: "تنظيف سجلات منع التكرار المنتهية (+30 يوم)", en: "Expired Idempotency Records Purged" },
  TEST_NOTIFICATION_SENT: { ar: "إرسال إشعار تجريبي", en: "Test Notification Sent" },
  AUTH_LOGIN_OTP_CHALLENGED: { ar: "إصدار تحدي رمز التحقق الثنائي لدخول المدير", en: "Manager 2FA OTP Challenge Issued" },
  AUTH_LOGIN_OTP_RESENT: { ar: "إعادة إرسال رمز التحقق الثنائي لدخول المدير", en: "Manager 2FA OTP Resent" },
  AUTH_LOGIN_OTP_VERIFIED: { ar: "تأكيد رمز التحقق الثنائي ودخول المدير", en: "Manager 2FA OTP Verified & Signed In" },
  OFFICE_SECURITY_OTP_UPDATED: { ar: "تحديث إعدادات التحقق الثنائي (OTP) للمدير", en: "Manager 2FA OTP Security Settings Updated" },
  PASSWORD_RECOVERY_REQUESTED: { ar: "طلب استعادة كلمة المرور عبر قناة موثقة", en: "Self-Service Password Recovery Requested" },
  PASSWORD_RECOVERY_OTP_VERIFIED: { ar: "التحقق من رمز استعادة كلمة المرور (OTP)", en: "Password Recovery OTP Verified" },

  // WASIT AI Assistant
  AI_TOOLS_INVOKED: { ar: "استعلام عبر مساعد وسيط الذكي", en: "WASIT AI Query Executed" },
  AI_TOOL_BLOCKED: { ar: "منع تنفيذ أداة ذكية لعدم الصلاحية", en: "AI Tool Blocked by Permissions" },
  AI_ACCESS_DENIED: { ar: "رفض وصول غير مصرح به عبر المساعد الذكي", en: "Unauthorized AI Data Access Denied" },
  AI_PROPOSAL_CREATED: { ar: "إنشاء مقترح إجراء من المساعد الذكي", en: "AI Action Proposal Created" },
  AI_PROPOSAL_REJECTED: { ar: "رفض مقترح إجراء من المساعد الذكي", en: "AI Action Proposal Rejected" },
  AI_REMINDER_CREATED: { ar: "إنشاء تذكير عبر المساعد الذكي", en: "Reminder Created via WASIT AI" },
  AI_CUSTOMER_INTERACTION_LOGGED: { ar: "توثيق تواصل عميل عبر المساعد الذكي", en: "Customer Interaction Logged via AI" },
  AI_PROCEDURE_STAGE_UPDATED: { ar: "تحديث مرحلة إجراء عبر المساعد الذكي", en: "Procedure Stage Updated via AI" },
  AI_REQUEST_QUANTITY_ADJUSTED: { ar: "تعديل كميات طلب عبر المساعد الذكي", en: "Request Quantity Adjusted via AI" },

  // Cybersecurity, Licensing, Support Access & Dev Console
  DEV_PORTAL_LOGIN: { ar: "دخول مصرح للوحة تحكم المطور", en: "Developer Portal Login" },
  DEV_PORTAL_LOGIN_BLOCKED: { ar: "حظر محاولة دخول متكررة للوحة المطور", en: "Developer Portal Brute-Force Blocked" },
  DEV_LICENSE_UPDATED: { ar: "تحديث ترخيص واشتراك النظام", en: "System License & Subscription Updated" },
  DEV_KILL_SWITCH_TOGGLED: { ar: "تغيير حالة الإيقاف الطارئ للنظام", en: "System Emergency Kill-Switch Toggled" },
  LICENSE_RENEWAL_KEY_REDEEMED: { ar: "تفعيل مفتاح تجديد اشتراك النظام", en: "System Renewal Key Redeemed" },
  SUPPORT_ACCESS_OTP_GENERATED: { ar: "إنشاء رمز دعم فني مؤقت (15 دقيقة)", en: "Temporary 15-Min Support Access OTP Generated" },
  SUPPORT_ACCESS_SESSION_STARTED: { ar: "بدء جلسة دعم فني مؤقتة بموافقة المكتب", en: "Consent-Based Support Access Session Started" },
  SUPPORT_ACCESS_SESSION_REVOKED: { ar: "إنهاء وإلغاء جلسة الدعم الفني المؤقتة", en: "Temporary Support Access Session Revoked" },
  DEV_SQL_MUTATION_EXECUTED: { ar: "تنفيذ أمر تعديل SQL محمي بنسخة احتياطية", en: "Guarded SQL Mutation Executed" },
  DEV_SQL_SNAPSHOT_RESTORED: { ar: "استعادة نسخة احتياطية لجدول قاعدة البيانات", en: "Database Table Snapshot Restored" },
  DEV_TABLE_ROW_MUTATED: { ar: "تعديل مباشر لسجل في مستكشف الجداول", en: "Direct Table Row Updated in Explorer" },
  DEV_FEATURE_FLAGS_UPDATED: { ar: "تحديث تفعيل وحدات وخصائص الباقة", en: "Vendor Feature Flags Updated" },
  DEV_BROADCAST_PUBLISHED: { ar: "نشر إشعار أو تنبيه صيانة للنظام", en: "Vendor Maintenance Notice Published" },
};

export const AUDIT_ENTITY_LABELS: Record<string, { ar: string; en: string }> = {
  User: { ar: "مستخدم", en: "User" },
  Role: { ar: "دور وظيفي", en: "Role" },
  DelegateCountry: { ar: "دولة مندوب", en: "Delegate Country" },
  Session: { ar: "جلسة دخول", en: "Session" },
  AuthOtpChallenge: { ar: "تحدي تحقق ثنائي", en: "2FA OTP Challenge" },
  OfficeProfile: { ar: "ملف المكتب", en: "Office Profile" },
  AppearanceSettings: { ar: "إعدادات المظهر والعرض", en: "Appearance Settings" },
  ServiceHub: { ar: "التحكم بالوحدات والخدمات", en: "Service Control Hub" },
  SystemBackup: { ar: "النسخة الاحتياطية للنظام", en: "System Backup" },
  DailyBackup: { ar: "نسخة احتياطية يومية", en: "Daily Backup" },
  DAILY_BACKUP: { ar: "نسخة احتياطية يومية", en: "Daily Backup" },
  IdempotencyRecord: { ar: "سجلات منع التكرار", en: "Idempotency Records" },
  AccountClosureRequest: { ar: "طلب إغلاق الحساب", en: "Account Closure Request" },
  Candidate: { ar: "مرشح", en: "Candidate" },
  CANDIDATE: { ar: "مرشح", en: "Candidate" },
  Customer: { ar: "عميل", en: "Customer" },
  CUSTOMER: { ar: "عميل", en: "Customer" },
  RecruitmentRequest: { ar: "طلب استقدام", en: "Recruitment Request" },
  REQUEST: { ar: "طلب استقدام", en: "Recruitment Request" },
  RequestLineItem: { ar: "بند طلب استقدام", en: "Request Line Item" },
  CandidateOffer: { ar: "عرض ترشيح", en: "Candidate Offer" },
  CandidateReservation: { ar: "حجز مرشح", en: "Candidate Reservation" },
  Interview: { ar: "مقابلة", en: "Interview" },
  ExternalProcedure: { ar: "إجراء خارجي", en: "External Procedure" },
  PROCEDURE_HANDOVER: { ar: "محضر تسليم", en: "Handover Record" },
  Quote: { ar: "عرض سعر", en: "Quote" },
  Invoice: { ar: "فاتورة", en: "Invoice" },
  Payment: { ar: "دفعة مالية", en: "Payment" },
  Expense: { ar: "مصروف تشغيلي", en: "Expense" },
  FINANCE: { ar: "الحسابات", en: "Finance" },
  FINANCE_QUOTE: { ar: "عرض سعر مالي", en: "Financial Quote" },
  FINANCE_INVOICE: { ar: "فاتورة مالية", en: "Financial Invoice" },
  FINANCE_EXPENSE: { ar: "مصروف تشغيلي", en: "Operational Expense" },
  DOCUMENT: { ar: "مستند ومرفق", en: "Document / Attachment" },
  RecycleBinSettings: { ar: "إعدادات سلة المهملات", en: "Recycle Bin Settings" },
  RecycleBin: { ar: "سلة المهملات", en: "Recycle Bin" },
  ProtectedDocument: { ar: "مستند محمي", en: "Protected Document" },
  Report: { ar: "تقرير", en: "Report" },
  CustomOfficeReport: { ar: "تقرير رسمي", en: "Official Report" },
  CUSTOM_REPORT: { ar: "تقرير رسمي", en: "Official Report" },
  ManualReminder: { ar: "تذكير يدوي", en: "Manual Reminder" },
  MANUAL_REMINDER: { ar: "تذكير يدوي", en: "Manual Reminder" },
  SupportTicket: { ar: "تذكرة دعم", en: "Support Ticket" },
  SUPPORT_TICKET: { ar: "تذكرة دعم", en: "Support Ticket" },
  SupportGuideArticle: { ar: "الدليل التشغيلي", en: "Operational Guide" },
  SupportSettings: { ar: "إعدادات الدعم الفني", en: "Support Settings" },
  AiAssistant: { ar: "المساعد الذكي", en: "AI Assistant" },
  AiThread: { ar: "محادثة المساعد الذكي", en: "AI Conversation" },
  AiActionProposal: { ar: "مقترح المساعد الذكي", en: "AI Action Proposal" },
  SystemLicense: { ar: "ترخيص النظام", en: "System License" },
  SupportAccessSession: { ar: "جلسة دعم فني مؤقتة", en: "Temporary Support Access" },
  DatabaseTable: { ar: "جدول قاعدة البيانات", en: "Database Table" },
  VendorControls: { ar: "إعدادات المزوّد", en: "Vendor Controls" },
};

function humanizeCodeFallback(code: string): string {
  return code
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function localizeAuditAction(action: string, lang: Lang): string {
  const clean = (action || "").trim();
  const entry = AUDIT_ACTION_LABELS[clean];
  if (entry) return lang === "ar" ? entry.ar : entry.en;
  const docEntry = DOCUMENT_ACTION_LABELS[clean];
  if (docEntry) return lang === "ar" ? docEntry.ar : docEntry.en;
  return humanizeCodeFallback(clean);
}

export function localizeAuditEntity(entityName: string, lang: Lang): string {
  const clean = (entityName || "").trim();
  const entry = AUDIT_ENTITY_LABELS[clean];
  if (entry) return lang === "ar" ? entry.ar : entry.en;
  const statusEntry = STATUS_LABELS[clean];
  if (statusEntry) return lang === "ar" ? statusEntry.ar : statusEntry.en;
  return humanizeCodeFallback(clean);
}

