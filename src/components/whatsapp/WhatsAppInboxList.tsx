import React, { useMemo, useRef, useState, useEffect } from "react";
import {
  Clock,
  MessageSquarePlus,
  MoreVertical,
  Search,
  UserCheck,
} from "lucide-react";
import { normalizeArabicSearch } from "../../shared/referenceCatalog.ts";
import { toLatinDigits } from "../../shared/latinDigits.ts";
import { EntityJumpLink } from "../ui/EntityJumpLink.tsx";
import type { WhatsAppAccountRecord } from "../../shared/types.ts";
import type { OpsChatThread } from "./types.ts";

export type InboxFilterKey =
  | "ALL"
  | "UNREAD"
  | "MINE"
  | "UNASSIGNED"
  | "WAITING_EMPLOYEE"
  | "WAITING_CUSTOMER"
  | "OVERDUE"
  | "ARCHIVED"
  | "PINNED"
  | "STARRED";

export type InboxSortKey =
  | "RECENT"
  | "OLDEST_WAITING"
  | "PRIORITY"
  | "UNREAD_FIRST"
  | "OVERDUE_FIRST";

interface WhatsAppInboxListProps {
  chats: OpsChatThread[];
  accounts: WhatsAppAccountRecord[];
  activeChatId: string | null;
  currentUserId: string;
  isAr: boolean;
  onSelectChat: (chatId: string) => void;
  onOpenNewChat: () => void;
  onConversationAction?: (
    chatId: string,
    action: "PIN" | "UNPIN" | "ARCHIVE" | "UNARCHIVE" | "MARK_UNREAD" | "MARK_READ" | "MUTE" | "UNMUTE" | "DELETE"
  ) => void;
  currentUserIsManager?: boolean;
}

const PRIORITY_ORDER: Record<string, number> = {
  URGENT: 4,
  HIGH: 3,
  NORMAL: 2,
  LOW: 1,
};

