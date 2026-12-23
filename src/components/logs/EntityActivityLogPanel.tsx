import React, { useCallback, useEffect, useMemo, useState } from "react";
import { RichEntityText } from "../ui/RichEntityText.tsx";
import { ArrowDownUp, FileText, Lock, Printer, RefreshCw, Send } from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { useAutoSync } from "../../hooks/useAutoSync.ts";
import { formatFinanceDateTime } from "../../lib/financeSmartFilter.ts";
import { useI18n } from "../../i18n.tsx";
import { PrintPreviewModal } from "../PrintPreviewModal.tsx";
import type { EntityActivityLogRecord, EntityActivityModule, EntityActivityType } from "../../shared/types.ts";

const MODULE_LABELS: Record<string, string> = {
  all: "الكل",
  finance: "الحسابات",
  candidates: "المرشحون",
  requests: "الطلبات",
  matching: "المطابقة",
  interviews: "المقابلات",
  procedures: "الإجراءات الخارجية",
  whatsapp: "واتساب",
  sync: "المزامنة",
  office: "إدارة المكتب",
  clients: "العملاء",
};

const MODULE_BADGE_CLS: Record<string, string> = {
  finance: "bg-emerald-100 text-emerald-800 border-emerald-200",
  candidates: "bg-indigo-100 text-indigo-800 border-indigo-200",
  requests: "bg-amber-100 text-amber-900 border-amber-200",
  matching: "bg-cyan-100 text-cyan-800 border-cyan-200",
  interviews: "bg-violet-100 text-violet-800 border-violet-200",
  procedures: "bg-sky-100 text-sky-800 border-sky-200",
  whatsapp: "bg-green-100 text-green-800 border-green-200",
  sync: "bg-slate-200 text-slate-700 border-slate-300",
  office: "bg-rose-100 text-rose-800 border-rose-200",
  clients: "bg-teal-100 text-teal-800 border-teal-200",
};

interface EntityLogsApiResponse {
  logs: EntityActivityLogRecord[];
}

