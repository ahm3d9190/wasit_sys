import crypto from "crypto";
import { extractText, getDocumentProxy } from "unpdf";
import mammoth from "mammoth";
import { computeAgeFromDob } from "./engine.ts";
import type { ParsedCvResult } from "../src/shared/types.ts";

const NATIONALITY_PATTERNS: Array<{ pattern: RegExp; canonical: string }> = [
  { pattern: /\b(philippines?|filipin[oa]|pinoy|manila|cebu|davao)\b|الفلبين|فلبيني|فلبينية/i, canonical: "الفلبين" },
  { pattern: /\b(kenyan?|nairobi|mombasa)\b|كينيا|كيني|كينية/i, canonical: "كينيا" },
  { pattern: /\b(ugandan?|kampala)\b|أوغندا|اوغندا|أوغندي|أوغندية/i, canonical: "أوغندا" },
  { pattern: /\b(ethiopian?|addis\s*ababa)\b|إثيوبيا|اثيوبيا|إثيوبي|إثيوبية/i, canonical: "إثيوبيا" },
  { pattern: /\b(indian?|mumbai|delhi|kerala|hyderabad)\b|الهند|هندي|هندية/i, canonical: "الهند" },
  { pattern: /\b(bangladesh[i]?|dhaka|chittagong)\b|بنغلاديش|بنجلاديش|بنغلاديشي/i, canonical: "بنغلاديش" },
  { pattern: /\b(pakistani?|lahore|karachi|islamabad)\b|باكستان|باكستاني/i, canonical: "باكستان" },
  { pattern: /\b(sri\s*lankan?|colombo)\b|سريلانكا|سيريلانكا/i, canonical: "سريلانكا" },
  { pattern: /\b(indonesian?|jakarta|java|bandung)\b|إندونيسيا|اندونيسيا/i, canonical: "إندونيسيا" },
  { pattern: /\b(nepal[ei]?|kathmandu)\b|نيبال|نيبالي/i, canonical: "نيبال" },
  { pattern: /\b(egyptian?|cairo|alexandria)\b|مصر|مصري|مصرية/i, canonical: "مصر" },
  { pattern: /\b(moroccan?|casablanca|rabat)\b|المغرب|مغربي|مغربية/i, canonical: "المغرب" },
  { pattern: /\b(tunisian?|tunis)\b|تونس|تونسي|تونسية/i, canonical: "تونس" },
  { pattern: /\b(jordanian?|amman)\b|الأردن|الاردن|أردني|أردنية/i, canonical: "الأردن" },
  { pattern: /\b(lebanese|beirut)\b|لبنان|لبناني|لبنانية/i, canonical: "لبنان" },
  { pattern: /\b(syrian?|damascus)\b|سوريا|سوري|سورية/i, canonical: "سوريا" },
  { pattern: /\b(sudanese|khartoum)\b|السودان|سوداني/i, canonical: "السودان" },
  { pattern: /\b(yemeni|sanaa|aden)\b|اليمن|يمني/i, canonical: "اليمن" },
  { pattern: /\b(ghanaian?|accra)\b|غانا|غاني/i, canonical: "غانا" },
  { pattern: /\b(burundi|bujumbura)\b|بوروندي/i, canonical: "بوروندي" },
  { pattern: /\b(vietnam(?:ese)?|hanoi|ho\s*chi\s*minh)\b|فيتنام|فيتنامي|فيتنامية/i, canonical: "فيتنام" },
];

// Fallback profession patterns used ONLY when no explicit verbatim job title is found in the CV
const PROFESSION_FALLBACK_PATTERNS: Array<{ pattern: RegExp; canonical: string; defaultSalary: number }> = [
  { pattern: /\b(house\s*maid|domestic\s*worker|housekeeper|housekeeping|maid)\b|عاملة\s*منزلية|خادمة|تدبير\s*منزلي/i, canonical: "عاملة منزلية", defaultSalary: 1500 },
  { pattern: /\b(private\s*driver|family\s*driver|chauffeur|driver)\b|سائق\s*خاص|سائق/i, canonical: "سائق خاص", defaultSalary: 1800 },
  { pattern: /\b(nanny|babysitter|child\s*care|childcare)\b|مربية\s*أطفال|حاضنة/i, canonical: "مربية أطفال", defaultSalary: 1700 },
  { pattern: /\b(chef|cook|kitchen\s*helper|culinary)\b|طباخة|طباخ|شيف/i, canonical: "طباخة منزلية", defaultSalary: 1800 },
  { pattern: /\b(nurse|nursing|caregiver|elderly\s*care|home\s*care)\b|ممرضة|مقدم\s*رعاية|رعاية\s*كبار/i, canonical: "ممرضة منزلية", defaultSalary: 2500 },
  { pattern: /\b(beautician|hair\s*stylist|salon|nail\s*technician|manicurist|makeup|cosmetologist|fitness\s*trainer|esthetician)\b|أخصائية\s*تجميل|كوافيرة|تجميل|لياقة/i, canonical: "أخصائية تجميل", defaultSalary: 2200 },
  { pattern: /\b(barista|coffee\s*maker)\b|باريستا/i, canonical: "باريستا", defaultSalary: 2000 },
  { pattern: /\b(waiter|waitress|server|steward|hospitality)\b|مقدم\s*طعام|نادل|ضيافة/i, canonical: "مقدم طعام", defaultSalary: 1800 },
  { pattern: /\b(cleaner|janitor|cleaning\s*worker)\b|عامل\s*نظافة|عاملة\s*نظافة/i, canonical: "عامل نظافة", defaultSalary: 1400 },
  { pattern: /\b(tailor|seamstress|dressmaker)\b|خياط|خياطة/i, canonical: "خياط", defaultSalary: 1900 },
  { pattern: /\b(electrician|plumber|technician|mechanic|maintenance)\b|فني\s*صيانة|كهربائي|سباك/i, canonical: "فني صيانة", defaultSalary: 2200 },
  { pattern: /\b(gardener|farmer|agriculture)\b|مزارع|بستاني/i, canonical: "مزارع", defaultSalary: 1500 },
];

