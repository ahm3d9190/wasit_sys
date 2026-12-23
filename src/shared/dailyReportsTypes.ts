export type DailyReportFormat = "PDF" | "SUMMARY" | "CSV" | "HTML" | "JSON";

export type DailyReportChannel = "SYSTEM" | "EMAIL" | "WHATSAPP";

export type DailyReportSectionKey =
  | "candidates"
  | "customersRequests"
  | "matchingInterviews"
  | "externalProcedures"
  | "accounts"
  | "whatsappAlerts";

export interface DailyReportCatalogItem {
  id: string;
  section: DailyReportSectionKey;
  labelAr: string;
  labelEn: string;
  descriptionAr: string;
  descriptionEn: string;
}

export interface DailyReportCatalogSection {
  key: DailyReportSectionKey;
  labelAr: string;
  labelEn: string;
  descriptionAr: string;
  descriptionEn: string;
  items: DailyReportCatalogItem[];
}

export const ALL_DAILY_REPORT_FORMATS: DailyReportFormat[] = [
  "PDF",
  "SUMMARY",
  "CSV",
  "HTML",
  "JSON",
];

export const ALL_DAILY_REPORT_CHANNELS: DailyReportChannel[] = [
  "SYSTEM",
  "EMAIL",
  "WHATSAPP",
];

