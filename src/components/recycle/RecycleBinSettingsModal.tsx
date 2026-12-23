import React, { useEffect, useState } from "react";
import { Lock, Save, ShieldCheck } from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { useI18n } from "../../i18n.tsx";
import type { RecycleBinRetentionDays, RecycleBinSettings } from "../../shared/types.ts";
import { BTN_PRIMARY, BTN_SECONDARY, InlineAlert, Modal } from "../ui.tsx";

const RETENTION_OPTIONS: Array<{
  days: RecycleBinRetentionDays;
  labelAr: string;
  labelEn: string;
  descAr: string;
  descEn: string;
}> = [
  {
    days: 30,
    labelAr: "30 يوماً",
    labelEn: "30 Days",
    descAr: "تنظيف تلقائي للسجلات الأقدم من 30 يوماً عند استعراض السلة.",
    descEn: "Auto-purge records older than 30 days.",
  },
  {
    days: 60,
    labelAr: "60 يوماً",
    labelEn: "60 Days",
    descAr: "فترة احتفاظ متوسطة مناسبة للمراجعة الشهرية المتأخرة.",
    descEn: "Medium retention window for extended monthly audits.",
  },
  {
    days: 90,
    labelAr: "90 يوماً (موصى به)",
    labelEn: "90 Days (Recommended)",
    descAr: "احتفاظ ربع سنوي متوازن لحماية السجلات من الحذف العرضي.",
    descEn: "Quarterly retention window protecting against accidental deletions.",
  },
  {
    days: 0,
    labelAr: "احتفاظ دائم (بدون حذف تلقائي)",
    labelEn: "Permanent Retention (No Auto-Purge)",
    descAr: "تبقى جميع السجلات في السلة حتى يتم حذفها نهائياً يدوياً من المالك أو المدير العام.",
    descEn: "Records stay indefinitely until manually purged by Owner or General Manager.",
  },
];

export function RecycleBinSettingsModal({
  open,
  onClose,
  initialSettings,
  onSaved,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  initialSettings: RecycleBinSettings;
  onSaved: (nextSettings: RecycleBinSettings, autoPurgedCount: number) => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { t } = useI18n();
  const [retentionDays, setRetentionDays] = useState<RecycleBinRetentionDays>(
    initialSettings.retentionDays
  );
  const [requirePasswordForPurge, setRequirePasswordForPurge] = useState<boolean>(
    initialSettings.requirePasswordForPurge
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setRetentionDays(initialSettings.retentionDays);
      setRequirePasswordForPurge(initialSettings.requirePasswordForPurge);
    }
  }, [open, initialSettings.retentionDays, initialSettings.requirePasswordForPurge]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest<{ settings: RecycleBinSettings; autoPurgedCount: number }>(
        "/recycle-bin/settings",
        {
          method: "PATCH",
          body: { retentionDays, requirePasswordForPurge },
          skipOfflineQueue: true,
        }
      );
      onSaved(res.settings, res.autoPurgedCount || 0);
      onClose();
    } catch (err) {
      onToast(
        "error",
        err instanceof Error
          ? err.message
          : t("تعذر حفظ إعدادات سلة المهملات", "Failed to save Recycle Bin settings")
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("إعدادات سلة المهملات والاحتفاظ التلقائي", "Recycle Bin Retention & Security Policy")}
      subtitle={t(
        "حوكمة مدة الاحتفاظ بالسجلات المحذوفة واشتراط التحقق بكلمة المرور قبل الإتلاف النهائي.",
        "Configure auto-retention windows and password verification for permanent purge actions."
      )}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSave} className="space-y-5">
        <div className="space-y-2.5">
          <label className="block text-xs font-bold text-[#17243A]">
            {t("مدة الاحتفاظ التلقائي بالسجلات المحذوفة", "Automatic Retention Period")}
          </label>
          <div className="grid grid-cols-1 gap-2">
            {RETENTION_OPTIONS.map((opt) => {
              const selected = retentionDays === opt.days;
              return (
                <button
                  key={opt.days}
                  type="button"
                  onClick={() => setRetentionDays(opt.days)}
                  className={`text-start p-3 rounded-xl border transition-colors cursor-pointer ${
                    selected
                      ? "border-[#167D83] bg-[#F0F8F8]"
                      : "border-slate-200 bg-white hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[#17243A]">
                      {t(opt.labelAr, opt.labelEn)}
                    </span>
                    <span
                      className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                        selected ? "border-[#167D83]" : "border-slate-300"
                      }`}
                    >
                      {selected && <span className="w-2 h-2 rounded-full bg-[#167D83]" />}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">{t(opt.descAr, opt.descEn)}</p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={requirePasswordForPurge}
              onChange={(e) => setRequirePasswordForPurge(e.target.checked)}
              className="mt-1 w-4 h-4 accent-[#167D83] rounded cursor-pointer"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-sm font-bold text-[#17243A]">
                <Lock className="w-3.5 h-3.5 text-[#167D83]" />
                <span>
                  {t(
                    "تأكيد كلمة المرور للحذف النهائي وإفراغ السلة",
                    "Require Password Confirmation for Permanent Purge"
                  )}
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                {t(
                  "عند التفعيل، يُطلب من مالك المكتب أو المدير العام إدخال كلمة المرور الحالية قبل حذف أي سجل نهائياً أو تنفيذ حذف جماعي أو إفراغ السلة.",
                  "When enabled, Owner or General Manager must enter their current password before permanently purging any record, bulk deleting, or emptying the bin."
                )}
              </p>
            </div>
          </label>
        </div>

        {retentionDays !== initialSettings.retentionDays && retentionDays > 0 && (
          <InlineAlert tone="warn">
            {t(
              `ملاحظة: عند تقليص مدة الاحتفاظ إلى ${retentionDays} يوماً، سيتم تنظيف أي سجلات قديمة تجاوزت هذه المدة فور الحفظ وتسجيل ذلك في سجل التدقيق.`,
              `Note: Saving a ${retentionDays}-day retention window will immediately auto-purge any expired records older than ${retentionDays} days and log it in the Audit Log.`
            )}
          </InlineAlert>
        )}

        <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-200">
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 text-[#167D83]" />
            {t("يُوثَّق كل تغيير في سجل التدقيق", "Every policy change is audit-logged")}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} disabled={saving} className={BTN_SECONDARY}>
              {t("إلغاء", "Cancel")}
            </button>
            <button type="submit" disabled={saving} className={BTN_PRIMARY}>
              <Save className="w-4 h-4" />
              <span>{saving ? t("جارٍ الحفظ...", "Saving...") : t("حفظ السياسة", "Save Policy")}</span>
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
