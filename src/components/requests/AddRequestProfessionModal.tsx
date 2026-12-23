import React, { useEffect, useMemo, useState } from "react";
import { Check, Plus, Sparkles, UserCheck } from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { useI18n } from "../../i18n.tsx";
import { Modal } from "../ui.tsx";
import { sanitizeLatinNumberInput, toLatinDigits } from "../../shared/latinDigits.ts";
import { SmartCombobox } from "../ui/SmartCombobox.tsx";
import {
  isProfessionMatch,
  STANDARD_PROFESSIONS,
  STANDARD_RELIGIONS,
  WORLD_NATIONALITIES,
} from "../../shared/referenceCatalog.ts";
import {
  SERVICE_DELIVERY_TYPE_OPTIONS,
  isBeautyOrSalonProfession,
} from "../../shared/candidateIntakeCatalog.ts";
import type { CandidateRecord, ServiceDeliveryType } from "../../shared/types.ts";

interface AddRequestProfessionModalProps {
  request: { id: string; code: string; customerName: string } | null;
  onClose: () => void;
  onSaved: () => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}

export function AddRequestProfessionModal({
  request,
  onClose,
  onSaved,
  onToast,
}: AddRequestProfessionModalProps) {
  const { t } = useI18n();
  const [profession, setProfession] = useState("عاملة منزلية");
  const [nationality, setNationality] = useState("");
  const [requestedQty, setRequestedQty] = useState("1");
  const [religion, setReligion] = useState("");
  const [minAge, setMinAge] = useState("");
  const [maxAge, setMaxAge] = useState("");
  const [minHeightCm, setMinHeightCm] = useState("");
  const [maxHeightCm, setMaxHeightCm] = useState("");
  const [minWeightKg, setMinWeightKg] = useState("");
  const [maxWeightKg, setMaxWeightKg] = useState("");
  const [minExperienceYears, setMinExperienceYears] = useState("");
  const [requireGccExperience, setRequireGccExperience] = useState(false);
  const [maxSalarySar, setMaxSalarySar] = useState("");
  const [serviceDeliveryType, setServiceDeliveryType] = useState<ServiceDeliveryType | "">("");
  const [notes, setNotes] = useState("");

  const [candidates, setCandidates] = useState<CandidateRecord[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!request) return;
    setSelectedIds([]);
    setLoadingCandidates(true);
    apiRequest<{ candidates: CandidateRecord[] }>("/candidates")
      .then((res) => {
        setCandidates(
          (res.candidates || []).filter(
            (c) => c.status === "AVAILABLE_FOR_MATCHING" && !c.isHidden && !c.hasOperationalBlock
          )
        );
      })
      .catch(() => {})
      .finally(() => setLoadingCandidates(false));
  }, [request]);

  const matchedCandidates = useMemo(() => {
    const profQ = profession.trim().toLowerCase();
    const natQ = nationality.trim().toLowerCase();
    const relQ = religion.trim().toLowerCase();
    const minA = minAge ? Number(minAge) : null;
    const maxA = maxAge ? Number(maxAge) : null;
    const minH = minHeightCm ? Number(minHeightCm) : null;
    const maxH = maxHeightCm ? Number(maxHeightCm) : null;
    const minW = minWeightKg ? Number(minWeightKg) : null;
    const maxW = maxWeightKg ? Number(maxWeightKg) : null;
    const minExp = minExperienceYears ? Number(minExperienceYears) : null;
    const maxSal = maxSalarySar ? Number(maxSalarySar) : null;

    return candidates
      .filter((c) => {
        if (c.status !== "AVAILABLE_FOR_MATCHING" || c.hasOperationalBlock) return false;
        if (profQ && !isProfessionMatch(profession, c.profession)) return false;
        return true;
      })
      .map((c) => {
        let score = 50;
        if (profQ) score += 20;
        if (natQ && c.nationality.toLowerCase().includes(natQ)) score += 20;
        else if (natQ) score -= 25;
        if (relQ && c.religion.toLowerCase().includes(relQ)) score += 5;
        else if (relQ) score -= 10;
        if (minA !== null && c.age < minA) score -= 15;
        if (maxA !== null && c.age > maxA) score -= 15;
        if (minH !== null && c.heightCm && c.heightCm < minH) score -= 10;
        if (maxH !== null && c.heightCm && c.heightCm > maxH) score -= 10;
        if (minW !== null && c.weightKg && c.weightKg < minW) score -= 10;
        if (maxW !== null && c.weightKg && c.weightKg > maxW) score -= 10;
        if (minExp !== null && c.experienceYears < minExp) score -= 10;
        if (requireGccExperience && !c.gccExperience) score -= 15;
        if (maxSal !== null && c.expectedSalarySar > maxSal) score -= 10;
        if (c.internalInterviewScore) score += Math.round(c.internalInterviewScore / 20);
        return { candidate: c, score: Math.max(0, Math.min(100, score)) };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 12);
  }, [
    candidates,
    profession,
    nationality,
    religion,
    minAge,
    maxAge,
    minHeightCm,
    maxHeightCm,
    minWeightKg,
    maxWeightKg,
    minExperienceYears,
    requireGccExperience,
    maxSalarySar,
  ]);

  if (!request) return null;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSave = async (withNomination: boolean) => {
    if (profession.trim().length < 2 || nationality.trim().length < 2) {
      onToast("error", t("يرجى إدخال المهنة والجنسية", "Profession and nationality are required"));
      return;
    }
    const qty = Math.max(1, Number(requestedQty || 1));
    setSubmitting(true);
    try {
      await apiRequest(`/requests/${request.id}/line-items`, {
        method: "POST",
        body: {
          profession: profession.trim(),
          nationality: nationality.trim(),
          requestedQty: qty,
          religion: religion.trim() || null,
          minAge: minAge ? Number(minAge) : null,
          maxAge: maxAge ? Number(maxAge) : null,
          minHeightCm: minHeightCm ? Number(minHeightCm) : null,
          maxHeightCm: maxHeightCm ? Number(maxHeightCm) : null,
          minWeightKg: minWeightKg ? Number(minWeightKg) : null,
          maxWeightKg: maxWeightKg ? Number(maxWeightKg) : null,
          minExperienceYears: minExperienceYears ? Number(minExperienceYears) : null,
          requireGccExperience,
          maxSalarySar: maxSalarySar ? Number(maxSalarySar) : null,
          serviceDeliveryType: isBeautyOrSalonProfession(profession)
            ? serviceDeliveryType || null
            : null,
          notes: notes.trim() || null,
          candidateIds: withNomination ? selectedIds : [],
        },
      });
      onToast(
        "success",
        withNomination && selectedIds.length > 0
          ? t(`تمت إضافة المهنة وترشيح ${selectedIds.length} مرشح للطلب ${request.code}`, "Profession added and candidates nominated")
          : t(`تمت إضافة المهنة الجديدة للطلب ${request.code}`, "Profession added to request")
      );
      onSaved();
      onClose();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر إضافة المهنة", "Failed to add profession"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={Boolean(request)}
      onClose={onClose}
      title={`${t("إضافة مهنة / مرشح جديد للطلب", "Add Profession / Candidate")} — ${request.code}`}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div>
            <label className="block font-bold text-slate-700 mb-1">{t("المهنة / الوظيفة *", "Profession *")}</label>
            <SmartCombobox
              value={profession}
              onChange={setProfession}
              options={STANDARD_PROFESSIONS}
              allowCustom
              required
              placeholder={t("ابحث أو اختر المهنة...", "Search profession...")}
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">{t("الجنسية *", "Nationality *")}</label>
            <SmartCombobox
              value={nationality}
              onChange={setNationality}
              options={WORLD_NATIONALITIES}
              allowCustom
              required
              placeholder={t("ابحث عن الدولة / الجنسية...", "Search country...")}
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">{t("العدد المطلوب *", "Quantity *")}</label>
            <input
              type="text"
              inputMode="numeric"
              lang="en"
              dir="ltr"
              value={toLatinDigits(requestedQty)}
              onChange={(e) => setRequestedQty(sanitizeLatinNumberInput(e.target.value, false))}
              className="w-full rounded-lg border border-slate-200 px-3 py-1.5 font-bold tabular-nums"
            />
          </div>
        </div>

        {isBeautyOrSalonProfession(profession) && (
          <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3 space-y-2">
            <div className="font-bold text-[#0F2933]">
              {t("نوع الخدمة المطلوبة (خاص بقطاع الصالونات والتجميل)", "Required Service Type (Beauty & Salon)")}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {SERVICE_DELIVERY_TYPE_OPTIONS.map((opt) => {
                const selected = serviceDeliveryType === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setServiceDeliveryType(selected ? "" : opt.value)}
                    className={`rounded-xl border px-3 py-2 text-start transition cursor-pointer ${
                      selected
                        ? "bg-teal-700 text-white border-teal-700 shadow-sm"
                        : "bg-white text-slate-800 border-slate-200 hover:border-teal-400 hover:bg-teal-50"
                    }`}
                  >
                    <div className="text-xs font-extrabold">{opt.labelAr}</div>
                    <div className={`text-[10.5px] mt-0.5 leading-snug ${selected ? "text-teal-50" : "text-slate-500"}`}>
                      {opt.descAr}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div>
            <label className="block font-semibold text-slate-600 mb-1">{t("الديانة", "Religion")}</label>
            <SmartCombobox
              value={religion}
              onChange={setReligion}
              options={STANDARD_RELIGIONS}
              allowCustom
              placeholder={t("اختر الديانة...", "Select religion...")}
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">{t("العمر (من - إلى)", "Age Range")}</label>
            <div className="flex gap-1">
              <input type="text" inputMode="numeric" lang="en" dir="ltr" placeholder="21" value={toLatinDigits(minAge)} onChange={(e) => setMinAge(sanitizeLatinNumberInput(e.target.value, false))} className="w-1/2 rounded-lg border border-slate-200 px-2 py-1.5 tabular-nums" />
              <input type="text" inputMode="numeric" lang="en" dir="ltr" placeholder="45" value={toLatinDigits(maxAge)} onChange={(e) => setMaxAge(sanitizeLatinNumberInput(e.target.value, false))} className="w-1/2 rounded-lg border border-slate-200 px-2 py-1.5 tabular-nums" />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">{t("الطول سم (من - إلى)", "Height (cm)")}</label>
            <div className="flex gap-1">
              <input type="text" inputMode="numeric" lang="en" dir="ltr" placeholder="150" value={toLatinDigits(minHeightCm)} onChange={(e) => setMinHeightCm(sanitizeLatinNumberInput(e.target.value, false))} className="w-1/2 rounded-lg border border-slate-200 px-2 py-1.5 tabular-nums" />
              <input type="text" inputMode="numeric" lang="en" dir="ltr" placeholder="175" value={toLatinDigits(maxHeightCm)} onChange={(e) => setMaxHeightCm(sanitizeLatinNumberInput(e.target.value, false))} className="w-1/2 rounded-lg border border-slate-200 px-2 py-1.5 tabular-nums" />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">{t("الوزن كجم (من - إلى)", "Weight (kg)")}</label>
            <div className="flex gap-1">
              <input type="text" inputMode="numeric" lang="en" dir="ltr" placeholder="45" value={toLatinDigits(minWeightKg)} onChange={(e) => setMinWeightKg(sanitizeLatinNumberInput(e.target.value, false))} className="w-1/2 rounded-lg border border-slate-200 px-2 py-1.5 tabular-nums" />
              <input type="text" inputMode="numeric" lang="en" dir="ltr" placeholder="80" value={toLatinDigits(maxWeightKg)} onChange={(e) => setMaxWeightKg(sanitizeLatinNumberInput(e.target.value, false))} className="w-1/2 rounded-lg border border-slate-200 px-2 py-1.5 tabular-nums" />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
          <div>
            <label className="block font-semibold text-slate-600 mb-1">{t("سنوات الخبرة (الحد الأدنى)", "Min Experience")}</label>
            <input type="text" inputMode="numeric" lang="en" dir="ltr" value={toLatinDigits(minExperienceYears)} onChange={(e) => setMinExperienceYears(sanitizeLatinNumberInput(e.target.value, false))} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 tabular-nums" />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">{t("الحد الأقصى للراتب (ر.س)", "Max Salary (SAR)")}</label>
            <input type="text" inputMode="numeric" lang="en" dir="ltr" value={toLatinDigits(maxSalarySar)} onChange={(e) => setMaxSalarySar(sanitizeLatinNumberInput(e.target.value, false))} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 tabular-nums" />
          </div>
          <label className="inline-flex items-center gap-2 font-bold text-slate-700 cursor-pointer pt-4">
            <input type="checkbox" checked={requireGccExperience} onChange={(e) => setRequireGccExperience(e.target.checked)} className="rounded text-[#167D83]" />
            <span>{t("يشترط خبرة خليجية", "Require GCC Experience")}</span>
          </label>
        </div>

        <div>
          <label className="block font-semibold text-slate-600 mb-1">{t("ملاحظات / شروط إضافية", "Additional Notes")}</label>
          <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-1.5" />
        </div>

        {/* Live Matching Candidates Preview */}
        <div className="rounded-xl border border-teal-200 bg-teal-50/30 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 font-black text-[#17243A]">
              <Sparkles className="w-4 h-4 text-[#167D83]" />
              <span>{t("المرشحون المتطابقون (متاح للمطابقة)", "Live Matching Available Candidates")}</span>
            </div>
            <span className="text-[11px] font-bold text-[#167D83]">
              {loadingCandidates ? t("جاري البحث...", "Searching...") : `${matchedCandidates.length} ${t("مرشح متطابق", "matched")}`}
            </span>
          </div>

          <div className="max-h-52 overflow-y-auto space-y-1.5">
            {matchedCandidates.length === 0 ? (
              <div className="text-center py-4 space-y-1">
                <div className="text-xs font-bold text-slate-600">
                  {t(
                    `لا يوجد مرشحون متاحون حالياً لمهنة "${profession.trim() || "-"}"`,
                    `No available candidates currently match "${profession.trim() || "-"}"`
                  )}
                </div>
                <div className="text-[11px] text-slate-400">
                  {t(
                    "تُشترط مطابقة المهنة كأولوية أساسية — يمكنك رفع سيرة ذاتية جديدة لهذه المهنة أو مراجعة الملفات الخام.",
                    "Profession match is mandatory — you can upload a new CV or review raw files."
                  )}
                </div>
              </div>
            ) : (
              matchedCandidates.map(({ candidate: c, score }) => {
                const picked = selectedIds.includes(c.id);
                return (
                  <div
                    key={c.id}
                    onClick={() => toggleSelect(c.id)}
                    className={`rounded-lg border p-2.5 flex items-center justify-between gap-2 cursor-pointer transition ${
                      picked ? "bg-teal-50 border-[#167D83]" : "bg-white border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className={`w-5 h-5 rounded flex items-center justify-center border ${picked ? "bg-[#167D83] border-[#167D83] text-white" : "border-slate-300 bg-white"}`}>
                        {picked && <Check className="w-3.5 h-3.5" />}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">
                          {c.fullName} <span className="font-mono text-[10px] text-slate-500">({c.code})</span>
                        </div>
                        <div className="text-[10px] text-slate-600">
                          {c.profession} · {c.nationality} · {c.age} {t("سنة", "yrs")} · {c.religion}
                          {c.heightCm ? ` · ${c.heightCm}سم` : ""}
                          {c.weightKg ? ` / ${c.weightKg}كجم` : ""}
                          {c.internalInterviewScore ? ` · تقييم ${c.internalInterviewScore}%` : ""}
                        </div>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-black text-[10px] shrink-0">
                      {score}%
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="pt-2 flex flex-wrap justify-end gap-2 border-t border-slate-100">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-200 font-bold text-slate-700">
            {t("إلغاء", "Cancel")}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSave(false)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#167D83] text-[#167D83] font-bold hover:bg-teal-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t("إضافة البند للطلب فقط", "Add Item Only")}</span>
          </button>
          <button
            type="button"
            disabled={submitting || selectedIds.length === 0}
            onClick={() => void handleSave(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#167D83] text-white font-bold hover:bg-[#12666b] disabled:opacity-50"
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>{t(`إضافة البند وترشيح المختار (${selectedIds.length})`, `Add & Nominate (${selectedIds.length})`)}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
}