export const DAILY_REPORT_CATALOG: DailyReportCatalogSection[] = [
  {
    key: "candidates",
    labelAr: "المرشحون والسير الذاتية",
    labelEn: "Candidates & Profiles",
    descriptionAr: "مؤشرات السير الذاتية المضافة حديثاً وحالات الجاهزية والمطابقة.",
    descriptionEn: "Daily new CV profiles, readiness counts, and candidate statuses.",
    items: [
      {
        id: "candidates.new_profiles",
        section: "candidates",
        labelAr: "ملفات المرشحين الجديدة اليوم",
        labelEn: "New Candidate Profiles Today",
        descriptionAr: "عدد وتفاصيل المرشحين المضافين خلال اليوم.",
        descriptionEn: "Count and details of candidates registered today.",
      },
      {
        id: "candidates.status_breakdown",
        section: "candidates",
        labelAr: "توزيع حالات المرشحين",
        labelEn: "Candidate Status Breakdown",
        descriptionAr: "تفصيل الأعداد حسب الحالة (مسودة، جاهز، محجوز، موظف).",
        descriptionEn: "Totals segmented by status (Raw, Ready, Reserved, Hired).",
      },
      {
        id: "candidates.ready_matched",
        section: "candidates",
        labelAr: "الجاهز للمطابقة والمحجوز حالياً",
        labelEn: "Ready for Matching & Reserved",
        descriptionAr: "المرشحون المتاحون للفوري والحجوزات النشطة.",
        descriptionEn: "Available pool ready for matching plus active reservations.",
      },
      {
        id: "candidates.archived_rejected",
        section: "candidates",
        labelAr: "المرفوض والمخفي والمؤرشف",
        labelEn: "Rejected, Hidden & Archived",
        descriptionAr: "ملفات المراجعة أو المرفوضة في فحص الجودة/الـ QR.",
        descriptionEn: "Profiles rejected during screening or archived.",
      },
    ],
  },
  {
    key: "customersRequests",
    labelAr: "العملاء وطلبات الاستقدام",
    labelEn: "Customers & Recruitment Requests",
    descriptionAr: "العملاء الجدد وحالة الطلبات المفتوحة والمتأخرة والكميات المتبقية.",
    descriptionEn: "New clients, active recruitment orders, delays, and open RUQ quantities.",
    items: [
      {
        id: "customersRequests.new_customers",
        section: "customersRequests",
        labelAr: "العملاء الجدد اليوم",
        labelEn: "New Customers Added Today",
        descriptionAr: "ملفات العملاء المسجلة اليوم وإجمالي العملاء النشطين.",
        descriptionEn: "Customers created today and total active customer accounts.",
      },
      {
        id: "customersRequests.active_requests",
        section: "customersRequests",
        labelAr: "طلبات الاستقدام النشطة والمنفذة",
        labelEn: "Active & Fulfilled Requests",
        descriptionAr: "الطلبات الجارية والمنتهية وتفاصيل أحدث الطلبات.",
        descriptionEn: "Open requests, completed orders, and latest request updates.",
      },
      {
        id: "customersRequests.overdue_requests",
        section: "customersRequests",
        labelAr: "الطلبات المتأخرة أو المعلقة",
        labelEn: "Overdue & Stalled Requests",
        descriptionAr: "طلبات الاستقدام التي تجاوزت المهلة المحددة دون تقدم.",
        descriptionEn: "Orders open past SLA threshold without progress.",
      },
      {
        id: "customersRequests.open_ruq",
        section: "customersRequests",
        labelAr: "الكميات المتبقية المفتوحة (RUQ)",
        labelEn: "Remaining Open Units (RUQ)",
        descriptionAr: "إجمالي الشواغر المفتوحة المطلوب تغطيتها للعملاء.",
        descriptionEn: "Total remaining unfulfilled candidate slots across active orders.",
      },
    ],
  },
  {
    key: "matchingInterviews",
    labelAr: "المطابقة والعروض والمقابلات",
    labelEn: "Matching, Offers & Interviews",
    descriptionAr: "حركة العروض المرسلة والحجوزات ومواعيد ونتائج المقابلات.",
    descriptionEn: "Offer conversion funnel, reservations, and interview pipeline.",
    items: [
      {
        id: "matchingInterviews.offers_activity",
        section: "matchingInterviews",
        labelAr: "العروض المرسلة والمقبولة والمنتهية",
        labelEn: "Offers Sent, Accepted & Expiring",
        descriptionAr: "إحصائيات عروض الترشح وحالات القبول والرفض.",
        descriptionEn: "Candidate offer pipeline: sent, accepted, rejected, expiring.",
      },
      {
        id: "matchingInterviews.reservations_summary",
        section: "matchingInterviews",
        labelAr: "الحجوزات النشطة وبانتظار الاعتماد",
        labelEn: "Active & Pending Reservations",
        descriptionAr: "حجوزات المرشحين الجارية واعتمادات الإدارة.",
        descriptionEn: "Pending approvals and active candidate reservations.",
      },
      {
        id: "matchingInterviews.today_interviews",
        section: "matchingInterviews",
        labelAr: "مقابلات اليوم والمجدولة قريباً",
        labelEn: "Today's & Upcoming Interviews",
        descriptionAr: "جدول مقابلات الواتساب اليوم والمواعيد القادمة.",
        descriptionEn: "Today's WhatsApp interviews and upcoming schedule.",
      },
      {
        id: "matchingInterviews.pending_outcomes",
        section: "matchingInterviews",
        labelAr: "المقابلات بانتظار تسجيل النتيجة",
        labelEn: "Interviews Awaiting Outcome",
        descriptionAr: "المقابلات المنجزة زمنياً دون اعتماد النتيجة حتى الآن.",
        descriptionEn: "Past scheduled interviews still awaiting pass/reject decision.",
      },
    ],
  },
  {
    key: "externalProcedures",
    labelAr: "الإجراءات الخارجية والتسليم",
    labelEn: "External Procedures & Handover",
    descriptionAr: "تتبع مراحل مساند والفحص الطبي والتأشيرات والوصول والتسليم.",
    descriptionEn: "Musaned authorization, medicals, visas, arrivals, and official handovers.",
    items: [
      {
        id: "externalProcedures.stage_pipeline",
        section: "externalProcedures",
        labelAr: "توزيع مراحل الإجراءات الخارجية",
        labelEn: "External Stage Pipeline",
        descriptionAr: "الأعداد في مساند والتفويض والفحص الطبي والتأشيرة والسفر.",
        descriptionEn: "Pipeline counts across Musaned, medical, visa, and ticketing.",
      },
      {
        id: "externalProcedures.arrivals_handovers",
        section: "externalProcedures",
        labelAr: "الوصول والتسليم الرسمي (HIRED)",
        labelEn: "Arrivals & Official Handovers",
        descriptionAr: "العمالة الواصلة بانتظار محضر التسليم وحالات التوظيف المكتملة.",
        descriptionEn: "Arrived candidates pending handover and completed HIRED files.",
      },
      {
        id: "externalProcedures.sla_delays",
        section: "externalProcedures",
        labelAr: "تأخرات المراحل وتنبيهات المندوبين",
        labelEn: "SLA Delays & Delegate Alerts",
        descriptionAr: "الملفات المتجاوزة لمدة المرحلة وحالات عدم استجابة المندوب.",
        descriptionEn: "Procedures exceeding SLA stage thresholds.",
      },
      {
        id: "externalProcedures.cancellations_rescue",
        section: "externalProcedures",
        labelAr: "الإلغاءات وطلبات الإنقاذ",
        labelEn: "Cancellations & Order Rescue",
        descriptionAr: "الملفات الملغاة وحالات إعادة فتح الكميات للإنقاذ.",
        descriptionEn: "Cancelled external files and rescued customer requests.",
      },
    ],
  },
  {
    key: "accounts",
    labelAr: "الحسابات والمالية",
    labelEn: "Accounts & Finance",
    descriptionAr: "المديونية، الفواتير المتأخرة، التحصيل، المصروفات، عروض الأسعار والفائض.",
    descriptionEn: "Receivables/debt, overdue invoices, collections, expenses, quotes & surplus.",
    items: [
      {
        id: "accounts.receivables_debt",
        section: "accounts",
        labelAr: "المديونية (الذمم المستحقة على العملاء)",
        labelEn: "Receivables / Client Debt",
        descriptionAr: "إجمالي وتفاصيل المبالغ المتبقية غير المحصلة على فواتير العملاء.",
        descriptionEn: "Outstanding unpaid balance owed by customers across invoices.",
      },
      {
        id: "accounts.overdue_invoices",
        section: "accounts",
        labelAr: "الفواتير المتأخرة عن السداد",
        labelEn: "Overdue Invoices",
        descriptionAr: "الفواتير التي حل تاريخ استحقاقها ولم تسدد بالكامل.",
        descriptionEn: "Invoices past due date with remaining open balances.",
      },
      {
        id: "accounts.collections_payments",
        section: "accounts",
        labelAr: "التحصيل والمدفوعات وسندات القبض",
        labelEn: "Collections, Payments & Receipts",
        descriptionAr: "إجمالي المقبوضات اليومية وإجمالي التحصيلات المعتمدة.",
        descriptionEn: "Today's and cumulative approved payments and receipt vouchers.",
      },
      {
        id: "accounts.expenses",
        section: "accounts",
        labelAr: "المصروفات التشغيلية وسندات الصرف",
        labelEn: "Operational Expenses & Disbursements",
        descriptionAr: "إجمالي مصروفات التشغيل اليومية والاعتمادات.",
        descriptionEn: "Operational expenses recorded today and total expenses.",
      },
      {
        id: "accounts.quotes_summary",
        section: "accounts",
        labelAr: "عروض الأسعار المالية",
        labelEn: "Financial Quotes Summary",
        descriptionAr: "عروض الأسعار الصادرة والمقبولة وقيد المراجعة.",
        descriptionEn: "Issued, accepted, and pending financial quotes.",
      },
      {
        id: "accounts.cash_surplus",
        section: "accounts",
        labelAr: "صافي الفائض النقدي التشغيلي",
        labelEn: "Net Operational Cash Surplus",
        descriptionAr: "الفرق بين إجمالي المتحصلات وإجمالي المصروفات التشغيلية.",
        descriptionEn: "Collected receipts minus operational expenses.",
      },
    ],
  },
  {
    key: "whatsappAlerts",
    labelAr: "واتساب وتنبيهات النظام",
    labelEn: "WhatsApp & System Alerts",
    descriptionAr: "حركة رسائل واتساب والمحادثات غير المقروءة والتنبيهات الحرجة.",
    descriptionEn: "WhatsApp messaging volume, unread threads, follow-ups, and system alerts.",
    items: [
      {
        id: "whatsappAlerts.messages_activity",
        section: "whatsappAlerts",
        labelAr: "نشاط رسائل واتساب اليومية",
        labelEn: "Daily WhatsApp Message Activity",
        descriptionAr: "إجمالي الرسائل الصادرة والواردة وحالة ربط الحسابات.",
        descriptionEn: "Inbound/outbound messages today and account connection status.",
      },
      {
        id: "whatsappAlerts.unread_threads",
        section: "whatsappAlerts",
        labelAr: "المحادثات غير المقروءة والمعلقة",
        labelEn: "Unread & Pending Threads",
        descriptionAr: "عدد محادثات العملاء غير المقروءة بانتظار الرد.",
        descriptionEn: "Customer threads with unread incoming messages.",
      },
      {
        id: "whatsappAlerts.followups_promises",
        section: "whatsappAlerts",
        labelAr: "متابعات ووعود السداد عبر واتساب",
        labelEn: "WhatsApp Follow-ups & Payment Promises",
        descriptionAr: "مهام المتابعة المفتوحة ووعود الدفع المجدولة.",
        descriptionEn: "Open WhatsApp follow-up tasks and payment promises.",
      },
      {
        id: "whatsappAlerts.critical_alerts",
        section: "whatsappAlerts",
        labelAr: "تنبيهات الإدارة ومهام النظام",
        labelEn: "Critical System Alerts & Tasks",
        descriptionAr: "الإشعارات العاجلة غير المقروءة وتنبيهات التشغيل.",
        descriptionEn: "Unread urgent system alerts and operational warnings.",
      },
    ],
  },
];

