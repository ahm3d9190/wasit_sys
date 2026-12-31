import type {
  RecruitmentRequest,
  RequestLinkedCandidate,
  RequestStatus,
} from "../shared/types.ts";

export interface EnrichedRequest extends RecruitmentRequest {
  customerCode?: string;
  customerName: string;
  customerPhone: string;
  customerPhoneMasked?: boolean;
  customerType: "INDIVIDUAL" | "COMPANY";
  customerCity?: string;
  customerConsentNotifications?: boolean;
  assignedUserName: string;
  availableMatchCount: number;
  lineItemMatchCounts: Record<string, number>;
  linkedCandidatesByLineItem: Record<string, RequestLinkedCandidate[]>;
}

export type SmartPresetKey =
  | "hasRemaining"
  | "readyToMatch"
  | "corporateMultiLine"
  | "overdueFollowUp";

export type SmartChipKind =
  | "status"
  | "clientType"
  | "profession"
  | "nationality"
  | "city"
  | "staff"
  | "code"
  | "preset"
  | "keyword";

export interface SmartFilterChip {
  id: string;
  kind: SmartChipKind;
  value: string;
  labelAr: string;
  labelEn: string;
}

export interface RequestTotals {
  orq: number;
  cq: number;
  erq: number;
  aaq: number;
  ipq: number;
  dhq: number;
  ruq: number;
}

export function computeRequestTotals(req: RecruitmentRequest): RequestTotals {
  return req.lineItems.reduce(
    (acc, li) => {
      acc.orq += li.quantities.orq;
      acc.cq += li.quantities.cq;
      acc.erq += li.quantities.erq;
      acc.aaq += li.quantities.aaq;
      acc.ipq += li.quantities.ipq;
      acc.dhq += li.quantities.dhq;
      acc.ruq += li.quantities.ruq;
      return acc;
    },
    { orq: 0, cq: 0, erq: 0, aaq: 0, ipq: 0, dhq: 0, ruq: 0 }
  );
}

/**
 * Computes age in days from jobOrderDate (if parseable) or createdAt,
 * and determines whether an open/in-progress request exceeds SLA follow-up threshold.
 */
export function getRequestSlaStatus(req: RecruitmentRequest): {
  ageDays: number;
  isOverdue: boolean;
  thresholdDays: number;
} {
  if (req.status === "COMPLETED" || req.status === "CANCELLED") {
    return { ageDays: 0, isOverdue: false, thresholdDays: 14 };
  }
  const refDateRaw = req.jobOrderDate || req.createdAt;
  const parsed = new Date(refDateRaw);
  const created = new Date(req.createdAt);
  const validDate = !Number.isNaN(parsed.getTime()) ? parsed : created;
  const diffMs = Math.max(0, Date.now() - validDate.getTime());
  const ageDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  const thresholdDays = req.priority === "URGENT" ? 5 : req.priority === "HIGH" ? 10 : 14;
  return {
    ageDays,
    isOverdue: ageDays >= thresholdDays,
    thresholdDays,
  };
}

