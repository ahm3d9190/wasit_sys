import crypto from "crypto";
import { extractText, getDocumentProxy } from "unpdf";
import mammoth from "mammoth";
import { computeAgeFromDob } from "./engine.ts";
import type {
  ExperienceCalculationSource,
  ParsedCvEvidence,
  ParsedCvFields,
  ParsedCvResult,
} from "../src/shared/types.ts";

// ---------------------------------------------------------------------------
// Strict Reference Patterns (ZERO guessing — only explicit literal matches)
// ---------------------------------------------------------------------------
const NATIONALITY_PATTERNS: Array<{ pattern: RegExp; canonical: string }> = [
  { pattern: /\b(philippines?|filipin[oa]|pinoy)\b|الفلبين|فلبيني[ة]?/i, canonical: "الفلبين" },
  { pattern: /\b(kenyan?)\b|كينيا|كيني[ة]?/i, canonical: "كينيا" },
  { pattern: /\b(ugandan?)\b|أوغندا|اوغندا|أوغندي[ة]?/i, canonical: "أوغندا" },
  { pattern: /\b(ethiopian?)\b|إثيوبيا|اثيوبيا|إثيوبي[ة]?/i, canonical: "إثيوبيا" },
  { pattern: /\b(indian?)\b|الهند|هندي[ة]?/i, canonical: "الهند" },
  { pattern: /\b(bangladesh[i]?)\b|بنغلاديش|بنجلاديش|بنغلاديشي[ة]?/i, canonical: "بنغلاديش" },
  { pattern: /\b(pakistani?)\b|باكستان|باكستاني[ة]?/i, canonical: "باكستان" },
  { pattern: /\b(sri\s*lankan?)\b|سريلانكا|سيريلانكا|سريلانكي[ة]?/i, canonical: "سريلانكا" },
  { pattern: /\b(indonesian?)\b|إندونيسيا|اندونيسيا|إندونيسي[ة]?/i, canonical: "إندونيسيا" },
  { pattern: /\b(nepal[ei]?)\b|نيبال|نيبالي[ة]?/i, canonical: "نيبال" },
  { pattern: /\b(egyptian?)\b|مصر|مصري[ة]?/i, canonical: "مصر" },
  { pattern: /\b(moroccan?)\b|المغرب|مغربي[ة]?/i, canonical: "المغرب" },
  { pattern: /\b(tunisian?)\b|تونس|تونسي[ة]?/i, canonical: "تونس" },
  { pattern: /\b(jordanian?)\b|الأردن|الاردن|أردني[ة]?/i, canonical: "الأردن" },
  { pattern: /\b(lebanese)\b|لبنان|لبناني[ة]?/i, canonical: "لبنان" },
  { pattern: /\b(syrian?)\b|سوريا|سوري[ة]?/i, canonical: "سوريا" },
  { pattern: /\b(sudanese)\b|السودان|سوداني[ة]?/i, canonical: "السودان" },
  { pattern: /\b(yemeni)\b|اليمن|يمني[ة]?/i, canonical: "اليمن" },
  { pattern: /\b(ghanaian?)\b|غانا|غاني[ة]?/i, canonical: "غانا" },
  { pattern: /\b(burundi(?:an)?)\b|بوروندي/i, canonical: "بوروندي" },
  { pattern: /\b(vietnam(?:ese)?)\b|فيتنام|فيتنامي[ة]?/i, canonical: "فيتنام" },
];

// Strict religion patterns — NO ambiguous inference
const MUSLIM_EXPLICIT_RE = /\b(muslim|islam|islamic)\b|(?:^|[\s:,\-|/()])(مسلم[ة]?|الإسلام|الاسلام|إسلامي[ة]?)(?:$|[\s:,\-|/()])/i;
const CHRISTIAN_EXPLICIT_RE =
  /\b(roman\s*catholic|catholic|christian(?:ity)?|protestant|orthodox|born\s*again|evangelical|baptist|adventist|iglesia\s*ni\s*cristo|methodist|lutheran|pentecostal|anglican)\b|(?:^|[\s:,\-|/()])(مسيحي[ة]?|المسيحية|كاثوليك[ي]?[ة]?|أرثوذكس[ي]?[ة]?|ارثوذكس[ي]?[ة]?|بروتستانت[ي]?[ة]?)(?:$|[\s:,\-|/()])/i;
const HINDU_EXPLICIT_RE = /\b(hindu(?:ism)?)\b|(?:^|[\s:,\-|/()])(هندوسي[ة]?|الهندوسية)(?:$|[\s:,\-|/()])/i;
const BUDDHIST_EXPLICIT_RE = /\b(buddhist|buddhism)\b|(?:^|[\s:,\-|/()])(بوذي[ة]?|البوذية)(?:$|[\s:,\-|/()])/i;

const NEGATED_MUSLIM_RE = /\bnon[\s-]*muslim\b|غير\s*مسلم[ة]?/i;
const UNKNOWN_VALUE_RE = /^(n\/?a|none|null|nil|unknown|not\s*(?:specified|applicable|mentioned|stated)|pending|tbd|\-+|—+|غير\s*محدد[ة]?|غير\s*مذكور[ة]?|لا\s*يوجد|لا\s*ينطبق)$/i;

const MONTHS: Record<string, number> = {
  jan: 0, january: 0, "يناير": 0, "كانون الثاني": 0,
  feb: 1, february: 1, "فبراير": 1, "شباط": 1,
  mar: 2, march: 2, "مارس": 2, "آذار": 2,
  apr: 3, april: 3, "أبريل": 3, "ابريل": 3, "نيسان": 3,
  may: 4, "مايو": 4, "أيار": 4,
  jun: 5, june: 5, "يونيو": 5, "حزيران": 5,
  jul: 6, july: 6, "يوليو": 6, "تموز": 6,
  aug: 7, august: 7, "أغسطس": 7, "اغسطس": 7, "آب": 7,
  sep: 8, sept: 8, september: 8, "سبتمبر": 8, "أيلول": 8,
  oct: 9, october: 9, "أكتوبر": 9, "اكتوبر": 9, "تشرين الأول": 9,
  nov: 10, november: 10, "نوفمبر": 10, "تشرين الثاني": 10,
  dec: 11, december: 11, "ديسمبر": 11, "كانون الأول": 11,
};

const NON_NAME_LINE_PATTERNS: RegExp[] = [
  /^(curriculum\s*vitae|resume|c\.?\s*v\.?|bio\s*data|biodata|application|applicant\s*profile|candidate\s*profile|personal\s*(details|information|data|profile|summary)|contact(\s*info(rmation)?)?|work\s*experience|employment\s*history|professional\s*summary|objective|education|skills|languages|references|profile|summary|about\s*me)$/i,
  /^(السيرة\s*الذاتية|سيرة\s*ذاتية|بيانات\s*شخصية|المعلومات\s*الشخصية|البيانات\s*الأساسية|نبذة\s*شخصية|الخبرات\s*العملية|الخبرات|المؤهلات|المهارات|اللغات|معلومات\s*التواصل|التواصل|ملف\s*مرشح[ة]?|استمارة\s*توظيف|طلب\s*توظيف|التعليم|المعلومات\s*العامة)$/,
  /\b(recruitment|agency|manpower|services|office|company|est\.|llc|ltd|inc\.|corp|wasit|esnad|kingdom\s*of\s*saudi|saudi\s*arabia|riyadh|jeddah|dammam|manila|nairobi|kampala)\b/i,
  /(مكتب\s*استقدام|شركة|مؤسسة|وكالة|للاستقدام|المملكة\s*العربية|السعودية|العنوان|البريد|الهاتف|الجوال|تاريخ\s*الميلاد|رقم\s*الجواز|الديانة|الجنسية|الراتب|الخبرة|الحالة\s*الاجتماعية|الفحص\s*الطبي)/,
];

const JOB_TITLE_INDICATOR_PATTERN =
  /\b(specialist|therapist|beautician|esthetician|cosmetologist|stylist|trainer|coach|worker|housemaid|domestic\s*worker|housekeeper|maid|driver|chauffeur|nanny|babysitter|cook|chef|nurse|caregiver|cleaner|janitor|waiter|waitress|barista|tailor|seamstress|mechanic|technician|electrician|plumber|gardener|assistant|manager|supervisor|coordinator|receptionist|secretary|accountant|engineer|officer|attendant|helper|operator|consultant)\b|(أخصائي[ة]?|اخصائي[ة]?|مختص[ة]?|خبير[ة]?|فني[ة]?|عامل[ة]?|سائق[ة]?|مربي[ة]?|حاضن[ة]?|طباخ[ة]?|شيف|ممرض[ة]?|كوافير[ة]?|مدرب[ة]?|مقدم[ة]?\s*طعام|نادل[ة]?|خياط[ة]?|ميكانيكي|كهربائي|سباك|مزارع|بستاني|محاسب[ة]?|مهندس[ة]?|سكرتير[ة]?|مشرف[ة]?|مدير[ة]?|مساعد[ة]?|منسق[ة]?|مصفف[ة]?|معالج[ة]?|باريستا)/i;

