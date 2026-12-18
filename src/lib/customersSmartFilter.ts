import type { CustomerRecord, OfficeProfile } from "../shared/types.ts";

export type CustomerOperationalStatus =
  | "AWAITING_NOMINATION"
  | "NOMINATED"
  | "AWAITING_CLIENT_RESPONSE"
  | "RESERVED"
  | "IN_EXTERNAL_PROCEDURES"
  | "DELIVERED"
  | "NO_ACTIVE_REQUEST";

export type CustomerFinancialAttribute =
  | "HAS_DUES"
  | "FULLY_PAID"
  | "SHARED_FAMILY"
  | "WHATSAPP_CONSENT"
  | "WHATSAPP_NO_CONSENT";

export type CustomerSmartPresetKey =
  | "READY_FOR_NOMINATION"
  | "AWAITING_CLIENT_REPLY"
  | "MULTI_OR_CORPORATE"
  | "PENDING_DUES";

export interface NominatedCandidateBrief {
  id: string;
  code: string;
  fullName: string;
}

export interface LinkedFamilyMember {
  id: string;
  code: string;
  fullName: string;
  customerType: "INDIVIDUAL" | "COMPANY";
  city: string;
}

export interface ClientPipelineEntry {
  id: string;
  type: "OFFER" | "RESERVATION" | "PROCEDURE";
  code: string;
  status: string;
  stage: string | null;
  candidateId: string;
  candidateCode: string;
  candidateName: string;
  candidateNationality: string;
  candidateProfession: string;
  requestCode: string;
  matchScore: number | null;
  updatedAt: string;
}

export interface SuggestedApprovedCandidate {
  candidateId: string;
  candidateCode: string;
  fullName: string;
  nationality: string;
  profession: string;
  age: number;
  religion: string;
  experienceYears: number;
  gccExperience: boolean;
  skills: string[];
  hasVideo: boolean;
  expectedSalarySar: number | null;
  matchScore: number;
  matchReasonsAr: string[];
  matchReasonsEn: string[];
  requestId: string;
  requestCode: string;
  lineItemId: string;
  requestedProfession: string;
  requestedNationality: string;
  requestedReligion: string | null;
  requestedRequireGcc: boolean;
  requestedNotes: string | null;
  requestedMaxSalarySar: number | null;
}

export interface ClientRequestLineItemBrief {
  id: string;
  profession: string;
  nationality: string;
  religion: string | null;
  maxSalarySar: number | null;
  requireGccExperience: boolean;
  notes: string | null;
  erq: number;
  dhq: number;
  ruq: number;
}

export interface ClientRequestBrief {
  id: string;
  code: string;
  status: string;
  priority: string;
  notes: string | null;
  createdAt: string;
  erq: number;
  dhq: number;
  ruq: number;
  ipq: number;
  lineItems: ClientRequestLineItemBrief[];
}

export interface ClientInvoiceBrief {
  id: string;
  code: string;
  requestCode: string;
  status: string;
  totalAmountSar: number;
  paidAmountSar: number;
  remainingSar: number;
  issuedAt: string;
  dueDate: string | null;
}

export type ClientOfficeBranding = Partial<OfficeProfile>;

export interface EnrichedCustomer extends CustomerRecord {
  requestsCount: number;
  activeRequestsCount?: number;
  offersCount: number;
  totalInvoicedSar: number;
  totalPaidSar: number;
  outstandingBalanceSar?: number;
  hasOutstandingBalance?: boolean;
  isFullyPaid?: boolean;
  phoneMasked?: boolean;
  financialsMasked?: boolean;
  whatsappPhoneDigits?: string | null;
  isSharedFamilyPhone?: boolean;
  sharedFamilyCount?: number;
  linkedFamilyMembers?: LinkedFamilyMember[];
  requestCodes?: string[];
  nominatedCandidates?: NominatedCandidateBrief[];
  activeRequestedProfessions?: string[];
  activeRequestedNationalities?: string[];
  operationalStatuses?: CustomerOperationalStatus[];
  primaryStatus?: CustomerOperationalStatus;
  pipelineEntries?: ClientPipelineEntry[];
  suggestedCandidates?: SuggestedApprovedCandidate[];
  requestsSummary?: ClientRequestBrief[];
  invoicesSummary?: ClientInvoiceBrief[];
  readyMatchingCandidatesCount?: number;
  readyForImmediateNomination?: boolean;
  isMultiWorkerOrCorporate?: boolean;
  totalEffectiveRequestedQty?: number;
}

export interface CustomersRbacFlags {
  hideClientPhones: boolean;
  hideFinancialAmounts: boolean;
}

export interface CustomersFilterState {
  customerType: "ALL" | "INDIVIDUAL" | "COMPANY";
  operationalStatus: "ALL" | CustomerOperationalStatus;
  city: string;
  role: string;
  nationality: string;
  attributes: CustomerFinancialAttribute[];
  smartPreset: CustomerSmartPresetKey | null;
}

export const INITIAL_CUSTOMERS_FILTER_STATE: CustomersFilterState = {
  customerType: "ALL",
  operationalStatus: "ALL",
  city: "",
  role: "",
  nationality: "",
  attributes: [],
  smartPreset: null,
};

export interface CustomerSmartChip {
  id: string;
  kind: "type" | "status" | "city" | "role" | "nationality" | "attribute" | "preset" | "text";
  value: string;
  labelAr: string;
  labelEn: string;
  fromSmartQuery?: boolean;
}

export const OPERATIONAL_STATUS_OPTIONS: Array<{
  value: CustomerOperationalStatus;
  ar: string;
  en: string;
}> = [
  { value: "AWAITING_NOMINATION", ar: "بانتظار الترشيح", en: "Awaiting Nomination" },
  { value: "NOMINATED", ar: "تم الترشيح", en: "Nominated" },
  { value: "AWAITING_CLIENT_RESPONSE", ar: "بانتظار رد العميل", en: "Awaiting Client Reply" },
  { value: "RESERVED", ar: "محجوز", en: "Reserved" },
  { value: "IN_EXTERNAL_PROCEDURES", ar: "في المعاملات الخارجية", en: "In External Procedures" },
  { value: "DELIVERED", ar: "تم التسليم", en: "Delivered" },
  { value: "NO_ACTIVE_REQUEST", ar: "بدون طلب نشط", en: "No Active Request" },
];

