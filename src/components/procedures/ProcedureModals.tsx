import React, { useEffect, useState } from "react";
import { sanitizeLatinNumberInput, toLatinDigits } from "../../shared/latinDigits.ts";
import {
  AlertTriangle,
  BellRing,
  Check,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit3,
  Eye,
  FileCheck,
  Lock,
  MessageCircle,
  Paperclip,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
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
  SEQUENTIAL_STAGE_ORDER,
  STAGE_TASK_GUIDES,
  buildSafeWhatsAppHref,
  classifyProcedureAttachment,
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
  const [proofCategory, setProofCategory] = useState<string>("GOV_AUTH_PENDING");
  const [proofAutoMatched, setProofAutoMatched] = useState<boolean>(false);
  const [medicalFitConfirmed, setMedicalFitConfirmed] = useState<boolean>(false);

  const currentSeqIdx = procedure
    ? procedure.stage === "INITIATED"
      ? -1
      : procedure.stage === "MEDICAL_FAILED"
        ? 1
        : SEQUENTIAL_STAGE_ORDER.indexOf(procedure.stage)
    : -1;

  const maxAllowedSeqIdx = Math.min(SEQUENTIAL_STAGE_ORDER.length - 1, Math.max(0, currentSeqIdx + 1));
  const nextRequiredStage: ExternalProcedureStage =
    SEQUENTIAL_STAGE_ORDER[Math.min(SEQUENTIAL_STAGE_ORDER.length - 1, Math.max(0, currentSeqIdx + 1))];

  useEffect(() => {
    if (procedure) {
      const initialStage: ExternalProcedureStage =
        procedure.stage === "INITIATED" ||
        procedure.stage === "HANDED_OVER" ||
        procedure.stage === "FILE_CANCELLED"
          ? "GOV_AUTH_PENDING"
          : procedure.stage;
      setStage(initialStage);
      setNote("");
      setMusanedContractNo(procedure.musanedContractNo || "");
      setMusanedRequestNo(procedure.musanedRequestNo || "");
      setVisaNumber(procedure.visaNumber || "");
      setFlightNumber(procedure.flightNumber || "");
      setArrivalDate(procedure.arrivalDate ? procedure.arrivalDate.slice(0, 16) : "");
      setArrivalProofVerified(Boolean(procedure.arrivalProofVerified));
      setMedicalFeeSar("");
      setMedicalFitConfirmed(false);
      setCancellationReason("TRAVELED_OTHER_AGENCY");
      setProofFile(null);
      setProofCategory(initialStage);
      setProofAutoMatched(false);
    }
  }, [procedure]);

  if (!procedure) return null;

  const stageGuide = STAGE_TASK_GUIDES[stage];
  const stageIdxSelected = SEQUENTIAL_STAGE_ORDER.indexOf(stage);
  const isBlockedForwardJump = stageIdxSelected > 0 && stageIdxSelected > maxAllowedSeqIdx;
  const expectedStageDocCat = stageGuide?.expectedDocCategory || stage;
  const isProofMismatch =
    Boolean(proofFile) &&
    proofAutoMatched &&
    proofCategory !== stage &&
    proofCategory !== expectedStageDocCat &&
    !(stage === "GOV_AUTH_PENDING" && (proofCategory === "MUSANED_REPORT" || proofCategory === "MUSANED_CONTRACT"));

  const handleProofFileChange = (file: File | null) => {
    setProofFile(file);
    if (!file) {
      setProofCategory(stage);
      setProofAutoMatched(false);
      return;
    }
    const detected = classifyProcedureAttachment(file.name, file.type, stage);
    setProofCategory(detected.category);
    setProofAutoMatched(detected.matched);
  };

  const handleStageSelect = (val: string) => {
    const next = val as ExternalProcedureStage;
    const nextIdx = SEQUENTIAL_STAGE_ORDER.indexOf(next);
    if (nextIdx > maxAllowedSeqIdx) {
      // Strictly block skipping ahead in the sequence
      return;
    }
    setStage(next);
    if (!proofAutoMatched) {
      setProofCategory(STAGE_TASK_GUIDES[next]?.expectedDocCategory || next);
    }
  };

  const STAGE_LABEL_FULL_AR: Record<ExternalProcedureStage, string> = {
    INITIATED: "بدء الإجراءات",
    GOV_AUTH_PENDING: "1. مساند / التفويض",
    MEDICAL_CHECK: "2. الفحص الطبي",
    MEDICAL_FAILED: "فشل الفحص الطبي (غير لائق)",
    VISA_ISSUED: "3. إصدار التأشيرة",
    TICKET_BOOKED: "4. حجز تذكرة السفر",
    TRAVELLED: "5. المغادرة والسفر",
    ARRIVED_PENDING_HANDOVER: "6. الوصول والتسليم",
    HANDED_OVER: "تم التسليم",
    FILE_CANCELLED: "إلغاء الملف / المرشحة",
    CANCELLED: "ملغى",
  };

  const STAGE_LABEL_FULL_EN: Record<ExternalProcedureStage, string> = {
    INITIATED: "Initiated",
    GOV_AUTH_PENDING: "1. Musaned / Authorization",
    MEDICAL_CHECK: "2. Medical Check",
    MEDICAL_FAILED: "Medical Failed (Unfit)",
    VISA_ISSUED: "3. Visa Issued",
    TICKET_BOOKED: "4. Ticket Booked",
    TRAVELLED: "5. Departed / Travelled",
    ARRIVED_PENDING_HANDOVER: "6. Arrived – Pending Handover",
    HANDED_OVER: "Handed Over",
    FILE_CANCELLED: "Cancel File / Candidate",
    CANCELLED: "Cancelled",
  };

  const availableStageOptions = [
    ...SEQUENTIAL_STAGE_ORDER.filter((_, idx) => idx <= maxAllowedSeqIdx).map((st, idx) => ({
      value: st,
      label:
        (lang === "ar" ? STAGE_LABEL_FULL_AR[st] : STAGE_LABEL_FULL_EN[st]) +
        (idx === currentSeqIdx + 1
          ? lang === "ar"
            ? " ← المرحلة التالية"
            : " ← Next"
          : idx === currentSeqIdx
            ? lang === "ar"
              ? " (الحالية)"
              : " (Current)"
            : ""),
      keywords: [st.toLowerCase(), STAGE_LABEL_FULL_AR[st], STAGE_LABEL_FULL_EN[st]],
    })),
    ...(currentSeqIdx >= 1 || stage === "MEDICAL_CHECK" || stage === "MEDICAL_FAILED"
      ? [
          {
            value: "MEDICAL_FAILED" as ExternalProcedureStage,
            label: lang === "ar" ? "عدم لياقة طبية (حظر تلقائي)" : "Medical Failed (Unfit / Auto-Block)",
            keywords: ["فشل", "غير لائق", "حظر", "failed", "unfit"],
          },
        ]
      : []),
    ...(rbac.canCancel
      ? [
          {
            value: "FILE_CANCELLED" as ExternalProcedureStage,
            label: lang === "ar" ? "إلغاء الملف أو المرشحة (تحرير المقعد)" : "Cancel File / Candidate",
            keywords: ["إلغاء", "حذف", "cancel"],
          },
        ]
      : []),
  ];

  const lockedFutureStages = SEQUENTIAL_STAGE_ORDER.slice(maxAllowedSeqIdx + 1);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBlockedForwardJump) return;
    let proofFileName: string | undefined;
    let proofFileBase64: string | undefined;
    if (proofFile && settings.features.stageProofAttachmentsEnabled) {
      proofFileName = proofFile.name;
      proofFileBase64 = await fileToBase64(proofFile);
    }

    const composedNote =
      stage === "MEDICAL_CHECK" && medicalFitConfirmed && !note.includes("لائق")
        ? `${note.trim()} — لائق طبياً`
        : note.trim();

    await onSubmit({
      stage,
      note: composedNote,
      musanedContractNo: stage === "GOV_AUTH_PENDING" ? musanedContractNo.trim() || undefined : undefined,
      musanedRequestNo:
        stage === "GOV_AUTH_PENDING" && rbac.canVerifyMusaned
          ? musanedRequestNo.trim() || undefined
          : undefined,
      visaNumber: stage === "VISA_ISSUED" ? visaNumber.trim() || undefined : undefined,
      flightNumber:
        stage === "TICKET_BOOKED" || stage === "TRAVELLED"
          ? flightNumber.trim() || undefined
          : undefined,
      arrivalDate:
        stage === "TICKET_BOOKED" ||
        stage === "TRAVELLED" ||
        stage === "ARRIVED_PENDING_HANDOVER"
          ? arrivalDate.trim() || undefined
          : undefined,
      arrivalProofVerified: stage === "ARRIVED_PENDING_HANDOVER" ? arrivalProofVerified : undefined,
      medicalFeeSar:
        stage === "MEDICAL_FAILED" && !rbac.hideFinancialAmounts && Number(medicalFeeSar) > 0
          ? Number(medicalFeeSar)
          : undefined,
      cancellationReason: stage === "FILE_CANCELLED" ? cancellationReason : undefined,
      proofFileName,
      proofFileBase64,
      proofLabel: proofCategory || stage,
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
        {/* Compact context strip with saved milestones */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <strong className="text-[#17243A]">{procedure.candidateName}</strong>
            <span className="text-slate-300">·</span>
            <span>{procedure.customerName}</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-mono text-slate-600" dir="ltr">
            {procedure.musanedContractNo && stage !== "GOV_AUTH_PENDING" && (
              <span className="rounded bg-white border border-slate-200 px-1.5 py-0.5">
                MSN: {procedure.musanedContractNo}
              </span>
            )}
            {procedure.visaNumber && stage !== "VISA_ISSUED" && (
              <span className="rounded bg-white border border-slate-200 px-1.5 py-0.5">
                VSA: {procedure.visaNumber}
              </span>
            )}
            {procedure.flightNumber && stage !== "TICKET_BOOKED" && stage !== "TRAVELLED" && (
              <span className="rounded bg-white border border-slate-200 px-1.5 py-0.5">
                FLT: {procedure.flightNumber}
              </span>
            )}
          </div>
        </div>

        {/* Sequential Stage Selector */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className={stage === "FILE_CANCELLED" ? "" : "sm:col-span-2"}>
            <label className="block text-xs font-bold text-[#17243A] mb-1">
              {lang === "ar" ? "المرحلة الجديدة (بالتسلسل الإلزامي) *" : "New Stage (Sequential Order) *"}
            </label>
            <SmartCombobox
              required
              value={stage}
              onChange={handleStageSelect}
              options={availableStageOptions}
              placeholder={lang === "ar" ? "اختر المرحلة المتاحة..." : "Select available stage..."}
            />
            {lockedFutureStages.length > 0 && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                <Lock className="h-3 w-3 text-slate-400 shrink-0" />
                <span>
                  {lang === "ar"
                    ? `مراحل مقفلة حتى إتمام المرحلة الحالية/التالية: `
                    : `Locked until earlier stage completes: `}
                  {lockedFutureStages
                    .map((st) => (lang === "ar" ? STAGE_LABEL_FULL_AR[st] : STAGE_LABEL_FULL_EN[st]))
                    .join(" · ")}
                </span>
              </div>
            )}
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
        </div>

        {/* Dynamic Stage Task Guide */}
        {stageGuide && (
          <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#0F766E]">
              <ClipboardList className="h-4 w-4 shrink-0" />
              <span>{lang === "ar" ? stageGuide.titleAr : stageGuide.titleEn}</span>
            </div>
            <ul className="space-y-1 text-[11.5px] text-[#0F2933]">
              {(lang === "ar" ? stageGuide.tasksAr : stageGuide.tasksEn).map((task, i) => (
                <li key={i} className="flex items-start gap-1.5">
                  <Check className="h-3.5 w-3.5 text-[#0F766E] shrink-0 mt-0.5" />
                  <span>{task}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Dynamic Stage-Specific Inputs ONLY */}
        {stage === "GOV_AUTH_PENDING" && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-white p-3">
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
            {rbac.canVerifyMusaned && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === "ar" ? "رقم طلب مساند (اختياري)" : "Musaned Request No. (Optional)"}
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
        )}

        {stage === "MEDICAL_CHECK" && (
          <label className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs font-semibold text-emerald-950 cursor-pointer">
            <input
              type="checkbox"
              checked={medicalFitConfirmed}
              onChange={(e) => setMedicalFitConfirmed(e.target.checked)}
              className="h-4 w-4 accent-[#0F766E]"
            />
            <span>
              {lang === "ar"
                ? "تأكيد نتيجة الفحص الطبي: لائق طبياً (جاهز للانتقال لمرحلة التأشيرة)"
                : "Confirm medical result: Medically Fit (ready for Visa stage)"}
            </span>
          </label>
        )}

        {stage === "MEDICAL_FAILED" && !rbac.hideFinancialAmounts && (
          <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3">
            <label className="block text-xs font-semibold text-rose-900 mb-1">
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
              className="w-full sm:w-56 rounded-lg border border-rose-300 bg-white px-3 py-2 text-xs font-mono tabular-nums focus:border-rose-500 focus:outline-none"
            />
          </div>
        )}

        {stage === "VISA_ISSUED" && (
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <label className="block text-xs font-bold text-[#17243A] mb-1">
              {lang === "ar" ? "رقم التأشيرة" : "Visa Number"}
            </label>
            <input
              type="text"
              value={visaNumber}
              onChange={(e) => setVisaNumber(e.target.value)}
              dir="ltr"
              placeholder="VSA-..."
              className="w-full sm:w-72 rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono focus:border-[#167D83] focus:outline-none"
            />
          </div>
        )}

        {(stage === "TICKET_BOOKED" || stage === "TRAVELLED") && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-white p-3">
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
                {lang === "ar" ? "تاريخ ووقت الوصول المتوقع" : "Expected Arrival Date & Time"}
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
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === "ar" ? "تاريخ ووقت الوصول الفعلي" : "Actual Arrival Date & Time"}
              </label>
              <LatinDateTimeInput
                value={arrivalDate}
                onChange={setArrivalDate}
                isAr={lang === "ar"}
              />
            </div>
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
          </div>
        )}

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

        {/* Smart Auto-Classified Stage Proof Upload */}
        {settings.features.stageProofAttachmentsEnabled && (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3 space-y-2">
            <label className="flex items-center justify-between gap-2 text-xs font-semibold text-[#17243A]">
              <span className="inline-flex items-center gap-1.5">
                <Paperclip className="h-3.5 w-3.5 text-[#167D83]" />
                {lang === "ar"
                  ? "إرفاق مستند إثبات المرحلة (تصنيف تلقائي ذكي — حد 8MB)"
                  : "Attach Proof Document (Smart Auto-Classification — max 8MB)"}
              </span>
              {proofFile && (
                <button
                  type="button"
                  onClick={() => handleProofFileChange(null)}
                  className="text-rose-600 hover:underline text-[11px] cursor-pointer"
                >
                  {lang === "ar" ? "إزالة" : "Remove"}
                </button>
              )}
            </label>
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              onChange={(e) => handleProofFileChange(e.target.files?.[0] || null)}
              className="block w-full text-xs text-slate-600 file:me-3 file:rounded-xl file:border-0 file:bg-teal-700 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-teal-800 cursor-pointer"
            />
            {proofFile && (
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-emerald-800 font-semibold truncate max-w-[260px]">
                    {proofFile.name} ({formatFileSize(proofFile.size)})
                  </span>
                  {proofAutoMatched && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2 py-0.5 text-[10.5px] font-bold text-white">
                      <Sparkles className="h-3 w-3" />
                      {lang === "ar"
                        ? `تم التعرف التلقائي: ${ATTACHMENT_CATEGORY_LABELS[proofCategory]?.ar || proofCategory}`
                        : `Auto-detected: ${ATTACHMENT_CATEGORY_LABELS[proofCategory]?.en || proofCategory}`}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-semibold text-slate-600">
                    {lang === "ar" ? "تصنيف المرفق:" : "Document type:"}
                  </span>
                  <select
                    value={proofCategory}
                    onChange={(e) => setProofCategory(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-[#17243A]"
                  >
                    {Object.entries(ATTACHMENT_CATEGORY_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lang === "ar" ? lbl.ar : lbl.en}
                      </option>
                    ))}
                  </select>
                </div>
                {isProofMismatch && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                    <span>
                      {lang === "ar"
                        ? `تنبيه: يبدو أن الملف المرفق هو «${ATTACHMENT_CATEGORY_LABELS[proofCategory]?.ar || proofCategory}» وليس مستند هذه المرحلة — تم حفظه بتصنيفه الصحيح تلقائياً، ويمكنك تغييره من القائمة.`
                        : `Notice: This file looks like "${ATTACHMENT_CATEGORY_LABELS[proofCategory]?.en || proofCategory}" rather than the current stage proof.`}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Quick Notes + Notes Input */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="block text-xs font-bold text-[#17243A]">
              {lang === "ar" ? "ملاحظات وتفاصيل التحديث *" : "Update Notes *"}
            </label>
          </div>
          {stageGuide && (lang === "ar" ? stageGuide.quickNotesAr : stageGuide.quickNotesEn).length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {(lang === "ar" ? stageGuide.quickNotesAr : stageGuide.quickNotesEn).map((qn, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setNote(qn)}
                  className="rounded-lg border border-slate-200 bg-slate-50 hover:border-teal-400 hover:bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition cursor-pointer"
                >
                  + {qn}
                </button>
              ))}
            </div>
          )}
          <textarea
            rows={3}
            required
            minLength={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              lang === "ar"
                ? "اكتب تفاصيل ما تم إنجازه أو اختر ملاحظة جاهزة أعلاه..."
                : "Enter update details or click a quick note above..."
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
            disabled={busy || isBlockedForwardJump || note.trim().length < 3}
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
                : nextRequiredStage === stage && currentSeqIdx < SEQUENTIAL_STAGE_ORDER.length - 1
                  ? lang === "ar"
                    ? `اعتماد والانتقال إلى ${STAGE_LABEL_FULL_AR[stage]}`
                    : `Save & Advance to ${STAGE_LABEL_FULL_EN[stage]}`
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

type PingRecipient = "DELEGATE" | "CLIENT" | "CANDIDATE";

const STAGE_LABEL_CLIENT_AR: Record<ExternalProcedureStage, string> = {
  INITIATED: "بدء الإجراءات الخارجية",
  GOV_AUTH_PENDING: "التوثيق والتفويض عبر مساند",
  MEDICAL_CHECK: "الفحص الطبي",
  MEDICAL_FAILED: "إعادة/مراجعة الفحص الطبي",
  VISA_ISSUED: "إصدار التأشيرة",
  TICKET_BOOKED: "حجز تذكرة السفر",
  TRAVELLED: "المغادرة والسفر",
  ARRIVED_PENDING_HANDOVER: "الوصول والتسليم",
  HANDED_OVER: "تم التسليم",
  FILE_CANCELLED: "إلغاء الملف",
  CANCELLED: "إلغاء الإجراء",
};

const STAGE_LABEL_CLIENT_EN: Record<ExternalProcedureStage, string> = {
  INITIATED: "procedure initiation",
  GOV_AUTH_PENDING: "Musaned authorization & documentation",
  MEDICAL_CHECK: "medical examination",
  MEDICAL_FAILED: "medical examination review",
  VISA_ISSUED: "visa issuance",
  TICKET_BOOKED: "flight ticket booking",
  TRAVELLED: "departure & travel",
  ARRIVED_PENDING_HANDOVER: "arrival & handover",
  HANDED_OVER: "handover completion",
  FILE_CANCELLED: "file update",
  CANCELLED: "procedure update",
};

function buildCleanReminderMessage(
  proc: EnrichedProcedure,
  recipient: PingRecipient,
  msgLang: "ar" | "en",
  officeName: string,
  settings: ExternalProcedureSettings
): string {
  const stageAr = STAGE_LABEL_CLIENT_AR[proc.stage] || "المتابعة الحالية";
  const stageEn = STAGE_LABEL_CLIENT_EN[proc.stage] || "current stage";
  const office = officeName || "وسيط التعاون للاستقدام";
  const officeEn = "Wasit Al-Taawun Recruitment";

  if (recipient === "DELEGATE") {
    if (msgLang === "en") {
      return `Dear ${proc.representativeName || "Partner"},\nPlease share the latest status update regarding ${proc.candidateName} (${stageEn}).\nReference: ${proc.code}\nThank you — ${officeEn}`;
    }
    const tpl = getTemplateForStage(settings.templates, proc.stage);
    return renderProcedureTemplate(tpl, {
      candidateName: proc.candidateName,
      delegateName: proc.representativeName,
      procedureCode: proc.code,
      musanedNo: proc.musanedContractNo,
      visaNo: proc.visaNumber,
      flightNo: proc.flightNumber,
      customerName: proc.customerName,
      requestCode: proc.requestCode,
      officeName: office,
    });
  }

  if (recipient === "CLIENT") {
    if (msgLang === "en") {
      const details = [
        proc.musanedContractNo ? `• Musaned Contract: ${proc.musanedContractNo}` : "",
        proc.visaNumber ? `• Visa No.: ${proc.visaNumber}` : "",
        proc.flightNumber ? `• Flight No.: ${proc.flightNumber}` : "",
      ]
        .filter(Boolean)
        .join("\n");
      return `Dear ${proc.customerName},\nWe would like to update you on the progress of your request for ${proc.candidateName}.\nCurrent stage: ${stageEn}.${details ? `\n${details}` : ""}\nWe will keep you informed of every next step.\nBest regards, ${officeEn}`;
    }
    const detailsAr = [
      proc.musanedContractNo ? `• رقم عقد مساند: ${proc.musanedContractNo}` : "",
      proc.visaNumber ? `• رقم التأشيرة: ${proc.visaNumber}` : "",
      proc.flightNumber ? `• رقم الرحلة: ${proc.flightNumber}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    return `عميلنا العزيز ${proc.customerName}،\nنود إفادتكم بآخر مستجدات إجراءات طلبكم للمرشحة/المرشح (${proc.candidateName}).\nالمرحلة الحالية: ${stageAr}.${detailsAr ? `\n${detailsAr}` : ""}\nنعمل على استكمال كافة الخطوات في أسرع وقت وسنوافيكم بكل جديد أولاً بأول.\nمع خالص التحية، ${office}`;
  }

  // CANDIDATE — default English, zero internal system codes
  if (msgLang === "ar") {
    const flightLine = proc.flightNumber ? `\n• رقم الرحلة: ${proc.flightNumber}` : "";
    return `مرحباً ${proc.candidateName}،\nنود تذكيرك ومتابعة إجراءات سفرك الحالية في مرحلة: ${stageAr}.${flightLine}\nيرجى التواصل معنا أو تأكيد جاهزيتك في أقرب وقت.\nمع التحية، ${office}`;
  }
  const extraEn = [
    proc.visaNumber ? `• Visa No.: ${proc.visaNumber}` : "",
    proc.flightNumber ? `• Flight No.: ${proc.flightNumber}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  return `Hello ${proc.candidateName},\nThis is a friendly follow-up from ${officeEn} regarding your travel process.\nCurrent stage: ${stageEn}.${extraEn ? `\n${extraEn}` : ""}\nPlease confirm your readiness and send any required documents as soon as possible.\nThank you,\n${officeEn}`;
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
  const [recipient, setRecipient] = useState<PingRecipient>("DELEGATE");
  const [msgLang, setMsgLang] = useState<"ar" | "en">("ar");
  const [message, setMessage] = useState("");
  const [loggedSuccess, setLoggedSuccess] = useState(false);

  useEffect(() => {
    if (procedure) {
      setRecipient("DELEGATE");
      setMsgLang("ar");
      setMessage(buildCleanReminderMessage(procedure, "DELEGATE", "ar", officeName, settings));
      setLoggedSuccess(false);
    }
  }, [procedure, settings, officeName]);

  if (!procedure) return null;

  const switchRecipient = (nextRec: PingRecipient) => {
    const autoLang: "ar" | "en" = nextRec === "CANDIDATE" ? "en" : "ar";
    setRecipient(nextRec);
    setMsgLang(autoLang);
    setMessage(buildCleanReminderMessage(procedure, nextRec, autoLang, officeName, settings));
    setLoggedSuccess(false);
  };

  const switchMsgLang = (nextLang: "ar" | "en") => {
    setMsgLang(nextLang);
    setMessage(buildCleanReminderMessage(procedure, recipient, nextLang, officeName, settings));
  };

  const targetPhone =
    recipient === "DELEGATE"
      ? procedure.delegateWhatsappPhone || procedure.representativePhone
      : recipient === "CLIENT"
        ? procedure.customerPhoneRaw || procedure.customerPhone
        : procedure.candidateWhatsappPhoneRaw;

  const targetName =
    recipient === "DELEGATE"
      ? procedure.representativeName
      : recipient === "CLIENT"
        ? procedure.customerName
        : procedure.candidateName;

  const waHref = buildSafeWhatsAppHref(targetPhone, message);

  const handleLog = async () => {
    if (message.trim().length < 5) return;
    const prefix =
      recipient === "CLIENT"
        ? "[تذكير للعميل] "
        : recipient === "CANDIDATE"
          ? "[تذكير للمرشح] "
          : "";
    await onLogPing(procedure, `${prefix}${message.trim()}`);
    setLoggedSuccess(true);
  };

  const recipientLabel =
    recipient === "DELEGATE"
      ? lang === "ar"
        ? "المندوب"
        : "Delegate"
      : recipient === "CLIENT"
        ? lang === "ar"
          ? "العميل"
          : "Client"
        : lang === "ar"
          ? "المرشح"
          : "Candidate";

  return (
    <Modal
      open={Boolean(procedure)}
      onClose={onClose}
      title={
        lang === "ar"
          ? `تذكير ومتابعة — ${procedure.candidateName}`
          : `Follow-Up & Reminder — ${procedure.candidateName}`
      }
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        {/* Recipient Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 gap-1">
            {(
              [
                { id: "DELEGATE", ar: "المندوب", en: "Delegate" },
                { id: "CLIENT", ar: "العميل", en: "Client" },
                { id: "CANDIDATE", ar: "المرشح", en: "Candidate" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => switchRecipient(opt.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  recipient === opt.id
                    ? "bg-[#0F766E] text-white shadow-sm"
                    : "text-slate-600 hover:bg-white"
                }`}
              >
                {lang === "ar" ? opt.ar : opt.en}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => switchMsgLang("ar")}
              className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                msgLang === "ar" ? "bg-[#0F2933] text-white" : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              العربية
            </button>
            <button
              type="button"
              onClick={() => switchMsgLang("en")}
              className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                msgLang === "en" ? "bg-[#0F2933] text-white" : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              English
            </button>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-slate-500 me-1">{recipientLabel}:</span>
            <strong className="text-[#17243A]">{targetName || "-"}</strong>
            {targetPhone ? (
              <span dir="ltr" className="ms-2 font-mono text-slate-500 tabular-nums">
                {targetPhone}
              </span>
            ) : (
              <span className="ms-2 text-[11px] text-amber-700 font-semibold">
                {lang === "ar" ? "(لا يوجد رقم مسجل — يمكنك إدخاله عند الفتح)" : "(No phone on file)"}
              </span>
            )}
          </div>
          <span className="font-semibold text-[#167D83] tabular-nums">
            {lang === "ar"
              ? `متابعة المرحلة #${procedure.sla.pingCountInStage + 1}`
              : `Stage Ping #${procedure.sla.pingCountInStage + 1}`}
          </span>
        </div>

        {recipient !== "DELEGATE" && (
          <div className="rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-2 text-[11px] font-semibold text-teal-900">
            {lang === "ar"
              ? "الرسالة مُصاغة بشكل احترافي بدون أي رموز أو معرفات داخلية للنظام."
              : "This message is cleanly formatted with no internal system codes."}
          </div>
        )}

        <div>
          <label className="block text-xs font-bold text-[#17243A] mb-1">
            {lang === "ar"
              ? "نص رسالة التذكير (قابل للتعديل قبل الإرسال)"
              : "Reminder Message (Editable before sending)"}
          </label>
          <textarea
            rows={5}
            dir={msgLang === "en" ? "ltr" : "rtl"}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-800 leading-relaxed focus:border-[#167D83] focus:outline-none"
          />
        </div>

        {loggedSuccess && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            {lang === "ar"
              ? `تم توثيق تذكير ${recipientLabel} داخل سجل المتابعة بنجاح.`
              : `Reminder for ${recipientLabel} logged in timeline.`}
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
                ? "توثيق التذكير بالسجل"
                : "Log Reminder"}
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
                  name: targetName || procedure.candidateName,
                  entityType: recipient === "CLIENT" ? "client" : "candidate",
                  entityId: recipient === "CLIENT" ? procedure.customerId : procedure.candidateId,
                  prefillText: message,
                });
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-bold text-white hover:bg-[#0d645d] transition whitespace-nowrap cursor-pointer"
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
      const office = officeName || "وسيط التعاون للاستقدام";
      setApologyText(
        `عميلنا العزيز ${rescue.customerName}،\nنعتذر لكم بكل شفافية، فقد تعذر استكمال إجراءات المرشح/المرشحة (${rescue.candidateName}).\nتم حفظ أولوية طلبكم وجارٍ حالياً ترشيح بديل معتمد ومناسب لمتطلباتكم بأسرع وقت.\nمع خالص التحية، ${office}`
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
          ? `إنقاذ طلب العميل (${rescue.customerName}) — ترشيح بديل معتمد`
          : `Client Rescue (${rescue.customerName}) — Nominate Replacement`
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
  const [autoMatchedCat, setAutoMatchedCat] = useState<boolean>(false);
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [editFileName, setEditFileName] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [replaceFile, setReplaceFile] = useState<File | null>(null);

  useEffect(() => {
    if (procedure) {
      setNewFile(null);
      setNewCategory(procedure.stage === "HANDED_OVER" ? "HANDOVER_MINUTES" : procedure.stage);
      setAutoMatchedCat(false);
      setEditingDocId(null);
      setReplaceFile(null);
    }
  }, [procedure]);

  if (!procedure) return null;

  const canUpload =
    stageProofEnabled && (rbac.canManageAttachments || rbac.canUpdateStage);

  const handleFileSelectSmart = (file: File | null) => {
    setNewFile(file);
    if (!file) {
      setAutoMatchedCat(false);
      return;
    }
    const detected = classifyProcedureAttachment(file.name, file.type, newCategory);
    if (detected.matched) {
      setNewCategory(detected.category);
      setAutoMatchedCat(true);
    } else {
      setAutoMatchedCat(false);
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFile) return;
    await onUpload(procedure.id, newFile, newCategory);
    setNewFile(null);
    setAutoMatchedCat(false);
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
            <div className="text-xs font-bold text-[#17243A] flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <Upload className="h-3.5 w-3.5 text-[#167D83]" />
                {lang === "ar"
                  ? "رفع مرفق إثبات جديد (تصنيف تلقائي ذكي)"
                  : "Upload New Proof (Smart Auto-Classification)"}
              </span>
              {autoMatchedCat && newFile && (
                <span className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2 py-0.5 text-[10.5px] font-bold text-white">
                  <Sparkles className="h-3 w-3" />
                  {lang === "ar"
                    ? `تم التعرف تلقائياً: ${ATTACHMENT_CATEGORY_LABELS[newCategory]?.ar || newCategory}`
                    : `Auto-detected: ${ATTACHMENT_CATEGORY_LABELS[newCategory]?.en || newCategory}`}
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp"
                onChange={(e) => handleFileSelectSmart(e.target.files?.[0] || null)}
                className="block w-full text-xs text-slate-600 file:me-2 file:rounded-xl file:border-0 file:bg-teal-700 hover:file:bg-teal-800 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white cursor-pointer"
              />
              <select
                value={newCategory}
                onChange={(e) => {
                  setNewCategory(e.target.value);
                  setAutoMatchedCat(false);
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#17243A]"
              >
                {Object.entries(ATTACHMENT_CATEGORY_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lang === "ar" ? lbl.ar : lbl.en}
                  </option>
                ))}
              </select>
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
