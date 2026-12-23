import React, { useEffect, useMemo, useState } from "react";
import {
  Briefcase,
  CheckCircle2,
  FileUp,
  Globe2,
  Languages,
  Loader2,
  Phone,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
  User,
} from "lucide-react";
import { useI18n } from "../i18n.tsx";
import { fileToBase64 } from "../lib/api.ts";
import { classifyCandidateDocument, getCandidateDocLabelAr } from "../lib/documentClassifier.ts";
import { renderQrSvg } from "../lib/qrCode.ts";
import { BTN_TEAL, INPUT_CLS } from "../components/ui.tsx";
import { sanitizeLatinNumberInput, toLatinDigits } from "../shared/latinDigits.ts";
import { SmartCombobox } from "../components/ui/SmartCombobox.tsx";
import {
  STANDARD_RELIGIONS,
  WORLD_NATIONALITIES,
} from "../shared/referenceCatalog.ts";
import { isBeautyOrSalonProfession } from "../shared/candidateIntakeCatalog.ts";
import { BeautyServiceTypeField, useProfessionsCatalog } from "../components/candidates/BeautyServiceTypeField.tsx";
import type { ServiceDeliveryType } from "../shared/types.ts";

interface QueuedIntakeFile {
  id: string;
  fileName: string;
  mimeType: string;
  docType: string;
  contentBase64: string;
  sizeBytes: number;
}

const CANDIDATE_RELIGIONS = STANDARD_RELIGIONS.filter((r) => r.value !== "أي ديانة");

const SKILL_SUGGESTIONS: Array<{ value: string; labelAr: string; labelEn: string }> = [
  { value: "التنظيف والترتيب المنزلي", labelAr: "تنظيف وترتيب", labelEn: "Cleaning" },
  { value: "الغسيل والكي", labelAr: "غسيل وكي", labelEn: "Laundry & Ironing" },
  { value: "الطبخ العام", labelAr: "طبخ عام", labelEn: "Cooking" },
  { value: "الطبخ العربي والخليجي", labelAr: "طبخ عربي وخليجي", labelEn: "Arabic Cooking" },
  { value: "رعاية الأطفال", labelAr: "رعاية أطفال", labelEn: "Childcare" },
  { value: "رعاية الرضّع وحديثي الولادة", labelAr: "رعاية رضّع", labelEn: "Infant Care" },
  { value: "رعاية كبار السن", labelAr: "رعاية كبار السن", labelEn: "Elderly Care" },
  { value: "رعاية ذوي الاحتياجات الخاصة", labelAr: "ذوي احتياجات خاصة", labelEn: "Special Needs Care" },
  { value: "الضيافة والتقديم", labelAr: "ضيافة وتقديم", labelEn: "Hospitality" },
  { value: "الخياطة والأعمال اليدوية", labelAr: "خياطة", labelEn: "Sewing" },
  { value: "قيادة السيارة", labelAr: "قيادة السيارة", labelEn: "Driving" },
  { value: "العناية بالحدائق", labelAr: "حدائق وزراعة", labelEn: "Gardening" },
  { value: "العناية بالحيوانات الأليفة", labelAr: "حيوانات أليفة", labelEn: "Pet Care" },
  { value: "استخدام الحاسب الآلي", labelAr: "حاسب آلي", labelEn: "Computer" },
];

const MARITAL_STATUS_OPTIONS = [
  { value: "أعزب / عزباء", labelAr: "أعزب / عزباء (Single)" },
  { value: "متزوج / متزوجة", labelAr: "متزوج / متزوجة (Married)" },
  { value: "مطلق / مطلقة", labelAr: "مطلق / مطلقة (Divorced)" },
  { value: "أرمل / أرملة", labelAr: "أرمل / أرملة (Widowed)" },
];

const EDUCATION_OPTIONS = [
  { value: "ابتدائي", labelAr: "ابتدائي (Primary)" },
  { value: "متوسط / إعدادي", labelAr: "متوسط / إعدادي (Middle)" },
  { value: "ثانوي", labelAr: "ثانوي (High School)" },
  { value: "دبلوم", labelAr: "دبلوم (Diploma)" },
  { value: "جامعي", labelAr: "جامعي (Bachelor)" },
  { value: "دراسات عليا", labelAr: "دراسات عليا (Postgraduate)" },
  { value: "بدون مؤهل رسمي", labelAr: "بدون مؤهل رسمي (None)" },
];

const LANGUAGE_LEVEL_OPTIONS = [
  { value: "ممتاز", labelAr: "ممتاز (Fluent)" },
  { value: "جيد", labelAr: "جيد (Good)" },
  { value: "مبتدئ", labelAr: "مبتدئ (Basic)" },
  { value: "لا يتحدث", labelAr: "لا يتحدث (None)" },
];

const TRAVEL_AVAILABILITY_OPTIONS = [
  { value: "فوراً", labelAr: "فوراً / جاهز الآن (Immediately)" },
  { value: "خلال شهر", labelAr: "خلال شهر (Within 1 Month)" },
  { value: "خلال شهرين", labelAr: "خلال شهرين (Within 2 Months)" },
  { value: "قابل للاتفاق", labelAr: "قابل للاتفاق (Negotiable)" },
];

