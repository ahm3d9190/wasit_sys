import React, { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, FileText, Globe2, Languages, Phone, Sparkles, User } from "lucide-react";
import {
  EDUCATION_OPTIONS,
  LANGUAGE_LEVEL_OPTIONS,
  MARITAL_STATUS_OPTIONS,
  RELATION_OPTIONS,
  SKILL_SUGGESTIONS,
  TRAVEL_AVAILABILITY_OPTIONS,
  type CandidateExtraFieldsState,
} from "../../shared/candidateIntakeCatalog.ts";
import { sanitizeLatinNumberInput, toLatinDigits } from "../../shared/latinDigits.ts";
import { WORLD_NATIONALITIES } from "../../shared/referenceCatalog.ts";
import { Field, INPUT_CLS } from "../ui.tsx";
import { LatinDateInput } from "../ui/LatinDateTimeInput.tsx";
import { SmartCombobox } from "../ui/SmartCombobox.tsx";
import { BeautyServiceTypeField, useProfessionsCatalog } from "./BeautyServiceTypeField.tsx";

interface CandidateExtraFieldsSectionProps {
  value: CandidateExtraFieldsState;
  onChange: (next: CandidateExtraFieldsState) => void;
  lang: "ar" | "en";
  titleAr?: string;
  titleEn?: string;
  subtitleAr?: string;
  subtitleEn?: string;
  defaultOpen?: boolean;
  hidePassportDetails?: boolean;
  hidePersonalAndContact?: boolean;
  hideBeautyServiceType?: boolean;
  profession?: string;
}