export const FINANCIAL_ATTRIBUTE_OPTIONS: Array<{
  value: CustomerFinancialAttribute;
  ar: string;
  en: string;
  requiresFinancialAccess?: boolean;
}> = [
  {
    value: "HAS_DUES",
    ar: "لديهم مستحقات مالية",
    en: "Unpaid Dues",
    requiresFinancialAccess: true,
  },
  {
    value: "FULLY_PAID",
    ar: "مسدد بالكامل",
    en: "Fully Paid",
    requiresFinancialAccess: true,
  },
  {
    value: "SHARED_FAMILY",
    ar: "حساب عائلي مشترك",
    en: "Shared Family Account",
  },
  {
    value: "WHATSAPP_CONSENT",
    ar: "موافق على واتساب",
    en: "WhatsApp Consented",
  },
  {
    value: "WHATSAPP_NO_CONSENT",
    ar: "غير موافق على واتساب",
    en: "No WhatsApp Consent",
  },
];

export const SMART_PRESET_DEFINITIONS: Array<{
  key: CustomerSmartPresetKey;
  ar: string;
  en: string;
  descAr: string;
  descEn: string;
  requiresFinancialAccess?: boolean;
}> = [
  {
    key: "READY_FOR_NOMINATION",
    ar: "جاهزون للترشيح الفوري",
    en: "Ready for Immediate Nomination",
    descAr: "عملاء بانتظار الترشيح ولهم مرشحون معتمدون ومتاحون الآن",
    descEn: "Awaiting nomination with approved available matching candidates now",
  },
  {
    key: "AWAITING_CLIENT_REPLY",
    ar: "بانتظار رد العميل (متابعة عاجلة)",
    en: "Awaiting Client Reply (Urgent Follow-Up)",
    descAr: "تم إرسال ترشيحات لهم وبانتظار قرار أو رد العميل",
    descEn: "Received candidate nominations and awaiting client response",
  },
  {
    key: "MULTI_OR_CORPORATE",
    ar: "طلبات متعددة / شركات كبرى",
    en: "Multi-Worker / Corporate Accounts",
    descAr: "شركات أو عملاء بطلبات متعددة العمالة أو متعددة الجنسيات",
    descEn: "Corporate clients or multi-worker / multi-nationality requests",
  },
  {
    key: "PENDING_DUES",
    ar: "مستحقات مالية معلقة",
    en: "Pending Financial Dues",
    descAr: "عملاء لديهم أرصدة فواتير غير مسددة بالكامل",
    descEn: "Clients with unpaid invoiced balances",
    requiresFinancialAccess: true,
  },
];

const ARABIC_INDIC_MAP: Record<string, string> = {
  "٠": "0",
  "١": "1",
  "٢": "2",
  "٣": "3",
  "٤": "4",
  "٥": "5",
  "٦": "6",
  "٧": "7",
  "٨": "8",
  "٩": "9",
  "۰": "0",
  "۱": "1",
  "۲": "2",
  "۳": "3",
  "۴": "4",
  "۵": "5",
  "۶": "6",
  "۷": "7",
  "۸": "8",
  "۹": "9",
};

export function toLatinDigits(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw.replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_MAP[ch] ?? ch);
}

/**
 * Normalizes Arabic & English text for forgiving, instant matching:
 * - Converts Arabic-Indic digits to Latin 0-9
 * - Strips diacritics & tatweel
 * - Normalizes Alef variants, Ta Marbuta, Alef Maksura, and Hamza forms
 */
export function normalizeArabicQuery(val: string | null | undefined): string {
  return toLatinDigits(val || "")
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/\s+/g, " ");
}

/**
 * Extracts normalized Saudi phone variants so `05XXXXXXXX`, `5XXXXXXXX`, `9665XXXXXXXX`,
 * `009665XXXXXXXX`, and `+9665XXXXXXXX` all match interchangeably.
 */
export function extractSaudiPhoneSearchForms(raw: string | null | undefined): string[] {
  const digits = toLatinDigits(raw || "").replace(/\D/g, "");
  if (!digits) return [];
  const forms = new Set<string>([digits]);

  let core9: string | null = null;
  if (digits.startsWith("009665") && digits.length >= 14) {
    core9 = digits.slice(5, 14);
  } else if (digits.startsWith("9665") && digits.length >= 12) {
    core9 = digits.slice(3, 12);
  } else if (digits.startsWith("05") && digits.length >= 10) {
    core9 = digits.slice(1, 10);
  } else if (digits.startsWith("5") && digits.length === 9) {
    core9 = digits;
  }

  if (core9) {
    forms.add(core9);
    forms.add(`0${core9}`);
    forms.add(`966${core9}`);
    forms.add(`00966${core9}`);
  } else if (digits.startsWith("9665")) {
    const partial = digits.slice(3); // starts with 5...
    forms.add(partial);
    forms.add(`0${partial}`);
  } else if (digits.startsWith("05")) {
    const partial = digits.slice(1); // starts with 5...
    forms.add(partial);
    forms.add(`966${partial}`);
  } else if (digits.startsWith("009665")) {
    const partial = digits.slice(5);
    forms.add(partial);
    forms.add(`0${partial}`);
    forms.add(`966${partial}`);
  }

  return Array.from(forms);
}

/**
 * RBAC-compliant phone matching: strictly returns false whenever client phones are masked,
 * preventing any search-based extraction or leakage of hidden digits.
 */
export function matchesUnmaskedCustomerPhone(
  customer: EnrichedCustomer,
  rawQuery: string,
  hideClientPhones: boolean
): boolean {
  if (hideClientPhones || customer.phoneMasked) return false;
  const queryDigits = toLatinDigits(rawQuery).replace(/\D/g, "");
  if (queryDigits.length < 3) return false;

  const queryForms = extractSaudiPhoneSearchForms(rawQuery);
  const targetPhones = [customer.phone, customer.secondaryPhone].filter(Boolean) as string[];
  for (const phone of targetPhones) {
    if (phone.includes("•") || phone.includes("*")) continue;
    const phoneForms = extractSaudiPhoneSearchForms(phone);
    for (const qf of queryForms) {
      if (qf.length < 3) continue;
      if (phoneForms.some((pf) => pf.includes(qf))) return true;
    }
  }
  return false;
}

/**
 * Instant multi-field match across:
 * Client Name, Company Name, Authorized Signatory, Client Code (CUS-...),
 * National ID / Iqama, Commercial Registration (CR), City, Request Codes (REQ-...),
 * Nominated Candidate Name/Code, and Phone (only when RBAC allows unmasked phones).
 */
