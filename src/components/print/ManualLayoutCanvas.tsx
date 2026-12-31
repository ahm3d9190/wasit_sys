import React, { useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Grid,
  Move,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import {
  DEFAULT_FREE_PLACEMENTS,
  ESTIMATED_SLOT_HEIGHT_MM,
  NATIVE_SECTION_ORDER,
  PRINT_SECTION_SLOT_LABELS,
  PRINT_THEME_PRESETS,
  clampFreePlacement,
  evaluatePrintContrast,
  getPrintableAreaMm,
  restoreOriginalLayout,
  snapMm,
  type PrintFreePlacementItem,
  type PrintManualLayoutMode,
  type PrintSectionSlot,
  type PrintSnapGridMm,
  type PrintThemeConfig,
} from "../../shared/printTheme.ts";

interface ManualLayoutCanvasProps {
  theme: PrintThemeConfig;
  onChange: (updater: (cur: PrintThemeConfig) => PrintThemeConfig, scrollTarget?: string) => void;
  /** Hide certain slot rows if irrelevant to the current template (e.g., totals on a letter). */
  hiddenSlots?: PrintSectionSlot[];
  /** Optional custom Arabic labels per slot for context clarity (e.g., claim box). */
  slotLabelOverrides?: Partial<Record<PrintSectionSlot, string>>;
  /** Compact layout for side drawers/modals vs full layout for Settings Studio. */
  compact?: boolean;
  /** Show interactive color/density/contrast binding bar (default true). */
  showColorBinding?: boolean;
  /** Optional toggle to collapse/hide the canvas visually while keeping controls. */
  disabled?: boolean;
}

interface ActiveDragState {
  kind: "move" | "resize";
  slot: PrintSectionSlot;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startItem: PrintFreePlacementItem;
  mmPerPxX: number;
  mmPerPxY: number;
}

interface SnapGuide {
  axis: "x" | "y";
  posMm: number;
}

const SLOT_VISIBILITY_KEY: Partial<
  Record<PrintSectionSlot, "showMetaBar" | "showBodySummary" | "showTables" | "showVatBreakdown">
> = {
  meta: "showMetaBar",
  summary: "showBodySummary",
  tables: "showTables",
  totals: "showVatBreakdown",
};

const SLOT_SCROLL_TARGET: Record<PrintSectionSlot, string> = {
  header: "header",
  meta: "meta",
  summary: "summary",
  body: "body",
  tables: "tables",
  totals: "vat",
  footer: "footer",
};

function isSlotVisible(theme: PrintThemeConfig, slot: PrintSectionSlot): boolean {
  if (slot === "header") return !theme.visibility.hideHeader && theme.visibility.headerMode !== "hidden";
  if (slot === "footer") return theme.visibility.footerMode !== "hidden";
  const key = SLOT_VISIBILITY_KEY[slot];
  if (!key) return true;
  return Boolean(theme.visibility[key]);
}

export function ManualLayoutCanvas({
  theme,
  onChange,
  hiddenSlots = [],
  slotLabelOverrides,
  compact = false,
  showColorBinding = true,
  disabled = false,
}: ManualLayoutCanvasProps) {
  const boardRef = useRef<HTMLDivElement | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<PrintSectionSlot>("header");
  const [dragState, setDragState] = useState<ActiveDragState | null>(null);
  const [guides, setGuides] = useState<SnapGuide[]>([]);

  const area = useMemo(() => getPrintableAreaMm(theme.marginsMm), [theme.marginsMm]);
  const mode: PrintManualLayoutMode =
    theme.manualLayoutMode ?? (theme.manualLayoutEnabled ? "flow" : "original");
  const gridMm: PrintSnapGridMm = theme.snapGridMm === 2 ? 2 : 5;
  const contrast = useMemo(() => evaluatePrintContrast(theme.colors), [theme.colors]);

  const orderedSlots = useMemo(
    () => theme.sectionOrder.filter((s) => !hiddenSlots.includes(s)),
    [theme.sectionOrder, hiddenSlots]
  );

  const getPlacement = (slot: PrintSectionSlot): PrintFreePlacementItem => {
    const raw = theme.freePlacements?.[slot] ?? DEFAULT_FREE_PLACEMENTS[slot];
    return clampFreePlacement(raw, slot, theme.marginsMm);
  };

  const footerPlacement = getPlacement("footer");

  const setMode = (nextMode: PrintManualLayoutMode) => {
    if (disabled) return;
    if (nextMode === "original") {
      onChange((cur) => ({
        ...restoreOriginalLayout(cur, true),
        manualLayoutMode: "original",
        manualLayoutEnabled: false,
      }));
      return;
    }
    onChange((cur) => {
      const nextFree: Partial<Record<PrintSectionSlot, PrintFreePlacementItem>> = {
        ...(cur.freePlacements || {}),
      };
      if (nextMode === "free") {
        for (const slot of NATIVE_SECTION_ORDER) {
          if (!nextFree[slot]) {
            nextFree[slot] = clampFreePlacement(DEFAULT_FREE_PLACEMENTS[slot], slot, cur.marginsMm);
          }
        }
      }
      return {
        ...cur,
        layoutMode: "themed",
        manualLayoutEnabled: true,
        manualLayoutMode: nextMode,
        freePlacements: nextFree,
      };
    });
  };

  const toggleSlotVisibility = (slot: PrintSectionSlot) => {
    if (disabled) return;
    onChange((cur) => {
      if (slot === "header") {
        const nextHide = !cur.visibility.hideHeader;
        return {
          ...cur,
          visibility: {
            ...cur.visibility,
            hideHeader: nextHide,
            headerMode: nextHide ? "hidden" : "original",
          },
        };
      }
      if (slot === "footer") {
        const isHidden = cur.visibility.footerMode === "hidden";
        return {
          ...cur,
          visibility: {
            ...cur.visibility,
            footerMode: isHidden ? "anchored" : "hidden",
          },
        };
      }
      const key = SLOT_VISIBILITY_KEY[slot];
      if (!key) return cur;
      return {
        ...cur,
        visibility: {
          ...cur.visibility,
          [key]: !cur.visibility[key],
        },
      };
    }, SLOT_SCROLL_TARGET[slot]);
  };

  const moveSlotOrder = (slot: PrintSectionSlot, dir: -1 | 1) => {
    if (disabled) return;
    onChange((cur) => {
      const arr = [...cur.sectionOrder];
      const idx = arr.indexOf(slot);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= arr.length) return cur;
      [arr[idx], arr[target]] = [arr[target], arr[idx]];
      return {
        ...cur,
        layoutMode: "themed",
        manualLayoutEnabled: true,
        manualLayoutMode: "flow",
        sectionOrder: arr,
      };
    }, SLOT_SCROLL_TARGET[slot]);
  };

  const updatePlacement = (
    slot: PrintSectionSlot,
    patch: Partial<PrintFreePlacementItem>,
    withScrollTarget = false
  ) => {
    if (disabled) return;
    onChange((cur) => {
      const current = cur.freePlacements?.[slot] ?? DEFAULT_FREE_PLACEMENTS[slot];
      const footerY = (cur.freePlacements?.footer ?? DEFAULT_FREE_PLACEMENTS.footer).yMm;
      const clamped = clampFreePlacement({ ...current, ...patch }, slot, cur.marginsMm, {
        footerY,
        guardFooterOverlap: false,
      });
      return {
        ...cur,
        layoutMode: "themed",
        manualLayoutEnabled: true,
        manualLayoutMode: "free",
        freePlacements: {
          ...(cur.freePlacements || {}),
          [slot]: clamped,
        },
      };
    }, withScrollTarget ? SLOT_SCROLL_TARGET[slot] : undefined);
  };

  const computeSnappedWithGuides = (
    slot: PrintSectionSlot,
    rawX: number,
    rawY: number,
    widthMm: number
  ): { xMm: number; yMm: number; guides: SnapGuide[] } => {
    const activeGuides: SnapGuide[] = [];
    let x = snapMm(rawX, gridMm);
    let y = snapMm(rawY, gridMm);

    const SNAP_THRESHOLD = 3;
    const centerX = area.widthMm / 2;

    // Snap horizontal edge / center against printable page center
    if (Math.abs(x + widthMm / 2 - centerX) <= SNAP_THRESHOLD) {
      x = Math.round((centerX - widthMm / 2) * 10) / 10;
      activeGuides.push({ axis: "x", posMm: centerX });
    } else if (Math.abs(x) <= SNAP_THRESHOLD) {
      x = 0;
      activeGuides.push({ axis: "x", posMm: 0 });
    } else if (Math.abs(x + widthMm - area.widthMm) <= SNAP_THRESHOLD) {
      x = Math.max(0, area.widthMm - widthMm);
      activeGuides.push({ axis: "x", posMm: area.widthMm });
    }

    // Snap against sibling slots
    for (const other of orderedSlots) {
      if (other === slot || !isSlotVisible(theme, other)) continue;
      const o = getPlacement(other);
      const oH = ESTIMATED_SLOT_HEIGHT_MM[other] || 24;
      if (Math.abs(x - o.xMm) <= SNAP_THRESHOLD) {
        x = o.xMm;
        activeGuides.push({ axis: "x", posMm: o.xMm });
      }
      if (Math.abs(y - o.yMm) <= SNAP_THRESHOLD) {
        y = o.yMm;
        activeGuides.push({ axis: "y", posMm: o.yMm });
      } else if (Math.abs(y - (o.yMm + oH + 2)) <= SNAP_THRESHOLD) {
        y = o.yMm + oH + 2;
        activeGuides.push({ axis: "y", posMm: o.yMm + oH + 2 });
      }
    }

    return { xMm: x, yMm: y, guides: activeGuides };
  };

  const handlePointerDown = (
    e: React.PointerEvent<HTMLElement>,
    slot: PrintSectionSlot,
    kind: "move" | "resize"
  ) => {
    if (disabled || mode !== "free") return;
    const board = boardRef.current;
    if (!board) return;
    const rect = board.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic events without active pointer
    }
    setSelectedSlot(slot);
    setDragState({
      kind,
      slot,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startItem: getPlacement(slot),
      mmPerPxX: area.widthMm / rect.width,
      mmPerPxY: area.heightMm / rect.height,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    e.preventDefault();
    const dxMm = (e.clientX - dragState.startClientX) * dragState.mmPerPxX;
    const dyMm = (e.clientY - dragState.startClientY) * dragState.mmPerPxY;

    if (dragState.kind === "resize") {
      const nextWidth = snapMm(dragState.startItem.widthMm + dxMm, gridMm);
      updatePlacement(dragState.slot, { widthMm: nextWidth });
      setGuides([]);
      return;
    }

    const snapped = computeSnappedWithGuides(
      dragState.slot,
      dragState.startItem.xMm + dxMm,
      dragState.startItem.yMm + dyMm,
      dragState.startItem.widthMm
    );
    setGuides(snapped.guides);
    updatePlacement(dragState.slot, { xMm: snapped.xMm, yMm: snapped.yMm });
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const slot = dragState.slot;
    setDragState(null);
    setGuides([]);
    // Gentle scroll-to-target once drag ends
    onChange((cur) => cur, SLOT_SCROLL_TARGET[slot]);
  };

  const selectedPlacement = getPlacement(selectedSlot);
  const selectedOverlapsFooter =
    selectedSlot !== "footer" &&
    isSlotVisible(theme, "footer") &&
    selectedPlacement.yMm + Math.min(ESTIMATED_SLOT_HEIGHT_MM[selectedSlot], 18) >
      footerPlacement.yMm;

  const gridStepPctX = (gridMm / area.widthMm) * 100;
  const gridStepPctY = (gridMm / area.heightMm) * 100;

  return (
    <div className="space-y-3 text-xs" dir="rtl">
      {/* Mode Switcher: Free Canvas | Flow | Original */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5"
          role="tablist"
          aria-label="وضع التخطيط اليدوي"
        >
          {(
            [
              ["free", "الوضع الحر (سحب وإفلات)"],
              ["flow", "الوضع الانسيابي"],
              ["original", "القالب الأصلي"],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              disabled={disabled}
              role="tab"
              aria-selected={mode === val}
              onClick={() => setMode(val)}
              className={`px-2.5 py-1.5 rounded-md font-bold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                mode === val
                  ? "bg-[#167D83] text-white shadow-xs"
                  : "text-slate-600 hover:bg-white/70"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          {mode === "free" && (
            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1">
              <Grid className="w-3.5 h-3.5 text-[#167D83]" />
              <span className="text-[10.5px] text-slate-600">الشبكة:</span>
              {([2, 5] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  disabled={disabled}
                  onClick={() => onChange((cur) => ({ ...cur, snapGridMm: g }))}
                  className={`px-1.5 py-0.5 rounded text-[10.5px] font-mono font-bold cursor-pointer ${
                    gridMm === g ? "bg-[#17243A] text-white" : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {g}mm
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            disabled={disabled}
            onClick={() => setMode("original")}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#167D83]/35 bg-[#F0F8F8] text-[#167D83] font-bold hover:bg-[#E1F3F3] cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="w-3 h-3" />
            <span>مطابقة الأصلي</span>
          </button>
        </div>
      </div>

      {/* Reactive Color / Density / Contrast Strip */}
      {showColorBinding && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10.5px] font-bold text-[#17243A]">
              ربط حي بالألوان والتباين والكثافة
            </span>
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                contrast.passed
                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                  : "bg-amber-50 text-amber-800 border border-amber-200"
              }`}
            >
              تباين الرأس {contrast.headerRatio}:1
            </span>
          </div>
          <div className={`grid gap-1.5 ${compact ? "grid-cols-2" : "grid-cols-3 sm:grid-cols-6"}`}>
            <select
              disabled={disabled}
              value={theme.presetId}
              onChange={(e) => {
                const p = PRINT_THEME_PRESETS.find((x) => x.id === e.target.value);
                if (!p) return;
                onChange((cur) => ({
                  ...cur,
                  presetId: p.id,
                  colors: { ...p.colors },
                }));
              }}
              className="rounded border border-slate-200 bg-white px-1.5 py-1 text-[10.5px] col-span-2 sm:col-span-1"
            >
              {PRINT_THEME_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.labelAr}
                </option>
              ))}
            </select>
            {(
              [
                ["tableHeaderBg", "رأس الجدول"],
                ["tableZebraBg", "صف متناوب"],
                ["tableBorder", "الحدود"],
                ["accent", "التمييز"],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-center justify-between gap-1 rounded border border-slate-200 bg-white px-1.5 py-0.5 cursor-pointer"
              >
                <span className="text-[10px] text-slate-600 truncate">{label}</span>
                <input
                  type="color"
                  disabled={disabled}
                  value={theme.colors[key]}
                  onChange={(e) =>
                    onChange((cur) => ({
                      ...cur,
                      presetId: "custom",
                      colors: { ...cur.colors, [key]: e.target.value.toUpperCase() },
                    }))
                  }
                  className="w-4 h-4 rounded border-0 cursor-pointer bg-transparent p-0 shrink-0"
                />
              </label>
            ))}
            <select
              disabled={disabled}
              value={theme.density}
              onChange={(e) =>
                onChange((cur) => ({
                  ...cur,
                  density: e.target.value as PrintThemeConfig["density"],
                }))
              }
              className="rounded border border-slate-200 bg-white px-1.5 py-1 text-[10.5px]"
            >
              <option value="compact">كثافة مضغوطة</option>
              <option value="comfortable">كثافة متوازنة</option>
              <option value="spacious">كثافة واسعة</option>
            </select>
          </div>
        </div>
      )}

      {/* FREE MODE: Interactive Mouse/Touch A4 Drag-and-Drop Canvas */}
      {mode === "free" && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-[10.5px] text-slate-500">
            <span>
              اسحب أي عنصر بالماوس أو اللمس داخل حدود صفحة A4 ({area.widthMm}×{area.heightMm} مم).
            </span>
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                onChange((cur) => ({
                  ...cur,
                  freePlacements: Object.fromEntries(
                    NATIVE_SECTION_ORDER.map((s) => [
                      s,
                      clampFreePlacement(DEFAULT_FREE_PLACEMENTS[s], s, cur.marginsMm),
                    ])
                  ),
                }))
              }
              className="text-[#167D83] font-bold hover:underline cursor-pointer shrink-0"
            >
              إعادة توزيع العناصر
            </button>
          </div>

          <div
            ref={boardRef}
            data-testid="manual-layout-a4-canvas"
            className="relative mx-auto w-full rounded-lg border-2 border-slate-300 bg-white shadow-inner select-none overflow-hidden"
            style={{
              aspectRatio: `${area.widthMm} / ${area.heightMm}`,
              maxWidth: compact ? "290px" : "360px",
              backgroundImage: `linear-gradient(to right, rgba(15,118,110,0.09) 1px, transparent 1px), linear-gradient(to bottom, rgba(15,118,110,0.09) 1px, transparent 1px)`,
              backgroundSize: `${gridStepPctX}% ${gridStepPctY}%`,
              touchAction: "none",
            }}
          >
            {/* Safe Center Guide (always subtle) */}
            <div
              className="pointer-events-none absolute top-0 bottom-0 border-l border-dashed border-slate-200"
              style={{ left: "50%" }}
            />

            {/* Live Snap Alignment Guides */}
            {guides.map((g, idx) =>
              g.axis === "x" ? (
                <div
                  key={`gx-${idx}`}
                  className="pointer-events-none absolute top-0 bottom-0 w-px bg-[#0F766E] z-30"
                  style={{ left: `${(g.posMm / area.widthMm) * 100}%` }}
                />
              ) : (
                <div
                  key={`gy-${idx}`}
                  className="pointer-events-none absolute left-0 right-0 h-px bg-[#0F766E] z-30"
                  style={{ top: `${(g.posMm / area.heightMm) * 100}%` }}
                />
              )
            )}

            {/* Draggable Slot Blocks */}
            {orderedSlots.map((slot) => {
              const visible = isSlotVisible(theme, slot);
              const pos = getPlacement(slot);
              const estH = ESTIMATED_SLOT_HEIGHT_MM[slot] || 24;
              const isSelected = selectedSlot === slot;
              const label = slotLabelOverrides?.[slot] || PRINT_SECTION_SLOT_LABELS[slot].ar;

              return (
                <div
                  key={slot}
                  role="button"
                  tabIndex={0}
                  data-canvas-slot={slot}
                  onPointerDown={(e) => handlePointerDown(e, slot, "move")}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerEnd}
                  onPointerCancel={handlePointerEnd}
                  onClick={() => setSelectedSlot(slot)}
                  className={`absolute rounded border px-1.5 py-1 flex items-start justify-between gap-1 transition-shadow cursor-grab active:cursor-grabbing ${
                    !visible
                      ? "opacity-35 border-dashed border-slate-300 bg-slate-100"
                      : isSelected
                        ? "ring-2 ring-[#167D83] shadow-md"
                        : "hover:ring-1 hover:ring-[#167D83]/60 shadow-2xs"
                  }`}
                  style={{
                    left: `${(pos.xMm / area.widthMm) * 100}%`,
                    top: `${(pos.yMm / area.heightMm) * 100}%`,
                    width: `${(pos.widthMm / area.widthMm) * 100}%`,
                    height: `${(estH / area.heightMm) * 100}%`,
                    zIndex: isSelected ? 25 : pos.zIndex ?? 2,
                    borderColor:
                      slot === "header" || slot === "footer"
                        ? theme.colors.accent
                        : slot === "tables"
                          ? theme.colors.tableHeaderBg
                          : theme.colors.tableBorder,
                    backgroundColor:
                      slot === "tables"
                        ? `${theme.colors.tableHeaderBg}18`
                        : slot === "meta" || slot === "summary"
                          ? theme.colors.tableZebraBg
                          : "#FFFFFFE8",
                    touchAction: "none",
                  }}
                >
                  <div className="min-w-0 flex items-center gap-1 pointer-events-none">
                    <Move className="w-3 h-3 shrink-0" style={{ color: theme.colors.accent }} />
                    <span
                      className="text-[9.5px] font-bold truncate leading-tight"
                      style={{ color: theme.colors.headingColor }}
                    >
                      {label}
                    </span>
                  </div>
                  <span
                    className="font-mono text-[8.5px] text-slate-500 shrink-0 pointer-events-none"
                    dir="ltr"
                  >
                    {pos.xMm},{pos.yMm}
                  </span>

                  {/* Corner Width Resize Handle (Pointer & Touch) */}
                  {!disabled && (
                    <div
                      data-resize-handle={slot}
                      title="سحب لتغيير العرض"
                      onPointerDown={(e) => handlePointerDown(e, slot, "resize")}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerEnd}
                      onPointerCancel={handlePointerEnd}
                      className="absolute bottom-0.5 right-0.5 w-3.5 h-3.5 rounded-sm bg-[#167D83] border border-white shadow cursor-ew-resize"
                      style={{ touchAction: "none" }}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {selectedOverlapsFooter && (
            <div className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[10.5px] text-amber-900">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-amber-700" />
              <span>تنبيه: العنصر المحدد قريب من منطقة التذييل/الختم وقد يتداخل معها عند الطباعة.</span>
            </div>
          )}

          {/* Numeric X / Y / Width Fine-Tuning */}
          <div className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-[#17243A] text-[11px]">
                ضبط دقيق: {slotLabelOverrides?.[selectedSlot] || PRINT_SECTION_SLOT_LABELS[selectedSlot].ar}
              </span>
              <button
                type="button"
                disabled={disabled}
                onClick={() => toggleSlotVisibility(selectedSlot)}
                className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-slate-600 hover:text-[#167D83] cursor-pointer"
              >
                {isSlotVisible(theme, selectedSlot) ? (
                  <>
                    <Eye className="w-3 h-3 text-[#167D83]" />
                    <span>مرئي</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3 h-3 text-slate-400" />
                    <span>مخفي</span>
                  </>
                )}
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-0.5">
                <span className="text-[10px] text-slate-500 block">أفقي X (مم)</span>
                <input
                  type="number"
                  min={0}
                  max={area.widthMm}
                  step={gridMm}
                  disabled={disabled}
                  value={selectedPlacement.xMm}
                  onChange={(e) => updatePlacement(selectedSlot, { xMm: Number(e.target.value) })}
                  className="w-full rounded border border-slate-200 px-2 py-1 font-mono text-[11px]"
                  dir="ltr"
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] text-slate-500 block">عمودي Y (مم)</span>
                <input
                  type="number"
                  min={0}
                  max={area.heightMm}
                  step={gridMm}
                  disabled={disabled}
                  value={selectedPlacement.yMm}
                  onChange={(e) => updatePlacement(selectedSlot, { yMm: Number(e.target.value) })}
                  className="w-full rounded border border-slate-200 px-2 py-1 font-mono text-[11px]"
                  dir="ltr"
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] text-slate-500 block">العرض (مم)</span>
                <input
                  type="number"
                  min={48}
                  max={area.widthMm}
                  step={gridMm}
                  disabled={disabled}
                  value={selectedPlacement.widthMm}
                  onChange={(e) => updatePlacement(selectedSlot, { widthMm: Number(e.target.value) })}
                  className="w-full rounded border border-slate-200 px-2 py-1 font-mono text-[11px]"
                  dir="ltr"
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {/* FLOW MODE: Slot Reorder, Visibility & Spacing */}
      {mode === "flow" && (
        <div className="space-y-1.5">
          {orderedSlots.map((slot, idx) => {
            const visible = isSlotVisible(theme, slot);
            const spacing = theme.sectionSpacingMm?.[slot] ?? 0;
            const label = slotLabelOverrides?.[slot] || PRINT_SECTION_SLOT_LABELS[slot].ar;
            return (
              <div
                key={slot}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5"
                style={{
                  borderColor:
                    slot === "header" || slot === "footer"
                      ? theme.colors.accent
                      : theme.colors.tableBorder,
                  backgroundColor: visible ? theme.colors.tableZebraBg : "#F1F5F9",
                }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => toggleSlotVisibility(slot)}
                    className="p-1 rounded hover:bg-white cursor-pointer"
                    title={visible ? "إخفاء العنصر" : "إظهار العنصر"}
                  >
                    {visible ? (
                      <Eye className="w-3.5 h-3.5 text-[#167D83]" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>
                  <span
                    className={`font-semibold text-[11px] truncate ${visible ? "" : "line-through text-slate-400"}`}
                    style={{ color: visible ? theme.colors.headingColor : undefined }}
                  >
                    {label}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <label className="inline-flex items-center gap-1 text-[10px] text-slate-500">
                    <span>تباعد</span>
                    <input
                      type="number"
                      min={0}
                      max={24}
                      disabled={disabled}
                      value={spacing}
                      onChange={(e) =>
                        onChange((cur) => ({
                          ...cur,
                          layoutMode: "themed",
                          manualLayoutEnabled: true,
                          manualLayoutMode: "flow",
                          sectionSpacingMm: {
                            ...(cur.sectionSpacingMm || {}),
                            [slot]: Math.max(0, Math.min(24, Number(e.target.value) || 0)),
                          },
                        }))
                      }
                      className="w-11 rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[10px]"
                      dir="ltr"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={disabled || idx === 0}
                    onClick={() => moveSlotOrder(slot, -1)}
                    className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    aria-label="تحريك للأعلى"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={disabled || idx === orderedSlots.length - 1}
                    onClick={() => moveSlotOrder(slot, 1)}
                    className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    aria-label="تحريك للأسفل"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {mode === "original" && (
        <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-[11px] text-slate-600 leading-relaxed">
          تم ضبط المستند على <strong>مطابقة القالب الأصلي</strong> دون أي تعديل هيكلي أو ترويسات جانبية.
          اختر <strong>الوضع الحر</strong> للسحب والإفلات المباشر داخل صفحة A4 أو <strong>الوضع الانسيابي</strong> لإعادة الترتيب والتباعد.
        </div>
      )}
    </div>
  );
}
