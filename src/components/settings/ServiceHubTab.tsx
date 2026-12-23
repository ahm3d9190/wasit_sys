import React, { useEffect, useState } from "react";
import { Sliders, Video, PlaneTakeoff, Wallet, BarChart3, Bot, Save, RefreshCw } from "lucide-react";
import { apiRequest, ApiError } from "../../lib/api.ts";
import { useI18n } from "../../i18n.tsx";
import { BTN_SECONDARY, BTN_TEAL, InlineAlert } from "../ui.tsx";
import {
  DEFAULT_EXTERNAL_PROCEDURE_FEATURES,
  DEFAULT_FINANCE_FEATURES,
  DEFAULT_INTERVIEW_FEATURES,
  DEFAULT_REPORT_FEATURES,
  type OfficeProfile,
  type ServiceHubConfig,
} from "../../shared/types.ts";

const DEFAULT_SERVICE_HUB: ServiceHubConfig = {
  interviewFeatures: DEFAULT_INTERVIEW_FEATURES,
  externalProcedureFeatures: DEFAULT_EXTERNAL_PROCEDURE_FEATURES,
  financeFeatures: DEFAULT_FINANCE_FEATURES,
  reportFeatures: DEFAULT_REPORT_FEATURES,
  assistantBotVisible: true,
};