export function matchesCustomerMultiFieldSearch(
  customer: EnrichedCustomer,
  rawQuery: string,
  rbac: CustomersRbacFlags
): boolean {
  const normQuery = normalizeArabicQuery(rawQuery);
  if (!normQuery) return true;

  // Support multi-token space-separated queries where every token must hit at least one field
  const tokens = normQuery.split(" ").filter(Boolean);
  if (tokens.length === 0) return true;

  const searchableChunks: string[] = [
    customer.fullName,
    customer.companyName || "",
    customer.code,
    customer.id,
    customer.nationalIdOrIqama || "",
    customer.crNumber || "",
    customer.city || "",
    customer.address || "",
    customer.email || "",
    ...(customer.requestCodes || []),
    ...(customer.activeRequestedProfessions || []),
    ...(customer.activeRequestedNationalities || []),
    ...(customer.nominatedCandidates || []).flatMap((nc) => [nc.fullName, nc.code]),
  ].map((s) => normalizeArabicQuery(s));

  const combinedText = searchableChunks.join(" | ");

  return tokens.every((token) => {
    if (combinedText.includes(token)) return true;
    if (matchesUnmaskedCustomerPhone(customer, token, rbac.hideClientPhones)) return true;
    return false;
  });
}

export function matchesCustomerPreset(
  customer: EnrichedCustomer,
  preset: CustomerSmartPresetKey,
  rbac: CustomersRbacFlags
): boolean {
  const statuses = customer.operationalStatuses || [];
  switch (preset) {
    case "READY_FOR_NOMINATION":
      return Boolean(customer.readyForImmediateNomination);
    case "AWAITING_CLIENT_REPLY":
      return statuses.includes("AWAITING_CLIENT_RESPONSE");
    case "MULTI_OR_CORPORATE":
      return Boolean(customer.isMultiWorkerOrCorporate);
    case "PENDING_DUES":
      if (rbac.hideFinancialAmounts || customer.financialsMasked) return false;
      return Boolean(customer.hasOutstandingBalance);
    default:
      return true;
  }
}

export function matchesCustomerStructuredFilters(
  customer: EnrichedCustomer,
  filters: CustomersFilterState,
  rbac: CustomersRbacFlags
): boolean {
  // 1. Client Type
  if (filters.customerType !== "ALL" && customer.customerType !== filters.customerType) {
    return false;
  }

  // 2. Operational / Nomination Status
  if (filters.operationalStatus !== "ALL") {
    const statuses = customer.operationalStatuses || [];
    if (!statuses.includes(filters.operationalStatus)) return false;
  }

  // 3. City
  if (filters.city) {
    if (normalizeArabicQuery(customer.city) !== normalizeArabicQuery(filters.city)) {
      return false;
    }
  }

  // 4. Requested Role (from active recruitment requests)
  if (filters.role) {
    const normRole = normalizeArabicQuery(filters.role);
    const profs = customer.activeRequestedProfessions || [];
    if (!profs.some((p) => {
      const np = normalizeArabicQuery(p);
      return np === normRole || np.includes(normRole) || normRole.includes(np);
    })) {
      return false;
    }
  }

  // 5. Requested Nationality (from active recruitment requests)
  if (filters.nationality) {
    const normNat = normalizeArabicQuery(filters.nationality);
    const nats = customer.activeRequestedNationalities || [];
    if (!nats.some((n) => {
      const nn = normalizeArabicQuery(n);
      return nn === normNat || nn.includes(normNat) || normNat.includes(nn);
    })) {
      return false;
    }
  }

  // 6. Financial & Account Attributes (AND across selected attributes)
  for (const attr of filters.attributes) {
    if (attr === "HAS_DUES") {
      if (rbac.hideFinancialAmounts || customer.financialsMasked) return false;
      if (!customer.hasOutstandingBalance) return false;
    } else if (attr === "FULLY_PAID") {
      if (rbac.hideFinancialAmounts || customer.financialsMasked) return false;
      if (!customer.isFullyPaid) return false;
    } else if (attr === "SHARED_FAMILY") {
      if (!customer.isSharedFamilyPhone) return false;
    } else if (attr === "WHATSAPP_CONSENT") {
      if (!customer.consentNotifications) return false;
    } else if (attr === "WHATSAPP_NO_CONSENT") {
      if (customer.consentNotifications) return false;
    }
  }

  // 7. Smart Preset
  if (filters.smartPreset) {
    if (!matchesCustomerPreset(customer, filters.smartPreset, rbac)) {
      return false;
    }
  }

  return true;
}

export function extractDynamicFilterOptions(customers: EnrichedCustomer[]): {
  cities: string[];
  roles: string[];
  nationalities: string[];
} {
  const citySet = new Map<string, string>();
  const roleSet = new Map<string, string>();
  const natSet = new Map<string, string>();

  for (const c of customers) {
    const city = (c.city || "").trim();
    if (city) {
      const k = normalizeArabicQuery(city);
      if (!citySet.has(k)) citySet.set(k, city);
    }
    for (const p of c.activeRequestedProfessions || []) {
      const clean = p.trim();
      if (clean) {
        const k = normalizeArabicQuery(clean);
        if (!roleSet.has(k)) roleSet.set(k, clean);
      }
    }
    for (const n of c.activeRequestedNationalities || []) {
      const clean = n.trim();
      if (clean && clean !== "غير محددة") {
        const k = normalizeArabicQuery(clean);
        if (!natSet.has(k)) natSet.set(k, clean);
      }
    }
  }

  const sortAr = (a: string, b: string) => a.localeCompare(b, "ar");
  return {
    cities: Array.from(citySet.values()).sort(sortAr),
    roles: Array.from(roleSet.values()).sort(sortAr),
    nationalities: Array.from(natSet.values()).sort(sortAr),
  };
}

export function computeSmartPresetCounts(
  customers: EnrichedCustomer[],
  rbac: CustomersRbacFlags
): Record<CustomerSmartPresetKey, number> {
  const counts: Record<CustomerSmartPresetKey, number> = {
    READY_FOR_NOMINATION: 0,
    AWAITING_CLIENT_REPLY: 0,
    MULTI_OR_CORPORATE: 0,
    PENDING_DUES: 0,
  };
  for (const c of customers) {
    if (matchesCustomerPreset(c, "READY_FOR_NOMINATION", rbac)) counts.READY_FOR_NOMINATION++;
    if (matchesCustomerPreset(c, "AWAITING_CLIENT_REPLY", rbac)) counts.AWAITING_CLIENT_REPLY++;
    if (matchesCustomerPreset(c, "MULTI_OR_CORPORATE", rbac)) counts.MULTI_OR_CORPORATE++;
    if (!rbac.hideFinancialAmounts && matchesCustomerPreset(c, "PENDING_DUES", rbac)) {
      counts.PENDING_DUES++;
    }
  }
  return counts;
}

