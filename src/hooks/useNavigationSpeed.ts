import { useCallback, useEffect, useRef, useState } from "react";
import { SECTION_LABELS, type SectionKey } from "../i18n.tsx";

export type NavigationSpeedTier = "ultra" | "fast" | "moderate";

export interface NavigationSpeedEntry {
  id: string;
  section: SectionKey;
  labelAr: string;
  labelEn: string;
  durationMs: number;
  recordedAt: number;
}

export interface NavigationSpeedRating {
  tier: NavigationSpeedTier;
  labelAr: string;
  labelEn: string;
  dotClass: string;
  pillClass: string;
  badgeClass: string;
  textClass: string;
}

export function getNavigationSpeedRating(durationMs: number): NavigationSpeedRating {
  if (durationMs < 50) {
    return {
      tier: "ultra",
      labelAr: "فائق السرعة",
      labelEn: "Ultra Fast",
      dotClass: "bg-emerald-500",
      pillClass:
        "border-emerald-200/90 bg-emerald-50/80 text-emerald-800 hover:bg-emerald-100/80 hover:border-emerald-300",
      badgeClass: "bg-emerald-100 text-emerald-800 border border-emerald-200/80",
      textClass: "text-emerald-700",
    };
  }
  if (durationMs < 150) {
    return {
      tier: "fast",
      labelAr: "سريع",
      labelEn: "Fast",
      dotClass: "bg-[#167D83]",
      pillClass:
        "border-[#167D83]/30 bg-[#F0F8F8] text-[#167D83] hover:bg-[#E4F4F4] hover:border-[#167D83]/50",
      badgeClass: "bg-[#E4F4F4] text-[#167D83] border border-[#167D83]/25",
      textClass: "text-[#167D83]",
    };
  }
  return {
    tier: "moderate",
    labelAr: "متوسط",
    labelEn: "Moderate",
    dotClass: "bg-[#D69A36]",
    pillClass:
      "border-[#D69A36]/45 bg-amber-50/90 text-[#9A6816] hover:bg-amber-100/80 hover:border-[#D69A36]/70",
    badgeClass: "bg-amber-100 text-[#9A6816] border border-[#D69A36]/40",
    textClass: "text-[#9A6816]",
  };
}

const MAX_HISTORY_ITEMS = 5;

function nowMs(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

/**
 * Lightweight client-side hook that measures real-time screen/module transition speed
 * via performance.now() from navigation trigger until the next browser paint frame.
 */
export function useNavigationSpeed(activeSection: SectionKey) {
  const navStartRef = useRef<number | null>(nowMs());
  const pendingSectionRef = useRef<SectionKey>(activeSection);
  const lastRecordedSectionRef = useRef<SectionKey | null>(null);
  const seqRef = useRef<number>(0);

  const [state, setState] = useState<{
    history: NavigationSpeedEntry[];
    totalMs: number;
    totalCount: number;
  }>({
    history: [],
    totalMs: 0,
    totalCount: 0,
  });

  const markNavigationStart = useCallback((targetSection: SectionKey) => {
    navStartRef.current = nowMs();
    pendingSectionRef.current = targetSection;
  }, []);

  useEffect(() => {
    const start = navStartRef.current;
    const isInitialMount = lastRecordedSectionRef.current === null;
    const isSameSectionWithoutExplicitNav =
      !isInitialMount &&
      lastRecordedSectionRef.current === activeSection &&
      start === null;

    if (isSameSectionWithoutExplicitNav) return;

    const effectiveStart = start ?? nowMs();
    let rafId1 = 0;
    let rafId2 = 0;

    rafId1 = window.requestAnimationFrame(() => {
      rafId2 = window.requestAnimationFrame(() => {
        const elapsed = Math.max(1, Math.round(nowMs() - effectiveStart));
        const meta = SECTION_LABELS[activeSection] || { ar: activeSection, en: activeSection };
        seqRef.current += 1;

        const entry: NavigationSpeedEntry = {
          id: `${activeSection}-${seqRef.current}-${Date.now()}`,
          section: activeSection,
          labelAr: meta.ar,
          labelEn: meta.en,
          durationMs: elapsed,
          recordedAt: Date.now(),
        };

        lastRecordedSectionRef.current = activeSection;
        if (pendingSectionRef.current === activeSection) {
          navStartRef.current = null;
        }

        setState((prev) => ({
          history: [entry, ...prev.history].slice(0, MAX_HISTORY_ITEMS),
          totalMs: prev.totalMs + elapsed,
          totalCount: prev.totalCount + 1,
        }));
      });
    });

    return () => {
      window.cancelAnimationFrame(rafId1);
      window.cancelAnimationFrame(rafId2);
    };
  }, [activeSection]);

  const resetHistory = useCallback(() => {
    setState({
      history: [],
      totalMs: 0,
      totalCount: 0,
    });
  }, []);

  const latest = state.history[0] ?? null;
  const averageMs =
    state.totalCount > 0 ? Math.round(state.totalMs / state.totalCount) : null;

  return {
    latest,
    history: state.history,
    averageMs,
    totalCount: state.totalCount,
    markNavigationStart,
    resetHistory,
  };
}
