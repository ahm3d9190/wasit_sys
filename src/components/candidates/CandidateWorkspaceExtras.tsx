import React, { useEffect, useRef, useState } from "react";
import * as XLSX from "xlsx";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import QRCode from "qrcode";
import { EntityActivityLogPanel } from "../logs/EntityActivityLogPanel.tsx";
import { LatinDateInput } from "../ui/LatinDateTimeInput.tsx";
import {
  AlertTriangle,
  Award,
  BookOpen,
  Car,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FileUp,
  Loader2,
  Maximize2,
  Plus,
  QrCode,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Trash2,
  User,
  Video,
  X,
  XCircle,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { apiRequest, ApiError, fetchProtectedFileBlob, fileToBase64 } from "../../lib/api.ts";
import {
  CANDIDATE_DOC_CHECKLIST,
  classifyCandidateDocument,
  getCandidateDocLabelAr,
} from "../../lib/documentClassifier.ts";
import { renderQrSvg } from "../../lib/qrCode.ts";
import type { EnrichedCandidate } from "../../lib/candidatesSmartFilter.ts";
import type {
  CandidateDocumentType,
  CandidateIntakeToken,
  ProtectedDocument,
} from "../../shared/types.ts";
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEAL, INPUT_CLS, Modal } from "../ui.tsx";

export function QrCodeDataImg({
  value,
  size = 240,
  className = "w-52 h-52 mx-auto block",
}: {
  value: string;
  size?: number;
  className?: string;
}) {
  const [src, setSrc] = useState<string>("");
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, { width: size, margin: 2, errorCorrectionLevel: "M" })
      .then((url) => {
        if (active) setSrc(url);
      })
      .catch(() => {
        if (active) setSrc("");
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!src) return <div className={className} />;
  return <img src={src} alt="QR Code" className={className} />;
}

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

function renderDocTypeIcon(docType: CandidateDocumentType, className = "w-3.5 h-3.5 shrink-0") {
  switch (docType) {
    case "CV":
      return <FileText className={className} />;
    case "PASSPORT":
      return <BookOpen className={className} />;
    case "PHOTO":
      return <User className={className} />;
    case "MEDICAL":
      return <Stethoscope className={className} />;
    case "EXPERIENCE_CERT":
      return <Award className={className} />;
    case "DRIVING_LICENSE":
      return <Car className={className} />;
    case "POLICE_CLEARANCE":
      return <ShieldCheck className={className} />;
    case "VIDEO":
      return <Video className={className} />;
    case "PORTFOLIO":
      return <Sparkles className={className} />;
    default:
      return <FileText className={className} />;
  }
}

