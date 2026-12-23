import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface ActiveTooltip {
  text: string;
  anchorRect: DOMRect;
  target: HTMLElement;
}

export function GlobalTooltipLayer() {
  const [active, setActive] = useState<ActiveTooltip | null>(null);
  const [coords, setCoords] = useState<{ left: number; top: number; ready: boolean }>({
    left: 0,
    top: 0,
    ready: false,
  });
  const tooltipRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const promoteNativeTitle = (el: HTMLElement): string | null => {
      const nativeTitle = el.getAttribute("title");
      if (nativeTitle && nativeTitle.trim()) {
        if (!el.getAttribute("data-tooltip")) {
          el.setAttribute("data-tooltip", nativeTitle.trim());
        }
        el.removeAttribute("title");
      }
      const tip = el.getAttribute("data-tooltip");
      return tip && tip.trim() ? tip.trim() : null;
    };

    const showForTarget = (rawTarget: EventTarget | null) => {
      if (!(rawTarget instanceof Element)) return;
      const el = rawTarget.closest("[data-tooltip], [title]") as HTMLElement | null;
      if (!el) return;
      const text = promoteNativeTitle(el);
      if (!text) return;
      setActive({
        text,
        anchorRect: el.getBoundingClientRect(),
        target: el,
      });
    };

    const handleMouseOver = (e: MouseEvent) => {
      showForTarget(e.target);
    };

    const handleMouseOut = (e: MouseEvent) => {
      setActive((prev) => {
        if (!prev) return null;
        const related = e.relatedTarget;
        if (related instanceof Node && prev.target.contains(related)) {
          return prev;
        }
        return null;
      });
    };

    const handleFocusIn = (e: FocusEvent) => {
      showForTarget(e.target);
    };

    const hideTooltip = () => setActive(null);

    document.addEventListener("mouseover", handleMouseOver, true);
    document.addEventListener("mouseout", handleMouseOut, true);
    document.addEventListener("focusin", handleFocusIn, true);
    document.addEventListener("focusout", hideTooltip, true);
    document.addEventListener("mousedown", hideTooltip, true);
    window.addEventListener("scroll", hideTooltip, true);
    window.addEventListener("resize", hideTooltip);

    return () => {
      document.removeEventListener("mouseover", handleMouseOver, true);
      document.removeEventListener("mouseout", handleMouseOut, true);
      document.removeEventListener("focusin", handleFocusIn, true);
      document.removeEventListener("focusout", hideTooltip, true);
      document.removeEventListener("mousedown", hideTooltip, true);
      window.removeEventListener("scroll", hideTooltip, true);
      window.removeEventListener("resize", hideTooltip);
    };
  }, []);

  useLayoutEffect(() => {
    if (!active || !tooltipRef.current) {
      setCoords((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }

    const tipRect = tooltipRef.current.getBoundingClientRect();
    const { anchorRect } = active;
    const gap = 8;
    const margin = 10;

    // Default above; flip below if too close to top of viewport (< 44px)
    const placeBelow = anchorRect.top < 44;
    const rawTop = placeBelow ? anchorRect.bottom + gap : anchorRect.top - tipRect.height - gap;
    const top = Math.max(margin, Math.min(window.innerHeight - tipRect.height - margin, rawTop));

    const centerX = anchorRect.left + anchorRect.width / 2;
    const rawLeft = centerX - tipRect.width / 2;
    const left = Math.max(margin, Math.min(window.innerWidth - tipRect.width - margin, rawLeft));

    setCoords({ left, top, ready: true });
  }, [active]);

  if (!active || typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={tooltipRef}
      role="tooltip"
      dir={document.documentElement.dir || "rtl"}
      style={{
        left: `${coords.left}px`,
        top: `${coords.top}px`,
      }}
      className={`fixed z-[9999] pointer-events-none bg-[#0f2933] text-white border border-teal-500/20 text-xs font-medium px-2.5 py-1.5 rounded-lg shadow-lg whitespace-nowrap max-w-[280px] truncate transition-opacity duration-150 ${
        coords.ready ? "opacity-100" : "opacity-0"
      }`}
    >
      {active.text}
    </div>,
    document.body
  );
}