export const ALL_DAILY_REPORT_ITEM_IDS: string[] = DAILY_REPORT_CATALOG.flatMap((sec) =>
  sec.items.map((item) => item.id)
);

export interface DailyReportPreset {
  id: string;
  labelAr: string;
  labelEn: string;
  descriptionAr: string;
  descriptionEn: string;
  selectedItems: string[];
}

export const DAILY_REPORT_PRESETS: DailyReportPreset[] = [
  {
    id: "all",
    labelAr: "التقرير الشامل (كل الأقسام)",
    labelEn: "Full Report (All Sections)",
    descriptionAr: "تحديد جميع الأقسام وكافة البنود التفصيلية",
    descriptionEn: "Select every operational & financial metric",
    selectedItems: [...ALL_DAILY_REPORT_ITEM_IDS],
  },
  {
    id: "accounts_receivables_only",
    labelAr: "الحسابات: المديونية فقط",
    labelEn: "Accounts: Receivables / Debt Only",
    descriptionAr: "استخراج تقرير المديونية المستحقة على العملاء فقط دون باقي البنود",
    descriptionEn: "Report ONLY client receivables/debt without other finance items",
    selectedItems: ["accounts.receivables_debt"],
  },
  {
    id: "executive_overview",
    labelAr: "الملخص التنفيذي السريع",
    labelEn: "Executive Overview",
    descriptionAr: "أهم مؤشرات اليوم لكل قسم بدون التفاصيل الثانوية",
    descriptionEn: "Core KPIs across sections without granular sub-metrics",
    selectedItems: [
      "candidates.ready_matched",
      "customersRequests.active_requests",
      "matchingInterviews.today_interviews",
      "externalProcedures.arrivals_handovers",
      "accounts.receivables_debt",
      "accounts.collections_payments",
      "whatsappAlerts.critical_alerts",
    ],
  },
  {
    id: "operations_sla",
    labelAr: "العمليات والتأخيرات الحرجة",
    labelEn: "Operations & SLA Delays",
    descriptionAr: "متابعة الطلبات المتأخرة، الإجراءات المتوقفة، والفواتير المتأخرة",
    descriptionEn: "Focus on overdue orders, delayed external files, and overdue invoices",
    selectedItems: [
      "customersRequests.overdue_requests",
      "customersRequests.open_ruq",
      "matchingInterviews.pending_outcomes",
      "externalProcedures.sla_delays",
      "accounts.overdue_invoices",
      "whatsappAlerts.critical_alerts",
    ],
  },
];

