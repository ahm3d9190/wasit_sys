import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  RefreshCw,
  ArrowUpLeft,
  ArrowUpRight,
  AlertTriangle,
  Shield,
  Briefcase,
  Users,
  CalendarClock,
  Phone,
  FileUp,
  ClipboardPlus,
  UserPlus,
  Video,
  GitCompareArrows,
  SlidersHorizontal,
  RotateCcw,
  Check,
  ChevronDown,
  ChevronUp,
  Wallet,
  Receipt,
  Layers,
} from "lucide-react";
import { apiRequest, ApiError } from "../lib/api.ts";
import { useAutoSync } from "../hooks/useAutoSync.ts";
import {
  QUANTITY_LABELS,
  localizeAuditAction,
  localizeAuditEntity,
  localizeProfession,
  useI18n,
  type SectionKey,
} from "../i18n.tsx";
import type { NavigationFilter, QuantityMetricKey } from "../lib/navFocus.ts";
import {
  BTN_SECONDARY,
  EmptyState,
  InlineAlert,
  PageHeader,
  StatusText,
  WasitActionButton,
  WasitCard,
  WasitLoadingState,
  formatDateTime,
  formatSar,
} from "../components/ui.tsx";
import { toLatinDigits } from "../shared/latinDigits.ts";
import type {
  JobRoleBreakdownItem,
  RequestProgressPoint,
  StageDistributionItem,
} from "../components/DashboardCharts.tsx";
import type {
  ConversionMetricsData,
  SlaTrackingData,
  SupplyDemandGapData,
} from "../components/DashboardExecutiveInsights.tsx";
import {
  FinancialMedicalHoldCard,
  QuickContactButtons,
  TeamActivityCard,
  TodayTomorrowArrivalsStrip,
  type FinancialMedicalHoldsData,
  type QuickContactTemplateKind,
  type TeamActivitySnapshotData,
  type TodayTomorrowArrivalsData,
} from "../components/DashboardOperationsWidgets.tsx";
import type { AuditLogEntry, OfficeProfile, RecruitmentRequest } from "../shared/types.ts";
import { lazyWithRetry } from "../lib/lazyWithRetry.ts";
import { UserSafeBoundary } from "../core/telemetry/UserSafeBoundary.tsx";

const DashboardCharts = lazyWithRetry(
  () => import("../components/DashboardCharts.tsx").then((m) => ({ default: m.DashboardCharts })),
  "DashboardCharts"
);
const DashboardExecutiveInsights = lazyWithRetry(
  () =>
    import("../components/DashboardExecutiveInsights.tsx").then((m) => ({
      default: m.DashboardExecutiveInsights,
    })),
  "DashboardExecutiveInsights"
);

type DashboardPeriod = "today" | "week" | "month" | "all";

const PERIOD_OPTIONS: Array<{ key: DashboardPeriod; ar: string; en: string }> = [
  { key: "today", ar: "اليوم", en: "Today" },
  { key: "week", ar: "هذا الأسبوع", en: "This Week" },
  { key: "month", ar: "هذا الشهر", en: "This Month" },
  { key: "all", ar: "الكل", en: "All Time" },
];

type DashboardSectionToggleKey =
  | "quickActions"
  | "kpis"
  | "quantities"
  | "arrivals"
  | "holds"
  | "teamActivity"
  | "jobRoles"
  | "insights"
  | "charts"
  | "alerts"
  | "recentRequests"
  | "audit";

type DashboardSectionVisibility = Record<DashboardSectionToggleKey, boolean>;

const DASHBOARD_PREFS_STORAGE_KEY = "wasit_dashboard_sections_v1";

const DEFAULT_SECTION_VISIBILITY: DashboardSectionVisibility = {
  quickActions: true,
  kpis: true,
  quantities: true,
  arrivals: true,
  holds: true,
  teamActivity: true,
  jobRoles: true,
  insights: true,
  charts: true,
  alerts: true,
  recentRequests: true,
  audit: true,
};

const DASHBOARD_SECTION_ITEMS: Array<{
  key: DashboardSectionToggleKey;
  ar: string;
  en: string;
}> = [
  { key: "quickActions", ar: "شريط الإجراءات السريعة", en: "Quick Actions Bar" },
  { key: "kpis", ar: "المؤشرات الرئيسية (KPIs)", en: "Primary KPI Cards" },
  { key: "quantities", ar: "ملخص الكميات الموحدة", en: "Unified Quantity Summary" },
  { key: "arrivals", ar: "شريط وصولات واستلامات اليوم والغد", en: "Today & Tomorrow Arrivals" },
  { key: "holds", ar: "الذمم المالية والفحوصات الطبية المعلقة", en: "Financial & Medical Holds" },
  { key: "teamActivity", ar: "أداء الموظفين والمشرفين", en: "Team Activity Snapshot" },
  { key: "jobRoles", ar: "بطاقات أنواع العمالة حسب المهنة", en: "Job-Role Cards" },
  { key: "insights", ar: "العجز والفائض، المهل، ومعدل القبول", en: "Gap, SLA & Conversion" },
  { key: "charts", ar: "الرسوم البيانية المختصرة", en: "Executive Charts" },
  { key: "alerts", ar: "التنبيهات التشغيلية العاجلة", en: "Operational Alerts" },
  { key: "recentRequests", ar: "أحدث طلبات الاستقدام", en: "Recent Requests" },
  { key: "audit", ar: "سجل التدقيق الأخير", en: "Recent Audit Trail" },
];

function loadSectionVisibility(): DashboardSectionVisibility {
  try {
    const raw = window.localStorage.getItem(DASHBOARD_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SECTION_VISIBILITY };
    const parsed = JSON.parse(raw) as Partial<Record<DashboardSectionToggleKey, unknown>>;
    const merged: DashboardSectionVisibility = { ...DEFAULT_SECTION_VISIBILITY };
    for (const item of DASHBOARD_SECTION_ITEMS) {
      if (typeof parsed[item.key] === "boolean") {
        merged[item.key] = parsed[item.key] as boolean;
      }
    }
    return merged;
  } catch {
    return { ...DEFAULT_SECTION_VISIBILITY };
  }
}

interface UrgentAlertItem {
  id: string;
  severity: "URGENT" | "HIGH" | "MEDIUM";
  titleAr: string;
  titleEn: string;
  detailAr: string;
  detailEn: string;
  section: SectionKey;
  targetId?: string;
  recordCode?: string;
  filterStage?: string;
  scheduledAt?: string | null;
  phone?: string | null;
  customerName?: string | null;
  candidateName?: string | null;
  contactKind?: QuickContactTemplateKind;
}

interface DashboardOverviewResponse {
  period?: DashboardPeriod;
  scope?: "core" | "secondary" | "full";
  office: Pick<OfficeProfile, "id" | "nameAr" | "nameEn">;
  canViewFinance?: boolean;
  canViewAudit?: boolean;
  quickActions?: {
    canUploadCandidate: boolean;
    canCreateRequest: boolean;
    canAddCustomer: boolean;
    canOpenInterviews: boolean;
    canOpenMatching: boolean;
  };
  kpis: {
    activeRequests: number;
    totalRequests: number;
    availableCandidates: number;
    reservedCandidates: number;
    hiredCandidates: number;
    candidatesAddedInPeriod?: number;
    totalCustomers: number;
    activeProcedures: number;
    pendingHandovers: number;
    scheduledInterviews: number;
    totalInvoicedSar: number;
    totalCollectedSar: number;
    outstandingReceivablesSar: number;
    totalExpensesSar: number;
    operationalCashBalanceSar: number;
    quantities: {
      orq: number;
      cq?: number;
      erq: number;
      aaq: number;
      dhq: number;
      ipq: number;
      ruq: number;
    };
  };
  jobRoleBreakdown?: JobRoleBreakdownItem[];
  supplyDemandGap?: SupplyDemandGapData;
  slaTracking?: SlaTrackingData;
  conversionMetrics?: ConversionMetricsData;
  stageDistribution?: StageDistributionItem[];
  requestProgressSeries?: RequestProgressPoint[];
  todayTomorrowArrivals?: TodayTomorrowArrivalsData;
  teamActivitySnapshot?: TeamActivitySnapshotData;
  financialMedicalHolds?: FinancialMedicalHoldsData;
  urgentAlerts: UrgentAlertItem[];
  recentRequests: Array<
    RecruitmentRequest & { customerName: string; customerPhone?: string | null }
  >;
  recentAudit: AuditLogEntry[];
  telemetry?: { totalMs: number; scope: string };
}

