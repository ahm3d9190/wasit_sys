import React, { useCallback, useEffect, useState } from "react";
import {
  Bell,
  Lock,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Sliders,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { useI18n } from "../../i18n.tsx";
import type {
  NotificationRuleCategory,
  OfficeNotificationRule,
  SystemFeatureFlags,
} from "../../shared/types.ts";
import { BTN_SECONDARY, BTN_TEAL, INPUT_CLS } from "../ui.tsx";

interface NotificationRulesMatrixPanelProps {
  onToast: (type: "success" | "error" | "info", msg: string) => void;
}

const ROLE_LABELS_AR: Record<string, string> = {
  "Office Owner": "مالك المكتب",
  "General Manager": "المدير العام",
  "Operations Manager": "مدير العمليات",
  Supervisor: "المشرف",
  "Candidate Officer": "موظف المرشحين",
  "Customer Service": "خدمة العملاء",
  Representative: "المندوب",
};

const SECTION_OPTIONS = [
  { key: "candidates", ar: "المرشحون", en: "Candidates" },
  { key: "requests", ar: "الطلبات", en: "Requests" },
  { key: "interviews", ar: "المقابلات", en: "Interviews" },
  { key: "procedures", ar: "الإجراءات", en: "Procedures" },
  { key: "finance", ar: "المالية", en: "Finance" },
  { key: "notifications", ar: "التنبيهات", en: "Notifications" },
  { key: "settings", ar: "الإعدادات", en: "Settings" },
  { key: "dashboard", ar: "الرئيسية", en: "Dashboard" },
];

export function NotificationRulesMatrixPanel({ onToast }: NotificationRulesMatrixPanelProps) {
  const { t } = useI18n();
  const [rules, setRules] = useState<OfficeNotificationRule[]>([]);
  const [roles, setRoles] = useState<string[]>([]);
  const [flags, setFlags] = useState<SystemFeatureFlags | null>(null);
  const [vapidConfigured, setVapidConfigured] = useState(false);
  const [activeDevicesCount, setActiveDevicesCount] = useState(0);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savingFlags, setSavingFlags] = useState(false);

  // Create custom rule modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [newLabelAr, setNewLabelAr] = useState("");
  const [newSection, setNewSection] = useState("notifications");
  const [newCategory, setNewCategory] = useState<NotificationRuleCategory>("system");
  const [newTag, setNewTag] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [rulesRes, flagsRes] = await Promise.all([
        apiRequest<{
          rules: OfficeNotificationRule[];
          roles: string[];
          vapidConfigured: boolean;
          activeDevicesCount: number;
          canManage: boolean;
        }>("/admin/notification-rules"),
        apiRequest<{
          flags: SystemFeatureFlags;
          vapidConfigured: boolean;
          canManage: boolean;
        }>("/admin/feature-flags"),
      ]);
      setRules(rulesRes.rules || []);
      setRoles(rulesRes.roles || []);
      setFlags(flagsRes.flags);
      setVapidConfigured(Boolean(rulesRes.vapidConfigured));
      setActiveDevicesCount(rulesRes.activeDevicesCount || 0);
      setCanManage(Boolean(rulesRes.canManage));
    } catch {
      onToast("error", t("تعذر تحميل مصفوفة قواعد الإشعارات", "Failed to load notification rules matrix"));
    } finally {
      setLoading(false);
    }
  }, [onToast, t]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const updateLocalRule = (eventKey: string, updater: (r: OfficeNotificationRule) => OfficeNotificationRule) => {
    setRules((prev) => prev.map((r) => (r.eventKey === eventKey ? updater(r) : r)));
  };

  const handleSaveRule = async (rule: OfficeNotificationRule) => {
    if (!canManage) return;
    setSavingKey(rule.eventKey);
    try {
      const res = await apiRequest<{ rule: OfficeNotificationRule }>(
        `/admin/notification-rules/${encodeURIComponent(rule.eventKey)}`,
        {
          method: "PUT",
          body: {
            enabled: rule.enabled,
            targetRoles: rule.targetRoles,
            channels: rule.channels,
            sound: rule.sound,
            silent: rule.silent,
            tag: rule.tag,
            renotify: rule.renotify,
            deepLinkSection: rule.deepLinkSection,
            requireInteraction: rule.requireInteraction,
            actions: rule.actions,
          },
        }
      );
      updateLocalRule(rule.eventKey, () => res.rule);
      onToast("success", t(`تم حفظ قاعدة «${rule.labelAr}» فوراً`, `Saved rule "${rule.labelEn}"`));
    } catch {
      onToast("error", t("تعذر حفظ القاعدة", "Failed to save rule"));
    } finally {
      setSavingKey(null);
    }
  };

  const handleDeleteRule = async (rule: OfficeNotificationRule) => {
    if (!canManage || rule.isSystemDefault) return;
    try {
      await apiRequest(`/admin/notification-rules/${encodeURIComponent(rule.eventKey)}`, {
        method: "DELETE",
      });
      setRules((prev) => prev.filter((r) => r.eventKey !== rule.eventKey));
      onToast("info", t("تم حذف القاعدة المخصصة", "Custom rule deleted"));
    } catch {
      onToast("error", t("تعذر حذف القاعدة", "Failed to delete rule"));
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    try {
      const res = await apiRequest<{ rule: OfficeNotificationRule }>("/admin/notification-rules", {
        method: "POST",
        body: {
          eventKey: newKey.trim().toUpperCase(),
          labelAr: newLabelAr.trim(),
          category: newCategory,
          deepLinkSection: newSection,
          tag: newTag.trim() || undefined,
          enabled: true,
          targetRoles: ["Office Owner", "General Manager"],
          channels: { desktopPush: true, inApp: true, email: false, whatsapp: false },
          sound: true,
          silent: false,
          renotify: false,
        },
      });
      setRules((prev) => [...prev, res.rule]);
      setShowAddModal(false);
      setNewKey("");
      setNewLabelAr("");
      setNewTag("");
      onToast("success", t("تم إنشاء قاعدة إشعار جديدة", "Custom notification rule created"));
    } catch {
      onToast("error", t("تعذر إنشاء القاعدة — تحقق من المعرف الإنجليزي", "Failed to create rule"));
    }
  };

  const handleSaveFlags = async () => {
    if (!flags || !canManage) return;
    setSavingFlags(true);
    try {
      const res = await apiRequest<{ flags: SystemFeatureFlags }>("/admin/feature-flags", {
        method: "PUT",
        body: {
          desktopPushGlobalEnabled: flags.desktopPushGlobalEnabled,
          authOtpEnabled: flags.authOtpEnabled,
          otpChannels: flags.otpChannels,
          magicLinkEnabled: flags.magicLinkEnabled,
        },
      });
      setFlags(res.flags);
      onToast("success", t("تم تحديث خصائص النظام دون إعادة نشر", "Feature flags updated live"));
    } catch {
      onToast("error", t("تعذر حفظ خصائص النظام", "Failed to save feature flags"));
    } finally {
      setSavingFlags(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
        {t("جارٍ تحميل مصفوفة القواعد وخصائص النظام...", "Loading rules matrix & feature flags...")}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Status Summary Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-bold px-3 py-1 rounded-full bg-teal-50 text-[#0F766E] border border-teal-200">
            <Sliders className="w-3.5 h-3.5" />
            {t(`${rules.length} قاعدة في قاعدة البيانات`, `${rules.length} DB Rules`)}
          </span>
          <span className="inline-flex items-center gap-1.5 font-bold px-3 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
            <Bell className="w-3.5 h-3.5" />
            {t(`${activeDevicesCount} جهاز مسجّل للإشعارات`, `${activeDevicesCount} Registered Devices`)}
          </span>
          <span
            className={`inline-flex items-center gap-1.5 font-bold px-3 py-1 rounded-full border ${
              vapidConfigured
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : "bg-amber-50 text-amber-800 border-amber-200"
            }`}
          >
            {vapidConfigured
              ? t("مفاتيح VAPID مفعّلة", "VAPID Active")
              : t("مفاتيح VAPID غير مضبوطة", "VAPID Pending")}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => void loadAll()} className={BTN_SECONDARY}>
            <RefreshCw className="w-4 h-4" />
            <span>{t("تحديث", "Refresh")}</span>
          </button>
          {canManage && (
            <button type="button" onClick={() => setShowAddModal(true)} className={BTN_TEAL}>
              <Plus className="w-4 h-4" />
              <span>{t("إضافة قاعدة حدث", "Add Event Rule")}</span>
            </button>
          )}
        </div>
      </div>

      {/* Feature Flags Card */}
      {flags && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-[#0F2933]">
              <ShieldCheck className="w-4 h-4 text-[#0F766E]" />
              <span>{t("مفاتيح تشغيل الميزات والأمان (Feature Flags)", "System Feature Flags & Auth Controls")}</span>
            </div>
            {canManage && (
              <button
                type="button"
                disabled={savingFlags}
                onClick={() => void handleSaveFlags()}
                className={BTN_TEAL}
              >
                <Save className="w-4 h-4" />
                <span>{savingFlags ? t("جارٍ الحفظ...", "Saving...") : t("حفظ الخصائص", "Save Flags")}</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <label className="border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2 cursor-pointer">
              <span className="font-semibold text-[#0F2933]">
                {t("تفعيل إشعارات سطح المكتب عالمياً", "Global Desktop Push")}
              </span>
              <input
                type="checkbox"
                disabled={!canManage}
                checked={flags.desktopPushGlobalEnabled}
                onChange={(e) => setFlags({ ...flags, desktopPushGlobalEnabled: e.target.checked })}
              />
            </label>
            <label className="border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2 cursor-pointer">
              <span className="font-semibold text-[#0F2933]">
                {t("تفعيل التحقق الثنائي (OTP) للمدير", "Manager Login OTP")}
              </span>
              <input
                type="checkbox"
                disabled={!canManage}
                checked={flags.authOtpEnabled}
                onChange={(e) => setFlags({ ...flags, authOtpEnabled: e.target.checked })}
              />
            </label>
            <label className="border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2 cursor-pointer">
              <span className="font-semibold text-[#0F2933]">
                {t("استعادة كلمة المرور عبر الرابط السحري", "Magic-Link Recovery")}
              </span>
              <input
                type="checkbox"
                disabled={!canManage}
                checked={flags.magicLinkEnabled}
                onChange={(e) => setFlags({ ...flags, magicLinkEnabled: e.target.checked })}
              />
            </label>
            <label className="border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2 cursor-pointer">
              <span className="font-semibold text-[#0F2933]">
                {t("قناة OTP عبر البريد الإلكتروني", "OTP Channel: Email")}
              </span>
              <input
                type="checkbox"
                disabled={!canManage}
                checked={flags.otpChannels.email}
                onChange={(e) =>
                  setFlags({ ...flags, otpChannels: { ...flags.otpChannels, email: e.target.checked } })
                }
              />
            </label>
            <label className="border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2 cursor-pointer">
              <span className="font-semibold text-[#0F2933]">
                {t("قناة OTP عبر واتساب", "OTP Channel: WhatsApp")}
              </span>
              <input
                type="checkbox"
                disabled={!canManage}
                checked={flags.otpChannels.whatsapp}
                onChange={(e) =>
                  setFlags({ ...flags, otpChannels: { ...flags.otpChannels, whatsapp: e.target.checked } })
                }
              />
            </label>
            <div className="border border-emerald-200 bg-emerald-50/70 rounded-xl p-3 flex items-center gap-2 text-emerald-800">
              <Lock className="w-4 h-4 shrink-0" />
              <div>
                <div className="font-bold">
                  {t("استخراج السير الذاتية الصارم (مقفول)", "Strict CV Extraction (Locked)")}
                </div>
                <div className="text-[11px] opacity-90">
                  {t(
                    "قيمة فارغة عند غياب الدليل — ممنوع أي قيم افتراضية أو تخمين",
                    "Strict null/empty on missing data — zero hardcoded defaults"
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Event Rules Matrix */}
      <div className="space-y-3">
        {rules.map((rule) => (
          <div
            key={rule.eventKey}
            className={`bg-white border rounded-2xl p-4 space-y-3 transition-colors ${
              rule.enabled ? "border-slate-200" : "border-slate-200 bg-slate-50/70 opacity-85"
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canManage}
                      checked={rule.enabled}
                      onChange={(e) =>
                        updateLocalRule(rule.eventKey, (r) => ({ ...r, enabled: e.target.checked }))
                      }
                    />
                    <span className="font-bold text-sm text-[#0F2933]">{rule.labelAr}</span>
                  </label>
                  <code className="text-[10px] font-mono bg-slate-100 text-slate-600 px-2 py-0.5 rounded border border-slate-200">
                    {rule.eventKey}
                  </code>
                </div>
                {rule.descriptionAr && (
                  <p className="text-xs text-slate-500">{rule.descriptionAr}</p>
                )}
              </div>

              <div className="flex items-center gap-2">
                {canManage && !rule.isSystemDefault && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteRule(rule)}
                    className="p-2 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
                    title={t("حذف القاعدة", "Delete rule")}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                {canManage && (
                  <button
                    type="button"
                    disabled={savingKey === rule.eventKey}
                    onClick={() => void handleSaveRule(rule)}
                    className={BTN_SECONDARY}
                  >
                    <Save className="w-3.5 h-3.5 text-[#0F766E]" />
                    <span>
                      {savingKey === rule.eventKey ? t("جارٍ الحفظ...", "Saving...") : t("حفظ", "Save")}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {/* Channels & Delivery Behavior */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 pt-2 border-t border-slate-100 text-xs">
              <div className="space-y-1.5">
                <div className="font-bold text-slate-600">{t("القنوات", "Channels")}</div>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ["desktopPush", t("سطح المكتب", "Push")],
                      ["inApp", t("داخل النظام", "In-App")],
                      ["email", t("بريد", "Email")],
                      ["whatsapp", t("واتساب", "WhatsApp")],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        disabled={!canManage}
                        checked={rule.channels[key]}
                        onChange={(e) =>
                          updateLocalRule(rule.eventKey, (r) => ({
                            ...r,
                            channels: { ...r.channels, [key]: e.target.checked },
                          }))
                        }
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="font-bold text-slate-600">{t("الصوت والتجميع", "Sound & Grouping")}</div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!canManage}
                    onClick={() =>
                      updateLocalRule(rule.eventKey, (r) => ({
                        ...r,
                        silent: !r.silent,
                        sound: r.silent,
                      }))
                    }
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border cursor-pointer ${
                      rule.silent
                        ? "border-slate-300 bg-slate-100 text-slate-600"
                        : "border-teal-200 bg-teal-50 text-[#0F766E]"
                    }`}
                  >
                    {rule.silent ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                    <span>{rule.silent ? t("صامت", "Silent") : t("بصوت", "Sound")}</span>
                  </button>
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canManage}
                      checked={rule.renotify}
                      onChange={(e) =>
                        updateLocalRule(rule.eventKey, (r) => ({ ...r, renotify: e.target.checked }))
                      }
                    />
                    <span>{t("إعادة التنبيه", "Renotify")}</span>
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    disabled={!canManage}
                    value={rule.tag}
                    onChange={(e) =>
                      updateLocalRule(rule.eventKey, (r) => ({ ...r, tag: e.target.value }))
                    }
                    placeholder="tag"
                    className="w-36 px-2 py-1 text-[11px] font-mono rounded-lg border border-slate-200 bg-white"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="font-bold text-slate-600">{t("الرابط العميق والأزرار", "Deep Link & Actions")}</div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    disabled={!canManage}
                    value={rule.deepLinkSection}
                    onChange={(e) =>
                      updateLocalRule(rule.eventKey, (r) => ({ ...r, deepLinkSection: e.target.value }))
                    }
                    className="px-2 py-1 text-[11px] rounded-lg border border-slate-200 bg-white"
                  >
                    {SECTION_OPTIONS.map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        {t(opt.ar, opt.en)}
                      </option>
                    ))}
                  </select>
                  <label className="inline-flex items-center gap-1 text-[11px] cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canManage}
                      checked={rule.actions.length > 0}
                      onChange={(e) =>
                        updateLocalRule(rule.eventKey, (r) => ({
                          ...r,
                          actions: e.target.checked
                            ? [
                                { id: "open", titleAr: "فتح", titleEn: "Open" },
                                { id: "dismiss", titleAr: "تجاهل", titleEn: "Dismiss" },
                              ]
                            : [],
                        }))
                      }
                    />
                    <span>{t("أزرار فتح/تجاهل", "Open/Dismiss")}</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Target RBAC Roles */}
            <div className="pt-2 border-t border-slate-100 text-xs space-y-1.5">
              <div className="font-bold text-slate-600">{t("الأدوار المستهدفة (RBAC)", "Target Roles")}</div>
              <div className="flex flex-wrap gap-1.5">
                {roles.map((roleName) => {
                  const checked = rule.targetRoles.includes(roleName);
                  return (
                    <label
                      key={roleName}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] cursor-pointer ${
                        checked
                          ? "border-[#0F766E] bg-teal-50 text-[#0F2933] font-semibold"
                          : "border-slate-200 bg-white text-slate-500"
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={!canManage}
                        checked={checked}
                        onChange={(e) =>
                          updateLocalRule(rule.eventKey, (r) => ({
                            ...r,
                            targetRoles: e.target.checked
                              ? Array.from(new Set([...r.targetRoles, roleName]))
                              : r.targetRoles.filter((x) => x !== roleName),
                          }))
                        }
                      />
                      <span>{t(ROLE_LABELS_AR[roleName] || roleName, roleName)}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Add Custom Rule Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateRule}
            className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-[#0F2933]">{t("إضافة قاعدة إشعار مخصصة", "Add Custom Rule")}</h3>
              <button type="button" onClick={() => setShowAddModal(false)} className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  {t("معرف الحدث (إنجليزي)", "Event Key")}
                </label>
                <input
                  required
                  dir="ltr"
                  className={`${INPUT_CLS} font-mono`}
                  placeholder="CONTRACT_EXPIRING"
                  value={newKey}
                  onChange={(e) => setNewKey(e.target.value)}
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  {t("الاسم بالعربية", "Arabic Label")}
                </label>
                <input
                  required
                  className={INPUT_CLS}
                  placeholder="تنبيه قرب انتهاء عقد"
                  value={newLabelAr}
                  onChange={(e) => setNewLabelAr(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">{t("القسم", "Section")}</label>
                  <select
                    className={INPUT_CLS}
                    value={newSection}
                    onChange={(e) => setNewSection(e.target.value)}
                  >
                    {SECTION_OPTIONS.map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        {t(opt.ar, opt.en)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">{t("التصنيف", "Category")}</label>
                  <select
                    className={INPUT_CLS}
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as NotificationRuleCategory)}
                  >
                    <option value="system">system</option>
                    <option value="candidates">candidates</option>
                    <option value="requests">requests</option>
                    <option value="interviews">interviews</option>
                    <option value="procedures">procedures</option>
                    <option value="finance">finance</option>
                    <option value="tasks">tasks</option>
                    <option value="security">security</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  {t("وسم التجميع (tag - اختياري)", "Grouping Tag (optional)")}
                </label>
                <input
                  dir="ltr"
                  className={`${INPUT_CLS} font-mono`}
                  placeholder="wasit-custom-event"
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAddModal(false)} className={BTN_SECONDARY}>
                {t("إلغاء", "Cancel")}
              </button>
              <button type="submit" className={BTN_TEAL}>
                {t("إنشاء القاعدة", "Create Rule")}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
