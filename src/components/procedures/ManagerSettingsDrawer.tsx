import React, { useEffect, useState } from "react";
import {
  Bell,
  Clock,
  FileText,
  RotateCcw,
  Save,
  Settings2,
  Sliders,
  X,
} from "lucide-react";
import {
  DEFAULT_EXTERNAL_PROCEDURE_FEATURES,
  DEFAULT_EXTERNAL_PROCEDURE_SLA_DAYS,
  DEFAULT_EXTERNAL_PROCEDURE_TEMPLATES,
  type ExternalProcedureFeatureFlags,
  type ExternalProcedureSettings,
  type ExternalProcedureSlaDays,
  type ExternalProcedureTemplates,
} from "../../shared/types";
import { useI18n } from "../../i18n";

interface ManagerSettingsDrawerProps {
  open: boolean;
  settings: ExternalProcedureSettings;
  canManageSettings: boolean;
  canManageTemplates: boolean;
  saving: boolean;
  onClose: () => void;
  onSave: (payload: Partial<ExternalProcedureSettings>) => Promise<void>;
}

const FEATURE_ITEMS: Array<{
  key: keyof ExternalProcedureFeatureFlags;
  titleAr: string;
  titleEn: string;
  descAr: string;
  descEn: string;
}> = [
  {
    key: "slaRadarEnabled",
    titleAr: "رادار المدة المحددة للمراحل (SLA)",
    titleEn: "Stage SLA Delay Radar",
    descAr: "عرض عداد الأيام بكل مرحلة وتلوين الحالات (أخضر / تنبيه مبكر / متأخر) تلقائياً.",
    descEn: "Display live stage age in days with Green / Warning / Overdue indicators.",
  },
  {
    key: "smartPingEscalationEnabled",
    titleAr: "التذكير الذكي للمندوب وتصعيد عدم الرد (24 ساعة)",
    titleEn: "Smart Delegate Ping & 24h Escalation",
    descAr: "تفعيل زر «تذكير ومتابعة الآن» عبر واتساب والتصعيد التلقائي عند عدم تحديث المندوب.",
    descEn: "Enable WhatsApp follow-up pings and auto-escalation after 2 pings + 24h silence.",
  },
  {
    key: "stageProofAttachmentsEnabled",
    titleAr: "مرفقات إثبات المراحل (الفحص، التأشيرة، التذكرة)",
    titleEn: "Stage Proof Attachments",
    descAr: "السماح برفع ومعاينة وإدارة مستندات إثبات كل مرحلة مباشرة داخل ملف الإجراء.",
    descEn: "Allow uploading, previewing, and managing proof documents per stage.",
  },
  {
    key: "clientRescueFlowEnabled",
    titleAr: "مسار إنقاذ طلب العميل (عند السفر عبر مكتب آخر)",
    titleEn: "Client Rescue Flow (Other-Agency Travel)",
    descAr: "تفعيل زر ترشيح البديل الفوري ورسالة الاعتذار الجاهزة للعميل عند إلغاء الملف.",
    descEn: "Surface 1-click replacement jump and client apology message upon cancellation.",
  },
  {
    key: "delegateScorecardEnabled",
    titleAr: "مؤشر التزام المندوب الخارجي",
    titleEn: "Delegate Reliability Scorecard",
    descAr: "إظهار ملخص التزام المندوب (الملفات النشطة، التأخيرات، وحالات المكتب الآخر) بجانب اسمه.",
    descEn: "Show concise delegate reliability badge (active, delayed, other-agency count).",
  },
  {
    key: "smartDelayAlertsEnabled",
    titleAr: "الإشعارات الذكية للتأخير والتصعيد",
    titleEn: "Smart Delay & Escalation Alerts",
    descAr: "توليد إشعارات تلقائية للإدارة والمندوب عند تجاوز مدة المرحلة أو عدم الرد.",
    descEn: "Auto-generate deduped smart notifications for SLA delays and unresponsive delegates.",
  },
];

