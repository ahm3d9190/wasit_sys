import React from "react";
import {
  Scale,
  Clock,
  CheckCircle2,
  ArrowUpLeft,
  ArrowUpRight,
  AlertTriangle,
} from "lucide-react";
import { localizeProfession, localizeStatus, useI18n, type SectionKey } from "../i18n.tsx";
import type { NavigationFilter } from "../lib/navFocus.ts";

export interface SupplyDemandGapItem {
  roleKey: string;
  profession: string;
  aliases?: string[];
  remainingDemand: number;
  availableSupply: number;
  delta: number;
  status: "SHORTAGE" | "SURPLUS" | "BALANCED";
}

export interface SupplyDemandGapData {
  summary: {
    totalRemainingDemand: number;
    totalAvailableSupply: number;
    netDelta: number;
    shortageRolesCount: number;
    surplusRolesCount: number;
    balancedRolesCount: number;
  };
  items: SupplyDemandGapItem[];
}

export interface SlaCaseItem {
  id: string;
  category: "HANDOVER_DELAY" | "MEDICAL_REPLACEMENT" | "PROCEDURE_DELAY" | "CLIENT_RESPONSE";
  recordCode: string;
  titleAr: string;
  titleEn: string;
  detailAr: string;
  detailEn: string;
  stage: string;
  section: SectionKey;
  targetId: string;
  elapsedHours: number;
  slaHours: number;
  status: "OVERDUE" | "AT_RISK" | "ON_TRACK";
  sinceAt: string;
}

export interface SlaTrackingData {
  summary: {
    totalTracked: number;
    overdueCount: number;
    atRiskCount: number;
    onTrackCount: number;
    complianceRatePct: number;
    byCategory: {
      handoverDelay: number;
      medicalReplacement: number;
      procedureDelay: number;
      clientResponseDelay: number;
    };
  };
  items: SlaCaseItem[];
}

export interface ConversionMetricsData {
  headlineAcceptancePct: number;
  offerAcceptanceRatePct: number | null;
  acceptedOffers: number;
  rejectedOffers: number;
  pendingOffers: number;
  totalOffers: number;
  interviewPassRatePct: number | null;
  acceptedInterviews: number;
  rejectedInterviews: number;
  completedInterviews: number;
  evaluationApprovalRatePct: number | null;
  approvedEvaluations: number;
  rejectedEvaluations: number;
  allocationRatePct: number;
  deliveryRatePct: number;
}

