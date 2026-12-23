import React, { useState } from "react";
import {
  Check,
  Copy,
  KeyRound,
  Lock,
  Power,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { LICENSE_PLAN_LABELS_AR } from "../core/licensing/licenseEngine";
import { devApiRequest, DevApiError } from "../core/security/authHelpers";
import type { EvaluatedLicenseSummary, LicensePlanType, LicenseState } from "../shared/types";

interface DevLicensePanelProps {
  license: LicenseState;
  evaluated: EvaluatedLicenseSummary;
  onUpdated: () => Promise<void>;
  onNotify: (msg: string, tone?: "success" | "error") => void;
}

const PLANS: Array<{ key: LicensePlanType; subtitle: string; daysText: string }> = [
  { key: "TRIAL_30D", subtitle: "افتراضي للمكاتب الجديدة", daysText: "30 يوماً" },
  { key: "MONTHLY", subtitle: "تجديد شهري مرن", daysText: "30 يوماً" },
  { key: "ANNUAL", subtitle: "باقة سنوية متكاملة", daysText: "365 يوماً" },
  { key: "LIFETIME", subtitle: "ترخيص دائم غير محدود", daysText: "مدى الحياة" },
];

export function DevLicensePanel({ license, evaluated, onUpdated, onNotify }: DevLicensePanelProps) {
  const [selectedPlan, setSelectedPlan] = useState<LicensePlanType>(license.plan);
  const [killReason, setKillReason] = useState(license.killSwitchReason || "");
  const [lockTitle, setLockTitle] = useState(license.lockScreenTitleAr);
  const [lockMessage, setLockMessage] = useState(license.lockScreenMessageAr);
  const [contactName, setContactName] = useState(license.developerContactName);
  const [contactPhone, setContactPhone] = useState(license.developerContactPhone);
  const [contactEmail, setContactEmail] = useState(license.developerContactEmail);
  const [keyPlan, setKeyPlan] = useState<LicensePlanType>("MONTHLY");
  const [saving, setSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const patchLicense = async (payload: Record<string, unknown>, successText?: string) => {
    setSaving(true);
    try {
      const res = await devApiRequest<{ message?: string }>("/license", {
        method: "PATCH",
        body: payload,
      });
      await onUpdated();
      onNotify(successText || res.message || "تم حفظ تحديثات الترخيص.", "success");
    } catch (err) {
      onNotify(err instanceof DevApiError ? err.message : "تعذر تحديث إعدادات الترخيص.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateKey = async () => {
    setSaving(true);
    try {
      await devApiRequest("/license/generate-key", {
        method: "POST",
        body: { plan: keyPlan },
      });
      await onUpdated();
      onNotify("تم توليد مفتاح تجديد صالح للاستخدام مرة واحدة.", "success");
    } catch (err) {
      onNotify(err instanceof DevApiError ? err.message : "تعذر توليد المفتاح.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = (code: string) => {
    void navigator.clipboard?.writeText(code);
    setCopiedKey(code);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  return (
    <div className="space-y-6">
      {/* Top Status KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">حالة التشغيل الحالية</div>
          <div className="mt-2 flex items-center justify-between">
            <span
              className={`text-base font-bold ${
                evaluated.isLocked ? "text-rose-700" : "text-emerald-700"
              }`}
            >
              {evaluated.isLocked
                ? evaluated.lockReason === "KILL_SWITCH"
                  ? "متوقف طارئاً (Kill-Switch)"
                  : "مغلق — انتهى الاشتراك"
                : "نشط ويعمل بكفاءة"}
            </span>
            {evaluated.isLocked ? (
              <ShieldAlert className="w-5 h-5 text-rose-600" />
            ) : (
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">نوع الاشتراك الحالي</div>
          <div className="mt-2 text-base font-bold text-[#17243A]">
            {LICENSE_PLAN_LABELS_AR[license.plan]}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">الأيام المتبقية حتى الانتهاء</div>
          <div dir="ltr" className="mt-2 text-2xl font-bold tabular-nums text-[#167D83] text-right">
            {evaluated.remainingDays === null ? "∞" : `${evaluated.remainingDays}d`}
          </div>
          <div dir="ltr" className="text-[11px] text-slate-500 tabular-nums mt-0.5 text-right">
            {license.expiresAt ? new Date(license.expiresAt).toLocaleDateString("en-CA") : "LIFETIME"}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">حماية الزر الأيمن و DevTools (F12)</div>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-slate-800">
              {license.devToolsLockEnabled ? "مفعّلة في واجهة المكتب" : "معطّلة حالياً"}
            </span>
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void patchLicense(
                  { devToolsLockEnabled: !license.devToolsLockEnabled },
                  !license.devToolsLockEnabled
                    ? "تم تفعيل حماية منع الزر الأيمن و F12 في واجهة المكتب."
                    : "تم تعطيل حماية منع الزر الأيمن و F12 مؤقتاً."
                )
              }
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                license.devToolsLockEnabled
                  ? "bg-emerald-700 hover:bg-emerald-800 text-white"
                  : "bg-slate-200 hover:bg-slate-300 text-slate-800"
              }`}
            >
              {license.devToolsLockEnabled ? "تعطيل" : "تفعيل"}
            </button>
          </div>
        </div>
      </div>

      {/* Main Controls Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Plans & Renewal */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-bold text-[#17243A]">باقات الاشتراك والتجديد</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                بدّل نوع الترخيص أو مدّد صلاحية المكتب مع الحفاظ التام على جميع البيانات.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void patchLicense({ extendDays: 30, killSwitchActive: false }, "تم تمديد الاشتراك 30 يوماً إضافية.")}
                className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-[#17243A] cursor-pointer"
              >
                +30 يوماً
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  void patchLicense(
                    { customExpiryIso: new Date(Date.now() - 60_000).toISOString() },
                    "تم اختبار حالة انتهاء الاشتراك (Expired Lock)."
                  )
                }
                className="px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-900 cursor-pointer"
              >
                محاكاة انتهاء الصلاحية
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {PLANS.map((item) => {
              const active = selectedPlan === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setSelectedPlan(item.key)}
                  className={`text-right p-4 rounded-xl border transition-colors cursor-pointer ${
                    active
                      ? "border-[#167D83] bg-[#167D83]/5"
                      : "border-slate-200 hover:border-slate-300 bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-[#17243A]">
                      {LICENSE_PLAN_LABELS_AR[item.key]}
                    </span>
                    <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                      {item.daysText}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">{item.subtitle}</p>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void patchLicense(
                  { plan: selectedPlan, resetPeriodFromNow: true, killSwitchActive: false },
                  `تم تفعيل باقة "${LICENSE_PLAN_LABELS_AR[selectedPlan]}" بنجاح.`
                )
              }
              className="px-4 py-2.5 rounded-lg bg-[#167D83] hover:bg-[#12686D] disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>تفعيل الباقة المختارة وإعادة احتساب المدة</span>
            </button>
          </div>
        </div>

        {/* Emergency Kill-Switch */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-rose-700">
              <Power className="w-5 h-5" />
              <h2 className="text-base font-bold">مفتاح الإيقاف الطارئ (Kill-Switch)</h2>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              يقوم بتجميد واجهة المكتب ورفض عمليات التعديل الفورية عبر الخادم برمز <span dir="ltr" className="font-mono">423 Locked</span> مع الاحتفاظ بنسبة 100% من البيانات دون أي حذف.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                سبب الإيقاف (اختياري)
              </label>
              <input
                type="text"
                value={killReason}
                onChange={(e) => setKillReason(e.target.value)}
                placeholder="مثال: تعليق مؤقت لحين تجديد الفاتورة"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:outline-none focus:border-[#167D83]"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() =>
              void patchLicense(
                {
                  killSwitchActive: !license.killSwitchActive,
                  killSwitchReason: killReason,
                },
                !license.killSwitchActive
                  ? "تم تفعيل الإيقاف الطارئ وإغلاق النظام مؤقتاً."
                  : "تم إلغاء الإيقاف الطارئ وإعادة تشغيل النظام."
              )
            }
            className={`w-full py-2.5 px-4 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              license.killSwitchActive
                ? "bg-emerald-700 hover:bg-emerald-800 text-white"
                : "bg-rose-600 hover:bg-rose-700 text-white"
            }`}
          >
            <Lock className="w-4 h-4" />
            <span>
              {license.killSwitchActive ? "إعادة تشغيل النظام فوراً" : "إيقاف النظام فوراً (Kill-Switch)"}
            </span>
          </button>
        </div>
      </div>

      {/* Lock Screen Customization + Renewal Keys */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#167D83]" />
            <h3 className="text-sm font-bold text-[#17243A]">تخصيص شاشة انتهاء الاشتراك وبيانات التواصل</h3>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">عنوان شاشة القفل</label>
              <input
                type="text"
                value={lockTitle}
                onChange={(e) => setLockTitle(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:outline-none focus:border-[#167D83]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">نص الرسالة للمكتب</label>
              <textarea
                rows={3}
                value={lockMessage}
                onChange={(e) => setLockMessage(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:outline-none focus:border-[#167D83]"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">اسم المطور / الجهة</label>
                <input
                  type="text"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">رقم التواصل</label>
                <input
                  type="text"
                  dir="ltr"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">البريد الإلكتروني</label>
                <input
                  type="email"
                  dir="ltr"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  void patchLicense(
                    {
                      lockScreenTitleAr: lockTitle,
                      lockScreenMessageAr: lockMessage,
                      developerContactName: contactName,
                      developerContactPhone: contactPhone,
                      developerContactEmail: contactEmail,
                    },
                    "تم حفظ نص شاشة القفل وبيانات التواصل."
                  )
                }
                className="px-4 py-2 rounded-lg bg-[#17243A] hover:bg-[#1E2F4C] text-white text-xs font-semibold cursor-pointer"
              >
                حفظ بيانات شاشة القفل
              </button>
            </div>
          </div>
        </div>

        {/* Renewal Keys Generator */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#D69A36]" />
              <h3 className="text-sm font-bold text-[#17243A]">مفاتيح التجديد السريع (Renewal Keys)</h3>
            </div>
          </div>
          <p className="text-xs text-slate-500">
            أنشئ مفتاح تجديد لمرة واحدة لتمكين المكتب من فك القفل وتجديد الاشتراك مباشرة من شاشة القفل.
          </p>

          <div className="flex items-center gap-2">
            <select
              value={keyPlan}
              onChange={(e) => setKeyPlan(e.target.value as LicensePlanType)}
              className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white"
            >
              {PLANS.map((p) => (
                <option key={p.key} value={p.key}>
                  {LICENSE_PLAN_LABELS_AR[p.key]}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleGenerateKey()}
              className="px-4 py-2 rounded-lg bg-[#D69A36] hover:bg-[#C28A2B] text-white text-xs font-semibold cursor-pointer"
            >
              توليد مفتاح جديد
            </button>
          </div>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-56 overflow-y-auto">
            {license.renewalKeys.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-400">
                لم يتم توليد مفاتيح تجديد بعد.
              </div>
            ) : (
              license.renewalKeys.map((k) => (
                <div key={k.id} className="px-3 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div dir="ltr" className="font-mono font-semibold text-[#17243A]">
                      {k.keyCode}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {LICENSE_PLAN_LABELS_AR[k.plan]} —{" "}
                      {k.redeemedAt ? `مُستخدم (${new Date(k.redeemedAt).toLocaleDateString("ar-SA-u-nu-latn")})` : "متاح للاستخدام"}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(k.keyCode)}
                    className="px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-50 text-slate-700 flex items-center gap-1 cursor-pointer"
                  >
                    {copiedKey === k.keyCode ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span>تم</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>نسخ</span>
                      </>
                    )}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
