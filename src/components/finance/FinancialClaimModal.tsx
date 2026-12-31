import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  FileDown,
  FilePlus2,
  Loader2,
  Plus,
  Printer,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import { formatSarArabicTafqeet } from "../../lib/arabicTafqeet.ts";
import {
  buildFinancialClaimDocumentHtml,
  combineDocumentWithFinancialClaimHtml,
  type FinancialClaimData,
  type FinancialClaimParagraph,
  type FinancialClaimTable,
} from "../../lib/financialClaimPrint.ts";
import {
  downloadPdfFromPrintHtml,
  sanitizePrintPreviewHtml,
  triggerIframePrint,
} from "../../lib/printDocument.ts";
import {
  applyPrintThemeToHtml,
  resolveRuntimePrintTheme,
} from "../../lib/printThemeRuntime.ts";
import {
  buildAttachedReportPageHtml,
  buildUnifiedMultiPagePdfHtml,
  type UnifiedPdfPageItem,
} from "../../lib/unifiedPdfPackage.ts";
import type { PrintThemeConfig } from "../../shared/printTheme.ts";
import type { OfficeProfile } from "../../shared/types.ts";
import { ManualLayoutCanvas } from "../print/ManualLayoutCanvas.tsx";
import { useBodyScrollLock } from "../ui.tsx";

export interface FinancialClaimModalProps {
  open: boolean;
  onClose: () => void;
  docKind: "invoice" | "quote";
  docCode: string;
  requestCode?: string;
  customerName: string;
  customerPhone?: string;
  customerAddress?: string;
  customerTaxNumber?: string;
  amountSar: number;
  dueDate?: string;
  isNoBreakdown: boolean;
  primaryDocHtml: string;
  office?: Partial<OfficeProfile> & { iban?: string | null; taxNumber?: string | null };
  onToast?: (tone: "success" | "error" | "info", msg: string) => void;
}

function makeInitialClaim(props: FinancialClaimModalProps): FinancialClaimData {
  const officeNameAr = props.office?.nameAr || "مكتب وسيط التعاون للاستقدام";
  const today = new Date().toISOString().slice(0, 10);
  const docLabel = props.docKind === "invoice" ? "الفاتورة" : "عرض السعر";
  const safeAmount = Math.max(0, Number(props.amountSar) || 0);

  return {
    docKind: props.docKind,
    docCode: props.docCode,
    requestCode: props.requestCode || "",
    claimRef: `CLM-${props.docCode}`,
    claimDate: today,
    dueDate: props.dueDate ? props.dueDate.slice(0, 10) : today,
    customerName: props.customerName || "العميل الكريم",
    customerAddress: props.customerAddress || "",
    customerPhone: props.customerPhone || "",
    customerTaxNumber: props.customerTaxNumber || "",
    amountSar: safeAmount,
    tafqeetText: formatSarArabicTafqeet(safeAmount),
    isNoBreakdown: props.isNoBreakdown,
    subject: `مطالبة مالية بموجب ${docLabel} رقم ${props.docCode}`,
    greeting: "السلام عليكم ورحمة الله وبركاته،،",
    bodyText: `بالإشارة إلى ${docLabel} رقم (${props.docCode})${props.requestCode ? ` المرتبط بالطلب رقم (${props.requestCode})` : ""}، نرجو منكم التكرم بتحويل مبلغ المطالبة المالية الموضح أدناه إلى الحساب البنكي الرسمي للمكتب وتزويدنا بإيصال التحويل لاستكمال إجراءاتكم على الوجه الأكمل.`,
    closingText: "شاكرين لكم حسن تعاونكم وثقتكم المستمرة بنا، وتفضلوا بقبول فائق الاحترام والتقدير.",
    bankName: "مصرف الراجحي",
    accountHolder: officeNameAr,
    accountNumber: "",
    iban: props.office?.iban || "",
    crNumber: props.office?.crNumber || "7034477831",
    unifiedNumber: props.office?.crNumber || "7034477831",
    officeAddress: props.office?.addressAr || "",
    officePhone: props.office?.phone || "",
    officeEmail: props.office?.email || "",
    signatoryTitle: "الإدارة المالية / المدير العام",
    signatoryName: officeNameAr,
    showHeader: true,
    showDocTypeBadge: true,
    showBankBox: true,
    showStamp: true,
    showSignature: true,
    showFooter: true,
    extraParagraphs: [],
    extraTables: [],
  };
}

