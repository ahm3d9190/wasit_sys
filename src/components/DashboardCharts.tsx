import React, { useMemo, useState } from "react";
import { BarChart3, TrendingUp } from "lucide-react";
import { localizeProfession, localizeStatus, QUANTITY_LABELS, useI18n, type SectionKey } from "../i18n.tsx";
import type { NavigationFilter, QuantityMetricKey } from "../lib/navFocus.ts";

export interface JobRoleBreakdownItem {
  roleKey: string;
  profession: string;
  aliases?: string[];
  requestCount: number;
  quantities: {
    orq: number;
    cq: number;
    erq: number;
    aaq: number;
    ipq: number;
    dhq: number;
    ruq: number;
  };
  candidates: {
    total: number;
    available: number;
    reserved: number;
    hired: number;
  };
}

export interface RequestProgressPoint {
  id: string;
  code: string;
  customerName: string;
  createdAt: string;
  status: string;
  erq: number;
  aaq: number;
  ipq: number;
  dhq: number;
  ruq: number;
}

export interface StageDistributionItem {
  stage: string;
  count: number;
}

const METRIC_SERIES: Array<{
  key: Exclude<QuantityMetricKey, "orq">;
  color: string;
  textCls: string;
}> = [
  { key: "erq", color: "#0F2933", textCls: "text-[#0F2933]" },
  { key: "aaq", color: "#0F766E", textCls: "text-[#0F766E]" },
  { key: "ipq", color: "#C9A227", textCls: "text-[#C9A227]" },
  { key: "dhq", color: "#059669", textCls: "text-emerald-700" },
  { key: "ruq", color: "#BE123C", textCls: "text-rose-700" },
];

