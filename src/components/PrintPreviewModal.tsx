import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  FileDown,
  FilePlus2,
  Loader2,
  Printer,
  RotateCcw,
  SlidersHorizontal,
  Stamp,
  X,
} from "lucide-react";
import { useI18n } from "../i18n.tsx";
import { BTN_SECONDARY, BTN_TEAL } from "./ui.tsx";
import {
  applyStampModeToPrintHtml,
  detectCustomStampInPrintHtml,
  downloadPdfFromPrintHtml,
  downloadPrintableHtml,
  sanitizePrintPreviewHtml,
  triggerIframePrint,
} from "../lib/printDocument.ts";
import type { StampPrintMode } from "../lib/defaultOfficeStamp.ts";
import {
  PRINT_THEME_PRESETS,
  restoreOriginalLayout,
  type PrintDocumentType,
  type PrintHeaderMode,
  type PrintTemplateId,
  type PrintThemeConfig,
} from "../shared/printTheme.ts";
import {
  applyPrintThemeToHtml,
  resolveRuntimePrintTheme,
  subscribePrintThemeConfig,
} from "../lib/printThemeRuntime.ts";
import { ManualLayoutCanvas } from "./print/ManualLayoutCanvas.tsx";
import {
  buildAttachedReportPageHtml,
  buildUnifiedMultiPagePdfHtml,
  type UnifiedPdfPageItem,
} from "../lib/unifiedPdfPackage.ts";

function detectHtmlAttr(html: string, attr: string): string | undefined {
  const re = new RegExp(`${attr}\\s*=\\s*["']([^"']+)["']`, "i");
  return html.match(re)?.[1];
}