const RELATION_OPTIONS = [
  { value: "أب", labelAr: "أب (Father)" },
  { value: "أم", labelAr: "أم (Mother)" },
  { value: "زوج / زوجة", labelAr: "زوج / زوجة (Spouse)" },
  { value: "أخ / أخت", labelAr: "أخ / أخت (Sibling)" },
  { value: "ابن / ابنة", labelAr: "ابن / ابنة (Child)" },
  { value: "قريب / صديق", labelAr: "قريب / صديق (Relative / Friend)" },
];

const QUICK_UPLOAD_SLOTS: Array<{
  docType: string;
  labelAr: string;
  labelEn: string;
  accept: string;
}> = [
  { docType: "CV", labelAr: "السيرة الذاتية", labelEn: "CV / Resume", accept: ".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp" },
  { docType: "PASSPORT", labelAr: "صورة الجواز", labelEn: "Passport Copy", accept: ".pdf,.png,.jpg,.jpeg,.webp" },
  { docType: "PHOTO", labelAr: "صورة شخصية", labelEn: "Personal Photo", accept: ".png,.jpg,.jpeg,.webp" },
  { docType: "VIDEO", labelAr: "فيديو تعريفي", labelEn: "Intro Video", accept: ".mp4,.webm,.mov" },
  { docType: "EXPERIENCE_CERT", labelAr: "شهادات خبرة", labelEn: "Certificates", accept: ".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx" },
  { docType: "DRIVING_LICENSE", labelAr: "رخصة قيادة", labelEn: "Driving License", accept: ".pdf,.png,.jpg,.jpeg,.webp" },
  { docType: "PORTFOLIO", labelAr: "الأعمال السابقة (صور / فيديو)", labelEn: "Previous Work (Photos / Video)", accept: "image/*,video/*,.mp4,.mov,.webm,.jpg,.jpeg,.png,.webp" },
];

function computeAgeFromDobClient(dob: string): number | null {
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const birth = new Date(`${dob}T00:00:00Z`);
  if (Number.isNaN(birth.getTime())) return null;
  const today = new Date();
  let age = today.getUTCFullYear() - birth.getUTCFullYear();
  const m = today.getUTCMonth() - birth.getUTCMonth();
  if (m < 0 || (m === 0 && today.getUTCDate() < birth.getUTCDate())) age -= 1;
  return age >= 18 && age <= 70 ? age : null;
}

