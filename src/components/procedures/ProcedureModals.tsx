import React, { useEffect, useState } from "react";
import { sanitizeLatinNumberInput, toLatinDigits } from "../../shared/latinDigits.ts";
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileCheck,
  MessageCircle,
  Paperclip,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  X,
} from "lucide-react";
import { SmartCombobox } from "../ui/SmartCombobox.tsx";
import { LatinDateTimeInput } from "../ui/LatinDateTimeInput.tsx";
import type {
  ExternalProcedureSettings,
  ExternalProcedureStage,
  ProcedureCancellationReason,
} from "../../shared/types";
import { useI18n } from "../../i18n";
import { Modal } from "../ui";
import { downloadProtectedFile, fileToBase64 } from "../../lib/api";
import { openWhatsAppStationChat } from "../../lib/navFocus.ts";
import {
  ATTACHMENT_CATEGORY_LABELS,
  CANCELLATION_REASON_LABELS,
  buildSafeWhatsAppHref,
  formatFileSize,
  formatShortTimestamp,
  getTemplateForStage,
  renderProcedureTemplate,
  type ClientRescuePayload,
  type EnrichedProcedure,
  type ProcedureDelegateOption,
  type ProcedureRbac,
} from "../../lib/proceduresSmartFilter";

// ============================================================================
// 1. Stage Update Modal (with inline Stage Proof upload + TRAVELED_OTHER_AGENCY)
// ============================================================================
interface StageUpdateModalProps {
  procedure: EnrichedProcedure | null;
  settings: ExternalProcedureSettings;
  rbac: ProcedureRbac;
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    stage: ExternalProcedureStage;
    note: string;
    musanedContractNo?: string;
    musanedRequestNo?: string;
    visaNumber?: string;
    flightNumber?: string;
    arrivalDate?: string;
    arrivalProofVerified?: boolean;
    medicalFeeSar?: number;
    cancellationReason?: ProcedureCancellationReason;
    proofFileName?: string;
    proofFileBase64?: string;
    proofLabel?: string;
    skipPreviousStages?: boolean;
    skipReason?: string;
  }) => Promise<void>;
}

