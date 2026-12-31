import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Columns2,
  Eye,
  FileText,
  Layers,
  Loader2,
  Lock,
  Palette,
  PanelLeft,
  RotateCcw,
  Save,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { apiRequest, ApiError } from "../../lib/api.ts";
import {
  NATIVE_SECTION_ORDER,
  PRINT_DOCUMENT_TYPES,
  PRINT_SECTION_SLOT_LABELS,
  PRINT_TEMPLATE_CATALOG,
  PRINT_THEME_PRESETS,
  SYSTEM_FALLBACK_PRINT_THEME,
  clonePrintTheme,
  computeThemeDiffSummary,
  createDefaultPrintThemeStoreConfig,
  evaluatePrintContrast,
  resolvePrintTheme,
  restoreOriginalLayout,
  type PrintDocumentType,
  type PrintFooterMode,
  type PrintHeaderMode,
  type PrintSectionSlot,
  type PrintTemplateId,
  type PrintThemeConfig,
  type PrintThemeStoreConfig,
} from "../../shared/printTheme.ts";
import {
  applyPrintThemeToHtml,
  resolveRuntimePrintTheme,
  setCachedPrintThemeConfig,
} from "../../lib/printThemeRuntime.ts";
import { ManualLayoutCanvas } from "../print/ManualLayoutCanvas.tsx";
import {
  buildAnalyticsReportPrintHtml,
  buildInvoicePrintHtml,
  buildLetterheadReportPrintHtml,
  sanitizePrintPreviewHtml,
} from "../../lib/printDocument.ts";
import type { OfficeProfile, PublicUser } from "../../shared/types.ts";
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEAL, Modal } from "../ui.tsx";

type StudioScope = "global" | "docType" | "template";
type PreviewSampleKey = "letter" | "invoice_no_breakdown" | "analytics_multipage";
type PreviewLayoutView = "split" | "themed" | "original";

function buildPreviewSampleHtml(
  sample: PreviewSampleKey,
  office: OfficeProfile | null
): { html: string; templateId: PrintTemplateId; docType: PrintDocumentType; isNoBreakdown: boolean } {
  const effectiveOffice: OfficeProfile =
    office ||
    ({
      id: "preview-office",
      nameAr: "مكتب وسيط التعاون للاستقدام",
      nameEn: "WASIT AL TAOUN for Recruitment",
      crNumber: "7034477831",
      licenseNumber: "381224",
      phone: "+966 12 000 0000",
      email: "info@wasit.sa",
      addressAr: "المملكة العربية السعودية · جدة · حي النزهة",
      addressEn: "Saudi Arabia · Jeddah · Al-Nuzha District",
      settings: {},
    } as OfficeProfile);

  if (sample === "invoice_no_breakdown") {
    const html = buildInvoicePrintHtml({
      invoice: {
        id: "inv-preview",
        code: "INV-2026-019",
        requestId: "REQ-2026-090",
        customerId: "CUS-2026-005",
        totalAmountSar: 14500,
        paidAmountSar: 5000,
        status: "PARTIAL",
        dueDate: "2026-12-30",
        createdAt: "2026-12-23T08:00:00Z",
        taxMode: "NO_BREAKDOWN",
        lineItems: [
          { id: "li-1", note: "رسوم استقدام عاملة منزلية — باقة متكاملة", amount: 12000, includeVat: false },
          { id: "li-2", note: "خدمات التصديق والمتابعة والإشراف", amount: 2500, includeVat: false },
        ],
      } as any,
      customerName: "خالد عبدالله العتيبي",
      customerPhone: "+966500000001",
      requestCode: "REQ-2026-090",
      payments: [
        {
          id: "pmt-preview",
          code: "PMT-2026-088",
          invoiceId: "inv-preview",
          amountSar: 5000,
          method: "BANK_TRANSFER",
          referenceNo: "TRF-998120",
          paymentType: "INSTALLMENT",
          createdAt: "2026-12-23T08:15:00Z",
        } as any,
      ],
      office: effectiveOffice,
      lang: "ar",
    });
    return { html, templateId: "invoice", docType: "invoice", isNoBreakdown: true };
  }

  if (sample === "analytics_multipage") {
    const employeePerformance = Array.from({ length: 24 }).map((_, idx) => ({
      id: `emp-${idx + 1}`,
      fullName: `أخصائي عمليات ${idx + 1}`,
      role: idx % 3 === 0 ? "Coordinator" : idx % 2 === 0 ? "Recruiter" : "Supervisor",
      requestsAssigned: 8 + (idx % 12),
      offersCreated: 5 + (idx % 9),
      interviewsCoordinated: 3 + (idx % 6),
      proceduresHandled: 4 + (idx % 7),
      auditActions: 15 + idx * 2,
    }));
    const html = buildAnalyticsReportPrintHtml({
      office: effectiveOffice,
      offersMetrics: { totalOffers: 64, acceptedOffers: 42, acceptanceRate: 66 },
      finance: {
        totalInvoicedSar: 420000,
        totalCollectedSar: 318000,
        totalExpensesSar: 92000,
        cashSurplusSar: 226000,
      },
      requestsByStatus: { OPEN: 18, IN_PROGRESS: 26, DELIVERED: 34 },
      candidatesByStatus: { AVAILABLE: 42, RESERVED: 19, HIRED: 28 },
      proceduresByStage: { VISA: 14, CONTRACT: 11, ARRIVAL: 9 },
      employeePerformance,
      vitalKpis: {
        totalErq: 78,
        totalBookedAaq: 46,
        totalInProgressIpq: 26,
        totalDeliveredDhq: 34,
        totalRemainingRuq: 18,
        slaComplianceRate: 91,
      },
      customization: {
        reportTitle: "التقرير التحليلي التنفيذي لمتابعة العمليات",
        subtitle: "ديسمبر 2026 — نسخة معاينة متعددة الصفحات",
        executiveSummary: "يوضح هذا التقرير مؤشرات الأداء والإنجاز الميداني والتوزيع التشغيلي للفترة الحالية.",
      },
      lang: "ar",
    });
    return { html, templateId: "analytics_report", docType: "analytics", isNoBreakdown: false };
  }

  const html = buildLetterheadReportPrintHtml({
    office: effectiveOffice,
    title: "تقرير متابعة عمليات الاستقدام",
    refNumber: "RT-2026-001",
    reportDate: "2026-12-23",
    hijriDate: "1448/07/04 هـ",
    recipient: "السادة / إدارة العمليات المحترمين",
    subject: "ملخص سير طلبات الاستقدام والإجراءات",
    signatoryName: `إدارة ${effectiveOffice.nameAr}`,
    signatoryTitle: "المدير العام",
    showLetterhead: true,
    showStamp: true,
    showSignature: true,
    showFooter: true,
    blocks: [
      {
        id: "b1",
        blockType: "TEXT",
        text: "السلام عليكم ورحمة الله وبركاته،،\n\nنفيدكم بمستجدات طلبات الاستقدام ومراحل إجراءات المرشحات للفترة الحالية. تم إعداد هذا التقرير وفق الهوية الرسمية الأصلية للمكتب بدون أي إضافات جانبية غير مطلوبة.",
        fontSize: 14,
        bold: false,
        italic: false,
        underline: false,
        align: "right",
        color: "#17243A",
        listType: "none",
      },
      {
        id: "b2",
        blockType: "TABLE",
        text: "ملخص حالة الطلبات الجارية",
        tableHeaders: ["رقم الطلب", "العميل", "المهنة", "المرحلة الحالية"],
        tableRows: [
          ["REQ-2026-090", "خالد العتيبي", "عاملة منزلية", "تحت التدقيق"],
          ["REQ-2026-091", "سارة القحطاني", "مربية أطفال", "تأشيرة صادرة"],
          ["REQ-2026-092", "محمد الشمري", "سائق خاص", "بانتظار الوصول"],
        ],
        fontSize: 12,
        bold: false,
        italic: false,
        underline: false,
        align: "right",
        color: "#17243A",
        listType: "none",
      },
    ],
    lang: "ar",
  });
  return { html, templateId: "letterhead_report", docType: "letter", isNoBreakdown: false };
}

