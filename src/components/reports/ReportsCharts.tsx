import React, { useState } from "react";
import { Lock } from "lucide-react";
import { localizeRole, localizeStatus, useI18n } from "../../i18n.tsx";
import { formatSar } from "../ui.tsx";
import type { ReportsOverviewResponse } from "./ReportsTypes.ts";

const PALETTE = ["#17243A", "#167D83", "#D69A36", "#047857", "#475569", "#B45309", "#BE123C", "#64748B"];

export function CashflowGroupedBarChart({
  finance,
  masked,
}: {
  finance: ReportsOverviewResponse["finance"];
  masked: boolean;
}) {
  const { lang, t } = useI18n();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (masked || !finance) {
    return (
      <div className="border border-slate-200 rounded-xl p-6 bg-slate-50/70 flex flex-col items-center justify-center text-center min-h-[260px]">
        <Lock className="w-7 h-7 text-slate-400 mb-2" />
        <div className="text-sm font-bold text-[#17243A]">
          {t("المؤشرات والرسوم المالية محجوبة", "Financial Analytics Masked")}
        </div>
        <div className="text-xs text-slate-500 mt-1 max-w-md">
          {t(
            "حسابك مقيّد بصلاحية إخفاء المبالغ المالية، لذلك تم إخفاء التدفقات النقدية وأرقام الفواتير والتحصيل.",
            "Your account has financial amount masking enabled, so billing and cashflow charts are restricted."
          )}
        </div>
      </div>
    );
  }

  const series =
    finance.monthlyCashflow.length > 0
      ? finance.monthlyCashflow
      : [
          {
            period: "current",
            labelAr: t("الإجمالي الحالي", "Current Total"),
            labelEn: "Current Total",
            invoicedSar: finance.totalInvoicedSar,
            collectedSar: finance.totalCollectedSar,
            expensesSar: finance.totalExpensesSar,
            cashSurplusSar: finance.cashSurplusSar,
          },
        ];

  const maxVal = Math.max(
    1,
    ...series.flatMap((s) => [
      Math.abs(s.invoicedSar),
      Math.abs(s.collectedSar),
      Math.abs(s.expensesSar),
      Math.abs(s.cashSurplusSar),
    ])
  );

  const legend = [
    { key: "invoicedSar" as const, label: t("المفوتر", "Invoiced"), color: "#17243A" },
    { key: "collectedSar" as const, label: t("المحصّل", "Collected"), color: "#167D83" },
    { key: "expensesSar" as const, label: t("المصروفات", "Expenses"), color: "#D69A36" },
    { key: "cashSurplusSar" as const, label: t("الفائض النقدي التشغيلي", "Cash Surplus"), color: "#047857" },
  ];

  const activePoint = hoveredIdx !== null ? series[hoveredIdx] : series[series.length - 1];

  return (
    <div className="border border-slate-200 rounded-xl p-4 sm:p-5 bg-white">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="text-sm font-bold text-[#17243A]">
            {t("التدفقات النقدية والفوترة (ريال سعودي)", "Financial Cashflow & Billing (SAR)")}
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {t(
              "مقارنة المفوتر والمحصّل والمصروفات؛ الفائض النقدي التشغيلي يعكس التدفق النقدي الفعلي لا صافي الربح المحاسبي.",
              "Compares Invoiced, Collected & Expenses; Operational Cash Surplus represents actual cash flow rather than accrual profit."
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          {legend.map((item) => (
            <span key={item.key} className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
              <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: item.color }} />
              <span>{item.label}</span>
            </span>
          ))}
        </div>
      </div>

      {/* Interactive Tooltip Banner */}
      {activePoint && (
        <div className="mb-4 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-[#17243A]">
            {lang === "ar" ? activePoint.labelAr : activePoint.labelEn}
          </span>
          <div className="flex flex-wrap items-center gap-4">
            {legend.map((l) => (
              <span key={l.key} className="inline-flex items-center gap-1.5">
                <span className="text-slate-500">{l.label}:</span>
                <span className="font-mono font-bold tabular-nums" dir="ltr" style={{ color: l.color }}>
                  {formatSar(activePoint[l.key], lang)}
                </span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Responsive SVG Grouped Bar Chart */}
      <div className="w-full overflow-x-auto">
        <div className="min-w-[420px]">
          <svg
            viewBox={`0 0 ${Math.max(460, series.length * 110)} 210`}
            className="w-full h-52 overflow-visible"
            role="img"
            aria-label={t("رسم بياني للتدفقات النقدية", "Cashflow grouped bar chart")}
          >
            {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
              const y = 170 - ratio * 145;
              const val = Math.round(maxVal * ratio);
              return (
                <g key={ratio}>
                  <line x1={52} y1={y} x2={Math.max(450, series.length * 110 - 10)} y2={y} stroke="#E2E8F0" strokeDasharray="3 3" />
                  <text x={46} y={y + 4} textAnchor="end" fontSize="9.5" fill="#64748B" fontFamily="monospace">
                    {val >= 1000 ? `${Math.round(val / 1000)}k` : val}
                  </text>
                </g>
              );
            })}

            {series.map((bucket, idx) => {
              const groupWidth = (Math.max(400, series.length * 110 - 66)) / series.length;
              const xStart = 60 + idx * groupWidth + Math.max(4, (groupWidth - 74) / 2);
              const isActive = hoveredIdx === idx;
              const bars = [
                { val: Math.max(0, bucket.invoicedSar), color: "#17243A" },
                { val: Math.max(0, bucket.collectedSar), color: "#167D83" },
                { val: Math.max(0, bucket.expensesSar), color: "#D69A36" },
                { val: Math.max(0, bucket.cashSurplusSar), color: bucket.cashSurplusSar < 0 ? "#BE123C" : "#047857" },
              ];

              return (
                <g
                  key={bucket.period}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => setHoveredIdx(idx)}
                  className="cursor-pointer"
                >
                  {isActive && (
                    <rect
                      x={xStart - 6}
                      y={16}
                      width={82}
                      height={160}
                      rx={6}
                      fill="#F1F5F9"
                    />
                  )}
                  {bars.map((b, bIdx) => {
                    const h = Math.max(b.val > 0 ? 4 : 1, (b.val / maxVal) * 145);
                    const bx = xStart + bIdx * 18;
                    const by = 170 - h;
                    return (
                      <rect
                        key={bIdx}
                        x={bx}
                        y={by}
                        width={14}
                        height={h}
                        rx={3}
                        fill={b.color}
                        opacity={hoveredIdx === null || isActive ? 1 : 0.6}
                      />
                    );
                  })}
                  <text
                    x={xStart + 34}
                    y={192}
                    textAnchor="middle"
                    fontSize="10.5"
                    fontWeight={isActive ? "700" : "500"}
                    fill="#17243A"
                  >
                    {lang === "ar" ? bucket.labelAr : bucket.labelEn}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </div>
  );
}

export function RecruitmentFunnelChart({
  pipelineFunnel,
}: {
  pipelineFunnel: ReportsOverviewResponse["pipelineFunnel"];
}) {
  const { lang, t } = useI18n();
  const [hoveredStage, setHoveredStage] = useState<string | null>(null);
  const maxCount = Math.max(1, ...pipelineFunnel.map((s) => s.count));

  const stageColors = ["#17243A", "#1E3A5F", "#167D83", "#2A9D8F", "#D69A36", "#047857"];

  return (
    <div className="border border-slate-200 rounded-xl p-4 sm:p-5 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div>
          <h3 className="text-sm font-bold text-[#17243A]">
            {t("قمع مسار الاستقدام الشامل", "End-to-End Recruitment Pipeline Funnel")}
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {t(
              "تتبع التحول من الطلبات المفتوحة وحتى إغلاق بوابة التسليم الرسمي الموثق.",
              "Tracks conversion from Open Requests through Official Handover Gate completion."
            )}
          </p>
        </div>
      </div>

      <div className="space-y-2.5">
        {pipelineFunnel.map((stage, idx) => {
          const pct = Math.max(8, Math.round((stage.count / maxCount) * 100));
          const prevCount = idx > 0 ? pipelineFunnel[idx - 1].count : stage.count;
          const convPct = idx > 0 && prevCount > 0 ? Math.min(100, Math.round((stage.count / prevCount) * 100)) : 100;
          const isHovered = hoveredStage === stage.key;
          const color = stageColors[idx % stageColors.length];

          return (
            <div
              key={stage.key}
              onMouseEnter={() => setHoveredStage(stage.key)}
              onMouseLeave={() => setHoveredStage(null)}
              onClick={() => setHoveredStage(isHovered ? null : stage.key)}
              className={`rounded-lg p-2.5 transition-colors border ${
                isHovered ? "border-[#167D83] bg-slate-50" : "border-slate-100 hover:bg-slate-50/70"
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                <div className="flex items-center gap-2 font-semibold text-[#17243A]">
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums" dir="ltr">
                    0{idx + 1}
                  </span>
                  <span>{lang === "ar" ? stage.labelAr : stage.labelEn}</span>
                </div>
                <div className="flex items-center gap-3 text-[11px]">
                  {idx > 0 && (
                    <span className="text-slate-500 font-mono tabular-nums" dir="ltr">
                      {t("نسبة التحول:", "Conv:")} {convPct}%
                    </span>
                  )}
                  <span className="font-mono font-extrabold text-sm text-[#17243A] tabular-nums" dir="ltr">
                    {stage.count}
                  </span>
                </div>
              </div>
              <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{ width: `${pct}%`, backgroundColor: color }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function DonutBreakdownCard({
  title,
  entries,
  localizeKeys = true,
}: {
  title: string;
  entries: Array<{ key: string; count: number }>;
  localizeKeys?: boolean;
}) {
  const { lang, t } = useI18n();
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const total = entries.reduce((s, e) => s + e.count, 0);

  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  let cumulative = 0;

  const activeEntry = entries.find((e) => e.key === hoveredKey) || null;

  return (
    <div className="border border-slate-200 rounded-xl p-4 bg-white flex flex-col justify-between overflow-hidden min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3 min-w-0">
        <h4 className="text-xs font-bold text-[#17243A] min-w-0 flex-1 leading-snug" title={title}>
          {title}
        </h4>
        <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0" dir="ltr">
          {t("الإجمالي:", "Total:")} {total}
        </span>
      </div>

      {total === 0 ? (
        <div className="py-8 text-center text-xs text-slate-400">
          {t("لا توجد بيانات ضمن النطاق المحدد", "No records in selected filter")}
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row items-center gap-4 min-w-0">
          <div className="relative w-28 h-28 shrink-0">
            <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
              <circle cx="50" cy="50" r={radius} fill="none" stroke="#F1F5F9" strokeWidth="14" />
              {entries
                .filter((e) => e.count > 0)
                .map((e, idx) => {
                  const pct = e.count / total;
                  const dash = pct * circumference;
                  const offset = -cumulative * circumference;
                  cumulative += pct;
                  const color = PALETTE[idx % PALETTE.length];
                  const isActive = hoveredKey === e.key;
                  return (
                    <circle
                      key={e.key}
                      cx="50"
                      cy="50"
                      r={radius}
                      fill="none"
                      stroke={color}
                      strokeWidth={isActive ? "17" : "14"}
                      strokeDasharray={`${dash} ${circumference}`}
                      strokeDashoffset={offset}
                      onMouseEnter={() => setHoveredKey(e.key)}
                      onMouseLeave={() => setHoveredKey(null)}
                      onClick={() => setHoveredKey(isActive ? null : e.key)}
                      className="cursor-pointer transition-all duration-150"
                    />
                  );
                })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-base font-extrabold font-mono text-[#17243A] tabular-nums" dir="ltr">
                {activeEntry ? activeEntry.count : total}
              </span>
              <span className="text-[9.5px] text-slate-500 max-w-[66px] truncate text-center">
                {activeEntry
                  ? `${Math.round((activeEntry.count / total) * 100)}%`
                  : t("سجل", "Total")}
              </span>
            </div>
          </div>

          <div className="flex-1 w-full min-w-0 space-y-1.5 text-xs">
            {entries.map((e, idx) => {
              const color = PALETTE[idx % PALETTE.length];
              const pct = total > 0 ? Math.round((e.count / total) * 100) : 0;
              const label = localizeKeys ? localizeStatus(e.key, lang) : e.key;
              return (
                <button
                  key={e.key}
                  type="button"
                  title={`${label} — ${e.count} (${pct}%)`}
                  onMouseEnter={() => setHoveredKey(e.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                  onClick={() => setHoveredKey(hoveredKey === e.key ? null : e.key)}
                  className={`w-full min-w-0 flex items-center justify-between gap-2 px-2 py-1 rounded text-start transition-colors cursor-pointer ${
                    hoveredKey === e.key ? "bg-slate-100" : "hover:bg-slate-50"
                  }`}
                >
                  <span className="flex items-center gap-1.5 min-w-0 flex-1">
                    <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: color }} />
                    <span className="truncate text-slate-700" title={label}>
                      {label}
                    </span>
                  </span>
                  <span className="font-mono font-bold tabular-nums text-[#17243A] shrink-0" dir="ltr">
                    {e.count} ({pct}%)
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export function StaffAndDelegateSlaCharts({
  employeePerformance,
  delegatePerformance,
}: {
  employeePerformance: ReportsOverviewResponse["employeePerformance"];
  delegatePerformance: ReportsOverviewResponse["delegatePerformance"];
}) {
  const { lang, t } = useI18n();
  const topStaff = [...employeePerformance]
    .sort((a, b) => b.auditActions + b.requestsAssigned - (a.auditActions + a.requestsAssigned))
    .slice(0, 6);
  const maxStaffScore = Math.max(
    1,
    ...topStaff.map((s) => s.requestsAssigned + s.offersCreated + s.proceduresHandled + s.auditActions)
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Staff Productivity Bar Chart */}
      <div className="border border-slate-200 rounded-xl p-4 sm:p-5 bg-white">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-bold text-[#17243A]">
            {t("إنتاجية فريق العمل والعمليات الموثقة", "Staff Productivity & Audited Operations")}
          </h3>
        </div>
        {topStaff.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">{t("لا توجد بيانات", "No staff data")}</div>
        ) : (
          <div className="space-y-3">
            {topStaff.map((emp) => {
              const totalActivity = emp.requestsAssigned + emp.offersCreated + emp.proceduresHandled + emp.auditActions;
              const widthPct = Math.max(4, Math.round((totalActivity / maxStaffScore) * 100));
              return (
                <div key={emp.id} className="text-xs">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="truncate font-semibold text-[#17243A]">
                      {emp.fullName}{" "}
                      <span className="text-[11px] font-normal text-slate-500">· {localizeRole(emp.role, lang)}</span>
                    </div>
                    <div className="font-mono font-bold text-[#167D83] tabular-nums shrink-0" dir="ltr">
                      {totalActivity}
                    </div>
                  </div>
                  <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden flex">
                    <div
                      className="h-full bg-[#17243A]"
                      style={{ width: `${Math.round((emp.requestsAssigned / maxStaffScore) * 100)}%` }}
                      title={t("الطلبات", "Requests")}
                    />
                    <div
                      className="h-full bg-[#167D83]"
                      style={{ width: `${Math.round((emp.offersCreated / maxStaffScore) * 100)}%` }}
                      title={t("العروض", "Offers")}
                    />
                    <div
                      className="h-full bg-[#D69A36]"
                      style={{ width: `${Math.round((emp.proceduresHandled / maxStaffScore) * 100)}%` }}
                      title={t("الإجراءات", "Procedures")}
                    />
                    <div
                      className="h-full bg-emerald-600"
                      style={{
                        width: `${Math.max(
                          widthPct -
                            Math.round(
                              ((emp.requestsAssigned + emp.offersCreated + emp.proceduresHandled) / maxStaffScore) * 100
                            ),
                          0
                        )}%`,
                      }}
                      title={t("التدقيق", "Audited Ops")}
                    />
                  </div>
                </div>
              );
            })}
            <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-3 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-[#17243A]" />{t("طلبات", "Requests")}</span>
              <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-[#167D83]" />{t("عروض", "Offers")}</span>
              <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-[#D69A36]" />{t("إجراءات", "Procedures")}</span>
              <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-emerald-600" />{t("عمليات تدقيق", "Audits")}</span>
            </div>
          </div>
        )}
      </div>

      {/* External Delegate SLA Compliance Chart */}
      <div className="border border-slate-200 rounded-xl p-4 sm:p-5 bg-white">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-bold text-[#17243A]">
            {t("التزام المناديب بمدد الإنجاز (SLA)", "External Delegate SLA Compliance")}
          </h3>
        </div>
        {delegatePerformance.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            {t("لا توجد إجراءات خارجية مسجلة للمناديب ضمن الفلتر", "No delegate procedure data")}
          </div>
        ) : (
          <div className="space-y-3">
            {delegatePerformance.map((d) => {
              const tot = Math.max(1, d.totalProcedures);
              const onTimePct = d.totalProcedures > 0 ? Math.round((d.onTimeCount / tot) * 100) : 100;
              const overdueOnly = Math.max(0, d.overdueCount - d.unresponsiveCount);
              const overduePct = d.totalProcedures > 0 ? Math.round((overdueOnly / tot) * 100) : 0;
              const unrespPct = d.totalProcedures > 0 ? Math.max(0, 100 - onTimePct - overduePct) : 0;

              return (
                <div key={d.id} className="text-xs">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="truncate font-semibold text-[#17243A]">
                      {d.fullName}
                      {d.country ? <span className="text-[11px] font-normal text-slate-500"> · {d.country}</span> : null}
                    </div>
                    <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums" dir="ltr">
                      <span className="text-slate-500">{d.onTimeCount}/{d.totalProcedures}</span>
                      <span
                        className={`font-extrabold ${
                          d.complianceRate >= 80
                            ? "text-emerald-700"
                            : d.complianceRate >= 50
                              ? "text-[#D69A36]"
                              : "text-rose-700"
                        }`}
                      >
                        {d.complianceRate}%
                      </span>
                    </div>
                  </div>
                  <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden flex">
                    <div className="h-full bg-emerald-600" style={{ width: `${onTimePct}%` }} title={t("في الموعد", "On Time")} />
                    <div className="h-full bg-[#D69A36]" style={{ width: `${overduePct}%` }} title={t("متأخر", "Overdue")} />
                    <div className="h-full bg-rose-600" style={{ width: `${unrespPct}%` }} title={t("لا يرد", "Unresponsive")} />
                  </div>
                </div>
              );
            })}
            <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-3 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-emerald-600" />{t("في الموعد", "On Time")}</span>
              <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-[#D69A36]" />{t("متأخر عن SLA", "Overdue SLA")}</span>
              <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-rose-600" />{t("عدم رد (24 ساعة)", "Unresponsive (24h)")}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