const RELIGION_PATTERNS: Array<{ pattern: RegExp; canonical: string }> = [
  { pattern: /\b(muslim|islam|islamic)\b|مسلمة|مسلم|الإسلام/i, canonical: "مسلمة" },
  { pattern: /\b(christian|catholic|protestant|orthodox|roman\s*catholic|born\s*again)\b|مسيحية|مسيحي|المسيحية/i, canonical: "مسيحية" },
  { pattern: /\b(hindu|hinduism)\b|هندوسية|هندوسي/i, canonical: "هندوسية" },
  { pattern: /\b(buddhist|buddhism)\b|بوذية|بوذي/i, canonical: "بوذية" },
];

const SKILL_KEYWORDS: Array<{ pattern: RegExp; labelAr: string }> = [
  { pattern: /\b(clean(ing)?|housekeeping)\b|تنظيف/i, labelAr: "تنظيف وتدبير منزلي" },
  { pattern: /\b(cook(ing)?|kitchen|arabic\s*food|gulf\s*food)\b|طبخ/i, labelAr: "طبخ وإعداد الطعام" },
  { pattern: /\b(babysit|child\s*care|children|kids|nanny)\b|رعاية\s*أطفال/i, labelAr: "رعاية أطفال" },
  { pattern: /\b(elderly|senior\s*care|patient\s*care|caregiving)\b|رعاية\s*كبار/i, labelAr: "رعاية كبار السن" },
  { pattern: /\b(iron(ing)?|laundry|washing)\b|كي|غسيل/i, labelAr: "غسيل وكي الملابس" },
  { pattern: /\b(driv(ing|er)|license)\b|قيادة|رخصة/i, labelAr: "قيادة السيارات" },
  { pattern: /\b(english|arabic)\b|إنجليزية|عربية/i, labelAr: "تواصل باللغتين" },
  { pattern: /\b(makeup|hair|nails|manicure|pedicure|facial|massage|skincare|beauty)\b|مكياج|شعر|أظافر|تجميل|بشرة/i, labelAr: "تجميل وعناية" },
  { pattern: /\b(fitness|pilates|yoga|aerobics|gym|personal\s*training)\b|لياقة|تمارين|رياضة/i, labelAr: "لياقة بدنية" },
  { pattern: /\b(sewing|tailoring|embroidery)\b|خياطة/i, labelAr: "خياطة وتفصيل" },
];

const MONTHS: Record<string, string> = {
  jan: "01", january: "01",
  feb: "02", february: "02",
  mar: "03", march: "03",
  apr: "04", april: "04",
  may: "05",
  jun: "06", june: "06",
  jul: "07", july: "07",
  aug: "08", august: "08",
  sep: "09", sept: "09", september: "09",
  oct: "10", october: "10",
  nov: "11", november: "11",
  dec: "12", december: "12",
};

const NON_NAME_LINE_PATTERNS: RegExp[] = [
  /^(curriculum\s*vitae|resume|c\.?\s*v\.?|bio\s*data|biodata|application|applicant\s*profile|candidate\s*profile|personal\s*(details|information|data|profile|summary)|contact(\s*info(rmation)?)?|work\s*experience|professional\s*summary|objective|education|skills|languages|references|profile|summary|about\s*me)$/i,
  /^(السيرة\s*الذاتية|سيرة\s*ذاتية|بيانات\s*شخصية|المعلومات\s*الشخصية|البيانات\s*الأساسية|نبذة\s*شخصية|الخبرات\s*العملية|المؤهلات|المهارات|اللغات|معلومات\s*التواصل|التواصل|ملف\s*مرشح[ة]?|استمارة\s*توظيف|طلب\s*توظيف)$/,
  /\b(recruitment|agency|manpower|services|office|company|est\.|llc|ltd|inc\.|corp|wasit|esnad|kingdom\s*of\s*saudi|saudi\s*arabia|riyadh|jeddah|dammam|manila|nairobi|kampala)\b/i,
  /(مكتب\s*استقدام|شركة|مؤسسة|وكالة|للاستقدام|المملكة\s*العربية|السعودية|العنوان|البريد|الهاتف|الجوال|تاريخ\s*الميلاد|رقم\s*الجواز)/,
];

