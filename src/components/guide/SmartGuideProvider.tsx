import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ModuleVisibilityMap } from "../../shared/types.ts";
import { SECTION_LABELS, useI18n, type SectionKey } from "../../i18n.tsx";
import { canAccessSection, type NavigationFilter } from "../../lib/navFocus.ts";
import {
  GUIDE_ITEMS,
  GUIDED_JOURNEYS,
  SCREEN_TOUR_ORDER,
  type GuideItemDefinition,
  type GuidedJourney,
} from "./guideDefinitions.ts";

export interface ResolvedTourStep {
  guideId: string;
  section: SectionKey | "global";
  item: GuideItemDefinition;
  noteAr?: string;
  noteEn?: string;
}

export interface InspectedAdhocElement {
  guideId: string | null;
  title: string;
  item: GuideItemDefinition | null;
  rect: DOMRect | null;
}

interface SmartGuideContextValue {
  menuOpen: boolean;
  setMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  mode: "idle" | "tour" | "journey";
  inspectMode: boolean;
  setInspectMode: (enabled: boolean) => void;
  toggleInspectMode: () => void;
  activeTourSteps: ResolvedTourStep[];
  activeStepIndex: number;
  currentStep: ResolvedTourStep | null;
  activeJourney: GuidedJourney | null;
  targetRect: DOMRect | null;
  inspectedItem: InspectedAdhocElement | null;
  setInspectedItem: React.Dispatch<React.SetStateAction<InspectedAdhocElement | null>>;
  hoverRect: DOMRect | null;
  hoverLabel: string | null;
  startScreenTour: (sectionOverride?: SectionKey) => void;
  startJourney: (journeyId: string) => void;
  nextStep: () => void;
  prevStep: () => void;
  endGuide: () => void;
  askAssistantAbout: (params: {
    title: string;
    what?: string;
    why?: string;
    sectionLabel?: string;
  }) => void;
  availableJourneys: GuidedJourney[];
}

const SmartGuideContext = createContext<SmartGuideContextValue | null>(null);

export function useSmartGuide(): SmartGuideContextValue {
  const ctx = useContext(SmartGuideContext);
  if (!ctx) {
    throw new Error("useSmartGuide must be used inside SmartGuideProvider");
  }
  return ctx;
}

function isElementVisible(el: Element | null): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement)) return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function findVisibleGuideElement(guideId: string): HTMLElement | null {
  const matches = document.querySelectorAll(`[data-guide-id="${CSS.escape(guideId)}"]`);
  for (const node of matches) {
    if (isElementVisible(node)) return node;
  }
  return null;
}

function extractReadableLabel(el: HTMLElement, isAr: boolean): string {
  const aria = el.getAttribute("aria-label")?.trim();
  if (aria) return aria;
  const titleAttr = el.getAttribute("title")?.trim();
  if (titleAttr) return titleAttr;
  const text = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
  if (text && text.length <= 72) return text;
  if (text) return `${text.slice(0, 68)}...`;
  return isAr ? "عنصر تفاعلي في الشاشة" : "Interactive Screen Element";
}