type DashboardSecondaryResponse = Pick<
  DashboardOverviewResponse,
  | "period"
  | "scope"
  | "jobRoleBreakdown"
  | "supplyDemandGap"
  | "slaTracking"
  | "conversionMetrics"
  | "stageDistribution"
  | "requestProgressSeries"
  | "teamActivitySnapshot"
  | "financialMedicalHolds"
  | "telemetry"
>;

const dashboardOverviewCache = new Map<DashboardPeriod, DashboardOverviewResponse>();

function recordDashboardTelemetry(entry: {
  period: DashboardPeriod;
  coreMs: number;
  secondaryMs?: number;
  cacheHit: boolean;
  serverCoreMs?: number;
  serverSecondaryMs?: number;
}): void {
  if (typeof window === "undefined") return;
  try {
    (window as unknown as Record<string, unknown>).__WASIT_DASHBOARD_TELEMETRY__ = {
      ...entry,
      recordedAt: new Date().toISOString(),
    };
  } catch {
    // Ignore telemetry assignment errors
  }
}

const UNIFIED_METRICS: Array<{
  key: QuantityMetricKey;
  cls: string;
  hoverBorder: string;
}> = [
  { key: "orq", cls: "text-[#17243A]", hoverBorder: "hover:border-[#17243A]/45" },
  { key: "erq", cls: "text-[#17243A]", hoverBorder: "hover:border-[#17243A]/45" },
  { key: "aaq", cls: "text-[#167D83]", hoverBorder: "hover:border-[#167D83]/60" },
  { key: "ipq", cls: "text-[#B87D1E]", hoverBorder: "hover:border-[#D69A36]/70" },
  { key: "dhq", cls: "text-emerald-700", hoverBorder: "hover:border-emerald-500/60" },
  { key: "ruq", cls: "text-rose-700", hoverBorder: "hover:border-rose-400/70" },
];

