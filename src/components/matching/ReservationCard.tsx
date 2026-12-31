import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileCheck2,
  Pin,
  ShieldAlert,
  Sparkles,
  XCircle,
} from "lucide-react";
import { StatusText } from "../ui.tsx";
import { useI18n } from "../../i18n.tsx";
import {
  getCancellationReasonLabel,
  type EnrichedReservation,
} from "../../lib/matchingSmartFilter.ts";

interface ReservationCardProps {
  reservation: EnrichedReservation;
  highlighted?: boolean;
  canLogFeedback: boolean;
  canManageRequests: boolean;
  onRequestCancel: (rv: EnrichedReservation) => void;
  onApproveCancel: (rv: EnrichedReservation) => void;
  onOpenProcedure?: (procedureCode: string) => void;
  onJumpToReplacement?: (requestId: string, lineItemId: string) => void;
}

export function ReservationCard({
  reservation,
  highlighted,
  canLogFeedback,
  canManageRequests,
  onRequestCancel,
  onApproveCancel,
  onOpenProcedure,
  onJumpToReplacement,
}: ReservationCardProps) {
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
  const isActive = reservation.status === "ACTIVE";
  const hasPendingCancel = reservation.cancellationRequest?.status === "PENDING_APPROVAL";
  const isHandoverReady = isActive && reservation.procedureStage === "ARRIVED_PENDING_HANDOVER";
  const hasCandidateRisk =
    isActive &&
    (reservation.candidateStatus === "WITHDRAWN" ||
      reservation.candidateMedicalStatus === "UNFIT" ||
      reservation.procedureStage === "MEDICAL_FAILED");

  return (
    <div
      ref={cardRef}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={`bg-white rounded-xl border transition-colors ${
        highlighted
          ? "border-[#167D83] ring-2 ring-[#167D83]/20"
          : hasPendingCancel || hasCandidateRisk
            ? "border-rose-300"
            : isHandoverReady
              ? "border-emerald-300"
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
              {reservation.code}
            </span>
            <StatusText status={reservation.status} />
            {reservation.procedureStage && <StatusText status={reservation.procedureStage} />}
            {hasPendingCancel && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700">
                <AlertTriangle className="w-3.5 h-3.5" />
                {t("طلب إلغاء معلق", "Cancel Pending")}
              </span>
            )}
            {hasCandidateRisk && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700">
                <ShieldAlert className="w-3.5 h-3.5" />
                {t("تنبيه مخاطر مرشح", "Candidate Risk")}
              </span>
            )}
            {isHandoverReady && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                <FileCheck2 className="w-3.5 h-3.5" />
                {t("جاهز لمحضر التسليم", "Ready for Handover")}
              </span>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-[#17243A]">
            <span className="font-bold">{reservation.candidateName}</span>
            <span className="text-slate-300">·</span>
            <span className="text-slate-600 text-xs">{reservation.customerName}</span>
            <span className="text-slate-300">·</span>
            <span dir="ltr" className="font-mono text-xs text-slate-600 tabular-nums">
              {reservation.requestCode}
            </span>
            <span className="text-slate-300">·</span>
            <span className="text-xs text-slate-500">
              {reservation.lineItemProfession} ({reservation.candidateNationality})
            </span>
          </div>
        </button>

        {/* Primary Action & Expand Toggle */}
        <div className="flex items-center gap-2 shrink-0">
          {isActive && !hasPendingCancel && canLogFeedback && (
            <button
              type="button"
              onClick={() => onRequestCancel(reservation)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#17243A] hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              <XCircle className="w-3.5 h-3.5 text-rose-600" />
              <span>{t("رفع طلب إلغاء", "Request Cancel")}</span>
            </button>
          )}
          {isActive && canManageRequests && (
            <button
              type="button"
              onClick={() => onApproveCancel(reservation)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                hasPendingCancel || hasCandidateRisk
                  ? "bg-rose-700 hover:bg-rose-800 text-white"
                  : "border border-slate-300 bg-white text-[#17243A] hover:bg-slate-50"
              }`}
            >
              <span>
                {hasPendingCancel
                  ? t("اعتماد الإلغاء وتحرير الكمية", "Approve Cancel & Release")
                  : t("إلغاء فوري + تحرير الكمية", "Cancel & Release")}
              </span>
            </button>
          )}
          {!isActive && reservation.lineItemRuq > 0 && onJumpToReplacement && (
            <button
              type="button"
              onClick={() => onJumpToReplacement(reservation.requestId, reservation.lineItemId)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#167D83] hover:bg-[#12686D] px-3 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{t("ترشيح بديل", "Find Replacement")}</span>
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

      {/* Expanded Details */}
      {isExpanded && (
        <div className="border-t border-slate-100 px-4 py-3.5 bg-slate-50/40 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <div className="text-[11px] text-slate-500">
                {t("ملف الإجراء الخارجي", "External Procedure")}
              </div>
              <div dir="ltr" className="font-mono font-bold text-[#17243A] tabular-nums mt-0.5">
                {reservation.procedureCode || "—"}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">{t("عقد مساند", "Musaned Contract")}</div>
              <div dir="ltr" className="font-mono font-semibold text-slate-700 tabular-nums mt-0.5">
                {reservation.musanedContractNo || "—"}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">{t("رقم التأشيرة", "Visa Number")}</div>
              <div dir="ltr" className="font-mono font-semibold text-slate-700 tabular-nums mt-0.5">
                {reservation.visaNumber || "—"}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">
                {t("المعتمد وتاريخ الحجز", "Approved By & Date")}
              </div>
              <div className="font-semibold text-[#17243A] mt-0.5 truncate">
                {reservation.approvedByName} ·{" "}
                <span dir="ltr" className="font-mono font-normal text-slate-500 tabular-nums">
                  {new Date(reservation.createdAt).toLocaleDateString(
                    lang === "ar" ? "ar-SA-u-nu-latn" : "en-US"
                  )}
                </span>
              </div>
            </div>
          </div>

          {hasCandidateRisk && (
            <div className="bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 text-xs text-rose-900 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">
                  {t(
                    "تنبيه تشغيلي: المرشح غير لائق طبياً أو منسحب",
                    "Operational Alert: Candidate Medically Unfit or Withdrawn"
                  )}
                </div>
                <p className="text-[11px] mt-0.5">
                  {t(
                    "يوصى باعتماد الإلغاء وتحرير الكمية فوراً للانتقال إلى محرك المطابقة وترشيح بديل.",
                    "Approve cancellation and release the slot immediately to nominate a replacement."
                  )}
                </p>
              </div>
            </div>
          )}

          {reservation.cancellationRequest && (
            <div
              className={`rounded-lg px-3 py-2.5 text-xs border ${
                hasPendingCancel
                  ? "bg-amber-50 border-amber-200 text-amber-950"
                  : "bg-white border-slate-200 text-slate-700"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
                  {hasPendingCancel
                    ? t("تفاصيل طلب الإلغاء المعلق:", "Pending Cancellation Request:")
                    : t("تفاصيل الإلغاء الموثق:", "Documented Cancellation:")}{" "}
                  <span className="text-[#167D83]">
                    {getCancellationReasonLabel(reservation.cancellationRequest.reasonCategory, lang)}
                  </span>
                </span>
                <span dir="ltr" className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {new Date(reservation.cancellationRequest.requestedAt).toLocaleString(
                    lang === "ar" ? "ar-SA-u-nu-latn" : "en-US",
                    { dateStyle: "short", timeStyle: "short" }
                  )}
                </span>
              </div>
              <p className="mt-1 leading-relaxed">{reservation.cancellationRequest.reason}</p>
              {reservation.cancellationRequest.govCancellationNote && (
                <p className="mt-1.5 font-semibold text-rose-700">
                  {reservation.cancellationRequest.govCancellationNote}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
            <span className="text-slate-500">
              {t("الكمية المتبقية في البند (RUQ):", "Line Remaining (RUQ):")}{" "}
              <span dir="ltr" className="font-mono font-bold text-[#17243A] tabular-nums">
                {reservation.lineItemRuq}
              </span>
            </span>
            <div className="flex items-center gap-2">
              {reservation.procedureCode && onOpenProcedure && (
                <button
                  type="button"
                  onClick={() => onOpenProcedure(reservation.procedureCode!)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#17243A] hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>
                    {isHandoverReady
                      ? t("فتح محضر التسليم", "Open Handover")
                      : t("متابعة الإجراء الخارجي", "Track Procedure")}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
