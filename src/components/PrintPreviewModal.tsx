import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  FileDown,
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
  onClose: () => void;
}) {
  const { t } = useI18n();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [customizerOpen, setCustomizerOpen] = useState(false);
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
    }
  }, [open, hasCustomStamp]);

  const activeTheme = overrideDraft || baseResolved.theme;

  const effectiveHtml = useMemo(() => {
    const withStamp = hasStampBlock ? applyStampModeToPrintHtml(html, stampMode) : html;
    if (!overrideDraft) return withStamp;
    return applyPrintThemeToHtml(withStamp, overrideDraft, {
      templateId: detectedTemplateId,
      docType: detectedDocType,
      isNoBreakdown: detectedNoBreakdown,
    });
  }, [
    html,
    hasStampBlock,
    stampMode,
    overrideDraft,
    detectedTemplateId,
    detectedDocType,
    detectedNoBreakdown,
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

  const patchOverride = (updater: (cur: PrintThemeConfig) => PrintThemeConfig) => {
    setOverrideDraft((prev) => updater(prev || baseResolved.theme));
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
        <div className="no-print px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50">
          <div>
            <h3 className="text-sm font-bold text-[#17243A]">{title}</h3>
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
                {hasCustomStamp && (
                  <button
                    type="button"
                    onClick={() => setStampMode("CUSTOM")}
                    className={`px-2 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      stampMode === "CUSTOM"
                        ? "bg-teal-700 text-white shadow-sm"
                        : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {t("ختم المكتب المرفوع", "Custom Stamp")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setStampMode("DEFAULT")}
                  className={`px-2 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    stampMode === "DEFAULT"
                      ? "bg-teal-700 text-white shadow-sm"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {t("الختم الافتراضي للنظام", "Default Stamp")}
                </button>
                <button
                  type="button"
                  onClick={() => setStampMode("NONE")}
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
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 cursor-pointer"
              aria-label={t("إغلاق", "Close")}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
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
              sandbox="allow-same-origin allow-modals"
              className="w-full h-full bg-white rounded-lg shadow-md border border-slate-300"
            />
          </div>

          {customizerOpen && (
            <aside
              dir="rtl"
              className="no-print w-72 sm:w-80 shrink-0 border-s border-slate-200 bg-white overflow-y-auto p-4 space-y-4 text-xs"
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div>
                  <h4 className="font-bold text-[#17243A]">تخصيص سريع لهذه الطباعة</h4>
                  <p className="text-[10.5px] text-slate-500 mt-0.5">
                    يُطبّق على هذه النسخة فقط دون تعديل بقية القوالب.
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
                <label className="font-bold text-slate-700 block">موضع الترويسة</label>
                <select
                  value={activeTheme.visibility.headerMode}
                  onChange={(e) => {
                    const headerMode = e.target.value as PrintHeaderMode;
                    patchOverride((cur) => ({
                      ...cur,
                      layoutMode: headerMode === "original" ? "original" : "themed",
                      visibility: { ...cur.visibility, headerMode },
                      sideHeader:
                        headerMode === "side-left" || headerMode === "side-right"
                          ? {
                              ...cur.sideHeader,
                              enabled: true,
                              side: headerMode === "side-left" ? "left" : "right",
                            }
                          : { ...cur.sideHeader, enabled: false },
                    }));
                  }}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white text-[#17243A]"
                >
                  <option value="original">أصلي (افتراضي)</option>
                  <option value="banner">بانر علوي ملوّن</option>
                  <option value="compact">مضغوط علوي</option>
                  <option value="side-right">جانبي يمين (اختياري)</option>
                  <option value="side-left">جانبي يسار (اختياري)</option>
                  <option value="hidden">مخفي</option>
                </select>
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
                    ["showMetaBar", "شريط البيانات المرجعية"],
                    ["showBodySummary", "الملخص / بطاقات المؤشرات"],
                    ["showTables", "الجداول"],
                    ["showQrCode", "رمز التحقق QR"],
                    ["showStamp", "الختم الرسمي"],
                    ["showSignatures", "التوقيعات"],
                    ["showContactBar", "شريط التواصل السفلي"],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-slate-700">{label}</span>
                    <input
                      type="checkbox"
                      checked={activeTheme.visibility[key]}
                      onChange={(e) =>
                        patchOverride((cur) => ({
                          ...cur,
                          visibility: { ...cur.visibility, [key]: e.target.checked },
                        }))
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
                        patchOverride((cur) => ({
                          ...cur,
                          visibility: { ...cur.visibility, showVatBreakdown: e.target.checked },
                        }))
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
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}
