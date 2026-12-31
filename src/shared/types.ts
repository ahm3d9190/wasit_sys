import type { FinanceLineItem, TaxMode } from "./taxCalculator.ts";
export type { FinanceLineItem, TaxMode };

export const OPERATIONAL_PERMISSIONS = [
  "office:view",
  "office:profile:update",
  "employees:view",
  "employees:create",
  "employees:update",
  "employees:status:update",
  "employees:invitation:manage",
  "roles:view",
  "roles:assign",
  "settings:view",
  "support:view",
  "support:tickets:create",
  "support:create",
  "support:reply",
  "support:assign",
  "support:close",
  "support:guide:manage",
  "support:settings:manage",
  "candidates:view",
  "candidates:manage",
  "candidates:approve_raw_to_matching",
  "candidates:view_matching",
  "candidates:matching_suggestions:view",
  "candidates:internal_interview:manage",
  "candidates:rejected:manage",
  "customers:view",
  "customers:manage",
  "requests:view",
  "requests:manage",
  "reports:view",
  "reports:customize",
  "reports:letterhead:manage",
  "reports:print:universal",
  "reports:export",
  "external:procedures:view",
  "external:procedures:manage",
  "external:view",
  "external:stage:update",
  "external:ping:send",
  "external:handover:complete",
  "external:cancel",
  "external:records:edit",
  "external:attachments:manage",
  "external:templates:manage",
  "external:settings:manage",
  "interviews:view",
  "interviews:schedule",
  "interviews:reschedule",
  "interviews:outcome:record",
  "interviews:cancel",
  "interviews:settings:manage",
  "finance:view",
  "finance:quote:create",
  "finance:invoice:create",
  "finance:payment:record",
  "finance:expense:record",
  "finance:reversal:create",
  "finance:attachments:manage",
  "finance:metadata:edit",
  "finance:settings:manage",
  "finance:audit_log:view",
  "finance:statement:view",
  "finance:profitability:view",
  "finance:invoice:delete",
  "finance:expense:approve",
  "finance:export",
  "finance:actor:view",
  "finance:treasury:manage",
  "finance:journal:view",
  "finance:vat:view",
  "finance:candidate_ledger:view",
  "finance:candidate_ledger:manage",
  "finance:payroll:view",
  "finance:payroll:manage",
  "office:central_logs:view",
  "logs:section:view",
  "logs:profile_360:view",
  "logs:employee_tasks:view",
  "logs:owner_activity:view",
  "logs:sync:view",
  "recycle:view",
  "recycle:restore",
  "recycle:purge",
  "recycle:settings:manage",
  "assistant:settings:manage",
  "notifications:settings:manage",
  "settings:notifications:manage",
  "can_view_entity_audit_log",
] as const;

export const FOUNDATION_PERMISSIONS = [
  "auth:login",
  "dashboard:view",
  "users:manage",
  "roles:manage",
  "audit:view",
  "office:manage",
] as const;

export const SOVEREIGN_PERMISSIONS = [
  "office:manage",
  "users:manage",
  "roles:manage",
] as const;

export type OperationalPermission = (typeof OPERATIONAL_PERMISSIONS)[number];
export type FoundationPermission = (typeof FOUNDATION_PERMISSIONS)[number];
export type SovereignPermission = (typeof SOVEREIGN_PERMISSIONS)[number];
export type PermissionCode = OperationalPermission | FoundationPermission;

export const CANONICAL_ROLE_NAMES = [
  "General Manager",
  "Operations Manager",
  "Supervisor",
  "Representative",
  "Candidate Officer",
  "Customer Service",
] as const;

export type CanonicalRoleName = (typeof CANONICAL_ROLE_NAMES)[number];

export type UserStatus = "ACTIVE" | "PENDING_ACTIVATION" | "SUSPENDED" | "DEACTIVATED";

export type CandidateStatus =
  | "NEW"
  | "UNDER_REVIEW"
  | "INTERVIEWED_INTERNALLY"
  | "AVAILABLE_FOR_MATCHING"
  | "REJECTED_INTERNALLY"
  | "RESERVED"
  | "HIRED"
  | "WITHDRAWN";

export type CustomerType = "INDIVIDUAL" | "COMPANY";

export type RequestStatus = "OPEN" | "IN_PROGRESS" | "PARTIALLY_FULFILLED" | "COMPLETED" | "CANCELLED";

export type OfferStatus =
  | "OFFERED"
  | "INTERVIEW_SCHEDULED"
  | "ACCEPTED_BY_CUSTOMER"
  | "REJECTED_BY_CUSTOMER"
  | "AUTO_SUPERSEDED"
  | "EXPIRED"
  | "CANCELLED"
  | "CANCELLED_AFTER_ACCEPTANCE"
  | "COMPLETED";

export type OfferFeedbackType = "ACCEPTED" | "REJECTED" | "REQUEST_INTERVIEW" | "PENDING";

export type ReservationStatus = "ACTIVE" | "COMPLETED_HIRED" | "CANCELLED_RELEASED";

export type InterviewAttemptStatus =
  | "SCHEDULED"
  | "RESCHEDULED"
  | "COMPLETED_ACCEPTED"
  | "COMPLETED_REJECTED"
  | "PENDING_DECISION"
  | "NO_SHOW"
  | "CANDIDATE_WITHDREW"
  | "CANCELLED";

export type ExternalProcedureStage =
  | "INITIATED"
  | "GOV_AUTH_PENDING"
  | "MEDICAL_CHECK"
  | "MEDICAL_FAILED"
  | "VISA_ISSUED"
  | "TICKET_BOOKED"
  | "TRAVELLED"
  | "ARRIVED_PENDING_HANDOVER"
  | "HANDED_OVER"
  | "FILE_CANCELLED"
  | "CANCELLED";

export type PaymentMethod = "CASH" | "BANK_TRANSFER" | "OTHER";
export type PaymentType = "FULL" | "PARTIAL" | "ADVANCE" | "MILESTONE" | "REFUND";
export type VoucherType = "RECEIPT" | "PAYMENT";
export type VoucherStatus = "ISSUED" | "APPROVED" | "VOIDED";
export type InvoiceStatus = "DRAFT" | "ISSUED" | "PARTIALLY_PAID" | "PAID" | "REFUNDED" | "VOIDED";
export type QuoteStatus = "DRAFT" | "SENT" | "ACCEPTED" | "REJECTED" | "EXPIRED";

export type NotificationChannel = "IN_APP" | "WHATSAPP" | "SMS" | "EMAIL";
export type NotificationPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export type NotificationSoundType = "standard" | "urgent" | "reminder";
export type OutboxStatus = "PENDING" | "PROCESSING" | "SENT" | "FAILED" | "DEAD_LETTER" | "CANCELLED";
export type ReminderRecurrence = "ONCE" | "DAILY" | "WEEKLY" | "MONTHLY";
export type ReminderPriority = "NORMAL" | "IMPORTANT" | "URGENT";
export type ReminderLinkedType = "CUSTOMER" | "CANDIDATE" | "REQUEST" | "PROCEDURE" | "INVOICE" | "GENERAL";

export interface NotificationSystemSettings {
  enforceAllNotificationsSound: boolean;
  defaultSoundVolume: number; // 0..100
  slaCheckIntervalMinutes: number; // 5..180
  dedupWindowMinutes: number; // 1..60
  updatedAt?: string | null;
  updatedByUserId?: string | null;
  updatedByName?: string | null;
}

export interface PermissionCatalogItem {
  code: PermissionCode;
  module: string;
  displayNameAr: string;
  displayNameEn: string;
  category: "OPERATIONAL" | "FOUNDATION";
  isSovereign?: boolean;
}

export interface RoleRecord {
  id: string;
  name: string;
  displayNameAr: string;
  descriptionAr: string;
  descriptionEn: string;
  isSystem: boolean;
  isCustom?: boolean;
  hierarchyTier?: "OFFICE_MANAGER" | "SUPERVISOR" | "OPERATIONAL" | "CUSTOM";
  permissionCodes: PermissionCode[];
}

export interface DelegateCountryRecord {
  id: string;
  nameAr: string;
  nameEn: string;
  createdAt: string;
  createdByUserId?: string | null;
}

export interface UserPermissionOverrides {
  granted: PermissionCode[];
  revoked: PermissionCode[];
}

export interface UserFieldMasking {
  hideFinancialAmounts: boolean;
  hideClientPhones: boolean;
  hideSponsorDetails: boolean;
}

export interface InterviewFeatureFlags {
  conflictDetectorEnabled: boolean;
  batchSchedulingEnabled: boolean;
  quickRescheduleEnabled: boolean;
  liveCompanionEnabled: boolean;
  noShowRetryEnabled: boolean;
  directAtomicBookingEnabled: boolean;
  smartRemindersEnabled: boolean;
}

export const DEFAULT_INTERVIEW_FEATURES: InterviewFeatureFlags = {
  conflictDetectorEnabled: true,
  batchSchedulingEnabled: true,
  quickRescheduleEnabled: true,
  liveCompanionEnabled: true,
  noShowRetryEnabled: true,
  directAtomicBookingEnabled: true,
  smartRemindersEnabled: true,
};

export interface ExternalProcedureFeatureFlags {
  slaRadarEnabled: boolean;
  smartPingEscalationEnabled: boolean;
  stageProofAttachmentsEnabled: boolean;
  clientRescueFlowEnabled: boolean;
  delegateScorecardEnabled: boolean;
  smartDelayAlertsEnabled: boolean;
}

export interface ExternalProcedureSlaDays {
  INITIATED: number;
  GOV_AUTH_PENDING: number;
  MEDICAL_CHECK: number;
  VISA_ISSUED: number;
  TICKET_BOOKED: number;
  TRAVELLED: number;
  ARRIVED_PENDING_HANDOVER: number;
}

export interface ExternalProcedureTemplates {
  GOV_AUTH_PENDING: string;
  MEDICAL_CHECK: string;
  VISA_ISSUED: string;
  TICKET_BOOKED: string;
  TRAVELLED: string;
  ARRIVED_PENDING_HANDOVER: string;
  CLIENT_RESCUE_APOLOGY: string;
  CANDIDATE_DIRECT_CHECK: string;
}

export interface ExternalProcedureSettings {
  features: ExternalProcedureFeatureFlags;
  slaDays: ExternalProcedureSlaDays;
  templates: ExternalProcedureTemplates;
}

export const DEFAULT_EXTERNAL_PROCEDURE_FEATURES: ExternalProcedureFeatureFlags = {
  slaRadarEnabled: true,
  smartPingEscalationEnabled: true,
  stageProofAttachmentsEnabled: true,
  clientRescueFlowEnabled: true,
  delegateScorecardEnabled: true,
  smartDelayAlertsEnabled: true,
};

export const DEFAULT_EXTERNAL_PROCEDURE_SLA_DAYS: ExternalProcedureSlaDays = {
  INITIATED: 2,
  GOV_AUTH_PENDING: 4,
  MEDICAL_CHECK: 5,
  VISA_ISSUED: 7,
  TICKET_BOOKED: 4,
  TRAVELLED: 2,
  ARRIVED_PENDING_HANDOVER: 1,
};

