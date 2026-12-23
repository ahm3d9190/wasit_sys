import React, { useState, useRef, useEffect } from "react";
import {
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  ExternalLink,
  MessageCircle,
  CheckCircle2,
  RefreshCw,
  XCircle,
  AlertTriangle,
  PhoneCall,
  UserCheck,
  Sparkles,
  Users,
  CalendarClock,
} from "lucide-react";
import type { InterviewFeatureFlags } from "../../shared/types.ts";
import { EntityActivityLogPanel } from "../logs/EntityActivityLogPanel.tsx";
import { EntityJumpLink } from "../ui/EntityJumpLink.tsx";
import {
  buildClientInterviewReminder,
  buildDelegateInterviewReminder,
  buildRescheduleWhatsAppNotice,
  buildWhatsAppLink,
  getCandidateLocalTimeHint,
  isWithinStartWindow,
  type EnrichedInterview,
  type EnrichedInterviewAttempt,
  type InterviewMessageAudience,
  type InterviewRbac,
} from "../../lib/interviewsSmartFilter.ts";
import { InterviewReminderComposerModal } from "./InterviewReminderComposerModal.tsx";
import {
  BTN_DANGER,
  BTN_PRIMARY,
  BTN_SECONDARY,
  BTN_TEAL,
  StatusText,
  formatDateTime,
} from "../ui.tsx";
import { useI18n } from "../../i18n.tsx";

interface InterviewCardProps {
  interview: EnrichedInterview;
  features: InterviewFeatureFlags;
  rbac: InterviewRbac;
  officeName: string;
  highlighted?: boolean;
  onOpenCompanion: (iv: EnrichedInterview) => void;
  onOpenOutcome: (iv: EnrichedInterview, attempt?: EnrichedInterviewAttempt) => void;
  onOpenReschedule: (iv: EnrichedInterview) => void;
  onOpenCancel: (iv: EnrichedInterview) => void;
  onQuickReschedule: (
    iv: EnrichedInterview,
    mode: "PLUS_1H" | "TOMORROW_SAME" | "AWAIT_CLIENT"
  ) => Promise<{ newScheduledAt: string; reason: string } | null>;
  onStartCallLogged: (iv: EnrichedInterview) => void;
  onDirectAtomicBook: (iv: EnrichedInterview) => Promise<void>;
  onNominateReplacement: (iv: EnrichedInterview) => void;
  onOpenWhatsAppChat?: (iv: EnrichedInterview) => void;
  canViewSectionLogs?: boolean;
}

