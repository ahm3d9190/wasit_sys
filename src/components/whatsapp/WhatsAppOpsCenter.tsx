import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bot,
  CheckCheck,
  Clock,
  Edit2,
  FileText,
  Forward,
  History,
  Inbox,
  Link2,
  Lock,
  MessageSquare,
  Mic,
  MoreVertical,
  Paperclip,
  Reply,
  Search,
  Send,
  Slash,
  Smartphone,
  Sparkles,
  Star,
  StickyNote,
  Tag,
  Trash2,
  TrendingUp,
  X,
  Zap,
} from "lucide-react";
import { apiRequest, fileToBase64 } from "../../lib/api.ts";
import {
  loadWhatsAppChatThread,
  loadWhatsAppStation,
  setSharedActiveChatId,
  setSharedSelectedAccountId,
  updateSharedStation,
  useSharedWhatsAppState,
} from "../../lib/whatsappSharedStore.ts";
import { useAutoSync } from "../../hooks/useAutoSync.ts";
import { useI18n } from "../../i18n.tsx";
import {
  clearPendingWhatsAppCompose,
  getPendingWhatsAppCompose,
  normalizeWhatsAppPhone,
  type PendingWhatsAppCompose,
} from "../../lib/navFocus.ts";
import { toLatinDigits } from "../../shared/latinDigits.ts";
import { WASIT_UI_CLASSES } from "../../styles/designTokens.ts";
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEAL, INPUT_CLS, Modal } from "../ui.tsx";
import { SmartCombobox } from "../ui/SmartCombobox.tsx";
import { EntityJumpLink } from "../ui/EntityJumpLink.tsx";
import { EntityActivityLogPanel } from "../logs/EntityActivityLogPanel.tsx";
import type {
  WhatsAppAccountRecord,
  WhatsAppChatThread,
  WhatsAppConversationMeta,
  WhatsAppInternalNote,
  WhatsAppLinkMethod,
  WhatsAppMessageRecord,
} from "../../shared/types.ts";import type {
  OpsCandidateOption,
  OpsKpiCounters,
  OpsStationPayload,
  OpsTabKey,
} from "./types.ts";
import { WhatsAppKpiHeader } from "./WhatsAppKpiHeader.tsx";
import { WhatsAppAccountsSidebar } from "./WhatsAppAccountsSidebar.tsx";
import { WhatsAppInboxList } from "./WhatsAppInboxList.tsx";
import { WhatsAppContextualToolbar } from "./WhatsAppContextualToolbar.tsx";
import { WhatsAppDebtorsTab } from "./WhatsAppDebtorsTab.tsx";
import { WhatsAppCandidatesTab } from "./WhatsAppCandidatesTab.tsx";
import { WhatsAppIncompleteRequestsTab } from "./WhatsAppIncompleteRequestsTab.tsx";
import { WhatsAppTasksTab } from "./WhatsAppTasksTab.tsx";
import { WhatsAppTemplatesPanel } from "./WhatsAppTemplatesPanel.tsx";
import { WhatsAppTeamPerformancePanel } from "./WhatsAppTeamPerformancePanel.tsx";
import { WhatsAppBulkCampaignTab } from "./WhatsAppBulkCampaignTab.tsx";
import { WhatsAppAutomationPanel } from "./WhatsAppAutomationPanel.tsx";
import { WhatsAppShortcutsPanel } from "./WhatsAppShortcutsPanel.tsx";
import { LatinDateInput, LatinDateTimeInput } from "../ui/LatinDateTimeInput.tsx";

const EMPTY_KPI: OpsKpiCounters = {
  activeConversations: 0,
  unread: 0,
  unassigned: 0,
  overdue: 0,
  totalDebtors: 0,
  upcomingInterviews: 0,
  incompleteRequests: 0,
  tasksOverdue: 0,
  pendingPromises: 0,
};