// ---------------------------------------------------------------------------
// Deterministic Natural-Language Arabic / English Smart Query Parser
// ---------------------------------------------------------------------------

const CITY_DICTIONARY: Array<{ re: RegExp; ar: string; en: string }> = [
  { re: /(مكه المكرمه|مكه|makkah|mecca)/, ar: "مكة المكرمة", en: "Makkah" },
  { re: /(المدينه المنوره|المدينه|madinah|medina)/, ar: "المدينة المنورة", en: "Madinah" },
  { re: /(الرياض|رياض|riyadh)/, ar: "الرياض", en: "Riyadh" },
  { re: /(جده|jeddah)/, ar: "جدة", en: "Jeddah" },
  { re: /(الدمام|دمام|dammam)/, ar: "الدمام", en: "Dammam" },
  { re: /(الخبر|خبر|khobar)/, ar: "الخبر", en: "Khobar" },
  { re: /(الطايف|طايف|taif)/, ar: "الطائف", en: "Taif" },
  { re: /(ابها|abha)/, ar: "أبها", en: "Abha" },
  { re: /(خميس مشيط|khamis)/, ar: "خميس مشيط", en: "Khamis Mushait" },
  { re: /(تبوك|tabuk)/, ar: "تبوك", en: "Tabuk" },
  { re: /(القصيم|بريده|qassim|buraidah)/, ar: "القصيم", en: "Qassim" },
  { re: /(الاحساء|احساء|الهفوف|ahsa|hofuf)/, ar: "الأحساء", en: "Al-Ahsa" },
  { re: /(حايل|hail)/, ar: "حائل", en: "Hail" },
  { re: /(ينبع|yanbu)/, ar: "ينبع", en: "Yanbu" },
  { re: /(الجبيل|جبيل|jubail)/, ar: "الجبيل", en: "Jubail" },
  { re: /(نجران|najran)/, ar: "نجران", en: "Najran" },
  { re: /(جازان|جيزان|jazan|jizan)/, ar: "جازان", en: "Jazan" },
  { re: /(الباحه|baha)/, ar: "الباحة", en: "Al-Baha" },
];

const NATIONALITY_DICTIONARY: Array<{ re: RegExp; ar: string; en: string }> = [
  { re: /(الفلبين|فلبينيه|فلبيني|فلبين|philippines|filipino|filipina)/, ar: "الفلبين", en: "Philippines" },
  { re: /(كينيا|كينيه|كيني|kenya|kenyan)/, ar: "كينيا", en: "Kenya" },
  { re: /(اوغندا|اوغنديه|اوغندي|uganda|ugandan)/, ar: "أوغندا", en: "Uganda" },
  { re: /(اثيوبيا|اثيوبيه|اثيوبي|ethiopia|ethiopian)/, ar: "إثيوبيا", en: "Ethiopia" },
  { re: /(الهند|هنديه|هندي|india|indian)/, ar: "الهند", en: "India" },
  { re: /(اندونيسيا|اندونيسيه|اندونيسي|indonesia|indonesian)/, ar: "إندونيسيا", en: "Indonesia" },
  { re: /(بنغلاديش|بنجلاديش|بنغالي|بنغاليه|bangladesh|bangladeshi)/, ar: "بنغلاديش", en: "Bangladesh" },
  { re: /(باكستان|باكستانيه|باكستاني|pakistan|pakistani)/, ar: "باكستان", en: "Pakistan" },
  { re: /(سريلانكا|سريلانكيه|سريلانكي|sri\s*lanka|srilankan)/, ar: "سريلانكا", en: "Sri Lanka" },
  { re: /(مصر|مصريه|مصري|egypt|egyptian)/, ar: "مصر", en: "Egypt" },
  { re: /(السودان|سودانيه|سوداني|sudan|sudanese)/, ar: "السودان", en: "Sudan" },
  { re: /(اليمن|يمنيه|يمني|yemen|yemeni)/, ar: "اليمن", en: "Yemen" },
  { re: /(نيبال|نيباليه|نيبالي|nepal|nepali)/, ar: "نيبال", en: "Nepal" },
  { re: /(مدغشقر|madagascar)/, ar: "مدغشقر", en: "Madagascar" },
  { re: /(بوروندي|burundi)/, ar: "بوروندي", en: "Burundi" },
  { re: /(تونس|تونسيه|تونسي|tunisia|tunisian)/, ar: "تونس", en: "Tunisia" },
  { re: /(المغرب|مغربيه|مغربي|morocco|moroccan)/, ar: "المغرب", en: "Morocco" },
];

const ROLE_DICTIONARY: Array<{ re: RegExp; ar: string; en: string }> = [
  { re: /(سايق خاص|سايق عايلي|سايق|driver)/, ar: "سائق خاص", en: "Private Driver" },
  { re: /(عامله منزليه|خادمه منزليه|خادمه|شغاله|عامله|housemaid|domestic worker)/, ar: "عاملة منزلية", en: "Domestic Worker" },
  { re: /(ممرضه منزليه|ممرضه|ممرض|رعايه طبيه|nurse)/, ar: "ممرضة منزلية", en: "Home Nurse" },
  { re: /(مربيه اطفال|مربيه|حاضنه|nanny|babysitter)/, ar: "مربية أطفال", en: "Nanny" },
  { re: /(جليسه مسنين|مقدمه رعايه|مقدم رعايه|رعايه كبار|caregiver)/, ar: "مقدم رعاية", en: "Caregiver" },
  { re: /(طباخه منزليه|طباخه|طباخ|طاهيه|طاهي|chef|cook)/, ar: "طباخة", en: "Cook" },
  { re: /(عامل منزلي|عامل نظافه|عامل|cleaner|worker)/, ar: "عامل منزلي", en: "Domestic Helper" },
  { re: /(فني صيانه|فني|technician)/, ar: "فني", en: "Technician" },
  { re: /(حارس امن|حارس|guard)/, ar: "حارس", en: "Guard" },
  { re: /(مزارع|بستاني|gardener)/, ar: "مزارع", en: "Gardener" },
  { re: /(راعي|shepherd)/, ar: "راعي", en: "Shepherd" },
];

const ARABIC_STOP_WORDS = new Set([
  "عميل",
  "عملاء",
  "العميل",
  "العملاء",
  "طلب",
  "طلبات",
  "الطلب",
  "الطلبات",
  "من",
  "في",
  "علي",
  "عن",
  "مع",
  "الي",
  "لديهم",
  "لديه",
  "لديها",
  "عندهم",
  "عنده",
  "ذوي",
  "الذين",
  "التي",
  "الذي",
  "و",
  "او",
  "معهم",
  "فقط",
  "جميع",
  "كل",
  "حاله",
  "بحاله",
  "ملف",
  "ملفات",
  "for",
  "with",
  "from",
  "in",
  "of",
  "the",
  "clients",
  "customers",
]);

