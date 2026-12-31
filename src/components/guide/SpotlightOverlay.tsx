import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUpToLine,
  CheckCircle2,
  Compass,
  Eye,
  GripHorizontal,
  HelpCircle,
  MapPin,
  Maximize2,
  Minimize2,
  MousePointerClick,
  Play,
  Route,
  Sparkles,
  X,
} from "lucide-react";
import { SECTION_LABELS, useI18n } from "../../i18n.tsx";
import { WasitRobotAvatar } from "../ai/WasitRobotAvatar.tsx";
import { useSmartGuide } from "./SmartGuideProvider.tsx";
import { GUIDE_WHATS_NEW } from "./guideDefinitions.ts";

type DockMode = "auto" | "top" | "bottom";

interface CutoutBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface PopoverPlacement {
  style: React.CSSProperties;
  effectiveZone: "above" | "below" | "side" | "top" | "bottom" | "center";
}

function clamp(val: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.max(min, Math.min(val, max));
}

function computeCutoutBox(
  rect: DOMRect | null,
  vw: number,
  vh: number,
  pad = 6
): CutoutBox | null {
  if (!rect) return null;
  const x = Math.max(4, rect.left - pad);
  const y = Math.max(4, rect.top - pad);
  const right = Math.min(vw - 4, rect.right + pad);
  const bottom = Math.min(vh - 4, rect.bottom + pad);
  if (right <= x || bottom <= y) return null;
  return {
    x,
    y,
    w: Math.max(24, right - x),
    h: Math.max(24, bottom - y),
  };
}

function computeZeroOverlapPlacement({
  cutout,
  vw,
  vh,
  dockMode,
  dragPos,
}: {
  cutout: CutoutBox | null;
  vw: number;
  vh: number;
  dockMode: DockMode;
  dragPos: { left: number; top: number } | null;
}): PopoverPlacement {
  const isMobile = vw < 640;
  const edge = isMobile ? 10 : 16;
  const gap = isMobile ? 10 : 14;
  const defaultWidth = Math.min(isMobile ? 390 : 400, vw - edge * 2);

  if (dragPos) {
    return {
      effectiveZone: "center",
      style: {
        top: `${Math.round(clamp(dragPos.top, edge, vh - 140))}px`,
        left: `${Math.round(clamp(dragPos.left, edge, vw - defaultWidth - edge))}px`,
        width: `${Math.round(defaultWidth)}px`,
        maxHeight: `${Math.max(180, vh - edge * 2)}px`,
      },
    };
  }

  const centeredLeft = cutout
    ? cutout.x + cutout.w / 2 - defaultWidth / 2
    : (vw - defaultWidth) / 2;
  const clampedLeft = clamp(centeredLeft, edge, vw - defaultWidth - edge);

  if (dockMode === "top") {
    return {
      effectiveZone: "top",
      style: {
        top: `${edge}px`,
        left: `${Math.round(clampedLeft)}px`,
        width: `${Math.round(defaultWidth)}px`,
        maxHeight: `${Math.max(170, Math.min(360, Math.round(vh * 0.45)))}px`,
      },
    };
  }

  if (dockMode === "bottom") {
    return {
      effectiveZone: "bottom",
      style: {
        bottom: `${edge}px`,
        left: `${Math.round(clampedLeft)}px`,
        width: `${Math.round(defaultWidth)}px`,
        maxHeight: `${Math.max(170, Math.min(360, Math.round(vh * 0.45)))}px`,
      },
    };
  }

  if (!cutout) {
    return {
      effectiveZone: "center",
      style: {
        top: "50%",
        left: "50%",
        transform: "translate(-50%, -50%)",
        width: `${Math.round(defaultWidth)}px`,
        maxHeight: `${Math.max(200, Math.min(460, vh - edge * 2))}px`,
      },
    };
  }

  const spaceBelow = vh - (cutout.y + cutout.h) - gap - edge;
  const spaceAbove = cutout.y - gap - edge;
  const spaceRight = vw - (cutout.x + cutout.w) - gap - edge;
  const spaceLeft = cutout.x - gap - edge;

  const minComfortableH = isMobile ? 180 : 210;

  // 1. Try cleanly BELOW the target (using top + capped maxHeight so it never overlaps target)
  if (spaceBelow >= 250 || (spaceBelow >= minComfortableH && spaceBelow >= spaceAbove)) {
    return {
      effectiveZone: "below",
      style: {
        top: `${Math.round(cutout.y + cutout.h + gap)}px`,
        left: `${Math.round(clampedLeft)}px`,
        width: `${Math.round(defaultWidth)}px`,
        maxHeight: `${Math.round(Math.min(430, spaceBelow))}px`,
      },
    };
  }

  // 2. Try cleanly ABOVE the target (using CSS bottom so card grows upward away from cutout)
  if (spaceAbove >= minComfortableH) {
    return {
      effectiveZone: "above",
      style: {
        bottom: `${Math.round(vh - (cutout.y - gap))}px`,
        left: `${Math.round(clampedLeft)}px`,
        width: `${Math.round(defaultWidth)}px`,
        maxHeight: `${Math.round(Math.min(430, spaceAbove))}px`,
      },
    };
  }

  // 3. On tablet / desktop, try SIDE placement beside tall tables/sections for zero overlap
  if (vw >= 768 && (spaceRight >= 280 || spaceLeft >= 280)) {
    const useRight = spaceRight >= spaceLeft;
    const availSide = useRight ? spaceRight : spaceLeft;
    const sideW = Math.min(370, availSide);
    const sideLeft = useRight
      ? cutout.x + cutout.w + gap
      : cutout.x - gap - sideW;
    const sideMaxH = Math.min(440, vh - edge * 2);
    const sideTop = clamp(cutout.y, edge, vh - Math.min(320, sideMaxH) - edge);

    return {
      effectiveZone: "side",
      style: {
        top: `${Math.round(sideTop)}px`,
        left: `${Math.round(sideLeft)}px`,
        width: `${Math.round(sideW)}px`,
        maxHeight: `${Math.round(sideMaxH)}px`,
      },
    };
  }

  // 4. Full-screen target fallback: compact dock away from the start of the element
  const preferTop = cutout.y > vh * 0.28 && spaceAbove >= spaceBelow;
  const compactMaxH = Math.max(165, Math.min(245, Math.round(vh * 0.36)));

  if (preferTop) {
    return {
      effectiveZone: "top",
      style: {
        top: `${edge}px`,
        left: `${Math.round(clampedLeft)}px`,
        width: `${Math.round(defaultWidth)}px`,
        maxHeight: `${compactMaxH}px`,
      },
    };
  }

  return {
    effectiveZone: "bottom",
    style: {
      bottom: `${edge}px`,
      left: `${Math.round(clampedLeft)}px`,
      width: `${Math.round(defaultWidth)}px`,
      maxHeight: `${compactMaxH}px`,
    },
  };
}

