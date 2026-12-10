import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Calendar, ChevronLeft, ChevronRight, Clock, X } from "lucide-react";
import { toLatinDigits } from "../../shared/latinDigits.ts";

function usePortalPopoverPosition(
  open: boolean,
  anchorRef: React.RefObject<HTMLDivElement | null>,
  popoverWidth: number,
  estimatedHeight: number
) {
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const updatePosition = useCallback(() => {
    const el = anchorRef.current;
    if (!el || typeof window === "undefined") return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const placeAbove = spaceBelow < estimatedHeight && rect.top > estimatedHeight;
    const top = placeAbove
      ? Math.max(8, rect.top - estimatedHeight - 6)
      : Math.min(window.innerHeight - estimatedHeight - 8, rect.bottom + 6);
    const maxLeft = Math.max(8, window.innerWidth - popoverWidth - 8);
    const left = Math.min(maxLeft, Math.max(8, rect.left));
    setCoords({ top, left });
  }, [anchorRef, estimatedHeight, popoverWidth]);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    window.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);
    return () => {
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [open, updatePosition]);

  return coords;
}

const EN_MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const EN_WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, "0");
}

function formatYmd(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatYmdHm(d: Date): string {
  return `${formatYmd(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function parseDateParts(raw: string): { y: number; m: number; d: number; hh: number; mm: number } {
  const clean = toLatinDigits(raw || "").trim();
  const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  if (m) {
    return {
      y: Number(m[1]),
      m: Math.min(12, Math.max(1, Number(m[2]))) - 1,
      d: Math.min(31, Math.max(1, Number(m[3]))),
      hh: m[4] !== undefined ? Math.min(23, Math.max(0, Number(m[4]))) : 9,
      mm: m[5] !== undefined ? Math.min(59, Math.max(0, Number(m[5]))) : 0,
    };
  }
  const now = new Date();
  return { y: now.getFullYear(), m: now.getMonth(), d: now.getDate(), hh: 9, mm: 0 };
}

function buildCalendarCells(year: number, month: number): Array<{ day: number; ymd: string } | null> {
  const firstDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: Array<{ day: number; ymd: string } | null> = [];
  for (let i = 0; i < firstDow; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({ day, ymd: `${year}-${pad2(month + 1)}-${pad2(day)}` });
  }
  return cells;
}

export interface LatinDateInputProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
  className?: string;
  id?: string;
  name?: string;
  min?: string;
  max?: string;
  isAr?: boolean;
}

export function LatinDateInput({
  value,
  onChange,
  disabled = false,
  required = false,
  placeholder = "YYYY-MM-DD",
  className = "",
  id,
  name,
  isAr = true,
}: LatinDateInputProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const popoverPos = usePortalPopoverPosition(open, containerRef, 256, 300);
  const normalizedVal = toLatinDigits(value || "").slice(0, 10);
  const initialParts = parseDateParts(normalizedVal);
  const [viewYear, setViewYear] = useState(initialParts.y);
  const [viewMonth, setViewMonth] = useState(initialParts.m);
  const [draft, setDraft] = useState(normalizedVal);

  useEffect(() => {
    const clean = toLatinDigits(value || "").slice(0, 10);
    setDraft(clean);
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
      const p = parseDateParts(clean);
      setViewYear(p.y);
      setViewMonth(p.m);
    }
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!popoverRef.current || !popoverRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const cells = useMemo(() => buildCalendarCells(viewYear, viewMonth), [viewYear, viewMonth]);
  const todayYmd = formatYmd(new Date());

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleTextChange = (raw: string) => {
    const clean = toLatinDigits(raw).replace(/[^0-9-]/g, "").slice(0, 10);
    setDraft(clean);
    if (clean === "" || /^\d{4}-\d{2}-\d{2}$/.test(clean)) {
      onChange(clean);
    }
  };

  return (
    <div ref={containerRef} className="relative" dir="ltr">
      <div className="relative flex items-center">
        <input
          id={id}
          name={name}
          type="text"
          lang="en"
          dir="ltr"
          inputMode="numeric"
          disabled={disabled}
          required={required}
          value={draft}
          placeholder={placeholder}
          onFocus={() => !disabled && setOpen(true)}
          onChange={(e) => handleTextChange(e.target.value)}
          className={`w-full rounded-lg border border-[#CBD5E1] bg-white ps-3 pe-14 py-2 text-xs font-mono font-semibold text-[#0F2933] tabular-nums focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15 disabled:bg-slate-100 ${className}`}
        />
        <div className="absolute right-2 flex items-center gap-1">
          {draft && !disabled && !required && (
            <button
              type="button"
              tabIndex={-1}
              onClick={() => {
                setDraft("");
                onChange("");
              }}
              className="p-0.5 text-slate-400 hover:text-rose-600"
              aria-label="Clear date"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            onClick={() => !disabled && setOpen((o) => !o)}
            className="p-0.5 text-[#0F766E] hover:text-[#115E59] disabled:opacity-40"
            aria-label="Toggle calendar"
          >
            <Calendar className="w-4 h-4" />
          </button>
        </div>
      </div>

      {open && !disabled && typeof document !== "undefined" && createPortal(
        <div
          ref={popoverRef}
          dir="ltr"
          style={{ position: "fixed", top: popoverPos.top, left: popoverPos.left, zIndex: 9999 }}
          className="w-64 rounded-xl border border-[#CBD5E1] bg-white p-3 shadow-2xl text-xs"
        >
          <div className="flex items-center justify-between mb-2">
            <button
              type="button"
              onClick={prevMonth}
              className="rounded-lg p-1 text-[#0F2933] hover:bg-teal-50 hover:text-[#0F766E]"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="font-extrabold text-[#0F2933] tabular-nums">
              {EN_MONTHS[viewMonth]} {viewYear}
            </span>
            <button
              type="button"
              onClick={nextMonth}
              className="rounded-lg p-1 text-[#0F2933] hover:bg-teal-50 hover:text-[#0F766E]"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-slate-400 mb-1">
            {EN_WEEKDAYS.map((w) => (
              <div key={w}>{w}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {cells.map((cell, idx) =>
              cell ? (
                <button
                  key={cell.ymd}
                  type="button"
                  onClick={() => {
                    setDraft(cell.ymd);
                    onChange(cell.ymd);
                    setOpen(false);
                  }}
                  className={`h-7 rounded-lg font-mono text-[11px] font-bold tabular-nums transition ${
                    normalizedVal === cell.ymd
                      ? "bg-[#0F766E] text-white"
                      : cell.ymd === todayYmd
                        ? "border border-[#C9A227] bg-amber-50 text-[#0F2933]"
                        : "text-[#0F2933] hover:bg-teal-50"
                  }`}
                >
                  {cell.day}
                </button>
              ) : (
                <div key={`empty-${idx}`} />
              )
            )}
          </div>

          <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={() => {
                const t = formatYmd(new Date());
                setDraft(t);
                onChange(t);
                setOpen(false);
              }}
              className="rounded-md bg-teal-50 px-2 py-1 text-[10px] font-bold text-[#0F766E] hover:bg-teal-100"
            >
              {isAr ? "اليوم" : "Today"}
            </button>
            <button
              type="button"
              onClick={() => {
                const d = new Date();
                d.setDate(d.getDate() + 1);
                const t = formatYmd(d);
                setDraft(t);
                onChange(t);
                setOpen(false);
              }}
              className="rounded-md bg-slate-100 px-2 py-1 text-[10px] font-bold text-[#0F2933] hover:bg-slate-200"
            >
              {isAr ? "غداً" : "Tomorrow"}
            </button>
            {!required && (
              <button
                type="button"
                onClick={() => {
                  setDraft("");
                  onChange("");
                  setOpen(false);
                }}
                className="rounded-md bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-100"
              >
                {isAr ? "مسح" : "Clear"}
              </button>
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

export interface LatinDateTimeInputProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
  className?: string;
  id?: string;
  name?: string;
  isAr?: boolean;
}

export function LatinDateTimeInput({
  value,
  onChange,
  disabled = false,
  required = false,
  placeholder = "YYYY-MM-DD HH:MM",
  className = "",
  id,
  name,
  isAr = true,
}: LatinDateTimeInputProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const popoverPos = usePortalPopoverPosition(open, containerRef, 256, 300);

  const normalizedIso = useMemo(() => {
    const clean = toLatinDigits(value || "").trim().replace(" ", "T");
    return clean.slice(0, 16);
  }, [value]);

  const parsed = useMemo(() => parseDateParts(normalizedIso), [normalizedIso]);
  const [viewYear, setViewYear] = useState(parsed.y);
  const [viewMonth, setViewMonth] = useState(parsed.m);
  const [draft, setDraft] = useState(normalizedIso.replace("T", " "));

  useEffect(() => {
    setDraft(normalizedIso.replace("T", " "));
    if (/^\d{4}-\d{2}-\d{2}/.test(normalizedIso)) {
      const p = parseDateParts(normalizedIso);
      setViewYear(p.y);
      setViewMonth(p.m);
    }
  }, [normalizedIso]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!popoverRef.current || !popoverRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const cells = useMemo(() => buildCalendarCells(viewYear, viewMonth), [viewYear, viewMonth]);
  const todayYmd = formatYmd(new Date());
  const selectedYmd = /^\d{4}-\d{2}-\d{2}/.test(normalizedIso) ? normalizedIso.slice(0, 10) : "";

  const commitParts = (ymd: string, hh: number, mm: number) => {
    const next = `${ymd}T${pad2(hh)}:${pad2(mm)}`;
    setDraft(next.replace("T", " "));
    onChange(next);
  };

  const handleTextChange = (raw: string) => {
    const clean = toLatinDigits(raw).replace(/[^0-9\-: T]/g, "").slice(0, 16);
    setDraft(clean);
    if (clean === "") {
      onChange("");
      return;
    }
    const isoCandidate = clean.replace(" ", "T");
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(isoCandidate)) {
      onChange(isoCandidate);
    }
  };

  const amPm = parsed.hh >= 12 ? "PM" : "AM";
  const hour12 = parsed.hh % 12 === 0 ? 12 : parsed.hh % 12;

  return (
    <div ref={containerRef} className="relative" dir="ltr">
      <div className="relative flex items-center">
        <input
          id={id}
          name={name}
          type="text"
          lang="en"
          dir="ltr"
          disabled={disabled}
          required={required}
          value={draft}
          placeholder={placeholder}
          onFocus={() => !disabled && setOpen(true)}
          onChange={(e) => handleTextChange(e.target.value)}
          className={`w-full rounded-lg border border-[#CBD5E1] bg-white ps-3 pe-16 py-2 text-xs font-mono font-semibold text-[#0F2933] tabular-nums focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15 disabled:bg-slate-100 ${className}`}
        />
        <div className="absolute right-2 flex items-center gap-1">
          {draft && !disabled && !required && (
            <button
              type="button"
              tabIndex={-1}
              onClick={() => {
                setDraft("");
                onChange("");
              }}
              className="p-0.5 text-slate-400 hover:text-rose-600"
              aria-label="Clear date time"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            onClick={() => !disabled && setOpen((o) => !o)}
            className="p-0.5 text-[#0F766E] hover:text-[#115E59] disabled:opacity-40"
            aria-label="Toggle date time picker"
          >
            <Calendar className="w-4 h-4" />
          </button>
        </div>
      </div>

      {open && !disabled && typeof document !== "undefined" && createPortal(
        <div
          ref={popoverRef}
          dir="ltr"
          style={{ position: "fixed", top: popoverPos.top, left: popoverPos.left, zIndex: 9999 }}
          className="w-72 rounded-xl border border-[#CBD5E1] bg-white p-3 shadow-2xl text-xs"
        >
          <div className="flex items-center justify-between mb-2">
            <button
              type="button"
              onClick={() => {
                if (viewMonth === 0) {
                  setViewYear((y) => y - 1);
                  setViewMonth(11);
                } else {
                  setViewMonth((m) => m - 1);
                }
              }}
              className="rounded-lg p-1 text-[#0F2933] hover:bg-teal-50 hover:text-[#0F766E]"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="font-extrabold text-[#0F2933] tabular-nums">
              {EN_MONTHS[viewMonth]} {viewYear}
            </span>
            <button
              type="button"
              onClick={() => {
                if (viewMonth === 11) {
                  setViewYear((y) => y + 1);
                  setViewMonth(0);
                } else {
                  setViewMonth((m) => m + 1);
                }
              }}
              className="rounded-lg p-1 text-[#0F2933] hover:bg-teal-50 hover:text-[#0F766E]"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-slate-400 mb-1">
            {EN_WEEKDAYS.map((w) => (
              <div key={w}>{w}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {cells.map((cell, idx) =>
              cell ? (
                <button
                  key={cell.ymd}
                  type="button"
                  onClick={() => commitParts(cell.ymd, parsed.hh, parsed.mm)}
                  className={`h-7 rounded-lg font-mono text-[11px] font-bold tabular-nums transition ${
                    selectedYmd === cell.ymd
                      ? "bg-[#0F766E] text-white"
                      : cell.ymd === todayYmd
                        ? "border border-[#C9A227] bg-amber-50 text-[#0F2933]"
                        : "text-[#0F2933] hover:bg-teal-50"
                  }`}
                >
                  {cell.day}
                </button>
              ) : (
                <div key={`empty-${idx}`} />
              )
            )}
          </div>

          {/* Time Selector (100% Latin 0-9 + AM/PM) */}
          <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#0F2933]">
              <Clock className="w-3.5 h-3.5 text-[#0F766E]" />
              <select
                value={parsed.hh}
                onChange={(e) => commitParts(selectedYmd || todayYmd, Number(e.target.value), parsed.mm)}
                className="rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-1.5 py-1 font-mono text-xs font-bold tabular-nums focus:border-[#0F766E] focus:outline-none"
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    {pad2(h)}
                  </option>
                ))}
              </select>
              <span className="font-mono font-bold">:</span>
              <select
                value={parsed.mm}
                onChange={(e) => commitParts(selectedYmd || todayYmd, parsed.hh, Number(e.target.value))}
                className="rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-1.5 py-1 font-mono text-xs font-bold tabular-nums focus:border-[#0F766E] focus:outline-none"
              >
                {Array.from({ length: 60 }, (_, m) => (
                  <option key={m} value={m}>
                    {pad2(m)}
                  </option>
                ))}
              </select>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600 tabular-nums">
                {pad2(hour12)}:{pad2(parsed.mm)} {amPm}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg bg-[#0F766E] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#115E59]"
            >
              OK
            </button>
          </div>

          {/* Quick Presets */}
          <div className="mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const next = formatYmdHm(new Date());
                setDraft(next.replace("T", " "));
                onChange(next);
                setOpen(false);
              }}
              className="rounded-md bg-teal-50 px-2 py-1 text-[10px] font-bold text-[#0F766E] hover:bg-teal-100"
            >
              {isAr ? "الآن" : "Now"}
            </button>
            <button
              type="button"
              onClick={() => {
                const d = new Date(Date.now() + 3600_000);
                const next = formatYmdHm(d);
                setDraft(next.replace("T", " "));
                onChange(next);
                setOpen(false);
              }}
              className="rounded-md bg-slate-100 px-2 py-1 text-[10px] font-bold text-[#0F2933] hover:bg-slate-200"
            >
              {isAr ? "بعد ساعة" : "+1 Hour"}
            </button>
            <button
              type="button"
              onClick={() => {
                const d = new Date();
                d.setDate(d.getDate() + 1);
                const next = `${formatYmd(d)}T09:00`;
                setDraft(next.replace("T", " "));
                onChange(next);
                setOpen(false);
              }}
              className="rounded-md bg-slate-100 px-2 py-1 text-[10px] font-bold text-[#0F2933] hover:bg-slate-200"
            >
              {isAr ? "غداً 09:00" : "Tomorrow 09:00"}
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

