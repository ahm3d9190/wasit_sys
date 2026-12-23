import React, { useEffect, useState } from "react";
import { Save, Settings2 } from "lucide-react";
import { apiRequest, ApiError } from "../../lib/api.ts";
import { useI18n } from "../../i18n.tsx";
import type { ReportSettings } from "../../shared/types.ts";
import { BTN_PRIMARY, BTN_SECONDARY, Field, INPUT_CLS, Modal } from "../ui.tsx";

export function ReportSettingsModal({
  open,
  initialSettings,
  onClose,
  onSaved,
  onToast,
}: {
  open: boolean;
  initialSettings: ReportSettings;
  onClose: () => void;
  onSaved: (settings: ReportSettings) => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { t } = useI18n();
  const [form, setForm] = useState<ReportSettings>(initialSettings);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(JSON.parse(JSON.stringify(initialSettings)));
    }
  }, [open, initialSettings]);

  const toggleFeature = (key: keyof ReportSettings["features"]) => {
    setForm((prev) => ({
      ...prev,
      features: {
        ...prev.features,
        [key]: !prev.features[key],
      },
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest<{ settings: ReportSettings }>("/reports/settings", {
        method: "PATCH",
        body: {
          features: form.features,
          defaultLetterheadFooterAr: form.defaultLetterheadFooterAr.trim(),
          defaultLetterheadFooterEn: form.defaultLetterheadFooterEn.trim(),
        },
      });
      onSaved(res.settings);
      onToast("success", t("تم حفظ إعدادات التقارير والطباعة وتطبيقها فوراً", "Report & print settings saved"));
      onClose();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر حفظ الإعدادات", "Failed to save settings"));
    } finally {
      setSaving(false);
    }
  };

  const featureItems: Array<{
    key: keyof ReportSettings["features"];
    labelAr: string;
    labelEn: string;
    descAr: string;
    descEn: string;
  }> = [
    {
      key: "visualChartsEnabled",
      labelAr: "تفعيل الرسوم البيانية التفاعلية",
      labelEn: "Enable Interactive Visual Charts",
      descAr: "عرض قمع مراحل الاستقدام، رسوم التدفقات النقدية، وتوزيعات المناديب والموظفين.",
      descEn: "Displays cashflow bar chart, recruitment pipeline funnel, donuts & SLA charts.",
    },
    {
      key: "universalPrintHubEnabled",
      labelAr: "تفعيل مركز الطباعة الشامل للمستندات",
      labelEn: "Enable Universal Print Center",
      descAr: "إتاحة استعراض وطباعة جميع مستندات النظام (فواتير، طلبات، عملاء، إجراءات) مع قيود الصلاحيات.",
      descEn: "Allows searching & printing all operational/financial docs subject to RBAC masking.",
    },
    {
      key: "analyticalContentEditEnabled",
      labelAr: "السماح بتخصيص وتعديل محتوى التقرير التحليلي",
      labelEn: "Allow Customizing Analytical Report Content",
      descAr: "تعديل العنوان والملخص التنفيذي وإظهار/إخفاء الأقسام قبل الطباعة.",
      descEn: "Enables inline title, executive summary & section visibility controls for authorized staff.",
    },
    {
      key: "officialStampDefaultOn",
      labelAr: "تفعيل الختم الرسمي للمكتب افتراضياً عند الطباعة",
      labelEn: "Enable Official Office Stamp by Default",
      descAr: "إظهار الختم الرسمي تلقائياً في التقارير التحليلية ومستندات مركز الطباعة والخطابات الجديدة.",
      descEn: "Includes the office seal on analytical reports, universal print sheets & new letters.",
    },
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("إعدادات التقارير والطباعة (إدارة المكتب)", "Reports & Printing Governance Settings")}
      subtitle={t(
        "تحكم مركزي بمزايا الرسوم البيانية، مركز الطباعة الشامل، والختم والتذييل الرسمي للمكتب (مقصور على المالك والمدير العام).",
        "Central manager controls for charts, Universal Print Hub, stamp defaults, and letterhead footers."
      )}
      maxWidth="max-w-2xl"
    >
      <form onSubmit={handleSave} className="space-y-5">
        <div className="space-y-2.5">
          {featureItems.map((item) => {
            const active = form.features[item.key];
            return (
              <label
                key={item.key}
                className="flex items-start justify-between gap-4 p-3.5 rounded-xl border border-slate-200 hover:bg-slate-50/70 cursor-pointer transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#17243A] flex items-center gap-2">
                    <Settings2 className="w-3.5 h-3.5 text-[#167D83] shrink-0" />
                    <span>{t(item.labelAr, item.labelEn)}</span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1">{t(item.descAr, item.descEn)}</div>
                </div>
                <input
                  type="checkbox"
                  checked={active}
                  onChange={() => toggleFeature(item.key)}
                  className="mt-1 h-4 w-4 accent-[#167D83] shrink-0 cursor-pointer"
                />
              </label>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-3 pt-2 border-t border-slate-200">
          <Field label={t("تذييل الورق الرسمي الافتراضي (بالعربية)", "Default Official Letterhead Footer (Arabic)")} required>
            <input
              type="text"
              required
              minLength={3}
              maxLength={400}
              value={form.defaultLetterheadFooterAr}
              onChange={(e) => setForm((p) => ({ ...p, defaultLetterheadFooterAr: e.target.value }))}
              className={INPUT_CLS}
            />
          </Field>
          <Field label={t("تذييل الورق الرسمي الافتراضي (بالإنجليزية)", "Default Official Letterhead Footer (English)")} required>
            <input
              type="text"
              required
              minLength={3}
              maxLength={400}
              dir="ltr"
              value={form.defaultLetterheadFooterEn}
              onChange={(e) => setForm((p) => ({ ...p, defaultLetterheadFooterEn: e.target.value }))}
              className={INPUT_CLS}
            />
          </Field>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
          <button type="button" onClick={onClose} className={BTN_SECONDARY}>
            {t("إلغاء", "Cancel")}
          </button>
          <button type="submit" disabled={saving} className={BTN_PRIMARY}>
            <Save className="w-4 h-4" />
            <span>{saving ? t("جارٍ الحفظ...", "Saving...") : t("حفظ الإعدادات", "Save Settings")}</span>
          </button>
        </div>
      </form>
    </Modal>
  );
}
