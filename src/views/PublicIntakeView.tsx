import React, { useEffect, useState } from "react";
import { CheckCircle2, FileUp, Loader2, ShieldCheck, Trash2, UploadCloud } from "lucide-react";
import { useI18n } from "../i18n.tsx";
import { fileToBase64 } from "../lib/api.ts";
import { classifyCandidateDocument, getCandidateDocLabelAr } from "../lib/documentClassifier.ts";
import { renderQrSvg } from "../lib/qrCode.ts";
import { BTN_TEAL, INPUT_CLS } from "../components/ui.tsx";
import { sanitizeLatinNumberInput, toLatinDigits } from "../shared/latinDigits.ts";
import { SmartCombobox } from "../components/ui/SmartCombobox.tsx";
import {
  STANDARD_PROFESSIONS,
  STANDARD_RELIGIONS,
  WORLD_NATIONALITIES,
} from "../shared/referenceCatalog.ts";

interface QueuedIntakeFile {
  id: string;
  fileName: string;
  mimeType: string;
  docType: string;
  contentBase64: string;
  sizeBytes: number;
}

export function PublicIntakeView({ token }: { token: string }) {
  const { lang, isRtl, t } = useI18n();
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [officeName, setOfficeName] = useState("وسيط التعاون للاستقدام");
  const [officeLogo, setOfficeLogo] = useState<string | null>(null);
  const [labelAr, setLabelAr] = useState("بوابة استقبال طلبات المرشحين");
  const [delegateName, setDelegateName] = useState<string | null>(null);

  const [fullName, setFullName] = useState("");
  const [nationality, setNationality] = useState("");
  const [profession, setProfession] = useState("");
  const [age, setAge] = useState("26");
  const [religion, setReligion] = useState("الإسلام");
  const [passportNumber, setPassportNumber] = useState("");
  const [experienceYears, setExperienceYears] = useState("2");
  const [files, setFiles] = useState<QueuedIntakeFile[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] = useState<{
    candidateCode: string;
    trackingToken: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadingMeta(true);
    fetch(`/api/public/intake/${encodeURIComponent(token)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || "رابط الاستقبال غير صالح");
        if (cancelled) return;
        setOfficeName(data.office?.nameAr || "وسيط التعاون للاستقدام");
        setOfficeLogo(data.office?.logoDataUrl || null);
        setLabelAr(data.labelAr || "بوابة استقبال طلبات المرشحين");
        setDelegateName(data.delegateName || null);
      })
      .catch((err) => {
        if (!cancelled) setMetaError(err instanceof Error ? err.message : "تعذر تحميل البوابة");
      })
      .finally(() => {
        if (!cancelled) setLoadingMeta(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    e.target.value = "";
    for (const file of selected.slice(0, 8 - files.length)) {
      if (file.size > 5 * 1024 * 1024) {
        setSubmitError(t("الحد الأقصى لحجم الملف الواحد 5 ميجابايت", "Max file size is 5MB"));
        continue;
      }
      const b64 = await fileToBase64(file);
      const docType = classifyCandidateDocument(file.name, file.type);
      setFiles((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          fileName: file.name,
          mimeType: file.type || "application/octet-stream",
          docType,
          contentBase64: b64,
          sizeBytes: file.size,
        },
      ]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch(`/api/public/intake/${encodeURIComponent(token)}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          nationality,
          profession,
          age: Number(age) || 26,
          religion,
          passportNumber,
          experienceYears: Number(experienceYears) || 0,
          files: files.map((f) => ({
            fileName: f.fileName,
            mimeType: f.mimeType,
            docType: f.docType,
            contentBase64: f.contentBase64,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "تعذر إرسال الطلب");
      setSubmittedResult({
        candidateCode: data.candidateCode,
        trackingToken: data.trackingToken,
      });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "تعذر إرسال الطلب");
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingMeta) {
    return (
      <div className="min-h-screen bg-[#F2F5F8] flex items-center justify-center p-4" dir={isRtl ? "rtl" : "ltr"}>
        <div className="flex items-center gap-2 text-sm text-[#17243A] font-semibold">
          <Loader2 className="w-5 h-5 animate-spin text-[#167D83]" />
          <span>{t("جارٍ تجهيز بوابة التقديم...", "Loading intake portal...")}</span>
        </div>
      </div>
    );
  }

  if (metaError) {
    return (
      <div className="min-h-screen bg-[#F2F5F8] flex items-center justify-center p-4" dir={isRtl ? "rtl" : "ltr"}>
        <div className="bg-white border border-rose-200 rounded-2xl p-6 max-w-md w-full text-center space-y-2 shadow-sm">
          <div className="text-base font-bold text-rose-700">{metaError}</div>
          <p className="text-xs text-slate-500">
            {t("يرجى التواصل مع المكتب للحصول على رمز QR محدّث.", "Please contact the office for a valid QR link.")}
          </p>
        </div>
      </div>
    );
  }

  const trackUrl =
    submittedResult && typeof window !== "undefined"
      ? `${window.location.origin}/track/${encodeURIComponent(submittedResult.trackingToken)}`
      : "";

  return (
    <div className="min-h-screen bg-[#F2F5F8] py-6 px-3 sm:px-6" dir={isRtl ? "rtl" : "ltr"}>
      <div className="max-w-2xl mx-auto space-y-4">
        {/* Office Header */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex items-center justify-between gap-4 shadow-xs">
          <div className="flex items-center gap-3 min-w-0">
            {officeLogo && (
              <img src={officeLogo} alt={officeName} className="w-12 h-12 rounded-xl object-contain border border-slate-100 p-1 shrink-0" />
            )}
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-[#17243A] truncate">{officeName}</h1>
              <div className="text-xs font-semibold text-[#167D83]">{labelAr}</div>
              {delegateName && (
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {t("بواسطة المندوب:", "Via Agent:")} <strong>{delegateName}</strong>
                </div>
              )}
            </div>
          </div>
          <ShieldCheck className="w-6 h-6 text-[#167D83] shrink-0" />
        </div>

        {submittedResult ? (
          <div className="bg-white border border-emerald-200 rounded-2xl p-6 text-center space-y-4 shadow-sm">
            <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#17243A]">
                {t("تم استلام ملفك بنجاح في طلبات الوارد", "Application Received Successfully")}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                {t("احتفظ برمز التتبع أو امسح رمز QR لمتابعة حالة ملفك في أي وقت.", "Save your tracking code or scan the QR below to track your status.")}
              </p>
            </div>
            <div className="inline-flex flex-col items-center gap-2 p-4 rounded-2xl bg-slate-50 border border-slate-200">
              <div
                className="w-36 h-36 bg-white p-2 rounded-xl border border-slate-200"
                dangerouslySetInnerHTML={{ __html: renderQrSvg(trackUrl, { sizePx: 128 }) }}
              />
              <div className="font-mono text-sm font-bold text-[#17243A]" dir="ltr">
                {submittedResult.candidateCode}
              </div>
              <a
                href={trackUrl}
                className="text-xs font-bold text-[#167D83] hover:underline"
              >
                {t("فتح صفحة التتبع الذكي الآن", "Open Smart Tracking Page")}
              </a>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4 shadow-xs">
            {submitError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
                {submitError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-bold text-[#17243A] mb-1">
                  {t("الاسم الكامل *", "Full Name *")}
                </label>
                <input required className={INPUT_CLS} value={fullName} onChange={(e) => setFullName(e.target.value)} />
              </div>

              <div>
                <label className="block font-bold text-[#17243A] mb-1">
                  {t("الجنسية *", "Nationality *")}
                </label>
                <SmartCombobox
                  required
                  value={nationality}
                  onChange={setNationality}
                  options={WORLD_NATIONALITIES}
                  allowCustom
                  placeholder={t("ابحث أو اختر الجنسية...", "Search or select nationality...")}
                  inputClassName={INPUT_CLS}
                />
              </div>

              <div>
                <label className="block font-bold text-[#17243A] mb-1">
                  {t("المهنة *", "Profession *")}
                </label>
                <SmartCombobox
                  required
                  value={profession}
                  onChange={setProfession}
                  options={STANDARD_PROFESSIONS}
                  allowCustom
                  placeholder={t("ابحث أو اكتب المهنة...", "Search or enter profession...")}
                  inputClassName={INPUT_CLS}
                />
              </div>

              <div>
                <label className="block font-bold text-[#17243A] mb-1">
                  {t("رقم الجواز *", "Passport Number *")}
                </label>
                <input required dir="ltr" className={`${INPUT_CLS} font-mono`} value={passportNumber} onChange={(e) => setPassportNumber(e.target.value)} />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-[#17243A] mb-1">{t("العمر", "Age")}</label>
                  <input type="text" inputMode="numeric" lang="en" dir="ltr" className={`${INPUT_CLS} tabular-nums`} value={toLatinDigits(age)} onChange={(e) => setAge(sanitizeLatinNumberInput(e.target.value, false))} />
                </div>
                <div>
                  <label className="block font-bold text-[#17243A] mb-1">{t("الخبرة (سنوات)", "Experience")}</label>
                  <input type="text" inputMode="numeric" lang="en" dir="ltr" className={`${INPUT_CLS} tabular-nums`} value={toLatinDigits(experienceYears)} onChange={(e) => setExperienceYears(sanitizeLatinNumberInput(e.target.value, false))} />
                </div>
              </div>

              <div>
                <label className="block font-bold text-[#17243A] mb-1">{t("الديانة", "Religion")}</label>
                <SmartCombobox
                  value={religion}
                  onChange={setReligion}
                  options={STANDARD_RELIGIONS}
                  allowCustom
                  placeholder={t("اختر الديانة...", "Select religion...")}
                  inputClassName={INPUT_CLS}
                />
              </div>
            </div>

            {/* Smart Multi-File Dropzone */}
            <div className="border-2 border-dashed border-slate-200 rounded-xl p-4 bg-slate-50/60 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#17243A]">
                  <UploadCloud className="w-4 h-4 text-[#167D83]" />
                  <span>{t("إرفاق المستندات (يتم تصنيفها تلقائياً)", "Attach Documents (Auto-Classified)")}</span>
                </div>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold shadow-sm transition-all duration-150 cursor-pointer">
                  <FileUp className="w-3.5 h-3.5" />
                  <span>{t("اختيار ملفات", "Choose Files")}</span>
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp,.mp4,.webm"
                    className="hidden"
                    onChange={(e) => void handleFilesSelected(e)}
                  />
                </label>
              </div>
              {files.length > 0 && (
                <div className="space-y-1.5">
                  {files.map((f) => (
                    <div key={f.id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="px-2 py-0.5 rounded-full bg-teal-50 text-[#167D83] font-bold text-[10px] shrink-0">
                          {lang === "ar" ? getCandidateDocLabelAr(f.docType) : f.docType}
                        </span>
                        <span className="truncate font-medium text-[#17243A]">{f.fileName}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setFiles((prev) => prev.filter((x) => x.id !== f.id))}
                        className="text-rose-600 hover:text-rose-800 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button type="submit" disabled={submitting} className={`${BTN_TEAL} w-full justify-center !py-2.5`}>
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t("جارٍ إرسال الطلب...", "Submitting...")}</span>
                </>
              ) : (
                <span>{t("إرسال ملف المرشح", "Submit Candidate File")}</span>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
