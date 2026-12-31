import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, Bell, CheckCircle2, Clock, ListChecks, MousePointerClick, Trash2, X } from "lucide-react";
import type { SectionKey } from "../../i18n.tsx";
import { ApiError, apiRequest } from "../../lib/api.ts";
import { toLatinDigits } from "../../shared/latinDigits.ts";
import { useBotLivingPresence } from "../../hooks/useBotLivingPresence.ts";
import { WasitRobotAvatar } from "./WasitRobotAvatar.tsx";

export const HOVER_TASKS_PREF_KEY = "wasit_ai_hover_tasks_enabled_v1";
export const HOVER_TASKS_PREF_EVENT = "wasit:bot-hover-pref";

export function readBotHoverTasksEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const val = window.localStorage.getItem(HOVER_TASKS_PREF_KEY);
    if (val === "false" || val === "0") return false;
    return true;
  } catch {
    return true;
  }
}

export function writeBotHoverTasksEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(HOVER_TASKS_PREF_KEY, enabled ? "true" : "false");
    window.dispatchEvent(new CustomEvent(HOVER_TASKS_PREF_EVENT, { detail: { enabled } }));
  } catch {
    // ignore storage errors
  }
}

export interface FloatingAiRobotLauncherProps {
  visible: boolean;
  isRtl: boolean;
  pendingCount: number;
  t: (ar: string, en: string) => string;
  onOpenChat: () => void;
  onHide: () => void;
  isOffline?: boolean;
  userName?: string;
  onNavigate?: (section: SectionKey) => void;
  onToast?: (tone: "success" | "error" | "info", message: string) => void;
}

interface Point {
  x: number;
  y: number;
}

interface BoxRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface SidebarMetrics {
  sidebarRect: DOMRect;
  navRects: DOMRect[];
  side: "right" | "left";
}

const STORAGE_POS_KEY = "wasit_ai_floating_pos_v1";
const FAB_WIDTH = 76;
const FAB_HEIGHT = 96;
const EDGE_MARGIN = 12;
const TOP_MARGIN = 12;
const MOBILE_BOTTOM_NAV_CLEARANCE = 88;
const DRAG_BOTTOM_MARGIN = 8;
const DEFAULT_OFFSET = 24;
const DRAG_THRESHOLD_PX = 6;

function getViewportSize(): { vw: number; vh: number } {
  if (typeof window === "undefined") {
    return { vw: 1024, vh: 768 };
  }
  return {
    vw: window.visualViewport?.width || window.innerWidth,
    vh: window.visualViewport?.height || window.innerHeight,
  };
}

function clampPoint(pt: Point, vw: number, vh: number, allowBottomTrashZone = false): Point {
  const bottomMargin = allowBottomTrashZone
    ? DRAG_BOTTOM_MARGIN
    : vw < 768
      ? MOBILE_BOTTOM_NAV_CLEARANCE
      : EDGE_MARGIN;
  const maxX = Math.max(EDGE_MARGIN, vw - FAB_WIDTH - EDGE_MARGIN);
  const maxY = Math.max(TOP_MARGIN, vh - FAB_HEIGHT - bottomMargin);
  return {
    x: Math.min(Math.max(pt.x, EDGE_MARGIN), maxX),
    y: Math.min(Math.max(pt.y, TOP_MARGIN), maxY),
  };
}

function getDesktopSidebarMetrics(vw: number): SidebarMetrics | null {
  if (typeof document === "undefined") return null;
  const aside = document.querySelector<HTMLElement>("[data-wasit-sidebar]");
  if (!aside) return null;
  const sidebarRect = aside.getBoundingClientRect();
  if (sidebarRect.width <= 0 || sidebarRect.height <= 0) return null;

  const navNodes = aside.querySelectorAll<HTMLElement>(".wasit-sidebar-nav-item, nav button, nav a");
  const navRects: DOMRect[] = [];
  navNodes.forEach((node) => {
    const r = node.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) navRects.push(r);
  });

  const side: "right" | "left" = sidebarRect.left + sidebarRect.width / 2 > vw / 2 ? "right" : "left";
  return { sidebarRect, navRects, side };
}

function boxOverlapsRect(box: BoxRect, rect: DOMRect, pad = 2): boolean {
  return (
    box.left < rect.right + pad &&
    box.right > rect.left - pad &&
    box.top < rect.bottom + pad &&
    box.bottom > rect.top - pad
  );
}

function pointInBox(px: number, py: number, box: BoxRect, pad = 0): boolean {
  return (
    px >= box.left - pad &&
    px <= box.right + pad &&
    py >= box.top - pad &&
    py <= box.bottom + pad
  );
}

