import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  CheckCircle2,
  LifeBuoy,
  Link2,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  Settings2,
  Trash2,
  UserCheck,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { apiRequest, ApiError, fileToBase64 } from "../lib/api.ts";
import { useAutoSync } from "../hooks/useAutoSync.ts";
import {
  getFinanceAudioMuted,
  playSupportNotificationChime,
  setFinanceAudioMuted,
} from "../lib/audioChime.ts";
import { matchesHighlight, type NavigationFilter } from "../lib/navFocus.ts";
import { localizeStatus, useI18n, type SectionKey } from "../i18n.tsx";
import {
  BTN_DANGER,
  BTN_PRIMARY,
  BTN_SECONDARY,
  BTN_TEAL,
  EmptyState,
  Field,
  INPUT_CLS,
  InlineAlert,
  Modal,
  PageHeader,
  StatusText,
  formatDateTime,
} from "../components/ui.tsx";
import {
  DEFAULT_SUPPORT_SETTINGS,
  type InAppNotification,
  type PublicUser,
  type SupportGuideArticle,
  type SupportLinkedRecord,
  type SupportLinkedRecordType,
  type SupportSettings,
  type SupportTicket,
} from "../shared/types.ts";
import {
  SupportTicketThreadDrawer,
  type SupportCapabilitiesDto,
  type SupportStaffOption,
} from "../components/support/SupportTicketThreadDrawer.tsx";
import { SupportGuidePanel } from "../components/support/SupportGuidePanel.tsx";
import { SupportSettingsModal } from "../components/support/SupportSettingsModal.tsx";
import {
  isSupportedUploadFile,
  localizeLinkedType,
  mapLinkedRecordToNavigation,
} from "../components/support/supportNavigation.ts";

type KpiFilterKey = "ALL" | "OPEN" | "IN_PROGRESS" | "AWAITING_STAFF_REPLY" | "URGENT" | "RESOLVED";

interface LinkableRecordOption {
  entityType: SupportLinkedRecordType;
  entityId: string;
  code: string;
  label: string;
  sublabel: string;
}

interface SupportTicketsPayload {
  tickets: SupportTicket[];
  guideArticles: SupportGuideArticle[];
  settings: SupportSettings;
  capabilities: SupportCapabilitiesDto;
  staffOptions: SupportStaffOption[];
  unreadSupportAlerts: InAppNotification[];
}

