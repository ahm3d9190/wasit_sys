import React, { useRef, useState } from "react";
import { EntityActivityLogPanel } from "../logs/EntityActivityLogPanel.tsx";
import { EntityJumpLink } from "../ui/EntityJumpLink.tsx";
import {
  FileText,
  AlertTriangle,
  BellRing,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileCheck,
  FolderOpen,
  MessageCircle,
  Paperclip,
  Pin,
  Plane,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  XCircle,
} from "lucide-react";
import type { ExternalProcedureSettings } from "../../shared/types";
import { localizeNationality, localizeStatus, useI18n } from "../../i18n";
import { StatusText } from "../ui";
import { downloadProtectedFile } from "../../lib/api";
import {
  ATTACHMENT_CATEGORY_LABELS,
  CANCELLATION_REASON_LABELS,
  PIPELINE_MILESTONES,
  buildSafeWhatsAppHref,
  formatFileSize,
  formatFlightAndArrival,
  formatShortTimestamp,
  getPipelineProgress,
  renderProcedureTemplate,
  type EnrichedProcedure,
  type ProcedureRbac,
} from "../../lib/proceduresSmartFilter";

interface ProcedureCardProps {
  procedure: EnrichedProcedure;
  settings: ExternalProcedureSettings;
  rbac: ProcedureRbac;
  officeName: string;
  highlighted?: boolean;
  onOpenStageUpdate: (proc: EnrichedProcedure) => void;
  onOpenHandoverGate: (proc: EnrichedProcedure) => void;
  onOpenPingModal: (proc: EnrichedProcedure) => void;
  onOpenFullEdit: (proc: EnrichedProcedure) => void;
  onOpenAttachments: (proc: EnrichedProcedure) => void;
  onOpenRescueModal: (proc: EnrichedProcedure) => void;
  onJumpToMatchingRescue: (proc: EnrichedProcedure) => void;
  onEditTimelineNote: (proc: EnrichedProcedure, entryIndex: number, currentNote: string) => void;
  onQuickViewCandidate?: (proc: EnrichedProcedure) => void;
  onQuickViewClient?: (proc: EnrichedProcedure) => void;
  onQuickViewEmployee?: (proc: EnrichedProcedure) => void;
  onVerifyMusaned?: (proc: EnrichedProcedure) => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
  open?: boolean;
  pinned?: boolean;
  onToggleExpand?: () => void;
  onTogglePin?: () => void;
  canViewSectionLogs?: boolean;
}

