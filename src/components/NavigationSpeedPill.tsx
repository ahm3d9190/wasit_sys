import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { RotateCcw } from "lucide-react";
import {
  getNavigationSpeedRating,
  type NavigationSpeedEntry,
} from "../hooks/useNavigationSpeed.ts";

interface NavigationSpeedPillProps {
  latest: NavigationSpeedEntry | null;
  history: NavigationSpeedEntry[];
  averageMs: number | null;
  totalCount: number;
  lang: "ar" | "en";
  t: (ar: string, en: string) => string;
  onReset: () => void;
  variant?: "pill" | "sidebarIcon";
  collapsed?: boolean;
  isRtl?: boolean;
}

export const NavigationSpeedPill: React.FC<NavigationSpeedPillProps> = ({
  latest,
  history,
  averageMs,
  totalCount,
  lang,
  t,
  onReset,
  variant = "pill",
  collapsed = false,
  isRtl = lang === "ar",
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const inTrigger = containerRef.current?.contains(target);
      const inPopover = popoverRef.current?.contains(target);
      if (!inTrigger && !inPopover) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const activeRating = latest ? getNavigationSpeedRating(latest.durationMs) : null;
  const avgRating = averageMs !== null ? getNavigationSpeedRating(averageMs) : null;

  const isSidebarIcon = variant === "sidebarIcon";

  return (
    <div ref={containerRef} className={isSidebarIcon ? "relative w-full flex justify-center" : "relative shrink-0"}>
      {isSidebarIcon ? (
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label={t("مؤشر سرعة التنقل", "Navigation Speed Indicator")}
          title={
            latest && activeRating
              ? `${t("سرعة التنقل:", "Speed:")} ${latest.durationMs} ms · ${lang === "ar" ? activeRating.labelAr : activeRating.labelEn}`
              : t("مؤشر سرعة التنقل — اضغط لعرض السجل", "Navigation speed — click to view log")
          }
          className={`relative w-10 h-10 flex items-center justify-center rounded-xl transition-all duration-200 cursor-pointer border ${
            open
              ? "bg-white/15 border-white/25 text-white shadow-inner"
              : "bg-white/5 border-white/10 text-slate-200 hover:bg-white/12 hover:border-white/20 hover:text-white"
          }`}
        >
          <span aria-hidden="true" className="text-base leading-none">
            ⚡
          </span>
          <span
            aria-hidden="true"
            className={`absolute top-1.5 end-1.5 w-2 h-2 rounded-full ring-2 ring-[#0F2033] ${
              activeRating ? activeRating.dotClass : "bg-slate-400"
            }`}
          />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className={`text-xs rounded-lg border px-2.5 py-1 flex items-center gap-1.5 font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            activeRating
              ? activeRating.pillClass
              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          }`}
          aria-expanded={open}
          aria-haspopup="dialog"
          title={t(
            "مؤشر سرعة التنقل بين الشاشات — اضغط لعرض السجل",
            "Screen navigation speed — click to view log"
          )}
        >
          <span
            aria-hidden="true"
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              activeRating ? activeRating.dotClass : "bg-slate-400"
            }`}
          />
          <span aria-hidden="true" className="leading-none">
            ⚡
          </span>
          {latest && activeRating ? (
            <>
              <span dir="ltr" className="font-mono font-bold tabular-nums">
                {latest.durationMs} ms
              </span>
              <span className="opacity-45">·</span>
              <span className="hidden sm:inline">
                {lang === "ar" ? activeRating.labelAr : activeRating.labelEn}
              </span>
            </>
          ) : (
            <>
              <span dir="ltr" className="font-mono font-bold tabular-nums">
                — ms
              </span>
              <span className="hidden sm:inline opacity-75">
                · {t("جاهز", "Ready")}
              </span>
            </>
          )}
        </button>
      )}

      {open &&
        (isSidebarIcon && typeof document !== "undefined"
          ? createPortal(
              <div
                ref={popoverRef}
                role="dialog"
                dir={lang === "ar" ? "rtl" : "ltr"}
                aria-label={t("سجل سرعة التنقل بين الشاشات", "Screen Navigation Speed Log")}
                className={`win11-glass-popover w-64 max-w-[calc(100vw-24px)] fixed bottom-16 ${
                  isRtl ? "right-20" : "left-20"
                } z-[9999] overflow-hidden`}
              >
          {/* Header + Reset */}
          <div className="px-3 py-2.5 bg-slate-50/60 dark:bg-slate-800/60 border-b border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-2">
            <div className="text-[11px] font-bold text-[#17243A] dark:text-slate-100 truncate">
              {t("سجل سرعة التنقل", "Navigation Speed Log")}
            </div>
            <button
              type="button"
              onClick={onReset}
              disabled={totalCount === 0}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-rose-600 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer shrink-0"
              title={t("تصفير السجل", "Reset log")}
            >
              <RotateCcw className="w-3 h-3" />
              <span>{t("تصفير السجل", "Reset")}</span>
            </button>
          </div>

          {/* Live Current Speed + Session Average */}
          <div className="px-3 py-2.5 border-b border-slate-200/60 dark:border-slate-700/60 flex items-center justify-between gap-2 bg-white/45 dark:bg-slate-900/45">
            <div className="min-w-0">
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                {latest ? t("آخر تنقل / المتوسط", "Latest / Average") : t("متوسط سرعة التنقل", "Average Speed")}
              </div>
              {totalCount > 0 && (
                <div className="text-[10px] text-slate-400 mt-0.5">
                  {lang === "ar"
                    ? `خلال الجلسة (${totalCount} تنقل)`
                    : `This session (${totalCount} transitions)`}
                </div>
              )}
            </div>
            {averageMs !== null && avgRating ? (
              <div className="flex flex-col items-end gap-0.5 shrink-0">
                <span
                  dir="ltr"
                  className={`font-mono text-xs font-bold tabular-nums ${(activeRating || avgRating).textClass}`}
                >
                  {latest ? `${latest.durationMs} ms` : `${averageMs} ms`}
                  {latest && (
                    <span className="text-[10px] font-normal text-slate-400"> / {averageMs} ms</span>
                  )}
                </span>
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md leading-none ${(activeRating || avgRating).badgeClass}`}
                >
                  {lang === "ar" ? (activeRating || avgRating).labelAr : (activeRating || avgRating).labelEn}
                </span>
              </div>
            ) : (
              <span dir="ltr" className="font-mono text-xs text-slate-400 tabular-nums">
                — ms
              </span>
            )}
          </div>

          {/* Last 5 Screen Transitions */}
          <div className="p-2.5">
            <div className="text-[10px] font-bold text-slate-400 mb-1.5 px-1">
              {t("آخر 5 تنقلات بين الشاشات", "Last 5 Screen Transitions")}
            </div>
            {history.length === 0 ? (
              <div className="py-4 px-2 text-center text-[11px] text-slate-400">
                {t(
                  "تنقل بين الشاشات لقياس سرعة الاستجابة الفورية",
                  "Navigate between screens to record live transition times"
                )}
              </div>
            ) : (
              <ul className="space-y-1">
                {history.map((item, idx) => {
                  const rating = getNavigationSpeedRating(item.durationMs);
                  return (
                    <li
                      key={item.id}
                      className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-[11px] ${
                        idx === 0
                          ? "bg-slate-50 border border-slate-200/70"
                          : "hover:bg-slate-50/70"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          aria-hidden="true"
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${rating.dotClass}`}
                        />
                        <span className="font-semibold text-[#17243A] truncate">
                          {lang === "ar" ? item.labelAr : item.labelEn}
                        </span>
                      </div>
                      <span
                        dir="ltr"
                        className={`font-mono text-[11px] font-bold tabular-nums shrink-0 ${rating.textClass}`}
                      >
                        {item.durationMs} ms
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>,
              document.body
            )
          : (
            <div
              ref={popoverRef}
              role="dialog"
              dir={lang === "ar" ? "rtl" : "ltr"}
              aria-label={t("سجل سرعة التنقل بين الشاشات", "Screen Navigation Speed Log")}
              className="win11-glass-popover w-64 max-w-[calc(100vw-24px)] z-[9999] overflow-hidden absolute top-full end-0 mt-1.5"
            >
              <div className="px-3 py-2.5 bg-slate-50/60 dark:bg-slate-800/60 border-b border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-2">
                <div className="text-[11px] font-bold text-[#17243A] dark:text-slate-100 truncate">
                  {t("سجل سرعة التنقل", "Navigation Speed Log")}
                </div>
                <button
                  type="button"
                  onClick={onReset}
                  disabled={totalCount === 0}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-rose-600 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer shrink-0"
                  title={t("تصفير السجل", "Reset log")}
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{t("تصفير السجل", "Reset")}</span>
                </button>
              </div>
              <div className="px-3 py-2.5 border-b border-slate-200/60 dark:border-slate-700/60 flex items-center justify-between gap-2 bg-white/45 dark:bg-slate-900/45">
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                    {latest ? t("آخر تنقل / المتوسط", "Latest / Average") : t("متوسط سرعة التنقل", "Average Speed")}
                  </div>
                  {totalCount > 0 && avgRating && (
                    <div className="text-xs font-bold text-[#17243A] dark:text-slate-100 mt-0.5" dir="ltr">
                      {latest ? `${latest.durationMs} ms` : `${averageMs} ms`}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
    </div>
  );
};
