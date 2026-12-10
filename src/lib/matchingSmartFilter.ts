import type {
  CancellationReasonCategory,
  CandidateOffer,
  CandidateReservation,
  ExternalProcedureStage,
  MatchSuggestion,
} from "../shared/types.ts";

export interface EnrichedOffer extends CandidateOffer {
  candidateName: string;
  candidateCode: string;
  candidateStatus: string;
  candidateNationality: string;
  candidateProfession: string;
  candidateAge: number | null;
  candidateExperienceYears: number | null;
  candidateInternalScore: number | null;
  candidateExpectedSalarySar: number | null;
  customerName: string;
  customerPhone: string | null;
  customerPhoneMasked: string;
  customerConsentNotifications: boolean;
  requestCode: string;
  lineItemProfession: string;
  lineItemNationality: string;
  lineItemRuq: number;
  offeredByName: string;
  isSoftHoldActive: boolean;
  hoursUntilExpiry: number;
  isExpiringSoon: boolean;
  isExpired: boolean;
}

export interface EnrichedReservation extends CandidateReservation {
  candidateName: string;
  candidateCode: string;
  candidateStatus: string;
  candidateMedicalStatus: string;
  candidateNationality: string;
  candidateProfession: string;
  customerName: string;
  customerPhone: string | null;
  customerPhoneMasked: string;
  requestCode: string;
  lineItemProfession: string;
  lineItemNationality: string;
  lineItemRuq: number;
  approvedByName: string;
  procedureId: string | null;
  procedureCode: string | null;
  procedureStage: ExternalProcedureStage | null;
  visaNumber: string | null;
  musanedContractNo: string | null;
  arrivalDate: string | null;
}

export interface RadarItem {
  requestId: string;
  requestCode: string;
  customerName: string;
  lineItemId: string;
  profession: string;
  nationality: string;
  ruq: number;
  highMatchCount: number;
  topScore: number;
  topCandidateName: string;
}

export interface MatchingRbacInfo {
  countryScope: string | null;
  hideClientPhones: boolean;
  hideFinancialAmounts: boolean;
  canManageRequests: boolean;
  canLogFeedback: boolean;
}

export interface RequestMatchContext {
  requestId: string;
  requestCode: string;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  customerPhoneMasked: string;
  customerConsentNotifications: boolean;
}

export type MatchingSmartPresetKey =
  | "ALL"
  | "VERBAL_ACCEPTED_READY"
  | "SCHEDULED_INTERVIEWS"
  | "PENDING_HANDOVER"
  | "PENDING_CANCELLATIONS";

export interface MatchingSmartChip {
  id: string;
  kind: "preset" | "status" | "country" | "text";
  value: string;
  labelAr: string;
  labelEn: string;
}

export const CANCELLATION_REASON_CATEGORIES: Array<{
  value: CancellationReasonCategory;
  ar: string;
  en: string;
}> = [
  { value: "CANDIDATE_WITHDREW", ar: "انسحاب المرشح", en: "Candidate Withdrew" },
  { value: "MEDICAL_UNFIT", ar: "عدم لياقة طبية", en: "Medically Unfit" },
  { value: "CLIENT_CANCELLED", ar: "تراجع العميل", en: "Client Cancelled" },
  { value: "VISA_ISSUE", ar: "عائق في التأشيرة / مساند", en: "Visa / Musaned Issue" },
  { value: "OTHER", ar: "سبب تشغيلي آخر", en: "Other Operational Reason" },
];

export function getCancellationReasonLabel(
  cat: CancellationReasonCategory | undefined,
  lang: "ar" | "en"
): string {
  const found = CANCELLATION_REASON_CATEGORIES.find((c) => c.value === cat);
  if (!found) return lang === "ar" ? "سبب تشغيلي" : "Operational Reason";
  return lang === "ar" ? found.ar : found.en;
}

export function normalizeArabicSearch(val: string | null | undefined): string {
  return (val || "")
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ");
}

export function hasVerbalAcceptance(offer: EnrichedOffer): boolean {
  return (
    ["OFFERED", "INTERVIEW_SCHEDULED"].includes(offer.status) &&
    offer.feedbacks.some((f) => f.feedbackType === "ACCEPTED")
  );
}

export function hasScheduledInterview(offer: EnrichedOffer): boolean {
  return (
    ["OFFERED", "INTERVIEW_SCHEDULED"].includes(offer.status) &&
    (offer.status === "INTERVIEW_SCHEDULED" ||
      Boolean(offer.scheduledInterviewAt) ||
      offer.feedbacks.some((f) => f.feedbackType === "REQUEST_INTERVIEW"))
  );
}

