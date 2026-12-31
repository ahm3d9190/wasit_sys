import React, { useMemo } from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Globe2,
  Lock,
  ShieldCheck,
  ShieldAlert,
} from "lucide-react";
import { useI18n } from "../i18n.tsx";
import { BTN_SECONDARY, Modal } from "./ui.tsx";
import { getPermissionMeta } from "../shared/permissionCatalog.ts";
import type {
  ModuleVisibilityMap,
  PermissionCatalogItem,
  PermissionCode,
  UserFieldMasking,
} from "../shared/types.ts";

export interface SectionDefinition {
  key: keyof ModuleVisibilityMap;
  labelAr: string;
  labelEn: string;
  descAr: string;
  descEn: string;
}

export const SECTION_DEFINITIONS: SectionDefinition[] = [
  {
    key: "dashboard",
    labelAr: "الرئيسية ولوحة التشغيل",
    labelEn: "Home & Operations Dashboard",
    descAr: "مؤشرات الأداء اليومية والوصولات والتنبيهات",
    descEn: "Daily operational KPIs, arrivals & alerts",
  },
  {
    key: "office",
    labelAr: "المكتب والموظفون والحوكمة",
    labelEn: "Office, Staff & Governance",
    descAr: "ملف المكتب، الموظفون، الأدوار، سجل التدقيق",
    descEn: "Office profile, staff, roles, audit log",
  },
  {
    key: "candidates",
    labelAr: "المرشحون والسير الذاتية",
    labelEn: "Candidates & CVs",
    descAr: "قاعدة المرشحين، الفحص الطبي، الجوازات",
    descEn: "Candidate pool, medical checks, passports",
  },
  {
    key: "customers",
    labelAr: "العملاء والكفلاء",
    labelEn: "Customers & Sponsors",
    descAr: "ملفات العملاء الأفراد والشركات وبيانات التواصل",
    descEn: "Individual & corporate client profiles",
  },
  {
    key: "requests",
    labelAr: "طلبات الاستقدام",
    labelEn: "Recruitment Requests",
    descAr: "طلبات الاستقدام والكميات والمراحل",
    descEn: "Recruitment requests, quantities & stages",
  },
  {
    key: "matching",
    labelAr: "المطابقة والعروض",
    labelEn: "Matching & Offers",
    descAr: "ترشيح العمالة وعروض العملاء والحجوزات",
    descEn: "Candidate matching, offers & reservations",
  },
  {
    key: "interviews",
    labelAr: "المقابلات",
    labelEn: "Interviews",
    descAr: "جدولة المقابلات ونتائج القبول والرفض",
    descEn: "Interview scheduling & outcomes",
  },
  {
    key: "procedures",
    labelAr: "الإجراءات الخارجية والتسليم",
    labelEn: "External Procedures & Handover",
    descAr: "متابعة مساند، التأشيرات، التذاكر، محاضر التسليم",
    descEn: "Musaned, visas, flights & handover reports",
  },
  {
    key: "finance",
    labelAr: "المالية والفواتير والسندات",
    labelEn: "Finance, Invoices & Vouchers",
    descAr: "عروض الأسعار، الفواتير، الدفعات، المصروفات",
    descEn: "Quotes, invoices, payments & expenses",
  },
  {
    key: "reports",
    labelAr: "التقارير والإحصائيات",
    labelEn: "Reports & Analytics",
    descAr: "التقارير التشغيلية والمالية والمخصصة",
    descEn: "Operational, financial & custom reports",
  },
  {
    key: "audit",
    labelAr: "سجل التدقيق",
    labelEn: "Audit Log",
    descAr: "السجل الزمني غير القابل للتعديل للعمليات",
    descEn: "Immutable chronological activity trail",
  },
  {
    key: "support",
    labelAr: "الدعم الفني والتذاكر",
    labelEn: "Support & Tickets",
    descAr: "تذاكر الدعم الفني والمتابعة",
    descEn: "Technical & operational support tickets",
  },
  {
    key: "settings",
    labelAr: "الإعدادات والحساب",
    labelEn: "Settings & Account",
    descAr: "الجلسات النشطة وتفضيلات الإشعارات",
    descEn: "Active sessions & notification preferences",
  },
  {
    key: "recycleBin",
    labelAr: "سلة المحذوفات",
    labelEn: "Recycle Bin",
    descAr: "استعادة العناصر المحذوفة مؤقتاً",
    descEn: "Restore soft-deleted records",
  },
];