export function ProcedureCard({
  procedure: p,
  settings,
  rbac,
  officeName,
  highlighted = false,
  onOpenStageUpdate,
  onOpenHandoverGate,
  onOpenPingModal,
  onOpenFullEdit,
  onOpenAttachments,
  onOpenRescueModal,
  onJumpToMatchingRescue,
  onEditTimelineNote,
  onQuickViewCandidate,
  onQuickViewClient,
  onQuickViewEmployee,
  onVerifyMusaned,
  onToast,
  open: controlledOpen,
  pinned: controlledPinned,
  onToggleExpand,
  onTogglePin,
  canViewSectionLogs = false,
}: ProcedureCardProps) {
  const { lang } = useI18n();
  const [localOpen, setLocalOpen] = useState(highlighted);
  const [localPinned, setLocalPinned] = useState(highlighted);
  const [showProcedureLog, setShowProcedureLog] = useState(false);

  const open = controlledOpen !== undefined ? controlledOpen : localOpen;
  const pinned = controlledPinned !== undefined ? controlledPinned : localPinned;
  const expanded = open || pinned || highlighted;

  const handleToggleOpen = () => {
    if (onToggleExpand) {
      onToggleExpand();
    } else if (!pinned) {
      setLocalOpen((prev) => !prev);
    }
  };

  const handleTogglePin = () => {
    if (onTogglePin) {
      onTogglePin();
    } else {
      setLocalPinned((prev) => {
        const next = !prev;
        if (next) setLocalOpen(true);
        return next;
      });
    }
  };
  const isClosed =
    p.stage === "HANDED_OVER" || p.stage === "CANCELLED" || p.stage === "FILE_CANCELLED";
  const isRescueEligible =
    settings.features.clientRescueFlowEnabled &&
    (p.stage === "FILE_CANCELLED" || p.stage === "CANCELLED" || p.stage === "MEDICAL_FAILED");

  const progress = getPipelineProgress(p.stage);
  const flightInfo = formatFlightAndArrival(p.flightNumber, p.arrivalDate, lang);

  // Direct candidate WhatsApp link (used when 24h delegate escalation triggers)
  const directCandidateMessage = renderProcedureTemplate(
    settings.templates.CANDIDATE_DIRECT_CHECK,
    {
      candidateName: p.candidateName,
      delegateName: p.representativeName,
      procedureCode: p.code,
      musanedNo: p.musanedContractNo,
      visaNo: p.visaNumber,
      flightNo: p.flightNumber,
      customerName: p.customerName,
      requestCode: p.requestCode,
      officeName,
    }
  );
  const candidateDirectWaHref = buildSafeWhatsAppHref(
    p.candidateWhatsappPhoneRaw,
    directCandidateMessage
  );

  // SLA text label & color (inline semantic color, zero pill bloat)
  const slaLabel = (() => {
    if (!settings.features.slaRadarEnabled || isClosed) return null;
    const daysText =
      p.sla.stageAgeDays === 0
        ? lang === "ar"
          ? `اليوم (${p.sla.stageAgeHours} س)`
          : `Today (${p.sla.stageAgeHours}h)`
        : lang === "ar"
          ? `منذ ${p.sla.stageAgeDays} يوم`
          : `${p.sla.stageAgeDays}d in stage`;
    if (p.sla.slaStatus === "OVERDUE") {
      return {
        text:
          lang === "ar"
            ? `${daysText} · متأخر عن المدة (${p.sla.slaLimitDays} يوم)`
            : `${daysText} · Overdue (${p.sla.slaLimitDays}d SLA)`,
        color: "text-rose-700 font-bold",
        dot: "bg-rose-600",
      };
    }
    if (p.sla.slaStatus === "WARNING") {
      return {
        text:
          lang === "ar"
            ? `${daysText} · تنبيه مبكر (${p.sla.slaLimitDays} يوم)`
            : `${daysText} · Early Warning (${p.sla.slaLimitDays}d SLA)`,
        color: "text-amber-700 font-semibold",
        dot: "bg-amber-500",
      };
    }
    return {
      text:
        lang === "ar"
          ? `${daysText} · ضمن المدة (${p.sla.slaLimitDays} يوم)`
          : `${daysText} · Within SLA (${p.sla.slaLimitDays}d)`,
      color: "text-emerald-700 font-medium",
      dot: "bg-emerald-500",
    };
  })();

  const delegateReliabilityColor =
    p.delegateScorecard.reliabilityScore >= 80
      ? "text-emerald-700"
      : p.delegateScorecard.reliabilityScore >= 55
        ? "text-amber-700"
        : "text-rose-700";

  const handleDownloadAttachment = async (docId: string, fileName: string) => {
    try {
      await downloadProtectedFile(`/api/v1/documents/${docId}/download`, fileName);
    } catch (err) {
      onToast(
        "error",
        err instanceof Error ? err.message : lang === "ar" ? "تعذر تحميل المرفق" : "Download failed"
      );
    }
  };

  return (
    <article
      className={`rounded-xl border bg-white transition-colors ${
        p.sla.isUnresponsiveEscalated
          ? "border-rose-300"
          : highlighted
            ? "border-[#167D83] ring-1 ring-[#167D83]/30"
            : "border-slate-200 hover:border-slate-300"
      }`}
    >
      {/* Compact Header Row (Click to Open/Close, Double-Click to Pin) */}
      <div
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        onClick={handleToggleOpen}
        onDoubleClick={handleTogglePin}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            handleToggleOpen();
          }
        }}
        className="p-4 cursor-pointer select-none"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          {/* Left Identity & Operational Summary */}
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (onQuickViewCandidate) {
                    onQuickViewCandidate(p);
                  } else {
                    handleToggleOpen();
                  }
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                data-tooltip={lang === "ar" ? "عرض ملف المرشح الكامل" : "Quick-View Candidate Profile"}
                className="text-start text-sm font-bold text-[#17243A] hover:text-[#167D83] hover:underline transition cursor-pointer inline-flex items-center gap-1"
              >
                <span>{p.candidateName}</span>
                <ExternalLink className="h-3 w-3 opacity-60" />
              </button>
              <span className="text-xs text-slate-500">
                {localizeNationality(p.candidateNationality, lang)}
              </span>
              <span className="text-slate-300">·</span>
              <span dir="ltr" className="font-mono text-xs font-semibold tabular-nums text-[#167D83]">
                {p.code}
              </span>
              <span className="text-slate-300">·</span>
              <EntityJumpLink
                entityType="request"
                entityId={p.requestId}
                label={p.requestCode}
                className="font-mono text-xs tabular-nums text-slate-600"
              />
              <StatusText status={p.stage} />
              {p.otherAgencyIncident && (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-700">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                  {lang === "ar" ? "سافرت عبر مكتب آخر" : "Other Agency"}
                </span>
              )}
            </div>

            {/* Secondary Metadata Line (clean inline text, zero pill clutter) */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
              <span>
                {lang === "ar" ? "العميل:" : "Client:"}{" "}
                <button
                  type="button"
                  onClick={() => onQuickViewClient?.(p)}
                  data-tooltip={lang === "ar" ? "عرض ملف العميل وسجل المتابعة" : "Quick-View Client Profile"}
                  className="font-semibold text-slate-800 hover:text-[#167D83] hover:underline cursor-pointer inline-flex items-center gap-1"
                >
                  <span>{p.customerName}</span>
                  {onQuickViewClient && <ExternalLink className="h-2.5 w-2.5 opacity-60" />}
                </button>
              </span>
              <span className="text-slate-300">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span>
                  {lang === "ar" ? "المندوب:" : "Delegate:"}{" "}
                  <button
                    type="button"
                    onClick={() => onQuickViewEmployee?.(p)}
                    data-tooltip={lang === "ar" ? "عرض ملخص المندوب / الموظف" : "Quick-View Employee / Agent"}
                    className="font-semibold text-slate-800 hover:text-[#167D83] hover:underline cursor-pointer inline-flex items-center gap-1"
                  >
                    <span>{p.representativeName}</span>
                    {onQuickViewEmployee && <ExternalLink className="h-2.5 w-2.5 opacity-60" />}
                  </button>
                </span>
                {settings.features.delegateScorecardEnabled && (
                  <span
                    className={`text-[11px] tabular-nums font-semibold ${delegateReliabilityColor}`}
                    title={
                      lang === "ar"
                        ? `التزام المندوب: ${p.delegateScorecard.reliabilityScore}% | نشط: ${p.delegateScorecard.activeCount} | متأخر: ${p.delegateScorecard.delayedCount} | لا يرد: ${p.delegateScorecard.unresponsiveCount} | مكتب آخر: ${p.delegateScorecard.otherAgencyCount}`
                        : `Reliability ${p.delegateScorecard.reliabilityScore}% | Active: ${p.delegateScorecard.activeCount} | Delayed: ${p.delegateScorecard.delayedCount}`
                    }
                  >
                    ({lang === "ar" ? "التزام" : "Score"} {p.delegateScorecard.reliabilityScore}%
                    {p.delegateScorecard.delayedCount > 0
                      ? lang === "ar"
                        ? ` · ${p.delegateScorecard.delayedCount} متأخر`
                        : ` · ${p.delegateScorecard.delayedCount} late`
                      : ""}
                    {p.delegateScorecard.otherAgencyCount > 0
                      ? lang === "ar"
                        ? ` · ${p.delegateScorecard.otherAgencyCount} مكتب آخر`
                        : ` · ${p.delegateScorecard.otherAgencyCount} other-agency`
                      : ""}
                    )
                  </span>
                )}
              </span>

              {flightInfo.hasAny && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="inline-flex items-center gap-1 text-slate-700">
                    <Plane className="h-3.5 w-3.5 text-[#167D83] shrink-0" />
                    <span className="tabular-nums">{flightInfo.displayText}</span>
                  </span>
                </>
              )}

              {slaLabel && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className={`inline-flex items-center gap-1.5 tabular-nums ${slaLabel.color}`}>
                    <span className={`h-2 w-2 rounded-full shrink-0 ${slaLabel.dot}`} />
                    {slaLabel.text}
                  </span>
                </>
              )}

              {p.sla.pingCountInStage > 0 && !isClosed && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="text-[11px] font-semibold text-[#17243A] tabular-nums">
                    {lang === "ar"
                      ? `تذكيرات المرحلة: #${p.sla.pingCountInStage}`
                      : `Pings: #${p.sla.pingCountInStage}`}
                  </span>
                </>
              )}

              {p.attachments.length > 0 && (
                <>
                  <span className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={() => onOpenAttachments(p)}
                    className="inline-flex items-center gap-1 font-semibold text-[#167D83] hover:underline cursor-pointer tabular-nums"
                  >
                    <Paperclip className="h-3 w-3 shrink-0" />
                    {p.attachments.length} {lang === "ar" ? "مرفق" : "files"}
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Right Quick Action Buttons (single-line, zero wrap) */}
          <div
            className="flex flex-wrap items-center gap-1.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            {!isClosed && settings.features.smartPingEscalationEnabled && rbac.canSendPing && (
              <button
                type="button"
                onClick={() => onOpenPingModal(p)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#167D83] bg-[#167D83]/5 px-2.5 py-1.5 text-xs font-bold text-[#167D83] hover:bg-[#167D83] hover:text-white transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <BellRing className="h-3.5 w-3.5 shrink-0" />
                {lang === "ar" ? "تذكير ومتابعة الآن" : "Ping Delegate"}
              </button>
            )}

            {!isClosed && onVerifyMusaned && (p.stage === "INITIATED" || p.stage === "GOV_AUTH_PENDING" || p.stage === "VISA_ISSUED") && (
              <button
                type="button"
                onClick={() => onVerifyMusaned(p)}
                data-tooltip={
                  p.musanedVerification?.summaryAr ||
                  (lang === "ar" ? "التحقق من حالة التأشيرة/العقد في مساند" : "Verify Musaned Visa Status")
                }
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  p.musanedVerification?.status === "verified"
                    ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                    : "border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {p.musanedVerification?.status === "verified"
                    ? lang === "ar"
                      ? "تم التحقق من مساند"
                      : "Musaned Verified"
                    : lang === "ar"
                      ? "تحقق من مساند الآن"
                      : "Verify Musaned"}
                </span>
              </button>
            )}

            {!isClosed && rbac.canUpdateStage && (
              <button
                type="button"
                onClick={() => onOpenStageUpdate(p)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#17243A] hover:bg-slate-50 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                {lang === "ar" ? "تحديث المرحلة" : "Update Stage"}
              </button>
            )}

            {p.stage === "ARRIVED_PENDING_HANDOVER" && rbac.canCompleteHandover && (
              <button
                type="button"
                onClick={() => onOpenHandoverGate(p)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#167D83] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#12686d] transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <FileCheck className="h-3.5 w-3.5 shrink-0" />
                {lang === "ar" ? "إتمام التسليم واعتماد التوظيف" : "Complete Handover"}
              </button>
            )}

            {isRescueEligible && (
              <button
                type="button"
                onClick={() => onJumpToMatchingRescue(p)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#D69A36] px-3 py-1.5 text-xs font-bold text-[#17243A] hover:bg-[#c48b2d] transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <UserCheck className="h-3.5 w-3.5 shrink-0" />
                {lang === "ar"
                  ? "إنقاذ طلب العميل — ترشيح بديل معتمد الآن"
                  : "Rescue Client — Nominate Replacement"}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (pinned) {
                  handleTogglePin();
                } else {
                  handleToggleOpen();
                }
              }}
              aria-expanded={expanded}
              title={
                pinned
                  ? lang === "ar"
                    ? "إلغاء تثبيت البطاقة"
                    : "Unpin card"
                  : lang === "ar"
                    ? "عرض/إخفاء التفاصيل — انقر مرتين للتثبيت"
                    : "Show/hide details — double-click to pin"
              }
              aria-label={
                pinned
                  ? lang === "ar"
                    ? "إلغاء تثبيت البطاقة"
                    : "Unpin card"
                  : lang === "ar"
                    ? "عرض/إخفاء التفاصيل"
                    : "Show/hide details"
              }
              className={`w-8 h-8 inline-flex items-center justify-center rounded-lg border transition-colors cursor-pointer shrink-0 ${
                pinned
                  ? "border-teal-700 bg-teal-700 text-white hover:bg-teal-800"
                  : "border-slate-200 bg-slate-50 text-slate-600 hover:border-teal-600/40 hover:text-teal-700 hover:bg-teal-50/60"
              }`}
            >
              {pinned ? (
                <Pin className="w-3.5 h-3.5" />
              ) : expanded ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {/* 24h Delegate Unresponsive Escalation Banner */}
        {p.sla.isUnresponsiveEscalated && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2">
            <div className="flex items-center gap-2 text-xs text-rose-800">
              <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
              <span>
                <strong className="font-bold">
                  {lang === "ar"
                    ? "المندوب لا يرد — تصعيد للإدارة:"
                    : "Delegate Unresponsive — Management Escalation:"}
                </strong>{" "}
                {lang === "ar"
                  ? `تم إرسال ${p.sla.pingCountInStage} تذكيرات متابعة وتجاوزت المهلة 24 ساعة دون تحديث للمرحلة.`
                  : `${p.sla.pingCountInStage} follow-up pings sent with >24h no update.`}
              </span>
            </div>

            {candidateDirectWaHref ? (
              <a
                href={candidateDirectWaHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-800 transition whitespace-nowrap shrink-0"
              >
                <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                {lang === "ar" ? "تواصل مباشر مع المرشحة واتساب" : "Direct Candidate WhatsApp"}
              </a>
            ) : rbac.canEditRecords ? (
              <button
                type="button"
                onClick={() => onOpenFullEdit(p)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                {lang === "ar"
                  ? "أضف رقم واتساب المرشحة للتواصل المباشر"
                  : "Add Candidate WhatsApp"}
              </button>
            ) : null}
          </div>
        )}
      </div>

      {/* Expanded Operational Details */}
      {expanded && (
        <div className="border-t border-slate-100 bg-slate-50/50 px-4 py-4 space-y-4">
          {/* Visual 6-Stage Milestone Pipeline */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold text-[#17243A]">
                {lang === "ar" ? "مسار الإجراء الخارجي (6 مراحل)" : "6-Stage External Pipeline"}
              </span>
              {p.cancellationReason && (
                <span className="text-[11px] font-semibold text-rose-700">
                  {lang === "ar" ? "سبب الإلغاء:" : "Cancellation Reason:"}{" "}
                  {lang === "ar"
                    ? CANCELLATION_REASON_LABELS[p.cancellationReason].ar
                    : CANCELLATION_REASON_LABELS[p.cancellationReason].en}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
              {PIPELINE_MILESTONES.map((step, idx) => {
                const skipMeta = p.skippedStages?.[step.key];
                const isSkipped = skipMeta?.status === "skipped_with_note";
                const isDone =
                  !isSkipped &&
                  (progress.isHandedOver ||
                    (!progress.isCancelled && idx < progress.currentIndex));
                const isCurrent =
                  !progress.isHandedOver &&
                  !progress.isCancelled &&
                  idx === progress.currentIndex;
                const isStepError =
                  (progress.isMedicalFailed && idx === 1) ||
                  (isCurrent && p.sla.slaStatus === "OVERDUE");

                const stageTooltip = isSkipped
                  ? `${lang === "ar" ? "تم التخطي — السبب:" : "Skipped — Reason:"} ${skipMeta.skipReason} (${skipMeta.skippedByName})`
                  : isDone
                    ? `${step.labelAr} (${lang === "ar" ? "مكتمل" : "Completed"})`
                    : undefined;

                return (
                  <div
                    key={step.key}
                    data-tooltip={stageTooltip}
                    className={`relative rounded-lg border px-2.5 py-2 text-xs transition ${
                      isSkipped
                        ? "border-amber-300 bg-amber-50 text-amber-900 font-semibold"
                        : isDone
                          ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
                          : isStepError
                            ? "border-rose-300 bg-rose-50 text-rose-900"
                            : isCurrent
                              ? "border-[#167D83] bg-white text-[#17243A] font-bold"
                              : "border-slate-200 bg-white/60 text-slate-400"
                    }`}
                  >
                    {isSkipped && (
                      <span
                        className="absolute -top-1.5 -end-1.5 w-4 h-4 rounded-full bg-amber-500 text-white text-[10px] font-extrabold flex items-center justify-center shadow-xs"
                        aria-label={lang === "ar" ? "مرحلة متخطاة بملاحظة" : "Skipped with note"}
                      >
                        ?
                      </span>
                    )}
                    <div className="flex items-center gap-1.5">
                      {isDone ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                      ) : isStepError ? (
                        <XCircle className="h-3.5 w-3.5 text-rose-600 shrink-0" />
                      ) : isCurrent ? (
                        <Clock className="h-3.5 w-3.5 text-[#167D83] shrink-0" />
                      ) : (
                        <span className="text-[10px] font-mono tabular-nums text-slate-400">
                          {idx + 1}
                        </span>
                      )}
                      <span className="truncate font-semibold">
                        {lang === "ar" ? step.labelAr : step.labelEn}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Structured Key Reference Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
              <div className="text-[11px] text-slate-500">
                {lang === "ar" ? "عقد مساند" : "Musaned Contract"}
              </div>
              <div dir="ltr" className="mt-0.5 font-mono font-semibold tabular-nums text-[#17243A] text-end">
                {p.musanedContractNo || "-"}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
              <div className="text-[11px] text-slate-500">
                {lang === "ar" ? "رقم التأشيرة" : "Visa Number"}
              </div>
              <div dir="ltr" className="mt-0.5 font-mono font-semibold tabular-nums text-[#17243A] text-end">
                {p.visaNumber || "-"}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
              <div className="text-[11px] text-slate-500">
                {lang === "ar" ? "الرحلة وموعد الوصول" : "Flight & Arrival"}
              </div>
              <div className="mt-0.5 font-semibold text-[#17243A] tabular-nums">
                {flightInfo.displayText}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
              <div className="text-[11px] text-slate-500">
                {lang === "ar" ? "حالة التسليم الرسمي" : "Official Handover"}
              </div>
              <div className="mt-0.5 font-semibold text-[#17243A]">
                {p.handover ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    {p.handover.recipientName}
                  </span>
                ) : (
                  <span className="text-slate-500">
                    {lang === "ar" ? "بانتظار إتمام البوابة الرسمية" : "Pending Official Gate"}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Manager / Supervisor Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              {rbac.canEditRecords && (
                <button
                  type="button"
                  onClick={() => onOpenFullEdit(p)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#17243A] hover:bg-slate-100 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Edit3 className="h-3.5 w-3.5 text-[#167D83]" />
                  {lang === "ar" ? "تعديل شامل للبيانات" : "Full Record Edit"}
                </button>
              )}

              {(settings.features.stageProofAttachmentsEnabled || p.attachments.length > 0) && (
                <button
                  type="button"
                  onClick={() => onOpenAttachments(p)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#17243A] hover:bg-slate-100 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-[#D69A36]" />
                  {lang === "ar"
                    ? `إدارة المرفقات (${p.attachments.length})`
                    : `Attachments (${p.attachments.length})`}
                </button>
              )}

              {isRescueEligible && (
                <button
                  type="button"
                  onClick={() => onOpenRescueModal(p)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D69A36] bg-[#D69A36]/10 px-2.5 py-1.5 text-xs font-semibold text-[#17243A] hover:bg-[#D69A36]/20 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <MessageCircle className="h-3.5 w-3.5 text-[#167D83]" />
                  {lang === "ar" ? "رسالة اعتذار وطمأنة العميل" : "Client Apology WhatsApp"}
                </button>
              )}
            </div>

            {p.handover && (
              <div className="text-[11px] text-emerald-800 tabular-nums">
                {lang === "ar" ? "تاريخ التسليم الموثّق:" : "Handed over:"}{" "}
                {formatShortTimestamp(p.handover.completedAt, lang)} ·{" "}
                <span dir="ltr" className="font-mono">
                  ID: {p.handover.recipientNationalId}
                </span>
              </div>
            )}
          </div>

          {/* Attachments Quick Preview List */}
          {p.attachments.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
              <div className="text-[11px] font-bold text-[#17243A]">
                {lang === "ar" ? "مرفقات إثبات المراحل ومحاضر التسليم" : "Stage Proof & Handover Attachments"}
              </div>
              <div className="divide-y divide-slate-100">
                {p.attachments.map((att) => {
                  const catInfo = ATTACHMENT_CATEGORY_LABELS[att.category] || {
                    ar: att.category,
                    en: att.category,
                  };
                  return (
                    <div
                      key={att.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="font-semibold text-[#17243A] truncate">
                          {att.fileName}
                        </span>
                        <span className="mx-1.5 text-slate-300">·</span>
                        <span className="text-slate-500">
                          {lang === "ar" ? catInfo.ar : catInfo.en}
                        </span>
                        <span className="mx-1.5 text-slate-300">·</span>
                        <span dir="ltr" className="text-[11px] text-slate-400 tabular-nums">
                          {formatFileSize(att.sizeBytes)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <a
                          href={`/api/v1/documents/${att.id}/download?inline=1`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#167D83] hover:underline whitespace-nowrap"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          {lang === "ar" ? "معاينة" : "Preview"}
                        </a>
                        <button
                          type="button"
                          onClick={() => handleDownloadAttachment(att.id, att.fileName)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-[#17243A] cursor-pointer whitespace-nowrap"
                        >
                          <Download className="h-3.5 w-3.5" />
                          {lang === "ar" ? "تحميل" : "Download"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Timeline History with Manager/Supervisor Inline Note Edit */}
          <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
            <div className="text-[11px] font-bold text-[#17243A]">
              {lang === "ar" ? "سجل المتابعة والجدول الزمني" : "Procedure Activity Timeline"}
            </div>
            <div className="space-y-2 max-h-52 overflow-y-auto pe-1">
              {p.timeline.map((entry) => (
                <div
                  key={entry.id || `${entry.timestamp}-${entry.index}`}
                  className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2 last:border-b-0 last:pb-0 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                      <span className="font-bold text-[#17243A]">{localizeStatus(entry.stage, lang)}</span>
                      <span>·</span>
                      <span>{entry.actorName}</span>
                      <span>·</span>
                      <span dir="ltr" className="tabular-nums">
                        {formatShortTimestamp(entry.timestamp, lang)}
                      </span>
                      {entry.editedAt && (
                        <span className="text-[10px] text-amber-700 font-semibold">
                          ({lang === "ar" ? `معدّل بواسطة ${entry.editedByName || "الإدارة"}` : "Edited"})
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-slate-700 leading-relaxed">{entry.note}</p>
                  </div>
                  {rbac.canEditRecords && (
                    <button
                      type="button"
                      onClick={() => onEditTimelineNote(p, entry.index, entry.note)}
                      title={lang === "ar" ? "تعديل الملاحظة" : "Edit note"}
                      className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-[#167D83] transition cursor-pointer shrink-0"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {canViewSectionLogs && (
            <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
              <button
                type="button"
                onClick={() => setShowProcedureLog((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#167D83] hover:underline cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{lang === "ar" ? "سجل الإجراءات" : "Procedures Activity Log"}</span>
                {showProcedureLog ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
              {showProcedureLog && (
                <EntityActivityLogPanel
                  entityType="candidate"
                  entityId={p.candidateId}
                  entityName={`${p.candidateName} (${p.code})`}
                  mode="section"
                  defaultModule="procedures"
                  onToast={onToast}
                />
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
