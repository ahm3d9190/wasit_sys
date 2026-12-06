import React, { useState } from "react";
import { Download, Megaphone, Sliders, Trash2 } from "lucide-react";
import { devApiRequest, DevApiError } from "../core/security/authHelpers";
import type { VendorBroadcast, VendorBroadcastSeverity, VendorFeatureFlags } from "../shared/types";

interface DevVendorControlPanelProps {
  featureFlags: VendorFeatureFlags;
  broadcasts: VendorBroadcast[];
  onUpdated: () => Promise<void>;
  onOpenBackupCenter?: () => void;
  onNotify: (msg: string, tone?: "success" | "error") => void;
}

const FLAG_LABELS: Array<{ key: keyof VendorFeatureFlags; labelAr: string; descAr: string }> = [
  { key: "candidates", labelAr: "وحدة المرشحين والسير الذاتية", descAr: "عرض وإدارة ملفات المرشحين والاعتماد" },
  { key: "customers", labelAr: "وحدة العملاء", descAr: "إدارة سجلات العملاء والتواصل" },
  { key: "requests", labelAr: "وحدة طلبات الاستقدام", descAr: "إنشاء ومتابعة طلبات الاستقدام" },
  { key: "matching", labelAr: "المطابقة والعروض والحجوزات", descAr: "محرك المطابقة الذكي والحجز الذري" },
  { key: "interviews", labelAr: "المقابلات وتنسيق واتساب", descAr: "جدولة المقابلات ورفيق المقابلة المباشر" },
  { key: "procedures", labelAr: "الإجراءات الخارجية وبوابة التسليم", descAr: "تتبع المراحل الست والتسليم الرسمي" },
  { key: "finance", labelAr: "الحسابات التشغيلية (ريال سعودي)", descAr: "عروض الأسعار والفواتير والدفعات والمصروفات" },
  { key: "reports", labelAr: "التقارير التحليلية ومحرر الورق الرسمي", descAr: "التقارير ومركز الطباعة الشامل" },
  { key: "recycleBin", labelAr: "سلة المهملات والاستعادة", descAr: "الاستعادة الذكية وسياسة الاحتفاظ" },
  { key: "support", labelAr: "المساعدة والدعم والدليل التشغيلي", descAr: "تذاكر الدعم والدليل التشغيلي" },
  { key: "aiAssistant", labelAr: "المساعد التشغيلي الذكي العائم", descAr: "زر ومحادثة المساعد العائم المتحرك" },
];