function resolveAgainstAvailable(
  canonical: string,
  available: string[]
): string {
  const normCan = normalizeArabicQuery(canonical);
  const exact = available.find((v) => normalizeArabicQuery(v) === normCan);
  if (exact) return exact;
  const partial = available.find((v) => {
    const nv = normalizeArabicQuery(v);
    return nv.includes(normCan) || normCan.includes(nv);
  });
  return partial || canonical;
}

export interface ParsedNaturalCustomerQuery {
  filters: CustomersFilterState;
  chips: CustomerSmartChip[];
  residualText: string;
  matchedAnyRule: boolean;
  blockedFinancialByRbac: boolean;
}

export function parseNaturalCustomerQuery(
  raw: string,
  options: {
    availableCities: string[];
    availableRoles: string[];
    availableNationalities: string[];
    rbac: CustomersRbacFlags;
  }
): ParsedNaturalCustomerQuery {
  const norm = normalizeArabicQuery(raw);
  const filters: CustomersFilterState = {
    ...INITIAL_CUSTOMERS_FILTER_STATE,
    attributes: [],
  };
  const chips: CustomerSmartChip[] = [];

  if (!norm) {
    return {
      filters,
      chips,
      residualText: "",
      matchedAnyRule: false,
      blockedFinancialByRbac: false,
    };
  }

  let working = norm;
  let blockedFinancialByRbac = false;

  const consume = (pattern: RegExp) => {
    working = working.replace(pattern, " ").replace(/\s+/g, " ").trim();
  };

  // 1. Operational Smart Presets (highest specificity phrases first)
  if (/(جاهزون للترشيح الفوري|جاهزين للترشيح الفوري|جاهز للترشيح الفوري|جاهزون للترشيح|ترشيح فوري|ready for immediate nomination|ready for nomination)/.test(working)) {
    filters.smartPreset = "READY_FOR_NOMINATION";
    chips.push({
      id: "preset:READY_FOR_NOMINATION",
      kind: "preset",
      value: "READY_FOR_NOMINATION",
      labelAr: "فلتر ذكي: جاهزون للترشيح الفوري",
      labelEn: "Smart: Ready for Immediate Nomination",
      fromSmartQuery: true,
    });
    consume(/(جاهزون للترشيح الفوري|جاهزين للترشيح الفوري|جاهز للترشيح الفوري|جاهزون للترشيح|ترشيح فوري|ready for immediate nomination|ready for nomination)/g);
  } else if (/(طلبات متعدده|شركات كبري|متعدده العماله|متعدده الجنسيات|multi[\s-]*worker|corporate accounts)/.test(working)) {
    filters.smartPreset = "MULTI_OR_CORPORATE";
    chips.push({
      id: "preset:MULTI_OR_CORPORATE",
      kind: "preset",
      value: "MULTI_OR_CORPORATE",
      labelAr: "فلتر ذكي: طلبات متعددة / شركات كبرى",
      labelEn: "Smart: Multi-Worker / Corporate",
      fromSmartQuery: true,
    });
    consume(/(طلبات متعدده|شركات كبري|متعدده العماله|متعدده الجنسيات|multi[\s-]*worker|corporate accounts)/g);
  }

  // 2. Client Type (Company vs Individual)
  if (/(شركات|شركه|منشات|منشاه|موسسات|موسسه|سجل تجاري|companies|company|corporate)/.test(working)) {
    filters.customerType = "COMPANY";
    chips.push({
      id: "type:COMPANY",
      kind: "type",
      value: "COMPANY",
      labelAr: "النوع: شركة",
      labelEn: "Type: Company",
      fromSmartQuery: true,
    });
    consume(/(شركات|شركه|منشات|منشاه|موسسات|موسسه|سجل تجاري|companies|company|corporate)/g);
  } else if (/(افراد|فرد|شخصي|هويه وطنيه|اقامه|individuals|individual)/.test(working)) {
    filters.customerType = "INDIVIDUAL";
    chips.push({
      id: "type:INDIVIDUAL",
      kind: "type",
      value: "INDIVIDUAL",
      labelAr: "النوع: فرد",
      labelEn: "Type: Individual",
      fromSmartQuery: true,
    });
    consume(/(افراد|فرد|شخصي|هويه وطنيه|اقامه|individuals|individual)/g);
  }

  // 3. Nomination & Operational Status
  const statusRules: Array<{
    value: CustomerOperationalStatus;
    re: RegExp;
    ar: string;
    en: string;
  }> = [
    {
      value: "AWAITING_CLIENT_RESPONSE",
      re: /(بانتظار رد العميل|ينتظرون رد|بانتظار الرد|متابعه عاجله|awaiting client reply|awaiting response)/,
      ar: "بانتظار رد العميل",
      en: "Awaiting Client Reply",
    },
    {
      value: "AWAITING_NOMINATION",
      re: /(بانتظار الترشيح|انتظار الترشيح|ينتظرون الترشيح|لم يتم الترشيح|awaiting nomination)/,
      ar: "بانتظار الترشيح",
      en: "Awaiting Nomination",
    },
    {
      value: "IN_EXTERNAL_PROCEDURES",
      re: /(في المعاملات الخارجيه|معاملات خارجيه|اجراءات خارجيه|الاجراءات الخارجيه|external procedures)/,
      ar: "في المعاملات الخارجية",
      en: "In External Procedures",
    },
    {
      value: "NO_ACTIVE_REQUEST",
      re: /(بدون طلب نشط|بدون طلبات نشطه|لا يوجد طلب|بلا طلب|no active request)/,
      ar: "بدون طلب نشط",
      en: "No Active Request",
    },
    {
      value: "DELIVERED",
      re: /(تم التسليم|مسلمين|تم تسليمهم|delivered|handed over)/,
      ar: "تم التسليم",
      en: "Delivered",
    },
    {
      value: "RESERVED",
      re: /(محجوزين|محجوز|لديهم حجز|حجز نشط|reserved)/,
      ar: "محجوز",
      en: "Reserved",
    },
    {
      value: "NOMINATED",
      re: /(تم الترشيح|مرشح لهم|مرشحين|nominated)/,
      ar: "تم الترشيح",
      en: "Nominated",
    },
  ];

  for (const sr of statusRules) {
    if (sr.re.test(working)) {
      filters.operationalStatus = sr.value;
      chips.push({
        id: `status:${sr.value}`,
        kind: "status",
        value: sr.value,
        labelAr: `الحالة: ${sr.ar}`,
        labelEn: `Status: ${sr.en}`,
        fromSmartQuery: true,
      });
      consume(new RegExp(sr.re.source, "g"));
      break;
    }
  }

  // 4. Financial & Account Attributes (strictly respect RBAC hideFinancialAmounts)
  const hasDuesRe = /(مستحقات ماليه معلقه|مستحقات معلقه|مستحقات ماليه|مستحقات|مديونيه|غير مسدد|متاخرات ماليه|رصيد غير مسدد|unpaid|pending dues|dues|outstanding)/;
  const fullyPaidRe = /(مسدد بالكامل|مسددين بالكامل|خالص السداد|مسدد|fully paid|paid in full)/;

  if (hasDuesRe.test(working)) {
    if (options.rbac.hideFinancialAmounts) {
      blockedFinancialByRbac = true;
    } else {
      filters.attributes.push("HAS_DUES");
      chips.push({
        id: "attr:HAS_DUES",
        kind: "attribute",
        value: "HAS_DUES",
        labelAr: "المالية: لديهم مستحقات مالية",
        labelEn: "Finance: Unpaid Dues",
        fromSmartQuery: true,
      });
    }
    consume(new RegExp(hasDuesRe.source, "g"));
  } else if (fullyPaidRe.test(working)) {
    if (options.rbac.hideFinancialAmounts) {
      blockedFinancialByRbac = true;
    } else {
      filters.attributes.push("FULLY_PAID");
      chips.push({
        id: "attr:FULLY_PAID",
        kind: "attribute",
        value: "FULLY_PAID",
        labelAr: "المالية: مسدد بالكامل",
        labelEn: "Finance: Fully Paid",
        fromSmartQuery: true,
      });
    }
    consume(new RegExp(fullyPaidRe.source, "g"));
  }

  const sharedFamilyRe = /(حساب عايلي مشترك|عايله مشتركه|جوال عايلي|رقم عايلي|عايلي مشترك|مشترك عايلي|shared family)/;
  if (sharedFamilyRe.test(working)) {
    filters.attributes.push("SHARED_FAMILY");
    chips.push({
      id: "attr:SHARED_FAMILY",
      kind: "attribute",
      value: "SHARED_FAMILY",
      labelAr: "الملف: حساب عائلي مشترك",
      labelEn: "Account: Shared Family",
      fromSmartQuery: true,
    });
    consume(new RegExp(sharedFamilyRe.source, "g"));
  }

  const noWaRe = /(غير موافقين علي واتساب|غير موافق علي واتساب|بدون واتساب|لا يوافق علي واتساب|رافض واتساب|no whatsapp|without whatsapp)/;
  const yesWaRe = /(موافقين علي واتساب|موافق علي واتساب|موافقه واتساب|مفعل واتساب|واتساب موافق|whatsapp consent|whatsapp)/;
  if (noWaRe.test(working)) {
    filters.attributes.push("WHATSAPP_NO_CONSENT");
    chips.push({
      id: "attr:WHATSAPP_NO_CONSENT",
      kind: "attribute",
      value: "WHATSAPP_NO_CONSENT",
      labelAr: "واتساب: غير موافق",
      labelEn: "WhatsApp: No Consent",
      fromSmartQuery: true,
    });
    consume(new RegExp(noWaRe.source, "g"));
  } else if (yesWaRe.test(working)) {
    filters.attributes.push("WHATSAPP_CONSENT");
    chips.push({
      id: "attr:WHATSAPP_CONSENT",
      kind: "attribute",
      value: "WHATSAPP_CONSENT",
      labelAr: "واتساب: موافق",
      labelEn: "WhatsApp: Consented",
      fromSmartQuery: true,
    });
    consume(new RegExp(yesWaRe.source, "g"));
  }

  // 5. City Detection (dynamic dataset cities first, then built-in Saudi dictionary)
  let matchedCity: string | null = null;
  const sortedCities = [...options.availableCities].sort((a, b) => b.length - a.length);
  for (const city of sortedCities) {
    const nc = normalizeArabicQuery(city);
    if (nc && working.includes(nc)) {
      matchedCity = city;
      working = working.replace(nc, " ").replace(/\s+/g, " ").trim();
      break;
    }
  }
  if (!matchedCity) {
    for (const entry of CITY_DICTIONARY) {
      if (entry.re.test(working)) {
        matchedCity = resolveAgainstAvailable(entry.ar, options.availableCities);
        consume(new RegExp(entry.re.source, "g"));
        break;
      }
    }
  }
  if (matchedCity) {
    filters.city = matchedCity;
    chips.push({
      id: `city:${matchedCity}`,
      kind: "city",
      value: matchedCity,
      labelAr: `المدينة: ${matchedCity}`,
      labelEn: `City: ${matchedCity}`,
      fromSmartQuery: true,
    });
  }

  // 6. Requested Role / Profession Detection (dynamic dataset roles first, then dictionary)
  let matchedRole: string | null = null;
  const sortedRoles = [...options.availableRoles].sort((a, b) => b.length - a.length);
  for (const role of sortedRoles) {
    const nr = normalizeArabicQuery(role);
    if (nr && working.includes(nr)) {
      matchedRole = role;
      working = working.replace(nr, " ").replace(/\s+/g, " ").trim();
      break;
    }
  }
  if (!matchedRole) {
    for (const entry of ROLE_DICTIONARY) {
      if (entry.re.test(working)) {
        matchedRole = resolveAgainstAvailable(entry.ar, options.availableRoles);
        consume(new RegExp(entry.re.source, "g"));
        break;
      }
    }
  }
  if (matchedRole) {
    filters.role = matchedRole;
    chips.push({
      id: `role:${matchedRole}`,
      kind: "role",
      value: matchedRole,
      labelAr: `المهنة: ${matchedRole}`,
      labelEn: `Role: ${matchedRole}`,
      fromSmartQuery: true,
    });
  }

  // 7. Requested Nationality Detection (dynamic dataset nationalities first, then dictionary)
  let matchedNat: string | null = null;
  const sortedNats = [...options.availableNationalities].sort((a, b) => b.length - a.length);
  for (const nat of sortedNats) {
    const nn = normalizeArabicQuery(nat);
    if (nn && working.includes(nn)) {
      matchedNat = nat;
      working = working.replace(nn, " ").replace(/\s+/g, " ").trim();
      break;
    }
  }
  if (!matchedNat) {
    for (const entry of NATIONALITY_DICTIONARY) {
      if (entry.re.test(working)) {
        matchedNat = resolveAgainstAvailable(entry.ar, options.availableNationalities);
        consume(new RegExp(entry.re.source, "g"));
        break;
      }
    }
  }
  if (matchedNat) {
    filters.nationality = matchedNat;
    chips.push({
      id: `nationality:${matchedNat}`,
      kind: "nationality",
      value: matchedNat,
      labelAr: `الجنسية: ${matchedNat}`,
      labelEn: `Nationality: ${matchedNat}`,
      fromSmartQuery: true,
    });
  }

  // 8. Clean residual free-text tokens (removing Arabic filler stop-words only if rules matched)
  const matchedAnyRule = chips.length > 0 || blockedFinancialByRbac;
  const residualTokens = working
    .split(" ")
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && (!matchedAnyRule || !ARABIC_STOP_WORDS.has(t)));
  const residualText = residualTokens.join(" ").trim();

  if (residualText) {
    chips.push({
      id: `text:${residualText}`,
      kind: "text",
      value: residualText,
      labelAr: `بحث: ${residualText}`,
      labelEn: `Search: ${residualText}`,
      fromSmartQuery: matchedAnyRule,
    });
  }

  return {
    filters,
    chips,
    residualText,
    matchedAnyRule,
    blockedFinancialByRbac,
  };
}