/**
 * Mobile Smart Guide trigger — opens the full Smart Guide Hub Menu on mobile devices too.
 */
export function SmartGuideMobileButton({
  onTriggered,
  variant = "compact",
}: {
  onTriggered?: () => void;
  variant?: "compact" | "tile";
}) {
  const { t } = useI18n();
  const { setMenuOpen, mode, inspectMode } = useSmartGuide();
  const isActive = mode !== "idle" || inspectMode;

  if (variant === "tile") {
    return (
      <button
        type="button"
        data-guide-ui="true"
        onClick={() => {
          onTriggered?.();
          window.setTimeout(() => setMenuOpen(true), 40);
        }}
        className={`min-h-[44px] flex flex-col items-center justify-center gap-1 px-2 py-2 rounded-xl border text-[11px] font-bold transition-colors cursor-pointer ${
          isActive
            ? "border-[#C9A227] bg-[#0F2933] text-[#FEF3C7]"
            : "border-[#0F766E]/30 bg-[#F0FDFA] text-[#0F2933] hover:bg-[#E4F7F5] dark:bg-slate-800 dark:border-teal-500/40 dark:text-slate-100"
        }`}
      >
        <Compass className={`w-4 h-4 shrink-0 ${isActive ? "text-[#C9A227]" : "text-[#0F766E] dark:text-teal-400"}`} />
        <span className="truncate max-w-full">{t("الدليل الذكي", "Guide")}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      data-guide-ui="true"
      onClick={() => {
        onTriggered?.();
        window.setTimeout(() => setMenuOpen(true), 40);
      }}
      className={`min-h-[40px] flex flex-col items-center justify-center gap-1 px-1.5 py-1.5 rounded-xl border text-[10px] font-bold transition-colors cursor-pointer ${
        isActive
          ? "border-[#C9A227] bg-[#0F2933] text-[#FEF3C7]"
          : "border-[#0F766E]/25 bg-[#F0FDFA]/80 text-[#0F2933] hover:bg-[#E4F7F5] dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
      }`}
    >
      <Compass className={`w-3.5 h-3.5 shrink-0 ${isActive ? "text-[#C9A227]" : "text-[#0F766E] dark:text-teal-400"}`} />
      <span className="truncate max-w-full">{t("الدليل", "Guide")}</span>
    </button>
  );
}

/**
 * Top Header button ("علّمني هذه الشاشة") — toggles the universal Smart Guide Hub Menu.
 */
export function SmartGuideHeaderTrigger() {
  const { t } = useI18n();
  const { menuOpen, setMenuOpen, mode, inspectMode } = useSmartGuide();
  const isGuideActive = mode !== "idle" || inspectMode;

  return (
    <div data-guide-ui="true" className="relative shrink-0 hidden sm:block">
      <button
        type="button"
        data-guide-id="shell-smart-guide"
        data-guide-ui="true"
        onClick={() => setMenuOpen((prev) => !prev)}
        aria-expanded={menuOpen}
        aria-haspopup="dialog"
        title={t("الدليل الذكي التفاعلي — علّمني هذه الشاشة", "Interactive Smart Guide")}
        aria-label={t("علّمني هذه الشاشة", "Teach me this screen")}
        className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[36px] sm:h-9 px-2.5 sm:px-3 rounded-xl border text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          isGuideActive
            ? "border-[#C9A227] bg-[#0F2933] text-[#FEF3C7] shadow-sm"
            : menuOpen
              ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F766E] dark:bg-slate-800 dark:text-teal-300"
              : "border-[#0F766E]/35 bg-[#F0FDFA]/80 hover:bg-[#E4F7F5] hover:border-[#0F766E] text-[#0F2933] dark:bg-slate-800/90 dark:border-teal-500/40 dark:text-slate-100 dark:hover:bg-slate-800"
        }`}
      >
        <Compass className={`w-4 h-4 shrink-0 ${isGuideActive ? "text-[#C9A227]" : "text-[#0F766E] dark:text-teal-400"}`} />
        <span className="hidden sm:inline">
          {inspectMode
            ? t("وضع الشرح نشط", "Inspect Active")
            : t("علّمني هذه الشاشة", "Screen Guide")}
        </span>
      </button>
    </div>
  );
}

/**
 * Universal Smart Guide Hub Menu, Zero-Overlap Spotlight Popovers, and Inspect Mode HUD.
 */
export function SpotlightOverlay() {
  const { lang, isRtl, t } = useI18n();
  const isAr = lang === "ar";
  const maskId = useId();

  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== "undefined" ? window.innerWidth : 1280,
    h: typeof window !== "undefined" ? window.innerHeight : 800,
  }));

  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const {
    menuOpen,
    setMenuOpen,
    mode,
    inspectMode,
    setInspectMode,
    toggleInspectMode,
    activeTourSteps,
    activeStepIndex,
    currentStep,
    activeJourney,
    targetRect,
    inspectedItem,
    setInspectedItem,
    hoverRect,
    hoverLabel,
    startScreenTour,
    startJourney,
    nextStep,
    prevStep,
    endGuide,
    askAssistantAbout,
    availableJourneys,
  } = useSmartGuide();

  const [dockMode, setDockMode] = useState<DockMode>("auto");
  const [minimized, setMinimized] = useState(false);
  const [dragPos, setDragPos] = useState<{ left: number; top: number } | null>(null);
  const [inspectHudCollapsed, setInspectHudCollapsed] = useState(false);

  const cardRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    startX: number;
    startY: number;
    origLeft: number;
    origTop: number;
  } | null>(null);

  // Reset custom drag/dock on step change so each field gets the smartest non-overlapping placement
  useEffect(() => {
    setDockMode("auto");
    setDragPos(null);
  }, [activeStepIndex, currentStep?.guideId, inspectedItem?.title]);

  // Reset minimized state when guide ends or a fresh inspected element opens
  useEffect(() => {
    if (mode === "idle" && !inspectedItem) {
      setMinimized(false);
    }
  }, [mode, inspectedItem]);

  useEffect(() => {
    if (inspectedItem) {
      setMinimized(false);
    }
  }, [inspectedItem?.title]);

  const activeRect = mode !== "idle" && currentStep ? targetRect : inspectedItem?.rect || null;
  const cutout = useMemo(
    () => computeCutoutBox(activeRect, viewport.w, viewport.h, 6),
    [activeRect, viewport.w, viewport.h]
  );

  const tourPlacement = useMemo(
    () =>
      computeZeroOverlapPlacement({
        cutout,
        vw: viewport.w,
        vh: viewport.h,
        dockMode,
        dragPos,
      }),
    [cutout, viewport.w, viewport.h, dockMode, dragPos]
  );

  const inspectPlacement = useMemo(
    () =>
      computeZeroOverlapPlacement({
        cutout,
        vw: viewport.w,
        vh: viewport.h,
        dockMode,
        dragPos,
      }),
    [cutout, viewport.w, viewport.h, dockMode, dragPos]
  );

  const cycleDockMode = () => {
    setDragPos(null);
    const activePlacement = mode !== "idle" ? tourPlacement : inspectPlacement;
    setDockMode((prev) => {
      if (prev === "auto") {
        return activePlacement.effectiveZone === "bottom" || activePlacement.effectiveZone === "below"
          ? "top"
          : "bottom";
      }
      if (prev === "top") return "bottom";
      return "auto";
    });
  };

  const beginDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    if (!cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    dragStateRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origLeft: rect.left,
      origTop: rect.top,
    };

    const onMove = (ev: PointerEvent) => {
      if (!dragStateRef.current) return;
      const dx = ev.clientX - dragStateRef.current.startX;
      const dy = ev.clientY - dragStateRef.current.startY;
      setDragPos({
        left: dragStateRef.current.origLeft + dx,
        top: dragStateRef.current.origTop + dy,
      });
    };

    const onUp = () => {
      dragStateRef.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const PrevArrow = isRtl ? ArrowRight : ArrowLeft;
  const NextArrow = isRtl ? ArrowLeft : ArrowRight;
  const isGuideActive = mode !== "idle" || inspectMode;

  // 0. Render Universal Smart Guide Hub Menu (works seamlessly on Mobile, Tablet & Desktop)
  if (menuOpen) {
    return (
      <div
        data-guide-ui="true"
        role="dialog"
        aria-modal="true"
        dir={isRtl ? "rtl" : "ltr"}
        aria-label={t("الدليل الذكي التفاعلي", "Interactive Smart Guide Menu")}
        onClick={() => setMenuOpen(false)}
        className="fixed inset-0 z-[95] bg-slate-950/40 sm:bg-slate-950/15 backdrop-blur-[1px] sm:backdrop-blur-none flex items-end sm:items-start sm:justify-end p-2.5 sm:p-4 sm:pt-16 print:hidden no-print"
      >
        <div
          data-guide-ui="true"
          onClick={(e) => e.stopPropagation()}
          className="win11-glass-popover w-full sm:w-[390px] max-w-full max-h-[82dvh] sm:max-h-[calc(100dvh-84px)] flex flex-col overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl"
        >
          {/* Mobile sheet pull-bar indicator */}
          <div className="sm:hidden flex justify-center pt-2 pb-1 bg-[#0F2933]">
            <span className="w-10 h-1 rounded-full bg-white/25" />
          </div>

          {/* Menu Header */}
          <div className="px-4 py-3 bg-[#0F2933] text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
                <Compass className="w-4 h-4 text-[#C9A227]" />
              </div>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-bold truncate">
                  {t("الدليل الذكي التفاعلي", "WASIT Interactive Smart Guide")}
                </div>
                <div className="text-[11px] text-slate-300 truncate">
                  {t("شرح عملي لكل شاشة وزر على جميع الأجهزة", "Interactive guide & live inspect across all screens")}
                </div>
              </div>
            </div>
            <button
              type="button"
              data-guide-ui="true"
              onClick={() => setMenuOpen(false)}
              className="w-8 h-8 inline-flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
              aria-label={t("إغلاق", "Close")}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="p-3 space-y-2.5 flex-1 min-h-0 overflow-y-auto">
            {/* 1. Primary Action: Start Smart Screen Tour */}
            <button
              type="button"
              data-guide-ui="true"
              onClick={() => startScreenTour()}
              className="w-full min-h-[48px] flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white transition-colors cursor-pointer text-start shadow-xs"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Play className="w-4 h-4 text-[#C9A227] shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold">
                    {t("بدء جولة هذه الشاشة", "Start This Screen Tour")}
                  </div>
                  <div className="text-[11px] text-teal-100 line-clamp-1">
                    {t("إبراز أهم الأزرار والأقسام الظاهرة خطوة بخطوة", "Spotlight key controls step by step")}
                  </div>
                </div>
              </div>
              {isRtl ? <ArrowLeft className="w-4 h-4 shrink-0" /> : <ArrowRight className="w-4 h-4 shrink-0" />}
            </button>

            {/* 2. Inspect & Explain Mode Toggle */}
            <div
              data-guide-ui="true"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/70 px-3.5 py-2.5 flex items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <MousePointerClick className="w-4 h-4 text-[#0F766E] dark:text-teal-400 mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#0F2933] dark:text-slate-100">
                    {t("وضع الشرح الفوري (اضغط للفحص)", "Inspect & Explain Mode")}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug mt-0.5">
                    {t(
                      "انقر أي زر لمعرفة وظيفته بأمان تام دون تنفيذ أي إجراء.",
                      "Safely tap any button to inspect it without triggering actions."
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                data-guide-ui="true"
                aria-checked={inspectMode}
                onClick={toggleInspectMode}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  inspectMode ? "bg-[#0F766E]" : "bg-slate-300 dark:bg-slate-600"
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                    inspectMode
                      ? isRtl
                        ? "-translate-x-6"
                        : "translate-x-6"
                      : isRtl
                        ? "-translate-x-1"
                        : "translate-x-1"
                  }`}
                />
              </button>
            </div>

            {isGuideActive && (
              <button
                type="button"
                data-guide-ui="true"
                onClick={endGuide}
                className="w-full min-h-[40px] py-2 px-3 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-bold hover:bg-rose-100 transition-colors cursor-pointer"
              >
                {t("إيقاف الدليل النشط الآن", "Exit Active Guide Mode")}
              </button>
            )}

            {/* 3. Role-Based Multi-Screen Guided Journeys */}
            <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/80 space-y-2">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#0F2933] dark:text-slate-200">
                  <Route className="w-3.5 h-3.5 text-[#C9A227] shrink-0" />
                  <span>{t("مسارات التدريب العملي حسب الدور", "Role-Based Guided Journeys")}</span>
                </div>
                <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                  {availableJourneys.length}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-1.5">
                {availableJourneys.map((journey) => (
                  <button
                    key={journey.id}
                    type="button"
                    data-guide-ui="true"
                    onClick={() => startJourney(journey.id)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 hover:border-[#0F766E] hover:bg-[#F0FDFA]/50 dark:hover:bg-slate-800 px-3 py-2.5 text-start transition-colors cursor-pointer group"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#0F2933] dark:text-slate-100 group-hover:text-[#0F766E] dark:group-hover:text-teal-300 leading-snug">
                        {isAr ? journey.titleAr : journey.titleEn}
                      </span>
                      <span
                        dir="ltr"
                        className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 shrink-0"
                      >
                        {journey.steps.length} {isAr ? "خطوات" : "steps"}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 line-clamp-2 leading-snug">
                      {isAr ? journey.summaryAr : journey.summaryEn}
                    </p>
                    <div className="text-[10px] font-semibold text-[#0F766E] dark:text-teal-400 mt-1">
                      {isAr ? journey.roleHintAr : journey.roleHintEn}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* 4. Latest System Updates & Enhancements Registry */}
            <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/80 space-y-2">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#0F2933] dark:text-slate-200">
                  <Sparkles className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400 shrink-0" />
                  <span>{t("أحدث التحديثات والمزايا المضافة", "Latest Updates & New Features")}</span>
                </div>
                <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                  {GUIDE_WHATS_NEW.length}
                </span>
              </div>

              <div className="space-y-1.5">
                {GUIDE_WHATS_NEW.map((upd) => (
                  <div
                    key={upd.id}
                    className="rounded-xl border border-teal-200/70 dark:border-teal-800/60 bg-teal-50/40 dark:bg-teal-950/20 px-3 py-2 text-start"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-[#0F2933] dark:text-slate-100 leading-snug">
                        {isAr ? upd.titleAr : upd.titleEn}
                      </span>
                      <span dir="ltr" className="text-[10px] font-mono tabular-nums text-slate-500 shrink-0">
                        {upd.date}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">
                      {isAr ? upd.summaryAr : upd.summaryEn}
                    </p>
                    <div className="mt-1 text-[10px] font-semibold text-[#0F766E] dark:text-teal-400">
                      {isAr ? SECTION_LABELS[upd.section]?.ar : SECTION_LABELS[upd.section]?.en}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 1. Render Screen Tour / Cross-Screen Journey Spotlight
  if (mode !== "idle" && currentStep) {
    const { item } = currentStep;
    const isLast = activeStepIndex + 1 >= activeTourSteps.length;
    const sectionName =
      item.section === "global"
        ? t("الشريط العام", "Global Shell")
        : isAr
          ? SECTION_LABELS[item.section]?.ar
          : SECTION_LABELS[item.section]?.en;

    const title = isAr ? item.titleAr : item.titleEn;
    const what = isAr ? item.whatAr : item.whatEn;
    const why = isAr ? item.whyAr : item.whyEn;
    const result = isAr ? item.resultAr : item.resultEn;
    const stepNote = isAr ? currentStep.noteAr : currentStep.noteEn;

    // Dock minimized bar opposite to the target if near bottom
    const minimizedAtTop =
      dockMode === "top" || (cutout ? cutout.y + cutout.h > viewport.h - 90 : false);

    return (
      <div
        data-guide-ui="true"
        role="dialog"
        aria-modal="true"
        dir={isRtl ? "rtl" : "ltr"}
        className="fixed inset-0 z-[90] print:hidden no-print"
      >
        {/* SVG Cutout Backdrop */}
        <svg
          className="fixed inset-0 w-full h-full pointer-events-auto"
          width={viewport.w}
          height={viewport.h}
          onClick={endGuide}
          aria-hidden="true"
        >
          <defs>
            <mask id={maskId}>
              <rect x="0" y="0" width={viewport.w} height={viewport.h} fill="white" />
              {cutout && (
                <rect
                  x={cutout.x}
                  y={cutout.y}
                  width={cutout.w}
                  height={cutout.h}
                  rx="14"
                  ry="14"
                  fill="black"
                />
              )}
            </mask>
          </defs>
          <rect
            x="0"
            y="0"
            width={viewport.w}
            height={viewport.h}
            fill="rgba(15, 23, 42, 0.62)"
            mask={`url(#${maskId})`}
          />
        </svg>

        {/* Animated Crisp Spotlight Frame */}
        {cutout && (
          <div
            aria-hidden="true"
            style={{
              top: `${cutout.y}px`,
              left: `${cutout.x}px`,
              width: `${cutout.w}px`,
              height: `${cutout.h}px`,
            }}
            className="fixed pointer-events-none rounded-[14px] ring-2 ring-[#C9A227] shadow-[0_0_0_4px_rgba(15,118,110,0.35)] transition-all duration-200 motion-reduce:transition-none"
          />
        )}

        {/* Compact Minimized Floating Bar (gives 100% unobstructed view of target field) */}
        {minimized ? (
          <div
            data-guide-ui="true"
            onClick={(e) => e.stopPropagation()}
            style={minimizedAtTop ? { top: "10px" } : { bottom: "10px" }}
            className="fixed z-[92] left-1/2 -translate-x-1/2 w-[calc(100vw-20px)] max-w-[460px] bg-[#0F2933] text-white border border-[#C9A227]/60 rounded-2xl shadow-2xl px-3 py-2 flex items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <span
                dir="ltr"
                className="px-1.5 py-0.5 rounded-md bg-[#0F766E] text-[10px] font-mono font-bold tabular-nums shrink-0"
              >
                {activeStepIndex + 1}/{activeTourSteps.length}
              </span>
              <span className="text-xs font-bold truncate">{title}</span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {activeStepIndex > 0 && (
                <button
                  type="button"
                  data-guide-ui="true"
                  onClick={prevStep}
                  className="w-8 h-8 inline-flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                  aria-label={t("السابق", "Previous")}
                >
                  <PrevArrow className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                data-guide-ui="true"
                onClick={nextStep}
                className="h-8 px-2.5 inline-flex items-center gap-1 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white text-[11px] font-bold cursor-pointer"
              >
                <span>{isLast ? t("إنهاء", "Done") : t("التالي", "Next")}</span>
                {!isLast && <NextArrow className="w-3 h-3" />}
              </button>
              <button
                type="button"
                data-guide-ui="true"
                onClick={() => setMinimized(false)}
                className="w-8 h-8 inline-flex items-center justify-center rounded-lg bg-[#C9A227] text-[#0F2933] hover:bg-[#B8901E] cursor-pointer"
                title={t("توسيع بطاقة الشرح", "Expand explanation")}
                aria-label={t("توسيع بطاقة الشرح", "Expand explanation")}
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                data-guide-ui="true"
                onClick={endGuide}
                className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                aria-label={t("إنهاء الدليل", "Close guide")}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          /* Full Zero-Overlap Explanation Popover Card (flex-col with scrollable body & drag/dock controls) */
          <div
            ref={cardRef}
            data-guide-ui="true"
            style={tourPlacement.style}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-[92] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden transition-[top,bottom,left,max-height] duration-200 motion-reduce:transition-none"
          >
            {/* Card Header (Draggable handle + Position/Minimize/Close controls) */}
            <div
              onPointerDown={beginDrag}
              className="px-3.5 py-2.5 bg-[#0F2933] text-white flex items-start justify-between gap-2 shrink-0 cursor-grab active:cursor-grabbing touch-none select-none"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                  <GripHorizontal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#0F766E] text-white">
                    <MapPin className="w-3 h-3 text-[#C9A227]" />
                    <span>{sectionName}</span>
                  </span>
                  {activeJourney && (
                    <span className="px-1.5 py-0.5 rounded bg-white/10 text-[#FEF3C7] truncate max-w-[140px]">
                      {isAr ? activeJourney.titleAr : activeJourney.titleEn}
                    </span>
                  )}
                  <span dir="ltr" className="font-mono tabular-nums text-slate-300 ms-auto">
                    {activeStepIndex + 1}/{activeTourSteps.length}
                  </span>
                </div>
                <h3 className="text-xs sm:text-sm font-extrabold text-white leading-snug line-clamp-2">
                  {title}
                </h3>
              </div>

              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  data-guide-ui="true"
                  onClick={cycleDockMode}
                  className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                  title={t("نقل موضع البطاقة (أعلى / أسفل / تلقائي)", "Move card (Top / Bottom / Auto)")}
                  aria-label={t("نقل موضع البطاقة", "Move card")}
                >
                  {dockMode === "top" || tourPlacement.effectiveZone === "top" ? (
                    <ArrowDownToLine className="w-3.5 h-3.5 text-[#C9A227]" />
                  ) : (
                    <ArrowUpToLine className="w-3.5 h-3.5 text-[#C9A227]" />
                  )}
                </button>
                <button
                  type="button"
                  data-guide-ui="true"
                  onClick={() => setMinimized(true)}
                  className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                  title={t("تصغير البطاقة لكشف الحقل بالكامل", "Minimize to view full field")}
                  aria-label={t("تصغير البطاقة", "Minimize card")}
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  data-guide-ui="true"
                  onClick={endGuide}
                  className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                  aria-label={t("إنهاء الدليل", "Close guide")}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Scrollable Body (keeps total height bounded so target element remains visible) */}
            <div className="p-3 sm:p-3.5 space-y-2 text-xs flex-1 min-h-0 overflow-y-auto">
              {stepNote && (
                <div className="rounded-xl bg-[#F0FDFA] dark:bg-teal-950/40 border border-[#0F766E]/25 dark:border-teal-700/50 px-2.5 py-1.5 text-[#0F2933] dark:text-teal-100 font-semibold leading-relaxed">
                  {stepNote}
                </div>
              )}

              <div className="space-y-0.5">
                <div className="font-bold text-[#0F766E] dark:text-teal-400">
                  {t("الوظيفة:", "What it does:")}
                </div>
                <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{what}</p>
              </div>

              <div className="space-y-0.5">
                <div className="font-bold text-[#0F2933] dark:text-slate-100">
                  {t("لماذا ومتى نستخدمه:", "Why & when to use it:")}
                </div>
                <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{why}</p>
              </div>

              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 px-2.5 py-1.5 space-y-0.5">
                <div className="flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{t("النتيجة المتوقعة:", "Expected outcome:")}</span>
                </div>
                <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{result}</p>
              </div>
            </div>

            {/* Card Footer: Compact, Touch-Friendly Controls */}
            <div className="px-3 py-2.5 bg-slate-50 dark:bg-slate-800/90 border-t border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                data-guide-ui="true"
                onClick={() =>
                  askAssistantAbout({
                    title,
                    what,
                    why,
                    sectionLabel: sectionName,
                  })
                }
                className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#0F766E]/35 bg-white dark:bg-slate-900 hover:bg-[#F0FDFA] dark:hover:bg-slate-800 text-[#0F2933] dark:text-teal-300 text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <WasitRobotAvatar variant="badge" alt="" className="w-4 h-4 shrink-0" />
                <span>{t("اسأل المساعد", "Ask AI")}</span>
              </button>

              <div className="flex items-center gap-1.5 ms-auto shrink-0">
                <button
                  type="button"
                  data-guide-ui="true"
                  onClick={endGuide}
                  className="min-h-[34px] px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {t("إنهاء", "Skip")}
                </button>

                {activeStepIndex > 0 && (
                  <button
                    type="button"
                    data-guide-ui="true"
                    onClick={prevStep}
                    className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-[#0F2933] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <PrevArrow className="w-3.5 h-3.5" />
                    <span>{t("السابق", "Prev")}</span>
                  </button>
                )}

                <button
                  type="button"
                  data-guide-ui="true"
                  onClick={nextStep}
                  className="min-h-[34px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 shadow-xs"
                >
                  <span>{isLast ? t("إنهاء الجولة", "Finish") : t("التالي", "Next")}</span>
                  {!isLast && <NextArrow className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // 2. Render Inspect & Explain Mode HUD + Hover Box + Safe Zero-Overlap Explanation Card
  if (inspectMode) {
    return (
      <>
        {/* Hover Highlight Box (non-blocking pointer events) */}
        {hoverRect && !inspectedItem && (
          <div
            aria-hidden="true"
            style={{
              top: `${hoverRect.top - 4}px`,
              left: `${hoverRect.left - 4}px`,
              width: `${hoverRect.width + 8}px`,
              height: `${hoverRect.height + 8}px`,
            }}
            className="fixed z-[85] pointer-events-none rounded-xl border-2 border-[#C9A227] bg-[#0F766E]/10 shadow-[0_0_0_2px_rgba(15,118,110,0.35)] transition-all duration-75 motion-reduce:transition-none"
          >
            {hoverLabel && (
              <div
                dir={isRtl ? "rtl" : "ltr"}
                className="absolute -top-7 start-0 px-2.5 py-0.5 rounded-md bg-[#0F2933] text-white text-[11px] font-bold shadow-md whitespace-nowrap flex items-center gap-1.5"
              >
                <Eye className="w-3 h-3 text-[#C9A227] shrink-0" />
                <span>{hoverLabel}</span>
              </div>
            )}
          </div>
        )}

        {/* Floating Safe Inspect HUD Strip (collapsible on mobile so bottom buttons remain reachable) */}
        <div
          data-guide-ui="true"
          dir={isRtl ? "rtl" : "ltr"}
          className={`fixed bottom-20 lg:bottom-4 z-[88] print:hidden no-print ${
            inspectHudCollapsed
              ? "end-3"
              : "inset-x-2.5 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:max-w-xl"
          }`}
        >
          {inspectHudCollapsed ? (
            <div className="inline-flex items-center gap-1.5 bg-[#0F2933] text-white border border-[#C9A227]/60 rounded-2xl shadow-2xl px-2.5 py-1.5">
              <button
                type="button"
                data-guide-ui="true"
                onClick={() => setInspectHudCollapsed(false)}
                className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#FEF3C7] cursor-pointer"
              >
                <MousePointerClick className="w-3.5 h-3.5 text-[#C9A227]" />
                <span>{t("الشرح الفوري", "Inspect")}</span>
              </button>
              <button
                type="button"
                data-guide-ui="true"
                onClick={() => setInspectMode(false)}
                className="px-2 py-1 rounded-lg bg-[#C9A227] text-[#0F2933] text-[11px] font-extrabold cursor-pointer"
              >
                {t("إنهاء", "Exit")}
              </button>
            </div>
          ) : (
            <div className="bg-[#0F2933] text-white border border-[#C9A227]/60 rounded-2xl shadow-2xl px-3.5 py-2.5 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 text-[11px] sm:text-xs font-bold min-w-0">
                <MousePointerClick className="w-4 h-4 text-[#C9A227] shrink-0" />
                <span className="leading-snug line-clamp-2">
                  {t(
                    "وضع الشرح الفوري نشط — اضغط أي زر أو قسم لشرحه بأمان",
                    "Inspect Mode Active — Tap any button safely to inspect it"
                  )}
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  data-guide-ui="true"
                  onClick={() => setInspectHudCollapsed(true)}
                  className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                  title={t("تصغير الشريط", "Collapse bar")}
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  data-guide-ui="true"
                  onClick={() => setInspectMode(false)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#C9A227] hover:bg-[#B8901E] text-[#0F2933] text-xs font-extrabold cursor-pointer whitespace-nowrap shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{t("إنهاء", "Exit")}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Selected Element Explanation Card (with spotlight highlight & zero-overlap placement) */}
        {inspectedItem && (
          <div
            data-guide-ui="true"
            role="dialog"
            aria-modal="true"
            dir={isRtl ? "rtl" : "ltr"}
            className="fixed inset-0 z-[91] print:hidden no-print"
          >
            {/* Spotlight cutout around the inspected field so it stays crystal-clear */}
            <svg
              className="fixed inset-0 w-full h-full pointer-events-auto"
              width={viewport.w}
              height={viewport.h}
              onClick={() => setInspectedItem(null)}
              aria-hidden="true"
            >
              <defs>
                <mask id={`${maskId}-inspect`}>
                  <rect x="0" y="0" width={viewport.w} height={viewport.h} fill="white" />
                  {cutout && (
                    <rect
                      x={cutout.x}
                      y={cutout.y}
                      width={cutout.w}
                      height={cutout.h}
                      rx="14"
                      ry="14"
                      fill="black"
                    />
                  )}
                </mask>
              </defs>
              <rect
                x="0"
                y="0"
                width={viewport.w}
                height={viewport.h}
                fill="rgba(15, 23, 42, 0.52)"
                mask={`url(#${maskId}-inspect)`}
              />
            </svg>

            {cutout && (
              <div
                aria-hidden="true"
                style={{
                  top: `${cutout.y}px`,
                  left: `${cutout.x}px`,
                  width: `${cutout.w}px`,
                  height: `${cutout.h}px`,
                }}
                className="fixed pointer-events-none rounded-[14px] ring-2 ring-[#C9A227] shadow-[0_0_0_4px_rgba(15,118,110,0.3)]"
              />
            )}

            {minimized ? (
              <div
                data-guide-ui="true"
                onClick={(e) => e.stopPropagation()}
                style={{
                  bottom:
                    dockMode === "top" || (cutout ? cutout.y + cutout.h > viewport.h - 90 : false)
                      ? undefined
                      : "10px",
                  top:
                    dockMode === "top" || (cutout ? cutout.y + cutout.h > viewport.h - 90 : false)
                      ? "10px"
                      : undefined,
                }}
                className="fixed z-[92] left-1/2 -translate-x-1/2 w-[calc(100vw-20px)] max-w-[460px] bg-[#0F2933] text-white border border-[#C9A227]/60 rounded-2xl shadow-2xl px-3 py-2 flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <HelpCircle className="w-4 h-4 text-[#C9A227] shrink-0" />
                  <span className="text-xs font-bold truncate">{inspectedItem.title}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    data-guide-ui="true"
                    onClick={() => setMinimized(false)}
                    className="h-8 px-2.5 inline-flex items-center gap-1 rounded-lg bg-[#C9A227] text-[#0F2933] text-[11px] font-bold cursor-pointer"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>{t("عرض الشرح", "Expand")}</span>
                  </button>
                  <button
                    type="button"
                    data-guide-ui="true"
                    onClick={() => setInspectedItem(null)}
                    className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                    aria-label={t("إغلاق", "Close")}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <div
                ref={cardRef}
                data-guide-ui="true"
                style={inspectPlacement.style}
                onClick={(e) => e.stopPropagation()}
                className="fixed z-[92] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden"
              >
                <div
                  onPointerDown={beginDrag}
                  className="px-3.5 py-2.5 bg-[#0F2933] text-white flex items-center justify-between gap-2 shrink-0 cursor-grab active:cursor-grabbing touch-none select-none"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <GripHorizontal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <HelpCircle className="w-4 h-4 text-[#C9A227] shrink-0" />
                    <span className="text-xs sm:text-sm font-extrabold truncate">
                      {inspectedItem.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      data-guide-ui="true"
                      onClick={cycleDockMode}
                      className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                      title={t("نقل موضع البطاقة", "Move card")}
                    >
                      {dockMode === "top" || inspectPlacement.effectiveZone === "top" ? (
                        <ArrowDownToLine className="w-3.5 h-3.5 text-[#C9A227]" />
                      ) : (
                        <ArrowUpToLine className="w-3.5 h-3.5 text-[#C9A227]" />
                      )}
                    </button>
                    <button
                      type="button"
                      data-guide-ui="true"
                      onClick={() => setMinimized(true)}
                      className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                      title={t("تصغير البطاقة", "Minimize card")}
                    >
                      <Minimize2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      data-guide-ui="true"
                      onClick={() => setInspectedItem(null)}
                      className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                      aria-label={t("إغلاق", "Close")}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

              <div className="p-3 sm:p-3.5 space-y-2 text-xs flex-1 min-h-0 overflow-y-auto">
                {inspectedItem.item ? (
                  <>
                    <div className="space-y-0.5">
                      <div className="font-bold text-[#0F766E] dark:text-teal-400">
                        {t("الوظيفة:", "What it does:")}
                      </div>
                      <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                        {isAr ? inspectedItem.item.whatAr : inspectedItem.item.whatEn}
                      </p>
                    </div>
                    <div className="space-y-0.5">
                      <div className="font-bold text-[#0F2933] dark:text-slate-100">
                        {t("لماذا ومتى نستخدمه:", "Why & when to use it:")}
                      </div>
                      <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                        {isAr ? inspectedItem.item.whyAr : inspectedItem.item.whyEn}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 space-y-0.5">
                      <div className="font-bold text-emerald-700 dark:text-emerald-400">
                        {t("النتيجة المتوقعة:", "Expected outcome:")}
                      </div>
                      <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                        {isAr ? inspectedItem.item.resultAr : inspectedItem.item.resultEn}
                      </p>
                    </div>
                  </>
                ) : (
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-3 text-slate-700 dark:text-slate-300 leading-relaxed">
                    {t(
                      `هذا عنصر تفاعلي في الشاشة الحالية بعنوان «${inspectedItem.title}». تم اعتراض النقر عليه بأمان دون تنفيذ أي تعديل، ويمكنك سؤال المساعد الذكي للحصول على تفاصيل أدق حول استخدامه في سياسات المكتب.`,
                      `This is an interactive screen control labeled "${inspectedItem.title}". Your click was safely intercepted without modifying data. Ask WASIT Smart Assistant if you need detailed office SOP guidance for this item.`
                    )}
                  </div>
                )}
              </div>

              <div className="px-3 py-2.5 bg-slate-50 dark:bg-slate-800/90 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  data-guide-ui="true"
                  onClick={() =>
                    askAssistantAbout({
                      title: inspectedItem.title,
                      what: inspectedItem.item
                        ? isAr
                          ? inspectedItem.item.whatAr
                          : inspectedItem.item.whatEn
                        : undefined,
                      why: inspectedItem.item
                        ? isAr
                          ? inspectedItem.item.whyAr
                          : inspectedItem.item.whyEn
                        : undefined,
                    })
                  }
                  className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#C9A227]" />
                  <span>{t("اسأل المساعد الذكي", "Ask Smart Assistant")}</span>
                </button>
                <button
                  type="button"
                  data-guide-ui="true"
                  onClick={() => setInspectedItem(null)}
                  className="min-h-[34px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-[#0F2933] dark:text-slate-100 text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
                >
                  {t("مواصلة الفحص", "Keep Inspecting")}
                </button>
              </div>
            </div>
            )}
          </div>
        )}
      </>
    );
  }

  return null;
}