export function PrintThemeStudioTab({
  currentUser,
  office,
  onToast,
}: {
  currentUser: PublicUser;
  office: OfficeProfile | null;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [storeConfig, setStoreConfig] = useState<PrintThemeStoreConfig>(
    createDefaultPrintThemeStoreConfig()
  );
  const [canManageGlobal, setCanManageGlobal] = useState(
    Boolean(currentUser.isOfficeOwner || currentUser.roles.includes("General Manager"))
  );

  // Scoped editing state
  const [scope, setScope] = useState<StudioScope>("global");
  const [selectedDocType, setSelectedDocType] = useState<PrintDocumentType>("letter");
  const [selectedTemplateId, setSelectedTemplateId] =
    useState<PrintTemplateId>("letterhead_report");

  // Preview controls
  const [previewSample, setPreviewSample] = useState<PreviewSampleKey>("letter");
  const [previewView, setPreviewView] = useState<PreviewLayoutView>("split");
  const [inspectSideHeaderOnly, setInspectSideHeaderOnly] = useState(false);
  const themedIframeRef = useRef<HTMLIFrameElement | null>(null);
  const savedThemedScrollYRef = useRef(0);
  const themedScrollTargetRef = useRef<string | null>(null);

  // Bulk apply modal
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkTargetMode, setBulkTargetMode] = useState<"all" | "docTypes" | "templates">("all");
  const [bulkDocTypes, setBulkDocTypes] = useState<PrintDocumentType[]>(["letter", "invoice"]);
  const [bulkTemplates, setBulkTemplates] = useState<PrintTemplateId[]>([
    "letterhead_report",
    "invoice",
  ]);
  const [bulkClearLower, setBulkClearLower] = useState(false);
  const [bulkApplying, setBulkApplying] = useState(false);

  // Load config from PostgreSQL API
  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<{
      config: PrintThemeStoreConfig;
      canManageGlobal: boolean;
    }>("/settings/print-themes")
      .then((res) => {
        if (!active) return;
        if (res?.config) {
          setStoreConfig(res.config);
          setCachedPrintThemeConfig(res.config);
        }
        if (typeof res?.canManageGlobal === "boolean") {
          setCanManageGlobal(res.canManageGlobal);
        }
      })
      .catch((err) => {
        if (!active) return;
        onToast(
          "error",
          err instanceof ApiError
            ? err.message
            : "تعذر تحميل إعدادات تنسيقات الطباعة من الخادم."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [onToast]);

  const resolvedCurrent = useMemo(() => {
    return resolvePrintTheme({
      config: storeConfig,
      templateId: scope === "template" ? selectedTemplateId : undefined,
      docType: scope === "docType" ? selectedDocType : undefined,
    });
  }, [storeConfig, scope, selectedDocType, selectedTemplateId]);

  const [draft, setDraft] = useState<PrintThemeConfig>(() =>
    clonePrintTheme(SYSTEM_FALLBACK_PRINT_THEME)
  );

  useEffect(() => {
    setDraft(clonePrintTheme(resolvedCurrent.theme));
    setInspectSideHeaderOnly(false);
  }, [resolvedCurrent.theme, scope, selectedDocType, selectedTemplateId]);

  const hasExplicitOverride = useMemo(() => {
    if (scope === "docType") {
      return Boolean(storeConfig.docTypes[selectedDocType]);
    }
    if (scope === "template") {
      return Boolean(storeConfig.templates[selectedTemplateId]);
    }
    return true;
  }, [storeConfig, scope, selectedDocType, selectedTemplateId]);

  const contrast = useMemo(() => evaluatePrintContrast(draft.colors), [draft.colors]);

  const bulkDiff = useMemo(
    () => computeThemeDiffSummary(storeConfig.global, draft),
    [storeConfig.global, draft]
  );

  const samplePack = useMemo(
    () => buildPreviewSampleHtml(previewSample, office),
    [previewSample, office]
  );

  const previewTheme = useMemo<PrintThemeConfig>(() => {
    if (!inspectSideHeaderOnly) return draft;
    return {
      ...draft,
      sideHeader: {
        ...draft.sideHeader,
        enabled: true,
        side: draft.sideHeader.side || "right",
        content:
          draft.sideHeader.content ||
          "معاينة ترويسة جانبية اختيارية — غير مفعّلة على القوالب الأخرى",
      },
    };
  }, [draft, inspectSideHeaderOnly]);

  const originalPreviewHtml = useMemo(() => {
    const cleanOriginal = applyPrintThemeToHtml(samplePack.html, SYSTEM_FALLBACK_PRINT_THEME, {
      templateId: samplePack.templateId,
      docType: samplePack.docType,
      isNoBreakdown: samplePack.isNoBreakdown,
    });
    return sanitizePrintPreviewHtml(cleanOriginal);
  }, [samplePack]);

  const themedPreviewHtml = useMemo(() => {
    const styled = applyPrintThemeToHtml(samplePack.html, previewTheme, {
      templateId: samplePack.templateId,
      docType: samplePack.docType,
      isNoBreakdown: samplePack.isNoBreakdown,
    });
    return sanitizePrintPreviewHtml(styled);
  }, [samplePack, previewTheme]);

  const capturePreviewScroll = (target?: string) => {
    try {
      const win = themedIframeRef.current?.contentWindow;
      if (win) savedThemedScrollYRef.current = win.scrollY;
    } catch {
      // ignore sandbox errors
    }
    if (target) themedScrollTargetRef.current = target;
  };

  const handleThemedIframeLoad = () => {
    const win = themedIframeRef.current?.contentWindow;
    const doc = themedIframeRef.current?.contentDocument;
    if (!win || !doc) return;
    try {
      win.scrollTo({ top: savedThemedScrollYRef.current, behavior: "auto" });
      const target = themedScrollTargetRef.current;
      if (target) {
        themedScrollTargetRef.current = null;
        const el = doc.querySelector(`[data-scroll-target="${target}"]`);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      }
    } catch {
      // ignore
    }
  };

  const updateDraft = (
    updater: (cur: PrintThemeConfig) => PrintThemeConfig,
    scrollTarget?: string
  ) => {
    capturePreviewScroll(scrollTarget);
    setDraft((prev) => updater(prev));
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = PRINT_THEME_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    updateDraft((cur) => ({
      ...cur,
      presetId: preset.id,
      layoutMode: preset.layoutMode,
      colors: { ...preset.colors },
      sideHeader: preset.layoutMode === "original" ? { ...cur.sideHeader, enabled: false } : cur.sideHeader,
      visibility:
        preset.layoutMode === "original"
          ? { ...cur.visibility, headerMode: "original" }
          : cur.visibility,
    }));
  };

  const handleRestoreOriginal = () => {
    updateDraft((cur) => restoreOriginalLayout(cur, true));
    setInspectSideHeaderOnly(false);
    onToast("info", "تمت استعادة تخطيط القالب الأصلي مع الحفاظ على لوحة الألوان المختارة.");
  };

  const handleMoveSlot = (slot: PrintSectionSlot, dir: -1 | 1) => {
    updateDraft((cur) => {
      const arr = [...cur.sectionOrder];
      const idx = arr.indexOf(slot);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= arr.length) return cur;
      [arr[idx], arr[target]] = [arr[target], arr[idx]];
      return { ...cur, layoutMode: "themed", sectionOrder: arr };
    });
  };

  const handleSave = async () => {
    if (!canManageGlobal) {
      onToast("error", "حفظ تنسيقات الطباعة متاح لمالك المكتب أو المدير العام فقط.");
      return;
    }
    setSaving(true);
    try {
      const endpoint =
        scope === "global"
          ? "/settings/print-themes/global"
          : scope === "docType"
            ? `/settings/print-themes/doc-type/${selectedDocType}`
            : `/settings/print-themes/template/${selectedTemplateId}`;

      const res = await apiRequest<{ config: PrintThemeStoreConfig }>(endpoint, {
        method: "PUT",
        body: { theme: draft },
      });
      if (res?.config) {
        setStoreConfig(res.config);
        setCachedPrintThemeConfig(res.config);
      }
      onToast("success", "تم حفظ تنسيق الطباعة في قاعدة البيانات بنجاح.");
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError ? err.message : "تعذر حفظ تنسيق الطباعة."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleResetOverride = async () => {
    if (!canManageGlobal || scope === "global") return;
    setSaving(true);
    try {
      const key = scope === "docType" ? selectedDocType : selectedTemplateId;
      const res = await apiRequest<{ config: PrintThemeStoreConfig }>(
        `/settings/print-themes/${scope}/${key}`,
        { method: "DELETE" }
      );
      if (res?.config) {
        setStoreConfig(res.config);
        setCachedPrintThemeConfig(res.config);
      }
      onToast("success", "تم حذف التخصيص والعودة لوراثة الإعداد الأب.");
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError ? err.message : "تعذر إعادة الضبط."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleBulkApply = async () => {
    if (!canManageGlobal) return;
    setBulkApplying(true);
    try {
      const res = await apiRequest<{ config: PrintThemeStoreConfig; affectedCount: number }>(
        "/settings/print-themes/bulk-apply",
        {
          method: "POST",
          body: {
            theme: draft,
            targetMode: bulkTargetMode,
            docTypeKeys: bulkTargetMode === "docTypes" ? bulkDocTypes : undefined,
            templateKeys: bulkTargetMode === "templates" ? bulkTemplates : undefined,
            clearLowerOverrides: bulkTargetMode === "all" ? bulkClearLower : false,
          },
        }
      );
      if (res?.config) {
        setStoreConfig(res.config);
        setCachedPrintThemeConfig(res.config);
      }
      setBulkOpen(false);
      onToast(
        "success",
        `تم تعميم التنسيق بنجاح (${res?.affectedCount ?? 1} نطاق/قالب محدث).`
      );
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError ? err.message : "تعذر تعميم التنسيق."
      );
    } finally {
      setBulkApplying(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 flex items-center justify-center gap-2 text-sm text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin text-[#167D83]" />
        <span>جارٍ تحميل استوديو تنسيقات وهوية الطباعة...</span>
      </div>
    );
  }

  const scopeBadgeLabel =
    resolvedCurrent.source === "template"
      ? "تخصيص خاص بهذا القالب"
      : resolvedCurrent.source === "docType"
        ? "موروث من نوع المستند"
        : resolvedCurrent.source === "global"
          ? "موروث من الافتراضي العام"
          : "القالب الأصلي للنظام";

  return (
    <div dir="rtl" className="space-y-5">
      {/* Top Action & Scope Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Palette className="w-5 h-5 text-[#167D83]" />
              <h2 className="text-base font-bold text-[#17243A]">
                استوديو تنسيقات وهوية الطباعة (Original-First)
              </h2>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed max-w-2xl">
              تحترم جميع القوالب تخطيطها الأصلي افتراضياً دون أي ترويسة جانبية أو عمود إضافي ما لم
              تفعّله يدوياً لنطاق محدد. أولوية التطبيق: تخصيص الطباعة الواحدة ← القالب ← نوع المستند
              ← الافتراضي العام.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRestoreOriginal}
              className={BTN_SECONDARY}
              title="إعادة التخطيط الأصلي مع الحفاظ على الألوان"
            >
              <RotateCcw className="w-4 h-4 text-[#167D83]" />
              <span>مطابقة القالب الأصلي</span>
            </button>
            {canManageGlobal && (
              <>
                <button
                  type="button"
                  onClick={() => setBulkOpen(true)}
                  className={BTN_SECONDARY}
                >
                  <Share2 className="w-4 h-4" />
                  <span>تعميم على الكل</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className={BTN_TEAL}
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  <span>حفظ النطاق الحالي</span>
                </button>
              </>
            )}
          </div>
        </div>

        {!canManageGlobal && (
          <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-600 flex items-center gap-2">
            <Lock className="w-4 h-4 text-slate-400 shrink-0" />
            <span>
              وضع المعاينة للقراءة فقط — يمكنك استخدام «تخصيص سريع لهذه الطباعة» داخل نافذة
              الطباعة، بينما حفظ الإعدادات العامة والتعميم متاحان لمالك المكتب أو المدير العام فقط.
            </span>
          </div>
        )}

        {/* Scope Selector */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-slate-100 items-end">
          <div className="md:col-span-4 space-y-1">
            <label className="text-[11px] font-bold text-slate-600">نطاق التعديل</label>
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg text-xs">
              {(
                [
                  ["global", "الافتراضي العام"],
                  ["docType", "نوع المستند"],
                  ["template", "قالب محدد"],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setScope(k)}
                  className={`py-1.5 rounded-md font-semibold transition-colors cursor-pointer ${
                    scope === k ? "bg-white text-[#17243A] shadow-xs" : "text-slate-600 hover:text-[#17243A]"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="md:col-span-5 space-y-1">
            {scope === "docType" && (
              <>
                <label className="text-[11px] font-bold text-slate-600">اختر نوع المستند</label>
                <select
                  value={selectedDocType}
                  onChange={(e) => {
                    const dt = e.target.value as PrintDocumentType;
                    setSelectedDocType(dt);
                    if (dt === "invoice" || dt === "quote") setPreviewSample("invoice_no_breakdown");
                    else if (dt === "analytics") setPreviewSample("analytics_multipage");
                    else setPreviewSample("letter");
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-[#17243A]"
                >
                  {PRINT_DOCUMENT_TYPES.map((dt) => (
                    <option key={dt.id} value={dt.id}>
                      {dt.labelAr}
                    </option>
                  ))}
                </select>
              </>
            )}
            {scope === "template" && (
              <>
                <label className="text-[11px] font-bold text-slate-600">
                  اختر القالب ({PRINT_TEMPLATE_CATALOG.length} قوالب رسمية)
                </label>
                <select
                  value={selectedTemplateId}
                  onChange={(e) => {
                    const tpl = e.target.value as PrintTemplateId;
                    setSelectedTemplateId(tpl);
                    if (tpl === "invoice" || tpl === "quote") setPreviewSample("invoice_no_breakdown");
                    else if (tpl === "analytics_report" || tpl === "specialized_analytics" || tpl === "requests_summary") {
                      setPreviewSample("analytics_multipage");
                    } else {
                      setPreviewSample("letter");
                    }
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-[#17243A]"
                >
                  {PRINT_TEMPLATE_CATALOG.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.labelAr}
                    </option>
                  ))}
                </select>
              </>
            )}
            {scope === "global" && (
              <div className="text-xs text-slate-500 py-2">
                يُطبَّق الافتراضي العام على أي مستند لا يملك تخصيصاً على مستوى نوعه أو قالبه.
              </div>
            )}
          </div>

          <div className="md:col-span-3 flex flex-wrap items-center justify-end gap-2">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F0F8F8] border border-[#167D83]/25 text-[#167D83] text-[11px] font-semibold">
              <Layers className="w-3 h-3" />
              <span>{scopeBadgeLabel}</span>
            </span>
            {scope !== "global" && hasExplicitOverride && canManageGlobal && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleResetOverride()}
                className="text-[11px] text-rose-600 hover:underline font-semibold cursor-pointer"
              >
                حذف التخصيص
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Split Workspace: Controls (right in RTL) + Live A4 Preview (left in RTL) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Controls Column */}
        <div className="xl:col-span-5 space-y-4">
          {/* 1. Executive Presets */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-[#17243A]">
              <Palette className="w-4 h-4 text-[#167D83]" />
              <span>القوالب التنفيذية الجاهزة (الخليجية والدولية)</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PRINT_THEME_PRESETS.map((preset) => {
                const active = draft.presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleApplyPreset(preset.id)}
                    className={`text-start rounded-xl border p-2.5 transition-all cursor-pointer space-y-1.5 ${
                      active
                        ? "border-[#167D83] bg-[#F0F8F8]/60 ring-1 ring-[#167D83]/30"
                        : "border-slate-200 hover:border-slate-300 bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#17243A]">{preset.labelAr}</span>
                      <div className="flex items-center gap-1">
                        <span
                          className="w-3.5 h-3.5 rounded-full border border-white shadow-xs"
                          style={{ background: preset.colors.tableHeaderBg }}
                        />
                        <span
                          className="w-3.5 h-3.5 rounded-full border border-white shadow-xs"
                          style={{ background: preset.colors.accent }}
                        />
                      </div>
                    </div>
                    <p className="text-[10.5px] text-slate-500 leading-snug">
                      {preset.descriptionAr}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. Side Header (STRICTLY OPT-IN) */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2">
                <PanelLeft className="w-4 h-4 text-[#167D83] mt-0.5 shrink-0" />
                <div>
                  <h3 className="text-xs font-bold text-[#17243A]">
                    الترويسة الجانبية (اختيارية — معطّلة افتراضياً)
                  </h3>
                  <p className="text-[10.5px] text-slate-500 leading-relaxed mt-0.5">
                    لن تُضاف أي ترويسة جانبية أو عمود هامش تلقائياً أثناء الطباعة. لا تتفعّل إلا عند
                    تشغيل هذا الخيار صراحةً للنطاق المحدد فقط.
                  </p>
                </div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={draft.sideHeader.enabled}
                  onChange={(e) => {
                    const enabled = e.target.checked;
                    updateDraft((cur) => ({
                      ...cur,
                      layoutMode: enabled ? "themed" : cur.layoutMode,
                      sideHeader: { ...cur.sideHeader, enabled },
                      visibility: {
                        ...cur.visibility,
                        headerMode: enabled
                          ? cur.sideHeader.side === "left"
                            ? "side-left"
                            : "side-right"
                          : cur.visibility.headerMode === "side-left" ||
                              cur.visibility.headerMode === "side-right"
                            ? "original"
                            : cur.visibility.headerMode,
                      },
                    }));
                  }}
                  className="sr-only peer"
                />
                <div className="w-9 h-5 bg-slate-200 rounded-full peer peer-checked:bg-[#167D83] after:content-[''] after:absolute after:top-0.5 after:start-0.5 after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-4 rtl:peer-checked:after:-translate-x-4" />
              </label>
            </div>

            {draft.sideHeader.enabled && (
              <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-100 text-xs">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-slate-600">الجهة</label>
                  <select
                    value={draft.sideHeader.side}
                    onChange={(e) => {
                      const side = e.target.value as "left" | "right";
                      updateDraft((cur) => ({
                        ...cur,
                        sideHeader: { ...cur.sideHeader, side },
                        visibility: {
                          ...cur.visibility,
                          headerMode: side === "left" ? "side-left" : "side-right",
                        },
                      }));
                    }}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white"
                  >
                    <option value="right">يمين الصفحة</option>
                    <option value="left">يسار الصفحة</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-slate-600">
                    العرض ({draft.sideHeader.widthMm} ملم)
                  </label>
                  <input
                    type="range"
                    min={30}
                    max={65}
                    value={draft.sideHeader.widthMm}
                    onChange={(e) =>
                      updateDraft((cur) => ({
                        ...cur,
                        sideHeader: { ...cur.sideHeader, widthMm: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-[#167D83]"
                  />
                </div>
                <div className="col-span-2 space-y-1">
                  <label className="text-[11px] font-semibold text-slate-600">
                    محتوى الترويسة الجانبية (اختياري)
                  </label>
                  <textarea
                    rows={2}
                    value={draft.sideHeader.content}
                    onChange={(e) =>
                      updateDraft((cur) => ({
                        ...cur,
                        sideHeader: { ...cur.sideHeader, content: e.target.value },
                      }))
                    }
                    placeholder="مثال: رقم الترخيص، هاتف الطوارئ، أو رمز المرجع..."
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs resize-none"
                  />
                </div>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.sideHeader.showLogo}
                    onChange={(e) =>
                      updateDraft((cur) => ({
                        ...cur,
                        sideHeader: { ...cur.sideHeader, showLogo: e.target.checked },
                      }))
                    }
                    className="accent-[#167D83]"
                  />
                  <span>إظهار الشعار</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.sideHeader.showMeta}
                    onChange={(e) =>
                      updateDraft((cur) => ({
                        ...cur,
                        sideHeader: { ...cur.sideHeader, showMeta: e.target.checked },
                      }))
                    }
                    className="accent-[#167D83]"
                  />
                  <span>إظهار الرقم والتاريخ</span>
                </label>
              </div>
            )}
          </section>

          {/* 3. Granular Visibility & Slots */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs">
            <div className="flex items-center gap-2 font-bold text-[#17243A]">
              <SlidersHorizontal className="w-4 h-4 text-[#167D83]" />
              <span>إظهار وإخفاء العناصر وموضع الترويسة والتذييل</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-600">نمط الترويسة</label>
                <select
                  value={draft.visibility.hideHeader ? "hidden" : draft.visibility.headerMode}
                  onChange={(e) => {
                    const headerMode = e.target.value as PrintHeaderMode;
                    updateDraft(
                      (cur) => ({
                        ...cur,
                        layoutMode: headerMode === "original" ? "original" : "themed",
                        visibility: {
                          ...cur.visibility,
                          headerMode,
                          hideHeader: headerMode === "hidden",
                        },
                        sideHeader:
                          headerMode === "side-left" || headerMode === "side-right"
                            ? {
                                ...cur.sideHeader,
                                enabled: true,
                                side: headerMode === "side-left" ? "left" : "right",
                              }
                            : { ...cur.sideHeader, enabled: false },
                      }),
                      "header"
                    );
                  }}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white"
                >
                  <option value="original">أصلي (الورق الرسمي المعتاد)</option>
                  <option value="banner">بانر علوي ملوّن</option>
                  <option value="compact">مضغوط علوي</option>
                  <option value="side-right">جانبي يمين (اختياري)</option>
                  <option value="side-left">جانبي يسار (اختياري)</option>
                  <option value="hidden">مخفي بالكامل</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-600">موضع التذييل</label>
                <select
                  value={draft.visibility.footerMode}
                  onChange={(e) =>
                    updateDraft(
                      (cur) => ({
                        ...cur,
                        visibility: { ...cur.visibility, footerMode: e.target.value as PrintFooterMode },
                      }),
                      "footer"
                    )
                  }
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white"
                >
                  <option value="anchored">مثبّت أسفل صفحة التقرير الواحد</option>
                  <option value="natural">تدفّق طبيعي أسفل المحتوى</option>
                  <option value="hidden">مخفي</option>
                </select>
              </div>
            </div>

            {/* Explicit Hide Header Checkbox & Doc-Type Label Controls */}
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 space-y-2">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="font-bold text-[#17243A] text-[11px]">
                  إخفاء الترويسة بالكامل (للورق الرسمي المطبوع مسبقاً)
                </span>
                <input
                  type="checkbox"
                  checked={Boolean(draft.visibility.hideHeader || draft.visibility.headerMode === "hidden")}
                  onChange={(e) => {
                    const hideHeader = e.target.checked;
                    updateDraft(
                      (cur) => ({
                        ...cur,
                        layoutMode: hideHeader ? "themed" : cur.layoutMode,
                        sideHeader: hideHeader ? { ...cur.sideHeader, enabled: false } : cur.sideHeader,
                        visibility: {
                          ...cur.visibility,
                          hideHeader,
                          headerMode: hideHeader
                            ? "hidden"
                            : cur.visibility.headerMode === "hidden"
                              ? "original"
                              : cur.visibility.headerMode,
                        },
                      }),
                      "header"
                    );
                  }}
                  className="accent-[#167D83]"
                />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1.5 border-t border-slate-200/70">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.visibility.showDocTypeBadge}
                    onChange={(e) =>
                      updateDraft(
                        (cur) => ({
                          ...cur,
                          visibility: { ...cur.visibility, showDocTypeBadge: e.target.checked },
                        }),
                        "docTypeBadge"
                      )
                    }
                    className="accent-[#167D83]"
                  />
                  <span className="text-[11px] text-slate-700">إظهار شارة «خطاب / تقرير رسمي»</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.visibility.showHeaderSubMeta}
                    onChange={(e) =>
                      updateDraft(
                        (cur) => ({
                          ...cur,
                          visibility: { ...cur.visibility, showHeaderSubMeta: e.target.checked },
                        }),
                        "header"
                      )
                    }
                    className="accent-[#167D83]"
                  />
                  <span className="text-[11px] text-slate-700">إظهار سطر المرجع والتاريخ بالرأس</span>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
              {(
                [
                  ["showMetaBar", "شريط البيانات المرجعية", "meta"],
                  ["showBodySummary", "الملخص التنفيذي", "summary"],
                  ["showTables", "الجداول والبنود", "tables"],
                  ["showVatBreakdown", "تفصيل الضريبة (عدا NO_BREAKDOWN)", "vat"],
                  ["showQrCode", "رمز التحقق QR", "qr"],
                  ["showStamp", "الختم الرسمي", "stamp"],
                  ["showSignatures", "التوقيعات", "signatures"],
                  ["showContactBar", "شريط التواصل السفلي", "footer"],
                ] as const
              ).map(([key, label, target]) => (
                <label key={key} className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.visibility[key]}
                    onChange={(e) =>
                      updateDraft(
                        (cur) => ({
                          ...cur,
                          visibility: { ...cur.visibility, [key]: e.target.checked },
                        }),
                        target
                      )
                    }
                    className="accent-[#167D83]"
                  />
                  <span className="text-[11px] text-slate-700">{label}</span>
                </label>
              ))}
            </div>

            {/* Universal Manual Layout Control (Free Pointer/Touch Canvas + Flow + Original) */}
            <div className="pt-2.5 border-t border-slate-100 space-y-2.5">
              <div>
                <span className="text-[11.5px] font-bold text-[#17243A] block">
                  التحكم اليدوي التفاعلي (الوضع الحر بالسحب والإفلات / الانسيابي / الأصلي)
                </span>
                <span className="text-[10px] text-slate-500">
                  اسحب العناصر بالماوس أو اللمس داخل حدود A4 مع المحاذاة والشبكة والربط الحي بالألوان والتباين
                </span>
              </div>
              <ManualLayoutCanvas
                theme={draft}
                showColorBinding
                onChange={(updater, scrollTarget) => updateDraft(updater, scrollTarget)}
              />
            </div>
          </section>

          {/* 4. Colors, Density & WCAG Contrast */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-[#17243A]">الألوان والكثافة والتباين</span>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold ${
                  contrast.passed
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                    : "bg-amber-50 text-amber-800 border border-amber-200"
                }`}
              >
                {contrast.passed ? (
                  <CheckCircle2 className="w-3 h-3" />
                ) : (
                  <AlertTriangle className="w-3 h-3" />
                )}
                <span>
                  {contrast.passed
                    ? `تباين ممتاز (${contrast.headerRatio}:1)`
                    : `تحذير تباين (${contrast.issues.length})`}
                </span>
              </span>
            </div>

            {!contrast.passed && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-[11px] text-amber-900 space-y-1">
                {contrast.issues.map((issue) => (
                  <div key={issue.id} className="flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      {issue.labelAr} ({issue.ratio}:1 — الموصى به {issue.minRatio}:1 فأعلى)
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {(
                [
                  ["accent", "الإطار / التمييز"],
                  ["tableHeaderBg", "خلفية رأس الجدول"],
                  ["tableHeaderText", "نص رأس الجدول"],
                  ["tableZebraBg", "صفوف متناوبة"],
                  ["tableBorder", "حدود الجداول"],
                  ["bodyTextColor", "نص المحتوى"],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="space-y-1 block">
                  <span className="text-[10.5px] text-slate-600 font-semibold block">{label}</span>
                  <div className="flex items-center gap-1.5 border border-slate-200 rounded-lg px-1.5 py-1 bg-white">
                    <input
                      type="color"
                      value={draft.colors[key]}
                      onChange={(e) =>
                        updateDraft((cur) => ({
                          ...cur,
                          presetId: "custom",
                          colors: { ...cur.colors, [key]: e.target.value.toUpperCase() },
                        }))
                      }
                      className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent p-0"
                    />
                    <span className="font-mono text-[10px] text-slate-600" dir="ltr">
                      {draft.colors[key]}
                    </span>
                  </div>
                </label>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-100">
              <div className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-600 block">كثافة الطباعة</span>
                <select
                  value={draft.density}
                  onChange={(e) =>
                    updateDraft((cur) => ({
                      ...cur,
                      density: e.target.value as PrintThemeConfig["density"],
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white"
                >
                  <option value="compact">مضغوطة (صفوف أكثر بالصفحة)</option>
                  <option value="comfortable">متوازنة (موصى بها)</option>
                  <option value="spacious">واسعة (للمراسلات الرسمية)</option>
                </select>
              </div>
              <div className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-600 block">
                  حجم الخط ({Math.round(draft.fontSizeScale * 100)}%)
                </span>
                <input
                  type="range"
                  min={0.9}
                  max={1.15}
                  step={0.05}
                  value={draft.fontSizeScale}
                  onChange={(e) =>
                    updateDraft((cur) => ({
                      ...cur,
                      fontSizeScale: Number(e.target.value),
                    }))
                  }
                  className="w-full accent-[#167D83] mt-1.5"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.printColorAdjustExact}
                onChange={(e) =>
                  updateDraft((cur) => ({ ...cur, printColorAdjustExact: e.target.checked }))
                }
                className="accent-[#167D83]"
              />
              <span className="text-[11px] text-slate-700">
                تثبيت الألوان بدقة عند الطباعة (`print-color-adjust: exact`)
              </span>
            </label>
          </section>
        </div>

        {/* Split Live A4 Preview Column */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <FileText className="w-4 h-4 text-[#167D83]" />
              <span className="font-bold text-[#17243A]">معاينة A4 حية</span>
              <select
                value={previewSample}
                onChange={(e) => setPreviewSample(e.target.value as PreviewSampleKey)}
                className="ms-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-[#17243A]"
              >
                <option value="letter">تقرير متابعة عمليات الاستقدام (أصلي)</option>
                <option value="invoice_no_breakdown">فاتورة بنمط NO_BREAKDOWN</option>
                <option value="analytics_multipage">تقرير تحليلي متعدد الصفحات</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border border-slate-200 bg-white text-[10.5px] font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={inspectSideHeaderOnly}
                  onChange={(e) => setInspectSideHeaderOnly(e.target.checked)}
                  className="accent-[#167D83]"
                />
                <span>فحص ترويسة جانبية (للمعاينة فقط)</span>
              </label>

              <div className="inline-flex items-center p-0.5 bg-slate-200/70 rounded-lg text-[10.5px]">
                <button
                  type="button"
                  onClick={() => setPreviewView("split")}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-semibold cursor-pointer ${
                    previewView === "split" ? "bg-white text-[#17243A] shadow-xs" : "text-slate-600"
                  }`}
                >
                  <Columns2 className="w-3 h-3" />
                  <span>مقارنة</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewView("themed")}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-semibold cursor-pointer ${
                    previewView === "themed" ? "bg-white text-[#17243A] shadow-xs" : "text-slate-600"
                  }`}
                >
                  <Eye className="w-3 h-3" />
                  <span>المطبوع</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewView("original")}
                  className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                    previewView === "original" ? "bg-white text-[#17243A] shadow-xs" : "text-slate-600"
                  }`}
                >
                  الأصلي
                </button>
              </div>
            </div>
          </div>

          <div className="p-3 bg-slate-200/70 grid grid-cols-1 lg:grid-cols-2 gap-3 min-h-[680px]">
            {(previewView === "split" || previewView === "original") && (
              <div
                className={`flex flex-col rounded-lg overflow-hidden border border-slate-300 bg-white ${
                  previewView === "original" ? "lg:col-span-2" : ""
                }`}
              >
                <div className="px-3 py-1.5 bg-slate-100 border-b border-slate-200 text-[11px] font-bold text-slate-600 flex items-center justify-between">
                  <span>القالب الأصلي (بدون إضافات)</span>
                  <span className="text-[10px] font-normal text-slate-500">
                    layoutMode: original
                  </span>
                </div>
                <iframe
                  title="Original A4 Preview"
                  srcDoc={originalPreviewHtml}
                  sandbox="allow-same-origin"
                  className="w-full flex-1 min-h-[620px] bg-white border-0"
                />
              </div>
            )}

            {(previewView === "split" || previewView === "themed") && (
              <div
                className={`flex flex-col rounded-lg overflow-hidden border border-[#167D83]/40 bg-white ${
                  previewView === "themed" ? "lg:col-span-2" : ""
                }`}
              >
                <div className="px-3 py-1.5 bg-[#F0F8F8] border-b border-[#167D83]/25 text-[11px] font-bold text-[#167D83] flex items-center justify-between">
                  <span>
                    مخرجات الطباعة / PDF الحالية
                    {inspectSideHeaderOnly ? " (معاينة جانبية مؤقتة)" : ""}
                  </span>
                  <span className="text-[10px] font-mono" dir="ltr">
                    {previewTheme.layoutMode}
                  </span>
                </div>
                <iframe
                  ref={themedIframeRef}
                  title="Themed A4 Preview"
                  srcDoc={themedPreviewHtml}
                  onLoad={handleThemedIframeLoad}
                  sandbox="allow-same-origin"
                  className="w-full flex-1 min-h-[620px] bg-white border-0"
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bulk Apply Modal ("تعميم على الكل") */}
      <Modal
        open={bulkOpen}
        onClose={() => !bulkApplying && setBulkOpen(false)}
        title="تعميم تنسيق الطباعة على القوالب"
        subtitle="راجع نطاق التعميم وملخص الفروقات قبل الاعتماد."
        maxWidth="max-w-lg"
      >
        <div dir="rtl" className="space-y-4 text-xs">
          <div className="space-y-1.5">
            <label className="font-bold text-[#17243A] block">نطاق التعميم</label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ["all", "جميع القوالب"],
                  ["docTypes", "أنواع محددة"],
                  ["templates", "قوالب محددة"],
                ] as const
              ).map(([m, lbl]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setBulkTargetMode(m)}
                  className={`py-2 px-2 rounded-lg border font-semibold cursor-pointer ${
                    bulkTargetMode === m
                      ? "bg-[#167D83] text-white border-[#167D83]"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {bulkTargetMode === "all" && (
            <label className="flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-200 p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={bulkClearLower}
                onChange={(e) => setBulkClearLower(e.target.checked)}
                className="accent-[#167D83] mt-0.5"
              />
              <span className="text-amber-900 leading-relaxed">
                مسح جميع التخصيصات الفرعية لأنواع المستندات والقوالب الفردية لتوحيدها بالكامل مع
                هذا التنسيق (يبقى خيار «ترويسة جانبية» كما حدّدته فقط).
              </span>
            </label>
          )}

          {bulkTargetMode === "docTypes" && (
            <div className="grid grid-cols-2 gap-2">
              {PRINT_DOCUMENT_TYPES.map((dt) => (
                <label
                  key={dt.id}
                  className="flex items-center gap-2 rounded-lg border border-slate-200 p-2 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={bulkDocTypes.includes(dt.id)}
                    onChange={(e) =>
                      setBulkDocTypes((prev) =>
                        e.target.checked ? [...prev, dt.id] : prev.filter((k) => k !== dt.id)
                      )
                    }
                    className="accent-[#167D83]"
                  />
                  <span>{dt.labelAr}</span>
                </label>
              ))}
            </div>
          )}

          {bulkTargetMode === "templates" && (
            <div className="max-h-48 overflow-y-auto space-y-1.5 border border-slate-200 rounded-lg p-2">
              {PRINT_TEMPLATE_CATALOG.map((tpl) => (
                <label key={tpl.id} className="flex items-center gap-2 p-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkTemplates.includes(tpl.id)}
                    onChange={(e) =>
                      setBulkTemplates((prev) =>
                        e.target.checked ? [...prev, tpl.id] : prev.filter((k) => k !== tpl.id)
                      )
                    }
                    className="accent-[#167D83]"
                  />
                  <span>{tpl.labelAr}</span>
                </label>
              ))}
            </div>
          )}

          {/* Diff Summary */}
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-1.5">
            <div className="font-bold text-[#17243A] flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#167D83]" />
              <span>ملخص الفروقات مقارنةً بالإعداد العام الحالي</span>
            </div>
            {bulkDiff.length === 0 ? (
              <p className="text-slate-500">لا توجد فروقات جوهرية عن الإعداد العام الحالي.</p>
            ) : (
              <ul className="space-y-1">
                {bulkDiff.map((item, idx) => (
                  <li key={idx} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-slate-700">{item.fieldAr}</span>
                    <span className="font-mono text-slate-500">
                      {item.beforeAr} ← <strong className="text-[#167D83]">{item.afterAr}</strong>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={bulkApplying}
              onClick={() => setBulkOpen(false)}
              className={BTN_SECONDARY}
            >
              <X className="w-4 h-4" />
              <span>إلغاء</span>
            </button>
            <button
              type="button"
              disabled={bulkApplying}
              onClick={() => void handleBulkApply()}
              className={BTN_PRIMARY}
            >
              {bulkApplying ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Share2 className="w-4 h-4" />
              )}
              <span>تأكيد وتعميم التنسيق</span>
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