function formatDurationCompact(hours: number, lang: "ar" | "en"): string {
  if (hours < 24) {
    return lang === "ar" ? `${hours} س` : `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  const rem = hours % 24;
  if (rem === 0) {
    return lang === "ar" ? `${days} يوم` : `${days}d`;
  }
  return lang === "ar" ? `${days}ي ${rem}س` : `${days}d ${rem}h`;
}

export function DashboardExecutiveInsights({
  supplyDemandGap,
  slaTracking,
  conversionMetrics,
  onNavigate,
}: {
  supplyDemandGap?: SupplyDemandGapData;
  slaTracking?: SlaTrackingData;
  conversionMetrics?: ConversionMetricsData;
  onNavigate: (section: SectionKey, filter?: NavigationFilter) => void;
}) {
  const { lang, isRtl, t } = useI18n();
  const ArrowIcon = isRtl ? ArrowUpLeft : ArrowUpRight;

  if (!supplyDemandGap && !slaTracking && !conversionMetrics) return null;

  const netDelta = supplyDemandGap?.summary.netDelta ?? 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-6">
      {/* 1. Supply vs. Demand Gap (مؤشر العجز والفائض) */}
      {supplyDemandGap && (
        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-2 mb-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Scale className="w-4 h-4 text-[#0F766E] shrink-0" />
                  <h2 className="text-sm font-bold text-[#0F2933]">
                    {t("مؤشر العجز والفائض", "Supply vs. Demand Gap")}
                  </h2>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t(
                    "مقارنة المتبقي من الطلبات مع المرشحين المتاحين للمطابقة",
                    "Remaining unfilled demand vs. available matching candidates"
                  )}
                </p>
              </div>
              <div className="text-end shrink-0">
                <div
                  dir="ltr"
                  className={`text-lg font-bold font-mono tabular-nums leading-tight ${
                    netDelta < 0
                      ? "text-rose-700"
                      : netDelta > 0
                        ? "text-emerald-700"
                        : "text-[#0F766E]"
                  }`}
                >
                  {netDelta > 0 ? `+${netDelta}` : netDelta}
                </div>
                <div
                  className={`text-[11px] font-semibold ${
                    netDelta < 0
                      ? "text-rose-700"
                      : netDelta > 0
                        ? "text-emerald-700"
                        : "text-[#0F766E]"
                  }`}
                >
                  {netDelta < 0
                    ? t("عجز صافٍ", "Net Shortage")
                    : netDelta > 0
                      ? t("فائض صافٍ", "Net Surplus")
                      : t("متوازن", "Balanced")}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 pb-3 border-b border-slate-100 tabular-nums">
              <span>
                {t("المتبقي:", "Demand:")}{" "}
                <strong className="text-[#0F2933] font-mono">
                  {supplyDemandGap.summary.totalRemainingDemand}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {t("المتاح:", "Supply:")}{" "}
                <strong className="text-[#0F766E] font-mono">
                  {supplyDemandGap.summary.totalAvailableSupply}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-rose-700 font-semibold">
                {t(
                  `عجز: ${supplyDemandGap.summary.shortageRolesCount}`,
                  `Shortage: ${supplyDemandGap.summary.shortageRolesCount}`
                )}
              </span>
            </div>

            <div className="divide-y divide-slate-100 mt-1">
              {supplyDemandGap.items.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  {t("لا يوجد عجز أو فائض مسجل في هذه الفترة", "No supply/demand gap in this period")}
                </div>
              ) : (
                supplyDemandGap.items.slice(0, 5).map((item) => {
                  const localizedRole = localizeProfession(item.profession, lang);
                  const isShortage = item.status === "SHORTAGE";
                  const isSurplus = item.status === "SURPLUS";
                  return (
                    <button
                      key={item.roleKey}
                      type="button"
                      onClick={() =>
                        onNavigate(isShortage ? "requests" : "candidates", {
                          role: item.profession,
                          roleAliases: item.aliases,
                          metric: isShortage ? "ruq" : undefined,
                          status: isShortage ? undefined : "AVAILABLE_FOR_MATCHING",
                          labelAr: isShortage
                            ? `عجز مهنة: ${item.profession} (المتبقي ${item.remainingDemand})`
                            : `متاحون لمهنة: ${item.profession}`,
                          labelEn: isShortage
                            ? `Shortage: ${localizedRole} (Remaining ${item.remainingDemand})`
                            : `Available pool: ${localizedRole}`,
                        })
                      }
                      className="w-full py-2.5 flex items-center justify-between gap-2 text-start hover:bg-slate-50 -mx-2 px-2 rounded-lg transition-colors cursor-pointer group"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#0F2933] group-hover:text-[#0F766E] truncate">
                          {localizedRole}
                        </div>
                        <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                          {t(
                            `متاح ${item.availableSupply} · متبقي ${item.remainingDemand}`,
                            `Avail ${item.availableSupply} · Need ${item.remainingDemand}`
                          )}
                        </div>
                      </div>
                      <div className="text-end shrink-0">
                        <div
                          dir="ltr"
                          className={`text-xs font-mono font-bold tabular-nums ${
                            isShortage
                              ? "text-rose-700"
                              : isSurplus
                                ? "text-emerald-700"
                                : "text-[#0F766E]"
                          }`}
                        >
                          {item.delta > 0 ? `+${item.delta}` : item.delta}
                        </div>
                        <div
                          className={`text-[10px] font-semibold ${
                            isShortage
                              ? "text-rose-700"
                              : isSurplus
                                ? "text-emerald-700"
                                : "text-slate-500"
                          }`}
                        >
                          {isShortage
                            ? t("عجز", "Shortage")
                            : isSurplus
                              ? t("فائض", "Surplus")
                              : t("متوازن", "Balanced")}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </section>
      )}

      {/* 2. SLA / Delay Follow-up Summary (متابعة الالتزام والمهل الزمنية) */}
      {slaTracking && (
        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-2 mb-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#C9A227] shrink-0" />
                  <h2 className="text-sm font-bold text-[#0F2933]">
                    {t("متابعة الالتزام والمهل الزمنية", "SLA & Delay Follow-up")}
                  </h2>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t(
                    "رصد الحالات المتأخرة في التسليم، الفحص، التأشيرات، ورد العميل",
                    "Tracks overdue handovers, medical/visa stages, and client responses"
                  )}
                </p>
              </div>
              <div className="text-end shrink-0">
                <div
                  dir="ltr"
                  className={`text-lg font-bold font-mono tabular-nums leading-tight ${
                    slaTracking.summary.overdueCount > 0 ? "text-rose-700" : "text-emerald-700"
                  }`}
                >
                  {slaTracking.summary.complianceRatePct}%
                </div>
                <div className="text-[11px] font-semibold text-slate-500">
                  {t("التزام بالمهل", "SLA On-Time")}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 pb-3 border-b border-slate-100 tabular-nums">
              <span className="text-rose-700 font-semibold">
                {t(
                  `متأخر: ${slaTracking.summary.overdueCount}`,
                  `Overdue: ${slaTracking.summary.overdueCount}`
                )}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-[#C9A227] font-semibold">
                {t(
                  `قريب من المهلة: ${slaTracking.summary.atRiskCount}`,
                  `At Risk: ${slaTracking.summary.atRiskCount}`
                )}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {t(
                  `ضمن المهلة: ${slaTracking.summary.onTrackCount}`,
                  `On Track: ${slaTracking.summary.onTrackCount}`
                )}
              </span>
            </div>

            <div className="divide-y divide-slate-100 mt-1">
              {slaTracking.items.length === 0 ? (
                <div className="py-8 text-center text-xs text-emerald-700 font-medium">
                  {t("لا توجد حالات متأخرة حالياً ضمن الفترة المحددة", "No delayed SLA cases in this period")}
                </div>
              ) : (
                slaTracking.items.slice(0, 4).map((c) => {
                  const isOverdue = c.status === "OVERDUE";
                  const isAtRisk = c.status === "AT_RISK";
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() =>
                        onNavigate(c.section, {
                          highlight: c.recordCode,
                          stage: c.section === "procedures" ? c.stage : undefined,
                          labelAr: `${c.titleAr} (${c.recordCode})`,
                          labelEn: `${c.titleEn} (${c.recordCode})`,
                        })
                      }
                      className="w-full py-2.5 flex items-start justify-between gap-2 text-start hover:bg-slate-50 -mx-2 px-2 rounded-lg transition-colors cursor-pointer group"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span
                            dir="ltr"
                            className="inline-block font-mono text-[11px] font-bold text-[#0F2933] group-hover:text-[#0F766E] tabular-nums"
                          >
                            {c.recordCode}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="text-xs font-semibold text-[#0F2933] truncate">
                            {localizeStatus(c.stage, lang)}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          {lang === "ar" ? c.detailAr : c.detailEn}
                        </div>
                      </div>
                      <div className="text-end shrink-0">
                        <div
                          dir="ltr"
                          className={`text-xs font-mono font-bold tabular-nums inline-flex items-center gap-1 ${
                            isOverdue
                              ? "text-rose-700"
                              : isAtRisk
                                ? "text-[#C9A227]"
                                : "text-emerald-700"
                          }`}
                        >
                          {isOverdue && <AlertTriangle className="w-3 h-3 shrink-0" />}
                          <span>{formatDurationCompact(c.elapsedHours, lang)}</span>
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono tabular-nums" dir="ltr">
                          / {formatDurationCompact(c.slaHours, lang)}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </section>
      )}

      {/* 3. Conversion / Acceptance Rate Indicator (معدل التحويل والقبول) */}
      {conversionMetrics && (
        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-2 mb-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#0F766E] shrink-0" />
                  <h2 className="text-sm font-bold text-[#0F2933]">
                    {t("معدل التحويل والقبول", "Conversion & Acceptance Rate")}
                  </h2>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t(
                    "كفاءة قبول المرشحين وتحويلهم عبر العروض والمقابلات والحجز",
                    "Candidate acceptance and conversion across offers, interviews & allocation"
                  )}
                </p>
              </div>
              <div className="text-end shrink-0">
                <div
                  dir="ltr"
                  className="text-lg font-bold font-mono tabular-nums text-[#0F766E] leading-tight"
                >
                  {conversionMetrics.headlineAcceptancePct}%
                </div>
                <div className="text-[11px] font-semibold text-slate-500">
                  {t("معدل القبول", "Acceptance")}
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-100">
              {/* Offer Acceptance */}
              <button
                type="button"
                onClick={() => onNavigate("matching")}
                className="w-full text-start group rounded-lg p-1.5 -mx-1.5 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 text-xs mb-1">
                  <span className="font-semibold text-[#0F2933] group-hover:text-[#0F766E]">
                    {t("قبول عروض العملاء", "Client Offer Acceptance")}
                  </span>
                  <span dir="ltr" className="font-mono font-bold tabular-nums text-[#0F2933]">
                    {conversionMetrics.offerAcceptanceRatePct !== null
                      ? `${conversionMetrics.offerAcceptanceRatePct}%`
                      : "—"}
                  </span>
                </div>
                <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#0F766E] rounded-full"
                    style={{ width: `${conversionMetrics.offerAcceptanceRatePct ?? 0}%` }}
                  />
                </div>
                <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                  {t(
                    `مقبول ${conversionMetrics.acceptedOffers} · مرفوض ${conversionMetrics.rejectedOffers} · معلق ${conversionMetrics.pendingOffers}`,
                    `Accepted ${conversionMetrics.acceptedOffers} · Rejected ${conversionMetrics.rejectedOffers} · Pending ${conversionMetrics.pendingOffers}`
                  )}
                </div>
              </button>

              {/* Interview Pass Rate */}
              <button
                type="button"
                onClick={() => onNavigate("interviews")}
                className="w-full text-start group rounded-lg p-1.5 -mx-1.5 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 text-xs mb-1">
                  <span className="font-semibold text-[#0F2933] group-hover:text-[#0F766E]">
                    {t("اجتياز المقابلات", "Interview Pass Rate")}
                  </span>
                  <span dir="ltr" className="font-mono font-bold tabular-nums text-[#0F2933]">
                    {conversionMetrics.interviewPassRatePct !== null
                      ? `${conversionMetrics.interviewPassRatePct}%`
                      : "—"}
                  </span>
                </div>
                <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#C9A227] rounded-full"
                    style={{ width: `${conversionMetrics.interviewPassRatePct ?? 0}%` }}
                  />
                </div>
                <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                  {t(
                    `مكتمل مقبول ${conversionMetrics.acceptedInterviews} من ${conversionMetrics.completedInterviews}`,
                    `Passed ${conversionMetrics.acceptedInterviews} of ${conversionMetrics.completedInterviews} completed`
                  )}
                </div>
              </button>

              {/* Internal Evaluation Approval */}
              <button
                type="button"
                onClick={() =>
                  onNavigate("candidates", {
                    status: "AVAILABLE_FOR_MATCHING",
                    labelAr: "المرشحون المعتمدون والمتاحون",
                    labelEn: "Approved & available candidates",
                  })
                }
                className="w-full text-start group rounded-lg p-1.5 -mx-1.5 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 text-xs mb-1">
                  <span className="font-semibold text-[#0F2933] group-hover:text-[#0F766E]">
                    {t("اعتماد التقييم الداخلي", "Internal Screening Approval")}
                  </span>
                  <span dir="ltr" className="font-mono font-bold tabular-nums text-[#0F2933]">
                    {conversionMetrics.evaluationApprovalRatePct !== null
                      ? `${conversionMetrics.evaluationApprovalRatePct}%`
                      : "—"}
                  </span>
                </div>
                <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 rounded-full"
                    style={{ width: `${conversionMetrics.evaluationApprovalRatePct ?? 0}%` }}
                  />
                </div>
                <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                  {t(
                    `معتمد ${conversionMetrics.approvedEvaluations} · مرفوض ${conversionMetrics.rejectedEvaluations}`,
                    `Approved ${conversionMetrics.approvedEvaluations} · Rejected ${conversionMetrics.rejectedEvaluations}`
                  )}
                </div>
              </button>

              {/* Allocation Conversion */}
              <button
                type="button"
                onClick={() =>
                  onNavigate("requests", {
                    metric: "aaq",
                    labelAr: "الطلبات ذات المقاعد المحجوزة",
                    labelEn: "Requests with allocated slots",
                  })
                }
                className="w-full pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-xs font-semibold text-[#0F2933] hover:text-[#0F766E] transition-colors cursor-pointer"
              >
                <span>
                  {t("نسبة تغطية الحجز من المطلوب الفعلي", "Allocation vs. Net Demand")}
                </span>
                <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#0F766E]">
                  <span dir="ltr">{conversionMetrics.allocationRatePct}%</span>
                  <ArrowIcon className="w-3.5 h-3.5" />
                </span>
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