export function parseNaturalMatchingQuery(raw: string): {
  preset?: MatchingSmartPresetKey;
  recommendedTab?: "offers" | "reservations";
  chips: MatchingSmartChip[];
  residualText: string;
} {
  const norm = normalizeArabicSearch(raw);
  if (!norm) return { chips: [], residualText: "" };

  const chips: MatchingSmartChip[] = [];
  let preset: MatchingSmartPresetKey | undefined;
  let recommendedTab: "offers" | "reservations" | undefined;
  let working = norm;

  const consume = (pattern: RegExp) => {
    working = working.replace(pattern, " ").replace(/\s+/g, " ").trim();
  };

  if (/(موافقه شفهيه|قبول شفهي|جاهزه للحجز|حجز ذري|verbal|ready for booking)/.test(norm)) {
    preset = "VERBAL_ACCEPTED_READY";
    recommendedTab = "offers";
    chips.push({
      id: "preset:VERBAL_ACCEPTED_READY",
      kind: "preset",
      value: "VERBAL_ACCEPTED_READY",
      labelAr: "موافقة شفهية جاهزة للحجز الذري",
      labelEn: "Verbal Approval Ready for Atomic Booking",
    });
    consume(/(عروض|بموافقه|موافقه شفهيه|قبول شفهي|جاهزه للحجز|حجز ذري|verbal|ready for booking)/g);
  } else if (/(مقابله|مقابلات|واتساب مجدوله|مجدوله|interview|scheduled)/.test(norm)) {
    preset = "SCHEDULED_INTERVIEWS";
    recommendedTab = "offers";
    chips.push({
      id: "preset:SCHEDULED_INTERVIEWS",
      kind: "preset",
      value: "SCHEDULED_INTERVIEWS",
      labelAr: "مقابلات مجدولة",
      labelEn: "Scheduled Interviews",
    });
    consume(/(مقابلات|مقابله|مجدوله|واتساب|interview|scheduled)/g);
  } else if (/(محضر التسليم|بانتظار التسليم|وصل|handover|arrived)/.test(norm)) {
    preset = "PENDING_HANDOVER";
    recommendedTab = "reservations";
    chips.push({
      id: "preset:PENDING_HANDOVER",
      kind: "preset",
      value: "PENDING_HANDOVER",
      labelAr: "بانتظار محضر التسليم",
      labelEn: "Pending Handover Minutes",
    });
    consume(/(حجوزات|بانتظار|محضر التسليم|التسليم|وصل|handover|arrived)/g);
  } else if (/(الغاء معلق|طلبات الغاء|طلب الغاء|cancel)/.test(norm)) {
    preset = "PENDING_CANCELLATIONS";
    recommendedTab = "reservations";
    chips.push({
      id: "preset:PENDING_CANCELLATIONS",
      kind: "preset",
      value: "PENDING_CANCELLATIONS",
      labelAr: "طلبات إلغاء معلقة",
      labelEn: "Pending Cancellation Requests",
    });
    consume(/(طلبات الغاء معلقه|طلبات الغاء|طلب الغاء|الغاء معلق|cancel\w*)/g);
  }

  // Country recognition
  const countryMap: Array<{ re: RegExp; key: string; ar: string; en: string }> = [
    { re: /(الفلبين|فلبين|philippines|filipino)/, key: "الفلبين", ar: "الفلبين", en: "Philippines" },
    { re: /(كينيا|كيني|kenya|kenyan)/, key: "كينيا", ar: "كينيا", en: "Kenya" },
    { re: /(اوغندا|اوغندي|uganda|ugandan)/, key: "أوغندا", ar: "أوغندا", en: "Uganda" },
    { re: /(اثيوبيا|اثيوبي|ethiopia|ethiopian)/, key: "إثيوبيا", ar: "إثيوبيا", en: "Ethiopia" },
    { re: /(الهند|هندي|india|indian)/, key: "الهند", ar: "الهند", en: "India" },
    { re: /(اندونيسيا|اندونيسي|indonesia)/, key: "إندونيسيا", ar: "إندونيسيا", en: "Indonesia" },
    { re: /(بنغلاديش|بنجلاديش|bangladesh)/, key: "بنغلاديش", ar: "بنغلاديش", en: "Bangladesh" },
    { re: /(باكستان|باكستاني|pakistan)/, key: "باكستان", ar: "باكستان", en: "Pakistan" },
    { re: /(سريلانكا|sri lanka)/, key: "سريلانكا", ar: "سريلانكا", en: "Sri Lanka" },
  ];

  for (const c of countryMap) {
    if (c.re.test(working)) {
      chips.push({
        id: `country:${c.key}`,
        kind: "country",
        value: c.key,
        labelAr: `الجنسية: ${c.ar}`,
        labelEn: `Nationality: ${c.en}`,
      });
      consume(new RegExp(c.re.source, "g"));
    }
  }

  if (/(منتهي|منتهيه|expired)/.test(working)) {
    chips.push({
      id: "status:EXPIRED",
      kind: "status",
      value: "EXPIRED_OR_SOON",
      labelAr: "منتهي / قريب الانتهاء",
      labelEn: "Expired / Expiring Soon",
    });
    consume(/(منتهيه|منتهي|expired)/g);
  }

  if (working) {
    chips.push({
      id: `text:${working}`,
      kind: "text",
      value: working,
      labelAr: `بحث: ${working}`,
      labelEn: `Query: ${working}`,
    });
  }

  return { preset, recommendedTab, chips, residualText: working };
}

