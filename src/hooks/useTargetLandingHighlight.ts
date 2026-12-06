import { useEffect, useRef, useState } from "react";
import type { NavigationFilter } from "../lib/navFocus.ts";

/**
 * Universal in-view landing & temporary soft glow hook for cross-page navigations
 * (Dashboard KPIs, Global Search Ctrl+K, Notifications, Operational Alerts, and Deep Links).
 */
export function useTargetLandingHighlight(navFilter?: NavigationFilter | null) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [glowActive, setGlowActive] = useState(false);

  const key = [
    navFilter?.highlight || "",
    navFilter?.metric || "",
    navFilter?.status || "",
    navFilter?.role || "",
    navFilter?.stage || "",
    navFilter?.q || "",
  ].join("|");

  useEffect(() => {
    if (!key.replace(/\|/g, "")) return;
    setGlowActive(true);
    const scrollTimer = window.setTimeout(() => {
      containerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
    const glowTimer = window.setTimeout(() => {
      setGlowActive(false);
    }, 2800);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(glowTimer);
    };
  }, [key]);

  return { containerRef, glowActive };
}