export const DEFAULT_EXTERNAL_PROCEDURE_TEMPLATES: ExternalProcedureTemplates = {
  GOV_AUTH_PENDING:
    "السلام عليكم أ/ {delegateName}، نرجو متابعة وتحديث مرحلة التفويض/مساند للمرشحة {candidateName} ({procedureCode}) — عقد مساند: {musanedNo} — العميل: {customerName}.",
  MEDICAL_CHECK:
    "السلام عليكم أ/ {delegateName}، نرجو تزويدنا بنتيجة ومرفق الفحص الطبي للمرشحة {candidateName} ({procedureCode}) — عقد مساند: {musanedNo}.",
  VISA_ISSUED:
    "السلام عليكم أ/ {delegateName}، نرجو تأكيد إصدار التأشيرة وإرفاق نسخة منها للمرشحة {candidateName} ({procedureCode}) — رقم التأشيرة: {visaNo}.",
  TICKET_BOOKED:
    "السلام عليكم أ/ {delegateName}، نرجو تأكيد حجز التذكرة وتفاصيل الرحلة للمرشحة {candidateName} ({procedureCode}) — رقم التأشيرة: {visaNo}.",
  TRAVELLED:
    "السلام عليكم أ/ {delegateName}، نرجو تأكيد صعود الطائرة وموعد الوصول المحدّث للمرشحة {candidateName} ({procedureCode}) — الرحلة: {flightNo}.",
  ARRIVED_PENDING_HANDOVER:
    "السلام عليكم أ/ {delegateName}، وصلت المرشحة {candidateName} ({procedureCode}) وبانتظار توثيق محضر التسليم الموقع ومطابقة هوية المستلم للعميل {customerName}.",
  CLIENT_RESCUE_APOLOGY:
    "السلام عليكم أ/ {customerName}، نعتذر لكم عن تعذّر استكمال سفر المرشحة ({candidateName}) لظروف خارجة عن الإرادة، وقد تم تحرير المقعد فوراً على طلبكم ({requestCode}) وتجهيز بدائل معتمدة ومطابقة لمواصفاتكم للعرض عليكم اليوم بإذن الله — {officeName}.",
  CANDIDATE_DIRECT_CHECK:
    "Hello {candidateName}, this is {officeName} regarding your recruitment file ({procedureCode}, Musaned: {musanedNo}). Could you please confirm your current status and readiness to travel?",
};

export const DEFAULT_EXTERNAL_PROCEDURE_SETTINGS: ExternalProcedureSettings = {
  features: DEFAULT_EXTERNAL_PROCEDURE_FEATURES,
  slaDays: DEFAULT_EXTERNAL_PROCEDURE_SLA_DAYS,
  templates: DEFAULT_EXTERNAL_PROCEDURE_TEMPLATES,
};

export interface FinanceFeatureFlags {
  vatCalculatorEnabled: boolean;
  quoteToInvoiceEnabled: boolean;
  whatsappFinanceRemindersEnabled: boolean;
  requestProfitabilityEnabled: boolean;
  receiptAttachmentsEnabled: boolean;
  audioNotificationsEnabled: boolean;
}

export interface FinanceTemplates {
  QUOTE_SHARE: string;
  PAYMENT_REMINDER: string;
  RECEIPT_DELIVERY: string;
}

export interface FinanceSettings {
  features: FinanceFeatureFlags;
  defaultVatRate: number;
  defaultInvoiceDueDays: number;
  defaultQuoteValidityDays: number;
  officeTaxNumber: string | null;
  officeIban: string | null;
  templates: FinanceTemplates;
}

export const DEFAULT_FINANCE_FEATURES: FinanceFeatureFlags = {
  vatCalculatorEnabled: true,
  quoteToInvoiceEnabled: true,
  whatsappFinanceRemindersEnabled: true,
  requestProfitabilityEnabled: true,
  receiptAttachmentsEnabled: true,
  audioNotificationsEnabled: true,
};

export const DEFAULT_FINANCE_TEMPLATES: FinanceTemplates = {
  QUOTE_SHARE:
    "السلام عليكم أ/ {customerName}، نرفق لكم تفاصيل عرض السعر رقم ({code}) لطلب الاستقدام ({requestCode}) بإجمالي {amountSar} ر.س، صالح حتى {validUntil}. يسعدنا تأكيدكم لاعتماد العرض وإصدار الفاتورة — {officeName}.",
  PAYMENT_REMINDER:
    "السلام عليكم أ/ {customerName}، نذكركم بلطف باستحقاق الفاتورة رقم ({code}) المرتبطة بطلب الاستقدام ({requestCode}) بمبلغ متبقٍ قدره {remainingSar} ر.س، تاريخ الاستحقاق: {dueDate}.{ibanLine} — {officeName}.",
  RECEIPT_DELIVERY:
    "السلام عليكم أ/ {customerName}، تم استلام دفعتكم بنجاح بمبلغ {amountSar} ر.س وإصدار سند القبض الرسمي رقم ({code}) لطلب الاستقدام ({requestCode}). نشكركم على ثقتكم — {officeName}.",
};

export const DEFAULT_FINANCE_SETTINGS: FinanceSettings = {
  features: DEFAULT_FINANCE_FEATURES,
  defaultVatRate: 15,
  defaultInvoiceDueDays: 7,
  defaultQuoteValidityDays: 14,
  officeTaxNumber: null,
  officeIban: null,
  templates: DEFAULT_FINANCE_TEMPLATES,
};

export interface ReportFeatureFlags {
  visualChartsEnabled: boolean;
  universalPrintHubEnabled: boolean;
  analyticalContentEditEnabled: boolean;
  officialStampDefaultOn: boolean;
}

export interface ReportSettings {
  features: ReportFeatureFlags;
  defaultLetterheadFooterAr: string;
  defaultLetterheadFooterEn: string;
}

export const DEFAULT_REPORT_FEATURES: ReportFeatureFlags = {
  visualChartsEnabled: true,
  universalPrintHubEnabled: true,
  analyticalContentEditEnabled: true,
  officialStampDefaultOn: true,
};

export const DEFAULT_REPORT_SETTINGS: ReportSettings = {
  features: DEFAULT_REPORT_FEATURES,
  defaultLetterheadFooterAr:
    "س ت: 7034477831 · المملكة العربية السعودية · مدينة جدة، ثلوث بني شهر، حي النزهة",
  defaultLetterheadFooterEn:
    "C.R: 7034477831 · Kingdom of Saudi Arabia · Jeddah City, Thalut Bani Shahr, Al-Nuzha district",
};

export type WasitFontFamily =
  | "tajawal"
  | "cairo"
  | "ibm-plex"
  | "almarai"
  | "noto-kufi"
  | "system";

export type WasitDisplayScale = 0.85 | 0.95 | 1 | 1.1 | 1.2;

export type WasitLayoutDensity = "compact" | "balanced" | "spacious";

export type IdleTimeoutMinutes = 15 | 30 | 60 | 120 | 0;

export interface AppearanceSettings {
  themeId: string;
  mode: "light" | "dark";
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  fontFamily: WasitFontFamily;
  displayScale: WasitDisplayScale;
  density: WasitLayoutDensity;
  enforceOfficeWide?: boolean;
  updatedAt?: string;
}

export const DEFAULT_APPEARANCE_SETTINGS: AppearanceSettings = {
  themeId: "wasit-classic",
  mode: "light",
  primaryColor: "#17243A",
  secondaryColor: "#167D83",
  accentColor: "#D69A36",
  fontFamily: "tajawal",
  displayScale: 1,
  density: "balanced",
  enforceOfficeWide: false,
};

export interface ServiceHubConfig {
  interviewFeatures: InterviewFeatureFlags;
  externalProcedureFeatures: ExternalProcedureFeatureFlags;
  financeFeatures: FinanceFeatureFlags;
  reportFeatures: ReportFeatureFlags;
  assistantBotVisible: boolean;
}

export type QrPlacement = "bottom_signatures" | "top_header_left";
export type QrContentMode = "reference_verify" | "official_url";
export type QrSizePx = 72 | 84 | 96;

export interface QrCodeSettings {
  qrOnReports: boolean;
  qrOnCandidateProposals: boolean;
  qrOnVouchers: boolean;
  qrOnTaxInvoices: true; // Always mandatory by ZATCA compliance
  placement: QrPlacement;
  contentMode: QrContentMode;
  customBaseUrl: string;
  sizePx: QrSizePx;
  updatedAt?: string | null;
  updatedByUserId?: string | null;
  updatedByName?: string | null;
}

export const DEFAULT_QR_CODE_SETTINGS: QrCodeSettings = {
  qrOnReports: true,
  qrOnCandidateProposals: true,
  qrOnVouchers: true,
  qrOnTaxInvoices: true,
  placement: "bottom_signatures",
  contentMode: "reference_verify",
  customBaseUrl: "",
  sizePx: 84,
  updatedAt: null,
  updatedByUserId: null,
  updatedByName: null,
};

export type BrandingCardIconKey =
  | "clipboard"
  | "users"
  | "plane"
  | "fileText"
  | "shield"
  | "building"
  | "sparkles"
  | "checkCircle"
  | "briefcase"
  | "award"
  | "globe"
  | "clock";

export interface WelcomeFeatureCard {
  id: string;
  title: string;
  description: string;
  icon: BrandingCardIconKey;
}

export interface BrandingContentSettings {
  welcomeHeadingPrimary: string;
  welcomeHeadingAccent: string;
  welcomeSubtitle: string;
  welcomeCtaLabel: string;
  welcomeCards: WelcomeFeatureCard[];
  loginTitle: string;
  loginSubtitle: string;
  loginSecurityNote: string;
  loginButtonLabel: string;
  updatedAt?: string | null;
  updatedByUserId?: string | null;
  updatedByName?: string | null;
}

export const DEFAULT_BRANDING_CONTENT: BrandingContentSettings = {
  welcomeHeadingPrimary: "مرحباً بك في نظام إدارة عمليات",
  welcomeHeadingAccent: "وسيط التعاون للاستقدام",
  welcomeSubtitle:
    "منظومة متكاملة لإدارة دورة الاستقدام بالكامل – من استقبال طلبات العملاء وتحليل ملفات المراحل، إلى متابعة المرشحات والإجراءات الخارجية والعمليات المالية وإصدار التقارير الرسمية المعتمدة.",
  welcomeCtaLabel: "الدخول إلى النظام",
  welcomeCards: [
    {
      id: "card-requests",
      title: "طلبات الاستقدام ومراحلها",
      description: "متابعة دقيقة للأعداد والتأشيرات مع استيراد ذكي مباشر لملفات PDF و Excel.",
      icon: "clipboard",
    },
    {
      id: "card-candidates",
      title: "المرشحات والمطابقة",
      description: "إدارة ملفات المرشحات والمقابلات والحجوزات وربطها التلقائي بطلبات العملاء.",
      icon: "users",
    },
    {
      id: "card-procedures",
      title: "الإجراءات الخارجية والتسليم",
      description: "تتبع الفحص الطبي والبصمة وتختيم التأشيرة والتذاكر حتى التسليم الرسمي.",
      icon: "plane",
    },
    {
      id: "card-reports",
      title: "التقارير الرسمية والمالية",
      description: "محرر تقارير رسمية مباشرة على ورق المكتب المعتمد مع إدارة السندات والفواتير.",
      icon: "fileText",
    },
  ],
  loginTitle: "تسجيل الدخول إلى النظام",
  loginSubtitle: "أدخل بيانات الاعتماد الخاصة بك للوصول إلى لوحة عمليات المكتب",
  loginSecurityNote: "جلسة عمل محمية ومراقبة وفق صلاحيات المكتب المعتمدة",
  loginButtonLabel: "دخول آمن",
  updatedAt: null,
  updatedByUserId: null,
  updatedByName: null,
};

