import React, { useEffect, useState } from "react";
import { BellOff, BellRing, CheckCircle2, Clock, Sparkles, X } from "lucide-react";
import { useI18n, type SectionKey } from "../../i18n.tsx";
import { toLatinDigits } from "../../shared/latinDigits.ts";
import { useBotLivingPresence } from "../../hooks/useBotLivingPresence.ts";
import { WasitRobotAvatar } from "./WasitRobotAvatar.tsx";

export function BotFloatingLivingWidget({
  visible,
  isOffline,
  onOpenAssistant,
  onNavigate,
}: {
  visible: boolean;
  isOffline: boolean;
  onOpenAssistant: () => void;
  onNavigate: (section: SectionKey) => void;
}) {
  const { isRtl, t } = useI18n();
  const {
    presence,
    activeTickerItems,
    mutedNonCritical,
    toggleMuteNonCritical,
    dismissTicker,
  } = useBotLivingPresence(visible, isOffline);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [tickerIdx, setTickerIdx] = useState(0);

  useEffect(() => {
    if (activeTickerItems.length <= 1) return;
    const timer = window.setInterval(() => {
      setTickerIdx((prev) => (prev + 1) % activeTickerItems.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [activeTickerItems.length]);

  if (!visible) return null;

  const totalActionable = (presence?.overdueCount || 0) + (presence?.pendingCount || 0);
  const currentTicker = activeTickerItems[tickerIdx % Math.max(1, activeTickerItems.length)] || null;

  return (
    <div
      className={`fixed bottom-4 z-40 flex flex-col items-end gap-2 print:hidden no-print ${
        isRtl ? "left-4" : "right-4"
      }`}
      onMouseEnter={() => setPopoverOpen(true)}
      onMouseLeave={() => setPopoverOpen(false)}
    >
      {/* Hover / Focus Reminder Popover */}
      {popoverOpen && (
        <div
          role="region"
          aria-label={t("تنبيهات ومهام المساعد", "Assistant Reminders & Tasks")}
          className="w-80 max-w-[calc(100vw-32px)] rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl overflow-hidden text-xs"
        >
          <div className="px-3.5 py-2.5 bg-[#0F2933] text-white flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold">
              <Sparkles className="w-3.5 h-3.5 text-[#C9A227]" />
              <span>{t("الحضور الحي لمساعد وسيط", "WASIT Living Presence")}</span>
            </div>
            <button
              type="button"
              onClick={toggleMuteNonCritical}
              title={mutedNonCritical ? t("تفعيل التنبيهات", "Unmute reminders") : t("كتم غير الحرجة", "Mute non-critical")}
              className="p-1 rounded hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
            >
              {mutedNonCritical ? <BellOff className="w-3.5 h-3.5" /> : <BellRing className="w-3.5 h-3.5" />}
            </button>
          </div>

          <div className="p-3 space-y-2 max-h-64 overflow-y-auto bg-[#F8FAFC]">
            {(presence?.tasks || []).length === 0 && (presence?.reminders || []).length === 0 ? (
              <div className="py-4 text-center text-[#64748B] flex flex-col items-center gap-1">
                <CheckCircle2 className="w-5 h-5 text-[#0F766E]" />
                <span>{t("لا توجد مهام متأخرة أو إشعارات عالقة.", "No overdue tasks or pending alerts.")}</span>
              </div>
            ) : (
              <>
                {(presence?.tasks || []).slice(0, 4).map((tk) => (
                  <button
                    key={tk.id}
                    type="button"
                    onClick={() => {
                      setPopoverOpen(false);
                      onOpenAssistant();
                    }}
                    className="w-full text-start rounded-xl border border-[#E2E8F0] bg-white hover:border-[#0F766E] px-2.5 py-2 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-bold text-[#0F2933] truncate">{tk.title}</span>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                          tk.status === "OVERDUE"
                            ? "bg-rose-50 text-rose-700"
                            : "bg-[#F0FDFA] text-[#0F766E]"
                        }`}
                      >
                        {tk.status === "OVERDUE" ? t("متأخرة", "Overdue") : t("نشطة", "Active")}
                      </span>
                    </div>
                  </button>
                ))}
                {(presence?.reminders || []).slice(0, 3).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setPopoverOpen(false);
                      if (r.targetSection) onNavigate(r.targetSection as SectionKey);
                      else onOpenAssistant();
                    }}
                    className="w-full text-start rounded-xl border border-[#E2E8F0] bg-white hover:border-[#0F766E] px-2.5 py-2 transition-colors cursor-pointer"
                  >
                    <div className="font-semibold text-[#0F2933] truncate">{r.titleAr}</div>
                    <div className="text-[10px] text-[#64748B] truncate">{r.bodyAr}</div>
                  </button>
                ))}
              </>
            )}
          </div>

          <div className="px-3 py-2 bg-white border-t border-[#E2E8F0] flex items-center justify-between">
            <span className="text-[10px] text-[#64748B] tabular-nums">
              {t(`متأخرة: ${toLatinDigits(String(presence?.overdueCount || 0))} · نشطة: ${toLatinDigits(String(presence?.pendingCount || 0))}`, `Overdue: ${presence?.overdueCount || 0} · Active: ${presence?.pendingCount || 0}`)}
            </span>
            <button
              type="button"
              onClick={() => {
                setPopoverOpen(false);
                onOpenAssistant();
              }}
              className="text-[11px] font-bold text-[#0F766E] hover:underline cursor-pointer"
            >
              {t("فتح المساعد", "Open Assistant")}
            </button>
          </div>
        </div>
      )}

      {/* Live Speech Bubble Ticker + Floating Avatar Trigger */}
      <div className="flex items-center gap-2">
        {currentTicker && !popoverOpen && (
          <div className="hidden sm:flex items-center gap-2 max-w-[260px] rounded-xl border border-[#E2E8F0] bg-white/95 backdrop-blur-sm shadow-lg px-3 py-1.5 text-[11px] font-semibold text-[#0F2933]">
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
              onClick={(e) => {
                e.stopPropagation();
                dismissTicker(currentTicker.id);
              }}
              aria-label={t("إخفاء", "Dismiss")}
              className="text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onOpenAssistant}
          onFocus={() => setPopoverOpen(true)}
          aria-label={t("مساعد وسيط الذكي", "WASIT Smart Assistant")}
          className="relative w-12 h-12 rounded-2xl bg-[#0F2933] hover:bg-[#0F766E] text-white shadow-xl border border-[#C9A227]/45 flex items-center justify-center transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]"
        >
          <WasitRobotAvatar variant="badge" className="w-8 h-8" />
          {totalActionable > 0 && (
            <span
              dir="ltr"
              className={`absolute -top-1.5 -end-1.5 min-w-[20px] h-5 px-1 rounded-full text-[10px] font-bold tabular-nums flex items-center justify-center border-2 border-white ${
                (presence?.overdueCount || 0) > 0 ? "bg-rose-600 text-white" : "bg-[#C9A227] text-[#0F2933]"
              }`}
            >
              {toLatinDigits(String(totalActionable))}
            </span>
          )}
        </button>
      </div>
    </div>
  );
}