export type DailyReportLanguageMode = "AR" | "EN" | "BILINGUAL";

export interface DailyReportConfig {
  backupEnabled: boolean;
  backupTime: string; // HH:mm
  backupRetentionCount: number;
  lastAutoBackupAt: string | null;
  lastAutoBackupDate: string | null; // YYYY-MM-DD
  lastAutoBackupStatus: "SUCCESS" | "FAILED" | null;
  lastAutoBackupError?: string | null;

  reportEnabled: boolean;
  reportTime: string; // HH:mm
  selectedItems: string[];
  formats: DailyReportFormat[];
  channels: DailyReportChannel[];
  recipientName: string;
  recipientEmail: string;
  recipientWhatsapp: string;
  recipientUserIds: string[];
  language: DailyReportLanguageMode;
  lastAutoReportAt: string | null;
  lastAutoReportDate: string | null; // YYYY-MM-DD
  lastAutoReportStatus: "SUCCESS" | "PARTIAL" | "FAILED" | null;

  updatedAt: string | null;
  updatedByUserId: string | null;
  updatedByName: string | null;
}

export type DailyAutomationTrigger = "MANUAL" | "AUTO_SCHEDULED" | "AUTO_CRON";

export interface DailyBackupEntityCounts {
  users: number;
  customers: number;
  candidates: number;
  requests: number;
  offers: number;
  reservations: number;
  interviews: number;
  procedures: number;
  invoices: number;
  payments: number;
  expenses: number;
  documents: number;
  auditLogs: number;
}