export function FinancialClaimModal(props: FinancialClaimModalProps) {
  const { open, onClose, primaryDocHtml, office, onToast } = props;
  useBodyScrollLock(open);

  const [claim, setClaim] = useState<FinancialClaimData>(() => makeInitialClaim(props));
  const [previewMode, setPreviewMode] = useState<"combined" | "claim_only">("combined");
  const [leftTab, setLeftTab] = useState<"edit" | "canvas" | "package">("edit");
  const [includePrimary, setIncludePrimary] = useState(true);
  const [includeClaim, setIncludeClaim] = useState(true);
  const [extraReportPages, setExtraReportPages] = useState<
    Array<{ id: string; title: string; bodyText: string; enabled: boolean }>
  >([]);
  const [packageOrder, setPackageOrder] = useState<string[]>(["primary", "claim"]);
  const [claimThemeOverride, setClaimThemeOverride] = useState<PrintThemeConfig | null>(null);
  const [exporting, setExporting] = useState(false);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const savedScrollYRef = useRef(0);
  const scrollTargetRef = useRef<string | null>(null);

  const baseClaimTheme = useMemo(
    () => resolveRuntimePrintTheme({ templateId: "letterhead_report", docType: "letter" }).theme,
    [open]
  );
  const activeClaimTheme = claimThemeOverride || baseClaimTheme;

  useEffect(() => {
    if (open) {
      setClaim(makeInitialClaim(props));
      setPreviewMode("combined");
      setLeftTab("edit");
      setIncludePrimary(true);
      setIncludeClaim(true);
      setExtraReportPages([]);
      setPackageOrder(["primary", "claim"]);
      setClaimThemeOverride(null);
      savedScrollYRef.current = 0;
      scrollTargetRef.current = null;
    }
  }, [open, props.docCode, props.docKind, props.amountSar]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const buildCombinedPackageHtml = () => {
    const claimHtml = buildFinancialClaimDocumentHtml(claim, office);
    const themedClaimHtml = claimThemeOverride
      ? applyPrintThemeToHtml(claimHtml, claimThemeOverride, {
          templateId: "letterhead_report",
          docType: "letter",
          isNoBreakdown: claim.isNoBreakdown,
        })
      : claimHtml;

    const activeExtras = extraReportPages.filter((p) => p.enabled);
    if (
      activeExtras.length === 0 &&
      includePrimary &&
      includeClaim &&
      packageOrder[0] === "primary" &&
      packageOrder[1] === "claim" &&
      !claimThemeOverride
    ) {
      return combineDocumentWithFinancialClaimHtml(primaryDocHtml, claim, office);
    }

    const byId = new Map<string, UnifiedPdfPageItem>();
    if (includePrimary) {
      byId.set("primary", {
        id: "primary",
        kind: "primary",
        title: `${claim.docKind === "invoice" ? "فاتورة" : "عرض سعر"} — ${claim.docCode}`,
        html: primaryDocHtml,
        enabled: true,
        templateId: claim.docKind === "invoice" ? "invoice" : "quote",
        docType: claim.docKind,
        isNoBreakdown: claim.isNoBreakdown,
      });
    }
    if (includeClaim) {
      byId.set("claim", {
        id: "claim",
        kind: "claim",
        title: `المطالبة المالية — ${claim.claimRef}`,
        html: themedClaimHtml,
        enabled: true,
        templateId: "letterhead_report",
        docType: "letter",
        isNoBreakdown: claim.isNoBreakdown,
      });
    }
    for (const rpt of activeExtras) {
      byId.set(rpt.id, {
        id: rpt.id,
        kind: "report",
        title: rpt.title,
        html: buildAttachedReportPageHtml({
          title: rpt.title,
          bodyText: rpt.bodyText,
          referenceCode: claim.claimRef,
          officeNameAr: office?.nameAr,
          accentColor: activeClaimTheme.colors.accent,
        }),
        enabled: true,
        templateId: "letterhead_report",
        docType: "letter",
      });
    }

    const ordered: UnifiedPdfPageItem[] = [];
    for (const id of packageOrder) {
      const it = byId.get(id);
      if (it) ordered.push(it);
      byId.delete(id);
    }
    for (const leftover of byId.values()) ordered.push(leftover);
    if (ordered.length === 0) return themedClaimHtml;

    return buildUnifiedMultiPagePdfHtml(ordered, {
      documentTitle: `${claim.docCode} — حزمة المستندات الموحدة`,
    });
  };

  const previewHtml = useMemo(() => {
    const raw =
      previewMode === "combined"
        ? buildCombinedPackageHtml()
        : (() => {
            const c = buildFinancialClaimDocumentHtml(claim, office);
            return claimThemeOverride
              ? applyPrintThemeToHtml(c, claimThemeOverride, {
                  templateId: "letterhead_report",
                  docType: "letter",
                  isNoBreakdown: claim.isNoBreakdown,
                })
              : c;
          })();
    return sanitizePrintPreviewHtml(raw);
  }, [
    previewMode,
    primaryDocHtml,
    claim,
    office,
    includePrimary,
    includeClaim,
    extraReportPages,
    packageOrder,
    claimThemeOverride,
    activeClaimTheme.colors.accent,
  ]);

  const updateClaim = (
    updater: (prev: FinancialClaimData) => FinancialClaimData,
    scrollTarget?: string
  ) => {
    try {
      const win = iframeRef.current?.contentWindow;
      if (win) savedScrollYRef.current = win.scrollY;
    } catch {
      // ignore cross-origin restrictions
    }
    if (scrollTarget) scrollTargetRef.current = scrollTarget;
    setClaim((prev) => updater(prev));
  };

  const handleIframeLoad = () => {
    const win = iframeRef.current?.contentWindow;
    const doc = iframeRef.current?.contentDocument;
    if (!win || !doc) return;
    try {
      win.scrollTo({ top: savedScrollYRef.current, behavior: "auto" });
      const target = scrollTargetRef.current;
      if (target) {
        scrollTargetRef.current = null;
        const el =
          doc.querySelector(`[data-financial-claim-page='true'] [data-scroll-target='${target}']`) ||
          doc.querySelector(`[data-scroll-target='${target}']`);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      }
    } catch {
      // ignore
    }
  };

  const handleAmountChange = (val: string) => {
    const num = Number(val);
    const safe = Number.isFinite(num) && num >= 0 ? num : 0;
    updateClaim(
      (prev) => ({
        ...prev,
        amountSar: safe,
        tafqeetText: formatSarArabicTafqeet(safe),
      }),
      "vat"
    );
  };

  const handleAddParagraph = () => {
    const next: FinancialClaimParagraph = {
      id: `p-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text: "يُرجى ذكر رقم المرجع أعلاه في خانة الغرض من التحويل البنكي.",
    };
    updateClaim((prev) => ({ ...prev, extraParagraphs: [...prev.extraParagraphs, next] }), "body");
  };

  const handleAddTable = () => {
    const next: FinancialClaimTable = {
      id: `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: "تفصيل الدفعات / المستحقات",
      headers: ["البيان", "تاريخ الاستحقاق", "المبلغ (ر.س)"],
      rows: [["الدفعة الأولى", claim.dueDate || claim.claimDate, claim.amountSar.toLocaleString("en-US")]],
    };
    updateClaim((prev) => ({ ...prev, extraTables: [...prev.extraTables, next] }), "tables");
  };

  const handleExport = async (mode: "combined" | "claim_only", action: "pdf" | "print") => {
    setExporting(true);
    try {
      const raw =
        mode === "combined"
          ? buildCombinedPackageHtml()
          : (() => {
              const c = buildFinancialClaimDocumentHtml(claim, office);
              return claimThemeOverride
                ? applyPrintThemeToHtml(c, claimThemeOverride, {
                    templateId: "letterhead_report",
                    docType: "letter",
                    isNoBreakdown: claim.isNoBreakdown,
                  })
                : c;
            })();
      const safe = sanitizePrintPreviewHtml(raw);
      const fileBase =
        mode === "combined" ? `${claim.docCode}-unified-package.pdf` : `claim-${claim.docCode}.pdf`;

      if (action === "print" && mode === previewMode) {
        const res = triggerIframePrint(iframeRef.current);
        if (res === "printed") return;
      }

      await downloadPdfFromPrintHtml(safe, fileBase);
      onToast?.(
        "success",
        mode === "combined"
          ? "تم تجهيز وتنزيل حزمة PDF الموحدة (المستند + المطالبة المالية)."
          : "تم تجهيز وتنزيل ملف PDF للمطالبة المالية بنجاح."
      );
    } catch {
      onToast?.("error", "تعذر تصدير ملف PDF — يرجى المحاولة مرة أخرى.");
    } finally {
      setExporting(false);
    }
  };

  if (!open) return null;

  return (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="المطالبة المالية"
      className="fixed inset-0 z-[80] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-[1380px] h-[94vh] flex flex-col overflow-hidden">
        {/* Header with standardized top-end (top-left in RTL / top-right in LTR) close slot */}
        <div className="relative px-4 sm:px-5 py-3 border-b border-slate-200 bg-gradient-to-l from-[#F0F8F8] to-white flex flex-wrap items-center justify-between gap-2 pe-12 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-extrabold text-[#17243A] flex items-center gap-2">
              <FilePlus2 className="w-4 h-4 text-[#0F766E] shrink-0" />
              <span>ورقة المطالبة المالية — {claim.docCode}</span>
              {claim.isNoBreakdown && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                  بدون تفصيل ضريبة
                </span>
              )}
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              صفحة رسمية قابلة للتعديل والتفقيط التلقائي وتُصدّر كحزمة PDF موحّدة (صفحة 1: {claim.docKind === "invoice" ? "الفاتورة" : "عرض السعر"} + صفحة 2: المطالبة المالية).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExport("claim_only", "pdf")}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-[#17243A] cursor-pointer disabled:opacity-50"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>PDF المطالبة فقط</span>
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExport("combined", "pdf")}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
              <span>تصدير موحّد (صفحتان PDF)</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="absolute top-3 end-3 p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body: Editable Form + Live A4 Preview */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 overflow-hidden">
          {/* Controls Column */}
          <div className="lg:col-span-5 border-e border-slate-200 overflow-y-auto p-4 space-y-3 text-xs bg-slate-50/40">
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-200/70 p-1 text-[11px] font-bold sticky top-0 z-10 backdrop-blur-xs">
              {(
                [
                  ["edit", "بيانات المطالبة"],
                  ["canvas", "التخطيط الحر (A4)"],
                  ["package", `الحزمة (${(includePrimary ? 1 : 0) + (includeClaim ? 1 : 0) + extraReportPages.filter((p) => p.enabled).length})`],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setLeftTab(k)}
                  className={`py-1.5 rounded-lg cursor-pointer transition-colors ${
                    leftTab === k ? "bg-white text-[#0F766E] shadow-2xs" : "text-slate-600 hover:text-[#17243A]"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            {leftTab === "canvas" && (
              <section className="bg-white border border-slate-200 rounded-xl p-3">
                <ManualLayoutCanvas
                  theme={activeClaimTheme}
                  compact
                  hiddenSlots={["summary"]}
                  slotLabelOverrides={{
                    totals: "صندوق المبلغ والتفقيط",
                  }}
                  onChange={(updater, target) => {
                    try {
                      const win = iframeRef.current?.contentWindow;
                      if (win) savedScrollYRef.current = win.scrollY;
                    } catch {
                      // ignore
                    }
                    if (target) scrollTargetRef.current = target;
                    setClaimThemeOverride((prev) => updater(prev || baseClaimTheme));
                  }}
                />
              </section>
            )}

            {leftTab === "package" && (
              <section className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-3">
                <div className="font-bold text-[#17243A]">
                  حزمة PDF الموحّدة (ملف واحد · كل مستند في صفحة مستقلة)
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  اختر الصفحات المطلوبة وأعد ترتيبها لتصدير ملف PDF واحد متكامل للعميل دون صفحات فارغة أو تداخل.
                </p>
                <div className="space-y-2">
                  {packageOrder.map((pid, idx) => {
                    if (pid === "primary") {
                      return (
                        <div key="primary" className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2 font-bold text-[#17243A] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={includePrimary}
                              onChange={(e) => setIncludePrimary(e.target.checked)}
                              className="accent-[#0F766E]"
                            />
                            <span>{idx + 1}. {claim.docKind === "invoice" ? "الفاتورة" : "عرض السعر"} ({claim.docCode})</span>
                          </label>
                          <div className="flex items-center gap-1">
                            <button type="button" disabled={idx === 0} onClick={() => setPackageOrder((c) => { const a = [...c]; [a[idx - 1], a[idx]] = [a[idx], a[idx - 1]]; return a; })} className="px-1.5 py-0.5 rounded border border-slate-200 bg-white text-[10px] disabled:opacity-40 cursor-pointer">↑</button>
                            <button type="button" disabled={idx === packageOrder.length - 1} onClick={() => setPackageOrder((c) => { const a = [...c]; [a[idx + 1], a[idx]] = [a[idx], a[idx + 1]]; return a; })} className="px-1.5 py-0.5 rounded border border-slate-200 bg-white text-[10px] disabled:opacity-40 cursor-pointer">↓</button>
                          </div>
                        </div>
                      );
                    }
                    if (pid === "claim") {
                      return (
                        <div key="claim" className="rounded-lg border border-[#0F766E]/30 bg-[#F0F8F8] px-2.5 py-2 flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2 font-bold text-[#0F766E] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={includeClaim}
                              onChange={(e) => setIncludeClaim(e.target.checked)}
                              className="accent-[#0F766E]"
                            />
                            <span>{idx + 1}. ورقة المطالبة المالية ({claim.claimRef})</span>
                          </label>
                          <div className="flex items-center gap-1">
                            <button type="button" disabled={idx === 0} onClick={() => setPackageOrder((c) => { const a = [...c]; [a[idx - 1], a[idx]] = [a[idx], a[idx - 1]]; return a; })} className="px-1.5 py-0.5 rounded border border-slate-200 bg-white text-[10px] disabled:opacity-40 cursor-pointer">↑</button>
                            <button type="button" disabled={idx === packageOrder.length - 1} onClick={() => setPackageOrder((c) => { const a = [...c]; [a[idx + 1], a[idx]] = [a[idx], a[idx + 1]]; return a; })} className="px-1.5 py-0.5 rounded border border-slate-200 bg-white text-[10px] disabled:opacity-40 cursor-pointer">↓</button>
                          </div>
                        </div>
                      );
                    }
                    const rpt = extraReportPages.find((x) => x.id === pid);
                    if (!rpt) return null;
                    return (
                      <div key={rpt.id} className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2 font-bold text-[#17243A] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={rpt.enabled}
                              onChange={(e) =>
                                setExtraReportPages((prev) =>
                                  prev.map((x) => (x.id === rpt.id ? { ...x, enabled: e.target.checked } : x))
                                )
                              }
                              className="accent-[#0F766E]"
                            />
                            <span>{idx + 1}. تقرير مرفق</span>
                          </label>
                          <div className="flex items-center gap-1">
                            <button type="button" disabled={idx === 0} onClick={() => setPackageOrder((c) => { const a = [...c]; [a[idx - 1], a[idx]] = [a[idx], a[idx - 1]]; return a; })} className="px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 text-[10px] disabled:opacity-40 cursor-pointer">↑</button>
                            <button type="button" disabled={idx === packageOrder.length - 1} onClick={() => setPackageOrder((c) => { const a = [...c]; [a[idx + 1], a[idx]] = [a[idx], a[idx + 1]]; return a; })} className="px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 text-[10px] disabled:opacity-40 cursor-pointer">↓</button>
                            <button
                              type="button"
                              onClick={() => {
                                setExtraReportPages((prev) => prev.filter((x) => x.id !== rpt.id));
                                setPackageOrder((prev) => prev.filter((x) => x !== rpt.id));
                              }}
                              className="px-1.5 py-0.5 rounded border border-rose-200 text-rose-600 text-[10px] cursor-pointer"
                            >
                              حذف
                            </button>
                          </div>
                        </div>
                        <input
                          value={rpt.title}
                          onChange={(e) =>
                            setExtraReportPages((prev) =>
                              prev.map((x) => (x.id === rpt.id ? { ...x, title: e.target.value } : x))
                            )
                          }
                          className="w-full rounded border border-slate-200 px-2 py-1 font-semibold"
                          placeholder="عنوان التقرير / المرفق"
                        />
                        <textarea
                          rows={3}
                          value={rpt.bodyText}
                          onChange={(e) =>
                            setExtraReportPages((prev) =>
                              prev.map((x) => (x.id === rpt.id ? { ...x, bodyText: e.target.value } : x))
                            )
                          }
                          className="w-full rounded border border-slate-200 px-2 py-1 leading-relaxed"
                          placeholder="نص التقرير المرفق..."
                        />
                      </div>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const id = `rpt-${Date.now()}`;
                    setExtraReportPages((prev) => [
                      ...prev,
                      {
                        id,
                        title: `تقرير متابعة مرفق (${prev.length + 1})`,
                        bodyText: "تفاصيل إضافية مرفقة للعميل ضمن ملف المطالبة الموحد.",
                        enabled: true,
                      },
                    ]);
                    setPackageOrder((prev) => [...prev, id]);
                  }}
                  className="w-full py-2 px-3 rounded-lg border border-dashed border-[#0F766E] bg-[#F0F8F8] text-[#0F766E] font-bold hover:bg-[#E1F3F3] cursor-pointer"
                >
                  + إرفاق صفحة تقرير / خطاب إضافي (صفحة 3+)
                </button>
              </section>
            )}

            {leftTab === "edit" && (
              <>
            {/* Core Meta */}
            <section className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5">
              <div className="font-bold text-[#17243A]">بيانات المطالبة الأساسية</div>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">رقم المطالبة</span>
                  <input
                    value={claim.claimRef}
                    dir="ltr"
                    onChange={(e) => updateClaim((p) => ({ ...p, claimRef: e.target.value }), "meta")}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">تاريخ المطالبة</span>
                  <input
                    type="date"
                    value={claim.claimDate}
                    onChange={(e) => updateClaim((p) => ({ ...p, claimDate: e.target.value }), "meta")}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">العميل / الجهة</span>
                  <input
                    value={claim.customerName}
                    onChange={(e) => updateClaim((p) => ({ ...p, customerName: e.target.value }), "meta")}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">تاريخ الاستحقاق</span>
                  <input
                    type="date"
                    value={claim.dueDate || ""}
                    onChange={(e) => updateClaim((p) => ({ ...p, dueDate: e.target.value }), "meta")}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono"
                  />
                </label>
                <label className="space-y-1 col-span-2">
                  <span className="text-[11px] font-semibold text-slate-600">المبلغ المستحق (ر.س)</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    dir="ltr"
                    value={claim.amountSar}
                    onChange={(e) => handleAmountChange(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono font-bold text-[#0F766E]"
                  />
                </label>
                <label className="space-y-1 col-span-2">
                  <span className="text-[11px] font-semibold text-slate-600">المبلغ كتابةً (التفقيط التلقائي — قابل للتعديل)</span>
                  <input
                    value={claim.tafqeetText}
                    onChange={(e) => updateClaim((p) => ({ ...p, tafqeetText: e.target.value }), "vat")}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-[#17243A]"
                  />
                </label>
                <label className="space-y-1 col-span-2">
                  <span className="text-[11px] font-semibold text-slate-600">عنوان العميل</span>
                  <input
                    value={claim.customerAddress || ""}
                    onChange={(e) => updateClaim((p) => ({ ...p, customerAddress: e.target.value }), "meta")}
                    placeholder="المدينة، الحي، الشارع..."
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                  />
                </label>
              </div>
            </section>

            {/* Formal Text & Extra Paragraphs / Tables */}
            <section className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[#17243A]">نص المطالبة والفقرات والجداول</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleAddParagraph}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-[#0F766E] cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> فقرة
                  </button>
                  <button
                    type="button"
                    onClick={handleAddTable}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-[#B8922E] cursor-pointer"
                  >
                    <Table2 className="w-3 h-3" /> جدول
                  </button>
                </div>
              </div>
              <label className="space-y-1 block">
                <span className="text-[11px] font-semibold text-slate-600">الموضوع</span>
                <input
                  value={claim.subject}
                  onChange={(e) => updateClaim((p) => ({ ...p, subject: e.target.value }), "body")}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                />
              </label>
              <label className="space-y-1 block">
                <span className="text-[11px] font-semibold text-slate-600">التحية</span>
                <input
                  value={claim.greeting}
                  onChange={(e) => updateClaim((p) => ({ ...p, greeting: e.target.value }), "body")}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                />
              </label>
              <label className="space-y-1 block">
                <span className="text-[11px] font-semibold text-slate-600">النص الرئيسي</span>
                <textarea
                  rows={4}
                  value={claim.bodyText}
                  onChange={(e) => updateClaim((p) => ({ ...p, bodyText: e.target.value }), "body")}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 leading-relaxed"
                />
              </label>

              {claim.extraParagraphs.map((para, idx) => (
                <div key={para.id} className="rounded-lg border border-slate-200 bg-slate-50 p-2 space-y-1">
                  <div className="flex items-center justify-between text-[10.5px] font-bold text-slate-600">
                    <span>فقرة إضافية #{idx + 1}</span>
                    <button
                      type="button"
                      onClick={() =>
                        updateClaim((p) => ({
                          ...p,
                          extraParagraphs: p.extraParagraphs.filter((x) => x.id !== para.id),
                        }))
                      }
                      className="text-rose-600 hover:underline cursor-pointer"
                    >
                      حذف
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={para.text}
                    onChange={(e) =>
                      updateClaim(
                        (p) => ({
                          ...p,
                          extraParagraphs: p.extraParagraphs.map((x) =>
                            x.id === para.id ? { ...x, text: e.target.value } : x
                          ),
                        }),
                        "body"
                      )
                    }
                    className="w-full rounded border border-slate-200 bg-white px-2 py-1"
                  />
                </div>
              ))}

              {claim.extraTables.map((tbl, tIdx) => (
                <div key={tbl.id} className="rounded-lg border border-slate-200 bg-slate-50 p-2 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <input
                      value={tbl.title}
                      onChange={(e) =>
                        updateClaim(
                          (p) => ({
                            ...p,
                            extraTables: p.extraTables.map((x) =>
                              x.id === tbl.id ? { ...x, title: e.target.value } : x
                            ),
                          }),
                          "tables"
                        )
                      }
                      className="flex-1 rounded border border-slate-200 bg-white px-2 py-1 font-bold text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateClaim((p) => ({
                          ...p,
                          extraTables: p.extraTables.map((x) =>
                            x.id === tbl.id
                              ? { ...x, rows: [...x.rows, new Array(x.headers.length).fill("")] }
                              : x
                          ),
                        }))
                      }
                      className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10.5px] font-semibold text-[#0F766E] cursor-pointer"
                    >
                      + صف
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateClaim((p) => ({
                          ...p,
                          extraTables: p.extraTables.filter((x) => x.id !== tbl.id),
                        }))
                      }
                      className="text-rose-600 p-1 cursor-pointer"
                      aria-label={`حذف جدول ${tIdx + 1}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-[11px] bg-white border border-slate-200">
                      <thead>
                        <tr>
                          {tbl.headers.map((h, ci) => (
                            <th key={ci} className="p-1 border border-slate-200 bg-slate-100">
                              <input
                                value={h}
                                onChange={(e) =>
                                  updateClaim(
                                    (p) => ({
                                      ...p,
                                      extraTables: p.extraTables.map((x) =>
                                        x.id === tbl.id
                                          ? {
                                              ...x,
                                              headers: x.headers.map((hdr, hi) =>
                                                hi === ci ? e.target.value : hdr
                                              ),
                                            }
                                          : x
                                      ),
                                    }),
                                    "tables"
                                  )
                                }
                                className="w-full bg-transparent font-bold text-center"
                              />
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {tbl.rows.map((r, ri) => (
                          <tr key={ri}>
                            {tbl.headers.map((_, ci) => (
                              <td key={ci} className="p-1 border border-slate-200">
                                <input
                                  value={r[ci] ?? ""}
                                  onChange={(e) =>
                                    updateClaim(
                                      (p) => ({
                                        ...p,
                                        extraTables: p.extraTables.map((x) =>
                                          x.id === tbl.id
                                            ? {
                                                ...x,
                                                rows: x.rows.map((row, rowI) =>
                                                  rowI === ri
                                                    ? row.map((cell, colI) =>
                                                        colI === ci ? e.target.value : cell
                                                      )
                                                    : row
                                                ),
                                              }
                                            : x
                                        ),
                                      }),
                                      "tables"
                                    )
                                  }
                                  className="w-full bg-transparent"
                                />
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </section>

            {/* Bank Details & CR */}
            <section className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5">
              <div className="font-bold text-[#17243A]">بيانات البنك والسجل الرسمي</div>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">اسم البنك</span>
                  <input
                    value={claim.bankName}
                    onChange={(e) => updateClaim((p) => ({ ...p, bankName: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">اسم صاحب الحساب</span>
                  <input
                    value={claim.accountHolder}
                    onChange={(e) => updateClaim((p) => ({ ...p, accountHolder: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">رقم الحساب</span>
                  <input
                    value={claim.accountNumber}
                    dir="ltr"
                    onChange={(e) => updateClaim((p) => ({ ...p, accountNumber: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">رقم الآيبان (IBAN)</span>
                  <input
                    value={claim.iban}
                    dir="ltr"
                    placeholder="SA00 0000 ..."
                    onChange={(e) => updateClaim((p) => ({ ...p, iban: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">السجل التجاري</span>
                  <input
                    value={claim.crNumber}
                    dir="ltr"
                    onChange={(e) => updateClaim((p) => ({ ...p, crNumber: e.target.value }), "header")}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">الرقم الموحد</span>
                  <input
                    value={claim.unifiedNumber}
                    dir="ltr"
                    onChange={(e) => updateClaim((p) => ({ ...p, unifiedNumber: e.target.value }), "header")}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono"
                  />
                </label>
                <label className="space-y-1 col-span-2">
                  <span className="text-[11px] font-semibold text-slate-600">العنوان في التذييل</span>
                  <input
                    value={claim.officeAddress}
                    onChange={(e) => updateClaim((p) => ({ ...p, officeAddress: e.target.value }), "footer")}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                  />
                </label>
              </div>
            </section>

            {/* Visibility Toggles */}
            <section className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2">
              <div className="font-bold text-[#17243A]">عناصر صفحة المطالبة</div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["showHeader", "إظهار الترويسة", "header"],
                    ["showDocTypeBadge", "شارة «مطالبة مالية رسمية»", "docTypeBadge"],
                    ["showBankBox", "بيانات الحساب البنكي", "body"],
                    ["showStamp", "الختم الرسمي", "stamp"],
                    ["showSignature", "التوقيع والاعتماد", "signatures"],
                    ["showFooter", "شريط التواصل السفلي", "footer"],
                  ] as const
                ).map(([key, label, target]) => (
                  <label key={key} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={claim[key]}
                      onChange={(e) => updateClaim((p) => ({ ...p, [key]: e.target.checked }), target)}
                      className="accent-[#0F766E]"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </section>
              </>
            )}
          </div>

          {/* Live A4 Preview Column */}
          <div className="lg:col-span-7 flex flex-col bg-slate-200/80 min-h-0">
            <div className="px-4 py-2 bg-slate-100 border-b border-slate-300 flex items-center justify-between gap-2 text-xs shrink-0">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    savedScrollYRef.current = 0;
                    setPreviewMode("combined");
                  }}
                  className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                    previewMode === "combined"
                      ? "bg-[#0F766E] text-white"
                      : "bg-white border border-slate-300 text-slate-700"
                  }`}
                >
                  المعاينة الموحدة (صفحتان)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    savedScrollYRef.current = 0;
                    setPreviewMode("claim_only");
                  }}
                  className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                    previewMode === "claim_only"
                      ? "bg-[#0F766E] text-white"
                      : "bg-white border border-slate-300 text-slate-700"
                  }`}
                >
                  المطالبة المالية فقط
                </button>
              </div>
              <button
                type="button"
                onClick={() => void handleExport(previewMode, "print")}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 font-semibold text-[#17243A] cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>طباعة المعاينة</span>
              </button>
            </div>
            <div className="flex-1 p-3 min-h-0">
              <iframe
                ref={iframeRef}
                title="معاينة المطالبة المالية"
                srcDoc={previewHtml}
                onLoad={handleIframeLoad}
                sandbox="allow-same-origin allow-modals"
                className="w-full h-full bg-white rounded-lg shadow border border-slate-300"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