export function StageUpdateModal({
  procedure,
  settings,
  rbac,
  busy,
  onClose,
  onSubmit,
}: StageUpdateModalProps) {
  const { lang } = useI18n();
  const [stage, setStage] = useState<ExternalProcedureStage>("GOV_AUTH_PENDING");
  const [note, setNote] = useState("");
  const [musanedContractNo, setMusanedContractNo] = useState("");
  const [musanedRequestNo, setMusanedRequestNo] = useState("");
  const [visaNumber, setVisaNumber] = useState("");
  const [flightNumber, setFlightNumber] = useState("");
  const [arrivalDate, setArrivalDate] = useState("");
  const [arrivalProofVerified, setArrivalProofVerified] = useState(false);
  const [medicalFeeSar, setMedicalFeeSar] = useState("");
  const [cancellationReason, setCancellationReason] =
    useState<ProcedureCancellationReason>("TRAVELED_OTHER_AGENCY");
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [skipReason, setSkipReason] = useState("");

  const SEQUENTIAL_STAGES: ExternalProcedureStage[] = [
    "GOV_AUTH_PENDING",
    "MEDICAL_CHECK",
    "VISA_ISSUED",
    "TICKET_BOOKED",
    "TRAVELLED",
    "ARRIVED_PENDING_HANDOVER",
  ];
  const currentSeqIdx = procedure ? SEQUENTIAL_STAGES.indexOf(procedure.stage) : -1;
  const targetSeqIdx = SEQUENTIAL_STAGES.indexOf(stage);
  const requiresSkipReason = Boolean(
    procedure &&
      targetSeqIdx > 0 &&
      targetSeqIdx > currentSeqIdx + 1 &&
      SEQUENTIAL_STAGES.slice(Math.max(0, currentSeqIdx + 1), targetSeqIdx).some(
        (st) => procedure.skippedStages?.[st]?.status !== "skipped_with_note"
      )
  );

  useEffect(() => {
    if (procedure) {
      setStage(
        procedure.stage === "INITIATED"
          ? "GOV_AUTH_PENDING"
          : procedure.stage === "HANDED_OVER" || procedure.stage === "FILE_CANCELLED"
            ? "GOV_AUTH_PENDING"
            : procedure.stage
      );
      setNote("");
      setMusanedContractNo(procedure.musanedContractNo || "");
      setMusanedRequestNo(procedure.musanedRequestNo || "");
      setVisaNumber(procedure.visaNumber || "");
      setFlightNumber(procedure.flightNumber || "");
      setArrivalDate(procedure.arrivalDate ? procedure.arrivalDate.slice(0, 16) : "");
      setArrivalProofVerified(Boolean(procedure.arrivalProofVerified));
      setMedicalFeeSar("");
      setCancellationReason("TRAVELED_OTHER_AGENCY");
      setProofFile(null);
      setSkipReason("");
    }
  }, [procedure]);

  if (!procedure) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    let proofFileName: string | undefined;
    let proofFileBase64: string | undefined;
    if (proofFile && settings.features.stageProofAttachmentsEnabled) {
      proofFileName = proofFile.name;
      proofFileBase64 = await fileToBase64(proofFile);
    }

    await onSubmit({
      stage,
      note: note.trim(),
      musanedContractNo: musanedContractNo.trim() || undefined,
      musanedRequestNo: rbac.canVerifyMusaned ? musanedRequestNo.trim() || undefined : undefined,
      visaNumber: visaNumber.trim() || undefined,
      flightNumber: flightNumber.trim() || undefined,
      arrivalDate: arrivalDate.trim() || undefined,
      arrivalProofVerified: stage === "ARRIVED_PENDING_HANDOVER" ? arrivalProofVerified : undefined,
      medicalFeeSar:
        stage === "MEDICAL_FAILED" && !rbac.hideFinancialAmounts && Number(medicalFeeSar) > 0
          ? Number(medicalFeeSar)
          : undefined,
      cancellationReason: stage === "FILE_CANCELLED" ? cancellationReason : undefined,
      proofFileName,
      proofFileBase64,
      proofLabel: stage,
      ...(requiresSkipReason
        ? { skipPreviousStages: true, skipReason: skipReason.trim() }
        : {}),
    });
  };

  return (
    <Modal
      open={Boolean(procedure)}
      onClose={onClose}
      title={
        lang === "ar"
          ? `تحديث مرحلة الإجراء الخارجي — ${procedure.code}`
          : `Update External Stage — ${procedure.code}`
      }
      maxWidth="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 flex flex-wrap items-center gap-x-3 gap-y-1">
          <strong className="text-[#17243A]">{procedure.candidateName}</strong>
          <span className="text-slate-400">·</span>
          <span>{procedure.customerName}</span>
          <span className="text-slate-400">·</span>
          <span dir="ltr" className="font-mono text-[#167D83]">
            {procedure.requestCode}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-[#17243A] mb-1">
              {lang === "ar" ? "المرحلة الجديدة *" : "New Stage *"}
            </label>
            <SmartCombobox
              required
              value={stage}
              onChange={(val) => setStage(val as ExternalProcedureStage)}
              options={[
                {
                  value: "GOV_AUTH_PENDING",
                  label: lang === "ar" ? "1. بانتظار التفويض / مساند" : "1. Musaned / Gov Auth Pending",
                  keywords: ["تفويض", "مساند", "gov", "musaned"],
                },
                {
                  value: "MEDICAL_CHECK",
                  label: lang === "ar" ? "2. الفحص الطبي" : "2. Medical Check",
                  keywords: ["فحص", "طبي", "medical"],
                },
                {
                  value: "MEDICAL_FAILED",
                  label: lang === "ar" ? "3. فشل الفحص الطبي (حظر تلقائي)" : "3. Medical Failed (Auto-Block)",
                  keywords: ["فشل", "حظر", "failed"],
                },
                {
                  value: "VISA_ISSUED",
                  label: lang === "ar" ? "4. تم إصدار التأشيرة" : "4. Visa Issued",
                  keywords: ["تأشيرة", "فيزا", "visa"],
                },
                {
                  value: "TICKET_BOOKED",
                  label: lang === "ar" ? "5. تم حجز التذكرة" : "5. Ticket Booked",
                  keywords: ["تذكرة", "حجز", "ticket"],
                },
                {
                  value: "TRAVELLED",
                  label: lang === "ar" ? "6. غادرت / في الطريق" : "6. Departed / Travelled",
                  keywords: ["سفر", "مغادرة", "travel"],
                },
                {
                  value: "ARRIVED_PENDING_HANDOVER",
                  label: lang === "ar" ? "7. وصل – بانتظار محضر التسليم" : "7. Arrived – Pending Handover",
                  keywords: ["وصول", "تسليم", "arrived"],
                },
                ...(rbac.canCancel
                  ? [
                      {
                        value: "FILE_CANCELLED",
                        label: lang === "ar" ? "8. إلغاء الملف أو المرشحة (تحرير المقعد)" : "8. Cancel File / Candidate",
                        keywords: ["إلغاء", "حذف", "cancel"],
                      },
                    ]
                  : []),
              ]}
              placeholder={lang === "ar" ? "ابحث أو اختر المرحلة الجديدة..." : "Search or select stage..."}
            />
          </div>

          {stage === "FILE_CANCELLED" && (
            <div>
              <label className="block text-xs font-bold text-rose-800 mb-1">
                {lang === "ar" ? "سبب الإلغاء *" : "Cancellation Reason *"}
              </label>
              <select
                value={cancellationReason}
                onChange={(e) =>
                  setCancellationReason(e.target.value as ProcedureCancellationReason)
                }
                className="w-full rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-900 focus:border-rose-500 focus:outline-none"
              >
                {(Object.keys(CANCELLATION_REASON_LABELS) as ProcedureCancellationReason[]).map(
                  (key) => (
                    <option key={key} value={key}>
                      {lang === "ar"
                        ? CANCELLATION_REASON_LABELS[key].ar
                        : CANCELLATION_REASON_LABELS[key].en}
                    </option>
                  )
                )}
              </select>
            </div>
          )}

          {requiresSkipReason && (
            <div className="sm:col-span-2 rounded-xl border border-amber-300 bg-amber-50/90 p-3 space-y-2">
              <div className="flex items-center gap-2 text-xs font-extrabold text-amber-900">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                <span>
                  {lang === "ar"
                    ? "تجاوز مرحلة سابقة غير مكتملة — يجب توثيق سبب التخطي (سيظهر بعلامة ؟ على المرحلة)"
                    : "Skipping incomplete stage — mandatory skip reason required"}
                </span>
              </div>
              <input
                type="text"
                required
                minLength={3}
                value={skipReason}
                onChange={(e) => setSkipReason(e.target.value)}
                placeholder={lang === "ar" ? "اكتب سبب التخطي / الملاحظة الإلزامية..." : "Enter mandatory skip reason..."}
                className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs text-[#17243A] focus:border-amber-500 focus:outline-none"
              />
            </div>
          )}

          {stage !== "FILE_CANCELLED" && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === "ar" ? "رقم عقد مساند" : "Musaned Contract No."}
              </label>
              <input
                type="text"
                value={musanedContractNo}
                onChange={(e) => setMusanedContractNo(e.target.value)}
                dir="ltr"
                placeholder="MSN-2026-..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono focus:border-[#167D83] focus:outline-none"
              />
            </div>
          )}

          {stage !== "FILE_CANCELLED" && rbac.canVerifyMusaned && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === "ar" ? "رقم طلب مساند (اختياري للمكتب)" : "Musaned Request No. (Optional)"}
              </label>
              <input
                type="text"
                value={musanedRequestNo}
                onChange={(e) => setMusanedRequestNo(e.target.value)}
                dir="ltr"
                placeholder="REQ / MSN-..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono focus:border-[#167D83] focus:outline-none"
              />
            </div>
          )}
        </div>

        {stage === "FILE_CANCELLED" && cancellationReason === "TRAVELED_OTHER_AGENCY" && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900 space-y-1">
            <div className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
              {lang === "ar"
                ? "إجراء تلقائي ذري (حماية المكتب وإنقاذ العميل):"
                : "Atomic Protection & Client Rescue Action:"}
            </div>
            <p>
              {lang === "ar"
                ? "سيتم وسم المرشحة كـ «منسحبة ومحظورة من إعادة الترشيح»، وتسجيل الحادثة في مؤشر التزام المندوب، وتحرير المقعد فوراً على طلب العميل، وفتح مسار إنقاذ العميل لترشيح بديل معتمد."
                : "Candidate will be marked WITHDRAWN & blocked from future nomination, logged on delegate scorecard, seat released atomically, and Client Rescue modal opened."}
            </p>
          </div>
        )}

        {stage !== "FILE_CANCELLED" && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === "ar" ? "رقم التأشيرة" : "Visa Number"}
              </label>
              <input
                type="text"
                value={visaNumber}
                onChange={(e) => setVisaNumber(e.target.value)}
                dir="ltr"
                placeholder="VSA-..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono focus:border-[#167D83] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === "ar" ? "رقم الرحلة" : "Flight Number"}
              </label>
              <input
                type="text"
                value={flightNumber}
                onChange={(e) => setFlightNumber(e.target.value)}
                dir="ltr"
                placeholder="SV871"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono focus:border-[#167D83] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === "ar" ? "تاريخ ووقت الوصول" : "Arrival Date & Time"}
              </label>
              <LatinDateTimeInput
                value={arrivalDate}
                onChange={setArrivalDate}
                isAr={lang === "ar"}
              />
            </div>
          </div>
        )}

        {stage === "ARRIVED_PENDING_HANDOVER" && (
          <label className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950 cursor-pointer">
            <input
              type="checkbox"
              checked={arrivalProofVerified}
              onChange={(e) => setArrivalProofVerified(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#167D83]"
            />
            <span>
              <strong>
                {lang === "ar"
                  ? "تأكيد التحقق من إثبات الوصول للمطار"
                  : "Confirm Airport Arrival Proof Verified"}
              </strong>{" "}
              —{" "}
              {lang === "ar"
                ? "ملاحظة: الوصول وحده لا يحوّل المرشحة إلى «مسلّم» إلا بعد إتمام بوابة التسليم الرسمي الموثّقة."
                : "Note: Arrival alone never increments Delivered; Official Handover Gate is required."}
            </span>
          </label>
        )}

        {stage === "MEDICAL_FAILED" && !rbac.hideFinancialAmounts && (
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === "ar"
                ? "رسوم الفحص الطبي المدفوعة (اختياري — ر.س)"
                : "Sunk Medical Fee (Optional — SAR)"}
            </label>
            <input
              type="text"
              inputMode="decimal"
              lang="en"
              value={toLatinDigits(medicalFeeSar)}
              onChange={(e) => setMedicalFeeSar(sanitizeLatinNumberInput(e.target.value, true))}
              dir="ltr"
              placeholder="0"
              className="w-full sm:w-48 rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono tabular-nums focus:border-[#167D83] focus:outline-none"
            />
          </div>
        )}

        {settings.features.stageProofAttachmentsEnabled && (
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-3">
            <label className="flex items-center justify-between gap-2 text-xs font-semibold text-[#17243A] mb-1.5">
              <span className="inline-flex items-center gap-1.5">
                <Paperclip className="h-3.5 w-3.5 text-[#167D83]" />
                {lang === "ar"
                  ? "إرفاق مستند إثبات المرحلة (PDF / صورة — اختياري، حد 8 ميجابايت)"
                  : "Attach Stage Proof Document (PDF / Image — Optional, max 8MB)"}
              </span>
              {proofFile && (
                <button
                  type="button"
                  onClick={() => setProofFile(null)}
                  className="text-rose-600 hover:underline text-[11px] cursor-pointer"
                >
                  {lang === "ar" ? "إزالة" : "Remove"}
                </button>
              )}
            </label>
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              onChange={(e) => setProofFile(e.target.files?.[0] || null)}
              className="block w-full text-xs text-slate-600 file:me-3 file:rounded-xl file:border-0 file:bg-teal-700 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-teal-800 cursor-pointer"
            />
            {proofFile && (
              <div className="mt-1.5 text-[11px] text-emerald-700 font-medium">
                {proofFile.name} ({formatFileSize(proofFile.size)})
              </div>
            )}
          </div>
        )}

        <div>
          <label className="block text-xs font-bold text-[#17243A] mb-1">
            {lang === "ar" ? "ملاحظات وتفاصيل التحديث *" : "Update Notes *"}
          </label>
          <textarea
            rows={3}
            required
            minLength={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              lang === "ar"
                ? "اكتب تفاصيل ما تم إنجازه أو سبب الإلغاء (3 أحرف على الأقل)..."
                : "Enter update details or cancellation notes..."
            }
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-800 focus:border-[#167D83] focus:outline-none"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {lang === "ar" ? "إلغاء" : "Cancel"}
          </button>
          <button
            type="submit"
            disabled={busy || note.trim().length < 3}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold text-white disabled:opacity-50 transition cursor-pointer ${
              stage === "FILE_CANCELLED"
                ? "bg-rose-700 hover:bg-rose-800"
                : "bg-[#167D83] hover:bg-[#12686d]"
            }`}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {busy
              ? lang === "ar"
                ? "جارٍ الحفظ..."
                : "Saving..."
              : stage === "FILE_CANCELLED"
                ? lang === "ar"
                  ? "تأكيد إلغاء الملف وتحرير المقعد"
                  : "Confirm Cancellation & Release Slot"
                : lang === "ar"
                  ? "حفظ تحديث المرحلة"
                  : "Save Stage Update"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ============================================================================
// 2. Follow-Up Ping & WhatsApp Modal
// ============================================================================
interface FollowUpPingModalProps {
  procedure: EnrichedProcedure | null;
  settings: ExternalProcedureSettings;
  officeName: string;
  busy: boolean;
  onClose: () => void;
  onLogPing: (proc: EnrichedProcedure, message: string) => Promise<void>;
}

export function FollowUpPingModal({
  procedure,
  settings,
  officeName,
  busy,
  onClose,
  onLogPing,
}: FollowUpPingModalProps) {
  const { lang } = useI18n();
  const [message, setMessage] = useState("");
  const [loggedSuccess, setLoggedSuccess] = useState(false);

  useEffect(() => {
    if (procedure) {
      const tpl = getTemplateForStage(settings.templates, procedure.stage);
      const rendered = renderProcedureTemplate(tpl, {
        candidateName: procedure.candidateName,
        delegateName: procedure.representativeName,
        procedureCode: procedure.code,
        musanedNo: procedure.musanedContractNo,
        visaNo: procedure.visaNumber,
        flightNo: procedure.flightNumber,
        customerName: procedure.customerName,
        requestCode: procedure.requestCode,
        officeName,
      });
      setMessage(rendered);
      setLoggedSuccess(false);
    }
  }, [procedure, settings.templates, officeName]);

  if (!procedure) return null;

  const waHref = buildSafeWhatsAppHref(
    procedure.delegateWhatsappPhone || procedure.representativePhone,
    message
  );

  const handleLog = async () => {
    if (message.trim().length < 5) return;
    await onLogPing(procedure, message.trim());
    setLoggedSuccess(true);
  };

  return (
    <Modal
      open={Boolean(procedure)}
      onClose={onClose}
      title={
        lang === "ar"
          ? `تذكير ومتابعة المندوب — ${procedure.code}`
          : `Delegate Follow-Up Ping — ${procedure.code}`
      }
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
          <div>
            <strong className="text-[#17243A]">{procedure.representativeName}</strong>
            {procedure.representativePhone && (
              <span dir="ltr" className="ms-2 font-mono text-slate-500 tabular-nums">
                {procedure.representativePhone}
              </span>
            )}
          </div>
          <span className="font-semibold text-[#167D83] tabular-nums">
            {lang === "ar"
              ? `تذكير المرحلة رقم #${procedure.sla.pingCountInStage + 1}`
              : `Stage Ping #${procedure.sla.pingCountInStage + 1}`}
          </span>
        </div>

        <div>
          <label className="block text-xs font-bold text-[#17243A] mb-1">
            {lang === "ar"
              ? "نص رسالة المتابعة (قابل للتعديل قبل الإرسال)"
              : "Follow-up Message (Editable before sending)"}
          </label>
          <textarea
            rows={4}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-800 leading-relaxed focus:border-[#167D83] focus:outline-none"
          />
        </div>

        {loggedSuccess && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            {lang === "ar"
              ? "تم توثيق تذكير المتابعة وإشعار المندوب داخل النظام بنجاح. يمكنك الآن فتح واتساب لإرسال الرسالة."
              : "Follow-up ping logged and in-app notification sent. You can now open WhatsApp."}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {lang === "ar" ? "إغلاق" : "Close"}
          </button>

          <button
            type="button"
            onClick={handleLog}
            disabled={busy || message.trim().length < 5}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 active:bg-teal-900 px-4 py-2 text-xs font-bold text-white shadow-sm disabled:opacity-50 transition-all duration-150 cursor-pointer whitespace-nowrap"
          >
            <BellRing className="h-3.5 w-3.5" />
            {busy
              ? lang === "ar"
                ? "جارٍ التوثيق..."
                : "Logging..."
              : lang === "ar"
                ? "توثيق التذكير وإشعار المندوب"
                : "Log Ping & Notify In-App"}
          </button>

          {waHref ? (
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                if (!loggedSuccess && !busy && message.trim().length >= 5) {
                  void handleLog();
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#167D83] px-4 py-2 text-xs font-bold text-white hover:bg-[#12686d] transition whitespace-nowrap"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              {lang === "ar" ? "إرسال عبر واتساب الآن" : "Send via WhatsApp"}
            </a>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (!loggedSuccess && !busy && message.trim().length >= 5) {
                  void handleLog();
                }
                openWhatsAppStationChat({
                  phone: "",
                  name: procedure.representativeName || procedure.candidateName,
                  entityType: "candidate",
                  entityId: procedure.candidateId,
                  entityCode: procedure.code,
                  prefillText: message,
                });
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-bold text-white hover:bg-[#0d645d] transition whitespace-nowrap"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              {lang === "ar" ? "إدخال الرقم والإرسال عبر واتساب" : "Enter Phone & Send via WhatsApp"}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

// ============================================================================
// 3. Client Rescue Modal (Apology WhatsApp + 1-Click Matching Jump)
// ============================================================================
interface ClientRescueModalProps {
  rescue: ClientRescuePayload | null;
  settings: ExternalProcedureSettings;
  officeName: string;
  hideClientPhones: boolean;
  onClose: () => void;
  onJumpToMatching: (requestId: string, lineItemId: string) => void;
}

export function ClientRescueModal({
  rescue,
  settings,
  officeName,
  hideClientPhones,
  onClose,
  onJumpToMatching,
}: ClientRescueModalProps) {
  const { lang } = useI18n();
  const [apologyText, setApologyText] = useState("");

  useEffect(() => {
    if (rescue) {
      setApologyText(
        renderProcedureTemplate(settings.templates.CLIENT_RESCUE_APOLOGY, {
          candidateName: rescue.candidateName,
          customerName: rescue.customerName,
          requestCode: rescue.requestCode,
          procedureCode: rescue.procedureCode,
          officeName,
        })
      );
    }
  }, [rescue, settings.templates.CLIENT_RESCUE_APOLOGY, officeName]);

  if (!rescue) return null;

  const clientWaHref = hideClientPhones
    ? null
    : buildSafeWhatsAppHref(rescue.customerPhoneRaw, apologyText);

  return (
    <Modal
      open={Boolean(rescue)}
      onClose={onClose}
      title={
        lang === "ar"
          ? `إنقاذ طلب العميل (${rescue.requestCode}) — ترشيح بديل معتمد`
          : `Client Rescue (${rescue.requestCode}) — Nominate Replacement`
      }
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-1">
          <div className="font-bold text-[#17243A]">
            {lang === "ar"
              ? `تم تحرير المقعد على طلب العميل (${rescue.customerName}) بنجاح`
              : `Seat atomically released for client (${rescue.customerName})`}
          </div>
          <p>
            {lang === "ar"
              ? "يمكنك إرسال رسالة اعتذار وطمأنة مهنية للعميل عبر واتساب والانتقال فوراً لمحرك المطابقة الذكي لعرض مرشحة بديلة معتمدة."
              : "Send a reassuring apology message to the client via WhatsApp and jump straight into Smart Matching to nominate an approved replacement."}
          </p>
        </div>

        <div>
          <label className="block text-xs font-bold text-[#17243A] mb-1">
            {lang === "ar"
              ? "رسالة الاعتذار والطمأنة للعميل (قابلة للتعديل)"
              : "Client Apology & Reassurance Message (Editable)"}
          </label>
          <textarea
            rows={4}
            value={apologyText}
            onChange={(e) => setApologyText(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-800 leading-relaxed focus:border-[#167D83] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {lang === "ar" ? "لاحقاً" : "Later"}
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {clientWaHref ? (
              <a
                href={clientWaHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#167D83] bg-white px-3.5 py-2 text-xs font-bold text-[#167D83] hover:bg-[#167D83] hover:text-white transition whitespace-nowrap"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                {lang === "ar" ? "إرسال رسالة الطمأنة للعميل واتساب" : "Send Client WhatsApp"}
              </a>
            ) : hideClientPhones ? (
              <span className="text-[11px] text-slate-500">
                {lang === "ar" ? "رقم العميل محجوب وفق صلاحية الإخفاء" : "Client phone masked by RBAC"}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => {
                  openWhatsAppStationChat({
                    phone: "",
                    name: rescue.customerName,
                    entityType: "client",
                    entityCode: rescue.requestCode,
                    prefillText: apologyText,
                  });
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F766E] bg-white px-3.5 py-2 text-xs font-bold text-[#0F766E] hover:bg-[#0F766E] hover:text-white transition whitespace-nowrap"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                {lang === "ar" ? "إدخال رقم العميل والإرسال واتساب" : "Enter Client Phone & Send WhatsApp"}
              </button>
            )}

            <button
              type="button"
              onClick={() => onJumpToMatching(rescue.requestId, rescue.lineItemId)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#D69A36] px-4 py-2 text-xs font-bold text-[#17243A] hover:bg-[#c48b2d] transition cursor-pointer whitespace-nowrap"
            >
              <UserCheck className="h-3.5 w-3.5" />
              {lang === "ar"
                ? "إنقاذ طلب العميل — ترشيح بديل معتمد الآن"
                : "Jump to Smart Matching Now"}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ============================================================================
// 4. Full Manager/Supervisor Record Edit Modal (NEVER bypasses Handover Gate)
// ============================================================================
interface FullRecordEditModalProps {
  procedure: EnrichedProcedure | null;
  delegates: ProcedureDelegateOption[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (
    procId: string,
    payload: {
      musanedContractNo: string | null;
      visaNumber: string | null;
      flightNumber: string | null;
      arrivalDate: string | null;
      representativeUserId: string;
      candidateWhatsappPhone: string | null;
      delegateWhatsappPhone: string | null;
      stage?: ExternalProcedureStage;
      editReason: string;
    }
  ) => Promise<void>;
}

export function FullRecordEditModal({
  procedure,
  delegates,
  busy,
  onClose,
  onSubmit,
}: FullRecordEditModalProps) {
  const { lang } = useI18n();
  const [musanedContractNo, setMusanedContractNo] = useState("");
  const [musanedRequestNo, setMusanedRequestNo] = useState("");
  const [visaNumber, setVisaNumber] = useState("");
  const [flightNumber, setFlightNumber] = useState("");
  const [arrivalDate, setArrivalDate] = useState("");
  const [representativeUserId, setRepresentativeUserId] = useState("");
  const [candidateWhatsappPhone, setCandidateWhatsappPhone] = useState("");
  const [delegateWhatsappPhone, setDelegateWhatsappPhone] = useState("");
  const [stage, setStage] = useState<ExternalProcedureStage>("GOV_AUTH_PENDING");
  const [editReason, setEditReason] = useState("");

  useEffect(() => {
    if (procedure) {
      setMusanedContractNo(procedure.musanedContractNo || "");
      setVisaNumber(procedure.visaNumber || "");
      setFlightNumber(procedure.flightNumber || "");
      setArrivalDate(procedure.arrivalDate ? procedure.arrivalDate.slice(0, 16) : "");
      setRepresentativeUserId(procedure.representativeUserId);
      setCandidateWhatsappPhone(procedure.candidateWhatsappPhoneRaw || "");
      setDelegateWhatsappPhone(procedure.delegateWhatsappPhone || "");
      setStage(procedure.stage);
      setEditReason("");
    }
  }, [procedure]);

  if (!procedure) return null;

  const isLockedStage =
    procedure.stage === "HANDED_OVER" ||
    procedure.stage === "FILE_CANCELLED" ||
    procedure.stage === "CANCELLED";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editReason.trim().length < 3) return;
    await onSubmit(procedure.id, {
      musanedContractNo: musanedContractNo.trim() || null,
      visaNumber: visaNumber.trim() || null,
      flightNumber: flightNumber.trim() || null,
      arrivalDate: arrivalDate.trim() || null,
      representativeUserId,
      candidateWhatsappPhone: candidateWhatsappPhone.trim() || null,
      delegateWhatsappPhone: delegateWhatsappPhone.trim() || null,
      stage: !isLockedStage ? stage : undefined,
      editReason: editReason.trim(),
    });
  };

  return (
    <Modal
      open={Boolean(procedure)}
      onClose={onClose}
      title={
        lang === "ar"
          ? `تعديل شامل لسجل الإجراء الخارجي — ${procedure.code}`
          : `Full Manager Record Edit — ${procedure.code}`
      }
      maxWidth="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 flex items-start gap-2">
          <ShieldCheck className="h-4 w-4 text-[#167D83] shrink-0 mt-0.5" />
          <span>
            {lang === "ar"
              ? "يتم توثيق جميع القيم قبل وبعد التعديل في سجل التدقيق غير القابل للتعديل. التحويل إلى «تم التسليم» يبقى حصرياً عبر بوابة التسليم الرسمي."
              : "All before/after values are recorded in the immutable Audit Log. Moving to Handed Over remains strictly gated by the Official Handover Gate."}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === "ar" ? "عقد مساند" : "Musaned Contract No."}
            </label>
            <input
              type="text"
              value={musanedContractNo}
              onChange={(e) => setMusanedContractNo(e.target.value)}
              dir="ltr"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono focus:border-[#167D83] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === "ar" ? "رقم التأشيرة" : "Visa Number"}
            </label>
            <input
              type="text"
              value={visaNumber}
              onChange={(e) => setVisaNumber(e.target.value)}
              dir="ltr"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono focus:border-[#167D83] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === "ar" ? "رقم الرحلة" : "Flight Number"}
            </label>
            <input
              type="text"
              value={flightNumber}
              onChange={(e) => setFlightNumber(e.target.value)}
              dir="ltr"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono focus:border-[#167D83] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === "ar" ? "تاريخ ووقت الوصول" : "Arrival Date & Time"}
            </label>
            <LatinDateTimeInput
              value={arrivalDate}
              onChange={setArrivalDate}
              isAr={lang === "ar"}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === "ar" ? "المندوب الخارجي المسؤول" : "Assigned External Delegate"}
            </label>
            <SmartCombobox
              value={representativeUserId}
              onChange={setRepresentativeUserId}
              options={delegates.map((d) => ({
                value: d.id,
                label: d.fullName,
                subtitle: d.delegateCountry || undefined,
                keywords: [d.fullName, d.delegateCountry || ""],
              }))}
              placeholder={lang === "ar" ? "ابحث عن المندوب بالاسم أو الكود أو الدولة..." : "Search delegate by name, code, or country..."}
              inputClassName="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#17243A] focus:border-[#167D83] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === "ar" ? "تصحيح المرحلة (بدون تجاوز بوابة التسليم)" : "Stage Override (No Handover Bypass)"}
            </label>
            <select
              value={stage}
              disabled={isLockedStage}
              onChange={(e) => setStage(e.target.value as ExternalProcedureStage)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#17243A] disabled:bg-slate-100 disabled:text-slate-500 focus:border-[#167D83] focus:outline-none"
            >
              <option value="INITIATED">{lang === "ar" ? "بداية الإجراء" : "Initiated"}</option>
              <option value="GOV_AUTH_PENDING">{lang === "ar" ? "مساند / التفويض" : "Musaned / Auth"}</option>
              <option value="MEDICAL_CHECK">{lang === "ar" ? "الفحص الطبي" : "Medical Check"}</option>
              <option value="MEDICAL_FAILED">{lang === "ar" ? "فشل الفحص الطبي" : "Medical Failed"}</option>
              <option value="VISA_ISSUED">{lang === "ar" ? "إصدار التأشيرة" : "Visa Issued"}</option>
              <option value="TICKET_BOOKED">{lang === "ar" ? "حجز التذكرة" : "Ticket Booked"}</option>
              <option value="TRAVELLED">{lang === "ar" ? "المغادرة / السفر" : "Departed"}</option>
              <option value="ARRIVED_PENDING_HANDOVER">
                {lang === "ar" ? "وصل – بانتظار محضر التسليم" : "Arrived – Pending Handover"}
              </option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === "ar" ? "رقم واتساب المرشحة (للتواصل المباشر)" : "Candidate WhatsApp Phone"}
            </label>
            <input
              type="text"
              value={candidateWhatsappPhone}
              onChange={(e) => setCandidateWhatsappPhone(e.target.value)}
              dir="ltr"
              placeholder="+639..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono focus:border-[#167D83] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === "ar" ? "رقم واتساب المندوب (تخصيص للملف)" : "Delegate WhatsApp Phone"}
            </label>
            <input
              type="text"
              value={delegateWhatsappPhone}
              onChange={(e) => setDelegateWhatsappPhone(e.target.value)}
              dir="ltr"
              placeholder="+9665..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono focus:border-[#167D83] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-[#17243A] mb-1">
            {lang === "ar" ? "سبب التعديل الإداري (إلزامي للتدقيق) *" : "Reason for Edit (Required for Audit) *"}
          </label>
          <input
            type="text"
            required
            minLength={3}
            value={editReason}
            onChange={(e) => setEditReason(e.target.value)}
            placeholder={
              lang === "ar"
                ? "مثال: تصحيح رقم الرحلة وتحديث المندوب المسؤول..."
                : "e.g., Corrected flight number and reassigned delegate..."
            }
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#167D83] focus:outline-none"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {lang === "ar" ? "إلغاء" : "Cancel"}
          </button>
          <button
            type="submit"
            disabled={busy || editReason.trim().length < 3}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#167D83] px-4 py-2 text-xs font-bold text-white hover:bg-[#12686d] disabled:opacity-50 transition cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            {busy ? (lang === "ar" ? "جارٍ الحفظ..." : "Saving...") : lang === "ar" ? "حفظ التعديلات" : "Save Changes"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ============================================================================
// 5. Attachments Manager Modal (Upload, Preview, Download, Rename/Replace, Delete)
// ============================================================================
interface AttachmentsManagerModalProps {
  procedure: EnrichedProcedure | null;
  rbac: ProcedureRbac;
  stageProofEnabled: boolean;
  busy: boolean;
  onClose: () => void;
  onUpload: (procId: string, file: File, category: string) => Promise<void>;
  onRenameOrReplace: (
    procId: string,
    docId: string,
    payload: { fileName?: string; category?: string; file?: File | null }
  ) => Promise<void>;
  onDelete: (procId: string, docId: string) => Promise<void>;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}

export function AttachmentsManagerModal({
  procedure,
  rbac,
  stageProofEnabled,
  busy,
  onClose,
  onUpload,
  onRenameOrReplace,
  onDelete,
  onToast,
}: AttachmentsManagerModalProps) {
  const { lang } = useI18n();
  const [newFile, setNewFile] = useState<File | null>(null);
  const [newCategory, setNewCategory] = useState<string>("MEDICAL_CHECK");
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [editFileName, setEditFileName] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [replaceFile, setReplaceFile] = useState<File | null>(null);

  useEffect(() => {
    if (procedure) {
      setNewFile(null);
      setNewCategory(procedure.stage === "HANDED_OVER" ? "HANDOVER_MINUTES" : procedure.stage);
      setEditingDocId(null);
      setReplaceFile(null);
    }
  }, [procedure]);

  if (!procedure) return null;

  const canUpload =
    stageProofEnabled && (rbac.canManageAttachments || rbac.canUpdateStage);

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFile) return;
    await onUpload(procedure.id, newFile, newCategory);
    setNewFile(null);
  };

  const handleEditSave = async (docId: string) => {
    await onRenameOrReplace(procedure.id, docId, {
      fileName: editFileName.trim() || undefined,
      category: editCategory || undefined,
      file: replaceFile,
    });
    setEditingDocId(null);
    setReplaceFile(null);
  };

  return (
    <Modal
      open={Boolean(procedure)}
      onClose={onClose}
      title={
        lang === "ar"
          ? `إدارة مرفقات الإجراء — ${procedure.code}`
          : `Attachments Manager — ${procedure.code}`
      }
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        {canUpload && (
          <form
            onSubmit={handleUploadSubmit}
            className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3"
          >
            <div className="text-xs font-bold text-[#17243A] flex items-center gap-1.5">
              <Upload className="h-3.5 w-3.5 text-[#167D83]" />
              {lang === "ar" ? "رفع مرفق إثبات جديد" : "Upload New Stage Proof"}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#17243A]"
              >
                {Object.entries(ATTACHMENT_CATEGORY_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lang === "ar" ? lbl.ar : lbl.en}
                  </option>
                ))}
              </select>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp"
                onChange={(e) => setNewFile(e.target.files?.[0] || null)}
                className="block w-full text-xs text-slate-600 file:me-2 file:rounded-xl file:border-0 file:bg-teal-700 hover:file:bg-teal-800 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white cursor-pointer"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy || !newFile}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#167D83] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#12686d] disabled:opacity-50 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                {busy ? (lang === "ar" ? "جارٍ الرفع..." : "Uploading...") : lang === "ar" ? "رفع المرفق" : "Upload"}
              </button>
            </div>
          </form>
        )}

        <div className="space-y-2">
          <div className="text-xs font-bold text-[#17243A]">
            {lang === "ar"
              ? `المرفقات المحفوظة (${procedure.attachments.length})`
              : `Stored Attachments (${procedure.attachments.length})`}
          </div>

          {procedure.attachments.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
              {lang === "ar" ? "لا توجد مرفقات محفوظة لهذا الملف حتى الآن." : "No attachments uploaded yet."}
            </div>
          ) : (
            <div className="space-y-2">
              {procedure.attachments.map((att) => {
                const isEditing = editingDocId === att.id;
                const catInfo = ATTACHMENT_CATEGORY_LABELS[att.category] || {
                  ar: att.category,
                  en: att.category,
                };
                return (
                  <div
                    key={att.id}
                    className="rounded-xl border border-slate-200 bg-white p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-[#17243A] truncate">
                          {att.fileName}
                          {att.isHandoverPrimary && (
                            <span className="ms-2 text-[11px] font-bold text-emerald-700">
                              ({lang === "ar" ? "محضر التسليم الرسمي" : "Primary Handover Minutes"})
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2">
                          <span>{lang === "ar" ? catInfo.ar : catInfo.en}</span>
                          <span>·</span>
                          <span dir="ltr" className="tabular-nums">
                            {formatFileSize(att.sizeBytes)}
                          </span>
                          <span>·</span>
                          <span>{att.uploadedByName || "-"}</span>
                          <span>·</span>
                          <span dir="ltr" className="tabular-nums">
                            {formatShortTimestamp(att.createdAt, lang)}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <a
                          href={`/api/v1/documents/${att.id}/download?inline=1`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-[#167D83] hover:bg-slate-50"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          {lang === "ar" ? "معاينة" : "Preview"}
                        </a>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await downloadProtectedFile(
                                `/api/v1/documents/${att.id}/download`,
                                att.fileName
                              );
                            } catch (err) {
                              onToast(
                                "error",
                                err instanceof Error ? err.message : "Download failed"
                              );
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" />
                          {lang === "ar" ? "تحميل" : "Download"}
                        </button>
                        {rbac.canManageAttachments && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDocId(isEditing ? null : att.id);
                              setEditFileName(att.fileName);
                              setEditCategory(att.category);
                              setReplaceFile(null);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            {lang === "ar" ? "تعديل/استبدال" : "Edit"}
                          </button>
                        )}
                        {rbac.canManageAttachments &&
                          !(procedure.stage === "HANDED_OVER" && att.isHandoverPrimary) && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => onDelete(procedure.id, att.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              {lang === "ar" ? "حذف" : "Delete"}
                            </button>
                          )}
                      </div>
                    </div>

                    {isEditing && rbac.canManageAttachments && (
                      <div className="border-t border-slate-100 pt-2.5 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={editFileName}
                            onChange={(e) => setEditFileName(e.target.value)}
                            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                            placeholder={lang === "ar" ? "اسم الملف" : "File name"}
                          />
                          <select
                            value={editCategory}
                            onChange={(e) => setEditCategory(e.target.value)}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          >
                            {Object.entries(ATTACHMENT_CATEGORY_LABELS).map(([k, lbl]) => (
                              <option key={k} value={k}>
                                {lang === "ar" ? lbl.ar : lbl.en}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <input
                            type="file"
                            accept=".pdf,.png,.jpg,.jpeg,.webp"
                            onChange={(e) => setReplaceFile(e.target.files?.[0] || null)}
                            className="text-[11px] text-slate-600"
                          />
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingDocId(null)}
                              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-600 cursor-pointer"
                            >
                              {lang === "ar" ? "إلغاء" : "Cancel"}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleEditSave(att.id)}
                              className="rounded-lg bg-[#167D83] px-3 py-1 text-xs font-bold text-white hover:bg-[#12686d] cursor-pointer"
                            >
                              {lang === "ar" ? "حفظ التحديث" : "Save"}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

// ============================================================================
// 6. Official Handover Gate Modal (STRICT 4-Condition Gate — UNTOUCHED RULE)
// ============================================================================
interface OfficialHandoverGateModalProps {
  procedure: EnrichedProcedure | null;
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    recipientName: string;
    recipientNationalId: string;
    arrivalProofVerified: true;
    signedMinutesConfirmed: true;
    recipientIdVerified: true;
    handoverFileName: string;
    handoverFileBase64: string;
  }) => Promise<void>;
}

export function OfficialHandoverGateModal({
  procedure,
  busy,
  onClose,
  onSubmit,
}: OfficialHandoverGateModalProps) {
  const { lang } = useI18n();
  const [recipientName, setRecipientName] = useState("");
  const [recipientNationalId, setRecipientNationalId] = useState("");
  const [arrivalProofVerified, setArrivalProofVerified] = useState(false);
  const [signedMinutesConfirmed, setSignedMinutesConfirmed] = useState(false);
  const [recipientIdVerified, setRecipientIdVerified] = useState(false);
  const [handoverFile, setHandoverFile] = useState<File | null>(null);

  useEffect(() => {
    if (procedure) {
      setRecipientName(procedure.customerName || "");
      setRecipientNationalId(procedure.customerIdentifier || "");
      setArrivalProofVerified(Boolean(procedure.arrivalProofVerified));
      setSignedMinutesConfirmed(false);
      setRecipientIdVerified(false);
      setHandoverFile(null);
    }
  }, [procedure]);

  if (!procedure) return null;

  const allReady =
    recipientName.trim().length >= 3 &&
    recipientNationalId.trim().length >= 6 &&
    arrivalProofVerified &&
    signedMinutesConfirmed &&
    recipientIdVerified &&
    Boolean(handoverFile);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allReady || !handoverFile) return;
    const base64 = await fileToBase64(handoverFile);
    await onSubmit({
      recipientName: recipientName.trim(),
      recipientNationalId: recipientNationalId.trim(),
      arrivalProofVerified: true,
      signedMinutesConfirmed: true,
      recipientIdVerified: true,
      handoverFileName: handoverFile.name,
      handoverFileBase64: base64,
    });
  };

  return (
    <Modal
      open={Boolean(procedure)}
      onClose={onClose}
      title={
        lang === "ar"
          ? `بوابة التسليم الرسمي واعتماد التوظيف — ${procedure.code}`
          : `Official Handover Gate — ${procedure.code}`
      }
      maxWidth="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
          <strong className="text-[#17243A]">
            {lang === "ar" ? "قاعدة بوابة التسليم الرسمي الصارمة:" : "Strict Official Handover Gate:"}
          </strong>{" "}
          {lang === "ar"
            ? "وصول العامل للمطار وحده لا يعني التوظيف أو زيادة «المسلّم». لا يُعتمد التوظيف (HIRED) إلا بعد التحقق من جميع الشروط الأربعة ورفع محضر التسليم الموقّع."
            : "Airport arrival alone does NOT mark a worker as Delivered/Hired. All 4 checks and the signed handover document upload are mandatory."}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-[#17243A] mb-1">
              {lang === "ar" ? "اسم المستلم الرسمي *" : "Official Recipient Name *"}
            </label>
            <input
              type="text"
              required
              minLength={3}
              value={recipientName}
              onChange={(e) => setRecipientName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#167D83] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-[#17243A] mb-1">
              {lang === "ar" ? "رقم الهوية الوطنية / الإقامة / السجل *" : "Recipient National ID / Iqama *"}
            </label>
            <input
              type="text"
              required
              minLength={6}
              dir="ltr"
              value={recipientNationalId}
              onChange={(e) => setRecipientNationalId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono focus:border-[#167D83] focus:outline-none"
            />
          </div>
        </div>

        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={arrivalProofVerified}
              onChange={(e) => setArrivalProofVerified(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#167D83]"
            />
            <span className="font-semibold text-[#17243A]">
              {lang === "ar"
                ? "1. تم التحقق من إثبات الوصول الفعلي للمطار"
                : "1. Airport arrival proof verified"}
            </span>
          </label>
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={signedMinutesConfirmed}
              onChange={(e) => setSignedMinutesConfirmed(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#167D83]"
            />
            <span className="font-semibold text-[#17243A]">
              {lang === "ar"
                ? "2. تم توقيع محضر التسليم والاستلام الرسمي"
                : "2. Signed handover minutes confirmed"}
            </span>
          </label>
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={recipientIdVerified}
              onChange={(e) => setRecipientIdVerified(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#167D83]"
            />
            <span className="font-semibold text-[#17243A]">
              {lang === "ar"
                ? "3. تم التحقق من مطابقة هوية المستلم مع صاحب الطلب أو الوكيل الشرعي"
                : "3. Recipient identity verified against client / authorized agent"}
            </span>
          </label>
        </div>

        <div>
          <label className="block text-xs font-bold text-[#17243A] mb-1">
            {lang === "ar"
              ? "4. رفع صورة/ملف محضر التسليم الموقّع (إلزامي — PDF أو صورة) *"
              : "4. Upload Signed Handover Minutes Document (Mandatory) *"}
          </label>
          <input
            type="file"
            required
            accept=".pdf,.png,.jpg,.jpeg,.webp"
            onChange={(e) => setHandoverFile(e.target.files?.[0] || null)}
            className="block w-full text-xs text-slate-600 file:me-3 file:rounded-lg file:border-0 file:bg-[#17243A] file:px-3 py-1.5 file:text-xs file:font-semibold file:text-white cursor-pointer"
          />
          {handoverFile && (
            <div className="mt-1 text-[11px] font-semibold text-emerald-700">
              {handoverFile.name} ({formatFileSize(handoverFile.size)})
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {lang === "ar" ? "إلغاء" : "Cancel"}
          </button>
          <button
            type="submit"
            disabled={busy || !allReady}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#167D83] px-4 py-2 text-xs font-bold text-white hover:bg-[#12686d] disabled:opacity-50 transition cursor-pointer"
          >
            <FileCheck className="h-3.5 w-3.5" />
            {busy
              ? lang === "ar"
                ? "جارٍ الاعتماد..."
                : "Completing..."
              : lang === "ar"
                ? "إتمام التسليم واعتماد التوظيف (HIRED)"
                : "Complete Official Handover (HIRED)"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ============================================================================
// 7. Inline Timeline Note Edit Modal (Manager/Supervisor)
// ============================================================================
interface TimelineNoteEditModalProps {
  target: { procedure: EnrichedProcedure; entryIndex: number; note: string } | null;
  busy: boolean;
  onClose: () => void;
  onSave: (procId: string, entryIndex: number, note: string) => Promise<void>;
}

export function TimelineNoteEditModal({
  target,
  busy,
  onClose,
  onSave,
}: TimelineNoteEditModalProps) {
  const { lang } = useI18n();
  const [text, setText] = useState("");

  useEffect(() => {
    if (target) setText(target.note);
  }, [target]);

  if (!target) return null;

  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title={
        lang === "ar"
          ? `تعديل ملاحظة السجل الزمني — ${target.procedure.code}`
          : `Edit Timeline Note — ${target.procedure.code}`
      }
      maxWidth="max-w-lg"
    >
      <div className="space-y-3">
        <textarea
          rows={4}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-800 focus:border-[#167D83] focus:outline-none"
        />
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            {lang === "ar" ? "إلغاء" : "Cancel"}
          </button>
          <button
            type="button"
            disabled={busy || text.trim().length < 3}
            onClick={() => onSave(target.procedure.id, target.entryIndex, text.trim())}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#167D83] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#12686d] disabled:opacity-50 cursor-pointer"
          >
            <X className="hidden" />
            <Save className="h-3.5 w-3.5" />
            {busy ? (lang === "ar" ? "جارٍ الحفظ..." : "Saving...") : lang === "ar" ? "حفظ الملاحظة" : "Save Note"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
