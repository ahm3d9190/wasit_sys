import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownUp,
  Bell,
  CheckCheck,
  ExternalLink,
  Volume2,
  VolumeX,
  AlertTriangle,
  Clock,
  Sparkles,
  Check,
  Lock,
  X,
} from "lucide-react";
import { apiRequest, isOfflineQueuedError } from "../lib/api.ts";
import type { SectionKey } from "../i18n.tsx";
import { canAccessSection, type NavigationFilter } from "../lib/navFocus.ts";
import { scrollAndFocusTarget } from "../lib/navigationFocus.ts";
import { extractEntityTargetFromText, jumpToEntity } from "./ui/EntityJumpLink.tsx";
import type { InAppNotification, ModuleVisibilityMap, NotificationActionTarget } from "../shared/types";
import { wasitSoundEngine, type SoundEngineSnapshot } from "../core/notifications/soundEngine";
import {
  getNotificationCategoryLabelAr,
  sanitizeArabicNotificationText,
} from "../core/notifications/arabicLabels";

interface NotificationBellDropdownProps {
  unreadCount: number;
  recentNotifications: InAppNotification[];
  activeSection: SectionKey;
  visibility?: ModuleVisibilityMap | null;
  lang: "ar" | "en";
  onNavigate: (section: SectionKey, filter?: NavigationFilter) => void;
  onRefreshNotifications: () => Promise<void> | void;
  onToast: (type: "success" | "error" | "info", msg: string) => void;
}

