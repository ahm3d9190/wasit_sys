import type { CanonicalRoleName, PermissionCode } from "./types.ts";

export interface PermissionMeta {
  code: PermissionCode;
  labelAr: string;
  labelEn: string;
  moduleGroupAr: string;
  moduleGroupEn: string;
  isExecutiveOnly: boolean;
}

const P = (
  code: PermissionCode,
  labelAr: string,
  labelEn: string,
  moduleGroupAr: string,
  moduleGroupEn: string,
  isExecutiveOnly = false
): PermissionMeta => ({
  code,
  labelAr,
  labelEn,
  moduleGroupAr,
  moduleGroupEn,
  isExecutiveOnly,
});

export const PERMISSION_CATALOG_LIST: PermissionMeta[] = [
  // لوحة التحكم والمصادقة
  P("auth:login", "تسجيل الدخول للنظام", "System Login", "لوحة التحكم والمصادقة", "Dashboard & Auth", false),
  P("dashboard:view", "عرض لوحة التحكم التشغيلية", "View Operational Dashboard", "لوحة التحكم والمصادقة", "Dashboard & Auth", false),

  // إدارة المكتب والصلاحيات
  P("office:view", "عرض بيانات المكتب والموظفين", "View Office & Staff", "إدارة المكتب والصلاحيات", "Office & Permissions", true),
  P("office:profile:update", "تحديث بيانات وهوية المكتب", "Update Office Profile & Identity", "إدارة المكتب والصلاحيات", "Office & Permissions", true),
  P("office:manage", "الإدارة السيادية للمكتب وتجميد النظام", "Sovereign Office & System Freeze Control", "إدارة المكتب والصلاحيات", "Office & Permissions", true),
  P("office:central_logs:view", "عرض السجل المركزي لحركات المكتب", "View Central Office Activity Hub", "إدارة المكتب والصلاحيات", "Office & Permissions", true),
  P("employees:view", "عرض قائمة الموظفين", "View Staff Directory", "إدارة المكتب والصلاحيات", "Office & Permissions", true),
  P("employees:create", "إضافة موظفين ودعوات تفعيل", "Add Staff & Activation Invites", "إدارة المكتب والصلاحيات", "Office & Permissions", true),
  P("employees:update", "تعديل بيانات الموظفين", "Edit Staff Profiles", "إدارة المكتب والصلاحيات", "Office & Permissions", true),
  P("employees:status:update", "تعليق وتنشيط حسابات الموظفين", "Suspend & Activate Staff Accounts", "إدارة المكتب والصلاحيات", "Office & Permissions", true),
  P("employees:invitation:manage", "إدارة روابط دعوة الموظفين", "Manage Staff Invitation Links", "إدارة المكتب والصلاحيات", "Office & Permissions", true),
  P("roles:view", "عرض الأدوار والصلاحيات", "View Roles & Permissions", "إدارة المكتب والصلاحيات", "Office & Permissions", true),
  P("roles:assign", "إسناد الأدوار للموظفين", "Assign Staff Roles", "إدارة المكتب والصلاحيات", "Office & Permissions", true),
  P("roles:manage", "تعديل وإنشاء الأدوار السيادية", "Manage Sovereign Roles", "إدارة المكتب والصلاحيات", "Office & Permissions", true),
  P("users:manage", "الإدارة السيادية للحسابات وحماية المالك", "Sovereign Account & Owner Protection", "إدارة المكتب والصلاحيات", "Office & Permissions", true),

  // العملاء
  P("customers:view", "عرض قائمة وملفات العملاء", "View Customer Profiles", "العملاء", "Customers", false),
  P("customers:manage", "إضافة وتعديل بيانات العملاء", "Create & Edit Customers", "العملاء", "Customers", false),

  // المرشحون
  P("candidates:view", "عرض ملفات المرشحين", "View Candidate Profiles", "المرشحون", "Candidates", false),
  P("candidates:manage", "إضافة وتعديل السير الذاتية والمرشحين", "Manage Candidates & CVs", "المرشحون", "Candidates", false),
  P("candidates:approve_raw_to_matching", "اعتماد الملفات الخام للمطابقة", "Approve Raw Profiles for Matching", "المرشحون", "Candidates", false),
  P("candidates:view_matching", "عرض المرشحين المتاحين للمطابقة", "View Candidates Available for Matching", "المرشحون", "Candidates", false),
  P("candidates:matching_suggestions:view", "عرض اقتراحات العملاء المتطابقين", "View Matching Client Suggestions", "المرشحون", "Candidates", false),
  P("candidates:internal_interview:manage", "إدارة المقابلات الداخلية وقرارات الملفات", "Manage Internal Interviews & Screening", "المرشحون", "Candidates", false),
  P("candidates:rejected:manage", "إدارة المرشحين الملغيين وأرشيف الطلبات", "Manage Rejected Candidates & QR Archive", "المرشحون", "Candidates", false),

  // طلبات الاستقدام والمطابقة
  P("requests:view", "عرض طلبات الاستقدام", "View Recruitment Requests", "طلبات الاستقدام", "Recruitment Requests", false),
  P("requests:manage", "إنشاء وإدارة الطلبات واعتماد العروض", "Manage Requests & Approve Offers", "طلبات الاستقدام", "Recruitment Requests", false),

  // المطابقة والمقابلات
  P("interviews:view", "عرض جدول المقابلات", "View Interviews Schedule", "المطابقة والمقابلات", "Matching & Interviews", false),
  P("interviews:schedule", "جدولة المقابلات مع العملاء", "Schedule Client Interviews", "المطابقة والمقابلات", "Matching & Interviews", false),
  P("interviews:reschedule", "إعادة جدولة مواعيد المقابلات", "Reschedule Interviews", "المطابقة والمقابلات", "Matching & Interviews", false),
  P("interviews:outcome:record", "تسجيل واعتماد نتائج المقابلات", "Record & Approve Interview Outcomes", "المطابقة والمقابلات", "Matching & Interviews", false),
  P("interviews:cancel", "إلغاء مواعيد المقابلات", "Cancel Interviews", "المطابقة والمقابلات", "Matching & Interviews", false),
  P("interviews:settings:manage", "إدارة إعدادات قسم المقابلات", "Manage Interview Settings", "المطابقة والمقابلات", "Matching & Interviews", true),

  // الإجراءات الخارجية
  P("external:procedures:view", "عرض قائمة الإجراءات الخارجية", "View External Procedures", "الإجراءات الخارجية", "External Procedures", false),
  P("external:procedures:manage", "إدارة الإجراءات الخارجية والتعقيب", "Manage External Procedures", "الإجراءات الخارجية", "External Procedures", false),
  P("external:view", "عرض تفاصيل ملفات الإجراءات الخارجية", "View External Procedure Files", "الإجراءات الخارجية", "External Procedures", false),
  P("external:stage:update", "تحديث مراحل الإجراءات الخارجية", "Update Procedure Stages", "الإجراءات الخارجية", "External Procedures", false),
  P("external:ping:send", "إرسال تنبيهات متابعة للمندوبين", "Send Delegate Follow-Up Pings", "الإجراءات الخارجية", "External Procedures", false),
  P("external:handover:complete", "اعتماد محضر التسليم والتوظيف", "Complete Official Handover", "الإجراءات الخارجية", "External Procedures", false),
  P("external:cancel", "إلغاء الإجراء الخارجي وإنقاذ الطلب", "Cancel Procedure & Rescue Request", "الإجراءات الخارجية", "External Procedures", false),
  P("external:records:edit", "تعديل بيانات التأشيرة والإجراءات", "Edit Visa & Procedure Records", "الإجراءات الخارجية", "External Procedures", false),
  P("external:attachments:manage", "إدارة مرفقات مراحل الإجراءات", "Manage Procedure Attachments", "الإجراءات الخارجية", "External Procedures", false),
  P("external:templates:manage", "إدارة قوالب رسائل الإجراءات", "Manage Procedure Message Templates", "الإجراءات الخارجية", "External Procedures", true),
  P("external:settings:manage", "إدارة إعدادات ومدد الإجراءات الخارجية", "Manage Procedure SLA & Settings", "الإجراءات الخارجية", "External Procedures", true),

  // الحسابات والمالية
  P("finance:view", "عرض الحسابات والفواتير والدفعات", "View Accounts, Invoices & Payments", "الحسابات والمالية", "Finance & Accounting", false),
  P("finance:quote:create", "إنشاء عروض الأسعار المالية", "Create Financial Quotations", "الحسابات والمالية", "Finance & Accounting", false),
  P("finance:invoice:create", "إنشاء الفواتير وتحويل عروض الأسعار", "Create Invoices & Convert Quotes", "الحسابات والمالية", "Finance & Accounting", false),
  P("finance:payment:record", "تسجيل الدفعات وسندات القبض", "Record Payments & Receipts", "الحسابات والمالية", "Finance & Accounting", false),
  P("finance:expense:record", "تسجيل المصروفات وسندات الصرف", "Record Expenses & Disbursements", "الحسابات والمالية", "Finance & Accounting", false),
  P("finance:attachments:manage", "إدارة مرفقات الإيصالات والفواتير", "Manage Finance Proof Attachments", "الحسابات والمالية", "Finance & Accounting", false),
  P("finance:metadata:edit", "تعديل البيانات الوصفية للفواتير", "Edit Non-Ledger Invoice Metadata", "الحسابات والمالية", "Finance & Accounting", false),
  P("finance:statement:view", "عرض وطباعة كشوف الحساب", "View & Print Account Statements", "الحسابات والمالية", "Finance & Accounting", false),
  P("finance:profitability:view", "عرض ربحية الطلبات والمندوبين", "View Request & Delegate Profitability", "الحسابات والمالية", "Finance & Accounting", false),
  P("finance:export", "تصدير البيانات المالية", "Export Financial Data", "الحسابات والمالية", "Finance & Accounting", false),
  P("finance:audit_log:view", "عرض سجل الحركة المالية التفصيلي", "View Detailed Financial Audit Log", "الحسابات والمالية", "Finance & Accounting", true),
  P("finance:actor:view", "عرض الموظف المنفذ على القيود المالية", "View Responsible Staff on Finance Rows", "الحسابات والمالية", "Finance & Accounting", true),
  P("finance:journal:view", "عرض القيود المحاسبية وميزان المراجعة", "View Journal Entries & Trial Balance", "الحسابات والمالية", "Finance & Accounting", false),
  P("finance:vat:view", "عرض ملخص إقرار ضريبة القيمة المضافة", "View 15% VAT Return Summary", "الحسابات والمالية", "Finance & Accounting", false),
  P("finance:candidate_ledger:view", "عرض حسابات وذمم المرشحين", "View Candidate Receivable Ledgers", "الحسابات والمالية", "Finance & Accounting", false),
  P("finance:candidate_ledger:manage", "تسجيل مصاريف وسداد ذمم المرشحين", "Manage Candidate Advances & Repayments", "الحسابات والمالية", "Finance & Accounting", false),
  P("finance:reversal:create", "إصدار القيود العكسية والاسترداد", "Issue Reversals & Refunds", "الحسابات والمالية", "Finance & Accounting", true),
  P("finance:invoice:delete", "حذف وإلغاء الفواتير وعروض الأسعار", "Void / Delete Unsettled Invoices", "الحسابات والمالية", "Finance & Accounting", true),
  P("finance:expense:approve", "اعتماد أو رفض المصروفات التشغيلية", "Approve / Reject Operational Expenses", "الحسابات والمالية", "Finance & Accounting", true),
  P("finance:treasury:manage", "إدارة الخزائن والحسابات البنكية", "Manage Treasury & Bank Accounts", "الحسابات والمالية", "Finance & Accounting", true),
  P("finance:payroll:view", "عرض مسيرات ورواتب الموظفين", "View Staff Payroll Runs", "الحسابات والمالية", "Finance & Accounting", true),
  P("finance:payroll:manage", "إعداد واعتماد وصرف رواتب الموظفين", "Manage & Pay Staff Payroll", "الحسابات والمالية", "Finance & Accounting", true),
  P("finance:settings:manage", "إدارة إعدادات المالية وقوالب التحصيل", "Manage Finance Settings & Templates", "الحسابات والمالية", "Finance & Accounting", true),

  // التقارير
  P("reports:view", "عرض التقارير والتحليلات", "View Reports & Analytics", "التقارير", "Reports", false),
  P("reports:customize", "تخصيص وبناء التقارير التحليلية", "Customize Analytical Reports", "التقارير", "Reports", false),
  P("reports:letterhead:manage", "إدارة الترويسة والختم الرسمي للتقارير", "Manage Official Letterhead Reports", "التقارير", "Reports", true),
  P("reports:print:universal", "استخدام مركز الطباعة الشامل", "Use Universal Print Center", "التقارير", "Reports", false),
  P("reports:export", "تصدير التقارير والملفات", "Export Reports", "التقارير", "Reports", false),

  // الدعم الفني
  P("support:view", "عرض تذاكر الدعم الفني والدليل", "View Support & Guide", "الدعم الفني", "Support", false),
  P("support:tickets:create", "فتح تذكرة دعم فني", "Open Support Ticket", "الدعم الفني", "Support", false),
  P("support:create", "إنشاء تذاكر الدعم وربط السجلات", "Create Support Tickets & Link Records", "الدعم الفني", "Support", false),
  P("support:reply", "الرد والمتابعة في تذاكر الدعم", "Reply to Support Tickets", "الدعم الفني", "Support", false),
  P("support:assign", "إسناد وتصعيد تذاكر الدعم", "Assign & Escalate Support Tickets", "الدعم الفني", "Support", true),
  P("support:close", "إغلاق وإعادة فتح تذاكر الدعم", "Close & Reopen Support Tickets", "الدعم الفني", "Support", true),
  P("support:guide:manage", "تحرير وإدارة الدليل التشغيلي", "Manage Operational Guide", "الدعم الفني", "Support", true),
  P("support:settings:manage", "إدارة إعدادات الدعم الفني", "Manage Support Settings", "الدعم الفني", "Support", true),

  // الإعدادات والحوكمة وسلة المهملات
  P("settings:view", "عرض إعدادات الحساب الشخصي", "View Personal Settings", "الإعدادات والحوكمة", "Settings & Governance", false),
  P("assistant:settings:manage", "إدارة إعدادات مساعد وسيط وقاعدة المعرفة", "Manage Assistant & Knowledge Base", "الإعدادات والحوكمة", "Settings & Governance", true),
  P("notifications:settings:manage", "إدارة إعدادات الإشعارات ومهل التنبيه", "Manage Notification & SLA Settings", "الإعدادات والحوكمة", "Settings & Governance", true),
  P("settings:notifications:manage", "إدارة تفضيلات الإشعارات والتنبيه الصوتي", "Manage Notification Sound Preferences", "الإعدادات والحوكمة", "Settings & Governance", true),
  P("audit:view", "عرض سجل التدقيق الأمني", "View Security Audit Log", "الإعدادات والحوكمة", "Settings & Governance", true),
  P("can_view_entity_audit_log", "عرض سجل الحركة والملاحظات الموحد", "View Unified Entity Activity Log", "الإعدادات والحوكمة", "Settings & Governance", false),
  P("logs:section:view", "عرض سجل الحركة الخاص بالقسم", "View Section Activity Logs", "الإعدادات والحوكمة", "Settings & Governance", false),
  P("logs:profile_360:view", "عرض السجل الشامل (360) داخل الملف", "View 360 Full Profile Activity Logs", "الإعدادات والحوكمة", "Settings & Governance", false),
  P("logs:employee_tasks:view", "عرض سجل مهام وأداء الموظفين", "View Employee Task Performance Logs", "الإعدادات والحوكمة", "Settings & Governance", true),
  P("logs:owner_activity:view", "عرض سجل حركات المالك والمدير العام", "View Owner & Manager Activity Logs", "الإعدادات والحوكمة", "Settings & Governance", true),
  P("logs:sync:view", "عرض سجل المزامنة والعمل دون اتصال", "View Offline Sync Logs", "الإعدادات والحوكمة", "Settings & Governance", true),
  P("recycle:view", "عرض سلة المهملات ومعاينة المحذوفات", "View Recycle Bin", "الإعدادات والحوكمة", "Settings & Governance", true),
  P("recycle:restore", "استعادة السجلات من سلة المهملات", "Restore Deleted Records", "الإعدادات والحوكمة", "Settings & Governance", true),
  P("recycle:purge", "الحذف النهائي وإفراغ سلة المهملات", "Permanent Purge from Recycle Bin", "الإعدادات والحوكمة", "Settings & Governance", true),
  P("recycle:settings:manage", "إدارة سياسة الاحتفاظ بسلة المهملات", "Manage Recycle Bin Retention Policy", "الإعدادات والحوكمة", "Settings & Governance", true),
];