export function DashboardCharts({
  jobRoles,
  requestSeries,
  stageDistribution,
  onNavigate,
}: {
  jobRoles: JobRoleBreakdownItem[];
  requestSeries: RequestProgressPoint[];
  stageDistribution: StageDistributionItem[];
  onNavigate: (section: SectionKey, filter?: NavigationFilter) => void;
}) {
  const { lang, t } = useI18n();
  const [focusedMetric, setFocusedMetric] = useState<"ALL" | Exclude<QuantityMetricKey, "orq">>("ALL");
  const [hoveredRoleKey, setHoveredRoleKey] = useState<string | null>(null);
  const [rightChartTab, setRightChartTab] = useState<"progress" | "stages">("progress");

  const chartRoles = useMemo(() => {
    const withOrders = jobRoles.filter((r) => r.quantities.erq > 0 || r.quantities.orq > 0);
    return (withOrders.length > 0 ? withOrders : jobRoles).slice(0, 6);
  }, [jobRoles]);

  const activeSeries = useMemo(
    () =>
      focusedMetric === "ALL"
        ? METRIC_SERIES
        : METRIC_SERIES.filter((m) => m.key === focusedMetric),
    [focusedMetric]
  );

  const maxRoleValue = useMemo(() => {
    let max = 1;
    for (const r of chartRoles) {
      for (const s of activeSeries) {
        max = Math.max(max, r.quantities[s.key]);
      }
    }
    return max;
  }, [chartRoles, activeSeries]);

  const maxRequestErq = useMemo(() => {
    let max = 1;
    for (const pt of requestSeries) {
      max = Math.max(max, pt.erq, pt.aaq, pt.dhq);
    }
    return max;
  }, [requestSeries]);

  const totalStages = useMemo(
    () => stageDistribution.reduce((s, item) => s + item.count, 0),
    [stageDistribution]
  );

  const hoveredRole = chartRoles.find((r) => r.roleKey === hoveredRoleKey) || null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-6">
      {/* Chart 1: Job-Role Quantity Comparison Column Chart */}
      <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#0F766E] shrink-0" />
              <h2 className="text-sm font-bold text-[#0F2933]">
                {t("مقارنة مؤشرات الكميات حسب المهنة", "Quantity Comparison by Job Role")}
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {t(
                "انقر على أي عمود مهنة للانتقال مباشرة إلى طلبات الاستقدام المصفّاة",
                "Click any job-role column to open filtered recruitment requests"
              )}
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setFocusedMetric("ALL")}
              className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                focusedMetric === "ALL"
                  ? "bg-white text-[#0F2933] shadow-xs"
                  : "text-slate-600 hover:text-[#0F2933]"
              }`}
            >
              {t("الكل", "All")}
            </button>
            {METRIC_SERIES.map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => setFocusedMetric(m.key)}
                className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  focusedMetric === m.key
                    ? "bg-white text-[#0F2933] shadow-xs"
                    : "text-slate-600 hover:text-[#0F2933]"
                }`}
              >
                {lang === "ar" ? QUANTITY_LABELS[m.key].ar : QUANTITY_LABELS[m.key].en}
              </button>
            ))}
          </div>
        </div>

        {/* Compact Color Legend */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-600 mb-3">
          {activeSeries.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span
                className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                style={{ backgroundColor: s.color }}
              />
              <span>{lang === "ar" ? QUANTITY_LABELS[s.key].ar : QUANTITY_LABELS[s.key].en}</span>
            </span>
          ))}
        </div>

        {chartRoles.length === 0 ? (
          <div className="flex-1 flex items-center justify-center py-10 text-xs text-slate-400">
            {t("لا توجد بيانات مهن كافية للعرض البياني بعد", "Not enough job-role data to chart yet")}
          </div>
        ) : (
          <div className="flex-1 flex flex-col justify-between">
            <div className="overflow-x-auto pb-1">
              <div
                className="grid gap-3 items-end pt-4 pb-2 border-b border-slate-200 min-w-[340px]"
                style={{
                  gridTemplateColumns: `repeat(${chartRoles.length}, minmax(72px, 1fr))`,
                }}
              >
                {chartRoles.map((role) => {
                  const localizedRole = localizeProfession(role.profession, lang);
                  const isHovered = hoveredRoleKey === role.roleKey;
                  return (
                    <button
                      key={role.roleKey}
                      type="button"
                      onMouseEnter={() => setHoveredRoleKey(role.roleKey)}
                      onMouseLeave={() => setHoveredRoleKey(null)}
                      onClick={() =>
                        onNavigate("requests", {
                          role: role.profession,
                          roleAliases: role.aliases,
                          metric: focusedMetric === "ALL" ? undefined : focusedMetric,
                          labelAr: `مهنة: ${role.profession}${
                            focusedMetric !== "ALL"
                              ? ` · ${QUANTITY_LABELS[focusedMetric].ar}`
                              : ""
                          }`,
                          labelEn: `Role: ${localizedRole}${
                            focusedMetric !== "ALL"
                              ? ` · ${QUANTITY_LABELS[focusedMetric].en}`
                              : ""
                          }`,
                        })
                      }
                      className={`group flex flex-col items-center rounded-lg px-1.5 pt-2 pb-1.5 transition-colors cursor-pointer ${
                        isHovered ? "bg-[#F0FDFA]" : "hover:bg-slate-50"
                      }`}
                    >
                      <div className="h-36 w-full flex items-end justify-center gap-1">
                        {activeSeries.map((s) => {
                          const val = role.quantities[s.key];
                          const pct = Math.max(val > 0 ? 10 : 3, Math.round((val / maxRoleValue) * 100));
                          return (
                            <div
                              key={s.key}
                              className="flex flex-col items-center justify-end h-full flex-1 max-w-[18px]"
                              title={`${localizedRole} — ${
                                lang === "ar" ? QUANTITY_LABELS[s.key].ar : QUANTITY_LABELS[s.key].en
                              }: ${val}`}
                            >
                              {val > 0 && (
                                <span className="text-[10px] font-mono font-bold tabular-nums text-slate-600 mb-0.5 leading-none">
                                  {val}
                                </span>
                              )}
                              <div
                                className="w-full rounded-t-[3px] transition-opacity group-hover:opacity-95"
                                style={{
                                  height: `${pct}%`,
                                  backgroundColor: val > 0 ? s.color : "#E2E8F0",
                                }}
                              />
                            </div>
                          );
                        })}
                      </div>
                      <span className="mt-2 text-[11px] font-semibold text-[#0F2933] text-center line-clamp-2 leading-tight">
                        {localizedRole}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Hover Summary Strip */}
            <div className="mt-3 min-h-[22px] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              {hoveredRole ? (
                <>
                  <span className="font-bold text-[#0F2933]">
                    {localizeProfession(hoveredRole.profession, lang)}
                  </span>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono tabular-nums">
                    <span className="text-[#0F2933]">
                      {t("الفعلي", "Net")}: {hoveredRole.quantities.erq}
                    </span>
                    <span className="text-[#0F766E]">
                      {t("المحجوز", "Alloc")}: {hoveredRole.quantities.aaq}
                    </span>
                    <span className="text-[#C9A227]">
                      {t("قيد الإجراء", "In Prog")}: {hoveredRole.quantities.ipq}
                    </span>
                    <span className="text-emerald-700">
                      {t("المسلّم", "Deliv")}: {hoveredRole.quantities.dhq}
                    </span>
                    <span className="text-rose-700">
                      {t("المتبقي", "Rem")}: {hoveredRole.quantities.ruq}
                    </span>
                  </div>
                </>
              ) : (
                <span>
                  {t(
                    "مرّر المؤشر على أي مهنة لعرض تفصيل الكميات أو انقر للفتح المباشر",
                    "Hover any job role for exact metrics or click to drill into requests"
                  )}
                </span>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Chart 2: Concise Request Progress & Stage Pipeline */}
      <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
        <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#C9A227] shrink-0" />
              <h2 className="text-sm font-bold text-[#0F2933]">
                {rightChartTab === "progress"
                  ? t("تقدّم إنجاز طلبات الاستقدام", "Request Fulfillment Progress")
                  : t("توزيع مراحل الإجراءات الخارجية", "External Procedure Stage Mix")}
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {rightChartTab === "progress"
                ? t("نسبة المحجوز والمسلّم من المطلوب الفعلي لكل طلب", "Allocated & delivered progress against net needed per request")
                : t("عدد الملفات النشطة في كل مرحلة تشغيلية", "Active files grouped by current operational stage")}
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => setRightChartTab("progress")}
              className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                rightChartTab === "progress"
                  ? "bg-white text-[#0F2933] shadow-xs"
                  : "text-slate-600 hover:text-[#0F2933]"
              }`}
            >
              {t("تقدّم الطلبات", "Requests")}
            </button>
            <button
              type="button"
              onClick={() => setRightChartTab("stages")}
              className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                rightChartTab === "stages"
                  ? "bg-white text-[#0F2933] shadow-xs"
                  : "text-slate-600 hover:text-[#0F2933]"
              }`}
            >
              {t("المراحل", "Stages")}
            </button>
          </div>
        </div>

        {rightChartTab === "progress" ? (
          requestSeries.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-10 text-xs text-slate-400">
              {t("لا توجد طلبات استقدام بعد", "No recruitment requests yet")}
            </div>
          ) : (
            <div className="space-y-3 flex-1">
              {requestSeries.slice(-6).map((pt) => {
                const deliveredPct = pt.erq > 0 ? Math.min(100, Math.round((pt.dhq / pt.erq) * 100)) : 0;
                const inProgressPct = pt.erq > 0 ? Math.min(100 - deliveredPct, Math.round((pt.ipq / pt.erq) * 100)) : 0;
                const widthScale = Math.max(24, Math.round((pt.erq / maxRequestErq) * 100));
                return (
                  <button
                    key={pt.id}
                    type="button"
                    onClick={() =>
                      onNavigate("requests", {
                        highlight: pt.code,
                        labelAr: `الطلب: ${pt.code} — ${pt.customerName}`,
                        labelEn: `Request: ${pt.code} — ${pt.customerName}`,
                      })
                    }
                    className="w-full text-start group rounded-lg p-2 -mx-2 hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs mb-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          dir="ltr"
                          className="font-mono font-bold text-[#0F2933] group-hover:text-[#0F766E] shrink-0 tabular-nums"
                        >
                          {pt.code}
                        </span>
                        <span className="text-slate-500 truncate">{pt.customerName}</span>
                      </div>
                      <span
                        dir="ltr"
                        className="font-mono text-[11px] tabular-nums text-slate-600 shrink-0"
                      >
                        <strong className="text-emerald-700">{pt.dhq}</strong>
                        {" / "}
                        <span className="text-[#0F766E]">{pt.aaq}</span>
                        {" / "}
                        <span className="text-[#0F2933]">{pt.erq}</span>
                      </span>
                    </div>
                    <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-slate-200/80 rounded-full overflow-hidden flex"
                        style={{ width: `${widthScale}%` }}
                      >
                        {deliveredPct > 0 && (
                          <div
                            className="h-full bg-emerald-600"
                            style={{ width: `${deliveredPct}%` }}
                          />
                        )}
                        {inProgressPct > 0 && (
                          <div
                            className="h-full bg-[#C9A227]"
                            style={{ width: `${inProgressPct}%` }}
                          />
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}

              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-[2px] bg-emerald-600" />
                  <span>{t("المسلّم", "Delivered")}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-[2px] bg-[#C9A227]" />
                  <span>{t("قيد الإجراء", "In Progress")}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-[2px] bg-slate-300" />
                  <span>{t("المتبقي", "Remaining")}</span>
                </span>
              </div>
            </div>
          )
        ) : stageDistribution.length === 0 ? (
          <div className="flex-1 flex items-center justify-center py-10 text-xs text-slate-400">
            {t("لا توجد إجراءات خارجية مسجلة بعد", "No external procedures recorded yet")}
          </div>
        ) : (
          <div className="space-y-2.5 flex-1">
            {stageDistribution.map((item) => {
              const pct = totalStages > 0 ? Math.max(8, Math.round((item.count / totalStages) * 100)) : 0;
              const barColor =
                item.stage === "HANDED_OVER"
                  ? "#059669"
                  : item.stage === "ARRIVED_PENDING_HANDOVER"
                    ? "#C9A227"
                    : item.stage === "MEDICAL_FAILED" || item.stage === "FILE_CANCELLED"
                      ? "#BE123C"
                      : "#0F766E";
              return (
                <button
                  key={item.stage}
                  type="button"
                  onClick={() =>
                    onNavigate("procedures", {
                      stage: item.stage,
                      labelAr: `مرحلة الإجراء: ${localizeStatus(item.stage, "ar")}`,
                      labelEn: `Procedure stage: ${localizeStatus(item.stage, "en")}`,
                    })
                  }
                  className="w-full text-start group rounded-lg p-1.5 -mx-1.5 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2 text-xs mb-1">
                    <span className="font-semibold text-[#0F2933] group-hover:text-[#0F766E] truncate">
                      {localizeStatus(item.stage, lang)}
                    </span>
                    <span className="font-mono font-bold tabular-nums text-slate-700 shrink-0">
                      {item.count}
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${pct}%`, backgroundColor: barColor }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
