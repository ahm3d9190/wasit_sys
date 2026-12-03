import React, { useCallback, useEffect, useRef, useState } from "react";
import { Trash2, X } from "lucide-react";
import { WasitRobotAvatar } from "./WasitRobotAvatar.tsx";

interface FloatingAiRobotLauncherProps {
  visible: boolean;
  isRtl: boolean;
  pendingCount: number;
  t: (ar: string, en: string) => string;
  onOpenChat: () => void;
  onHide: () => void;
}

interface Point {
  x: number;
  y: number;
}

const STORAGE_POS_KEY = "wasit_ai_floating_pos_v1";
const FAB_WIDTH = 76;
const FAB_HEIGHT = 92;
const EDGE_MARGIN = 12;
const DEFAULT_OFFSET = 24;
const DRAG_THRESHOLD_PX = 6;

function clampPoint(pt: Point, vw: number, vh: number): Point {
  const maxX = Math.max(EDGE_MARGIN, vw - FAB_WIDTH - EDGE_MARGIN);
  const maxY = Math.max(EDGE_MARGIN, vh - FAB_HEIGHT - EDGE_MARGIN);
  return {
    x: Math.min(Math.max(pt.x, EDGE_MARGIN), maxX),
    y: Math.min(Math.max(pt.y, EDGE_MARGIN), maxY),
  };
}

function getDefaultPosition(isRtl: boolean): Point {
  if (typeof window === "undefined") {
    return { x: DEFAULT_OFFSET, y: DEFAULT_OFFSET };
  }
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  return clampPoint(
    {
      x: isRtl ? DEFAULT_OFFSET : vw - FAB_WIDTH - DEFAULT_OFFSET,
      y: vh - FAB_HEIGHT - DEFAULT_OFFSET,
    },
    vw,
    vh
  );
}

function loadSavedPosition(): Point | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_POS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Point>;
    if (typeof parsed.x === "number" && typeof parsed.y === "number" && Number.isFinite(parsed.x) && Number.isFinite(parsed.y)) {
      return clampPoint({ x: parsed.x, y: parsed.y }, window.innerWidth, window.innerHeight);
    }
  } catch {
    // Ignore invalid storage entries
  }
  return null;
}

