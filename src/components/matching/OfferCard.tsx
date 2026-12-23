import React, { useEffect, useRef, useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Lock,
  MessageCircle,
  MessageSquare,
  Pin,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { StatusText } from "../ui.tsx";
import { useI18n } from "../../i18n.tsx";
import {
  buildWhatsAppHref,
  buildWhatsAppInterviewReminder,
  hasVerbalAcceptance,
  type EnrichedOffer,
} from "../../lib/matchingSmartFilter.ts";

interface OfferCardProps {
  offer: EnrichedOffer;
  highlighted?: boolean;
  canLogFeedback: boolean;
  canManageRequests: boolean;
  officeNameAr?: string;
  accepting: boolean;
  releasing: boolean;
  onOpenFeedback: (offer: EnrichedOffer) => void;
  onAcceptAtomic: (offer: EnrichedOffer) => void;
  onReleaseOffer: (offer: EnrichedOffer) => void;
  onOpenWhatsAppChat?: (offer: EnrichedOffer) => void;
}

export function OfferCard({
  offer,
  highlighted,
  canLogFeedback,
  canManageRequests,
  officeNameAr,
  accepting,
  releasing,
  onOpenFeedback,
  onAcceptAtomic,
  onReleaseOffer,
  onOpenWhatsAppChat,
}: OfferCardProps) {
  const { lang, t } = useI18n();
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(Boolean(highlighted));
  const hoverTimerRef = useRef<number | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (highlighted) {
      setPinned(true);
      cardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [highlighted]);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    };
  }, []);

  const isDesktopPointer = () =>
    typeof window !== "undefined" &&
    window.matchMedia("(hover: hover) and (pointer: fine)").matches;

  const handleMouseEnter = () => {
    if (!isDesktopPointer()) return;
    if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(() => setHovered(true), 120);
  };

  const handleMouseLeave = () => {
    if (!isDesktopPointer()) return;
    if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(() => setHovered(false), 160);
  };

  const isExpanded = pinned || hovered;
  const isOpen = ["OFFERED", "INTERVIEW_SCHEDULED"].includes(offer.status);
  const verbalApproved = hasVerbalAcceptance(offer);

  const feedbackLabel = (type: string) => {
    if (type === "ACCEPTED") return t("موافقة شفهية", "Verbal Accept");
    if (type === "REJECTED") return t("رفض", "Rejected");
    if (type === "REQUEST_INTERVIEW") return t("طلب مقابلة واتساب", "WhatsApp Interview");
    return t("بانتظار الرد", "Pending");
  };

  const reminderHref = offer.scheduledInterviewAt
    ? buildWhatsAppHref(
        offer.customerPhone,
        buildWhatsAppInterviewReminder({
          officeNameAr,
          customerName: offer.customerName,
          candidateName: offer.candidateName,
          offerCode: offer.code,
          requestCode: offer.requestCode,
          scheduledAt: offer.scheduledInterviewAt,
          lang,
        })
      )
    : null;

  return (
    <div
      ref={cardRef}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={`bg-white rounded-xl border transition-colors ${
        highlighted
          ? "border-[#167D83] ring-2 ring-[#167D83]/20"
          : verbalApproved
            ? "border-emerald-300"
            : offer.isExpired
              ? "border-rose-300"
              : "border-slate-200 hover:border-slate-300"
      }`}
    >
      {/* Compact Header Row */}
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setPinned((p) => !p)}
          className="flex-1 min-w-[220px] text-start cursor-pointer"
        >
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span
              dir="ltr"
              className="font-mono text-xs font-bold text-[#167D83] tabular-nums"
            >
              {offer.code}
            </span>
            <StatusText status={offer.status} />
            {typeof offer.matchScore === "number" && (
              <span
                dir="ltr"
                className={`text-xs font-bold font-mono tabular-nums ${
                  offer.matchScore >= 80 ? "text-emerald-700" : "text-amber-700"
                }`}
              >
                {offer.matchScore}%
              </span>
            )}
            {verbalApproved && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {t("موافقة شفهية — جاهز للحجز الذري", "Verbal OK — Ready to Book")}
              </span>
            )}
            {offer.isSoftHoldActive && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                <Clock className="w-3.5 h-3.5" />
                {t("حجز مبدئي 24س للمقابلة", "24h Soft Hold")}
              </span>
            )}
            {offer.isExpired && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700">
                <ShieldAlert className="w-3.5 h-3.5" />
                {t("منتهي الصلاحية", "Expired")}
              </span>
            )}
            {!offer.isExpired && offer.isExpiringSoon && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                <Clock className="w-3.5 h-3.5" />
                {t(
                  `ينتهي خلال ${Math.max(1, offer.hoursUntilExpiry)}س`,
                  `Expires in ${Math.max(1, offer.hoursUntilExpiry)}h`
                )}
              </span>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-[#17243A]">
            <span className="font-bold">{offer.candidateName}</span>
            <span className="text-slate-300">·</span>
            <span className="text-slate-600 text-xs">{offer.customerName}</span>
            <span className="text-slate-300">·</span>
            <span dir="ltr" className="font-mono text-xs text-slate-600 tabular-nums">
              {offer.requestCode}
            </span>
            <span className="text-slate-300">·</span>
            <span className="text-xs text-slate-500">
              {offer.lineItemProfession} ({offer.candidateNationality})
            </span>
          </div>
        </button>

        {/* Primary Action & Expand Toggle */}
        <div className="flex items-center gap-2 shrink-0">
          {isOpen && canLogFeedback && (
            <button
              type="button"
              onClick={() => onOpenFeedback(offer)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#17243A] hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>{t("تسجيل إفادة", "Log Feedback")}</span>
            </button>
          )}
          {isOpen && canManageRequests && (
            <button
              type="button"
              disabled={accepting}
              onClick={() => onAcceptAtomic(offer)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#167D83] hover:bg-[#12686D] disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>
                {accepting ? t("جارٍ الحجز...", "Booking...") : t("اعتماد الحجز الذري", "Atomic Reserve")}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setPinned((p) => !p)}
            title={
              pinned
                ? t("إلغاء التثبيت والطي", "Unpin & collapse")
                : t("تثبيت وتوسيع التفاصيل", "Pin & expand")
            }
            className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
              pinned
                ? "border-[#167D83] bg-[#F0F8F8] text-[#167D83]"
                : "border-slate-200 text-slate-500 hover:bg-slate-50"
            }`}
          >
            {pinned ? (
              <Pin className="w-3.5 h-3.5" />
            ) : isExpanded ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Expanded Details Drawer */}
      {isExpanded && (
        <div className="border-t border-slate-100 px-4 py-3.5 bg-slate-50/40 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <div className="text-[11px] text-slate-500">
                {t("المتبقّي في البند (RUQ)", "Line Remaining (RUQ)")}
              </div>
              <div dir="ltr" className="font-mono font-bold text-[#17243A] tabular-nums mt-0.5">
                {offer.lineItemRuq}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">{t("مرسل العرض", "Offered By")}</div>
              <div className="font-semibold text-[#17243A] mt-0.5">{offer.offeredByName}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">{t("تاريخ الإنشاء", "Created At")}</div>
              <div dir="ltr" className="font-mono text-slate-700 tabular-nums mt-0.5">
                {new Date(offer.createdAt).toLocaleString(lang === "ar" ? "ar-SA-u-nu-latn" : "en-US", {
                  dateStyle: "short",
                  timeStyle: "short",
                })}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">{t("صلاحية العرض حتى", "Valid Until")}</div>
              <div
                dir="ltr"
                className={`font-mono tabular-nums mt-0.5 font-semibold ${
                  offer.isExpired
                    ? "text-rose-700"
                    : offer.isExpiringSoon
                      ? "text-amber-700"
                      : "text-slate-700"
                }`}
              >
                {offer.expiresAt
                  ? new Date(offer.expiresAt).toLocaleDateString(
                      lang === "ar" ? "ar-SA-u-nu-latn" : "en-US"
                    )
                  : "—"}
              </div>
            </div>
          </div>

          {offer.scheduledInterviewAt && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-sky-50/70 border border-sky-200 rounded-lg px-3 py-2 text-xs">
              <div className="flex items-center gap-2 text-sky-900 flex-wrap">
                <CalendarClock className="w-4 h-4 text-sky-700 shrink-0" />
                <span className="font-bold">
                  {t("مقابلة واتساب مجدولة:", "Scheduled WhatsApp Interview:")}
                </span>
                <span dir="ltr" className="font-mono tabular-nums">
                  {new Date(offer.scheduledInterviewAt).toLocaleString(
                    lang === "ar" ? "ar-SA-u-nu-latn" : "en-US",
                    { dateStyle: "medium", timeStyle: "short" }
                  )}
                </span>
                {offer.isSoftHoldActive && offer.softHoldUntil && (
                  <span className="text-[11px] text-amber-800 font-semibold">
                    · {t("حجز مبدئي حتى", "Soft hold until")}{" "}
                    <span dir="ltr" className="font-mono tabular-nums">
                      {new Date(offer.softHoldUntil).toLocaleTimeString(
                        lang === "ar" ? "ar-SA-u-nu-latn" : "en-US",
                        { hour: "2-digit", minute: "2-digit" }
                      )}
                    </span>
                  </span>
                )}
              </div>
              {reminderHref && (
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenWhatsAppChat) {
                      onOpenWhatsAppChat(offer);
                    } else {
                      window.open(reminderHref, "_blank", "noopener,noreferrer");
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>{t("إرسال تذكير واتساب", "Send WhatsApp Reminder")}</span>
                </button>
              )}
            </div>
          )}

          {offer.matchReasons.length > 0 && (
            <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-3 gap-y-1">
              {offer.matchReasons.slice(0, 5).map((r, i) => (
                <span key={i} className="text-emerald-700">
                  ✓ {r}
                </span>
              ))}
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-lg p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-[#17243A]">
                {t(
                  "سجل إفادات خدمة العملاء (شفهية — لا تحجز المرشح)",
                  "Customer Feedback Timeline (Verbal — Never Reserves)"
                )}
              </span>
              <span dir="ltr" className="font-mono text-[11px] text-slate-500 tabular-nums">
                {offer.feedbacks.length}
              </span>
            </div>
            {offer.feedbacks.length === 0 ? (
              <div className="text-xs text-slate-500">
                {t("لا توجد إفادات مسجلة من العميل حتى الآن.", "No customer feedback logged yet.")}
              </div>
            ) : (
              <div className="space-y-2">
                {offer.feedbacks.map((fb) => (
                  <div
                    key={fb.id}
                    className="text-xs bg-slate-50 rounded-md px-3 py-2 border border-slate-100"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-[#17243A]">
                        {feedbackLabel(fb.feedbackType)} ·{" "}
                        <span className="font-normal text-slate-600">{fb.recordedByName}</span>
                      </span>
                      <span dir="ltr" className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {new Date(fb.createdAt).toLocaleString(
                          lang === "ar" ? "ar-SA-u-nu-latn" : "en-US",
                          { dateStyle: "short", timeStyle: "short" }
                        )}
                      </span>
                    </div>
                    <p className="text-slate-600 mt-1">{fb.notes}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {isOpen && canManageRequests && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-slate-500">
                {t(
                  "الاعتماد الذري يحدّث محرك الكميات ويستبدل العروض المنافسة تلقائياً.",
                  "Atomic approval updates the Quantity Engine and auto-supersedes competing offers."
                )}
              </span>
              <button
                type="button"
                disabled={releasing}
                onClick={() => onReleaseOffer(offer)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {offer.isExpired
                    ? t("إغلاق العرض المنتهي", "Close Expired Offer")
                    : t("تحرير / إلغاء العرض", "Release Offer")}
                </span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
