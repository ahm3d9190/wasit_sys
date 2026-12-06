import React, { useState, useEffect, useMemo } from "react";
import {
  AlertTriangle,
  Clock,
  MessageCircle,
  Sparkles,
  CheckCircle2,
  UserCheck,
  ShieldCheck,
  CalendarPlus,
} from "lucide-react";
import type { InterviewAttemptStatus, InterviewFeatureFlags } from "../../shared/types.ts";
import { SmartCombobox } from "../ui/SmartCombobox.tsx";
import { LatinDateTimeInput } from "../ui/LatinDateTimeInput.tsx";
import { useProtectedModalState } from "../../hooks/useProtectedModalState.ts";
import {
  QUICK_OUTCOME_TAGS,
  buildBatchScheduleWhatsApp,
  buildRescheduleWhatsAppNotice,
  buildWhatsAppLink,
  fromDatetimeLocalValue,
  getCandidateLocalTimeHint,
  toDatetimeLocalValue,
  type EnrichedInterview,
  type EnrichedInterviewAttempt,
  type EnrichedOpenOffer,
  type InterviewConflictItem,
  type InterviewRbac,
} from "../../lib/interviewsSmartFilter.ts";
import { apiRequest } from "../../lib/api.ts";
import {
  BTN_DANGER,
  BTN_PRIMARY,
  BTN_SECONDARY,
  BTN_TEAL,
  Field,
  INPUT_CLS,
  InlineAlert,
  Modal,
  formatDateTime,
} from "../ui.tsx";
import { useI18n } from "../../i18n.tsx";

function defaultNextHourLocal(): string {
  const d = new Date(Date.now() + 60 * 60_000);
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
  return toDatetimeLocalValue(d);
}

// ============================================================================
// 1. Schedule Single Interview Modal (Auto-fill Phone, Timezone Hint & Conflict Detector)
// ============================================================================
interface ScheduleInterviewModalProps {
  open: boolean;
  onClose: () => void;
  openOffers: EnrichedOpenOffer[];
  features: InterviewFeatureFlags;
  rbac: InterviewRbac;
  onSuccess: () => Promise<void>;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}

