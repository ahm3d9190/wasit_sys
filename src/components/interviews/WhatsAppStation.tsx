import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  FileText,
  KeyRound,
  Link2,
  Loader2,
  MessageCircle,
  Paperclip,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Send,
  Slash,
  Smartphone,
  Trash2,
  Unplug,
  UserPlus,
  Wifi,
  WifiOff,
  X,
  Reply,
  CheckCheck,
} from "lucide-react";
import { apiRequest, fileToBase64 } from "../../lib/api.ts";
import { EntityActivityLogPanel } from "../logs/EntityActivityLogPanel.tsx";
import { SmartCombobox } from "../ui/SmartCombobox.tsx";
import { EntityJumpLink } from "../ui/EntityJumpLink.tsx";
import { normalizeArabicSearch } from "../../shared/referenceCatalog.ts";
import { toLatinDigits } from "../../shared/latinDigits.ts";
import {
  clearPendingWhatsAppCompose,
  getPendingWhatsAppCompose,
  normalizeWhatsAppPhone,
  type PendingWhatsAppCompose,
} from "../../lib/navFocus.ts";
import { useAutoSync } from "../../hooks/useAutoSync.ts";
import { useI18n } from "../../i18n.tsx";
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEAL, INPUT_CLS, Modal, formatDateTime } from "../ui.tsx";
import type {
  WhatsAppAccountRecord,
  WhatsAppChatThread,
  WhatsAppLinkMethod,
  WhatsAppMessageRecord,
} from "../../shared/types.ts";

interface EnrichedChatThread extends WhatsAppChatThread {
  clientName?: string;
  linkedRequestCode?: string | null;
  linkedCandidateName?: string | null;
}

interface ApprovedCandidateOption {
  id: string;
  code: string;
  fullName: string;
  profession: string;
  nationality: string;
  cvDocumentId: string | null;
  cvFileName: string | null;
}

interface ClientOption {
  id: string;
  code: string;
  name: string;
  phone: string;
}

interface StationPayload {
  isAdmin: boolean;
  accounts: WhatsAppAccountRecord[];
  chats: EnrichedChatThread[];
  approvedCandidates: ApprovedCandidateOption[];
  clients: ClientOption[];
}