export function InterviewCard({
  interview,
  features,
  rbac,
  officeName,
  highlighted,
  onOpenCompanion,
  onOpenOutcome,
  onOpenReschedule,
  onOpenCancel,
  onQuickReschedule,
  onStartCallLogged,
  onDirectAtomicBook,
  onNominateReplacement,
  onOpenWhatsAppChat,
  canViewSectionLogs = false,
}: InterviewCardProps) {
  const { lang } = useI18n();
  const isAr = lang === "ar";

  const [pinned, setPinned] = useState(Boolean(highlighted));
  const [showInterviewLog, setShowInterviewLog] = useState(false);
  const [quickBusy, setQuickBusy] = useState<string | null>(null);
  const [bookingBusy, setBookingBusy] = useState(false);
  const [quickReschedNotice, setQuickReschedNotice] = useState<{
    newScheduledAt: string;
    reason: string;
  } | null>(null);
  const [reminderModalAudience, setReminderModalAudience] =
    useState<InterviewMessageAudience | null>(null);
  useEffect(() => {
    if (highlighted) setPinned(true);
  }, [highlighted]);

  const isExpanded = pinned;

  const latest = interview.attempts[0];
  const activeScheduled = interview.attempts.find((a) => a.status === "SCHEDULED");
  const isFinalized = interview.offerStatus === "ACCEPTED_BY_CUSTOMER" || Boolean(interview.reservationId);
  const showStartNow = Boolean(activeScheduled && isWithinStartWindow(activeScheduled.scheduledAt));
  const tzHint = getCandidateLocalTimeHint(latest?.scheduledAt, interview.candidateNationality, lang);
  const noShowCount = interview.attempts.filter((a) => a.status === "NO_SHOW").length;

  const clientWaHref = buildWhatsAppLink(
    interview.customerPhoneRaw,
    buildClientInterviewReminder(interview, officeName, lang)
  );
  const delegateWaHref = buildWhatsAppLink(
    latest?.delegateWhatsappPhone || null,
    buildDelegateInterviewReminder(interview, officeName, lang)
  );
  const startNowHref = activeScheduled?.meetingUrl || clientWaHref || null;

  const isAwaitingDirectBook =
    latest?.status === "COMPLETED_ACCEPTED" &&
    !isFinalized &&
    features.directAtomicBookingEnabled &&
    rbac.canManageRequests;

  const needsReplacement =
    latest?.status === "COMPLETED_REJECTED" || latest?.status === "CANDIDATE_WITHDREW";

  const handleQuickClick = async (mode: "PLUS_1H" | "TOMORROW_SAME" | "AWAIT_CLIENT") => {
    setQuickBusy(mode);
    try {
      const res = await onQuickReschedule(interview, mode);
      if (res) {
        setQuickReschedNotice(res);
      }
    } finally {
      setQuickBusy(null);
    }
  };

  const handleAtomicBook = async () => {
    setBookingBusy(true);
    try {
      await onDirectAtomicBook(interview);
    } finally {
      setBookingBusy(false);
    }
  };

  const rescheduleNoticeWaHref =
    quickReschedNotice && interview.customerPhoneRaw
      ? buildWhatsAppLink(
          interview.customerPhoneRaw,
          buildRescheduleWhatsAppNotice(
            interview,
            quickReschedNotice.newScheduledAt,
            quickReschedNotice.reason,
            officeName,
            lang
          )
        )
      : null;

  return (
    <div
      className={`rounded-xl border bg-white transition-colors ${
        highlighted
          ? "border-[#167D83] ring-1 ring-[#167D83]/30"
          : isExpanded
            ? "border-slate-300"
            : "border-slate-200 hover:border-slate-300"
      }`}
    >
      {/* Compact Default Row */}
      <div className="px-4 py-3 flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        {/* Left / Start Identity Block */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => setPinned((p) => !p)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setPinned((p) => !p);
            }
          }}
          className="min-w-0 flex-1 cursor-pointer text-start"
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <span dir="ltr" className="font-mono tabular-nums font-bold text-[#17243A]">
              {interview.offerCode}
            </span>
            <span className="text-slate-300">·</span>
            <EntityJumpLink
              entityType="request"
              entityId={interview.requestId}
              label={interview.requestCode}
              className="font-mono tabular-nums text-xs text-slate-600"
            />
            <span className="text-slate-300">·</span>
            {latest && <StatusText status={latest.status} />}
            {interview.attempts.length > 1 && (
              <>
                <span className="text-slate-300">·</span>
                <span className="font-semibold text-[#D69A36] tabular-nums">
                  {isAr ? `المحاولة ${interview.attempts.length}` : `Attempt #${interview.attempts.length}`}
                </span>
              </>
            )}
            {noShowCount > 0 && latest?.status === "NO_SHOW" && (
              <>
                <span className="text-slate-300">·</span>
                <span className="font-semibold text-amber-700 tabular-nums">
                  {isAr ? `عدم رد (${noShowCount})` : `No-Show (${noShowCount})`}
                </span>
              </>
            )}
            {latest?.startedAt && (
              <>
                <span className="text-slate-300">·</span>
                <span className="text-emerald-700 font-medium">
                  {isAr ? "بدأت المكالمة" : "Call Started"}
                </span>
              </>
            )}
            {isFinalized && (
              <>
                <span className="text-slate-300">·</span>
                <span className="font-semibold text-emerald-700">
                  {isAr ? "محجوز ذرياً" : "Atomically Booked"}
                </span>
              </>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <EntityJumpLink
              entityType="candidate"
              entityId={interview.candidateId}
              label={interview.candidateName}
              className="text-sm font-bold text-[#17243A] truncate max-w-[260px]"
            />
            <span className="text-xs text-slate-500">
              {interview.candidateNationality} · {interview.candidateProfession}
            </span>
            <span className="text-slate-300 hidden sm:inline">|</span>
            <span className="text-xs font-semibold text-slate-700 truncate max-w-[240px] inline-flex items-center gap-1">
              <span>{isAr ? "العميل:" : "Client:"}</span>
              <EntityJumpLink
                entityType="client"
                entityId={interview.customerId}
                label={interview.customerName}
                className="text-xs font-semibold text-slate-700"
              />
            </span>
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-[#167D83]" />
              <span dir="ltr" className="font-mono tabular-nums font-medium text-slate-700">
                {latest ? formatDateTime(latest.scheduledAt) : "-"}
              </span>
            </span>
            <span dir="ltr" className="font-mono tabular-nums text-slate-500">
              {interview.customerPhone || "-"}
            </span>
            {latest?.nextFollowUpAt && latest.status === "NO_SHOW" && (
              <span className="text-amber-700 font-medium">
                {isAr ? "متابعة بعد ساعتين:" : "2h Retry:"}{" "}
                <span dir="ltr" className="font-mono tabular-nums">
                  {formatDateTime(latest.nextFollowUpAt)}
                </span>
              </span>
            )}
          </div>
        </div>

        {/* Right / End Primary Actions */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {showStartNow && startNowHref && (
            <a
              href={startNowHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onStartCallLogged(interview)}
              className={`${BTN_TEAL} text-xs py-1.5 px-2.5 whitespace-nowrap shrink-0`}
            >
              <PhoneCall className="h-3.5 w-3.5" />
              {isAr ? "ابدأ المقابلة الآن" : "Start Interview Now"}
            </a>
          )}

          {!rbac.hideClientPhones && interview.customerPhoneRaw && onOpenWhatsAppChat && (
            <button
              type="button"
              onClick={() => onOpenWhatsAppChat(interview)}
              className={`${BTN_SECONDARY} text-xs py-1.5 px-2.5 whitespace-nowrap shrink-0 text-emerald-700 border-emerald-200 hover:bg-emerald-50`}
            >
              <MessageCircle className="h-3.5 w-3.5" />
              {isAr ? "💬 فتح المحادثة" : "💬 Open Chat"}
            </button>
          )}

          {features.liveCompanionEnabled && (
            <button
              type="button"
              onClick={() => onOpenCompanion(interview)}
              className={`${BTN_SECONDARY} text-xs py-1.5 px-2.5 whitespace-nowrap shrink-0`}
            >
              <FileText className="h-3.5 w-3.5 text-[#167D83]" />
              {isAr ? "بطاقة المرشحة للمقابلة" : "Candidate Card"}
            </button>
          )}

          {rbac.canRecordOutcome && !isFinalized && (
            <button
              type="button"
              onClick={() => onOpenOutcome(interview)}
              className={`${BTN_PRIMARY} text-xs py-1.5 px-2.5 whitespace-nowrap shrink-0`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {latest?.status === "SCHEDULED"
                ? isAr
                  ? "تسجيل النتيجة"
                  : "Record Outcome"
                : isAr
                  ? "تعديل النتيجة"
                  : "Edit Outcome"}
            </button>
          )}

          {isAwaitingDirectBook && (
            <button
              type="button"
              disabled={bookingBusy}
              onClick={handleAtomicBook}
              className={`${BTN_TEAL} text-xs py-1.5 px-2.5 whitespace-nowrap shrink-0`}
            >
              <UserCheck className="h-3.5 w-3.5" />
              {bookingBusy
                ? isAr
                  ? "جارٍ الحجز..."
                  : "Booking..."
                : isAr
                  ? "اعتماد الحجز الذري"
                  : "Atomic Reserve"}
            </button>
          )}

          <button
            type="button"
            onClick={() => setPinned((p) => !p)}
            aria-expanded={isExpanded}
            aria-label={isAr ? "توسيع أو طي التفاصيل" : "Toggle details"}
            className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-[#17243A] cursor-pointer"
          >
            {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Expanded Detail Panel */}
      {isExpanded && (
        <div className="border-t border-slate-200 bg-slate-50/70 px-4 py-3.5 space-y-3 text-xs">
          {/* Row 1: Timezone Conversion + Delegate & Meeting Info + WhatsApp Reminders */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pb-3 border-b border-slate-200">
            <div>
              <div className="text-[11px] font-semibold text-slate-500">
                {isAr ? "توقيت المقابلة (الرياض مقابل بلد المرشحة)" : "Timezone Conversion (Riyadh vs Candidate)"}
              </div>
              {tzHint ? (
                <div className="mt-1 space-y-0.5 text-slate-700">
                  <div>
                    {isAr ? "الرياض:" : "Riyadh:"}{" "}
                    <span dir="ltr" className="font-mono tabular-nums font-semibold text-[#17243A]">
                      {tzHint.riyadhTime}
                    </span>
                  </div>
                  <div>
                    {tzHint.candidateCity}:{" "}
                    <span dir="ltr" className="font-mono tabular-nums font-semibold text-[#167D83]">
                      {tzHint.candidateTime}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="mt-1 text-slate-500">
                  {isAr ? "التوقيت المعتمد: الرياض (Asia/Riyadh)" : "Standard time: Riyadh (Asia/Riyadh)"}
                </div>
              )}
            </div>

            <div>
              <div className="text-[11px] font-semibold text-slate-500">
                {isAr ? "تنسيق الأطراف ورابط الاجتماع" : "Coordination & Call Link"}
              </div>
              <div className="mt-1 space-y-1 text-slate-700">
                <div>
                  {isAr ? "المنسق:" : "Coordinator:"}{" "}
                  <span className="font-medium text-[#17243A]">{interview.coordinatorName}</span>
                </div>
                {latest?.delegateWhatsappPhone && (
                  <div>
                    {isAr ? "واتساب المندوب/المرشحة:" : "Delegate/Candidate WA:"}{" "}
                    <span dir="ltr" className="font-mono tabular-nums font-medium">
                      {latest.delegateWhatsappPhone}
                    </span>
                  </div>
                )}
                {latest?.meetingUrl && (
                  <div className="flex items-center gap-1">
                    <ExternalLink className="h-3 w-3 text-[#167D83] shrink-0" />
                    <a
                      href={latest.meetingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => onStartCallLogged(interview)}
                      className="text-[#167D83] hover:underline truncate max-w-[220px]"
                      dir="ltr"
                    >
                      {latest.meetingUrl}
                    </a>
                  </div>
                )}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-semibold text-slate-500 mb-1.5">
                {isAr ? "تذكيرات واتساب (قوالب قابلة للتعديل)" : "WhatsApp Reminders (Editable Templates)"}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {interview.customerPhoneRaw && !interview.customerPhoneMasked ? (
                  <button
                    type="button"
                    onClick={() => setReminderModalAudience("CLIENT")}
                    className={`${BTN_SECONDARY} text-xs py-1 px-2.5 whitespace-nowrap cursor-pointer`}
                  >
                    <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                    {isAr ? "تذكير العميل" : "Remind Client"}
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-400">
                    {interview.customerPhoneMasked
                      ? isAr
                        ? "رقم العميل محجوب بالصلاحية"
                        : "Client phone masked by RBAC"
                      : isAr
                        ? "لا يوجد رقم للعميل"
                        : "No client phone"}
                  </span>
                )}

                {delegateWaHref && (
                  <button
                    type="button"
                    onClick={() => setReminderModalAudience("DELEGATE")}
                    className={`${BTN_SECONDARY} text-xs py-1 px-2.5 whitespace-nowrap cursor-pointer`}
                  >
                    <Users className="h-3.5 w-3.5 text-[#167D83]" />
                    {isAr ? "تذكير المندوب / المرشحة" : "Remind Delegate"}
                  </button>
                )}
              </div>
              {!interview.customerConsentNotifications && (
                <div className="mt-1.5 flex items-center gap-1 text-[11px] text-amber-700">
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  <span>
                    {isAr
                      ? "تنبيه: العميل لم يفعّل موافقة الإشعارات الآلية"
                      : "Warning: Client opted out of automated notifications"}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Row 2: Quick Reschedule Shortcuts & Secondary Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
            <div className="flex flex-wrap items-center gap-1.5">
              {features.quickRescheduleEnabled && rbac.canReschedule && !isFinalized && (
                <>
                  <span className="text-[11px] font-semibold text-slate-500 me-1 inline-flex items-center gap-1">
                    <CalendarClock className="h-3.5 w-3.5 text-[#D69A36]" />
                    {isAr ? "إعادة جدولة سريعة:" : "Quick Reschedule:"}
                  </span>
                  <button
                    type="button"
                    disabled={quickBusy !== null}
                    onClick={() => handleQuickClick("PLUS_1H")}
                    className={`${BTN_SECONDARY} text-[11px] py-1 px-2 whitespace-nowrap`}
                  >
                    {quickBusy === "PLUS_1H" ? "..." : isAr ? "+1 ساعة" : "+1 Hour"}
                  </button>
                  <button
                    type="button"
                    disabled={quickBusy !== null}
                    onClick={() => handleQuickClick("TOMORROW_SAME")}
                    className={`${BTN_SECONDARY} text-[11px] py-1 px-2 whitespace-nowrap`}
                  >
                    {quickBusy === "TOMORROW_SAME" ? "..." : isAr ? "غداً نفس الموعد" : "Tomorrow Same Time"}
                  </button>
                  <button
                    type="button"
                    disabled={quickBusy !== null}
                    onClick={() => handleQuickClick("AWAIT_CLIENT")}
                    className={`${BTN_SECONDARY} text-[11px] py-1 px-2 whitespace-nowrap`}
                  >
                    {quickBusy === "AWAIT_CLIENT"
                      ? "..."
                      : isAr
                        ? "تأجيل بانتظار رد العميل"
                        : "Postpone Awaiting Client"}
                  </button>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {needsReplacement && (
                <button
                  type="button"
                  onClick={() => onNominateReplacement(interview)}
                  className={`${BTN_TEAL} text-xs py-1 px-2.5 whitespace-nowrap`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {isAr ? "ترشيح مرشحة بديلة" : "Nominate Replacement"}
                </button>
              )}
              {rbac.canReschedule && !isFinalized && (
                <button
                  type="button"
                  onClick={() => onOpenReschedule(interview)}
                  className={`${BTN_SECONDARY} text-xs py-1 px-2.5 whitespace-nowrap`}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {isAr ? "إعادة جدولة مخصصة" : "Custom Reschedule"}
                </button>
              )}
              {rbac.canCancel && activeScheduled && !isFinalized && (
                <button
                  type="button"
                  onClick={() => onOpenCancel(interview)}
                  className={`${BTN_DANGER} text-xs py-1 px-2.5 whitespace-nowrap`}
                >
                  <XCircle className="h-3.5 w-3.5" />
                  {isAr ? "إلغاء الموعد" : "Cancel Slot"}
                </button>
              )}
            </div>
          </div>

          {/* Pre-filled WhatsApp Reschedule Notice Bar after 1-click quick reschedule */}
          {quickReschedNotice && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
              <span>
                {isAr
                  ? `تم تحديث الموعد سريعاً (${formatDateTime(quickReschedNotice.newScheduledAt)}). يمكنك إرسال إشعار واتساب جاهز للعميل:`
                  : `Rescheduled to ${formatDateTime(quickReschedNotice.newScheduledAt)}. Send pre-filled WhatsApp notice:`}
              </span>
              <div className="flex items-center gap-2">
                {rescheduleNoticeWaHref && (
                  <a
                    href={rescheduleNoticeWaHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${BTN_TEAL} text-[11px] py-1 px-2.5`}
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    {isAr ? "إرسال إشعار إعادة الجدولة" : "Send WA Notice"}
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setQuickReschedNotice(null)}
                  className="text-emerald-700 hover:underline text-[11px]"
                >
                  {isAr ? "إخفاء" : "Dismiss"}
                </button>
              </div>
            </div>
          )}

          {/* Row 3: Full Attempts / Reschedule / Outcome History */}
          <div>
            <div className="text-[11px] font-bold text-[#17243A] mb-1.5">
              {isAr
                ? `سجل المحاولات وإعادة الجدولة والنتائج (${interview.attempts.length})`
                : `Attempts, Reschedules & Outcomes History (${interview.attempts.length})`}
            </div>
            <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
              {interview.attempts.map((a) => (
                <div
                  key={a.id}
                  className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-3 py-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-mono tabular-nums font-bold text-[#17243A]">
                        #{a.attemptNumber}
                      </span>
                      <span dir="ltr" className="font-mono tabular-nums text-slate-700">
                        {formatDateTime(a.scheduledAt)}
                      </span>
                      <span className="text-slate-300">·</span>
                      <StatusText status={a.status} />
                      {a.startedAt && (
                        <>
                          <span className="text-slate-300">·</span>
                          <span className="text-[11px] text-emerald-700">
                            {isAr ? "بدأت:" : "Started:"}{" "}
                            <span dir="ltr" className="font-mono tabular-nums">
                              {formatDateTime(a.startedAt)}
                            </span>
                          </span>
                        </>
                      )}
                    </div>
                    {a.rescheduleReason && (
                      <div className="text-[11px] text-slate-600">
                        {isAr ? "سبب إعادة الجدولة:" : "Reschedule reason:"} {a.rescheduleReason}
                      </div>
                    )}
                    {a.outcomeNotes && (
                      <div className="text-[11px] text-slate-700">
                        {isAr ? "الملاحظات:" : "Notes:"} {a.outcomeNotes}
                      </div>
                    )}
                  </div>

                  {rbac.canRecordOutcome && !isFinalized && a.status !== "RESCHEDULED" && (
                    <button
                      type="button"
                      onClick={() => onOpenOutcome(interview, a)}
                      className="shrink-0 text-[11px] font-semibold text-[#167D83] hover:underline self-start sm:self-center"
                    >
                      {isAr ? "تعديل هذه المحاولة" : "Edit Attempt"}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {canViewSectionLogs && (
            <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5">
              <button
                type="button"
                onClick={() => setShowInterviewLog((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#167D83] hover:underline cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{isAr ? "سجل المقابلة" : "Interview Activity Log"}</span>
                {showInterviewLog ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
              {showInterviewLog && (
                <EntityActivityLogPanel
                  entityType="candidate"
                  entityId={interview.candidateId}
                  entityName={`${interview.candidateName} (${interview.offerCode})`}
                  taskRefId={interview.id}
                  entityCode={interview.offerCode}
                  mode="section"
                  defaultModule="interviews"
                />
              )}
            </div>
          )}
        </div>
      )}

      <InterviewReminderComposerModal
        open={Boolean(reminderModalAudience)}
        interview={interview}
        officeName={officeName}
        initialAudience={reminderModalAudience || "CLIENT"}
        onClose={() => setReminderModalAudience(null)}
      />
    </div>
  );
}
