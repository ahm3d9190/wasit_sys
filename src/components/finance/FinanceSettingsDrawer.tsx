import React, { useEffect, useState } from "react";
import { RotateCcw, Save, Settings2, ShieldCheck, X } from "lucide-react";
import { useI18n } from "../../i18n";
import { sanitizeLatinNumberInput, toLatinDigits } from "../../shared/latinDigits";
import {
  DEFAULT_FINANCE_FEATURES,
  DEFAULT_FINANCE_SETTINGS,
  DEFAULT_FINANCE_TEMPLATES,
  type FinanceFeatureFlags,
  type FinanceSettings,
} from "../../shared/types";

interface FinanceSettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  settings: FinanceSettings;
  onSave: (next: FinanceSettings) => Promise<void>;
}

const FEATURE_META: Array<{
  key: keyof FinanceFeatureFlags;
  ar: string;
  en: string;
  descAr: string;
  descEn: string;
}> = [
  {
    key: "vatCalculatorEnabled",
    ar: "حاسبة ضريبة القيمة المضافة 15%",
    en: "VAT 15% Calculator",
    descAr: "عرض تفصيل المبلغ الأساسي والرسوم الحكومية المعفاة وضريبة القيمة المضافة 15% في العروض والفواتير.",
    descEn: "Show base amount, VAT-exempt government fees, and 15% VAT breakdown in quotes & invoices.",
  },
  {
    key: "quoteToInvoiceEnabled",
    ar: "تحويل عرض السعر إلى فاتورة",
    en: "Quote-to-Invoice Conversion",
    descAr: "السماح بتحويل عروض الأسعار المعتمدة أو المرسلة إلى فاتورة رسمية بضغطة واحدة دون تكرار الإدخال.",
    descEn: "Allow one-click conversion from sent/draft quotes into linked invoices without re-entry.",
  },
  {
    key: "whatsappFinanceRemindersEnabled",
    ar: "مراسلات وتذكيرات واتساب المالية",
    en: "WhatsApp Finance Reminders",
    descAr: "تفعيل أزرار إرسال عروض الأسعار وتذكير المستحقات وإرسال سندات القبض عبر واتساب وفق موافقة العميل.",
    descEn: "Enable WhatsApp quote sharing, overdue payment reminders, and receipt delivery actions.",
  },
  {
    key: "requestProfitabilityEnabled",
    ar: "ربحية الطلبات ومستحقات المندوبين",
    en: "Request Profitability & Delegate Dues",
    descAr: "إظهار تبويب تحليل صافي الهامش التشغيلي لكل طلب استقدام ومتابعة عمولات المندوبين عند الوصول والتسليم.",
    descEn: "Show per-request revenue vs. direct expense profitability and delegate commission dues.",
  },
  {
    key: "receiptAttachmentsEnabled",
    ar: "مرفقات إثباتات التحويل والفواتير",
    en: "Transfer Receipt & Invoice Attachments",
    descAr: "السماح برفع ومعاينة واستبدال إيصالات التحويل البنكي وفواتير الموردين على الدفعات والمصروفات.",
    descEn: "Allow uploading, previewing, and replacing bank transfer receipts and supplier bills.",
  },
  {
    key: "audioNotificationsEnabled",
    ar: "الإشعارات المالية الذكية بالصوت",
    en: "Audio-Enabled Smart Alerts",
    descAr: "تشغيل تنبيه صوتي فوري عند وصول دفعة جديدة أو إصدار قيد عكسي أو ظهور فاتورة مستحقة.",
    descEn: "Play a browser-safe synthesized chime on new payments, reversals, or overdue invoice alerts.",
  },
];