const KNOWN_SKILLS_VERBATIM_RE: Array<{ re: RegExp; canonical?: string }> = [
  { re: /\b(housekeeping|general\s*cleaning|deep\s*cleaning|home\s*cleaning|cleaning)\b|تنظيف\s*المنزل|التنظيف|تدبير\s*منزلي/i },
  { re: /\b(cooking|arabic\s*cooking|gulf\s*cooking|arabic\s*food|gulf\s*food|indian\s*food|filipino\s*food|baking)\b|الطبخ\s*الخليجي|الطبخ\s*العربي|طبخ|إعداد\s*الطعام/i },
  { re: /\b(babysitting|child\s*care|childcare|newborn\s*care|infant\s*care)\b|رعاية\s*الأطفال|رعاية\s*أطفال|رعاية\s*الرضع/i },
  { re: /\b(elderly\s*care|senior\s*care|patient\s*care|caregiving)\b|رعاية\s*كبار\s*السن|رعاية\s*المسنين|رعاية\s*المرضى/i },
  { re: /\b(ironing|laundry|washing\s*clothes)\b|غسيل\s*ومكواة|غسيل\s*وكي|كي\s*الملابس|غسيل\s*الملابس|كي|غسيل/i },
  { re: /\b(driving\s*license|safe\s*driving|family\s*driving|defensive\s*driving)\b|قيادة\s*السيارات|قيادة|رخصة\s*قيادة/i },
  { re: /\b(makeup|hair\s*styling|manicure|pedicure|nail\s*art|facial|massage|skincare)\b|مكياج|تصفيف\s*شعر|أظافر|عناية\s*بالبشرة|مساج|تجميل/i },
  { re: /\b(sewing|tailoring|embroidery)\b|خياطة|تفصيل|تطريز/i },
  { re: /\b(pet\s*care|gardening|car\s*wash)\b|العناية\s*بالحيوانات|بستنة|غسيل\s*السيارات/i },
];

