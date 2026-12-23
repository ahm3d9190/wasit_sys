import React, { useCallback, useEffect, useMemo, useState } from "react";
import { LatinDateTimeInput } from "../components/ui/LatinDateTimeInput.tsx";
import {
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Clock,
  ExternalLink,
  RefreshCw,
  Send,
  ShieldCheck,
  AlertTriangle,
  Plus,
  Pause,
  Play,
  VolumeX,
  Volume2,
  Trash2,
  X,
  Edit3,
  Search,
  Settings,
  Repeat,
  UserCheck,
  MessageCircle,
  RotateCcw,
  Ban,
  Sliders,
  Lock,
} from "lucide-react";
import { apiRequest, isOfflineQueuedError } from "../lib/api.ts";
import { scrollAndFocusTarget } from "../lib/navigationFocus.ts";
import { useAutoSync } from "../hooks/useAutoSync.ts";
import type {
  InAppNotification,
  ManualReminder,
  NotificationSystemSettings,
  OutboxMessage,
  PublicUser,
  ReminderLinkedType,
  ReminderPriority,
  ReminderRecurrence,
} from "../shared/types";
import { useI18n, type SectionKey } from "../i18n.tsx";
import type { NavigationFilter } from "../lib/navFocus.ts";
import { BTN_PRIMARY, BTN_SECONDARY, ConfirmDialog, PageHeader } from "../components/ui.tsx";
import { wasitSoundEngine, type SoundEngineSnapshot } from "../core/notifications/soundEngine";
import {
  buildSafeWhatsAppUrl,
  getNotificationCategoryLabelAr,
  getOutboxStatusLabelAr,
  getOutboxTemplateLabelAr,
  getReminderLinkedSection,
  getReminderLinkedTypeLabelAr,
  sanitizeArabicNotificationText,
  translateCodeToArabic,
} from "../core/notifications/arabicLabels";
import { NotificationRulesMatrixPanel } from "../components/settings/NotificationRulesMatrixPanel.tsx";

interface NotificationsViewProps {
  currentUser?: PublicUser | null;
  onNavigate: (section: SectionKey, filter?: NavigationFilter) => void;
  onUnreadChanged: (count: number) => void;
  onToast: (type: "success" | "error" | "info", msg: string) => void;
  onSubViewChange?: (label: string | null) => void;
}

interface LookupOption {
  id: string;
  code: string;
  name: string;
}

interface StaffOption {
  id: string;
  fullName: string;
  roleLabel: string;
}

interface EnrichedOutboxMessage extends OutboxMessage {
  templateLabelAr?: string;
  phoneMasked?: boolean;
}

interface EnrichedNotification extends InAppNotification {
  phoneMasked?: boolean;
}

type CategoryFilterKey =
  | "ALL"
  | "UNREAD"
  | "SLA"
  | "PROCEDURES"
  | "INTERVIEWS"
  | "FINANCE"
  | "REMINDERS";

