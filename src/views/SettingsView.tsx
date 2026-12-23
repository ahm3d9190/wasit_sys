import React, { useEffect, useMemo, useState } from "react";
import {
  KeyRound,
  Laptop,
  Smartphone,
  Tablet,
  Bell,
  ShieldAlert,
  Crown,
  Trash2,
  Clock,
  Volume2,
  VolumeX,
  Filter,
} from "lucide-react";
import { apiRequest, ApiError } from "../lib/api.ts";
import { useAutoSync } from "../hooks/useAutoSync.ts";
import { playFinanceNotificationChime, getFinanceAudioMuted, setFinanceAudioMuted } from "../lib/audioChime.ts";
import { parseUserAgentLabel, resolveEffectiveAppearance } from "../lib/themeStudio.ts";
import { useI18n } from "../i18n.tsx";
import { AppearanceStudioTab } from "../components/settings/AppearanceStudioTab.tsx";
import { ServiceHubTab } from "../components/settings/ServiceHubTab.tsx";
import { BackupRestoreTab } from "../components/settings/BackupRestoreTab.tsx";
import { SupportAccessOtpCard } from "../components/settings/SupportAccessOtpCard.tsx";
import { ManagerSecurityOtpCard } from "../components/settings/ManagerSecurityOtpCard.tsx";
import { QrSettingsTab } from "../components/settings/QrSettingsTab.tsx";
import { BrandingContentTab } from "../components/settings/BrandingContentTab.tsx";
import { DesktopPushSettingsCard } from "../components/settings/DesktopPushSettingsCard.tsx";
import { PrintThemeStudioTab } from "../components/settings/PrintThemeStudioTab.tsx";
import {
  BTN_DANGER,
  BTN_PRIMARY,
  BTN_SECONDARY,
  BTN_TEAL,
  ConfirmDialog,
  Field,
  INPUT_CLS,
  InlineAlert,
  PageHeader,
  StatusText,
  TabStrip,
  formatDateTime,
} from "../components/ui.tsx";
import type {
  AccountClosureRequest,
  AppearanceSettings,
  IdempotencyRecord,
  IdleTimeoutMinutes,
  OfficeProfile,
  PublicUser,
  SessionInfo,
} from "../shared/types.ts";

type SettingsTabKey =
  | "appearance"
  | "printTheme"
  | "brandingContent"
  | "qr"
  | "security"
  | "notifications"
  | "closure"
  | "serviceHub"
  | "backup"
  | "governance";

const MODULE_NOTIFICATION_ITEMS = [
  { key: "requests", ar: "طلبات الاستقدام وتعديلات الأعداد", en: "Recruitment Requests & Quantity Adjustments" },
  { key: "matching", ar: "المطابقة والعروض والحجوزات الذرية", en: "Matching, Offers & Atomic Reservations" },
  { key: "interviews", ar: "المقابلات وتنسيق واتساب", en: "Interviews & WhatsApp Coordination" },
  { key: "procedures", ar: "الإجراءات الخارجية وبوابة التسليم", en: "External Procedures & Handover Gate" },
  { key: "finance", ar: "الحسابات التشغيلية والفواتير والدفعات", en: "Operational Accounts, Invoices & Payments" },
  { key: "reports", ar: "التقارير ومركز الطباعة الشامل", en: "Reports & Universal Print Center" },
] as const;

const IDLE_TIMEOUT_OPTIONS: Array<{ value: IdleTimeoutMinutes; ar: string; en: string }> = [
  { value: 15, ar: "15 دقيقة", en: "15 Minutes" },
  { value: 30, ar: "30 دقيقة", en: "30 Minutes" },
  { value: 60, ar: "ساعة واحدة", en: "1 Hour" },
  { value: 120, ar: "ساعتان", en: "2 Hours" },
  { value: 0, ar: "معطّل", en: "Disabled" },
];