export function buildActiveFilterChips(
  filters: CustomersFilterState,
  smartOriginKeys: Set<string>,
  lang: "ar" | "en"
): CustomerSmartChip[] {
  const chips: CustomerSmartChip[] = [];

  if (filters.smartPreset) {
    const def = SMART_PRESET_DEFINITIONS.find((p) => p.key === filters.smartPreset);
    if (def) {
      chips.push({
        id: `preset:${def.key}`,
        kind: "preset",
        value: def.key,
        labelAr: `فلتر ذكي: ${def.ar}`,
        labelEn: `Smart: ${def.en}`,
        fromSmartQuery: true,
      });
    }
  }

  if (filters.customerType !== "ALL") {
    chips.push({
      id: `type:${filters.customerType}`,
      kind: "type",
      value: filters.customerType,
      labelAr: filters.customerType === "COMPANY" ? "النوع: شركة" : "النوع: فرد",
      labelEn: filters.customerType === "COMPANY" ? "Type: Company" : "Type: Individual",
      fromSmartQuery: smartOriginKeys.has(`type:${filters.customerType}`),
    });
  }

  if (filters.operationalStatus !== "ALL") {
    const opt = OPERATIONAL_STATUS_OPTIONS.find((o) => o.value === filters.operationalStatus);
    if (opt) {
      chips.push({
        id: `status:${opt.value}`,
        kind: "status",
        value: opt.value,
        labelAr: `الحالة: ${opt.ar}`,
        labelEn: `Status: ${opt.en}`,
        fromSmartQuery: smartOriginKeys.has(`status:${opt.value}`),
      });
    }
  }

  if (filters.city) {
    chips.push({
      id: `city:${filters.city}`,
      kind: "city",
      value: filters.city,
      labelAr: `المدينة: ${filters.city}`,
      labelEn: `City: ${filters.city}`,
      fromSmartQuery: smartOriginKeys.has(`city:${filters.city}`),
    });
  }

  if (filters.role) {
    chips.push({
      id: `role:${filters.role}`,
      kind: "role",
      value: filters.role,
      labelAr: `المهنة: ${filters.role}`,
      labelEn: `Role: ${filters.role}`,
      fromSmartQuery: smartOriginKeys.has(`role:${filters.role}`),
    });
  }

  if (filters.nationality) {
    chips.push({
      id: `nationality:${filters.nationality}`,
      kind: "nationality",
      value: filters.nationality,
      labelAr: `الجنسية: ${filters.nationality}`,
      labelEn: `Nationality: ${filters.nationality}`,
      fromSmartQuery: smartOriginKeys.has(`nationality:${filters.nationality}`),
    });
  }

  for (const attr of filters.attributes) {
    const opt = FINANCIAL_ATTRIBUTE_OPTIONS.find((a) => a.value === attr);
    if (opt) {
      chips.push({
        id: `attr:${attr}`,
        kind: "attribute",
        value: attr,
        labelAr: opt.ar,
        labelEn: opt.en,
        fromSmartQuery: smartOriginKeys.has(`attr:${attr}`),
      });
    }
  }

  void lang;
  return chips;
}

