import React, { useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Coins,
  FileWarning,
  Inbox,
  Megaphone,
  MessageSquare,
  UserCheck,
  UserX,
} from "lucide-react";
import { toLatinDigits } from "../../shared/latinDigits.ts";
import { WASIT_UI_CLASSES } from "../../styles/designTokens.ts";
import type { OpsKpiCounters, OpsTabKey } from "./types.ts";

interface WhatsAppKpiHeaderProps {
  kpi: OpsKpiCounters;
  activeTab: OpsTabKey;
  onSelectTab: (tab: OpsTabKey) => void;
  isAr: boolean;
  canViewFinance?: boolean;
}

export function WhatsAppKpiHeader({
  kpi,
  activeTab,
  onSelectTab,
  isAr,
  canViewFinance = true,
}: WhatsAppKpiHeaderProps) {
  const [expanded, setExpanded] = useState(false);

  const fmt = (n: number) => toLatinDigits(String(n));

  const primaryKpis = [
    {
      label: isAr ? "المحادثات النشطة" : "Active Chats",
      value: fmt(kpi.activeConversations),
      icon: MessageSquare,
      tone: "text-[#0F766E] bg-teal-50 border-teal-200",
      onClick: () => onSelectTab("inbox"),
    },
    {
      label: isAr ? "رسائل غير مقروءة" : "Unread",
      value: fmt(kpi.unread),
      icon: Inbox,
      tone: kpi.unread > 0 ? "text-amber-800 bg-amber-50 border-amber-200" : "text-slate-600 bg-slate-50 border-[#E2E8F0]",
      onClick: () => onSelectTab("inbox"),
    },
    {
      label: isAr ? "غير مسندة" : "Unassigned",
      value: fmt(kpi.unassigned),
      icon: UserX,
      tone: kpi.unassigned > 0 ? "text-amber-800 bg-amber-50 border-amber-200" : "text-slate-600 bg-slate-50 border-[#E2E8F0]",
      onClick: () => onSelectTab("inbox"),
    },
    {
      label: isAr ? "متأخرة (SLA)" : "Overdue",
      value: fmt(kpi.overdue),
      icon: AlertTriangle,
      tone: kpi.overdue > 0 ? "text-rose-700 bg-rose-50 border-rose-200" : "text-slate-600 bg-slate-50 border-[#E2E8F0]",
      onClick: () => onSelectTab("inbox"),
    },
  ];

  const extraKpis = [
    ...(canViewFinance
      ? [
          {
            label: isAr ? "إجمالي المديونين" : "Debtors",
            value: fmt(kpi.totalDebtors),
            icon: Coins,
            tone: "text-[#0F2933] bg-slate-50 border-[#E2E8F0]",
            onClick: () => onSelectTab("debtors"),
          },
        ]
      : []),
    {
      label: isAr ? "مقابلات قادمة (48س)" : "Upcoming Interviews",
      value: fmt(kpi.upcomingInterviews),
      icon: CalendarClock,
      tone: "text-[#0F766E] bg-teal-50 border-teal-200",
      onClick: () => onSelectTab("candidates"),
    },
    {
      label: isAr ? "طلبات غير مكتملة" : "Incomplete Requests",
      value: fmt(kpi.incompleteRequests),
      icon: FileWarning,
      tone: "text-amber-800 bg-amber-50 border-amber-200",
      onClick: () => onSelectTab("incomplete"),
    },
    {
      label: isAr ? "مهام متأخرة" : "Overdue Tasks",
      value: fmt(kpi.tasksOverdue),
      icon: CheckSquare,
      tone: kpi.tasksOverdue > 0 ? "text-rose-700 bg-rose-50 border-rose-200" : "text-slate-600 bg-slate-50 border-[#E2E8F0]",
      onClick: () => onSelectTab("tasks"),
    },
  ];

  const tabs: Array<{ key: OpsTabKey; label: string; count: number; icon: React.ComponentType<{ className?: string }> }> = [
    {
      key: "inbox",
      label: isAr ? "المحادثات" : "Inbox",
      count: kpi.activeConversations,
      icon: MessageSquare,
    },
    ...(canViewFinance
      ? [
          {
            key: "debtors" as OpsTabKey,
            label: isAr ? "المديونون والتحصيل" : "Debtors & Collection",
            count: kpi.totalDebtors,
            icon: Coins,
          },
        ]
      : []),
    {
      key: "candidates",
      label: isAr ? "متابعة المرشحين" : "Candidates",
      count: kpi.upcomingInterviews,
      icon: UserCheck,
    },
    {
      key: "incomplete",
      label: isAr ? "الطلبات غير المكتملة" : "Incomplete Requests",
      count: kpi.incompleteRequests,
      icon: FileWarning,
    },
    {
      key: "tasks",
      label: isAr ? "المتابعات والمهام" : "Follow-ups & Tasks",
      count: kpi.tasksOverdue,
      icon: CheckSquare,
    },
    {
      key: "bulk",
      label: isAr ? "الإرسال الجماعي" : "Bulk Messaging",
      count: 0,
      icon: Megaphone,
    },
  ];

  return (
    <div className="space-y-2.5">
      {/* Compact Collapsible KPI Strip */}
      <div className={`${WASIT_UI_CLASSES.card} px-3 py-2`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            {(expanded ? [...primaryKpis, ...extraKpis] : primaryKpis).map((item, idx) => {
              const Icon = item.icon;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={item.onClick}
                  className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs transition hover:opacity-90 ${item.tone}`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="font-semibold">{item.label}:</span>
                  <span className="font-extrabold tabular-nums">{item.value}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-[11px] font-bold text-[#0F2933] hover:bg-teal-50/70"
          >
            {expanded ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>{isAr ? "طي" : "Collapse"}</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>{isAr ? "عرض المزيد" : "Show More"}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* 6 Primary Operational Tabs with Live RBAC Counters */}
      <div className="flex flex-wrap items-center gap-1.5">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => onSelectTab(tab.key)}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                isActive ? WASIT_UI_CLASSES.tabActive : WASIT_UI_CLASSES.tabInactive
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
              {tab.count > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums ${
                    isActive
                      ? "bg-white/20 text-white"
                      : "bg-teal-50 text-[#0F766E] border border-teal-200"
                  }`}
                >
                  {fmt(tab.count)}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