export function computeClientModuleVisibility(
  permissions: PermissionCode[],
  isOwner: boolean,
  lockedSections?: Array<keyof ModuleVisibilityMap>
): ModuleVisibilityMap {
  if (isOwner) {
    return {
      dashboard: true,
      office: true,
      candidates: true,
      customers: true,
      requests: true,
      matching: true,
      interviews: true,
      procedures: true,
      finance: true,
      reports: true,
      settings: true,
      support: true,
      audit: true,
      recycleBin: true,
    };
  }
  const pSet = new Set<PermissionCode>(permissions);
  const locked = new Set<keyof ModuleVisibilityMap>(lockedSections || []);
  const vis: ModuleVisibilityMap = {
    dashboard: pSet.has("dashboard:view") || pSet.has("auth:login"),
    office:
      pSet.has("office:view") ||
      pSet.has("office:manage") ||
      pSet.has("office:profile:update") ||
      pSet.has("employees:view") ||
      pSet.has("roles:view"),
    candidates:
      pSet.has("candidates:view") ||
      pSet.has("candidates:manage") ||
      pSet.has("auth:login"),
    customers: pSet.has("customers:view") || pSet.has("customers:manage"),
    requests: pSet.has("requests:view") || pSet.has("requests:manage"),
    matching:
      pSet.has("requests:view") ||
      pSet.has("requests:manage") ||
      pSet.has("candidates:view"),
    interviews:
      pSet.has("requests:view") ||
      pSet.has("requests:manage") ||
      pSet.has("customers:view"),
    procedures:
      pSet.has("external:procedures:view") || pSet.has("external:procedures:manage"),
    finance:
      pSet.has("reports:view") ||
      pSet.has("office:view") ||
      pSet.has("requests:manage"),
    reports: pSet.has("reports:view"),
    settings: pSet.has("settings:view") || pSet.has("auth:login"),
    support:
      pSet.has("support:view") ||
      pSet.has("support:tickets:create") ||
      pSet.has("support:create") ||
      pSet.has("support:reply") ||
      pSet.has("support:assign") ||
      pSet.has("support:close") ||
      pSet.has("support:guide:manage") ||
      pSet.has("support:settings:manage"),
    audit: pSet.has("audit:view"),
    recycleBin:
      pSet.has("recycle:view") ||
      pSet.has("recycle:restore") ||
      pSet.has("recycle:purge") ||
      pSet.has("recycle:settings:manage") ||
      pSet.has("office:manage"),
  };

  for (const key of locked) {
    if (key in vis) {
      vis[key] = false;
    }
  }
  return vis;
}

export interface PermissionPreviewDraft {
  employeeName: string;
  employeeEmail: string;
  roleLabels: string[];
  permissions: PermissionCode[];
  lockedSections: Array<keyof ModuleVisibilityMap>;
  fieldMasking: UserFieldMasking;
  delegateCountry?: string | null;
  countryScopedAccess?: boolean;
  isOfficeOwner?: boolean;
}

interface OfficePermissionPreviewModalProps {
  open: boolean;
  onClose: () => void;
  draft: PermissionPreviewDraft | null;
  permissionCatalog: PermissionCatalogItem[];
}

