import React, { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Download, FileDown, Loader2, Printer, Stamp, X } from "lucide-react";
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

export function PrintPreviewModal({
  open,
  title,
  html,
  fileName,
  onClose,
}: {
  open: boolean;
  title: string;
  html: string;
  fileName: string;
  autoPrint?: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const hasCustomStamp = useMemo(() => detectCustomStampInPrintHtml(html), [html]);
  const hasStampBlock = useMemo(() => html.includes("wasit-stamp-block"), [html]);
  const [stampMode, setStampMode] = useState<StampPrintMode>(hasCustomStamp ? "CUSTOM" : "DEFAULT");

  useEffect(() => {
    if (open) {
      setStampMode(hasCustomStamp ? "CUSTOM" : "DEFAULT");
    }
  }, [open, hasCustomStamp]);

  const effectiveHtml = useMemo(
    () => (hasStampBlock ? applyStampModeToPrintHtml(html, stampMode) : html),
    [html, hasStampBlock, stampMode]
  );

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
      <div className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-5xl h-[92vh] flex flex-col overflow-hidden">
        <div className="no-print px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50">
          <div>
            <h3 className="text-sm font-bold text-[#17243A]">{title}</h3>
            <p className="text-[11px] text-slate-500">
              {t(
                "معاينة رسمية بمقاس A4 — اضغط «طباعة / حفظ كـ PDF» لتنزيل ملف PDF جاهز للطباعة أو «طباعة مباشرة».",
                "Official A4 preview — click Save as PDF for an instant print-ready PDF, or Print Now."
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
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

        <div className="flex-1 bg-slate-200/80 p-3 sm:p-5 overflow-hidden">
          <iframe
            ref={iframeRef}
            title={title}
            srcDoc={sanitizedHtml}
            sandbox="allow-same-origin allow-modals"
            className="w-full h-full bg-white rounded-lg shadow-md border border-slate-300"
          />
        </div>
      </div>
    </div>
  );
}