const JOB_TITLE_INDICATOR_PATTERN =
  /\b(specialist|therapist|beautician|esthetician|cosmetologist|stylist|trainer|coach|worker|housemaid|maid|driver|chauffeur|nanny|babysitter|cook|chef|nurse|caregiver|cleaner|janitor|waiter|waitress|barista|tailor|seamstress|mechanic|technician|electrician|plumber|gardener|assistant|manager|supervisor|coordinator|receptionist|secretary|accountant|engineer|officer|attendant|helper|operator|consultant)\b|(أخصائي[ة]?|اخصائي[ة]?|مختص[ة]?|خبير[ة]?|فني[ة]?|عامل[ة]?|سائق|مربي[ة]?|حاضن[ة]?|طباخ[ة]?|شيف|ممرض[ة]?|كوافير[ة]?|مدرب[ة]?|مقدم[ة]?\s*طعام|نادل[ة]?|خياط[ة]?|ميكانيكي|كهربائي|سباك|مزارع|بستاني|محاسب[ة]?|مهندس[ة]?|سكرتير[ة]?|مشرف[ة]?|مدير[ة]?|مساعد[ة]?|منسق[ة]?|مصفف[ة]?|معالج[ة]?|باريستا)/i;

function normalizeArabicDigits(input: string): string {
  const arabicIndic = "٠١٢٣٤٥٦٧٨٩";
  const easternArabic = "۰۱۲۳۴۵۶۷۸۹";
  return input
    .replace(/[٠-٩]/g, (d) => String(arabicIndic.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(easternArabic.indexOf(d)));
}

function cleanTrailingFieldLeak(raw: string): string {
  return raw
    .replace(
      /\s*(?:\||•|·|\t|\s{2,})(?:nationality|age|passport|religion|dob|date\s*of\s*birth|sex|gender|height|weight|salary|experience|phone|mobile|email|status|marital|address|location|visa|country)\b.*$/i,
      ""
    )
    .replace(
      /\s+(?:nationality|age|passport|religion|dob|date\s*of\s*birth|height|weight|salary|phone|mobile|email)\s*[:\-–].*$/i,
      ""
    )
    .replace(
      /\s*(?:\||•|·|\t|\s{2,})?(?:الجنسية|العمر|السن|الجواز|رقم\s*الجواز|الديانة|تاريخ\s*الميلاد|الطول|الوزن|الراتب|الخبرة|الجوال|الهاتف|العنوان|الحالة\s*الاجتماعية)\s*[:\-–]?.*$/,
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
  if (NON_NAME_LINE_PATTERNS.some((p) => p.test(cleaned))) return false;
  if (JOB_TITLE_INDICATOR_PATTERN.test(cleaned)) return false;
  // Reject lines that are just a nationality name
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
  // Every token should contain letters (Latin or Arabic)
  const letterTokens = words.filter((w) => /[A-Za-z\u0600-\u06FF]/.test(w));
  if (letterTokens.length !== words.length) return false;
  return true;
}

function isPlausibleVerbatimJobTitle(candidate: string): boolean {
  const cleaned = candidate.trim();
  if (cleaned.length < 3 || cleaned.length > 90) return false;
  if (/\d{4,}/.test(cleaned)) return false;
  if (/[@:]/.test(cleaned)) return false;
  if (NON_NAME_LINE_PATTERNS.some((p) => p.test(cleaned))) return false;
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length < 1 || words.length > 10) return false;
  return true;
}

function cleanNameFromFilename(fileName: string): string {
  const base = fileName
    .replace(/\.[^.]+$/, "")
    .replace(/\b(cv|resume|biodata|bio\s*data|profile|candidate|passport|new|final|updated|copy|20\d\d)\b/gi, " ")
    .replace(/[_\-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (base.length >= 3 && !/^\d+$/.test(base)) {
    return base;
  }
  return "مرشح جديد";
}

function parseDateToIso(raw: string): string | null {
  const clean = normalizeArabicDigits(raw).trim();
  const iso = clean.match(/\b(19[5-9]\d|200[0-9])[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (iso) {
    const [, y, m, d] = iso;
    const mi = Number(m);
    const di = Number(d);
    if (mi >= 1 && mi <= 12 && di >= 1 && di <= 31) {
      return `${y}-${String(mi).padStart(2, "0")}-${String(di).padStart(2, "0")}`;
    }
  }
  const dmy = clean.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](19[5-9]\d|200[0-9])\b/);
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
  const textDate1 = clean.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})[,\s]+(19[5-9]\d|200[0-9])\b/);
  if (textDate1) {
    const [, d, mon, y] = textDate1;
    const m = MONTHS[mon.toLowerCase()];
    if (m) return `${y}-${m}-${String(Number(d)).padStart(2, "0")}`;
  }
  const textDate2 = clean.match(/\b([A-Za-z]{3,9})\s+(\d{1,2})[,\s]+(19[5-9]\d|200[0-9])\b/);
  if (textDate2) {
    const [, mon, d, y] = textDate2;
    const m = MONTHS[mon.toLowerCase()];
    if (m) return `${y}-${m}-${String(Number(d)).padStart(2, "0")}`;
  }
  return null;
}

