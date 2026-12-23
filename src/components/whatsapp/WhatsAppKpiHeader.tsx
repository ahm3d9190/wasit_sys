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
  MessageCircle,
  MessageSquare,
  UserCheck,
  UserX,
} from "lucide-react";
import { toLatinDigits } from "../../shared/latinDigits.ts";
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
      accentBar: "bg-[#0F766E]",
      iconWrap: "bg-[#F0FDFA] text-[#0F766E] border-[#0F766E]/20",
      valueTone: "text-[#0F2933]",
      onClick: () => onSelectTab("inbox"),
    },
    {
      label: isAr ? "رسائل غير مقروءة" : "Unread",
      value: fmt(kpi.unread),
      icon: Inbox,
      accentBar: kpi.unread > 0 ? "bg-amber-500" : "bg-slate-300",
      iconWrap:
        kpi.unread > 0
          ? "bg-amber-50 text-amber-700 border-amber-200"
          : "bg-slate-100 text-slate-500 border-slate-200",
      valueTone: kpi.unread > 0 ? "text-amber-800" : "text-[#0F2933]",
      onClick: () => onSelectTab("inbox"),
    },
    {
      label: isAr ? "غير مسندة" : "Unassigned",
      value: fmt(kpi.unassigned),
      icon: UserX,
      accentBar: kpi.unassigned > 0 ? "bg-amber-500" : "bg-slate-300",
      iconWrap:
        kpi.unassigned > 0
          ? "bg-amber-50 text-amber-700 border-amber-200"
          : "bg-slate-100 text-slate-500 border-slate-200",
      valueTone: kpi.unassigned > 0 ? "text-amber-800" : "text-[#0F2933]",
      onClick: () => onSelectTab("inbox"),
    },
    {
      label: isAr ? "متأخرة (SLA)" : "Overdue SLA",
      value: fmt(kpi.overdue),
      icon: AlertTriangle,
      accentBar: kpi.overdue > 0 ? "bg-rose-600" : "bg-slate-300",
      iconWrap:
        kpi.overdue > 0
          ? "bg-rose-50 text-rose-600 border-rose-200"
          : "bg-slate-100 text-slate-500 border-slate-200",
      valueTone: kpi.overdue > 0 ? "text-rose-700" : "text-[#0F2933]",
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
            accentBar: "bg-[#0F2933]",
            iconWrap: "bg-slate-100 text-[#0F2933] border-slate-200",
            valueTone: "text-[#0F2933]",
            onClick: () => onSelectTab("debtors"),
          },
        ]
      : []),
    {
      label: isAr ? "مقابلات قادمة (48س)" : "Upcoming (48h)",
      value: fmt(kpi.upcomingInterviews),
      icon: CalendarClock,
      accentBar: "bg-[#0F766E]",
      iconWrap: "bg-[#F0FDFA] text-[#0F766E] border-[#0F766E]/20",
      valueTone: "text-[#0F766E]",
      onClick: () => onSelectTab("candidates"),
    },
    {
      label: isAr ? "طلبات غير مكتملة" : "Incomplete Requests",
      value: fmt(kpi.incompleteRequests),
      icon: FileWarning,
      accentBar: kpi.incompleteRequests > 0 ? "bg-[#C9A227]" : "bg-slate-300",
      iconWrap: "bg-amber-50 text-[#92400E] border-[#C9A227]/30",
      valueTone: "text-[#92400E]",
      onClick: () => onSelectTab("incomplete"),
    },
    {
      label: isAr ? "مهام متأخرة" : "Overdue Tasks",
      value: fmt(kpi.tasksOverdue),
      icon: CheckSquare,
      accentBar: kpi.tasksOverdue > 0 ? "bg-rose-600" : "bg-slate-300",
      iconWrap:
        kpi.tasksOverdue > 0
          ? "bg-rose-50 text-rose-600 border-rose-200"
          : "bg-slate-100 text-slate-500 border-slate-200",
      valueTone: kpi.tasksOverdue > 0 ? "text-rose-700" : "text-[#0F2933]",
      onClick: () => onSelectTab("tasks"),
    },
  ];

  const tabs: Array<{
    key: OpsTabKey;
    label: string;
    count: number;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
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

  const visibleKpis = expanded ? [...primaryKpis, ...extraKpis] : primaryKpis;

  return (
    <div className="rounded-2xl border border-[#E2E8F0] bg-white shadow-xs overflow-hidden">
      {/* Top Workspace Title & KPI Toggle */}
      <div className="px-3.5 sm:px-4 py-2.5 border-b border-[#E2E8F0] bg-gradient-to-l from-[#F8FAFC] to-white flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0 shadow-xs">
            <MessageCircle className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-extrabold text-[#0F2933] truncate leading-tight">
              {isAr ? "مركز عمليات واتساب الموحّد" : "Unified WhatsApp Operations Center"}
            </h2>
            <p className="text-[11px] text-[#64748B] truncate hidden sm:block">
              {isAr
                ? "إدارة المحادثات الفورية، تحصيل العملاء، ومتابعة المرشحين من محطة واحدة"
                : "Real-time inbox, client collection, and candidate coordination"}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-1.5 min-h-[34px] text-[11px] font-bold text-[#0F2933] hover:border-[#0F766E]/40 hover:bg-[#F0FDFA]/70 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          {expanded ? (
            <>
              <ChevronUp className="w-3.5 h-3.5 text-[#0F766E]" />
              <span>{isAr ? "إخفاء المؤشرات الإضافية" : "Less Metrics"}</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5 text-[#0F766E]" />
              <span>{isAr ? "مؤشرات إضافية" : "More Metrics"}</span>
            </>
          )}
        </button>
      </div>

      {/* Structured Responsive KPI Metric Grid */}
      <div className="p-3 grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-white">
        {visibleKpis.map((item, idx) => {
          const Icon = item.icon;
          return (
            <button
              key={idx}
              type="button"
              onClick={item.onClick}
              className="group relative overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/70 hover:bg-white hover:border-[#0F766E]/40 px-3 py-2.5 text-start transition-all cursor-pointer flex items-center justify-between gap-2 min-w-0"
            >
              <span
                aria-hidden="true"
                className={`absolute inset-y-2 start-0 w-1 rounded-e-full ${item.accentBar}`}
              />
              <div className="min-w-0 ps-2">
                <div className={`text-base sm:text-lg font-extrabold tabular-nums leading-none ${item.valueTone}`}>
                  {item.value}
                </div>
                <div className="mt-1 text-[11px] font-semibold text-[#64748B] truncate">
                  {item.label}
                </div>
              </div>
              <div
                className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 transition-transform group-hover:scale-105 ${item.iconWrap}`}
              >
                <Icon className="w-4 h-4" />
              </div>
            </button>
          );
        })}
      </div>

      {/* 6 Primary Operational Tabs */}
      <div className="px-3 py-2 bg-[#F8FAFC] border-t border-[#E2E8F0] flex items-center gap-1.5 overflow-x-auto flex-nowrap">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => onSelectTab(tab.key)}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 min-h-[38px] text-xs font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? "bg-[#0F766E] text-white shadow-sm"
                  : "bg-white text-[#475569] border border-[#E2E8F0] hover:border-[#0F766E]/40 hover:text-[#0F2933]"
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
              {tab.count > 0 && (
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums ${
                    isActive
                      ? "bg-white/20 text-white"
                      : "bg-[#F0FDFA] text-[#0F766E] border border-[#0F766E]/20"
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
