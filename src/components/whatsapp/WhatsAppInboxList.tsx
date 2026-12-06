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
import { WASIT_UI_CLASSES } from "../../styles/designTokens.ts";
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
  onConversationAction?: (chatId: string, action: "PIN"|"UNPIN"|"ARCHIVE"|"UNARCHIVE"|"MARK_UNREAD"|"MARK_READ"|"MUTE"|"UNMUTE"|"DELETE") => void;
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
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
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
      // Pinned always first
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
    { key: "PINNED", label: isAr ? "📌 المثبتة" : "📌 Pinned" },
    { key: "STARRED", label: isAr ? "⭐ المميزة" : "⭐ Starred" },
  ];

  const priorityDot = (p?: string) => {
    if (p === "URGENT") return "bg-rose-600";
    if (p === "HIGH") return "bg-amber-500";
    if (p === "LOW") return "bg-slate-300";
    return "bg-[#0F766E]";
  };

  return (
    <section className={`${WASIT_UI_CLASSES.card} flex flex-col overflow-hidden h-full`}>
      <div className={`${WASIT_UI_CLASSES.cardHeader} space-y-2`}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-extrabold text-[#0F2933]">
            {isAr ? "صندوق المحادثات المشترك" : "Shared Team Inbox"}{" "}
            <span className="text-[11px] font-bold text-[#0F766E] tabular-nums">
              ({toLatinDigits(String(filteredChats.length))})
            </span>
          </h3>
          <button
            type="button"
            onClick={onOpenNewChat}
            className="inline-flex items-center gap-1 rounded-lg bg-[#0F766E] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#115E59]"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>{isAr ? "محادثة جديدة" : "New Chat"}</span>
          </button>
        </div>

        {/* Search + Sort */}
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute start-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                isAr ? "بحث بالاسم، الجوال، REQ-، CND-..." : "Search name, phone, code..."
              }
              className="w-full rounded-lg border border-[#E2E8F0] bg-white ps-8 pe-2.5 py-1.5 text-xs focus:border-[#0F766E] focus:outline-none"
            />
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as InboxSortKey)}
            className="rounded-lg border border-[#E2E8F0] bg-white px-2 py-1.5 text-[11px] font-bold text-[#0F2933]"
          >
            <option value="RECENT">{isAr ? "الأحدث" : "Recent"}</option>
            <option value="UNREAD_FIRST">{isAr ? "غير المقروء أولاً" : "Unread first"}</option>
            <option value="PRIORITY">{isAr ? "الأعلى أولوية" : "Priority"}</option>
            <option value="OVERDUE_FIRST">{isAr ? "المتأخر أولاً" : "Overdue"}</option>
            <option value="OLDEST_WAITING">{isAr ? "الأقدم انتظاراً" : "Oldest"}</option>
          </select>
        </div>

        {/* Filter pills */}
        <div className="flex flex-wrap gap-1">
          {filterButtons.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold transition ${
                filter === f.key ? WASIT_UI_CLASSES.pillActive : WASIT_UI_CLASSES.pillInactive
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Chat rows */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#E2E8F0]">
        {filteredChats.slice(0, visibleLimit).map((chat) => {
          const isActive = chat.id === activeChatId;
          const displayName = chat.clientName || chat.displayName || chat.phone;
          const timeStr = chat.lastMessageAt
            ? toLatinDigits(
                new Date(chat.lastMessageAt).toLocaleTimeString("en-GB", {
                  hour: "2-digit",
                  minute: "2-digit",
                })
              )
            : "";

          return (
            <div
              key={chat.id}
              onClick={() => onSelectChat(chat.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") onSelectChat(chat.id);
              }}
              className={`cursor-pointer p-3 transition group relative ${
                isActive
                  ? "bg-teal-50/75 border-s-4 border-[#0F766E]"
                  : "hover:bg-[#F8FAFC]"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`h-2 w-2 rounded-full shrink-0 ${priorityDot(chat.meta?.priority)}`}
                  />
                  <span className="text-xs font-extrabold text-[#0F2933] truncate">
                    {chat.meta?.isPinned && <span className="text-[#C9A227] me-0.5">📌</span>}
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
                    <span className="rounded-full bg-[#0F766E] px-1.5 py-0.5 text-[10px] font-extrabold text-white tabular-nums">
                      {toLatinDigits(String(chat.unreadCount))}
                    </span>
                  )}
                  {onConversationAction && (
                    <div className="relative" ref={openMenuId === chat.id ? menuRef : undefined}>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setOpenMenuId(openMenuId === chat.id ? null : chat.id); }}
                        className="opacity-0 group-hover:opacity-100 transition rounded p-0.5 hover:bg-slate-200"
                        title={isAr ? "خيارات" : "Options"}
                      >
                        <MoreVertical className="w-3.5 h-3.5 text-slate-500" />
                      </button>
                      {openMenuId === chat.id && (
                        <div className="absolute end-0 top-5 z-50 min-w-[160px] rounded-xl border border-[#E2E8F0] bg-white shadow-xl py-1 text-xs">
                          <button type="button" onClick={(e) => { e.stopPropagation(); onConversationAction(chat.id, chat.meta?.isPinned ? "UNPIN" : "PIN"); setOpenMenuId(null); }} className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-teal-50 text-[#0F2933]">
                            {chat.meta?.isPinned ? (isAr ? "📌 إلغاء التثبيت" : "📌 Unpin") : (isAr ? "📌 تثبيت" : "📌 Pin")}
                          </button>
                          <button type="button" onClick={(e) => { e.stopPropagation(); onConversationAction(chat.id, chat.meta?.status === "ARCHIVED" ? "UNARCHIVE" : "ARCHIVE"); setOpenMenuId(null); }} className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-teal-50 text-[#0F2933]">
                            {chat.meta?.status === "ARCHIVED" ? (isAr ? "فتح الأرشيف" : "Unarchive") : (isAr ? "أرشفة" : "Archive")}
                          </button>
                          <button type="button" onClick={(e) => { e.stopPropagation(); onConversationAction(chat.id, (chat.unreadCount || 0) > 0 ? "MARK_READ" : "MARK_UNREAD"); setOpenMenuId(null); }} className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-teal-50 text-[#0F2933]">
                            {(chat.unreadCount || 0) > 0 ? (isAr ? "تحديد كمقروء" : "Mark Read") : (isAr ? "تحديد كغير مقروء" : "Mark Unread")}
                          </button>
                          <button type="button" onClick={(e) => { e.stopPropagation(); onConversationAction(chat.id, (chat.meta as any)?.isMuted ? "UNMUTE" : "MUTE"); setOpenMenuId(null); }} className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-teal-50 text-[#0F2933]">
                            {(chat.meta as any)?.isMuted ? (isAr ? "إلغاء الكتم" : "Unmute") : (isAr ? "كتم الإشعارات" : "Mute")}
                          </button>
                          {currentUserIsManager && (
                            <button type="button" onClick={(e) => { e.stopPropagation(); if (confirm(isAr ? "هل تريد حذف هذه المحادثة؟" : "Delete this conversation?")) { onConversationAction(chat.id, "DELETE"); setOpenMenuId(null); } }} className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-rose-50 text-rose-600">
                              {isAr ? "حذف المحادثة" : "Delete Conversation"}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                <span className="font-mono tabular-nums truncate" dir="ltr">
                  {toLatinDigits(chat.phone)}
                </span>
                <span className="text-[10px] text-slate-400 truncate">
                  {accountLabelMap.get(chat.accountId) || chat.accountId}
                </span>
              </div>

              <p className="mt-1 text-[11px] text-slate-600 line-clamp-1">
                {toLatinDigits(chat.lastMessagePreview || (isAr ? "بدء محادثة..." : "Started..."))}
              </p>

              <div className="mt-1.5 flex flex-wrap items-center gap-1">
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
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                    <UserCheck className="w-2.5 h-2.5 text-[#0F766E]" />
                    {chat.assignedUserName}
                  </span>
                )}
                {chat.meta?.status && chat.meta.status !== "NEW" && (
                  <span className="rounded-full bg-teal-50 border border-teal-200 px-1.5 py-0.5 text-[10px] font-bold text-[#0F766E]">
                    {chat.meta.status === "IN_PROGRESS"
                      ? isAr ? "قيد المتابعة" : "In Progress"
                      : chat.meta.status === "WAITING_CUSTOMER"
                        ? isAr ? "بانتظار العميل" : "Waiting Client"
                        : chat.meta.status === "WAITING_EMPLOYEE"
                          ? isAr ? "بانتظار الموظف" : "Waiting Staff"
                          : chat.meta.status === "RESOLVED"
                            ? isAr ? "مكتملة" : "Resolved"
                            : isAr ? "مؤرشفة" : "Archived"}
                  </span>
                )}
              </div>
            </div>
          );
        })}

        {filteredChats.length === 0 && (
          <div className="p-8 text-center text-xs text-slate-400">
            {isAr ? "لا توجد محادثات مطابقة للتصفية الحالية" : "No matching conversations"}
          </div>
        )}

        {filteredChats.length > visibleLimit && (
          <div className="p-2 text-center">
            <button
              type="button"
              onClick={() => setVisibleLimit((v) => v + 40)}
              className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-1 text-xs font-bold text-[#0F766E] hover:bg-teal-50"
            >
              {isAr ? "تحميل المزيد" : "Load More"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