export function DevVendorControlPanel({
  featureFlags,
  broadcasts,
  onUpdated,
  onOpenBackupCenter,
  onNotify,
}: DevVendorControlPanelProps) {
  const [titleAr, setTitleAr] = useState("");
  const [messageAr, setMessageAr] = useState("");
  const [severity, setSeverity] = useState<VendorBroadcastSeverity>("INFO");
  const [expiresInHours, setExpiresInHours] = useState(24);
  const [busy, setBusy] = useState(false);

  const toggleFlag = async (key: keyof VendorFeatureFlags) => {
    setBusy(true);
    try {
      await devApiRequest("/feature-flags", {
        method: "PATCH",
        body: { featureFlags: { [key]: !featureFlags[key] } },
      });
      await onUpdated();
      onNotify("تم تحديث حالة الوحدة في الباقة.", "success");
    } catch (err) {
      onNotify(err instanceof DevApiError ? err.message : "تعذر تحديث الوحدات.", "error");
    } finally {
      setBusy(false);
    }
  };

  const publishBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!titleAr.trim() || !messageAr.trim()) return;
    setBusy(true);
    try {
      await devApiRequest("/broadcasts", {
        method: "POST",
        body: { titleAr: titleAr.trim(), messageAr: messageAr.trim(), severity, expiresInHours },
      });
      setTitleAr("");
      setMessageAr("");
      await onUpdated();
      onNotify("تم نشر التنبيه بنجاح وسيظهر للمكتب كشريط علوي أنيق.", "success");
    } catch (err) {
      onNotify(err instanceof DevApiError ? err.message : "تعذر نشر التنبيه.", "error");
    } finally {
      setBusy(false);
    }
  };

  const toggleBroadcastActive = async (item: VendorBroadcast) => {
    try {
      await devApiRequest(`/broadcasts/${item.id}`, {
        method: "PATCH",
        body: { active: !item.active },
      });
      await onUpdated();
    } catch (err) {
      onNotify(err instanceof DevApiError ? err.message : "تعذر تحديث التنبيه.", "error");
    }
  };

  const deleteBroadcast = async (id: string) => {
    try {
      await devApiRequest(`/broadcasts/${id}`, { method: "DELETE" });
      await onUpdated();
      onNotify("تم حذف التنبيه.", "success");
    } catch (err) {
      onNotify(err instanceof DevApiError ? err.message : "تعذر حذف التنبيه.", "error");
    }
  };

  const handleOpenSecureBackup = () => {
    if (onOpenBackupCenter) {
      onOpenBackupCenter();
      return;
    }
    onNotify("انتقل إلى تبويب «التحكم والتهيئة والنسخ» لتنزيل النسخة الاحتياطية عبر درع الخزنة.", "success");
  };

  return (
    <div className="space-y-6">
      {/* Feature Flags */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#167D83]" />
            <div>
              <h2 className="text-sm font-bold text-[#17243A]">تفعيل وتعطيل الوحدات حسب الباقة (Feature Flags)</h2>
              <p className="text-xs text-slate-500">
                تحكّم بظهور الوحدات الرئيسية للمكتب دون المساس ببياناتها أو بصلاحيات المالك الداخلية.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleOpenSecureBackup}
            className="px-4 py-2 rounded-lg bg-[#17243A] hover:bg-[#1E2F4C] text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>النسخ الاحتياطي والاستعادة (عبر الخزنة)</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {FLAG_LABELS.map((item) => {
            const enabled = featureFlags[item.key];
            return (
              <div
                key={item.key}
                className="p-3.5 rounded-lg border border-slate-200 flex items-center justify-between gap-3"
              >
                <div>
                  <div className="text-xs font-bold text-[#17243A]">{item.labelAr}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{item.descAr}</div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void toggleFlag(item.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer ${
                    enabled
                      ? "bg-[#167D83] text-white hover:bg-[#12686D]"
                      : "bg-slate-200 text-slate-700 hover:bg-slate-300"
                  }`}
                >
                  {enabled ? "مفعّل" : "معطّل"}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Vendor Broadcasts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={publishBroadcast} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-[#D69A36]" />
            <h3 className="text-sm font-bold text-[#17243A]">إرسال إشعار صيانة أو تحديث للمكتب</h3>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">عنوان الإشعار</label>
            <input
              type="text"
              required
              value={titleAr}
              onChange={(e) => setTitleAr(e.target.value)}
              placeholder="مثال: تحديث مجدول للنظام الليلة الساعة 2:00 صباحاً"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">تفاصيل التنبيه</label>
            <textarea
              rows={3}
              required
              value={messageAr}
              onChange={(e) => setMessageAr(e.target.value)}
              placeholder="اكتب الرسالة التي ستظهر في الشريط العلوي داخل نظام المكتب..."
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">مستوى الأهمية</label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as VendorBroadcastSeverity)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white"
              >
                <option value="INFO">تحديث / معلومة</option>
                <option value="WARNING">تنبيه مهم</option>
                <option value="MAINTENANCE">صيانة مجدولة</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">مدة الظهور (ساعة)</label>
              <input
                type="number"
                min={0}
                max={720}
                dir="ltr"
                value={expiresInHours}
                onChange={(e) => setExpiresInHours(Number(e.target.value) || 0)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 tabular-nums"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 rounded-lg bg-[#167D83] hover:bg-[#12686D] text-white text-xs font-semibold cursor-pointer"
          >
            نشر الإشعار داخل نظام المكتب
          </button>
        </form>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#17243A]">الإشعارات المنشورة ({broadcasts.length})</h3>
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-72 overflow-y-auto">
            {broadcasts.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">لا توجد إشعارات منشورة حالياً.</div>
            ) : (
              broadcasts.map((b) => (
                <div key={b.id} className="p-3.5 flex items-start justify-between gap-3 text-xs">
                  <div>
                    <div className="font-bold text-[#17243A]">{b.titleAr}</div>
                    <p className="text-slate-600 mt-0.5">{b.messageAr}</p>
                    <div className="text-[11px] text-slate-400 mt-1" dir="ltr">
                      {b.severity} • {new Date(b.createdAt).toLocaleString("en-GB")}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void toggleBroadcastActive(b)}
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                        b.active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {b.active ? "نشط" : "مخفي"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteBroadcast(b.id)}
                      className="p-1.5 rounded text-rose-600 hover:bg-rose-50 cursor-pointer"
                      title="حذف"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