export function SettingsView({
  currentUser,
  office,
  onOfficeUpdated,
  onAppearanceApplied,
  onUnreadChanged,
  onForceLogout,
  onRefreshUser,
  onToast,
}: {
  currentUser: PublicUser;
  office: OfficeProfile | null;
  onOfficeUpdated?: (office: OfficeProfile) => void;
  onAppearanceApplied?: (cfg: AppearanceSettings) => void;
  onUnreadChanged?: (count: number) => void;
  onForceLogout: () => void;
  onRefreshUser: () => Promise<void>;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { lang, t } = useI18n();
  const isOwnerOrManager =
    currentUser.isOfficeOwner || currentUser.roles.includes("General Manager");
  const isOwnerOrSupervisor =
    isOwnerOrManager || currentUser.roles.includes("Supervisor");

  const [tab, setTab] = useState<SettingsTabKey>(() => {
    if (typeof window !== "undefined") {
      try {
        const raw = new URLSearchParams(window.location.search).get("tab") as SettingsTabKey | null;
        if (raw && ["appearance", "printTheme", "brandingContent", "qr", "security", "notifications", "serviceHub", "backup", "governance"].includes(raw)) {
          return raw;
        }
      } catch {
        // ignore
      }
    }
    return "appearance";
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", tab);
      window.history.replaceState({}, "", `${url.pathname}${url.search}`);
    } catch {
      // ignore
    }
  }, [tab]);

  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [closureRequests, setClosureRequests] = useState<AccountClosureRequest[]>([]);
  const [idempotencyRecords, setIdempotencyRecords] = useState<IdempotencyRecord[]>([]);
  const [idemFilter, setIdemFilter] = useState<"ALL" | "COMPLETED" | "FAILED">("ALL");
  const [purgeConfirmOpen, setPurgeConfirmOpen] = useState(false);
  const [purgingIdem, setPurgingIdem] = useState(false);

  const [pwForm, setPwForm] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [idleMinutes, setIdleMinutes] = useState<IdleTimeoutMinutes>(
    currentUser.idleTimeoutMinutes ?? 30
  );
  const [savingIdle, setSavingIdle] = useState(false);

  const [prefs, setPrefs] = useState(currentUser.notificationPrefs);
  const [testingNotif, setTestingNotif] = useState(false);
  const [closeForm, setCloseForm] = useState({ reason: "", currentPassword: "" });

  const effectiveAppearance = useMemo(
    () => resolveEffectiveAppearance(office, currentUser),
    [office, currentUser]
  );

  useEffect(() => {
    setPrefs(currentUser.notificationPrefs);
  }, [currentUser.notificationPrefs]);

  useEffect(() => {
    setIdleMinutes(currentUser.idleTimeoutMinutes ?? 30);
  }, [currentUser.idleTimeoutMinutes]);

  const load = async () => {
    try {
      const res = await apiRequest<{
        sessions: SessionInfo[];
        closureRequests: AccountClosureRequest[];
        idempotencyRecords: IdempotencyRecord[];
      }>("/account/sessions");
      setSessions(res.sessions);
      setClosureRequests(res.closureRequests);
      setIdempotencyRecords(res.idempotencyRecords);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void load();
  }, []);

  useAutoSync(() => void load(), ["settings", "office"]);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      onToast("error", t("كلمتا المرور غير متطابقتين", "Passwords do not match"));
      return;
    }
    try {
      await apiRequest("/account/change-password", {
        method: "POST",
        body: { currentPassword: pwForm.currentPassword, newPassword: pwForm.newPassword },
      });
      onToast(
        "success",
        t(
          "تم تغيير كلمة المرور وإلغاء جميع الجلسات — يرجى تسجيل الدخول مجدداً",
          "Password changed; please sign in again"
        )
      );
      onForceLogout();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تغيير كلمة المرور", "Failed"));
    }
  };

  const handleSaveIdleTimeout = async (nextMinutes: IdleTimeoutMinutes) => {
    setIdleMinutes(nextMinutes);
    setSavingIdle(true);
    try {
      await apiRequest<{ idleTimeoutMinutes: IdleTimeoutMinutes; expiresAt: string }>(
        "/account/idle-timeout",
        {
          method: "PATCH",
          body: { minutes: nextMinutes },
        }
      );
      await onRefreshUser();
      await load();
      const optionLabel = IDLE_TIMEOUT_OPTIONS.find((o) => o.value === nextMinutes);
      onToast(
        "success",
        t(
          `تم تحديث مدة الخمول التلقائي إلى: ${optionLabel?.ar || nextMinutes}`,
          `Auto-logout idle timeout updated to: ${optionLabel?.en || nextMinutes}`
        )
      );
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError ? err.message : t("تعذر تحديث مدة الخمول", "Failed to update idle timeout")
      );
    } finally {
      setSavingIdle(false);
    }
  };

  const handleRevokeSession = async (id: string) => {
    try {
      const res = await apiRequest<{ revokedCurrent: boolean }>(`/account/sessions/${id}/revoke`, {
        method: "POST",
      });
      if (res.revokedCurrent) {
        onForceLogout();
      } else {
        onToast("success", t("تم إنهاء الجلسة المحددة", "Session revoked"));
        await load();
      }
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("فشل إنهاء الجلسة", "Failed"));
    }
  };

  const handleRevokeOthers = async () => {
    try {
      const res = await apiRequest<{ revokedCount: number }>("/account/sessions/revoke-others", {
        method: "POST",
      });
      onToast(
        "success",
        t(`تم إنهاء ${res.revokedCount} جلسة أخرى بنجاح`, `Revoked ${res.revokedCount} other sessions`)
      );
      await load();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : "Failed");
    }
  };

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ notificationPrefs: PublicUser["notificationPrefs"] }>(
        "/account/notification-prefs",
        {
          method: "PATCH",
          body: prefs,
        }
      );
      setPrefs(res.notificationPrefs);
      await onRefreshUser();
      onToast("success", t("تم حفظ تفضيلات الإشعارات وساعات الهدوء", "Notification preferences saved"));
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر حفظ التفضيلات", "Failed"));
    }
  };

  const handleSendTestNotification = async () => {
    setTestingNotif(true);
    try {
      const res = await apiRequest<{ success: boolean; unreadNotifications: number }>(
        "/account/notifications/test",
        { method: "POST" }
      );
      if (typeof res.unreadNotifications === "number" && onUnreadChanged) {
        onUnreadChanged(res.unreadNotifications);
      }
      const played = playFinanceNotificationChime("alert");
      if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
        try {
          new Notification(t("وسيط التعاون — إشعار تجريبي", "WASIT — Test Notification"), {
            body: t(
              "تم التحقق من جاهزية تنبيهات المتصفح والصوت في حسابك.",
              "Browser notification and audio chime verification succeeded."
            ),
          });
        } catch {
          // Ignore Notification API environment restriction
        }
      }
      onToast(
        "success",
        played
          ? t(
              "تم إرسال إشعار تجريبي وتشغيل نغمة التنبيه الصوتية بنجاح",
              "Test notification sent and audio chime played"
            )
          : getFinanceAudioMuted()
            ? t(
                "تم إرسال إشعار تجريبي إلى مركز الإشعارات (ملاحظة: الصوت مكتوم حالياً في الحسابات)",
                "Test notification sent to Notification Center (note: audio chime is currently muted)"
              )
            : t(
                "تم إرسال إشعار تجريبي إلى مركز الإشعارات بنجاح",
                "Test notification sent to Notification Center"
              )
      );
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError ? err.message : t("تعذر إرسال الإشعار التجريبي", "Test notification failed")
      );
    } finally {
      setTestingNotif(false);
    }
  };

  const handleCloseRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/account/close-request", {
        method: "POST",
        body: closeForm,
      });
      setCloseForm({ reason: "", currentPassword: "" });
      onToast(
        "info",
        t(
          "تم تقديم طلب إغلاق الحساب مع فترة تهدئة 7 أيام",
          "Account closure request submitted (7-day cooling off)"
        )
      );
      await load();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تقديم الطلب", "Failed"));
    }
  };

  const handlePurgeExpiredIdempotency = async () => {
    setPurgingIdem(true);
    try {
      const res = await apiRequest<{
        purgedCount: number;
        remainingCount: number;
        idempotencyRecords: IdempotencyRecord[];
      }>("/office/idempotency/expired", { method: "DELETE" });
      setIdempotencyRecords(res.idempotencyRecords);
      setPurgeConfirmOpen(false);
      onToast(
        "success",
        res.purgedCount > 0
          ? t(
              `تم تنظيف ${res.purgedCount} سجل منع تكرار منتهي الأقدم من 30 يوماً`,
              `Purged ${res.purgedCount} expired idempotency record(s) older than 30 days`
            )
          : t(
              "لا توجد سجلات منتهية أقدم من 30 يوماً للتنظيف حالياً",
              "No expired idempotency records older than 30 days found"
            )
      );
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError ? err.message : t("تعذر تنظيف السجلات المنتهية", "Failed to purge records")
      );
    } finally {
      setPurgingIdem(false);
    }
  };

  const filteredIdempotency = useMemo(() => {
    if (idemFilter === "ALL") return idempotencyRecords;
    return idempotencyRecords.filter((r) => r.status === idemFilter);
  }, [idempotencyRecords, idemFilter]);

  const modulePrefMap = prefs.modulePreferences || {};
  const isModuleEnabled = (key: string) => modulePrefMap[key] !== false;

  const tabs: Array<{ key: SettingsTabKey; label: string; count?: number }> = [
    { key: "appearance", label: t("المظهر والخطوط وحجم العرض", "Appearance, Fonts & Display Scale") },
    { key: "printTheme", label: t("تنسيقات وهوية الطباعة", "Print & Document Theme Studio") },
    ...(isOwnerOrManager
      ? [
          {
            key: "brandingContent" as const,
            label: t("تخصيص شاشة الترحيب وتسجيل الدخول", "Welcome & Login Screen Content"),
          },
        ]
      : []),
    { key: "qr", label: t("إعدادات وتوليد رموز QR", "QR Code Settings & Generator") },
    { key: "security", label: t("الأمان والجلسات النشطة", "Security & Sessions"), count: sessions.length },
    ...(isOwnerOrManager || currentUser.permissions?.includes("settings:notifications:manage") || currentUser.permissions?.includes("notifications:settings:manage")
      ? [{ key: "notifications" as const, label: t("إعدادات الإشعارات وساعات الهدوء", "Notification Settings") }]
      : []),
    { key: "closure", label: t("طلب إغلاق الحساب", "Account Closure") },
    ...(isOwnerOrManager
      ? [{ key: "serviceHub" as const, label: t("التحكم بالوحدات والخدمات", "Service Control Hub") }]
      : []),
    ...(currentUser.isOfficeOwner
      ? [{ key: "backup" as const, label: t("النسخ الاحتياطي وإدارة البيانات", "Backup & Restore") }]
      : []),
    { key: "governance", label: t("حوكمة المكتب ومنع التكرار", "Office Governance & Idempotency") },
  ];

  return (
    <div>
      <PageHeader
        title={t("الإعدادات وأمن الحساب وحوكمة المكتب", "Account Security & Office Governance Settings")}
        subtitle={t(
          "إدارة المظهر والخطوط وحجم العرض، أمن الحساب والجلسات، تفضيلات الإشعارات، لوحة التحكم بالخدمات، النسخ الاحتياطي، وحوكمة المكتب.",
          "Configure live theme studio & display scale, personal account security, notifications, service hub controls, backups, and office governance."
        )}
      />

      <div data-guide-id="set-tabs">
        <TabStrip active={tab} onChange={(key) => setTab(key as SettingsTabKey)} tabs={tabs} />
      </div>

      {tab === "appearance" && (
        <AppearanceStudioTab
          currentUser={currentUser}
          office={office}
          initialEffective={effectiveAppearance}
          onApplied={(cfg) => onAppearanceApplied?.(cfg)}
          onOfficeUpdated={onOfficeUpdated}
          onRefreshUser={onRefreshUser}
          onToast={onToast}
        />
      )}

      {tab === "printTheme" && (
        <PrintThemeStudioTab
          currentUser={currentUser}
          office={office}
          onToast={onToast}
        />
      )}

      {tab === "brandingContent" && isOwnerOrManager && (
        <BrandingContentTab
          currentUser={currentUser}
          office={office}
          onOfficeUpdated={onOfficeUpdated}
          onToast={onToast}
        />
      )}

      {tab === "qr" && (
        <QrSettingsTab
          currentUser={currentUser}
          office={office}
          onOfficeUpdated={onOfficeUpdated}
          onToast={onToast}
        />
      )}

      {tab === "security" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center gap-2 font-bold text-[#0F2933] mb-4">
              <KeyRound className="w-4 h-4 text-[#0F766E]" />
              <span>{t("تغيير كلمة المرور", "Change Password")}</span>
            </div>
            <form onSubmit={handleChangePassword} className="space-y-3.5">
              <Field label={t("كلمة المرور الحالية", "Current Password")} required>
                <input
                  type="password"
                  required
                  dir="ltr"
                  className={INPUT_CLS}
                  value={pwForm.currentPassword}
                  onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
                />
              </Field>
              <Field label={t("كلمة المرور الجديدة (10 أحرف فأكثر)", "New Password (min 10 chars)")} required>
                <input
                  type="password"
                  required
                  minLength={10}
                  dir="ltr"
                  className={INPUT_CLS}
                  value={pwForm.newPassword}
                  onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
                />
              </Field>
              <Field label={t("تأكيد كلمة المرور الجديدة", "Confirm New Password")} required>
                <input
                  type="password"
                  required
                  minLength={10}
                  dir="ltr"
                  className={INPUT_CLS}
                  value={pwForm.confirmPassword}
                  onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })}
                />
              </Field>
              <button type="submit" className={`${BTN_PRIMARY} w-full`}>
                {t("تحديث كلمة المرور وإنهاء جميع الجلسات", "Change Password & Revoke Sessions")}
              </button>
            </form>
          </section>

          <div className="lg:col-span-7 space-y-5">
            {/* Auto-Logout Idle Timeout Control */}
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center gap-2 font-bold text-[#0F2933]">
                <Clock className="w-4 h-4 text-[#0F766E]" />
                <span>{t("مدة الخمول التلقائي (تسجيل الخروج الآلي)", "Auto-Logout Idle Timeout")}</span>
              </div>
              <p className="text-xs text-slate-500">
                {t(
                  "يتم إنهاء الجلسة تلقائياً بعد انقضاء المدة المحددة دون نشاط لحماية بيانات المكتب، ويمكن ضبطها أو تعطيلها هنا.",
                  "Automatically locks and signs out your session after inactivity for data security."
                )}
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {IDLE_TIMEOUT_OPTIONS.map((opt) => {
                  const selected = idleMinutes === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={savingIdle}
                      onClick={() => void handleSaveIdleTimeout(opt.value)}
                      className={`min-h-[40px] sm:min-h-0 last:odd:col-span-2 sm:last:odd:col-span-1 px-3 py-2 rounded-xl sm:rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                        selected
                          ? "bg-[#0F766E] text-white border-[#0F766E]"
                          : "bg-white text-[#0F2933] border-slate-200 hover:border-[#0F766E]"
                      }`}
                    >
                      {lang === "ar" ? opt.ar : opt.en}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Active Sessions with Clean Device & Browser Parsing */}
            <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2.5 mb-4">
                <div className="flex items-center gap-2 font-bold text-[#0F2933]">
                  <Laptop className="w-4 h-4 text-[#0F766E]" />
                  <span>{t("الجلسات النشطة لحسابك", "Active Sessions")}</span>
                </div>
                {sessions.length > 1 && (
                  <button type="button" onClick={handleRevokeOthers} className={`${BTN_SECONDARY} w-full sm:w-auto`}>
                    {t("إنهاء جميع الجلسات الأخرى", "Revoke All Other Sessions")}
                  </button>
                )}
              </div>
              <div className="space-y-2.5">
                {sessions.map((s) => {
                  const parsedDevice = parseUserAgentLabel(s.userAgent, lang);
                  const DeviceIcon =
                    parsedDevice.deviceType === "mobile"
                      ? Smartphone
                      : parsedDevice.deviceType === "tablet"
                        ? Tablet
                        : Laptop;
                  return (
                    <div
                      key={s.id}
                      className="border border-slate-200 rounded-lg p-3.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="p-2 rounded-lg bg-slate-50 border border-slate-200 shrink-0 text-[#0F766E]">
                          <DeviceIcon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-[#0F2933] flex flex-wrap items-center gap-1.5">
                            <span>
                              {s.isCurrent ? t("الجلسة الحالية", "Current Session") : t("جلسة جهاز آخر", "Other Session")}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="font-mono text-slate-500" dir="ltr">
                              {s.ipAddress}
                            </span>
                          </div>
                          <div className="font-semibold text-slate-700 mt-0.5">{parsedDevice.label}</div>
                          <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                            {t("انتهاء الخمول:", "Idle expiry:")} {formatDateTime(s.expiresAt, lang)}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRevokeSession(s.id)}
                        className="text-rose-700 font-semibold hover:underline inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{t("إنهاء", "Revoke")}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
          {isOwnerOrManager && (
            <div className="lg:col-span-12">
              <ManagerSecurityOtpCard
                onOfficeUpdated={onOfficeUpdated}
                onFeedback={(msg, tone) => onToast(tone, msg)}
              />
            </div>
          )}
          {isOwnerOrSupervisor && (
            <div className="lg:col-span-12">
              <SupportAccessOtpCard
                onFeedback={(msg, tone) => onToast(tone === "error" ? "error" : "success", msg)}
              />
            </div>
          )}
        </div>
      )}

      {tab === "notifications" &&
        (isOwnerOrManager ||
          currentUser.permissions?.includes("settings:notifications:manage") ||
          currentUser.permissions?.includes("notifications:settings:manage")) && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-3xl space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-bold text-[#0F2933]">
              <Bell className="w-4 h-4 text-[#0F766E]" />
              <span>{t("إعدادات الإشعارات والصوت وساعات الهدوء", "Notification, Sound & Quiet Hours Settings")}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const nextMuted = !getFinanceAudioMuted();
                  setFinanceAudioMuted(nextMuted);
                  if (!nextMuted) playFinanceNotificationChime();
                  onToast(
                    "info",
                    nextMuted
                      ? t("تم كتم التنبيه الصوتي للإشعارات", "Sound alerts muted")
                      : t("تم تفعيل التنبيه الصوتي للإشعارات", "Sound alerts enabled")
                  );
                }}
                className={BTN_SECONDARY}
              >
                {getFinanceAudioMuted() ? (
                  <VolumeX className="w-4 h-4 text-slate-500" />
                ) : (
                  <Volume2 className="w-4 h-4 text-[#0F766E]" />
                )}
                <span>{getFinanceAudioMuted() ? t("تنبيه صوتي (مكتوم)", "Sound Alert (Muted)") : t("تنبيه صوتي (مفعّل)", "Sound Alert (On)")}</span>
              </button>
              <button
                type="button"
                disabled={testingNotif}
                onClick={() => void handleSendTestNotification()}
                className={BTN_SECONDARY}
              >
                <Volume2 className="w-4 h-4 text-[#0F766E]" />
                <span>
                  {testingNotif
                    ? t("جارٍ الإرسال...", "Sending...")
                    : t("إرسال إشعار تجريبي (صوت + تنبيه)", "Send Test Notification (Sound + Alert)")}
                </span>
              </button>
            </div>
          </div>

          <form onSubmit={handleSavePrefs} className="space-y-5 text-sm">
            <div className="space-y-3">
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prefs.inApp}
                  onChange={(e) => setPrefs({ ...prefs, inApp: e.target.checked })}
                />
                <span className="font-semibold text-[#0F2933]">{t("إشعارات داخل النظام", "In-App Notifications")}</span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prefs.consentGiven}
                  onChange={(e) =>
                    setPrefs({
                      ...prefs,
                      consentGiven: e.target.checked,
                      whatsapp: e.target.checked ? prefs.whatsapp : false,
                      sms: e.target.checked ? prefs.sms : false,
                    })
                  }
                />
                <span className="font-semibold text-[#0F2933]">
                  {t(
                    "الموافقة على استلام التنبيهات الخارجية (سحب الموافقة يوقف واتساب والرسائل النصية فوراً)",
                    "External Notification Consent"
                  )}
                </span>
              </label>
              <div className="grid grid-cols-2 gap-3 ps-6">
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!prefs.consentGiven}
                    checked={prefs.whatsapp}
                    onChange={(e) => setPrefs({ ...prefs, whatsapp: e.target.checked })}
                  />
                  <span>{t("واتساب", "WhatsApp")}</span>
                </label>
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!prefs.consentGiven}
                    checked={prefs.sms}
                    onChange={(e) => setPrefs({ ...prefs, sms: e.target.checked })}
                  />
                  <span>{t("رسالة نصية", "SMS")}</span>
                </label>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200">
              <div className="text-xs font-bold text-[#0F2933] mb-3">
                {t("تفضيلات الإشعارات حسب القسم", "Per-Module Notification Preferences")}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {MODULE_NOTIFICATION_ITEMS.map((mod) => (
                  <label
                    key={mod.key}
                    className="border border-slate-200 rounded-lg px-3 py-2.5 flex items-center justify-between gap-2 text-xs cursor-pointer"
                  >
                    <span className="font-semibold text-[#0F2933]">{t(mod.ar, mod.en)}</span>
                    <input
                      type="checkbox"
                      checked={isModuleEnabled(mod.key)}
                      onChange={(e) =>
                        setPrefs({
                          ...prefs,
                          modulePreferences: {
                            ...(prefs.modulePreferences || {}),
                            [mod.key]: e.target.checked,
                          },
                        })
                      }
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <Field label={t("بداية ساعات الهدوء", "Quiet Hours Start")}>
                <input
                  type="time"
                  dir="ltr"
                  className={`${INPUT_CLS} font-mono`}
                  value={prefs.quietHoursStart}
                  onChange={(e) => setPrefs({ ...prefs, quietHoursStart: e.target.value })}
                />
              </Field>
              <Field label={t("نهاية ساعات الهدوء", "Quiet Hours End")}>
                <input
                  type="time"
                  dir="ltr"
                  className={`${INPUT_CLS} font-mono`}
                  value={prefs.quietHoursEnd}
                  onChange={(e) => setPrefs({ ...prefs, quietHoursEnd: e.target.value })}
                />
              </Field>
            </div>

            <button type="submit" className={BTN_TEAL}>
              {t("حفظ التفضيلات", "Save Preferences")}
            </button>
          </form>
        </div>
      )}
      {tab === "notifications" && (
        <div className="mt-4">
          <DesktopPushSettingsCard onToast={onToast} />
        </div>
      )}

      {tab === "closure" && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-2xl space-y-4">
          <div className="flex items-center gap-2 font-bold text-[#0F2933]">
            <ShieldAlert className="w-4 h-4 text-rose-700" />
            <span>{t("طلب إغلاق الحساب (فترة تهدئة 7 أيام)", "Account Closure Request (7-Day Cooling Off)")}</span>
          </div>
          {currentUser.isOfficeOwner ? (
            <InlineAlert tone="danger" title={t("حماية Last-Owner Invariant مفعلة", "Last-Owner Invariant Active")}>
              {t(
                "بصفتك مالك المكتب الحالي، حسابك محمي بقاعدة Last-Owner Invariant ولا يمكن إغلاقه من الواجهة التشغيلية.",
                "As current Office Owner, your account is protected by the Last-Owner Invariant and cannot be closed from the operational UI."
              )}
            </InlineAlert>
          ) : (
            <form onSubmit={handleCloseRequest} className="space-y-4">
              <Field label={t("سبب طلب الإغلاق", "Closure Reason")}>
                <textarea
                  rows={2}
                  className={INPUT_CLS}
                  value={closeForm.reason}
                  onChange={(e) => setCloseForm({ ...closeForm, reason: e.target.value })}
                />
              </Field>
              <Field label={t("تأكيد كلمة المرور الحالية", "Confirm Current Password")} required>
                <input
                  type="password"
                  required
                  dir="ltr"
                  className={INPUT_CLS}
                  value={closeForm.currentPassword}
                  onChange={(e) => setCloseForm({ ...closeForm, currentPassword: e.target.value })}
                />
              </Field>
              <button type="submit" className={BTN_DANGER}>
                {t("تقديم طلب إغلاق الحساب", "Submit Closure Request")}
              </button>
            </form>
          )}
          {closureRequests.length > 0 && (
            <div className="pt-4 border-t border-slate-200 space-y-2">
              {closureRequests.map((c) => (
                <div key={c.id} className="border border-slate-200 rounded-lg p-3 text-xs flex justify-between">
                  <div>
                    <div className="font-semibold text-[#0F2933]">{c.reason || t("بدون سبب محدد", "No reason specified")}</div>
                    <div className="text-slate-500 mt-0.5">
                      {t("انتهاء التهدئة:", "Cooling-off ends:")} {formatDateTime(c.coolingOffEnds, lang)}
                    </div>
                  </div>
                  <StatusText status={c.status} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "serviceHub" && isOwnerOrManager && (
        <ServiceHubTab onOfficeUpdated={onOfficeUpdated} onToast={onToast} />
      )}

      {tab === "backup" && currentUser.isOfficeOwner && (
        <BackupRestoreTab
          onOfficeUpdated={onOfficeUpdated}
          onRefreshUser={onRefreshUser}
          onToast={onToast}
        />
      )}

      {tab === "governance" && (
        <div className="space-y-6">
          {currentUser.isOfficeOwner && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-2xl">
              <div className="flex items-center gap-2 font-bold text-[#0F2933] mb-2">
                <Crown className="w-4 h-4 text-[#C9A227]" />
                <span>{t("حوكمة ملكية المكتب", "Office Ownership Governance")}</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {t(
                  "ملكية المكتب ثابتة ومحمية سيادياً ولا يمكن نقلها من الواجهة التشغيلية.",
                  "Office ownership is fixed and sovereign-protected from the operational UI."
                )}
              </p>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Filter className="w-4 h-4 text-[#0F766E]" />
                <h3 className="text-sm font-bold text-[#0F2933]">
                  {t("مراقبة مفاتيح منع التكرار (Idempotency-Key Records)", "Idempotency-Key Protection Monitor")}
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(["ALL", "COMPLETED", "FAILED"] as const).map((statusKey) => (
                  <button
                    key={statusKey}
                    type="button"
                    onClick={() => setIdemFilter(statusKey)}
                    className={`px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer ${
                      idemFilter === statusKey
                        ? "bg-teal-700 text-white border-teal-700 shadow-sm"
                        : "bg-white text-slate-700 border-slate-200 hover:bg-teal-50 hover:border-teal-200"
                    }`}
                  >
                    {statusKey === "ALL" ? t("الكل", "All") : statusKey}
                  </button>
                ))}

                {currentUser.isOfficeOwner && (
                  <button
                    type="button"
                    onClick={() => setPurgeConfirmOpen(true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-semibold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t("تنظيف السجلات المنتهية (+30 يوم)", "Purge Expired (>30d)")}</span>
                  </button>
                )}
              </div>
            </div>

            {filteredIdempotency.length === 0 ? (
              <div className="text-xs text-slate-500">
                {t(
                  "لا توجد عمليات محمية مطابقة للتصفية الحالية.",
                  "No idempotent operations matching the active filter."
                )}
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="text-start px-3 py-2">Idempotency-Key</th>
                        <th className="text-start px-3 py-2">{t("نقطة النهاية", "Endpoint")}</th>
                        <th className="text-start px-3 py-2">{t("الحالة", "Status")}</th>
                        <th className="text-start px-3 py-2">{t("التوقيت", "Timestamp")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredIdempotency.map((rec) => (
                        <tr key={`${rec.userId || ""}:${rec.endpoint}:${rec.key}`}>
                          <td className="px-3 py-2 font-mono text-[#0F2933]" dir="ltr">
                            {rec.key.slice(0, 18)}…
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-600" dir="ltr">
                            {rec.endpoint}
                          </td>
                          <td className="px-3 py-2 font-mono font-semibold">
                            <span
                              className={
                                rec.status === "COMPLETED"
                                  ? "text-emerald-700"
                                  : rec.status === "FAILED"
                                    ? "text-rose-700"
                                    : "text-amber-700"
                              }
                            >
                              {rec.status}
                            </span>
                            {rec.offlineSynced && (
                              <span className="ms-2 inline-block px-1.5 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 font-sans text-[10px] font-semibold">
                                {t("مزامنة محلية", "Offline Synced")}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-slate-500 tabular-nums">
                            {formatDateTime(rec.createdAt, lang)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Responsive Mobile Cards */}
                <div className="md:hidden space-y-2.5">
                  {filteredIdempotency.map((rec) => (
                    <div
                      key={`${rec.userId || ""}:${rec.endpoint}:${rec.key}`}
                      className="border border-slate-200 rounded-lg p-3 text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-[#0F2933]" dir="ltr">
                          {rec.key.slice(0, 16)}…
                        </span>
                        <span
                          className={`font-mono font-bold ${
                            rec.status === "COMPLETED"
                              ? "text-emerald-700"
                              : rec.status === "FAILED"
                                ? "text-rose-700"
                                : "text-amber-700"
                          }`}
                        >
                          {rec.status}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-600 break-all" dir="ltr">
                        {rec.endpoint}
                      </div>
                      <div className="text-[11px] text-slate-400 tabular-nums">
                        {formatDateTime(rec.createdAt, lang)}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          <ConfirmDialog
            open={purgeConfirmOpen}
            onClose={() => !purgingIdem && setPurgeConfirmOpen(false)}
            onConfirm={handlePurgeExpiredIdempotency}
            title={t("تنظيف سجلات منع التكرار المنتهية", "Purge Expired Idempotency Records")}
            message={t(
              "سيتم حذف سجلات مفاتيح منع التكرار الأقدم من 30 يوماً فقط مع توثيق العملية في سجل التدقيق.",
              "Only idempotency records older than 30 days will be purged and recorded in the audit log."
            )}
            confirmLabel={t("تنظيف السجلات (+30 يوم)", "Purge Expired Records")}
            loading={purgingIdem}
          />
        </div>
      )}
    </div>
  );
}
