import React, { useEffect, useMemo, useState } from "react";
import { LatinDateInput } from "../components/ui/LatinDateTimeInput.tsx";
import {
  Calendar,
  Download,
  Lock,
  Printer,
  RotateCcw,
  Save,
  Settings2,
  SlidersHorizontal,
} from "lucide-react";
import { apiRequest, ApiError, downloadProtectedFile } from "../lib/api.ts";
import { useAutoSync } from "../hooks/useAutoSync.ts";
import { buildAnalyticsReportPrintHtml } from "../lib/printDocument.ts";
import { PrintPreviewModal } from "../components/PrintPreviewModal.tsx";
import {
  CashflowGroupedBarChart,
  DonutBreakdownCard,
  RecruitmentFunnelChart,
  StaffAndDelegateSlaCharts,
} from "../components/reports/ReportsCharts.tsx";
import { OfficialLetterheadEditor } from "../components/reports/OfficialLetterheadEditor.tsx";
import { peekPendingOfficialReportDraft } from "../lib/navFocus.ts";
import { UniversalPrintHub } from "../components/reports/UniversalPrintHub.tsx";
import { ReportSettingsModal } from "../components/reports/ReportSettingsModal.tsx";
import type { AnalyticsCustomizationState, ReportsOverviewResponse } from "../components/reports/ReportsTypes.ts";
import {
  localizeDocAction,
  localizeRole,
  localizeStatus,
  useI18n,
} from "../i18n.tsx";
import {
  BTN_PRIMARY,
  BTN_SECONDARY,
  BTN_TEAL,
  INPUT_CLS,
  KpiCard,
  PageHeader,
  TabStrip,
  formatDateTime,
  formatSar,
} from "../components/ui.tsx";
import type { CustomOfficeReport, ReportSettings } from "../shared/types.ts";

type PeriodPreset = "TODAY" | "WEEK" | "MONTH" | "QUARTER" | "ALL" | "CUSTOM";

const PRESET_STORAGE_KEY = "wasit_analytics_customization_v1";

function buildDefaultCustomization(lang: "ar" | "en", stampDefault = true): AnalyticsCustomizationState {
  return {
    reportTitle:
      lang === "ar" ? "تقرير الأداء التشغيلي والمالي الشامل" : "Comprehensive Operations & Finance Report",
    subtitle:
      lang === "ar"
        ? "مؤشرات طلبات الاستقدام، قمع التحويل، التدفقات النقدية والتزام المناديب"
        : "Recruitment pipeline conversion, operational cashflow & delegate SLA compliance",
    executiveSummary: "",
    tableCaption: "",
    footerNote: "",
    showKpis: true,
    showFinanceChart: true,
    showPipelineFunnel: true,
    showDistributions: true,
    showStaffChartAndTable: true,
    showDelegateSla: true,
    showAccessLog: true,
    showStampOnPrint: stampDefault,
  };
}

function getPresetDates(preset: PeriodPreset): { fromDate: string; toDate: string } {
  const now = new Date();
  const toIso = now.toISOString().slice(0, 10);
  if (preset === "TODAY") {
    return { fromDate: toIso, toDate: toIso };
  }
  if (preset === "WEEK") {
    const start = new Date(now);
    start.setDate(start.getDate() - 7);
    return { fromDate: start.toISOString().slice(0, 10), toDate: toIso };
  }
  if (preset === "MONTH") {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { fromDate: start.toISOString().slice(0, 10), toDate: toIso };
  }
  if (preset === "QUARTER") {
    const qMonth = Math.floor(now.getMonth() / 3) * 3;
    const start = new Date(now.getFullYear(), qMonth, 1);
    return { fromDate: start.toISOString().slice(0, 10), toDate: toIso };
  }
  return { fromDate: "", toDate: "" };
}