export function OfficePermissionPreviewModal({
  open,
  onClose,
  draft,
  permissionCatalog,
}: OfficePermissionPreviewModalProps) {
  const { lang, t } = useI18n();

  const permMap = useMemo(() => {
    const map = new Map<PermissionCode, PermissionCatalogItem>();
    for (const item of permissionCatalog) map.set(item.code, item);
    return map;
  }, [permissionCatalog]);

  if (!open || !draft) return null;

  const isOwner = Boolean(draft.isOfficeOwner);
  const lockedSet = new Set(draft.lockedSections || []);
  const visibility = computeClientModuleVisibility(
    draft.permissions,
    isOwner,
    draft.lockedSections
  );
  const visibleSections = SECTION_DEFINITIONS.filter((s) => visibility[s.key]);
  const hiddenSections = SECTION_DEFINITIONS.filter((s) => !visibility[s.key]);

  const masking = draft.fieldMasking || {
    hideFinancialAmounts: false,
    hideClientPhones: false,
    hideSponsorDetails: false,
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("معاينة النظام بصلاحيات الموظف", "Preview System as Employee")}
      subtitle={t(
        "محاكاة دقيقة للأقسام المرئية في القائمة الجانبية، نطاق الدولة، وحقول البيانات المخفية قبل أو بعد التفعيل.",
        "Exact simulation of accessible sidebar sections, delegate country scope, and masked fields."
      )}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-5">
        {/* Identity Summary Strip */}
        <div className="bg-[#17243A] text-white rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-bold">
              <Eye className="w-4 h-4 text-[#D69A36] shrink-0" />
              <span className="truncate">{draft.employeeName || t("موظف جديد", "New Employee")}</span>
            </div>
            {draft.employeeEmail && (
              <div className="text-xs text-slate-300 font-mono mt-0.5 truncate" dir="ltr">
                {draft.employeeEmail}
              </div>
            )}
          </div>
          <div className="text-xs text-slate-200 sm:text-end">
            <div className="font-semibold text-[#D69A36]">
              {isOwner
                ? t("مالك المكتب (صلاحيات سيادية كاملة)", "Office Owner (Full Sovereign Access)")
                : draft.roleLabels.join(" · ") || t("بدون دور محدد", "No role selected")}
            </div>
            <div className="text-[11px] text-slate-300 font-mono tabular-nums mt-0.5">
              {visibleSections.length}/{SECTION_DEFINITIONS.length}{" "}
              {t("قسم متاح", "sections visible")} · {draft.permissions.length}{" "}
              {t("صلاحية فعلية", "effective perms")}
            </div>
          </div>
        </div>

        {/* Delegate Country Scope Banner */}
        {draft.delegateCountry && (
          <div className="border border-[#167D83]/30 bg-[#F0F8F8] rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-[#17243A] font-semibold">
              <Globe2 className="w-4 h-4 text-[#167D83] shrink-0" />
              <span>
                {t("نطاق دولة المندوب:", "Delegate Country:")}{" "}
                <strong className="text-[#167D83]">{draft.delegateCountry}</strong>
              </span>
            </div>
            <span className="font-semibold text-[#17243A]">
              {draft.countryScopedAccess
                ? t(
                    "مقيّد بدولة المندوب فقط (يرى مرشحي وطلبات هذه الدولة حصراً)",
                    "Country-Scoped ON (restricted to this country only)"
                  )
                : t(
                    "وصول عام غير مقيّد بدولة واحدة",
                    "Global access across countries"
                  )}
            </span>
          </div>
        )}

        {/* Sidebar Modules Preview */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="border border-slate-200 rounded-xl p-4 bg-white">
            <div className="flex items-center justify-between gap-2 pb-2.5 mb-3 border-b border-slate-100">
              <div className="text-xs font-bold text-[#17243A] flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#167D83]" />
                <span>{t("الأقسام المتاحة للموظف", "Accessible Sections")}</span>
              </div>
              <span className="text-xs font-mono font-bold text-[#167D83] tabular-nums">
                {visibleSections.length}
              </span>
            </div>
            {visibleSections.length === 0 ? (
              <div className="text-xs text-slate-400 py-4 text-center">
                {t("لا توجد أقسام متاحة حالياً", "No visible sections")}
              </div>
            ) : (
              <ul className="space-y-2">
                {visibleSections.map((sec) => (
                  <li
                    key={sec.key}
                    className="flex items-start justify-between gap-2 text-xs py-1.5 border-b border-slate-50 last:border-0"
                  >
                    <div>
                      <div className="font-semibold text-[#17243A]">
                        {lang === "ar" ? sec.labelAr : sec.labelEn}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {lang === "ar" ? sec.descAr : sec.descEn}
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-emerald-700 shrink-0">
                      {t("مرئي", "Visible")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/50">
            <div className="flex items-center justify-between gap-2 pb-2.5 mb-3 border-b border-slate-200/70">
              <div className="text-xs font-bold text-[#17243A] flex items-center gap-1.5">
                <Lock className="w-4 h-4 text-rose-700" />
                <span>{t("الأقسام المقفلة / المخفية", "Locked / Hidden Sections")}</span>
              </div>
              <span className="text-xs font-mono font-bold text-rose-700 tabular-nums">
                {hiddenSections.length}
              </span>
            </div>
            {hiddenSections.length === 0 ? (
              <div className="text-xs text-slate-500 py-4 text-center">
                {t("جميع أقسام النظام متاحة لهذا الحساب", "All system sections are accessible")}
              </div>
            ) : (
              <ul className="space-y-2">
                {hiddenSections.map((sec) => {
                  const explicitlyLocked = lockedSet.has(sec.key);
                  return (
                    <li
                      key={sec.key}
                      className="flex items-start justify-between gap-2 text-xs py-1.5 border-b border-slate-200/60 last:border-0"
                    >
                      <div>
                        <div className="font-semibold text-slate-700 line-through decoration-slate-400">
                          {lang === "ar" ? sec.labelAr : sec.labelEn}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {explicitlyLocked
                            ? t("مقفل يدوياً على مستوى الموظف", "Explicitly locked for this user")
                            : t("غير مشمول بصلاحيات الدور", "Not covered by assigned permissions")}
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-semibold shrink-0 ${
                          explicitlyLocked ? "text-rose-700" : "text-slate-400"
                        }`}
                      >
                        {explicitlyLocked ? t("مقفل", "Locked") : t("مخفي", "Hidden")}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Field-Level Masking Simulation */}
        <div className="border border-slate-200 rounded-xl p-4 bg-white">
          <div className="text-xs font-bold text-[#17243A] flex items-center gap-1.5 mb-3">
            <EyeOff className="w-4 h-4 text-[#D69A36]" />
            <span>
              {t(
                "معاينة إخفاء الحقول والتفاصيل الحساسة (Field-Level Masking)",
                "Field-Level Masking Preview"
              )}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/50">
              <div className="text-[11px] text-slate-500 mb-1">
                {t("المبالغ المالية والفواتير", "Financial Amounts")}
              </div>
              {!isOwner && masking.hideFinancialAmounts ? (
                <div className="font-mono font-bold text-rose-700">
                  •••••• {t("ر.س (مخفي)", "SAR (Masked)")}
                </div>
              ) : (
                <div className="font-mono font-bold text-[#17243A]" dir="ltr">
                  14,500 SAR
                </div>
              )}
            </div>

            <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/50">
              <div className="text-[11px] text-slate-500 mb-1">
                {t("أرقام جوالات العملاء", "Client Phone Numbers")}
              </div>
              {!isOwner && masking.hideClientPhones ? (
                <div className="font-mono font-bold text-rose-700" dir="ltr">
                  +966 5•• ••• •••
                </div>
              ) : (
                <div className="font-mono font-bold text-[#17243A]" dir="ltr">
                  +966 50 123 4567
                </div>
              )}
            </div>

            <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/50">
              <div className="text-[11px] text-slate-500 mb-1">
                {t("بيانات الكفيل والهوية", "Sponsor & ID Details")}
              </div>
              {!isOwner && masking.hideSponsorDetails ? (
                <div className="font-mono font-bold text-rose-700">
                  •••••••••• {t("(مخفي)", "(Masked)")}
                </div>
              ) : (
                <div className="font-semibold text-[#17243A]">
                  {t("هوية الكفيل والعنوان مرئية", "Sponsor ID & details visible")}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Effective Permissions Breakdown */}
        <div className="border border-slate-200 rounded-xl p-4 bg-white">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="text-xs font-bold text-[#17243A] flex items-center gap-1.5">
              {isOwner ? (
                <ShieldAlert className="w-4 h-4 text-[#D69A36]" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-[#167D83]" />
              )}
              <span>{t("الصلاحيات الفعلية الممنوحة", "Effective Granted Permissions")}</span>
            </div>
            <span className="text-xs font-mono font-semibold text-slate-500 tabular-nums">
              {draft.permissions.length}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-44 overflow-y-auto">
            {draft.permissions.map((code) => {
              const info = permMap.get(code);
              const meta = getPermissionMeta(code);
              return (
                <div
                  key={code}
                  className="text-[11px] border border-[#E2E8F0] bg-[#F8FAFC] rounded-lg px-2.5 py-1.5"
                >
                  <div className="font-semibold text-[#0F2933] truncate">
                    {lang === "ar" ? meta.labelAr : info?.displayNameEn || meta.labelEn}
                  </div>
                  <div className="text-[10px] text-[#64748B] truncate mt-0.5">
                    {lang === "ar" ? meta.moduleGroupAr : meta.moduleGroupEn}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button type="button" onClick={onClose} className={BTN_SECONDARY}>
            {t("إغلاق المعاينة", "Close Preview")}
          </button>
        </div>
      </div>
    </Modal>
  );
}