function toLocalDateTimeInput(iso?: string | null): string {
  const dt = iso ? new Date(iso) : new Date(Date.now() + 2 * 3600_000);
  if (Number.isNaN(dt.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export function NotificationsView({
  currentUser,
  onNavigate,
  onUnreadChanged,
  onToast,
  onSubViewChange,
}: NotificationsViewProps) {
  const { t } = useI18n();
  const [notifications, setNotifications] = useState<EnrichedNotification[]>([]);
  const [snoozedCount, setSnoozedCount] = useState(0);
  const [outbox, setOutbox] = useState<EnrichedOutboxMessage[]>([]);
  const [reminders, setReminders] = useState<ManualReminder[]>([]);
  const [delayedCount, setDelayedCount] = useState(0);
  const [customers, setCustomers] = useState<LookupOption[]>([]);
  const [candidates, setCandidates] = useState<LookupOption[]>([]);
  const [requests, setRequests] = useState<LookupOption[]>([]);
  const [procedures, setProcedures] = useState<LookupOption[]>([]);
  const [invoices, setInvoices] = useState<LookupOption[]>([]);
  const [staffOptions, setStaffOptions] = useState<StaffOption[]>([]);
  const [canManageSettings, setCanManageSettings] = useState(false);
  const [canAssignStaff, setCanAssignStaff] = useState(false);
  const [phoneMasked, setPhoneMasked] = useState(false);
  const [countryScope, setCountryScope] = useState<string | null>(null);
  const [officeSettings, setOfficeSettings] = useState<NotificationSystemSettings>({
    enforceAllNotificationsSound: true,
    defaultSoundVolume: 80,
    slaCheckIntervalMinutes: 15,
    dedupWindowMinutes: 10,
  });

  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [clearingRead, setClearingRead] = useState(false);
  const [tab, setTab] = useState<"inapp" | "reminders" | "outbox" | "rules">("inapp");

  // Search & category filter for In-App Notifications
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilterKey>("ALL");
  const [openSnoozeId, setOpenSnoozeId] = useState<string | null>(null);

  // Audio state synced with global sound engine
  const [soundState, setSoundState] = useState<SoundEngineSnapshot>(() =>
    wasitSoundEngine.getSnapshot()
  );

  // Create / Edit Manual Reminder Modal state
  const [showReminderModal, setShowReminderModal] = useState(false);
  const [editingReminder, setEditingReminder] = useState<ManualReminder | null>(null);
  const [savingReminder, setSavingReminder] = useState(false);
  const [remTitle, setRemTitle] = useState("");
  const [remNotes, setRemNotes] = useState("");
  const [remDateTime, setRemDateTime] = useState("");
  const [remLinkedType, setRemLinkedType] = useState<ReminderLinkedType>("GENERAL");
  const [remLinkedId, setRemLinkedId] = useState("");
  const [remRecurrence, setRemRecurrence] = useState<ReminderRecurrence>("ONCE");
  const [remPriority, setRemPriority] = useState<ReminderPriority>("NORMAL");
  const [remAssignedToUserId, setRemAssignedToUserId] = useState("");
  const [pendingDeleteReminder, setPendingDeleteReminder] = useState<ManualReminder | null>(null);

  // Manager Notification & Audio Settings Modal state
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [draftEnforceSound, setDraftEnforceSound] = useState(true);
  const [draftDefaultVol, setDraftDefaultVol] = useState(80);
  const [draftSlaInterval, setDraftSlaInterval] = useState(15);
  const [draftDedupWindow, setDraftDedupWindow] = useState(10);

  // Outbox row busy state
  const [outboxRowBusyId, setOutboxRowBusyId] = useState<string | null>(null);

  useEffect(() => {
    return wasitSoundEngine.subscribe(setSoundState);
  }, []);

  useEffect(() => {
    if (!onSubViewChange) return;
    const labels: Record<typeof tab, string> = {
      inapp: t("التنبيهات الذكية وإشعارات النظام", "Smart Alerts & System Notifications"),
      reminders: t("التذكيرات اليدوية المخصصة", "Custom Manual Reminders"),
      outbox: t("صف الإرسال الخارجي", "Outbound Dispatch Queue"),
      rules: t("قواعد الإشعارات ومفاتيح الخصائص", "Rules Matrix & Feature Flags"),
    };
    onSubViewChange(labels[tab]);
  }, [tab, onSubViewChange, t]);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await apiRequest<{
        notifications: EnrichedNotification[];
        snoozedCount?: number;
        outbox: EnrichedOutboxMessage[];
        reminders: ManualReminder[];
        delayedProceduresCount?: number;
        notificationSettings?: NotificationSystemSettings;
        canManageSettings?: boolean;
        canAssignStaff?: boolean;
        phoneMasked?: boolean;
        countryScope?: string | null;
        staffOptions?: StaffOption[];
        customers?: LookupOption[];
        candidates?: LookupOption[];
        requests?: LookupOption[];
        procedures?: LookupOption[];
        invoices?: LookupOption[];
      }>("/notifications");

      const list = data.notifications || [];
      setNotifications(list);
      setSnoozedCount(data.snoozedCount || 0);
      setOutbox(data.outbox || []);
      setReminders(data.reminders || []);
      setDelayedCount(data.delayedProceduresCount || 0);
      setCustomers(data.customers || []);
      setCandidates(data.candidates || []);
      setRequests(data.requests || []);
      setProcedures(data.procedures || []);
      setInvoices(data.invoices || []);
      setStaffOptions(data.staffOptions || []);
      setCanManageSettings(Boolean(data.canManageSettings));
      setCanAssignStaff(Boolean(data.canAssignStaff));
      setPhoneMasked(Boolean(data.phoneMasked));
      setCountryScope(data.countryScope || null);
      if (data.notificationSettings) {
        setOfficeSettings(data.notificationSettings);
        wasitSoundEngine.applyOfficePolicy(data.notificationSettings);
      }
      onUnreadChanged(list.filter((n) => !n.isRead).length);
    } catch (err) {
      onToast(
        "error",
        err instanceof Error ? err.message : t("تعذر تحميل الإشعارات", "Failed to load notifications")
      );
    } finally {
      setLoading(false);
    }
  }, [onToast, onUnreadChanged, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useAutoSync(() => void loadData(true), ["all"]);

  // Listen for live background notification events triggered by the global 30s poller
  useEffect(() => {
    const onLiveRefresh = () => {
      void loadData();
    };
    window.addEventListener("wasit:notifications-updated", onLiveRefresh);
    return () => window.removeEventListener("wasit:notifications-updated", onLiveRefresh);
  }, [loadData]);

  // Audio controls
  const handleToggleSound = () => {
    if (soundState.enforcedByOffice && soundState.enabled) {
      onToast(
        "info",
        t(
          "سياسة المكتب تفرض تفعيل صوت الإشعارات لجميع الموظفين — يمكنك ضبط مستوى الصوت من شريط التحكم.",
          "Office policy enforces notification audio — adjust the volume slider as needed."
        )
      );
      return;
    }
    const next = !soundState.enabled;
    wasitSoundEngine.setEnabled(next);
    if (next) {
      wasitSoundEngine.playChime("standard", { force: true });
    }
  };

  const handleTestSound = () => {
    wasitSoundEngine.unlockAudio();
    wasitSoundEngine.playChime("standard", { force: true });
  };

  // Notification actions
  const markRead = async (id: string) => {
    try {
      await apiRequest(`/notifications/${id}/read`, { method: "POST" });
      const next = notifications.map((n) => (n.id === id ? { ...n, isRead: true } : n));
      setNotifications(next);
      onUnreadChanged(next.filter((n) => !n.isRead).length);
    } catch (err) {
      if (isOfflineQueuedError(err)) {
        onToast("info", err.message);
      }
    }
  };

  const markAllRead = async () => {
    try {
      await apiRequest("/notifications/read-all", { method: "POST" });
      const next = notifications.map((n) => ({ ...n, isRead: true }));
      setNotifications(next);
      onUnreadChanged(0);
      onToast("success", t("تم تحديد جميع الإشعارات كمقروءة", "All notifications marked as read"));
    } catch (err) {
      if (isOfflineQueuedError(err)) {
        onToast("info", err.message);
      } else {
        onToast("error", t("تعذر تحديث حالة الإشعارات", "Failed to update notifications"));
      }
    }
  };

  const clearReadNotifications = async () => {
    const readCount = notifications.filter((n) => n.isRead).length;
    if (readCount === 0) {
      onToast("info", t("لا توجد إشعارات مقروءة لمسحها", "No read notifications to clear"));
      return;
    }
    setClearingRead(true);
    try {
      const res = await apiRequest<{ removedCount: number }>("/notifications/clear-read", {
        method: "DELETE",
      });
      const remaining = notifications.filter((n) => !n.isRead);
      setNotifications(remaining);
      onUnreadChanged(remaining.length);
      onToast(
        "success",
        t(
          `تم مسح ${res.removedCount} إشعار مقروء بنجاح`,
          `Cleared ${res.removedCount} read notification(s)`
        )
      );
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر مسح الإشعارات المقروءة", "Failed to clear read"));
    } finally {
      setClearingRead(false);
    }
  };

  const snoozeNotification = async (id: string, preset: "1h" | "tomorrow_9am") => {
    try {
      await apiRequest(`/notifications/${id}/snooze`, {
        method: "POST",
        body: JSON.stringify({ preset }),
      });
      const remaining = notifications.filter((n) => n.id !== id);
      setNotifications(remaining);
      setSnoozedCount((c) => c + 1);
      setOpenSnoozeId(null);
      onUnreadChanged(remaining.filter((n) => !n.isRead).length);
      onToast(
        "success",
        preset === "1h"
          ? t("تم تأجيل الإشعار لمدة ساعة واحدة", "Notification snoozed for 1 hour")
          : t("تم تأجيل الإشعار حتى غداً الساعة 9:00 صباحاً", "Notification snoozed until tomorrow 9:00 AM")
      );
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر تأجيل الإشعار", "Failed to snooze"));
    }
  };

  const scanDelaysNow = async () => {
    setScanning(true);
    try {
      const res = await apiRequest<{
        delayedCount: number;
        createdCount: number;
        dueTriggered?: number;
      }>("/notifications/scan-delays", { method: "POST" });
      if (res.createdCount > 0) {
        wasitSoundEngine.playChime("urgent");
      } else if ((res.dueTriggered || 0) > 0) {
        wasitSoundEngine.playChime("reminder");
      }
      onToast(
        res.delayedCount > 0 ? "info" : "success",
        res.delayedCount > 0
          ? t(
              `تم رصد ${res.delayedCount} إجراء خارجي متأخر (أُصدِر ${res.createdCount} تنبيه جديد)`,
              `Detected ${res.delayedCount} overdue external procedure(s) (${res.createdCount} new alerts)`
            )
          : t("ممتاز! لا توجد إجراءات خارجية متأخرة حالياً", "Great! No overdue external procedures currently")
      );
      await loadData();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر فحص التأخيرات", "Delay scan failed"));
    } finally {
      setScanning(false);
    }
  };

  // Manual Reminders Modal open/submit
  const openCreateReminderModal = () => {
    setEditingReminder(null);
    setRemTitle("");
    setRemNotes("");
    setRemDateTime(toLocalDateTimeInput(null));
    setRemLinkedType("GENERAL");
    setRemLinkedId("");
    setRemRecurrence("ONCE");
    setRemPriority("NORMAL");
    setRemAssignedToUserId(currentUser?.id || "");
    setShowReminderModal(true);
  };

  const openEditReminderModal = (r: ManualReminder) => {
    setEditingReminder(r);
    setRemTitle(r.title);
    setRemNotes(r.notes || "");
    setRemDateTime(toLocalDateTimeInput(r.remindAt));
    setRemLinkedType(r.linkedType || "GENERAL");
    setRemLinkedId(r.linkedId || "");
    setRemRecurrence(r.recurrence || "ONCE");
    setRemPriority(r.priority || "NORMAL");
    setRemAssignedToUserId(r.assignedToUserId || r.userId || currentUser?.id || "");
    setShowReminderModal(true);
  };

  const handleSaveReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remTitle.trim() || !remDateTime) {
      onToast("error", t("يرجى إدخال عنوان التذكير وموعد التنبيه", "Please enter reminder title and date/time"));
      return;
    }
    setSavingReminder(true);
    try {
      const payload = {
        title: remTitle.trim(),
        notes: remNotes.trim(),
        remindAt: new Date(remDateTime).toISOString(),
        linkedType: remLinkedType,
        linkedId: remLinkedType === "GENERAL" ? null : remLinkedId || null,
        recurrence: remRecurrence,
        priority: remPriority,
        ...(canAssignStaff && remAssignedToUserId ? { assignedToUserId: remAssignedToUserId } : {}),
      };

      if (editingReminder) {
        await apiRequest(`/reminders/${editingReminder.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        onToast("success", t("تم تحديث التذكير اليدوي بنجاح", "Manual reminder updated"));
      } else {
        await apiRequest("/reminders", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        wasitSoundEngine.playChime("reminder");
        onToast("success", t("تم إنشاء التذكير اليدوي بنجاح", "Manual reminder created"));
      }
      setShowReminderModal(false);
      setEditingReminder(null);
      setTab("reminders");
      await loadData();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر حفظ التذكير", "Failed to save reminder"));
    } finally {
      setSavingReminder(false);
    }
  };

  const updateReminder = async (
    id: string,
    patch: Partial<Pick<ManualReminder, "isMuted" | "isPaused" | "isCompleted">>,
    successMsg: string
  ) => {
    try {
      await apiRequest(`/reminders/${id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      onToast("success", successMsg);
      await loadData();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر تحديث التذكير", "Failed to update reminder"));
    }
  };

  const deleteReminder = async (r: ManualReminder) => {
    try {
      await apiRequest(`/reminders/${r.id}`, {
        method: "DELETE",
        body: JSON.stringify({ deletionReason: "حذف تذكير يدوي" }),
      });
      onToast("success", t("تم نقل التذكير اليدوي إلى سلة المهملات", "Manual reminder moved to Recycle Bin"));
      setPendingDeleteReminder(null);
      await loadData();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر حذف التذكير", "Failed to delete reminder"));
    }
  };

  // Outbox actions
  const processOutbox = async () => {
    setProcessing(true);
    try {
      const res = await apiRequest<{ processed: number }>("/outbox/process", { method: "POST" });
      onToast(
        "success",
        t(`تمت معالجة وإرسال ${res.processed} رسالة في صف الإرسال`, `Processed ${res.processed} outbox messages`)
      );
      await loadData();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر معالجة صف الإرسال", "Outbox processing failed"));
    } finally {
      setProcessing(false);
    }
  };

  const handleOutboxRetry = async (id: string) => {
    setOutboxRowBusyId(id);
    try {
      await apiRequest(`/outbox/${id}/retry`, { method: "POST" });
      onToast("success", t("تمت إعادة الرسالة إلى صف الإرسال للمحاولة مجدداً", "Message queued for retry"));
      await loadData();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر إعادة المحاولة", "Retry failed"));
    } finally {
      setOutboxRowBusyId(null);
    }
  };

  const handleOutboxCancel = async (id: string) => {
    setOutboxRowBusyId(id);
    try {
      await apiRequest(`/outbox/${id}/cancel`, { method: "POST" });
      onToast("info", t("تم إلغاء إرسال الرسالة بنجاح", "Outbound message cancelled"));
      await loadData();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر إلغاء الإرسال", "Cancel failed"));
    } finally {
      setOutboxRowBusyId(null);
    }
  };

  const handleOutboxSendWhatsApp = async (msg: EnrichedOutboxMessage) => {
    if (msg.phoneMasked || phoneMasked) {
      onToast(
        "error",
        t(
          "حسابك مقيّد بسياسة إخفاء أرقام الهواتف؛ لا يمكن فتح رابط واتساب مباشر",
          "Phone masking is active for your account; direct WhatsApp dispatch is blocked"
        )
      );
      return;
    }
    setOutboxRowBusyId(msg.id);
    try {
      const res = await apiRequest<{ whatsappUrl: string }>(`/outbox/${msg.id}/send-whatsapp`, {
        method: "POST",
      });
      if (res.whatsappUrl && res.whatsappUrl.startsWith("https://wa.me/")) {
        const u = new URL(res.whatsappUrl);
        const phone = u.pathname.replace(/\D/g, "") || "";
        const text = u.searchParams.get("text") || "";
        window.dispatchEvent(
          new CustomEvent("wasit:open-whatsapp-chat", {
            detail: {
              phone,
              entityType: "client",
              prefillText: text || msg.safePreview || "",
            },
          })
        );
      }
      onToast("success", t("تم فتح واتساب وتحديث حالة الرسالة إلى مُرسلة", "WhatsApp opened and marked sent"));
      await loadData();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر الإرسال عبر واتساب", "WhatsApp dispatch failed"));
    } finally {
      setOutboxRowBusyId(null);
    }
  };

  // Manager Settings Modal
  const openSettingsModal = () => {
    setDraftEnforceSound(officeSettings.enforceAllNotificationsSound);
    setDraftDefaultVol(officeSettings.defaultSoundVolume);
    setDraftSlaInterval(officeSettings.slaCheckIntervalMinutes);
    setDraftDedupWindow(officeSettings.dedupWindowMinutes);
    setShowSettingsModal(true);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await apiRequest<{ settings: NotificationSystemSettings }>(
        "/notifications/settings",
        {
          method: "PUT",
          body: JSON.stringify({
            enforceAllNotificationsSound: draftEnforceSound,
            defaultSoundVolume: draftDefaultVol,
            slaCheckIntervalMinutes: draftSlaInterval,
            dedupWindowMinutes: draftDedupWindow,
          }),
        }
      );
      setOfficeSettings(res.settings);
      wasitSoundEngine.applyOfficePolicy(res.settings);
      wasitSoundEngine.setVolume(res.settings.defaultSoundVolume);
      setShowSettingsModal(false);
      onToast(
        "success",
        t(
          "تم حفظ إعدادات الإشعارات والصوت وتوثيقها في سجل التدقيق",
          "Notification & audio settings saved and logged to Audit Log"
        )
      );
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر حفظ الإعدادات", "Failed to save settings"));
    } finally {
      setSavingSettings(false);
    }
  };

  // Filtered notifications
  const filteredNotifications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notifications.filter((n) => {
      const cat = (n.category || "").toUpperCase();
      if (categoryFilter === "UNREAD" && n.isRead) return false;
      if (categoryFilter === "SLA" && !(cat === "DELAY_ALERT" || cat === "SLA_DELAY" || n.isSystemSmartAlert)) {
        return false;
      }
      if (
        categoryFilter === "PROCEDURES" &&
        !(
          n.linkedSection === "procedures" ||
          cat.includes("PROCEDURE") ||
          cat.includes("EXTERNAL") ||
          cat.includes("HANDOVER") ||
          cat.includes("ARRIVAL") ||
          cat === "DELAY_ALERT"
        )
      ) {
        return false;
      }
      if (categoryFilter === "INTERVIEWS" && !(n.linkedSection === "interviews" || cat.includes("INTERVIEW"))) {
        return false;
      }
      if (
        categoryFilter === "FINANCE" &&
        !(n.linkedSection === "finance" || cat.includes("FINANCE") || cat.includes("INVOICE") || cat.includes("PAYMENT"))
      ) {
        return false;
      }
      if (categoryFilter === "REMINDERS" && cat !== "REMINDER") return false;

      if (!q) return true;
      const hay = `${n.titleAr} ${n.bodyAr} ${n.titleEn} ${n.bodyEn} ${getNotificationCategoryLabelAr(n.category, n.isSystemSmartAlert)}`.toLowerCase();
      return hay.includes(q);
    });
  }, [notifications, categoryFilter, searchQuery]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const readCount = notifications.filter((n) => n.isRead).length;
  const activeRemindersCount = reminders.filter((r) => !r.isCompleted).length;

  const filterOptions: { key: CategoryFilterKey; labelAr: string; labelEn: string }[] = [
    { key: "ALL", labelAr: "الكل", labelEn: "All" },
    { key: "UNREAD", labelAr: `غير مقروء (${unreadCount})`, labelEn: `Unread (${unreadCount})` },
    { key: "SLA", labelAr: "تنبيهات SLA الإلزامية", labelEn: "Mandatory SLA" },
    { key: "PROCEDURES", labelAr: "الإجراءات الخارجية", labelEn: "Procedures" },
    { key: "INTERVIEWS", labelAr: "المقابلات", labelEn: "Interviews" },
    { key: "FINANCE", labelAr: "الحسابات", labelEn: "Finance" },
    { key: "REMINDERS", labelAr: "التذكيرات", labelEn: "Reminders" },
  ];

  const currentLinkList: LookupOption[] =
    remLinkedType === "CUSTOMER"
      ? customers
      : remLinkedType === "CANDIDATE"
        ? candidates
        : remLinkedType === "REQUEST"
          ? requests
          : remLinkedType === "PROCEDURE"
            ? procedures
            : remLinkedType === "INVOICE"
              ? invoices
              : [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="space-y-4">
        <PageHeader
          title={t("مركز الإشعارات الذكية والتذكيرات", "Smart Notifications & Reminders Center")}
          subtitle={t(
            "تنبيهات فورية بصوت تلقائي لجميع أقسام المكتب مع تحكم كامل بمستوى الصوت والتذكيرات اليدوية وصف الإرسال المحمي.",
            "Real-time audio alerts across all office modules with volume control, custom reminders, and PII-scrubbed outbound queue."
          )}
          badge={
            countryScope ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--wasit-secondary,#167D83)] bg-[#F0F8F8] border border-[var(--wasit-secondary,#167D83)]/25 px-2.5 py-0.5 rounded-lg">
                {t(`نطاق العرض مقيّد بدولة المندوب: ${countryScope}`, `Country-scoped view: ${countryScope}`)}
              </span>
            ) : undefined
          }
          actions={
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={openCreateReminderModal}
                className={`${BTN_PRIMARY} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1`}
              >
                <Plus className="w-4 h-4 text-[var(--wasit-accent,#D69A36)] shrink-0" />
                <span className="truncate">{t("إنشاء تذكير يدوي", "Create Manual Reminder")}</span>
              </button>
              <button
                type="button"
                onClick={scanDelaysNow}
                disabled={scanning}
                className="w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1 min-h-[40px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 bg-amber-50 border border-amber-300 text-amber-900 hover:bg-amber-100 text-xs sm:text-sm font-bold px-3 py-1.5 rounded-xl transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <AlertTriangle className={`w-4 h-4 text-amber-600 shrink-0 ${scanning ? "animate-pulse" : ""}`} />
                <span className="truncate">{scanning ? t("جارٍ الفحص...", "Scanning...") : t("فحص التأخيرات الآن", "Scan Delays Now")}</span>
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={markAllRead}
                  className={`${BTN_SECONDARY} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1`}
                >
                  <CheckCheck className="w-4 h-4 text-[var(--wasit-secondary,#167D83)] shrink-0" />
                  <span className="truncate">{t("تحديد الكل كمقروء", "Mark All Read")}</span>
                </button>
              )}
              {readCount > 0 && (
                <button
                  type="button"
                  onClick={clearReadNotifications}
                  disabled={clearingRead}
                  className={`${BTN_SECONDARY} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200`}
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{t("مسح المقروء", "Clear Read")}</span>
                </button>
              )}
              {canManageSettings && (
                <button
                  type="button"
                  onClick={openSettingsModal}
                  className="w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1 min-h-[40px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 bg-[#F0F8F8] border border-[var(--wasit-secondary,#167D83)]/35 text-[var(--wasit-secondary,#167D83)] hover:bg-[#E1F3F3] text-xs sm:text-sm font-bold px-3 py-1.5 rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  title={t("إعدادات الإشعارات والصوت (للمدير والمالك فقط)", "Manager Notification & Audio Settings")}
                >
                  <Settings className="w-4 h-4 shrink-0" />
                  <span className="truncate">{t("إعدادات الإشعارات والصوت", "Audio & SLA Settings")}</span>
                </button>
              )}
            </div>
          }
        />

        {/* Dedicated System-Wide Audio & Volume Control Bar */}
        <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-3.5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3 w-full md:w-auto">
            <button
              type="button"
              onClick={handleToggleSound}
              className={`min-h-[40px] inline-flex items-center justify-center sm:justify-start gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                soundState.enabled && soundState.volume > 0
                  ? "bg-[#F0F8F8] border-[var(--wasit-secondary,#167D83)]/35 text-[var(--wasit-secondary,#167D83)]"
                  : "bg-slate-50 border-slate-200 text-slate-600"
              }`}
            >
              {soundState.enabled && soundState.volume > 0 ? (
                <Volume2 className="w-4 h-4 shrink-0" />
              ) : (
                <VolumeX className="w-4 h-4 shrink-0" />
              )}
              <span className="truncate">
                {soundState.enabled
                  ? t("الصوت التلقائي مفعّل في كل الإشعارات", "System-Wide Notification Audio Enabled")
                  : t("صوت الإشعارات مكتوم", "Notification Audio Muted")}
              </span>
              {soundState.enforcedByOffice && (
                <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-[var(--wasit-accent,#D69A36)]/15 text-[#9A6814] shrink-0">
                  <Lock className="w-2.5 h-2.5" />
                  {t("سياسة المكتب", "Office Policy")}
                </span>
              )}
            </button>

            {/* Volume Slider 0% - 100% */}
            <div className="min-h-[40px] flex items-center gap-2.5 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 w-full sm:w-auto sm:min-w-[200px]">
              <Sliders className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span className="text-xs font-semibold text-slate-700 shrink-0">
                {t("مستوى الصوت", "Volume")}
              </span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={soundState.volume}
                onChange={(e) => wasitSoundEngine.setVolume(Number(e.target.value))}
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
                aria-label={t("التحكم بمستوى صوت الإشعارات", "Control Notification Volume")}
                className="flex-1 md:w-32 h-1.5 accent-[var(--wasit-secondary,#167D83)] bg-slate-200 rounded-lg cursor-pointer"
              />
              <span
                dir="ltr"
                className="text-xs font-bold font-mono tabular-nums text-[#17243A] w-10 text-end shrink-0"
              >
                {soundState.volume}%
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-2 w-full md:w-auto">
            <button
              type="button"
              onClick={handleTestSound}
              className="min-h-[40px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 bg-white border border-slate-200 hover:border-[var(--wasit-secondary,#167D83)] text-[#17243A] hover:text-[var(--wasit-secondary,#167D83)] text-xs font-bold px-2.5 sm:px-3 py-2 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              <Volume2 className="w-3.5 h-3.5 text-[var(--wasit-secondary,#167D83)] shrink-0" />
              <span className="truncate">{t("اختبار الصوت", "Test Sound")}</span>
            </button>
            <button
              type="button"
              onClick={() => wasitSoundEngine.playChime("urgent", { force: true })}
              className="min-h-[40px] sm:min-h-[36px] inline-flex items-center justify-center gap-1 text-[11px] font-semibold px-2 sm:px-2.5 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 hover:bg-rose-100 transition-colors cursor-pointer whitespace-nowrap"
              title={t("تجربة نغمة التنبيه العاجل SLA", "Test Urgent SLA Chime")}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t("نغمة عاجل", "Urgent")}</span>
            </button>
            <button
              type="button"
              onClick={() => wasitSoundEngine.playChime("reminder", { force: true })}
              className="min-h-[40px] sm:min-h-[36px] inline-flex items-center justify-center gap-1 text-[11px] font-semibold px-2 sm:px-2.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 hover:bg-amber-100 transition-colors cursor-pointer whitespace-nowrap"
              title={t("تجربة نغمة موعد التذكير اليدوي", "Test Due Reminder Chime")}
            >
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t("نغمة تذكير", "Reminder")}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Mandatory Collective Smart Alerts Notice */}
      <div className="bg-[#17243A] text-white rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[var(--wasit-secondary,#167D83)]/25 border border-[var(--wasit-secondary,#167D83)]/50 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-[var(--wasit-accent,#D69A36)]" />
          </div>
          <div>
            <div className="text-sm font-bold flex items-center gap-2 flex-wrap">
              <span>{t("تنبيهات النظام الذكية الجماعية (مفعّلة إلزامياً)", "System Collective Smart Alerts (Always Active)")}</span>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-400/30">
                {t("لا يمكن تعطيلها", "Cannot be disabled")}
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed">
              {t(
                "تعمل تنبيهات تأخر الإجراءات الخارجية والمقابلات والمطابقة والفواتير المتأخرة تلقائياً لكل موظفي المكتب دون إمكانية كتمها أو تعطيلها من الموظفين. يمكنك التحكم فقط بتذكيراتك اليدوية المخصصة (كتم، إيقاف مؤقت، تعديل، أو حذف).",
                "System-wide alerts for overdue procedures, interviews, matching, and overdue invoices run automatically for all staff and cannot be disabled. You may only mute, pause, edit, or delete your own manual reminders."
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {snoozedCount > 0 && (
            <div className="px-3 py-1.5 rounded-xl bg-white/10 border border-white/15 text-xs font-semibold text-slate-200">
              {t(`مؤجّلة مؤقتاً: ${snoozedCount}`, `Snoozed: ${snoozedCount}`)}
            </div>
          )}
          {delayedCount > 0 && (
            <div className="px-3 py-1.5 rounded-xl bg-rose-500/20 border border-rose-400/40 text-xs font-bold text-rose-200">
              {t(`إجراءات متأخرة حالياً: ${delayedCount}`, `Overdue Procedures: ${delayedCount}`)}
            </div>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 pb-px">
        <button
          type="button"
          onClick={() => setTab("inapp")}
          className={`min-h-[42px] px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            tab === "inapp"
              ? "border-[var(--wasit-secondary,#167D83)] text-[var(--wasit-secondary,#167D83)]"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          {t(`التنبيهات الذكية وإشعارات النظام (${notifications.length})`, `Smart & System Alerts (${notifications.length})`)}
          {unreadCount > 0 && (
            <span className="ms-2 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-mono tabular-nums">
              {unreadCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setTab("reminders")}
          className={`min-h-[42px] px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            tab === "reminders"
              ? "border-[var(--wasit-secondary,#167D83)] text-[var(--wasit-secondary,#167D83)]"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          {t(`التذكيرات اليدوية المخصصة (${activeRemindersCount})`, `Custom Manual Reminders (${activeRemindersCount})`)}
        </button>
        <button
          type="button"
          onClick={() => setTab("outbox")}
          className={`min-h-[42px] px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            tab === "outbox"
              ? "border-[var(--wasit-secondary,#167D83)] text-[var(--wasit-secondary,#167D83)]"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          {t(`صف الإرسال الخارجي (${outbox.length})`, `Outbound Dispatch Queue (${outbox.length})`)}
        </button>
        {canManageSettings && (
          <button
            type="button"
            onClick={() => setTab("rules")}
            className={`min-h-[42px] px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
              tab === "rules"
                ? "border-[var(--wasit-secondary,#167D83)] text-[var(--wasit-secondary,#167D83)]"
                : "border-transparent text-slate-500 hover:text-slate-700"
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>{t("قواعد الإشعارات والخصائص", "Rules & Feature Flags")}</span>
          </button>
        )}
      </div>

      {/* Content */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500 text-sm">
          {t("جارٍ تحميل الإشعارات والتذكيرات...", "Loading notifications & reminders...")}
        </div>
      ) : tab === "rules" && canManageSettings ? (
        <NotificationRulesMatrixPanel onToast={onToast} />
      ) : tab === "inapp" ? (
        /* TAB 1: In-App Smart Alerts */
        <div className="space-y-4">
          {/* Search + Category Filters */}
          <div className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-3 shadow-sm">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t(
                  "ابحث فورياً في التنبيهات (اسم عميل، مرشح، رقم طلب، إجراء، فاتورة)...",
                  "Instant search in alerts (customer, candidate, request, procedure, invoice)..."
                )}
                className="w-full ps-10 pe-9 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:border-[var(--wasit-secondary,#167D83)] bg-slate-50/70 focus:bg-white transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute top-1/2 -translate-y-1/2 end-2.5 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 sm:flex-wrap">
              {filterOptions.map((opt) => {
                const active = categoryFilter === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setCategoryFilter(opt.key)}
                    className={`min-h-[36px] px-3 py-1.5 rounded-xl sm:rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? "bg-[var(--wasit-primary,#17243A)] text-white shadow-sm"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200/80"
                    }`}
                  >
                    {t(opt.labelAr, opt.labelEn)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3">
            {filteredNotifications.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500 text-sm">
                {searchQuery || categoryFilter !== "ALL"
                  ? t("لا توجد إشعارات مطابقة لمعايير التصفية الحالية", "No notifications match your current filter")
                  : t("لا توجد إشعارات حالياً", "No notifications yet")}
              </div>
            ) : (
              filteredNotifications.map((n) => {
                const cleanTitleAr = sanitizeArabicNotificationText(n.titleAr);
                const cleanBodyAr = sanitizeArabicNotificationText(n.bodyAr);
                const waUrl =
                  !n.phoneMasked && !phoneMasked && n.actionTarget?.whatsappPhone
                    ? buildSafeWhatsAppUrl(
                        n.actionTarget.whatsappPhone,
                        n.actionTarget.whatsappText || cleanBodyAr
                      )
                    : null;

                return (
                  <div
                    key={n.id}
                    className={`bg-white rounded-2xl border p-4 shadow-sm transition-colors ${
                      n.category === "DELAY_ALERT"
                        ? "border-rose-300 bg-rose-50/30"
                        : n.isRead
                          ? "border-slate-200"
                          : "border-[var(--wasit-secondary,#167D83)]/45 bg-[#F0F8F8]/50"
                    }`}
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          {n.isSystemSmartAlert && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[var(--wasit-primary,#17243A)] text-[var(--wasit-accent,#D69A36)]">
                              {t("تنبيه ذكي إلزامي", "Mandatory Smart Alert")}
                            </span>
                          )}
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                            {getNotificationCategoryLabelAr(n.category, n.isSystemSmartAlert)}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                              n.priority === "URGENT"
                                ? "bg-rose-100 text-rose-800"
                                : n.priority === "HIGH"
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {translateCodeToArabic(n.priority)}
                          </span>
                          {!n.isRead && (
                            <span className="w-2 h-2 rounded-full bg-[var(--wasit-secondary,#167D83)]" />
                          )}
                          <span className="font-bold text-sm text-[#17243A]">{cleanTitleAr}</span>
                        </div>
                        <p className="text-xs text-slate-700 leading-relaxed">{cleanBodyAr}</p>
                        <div className="flex items-center gap-3 text-[11px] text-slate-400">
                          <span dir="ltr" className="font-mono tabular-nums">
                            {new Date(n.createdAt).toLocaleString("ar-SA-u-nu-latn")}
                          </span>
                        </div>
                      </div>

                      {/* Inline Actions: Snooze, WhatsApp, Mark Read, Open */}
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {/* Snooze Popover Button */}
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() =>
                              setOpenSnoozeId((prev) => (prev === n.id ? null : n.id))
                            }
                            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-amber-50 hover:border-amber-300 px-2.5 py-1.5 rounded-lg cursor-pointer"
                            title={t("تأجيل / غفوة الإشعار", "Snooze Notification")}
                          >
                            <Clock className="w-3.5 h-3.5 text-amber-600" />
                            <span>{t("غفوة", "Snooze")}</span>
                          </button>
                          {openSnoozeId === n.id && (
                            <div className="absolute top-full mt-1 end-0 w-44 bg-white border border-slate-200 rounded-xl shadow-lg p-1.5 z-20 space-y-1">
                              <button
                                type="button"
                                onClick={() => void snoozeNotification(n.id, "1h")}
                                className="w-full text-start px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                              >
                                {t("تأجيل لمدة ساعة واحدة", "Snooze 1 hour")}
                              </button>
                              <button
                                type="button"
                                onClick={() => void snoozeNotification(n.id, "tomorrow_9am")}
                                className="w-full text-start px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                              >
                                {t("تأجيل حتى غداً 9:00 ص", "Tomorrow 9:00 AM")}
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Direct WhatsApp Button (when phone present & not RBAC-masked) */}
                        {waUrl && (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 px-2.5 py-1.5 rounded-lg cursor-pointer"
                          >
                            <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                            <span>{t("واتساب", "WhatsApp")}</span>
                          </a>
                        )}

                        {!n.isRead && (
                          <button
                            type="button"
                            onClick={() => void markRead(n.id)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 px-2.5 py-1.5 rounded-lg cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{t("كمقروء", "Read")}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (!n.isRead) void markRead(n.id);
                            if (n.actionTarget?.section) {
                              const filter: NavigationFilter = {};
                              if (n.actionTarget.tab) filter.tab = n.actionTarget.tab;
                              if (n.actionTarget.highlight) filter.highlight = n.actionTarget.highlight;
                              if (n.actionTarget.requestId) filter.highlight = n.actionTarget.requestId;
                              if (n.actionTarget.offerId) filter.highlight = n.actionTarget.offerId;
                              onNavigate(
                                n.actionTarget.section as SectionKey,
                                Object.keys(filter).length > 0 ? filter : undefined
                              );
                              if (filter.highlight) scrollAndFocusTarget(filter.highlight);
                            } else {
                              onNavigate((n.linkedSection || "dashboard") as SectionKey);
                            }
                          }}
                          className="inline-flex items-center gap-1 text-xs font-bold text-[var(--wasit-secondary,#167D83)] bg-[#F0F8F8] hover:bg-[#E1F3F3] border border-[var(--wasit-secondary,#167D83)]/25 px-2.5 py-1.5 rounded-lg cursor-pointer"
                        >
                          <span>{t("فتح", "Open")}</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : tab === "reminders" ? (
        /* TAB 2: Custom Manual Reminders */
        <div className="space-y-4">
          <div className="bg-[#F0F8F8] border border-[var(--wasit-secondary,#167D83)]/25 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#17243A]">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[var(--wasit-secondary,#167D83)] shrink-0" />
              <span>
                {t(
                  "التذكيرات اليدوية تدعم التكرار التلقائي (يومي/أسبوعي/شهري)، الإسناد للموظفين، والتنبيه الصوتي الفوري عند حلول الموعد. يمكنك تعديل أو كتم أو إيقاف كل تذكير يدوياً دون التأثير على تنبيهات النظام الجماعية.",
                  "Manual reminders support recurrence, staff assignment, and live audio chimes when due. Editing, muting, or pausing only affects individual reminders."
                )}
              </span>
            </div>
            <button
              type="button"
              onClick={openCreateReminderModal}
              className="inline-flex items-center gap-1.5 bg-[var(--wasit-secondary,#167D83)] hover:opacity-95 text-white font-bold px-3.5 py-2 rounded-xl shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t("تذكير جديد", "New Reminder")}</span>
            </button>
          </div>

          {reminders.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
              <BellOff className="w-8 h-8 text-slate-300 mx-auto" />
              <div className="text-sm font-semibold text-slate-600">
                {t("لا توجد تذكيرات يدوية حالياً", "No manual reminders created yet")}
              </div>
              <p className="text-xs text-slate-500">
                {t(
                  "أنشئ تذكيرات لمتابعة العملاء أو المرشحين أو الطلبات أو الإجراءات أو الفواتير بمواعيد وتكرار محدد.",
                  "Create custom reminders linked to customers, candidates, requests, procedures, or invoices."
                )}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {reminders.map((r) => {
                const isDue = !r.isCompleted && !r.isPaused && new Date(r.remindAt).getTime() <= Date.now();
                const recurrence = r.recurrence || "ONCE";
                const priority = r.priority || "NORMAL";
                return (
                  <div
                    key={r.id}
                    className={`bg-white rounded-2xl border p-4 shadow-sm transition-colors ${
                      r.isCompleted
                        ? "border-slate-200 opacity-70"
                        : isDue
                          ? "border-amber-300 bg-amber-50/40"
                          : r.isPaused
                            ? "border-slate-300 bg-slate-50/70"
                            : "border-slate-200"
                    }`}
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-sm text-[#17243A]">{r.title}</span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                              priority === "URGENT"
                                ? "bg-rose-100 text-rose-800"
                                : priority === "IMPORTANT"
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {translateCodeToArabic(priority)}
                          </span>
                          {recurrence !== "ONCE" && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                              <Repeat className="w-2.5 h-2.5" />
                              {translateCodeToArabic(recurrence)}
                            </span>
                          )}
                          {r.isCompleted ? (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                              {t("مكتمل", "Completed")}
                            </span>
                          ) : r.isPaused ? (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                              {t("متوقف مؤقتاً", "Paused")}
                            </span>
                          ) : isDue ? (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-200 text-amber-900">
                              {t("حان الموعد", "Due Now")}
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#F0F8F8] text-[var(--wasit-secondary,#167D83)]">
                              {t("نشط", "Active")}
                            </span>
                          )}
                          {r.isMuted && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-rose-100 text-rose-700">
                              {t("مكتوم الصوت", "Muted")}
                            </span>
                          )}
                        </div>
                        {r.notes && <p className="text-xs text-slate-600 leading-relaxed">{r.notes}</p>}
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 pt-1">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5 text-[var(--wasit-secondary,#167D83)]" />
                            <span>{t("الموعد:", "Due:")}</span>
                            <span dir="ltr" className="font-mono font-semibold tabular-nums text-[#17243A]">
                              {new Date(r.remindAt).toLocaleString("ar-SA-u-nu-latn")}
                            </span>
                          </span>
                          {r.assignedToName && (
                            <span className="inline-flex items-center gap-1 text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
                              <UserCheck className="w-3 h-3 text-[var(--wasit-secondary,#167D83)]" />
                              <span>{t(`مُسند إلى: ${r.assignedToName}`, `Assigned: ${r.assignedToName}`)}</span>
                            </span>
                          )}
                          {r.linkedName && (
                            <button
                              type="button"
                              onClick={() => {
                                onNavigate(
                                  getReminderLinkedSection(r.linkedType) as SectionKey,
                                  r.linkedId ? { highlight: r.linkedId } : undefined
                                );
                                if (r.linkedId) scrollAndFocusTarget(r.linkedId);
                              }}
                              className="inline-flex items-center gap-1 font-semibold text-[var(--wasit-secondary,#167D83)] hover:underline cursor-pointer"
                            >
                              <span>
                                {getReminderLinkedTypeLabelAr(r.linkedType)}: {r.linkedName}
                              </span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Reminder Controls */}
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditReminderModal(r)}
                          className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-[var(--wasit-secondary,#167D83)]" />
                          <span>{t("تعديل", "Edit")}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void updateReminder(
                              r.id,
                              { isMuted: !r.isMuted },
                              r.isMuted
                                ? t("تم إلغاء كتم التذكير", "Reminder unmuted")
                                : t("تم كتم هذا التذكير اليدوي فقط", "Manual reminder muted")
                            )
                          }
                          className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border cursor-pointer ${
                            r.isMuted
                              ? "border-rose-200 bg-rose-50 text-rose-700"
                              : "border-slate-200 text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          {r.isMuted ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                          <span>{r.isMuted ? t("تفعيل الصوت", "Unmute") : t("كتم", "Mute")}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void updateReminder(
                              r.id,
                              { isPaused: !r.isPaused },
                              r.isPaused
                                ? t("تم استئناف التذكير", "Reminder resumed")
                                : t("تم إيقاف التذكير مؤقتاً", "Reminder paused")
                            )
                          }
                          className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          {r.isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                          <span>{r.isPaused ? t("استئناف", "Resume") : t("إيقاف مؤقت", "Pause")}</span>
                        </button>
                        {!r.isCompleted && (
                          <button
                            type="button"
                            onClick={() =>
                              void updateReminder(
                                r.id,
                                { isCompleted: true },
                                t("تم إتمام التذكير", "Reminder marked completed")
                              )
                            }
                            className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{t("تم", "Done")}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setPendingDeleteReminder(r)}
                          className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
                          title={t("حذف التذكير", "Delete Reminder")}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* TAB 3: Outbound Dispatch Queue */
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 py-3.5 bg-[#F0F8F8] border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-[#17243A]">
            <div className="flex items-center gap-2 font-medium">
              <ShieldCheck className="w-4 h-4 text-[var(--wasit-secondary,#167D83)] shrink-0" />
              <span>
                {t(
                  "حماية خصوصية إلزامية (PII Scrubber): يُمنع إرسال أرقام الجوازات أو مصادر السير الذاتية السرية عبر واتساب أو الرسائل النصية.",
                  "Mandatory PII Scrubber: Passport numbers and confidential external agency sources are strictly blocked from WhatsApp/SMS dispatches."
                )}
              </span>
            </div>
            <button
              type="button"
              onClick={processOutbox}
              disabled={processing}
              className="inline-flex items-center gap-1.5 bg-[var(--wasit-secondary,#167D83)] hover:opacity-95 text-white text-xs font-bold px-3.5 py-2 rounded-xl cursor-pointer disabled:opacity-60"
            >
              {processing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>{t("معالجة صف الإرسال الآن", "Process Queue Now")}</span>
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs">
                <tr>
                  <th className="text-start py-3 px-4 font-semibold">{t("القناة / القالب", "Channel / Template")}</th>
                  <th className="text-start py-3 px-4 font-semibold">{t("المستلم", "Recipient")}</th>
                  <th className="text-start py-3 px-4 font-semibold">{t("معاينة النص المحمي", "Scrubbed Safe Preview")}</th>
                  <th className="text-start py-3 px-4 font-semibold">{t("الحالة والمحاولات", "Status & Attempts")}</th>
                  <th className="text-start py-3 px-4 font-semibold">{t("إجراءات الصف", "Queue Actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {outbox.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      {t("لا توجد رسائل في صف الإرسال الخارجي حالياً", "No outbound messages queued")}
                    </td>
                  </tr>
                ) : (
                  outbox.map((m) => {
                    const isBusy = outboxRowBusyId === m.id;
                    const templateAr = m.templateLabelAr || getOutboxTemplateLabelAr(m.templateCode);
                    const safeTextAr = sanitizeArabicNotificationText(m.safePreview);
                    const canCancel = m.status === "PENDING" || m.status === "FAILED" || m.status === "PROCESSING";
                    const canRetry = m.status === "FAILED" || m.status === "DEAD_LETTER" || m.status === "CANCELLED";
                    const canWhatsApp =
                      !m.phoneMasked &&
                      !phoneMasked &&
                      Boolean(m.recipientPhoneE164) &&
                      m.status !== "CANCELLED";

                    return (
                      <tr key={m.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 align-top">
                          <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 mb-1">
                            {translateCodeToArabic(m.channel)}
                          </span>
                          <div className="text-xs font-bold text-[#17243A]">{templateAr}</div>
                          <div dir="ltr" className="text-[10px] font-mono tabular-nums text-slate-400 mt-0.5 text-start">
                            {new Date(m.createdAt).toLocaleString("ar-SA-u-nu-latn")}
                          </div>
                        </td>
                        <td className="py-3 px-4 align-top">
                          <span dir="ltr" className="inline-block font-mono tabular-nums text-xs font-semibold text-[#17243A]">
                            {m.recipientPhoneE164 || "—"}
                          </span>
                          {(m.phoneMasked || phoneMasked) && (
                            <div className="text-[10px] text-amber-700 font-semibold mt-0.5">
                              {t("محجوب بالصلاحيات", "Masked by RBAC")}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 align-top text-xs text-slate-700 max-w-md leading-relaxed">
                          {safeTextAr}
                        </td>
                        <td className="py-3 px-4 align-top">
                          <span
                            className={`inline-block text-[11px] font-bold px-2.5 py-0.5 rounded ${
                              m.status === "SENT"
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                : m.status === "FAILED" || m.status === "DEAD_LETTER"
                                  ? "bg-rose-50 text-rose-700 border border-rose-200"
                                  : m.status === "CANCELLED"
                                    ? "bg-slate-100 text-slate-600 border border-slate-200"
                                    : "bg-amber-50 text-amber-800 border border-amber-200"
                            }`}
                          >
                            {getOutboxStatusLabelAr(m.status)}
                          </span>
                          <div dir="ltr" className="text-[11px] font-mono tabular-nums text-slate-500 mt-1 text-start">
                            {m.attempts} / {m.maxAttempts}
                          </div>
                        </td>
                        <td className="py-3 px-4 align-top">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {canWhatsApp && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleOutboxSendWhatsApp(m)}
                                className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 hover:bg-emerald-100 cursor-pointer disabled:opacity-50"
                              >
                                <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                                <span>{t("إرسال فوري عبر واتساب", "Send via WhatsApp")}</span>
                              </button>
                            )}
                            {canRetry && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleOutboxRetry(m.id)}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                              >
                                <RotateCcw className="w-3.5 h-3.5 text-[var(--wasit-secondary,#167D83)]" />
                                <span>{t("إعادة المحاولة", "Retry")}</span>
                              </button>
                            )}
                            {canCancel && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleOutboxCancel(m.id)}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer disabled:opacity-50"
                              >
                                <Ban className="w-3.5 h-3.5" />
                                <span>{t("إلغاء الإرسال", "Cancel")}</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Manual Reminder Modal */}
      {showReminderModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50 sticky top-0 z-10">
              <div className="flex items-center gap-2">
                <Clock className="w-5 h-5 text-[var(--wasit-secondary,#167D83)]" />
                <h2 className="text-base font-bold text-[#17243A]">
                  {editingReminder
                    ? t("تعديل التذكير اليدوي", "Edit Manual Reminder")
                    : t("إنشاء تذكير يدوي مخصص", "Create Custom Manual Reminder")}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowReminderModal(false);
                  setEditingReminder(null);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveReminder} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  {t("عنوان التذكير *", "Reminder Title *")}
                </label>
                <input
                  type="text"
                  required
                  value={remTitle}
                  onChange={(e) => setRemTitle(e.target.value)}
                  placeholder={t(
                    "مثال: متابعة الفحص الطبي للعاملة أو سداد دفعة العميل",
                    "e.g., Follow up candidate medical check or client payment"
                  )}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[var(--wasit-secondary,#167D83)]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {t("موعد التنبيه *", "Reminder Date & Time *")}
                  </label>
                  <LatinDateTimeInput
                    required
                    value={remDateTime}
                    onChange={setRemDateTime}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {t("التكرار", "Recurrence")}
                  </label>
                  <select
                    value={remRecurrence}
                    onChange={(e) => setRemRecurrence(e.target.value as ReminderRecurrence)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-[var(--wasit-secondary,#167D83)]"
                  >
                    <option value="ONCE">{t("مرة واحدة", "Once")}</option>
                    <option value="DAILY">{t("يومي", "Daily")}</option>
                    <option value="WEEKLY">{t("أسبوعي", "Weekly")}</option>
                    <option value="MONTHLY">{t("شهري", "Monthly")}</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {t("الأولوية", "Priority")}
                  </label>
                  <select
                    value={remPriority}
                    onChange={(e) => setRemPriority(e.target.value as ReminderPriority)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-[var(--wasit-secondary,#167D83)]"
                  >
                    <option value="NORMAL">{t("عادي", "Normal")}</option>
                    <option value="IMPORTANT">{t("مهم", "Important")}</option>
                    <option value="URGENT">{t("عاجل", "Urgent")}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {t("نوع الارتباط", "Linked Record Type")}
                  </label>
                  <select
                    value={remLinkedType}
                    onChange={(e) => {
                      setRemLinkedType(e.target.value as ReminderLinkedType);
                      setRemLinkedId("");
                    }}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-[var(--wasit-secondary,#167D83)]"
                  >
                    <option value="GENERAL">{t("تذكير عام", "General Reminder")}</option>
                    <option value="CUSTOMER">{t("عميل (CUS)", "Customer (CUS)")}</option>
                    <option value="CANDIDATE">{t("مرشح (CND)", "Candidate (CND)")}</option>
                    <option value="REQUEST">{t("طلب استقدام (REQ)", "Recruitment Request (REQ)")}</option>
                    <option value="PROCEDURE">{t("إجراء خارجي (EXT)", "External Procedure (EXT)")}</option>
                    {invoices.length > 0 && (
                      <option value="INVOICE">{t("فاتورة (INV)", "Invoice (INV)")}</option>
                    )}
                  </select>
                </div>
              </div>

              {remLinkedType !== "GENERAL" && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {t(`اختر السجل المرتبط (${getReminderLinkedTypeLabelAr(remLinkedType)})`, "Select Linked Record")}
                  </label>
                  <select
                    value={remLinkedId}
                    onChange={(e) => setRemLinkedId(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-[var(--wasit-secondary,#167D83)]"
                  >
                    <option value="">{t("-- اختر السجل --", "-- Select Record --")}</option>
                    {currentLinkList.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} ({item.code})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {canAssignStaff && staffOptions.length > 0 && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {t("إسناد إلى موظف (للمدراء والمشرفين)", "Assign to Staff Member")}
                  </label>
                  <select
                    value={remAssignedToUserId}
                    onChange={(e) => setRemAssignedToUserId(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-[var(--wasit-secondary,#167D83)]"
                  >
                    {staffOptions.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.fullName} — {st.roleLabel}
                        {st.id === currentUser?.id ? " (أنت)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  {t("ملاحظات إضافية", "Additional Notes")}
                </label>
                <textarea
                  rows={3}
                  value={remNotes}
                  onChange={(e) => setRemNotes(e.target.value)}
                  placeholder={t("تفاصيل إضافية للتذكير...", "Additional details...")}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[var(--wasit-secondary,#167D83)]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowReminderModal(false);
                    setEditingReminder(null);
                  }}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
                >
                  {t("إلغاء", "Cancel")}
                </button>
                <button
                  type="submit"
                  disabled={savingReminder}
                  className="px-4 py-2 text-xs font-bold text-white bg-[var(--wasit-secondary,#167D83)] hover:opacity-95 rounded-xl cursor-pointer disabled:opacity-60"
                >
                  {savingReminder
                    ? t("جارٍ الحفظ...", "Saving...")
                    : editingReminder
                      ? t("حفظ التعديلات", "Save Changes")
                      : t("حفظ التذكير", "Save Reminder")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manager Notification & Audio Settings Modal */}
      {showSettingsModal && canManageSettings && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-[var(--wasit-primary,#17243A)] text-white">
              <div className="flex items-center gap-2">
                <Settings className="w-5 h-5 text-[var(--wasit-accent,#D69A36)]" />
                <div>
                  <h2 className="text-sm font-bold">
                    {t("إعدادات الإشعارات والصوت للمكتب", "Office Notification & Audio Settings")}
                  </h2>
                  <p className="text-[11px] text-slate-300">
                    {t("مقتصرة على مالك المكتب ومدير المكتب — تُوثّق في سجل التدقيق", "Owner & Office Manager only — logged in Audit Log")}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveSettings} className="p-5 space-y-4">
              <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftEnforceSound}
                  onChange={(e) => setDraftEnforceSound(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[var(--wasit-secondary,#167D83)] rounded"
                />
                <div className="text-xs">
                  <div className="font-bold text-[#17243A]">
                    {t("فرض تفعيل الصوت التلقائي لجميع إشعارات المكتب", "Enforce Audio Alerts Across All Notifications")}
                  </div>
                  <p className="text-slate-500 mt-0.5 leading-relaxed">
                    {t(
                      "يضمن بقاء التنبيه الصوتي مفعّلاً في جميع أقسام النظام (تأخر SLA، المقابلات، الوصول، الفواتير، والتذكيرات) مع السماح لكل موظف بضبط مستوى الصوت المناسب.",
                      "Ensures audible alerts stay enabled across all modules while allowing staff to adjust volume."
                    )}
                  </p>
                </div>
              </label>

              {/* Office Default Sound Volume Slider */}
              <div className="p-3.5 rounded-xl border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#17243A]">
                    {t("مستوى الصوت الافتراضي للمكتب", "Office Default Notification Volume")}
                  </span>
                  <span dir="ltr" className="font-mono font-bold tabular-nums text-[var(--wasit-secondary,#167D83)]">
                    {draftDefaultVol}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={draftDefaultVol}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setDraftDefaultVol(v);
                    wasitSoundEngine.setVolume(v);
                  }}
                  className="w-full h-2 accent-[var(--wasit-secondary,#167D83)] bg-slate-200 rounded-lg cursor-pointer"
                />
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => wasitSoundEngine.playChime("standard", { force: true })}
                    className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                  >
                    {t("🔊 اختبار: تنبيه عام", "Test Standard")}
                  </button>
                  <button
                    type="button"
                    onClick={() => wasitSoundEngine.playChime("urgent", { force: true })}
                    className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-800 cursor-pointer"
                  >
                    {t("🔊 اختبار: تنبيه عاجل SLA", "Test Urgent SLA")}
                  </button>
                  <button
                    type="button"
                    onClick={() => wasitSoundEngine.playChime("reminder", { force: true })}
                    className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 cursor-pointer"
                  >
                    {t("🔊 اختبار: موعد تذكير", "Test Due Reminder")}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {t("فترة فحص تأخيرات SLA (بالدقائق)", "SLA Delay Scan Interval (mins)")}
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={180}
                    value={draftSlaInterval}
                    onChange={(e) => setDraftSlaInterval(Math.max(5, Math.min(180, Number(e.target.value) || 15)))}
                    dir="ltr"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-mono tabular-nums focus:outline-none focus:border-[var(--wasit-secondary,#167D83)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {t("نافذة منع التكرار الذكي (بالدقائق)", "Smart Deduplication Window (mins)")}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={draftDedupWindow}
                    onChange={(e) => setDraftDedupWindow(Math.max(1, Math.min(60, Number(e.target.value) || 10)))}
                    dir="ltr"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-mono tabular-nums focus:outline-none focus:border-[var(--wasit-secondary,#167D83)]"
                  />
                </div>
              </div>

              {officeSettings.updatedAt && (
                <div className="text-[11px] text-slate-500 bg-slate-50 px-3 py-2 rounded-xl border border-slate-200 flex items-center justify-between gap-2">
                  <span>{t(`آخر تحديث بواسطة: ${officeSettings.updatedByName || "الإدارة"}`, `Last updated by: ${officeSettings.updatedByName || "Admin"}`)}</span>
                  <span dir="ltr" className="font-mono tabular-nums">
                    {new Date(officeSettings.updatedAt).toLocaleString("ar-SA-u-nu-latn")}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSettingsModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
                >
                  {t("إلغاء", "Cancel")}
                </button>
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="px-4 py-2 text-xs font-bold text-white bg-[var(--wasit-secondary,#167D83)] hover:opacity-95 rounded-xl cursor-pointer disabled:opacity-60"
                >
                  {savingSettings ? t("جارٍ الحفظ...", "Saving...") : t("حفظ السياسة وتوثيقها", "Save & Log Policy")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteReminder)}
        title={t("حذف التذكير اليدوي", "Delete Manual Reminder")}
        message={
          pendingDeleteReminder
            ? t(
                `هل أنت متأكد من نقل التذكير "${pendingDeleteReminder.title}" إلى سلة المهملات؟`,
                `Are you sure you want to move reminder "${pendingDeleteReminder.title}" to Recycle Bin?`
              )
            : ""
        }
        confirmLabel={t("نقل إلى سلة المهملات", "Move to Recycle Bin")}
        onClose={() => setPendingDeleteReminder(null)}
        onConfirm={() => {
          if (pendingDeleteReminder) return deleteReminder(pendingDeleteReminder);
        }}
      />
    </div>
  );
}