export function countActiveStructuredFilters(filters: CustomersFilterState): number {
  let count = 0;
  if (filters.customerType !== "ALL") count++;
  if (filters.operationalStatus !== "ALL") count++;
  if (filters.city) count++;
  if (filters.role) count++;
  if (filters.nationality) count++;
  count += filters.attributes.length;
  return count;
}

export function getOperationalStatusBadgeMeta(
  status: CustomerOperationalStatus | string | undefined,
  lang: "ar" | "en"
): { label: string; cls: string; dotCls: string } {
  switch (status) {
    case "IN_EXTERNAL_PROCEDURES":
      return {
        label: lang === "ar" ? "في المعاملات الخارجية" : "External Procedures",
        cls: "bg-[#17243A]/10 text-[#17243A] border-[#17243A]/25",
        dotCls: "bg-[#17243A]",
      };
    case "RESERVED":
      return {
        label: lang === "ar" ? "محجوز" : "Reserved",
        cls: "bg-indigo-50 text-indigo-800 border-indigo-200",
        dotCls: "bg-indigo-600",
      };
    case "AWAITING_CLIENT_RESPONSE":
      return {
        label: lang === "ar" ? "بانتظار رد العميل" : "Awaiting Client Reply",
        cls: "bg-amber-50 text-amber-800 border-amber-200",
        dotCls: "bg-[#D69A36]",
      };
    case "NOMINATED":
      return {
        label: lang === "ar" ? "تم الترشيح" : "Nominated",
        cls: "bg-[#F0F8F8] text-[#167D83] border-[#167D83]/30",
        dotCls: "bg-[#167D83]",
      };
    case "AWAITING_NOMINATION":
      return {
        label: lang === "ar" ? "بانتظار الترشيح" : "Awaiting Nomination",
        cls: "bg-[#FFFBEB] text-[#9A6312] border-[#D69A36]/45",
        dotCls: "bg-[#D69A36]",
      };
    case "DELIVERED":
      return {
        label: lang === "ar" ? "تم التسليم" : "Delivered",
        cls: "bg-emerald-50 text-emerald-800 border-emerald-200",
        dotCls: "bg-emerald-600",
      };
    default:
      return {
        label: lang === "ar" ? "بدون طلب نشط" : "No Active Request",
        cls: "bg-slate-100 text-slate-600 border-slate-200",
        dotCls: "bg-slate-400",
      };
  }
}

