import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  FileDown,
  Loader2,
  Lock,
  Printer,
  ShieldCheck,
  SlidersHorizontal,
  Stamp,
  X,
} from "lucide-react";
import { BTN_SECONDARY, BTN_TEAL } from "../ui";
import {
  buildCandidateProfilePrintHtml,
  downloadPdfFromPrintHtml,
  downloadPrintableHtml,
  sanitizePrintPreviewHtml,
  triggerIframePrint,
} from "../../lib/printDocument";
import {
  applyPrintThemeToHtml,
  resolveRuntimePrintTheme,
  subscribePrintThemeConfig,
} from "../../lib/printThemeRuntime";
import type { PrintHeaderMode, PrintThemeConfig } from "../../shared/printTheme";
import { ManualLayoutCanvas } from "../print/ManualLayoutCanvas";
import type {
  CandidatesRbacFlags,
  EnrichedCandidate,
  OfficeBrandingSummary,
} from "../../lib/candidatesSmartFilter";

interface CandidatePrintModalProps {
  open: boolean;
  candidate: EnrichedCandidate | null;
  revealedPassport?: string;
  office: OfficeBrandingSummary | null;
  rbac: CandidatesRbacFlags;
  lang: "ar" | "en";
  portfolioCount?: number;
  onClose: () => void;
}