export const PERMISSION_META_MAP: Record<string, PermissionMeta> = Object.fromEntries(
  PERMISSION_CATALOG_LIST.map((item) => [item.code, item])
);

export function getPermissionMeta(code: string): PermissionMeta {
  return (
    PERMISSION_META_MAP[code] || {
      code: code as PermissionCode,
      labelAr: "صلاحية تشغيلية مخصصة",
      labelEn: "Custom Operational Permission",
      moduleGroupAr: "صلاحيات أخرى",
      moduleGroupEn: "Other Permissions",
      isExecutiveOnly: false,
    }
  );
}

export function getPermissionLabel(code: string, lang: "ar" | "en" = "ar"): string {
  const meta = getPermissionMeta(code);
  return lang === "ar" ? meta.labelAr : meta.labelEn;
}

export function groupPermissionsByModule(
  codes: string[],
  lang: "ar" | "en" = "ar"
): Array<{ groupLabel: string; labels: string[] }> {
  const groups = new Map<string, string[]>();
  for (const code of codes) {
    const meta = getPermissionMeta(code);
    const groupLabel = lang === "ar" ? meta.moduleGroupAr : meta.moduleGroupEn;
    const label = lang === "ar" ? meta.labelAr : meta.labelEn;
    const list = groups.get(groupLabel) || [];
    if (!list.includes(label)) list.push(label);
    groups.set(groupLabel, list);
  }
  return Array.from(groups.entries()).map(([groupLabel, labels]) => ({ groupLabel, labels }));
}

