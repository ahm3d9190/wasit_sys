import React, { useState } from "react";
import {
  Award,
  BookOpen,
  Briefcase,
  Building2,
  Car,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileCode2,
  FileText,
  Globe2,
  Lock,
  Pin,
  Plus,
  Printer,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Trash2,
  Upload,
  User,
  UserCheck,
  Video,
} from "lucide-react";
import type { CandidateDocumentType, ProtectedDocument } from "../../shared/types";
import {
  formatShortLatinDateTime,
  getServiceDeliveryLabel,
  isBeautyOrSalonProfession,
} from "../../shared/candidateIntakeCatalog.ts";
import { CANDIDATE_DOC_CHECKLIST } from "../../lib/documentClassifier.ts";
import { StatusText } from "../ui";
import type {
  CandidateMatchingClient,
  CandidatesRbacFlags,
  EnrichedCandidate,
} from "../../lib/candidatesSmartFilter";

interface CompactCandidateCardProps {
  candidate: EnrichedCandidate;
  documents: ProtectedDocument[];
  revealedPassport?: string;
  rbac: CandidatesRbacFlags;
  lang: "ar" | "en";
  canManage: boolean;
  canPropose: boolean;
  canRevealPassport: boolean;
  canViewMatching?: boolean;
  isHighlighted?: boolean;
  proposingKey: string | null;
  togglingVisibility: boolean;
  onEdit: (candidate: EnrichedCandidate) => void;
  onPrint: (candidate: EnrichedCandidate) => void;
  onToggleHidden: (candidate: EnrichedCandidate) => void;
  onDelete: (candidate: EnrichedCandidate) => void;
  onViewMarkdown: (candidate: EnrichedCandidate) => void;
  onShareClientSafe: (candidate: EnrichedCandidate) => void;
  onRevealPassport: (candidateId: string) => void;
  onEvaluate: (candidate: EnrichedCandidate) => void;
  onUploadDoc: (candidate: EnrichedCandidate) => void;
  onDownloadDoc: (doc: ProtectedDocument) => void;
  onDeleteDoc?: (doc: ProtectedDocument) => void;
  onPreviewFiles: (candidate: EnrichedCandidate, initialDocId?: string) => void;
  onQuickUploadDoc?: (candidate: EnrichedCandidate, docType: CandidateDocumentType, file: File) => void;
  onMultiAutoUpload?: (candidate: EnrichedCandidate, files: File[]) => void;
  onProposeClient: (candidate: EnrichedCandidate, match: CandidateMatchingClient) => void;
  onOpenFinanceAccount?: (candidate: EnrichedCandidate) => void;
  open?: boolean;
  pinned?: boolean;
  onToggleExpand?: () => void;
  onTogglePin?: () => void;
}

