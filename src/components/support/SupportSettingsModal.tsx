import React, { useEffect, useState } from "react";
import { Settings2 } from "lucide-react";
import { apiRequest, ApiError } from "../../lib/api.ts";
import { useI18n } from "../../i18n.tsx";
import { BTN_SECONDARY, BTN_TEAL, Modal } from "../ui.tsx";
import type { SupportSettings } from "../../shared/types.ts";
import type { SupportCapabilitiesDto } from "./SupportTicketThreadDrawer.tsx";

export function SupportSettingsModal({
  open,
  settings,
  onClose,
  onSaved,
  onToast,
}: {
  open: boolean;
  settings: SupportSettings;
  onClose: () => void;
  onSaved: (nextSettings: SupportSettings, nextCapabilities?: SupportCapabilitiesDto) => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<SupportSettings>(settings);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(settings);
  }, [settings, open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest<{
        settings: SupportSettings;
        capabilities: SupportCapabilitiesDto;
      }>("/support/settings", {
        method: "PATCH",
        body: {
          urgentAudioAlertsEnabled: draft.urgentAudioAlertsEnabled,
          allowStaffReopenClosed: draft.allowStaffReopenClosed,
          allowSupervisorsEditGuide: draft.allowSupervisorsEditGuide,
        },
      });
      onSaved(res.settings, res.capabilities);
      onClose();
      onToast("success", t("تم حفظ إعدادات الدعم الفني والدليل", "Support settings saved"));
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر حفظ الإعدادات", "Failed to save settings"));
    } finally {
      setSaving(false);
    }
  };

  const toggleRows: Array<{
    key: "urgentAudioAlertsEnabled" | "allowStaffReopenClosed" | "allowSupervisorsEditGuide";
    titleAr: string;
    titleEn: string;
    descAr: string;
    descEn: string;
  }> = [
    {
      key: "urgentAudioAlertsEnabled",
      titleAr: "تنبيهات صوتية فورية للتذاكر العاجلة",
      titleEn: "Real-Time Audio Alerts for Urgent Tickets",
      descAr: "تشغيل نغمة تنبيه صوتية داخل المركز عند فتح تذكرة عاجلة أو تصعيدها (مع احترام زر كتم الصوت).",
      descEn: "Play a synthesized audio chime when an urgent ticket arrives or is escalated (respects mute).",
    },
    {
      key: "allowStaffReopenClosed",
      titleAr: "السماح للموظفين بإعادة فتح التذاكر المغلقة",
      titleEn: "Allow Staff to Reopen Closed Tickets",
      descAr: "تمكين الموظف صاحب التذكرة أو الموظفين المصرح لهم بالرد من إعادة فتح تذكرة مغلقة للمتابعة.",
      descEn: "Allow ticket creators and staff with reply permission to reopen resolved tickets.",
    },
    {
      key: "allowSupervisorsEditGuide",
      titleAr: "السماح للمشرفين بتعديل الدليل التشغيلي",
      titleEn: "Allow Supervisors to Edit Operational Guide",
      descAr: "منح المشرف التشغيلي صلاحية إضافة وتعديل وترتيب بنود الدليل التشغيلي السريع.",
      descEn: "Allow Supervisors holding guide permission to add, edit, and reorder SOP entries.",
    },
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("إعدادات الدعم الفني والدليل التشغيلي", "Support & SOP Governance Settings")}
      subtitle={t(
        "تحكم مركزي لمالك المكتب ومدير المكتب في التنبيهات الصوتية وصلاحيات إعادة الفتح وتحرير الدليل.",
        "Central manager controls for urgent audio chimes, ticket reopen rules, and SOP editing rights."
      )}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
          {toggleRows.map((row) => {
            const checked = Boolean(draft[row.key]);
            return (
              <label
                key={row.key}
                className="flex items-start justify-between gap-4 p-4 cursor-pointer hover:bg-slate-50/70"
              >
                <div className="space-y-0.5">
                  <div className="text-sm font-bold text-[#17243A] flex items-center gap-2">
                    <Settings2 className="w-4 h-4 text-[#167D83] shrink-0" />
                    <span>{t(row.titleAr, row.titleEn)}</span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{t(row.descAr, row.descEn)}</p>
                </div>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => setDraft({ ...draft, [row.key]: e.target.checked })}
                  className="mt-1 h-4 w-4 accent-[#167D83] rounded cursor-pointer shrink-0"
                />
              </label>
            );
          })}
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={BTN_SECONDARY}>
            {t("إلغاء", "Cancel")}
          </button>
          <button type="submit" disabled={saving} className={BTN_TEAL}>
            {saving ? t("جارٍ الحفظ...", "Saving...") : t("حفظ الإعدادات", "Save Settings")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