export const DEFAULT_BRANDING_CONTENT_EN: BrandingContentSettings = {
  welcomeHeadingPrimary: "Welcome to Operations Management",
  welcomeHeadingAccent: "Wasit Al-Taawon Recruitment",
  welcomeSubtitle:
    "An integrated platform to manage the full recruitment lifecycle — from client orders and file analysis to candidate matching, external procedures, SAR finance, and official letterhead reports.",
  welcomeCtaLabel: "Enter System",
  welcomeCards: [
    {
      id: "card-requests",
      title: "Orders & Stages",
      description: "Accurate tracking of quotas and visas with smart direct import from PDF and Excel files.",
      icon: "clipboard",
    },
    {
      id: "card-candidates",
      title: "Candidates & Matching",
      description: "Manage candidate profiles, interviews, and atomic reservations linked directly to client orders.",
      icon: "users",
    },
    {
      id: "card-procedures",
      title: "External Procedures",
      description: "Track medical checks, biometrics, visa stamping, and flight tickets through official handover.",
      icon: "plane",
    },
    {
      id: "card-reports",
      title: "Official & Finance Reports",
      description: "Direct official letterhead report editor alongside vouchers, invoices, and 15% VAT finance.",
      icon: "fileText",
    },
  ],
  loginTitle: "Sign In to System",
  loginSubtitle: "Enter your credentials to access the office operations dashboard",
  loginSecurityNote: "Protected and audited session governed by office RBAC policies",
  loginButtonLabel: "Secure Sign In",
  updatedAt: null,
  updatedByUserId: null,
  updatedByName: null,
};

export type AuthOtpChannel = "EMAIL" | "WHATSAPP";

export interface OfficeSecurityOtpSettings {
  managerOtpEnabled: boolean;
  defaultChannel: AuthOtpChannel;
  approvedWhatsappNumber: string | null;
  otpTtlMinutes: number;
  updatedAt?: string | null;
  updatedByName?: string | null;
}

export const DEFAULT_OFFICE_SECURITY_OTP_SETTINGS: OfficeSecurityOtpSettings = {
  managerOtpEnabled: false,
  defaultChannel: "EMAIL",
  approvedWhatsappNumber: null,
  otpTtlMinutes: 10,
  updatedAt: null,
  updatedByName: null,
};

export interface AuthOtpChannelStatus {
  channel: AuthOtpChannel;
  configured: boolean;
  maskedTarget: string | null;
  noteAr?: string;
  noteEn?: string;
}

export interface AuthCapabilitiesSummary {
  emailConfigured: boolean;
  whatsappConfigured: boolean;
  managerOtpEnabled: boolean;
  defaultOtpChannel: AuthOtpChannel;
}

export interface OfficeProfile {
  id: string;
  nameAr: string;
  nameEn: string;
  crNumber: string | null;
  licenseNumber: string | null;
  phone: string | null;
  email: string | null;
  addressAr: string | null;
  addressEn: string | null;
  city?: string | null;
  logoDataUrl?: string | null;
  stampDataUrl?: string | null;
  managerName?: string | null;
  managerSignatureDataUrl?: string | null;
  ownerId: string | null;
  isInitialized?: boolean;
  claimedAt: string | null;
  claimSecretHash: string | null;
  claimKeyIssuedAt: string | null;
  ownerRecoveryKeyUpdatedAt?: string | null;
  settings: {
    quietHoursStart: string;
    quietHoursEnd: string;
    whatsappProvider: string;
    smsProvider: string;
    whatsappEnabled: boolean;
    smsEnabled: boolean;
    googleDriveSyncEmail?: string | null;
    offerValidityDays: number | null; // NOA-1 configurable
    medicalFailureReplacementMode: "MANUAL_REQUIRED"; // NOA-2 recommended manual
    storageMode: "LOCAL_VAULT"; // NOA-3 local protected vault
    systemFrozen?: boolean;
    systemFrozenAt?: string | null;
    systemFrozenReason?: string | null;
    securityOtp?: OfficeSecurityOtpSettings;
    interviewFeatures?: InterviewFeatureFlags;
    externalProcedureSettings?: ExternalProcedureSettings;
    financeSettings?: FinanceSettings;
    reportSettings?: ReportSettings;
    appearanceSettings?: AppearanceSettings;
    recycleBinSettings?: RecycleBinSettings;
    supportSettings?: SupportSettings;
    qrSettings?: QrCodeSettings;
    brandingContent?: BrandingContentSettings;
    assistantBotVisible?: boolean;
    eodReportEnabled?: boolean;
    eodReportTime?: string;
    eodIncludeEmployeeIndividualReports?: boolean;
    eodReportRecipientUserIds?: string[];
    eodLastDispatchedDate?: string | null;
  };
  updatedAt: string;
}

export type RecycleBinRetentionDays = 30 | 60 | 90 | 0;

export interface RecycleBinSettings {
  retentionDays: RecycleBinRetentionDays;
  requirePasswordForPurge: boolean;
  updatedAt?: string;
}

export const DEFAULT_RECYCLE_BIN_SETTINGS: RecycleBinSettings = {
  retentionDays: 90,
  requirePasswordForPurge: true,
};

export interface SupportSettings {
  urgentAudioAlertsEnabled: boolean;
  allowStaffReopenClosed: boolean;
  allowSupervisorsEditGuide: boolean;
  updatedAt?: string;
}

export const DEFAULT_SUPPORT_SETTINGS: SupportSettings = {
  urgentAudioAlertsEnabled: true,
  allowStaffReopenClosed: true,
  allowSupervisorsEditGuide: true,
};

export interface PublicUser {
  id: string;
  email: string;
  username?: string | null;
  fullName: string;
  phone: string | null;
  status: UserStatus;
  isOfficeOwner: boolean;
  roleIds: string[];
  roles: string[];
  permissions: PermissionCode[];
  delegateCountry?: string | null;
  countryScopedAccess?: boolean;
  permissionOverrides?: UserPermissionOverrides;
  lockedSections?: Array<keyof ModuleVisibilityMap>;
  fieldMasking?: UserFieldMasking;
  effectiveVisibility?: ModuleVisibilityMap;
  lastLoginAt: string | null;
  createdAt: string;
  hasActiveInvitation?: boolean;
  invitationExpiresAt?: string | null;
  activeInvitationUrl?: string | null;
  appearancePrefs?: AppearanceSettings;
  idleTimeoutMinutes?: IdleTimeoutMinutes;
  notificationPrefs: {
    inApp: boolean;
    whatsapp: boolean;
    sms: boolean;
    consentGiven: boolean;
    quietHoursStart: string;
    quietHoursEnd: string;
    modulePreferences?: Record<string, boolean>;
  };
}

export interface SessionInfo {
  id: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
  expiresAt: string;
  absoluteExpiresAt: string;
  isCurrent: boolean;
}

export interface ModuleVisibilityMap {
  dashboard: boolean;
  office: boolean;
  candidates: boolean;
  customers: boolean;
  requests: boolean;
  matching: boolean;
  interviews: boolean;
  procedures: boolean;
  finance: boolean;
  reports: boolean;
  settings: boolean;
  support: boolean;
  audit: boolean;
  recycleBin: boolean;
}

export interface QuantityMetrics {
  orq: number; // Original Requested Quantity (immutable baseline)
  cq: number;  // Cancelled Quantity
  erq: number; // Effective Requested Quantity = ORQ - CQ
  aaq: number; // Active + Completed Hired Reservations
  dhq: number; // Delivered & Hired Quantity
  ipq: number; // In-Progress Quantity = AAQ - DHQ
  ruq: number; // Remaining Unfilled Quantity = ERQ - AAQ
}

export interface RequestLineItem {
  id: string;
  requestId: string;
  profession: string;
  nationality: string;
  religion: string | null;
  gender?: "FEMALE" | "MALE" | "ANY" | null;
  minAge: number | null;
  maxAge: number | null;
  minExperienceYears?: number | null;
  maxSalarySar: number | null;
  requireGccExperience: boolean;
  serviceDeliveryType?: ServiceDeliveryType | null;
  minHeightCm?: number | null;
  maxHeightCm?: number | null;
  minWeightKg?: number | null;
  maxWeightKg?: number | null;
  notes: string | null;
  quantities: QuantityMetrics;
  quantityHistory: Array<{
    id: string;
    delta: number;
    type: "INITIAL" | "ADDITION" | "REDUCTION" | "RESERVATION" | "CANCELLATION_RELEASE" | "HANDOVER_HIRED";
    reason: string;
    actorUserId: string;
    createdAt: string;
  }>;
}

export interface RecruitmentStageRow {
  id: string;
  officer: string;
  location: string;
  customerName: string;
  jobOrderDate: string;
  candidateName: string;
  candidateNumber: string;
  specialization: string;
  nationality: string;
  procedures: string;
  procedureDate: string;
  visaType: string;
  visaNo: string;
  deployment: string;
  stageStatus: string;
  notes: string;
  isBackout: boolean;
  linkedCandidateId?: string | null;
  linkedProcedureId?: string | null;
  sourceFileName?: string | null;
}

export interface ArchivedRequestSnapshot {
  id: string;
  archivedAt: string;
  archivedByUserId: string;
  archivedByName: string;
  reason: string;
  sourceFileName: string | null;
  status: RequestStatus;
  lineItems: RequestLineItem[];
  stageRows: RecruitmentStageRow[];
}

export interface RecruitmentRequest {
  id: string;
  code: string;
  customerId: string;
  assignedUserId: string;
  status: RequestStatus;
  priority: NotificationPriority;
  notes: string | null;
  jobOrderDate?: string | null;
  location?: string | null;
  officerName?: string | null;
  lineItems: RequestLineItem[];
  stageRows?: RecruitmentStageRow[];
  archivedRevisions?: ArchivedRequestSnapshot[];
  createdAt: string;
  updatedAt: string;
}

export interface CustomerRecord {
  id: string;
  code: string;
  customerType: CustomerType;
  fullName: string;
  companyName: string | null;
  nationalIdOrIqama: string | null; // Strict individual identifier
  hijriDobOrIqamaExpiry?: string | null; // Hijri DOB or Iqama expiry for Musaned inquiry
  crNumber: string | null;          // Strict company/establishment identifier
  phone: string;                    // Non-unique (family shared phone allowed)
  secondaryPhone: string | null;
  email: string | null;
  city: string;
  address: string | null;
  taxNumber?: string | null;
  consentNotifications: boolean;
  interactions: Array<{
    id: string;
    note: string;
    channel: string;
    actorUserId: string;
    createdAt: string;
  }>;
  createdAt: string;
}

export type CandidatePipelineStage =
  | "INCOMING_QR"
  | "RAW_FILES"
  | "APPROVED_MATCHING"
  | "REJECTED_QR"
  | "REJECTED_INTERNALLY";

export type CandidateIntakeSource =
  | "STAFF_UPLOAD"
  | "MANUAL"
  | "BULK_FOLDER"
  | "DELEGATE_UPLOAD"
  | "QR_PORTAL";

export interface CandidateIntakeToken {
  token: string;
  labelAr: string;
  delegateName: string | null;
  createdByUserId: string;
  createdAt: string;
  active: boolean;
}

export type ServiceDeliveryType = "HOME_SERVICE" | "SALON_ONLY" | "MULTI";

export type CandidateDocumentType =
  | "CV"
  | "PASSPORT"
  | "PHOTO"
  | "MEDICAL"
  | "EXPERIENCE_CERT"
  | "DRIVING_LICENSE"
  | "POLICE_CLEARANCE"
  | "PORTFOLIO"
  | "VIDEO"
  | "OTHER";

