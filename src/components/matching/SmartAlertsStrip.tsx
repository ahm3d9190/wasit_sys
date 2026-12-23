import React, { useState } from "react";
import {
  AlertTriangle,
  Bell,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  MessageSquare,
  ShieldAlert,
  Sparkles,
  UserCheck,
} from "lucide-react";
import type { InAppNotification } from "../../shared/types.ts";
import { useI18n } from "../../i18n.tsx";

interface SmartAlertsStripProps {
  alerts: InAppNotification[];
  onAction: (alert: InAppNotification) => void;
  onMarkRead: (alertId: string) => void;
}

export function SmartAlertsStrip({ alerts, onAction, onMarkRead }: SmartAlertsStripProps) {
  const { lang, t } = useI18n();
  const [expanded, setExpanded] = useState(true);

  if (alerts.length === 0) return null;

  const unreadAlerts = alerts.filter((a) => !a.isRead);
  const displayList = unreadAlerts.length > 0 ? unreadAlerts.slice(0, 6) : alerts.slice(0, 4);

  const getCategoryIcon = (category: string) => {
    switch (category) {
      case "OFFER":
        return <UserCheck className="w-4 h-4 text-[#167D83] shrink-0" />;
      case "OFFER_EXPIRY":
        return <Clock className="w-4 h-4 text-amber-600 shrink-0" />;
      case "INTERVIEW_REMINDER":
        return <MessageSquare className="w-4 h-4 text-sky-600 shrink-0" />;
      case "OFFER_CONFLICT":
      case "CANDIDATE_RISK":
        return <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />;
      case "CANCELLATION_REQUEST":
        return <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />;
      case "HANDOVER_READY":
        return <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />;
      default:
        return <Bell className="w-4 h-4 text-[#167D83] shrink-0" />;
    }
  };

  const getActionLabel = (alert: InAppNotification) => {
    switch (alert.category) {
      case "OFFER":
        return t("اعتماد الحجز الذري", "Review & Book");
      case "OFFER_EXPIRY":
        return t("مراجعة العرض", "Inspect Offer");
      case "INTERVIEW_REMINDER":
        return t("فتح المقابلة", "Open Offer");
      case "OFFER_CONFLICT":
        return t("ترشيح بديل فوري", "Nominate Replacement");
      case "CANDIDATE_RISK":
        return alert.actionTarget?.tab === "match"
          ? t("ترشيح بديل", "Find Replacement")
          : t("معالجة الحجز", "Review Booking");
      case "CANCELLATION_REQUEST":
        return t("مراجعة الإلغاء", "Review Cancel");
      case "HANDOVER_READY":
        return t("محضر التسليم", "Open Handover");
      default:
        return t("فتح", "Open");
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full px-4 py-2.5 flex items-center justify-between gap-3 bg-slate-50/80 hover:bg-slate-50 transition-colors cursor-pointer text-start"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Bell className="w-4 h-4 text-[#167D83] shrink-0" />
          <span className="text-xs font-bold text-[#17243A] truncate">
            {t("التنبيهات الذكية الفورية للمطابقة والعروض والحجوزات", "Live Smart Alerts — Matching, Offers & Reservations")}
          </span>
          {unreadAlerts.length > 0 && (
            <span
              dir="ltr"
              className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold font-mono tabular-nums shrink-0"
            >
              {unreadAlerts.length} {t("جديد", "new")}
            </span>
          )}
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 shrink-0 whitespace-nowrap">
          <span>{expanded ? t("طي", "Collapse") : t("عرض التنبيهات", "Expand")}</span>
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </span>
      </button>

      {expanded && (
        <div className="divide-y divide-slate-100">
          {displayList.map((alert) => {
            const isUrgent = alert.priority === "URGENT";
            const isHigh = alert.priority === "HIGH";
            return (
              <div
                key={alert.id}
                className={`px-4 py-2.5 flex flex-wrap sm:flex-nowrap items-start sm:items-center justify-between gap-3 ${
                  !alert.isRead ? "bg-white" : "bg-slate-50/40 opacity-80"
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="mt-0.5">{getCategoryIcon(alert.category)}</div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-[#17243A]">
                        {lang === "ar" ? alert.titleAr : alert.titleEn}
                      </span>
                      {(isUrgent || isHigh) && !alert.isRead && (
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                            isUrgent
                              ? "bg-rose-50 text-rose-700 border border-rose-200"
                              : "bg-amber-50 text-amber-800 border border-amber-200"
                          }`}
                        >
                          {isUrgent ? t("عاجل", "Urgent") : t("أولوية", "High")}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed line-clamp-2">
                      {lang === "ar" ? alert.bodyAr : alert.bodyEn}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onAction(alert)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#167D83] hover:bg-[#12666B] text-white text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>{getActionLabel(alert)}</span>
                  </button>
                  {!alert.isRead && (
                    <button
                      type="button"
                      onClick={() => onMarkRead(alert.id)}
                      title={t("تحديد كمقروء", "Mark as read")}
                      aria-label={t("تحديد كمقروء", "Mark as read")}
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-[#17243A] transition-colors cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
