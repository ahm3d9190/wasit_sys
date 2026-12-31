import React, { useState, useEffect } from "react";
import { X, ShieldCheck, Sliders } from "lucide-react";
import type { InterviewFeatureFlags } from "../../shared/types.ts";
import { BTN_PRIMARY, BTN_SECONDARY, InlineAlert } from "../ui.tsx";
import { useI18n } from "../../i18n.tsx";

interface ManagerFeaturesDrawerProps {
  open: boolean;
  onClose: () => void;
  features: InterviewFeatureFlags;
  onSave: (next: InterviewFeatureFlags) => Promise<void>;
}

const FEATURE_ITEMS: Array<{
  key: keyof InterviewFeatureFlags;
  titleAr: string;
  titleEn: string;
  descAr: string;
  descEn: string;
}> = [
  {
    key: "conflictDetectorEnabled",
    titleAr: "كشف تعارض المواعيد التلقائي (±30 دقيقة)",
    titleEn: "Automatic Schedule Conflict Detector (±30m)",
    descAr: "فحص التداخل لنفس العميل أو المرشحة أو المندوب الخارجي واقتراح أقرب موعد متاح تلقائياً.",
    descEn: "Checks overlapping slots for the same client, candidate, or delegate and suggests the nearest open time.",
  },
  {
    key: "batchSchedulingEnabled",
    titleAr: "الجدولة المتتالية لعدة مرشحات",
    titleEn: "Sequential Batch Interview Scheduling",
    descAr: "تمكين جدولة 2 إلى 3 مرشحات لنفس العميل بفاصل 15 أو 20 دقيقة وإصدار رسالة جدول موحدة.",
    descEn: "Schedule 2–3 open offers for the same client 15 or 20 minutes apart with a single combined WhatsApp notice.",
  },
  {
    key: "quickRescheduleEnabled",
    titleAr: "إعادة الجدولة السريعة بضغطة زر",
    titleEn: "1-Click Quick Reschedule Shortcuts",
    descAr: "إظهار اختصارات (+1 ساعة / غداً نفس الموعد / تأجيل بانتظار رد العميل) على بطاقات المقابلات.",
    descEn: "Shows (+1 Hour / Tomorrow Same Time / Postpone Awaiting Client) shortcuts directly on cards.",
  },
  {
    key: "liveCompanionEnabled",
    titleAr: "بطاقة المرافقة السريعة أثناء المقابلة",
    titleEn: "Live Interview Companion Drawer",
    descAr: "عرض ملف المرشحة المنظم (Markdown) وحالة الفيديو والمهارات بجانب أزرار المكالمة والنتيجة.",
    descEn: "Opens side drawer with candidate intro video status, skills, internal score, and safe Markdown CV.",
  },
  {
    key: "noShowRetryEnabled",
    titleAr: "نظام المحاولات عند عدم الرد (No-Show)",
    titleEn: "No-Show Retry Counter & 2h Follow-Up",
    descAr: "تفعيل خيار (لم يتم الرد — إعادة محاولة) مع عدّاد المحاولات وتذكير متابعة بعد ساعتين دون إلغاء العرض.",
    descEn: "Enables No-Show retry tracking with attempt counter and automatic 2-hour follow-up without cancelling the offer.",
  },
  {
    key: "directAtomicBookingEnabled",
    titleAr: "اعتماد الحجز الذري المباشر من المقابلة",
    titleEn: "Direct 1-Click Atomic Booking from Outcome",
    descAr: "السماح لأصحاب صلاحية إدارة الطلبات باعتماد الحجز الذري مباشرة عند تسجيل (مقبول بعد المقابلة).",
    descEn: "Allows authorized Request Managers to execute official atomic reservation directly upon Accepted outcome.",
  },
  {
    key: "smartRemindersEnabled",
    titleAr: "التذكيرات والإشعارات الذكية للمقابلات",
    titleEn: "Smart Interview Alerts & Reminders",
    descAr: "تنبيهات تلقائية قبل المقابلة بـ 30 دقيقة، وللمقابلات المتأخرة، ومتابعة قرار العميل بعد 24 ساعة.",
    descEn: "Automatic notifications for 30-min pre-interview alerts, overdue outcomes, and 24-hour decision follow-ups.",
  },
];

export function ManagerFeaturesDrawer({
  open,
  onClose,
  features,
  onSave,
}: ManagerFeaturesDrawerProps) {
  const { lang } = useI18n();
  const isAr = lang === "ar";
  const [draft, setDraft] = useState<InterviewFeatureFlags>(features);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDraft(features);
      setError(null);
    }
  }, [open, features]);

  if (!open) return null;

  const changedCount = (Object.keys(draft) as Array<keyof InterviewFeatureFlags>).filter(
    (k) => draft[k] !== features[k]
  ).length;

  const handleToggle = (key: keyof InterviewFeatureFlags) => {
    setDraft((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave(draft);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? "تعذر حفظ الإعدادات" : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#17243A]/40">
      <div className="flex h-full w-full max-w-lg flex-col bg-white border-s border-slate-200 shadow-2xl">
        {/* Header */}
        <div className="relative flex items-center border-b border-slate-200 px-5 py-4 pe-14 bg-[#17243A] text-white shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <Sliders className="h-5 w-5 text-[#D69A36] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-base font-bold leading-snug truncate">
                {isAr ? "إعدادات الميزات والخدمات — قسم المقابلات" : "Interview Features & Service Controls"}
              </h3>
              <p className="text-xs text-slate-300">
                {isAr
                  ? "تحكم فوري لمدير المكتب ومالك المكتب — جميع التغييرات توثّق في سجل التدقيق"
                  : "Owner & Office Manager controls — every toggle is recorded in the Audit Log"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3 end-3 rounded-md p-1.5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
            aria-label={isAr ? "إغلاق" : "Close"}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {error && <InlineAlert tone="danger">{error}</InlineAlert>}

          <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#167D83] mt-0.5" />
            <span>
              {isAr
                ? "عند تعطيل أي خدمة، يتم إخفاؤها من الواجهة وإيقاف نقاط النهاية المرتبطة بها في الخادم فوراً."
                : "Disabling a feature cleanly hides it in the UI and enforces server-side rejection on its endpoints."}
            </span>
          </div>

          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {FEATURE_ITEMS.map((item) => {
              const enabled = draft[item.key];
              return (
                <div key={item.key} className="flex items-start justify-between gap-4 px-4 py-3.5">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#17243A]">
                      {isAr ? item.titleAr : item.titleEn}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 leading-relaxed">
                      {isAr ? item.descAr : item.descEn}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    onClick={() => handleToggle(item.key)}
                    className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                      enabled ? "bg-[#167D83]" : "bg-slate-300"
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                        enabled
                          ? isAr
                            ? "-translate-x-6"
                            : "translate-x-6"
                          : isAr
                            ? "-translate-x-1"
                            : "translate-x-1"
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <span className="text-xs text-slate-500">
            {changedCount > 0
              ? isAr
                ? `${changedCount} تعديلات غير محفوظة`
                : `${changedCount} unsaved change(s)`
              : isAr
                ? "الإعدادات متزامنة مع الخادم"
                : "Synced with server"}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className={BTN_SECONDARY}>
              {isAr ? "إغلاق" : "Close"}
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving || changedCount === 0}
              className={BTN_PRIMARY}
            >
              {saving
                ? isAr
                  ? "جارٍ الحفظ..."
                  : "Saving..."
                : isAr
                  ? "حفظ وتطبيق الإعدادات"
                  : "Save & Apply"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
