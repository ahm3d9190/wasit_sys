import React, { useEffect, useMemo, useState } from "react";
import { Eye, FileSpreadsheet, Lock, Printer, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { apiRequest, ApiError } from "../../lib/api.ts";
import {
  buildAnalyticsReportPrintHtml,
  buildCandidateProfilePrintHtml,
  buildCustomer360PrintHtml,
  buildCustomerStatementPrintHtml,
  buildExternalProcedurePrintHtml,
  buildInvoicePrintHtml,
  buildLetterheadReportPrintHtml,
  buildQuotePrintHtml,
  buildRequestWorkOrderPrintHtml,
  buildSpecializedAnalyticsPrintHtml,
  buildVoucherPrintHtml,
} from "../../lib/printDocument.ts";
import { localizeStatus, useI18n } from "../../i18n.tsx";
import type { CustomOfficeReport, InvoiceRecord, OfficeProfile, PaymentRecord, QuoteRecord, VoucherRecord } from "../../shared/types.ts";
import { BTN_SECONDARY, BTN_TEAL, InlineAlert, INPUT_CLS, StatusText, formatDate } from "../ui.tsx";
import type { AnalyticsCustomizationState, ReportsOverviewResponse } from "./ReportsTypes.ts";
import { CustomTemplateStudio } from "./CustomTemplateStudio.tsx";

type UniversalCategory =
  | "INVOICE"
  | "QUOTE"
  | "RECEIPT_VOUCHER"
  | "PAYMENT_VOUCHER"
  | "CUSTOMER_STATEMENT"
  | "REQUEST"
  | "CUSTOMER"
  | "CANDIDATE"
  | "PROCEDURE"
  | "CUSTOM_REPORT"
  | "ANALYTICS_PRESET";

interface UniversalCatalogItem {
  id: string;
  category: UniversalCategory;
  group: "FINANCIAL" | "OPERATIONAL" | "REPORTS";
  code: string;
  titleAr: string;
  titleEn: string;
  subtitleAr: string;
  subtitleEn: string;
  status: string;
  date: string;
}

interface UniversalIndexResponse {
  enabled: boolean;
  items: UniversalCatalogItem[];
  rbac: {
    hideFinancialAmounts: boolean;
    hideClientPhones: boolean;
    countryScopedAccess: boolean;
    delegateCountry?: string | null;
  };
}

export function UniversalPrintHub({
  overviewData,
  customization,
  periodLabel,
  onOpenPrintPreview,
  onToast,
}: {
  overviewData: ReportsOverviewResponse;
  customization: AnalyticsCustomizationState;
  periodLabel: string;
  onOpenPrintPreview: (payload: { title: string; html: string; fileName: string }) => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { lang, t } = useI18n();
  const [indexData, setIndexData] = useState<UniversalIndexResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [printingId, setPrintingId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [groupFilter, setGroupFilter] = useState<"ALL" | "FINANCIAL" | "OPERATIONAL" | "REPORTS">("ALL");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [hubMode, setHubMode] = useState<"index" | "studio">("index");

  const loadIndex = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<UniversalIndexResponse>("/reports/universal-print/index");
      setIndexData(res);
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError ? err.message : t("تعذر تحميل فهرس مركز الطباعة الشامل", "Failed to load print index")
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadIndex();
  }, []);

  const hideFinance = indexData?.rbac.hideFinancialAmounts ?? overviewData.rbac.hideFinancialAmounts;

  const filteredItems = useMemo(() => {
    if (!indexData?.items) return [];
    const q = search.trim().toLowerCase();
    return indexData.items.filter((item) => {
      if (groupFilter !== "ALL" && item.group !== groupFilter) return false;
      if (categoryFilter !== "ALL" && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.code.toLowerCase().includes(q) ||
        item.titleAr.toLowerCase().includes(q) ||
        item.titleEn.toLowerCase().includes(q) ||
        item.subtitleAr.toLowerCase().includes(q) ||
        item.subtitleEn.toLowerCase().includes(q)
      );
    });
  }, [indexData, search, groupFilter, categoryFilter]);

  const categoryLabel = (cat: UniversalCategory) => {
    const map: Record<UniversalCategory, { ar: string; en: string }> = {
      INVOICE: { ar: "فاتورة ضريبية", en: "Tax Invoice" },
      QUOTE: { ar: "عرض سعر", en: "Quotation" },
      RECEIPT_VOUCHER: { ar: "سند قبض", en: "Receipt Voucher" },
      PAYMENT_VOUCHER: { ar: "سند صرف", en: "Payment Voucher" },
      CUSTOMER_STATEMENT: { ar: "كشف حساب عميل", en: "Client Statement" },
      REQUEST: { ar: "أمر عمل طلب", en: "Request Order" },
      CUSTOMER: { ar: "ملف عميل 360°", en: "Client 360°" },
      CANDIDATE: { ar: "سيرة مرشحة", en: "Candidate Sheet" },
      PROCEDURE: { ar: "إجراء وتسليم", en: "Procedure Sheet" },
      CUSTOM_REPORT: { ar: "خطاب/تقرير رسمي", en: "Official Letter" },
      ANALYTICS_PRESET: { ar: "تقرير تحليلي", en: "Analytics Report" },
    };
    return lang === "ar" ? map[cat].ar : map[cat].en;
  };

  const handlePrintItem = async (item: UniversalCatalogItem) => {
    setPrintingId(`${item.category}:${item.id}`);
    try {
      if (item.category === "ANALYTICS_PRESET") {
        let html = "";
        if (item.id === "ANALYTICS_FULL") {
          html = buildAnalyticsReportPrintHtml({
            office: overviewData.office,
            offersMetrics: overviewData.offersMetrics,
            finance: overviewData.finance,
            requestsByStatus: overviewData.requestsByStatus,
            candidatesByStatus: overviewData.candidatesByStatus,
            proceduresByStage: overviewData.proceduresByStage,
            employeePerformance: overviewData.employeePerformance,
            delegatePerformance: overviewData.delegatePerformance,
            pipelineFunnel: overviewData.pipelineFunnel,
            vitalKpis: overviewData.vitalKpis,
            periodLabel,
            hideFinancialAmounts: overviewData.rbac.hideFinancialAmounts,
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
        } else {
          const preset = item.id as "ANALYTICS_FINANCE" | "ANALYTICS_STAFF" | "ANALYTICS_DELEGATES";
          html = buildSpecializedAnalyticsPrintHtml({
            presetId: preset,
            office: overviewData.office,
            finance: overviewData.finance,
            employeePerformance: overviewData.employeePerformance,
            delegatePerformance: overviewData.delegatePerformance,
            showStamp: overviewData.settings.features.officialStampDefaultOn,
            lang,
          });
        }
        await apiRequest("/reports/universal-print/audit", {
          method: "POST",
          body: { category: "ANALYTICS_PRESET", targetId: item.id, format: "PRINT" },
        }).catch(() => {});

        onOpenPrintPreview({
          title: lang === "ar" ? item.titleAr : item.titleEn,
          html,
          fileName: `${item.code.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.html`,
        });
        return;
      }

      const res = await apiRequest<Record<string, unknown>>(
        `/reports/universal-print/document/${encodeURIComponent(item.category)}/${encodeURIComponent(item.id)}`
      );
      const office = (res.office as OfficeProfile) || overviewData.office;
      const showStamp = Boolean(res.showStamp ?? overviewData.settings.features.officialStampDefaultOn);
      let html = "";

      if (item.category === "INVOICE") {
        html = buildInvoicePrintHtml({
          invoice: res.invoice as InvoiceRecord,
          customerName: String(res.customerName || "-"),
          customerPhone: String(res.customerPhone || ""),
          requestCode: String(res.requestCode || "-"),
          payments: (res.payments as PaymentRecord[]) || [],
          office,
          lang,
        });
      } else if (item.category === "QUOTE") {
        html = buildQuotePrintHtml({
          quote: res.quote as QuoteRecord,
          customerName: String(res.customerName || "-"),
          customerPhone: String(res.customerPhone || ""),
          requestCode: String(res.requestCode || "-"),
          office,
          lang,
        });
      } else if (item.category === "RECEIPT_VOUCHER" || item.category === "PAYMENT_VOUCHER") {
        html = buildVoucherPrintHtml({
          voucher: res.voucher as VoucherRecord,
          linkedInvoice: (res.linkedInvoice as InvoiceRecord | null) || null,
          office,
          lang,
        });
      } else if (item.category === "CUSTOMER_STATEMENT") {
        html = buildCustomerStatementPrintHtml({
          customer: res.customer as Parameters<typeof buildCustomerStatementPrintHtml>[0]["customer"],
          invoices: res.invoices as Parameters<typeof buildCustomerStatementPrintHtml>[0]["invoices"],
          payments: res.payments as Parameters<typeof buildCustomerStatementPrintHtml>[0]["payments"],
          totals: res.totals as Parameters<typeof buildCustomerStatementPrintHtml>[0]["totals"],
          office,
          showStamp,
          lang,
        });
      } else if (item.category === "REQUEST") {
        html = buildRequestWorkOrderPrintHtml({
          request: res.request as Parameters<typeof buildRequestWorkOrderPrintHtml>[0]["request"],
          office,
          lang,
          hideClientPhones: Boolean(res.hideClientPhones),
          hideFinancialAmounts: Boolean(res.hideFinancialAmounts),
        });
      } else if (item.category === "CUSTOMER") {
        html = buildCustomer360PrintHtml({
          customer: res.customer as Parameters<typeof buildCustomer360PrintHtml>[0]["customer"],
          requests: res.requests as Parameters<typeof buildCustomer360PrintHtml>[0]["requests"],
          procedures: res.procedures as Parameters<typeof buildCustomer360PrintHtml>[0]["procedures"],
          financialSummary: (res.financialSummary as Parameters<typeof buildCustomer360PrintHtml>[0]["financialSummary"]) || null,
          office,
          showStamp,
          lang,
        });
      } else if (item.category === "CANDIDATE") {
        html = buildCandidateProfilePrintHtml({
          candidate: res.candidate as Parameters<typeof buildCandidateProfilePrintHtml>[0]["candidate"],
          office,
          showStamp,
          lang,
        });
      } else if (item.category === "PROCEDURE") {
        html = buildExternalProcedurePrintHtml({
          procedure: res.procedure as Parameters<typeof buildExternalProcedurePrintHtml>[0]["procedure"],
          office,
          showStamp,
          lang,
        });
      } else if (item.category === "CUSTOM_REPORT") {
        const rep = res.report as CustomOfficeReport;
        const repSettings = overviewData.settings;
        html = buildLetterheadReportPrintHtml({
          office,
          title: rep.title,
          refNumber: rep.refNumber,
          reportDate: rep.reportDate,
          hijriDate: rep.hijriDate,
          subject: rep.subject,
          recipient: rep.recipient,
          signatoryName: rep.signatoryName,
          signatoryTitle: rep.signatoryTitle,
          showLetterhead: rep.showLetterhead ?? true,
          showStamp: rep.showStamp ?? showStamp,
          showSignature: rep.showSignature ?? true,
          showFooter: rep.showFooter ?? true,
          customFooterAr: rep.customFooterAr || repSettings.defaultLetterheadFooterAr,
          customFooterEn: rep.customFooterEn || repSettings.defaultLetterheadFooterEn,
          blocks: rep.blocks || [],
          lang,
        });
      }

      if (!html) {
        throw new Error(t("تعذر إنشاء قالب الطباعة", "Could not generate print template"));
      }

      onOpenPrintPreview({
        title: `${item.code} — ${lang === "ar" ? item.titleAr : item.titleEn}`,
        html,
        fileName: `${item.code.toLowerCase()}.html`,
      });
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : t("تعذر تحضير المستند للطباعة", "Failed to prepare print document")
      );
    } finally {
      setPrintingId(null);
    }
  };

  if (loading && !indexData) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
        {t("جارٍ تجميع فهرس المستندات من كافة أقسام النظام...", "Indexing all printable documents...")}
      </div>
    );
  }

  if (indexData && !indexData.enabled) {
    return (
      <InlineAlert tone="warn" title={t("مركز الطباعة الشامل غير مفعّل", "Universal Print Center Disabled")}>
        {t(
          "تم تعطيل مركز الطباعة الشامل للمستندات مؤقتاً من إعدادات التقارير والطباعة بواسطة الإدارة.",
          "The Universal Print Center is currently disabled by office management settings."
        )}
      </InlineAlert>
    );
  }

  const groupTabs: Array<{ key: "ALL" | "FINANCIAL" | "OPERATIONAL" | "REPORTS"; label: string }> = [
    { key: "ALL", label: t("جميع المستندات", "All Documents") },
    ...(!hideFinance ? [{ key: "FINANCIAL" as const, label: t("المستندات المالية والعملاء", "Financial Docs") }] : []),
    { key: "OPERATIONAL", label: t("الطلبات والمرشحين والإجراءات", "Operations & Records") },
    { key: "REPORTS", label: t("التقارير التحليلية والرسمية", "Analytics & Official Letters") },
  ];

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#17243A] flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-[#167D83]" />
              <span>{t("مركز الطباعة الشامل للمستندات (A4 / PDF)", "Universal Document Print & PDF Center")}</span>
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              {t(
                "ابحث بأي رقم مرجعي أو اسم لاستعراض المعاينة الرسمية على ترويسة وختم مكتب وسيط التعاون وتصدير PDF مباشر مع التوثيق التلقائي.",
                "Search by any code or name to preview on official A4 letterhead with seal and export to PDF with automatic audit logging."
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-0.5">
              <button
                type="button"
                onClick={() => setHubMode("index")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  hubMode === "index" ? "bg-[#0F766E] text-white" : "text-[#64748B] hover:text-[#0F2933]"
                }`}
              >
                {t("فهرس المستندات", "Document Index")}
              </button>
              <button
                type="button"
                onClick={() => setHubMode("studio")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  hubMode === "studio" ? "bg-[#0F766E] text-white" : "text-[#64748B] hover:text-[#0F2933]"
                }`}
              >
                {t("محرر القوالب والطباعة الحرة", "Template Studio")}
              </button>
            </div>
            {hubMode === "index" && (
              <button type="button" onClick={loadIndex} disabled={loading} className={BTN_SECONDARY}>
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                <span>{t("تحديث الفهرس", "Refresh Index")}</span>
              </button>
            )}
          </div>
        </div>

        {hubMode === "studio" ? (
          <CustomTemplateStudio
            office={overviewData.office}
            onOpenPrintPreview={onOpenPrintPreview}
            onToast={onToast}
          />
        ) : (
          <>

        {/* Governance Notice */}
        <div className="flex flex-wrap items-center gap-3 px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200/80 text-xs text-slate-700">
          <ShieldCheck className="w-4 h-4 text-[#167D83] shrink-0" />
          <span>
            {t(
              "الضوابط المطبقة تلقائياً: ملفات المرشحين لا تظهر رقم الجواز أو المكتب الخارجي مطلقاً، وكل عملية طباعة تُسجّل في سجل التدقيق.",
              "Automatic safeguards active: Candidate sheets strictly mask passport numbers and external agencies, and every print is audited."
            )}
          </span>
          {hideFinance && (
            <span className="inline-flex items-center gap-1 text-amber-800 font-semibold">
              <Lock className="w-3.5 h-3.5" />
              {t("المستندات المالية محجوبة وفق صلاحيتك", "Financial docs masked by RBAC")}
            </span>
          )}
        </div>

        {/* Search & Filters */}
        <div className="grid grid-cols-1 md:grid-cols-[1fr_220px] gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t(
                "ابحث برقم الفاتورة INV- أو الطلب REQ- أو الإجراء EXT- أو العميل CUS- أو المرشح CND- أو الاسم...",
                "Search by INV-, REQ-, EXT-, CUS-, CND-, QUO-, RCV-, RT- or name..."
              )}
              className={`${INPUT_CLS} ps-9`}
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className={INPUT_CLS}
          >
            <option value="ALL">{t("كل أنواع المستندات", "All Document Types")}</option>
            {!hideFinance && (
              <>
                <option value="INVOICE">{t("الفواتير الضريبية (INV)", "Tax Invoices")}</option>
                <option value="QUOTE">{t("عروض الأسعار (QUO)", "Quotations")}</option>
                <option value="RECEIPT_VOUCHER">{t("سندات القبض (RCV)", "Receipt Vouchers")}</option>
                <option value="PAYMENT_VOUCHER">{t("سندات الصرف (PAY)", "Payment Vouchers")}</option>
                <option value="CUSTOMER_STATEMENT">{t("كشوف حساب العملاء", "Client Statements")}</option>
              </>
            )}
            <option value="REQUEST">{t("أوامر عمل الطلبات (REQ)", "Recruitment Requests")}</option>
            <option value="CUSTOMER">{t("ملفات العملاء 360° (CUS)", "Client 360° Profiles")}</option>
            <option value="CANDIDATE">{t("ملفات المرشحين (CND)", "Candidate Profiles")}</option>
            <option value="PROCEDURE">{t("الإجراءات والتسليم (EXT)", "External Procedures")}</option>
            <option value="CUSTOM_REPORT">{t("التقارير الرسمية المحفوظة (RT)", "Saved Official Reports")}</option>
            <option value="ANALYTICS_PRESET">{t("قوالب التحليل الشاملة", "Analytics Presets")}</option>
          </select>
        </div>

        {/* Group Filter Strip */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 pb-3">
          {groupTabs.map((gt) => {
            const active = groupFilter === gt.key;
            return (
              <button
                key={gt.key}
                type="button"
                onClick={() => {
                  setGroupFilter(gt.key);
                  setCategoryFilter("ALL");
                }}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? "bg-[#17243A] text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {gt.label}
              </button>
            );
          })}
          <span className="ms-auto text-xs text-slate-500 font-mono tabular-nums" dir="ltr">
            {filteredItems.length} {t("مستند متاح", "documents")}
          </span>
        </div>

        {/* Results */}
        {filteredItems.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl">
            {t("لا توجد مستندات مطابقة لمعايير البحث الحالية.", "No printable documents match your search.")}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredItems.map((item) => {
              const itemKey = `${item.category}:${item.id}`;
              const busy = printingId === itemKey;
              return (
                <div
                  key={itemKey}
                  className="border border-slate-200 rounded-xl p-3.5 flex items-center justify-between gap-3 hover:border-[#167D83]/60 transition-colors bg-white"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] mb-1">
                      <span className="font-mono font-bold text-[#167D83] tabular-nums" dir="ltr">
                        {item.code}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="font-semibold text-slate-600">{categoryLabel(item.category)}</span>
                      <span className="text-slate-400">·</span>
                      <StatusText status={item.status || "ACTIVE"} />
                    </div>
                    <div className="text-sm font-bold text-[#17243A] truncate">
                      {lang === "ar" ? item.titleAr : item.titleEn}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 truncate">
                      {lang === "ar" ? item.subtitleAr : item.subtitleEn}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1 font-mono tabular-nums" dir="ltr">
                      {formatDate(item.date, lang) || localizeStatus(item.status, lang)}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handlePrintItem(item)}
                    className={`${BTN_TEAL} shrink-0 min-h-[40px]`}
                  >
                    {busy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />}
                    <Printer className="w-3.5 h-3.5 hidden sm:inline" />
                    <span>{busy ? t("جارٍ التجهيز...", "Preparing...") : t("معاينة وطباعة", "Preview & Print")}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
          </>
        )}
      </div>
    </div>
  );
}
