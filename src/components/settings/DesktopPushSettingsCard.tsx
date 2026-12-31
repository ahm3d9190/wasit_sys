import React, { useCallback, useEffect, useState } from "react";
import {
  BellRing,
  BellOff,
  CheckCircle2,
  AlertTriangle,
  Laptop,
  Send,
  Trash2,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { useI18n } from "../../i18n.tsx";
import {
  disableCurrentDesktopPushDevice,
  enableDesktopPushOnUserGesture,
  fetchPushClientStatus,
  removeDesktopPushDeviceById,
  sendDesktopPushTestNotification,
  type PushClientStatus,
} from "../../lib/webPushClient.ts";
import { BTN_SECONDARY, BTN_TEAL } from "../ui.tsx";

interface DesktopPushSettingsCardProps {
  onToast: (type: "success" | "error" | "info", msg: string) => void;
}

export function DesktopPushSettingsCard({ onToast }: DesktopPushSettingsCardProps) {
  const { t } = useI18n();
  const [status, setStatus] = useState<PushClientStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [lastResultMsg, setLastResultMsg] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchPushClientStatus();
      setStatus(data);
    } catch {
      onToast(
        "error",
        t("تعذر التحقق من حالة إشعارات سطح المكتب", "Failed to load desktop push status")
      );
    } finally {
      setLoading(false);
    }
  }, [onToast, t]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleToggle = async () => {
    if (!status || busy) return;
    setBusy(true);
    setLastResultMsg(null);
    try {
      if (status.currentDeviceSubscribed) {
        await disableCurrentDesktopPushDevice();
        onToast(
          "info",
          t("تم إيقاف إشعارات سطح المكتب على هذا الجهاز", "Desktop notifications disabled on this device")
        );
      } else {
        const res = await enableDesktopPushOnUserGesture();
        if (res.ok) {
          onToast(
            "success",
            t("تم تفعيل إشعارات سطح المكتب بنجاح", "Desktop notifications enabled")
          );
        } else {
          const reasonMap: Record<string, string> = {
            UNSUPPORTED: t(
              "هذا المتصفح لا يدعم إشعارات سطح المكتب (Web Push).",
              "This browser does not support Web Push notifications."
            ),
            VAPID_UNCONFIGURED: t(
              "مفاتيح VAPID غير مضبوطة على الخادم بعد (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY).",
              "VAPID keys are not configured on the server yet."
            ),
            DISABLED_GLOBALLY: t(
              "إشعارات سطح المكتب معطلة حالياً من إعدادات الإدارة.",
              "Desktop push notifications are currently disabled by admin."
            ),
            DENIED: t(
              "تم رفض إذن الإشعارات في المتصفح. يمكنك إعادة تفعيله من إعدادات الموقع بجانب شريط العنوان.",
              "Notification permission was denied. Re-enable it in your browser site settings."
            ),
            DISMISSED: t(
              "لم تتم الموافقة على إذن الإشعارات.",
              "Notification permission request was dismissed."
            ),
            INCOGNITO_BLOCKED: t(
              "يبدو أنك تستخدم وضع التصفح المتخفي الذي يمنع إشعارات Web Push.",
              "Incognito/private mode may block Web Push notifications."
            ),
            SUBSCRIBE_FAILED: t(
              "تعذر تسجيل الاشتراك في خدمة إشعارات المتصفح.",
              "Failed to subscribe to browser push service."
            ),
          };
          const msg = reasonMap[res.reason || "SUBSCRIBE_FAILED"] || reasonMap.SUBSCRIBE_FAILED;
          setLastResultMsg(msg);
          onToast("error", msg);
        }
      }
      await loadStatus();
    } catch {
      onToast(
        "error",
        t("حدث خطأ أثناء تحديث اشتراك الإشعارات", "Error updating push subscription")
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSendTest = async () => {
    setTesting(true);
    setLastResultMsg(null);
    try {
      const res = await sendDesktopPushTestNotification();
      setLastResultMsg(res.message);
      onToast(res.result && res.result.push.sent > 0 ? "success" : "info", res.message);
      await loadStatus();
    } catch {
      onToast(
        "error",
        t("تعذر إرسال الإشعار الاختباري", "Failed to send test notification")
      );
    } finally {
      setTesting(false);
    }
  };

  const handleRemoveDevice = async (id: string) => {
    try {
      await removeDesktopPushDeviceById(id);
      onToast("info", t("تم حذف الجهاز من قائمة الإشعارات", "Device removed from push notifications"));
      await loadStatus();
    } catch {
      onToast("error", t("تعذر حذف الجهاز", "Failed to remove device"));
    }
  };

  const renderPermissionBadge = () => {
    if (!status || !status.browserSupported) {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
          <BellOff className="w-3.5 h-3.5" />
          {t("غير مدعوم بالمتصفح", "Unsupported")}
        </span>
      );
    }
    if (status.permission === "granted" && status.currentDeviceSubscribed) {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
          <CheckCircle2 className="w-3.5 h-3.5" />
          {t("مسموح ومفعّل على هذا الجهاز", "Granted & Active")}
        </span>
      );
    }
    if (status.permission === "granted") {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-teal-50 text-teal-700 border border-teal-200">
          <BellRing className="w-3.5 h-3.5" />
          {t("مسموح بالمتصفح — غير مسجل", "Granted — Not Subscribed")}
        </span>
      );
    }
    if (status.permission === "denied") {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
          <ShieldAlert className="w-3.5 h-3.5" />
          {t("مرفوض في المتصفح", "Denied")}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
        <AlertTriangle className="w-3.5 h-3.5" />
        {t("بانتظار التفعيل", "Not Enabled")}
      </span>
    );
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 max-w-3xl space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 font-bold text-[#0F2933]">
            <BellRing className="w-4 h-4 text-[#0F766E]" />
            <span>
              {t("إشعارات سطح المكتب الخارجية (مثل Chrome / واتساب)", "External Desktop Push Notifications")}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            {t(
              "تظهر التنبيهات كإشعارات نظام خارج المتصفح حتى عند تصغير التبويب أو إغلاق نافذة النظام (مع بقاء المتصفح نشطاً). لن نطلب الإذن إلا عند ضغطك على التفعيل.",
              "OS-level alerts even when the tab is minimized or closed while the browser runs. Permission is only requested on your click."
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadStatus()}
          className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 cursor-pointer"
          title={t("تحديث الحالة", "Refresh status")}
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {/* State Badges */}
      <div className="flex flex-wrap items-center gap-2">
        {renderPermissionBadge()}
        {status?.isIncognitoLikely && (
          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
            <AlertTriangle className="w-3.5 h-3.5" />
            {t("وضع تصفح متخفي محتمل — قد يمنع الإشعارات", "Incognito/Private mode detected")}
          </span>
        )}
        {status && !status.vapidConfigured && (
          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-300">
            {t("بانتظار مفاتيح VAPID على الخادم", "VAPID keys not configured")}
          </span>
        )}
        {status && !status.enabledGlobally && (
          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
            {t("معطّل عالمياً من الإدارة", "Disabled globally by admin")}
          </span>
        )}
      </div>

      {/* Explicit Action Buttons */}
      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        <button
          type="button"
          disabled={loading || busy || !status?.browserSupported}
          onClick={() => void handleToggle()}
          className={status?.currentDeviceSubscribed ? BTN_SECONDARY : BTN_TEAL}
        >
          {status?.currentDeviceSubscribed ? (
            <>
              <BellOff className="w-4 h-4" />
              <span>{busy ? t("جارٍ الإيقاف...", "Disabling...") : t("إيقاف إشعارات سطح المكتب", "Disable Desktop Notifications")}</span>
            </>
          ) : (
            <>
              <BellRing className="w-4 h-4" />
              <span>{busy ? t("جارٍ التفعيل...", "Enabling...") : t("تفعيل إشعارات سطح المكتب", "Enable Desktop Notifications")}</span>
            </>
          )}
        </button>

        <button
          type="button"
          disabled={testing}
          onClick={() => void handleSendTest()}
          className={BTN_SECONDARY}
        >
          <Send className="w-4 h-4 text-[#0F766E]" />
          <span>{testing ? t("جارٍ الإرسال...", "Sending...") : t("إرسال إشعار اختباري", "Send Test Notification")}</span>
        </button>
      </div>

      {lastResultMsg && (
        <div className="text-xs rounded-lg border border-teal-200 bg-teal-50/70 text-[#0F2933] px-3 py-2">
          {lastResultMsg}
        </div>
      )}

      {/* Registered Devices List */}
      {status && status.subscriptions.length > 0 && (
        <div className="pt-3 border-t border-slate-200 space-y-2">
          <div className="text-xs font-bold text-[#0F2933]">
            {t(`الأجهزة المسجّلة لهذا الحساب (${status.subscriptions.length})`, `Registered Devices (${status.subscriptions.length})`)}
          </div>
          <div className="space-y-2">
            {status.subscriptions.map((sub) => (
              <div
                key={sub.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Laptop className="w-4 h-4 text-slate-500 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-semibold text-[#0F2933] truncate">{sub.deviceLabel}</div>
                    <div className="text-[11px] text-slate-500 truncate" dir="ltr">
                      {sub.endpointHost}
                      {sub.lastSuccessAt
                        ? ` • ✓ ${new Date(sub.lastSuccessAt).toLocaleString("ar-SA-u-nu-latn")}`
                        : ""}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRemoveDevice(sub.id)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 border border-rose-200 rounded-lg px-2 py-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t("إزالة", "Remove")}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
