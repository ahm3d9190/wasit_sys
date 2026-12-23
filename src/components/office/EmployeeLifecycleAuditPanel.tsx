import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Clock, ExternalLink, Lock, RefreshCw } from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { formatFinanceDateTime } from "../../lib/financeSmartFilter.ts";
import { useI18n } from "../../i18n.tsx";

interface EmployeeTaskItem {
  id: string;
  code: string;
  titleAr: string;
  module: string;
  stage: "STARTED" | "IN_PROGRESS" | "COMPLETED" | "DELAYED" | "CANCELLED";
  startedAt: string;
  completedAt: string | null;
  durationMinutes: number | null;
  targetSection: "requests" | "procedures" | "interviews" | "candidates";
  targetCode: string;
  linkedPartyName: string | null;
}

interface EmployeeTasksResponse {
  employee: { id: string; fullName: string; email: string };
  summary: {
    totalCount: number;
    completedCount: number;
    inProgressCount: number;
    delayedCount: number;
    avgDurationMinutes: number;
  };
  tasks: EmployeeTaskItem[];
}

function fmtDuration(mins: number | null) {
  if (!mins || mins <= 0) return "—";
  if (mins < 60) return `${mins} دقيقة`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} ساعة`;
  return `${Math.round(hrs / 24)} يوم`;
}

export function EmployeeLifecycleAuditPanel({
  employeeId,
  onNavigate,
}: {
  employeeId: string;
  onNavigate?: (section: any, filter?: any) => void;
}) {
  const { t } = useI18n();
  const [data, setData] = useState<EmployeeTasksResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);

  const load = useCallback(async () => {
    if (!employeeId) return;
    setLoading(true);
    setForbidden(false);
    try {
      const res = await apiRequest<EmployeeTasksResponse>(`/audit-logs/employee-tasks/${employeeId}`);
      setData(res);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("403") || msg.includes("صلاحية") || msg.includes("logs:employee_tasks:view")) {
        setForbidden(true);
      }
    } finally {
      setLoading(false);
    }
  }, [employeeId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (forbidden) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 text-xs font-semibold text-amber-900 flex items-center gap-2">
        <Lock className="w-4 h-4 shrink-0" />
        <span>{t("عرض سجل مهام الموظفين وتقييم الأداء يتطلب صلاحية logs:employee_tasks:view.", "Requires logs:employee_tasks:view permission.")}</span>
      </div>
    );
  }

  const s = data?.summary;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-black text-slate-800">{t("تقييم الأداء ودورة حياة المهام", "Task Lifecycle & Performance KPIs")}</h4>
        <button
          type="button"
          onClick={() => void load()}
          className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
          <p className="text-[11px] text-emerald-800 font-semibold">{t("المهام المكتملة", "Completed")}</p>
          <p className="text-lg font-black text-emerald-700 mt-0.5">{s?.completedCount ?? 0}</p>
        </div>
        <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3">
          <p className="text-[11px] text-sky-800 font-semibold">{t("قيد التنفيذ", "In Progress")}</p>
          <p className="text-lg font-black text-sky-700 mt-0.5">{s?.inProgressCount ?? 0}</p>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3">
          <p className="text-[11px] text-rose-800 font-semibold">{t("المتأخرة", "Delayed")}</p>
          <p className="text-lg font-black text-rose-700 mt-0.5">{s?.delayedCount ?? 0}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] text-slate-600 font-semibold">{t("متوسط زمن الإنجاز", "Avg Duration")}</p>
          <p className="text-sm font-black text-[#167D83] mt-1">{fmtDuration(s?.avgDurationMinutes || null)}</p>
        </div>
      </div>

      <div className="space-y-2 max-h-[300px] overflow-y-auto">
        {(data?.tasks || []).length === 0 ? (
          <div className="p-5 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
            {t("لا توجد مهام مسندة لهذا الموظف بعد.", "No assigned tasks found for this employee.")}
          </div>
        ) : (
          (data?.tasks || []).map((task) => (
            <div key={task.id} className="rounded-xl border border-slate-200 bg-white p-3 text-xs flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-bold text-slate-900">{task.titleAr}</span>
                  {task.linkedPartyName && (
                    <span className="text-[11px] text-slate-500">· {task.linkedPartyName}</span>
                  )}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-2" dir="ltr">
                  <span>{t("البداية:", "Start:")} {formatFinanceDateTime(task.startedAt)}</span>
                  {task.completedAt && <span>{t("الإنجاز:", "End:")} {formatFinanceDateTime(task.completedAt)}</span>}
                  {task.durationMinutes && <span>({fmtDuration(task.durationMinutes)})</span>}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    task.stage === "COMPLETED"
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : task.stage === "DELAYED"
                        ? "bg-rose-50 text-rose-700 border-rose-200"
                        : task.stage === "CANCELLED"
                          ? "bg-slate-100 text-slate-600 border-slate-200"
                          : "bg-sky-50 text-sky-700 border-sky-200"
                  }`}
                >
                  {task.stage === "COMPLETED" ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                  <span>
                    {task.stage === "COMPLETED"
                      ? t("مكتملة", "Completed")
                      : task.stage === "DELAYED"
                        ? t("متأخرة", "Delayed")
                        : task.stage === "CANCELLED"
                          ? t("ملغاة", "Cancelled")
                          : t("قيد التنفيذ", "In Progress")}
                  </span>
                </span>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate(task.targetSection, { highlight: task.targetCode })}
                    className="p-1 rounded-lg border border-slate-200 text-[#167D83] hover:bg-teal-50"
                    title={t("انتقال إلى المهمة", "Jump to task")}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