const SLA_STAGE_ITEMS: Array<{
  key: keyof ExternalProcedureSlaDays;
  labelAr: string;
  labelEn: string;
}> = [
  { key: "INITIATED", labelAr: "بداية الإجراء الخارجي", labelEn: "Initiated" },
  { key: "GOV_AUTH_PENDING", labelAr: "مساند / التفويض الحكومي", labelEn: "Musaned / Gov Auth" },
  { key: "MEDICAL_CHECK", labelAr: "الفحص الطبي", labelEn: "Medical Check" },
  { key: "VISA_ISSUED", labelAr: "إصدار التأشيرة", labelEn: "Visa Issued" },
  { key: "TICKET_BOOKED", labelAr: "حجز التذكرة", labelEn: "Ticket Booked" },
  { key: "TRAVELLED", labelAr: "المغادرة / السفر", labelEn: "Departed / Travelled" },
  { key: "ARRIVED_PENDING_HANDOVER", labelAr: "وصل – بانتظار محضر التسليم", labelEn: "Arrived – Pending Handover" },
];

const TEMPLATE_ITEMS: Array<{
  key: keyof ExternalProcedureTemplates;
  labelAr: string;
  labelEn: string;
}> = [
  { key: "GOV_AUTH_PENDING", labelAr: "متابعة مرحلة مساند / التفويض", labelEn: "Musaned / Gov Auth Follow-up" },
  { key: "MEDICAL_CHECK", labelAr: "متابعة مرحلة الفحص الطبي", labelEn: "Medical Check Follow-up" },
  { key: "VISA_ISSUED", labelAr: "متابعة مرحلة التأشيرة", labelEn: "Visa Follow-up" },
  { key: "TICKET_BOOKED", labelAr: "متابعة مرحلة حجز التذكرة", labelEn: "Ticket Booking Follow-up" },
  { key: "TRAVELLED", labelAr: "متابعة مرحلة المغادرة والرحلة", labelEn: "Departure & Flight Follow-up" },
  { key: "ARRIVED_PENDING_HANDOVER", labelAr: "متابعة الوصول ومحضر التسليم", labelEn: "Arrival & Handover Follow-up" },
  { key: "CLIENT_RESCUE_APOLOGY", labelAr: "رسالة اعتذار وطمأنة العميل (إنقاذ الطلب)", labelEn: "Client Rescue Apology Message" },
  { key: "CANDIDATE_DIRECT_CHECK", labelAr: "رسالة التواصل المباشر مع المرشحة (عند التصعيد)", labelEn: "Direct Candidate Check (Escalation)" },
];

const PLACEHOLDER_TOKENS = [
  "{candidateName}",
  "{delegateName}",
  "{procedureCode}",
  "{musanedNo}",
  "{visaNo}",
  "{flightNo}",
  "{customerName}",
  "{requestCode}",
  "{officeName}",
];