export function matchesOfferFilter(
  offer: EnrichedOffer,
  params: {
    search: string;
    preset: MatchingSmartPresetKey;
    chips: MatchingSmartChip[];
  }
): boolean {
  if (params.preset === "VERBAL_ACCEPTED_READY" && !hasVerbalAcceptance(offer)) return false;
  if (params.preset === "SCHEDULED_INTERVIEWS" && !hasScheduledInterview(offer)) return false;

  for (const chip of params.chips) {
    if (chip.kind === "country") {
      const target = normalizeArabicSearch(chip.value);
      const hay = normalizeArabicSearch(`${offer.candidateNationality} ${offer.lineItemNationality}`);
      if (!hay.includes(target)) return false;
    } else if (chip.kind === "status" && chip.value === "EXPIRED_OR_SOON") {
      if (!offer.isExpired && !offer.isExpiringSoon && offer.status !== "EXPIRED") return false;
    } else if (chip.kind === "text") {
      const hay = normalizeArabicSearch(
        `${offer.code} ${offer.requestCode} ${offer.candidateName} ${offer.candidateCode} ${offer.customerName} ${offer.lineItemProfession} ${offer.candidateNationality}`
      );
      if (!hay.includes(normalizeArabicSearch(chip.value))) return false;
    }
  }

  const q = normalizeArabicSearch(params.search);
  if (q) {
    const hay = normalizeArabicSearch(
      `${offer.code} ${offer.requestCode} ${offer.candidateName} ${offer.candidateCode} ${offer.customerName} ${offer.lineItemProfession} ${offer.candidateNationality} ${offer.offeredByName}`
    );
    if (!hay.includes(q)) return false;
  }

  return true;
}

export function matchesReservationFilter(
  rv: EnrichedReservation,
  params: {
    search: string;
    preset: MatchingSmartPresetKey;
    chips: MatchingSmartChip[];
  }
): boolean {
  if (params.preset === "PENDING_HANDOVER") {
    if (rv.status !== "ACTIVE" || rv.procedureStage !== "ARRIVED_PENDING_HANDOVER") return false;
  }
  if (params.preset === "PENDING_CANCELLATIONS") {
    if (rv.cancellationRequest?.status !== "PENDING_APPROVAL") return false;
  }

  for (const chip of params.chips) {
    if (chip.kind === "country") {
      const target = normalizeArabicSearch(chip.value);
      const hay = normalizeArabicSearch(`${rv.candidateNationality} ${rv.lineItemNationality}`);
      if (!hay.includes(target)) return false;
    } else if (chip.kind === "text") {
      const hay = normalizeArabicSearch(
        `${rv.code} ${rv.requestCode} ${rv.candidateName} ${rv.candidateCode} ${rv.customerName} ${rv.musanedContractNo || ""} ${rv.visaNumber || ""} ${rv.procedureCode || ""}`
      );
      if (!hay.includes(normalizeArabicSearch(chip.value))) return false;
    }
  }

  const q = normalizeArabicSearch(params.search);
  if (q) {
    const hay = normalizeArabicSearch(
      `${rv.code} ${rv.requestCode} ${rv.candidateName} ${rv.candidateCode} ${rv.customerName} ${rv.musanedContractNo || ""} ${rv.visaNumber || ""} ${rv.procedureCode || ""} ${rv.lineItemProfession} ${rv.candidateNationality}`
    );
    if (!hay.includes(q)) return false;
  }

  return true;
}

