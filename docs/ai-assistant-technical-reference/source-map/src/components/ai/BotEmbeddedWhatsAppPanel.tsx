import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  CheckCheck,
  Clock,
  MessageCircle,
  RefreshCw,
  Search,
  Send,
  X,
  AlertCircle,
} from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { useI18n } from "../../i18n.tsx";
import { toLatinDigits } from "../../shared/latinDigits.ts";

interface EmbeddedWaChat {
  id: string;
  jid: string;
  phone: string;
  displayName: string;
  entityType?: string | null;
  entityCode?: string | null;
  lastMessageText?: string | null;
  lastMessageAt?: string | null;
  unreadCount?: number;
}

interface EmbeddedWaMessage {
  id: string;
  direction: "INBOUND" | "OUTBOUND";
  body: string;
  status?: "QUEUED" | "SENDING" | "SENT" | "DELIVERED" | "READ" | "FAILED" | "UNKNOWN";
  timestamp: string;
}

export function BotEmbeddedWhatsAppPanel({
  initialQuery,
  onClose,
  onToast,
}: {
  initialQuery?: string;
  onClose: () => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { t } = useI18n();
  const [search, setSearch] = useState(initialQuery || "");
  const [chats, setChats] = useState<EmbeddedWaChat[]>([]);
  const [selectedChat, setSelectedChat] = useState<EmbeddedWaChat | null>(null);
  const [messages, setMessages] = useState<EmbeddedWaMessage[]>([]);
  const [loadingChats, setLoadingChats] = useState(false);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [composer, setComposer] = useState("");
  const [sending, setSending] = useState(false);
  const [waError, setWaError] = useState<string | null>(null);

  const loadChats = useCallback(async (q = search) => {
    setLoadingChats(true);
    setWaError(null);
    try {
      const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}&limit=25` : "?limit=25";
      const res = await apiRequest<{ chats?: EmbeddedWaChat[] }>(`/whatsapp-ops/chats${qs}`);
      const list = res.chats || [];
      setChats(list);
      if (q.trim() && list.length === 1) {
        setSelectedChat(list[0]);
      }
    } catch (err) {
      setWaError((err as Error)?.message || t("تعذر تحميل محادثات واتساب", "Failed to load WhatsApp chats"));
    } finally {
      setLoadingChats(false);
    }
  }, [search, t]);

  const loadMessages = useCallback(async (chatId: string) => {
    setLoadingMsgs(true);
    try {
      const res = await apiRequest<{ messages?: EmbeddedWaMessage[] }>(
        `/whatsapp-ops/chats/${encodeURIComponent(chatId)}/messages?limit=40`
      );
      setMessages(res.messages || []);
    } catch (err) {
      onToast("error", (err as Error)?.message || t("تعذر تحميل الرسائل", "Failed to load messages"));
    } finally {
      setLoadingMsgs(false);
    }
  }, [onToast, t]);

  useEffect(() => {
    void loadChats(initialQuery || "");
  }, [initialQuery]);

  useEffect(() => {
    if (selectedChat?.id) {
      void loadMessages(selectedChat.id);
    }
  }, [selectedChat?.id, loadMessages]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChat || !composer.trim() || sending) return;
    setSending(true);
    try {
      await apiRequest(`/whatsapp-ops/chats/${encodeURIComponent(selectedChat.id)}/send`, {
        method: "POST",
        body: {
          text: composer.trim(),
          idempotencyKey: `ai-wa-${selectedChat.id}-${Date.now()}`,
        },
      });
      setComposer("");
      onToast("success", t("تم إرسال الرسالة عبر واتساب", "WhatsApp message sent"));
      await loadMessages(selectedChat.id);
    } catch (err) {
      onToast("error", (err as Error)?.message || t("تعذر إرسال الرسالة", "Send failed"));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#F8FAFC]">
      <div className="px-3.5 py-2.5 bg-white border-b border-[#E2E8F0] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-[#F0FDFA] border border-[#0F766E]/25 flex items-center justify-center text-[#0F766E] shrink-0">
            <MessageCircle className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#0F2933] truncate">
              {selectedChat ? selectedChat.displayName : t("واتساب مباشر داخل المساعد", "Live Embedded WhatsApp")}
            </div>
            {selectedChat && (
              <div className="text-[10px] font-mono text-[#64748B] tabular-nums" dir="ltr">
                {toLatinDigits(selectedChat.phone)}
                {selectedChat.entityCode ? ` · ${selectedChat.entityCode}` : ""}
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {selectedChat && (
            <button
              type="button"
              onClick={() => setSelectedChat(null)}
              className="px-2 py-1 rounded-lg border border-[#E2E8F0] bg-white text-[11px] font-semibold text-[#0F2933] hover:bg-slate-50 cursor-pointer"
            >
              {t("كل المحادثات", "All Chats")}
            </button>
          )}
          <button
            type="button"
            onClick={() => void (selectedChat ? loadMessages(selectedChat.id) : loadChats())}
            className="p-1.5 rounded-lg border border-[#E2E8F0] bg-white text-[#64748B] hover:text-[#0F766E] cursor-pointer"
            title={t("تحديث", "Refresh")}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingChats || loadingMsgs ? "animate-spin" : ""}`} />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg border border-[#E2E8F0] bg-white text-[#64748B] hover:text-rose-600 cursor-pointer"
            title={t("العودة للمساعد", "Back to Assistant")}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {waError && (
        <div className="m-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{waError}</span>
        </div>
      )}

      {!selectedChat ? (
        <div className="flex-1 flex flex-col min-h-0 p-3 space-y-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadChats(search);
            }}
            className="flex items-center gap-1.5"
          >
            <div className="relative flex-1">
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
              className="px-3 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-semibold cursor-pointer"
            >
              {t("بحث", "Search")}
            </button>
          </form>

          <div className="flex-1 overflow-y-auto space-y-1.5">
            {chats.length === 0 && !loadingChats ? (
              <div className="py-10 text-center text-xs text-[#64748B]">
                {t("لا توجد محادثات واتساب مطابقة.", "No matching WhatsApp conversations.")}
              </div>
            ) : (
              chats.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedChat(c)}
                  className="w-full text-start rounded-xl border border-[#E2E8F0] bg-white hover:border-[#0F766E] px-3 py-2.5 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0F2933] truncate">{c.displayName}</span>
                    <span className="text-[10px] font-mono text-[#64748B] tabular-nums" dir="ltr">
                      {toLatinDigits(c.phone)}
                    </span>
                  </div>
                  {c.lastMessageText && (
                    <div className="text-[11px] text-[#64748B] truncate mt-1">{c.lastMessageText}</div>
                  )}
                </button>
              ))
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
                      <span>{toLatinDigits(new Date(m.timestamp).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }))}</span>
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
              placeholder={t("اكتب رسالة واتساب...", "Write a WhatsApp message...")}
              className="flex-1 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F2933] focus:border-[#0F766E] focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !composer.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-50 text-white px-3.5 py-2 text-xs font-bold cursor-pointer"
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