export function DashboardView({
  onNavigate,
  onToast,
}: {
  onNavigate: (section: SectionKey, filter?: NavigationFilter) => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { lang, isRtl, t } = useI18n();
  const [period, setPeriod] = useState<DashboardPeriod>("all");
  const [data, setData] = useState<DashboardOverviewResponse | null>(
    () => dashboardOverviewCache.get("all") || null
  );
  const [loading, setLoading] = useState(() => !dashboardOverviewCache.has("all"));
  const [secondaryLoading, setSecondaryLoading] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const loadSeqRef = useRef(0);
  const [selectedRoleKey, setSelectedRoleKey] = useState<string>("ALL");
  const [alertCategory, setAlertCategory] = useState<"ALL" | "procedures" | "interviews" | "requests" | "finance">("ALL");
  const [showAllAlerts, setShowAllAlerts] = useState(false);
  const [secondaryExpanded, setSecondaryExpanded] = useState<boolean>(() => {
    try {
      return typeof window !== "undefined" && window.localStorage.getItem("wasit_dashboard_secondary_v1") === "open";
    } catch {
      return false;
    }
  });
  const toggleSecondaryExpanded = () => {
    setSecondaryExpanded((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("wasit_dashboard_secondary_v1", next ? "open" : "closed");
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };
  const [sectionPrefs, setSectionPrefs] = useState<DashboardSectionVisibility>(loadSectionVisibility);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const customizeMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(DASHBOARD_PREFS_STORAGE_KEY, JSON.stringify(sectionPrefs));
    } catch {
      // Ignore storage quota / private mode failures
    }
  }, [sectionPrefs]);

  useEffect(() => {
    if (!customizeOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (customizeMenuRef.current && !customizeMenuRef.current.contains(e.target as Node)) {
        setCustomizeOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCustomizeOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [customizeOpen]);

  const toggleSection = (key: DashboardSectionToggleKey) => {
    setSectionPrefs((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const resetSectionPrefs = () => {
    setSectionPrefs({ ...DEFAULT_SECTION_VISIBILITY });
    onToast(
      "info",
      t("تمت استعادة عرض جميع أقسام لوحة التحكم الافتراضية", "Restored default dashboard sections")
    );
  };

  const visibleSectionCount = useMemo(
    () => DASHBOARD_SECTION_ITEMS.filter((item) => sectionPrefs[item.key]).length,
    [sectionPrefs]
  );

  const load = async (manual = false, targetPeriod: DashboardPeriod = period, silent = false) => {
    const seq = ++loadSeqRef.current;
    const cached = dashboardOverviewCache.get(targetPeriod) || null;
    if (cached && !silent) {
      setData(cached);
      setLoading(false);
    } else if (!silent && !cached) {
      setLoading(true);
    }
    setSecondaryLoading(true);

    const tStart = performance.now();
    const periodQs = targetPeriod !== "all" ? `&period=${encodeURIComponent(targetPeriod)}` : "";
    const corePromise = apiRequest<DashboardOverviewResponse>(
      `/dashboard/overview?scope=core${periodQs}`
    );
    const secondaryPromise = apiRequest<DashboardSecondaryResponse>(
      `/dashboard/overview?scope=secondary${periodQs}`
    );

    try {
      const coreRes = await corePromise;
      if (seq !== loadSeqRef.current) return;
      const coreMs = +(performance.now() - tStart).toFixed(2);

      setData((prev) => {
        const base = prev && prev.period === targetPeriod ? prev : cached;
        const merged: DashboardOverviewResponse = {
          ...(base || {}),
          ...coreRes,
          jobRoleBreakdown: base?.jobRoleBreakdown,
          supplyDemandGap: base?.supplyDemandGap,
          slaTracking: base?.slaTracking,
          conversionMetrics: base?.conversionMetrics,
          stageDistribution: base?.stageDistribution,
          requestProgressSeries: base?.requestProgressSeries,
          teamActivitySnapshot: base?.teamActivitySnapshot,
          financialMedicalHolds: base?.financialMedicalHolds,
        };
        dashboardOverviewCache.set(targetPeriod, merged);
        return merged;
      });
      setLastUpdatedAt(new Date().toISOString());
      setLoading(false);
      recordDashboardTelemetry({
        period: targetPeriod,
        coreMs,
        cacheHit: Boolean(cached),
        serverCoreMs: coreRes.telemetry?.totalMs,
      });

      if (manual) {
        onToast(
          "success",
          t(
            "تم تحديث مؤشرات لوحة التحكم وبطاقات المهن بأحدث البيانات",
            "Dashboard metrics and job-role cards refreshed with live data"
          )
        );
      }

      try {
        const secRes = await secondaryPromise;
        if (seq !== loadSeqRef.current) return;
        const secondaryMs = +(performance.now() - tStart).toFixed(2);
        setData((prev) => {
          if (!prev) return prev;
          const merged: DashboardOverviewResponse = {
            ...prev,
            jobRoleBreakdown: secRes.jobRoleBreakdown,
            supplyDemandGap: secRes.supplyDemandGap,
            slaTracking: secRes.slaTracking,
            conversionMetrics: secRes.conversionMetrics,
            stageDistribution: secRes.stageDistribution,
            requestProgressSeries: secRes.requestProgressSeries,
            teamActivitySnapshot: secRes.teamActivitySnapshot,
            financialMedicalHolds: secRes.financialMedicalHolds,
          };
          dashboardOverviewCache.set(targetPeriod, merged);
          return merged;
        });
        recordDashboardTelemetry({
          period: targetPeriod,
          coreMs,
          secondaryMs,
          cacheHit: Boolean(cached),
          serverCoreMs: coreRes.telemetry?.totalMs,
          serverSecondaryMs: secRes.telemetry?.totalMs,
        });
      } catch {
        // Non-fatal: primary dashboard remains usable even if secondary analytics fail
      } finally {
        if (seq === loadSeqRef.current) setSecondaryLoading(false);
      }
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setLoading(false);
      setSecondaryLoading(false);
      onToast(
        "error",
        err instanceof ApiError
          ? err.message
          : t("تعذر تحميل لوحة التحكم", "Failed to load dashboard")
      );
    }
  };

  useEffect(() => {
    void load(false, period);
  }, [period]);

  useAutoSync(() => void load(false, period, true), ["all"]);

  const jobRoles = useMemo(() => data?.jobRoleBreakdown || [], [data]);
  const visibleJobRoles = useMemo(() => {
    if (selectedRoleKey === "ALL") return jobRoles;
    return jobRoles.filter((r) => r.roleKey === selectedRoleKey);
  }, [jobRoles, selectedRoleKey]);

  useEffect(() => {
    if (selectedRoleKey !== "ALL" && !jobRoles.some((r) => r.roleKey === selectedRoleKey)) {
      setSelectedRoleKey("ALL");
    }
  }, [jobRoles, selectedRoleKey]);

  if (loading && !data) {
    return (
      <WasitLoadingState
        message={t("جارٍ تحميل المؤشرات الحية...", "Loading live operational metrics...")}
        rows={5}
      />
    );
  }

  if (!data) {
    return <EmptyState message={t("لا توجد بيانات متاحة حالياً", "No data available")} />;
  }

  const { kpis } = data;
  const q = kpis.quantities;
  const officeTitle = data.office.nameAr || data.office.nameEn || "وسيط التعاون للاستقدام";
  const canViewFinance = data.canViewFinance !== false;
  const ArrowIcon = isRtl ? ArrowUpLeft : ArrowUpRight;
  const qa = data.quickActions;

  return (
    <div>
      <PageHeader
        title={t("لوحة التحكم التشغيلية", "Operational Dashboard")}
        subtitle={
          lang === "ar"
            ? `${officeTitle} — مؤشرات حية لمحرك الكميات والمهن والمرشحين والإجراءات الخارجية${canViewFinance ? " والحسابات التشغيلية" : ""}`
            : `${officeTitle} — Live metrics across quantity engine, job roles, candidates, external procedures${canViewFinance ? ", and SAR finance" : ""}`
        }
        actions={
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full lg:w-auto">
            {/* Unified Time Filter (فلتر زمني موحد) */}
            <div
              role="group"
              data-guide-id="dash-time-filter"
              aria-label={t("الفلتر الزمني الموحد", "Unified Time Filter")}
              className="grid grid-cols-4 sm:inline-flex items-center p-1 bg-slate-100 border border-slate-200/80 rounded-xl w-full sm:w-auto max-w-full"
            >
              {PERIOD_OPTIONS.map((opt) => {
                const isActive = period === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setPeriod(opt.key)}
                    className={`min-h-[38px] sm:min-h-0 px-2 sm:px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap text-center cursor-pointer ${
                      isActive
                        ? "bg-teal-700 text-white shadow-sm"
                        : "text-slate-600 hover:text-teal-800"
                    }`}
                  >
                    {lang === "ar" ? opt.ar : opt.en}
                  </button>
                );
              })}
            </div>

            {lastUpdatedAt && (
              <span className="text-[11px] text-slate-500 hidden xl:inline-flex items-center gap-1">
                <span>{t("آخر تحديث:", "Updated:")}</span>
                <span dir="ltr" className="font-mono tabular-nums">
                  {formatDateTime(lastUpdatedAt, lang)}
                </span>
              </span>
            )}

            {/* View Customization Control + Refresh Row (2-col balanced on mobile) */}
            <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
            <div ref={customizeMenuRef} className="relative min-w-0">
              <button
                type="button"
                data-guide-id="dash-customize"
                aria-expanded={customizeOpen}
                aria-haspopup="menu"
                onClick={() => setCustomizeOpen((prev) => !prev)}
                className={`${BTN_SECONDARY} w-full sm:w-auto ${
                  customizeOpen || visibleSectionCount < DASHBOARD_SECTION_ITEMS.length
                    ? "border-[#167D83] text-[#17243A]"
                    : ""
                }`}
              >
                <SlidersHorizontal className="w-4 h-4 text-[#167D83] shrink-0" />
                <span className="truncate">{t("تخصيص العرض", "Customize")}</span>
                <span
                  dir="ltr"
                  className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0"
                >
                  {visibleSectionCount}/{DASHBOARD_SECTION_ITEMS.length}
                </span>
              </button>

              {customizeOpen && (
                <div
                  role="menu"
                  className={`win11-glass-popover absolute top-full mt-2 z-40 w-72 sm:w-80 max-w-[calc(100vw-24px)] p-3.5 ${
                    isRtl ? "start-0 sm:left-0 sm:start-auto" : "end-0 sm:right-0"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 pb-2.5 mb-2 border-b border-slate-100">
                    <div>
                      <div className="text-xs font-bold text-[#17243A]">
                        {t("تخصيص أقسام الصفحة الرئيسية", "Customize Home Sections")}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {t(
                          "تُحفظ تفضيلات العرض تلقائياً على هذا الجهاز",
                          "Preferences are saved automatically on this device"
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={resetSectionPrefs}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#167D83] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{t("الافتراضي", "Reset")}</span>
                    </button>
                  </div>

                  <div className="max-h-72 overflow-y-auto space-y-1">
                    {DASHBOARD_SECTION_ITEMS.map((item) => {
                      const checked = sectionPrefs[item.key];
                      return (
                        <button
                          key={item.key}
                          type="button"
                          role="menuitemcheckbox"
                          aria-checked={checked}
                          onClick={() => toggleSection(item.key)}
                          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs hover:bg-slate-50 transition-colors cursor-pointer text-start"
                        >
                          <span
                            className={
                              checked ? "font-semibold text-[#17243A]" : "text-slate-400"
                            }
                          >
                            {lang === "ar" ? item.ar : item.en}
                          </span>
                          <span
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                              checked
                                ? "bg-[#167D83] border-[#167D83] text-white"
                                : "bg-white border-slate-300 text-transparent"
                            }`}
                          >
                            <Check className="w-3 h-3" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              data-guide-id="dash-refresh"
              disabled={loading}
              onClick={() => void load(true, period)}
              className={`${BTN_SECONDARY} w-full sm:w-auto`}
            >
              <RefreshCw className={`w-4 h-4 shrink-0 ${loading ? "animate-spin" : ""}`} />
              <span>{t("تحديث", "Refresh")}</span>
            </button>
            </div>
          </div>
        }
      />

      {visibleSectionCount === 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-8 text-center mb-6">
          <p className="text-sm font-semibold text-[#17243A]">
            {t("جميع أقسام لوحة التحكم مخفية حالياً.", "All dashboard sections are currently hidden.")}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {t(
              "يمكنك إعادة إظهار الأقسام المطلوبة من زر تخصيص العرض بالأعلى أو استعادة الافتراضي.",
              "Re-enable sections from Customize View above or restore defaults."
            )}
          </p>
          <button
            type="button"
            onClick={resetSectionPrefs}
            className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#167D83] hover:bg-[#12666B] text-white text-xs font-semibold cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{t("استعادة العرض الافتراضي", "Restore Default View")}</span>
          </button>
        </section>
      )}

      {/* 4.2 Compact Quick Action Dock */}
      {sectionPrefs.quickActions &&
        qa &&
        (qa.canUploadCandidate ||
          qa.canCreateRequest ||
          qa.canAddCustomer ||
          qa.canOpenInterviews ||
          qa.canOpenMatching ||
          canViewFinance) && (
          <section
            data-guide-id="dash-quick-actions"
            aria-label={t("إجراءات سريعة", "Quick Actions")}
            className="bg-white border border-[#E2E8F0] rounded-xl p-3 sm:px-3.5 sm:py-2.5 mb-4 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-between gap-2.5 shadow-xs"
          >
            <span className="text-xs font-bold text-[#0F2933] whitespace-nowrap">
              {t("إجراءات سريعة", "Quick Actions")}
            </span>
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 flex-1 sm:justify-end">
              {qa.canUploadCandidate && (
                <WasitActionButton
                  variant="primary"
                  size="compact"
                  className="min-h-[42px] sm:min-h-0 w-full sm:w-auto justify-start sm:justify-center px-3"
                  icon={<FileUp className="w-4 h-4" strokeWidth={1.75} />}
                  onClick={() => onNavigate("candidates", { action: "upload" })}
                >
                  <span className="truncate">{t("رفع سيرة ذاتية", "Upload CV")}</span>
                </WasitActionButton>
              )}
              {qa.canCreateRequest && (
                <WasitActionButton
                  variant="primary"
                  size="compact"
                  className="min-h-[42px] sm:min-h-0 w-full sm:w-auto justify-start sm:justify-center px-3"
                  icon={<ClipboardPlus className="w-4 h-4" strokeWidth={1.75} />}
                  onClick={() => onNavigate("requests", { action: "create" })}
                >
                  <span className="truncate">{t("طلب استقدام جديد", "New Request")}</span>
                </WasitActionButton>
              )}
              {qa.canAddCustomer && (
                <WasitActionButton
                  variant="secondary"
                  size="compact"
                  className="min-h-[42px] sm:min-h-0 w-full sm:w-auto justify-start sm:justify-center px-3"
                  icon={<UserPlus className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />}
                  onClick={() => onNavigate("customers", { action: "create" })}
                >
                  <span className="truncate">{t("إضافة عميل", "Add Client")}</span>
                </WasitActionButton>
              )}
              {qa.canOpenInterviews && (
                <WasitActionButton
                  variant="secondary"
                  size="compact"
                  className="min-h-[42px] sm:min-h-0 w-full sm:w-auto justify-start sm:justify-center px-3"
                  icon={<Video className="w-4 h-4 text-[#C9A227]" strokeWidth={1.75} />}
                  onClick={() => onNavigate("interviews")}
                >
                  <span className="truncate">{t("جدولة مقابلة", "Interviews")}</span>
                </WasitActionButton>
              )}
              {qa.canOpenMatching && (
                <WasitActionButton
                  variant="secondary"
                  size="compact"
                  className="min-h-[42px] sm:min-h-0 w-full sm:w-auto justify-start sm:justify-center px-3"
                  icon={<GitCompareArrows className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />}
                  onClick={() => onNavigate("matching")}
                >
                  <span className="truncate">{t("المطابقة والعروض", "Matching")}</span>
                </WasitActionButton>
              )}
              {canViewFinance && (
                <WasitActionButton
                  variant="secondary"
                  size="compact"
                  className="min-h-[42px] sm:min-h-0 w-full sm:w-auto justify-start sm:justify-center px-3"
                  icon={<Receipt className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />}
                  onClick={() => onNavigate("finance")}
                >
                  <span className="truncate">{t("عرض سعر / فاتورة", "Quote / Invoice")}</span>
                </WasitActionButton>
              )}
            </div>
          </section>
        )}

      {/* 4.3 Primary Executive KPI Grid (2x2 on phones, 4-col on desktop) */}
      {sectionPrefs.kpis && (
        <div data-guide-id="dash-kpi-grid" className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-4 mb-5">
          <button
            type="button"
            onClick={() =>
              onNavigate("requests", {
                status: "ACTIVE",
                labelAr: "الطلبات النشطة فقط",
                labelEn: "Active recruitment requests",
              })
            }
            className="bg-white border border-[#E2E8F0] hover:border-[#0F766E]/60 rounded-xl p-3 sm:p-4 text-start transition-all duration-150 shadow-xs hover:shadow-sm cursor-pointer min-w-0 group"
          >
            <div className="flex items-start sm:items-center justify-between gap-1.5 sm:gap-2">
              <span className="text-[11px] sm:text-xs font-semibold text-[#64748B] leading-tight line-clamp-2">
                {t("طلبات الاستقدام النشطة", "Active Recruitment Requests")}
              </span>
              <span className="w-7 h-7 sm:w-9 sm:h-9 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center text-[#0F2933] group-hover:text-[#0F766E] shrink-0">
                <Briefcase className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.75} />
              </span>
            </div>
            <div className="text-xl sm:text-2xl font-bold text-[#0F2933] tabular-nums mt-1.5 sm:mt-2">
              {kpis.activeRequests}
            </div>
            <div className="text-[11px] sm:text-xs text-[#64748B] mt-1 truncate">
              {t(`من إجمالي ${kpis.totalRequests} طلب`, `Out of ${kpis.totalRequests} total requests`)}
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              onNavigate("candidates", {
                status: "AVAILABLE_FOR_MATCHING",
                labelAr: "المرشحون المتاحون للمطابقة",
                labelEn: "Candidates available for matching",
              })
            }
            className="bg-white border border-[#E2E8F0] hover:border-[#0F766E]/60 rounded-xl p-3 sm:p-4 text-start transition-all duration-150 shadow-xs hover:shadow-sm cursor-pointer min-w-0 group"
          >
            <div className="flex items-start sm:items-center justify-between gap-1.5 sm:gap-2">
              <span className="text-[11px] sm:text-xs font-semibold text-[#64748B] leading-tight line-clamp-2">
                {t("المرشحون المتاحون للمطابقة", "Available for Matching")}
              </span>
              <span className="w-7 h-7 sm:w-9 sm:h-9 rounded-lg bg-[#F0FDFA] border border-[#0F766E]/20 flex items-center justify-center text-[#0F766E] shrink-0">
                <Users className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.75} />
              </span>
            </div>
            <div className="text-xl sm:text-2xl font-bold text-[#0F766E] tabular-nums mt-1.5 sm:mt-2">
              {kpis.availableCandidates}
            </div>
            <div className="text-[11px] sm:text-xs text-[#64748B] mt-1 truncate">
              {t(
                `محجوز: ${kpis.reservedCandidates} · توظيف: ${kpis.hiredCandidates}`,
                `Reserved: ${kpis.reservedCandidates} · Hired: ${kpis.hiredCandidates}`
              )}
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              onNavigate("procedures", {
                stage: kpis.pendingHandovers > 0 ? "ARRIVED_PENDING_HANDOVER" : "ACTIVE",
                labelAr:
                  kpis.pendingHandovers > 0
                    ? "إجراءات بانتظار محضر التسليم"
                    : "الإجراءات الخارجية النشطة",
                labelEn:
                  kpis.pendingHandovers > 0
                    ? "Procedures pending official handover"
                    : "Active external procedures",
              })
            }
            className="bg-white border border-[#E2E8F0] hover:border-[#0F766E]/60 rounded-xl p-3 sm:p-4 text-start transition-all duration-150 shadow-xs hover:shadow-sm cursor-pointer min-w-0 group"
          >
            <div className="flex items-start sm:items-center justify-between gap-1.5 sm:gap-2">
              <span className="text-[11px] sm:text-xs font-semibold text-[#64748B] leading-tight line-clamp-2">
                {t("الإجراءات والمقابلات النشطة", "Active Procedures & Interviews")}
              </span>
              <span
                className={`w-7 h-7 sm:w-9 sm:h-9 rounded-lg border flex items-center justify-center shrink-0 ${
                  kpis.pendingHandovers > 0
                    ? "bg-[#FFFBEB] border-[#C9A227]/35 text-[#C9A227]"
                    : "bg-[#F8FAFC] border-[#E2E8F0] text-[#0F2933]"
                }`}
              >
                <CalendarClock className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.75} />
              </span>
            </div>
            <div className="text-xl sm:text-2xl font-bold text-[#0F2933] tabular-nums mt-1.5 sm:mt-2">
              {kpis.activeProcedures}
            </div>
            <div className="text-[11px] sm:text-xs text-[#64748B] mt-1 truncate">
              {kpis.pendingHandovers > 0
                ? t(
                    `تسليم: ${kpis.pendingHandovers} · مقابلات: ${kpis.scheduledInterviews}`,
                    `Handover: ${kpis.pendingHandovers} · Interviews: ${kpis.scheduledInterviews}`
                  )
                : t(
                    `مقابلات مجدولة: ${kpis.scheduledInterviews}`,
                    `Scheduled Interviews: ${kpis.scheduledInterviews}`
                  )}
            </div>
          </button>

          {canViewFinance ? (
            <button
              type="button"
              onClick={() => onNavigate("finance")}
              className="bg-white border border-[#E2E8F0] hover:border-[#0F766E]/60 rounded-xl p-3 sm:p-4 text-start transition-all duration-150 shadow-xs hover:shadow-sm cursor-pointer min-w-0 group"
            >
              <div className="flex items-start sm:items-center justify-between gap-1.5 sm:gap-2">
                <span className="text-[11px] sm:text-xs font-semibold text-[#64748B] leading-tight line-clamp-2">
                  {t("الموقف المالي التشغيلي", "Operational Financial Position")}
                </span>
                <span className="w-7 h-7 sm:w-9 sm:h-9 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0">
                  <Wallet className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.75} />
                </span>
              </div>
              <div className="text-lg sm:text-2xl font-bold text-emerald-700 tabular-nums mt-1.5 sm:mt-2 truncate">
                {formatSar(kpis.operationalCashBalanceSar, lang)}
              </div>
              <div className="text-[11px] sm:text-xs text-[#64748B] mt-1 truncate">
                {t(
                  `المحصّل: ${formatSar(kpis.totalCollectedSar, lang)}`,
                  `Collected: ${formatSar(kpis.totalCollectedSar, lang)}`
                )}
              </div>
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                onNavigate(kpis.scheduledInterviews > 0 ? "interviews" : "customers", {
                  status: kpis.scheduledInterviews > 0 ? "SCHEDULED" : undefined,
                  labelAr:
                    kpis.scheduledInterviews > 0 ? "المقابلات المجدولة" : "ملفات العملاء",
                  labelEn:
                    kpis.scheduledInterviews > 0 ? "Scheduled interviews" : "Customer profiles",
                })
              }
              className="bg-white border border-[#E2E8F0] hover:border-[#0F766E]/60 rounded-xl p-4 text-start transition-all duration-150 shadow-xs hover:shadow-sm cursor-pointer min-w-0 group"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#64748B]">
                  {t("المقابلات المجدولة والعملاء", "Scheduled Interviews & Clients")}
                </span>
                <span className="w-9 h-9 rounded-lg bg-[#FFFBEB] border border-[#C9A227]/35 flex items-center justify-center text-[#C9A227] shrink-0">
                  <CalendarClock className="w-5 h-5" strokeWidth={1.75} />
                </span>
              </div>
              <div className="text-2xl font-bold text-[#0F2933] tabular-nums mt-2">
                {kpis.scheduledInterviews}
              </div>
              <div className="text-xs text-[#64748B] mt-1.5 truncate">
                {t(
                  `إجمالي العملاء المسجلين: ${kpis.totalCustomers}`,
                  `Total registered clients: ${kpis.totalCustomers}`
                )}
              </div>
            </button>
          )}
        </div>
      )}

      {/* 4.5 Operational Alerts Workspace (Category Filters + Top 5 Default + View All) */}
      {sectionPrefs.alerts && data.urgentAlerts.length > 0 && (() => {
        const filteredAlerts =
          alertCategory === "ALL"
            ? data.urgentAlerts
            : data.urgentAlerts.filter((a) => a.section === alertCategory);
        const visibleAlerts = showAllAlerts ? filteredAlerts : filteredAlerts.slice(0, 6);
        const availableSections = new Set(data.urgentAlerts.map((a) => a.section));
        const categoryTabs: Array<{ key: "ALL" | "procedures" | "interviews" | "requests" | "finance"; ar: string; en: string }> = [
          { key: "ALL", ar: "الكل", en: "All" },
          ...(availableSections.has("procedures") ? [{ key: "procedures" as const, ar: "الإجراءات", en: "Procedures" }] : []),
          ...(availableSections.has("interviews") || data.quickActions?.canOpenInterviews ? [{ key: "interviews" as const, ar: "المقابلات", en: "Interviews" }] : []),
          ...(availableSections.has("requests") || data.quickActions?.canCreateRequest ? [{ key: "requests" as const, ar: "الطلبات", en: "Requests" }] : []),
          ...(data.canViewFinance ? [{ key: "finance" as const, ar: "المالية", en: "Finance" }] : []),
        ];

        return (
          <WasitCard
            className="mb-5"
            padding="compact"
            icon={<AlertTriangle className="w-4 h-4 text-[#C9A227]" strokeWidth={1.75} />}
            title={
              <span className="inline-flex items-center gap-2">
                <span>{t("التنبيهات التشغيلية المتطلّبة للإجراء", "Operational Alerts Workspace")}</span>
                <span
                  dir="ltr"
                  className="inline-flex items-center justify-center rounded-full bg-[#FFFBEB] border border-[#C9A227]/40 px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#92400E]"
                >
                  {filteredAlerts.length}
                </span>
              </span>
            }
            actions={
              <div className="flex flex-wrap items-center gap-1.5">
                {categoryTabs.map((ct) => {
                  const active = alertCategory === ct.key;
                  return (
                    <button
                      key={ct.key}
                      type="button"
                      onClick={() => setAlertCategory(ct.key)}
                      className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? "bg-[#0F766E] text-white"
                          : "bg-white border border-[#E2E8F0] text-[#64748B] hover:text-[#0F2933] hover:bg-[#F0FDFA]"
                      }`}
                    >
                      {lang === "ar" ? ct.ar : ct.en}
                    </button>
                  );
                })}
                {filteredAlerts.length > 6 && (
                  <WasitActionButton
                    variant="ghost"
                    size="compact"
                    onClick={() => setShowAllAlerts((prev) => !prev)}
                  >
                    {showAllAlerts
                      ? t("تقليص", "Show Less")
                      : t(`عرض الكل (${filteredAlerts.length})`, `View All (${filteredAlerts.length})`)}
                  </WasitActionButton>
                )}
              </div>
            }
          >
            {visibleAlerts.length === 0 ? (
              <div className="py-4 text-center text-xs text-[#64748B]">
                {t("لا توجد تنبيهات ضمن هذا التصنيف.", "No alerts in this category.")}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {visibleAlerts.map((alert) => {
                  const handleOpenAlert = () =>
                    onNavigate(alert.section, {
                      highlight: alert.recordCode || alert.targetId,
                      stage: alert.filterStage,
                      labelAr: `${alert.titleAr}${alert.recordCode ? ` (${alert.recordCode})` : ""}`,
                      labelEn: `${alert.titleEn}${alert.recordCode ? ` (${alert.recordCode})` : ""}`,
                    });

                  const isUrgent = alert.severity === "URGENT";
                  const isHigh = alert.severity === "HIGH";
                  const toneCardCls = isUrgent
                    ? "bg-rose-50/70 border-rose-200/90 hover:border-rose-400 hover:bg-rose-50"
                    : isHigh
                      ? "bg-amber-50/70 border-amber-200/90 hover:border-amber-400 hover:bg-amber-50"
                      : "bg-teal-50/60 border-teal-200/80 hover:border-[#0F766E]/60 hover:bg-teal-50/90";
                  const toneBadgeCls = isUrgent
                    ? "bg-rose-100 text-rose-800 border-rose-200"
                    : isHigh
                      ? "bg-amber-100 text-amber-900 border-amber-200"
                      : "bg-teal-100 text-teal-900 border-teal-200";
                  const toneIconCls = isUrgent
                    ? "text-rose-600"
                    : isHigh
                      ? "text-amber-600"
                      : "text-[#0F766E]";

                  return (
                    <article
                      key={alert.id}
                      onClick={(e) => {
                        if (!(e.target as HTMLElement).closest("button, a")) {
                          handleOpenAlert();
                        }
                      }}
                      className={`group rounded-xl border p-3 flex flex-col justify-between gap-2.5 transition-all duration-150 shadow-2xs hover:shadow-sm hover:-translate-y-0.5 cursor-pointer ${toneCardCls}`}
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0 flex-1">
                            <AlertTriangle className={`w-4 h-4 mt-0.5 shrink-0 ${toneIconCls}`} />
                            <button
                              type="button"
                              onClick={handleOpenAlert}
                              className="text-start text-xs sm:text-[13px] font-bold text-[#0F2933] group-hover:text-[#0F766E] transition-colors leading-snug cursor-pointer"
                            >
                              {lang === "ar" ? alert.titleAr : alert.titleEn}
                            </button>
                          </div>
                          {alert.recordCode && (
                            <span
                              dir="ltr"
                              className={`inline-flex items-center px-1.5 py-0.5 rounded-md border font-mono text-[10px] font-bold tabular-nums shrink-0 ${toneBadgeCls}`}
                            >
                              {toLatinDigits(alert.recordCode)}
                            </span>
                          )}
                        </div>

                        <p className="text-[11px] text-[#334155] leading-relaxed line-clamp-2">
                          {toLatinDigits(lang === "ar" ? alert.detailAr : alert.detailEn)}
                        </p>

                        {(alert.scheduledAt || alert.phone) && (
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#475569] pt-0.5">
                            {alert.scheduledAt && (
                              <span className="inline-flex items-center gap-1">
                                <CalendarClock className="w-3 h-3 shrink-0 text-[#0F766E]" />
                                <span dir="ltr" className="inline-block font-mono tabular-nums">
                                  {formatDateTime(alert.scheduledAt, lang)}
                                </span>
                              </span>
                            )}
                            {alert.phone && (
                              <span className="inline-flex items-center gap-1">
                                <Phone className="w-3 h-3 shrink-0 text-[#0F766E]" />
                                <span dir="ltr" className="inline-block font-mono font-semibold tabular-nums">
                                  {toLatinDigits(alert.phone)}
                                </span>
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 mt-auto">
                        <div className="min-w-0">
                          {alert.phone && (
                            <QuickContactButtons
                              phone={alert.phone}
                              template={alert.contactKind || "REQUEST_FOLLOWUP"}
                              officeName={officeTitle}
                              customerName={alert.customerName}
                              candidateName={alert.candidateName}
                              recordCode={alert.recordCode}
                              scheduledText={
                                alert.scheduledAt ? formatDateTime(alert.scheduledAt, lang) : null
                              }
                              compact
                            />
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={handleOpenAlert}
                          className="inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 rounded-lg bg-white border border-slate-200 group-hover:border-[#0F766E] group-hover:text-[#0F766E] text-[11px] font-bold text-[#0F2933] shadow-2xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <span>{t("فتح الإجراء", "Open")}</span>
                          <ArrowIcon className="w-3.5 h-3.5 transition-transform duration-150 group-hover:scale-110" />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </WasitCard>
        );
      })()}

      {/* 4.6 Operational Pulse: Today Arrivals + Team Activity */}
      {(sectionPrefs.arrivals || sectionPrefs.teamActivity) && (
        <div className="space-y-4 mb-5">
          {sectionPrefs.arrivals && (
            <TodayTomorrowArrivalsStrip
              data={data.todayTomorrowArrivals}
              officeName={officeTitle}
              onNavigate={onNavigate}
            />
          )}
          {sectionPrefs.teamActivity && (
            <TeamActivityCard data={data.teamActivitySnapshot} />
          )}
        </div>
      )}

      {/* 4.4 Collapsible Secondary Metrics & Detailed Analytics */}
      {(sectionPrefs.quantities ||
        sectionPrefs.holds ||
        sectionPrefs.jobRoles ||
        sectionPrefs.insights ||
        sectionPrefs.charts) && (
        <section className="mb-5 rounded-xl border border-[#E2E8F0] bg-white shadow-xs overflow-hidden">
          <button
            type="button"
            onClick={toggleSecondaryExpanded}
            aria-expanded={secondaryExpanded}
            className="w-full px-4 py-3 bg-[#F8FAFC]/80 hover:bg-[#F0FDFA]/50 flex items-center justify-between gap-3 text-start transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-lg bg-white border border-[#E2E8F0] flex items-center justify-center text-[#0F766E] shrink-0">
                <Layers className="w-4 h-4" strokeWidth={1.75} />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#0F2933]">
                  {t(
                    "المؤشرات الثانوية والتحليلات التفصيلية",
                    "Secondary Metrics & Detailed Analytics"
                  )}
                </div>
                <div className="text-xs text-[#64748B] truncate">
                  {t(
                    `محرك الكميات (المتبقي: ${q.ruq} · قيد الإجراء: ${q.ipq})، المهن (${jobRoles.length})، والمعلّقات والرسوم البيانية`,
                    `Quantity Engine (Remaining: ${q.ruq} · In Progress: ${q.ipq}), Roles (${jobRoles.length}), Holds & Charts`
                  )}
                </div>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F766E] shrink-0">
              <span>{secondaryExpanded ? t("إخفاء", "Collapse") : t("عرض التفاصيل", "Expand")}</span>
              {secondaryExpanded ? (
                <ChevronUp className="w-4 h-4" strokeWidth={1.75} />
              ) : (
                <ChevronDown className="w-4 h-4" strokeWidth={1.75} />
              )}
            </span>
          </button>

          {secondaryExpanded && (
            <div className="p-4 sm:p-5 border-t border-[#E2E8F0] space-y-5 bg-[#F8FAFC]/40">
              {/* Unified Quantity Engine Summary Bar */}
              {sectionPrefs.quantities && (
                <section className="bg-white border border-[#E2E8F0] rounded-xl p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-[#0F2933]">
                        {t(
                          "ملخص مؤشرات الكميات الموحدة (إجمالي جميع بنود الطلبات)",
                          "Unified Quantity Summary (All Request Line Items)"
                        )}
                      </h2>
                      <p className="text-xs text-[#64748B] mt-0.5 leading-relaxed">
                        {t(
                          "الفعلي = المطلوب أصلاً − الملغي · قيد الإجراء = المحجوز − المسلّم · المتبقي = الفعلي − المحجوز",
                          "Net Needed = Requested − Cancelled · In Progress = Allocated − Delivered · Remaining = Net Needed − Allocated"
                        )}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate("requests")}
                      className="text-xs font-semibold text-[#0F766E] hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <span>{t("استعراض جميع الطلبات", "Inspect All Requests")}</span>
                      <ArrowIcon className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    {UNIFIED_METRICS.map((m) => {
                      const meta = QUANTITY_LABELS[m.key];
                      const val = q[m.key];
                      return (
                        <button
                          key={m.key}
                          type="button"
                          title={lang === "ar" ? meta.tipAr : meta.tipEn}
                          onClick={() =>
                            onNavigate("requests", {
                              metric: m.key,
                              labelAr: `الطلبات حسب مؤشر: ${meta.ar}`,
                              labelEn: `Requests by metric: ${meta.en}`,
                            })
                          }
                          className={`group text-start border border-[#E2E8F0] ${m.hoverBorder} rounded-lg p-3 bg-[#F8FAFC] hover:bg-white transition-colors cursor-pointer`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-semibold text-[#64748B] group-hover:text-[#0F2933] truncate">
                              {lang === "ar" ? meta.ar : meta.en}
                            </span>
                            <ArrowIcon className="w-3.5 h-3.5 text-slate-300 group-hover:text-[#0F766E] transition-colors shrink-0" />
                          </div>
                          <div className={`text-xl font-bold tabular-nums mt-1 ${m.cls}`}>{val}</div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Financial & Medical Holds */}
              {sectionPrefs.holds && (
                <FinancialMedicalHoldCard
                  data={data.financialMedicalHolds}
                  officeName={officeTitle}
                  onNavigate={onNavigate}
                />
              )}

              {/* Interactive Labor Categories Section */}
              {sectionPrefs.jobRoles && jobRoles.length > 0 && (
                <section className="bg-white border border-[#E2E8F0] rounded-xl p-4 sm:p-5">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Briefcase className="w-4 h-4 text-[#0F766E] shrink-0" strokeWidth={1.75} />
                        <h2 className="text-sm font-bold text-[#0F2933]">
                          {t("بطاقات أنواع العمالة حسب المهنة", "Labor Categories by Job Role")}
                        </h2>
                      </div>
                      <p className="text-xs text-[#64748B] mt-0.5 leading-relaxed">
                        {t(
                          "تفصيل مباشر لنفس معادلات محرك الكميات لكل مهنة — انقر على أي رقم للانتقال للطلبات أو المرشحين المصفّين حسب المهنة والحالة.",
                          "Live breakdown using the exact unified quantity formulas per job role — click any metric to open pre-filtered requests or candidates."
                        )}
                      </p>
                    </div>

            {/* Clean Filter Bar */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 max-w-full">
              <button
                type="button"
                onClick={() => setSelectedRoleKey("ALL")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  selectedRoleKey === "ALL"
                    ? "bg-teal-700 text-white shadow-sm"
                    : "bg-white border border-slate-200 text-slate-700 hover:bg-teal-50 hover:border-teal-200"
                }`}
              >
                <span>{t("الكل", "All")}</span>
                <span
                  className={`ms-1.5 font-mono text-[11px] tabular-nums ${
                    selectedRoleKey === "ALL" ? "text-slate-300" : "text-slate-500"
                  }`}
                >
                  {jobRoles.length}
                </span>
              </button>
              {jobRoles.map((role) => {
                const isSelected = selectedRoleKey === role.roleKey;
                const localized = localizeProfession(role.profession, lang);
                return (
                  <button
                    key={role.roleKey}
                    type="button"
                    onClick={() => setSelectedRoleKey(role.roleKey)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-[#167D83] text-white"
                        : "bg-white border border-slate-200 text-slate-700 hover:border-[#167D83] hover:text-[#17243A]"
                    }`}
                  >
                    <span>{localized}</span>
                    <span
                      className={`ms-1.5 font-mono text-[11px] tabular-nums ${
                        isSelected ? "text-white/80" : "text-slate-400"
                      }`}
                    >
                      {role.quantities.erq}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {visibleJobRoles.map((role) => {
              const localizedRole = localizeProfession(role.profession, lang);
              const rq = role.quantities;
              const deliveredPct =
                rq.erq > 0 ? Math.min(100, Math.round((rq.dhq / rq.erq) * 100)) : 0;
              const inProgressPct =
                rq.erq > 0
                  ? Math.min(100 - deliveredPct, Math.round((rq.ipq / rq.erq) * 100))
                  : 0;

              return (
                <div
                  key={role.roleKey}
                  className="border border-slate-200/90 rounded-xl p-4 bg-[#FAFBFD] hover:border-[#167D83]/50 transition-colors flex flex-col justify-between gap-3.5"
                >
                  {/* Card Header */}
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate("requests", {
                            role: role.profession,
                            roleAliases: role.aliases,
                            labelAr: `طلبات مهنة: ${role.profession}`,
                            labelEn: `Requests for role: ${localizedRole}`,
                          })
                        }
                        className="text-start group cursor-pointer min-w-0"
                      >
                        <h3 className="text-sm font-bold text-[#17243A] group-hover:text-[#167D83] transition-colors truncate">
                          {localizedRole}
                        </h3>
                        <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                          {t(
                            `${role.requestCount} طلب · ${role.candidates.available} متاح · ${role.candidates.total} إجمالي المرشحين`,
                            `${role.requestCount} requests · ${role.candidates.available} available · ${role.candidates.total} total workers`
                          )}
                        </div>
                      </button>
                      <div className="text-end shrink-0">
                        <div className="text-[10px] font-semibold text-slate-400">
                          {t("الإنجاز", "Fulfillment")}
                        </div>
                        <div
                          dir="ltr"
                          className="text-xs font-mono font-bold tabular-nums text-[#17243A]"
                        >
                          <span className="text-emerald-700">{rq.dhq}</span>
                          {" / "}
                          <span>{rq.erq}</span>
                        </div>
                      </div>
                    </div>

                    {/* Fulfillment Progress Track */}
                    <div className="mt-2.5 h-1.5 w-full bg-slate-200/80 rounded-full overflow-hidden flex">
                      {deliveredPct > 0 && (
                        <div
                          className="h-full bg-emerald-600"
                          style={{ width: `${deliveredPct}%` }}
                        />
                      )}
                      {inProgressPct > 0 && (
                        <div
                          className="h-full bg-[#D69A36]"
                          style={{ width: `${inProgressPct}%` }}
                        />
                      )}
                    </div>
                  </div>

                  {/* Interactive 6-Metric Grid per Job Role */}
                  <div className="grid grid-cols-3 gap-2">
                    {UNIFIED_METRICS.map((m) => {
                      const meta = QUANTITY_LABELS[m.key];
                      const val = rq[m.key];
                      return (
                        <button
                          key={m.key}
                          type="button"
                          title={`${localizedRole} — ${lang === "ar" ? meta.tipAr : meta.tipEn}`}
                          onClick={() =>
                            onNavigate("requests", {
                              role: role.profession,
                              roleAliases: role.aliases,
                              metric: m.key,
                              labelAr: `${role.profession} · ${meta.ar}`,
                              labelEn: `${localizedRole} · ${meta.en}`,
                            })
                          }
                          className={`text-start rounded-lg border border-slate-200/80 bg-white px-2.5 py-2 ${m.hoverBorder} hover:bg-[#F0F8F8]/50 transition-colors cursor-pointer`}
                        >
                          <div className="text-[10px] font-semibold text-slate-500 truncate">
                            {lang === "ar" ? meta.ar : meta.en}
                          </div>
                          <div className={`text-base font-bold tabular-nums mt-0.5 ${m.cls}`}>
                            {val}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Action Footer */}
                  <div className="pt-2.5 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate("requests", {
                          role: role.profession,
                          roleAliases: role.aliases,
                          labelAr: `طلبات مهنة: ${role.profession}`,
                          labelEn: `Requests for role: ${localizedRole}`,
                        })
                      }
                      className="inline-flex items-center gap-1 font-semibold text-[#17243A] hover:text-[#167D83] transition-colors cursor-pointer"
                    >
                      <span>{t("طلبات المهنة", "Role Requests")}</span>
                      <ArrowIcon className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onNavigate("candidates", {
                          role: role.profession,
                          roleAliases: role.aliases,
                          status:
                            role.candidates.available > 0 ? "AVAILABLE_FOR_MATCHING" : undefined,
                          labelAr: `مرشحو مهنة: ${role.profession}`,
                          labelEn: `Candidates for role: ${localizedRole}`,
                        })
                      }
                      className="inline-flex items-center gap-1 font-semibold text-[#167D83] hover:underline cursor-pointer tabular-nums"
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>
                        {t(
                          `المرشحون (${role.candidates.total})`,
                          `Candidates (${role.candidates.total})`
                        )}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

              {/* Supply vs. Demand Gap, SLA/Delay Tracking, and Conversion Rate */}
              {sectionPrefs.insights && (
                <UserSafeBoundary scope="panel" sectionLabel="dashboard-executive-insights">
                  <Suspense
                    fallback={
                      <div className="h-28 rounded-xl border border-slate-200 bg-white/70 animate-pulse" />
                    }
                  >
                    <DashboardExecutiveInsights
                      supplyDemandGap={data.supplyDemandGap}
                      slaTracking={data.slaTracking}
                      conversionMetrics={data.conversionMetrics}
                      onNavigate={onNavigate}
                    />
                  </Suspense>
                </UserSafeBoundary>
              )}

              {/* Concise Executive Analytics Charts */}
              {sectionPrefs.charts && (
                <UserSafeBoundary scope="panel" sectionLabel="dashboard-charts">
                  <Suspense
                    fallback={
                      <div className="h-44 rounded-xl border border-slate-200 bg-white/70 animate-pulse" />
                    }
                  >
                    <DashboardCharts
                      jobRoles={jobRoles}
                      requestSeries={data.requestProgressSeries || []}
                      stageDistribution={data.stageDistribution || []}
                      onNavigate={onNavigate}
                    />
                  </Suspense>
                </UserSafeBoundary>
              )}

              {secondaryLoading && !data.jobRoleBreakdown && (
                <div className="text-xs text-slate-500 text-center py-2">
                  {t("جارٍ استكمال التحليلات التفصيلية...", "Loading detailed analytics...")}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Recent Requests (Clickable Rows + One-Click Quick Contact) & Audit Feed */}
      {(sectionPrefs.recentRequests || sectionPrefs.audit) && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
          {sectionPrefs.recentRequests && (
            <section
              className={`${
                sectionPrefs.audit ? "xl:col-span-8" : "xl:col-span-12"
              } bg-white border border-[#E2E8F0] rounded-xl shadow-xs overflow-hidden flex flex-col`}
            >
              <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC]/70 flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#0F2933]">
                  {t("أحدث طلبات الاستقدام", "Recent Recruitment Requests")}
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate("requests")}
                  className="text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer whitespace-nowrap"
                >
                  {t("عرض الكل", "View All")}
                </button>
              </div>

              {/* Desktop / Tablet Clean Table (fits comfortably without cramped horizontal scroll) */}
              <div className="hidden md:block flex-1 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="text-start font-semibold px-3.5 py-2.5 whitespace-nowrap">
                        {t("الرمز", "Code")}
                      </th>
                      <th className="text-start font-semibold px-3.5 py-2.5">
                        {t("العميل", "Customer")}
                      </th>
                      <th className="text-start font-semibold px-3 py-2.5 whitespace-nowrap">
                        <span>{t("الكميات", "Quantities")}</span>
                        <span className="block text-[10px] font-normal text-slate-400">
                          {t("فعلي / مسلّم / متبقي", "Net / Del / Rem")}
                        </span>
                      </th>
                      <th className="text-start font-semibold px-3 py-2.5 whitespace-nowrap">
                        {t("الحالة", "Status")}
                      </th>
                      <th className="text-end font-semibold px-3.5 py-2.5 whitespace-nowrap">
                        {t("تواصل سريع", "Contact")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.recentRequests.map((req) => {
                      const erq = req.lineItems.reduce((s, li) => s + li.quantities.erq, 0);
                      const dhq = req.lineItems.reduce((s, li) => s + li.quantities.dhq, 0);
                      const ruq = req.lineItems.reduce((s, li) => s + li.quantities.ruq, 0);
                      const openReq = () =>
                        onNavigate("requests", {
                          highlight: req.code,
                          labelAr: `الطلب: ${req.code} — ${req.customerName}`,
                          labelEn: `Request: ${req.code} — ${req.customerName}`,
                        });

                      return (
                        <tr
                          key={req.id}
                          role="button"
                          tabIndex={0}
                          onClick={openReq}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              openReq();
                            }
                          }}
                          className="hover:bg-[#F0F8F8]/70 transition-colors cursor-pointer group"
                        >
                          <td className="px-3.5 py-2.5 whitespace-nowrap">
                            <span
                              dir="ltr"
                              className="inline-block font-mono text-xs font-bold text-[#17243A] group-hover:text-[#167D83] tabular-nums"
                            >
                              {toLatinDigits(req.code)}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5 text-slate-700 font-medium min-w-0">
                            <div className="truncate max-w-[190px]">{req.customerName}</div>
                            {req.customerPhone && (
                              <div
                                dir="ltr"
                                className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5 text-start"
                              >
                                {toLatinDigits(req.customerPhone)}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <span
                              dir="ltr"
                              className="inline-block font-mono text-xs tabular-nums text-slate-600"
                            >
                              {toLatinDigits(String(erq))} /{" "}
                              <span className="text-emerald-700 font-semibold">{toLatinDigits(String(dhq))}</span> /{" "}
                              <span className="text-rose-700 font-semibold">{toLatinDigits(String(ruq))}</span>
                            </span>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <StatusText status={req.status} />
                          </td>
                          <td
                            className="px-3.5 py-2.5 whitespace-nowrap text-end"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {req.customerPhone ? (
                              <div className="inline-flex items-center justify-end gap-1">
                                <QuickContactButtons
                                  phone={req.customerPhone}
                                  template="REQUEST_FOLLOWUP"
                                  officeName={officeTitle}
                                  customerName={req.customerName}
                                  recordCode={req.code}
                                  compact
                                />
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Stacked Request Rows (zero horizontal scrolling) */}
              <div className="md:hidden divide-y divide-slate-100">
                {data.recentRequests.map((req) => {
                  const erq = req.lineItems.reduce((s, li) => s + li.quantities.erq, 0);
                  const dhq = req.lineItems.reduce((s, li) => s + li.quantities.dhq, 0);
                  const ruq = req.lineItems.reduce((s, li) => s + li.quantities.ruq, 0);
                  const openReq = () =>
                    onNavigate("requests", {
                      highlight: req.code,
                      labelAr: `الطلب: ${req.code} — ${req.customerName}`,
                      labelEn: `Request: ${req.code} — ${req.customerName}`,
                    });

                  return (
                    <div
                      key={req.id}
                      onClick={(e) => {
                        if (!(e.target as HTMLElement).closest("button, a")) {
                          openReq();
                        }
                      }}
                      className="p-3.5 space-y-2 hover:bg-[#F0F8F8]/60 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span dir="ltr" className="font-mono text-xs font-bold text-[#17243A] tabular-nums">
                          {toLatinDigits(req.code)}
                        </span>
                        <StatusText status={req.status} />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-700 truncate">{req.customerName}</div>
                          {req.customerPhone && (
                            <div dir="ltr" className="text-[11px] font-mono tabular-nums text-slate-400">
                              {toLatinDigits(req.customerPhone)}
                            </div>
                          )}
                        </div>
                        <span dir="ltr" className="font-mono text-xs tabular-nums text-slate-600 shrink-0">
                          {toLatinDigits(String(erq))} /{" "}
                          <span className="text-emerald-700 font-semibold">{toLatinDigits(String(dhq))}</span> /{" "}
                          <span className="text-rose-700 font-semibold">{toLatinDigits(String(ruq))}</span>
                        </span>
                      </div>
                      {req.customerPhone && (
                        <div className="flex items-center justify-end pt-1">
                          <QuickContactButtons
                            phone={req.customerPhone}
                            template="REQUEST_FOLLOWUP"
                            officeName={officeTitle}
                            customerName={req.customerName}
                            recordCode={req.code}
                            compact
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {sectionPrefs.audit && (
            <section
              className={`${
                sectionPrefs.recentRequests ? "xl:col-span-4" : "xl:col-span-12"
              } bg-white border border-[#E2E8F0] rounded-xl shadow-xs overflow-hidden flex flex-col`}
            >
              <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC]/70 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Shield className="w-4 h-4 text-[#0F766E] shrink-0" />
                  <h2 className="text-sm font-bold text-[#0F2933] truncate">
                    {t("سجل التدقيق الأخير", "Recent Audit Trail")}
                  </h2>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0" dir="ltr">
                  {toLatinDigits(String(data.recentAudit.length))}
                </span>
              </div>
              <div className="divide-y divide-slate-100 flex-1">
                {data.recentAudit.length === 0 ? (
                  <div className="p-6 text-xs text-slate-500 text-center">
                    {t(
                      "عرض سجل التدقيق متاح لأصحاب صلاحية التدقيق والرقابة",
                      "Audit trail visibility requires audit permission"
                    )}
                  </div>
                ) : (
                  data.recentAudit.map((entry) => (
                    <div
                      key={entry.id}
                      className="px-4 py-2.5 text-xs flex items-start justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-[#0F2933] leading-snug truncate">
                          {localizeAuditAction(entry.action, lang)}
                        </div>
                        <div className="text-[11px] text-slate-600 mt-0.5 truncate">
                          {entry.actorName} · {localizeAuditEntity(entry.entityName, lang)}
                        </div>
                      </div>
                      <div className="shrink-0 text-end flex flex-col items-end gap-0.5">
                        <span
                          dir="ltr"
                          className="inline-block text-[#0F766E] font-mono text-[11px] font-semibold tabular-nums"
                        >
                          #{toLatinDigits(String(entry.sequenceNumber))}
                        </span>
                        <span
                          dir="ltr"
                          className="inline-block text-[10px] text-slate-400 font-mono tabular-nums whitespace-nowrap"
                        >
                          {formatDateTime(entry.createdAt, lang)}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