export function CandidatePrintModal({
  open,
  candidate,
  revealedPassport,
  office,
  rbac,
  lang,
  portfolioCount = 0,
  onClose,
}: CandidatePrintModalProps) {
  const t = (ar: string, en: string) => (lang === "ar" ? ar : en);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const savedScrollYRef = useRef(0);
  const scrollTargetRef = useRef<string | null>(null);
  const [mode, setMode] = useState<"CLIENT_SAFE" | "INTERNAL_FULL">("CLIENT_SAFE");
  const [showStamp, setShowStamp] = useState(true);
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [configTick, setConfigTick] = useState(0);
  const [overrideDraft, setOverrideDraft] = useState<PrintThemeConfig | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  useEffect(() => subscribePrintThemeConfig(() => setConfigTick((n) => n + 1)), []);

  const baseResolved = useMemo(
    () => resolveRuntimePrintTheme({ templateId: "candidate_profile", docType: "cv" }),
    [configTick]
  );
  const activeTheme = overrideDraft || baseResolved.theme;

  useEffect(() => {
    if (!open) {
      setExportingPdf(false);
      setStatusNotice(null);
      setCustomizerOpen(false);
      setOverrideDraft(null);
      savedScrollYRef.current = 0;
      scrollTargetRef.current = null;
      return;
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  const captureScroll = (target?: string) => {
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
        doc.querySelector(`[data-scroll-target="${target}"]`)?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        });
      }
    } catch {
      // ignore
    }
  };

  const patchOverride = (
    updater: (cur: PrintThemeConfig) => PrintThemeConfig,
    target?: string
  ) => {
    captureScroll(target);
    setOverrideDraft((prev) => updater(prev || baseResolved.theme));
  };

  const html = useMemo(() => {
    if (!candidate) return "";
    const maskSalary = rbac.hideFinancialAmounts || Boolean(candidate.salaryMasked);
    const maskSource = rbac.hideSponsorDetails || Boolean(candidate.sourceMasked);
    const raw = buildCandidateProfilePrintHtml({
      candidate: {
        code: candidate.code,
        fullName: candidate.fullName,
        nationality: candidate.nationality,
        profession: candidate.profession,
        age: candidate.age,
        religion: candidate.religion,
        experienceYears: candidate.experienceYears,
        gccExperience: candidate.gccExperience,
        skills: candidate.skills,
        expectedSalarySar: maskSalary ? null : candidate.expectedSalarySar,
        heightCm: candidate.heightCm,
        weightKg: candidate.weightKg,
        hasVideo: candidate.hasVideo,
        internalInterviewScore: candidate.internalInterviewScore,
        internalInterviewNotes: candidate.internalInterviewNotes,
        medicalStatus: candidate.medicalStatus || "PENDING",
        status: candidate.status,
        passportNumber: revealedPassport || candidate.passportMasked,
        externalSource: candidate.cvSource,
        cvMarkdown: candidate.cvMarkdown,
        secondaryProfession: candidate.secondaryProfession,
        serviceDeliveryType: candidate.serviceDeliveryType,
        arabicLevel: candidate.arabicLevel,
        englishLevel: candidate.englishLevel,
        educationLevel: candidate.educationLevel,
        availabilityToTravel: candidate.availabilityToTravel,
        hasDrivingLicense: candidate.hasDrivingLicense,
        portfolioCount,
      },
      mode,
      hideSponsorDetails: maskSource,
      office,
      showStamp,
      lang,
    });
    const themed = applyPrintThemeToHtml(raw, activeTheme, {
      templateId: "candidate_profile",
      docType: "cv",
      isNoBreakdown: false,
    });
    return sanitizePrintPreviewHtml(themed);
  }, [candidate, revealedPassport, office, rbac, mode, showStamp, lang, portfolioCount, activeTheme]);

  if (!open || !candidate) return null;

  const safeSlug = candidate.fullName.trim().replace(/\s+/g, "_").slice(0, 40) || "Candidate";
  const fileName =
    mode === "INTERNAL_FULL"
      ? `${candidate.code}_Internal`
      : `${safeSlug}_Profile`;

  const handleSavePdf = async (fallbackFromPrint = false) => {
    if (exportingPdf) return;
    setExportingPdf(true);
    setStatusNotice(null);
    try {
      await downloadPdfFromPrintHtml(html, fileName);
      setStatusNotice(
        fallbackFromPrint
          ? t(
              "تم تجهيز وتنزيل ملف PDF الجاهز للطباعة مباشرة — افتح الملف واضغط Ctrl+P للطباعة.",
              "Print-ready A4 PDF downloaded automatically — open and press Ctrl+P."
            )
          : t("تم حفظ وتنزيل ملف PDF الرسمي بمقاس A4 بنجاح.", "Official A4 PDF downloaded successfully.")
      );
    } catch {
      await downloadPrintableHtml(html, fileName);
      setStatusNotice(
        t("تم تحميل نسخة الطباعة HTML — افتح الملف واضغط Ctrl+P.", "Downloaded printable HTML copy.")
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
        {/* Header Bar with Internal vs Client-Safe Toggle */}
        <div className="no-print relative px-4 py-3 pe-12 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
          <div className="space-y-1">
            <h3 className="text-sm font-extrabold text-[#17243A]">
              {t("طباعة ملف المرشح", "Print Candidate Profile")} — {candidate.fullName}
              {mode === "INTERNAL_FULL" ? ` (${candidate.code})` : ""}
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setMode("CLIENT_SAFE")}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                    mode === "CLIENT_SAFE"
                      ? "bg-emerald-600 text-white shadow-xs"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{t("نسخة آمنة للعميل", "Client-Safe Copy")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode("INTERNAL_FULL")}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                    mode === "INTERNAL_FULL"
                      ? "bg-[#17243A] text-white shadow-xs"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <Lock className="w-3.5 h-3.5 text-[#D69A36]" />
                  <span>{t("النسخة الداخلية الكاملة", "Internal Full Copy")}</span>
                </button>
              </div>

              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showStamp}
                  onChange={(e) => {
                    captureScroll("stamp");
                    setShowStamp(e.target.checked);
                  }}
                />
                <Stamp className="w-3.5 h-3.5 text-[#167D83]" />
                <span>{t("الختم الرسمي", "Official Stamp")}</span>
              </label>

              <button
                type="button"
                onClick={() => setCustomizerOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer ${
                  customizerOpen || overrideDraft
                    ? "bg-[#F0F8F8] border-[#167D83] text-[#167D83]"
                    : "bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>{t("تخصيص سريع / وضع حر", "Quick Override / Free Canvas")}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exportingPdf}
              onClick={handlePrintClick}
              className={BTN_TEAL}
            >
              {exportingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />}
              <span>{t("طباعة / PDF", "Print / PDF")}</span>
            </button>
            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => void handleSavePdf(false)}
              className={BTN_SECONDARY}
            >
              <FileDown className="w-4 h-4" />
              <span>{t("تنزيل PDF", "Download PDF")}</span>
            </button>
            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => void downloadPrintableHtml(html, fileName)}
              className={BTN_SECONDARY}
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">HTML</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3 end-3 p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 cursor-pointer"
            aria-label={t("إغلاق", "Close")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {statusNotice && (
          <div className="px-4 py-2 bg-emerald-50 border-b border-emerald-200 text-emerald-900 text-xs font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{statusNotice}</span>
          </div>
        )}

        <div className="flex-1 flex min-h-0 overflow-hidden">
          <div className="flex-1 bg-slate-200/80 p-3 sm:p-5 overflow-hidden min-w-0">
            <iframe
              ref={iframeRef}
              title={fileName}
              srcDoc={html}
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
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h4 className="font-bold text-[#17243A]">تخصيص السيرة الذاتية</h4>
                <button
                  type="button"
                  onClick={() => setCustomizerOpen(false)}
                  className="p-1 rounded hover:bg-slate-100 text-slate-400 cursor-pointer"
                  aria-label="إغلاق"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-1">
                <label className="font-bold text-slate-700 block">الترويسة وإخفاء الرأس</label>
                <select
                  value={activeTheme.visibility.hideHeader ? "hidden" : activeTheme.visibility.headerMode}
                  onChange={(e) => {
                    const headerMode = e.target.value as PrintHeaderMode;
                    patchOverride(
                      (cur) => ({
                        ...cur,
                        visibility: {
                          ...cur.visibility,
                          headerMode,
                          hideHeader: headerMode === "hidden",
                        },
                      }),
                      "header"
                    );
                  }}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white"
                >
                  <option value="original">إظهار الترويسة الأصلية</option>
                  <option value="compact">ترويسة مضغوطة</option>
                  <option value="banner">بانر علوي ملوّن</option>
                  <option value="hidden">إخفاء الترويسة بالكامل</option>
                </select>
              </div>
              <ManualLayoutCanvas
                theme={activeTheme}
                compact
                hiddenSlots={["totals"]}
                onChange={(updater, target) => patchOverride(updater, target)}
              />
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}