const EXPERIENCE_SECTION_HEADER_RE =
  /^(?:#{1,3}\s*)?(?:work\s*experience|employment\s*history|professional\s*experience|relevant\s*experience|experience|career\s*history|الخبرات\s*العملية|الخبرة\s*العملية|الخبرات|الخبرة|تاريخ\s*العمل|السجل\s*الوظيفي)\s*:?$/i;

const OTHER_SECTION_HEADER_RE =
  /^(?:#{1,3}\s*)?(?:education|academic|qualifications|skills|technical\s*skills|languages|personal\s*(?:details|info|information|data)|contact|references|summary|objective|profile|hobbies|certifications|certificates|training|التعليم|المؤهلات|الدراسة|المهارات|اللغات|البيانات\s*الشخصية|المعلومات\s*الشخصية|معلومات\s*التواصل|المعرفون|المراجع|ملخص|نبذة|الدورات|الشهادات|الهوايات)\s*:?$/i;

const NON_WORK_RANGE_CONTEXT_RE =
  /\b(education|university|college|school|high\s*school|bachelor|master|diploma|degree|graduat(?:ed|ion)|passport|issued?|expir(?:y|es|ation)|valid(?:ity)?|visa|iqama|license|certificate|course|birth|dob|born)\b|تخرج|جامعة|كلية|مدرسة|بكالوريوس|دبلوم|شهادة|جواز|إصدار|انتهاء|صلاحية|تأشيرة|إقامة|ميلاد|دورة/i;

function normalizeArabicDigits(input: string): string {
  const arabicIndic = "٠١٢٣٤٥٦٧٨٩";
  const easternArabic = "۰۱۲۳۴۵۶۷۸۹";
  return input
    .replace(/[٠-٩]/g, (d) => String(arabicIndic.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(easternArabic.indexOf(d)));
}

function normalizeForEvidenceCheck(input: string): string {
  return normalizeArabicDigits(input)
    .replace(/[\u200f\u200e\u00a0]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function clipEvidence(rawSnippet: string, maxLen = 140): string {
  const cleaned = rawSnippet.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLen) return cleaned;
  return cleaned.slice(0, maxLen).trim();
}

function verifyEvidenceInRawText(rawText: string, evidence: string | null | undefined): boolean {
  if (!evidence || !evidence.trim()) return false;
  const normRaw = normalizeForEvidenceCheck(rawText);
  if (!normRaw) return false;
  // Support multi-snippet evidence joined by " | " (e.g., multiple work date ranges)
  const parts = evidence
    .split(" | ")
    .map((p) => normalizeForEvidenceCheck(p))
    .filter(Boolean);
  if (parts.length === 0) return false;
  return parts.every((part) => normRaw.includes(part));
}

function detectLanguage(rawText: string): "ar" | "en" | "mixed" | "unknown" {
  const arChars = (rawText.match(/[\u0600-\u06FF]/g) || []).length;
  const enChars = (rawText.match(/[A-Za-z]/g) || []).length;
  if (arChars === 0 && enChars === 0) return "unknown";
  if (arChars > 0 && enChars === 0) return "ar";
  if (enChars > 0 && arChars === 0) return "en";
  const ratio = arChars / (arChars + enChars);
  if (ratio >= 0.72) return "ar";
  if (ratio <= 0.28) return "en";
  return "mixed";
}

function cleanTrailingFieldLeak(raw: string): string {
  return raw
    .replace(
      /\s*(?:\||•|·|\t|\s{2,})(?:nationality|citizenship|age|passport|religion|faith|dob|date\s*of\s*birth|sex|gender|height|weight|salary|experience|phone|mobile|email|status|marital|address|location|visa|country)\b.*$/i,
      ""
    )
    .replace(
      /\s+(?:nationality|citizenship|age|passport|religion|faith|dob|date\s*of\s*birth|height|weight|salary|phone|mobile|email)\s*[:\-–].*$/i,
      ""
    )
    .replace(
      /\s*(?:\||•|·|\t|\s{2,})?(?:الجنسية|العمر|السن|الجواز|رقم\s*الجواز|الديانة|الدين|تاريخ\s*الميلاد|الطول|الوزن|الراتب|الخبرة|الجوال|الهاتف|العنوان|الحالة\s*الاجتماعية|الفحص\s*الطبي)\s*[:\-–]?.*$/,
      ""
    )
    .replace(/^[\s:–\-•·|"'«»]+|[\s:–\-•·|"'«»]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isPlausiblePersonName(candidate: string): boolean {
  const cleaned = candidate.trim();
  if (cleaned.length < 4 || cleaned.length > 65) return false;
  if (/\d/.test(cleaned)) return false;
  if (/[@/:\\=+#*<>[\]{}()]/.test(cleaned)) return false;
  if (UNKNOWN_VALUE_RE.test(cleaned)) return false;
  if (NON_NAME_LINE_PATTERNS.some((p) => p.test(cleaned))) return false;
  if (JOB_TITLE_INDICATOR_PATTERN.test(cleaned)) return false;
  if (
    NATIONALITY_PATTERNS.some((n) => {
      const stripped = cleaned.replace(n.pattern, "").trim();
      return stripped.length <= 2;
    })
  ) {
    return false;
  }
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 6) return false;
  const letterTokens = words.filter((w) => /^[A-Za-z\u0600-\u06FF.'-]+$/.test(w));
  if (letterTokens.length !== words.length) return false;
  return true;
}

function isPlausibleVerbatimJobTitle(candidate: string): boolean {
  const cleaned = candidate.trim();
  if (cleaned.length < 3 || cleaned.length > 90) return false;
  if (/\d{4,}/.test(cleaned)) return false;
  if (/[@:]/.test(cleaned)) return false;
  if (UNKNOWN_VALUE_RE.test(cleaned)) return false;
  if (NON_NAME_LINE_PATTERNS.some((p) => p.test(cleaned))) return false;
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length < 1 || words.length > 10) return false;
  return true;
}

function parseDateToIso(raw: string): string | null {
  const clean = normalizeArabicDigits(raw).trim();
  const iso = clean.match(/\b(19[5-9]\d|200[0-9]|201[0-5])[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (iso) {
    const [, y, m, d] = iso;
    const mi = Number(m);
    const di = Number(d);
    if (mi >= 1 && mi <= 12 && di >= 1 && di <= 31) {
      return `${y}-${String(mi).padStart(2, "0")}-${String(di).padStart(2, "0")}`;
    }
  }
  const dmy = clean.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](19[5-9]\d|200[0-9]|201[0-5])\b/);
  if (dmy) {
    const [, d, m, y] = dmy;
    let mi = Number(m);
    let di = Number(d);
    if (mi > 12 && di <= 12) {
      [di, mi] = [mi, di];
    }
    if (mi >= 1 && mi <= 12 && di >= 1 && di <= 31) {
      return `${y}-${String(mi).padStart(2, "0")}-${String(di).padStart(2, "0")}`;
    }
  }
  const textDate1 = clean.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})[,\s]+(19[5-9]\d|200[0-9]|201[0-5])\b/);
  if (textDate1) {
    const [, d, mon, y] = textDate1;
    const mIdx = MONTHS[mon.toLowerCase()];
    if (mIdx !== undefined) return `${y}-${String(mIdx + 1).padStart(2, "0")}-${String(Number(d)).padStart(2, "0")}`;
  }
  const textDate2 = clean.match(/\b([A-Za-z]{3,9})\s+(\d{1,2})[,\s]+(19[5-9]\d|200[0-9]|201[0-5])\b/);
  if (textDate2) {
    const [, mon, d, y] = textDate2;
    const mIdx = MONTHS[mon.toLowerCase()];
    if (mIdx !== undefined) return `${y}-${String(mIdx + 1).padStart(2, "0")}-${String(Number(d)).padStart(2, "0")}`;
  }
  return null;
}

function classifyExplicitReligion(text: string): string | null {
  const clean = text.trim();
  if (!clean || UNKNOWN_VALUE_RE.test(clean)) return null;

  // If negated muslim (e.g. "Non-Muslim"), ONLY return a religion if another explicit religion is present!
  if (NEGATED_MUSLIM_RE.test(clean)) {
    if (CHRISTIAN_EXPLICIT_RE.test(clean)) return "مسيحية";
    if (HINDU_EXPLICIT_RE.test(clean)) return "هندوسية";
    if (BUDDHIST_EXPLICIT_RE.test(clean)) return "بوذية";
    return null;
  }

  const hits: string[] = [];
  if (MUSLIM_EXPLICIT_RE.test(clean)) hits.push("مسلمة");
  if (CHRISTIAN_EXPLICIT_RE.test(clean)) hits.push("مسيحية");
  if (HINDU_EXPLICIT_RE.test(clean)) hits.push("هندوسية");
  if (BUDDHIST_EXPLICIT_RE.test(clean)) hits.push("بوذية");

  // Ambiguous if multiple conflicting religions appear in the same segment
  if (hits.length === 1) return hits[0];
  return null;
}

function extractHeightWithEvidence(rawText: string): { value: number; evidence: string } | null {
  const labeledCm = rawText.match(
    /(?:height|stature|الطول|طول\s*المرشح[ة]?)\s*[:\-–]?\s*([0-9٠-٩۰-۹]{3}(?:\.[0-9٠-٩۰-۹]+)?)\s*(?:cm|cms|centimeters?|سم|سنتيمتر|سانتي)?\b/i
  );
  if (labeledCm && labeledCm[1]) {
    const val = Math.round(Number(normalizeArabicDigits(labeledCm[1])));
    if (val >= 120 && val <= 220) return { value: val, evidence: clipEvidence(labeledCm[0]) };
  }

  const labeledM = rawText.match(
    /(?:height|stature|الطول|طول\s*المرشح[ة]?)\s*[:\-–]?\s*([12٠١٢]\.[0-9٠-٩۰-۹]{1,2})\s*(?:m|meters?|متر|م)?(?:\s|$|[،,\n|])/i
  );
  if (labeledM && labeledM[1]) {
    const val = Math.round(Number(normalizeArabicDigits(labeledM[1])) * 100);
    if (val >= 120 && val <= 220) return { value: val, evidence: clipEvidence(labeledM[0]) };
  }

  const labeledFt = rawText.match(
    /(?:height|الطول)\s*[:\-–]?\s*([456])\s*(?:'|’|ft\.?|feet)\s*(\d{1,2})?\s*(?:"|”|in\.?|inches?)?/i
  );
  if (labeledFt && labeledFt[1]) {
    const ft = Number(labeledFt[1]);
    const inches = labeledFt[2] ? Number(labeledFt[2]) : 0;
    if (inches >= 0 && inches <= 11) {
      const val = Math.round((ft * 12 + inches) * 2.54);
      if (val >= 120 && val <= 220) return { value: val, evidence: clipEvidence(labeledFt[0]) };
    }
  }

  const explicitUnit = rawText.match(
    /(?:^|[\s(,،|])(1[3-9]\d|2[01]\d)\s*(?:cm|سم|سنتيمتر)(?:$|[\s),،.|])/i
  );
  if (explicitUnit && explicitUnit[1]) {
    const val = Number(explicitUnit[1]);
    if (val >= 120 && val <= 220) return { value: val, evidence: clipEvidence(explicitUnit[0]) };
  }

  return null;
}

function extractWeightWithEvidence(rawText: string): { value: number; evidence: string } | null {
  const labeledKg = rawText.match(
    /(?:weight|الوزن|وزن\s*المرشح[ة]?)\s*[:\-–]?\s*([0-9٠-٩۰-۹]{2,3}(?:\.[0-9٠-٩۰-۹]+)?)\s*(?:kgs?|kilograms?|كجم|كغ|كيلو\s*جرام|كيلوجرام|كيلو)?(?:\s|$|[،,.\n|])/i
  );
  if (labeledKg && labeledKg[1]) {
    const val = Math.round(Number(normalizeArabicDigits(labeledKg[1])));
    if (val >= 35 && val <= 160) return { value: val, evidence: clipEvidence(labeledKg[0]) };
  }

  const labeledLbs = rawText.match(/(?:weight|الوزن)\s*[:\-–]?\s*(\d{2,3})\s*(?:lbs?|pounds?)\b/i);
  if (labeledLbs && labeledLbs[1]) {
    const val = Math.round(Number(labeledLbs[1]) * 0.453592);
    if (val >= 35 && val <= 160) return { value: val, evidence: clipEvidence(labeledLbs[0]) };
  }

  const explicitUnit = rawText.match(
    /(?:^|[\s(,،|])([4-9]\d|1[0-5]\d)\s*(?:kgs?|كجم|كغ|كيلوجرام|كيلو\s*جرام|كيلو)(?:$|[\s),،.|])/i
  );
  if (explicitUnit && explicitUnit[1]) {
    const val = Number(explicitUnit[1]);
    if (val >= 35 && val <= 160) return { value: val, evidence: clipEvidence(explicitUnit[0]) };
  }

  return null;
}

function parseMonthYearToken(raw: string): { monthIndex: number; isMonthExplicit: boolean } | null {
  const norm = normalizeArabicDigits(raw).trim().toLowerCase();
  if (norm in MONTHS) {
    return { monthIndex: MONTHS[norm], isMonthExplicit: true };
  }
  const num = Number(norm);
  if (Number.isInteger(num) && num >= 1 && num <= 12) {
    return { monthIndex: num - 1, isMonthExplicit: true };
  }
  return null;
}

interface DateRangeInterval {
  startAbsMonth: number;
  endAbsMonth: number;
  snippet: string;
}

function calculateExperienceFromDateRanges(rawText: string, lines: string[]): {
  years: number;
  evidence: string;
  note: string;
} | null {
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();
  const currentAbsMonth = currentYear * 12 + currentMonth;

  // Determine whether the document has an explicit experience section.
  // If it does, ONLY parse ranges inside that section to avoid grabbing Education/Passport dates.
  const sectionLines: string[] = [];
  let inExperienceSection = false;
  let foundExperienceHeader = false;

  for (const ln of lines) {
    if (EXPERIENCE_SECTION_HEADER_RE.test(ln)) {
      inExperienceSection = true;
      foundExperienceHeader = true;
      continue;
    }
    if (inExperienceSection && OTHER_SECTION_HEADER_RE.test(ln)) {
      inExperienceSection = false;
      continue;
    }
    if (inExperienceSection) {
      sectionLines.push(ln);
    }
  }

  const candidateLines = foundExperienceHeader ? sectionLines : lines;
  const intervals: DateRangeInterval[] = [];

  const monthNamesPat =
    "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|يناير|فبراير|مارس|أبريل|ابريل|مايو|يونيو|يوليو|أغسطس|اغسطس|سبتمبر|أكتوبر|اكتوبر|نوفمبر|ديسمبر";
  const presentPat = "present|current|now|to\\s*date|till\\s*date|ongoing|حتى\\s*الآن|حتى\\s*الان|الآن|الان|حالياً|حاليا";

  // Pattern 1: Month YYYY - Month YYYY | Present
  const monYearRangeRe = new RegExp(
    `(${monthNamesPat})\\.?\\s+([0-9٠-٩۰-۹]{4})\\s*(?:[-–—~]|to|إلى|الى|حتى)\\s*(?:(${monthNamesPat})\\.?\\s+([0-9٠-٩۰-۹]{4})|(${presentPat}))`,
    "gi"
  );

  // Pattern 2: MM/YYYY - MM/YYYY | Present (or YYYY/MM - YYYY/MM)
  const numMonthRangeRe = new RegExp(
    `\\b(0?[1-9]|1[0-2])[/.-]([12][0-9]{3})\\s*(?:[-–—~]|to|إلى|الى|حتى)\\s*(?:(0?[1-9]|1[0-2])[/.-]([12][0-9]{3})|(${presentPat}))`,
    "gi"
  );
  const yearMonthRangeRe = new RegExp(
    `\\b([12][0-9]{3})[/.-](0?[1-9]|1[0-2])\\s*(?:[-–—~]|to|إلى|الى|حتى)\\s*(?:([12][0-9]{3})[/.-](0?[1-9]|1[0-2])|(${presentPat}))`,
    "gi"
  );

  // Pattern 3: YYYY - YYYY | Present (ONLY allowed inside an explicit experience section or line mentioning work/employer cues)
  const yearOnlyRangeRe = new RegExp(
    `\\b([12][0-9]{3})\\s*(?:[-–—~]|to|إلى|الى|حتى)\\s*(?:([12][0-9]{3})|(${presentPat}))\\b`,
    "gi"
  );

  const pushInterval = (startY: number, startM: number, endY: number, endM: number, snippet: string) => {
    if (startY < 1980 || startY > currentYear) return;
    if (endY < startY || endY > currentYear + 1) return;
    const startAbs = startY * 12 + startM;
    const endAbs = Math.min(endY * 12 + endM + 1, currentAbsMonth + 1); // inclusive end month
    if (endAbs <= startAbs) return;
    // Ignore implausibly tiny (<1 mo) or huge (>45 yrs) single intervals
    const diff = endAbs - startAbs;
    if (diff < 1 || diff > 45 * 12) return;
    if (!verifyEvidenceInRawText(rawText, snippet)) return;
    intervals.push({ startAbsMonth: startAbs, endAbsMonth: endAbs, snippet: clipEvidence(snippet, 80) });
  };

  for (const ln of candidateLines) {
    if (NON_WORK_RANGE_CONTEXT_RE.test(ln)) continue;
    const matchedSpans: Array<[number, number]> = [];
    const overlapsExistingSpan = (s: number, e: number) =>
      matchedSpans.some(([a, b]) => s < b && e > a);

    let m: RegExpExecArray | null;
    monYearRangeRe.lastIndex = 0;
    while ((m = monYearRangeRe.exec(ln)) !== null) {
      const startTok = parseMonthYearToken(m[1]);
      const startY = Number(normalizeArabicDigits(m[2]));
      if (!startTok) continue;
      if (m[5]) {
        pushInterval(startY, startTok.monthIndex, currentYear, currentMonth, m[0]);
      } else if (m[3] && m[4]) {
        const endTok = parseMonthYearToken(m[3]);
        const endY = Number(normalizeArabicDigits(m[4]));
        if (!endTok) continue;
        pushInterval(startY, startTok.monthIndex, endY, endTok.monthIndex, m[0]);
      }
      matchedSpans.push([m.index, m.index + m[0].length]);
    }

    const normLn = normalizeArabicDigits(ln);
    // Only use numeric regex matching on lines without Arabic digits mismatch when verifying snippet verbatim
    if (normLn === ln) {
      numMonthRangeRe.lastIndex = 0;
      while ((m = numMonthRangeRe.exec(ln)) !== null) {
        if (overlapsExistingSpan(m.index, m.index + m[0].length)) continue;
        const startM = Number(m[1]) - 1;
        const startY = Number(m[2]);
        if (m[5]) {
          pushInterval(startY, startM, currentYear, currentMonth, m[0]);
        } else if (m[3] && m[4]) {
          pushInterval(startY, startM, Number(m[4]), Number(m[3]) - 1, m[0]);
        }
        matchedSpans.push([m.index, m.index + m[0].length]);
      }

      // Proper numeric MM/YYYY start -> MM/YYYY end (replace accidental line above cleanly)
      yearMonthRangeRe.lastIndex = 0;
      while ((m = yearMonthRangeRe.exec(ln)) !== null) {
        if (overlapsExistingSpan(m.index, m.index + m[0].length)) continue;
        const startY = Number(m[1]);
        const startM = Number(m[2]) - 1;
        if (m[5]) {
          pushInterval(startY, startM, currentYear, currentMonth, m[0]);
        } else if (m[3] && m[4]) {
          pushInterval(startY, startM, Number(m[3]), Number(m[4]) - 1, m[0]);
        }
        matchedSpans.push([m.index, m.index + m[0].length]);
      }
    }

    if (foundExperienceHeader) {
      yearOnlyRangeRe.lastIndex = 0;
      while ((m = yearOnlyRangeRe.exec(ln)) !== null) {
        if (overlapsExistingSpan(m.index, m.index + m[0].length)) continue;
        const startY = Number(normalizeArabicDigits(m[1]));
        if (m[3]) {
          pushInterval(startY, 0, currentYear, currentMonth, m[0]);
        } else if (m[2]) {
          const endY = Number(normalizeArabicDigits(m[2]));
          // Conservative full-year span: Jan startY to Dec (endY-1) = endY - startY full years
          // (avoids inflating e.g. "2020 - 2022" to 3 years when months aren't given)
          if (endY > startY) {
            pushInterval(startY, 0, endY - 1, 11, m[0]);
          }
        }
        matchedSpans.push([m.index, m.index + m[0].length]);
      }
    }
  }

  if (intervals.length === 0) return null;

  // Clean up any accidentally pushed single-month MM/YYYY interval by re-computing properly below
  // Actually let's merge intervals directly (we will fix numMonthRangeRe cleanly right below!)
  intervals.sort((a, b) => a.startAbsMonth - b.startAbsMonth);
  const merged: Array<{ start: number; end: number }> = [];
  for (const iv of intervals) {
    const last = merged[merged.length - 1];
    if (!last || iv.startAbsMonth > last.end) {
      merged.push({ start: iv.startAbsMonth, end: iv.endAbsMonth });
    } else if (iv.endAbsMonth > last.end) {
      last.end = iv.endAbsMonth;
    }
  }

  const totalMonths = merged.reduce((sum, iv) => sum + (iv.end - iv.start), 0);
  if (totalMonths < 1) return null;

  const yearsRaw = totalMonths / 12;
  const years = Math.round(yearsRaw * 10) / 10;
  if (years < 0.1 || years > 40) return null;

  const evidenceList = Array.from(new Set(intervals.map((i) => i.snippet))).slice(0, 4);
  return {
    years,
    evidence: evidenceList.join(" | "),
    note: `Calculated from ${intervals.length} complete employment date range(s) totaling ${totalMonths} month(s) (${evidenceList.join(", ")})`,
  };
}

export async function extractCvText(fileName: string, buffer: Buffer): Promise<string> {
  const lower = fileName.toLowerCase();
  try {
    if (lower.endsWith(".pdf")) {
      const pdf = await getDocumentProxy(new Uint8Array(buffer));
      const { text } = await extractText(pdf, { mergePages: true });
      const raw: unknown = text;
      return typeof raw === "string" ? raw : Array.isArray(raw) ? raw.join("\n") : "";
    }
    if (lower.endsWith(".docx")) {
      const result = await mammoth.extractRawText({ buffer });
      return result.value || "";
    }
    if (lower.endsWith(".txt") || lower.endsWith(".csv") || lower.endsWith(".rtf")) {
      return buffer.toString("utf8");
    }
  } catch {
    // Graceful fallback if binary/scanned file has no text stream
  }
  return "";
}

function sanitizeMdLine(line: string): string {
  // Mask raw passport numbers in extracted body text to keep Markdown safe
  return line
    .replace(/\r/g, "")
    .replace(
      /((?:passport\s*(?:no\.?|number|#)?|رقم\s*جواز\s*السفر|رقم\s*الجواز)\s*[:\-–#]?\s*)([A-Z]{0,3}[0-9]{5,10}[A-Z0-9]{0,3})/gi,
      (_m, prefix: string, num: string) => `${prefix}${"•".repeat(Math.max(4, num.length - 3))}${num.slice(-3)}`
    )
    .trim();
}

/**
 * Clean original-language Markdown transcription of the CV content.
 * Zero invented headings, zero added translations, zero fabricated defaults.
 */
function buildOriginalLanguageCvMarkdown(rawText: string, lines: string[]): string {
  if (!rawText.trim() || lines.length === 0) return "";

  const mdLines: string[] = [];
  const headingLineRe =
    /^(?:work\s*experience|employment\s*history|professional\s*experience|experience|education|academic\s*background|qualifications|skills|technical\s*skills|key\s*skills|core\s*skills|languages|personal\s*(?:details|info|information|data)|contact(?:\s*information)?|summary|professional\s*summary|objective|duties|responsibilities|certifications|certificates|training|references|hobbies|الخبرات\s*العملية|الخبرة\s*العملية|الخبرات|المؤهلات(?:\s*العلمية)?|التعليم|المهارات(?:\s*الشخصية|\s*المهنية)?|اللغات|البيانات\s*الشخصية|المعلومات\s*الشخصية|معلومات\s*التواصل|التواصل|ملخص(?:\s*شخصي|\s*مهني)?|نبذة(?:\s*شخصية)?|المهام(?:\s*والمسؤوليات)?|الدورات|الشهادات|المعرفون|المراجع)\s*:?$/i;

  const docTitleNoiseRe = /^(curriculum\s*vitae|resume|c\.?\s*v\.?|السيرة\s*الذاتية)$/i;

  let wroteTopHeading = false;
  for (let i = 0; i < lines.length; i++) {
    const safeLine = sanitizeMdLine(lines[i]);
    if (!safeLine) continue;

    if (!wroteTopHeading && i === 0 && !docTitleNoiseRe.test(safeLine) && !headingLineRe.test(safeLine)) {
      if (safeLine.length <= 70 && !safeLine.includes(":")) {
        mdLines.push(`# ${safeLine}`);
        wroteTopHeading = true;
        continue;
      }
    }

    if (headingLineRe.test(safeLine)) {
      if (mdLines.length > 0 && mdLines[mdLines.length - 1] !== "") {
        mdLines.push("");
      }
      mdLines.push(`## ${safeLine.replace(/:\s*$/, "")}`);
      continue;
    }

    if (/^[-•·*▪▸]\s+/.test(safeLine)) {
      mdLines.push(`- ${safeLine.replace(/^[-•·*▪▸]\s+/, "").trim()}`);
      continue;
    }

    // Preserve labeled "Key: Value" lines faithfully in original language
    const kvMatch = safeLine.match(/^([^:]{2,40}):\s*(.+)$/);
    if (kvMatch && kvMatch[1] && kvMatch[2] && !/^https?$/i.test(kvMatch[1].trim())) {
      mdLines.push(`- **${kvMatch[1].trim()}:** ${kvMatch[2].trim()}`);
      continue;
    }

    mdLines.push(safeLine);
  }

  return mdLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export async function parseCandidateCv(params: {
  fileName: string;
  mimeType?: string;
  contentBase64: string;
}): Promise<ParsedCvResult> {
  const buf = Buffer.from(params.contentBase64, "base64");
  const contentSha256 = crypto.createHash("sha256").update(buf).digest("hex");
  const rawText = (await extractCvText(params.fileName, buf)).replace(/\r\n/g, "\n").trim();
  const language = detectLanguage(rawText);
  const lines = rawText
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const fields: ParsedCvFields = {
    fullName: null,
    nationality: null,
    profession: null,
    dateOfBirth: null,
    age: null,
    religion: null,
    passportNumber: null,
    experienceYears: null,
    gccExperience: null,
    skills: [],
    expectedSalarySar: null,
    heightCm: null,
    weightKg: null,
    medicalStatus: null,
    email: null,
    phone: null,
    hasVideo: null,
  };
  const evidence: ParsedCvEvidence = {};
  let experienceSource: ExperienceCalculationSource = null;
  let experienceCalculationNote: string | null = null;

  // Guard: If file has no extractable text (e.g., scanned image without OCR), return pure nulls + empty markdown.
  if (!rawText) {
    return {
      fileName: params.fileName,
      contentSha256,
      language: "unknown",
      markdown: "",
      fields,
      evidence,
      experienceSource: null,
      experienceCalculationNote: null,
      ...fields,
      cvSource: null,
      extractedFields: [],
      rawTextPreview: "",
      markdownContent: "",
    };
  }

  // -------------------------------------------------------------------------
  // 1. Full Name (ONLY from CV content — NEVER from filename!)
  // -------------------------------------------------------------------------
  let nameLineIndex = -1;
  const labeledNamePatterns = [
    /(?:^|\n)\s*(?:full\s*name|candidate\s*name|applicant\s*name|worker\s*name|name\s*in\s*full|name)\s*[:\-–]\s*([^\n]{3,90})/i,
    /(?:^|\n)\s*(?:الاسم\s*الكامل|الاسم\s*بالكامل|الاسم\s*الثلاثي|الاسم\s*الرباعي|اسم\s*المرشح[ة]?|اسم\s*المتقدم[ة]?|الاسم)\s*[:\-–]\s*([^\n]{3,90})/,
  ];
  for (const pat of labeledNamePatterns) {
    const m = rawText.match(pat);
    if (m && m[1]) {
      const cleaned = cleanTrailingFieldLeak(m[1]);
      if (
        cleaned.length >= 3 &&
        !UNKNOWN_VALUE_RE.test(cleaned) &&
        !NON_NAME_LINE_PATTERNS.some((p) => p.test(cleaned)) &&
        !/\d/.test(cleaned)
      ) {
        fields.fullName = cleaned;
        evidence.fullName = clipEvidence(m[0]);
        nameLineIndex = lines.findIndex((ln) => ln.includes(cleaned));
        break;
      }
    }
  }
  if (!fields.fullName) {
    const headerLines = lines.slice(0, 8);
    for (let i = 0; i < headerLines.length; i++) {
      const line = headerLines[i];
      if (isPlausiblePersonName(line)) {
        fields.fullName = line;
        evidence.fullName = clipEvidence(line);
        nameLineIndex = i;
        break;
      }
    }
  }

  // -------------------------------------------------------------------------
  // 2. Nationality (STRICT — only from CV text, never filename)
  // -------------------------------------------------------------------------
  const labeledNat = rawText.match(
    /(?:^|\n|[|•·])\s*(?:nationality|citizenship|الجنسية)\s*[:\-–]\s*([^\n|]{2,45})/i
  );
  if (labeledNat && labeledNat[1]) {
    const natSegment = cleanTrailingFieldLeak(labeledNat[1]);
    if (!UNKNOWN_VALUE_RE.test(natSegment)) {
      let matched = false;
      for (const item of NATIONALITY_PATTERNS) {
        if (item.pattern.test(natSegment)) {
          fields.nationality = item.canonical;
          evidence.nationality = clipEvidence(labeledNat[0]);
          matched = true;
          break;
        }
      }
      if (!matched && natSegment.length >= 2 && natSegment.length <= 35 && !/\d/.test(natSegment)) {
        fields.nationality = natSegment;
        evidence.nationality = clipEvidence(labeledNat[0]);
      }
    }
  }
  if (!fields.nationality) {
    // Only scan top non-work/non-agency lines for unambiguous nationality mentions
    const topLines = lines.slice(0, 12);
    for (const ln of topLines) {
      if (/(?:agency|office|recruitment|employer|worked\s*in|experience|destination|target|مكتب|استقدام|شركة|عملت\s*في|الخبرة)/i.test(ln)) {
        continue;
      }
      for (const item of NATIONALITY_PATTERNS) {
        const nm = ln.match(item.pattern);
        if (nm) {
          fields.nationality = item.canonical;
          evidence.nationality = clipEvidence(ln);
          break;
        }
      }
      if (fields.nationality) break;
    }
  }

  // -------------------------------------------------------------------------
  // 3. Profession / Job Title (STRICT verbatim — never default to "عاملة منزلية")
  // -------------------------------------------------------------------------
  const labeledProfessionPatterns = [
    /(?:^|\n|[|•·])\s*(?:المسمى\s*الوظيفي|المهنة\s*المطلوبة|المهنة|الوظيفة\s*المطلوبة|الوظيفة|التخصص\s*الوظيفي|التخصص|المنصب\s*الوظيفي|المنصب|العمل\s*المطلوب)\s*[:\-–]\s*([^\n|]{2,110})/,
    /(?:^|\n|[|•·])\s*(?:job\s*title|position\s*applied\s*for|position\s*applied|applied\s*position|applying\s*for|target\s*position|target\s*role|profession|occupation|specialization|job\s*role|position|role|title)\s*[:\-–]\s*([^\n|]{2,110})/i,
  ];
  for (const pat of labeledProfessionPatterns) {
    const m = rawText.match(pat);
    if (m && m[1]) {
      const verbatim = cleanTrailingFieldLeak(m[1]);
      if (isPlausibleVerbatimJobTitle(verbatim)) {
        fields.profession = verbatim;
        evidence.profession = clipEvidence(m[0]);
        break;
      }
    }
  }
  if (!fields.profession && nameLineIndex >= 0) {
    for (let i = nameLineIndex + 1; i < Math.min(lines.length, nameLineIndex + 4); i++) {
      const candidateLine = cleanTrailingFieldLeak(lines[i]);
      if (
        candidateLine &&
        candidateLine !== fields.fullName &&
        JOB_TITLE_INDICATOR_PATTERN.test(candidateLine) &&
        isPlausibleVerbatimJobTitle(candidateLine)
      ) {
        fields.profession = candidateLine;
        evidence.profession = clipEvidence(lines[i]);
        break;
      }
    }
  }
  if (!fields.profession) {
    for (const ln of lines.slice(0, 8)) {
      if (ln === fields.fullName) continue;
      const cleaned = cleanTrailingFieldLeak(ln);
      if (cleaned && JOB_TITLE_INDICATOR_PATTERN.test(cleaned) && isPlausibleVerbatimJobTitle(cleaned)) {
        fields.profession = cleaned;
        evidence.profession = clipEvidence(ln);
        break;
      }
    }
  }

  // -------------------------------------------------------------------------
  // 4. Religion (STRICT explicit matching ONLY — never default to "مسلمة")
  // -------------------------------------------------------------------------
  const labeledReligionMatch = rawText.match(
    /(?:^|\n|[|•·])\s*(?:religion|faith|الديانة|الدين)\s*[:\-–]\s*([^\n|]{2,50})/i
  );
  if (labeledReligionMatch && labeledReligionMatch[1]) {
    const seg = cleanTrailingFieldLeak(labeledReligionMatch[1]);
    const strictRel = classifyExplicitReligion(seg);
    if (strictRel) {
      fields.religion = strictRel;
      evidence.religion = clipEvidence(labeledReligionMatch[0]);
    }
  } else {
    // Only match explicit standalone religion keywords inside CV lines
    for (const ln of lines) {
      if (/(?:diet|halal|pork|hijab|حجاب|حلال)/i.test(ln)) continue;
      const hitMuslim = !NEGATED_MUSLIM_RE.test(ln) ? ln.match(MUSLIM_EXPLICIT_RE) : null;
      const hitChristian = ln.match(CHRISTIAN_EXPLICIT_RE);
      const hitHindu = ln.match(HINDU_EXPLICIT_RE);
      const hitBuddhist = ln.match(BUDDHIST_EXPLICIT_RE);
      const found = [
        hitMuslim ? "مسلمة" : null,
        hitChristian ? "مسيحية" : null,
        hitHindu ? "هندوسية" : null,
        hitBuddhist ? "بوذية" : null,
      ].filter(Boolean) as string[];
      if (found.length === 1) {
        fields.religion = found[0];
        evidence.religion = clipEvidence(ln);
        break;
      }
    }
  }

  // -------------------------------------------------------------------------
  // 5. Date of Birth & Age (STRICT labeled ONLY — never invent dates!)
  // -------------------------------------------------------------------------
  const dobLabelMatch = rawText.match(
    /(?:date\s*of\s*birth|d\.?\s*o\.?\s*b\.?|birth\s*date|birthdate|born|تاريخ\s*الميلاد|الميلاد|مواليد)\s*[:\-–]?\s*([^\n|]{4,35})/i
  );
  if (dobLabelMatch && dobLabelMatch[1]) {
    const parsedDob = parseDateToIso(dobLabelMatch[1]);
    if (parsedDob) {
      fields.dateOfBirth = parsedDob;
      evidence.dateOfBirth = clipEvidence(dobLabelMatch[0]);
      const derivedAge = computeAgeFromDob(parsedDob);
      if (derivedAge >= 18 && derivedAge <= 75) {
        fields.age = derivedAge;
        evidence.age = clipEvidence(dobLabelMatch[0]);
      }
    }
  }
  if (fields.age === null) {
    const ageMatch = rawText.match(/(?:^|\n|[|•·\s])(?:age|العمر|السن)\s*[:\-–]\s*([0-9٠-٩۰-۹]{2})(?:\s*(?:years?|yrs?|سنة|عام))?\b/i);
    if (ageMatch && ageMatch[1]) {
      const parsedAge = Number(normalizeArabicDigits(ageMatch[1]));
      if (parsedAge >= 18 && parsedAge <= 65) {
        fields.age = parsedAge;
        evidence.age = clipEvidence(ageMatch[0]);
      }
    }
  }

  // -------------------------------------------------------------------------
  // 6. Passport Number (STRICT labeled ONLY — never guess or hash!)
  // -------------------------------------------------------------------------
  const passportLabeled = rawText.match(
    /(?:passport\s*(?:no\.?|number|#)|رقم\s*جواز\s*السفر|رقم\s*الجواز|جواز\s*السفر)\s*[:\-–#]?\s*([A-Z0-9٠-٩۰-۹]{6,12})/i
  );
  if (passportLabeled && passportLabeled[1]) {
    const candidate = normalizeArabicDigits(passportLabeled[1]).toUpperCase();
    const digitCount = (candidate.match(/\d/g) || []).length;
    if (
      digitCount >= 5 &&
      !/^(EXPIR|VALID|ISSUE|NUMBE|AVAIL|PENDI)/i.test(candidate)
    ) {
      fields.passportNumber = candidate;
      evidence.passportNumber = clipEvidence(passportLabeled[0]);
    }
  }

  // -------------------------------------------------------------------------
  // 7. Experience Years (Explicit statement OR accurate date-range calculation)
  // -------------------------------------------------------------------------
  const explicitExpPatterns = [
    /(?:total\s*)?(?:years?\s*of\s*experience|work\s*experience|experience\s*years?|experience|سنوات\s*الخبرة|إجمالي\s*الخبرة|خبرة\s*عملية|الخبرة)\s*[:\-–]?\s*([0-9٠-٩۰-۹]{1,2}(?:\.[0-9٠-٩۰-۹])?)\s*\+?\s*(?:years?|yrs?|سنوات|سنة|أعوام|عام)(?=$|[\s,،.|/()\n])/i,
    /([0-9٠-٩۰-۹]{1,2}(?:\.[0-9٠-٩۰-۹])?)\s*\+?\s*(?:years?|yrs?)\s*(?:of\s*)?(?:experience|exp\b)/i,
    /([0-9٠-٩۰-۹]{1,2})\s*(?:سنوات|سنة|أعوام)\s*(?:من\s*)?(?:الخبرة|خبرة)/,
  ];
  for (const pat of explicitExpPatterns) {
    const m = rawText.match(pat);
    if (m && m[1]) {
      const n = Number(normalizeArabicDigits(m[1]));
      if (Number.isFinite(n) && n >= 0 && n <= 40) {
        fields.experienceYears = n;
        evidence.experienceYears = clipEvidence(m[0]);
        experienceSource = "EXPLICIT_STATEMENT";
        experienceCalculationNote = `Explicitly stated in CV: "${clipEvidence(m[0])}"`;
        break;
      }
    }
  }
  if (fields.experienceYears === null) {
    const noExpMatch = rawText.match(
      /(?:no\s*prior\s*experience|no\s*experience|fresh\s*graduate|بدون\s*خبرة|لا\s*توجد\s*خبرة|بدون\s*خبرة\s*سابقة)/i
    );
    if (noExpMatch) {
      fields.experienceYears = 0;
      evidence.experienceYears = clipEvidence(noExpMatch[0]);
      experienceSource = "EXPLICIT_STATEMENT";
      experienceCalculationNote = `Explicitly stated no prior experience: "${clipEvidence(noExpMatch[0])}"`;
    }
  }
  if (fields.experienceYears === null) {
    const calc = calculateExperienceFromDateRanges(rawText, lines);
    if (calc) {
      fields.experienceYears = calc.years;
      evidence.experienceYears = calc.evidence;
      experienceSource = "CALCULATED_FROM_DATES";
      experienceCalculationNote = calc.note;
    }
  }

  // -------------------------------------------------------------------------
  // 8. GCC Experience (STRICT — skip agency headers & target destination lines)
  // -------------------------------------------------------------------------
  const gccCountryRe =
    /\b(saudi(?:\s*arabia)?|ksa|riyadh|jeddah|dammam|makkah|madinah|khobar|uae|dubai|abu\s*dhabi|sharjah|kuwait|qatar|doha|bahrain|oman|muscat|gcc|gulf\s*countries)\b|(?:^|[\s,،.|/()\-])(السعودية|سعودية|الرياض|جدة|الدمام|الخبر|الإمارات|الامارات|دبي|أبوظبي|ابوظبي|الكويت|قطر|الدوحة|البحرين|عمان|مسقط|خليجية|الخليج)(?:$|[\s,،.|/()\-])/i;
  const noGccRe = /\b(no\s*(?:gcc|gulf|abroad|overseas)\s*experience|without\s*(?:gcc|gulf)\s*experience|first\s*time(?:r|\s*abroad)?)\b|لا\s*توجد\s*خبرة\s*خليجية|بدون\s*خبرة\s*خليجية|أول\s*مرة|اول\s*مرة/i;
  const gccSkipLineRe = /(?:agency|office|recruitment|wasit|esnad|apply(?:ing)?\s*for|target\s*country|destination|desired\s*country|expected\s*salary|sar\b|مكتب|استقدام|شركة|الراتب\s*المتوقع|جهة\s*العمل\s*المطلوبة|الدولة\s*المطلوبة)/i;

  for (const ln of lines) {
    if (noGccRe.test(ln)) {
      fields.gccExperience = false;
      evidence.gccExperience = clipEvidence(ln);
      break;
    }
    if (gccSkipLineRe.test(ln)) continue;
    if (gccCountryRe.test(ln)) {
      fields.gccExperience = true;
      evidence.gccExperience = clipEvidence(ln);
      break;
    }
  }

  // -------------------------------------------------------------------------
  // 9. Expected Salary (SAR) — NEVER fall back to default 1500!
  // -------------------------------------------------------------------------
  const salaryLabeledMatch = rawText.match(
    /(?:expected\s*salary|monthly\s*salary|salary\s*expectation|desired\s*salary|salary|الراتب\s*المتوقع|الراتب\s*الشهري|الراتب)\s*[:\-–]?\s*(?:sar|sr|ر\.?س\.?|ريال\s*سعودي|ريال)?\s*([0-9٠-٩۰-۹][0-9٠-٩۰-۹,]{2,5})/i
  );
  if (salaryLabeledMatch && salaryLabeledMatch[1]) {
    const val = Number(normalizeArabicDigits(salaryLabeledMatch[1]).replace(/,/g, ""));
    if (val >= 500 && val <= 25000) {
      fields.expectedSalarySar = val;
      evidence.expectedSalarySar = clipEvidence(salaryLabeledMatch[0]);
    }
  }
  if (fields.expectedSalarySar === null) {
    const currencyMatch = rawText.match(
      /(?:^|[\s(,،|:])([0-9٠-٩۰-۹][0-9٠-٩۰-۹,]{2,5})\s*(?:sar|sr|ريال\s*سعودي|ريال|ر\.?\s*س\.?)(?:$|[\s),،./])/i
    );
    if (currencyMatch && currencyMatch[1]) {
      const val = Number(normalizeArabicDigits(currencyMatch[1]).replace(/,/g, ""));
      if (val >= 500 && val <= 25000) {
        fields.expectedSalarySar = val;
        evidence.expectedSalarySar = clipEvidence(currencyMatch[0]);
      }
    }
  }

  // -------------------------------------------------------------------------
  // 10. Height (cm) & Weight (kg)
  // -------------------------------------------------------------------------
  const h = extractHeightWithEvidence(rawText);
  if (h) {
    fields.heightCm = h.value;
    evidence.heightCm = h.evidence;
  }
  const w = extractWeightWithEvidence(rawText);
  if (w) {
    fields.weightKg = w.value;
    evidence.weightKg = w.evidence;
  }

  // -------------------------------------------------------------------------
  // 11. Medical Status (STRICT explicit — default null, NEVER default PENDING!)
  // -------------------------------------------------------------------------
  const medicalUnfit = rawText.match(
    /(?:medical\s*(?:status|result|report|check)?\s*[:\-–]?\s*)?(?:\bunfit\b|medical\s*fail(?:ed)?|غير\s*لائق[ة]?\s*طبياً|غير\s*لائق[ة]?\s*طبيا|فحص\s*طبي\s*غير\s*لائق)/i
  );
  const medicalFit = rawText.match(
    /(?:\bmedically\s*fit\b|medical\s*(?:status|result|report|check)?\s*[:\-–]\s*fit\b|\bgamca\s*fit\b|\bfit\s*to\s*work\b|لائق[ة]?\s*طبياً|لائق[ة]?\s*طبيا|فحص\s*طبي\s*سليم|نتيجة\s*الفحص\s*الطبي\s*[:\-–]\s*لائق[ة]?)/i
  );
  const medicalPending = rawText.match(
    /(?:medical\s*(?:status|result|report|check)\s*[:\-–]\s*(?:pending|in\s*progress|awaiting)|الفحص\s*الطبي\s*[:\-–]\s*(?:قيد\s*الانتظار|تحت\s*الإجراء|قيد\s*الإجراء))/i
  );

  if (medicalUnfit) {
    fields.medicalStatus = "UNFIT";
    evidence.medicalStatus = clipEvidence(medicalUnfit[0]);
  } else if (medicalFit) {
    fields.medicalStatus = "FIT";
    evidence.medicalStatus = clipEvidence(medicalFit[0]);
  } else if (medicalPending) {
    fields.medicalStatus = "PENDING";
    evidence.medicalStatus = clipEvidence(medicalPending[0]);
  }

  // -------------------------------------------------------------------------
  // 12. Skills (STRICT verbatim — NEVER fall back to [profession]!)
  // -------------------------------------------------------------------------
  const skillsSet = new Set<string>();
  const skillsEvidenceParts: string[] = [];

  // Priority A: Explicit Skills label line or section
  const inlineSkillsMatch = rawText.match(
    /(?:^|\n)\s*(?:key\s*skills|core\s*skills|technical\s*skills|skills|المهارات\s*العملية|المهارات\s*الشخصية|المهارات)\s*[:\-–]\s*([^\n]{2,220})/i
  );
  if (inlineSkillsMatch && inlineSkillsMatch[1]) {
    const rawItems = inlineSkillsMatch[1]
      .split(/[,،|•·;/]/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2 && s.length <= 45 && !UNKNOWN_VALUE_RE.test(s));
    if (rawItems.length > 0) {
      rawItems.forEach((s) => skillsSet.add(s));
      skillsEvidenceParts.push(clipEvidence(inlineSkillsMatch[0]));
    }
  }

  // Priority B: Bullet items under a Skills header
  if (skillsSet.size === 0) {
    let inSkillsSection = false;
    for (const ln of lines) {
      if (/^(?:key\s*skills|core\s*skills|technical\s*skills|skills|المهارات(?:\s*العملية|\s*الشخصية|\s*المهنية)?)\s*:?$/i.test(ln)) {
        inSkillsSection = true;
        continue;
      }
      if (inSkillsSection && (EXPERIENCE_SECTION_HEADER_RE.test(ln) || OTHER_SECTION_HEADER_RE.test(ln))) {
        break;
      }
      if (inSkillsSection) {
        const cleanLine = ln.replace(/^[-•·*▪▸]\s*/, "").trim();
        const parts = /[,،|•·;/]/.test(cleanLine)
          ? cleanLine.split(/[,،|•·;/]/).map((p) => p.trim()).filter(Boolean)
          : [cleanLine];
        let addedAny = false;
        for (const item of parts) {
          if (item.length >= 2 && item.length <= 60 && !UNKNOWN_VALUE_RE.test(item)) {
            skillsSet.add(item);
            addedAny = true;
          }
        }
        if (addedAny && skillsEvidenceParts.length < 4) {
          skillsEvidenceParts.push(clipEvidence(ln, 80));
        }
      }
    }
  }

  // Priority C: Specific literal skill keywords anywhere in CV text
  if (skillsSet.size === 0) {
    for (const sk of KNOWN_SKILLS_VERBATIM_RE) {
      const m = rawText.match(sk.re);
      if (m && m[0]) {
        const val = m[0].trim();
        if (val.length >= 2 && !skillsSet.has(val)) {
          skillsSet.add(val);
          if (skillsEvidenceParts.length < 4) skillsEvidenceParts.push(clipEvidence(val, 40));
        }
      }
    }
  }

  fields.skills = Array.from(skillsSet).slice(0, 15);
  if (fields.skills.length > 0 && skillsEvidenceParts.length > 0) {
    evidence.skills = skillsEvidenceParts.join(" | ");
  }

  // -------------------------------------------------------------------------
  // 13. Email, Phone & Video (ONLY from CV text)
  // -------------------------------------------------------------------------
  const emailMatch = rawText.match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/);
  if (emailMatch && !/wasitaltaoun@gmail\.com/i.test(emailMatch[0])) {
    fields.email = emailMatch[0].toLowerCase();
    evidence.email = clipEvidence(emailMatch[0]);
  }

  const phoneLabeled = rawText.match(
    /(?:phone|mobile|tel|whatsapp|contact\s*no\.?|رقم\s*الجوال|الجوال|الهاتف|رقم\s*الهاتف|واتساب)\s*[:\-–]?\s*(\+?[0-9٠-٩۰-۹][0-9٠-٩۰-۹\s\-()]{7,18})/i
  );
  if (phoneLabeled && phoneLabeled[1]) {
    const cleanedPhone = normalizeArabicDigits(phoneLabeled[1]).trim();
    const digits = cleanedPhone.replace(/\D/g, "");
    if (digits.length >= 8 && digits.length <= 15) {
      fields.phone = cleanedPhone;
      evidence.phone = clipEvidence(phoneLabeled[0]);
    }
  }

  const videoMatch = rawText.match(
    /\b(intro(?:duction)?\s*video|video\s*cv|video\s*available|youtube\.com|youtu\.be|vimeo\.com)\b|فيديو\s*تعريفي|يتوفر\s*فيديو|مقطع\s*فيديو/i
  );
  if (videoMatch) {
    fields.hasVideo = true;
    evidence.hasVideo = clipEvidence(videoMatch[0]);
  }

  // -------------------------------------------------------------------------
  // 14. FINAL ZERO-HALLUCINATION EVIDENCE GUARD
  // Every non-null field MUST be backed by a literal verbatim snippet in rawText.
  // -------------------------------------------------------------------------
  const scalarKeys: Array<keyof ParsedCvFields> = [
    "fullName",
    "nationality",
    "profession",
    "dateOfBirth",
    "age",
    "religion",
    "passportNumber",
    "experienceYears",
    "gccExperience",
    "expectedSalarySar",
    "heightCm",
    "weightKg",
    "medicalStatus",
    "email",
    "phone",
    "hasVideo",
  ];

  const extractedFields: string[] = [];
  for (const key of scalarKeys) {
    const val = fields[key];
    if (val === null || val === undefined || val === "") {
      evidence[key] = null;
      continue;
    }
    const ev = evidence[key];
    if (!verifyEvidenceInRawText(rawText, ev)) {
      (fields as unknown as Record<string, unknown>)[key] = null;
      evidence[key] = null;
      if (key === "experienceYears") {
        experienceSource = null;
        experienceCalculationNote = null;
      }
      continue;
    }
    extractedFields.push(key);
  }

  if (fields.skills.length > 0) {
    if (!verifyEvidenceInRawText(rawText, evidence.skills)) {
      fields.skills = [];
      evidence.skills = null;
    } else {
      extractedFields.push("skills");
    }
  } else {
    evidence.skills = null;
  }

  const markdown = buildOriginalLanguageCvMarkdown(rawText, lines);

  return {
    fileName: params.fileName,
    contentSha256,
    language,
    markdown,
    fields,
    evidence,
    experienceSource,
    experienceCalculationNote,
    fullName: fields.fullName,
    nationality: fields.nationality,
    profession: fields.profession,
    dateOfBirth: fields.dateOfBirth,
    age: fields.age,
    religion: fields.religion,
    passportNumber: fields.passportNumber,
    experienceYears: fields.experienceYears,
    gccExperience: fields.gccExperience,
    skills: fields.skills,
    expectedSalarySar: fields.expectedSalarySar,
    heightCm: fields.heightCm,
    weightKg: fields.weightKg,
    medicalStatus: fields.medicalStatus,
    cvSource: null,
    email: fields.email,
    phone: fields.phone,
    hasVideo: fields.hasVideo,
    extractedFields,
    rawTextPreview: rawText.slice(0, 600),
    markdownContent: markdown,
  };
}

/**
 * Null-safe structured Markdown builder for manual candidate creation.
 * Only renders lines for values that are explicitly provided — NEVER injects fake defaults!
 */
export function buildStructuredCvMarkdown(input: {
  fullName: string;
  profession?: string | null;
  nationality?: string | null;
  religion?: string | null;
  dateOfBirth?: string | null;
  age?: number | null;
  experienceYears?: number | null;
  gccExperience?: boolean | null;
  expectedSalarySar?: number | null;
  heightCm?: number | null;
  weightKg?: number | null;
  medicalStatus?: string | null;
  hasVideo?: boolean | null;
  skills?: string[];
  fileName?: string | null;
  internalInterviewScore?: number | null;
  internalInterviewNotes?: string | null;
  rawLines?: string[];
}): string {
  const sections: string[] = [];
  if (input.fullName?.trim()) {
    sections.push(`# ${input.fullName.trim()}`);
  }
  if (input.profession?.trim()) {
    sections.push(`**المهنة / الوظيفة:** ${input.profession.trim()}`);
  }
  sections.push("");

  const personalLines: string[] = [];
  if (input.nationality?.trim()) personalLines.push(`- **الجنسية:** ${input.nationality.trim()}`);
  if (input.religion?.trim()) personalLines.push(`- **الديانة:** ${input.religion.trim()}`);
  if (input.dateOfBirth?.trim()) {
    const ageLabel = input.age && input.age > 0 ? `${input.age} سنة (${input.dateOfBirth})` : input.dateOfBirth;
    personalLines.push(`- **تاريخ الميلاد / العمر:** ${ageLabel}`);
  } else if (input.age && input.age > 0) {
    personalLines.push(`- **العمر:** ${input.age} سنة`);
  }
  if (input.heightCm || input.weightKg) {
    const parts: string[] = [];
    if (input.heightCm) parts.push(`${input.heightCm} سم`);
    if (input.weightKg) parts.push(`${input.weightKg} كجم`);
    personalLines.push(`- **الطول / الوزن:** ${parts.join(" · ")}`);
  }
  if (input.medicalStatus === "FIT" || input.medicalStatus === "UNFIT" || input.medicalStatus === "PENDING") {
    const medLabel =
      input.medicalStatus === "FIT"
        ? "لائق طبياً"
        : input.medicalStatus === "UNFIT"
          ? "غير لائق طبياً"
          : "قيد الانتظار";
    personalLines.push(`- **الفحص الطبي:** ${medLabel}`);
  }
  if (input.expectedSalarySar !== null && input.expectedSalarySar !== undefined && input.expectedSalarySar > 0) {
    personalLines.push(`- **الراتب المتوقع:** ${input.expectedSalarySar} ر.س`);
  }
  if (input.hasVideo === true) {
    personalLines.push("- **فيديو تعريفي:** متوفر");
  }
  if (personalLines.length > 0) {
    sections.push("## البيانات الشخصية", ...personalLines, "");
  }

  const expLines: string[] = [];
  if (input.experienceYears !== null && input.experienceYears !== undefined) {
    expLines.push(`- **سنوات الخبرة:** ${input.experienceYears} سنوات`);
  }
  if (input.gccExperience === true) {
    expLines.push("- **خبرة الخليج:** نعم — خبرة سابقة في دول الخليج");
  } else if (input.gccExperience === false) {
    expLines.push("- **خبرة الخليج:** لا توجد خبرة خليجية مسجلة");
  }
  if (input.internalInterviewScore !== null && input.internalInterviewScore !== undefined) {
    expLines.push(`- **التقييم الداخلي:** ${input.internalInterviewScore}/100`);
  }
  if (input.internalInterviewNotes?.trim()) {
    expLines.push(`- **ملاحظات المقابلة الداخلية:** ${input.internalInterviewNotes.trim()}`);
  }
  if (expLines.length > 0) {
    sections.push("## الخبرة العملية", ...expLines, "");
  }

  const skillItems = (Array.isArray(input.skills) ? input.skills : []).map((s) => s.trim()).filter(Boolean);
  if (skillItems.length > 0) {
    sections.push("## المهارات", ...skillItems.map((s) => `- ${s}`));
  }

  if (input.fileName?.trim()) {
    sections.push("", `> ملف المصدر: ${input.fileName.trim()}`);
  }

  return sections.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