export interface DailyBackupRecord {
  id: string;
  code: string;
  trigger: DailyAutomationTrigger;
  status: "SUCCESS" | "FAILED";
  dateYmd: string;
  createdAt: string;
  createdByUserId: string | null;
  createdByName: string;
  sizeBytes: number;
  entityCounts: DailyBackupEntityCounts;
  errorMessage: string | null;
  /** Sanitized full PostgreSQL office snapshot stored safely for instant JSON export */
  snapshot?: Record<string, unknown> | null;
}

export interface DailyReportChannelDelivery {
  channel: DailyReportChannel;
  status: "sent" | "queued" | "unconfigured" | "failed";
  recipient: string | null;
  detail: string;
  deliveredAt: string | null;
}

export interface DailyReportRenderedMetric {
  itemId: string;
  section: DailyReportSectionKey;
  labelAr: string;
  labelEn: string;
  primaryValue: string;
  secondaryValue?: string;
  rows: Array<{
    code?: string;
    titleAr: string;
    titleEn: string;
    value: string;
    note?: string;
  }>;
}

export interface DailyReportSectionBlock {
  section: DailyReportSectionKey;
  labelAr: string;
  labelEn: string;
  selectedItemCount: number;
  totalCatalogItemCount: number;
  metrics: DailyReportRenderedMetric[];
}

export interface DailyReportPayload {
  reportCode: string;
  generatedAt: string;
  dateYmd: string;
  officeNameAr: string;
  officeNameEn: string;
  ownerName: string;
  selectedItems: string[];
  omittedSectionsCount: number;
  sections: DailyReportSectionBlock[];
}

export interface DailyReportRunRecord {
  id: string;
  code: string;
  trigger: DailyAutomationTrigger;
  status: "SUCCESS" | "PARTIAL" | "FAILED";
  dateYmd: string;
  createdAt: string;
  createdByUserId: string | null;
  createdByName: string;
  selectedItems: string[];
  selectedSectionKeys: DailyReportSectionKey[];
  formats: DailyReportFormat[];
  channels: DailyReportChannel[];
  deliveries: DailyReportChannelDelivery[];
  summaryText: string;
  pdfBase64: string | null;
  csvText: string | null;
  htmlText: string | null;
  jsonText: string | null;
  reportData: DailyReportPayload;
}
