import type { CandidateRecord } from "./types.ts";

export interface SelectOptionItem {
  value: string;
  labelAr: string;
}

export const SKILL_SUGGESTIONS: Array<{ value: string; labelAr: string; labelEn: string }> = [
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

export const MARITAL_STATUS_OPTIONS: SelectOptionItem[] = [
  { value: "أعزب / عزباء", labelAr: "أعزب / عزباء (Single)" },
  { value: "متزوج / متزوجة", labelAr: "متزوج / متزوجة (Married)" },
  { value: "مطلق / مطلقة", labelAr: "مطلق / مطلقة (Divorced)" },
  { value: "أرمل / أرملة", labelAr: "أرمل / أرملة (Widowed)" },
];

export const EDUCATION_OPTIONS: SelectOptionItem[] = [
  { value: "ابتدائي", labelAr: "ابتدائي (Primary)" },
  { value: "متوسط / إعدادي", labelAr: "متوسط / إعدادي (Middle)" },
  { value: "ثانوي", labelAr: "ثانوي (High School)" },
  { value: "دبلوم", labelAr: "دبلوم (Diploma)" },
  { value: "جامعي", labelAr: "جامعي (Bachelor)" },
  { value: "دراسات عليا", labelAr: "دراسات عليا (Postgraduate)" },
  { value: "بدون مؤهل رسمي", labelAr: "بدون مؤهل رسمي (None)" },
];

export const LANGUAGE_LEVEL_OPTIONS: SelectOptionItem[] = [
  { value: "ممتاز", labelAr: "ممتاز (Fluent)" },
  { value: "جيد", labelAr: "جيد (Good)" },
  { value: "مبتدئ", labelAr: "مبتدئ (Basic)" },
  { value: "لا يتحدث", labelAr: "لا يتحدث (None)" },
];

export const TRAVEL_AVAILABILITY_OPTIONS: SelectOptionItem[] = [
  { value: "فوراً", labelAr: "فوراً / جاهز الآن (Immediately)" },
  { value: "خلال شهر", labelAr: "خلال شهر (Within 1 Month)" },
  { value: "خلال شهرين", labelAr: "خلال شهرين (Within 2 Months)" },
  { value: "قابل للاتفاق", labelAr: "قابل للاتفاق (Negotiable)" },
];

export const RELATION_OPTIONS: SelectOptionItem[] = [
  { value: "أب", labelAr: "أب (Father)" },
  { value: "أم", labelAr: "أم (Mother)" },
  { value: "زوج / زوجة", labelAr: "زوج / زوجة (Spouse)" },
  { value: "أخ / أخت", labelAr: "أخ / أخت (Sibling)" },
  { value: "ابن / ابنة", labelAr: "ابن / ابنة (Child)" },
  { value: "قريب / صديق", labelAr: "قريب / صديق (Relative / Friend)" },
];

export interface CandidateExtraFieldsState {
  gender: "" | "FEMALE" | "MALE";
  placeOfBirth: string;
  maritalStatus: string;
  childrenCount: string;
  phone: string;
  whatsapp: string;
  email: string;
  currentCountry: string;
  currentCity: string;
  currentAddress: string;
  emergencyContactName: string;
  emergencyContactRelation: string;
  emergencyContactPhone: string;
  passportIssueDate: string;
  passportExpiryDate: string;
  passportIssuePlace: string;
  secondaryProfession: string;
  previousCountries: string;
  educationLevel: string;
  availabilityToTravel: string;
  hasDrivingLicense: boolean;
  arabicLevel: string;
  englishLevel: string;
  otherLanguages: string;
  selectedSkills: string[];
  applicantNotes: string;
}

export const EMPTY_CANDIDATE_EXTRA_FIELDS: CandidateExtraFieldsState = {
  gender: "",
  placeOfBirth: "",
  maritalStatus: "",
  childrenCount: "",
  phone: "",
  whatsapp: "",
  email: "",
  currentCountry: "",
  currentCity: "",
  currentAddress: "",
  emergencyContactName: "",
  emergencyContactRelation: "",
  emergencyContactPhone: "",
  passportIssueDate: "",
  passportExpiryDate: "",
  passportIssuePlace: "",
  secondaryProfession: "",
  previousCountries: "",
  educationLevel: "",
  availabilityToTravel: "",
  hasDrivingLicense: false,
  arabicLevel: "",
  englishLevel: "",
  otherLanguages: "",
  selectedSkills: [],
  applicantNotes: "",
};

export function readCandidateExtraFields(cand: Partial<CandidateRecord>): CandidateExtraFieldsState {
  const knownSkills = new Set(SKILL_SUGGESTIONS.map((s) => s.value));
  return {
    gender: cand.gender === "FEMALE" || cand.gender === "MALE" ? cand.gender : "",
    placeOfBirth: cand.placeOfBirth || "",
    maritalStatus: cand.maritalStatus || "",
    childrenCount: cand.childrenCount !== null && cand.childrenCount !== undefined ? String(cand.childrenCount) : "",
    phone: cand.phone || "",
    whatsapp: cand.whatsapp || "",
    email: cand.email || "",
    currentCountry: cand.currentCountry || "",
    currentCity: cand.currentCity || "",
    currentAddress: cand.currentAddress || "",
    emergencyContactName: cand.emergencyContactName || "",
    emergencyContactRelation: cand.emergencyContactRelation || "",
    emergencyContactPhone: cand.emergencyContactPhone || "",
    passportIssueDate: cand.passportIssueDate || "",
    passportExpiryDate: cand.passportExpiryDate || "",
    passportIssuePlace: cand.passportIssuePlace || "",
    secondaryProfession: cand.secondaryProfession || "",
    previousCountries: cand.previousCountries || "",
    educationLevel: cand.educationLevel || "",
    availabilityToTravel: cand.availabilityToTravel || "",
    hasDrivingLicense: Boolean(cand.hasDrivingLicense),
    arabicLevel: cand.arabicLevel || "",
    englishLevel: cand.englishLevel || "",
    otherLanguages: cand.otherLanguages || "",
    selectedSkills: (cand.skills || []).filter((s) => knownSkills.has(s)),
    applicantNotes: cand.applicantNotes || "",
  };
}

export function buildCandidateExtraPayload(
  extra: CandidateExtraFieldsState,
  options?: { omitEmpty?: boolean }
): Record<string, unknown> {
  const omitEmpty = Boolean(options?.omitEmpty);
  const out: Record<string, unknown> = {};

  const assignStr = (key: string, val: string) => {
    const trimmed = val.trim();
    if (trimmed) out[key] = trimmed;
    else if (!omitEmpty) out[key] = null;
  };

  if (extra.gender === "FEMALE" || extra.gender === "MALE") out.gender = extra.gender;
  else if (!omitEmpty) out.gender = null;

  assignStr("placeOfBirth", extra.placeOfBirth);
  assignStr("maritalStatus", extra.maritalStatus);

  const childrenTrim = extra.childrenCount.trim();
  if (childrenTrim !== "") {
    const n = Number(childrenTrim);
    if (Number.isFinite(n) && n >= 0 && n <= 20) out.childrenCount = Math.trunc(n);
  } else if (!omitEmpty) {
    out.childrenCount = null;
  }

  assignStr("phone", extra.phone);
  assignStr("whatsapp", extra.whatsapp || (extra.phone.trim() ? extra.phone.trim() : ""));
  assignStr("email", extra.email);
  assignStr("currentCountry", extra.currentCountry);
  assignStr("currentCity", extra.currentCity);
  assignStr("currentAddress", extra.currentAddress);
  assignStr("emergencyContactName", extra.emergencyContactName);
  assignStr("emergencyContactRelation", extra.emergencyContactRelation);
  assignStr("emergencyContactPhone", extra.emergencyContactPhone);
  assignStr("passportIssueDate", extra.passportIssueDate);
  assignStr("passportExpiryDate", extra.passportExpiryDate);
  assignStr("passportIssuePlace", extra.passportIssuePlace);
  assignStr("secondaryProfession", extra.secondaryProfession);
  assignStr("previousCountries", extra.previousCountries);
  assignStr("educationLevel", extra.educationLevel);
  assignStr("availabilityToTravel", extra.availabilityToTravel);
  assignStr("arabicLevel", extra.arabicLevel);
  assignStr("englishLevel", extra.englishLevel);
  assignStr("otherLanguages", extra.otherLanguages);
  assignStr("applicantNotes", extra.applicantNotes);

  if (extra.hasDrivingLicense || !omitEmpty) {
    out.hasDrivingLicense = Boolean(extra.hasDrivingLicense);
  }

  return out;
}

export function mergeSkillsWithChips(rawTextSkills: string, selectedChips: string[]): string[] {
  return Array.from(
    new Set([
      ...selectedChips,
      ...rawTextSkills
        .split(/[،,]/)
        .map((s) => s.trim())
        .filter(Boolean),
    ])
  ).slice(0, 30);
}