/**
 * Strict Least-Privilege Default Permissions per Canonical Role (V2)
 * Zero cross-department bloat for non-manager roles.
 */
export const ROLE_DEFAULT_PERMISSIONS: Record<CanonicalRoleName, PermissionCode[]> = {
  "General Manager": PERMISSION_CATALOG_LIST.filter(
    (p) => !["office:manage", "users:manage", "roles:manage"].includes(p.code)
  ).map((p) => p.code),

  "Operations Manager": [
    "auth:login",
    "dashboard:view",
    "settings:view",
    "support:view",
    "support:tickets:create",
    "support:create",
    "support:reply",
    "requests:view",
    "requests:manage",
    "candidates:view",
    "candidates:manage",
    "candidates:approve_raw_to_matching",
    "candidates:view_matching",
    "candidates:matching_suggestions:view",
    "candidates:internal_interview:manage",
    "interviews:view",
    "interviews:schedule",
    "interviews:reschedule",
    "interviews:outcome:record",
    "interviews:cancel",
    "external:procedures:view",
    "external:view",
    "external:ping:send",
    "reports:view",
    "reports:print:universal",
    "logs:section:view",
  ],

  Supervisor: [
    "auth:login",
    "dashboard:view",
    "settings:view",
    "support:view",
    "support:tickets:create",
    "support:create",
    "support:reply",
    "external:procedures:view",
    "external:procedures:manage",
    "external:view",
    "external:stage:update",
    "external:ping:send",
    "external:handover:complete",
    "external:cancel",
    "external:records:edit",
    "external:attachments:manage",
    "candidates:view",
    "requests:view",
    "logs:section:view",
  ],

  Representative: [
    "auth:login",
    "dashboard:view",
    "settings:view",
    "support:view",
    "support:tickets:create",
    "support:create",
    "support:reply",
    "external:procedures:view",
    "external:procedures:manage",
    "external:view",
    "external:stage:update",
    "external:attachments:manage",
    "candidates:view",
    "candidates:manage",
  ],

  "Candidate Officer": [
    "auth:login",
    "dashboard:view",
    "settings:view",
    "support:view",
    "support:tickets:create",
    "support:create",
    "support:reply",
    "candidates:view",
    "candidates:manage",
    "candidates:approve_raw_to_matching",
    "candidates:view_matching",
    "candidates:matching_suggestions:view",
    "candidates:internal_interview:manage",
    "candidates:rejected:manage",
    "requests:view",
    "logs:section:view",
  ],

  "Customer Service": [
    "auth:login",
    "dashboard:view",
    "settings:view",
    "support:view",
    "support:tickets:create",
    "support:create",
    "support:reply",
    "customers:view",
    "customers:manage",
    "requests:view",
    "requests:manage",
    "candidates:view",
    "candidates:view_matching",
    "candidates:matching_suggestions:view",
    "interviews:view",
    "interviews:schedule",
    "interviews:reschedule",
    "interviews:outcome:record",
    "logs:section:view",
  ],
};