export function PrintPreviewModal({
  open,
  title,
  html,
  fileName,
  templateId,
  docType,
  isNoBreakdown,
  onOpenFinancialClaim,
  onClose,
}: {
  open: boolean;
  title: string;
  html: string;
  fileName: string;
  autoPrint?: boolean;
  templateId?: PrintTemplateId;
  docType?: PrintDocumentType;
  isNoBreakdown?: boolean;
  onOpenFinancialClaim?: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const savedScrollYRef = useRef(0);
  const scrollTargetRef = useRef<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [customizerTab, setCustomizerTab] = useState<"settings" | "canvas" | "package">("settings");
  const [attachedPages, setAttachedPages] = useState<
    Array<{ id: string; title: string; bodyText: string; enabled: boolean }>
  >([]);
  const [pageOrder, setPageOrder] = useState<string[]>(["primary"]);
  const [configTick, setConfigTick] = useState(0);

  const detectedTemplateId = useMemo(
    () => templateId || (detectHtmlAttr(html, "data-template-id") as PrintTemplateId | undefined),
    [templateId, html]
  );
  const detectedDocType = useMemo(
    () => docType || (detectHtmlAttr(html, "data-doc-type") as PrintDocumentType | undefined),
    [docType, html]
  );
  const detectedNoBreakdown = useMemo(
    () =>
      isNoBreakdown ??
      (detectHtmlAttr(html, "data-no-breakdown") === "1" ||
        /بدون تفصيل ضريبة|NO_BREAKDOWN/.test(html)),
    [isNoBreakdown, html]
  );

  useEffect(() => {
    return subscribePrintThemeConfig(() => setConfigTick((n) => n + 1));
  }, []);

  const baseResolved = useMemo(
    () =>
      resolveRuntimePrintTheme({
        templateId: detectedTemplateId,
        docType: detectedDocType,
      }),
    [detectedTemplateId, detectedDocType, configTick]
  );

  const [overrideDraft, setOverrideDraft] = useState<PrintThemeConfig | null>(null);

  const hasCustomStamp = useMemo(() => detectCustomStampInPrintHtml(html), [html]);
  const hasStampBlock = useMemo(() => html.includes("wasit-stamp-block"), [html]);
  const [stampMode, setStampMode] = useState<StampPrintMode>(hasCustomStamp ? "CUSTOM" : "DEFAULT");

  useEffect(() => {
    if (open) {
      setStampMode(hasCustomStamp ? "CUSTOM" : "DEFAULT");
      setOverrideDraft(null);
      setCustomizerOpen(false);
      setCustomizerTab("settings");
      setAttachedPages([]);
      setPageOrder(["primary"]);
      savedScrollYRef.current = 0;
      scrollTargetRef.current = null;
    }
  }, [open, hasCustomStamp]);

  const activeTheme = overrideDraft || baseResolved.theme;

  const effectiveHtml = useMemo(() => {
    const withStamp = hasStampBlock ? applyStampModeToPrintHtml(html, stampMode) : html;
    const themedPrimary = overrideDraft
      ? applyPrintThemeToHtml(withStamp, overrideDraft, {
          templateId: detectedTemplateId,
          docType: detectedDocType,
          isNoBreakdown: detectedNoBreakdown,
        })
      : withStamp;

    const activeAttached = attachedPages.filter((p) => p.enabled);
    if (activeAttached.length === 0) return themedPrimary;

    const byId = new Map<string, UnifiedPdfPageItem>();
    byId.set("primary", {
      id: "primary",
      kind: "primary",
      title,
      html: themedPrimary,
      enabled: true,
      templateId: detectedTemplateId,
      docType: detectedDocType,
      isNoBreakdown: detectedNoBreakdown,
      theme: null,
    });
    for (const p of activeAttached) {
      byId.set(p.id, {
        id: p.id,
        kind: "report",
        title: p.title,
        html: buildAttachedReportPageHtml({
          title: p.title,
          bodyText: p.bodyText,
          accentColor: activeTheme.colors.accent,
        }),
        enabled: true,
        templateId: "letterhead_report",
        docType: "letter",
        isNoBreakdown: false,
      });
    }
    const ordered: UnifiedPdfPageItem[] = [];
    for (const id of pageOrder) {
      const item = byId.get(id);
      if (item) ordered.push(item);
      byId.delete(id);
    }
    for (const leftover of byId.values()) ordered.push(leftover);
    return buildUnifiedMultiPagePdfHtml(ordered, { documentTitle: title });
  }, [
    html,
    hasStampBlock,
    stampMode,
    overrideDraft,
    detectedTemplateId,
    detectedDocType,
    detectedNoBreakdown,
    attachedPages,
    pageOrder,
    activeTheme.colors.accent,
    title,
  ]);

  const sanitizedHtml = useMemo(() => sanitizePrintPreviewHtml(effectiveHtml), [effectiveHtml]);

  useEffect(() => {
    if (!open) {
      setExportingPdf(false);
      setStatusNotice(null);
      return;
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const captureScrollPosition = (target?: string) => {
    try {
      const win = iframeRef.current?.contentWindow;
      if (win) savedScrollYRef.current = win.scrollY;
    } catch {
      // ignore sandbox errors
    }
    if (target) scrollTargetRef.current = target;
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
        const el = doc.querySelector(`[data-scroll-target="${target}"]`);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      }
    } catch {
      // ignore
    }
  };

  const patchOverride = (
    updater: (cur: PrintThemeConfig) => PrintThemeConfig,
    scrollTarget?: string
  ) => {
    captureScrollPosition(scrollTarget);
    setOverrideDraft((prev) => updater(prev || baseResolved.theme));
  };

  const handleStampModeChange = (mode: StampPrintMode) => {
    captureScrollPosition("stamp");
    setStampMode(mode);
  };

  const handleSavePdf = async (fallbackFromPrint = false) => {
    if (exportingPdf) return;
    setExportingPdf(true);
    setStatusNotice(null);
    try {
      await downloadPdfFromPrintHtml(sanitizedHtml, fileName);
      setStatusNotice(
        fallbackFromPrint
          ? t(
              "تم تجهيز وتنزيل ملف PDF الجاهز للطباعة مباشرة (المتصفح داخل وضع المعاينة يمنع نافذة الطباعة المباشرة — افتح ملف PDF واضغط Ctrl+P للطباعة).",
              "A print-ready A4 PDF has been downloaded automatically (embedded preview blocks native print dialogs — open the PDF and press Ctrl+P)."
            )
          : t(
              "تم حفظ وتنزيل ملف PDF الرسمي بمقاس A4 بنجاح — يمكنك فتحه وطباعته أو مشاركته مباشرة.",
              "Official A4 PDF generated and downloaded successfully — ready to print or share."
            )
      );
    } catch {
      await downloadPrintableHtml(sanitizedHtml, fileName);
      setStatusNotice(
        t(
          "تم تحميل نسخة الطباعة القابلة للفتح في المتصفح — افتح الملف واضغط طباعة (Ctrl+P).",
          "Downloaded a standalone printable document — open it in your browser and press Ctrl+P."
        )
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const handlePrintClick = () => {
    const result = triggerIframePrint(iframeRef.current);
    if (result === "blocked") {
      void handleSavePdf(true);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-6xl h-[92vh] flex flex-col overflow-hidden">
        <div className="no-print relative px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50 pe-12">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-[#17243A] truncate">{title}</h3>
            <p className="text-[11px] text-slate-500">
              {t(
                "معاينة رسمية بمقاس A4 — اضغط «طباعة / حفظ كـ PDF» لتنزيل ملف PDF جاهز أو «تخصيص سريع لهذه الطباعة» لتعديل هذه النسخة فقط.",
                "Official A4 preview — save as PDF, print, or apply a per-print quick override."
              )}
              {overrideDraft && (
                <span className="ms-2 inline-flex items-center px-1.5 py-0.5 rounded bg-teal-100 text-teal-800 font-semibold text-[10px]">
                  {t("تخصيص خاص بهذه الطباعة فقط", "Per-print override active")}
                </span>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenFinancialClaim && (
              <button
                type="button"
                onClick={onOpenFinancialClaim}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#167D83]/40 bg-[#F0F8F8] text-[#0F766E] hover:bg-[#E1F3F3] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>{t("المطالبة المالية", "Financial Claim")}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setCustomizerOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                customizerOpen || overrideDraft
                  ? "bg-[#F0F8F8] border-[#167D83] text-[#167D83]"
                  : "bg-white border-slate-200 text-[#17243A] hover:bg-slate-100"
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{t("تخصيص سريع لهذه الطباعة", "Quick Override")}</span>
            </button>

            {hasStampBlock && (
              <div
                role="group"
                aria-label={t("إعدادات الختم أثناء الطباعة", "Print Stamp Options")}
                className="inline-flex items-center gap-1 p-1 rounded-lg bg-white border border-slate-200/90 text-[11px]"
              >
                <Stamp className="w-3.5 h-3.5 text-[#0F766E] mx-1 shrink-0" />
                {hasCustomStamp ? (
                  <button
                    type="button"
                    onClick={() => handleStampModeChange("CUSTOM")}
                    className={`px-2 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      stampMode === "CUSTOM"
                        ? "bg-teal-700 text-white shadow-sm"
                        : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {t("ختم المكتب المرفوع", "Custom Stamp")}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleStampModeChange("DEFAULT")}
                    className={`px-2 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      stampMode === "DEFAULT"
                        ? "bg-teal-700 text-white shadow-sm"
                        : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {t("ختم النظام", "System Stamp")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleStampModeChange("NONE")}
                  className={`px-2 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    stampMode === "NONE"
                      ? "bg-rose-600 text-white"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {t("بدون ختم", "No Stamp")}
                </button>
              </div>
            )}
            <button
              type="button"
              disabled={exportingPdf}
              onClick={handlePrintClick}
              className={BTN_TEAL}
            >
              {exportingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Printer className="w-4 h-4" />
              )}
              <span>
                {exportingPdf
                  ? t("جارٍ تجهيز الطباعة / PDF...", "Preparing Print / PDF...")
                  : t("طباعة / حفظ كـ PDF", "Print / Save as PDF")}
              </span>
            </button>
            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => void handleSavePdf(false)}
              className={BTN_SECONDARY}
            >
              <FileDown className="w-4 h-4" />
              <span>{t("تنزيل PDF مباشر", "Download PDF")}</span>
            </button>
            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => void downloadPrintableHtml(sanitizedHtml, fileName)}
              className={BTN_SECONDARY}
              title={t("تحميل نسخة HTML قابلة للطباعة", "Download printable HTML copy")}
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">{t("ملف طباعة", "HTML Copy")}</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3 end-3 p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 cursor-pointer shrink-0"
            aria-label={t("إغلاق", "Close")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {statusNotice && (
          <div className="px-4 py-2.5 bg-emerald-50 border-b border-emerald-200 text-emerald-900 text-xs font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{statusNotice}</span>
          </div>
        )}

        <div className="flex-1 flex min-h-0 overflow-hidden">
          <div className="flex-1 bg-slate-200/80 p-3 sm:p-5 overflow-hidden min-w-0">
            <iframe
              ref={iframeRef}
              title={title}
              srcDoc={sanitizedHtml}
              onLoad={handleIframeLoad}
              sandbox="allow-same-origin allow-modals"
              className="w-full h-full bg-white rounded-lg shadow-md border border-slate-300"
            />
          </div>

          {customizerOpen && (
            <aside
              dir="rtl"
              className="no-print w-80 sm:w-96 shrink-0 border-s border-slate-200 bg-white overflow-y-auto p-3.5 space-y-3 text-xs"
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div>
                  <h4 className="font-bold text-[#17243A]">تخصيص سريع لهذه الطباعة</h4>
                  <p className="text-[10.5px] text-slate-500 mt-0.5">
                    يُطبّق على هذه النسخة فقط (حر / انسيابي / حزمة متعددة الصفحات).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCustomizerOpen(false)}
                  className="p-1 rounded hover:bg-slate-100 text-slate-400 cursor-pointer"
                  aria-label="إغلاق اللوحة"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-0.5 text-[11px] font-bold">
                {(
                  [
                    ["settings", "الخيارات"],
                    ["canvas", "التخطيط الحر"],
                    ["package", `حزمة (${1 + attachedPages.filter((p) => p.enabled).length})`],
                  ] as const
                ).map(([tabKey, label]) => (
                  <button
                    key={tabKey}
                    type="button"
                    onClick={() => setCustomizerTab(tabKey)}
                    className={`py-1.5 rounded-md cursor-pointer transition-colors ${
                      customizerTab === tabKey
                        ? "bg-white text-[#167D83] shadow-2xs"
                        : "text-slate-600 hover:text-[#17243A]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {customizerTab === "canvas" && (
                <ManualLayoutCanvas
                  theme={activeTheme}
                  compact
                  onChange={(updater, target) => patchOverride(updater, target)}
                />
              )}

              {customizerTab === "package" && (
                <div className="space-y-3">
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    أضف صفحات مرفقة (تقارير / مذكرات تنفيذية) لتصديرها مع هذا المستند في <strong>ملف PDF واحد موحّد</strong> بحيث تبدأ كل صفحة بوضوح دون تداخل.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const newId = `att-${Date.now()}`;
                      setAttachedPages((prev) => [
                        ...prev,
                        {
                          id: newId,
                          title: `تقرير / مرفق تنفيذي (${prev.length + 1})`,
                          bodyText: "تفاصيل إضافية أو ملاحظات تنفيذية مرفقة ضمن حزمة المستندات الموحدة للعميل.",
                          enabled: true,
                        },
                      ]);
                      setPageOrder((prev) => [...prev, newId]);
                    }}
                    className="w-full py-2 px-3 rounded-lg border border-dashed border-[#167D83] bg-[#F0F8F8] text-[#0F766E] font-bold hover:bg-[#E1F3F3] cursor-pointer"
                  >
                    + إضافة صفحة تقرير / مرفق
                  </button>

                  <div className="space-y-2">
                    {pageOrder.map((pid, idx) => {
                      if (pid === "primary") {
                        return (
                          <div
                            key="primary"
                            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 flex items-center justify-between gap-2"
                          >
                            <span className="font-bold text-[#17243A] truncate">
                              {idx + 1}. المستند الرئيسي ({title})
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => {
                                  setPageOrder((cur) => {
                                    const arr = [...cur];
                                    [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
                                    return arr;
                                  });
                                }}
                                className="px-1.5 py-0.5 rounded border border-slate-200 bg-white text-[10px] disabled:opacity-40 cursor-pointer"
                              >
                                ↑
                              </button>
                              <button
                                type="button"
                                disabled={idx === pageOrder.length - 1}
                                onClick={() => {
                                  setPageOrder((cur) => {
                                    const arr = [...cur];
                                    [arr[idx + 1], arr[idx]] = [arr[idx], arr[idx + 1]];
                                    return arr;
                                  });
                                }}
                                className="px-1.5 py-0.5 rounded border border-slate-200 bg-white text-[10px] disabled:opacity-40 cursor-pointer"
                              >
                                ↓
                              </button>
                            </div>
                          </div>
                        );
                      }
                      const att = attachedPages.find((x) => x.id === pid);
                      if (!att) return null;
                      return (
                        <div key={att.id} className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <label className="flex items-center gap-1.5 font-bold text-[#17243A] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={att.enabled}
                                onChange={(e) =>
                                  setAttachedPages((prev) =>
                                    prev.map((x) => (x.id === att.id ? { ...x, enabled: e.target.checked } : x))
                                  )
                                }
                                className="accent-[#167D83]"
                              />
                              <span>صفحة {idx + 1}</span>
                            </label>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() =>
                                  setPageOrder((cur) => {
                                    const arr = [...cur];
                                    [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
                                    return arr;
                                  })
                                }
                                className="px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 text-[10px] disabled:opacity-40 cursor-pointer"
                              >
                                ↑
                              </button>
                              <button
                                type="button"
                                disabled={idx === pageOrder.length - 1}
                                onClick={() =>
                                  setPageOrder((cur) => {
                                    const arr = [...cur];
                                    [arr[idx + 1], arr[idx]] = [arr[idx], arr[idx + 1]];
                                    return arr;
                                  })
                                }
                                className="px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 text-[10px] disabled:opacity-40 cursor-pointer"
                              >
                                ↓
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setAttachedPages((prev) => prev.filter((x) => x.id !== att.id));
                                  setPageOrder((prev) => prev.filter((x) => x !== att.id));
                                }}
                                className="px-1.5 py-0.5 rounded border border-rose-200 text-rose-600 text-[10px] cursor-pointer"
                              >
                                حذف
                              </button>
                            </div>
                          </div>
                          <input
                            value={att.title}
                            onChange={(e) =>
                              setAttachedPages((prev) =>
                                prev.map((x) => (x.id === att.id ? { ...x, title: e.target.value } : x))
                              )
                            }
                            placeholder="عنوان الصفحة المرفقة"
                            className="w-full rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold"
                          />
                          <textarea
                            rows={3}
                            value={att.bodyText}
                            onChange={(e) =>
                              setAttachedPages((prev) =>
                                prev.map((x) => (x.id === att.id ? { ...x, bodyText: e.target.value } : x))
                              )
                            }
                            placeholder="محتوى التقرير المرفق..."
                            className="w-full rounded border border-slate-200 px-2 py-1 text-[11px] leading-relaxed"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {customizerTab === "settings" && (
                <>
              <button
                type="button"
                onClick={() =>
                  patchOverride((cur) => restoreOriginalLayout(cur, true))
                }
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-[#167D83]/40 bg-[#F0F8F8] text-[#167D83] font-bold hover:bg-[#E1F3F3] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>مطابقة القالب الأصلي</span>
              </button>

              <div className="space-y-1.5">
                <label className="font-bold text-slate-700 block">قالب لوني سريع</label>
                <select
                  value={activeTheme.presetId}
                  onChange={(e) => {
                    const preset = PRINT_THEME_PRESETS.find((p) => p.id === e.target.value);
                    if (!preset) return;
                    patchOverride((cur) => ({
                      ...cur,
                      presetId: preset.id,
                      colors: { ...preset.colors },
                    }));
                  }}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white text-[#17243A]"
                >
                  {PRINT_THEME_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.labelAr}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="font-bold text-slate-700 block">الترويسة وإخفاء الرأس (ComboBox)</label>
                <select
                  value={activeTheme.visibility.hideHeader ? "hidden" : activeTheme.visibility.headerMode}
                  onChange={(e) => {
                    const headerMode = e.target.value as PrintHeaderMode;
                    patchOverride(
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
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white text-[#17243A]"
                >
                  <option value="original">إظهار الترويسة الأصلية (افتراضي)</option>
                  <option value="banner">بانر علوي ملوّن</option>
                  <option value="compact">ترويسة علوية مضغوطة</option>
                  <option value="side-right">ترويسة جانبية يمين (اختياري)</option>
                  <option value="side-left">ترويسة جانبية يسار (اختياري)</option>
                  <option value="hidden">إخفاء الترويسة بالكامل (ورق مطبوع مسبقاً)</option>
                </select>
                <label className="flex items-center justify-between gap-2 cursor-pointer pt-1">
                  <span className="text-slate-700">إظهار شارة «خطاب / تقرير رسمي»</span>
                  <input
                    type="checkbox"
                    checked={activeTheme.visibility.showDocTypeBadge}
                    onChange={(e) =>
                      patchOverride(
                        (cur) => ({
                          ...cur,
                          visibility: { ...cur.visibility, showDocTypeBadge: e.target.checked },
                        }),
                        "docTypeBadge"
                      )
                    }
                    className="rounded border-slate-300 accent-[#167D83]"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span className="text-slate-700">إظهار سطر المرجع والتاريخ بالرأس</span>
                  <input
                    type="checkbox"
                    checked={activeTheme.visibility.showHeaderSubMeta}
                    onChange={(e) =>
                      patchOverride(
                        (cur) => ({
                          ...cur,
                          visibility: { ...cur.visibility, showHeaderSubMeta: e.target.checked },
                        }),
                        "header"
                      )
                    }
                    className="rounded border-slate-300 accent-[#167D83]"
                  />
                </label>
              </div>

              <div className="space-y-1.5">
                <label className="font-bold text-slate-700 block">كثافة الجداول</label>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      ["compact", "مضغوط"],
                      ["comfortable", "متوازن"],
                      ["spacious", "واسع"],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => patchOverride((cur) => ({ ...cur, density: val }))}
                      className={`py-1.5 rounded-lg border font-semibold cursor-pointer ${
                        activeTheme.density === val
                          ? "bg-[#167D83] text-white border-[#167D83]"
                          : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="font-bold text-slate-700">إظهار / إخفاء العناصر</div>
                {(
                  [
                    ["showMetaBar", "شريط البيانات المرجعية", "meta"],
                    ["showBodySummary", "الملخص / بطاقات المؤشرات", "summary"],
                    ["showTables", "الجداول", "tables"],
                    ["showQrCode", "رمز التحقق QR", "qr"],
                    ["showStamp", "الختم الرسمي", "stamp"],
                    ["showSignatures", "التوقيعات", "signatures"],
                    ["showContactBar", "شريط التواصل السفلي", "footer"],
                  ] as const
                ).map(([key, label, target]) => (
                  <label key={key} className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-slate-700">{label}</span>
                    <input
                      type="checkbox"
                      checked={activeTheme.visibility[key]}
                      onChange={(e) =>
                        patchOverride(
                          (cur) => ({
                            ...cur,
                            visibility: { ...cur.visibility, [key]: e.target.checked },
                          }),
                          target
                        )
                      }
                      className="rounded border-slate-300 accent-[#167D83]"
                    />
                  </label>
                ))}
                {!detectedNoBreakdown && (
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-slate-700">تفصيل الضريبة (VAT)</span>
                    <input
                      type="checkbox"
                      checked={activeTheme.visibility.showVatBreakdown}
                      onChange={(e) =>
                        patchOverride(
                          (cur) => ({
                            ...cur,
                            visibility: { ...cur.visibility, showVatBreakdown: e.target.checked },
                          }),
                          "vat"
                        )
                      }
                      className="rounded border-slate-300 accent-[#167D83]"
                    />
                  </label>
                )}
                {detectedNoBreakdown && (
                  <div className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[10.5px] text-amber-800">
                    هذا المستند بنمط بدون تفصيل ضريبة (NO_BREAKDOWN) — يبقى تفصيل الضريبة مخفياً تلقائياً.
                  </div>
                )}
              </div>

              {overrideDraft && (
                <button
                  type="button"
                  onClick={() => setOverrideDraft(null)}
                  className="w-full py-1.5 px-3 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 font-semibold cursor-pointer"
                >
                  إلغاء التخصيص والعودة لإعدادات المكتب
                </button>
              )}
                </>
              )}
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}