export interface CandidateRecord {
  id: string;
  code: string;
  fullName: string;
  nationality: string;
  profession: string;
  dateOfBirth: string;
  age: number; // Derived from DOB
  religion: string;
  passportMasked: string; // Always masked in standard responses
  experienceYears: number;
  gccExperience: boolean;
  skills: string[];
  expectedSalarySar: number;
  heightCm: number | null;
  weightKg: number | null;
  cvSource: string;
  email?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  emergencyContactRelation?: string | null;
  gender?: "FEMALE" | "MALE" | null;
  maritalStatus?: string | null;
  childrenCount?: number | null;
  placeOfBirth?: string | null;
  currentCountry?: string | null;
  currentCity?: string | null;
  currentAddress?: string | null;
  passportIssueDate?: string | null;
  passportExpiryDate?: string | null;
  passportIssuePlace?: string | null;
  secondaryProfession?: string | null;
  previousCountries?: string | null;
  educationLevel?: string | null;
  arabicLevel?: string | null;
  englishLevel?: string | null;
  otherLanguages?: string | null;
  availabilityToTravel?: string | null;
  hasDrivingLicense?: boolean;
  serviceDeliveryType?: ServiceDeliveryType | null;
  applicantNotes?: string | null;
  consentConfirmed?: boolean;
  hasVideo: boolean;
  internalInterviewScore: number | null;
  internalInterviewNotes: string | null;
  aiFollowUpEnabled?: boolean;
  internalInterviewChannel?: string | null;
  internalInterviewLogs?: Array<{
    id: string;
    channel: string;
    notes: string;
    rating?: number | null;
    authorUserId: string;
    authorName: string;
    createdAt: string;
    updatedAt?: string | null;
  }>;
  rejectedAt?: string | null;
  rejectedByUserId?: string | null;
  rejectedByName?: string | null;
  rejectionReason?: string | null;
  autoDeleteAt?: string | null;
  preRejectStage?: CandidatePipelineStage | null;
  medicalStatus?: "FIT" | "PENDING" | "UNFIT" | null;
  status: CandidateStatus;
  hasOperationalBlock: boolean;
  operationalBlockReason: string | null;
  isHidden?: boolean;
  hiddenAt?: string | null;
  hiddenByUserId?: string | null;
  cvMarkdown?: string | null;
  cvFileName?: string | null;
  pipelineStage?: CandidatePipelineStage;
  intakeSource?: CandidateIntakeSource;
  uploadedByDelegateName?: string | null;
  uploadedByUserId?: string | null;
  intakeToken?: string | null;
  trackingToken?: string | null;
  verifiedByUserId?: string | null;
  verifiedAt?: string | null;
  documentIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface OfferFeedbackRecord {
  id: string;
  feedbackType: OfferFeedbackType;
  notes: string;
  recordedByUserId: string;
  recordedByName: string;
  createdAt: string;
}

export type CancellationReasonCategory =
  | "CANDIDATE_WITHDREW"
  | "MEDICAL_UNFIT"
  | "CLIENT_CANCELLED"
  | "VISA_ISSUE"
  | "OTHER";

export interface CandidateOffer {
  id: string;
  code: string;
  requestId: string;
  lineItemId: string;
  customerId: string;
  candidateId: string;
  status: OfferStatus;
  offeredByUserId: string;
  matchScore?: number;
  matchReasons: string[];
  mismatchReasons: string[];
  feedbacks: OfferFeedbackRecord[];
  softHoldUntil?: string | null;
  scheduledInterviewAt?: string | null;
  expiresAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CandidateReservation {
  id: string;
  code: string;
  offerId: string;
  requestId: string;
  lineItemId: string;
  customerId: string;
  candidateId: string;
  status: ReservationStatus;
  approvedByUserId: string;
  cancellationRequest: {
    id: string;
    reasonCategory?: CancellationReasonCategory;
    reason: string;
    requestedByUserId: string;
    requestedAt: string;
    govCancellationRequired: boolean;
    govCancellationNote: string | null;
    status: "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
    reviewedByUserId?: string;
    reviewedAt?: string;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface InterviewAttempt {
  id: string;
  attemptNumber: number;
  scheduledAt: string;
  whatsappPhone: string;
  delegateWhatsappPhone?: string | null;
  meetingUrl?: string | null;
  startedAt?: string | null;
  nextFollowUpAt?: string | null;
  noShowCount?: number;
  batchGroupId?: string | null;
  status: InterviewAttemptStatus;
  rescheduleReason: string | null;
  requestedBy: "CUSTOMER" | "CANDIDATE" | "OFFICE" | null;
  outcomeNotes: string | null;
  recordedByUserId: string;
  createdAt: string;
}

export interface InterviewRecord {
  id: string;
  offerId: string;
  requestId: string;
  customerId: string;
  candidateId: string;
  coordinatorUserId: string;
  attempts: InterviewAttempt[];
  createdAt: string;
}

export type ProcedureCancellationReason =
  | "TRAVELED_OTHER_AGENCY"
  | "CANDIDATE_WITHDREW"
  | "MEDICAL_UNFIT"
  | "CLIENT_CANCELLED"
  | "OTHER";

export interface ProcedureTimelineEntry {
  id?: string;
  stage: ExternalProcedureStage;
  note: string;
  actorUserId: string;
  timestamp: string;
  entryType?: "STAGE_UPDATE" | "FOLLOW_UP_PING" | "RECORD_EDIT" | "ATTACHMENT" | "HANDOVER" | "CANCELLATION";
  editedAt?: string | null;
  editedByUserId?: string | null;
}

export interface ProcedureFollowUpPing {
  id: string;
  attemptNumber: number;
  stageAtPing: ExternalProcedureStage;
  message: string;
  sentByUserId: string;
  sentByName: string;
  sentAt: string;
}

export interface ExternalProcedure {
  id: string;
  code: string;
  reservationId: string;
  requestId: string;
  lineItemId: string;
  customerId: string;
  candidateId: string;
  representativeUserId: string;
  stage: ExternalProcedureStage;
  stageEnteredAt?: string | null;
  musanedContractNo: string | null;
  musanedRequestNo?: string | null;
  visaNumber: string | null;
  medicalStatus: "PENDING" | "PASSED" | "FAILED";
  medicalNotes: string | null;
  flightNumber: string | null;
  arrivalDate: string | null;
  arrivalProofVerified: boolean;
  candidateWhatsappPhone?: string | null;
  delegateWhatsappPhone?: string | null;
  cancellationReason?: ProcedureCancellationReason | null;
  otherAgencyIncident?: boolean;
  followUpPings?: ProcedureFollowUpPing[];
  handover: {
    completedAt: string;
    recipientName: string;
    recipientNationalId: string;
    recipientIdVerified: boolean;
    signedMinutesConfirmed: boolean;
    handoverProofDocumentId: string;
    completedByUserId: string;
  } | null;
  timeline: ProcedureTimelineEntry[];
  skippedStages?: Record<
    string,
    {
      status: "skipped_with_note";
      skipReason: string;
      skippedByUserId: string;
      skippedByName: string;
      skippedAt: string;
    }
  >;
  musanedVerification?: {
    status: "verified" | "not_found" | "manual_verification_required";
    checkedAt: string;
    summaryAr: string;
    musanedContractNo?: string | null;
    visaNumber?: string | null;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export type EntityActivityType = "candidate" | "client" | "employee" | "manager" | "system";

export type EntityActivityModule =
  | "finance"
  | "candidates"
  | "clients"
  | "requests"
  | "matching"
  | "interviews"
  | "procedures"
  | "whatsapp"
  | "office"
  | "sync";

export interface EntityActivityLogRecord {
  id: string;
  entityType: EntityActivityType;
  entityId: string;
  entityName?: string | null;
  entityCode?: string | null;
  module?: EntityActivityModule;
  actionType: string;
  importance: "important" | "normal";
  summaryAr: string;
  notes?: string | null;
  actorId: string;
  actorName: string;
  actorRole?: string | null;
  taskRefId?: string | null;
  taskLifecycleStage?: "STARTED" | "IN_PROGRESS" | "COMPLETED" | "DELAYED" | "CANCELLED" | null;
  durationMinutes?: number | null;
  metadataJson?: Record<string, unknown> | null;
  createdAt: string;
}

export interface QuoteRecord {
  id: string;
  code: string;
  requestId: string;
  customerId: string;
  amountSar: number;
  baseAmountSar?: number;
  exemptGovFeesSar?: number;
  vatRate?: number;
  vatAmountSar?: number;
  vatIncluded: boolean;
  lineItems?: FinanceLineItem[];
  taxMode?: TaxMode;
  customPerItemVat?: boolean;
  originalEnteredTotalSar?: number;
  status: QuoteStatus;
  validUntil: string;
  convertedInvoiceId?: string | null;
  clientTaxNumber?: string | null;
  notes: string | null;
  createdByUserId: string;
  createdAt: string;
  updatedAt?: string;
}

export interface InvoiceRecord {
  id: string;
  code: string;
  requestId: string;
  customerId: string;
  quoteId: string | null;
  totalAmountSar: number;
  baseAmountSar?: number;
  exemptGovFeesSar?: number;
  vatRate?: number;
  vatAmountSar?: number;
  vatIncluded?: boolean;
  lineItems?: FinanceLineItem[];
  taxMode?: TaxMode;
  customPerItemVat?: boolean;
  originalEnteredTotalSar?: number;
  paidAmountSar: number;
  status: InvoiceStatus;
  dueDate: string;
  clientTaxNumber?: string | null;
  notes: string | null;
  createdByUserId: string;
  createdAt: string;
  updatedAt?: string;
}

export interface PaymentRecord {
  id: string;
  code: string;
  invoiceId: string;
  requestId: string;
  customerId: string;
  amountSar: number;
  paymentType: PaymentType;
  method: PaymentMethod;
  referenceNo: string;
  operationNo?: string | null;
  methodNote?: string | null;
  responsibleEmployeeName?: string | null;
  paymentNotes?: string | null;
  treasuryAccountId?: string | null;
  receiptVoucherId: string;
  isReversal: boolean;
  reversedPaymentId: string | null;
  recordedByUserId: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ExpenseRecord {
  id: string;
  code: string;
  requestId: string | null; // null => General Office Expense
  customerId?: string | null;
  chargeToClient?: boolean;
  candidateId?: string | null;
  chargeToCandidate?: boolean;
  delegateUserId?: string | null;
  procedureId?: string | null;
  category: string;
  description: string;
  amountSar: number;
  method: PaymentMethod;
  referenceNo: string;
  operationNo?: string | null;
  methodNote?: string | null;
  responsibleEmployeeName?: string | null;
  paymentVoucherId: string;
  treasuryAccountId?: string | null;
  approvalStatus?: "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
  approvedByUserId?: string | null;
  approvedByName?: string | null;
  approvedAt?: string | null;
  rejectionReason?: string | null;
  isReversal: boolean;
  recordedByUserId: string;
  createdAt: string;
  updatedAt?: string;
}

export interface VoucherRecord {
  id: string;
  code: string;
  type: VoucherType;
  status: VoucherStatus;
  amountSar: number;
  method: PaymentMethod;
  partyName: string;
  description: string;
  referenceNo: string;
  operationNo?: string | null;
  methodNote?: string | null;
  responsibleEmployeeName?: string | null;
  paymentNotes?: string | null;
  linkedEntityId: string;
  issuedByUserId: string;
  createdAt: string;
}

export type FinanceAuditEntityType = "quote" | "invoice" | "payment" | "reversal" | "expense" | "voucher" | "candidate_repayment" | "payroll";

export interface FinanceAuditLogRecord {
  id: string;
  actionType: string;
  entityType: FinanceAuditEntityType;
  entityId: string;
  entityCode: string;
  amountSar: number;
  customerId: string | null;
  delegateUserId: string | null;
  requestId: string | null;
  actorId: string;
  actorName: string;
  beforeAfterSummary: string;
  notes: string | null;
  createdAt: string;
}

export interface TreasuryAccountRecord {
  id: string;
  code: string;
  name: string;
  type: "CASH" | "BANK";
  accountNumber?: string | null;
  openingBalanceSar: number;
  currentBalanceSar: number;
  isActive: boolean;
  createdAt: string;
}

export interface JournalEntryLine {
  accountCode: string;
  accountName: string;
  debitSar: number;
  creditSar: number;
}

export interface JournalEntryRecord {
  id: string;
  code: string;
  date: string;
  sourceType: "INVOICE" | "PAYMENT" | "REVERSAL" | "EXPENSE" | "TRANSFER" | "CANDIDATE_REPAYMENT" | "PAYROLL";
  sourceId: string;
  description: string;
  lines: JournalEntryLine[];
  createdByUserId: string;
  createdAt: string;
}

export interface CandidateRepaymentRecord {
  id: string;
  code: string;
  candidateId: string;
  amountSar: number;
  method: PaymentMethod;
  treasuryAccountId?: string | null;
  referenceNo: string;
  operationNo?: string | null;
  methodNote?: string | null;
  responsibleEmployeeName?: string | null;
  voucherId: string;
  voucherCode?: string | null;
  notes?: string | null;
  paidAt: string;
  recordedByUserId: string;
  createdAt: string;
}

export type PayrollStatus = "DRAFT" | "APPROVED" | "PAID";

export interface PayrollRecord {
  id: string;
  code: string;
  month: string; // YYYY-MM
  employeeUserId: string;
  employeeName: string;
  roleLabel?: string | null;
  baseSalarySar: number;
  allowancesSar: number;
  commissionsSar: number;
  deductionsSar: number;
  netSalarySar: number;
  status: PayrollStatus;
  treasuryAccountId?: string | null;
  paymentMethod?: PaymentMethod | null;
  referenceNo?: string | null;
  operationNo?: string | null;
  methodNote?: string | null;
  responsibleEmployeeName?: string | null;
  paymentVoucherId?: string | null;
  voucherCode?: string | null;
  paidAt?: string | null;
  approvedByUserId?: string | null;
  approvedByName?: string | null;
  notes?: string | null;
  createdByUserId: string;
  createdAt: string;
}

export type RequestDocumentCategory =
  | "MUSANED_CONTRACT"
  | "DELEGATION"
  | "VISA"
  | "HANDOVER_MINUTES"
  | "REQUEST_FILE"
  | "OTHER";

export interface RequestLinkedCandidate {
  candidateId: string;
  candidateCode: string;
  candidateName: string;
  candidateNationality: string;
  candidateProfession: string;
  candidateStatus: CandidateStatus;
  offerId?: string | null;
  offerCode?: string | null;
  offerStatus?: OfferStatus | null;
  reservationId?: string | null;
  reservationCode?: string | null;
  reservationStatus?: ReservationStatus | null;
  procedureId?: string | null;
  procedureCode?: string | null;
  procedureStage?: ExternalProcedureStage | null;
  visaNumber?: string | null;
  musanedContractNo?: string | null;
  arrivalDate?: string | null;
}

export interface RequestStaffOption {
  id: string;
  fullName: string;
  roles: string[];
}

export interface ProtectedDocument {
  id: string;
  entityType: "CANDIDATE" | "PROCEDURE_HANDOVER" | "FINANCE" | "CUSTOMER" | "REQUEST" | "SUPPORT_TICKET";
  entityId: string;
  docType:
    | "CV"
    | "PASSPORT"
    | "PHOTO"
    | "MEDICAL"
    | "EXPERIENCE_CERT"
    | "DRIVING_LICENSE"
    | "POLICE_CLEARANCE"
    | "PORTFOLIO"
    | "VIDEO"
    | "HANDOVER_MINUTES"
    | "PAYMENT_PROOF"
    | "REQUEST_FILE"
    | "SUPPORT_ATTACHMENT"
    | "OTHER";
  category?: RequestDocumentCategory | string | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  contentSha256?: string;
  driveFileId?: string | null;
  driveWebViewLink?: string | null;
  driveArchivedAt?: string | null;
  driveAccountEmail?: string | null;
  verificationStatus?: "verified" | "pending_ai_verification" | "rejected" | null;
  verificationReasonAr?: string | null;
  uploadedByUserId: string;
  createdAt: string;
}

export interface DocumentAccessLog {
  id: string;
  documentId: string;
  userId: string;
  userName: string;
  action: "UPLOAD" | "VIEW" | "DOWNLOAD" | "PASSPORT_REVEAL";
  ipAddress: string;
  createdAt: string;
}

export interface NotificationActionTarget {
  section: string;
  tab?: string;
  highlight?: string;
  requestId?: string;
  lineItemId?: string;
  offerId?: string;
  reservationId?: string;
  whatsappPhone?: string;
  whatsappText?: string;
}

export interface InAppNotification {
  id: string;
  userId: string;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  priority: NotificationPriority;
  category: string;
  linkedSection: string;
  isRead: boolean;
  isSystemSmartAlert?: boolean;
  soundType?: NotificationSoundType;
  snoozedUntil?: string | null;
  countryScope?: string | null;
  sourceKey?: string;
  actionTarget?: NotificationActionTarget;
  createdAt: string;
}

export interface ManualReminder {
  id: string;
  userId: string;
  createdByName: string;
  assignedToUserId?: string;
  assignedToName?: string;
  title: string;
  notes: string;
  remindAt: string;
  recurrence?: ReminderRecurrence;
  priority?: ReminderPriority;
  linkedType: ReminderLinkedType;
  linkedId: string | null;
  linkedName: string | null;
  countryScope?: string | null;
  lastTriggeredAt?: string | null;
  isMuted: boolean;
  isPaused: boolean;
  isCompleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export type RecycleBinEntityType =
  | "CANDIDATE"
  | "CUSTOMER"
  | "REQUEST"
  | "FINANCE_QUOTE"
  | "FINANCE_INVOICE"
  | "FINANCE_EXPENSE"
  | "DOCUMENT"
  | "CUSTOM_REPORT"
  | "MANUAL_REMINDER"
  | "SUPPORT_TICKET"
  | "DAILY_BACKUP";

export interface RecycleBinItem {
  id: string;
  entityType: RecycleBinEntityType;
  entityId: string;
  displayTitle: string;
  displaySubtitle: string;
  deletionReason?: string | null;
  countryHint?: string | null;
  deletedByUserId: string;
  deletedByName: string;
  deletedAt: string;
  payload: Record<string, unknown>;
}

export interface ParsedCvFields {
  fullName: string | null;
  nationality: string | null;
  profession: string | null;
  dateOfBirth: string | null;
  age: number | null;
  religion: string | null;
  passportNumber: string | null;
  experienceYears: number | null;
  gccExperience: boolean | null;
  skills: string[];
  expectedSalarySar: number | null;
  heightCm: number | null;
  weightKg: number | null;
  medicalStatus: "FIT" | "PENDING" | "UNFIT" | null;
  email: string | null;
  phone: string | null;
  hasVideo: boolean | null;
}

export type ParsedCvEvidence = Partial<Record<keyof ParsedCvFields, string | null>>;

export type ExperienceCalculationSource = "EXPLICIT_STATEMENT" | "CALCULATED_FROM_DATES" | null;

export interface ParsedCvResult {
  fileName: string;
  contentSha256: string;
  language: "ar" | "en" | "mixed" | "unknown";
  markdown: string;
  fields: ParsedCvFields;
  evidence: ParsedCvEvidence;
  experienceSource: ExperienceCalculationSource;
  experienceCalculationNote?: string | null;
  // Top-level convenience mirrors (strictly matching `fields`, null when missing)
  fullName: string | null;
  nationality: string | null;
  profession: string | null;
  dateOfBirth: string | null;
  age: number | null;
  religion: string | null;
  passportNumber: string | null;
  experienceYears: number | null;
  gccExperience: boolean | null;
  skills: string[];
  expectedSalarySar: number | null;
  heightCm: number | null;
  weightKg: number | null;
  medicalStatus: "FIT" | "PENDING" | "UNFIT" | null;
  cvSource: string | null;
  email?: string | null;
  phone?: string | null;
  hasVideo?: boolean | null;
  extractedFields: string[];
  rawTextPreview: string;
  markdownContent: string;
}

export interface OutboxMessage {
  id: string;
  channel: NotificationChannel;
  recipientPhoneE164: string | null;
  recipientUserId: string | null;
  templateCode: string;
  safePreview: string; // Never contains passport/financial secrets
  status: OutboxStatus;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: string;
  leaseExpiresAt: string | null;
  lastError: string | null;
  dedupeKey: string;
  countryScope?: string | null;
  cancelledAt?: string | null;
  cancelledBy?: string | null;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  sequenceNumber: number;
  actorUserId: string | null;
  actorName: string;
  actorDeleted?: boolean;
  action: string;
  entityName: string;
  entityId: string;
  ipAddress: string;
  oldValues?: Record<string, unknown>;
  newValues?: Record<string, unknown>;
  createdAt: string;
}

export type SupportLinkedRecordType =
  | "REQUEST"
  | "INVOICE"
  | "QUOTE"
  | "CANDIDATE"
  | "CUSTOMER"
  | "OFFER"
  | "PROCEDURE";

export interface SupportLinkedRecord {
  entityType: SupportLinkedRecordType;
  entityId: string;
  code: string;
  label: string;
}

export interface SupportAttachmentMeta {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedByUserId: string;
  createdAt: string;
}

export interface SupportTicketReply {
  id: string;
  authorUserId: string;
  authorName: string;
  authorRoleLabel: string;
  message: string;
  attachmentDocumentId?: string | null;
  attachmentFileName?: string | null;
  attachmentMimeType?: string | null;
  attachmentSizeBytes?: number | null;
  isEscalation?: boolean;
  isStatusChange?: boolean;
  createdAt: string;
}

export type SupportTicketStatus = "OPEN" | "IN_PROGRESS" | "AWAITING_STAFF_REPLY" | "RESOLVED";

export interface SupportTicket {
  id: string;
  code: string;
  title: string;
  category: "TECHNICAL" | "OPERATIONAL" | "ACCESS" | "BILLING";
  priority: NotificationPriority;
  status: SupportTicketStatus;
  description: string;
  createdByUserId: string;
  createdByName: string;
  assignedToUserId?: string | null;
  assignedToName?: string | null;
  linkedRecord?: SupportLinkedRecord | null;
  attachmentDocumentIds?: string[];
  attachments?: SupportAttachmentMeta[];
  replies?: SupportTicketReply[];
  escalatedAt?: string | null;
  reopenedAt?: string | null;
  resolutionNote: string | null;
  createdAt: string;
  updatedAt?: string;
}

export type SupportGuideCategory =
  | "GOVERNANCE"
  | "RECRUITMENT_MUSANED"
  | "CLIENTS_INTERVIEWS"
  | "FINANCE_BILLING"
  | "GENERAL";

export interface SupportGuideArticle {
  id: string;
  titleAr: string;
  titleEn: string;
  category: SupportGuideCategory;
  bodyAr: string;
  bodyEn: string;
  order: number;
  isCoreGovernance?: boolean;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface AccountClosureRequest {
  id: string;
  requestedById: string;
  requestedByName: string;
  reason: string | null;
  status: "PENDING_REVIEW" | "APPROVED" | "REJECTED" | "CANCELLED";
  coolingOffEnds: string;
  createdAt: string;
}

export interface IdempotencyRecord {
  key: string;
  endpoint: string;
  userId: string;
  status: "PROCESSING" | "COMPLETED" | "FAILED";
  leaseExpiresAt: string;
  responseCode: number | null;
  responseBody: unknown;
  clientTimestamp?: string | null;
  offlineSynced?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MatchSuggestion {
  candidate: CandidateRecord;
  matchScore: number;
  matchReasonsAr: string[];
  matchReasonsEn: string[];
  mismatchReasonsAr: string[];
  mismatchReasonsEn: string[];
  isEligible: boolean;
  activeSoftHold?: {
    offerId: string;
    offerCode: string;
    customerName: string;
    until: string;
  } | null;
}

export interface SmartImportRow {
  rowId: string;
  sourceFileName: string;
  officer: string;
  location: string;
  customerName: string;
  customerType: CustomerType;
  identifier: string;
  phone: string;
  jobOrderDate: string;
  candidateName: string;
  candidateNumber: string;
  specialization: string;
  nationality: string;
  orq: number;
  maxSalarySar: number | null;
  procedures: string;
  procedureDate: string;
  visaType: string;
  visaNo: string;
  deployment: string;
  stageStatus: string;
  notes: string;
  isBackout: boolean;
  missingFields: string[];
}

export interface SmartDocumentParseResult {
  format: "EXCEL" | "CSV" | "PDF";
  templateType: "WASIT_STAGES_14COL" | "STANDARD_BULK";
  fileName: string;
  rows: SmartImportRow[];
  detectedModules: {
    customers: boolean;
    requests: boolean;
    candidates: boolean;
    procedures: boolean;
    candidateCount: number;
    procedureCount: number;
    vacantSlotCount: number;
  };
  emptyFieldsSummary: Record<string, number>;
  rawTextPreview: string;
  warnings: string[];
}

export interface ImportConflictItem {
  conflictKey: string;
  matchType: "CUSTOMER_JOB_DATE" | "VISA_NO" | "CANDIDATE";
  existingRequestId: string;
  existingRequestCode: string;
  customerName: string;
  visaNo: string;
  candidateName: string;
  oldSummary: string;
  newSummary: string;
  incomingRowIds: string[];
}

export interface CustomReportBlock {
  id: string;
  blockType?: "TEXT" | "TABLE";
  text: string;
  tableHeaders?: string[];
  tableRows?: string[][];
  fontSize: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  align: "right" | "center" | "left" | "justify";
  color: string;
  listType: "none" | "bullet" | "number";
}

export interface CustomOfficeReport {
  id: string;
  title: string;
  refNumber: string;
  reportDate: string;
  hijriDate?: string;
  subject?: string;
  recipient: string;
  signatoryName: string;
  signatoryTitle: string;
  showLetterhead?: boolean;
  showStamp?: boolean;
  showSignature?: boolean;
  showFooter?: boolean;
  customFooterAr?: string;
  customFooterEn?: string;
  blocks: CustomReportBlock[];
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

// ============================================================
// ISOLATED DEVELOPER & SAAS CONTROL PORTAL, LICENSING & TELEMETRY
// ============================================================

export type LicensePlanType = "TRIAL_30D" | "MONTHLY" | "ANNUAL" | "LIFETIME";

export interface LicenseRenewalKey {
  id: string;
  keyCode: string;
  plan: LicensePlanType;
  durationDays: number | null;
  createdAt: string;
  redeemedAt: string | null;
  redeemedByEmail: string | null;
}

export interface LicenseState {
  plan: LicensePlanType;
  startedAt: string;
  expiresAt: string | null; // null when LIFETIME
  killSwitchActive: boolean;
  killSwitchReason: string;
  devToolsLockEnabled: boolean;
  lockScreenTitleAr: string;
  lockScreenMessageAr: string;
  developerContactName: string;
  developerContactPhone: string;
  developerContactEmail: string;
  updatedAt: string;
  renewalKeys: LicenseRenewalKey[];
}

export interface VendorFeatureFlags {
  candidates: boolean;
  customers: boolean;
  requests: boolean;
  matching: boolean;
  interviews: boolean;
  procedures: boolean;
  finance: boolean;
  reports: boolean;
  recycleBin: boolean;
  support: boolean;
  aiAssistant: boolean;
}

export type VendorBroadcastSeverity = "INFO" | "WARNING" | "MAINTENANCE";

export interface VendorBroadcast {
  id: string;
  titleAr: string;
  messageAr: string;
  severity: VendorBroadcastSeverity;
  active: boolean;
  createdAt: string;
  expiresAt: string | null;
}

export type TelemetryErrorSource = "FRONTEND_RUNTIME" | "FRONTEND_PROMISE" | "FRONTEND_REACT" | "FRONTEND_API" | "BACKEND_API";
export type TelemetryErrorStatus = "NEW" | "RESOLVED";

export interface TelemetryErrorEntry {
  id: string;
  source: TelemetryErrorSource;
  errorType: string;
  message: string;
  filePath: string;
  functionName: string;
  lineNumber: number | null;
  columnNumber: number | null;
  route: string;
  stackTrace: string;
  occurrences: number;
  status: TelemetryErrorStatus;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
  meta?: Record<string, unknown>;
}

export interface SqlHistoryEntry {
  id: string;
  sql: string;
  paramsPreview: string;
  kind: "READ" | "MUTATION";
  tableName: string | null;
  rowCount: number;
  durationMs: number;
  success: boolean;
  errorMessage: string | null;
  snapshotId: string | null;
  executedAt: string;
}

export interface SqlSnapshotEntry {
  id: string;
  label: string;
  tableName: string;
  rowCount: number;
  triggerSql: string;
  createdAt: string;
  restoredAt: string | null;
  rowsJson: string;
}

export interface SupportAccessOtpRecord {
  id: string;
  codeHash: string;
  grantedByUserId: string;
  grantedByName: string;
  grantedByRole: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
}

export interface SupportSessionBannerInfo {
  active: boolean;
  sessionId: string;
  grantedByName: string;
  expiresAt: string;
}

export interface EvaluatedLicenseSummary {
  plan: LicensePlanType;
  isExpired: boolean;
  killSwitchActive: boolean;
  isLocked: boolean;
  lockReason: "KILL_SWITCH" | "EXPIRED" | null;
  remainingDays: number | null; // null for LIFETIME
  startedAt: string;
  expiresAt: string | null;
}

export interface RuntimePolicyResponse {
  locked: boolean;
  lockReason: "KILL_SWITCH" | "EXPIRED" | null;
  plan: LicensePlanType;
  remainingDays: number | null;
  expiresAt: string | null;
  devToolsLockEnabled: boolean;
  lockScreenTitleAr: string;
  lockScreenMessageAr: string;
  developerContactName: string;
  developerContactPhone: string;
  developerContactEmail: string;
  featureFlags: VendorFeatureFlags;
  broadcasts: VendorBroadcast[];
}

export interface DevPortalSessionRecord {
  id: string;
  email: string;
  tokenHash: string;
  csrfToken: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
  expiresAt: string;
  isRevoked: boolean;
}

export interface DevPortalCredentialsRecord {
  email: string;
  passwordHash: string;
  claimedAt: string;
}

export type StaffPasswordResetStatus = "PENDING" | "COMPLETED" | "DISMISSED";

export interface StaffPasswordResetRequest {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  userRoles: string[];
  requestedIdentifier: string;
  status: StaffPasswordResetStatus;
  createdAt: string;
  resolvedAt: string | null;
  resolvedByUserId: string | null;
  resolvedByName: string | null;
}

export interface DevOwnerRecoveryTokenRecord {
  id: string;
  tokenHash: string;
  issuedByEmail: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
}

export type GranularResetMode =
  | "FULL_FACTORY"
  | "SELECTIVE_MODULES"
  | "REOPEN_SETUP_WIZARD";

export type GranularResetModuleKey =
  | "requests"
  | "candidates"
  | "customers"
  | "interviews_matching"
  | "procedures"
  | "finance"
  | "reports_audit"
  | "notifications_recycle";

export type DevSecurityAuditOutcome = "ALLOWED" | "DENIED" | "FROZEN" | "INFO";

export interface DevSecurityAuditEntry {
  id: string;
  timestamp: string;
  action: string;
  outcome: DevSecurityAuditOutcome;
  actorEmail: string;
  ipAddress: string;
  userAgent: string;
  details: string;
}

export interface DevVaultSecurityState {
  vaultSecretHash: string | null;
  vaultSecretUpdatedAt: string | null;
  masterRecoveryKeyHash: string | null;
  masterRecoveryUpdatedAt: string | null;
  totpEnabled: boolean;
  totpSecretEncrypted: string | null;
  pendingTotpSecretEncrypted: string | null;
  totpActivatedAt: string | null;
  failedAttempts: number;
  frozenUntil: string | null;
  securityAuditLog: DevSecurityAuditEntry[];
}

export interface DevVaultStatusResponse {
  vaultKeyConfigured: boolean;
  vaultKeyViaEnv: boolean;
  vaultSecretUpdatedAt: string | null;
  masterRecoveryConfigured: boolean;
  masterRecoveryViaEnv: boolean;
  masterRecoveryUpdatedAt: string | null;
  totpEnabled: boolean;
  totpActivatedAt: string | null;
  vaultReady: boolean;
  isFrozen: boolean;
  frozenUntil: string | null;
  remainingFreezeSeconds: number;
  failedAttempts: number;
  maxFailedAttempts: number;
  ownerAccount: {
    exists: boolean;
    id: string | null;
    fullName: string | null;
    email: string | null;
    phone: string | null;
    officeInitialized: boolean;
    activeSupportOtpCount: number;
  };
  devAccount: {
    email: string | null;
    envConfigured: boolean;
  };
  securityAuditLog: DevSecurityAuditEntry[];
}

export interface DevPortalState {
  credentials: DevPortalCredentialsRecord | null;
  credentialsUpdatedAt?: string | null;
  recoveryOverride?: {
    email: string;
    envSecretFingerprint: string;
    updatedAt: string;
  } | null;
  sessions: DevPortalSessionRecord[];
  license: LicenseState;
  featureFlags: VendorFeatureFlags;
  broadcasts: VendorBroadcast[];
  errorLogs: TelemetryErrorEntry[];
  sqlHistory: SqlHistoryEntry[];
  sqlSnapshots: SqlSnapshotEntry[];
  supportOtps: SupportAccessOtpRecord[];
  ownerRecoveryTokens?: DevOwnerRecoveryTokenRecord[];
  vault?: DevVaultSecurityState;
  devCredentialVault?: Record<
    string,
    {
      encryptedPassword: string;
      updatedAt: string;
      updatedBy: string;
    }
  >;
}

// ─── WhatsApp Operations Center — Extended Types ──────────────────────────────

/** Conversation-level metadata extending WhatsAppChatThread */
export interface WhatsAppConversationMeta {
  chatId: string;
  status:
    | "NEW"
    | "IN_PROGRESS"
    | "WAITING_CUSTOMER"
    | "WAITING_EMPLOYEE"
    | "RESOLVED"
    | "ARCHIVED";
  priority: "LOW" | "NORMAL" | "HIGH" | "URGENT";
  assignedUserId: string | null;
  tags: string[];
  isStarred: boolean;
  isPinned?: boolean;
  isMuted?: boolean;
  isDeleted?: boolean;
  deletedAt?: string | null;
  deletedByUserId?: string | null;
  lastActionAt: string | null;
  slaDeadlineAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Private internal note — NEVER sent to WhatsApp */
export interface WhatsAppInternalNote {
  id: string;
  chatId: string;
  authorUserId: string;
  authorName: string;
  body: string;
  createdAt: string;
}

/** Message template with dynamic variable placeholders */
export interface WhatsAppTemplate {
  id: string;
  nameAr: string;
  nameEn: string;
  categoryAr: string;
  body: string;
  variables: string[]; // e.g. ["customer_name","invoice_number"]
  hasAttachment: boolean;
  attachmentType?: "invoice_pdf" | "quote_pdf" | "cv_pdf" | "statement_pdf" | null;
  isActive: boolean;
  createdByUserId: string;
  createdAt: string;
}

/** Promise-to-pay record linked to a customer chat */
export interface WhatsAppPaymentPromise {
  id: string;
  chatId: string;
  customerId: string | null;
  invoiceId: string | null;
  promisedAmount: number;
  promisedDate: string; // ISO date
  status: "PENDING" | "FULFILLED" | "PARTIALLY_FULFILLED" | "BROKEN" | "CANCELLED";
  notes: string;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

/** Follow-up task created from any chat */
export interface WhatsAppFollowupTask {
  id: string;
  chatId: string | null;
  linkedEntityType: "client" | "candidate" | "request" | "invoice" | null;
  linkedEntityId: string | null;
  linkedEntityCode: string | null;
  title: string;
  notes: string;
  status: "PENDING" | "IN_PROGRESS" | "COMPLETED" | "OVERDUE" | "CANCELLED";
  priority: "LOW" | "NORMAL" | "HIGH" | "URGENT";
  assignedUserId: string | null;
  dueAt: string | null;
  completedAt: string | null;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

/** Bulk messaging campaign */
export interface WhatsAppBulkCampaign {
  id: string;
  nameAr: string;
  templateId: string | null;
  customBody: string;
  recipientType: "debtors" | "candidates" | "customers" | "manual";
  recipientPhones: string[]; // normalized 966XXXXXXXXX
  status: "DRAFT" | "PENDING" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
  sentCount: number;
  failedCount: number;
  optOutSkippedCount: number;
  startedAt: string | null;
  completedAt: string | null;
  createdByUserId: string;
  createdAt: string;
}

/** Event-driven automation rule */
export interface WhatsAppAutomationRule {
  id: string;
  nameAr: string;
  triggerEvent:
    | "INTERVIEW_UPCOMING_24H"
    | "INTERVIEW_UPCOMING_1H"
    | "DEBT_OVERDUE_7D"
    | "DEBT_OVERDUE_30D"
    | "PROMISE_TO_PAY_DUE"
    | "UNANSWERED_48H"
    | "INCOMPLETE_REQUEST_7D";
  templateId: string | null;
  customBody: string;
  isEnabled: boolean;
  delayMinutes: number;
  maxRetries: number;
  createdByUserId: string;
  createdAt: string;
}

export type WhatsAppLinkMethod = "QR" | "PAIRING_CODE";
export type WhatsAppConnectionStatus =
  | "DISCONNECTED"
  | "CONNECTING"
  | "WAITING_QR"
  | "WAITING_PAIRING"
  | "CONNECTED";

export interface WhatsAppAccountRecord {
  id: string;
  label: string;
  department: string;
  phoneNumber?: string | null;
  connectedPhone?: string | null;
  linkMethod: WhatsAppLinkMethod;
  status: WhatsAppConnectionStatus;
  qrDataUrl?: string | null;
  qrUpdatedAt?: string | null;
  pairingCode?: string | null;
  lastConnectedAt?: string | null;
  lastError?: string | null;
  createdAt: string;
}

export interface WhatsAppChatThread {
  id: string;
  accountId: string;
  jid: string;
  phone: string;
  displayName: string;
  clientId?: string | null;
  entityType?: "client" | "candidate" | null;
  entityCode?: string | null;
  unreadCount: number;
  lastMessagePreview: string;
  lastMessageAt: string;
}

export interface WhatsAppMessageRecord {
  id: string;
  chatId: string;
  accountId: string;
  direction: "INBOUND" | "OUTBOUND";
  messageType: "TEXT" | "DOCUMENT" | "IMAGE";
  body: string;
  fileName?: string | null;
  mimeType?: string | null;
  vaultDocumentId?: string | null;
  status: "SENT" | "DELIVERED" | "READ" | "FAILED";
  deliveryState?:
    | "PREPARED"
    | "QUEUED"
    | "SENDING"
    | "ACCEPTED"
    | "DELIVERED"
    | "READ"
    | "FAILED"
    | "DELIVERY_UNKNOWN"
    | "RECONCILIATION_REQUIRED";
  idempotencyKey?: string | null;
  acceptedAt?: string | null;
  deliveredAt?: string | null;
  readAt?: string | null;
  transportMode?: "LIVE_BAILEYS" | "MOCK";
  initiatingEvent?: string | null;
  responsibleActorId?: string | null;
  senderName?: string | null;
  waMessageId?: string | null;
  isStarred?: boolean;
  isEdited?: boolean;
  editedAt?: string | null;
  originalBody?: string | null;
  deletedForMeByUserIds?: string[];
  deletedForEveryone?: boolean;
  deletedAt?: string | null;
  forwardedFromMessageId?: string | null;
  createdAt: string;
}

export interface WhatsAppScheduledMessage {
  id: string;
  accountId: string;
  chatId: string;
  jid: string;
  phone: string;
  text: string;
  attachment?: {
    fileName: string;
    mimeType: string;
    contentBase64: string;
  } | null;
  scheduledAt: string;
  status: "PENDING" | "SENT" | "FAILED" | "CANCELLED";
  errorMessage?: string | null;
  sentAt?: string | null;
  retryCount?: number;
  maxRetries?: number;
  initiatingEvent?: string | null;
  createdByUserId: string;
  createdAt: string;
}

export interface WhatsAppShortcut {
  id: string;
  command: string;
  title: string;
  content: string;
  category: string;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export type BotOperatingMode =
  | "DIRECT_COMMAND"
  | "AUTOPILOT_24_7"
  | "STRICT_AUDITOR"
  | "LOCAL_SOVEREIGN";

export type BotPilotMode =
  | "OBSERVE_ONLY"
  | "RECOMMEND_ONLY"
  | "APPROVAL_REQUIRED"
  | "GOVERNED_AUTONOMOUS";

export type BotLearnedPatternDomain =
  | "CUSTOMER"
  | "EMPLOYEE"
  | "DELEGATE"
  | "RECRUITMENT"
  | "FINANCE"
  | "LANGUAGE";

export interface BotLearnedPattern {
  id: string;
  domain: BotLearnedPatternDomain;
  patternType: string;
  entityRef: string;
  evidenceCount: number;
  confidenceScore: number; // 0-100
  firstObservedAt: string;
  lastUpdatedAt: string;
  supportingRefs: string[];
  summaryAr: string;
  algorithmVersion: string;
  status: "PENDING_REVIEW" | "APPROVED" | "REJECTED";
  reviewedByUserId?: string | null;
  reviewedAt?: string | null;
}

export interface BotWorkflowStepRecord {
  stepKey: string;
  labelAr: string;
  toolName: string;
  riskTier: "TIER_1" | "TIER_2" | "TIER_3";
  status: "PENDING" | "COMPLETED" | "FAILED" | "SKIPPED_DEPENDENCY" | "COMPENSATED";
  args?: Record<string, unknown>;
  resultSummary?: string | null;
  error?: string | null;
  completedAt?: string | null;
}

export interface BotWorkflowExecution {
  id: string;
  idempotencyKey: string;
  userId: string;
  userRole: string;
  channel: "WEB_DRAWER" | "VOICE" | "WHATSAPP" | "WATCHDOG" | "API";
  originalRequest: string;
  status: "QUEUED" | "RUNNING" | "PENDING_APPROVAL" | "COMPLETED" | "PARTIAL_STOPPED" | "FAILED" | "DEAD_LETTER" | "CANCELLED";
  retryCount: number;
  maxRetries: number;
  checkpointStepIndex: number;
  steps: BotWorkflowStepRecord[];
  createdAt: string;
  updatedAt: string;
  completedAt?: string | null;
  lastError?: string | null;
  approvedByUserId?: string | null;
  approvedAt?: string | null;
  stateHistory?: Array<{
    from: string;
    to: string;
    reason: string;
    at: string;
    actorId?: string;
  }>;
}

export interface BotWorkerHealthRecord {
  workerId: string;
  nameAr: string;
  status: "HEALTHY" | "DEGRADED" | "STALLED" | "STOPPED" | "RECOVERING";
  lastHeartbeatAt: string | null;
  lastSuccessAt: string | null;
  lastDurationMs: number;
  restartCount: number;
  consecutiveFailures: number;
  lastError?: string | null;
}

export type BotEngineMode = "OFFLINE_LOCAL" | "CUSTOM_MULTI_MODEL";
export type BotRoutingStrategy = "FAILOVER" | "SMART_ROLE" | "CRITIC_VERIFY";
export type BotProviderId = "openai" | "gemini" | "anthropic" | "deepseek" | "openrouter" | "ollama";

export interface BotProviderEndpointConfig {
  provider: BotProviderId;
  enabled: boolean;
  model: string;
  baseUrl?: string | null;
  encryptedApiKey?: string | null;
  hasKey?: boolean;
  timeoutMs: number;
}

export interface BotEngineConfig {
  engineMode: BotEngineMode;
  routingStrategy: BotRoutingStrategy;
  primaryProvider: BotProviderId;
  backupProviders: BotProviderId[];
  ollamaBaseUrl: string;
  ollamaModel: string;
  maxRetries: number;
  defaultTimeoutMs: number;
  providers: Record<BotProviderId, BotProviderEndpointConfig>;
  updatedAt: string | null;
  updatedByUserId: string | null;
}

export interface BotEngineUsageStats {
  totalRequests: number;
  successCount: number;
  failureCount: number;
  failoverCount: number;
  localFallbackCount: number;
  avgLatencyMs: number;
  lastProviderUsed: string | null;
  lastError: string | null;
  updatedAt: string | null;
}

export interface BotEpisodicMemoryEntry {
  id: string;
  eventType: string;
  entityType: string;
  entityId: string;
  entityCode?: string | null;
  actorUserId: string;
  actorName: string;
  summaryAr: string;
  evidenceRef?: string | null;
  assignedCountry?: string | null;
  createdAt: string;
}

export interface BotLearnedSynonym {
  id: string;
  originalPhrase: string;
  normalizedPhrase: string;
  intendedMeaning: string;
  domain: "finance" | "candidates" | "requests" | "procedures" | "interviews" | "office" | "general";
  source: "USER_TAUGHT" | "SYSTEM";
  confidence: number;
  createdByUserId: string;
  createdByName: string;
  status: "APPROVED" | "PENDING" | "DISABLED";
  createdAt: string;
  updatedAt: string;
}

export type BotSkillStatus =
  | "CANDIDATE"
  | "VALIDATING"
  | "APPROVED"
  | "ACTIVE"
  | "SUSPENDED"
  | "REJECTED"
  | "ARCHIVED";

export interface BotLearnedSkill {
  id: string;
  version: number;
  nameAr: string;
  normalizedIntent: string;
  expressionVariants: string[];
  domain: string;
  toolSequence: string[];
  requiredPermissions: string[];
  riskLevel: 0 | 1 | 2;
  confidence: number;
  status: BotSkillStatus;
  usageCount: number;
  successCount: number;
  failureCount: number;
  sourceProvider: string;
  lastValidatedAt: string | null;
  previousVersionSnapshot?: {
    version: number;
    toolSequence: string[];
    status: BotSkillStatus;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export type BotKnowledgeSourceOrigin =
  | "SYSTEM_INSTRUCTION"
  | "CUSTOM_INSTRUCTION"
  | "INTERNAL_KNOWLEDGE"
  | "UPLOADED_DOCUMENT"
  | "EXTERNAL_PROVIDER";

export interface BotKnowledgeSource {
  id: string;
  sourceType: "BUSINESS_RULE" | "WORKFLOW_STAGE" | "TAX_POLICY" | "MUSANED" | "TAUGHT_RULE" | "SKILL";
  sourceId: string;
  domain: string;
  titleAr: string;
  contentAr: string;
  version: number;
  scope: "INSTITUTION" | "DEPARTMENT" | "USER";
  ownerName: string;
  validationStatus: "APPROVED" | "CONFLICT" | "OBSOLETE";
  confidence: number;
  indexingStatus?: "INDEXED" | "PENDING" | "STALE";
  lastIndexedAt?: string;
  sourceOrigin?: BotKnowledgeSourceOrigin;
  createdAt: string;
  updatedAt: string;
}

export interface BotInternalActivityLog {
  id: string;
  correlationId: string;
  eventCategory:
    | "CONVERSATION_ARCHIVED"
    | "LEARNING_JOB"
    | "SKILL_DISTILLED"
    | "SKILL_STATE_CHANGED"
    | "KNOWLEDGE_SYNC"
    | "TOOL_EXECUTION"
    | "PROVIDER_FAILOVER"
    | "TASK_EVENT"
    | "WHATSAPP_OP"
    | "REPORT_HANDOFF"
    | "AUDIT_VIEW";
  actorUserId: string;
  actorName: string;
  relatedUserId?: string | null;
  conversationId?: string | null;
  entityRef?: string | null;
  skillId?: string | null;
  status: "SUCCESS" | "FAILED" | "QUEUED" | "SKIPPED";
  summaryAr: string;
  createdAt: string;
}

export interface BotEmployeeTask {
  id: string;
  title: string;
  description: string;
  assigneeUserId: string;
  assigneeName: string;
  creatorUserId: string;
  creatorName: string;
  priority: "LOW" | "NORMAL" | "HIGH" | "URGENT";
  status: "PENDING" | "IN_PROGRESS" | "COMPLETED" | "OVERDUE" | "ARCHIVED";
  dueDate: string;
  entityType?: string | null;
  entityCode?: string | null;
  conversationId?: string | null;
  source: "MANUAL" | "WATCHDOG" | "WHATSAPP" | "BOT_WORKFLOW";
  completionEvidence?: string | null;
  escalatedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | null;
}

export interface BotLearningQueueItem {
  id: string;
  threadId: string;
  userId: string;
  status: "QUEUED" | "PROCESSING" | "COMPLETED" | "FAILED";
  retryCount: number;
  lastError?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type WasitEventDomain =
  | "EMPLOYEES_TASKS"
  | "CANDIDATES"
  | "CUSTOMERS"
  | "REQUESTS_ORDERS"
  | "FINANCE_DEBTS"
  | "PAYMENTS_PROMISES"
  | "WHATSAPP"
  | "DOCUMENTS"
  | "APPROVALS_OFFICE"
  | "INTEGRATIONS_HEALTH"
  | (string & {});

export type WasitDomainEventStatus =
  | "PENDING"
  | "SYNCING"
  | "SYNCED"
  | "FAILED"
  | "CONFLICT"
  | "DEAD_LETTER";

export interface WasitDomainEvent {
  id: string;
  eventVersion: number;
  eventType: string;
  domain: WasitEventDomain;
  entityType: string;
  entityId: string;
  actorUserId: string | null;
  countryScope: string | null;
  correlationId: string;
  causationId: string | null;
  dedupKey: string;
  payload: Record<string, unknown>;
  status: WasitDomainEventStatus;
  retryCount: number;
  maxRetries: number;
  lastError: string | null;
  occurredAt: string;
  syncedAt: string | null;
  nextRetryAt?: string | null;
  entityVersion?: number | null;
  conflictDetails?: string | null;
}

export interface EventCorrelationAlert {
  id: string;
  correlationKey: string;
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  titleAr: string;
  titleEn?: string;
  summaryAr: string;
  domains: string[];
  entityRefs: Array<{
    domain: string;
    entityType: string;
    entityId: string;
    label?: string;
  }>;
  countryScope: string | null;
  detectedAt: string;
  resolvedAt?: string | null;
  status: "OPEN" | "ACKNOWLEDGED" | "RESOLVED";
  recommendedActionAr?: string;
}

export interface EventSyncState {
  online: boolean;
  transportMode?: "LOCAL_ONLY" | "REMOTE_HTTP";
  lastSyncAt: string | null;
  lastReconcileAt: string | null;
  syncInProgress: boolean;
  recoveryStatus: "IDLE" | "RECOVERING" | "RECOVERED" | "DEGRADED";
  totalSynced: number;
  totalFailed: number;
  totalDeadLetter: number;
  totalConflicts: number;
  pendingCount?: number;
  recoveredCount?: number;
  lastRecoveredAt?: string | null;
  lastError?: string | null;
}

export interface EventCoverageDomainEntry {
  domain: WasitEventDomain;
  labelAr: string;
  labelEn: string;
  trackedEventTypes: string[];
  emittedCount: number;
  pendingCount: number;
  syncedCount: number;
  failedCount: number;
  deadLetterCount: number;
  lastEventAt: string | null;
  covered: boolean;
}

export interface SyncControlCenterSnapshot {
  syncState: EventSyncState;
  recentEvents: WasitDomainEvent[];
  deadLetters: WasitDomainEvent[];
  correlatedRisks: EventCorrelationAlert[];
  coverageMatrix: EventCoverageDomainEntry[];
  scopedCountry: string | null;
}

export type OperationalIncidentStatus =
  | "DETECTED"
  | "ANALYZING"
  | "ACTION_PROPOSED"
  | "APPROVAL_PENDING"
  | "IN_PROGRESS"
  | "RESOLVED"
  | "DISMISSED"
  | "REOPENED"
  | "FAILED";

export type OperationalIncidentCategory =
  | "RECRUITMENT"
  | "FINANCE"
  | "CUSTOMER_WHATSAPP"
  | "EMPLOYEE_OPS"
  | "SYSTEM_HEALTH";

export interface OperationalIncident {
  id: string;
  dedupKey: string;
  category?: OperationalIncidentCategory;
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  escalationLevel?: 0 | 1 | 2 | 3;
  titleAr: string;
  titleEn: string;
  summaryAr: string;
  summaryEn: string;
  rootCauseHypothesisAr?: string | null;
  verificationResult?: {
    verified: boolean;
    note: string;
    verifiedAt: string;
  } | null;
  domains: WasitEventDomain[];
  entityRefs: Array<{
    entityType: string;
    entityId: string;
    code?: string | null;
    label?: string | null;
  }>;
  sourceEventIds: string[];
  evidence: string[];
  countryScope: string | null;
  responsibleUserId: string | null;
  status: OperationalIncidentStatus;
  proposedAction: {
    toolName: string;
    args: Record<string, unknown>;
    riskTier: "TIER_1" | "TIER_2" | "TIER_3";
    labelAr: string;
    requiresApproval: boolean;
  } | null;
  workflowExecutionId?: string | null;
  timeline: Array<{
    status: OperationalIncidentStatus;
    note: string;
    at: string;
    actorId?: string | null;
  }>;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string | null;
}

export interface UniversalAwarenessSnapshot {
  generatedAt: string;
  analysisMode: "OFFLINE_DETERMINISTIC" | "HYBRID";
  scopedCountry: string | null;
  organizationalPulse: {
    healthStatus: "HEALTHY" | "ATTENTION" | "CRITICAL";
    activeIncidentsCount: number;
    criticalIncidentsCount: number;
    pendingApprovalsCount: number;
    recentEventsCount: number;
  };
  employeeOperations: {
    visible: boolean;
    activeTasksCount: number;
    overdueTasksCount: number;
    escalatedTasksCount: number;
    unassignedRequestsCount: number;
  };
  recruitmentIntelligence: {
    visible: boolean;
    activeOrdersCount: number;
    delayedOrdersCount: number;
    availableCandidatesCount: number;
    missingRequirementsCount: number;
  };
  financialIntelligence: {
    visible: boolean;
    outstandingReceivablesSar: number;
    overdueInvoicesCount: number;
    overduePromisesCount: number;
    reconciliationAlertsCount: number;
  };
  communicationIntelligence: {
    visible: boolean;
    unansweredChatsCount: number;
    failedMessagesCount: number;
    pendingFollowupsCount: number;
    optedOutCount: number;
  };
  aiOperations: {
    activeWorkersCount: number;
    eventsProcessedCount: number;
    incidentsDetectedCount: number;
    actionsAwaitingApprovalCount: number;
    executedActionsCount: number;
    failedActionsCount: number;
  };
}

export type BotCustomPromptCategory =
  | "general"
  | "customers"
  | "candidates"
  | "interviews"
  | "whatsapp"
  | "operations";

export type BotCustomPromptPriority = "normal" | "high";

export interface BotCustomPrompt {
  id: string;
  title: string;
  content: string;
  category: BotCustomPromptCategory;
  isActive: boolean;
  learnContinuously: boolean;
  priority: BotCustomPromptPriority;
  createdAt: string;
  updatedAt: string;
}

export interface BotCustomPromptsContextPreview {
  promptBlock: string;
  activeCount: number;
  includedCount: number;
  charCount: number;
  maxChars: number;
  truncated: boolean;
  includedIds: string[];
}

export type NotificationRuleChannelKey = "desktopPush" | "inApp" | "email" | "whatsapp";

export interface NotificationRuleChannels {
  desktopPush: boolean;
  inApp: boolean;
  email: boolean;
  whatsapp: boolean;
}

export interface NotificationRuleAction {
  id: "open" | "dismiss";
  titleAr: string;
  titleEn: string;
}

export type NotificationRuleCategory =
  | "candidates"
  | "requests"
  | "interviews"
  | "procedures"
  | "finance"
  | "tasks"
  | "security"
  | "system";

export interface OfficeNotificationRule {
  eventKey: string;
  labelAr: string;
  labelEn: string;
  descriptionAr: string;
  descriptionEn: string;
  category: NotificationRuleCategory;
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  enabled: boolean;
  targetRoles: string[];
  channels: NotificationRuleChannels;
  sound: boolean;
  silent: boolean;
  tag: string;
  renotify: boolean;
  deepLinkSection: string;
  requireInteraction?: boolean;
  actions: NotificationRuleAction[];
  isSystemDefault: boolean;
  updatedAt: string;
  updatedBy?: string | null;
}

export interface CvStrictExtractionFlags {
  nullOnMissing: true;
  noHardcodedDefaults: true;
  requireEvidence: true;
  originalLanguageMarkdown: true;
}

export interface SystemFeatureFlags {
  desktopPushGlobalEnabled: boolean;
  authOtpEnabled: boolean;
  otpChannels: {
    email: boolean;
    whatsapp: boolean;
  };
  magicLinkEnabled: boolean;
  cvStrictExtraction: CvStrictExtractionFlags;
  updatedAt: string;
  updatedBy?: string | null;
}

export interface PushSubscriptionSummary {
  id: string;
  endpointHost: string;
  userAgent: string;
  deviceLabel: string;
  createdAt: string;
  updatedAt: string;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  failureCount: number;
}