export function normalizeArabicSearch(input: string | null | undefined): string {
  return (input || "")
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[^\p{L}\p{N}\s\-+]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const STATUS_SYNONYMS: Array<{
  status: RequestStatus;
  ar: string;
  en: string;
  patterns: string[];
}> = [
  {
    status: "OPEN",
    ar: "الحالة: مفتوح",
    en: "Status: Open",
    patterns: ["مفتوحه", "مفتوح", "جديده", "جديد", "open"],
  },
  {
    status: "IN_PROGRESS",
    ar: "الحالة: قيد التنفيذ",
    en: "Status: In Progress",
    patterns: ["قيد التنفيذ", "قيد الاجراء", "تحت الاجراء", "شغاله", "جاري", "in progress"],
  },
  {
    status: "PARTIALLY_FULFILLED",
    ar: "الحالة: مكتمل جزئياً",
    en: "Status: Partially Fulfilled",
    patterns: ["مكتمل جزئيا", "جزئيا", "جزئي", "partially fulfilled"],
  },
  {
    status: "COMPLETED",
    ar: "الحالة: مكتمل",
    en: "Status: Completed",
    patterns: ["مكتمله", "مكتمل", "منجزه", "منجز", "تم التسليم", "completed"],
  },
  {
    status: "CANCELLED",
    ar: "الحالة: ملغي",
    en: "Status: Cancelled",
    patterns: ["ملغيه", "ملغي", "ملغاه", "ملغى", "cancelled", "canceled"],
  },
];

const NATIONALITY_SYNONYMS: Array<{
  canonical: string;
  ar: string;
  en: string;
  patterns: string[];
}> = [
  { canonical: "الفلبين", ar: "الفلبين", en: "Philippines", patterns: ["الفلبين", "فلبينيه", "فلبيني", "فلبين", "philippines", "filipino"] },
  { canonical: "إندونيسيا", ar: "إندونيسيا", en: "Indonesia", patterns: ["اندونيسيا", "اندونيسيه", "اندونيسي", "indonesia"] },
  { canonical: "أوغندا", ar: "أوغندا", en: "Uganda", patterns: ["اوغندا", "اوغنديه", "اوغندي", "uganda"] },
  { canonical: "كينيا", ar: "كينيا", en: "Kenya", patterns: ["كينيا", "كينيه", "كيني", "kenya"] },
  { canonical: "إثيوبيا", ar: "إثيوبيا", en: "Ethiopia", patterns: ["اثيوبيا", "اثيوبية", "اثيوبيه", "اثيوبي", "ethiopia"] },
  { canonical: "بنغلاديش", ar: "بنغلاديش", en: "Bangladesh", patterns: ["بنغلاديش", "بنجلاديش", "بنغلاديشي", "bangladesh"] },
  { canonical: "باكستان", ar: "باكستان", en: "Pakistan", patterns: ["باكستان", "باكستاني", "باكستانيه", "pakistan"] },
  { canonical: "الهند", ar: "الهند", en: "India", patterns: ["الهند", "هندي", "هنديه", "india"] },
  { canonical: "سريلانكا", ar: "سريلانكا", en: "Sri Lanka", patterns: ["سريلانكا", "سيريلانكا", "سريلانكيه", "sri lanka"] },
  { canonical: "نيبال", ar: "نيبال", en: "Nepal", patterns: ["نيبال", "نيبالي", "نيباليه", "nepal"] },
  { canonical: "فيتنام", ar: "فيتنام", en: "Vietnam", patterns: ["فيتنام", "فيتناميه", "vietnam"] },
];

const PROFESSION_SYNONYMS: Array<{
  canonical: string;
  ar: string;
  en: string;
  patterns: string[];
}> = [
  { canonical: "سائق خاص", ar: "سائق خاص", en: "Private Driver", patterns: ["سائق خاص", "سواق خاص", "سائق", "سواق", "private driver", "driver"] },
  { canonical: "عاملة منزلية", ar: "عاملة منزلية", en: "Domestic Worker", patterns: ["عامله منزليه", "خادمه منزليه", "خادمه", "شغاله", "domestic worker", "housemaid", "maid"] },
  { canonical: "عامل منزلي", ar: "عامل منزلي", en: "Male Domestic Worker", patterns: ["عامل منزلي", "male domestic"] },
  { canonical: "طاهية منزلية", ar: "طاهية / طباخ", en: "Home Cook", patterns: ["طاهيه منزليه", "طباخه منزليه", "طباخ منزلي", "طباخه", "طباخ", "طاهيه", "cook", "chef"] },
  { canonical: "مربية أطفال", ar: "مربية أطفال", en: "Nanny", patterns: ["مربيه اطفال", "حاضنه اطفال", "مربيه", "nanny", "babysitter"] },
  { canonical: "ممرضة رعاية منزلية", ar: "ممرضة منزلية", en: "Home Nurse", patterns: ["ممرضه رعايه منزليه", "ممرضه منزليه", "ممرض منزلي", "ممرضه", "nurse"] },
  { canonical: "عامل نظافة", ar: "عامل نظافة", en: "Cleaner", patterns: ["عامل نظافه", "عامله نظافه", "نظافه", "cleaner"] },
  { canonical: "مقدم طعام", ar: "مقدم طعام", en: "Waiter / Server", patterns: ["مقدم طعام", "مقدمه طعام", "waiter", "server"] },
  { canonical: "أخصائية عناية بالأظافر", ar: "أخصائية أظافر", en: "Nail Care", patterns: ["عنايه بالاظافر", "اظافر", "nail care"] },
  { canonical: "أخصائية مساج", ar: "أخصائية مساج", en: "Massage Specialist", patterns: ["اخصائيه مساج", "مساج", "massage"] },
  { canonical: "أخصائية تجميل", ar: "أخصائية تجميل", en: "Beauty Specialist", patterns: ["اخصائيه تجميل", "تجميل", "beauty", "beautician"] },
  { canonical: "عامل تعبئة وتغليف", ar: "تعبئة وتغليف", en: "Packing Worker", patterns: ["تعبئه وتغليف", "تعبئه", "تغليف", "packing", "packaging"] },
  { canonical: "ميكانيكي سيارات", ar: "ميكانيكي سيارات", en: "Auto Mechanic", patterns: ["ميكانيكي سيارات", "ميكانيكي", "mechanic"] },
];

const CITY_SYNONYMS: Array<{
  canonical: string;
  ar: string;
  en: string;
  patterns: string[];
}> = [
  { canonical: "الرياض", ar: "الرياض", en: "Riyadh", patterns: ["الرياض", "رياض", "riyadh"] },
  { canonical: "جدة", ar: "جدة", en: "Jeddah", patterns: ["جده", "جدة", "jeddah"] },
  { canonical: "مكة", ar: "مكة", en: "Makkah", patterns: ["مكه المكرمه", "مكه", "makkah", "mecca"] },
  { canonical: "المدينة", ar: "المدينة", en: "Madinah", patterns: ["المدينه المنوره", "المدينه", "madinah", "medina"] },
  { canonical: "الدمام", ar: "الدمام", en: "Dammam", patterns: ["الدمام", "دمام", "dammam"] },
  { canonical: "الخبر", ar: "الخبر", en: "Khobar", patterns: ["الخبر", "خبر", "khobar"] },
  { canonical: "الطائف", ar: "الطائف", en: "Taif", patterns: ["الطائف", "طائف", "taif"] },
  { canonical: "أبها", ar: "أبها", en: "Abha", patterns: ["ابها", "abha"] },
  { canonical: "تبوك", ar: "تبوك", en: "Tabuk", patterns: ["تبوك", "tabuk"] },
  { canonical: "القصيم", ar: "القصيم", en: "Qassim", patterns: ["القصيم", "بريده", "qassim"] },
  { canonical: "الأحساء", ar: "الأحساء", en: "Al-Ahsa", patterns: ["الاحساء", "احساء", "ahsa"] },
  { canonical: "ينبع", ar: "ينبع", en: "Yanbu", patterns: ["ينبع", "yanbu"] },
  { canonical: "جازان", ar: "جازان", en: "Jazan", patterns: ["جازان", "جيزان", "jazan"] },
];

const STOP_WORDS = new Set([
  "طلبات",
  "طلب",
  "الطلبات",
  "من",
  "في",
  "على",
  "عن",
  "الي",
  "الى",
  "لدي",
  "لدى",
  "مع",
  "بها",
  "فيها",
  "التي",
  "اللي",
  "اريد",
  "اعرض",
  "عرض",
  "ابحث",
  "بحث",
  "جميع",
  "كل",
  "requests",
  "request",
  "with",
  "from",
  "in",
  "for",
  "show",
  "all",
]);

function consumePhrase(text: string, phrase: string): { matched: boolean; rest: string } {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(^|\\s)${escaped}(?=\\s|$)`, "gi");
  if (!re.test(text)) return { matched: false, rest: text };
  const rest = text.replace(re, " ").replace(/\s+/g, " ").trim();
  return { matched: true, rest };
}

/**
 * Deterministic Natural Arabic & English query parser.
 * Converts phrases like:
 * - "طلبات مفتوحة سائق خاص" -> [Status: OPEN, Profession: سائق خاص]
 * - "طلبات شركات الرياض" -> [Client Type: COMPANY, City: الرياض]
 * - "طلبات بها متبقي من الفلبين" -> [Preset: hasRemaining, Nationality: الفلبين]
 * - "طلبات نورة الغامدي" -> [Staff/Client: نورة الغامدي]
 */
export function parseNaturalRequestQuery(
  rawQuery: string,
  context: {
    staffNames: string[];
    customerNames: string[];
    extraProfessions: string[];
    extraNationalities: string[];
    extraCities: string[];
  }
): SmartFilterChip[] {
  const chips: SmartFilterChip[] = [];
  const seen = new Set<string>();
  const addChip = (chip: Omit<SmartFilterChip, "id">) => {
    const key = `${chip.kind}:${normalizeArabicSearch(chip.value)}`;
    if (seen.has(key)) return;
    seen.add(key);
    chips.push({ ...chip, id: key });
  };

  let remaining = normalizeArabicSearch(rawQuery);
  if (!remaining) return [];

  // 1. Request codes (REQ-...)
  const codeMatches = rawQuery.match(/REQ-[\w-]+/gi);
  if (codeMatches) {
    for (const c of codeMatches) {
      addChip({ kind: "code", value: c.toUpperCase(), labelAr: `رمز: ${c.toUpperCase()}`, labelEn: `Code: ${c.toUpperCase()}` });
      remaining = consumePhrase(remaining, normalizeArabicSearch(c)).rest;
    }
  }

  // 2. Smart Presets phrases
  const presetMatchers: Array<{ key: SmartPresetKey; ar: string; en: string; phrases: string[] }> = [
    {
      key: "readyToMatch",
      ar: "جاهزة للمطابقة الفورية",
      en: "Ready to Match",
      phrases: ["جاهزه للمطابقه الفوريه", "جاهزه للمطابقه", "مطابقه فوريه", "مرشحات متوفره", "مرشح متاح", "ready to match"],
    },
    {
      key: "hasRemaining",
      ar: "بها متبقي للترشيح",
      en: "Has Remaining Slots",
      phrases: ["بها متبقي للترشيح", "بها متبقي", "فيها متبقي", "متبقي للترشيح", "متبقي", "مقاعد شاغره", "شاغره", "شاغر", "remaining"],
    },
    {
      key: "overdueFollowUp",
      ar: "متأخرة / تحتاج متابعة",
      en: "Overdue / Needs Follow-up",
      phrases: ["تحتاج متابعه", "متاخره", "متاخر", "تأخير", "تاخير", "overdue"],
    },
    {
      key: "corporateMultiLine",
      ar: "متعددة البنود",
      en: "Multi-Line",
      phrases: ["شركات متعدده البنود", "متعدده البنود", "متعدد البنود", "اكثر من بند", "multi line"],
    },
  ];
  for (const pm of presetMatchers) {
    for (const p of pm.phrases) {
      const res = consumePhrase(remaining, normalizeArabicSearch(p));
      if (res.matched) {
        remaining = res.rest;
        addChip({ kind: "preset", value: pm.key, labelAr: pm.ar, labelEn: pm.en });
        break;
      }
    }
  }

  // 3. Statuses
  for (const st of STATUS_SYNONYMS) {
    for (const p of st.patterns) {
      const res = consumePhrase(remaining, normalizeArabicSearch(p));
      if (res.matched) {
        remaining = res.rest;
        addChip({ kind: "status", value: st.status, labelAr: st.ar, labelEn: st.en });
        break;
      }
    }
  }

  // 4. Client Type
  for (const p of ["شركات", "شركه", "مؤسسات", "مؤسسه", "corporate", "company", "companies"]) {
    const res = consumePhrase(remaining, normalizeArabicSearch(p));
    if (res.matched) {
      remaining = res.rest;
      addChip({ kind: "clientType", value: "COMPANY", labelAr: "نوع العميل: شركات", labelEn: "Client: Companies" });
      break;
    }
  }
  for (const p of ["افراد", "فردي", "فرديه", "فرد", "individual", "individuals"]) {
    const res = consumePhrase(remaining, normalizeArabicSearch(p));
    if (res.matched) {
      remaining = res.rest;
      addChip({ kind: "clientType", value: "INDIVIDUAL", labelAr: "نوع العميل: أفراد", labelEn: "Client: Individuals" });
      break;
    }
  }

  // 5. Nationalities (canonical + dynamic)
  for (const nat of NATIONALITY_SYNONYMS) {
    for (const p of nat.patterns) {
      const res = consumePhrase(remaining, normalizeArabicSearch(p));
      if (res.matched) {
        remaining = res.rest;
        addChip({ kind: "nationality", value: nat.canonical, labelAr: `الجنسية: ${nat.ar}`, labelEn: `Nationality: ${nat.en}` });
        break;
      }
    }
  }
  for (const extraNat of context.extraNationalities) {
    const normNat = normalizeArabicSearch(extraNat);
    if (!normNat || normNat.length < 3) continue;
    const res = consumePhrase(remaining, normNat);
    if (res.matched) {
      remaining = res.rest;
      addChip({ kind: "nationality", value: extraNat, labelAr: `الجنسية: ${extraNat}`, labelEn: `Nationality: ${extraNat}` });
    }
  }

  // 6. Professions (canonical + dynamic)
  for (const prof of PROFESSION_SYNONYMS) {
    for (const p of prof.patterns) {
      const res = consumePhrase(remaining, normalizeArabicSearch(p));
      if (res.matched) {
        remaining = res.rest;
        addChip({ kind: "profession", value: prof.canonical, labelAr: `المهنة: ${prof.ar}`, labelEn: `Role: ${prof.en}` });
        break;
      }
    }
  }
  for (const extraProf of context.extraProfessions) {
    const normProf = normalizeArabicSearch(extraProf);
    if (!normProf || normProf.length < 3) continue;
    const res = consumePhrase(remaining, normProf);
    if (res.matched) {
      remaining = res.rest;
      addChip({ kind: "profession", value: extraProf, labelAr: `المهنة: ${extraProf}`, labelEn: `Role: ${extraProf}` });
    }
  }

  // 7. Cities
  for (const city of CITY_SYNONYMS) {
    for (const p of city.patterns) {
      const res = consumePhrase(remaining, normalizeArabicSearch(p));
      if (res.matched) {
        remaining = res.rest;
        addChip({ kind: "city", value: city.canonical, labelAr: `المدينة: ${city.ar}`, labelEn: `City: ${city.en}` });
        break;
      }
    }
  }
  for (const extraCity of context.extraCities) {
    const normCity = normalizeArabicSearch(extraCity);
    if (!normCity || normCity.length < 3) continue;
    const res = consumePhrase(remaining, normCity);
    if (res.matched) {
      remaining = res.rest;
      addChip({ kind: "city", value: extraCity, labelAr: `المدينة: ${extraCity}`, labelEn: `City: ${extraCity}` });
    }
  }

  // 8. Staff names (full or partial multi-word match)
  const sortedStaff = [...context.staffNames].filter(Boolean).sort((a, b) => b.length - a.length);
  for (const staffName of sortedStaff) {
    const normStaff = normalizeArabicSearch(staffName);
    if (!normStaff || normStaff.length < 3) continue;
    const exactRes = consumePhrase(remaining, normStaff);
    if (exactRes.matched) {
      remaining = exactRes.rest;
      addChip({ kind: "staff", value: staffName, labelAr: `المسؤول: ${staffName}`, labelEn: `Staff: ${staffName}` });
      continue;
    }
    // Check two-word prefix match (e.g., "نورة الغامدي" inside "نورة محمد الغامدي")
    const parts = normStaff.split(" ").filter((p) => p.length >= 3);
    if (parts.length >= 2) {
      const firstLast = `${parts[0]} ${parts[parts.length - 1]}`;
      const flRes = consumePhrase(remaining, firstLast);
      if (flRes.matched) {
        remaining = flRes.rest;
        addChip({ kind: "staff", value: staffName, labelAr: `المسؤول: ${staffName}`, labelEn: `Staff: ${staffName}` });
      }
    }
  }

  // 9. Customer names (if remaining matches a known customer name)
  const sortedCusts = [...context.customerNames].filter(Boolean).sort((a, b) => b.length - a.length);
  for (const custName of sortedCusts) {
    const normCust = normalizeArabicSearch(custName);
    if (!normCust || normCust.length < 4) continue;
    const res = consumePhrase(remaining, normCust);
    if (res.matched) {
      remaining = res.rest;
      addChip({ kind: "keyword", value: custName, labelAr: `العميل: ${custName}`, labelEn: `Client: ${custName}` });
      continue;
    }
    const parts = normCust.split(" ").filter((p) => p.length >= 3);
    if (parts.length >= 2) {
      const firstLast = `${parts[0]} ${parts[parts.length - 1]}`;
      const flRes = consumePhrase(remaining, firstLast);
      if (flRes.matched) {
        remaining = flRes.rest;
        addChip({ kind: "keyword", value: custName, labelAr: `العميل: ${custName}`, labelEn: `Client: ${custName}` });
      }
    }
  }

  // 10. Residual meaningful words -> keyword chip
  const residualWords = remaining
    .split(" ")
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
  if (residualWords.length > 0) {
    const kw = residualWords.join(" ");
    addChip({ kind: "keyword", value: kw, labelAr: `بحث: ${kw}`, labelEn: `Query: ${kw}` });
  }

  return chips;
}

export function matchesPreset(req: EnrichedRequest, preset: SmartPresetKey): boolean {
  const totals = computeRequestTotals(req);
  if (preset === "hasRemaining") {
    return req.status !== "CANCELLED" && totals.ruq > 0;
  }
  if (preset === "readyToMatch") {
    return req.status !== "CANCELLED" && totals.ruq > 0 && req.availableMatchCount > 0;
  }
  if (preset === "corporateMultiLine") {
    return req.customerType === "COMPANY" || req.lineItems.length > 1;
  }
  if (preset === "overdueFollowUp") {
    return getRequestSlaStatus(req).isOverdue;
  }
  return true;
}

export function buildRequestSearchHaystack(req: EnrichedRequest): string {
  const parts: string[] = [
    req.code,
    req.customerCode || "",
    req.customerName,
    req.location || "",
    req.customerCity || "",
    req.officerName || "",
    req.assignedUserName,
    req.notes || "",
    req.jobOrderDate || "",
  ];
  for (const li of req.lineItems) {
    parts.push(li.profession, li.nationality, li.religion || "", li.notes || "");
    const linked = req.linkedCandidatesByLineItem?.[li.id] || [];
    for (const lc of linked) {
      parts.push(
        lc.candidateName,
        lc.candidateCode,
        lc.candidateNationality,
        lc.candidateProfession,
        lc.visaNumber || "",
        lc.procedureCode || ""
      );
    }
  }
  if (req.stageRows) {
    for (const sr of req.stageRows) {
      parts.push(sr.candidateName, sr.candidateNumber, sr.specialization, sr.nationality, sr.visaNo, sr.notes);
    }
  }
  return normalizeArabicSearch(parts.join(" "));
}

export function matchesSmartChip(req: EnrichedRequest, chip: SmartFilterChip): boolean {
  const target = normalizeArabicSearch(chip.value);
  switch (chip.kind) {
    case "status":
      return req.status === chip.value;
    case "clientType":
      return req.customerType === chip.value;
    case "preset":
      return matchesPreset(req, chip.value as SmartPresetKey);
    case "code":
      return req.code.toLowerCase().includes(chip.value.toLowerCase());
    case "profession":
      return req.lineItems.some((li) => {
        const p = normalizeArabicSearch(li.profession);
        if (p.includes(target) || target.includes(p)) return true;
        const group = PROFESSION_SYNONYMS.find((g) => normalizeArabicSearch(g.canonical) === target);
        return group ? group.patterns.some((pat) => p.includes(normalizeArabicSearch(pat))) : false;
      });
    case "nationality":
      return req.lineItems.some((li) => {
        const n = normalizeArabicSearch(li.nationality);
        if (n.includes(target) || target.includes(n)) return true;
        const group = NATIONALITY_SYNONYMS.find((g) => normalizeArabicSearch(g.canonical) === target);
        return group ? group.patterns.some((pat) => n.includes(normalizeArabicSearch(pat))) : false;
      });
    case "city": {
      const loc = normalizeArabicSearch(`${req.location || ""} ${req.customerCity || ""}`);
      if (loc.includes(target)) return true;
      const group = CITY_SYNONYMS.find((g) => normalizeArabicSearch(g.canonical) === target);
      return group ? group.patterns.some((pat) => loc.includes(normalizeArabicSearch(pat))) : false;
    }
    case "staff": {
      const officer = normalizeArabicSearch(`${req.officerName || ""} ${req.assignedUserName}`);
      return officer.includes(target) || target.includes(officer);
    }
    case "keyword":
    default: {
      const haystack = buildRequestSearchHaystack(req);
      return target.split(" ").every((tok) => haystack.includes(tok));
    }
  }
}