export function SupportView({
  currentUser,
  onToast,
  onNavigate,
  navFilter,
  onUnreadChanged,
}: {
  currentUser: PublicUser;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
  onNavigate?: (section: SectionKey, filter?: NavigationFilter) => void;
  navFilter?: NavigationFilter | null;
  onUnreadChanged?: (count: number) => void;
}) {
  const { lang, t } = useI18n();
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [guideArticles, setGuideArticles] = useState<SupportGuideArticle[]>([]);
  const [settings, setSettings] = useState<SupportSettings>(DEFAULT_SUPPORT_SETTINGS);
  const [capabilities, setCapabilities] = useState<SupportCapabilitiesDto>(() => {
    const perms = new Set(currentUser.permissions);
    const isOwner = currentUser.isOfficeOwner;
    return {
      canView: isOwner || perms.has("support:view") || perms.has("support:tickets:create"),
      canCreate: isOwner || perms.has("support:create") || perms.has("support:tickets:create"),
      canReply: isOwner || perms.has("support:reply") || perms.has("support:tickets:create"),
      canAssign: isOwner || perms.has("support:assign") || perms.has("office:manage"),
      canClose: isOwner || perms.has("support:close") || perms.has("office:manage"),
      canManageGuide: isOwner || perms.has("support:guide:manage") || perms.has("office:manage"),
      canManageSettings: isOwner || perms.has("support:settings:manage") || perms.has("office:manage"),
      canReopenClosed: true,
    };
  });
  const [staffOptions, setStaffOptions] = useState<SupportStaffOption[]>([]);
  const [unreadAlerts, setUnreadAlerts] = useState<InAppNotification[]>([]);
  const [audioMuted, setAudioMuted] = useState<boolean>(() => getFinanceAudioMuted());

  const [kpiFilter, setKpiFilter] = useState<KpiFilterKey>("ALL");
  const [categoryFilter, setCategoryFilter] = useState<"ALL" | SupportTicket["category"]>("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  const [activeTicketId, setActiveTicketId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SupportTicket | null>(null);
  const [deleteReason, setDeleteReason] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [creatingTicket, setCreatingTicket] = useState(false);

  const [form, setForm] = useState({
    title: "",
    category: "OPERATIONAL" as SupportTicket["category"],
    priority: "MEDIUM" as SupportTicket["priority"],
    description: "",
  });
  const [createLinkedRecord, setCreateLinkedRecord] = useState<LinkableRecordOption | null>(null);
  const [createLinkType, setCreateLinkType] = useState<SupportLinkedRecordType | "ALL">("ALL");
  const [createLinkQuery, setCreateLinkQuery] = useState("");
  const [createLinkOptions, setCreateLinkOptions] = useState<LinkableRecordOption[]>([]);
  const [loadingCreateLinks, setLoadingCreateLinks] = useState(false);
  const [createFile, setCreateFile] = useState<File | null>(null);

  const chimedAlertIdsRef = useRef<Set<string>>(new Set());
  const appliedHighlightRef = useRef<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<SupportTicketsPayload>("/support/tickets");
      setTickets(res.tickets || []);
      setGuideArticles(res.guideArticles || []);
      setSettings(res.settings || DEFAULT_SUPPORT_SETTINGS);
      if (res.capabilities) setCapabilities(res.capabilities);
      setStaffOptions(res.staffOptions || []);
      const alerts = res.unreadSupportAlerts || [];
      setUnreadAlerts(alerts);

      if (res.settings?.urgentAudioAlertsEnabled !== false && alerts.length > 0) {
        const freshUrgent = alerts.filter(
          (a) => a.category === "SUPPORT_URGENT_TICKET" && !chimedAlertIdsRef.current.has(a.id)
        );
        const freshOther = alerts.filter((a) => !chimedAlertIdsRef.current.has(a.id));
        if (freshUrgent.length > 0) {
          freshUrgent.forEach((a) => chimedAlertIdsRef.current.add(a.id));
          playSupportNotificationChime("urgent", true);
        } else if (freshOther.length > 0) {
          freshOther.forEach((a) => chimedAlertIdsRef.current.add(a.id));
          playSupportNotificationChime("reply", true);
        }
      }
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تحميل مركز الدعم", "Failed to load support center"));
    }
  }, [onToast, t]);

  useEffect(() => {
    void load();
  }, [load]);

  useAutoSync(() => void load(), ["support", "notifications"]);

  // Apply deep-link navFilter when arriving from Smart Notification or Search
  useEffect(() => {
    if (!navFilter?.highlight || tickets.length === 0) return;
    if (appliedHighlightRef.current === navFilter.highlight) return;
    const match = tickets.find((tk) => matchesHighlight([tk.id, tk.code], navFilter.highlight));
    if (match) {
      appliedHighlightRef.current = navFilter.highlight;
      setSearchQuery(match.code);
      setActiveTicketId(match.id);
    }
  }, [navFilter, tickets]);

  // Search linkable system records inside Create Ticket Modal
  useEffect(() => {
    if (!showCreate) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      setLoadingCreateLinks(true);
      try {
        const res = await apiRequest<{ records: LinkableRecordOption[] }>(
          `/support/linkable-records?type=${encodeURIComponent(createLinkType)}&q=${encodeURIComponent(createLinkQuery)}`
        );
        if (active) setCreateLinkOptions(res.records || []);
      } catch {
        // ignore search failure
      } finally {
        if (active) setLoadingCreateLinks(false);
      }
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [showCreate, createLinkType, createLinkQuery]);

  const activeTicket = useMemo(
    () => tickets.find((tk) => tk.id === activeTicketId) || null,
    [tickets, activeTicketId]
  );

  const kpiCounts = useMemo(() => {
    return {
      ALL: tickets.length,
      OPEN: tickets.filter((tk) => tk.status === "OPEN").length,
      IN_PROGRESS: tickets.filter((tk) => tk.status === "IN_PROGRESS").length,
      AWAITING_STAFF_REPLY: tickets.filter((tk) => tk.status === "AWAITING_STAFF_REPLY").length,
      URGENT: tickets.filter((tk) => tk.priority === "URGENT" && tk.status !== "RESOLVED").length,
      RESOLVED: tickets.filter((tk) => tk.status === "RESOLVED").length,
    };
  }, [tickets]);

  const filteredTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tickets.filter((tk) => {
      if (kpiFilter === "URGENT") {
        if (tk.priority !== "URGENT" || tk.status === "RESOLVED") return false;
      } else if (kpiFilter !== "ALL" && tk.status !== kpiFilter) {
        return false;
      }
      if (categoryFilter !== "ALL" && tk.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        tk.code.toLowerCase().includes(q) ||
        tk.title.toLowerCase().includes(q) ||
        tk.description.toLowerCase().includes(q) ||
        tk.createdByName.toLowerCase().includes(q) ||
        (tk.assignedToName || "").toLowerCase().includes(q) ||
        (tk.linkedRecord?.code || "").toLowerCase().includes(q) ||
        (tk.linkedRecord?.label || "").toLowerCase().includes(q)
      );
    });
  }, [tickets, kpiFilter, categoryFilter, searchQuery]);

  const handleNavigateRecord = (record: SupportLinkedRecord) => {
    if (!onNavigate) return;
    const { section, filter } = mapLinkedRecordToNavigation(record);
    onNavigate(section, filter);
  };

  const handleDismissAlert = async (notifId: string) => {
    try {
      await apiRequest(`/notifications/${notifId}/read`, { method: "POST" });
      setUnreadAlerts((prev) => prev.filter((n) => n.id !== notifId));
      if (onUnreadChanged) {
        const listRes = await apiRequest<{ unreadCount: number }>("/notifications").catch(() => null);
        if (listRes && typeof listRes.unreadCount === "number") {
          onUnreadChanged(listRes.unreadCount);
        }
      }
    } catch {
      // ignore dismiss error
    }
  };

  const handleToggleMute = () => {
    const next = !audioMuted;
    setFinanceAudioMuted(next);
    setAudioMuted(next);
    if (!next && settings.urgentAudioAlertsEnabled) {
      playSupportNotificationChime("reply", true);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingTicket(true);
    try {
      let attachment: { fileName: string; contentBase64: string } | null = null;
      if (createFile) {
        const contentBase64 = await fileToBase64(createFile);
        attachment = { fileName: createFile.name, contentBase64 };
      }
      const res = await apiRequest<{ ticket: SupportTicket }>("/support/tickets", {
        method: "POST",
        body: {
          ...form,
          linkedRecord: createLinkedRecord
            ? { entityType: createLinkedRecord.entityType, entityId: createLinkedRecord.entityId }
            : null,
          attachment,
        },
      });
      if (form.priority === "URGENT" && settings.urgentAudioAlertsEnabled) {
        playSupportNotificationChime("urgent", true);
      }
      setShowCreate(false);
      setForm({ title: "", category: "OPERATIONAL", priority: "MEDIUM", description: "" });
      setCreateLinkedRecord(null);
      setCreateLinkQuery("");
      setCreateFile(null);
      onToast("success", t("تم إنشاء تذكرة الدعم بنجاح", "Support ticket created"));
      await load();
      if (res.ticket?.id) {
        setActiveTicketId(res.ticket.id);
      }
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر إنشاء التذكرة", "Failed to create ticket"));
    } finally {
      setCreatingTicket(false);
    }
  };

  const handleQuickPatchTicket = async (
    ticket: SupportTicket,
    payload: Record<string, unknown>,
    successMsgAr: string,
    successMsgEn: string
  ) => {
    try {
      const res = await apiRequest<{ ticket: SupportTicket }>(`/support/tickets/${ticket.id}`, {
        method: "PATCH",
        body: payload,
      });
      if (payload.priority === "URGENT" && settings.urgentAudioAlertsEnabled) {
        playSupportNotificationChime("urgent", true);
      }
      setTickets((prev) => prev.map((x) => (x.id === res.ticket.id ? res.ticket : x)));
      onToast("success", t(successMsgAr, successMsgEn));
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تحديث التذكرة", "Failed to update ticket"));
    }
  };

  const handleConfirmDeleteTicket = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/support/tickets/${deleteTarget.id}`, {
        method: "DELETE",
        body: deleteReason.trim() ? { deletionReason: deleteReason.trim() } : undefined,
      });
      if (activeTicketId === deleteTarget.id) setActiveTicketId(null);
      setDeleteTarget(null);
      setDeleteReason("");
      onToast("success", t("تم نقل التذكرة إلى سلة المهملات", "Ticket moved to Recycle Bin"));
      await load();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر حذف التذكرة", "Failed to delete ticket"));
    } finally {
      setDeleting(false);
    }
  };

  const kpiCards: Array<{ key: KpiFilterKey; labelAr: string; labelEn: string; count: number; accent: string }> = [
    { key: "ALL", labelAr: "إجمالي التذاكر", labelEn: "All Tickets", count: kpiCounts.ALL, accent: "text-[#17243A]" },
    { key: "OPEN", labelAr: "مفتوحة", labelEn: "Open", count: kpiCounts.OPEN, accent: "text-[#167D83]" },
    { key: "IN_PROGRESS", labelAr: "قيد التنفيذ", labelEn: "In Progress", count: kpiCounts.IN_PROGRESS, accent: "text-[#B87D1E]" },
    {
      key: "AWAITING_STAFF_REPLY",
      labelAr: "بانتظار رد الموظف",
      labelEn: "Awaiting Reply",
      count: kpiCounts.AWAITING_STAFF_REPLY,
      accent: "text-amber-700",
    },
    { key: "URGENT", labelAr: "عاجلة نشطة", labelEn: "Active Urgent", count: kpiCounts.URGENT, accent: "text-rose-700" },
    { key: "RESOLVED", labelAr: "محلولة / مغلقة", labelEn: "Resolved", count: kpiCounts.RESOLVED, accent: "text-emerald-700" },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title={t("المساعدة والدعم الفني والتشغيلي", "Help & Support Center")}
        subtitle={t(
          "إدارة تذاكر الدعم والمحادثات المتسلسلة وربط السجلات والدليل التشغيلي المعتمد لمكتب وسيط التعاون للاستقدام.",
          "Threaded internal ticketing, system record linking, vault attachments, and editable operational SOP guide."
        )}
        actions={
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              data-guide-id="sup-audio-toggle"
              onClick={handleToggleMute}
              className={`${BTN_SECONDARY} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1`}
              title={audioMuted ? t("تفعيل التنبيهات الصوتية", "Unmute Audio Alerts") : t("كتم التنبيهات الصوتية", "Mute Audio Alerts")}
            >
              {audioMuted ? <VolumeX className="w-4 h-4 text-slate-500 shrink-0" /> : <Volume2 className="w-4 h-4 text-[#167D83] shrink-0" />}
              <span className="truncate">
                {audioMuted ? t("الصوت مكتوم", "Audio Muted") : t("التنبيه الصوتي نشط", "Audio On")}
              </span>
            </button>
            {capabilities.canManageSettings && (
              <button
                type="button"
                onClick={() => setShowSettings(true)}
                className={`${BTN_SECONDARY} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1`}
              >
                <Settings2 className="w-4 h-4 text-[#17243A] shrink-0" />
                <span className="truncate">{t("إعدادات الدعم والدليل", "Support Settings")}</span>
              </button>
            )}
            {capabilities.canCreate && (
              <button
                type="button"
                data-guide-id="sup-new-ticket"
                onClick={() => setShowCreate(true)}
                className={`${BTN_TEAL} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1`}
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span className="truncate">{t("فتح تذكرة دعم", "New Support Ticket")}</span>
              </button>
            )}
          </div>
        }
      />

      {/* Smart Alerts Strip for Unread Urgent / Reply / Resolved Notifications */}
      {unreadAlerts.length > 0 && (
        <div className="space-y-2">
          {unreadAlerts.slice(0, 3).map((alert) => {
            const isUrgent = alert.priority === "URGENT" || alert.category === "SUPPORT_URGENT_TICKET";
            return (
              <InlineAlert
                key={alert.id}
                tone={isUrgent ? "danger" : alert.category === "SUPPORT_TICKET_RESOLVED" ? "success" : "info"}
                title={
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-1.5">
                      <Bell className="w-4 h-4 shrink-0" />
                      <span>{lang === "ar" ? alert.titleAr : alert.titleEn}</span>
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      {alert.actionTarget?.highlight && (
                        <button
                          type="button"
                          onClick={() => {
                            const match = tickets.find((tk) => tk.code === alert.actionTarget?.highlight);
                            if (match) setActiveTicketId(match.id);
                            void handleDismissAlert(alert.id);
                          }}
                          className="text-xs font-bold underline cursor-pointer"
                        >
                          {t("فتح التذكرة", "Open Ticket")}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDismissAlert(alert.id)}
                        className="text-xs opacity-75 hover:opacity-100 cursor-pointer"
                      >
                        {t("تم الاطلاع", "Dismiss")}
                      </button>
                    </div>
                  </div>
                }
              >
                <span className="text-xs">{lang === "ar" ? alert.bodyAr : alert.bodyEn}</span>
              </InlineAlert>
            );
          })}
        </div>
      )}

      {/* Interactive KPI Quick-Filter Strip */}
      <div data-guide-id="sup-kpi-strip" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
        {kpiCards.map((card) => {
          const isActive = kpiFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setKpiFilter(card.key)}
              className={`bg-white rounded-xl p-3 sm:p-3.5 text-start transition-colors cursor-pointer border min-w-0 ${
                isActive
                  ? "border-[#167D83] ring-1 ring-[#167D83] bg-[#F0F8F8]/40"
                  : "border-slate-200 hover:border-slate-300"
              }`}
            >
              <div className="text-[11px] sm:text-xs font-medium text-slate-500 truncate">{t(card.labelAr, card.labelEn)}</div>
              <div className={`text-xl sm:text-2xl font-bold tabular-nums mt-1 ${card.accent}`}>{card.count}</div>
            </button>
          );
        })}
      </div>

      {/* Unified Instant Search & Filter Bar (Tickets + SOP Guide) */}
      <div data-guide-id="sup-search-bar" className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
          <input
            type="text"
            className={`${INPUT_CLS} ps-9`}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t(
              "ابحث برقم التذكرة (SUP-...)، العنوان، السجل المرتبط (REQ/INV/CND/EXT)، المنشئ، أو بنود الدليل التشغيلي...",
              "Search ticket code (SUP-...), title, linked record, creator, assignee, or SOP articles..."
            )}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute top-1/2 -translate-y-1/2 end-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <select
          className={`${INPUT_CLS} sm:w-52`}
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as "ALL" | SupportTicket["category"])}
        >
          <option value="ALL">{t("كل تصنيفات التذاكر", "All Categories")}</option>
          <option value="OPERATIONAL">{t("تشغيلي", "Operational")}</option>
          <option value="TECHNICAL">{t("تقني", "Technical")}</option>
          <option value="ACCESS">{t("صلاحيات وحسابات", "Access & Accounts")}</option>
          <option value="BILLING">{t("مالي وفواتير", "Billing")}</option>
        </select>
      </div>

      {/* Main Split Grid: Tickets List + Editable SOP Guide */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-[#17243A]">
              <LifeBuoy className="w-4 h-4 text-[#167D83]" />
              <span>
                {t(
                  `تذاكر الدعم الفني والتشغيلي (${filteredTickets.length})`,
                  `Support Tickets (${filteredTickets.length})`
                )}
              </span>
            </div>
            {(kpiFilter !== "ALL" || categoryFilter !== "ALL" || searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setKpiFilter("ALL");
                  setCategoryFilter("ALL");
                  setSearchQuery("");
                }}
                className="text-xs font-semibold text-[#167D83] hover:underline cursor-pointer"
              >
                {t("إعادة ضبط الفلاتر", "Reset Filters")}
              </button>
            )}
          </div>

          {filteredTickets.length === 0 ? (
            <EmptyState message={t("لا توجد تذاكر دعم مطابقة للفلتر الحالي", "No matching support tickets")} />
          ) : (
            filteredTickets.map((tk) => {
              const isHighlighted = matchesHighlight([tk.id, tk.code], navFilter?.highlight);
              const replyCount = tk.replies?.length || 0;
              const attachCount = tk.attachments?.length || 0;
              const canDeleteThis =
                tk.createdByUserId === currentUser.id || capabilities.canClose;
              return (
                <div
                  key={tk.id}
                  data-highlight-target={isHighlighted ? "true" : undefined}
                  className={`bg-white rounded-xl p-4 space-y-3 transition-colors border ${
                    isHighlighted
                      ? "border-[#167D83] ring-1 ring-[#167D83] bg-[#F0F8F8]/30"
                      : tk.priority === "URGENT" && tk.status !== "RESOLVED"
                      ? "border-rose-300"
                      : "border-slate-200"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[#17243A] flex flex-wrap items-center gap-2">
                        <span dir="ltr" className="font-mono text-[#167D83] tabular-nums">
                          {tk.code}
                        </span>
                        <span>{tk.title}</span>
                      </div>
                      <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>{tk.createdByName}</span>
                        <span>·</span>
                        <span>{localizeStatus(tk.category, lang)}</span>
                        <span>·</span>
                        <span
                          className={
                            tk.priority === "URGENT"
                              ? "font-bold text-rose-700"
                              : tk.priority === "HIGH"
                              ? "font-semibold text-amber-700"
                              : ""
                          }
                        >
                          {localizeStatus(tk.priority, lang)}
                        </span>
                        <span>·</span>
                        <span dir="ltr" className="tabular-nums">
                          {formatDateTime(tk.createdAt, lang)}
                        </span>
                      </div>
                    </div>
                    <StatusText status={tk.status} />
                  </div>

                  <p className="text-xs text-slate-700 leading-relaxed line-clamp-2">{tk.description}</p>

                  {/* Assignee & Linked System Record Metadata */}
                  {(tk.assignedToName || tk.linkedRecord) && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {tk.assignedToName && (
                        <span className="inline-flex items-center gap-1 text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1">
                          <UserCheck className="w-3.5 h-3.5 text-[#167D83]" />
                          <span>
                            {t("المسؤول:", "Assignee:")} <strong>{tk.assignedToName}</strong>
                          </span>
                        </span>
                      )}
                      {tk.linkedRecord && (
                        <button
                          type="button"
                          onClick={() => handleNavigateRecord(tk.linkedRecord!)}
                          className="inline-flex items-center gap-1.5 text-[#17243A] bg-[#F0F8F8] border border-[#167D83]/30 hover:border-[#167D83] rounded-lg px-2.5 py-1 font-semibold cursor-pointer"
                        >
                          <Link2 className="w-3.5 h-3.5 text-[#167D83]" />
                          <span dir="ltr" className="font-mono tabular-nums text-[#167D83]">
                            {tk.linkedRecord.code}
                          </span>
                          <span className="text-slate-600 font-normal">
                            ({localizeLinkedType(tk.linkedRecord.entityType, lang)})
                          </span>
                          <ArrowUpRight className="w-3.5 h-3.5 text-[#167D83]" />
                        </button>
                      )}
                    </div>
                  )}

                  {tk.resolutionNote && (
                    <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                      <span>{tk.resolutionNote}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveTicketId(tk.id)}
                        className={BTN_TEAL}
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>{t("فتح المحادثة والمتابعة", "Open Thread")}</span>
                        <span dir="ltr" className="tabular-nums opacity-90">
                          ({replyCount})
                        </span>
                      </button>

                      {attachCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setActiveTicketId(tk.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 cursor-pointer"
                        >
                          <Paperclip className="w-3.5 h-3.5 text-[#167D83]" />
                          <span dir="ltr" className="tabular-nums">
                            {attachCount}
                          </span>
                        </button>
                      )}

                      {tk.priority !== "URGENT" && tk.status !== "RESOLVED" && (
                        <button
                          type="button"
                          onClick={() =>
                            handleQuickPatchTicket(
                              tk,
                              { priority: "URGENT" },
                              "تم تصعيد التذكرة كعاجلة وإشعار الإدارة",
                              "Escalated to Urgent"
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 cursor-pointer"
                        >
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>{t("تصعيد كعاجلة", "Escalate")}</span>
                        </button>
                      )}

                      {capabilities.canClose && tk.status !== "RESOLVED" && (
                        <button
                          type="button"
                          onClick={() =>
                            handleQuickPatchTicket(
                              tk,
                              {
                                status: "RESOLVED",
                                resolutionNote:
                                  tk.resolutionNote ||
                                  t("تمت المعالجة والإغلاق من قبل الإدارة", "Resolved by administration"),
                              },
                              "تم إغلاق التذكرة كمحلولة وإشعار منشئها",
                              "Ticket marked resolved"
                            )
                          }
                          className={BTN_PRIMARY}
                        >
                          {t("إغلاق كمحلولة", "Resolve")}
                        </button>
                      )}
                    </div>

                    {canDeleteThis && (
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteReason("");
                          setDeleteTarget(tk);
                        }}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{t("حذف", "Delete")}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </section>

        <div className="lg:col-span-5">
          <SupportGuidePanel
            articles={guideArticles}
            searchQuery={searchQuery}
            canManageGuide={capabilities.canManageGuide}
            onArticlesUpdated={setGuideArticles}
            onToast={onToast}
          />
        </div>
      </div>

      {/* Create Support Ticket Modal with Linked Record & Protected Attachment */}
      <Modal
        open={showCreate}
        onClose={() => !creatingTicket && setShowCreate(false)}
        title={t("إنشاء تذكرة دعم جديدة", "Create Support Ticket")}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <Field label={t("عنوان التذكرة", "Title")} required>
            <input
              required
              minLength={4}
              maxLength={200}
              className={INPUT_CLS}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder={t("مثال: استفسار حول فاتورة أو مرحلة إجراء خارجي...", "e.g. Question about invoice or procedure stage...")}
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label={t("التصنيف", "Category")}>
              <select
                className={INPUT_CLS}
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as SupportTicket["category"] })}
              >
                <option value="OPERATIONAL">{t("تشغيلي", "Operational")}</option>
                <option value="TECHNICAL">{t("تقني", "Technical")}</option>
                <option value="ACCESS">{t("صلاحيات وحسابات", "Access & Accounts")}</option>
                <option value="BILLING">{t("مالي وفواتير", "Billing")}</option>
              </select>
            </Field>
            <Field label={t("الأولوية", "Priority")}>
              <select
                className={INPUT_CLS}
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value as SupportTicket["priority"] })}
              >
                <option value="LOW">{t("منخفضة", "Low")}</option>
                <option value="MEDIUM">{t("متوسطة", "Medium")}</option>
                <option value="HIGH">{t("عالية", "High")}</option>
                <option value="URGENT">{t("عاجلة (تنبيه فوري للإدارة)", "Urgent (Instant Alert)")}</option>
              </select>
            </Field>
          </div>

          <Field label={t("تفاصيل البلاغ أو الطلب", "Description")} required>
            <textarea
              required
              minLength={8}
              maxLength={4000}
              rows={3}
              className={INPUT_CLS}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </Field>

          {/* Optional Linked System Record Picker */}
          <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/70 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#17243A]">
                <Link2 className="w-4 h-4 text-[#167D83]" />
                <span>{t("ربط بسجل في النظام (اختياري)", "Link System Record (Optional)")}</span>
              </div>
              {createLinkedRecord && (
                <button
                  type="button"
                  onClick={() => setCreateLinkedRecord(null)}
                  className="text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
                >
                  {t("إلغاء الربط", "Clear")}
                </button>
              )}
            </div>

            {createLinkedRecord ? (
              <div className="bg-white border border-[#167D83]/40 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] text-slate-500">
                    {localizeLinkedType(createLinkedRecord.entityType, lang)}
                  </div>
                  <div className="text-xs font-bold text-[#17243A]">{createLinkedRecord.label}</div>
                </div>
                <span dir="ltr" className="font-mono text-xs font-semibold text-[#167D83] tabular-nums">
                  {createLinkedRecord.code}
                </span>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    className={INPUT_CLS}
                    value={createLinkType}
                    onChange={(e) => setCreateLinkType(e.target.value as SupportLinkedRecordType | "ALL")}
                  >
                    <option value="ALL">{t("كل السجلات", "All Records")}</option>
                    <option value="REQUEST">{t("طلبات الاستقدام (REQ)", "Requests (REQ)")}</option>
                    <option value="INVOICE">{t("الفواتير (INV)", "Invoices (INV)")}</option>
                    <option value="QUOTE">{t("عروض الأسعار (QUO)", "Quotes (QUO)")}</option>
                    <option value="CANDIDATE">{t("المرشحون (CND)", "Candidates (CND)")}</option>
                    <option value="CUSTOMER">{t("العملاء (CUS)", "Customers (CUS)")}</option>
                    <option value="OFFER">{t("العروض (OFF)", "Offers (OFF)")}</option>
                    <option value="PROCEDURE">{t("الإجراءات الخارجية (EXT)", "Procedures (EXT)")}</option>
                  </select>
                  <input
                    type="text"
                    className={`${INPUT_CLS} sm:col-span-2`}
                    value={createLinkQuery}
                    onChange={(e) => setCreateLinkQuery(e.target.value)}
                    placeholder={t("ابحث برقم السجل (REQ-... / INV-...) أو الاسم...", "Search by code or name...")}
                  />
                </div>
                <div className="max-h-32 overflow-y-auto bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {loadingCreateLinks ? (
                    <div className="p-2.5 text-xs text-slate-500 text-center">{t("جارٍ البحث...", "Searching...")}</div>
                  ) : createLinkOptions.length === 0 ? (
                    <div className="p-2.5 text-xs text-slate-500 text-center">
                      {t("لا توجد سجلات مطابقة", "No matching records")}
                    </div>
                  ) : (
                    createLinkOptions.slice(0, 12).map((opt) => (
                      <button
                        key={`${opt.entityType}-${opt.entityId}`}
                        type="button"
                        onClick={() => setCreateLinkedRecord(opt)}
                        className="w-full text-start px-3 py-1.5 hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#17243A] truncate">{opt.label}</div>
                          <div className="text-[11px] text-slate-500 truncate">{opt.sublabel}</div>
                        </div>
                        <span className="text-[11px] font-semibold text-[#167D83] shrink-0">
                          {localizeLinkedType(opt.entityType, lang)}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </>
            )}
          </div>

          {/* Optional Protected Attachment */}
          <div className="flex flex-wrap items-center justify-between gap-3 border border-slate-200 rounded-xl p-3 bg-white">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#17243A] cursor-pointer">
              <Paperclip className="w-4 h-4 text-[#167D83]" />
              <span>
                {createFile
                  ? createFile.name
                  : t("إرفاق لقطة شاشة أو ملف PDF (حد أقصى 8MB)", "Attach Screenshot or PDF (Max 8MB)")}
              </span>
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  if (!f) {
                    setCreateFile(null);
                    return;
                  }
                  const check = isSupportedUploadFile(f);
                  if (!check.ok) {
                    onToast("error", lang === "ar" ? check.errorAr! : check.errorEn!);
                    e.target.value = "";
                    return;
                  }
                  setCreateFile(f);
                }}
              />
            </label>
            {createFile && (
              <button
                type="button"
                onClick={() => setCreateFile(null)}
                className="text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
              >
                {t("إزالة المرفق", "Remove")}
              </button>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className={BTN_SECONDARY}>
              {t("إلغاء", "Cancel")}
            </button>
            <button type="submit" disabled={creatingTicket} className={BTN_TEAL}>
              {creatingTicket ? t("جارٍ الإرسال...", "Submitting...") : t("إرسال التذكرة", "Submit Ticket")}
            </button>
          </div>
        </form>
      </Modal>

      {/* Threaded Ticket Drawer / Modal */}
      <SupportTicketThreadDrawer
        ticket={activeTicket}
        currentUser={currentUser}
        capabilities={capabilities}
        staffOptions={staffOptions}
        onClose={() => setActiveTicketId(null)}
        onTicketUpdated={(updated) => {
          setTickets((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
        }}
        onNavigateRecord={handleNavigateRecord}
        onToast={onToast}
      />

      {/* Manager Support Governance Settings */}
      <SupportSettingsModal
        open={showSettings}
        settings={settings}
        onClose={() => setShowSettings(false)}
        onSaved={(nextSettings, nextCaps) => {
          setSettings(nextSettings);
          if (nextCaps) setCapabilities(nextCaps);
        }}
        onToast={onToast}
      />

      {/* Soft Delete Ticket Confirmation (Moved to Recycle Bin) */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title={t("تأكيد نقل التذكرة إلى سلة المهملات", "Confirm Move Ticket to Recycle Bin")}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border p-3.5 text-sm bg-rose-50/80 border-rose-200 text-rose-950">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
            <p className="leading-relaxed">
              {deleteTarget
                ? t(
                    `هل أنت متأكد من حذف تذكرة الدعم «${deleteTarget.title}» (${deleteTarget.code})؟ سيتم نقلها إلى سلة المهملات ويمكن استعادتها لاحقاً.`,
                    `Are you sure you want to delete support ticket "${deleteTarget.title}" (${deleteTarget.code})? It will be moved to the Recycle Bin and can be restored later.`
                  )
                : ""}
            </p>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              {t("سبب الحذف (اختياري)", "Deletion Reason (Optional)")}
            </label>
            <input
              type="text"
              className={INPUT_CLS}
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
              placeholder={t("مثال: تذكرة مكررة أو تم دمجها...", "e.g. Duplicate ticket...")}
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              disabled={deleting}
              className={BTN_SECONDARY}
            >
              {t("إلغاء", "Cancel")}
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmDeleteTicket()}
              disabled={deleting}
              className={BTN_DANGER}
            >
              {deleting
                ? t("جارٍ التنفيذ...", "Processing...")
                : t("نقل إلى سلة المهملات", "Move to Recycle Bin")}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