export function WhatsAppOpsCenter({
  initialChatId,
  initialPhone,
  initialClientId,
  entityType,
  entityCode,
  contactName,
  prefillText,
  canViewSectionLogs = false,
  canViewFinance = true,
  currentUserId = "",
  onToast,
}: {
  initialChatId?: string;
  initialPhone?: string;
  initialClientId?: string;
  entityType?: "client" | "candidate";
  entityCode?: string;
  contactName?: string;
  prefillText?: string;
  canViewSectionLogs?: boolean;
  canViewFinance?: boolean;
  currentUserId?: string;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { lang, t } = useI18n();
  const isAr = lang === "ar";
  const shared = useSharedWhatsAppState();
  const station = shared.station;
  const kpi = shared.kpi;
  const selectedAccountId = shared.selectedAccountId;
  const setSelectedAccountId = setSharedSelectedAccountId;
  const activeChatId = shared.activeChatId;
  const setActiveChatId = setSharedActiveChatId;
  const messages = useMemo(
    () => (activeChatId ? shared.messagesByChatId[activeChatId] || [] : []),
    [activeChatId, shared.messagesByChatId]
  );
  const internalNotes = useMemo(
    () => (activeChatId ? shared.notesByChatId[activeChatId] || [] : []),
    [activeChatId, shared.notesByChatId]
  );

  const [activeTab, setActiveTab] = useState<OpsTabKey>("inbox");
  const [mobilePane, setMobilePane] = useState<"inbox" | "chat" | "accounts">(() =>
    initialChatId || initialPhone ? "chat" : "inbox"
  );
  const [loading, setLoading] = useState(() => !shared.hasLoadedOnce);
  const loadingMsgs = Boolean(activeChatId && shared.loadingChatId === activeChatId);

  // Composer state (preserved across SSE refreshes)
  const [messageText, setMessageText] = useState(prefillText || "");
  const [sending, setSending] = useState(false);
  const [replyToMessage, setReplyToMessage] = useState<WhatsAppMessageRecord | null>(null);
  // ── Neon 4 state ──────────────────────────────────────────────────────────
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() =>
    typeof localStorage !== "undefined" &&
    localStorage.getItem("wasit_wa_accounts_collapsed") === "true"
  );
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showStarredOnly, setShowStarredOnly] = useState(false);
  const [openMsgMenuId, setOpenMsgMenuId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingMsgText, setEditingMsgText] = useState("");
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleAt, setScheduleAt] = useState("");
  const [scheduledMsgs, setScheduledMsgs] = useState<
    Array<{ id: string; text: string; scheduledAt: string; status: string }>
  >([]);
  const [forwardModalOpen, setForwardModalOpen] = useState(false);
  const [forwardMsgId, setForwardMsgId] = useState<string | null>(null);
  const [forwardTargets, setForwardTargets] = useState<string[]>([]);

  // Missing-Number Handoff
  const [pendingCompose, setPendingCompose] = useState<PendingWhatsAppCompose | null>(() =>
    getPendingWhatsAppCompose()
  );
  const [composePhone, setComposePhone] = useState("");
  const [composeSaveToProfile, setComposeSaveToProfile] = useState(true);
  const [composeSelectedRecipient, setComposeSelectedRecipient] = useState("");
  const [composeBusy, setComposeBusy] = useState(false);

  // Modals
  const [newAccOpen, setNewAccOpen] = useState(false);
  const [newAccLabel, setNewAccLabel] = useState("");
  const [newAccDept, setNewAccDept] = useState("خدمة العملاء");
  const [newAccMethod, setNewAccMethod] = useState<WhatsAppLinkMethod>("QR");
  const [newAccPhone, setNewAccPhone] = useState("");
  const [linkingBusyId, setLinkingBusyId] = useState<string | null>(null);

  const [startChatOpen, setStartChatOpen] = useState(false);
  const [startChatPhone, setStartChatPhone] = useState("");
  const [startChatClientId, setStartChatClientId] = useState("");

  const [cvPickerOpen, setCvPickerOpen] = useState(false);
  const [cvSearch, setCvSearch] = useState("");

  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [noteBody, setNoteBody] = useState("");

  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskPriority, setTaskPriority] = useState<"LOW" | "NORMAL" | "HIGH" | "URGENT">("NORMAL");
  const [taskDueAt, setTaskDueAt] = useState("");

  const [tagInput, setTagInput] = useState("");
  const [showLogs, setShowLogs] = useState(false);

  // Batch 3: Unified Search, مساعد وسيط, Timeline, Link/Unlink, Automation, TeamPerf, Templates
  const [globalQuery, setGlobalQuery] = useState("");
  const [globalResults, setGlobalResults] = useState<
    Array<{ kind: string; id: string; title: string; subtitle: string; phone?: string | null }>
  >([]);
  const [searchingGlobal, setSearchingGlobal] = useState(false);
  const [botBusy, setBotBusy] = useState(false);
  const [botResult, setBotResult] = useState<{
    action: string;
    tier: string;
    resultText: string;
    suggestedReply?: string;
    nextBestAction?: { labelAr: string; labelEn: string; actionType: string; requiresApproval: boolean } | null;
  } | null>(null);
  const [timelineModalOpen, setTimelineModalOpen] = useState(false);
  const [entityTimeline, setEntityTimeline] = useState<
    Array<{ id: string; source: string; title: string; detail: string; createdAt: string }>
  >([]);
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkEntityType, setLinkEntityType] = useState<"client" | "candidate">("client");
  const [linkEntityId, setLinkEntityId] = useState("");
  const [templatesModalOpen, setTemplatesModalOpen] = useState(false);
  const [automationModalOpen, setAutomationModalOpen] = useState(false);
  const [teamPerfModalOpen, setTeamPerfModalOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messageInputRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const autoOpenedRef = useRef("");

  const loadAll = useCallback(
    async (silent = false, forceOverride?: boolean) => {
      if (!silent && !shared.hasLoadedOnce) setLoading(true);
      try {
        await loadWhatsAppStation({
          force: forceOverride ?? !silent,
          includeKpi: true,
          silent,
          preferredChatId: initialChatId || null,
          skipDefaultChatSelection: Boolean(initialPhone),
        });
      } catch (err) {
        if (!silent) onToast("error", (err as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [initialChatId, initialPhone, onToast, shared.hasLoadedOnce]
  );

  const loadChatDetails = useCallback(async (chatId: string, silent = false) => {
    try {
      await loadWhatsAppChatThread(chatId, {
        force: !silent,
        includeNotes: true,
        silent,
      });
    } catch {
      // ignore transient SSE errors
    }
  }, []);

  useEffect(() => {
    void loadAll(shared.hasLoadedOnce);
  }, [loadAll, shared.hasLoadedOnce]);

  useEffect(() => {
    if (initialChatId) {
      setActiveTab("inbox");
      setMobilePane("chat");
      setSharedActiveChatId(initialChatId);
    }
  }, [initialChatId]);

  useEffect(() => {
    if (activeChatId) void loadChatDetails(activeChatId);
  }, [activeChatId, loadChatDetails]);

  // Neon 4: load scheduled messages when chat changes
  useEffect(() => {
    if (!activeChatId) {
      setScheduledMsgs([]);
      return;
    }
    apiRequest<Array<{ id: string; text: string; scheduledAt: string; status: string }>>(
      `/whatsapp/ops/scheduled?chatId=${activeChatId}`
    )
      .then((list) => setScheduledMsgs(list || []))
      .catch(() => {});
  }, [activeChatId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, internalNotes.length]);

  useEffect(() => {
    if (prefillText) setMessageText(prefillText);
  }, [prefillText]);

  // Listen to pendingWhatsAppCompose across all modules
  useEffect(() => {
    const syncCompose = () => {
      const pending = getPendingWhatsAppCompose();
      if (pending) {
        setPendingCompose(pending);
        setActiveTab("inbox");
        if (pending.messageText) setMessageText(pending.messageText);
      }
    };
    syncCompose();
    window.addEventListener("wasit:whatsapp-compose", syncCompose);
    return () => window.removeEventListener("wasit:whatsapp-compose", syncCompose);
  }, []);

  // Deep-link ?phone=... from other modules (skip if initialChatId already selected an existing chat)
  useEffect(() => {
    if (initialChatId && station.chats.some((c) => c.id === initialChatId)) {
      setActiveTab("inbox");
      setActiveChatId(initialChatId);
      return;
    }
    const cleanPhone = (initialPhone || "").trim();
    const key = `${cleanPhone}:${entityType || ""}:${entityCode || ""}`;
    if (!cleanPhone || autoOpenedRef.current === key) return;
    autoOpenedRef.current = key;
    void apiRequest<{ chat: WhatsAppChatThread }>("/whatsapp/chats/start", {
      method: "POST",
      body: {
        phone: cleanPhone,
        clientId: initialClientId || null,
        displayName: contactName || undefined,
        entityType: entityType || null,
        entityCode: entityCode || null,
      },
    })
      .then((res) => {
        setActiveTab("inbox");
        setMobilePane("chat");
        setActiveChatId(res.chat.id);
        void loadAll(true);
        window.setTimeout(() => messageInputRef.current?.focus(), 120);
      })
      .catch((err) => onToast("error", (err as Error).message));
  }, [initialChatId, initialPhone, initialClientId, entityType, entityCode, contactName, station.chats, loadAll, onToast, setActiveChatId]);

  // SSE background sync — NEVER resets messageText, activeChatId, or open modals
  useAutoSync(
    () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      void loadAll(true, true);
      if (activeChatId) void loadChatDetails(activeChatId, true);
    },
    ["all"],
    { intervalMs: 4500 }
  );

  const selectedAccount = useMemo(
    () => station.accounts.find((a) => a.id === selectedAccountId) || station.accounts[0] || null,
    [station.accounts, selectedAccountId]
  );

  // Fast-poll while QR / Pairing is actively connecting so it appears promptly even if SSE lags
  useEffect(() => {
    const status = selectedAccount?.status;
    if (status !== "CONNECTING" && status !== "WAITING_QR" && status !== "WAITING_PAIRING") {
      return;
    }
    const timer = window.setInterval(() => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      void loadAll(true, true);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [selectedAccount?.status, loadAll]);

  const activeChat = useMemo(
    () => station.chats.find((c) => c.id === activeChatId) || null,
    [station.chats, activeChatId]
  );

  // Merge WhatsApp messages & Private Internal Notes chronologically in stream
  const timelineItems = useMemo(() => {
    const msgs = messages.map((m) => ({ kind: "MESSAGE" as const, createdAt: m.createdAt, data: m }));
    const notes = internalNotes.map((n) => ({ kind: "NOTE" as const, createdAt: n.createdAt, data: n }));
    return [...msgs, ...notes].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
  }, [messages, internalNotes]);

  const recipientPickerOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string; subtitle?: string; keywords?: string[] }> = [];
    const seen = new Set<string>();
    for (const cl of station.clients) {
      const norm = normalizeWhatsAppPhone(cl.phone);
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      opts.push({
        value: `client|${cl.id}|${norm}|${cl.name}|${cl.code}`,
        label: `${cl.name} (${cl.code})`,
        subtitle: `عميل • +${norm}`,
        keywords: [cl.name, cl.code, cl.phone, norm],
      });
    }
    for (const ch of station.chats) {
      const norm = normalizeWhatsAppPhone(ch.phone);
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      opts.push({
        value: `${ch.entityType || "client"}|${ch.clientId || ""}|${norm}|${ch.clientName || ch.displayName}|${ch.entityCode || ""}`,
        label: `${ch.clientName || ch.displayName}${ch.entityCode ? ` (${ch.entityCode})` : ""}`,
        subtitle: `${ch.entityType === "candidate" ? "مرشح" : "جهة اتصال"} • +${norm}`,
        keywords: [ch.displayName, ch.clientName || "", ch.phone, norm],
      });
    }
    return opts;
  }, [station.clients, station.chats]);

  // ─── Actions ───────────────────────────────────────────────────────────────

  const updateChatMeta = async (patch: Partial<WhatsAppConversationMeta>) => {
    if (!activeChat) return;
    try {
      await apiRequest("/whatsapp/ops/conversation-meta", {
        method: "POST",
        body: { chatId: activeChat.id, ...patch },
      });
      await loadAll(true);
    } catch (err) {
      onToast("error", (err as Error).message);
    }
  };

  // ── Neon 4 handlers ──────────────────────────────────────────────────────

  const toggleSidebarCollapse = useCallback(() => {
    setSidebarCollapsed((v) => {
      const next = !v;
      localStorage.setItem("wasit_wa_accounts_collapsed", String(next));
      return next;
    });
  }, []);

  const handleConversationAction = useCallback(
    async (chatId: string, action: string) => {
      try {
        await apiRequest(`/whatsapp/ops/conversation-actions/${encodeURIComponent(chatId)}`, {
          method: "PATCH",
          body: { action },
        });
        void loadAll(true);
      } catch (err) {
        onToast("error", err instanceof Error ? err.message : (isAr ? "فشل تنفيذ الإجراء" : "Action failed"));
      }
    },
    [isAr, onToast, loadAll]
  );

  const handleStarMsg = useCallback(
    async (msgId: string, star: boolean) => {
      try {
        await apiRequest(`/whatsapp/ops/messages/${msgId}/star`, {
          method: star ? "POST" : "DELETE",
        });
        if (activeChatId) void loadChatDetails(activeChatId, true);
      } catch (err) {
        onToast("error", err instanceof Error ? err.message : (isAr ? "فشل تمييز الرسالة" : "Star failed"));
      }
    },
    [isAr, onToast, activeChatId, loadChatDetails]
  );

  const handleEditMsg = useCallback(
    async (msgId: string, newText: string) => {
      try {
        const res = await apiRequest<{ ok: boolean; notice?: string }>(`/whatsapp/ops/messages/${msgId}/edit`, {
          method: "PATCH",
          body: { newText },
        });
        setEditingMsgId(null);
        setEditingMsgText("");
        if (res?.notice) onToast("info", res.notice);
        if (activeChatId) void loadChatDetails(activeChatId, true);
      } catch (err) {
        onToast("error", err instanceof Error ? err.message : (isAr ? "فشل تعديل الرسالة" : "Edit failed"));
      }
    },
    [isAr, onToast, activeChatId, loadChatDetails]
  );

  const handleDeleteForMe = useCallback(
    async (msgId: string) => {
      try {
        await apiRequest(`/whatsapp/ops/messages/${msgId}`, { method: "DELETE" });
        if (activeChatId) void loadChatDetails(activeChatId, true);
      } catch (err) {
        onToast("error", err instanceof Error ? err.message : (isAr ? "فشل الحذف" : "Delete failed"));
      }
    },
    [isAr, onToast, activeChatId, loadChatDetails]
  );

  const handleDeleteForEveryone = useCallback(
    async (msgId: string) => {
      if (
        !window.confirm(
          isAr ? "حذف للجميع؟ لا يمكن التراجع." : "Delete for everyone? Cannot undo."
        )
      )
        return;
      try {
        const res = await apiRequest<{ ok: boolean; notice?: string }>(`/whatsapp/ops/messages/${msgId}/everyone`, {
          method: "DELETE",
        });
        if (res?.notice) onToast("info", res.notice);
        if (activeChatId) void loadChatDetails(activeChatId, true);
      } catch (err) {
        onToast("error", err instanceof Error ? err.message : (isAr ? "فشل الحذف للجميع" : "Delete for everyone failed"));
      }
    },
    [isAr, onToast, activeChatId, loadChatDetails]
  );

  const handleScheduleMsg = useCallback(async () => {
    if (!scheduleAt || !activeChat || !messageText.trim()) return;
    try {
      const jid = activeChat.jid || `${activeChat.phone}@s.whatsapp.net`;
      await apiRequest("/whatsapp/ops/scheduled", {
        method: "POST",
        body: {
          chatId: activeChat.id,
          jid,
          phone: activeChat.phone || jid.replace(/@.*/, ""),
          text: messageText.trim(),
          scheduledAt: new Date(scheduleAt).toISOString(),
          accountId: activeChat.accountId,
        },
      });
      setMessageText("");
      setScheduleOpen(false);
      setScheduleAt("");
      onToast("success", isAr ? "تم جدولة الرسالة بنجاح" : "Message scheduled");
      const list = await apiRequest<
        Array<{ id: string; text: string; scheduledAt: string; status: string }>
      >(`/whatsapp/ops/scheduled?chatId=${activeChat.id}`);
      setScheduledMsgs(list || []);
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : (isAr ? "فشل الجدولة" : "Schedule failed"));
    }
  }, [scheduleAt, activeChat, messageText, isAr, onToast]);

  const handleCancelScheduled = useCallback(
    async (id: string) => {
      try {
        await apiRequest(`/whatsapp/ops/scheduled/${id}/cancel`, { method: "PATCH" });
        setScheduledMsgs((prev) => prev.filter((s) => s.id !== id));
      } catch (err) {
        onToast("error", err instanceof Error ? err.message : (isAr ? "فشل إلغاء الجدولة" : "Cancel failed"));
      }
    },
    [isAr, onToast]
  );

  const handleSendText = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeChat || !messageText.trim()) return;
    setSending(true);
    try {
      const payloadText = replyToMessage
        ? `> ${replyToMessage.body.slice(0, 80)}\n${messageText.trim()}`
        : messageText.trim();
      await apiRequest("/whatsapp/send", {
        method: "POST",
        body: {
          accountId: selectedAccount?.status === "CONNECTED" ? selectedAccount.id : undefined,
          chatId: activeChat.id,
          text: payloadText,
        },
      });
      setMessageText("");
      setReplyToMessage(null);
      await loadChatDetails(activeChat.id, true);
      await loadAll(true);
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setSending(false);
    }
  };

  const handleAttachFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !activeChat) return;
    setSending(true);
    try {
      const contentBase64 = await fileToBase64(file);
      await apiRequest("/whatsapp/send", {
        method: "POST",
        body: {
          accountId: selectedAccount?.status === "CONNECTED" ? selectedAccount.id : undefined,
          chatId: activeChat.id,
          text: messageText.trim() || undefined,
          attachment: {
            fileName: file.name,
            mimeType: file.type || "application/octet-stream",
            contentBase64,
          },
        },
      });
      setMessageText("");
      onToast("success", t("تم إرسال المرفق بنجاح", "Attachment sent"));
      await loadChatDetails(activeChat.id, true);
      await loadAll(true);
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setSending(false);
    }
  };

  const handleSendCv = async (cand: OpsCandidateOption) => {
    if (!activeChat || !cand.cvDocumentId) {
      onToast("error", t("لا توجد سيرة ذاتية مرفوعة لهذا المرشح", "No CV file found"));
      return;
    }
    setSending(true);
    try {
      await apiRequest("/whatsapp/send", {
        method: "POST",
        body: {
          accountId: selectedAccount?.status === "CONNECTED" ? selectedAccount.id : undefined,
          chatId: activeChat.id,
          vaultDocumentId: cand.cvDocumentId,
          text: `السيرة الذاتية للمرشح: ${cand.fullName} (${cand.profession} - ${cand.nationality})`,
        },
      });
      setCvPickerOpen(false);
      onToast("success", t("تم إرسال السيرة الذاتية", "CV sent"));
      await loadChatDetails(activeChat.id, true);
      await loadAll(true);
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setSending(false);
    }
  };

  const handleSaveInternalNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChat || !noteBody.trim()) return;
    try {
      await apiRequest("/whatsapp/ops/notes", {
        method: "POST",
        body: { chatId: activeChat.id, body: noteBody.trim() },
      });
      setNoteBody("");
      setNoteModalOpen(false);
      onToast("success", t("تم حفظ الملاحظة الداخلية (لن تُرسل للعميل)", "Internal note saved"));
      await loadChatDetails(activeChat.id, true);
    } catch (err) {
      onToast("error", (err as Error).message);
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    try {
      await apiRequest("/whatsapp/ops/tasks", {
        method: "POST",
        body: {
          chatId: activeChat?.id || null,
          linkedEntityType: activeChat?.entityType === "candidate" ? "candidate" : "client",
          linkedEntityId: activeChat?.clientId || null,
          linkedEntityCode: activeChat?.entityCode || null,
          title: taskTitle.trim(),
          priority: taskPriority,
          dueAt: taskDueAt || null,
        },
      });
      setTaskTitle("");
      setTaskDueAt("");
      setTaskModalOpen(false);
      onToast("success", t("تم إنشاء مهمة المتابعة", "Follow-up task created"));
      await loadAll(true);
    } catch (err) {
      onToast("error", (err as Error).message);
    }
  };

  const handleOpenChatByPhone = useCallback(
    (
      phone: string,
      entityId?: string | null,
      name?: string | null,
      prefill?: string,
      etype?: "client" | "candidate"
    ) => {
      void apiRequest<{ chat: WhatsAppChatThread }>("/whatsapp/chats/start", {
        method: "POST",
        body: {
          phone: normalizeWhatsAppPhone(phone),
          clientId: entityId || null,
          displayName: name || undefined,
          entityType: etype || "client",
        },
      })
        .then((res) => {
          setActiveTab("inbox");
          setActiveChatId(res.chat.id);
          if (prefill) setMessageText(prefill);
          void loadAll(true);
        })
        .catch((err) => onToast("error", (err as Error).message));
    },
    [loadAll, onToast]
  );

  // Batch 3 Handlers: Cross-module Search, مساعد وسيط, Unified Timeline, Safe Link/Unlink
  const handleGlobalSearch = async (q: string) => {
    setGlobalQuery(q);
    if (!q.trim()) {
      setGlobalResults([]);
      return;
    }
    setSearchingGlobal(true);
    try {
      const res = await apiRequest<{
        results: Array<{ kind: string; id: string; title: string; subtitle: string; phone?: string | null }>;
      }>(`/whatsapp/ops/search?q=${encodeURIComponent(q.trim())}`);
      setGlobalResults(res.results || []);
    } catch {
      setGlobalResults([]);
    } finally {
      setSearchingGlobal(false);
    }
  };

  const runBotAssist = async (
    action:
      | "summarize"
      | "suggest_reply"
      | "rephrase"
      | "translate_en"
      | "translate_ar"
      | "extract_claims"
      | "next_best_action"
  ) => {
    if (!activeChat) return;
    setBotBusy(true);
    try {
      const res = await apiRequest<{
        action: string;
        tier: string;
        resultText: string;
        suggestedReply?: string;
        nextBestAction?: { labelAr: string; labelEn: string; actionType: string; requiresApproval: boolean } | null;
      }>("/whatsapp/ops/bot-assist", {
        method: "POST",
        body: {
          chatId: activeChat.id,
          action,
          draftText: messageText,
          language: isAr ? "ar" : "en",
        },
      });
      setBotResult(res);
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setBotBusy(false);
    }
  };

  const openEntityTimeline = async () => {
    if (!activeChat?.clientId) return;
    setTimelineModalOpen(true);
    try {
      const et = activeChat.entityType === "candidate" ? "candidate" : "client";
      const res = await apiRequest<{
        timeline: Array<{ id: string; source: string; title: string; detail: string; createdAt: string }>;
      }>(`/whatsapp/ops/timeline/${et}/${activeChat.clientId}`);
      setEntityTimeline(res.timeline || []);
    } catch (err) {
      onToast("error", (err as Error).message);
    }
  };

  const handleSaveLinkEntity = async (unlink = false) => {
    if (!activeChat) return;
    try {
      await apiRequest("/whatsapp/ops/link-entity", {
        method: "PATCH",
        body: {
          chatId: activeChat.id,
          entityType: unlink ? null : linkEntityType,
          entityId: unlink ? null : linkEntityId || null,
        },
      });
      setLinkModalOpen(false);
      onToast("success", unlink ? t("تم فك ارتباط المحادثة", "Chat unlinked") : t("تم ربط المحادثة بالملف", "Chat linked to entity"));
      await loadAll(true);
    } catch (err) {
      onToast("error", (err as Error).message);
    }
  };

  const handleConfirmPendingCompose = async (
    overridePhone?: string,
    overrideName?: string,
    overrideEntityId?: string
  ) => {
    const norm = normalizeWhatsAppPhone(overridePhone || composePhone);
    if (!norm) {
      onToast("error", t("يرجى إدخال رقم جوال صحيح أو اختيار مستلم", "Enter valid phone or select recipient"));
      return;
    }
    setComposeBusy(true);
    try {
      if (composeSaveToProfile && pendingCompose?.entityId && !overridePhone) {
        try {
          const ep =
            pendingCompose.entityType === "candidate"
              ? `/candidates/${pendingCompose.entityId}`
              : `/customers/${pendingCompose.entityId}`;
          await apiRequest(ep, { method: "PATCH", body: { phone: norm } });
        } catch {
          // non-blocking
        }
      }
      const res = await apiRequest<{ chat: WhatsAppChatThread }>("/whatsapp/chats/start", {
        method: "POST",
        body: {
          phone: norm,
          clientId: overrideEntityId || pendingCompose?.entityId || null,
          displayName: overrideName || pendingCompose?.recipientName || undefined,
          entityType: pendingCompose?.entityType === "candidate" ? "candidate" : "client",
          entityCode: pendingCompose?.entityCode || null,
        },
      });
      if (pendingCompose?.messageText) setMessageText(pendingCompose.messageText);
      clearPendingWhatsAppCompose();
      setPendingCompose(null);
      setComposePhone("");
      setComposeSelectedRecipient("");
      await loadAll(true);
      setActiveChatId(res.chat.id);
      onToast("success", t("تم فتح المحادثة وتجهيز الرسالة والمرفق", "Conversation opened"));
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setComposeBusy(false);
    }
  };

  // Account actions
  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAccLabel.trim()) return;
    try {
      const res = await apiRequest<{ account: WhatsAppAccountRecord }>("/whatsapp/accounts", {
        method: "POST",
        body: {
          label: newAccLabel.trim(),
          department: newAccDept.trim() || "خدمة العملاء",
          linkMethod: newAccMethod,
          phoneNumber: newAccPhone.trim() || undefined,
        },
      });
      setNewAccOpen(false);
      setNewAccLabel("");
      setNewAccPhone("");
      setSelectedAccountId(res.account.id);
      onToast("success", t("تم إنشاء حساب واتساب جديد", "WhatsApp account created"));
      await loadAll(true);
    } catch (err) {
      onToast("error", (err as Error).message);
    }
  };

  const handleStartLink = async (accountId: string, method: WhatsAppLinkMethod, phoneNumber?: string) => {
    setLinkingBusyId(accountId);
    try {
      const res = await apiRequest<{ account?: WhatsAppAccountRecord }>(
        `/whatsapp/accounts/${accountId}/link`,
        {
          method: "POST",
          body: { method, phoneNumber: phoneNumber?.trim() || undefined, forceFresh: true },
        }
      );
      if (res?.account) {
        updateSharedStation((prev) => ({
          ...prev,
          accounts: (prev.accounts || []).map((a) => (a.id === accountId ? res.account! : a)),
        }));
      }
      await loadAll(true, true);
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setLinkingBusyId(null);
    }
  };

  const handleDisconnect = async (accountId: string) => {
    setLinkingBusyId(accountId);
    try {
      await apiRequest(`/whatsapp/accounts/${accountId}/disconnect`, { method: "POST" });
      await loadAll(true, true);
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setLinkingBusyId(null);
    }
  };

  const handleDeleteAccount = async (accountId: string) => {
    try {
      await apiRequest(`/whatsapp/accounts/${accountId}`, { method: "DELETE" });
      await loadAll(true);
    } catch (err) {
      onToast("error", (err as Error).message);
    }
  };

  const handleStartManualChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const norm = normalizeWhatsAppPhone(startChatPhone);
    if (!norm) {
      onToast("error", t("أدخل رقم جوال صحيح", "Enter valid phone"));
      return;
    }
    try {
      const res = await apiRequest<{ chat: WhatsAppChatThread }>("/whatsapp/chats/start", {
        method: "POST",
        body: { phone: norm, clientId: startChatClientId || null },
      });
      setStartChatOpen(false);
      setStartChatPhone("");
      setStartChatClientId("");
      setActiveChatId(res.chat.id);
      await loadAll(true);
    } catch (err) {
      onToast("error", (err as Error).message);
    }
  };

  // ── Neon 4: Forward message handler ───────────────────────────────────────
  const handleForwardMsg = useCallback(async () => {
    if (!forwardMsgId || forwardTargets.length === 0) return;
    try {
      await apiRequest(`/whatsapp/ops/messages/${forwardMsgId}/forward`, {
        method: "POST",
        body: { targetChatIds: forwardTargets },
      });
      onToast("success", isAr ? "تم إرسال الرسالة بنجاح" : "Message forwarded");
      setForwardModalOpen(false);
      setForwardMsgId(null);
      setForwardTargets([]);
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : (isAr ? "فشل إرسال الرسالة" : "Forward failed"));
    }
  }, [forwardMsgId, forwardTargets, isAr, onToast]);

  if (loading) {
    return (
      <div className={WASIT_UI_CLASSES.loadingBox}>
        {isAr ? "جارٍ تحميل مركز عمليات واتساب..." : "Loading WhatsApp Operations Center..."}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Top Collapsible Operational KPI Strip & 6 Live-Counter Tabs */}
      <WhatsAppKpiHeader
        kpi={kpi}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        isAr={isAr}
        canViewFinance={canViewFinance}
      />

      {/* Cross-Module Unified Search + Quick Ops Drawers */}
      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-2.5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="relative flex-1 min-w-0 sm:max-w-lg">
          <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={globalQuery}
            onChange={(e) => void handleGlobalSearch(e.target.value)}
            placeholder={
              isAr
                ? "بحث شامل عبر الأقسام (محادثة، عميل، مرشح، طلب، فاتورة)..."
                : "Cross-module search (chats, clients, candidates, requests, invoices)..."
            }
            className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] ps-9 pe-3 py-2 text-xs text-[#0F2933] placeholder:text-slate-400 focus:border-[#0F766E] focus:bg-white focus:ring-2 focus:ring-[#0F766E]/10 focus:outline-none transition-colors"
          />
          {globalQuery && (
            <div className="absolute z-30 mt-1.5 w-full rounded-2xl border border-[#E2E8F0] bg-white shadow-xl max-h-64 overflow-y-auto divide-y divide-[#E2E8F0]">
              {searchingGlobal ? (
                <div className="p-3 text-xs text-slate-400 text-center">
                  {isAr ? "جارٍ البحث..." : "Searching..."}
                </div>
              ) : globalResults.length === 0 ? (
                <div className="p-3 text-xs text-slate-400 text-center">
                  {isAr ? "لا توجد نتائج مطابقة" : "No matches found"}
                </div>
              ) : (
                globalResults.map((r) => (
                  <button
                    key={`${r.kind}-${r.id}`}
                    type="button"
                    onClick={() => {
                      setGlobalQuery("");
                      setGlobalResults([]);
                      if (r.kind === "CHAT") {
                        setActiveTab("inbox");
                        setActiveChatId(r.id);
                        setMobilePane("chat");
                      } else if (r.phone) {
                        handleOpenChatByPhone(
                          r.phone,
                          r.id,
                          r.title,
                          undefined,
                          r.kind === "CANDIDATE" ? "candidate" : "client"
                        );
                        setMobilePane("chat");
                      } else {
                        onToast("info", `${r.title} — ${r.subtitle}`);
                      }
                    }}
                    className="w-full px-3.5 py-2.5 text-start hover:bg-[#F0FDFA] flex items-center justify-between gap-2 text-xs cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-[#0F2933] truncate">{r.title}</div>
                      <div className="text-[10px] text-slate-500 truncate">{r.subtitle}</div>
                    </div>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 shrink-0">
                      {r.kind}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto sm:overflow-visible sm:flex-wrap shrink-0 pb-0.5 sm:pb-0">
          <button
            type="button"
            onClick={() => setTemplatesModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-white px-3 py-2 text-xs font-bold text-[#0F2933] hover:border-[#0F766E] hover:text-[#0F766E] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
            <span>{isAr ? "القوالب الذكية" : "Smart Templates"}</span>
          </button>
          <button
            type="button"
            onClick={() => setAutomationModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-white px-3 py-2 text-xs font-bold text-[#0F2933] hover:border-[#0F766E] hover:text-[#0F766E] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Zap className="w-3.5 h-3.5 text-[#C9A227] shrink-0" />
            <span>{isAr ? "قواعد الأتمتة" : "Automation"}</span>
          </button>
          {station.isAdmin && (
            <button
              type="button"
              onClick={() => setTeamPerfModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-white px-3 py-2 text-xs font-bold text-[#0F2933] hover:border-[#0F766E] hover:text-[#0F766E] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <TrendingUp className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
              <span>{isAr ? "أداء الفريق" : "Team Performance"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Unified Smart Missing-Number Handoff Panel */}
      {pendingCompose && (
        <div className="rounded-xl border-2 border-[#C9A227] bg-amber-50/70 p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h4 className="text-sm font-extrabold text-[#0F2933]">
                {isAr ? "محادثة جديدة / إرسال مستند" : "New Chat / Send Document"}
              </h4>
              <p className="text-xs text-slate-600">
                {pendingCompose.recipientName || pendingCompose.entityCode || (isAr ? "مستلم بدون رقم مسجل" : "Recipient missing phone")}
                {pendingCompose.attachmentPdfName && (
                  <span className="ms-2 inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-[#0F766E] border border-teal-200">
                    <FileText className="w-3 h-3" />
                    {pendingCompose.attachmentPdfName}
                  </span>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                clearPendingWhatsAppCompose();
                setPendingCompose(null);
              }}
              className="rounded-lg p-1 text-slate-500 hover:bg-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-2">
              <label className="block text-xs font-bold text-[#0F2933]">
                {isAr ? "1. إدخال رقم جوال يدوياً (0-9)" : "1. Manual Phone Entry"}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  dir="ltr"
                  value={composePhone}
                  onChange={(e) => setComposePhone(toLatinDigits(e.target.value))}
                  placeholder="05XXXXXXXX / +966..."
                  className={`${INPUT_CLS} font-mono flex-1`}
                />
                <button
                  type="button"
                  disabled={composeBusy || !composePhone.trim()}
                  onClick={() => void handleConfirmPendingCompose()}
                  className={BTN_TEAL}
                >
                  {isAr ? "فتح وإرسال" : "Open & Send"}
                </button>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={composeSaveToProfile}
                  onChange={(e) => setComposeSaveToProfile(e.target.checked)}
                />
                <span>
                  {isAr
                    ? "حفظ الرقم في ملف العميل/المرشح تلقائياً"
                    : "Save phone to entity profile"}
                </span>
              </label>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold text-[#0F2933]">
                {isAr ? "2. أو اختيار مستلم من السجل" : "2. Or Pick Existing Recipient"}
              </label>
              <SmartCombobox
                options={recipientPickerOptions}
                value={composeSelectedRecipient}
                onChange={(val) => {
                  setComposeSelectedRecipient(val);
                  const [, entityId, phone, name] = val.split("|");
                  if (phone) void handleConfirmPendingCompose(phone, name, entityId);
                }}
                placeholder={isAr ? "ابحث باسم العميل أو المرشح..." : "Search recipient..."}
              />
            </div>
          </div>
        </div>
      )}

      {/* TAB 1: 3-ZONE WORKSPACE */}
      {activeTab === "inbox" && (
        <div className="space-y-3">
          {/* Mobile & Tablet Pane Switcher (< 1024px) prevents 3 cramped stacked scroll panels */}
          <div className="lg:hidden grid grid-cols-3 gap-1.5 rounded-2xl border border-[#E2E8F0] bg-white p-1.5 shadow-xs">
            <button
              type="button"
              onClick={() => setMobilePane("inbox")}
              className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                mobilePane === "inbox"
                  ? "bg-[#0F766E] text-white shadow-xs"
                  : "text-[#475569] hover:bg-slate-50"
              }`}
            >
              <Inbox className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{isAr ? "المحادثات" : "Inbox"}</span>
              {kpi.unread > 0 && (
                <span
                  className={`rounded-md px-1 py-0.5 text-[10px] tabular-nums ${
                    mobilePane === "inbox" ? "bg-white/20 text-white" : "bg-[#F0FDFA] text-[#0F766E]"
                  }`}
                >
                  {toLatinDigits(String(kpi.unread))}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobilePane("chat")}
              className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                mobilePane === "chat"
                  ? "bg-[#0F766E] text-white shadow-xs"
                  : "text-[#475569] hover:bg-slate-50"
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{isAr ? "المحادثة" : "Chat"}</span>
            </button>

            <button
              type="button"
              onClick={() => setMobilePane("accounts")}
              className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                mobilePane === "accounts"
                  ? "bg-[#0F766E] text-white shadow-xs"
                  : "text-[#475569] hover:bg-slate-50"
              }`}
            >
              <Smartphone className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{isAr ? "الأجهزة" : "Devices"}</span>
              <span
                className={`rounded-md px-1 py-0.5 text-[10px] tabular-nums ${
                  mobilePane === "accounts" ? "bg-white/20 text-white" : "bg-slate-100 text-[#0F2933]"
                }`}
              >
                {toLatinDigits(String(station.accounts.length))}
              </span>
            </button>
          </div>

          <div className="flex flex-col lg:flex-row gap-3.5 lg:h-[calc(100vh-270px)] lg:min-h-[600px] lg:max-h-[820px]">
            {/* Zone A (Right Sidebar): Accounts & Devices */}
            <div
              className={`${
                mobilePane === "accounts" ? "block h-[62vh] min-h-[420px]" : "hidden lg:block"
              } ${
                sidebarCollapsed ? "w-full lg:w-14 shrink-0" : "w-full lg:w-[240px] xl:w-[256px] shrink-0"
              } lg:h-full transition-all duration-200`}
            >
              <WhatsAppAccountsSidebar
                accounts={station.accounts}
                chats={station.chats}
                selectedAccountId={selectedAccountId}
                isAdmin={station.isAdmin}
                isAr={isAr}
                linkingBusyId={linkingBusyId}
                onSelectAccount={setSelectedAccountId}
                onOpenNewAccountModal={() => setNewAccOpen(true)}
                onStartLink={(id, m, p) => void handleStartLink(id, m, p)}
                onDisconnect={(id) => void handleDisconnect(id)}
                onDeleteAccount={(id) => void handleDeleteAccount(id)}
                collapsed={mobilePane === "accounts" ? false : sidebarCollapsed}
                onToggleCollapse={toggleSidebarCollapse}
              />
            </div>

            {/* Zone B (Center): Shared Team Inbox */}
            <div
              className={`${
                mobilePane === "inbox" ? "block h-[64vh] min-h-[440px]" : "hidden lg:block"
              } min-w-0 w-full ${
                sidebarCollapsed ? "lg:w-[360px] xl:w-[390px]" : "lg:w-[340px] xl:w-[370px]"
              } shrink-0 lg:h-full transition-all duration-200`}
            >
              <WhatsAppInboxList
                chats={station.chats}
                accounts={station.accounts}
                activeChatId={activeChatId}
                currentUserId={currentUserId}
                isAr={isAr}
                onSelectChat={(chatId) => {
                  setActiveChatId(chatId);
                  setMobilePane("chat");
                }}
                onOpenNewChat={() => setStartChatOpen(true)}
                onConversationAction={(chatId, action) =>
                  void handleConversationAction(chatId, action)
                }
                currentUserIsManager={station.isAdmin}
              />
            </div>

            {/* Zone C (Left Workspace): Active Conversation Studio */}
            <div
              className={`${
                mobilePane === "chat" ? "flex h-[68vh] min-h-[480px]" : "hidden lg:flex"
              } rounded-2xl border border-[#E2E8F0] bg-white shadow-xs flex-1 min-w-0 flex-col overflow-hidden lg:h-full`}
            >
              {activeChat ? (
                <>
                  {/* Conversation Header (Explicit flex-col prevents row collapse) */}
                  <div className="px-3.5 sm:px-4 py-3 border-b border-[#E2E8F0] bg-white flex flex-col items-stretch gap-2.5 shrink-0 min-w-0">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => setMobilePane("inbox")}
                          className="lg:hidden min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#0F2933] hover:bg-slate-100 shrink-0 cursor-pointer"
                          aria-label={isAr ? "العودة للمحادثات" : "Back to inbox"}
                        >
                          {isAr ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
                        </button>
                        <div className="w-9 h-9 rounded-full bg-[#0F766E] text-white font-extrabold text-xs flex items-center justify-center shrink-0">
                          {(activeChat.clientName || activeChat.displayName || "?")
                            .trim()
                            .slice(0, 2)
                            .toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <h3 className="text-sm font-extrabold text-[#0F2933] truncate">
                              {activeChat.clientName || activeChat.displayName}
                            </h3>
                            {activeChat.clientId && activeChat.entityCode && (
                              <span className="shrink-0">
                                <EntityJumpLink
                                  entityType={activeChat.entityType === "candidate" ? "candidate" : "client"}
                                  entityId={activeChat.clientId}
                                  label={activeChat.entityCode}
                                />
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-[#64748B] tabular-nums mt-0.5 truncate" dir="ltr">
                            +{toLatinDigits(activeChat.phone)}
                          </div>
                        </div>
                      </div>

                      {/* Status + Priority + Assignee selectors */}
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <select
                          value={activeChat.meta?.status || "NEW"}
                          onChange={(e) =>
                            void updateChatMeta({
                              status: e.target.value as NonNullable<OpsStationPayload["chats"][0]["meta"]>["status"],
                            })
                          }
                          className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-[11px] font-bold text-[#0F2933] focus:border-[#0F766E] focus:bg-white focus:outline-none cursor-pointer"
                        >
                          <option value="NEW">{isAr ? "جديدة" : "New"}</option>
                          <option value="IN_PROGRESS">{isAr ? "قيد المتابعة" : "In Progress"}</option>
                          <option value="WAITING_CUSTOMER">{isAr ? "بانتظار العميل" : "Waiting Client"}</option>
                          <option value="WAITING_EMPLOYEE">{isAr ? "بانتظار الموظف" : "Waiting Staff"}</option>
                          <option value="RESOLVED">{isAr ? "مكتملة" : "Resolved"}</option>
                          <option value="ARCHIVED">{isAr ? "مؤرشفة" : "Archived"}</option>
                        </select>

                        <select
                          value={activeChat.meta?.priority || "NORMAL"}
                          onChange={(e) =>
                            void updateChatMeta({
                              priority: e.target.value as NonNullable<OpsStationPayload["chats"][0]["meta"]>["priority"],
                            })
                          }
                          className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-[11px] font-bold text-[#0F2933] focus:border-[#0F766E] focus:bg-white focus:outline-none cursor-pointer"
                        >
                          <option value="LOW">{isAr ? "منخفضة" : "Low"}</option>
                          <option value="NORMAL">{isAr ? "عادية" : "Normal"}</option>
                          <option value="HIGH">{isAr ? "عالية" : "High"}</option>
                          <option value="URGENT">{isAr ? "عاجلة" : "Urgent"}</option>
                        </select>

                        {station.teamMembers.length > 0 && (
                          <select
                            value={activeChat.meta?.assignedUserId || ""}
                            onChange={(e) =>
                              void updateChatMeta({ assignedUserId: e.target.value || null })
                            }
                            className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-[11px] font-bold text-[#0F2933] max-w-[140px] focus:border-[#0F766E] focus:bg-white focus:outline-none cursor-pointer"
                          >
                            <option value="">{isAr ? "غير مسندة" : "Unassigned"}</option>
                            {station.teamMembers.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.fullName}
                              </option>
                            ))}
                          </select>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowStarredOnly((v) => !v)}
                          className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition cursor-pointer ${
                            showStarredOnly
                              ? "border-[#C9A227] bg-amber-50 text-[#C9A227]"
                              : "border-[#E2E8F0] bg-white text-slate-500 hover:border-[#C9A227] hover:text-[#C9A227]"
                          }`}
                          title={isAr ? "عرض الرسائل المميزة فقط" : "Show starred only"}
                        >
                          <Star className="w-3.5 h-3.5 inline" />
                        </button>
                      </div>
                    </div>

                    {/* Tags & Entity Links Row */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(activeChat.meta?.tags || []).map((tg) => (
                        <span
                          key={tg}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#F0FDFA] border border-[#0F766E]/20 px-2 py-0.5 text-[10px] font-bold text-[#0F766E]"
                        >
                          <Tag className="w-2.5 h-2.5" />
                          {tg}
                          <button
                            type="button"
                            onClick={() =>
                              void updateChatMeta({
                                tags: (activeChat.meta?.tags || []).filter((x) => x !== tg),
                              })
                            }
                            className="hover:text-rose-600 cursor-pointer"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                      <input
                        type="text"
                        value={tagInput}
                        onChange={(e) => setTagInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && tagInput.trim()) {
                            e.preventDefault();
                            const next = Array.from(
                              new Set([...(activeChat.meta?.tags || []), tagInput.trim()])
                            );
                            setTagInput("");
                            void updateChatMeta({ tags: next });
                          }
                        }}
                        placeholder={isAr ? "+ وسم (Enter)" : "+ tag"}
                        className="w-24 rounded-lg border border-dashed border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-[10px] focus:border-[#0F766E] focus:bg-white focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setLinkModalOpen(true)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-0.5 text-[10px] font-bold text-[#0F2933] hover:border-[#0F766E] cursor-pointer"
                      >
                        <Link2 className="w-2.5 h-2.5 text-[#0F766E]" />
                        {activeChat.clientId ? (isAr ? "تعديل الربط" : "Relink") : isAr ? "ربط بملف" : "Link Entity"}
                      </button>
                      {activeChat.clientId && (
                        <button
                          type="button"
                          onClick={() => void openEntityTimeline()}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-0.5 text-[10px] font-bold text-[#0F766E] hover:bg-teal-50 cursor-pointer"
                        >
                          <History className="w-2.5 h-2.5" />
                          {isAr ? "الخط الزمني الموحّد" : "Unified Timeline"}
                        </button>
                      )}
                      {canViewSectionLogs && (
                        <button
                          type="button"
                          onClick={() => setShowLogs((v) => !v)}
                          className="ms-auto text-[10px] font-bold text-[#0F766E] hover:underline cursor-pointer"
                        >
                          {showLogs ? (isAr ? "إخفاء السجل" : "Hide Logs") : isAr ? "سجل النشاط" : "Logs"}
                        </button>
                      )}
                    </div>
                  </div>

                {/* Dynamic Contextual Action Toolbar */}
                <WhatsAppContextualToolbar
                  activeChat={activeChat}
                  isAr={isAr}
                  canViewFinance={canViewFinance}
                  onPrefillMessage={(txt) => {
                    setMessageText(txt);
                    messageInputRef.current?.focus();
                  }}
                  onOpenCvPicker={() => setCvPickerOpen(true)}
                  onAttachFile={() => fileInputRef.current?.click()}
                  onOpenInternalNote={() => setNoteModalOpen(true)}
                  onOpenTaskModal={() => setTaskModalOpen(true)}
                  onOpenEntityProfile={() => {
                    onToast("info", isAr ? "استخدم شارة الملف أعلاه للانتقال المباشر" : "Use entity chip above");
                  }}
                  onRequestAiSummary={() => {
                    onToast("info", isAr ? "سيتم تفعيل ملخص مساعد وسيط المدمج في الدفعة 3" : "AI summary coming in Batch 3");
                  }}
                />

                {/* Optional Section Logs */}
                {showLogs && activeChat.clientId && (
                  <div className="max-h-40 overflow-y-auto border-b border-[#E2E8F0] bg-slate-50 p-2">
                    <EntityActivityLogPanel
                      entityType={activeChat.entityType === "candidate" ? "candidate" : "client"}
                      entityId={activeChat.clientId}
                    />
                  </div>
                )}

                {/* Message & Internal Notes Stream */}
                <div className="flex-1 overflow-y-auto p-3 space-y-2.5 bg-[#F8FAFC]">
                  {loadingMsgs && (
                    <div className="text-center text-xs text-slate-400 py-4">
                      {isAr ? "جارٍ تحميل الرسائل..." : "Loading messages..."}
                    </div>
                  )}

                  {timelineItems.map((item) => {
                    if (item.kind === "NOTE") {
                      const n = item.data;
                      return (
                        <div
                          key={`note-${n.id}`}
                          className="mx-auto max-w-[92%] rounded-xl border-2 border-[#C9A227]/60 bg-amber-50 p-2.5 text-xs shadow-xs"
                        >
                          <div className="flex items-center justify-between gap-2 text-[10px] font-extrabold text-amber-900">
                            <span className="inline-flex items-center gap-1">
                              <Lock className="w-3 h-3" />
                              {isAr ? "ملاحظة داخلية خاصة (لا تُرسل للعميل)" : "Private Internal Note"}
                            </span>
                            <span>{n.authorName}</span>
                          </div>
                          <p className="mt-1 whitespace-pre-wrap text-[#0F2933]">{toLatinDigits(n.body)}</p>
                          <div className="mt-1 text-[10px] text-amber-700 tabular-nums text-end">
                            {toLatinDigits(new Date(n.createdAt).toLocaleString("en-GB"))}
                          </div>
                        </div>
                      );
                    }

                    const m = item.data;
                    const isOut = m.direction === "OUTBOUND";
                    const isVoiceTranscript = m.body.startsWith("🎙️");

                    // Neon 4: hide deleted-for-me and apply starred filter
                    if (((m as any).deletedForMeByUserIds || []).includes(currentUserId)) return null;
                    if (showStarredOnly && !(m as any).isStarred) return null;

                    return (
                      <div
                        key={m.id}
                        className={`flex ${isOut ? "justify-end" : "justify-start"}`}
                      >
                        <div
                          className={`group relative max-w-[82%] rounded-2xl px-3 py-2 text-xs shadow-xs ${
                            isOut
                              ? "bg-[#0F766E] text-white rounded-be-sm"
                              : "bg-white text-[#0F2933] border border-[#E2E8F0] rounded-bs-sm"
                          }`}
                        >
                          {/* Neon 4: ⋮ hover action menu */}
                          <div className="absolute top-1 end-1 opacity-0 group-hover:opacity-100 transition z-10">
                            <button
                              type="button"
                              onClick={() =>
                                setOpenMsgMenuId(openMsgMenuId === m.id ? null : m.id)
                              }
                              className={`rounded p-0.5 ${
                                isOut
                                  ? "text-teal-200 hover:text-white hover:bg-white/20"
                                  : "text-slate-400 hover:text-[#0F2933] hover:bg-slate-100"
                              }`}
                            >
                              <MoreVertical className="w-3 h-3" />
                            </button>
                            {openMsgMenuId === m.id && (
                              <div className="absolute end-0 top-5 z-50 min-w-[160px] rounded-xl border border-[#E2E8F0] bg-white shadow-xl py-1 text-xs text-[#0F2933]">
                                <button
                                  type="button"
                                  onClick={() => {
                                    void handleStarMsg(m.id, !(m as any).isStarred);
                                    setOpenMsgMenuId(null);
                                  }}
                                  className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-teal-50"
                                >
                                  <Star className="w-3 h-3 text-[#C9A227]" />
                                  {(m as any).isStarred
                                    ? isAr ? "إلغاء التمييز" : "Unstar"
                                    : isAr ? "تمييز ⭐" : "Star ⭐"}
                                </button>
                                {isOut && !(m as any).deletedForEveryone && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMsgId(m.id);
                                      setEditingMsgText(m.body);
                                      setOpenMsgMenuId(null);
                                    }}
                                    className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-teal-50"
                                  >
                                    <Edit2 className="w-3 h-3 text-slate-500" />
                                    {isAr ? "تعديل" : "Edit"}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setForwardMsgId(m.id);
                                    setForwardModalOpen(true);
                                    setOpenMsgMenuId(null);
                                  }}
                                  className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-teal-50"
                                >
                                  <Forward className="w-3 h-3 text-slate-500" />
                                  {isAr ? "إعادة إرسال" : "Forward"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    void handleDeleteForMe(m.id);
                                    setOpenMsgMenuId(null);
                                  }}
                                  className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-rose-50 text-rose-600"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  {isAr ? "حذف بالنسبة لي" : "Delete for Me"}
                                </button>
                                {isOut && station.isAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void handleDeleteForEveryone(m.id);
                                      setOpenMsgMenuId(null);
                                    }}
                                    className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-rose-50 text-rose-700 font-bold"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    {isAr ? "حذف للجميع" : "Delete for Everyone"}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          {isVoiceTranscript && (
                            <div
                              className={`mb-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                isOut ? "bg-white/20 text-white" : "bg-teal-50 text-[#0F766E]"
                              }`}
                            >
                              <Mic className="w-3 h-3" />
                              <span>{isAr ? "تفريغ رسالة صوتية" : "Voice Transcript"}</span>
                            </div>
                          )}

                          {m.fileName && (
                            <div
                              className={`mb-1 flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-bold ${
                                isOut ? "bg-white/15" : "bg-slate-100"
                              }`}
                            >
                              <FileText className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{m.fileName}</span>
                            </div>
                          )}

                          {/* Inline edit or body */}
                          {editingMsgId === m.id ? (
                            <div className="space-y-1">
                              <textarea
                                rows={2}
                                value={editingMsgText}
                                onChange={(e) => setEditingMsgText(e.target.value)}
                                className="w-full rounded-lg border border-teal-300 bg-white px-2 py-1 text-xs text-[#0F2933] focus:outline-none resize-none"
                                dir="rtl"
                                autoFocus
                              />
                              <div className="flex gap-1 justify-end">
                                <button
                                  type="button"
                                  onClick={() => setEditingMsgId(null)}
                                  className="rounded px-2 py-0.5 text-[10px] text-slate-500 hover:bg-slate-100"
                                >
                                  {isAr ? "إلغاء" : "Cancel"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleEditMsg(m.id, editingMsgText)}
                                  className="rounded bg-[#0F766E] px-2 py-0.5 text-[10px] font-bold text-white"
                                >
                                  {isAr ? "حفظ" : "Save"}
                                </button>
                              </div>
                            </div>
                          ) : (m as any).deletedForEveryone ? (
                            <p className={`italic text-[11px] ${isOut ? "text-teal-200" : "text-slate-400"}`}>
                              {isAr ? "🚫 تم حذف هذه الرسالة" : "🚫 This message was deleted"}
                            </p>
                          ) : (
                            <p className="whitespace-pre-wrap break-words">{toLatinDigits(m.body)}</p>
                          )}

                          <div
                            className={`mt-1 flex items-center justify-end gap-1.5 text-[10px] tabular-nums ${
                              isOut ? "text-teal-100" : "text-slate-400"
                            }`}
                          >
                            {(m as any).isStarred && (
                              <Star className="w-2.5 h-2.5 text-[#C9A227] fill-[#C9A227]" />
                            )}
                            {(m as any).isEdited && (
                              <span className="text-[9px] opacity-70">
                                {isAr ? "معدّلة" : "edited"}
                              </span>
                            )}
                            <span>
                              {toLatinDigits(
                                new Date(m.createdAt).toLocaleTimeString("en-GB", {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                              )}
                            </span>
                            {isOut && <CheckCheck className="w-3 h-3" />}
                            <button
                              type="button"
                              onClick={() => setReplyToMessage(m)}
                              className="opacity-0 group-hover:opacity-100 transition"
                              title={isAr ? "رد" : "Reply"}
                            >
                              <Reply className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>

                {/* مساعد وسيط داخل Zone C */}
                <div className="border-t border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 space-y-1.5 shrink-0">
                  <div className="flex items-center gap-1.5 overflow-x-auto sm:overflow-visible sm:flex-wrap pb-0.5 sm:pb-0">
                    <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-[#0F766E] me-1 whitespace-nowrap shrink-0">
                      <Bot className="w-3.5 h-3.5" />
                      {isAr ? "مساعد وسيط:" : "Wasit Bot:"}
                    </span>
                    {(
                      [
                        { k: "summarize", ar: "تلخيص المحادثة", en: "Summarize" },
                        { k: "suggest_reply", ar: "اقتراح رد", en: "Suggest Reply" },
                        { k: "rephrase", ar: "إعادة صياغة", en: "Rephrase" },
                        { k: "translate_en", ar: "ترجمة EN", en: "Translate EN" },
                        { k: "extract_claims", ar: "استخراج الأكواد والمطالبات", en: "Extract Claims" },
                        { k: "next_best_action", ar: "الإجراء المقترح", en: "Next Action" },
                      ] as const
                    ).map((act) => (
                      <button
                        key={act.k}
                        type="button"
                        disabled={botBusy}
                        onClick={() => void runBotAssist(act.k)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-[10px] font-semibold text-[#0F2933] hover:border-[#0F766E] hover:text-[#0F766E] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Sparkles className="w-2.5 h-2.5 text-[#C9A227]" />
                        {isAr ? act.ar : act.en}
                      </button>
                    ))}
                  </div>
                  {botResult && (
                    <div className="rounded-lg border border-[#0F766E]/30 bg-white p-2 text-[11px] text-[#0F2933] space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#0F766E]">
                          {isAr ? "مخرج مساعد وسيط" : "Assistant Output"} ({botResult.tier})
                        </span>
                        <div className="flex items-center gap-1.5">
                          {botResult.suggestedReply && (
                            <button
                              type="button"
                              onClick={() => {
                                setMessageText(botResult.suggestedReply || "");
                                setBotResult(null);
                              }}
                              className="rounded bg-[#0F766E] px-2 py-0.5 text-[10px] font-bold text-white"
                            >
                              {isAr ? "إدراج في الرد" : "Use Reply"}
                            </button>
                          )}
                          {botResult.nextBestAction?.actionType === "CREATE_TASK" && (
                            <button
                              type="button"
                              onClick={() => {
                                setTaskTitle(botResult.nextBestAction?.labelAr || "");
                                setTaskModalOpen(true);
                              }}
                              className="rounded bg-[#C9A227] px-2 py-0.5 text-[10px] font-bold text-[#0F2933]"
                            >
                              {isAr ? "إنشاء مهمة" : "Create Task"}
                            </button>
                          )}
                          <button type="button" onClick={() => setBotResult(null)} className="text-slate-400 hover:text-slate-600">
                            ✕
                          </button>
                        </div>
                      </div>
                      <p className="whitespace-pre-wrap leading-relaxed">{botResult.resultText}</p>
                    </div>
                  )}
                </div>

                {/* Stable Composer */}
                <form
                  onSubmit={(e) => void handleSendText(e)}
                  className="border-t border-[#E2E8F0] bg-white p-2.5 space-y-2"
                >
                  {replyToMessage && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-teal-200 bg-teal-50/70 px-2.5 py-1 text-[11px]">
                      <span className="truncate text-[#0F2933]">
                        {isAr ? "رد على: " : "Reply to: "}
                        {replyToMessage.body}
                      </span>
                      <button
                        type="button"
                        onClick={() => setReplyToMessage(null)}
                        className="text-slate-500 hover:text-rose-600"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {/* Neon 4: Scheduled messages banner */}
                  {scheduledMsgs.filter((s) => s.status === "PENDING").length > 0 && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 space-y-1">
                      <div className="flex items-center gap-1 text-[10px] font-extrabold text-amber-800">
                        <Clock className="w-3 h-3" />
                        {isAr
                          ? `رسائل مجدولة (${toLatinDigits(String(scheduledMsgs.filter((s) => s.status === "PENDING").length))})`
                          : `Scheduled (${toLatinDigits(String(scheduledMsgs.filter((s) => s.status === "PENDING").length))})`}
                      </div>
                      {scheduledMsgs
                        .filter((s) => s.status === "PENDING")
                        .map((s) => (
                          <div
                            key={s.id}
                            className="flex items-center justify-between gap-2 text-[10px] text-amber-900"
                          >
                            <span className="truncate">{toLatinDigits(s.text)}</span>
                            <div className="flex items-center gap-1 shrink-0">
                              <span className="tabular-nums">
                                {toLatinDigits(
                                  new Date(s.scheduledAt).toLocaleString("en-GB")
                                )}
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleCancelScheduled(s.id)}
                                className="rounded p-0.5 text-rose-600 hover:bg-rose-100"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        ))}
                    </div>
                  )}

                  {/* Neon 4: Shortcuts panel */}
                  {showShortcuts && activeChat && (
                    <WhatsAppShortcutsPanel
                      isAr={isAr}
                      currentUserId={currentUserId}
                      isAdmin={station.isAdmin}
                      activeConversationVars={{
                        "{اسم_العميل}":
                          activeChat.clientName || activeChat.displayName || "",
                        "{الشركة}": (activeChat as any).companyName || "",
                        "{رقم_الطلب}": activeChat.linkedRequestCode || "",
                        "{اسم_المرشح}": activeChat.linkedCandidateName || "",
                      }}
                      onInsert={(text) => {
                        setMessageText(text);
                        setShowShortcuts(false);
                      }}
                      onClose={() => setShowShortcuts(false)}
                    />
                  )}

                  <div className="flex items-end gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      className="hidden"
                      onChange={(e) => void handleAttachFile(e)}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="rounded-lg border border-[#E2E8F0] p-2 text-slate-600 hover:bg-teal-50"
                      title={isAr ? "إرفاق ملف" : "Attach"}
                    >
                      <Paperclip className="w-4 h-4" />
                    </button>
                    {/* Neon 4: Shortcuts button */}
                    <button
                      type="button"
                      onClick={() => setShowShortcuts((v) => !v)}
                      className={`rounded-lg border p-2 transition ${
                        showShortcuts
                          ? "border-[#0F766E] bg-teal-50 text-[#0F766E]"
                          : "border-[#E2E8F0] text-slate-600 hover:bg-teal-50"
                      }`}
                      title={isAr ? "الاختصارات السريعة" : "Quick Shortcuts"}
                    >
                      <Slash className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setNoteModalOpen(true)}
                      className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-amber-800 hover:bg-amber-100"
                      title={isAr ? "ملاحظة داخلية" : "Internal Note"}
                    >
                      <StickyNote className="w-4 h-4" />
                    </button>
                    {/* Neon 4: Schedule send button */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setScheduleOpen((v) => !v)}
                        className={`rounded-lg border p-2 transition ${
                          scheduleOpen
                            ? "border-[#C9A227] bg-amber-50 text-[#C9A227]"
                            : "border-[#E2E8F0] text-slate-600 hover:bg-teal-50"
                        }`}
                        title={isAr ? "جدولة الإرسال" : "Schedule Send"}
                      >
                        <Clock className="w-4 h-4" />
                      </button>
                      {scheduleOpen && (
                        <div className="absolute bottom-10 start-0 z-30 rounded-xl border border-[#E2E8F0] bg-white shadow-xl p-3 space-y-2 min-w-[220px]">
                          <div className="text-[11px] font-extrabold text-[#0F2933]">
                            {isAr ? "جدولة الرسالة" : "Schedule Message"}
                          </div>
                          <LatinDateTimeInput
                            value={scheduleAt}
                            onChange={setScheduleAt}
                            isAr={isAr}
                          />
                          <div className="flex flex-wrap gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                const d = new Date(Date.now() + 60 * 60000);
                                setScheduleAt(d.toISOString().slice(0, 16));
                              }}
                              className="rounded-full border border-[#E2E8F0] px-2 py-0.5 text-[10px] hover:border-[#0F766E] hover:text-[#0F766E]"
                            >
                              {isAr ? "بعد ساعة" : "+1h"}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const d = new Date();
                                d.setDate(d.getDate() + 1);
                                d.setHours(9, 0, 0, 0);
                                setScheduleAt(d.toISOString().slice(0, 16));
                              }}
                              className="rounded-full border border-[#E2E8F0] px-2 py-0.5 text-[10px] hover:border-[#0F766E] hover:text-[#0F766E]"
                            >
                              {isAr ? "غداً 9:00" : "Tomorrow 9AM"}
                            </button>
                          </div>
                          <button
                            type="button"
                            disabled={!scheduleAt || !messageText.trim()}
                            onClick={() => void handleScheduleMsg()}
                            className="w-full rounded-lg bg-[#0F766E] py-1.5 text-xs font-bold text-white disabled:opacity-50 hover:bg-[#115E59]"
                          >
                            {isAr ? "جدولة الإرسال" : "Schedule Send"}
                          </button>
                        </div>
                      )}
                    </div>

                    <textarea
                      ref={messageInputRef}
                      rows={2}
                      value={messageText}
                      onChange={(e) => setMessageText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          void handleSendText();
                        }
                        if (e.key === "/" && messageText === "") {
                          e.preventDefault();
                          setShowShortcuts(true);
                        }
                      }}
                      placeholder={
                        isAr ? "اكتب رسالة واتساب... (Enter للإرسال)" : "Type message..."
                      }
                      className="flex-1 resize-none rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs focus:border-[#0F766E] focus:bg-white focus:outline-none"
                    />

                    <button
                      type="submit"
                      disabled={sending || !messageText.trim()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F766E] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#0D655E] disabled:opacity-50 shadow-xs cursor-pointer shrink-0"
                    >
                      <Send className="w-4 h-4" />
                      <span className="hidden sm:inline">{isAr ? "إرسال" : "Send"}</span>
                    </button>
                  </div>
                </form>
              </>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center p-8 text-center space-y-2 bg-[#F8FAFC]/60">
                <div className="w-12 h-12 rounded-2xl bg-[#F0FDFA] border border-[#0F766E]/20 text-[#0F766E] flex items-center justify-center">
                  <MessageSquare className="w-5 h-5" />
                </div>
                <div className="text-xs font-bold text-[#0F2933]">
                  {isAr ? "اختر محادثة من القائمة لبدء المتابعة" : "Select a conversation"}
                </div>
                <p className="text-[11px] text-slate-400 max-w-xs">
                  {isAr
                    ? "ستظهر هنا تفاصيل الرسائل، أدوات السياق، ومساعد وسيط الذكي فور اختيار محادثة"
                    : "Messages, contextual actions, and AI assistant tools appear here"}
                </p>
                <button
                  type="button"
                  onClick={() => setMobilePane("inbox")}
                  className="lg:hidden mt-2 inline-flex items-center gap-1.5 rounded-xl bg-[#0F766E] px-4 py-2 text-xs font-bold text-white"
                >
                  <Inbox className="w-3.5 h-3.5" />
                  <span>{isAr ? "عرض المحادثات" : "Browse Inbox"}</span>
                </button>
              </div>
            )}
            </div>
          </div>
        </div>
      )}

      {/* TAB SHELLS 2-6 */}
      {activeTab === "debtors" && canViewFinance && (
        <WhatsAppDebtorsTab
          isAr={isAr}
          onToast={onToast}
          onOpenChatByPhone={handleOpenChatByPhone}
        />
      )}
      {activeTab === "debtors" && !canViewFinance && (
        <div className={`${WASIT_UI_CLASSES.card} p-10 text-center`}>
          <p className="text-sm text-slate-500">{isAr ? "ليس لديك صلاحية عرض بيانات الحسابات" : "You do not have permission to view finance data"}</p>
        </div>
      )}
      {activeTab === "candidates" && (
        <WhatsAppCandidatesTab
          isAr={isAr}
          onToast={onToast}
          onOpenChatByPhone={handleOpenChatByPhone}
        />
      )}
      {activeTab === "incomplete" && (
        <WhatsAppIncompleteRequestsTab
          isAr={isAr}
          onToast={onToast}
          onOpenChatByPhone={handleOpenChatByPhone}
        />
      )}
      {activeTab === "tasks" && (
        <WhatsAppTasksTab
          isAr={isAr}
          onToast={onToast}
          currentUserId={currentUserId}
        />
      )}
      {activeTab === "bulk" && (
        <WhatsAppBulkCampaignTab
          isAr={isAr}
          onToast={onToast}
          accounts={station.accounts}
          templates={station.templates}
        />
      )}

      {/* MODALS */}
      {templatesModalOpen && (
        <Modal
          open={templatesModalOpen}
          title={isAr ? "القوالب الذكية والمستندات" : "Smart Templates & Documents"}
          onClose={() => setTemplatesModalOpen(false)}
        >
          <WhatsAppTemplatesPanel
            isAr={isAr}
            onToast={onToast}
            contextVars={{
              customer_name: activeChat?.clientName || activeChat?.displayName || "",
            }}
            onApplyTemplate={(text) => {
              setMessageText(text);
              setTemplatesModalOpen(false);
              setActiveTab("inbox");
            }}
          />
        </Modal>
      )}

      {automationModalOpen && (
        <Modal
          open={automationModalOpen}
          title={isAr ? "محرك الأتمتة المبني على الأحداث" : "Event-Driven Automation Engine"}
          onClose={() => setAutomationModalOpen(false)}
        >
          <WhatsAppAutomationPanel isAr={isAr} onToast={onToast} />
        </Modal>
      )}

      {teamPerfModalOpen && (
        <Modal
          open={teamPerfModalOpen}
          title={isAr ? "لوحة أداء الفريق — واتساب" : "Team Performance"}
          onClose={() => setTeamPerfModalOpen(false)}
        >
          <WhatsAppTeamPerformancePanel isAr={isAr} onToast={onToast} isAdmin={station.isAdmin} />
        </Modal>
      )}

      {timelineModalOpen && (
        <Modal
          open={timelineModalOpen}
          title={isAr ? "الخط الزمني الموحّد للكيان" : "Unified Entity Timeline"}
          onClose={() => setTimelineModalOpen(false)}
        >
          <div className="space-y-2 max-h-96 overflow-y-auto text-xs" dir={isAr ? "rtl" : "ltr"}>
            {entityTimeline.length === 0 ? (
              <p className="text-center text-slate-400 py-6">{isAr ? "لا توجد أحداث مسجلة" : "No timeline events"}</p>
            ) : (
              entityTimeline.map((ev) => (
                <div key={ev.id} className="p-2.5 rounded-lg border border-[#E2E8F0] bg-slate-50 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#0F2933]">{ev.title}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-white border border-[#E2E8F0] font-mono">
                      {ev.source}
                    </span>
                  </div>
                  <p className="text-slate-600">{ev.detail}</p>
                  <div className="text-[10px] text-slate-400 tabular-nums">
                    {toLatinDigits(new Date(ev.createdAt).toLocaleString("en-GB"))}
                  </div>
                </div>
              ))
            )}
          </div>
        </Modal>
      )}

      {linkModalOpen && activeChat && (
        <Modal
          open={linkModalOpen}
          title={isAr ? "ربط / فك ربط المحادثة بملف" : "Link / Unlink Conversation"}
          onClose={() => setLinkModalOpen(false)}
        >
          <div className="space-y-3 text-xs" dir={isAr ? "rtl" : "ltr"}>
            <div>
              <label className="block font-bold mb-1">{isAr ? "نوع الكيان" : "Entity Type"}</label>
              <select
                className={INPUT_CLS}
                value={linkEntityType}
                onChange={(e) => {
                  setLinkEntityType(e.target.value as "client" | "candidate");
                  setLinkEntityId("");
                }}
              >
                <option value="client">{isAr ? "عميل" : "Client"}</option>
                <option value="candidate">{isAr ? "مرشح" : "Candidate"}</option>
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">{isAr ? "اختيار الملف" : "Select Record"}</label>
              <select
                className={INPUT_CLS}
                value={linkEntityId}
                onChange={(e) => setLinkEntityId(e.target.value)}
              >
                <option value="">{isAr ? "— اختر —" : "— Select —"}</option>
                {linkEntityType === "client"
                  ? station.clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.code})
                      </option>
                    ))
                  : station.approvedCandidates.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fullName} ({c.code})
                      </option>
                    ))}
              </select>
            </div>
            <div className="flex justify-between gap-2 pt-2">
              {activeChat.clientId ? (
                <button
                  type="button"
                  onClick={() => void handleSaveLinkEntity(true)}
                  className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700"
                >
                  {isAr ? "فك الارتباط" : "Unlink"}
                </button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <button type="button" className={BTN_SECONDARY} onClick={() => setLinkModalOpen(false)}>
                  {isAr ? "إلغاء" : "Cancel"}
                </button>
                <button
                  type="button"
                  disabled={!linkEntityId}
                  onClick={() => void handleSaveLinkEntity(false)}
                  className={BTN_TEAL}
                >
                  {isAr ? "حفظ الربط" : "Save Link"}
                </button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {newAccOpen && (
        <Modal open={newAccOpen} title={isAr ? "إضافة حساب واتساب جديد" : "Add WhatsApp Account"} onClose={() => setNewAccOpen(false)}>
          <form onSubmit={(e) => void handleCreateAccount(e)} className="space-y-3">
            <div>
              <label className="block text-xs font-bold mb-1">{isAr ? "اسم الحساب" : "Label"}</label>
              <input className={INPUT_CLS} value={newAccLabel} onChange={(e) => setNewAccLabel(e.target.value)} required />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">{isAr ? "القسم" : "Department"}</label>
              <input className={INPUT_CLS} value={newAccDept} onChange={(e) => setNewAccDept(e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">{isAr ? "طريقة الربط" : "Method"}</label>
              <select className={INPUT_CLS} value={newAccMethod} onChange={(e) => setNewAccMethod(e.target.value as WhatsAppLinkMethod)}>
                <option value="QR">QR Code</option>
                <option value="PAIRING_CODE">{isAr ? "رمز الاقتران" : "Pairing Code"}</option>
              </select>
            </div>
            {newAccMethod === "PAIRING_CODE" && (
              <div>
                <label className="block text-xs font-bold mb-1">{isAr ? "رقم الجوال" : "Phone"}</label>
                <input className={INPUT_CLS} dir="ltr" value={newAccPhone} onChange={(e) => setNewAccPhone(toLatinDigits(e.target.value))} placeholder="9665XXXXXXXX" />
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setNewAccOpen(false)} className={BTN_SECONDARY}>{isAr ? "إلغاء" : "Cancel"}</button>
              <button type="submit" className={BTN_PRIMARY}>{isAr ? "حفظ" : "Save"}</button>
            </div>
          </form>
        </Modal>
      )}

      {startChatOpen && (
        <Modal open={startChatOpen} title={isAr ? "بدء محادثة جديدة" : "Start New Chat"} onClose={() => setStartChatOpen(false)}>
          <form onSubmit={(e) => void handleStartManualChat(e)} className="space-y-3">
            <div>
              <label className="block text-xs font-bold mb-1">{isAr ? "رقم الجوال" : "Phone"}</label>
              <input className={`${INPUT_CLS} font-mono`} dir="ltr" value={startChatPhone} onChange={(e) => setStartChatPhone(toLatinDigits(e.target.value))} placeholder="05XXXXXXXX" required />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">{isAr ? "ربط بعميل (اختياري)" : "Link Client"}</label>
              <select className={INPUT_CLS} value={startChatClientId} onChange={(e) => setStartChatClientId(e.target.value)}>
                <option value="">{isAr ? "— بدون ربط —" : "— None —"}</option>
                {station.clients.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} ({c.code})</option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setStartChatOpen(false)} className={BTN_SECONDARY}>{isAr ? "إلغاء" : "Cancel"}</button>
              <button type="submit" className={BTN_PRIMARY}>{isAr ? "فتح المحادثة" : "Open Chat"}</button>
            </div>
          </form>
        </Modal>
      )}

      {cvPickerOpen && (
        <Modal open={cvPickerOpen} title={isAr ? "إرسال سيرة ذاتية PDF" : "Send Candidate CV"} onClose={() => setCvPickerOpen(false)}>
          <div className="space-y-3">
            <input className={INPUT_CLS} placeholder={isAr ? "بحث بالاسم أو الكود..." : "Search..."} value={cvSearch} onChange={(e) => setCvSearch(e.target.value)} />
            <div className="max-h-64 overflow-y-auto divide-y divide-[#E2E8F0]">
              {station.approvedCandidates
                .filter((c) => !cvSearch.trim() || `${c.fullName} ${c.code} ${c.profession}`.includes(cvSearch.trim()))
                .map((c) => (
                  <div key={c.id} className="flex items-center justify-between py-2 gap-2">
                    <div>
                      <div className="text-xs font-bold text-[#0F2933]">{c.fullName} ({c.code})</div>
                      <div className="text-[11px] text-slate-500">{c.profession} • {c.nationality}</div>
                    </div>
                    <button
                      type="button"
                      disabled={!c.cvDocumentId || sending}
                      onClick={() => void handleSendCv(c)}
                      className="rounded-lg bg-[#0F766E] px-2.5 py-1 text-[11px] font-bold text-white disabled:opacity-40"
                    >
                      {c.cvDocumentId ? (isAr ? "إرسال PDF" : "Send PDF") : (isAr ? "لا يوجد ملف" : "No File")}
                    </button>
                  </div>
                ))}
            </div>
          </div>
        </Modal>
      )}

      {noteModalOpen && (
        <Modal open={noteModalOpen} title={isAr ? "إضافة ملاحظة داخلية خاصة" : "Add Internal Note"} onClose={() => setNoteModalOpen(false)}>
          <form onSubmit={(e) => void handleSaveInternalNote(e)} className="space-y-3">
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-900">
              {isAr ? "هذه الملاحظة داخلية للفريق فقط ولن يتم إرسالها عبر واتساب أبداً." : "Strictly internal — never sent to WhatsApp."}
            </div>
            <textarea rows={3} className={INPUT_CLS} value={noteBody} onChange={(e) => setNoteBody(e.target.value)} required />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setNoteModalOpen(false)} className={BTN_SECONDARY}>{isAr ? "إلغاء" : "Cancel"}</button>
              <button type="submit" className={BTN_PRIMARY}>{isAr ? "حفظ الملاحظة" : "Save Note"}</button>
            </div>
          </form>
        </Modal>
      )}

      {taskModalOpen && (
        <Modal open={taskModalOpen} title={isAr ? "إنشاء مهمة متابعة" : "Create Follow-up Task"} onClose={() => setTaskModalOpen(false)}>
          <form onSubmit={(e) => void handleCreateTask(e)} className="space-y-3">
            <div>
              <label className="block text-xs font-bold mb-1">{isAr ? "عنوان المهمة" : "Task Title"}</label>
              <input className={INPUT_CLS} value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} required />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-bold mb-1">{isAr ? "الأولوية" : "Priority"}</label>
                <select className={INPUT_CLS} value={taskPriority} onChange={(e) => setTaskPriority(e.target.value as typeof taskPriority)}>
                  <option value="LOW">{isAr ? "منخفضة" : "Low"}</option>
                  <option value="NORMAL">{isAr ? "عادية" : "Normal"}</option>
                  <option value="HIGH">{isAr ? "عالية" : "High"}</option>
                  <option value="URGENT">{isAr ? "عاجلة" : "Urgent"}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{isAr ? "تاريخ الاستحقاق" : "Due Date"}</label>
                <LatinDateInput value={taskDueAt} onChange={setTaskDueAt} isAr={isAr} />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setTaskModalOpen(false)} className={BTN_SECONDARY}>{isAr ? "إلغاء" : "Cancel"}</button>
              <button type="submit" className={BTN_PRIMARY}>{isAr ? "إنشاء" : "Create"}</button>
            </div>
          </form>
        </Modal>
      )}
      {/* ── Neon 4: Forward Message Modal ─────────────────────────────────── */}
      {forwardModalOpen && forwardMsgId && (
        <Modal
          open={forwardModalOpen}
          onClose={() => { setForwardModalOpen(false); setForwardMsgId(null); setForwardTargets([]); }}
          title={isAr ? "إعادة إرسال الرسالة" : "Forward Message"}
        >
          <div className="space-y-3 min-w-[280px]">
            <p className="text-xs text-slate-600">
              {isAr ? "اختر المحادثات المستهدفة:" : "Select target conversations:"}
            </p>
            <div className="max-h-48 overflow-y-auto space-y-1">
              {station.chats
                .filter((c) => c.id !== activeChatId)
                .map((c) => (
                  <label
                    key={c.id}
                    className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={forwardTargets.includes(c.id)}
                      onChange={(e) =>
                        setForwardTargets((prev) =>
                          e.target.checked
                            ? [...prev, c.id]
                            : prev.filter((id) => id !== c.id)
                        )
                      }
                      className="rounded border-[#E2E8F0]"
                    />
                    <span className="text-xs text-[#0F2933]">
                      {c.clientName || c.displayName || c.phone}
                    </span>
                  </label>
                ))}
              {station.chats.filter((c) => c.id !== activeChatId).length === 0 && (
                <p className="text-xs text-slate-400 text-center py-4">
                  {isAr ? "لا توجد محادثات أخرى" : "No other conversations"}
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => { setForwardModalOpen(false); setForwardMsgId(null); setForwardTargets([]); }}
                className="rounded-lg border border-[#E2E8F0] px-4 py-2 text-xs font-bold text-[#0F2933] hover:bg-slate-50"
              >
                {isAr ? "إلغاء" : "Cancel"}
              </button>
              <button
                type="button"
                disabled={forwardTargets.length === 0}
                onClick={() => void handleForwardMsg()}
                className="rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-bold text-white disabled:opacity-50 hover:bg-[#115E59]"
              >
                {isAr ? "إرسال" : "Forward"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
