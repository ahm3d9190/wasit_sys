/**
 * WhatsAppTeamPerformancePanel.tsx
 * Batch 2 — Team Performance dashboard for WhatsApp Ops Center
 * Restricted to isAdmin / isOpsManager only
 */
import React, { useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  CheckCircle2,
  Clock,
  MessageCircle,
  RefreshCw,
  StickyNote,
  TrendingUp,
  Users,
} from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { toLatinDigits } from "../../shared/latinDigits.ts";
import { WASIT_UI_CLASSES } from "../../styles/designTokens.ts";
import { BTN_SECONDARY } from "../ui.tsx";

// ── Types ────────────────────────────────────────────────────────────────────

interface AgentMetrics {
  userId: string;
  displayName: string;
  role: string;
  assignedChats: number;
  resolvedChats: number;
  pendingChats: number;
  avgFirstResponseMinutes: number | null;
  completedTasks: number;
  overdueTasks: number;
  totalTasks: number;
  internalNotesCount: number;
}

interface TeamPerformanceData {
  period: string;
  agents: AgentMetrics[];
  totals: Omit<AgentMetrics, "userId" | "displayName" | "role">;
}

interface Props {
  isAr: boolean;
  onToast: (type: "success" | "error" | "info", msg: string) => void;
  isAdmin?: boolean;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const fmtMinutes = (mins: number | null, isAr: boolean): string => {
  if (mins === null) return "—";
  if (mins < 60) return `${toLatinDigits(String(Math.round(mins)))}${isAr ? " د" : "m"}`;
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return `${toLatinDigits(String(h))}${isAr ? "س" : "h"} ${toLatinDigits(String(m))}${isAr ? "د" : "m"}`;
};

const resolutionRate = (resolved: number, assigned: number): string => {
  if (assigned === 0) return "—";
  return `${toLatinDigits(String(Math.round((resolved / assigned) * 100)))}%`;
};

const taskCompletion = (completed: number, total: number): string => {
  if (total === 0) return "—";
  return `${toLatinDigits(String(Math.round((completed / total) * 100)))}%`;
};

// ── Metric card ───────────────────────────────────────────────────────────────

const MetricCard: React.FC<{
  icon: React.FC<{ className?: string; style?: React.CSSProperties }>;
  label: string;
  value: string | number;
  color?: string;
}> = ({ icon: Icon, label, value, color = "#0F766E" }) => (
  <div className={`${WASIT_UI_CLASSES.card} p-4 flex items-start gap-3`}>
    <div className="p-2 rounded-lg flex-shrink-0" style={{ backgroundColor: `${color}18` }}>
      <Icon className="w-4 h-4" style={{ color }} />
    </div>
    <div>
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-lg font-extrabold text-[#0F2933]">{toLatinDigits(String(value))}</p>
    </div>
  </div>
);

// ── Component ─────────────────────────────────────────────────────────────────

export const WhatsAppTeamPerformancePanel: React.FC<Props> = ({ isAr, onToast, isAdmin }) => {
  const [data, setData] = useState<TeamPerformanceData | null>(null);
  const [loading, setLoading] = useState(true);

  const ar = (a: string, b: string) => (isAr ? a : b);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        period?: string;
        agents?: AgentMetrics[];
        totals?: TeamPerformanceData["totals"];
        members?: Array<{
          userId: string;
          fullName: string;
          assignedChats: number;
          resolvedChats: number;
          pendingChats: number;
          completedTasks: number;
          overdueTasks: number;
          totalTasks: number;
          internalNotesCount: number;
        }>;
      }>("/whatsapp/ops/team-performance");
      if (res.agents && res.totals) {
        setData({ period: res.period || "Live", agents: res.agents, totals: res.totals });
      } else {
        const list: AgentMetrics[] = (res.members || []).map((m) => ({
          userId: m.userId,
          displayName: m.fullName,
          role: isAr ? "عضو فريق" : "Team Member",
          assignedChats: m.assignedChats || 0,
          resolvedChats: m.resolvedChats || 0,
          pendingChats: m.pendingChats || 0,
          avgFirstResponseMinutes: null,
          completedTasks: m.completedTasks || 0,
          overdueTasks: m.overdueTasks || 0,
          totalTasks: m.totalTasks || 0,
          internalNotesCount: m.internalNotesCount || 0,
        }));
        const totals = list.reduce(
          (acc, a) => ({
            assignedChats: acc.assignedChats + a.assignedChats,
            resolvedChats: acc.resolvedChats + a.resolvedChats,
            pendingChats: acc.pendingChats + a.pendingChats,
            avgFirstResponseMinutes: null,
            completedTasks: acc.completedTasks + a.completedTasks,
            overdueTasks: acc.overdueTasks + a.overdueTasks,
            totalTasks: acc.totalTasks + a.totalTasks,
            internalNotesCount: acc.internalNotesCount + a.internalNotesCount,
          }),
          {
            assignedChats: 0,
            resolvedChats: 0,
            pendingChats: 0,
            avgFirstResponseMinutes: null as number | null,
            completedTasks: 0,
            overdueTasks: 0,
            totalTasks: 0,
            internalNotesCount: 0,
          }
        );
        setData({ period: isAr ? "فوري" : "Live", agents: list, totals });
      }
    } catch (e) {
      onToast("error", (e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [isAr, onToast]);

  useEffect(() => { void load(); }, [load]);

  // ── Access guard ───────────────────────────────────────────────────────────

  if (!isAdmin) {
    return (
      <div className={`${WASIT_UI_CLASSES.card} p-10 text-center`}>
        <BarChart3 className="w-10 h-10 text-slate-200 mx-auto mb-2" />
        <p className="text-sm font-bold text-slate-500">
          {ar("هذا القسم مخصص للمديرين فقط", "This section is for managers only")}
        </p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-48 gap-2 text-slate-400">
        <RefreshCw className="w-5 h-5 animate-spin" />
        <span>{ar("جار التحميل...", "Loading...")}</span>
      </div>
    );
  }

  if (!data) return null;

  const { agents, totals } = data;

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className={`flex flex-col gap-5 ${isAr ? "font-arabic" : ""}`} dir={isAr ? "rtl" : "ltr"}>
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <TrendingUp className="w-5 h-5 text-[#0F766E]" />
          <h2 className="text-base font-extrabold text-[#0F2933]">
            {ar("أداء الفريق — واتساب", "Team Performance — WhatsApp")}
          </h2>
          {data.period && (
            <span className="text-xs bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full">{data.period}</span>
          )}
        </div>
        <button className={BTN_SECONDARY} onClick={() => void load()}>
          <RefreshCw className="w-3.5 h-3.5" />
          {ar("تحديث", "Refresh")}
        </button>
      </div>

      {/* KPI summary cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <MetricCard
          icon={MessageCircle}
          label={ar("إجمالي المحادثات المُسنّدة", "Total Assigned Chats")}
          value={totals.assignedChats}
          color="#0F766E"
        />
        <MetricCard
          icon={CheckCircle2}
          label={ar("محادثات مُغلقة", "Resolved Chats")}
          value={totals.resolvedChats}
          color="#16a34a"
        />
        <MetricCard
          icon={Clock}
          label={ar("مهام متأخرة", "Overdue Tasks")}
          value={totals.overdueTasks}
          color="#dc2626"
        />
        <MetricCard
          icon={StickyNote}
          label={ar("ملاحظات داخلية", "Internal Notes")}
          value={totals.internalNotesCount}
          color="#C9A227"
        />
      </div>

      {/* Per-agent table */}
      <div className={`${WASIT_UI_CLASSES.card} overflow-hidden`}>
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-[#0F2933] text-white">
              <th className="px-3 py-2.5 text-start font-bold">{ar("الموظف", "Agent")}</th>
              <th className="px-3 py-2.5 text-start font-bold">{ar("الدور", "Role")}</th>
              <th className="px-3 py-2.5 text-center font-bold">{ar("محادثات مُسنّدة", "Assigned")}</th>
              <th className="px-3 py-2.5 text-center font-bold">{ar("مُغلقة", "Resolved")}</th>
              <th className="px-3 py-2.5 text-center font-bold">{ar("معدل الإغلاق", "Res. Rate")}</th>
              <th className="px-3 py-2.5 text-center font-bold">{ar("متوسط الرد", "Avg. Reply")}</th>
              <th className="px-3 py-2.5 text-center font-bold">{ar("مهام مكتملة", "Tasks Done")}</th>
              <th className="px-3 py-2.5 text-center font-bold">{ar("متأخرة", "Overdue")}</th>
              <th className="px-3 py-2.5 text-center font-bold">{ar("إنجاز المهام", "Task %")}</th>
              <th className="px-3 py-2.5 text-center font-bold">{ar("ملاحظات", "Notes")}</th>
            </tr>
          </thead>
          <tbody>
            {agents.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-3 py-8 text-center text-slate-400">
                  {ar("لا توجد بيانات للفترة المحددة", "No data for the selected period")}
                </td>
              </tr>
            ) : (
              agents.map((agent, idx) => {
                const rate = agent.resolvedChats / Math.max(agent.assignedChats, 1);
                const rateColor = rate >= 0.8 ? "#16a34a" : rate >= 0.5 ? "#C9A227" : "#dc2626";
                const taskRate = agent.completedTasks / Math.max(agent.totalTasks, 1);
                const taskColor = taskRate >= 0.8 ? "#16a34a" : taskRate >= 0.5 ? "#C9A227" : "#dc2626";

                return (
                  <tr
                    key={agent.userId}
                    className={`border-b border-[#E2E8F0] hover:bg-teal-50/50 transition-colors
                      ${idx % 2 === 0 ? "bg-white" : "bg-slate-50"}`}
                  >
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-full bg-[#0F766E]/10 flex items-center justify-center flex-shrink-0">
                          <Users className="w-3.5 h-3.5 text-[#0F766E]" />
                        </div>
                        <span className="font-semibold text-[#0F2933]">{agent.displayName}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-500">{agent.role}</td>
                    <td className="px-3 py-2.5 text-center font-bold">{toLatinDigits(String(agent.assignedChats))}</td>
                    <td className="px-3 py-2.5 text-center text-green-700 font-bold">{toLatinDigits(String(agent.resolvedChats))}</td>
                    <td className="px-3 py-2.5 text-center font-bold" style={{ color: rateColor }}>
                      {resolutionRate(agent.resolvedChats, agent.assignedChats)}
                    </td>
                    <td className="px-3 py-2.5 text-center text-slate-600">
                      {fmtMinutes(agent.avgFirstResponseMinutes, isAr)}
                    </td>
                    <td className="px-3 py-2.5 text-center text-[#0F766E] font-bold">{toLatinDigits(String(agent.completedTasks))}</td>
                    <td className="px-3 py-2.5 text-center text-red-600 font-bold">{toLatinDigits(String(agent.overdueTasks))}</td>
                    <td className="px-3 py-2.5 text-center font-bold" style={{ color: taskColor }}>
                      {taskCompletion(agent.completedTasks, agent.totalTasks)}
                    </td>
                    <td className="px-3 py-2.5 text-center text-slate-500">{toLatinDigits(String(agent.internalNotesCount))}</td>
                  </tr>
                );
              })
            )}
          </tbody>
          {/* Totals row */}
          {agents.length > 0 && (
            <tfoot>
              <tr className="bg-[#0F2933]/5 font-bold border-t-2 border-[#0F2933]">
                <td className="px-3 py-2.5 text-[#0F2933]" colSpan={2}>{ar("الإجمالي", "Total")}</td>
                <td className="px-3 py-2.5 text-center text-[#0F2933]">{toLatinDigits(String(totals.assignedChats))}</td>
                <td className="px-3 py-2.5 text-center text-green-700">{toLatinDigits(String(totals.resolvedChats))}</td>
                <td className="px-3 py-2.5 text-center text-[#0F2933]">
                  {resolutionRate(totals.resolvedChats, totals.assignedChats)}
                </td>
                <td className="px-3 py-2.5 text-center text-slate-600">—</td>
                <td className="px-3 py-2.5 text-center text-[#0F766E]">{toLatinDigits(String(totals.completedTasks))}</td>
                <td className="px-3 py-2.5 text-center text-red-600">{toLatinDigits(String(totals.overdueTasks))}</td>
                <td className="px-3 py-2.5 text-center text-[#0F2933]">
                  {taskCompletion(totals.completedTasks, totals.totalTasks)}
                </td>
                <td className="px-3 py-2.5 text-center text-slate-600">{toLatinDigits(String(totals.internalNotesCount))}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
};

