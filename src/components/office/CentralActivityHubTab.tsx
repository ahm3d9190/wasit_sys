import React, { useCallback, useEffect, useMemo, useState } from "react";
import { LatinDateInput } from "../ui/LatinDateTimeInput.tsx";
import {
  Activity,
  ArrowDownUp,
  Clock,
  FolderKanban,
  Printer,
  RefreshCw,
  Search,
  Table2,
  FileSpreadsheet,
} from "lucide-react";
import { exportStyledExcel } from "../../shared/excelEngine.ts";
import { apiRequest } from "../../lib/api.ts";
import { formatFinanceDateTime } from "../../lib/financeSmartFilter.ts";
import { useI18n } from "../../i18n.tsx";
import type { NavigationFilter } from "../../lib/navFocus.ts";
import { normalizeArabicSearch } from "../../shared/referenceCatalog.ts";
import type { EntityActivityType } from "../../shared/types.ts";
import { PrintPreviewModal } from "../PrintPreviewModal.tsx";
import { SmartCombobox } from "../ui/SmartCombobox.tsx";
import { EntityJumpLink, type JumpEntityType } from "../ui/EntityJumpLink.tsx";
import { RichEntityText } from "../ui/RichEntityText.tsx";
import { EntityUnifiedLogsModal, type UnifiedLogEntityTarget } from "../logs/EntityUnifiedLogsModal.tsx";

type CentralSectionKey = "candidates" | "customers" | "office" | "finance" | "requests";

interface CentralLogRow {
  id: string;
  category: "employees" | "clients" | "candidates" | "finance" | "sync" | "managers";
  module?: string;
  entityType?: EntityActivityType;
  entityId?: string;
  actionType: string;
  importance: "important" | "normal";
  summaryAr: string;
  notes: string | null;
  actorId: string;
  actorName: string;
  createdAt: string;
  targetSection: CentralSectionKey;
  targetCode: string | null;
  entityLabel: string | null;
  requestCode: string | null;
}

interface CentralLogsResponse {
  logs: CentralLogRow[];
  actors: Array<{ id: string; name: string }>;
}

const MODULE_LABELS: Record<string, string> = {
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
  finance: "bg-emerald-100 text-emerald-800",
  candidates: "bg-indigo-100 text-indigo-800",
  requests: "bg-amber-100 text-amber-900",
  matching: "bg-cyan-100 text-cyan-800",
  interviews: "bg-violet-100 text-violet-800",
  procedures: "bg-sky-100 text-sky-800",
  whatsapp: "bg-green-100 text-green-800",
  sync: "bg-slate-200 text-slate-700",
  office: "bg-rose-100 text-rose-800",
  clients: "bg-teal-100 text-teal-800",
};

function getDayGroupLabel(iso: string, t: (ar: string, en: string) => string): string {
  const d = new Date(iso);
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const yest = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
  const ds = d.toISOString().slice(0, 10);
  if (ds === todayStr) return t("اليوم", "Today");
  if (ds === yest) return t("أمس", "Yesterday");
  return t("أقدم", "Earlier");
}

function resolveRowTarget(row: CentralLogRow): UnifiedLogEntityTarget {
  const entityType: EntityActivityType =
    row.entityType ||
    (row.category === "clients"
      ? "client"
      : row.category === "candidates"
        ? "candidate"
        : row.category === "managers"
          ? "manager"
          : row.category === "sync"
            ? "system"
            : "employee");
  return {
    entityType,
    entityId: row.entityId || row.actorId,
    entityName: row.entityLabel || row.actorName,
    entityCode: row.targetCode,
    targetSection: row.targetSection,
  };
}

function resolveJumpType(entityType?: EntityActivityType, code?: string | null): JumpEntityType | null {
  const upper = String(code || "").trim().toUpperCase();
  if (upper.startsWith("INV-")) return "invoice";
  if (upper.startsWith("QUO-")) return "quote";
  if (upper.startsWith("REQ-")) return "request";
  if (upper.startsWith("EXT-")) return "procedure";
  if (upper.startsWith("CUS-")) return "client";
  if (upper.startsWith("CND-")) return "candidate";
  switch (String(entityType || "")) {
    case "client":
      return "client";
    case "candidate":
      return "candidate";
    case "request":
      return "request";
    case "procedure":
      return "procedure";
    case "interview":
      return "interview";
    case "employee":
    case "manager":
      return "employee";
    default:
      return null;
  }
}