// ---------------------------------------------------------------------------
// WhatsApp Proposal Builders — STRICTLY MASK Passport Number & External CV Source
// ---------------------------------------------------------------------------
export function buildWhatsAppHref(phone: string | null | undefined, text: string): string {
  const digits = (phone || "").replace(/[^\d]/g, "");
  const encoded = encodeURIComponent(text);
  if (digits.length >= 8) {
    return `https://wa.me/${digits}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

export function buildWhatsAppSingleProposal(params: {
  officeNameAr?: string;
  customerName: string;
  requestCode: string;
  offerCode?: string;
  suggestion: MatchSuggestion;
  hideFinancialAmounts?: boolean;
  lang: "ar" | "en";
}): string {
  const { suggestion, customerName, requestCode, offerCode, hideFinancialAmounts, lang } = params;
  const c = suggestion.candidate;
  const office = params.officeNameAr || "مكتب وسيط التعاون للاستقدام";
  const highlights = (lang === "ar" ? suggestion.matchReasonsAr : suggestion.matchReasonsEn).slice(0, 4);

  if (lang === "en") {
    const lines = [
      `Greetings ${customerName},`,
      `From WASIT AL TAOUN Recruitment — Candidate Proposal for Request (${requestCode})${offerCode ? ` | Offer ${offerCode}` : ""}:`,
      ``,
      `• Candidate: ${c.fullName} (${c.code})`,
      `• Profession & Nationality: ${c.profession} · ${c.nationality}`,
      `• Age & Religion: ${c.age} yrs · ${c.religion}`,
      `• Experience: ${c.experienceYears} yrs${c.gccExperience ? " (GCC Experience)" : ""}`,
      ...(typeof c.internalInterviewScore === "number" ? [`• Internal Assessment: ${c.internalInterviewScore}/100`] : []),
      ...(!hideFinancialAmounts && c.expectedSalarySar > 0 ? [`• Expected Salary: ${c.expectedSalarySar.toLocaleString("en-US")} SAR`] : []),
      `• Match Accuracy: ${suggestion.matchScore}%`,
      ...(c.skills.length > 0 ? [`• Skills: ${c.skills.slice(0, 5).join(", ")}`] : []),
      ...(highlights.length > 0 ? [``, `Key Fit Highlights:`, ...highlights.map((h) => `✓ ${h}`)] : []),
      ``,
      `Please reply if you wish to schedule a WhatsApp interview or confirm selection.`,
    ];
    return lines.join("\n");
  }

  const lines = [
    `السلام عليكم ورحمة الله وبركاته،`,
    `الأخ الكريم / ${customerName}`,
    `يسعدنا في ${office} ترشيح مرشح/ـة معتمد/ـة لطلبكم رقم (${requestCode})${offerCode ? ` — عرض رقم (${offerCode})` : ""}:`,
    ``,
    `• الاسم والرمز: ${c.fullName} (${c.code})`,
    `• المهنة والجنسية: ${c.profession} · ${c.nationality}`,
    `• العمر والديانة: ${c.age} سنة · ${c.religion}`,
    `• الخبرة: ${c.experienceYears} سنوات${c.gccExperience ? " (خبرة خليجية سابقة)" : ""}`,
    ...(typeof c.internalInterviewScore === "number" ? [`• التقييم الداخلي: ${c.internalInterviewScore}/100`] : []),
    ...(!hideFinancialAmounts && c.expectedSalarySar > 0 ? [`• الراتب المتوقع: ${c.expectedSalarySar.toLocaleString("en-US")} ريال`] : []),
    `• نسبة التطابق مع طلبكم: ${suggestion.matchScore}%`,
    ...(c.skills.length > 0 ? [`• المهارات: ${c.skills.slice(0, 5).join("، ")}`] : []),
    ...(highlights.length > 0 ? [``, `أبرز نقاط التوافق مع شروطكم:`, ...highlights.map((h) => `✓ ${h}`)] : []),
    ``,
    `نأمل إفادتكم برغبتكم في تنسيق مقابلة عبر واتساب أو اعتماد الترشيح.`,
  ];
  return lines.join("\n");
}

export function buildWhatsAppComparisonProposal(params: {
  officeNameAr?: string;
  customerName: string;
  requestCode: string;
  lineItemProfession: string;
  lineItemNationality: string;
  suggestions: MatchSuggestion[];
  hideFinancialAmounts?: boolean;
  lang: "ar" | "en";
}): string {
  const {
    customerName,
    requestCode,
    lineItemProfession,
    lineItemNationality,
    suggestions,
    hideFinancialAmounts,
    lang,
  } = params;
  const office = params.officeNameAr || "مكتب وسيط التعاون للاستقدام";

  if (lang === "en") {
    const blocks = suggestions.map((s, idx) => {
      const c = s.candidate;
      return [
        `${idx + 1}) ${c.fullName} (${c.code}) — Match ${s.matchScore}%`,
        `   • ${c.nationality} · ${c.profession} · ${c.age} yrs · ${c.religion}`,
        `   • Experience: ${c.experienceYears} yrs${c.gccExperience ? " (GCC)" : ""}${
          typeof c.internalInterviewScore === "number" ? ` · Score ${c.internalInterviewScore}/100` : ""
        }`,
        ...(!hideFinancialAmounts && c.expectedSalarySar > 0
          ? [`   • Salary: ${c.expectedSalarySar.toLocaleString("en-US")} SAR`]
          : []),
        ...(c.skills.length > 0 ? [`   • Skills: ${c.skills.slice(0, 4).join(", ")}`] : []),
      ].join("\n");
    });

    return [
      `Greetings ${customerName},`,
      `WASIT AL TAOUN Recruitment — Candidate Comparison for Request (${requestCode}) [${lineItemProfession} · ${lineItemNationality}]:`,
      ``,
      ...blocks,
      ``,
      `Please let us know your preferred candidate number to schedule a WhatsApp interview or proceed.`,
    ].join("\n\n");
  }

  const blocks = suggestions.map((s, idx) => {
    const c = s.candidate;
    return [
      `${idx + 1}) ${c.fullName} (${c.code}) — تطابق ${s.matchScore}%`,
      `   • الجنسية والمهنة: ${c.nationality} · ${c.profession}`,
      `   • العمر والديانة: ${c.age} سنة · ${c.religion}`,
      `   • الخبرة: ${c.experienceYears} سنوات${c.gccExperience ? " (خبرة خليجية)" : ""}${
        typeof c.internalInterviewScore === "number" ? ` · التقييم ${c.internalInterviewScore}/100` : ""
      }`,
      ...(!hideFinancialAmounts && c.expectedSalarySar > 0
        ? [`   • الراتب المتوقع: ${c.expectedSalarySar.toLocaleString("en-US")} ريال`]
        : []),
      ...(c.skills.length > 0 ? [`   • المهارات: ${c.skills.slice(0, 4).join("، ")}`] : []),
    ].join("\n");
  });

  return [
    `السلام عليكم ورحمة الله وبركاته،`,
    `الأخ الكريم / ${customerName}`,
    `نرفع لكم من ${office} مقارنة بين (${suggestions.length}) مرشحين معتمدين لطلبكم (${requestCode} — ${lineItemProfession} · ${lineItemNationality}):`,
    ...blocks,
    `نأمل إفادتكم برقم المرشح المفضل لتنسيق مقابلة واتساب أو استكمال الإجراءات.`,
  ].join("\n\n");
}

export function buildWhatsAppInterviewReminder(params: {
  officeNameAr?: string;
  customerName: string;
  candidateName: string;
  offerCode: string;
  requestCode: string;
  scheduledAt: string;
  lang: "ar" | "en";
}): string {
  const office = params.officeNameAr || "مكتب وسيط التعاون للاستقدام";
  const dt = new Date(params.scheduledAt);
  const formatted = Number.isFinite(dt.getTime())
    ? dt.toLocaleString(params.lang === "ar" ? "ar-SA-u-nu-latn" : "en-US", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : params.scheduledAt;

  if (params.lang === "en") {
    return [
      `Hello ${params.customerName},`,
      `Reminder from WASIT AL TAOUN Recruitment regarding your scheduled WhatsApp interview:`,
      `• Candidate: ${params.candidateName}`,
      `• Offer / Request: ${params.offerCode} · ${params.requestCode}`,
      `• Scheduled Time: ${formatted}`,
      `Please confirm your availability. Thank you.`,
    ].join("\n");
  }

  return [
    `السلام عليكم ورحمة الله وبركاته،`,
    `الأخ الكريم / ${params.customerName}`,
    `تذكير لطيف من ${office} بموعد مقابلة واتساب المجدولة:`,
    `• المرشح/ـة: ${params.candidateName}`,
    `• رقم العرض / الطلب: ${params.offerCode} · ${params.requestCode}`,
    `• الموعد المحدد: ${formatted}`,
    `نأمل تأكيد جاهزيتكم في الموعد، ونسعد بخدمتكم.`,
  ].join("\n");
}