export function ServiceHubTab({
  onOfficeUpdated,
  onToast,
}: {
  onOfficeUpdated?: (office: OfficeProfile) => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { t } = useI18n();
  const [config, setConfig] = useState<ServiceHubConfig>(DEFAULT_SERVICE_HUB);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadHub = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ config: ServiceHubConfig }>("/settings/service-hub");
      setConfig(res.config);
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError ? err.message : t("تعذر تحميل لوحة الخدمات", "Failed to load service hub")
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadHub();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await apiRequest<{ config: ServiceHubConfig; office: OfficeProfile }>(
        "/settings/service-hub",
        {
          method: "PATCH",
          body: config,
        }
      );
      setConfig(res.config);
      if (res.office && onOfficeUpdated) onOfficeUpdated(res.office);
      onToast(
        "success",
        t(
          "تم تحديث وتعميم إعدادات الوحدات والخدمات بنجاح وتسجيل ذلك في سجل التدقيق",
          "Service control hub settings updated and logged"
        )
      );
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError ? err.message : t("تعذر حفظ إعدادات الخدمات", "Failed to save service hub")
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
        {t("جارٍ تحميل لوحة التحكم بالوحدات والخدمات...", "Loading Unified Service Control Hub...")}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <InlineAlert tone="info" title={t("لوحة التحكم الموحدة لمالك المكتب والمدير العام", "Unified Owner & General Manager Service Hub")}>
        {t(
          "تتيح هذه اللوحة تفعيل أو تعطيل الخدمات الذكية والمزايا التشغيلية عبر جميع أقسام النظام من مكان واحد دون المساس بصلاحيات الموظفين أو هيكل الصفحات.",
          "Toggle operational smart features across system modules from one unified administrative hub."
        )}
      </InlineAlert>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* 1. Interviews */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 font-bold text-sm text-[#17243A] pb-2 border-b border-slate-100">
            <Video className="w-4 h-4 text-[#167D83]" />
            <span>{t("المقابلات وتنسيق واتساب", "Interviews & WhatsApp Coordination")}</span>
          </div>
          {[
            { key: "conflictDetectorEnabled" as const, ar: "كاشف تعارض مواعيد المقابلات", en: "Interview Conflict Detector" },
            { key: "batchSchedulingEnabled" as const, ar: "الجدولة المتتالية الدفعية (Batch Slots)", en: "Batch Slot Scheduling" },
            { key: "quickRescheduleEnabled" as const, ar: "إعادة الجدولة السريعة بضغطة زر", en: "Quick Reschedule Action" },
            { key: "liveCompanionEnabled" as const, ar: "مرافق المقابلة المباشرة والمؤقت", en: "Live Interview Companion" },
            { key: "noShowRetryEnabled" as const, ar: "إدارة محاولات عدم الرد (No-Show Retry)", en: "No-Show Retry Workflow" },
            { key: "directAtomicBookingEnabled" as const, ar: "الحجز الذري المباشر للمخولين بعد القبول", en: "Direct Atomic Booking After Acceptance" },
            { key: "smartRemindersEnabled" as const, ar: "تذكيرات المقابلات الذكية (30 دقيقة / 24 ساعة)", en: "Smart Pre/Post Interview Reminders" },
          ].map((item) => (
            <label key={item.key} className="flex items-center justify-between gap-3 py-1 cursor-pointer text-xs">
              <span className="font-semibold text-[#17243A]">{t(item.ar, item.en)}</span>
              <input
                type="checkbox"
                checked={config.interviewFeatures[item.key]}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    interviewFeatures: { ...prev.interviewFeatures, [item.key]: e.target.checked },
                  }))
                }
              />
            </label>
          ))}
        </section>

        {/* 2. External Procedures */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 font-bold text-sm text-[#17243A] pb-2 border-b border-slate-100">
            <PlaneTakeoff className="w-4 h-4 text-[#167D83]" />
            <span>{t("الإجراءات الخارجية وبوابة التسليم", "External Procedures & Handover")}</span>
          </div>
          {[
            { key: "slaRadarEnabled" as const, ar: "رادار مراقبة مدد الإجراءات ومؤشر SLA", en: "Stage SLA Monitoring Radar" },
            { key: "smartPingEscalationEnabled" as const, ar: "التصعيد التلقائي عند عدم رد المندوب (24 ساعة)", en: "24h Unresponsive Delegate Escalation" },
            { key: "stageProofAttachmentsEnabled" as const, ar: "مرفقات وإثباتات المراحل الرسمية", en: "Stage Proof Attachments" },
            { key: "clientRescueFlowEnabled" as const, ar: "مسار إنقاذ العميل والبدائل الفورية", en: "Client Rescue & Replacement Flow" },
            { key: "delegateScorecardEnabled" as const, ar: "بطاقة أداء وتقييم المندوبين", en: "Delegate Performance Scorecard" },
            { key: "smartDelayAlertsEnabled" as const, ar: "التنبيهات الذكية لتأخر المراحل", en: "Smart Stage Delay Alerts" },
          ].map((item) => (
            <label key={item.key} className="flex items-center justify-between gap-3 py-1 cursor-pointer text-xs">
              <span className="font-semibold text-[#17243A]">{t(item.ar, item.en)}</span>
              <input
                type="checkbox"
                checked={config.externalProcedureFeatures[item.key]}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    externalProcedureFeatures: {
                      ...prev.externalProcedureFeatures,
                      [item.key]: e.target.checked,
                    },
                  }))
                }
              />
            </label>
          ))}
        </section>

        {/* 3. Finance */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 font-bold text-sm text-[#17243A] pb-2 border-b border-slate-100">
            <Wallet className="w-4 h-4 text-[#167D83]" />
            <span>{t("الحسابات التشغيلية والفوترة", "Operational Accounts & Invoicing")}</span>
          </div>
          {[
            { key: "vatCalculatorEnabled" as const, ar: "حاسبة ضريبة القيمة المضافة (15% VAT)", en: "15% VAT & Exempt Fee Calculator" },
            { key: "quoteToInvoiceEnabled" as const, ar: "التحويل المباشر من عرض السعر إلى فاتورة", en: "Quote-to-Invoice One-Click Conversion" },
            { key: "whatsappFinanceRemindersEnabled" as const, ar: "تذكيرات وإشعارات واتساب المالية", en: "WhatsApp Financial Reminders" },
            { key: "requestProfitabilityEnabled" as const, ar: "تحليل ربحية كل طلب استقدام", en: "Per-Request Profitability Breakdown" },
            { key: "receiptAttachmentsEnabled" as const, ar: "إرفاق إيصالات التحويل وإثباتات الفواتير", en: "Receipt & Invoice Proof Attachments" },
            { key: "audioNotificationsEnabled" as const, ar: "النغمة الصوتية التفاعلية للتنبيهات المالية", en: "Interactive Audio Alerts for Payments" },
          ].map((item) => (
            <label key={item.key} className="flex items-center justify-between gap-3 py-1 cursor-pointer text-xs">
              <span className="font-semibold text-[#17243A]">{t(item.ar, item.en)}</span>
              <input
                type="checkbox"
                checked={config.financeFeatures[item.key]}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    financeFeatures: { ...prev.financeFeatures, [item.key]: e.target.checked },
                  }))
                }
              />
            </label>
          ))}
        </section>

        {/* 4. Reports & Assistant Bot */}
        <div className="space-y-5">
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2 font-bold text-sm text-[#17243A] pb-2 border-b border-slate-100">
              <BarChart3 className="w-4 h-4 text-[#167D83]" />
              <span>{t("التقارير ومركز الطباعة الشامل", "Reports & Universal Print Center")}</span>
            </div>
            {[
              { key: "visualChartsEnabled" as const, ar: "الرسوم البيانية التفاعلية للتقارير", en: "Analytical Visual Charts" },
              { key: "universalPrintHubEnabled" as const, ar: "مركز الطباعة الشامل للمستندات", en: "Universal Document Print Center" },
              { key: "analyticalContentEditEnabled" as const, ar: "تحرير وتخصيص محتوى التقارير التحليلية", en: "Analytical Content Customization" },
              { key: "officialStampDefaultOn" as const, ar: "إظهار الختم الرسمي افتراضياً عند الطباعة", en: "Show Official Stamp by Default" },
            ].map((item) => (
              <label key={item.key} className="flex items-center justify-between gap-3 py-1 cursor-pointer text-xs">
                <span className="font-semibold text-[#17243A]">{t(item.ar, item.en)}</span>
                <input
                  type="checkbox"
                  checked={config.reportFeatures[item.key]}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      reportFeatures: { ...prev.reportFeatures, [item.key]: e.target.checked },
                    }))
                  }
                />
              </label>
            ))}
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2 font-bold text-sm text-[#17243A] pb-2 border-b border-slate-100">
              <Bot className="w-4 h-4 text-[#167D83]" />
              <span>{t("مساعد وسيط الذكي العائم", "Floating Smart Assistant Bot")}</span>
            </div>
            <label className="flex items-center justify-between gap-3 py-1 cursor-pointer text-xs">
              <div>
                <div className="font-semibold text-[#17243A]">
                  {t("إظهار المساعد الذكي العائم عبر النظام", "Show Floating Assistant Bot Across Workspace")}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {t(
                    "إخفاء أو إظهار الأيقونة العائمة على مستوى المكتب (يبقى الوصول من الشريط العلوي متاحاً).",
                    "Toggle floating bot icon visibility office-wide (top bar button remains accessible)."
                  )}
                </div>
              </div>
              <input
                type="checkbox"
                checked={config.assistantBotVisible}
                onChange={(e) => setConfig((prev) => ({ ...prev, assistantBotVisible: e.target.checked }))}
              />
            </label>
          </section>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3 bg-white border border-slate-200 rounded-xl p-4">
        <button type="button" onClick={() => void loadHub()} className={BTN_SECONDARY} disabled={saving}>
          <RefreshCw className="w-4 h-4" />
          <span>{t("تحديث القيم", "Reload")}</span>
        </button>
        <button type="button" onClick={() => void handleSave()} className={BTN_TEAL} disabled={saving}>
          <Save className="w-4 h-4" />
          <span>{saving ? t("جارٍ الحفظ...", "Saving...") : t("حفظ إعدادات الخدمات الموحدة", "Save Service Control Settings")}</span>
        </button>
      </div>
    </div>
  );
}