function clampOutsideSidebar(pt: Point, vw: number, vh: number, sidebar: SidebarMetrics | null): Point {
  const clamped = clampPoint(pt, vw, vh, false);
  if (!sidebar) return clamped;

  const box: BoxRect = {
    left: clamped.x,
    top: clamped.y,
    right: clamped.x + FAB_WIDTH,
    bottom: clamped.y + FAB_HEIGHT,
  };
  if (!boxOverlapsRect(box, sidebar.sidebarRect, 4)) {
    return clamped;
  }

  const pushedX =
    sidebar.side === "right"
      ? Math.max(EDGE_MARGIN, sidebar.sidebarRect.left - FAB_WIDTH - 14)
      : Math.min(vw - FAB_WIDTH - EDGE_MARGIN, sidebar.sidebarRect.right + 14);

  return clampPoint({ x: pushedX, y: clamped.y }, vw, vh, false);
}

function getDefaultPosition(isRtl: boolean): Point {
  const { vw, vh } = getViewportSize();
  const sidebar = getDesktopSidebarMetrics(vw);
  const raw: Point = {
    x: isRtl ? DEFAULT_OFFSET : vw - FAB_WIDTH - DEFAULT_OFFSET,
    y: vh - FAB_HEIGHT - (vw < 768 ? MOBILE_BOTTOM_NAV_CLEARANCE : DEFAULT_OFFSET),
  };
  return clampOutsideSidebar(raw, vw, vh, sidebar);
}