export function CandidateQrIntakeModal({
  open,
  onClose,
  intakeTokens,
  onTokenCreated,
  onToast,
  publicOrigin,
  t,
}: {
  open: boolean;
  onClose: () => void;
  intakeTokens: CandidateIntakeToken[];
  onTokenCreated: () => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
  publicOrigin?: string;
  t: (ar: string, en: string) => string;
}) {
  const [labelAr, setLabelAr] = useState("رابط استقبال مرشحين عام");
  const [delegateName, setDelegateName] = useState("");
  const [creating, setCreating] = useState(false);
  const [selectedToken, setSelectedToken] = useState<string>("general");

  const origin = publicOrigin || (typeof window !== "undefined" ? window.location.origin : "");
  const activeUrl = `${origin}/apply/${encodeURIComponent(selectedToken)}`;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await apiRequest<{ intakeToken: CandidateIntakeToken }>("/candidates/intake-tokens", {
        method: "POST",
        body: { labelAr, delegateName: delegateName.trim() || null },
      });
      setSelectedToken(res.intakeToken.token);
      setDelegateName("");
      onTokenCreated();
      onToast("success", t("تم إنشاء رابط QR للاستقبال العام بنجاح.", "Public QR intake link created."));
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر إنشاء الرابط", "Failed to create link"));
    } finally {
      setCreating(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("توليد QR استقبال المرشحين", "Generate Candidate Intake QR")}
      maxWidth="max-w-lg"
    >
      <div className="space-y-4">
        <div className="flex flex-col items-center gap-2 p-4 rounded-2xl bg-slate-50 border border-slate-200">
          <div className="flex items-center justify-center p-3 rounded-xl bg-white border border-slate-200">
            <QrCodeDataImg value={activeUrl} size={220} className="w-40 h-40 block" />
          </div>
          <div className="text-[11px] font-mono text-slate-600 break-all text-center" dir="ltr">
            {activeUrl}
          </div>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(activeUrl);
              onToast("success", t("تم نسخ رابط الاستقبال.", "Intake link copied."));
            }}
            className={BTN_SECONDARY}
          >
            <Copy className="w-3.5 h-3.5" />
            <span>{t("نسخ رابط الاستقبال", "Copy Intake Link")}</span>
          </button>
        </div>

        <form onSubmit={(e) => void handleCreate(e)} className="space-y-2.5 border-t border-slate-100 pt-3">
          <div className="text-xs font-bold text-[#17243A]">
            {t("إنشاء رابط QR مخصص لمندوب أو حملة", "Create Dedicated Delegate / Campaign QR")}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={labelAr}
              onChange={(e) => setLabelAr(e.target.value)}
              placeholder={t("وصف الرابط", "Link label")}
              className={INPUT_CLS}
            />
            <input
              type="text"
              value={delegateName}
              onChange={(e) => setDelegateName(e.target.value)}
              placeholder={t("اسم المندوب الخارجي (اختياري)", "External delegate name (optional)")}
              className={INPUT_CLS}
            />
          </div>
          <div className="flex justify-end">
            <button type="submit" disabled={creating} className={BTN_TEAL}>
              <QrCode className="w-3.5 h-3.5" />
              <span>{creating ? t("جارٍ الإنشاء...", "Creating...") : t("إنشاء رابط QR جديد", "Create New QR")}</span>
            </button>
          </div>
        </form>

        {intakeTokens.length > 0 && (
          <div className="space-y-1.5 border-t border-slate-100 pt-3 max-h-40 overflow-y-auto">
            <div className="text-[11px] font-bold text-slate-500">
              {t("الروابط النشطة", "Active Intake Links")}
            </div>
            {intakeTokens.map((tk) => (
              <button
                key={tk.token}
                type="button"
                onClick={() => setSelectedToken(tk.token)}
                className={`w-full text-start px-2.5 py-1.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${selectedToken === tk.token
                    ? "bg-[#167D83]/10 border-[#167D83] text-[#17243A]"
                    : "bg-white border-slate-200 hover:bg-slate-50"
                  }`}
              >
                <span className="truncate font-semibold">
                  {tk.labelAr}
                  {tk.delegateName ? ` · ${tk.delegateName}` : ""}
                </span>
                <span className="font-mono text-[10px] text-slate-500">{tk.token}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

export function CandidateFullProfileModal({
  candidate,
  documents,
  currentUser,
  onClose,
  onRefresh,
  onToast,
  canManage,
  t,
}: {
  candidate: EnrichedCandidate | null;
  documents: ProtectedDocument[];
  currentUser?: import("../../shared/types.ts").PublicUser | null;
  onClose: () => void;
  onRefresh: () => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
  canManage: boolean;
  t: (ar: string, en: string) => string;
}) {
  const [fullName, setFullName] = useState("");
  const [nationality, setNationality] = useState("");
  const [profession, setProfession] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [religion, setReligion] = useState("");
  const [experienceYears, setExperienceYears] = useState("0");
  const [heightCm, setHeightCm] = useState("");
  const [weightKg, setWeightKg] = useState("");
  const [skillsText, setSkillsText] = useState("");
  const [passportNumber, setPassportNumber] = useState("");
  const [dupAlert, setDupAlert] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!candidate) return;
    setFullName(candidate.fullName);
    setNationality(candidate.nationality);
    setProfession(candidate.profession);
    setDateOfBirth(candidate.dateOfBirth);
    setReligion(candidate.religion);
    setExperienceYears(String(candidate.experienceYears ?? 0));
    setHeightCm(candidate.heightCm ? String(candidate.heightCm) : "");
    setWeightKg(candidate.weightKg ? String(candidate.weightKg) : "");
    setSkillsText((candidate.skills || []).join("، "));
    setPassportNumber("");
    setDupAlert(null);
  }, [candidate]);

  if (!candidate) return null;

  const trackToken = candidate.trackingToken || `TRK-${candidate.code}`;
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const trackUrl = `${origin}/track/${encodeURIComponent(trackToken)}`;

  const handleCheckPassport = async () => {
    if (!passportNumber.trim()) return;
    try {
      const res = await apiRequest<{ duplicate: boolean; match?: { code: string; fullName: string } }>(
        `/candidates/${candidate.id}/check-passport`,
        {
          method: "POST",
          body: { passportNumber: passportNumber.trim() },
        }
      );
      if (res.duplicate && res.match) {
        setDupAlert(
          t(
            `تنبيه: رقم الجواز مطابق للمرشح ${res.match.fullName} (${res.match.code})`,
            `Duplicate passport matches ${res.match.fullName} (${res.match.code})`
          )
        );
      } else {
        setDupAlert(null);
        onToast("success", t("رقم الجواز سليم وغير مكرر.", "Passport is unique."));
      }
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر فحص الجواز", "Passport check failed"));
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest(`/candidates/${candidate.id}`, {
        method: "PATCH",
        body: {
          fullName: fullName.trim(),
          nationality: nationality.trim(),
          profession: profession.trim(),
          dateOfBirth: dateOfBirth.trim(),
          religion: religion.trim(),
          experienceYears: Number(experienceYears) || 0,
          heightCm: heightCm ? Number(heightCm) : null,
          weightKg: weightKg ? Number(weightKg) : null,
          skills: skillsText
            .split(/[,،]+/)
            .map((s) => s.trim())
            .filter(Boolean),
          ...(passportNumber.trim() ? { passportNumber: passportNumber.trim() } : {}),
        },
      });
      onToast("success", t("تم حفظ تعديلات ملف المرشح.", "Candidate profile updated."));
      onRefresh();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر حفظ التعديلات", "Failed to save"));
    } finally {
      setSaving(false);
    }
  };

  const handleUploadClassifiedFile = async (
    e: React.ChangeEvent<HTMLInputElement>,
    forcedDocType?: CandidateDocumentType
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (forcedDocType === "VIDEO") {
      const lower = file.name.toLowerCase();
      const validExt = [".mp4", ".webm", ".mov"].some((ext) => lower.endsWith(ext));
      if (!file.type.startsWith("video/") || !validExt) {
        onToast("error", t("يرجى رفع ملف فيديو صالح فقط (MP4 / WebM / MOV)", "Please upload a valid video file only (MP4 / WebM / MOV)"));
        e.target.value = "";
        return;
      }
    }
    setUploading(true);
    try {
      const detectedType = forcedDocType || classifyCandidateDocument(file.name, file.type);
      const contentBase64 = await fileToBase64(file);
      const mime = file.type || "application/octet-stream";

      const verifyRes = await apiRequest<{
        verified: boolean;
        reasonAr?: string;
        extracted?: {
          fullName?: string | null;
          nationality?: string | null;
          dateOfBirth?: string | null;
          passportNumber?: string | null;
        } | null;
      }>("/candidates/verify-document", {
        method: "POST",
        body: {
          candidateId: candidate.id,
          docType: detectedType,
          fileName: file.name,
          mimeType: mime,
          contentBase64,
        },
      });

      if (!verifyRes.verified) {
        onToast(
          "error",
          verifyRes.reasonAr || t("الملف المرفوع لا يطابق فئة المستند المطلوبة.", "Uploaded file does not match the selected document category.")
        );
        return;
      }

      await apiRequest("/documents/upload", {
        method: "POST",
        body: {
          entityType: "CANDIDATE",
          entityId: candidate.id,
          docType: detectedType,
          fileName: file.name,
          mimeType: mime,
          contentBase64,
        },
      });

      if (verifyRes.extracted) {
        const patch: Record<string, unknown> = {};
        if (verifyRes.extracted.fullName && !candidate.fullName) patch.fullName = verifyRes.extracted.fullName;
        if (verifyRes.extracted.nationality && !candidate.nationality) patch.nationality = verifyRes.extracted.nationality;
        if (verifyRes.extracted.dateOfBirth && !candidate.dateOfBirth) patch.dateOfBirth = verifyRes.extracted.dateOfBirth;
        if (verifyRes.extracted.passportNumber && (!candidate.passportMasked || candidate.passportMasked === "*****")) {
          patch.passportNumber = verifyRes.extracted.passportNumber;
        }
        if (Object.keys(patch).length > 0) {
          await apiRequest(`/candidates/${candidate.id}`, { method: "PATCH", body: patch }).catch(() => { });
        }
      }

      onToast(
        "success",
        t(
          `تم التحقق من الملف ورفعه وتصنيفه كـ (${getCandidateDocLabelAr(detectedType)}).`,
          `Verified, uploaded and classified as ${detectedType}.`
        )
      );
      onRefresh();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر رفع الملف", "Upload failed"));
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const readyCount = CANDIDATE_DOC_CHECKLIST.filter((item) =>
    documents.some((d) => d.docType === item.docType)
  ).length;
  const readyPct = Math.round((readyCount / CANDIDATE_DOC_CHECKLIST.length) * 100);

  return (
    <Modal
      open={Boolean(candidate)}
      onClose={onClose}
      title={`${t("ملف المرشح الكامل", "Full Candidate Profile")} — ${candidate.fullName} (${candidate.code})`}
      maxWidth="max-w-5xl"
    >
      <div className="space-y-4">
        {dupAlert && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{dupAlert}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Left 2 cols: Full editable profile */}
          <form onSubmit={(e) => void handleSave(e)} className="lg:col-span-2 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="sm:col-span-2">
                <label className="text-[11px] font-bold text-slate-500">{t("الاسم الكامل", "Full Name")}</label>
                <input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  disabled={!canManage}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-500">{t("المهنة", "Profession")}</label>
                <input
                  value={profession}
                  onChange={(e) => setProfession(e.target.value)}
                  disabled={!canManage}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-500">{t("الجنسية", "Nationality")}</label>
                <input
                  value={nationality}
                  onChange={(e) => setNationality(e.target.value)}
                  disabled={!canManage}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-500">{t("الديانة", "Religion")}</label>
                <input
                  value={religion}
                  onChange={(e) => setReligion(e.target.value)}
                  disabled={!canManage}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-500">{t("تاريخ الميلاد", "Date of Birth")}</label>
                <LatinDateInput
                  value={dateOfBirth}
                  onChange={setDateOfBirth}
                  disabled={!canManage}
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-500">{t("سنوات الخبرة", "Experience Years")}</label>
                <input
                  type="number"
                  dir="ltr"
                  value={experienceYears}
                  onChange={(e) => setExperienceYears(e.target.value)}
                  disabled={!canManage}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-500">{t("الطول (سم)", "Height (cm)")}</label>
                <input
                  type="number"
                  dir="ltr"
                  value={heightCm}
                  onChange={(e) => setHeightCm(e.target.value)}
                  disabled={!canManage}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-500">{t("الوزن (كجم)", "Weight (kg)")}</label>
                <input
                  type="number"
                  dir="ltr"
                  value={weightKg}
                  onChange={(e) => setWeightKg(e.target.value)}
                  disabled={!canManage}
                  className={INPUT_CLS}
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-500">
                {t("تحديث رقم الجواز + فحص التكرار", "Update Passport & Check Duplicate")}
              </label>
              <div className="flex gap-2">
                <input
                  dir="ltr"
                  value={passportNumber}
                  onChange={(e) => setPassportNumber(e.target.value)}
                  placeholder={candidate.passportMasked}
                  disabled={!canManage}
                  className={INPUT_CLS}
                />
                {canManage && (
                  <button type="button" onClick={() => void handleCheckPassport()} className={BTN_SECONDARY}>
                    {t("فحص التكرار", "Check Duplicate")}
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-500">{t("المهارات", "Skills")}</label>
              <input
                value={skillsText}
                onChange={(e) => setSkillsText(e.target.value)}
                disabled={!canManage}
                className={INPUT_CLS}
              />
            </div>

            {canManage && (
              <div className="flex justify-end">
                <button type="submit" disabled={saving} className={BTN_PRIMARY}>
                  <span>{saving ? t("جارٍ الحفظ...", "Saving...") : t("حفظ التعديلات", "Save Changes")}</span>
                </button>
              </div>
            )}
          </form>

          {/* Right col: Smart Tracking QR */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col items-center justify-center gap-2 text-center">
            <div className="text-xs font-bold text-[#17243A]">
              {t("رمز التتبع الذكي للمرشح", "Smart Tracking QR")}
            </div>
            <div className="flex items-center justify-center p-2 rounded-xl bg-white border border-slate-200">
              <QrCodeDataImg value={trackUrl} size={200} className="w-32 h-32 block" />
            </div>
            <div className="font-mono text-[11px] font-bold text-[#167D83]" dir="ltr">
              {trackToken}
            </div>
            <div className="flex flex-wrap justify-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(trackUrl);
                  onToast("success", t("تم نسخ رابط التتبع.", "Tracking link copied."));
                }}
                className={BTN_SECONDARY}
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{t("نسخ الرابط", "Copy Link")}</span>
              </button>
              <a
                href={trackUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-[#17243A] hover:bg-slate-50"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{t("فتح", "Open")}</span>
              </a>
            </div>
          </div>
        </div>

        {/* Document Readiness & Smart Upload */}
        <div className="border-t border-slate-100 pt-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <div className="text-xs font-extrabold text-[#17243A]">
                {t("جاهزية الملف", "File Readiness")}:{" "}
                <span className="font-mono text-[#167D83]" dir="ltr">
                  {readyCount}/{CANDIDATE_DOC_CHECKLIST.length} · {readyPct}%
                </span>
              </div>
              <div className="w-32 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-l from-teal-500 to-emerald-500 transition-all duration-300"
                  style={{ width: `${readyPct}%` }}
                />
              </div>
            </div>
            {canManage && (
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#167D83] text-white text-xs font-bold cursor-pointer hover:bg-[#12666b]">
                <FileUp className="w-3.5 h-3.5" />
                <span>{uploading ? t("جارٍ الرفع...", "Uploading...") : t("رفع ملف مصنف تلقائياً", "Upload Auto-Classified File")}</span>
                <input
                  type="file"
                  accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp,.mp4,.webm,.xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => void handleUploadClassifiedFile(e)}
                />
              </label>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
            {CANDIDATE_DOC_CHECKLIST.map((item) => {
              const doc = documents.find((d) => d.docType === item.docType);
              return (
                <div
                  key={item.docType}
                  className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 ${doc
                      ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-800"
                      : "border-dashed border-slate-300 text-slate-500 bg-slate-50/50"
                    }`}
                >
                  <div className="min-w-0 flex items-center gap-2">
                    {renderDocTypeIcon(item.docType, doc ? "w-4 h-4 text-emerald-600 shrink-0" : "w-4 h-4 text-slate-400 shrink-0")}
                    <div className="min-w-0">
                      <div className="font-bold text-[#17243A] truncate">{item.labelAr}</div>
                      <div className="text-[10px] text-slate-500 truncate">
                        {doc ? doc.fileName : t("غير مرفوع", "Missing")}
                      </div>
                    </div>
                  </div>
                  {canManage && !doc && (
                    <label className="text-[10px] font-bold text-[#167D83] hover:underline cursor-pointer shrink-0 inline-flex items-center gap-0.5">
                      <Plus className="w-3 h-3" />
                      <span>{t("رفع", "Upload")}</span>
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
                        onChange={(e) => void handleUploadClassifiedFile(e, item.docType)}
                      />
                    </label>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Unified RBAC-Protected 360° Activity & Notes Log */}
        <EntityActivityLogPanel
          entityType="candidate"
          entityId={candidate.id}
          entityName={`${candidate.fullName} (${candidate.code})`}
          mode="360"
          canAddNote={canManage}
          onToast={onToast}
        />
      </div>
    </Modal>
  );
}

export function CandidateDocumentPreviewModal({
  candidate,
  documents,
  initialDocId,
  lang,
  t,
  canManage,
  canApproveRawToMatching = canManage,
  onClose,
  onDownloadDoc,
  onDeleteDoc,
  onQrDecision,
  onApproveMatching,
  onQuickUploadDoc,
}: {
  candidate: EnrichedCandidate | null;
  documents: ProtectedDocument[];
  initialDocId?: string | null;
  lang: "ar" | "en";
  t: (ar: string, en: string) => string;
  canManage: boolean;
  canApproveRawToMatching?: boolean;
  onClose: () => void;
  onDownloadDoc: (doc: ProtectedDocument) => void;
  onDeleteDoc?: (doc: ProtectedDocument) => void;
  onQrDecision: (c: EnrichedCandidate, decision: "ACCEPT_TO_RAW" | "REJECT") => void;
  onApproveMatching: (c: EnrichedCandidate) => void;
  onQuickUploadDoc?: (c: EnrichedCandidate, docType: CandidateDocumentType, file: File) => void;
}) {
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showMarkdown, setShowMarkdown] = useState(false);
  const [imgZoom, setImgZoom] = useState(1);
  const [imgRotate, setImgRotate] = useState(0);
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [activeSheet, setActiveSheet] = useState<string>("");
  const [sheetsData, setSheetsData] = useState<Record<string, string[][]>>({});

  // PDF.js Canvas state
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [pdfPage, setPdfPage] = useState(1);
  const [pdfNumPages, setPdfNumPages] = useState(0);
  const [pdfScale, setPdfScale] = useState<number | "fit">("fit");
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!candidate) return;
    setShowMarkdown(false);
    setImgZoom(1);
    setImgRotate(0);
    if (initialDocId && documents.some((d) => d.id === initialDocId)) {
      setSelectedDocId(initialDocId);
    } else {
      setSelectedDocId(documents[0]?.id || null);
    }
  }, [candidate?.id, initialDocId, documents]);

  useEffect(() => {
    if (!candidate) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [candidate, onClose]);

  const activeDoc = documents.find((d) => d.id === selectedDocId) || null;
  const activeExt = activeDoc?.fileName.split(".").pop()?.toLowerCase() || "";
  const isPdf =
    activeExt === "pdf" ||
    previewMime.toLowerCase().includes("pdf") ||
    activeDoc?.mimeType?.toLowerCase().includes("pdf");
  const isImage =
    ["jpg", "jpeg", "png", "webp", "gif"].includes(activeExt) ||
    previewMime.toLowerCase().startsWith("image/") ||
    activeDoc?.mimeType?.toLowerCase().startsWith("image/");
  const isVideo =
    ["mp4", "webm", "mov"].includes(activeExt) ||
    previewMime.toLowerCase().startsWith("video/") ||
    activeDoc?.mimeType?.toLowerCase().startsWith("video/");
  const isSpreadsheet =
    ["xlsx", "xls", "csv"].includes(activeExt) ||
    previewMime.toLowerCase().includes("spreadsheet") ||
    previewMime.toLowerCase().includes("excel") ||
    previewMime.toLowerCase().includes("csv");

  useEffect(() => {
    let revokedUrl: string | null = null;
    let cancelled = false;
    let loadedPdf: pdfjsLib.PDFDocumentProxy | null = null;

    setImgZoom(1);
    setImgRotate(0);
    setSheetNames([]);
    setActiveSheet("");
    setSheetsData({});
    setLoadError(null);
    setPdfDoc(null);
    setPdfPage(1);
    setPdfNumPages(0);
    setPdfScale("fit");

    if (!candidate || !activeDoc) {
      setPreviewUrl(null);
      setPreviewMime("");
      return;
    }

    setLoading(true);
    fetchProtectedFileBlob(`/documents/${activeDoc.id}/download?inline=1`)
      .then(async ({ blob, contentType }) => {
        if (cancelled) return;
        const resolvedMime = (contentType || activeDoc.mimeType || blob.type || "").toLowerCase();
        setPreviewMime(resolvedMime);

        const ext = activeDoc.fileName.split(".").pop()?.toLowerCase() || "";
        const pdfFlag = ext === "pdf" || resolvedMime.includes("pdf");
        const sheetFlag =
          ["xlsx", "xls", "csv"].includes(ext) ||
          resolvedMime.includes("spreadsheet") ||
          resolvedMime.includes("excel") ||
          resolvedMime.includes("csv");

        if (pdfFlag) {
          try {
            const buf = await blob.arrayBuffer();
            const task = pdfjsLib.getDocument({
              data: new Uint8Array(buf),
              cMapUrl: "/pdfjs/cmaps/",
              cMapPacked: true,
              standardFontDataUrl: "/pdfjs/standard_fonts/",
            });
            const doc = await task.promise;
            if (cancelled) {
              void doc.cleanup();
              return;
            }
            loadedPdf = doc;
            setPdfDoc(doc);
            setPdfNumPages(doc.numPages);
            setPdfPage(1);
          } catch {
            if (!cancelled) setLoadError(t("تعذر عرض ملف PDF", "Failed to render PDF"));
          }
        } else if (sheetFlag) {
          try {
            const buf = await blob.arrayBuffer();
            const wb = XLSX.read(buf, { type: "array" });
            const parsed: Record<string, string[][]> = {};
            for (const name of wb.SheetNames) {
              const ws = wb.Sheets[name];
              const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: "" });
              parsed[name] = rows.map((row) =>
                Array.isArray(row) ? row.map((cell) => String(cell ?? "")) : []
              );
            }
            if (!cancelled) {
              setSheetNames(wb.SheetNames);
              setActiveSheet(wb.SheetNames[0] || "");
              setSheetsData(parsed);
            }
          } catch {
            if (!cancelled) setLoadError(t("تعذر قراءة ملف الجدول", "Failed to parse spreadsheet"));
          }
        }

        const typedBlob = pdfFlag ? new Blob([blob], { type: "application/pdf" }) : blob;
        const url = URL.createObjectURL(typedBlob);
        revokedUrl = url;
        if (!cancelled) setPreviewUrl(url);
      })
      .catch((err) => {
        if (!cancelled) {
          setPreviewUrl(null);
          setLoadError(err instanceof Error ? err.message : t("تعذر تحميل الملف", "Failed to load file"));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (revokedUrl) URL.revokeObjectURL(revokedUrl);
      if (loadedPdf) void loadedPdf.cleanup();
    };
  }, [candidate?.id, activeDoc?.id]);

  // Render active PDF page onto <canvas>
  useEffect(() => {
    if (!pdfDoc || !pdfCanvasRef.current || showMarkdown) return;
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    pdfDoc
      .getPage(pdfPage)
      .then((page) => {
        if (cancelled || !pdfCanvasRef.current) return;
        const baseViewport = page.getViewport({ scale: 1 });
        let scale = typeof pdfScale === "number" ? pdfScale : 1.2;
        if (pdfScale === "fit" && pdfContainerRef.current) {
          const availW = Math.max(320, pdfContainerRef.current.clientWidth - 32);
          scale = Math.min(2.2, Math.max(0.6, availW / baseViewport.width));
        }
        const outputScale = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
        const viewport = page.getViewport({ scale });
        const canvas = pdfCanvasRef.current;
        canvas.width = Math.floor(viewport.width * outputScale);
        canvas.height = Math.floor(viewport.height * outputScale);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const transform = outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined;
        renderTask = page.render({ canvasContext: ctx, viewport, transform, canvas });
        return renderTask.promise;
      })
      .catch(() => {
        // ignore cancelled render tasks
      });

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfDoc, pdfPage, pdfScale, showMarkdown]);

  if (!candidate) return null;

  const stage = candidate.pipelineStage || "APPROVED_MATCHING";
  const readyCount = CANDIDATE_DOC_CHECKLIST.filter((item) =>
    documents.some((d) => d.docType === item.docType)
  ).length;
  const readyPct = Math.round((readyCount / CANDIDATE_DOC_CHECKLIST.length) * 100);

  const checklistDocIds = new Set(
    CANDIDATE_DOC_CHECKLIST.map((item) => documents.find((d) => d.docType === item.docType)?.id).filter(Boolean)
  );
  const extraDocs = documents.filter((d) => !checklistDocIds.has(d.id));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-sm p-2 sm:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        dir={lang === "ar" ? "rtl" : "ltr"}
        onClick={(e) => e.stopPropagation()}
        className="w-[92vw] max-w-5xl h-[85vh] rounded-2xl bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl border border-slate-200/70 dark:border-slate-700/70 shadow-[0_12px_36px_rgba(15,23,42,0.18)] flex flex-col overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2 bg-white/60 dark:bg-slate-900/60 shrink-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h3 className="text-sm sm:text-base font-extrabold text-[#17243A] dark:text-slate-100 truncate">
              {candidate.fullName}
            </h3>
            <span
              className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-mono text-[11px] font-bold"
              dir="ltr"
            >
              {candidate.code}
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${stage === "INCOMING_QR"
                  ? "bg-amber-100 text-amber-800"
                  : stage === "RAW_FILES"
                    ? "bg-sky-100 text-sky-800"
                    : "bg-emerald-100 text-emerald-800"
                }`}
            >
              {stage === "INCOMING_QR"
                ? t("طلبات الوارد", "Incoming QR")
                : stage === "RAW_FILES"
                  ? t("الملفات الخام", "Raw Files")
                  : t("متاح للمطابقة", "Available for Matching")}
            </span>
            <div className="hidden md:flex items-center gap-2 ms-2 text-[11px] font-bold text-slate-600">
              <span>
                {t("جاهزية الملف", "Readiness")}:{" "}
                <span className="font-mono text-[#167D83]" dir="ltr">
                  {readyCount}/{CANDIDATE_DOC_CHECKLIST.length} · {readyPct}%
                </span>
              </span>
              <div className="w-20 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-l from-teal-500 to-emerald-500"
                  style={{ width: `${readyPct}%` }}
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {canManage && stage === "INCOMING_QR" && (
              <>
                <button
                  type="button"
                  onClick={() => onQrDecision(candidate, "ACCEPT_TO_RAW")}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold transition-colors"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{t("قبول ← الملفات الخام", "Accept to Raw Files")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onQrDecision(candidate, "REJECT")}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>{t("رفض", "Reject")}</span>
                </button>
              </>
            )}

            {stage === "RAW_FILES" && (
              canApproveRawToMatching ? (
                <button
                  type="button"
                  onClick={() => onApproveMatching(candidate)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-xs transition-colors"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{t("اعتماد نهائي ونقل إلى متاح للمطابقة", "Approve & Move to Matching")}</span>
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold">
                  <span>{t("⏳ بانتظار اعتماد الإدارة", "⏳ Awaiting Management Approval")}</span>
                </span>
              )
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-800/80 hover:bg-slate-100 text-slate-600 dark:text-slate-300"
              aria-label={t("إغلاق", "Close")}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modern Document Readiness Pills Switcher */}
        <div className="px-4 py-2 border-b border-slate-200/70 dark:border-slate-700/70 bg-slate-50/70 dark:bg-slate-800/50 flex flex-wrap items-center gap-1.5 shrink-0">
          {CANDIDATE_DOC_CHECKLIST.map((item) => {
            const doc = documents.find((d) => d.docType === item.docType);
            const isActive = Boolean(doc && activeDoc?.id === doc.id && !showMarkdown);
            if (doc) {
              return (
                <button
                  key={item.docType}
                  type="button"
                  onClick={() => {
                    setShowMarkdown(false);
                    setSelectedDocId(doc.id);
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold transition-all ${isActive
                      ? "bg-[#167D83] text-white border-[#167D83] shadow-xs"
                      : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/20"
                    }`}
                >
                  {renderDocTypeIcon(item.docType, "w-3 h-3 shrink-0")}
                  <span>{lang === "ar" ? item.labelAr : item.labelEn}</span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${isActive ? "bg-white" : "bg-emerald-500"
                      }`}
                  />
                </button>
              );
            }
            if (canManage && onQuickUploadDoc) {
              return (
                <label
                  key={item.docType}
                  className="group inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-dashed border-slate-300 dark:border-slate-600 text-slate-400 hover:border-teal-500 hover:text-teal-600 text-[11px] font-semibold transition-colors cursor-pointer"
                  title={t(`اضغط لرفع ${item.labelAr}`, `Click to upload ${item.labelEn}`)}
                >
                  {renderDocTypeIcon(item.docType, "w-3 h-3 shrink-0")}
                  <span>{lang === "ar" ? item.labelAr : item.labelEn}</span>
                  <Plus className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" />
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
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-dashed border-slate-300 dark:border-slate-600 text-slate-400 text-[11px] font-semibold"
              >
                {renderDocTypeIcon(item.docType, "w-3 h-3 shrink-0")}
                <span>{lang === "ar" ? item.labelAr : item.labelEn}</span>
              </span>
            );
          })}

          {extraDocs.map((doc) => {
            const isActive = activeDoc?.id === doc.id && !showMarkdown;
            return (
              <button
                key={doc.id}
                type="button"
                onClick={() => {
                  setShowMarkdown(false);
                  setSelectedDocId(doc.id);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold transition-all ${isActive
                    ? "bg-[#167D83] text-white border-[#167D83]"
                    : "bg-emerald-500/10 text-emerald-700 border-emerald-500/30 hover:bg-emerald-500/20"
                  }`}
              >
                <FileText className="w-3 h-3 shrink-0" />
                <span className="truncate max-w-[120px]">{doc.fileName}</span>
              </button>
            );
          })}

          {candidate.cvMarkdown && (
            <button
              type="button"
              onClick={() => setShowMarkdown((prev) => !prev)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border text-[11px] font-bold transition-all ms-auto ${showMarkdown
                  ? "bg-teal-700 text-white border-teal-700"
                  : "bg-teal-50 border-teal-200 text-[#167D83] hover:bg-teal-100"
                }`}
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span>{t("عرض السيرة المفرّغة (Markdown)", "Parsed CV (Markdown)")}</span>
            </button>
          )}
        </div>

        {/* Active File Controls Toolbar */}
        {activeDoc && !showMarkdown && (
          <div className="px-4 py-1.5 border-b border-slate-200/70 dark:border-slate-700/70 bg-white/50 dark:bg-slate-900/50 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-2 py-0.5 rounded bg-[#17243A] text-white text-[10px] font-bold shrink-0">
                {getCandidateDocLabelAr(activeDoc.docType)}
              </span>
              <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate" dir="ltr">
                {activeDoc.fileName}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {isPdf && pdfDoc && (
                <>
                  <button
                    type="button"
                    disabled={pdfPage <= 1}
                    onClick={() => setPdfPage((p) => Math.max(1, p - 1))}
                    className="p-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-40"
                    title={t("الصفحة السابقة", "Previous Page")}
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2 text-[11px] font-mono font-bold text-slate-700 dark:text-slate-200" dir="ltr">
                    {pdfPage} / {pdfNumPages}
                  </span>
                  <button
                    type="button"
                    disabled={pdfPage >= pdfNumPages}
                    onClick={() => setPdfPage((p) => Math.min(pdfNumPages, p + 1))}
                    className="p-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-40"
                    title={t("الصفحة التالية", "Next Page")}
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPdfScale((s) =>
                        s === "fit" ? 1.5 : Math.min(3, Number((s + 0.25).toFixed(2)))
                      )
                    }
                    className="p-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                    title={t("تكبير", "Zoom In")}
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPdfScale((s) =>
                        s === "fit" ? 0.9 : Math.max(0.5, Number((s - 0.25).toFixed(2)))
                      )
                    }
                    className="p-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                    title={t("تصغير", "Zoom Out")}
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPdfScale("fit")}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700"
                    title={t("ملاءمة العرض", "Fit Width")}
                  >
                    <Maximize2 className="w-3 h-3" />
                    <span>{t("ملاءمة العرض", "Fit Width")}</span>
                  </button>
                </>
              )}

              {isImage && (
                <>
                  <button
                    type="button"
                    onClick={() => setImgZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                    className="p-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                    title={t("تكبير", "Zoom In")}
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setImgZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                    className="p-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                    title={t("تصغير", "Zoom Out")}
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setImgRotate((r) => (r + 90) % 360)}
                    className="p-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                    title={t("تدوير 90°", "Rotate 90°")}
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setImgZoom(1);
                      setImgRotate(0);
                    }}
                    className="px-2 py-0.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700"
                  >
                    {t("إعادة ضبط", "Reset")}
                  </button>
                </>
              )}

              {previewUrl && (
                <a
                  href={previewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-bold"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{t("فتح في تبويب جديد", "Open in New Tab")}</span>
                </a>
              )}

              <button
                type="button"
                onClick={() => onDownloadDoc(activeDoc)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#167D83] hover:bg-[#12666b] text-white text-[11px] font-bold"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t("تحميل", "Download")}</span>
              </button>

              {canManage && onDeleteDoc && (
                <button
                  type="button"
                  onClick={() => onDeleteDoc(activeDoc)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold"
                  title={t("حذف المستند", "Delete Document")}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t("حذف", "Delete")}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Main Viewport */}
        <div
          ref={pdfContainerRef}
          className="flex-1 min-h-0 p-3 sm:p-4 bg-slate-100/70 dark:bg-slate-950/60 overflow-auto flex items-center justify-center"
        >
          {showMarkdown && candidate.cvMarkdown ? (
            <div className="w-full h-full bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4 overflow-auto">
              <pre className="whitespace-pre-wrap text-xs sm:text-sm font-sans leading-relaxed text-slate-800 dark:text-slate-100">
                {candidate.cvMarkdown}
              </pre>
            </div>
          ) : !activeDoc ? (
            <div className="text-center space-y-2 text-slate-500">
              <FileText className="w-10 h-10 mx-auto text-slate-300" />
              <div className="text-sm font-bold">
                {t("لا توجد ملفات مرفوعة لهذا المرشح بعد", "No documents uploaded for this candidate yet")}
              </div>
              {candidate.cvMarkdown && (
                <button
                  type="button"
                  onClick={() => setShowMarkdown(true)}
                  className={BTN_TEAL}
                >
                  <FileCode2 className="w-4 h-4" />
                  <span>{t("عرض السيرة المفرّغة (Markdown)", "View Parsed CV (Markdown)")}</span>
                </button>
              )}
            </div>
          ) : loading ? (
            <div className="flex flex-col items-center gap-2 text-slate-500">
              <Loader2 className="w-7 h-7 animate-spin text-[#167D83]" />
              <span className="text-xs font-semibold">{t("جارٍ تجهيز المعاينة الآمنة...", "Loading secure preview...")}</span>
            </div>
          ) : loadError ? (
            <div className="text-center space-y-3 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-rose-200 max-w-md">
              <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" />
              <div className="text-xs font-bold text-rose-700">{loadError}</div>
              <button type="button" onClick={() => onDownloadDoc(activeDoc)} className={BTN_TEAL}>
                <Download className="w-4 h-4" />
                <span>{t("تحميل الملف مباشرة", "Download File")}</span>
              </button>
            </div>
          ) : isImage && previewUrl ? (
            <div className="w-full h-full flex items-center justify-center overflow-auto">
              <img
                src={previewUrl}
                alt={activeDoc.fileName}
                style={{ transform: `scale(${imgZoom}) rotate(${imgRotate}deg)` }}
                className="max-h-full max-w-full object-contain rounded-xl shadow-md transition-transform duration-150"
              />
            </div>
          ) : isPdf && pdfDoc ? (
            <div dir="ltr" className="w-full h-full overflow-auto flex justify-center items-start">
              <canvas
                ref={pdfCanvasRef}
                className="rounded-xl shadow-md bg-white border border-slate-200"
              />
            </div>
          ) : isVideo && previewUrl ? (
            <video
              src={previewUrl}
              controls
              className="max-h-full max-w-full rounded-xl shadow-md bg-black"
            />
          ) : isSpreadsheet && sheetNames.length > 0 ? (
            <div className="w-full h-full flex flex-col bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
              {sheetNames.length > 1 && (
                <div className="px-3 py-1.5 border-b border-slate-200 dark:border-slate-700 flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800 shrink-0 overflow-x-auto">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  {sheetNames.map((name) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => setActiveSheet(name)}
                      className={`px-2 py-0.5 rounded-lg text-[11px] font-bold ${activeSheet === name
                          ? "bg-[#167D83] text-white"
                          : "bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200"
                        }`}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex-1 overflow-auto p-2">
                <table className="w-full border-collapse text-xs">
                  <tbody>
                    {(sheetsData[activeSheet] || []).map((row, rIdx) => (
                      <tr
                        key={rIdx}
                        className={
                          rIdx === 0
                            ? "bg-slate-100 dark:bg-slate-800 font-bold text-[#17243A] dark:text-slate-100"
                            : "even:bg-slate-50/60 dark:even:bg-slate-800/30"
                        }
                      >
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className="border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 whitespace-nowrap"
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="text-center space-y-3 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 max-w-md shadow-xs">
              <FileText className="w-10 h-10 text-[#167D83] mx-auto" />
              <div className="text-sm font-bold text-[#17243A] dark:text-slate-100 break-all" dir="ltr">
                {activeDoc.fileName}
              </div>
              <div className="text-xs text-slate-500">
                {t("هذا النوع من الملفات غير قابل للعرض المباشر — يمكنك تحميله الآن.", "Direct preview unavailable for this file type — download below.")}
              </div>
              <button type="button" onClick={() => onDownloadDoc(activeDoc)} className={BTN_TEAL}>
                <Download className="w-4 h-4" />
                <span>{t("تحميل الملف", "Download File")}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
