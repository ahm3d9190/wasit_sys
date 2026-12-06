import React, { useEffect, useState } from "react";
import { LatinDateInput } from "../ui/LatinDateTimeInput.tsx";
import {
  AlertTriangle,
  CalendarClock,
  Check,
  Copy,
  MessageCircle,
  Printer,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import type {
  CancellationReasonCategory,
  MatchSuggestion,
  OfferFeedbackType,
} from "../../shared/types.ts";
import {
  BTN_DANGER,
  BTN_PRIMARY,
  BTN_SECONDARY,
  BTN_TEAL,
  Field,
  INPUT_CLS,
  Modal,
} from "../ui.tsx";
import { useI18n } from "../../i18n.tsx";
import {
  CANCELLATION_REASON_CATEGORIES,
  buildWhatsAppComparisonProposal,
  buildWhatsAppHref,
  buildWhatsAppInterviewReminder,
  buildWhatsAppSingleProposal,
  type EnrichedOffer,
  type EnrichedReservation,
  type RequestMatchContext,
} from "../../lib/matchingSmartFilter.ts";

// ---------------------------------------------------------------------------
// 1. Multi-Candidate Comparison Modal (2-3 Candidates -> WhatsApp / Print)
// ---------------------------------------------------------------------------
interface CandidateComparisonModalProps {
  open: boolean;
  onClose: () => void;
  suggestions: MatchSuggestion[];
  requestContext: RequestMatchContext | null;
  lineItemProfession: string;
  lineItemNationality: string;
  hideFinancialAmounts: boolean;
  officeNameAr?: string;
  onPrintSheet: () => void;
  onSendOfferSingle?: (candidateId: string) => void;
  canManageRequests: boolean;
}

export function CandidateComparisonModal({
  open,
  onClose,
  suggestions,
  requestContext,
  lineItemProfession,
  lineItemNationality,
  hideFinancialAmounts,
  officeNameAr,
  onPrintSheet,
  onSendOfferSingle,
  canManageRequests,
}: CandidateComparisonModalProps) {
  const { lang, t } = useI18n();
  const [copied, setCopied] = useState(false);

  const waText = buildWhatsAppComparisonProposal({
    officeNameAr,
    customerName: requestContext?.customerName || t("العميل", "Client"),
    requestCode: requestContext?.requestCode || "",
    lineItemProfession,
    lineItemNationality,
    suggestions,
    hideFinancialAmounts,
    lang,
  });
  const waHref = buildWhatsAppHref(requestContext?.customerPhone, waText);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(waText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard restriction
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("بطاقة مقارنة مرشحين للعميل", "Client-Ready Candidate Comparison")}
      subtitle={t(
        "مقارنة منظمة جاهزة للإرسال عبر واتساب أو الطباعة الرسمية — مع حجب تام لرقم الجواز ومصدر السيرة الذاتية الخارجي.",
        "Client-ready comparison for WhatsApp or Official Print — Passport number and external CV source strictly masked."
      )}
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-xs text-start border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                <th className="p-3 font-bold text-[#17243A] w-36">
                  {t("المعيار", "Criterion")}
                </th>
                {suggestions.map((s) => (
                  <th key={s.candidate.id} className="p-3 text-center border-s border-slate-200">
                    <div className="font-bold text-[#17243A] text-sm">{s.candidate.fullName}</div>
                    <div dir="ltr" className="font-mono text-[11px] text-[#167D83] tabular-nums mt-0.5">
                      {s.candidate.code} · {s.matchScore}%
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="p-2.5 font-semibold text-slate-600 bg-slate-50/50">
                  {t("الجنسية والمهنة", "Nationality & Role")}
                </td>
                {suggestions.map((s) => (
                  <td key={s.candidate.id} className="p-2.5 text-center border-s border-slate-100">
                    {s.candidate.nationality} · {s.candidate.profession}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-2.5 font-semibold text-slate-600 bg-slate-50/50">
                  {t("العمر والديانة", "Age & Religion")}
                </td>
                {suggestions.map((s) => (
                  <td key={s.candidate.id} className="p-2.5 text-center border-s border-slate-100">
                    <span dir="ltr" className="font-mono tabular-nums">{s.candidate.age}</span>{" "}
                    {t("سنة", "yrs")} · {s.candidate.religion}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-2.5 font-semibold text-slate-600 bg-slate-50/50">
                  {t("الخبرة والتقييم", "Experience & Score")}
                </td>
                {suggestions.map((s) => (
                  <td key={s.candidate.id} className="p-2.5 text-center border-s border-slate-100">
                    <span dir="ltr" className="font-mono tabular-nums">{s.candidate.experienceYears}</span>{" "}
                    {t("سنوات", "yrs")}
                    {s.candidate.gccExperience ? ` · ${t("خليجية", "GCC")}` : ""}
                    {typeof s.candidate.internalInterviewScore === "number" && (
                      <div dir="ltr" className="font-mono font-bold text-[#167D83] tabular-nums mt-0.5">
                        {s.candidate.internalInterviewScore}/100
                      </div>
                    )}
                  </td>
                ))}
              </tr>
              {!hideFinancialAmounts && (
                <tr>
                  <td className="p-2.5 font-semibold text-slate-600 bg-slate-50/50">
                    {t("الراتب المتوقع", "Expected Salary")}
                  </td>
                  {suggestions.map((s) => (
                    <td
                      key={s.candidate.id}
                      className="p-2.5 text-center border-s border-slate-100 font-mono font-bold text-[#17243A] tabular-nums"
                      dir="ltr"
                    >
                      {s.candidate.expectedSalarySar > 0
                        ? `${s.candidate.expectedSalarySar.toLocaleString("en-US")} SAR`
                        : "—"}
                    </td>
                  ))}
                </tr>
              )}
              <tr>
                <td className="p-2.5 font-semibold text-slate-600 bg-slate-50/50">
                  {t("المهارات", "Skills")}
                </td>
                {suggestions.map((s) => (
                  <td key={s.candidate.id} className="p-2.5 text-center border-s border-slate-100 text-slate-700">
                    {s.candidate.skills.length > 0 ? s.candidate.skills.slice(0, 5).join("، ") : "—"}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-2.5 font-semibold text-slate-600 bg-slate-50/50">
                  {t("أبرز نقاط التوافق", "Fit Highlights")}
                </td>
                {suggestions.map((s) => (
                  <td key={s.candidate.id} className="p-2.5 text-start border-s border-slate-100 space-y-1">
                    {(lang === "ar" ? s.matchReasonsAr : s.matchReasonsEn).slice(0, 4).map((r, i) => (
                      <div key={i} className="text-[11px] text-emerald-700">
                        ✓ {r}
                      </div>
                    ))}
                  </td>
                ))}
              </tr>
              {canManageRequests && onSendOfferSingle && (
                <tr className="bg-slate-50/60">
                  <td className="p-2.5 font-semibold text-slate-600">
                    {t("إجراء سريع", "Quick Action")}
                  </td>
                  {suggestions.map((s) => (
                    <td key={s.candidate.id} className="p-2.5 text-center border-s border-slate-100">
                      <button
                        type="button"
                        onClick={() => onSendOfferSingle(s.candidate.id)}
                        className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
                      >
                        {t("تسجيل كعرض للعميل", "Register Offer")}
                      </button>
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="bg-[#F0F8F8] border border-[#167D83]/25 rounded-lg px-3 py-2 text-xs text-[#17243A] flex items-center justify-between gap-2 flex-wrap">
          <span>
            {t(
              "حوكمة الخصوصية: تم حجب رقم جواز السفر ومصدر السيرة الذاتية الخارجي تلقائياً من رسالة واتساب ومن ورقة الطباعة.",
              "Privacy Governance: Passport numbers and external CV sources are strictly omitted from both WhatsApp and Print outputs."
            )}
          </span>
          {!requestContext?.customerPhone && (
            <span className="text-amber-800 font-semibold">
              {t(
                "رقم جوال العميل محجوب — سيفتح واتساب لاختيار جهة الاتصال",
                "Client phone masked — WhatsApp opens to pick recipient"
              )}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200">
          <button type="button" onClick={handleCopy} className={BTN_SECONDARY}>
            {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? t("تم النسخ", "Copied") : t("نسخ نص المقارنة", "Copy Text")}</span>
          </button>
          <button type="button" onClick={onPrintSheet} className={BTN_SECONDARY}>
            <Printer className="w-4 h-4" />
            <span>{t("طباعة بطاقة المقارنة", "Print Comparison Card")}</span>
          </button>
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0"
          >
            <MessageCircle className="w-4 h-4" />
            <span>{t("إرسال المقارنة عبر واتساب", "Send Comparison on WhatsApp")}</span>
          </a>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// 2. Single-Candidate WhatsApp Proposal Modal (strictly masked)
// ---------------------------------------------------------------------------
interface SingleOfferWhatsAppModalProps {
  open: boolean;
  onClose: () => void;
  suggestion: MatchSuggestion | null;
  offerCode?: string;
  requestContext: RequestMatchContext | null;
  hideFinancialAmounts: boolean;
  officeNameAr?: string;
}

export function SingleOfferWhatsAppModal({
  open,
  onClose,
  suggestion,
  offerCode,
  requestContext,
  hideFinancialAmounts,
  officeNameAr,
}: SingleOfferWhatsAppModalProps) {
  const { lang, t } = useI18n();
  const [copied, setCopied] = useState(false);

  if (!suggestion) return null;

  const waText = buildWhatsAppSingleProposal({
    officeNameAr,
    customerName: requestContext?.customerName || t("العميل", "Client"),
    requestCode: requestContext?.requestCode || "",
    offerCode,
    suggestion,
    hideFinancialAmounts,
    lang,
  });
  const waHref = buildWhatsAppHref(requestContext?.customerPhone, waText);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(waText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard restriction
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("إرسال عرض المرشح عبر واتساب", "Send Candidate Proposal via WhatsApp")}
      subtitle={
        offerCode
          ? t(
              `تم تسجيل العرض (${offerCode}) — جاهز للإرسال المباشر للعميل.`,
              `Offer (${offerCode}) registered — ready for direct WhatsApp send.`
            )
          : t(
              "معاينة العرض الجاهز للعميل مع حجب الجواز ومصدر السيرة الذاتية.",
              "Client-ready preview with passport & CV source strictly masked."
            )
      }
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-[#17243A] max-h-72 overflow-y-auto">
          {waText}
        </pre>

        <div className="text-[11px] text-slate-500">
          {t(
            "محمي بالحوكمة: تم استبعاد رقم الجواز ومصدر السيرة الذاتية الخارجي تلقائياً.",
            "Governance enforced: Passport number and external CV source are automatically excluded."
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200">
          <button type="button" onClick={handleCopy} className={BTN_SECONDARY}>
            {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? t("تم النسخ", "Copied") : t("نسخ النص", "Copy Text")}</span>
          </button>
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0"
          >
            <MessageCircle className="w-4 h-4" />
            <span>{t("فتح وإرسال عبر واتساب", "Open & Send on WhatsApp")}</span>
          </a>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// 3. Customer Feedback & Interactive WhatsApp Interview Scheduler Modal
// ---------------------------------------------------------------------------
interface CustomerFeedbackModalProps {
  offer: EnrichedOffer | null;
  onClose: () => void;
  saving: boolean;
  officeNameAr?: string;
  onSubmit: (payload: {
    offerId: string;
    feedbackType: OfferFeedbackType;
    notes: string;
    interviewScheduledAt?: string | null;
    whatsappPhone?: string | null;
    enableSoftHold?: boolean;
  }) => Promise<void>;
}

export function CustomerFeedbackModal({
  offer,
  onClose,
  saving,
  officeNameAr,
  onSubmit,
}: CustomerFeedbackModalProps) {
  const { lang, t } = useI18n();
  const [feedbackType, setFeedbackType] = useState<OfferFeedbackType>("ACCEPTED");
  const [notes, setNotes] = useState("");
  const [interviewDate, setInterviewDate] = useState("");
  const [interviewTime, setInterviewTime] = useState("16:00");
  const [whatsappPhone, setWhatsappPhone] = useState("");
  const [enableSoftHold, setEnableSoftHold] = useState(true);

  useEffect(() => {
    if (offer) {
      setFeedbackType("ACCEPTED");
      setNotes("");
      const tomorrow = new Date(Date.now() + 24 * 3_600_000);
      setInterviewDate(tomorrow.toISOString().slice(0, 10));
      setInterviewTime("16:00");
      setWhatsappPhone(offer.customerPhone || "");
      setEnableSoftHold(true);
    }
  }, [offer]);

  if (!offer) return null;

  const scheduledIso =
    feedbackType === "REQUEST_INTERVIEW" && interviewDate
      ? new Date(`${interviewDate}T${interviewTime || "16:00"}:00`).toISOString()
      : null;

  const reminderHref = scheduledIso
    ? buildWhatsAppHref(
        whatsappPhone || offer.customerPhone,
        buildWhatsAppInterviewReminder({
          officeNameAr,
          customerName: offer.customerName,
          candidateName: offer.candidateName,
          offerCode: offer.code,
          requestCode: offer.requestCode,
          scheduledAt: scheduledIso,
          lang,
        })
      )
    : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmit({
      offerId: offer.id,
      feedbackType,
      notes,
      interviewScheduledAt: scheduledIso,
      whatsappPhone: whatsappPhone.trim() || null,
      enableSoftHold: feedbackType === "REQUEST_INTERVIEW" ? enableSoftHold : undefined,
    });
  };

  return (
    <Modal
      open={Boolean(offer)}
      onClose={onClose}
      title={t("تسجيل إفادة العميل (خدمة العملاء)", "Log Customer Feedback")}
      subtitle={`${offer.code} — ${offer.candidateName} · ${offer.customerName}`}
      maxWidth="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-900">
          {t(
            "حوكمة صارمة: تسجيل إفادة العميل لا يحجز المرشح ولا يعدّل الكميات؛ عند اختيار (موافقة شفهية) يصل تنبيه فوري لمدير الطلبات لإجراء الحجز الذري الرسمي.",
            "Strict Governance: Logging customer feedback NEVER reserves the candidate or alters quantities; choosing Verbal Accept immediately notifies Request Managers for atomic reservation."
          )}
        </div>

        <Field label={t("نوع الإفادة", "Feedback Type")} required>
          <select
            value={feedbackType}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
              setFeedbackType(e.target.value as OfferFeedbackType)
            }
            className={INPUT_CLS}
          >
            <option value="ACCEPTED">
              {t("موافقة شفهية من العميل (تنتظر الاعتماد التشغيلي)", "Verbal Approval (Pending Atomic Approval)")}
            </option>
            <option value="REQUEST_INTERVIEW">
              {t("طلب / جدولة مقابلة عبر واتساب", "Request / Schedule WhatsApp Interview")}
            </option>
            <option value="PENDING">{t("بانتظار رد العميل", "Pending Client Response")}</option>
            <option value="REJECTED">{t("رفض المرشح من العميل", "Rejected by Client")}</option>
          </select>
        </Field>

        {feedbackType === "REQUEST_INTERVIEW" && (
          <div className="bg-sky-50/60 border border-sky-200 rounded-xl p-3.5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-sky-900">
              <CalendarClock className="w-4 h-4 text-sky-700" />
              <span>
                {t(
                  "جدولة مقابلة واتساب التفاعلية + حجز مبدئي 24 ساعة",
                  "Interactive WhatsApp Interview & 24h Soft Hold"
                )}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label={t("تاريخ المقابلة", "Interview Date")}>
                <LatinDateInput
                  value={interviewDate}
                  onChange={setInterviewDate}
                />
              </Field>
              <Field label={t("وقت المقابلة", "Interview Time")}>
                <input
                  type="time"
                  value={interviewTime}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setInterviewTime(e.target.value)}
                  dir="ltr"
                  className={INPUT_CLS}
                />
              </Field>
            </div>
            <Field label={t("رقم واتساب المقابلة (اختياري)", "WhatsApp Phone (Optional)")}>
              <input
                type="text"
                value={whatsappPhone}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setWhatsappPhone(e.target.value)}
                placeholder={offer.customerPhoneMasked}
                dir="ltr"
                className={INPUT_CLS}
              />
            </Field>
            <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={enableSoftHold}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEnableSoftHold(e.target.checked)}
                className="mt-0.5 accent-[#167D83]"
              />
              <span>
                {t(
                  "تفعيل حجز مبدئي مؤقت لمدة 24 ساعة (يُظهر شارة للزملاء بأن المرشح في مقابلة جارية دون تنفيذ حجز ذري).",
                  "Enable 24-hour temporary Soft Hold (displays a badge to colleagues without executing an atomic reservation)."
                )}
              </span>
            </label>
            {reminderHref && (
              <div className="flex justify-end">
                <a
                  href={reminderHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>{t("إرسال تذكير موعد المقابلة عبر واتساب", "Send Interview Reminder via WhatsApp")}</span>
                </a>
              </div>
            )}
          </div>
        )}

        <Field label={t("ملاحظات المكالمة / إفادة العميل", "Call / Feedback Notes")} required>
          <textarea
            required
            minLength={3}
            rows={3}
            value={notes}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setNotes(e.target.value)}
            placeholder={t(
              "مثال: وافق العميل بعد مراجعة السيرة وطلب استكمال الحجز الرسمي...",
              "e.g. Client approved after reviewing CV and requested formal reservation..."
            )}
            className={INPUT_CLS}
          />
        </Field>

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
          <button type="button" onClick={onClose} className={BTN_SECONDARY}>
            {t("إلغاء", "Cancel")}
          </button>
          <button type="submit" disabled={saving} className={BTN_PRIMARY}>
            {saving ? t("جارٍ الحفظ...", "Saving...") : t("حفظ الإفادة", "Save Feedback")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// 4. Cancellation Request Modal (Mandatory Structured Reason)
// ---------------------------------------------------------------------------
interface CancellationRequestModalProps {
  reservation: EnrichedReservation | null;
  onClose: () => void;
  saving: boolean;
  onSubmit: (payload: {
    reservationId: string;
    reasonCategory: CancellationReasonCategory;
    reason: string;
  }) => Promise<void>;
}

export function CancellationRequestModal({
  reservation,
  onClose,
  saving,
  onSubmit,
}: CancellationRequestModalProps) {
  const { lang, t } = useI18n();
  const [reasonCategory, setReasonCategory] = useState<CancellationReasonCategory>("CLIENT_CANCELLED");
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (reservation) {
      setReasonCategory(
        reservation.candidateMedicalStatus === "UNFIT"
          ? "MEDICAL_UNFIT"
          : reservation.candidateStatus === "WITHDRAWN"
            ? "CANDIDATE_WITHDREW"
            : "CLIENT_CANCELLED"
      );
      setReason("");
    }
  }, [reservation]);

  if (!reservation) return null;
  const hasGovRefs = Boolean(reservation.visaNumber || reservation.musanedContractNo);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmit({ reservationId: reservation.id, reasonCategory, reason });
  };

  return (
    <Modal
      open={Boolean(reservation)}
      onClose={onClose}
      title={t("رفع طلب إلغاء حجز", "Submit Reservation Cancellation Request")}
      subtitle={`${reservation.code} — ${reservation.candidateName} · ${reservation.customerName}`}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {hasGovRefs && (
          <div className="bg-rose-50 border border-rose-200 rounded-lg p-3 text-xs text-rose-900 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">
                {t("تحذير: توجد مراجع حكومية مرتبطة بهذا الحجز", "Warning: Government References Linked")}
              </div>
              <p className="mt-0.5">
                {t(
                  "الإلغاء الداخلي لا يلغي عقد مساند أو التأشيرة تلقائياً، وسيتطلب متابعة ميدانية من المندوب.",
                  "Internal cancellation does not cancel Musaned/Visa automatically and requires representative follow-up."
                )}
              </p>
            </div>
          </div>
        )}

        <Field label={t("تصنيف سبب الإلغاء (إلزامي)", "Cancellation Category (Required)")} required>
          <select
            value={reasonCategory}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
              setReasonCategory(e.target.value as CancellationReasonCategory)
            }
            className={INPUT_CLS}
          >
            {CANCELLATION_REASON_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {lang === "ar" ? c.ar : c.en}
              </option>
            ))}
          </select>
        </Field>

        <Field
          label={t("تفاصيل سبب الإلغاء (يُوثّق في سجل التدقيق)", "Cancellation Details (Logged in Audit Log)")}
          required
        >
          <textarea
            required
            minLength={5}
            rows={3}
            value={reason}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setReason(e.target.value)}
            placeholder={t(
              "اشرح السبب بوضوح لتوثيقه في سجل التدقيق وإشعار مدير الطلبات...",
              "Provide clear details for the Audit Log and Request Manager review..."
            )}
            className={INPUT_CLS}
          />
        </Field>

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
          <button type="button" onClick={onClose} className={BTN_SECONDARY}>
            {t("تراجع", "Cancel")}
          </button>
          <button type="submit" disabled={saving} className={BTN_DANGER}>
            {saving
              ? t("جارٍ الإرسال...", "Submitting...")
              : t("إرسال طلب الإلغاء للمدير", "Submit Cancellation Request")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// 5. Approve Cancellation + Release Slot + Instant Replacement Modal
// ---------------------------------------------------------------------------
interface ApproveCancellationModalProps {
  reservation: EnrichedReservation | null;
  onClose: () => void;
  saving: boolean;
  onConfirm: (payload: {
    reservationId: string;
    reasonCategory: CancellationReasonCategory;
    reason: string;
    returnCandidateToAvailable: boolean;
    jumpToReplacement: boolean;
  }) => Promise<void>;
}

export function ApproveCancellationModal({
  reservation,
  onClose,
  saving,
  onConfirm,
}: ApproveCancellationModalProps) {
  const { lang, t } = useI18n();
  const [reasonCategory, setReasonCategory] = useState<CancellationReasonCategory>("CLIENT_CANCELLED");
  const [reason, setReason] = useState("");
  const [returnCandidateToAvailable, setReturnCandidateToAvailable] = useState(true);

  useEffect(() => {
    if (reservation) {
      const initialCat: CancellationReasonCategory =
        reservation.cancellationRequest?.reasonCategory ||
        (reservation.candidateMedicalStatus === "UNFIT"
          ? "MEDICAL_UNFIT"
          : reservation.candidateStatus === "WITHDRAWN"
            ? "CANDIDATE_WITHDREW"
            : "CLIENT_CANCELLED");
      setReasonCategory(initialCat);
      setReason(reservation.cancellationRequest?.reason || "");
      setReturnCandidateToAvailable(
        initialCat !== "CANDIDATE_WITHDREW" && initialCat !== "MEDICAL_UNFIT"
      );
    }
  }, [reservation]);

  if (!reservation) return null;
  const hasGovRefs = Boolean(reservation.visaNumber || reservation.musanedContractNo);
  const canSubmit = reason.trim().length >= 5;

  const submitWith = async (jumpToReplacement: boolean) => {
    if (!canSubmit) return;
    await onConfirm({
      reservationId: reservation.id,
      reasonCategory,
      reason: reason.trim(),
      returnCandidateToAvailable,
      jumpToReplacement,
    });
  };

  return (
    <Modal
      open={Boolean(reservation)}
      onClose={onClose}
      title={t("اعتماد الإلغاء وتحرير الكمية", "Approve Cancellation & Release Quantity")}
      subtitle={`${reservation.code} — ${reservation.candidateName} · ${reservation.requestCode}`}
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-900">
          {t(
            "سيؤدي الاعتماد إلى إنقاص المحجوز وقيد الإجراء (-1) وإعادة المقعد إلى المتبقي (+1) وفق معادلات محرك الكميات الموحد، وتوثيق السبب في سجل التدقيق.",
            "Approval decrements Reserved & In-Progress (-1), returns the slot to Remaining (+1) under the unified Quantity Engine, and records the reason in the Audit Log."
          )}
        </div>

        {hasGovRefs && (
          <div className="bg-rose-50 border border-rose-200 rounded-lg p-3 text-xs text-rose-900 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div>
              {t(
                "تنبيه حكومي: يحتوي الملف على رقم تأشيرة أو عقد مساند؛ يتطلب استكمال الإلغاء الحكومي من قبل المندوب.",
                "Government Alert: Linked Musaned/Visa references require manual government cancellation by the representative."
              )}
            </div>
          </div>
        )}

        <Field label={t("تصنيف سبب الإلغاء (إلزامي)", "Cancellation Reason Category (Required)")} required>
          <select
            value={reasonCategory}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
              const nextCat = e.target.value as CancellationReasonCategory;
              setReasonCategory(nextCat);
              if (nextCat === "CANDIDATE_WITHDREW" || nextCat === "MEDICAL_UNFIT") {
                setReturnCandidateToAvailable(false);
              }
            }}
            className={INPUT_CLS}
          >
            {CANCELLATION_REASON_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {lang === "ar" ? c.ar : c.en}
              </option>
            ))}
          </select>
        </Field>

        <Field label={t("سبب الإلغاء المعتمد (5 أحرف على الأقل)", "Approved Cancellation Reason (min 5 chars)")} required>
          <textarea
            required
            minLength={5}
            rows={3}
            value={reason}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setReason(e.target.value)}
            placeholder={t("وثّق سبب الإلغاء بدقة...", "Document exact cancellation reason...")}
            className={INPUT_CLS}
          />
        </Field>

        <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={returnCandidateToAvailable}
            disabled={reasonCategory === "CANDIDATE_WITHDREW" || reasonCategory === "MEDICAL_UNFIT"}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
              setReturnCandidateToAvailable(e.target.checked)
            }
            className="mt-0.5 accent-[#167D83]"
          />
          <span>
            {t(
              "إعادة المرشح إلى قائمة «معتمد ومتاح للمطابقة» (تُعطّل تلقائياً في حالتي الانسحاب أو عدم اللياقة الطبية).",
              "Return candidate to Approved & Available pool (automatically disabled if Withdrawn or Medically Unfit)."
            )}
          </span>
        </label>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-200">
          <button type="button" onClick={onClose} className={BTN_SECONDARY}>
            {t("إلغاء", "Cancel")}
          </button>
          <button
            type="button"
            disabled={saving || !canSubmit}
            onClick={() => void submitWith(false)}
            className={BTN_DANGER}
          >
            {t("اعتماد الإلغاء وتحرير الكمية", "Approve & Release")}
          </button>
          <button
            type="button"
            disabled={saving || !canSubmit}
            onClick={() => void submitWith(true)}
            className={BTN_TEAL}
          >
            <Sparkles className="w-4 h-4" />
            <span>{t("تحرير الكمية + ترشيح بديل فوري", "Release + Nominate Replacement")}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
}