export function EntityActivityLogPanel({
  entityType,
  entityId,
  entityName,
  taskRefId,
  entityCode,
  mode = "360",
  defaultModule = "all",
  canAddNote = false,
  onToast,
}: {
  entityType: EntityActivityType;
  entityId: string;
  entityName?: string;
  taskRefId?: string;
  entityCode?: string;
  mode?: "section" | "360";
  defaultModule?: EntityActivityModule | "all";
  canAddNote?: boolean;
  onToast?: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { t } = useI18n();
  const [logs, setLogs] = useState<EntityActivityLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [importance, setImportance] = useState<"important" | "all">("important");
  const [activeModule, setActiveModule] = useState<string>(defaultModule);
  const [noteText, setNoteText] = useState("");
  const [noteImportant, setNoteImportant] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [printHtml, setPrintHtml] = useState<string | null>(null);
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">(() => {
    try {
      return localStorage.getItem("wasit_entity_log_sort") === "oldest" ? "oldest" : "newest";
    } catch {
      return "newest";
    }
  });
  const [viewStyle, setViewStyle] = useState<"detailed" | "compact">(() => {
    try {
      return localStorage.getItem("wasit_entity_log_view") === "compact" ? "compact" : "detailed";
    } catch {
      return "detailed";
    }
  });

  const toggleSortOrder = () => {
    setSortOrder((prev) => {
      const next = prev === "newest" ? "oldest" : "newest";
      try {
        localStorage.setItem("wasit_entity_log_sort", next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const toggleViewStyle = (next: "detailed" | "compact") => {
    setViewStyle(next);
    try {
      localStorage.setItem("wasit_entity_log_view", next);
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    setActiveModule(defaultModule);
  }, [defaultModule, entityId]);

  const load = useCallback(async () => {
    if (!entityId) return;
    setLoading(true);
    setForbidden(false);
    try {
      const qs = new URLSearchParams({
        entityType,
        entityId,
        importance,
        module: mode === "section" ? String(defaultModule) : activeModule,
      });
      if (taskRefId) qs.set("taskRefId", taskRefId);
      if (entityCode) qs.set("entityCode", entityCode);
      const res = await apiRequest<EntityLogsApiResponse>(`/audit-logs/entity?${qs.toString()}`);
      setLogs(res.logs || []);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("403") || msg.includes("صلاحية") || msg.includes("مقصور")) {
        setForbidden(true);
      }
    } finally {
      setLoading(false);
    }
  }, [entityType, entityId, taskRefId, entityCode, importance, activeModule, mode, defaultModule]);

  useEffect(() => {
    void load();
  }, [load]);

  useAutoSync(() => void load(), [
    "requests",
    "candidates",
    "customers",
    "interviews",
    "procedures",
    "finance",
    "office",
  ]);

  const submitNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (noteText.trim().length < 2) return;
    setSavingNote(true);
    try {
      await apiRequest(`/audit-logs/${entityType}/${entityId}/notes`, {
        method: "POST",
        body: { notes: noteText.trim(), importance: noteImportant ? "important" : "normal" },
      });
      setNoteText("");
      onToast?.("success", t("تم توثيق الملاحظة في السجل الدائم", "Note appended to immutable log"));
      await load();
    } catch (err) {
      onToast?.("error", err instanceof Error ? err.message : t("تعذر حفظ الملاحظة", "Failed to save note"));
    } finally {
      setSavingNote(false);
    }
  };

  const sortedLogs = useMemo(() => {
    const arr = [...logs];
    arr.sort((a, b) => {
      const diff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      return sortOrder === "newest" ? diff : -diff;
    });
    return arr;
  }, [logs, sortOrder]);

  const moduleCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const l of logs) {
      const m = l.module || "candidates";
      counts[m] = (counts[m] || 0) + 1;
    }
    return counts;
  }, [logs]);

  const openPdfExport = () => {
    const rowsHtml = sortedLogs
      .map(
        (l) =>
          `<tr><td style="padding:6px;border-bottom:1px solid #e2e8f0;direction:ltr">${formatFinanceDateTime(l.createdAt)}</td><td style="padding:6px;border-bottom:1px solid #e2e8f0">${MODULE_LABELS[l.module || "candidates"] || l.module || "-"}</td><td style="padding:6px;border-bottom:1px solid #e2e8f0"><strong>${l.summaryAr}</strong>${l.notes ? `<br/><small style="color:#475569">${l.notes}</small>` : ""}</td><td style="padding:6px;border-bottom:1px solid #e2e8f0">${l.actorName}</td></tr>`
      )
      .join("");
    setPrintHtml(
      `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;padding:20px"><div style="border-bottom:2px solid #167D83;padding-bottom:10px;margin-bottom:14px"><h2 style="margin:0;color:#17243A">وسيط التعاون للاستقدام — سجل الحركات الموثّق</h2><p style="margin:4px 0 0;font-size:12px;color:#475569">${entityName || entityId} · ${MODULE_LABELS[mode === "section" ? String(defaultModule) : activeModule] || "الكل"} · ${importance === "important" ? "الملخص المهم" : "التفصيلي الكامل"}</p></div><table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="background:#17243A;color:#fff"><th style="padding:7px;text-align:right">التاريخ والوقت</th><th style="padding:7px;text-align:right">القسم</th><th style="padding:7px;text-align:right">الحدث / التفاصيل</th><th style="padding:7px;text-align:right">المسؤول</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`
    );
  };

  if (forbidden) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 text-xs font-semibold text-amber-900 flex items-center gap-2">
        <Lock className="w-4 h-4 shrink-0" />
        <span>{t("عرض هذا السجل مقصور على الأدوار المصرح لها من مالك المكتب.", "This activity log requires Owner-granted permission.")}</span>
      </div>
    );
  }

  const modulePills = ["all", "finance", "candidates", "requests", "matching", "interviews", "procedures", "whatsapp", "sync", "office"];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setImportance("important")}
              className={`px-3 py-1 rounded-md font-bold transition cursor-pointer ${
                importance === "important" ? "bg-teal-700 text-white shadow-sm" : "text-slate-600 hover:text-teal-800"
              }`}
            >
              {t("الملخص المهم", "Important Summary")}
            </button>
            <button
              type="button"
              onClick={() => setImportance("all")}
              className={`px-3 py-1 rounded-md font-bold transition cursor-pointer ${
                importance === "all" ? "bg-teal-700 text-white shadow-sm" : "text-slate-600 hover:text-teal-800"
              }`}
            >
              {t("التفصيلي الكامل", "Full Detailed")}
            </button>
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => toggleViewStyle("detailed")}
              className={`px-2.5 py-1 rounded-md font-bold transition cursor-pointer ${
                viewStyle === "detailed" ? "bg-[#167D83] text-white" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {t("مفصّل", "Detailed")}
            </button>
            <button
              type="button"
              onClick={() => toggleViewStyle("compact")}
              className={`px-2.5 py-1 rounded-md font-bold transition cursor-pointer ${
                viewStyle === "compact" ? "bg-[#167D83] text-white" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {t("مضغوط", "Compact")}
            </button>
          </div>

          <button
            type="button"
            onClick={toggleSortOrder}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-700 cursor-pointer"
          >
            <ArrowDownUp className="w-3 h-3 text-[#167D83]" />
            <span>{sortOrder === "newest" ? t("الأحدث أولاً", "Newest First") : t("الأقدم أولاً", "Oldest First")}</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {sortedLogs.length > 0 && (
            <button
              type="button"
              onClick={openPdfExport}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-[#167D83]" />
              <span>{t("طباعة / تصدير PDF", "PDF")}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void load()}
            className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
            title={t("تحديث", "Refresh")}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {mode === "360" && (
        <div className="flex flex-wrap items-center gap-1.5">
          {modulePills.map((m) => {
            const cnt = m === "all" ? logs.length : moduleCounts[m] || 0;
            return (
              <button
                key={m}
                type="button"
                onClick={() => setActiveModule(m)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                  activeModule === m
                    ? "bg-[#167D83] text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {MODULE_LABELS[m]}
                {activeModule === "all" || m === activeModule ? ` (${cnt})` : ""}
              </button>
            );
          })}
        </div>
      )}

      {canAddNote && (
        <form onSubmit={submitNote} className="flex flex-wrap items-center gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
          <input
            type="text"
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder={t("أضف ملاحظة موثقة في السجل الدائم...", "Append an immutable note...")}
            className="flex-1 min-w-[200px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
          />
          <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={noteImportant}
              onChange={(e) => setNoteImportant(e.target.checked)}
              className="rounded text-[#167D83]"
            />
            <span>{t("مهم", "Important")}</span>
          </label>
          <button
            type="submit"
            disabled={savingNote || noteText.trim().length < 2}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#167D83] text-white text-xs font-bold disabled:opacity-50"
          >
            <Send className="w-3 h-3" />
            <span>{t("توثيق", "Log")}</span>
          </button>
        </form>
      )}

      <div className="space-y-2 max-h-[380px] overflow-y-auto pr-0.5">
        {loading && sortedLogs.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">{t("جاري تحميل السجل...", "Loading log...")}</div>
        ) : sortedLogs.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
            <FileText className="w-5 h-5 mx-auto mb-1 opacity-50" />
            {t("لا توجد حركات مسجلة وفق الفلتر المختار.", "No logged activities match the selected filter.")}
          </div>
        ) : (
          sortedLogs.map((l) => {
            const modKey = l.module || "candidates";
            const badgeCls = MODULE_BADGE_CLS[modKey] || "bg-slate-100 text-slate-700 border-slate-200";
            if (viewStyle === "compact") {
              return (
                <div
                  key={l.id}
                  className={`rounded-lg border px-2.5 py-1.5 text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                    l.importance === "important" ? "bg-teal-50/40 border-teal-200/70" : "bg-white border-slate-200"
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <span className={`px-1.5 py-0.5 rounded border font-bold text-[10px] shrink-0 ${badgeCls}`}>
                      {MODULE_LABELS[modKey] || modKey}
                    </span>
                    <span className="font-bold text-slate-900 truncate">
                      <RichEntityText text={l.summaryAr} />
                    </span>
                    {l.notes && (
                      <span className="text-slate-500 truncate hidden sm:inline">
                        · <RichEntityText text={l.notes} />
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-[10px] text-slate-500">
                    <span>{l.actorName}</span>
                    <span className="font-mono" dir="ltr">{formatFinanceDateTime(l.createdAt)}</span>
                  </div>
                </div>
              );
            }
            return (
              <div
                key={l.id}
                className={`rounded-xl border p-3 text-xs ${
                  l.importance === "important" ? "bg-teal-50/40 border-teal-200/70" : "bg-white border-slate-200"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={`px-2 py-0.5 rounded border font-bold text-[10px] ${badgeCls}`}>
                      {MODULE_LABELS[modKey] || modKey}
                    </span>
                    <span className="font-bold text-slate-900">
                      <RichEntityText text={l.summaryAr} />
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500" dir="ltr">
                    {formatFinanceDateTime(l.createdAt)}
                  </span>
                </div>
                {l.notes && (
                  <p className="text-slate-600 mt-1 text-[11px]">
                    <RichEntityText text={l.notes} />
                  </p>
                )}
                <div className="text-[10px] text-slate-500 mt-1">
                  {t("بواسطة:", "By:")} <strong>{l.actorName}</strong>
                  {l.actorRole ? ` (${l.actorRole})` : ""}
                </div>
              </div>
            );
          })
        )}
      </div>

      {printHtml && (
        <PrintPreviewModal
          open={Boolean(printHtml)}
          onClose={() => setPrintHtml(null)}
          title={t("سجل الحركات الموثّق", "Activity Log Report")}
          fileName={`activity-log-${entityType}-${entityId}.pdf`}
          html={printHtml}
        />
      )}
    </div>
  );
}