export function CompactCandidateCard({
  candidate,
  documents = [],
  revealedPassport,
  rbac,
  lang,
  canManage,
  canPropose,
  canRevealPassport,
  canViewMatching = true,
  isHighlighted = false,
  proposingKey,
  togglingVisibility,
  onEdit,
  onPrint,
  onToggleHidden,
  onDelete,
  onViewMarkdown,
  onShareClientSafe,
  onRevealPassport,
  onEvaluate,
  onUploadDoc,
  onDownloadDoc,
  onDeleteDoc,
  onPreviewFiles,
  onQuickUploadDoc,
  onMultiAutoUpload,
  onProposeClient,
  onOpenFinanceAccount,
  open: controlledOpen,
  pinned: controlledPinned,
  onToggleExpand,
  onTogglePin,
}: CompactCandidateCardProps) {
  const t = (ar: string, en: string) => (lang === "ar" ? ar : en);
  const [localOpen, setLocalOpen] = useState(false);
  const [localPinned, setLocalPinned] = useState(false);

  const open = controlledOpen !== undefined ? controlledOpen : localOpen;
  const pinned = controlledPinned !== undefined ? controlledPinned : localPinned;
  const isExpanded = open || pinned || isHighlighted;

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
  const isHidden = Boolean(candidate.isHidden);
  const canDeleteThis = canManage && candidate.status !== "RESERVED";
  const matchingClients = candidate.matchingClients || [];
  const salaryHidden = rbac.hideFinancialAmounts || Boolean(candidate.salaryMasked);
  const sourceHidden = rbac.hideSponsorDetails || Boolean(candidate.sourceMasked);

  const medicalLabel =
    candidate.medicalStatus === "FIT"
      ? t("لائق طبياً", "Medically Fit")
      : candidate.medicalStatus === "UNFIT"
        ? t("غير لائق", "Unfit")
        : candidate.medicalStatus === "PENDING"
          ? t("قيد الانتظار", "Pending")
          : t("غير محدد", "Not specified");

  const medicalTone =
    candidate.medicalStatus === "FIT"
      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
      : candidate.medicalStatus === "UNFIT"
        ? "bg-rose-50 text-rose-700 border-rose-200"
        : candidate.medicalStatus === "PENDING"
          ? "bg-amber-50 text-amber-700 border-amber-200"
          : "bg-slate-50 text-slate-600 border-slate-200";

  const stopProp = (e: React.MouseEvent) => e.stopPropagation();

  return (
    <div
      data-highlight-target={isHighlighted ? "true" : undefined}
      className={`group rounded-2xl border transition-all duration-200 overflow-hidden ${
        isHidden
          ? "bg-slate-50/80 border-slate-300/90 opacity-90"
          : isExpanded
            ? "bg-white border-[#167D83]/60 shadow-lg ring-1 ring-[#167D83]/15"
            : "bg-white border-slate-200 hover:border-[#167D83]/45 shadow-xs hover:shadow-md"
      }`}
    >
      {/* Compact Header Row (Click to Open/Close, Double-Click to Pin) */}
      <div
        role="button"
        tabIndex={0}
        onClick={handleToggleOpen}
        onDoubleClick={handleTogglePin}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            handleToggleOpen();
          }
        }}
        className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 cursor-pointer select-none"
      >
        {/* Left/Right Identity Cluster */}
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center font-extrabold text-sm shrink-0 border ${
              isHidden
                ? "bg-slate-200 text-slate-600 border-slate-300"
                : "bg-[#17243A] text-[#D69A36] border-[#17243A]"
            }`}
          >
            {candidate.fullName.trim().slice(0, 1).toUpperCase() || "C"}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-extrabold text-sm text-[#17243A] truncate max-w-[260px]">
                {candidate.fullName}
              </h3>
              <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200" dir="ltr">
                {candidate.code}
              </span>
              <StatusText status={candidate.status} />
              {isHidden && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-200 text-slate-700 text-[10px] font-bold border border-slate-300">
                  <EyeOff className="w-3 h-3" />
                  <span>{t("مخفي", "Hidden")}</span>
                </span>
              )}
              {canViewMatching && matchingClients.length > 0 && !isHidden && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 text-[#167D83] text-[10px] font-bold border border-teal-200">
                  <Sparkles className="w-3 h-3" />
                  <span>
                    {matchingClients.length} {t("عميل متطابق", "Matching")}
                  </span>
                </span>
              )}
              {!salaryHidden && ((candidate as { candidateDebtSar?: number }).candidateDebtSar || 0) > 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenFinanceAccount?.(candidate);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 hover:bg-rose-100 text-[10px] font-black border border-rose-200 transition-colors cursor-pointer"
                  title={t("فتح حساب المرشح في المالية", "Open candidate ledger in Finance")}
                >
                  <span>
                    {t("ذمة مالية:", "Debt:")}{" "}
                    {((candidate as { candidateDebtSar?: number }).candidateDebtSar || 0).toLocaleString("en-US")}{" "}
                    {t("ر.س", "SAR")}
                  </span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1 font-semibold text-[#167D83]">
                <Briefcase className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate max-w-[200px]">{candidate.profession}</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <Globe2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>{candidate.nationality}</span>
              </span>
              <span className="text-[11px] text-slate-500">
                {candidate.age} {t("سنة", "yrs")} · {candidate.religion}
              </span>
              {candidate.gccExperience && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-md">
                  <Award className="w-3 h-3" />
                  {t("خبرة خليجية", "GCC")}
                </span>
              )}
              {isBeautyOrSalonProfession(candidate.profession, candidate.secondaryProfession) &&
                candidate.serviceDeliveryType && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-teal-800 bg-teal-50 border border-teal-200 px-1.5 py-0.5 rounded-md">
                    {getServiceDeliveryLabel(candidate.serviceDeliveryType, lang)}
                  </span>
                )}
              {documents.some((d) => d.docType === "PORTFOLIO") && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded-md tabular-nums">
                  <Sparkles className="w-3 h-3" />
                  {t(
                    `أعمال سابقة (${documents.filter((d) => d.docType === "PORTFOLIO").length})`,
                    `Portfolio (${documents.filter((d) => d.docType === "PORTFOLIO").length})`
                  )}
                </span>
              )}
              {candidate.createdAt && (
                <span className="text-[10.5px] font-mono text-slate-400 tabular-nums" dir="ltr" title={t("تاريخ الإضافة", "Added Date")}>
                  {t("أضيف:", "Added:")} {formatShortLatinDateTime(candidate.createdAt, true)}
                </span>
              )}
              {candidate.hasVideo && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded-md">
                  <Video className="w-3 h-3" />
                  {t("فيديو", "Video")}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Compact Quick Actions Cluster */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0" onClick={stopProp} onDoubleClick={stopProp}>
          <button
            type="button"
            onClick={() => onPreviewFiles(candidate)}
            title={t("معاينة الملفات والوثائق", "Preview Files & Documents")}
            className="inline-flex items-center justify-center gap-1 min-h-[40px] sm:min-h-0 px-2.5 py-1.5 rounded-lg border border-[#167D83]/30 bg-[#167D83]/10 hover:bg-[#167D83]/20 text-[#167D83] text-xs font-extrabold transition-colors cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t("معاينة الملفات", "Preview Files")}</span>
          </button>

          <button
            type="button"
            onClick={() => onViewMarkdown(candidate)}
            title={t("معاينة السيرة المفرّغة (Markdown)", "Preview Parsed CV (Markdown)")}
            className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-teal-50 hover:border-teal-300 text-slate-600 hover:text-[#167D83] transition-colors cursor-pointer"
          >
            <FileCode2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onShareClientSafe(candidate)}
            title={t("بطاقة عرض آمنة للعميل (واتساب / نسخ)", "Client-Safe Share Card")}
            className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 p-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-700 transition-colors cursor-pointer"
          >
            <Share2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onPrint(candidate)}
            title={t("طباعة ملف المرشح (داخلي / آمن للعميل)", "Print Candidate Profile")}
            className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-amber-50 hover:border-amber-300 text-slate-600 hover:text-amber-700 transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4" />
          </button>

          {canManage && (
            <button
              type="button"
              onClick={() => onEdit(candidate)}
              title={t("تعديل بيانات المرشح", "Edit Candidate")}
              className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 hover:text-[#17243A] transition-colors cursor-pointer"
            >
              <Edit3 className="w-4 h-4" />
            </button>
          )}

          {canManage && (
            <button
              type="button"
              disabled={togglingVisibility}
              onClick={() => onToggleHidden(candidate)}
              title={isHidden ? t("إظهار في قوائم المطابقة", "Unhide Candidate") : t("إخفاء مؤقت بدون حذف", "Hide Candidate")}
              className={`inline-flex items-center justify-center min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 p-1.5 rounded-lg border transition-colors cursor-pointer ${
                isHidden
                  ? "border-teal-300 bg-teal-50 text-[#167D83] hover:bg-teal-100"
                  : "border-slate-200 bg-white hover:bg-slate-100 text-slate-500 hover:text-slate-800"
              }`}
            >
              {isHidden ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            </button>
          )}

          {canDeleteThis && (
            <button
              type="button"
              onClick={() => onDelete(candidate)}
              title={t("نقل إلى سلة المهملات", "Delete to Recycle Bin")}
              aria-label={t("حذف المرشح", "Delete Candidate")}
              className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 p-1.5 rounded-lg border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-rose-600 transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (pinned) {
                handleTogglePin();
              } else {
                handleToggleOpen();
              }
            }}
            title={
              pinned
                ? t("إلغاء تثبيت البطاقة", "Unpin card")
                : t("عرض/إخفاء التفاصيل — انقر مرتين للتثبيت", "Show/hide details — double-click to pin")
            }
            aria-label={pinned ? t("إلغاء تثبيت البطاقة", "Unpin card") : t("عرض/إخفاء التفاصيل", "Show/hide details")}
            className={`w-10 h-10 sm:w-8 sm:h-8 rounded-lg inline-flex items-center justify-center border transition-colors cursor-pointer shrink-0 ${
              pinned
                ? "bg-teal-700 text-white border-teal-700 hover:bg-teal-800"
                : "border-slate-200 bg-slate-50 text-slate-600 hover:border-teal-600/40 hover:text-teal-700 hover:bg-teal-50/60"
            }`}
          >
            {pinned ? (
              <Pin className="w-3.5 h-3.5" />
            ) : isExpanded ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>

      {/* Smooth Expanded Operational Details Panel (Hover or Click/Pin) */}
      <div
        className={`transition-all duration-200 ease-out overflow-hidden ${
          isExpanded ? "max-h-[1400px] opacity-100 border-t border-slate-100" : "max-h-0 opacity-0 pointer-events-none"
        }`}
      >
        <div className="p-4 bg-slate-50/60 space-y-4">
          {/* Row 1: Operational Profile Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2">
              <div className="text-[10px] font-semibold text-slate-400">{t("العمر وتاريخ الميلاد", "Age & DOB")}</div>
              <div className="text-xs font-bold text-[#17243A] mt-0.5">
                {candidate.age} {t("سنة", "yrs")}
                <span className="block font-mono text-[10px] text-slate-400" dir="ltr">
                  {candidate.dateOfBirth}
                </span>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2">
              <div className="text-[10px] font-semibold text-slate-400">{t("الخبرة العملية", "Experience")}</div>
              <div className="text-xs font-bold text-[#17243A] mt-0.5">
                {candidate.experienceYears} {t("سنوات", "yrs")}
                <span className="block text-[10px] font-semibold text-[#167D83]">
                  {candidate.gccExperience ? t("خبرة خليجية ✓", "GCC Exp ✓") : t("بدون خبرة خليجية", "No GCC")}
                </span>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2">
              <div className="text-[10px] font-semibold text-slate-400">{t("الراتب المتوقع", "Expected Salary")}</div>
              <div className="text-xs font-bold text-[#17243A] mt-0.5 font-mono" dir="ltr">
                {salaryHidden ? (
                  <span className="text-slate-400 font-sans font-semibold">{t("محجوب", "Masked")}</span>
                ) : (
                  `${candidate.expectedSalarySar.toLocaleString("en-US")} ${t("ر.س", "SAR")}`
                )}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2">
              <div className="text-[10px] font-semibold text-slate-400">{t("الطول / الوزن", "Height / Weight")}</div>
              <div className="text-xs font-bold text-[#17243A] mt-0.5 font-mono" dir="ltr">
                {candidate.heightCm ? `${candidate.heightCm} cm` : "—"} /{" "}
                {candidate.weightKg ? `${candidate.weightKg} kg` : "—"}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2">
              <div className="text-[10px] font-semibold text-slate-400">{t("الفحص الطبي والتقييم", "Medical & Score")}</div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${medicalTone}`}>
                  {medicalLabel}
                </span>
                {candidate.internalInterviewScore !== null && (
                  <span className="font-mono text-[11px] font-extrabold text-[#167D83]" dir="ltr">
                    {candidate.internalInterviewScore}/100
                  </span>
                )}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2">
              <div className="text-[10px] font-semibold text-slate-400">{t("رقم الجواز (محمي)", "Passport (Protected)")}</div>
              <div className="mt-0.5 flex items-center justify-between gap-1">
                <span className="font-mono text-xs font-bold text-[#17243A] whitespace-nowrap tabular-nums" dir="ltr">
                  {revealedPassport || candidate.passportMasked}
                </span>
                {canRevealPassport && !revealedPassport && (
                  <button
                    type="button"
                    onClick={() => onRevealPassport(candidate.id)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-[10px] font-bold shrink-0"
                    title={t("كشف مُدقّق ومسجل في سجل الأمان", "Audited Passport Reveal")}
                  >
                    <Lock className="w-2.5 h-2.5" />
                    <span>{t("كشف مُدقّق", "Reveal")}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Row 2: Skills, Source & Vault Documents */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            {/* Skills & Meta */}
            <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200/80 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[#17243A]">{t("المهارات ومصدر السيرة", "Skills & CV Source")}</span>
                <span className="text-[11px] text-slate-500 truncate max-w-[190px]">
                  {sourceHidden ? t("المصدر محجوب وفق الصلاحية", "Source Masked") : candidate.cvSource}
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(candidate.skills || []).length > 0 ? (
                  (candidate.skills || []).map((sk, idx) => (
                    <span
                      key={idx}
                      className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-medium"
                    >
                      {sk}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-slate-400">—</span>
                )}
              </div>

              {candidate.internalInterviewNotes && (
                <div className="text-[11px] text-slate-600 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-200/70">
                  <span className="font-bold text-[#17243A]">{t("ملاحظات التقييم:", "Notes:")} </span>
                  {candidate.internalInterviewNotes}
                </div>
              )}

              {(() => {
                const infoItems: Array<{ label: string; value: string; ltr?: boolean }> = [];
                if (!sourceHidden) {
                  if (candidate.phone) infoItems.push({ label: t("الجوال", "Phone"), value: candidate.phone, ltr: true });
                  if (candidate.whatsapp && candidate.whatsapp !== candidate.phone) {
                    infoItems.push({ label: t("واتساب", "WhatsApp"), value: candidate.whatsapp, ltr: true });
                  }
                  if (candidate.email) infoItems.push({ label: t("البريد", "Email"), value: candidate.email, ltr: true });
                  if (candidate.emergencyContactPhone) {
                    infoItems.push({
                      label: t("طوارئ", "Emergency"),
                      value: [candidate.emergencyContactName, candidate.emergencyContactRelation, candidate.emergencyContactPhone]
                        .filter(Boolean)
                        .join(" • "),
                    });
                  }
                }
                if (candidate.maritalStatus) {
                  infoItems.push({
                    label: t("الحالة", "Marital"),
                    value:
                      candidate.childrenCount !== null && candidate.childrenCount !== undefined && candidate.childrenCount > 0
                        ? `${candidate.maritalStatus} (${candidate.childrenCount})`
                        : candidate.maritalStatus,
                  });
                }
                if (candidate.passportExpiryDate) {
                  infoItems.push({
                    label: t("انتهاء الجواز", "Passport Exp."),
                    value: candidate.passportExpiryDate,
                    ltr: true,
                  });
                }
                if (candidate.educationLevel) {
                  infoItems.push({ label: t("التعليم", "Education"), value: candidate.educationLevel });
                }
                if (candidate.arabicLevel || candidate.englishLevel || candidate.otherLanguages) {
                  infoItems.push({
                    label: t("اللغات", "Languages"),
                    value: [
                      candidate.arabicLevel ? `${t("عربي", "AR")}: ${candidate.arabicLevel}` : "",
                      candidate.englishLevel ? `${t("إنجليزي", "EN")}: ${candidate.englishLevel}` : "",
                      candidate.otherLanguages || "",
                    ]
                      .filter(Boolean)
                      .join(" • "),
                  });
                }
                if (candidate.previousCountries) {
                  infoItems.push({ label: t("دول العمل", "Prev. Countries"), value: candidate.previousCountries });
                }
                if (candidate.availabilityToTravel) {
                  infoItems.push({ label: t("السفر", "Availability"), value: candidate.availabilityToTravel });
                }
                if (candidate.currentCountry || candidate.currentCity) {
                  infoItems.push({
                    label: t("السكن", "Location"),
                    value: [candidate.currentCountry, candidate.currentCity].filter(Boolean).join(" — "),
                  });
                }
                if (infoItems.length === 0 && !candidate.applicantNotes) return null;
                return (
                  <div className="rounded-lg border border-teal-100 bg-teal-50/35 px-2.5 py-2 space-y-1.5 text-[11px]">
                    <div className="font-bold text-[#0F2933]">{t("بيانات التواصل والتقديم الذاتي", "Contact & Self-Intake Details")}</div>
                    {infoItems.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1">
                        {infoItems.map((it, i) => (
                          <div key={i} className="truncate text-slate-700">
                            <span className="font-semibold text-slate-500">{it.label}:</span>{" "}
                            <span dir={it.ltr ? "ltr" : undefined} className={it.ltr ? "font-mono text-[#0F2933]" : "text-[#0F2933]"}>
                              {it.value}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {candidate.applicantNotes && (
                      <div className="text-slate-600 pt-1 border-t border-teal-100/70">
                        <span className="font-semibold text-slate-500">{t("ملاحظات المرشح:", "Applicant Notes:")}</span>{" "}
                        {candidate.applicantNotes}
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {canManage && candidate.status !== "RESERVED" && candidate.status !== "HIRED" && (
                  <button
                    type="button"
                    onClick={() => onEvaluate(candidate)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white text-[11px] font-semibold shadow-sm transition-all duration-150 active:scale-[0.98]"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>{t("تقييم مقابلة داخلية", "Internal Eval")}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onViewMarkdown(candidate)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-teal-200 bg-teal-50/70 hover:bg-teal-100 text-[#167D83] text-[11px] font-semibold"
                >
                  <FileCode2 className="w-3.5 h-3.5" />
                  <span>{t("السيرة المفرّغة Markdown", "CV Markdown")}</span>
                </button>
              </div>
            </div>

            {/* Vault Documents */}
            <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200/80 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#17243A] flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-[#167D83]" />
                  <span>
                    {t("مستندات الخزنة المحمية", "Protected Vault Documents")} ({documents.length})
                  </span>
                </span>
                {canManage && onMultiAutoUpload && (
                  <label className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-[#167D83]/30 bg-[#167D83]/10 hover:bg-[#167D83]/20 text-[#167D83] text-[10px] font-bold cursor-pointer">
                    <Upload className="w-3 h-3" />
                    <span>{t("رفع متعدد ذكي", "Smart Multi-Upload")}</span>
                    <input
                      type="file"
                      multiple
                      accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp,.mp4,.webm,.mov,.xlsx,.xls,.csv"
                      className="hidden"
                      onChange={(e) => {
                        const list = Array.from(e.target.files || []);
                        if (list.length > 0) onMultiAutoUpload(candidate, list);
                        e.target.value = "";
                      }}
                    />
                  </label>
                )}
                {candidate.cvFileName && (
                  <span className="text-[10px] font-mono text-slate-400 truncate max-w-[180px]" dir="ltr">
                    {candidate.cvFileName}
                  </span>
                )}
              </div>

              {/* Modern Document Readiness Progress Bar & Interactive Pills */}
              {(() => {
                const iconForDocType = (docType: CandidateDocumentType) => {
                  switch (docType) {
                    case "CV":
                      return <FileText className="w-3 h-3 shrink-0" />;
                    case "PASSPORT":
                      return <BookOpen className="w-3 h-3 shrink-0" />;
                    case "PHOTO":
                      return <User className="w-3 h-3 shrink-0" />;
                    case "MEDICAL":
                      return <Stethoscope className="w-3 h-3 shrink-0" />;
                    case "EXPERIENCE_CERT":
                      return <Award className="w-3 h-3 shrink-0" />;
                    case "DRIVING_LICENSE":
                      return <Car className="w-3 h-3 shrink-0" />;
                    case "POLICE_CLEARANCE":
                      return <ShieldCheck className="w-3 h-3 shrink-0" />;
                    case "VIDEO":
                      return <Video className="w-3 h-3 shrink-0" />;
                    case "PORTFOLIO":
                      return <Sparkles className="w-3 h-3 shrink-0" />;
                    default:
                      return <FileText className="w-3 h-3 shrink-0" />;
                  }
                };
                const readyCount = CANDIDATE_DOC_CHECKLIST.filter((item) =>
                  documents.some((d) => d.docType === item.docType)
                ).length;
                const totalCount = CANDIDATE_DOC_CHECKLIST.length;
                const pct = Math.round((readyCount / totalCount) * 100);
                return (
                  <div className="space-y-2 pb-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-[#17243A]">
                        {t("جاهزية الملف", "File Readiness")}:{" "}
                        <span className="font-mono text-[#167D83]" dir="ltr">
                          {readyCount}/{totalCount} · {pct}%
                        </span>
                      </span>
                      <div className="flex-1 max-w-[180px] h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-l from-teal-500 to-emerald-500 transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {CANDIDATE_DOC_CHECKLIST.map((item) => {
                        const matchedDoc = documents.find((d) => d.docType === item.docType);
                        if (matchedDoc) {
                          return (
                            <button
                              key={item.docType}
                              type="button"
                              onClick={() => onPreviewFiles(candidate, matchedDoc.id)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 border border-emerald-500/30 hover:bg-emerald-500/20 text-[10px] font-bold transition-colors cursor-pointer"
                              title={t(`اضغط لمعاينة ${item.labelAr}`, `Click to preview ${item.labelEn}`)}
                            >
                              {iconForDocType(item.docType)}
                              <span>{lang === "ar" ? item.labelAr : item.labelEn}</span>
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                            </button>
                          );
                        }
                        if (canManage && onQuickUploadDoc) {
                          return (
                            <label
                              key={item.docType}
                              className="group inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-dashed border-slate-300 text-slate-400 hover:border-teal-500 hover:text-teal-600 text-[10px] font-semibold transition-colors cursor-pointer"
                              title={t(`اضغط لرفع ${item.labelAr}`, `Click to upload ${item.labelEn}`)}
                            >
                              {iconForDocType(item.docType)}
                              <span>{lang === "ar" ? item.labelAr : item.labelEn}</span>
                              <Plus className="w-2.5 h-2.5 opacity-0 group-hover:opacity-100 transition-opacity" />
                              <input
                                type="file"
                                accept={
                                  item.docType === "VIDEO"
                                    ? "video/mp4,video/webm,video/quicktime,video/*"
                                    : item.docType === "PORTFOLIO"
                                      ? "image/*,video/*,.mp4,.mov,.webm,.jpg,.jpeg,.png,.webp"
                                      : ".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.csv"
                                }
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) onQuickUploadDoc(candidate, item.docType, f);
                                  e.target.value = "";
                                }}
                              />
                            </label>
                          );
                        }
                        return (
                          <span
                            key={item.docType}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-dashed border-slate-300 text-slate-400 text-[10px] font-semibold"
                          >
                            {iconForDocType(item.docType)}
                            <span>{lang === "ar" ? item.labelAr : item.labelEn}</span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {documents.length === 0 ? (
                <div className="text-xs text-slate-400 py-3 text-center bg-slate-50 rounded-lg border border-dashed border-slate-200">
                  {t("لا توجد مستندات مرفوعة في الخزنة لهذا المرشح بعد.", "No vault documents uploaded yet.")}
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {documents.map((doc) => (
                    <div
                      key={doc.id}
                      className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50/80 hover:border-[#167D83]/40 text-xs max-w-full transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => onPreviewFiles(candidate, doc.id)}
                        className="flex items-center gap-2 min-w-0 text-start"
                        title={t("معاينة المستند", "Preview Document")}
                      >
                        <span className="px-1.5 py-0.5 rounded bg-[#17243A] text-white text-[10px] font-bold shrink-0">
                          {doc.docType}
                        </span>
                        <span className="truncate max-w-[160px] font-medium text-slate-700 hover:text-[#167D83]" title={doc.fileName}>
                          {doc.fileName}
                        </span>
                      </button>
                      {doc.verificationStatus === "pending_ai_verification" && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-bold shrink-0">
                          {t("⏳ بانتظار الفحص عند عودة الإنترنت", "⏳ Pending AI check")}
                        </span>
                      )}
                      {doc.verificationStatus === "rejected" && (
                        <span
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-bold shrink-0"
                          title={doc.verificationReasonAr || ""}
                        >
                          {t("❌ مرفوض", "❌ Rejected")}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => onPreviewFiles(candidate, doc.id)}
                        className="text-slate-500 hover:text-[#167D83] p-0.5"
                        title={t("معاينة فورية", "Quick Preview")}
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDownloadDoc(doc)}
                        className="text-[#167D83] hover:text-[#0f5b5f] p-0.5"
                        title={t("تحميل آمن", "Secure Download")}
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      {canManage && onDeleteDoc && (
                        <button
                          type="button"
                          onClick={() => onDeleteDoc(doc)}
                          className="text-rose-500 hover:text-rose-700 p-0.5"
                          title={t("حذف المستند", "Delete Document")}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {doc.driveWebViewLink && (
                        <a
                          href={doc.driveWebViewLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-emerald-600 hover:text-emerald-700 p-0.5"
                          title={t("فتح النسخة المؤرشفة في Google Drive", "Open in Google Drive")}
                        >
                          <Cloud className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Row 3: Smart Matching Client Suggestions Panel */}
          {canViewMatching && (
          <div className="bg-white rounded-xl border border-teal-200/80 overflow-hidden">
            <div className="px-3.5 py-2.5 bg-gradient-to-l from-[#17243A] to-[#167D83] text-white flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-extrabold">
                <Sparkles className="w-4 h-4 text-[#D69A36]" />
                <span>{t("اقتراحات العملاء المتطابقين", "Suggested Matching Clients")}</span>
              </div>
              <span className="text-[11px] text-white/85">
                {isHidden
                  ? t("المرشح مخفي — أظهره لتفعيل اقتراحات المطابقة", "Hidden — unhide to enable matching")
                  : matchingClients.length > 0
                    ? t(
                        `${matchingClients.length} طلب عميل مفتوح متطابق مع مواصفات المرشح`,
                        `${matchingClients.length} matching active client requests`
                      )
                    : t("لا توجد طلبات عملاء مفتوحة متطابقة حالياً", "No matching open client requests right now")}
              </span>
            </div>

            {!isHidden && matchingClients.length > 0 && (
              <div className="divide-y divide-slate-100">
                {matchingClients.map((m) => {
                  const key = `${candidate.id}:${m.requestId}:${m.lineItemId}`;
                  const isBusy = proposingKey === key;
                  const canProposeThis =
                    canPropose &&
                    candidate.status === "AVAILABLE_FOR_MATCHING" &&
                    !candidate.hasOperationalBlock &&
                    !m.alreadyProposed;

                  return (
                    <div
                      key={key}
                      className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 hover:bg-teal-50/30 transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[#17243A]">
                            <Building2 className="w-3.5 h-3.5 text-[#167D83]" />
                            <span>{m.customerName}</span>
                          </span>
                          <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200" dir="ltr">
                            {m.requestCode}
                          </span>
                          <span
                            className={`font-mono text-[10px] font-extrabold px-2 py-0.5 rounded border ${
                              m.matchScore >= 85
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                : m.matchScore >= 70
                                  ? "bg-teal-50 text-[#167D83] border-teal-200"
                                  : "bg-amber-50 text-amber-800 border-amber-200"
                            }`}
                            dir="ltr"
                          >
                            {m.matchScore}% {t("تطابق", "Match")}
                          </span>
                          <span className="text-[10px] font-semibold text-slate-500">
                            {t("الشاغر المتبقي:", "Open Slots:")} <strong className="font-mono">{m.ruq}</strong>
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {(lang === "ar" ? m.matchReasonsAr : m.matchReasonsEn).slice(0, 3).map((reason, rIdx) => (
                            <span
                              key={rIdx}
                              className="text-[10px] px-2 py-0.5 rounded bg-slate-50 border border-slate-200 text-slate-600"
                            >
                              {reason}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="shrink-0">
                        {m.alreadyProposed ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{t("تم الترشيح مسبقاً", "Already Proposed")}</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={!canProposeThis || isBusy}
                            onClick={() => onProposeClient(candidate, m)}
                            title={
                              !canProposeThis
                                ? t(
                                    "يجب أن تكون حالة المرشح (متاح للمطابقة) وتملك صلاحية الترشيح",
                                    "Candidate must be Available for Matching and you need manage permission"
                                  )
                                : t("ترشيح فوري للعميل على هذا الطلب", "Propose candidate for this client request")
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#167D83] hover:bg-[#116469] disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-bold transition-colors"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>
                              {isBusy
                                ? t("جارٍ الترشيح...", "Proposing...")
                                : t("ترشيح للعميل", "Propose to Client")}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          )}
        </div>
      </div>
    </div>
  );
}