/**
 * Strictly constructs a safe https://wa.me URL from validated ASCII digits only.
 * Returns null if client phones are masked by RBAC or if phone digits are invalid.
 */
export function buildSafeWhatsAppUrl(params: {
  whatsappPhoneDigits?: string | null;
  hideClientPhones: boolean;
  message?: string;
}): string | null {
  if (params.hideClientPhones) return null;
  const digits = (params.whatsappPhoneDigits || "").replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  const base = `https://wa.me/${digits}`;
  if (!params.message?.trim()) return base;
  return `${base}?text=${encodeURIComponent(params.message.trim())}`;
}

/**
 * Generates a persuasive, client-ready WhatsApp proposal message for an approved candidate.
 * Strictly omits confidential internal fields (Passport Number & External Agency / CV Source)
 * and omits expected salary whenever financial figures are masked by RBAC.
 */
export function buildWhatsAppCandidateProposalMessage(params: {
  customer: EnrichedCustomer;
  candidate: SuggestedApprovedCandidate;
  officeNameAr?: string | null;
  officeNameEn?: string | null;
  hideFinancialAmounts: boolean;
  lang: "ar" | "en";
}): string {
  const { customer, candidate, officeNameAr, officeNameEn, hideFinancialAmounts, lang } = params;
  const clientDisplay = customer.companyName
    ? `${customer.companyName} (${customer.fullName})`
    : customer.fullName;
  const officeAr = officeNameAr || "مكتب وسيط التعاون للاستقدام";
  const officeEn = officeNameEn || "WASIT Al-Taawun Recruitment";

  if (lang === "en") {
    const reqConditions: string[] = [
      `Role: ${candidate.requestedProfession}`,
      `Nationality: ${candidate.requestedNationality}`,
      ...(candidate.requestedReligion ? [`Religion: ${candidate.requestedReligion}`] : []),
      ...(candidate.requestedRequireGcc ? ["Prior GCC Experience Required"] : []),
      ...(candidate.requestedNotes ? [`Notes: ${candidate.requestedNotes}`] : []),
    ];
    const matchPoints = candidate.matchReasonsEn.slice(0, 4);
    return [
      `Hello ${clientDisplay},`,
      `Greetings from ${officeEn}.`,
      `Regarding your recruitment request (${candidate.requestCode}), we are pleased to nominate an approved candidate who matches your criteria:`,
      ``,
      `Your Requested Requirements:`,
      `• ${reqConditions.join(" | ")}`,
      ``,
      `Why This Candidate Fits Your Request (${candidate.matchScore}% Match):`,
      ...(matchPoints.length > 0
        ? matchPoints.map((r) => `✓ ${r}`)
        : [`✓ Matches requested ${candidate.requestedProfession} (${candidate.requestedNationality})`]),
      ``,
      `Approved Candidate Highlights:`,
      `• Full Name: ${candidate.fullName}`,
      `• Nationality: ${candidate.nationality}`,
      `• Age: ${candidate.age} years`,
      `• Experience: ${candidate.experienceYears} years${candidate.gccExperience ? " (Includes GCC Experience)" : ""}`,
      ...(candidate.skills.length > 0 ? [`• Key Skills: ${candidate.skills.join(", ")}`] : []),
      `• Intro Video: ${candidate.hasVideo ? "Available upon request" : "Available during interview"}`,
      ...(!hideFinancialAmounts && candidate.expectedSalarySar
        ? [`• Expected Salary: ${candidate.expectedSalarySar.toLocaleString("en-US")} SAR / month`]
        : []),
      ``,
      `Please reply with your confirmation to proceed with booking or scheduling a quick WhatsApp interview.`,
    ].join("\n");
  }

  const reqConditionsAr: string[] = [
    `المهنة: ${candidate.requestedProfession}`,
    `الجنسية: ${candidate.requestedNationality}`,
    ...(candidate.requestedReligion ? [`الديانة: ${candidate.requestedReligion}`] : []),
    ...(candidate.requestedRequireGcc ? ["اشتراط خبرة خليجية سابقة"] : []),
    ...(candidate.requestedNotes ? [`شروط إضافية: ${candidate.requestedNotes}`] : []),
  ];
  const matchPointsAr = candidate.matchReasonsAr.slice(0, 4);

  return [
    `السلام عليكم ورحمة الله وبركاته،`,
    `الأستاذ / ${clientDisplay} المحترم،`,
    `تحية طيبة من ${officeAr}،`,
    ``,
    `إشارةً إلى طلب الاستقدام الخاص بكم رقم (${candidate.requestCode})، يسعدنا ترشيح مرشحة معتمدة ومتاحة تلبي شروط طلبكم بعناية:`,
    ``,
    `📌 ملخص طلبكم وشروطكم:`,
    `• ${reqConditionsAr.join(" · ")}`,
    ``,
    `✅ كيف تلبي هذه المرشحة طلبكم (نسبة التطابق ${candidate.matchScore}%):`,
    ...(matchPointsAr.length > 0
      ? matchPointsAr.map((r) => `• ${r}`)
      : [`• مطابقة للمهنة المطلوبة (${candidate.requestedProfession}) والجنسية (${candidate.requestedNationality})`]),
    ``,
    `🌟 أبرز بيانات ومميزات المرشحة المعتمدة:`,
    `• الاسم الكامل: ${candidate.fullName}`,
    `• الجنسية: ${candidate.nationality}`,
    `• العمر: ${candidate.age} سنة`,
    `• سنوات الخبرة: ${candidate.experienceYears} سنوات${candidate.gccExperience ? " (لديها خبرة خليجية سابقة)" : ""}`,
    ...(candidate.skills.length > 0 ? [`• المهارات الرئيسية: ${candidate.skills.join("، ")}`] : []),
    `• الفيديو التعريفي: ${candidate.hasVideo ? "متوفر وجاهز للعرض" : "متاح خلال المقابلة"}`,
    ...(!hideFinancialAmounts && candidate.expectedSalarySar
      ? [`• الراتب المتوقع: ${candidate.expectedSalarySar.toLocaleString("en-US")} ريال شهرياً`]
      : []),
    ``,
    `يسعدنا ردكم بالموافقة أو طلب جدولة مقابلة سريعة لنباشر الحجز واستكمال الإجراءات الخارجية فوراً بإذن الله.`,
  ].join("\n");
}