export function CandidateExtraFieldsSection({
  value,
  onChange,
  lang,
  titleAr = "البيانات التفصيلية الشاملة",
  titleEn = "Comprehensive Details",
  subtitleAr,
  subtitleEn,
  defaultOpen = true,
  hidePassportDetails = false,
  hidePersonalAndContact = false,
  hideBeautyServiceType = false,
  profession,
}: CandidateExtraFieldsSectionProps) {
  const professionsCatalog = useProfessionsCatalog();
  const [open, setOpen] = useState(defaultOpen);
  const [sameWhatsappAsPhone, setSameWhatsappAsPhone] = useState(
    () => !value.whatsapp || value.whatsapp === value.phone
  );
  useEffect(() => {
    if (value.whatsapp && value.whatsapp !== value.phone) {
      setSameWhatsappAsPhone(false);
    }
  }, [value.whatsapp, value.phone]);
  const t = (ar: string, en: string) => (lang === "ar" ? ar : en);

  const patch = <K extends keyof CandidateExtraFieldsState>(
    key: K,
    nextVal: CandidateExtraFieldsState[K]
  ) => {
    onChange({ ...value, [key]: nextVal });
  };

  const handlePhoneChange = (nextPhone: string) => {
    if (sameWhatsappAsPhone) {
      onChange({ ...value, phone: nextPhone, whatsapp: nextPhone });
    } else {
      patch("phone", nextPhone);
    }
  };

  const handleSameWhatsappToggle = (checked: boolean) => {
    setSameWhatsappAsPhone(checked);
    if (checked) {
      patch("whatsapp", value.phone);
    }
  };

  const toggleSkill = (skillVal: string) => {
    const exists = value.selectedSkills.includes(skillVal);
    patch(
      "selectedSkills",
      exists
        ? value.selectedSkills.filter((s) => s !== skillVal)
        : [...value.selectedSkills, skillVal]
    );
  };

  const filledCount = [
    value.gender,
    value.placeOfBirth,
    value.maritalStatus,
    value.childrenCount,
    value.phone,
    value.whatsapp,
    value.email,
    value.currentCountry,
    value.currentCity,
    value.currentAddress,
    value.emergencyContactName,
    value.emergencyContactPhone,
    value.passportIssueDate,
    value.passportExpiryDate,
    value.passportIssuePlace,
    value.secondaryProfession,
    value.previousCountries,
    value.educationLevel,
    value.availabilityToTravel,
    value.hasDrivingLicense ? "1" : "",
    value.arabicLevel,
    value.englishLevel,
    value.otherLanguages,
    value.serviceDeliveryType,
    value.selectedSkills.length > 0 ? "1" : "",
    value.applicantNotes,
  ].filter((x) => String(x || "").trim().length > 0).length;

  return (
    <div className="rounded-2xl border border-teal-200 bg-teal-50/40 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="w-full flex items-center justify-between gap-2 px-4 py-3 text-start hover:bg-teal-50/80 transition-colors cursor-pointer"
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold text-[#0F2933]">
            <Sparkles className="w-4 h-4 text-[#0F766E] shrink-0" />
            <span>{t(titleAr, titleEn)}</span>
            {filledCount > 0 && (
              <span
                className="px-1.5 py-0.5 rounded-md bg-teal-700 text-white text-[10px] font-mono shrink-0"
                dir="ltr"
              >
                {toLatinDigits(String(filledCount))}
              </span>
            )}
          </div>
          {(subtitleAr || subtitleEn) && (
            <p className="text-[11px] text-slate-600 mt-0.5">
              {t(subtitleAr || "", subtitleEn || "")}
            </p>
          )}
        </div>
        {open ? (
          <ChevronUp className="w-4 h-4 text-[#0F766E] shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-[#0F766E] shrink-0" />
        )}
      </button>

      {open && (
        <div className="p-3.5 sm:p-4 border-t border-teal-100 bg-slate-50/70 space-y-3.5 text-xs">
          {/* Section 1: Personal Details */}
          {!hidePersonalAndContact && (
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
              <div className="flex items-center gap-2 text-xs font-extrabold text-[#0F766E]">
                <User className="w-4 h-4 shrink-0" />
                <span>{t("1. البيانات الشخصية الإضافية", "1. Additional Personal Details")}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <Field label={t("الجنس", "Gender")}>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => patch("gender", value.gender === "FEMALE" ? "" : "FEMALE")}
                      className={`py-2 px-2 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                        value.gender === "FEMALE"
                          ? "bg-teal-700 text-white border-teal-700"
                          : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-teal-50"
                      }`}
                    >
                      {t("أنثى", "Female")}
                    </button>
                    <button
                      type="button"
                      onClick={() => patch("gender", value.gender === "MALE" ? "" : "MALE")}
                      className={`py-2 px-2 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                        value.gender === "MALE"
                          ? "bg-teal-700 text-white border-teal-700"
                          : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-teal-50"
                      }`}
                    >
                      {t("ذكر", "Male")}
                    </button>
                  </div>
                </Field>
                <Field label={t("مكان الميلاد", "Place of Birth")}>
                  <input
                    className={INPUT_CLS}
                    placeholder={t("المدينة / البلد", "City / Country")}
                    value={value.placeOfBirth}
                    onChange={(e) => patch("placeOfBirth", e.target.value)}
                  />
                </Field>
                <Field label={t("الحالة الاجتماعية", "Marital Status")}>
                  <select
                    className={INPUT_CLS}
                    value={value.maritalStatus}
                    onChange={(e) => patch("maritalStatus", e.target.value)}
                  >
                    <option value="">{t("غير محدد", "Not specified")}</option>
                    {MARITAL_STATUS_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.labelAr}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t("عدد الأطفال", "Children Count")}>
                  <input
                    type="text"
                    inputMode="numeric"
                    lang="en"
                    dir="ltr"
                    placeholder="0"
                    className={`${INPUT_CLS} font-mono tabular-nums`}
                    value={toLatinDigits(value.childrenCount)}
                    onChange={(e) => patch("childrenCount", sanitizeLatinNumberInput(e.target.value, false))}
                  />
                </Field>
              </div>
            </div>
          )}

          {/* Section 2: Contact, Address & Emergency */}
          {!hidePersonalAndContact && (
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
              <div className="flex items-center gap-2 text-xs font-extrabold text-[#0F766E]">
                <Phone className="w-4 h-4 shrink-0" />
                <span>{t("2. طرق التواصل والعنوان وجهة الطوارئ", "2. Contact, Address & Emergency Contact")}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <Field label={t("رقم الجوال الأساسي", "Mobile Phone")}>
                  <input
                    type="tel"
                    dir="ltr"
                    placeholder="+63 912 345 6789"
                    className={`${INPUT_CLS} font-mono`}
                    value={value.phone}
                    onChange={(e) => handlePhoneChange(e.target.value)}
                  />
                </Field>
                <Field
                  label={t("رقم الواتساب", "WhatsApp Number")}
                >
                  <div className="space-y-1.5">
                    <input
                      type="tel"
                      dir="ltr"
                      disabled={sameWhatsappAsPhone}
                      placeholder={value.phone || "+63 912 345 6789"}
                      className={`${INPUT_CLS} font-mono ${sameWhatsappAsPhone ? "bg-slate-100 text-slate-500" : ""}`}
                      value={sameWhatsappAsPhone ? value.phone : value.whatsapp}
                      onChange={(e) => patch("whatsapp", e.target.value)}
                    />
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sameWhatsappAsPhone}
                        onChange={(e) => handleSameWhatsappToggle(e.target.checked)}
                        className="accent-teal-700 w-3.5 h-3.5"
                      />
                      <span>{t("نفس رقم الجوال", "Same as mobile")}</span>
                    </label>
                  </div>
                </Field>
                <div className="sm:col-span-2">
                  <Field label={t("البريد الإلكتروني", "Email Address")}>
                    <input
                      type="email"
                      dir="ltr"
                      placeholder="candidate@example.com"
                      className={`${INPUT_CLS} font-mono`}
                      value={value.email}
                      onChange={(e) => patch("email", e.target.value)}
                    />
                  </Field>
                </div>

                <Field label={t("بلد الإقامة الحالي", "Current Country")}>
                  <SmartCombobox
                    allowCustom
                    value={value.currentCountry}
                    onChange={(v) => patch("currentCountry", v)}
                    options={WORLD_NATIONALITIES}
                    placeholder={t("اختر البلد...", "Select country...")}
                  />
                </Field>
                <Field label={t("المدينة الحالية", "Current City")}>
                  <input
                    className={INPUT_CLS}
                    placeholder={t("المدينة", "City")}
                    value={value.currentCity}
                    onChange={(e) => patch("currentCity", e.target.value)}
                  />
                </Field>
                <div className="sm:col-span-2">
                  <Field label={t("العنوان التفصيلي", "Detailed Address")}>
                    <input
                      className={INPUT_CLS}
                      placeholder={t("الحي / الشارع / المحافظة", "Street / District / Province")}
                      value={value.currentAddress}
                      onChange={(e) => patch("currentAddress", e.target.value)}
                    />
                  </Field>
                </div>

                <Field label={t("اسم جهة الطوارئ (قريب)", "Emergency Contact Name")}>
                  <input
                    className={INPUT_CLS}
                    placeholder={t("اسم القريب", "Relative name")}
                    value={value.emergencyContactName}
                    onChange={(e) => patch("emergencyContactName", e.target.value)}
                  />
                </Field>
                <Field label={t("صلة القرابة", "Relationship")}>
                  <select
                    className={INPUT_CLS}
                    value={value.emergencyContactRelation}
                    onChange={(e) => patch("emergencyContactRelation", e.target.value)}
                  >
                    <option value="">{t("غير محدد", "Not specified")}</option>
                    {RELATION_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.labelAr}
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="sm:col-span-2">
                  <Field label={t("رقم هاتف الطوارئ", "Emergency Phone")}>
                    <input
                      type="tel"
                      dir="ltr"
                      placeholder="+63 912 345 6789"
                      className={`${INPUT_CLS} font-mono`}
                      value={value.emergencyContactPhone}
                      onChange={(e) => patch("emergencyContactPhone", e.target.value)}
                    />
                  </Field>
                </div>
              </div>
            </div>
          )}

          {/* Section 3: Passport Details */}
          {!hidePassportDetails && (
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
              <div className="flex items-center gap-2 text-xs font-extrabold text-[#0F766E]">
                <FileText className="w-4 h-4 shrink-0" />
                <span>{t("3. تفاصيل جواز السفر", "3. Passport Dates & Place of Issue")}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Field label={t("مكان إصدار الجواز", "Place of Issue")}>
                  <input
                    className={INPUT_CLS}
                    placeholder={t("مثال: مانيلا", "e.g. Manila")}
                    value={value.passportIssuePlace}
                    onChange={(e) => patch("passportIssuePlace", e.target.value)}
                  />
                </Field>
                <Field label={t("تاريخ إصدار الجواز", "Issue Date")}>
                  <LatinDateInput
                    value={value.passportIssueDate}
                    onChange={(val) => patch("passportIssueDate", val)}
                  />
                </Field>
                <Field label={t("تاريخ انتهاء الجواز", "Expiry Date")}>
                  <LatinDateInput
                    value={value.passportExpiryDate}
                    onChange={(val) => patch("passportExpiryDate", val)}
                  />
                </Field>
              </div>
            </div>
          )}

          {/* Section 4: Education, Work & Travel */}
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#0F766E]">
              <Globe2 className="w-4 h-4 shrink-0" />
              <span>
                {hidePassportDetails
                  ? t("3. المهنة الإضافية والتعليم واللغات والخبرة السابقة", "3. Education, Languages, Travel & Previous Work")
                  : t("4. المهنة الإضافية والتعليم واللغات والخبرة السابقة", "4. Education, Languages, Travel & Previous Work")}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <Field label={t("مهنة إضافية / تعدد مهن (اختياري)", "Secondary / Multi-Profession")}>
                <SmartCombobox
                  allowCustom
                  value={value.secondaryProfession}
                  onChange={(v) => patch("secondaryProfession", v)}
                  options={professionsCatalog}
                  placeholder={t("اختياري — أو افصل بين المهن بفاصلة...", "Optional — separate multiple by comma...")}
                />
              </Field>
              <Field label={t("المستوى التعليمي", "Education Level")}>
                <select
                  className={INPUT_CLS}
                  value={value.educationLevel}
                  onChange={(e) => patch("educationLevel", e.target.value)}
                >
                  <option value="">{t("غير محدد", "Not specified")}</option>
                  {EDUCATION_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.labelAr}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t("الجاهزية للسفر", "Ready to Travel")}>
                <select
                  className={INPUT_CLS}
                  value={value.availabilityToTravel}
                  onChange={(e) => patch("availabilityToTravel", e.target.value)}
                >
                  <option value="">{t("غير محدد", "Not specified")}</option>
                  {TRAVEL_AVAILABILITY_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.labelAr}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t("دول العمل السابقة", "Previous Countries")}>
                <input
                  className={INPUT_CLS}
                  placeholder={t("مثال: السعودية، الإمارات", "e.g. KSA, UAE")}
                  value={value.previousCountries}
                  onChange={(e) => patch("previousCountries", e.target.value)}
                />
              </Field>

              <Field label={t("مستوى اللغة العربية", "Arabic Level")}>
                <select
                  className={INPUT_CLS}
                  value={value.arabicLevel}
                  onChange={(e) => patch("arabicLevel", e.target.value)}
                >
                  <option value="">{t("غير محدد", "Not specified")}</option>
                  {LANGUAGE_LEVEL_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.labelAr}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t("مستوى اللغة الإنجليزية", "English Level")}>
                <select
                  className={INPUT_CLS}
                  value={value.englishLevel}
                  onChange={(e) => patch("englishLevel", e.target.value)}
                >
                  <option value="">{t("غير محدد", "Not specified")}</option>
                  {LANGUAGE_LEVEL_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.labelAr}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t("لغات أخرى", "Other Languages")}>
                <input
                  className={INPUT_CLS}
                  placeholder="Tagalog, Amharic..."
                  value={value.otherLanguages}
                  onChange={(e) => patch("otherLanguages", e.target.value)}
                />
              </Field>
              <div className="flex items-end pb-1.5">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-[#0F2933] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={value.hasDrivingLicense}
                    onChange={(e) => patch("hasDrivingLicense", e.target.checked)}
                    className="accent-teal-700 w-4 h-4"
                  />
                  <span>{t("يمتلك رخصة قيادة", "Has Driving License")}</span>
                </label>
              </div>
            </div>

            {!hideBeautyServiceType && (
              <BeautyServiceTypeField
                profession={profession}
                secondaryProfession={value.secondaryProfession}
                value={value.serviceDeliveryType}
                onChange={(next) => patch("serviceDeliveryType", next)}
                lang={lang}
                className="mt-2"
              />
            )}
          </div>

          {/* Section 5: Skill Chips & Notes */}
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#0F766E]">
              <Languages className="w-4 h-4 shrink-0" />
              <span>
                {hidePassportDetails
                  ? t("4. اختيار المهارات السريع وملاحظات إضافية", "4. Quick Skill Tags & Additional Notes")
                  : t("5. اختيار المهارات السريع وملاحظات إضافية", "5. Quick Skill Tags & Additional Notes")}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SKILL_SUGGESTIONS.map((sk) => {
                const active = value.selectedSkills.includes(sk.value);
                return (
                  <button
                    key={sk.value}
                    type="button"
                    onClick={() => toggleSkill(sk.value)}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer ${
                      active
                        ? "bg-teal-700 text-white border-teal-700"
                        : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-teal-50 hover:border-teal-200"
                    }`}
                  >
                    {lang === "ar" ? sk.labelAr : sk.labelEn}
                  </button>
                );
              })}
            </div>
            <Field label={t("ملاحظات إضافية عن المرشح", "Applicant / Additional Notes")}>
              <textarea
                rows={2}
                className={`${INPUT_CLS} resize-y`}
                placeholder={t("أي معلومات أو ملاحظات أو متطلبات إضافية...", "Any additional details, preferences, or notes...")}
                value={value.applicantNotes}
                onChange={(e) => patch("applicantNotes", e.target.value)}
              />
            </Field>
          </div>
        </div>
      )}
    </div>
  );
}