export function ManagerSettingsDrawer({
  open,
  settings,
  canManageSettings,
  canManageTemplates,
  saving,
  onClose,
  onSave,
}: ManagerSettingsDrawerProps) {
  const { lang } = useI18n();
  const [activeTab, setActiveTab] = useState<"features" | "sla" | "templates">(
    canManageSettings ? "features" : "templates"
  );
  const [features, setFeatures] = useState<ExternalProcedureFeatureFlags>(settings.features);
  const [slaDays, setSlaDays] = useState<ExternalProcedureSlaDays>(settings.slaDays);
  const [templates, setTemplates] = useState<ExternalProcedureTemplates>(settings.templates);

  useEffect(() => {
    if (open) {
      setFeatures({ ...DEFAULT_EXTERNAL_PROCEDURE_FEATURES, ...settings.features });
      setSlaDays({ ...DEFAULT_EXTERNAL_PROCEDURE_SLA_DAYS, ...settings.slaDays });
      setTemplates({ ...DEFAULT_EXTERNAL_PROCEDURE_TEMPLATES, ...settings.templates });
      if (!canManageSettings && canManageTemplates) {
        setActiveTab("templates");
      }
    }
  }, [open, settings, canManageSettings, canManageTemplates]);

  if (!open) return null;

  const handleResetDefaults = () => {
    if (activeTab === "features" && canManageSettings) {
      setFeatures({ ...DEFAULT_EXTERNAL_PROCEDURE_FEATURES });
    } else if (activeTab === "sla" && canManageSettings) {
      setSlaDays({ ...DEFAULT_EXTERNAL_PROCEDURE_SLA_DAYS });
    } else if (activeTab === "templates") {
      setTemplates({ ...DEFAULT_EXTERNAL_PROCEDURE_TEMPLATES });
    }
  };

  const handleSubmit = async () => {
    const payload: Partial<ExternalProcedureSettings> = {};
    if (canManageSettings) {
      payload.features = features;
      payload.slaDays = slaDays;
    }
    if (canManageTemplates || canManageSettings) {
      payload.templates = templates;
    }
    await onSave(payload);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#17243A]/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={lang === "ar" ? "إعدادات المتابعة والقوالب" : "Follow-up Settings & Templates"}
    >
      <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl border-s border-slate-200">
        {/* Header */}
        <div className="relative flex items-center border-b border-slate-200 px-5 py-4 pe-14 bg-[#17243A] text-white shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <Settings2 className="h-5 w-5 text-[#D69A36] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-bold truncate">
                {lang === "ar"
                  ? "إعدادات المتابعة والقوالب — الإجراءات الخارجية"
                  : "Follow-up Controls & Templates — External Procedures"}
              </h2>
              <p className="text-xs text-slate-300 truncate">
                {lang === "ar"
                  ? "تحكم المدير والمشرف في الخدمات، مدد المراحل (SLA)، وقوالب رسائل واتساب"
                  : "Manager & Supervisor controls for features, stage SLAs, and WhatsApp templates"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3 end-3 rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition cursor-pointer shrink-0"
            aria-label={lang === "ar" ? "إغلاق" : "Close"}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="flex items-center gap-1 border-b border-slate-200 bg-slate-50 px-5 pt-2.5">
          {canManageSettings && (
            <button
              type="button"
              onClick={() => setActiveTab("features")}
              className={`flex items-center gap-1.5 border-b-2 px-3.5 py-2 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === "features"
                  ? "border-[#167D83] text-[#17243A]"
                  : "border-transparent text-slate-500 hover:text-slate-700"
              }`}
            >
              <Sliders className="h-3.5 w-3.5" />
              {lang === "ar" ? "الميزات والخدمات (6)" : "Feature Toggles (6)"}
            </button>
          )}
          {canManageSettings && (
            <button
              type="button"
              onClick={() => setActiveTab("sla")}
              className={`flex items-center gap-1.5 border-b-2 px-3.5 py-2 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === "sla"
                  ? "border-[#167D83] text-[#17243A]"
                  : "border-transparent text-slate-500 hover:text-slate-700"
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              {lang === "ar" ? "مدد المراحل (SLA)" : "Stage SLAs"}
            </button>
          )}
          {(canManageTemplates || canManageSettings) && (
            <button
              type="button"
              onClick={() => setActiveTab("templates")}
              className={`flex items-center gap-1.5 border-b-2 px-3.5 py-2 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === "templates"
                  ? "border-[#167D83] text-[#17243A]"
                  : "border-transparent text-slate-500 hover:text-slate-700"
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              {lang === "ar" ? "قوالب رسائل واتساب" : "WhatsApp Templates"}
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {activeTab === "features" && canManageSettings && (
            <div className="space-y-3">
              <p className="text-xs text-slate-600">
                {lang === "ar"
                  ? "يمكنك تفعيل أو تعطيل كل خدمة بشكل مستقل. يتم حفظ التغييرات وتوثيقها تلقائياً في سجل التدقيق."
                  : "Toggle each capability independently. All changes are persisted and recorded in the Audit Log."}
              </p>
              {FEATURE_ITEMS.map((item) => {
                const enabled = Boolean(features[item.key]);
                return (
                  <div
                    key={item.key}
                    className="flex items-start justify-between gap-4 rounded-xl border border-slate-200 bg-white p-3.5"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[#17243A]">
                        {lang === "ar" ? item.titleAr : item.titleEn}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {lang === "ar" ? item.descAr : item.descEn}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      onClick={() =>
                        setFeatures((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                        enabled ? "bg-[#167D83]" : "bg-slate-300"
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                          enabled
                            ? lang === "ar"
                              ? "-translate-x-6"
                              : "translate-x-6"
                            : lang === "ar"
                              ? "-translate-x-1"
                              : "translate-x-1"
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {activeTab === "sla" && canManageSettings && (
            <div className="space-y-3">
              <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                <Bell className="h-4 w-4 text-[#D69A36] shrink-0 mt-0.5" />
                <span>
                  {lang === "ar"
                    ? "تُستخدم هذه المدد (بالأيام) لتلوين رادار التأخير (تنبيه مبكر عند 70% ومتأخر عند 100%) وتوليد الإشعارات الذكية تلقائياً."
                    : "Thresholds (in days) power the SLA radar (Amber warning at 70%, Red overdue at 100%) and Smart Alerts."}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {SLA_STAGE_ITEMS.map((stage) => (
                  <div
                    key={stage.key}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 flex items-center justify-between gap-3"
                  >
                    <label
                      htmlFor={`sla-${stage.key}`}
                      className="text-xs font-semibold text-[#17243A]"
                    >
                      {lang === "ar" ? stage.labelAr : stage.labelEn}
                    </label>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        id={`sla-${stage.key}`}
                        type="number"
                        min={1}
                        max={90}
                        value={slaDays[stage.key]}
                        onChange={(e) => {
                          const val = Math.max(1, Math.min(90, Number(e.target.value) || 1));
                          setSlaDays((prev) => ({ ...prev, [stage.key]: val }));
                        }}
                        dir="ltr"
                        className="w-16 rounded-lg border border-slate-300 px-2 py-1.5 text-center text-sm font-bold tabular-nums text-[#17243A] focus:border-[#167D83] focus:outline-none"
                      />
                      <span className="text-xs text-slate-500">
                        {lang === "ar" ? "يوم" : "days"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === "templates" && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-xs font-semibold text-[#17243A] mb-1.5">
                  {lang === "ar"
                    ? "المتغيرات التلقائية المتاحة داخل القوالب:"
                    : "Available dynamic placeholders:"}
                </div>
                <div className="flex flex-wrap gap-1.5" dir="ltr">
                  {PLACEHOLDER_TOKENS.map((tok) => (
                    <code
                      key={tok}
                      className="rounded bg-white border border-slate-200 px-1.5 py-0.5 text-[11px] font-mono text-[#167D83]"
                    >
                      {tok}
                    </code>
                  ))}
                </div>
              </div>

              {TEMPLATE_ITEMS.map((item) => (
                <div key={item.key} className="space-y-1.5">
                  <label
                    htmlFor={`tpl-${item.key}`}
                    className="block text-xs font-bold text-[#17243A]"
                  >
                    {lang === "ar" ? item.labelAr : item.labelEn}
                  </label>
                  <textarea
                    id={`tpl-${item.key}`}
                    rows={3}
                    value={templates[item.key]}
                    onChange={(e) =>
                      setTemplates((prev) => ({ ...prev, [item.key]: e.target.value }))
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-800 leading-relaxed focus:border-[#167D83] focus:outline-none"
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            onClick={handleResetDefaults}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {lang === "ar" ? "استعادة الافتراضي" : "Reset Tab"}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              {lang === "ar" ? "إلغاء" : "Cancel"}
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#167D83] px-4 py-2 text-xs font-bold text-white hover:bg-[#12686d] disabled:opacity-50 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <Save className="h-3.5 w-3.5" />
              {saving
                ? lang === "ar"
                  ? "جارٍ الحفظ..."
                  : "Saving..."
                : lang === "ar"
                  ? "حفظ الإعدادات والقوالب"
                  : "Save Settings & Templates"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