export function WhatsAppInboxList({
  chats,
  accounts,
  activeChatId,
  currentUserId,
  isAr,
  onSelectChat,
  onOpenNewChat,
  onConversationAction,
  currentUserIsManager,
}: WhatsAppInboxListProps) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<InboxFilterKey>("ALL");
  const [sortBy, setSortBy] = useState<InboxSortKey>("RECENT");
  const [visibleLimit, setVisibleLimit] = useState(40);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [confirmDeleteChatId, setConfirmDeleteChatId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
        setConfirmDeleteChatId(null);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  const accountLabelMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a.label])),
    [accounts]
  );

  const filteredChats = useMemo(() => {
    const q = normalizeArabicSearch(toLatinDigits(search.trim()));
    const now = Date.now();

    const list = chats.filter((c) => {
      if (c.meta?.isDeleted) return false;
      const status = c.meta?.status || "NEW";
      const isOverdue = Boolean(
        c.meta?.slaDeadlineAt &&
          new Date(c.meta.slaDeadlineAt).getTime() < now &&
          status !== "RESOLVED" &&
          status !== "ARCHIVED"
      );

      if (filter !== "ARCHIVED" && status === "ARCHIVED") return false;
      if (filter === "ARCHIVED" && status !== "ARCHIVED") return false;
      if (filter === "UNREAD" && (c.unreadCount || 0) === 0) return false;
      if (filter === "MINE" && c.meta?.assignedUserId !== currentUserId) return false;
      if (filter === "UNASSIGNED" && Boolean(c.meta?.assignedUserId)) return false;
      if (filter === "WAITING_EMPLOYEE" && status !== "WAITING_EMPLOYEE") return false;
      if (filter === "WAITING_CUSTOMER" && status !== "WAITING_CUSTOMER") return false;
      if (filter === "OVERDUE" && !isOverdue) return false;
      if (filter === "PINNED" && !c.meta?.isPinned) return false;
      if (filter === "STARRED" && !(c.meta as any)?.isStarred) return false;

      if (!q) return true;
      return [
        c.displayName,
        c.clientName,
        c.phone,
        c.lastMessagePreview,
        c.linkedRequestCode,
        c.linkedCandidateName,
        c.entityCode,
        ...(c.meta?.tags || []),
      ]
        .filter(Boolean)
        .some((v) => normalizeArabicSearch(toLatinDigits(String(v))).includes(q));
    });

    return [...list].sort((a, b) => {
      const aPinned = a.meta?.isPinned ? 1 : 0;
      const bPinned = b.meta?.isPinned ? 1 : 0;
      if (bPinned !== aPinned) return bPinned - aPinned;

      if (sortBy === "UNREAD_FIRST") {
        const diff = (b.unreadCount || 0) - (a.unreadCount || 0);
        if (diff !== 0) return diff;
      } else if (sortBy === "PRIORITY") {
        const pa = PRIORITY_ORDER[a.meta?.priority || "NORMAL"] || 2;
        const pb = PRIORITY_ORDER[b.meta?.priority || "NORMAL"] || 2;
        if (pb !== pa) return pb - pa;
      } else if (sortBy === "OLDEST_WAITING") {
        return (
          new Date(a.lastMessageAt || 0).getTime() -
          new Date(b.lastMessageAt || 0).getTime()
        );
      } else if (sortBy === "OVERDUE_FIRST") {
        const da = a.meta?.slaDeadlineAt ? new Date(a.meta.slaDeadlineAt).getTime() : Infinity;
        const db = b.meta?.slaDeadlineAt ? new Date(b.meta.slaDeadlineAt).getTime() : Infinity;
        if (da !== db) return da - db;
      }
      return (
        new Date(b.lastMessageAt || 0).getTime() -
        new Date(a.lastMessageAt || 0).getTime()
      );
    });
  }, [chats, search, filter, sortBy, currentUserId]);

  const filterButtons: Array<{ key: InboxFilterKey; label: string }> = [
    { key: "ALL", label: isAr ? "الكل" : "All" },
    { key: "UNREAD", label: isAr ? "غير مقروء" : "Unread" },
    { key: "MINE", label: isAr ? "مسندة لي" : "Mine" },
    { key: "UNASSIGNED", label: isAr ? "غير مسندة" : "Unassigned" },
    { key: "WAITING_EMPLOYEE", label: isAr ? "بانتظار الموظف" : "Waiting Staff" },
    { key: "WAITING_CUSTOMER", label: isAr ? "بانتظار العميل" : "Waiting Client" },
    { key: "OVERDUE", label: isAr ? "متأخرة" : "Overdue" },
    { key: "ARCHIVED", label: isAr ? "مؤرشفة" : "Archived" },
    { key: "PINNED", label: isAr ? "المثبتة" : "Pinned" },
    { key: "STARRED", label: isAr ? "المميزة" : "Starred" },
  ];

  const priorityDot = (p?: string) => {
    if (p === "URGENT") return "bg-rose-600";
    if (p === "HIGH") return "bg-amber-500";
    if (p === "LOW") return "bg-slate-300";
    return "bg-[#0F766E]";
  };

  const statusLabel = (s?: string) => {
    if (!s || s === "NEW") return null;
    if (s === "IN_PROGRESS") return isAr ? "قيد المتابعة" : "In Progress";
    if (s === "WAITING_CUSTOMER") return isAr ? "بانتظار العميل" : "Waiting Client";
    if (s === "WAITING_EMPLOYEE") return isAr ? "بانتظار الموظف" : "Waiting Staff";
    if (s === "RESOLVED") return isAr ? "مكتملة" : "Resolved";
    return isAr ? "مؤرشفة" : "Archived";
  };

  return (
    <section className="rounded-2xl border border-[#E2E8F0] bg-white shadow-xs flex flex-col h-full min-w-0">
      {/* Stacked 3-Row Header (Explicit flex-col prevents any horizontal overlap or clipping) */}
      <div className="flex flex-col items-stretch gap-2.5 px-3.5 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC]/90 rounded-t-2xl shrink-0">
        {/* Row 1: Title + Count + New Chat CTA */}
        <div className="flex items-center justify-between gap-2 min-w-0">
          <h3 className="text-xs sm:text-[13px] font-extrabold text-[#0F2933] flex items-center gap-2 min-w-0">
            <span className="truncate">
              {isAr ? "صندوق المحادثات المشترك" : "Shared Team Inbox"}
            </span>
            <span
              className="rounded-md bg-[#F0FDFA] border border-[#0F766E]/20 px-1.5 py-0.5 text-[11px] font-extrabold text-[#0F766E] tabular-nums shrink-0"
              dir="ltr"
            >
              {toLatinDigits(String(filteredChats.length))}
            </span>
          </h3>
          <button
            type="button"
            onClick={onOpenNewChat}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F766E] px-3 py-1.5 min-h-[34px] text-[11px] font-bold text-white hover:bg-[#0D655E] shadow-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <MessageSquarePlus className="w-3.5 h-3.5 shrink-0" />
            <span>{isAr ? "محادثة جديدة" : "New Chat"}</span>
          </button>
        </div>

        {/* Row 2: Dedicated Full-Width Search Input + Sort Selector */}
        <div className="flex items-center gap-2 min-w-0">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                isAr ? "بحث بالاسم، الجوال، REQ-، CND-..." : "Search name, phone, code..."
              }
              className="w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-white ps-9 pe-3 py-2 text-xs text-[#0F2933] placeholder:text-slate-400 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/10 focus:outline-none transition-colors"
            />
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as InboxSortKey)}
            aria-label={isAr ? "ترتيب المحادثات" : "Sort conversations"}
            className="rounded-xl border border-[#E2E8F0] bg-white px-2.5 py-2 min-h-[34px] text-[11px] font-bold text-[#0F2933] shrink-0 max-w-[125px] focus:border-[#0F766E] focus:outline-none cursor-pointer"
          >
            <option value="RECENT">{isAr ? "الأحدث" : "Recent"}</option>
            <option value="UNREAD_FIRST">{isAr ? "غير المقروء أولاً" : "Unread first"}</option>
            <option value="PRIORITY">{isAr ? "الأعلى أولوية" : "Priority"}</option>
            <option value="OVERDUE_FIRST">{isAr ? "المتأخر أولاً" : "Overdue"}</option>
            <option value="OLDEST_WAITING">{isAr ? "الأقدم انتظاراً" : "Oldest"}</option>
          </select>
        </div>

        {/* Row 3: Standalone Horizontally Scrollable Filter Strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto flex-nowrap pb-1">
          {filterButtons.map((f) => {
            const active = filter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                className={`rounded-lg px-2.5 py-1 min-h-[30px] text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? "bg-[#0F766E] text-white shadow-xs"
                    : "bg-white border border-[#E2E8F0] text-[#475569] hover:border-[#0F766E]/40 hover:text-[#0F2933]"
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Chat Thread List */}
      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#E2E8F0]/80 rounded-b-2xl">
        {filteredChats.slice(0, visibleLimit).map((chat) => {
          const isActive = chat.id === activeChatId;
          const displayName = chat.clientName || chat.displayName || chat.phone;
          const initials = (displayName || "?").trim().slice(0, 2).toUpperCase();
          const timeStr = chat.lastMessageAt
            ? toLatinDigits(
                new Date(chat.lastMessageAt).toLocaleTimeString("en-GB", {
                  hour: "2-digit",
                  minute: "2-digit",
                })
              )
            : "";
          const badgeStatus = statusLabel(chat.meta?.status);

          return (
            <div
              key={chat.id}
              onClick={() => onSelectChat(chat.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") onSelectChat(chat.id);
              }}
              className={`cursor-pointer px-3.5 py-3 transition-colors group relative flex items-start gap-2.5 ${
                isActive
                  ? "bg-[#F0FDFA]/90 border-s-4 border-[#0F766E]"
                  : "hover:bg-[#F8FAFC]"
              }`}
            >
              {/* Avatar with Priority Status Dot */}
              <div className="relative shrink-0 mt-0.5">
                <div
                  className={`w-9 h-9 rounded-full flex items-center justify-center text-[11px] font-extrabold tracking-tight border ${
                    isActive
                      ? "bg-[#0F766E] text-white border-[#0F766E]"
                      : "bg-slate-100 text-[#0F2933] border-[#E2E8F0]"
                  }`}
                >
                  {initials}
                </div>
                <span
                  className={`absolute -bottom-0.5 -end-0.5 h-2.5 w-2.5 rounded-full border-2 border-white ${priorityDot(chat.meta?.priority)}`}
                />
              </div>

              <div className="flex-1 min-w-0">
                {/* Name + Time + Unread + Action Menu */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1 min-w-0">
                    {chat.meta?.isPinned && (
                      <span className="text-[#C9A227] text-xs shrink-0" aria-hidden="true">
                        📌
                      </span>
                    )}
                    <span className="text-xs font-extrabold text-[#0F2933] truncate">
                      {displayName}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {timeStr && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] text-slate-400 tabular-nums">
                        <Clock className="w-2.5 h-2.5" />
                        {timeStr}
                      </span>
                    )}
                    {(chat.unreadCount || 0) > 0 && (
                      <span className="rounded-full bg-[#0F766E] min-w-[18px] h-[18px] px-1 text-[10px] font-extrabold text-white tabular-nums inline-flex items-center justify-center">
                        {toLatinDigits(String(chat.unreadCount))}
                      </span>
                    )}
                    {onConversationAction && (
                      <div className="relative" ref={openMenuId === chat.id ? menuRef : undefined}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeleteChatId(null);
                            setOpenMenuId(openMenuId === chat.id ? null : chat.id);
                          }}
                          className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition rounded-lg p-1 hover:bg-slate-200/70 cursor-pointer"
                          title={isAr ? "خيارات" : "Options"}
                          aria-label={isAr ? "خيارات" : "Options"}
                        >
                          <MoreVertical className="w-3.5 h-3.5 text-slate-500" />
                        </button>
                        {openMenuId === chat.id && (
                          <div className="absolute end-0 top-7 z-50 min-w-[175px] rounded-xl border border-[#E2E8F0] bg-white shadow-xl py-1 text-xs">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onConversationAction(chat.id, chat.meta?.isPinned ? "UNPIN" : "PIN");
                                setOpenMenuId(null);
                              }}
                              className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-teal-50 text-[#0F2933] cursor-pointer"
                            >
                              {chat.meta?.isPinned ? (isAr ? "📌 إلغاء التثبيت" : "📌 Unpin") : isAr ? "📌 تثبيت" : "📌 Pin"}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onConversationAction(
                                  chat.id,
                                  chat.meta?.status === "ARCHIVED" ? "UNARCHIVE" : "ARCHIVE"
                                );
                                setOpenMenuId(null);
                              }}
                              className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-teal-50 text-[#0F2933] cursor-pointer"
                            >
                              {chat.meta?.status === "ARCHIVED"
                                ? isAr
                                  ? "فتح الأرشيف"
                                  : "Unarchive"
                                : isAr
                                  ? "أرشفة"
                                  : "Archive"}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onConversationAction(
                                  chat.id,
                                  (chat.unreadCount || 0) > 0 ? "MARK_READ" : "MARK_UNREAD"
                                );
                                setOpenMenuId(null);
                              }}
                              className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-teal-50 text-[#0F2933] cursor-pointer"
                            >
                              {(chat.unreadCount || 0) > 0
                                ? isAr
                                  ? "تحديد كمقروء"
                                  : "Mark Read"
                                : isAr
                                  ? "تحديد كغير مقروء"
                                  : "Mark Unread"}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onConversationAction(
                                  chat.id,
                                  (chat.meta as any)?.isMuted ? "UNMUTE" : "MUTE"
                                );
                                setOpenMenuId(null);
                              }}
                              className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-teal-50 text-[#0F2933] cursor-pointer"
                            >
                              {(chat.meta as any)?.isMuted
                                ? isAr
                                  ? "إلغاء الكتم"
                                  : "Unmute"
                                : isAr
                                  ? "كتم الإشعارات"
                                  : "Mute"}
                            </button>
                            {currentUserIsManager &&
                              (confirmDeleteChatId === chat.id ? (
                                <div className="flex items-center gap-1 px-2 py-1.5 border-t border-slate-100 mt-1">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onConversationAction(chat.id, "DELETE");
                                      setConfirmDeleteChatId(null);
                                      setOpenMenuId(null);
                                    }}
                                    className="flex-1 rounded-md bg-rose-600 text-white py-1 px-2 text-[11px] font-bold hover:bg-rose-700 cursor-pointer"
                                  >
                                    {isAr ? "تأكيد الحذف" : "Confirm"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setConfirmDeleteChatId(null);
                                    }}
                                    className="rounded-md bg-slate-100 text-slate-700 py-1 px-2 text-[11px] font-semibold hover:bg-slate-200 cursor-pointer"
                                  >
                                    {isAr ? "إلغاء" : "Cancel"}
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setConfirmDeleteChatId(chat.id);
                                  }}
                                  className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-rose-50 text-rose-600 cursor-pointer"
                                >
                                  {isAr ? "حذف المحادثة" : "Delete Conversation"}
                                </button>
                              ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Unboxed Phone + Device Meta */}
                <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#64748B] min-w-0">
                  <span className="font-mono tabular-nums truncate" dir="ltr">
                    {toLatinDigits(chat.phone)}
                  </span>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[10px] text-slate-400 truncate">
                    {accountLabelMap.get(chat.accountId) || chat.accountId}
                  </span>
                </div>

                {/* Preview */}
                <p className="mt-1 text-[11px] text-[#475569] line-clamp-1 leading-snug">
                  {toLatinDigits(chat.lastMessagePreview || (isAr ? "بدء محادثة..." : "Started..."))}
                </p>

                {/* Linked Entity + Clean Status/Assignee Metadata */}
                {(chat.clientId || chat.assignedUserName || badgeStatus) && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                    {chat.clientId && chat.entityCode && (
                      <span onClick={(e) => e.stopPropagation()}>
                        <EntityJumpLink
                          entityType={chat.entityType === "candidate" ? "candidate" : "client"}
                          entityId={chat.clientId}
                          label={chat.entityCode}
                        />
                      </span>
                    )}
                    {chat.assignedUserName && (
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
                        <UserCheck className="w-3 h-3 text-[#0F766E]" />
                        {chat.assignedUserName}
                      </span>
                    )}
                    {badgeStatus && (
                      <span className="rounded-md bg-[#F0FDFA] border border-[#0F766E]/20 px-1.5 py-0.5 font-bold text-[#0F766E]">
                        {badgeStatus}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {filteredChats.length === 0 && (
          <div className="p-8 text-center space-y-1.5">
            <div className="text-xs font-bold text-[#0F2933]">
              {isAr ? "لا توجد محادثات مطابقة للتصفية الحالية" : "No matching conversations"}
            </div>
            <p className="text-[11px] text-slate-400">
              {isAr
                ? "جرّب تغيير كلمة البحث أو ابدأ محادثة جديدة من الأعلى"
                : "Try adjusting filters or start a new chat above"}
            </p>
          </div>
        )}

        {filteredChats.length > visibleLimit && (
          <div className="p-2.5 text-center">
            <button
              type="button"
              onClick={() => setVisibleLimit((v) => v + 40)}
              className="rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-1.5 text-xs font-bold text-[#0F766E] hover:bg-teal-50 cursor-pointer"
            >
              {isAr ? "تحميل المزيد" : "Load More"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