function extractHeightCm(normalizedText: string): number | null {
  // 1. Labeled in centimeters (Arabic & English): "الطول: 165 سم" / "Height: 165 cm" / "Height - 165"
  const labeledCm = normalizedText.match(
    /(?:height|stature|الطول|طول\s*المرشح[ة]?)\s*[:\-–]?\s*(\d{3}(?:\.\d+)?)\s*(?:cm|cms|centimeters?|سم|سنتيمتر|سانتي)?\b/i
  );
  if (labeledCm && labeledCm[1]) {
    const val = Math.round(Number(labeledCm[1]));
    if (val >= 120 && val <= 220) return val;
  }

  // 2. Labeled in meters: "Height: 1.65 m" / "الطول: 1.65 متر"
  const labeledM = normalizedText.match(
    /(?:height|stature|الطول|طول\s*المرشح[ة]?)\s*[:\-–]?\s*([12]\.\d{1,2})\s*(?:m|meters?|متر|م)?(?:\s|$|[،,\n])/i
  );
  if (labeledM && labeledM[1]) {
    const val = Math.round(Number(labeledM[1]) * 100);
    if (val >= 120 && val <= 220) return val;
  }

  // 3. Labeled in feet/inches: "Height: 5'5"" / "Height: 5 ft 4 in"
  const labeledFt = normalizedText.match(
    /(?:height|الطول)\s*[:\-–]?\s*([456])\s*(?:'|’|ft\.?|feet)\s*(\d{1,2})?\s*(?:"|”|in\.?|inches?)?/i
  );
  if (labeledFt && labeledFt[1]) {
    const ft = Number(labeledFt[1]);
    const inches = labeledFt[2] ? Number(labeledFt[2]) : 0;
    if (inches >= 0 && inches <= 11) {
      const val = Math.round((ft * 12 + inches) * 2.54);
      if (val >= 120 && val <= 220) return val;
    }
  }

  // 4. Unlabeled explicit unit: "164 cm" or "164 سم"
  const explicitUnit = normalizedText.match(/(?:^|[\s(,،|])(1[3-9]\d|2[01]\d)\s*(?:cm|سم|سنتيمتر)(?:$|[\s),،.|])/i);
  if (explicitUnit && explicitUnit[1]) {
    const val = Number(explicitUnit[1]);
    if (val >= 120 && val <= 220) return val;
  }

  return null;
}

function extractWeightKg(normalizedText: string): number | null {
  // 1. Labeled in kg (Arabic & English): "الوزن: 58 كجم" / "Weight: 58 kg" / "Weight: 58"
  const labeledKg = normalizedText.match(
    /(?:weight|الوزن|وزن\s*المرشح[ة]?)\s*[:\-–]?\s*(\d{2,3}(?:\.\d+)?)\s*(?:kgs?|kilograms?|كجم|كغ|كيلو\s*جرام|كيلوجرام|كيلو)?(?:\s|$|[،,.\n])/i
  );
  if (labeledKg && labeledKg[1]) {
    const val = Math.round(Number(labeledKg[1]));
    if (val >= 35 && val <= 160) return val;
  }

  // 2. Labeled in pounds: "Weight: 128 lbs"
  const labeledLbs = normalizedText.match(
    /(?:weight|الوزن)\s*[:\-–]?\s*(\d{2,3})\s*(?:lbs?|pounds?)\b/i
  );
  if (labeledLbs && labeledLbs[1]) {
    const val = Math.round(Number(labeledLbs[1]) * 0.453592);
    if (val >= 35 && val <= 160) return val;
  }

  // 3. Unlabeled explicit unit: "58 kg" / "58 كجم" / "58 كيلو"
  const explicitUnit = normalizedText.match(
    /(?:^|[\s(,،|])([4-9]\d|1[0-5]\d)\s*(?:kgs?|كجم|كغ|كيلوجرام|كيلو\s*جرام|كيلو)(?:$|[\s),،.|])/i
  );
  if (explicitUnit && explicitUnit[1]) {
    const val = Number(explicitUnit[1]);
    if (val >= 35 && val <= 160) return val;
  }

  return null;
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

export async function parseCandidateCv(params: {
  fileName: string;
  mimeType?: string;
  contentBase64: string;
}): Promise<ParsedCvResult> {
  const buf = Buffer.from(params.contentBase64, "base64");
  const contentSha256 = crypto.createHash("sha256").update(buf).digest("hex");
  const rawText = (await extractCvText(params.fileName, buf)).replace(/\r\n/g, "\n").trim();
  const normalizedText = normalizeArabicDigits(rawText);
  const combinedText = `${normalizedText}\n${params.fileName}`;
  const lines = rawText
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const extractedFields: string[] = [];

  // -------------------------------------------------------------------------
  // 1. Smart Header-Focused Candidate Full Name Extraction (AR & EN)
  // -------------------------------------------------------------------------
  let fullName = "";
  let nameLineIndex = -1;

  // Priority A: Explicit name label (searched on top portion first, then full text)
  const labeledNamePatterns = [
    /(?:^|\n)\s*(?:full\s*name|candidate\s*name|applicant\s*name|worker\s*name|name\s*in\s*full|name)\s*[:\-–]\s*([^\n]{3,90})/i,
    /(?:^|\n)\s*(?:الاسم\s*الكامل|الاسم\s*بالكامل|الاسم\s*الثلاثي|الاسم\s*الرباعي|اسم\s*المرشح[ة]?|اسم\s*المتقدم[ة]?|الاسم)\s*[:\-–]\s*([^\n]{3,90})/,
  ];
  for (const pat of labeledNamePatterns) {
    const m = rawText.match(pat);
    if (m && m[1]) {
      const cleaned = cleanTrailingFieldLeak(m[1]);
      if (cleaned.length >= 3 && !NON_NAME_LINE_PATTERNS.some((p) => p.test(cleaned)) && !/\d/.test(cleaned)) {
        fullName = cleaned;
        extractedFields.push("fullName");
        nameLineIndex = lines.findIndex((ln) => ln.includes(cleaned));
        break;
      }
    }
  }

  // Priority B: Top-of-page header lines (first 10 lines)
  if (!fullName) {
    const headerLines = lines.slice(0, 10);
    for (let i = 0; i < headerLines.length; i++) {
      const line = headerLines[i];
      if (isPlausiblePersonName(line)) {
        fullName = line;
        nameLineIndex = i;
        extractedFields.push("fullName");
        break;
      }
    }
  }

  if (!fullName) {
    fullName = cleanNameFromFilename(params.fileName);
  }

  // -------------------------------------------------------------------------
  // 2. Nationality (AR & EN)
  // -------------------------------------------------------------------------
  let nationality = "الفلبين";
  const labeledNat = rawText.match(/(?:nationality|citizenship|الجنسية|البلد)\s*[:\-–]\s*([^\n|]{2,45})/i);
  let matchedNat = false;
  if (labeledNat && labeledNat[1]) {
    const natSegment = cleanTrailingFieldLeak(labeledNat[1]);
    for (const item of NATIONALITY_PATTERNS) {
      if (item.pattern.test(natSegment)) {
        nationality = item.canonical;
        extractedFields.push("nationality");
        matchedNat = true;
        break;
      }
    }
    if (!matchedNat && natSegment.length >= 2 && natSegment.length <= 35 && !/\d/.test(natSegment)) {
      nationality = natSegment;
      extractedFields.push("nationality");
      matchedNat = true;
    }
  }
  if (!matchedNat) {
    for (const item of NATIONALITY_PATTERNS) {
      if (item.pattern.test(combinedText)) {
        nationality = item.canonical;
        extractedFields.push("nationality");
        break;
      }
    }
  }

  // -------------------------------------------------------------------------
  // 3. STRICT VERBATIM Job Title / Profession Extraction (Never Paraphrased!)
  // -------------------------------------------------------------------------
  let profession = "";
  let defaultSalary = 1500;

  // Priority A: Explicit Arabic or English job-title label -> extract EXACT verbatim wording
  const labeledProfessionPatterns = [
    /(?:^|\n)\s*(?:المسمى\s*الوظيفي|المهنة\s*المطلوبة|المهنة|الوظيفة\s*المطلوبة|الوظيفة|التخصص\s*الوظيفي|التخصص|المنصب\s*الوظيفي|المنصب|العمل\s*المطلوب)\s*[:\-–]\s*([^\n]{2,110})/,
    /(?:^|\n)\s*(?:job\s*title|position\s*applied\s*for|position\s*applied|applied\s*position|applying\s*for|target\s*position|target\s*role|profession|occupation|specialization|job\s*role|position|role|title)\s*[:\-–]\s*([^\n]{2,110})/i,
  ];
  for (const pat of labeledProfessionPatterns) {
    const m = rawText.match(pat);
    if (m && m[1]) {
      const verbatim = cleanTrailingFieldLeak(m[1]);
      if (isPlausibleVerbatimJobTitle(verbatim)) {
        profession = verbatim;
        extractedFields.push("profession");
        break;
      }
    }
  }

  // Priority B: Header subtitle right beneath the candidate name (e.g., Line 1: Full Name, Line 2: "أخصائية تجميل ولياقة")
  if (!profession && nameLineIndex >= 0) {
    for (let i = nameLineIndex + 1; i < Math.min(lines.length, nameLineIndex + 4); i++) {
      const candidateLine = cleanTrailingFieldLeak(lines[i]);
      if (
        candidateLine &&
        candidateLine !== fullName &&
        JOB_TITLE_INDICATOR_PATTERN.test(candidateLine) &&
        isPlausibleVerbatimJobTitle(candidateLine)
      ) {
        profession = candidateLine;
        extractedFields.push("profession");
        break;
      }
    }
  }

  // Priority C: Any standalone job-title headline in the top 10 lines
  if (!profession) {
    for (const ln of lines.slice(0, 10)) {
      if (ln === fullName) continue;
      const cleaned = cleanTrailingFieldLeak(ln);
      if (cleaned && JOB_TITLE_INDICATOR_PATTERN.test(cleaned) && isPlausibleVerbatimJobTitle(cleaned)) {
        profession = cleaned;
        extractedFields.push("profession");
        break;
      }
    }
  }

  // Determine default salary estimate from profession/text WITHOUT altering the verbatim profession
  const salaryContext = profession ? `${profession}\n${combinedText}` : combinedText;
  for (const item of PROFESSION_FALLBACK_PATTERNS) {
    if (item.pattern.test(salaryContext)) {
      defaultSalary = item.defaultSalary;
      if (!profession) {
        profession = item.canonical;
        extractedFields.push("profession");
      }
      break;
    }
  }
  if (!profession) {
    profession = "عاملة منزلية";
  }

  // -------------------------------------------------------------------------
  // 4. Religion
  // -------------------------------------------------------------------------
  let religion = "مسلمة";
  for (const item of RELIGION_PATTERNS) {
    if (item.pattern.test(combinedText)) {
      religion = item.canonical;
      extractedFields.push("religion");
      break;
    }
  }

  // -------------------------------------------------------------------------
  // 5. Date of Birth & Age
  // -------------------------------------------------------------------------
  let dateOfBirth = "";
  const dobLabelMatch = normalizedText.match(
    /(?:date\s*of\s*birth|d\.?\s*o\.?\s*b\.?|birth\s*date|born|تاريخ\s*الميلاد|الميلاد)\s*[:\-–]?\s*([^\n]{6,35})/i
  );
  if (dobLabelMatch) {
    const parsedDob = parseDateToIso(dobLabelMatch[1]);
    if (parsedDob) {
      dateOfBirth = parsedDob;
      extractedFields.push("dateOfBirth");
    }
  }
  if (!dateOfBirth) {
    const anyDob = parseDateToIso(normalizedText);
    if (anyDob) {
      dateOfBirth = anyDob;
      extractedFields.push("dateOfBirth");
    }
  }
  if (!dateOfBirth) {
    const ageMatch = normalizedText.match(/(?:age|العمر|السن)\s*[:\-–]?\s*(\d{2})\b/i);
    if (ageMatch) {
      const parsedAge = Number(ageMatch[1]);
      if (parsedAge >= 18 && parsedAge <= 60) {
        const year = new Date().getFullYear() - parsedAge;
        dateOfBirth = `${year}-06-15`;
        extractedFields.push("dateOfBirth");
      }
    }
  }
  if (!dateOfBirth) {
    dateOfBirth = `${new Date().getFullYear() - 29}-05-15`;
  }
  const age = computeAgeFromDob(dateOfBirth);

  // -------------------------------------------------------------------------
  // 6. Passport Number
  // -------------------------------------------------------------------------
  let passportNumber = "";
  const passportLabeled = normalizedText.match(
    /(?:passport\s*(?:no\.?|number|#)?|رقم\s*جواز\s*السفر|رقم\s*الجواز|جواز\s*السفر)\s*[:\-–#]?\s*([A-Z]{0,3}[0-9]{5,10}[A-Z0-9]{0,3})/i
  );
  if (passportLabeled && passportLabeled[1]) {
    passportNumber = passportLabeled[1].toUpperCase();
    extractedFields.push("passportNumber");
  } else {
    const genericPassport = normalizedText.match(/\b([A-Z]{1,2}[0-9]{6,9}[A-Z]?)\b/);
    if (genericPassport && genericPassport[1]) {
      passportNumber = genericPassport[1].toUpperCase();
      extractedFields.push("passportNumber");
    }
  }
  if (!passportNumber) {
    passportNumber = `P${contentSha256.slice(0, 8).toUpperCase()}`;
  }

  // -------------------------------------------------------------------------
  // 7. Experience Years & GCC Experience
  // -------------------------------------------------------------------------
  let experienceYears = 2;
  const expMatch =
    normalizedText.match(
      /(?:experience|work\s*experience|years\s*of\s*experience|خبرة|سنوات\s*الخبرة)\s*[:\-–]?\s*(\d{1,2})\s*(?:years?|yrs?|سنوات|سنة)?/i
    ) ||
    normalizedText.match(/(\d{1,2})\s*\+?\s*(?:years?|yrs?)\s*(?:of\s*)?(?:experience|exp)/i) ||
    normalizedText.match(/(\d{1,2})\s*(?:سنوات|سنة)\s*(?:من\s*)?(?:الخبرة|خبرة)/);
  if (expMatch && expMatch[1]) {
    const n = Number(expMatch[1]);
    if (n >= 0 && n <= 35) {
      experienceYears = n;
      extractedFields.push("experienceYears");
    }
  }

  const gccExperience = /\b(saudi|ksa|riyadh|jeddah|dammam|makkah|madinah|uae|dubai|abu\s*dhabi|kuwait|qatar|doha|bahrain|oman|muscat|gcc|gulf)\b|السعودية|الرياض|جدة|الدمام|الإمارات|دبي|الكويت|قطر|البحرين|عمان|خليجية|الخليج/i.test(
    combinedText
  );
  if (gccExperience) extractedFields.push("gccExperience");

  // -------------------------------------------------------------------------
  // 8. Expected Salary (SAR)
  // -------------------------------------------------------------------------
  let expectedSalarySar = defaultSalary;
  const salaryMatch =
    normalizedText.match(
      /(?:salary|expected\s*salary|monthly\s*salary|الراتب\s*المتوقع|الراتب\s*الشهري|الراتب)\s*[:\-–]?\s*(?:sar|sr|ر\.?س\.?|ريال)?\s*([0-9][0-9,]{2,5})/i
    ) || normalizedText.match(/([1-9][0-9]{2,4})\s*(?:sar|sr|ريال|ر\.س)/i);
  if (salaryMatch && salaryMatch[1]) {
    const val = Number(salaryMatch[1].replace(/,/g, ""));
    if (val >= 500 && val <= 25000) {
      expectedSalarySar = val;
      extractedFields.push("expectedSalarySar");
    }
  }

  // -------------------------------------------------------------------------
  // 9. Height (cm) & Weight (kg) — Arabic & English Units
  // -------------------------------------------------------------------------
  const heightCm = extractHeightCm(normalizedText);
  if (heightCm !== null) extractedFields.push("heightCm");

  const weightKg = extractWeightKg(normalizedText);
  if (weightKg !== null) extractedFields.push("weightKg");

  // -------------------------------------------------------------------------
  // 10. Skills
  // -------------------------------------------------------------------------
  const skills: string[] = [];
  for (const sk of SKILL_KEYWORDS) {
    if (sk.pattern.test(combinedText)) {
      skills.push(sk.labelAr);
    }
  }
  if (skills.length > 0) extractedFields.push("skills");

  // -------------------------------------------------------------------------
  // 11. Medical Status & Intro Video Detection
  // -------------------------------------------------------------------------
  let medicalStatus: "FIT" | "PENDING" | "UNFIT" = "PENDING";
  if (/\b(unfit|medical\s*fail(ed)?)\b|غير\s*لائق/i.test(rawText)) {
    medicalStatus = "UNFIT";
    extractedFields.push("medicalStatus");
  } else if (
    /\b(medically\s*fit|medical\s*[:\-]?\s*fit|gamca\s*fit|fit\s*to\s*work)\b|لائق[ة]?\s*طبياً|فحص\s*طبي\s*سليم/i.test(
      rawText
    )
  ) {
    medicalStatus = "FIT";
    extractedFields.push("medicalStatus");
  }

  const hasVideo = /\b(intro\s*video|video\s*cv|video\s*available|youtube|vimeo)\b|فيديو\s*تعريفي|يتوفر\s*فيديو|مقطع\s*فيديو/i.test(
    combinedText
  );
  if (hasVideo) extractedFields.push("hasVideo");

  const finalSkills = skills.length > 0 ? skills : [profession];

  // -------------------------------------------------------------------------
  // 12. Structured Markdown Conversion (Preserving Headings, Bio, Experience & Skills)
  // -------------------------------------------------------------------------
  const markdownContent = buildStructuredCvMarkdown({
    fullName,
    profession,
    nationality,
    religion,
    dateOfBirth,
    age,
    experienceYears,
    gccExperience,
    expectedSalarySar,
    heightCm,
    weightKg,
    medicalStatus,
    hasVideo,
    skills: finalSkills,
    fileName: params.fileName,
    rawLines: lines,
  });

  const emailMatch = rawText.match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/);
  const extractedEmail =
    emailMatch && !/wasitaltaoun@gmail\.com/i.test(emailMatch[0]) ? emailMatch[0].toLowerCase() : null;

  return {
    fileName: params.fileName,
    contentSha256,
    fullName,
    nationality,
    profession,
    dateOfBirth,
    age,
    religion,
    passportNumber,
    experienceYears,
    gccExperience,
    skills: finalSkills,
    expectedSalarySar,
    heightCm,
    weightKg,
    medicalStatus,
    cvSource: "استيراد سيرة ذاتية تلقائي",
    email: extractedEmail,
    hasVideo,
    extractedFields,
    rawTextPreview: rawText.slice(0, 600),
    markdownContent,
  };
}

function sanitizeMdLine(line: string): string {
  // Mask raw passport numbers if they appear in extracted body text to keep Markdown safe
  return line
    .replace(/\r/g, "")
    .replace(
      /((?:passport\s*(?:no\.?|number|#)?|رقم\s*جواز\s*السفر|رقم\s*الجواز)\s*[:\-–#]?\s*)([A-Z]{0,3}[0-9]{5,10}[A-Z0-9]{0,3})/gi,
      (_m, prefix: string, num: string) => `${prefix}${"•".repeat(Math.max(4, num.length - 3))}${num.slice(-3)}`
    )
    .trim();
}

export function buildStructuredCvMarkdown(input: {
  fullName: string;
  profession: string;
  nationality: string;
  religion: string;
  dateOfBirth: string;
  age: number;
  experienceYears: number;
  gccExperience: boolean;
  expectedSalarySar?: number | null;
  heightCm: number | null;
  weightKg: number | null;
  medicalStatus?: string;
  hasVideo?: boolean;
  skills: string[];
  fileName?: string | null;
  internalInterviewScore?: number | null;
  internalInterviewNotes?: string | null;
  rawLines?: string[];
}): string {
  const sections: string[] = [];
  sections.push(`# ${input.fullName}`);
  sections.push(`**المهنة / الوظيفة:** ${input.profession}`);
  sections.push("");

  sections.push("## البيانات الشخصية");
  sections.push(`- **الجنسية:** ${input.nationality}`);
  sections.push(`- **الديانة:** ${input.religion}`);
  sections.push(`- **العمر:** ${input.age} سنة (${input.dateOfBirth})`);
  if (input.heightCm !== null || input.weightKg !== null) {
    sections.push(
      `- **الطول / الوزن:** ${input.heightCm ? `${input.heightCm} سم` : "غير محدد"} · ${
        input.weightKg ? `${input.weightKg} كجم` : "غير محدد"
      }`
    );
  }
  const medLabel =
    input.medicalStatus === "FIT"
      ? "لائق طبياً"
      : input.medicalStatus === "UNFIT"
        ? "غير لائق طبياً"
        : "قيد الانتظار";
  sections.push(`- **الفحص الطبي:** ${medLabel}`);
  if (input.expectedSalarySar !== null && input.expectedSalarySar !== undefined) {
    sections.push(`- **الراتب المتوقع:** ${input.expectedSalarySar} ر.س`);
  }
  if (input.hasVideo) {
    sections.push("- **فيديو تعريفي:** متوفر");
  }
  sections.push("");

  sections.push("## الخبرة العملية");
  sections.push(`- **سنوات الخبرة:** ${input.experienceYears} سنوات`);
  sections.push(`- **خبرة الخليج:** ${input.gccExperience ? "نعم — خبرة سابقة في دول الخليج" : "لا توجد خبرة خليجية مسجلة"}`);
  if (input.internalInterviewScore !== null && input.internalInterviewScore !== undefined) {
    sections.push(`- **التقييم الداخلي:** ${input.internalInterviewScore}/100`);
  }
  if (input.internalInterviewNotes) {
    sections.push(`- **ملاحظات المقابلة الداخلية:** ${input.internalInterviewNotes}`);
  }
  sections.push("");

  sections.push("## المهارات");
  for (const skill of (Array.isArray(input.skills) ? input.skills : []).filter(Boolean)) {
    sections.push(`- ${skill}`);
  }

  const rawLines = (input.rawLines || [])
    .map((l) => sanitizeMdLine(l))
    .filter((l) => l.length >= 3 && l.length <= 240);

  if (rawLines.length > 0) {
    // Group extracted lines cleanly under a structured CV details section, preserving headings
    sections.push("");
    sections.push("## تفاصيل السيرة الذاتية المستخرجة");
    const headingRe =
      /^(work\s*experience|employment\s*history|experience|education|qualifications|skills|languages|personal\s*(?:details|info|information)|summary|objective|duties|responsibilities|الخبرات\s*العملية|الخبرات|المؤهلات|التعليم|المهارات|اللغات|البيانات\s*الشخصية|ملخص|المهام)\s*:?$/i;

    const seen = new Set<string>();
    let count = 0;
    for (const ln of rawLines) {
      if (count >= 45) break;
      const key = ln.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      if (headingRe.test(ln)) {
        sections.push("");
        sections.push(`### ${ln.replace(/:$/, "")}`);
      } else {
        sections.push(`- ${ln}`);
      }
      count++;
    }
  }

  if (input.fileName) {
    sections.push("");
    sections.push(`> ملف المصدر المفرّغ: ${input.fileName}`);
  }

  return sections.join("\n").trim();
}