export function CentralActivityHubTab({
  onNavigate,
}: {
  onNavigate?: (section: any, filter?: NavigationFilter) => void;
}) {
  const { t } = useI18n();
  const [data, setData] = useState<CentralLogsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [scope, setScope] = useState<
    "all" | "employees" | "clients" | "candidates" | "finance" | "sync" | "managers"
  >("all");
  const [importantOnly, setImportantOnly] = useState(true);
  const [actorId, setActorId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [q, setQ] = useState("");
  const [printHtml, setPrintHtml] = useState<string | null>(null);
  const [modalTarget, setModalTarget] = useState<UnifiedLogEntityTarget | null>(null);

  const [viewMode, setViewMode] = useState<"directory" | "timeline" | "table">(() => {
    try {
      const saved = localStorage.getItem("wasit_central_log_view");
      return saved === "timeline" || saved === "table" ? saved : "directory";
    } catch {
      return "directory";
    }
  });

  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">(() => {
    try {
      return localStorage.getItem("wasit_central_log_sort") === "oldest" ? "oldest" : "newest";
    } catch {
      return "newest";
    }
  });

  const changeViewMode = (m: "directory" | "timeline" | "table") => {
    setViewMode(m);
    try {
      localStorage.setItem("wasit_central_log_view", m);
    } catch {
      // ignore
    }
  };

  const toggleSortOrder = () => {
    setSortOrder((prev) => {
      const next = prev === "newest" ? "oldest" : "newest";
      try {
        localStorage.setItem("wasit_central_log_sort", next);
      } catch {
        // ignore
      }
      return next;
    });
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ scope });
      if (importantOnly) qs.set("importance", "important");
      if (actorId) qs.set("actorId", actorId);
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      const res = await apiRequest<CentralLogsResponse>(`/audit-logs/central?${qs.toString()}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [scope, importantOnly, actorId, from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredLogs = useMemo(() => {
    const raw = data?.logs || [];
    const normQ = normalizeArabicSearch(q);
    const matched = !normQ
      ? raw
      : raw.filter((r) => {
          const modLabel = MODULE_LABELS[r.module || ""] || "";
          const haystack = normalizeArabicSearch(
            `${r.entityLabel || ""} ${r.targetCode || ""} ${r.requestCode || ""} ${r.actorName} ${modLabel} ${r.summaryAr} ${r.notes || ""}`
          );
          return haystack.includes(normQ);
        });

    const sorted = [...matched];
    sorted.sort((a, b) => {
      const diff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      return sortOrder === "newest" ? diff : -diff;
    });
    return sorted;
  }, [data, q, sortOrder]);

  const directoryGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        target: UnifiedLogEntityTarget;
        category: CentralLogRow["category"];
        totalCount: number;
        lastAt: string;
        lastSummary: string;
        moduleCounts: Record<string, number>;
      }
    >();

    for (const r of filteredLogs) {
      const target = resolveRowTarget(r);
      const key = `${target.entityType}:${target.entityId}`;
      const modKey = r.module || "office";
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          target,
          category: r.category,
          totalCount: 1,
          lastAt: r.createdAt,
          lastSummary: r.summaryAr,
          moduleCounts: { [modKey]: 1 },
        });
      } else {
        existing.totalCount += 1;
        existing.moduleCounts[modKey] = (existing.moduleCounts[modKey] || 0) + 1;
        if (new Date(r.createdAt).getTime() > new Date(existing.lastAt).getTime()) {
          existing.lastAt = r.createdAt;
          existing.lastSummary = r.summaryAr;
        }
      }
    }

    const list = Array.from(map.values());
    list.sort((a, b) => {
      const diff = new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime();
      return sortOrder === "newest" ? diff : -diff;
    });
    return list;
  }, [filteredLogs, sortOrder]);

  const quickPersonOptions = useMemo(
    () =>
      directoryGroups.map((g) => ({
        value: `${g.target.entityType}:${g.target.entityId}`,
        label: g.target.entityName,
        subtitle: g.target.entityCode || undefined,
        keywords: [g.target.entityName, g.target.entityCode || ""],
      })),
    [directoryGroups]
  );

  const timelineGroups = useMemo(() => {
    const groups: Array<{ label: string; rows: CentralLogRow[] }> = [];
    for (const r of filteredLogs) {
      const lbl = getDayGroupLabel(r.createdAt, t);
      const last = groups[groups.length - 1];
      if (!last || last.label !== lbl) {
        groups.push({ label: lbl, rows: [r] });
      } else {
        last.rows.push(r);
      }
    }
    return groups;
  }, [filteredLogs, t]);

  const filterPills: Array<{ key: typeof scope; label: string }> = [
    { key: "all", label: t("الكل", "All") },
    { key: "employees", label: t("الموظفون", "Employees") },
    { key: "clients", label: t("العملاء", "Clients") },
    { key: "candidates", label: t("المرشحون", "Candidates") },
    { key: "finance", label: t("المالية", "Finance") },
    { key: "sync", label: t("المزامنة", "Sync") },
    { key: "managers", label: t("الإدارة والمالك", "Owner & Managers") },
  ];

  const openPdfExport = () => {
    const rowsHtml = filteredLogs
      .map(
        (r) =>
          `<tr><td style="padding:6px;border-bottom:1px solid #e2e8f0;direction:ltr">${formatFinanceDateTime(r.createdAt)}</td><td style="padding:6px;border-bottom:1px solid #e2e8f0">${MODULE_LABELS[r.module || ""] || r.category}</td><td style="padding:6px;border-bottom:1px solid #e2e8f0">${r.entityLabel || "-"}</td><td style="padding:6px;border-bottom:1px solid #e2e8f0"><strong>${r.summaryAr}</strong>${r.notes ? `<br/><small>${r.notes}</small>` : ""}</td><td style="padding:6px;border-bottom:1px solid #e2e8f0">${r.actorName}</td></tr>`
      )
      .join("");
    setPrintHtml(
      `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;padding:20px"><div style="border-bottom:2px solid #167D83;padding-bottom:10px;margin-bottom:14px"><h2 style="margin:0;color:#17243A">وسيط التعاون للاستقدام — السجل المركزي للحركات</h2><p style="margin:4px 0 0;font-size:12px;color:#475569">${importantOnly ? "الملخص المهم" : "التفصيلي الكامل"}</p></div><table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="background:#17243A;color:#fff"><th style="padding:7px;text-align:right">التاريخ والوقت</th><th style="padding:7px;text-align:right">القسم</th><th style="padding:7px;text-align:right">الملف</th><th style="padding:7px;text-align:right">الحدث</th><th style="padding:7px;text-align:right">بواسطة</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`
    );
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {filterPills.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setScope(p.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition ${
                  scope === p.key
                    ? "bg-[#17243A] text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {p.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setImportantOnly((prev) => !prev)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition border ${
                importantOnly
                  ? "bg-amber-100 text-amber-900 border-amber-300"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              {t("المهم فقط", "Important Only")}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => changeViewMode("directory")}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                  viewMode === "directory" ? "bg-[#167D83] text-white" : "text-slate-600"
                }`}
              >
                <FolderKanban className="w-3 h-3" />
                <span>{t("دليل الملفات", "Directory")}</span>
              </button>
              <button
                type="button"
                onClick={() => changeViewMode("timeline")}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                  viewMode === "timeline" ? "bg-[#167D83] text-white" : "text-slate-600"
                }`}
              >
                <Clock className="w-3 h-3" />
                <span>{t("خط زمني", "Timeline")}</span>
              </button>
              <button
                type="button"
                onClick={() => changeViewMode("table")}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                  viewMode === "table" ? "bg-[#167D83] text-white" : "text-slate-600"
                }`}
              >
                <Table2 className="w-3 h-3" />
                <span>{t("جدول مدمج", "Compact Table")}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={toggleSortOrder}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-700 cursor-pointer"
            >
              <ArrowDownUp className="w-3 h-3 text-[#167D83]" />
              <span>{sortOrder === "newest" ? t("الأحدث أولاً", "Newest") : t("الأقدم أولاً", "Oldest")}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("بحث ذكي بالاسم، الكود، القسم، أو الملاحظة...", "Smart search by name, code, section, or note...")}
              className="w-full rounded-lg border border-slate-200 ps-8 pe-3 py-1.5 text-xs focus:border-[#167D83] focus:outline-none"
            />
          </div>
          <SmartCombobox
            value=""
            onChange={(val) => {
              const found = directoryGroups.find(
                (g) => `${g.target.entityType}:${g.target.entityId}` === val
              );
              if (found) setModalTarget(found.target);
            }}
            options={quickPersonOptions}
            placeholder={t("انتقال سريع لملف شخص...", "Quick jump to person...")}
          />
          <SmartCombobox
            value={actorId}
            onChange={setActorId}
            options={[
              { value: "", label: t("كل الموظفين", "All Employees") },
              ...(data?.actors || []).map((a) => ({ value: a.id, label: a.name })),
            ]}
            placeholder={t("كل الموظفين", "All Employees")}
          />
          <LatinDateInput value={from} onChange={setFrom} className="py-1.5" />
          <div className="flex items-center gap-1.5">
            <div className="w-full">
              <LatinDateInput value={to} onChange={setTo} className="py-1.5" />
            </div>
            <button
              type="button"
              onClick={() => void load()}
              className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 shrink-0 cursor-pointer"
              title={t("تحديث", "Refresh")}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </div>

      {filteredLogs.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-10 text-center text-xs text-slate-400">
          <Activity className="w-5 h-5 mx-auto mb-1 opacity-50" />
          {loading ? t("جارٍ التحميل...", "Loading...") : t("لا توجد حركات مطابقة.", "No matching activity logs.")}
        </div>
      ) : viewMode === "directory" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {directoryGroups.map((g) => (
            <button
              key={`${g.target.entityType}:${g.target.entityId}`}
              type="button"
              onClick={() => setModalTarget(g.target)}
              className="text-start rounded-xl border border-slate-200 bg-white p-3.5 hover:border-[#167D83] hover:shadow-sm transition cursor-pointer space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-bold text-sm text-[#17243A] truncate">
                      {g.target.entityName}
                    </span>
                    {g.target.entityCode && (() => {
                      const jumpType = resolveJumpType(g.target.entityType, g.target.entityCode);
                      return jumpType ? (
                        <EntityJumpLink
                          entityType={jumpType}
                          entityId={g.target.entityId}
                          label={g.target.entityCode}
                          className="px-1.5 py-0.5 rounded bg-slate-100 font-mono text-[10px]"
                        />
                      ) : (
                        <span dir="ltr" className="px-1.5 py-0.5 rounded bg-slate-100 font-mono text-[10px] font-bold text-slate-700">
                          {g.target.entityCode}
                        </span>
                      );
                    })()}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">{g.lastSummary}</div>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-[#F0F8F8] text-[#167D83] text-[11px] font-bold shrink-0">
                  {g.totalCount} {t("حركة", "logs")}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-1">
                  {Object.entries(g.moduleCounts).map(([m, cnt]) => (
                    <span
                      key={m}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        MODULE_BADGE_CLS[m] || "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {MODULE_LABELS[m] || m} ({cnt})
                    </span>
                  ))}
                </div>
                <span dir="ltr" className="font-mono text-[10px] text-slate-400">
                  {formatFinanceDateTime(g.lastAt)}
                </span>
              </div>
            </button>
          ))}
        </div>
      ) : viewMode === "timeline" ? (
        <div className="space-y-3">
          {timelineGroups.map((grp) => (
            <div key={grp.label} className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-[#17243A]">
                {grp.label} ({grp.rows.length})
              </div>
              <div className="divide-y divide-slate-100">
                {grp.rows.map((row) => {
                  const modKey = row.module || "office";
                  return (
                    <div
                      key={row.id}
                      onClick={() => setModalTarget(resolveRowTarget(row))}
                      className="px-4 py-2.5 flex flex-wrap items-start justify-between gap-2 hover:bg-slate-50/80 cursor-pointer"
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              MODULE_BADGE_CLS[modKey] || "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {MODULE_LABELS[modKey] || modKey}
                          </span>
                          {row.entityLabel && (
                            <span className="text-[11px] font-bold text-[#167D83]">
                              {row.entityLabel}
                            </span>
                          )}
                          {row.targetCode && (() => {
                            const target = resolveRowTarget(row);
                            const jumpType = resolveJumpType(target.entityType, row.targetCode);
                            return jumpType ? (
                              <EntityJumpLink
                                entityType={jumpType}
                                entityId={target.entityId}
                                label={row.targetCode}
                                className="font-mono text-[10px]"
                              />
                            ) : null;
                          })()}
                          <span className="text-[11px] text-slate-500">
                            {t("بواسطة:", "By:")} <strong className="text-[#17243A]">{row.actorName}</strong>
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-[#17243A]">
                          <RichEntityText text={row.summaryAr} />
                        </div>
                        {row.notes && (
                          <div className="text-[11px] text-slate-500">
                            <RichEntityText text={row.notes} />
                          </div>
                        )}
                      </div>
                      <span dir="ltr" className="text-[11px] font-mono text-slate-400 shrink-0">
                        {formatFinanceDateTime(row.createdAt)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <table className="w-full text-xs text-start">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-3 py-2 font-bold">{t("التاريخ والوقت", "Date & Time")}</th>
                <th className="px-3 py-2 font-bold">{t("الشخص / الملف", "Person / File")}</th>
                <th className="px-3 py-2 font-bold">{t("القسم", "Section")}</th>
                <th className="px-3 py-2 font-bold">{t("الحدث والملاحظة", "Action & Note")}</th>
                <th className="px-3 py-2 font-bold">{t("بواسطة", "Actor")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredLogs.map((row) => {
                const modKey = row.module || "office";
                return (
                  <tr
                    key={row.id}
                    onClick={() => setModalTarget(resolveRowTarget(row))}
                    className="hover:bg-slate-50 cursor-pointer"
                  >
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-500 whitespace-nowrap" dir="ltr">
                      {formatFinanceDateTime(row.createdAt)}
                    </td>
                    <td className="px-3 py-2 font-bold text-[#167D83] whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span>{row.entityLabel || row.actorName}</span>
                        {row.targetCode && (() => {
                          const target = resolveRowTarget(row);
                          const jumpType = resolveJumpType(target.entityType, row.targetCode);
                          return jumpType ? (
                            <EntityJumpLink
                              entityType={jumpType}
                              entityId={target.entityId}
                              label={row.targetCode}
                              className="font-mono text-[10px]"
                            />
                          ) : null;
                        })()}
                      </div>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          MODULE_BADGE_CLS[modKey] || "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {MODULE_LABELS[modKey] || modKey}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-semibold text-[#17243A]">
                        <RichEntityText text={row.summaryAr} />
                      </div>
                      {row.notes && (
                        <div className="text-[11px] text-slate-500">
                          <RichEntityText text={row.notes} />
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-slate-600 whitespace-nowrap">{row.actorName}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {filteredLogs.length > 0 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={openPdfExport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-teal-700" />
            <span>{t("طباعة / تصدير PDF", "Print / PDF")}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              void exportStyledExcel({
                filename: "wasit-central-activity-logs",
                sheetName: "السجل المركزي",
                title: "السجل المركزي للحركات — وسيط التعاون",
                columns: [
                  { key: "createdAt", header: "التاريخ والوقت", width: 20, accessor: (r) => formatFinanceDateTime(String(r.createdAt || "")) },
                  { key: "category", header: "القسم", width: 16 },
                  { key: "entityLabel", header: "الكيان", width: 22 },
                  { key: "summaryAr", header: "الإجراء", width: 34 },
                  { key: "notes", header: "ملاحظات", width: 28 },
                  { key: "actorName", header: "الموظف", width: 20 },
                ],
                rows: filteredLogs as unknown as Record<string, unknown>[],
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-teal-200 bg-teal-50/80 hover:bg-teal-100 text-xs font-bold text-teal-800 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-teal-700" />
            <span>{t("تصدير Excel", "Export Excel")}</span>
          </button>
        </div>
      )}

      <EntityUnifiedLogsModal
        target={modalTarget}
        onClose={() => setModalTarget(null)}
        onNavigate={onNavigate}
      />

      {printHtml && (
        <PrintPreviewModal
          open={Boolean(printHtml)}
          onClose={() => setPrintHtml(null)}
          title={t("السجل المركزي للحركات", "Central Activity Hub")}
          fileName="central-activity-hub.pdf"
          html={printHtml}
        />
      )}
    </div>
  );
}