export function ScheduleInterviewModal({
  open,
  onClose,
  openOffers,
  features,
  rbac,
  onSuccess,
  onToast,
}: ScheduleInterviewModalProps) {
  const { lang } = useI18n();
  const isAr = lang === "ar";
  const selectableOffers = useMemo(
    () => openOffers.filter((o) => !o.hasActiveScheduled),
    [openOffers]
  );

  const [offerId, setOfferId] = useState("");
  const [scheduledLocal, setScheduledLocal] = useState(defaultNextHourLocal());
  const [whatsappPhone, setWhatsappPhone] = useState("");
  const [delegatePhone, setDelegatePhone] = useState("");
  const [meetingUrl, setMeetingUrl] = useState("");
  const [conflicts, setConflicts] = useState<InterviewConflictItem[]>([]);
  const [suggestedSlot, setSuggestedSlot] = useState<string | null>(null);
  const [checkingConflicts, setCheckingConflicts] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedOffer = useMemo(
    () => selectableOffers.find((o) => o.id === offerId) || null,
    [selectableOffers, offerId]
  );

  useProtectedModalState(open, () => {
    const first = selectableOffers[0] || null;
    setOfferId(first?.id || "");
    setScheduledLocal(defaultNextHourLocal());
    setWhatsappPhone(first ? first.customerPhoneRaw || first.customerPhone : "");
    setDelegatePhone("");
    setMeetingUrl("");
    setConflicts([]);
    setSuggestedSlot(null);
    setError(null);
  });

  useEffect(() => {
    if (selectedOffer) {
      setWhatsappPhone(selectedOffer.customerPhoneRaw || selectedOffer.customerPhone);
    }
  }, [selectedOffer]);

  // Real-time Conflict Detection (±30 mins)
  useEffect(() => {
    if (!open || !features.conflictDetectorEnabled || !offerId || !scheduledLocal) {
      setConflicts([]);
      setSuggestedSlot(null);
      return;
    }
    const iso = fromDatetimeLocalValue(scheduledLocal);
    if (!iso) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setCheckingConflicts(true);
      try {
        const res = await apiRequest<{
          enabled: boolean;
          conflicts: InterviewConflictItem[];
          suggestedSlot: string | null;
        }>("/interviews/check-conflicts", {
          method: "POST",
          body: {
            offerId,
            scheduledAt: iso,
            delegateWhatsappPhone: delegatePhone.trim() || undefined,
          },
          skipOfflineQueue: true,
        });
        if (!cancelled) {
          setConflicts(res.conflicts || []);
          setSuggestedSlot(res.suggestedSlot || null);
        }
      } catch {
        // Ignore transient conflict preview error
      } finally {
        if (!cancelled) setCheckingConflicts(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, features.conflictDetectorEnabled, offerId, scheduledLocal, delegatePhone]);

  const scheduledIso = fromDatetimeLocalValue(scheduledLocal);
  const scheduledMs = scheduledIso ? new Date(scheduledIso).getTime() : NaN;
  const isPastScheduled = Boolean(
    scheduledLocal && (!scheduledIso || !Number.isFinite(scheduledMs) || scheduledMs <= Date.now())
  );
  const tzHint = getCandidateLocalTimeHint(scheduledIso, selectedOffer?.candidateNationality, lang);

  const submitSchedule = async (forceIgnoreConflicts = false) => {
    if (!offerId || !scheduledIso) {
      setError(isAr ? "يرجى اختيار العرض وتحديد تاريخ ووقت المقابلة" : "Select an offer and date/time");
      return;
    }
    if (!Number.isFinite(scheduledMs) || scheduledMs <= Date.now()) {
      setError(
        isAr
          ? "لا يمكن جدولة مقابلة في تاريخ أو وقت ماضٍ — يرجى اختيار تاريخ ووقت مستقبلي"
          : "Cannot schedule an interview in the past — select a future date and time"
      );
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiRequest("/interviews/schedule", {
        method: "POST",
        body: {
          offerId,
          scheduledAt: scheduledIso,
          whatsappPhone: whatsappPhone.trim() || undefined,
          delegateWhatsappPhone: delegatePhone.trim() || undefined,
          meetingUrl: meetingUrl.trim() || undefined,
          forceIgnoreConflicts,
        },
      });
      onToast("success", isAr ? "تمت جدولة مقابلة WhatsApp بنجاح" : "WhatsApp interview scheduled");
      await onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? "تعذرت الجدولة" : "Scheduling failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isAr ? "جدولة مقابلة WhatsApp جديدة" : "Schedule New WhatsApp Interview"}
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}

        {selectableOffers.length === 0 ? (
          <InlineAlert tone="warn">
            {isAr
              ? "لا توجد عروض مفتوحة متاحة للجدولة حالياً (تأكد من وجود عرض بحالة «معروض» من قسم المطابقة والعروض)."
              : "No open unscheduled offers available. Create an offer in Matching & Offers first."}
          </InlineAlert>
        ) : (
          <>
            <Field label={isAr ? "اختر العرض المفتوح" : "Select Open Offer"} required>
              <SmartCombobox
                value={offerId}
                onChange={setOfferId}
                options={selectableOffers.map((o) => ({
                  value: o.id,
                  label: `${o.code} (${o.requestCode}) — ${o.candidateName}`,
                  subtitle: `${o.candidateNationality} ← ${o.customerName}`,
                  keywords: [o.code, o.requestCode, o.candidateName, o.candidateNationality, o.customerName],
                }))}
                placeholder={isAr ? "ابحث برقم العرض أو الطلب أو اسم المرشحة أو العميل..." : "Search offer, request, candidate, or client..."}
                inputClassName={INPUT_CLS}
              />
            </Field>

            {selectedOffer && !selectedOffer.customerConsentNotifications && (
              <InlineAlert tone="warn">
                {isAr
                  ? "تنبيه: العميل لم يفعّل موافقة الإشعارات الآلية — تأكد من التواصل معه وفق سياسة المكتب."
                  : "Notice: Client opted out of automated notifications."}
              </InlineAlert>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label={isAr ? "تاريخ ووقت المقابلة (توقيت الرياض)" : "Date & Time (Riyadh)"} required>
                <LatinDateTimeInput
                  value={scheduledLocal}
                  onChange={setScheduledLocal}
                  required
                  isAr={isAr}
                />
                {isPastScheduled && (
                  <p role="alert" className="mt-1 text-[11px] font-semibold text-[#DC2626]">
                    {isAr
                      ? "لا يمكن جدولة مقابلة في تاريخ أو وقت في الماضي"
                      : "Cannot select a past date or time"}
                  </p>
                )}
              </Field>

              <Field
                label={isAr ? "رقم واتساب العميل" : "Client WhatsApp Phone"}
                required
                hint={
                  rbac.hideClientPhones
                    ? isAr
                      ? "محجوب حسب صلاحيتك — سيتم استخدام رقم العميل المحفوظ تلقائياً"
                      : "Masked by RBAC — stored client number will be used automatically"
                    : undefined
                }
              >
                <input
                  type="text"
                  dir="ltr"
                  value={whatsappPhone}
                  onChange={(e) => setWhatsappPhone(e.target.value)}
                  disabled={rbac.hideClientPhones}
                  placeholder="+9665XXXXXXXX"
                  className={`${INPUT_CLS} font-mono tabular-nums`}
                />
              </Field>
            </div>

            {/* Timezone Conversion Hint */}
            {tzHint && (
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                <Clock className="h-4 w-4 text-[#D69A36] shrink-0" />
                <span>
                  {isAr ? "تحويل التوقيت المحلي:" : "Local Time Hint:"}{" "}
                  {isAr ? "الرياض" : "Riyadh"}{" "}
                  <strong dir="ltr" className="font-mono tabular-nums text-[#17243A]">
                    {tzHint.riyadhTime}
                  </strong>
                  {" ⇄ "}
                  {tzHint.candidateCity}{" "}
                  <strong dir="ltr" className="font-mono tabular-nums text-[#167D83]">
                    {tzHint.candidateTime}
                  </strong>
                </span>
              </div>
            )}

            {/* Conflict Detector Warning */}
            {features.conflictDetectorEnabled && conflicts.length > 0 && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2 text-xs text-amber-900">
                <div className="flex items-center gap-2 font-bold">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>
                    {isAr
                      ? `تم رصد تعارض في الموعد ضمن نطاق ±30 دقيقة (${conflicts.length})`
                      : `Schedule conflict detected within ±30 minutes (${conflicts.length})`}
                  </span>
                </div>
                <ul className="space-y-1 ps-5 list-disc">
                  {conflicts.map((c, idx) => (
                    <li key={idx}>
                      <span dir="ltr" className="font-mono font-semibold">
                        {c.offerCode}
                      </span>{" "}
                      — {c.candidateName} / {c.customerName} (
                      <span dir="ltr" className="font-mono tabular-nums">
                        {formatDateTime(c.scheduledAt)}
                      </span>
                      )
                    </li>
                  ))}
                </ul>
                {suggestedSlot && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-amber-200">
                    <span>
                      {isAr ? "أقرب موعد متاح مقترح:" : "Nearest open slot:"}{" "}
                      <strong dir="ltr" className="font-mono tabular-nums">
                        {formatDateTime(suggestedSlot)}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setScheduledLocal(toDatetimeLocalValue(suggestedSlot))}
                      className={`${BTN_TEAL} text-[11px] py-1 px-2.5`}
                    >
                      {isAr ? "استخدام أقرب موعد متاح" : "Use Suggested Slot"}
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field
                label={isAr ? "رقم واتساب المندوب الخارجي / المرشحة (اختياري)" : "Delegate / Candidate WhatsApp (Optional)"}
              >
                <input
                  type="text"
                  dir="ltr"
                  value={delegatePhone}
                  onChange={(e) => setDelegatePhone(e.target.value)}
                  placeholder="+639XXXXXXXXX"
                  className={`${INPUT_CLS} font-mono tabular-nums`}
                />
              </Field>

              <Field
                label={isAr ? "رابط مكالمة المقابلة (اختياري — HTTPS)" : "Meeting Call Link (Optional — HTTPS)"}
              >
                <input
                  type="url"
                  dir="ltr"
                  value={meetingUrl}
                  onChange={(e) => setMeetingUrl(e.target.value)}
                  placeholder="https://call.whatsapp.com/... أو Meet / Zoom"
                  className={INPUT_CLS}
                />
              </Field>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button type="button" onClick={onClose} className={BTN_SECONDARY}>
                {isAr ? "إلغاء" : "Cancel"}
              </button>
              {conflicts.length > 0 ? (
                <button
                  type="button"
                  disabled={saving || checkingConflicts || !scheduledIso || isPastScheduled}
                  onClick={() => submitSchedule(true)}
                  className={BTN_PRIMARY}
                >
                  {saving
                    ? isAr
                      ? "جارٍ الحفظ..."
                      : "Saving..."
                    : isAr
                      ? "تأكيد الجدولة رغم التعارض"
                      : "Schedule Anyway"}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={saving || checkingConflicts || !scheduledIso || isPastScheduled}
                  onClick={() => submitSchedule(false)}
                  className={BTN_PRIMARY}
                >
                  {saving
                    ? isAr
                      ? "جارٍ الجدولة..."
                      : "Scheduling..."
                    : isAr
                      ? "تأكيد وجدولة المقابلة"
                      : "Confirm & Schedule"}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

// ============================================================================
// 2. Sequential Batch Scheduling Modal (2-3 Offers for Same Client, 15/20m apart)
// ============================================================================
interface BatchScheduleModalProps {
  open: boolean;
  onClose: () => void;
  openOffers: EnrichedOpenOffer[];
  officeName: string;
  rbac: InterviewRbac;
  onSuccess: () => Promise<void>;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}

export function BatchScheduleModal({
  open,
  onClose,
  openOffers,
  officeName,
  rbac,
  onSuccess,
  onToast,
}: BatchScheduleModalProps) {
  const { lang } = useI18n();
  const isAr = lang === "ar";

  // Group unscheduled open offers by client — keep clients with >= 2 offers
  const clientGroups = useMemo(() => {
    const map = new Map<
      string,
      { customerId: string; customerName: string; customerPhone: string; customerPhoneRaw: string; offers: EnrichedOpenOffer[] }
    >();
    for (const o of openOffers) {
      if (o.hasActiveScheduled) continue;
      const existing = map.get(o.customerId);
      if (existing) {
        existing.offers.push(o);
      } else {
        map.set(o.customerId, {
          customerId: o.customerId,
          customerName: o.customerName,
          customerPhone: o.customerPhone,
          customerPhoneRaw: o.customerPhoneRaw,
          offers: [o],
        });
      }
    }
    return Array.from(map.values()).filter((g) => g.offers.length >= 2);
  }, [openOffers]);

  const [selectedClientId, setSelectedClientId] = useState("");
  const [selectedOfferIds, setSelectedOfferIds] = useState<string[]>([]);
  const [startLocal, setStartLocal] = useState(defaultNextHourLocal());
  const [intervalMinutes, setIntervalMinutes] = useState<15 | 20>(15);
  const [whatsappPhone, setWhatsappPhone] = useState("");
  const [delegatePhone, setDelegatePhone] = useState("");
  const [meetingUrl, setMeetingUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completedBatch, setCompletedBatch] = useState<{
    customerName: string;
    customerPhoneRaw: string;
    meetingUrl: string | null;
    slots: Array<{ offerCode: string; candidateName: string; candidateNationality: string; scheduledAt: string }>;
  } | null>(null);

  const activeGroup = useMemo(
    () => clientGroups.find((g) => g.customerId === selectedClientId) || null,
    [clientGroups, selectedClientId]
  );

  useEffect(() => {
    if (open) {
      const first = clientGroups[0] || null;
      setSelectedClientId(first?.customerId || "");
      setSelectedOfferIds(first ? first.offers.slice(0, 3).map((o) => o.id) : []);
      setStartLocal(defaultNextHourLocal());
      setIntervalMinutes(15);
      setWhatsappPhone(first ? first.customerPhoneRaw || first.customerPhone : "");
      setDelegatePhone("");
      setMeetingUrl("");
      setError(null);
      setCompletedBatch(null);
    }
  }, [open, clientGroups]);

  const handleClientChange = (cid: string) => {
    setSelectedClientId(cid);
    const grp = clientGroups.find((g) => g.customerId === cid);
    setSelectedOfferIds(grp ? grp.offers.slice(0, 3).map((o) => o.id) : []);
    setWhatsappPhone(grp ? grp.customerPhoneRaw || grp.customerPhone : "");
  };

  const toggleOffer = (oid: string) => {
    setSelectedOfferIds((prev) => {
      if (prev.includes(oid)) return prev.filter((x) => x !== oid);
      if (prev.length >= 3) return prev;
      return [...prev, oid];
    });
  };

  const plannedSlots = useMemo(() => {
    if (!activeGroup) return [];
    const startIso = fromDatetimeLocalValue(startLocal);
    const startMs = startIso ? new Date(startIso).getTime() : NaN;
    if (!Number.isFinite(startMs)) return [];
    return selectedOfferIds
      .map((oid, idx) => {
        const offer = activeGroup.offers.find((o) => o.id === oid);
        if (!offer) return null;
        return {
          offer,
          scheduledAt: new Date(startMs + idx * intervalMinutes * 60_000).toISOString(),
        };
      })
      .filter((x): x is { offer: EnrichedOpenOffer; scheduledAt: string } => Boolean(x));
  }, [activeGroup, selectedOfferIds, startLocal, intervalMinutes]);

  const batchStartIso = fromDatetimeLocalValue(startLocal);
  const batchStartMs = batchStartIso ? new Date(batchStartIso).getTime() : NaN;
  const isPastBatchStart = Boolean(
    startLocal && (!batchStartIso || !Number.isFinite(batchStartMs) || batchStartMs <= Date.now())
  );

  const handleBatchSubmit = async () => {
    const startIso = fromDatetimeLocalValue(startLocal);
    if (selectedOfferIds.length < 2 || selectedOfferIds.length > 3 || !startIso) {
      setError(isAr ? "يرجى اختيار مرشحتين أو 3 مرشحات وتحديد وقت البدء" : "Select 2–3 offers and start time");
      return;
    }
    const startMs = new Date(startIso).getTime();
    if (!Number.isFinite(startMs) || startMs <= Date.now()) {
      setError(
        isAr
          ? "لا يمكن جدولة مقابلات في تاريخ أو وقت ماضٍ — يرجى اختيار وقت بدء مستقبلي"
          : "Cannot schedule batch interviews in the past — select a future start time"
      );
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await apiRequest<{
        customerName: string;
        customerPhoneRaw: string;
        meetingUrl: string | null;
        scheduledSlots: Array<{ offerCode: string; candidateName: string; candidateNationality: string; scheduledAt: string }>;
      }>("/interviews/schedule-batch", {
        method: "POST",
        body: {
          offerIds: selectedOfferIds,
          startScheduledAt: startIso,
          intervalMinutes,
          whatsappPhone: whatsappPhone.trim() || undefined,
          delegateWhatsappPhone: delegatePhone.trim() || undefined,
          meetingUrl: meetingUrl.trim() || undefined,
        },
      });
      setCompletedBatch({
        customerName: res.customerName,
        customerPhoneRaw: res.customerPhoneRaw,
        meetingUrl: res.meetingUrl,
        slots: res.scheduledSlots,
      });
      onToast(
        "success",
        isAr
          ? `تمت جدولة ${res.scheduledSlots.length} مقابلات متتالية بنجاح`
          : `Scheduled ${res.scheduledSlots.length} sequential interviews`
      );
      await onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? "تعذرت الجدولة المتتالية" : "Batch scheduling failed");
    } finally {
      setSaving(false);
    }
  };

  const batchWaMessage = completedBatch
    ? buildBatchScheduleWhatsApp(
        completedBatch.customerName,
        completedBatch.slots,
        completedBatch.meetingUrl,
        officeName,
        lang
      )
    : "";
  const batchWaHref = completedBatch
    ? buildWhatsAppLink(completedBatch.customerPhoneRaw, batchWaMessage)
    : null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isAr ? "جدولة متتالية لعدة مرشحات (جلسة واحدة للعميل)" : "Sequential Batch Interview Scheduling"}
      maxWidth="max-w-2xl"
    >
      {completedBatch ? (
        <div className="space-y-4">
          <InlineAlert tone="success">
            {isAr
              ? `تم تأكيد ${completedBatch.slots.length} مواعيد متتالية للعميل (${completedBatch.customerName}). يمكنك الآن إرسال رسالة الجدول الموحدة عبر واتساب:`
              : `Confirmed ${completedBatch.slots.length} sequential slots for ${completedBatch.customerName}.`}
          </InlineAlert>
          <pre className="whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800 font-sans leading-relaxed">
            {batchWaMessage}
          </pre>
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={onClose} className={BTN_SECONDARY}>
              {isAr ? "إغلاق" : "Close"}
            </button>
            {batchWaHref && (
              <a
                href={batchWaHref}
                target="_blank"
                rel="noopener noreferrer"
                className={BTN_TEAL}
              >
                <MessageCircle className="h-4 w-4" />
                {isAr ? "إرسال الجدول الموحّد للعميل عبر واتساب" : "Send Combined WhatsApp Schedule"}
              </a>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {error && <InlineAlert tone="danger">{error}</InlineAlert>}

          {clientGroups.length === 0 ? (
            <InlineAlert tone="warn">
              {isAr
                ? "لا يوجد عميل لديه عرضان مفتوحان (غير مجدولين) على الأقل حالياً. قم بترشيح مرشحتين أو 3 لنفس العميل من قسم المطابقة أولاً."
                : "No client currently has at least 2 open unscheduled offers. Nominate 2–3 candidates for the same client first."}
            </InlineAlert>
          ) : (
            <>
              <Field label={isAr ? "اختر العميل" : "Select Client"} required>
                <SmartCombobox
                  value={selectedClientId}
                  onChange={handleClientChange}
                  options={clientGroups.map((g) => ({
                    value: g.customerId,
                    label: g.customerName,
                    subtitle: `${g.offers.length} ${isAr ? "عروض متاحة" : "open offers"}`,
                    keywords: [g.customerName, ...g.offers.map((o) => `${o.code} ${o.candidateName}`)],
                  }))}
                  placeholder={isAr ? "ابحث عن العميل..." : "Search client..."}
                  inputClassName={INPUT_CLS}
                />
              </Field>

              {activeGroup && (
                <div>
                  <div className="text-xs font-semibold text-slate-700 mb-1.5">
                    {isAr
                      ? `اختر 2 إلى 3 مرشحات للجدولة المتتالية (${selectedOfferIds.length}/3)`
                      : `Select 2–3 candidates (${selectedOfferIds.length}/3)`}
                  </div>
                  <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                    {activeGroup.offers.map((o) => {
                      const checked = selectedOfferIds.includes(o.id);
                      const disabled = !checked && selectedOfferIds.length >= 3;
                      return (
                        <label
                          key={o.id}
                          className={`flex items-center justify-between gap-3 px-3 py-2 text-xs cursor-pointer ${
                            disabled ? "opacity-50" : "hover:bg-slate-50"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={disabled}
                              onChange={() => toggleOffer(o.id)}
                              className="h-4 w-4 rounded border-slate-300 text-[#167D83]"
                            />
                            <span dir="ltr" className="font-mono font-bold text-[#17243A]">
                              {o.code}
                            </span>
                            <span className="font-semibold text-slate-800 truncate">{o.candidateName}</span>
                            <span className="text-slate-500">
                              ({o.candidateNationality} · {o.candidateProfession})
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Field label={isAr ? "وقت بدء أول مقابلة" : "First Slot Start"} required>
                  <LatinDateTimeInput
                    value={startLocal}
                    onChange={setStartLocal}
                    required
                    isAr={isAr}
                  />
                  {isPastBatchStart && (
                    <p role="alert" className="mt-1 text-[11px] font-semibold text-[#DC2626]">
                      {isAr ? "لا يمكن اختيار وقت في الماضي" : "Past date/time is not allowed"}
                    </p>
                  )}
                </Field>

                <Field label={isAr ? "الفاصل الزمني بين المقابلات" : "Interval"} required>
                  <select
                    value={intervalMinutes}
                    onChange={(e) => setIntervalMinutes(Number(e.target.value) === 20 ? 20 : 15)}
                    className={INPUT_CLS}
                  >
                    <option value={15}>{isAr ? "كل 15 دقيقة" : "Every 15 minutes"}</option>
                    <option value={20}>{isAr ? "كل 20 دقيقة" : "Every 20 minutes"}</option>
                  </select>
                </Field>

                <Field label={isAr ? "واتساب العميل" : "Client WhatsApp"} required>
                  <input
                    type="text"
                    dir="ltr"
                    value={whatsappPhone}
                    onChange={(e) => setWhatsappPhone(e.target.value)}
                    disabled={rbac.hideClientPhones}
                    className={`${INPUT_CLS} font-mono tabular-nums`}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label={isAr ? "واتساب المندوب الخارجي (اختياري)" : "Delegate WhatsApp (Optional)"}>
                  <input
                    type="text"
                    dir="ltr"
                    value={delegatePhone}
                    onChange={(e) => setDelegatePhone(e.target.value)}
                    placeholder="+639XXXXXXXXX"
                    className={`${INPUT_CLS} font-mono tabular-nums`}
                  />
                </Field>
                <Field label={isAr ? "رابط الاجتماع الموحّد (اختياري — HTTPS)" : "Shared Call Link (Optional)"}>
                  <input
                    type="url"
                    dir="ltr"
                    value={meetingUrl}
                    onChange={(e) => setMeetingUrl(e.target.value)}
                    placeholder="https://..."
                    className={INPUT_CLS}
                  />
                </Field>
              </div>

              {/* Preview of Sequential Slots */}
              {plannedSlots.length > 0 && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5 text-xs">
                  <div className="font-bold text-[#17243A] flex items-center gap-1.5">
                    <CalendarPlus className="h-4 w-4 text-[#167D83]" />
                    <span>{isAr ? "معاينة الجدول المتتالي:" : "Sequential Schedule Preview:"}</span>
                  </div>
                  {plannedSlots.map((slot, idx) => (
                    <div key={slot.offer.id} className="flex items-center justify-between text-slate-700">
                      <span>
                        {idx + 1}. <strong>{slot.offer.candidateName}</strong> ({slot.offer.code})
                      </span>
                      <span dir="ltr" className="font-mono tabular-nums font-semibold text-[#167D83]">
                        {formatDateTime(slot.scheduledAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button type="button" onClick={onClose} className={BTN_SECONDARY}>
                  {isAr ? "إلغاء" : "Cancel"}
                </button>
                <button
                  type="button"
                  disabled={saving || selectedOfferIds.length < 2 || !batchStartIso || isPastBatchStart}
                  onClick={handleBatchSubmit}
                  className={BTN_PRIMARY}
                >
                  {saving
                    ? isAr
                      ? "جارٍ الجدولة..."
                      : "Scheduling..."
                    : isAr
                      ? `تأكيد جدولة (${selectedOfferIds.length}) مقابلات`
                      : `Confirm (${selectedOfferIds.length}) Slots`}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

// ============================================================================
// 3. Reschedule Interview Modal
// ============================================================================
interface RescheduleInterviewModalProps {
  interview: EnrichedInterview | null;
  features: InterviewFeatureFlags;
  officeName: string;
  onClose: () => void;
  onSuccess: () => Promise<void>;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}

export function RescheduleInterviewModal({
  interview,
  features,
  officeName,
  onClose,
  onSuccess,
  onToast,
}: RescheduleInterviewModalProps) {
  const { lang } = useI18n();
  const isAr = lang === "ar";
  const latest = interview?.attempts[0];

  const [newLocal, setNewLocal] = useState(defaultNextHourLocal());
  const [reason, setReason] = useState("");
  const [requestedBy, setRequestedBy] = useState<"CUSTOMER" | "CANDIDATE" | "OFFICE">("CUSTOMER");
  const [delegatePhone, setDelegatePhone] = useState("");
  const [meetingUrl, setMeetingUrl] = useState("");
  const [conflicts, setConflicts] = useState<InterviewConflictItem[]>([]);
  const [suggestedSlot, setSuggestedSlot] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneNotice, setDoneNotice] = useState<{ newScheduledAt: string; reason: string } | null>(null);

  useEffect(() => {
    if (interview) {
      setNewLocal(defaultNextHourLocal());
      setReason("");
      setRequestedBy("CUSTOMER");
      setDelegatePhone(latest?.delegateWhatsappPhone || "");
      setMeetingUrl(latest?.meetingUrl || "");
      setConflicts([]);
      setSuggestedSlot(null);
      setError(null);
      setDoneNotice(null);
    }
  }, [interview]);

  useEffect(() => {
    if (!interview || !features.conflictDetectorEnabled || !newLocal) return;
    const iso = fromDatetimeLocalValue(newLocal);
    if (!iso) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiRequest<{
          conflicts: InterviewConflictItem[];
          suggestedSlot: string | null;
        }>("/interviews/check-conflicts", {
          method: "POST",
          body: {
            interviewId: interview.id,
            scheduledAt: iso,
            delegateWhatsappPhone: delegatePhone.trim() || undefined,
          },
          skipOfflineQueue: true,
        });
        if (!cancelled) {
          setConflicts(res.conflicts || []);
          setSuggestedSlot(res.suggestedSlot || null);
        }
      } catch {
        // Ignore preview error
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [interview, features.conflictDetectorEnabled, newLocal, delegatePhone]);

  if (!interview) return null;

  const newIso = fromDatetimeLocalValue(newLocal);
  const newMs = newIso ? new Date(newIso).getTime() : NaN;
  const isPastReschedule = Boolean(
    newLocal && (!newIso || !Number.isFinite(newMs) || newMs <= Date.now())
  );
  const tzHint = getCandidateLocalTimeHint(newIso, interview.candidateNationality, lang);

  const handleSubmit = async (forceIgnoreConflicts = false) => {
    if (!newIso || reason.trim().length < 3) {
      setError(isAr ? "يرجى تحديد الموعد الجديد وكتابة سبب إعادة الجدولة" : "Enter new date/time and reason");
      return;
    }
    if (!Number.isFinite(newMs) || newMs <= Date.now()) {
      setError(
        isAr
          ? "لا يمكن إعادة جدولة المقابلة إلى تاريخ أو وقت ماضٍ — يرجى اختيار موعد مستقبلي"
          : "Cannot reschedule an interview to a past date/time"
      );
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiRequest(`/interviews/${interview.id}/reschedule`, {
        method: "POST",
        body: {
          newScheduledAt: newIso,
          reason: reason.trim(),
          requestedBy,
          delegateWhatsappPhone: delegatePhone.trim(),
          meetingUrl: meetingUrl.trim(),
          forceIgnoreConflicts,
        },
      });
      onToast("success", isAr ? "تمت إعادة جدولة المقابلة بنجاح" : "Interview rescheduled");
      await onSuccess();
      setDoneNotice({ newScheduledAt: newIso, reason: reason.trim() });
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? "تعذرت إعادة الجدولة" : "Reschedule failed");
    } finally {
      setSaving(false);
    }
  };

  const waNoticeHref =
    doneNotice && interview.customerPhoneRaw
      ? buildWhatsAppLink(
          interview.customerPhoneRaw,
          buildRescheduleWhatsAppNotice(
            interview,
            doneNotice.newScheduledAt,
            doneNotice.reason,
            officeName,
            lang
          )
        )
      : null;

  return (
    <Modal
      open={Boolean(interview)}
      onClose={onClose}
      title={isAr ? `إعادة جدولة المقابلة — ${interview.offerCode}` : `Reschedule Interview — ${interview.offerCode}`}
      maxWidth="max-w-lg"
    >
      {doneNotice ? (
        <div className="space-y-4">
          <InlineAlert tone="success">
            {isAr
              ? `تم تحديث الموعد الجديد بنجاح (${formatDateTime(doneNotice.newScheduledAt)}).`
              : `Rescheduled successfully to ${formatDateTime(doneNotice.newScheduledAt)}.`}
          </InlineAlert>
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={onClose} className={BTN_SECONDARY}>
              {isAr ? "إغلاق" : "Close"}
            </button>
            {waNoticeHref && (
              <a href={waNoticeHref} target="_blank" rel="noopener noreferrer" className={BTN_TEAL}>
                <MessageCircle className="h-4 w-4" />
                {isAr ? "إرسال إشعار الموعد الجديد للعميل" : "Send WhatsApp Update"}
              </a>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {error && <InlineAlert tone="danger">{error}</InlineAlert>}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label={isAr ? "الموعد الجديد (توقيت الرياض)" : "New Date & Time (Riyadh)"} required>
              <LatinDateTimeInput
                value={newLocal}
                onChange={setNewLocal}
                required
                isAr={isAr}
              />
              {isPastReschedule && (
                <p role="alert" className="mt-1 text-[11px] font-semibold text-[#DC2626]">
                  {isAr
                    ? "لا يمكن إعادة الجدولة إلى تاريخ أو وقت في الماضي"
                    : "Past date/time is not allowed"}
                </p>
              )}
            </Field>
            <Field label={isAr ? "الطرف الطالب للتعديل" : "Requested By"} required>
              <select
                value={requestedBy}
                onChange={(e) => setRequestedBy(e.target.value as "CUSTOMER" | "CANDIDATE" | "OFFICE")}
                className={INPUT_CLS}
              >
                <option value="CUSTOMER">{isAr ? "العميل" : "Client"}</option>
                <option value="CANDIDATE">{isAr ? "المرشحة / المندوب" : "Candidate / Delegate"}</option>
                <option value="OFFICE">{isAr ? "المكتب" : "Office"}</option>
              </select>
            </Field>
          </div>

          {tzHint && (
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
              <Clock className="h-4 w-4 text-[#D69A36] shrink-0" />
              <span>
                {isAr ? "الرياض:" : "Riyadh:"}{" "}
                <strong dir="ltr" className="font-mono tabular-nums">{tzHint.riyadhTime}</strong>
                {" ⇄ "}
                {tzHint.candidateCity}:{" "}
                <strong dir="ltr" className="font-mono tabular-nums text-[#167D83]">{tzHint.candidateTime}</strong>
              </span>
            </div>
          )}

          {features.conflictDetectorEnabled && conflicts.length > 0 && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2 text-xs text-amber-900">
              <div className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                <span>{isAr ? "تعارض في الموعد الجديد (±30 دقيقة)" : "Conflict within ±30 minutes"}</span>
              </div>
              {suggestedSlot && (
                <div className="flex items-center justify-between gap-2">
                  <span>
                    {isAr ? "المقترح:" : "Suggested:"}{" "}
                    <strong dir="ltr" className="font-mono tabular-nums">{formatDateTime(suggestedSlot)}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setNewLocal(toDatetimeLocalValue(suggestedSlot))}
                    className={`${BTN_TEAL} text-[11px] py-1 px-2`}
                  >
                    {isAr ? "استخدام المقترح" : "Use Suggested"}
                  </button>
                </div>
              )}
            </div>
          )}

          <Field label={isAr ? "سبب إعادة الجدولة" : "Reschedule Reason"} required>
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={isAr ? "مثال: طلب العميل تأجيل الموعد للمساء..." : "Reason for rescheduling..."}
              className={INPUT_CLS}
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label={isAr ? "واتساب المندوب الخارجي (اختياري)" : "Delegate WhatsApp (Optional)"}>
              <input
                type="text"
                dir="ltr"
                value={delegatePhone}
                onChange={(e) => setDelegatePhone(e.target.value)}
                className={`${INPUT_CLS} font-mono tabular-nums`}
              />
            </Field>
            <Field label={isAr ? "رابط الاجتماع (اختياري — HTTPS)" : "Meeting Link (Optional)"}>
              <input
                type="url"
                dir="ltr"
                value={meetingUrl}
                onChange={(e) => setMeetingUrl(e.target.value)}
                className={INPUT_CLS}
              />
            </Field>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
            <button type="button" onClick={onClose} className={BTN_SECONDARY}>
              {isAr ? "إلغاء" : "Cancel"}
            </button>
            <button
              type="button"
              disabled={saving || !newIso || isPastReschedule}
              onClick={() => handleSubmit(conflicts.length > 0)}
              className={BTN_PRIMARY}
            >
              {saving
                ? isAr
                  ? "جارٍ التحديث..."
                  : "Updating..."
                : isAr
                  ? "حفظ الموعد الجديد"
                  : "Save New Slot"}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

// ============================================================================
// 4. Record / Edit Interview Outcome Modal (Quick Tags, No-Show Retry, Direct Atomic Book)
// ============================================================================
interface RecordOutcomeModalProps {
  interview: EnrichedInterview | null;
  attempt: EnrichedInterviewAttempt | null;
  features: InterviewFeatureFlags;
  rbac: InterviewRbac;
  onClose: () => void;
  onSaveOutcome: (params: {
    interview: EnrichedInterview;
    attemptId?: string;
    outcome: InterviewAttemptStatus;
    notes: string;
    rejectingParty?: "CUSTOMER" | "CANDIDATE" | "OFFICE";
    alsoAtomicReserve: boolean;
  }) => Promise<void>;
  onNominateReplacement: (iv: EnrichedInterview) => void;
  onSwitchToReschedule?: (iv: EnrichedInterview) => void;
}

export function RecordOutcomeModal({
  interview,
  attempt,
  features,
  rbac,
  onClose,
  onSaveOutcome,
  onNominateReplacement,
  onSwitchToReschedule,
}: RecordOutcomeModalProps) {
  const { lang } = useI18n();
  const isAr = lang === "ar";

  const targetAttempt = attempt || interview?.attempts[0] || null;
  const [outcome, setOutcome] = useState<InterviewAttemptStatus>("COMPLETED_ACCEPTED");
  const [notes, setNotes] = useState("");
  const [rejectingParty, setRejectingParty] = useState<"CUSTOMER" | "CANDIDATE" | "OFFICE" | "">("");
  const [savingMode, setSavingMode] = useState<"STANDARD" | "ATOMIC" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showReplacementPrompt, setShowReplacementPrompt] = useState(false);

  useEffect(() => {
    if (interview) {
      const initial =
        targetAttempt && targetAttempt.status !== "SCHEDULED" && targetAttempt.status !== "RESCHEDULED"
          ? targetAttempt.status
          : "COMPLETED_ACCEPTED";
      setOutcome(initial);
      setNotes(targetAttempt?.outcomeNotes || "");
      setRejectingParty("");
      setError(null);
      setSavingMode(null);
      setShowReplacementPrompt(false);
    }
  }, [interview, attempt]);

  if (!interview) return null;

  const isRejectionOrCancel =
    outcome === "CANCELLED" || outcome === "COMPLETED_REJECTED" || outcome === "CANDIDATE_WITHDREW";

  const canDirectAtomicBook =
    outcome === "COMPLETED_ACCEPTED" &&
    features.directAtomicBookingEnabled &&
    rbac.canManageRequests &&
    interview.offerStatus !== "ACCEPTED_BY_CUSTOMER";

  const appendQuickTag = (tagText: string) => {
    setNotes((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return tagText;
      if (trimmed.includes(tagText)) return trimmed;
      return `${trimmed} — ${tagText}`;
    });
  };

  const handleSave = async (alsoAtomicReserve: boolean) => {
    if (outcome === "SCHEDULED" && onSwitchToReschedule) {
      onClose();
      onSwitchToReschedule(interview);
      return;
    }
    if (isRejectionOrCancel && !rejectingParty) {
      setError(
        isAr
          ? "يرجى تحديد الطرف الرافض / سبب الإلغاء من قِبل (العميل / المرشحة / المكتب)"
          : "Please select the rejecting/cancelling party"
      );
      return;
    }
    if (notes.trim().length < 2) {
      setError(
        isRejectionOrCancel
          ? isAr
            ? "يرجى كتابة سبب الإلغاء أو الرفض بوضوح (حقل إلزامي)"
            : "Please enter the cancellation/rejection reason"
          : isAr
            ? "يرجى كتابة ملاحظات المقابلة (أو اختيار وسم سريع أعلاه)"
            : "Enter outcome notes"
      );
      return;
    }
    setSavingMode(alsoAtomicReserve ? "ATOMIC" : "STANDARD");
    setError(null);
    try {
      await onSaveOutcome({
        interview,
        attemptId: targetAttempt?.id,
        outcome,
        notes: notes.trim(),
        rejectingParty: isRejectionOrCancel && rejectingParty ? rejectingParty : undefined,
        alsoAtomicReserve,
      });
      if (outcome === "COMPLETED_REJECTED" || outcome === "CANDIDATE_WITHDREW") {
        setShowReplacementPrompt(true);
      } else {
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? "تعذر حفظ النتيجة" : "Failed to save outcome");
    } finally {
      setSavingMode(null);
    }
  };

  return (
    <Modal
      open={Boolean(interview)}
      onClose={onClose}
      title={
        isAr
          ? `تسجيل / تعديل نتيجة مقابلة واتساب — ${interview.offerCode}`
          : `Record / Edit WhatsApp Interview Outcome — ${interview.offerCode}`
      }
      maxWidth="max-w-xl"
    >
      {showReplacementPrompt ? (
        <div className="space-y-4">
          <InlineAlert tone="info">
            {isAr
              ? `تم تحديث حالة المقابلة والعرض بنجاح. هل ترغب بترشيح مرشحة بديلة فوراً لنفس الطلب (${interview.requestCode})؟`
              : `Outcome saved and offer updated. Would you like to nominate a replacement for request ${interview.requestCode}?`}
          </InlineAlert>
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={onClose} className={BTN_SECONDARY}>
              {isAr ? "لاحقاً" : "Later"}
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onNominateReplacement(interview);
              }}
              className={BTN_TEAL}
            >
              <Sparkles className="h-4 w-4" />
              {isAr ? "ترشيح مرشحة بديلة الآن" : "Nominate Replacement Now"}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {error && <InlineAlert tone="danger">{error}</InlineAlert>}

          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong className="text-[#17243A]">{interview.candidateName}</strong> ({interview.candidateNationality}) ←{" "}
              <strong className="text-[#17243A]">{interview.customerName}</strong>
            </div>
            {targetAttempt && (
              <span dir="ltr" className="font-mono tabular-nums text-slate-500">
                #{targetAttempt.attemptNumber} · {formatDateTime(targetAttempt.scheduledAt)}
              </span>
            )}
          </div>

          <Field label={isAr ? "نتيجة المقابلة" : "Interview Outcome"} required>
            <select
              value={outcome}
              onChange={(e) => {
                const next = e.target.value as InterviewAttemptStatus;
                if (next === "SCHEDULED" && onSwitchToReschedule) {
                  onClose();
                  onSwitchToReschedule(interview);
                  return;
                }
                setOutcome(next);
                setError(null);
              }}
              className={INPUT_CLS}
            >
              <option value="COMPLETED_ACCEPTED">
                {isAr ? "مقبول بعد المقابلة (موافقة شفهية)" : "Accepted After Interview (Verbal Approval)"}
              </option>
              <option value="PENDING_DECISION">
                {isAr ? "بانتظار قرار العميل / مراجعة العائلة" : "Pending Client Decision"}
              </option>
              {features.noShowRetryEnabled && (
                <option value="NO_SHOW">
                  {isAr ? "لم يتم الرد — إعادة محاولة (No-Show)" : "No-Show — Retry in 2 Hours"}
                </option>
              )}
              <option value="COMPLETED_REJECTED">
                {isAr ? "مرفوض بعد المقابلة" : "Rejected After Interview"}
              </option>
              <option value="CANDIDATE_WITHDREW">
                {isAr ? "انسحبت المرشحة" : "Candidate Withdrew"}
              </option>
              <option value="CANCELLED">{isAr ? "ملغاة" : "Cancelled"}</option>
              <option value="SCHEDULED">{isAr ? "إعادة إلى مجدولة" : "Revert to Scheduled"}</option>
            </select>
          </Field>

          {/* Governance / Contextual Guidance Banners */}
          {outcome === "COMPLETED_ACCEPTED" && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-700 mt-0.5" />
              <span>
                {canDirectAtomicBook
                  ? isAr
                    ? "تسجيل النتيجة يوثّق الموافقة الشفهية في العرض وسجل العميل. وبصفتك مخوّلاً بإدارة الطلبات يمكنك أيضاً اعتماد الحجز الذري مباشرة بزر واحد أدناه."
                    : "Outcome logs verbal approval to the offer & client history. With Request Management access you can also execute atomic reservation in 1 click below."
                  : isAr
                    ? "الحوكمة: تسجيل النتيجة يوثّق الموافقة الشفهية فقط ولا يحجز المرشحة تلقائياً، وسيُرسل إشعاراً فورياً لمدير الطلبات لاعتماد الحجز الذري."
                    : "Governance: Recording outcome logs verbal approval only (does not reserve) and notifies Request Managers for atomic booking."}
              </span>
            </div>
          )}

          {outcome === "NO_SHOW" && (
            <InlineAlert tone="warn">
              {isAr
                ? "لن يتم إلغاء العرض: سيزداد عدّاد المحاولات تلقائياً مع جدولة تذكير متابعة بعد ساعتين لإعادة المحاولة."
                : "Offer stays open: retry counter increments and a 2-hour follow-up reminder is scheduled."}
            </InlineAlert>
          )}

          {isRejectionOrCancel && (
            <Field
              label={isAr ? "الطرف الرافض / سبب الإلغاء من قِبل" : "Rejecting / Cancelling Party"}
              required
            >
              <select
                value={rejectingParty}
                onChange={(e) => {
                  setRejectingParty(e.target.value as "CUSTOMER" | "CANDIDATE" | "OFFICE" | "");
                  setError(null);
                }}
                className={INPUT_CLS}
              >
                <option value="">{isAr ? "اختر الطرف..." : "Select party..."}</option>
                <option value="CUSTOMER">{isAr ? "العميل" : "Client"}</option>
                <option value="CANDIDATE">{isAr ? "المرشحة" : "Candidate"}</option>
                <option value="OFFICE">{isAr ? "المكتب" : "Office"}</option>
              </select>
            </Field>
          )}

          {/* Quick Outcome Tags */}
          <div>
            <div className="text-xs font-semibold text-slate-600 mb-1.5">
              {isAr ? "وسوم سريعة (اضغط لإضافتها للملاحظات):" : "Quick Outcome Tags (click to insert):"}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_OUTCOME_TAGS.map((tag) => {
                const label = isAr ? tag.ar : tag.en;
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => appendQuickTag(label)}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-[#17243A] hover:border-[#167D83] hover:bg-teal-50/50 transition-colors"
                  >
                    + {label}
                  </button>
                );
              })}
            </div>
          </div>

          <Field label={isAr ? "ملاحظات وتفاصيل المقابلة" : "Interview Notes"} required>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={
                isAr
                  ? "اكتب انطباع العميل وملاحظات المقابلة..."
                  : "Enter client feedback and interview notes..."
              }
              className={INPUT_CLS}
            />
          </Field>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200">
            <button type="button" onClick={onClose} className={BTN_SECONDARY}>
              {isAr ? "إلغاء" : "Cancel"}
            </button>

            {canDirectAtomicBook ? (
              <>
                <button
                  type="button"
                  disabled={savingMode !== null}
                  onClick={() => handleSave(false)}
                  className={BTN_SECONDARY}
                >
                  {savingMode === "STANDARD"
                    ? isAr
                      ? "جارٍ الحفظ..."
                      : "Saving..."
                    : isAr
                      ? "حفظ كموافقة شفهية فقط"
                      : "Save Verbal Only"}
                </button>
                <button
                  type="button"
                  disabled={savingMode !== null}
                  onClick={() => handleSave(true)}
                  className={BTN_TEAL}
                >
                  <UserCheck className="h-4 w-4" />
                  {savingMode === "ATOMIC"
                    ? isAr
                      ? "جارٍ الحفظ والحجز الذري..."
                      : "Saving & Reserving..."
                    : isAr
                      ? "حفظ النتيجة واعتماد الحجز الذري فوراً"
                      : "Save & Execute Atomic Reserve"}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={savingMode !== null}
                onClick={() => handleSave(false)}
                className={BTN_PRIMARY}
              >
                <CheckCircle2 className="h-4 w-4" />
                {savingMode === "STANDARD"
                  ? isAr
                    ? "جارٍ الحفظ..."
                    : "Saving..."
                  : outcome === "COMPLETED_ACCEPTED"
                    ? isAr
                      ? "حفظ وإرسال إشعار اعتماد للمدير"
                      : "Save & Notify Manager for Booking"
                    : isAr
                      ? "حفظ النتيجة"
                      : "Save Outcome"}
              </button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

// ============================================================================
// 5. Cancel Scheduled Interview Modal
// ============================================================================
interface CancelInterviewModalProps {
  interview: EnrichedInterview | null;
  onClose: () => void;
  onSuccess: () => Promise<void>;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}

export function CancelInterviewModal({
  interview,
  onClose,
  onSuccess,
  onToast,
}: CancelInterviewModalProps) {
  const { lang } = useI18n();
  const isAr = lang === "ar";
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (interview) {
      setReason("");
      setError(null);
    }
  }, [interview]);

  if (!interview) return null;

  const handleCancel = async () => {
    if (reason.trim().length < 2) {
      setError(isAr ? "يرجى ذكر سبب إلغاء الموعد" : "Please provide a cancellation reason");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiRequest(`/interviews/${interview.id}/cancel`, {
        method: "POST",
        body: { reason: reason.trim() },
      });
      onToast("info", isAr ? "تم إلغاء موعد المقابلة وإعادة العرض إلى حالة معروض" : "Interview slot cancelled");
      await onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? "تعذر إلغاء الموعد" : "Cancel failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={Boolean(interview)}
      onClose={onClose}
      title={isAr ? `إلغاء موعد المقابلة — ${interview.offerCode}` : `Cancel Interview — ${interview.offerCode}`}
      maxWidth="max-w-md"
    >
      <div className="space-y-4">
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}
        <p className="text-xs text-slate-600 leading-relaxed">
          {isAr
            ? `سيتم إلغاء الموعد المجدول للعميل (${interview.customerName}) مع المرشحة (${interview.candidateName}) وإرجاع العرض إلى حالة «معروض» دون حذفه.`
            : `This will cancel the scheduled slot for ${interview.customerName} with ${interview.candidateName} and return the offer to Offered status.`}
        </p>
        <Field label={isAr ? "سبب الإلغاء" : "Cancellation Reason"} required>
          <textarea
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={isAr ? "اكتب سبب إلغاء الموعد..." : "Enter reason..."}
            className={INPUT_CLS}
          />
        </Field>
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
          <button type="button" onClick={onClose} className={BTN_SECONDARY}>
            {isAr ? "تراجع" : "Back"}
          </button>
          <button type="button" disabled={saving} onClick={handleCancel} className={BTN_DANGER}>
            {saving ? (isAr ? "جارٍ الإلغاء..." : "Cancelling...") : isAr ? "تأكيد إلغاء الموعد" : "Confirm Cancel"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