export function ReportsView({
  onToast,
  onSubViewChange,
}: {
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
  onSubViewChange?: (label: string | null) => void;
}) {
  const { lang, t } = useI18n();
  const [activeTab, setActiveTab] = useState<"analytics" | "composer" | "printHub">("analytics");
  const [data, setData] = useState<ReportsOverviewResponse | null>(null);
  const [savedReports, setSavedReports] = useState<CustomOfficeReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [printPreview, setPrintPreview] = useState<{ title: string; html: string; fileName: string } | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  // Interactive Filters
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>("ALL");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [countryFilter, setCountryFilter] = useState("");
  const [staffFilter, setStaffFilter] = useState("");
  const [showExportMenu, setShowExportMenu] = useState(false);

  // Analytical Report Customization Mode
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [customization, setCustomization] = useState<AnalyticsCustomizationState>(() => {
    try {
      const saved = localStorage.getItem(PRESET_STORAGE_KEY);
      if (saved) return { ...buildDefaultCustomization(lang), ...JSON.parse(saved) };
    } catch {
      // ignore invalid preset
    }
    return buildDefaultCustomization(lang);
  });

  const buildQueryString = (opts?: {
    fDate?: string;
    tDate?: string;
    country?: string;
    staffId?: string;
  }) => {
    const params = new URLSearchParams();
    const f = opts?.fDate ?? fromDate;
    const td = opts?.tDate ?? toDate;
    const c = opts?.country ?? countryFilter;
    const s = opts?.staffId ?? staffFilter;
    if (f) params.set("fromDate", f);
    if (td) params.set("toDate", td);
    if (c) params.set("country", c);
    if (s) params.set("staffId", s);
    const qs = params.toString();
    return qs ? `?${qs}` : "";
  };

  const loadReports = async (
    opts?: { fDate?: string; tDate?: string; country?: string; staffId?: string },
    silent = false
  ) => {
    if (!silent) setLoading(true);
    try {
      const qs = buildQueryString(opts);
      const [overview, custom] = await Promise.all([
        apiRequest<ReportsOverviewResponse>(`/reports/overview${qs}`),
        apiRequest<{ reports: CustomOfficeReport[] }>("/reports/custom"),
      ]);
      setData(overview);
      setSavedReports(custom.reports || []);
      if (overview.rbac.countryScopedAccess && overview.rbac.delegateCountry) {
        setCountryFilter(overview.rbac.delegateCountry);
      }
      if (!localStorage.getItem(PRESET_STORAGE_KEY)) {
        setCustomization((prev) => ({
          ...prev,
          showStampOnPrint: overview.settings.features.officialStampDefaultOn,
        }));
      }
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تحميل التقارير", "Failed to load reports"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadReports();
    if (peekPendingOfficialReportDraft()) {
      setActiveTab("composer");
    }
    const onDraft = () => setActiveTab("composer");
    window.addEventListener("wasit:official-report-draft", onDraft);
    return () => window.removeEventListener("wasit:official-report-draft", onDraft);
  }, []);

  useAutoSync(() => void loadReports(undefined, true), ["all"]);

  useEffect(() => {
    const labels: Record<typeof activeTab, string> = {
      analytics: t("التقارير التحليلية الشاملة", "Comprehensive Analytics"),
      composer: t("محرر التقارير الرسمية", "Official Letterhead Editor"),
      printHub: t("مركز الطباعة الشامل للمستندات", "Universal Print Center"),
    };
    onSubViewChange?.(labels[activeTab]);
    return () => onSubViewChange?.(null);
  }, [activeTab, lang]);

  const handleSelectPreset = (preset: PeriodPreset) => {
    setPeriodPreset(preset);
    if (preset === "CUSTOM") return;
    const range = getPresetDates(preset);
    setFromDate(range.fromDate);
    setToDate(range.toDate);
    void loadReports({ fDate: range.fromDate, tDate: range.toDate });
  };

  const handleResetFilters = () => {
    const lockedCountry =
      data?.rbac.countryScopedAccess && data.rbac.delegateCountry ? data.rbac.delegateCountry : "";
    setPeriodPreset("ALL");
    setFromDate("");
    setToDate("");
    setCountryFilter(lockedCountry);
    setStaffFilter("");
    void loadReports({ fDate: "", tDate: "", country: lockedCountry, staffId: "" });
  };

  const handleExportCsv = async (scope: "requests" | "finance" | "staff" | "procedures") => {
    setShowExportMenu(false);
    try {
      const qs = buildQueryString();
      const joiner = qs ? `${qs}&scope=${scope}` : `?scope=${scope}`;
      await downloadProtectedFile(`/reports/export${joiner}`, `wasit-${scope}-report.csv`);
      onToast("success", t("تم تصدير التقرير بصيغة CSV وتسجيل العملية في سجل التدقيق", "CSV exported & audited"));
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر التصدير", "Export failed"));
    }
  };

  const handleSavePreset = () => {
    try {
      localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(customization));
      onToast("success", t("تم حفظ تخصيص التقرير التحليلي كإعداد مفضل", "Analytics report customization saved"));
    } catch {
      onToast("error", t("تعذر حفظ الإعداد المفضل", "Could not save preset"));
    }
  };

  const handleResetCustomization = () => {
    localStorage.removeItem(PRESET_STORAGE_KEY);
    setCustomization(buildDefaultCustomization(lang, data?.settings.features.officialStampDefaultOn ?? true));
    onToast("info", t("تمت استعادة الإعداد الافتراضي لمحتوى التقرير", "Restored default report customization"));
  };

  const periodLabel = useMemo(() => {
    if (fromDate || toDate) {
      return `${t("النطاق:", "Period:")} ${fromDate || "..."} → ${toDate || "..."}`;
    }
    if (countryFilter) {
      return `${t("الجنسية/الدولة:", "Country:")} ${countryFilter}`;
    }
    return t("النطاق الزمني: كافة الفترات المسجلة", "Period: All Recorded Periods");
  }, [fromDate, toDate, countryFilter, lang]);

  if (!data && loading) {
    return (
      <div className="py-14 text-center text-sm text-slate-500">
        {t("جارٍ إعداد التقارير والتحليلات...", "Building reports & analytics...")}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="py-14 text-center text-sm text-slate-500">
        {t("تعذر تحميل بيانات التقارير.", "Could not load reports data.")}
      </div>
    );
  }

  const officeNameAr = data.office.nameAr || "وسيط التعاون للاستقدام";
  const officeNameEn = data.office.nameEn || "WASIT AL TAOUN for Recruitment";
  const hideFinance = data.rbac.hideFinancialAmounts || !data.finance;
  const canSeePrintHub =
    data.rbac.canUniversalPrint && (data.settings.features.universalPrintHubEnabled || data.rbac.canManageSettings);
  const canCustomize = data.rbac.canCustomize && data.settings.features.analyticalContentEditEnabled;

  const handleOpenAnalyticsPrint = () => {
    const html = buildAnalyticsReportPrintHtml({
      office: data.office,
      offersMetrics: data.offersMetrics,
      finance: data.finance,
      requestsByStatus: data.requestsByStatus,
      candidatesByStatus: data.candidatesByStatus,
      proceduresByStage: data.proceduresByStage,
      employeePerformance: data.employeePerformance,
      delegatePerformance: data.delegatePerformance,
      pipelineFunnel: data.pipelineFunnel,
      vitalKpis: data.vitalKpis,
      periodLabel,
      hideFinancialAmounts: data.rbac.hideFinancialAmounts,
      customization: {
        reportTitle: customization.reportTitle,
        subtitle: customization.subtitle,
        executiveSummary: customization.executiveSummary,
        tableCaption: customization.tableCaption,
        footerNote: customization.footerNote,
        showKpis: customization.showKpis,
        showPipeline: customization.showPipelineFunnel,
        showFinance: customization.showFinanceChart,
        showDistributions: customization.showDistributions,
        showStaffTable: customization.showStaffChartAndTable,
        showDelegateSla: customization.showDelegateSla,
        showStamp: customization.showStampOnPrint,
      },
      lang,
    });

    apiRequest("/reports/universal-print/audit", {
      method: "POST",
      body: { category: "ANALYTICS_FULL", targetId: periodLabel, format: "PRINT" },
    }).catch(() => {});

    setPrintPreview({
      title: t("طباعة رسمية (A4) — التقرير التحليلي الشامل", "Official Print (A4) — Comprehensive Analytics Report"),
      html,
      fileName: `wasit-analytics-report-${new Date().toISOString().slice(0, 10)}.html`,
    });
  };

  const nationalityOrProfessionEntries =
    data.topNationalities.length > 0
      ? data.topNationalities.map((n) => ({ key: n.label, count: n.count }))
      : data.topProfessions.map((p) => ({ key: p.label, count: p.count }));

  const footerAr = data.settings.defaultLetterheadFooterAr;
  const footerEn = data.settings.defaultLetterheadFooterEn;

  return (
    <div>
      <div className="print:hidden no-print">
        <PageHeader
          title={t("التقارير التحليلية ومحرر التقارير الرسمية", "Analytics Reports, Universal Print & Letterhead Studio")}
          subtitle={t(
            "مؤشرات تفاعلية دقيقة، قمع مسار الاستقدام، تخصيص محتوى التقرير، محرر تقارير على ورق المكتب الرسمي بالجداول الحية، ومركز طباعة شامل لكافة المستندات.",
            "Interactive visual analytics, customizable reporting, live-table A4 letterhead editor, and RBAC-safe Universal Print Center."
          )}
          actions={
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
              {data.rbac.canExport && (
                <div className="relative w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1">
                  <button
                    type="button"
                    data-guide-id="rep-export-csv"
                    onClick={() => setShowExportMenu((s) => !s)}
                    className={`${BTN_SECONDARY} w-full sm:w-auto`}
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span className="truncate">{t("تصدير CSV", "Export CSV")}</span>
                  </button>
                  {showExportMenu && (
                    <div className="absolute start-0 sm:start-auto sm:end-0 top-full mt-1.5 z-30 w-56 max-w-[calc(100vw-24px)] bg-white border border-slate-200 rounded-xl shadow-xl p-1.5 text-xs space-y-1">
                      <button
                        type="button"
                        onClick={() => handleExportCsv("requests")}
                        className="w-full text-start px-3 py-2 rounded-lg hover:bg-slate-50 font-semibold text-[#0F2933] cursor-pointer"
                      >
                        {t("تصدير طلبات الاستقدام (CSV)", "Requests CSV")}
                      </button>
                      {!data.rbac.hideFinancialAmounts && (
                        <button
                          type="button"
                          onClick={() => handleExportCsv("finance")}
                          className="w-full text-start px-3 py-2 rounded-lg hover:bg-slate-50 font-semibold text-[#0F2933] cursor-pointer"
                        >
                          {t("تصدير الفواتير والمالية (CSV)", "Finance & Invoices CSV")}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleExportCsv("staff")}
                        className="w-full text-start px-3 py-2 rounded-lg hover:bg-slate-50 font-semibold text-[#0F2933] cursor-pointer"
                      >
                        {t("تصدير أداء فريق العمل (CSV)", "Staff Performance CSV")}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportCsv("procedures")}
                        className="w-full text-start px-3 py-2 rounded-lg hover:bg-slate-50 font-semibold text-[#0F2933] cursor-pointer"
                      >
                        {t("تصدير الإجراءات الخارجية (CSV)", "External Procedures CSV")}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {data.rbac.canManageSettings && (
                <button
                  type="button"
                  onClick={() => setShowSettingsModal(true)}
                  className={`${BTN_SECONDARY} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1`}
                >
                  <Settings2 className="w-4 h-4 text-[#0F766E] shrink-0" />
                  <span className="truncate">{t("إعدادات التقارير والطباعة", "Report Settings")}</span>
                </button>
              )}

              {activeTab === "analytics" && (
                <button
                  type="button"
                  data-guide-id="rep-print-a4"
                  onClick={handleOpenAnalyticsPrint}
                  className={`${BTN_TEAL} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1`}
                >
                  <Printer className="w-4 h-4 shrink-0" />
                  <span className="truncate">{t("طباعة رسمية (A4)", "Print Official A4")}</span>
                </button>
              )}
            </div>
          }
        />

        <div data-guide-id="rep-tabs" className="mb-5">
          <TabStrip
            active={activeTab}
            onChange={(v) => setActiveTab(v)}
            tabs={[
              { key: "analytics", label: t("التقارير التحليلية الشاملة", "Comprehensive Analytics") },
              {
                key: "composer",
                label: t(
                  `كتابة تقرير على ورق المكتب الرسمي (${savedReports.length})`,
                  `Official Letterhead Editor (${savedReports.length})`
                ),
              },
              ...(canSeePrintHub
                ? [{ key: "printHub" as const, label: t("مركز الطباعة الشامل للمستندات", "Universal Print Center") }]
                : []),
            ]}
          />
        </div>
      </div>

      {/* TAB 1: Interactive Visual Analytics & Custom Content */}
      {activeTab === "analytics" && (
        <div className="space-y-5">
          {/* Interactive Period & Scope Filter Bar */}
          <div data-guide-id="rep-period-bar" className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 print:hidden no-print">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-1.5 w-full lg:w-auto">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F2933] me-1">
                  <Calendar className="w-3.5 h-3.5 text-[#0F766E]" />
                  <span>{t("الفترة:", "Period:")}</span>
                </span>
                <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-1.5 w-full sm:w-auto">
                  {(
                    [
                      { k: "TODAY", ar: "اليوم", en: "Today" },
                      { k: "WEEK", ar: "هذا الأسبوع", en: "This Week" },
                      { k: "MONTH", ar: "هذا الشهر", en: "This Month" },
                      { k: "QUARTER", ar: "الربع الحالي", en: "Quarter" },
                      { k: "ALL", ar: "الكل", en: "All" },
                      { k: "CUSTOM", ar: "نطاق مخصص", en: "Custom" },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.k}
                      type="button"
                      onClick={() => handleSelectPreset(p.k)}
                      className={`min-h-[38px] sm:min-h-0 px-2.5 sm:px-3 py-1.5 rounded-xl sm:rounded-lg text-xs font-semibold transition-colors cursor-pointer text-center ${
                        periodPreset === p.k
                          ? "bg-teal-700 text-white shadow-sm"
                          : "bg-white border border-slate-200 text-slate-700 hover:bg-teal-50 hover:border-teal-200"
                      }`}
                    >
                      {lang === "ar" ? p.ar : p.en}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto">
                {canCustomize && (
                  <button
                    type="button"
                    onClick={() => setCustomizeOpen((s) => !s)}
                    className={`min-h-[40px] sm:min-h-[36px] w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl sm:rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      customizeOpen
                        ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]"
                        : "border-slate-200 bg-white text-[#0F2933] hover:bg-slate-50"
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{t("تخصيص وتعديل محتوى التقرير", "Customize Report Content")}</span>
                  </button>
                )}
                <button type="button" onClick={handleResetFilters} className={`${BTN_SECONDARY} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1`}>
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  <span>{t("تصفير الفلاتر", "Reset")}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  {t("من تاريخ", "From Date")}
                </label>
                <LatinDateInput
                  value={fromDate}
                  onChange={(val) => {
                    setPeriodPreset("CUSTOM");
                    setFromDate(val);
                  }}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  {t("إلى تاريخ", "To Date")}
                </label>
                <LatinDateInput
                  value={toDate}
                  onChange={(val) => {
                    setPeriodPreset("CUSTOM");
                    setToDate(val);
                  }}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  {t("الدولة / الجنسية", "Country / Nationality")}
                </label>
                <select
                  value={countryFilter}
                  disabled={data.rbac.countryScopedAccess}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCountryFilter(val);
                    void loadReports({ country: val });
                  }}
                  className={INPUT_CLS}
                >
                  {!data.rbac.countryScopedAccess && <option value="">{t("جميع الجنسيات", "All Nationalities")}</option>}
                  {data.filterOptions.countries.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  {t("الموظف / المندوب", "Staff / Delegate")}
                </label>
                <div className="flex items-center gap-2">
                  <select
                    value={staffFilter}
                    onChange={(e) => {
                      const val = e.target.value;
                      setStaffFilter(val);
                      void loadReports({ staffId: val });
                    }}
                    className={INPUT_CLS}
                  >
                    <option value="">{t("جميع أعضاء الفريق", "All Team Members")}</option>
                    {data.filterOptions.staff.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.fullName} ({localizeRole(st.role, lang)})
                      </option>
                    ))}
                  </select>
                  {periodPreset === "CUSTOM" && (
                    <button
                      type="button"
                      onClick={() => void loadReports()}
                      className={`${BTN_PRIMARY} shrink-0`}
                    >
                      {t("تطبيق", "Apply")}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Analytical Report Content Customization Panel */}
          {canCustomize && customizeOpen && (
            <div className="bg-[#F8FAFC] border border-[#0F766E]/35 rounded-xl p-4 sm:p-5 space-y-4 print:hidden no-print">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#0F2933]">
                    {t("تخصيص وتعديل محتوى التقرير التحليلي قبل الطباعة", "Customize Analytical Report Content")}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {t(
                      "عدّل العنوان أو أضف ملخصاً تنفيذياً واختر الأقسام الظاهرة في الشاشة والنسخة المطبوعة (A4 / PDF).",
                      "Edit titles, add management notes, and toggle sections shown on screen and printed PDF."
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={handleResetCustomization} className={BTN_SECONDARY}>
                    {t("استعادة الافتراضي", "Reset Default")}
                  </button>
                  <button type="button" onClick={handleSavePreset} className={BTN_PRIMARY}>
                    <Save className="w-3.5 h-3.5" />
                    <span>{t("حفظ التخصيص", "Save Preset")}</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    {t("عنوان التقرير", "Report Title")}
                  </label>
                  <input
                    value={customization.reportTitle}
                    onChange={(e) => setCustomization((p) => ({ ...p, reportTitle: e.target.value }))}
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    {t("العنوان الفرعي / الفترة", "Subtitle / Period")}
                  </label>
                  <input
                    value={customization.subtitle}
                    onChange={(e) => setCustomization((p) => ({ ...p, subtitle: e.target.value }))}
                    className={INPUT_CLS}
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block font-semibold text-slate-600 mb-1">
                    {t("الملخص التنفيذي وملاحظات الإدارة (يظهر في التقرير والمطبوع)", "Executive Summary & Management Notes")}
                  </label>
                  <textarea
                    rows={3}
                    value={customization.executiveSummary}
                    onChange={(e) => setCustomization((p) => ({ ...p, executiveSummary: e.target.value }))}
                    placeholder={t(
                      "أدخل توصيات الإدارة أو خلاصة الفترة قبل اعتماد الطباعة...",
                      "Enter executive remarks or period highlights..."
                    )}
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    {t("وصف تعليقي فوق جدول الفريق", "Table Caption")}
                  </label>
                  <input
                    value={customization.tableCaption}
                    onChange={(e) => setCustomization((p) => ({ ...p, tableCaption: e.target.value }))}
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    {t("ملاحظة ختامية في التذييل", "Closing Footer Note")}
                  </label>
                  <input
                    value={customization.footerNote}
                    onChange={(e) => setCustomization((p) => ({ ...p, footerNote: e.target.value }))}
                    className={INPUT_CLS}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-200 text-xs">
                {(
                  [
                    { k: "showKpis", ar: "بطاقات المؤشرات الحيوية", en: "Vital KPI Cards" },
                    { k: "showFinanceChart", ar: "رسم التدفقات النقدية", en: "Financial Cashflow" },
                    { k: "showPipelineFunnel", ar: "قمع مراحل الاستقدام", en: "Pipeline Funnel" },
                    { k: "showDistributions", ar: "الرسوم الدائرية والتوزيعات", en: "Breakdown Donuts" },
                    { k: "showStaffChartAndTable", ar: "إنتاجية فريق العمل", en: "Staff Performance" },
                    { k: "showDelegateSla", ar: "التزام المناديب (SLA)", en: "Delegate SLA" },
                    { k: "showAccessLog", ar: "سجل الوصول الحساس", en: "Sensitive Access Log" },
                    { k: "showStampOnPrint", ar: "إدراج الختم الرسمي بالطباعة", en: "Office Seal on Print" },
                  ] as const
                ).map((item) => (
                  <label key={item.k} className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-[#0F2933]">
                    <input
                      type="checkbox"
                      checked={customization[item.k]}
                      onChange={(e) =>
                        setCustomization((p) => ({ ...p, [item.k]: e.target.checked }))
                      }
                      className="accent-[#0F766E]"
                    />
                    <span>{t(item.ar, item.en)}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Main Analytics Report Surface */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-6">
            {/* Official Branding Header */}
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b-[3px] border-[#C49B2F]">
              <div className="flex items-center gap-3.5">
                <img
                  src={data.office.logoDataUrl || "/brand/wasit/wasit-logo-light.png"}
                  alt={officeNameAr}
                  className="h-14 sm:h-16 w-auto object-contain"
                />
                <div>
                  <div className="text-base sm:text-lg font-bold text-[#0F2933]">{officeNameAr}</div>
                  <div className="text-xs text-slate-600">{officeNameEn}</div>
                  <div className="text-[11px] font-mono text-slate-500 mt-0.5 tabular-nums" dir="ltr">
                    C.R: {data.office.crNumber || "7034477831"} · License: {data.office.licenseNumber || "—"}
                  </div>
                </div>
              </div>
              <div className="text-start sm:text-end">
                <div className="text-base font-extrabold text-[#0F2933]">
                  {customization.reportTitle ||
                    t("تقرير الأداء التشغيلي والمالي الشامل", "Comprehensive Operations & Finance Report")}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {customization.subtitle || periodLabel}
                </div>
                <div className="text-[11px] text-slate-400 mt-1 font-mono tabular-nums" dir="ltr">
                  {formatDateTime(new Date().toISOString(), lang)}
                </div>
              </div>
            </div>

            {/* Executive Summary Callout */}
            {customization.executiveSummary.trim() && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-sm text-[#0F2933]">
                <div className="text-xs font-bold text-[#0F766E] mb-1">
                  {t("الملخص التنفيذي وملاحظات الإدارة", "Executive Summary & Management Notes")}
                </div>
                <div className="whitespace-pre-wrap leading-relaxed">{customization.executiveSummary}</div>
              </div>
            )}

            {/* Vital KPI Cards */}
            {customization.showKpis && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                <KpiCard
                  label={t("نسبة قبول العروض", "Offer Acceptance Rate")}
                  value={`${data.offersMetrics.acceptanceRate}%`}
                  meta={`${data.offersMetrics.acceptedOffers} / ${data.offersMetrics.totalOffers}`}
                  accent="teal"
                />
                <KpiCard
                  label={t("الأعداد الفعلية / المسلّم", "Effective / Delivered")}
                  value={`${data.vitalKpis.totalErq} / ${data.vitalKpis.totalDeliveredDhq}`}
                  meta={t(
                    `محجوز: ${data.vitalKpis.totalBookedAaq} · قيد الإجراء: ${data.vitalKpis.totalInProgressIpq} · متبقي: ${data.vitalKpis.totalRemainingRuq}`,
                    `Booked: ${data.vitalKpis.totalBookedAaq} · IPQ: ${data.vitalKpis.totalInProgressIpq} · RUQ: ${data.vitalKpis.totalRemainingRuq}`
                  )}
                  accent="navy"
                />
                <KpiCard
                  label={t("الالتزام بـ SLA للمناديب", "Delegate SLA Compliance")}
                  value={`${data.vitalKpis.slaComplianceRate}%`}
                  meta={t(
                    `في الموعد: ${data.vitalKpis.slaOnTimeCount} · متأخر: ${data.vitalKpis.slaOverdueCount}`,
                    `On Time: ${data.vitalKpis.slaOnTimeCount} · Overdue: ${data.vitalKpis.slaOverdueCount}`
                  )}
                  accent={data.vitalKpis.slaComplianceRate >= 80 ? "emerald" : "gold"}
                />
                {hideFinance ? (
                  <>
                    <KpiCard
                      label={t("المفوتر والمحصّل", "Invoiced & Collected")}
                      value={t("محجوب", "Masked")}
                      meta={t("مخفي وفق صلاحيات الدور", "Hidden by RBAC policy")}
                    />
                    <KpiCard
                      label={t("الفائض النقدي التشغيلي", "Operational Cash Surplus")}
                      value={t("محجوب", "Masked")}
                      meta={t("مخفي وفق صلاحيات الدور", "Hidden by RBAC policy")}
                    />
                  </>
                ) : (
                  <>
                    <KpiCard
                      label={t("إجمالي المحصّل / المفوتر", "Collected / Invoiced")}
                      value={formatSar(data.finance!.totalCollectedSar, lang)}
                      meta={`${t("المفوتر:", "Invoiced:")} ${formatSar(data.finance!.totalInvoicedSar, lang)}`}
                      accent="emerald"
                    />
                    <KpiCard
                      label={t("الفائض النقدي التشغيلي", "Operational Cash Surplus")}
                      value={formatSar(data.finance!.cashSurplusSar, lang)}
                      meta={t(
                        "التحصيل − المصروفات (تدفق نقدي لا ربح محاسبي)",
                        "Collected − Expenses (Cashflow)"
                      )}
                      accent={data.finance!.cashSurplusSar >= 0 ? "navy" : "danger"}
                    />
                  </>
                )}
              </div>
            )}

            {/* Visual Charts */}
            {data.settings.features.visualChartsEnabled && (
              <div className="space-y-5">
                {(customization.showFinanceChart || customization.showPipelineFunnel) && (
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                    {customization.showFinanceChart && (
                      <CashflowGroupedBarChart finance={data.finance} masked={hideFinance} />
                    )}
                    {customization.showPipelineFunnel && (
                      <RecruitmentFunnelChart pipelineFunnel={data.pipelineFunnel} />
                    )}
                  </div>
                )}

                {customization.showDistributions && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    <DonutBreakdownCard
                      title={t("توزيع حالات الطلبات", "Requests by Status")}
                      entries={Object.entries(data.requestsByStatus).map(([key, count]) => ({ key, count }))}
                    />
                    <DonutBreakdownCard
                      title={t("توزيع حالات المرشحين", "Candidates by Status")}
                      entries={Object.entries(data.candidatesByStatus).map(([key, count]) => ({ key, count }))}
                    />
                    <DonutBreakdownCard
                      title={t("مراحل الإجراءات الخارجية", "Procedures by Stage")}
                      entries={Object.entries(data.proceduresByStage).map(([key, count]) => ({ key, count }))}
                    />
                    <DonutBreakdownCard
                      title={t("أكثر الجنسيات والمهن طلباً", "Top Nationalities")}
                      entries={nationalityOrProfessionEntries}
                      localizeKeys={false}
                    />
                  </div>
                )}

                {(customization.showStaffChartAndTable || customization.showDelegateSla) && (
                  <StaffAndDelegateSlaCharts
                    employeePerformance={customization.showStaffChartAndTable ? data.employeePerformance : []}
                    delegatePerformance={customization.showDelegateSla ? data.delegatePerformance : []}
                  />
                )}
              </div>
            )}

            {/* Employee Performance Table + Mobile Cards */}
            {customization.showStaffChartAndTable && (
              <div>
                <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2.5">
                  <h3 className="text-sm font-bold text-[#0F2933]">
                    {t("تفصيل أداء فريق العمل", "Staff Performance Breakdown")}
                  </h3>
                  {customization.tableCaption.trim() && (
                    <span className="text-xs text-slate-500">{customization.tableCaption}</span>
                  )}
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block border border-slate-200 rounded-lg overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="text-start px-4 py-2.5">{t("الموظف", "Employee")}</th>
                        <th className="text-start px-4 py-2.5">{t("المسمى الوظيفي", "Role")}</th>
                        <th className="text-center px-3 py-2.5">{t("الطلبات", "Requests")}</th>
                        <th className="text-center px-3 py-2.5">{t("العروض", "Offers")}</th>
                        <th className="text-center px-3 py-2.5">{t("المقابلات", "Interviews")}</th>
                        <th className="text-center px-3 py-2.5">{t("الإجراءات", "Procedures")}</th>
                        <th className="text-center px-3 py-2.5">{t("عمليات التدقيق", "Audited Ops")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.employeePerformance.map((emp) => (
                        <tr key={emp.id}>
                          <td className="px-4 py-2.5 font-semibold text-[#0F2933]">{emp.fullName}</td>
                          <td className="px-4 py-2.5 text-slate-600">{localizeRole(emp.role, lang)}</td>
                          <td className="px-3 py-2.5 text-center font-mono tabular-nums" dir="ltr">
                            {emp.requestsAssigned}
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono tabular-nums" dir="ltr">
                            {emp.offersCreated}
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono tabular-nums" dir="ltr">
                            {emp.interviewsCoordinated}
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono tabular-nums" dir="ltr">
                            {emp.proceduresHandled}
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono font-bold tabular-nums text-[#0F766E]" dir="ltr">
                            {emp.auditActions}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="md:hidden space-y-2.5">
                  {data.employeePerformance.map((emp) => (
                    <div key={emp.id} className="border border-slate-200 rounded-lg p-3 text-xs space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-[#0F2933]">{emp.fullName}</div>
                          <div className="text-[11px] text-slate-500">{localizeRole(emp.role, lang)}</div>
                        </div>
                        <span className="font-mono font-extrabold text-[#0F766E] tabular-nums" dir="ltr">
                          {emp.auditActions} {t("عملية", "ops")}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-2 pt-2 border-t border-slate-100 text-center">
                        <div>
                          <div className="text-[10px] text-slate-500">{t("طلبات", "Req")}</div>
                          <div className="font-mono font-bold tabular-nums" dir="ltr">{emp.requestsAssigned}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">{t("عروض", "Off")}</div>
                          <div className="font-mono font-bold tabular-nums" dir="ltr">{emp.offersCreated}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">{t("مقابلات", "Int")}</div>
                          <div className="font-mono font-bold tabular-nums" dir="ltr">{emp.interviewsCoordinated}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">{t("إجراءات", "Proc")}</div>
                          <div className="font-mono font-bold tabular-nums" dir="ltr">{emp.proceduresHandled}</div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Delegate SLA Detail Table */}
            {customization.showDelegateSla && data.delegatePerformance.length > 0 && (
              <div>
                <h3 className="text-sm font-bold text-[#0F2933] mb-2.5">
                  {t("تفصيل التزام المناديب بمدد الإنجاز (SLA)", "External Delegate SLA Compliance Detail")}
                </h3>
                <div className="hidden md:block border border-slate-200 rounded-lg overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="text-start px-4 py-2.5">{t("المندوب", "Delegate")}</th>
                        <th className="text-start px-4 py-2.5">{t("الدولة", "Country")}</th>
                        <th className="text-center px-3 py-2.5">{t("الإجراءات", "Procedures")}</th>
                        <th className="text-center px-3 py-2.5">{t("في الموعد", "On Time")}</th>
                        <th className="text-center px-3 py-2.5">{t("متأخر", "Overdue")}</th>
                        <th className="text-center px-3 py-2.5">{t("عدم رد (24س)", "Unresp.")}</th>
                        <th className="text-center px-3 py-2.5">{t("نسبة الالتزام", "Compliance")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.delegatePerformance.map((d) => (
                        <tr key={d.id}>
                          <td className="px-4 py-2.5 font-semibold text-[#0F2933]">{d.fullName}</td>
                          <td className="px-4 py-2.5 text-slate-600">{d.country || "—"}</td>
                          <td className="px-3 py-2.5 text-center font-mono tabular-nums" dir="ltr">
                            {d.totalProcedures}
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono font-bold text-emerald-700 tabular-nums" dir="ltr">
                            {d.onTimeCount}
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono font-bold text-[#C9A227] tabular-nums" dir="ltr">
                            {d.overdueCount}
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono font-bold text-rose-700 tabular-nums" dir="ltr">
                            {d.unresponsiveCount}
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono font-extrabold text-[#0F766E] tabular-nums" dir="ltr">
                            {d.complianceRate}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="md:hidden space-y-2.5">
                  {data.delegatePerformance.map((d) => (
                    <div key={d.id} className="border border-slate-200 rounded-lg p-3 text-xs space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-[#0F2933]">{d.fullName}</div>
                          <div className="text-[11px] text-slate-500">{d.country || "—"}</div>
                        </div>
                        <span className="font-mono font-extrabold text-[#0F766E] tabular-nums" dir="ltr">
                          {d.complianceRate}%
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-2 pt-2 border-t border-slate-100 text-center">
                        <div>
                          <div className="text-[10px] text-slate-500">{t("إجراءات", "Total")}</div>
                          <div className="font-mono font-bold tabular-nums" dir="ltr">{d.totalProcedures}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">{t("بالموعد", "OnTime")}</div>
                          <div className="font-mono font-bold text-emerald-700 tabular-nums" dir="ltr">{d.onTimeCount}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">{t("متأخر", "Late")}</div>
                          <div className="font-mono font-bold text-[#C9A227] tabular-nums" dir="ltr">{d.overdueCount}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">{t("عدم رد", "NoResp")}</div>
                          <div className="font-mono font-bold text-rose-700 tabular-nums" dir="ltr">{d.unresponsiveCount}</div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Document Access Log */}
            {customization.showAccessLog && (
              <div className="print:hidden no-print">
                <h3 className="text-sm font-bold text-[#0F2933] mb-2.5">
                  {t("سجل الوصول للمستندات الحساسة وجوازات السفر", "Sensitive Document & Passport Access Log")}
                </h3>
                <div className="hidden md:block border border-slate-200 rounded-lg overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="text-start px-4 py-2">{t("المستخدم", "User")}</th>
                        <th className="text-start px-4 py-2">{t("نوع العملية", "Action")}</th>
                        <th className="text-start px-4 py-2">{t("معرّف المستند", "Document ID")}</th>
                        <th className="text-start px-4 py-2">{t("التوقيت", "Timestamp")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.documentAccessLogs.map((l) => (
                        <tr key={l.id}>
                          <td className="px-4 py-2 font-semibold text-[#0F2933]">{l.userName}</td>
                          <td className="px-4 py-2 text-[#0F766E] font-semibold">{localizeDocAction(l.action, lang)}</td>
                          <td className="px-4 py-2 font-mono text-slate-500 tabular-nums" dir="ltr">
                            {l.documentId}
                          </td>
                          <td className="px-4 py-2 text-slate-500 font-mono tabular-nums" dir="ltr">
                            {formatDateTime(l.createdAt, lang)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="md:hidden space-y-2">
                  {data.documentAccessLogs.map((l) => (
                    <div key={l.id} className="border border-slate-200 rounded-lg p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#0F2933]">{l.userName}</span>
                        <span className="font-semibold text-[#0F766E]">{localizeDocAction(l.action, lang)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 font-mono tabular-nums" dir="ltr">
                        <span>{l.documentId}</span>
                        <span>{formatDateTime(l.createdAt, lang)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {customization.footerNote.trim() && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                {customization.footerNote}
              </div>
            )}

            {/* Official Footer */}
            <div className="mt-6 pt-3.5 border-t-[3px] border-[#C49B2F] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
              <div>{footerAr}</div>
              <div dir="ltr" className="font-sans">
                {footerEn}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Official Letterhead Document Editor */}
      {activeTab === "composer" && (
        <OfficialLetterheadEditor
          data={data}
          savedReports={savedReports}
          onSavedReportsChange={setSavedReports}
          onOpenPrintPreview={setPrintPreview}
          onToast={onToast}
        />
      )}

      {/* TAB 3: Universal Print & PDF Center */}
      {activeTab === "printHub" && canSeePrintHub && (
        <UniversalPrintHub
          overviewData={data}
          customization={customization}
          periodLabel={periodLabel}
          onOpenPrintPreview={setPrintPreview}
          onToast={onToast}
        />
      )}

      {data.rbac.canManageSettings && (
        <ReportSettingsModal
          open={showSettingsModal}
          initialSettings={data.settings}
          onClose={() => setShowSettingsModal(false)}
          onSaved={(updatedSettings: ReportSettings) => {
            setData((prev) => (prev ? { ...prev, settings: updatedSettings } : prev));
            setCustomization((prev) => ({
              ...prev,
              showStampOnPrint: updatedSettings.features.officialStampDefaultOn,
            }));
          }}
          onToast={onToast}
        />
      )}

      <PrintPreviewModal
        open={Boolean(printPreview)}
        title={printPreview?.title || ""}
        html={printPreview?.html || ""}
        fileName={printPreview?.fileName || "report.html"}
        onClose={() => setPrintPreview(null)}
      />
    </div>
  );
}