export function SmartGuideProvider({
  activeSection,
  visibility,
  onNavigate,
  onAskAssistant,
  children,
}: {
  activeSection: SectionKey;
  visibility: ModuleVisibilityMap | null;
  onNavigate: (section: SectionKey, filter?: NavigationFilter) => void;
  onAskAssistant: (promptText: string) => void;
  children: React.ReactNode;
}) {
  const { lang, t } = useI18n();
  const isAr = lang === "ar";

  const [menuOpen, setMenuOpen] = useState(false);
  const [mode, setMode] = useState<"idle" | "tour" | "journey">("idle");
  const [inspectMode, setInspectModeState] = useState(false);
  const [activeTourSteps, setActiveTourSteps] = useState<ResolvedTourStep[]>([]);
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [activeJourney, setActiveJourney] = useState<GuidedJourney | null>(null);
  const [targetRect, setTargetRect] = useState<DOMRect | null>(null);

  const [inspectedItem, setInspectedItem] = useState<InspectedAdhocElement | null>(null);
  const [hoverRect, setHoverRect] = useState<DOMRect | null>(null);
  const [hoverLabel, setHoverLabel] = useState<string | null>(null);

  const settleCancelRef = useRef<number>(0);

  const availableJourneys = useMemo(() => {
    if (!visibility) return GUIDED_JOURNEYS;
    return GUIDED_JOURNEYS.filter((j) =>
      j.requiredSections.every((sec) => canAccessSection(visibility, sec))
    );
  }, [visibility]);

  const currentStep = useMemo(() => {
    if (mode === "idle") return null;
    return activeTourSteps[activeStepIndex] || null;
  }, [mode, activeTourSteps, activeStepIndex]);

  const endGuide = useCallback(() => {
    settleCancelRef.current += 1;
    setMode("idle");
    setActiveTourSteps([]);
    setActiveStepIndex(0);
    setActiveJourney(null);
    setTargetRect(null);
    setInspectModeState(false);
    setInspectedItem(null);
    setHoverRect(null);
    setHoverLabel(null);
    setMenuOpen(false);
  }, []);

  const setInspectMode = useCallback((enabled: boolean) => {
    if (enabled) {
      setMode("idle");
      setActiveTourSteps([]);
      setActiveStepIndex(0);
      setActiveJourney(null);
      setTargetRect(null);
      setMenuOpen(false);
      setInspectedItem(null);
      setInspectModeState(true);
    } else {
      setInspectModeState(false);
      setInspectedItem(null);
      setHoverRect(null);
      setHoverLabel(null);
    }
  }, []);

  const toggleInspectMode = useCallback(() => {
    setInspectMode(!inspectMode);
  }, [inspectMode, setInspectMode]);

  /**
   * Resolves and spotlights a target element, navigating cross-screen when needed
   * and waiting cleanly for lazy-loaded Suspense views to render.
   */
  const syncTargetForStep = useCallback(
    (step: ResolvedTourStep | null) => {
      const seq = ++settleCancelRef.current;
      if (!step) {
        setTargetRect(null);
        return;
      }

      if (step.section !== "global" && step.section !== activeSection) {
        onNavigate(step.section);
      }

      let attempts = 0;
      const maxAttempts = 30; // ~2.4s max across lazy Suspense mount

      const probe = () => {
        if (seq !== settleCancelRef.current) return;
        const el = findVisibleGuideElement(step.guideId);
        if (el) {
          const initialRect = el.getBoundingClientRect();
          const vh = window.innerHeight;
          const alreadyComfortable =
            initialRect.top >= 72 &&
            initialRect.bottom <= vh - 32 &&
            initialRect.height <= vh * 0.65;

          if (!alreadyComfortable) {
            const isTallOrCompact = initialRect.height > vh * 0.34 || vh < 760;
            el.scrollIntoView({
              behavior: "smooth",
              block: isTallOrCompact ? "start" : "nearest",
              inline: "nearest",
            });
          }

          window.requestAnimationFrame(() => {
            if (seq !== settleCancelRef.current) return;
            setTargetRect(el.getBoundingClientRect());
          });
          // Re-measure cleanly while & after smooth scroll settles
          window.setTimeout(() => {
            if (seq !== settleCancelRef.current) return;
            const settled = findVisibleGuideElement(step.guideId);
            if (settled) setTargetRect(settled.getBoundingClientRect());
          }, 260);
          window.setTimeout(() => {
            if (seq !== settleCancelRef.current) return;
            const settled = findVisibleGuideElement(step.guideId);
            if (settled) setTargetRect(settled.getBoundingClientRect());
          }, 500);
          return;
        }
        attempts += 1;
        if (attempts < maxAttempts) {
          window.setTimeout(probe, 80);
        } else {
          // Graceful fallback: centered popover without spotlight cutout
          setTargetRect(null);
        }
      };

      window.setTimeout(probe, step.section !== "global" && step.section !== activeSection ? 140 : 40);
    },
    [activeSection, onNavigate]
  );

  // Sync rect on step changes + resize/scroll
  useEffect(() => {
    if (mode === "idle" || !currentStep) return;
    syncTargetForStep(currentStep);
  }, [mode, activeStepIndex, currentStep, syncTargetForStep]);

  useEffect(() => {
    if (mode === "idle" || !currentStep) return;
    const updatePosition = () => {
      const el = findVisibleGuideElement(currentStep.guideId);
      if (el) {
        setTargetRect(el.getBoundingClientRect());
      }
    };
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [mode, currentStep]);

  // Keep inspected adhoc element rect synced on resize/scroll
  useEffect(() => {
    if (!inspectMode || !inspectedItem?.guideId) return;
    const gId = inspectedItem.guideId;
    const syncInspected = () => {
      const el = findVisibleGuideElement(gId);
      if (el) {
        setInspectedItem((prev) => (prev ? { ...prev, rect: el.getBoundingClientRect() } : prev));
      }
    };
    window.addEventListener("resize", syncInspected);
    window.addEventListener("scroll", syncInspected, true);
    return () => {
      window.removeEventListener("resize", syncInspected);
      window.removeEventListener("scroll", syncInspected, true);
    };
  }, [inspectMode, inspectedItem?.guideId]);

  const startScreenTour = useCallback(
    (sectionOverride?: SectionKey) => {
      const targetSection = sectionOverride || activeSection;
      setMenuOpen(false);
      setInspectModeState(false);
      setInspectedItem(null);

      const candidateIds = SCREEN_TOUR_ORDER[targetSection] || [];
      // Filter to items whose DOM nodes are currently visible (handles RBAC button hiding cleanly)
      const visibleIds = candidateIds.filter((id) => Boolean(findVisibleGuideElement(id)));
      const effectiveIds =
        visibleIds.length > 0
          ? visibleIds
          : candidateIds.filter((id) => Boolean(GUIDE_ITEMS[id]));

      // Add 1 quick global shell highlight at the end if helpful
      const resolved: ResolvedTourStep[] = effectiveIds
        .map((id) => {
          const def = GUIDE_ITEMS[id];
          if (!def) return null;
          return {
            guideId: id,
            section: def.section,
            item: def,
          };
        })
        .filter((s): s is ResolvedTourStep => s !== null);

      if (resolved.length === 0) {
        // Guaranteed minimal global fallback
        const fallbackIds = ["shell-global-search", "shell-ai-assistant", "shell-notifications"];
        for (const id of fallbackIds) {
          const def = GUIDE_ITEMS[id];
          if (def && findVisibleGuideElement(id)) {
            resolved.push({ guideId: id, section: "global", item: def });
          }
        }
      }

      if (resolved.length === 0) return;
      setActiveJourney(null);
      setActiveTourSteps(resolved);
      setActiveStepIndex(0);
      setMode("tour");
    },
    [activeSection]
  );

  const startJourney = useCallback(
    (journeyId: string) => {
      const journey = GUIDED_JOURNEYS.find((j) => j.id === journeyId);
      if (!journey) return;
      setMenuOpen(false);
      setInspectModeState(false);
      setInspectedItem(null);

      const resolved: ResolvedTourStep[] = [];
      for (const st of journey.steps) {
        const def = GUIDE_ITEMS[st.guideId];
        if (!def) continue;
        resolved.push({
          guideId: st.guideId,
          section: st.section,
          item: def,
          noteAr: st.noteAr,
          noteEn: st.noteEn,
        });
      }

      if (resolved.length === 0) return;
      setActiveJourney(journey);
      setActiveTourSteps(resolved);
      setActiveStepIndex(0);
      setMode("journey");
      if (resolved[0].section !== "global" && resolved[0].section !== activeSection) {
        onNavigate(resolved[0].section);
      }
    },
    [activeSection, onNavigate]
  );

  const nextStep = useCallback(() => {
    if (activeStepIndex + 1 >= activeTourSteps.length) {
      endGuide();
      return;
    }
    setActiveStepIndex((i) => i + 1);
  }, [activeStepIndex, activeTourSteps.length, endGuide]);

  const prevStep = useCallback(() => {
    setActiveStepIndex((i) => Math.max(0, i - 1));
  }, []);

  const askAssistantAbout = useCallback(
    ({
      title,
      what,
      why,
      sectionLabel,
    }: {
      title: string;
      what?: string;
      why?: string;
      sectionLabel?: string;
    }) => {
      const secName =
        sectionLabel ||
        (isAr ? SECTION_LABELS[activeSection]?.ar : SECTION_LABELS[activeSection]?.en) ||
        activeSection;
      const prompt = isAr
        ? `أريد شرحاً عملياً مفصلاً حول «${title}» في قسم (${secName}): متى أستخدمه، وما ضوابط المكتب أو الأخطاء الشائعة التي يجب تجنبها؟${
            what ? `\n\nملخص وظيفته: ${what}` : ""
          }${why ? `\nدوره في العمل: ${why}` : ""}`
        : `Please explain in practical detail how "${title}" in (${secName}) works: when should I use it, what office policies apply, and what mistakes should I avoid?${
            what ? `\n\nSummary: ${what}` : ""
          }${why ? `\nWorkflow note: ${why}` : ""}`;

      endGuide();
      onAskAssistant(prompt);
    },
    [activeSection, endGuide, isAr, onAskAssistant]
  );

  // Capture-phase Inspect & Explain Mode listeners (blocks ALL real actions safely!)
  useEffect(() => {
    if (!inspectMode) return;

    const handlePointerMove = (e: PointerEvent) => {
      const raw = e.target as HTMLElement | null;
      if (!raw || raw.closest('[data-guide-ui="true"]')) {
        setHoverRect(null);
        setHoverLabel(null);
        return;
      }

      const tagged = raw.closest("[data-guide-id]") as HTMLElement | null;
      const candidate =
        tagged ||
        (raw.closest("button, a, select, input, textarea, [role='button'], [role='tab']") as HTMLElement | null);

      if (!candidate || !isElementVisible(candidate)) {
        setHoverRect(null);
        setHoverLabel(null);
        return;
      }

      const gId = candidate.getAttribute("data-guide-id");
      const def = gId ? GUIDE_ITEMS[gId] : null;
      setHoverRect(candidate.getBoundingClientRect());
      setHoverLabel(
        def ? (isAr ? def.titleAr : def.titleEn) : extractReadableLabel(candidate, isAr)
      );
    };

    const handleCaptureClick = (e: MouseEvent) => {
      const raw = e.target as HTMLElement | null;
      if (!raw) return;
      // Allow clicks on Smart Guide's own UI controls (cards, close, exit inspect mode, etc.)
      if (raw.closest('[data-guide-ui="true"]')) return;

      // Completely block underlying app navigation, mutations, deletes, modals, or form submits
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === "function") {
        e.stopImmediatePropagation();
      }

      const tagged = raw.closest("[data-guide-id]") as HTMLElement | null;
      const fallbackInteractive = raw.closest(
        "button, a, select, input, textarea, [role='button'], [role='tab'], section, table"
      ) as HTMLElement | null;
      const targetEl = tagged || fallbackInteractive || raw;

      const gId = targetEl.getAttribute("data-guide-id");
      const def = gId ? GUIDE_ITEMS[gId] || null : null;
      const readableTitle = def
        ? isAr
          ? def.titleAr
          : def.titleEn
        : extractReadableLabel(targetEl, isAr);

      setInspectedItem({
        guideId: gId,
        title: readableTitle,
        item: def,
        rect: isElementVisible(targetEl) ? targetEl.getBoundingClientRect() : null,
      });
    };

    const handleBlockSubmit = (e: Event) => {
      const raw = e.target as HTMLElement | null;
      if (raw && raw.closest('[data-guide-ui="true"]')) return;
      e.preventDefault();
      e.stopPropagation();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (inspectedItem) {
          setInspectedItem(null);
        } else {
          setInspectMode(false);
        }
      }
    };

    document.addEventListener("pointermove", handlePointerMove, true);
    document.addEventListener("click", handleCaptureClick, true);
    document.addEventListener("submit", handleBlockSubmit, true);
    document.addEventListener("keydown", handleKeyDown, true);

    return () => {
      document.removeEventListener("pointermove", handlePointerMove, true);
      document.removeEventListener("click", handleCaptureClick, true);
      document.removeEventListener("submit", handleBlockSubmit, true);
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [inspectMode, inspectedItem, isAr, setInspectMode]);

  // Keyboard support during Tour / Journey / Menu (Escape / Arrow keys)
  useEffect(() => {
    if (!menuOpen) return;
    const onMenuEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onMenuEsc);
    return () => window.removeEventListener("keydown", onMenuEsc);
  }, [menuOpen]);

  useEffect(() => {
    if (mode === "idle") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        endGuide();
      } else if (e.key === "ArrowRight") {
        if (isAr) prevStep();
        else nextStep();
      } else if (e.key === "ArrowLeft") {
        if (isAr) nextStep();
        else prevStep();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, isAr, nextStep, prevStep, endGuide]);

  const value = useMemo<SmartGuideContextValue>(
    () => ({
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
    }),
    [
      menuOpen,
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
      hoverRect,
      hoverLabel,
      startScreenTour,
      startJourney,
      nextStep,
      prevStep,
      endGuide,
      askAssistantAbout,
      availableJourneys,
    ]
  );

  // Touch unused `t` cleanly so strict TypeScript stays happy
  void t;

  return <SmartGuideContext.Provider value={value}>{children}</SmartGuideContext.Provider>;
}
