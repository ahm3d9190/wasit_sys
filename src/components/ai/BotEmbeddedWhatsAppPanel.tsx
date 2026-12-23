import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCheck,
  Clock,
  ExternalLink,
  MessageCircle,
  RefreshCw,
  Search,
  Send,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { useAutoSync } from "../../hooks/useAutoSync.ts";
import { useI18n } from "../../i18n.tsx";
import {
  loadWhatsAppChatThread,
  loadWhatsAppStation,
  sendSharedWhatsAppMessage,
  setSharedActiveChatId,
  useSharedWhatsAppState,
} from "../../lib/whatsappSharedStore.ts";
import { toLatinDigits } from "../../shared/latinDigits.ts";
import { normalizeArabicSearch } from "../../shared/referenceCatalog.ts";
import type { OpsChatThread } from "../whatsapp/types.ts";
import { apiRequest } from "../../lib/api.ts";

export function BotEmbeddedWhatsAppPanel({
  initialQuery,
  onClose,
  onOpenInInterviews,
  onToast,
  requestFn = apiRequest,
}: {
  initialQuery?: string;
  onClose: () => void;
  onOpenInInterviews?: (chat: OpsChatThread | null) => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
  requestFn?: typeof apiRequest;
}) {
  const { t } = useI18n();
  const shared = useSharedWhatsAppState();
  const [search, setSearch] = useState(initialQuery || "");
  const [showList, setShowList] = useState(() => !initialQuery?.trim());
  const [composer, setComposer] = useState("");
  const [sending, setSending] = useState(false);

  const accounts = shared.station.accounts || [];
  const chats = useMemo(
    () => (shared.station.chats || []).filter((c) => !c.meta?.isDeleted),
    [shared.station.chats]
  );

  const selectedChat = useMemo(
    () => (shared.activeChatId ? chats.find((c) => c.id === shared.activeChatId) || null : null),
    [chats, shared.activeChatId]
  );

  const messages = useMemo(
    () => (selectedChat?.id ? shared.messagesByChatId[selectedChat.id] || [] : []),
    [selectedChat?.id, shared.messagesByChatId]
  );

  const connectedAccounts = useMemo(
    () => accounts.filter((a) => a.status === "CONNECTED"),
    [accounts]
  );
  const primaryConnectedAccount = connectedAccounts[0] || null;
  const sessionReady = connectedAccounts.length > 0;
  const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;

  const refreshStation = useCallback(
    async (force = false, queryHint?: string) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        if (force) {
          onToast("error", t("لا يوجد اتصال بالشبكة حالياً", "You are currently offline"));
        }
        return;
      }
      try {
        const res = await loadWhatsAppStation({
          force,
          silent: !force && shared.hasLoadedOnce,
          skipDefaultChatSelection: true,
          requestFn,
        });
        const q = normalizeArabicSearch(toLatinDigits((queryHint ?? "").trim()));
        if (q) {
          const matched = (res.chats || []).filter(
            (c) =>
              !c.meta?.isDeleted &&
              [
                c.displayName,
                c.clientName,
                c.phone,
                c.entityCode,
                c.linkedRequestCode,
                c.linkedCandidateName,
              ]
                .filter(Boolean)
                .some((v) => normalizeArabicSearch(toLatinDigits(String(v))).includes(q))
          );
          if (matched.length === 1) {
            setSharedActiveChatId(matched[0].id);
            setShowList(false);
          }
        }
      } catch (err) {
        if (force) {
          onToast(
            "error",
            err instanceof Error
              ? err.message
              : t("تعذر الاتصال بخدمة واتساب حالياً", "Unable to reach WhatsApp service")
          );
        }
      }
    },
    [onToast, requestFn, shared.hasLoadedOnce, t]
  );

  const refreshMessages = useCallback(
    async (chatId: string, force = false) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      try {
        await loadWhatsAppChatThread(chatId, {
          force,
          silent: !force,
          requestFn,
        });
      } catch (err) {
        if (force) {
          onToast(
            "error",
            err instanceof Error ? err.message : t("تعذر تحميل الرسائل", "Failed to load messages")
          );
        }
      }
    },
    [onToast, requestFn, t]
  );

  useEffect(() => {
    setSearch(initialQuery || "");
    if (initialQuery?.trim()) {
      setShowList(true);
    }
    void refreshStation(false, initialQuery || "");
  }, [initialQuery, refreshStation]);

  useEffect(() => {
    if (!showList && selectedChat?.id) {
      void refreshMessages(selectedChat.id, false);
    }
  }, [showList, selectedChat?.id, refreshMessages]);

  // Passive SSE/sync refresh only when online and WhatsApp session is ready (saves mobile data & memory)
  useAutoSync(
    () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      if (!sessionReady) return;
      void loadWhatsAppStation({ silent: true, skipDefaultChatSelection: true, requestFn }).catch(() => {});
      if (!showList && selectedChat?.id) {
        void loadWhatsAppChatThread(selectedChat.id, { silent: true, requestFn }).catch(() => {});
      }
    },
    ["all"],
    { intervalMs: 6000 }
  );

  const filteredChats = useMemo(() => {
    const q = normalizeArabicSearch(toLatinDigits(search.trim()));
    if (!q) return chats.slice(0, 35);
    return chats
      .filter((c) =>
        [
          c.displayName,
          c.clientName,
          c.phone,
          c.entityCode,
          c.linkedRequestCode,
          c.linkedCandidateName,
          c.lastMessagePreview,
          ...(c.meta?.tags || []),
        ]
          .filter(Boolean)
          .some((v) => normalizeArabicSearch(toLatinDigits(String(v))).includes(q))
      )
      .slice(0, 35);
  }, [chats, search]);

  const handleSelectChat = (chat: OpsChatThread) => {
    setSharedActiveChatId(chat.id);
    setShowList(false);
    void refreshMessages(chat.id, false);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChat || !composer.trim() || sending) return;
    if (isOffline) {
      onToast("error", t("لا يمكن الإرسال أثناء انقطاع الشبكة.", "Cannot send while offline."));
      return;
    }
    if (!sessionReady) {
      onToast(
        "error",
        t(
          "لا توجد جلسة واتساب متصلة حالياً — يرجى ربط جهاز واتساب من قسم المقابلات ← عمليات واتساب أولاً.",
          "No WhatsApp device is connected — please link a session in Interviews → WhatsApp Ops first."
        )
      );
      return;
    }
    setSending(true);
    try {
      await sendSharedWhatsAppMessage({
        accountId:
          selectedChat.accountId &&
          connectedAccounts.some((a) => a.id === selectedChat.accountId)
            ? selectedChat.accountId
            : primaryConnectedAccount?.id,
        chatId: selectedChat.id,
        phone: selectedChat.phone,
        text: composer.trim(),
        idempotencyKey: `ai-wa-${selectedChat.id}-${Date.now()}`,
        requestFn,
      });
      setComposer("");
      onToast("success", t("تم إرسال الرسالة عبر واتساب", "WhatsApp message sent"));
    } catch (err) {
      onToast("error", (err as Error)?.message || t("تعذر إرسال الرسالة", "Send failed"));
    } finally {
      setSending(false);
    }
  };

  const activeConversation = !showList ? selectedChat : null;
  const loadingChats = shared.loadingStation;
  const loadingMsgs = Boolean(activeConversation && shared.loadingChatId === activeConversation.id);

  return (
    <div className="flex flex-col h-full bg-[#F8FAFC]">
      <div className="px-3.5 py-2.5 bg-white border-b border-[#E2E8F0] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-[#F0FDFA] border border-[#0F766E]/25 flex items-center justify-center text-[#0F766E] shrink-0">
            <MessageCircle className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#0F2933] truncate">
              {activeConversation
                ? activeConversation.clientName || activeConversation.displayName
                : t("واتساب مباشر (متزامن مع المقابلات)", "Live WhatsApp (Synced)")}
            </div>
            {activeConversation && (
              <div className="text-[10px] font-mono text-[#64748B] tabular-nums" dir="ltr">
                {toLatinDigits(activeConversation.phone)}
                {activeConversation.entityCode ? ` · ${activeConversation.entityCode}` : ""}
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenInInterviews && (
            <button
              type="button"
              onClick={() => onOpenInInterviews(activeConversation || selectedChat)}
              className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white text-[11px] font-bold whitespace-nowrap cursor-pointer"
              title={t("فتح في قسم المقابلات", "Open in Interviews")}
            >
              <ExternalLink className="w-3 h-3 shrink-0" />
              <span>{t("فتح في قسم المقابلات", "Open in Interviews")}</span>
            </button>
          )}
          {activeConversation && (
            <button
              type="button"
              onClick={() => setShowList(true)}
              className="min-h-[34px] px-2.5 py-1 rounded-lg border border-[#E2E8F0] bg-white text-[11px] font-semibold text-[#0F2933] hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              {t("كل المحادثات", "All Chats")}
            </button>
          )}
          <button
            type="button"
            disabled={loadingChats || loadingMsgs}
            onClick={() =>
              void (activeConversation
                ? refreshMessages(activeConversation.id, true)
                : refreshStation(true, search))
            }
            className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center p-1.5 rounded-lg border border-[#E2E8F0] bg-white text-[#64748B] hover:text-[#0F766E] disabled:opacity-50 cursor-pointer"
            title={t("تحديث", "Refresh")}
            aria-label={t("تحديث", "Refresh")}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingChats || loadingMsgs ? "animate-spin" : ""}`} />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center p-1.5 rounded-lg border border-[#E2E8F0] bg-white text-[#64748B] hover:text-rose-600 cursor-pointer"
            title={t("العودة للمساعد", "Back to Assistant")}
            aria-label={t("العودة للمساعد", "Back to Assistant")}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Clear WhatsApp Session Connection Readiness Banner (shared with Interviews) */}
      <div
        className={`mx-3 mt-2.5 rounded-xl border px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2 shrink-0 ${
          isOffline
            ? "border-slate-300 bg-slate-100 text-slate-700"
            : sessionReady
              ? "border-emerald-200 bg-emerald-50/80 text-emerald-900"
              : "border-amber-200 bg-amber-50/90 text-amber-900"
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {sessionReady && !isOffline ? (
            <Wifi className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          ) : (
            <WifiOff className="w-3.5 h-3.5 text-amber-700 shrink-0" />
          )}
          <span className="leading-snug">
            {isOffline
              ? t(
                  "الشبكة غير متصلة — تم إيقاف التحديث التلقائي لتوفير الباقة.",
                  "Offline — auto-refresh paused to save data."
                )
              : sessionReady
                ? t(
                    `جلسة واتساب متصلة وجاهزة (${connectedAccounts.map((a) => a.label).join("، ")})`,
                    `WhatsApp connected (${connectedAccounts.map((a) => a.label).join(", ")})`
                  )
                : accounts.length === 0
                  ? t(
                      "لا توجد جلسة واتساب مربوطة حالياً — افتح «المقابلات ← مركز عمليات واتساب» لربط الرقم وتفعيل الإرسال المباشر.",
                      "No WhatsApp account linked yet — open Interviews → WhatsApp Ops Center to connect."
                    )
                  : t(
                      `جلسة واتساب غير متصلة حالياً (${accounts.map((a) => `${a.label}: ${a.status}`).join(" · ")}) — يمكنك استعراض السجلات أو إعادة الربط من مركز عمليات واتساب.`,
                      `WhatsApp session disconnected (${accounts.map((a) => `${a.label}: ${a.status}`).join(" · ")}) — link from WhatsApp Ops Center to send.`
                    )}
          </span>
        </div>
      </div>

      {shared.error && (
        <div className="mx-3 mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 flex items-center gap-2 shrink-0">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{shared.error}</span>
        </div>
      )}

      {!activeConversation ? (
        <div className="flex-1 flex flex-col min-h-0 p-3 space-y-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void refreshStation(true, search);
            }}
            className="flex items-center gap-1.5"
          >
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute top-1/2 -translate-y-1/2 start-2.5" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("ابحث باسم العميل، المرشح، أو رقم الجوال...", "Search contact, phone, or code...")}
                className="w-full rounded-xl border border-[#E2E8F0] bg-white ps-8 pe-3 py-2 text-xs text-[#0F2933] focus:border-[#0F766E] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loadingChats}
              className="min-h-[38px] px-3 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shrink-0"
            >
              {t("تحديث", "Refresh")}
            </button>
          </form>

          <div className="flex-1 overflow-y-auto space-y-1.5">
            {filteredChats.length === 0 && !loadingChats ? (
              <div className="py-10 text-center text-xs text-[#64748B]">
                {t("لا توجد محادثات واتساب مطابقة.", "No matching WhatsApp conversations.")}
              </div>
            ) : (
              filteredChats.map((c) => {
                const preview = c.lastMessagePreview;
                const isSelected = c.id === shared.activeChatId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleSelectChat(c)}
                    className={`w-full text-start rounded-xl border px-3 py-2.5 transition-colors cursor-pointer ${
                      isSelected
                        ? "border-[#0F766E] bg-teal-50/70"
                        : "border-[#E2E8F0] bg-white hover:border-[#0F766E]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#0F2933] truncate">
                        {c.clientName || c.displayName}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {(c.unreadCount || 0) > 0 && (
                          <span className="rounded-full bg-[#0F766E] px-1.5 py-0.5 text-[10px] font-extrabold text-white tabular-nums">
                            {toLatinDigits(String(c.unreadCount))}
                          </span>
                        )}
                        <span className="text-[10px] font-mono text-[#64748B] tabular-nums" dir="ltr">
                          {toLatinDigits(c.phone)}
                        </span>
                      </div>
                    </div>
                    {preview && (
                      <div className="text-[11px] text-[#64748B] truncate mt-1">{preview}</div>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {messages.length === 0 && !loadingMsgs ? (
              <div className="py-10 text-center text-xs text-[#64748B]">
                {t("لا توجد رسائل سابقة في هذه المحادثة.", "No prior messages in this chat.")}
              </div>
            ) : (
              messages.map((m) => {
                const isOut = m.direction === "OUTBOUND";
                const rawTs = m.createdAt || new Date().toISOString();
                return (
                  <div
                    key={m.id}
                    className={`flex flex-col max-w-[85%] rounded-xl px-3 py-2 text-xs ${
                      isOut
                        ? "ms-auto bg-[#0F766E] text-white"
                        : "me-auto bg-white border border-[#E2E8F0] text-[#0F2933]"
                    }`}
                  >
                    <div className="whitespace-pre-wrap leading-relaxed">{m.body}</div>
                    <div
                      className={`mt-1 flex items-center justify-end gap-1 text-[10px] font-mono tabular-nums ${
                        isOut ? "text-white/80" : "text-[#64748B]"
                      }`}
                      dir="ltr"
                    >
                      <span>
                        {toLatinDigits(
                          new Date(rawTs).toLocaleTimeString("en-US", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        )}
                      </span>
                      {isOut &&
                        (m.status === "READ" || m.status === "DELIVERED" ? (
                          <CheckCheck className="w-3 h-3" />
                        ) : m.status === "FAILED" ? (
                          <AlertCircle className="w-3 h-3 text-rose-300" />
                        ) : m.status === "SENT" ? (
                          <Check className="w-3 h-3" />
                        ) : (
                          <Clock className="w-3 h-3" />
                        ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <form onSubmit={handleSend} className="p-2.5 bg-white border-t border-[#E2E8F0] flex items-center gap-2 shrink-0">
            <input
              value={composer}
              onChange={(e) => setComposer(e.target.value)}
              placeholder={
                isOffline
                  ? t("الشبكة غير متصلة...", "Offline...")
                  : sessionReady
                    ? t("اكتب رسالة واتساب...", "Write a WhatsApp message...")
                    : t("اربط جلسة واتساب أولاً لتفعيل الإرسال...", "Connect WhatsApp session first to send...")
              }
              className="flex-1 min-w-0 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F2933] focus:border-[#0F766E] focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !composer.trim() || !sessionReady || isOffline}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-50 text-white px-3.5 py-2 text-xs font-bold cursor-pointer shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sending ? t("إرسال...", "Sending...") : t("إرسال", "Send")}</span>
            </button>
          </form>
        </>
      )}
    </div>
  );
}