export function NotificationBellDropdown({
  unreadCount,
  recentNotifications,
  activeSection,
  visibility,
  lang,
  onNavigate,
  onRefreshNotifications,
  onToast,
}: NotificationBellDropdownProps) {
  const [open, setOpen] = useState(false);
  const [soundState, setSoundState] = useState<SoundEngineSnapshot>(() =>
    wasitSoundEngine.getSnapshot()
  );
  const [busyAll, setBusyAll] = useState(false);
  const [notifFilter, setNotifFilter] = useState<"all" | "unread">("all");
  const [notifView, setNotifView] = useState<"detailed" | "compact">(() => {
    try {
      return localStorage.getItem("wasit_notif_view") === "compact" ? "compact" : "detailed";
    } catch {
      return "detailed";
    }
  });
  const [notifSort, setNotifSort] = useState<"newest" | "oldest">(() => {
    try {
      return localStorage.getItem("wasit_notif_sort") === "oldest" ? "oldest" : "newest";
    } catch {
      return "newest";
    }
  });
  const containerRef = useRef<HTMLDivElement>(null);

  const toggleNotifView = (v: "detailed" | "compact") => {
    setNotifView(v);
    try {
      localStorage.setItem("wasit_notif_view", v);
    } catch {
      // ignore
    }
  };

  const toggleNotifSort = () => {
    setNotifSort((prev) => {
      const next = prev === "newest" ? "oldest" : "newest";
      try {
        localStorage.setItem("wasit_notif_sort", next);
      } catch {
        // ignore
      }
      return next;
    });
  };

  const displayNotifications = useMemo(() => {
    const base =
      notifFilter === "unread"
        ? recentNotifications.filter((n) => !n.isRead)
        : recentNotifications;
    const sorted = [...base].sort((a, b) => {
      const diff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      return notifSort === "newest" ? diff : -diff;
    });
    return sorted.slice(0, 8);
  }, [recentNotifications, notifFilter, notifSort]);

  const getDayLabel = (iso: string) => {
    const ds = new Date(iso).toISOString().slice(0, 10);
    const todayStr = new Date().toISOString().slice(0, 10);
    const yestStr = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    if (ds === todayStr) return lang === "ar" ? "اليوم" : "Today";
    if (ds === yestStr) return lang === "ar" ? "أمس" : "Yesterday";
    return lang === "ar" ? "أقدم" : "Earlier";
  };

  useEffect(() => {
    return wasitSoundEngine.subscribe(setSoundState);
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  const handleToggleSound = () => {
    if (soundState.enforcedByOffice && soundState.enabled) {
      onToast(
        "info",
        lang === "ar"
          ? "سياسة المكتب تفرض تفعيل صوت الإشعارات — يمكنك التحكم بمستوى الصوت من شريط الصوت."
          : "Office policy enforces notification audio — adjust the volume slider as needed."
      );
      return;
    }
    const next = !soundState.enabled;
    wasitSoundEngine.setEnabled(next);
    if (next) {
      wasitSoundEngine.playChime("standard", { force: true });
    }
  };

  const handleVolumeChange = (val: number) => {
    wasitSoundEngine.setVolume(val);
  };

  const handleTestSound = () => {
    wasitSoundEngine.unlockAudio();
    wasitSoundEngine.playChime("standard", { force: true });
  };

  const handleMarkRead = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    try {
      await apiRequest(`/notifications/${id}/read`, { method: "POST" });
      await onRefreshNotifications();
    } catch {
      // ignore transient error
    }
  };

  const handleMarkAllRead = async () => {
    setBusyAll(true);
    try {
      await apiRequest("/notifications/read-all", { method: "POST" });
      await onRefreshNotifications();
      onToast("success", lang === "ar" ? "تم تحديد جميع الإشعارات كمقروءة" : "All notifications marked read");
    } catch (err) {
      if (isOfflineQueuedError(err)) {
        onToast("info", err.message);
      } else {
        onToast("error", lang === "ar" ? "تعذر تحديث حالة الإشعارات" : "Failed to mark all as read");
      }
    } finally {
      setBusyAll(false);
    }
  };

  const handleOpenNotification = async (n: InAppNotification) => {
    if (!n.isRead) {
      void apiRequest(`/notifications/${n.id}/read`, { method: "POST" })
        .then(() => onRefreshNotifications())
        .catch((err) => {
          if (isOfflineQueuedError(err)) {
            onToast("info", err.message);
          }
        });
    }
    const target: NotificationActionTarget | undefined = n.actionTarget;
    const targetSection = (target?.section || n.linkedSection || "notifications") as SectionKey;
    setOpen(false);
    if (visibility && !canAccessSection(visibility, targetSection)) {
      onToast(
        "error",
        lang === "ar"
          ? "ليس لديك صلاحية للوصول إلى هذا القسم"
          : "You do not have permission to access this section"
      );
      return;
    }
    if (target?.section) {
      const filter: NavigationFilter = {};
      if (target.tab) filter.tab = target.tab;
      if (target.highlight) filter.highlight = target.highlight;
      if (target.requestId) filter.highlight = target.requestId;
      if (target.offerId) filter.highlight = target.offerId;
      onNavigate(
        target.section as SectionKey,
        Object.keys(filter).length > 0 ? filter : undefined
      );
      if (filter.highlight) {
        scrollAndFocusTarget(filter.highlight);
      }
      return;
    }
    const extracted = extractEntityTargetFromText(
      `${n.titleAr || ""} ${n.bodyAr || ""} ${n.titleEn || ""} ${n.bodyEn || ""}`
    );
    if (extracted) {
      jumpToEntity(extracted);
      return;
    }
    onNavigate(targetSection);
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          wasitSoundEngine.unlockAudio();
          setOpen((prev) => !prev);
        }}
        className={`relative w-10 h-10 sm:w-9 sm:h-9 inline-flex items-center justify-center rounded-xl border transition-colors cursor-pointer shrink-0 ${
          activeSection === "notifications" || open
            ? "border-[var(--wasit-secondary,#167D83)] bg-[#F0F8F8] text-[var(--wasit-secondary,#167D83)]"
            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-200"
        }`}
        aria-label={lang === "ar" ? "مركز الإشعارات والصوت" : "Notifications & Audio"}
        aria-expanded={open}
        data-tooltip={lang === "ar" ? "مركز الإشعارات الذكية والتنبيهات" : "Smart Notifications & Alerts"}
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -end-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold font-mono flex items-center justify-center tabular-nums shadow-sm ring-2 ring-white dark:ring-slate-900">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          dir={lang === "ar" ? "rtl" : "ltr"}
          className="win11-glass-popover wasit-popover-enter fixed inset-x-3 top-14 w-auto max-w-none max-h-[calc(100dvh-5.5rem)] flex flex-col sm:absolute sm:inset-x-auto sm:top-full sm:mt-2 sm:end-0 sm:w-[390px] sm:max-w-[calc(100vw-24px)] sm:max-h-[82vh] z-50 overflow-hidden"
        >
          {/* Header */}
          <div className="px-3.5 sm:px-4 py-3 bg-gradient-to-l from-[#0f2933] to-[#17243A] text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <Bell className="w-4 h-4 text-[var(--wasit-accent,#D69A36)] shrink-0" />
              <span className="text-xs font-bold truncate">
                {lang === "ar" ? "الإشعارات الذكية" : "Smart Notifications"}
              </span>
              {unreadCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-bold font-mono tabular-nums shrink-0">
                  {unreadCount}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {unreadCount > 0 && (
                <button
                  type="button"
                  disabled={busyAll}
                  onClick={handleMarkAllRead}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-white/85 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>{lang === "ar" ? "قراءة الكل" : "Read all"}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={lang === "ar" ? "إغلاق الإشعارات" : "Close notifications"}
                className="sm:hidden p-1 rounded-lg text-white/75 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Audio & Volume Control Bar */}
          <div className="px-3.5 sm:px-4 py-2.5 bg-slate-50 border-b border-slate-200 space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleToggleSound}
                className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-lg border transition-colors cursor-pointer ${
                  soundState.enabled && soundState.volume > 0
                    ? "bg-[#F0F8F8] border-[var(--wasit-secondary,#167D83)]/30 text-[var(--wasit-secondary,#167D83)]"
                    : "bg-white border-slate-200 text-slate-500"
                }`}
              >
                {soundState.enabled && soundState.volume > 0 ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
                <span>
                  {soundState.enabled
                    ? lang === "ar"
                      ? "الصوت التلقائي مفعّل"
                      : "Audio Alerts On"
                    : lang === "ar"
                      ? "الصوت مكتوم"
                      : "Audio Muted"}
                </span>
                {soundState.enforcedByOffice && (
                  <Lock className="w-3 h-3 text-[var(--wasit-accent,#D69A36)]" />
                )}
              </button>

              <button
                type="button"
                onClick={handleTestSound}
                className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[#17243A] hover:border-[var(--wasit-secondary,#167D83)] hover:text-[var(--wasit-secondary,#167D83)] transition-colors cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5 text-[var(--wasit-secondary,#167D83)]" />
                <span>{lang === "ar" ? "اختبار الصوت" : "Test Sound"}</span>
              </button>
            </div>

            {/* Volume Slider (0% - 100%) */}
            <div className="flex items-center gap-2.5">
              <span className="text-[11px] font-semibold text-slate-600 shrink-0">
                {lang === "ar" ? "مستوى الصوت" : "Volume"}
              </span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={soundState.volume}
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                onMouseUp={() => {
                  if (soundState.volume > 0) {
                    wasitSoundEngine.playChime("standard", { force: true });
                  }
                }}
                onTouchEnd={() => {
                  if (soundState.volume > 0) {
                    wasitSoundEngine.playChime("standard", { force: true });
                  }
                }}
                aria-label={lang === "ar" ? "مستوى صوت الإشعارات" : "Notification Volume"}
                className="flex-1 h-1.5 accent-[var(--wasit-secondary,#167D83)] bg-slate-200 rounded-lg cursor-pointer"
              />
              <span
                dir="ltr"
                className="text-[11px] font-bold font-mono tabular-nums text-[var(--wasit-text,#0F2933)] w-9 text-end shrink-0"
              >
                {soundState.volume}%
              </span>
            </div>
          </div>

          {/* Notification Filter, View Style & Sort Toolbar */}
          <div className="px-3 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-1.5 text-[10px] shrink-0">
            <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setNotifFilter("all")}
                className={`px-2 py-0.5 rounded font-bold cursor-pointer ${
                  notifFilter === "all" ? "bg-teal-700 text-white shadow-sm" : "text-slate-600"
                }`}
              >
                {lang === "ar" ? "الكل" : "All"}
              </button>
              <button
                type="button"
                onClick={() => setNotifFilter("unread")}
                className={`px-2 py-0.5 rounded font-bold cursor-pointer ${
                  notifFilter === "unread" ? "bg-teal-700 text-white shadow-sm" : "text-slate-600"
                }`}
              >
                {lang === "ar" ? "غير مقروء" : "Unread"}
              </button>
            </div>

            <div className="flex items-center gap-1">
              <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5">
                <button
                  type="button"
                  onClick={() => toggleNotifView("detailed")}
                  className={`px-2 py-0.5 rounded font-bold cursor-pointer transition-colors ${
                    notifView === "detailed" ? "bg-teal-700 text-white shadow-sm" : "text-slate-600 hover:text-teal-800"
                  }`}
                >
                  {lang === "ar" ? "مفصّل" : "Detailed"}
                </button>
                <button
                  type="button"
                  onClick={() => toggleNotifView("compact")}
                  className={`px-2 py-0.5 rounded font-bold cursor-pointer transition-colors ${
                    notifView === "compact" ? "bg-teal-700 text-white shadow-sm" : "text-slate-600 hover:text-teal-800"
                  }`}
                >
                  {lang === "ar" ? "مضغوط" : "Compact"}
                </button>
              </div>
              <button
                type="button"
                onClick={toggleNotifSort}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 font-bold text-slate-700 cursor-pointer"
                title={lang === "ar" ? "تبديل الترتيب" : "Toggle Sort"}
              >
                <ArrowDownUp className="w-3 h-3 text-[#167D83]" />
                <span>
                  {notifSort === "newest"
                    ? lang === "ar"
                      ? "الأحدث"
                      : "Newest"
                    : lang === "ar"
                      ? "الأقدم"
                      : "Oldest"}
                </span>
              </button>
            </div>
          </div>

          {/* Latest Notifications List */}
          <div className="flex-1 min-h-0 sm:max-h-[320px] overflow-y-auto divide-y divide-slate-100">
            {displayNotifications.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-500">
                {notifFilter === "unread"
                  ? lang === "ar"
                    ? "لا توجد إشعارات غير مقروءة"
                    : "No unread notifications"
                  : lang === "ar"
                    ? "لا توجد إشعارات حديثة حالياً"
                    : "No recent notifications right now"}
              </div>
            ) : (
              displayNotifications.map((n, idx) => {
                const isUrgent =
                  n.priority === "URGENT" ||
                  n.priority === "HIGH" ||
                  n.category === "DELAY_ALERT";
                const isReminder = n.category === "REMINDER";
                const dayLabel = getDayLabel(n.createdAt);
                const prevDayLabel = idx > 0 ? getDayLabel(displayNotifications[idx - 1].createdAt) : null;
                const showDayHeader = notifView === "detailed" && dayLabel !== prevDayLabel;

                return (
                  <React.Fragment key={n.id}>
                    {showDayHeader && (
                      <div className="px-4 py-1 bg-slate-100/80 text-[10px] font-bold text-slate-600">
                        {dayLabel}
                      </div>
                    )}
                    <div
                      onClick={() => void handleOpenNotification(n)}
                      className={`${notifView === "compact" ? "px-3 py-2" : "px-4 py-3"} cursor-pointer transition-colors hover:bg-slate-50 ${
                        !n.isRead ? "bg-[#F0F8F8]/60" : "bg-white"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {isUrgent ? (
                              <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                            ) : isReminder ? (
                              <Clock className="w-3.5 h-3.5 text-[#B87D1E] shrink-0" />
                            ) : (
                              <Sparkles className="w-3.5 h-3.5 text-[var(--wasit-secondary,#167D83)] shrink-0" />
                            )}
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                              {getNotificationCategoryLabelAr(n.category, n.isSystemSmartAlert)}
                            </span>
                            {!n.isRead && (
                              <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                            )}
                          </div>
                          <div className="text-xs font-bold text-[#17243A] mt-1 leading-snug line-clamp-1">
                            {lang === "ar"
                              ? sanitizeArabicNotificationText(n.titleAr)
                              : n.titleEn || sanitizeArabicNotificationText(n.titleAr)}
                          </div>
                          {notifView === "detailed" && (
                            <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-2 leading-relaxed">
                              {lang === "ar"
                                ? sanitizeArabicNotificationText(n.bodyAr)
                                : n.bodyEn || sanitizeArabicNotificationText(n.bodyAr)}
                            </p>
                          )}
                          <div
                            dir="ltr"
                            className="text-[10px] text-slate-400 font-mono tabular-nums mt-1 text-end"
                          >
                            {new Date(n.createdAt).toLocaleString(lang === "ar" ? "ar-SA-u-nu-latn" : "en-US")}
                          </div>
                        </div>
                        {!n.isRead && (
                          <button
                            type="button"
                            onClick={(e) => void handleMarkRead(n.id, e)}
                            title={lang === "ar" ? "تحديد كمقروء" : "Mark as read"}
                            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-[var(--wasit-secondary,#167D83)] hover:border-[var(--wasit-secondary,#167D83)] shrink-0 cursor-pointer"
                          >
                            <Check className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </React.Fragment>
                );
              })
            )}
          </div>

          {/* Footer */}
          <div className="px-3.5 sm:px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onNavigate("notifications");
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--wasit-primary,#17243A)] hover:opacity-95 text-white text-xs font-bold transition-opacity cursor-pointer"
            >
              <span>
                {lang === "ar"
                  ? "فتح مركز الإشعارات والتذكيرات الكامل"
                  : "Open Full Notifications Center"}
              </span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