export const FloatingAiRobotLauncher: React.FC<FloatingAiRobotLauncherProps> = ({
  visible,
  isRtl,
  pendingCount,
  t,
  onOpenChat,
  onHide,
}) => {
  const [customPos, setCustomPos] = useState<Point | null>(() => loadSavedPosition());
  const [dragPos, setDragPos] = useState<Point | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isOverTrash, setIsOverTrash] = useState(false);
  const [viewportTick, setViewportTick] = useState(0);

  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const pointerStateRef = useRef<{
    pointerId: number | null;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    hasMoved: boolean;
    latestPos: Point;
    overTrash: boolean;
  }>({
    pointerId: null,
    startClientX: 0,
    startClientY: 0,
    originX: 0,
    originY: 0,
    hasMoved: false,
    latestPos: { x: DEFAULT_OFFSET, y: DEFAULT_OFFSET },
    overTrash: false,
  });
  const suppressClickRef = useRef(false);

  // Re-clamp position smoothly on window resize, orientation rotation, or visual viewport changes
  useEffect(() => {
    const getViewportSize = () => ({
      vw: window.visualViewport?.width || window.innerWidth,
      vh: window.visualViewport?.height || window.innerHeight,
    });
    const handleResize = () => {
      const { vw, vh } = getViewportSize();
      setViewportTick((n) => n + 1);
      setCustomPos((prev) => (prev ? clampPoint(prev, vw, vh) : null));
    };
    window.addEventListener("resize", handleResize);
    window.addEventListener("orientationchange", handleResize);
    window.visualViewport?.addEventListener("resize", handleResize);
    return () => {
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("orientationchange", handleResize);
      window.visualViewport?.removeEventListener("resize", handleResize);
    };
  }, []);

  // Reset transient drag state if launcher becomes hidden externally (e.g., drawer opened)
  useEffect(() => {
    if (!visible) {
      setIsDragging(false);
      setIsOverTrash(false);
      setDragPos(null);
      pointerStateRef.current.pointerId = null;
      pointerStateRef.current.hasMoved = false;
    }
  }, [visible]);

  const checkOverTrash = useCallback((pt: Point): boolean => {
    const vw = window.visualViewport?.width || window.innerWidth;
    const vh = window.visualViewport?.height || window.innerHeight;
    const robotCenterX = pt.x + FAB_WIDTH / 2;
    const robotCenterY = pt.y + FAB_HEIGHT / 2;
    const trashCenterX = vw / 2;
    const trashCenterY = vh - 60;
    const distToTrash = Math.hypot(
      robotCenterX - trashCenterX,
      robotCenterY - trashCenterY
    );
    // Activate when dropped directly onto the centered trash icon OR dragged down into the bottom red strip
    return distToTrash <= 96 || robotCenterY >= vh - 92;
  }, []);

  const currentPos: Point = (() => {
    void viewportTick;
    const vw = typeof window !== "undefined" ? (window.visualViewport?.width || window.innerWidth) : 1024;
    const vh = typeof window !== "undefined" ? (window.visualViewport?.height || window.innerHeight) : 768;
    if (dragPos) return clampPoint(dragPos, vw, vh);
    if (customPos) return clampPoint(customPos, vw, vh);
    return getDefaultPosition(isRtl);
  })();

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const startOrigin: Point = { x: rect.left, y: rect.top };

    pointerStateRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: startOrigin.x,
      originY: startOrigin.y,
      hasMoved: false,
      latestPos: startOrigin,
      overTrash: false,
    };
    suppressClickRef.current = false;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Safe fallback if pointer capture is unavailable
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = pointerStateRef.current;
    if (st.pointerId !== e.pointerId) return;

    const dx = e.clientX - st.startClientX;
    const dy = e.clientY - st.startClientY;

    if (!st.hasMoved) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      st.hasMoved = true;
      suppressClickRef.current = true;
      setIsDragging(true);
    }

    const nextPos = clampPoint(
      { x: st.originX + dx, y: st.originY + dy },
      window.innerWidth,
      window.innerHeight
    );
    st.latestPos = nextPos;
    setDragPos(nextPos);

    const over = checkOverTrash(nextPos);
    if (over !== st.overTrash) {
      st.overTrash = over;
      setIsOverTrash(over);
    }
  };

  const finishPointerInteraction = (
    e: React.PointerEvent<HTMLButtonElement>,
    cancelled: boolean
  ) => {
    const st = pointerStateRef.current;
    if (st.pointerId !== e.pointerId) return;

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }

    const didMove = st.hasMoved;
    const droppedInTrash = !cancelled && didMove && st.overTrash;
    const finalPos = st.latestPos;

    st.pointerId = null;
    st.hasMoved = false;
    st.overTrash = false;

    setIsDragging(false);
    setIsOverTrash(false);
    setDragPos(null);

    if (droppedInTrash) {
      // Reset saved custom coordinates so restoring brings the robot back neatly in its default resting corner
      setCustomPos(null);
      try {
        window.localStorage.removeItem(STORAGE_POS_KEY);
      } catch {
        // Ignore storage errors
      }
      onHide();
      return;
    }

    if (didMove && !cancelled) {
      setCustomPos(finalPos);
      try {
        window.localStorage.setItem(STORAGE_POS_KEY, JSON.stringify(finalPos));
      } catch {
        // Ignore storage errors
      }
    }
  };

  const handleClick = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    onOpenChat();
  };

  if (!visible) return null;

  return (
    <>
      {/* Bottom Trash Drop Zone with soft red shadow glow (shown while dragging) */}
      {isDragging && (
        <div
          aria-hidden="true"
          className={`fixed inset-x-0 bottom-0 z-40 h-40 pointer-events-none flex flex-col items-center justify-end pb-5 transition-all duration-200 print:hidden no-print ${
            isOverTrash
              ? "bg-gradient-to-t from-red-500/32 via-red-500/14 to-transparent"
              : "bg-gradient-to-t from-red-500/18 via-red-400/7 to-transparent"
          }`}
        >
          <div
            className={`w-14 h-14 rounded-full flex items-center justify-center border-2 transition-all duration-200 ${
              isOverTrash
                ? "scale-120 bg-red-500 border-red-400 text-white shadow-[0_0_38px_12px_rgba(239,68,68,0.42),0_10px_28px_rgba(220,38,38,0.34)]"
                : "scale-100 bg-white/95 border-red-300/90 text-red-500 shadow-[0_0_26px_6px_rgba(239,68,68,0.22),0_8px_20px_rgba(239,68,68,0.16)]"
            }`}
          >
            <Trash2 className="w-6 h-6" />
          </div>
          <span
            className={`mt-2 px-3 py-0.5 rounded-full text-[11px] font-bold transition-all duration-200 shadow-sm ${
              isOverTrash
                ? "bg-red-500 text-white"
                : "bg-white/90 text-red-600 border border-red-200/80"
            }`}
          >
            {isOverTrash
              ? t("أفلت لإخفاء المساعد", "Release to hide")
              : t("اسحب إلى الأسفل للإخفاء", "Drag down to hide")}
          </span>
        </div>
      )}

      {/* Draggable Background-Free Floating WASIT AI Robot */}
      <div
        style={{
          left: `${currentPos.x}px`,
          top: `${currentPos.y}px`,
        }}
        className={`fixed group flex flex-col items-center justify-center select-none print:hidden no-print ${
          isDragging ? "z-50" : "z-40"
        }`}
      >
        {/* Subtle hover quick-hide button (persists via localStorage) */}
        {!isDragging && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onHide();
            }}
            className="absolute -top-1 -start-1 z-30 w-5 h-5 rounded-full bg-[#17243A]/90 hover:bg-rose-600 text-white border border-white/80 shadow-sm flex items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-all duration-150 cursor-pointer"
            title={t("إخفاء المساعد العائم", "Hide floating assistant")}
            aria-label={t("إخفاء المساعد العائم", "Hide floating assistant")}
          >
            <X className="w-3 h-3" />
          </button>
        )}

        <button
          ref={buttonRef}
          type="button"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => finishPointerInteraction(e, false)}
          onPointerCancel={(e) => finishPointerInteraction(e, true)}
          onClick={handleClick}
          className={`flex flex-col items-center justify-center bg-transparent border-0 p-0 shadow-none outline-none focus-visible:outline-none select-none touch-none ${
            isDragging ? "cursor-grabbing" : "cursor-grab"
          }`}
          title={t(
            "مساعد وسيط الذكي — اضغط للفتح أو اسحب للتحريك (Alt+A)",
            "WASIT AI Assistant — click to open or drag to move (Alt+A)"
          )}
          aria-label={t("فتح مساعد وسيط الذكي", "Open WASIT AI Assistant")}
        >
          <div
            className={`relative flex items-center justify-center w-[76px] h-[82px] transition-transform duration-200 ease-out ${
              isOverTrash
                ? "scale-75 opacity-85"
                : isDragging
                  ? "scale-105"
                  : "group-hover:scale-110 group-active:scale-95"
            }`}
          >
            {/* Circular hover shadow aura in system colors (or soft red when over trash) */}
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 m-auto w-[78px] h-[78px] rounded-full transition-all duration-300 ease-out ${
                isOverTrash
                  ? "opacity-100 scale-105 bg-[radial-gradient(circle,rgba(239,68,68,0.38)_0%,rgba(239,68,68,0.16)_58%,transparent_76%)] shadow-[0_0_28px_8px_rgba(239,68,68,0.38)]"
                  : "opacity-0 scale-75 group-hover:opacity-100 group-hover:scale-100 group-focus-visible:opacity-100 group-focus-visible:scale-100 bg-[radial-gradient(circle,rgba(22,125,131,0.36)_0%,rgba(23,36,58,0.24)_58%,transparent_76%)] shadow-[0_0_28px_6px_rgba(22,125,131,0.42),0_10px_24px_rgba(23,36,58,0.32)]"
              }`}
            />
            <WasitRobotAvatar
              variant="cutout"
              alt={t("مساعد وسيط الذكي", "WASIT AI")}
              className={`relative z-10 w-[72px] h-[78px] pointer-events-none transition-all duration-300 ${
                isDragging
                  ? isOverTrash
                    ? "drop-shadow-[0_8px_16px_rgba(239,68,68,0.48)]"
                    : "drop-shadow-[0_12px_20px_rgba(23,36,58,0.32)]"
                  : "wasit-robot-float drop-shadow-[0_6px_10px_rgba(23,36,58,0.22)] group-hover:drop-shadow-[0_10px_18px_rgba(22,125,131,0.45)]"
              }`}
            />
            {pendingCount > 0 && !isDragging && (
              <span className="absolute -top-0.5 -end-0.5 z-20 min-w-[20px] h-[20px] px-1 rounded-full bg-[#D69A36] text-[#17243A] text-[10px] font-bold font-mono flex items-center justify-center shadow-md pointer-events-none">
                {pendingCount}
              </span>
            )}
          </div>
          {/* Subtle floating ground shadow dot synced with robot levitation (hidden while dragging) */}
          <span
            aria-hidden="true"
            className={`pointer-events-none mt-0.5 h-2 w-10 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(22,125,131,0.55)_0%,rgba(23,36,58,0.28)_55%,transparent_100%)] blur-[1.5px] transition-all duration-200 ${
              isDragging ? "opacity-0 scale-50" : "wasit-robot-shadow group-hover:w-12"
            }`}
          />
        </button>
      </div>
    </>
  );
};