function SectionCard({
  step,
  icon,
  titleAr,
  titleEn,
  children,
}: {
  step: number;
  icon: React.ReactNode;
  titleAr: string;
  titleEn: string;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-xs">
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-teal-50 border border-teal-100 text-[#0F766E] flex items-center justify-center shrink-0">
            {icon}
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[#0F2933] leading-snug">{titleAr}</h2>
            <div className="text-[10px] font-medium text-slate-400" dir="ltr">
              {titleEn}
            </div>
          </div>
        </div>
        <span className="text-[11px] font-mono font-bold text-[#0F766E] bg-teal-50 px-2 py-0.5 rounded-lg shrink-0" dir="ltr">
          {step}/6
        </span>
      </div>
      {children}
    </section>
  );
}

export function PublicIntakeView({ token }: { token: string }) {
  const { lang, isRtl, t } = useI18n();
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [officeName, setOfficeName] = useState("وسيط التعاون للاستقدام");
  const [officeLogo, setOfficeLogo] = useState<string | null>(null);
  const [labelAr, setLabelAr] = useState("بوابة استقبال طلبات المرشحين");
  const [delegateName, setDelegateName] = useState<string | null>(null);

  // 1. Personal Info
  const [fullName, setFullName] = useState("");
  const [gender, setGender] = useState<"FEMALE" | "MALE" | "">("");
  const [nationality, setNationality] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [age, setAge] = useState("");
  const [placeOfBirth, setPlaceOfBirth] = useState("");
  const [maritalStatus, setMaritalStatus] = useState("");
  const [childrenCount, setChildrenCount] = useState("0");
  const [religion, setReligion] = useState("مسلم / مسلمة");
  const [heightCm, setHeightCm] = useState("");
  const [weightKg, setWeightKg] = useState("");

  // 2. Contact Info
  const [phone, setPhone] = useState("");
  const [sameAsPhone, setSameAsPhone] = useState(true);
  const [whatsapp, setWhatsapp] = useState("");
  const [email, setEmail] = useState("");
  const [currentCountry, setCurrentCountry] = useState("");
  const [currentCity, setCurrentCity] = useState("");
  const [currentAddress, setCurrentAddress] = useState("");
  const [emergencyContactName, setEmergencyContactName] = useState("");
  const [emergencyContactRelation, setEmergencyContactRelation] = useState("");
  const [emergencyContactPhone, setEmergencyContactPhone] = useState("");

  // 3. Passport Info
  const [passportNumber, setPassportNumber] = useState("");
  const [passportIssueDate, setPassportIssueDate] = useState("");
  const [passportExpiryDate, setPassportExpiryDate] = useState("");
  const [passportIssuePlace, setPassportIssuePlace] = useState("");

  // 4. Profession & Experience
  const [profession, setProfession] = useState("");
  const [secondaryProfession, setSecondaryProfession] = useState("");
  const [experienceYears, setExperienceYears] = useState("0");
  const [gccExperience, setGccExperience] = useState(false);
  const [previousCountries, setPreviousCountries] = useState("");
  const [educationLevel, setEducationLevel] = useState("");
  const [expectedSalarySar, setExpectedSalarySar] = useState("");
  const [availabilityToTravel, setAvailabilityToTravel] = useState("فوراً");
  const [hasDrivingLicense, setHasDrivingLicense] = useState(false);
  const professionsCatalog = useProfessionsCatalog();
  const [serviceDeliveryType, setServiceDeliveryType] = useState<ServiceDeliveryType | "">("");

  // 5. Languages & Skills
  const [arabicLevel, setArabicLevel] = useState("");
  const [englishLevel, setEnglishLevel] = useState("");
  const [otherLanguages, setOtherLanguages] = useState("");
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [customSkills, setCustomSkills] = useState("");
  const [applicantNotes, setApplicantNotes] = useState("");

  // 6. Files & Consent
  const [files, setFiles] = useState<QueuedIntakeFile[]>([]);
  const [consentConfirmed, setConsentConfirmed] = useState(false);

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

  const handleDobChange = (val: string) => {
    setDateOfBirth(val);
    const derived = computeAgeFromDobClient(val);
    if (derived !== null) setAge(String(derived));
  };

  const toggleSkill = (value: string) => {
    setSelectedSkills((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value]
    );
  };

  const handleFilesSelected = async (
    e: React.ChangeEvent<HTMLInputElement>,
    forcedDocType?: string
  ) => {
    const selected = Array.from(e.target.files || []);
    e.target.value = "";
    const remaining = Math.max(0, 14 - files.length);
    if (remaining === 0) {
      setSubmitError(t("الحد الأقصى 14 مرفق لكل طلب", "Maximum 14 files per application"));
      return;
    }
    for (const file of selected.slice(0, remaining)) {
      if (file.size > 5 * 1024 * 1024) {
        setSubmitError(t("الحد الأقصى لحجم الملف الواحد 5 ميجابايت", "Max file size is 5MB per file"));
        continue;
      }
      const b64 = await fileToBase64(file);
      const docType = forcedDocType || classifyCandidateDocument(file.name, file.type);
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

  const completionPercent = useMemo(() => {
    const checks = [
      Boolean(fullName.trim().length >= 3),
      Boolean(nationality.trim()),
      Boolean(profession.trim()),
      Boolean(passportNumber.trim().length >= 4),
      Boolean(phone.trim().length >= 7),
      Boolean(email.trim() || emergencyContactPhone.trim()),
      Boolean(dateOfBirth || age),
      Boolean(maritalStatus),
      Boolean(passportExpiryDate),
      Boolean(educationLevel || previousCountries),
      Boolean(arabicLevel || englishLevel),
      Boolean(selectedSkills.length > 0 || customSkills.trim()),
      Boolean(files.length > 0),
      Boolean(consentConfirmed),
    ];
    const filled = checks.filter(Boolean).length;
    return Math.round((filled / checks.length) * 100);
  }, [
    fullName,
    nationality,
    profession,
    passportNumber,
    phone,
    email,
    emergencyContactPhone,
    dateOfBirth,
    age,
    maritalStatus,
    passportExpiryDate,
    educationLevel,
    previousCountries,
    arabicLevel,
    englishLevel,
    selectedSkills.length,
    customSkills,
    files.length,
    consentConfirmed,
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!phone.trim()) {
      setSubmitError(
        t("يرجى إدخال رقم الجوال للتواصل معك / Please enter your phone number", "Please enter your phone number")
      );
      return;
    }
    if (!consentConfirmed) {
      setSubmitError(
        t(
          "يرجى تأكيد صحة البيانات والموافقة على إرسالها للمكتب",
          "Please confirm your information is accurate before submitting"
        )
      );
      return;
    }

    const mergedSkills = Array.from(
      new Set([
        ...selectedSkills,
        ...customSkills
          .split(/[،,]/)
          .map((s) => s.trim())
          .filter(Boolean),
      ])
    ).slice(0, 30);

    setSubmitting(true);
    try {
      const res = await fetch(`/api/public/intake/${encodeURIComponent(token)}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fullName.trim(),
          gender: gender || null,
          nationality: nationality.trim(),
          profession: profession.trim(),
          secondaryProfession: secondaryProfession.trim() || null,
          dateOfBirth: dateOfBirth || null,
          age: age.trim() ? Number(age) : undefined,
          placeOfBirth: placeOfBirth.trim() || null,
          maritalStatus: maritalStatus || null,
          childrenCount: childrenCount.trim() ? Number(childrenCount) : null,
          religion: religion.trim() || "مسلم / مسلمة",
          heightCm: heightCm.trim() ? Number(heightCm) : null,
          weightKg: weightKg.trim() ? Number(weightKg) : null,
          phone: phone.trim(),
          whatsapp: sameAsPhone ? phone.trim() : whatsapp.trim() || phone.trim(),
          email: email.trim() || null,
          currentCountry: currentCountry.trim() || null,
          currentCity: currentCity.trim() || null,
          currentAddress: currentAddress.trim() || null,
          emergencyContactName: emergencyContactName.trim() || null,
          emergencyContactRelation: emergencyContactRelation || null,
          emergencyContactPhone: emergencyContactPhone.trim() || null,
          passportNumber: passportNumber.trim(),
          passportIssueDate: passportIssueDate || null,
          passportExpiryDate: passportExpiryDate || null,
          passportIssuePlace: passportIssuePlace.trim() || null,
          experienceYears: experienceYears.trim() ? Number(experienceYears) : 0,
          gccExperience,
          previousCountries: previousCountries.trim() || null,
          educationLevel: educationLevel || null,
          expectedSalarySar: expectedSalarySar.trim() ? Number(expectedSalarySar) : null,
          availabilityToTravel: availabilityToTravel || null,
          hasDrivingLicense,
          serviceDeliveryType: isBeautyOrSalonProfession(profession, secondaryProfession)
            ? serviceDeliveryType || null
            : null,
          arabicLevel: arabicLevel || null,
          englishLevel: englishLevel || null,
          otherLanguages: otherLanguages.trim() || null,
          skills: mergedSkills,
          applicantNotes: applicantNotes.trim() || null,
          consentConfirmed,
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
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "تعذر إرسال الطلب");
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingMeta) {
    return (
      <div className="min-h-screen bg-[#F2F5F8] flex items-center justify-center p-4" dir={isRtl ? "rtl" : "ltr"}>
        <div className="flex items-center gap-2 text-sm text-[#0F2933] font-semibold">
          <Loader2 className="w-5 h-5 animate-spin text-[#0F766E]" />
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
    <div className="min-h-screen bg-[#F2F5F8] py-5 px-3 sm:px-6" dir={isRtl ? "rtl" : "ltr"}>
      <div className="max-w-3xl mx-auto space-y-4">
        {/* Office Header */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3 shadow-xs">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              {officeLogo && (
                <img
                  src={officeLogo}
                  alt={officeName}
                  className="w-12 h-12 rounded-xl object-contain border border-slate-100 p-1 shrink-0"
                />
              )}
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-bold text-[#0F2933] truncate">{officeName}</h1>
                <div className="text-xs font-semibold text-[#0F766E]">{labelAr}</div>
                <div className="text-[11px] text-slate-400" dir="ltr">
                  Candidate Self-Registration Form
                </div>
                {delegateName && (
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {t("بواسطة المندوب:", "Via Agent:")} <strong>{delegateName}</strong>
                  </div>
                )}
              </div>
            </div>
            <ShieldCheck className="w-6 h-6 text-[#0F766E] shrink-0" />
          </div>

          {!submittedResult && (
            <div className="pt-2 border-t border-slate-100 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-600">
                  {t("نسبة اكتمال الملف / Profile Completion", "Profile Completion")}
                </span>
                <span className="font-mono font-bold text-[#0F766E]" dir="ltr">
                  {toLatinDigits(String(completionPercent))}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-teal-700 transition-all duration-300"
                  style={{ width: `${completionPercent}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {submittedResult ? (
          <div className="bg-white border border-emerald-200 rounded-2xl p-6 text-center space-y-4 shadow-sm">
            <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#0F2933]">
                {t("تم استلام ملفك بنجاح في طلبات الوارد", "Application Received Successfully")}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                {t(
                  "احتفظ برمز التتبع أو امسح رمز QR لمتابعة حالة ملفك في أي وقت.",
                  "Save your tracking code or scan the QR below to track your status."
                )}
              </p>
            </div>
            <div className="inline-flex flex-col items-center gap-2 p-4 rounded-2xl bg-slate-50 border border-slate-200">
              <div
                className="w-36 h-36 bg-white p-2 rounded-xl border border-slate-200"
                dangerouslySetInnerHTML={{ __html: renderQrSvg(trackUrl, { sizePx: 128 }) }}
              />
              <div className="font-mono text-sm font-bold text-[#0F2933]" dir="ltr">
                {submittedResult.candidateCode}
              </div>
              <a href={trackUrl} className="text-xs font-bold text-[#0F766E] hover:underline">
                {t("فتح صفحة التتبع الذكي الآن", "Open Smart Tracking Page")}
              </a>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {submitError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
                {submitError}
              </div>
            )}

            {/* 1. Personal Info */}
            <SectionCard step={1} icon={<User className="w-4 h-4" />} titleAr="البيانات الشخصية" titleEn="Personal Information">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                <div className="sm:col-span-2">
                  <label className="block font-bold text-[#0F2933] mb-1">
                    الاسم الكامل مطابقاً للجواز * <span className="font-normal text-slate-400">(Full Name as in Passport)</span>
                  </label>
                  <input
                    required
                    className={INPUT_CLS}
                    placeholder="مثال: Maria Santos / فاطمة أحمد"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                  />
                </div>

                <div>
                  <label className="block font-bold text-[#0F2933] mb-1">
                    الجنس <span className="font-normal text-slate-400">(Gender)</span>
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setGender("FEMALE")}
                      className={`py-2 px-3 rounded-xl border text-xs font-bold transition-colors ${
                        gender === "FEMALE"
                          ? "bg-teal-700 text-white border-teal-700"
                          : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      أنثى / Female
                    </button>
                    <button
                      type="button"
                      onClick={() => setGender("MALE")}
                      className={`py-2 px-3 rounded-xl border text-xs font-bold transition-colors ${
                        gender === "MALE"
                          ? "bg-teal-700 text-white border-teal-700"
                          : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      ذكر / Male
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-[#0F2933] mb-1">
                    الجنسية * <span className="font-normal text-slate-400">(Nationality)</span>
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
                  <label className="block font-bold text-[#0F2933] mb-1">
                    تاريخ الميلاد <span className="font-normal text-slate-400">(Date of Birth)</span>
                  </label>
                  <input
                    type="date"
                    dir="ltr"
                    className={`${INPUT_CLS} font-mono`}
                    value={dateOfBirth}
                    onChange={(e) => handleDobChange(e.target.value)}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-bold text-[#0F2933] mb-1">
                      العمر <span className="font-normal text-slate-400">(Age)</span>
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      lang="en"
                      dir="ltr"
                      placeholder="26"
                      className={`${INPUT_CLS} tabular-nums font-mono`}
                      value={toLatinDigits(age)}
                      onChange={(e) => setAge(sanitizeLatinNumberInput(e.target.value, false))}
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-[#0F2933] mb-1">
                      مكان الميلاد <span className="font-normal text-slate-400">(POB)</span>
                    </label>
                    <input
                      className={INPUT_CLS}
                      placeholder="المدينة / City"
                      value={placeOfBirth}
                      onChange={(e) => setPlaceOfBirth(e.target.value)}
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-[#0F2933] mb-1">
                    الحالة الاجتماعية <span className="font-normal text-slate-400">(Marital Status)</span>
                  </label>
                  <select className={INPUT_CLS} value={maritalStatus} onChange={(e) => setMaritalStatus(e.target.value)}>
                    <option value="">اختر / Select...</option>
                    {MARITAL_STATUS_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.labelAr}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-bold text-[#0F2933] mb-1">
                      عدد الأطفال <span className="font-normal text-slate-400">(Children)</span>
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      lang="en"
                      dir="ltr"
                      className={`${INPUT_CLS} tabular-nums font-mono`}
                      value={toLatinDigits(childrenCount)}
                      onChange={(e) => setChildrenCount(sanitizeLatinNumberInput(e.target.value, false))}
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-[#0F2933] mb-1">
                      الديانة <span className="font-normal text-slate-400">(Religion)</span>
                    </label>
                    <SmartCombobox
                      value={religion}
                      onChange={setReligion}
                      options={CANDIDATE_RELIGIONS}
                      allowCustom
                      placeholder={t("اختر...", "Select...")}
                      inputClassName={INPUT_CLS}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:col-span-2">
                  <div>
                    <label className="block font-bold text-[#0F2933] mb-1">
                      الطول سم <span className="font-normal text-slate-400">(Height cm)</span>
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      lang="en"
                      dir="ltr"
                      placeholder="160"
                      className={`${INPUT_CLS} tabular-nums font-mono`}
                      value={toLatinDigits(heightCm)}
                      onChange={(e) => setHeightCm(sanitizeLatinNumberInput(e.target.value, false))}
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-[#0F2933] mb-1">
                      الوزن كجم <span className="font-normal text-slate-400">(Weight kg)</span>
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      lang="en"
                      dir="ltr"
                      placeholder="58"
                      className={`${INPUT_CLS} tabular-nums font-mono`}
                      value={toLatinDigits(weightKg)}
                      onChange={(e) => setWeightKg(sanitizeLatinNumberInput(e.target.value, false))}
                    />
                  </div>
                </div>
              </div>
            </SectionCard>

            {/* 2. Contact Info */}
            <SectionCard step={2} icon={<Phone className="w-4 h-4" />} titleAr="طرق التواصل والعنوان" titleEn="Contact & Address Details">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                <div>
                  <label className="block font-bold text-[#0F2933] mb-1">
                    رقم الجوال * <span className="font-normal text-slate-400">(Mobile with Country Code)</span>
                  </label>
                  <input
                    required
                    type="tel"
                    dir="ltr"
                    placeholder="+63 912 345 6789"
                    className={`${INPUT_CLS} font-mono`}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="font-bold text-[#0F2933]">
                      رقم الواتساب <span className="font-normal text-slate-400">(WhatsApp)</span>
                    </label>
                    <label className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#0F766E] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sameAsPhone}
                        onChange={(e) => setSameAsPhone(e.target.checked)}
                        className="accent-teal-700"
                      />
                      <span>نفس الجوال</span>
                    </label>
                  </div>
                  <input
                    type="tel"
                    dir="ltr"
                    disabled={sameAsPhone}
                    placeholder={sameAsPhone ? phone || "+63 912 345 6789" : "+63 912 345 6789"}
                    className={`${INPUT_CLS} font-mono disabled:bg-slate-50 disabled:text-slate-400`}
                    value={sameAsPhone ? phone : whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-bold text-[#0F2933] mb-1">
                    البريد الإلكتروني <span className="font-normal text-slate-400">(Email Address)</span>
                  </label>
                  <input
                    type="email"
                    dir="ltr"
                    placeholder="example@gmail.com"
                    className={`${INPUT_CLS} font-mono`}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>

                <div>
                  <label className="block font-bold text-[#0F2933] mb-1">
                    بلد الإقامة الحالي <span className="font-normal text-slate-400">(Current Country)</span>
                  </label>
                  <SmartCombobox
                    value={currentCountry}
                    onChange={setCurrentCountry}
                    options={WORLD_NATIONALITIES}
                    allowCustom
                    placeholder={t("اختر البلد الحالي...", "Select current country...")}
                    inputClassName={INPUT_CLS}
                  />
                </div>

                <div>
                  <label className="block font-bold text-[#0F2933] mb-1">
                    المدينة الحالية <span className="font-normal text-slate-400">(City)</span>
                  </label>
                  <input
                    className={INPUT_CLS}
                    placeholder="مثال: مانيلا / Manila"
                    value={currentCity}
                    onChange={(e) => setCurrentCity(e.target.value)}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-bold text-[#0F2933] mb-1">
                    العنوان التفصيلي <span className="font-normal text-slate-400">(Home Address)</span>
                  </label>
                  <input
                    className={INPUT_CLS}
                    placeholder="الحي، الشارع، أو المحافظة / Street, Barangay, Province"
                    value={currentAddress}
                    onChange={(e) => setCurrentAddress(e.target.value)}
                  />
                </div>

                <div className="sm:col-span-2 pt-2 border-t border-slate-100">
                  <div className="text-[11px] font-bold text-slate-600 mb-2">
                    جهة اتصال للطوارئ أو قريب <span className="font-normal text-slate-400">(Emergency Contact / Next of Kin)</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input
                      className={INPUT_CLS}
                      placeholder="الاسم / Name"
                      value={emergencyContactName}
                      onChange={(e) => setEmergencyContactName(e.target.value)}
                    />
                    <select
                      className={INPUT_CLS}
                      value={emergencyContactRelation}
                      onChange={(e) => setEmergencyContactRelation(e.target.value)}
                    >
                      <option value="">صلة القرابة / Relation</option>
                      {RELATION_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.labelAr}
                        </option>
                      ))}
                    </select>
                    <input
                      type="tel"
                      dir="ltr"
                      className={`${INPUT_CLS} font-mono`}
                      placeholder="رقم القريب / Phone"
                      value={emergencyContactPhone}
                      onChange={(e) => setEmergencyContactPhone(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            </SectionCard>

            {/* 3. Passport Info */}
            <SectionCard step={3} icon={<Globe2 className="w-4 h-4" />} titleAr="بيانات جواز السفر" titleEn="Passport Information">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                <div>
                  <label className="block font-bold text-[#0F2933] mb-1">
                    رقم الجواز * <span className="font-normal text-slate-400">(Passport Number)</span>
                  </label>
                  <input
                    required
                    dir="ltr"
                    className={`${INPUT_CLS} font-mono uppercase`}
                    placeholder="P1234567A"
                    value={passportNumber}
                    onChange={(e) => setPassportNumber(e.target.value.toUpperCase())}
                  />
                </div>

                <div>
                  <label className="block font-bold text-[#0F2933] mb-1">
                    جهة / مكان الإصدار <span className="font-normal text-slate-400">(Place of Issue)</span>
                  </label>
                  <input
                    className={INPUT_CLS}
                    placeholder="مثال: مانيلا / Nairobi"
                    value={passportIssuePlace}
                    onChange={(e) => setPassportIssuePlace(e.target.value)}
                  />
                </div>

                <div>
                  <label className="block font-bold text-[#0F2933] mb-1">
                    تاريخ الإصدار <span className="font-normal text-slate-400">(Issue Date)</span>
                  </label>
                  <input
                    type="date"
                    dir="ltr"
                    className={`${INPUT_CLS} font-mono`}
                    value={passportIssueDate}
                    onChange={(e) => setPassportIssueDate(e.target.value)}
                  />
                </div>

                <div>
                  <label className="block font-bold text-[#0F2933] mb-1">
                    تاريخ الانتهاء <span className="font-normal text-slate-400">(Expiry Date)</span>
                  </label>
                  <input
                    type="date"
                    dir="ltr"
                    className={`${INPUT_CLS} font-mono`}
                    value={passportExpiryDate}
                    onChange={(e) => setPassportExpiryDate(e.target.value)}
                  />
                </div>
              </div>
            </SectionCard>

            {/* 4. Work & Experience */}
            <SectionCard step={4} icon={<Briefcase className="w-4 h-4" />} titleAr="المهنة والخبرة العملية" titleEn="Profession & Work Experience">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                <div>
                  <label className="block font-bold text-[#0F2933] mb-1">
                    المهنة المطلوبة * <span className="font-normal text-slate-400">(Primary Profession)</span>
                  </label>
                  <SmartCombobox
                    required
                    value={profession}
                    onChange={setProfession}
                    options={professionsCatalog}
                    allowCustom
                    placeholder={t("ابحث أو اكتب المهنة...", "Search or enter profession...")}
                    inputClassName={INPUT_CLS}
                  />
                </div>

                <div>
                  <label className="block font-bold text-[#0F2933] mb-1">
                    مهنة إضافية إن وجدت <span className="font-normal text-slate-400">(Secondary / Multi Job)</span>
                  </label>
                  <SmartCombobox
                    value={secondaryProfession}
                    onChange={setSecondaryProfession}
                    options={professionsCatalog}
                    allowCustom
                    placeholder={t("اختياري — أو افصل بين المهن بفاصلة...", "Optional — separate multiple by comma...")}
                    inputClassName={INPUT_CLS}
                  />
                </div>

                <div className="sm:col-span-2">
                  <BeautyServiceTypeField
                    profession={profession}
                    secondaryProfession={secondaryProfession}
                    value={serviceDeliveryType}
                    onChange={setServiceDeliveryType}
                    lang={lang}
                  />
                </div>

                <div>
                  <label className="block font-bold text-[#0F2933] mb-1">
                    سنوات الخبرة <span className="font-normal text-slate-400">(Years of Experience)</span>
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    lang="en"
                    dir="ltr"
                    className={`${INPUT_CLS} tabular-nums font-mono`}
                    value={toLatinDigits(experienceYears)}
                    onChange={(e) => setExperienceYears(sanitizeLatinNumberInput(e.target.value, false))}
                  />
                </div>

                <div>
                  <label className="block font-bold text-[#0F2933] mb-1">
                    المستوى التعليمي <span className="font-normal text-slate-400">(Education Level)</span>
                  </label>
                  <select className={INPUT_CLS} value={educationLevel} onChange={(e) => setEducationLevel(e.target.value)}>
                    <option value="">اختر / Select...</option>
                    {EDUCATION_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.labelAr}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-[#0F2933] mb-1">
                    الراتب الشهري المتوقع (ر.س) <span className="font-normal text-slate-400">(Expected Salary SAR)</span>
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    lang="en"
                    dir="ltr"
                    placeholder="1500"
                    className={`${INPUT_CLS} tabular-nums font-mono`}
                    value={toLatinDigits(expectedSalarySar)}
                    onChange={(e) => setExpectedSalarySar(sanitizeLatinNumberInput(e.target.value, false))}
                  />
                </div>

                <div>
                  <label className="block font-bold text-[#0F2933] mb-1">
                    الجاهزية للسفر <span className="font-normal text-slate-400">(Ready to Travel)</span>
                  </label>
                  <select
                    className={INPUT_CLS}
                    value={availabilityToTravel}
                    onChange={(e) => setAvailabilityToTravel(e.target.value)}
                  >
                    {TRAVEL_AVAILABILITY_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.labelAr}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-bold text-[#0F2933] mb-1">
                    دول العمل السابقة (إن وجدت) <span className="font-normal text-slate-400">(Previous Countries Worked In)</span>
                  </label>
                  <input
                    className={INPUT_CLS}
                    placeholder="مثال: السعودية (سنتان)، الإمارات (سنة) / Saudi Arabia (2 yrs)"
                    value={previousCountries}
                    onChange={(e) => setPreviousCountries(e.target.value)}
                  />
                </div>

                <div className="sm:col-span-2 flex flex-wrap gap-3 pt-1">
                  <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer font-semibold text-[#0F2933]">
                    <input
                      type="checkbox"
                      checked={gccExperience}
                      onChange={(e) => setGccExperience(e.target.checked)}
                      className="accent-teal-700 w-4 h-4"
                    />
                    <span>خبرة سابقة في دول الخليج (GCC Experience)</span>
                  </label>

                  <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer font-semibold text-[#0F2933]">
                    <input
                      type="checkbox"
                      checked={hasDrivingLicense}
                      onChange={(e) => setHasDrivingLicense(e.target.checked)}
                      className="accent-teal-700 w-4 h-4"
                    />
                    <span>أحمل رخصة قيادة (Driving License)</span>
                  </label>
                </div>
              </div>
            </SectionCard>

            {/* 5. Languages & Skills */}
            <SectionCard step={5} icon={<Languages className="w-4 h-4" />} titleAr="اللغات والمهارات" titleEn="Languages & Skills">
              <div className="space-y-3.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-[#0F2933] mb-1">
                      اللغة العربية <span className="font-normal text-slate-400">(Arabic)</span>
                    </label>
                    <select className={INPUT_CLS} value={arabicLevel} onChange={(e) => setArabicLevel(e.target.value)}>
                      <option value="">اختر / Select...</option>
                      {LANGUAGE_LEVEL_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.labelAr}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-[#0F2933] mb-1">
                      اللغة الإنجليزية <span className="font-normal text-slate-400">(English)</span>
                    </label>
                    <select className={INPUT_CLS} value={englishLevel} onChange={(e) => setEnglishLevel(e.target.value)}>
                      <option value="">اختر / Select...</option>
                      {LANGUAGE_LEVEL_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.labelAr}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-[#0F2933] mb-1">
                      لغات أخرى <span className="font-normal text-slate-400">(Other)</span>
                    </label>
                    <input
                      className={INPUT_CLS}
                      placeholder="مثال: Tagalog, Amharic"
                      value={otherLanguages}
                      onChange={(e) => setOtherLanguages(e.target.value)}
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-[#0F2933] mb-2 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#0F766E]" />
                    <span>اضغط لاختيار المهارات التي تجيدها <span className="font-normal text-slate-400">(Tap to select skills)</span></span>
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {SKILL_SUGGESTIONS.map((sk) => {
                      const active = selectedSkills.includes(sk.value);
                      return (
                        <button
                          key={sk.value}
                          type="button"
                          onClick={() => toggleSkill(sk.value)}
                          className={`px-3 py-1.5 rounded-xl border text-[11px] font-semibold transition-all ${
                            active
                              ? "bg-teal-700 text-white border-teal-700 shadow-xs"
                              : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-teal-50 hover:border-teal-200"
                          }`}
                        >
                          {sk.labelAr} <span className="opacity-75 font-normal">({sk.labelEn})</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-[#0F2933] mb-1">
                    مهارات أخرى إضافية <span className="font-normal text-slate-400">(Other Skills — comma separated)</span>
                  </label>
                  <input
                    className={INPUT_CLS}
                    placeholder="مثال: تحضير الحلويات، تنظيم الحفلات..."
                    value={customSkills}
                    onChange={(e) => setCustomSkills(e.target.value)}
                  />
                </div>

                <div>
                  <label className="block font-bold text-[#0F2933] mb-1">
                    نبذة أو ملاحظات إضافية عنك <span className="font-normal text-slate-400">(Additional Notes)</span>
                  </label>
                  <textarea
                    rows={3}
                    className={`${INPUT_CLS} min-h-[76px]`}
                    placeholder="اكتب أي معلومات تساعدنا في ترشيحك للوظيفة المناسبة..."
                    value={applicantNotes}
                    onChange={(e) => setApplicantNotes(e.target.value)}
                  />
                </div>
              </div>
            </SectionCard>

            {/* 6. Attachments & Consent */}
            <SectionCard step={6} icon={<UploadCloud className="w-4 h-4" />} titleAr="المرفقات والمستندات" titleEn="Documents & Confirmation">
              <div className="space-y-3.5 text-xs">
                <p className="text-[11px] text-slate-500">
                  يمكنك رفع حتى <strong>14 ملفاً</strong> (بحد أقصى <strong>5MB</strong> للملف الواحد). اختر نوع المرفق بالأسفل لرفعه وتصنيفه مباشرة، ويمكنك إضافة صور أو فيديو للأعمال السابقة:
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {QUICK_UPLOAD_SLOTS.map((slot) => {
                    const count = files.filter((f) => f.docType === slot.docType).length;
                    return (
                      <label
                        key={slot.docType}
                        className={`flex flex-col items-center justify-center gap-1 p-3 rounded-xl border border-dashed text-center cursor-pointer transition-colors ${
                          count > 0
                            ? "border-teal-400 bg-teal-50/70 text-[#0F2933]"
                            : "border-slate-300 bg-slate-50/60 hover:bg-teal-50/40 hover:border-teal-300 text-slate-700"
                        }`}
                      >
                        <FileUp className={`w-4 h-4 ${count > 0 ? "text-[#0F766E]" : "text-slate-500"}`} />
                        <span className="font-bold text-[11px] leading-tight">{slot.labelAr}</span>
                        <span className="text-[10px] text-slate-400" dir="ltr">
                          {count > 0 ? `${slot.labelEn} (${count})` : slot.labelEn}
                        </span>
                        <input
                          type="file"
                          multiple
                          accept={slot.accept}
                          className="hidden"
                          onChange={(e) => void handleFilesSelected(e, slot.docType)}
                        />
                      </label>
                    );
                  })}
                </div>

                {files.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {files.map((f) => (
                      <div
                        key={f.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="px-2 py-0.5 rounded-md bg-teal-50 text-[#0F766E] border border-teal-100 font-bold text-[10px] shrink-0">
                            {lang === "ar" ? getCandidateDocLabelAr(f.docType) : f.docType}
                          </span>
                          <span className="truncate font-medium text-[#0F2933]">{f.fileName}</span>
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

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-teal-50/50 border border-teal-200/70 cursor-pointer">
                  <input
                    type="checkbox"
                    required
                    checked={consentConfirmed}
                    onChange={(e) => setConsentConfirmed(e.target.checked)}
                    className="mt-0.5 accent-teal-700 w-4 h-4 shrink-0"
                  />
                  <span className="text-[11px] font-semibold text-[#0F2933] leading-relaxed">
                    أقرّ بأن جميع البيانات والمرفقات المدخلة صحيحة وتخصني، وأوافق على استخدامها من قبل المكتب لأغراض التوظيف والاستقدام.
                    <span className="block font-normal text-slate-500 mt-0.5" dir="ltr">
                      I confirm all provided details are accurate and consent to their use for recruitment processing.
                    </span>
                  </span>
                </label>
              </div>
            </SectionCard>

            <button
              type="submit"
              disabled={submitting}
              className={`${BTN_TEAL} w-full justify-center !py-3 !text-sm !rounded-2xl shadow-sm`}
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t("جارٍ إرسال الطلب...", "Submitting Application...")}</span>
                </>
              ) : (
                <span>إرسال ملف المرشح / Submit Application</span>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