function loadSavedPosition(): Point | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_POS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Point>;
    if (
      typeof parsed.x === "number" &&
      typeof parsed.y === "number" &&
      Number.isFinite(parsed.x) &&
      Number.isFinite(parsed.y)
    ) {
      const { vw, vh } = getViewportSize();
      return clampPoint({ x: parsed.x, y: parsed.y }, vw, vh, false);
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
  isOffline,
  userName,
  onNavigate,
  onToast,
}) => {
  const [browserOffline, setBrowserOffline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );
  const effectiveOffline = isOffline ?? browserOffline;

  const { presence, activeTickerItems, dismissTicker, refresh } = useBotLivingPresence(
    visible,
    effectiveOffline
  );

  const [customPos, setCustomPos] = useState<Point | null>(() => loadSavedPosition());
  const [dragPos, setDragPos] = useState<Point | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isOverTrash, setIsOverTrash] = useState(false);
  const [isNudged, setIsNudged] = useState(false);
  const [altPressed, setAltPressed] = useState(false);
  const [tickerIdx, setTickerIdx] = useState(0);
  const [layoutTick, setLayoutTick] = useState(0);
  const [isGreeting, setIsGreeting] = useState<boolean>(visible);
  const [isHovered, setIsHovered] = useState(false);
  const [hoverTasksEnabled, setHoverTasksEnabled] = useState<boolean>(() =>
    readBotHoverTasksEnabled()
  );
  const [tasksPopoverOpen, setTasksPopoverOpen] = useState(false);
  const [confirmTaskId, setConfirmTaskId] = useState<string | null>(null);
  const [completingTaskId, setCompletingTaskId] = useState<string | null>(null);

  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const launcherRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const hoverCloseTimerRef = useRef<number | null>(null);
  const pointerStateRef = useRef<{
    pointerId: number | null;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    hasMoved: boolean;
    latestPos: Point;
    overTrash: boolean;
    altHeld: boolean;
  }>({
    pointerId: null,
    startClientX: 0,
    startClientY: 0,
    originX: 0,
    originY: 0,
    hasMoved: false,
    latestPos: { x: DEFAULT_OFFSET, y: DEFAULT_OFFSET },
    overTrash: false,
    altHeld: false,
  });
  const suppressClickRef = useRef(false);

  // Brief greeting wave on visible mount, then settle into alert or idle posture
  useEffect(() => {
    if (!visible) {
      setIsGreeting(false);
      setIsHovered(false);
      setTasksPopoverOpen(false);
      setConfirmTaskId(null);
      return;
    }
    setIsGreeting(true);
    const greetTimer = window.setTimeout(() => setIsGreeting(false), 4200);
    return () => window.clearTimeout(greetTimer);
  }, [visible]);

  // Close tasks popover on outside click or Escape
  useEffect(() => {
    if (!tasksPopoverOpen) return;
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        launcherRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setTasksPopoverOpen(false);
      setConfirmTaskId(null);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setTasksPopoverOpen(false);
        setConfirmTaskId(null);
      }
    };
    document.addEventListener("mousedown", onDocDown);
    window.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      window.removeEventListener("keydown", onEsc);
    };
  }, [tasksPopoverOpen]);

  useEffect(() => {
    const syncPref = () => setHoverTasksEnabled(readBotHoverTasksEnabled());
    window.addEventListener(HOVER_TASKS_PREF_EVENT, syncPref);
    window.addEventListener("storage", syncPref);
    return () => {
      window.removeEventListener(HOVER_TASKS_PREF_EVENT, syncPref);
      window.removeEventListener("storage", syncPref);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (hoverCloseTimerRef.current) {
        window.clearTimeout(hoverCloseTimerRef.current);
      }
    };
  }, []);

  const openHoverPopover = useCallback(() => {
    if (hoverCloseTimerRef.current) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
    setIsHovered(true);
    if (hoverTasksEnabled && !isDragging && !effectiveNudgedRef.current) {
      setTasksPopoverOpen(true);
    }
  }, [hoverTasksEnabled, isDragging]);

  const scheduleClosePopover = useCallback(() => {
    if (hoverCloseTimerRef.current) {
      window.clearTimeout(hoverCloseTimerRef.current);
    }
    hoverCloseTimerRef.current = window.setTimeout(() => {
      setIsHovered(false);
      setTasksPopoverOpen(false);
      setConfirmTaskId(null);
    }, 240);
  }, []);

  const effectiveNudgedRef = useRef(false);

  const handleCompleteTask = async (taskId: string) => {
    if (completingTaskId) return;
    setCompletingTaskId(taskId);
    try {
      await apiRequest(`/bot/tasks/${taskId}/complete`, {
        method: "PATCH",
        body: {
          evidence: `تمت المتابعة والإغلاق من المساعد العائم (${userName || "الموظف"})`,
        },
      });
      setConfirmTaskId(null);
      onToast?.("success", t("تم إتمام المهمة وأرشفتها", "Task completed & archived"));
      void refresh();
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : t("تعذر إتمام المهمة حالياً", "Could not complete task right now");
      onToast?.("error", msg);
    } finally {
      setCompletingTaskId(null);
    }
  };

  // Track browser network status when isOffline prop isn't passed explicitly
  useEffect(() => {
    if (isOffline !== undefined) return;
    const syncNet = () => setBrowserOffline(typeof navigator !== "undefined" ? !navigator.onLine : false);
    window.addEventListener("online", syncNet);
    window.addEventListener("offline", syncNet);
    return () => {
      window.removeEventListener("online", syncNet);
      window.removeEventListener("offline", syncNet);
    };
  }, [isOffline]);

  // Rotate live ticker notifications gently
  useEffect(() => {
    if (activeTickerItems.length <= 1) return;
    const timer = window.setInterval(() => {
      setTickerIdx((prev) => (prev + 1) % activeTickerItems.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [activeTickerItems.length]);

  // Re-clamp position smoothly on window resize, orientation rotation, or visualViewport changes
  useEffect(() => {
    const handleResize = () => {
      const { vw, vh } = getViewportSize();
      setLayoutTick((n) => n + 1);
      setCustomPos((prev) => (prev ? clampPoint(prev, vw, vh, false) : null));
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

  // Recalculate overlap & safe bounds whenever the desktop sidebar expands/collapses
  useEffect(() => {
    if (!visible || typeof document === "undefined") return;
    const aside = document.querySelector<HTMLElement>("[data-wasit-sidebar]");
    if (!aside) return;

    const bump = () => setLayoutTick((n) => n + 1);
    const onTransitionEnd = (e: TransitionEvent) => {
      if (e.propertyName === "width" || e.propertyName === "transform") {
        bump();
      }
    };
    aside.addEventListener("transitionend", onTransitionEnd);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => bump());
      observer.observe(aside);
    }

    return () => {
      aside.removeEventListener("transitionend", onTransitionEnd);
      observer?.disconnect();
    };
  }, [visible]);

  // Restore saved/safe position when made visible again, and clear transient drag state when hidden
  useEffect(() => {
    if (visible) {
      setCustomPos(loadSavedPosition());
      setLayoutTick((n) => n + 1);
      return;
    }
    setIsDragging(false);
    setIsOverTrash(false);
    setIsNudged(false);
    setDragPos(null);
    pointerStateRef.current.pointerId = null;
    pointerStateRef.current.hasMoved = false;
  }, [visible]);

  // Track global Alt key & Escape-cancel during drag
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Alt" || e.altKey) {
        setAltPressed(true);
        setIsNudged(false);
        pointerStateRef.current.altHeld = true;
      }
      if (e.key === "Escape" && pointerStateRef.current.pointerId !== null) {
        pointerStateRef.current.pointerId = null;
        pointerStateRef.current.hasMoved = false;
        pointerStateRef.current.overTrash = false;
        setIsDragging(false);
        setIsOverTrash(false);
        setDragPos(null);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Alt" || !e.altKey) {
        setAltPressed(false);
        pointerStateRef.current.altHeld = false;
      }
    };
    const onBlur = () => {
      setAltPressed(false);
      setIsNudged(false);
      pointerStateRef.current.altHeld = false;
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  const checkOverTrash = useCallback((pt: Point): boolean => {
    const { vw, vh } = getViewportSize();
    const robotCenterX = pt.x + FAB_WIDTH / 2;
    const robotCenterY = pt.y + FAB_HEIGHT / 2;
    const trashCenterX = vw / 2;
    const trashCenterY = vh - 58;
    const distToTrash = Math.hypot(robotCenterX - trashCenterX, robotCenterY - trashCenterY);
    const inCenterStrip = Math.abs(robotCenterX - trashCenterX) <= 125 && robotCenterY >= vh - 90;
    return distToTrash <= 92 || inCenterStrip;
  }, []);

  const { vw, vh } = getViewportSize();
  void layoutTick;
  const sidebarMetrics = getDesktopSidebarMetrics(vw);

  const basePos: Point = (() => {
    if (customPos) return clampPoint(customPos, vw, vh, false);
    return getDefaultPosition(isRtl);
  })();

  const currentPos: Point = dragPos ? clampPoint(dragPos, vw, vh, true) : basePos;

  const baseBox: BoxRect = {
    left: basePos.x,
    top: basePos.y,
    right: basePos.x + FAB_WIDTH,
    bottom: basePos.y + FAB_HEIGHT,
  };

  const overlappingNavRects = sidebarMetrics
    ? sidebarMetrics.navRects.filter((r) => boxOverlapsRect(baseBox, r, 4))
    : [];
  const overlapsSidebar =
    Boolean(sidebarMetrics) &&
    (overlappingNavRects.length > 0 || boxOverlapsRect(baseBox, sidebarMetrics!.sidebarRect, 2));

  const nudgeOffsetX = (() => {
    if (!sidebarMetrics || !overlapsSidebar) return 0;
    const targetX =
      sidebarMetrics.side === "right"
        ? Math.max(EDGE_MARGIN, sidebarMetrics.sidebarRect.left - FAB_WIDTH - 14)
        : Math.min(vw - FAB_WIDTH - EDGE_MARGIN, sidebarMetrics.sidebarRect.right + 14);
    return targetX - basePos.x;
  })();

  // Sidebar Hover Nudge: when overlapping sidebar items, dodge on hover without mutating saved position
  useEffect(() => {
    if (!visible || isDragging || !overlapsSidebar) {
      setIsNudged(false);
      return;
    }

    const handleWindowPointerMove = (e: PointerEvent) => {
      if (e.altKey || altPressed) {
        setIsNudged(false);
        return;
      }
      const inBaseSpot = pointInBox(e.clientX, e.clientY, baseBox, 10);
      const inOverlappingNav = overlappingNavRects.some((r) =>
        pointInBox(e.clientX, e.clientY, r, 4)
      );
      setIsNudged(inBaseSpot || inOverlappingNav);
    };

    const handleDocLeave = () => setIsNudged(false);

    window.addEventListener("pointermove", handleWindowPointerMove, { passive: true });
    document.addEventListener("mouseleave", handleDocLeave);
    return () => {
      window.removeEventListener("pointermove", handleWindowPointerMove);
      document.removeEventListener("mouseleave", handleDocLeave);
    };
  }, [
    visible,
    isDragging,
    overlapsSidebar,
    altPressed,
    baseBox.left,
    baseBox.top,
    baseBox.right,
    baseBox.bottom,
    overlappingNavRects.length,
  ]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;

    const startOrigin: Point = { x: currentPos.x, y: currentPos.y };

    pointerStateRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: startOrigin.x,
      originY: startOrigin.y,
      hasMoved: false,
      latestPos: startOrigin,
      overTrash: false,
      altHeld: e.altKey || altPressed,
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

    if (e.altKey) {
      st.altHeld = true;
      if (!altPressed) setAltPressed(true);
    }

    const dx = e.clientX - st.startClientX;
    const dy = e.clientY - st.startClientY;

    if (!st.hasMoved) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      st.hasMoved = true;
      suppressClickRef.current = true;
      setIsNudged(false);
      setIsDragging(true);
    }

    const { vw: curVw, vh: curVh } = getViewportSize();
    const nextPos = clampPoint(
      { x: st.originX + dx, y: st.originY + dy },
      curVw,
      curVh,
      true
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
    const altUsed = st.altHeld || e.altKey || altPressed;
    const rawFinalPos = st.latestPos;

    st.pointerId = null;
    st.hasMoved = false;
    st.overTrash = false;
    st.altHeld = false;

    setIsDragging(false);
    setIsOverTrash(false);
    setDragPos(null);

    if (droppedInTrash) {
      // Hide ONLY the floating launcher while preserving saved coordinates & all background services
      onHide();
      return;
    }

    if (didMove && !cancelled) {
      const { vw: curVw, vh: curVh } = getViewportSize();
      const latestSidebar = getDesktopSidebarMetrics(curVw);
      const finalPos = altUsed
        ? clampPoint(rawFinalPos, curVw, curVh, false)
        : clampOutsideSidebar(rawFinalPos, curVw, curVh, latestSidebar);
      setCustomPos(finalPos);
      setLayoutTick((n) => n + 1);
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

  const badgeCount = Math.max(
    pendingCount,
    (presence?.overdueCount || 0) + (presence?.pendingCount || 0)
  );
  const hasOverdue = (presence?.overdueCount || 0) > 0;
  const tasksList = presence?.tasks || [];
  const remindersList = presence?.reminders || [];
  const totalActionable = tasksList.length + remindersList.length;
  const currentTicker =
    activeTickerItems[tickerIdx % Math.max(1, activeTickerItems.length)] || null;
  const effectiveNudged = isNudged && !isDragging && !altPressed && nudgeOffsetX !== 0;
  effectiveNudgedRef.current = effectiveNudged;
  const placeTickerOnRight = currentPos.x + FAB_WIDTH / 2 < vw / 2;

  const robotMood = isOverTrash
    ? "danger"
    : isDragging
      ? "dragging"
      : isGreeting
        ? "greeting"
        : badgeCount > 0
          ? "alert"
          : isHovered
            ? "hover"
            : "idle";
  const alertArmSide: "left" | "right" = isRtl ? "left" : "right";

  // Viewport-clamped popover coordinates (kept outside transformed robot wrapper so `fixed` aligns to viewport)
  const popoverWidth = Math.min(312, Math.max(248, vw - 24));
  const popoverLeft = Math.min(
    Math.max(12, currentPos.x + FAB_WIDTH / 2 - popoverWidth / 2),
    Math.max(12, vw - popoverWidth - 12)
  );
  const placePopoverAbove = currentPos.y > vh * 0.44;
  const popoverMaxHeight = placePopoverAbove
    ? Math.min(340, Math.max(170, currentPos.y - 24))
    : Math.min(340, Math.max(170, vh - (currentPos.y + FAB_HEIGHT) - 28));

  const validSectionKeys: SectionKey[] = [
    "dashboard",
    "office",
    "candidates",
    "customers",
    "requests",
    "matching",
    "interviews",
    "procedures",
    "finance",
    "reports",
    "settings",
    "recycleBin",
    "support",
    "notifications",
  ];

  const handleJumpSection = (sec?: string | null) => {
    if (sec && validSectionKeys.includes(sec as SectionKey) && onNavigate) {
      onNavigate(sec as SectionKey);
      setTasksPopoverOpen(false);
      return;
    }
    setTasksPopoverOpen(false);
    onOpenChat();
  };

  return (
    <>
      {/* Bottom-Center Drag-to-Remove Trash Zone (shown only while dragging) */}
      {isDragging && (
        <div
          aria-hidden="true"
          data-testid="floating-bot-trash-zone"
          className={`fixed inset-x-0 bottom-0 z-40 h-40 pointer-events-none flex flex-col items-center justify-end pb-5 transition-all duration-200 motion-reduce:transition-none print:hidden no-print ${
            isOverTrash
              ? "bg-gradient-to-t from-rose-500/26 via-rose-500/12 to-transparent"
              : "bg-gradient-to-t from-rose-500/14 via-rose-400/5 to-transparent"
          }`}
        >
          <div
            className={`w-14 h-14 rounded-full flex items-center justify-center border-2 transition-all duration-200 motion-reduce:transition-none ${
              isOverTrash
                ? "scale-110 bg-rose-600/95 border-rose-300 text-white shadow-[0_8px_28px_rgba(225,29,72,0.34)]"
                : "scale-100 bg-white/95 border-rose-300/85 text-rose-500 shadow-[0_6px_22px_rgba(225,29,72,0.18)]"
            }`}
          >
            <Trash2 className="w-6 h-6" />
          </div>
          <span
            className={`mt-2 px-3 py-0.5 rounded-full text-[11px] font-bold transition-all duration-200 motion-reduce:transition-none shadow-sm ${
              isOverTrash
                ? "bg-rose-600 text-white"
                : "bg-white/95 text-rose-700 border border-rose-200/80"
            }`}
          >
            {isOverTrash
              ? t("إخفاء المساعد", "Hide assistant")
              : t("اسحب هنا لإخفاء المساعد", "Drag here to hide assistant")}
          </span>
        </div>
      )}

      {/* Viewport-Clamped Tasks & Operational Reminders Popover */}
      {tasksPopoverOpen && !isDragging && !effectiveNudged && (
        <div
          ref={popoverRef}
          role="region"
          aria-label={t("مهامي وتنبيهات المساعد", "Assistant Tasks & Alerts")}
          onMouseEnter={openHoverPopover}
          onMouseLeave={scheduleClosePopover}
          style={{
            left: `${popoverLeft}px`,
            width: `${popoverWidth}px`,
            maxHeight: `${popoverMaxHeight}px`,
            ...(placePopoverAbove
              ? { bottom: `${Math.max(12, vh - currentPos.y + 8)}px` }
              : { top: `${Math.min(vh - 180, currentPos.y + FAB_HEIGHT + 12)}px` }),
          }}
          className="fixed z-45 rounded-2xl border border-[#CBD5E1] bg-white/96 backdrop-blur-md shadow-2xl flex flex-col overflow-hidden print:hidden no-print"
        >
          <div className="bg-[#17243A] text-white px-3.5 py-2.5 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <ListChecks className="w-4 h-4 text-[#7CEBFF] shrink-0" />
              <span className="text-xs font-extrabold truncate">
                {t("مهامي والتنبيهات", "My Tasks & Alerts")}
              </span>
              {badgeCount > 0 && (
                <span
                  dir="ltr"
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold font-mono tabular-nums ${
                    hasOverdue ? "bg-rose-500 text-white" : "bg-[#D69A36] text-[#17243A]"
                  }`}
                >
                  {toLatinDigits(String(badgeCount))}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const next = !hoverTasksEnabled;
                  setHoverTasksEnabled(next);
                  writeBotHoverTasksEnabled(next);
                  if (!next) {
                    setTasksPopoverOpen(false);
                  }
                  onToast?.(
                    "info",
                    next
                      ? t("تم تفعيل فتح قائمة المهام عند التمرير على البوت", "Hover tasks list enabled")
                      : t(
                          "تم إيقاف فتح قائمة المهام عند التمرير والاكتفاء بالتنبيهات الجانبية",
                          "Hover tasks list disabled — side alerts only"
                        )
                  );
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  hoverTasksEnabled
                    ? "bg-white/15 text-[#7CEBFF] hover:bg-white/25"
                    : "bg-amber-400/20 text-amber-200 hover:bg-amber-400/30"
                }`}
                title={
                  hoverTasksEnabled
                    ? t("إيقاف فتح القائمة تلقائياً عند التمرير", "Disable auto-open on hover")
                    : t("تفعيل فتح القائمة تلقائياً عند التمرير", "Enable auto-open on hover")
                }
              >
                <MousePointerClick className="w-3 h-3 shrink-0" />
                <span>{hoverTasksEnabled ? t("التمرير: مفعّل", "Hover: On") : t("التمرير: متوقف", "Hover: Off")}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTasksPopoverOpen(false);
                  onOpenChat();
                }}
                className="px-2 py-1 rounded-lg bg-[#167D83] hover:bg-[#12666B] text-white text-[10px] font-bold cursor-pointer whitespace-nowrap"
              >
                {t("فتح المساعد", "Open Chat")}
              </button>
              <button
                type="button"
                onClick={() => setTasksPopoverOpen(false)}
                className="p-1 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                aria-label={t("إغلاق", "Close")}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="p-2.5 overflow-y-auto space-y-2 text-xs">
            {effectiveOffline ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                {t("الوضع المحلي نشط — افتح المساعد للاستعلام المباشر.", "Offline local mode — open assistant for local queries.")}
              </div>
            ) : totalActionable === 0 ? (
              <div className="py-5 text-center space-y-1">
                <CheckCircle2 className="w-6 h-6 text-[#0F766E] mx-auto opacity-80" />
                <div className="text-xs font-bold text-[#0F2933]">
                  {t("لا توجد مهام أو تنبيهات متأخرة", "No pending tasks or alerts")}
                </div>
                <div className="text-[11px] text-slate-500">
                  {t("أنت على اطلاع كامل — اضغط على الروبوت لبدء محادثة.", "All caught up — tap robot to chat.")}
                </div>
              </div>
            ) : (
              <>
                {remindersList.slice(0, 3).map((rem) => (
                  <div
                    key={rem.id}
                    className={`rounded-xl border p-2.5 space-y-1 ${
                      rem.priority === "URGENT" || rem.priority === "HIGH"
                        ? "bg-rose-50/75 border-rose-200"
                        : "bg-teal-50/60 border-teal-200"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Bell className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                        <span className="font-bold text-[#0F2933] text-[11px] truncate">
                          {toLatinDigits(rem.titleAr)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleJumpSection(rem.targetSection)}
                        className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#0F766E] hover:underline shrink-0 cursor-pointer"
                      >
                        <span>{t("عرض", "View")}</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    </div>
                    {rem.bodyAr && (
                      <p className="text-[11px] text-slate-600 line-clamp-2 leading-relaxed">
                        {toLatinDigits(rem.bodyAr)}
                      </p>
                    )}
                  </div>
                ))}

                {tasksList.slice(0, 6).map((task) => {
                  const isOverdueTask = task.status === "OVERDUE" || task.priority === "URGENT";
                  const isConfirming = confirmTaskId === task.id;
                  const isBusy = completingTaskId === task.id;
                  return (
                    <div
                      key={task.id}
                      className={`rounded-xl border p-2.5 space-y-1.5 ${
                        isOverdueTask
                          ? "bg-amber-50/70 border-amber-200"
                          : "bg-slate-50/80 border-slate-200"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-bold text-[#0F2933] text-[11px] leading-snug">
                          {toLatinDigits(task.title)}
                        </span>
                        {task.entityCode && (
                          <span
                            dir="ltr"
                            className="font-mono text-[10px] font-bold text-[#0F766E] bg-white border border-teal-200 px-1.5 py-0.5 rounded shrink-0"
                          >
                            {toLatinDigits(task.entityCode)}
                          </span>
                        )}
                      </div>
                      {task.description && (
                        <p className="text-[11px] text-slate-600 line-clamp-2 leading-relaxed">
                          {toLatinDigits(task.description)}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                        {task.dueDate ? (
                          <span dir="ltr" className="text-[10px] font-mono text-slate-500 tabular-nums">
                            {toLatinDigits(task.dueDate.slice(0, 10))}
                          </span>
                        ) : (
                          <span />
                        )}
                        {isConfirming ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleCompleteTask(task.id)}
                              className="px-2 py-1 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-50 text-white text-[10px] font-bold cursor-pointer"
                            >
                              {isBusy ? t("جارٍ...", "Saving...") : t("تأكيد الإنهاء", "Confirm")}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmTaskId(null)}
                              className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 text-[10px] font-semibold cursor-pointer"
                            >
                              {t("إلغاء", "Cancel")}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmTaskId(task.id)}
                            className="px-2 py-1 rounded-lg bg-white border border-[#0F766E]/35 text-[#0F766E] hover:bg-[#0F766E] hover:text-white text-[10px] font-bold transition-colors cursor-pointer"
                          >
                            {t("إنهاء المهمة", "Complete")}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </>
            )}
          </div>
        </div>
      )}

      {/* Draggable Background-Free Floating WASIT AI Robot */}
      <div
        ref={launcherRef}
        data-testid="floating-bot-launcher"
        data-nudged={effectiveNudged ? "true" : "false"}
        onMouseEnter={openHoverPopover}
        onMouseLeave={scheduleClosePopover}
        onFocusCapture={openHoverPopover}
        style={{
          left: `${currentPos.x}px`,
          top: `${currentPos.y}px`,
          transform: effectiveNudged ? `translate3d(${nudgeOffsetX}px, 0, 0)` : "translate3d(0, 0, 0)",
        }}
        className={`fixed group flex flex-col items-center justify-center select-none print:hidden no-print transition-transform duration-200 ease-out motion-reduce:transition-none ${
          isDragging ? "z-50 transition-none" : "z-40"
        } ${effectiveNudged ? "pointer-events-none opacity-85" : ""}`}
      >
        {/* Live Presence Speech Bubble Pill (hidden during drag, hover-nudge, or open popover) */}
        {currentTicker && !isDragging && !effectiveNudged && !tasksPopoverOpen && (
          <div
            style={placeTickerOnRight ? { left: "calc(100% + 8px)" } : { right: "calc(100% + 8px)" }}
            className="hidden sm:flex absolute top-3 items-center gap-1.5 max-w-[235px] rounded-xl border border-[#E2E8F0] bg-white/95 backdrop-blur-sm shadow-lg px-2.5 py-1.5 text-[11px] font-semibold text-[#0F2933] z-20"
          >
            <Clock
              className={`w-3.5 h-3.5 shrink-0 ${
                currentTicker.tone === "danger"
                  ? "text-rose-600"
                  : currentTicker.tone === "warn"
                    ? "text-[#C9A227]"
                    : "text-[#0F766E]"
              }`}
            />
            <span className="truncate">{toLatinDigits(currentTicker.textAr)}</span>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                dismissTicker(currentTicker.id);
              }}
              aria-label={t("إخفاء التنبيه", "Dismiss alert")}
              className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* Quick-hide button (hover / keyboard focus) */}
        {!isDragging && !effectiveNudged && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onHide();
            }}
            className="absolute -top-1.5 -start-1.5 z-30 w-6 h-6 rounded-full bg-[#17243A]/90 hover:bg-rose-600 text-white border border-white/80 dark:border-slate-600 shadow-sm flex items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-all duration-150 motion-reduce:transition-none cursor-pointer"
            title={t("إخفاء المساعد العائم", "Hide floating assistant")}
            aria-label={t("إخفاء المساعد العائم", "Hide floating assistant")}
          >
            <X className="w-3.5 h-3.5" />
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
          className={`flex flex-col items-center justify-center bg-transparent border-0 p-0 shadow-none outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] rounded-2xl select-none touch-none ${
            isDragging ? "cursor-grabbing" : "cursor-grab"
          }`}
          title={t(
            "مساعد وسيط الذكي — اضغط للفتح، اسحب للتحريك (Alt+سحب فوق القائمة، اسحب للأسفل للإخفاء)",
            "WASIT AI Assistant — click to open, drag to move (Alt+drag over sidebar, drag down to hide)"
          )}
          aria-label={t("فتح مساعد وسيط الذكي", "Open WASIT AI Assistant")}
        >
          <div
            className={`relative flex items-center justify-center w-[76px] h-[82px] transition-transform duration-200 ease-out motion-reduce:transition-none ${
              isOverTrash
                ? "scale-75 opacity-85"
                : isDragging
                  ? "scale-105"
                  : "group-hover:scale-110 group-active:scale-95"
            }`}
          >
            {/* Circular hover shadow aura in WASIT navy/teal (or soft danger tint over trash) */}
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 m-auto w-[78px] h-[78px] rounded-full transition-all duration-300 ease-out motion-reduce:transition-none ${
                isOverTrash
                  ? "opacity-100 scale-105 bg-[radial-gradient(circle,rgba(225,29,72,0.34)_0%,rgba(225,29,72,0.14)_58%,transparent_76%)] shadow-[0_0_26px_8px_rgba(225,29,72,0.34)]"
                  : "opacity-0 scale-75 group-hover:opacity-100 group-hover:scale-100 group-focus-visible:opacity-100 group-focus-visible:scale-100 bg-[radial-gradient(circle,rgba(22,125,131,0.36)_0%,rgba(23,36,58,0.24)_58%,transparent_76%)] shadow-[0_0_28px_6px_rgba(22,125,131,0.42),0_10px_24px_rgba(23,36,58,0.32)]"
              }`}
            />
            <WasitRobotAvatar
              variant="cutout"
              animated={!isDragging}
              mood={robotMood}
              alertArmSide={alertArmSide}
              hasOverdue={hasOverdue}
              alt={t("مساعد وسيط الذكي", "WASIT AI")}
              className={`relative z-10 w-[72px] h-[78px] pointer-events-none transition-all duration-300 motion-reduce:transition-none ${
                isDragging
                  ? isOverTrash
                    ? "drop-shadow-[0_8px_16px_rgba(225,29,72,0.45)]"
                    : "drop-shadow-[0_12px_20px_rgba(23,36,58,0.32)]"
                  : "wasit-robot-float drop-shadow-[0_6px_12px_rgba(23,36,58,0.22)] group-hover:drop-shadow-[0_10px_18px_rgba(22,125,131,0.45)]"
              }`}
            />
            {badgeCount > 0 && !isDragging && (
              <span
                dir="ltr"
                className={`absolute -top-1 -end-1 z-20 min-w-[21px] h-[21px] px-1 rounded-full text-[10px] font-bold font-mono tabular-nums flex items-center justify-center shadow-md border border-white dark:border-slate-800 pointer-events-none ${
                  hasOverdue ? "bg-rose-600 text-white" : "bg-[#D69A36] text-[#17243A]"
                }`}
              >
                {toLatinDigits(String(badgeCount))}
              </span>
            )}
          </div>
          {/* Soft floating ground shadow dot synced with robot levitation (hidden while dragging) */}
          <span
            aria-hidden="true"
            className={`pointer-events-none mt-0.5 h-2 w-10 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(22,125,131,0.52)_0%,rgba(23,36,58,0.26)_55%,transparent_100%)] blur-[1.5px] transition-all duration-200 motion-reduce:transition-none ${
              isDragging ? "opacity-0 scale-50" : "wasit-robot-shadow group-hover:w-12"
            }`}
          />
        </button>

        {/* Accessible touch/mobile button to toggle Tasks & Alerts Popover */}
        {!isDragging && !effectiveNudged && (totalActionable > 0 || badgeCount > 0) && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setTasksPopoverOpen((v) => !v);
            }}
            aria-expanded={tasksPopoverOpen}
            className="mt-1 inline-flex items-center gap-1 rounded-full bg-[#17243A]/92 hover:bg-[#0F766E] text-white border border-white/85 dark:border-slate-600 shadow-md px-2.5 py-0.5 min-h-[26px] sm:min-h-[22px] text-[10px] font-bold cursor-pointer whitespace-nowrap"
          >
            <ListChecks className="w-3 h-3 text-[#7CEBFF]" />
            <span>{t("مهامي", "Tasks")}</span>
          </button>
        )}
      </div>
    </>
  );
};