export function FinanceSettingsDrawer({
  open,
  onClose,
  settings,
  onSave,
}: FinanceSettingsDrawerProps) {
  const { t, isRtl } = useI18n();
  const [draft, setDraft] = useState<FinanceSettings>(settings);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft({
        ...DEFAULT_FINANCE_SETTINGS,
        ...settings,
        features: { ...DEFAULT_FINANCE_FEATURES, ...settings.features },
        templates: { ...DEFAULT_FINANCE_TEMPLATES, ...settings.templates },
      });
    }
  }, [open, settings]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(draft);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#17243A]/45 backdrop-blur-[1px]">
      <div
        className="relative flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl border-s border-[#D8E1EB]"
        dir={isRtl ? "rtl" : "ltr"}
      >
        {/* Header */}
        <div className="relative flex items-center gap-3 border-b border-[#E2E8F0] px-5 py-4 pe-14 bg-[#F8FAFC] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#17243A] text-[#D69A36]">
              <Settings2 className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-[#17243A] truncate">
                {t("إعدادات الحسابات والقوالب المالية", "Operational Accounts Controls & Templates")}
              </h3>
              <p className="text-xs text-[#64748B]">
                {t(
                  "لوحة تحكم حصرية لمالك المكتب ومدير المكتب — تُحفظ التغييرات في سجل التدقيق",
                  "Exclusive to Office Owner & Manager — every change is recorded in the Audit Log"
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3 end-3 rounded-lg p-1.5 text-[#64748B] hover:bg-[#E2E8F0]/60 hover:text-[#17243A] cursor-pointer"
            aria-label={t("إغلاق", "Close")}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
          {/* Governance Reminder */}
          <div className="flex items-start gap-2.5 rounded-lg border border-[#0F766E]/25 bg-[#F0FDFA] p-3 text-xs text-[#115E59]">
            <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-[#0F766E]" />
            <div>
              {t(
                "قواعد النزاهة المحاسبية مقفلة على مستوى الخادم: يمنع حذف أو تعديل مبالغ القيود المرحلة، وتقتصر القيود العكسية والاسترداد على مالك المكتب ومدير المكتب فقط.",
                "Core ledger integrity is server-locked: posted financial records cannot be deleted or mutated; reversals are strictly Owner/Manager only."
              )}
            </div>
          </div>

          {/* 6 Feature Toggles */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-bold uppercase tracking-wide text-[#475569]">
              {t("التحكم بميزات قسم الحسابات التشغيلية (6 ميزات مستقلة)", "Feature Controls (6 Independent Toggles)")}
            </h4>
            <div className="divide-y divide-[#EEF2F6] rounded-xl border border-[#E2E8F0] bg-white">
              {FEATURE_META.map((item) => {
                const enabled = Boolean(draft.features[item.key]);
                return (
                  <label
                    key={item.key}
                    className="flex items-start justify-between gap-4 p-3.5 cursor-pointer hover:bg-[#F8FAFC]"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#17243A]">
                        {t(item.ar, item.en)}
                      </div>
                      <div className="text-xs text-[#64748B] mt-0.5 leading-relaxed">
                        {t(item.descAr, item.descEn)}
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          features: { ...prev.features, [item.key]: !enabled },
                        }))
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors mt-0.5 ${
                        enabled ? "bg-[#0F766E]" : "bg-[#CBD5E1]"
                      }`}
                    >
                      <span
                        className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow transition-transform ${
                          enabled
                            ? isRtl
                              ? "-translate-x-5.5"
                              : "translate-x-5.5"
                            : isRtl
                            ? "-translate-x-1"
                            : "translate-x-1"
                        }`}
                      />
                    </button>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Defaults & Official Office Tax / IBAN */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wide text-[#475569]">
              {t("الإعدادات الضريبية والافتراضية للمكتب", "Tax, IBAN & Default Durations")}
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  {t("نسبة الضريبة الافتراضية (%)", "Default VAT Rate (%)")}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  lang="en"
                  dir="ltr"
                  value={toLatinDigits(draft.defaultVatRate)}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, defaultVatRate: Number(sanitizeLatinNumberInput(e.target.value, true)) || 0 }))
                  }
                  className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm tabular-nums focus:border-[#0F766E] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  {t("استحقاق الفاتورة (أيام)", "Invoice Due (Days)")}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  lang="en"
                  dir="ltr"
                  value={toLatinDigits(draft.defaultInvoiceDueDays)}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      defaultInvoiceDueDays: Math.max(1, Math.min(90, Number(sanitizeLatinNumberInput(e.target.value, false)) || 7)),
                    }))
                  }
                  className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm tabular-nums focus:border-[#0F766E] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  {t("صلاحية عرض السعر (أيام)", "Quote Validity (Days)")}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  lang="en"
                  dir="ltr"
                  value={toLatinDigits(draft.defaultQuoteValidityDays)}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      defaultQuoteValidityDays: Math.max(1, Math.min(90, Number(sanitizeLatinNumberInput(e.target.value, false)) || 14)),
                    }))
                  }
                  className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm tabular-nums focus:border-[#0F766E] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  {t("الرقم الضريبي للمكتب (VAT Reg No)", "Office Tax Registration No")}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  placeholder="310XXXXXXXXXXX3"
                  value={draft.officeTaxNumber || ""}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, officeTaxNumber: e.target.value.trim() || null }))
                  }
                  className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm tabular-nums focus:border-[#0F766E] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  {t("رقم الآيبان الرسمي للمكتب (IBAN)", "Official Office IBAN")}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  placeholder="SA00 0000 0000 0000 0000 0000"
                  value={draft.officeIban || ""}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, officeIban: e.target.value.trim() || null }))
                  }
                  className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm tabular-nums focus:border-[#0F766E] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Editable WhatsApp Finance Templates */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wide text-[#475569]">
                {t("قوالب رسائل واتساب المالية المخصصة", "Custom WhatsApp Financial Templates")}
              </h4>
              <button
                type="button"
                onClick={() =>
                  setDraft((p) => ({ ...p, templates: { ...DEFAULT_FINANCE_TEMPLATES } }))
                }
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {t("استعادة الافتراضي", "Reset Defaults")}
              </button>
            </div>
            <p className="text-[11px] text-[#64748B]" dir="ltr">
              Variables: {"{customerName}"} {"{requestCode}"} {"{code}"} {"{amountSar}"} {"{remainingSar}"} {"{dueDate}"} {"{validUntil}"} {"{ibanLine}"} {"{officeName}"}
            </p>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                {t("قالب إرسال عرض السعر (QUOTE_SHARE)", "Quote Share Template")}
              </label>
              <textarea
                rows={3}
                value={draft.templates.QUOTE_SHARE}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    templates: { ...p.templates, QUOTE_SHARE: e.target.value },
                  }))
                }
                className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-xs leading-relaxed focus:border-[#0F766E] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                {t("قالب تذكير المستحقات والفواتير (PAYMENT_REMINDER)", "Payment Reminder Template")}
              </label>
              <textarea
                rows={3}
                value={draft.templates.PAYMENT_REMINDER}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    templates: { ...p.templates, PAYMENT_REMINDER: e.target.value },
                  }))
                }
                className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-xs leading-relaxed focus:border-[#0F766E] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                {t("قالب تسليم سند القبض (RECEIPT_DELIVERY)", "Receipt Delivery Template")}
              </label>
              <textarea
                rows={3}
                value={draft.templates.RECEIPT_DELIVERY}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    templates: { ...p.templates, RECEIPT_DELIVERY: e.target.value },
                  }))
                }
                className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-xs leading-relaxed focus:border-[#0F766E] focus:outline-none"
              />
            </div>
          </div>

          {/* Sticky Footer */}
          <div className="flex items-center justify-end gap-2 border-t border-[#E2E8F0] pt-4 pb-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#CBD5E1] px-4 py-2 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC] whitespace-nowrap shrink-0"
            >
              {t("إلغاء", "Cancel")}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 active:bg-teal-900 px-4 py-2 text-xs font-bold text-white shadow-sm transition-all duration-150 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? t("جاري الحفظ...", "Saving...") : t("حفظ الإعدادات والقوالب", "Save Controls & Templates")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