export function WhatsAppStation({
  initialPhone,
  initialClientId,
  entityType,
  entityCode,
  contactName,
  prefillText,
  canViewSectionLogs = false,
  onToast,
}: {
  initialPhone?: string;
  initialClientId?: string;
  entityType?: "client" | "candidate";
  entityCode?: string;
  contactName?: string;
  prefillText?: string;
  canViewSectionLogs?: boolean;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { lang, t } = useI18n();
  const isAr = lang === "ar";
  const [showWaLog, setShowWaLog] = useState(false);

  const [loading, setLoading] = useState(true);
  const [station, setStation] = useState<StationPayload>({
    isAdmin: false,
    accounts: [],
    chats: [],
    approvedCandidates: [],
    clients: [],
  });
  const [selectedAccountId, setSelectedAccountId] = useState<string>("wa-main-01");
  const [showLinkingPanel, setShowLinkingPanel] = useState(true);

  // New Account Form (Admin Only)
  const [newAccOpen, setNewAccOpen] = useState(false);
  const [newAccLabel, setNewAccLabel] = useState("");
  const [newAccDept, setNewAccDept] = useState("الإجراءات الخارجية");
  const [newAccMethod, setNewAccMethod] = useState<WhatsAppLinkMethod>("QR");
  const [newAccPhone, setNewAccPhone] = useState("");
  const [pairingPhoneInput, setPairingPhoneInput] = useState("");
  const [linkingBusyId, setLinkingBusyId] = useState<string | null>(null);
  const [qrCountdown, setQrCountdown] = useState(60);

  // Middle Column: Chats
  const [chatSearch, setChatSearch] = useState("");
  const [chatFilter, setChatFilter] = useState<"ALL" | "UNREAD" | "CLIENTS" | "CANDIDATES">("ALL");
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<WhatsAppMessageRecord[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);

  // Smart Missing-Number Compose Panel
  const [pendingCompose, setPendingCompose] = useState<PendingWhatsAppCompose | null>(() =>
    getPendingWhatsAppCompose()
  );
  const [composePhone, setComposePhone] = useState("");
  const [composeSaveToProfile, setComposeSaveToProfile] = useState(true);
  const [composeSelectedRecipient, setComposeSelectedRecipient] = useState("");
  const [composeStarting, setComposeStarting] = useState(false);

  // Reply-to-message state
  const [replyToMessage, setReplyToMessage] = useState<WhatsAppMessageRecord | null>(null);

  // Start New Chat Modal
  const [startChatOpen, setStartChatOpen] = useState(false);
  const [startChatPhone, setStartChatPhone] = useState("");
  const [startChatClientId, setStartChatClientId] = useState("");

  // Left Column: Compose & Quick Actions
  const [messageText, setMessageText] = useState(prefillText || "");
  const [sending, setSending] = useState(false);
  const [slashMenuOpen, setSlashMenuOpen] = useState(false);
  const [cvPickerOpen, setCvPickerOpen] = useState(false);
  const [cvPickerSearch, setCvPickerSearch] = useState("");

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messageInputRef = useRef<HTMLTextAreaElement | null>(null);
  const autoOpenedPhoneRef = useRef<string>("");

  const loadStation = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await apiRequest<StationPayload>("/whatsapp/station", {
        skipOfflineCache: true,
      });
      setStation(data);
      if (data.accounts.length > 0) {
        setSelectedAccountId((prev) =>
          data.accounts.some((a) => a.id === prev) ? prev : data.accounts[0].id
        );
      }
      if (!activeChatId && data.chats.length > 0 && !initialPhone) {
        setActiveChatId(data.chats[0].id);
      }
    } catch (err) {
      if (!silent) onToast("error", (err as Error).message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [activeChatId, initialPhone, onToast]);

  const loadMessages = useCallback(async (chatId: string, silent = false) => {
    if (!silent) setLoadingMsgs(true);
    try {
      const res = await apiRequest<{ chat: WhatsAppChatThread; messages: WhatsAppMessageRecord[] }>(
        `/whatsapp/chats/${chatId}/messages`,
        { skipOfflineCache: true }
      );
      setMessages(res.messages || []);
      setStation((prev) => ({
        ...prev,
        chats: prev.chats.map((c) => (c.id === chatId ? { ...c, unreadCount: 0 } : c)),
      }));
    } catch {
      // ignore transient errors
    } finally {
      if (!silent) setLoadingMsgs(false);
    }
  }, []);

  useEffect(() => {
    void loadStation();
  }, [loadStation]);

  useEffect(() => {
    if (activeChatId) {
      void loadMessages(activeChatId);
    }
  }, [activeChatId, loadMessages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  useEffect(() => {
    if (prefillText) setMessageText(prefillText);
  }, [prefillText]);

  useEffect(() => {
    const syncCompose = () => {
      const pending = getPendingWhatsAppCompose();
      if (pending) {
        setPendingCompose(pending);
        if (pending.messageText) setMessageText(pending.messageText);
      }
    };
    syncCompose();
    window.addEventListener("wasit:whatsapp-compose", syncCompose);
    return () => window.removeEventListener("wasit:whatsapp-compose", syncCompose);
  }, []);

  // Handle deep-link ?phone=...&clientId=... from any WhatsApp button across WASIT
  useEffect(() => {
    const cleanPhone = (initialPhone || "").trim();
    if (!cleanPhone || autoOpenedPhoneRef.current === `${cleanPhone}:${entityType || ""}:${entityCode || ""}`) return;
    autoOpenedPhoneRef.current = `${cleanPhone}:${entityType || ""}:${entityCode || ""}`;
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
        setActiveChatId(res.chat.id);
        void loadStation(true);
        window.setTimeout(() => {
          messageInputRef.current?.focus();
        }, 120);
      })
      .catch((err) => onToast("error", (err as Error).message));
  }, [initialPhone, initialClientId, entityType, entityCode, contactName, loadStation, onToast]);

  // Real-time SSE sync for QR updates, connection status, and incoming messages
  useAutoSync(
    () => {
      void loadStation(true);
      if (activeChatId) void loadMessages(activeChatId, true);
    },
    ["all"],
    { intervalMs: 3000 }
  );

  // QR auto-refresh countdown visual timer
  const selectedAccount = useMemo(
    () => station.accounts.find((a) => a.id === selectedAccountId) || station.accounts[0] || null,
    [station.accounts, selectedAccountId]
  );

  useEffect(() => {
    if (!selectedAccount?.qrDataUrl) return;
    setQrCountdown(60);
    const interval = window.setInterval(() => {
      setQrCountdown((c) => (c > 1 ? c - 1 : 60));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [selectedAccount?.qrDataUrl, selectedAccount?.qrUpdatedAt]);

  const anyConnected = useMemo(
    () => station.accounts.some((a) => a.status === "CONNECTED"),
    [station.accounts]
  );

  const filteredChats = useMemo(() => {
    const q = normalizeArabicSearch(toLatinDigits(chatSearch));
    return [...station.chats]
      .sort((a, b) => new Date(b.lastMessageAt || 0).getTime() - new Date(a.lastMessageAt || 0).getTime())
      .filter((c) => {
        if (chatFilter === "UNREAD" && (c.unreadCount || 0) === 0) return false;
        if (chatFilter === "CLIENTS" && c.entityType === "candidate") return false;
        if (chatFilter === "CANDIDATES" && c.entityType !== "candidate") return false;
        if (!q) return true;
        return [
          c.displayName,
          c.clientName,
          c.phone,
          c.lastMessagePreview,
          c.linkedRequestCode,
          c.linkedCandidateName,
          c.entityCode,
        ]
          .filter(Boolean)
          .some((v) => normalizeArabicSearch(toLatinDigits(String(v))).includes(q));
      });
  }, [station.chats, chatSearch, chatFilter]);

  const recipientPickerOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string; subtitle?: string; keywords?: string[] }> = [];
    const seen = new Set<string>();
    for (const cl of station.clients) {
      const norm = normalizeWhatsAppPhone(cl.phone);
      if (!norm) continue;
      const val = `client|${cl.id}|${norm}|${cl.name}|${cl.code}`;
      if (!seen.has(norm)) {
        seen.add(norm);
        opts.push({
          value: val,
          label: `${cl.name} (${cl.code})`,
          subtitle: `عميل • +${norm}`,
          keywords: [cl.name, cl.code, cl.phone, norm],
        });
      }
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

  const handleConfirmPendingCompose = async (overridePhone?: string, overrideName?: string, overrideEntityId?: string) => {
    const rawPhone = overridePhone || composePhone;
    const norm = normalizeWhatsAppPhone(rawPhone);
    if (!norm) {
      onToast("error", t("يرجى إدخال رقم جوال صحيح أو اختيار مستلم من القائمة", "Enter a valid phone number or select a recipient"));
      return;
    }
    setComposeStarting(true);
    try {
      if (composeSaveToProfile && pendingCompose?.entityId && !overridePhone) {
        try {
          if (pendingCompose.entityType === "candidate") {
            await apiRequest(`/candidates/${pendingCompose.entityId}`, {
              method: "PATCH",
              body: { phone: norm },
            });
          } else {
            await apiRequest(`/customers/${pendingCompose.entityId}`, {
              method: "PATCH",
              body: { phone: norm },
            });
          }
        } catch {
          // non-blocking profile phone save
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
      if (pendingCompose?.messageText) {
        setMessageText(pendingCompose.messageText);
      }
      clearPendingWhatsAppCompose();
      setPendingCompose(null);
      setComposePhone("");
      setComposeSelectedRecipient("");
      await loadStation(true);
      setActiveChatId(res.chat.id);
      onToast("success", t("تم فتح المحادثة وتجهيز الرسالة للإرسال", "Conversation opened and message ready"));
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setComposeStarting(false);
    }
  };

  const activeChat = useMemo(
    () => station.chats.find((c) => c.id === activeChatId) || null,
    [station.chats, activeChatId]
  );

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
      onToast("success", t("تم إنشاء حساب واتساب جديد", "New WhatsApp account created"));
      await loadStation(true);
    } catch (err) {
      onToast("error", (err as Error).message);
    }
  };

  const handleStartLink = async (
    accountId: string,
    method: WhatsAppLinkMethod,
    phoneNumber?: string
  ) => {
    setLinkingBusyId(accountId);
    try {
      await apiRequest(`/whatsapp/accounts/${accountId}/link`, {
        method: "POST",
        body: {
          method,
          phoneNumber: phoneNumber?.trim() || undefined,
          forceFresh: true,
        },
      });
      await loadStation(true);
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setLinkingBusyId(null);
    }
  };

  const handleDisconnect = async (accountId: string) => {
    setLinkingBusyId(accountId);
    try {
      await apiRequest(`/whatsapp/accounts/${accountId}/disconnect`, {
        method: "POST",
        body: {},
      });
      onToast("info", t("تم فصل جهاز واتساب بنجاح", "WhatsApp device disconnected"));
      await loadStation(true);
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setLinkingBusyId(null);
    }
  };

  const handleDeleteAccount = async (accountId: string) => {
    try {
      await apiRequest(`/whatsapp/accounts/${accountId}`, { method: "DELETE" });
      onToast("success", t("تم حذف الحساب", "Account deleted"));
      await loadStation(true);
    } catch (err) {
      onToast("error", (err as Error).message);
    }
  };

  const handleStartNewChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosenClient = station.clients.find((c) => c.id === startChatClientId);
    const phone = startChatPhone.trim() || chosenClient?.phone || "";
    if (!phone) {
      onToast("error", t("يرجى إدخال رقم الجوال أو اختيار عميل", "Enter phone or pick a client"));
      return;
    }
    try {
      const res = await apiRequest<{ chat: WhatsAppChatThread }>("/whatsapp/chats/start", {
        method: "POST",
        body: {
          phone,
          clientId: chosenClient?.id || null,
          displayName: chosenClient?.name,
        },
      });
      setStartChatOpen(false);
      setStartChatPhone("");
      setStartChatClientId("");
      await loadStation(true);
      setActiveChatId(res.chat.id);
    } catch (err) {
      onToast("error", (err as Error).message);
    }
  };

  const handlePinMessageToLog = async (msg: WhatsAppMessageRecord) => {
    if (!activeChat) return;
    try {
      await apiRequest("/whatsapp/log-note", {
        method: "POST",
        body: {
          chatId: activeChat.id,
          messageId: msg.id,
          body: msg.body,
        },
      });
      onToast(
        "success",
        t(
          "تم حفظ الرسالة كملاحظة مهمة في سجل الحركة لـ مساعد وسيط",
          "Message pinned to entity activity log for Wasit Assistant"
        )
      );
    } catch (err) {
      onToast("error", (err as Error).message);
    }
  };

  const handleSendText = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeChat || !messageText.trim()) return;
    setSending(true);
    try {
      await apiRequest("/whatsapp/send", {
        method: "POST",
        body: {
          accountId: selectedAccount?.status === "CONNECTED" ? selectedAccount.id : undefined,
          chatId: activeChat.id,
          text: messageText.trim(),
        },
      });
      setMessageText("");
      await loadMessages(activeChat.id, true);
      await loadStation(true);
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setSending(false);
    }
  };

  const handleSendVaultCv = async (cand: ApprovedCandidateOption) => {
    if (!activeChat) {
      onToast("error", t("اختر محادثة عميل أولاً", "Select a client chat first"));
      return;
    }
    if (!cand.cvDocumentId) {
      onToast("error", t("لا يوجد ملف سيرة ذاتية مرفوع لهذا المرشح", "No CV file found for this candidate"));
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
      onToast("success", t("تم إرسال السيرة الذاتية مباشرة عبر واتساب", "Candidate CV sent via WhatsApp"));
      await loadMessages(activeChat.id, true);
      await loadStation(true);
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
      await loadMessages(activeChat.id, true);
      await loadStation(true);
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setSending(false);
    }
  };

  const applyTemplate = (kind: "interview" | "confirm" | "receipt") => {
    const clientLabel = activeChat?.clientName || activeChat?.displayName || "عميلنا العزيز";
    const candLabel = activeChat?.linkedCandidateName || "[اسم المرشح]";
    const reqLabel = activeChat?.linkedRequestCode || "[رقم الطلب]";
    if (kind === "interview") {
      setMessageText(
        `مرحباً ${clientLabel}،\nيسعدنا دعوتكم لمقابلة المرشح: ${candLabel} بخصوص طلبكم رقم ${reqLabel}.\nالموعد المقترح: [التاريخ] الساعة [الوقت].\nيرجى تأكيد الموعد المناسب لكم.`
      );
    } else if (kind === "confirm") {
      setMessageText(
        `مرحباً ${clientLabel}،\nتم تأكيد حجز المرشح ${candLabel} على طلبكم رقم ${reqLabel} وجارٍ استكمال الإجراءات الخارجية.\nشكراً لاختياركم وسيط التعاون.`
      );
    } else {
      setMessageText(
        `مرحباً ${clientLabel}،\nتم إصدار سند القبض الخاص بطلبكم رقم ${reqLabel} بمبلغ [المبلغ] ر.س.\nشكراً لتعاملكم معنا.`
      );
    }
    setSlashMenuOpen(false);
  };

  if (loading) {
    return (
      <div className="py-16 flex flex-col items-center justify-center gap-3 text-sm text-slate-500">
        <Loader2 className="w-6 h-6 animate-spin text-[#167D83]" />
        <span>{t("جارٍ تحميل محطة واتساب الفورية...", "Loading Live WhatsApp Station...")}</span>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Top Station Bar */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#17243A]">
            <MessageCircle className="w-4 h-4 text-emerald-600" />
            {t("محطة واتساب والإرسال الفوري", "Live WhatsApp Station")}
          </span>
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
              anyConnected
                ? "bg-emerald-100 text-emerald-800"
                : "bg-amber-100 text-amber-800"
            }`}
          >
            {anyConnected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
            <span>
              {anyConnected
                ? t("WebSocket: متصل", "WebSocket: Connected")
                : t("بانتظار ربط جهاز واتساب", "Awaiting Device Link")}
            </span>
          </span>
        </div>

        <div className="flex items-center gap-2">
          {station.isAdmin && (
            <button
              type="button"
              onClick={() => setShowLinkingPanel((v) => !v)}
              data-tooltip={t("إظهار أو إخفاء لوح ربط أجهزة واتساب", "Toggle WhatsApp Linking Panel")}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-[#17243A] cursor-pointer"
            >
              {showLinkingPanel ? (
                <PanelRightClose className="w-3.5 h-3.5 text-[#167D83]" />
              ) : (
                <PanelRightOpen className="w-3.5 h-3.5 text-[#167D83]" />
              )}
              <span>{t("لوح الربط", "Linking Panel")}</span>
            </button>
          )}
        </div>
      </div>

      {/* Three-Column WhatsApp Station Layout */}
      <div
        className={`grid grid-cols-1 gap-3 ${
          station.isAdmin && showLinkingPanel
            ? "lg:grid-cols-12"
            : "lg:grid-cols-12"
        }`}
      >
        {/* RIGHT COLUMN (1): Collapsible لوح الربط — STRICTLY MANAGER/OWNER ONLY */}
        {station.isAdmin && showLinkingPanel && (
          <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-3 space-y-3 flex flex-col">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#17243A]">
                <Smartphone className="w-4 h-4 text-[#167D83]" />
                <span>{t("خوادم وأجهزة واتساب", "WhatsApp Devices")}</span>
              </div>
              <button
                type="button"
                onClick={() => setNewAccOpen((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#167D83]/10 text-[#167D83] hover:bg-[#167D83]/20 text-[11px] font-bold cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>{t("حساب واتساب جديد", "New Account")}</span>
              </button>
            </div>

            {newAccOpen && (
              <form
                onSubmit={handleCreateAccount}
                className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs"
              >
                <input
                  required
                  value={newAccLabel}
                  onChange={(e) => setNewAccLabel(e.target.value)}
                  placeholder={t("اسم الحساب (مثلاً: #02 الإجراءات)", "Account Name")}
                  className={INPUT_CLS}
                />
                <input
                  value={newAccDept}
                  onChange={(e) => setNewAccDept(e.target.value)}
                  placeholder={t("القسم المسؤول", "Department")}
                  className={INPUT_CLS}
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setNewAccMethod("QR")}
                    className={`py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                      newAccMethod === "QR"
                        ? "bg-[#167D83] border-[#167D83] text-white"
                        : "bg-white border-slate-200 text-slate-600"
                    }`}
                  >
                    {t("باركود QR", "QR Code")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewAccMethod("PAIRING_CODE")}
                    className={`py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                      newAccMethod === "PAIRING_CODE"
                        ? "bg-[#167D83] border-[#167D83] text-white"
                        : "bg-white border-slate-200 text-slate-600"
                    }`}
                  >
                    {t("كود الهاتف", "Pairing Code")}
                  </button>
                </div>
                {newAccMethod === "PAIRING_CODE" && (
                  <input
                    dir="ltr"
                    value={newAccPhone}
                    onChange={(e) => setNewAccPhone(e.target.value)}
                    placeholder="9665XXXXXXXX"
                    className={`${INPUT_CLS} font-mono`}
                  />
                )}
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setNewAccOpen(false)}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold cursor-pointer"
                  >
                    {t("إلغاء", "Cancel")}
                  </button>
                  <button
                    type="submit"
                    className="px-2.5 py-1 rounded-lg bg-[#167D83] text-white text-[11px] font-bold cursor-pointer"
                  >
                    {t("إضافة", "Add")}
                  </button>
                </div>
              </form>
            )}

            {/* Accounts List */}
            <div className="space-y-2">
              {station.accounts.map((acc) => {
                const isSel = acc.id === selectedAccount?.id;
                const isConnected = acc.status === "CONNECTED";
                return (
                  <div
                    key={acc.id}
                    onClick={() => setSelectedAccountId(acc.id)}
                    className={`p-2.5 rounded-xl border cursor-pointer transition-colors ${
                      isSel
                        ? "border-[#167D83] bg-[#F0F8F8]"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#17243A] truncate">{acc.label}</div>
                        <div className="text-[11px] text-slate-500 truncate">{acc.department}</div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                          isConnected
                            ? "bg-emerald-100 text-emerald-800"
                            : acc.status === "WAITING_QR" || acc.status === "WAITING_PAIRING"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {isConnected
                          ? t("متصل", "Connected")
                          : acc.status === "CONNECTING"
                          ? t("جارٍ الاتصال...", "Connecting...")
                          : acc.status === "WAITING_QR"
                          ? t("بانتظار المسح", "Scan QR")
                          : acc.status === "WAITING_PAIRING"
                          ? t("كود الاقتران", "Pairing")
                          : t("غير متصل", "Offline")}
                      </span>
                    </div>
                    {acc.connectedPhone && (
                      <div dir="ltr" className="text-[11px] font-mono text-[#167D83] mt-1">
                        +{acc.connectedPhone}
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-1.5 mt-2 pt-1.5 border-t border-slate-200/60">
                      {isConnected ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDisconnect(acc.id);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                        >
                          <Unplug className="w-3 h-3" />
                          <span>{t("فصل الجهاز", "Disconnect")}</span>
                        </button>
                      ) : (
                        <span className="text-[10px] text-slate-400">
                          {t("اختر للربط أدناه", "Select to link below")}
                        </span>
                      )}
                      {acc.id !== "wa-main-01" && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteAccount(acc.id);
                          }}
                          className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          title={t("حذف الحساب", "Delete account")}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Active Account Link Controls (QR & Pairing Code) */}
            {selectedAccount && selectedAccount.status !== "CONNECTED" && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
                <div className="font-bold text-[#17243A] flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-[#167D83]" />
                  <span>{t("ربط الجهاز:", "Link:")} {selectedAccount.label}</span>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={linkingBusyId === selectedAccount.id}
                    onClick={() => void handleStartLink(selectedAccount.id, "QR")}
                    className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-[#167D83] hover:bg-[#12686D] text-white text-[11px] font-bold cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>{t("باركود QR", "QR Code")}</span>
                  </button>
                  <button
                    type="button"
                    disabled={linkingBusyId === selectedAccount.id}
                    onClick={() => {
                      const ph = pairingPhoneInput.trim() || selectedAccount.phoneNumber || "";
                      if (!ph) {
                        onToast("info", t("أدخل رقم الجوال بالصيغة الدولية أدناه ثم اضغط كود الهاتف", "Enter international phone below first"));
                        return;
                      }
                      void handleStartLink(selectedAccount.id, "PAIRING_CODE", ph);
                    }}
                    className="inline-flex items-center justify-center gap-1 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white text-[11px] font-bold shadow-sm transition-all duration-150 cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>{t("كود الهاتف", "Pairing Code")}</span>
                  </button>
                </div>

                <input
                  dir="ltr"
                  value={pairingPhoneInput}
                  onChange={(e) => setPairingPhoneInput(e.target.value)}
                  placeholder="9665XXXXXXXX (لكود الهاتف)"
                  className={`${INPUT_CLS} font-mono text-xs`}
                />

                {selectedAccount.qrDataUrl && (
                  <div className="bg-white rounded-xl border border-slate-200 p-2.5 text-center space-y-2">
                    <img
                      src={selectedAccount.qrDataUrl}
                      alt="WhatsApp QR"
                      className="w-44 h-44 mx-auto rounded-lg"
                    />
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>{t(`يتحدث خلال ${qrCountdown}ث`, `Refreshes in ${qrCountdown}s`)}</span>
                      <button
                        type="button"
                        onClick={() => void handleStartLink(selectedAccount.id, "QR")}
                        className="inline-flex items-center gap-1 text-[#167D83] font-bold hover:underline cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>{t("تحديث الرمز الآن", "Refresh QR")}</span>
                      </button>
                    </div>
                  </div>
                )}

                {selectedAccount.pairingCode && (
                  <div className="bg-white rounded-xl border border-emerald-200 p-3 text-center space-y-1">
                    <div className="text-[11px] text-slate-500">
                      {t("أدخل هذا الكود في واتساب ← الأجهزة المرتبطة:", "Enter code in WhatsApp → Linked Devices:")}
                    </div>
                    <div dir="ltr" className="text-xl font-mono font-extrabold tracking-widest text-[#17243A]">
                      {selectedAccount.pairingCode}
                    </div>
                  </div>
                )}

                {selectedAccount.lastError && (
                  <div className="text-[11px] text-rose-600 font-semibold">{selectedAccount.lastError}</div>
                )}
              </div>
            )}
          </div>
        )}

        {/* MIDDLE COLUMN (2): محادثات العملاء */}
        <div
          className={`${
            station.isAdmin && showLinkingPanel ? "lg:col-span-4" : "lg:col-span-4"
          } bg-white border border-slate-200 rounded-xl flex flex-col h-[640px] overflow-hidden`}
        >
          <div className="p-3 border-b border-slate-100 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-[#17243A]">
                {t(`محادثات العملاء (${filteredChats.length})`, `Client Chats (${filteredChats.length})`)}
              </span>
              <button
                type="button"
                onClick={() => setStartChatOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#167D83] hover:bg-[#12686D] text-white text-[11px] font-bold cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{t("بدء مراسلة فورية", "New Chat")}</span>
              </button>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 start-2.5 pointer-events-none" />
              <input
                type="text"
                value={chatSearch}
                onChange={(e) => setChatSearch(e.target.value)}
                placeholder={t("بحث في السجلات...", "Search chats...")}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 ps-8 pe-3 py-1.5 text-xs text-[#17243A] focus:bg-white focus:outline-none focus:border-[#167D83]"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setChatFilter("ALL")}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  chatFilter === "ALL"
                    ? "bg-[#17243A] text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {t("الكل", "All")}
              </button>
              <button
                type="button"
                onClick={() => setChatFilter("UNREAD")}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  chatFilter === "UNREAD"
                    ? "bg-[#167D83] text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {t("غير مقروء", "Unread")}
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto overscroll-contain divide-y divide-slate-100">
            {filteredChats.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                {t("لا توجد محادثات مطابقة — اضغط «بدء مراسلة فورية» للتواصل مع أي عميل.", "No chats yet — click New Chat to start.")}
              </div>
            ) : (
              filteredChats.map((chat) => {
                const isActive = chat.id === activeChatId;
                return (
                  <button
                    key={chat.id}
                    type="button"
                    onClick={() => setActiveChatId(chat.id)}
                    className={`w-full text-start p-3 transition-colors cursor-pointer ${
                      isActive ? "bg-[#F0F8F8]" : "hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#17243A] truncate">
                        {chat.clientName || chat.displayName}
                      </span>
                      {chat.unreadCount > 0 && (
                        <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-600 text-white text-[10px] font-bold flex items-center justify-center">
                          {chat.unreadCount}
                        </span>
                      )}
                    </div>
                    <div dir="ltr" className="text-[11px] font-mono text-slate-500 mt-0.5">
                      +{chat.phone}
                    </div>
                    {chat.linkedRequestCode && (
                      <div className="text-[10px] font-bold text-[#167D83] mt-0.5 truncate">
                        {chat.linkedRequestCode}
                        {chat.linkedCandidateName ? ` · ${chat.linkedCandidateName}` : ""}
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2 mt-1">
                      <span className="text-[11px] text-slate-500 truncate">
                        {chat.lastMessagePreview || t("محادثة جاهزة", "Ready to chat")}
                      </span>
                      <span className="text-[10px] text-slate-400 shrink-0">
                        {formatDateTime(chat.lastMessageAt, lang)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* LEFT COLUMN (3): Main Live Chat Window & Recruitment Quick-Send Bar */}
        <div
          className={`${
            station.isAdmin && showLinkingPanel ? "lg:col-span-5" : "lg:col-span-8"
          } bg-white border border-slate-200 rounded-xl flex flex-col h-[640px] overflow-hidden`}
        >
          {!activeChat ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400 space-y-2">
              <MessageCircle className="w-10 h-10 text-slate-300" />
              <div className="text-sm font-bold text-[#17243A]">
                {t("اختر محادثة عميل أو ابدأ مراسلة فورية", "Select a client chat or start a new conversation")}
              </div>
              <button
                type="button"
                onClick={() => setStartChatOpen(true)}
                className={BTN_TEAL}
              >
                <UserPlus className="w-4 h-4" />
                <span>{t("بدء مراسلة فورية", "Start New Chat")}</span>
              </button>
            </div>
          ) : (
            <>
              {/* Chat Header */}
              <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-extrabold text-[#17243A] truncate">
                      {activeChat.clientName || activeChat.displayName}
                    </span>
                    {activeChat.entityType && (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          activeChat.entityType === "candidate"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-sky-100 text-sky-800"
                        }`}
                      >
                        {activeChat.entityType === "candidate" ? t("مرشح", "Candidate") : t("عميل", "Client")}
                        {activeChat.entityCode ? ` · ${activeChat.entityCode}` : ""}
                      </span>
                    )}
                  </div>
                  <div dir="ltr" className="text-xs font-mono text-slate-500">
                    +{activeChat.phone}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {activeChat.linkedRequestCode && (
                    <span className="px-2.5 py-1 rounded-lg bg-teal-50 border border-teal-200 text-[#167D83] text-[11px] font-bold">
                      {activeChat.linkedRequestCode}
                      {activeChat.linkedCandidateName ? ` · ${activeChat.linkedCandidateName}` : ""}
                    </span>
                  )}
                  {canViewSectionLogs && activeChat.clientId && (
                    <button
                      type="button"
                      onClick={() => setShowWaLog((prev) => !prev)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
                        showWaLog
                          ? "bg-[#167D83] text-white border-[#167D83]"
                          : "bg-white text-[#167D83] border-teal-200 hover:bg-teal-50"
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>{t("سجل واتساب", "WhatsApp Log")}</span>
                    </button>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      anyConnected ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {anyConnected ? t("جاهز للإرسال", "Ready") : t("غير مربوط", "Not Linked")}
                  </span>
                </div>
              </div>

              {canViewSectionLogs && showWaLog && activeChat.clientId && (
                <div className="p-3 border-b border-slate-200 bg-white max-h-[320px] overflow-y-auto shrink-0">
                  <EntityActivityLogPanel
                    entityType={activeChat.entityType === "candidate" ? "candidate" : "client"}
                    entityId={activeChat.clientId}
                    entityName={activeChat.clientName || activeChat.displayName}
                    mode="section"
                    defaultModule="whatsapp"
                    onToast={onToast}
                  />
                </div>
              )}

              {/* Message Feed */}
              <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-2.5 bg-[#F8FAFC]">
                {loadingMsgs ? (
                  <div className="py-10 flex items-center justify-center text-xs text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin me-2" />
                    {t("جارٍ تحميل الرسائل...", "Loading messages...")}
                  </div>
                ) : messages.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-400">
                    {t("ابدأ المحادثة بإرسال رسالة أو سيرة ذاتية للمرشح.", "Send a message or candidate CV to start.")}
                  </div>
                ) : (
                  messages.map((m) => {
                    const isOut = m.direction === "OUTBOUND";
                    return (
                      <div
                        key={m.id}
                        className={`flex ${isOut ? "justify-end" : "justify-start"}`}
                      >
                        <div
                          className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-xs shadow-xs ${
                            isOut
                              ? "bg-[#167D83] text-white rounded-ee-sm"
                              : "bg-white border border-slate-200 text-[#17243A] rounded-es-sm"
                          }`}
                        >
                          {m.fileName && (
                            <div
                              className={`flex items-center gap-1.5 mb-1 px-2 py-1 rounded-lg text-[11px] font-bold ${
                                isOut ? "bg-white/15 text-white" : "bg-slate-100 text-[#17243A]"
                              }`}
                            >
                              <FileText className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{m.fileName}</span>
                            </div>
                          )}
                          <div className="whitespace-pre-wrap leading-relaxed">{m.body}</div>
                          <div
                            className={`text-[10px] mt-1 flex items-center justify-between gap-2 ${
                              isOut ? "text-white/75" : "text-slate-400"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => void handlePinMessageToLog(m)}
                              title={t("حفظ كملاحظة في السجل", "Save as activity log note")}
                              className={`inline-flex items-center gap-0.5 text-[10px] font-semibold opacity-75 hover:opacity-100 cursor-pointer ${
                                isOut ? "text-white/90" : "text-[#167D83]"
                              }`}
                            >
                              <span>📌 {t("حفظ كملاحظة في السجل", "Save note")}</span>
                            </button>
                            <span className="inline-flex items-center gap-1">
                              <span>{formatDateTime(m.createdAt, lang)}</span>
                              {isOut && <CheckCircle2 className="w-3 h-3" />}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Recruitment Quick-Send Bar + Slash Commands */}
              <div className="px-3 pt-2.5 pb-1.5 border-t border-slate-200 bg-white space-y-2 shrink-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCvPickerOpen(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-[#167D83] border border-teal-200 text-[11px] font-bold cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{t("📄 إرسال سيرة ذاتية (PDF)", "Send CV (PDF)")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => applyTemplate("interview")}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-slate-100 text-[#17243A] border border-slate-200 text-[11px] font-semibold cursor-pointer"
                  >
                    <span>{t("📅 موعد مقابلة", "Interview")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => applyTemplate("confirm")}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-slate-100 text-[#17243A] border border-slate-200 text-[11px] font-semibold cursor-pointer"
                  >
                    <span>{t("✅ تأكيد حجز / عرض", "Confirm Booking")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => applyTemplate("receipt")}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-slate-100 text-[#17243A] border border-slate-200 text-[11px] font-semibold cursor-pointer"
                  >
                    <span>{t("🧾 سند قبض", "Receipt")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-slate-100 text-[#17243A] border border-slate-200 text-[11px] font-semibold cursor-pointer"
                  >
                    <Paperclip className="w-3.5 h-3.5" />
                    <span>{t("📎 إرفاق ملف", "Attach")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSlashMenuOpen((v) => !v)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
                  >
                    <Slash className="w-3 h-3" />
                    <span>{t("اختصارات (/)", "Shortcuts (/)")}</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx"
                    className="hidden"
                    onChange={(e) => void handleAttachFile(e)}
                  />
                </div>

                {slashMenuOpen && (
                  <div className="p-2 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => applyTemplate("interview")}
                      className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-[#167D83] font-semibold cursor-pointer"
                    >
                      /موعد-مقابلة
                    </button>
                    <button
                      type="button"
                      onClick={() => applyTemplate("confirm")}
                      className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-[#167D83] font-semibold cursor-pointer"
                    >
                      /تأكيد-حجز
                    </button>
                    <button
                      type="button"
                      onClick={() => applyTemplate("receipt")}
                      className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-[#167D83] font-semibold cursor-pointer"
                    >
                      /سند-قبض
                    </button>
                  </div>
                )}

                <form onSubmit={handleSendText} className="flex items-end gap-2 pb-1.5">
                  <textarea
                    ref={messageInputRef}
                    rows={2}
                    value={messageText}
                    onChange={(e) => {
                      const val = e.target.value;
                      setMessageText(val);
                      if (val === "/") setSlashMenuOpen(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void handleSendText();
                      }
                    }}
                    placeholder={t("اكتب رسالتك للعميل هنا... (أو / للاختصارات)", "Type your message here... (or / for shortcuts)")}
                    className="flex-1 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white px-3 py-2 text-xs text-[#17243A] focus:outline-none focus:border-[#167D83] resize-none"
                  />
                  <button
                    type="submit"
                    disabled={sending || !messageText.trim()}
                    className="h-10 px-4 rounded-xl bg-[#167D83] hover:bg-[#12686D] disabled:opacity-45 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    <span>{t("إرسال", "Send")}</span>
                  </button>
                </form>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Modal: Start New Chat */}
      <Modal
        open={startChatOpen}
        onClose={() => setStartChatOpen(false)}
        title={t("بدء مراسلة فورية عبر واتساب", "Start Live WhatsApp Chat")}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleStartNewChat} className="space-y-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              {t("اختيار عميل مسجل (اختياري)", "Pick Existing Client (Optional)")}
            </label>
            <select
              value={startChatClientId}
              onChange={(e) => {
                setStartChatClientId(e.target.value);
                const c = station.clients.find((x) => x.id === e.target.value);
                if (c) setStartChatPhone(c.phone);
              }}
              className={INPUT_CLS}
            >
              <option value="">{t("— إدخال رقم يدوي —", "— Manual Phone —")}</option>
              {station.clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.phone})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              {t("رقم الجوال (بالصيغة الدولية أو 05...)", "Phone Number")}
            </label>
            <input
              dir="ltr"
              value={startChatPhone}
              onChange={(e) => setStartChatPhone(e.target.value)}
              placeholder="9665XXXXXXXX"
              className={`${INPUT_CLS} font-mono`}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setStartChatOpen(false)} className={BTN_SECONDARY}>
              {t("إلغاء", "Cancel")}
            </button>
            <button type="submit" className={BTN_PRIMARY}>
              {t("فتح المحادثة", "Open Chat")}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Candidate CV PDF Picker */}
      <Modal
        open={cvPickerOpen}
        onClose={() => setCvPickerOpen(false)}
        title={t("إرسال سيرة ذاتية معتمدة (PDF) من الخزنة", "Send Approved Candidate CV (PDF)")}
        maxWidth="max-w-lg"
      >
        <div className="space-y-3">
          <input
            type="text"
            value={cvPickerSearch}
            onChange={(e) => setCvPickerSearch(e.target.value)}
            placeholder={t("ابحث باسم المرشح أو الكود أو المهنة...", "Search candidate name, code, or profession...")}
            className={INPUT_CLS}
          />
          <div className="max-h-72 overflow-y-auto overscroll-contain divide-y divide-slate-100 border border-slate-200 rounded-xl">
            {station.approvedCandidates
              .filter((c) => {
                const q = cvPickerSearch.trim().toLowerCase();
                if (!q) return true;
                return [c.fullName, c.code, c.profession, c.nationality].some((v) =>
                  v.toLowerCase().includes(q)
                );
              })
              .map((c) => (
                <div key={c.id} className="p-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold text-[#17243A] truncate">
                      {c.fullName} <span className="font-mono text-[#167D83]">({c.code})</span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {c.profession} · {c.nationality}
                      {c.cvFileName ? ` · 📄 ${c.cvFileName}` : ` · ${t("لا يوجد ملف مرفق", "No file")}`}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!c.cvDocumentId || sending}
                    onClick={() => void handleSendVaultCv(c)}
                    className="px-3 py-1.5 rounded-lg bg-[#167D83] hover:bg-[#12686D] disabled:opacity-40 text-white text-[11px] font-bold cursor-pointer shrink-0"
                  >
                    {t("إرسال PDF", "Send PDF")}
                  </button>
                </div>
              ))}
          </div>
        </div>
      </Modal>
    </div>
  );
}
