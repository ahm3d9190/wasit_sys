import type { InterviewAttempt, InterviewFeatureFlags, InterviewRecord } from "../shared/types.ts";
import type { Lang } from "../i18n.tsx";

export interface EnrichedInterviewAttempt extends InterviewAttempt {
  whatsappPhoneRaw?: string;
}

export interface EnrichedInterview extends Omit<InterviewRecord, "attempts"> {
  attempts: EnrichedInterviewAttempt[];
  candidateCode: string;
  candidateName: string;
  candidateNationality: string;
  candidateProfession: string;
  candidateAge: number | null;
  candidateReligion: string;
  candidateExperienceYears: number;
  candidateGccExperience: boolean;
  candidateSkills: string[];
  candidateExpectedSalarySar: number;
  candidateHasVideo: boolean;
  candidateInternalScore: number | null;
  candidateInternalNotes: string | null;
  candidateMedicalStatus: "FIT" | "PENDING" | "UNFIT";
  candidateStatus: string;
  candidateSafeMarkdown: string;
  candidateSafeDocuments: Array<{
    id: string;
    docType: string;
    fileName: string;
    mimeType: string;
  }>;
  customerCode: string;
  customerName: string;
  customerType: "INDIVIDUAL" | "COMPANY";
  customerPhone: string;
  customerPhoneRaw: string;
  customerPhoneMasked: boolean;
  customerConsentNotifications: boolean;
  offerCode: string;
  offerStatus: string;
  lineItemId: string;
  requestCode: string;
  coordinatorName: string;
  reservationId: string | null;
  reservationCode: string | null;
}

export interface EnrichedOpenOffer {
  id: string;
  code: string;
  status: string;
  requestId: string;
  requestCode: string;
  lineItemId: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerPhoneRaw: string;
  customerConsentNotifications: boolean;
  candidateId: string;
  candidateName: string;
  candidateNationality: string;
  candidateProfession: string;
  hasActiveScheduled: boolean;
}

export interface InterviewRbac {
  canView: boolean;
  canSchedule: boolean;
  canReschedule: boolean;
  canRecordOutcome: boolean;
  canCancel: boolean;
  canManageSettings: boolean;
  canManageRequests: boolean;
  hideClientPhones: boolean;
  countryScopedAccess: boolean;
  delegateCountry: string | null;
}

export interface InterviewKpiCounts {
  today: number;
  upcoming: number;
  awaitingOutcome: number;
  acceptedPendingBooking: number;
}

export interface InterviewConflictItem {
  interviewId: string;
  offerCode: string;
  candidateName: string;
  customerName: string;
  scheduledAt: string;
  conflictType: "CLIENT" | "CANDIDATE" | "DELEGATE";
  diffMinutes: number;
}

export interface InterviewsApiPayload {
  interviews: EnrichedInterview[];
  openOffers: EnrichedOpenOffer[];
  features: InterviewFeatureFlags;
  rbac: InterviewRbac;
  kpiCounts: InterviewKpiCounts;
}

export type InterviewPresetKey =
  | "ALL"
  | "TODAY"
  | "AWAITING_OUTCOME"
  | "ACCEPTED"
  | "NO_SHOW_RETRY"
  | "POSTPONED_CANCELLED";

export interface InterviewSmartChip {
  key: string;
  labelAr: string;
  labelEn: string;
}

export const QUICK_OUTCOME_TAGS: Array<{ id: string; ar: string; en: string }> = [
  {
    id: "languages",
    ar: "تتحدث العربية/الإنجليزية جيداً",
    en: "Speaks Arabic/English well",
  },
  {
    id: "presentation",
    ar: "مظهر لائق ومتعاونة",
    en: "Presentable and cooperative",
  },
  {
    id: "second_interview",
    ar: "العميل طلب مقابلة ثانية مع العائلة",
    en: "Client requested second interview with family",
  },
  {
    id: "needs_review_time",
    ar: "يحتاج مهلة للمراجعة",
    en: "Client needs time to review",
  },
];

interface CountryTimezoneInfo {
  tz: string;
  cityAr: string;
  cityEn: string;
  patterns: RegExp[];
}

const COUNTRY_TIMEZONES: CountryTimezoneInfo[] = [
  { tz: "Asia/Manila", cityAr: "مانيلا (الفلبين)", cityEn: "Manila (Philippines)", patterns: [/فلبين/i, /philippines/i, /filipino/i] },
  { tz: "Africa/Nairobi", cityAr: "نيروبي (كينيا)", cityEn: "Nairobi (Kenya)", patterns: [/كينيا/i, /kenya/i] },
  { tz: "Africa/Accra", cityAr: "أكرا (غانا)", cityEn: "Accra (Ghana)", patterns: [/غانا/i, /ghana/i] },
  { tz: "Africa/Addis_Ababa", cityAr: "أديس أبابا (إثيوبيا)", cityEn: "Addis Ababa (Ethiopia)", patterns: [/إثيوبيا|اثيوبيا/i, /ethiopia/i] },
  { tz: "Africa/Kampala", cityAr: "كمبالا (أوغندا)", cityEn: "Kampala (Uganda)", patterns: [/أوغندا|اوغندا/i, /uganda/i] },
  { tz: "Asia/Kolkata", cityAr: "نيودلهي (الهند)", cityEn: "New Delhi (India)", patterns: [/هند/i, /india/i] },
  { tz: "Asia/Jakarta", cityAr: "جاكرتا (إندونيسيا)", cityEn: "Jakarta (Indonesia)", patterns: [/إندونيسيا|اندونيسيا/i, /indonesia/i] },
  { tz: "Asia/Dhaka", cityAr: "دكا (بنغلاديش)", cityEn: "Dhaka (Bangladesh)", patterns: [/بنغلاديش|بنجلاديش/i, /bangladesh/i] },
  { tz: "Asia/Colombo", cityAr: "كولومبو (سريلانكا)", cityEn: "Colombo (Sri Lanka)", patterns: [/سريلانكا/i, /sri\s*lanka/i] },
  { tz: "Asia/Karachi", cityAr: "إسلام آباد (باكستان)", cityEn: "Islamabad (Pakistan)", patterns: [/باكستان/i, /pakistan/i] },
  { tz: "Asia/Kathmandu", cityAr: "كاتماندو (نيبال)", cityEn: "Kathmandu (Nepal)", patterns: [/نيبال/i, /nepal/i] },
  { tz: "Asia/Ho_Chi_Minh", cityAr: "هو تشي منه (فيتنام)", cityEn: "Ho Chi Minh (Vietnam)", patterns: [/فيتنام/i, /vietnam/i] },
];

export interface LocalTimeConversionHint {
  riyadhTime: string;
  candidateCity: string;
  candidateTime: string;
  timeZone: string;
}

export function getCandidateLocalTimeHint(
  scheduledIso: string | null | undefined,
  nationality: string | null | undefined,
  lang: Lang
): LocalTimeConversionHint | null {
  if (!scheduledIso || !nationality) return null;
  const date = new Date(scheduledIso);
  if (!Number.isFinite(date.getTime())) return null;

  const matched = COUNTRY_TIMEZONES.find((c) => c.patterns.some((re) => re.test(nationality)));
  if (!matched) return null;

  const fmtOpts: Intl.DateTimeFormatOptions = {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    hour12: true,
  };
  try {
    const riyadhTime = new Intl.DateTimeFormat("en-GB", { ...fmtOpts, timeZone: "Asia/Riyadh" }).format(date);
    const candidateTime = new Intl.DateTimeFormat("en-GB", { ...fmtOpts, timeZone: matched.tz }).format(date);
    return {
      riyadhTime,
      candidateCity: lang === "ar" ? matched.cityAr : matched.cityEn,
      candidateTime,
      timeZone: matched.tz,
    };
  } catch {
    return null;
  }
}

export function isWithinStartWindow(scheduledIso: string | null | undefined, nowMs = Date.now()): boolean {
  if (!scheduledIso) return false;
  const ms = new Date(scheduledIso).getTime();
  if (!Number.isFinite(ms)) return false;
  const diffMin = (ms - nowMs) / 60_000;
  // Active from 10 minutes before start up to 45 minutes after start
  return diffMin <= 10 && diffMin >= -45;
}

export function toDatetimeLocalValue(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  if (!Number.isFinite(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromDatetimeLocalValue(localStr: string): string {
  const d = new Date(localStr);
  if (!Number.isFinite(d.getTime())) return "";
  return d.toISOString();
}

export function buildWhatsAppLink(rawPhone: string | null | undefined, message: string): string | null {
  if (!rawPhone || rawPhone.includes("*")) return null;
  let digits = rawPhone.replace(/[^\d]/g, "");
  if (!digits) return null;
  if (digits.startsWith("05") && digits.length === 10) {
    digits = `966${digits.slice(1)}`;
  } else if (digits.startsWith("5") && digits.length === 9) {
    digits = `966${digits}`;
  }
  if (digits.length < 10) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export type InterviewMessageAudience = "CLIENT" | "DELEGATE";

export interface InterviewMessageTemplate {
  id: string;
  nameAr: string;
  nameEn: string;
  audience: InterviewMessageAudience;
  lang: Lang;
  body: string;
  isBuiltIn?: boolean;
}

export const INTERVIEW_TEMPLATES_STORAGE_KEY = "wasit_interview_msg_templates_v1";

export const INTERNAL_CODE_PATTERN =
  /\b(?:OFF|REQ|CND|EXT|CLI|RSV|INT|INV|QUO)-\d{4}-\d+\b|\b(?:OFF|REQ|CND|EXT|CLI|RSV|INT)-\d+\b/gi;

export function detectInternalCodesInText(text: string): string[] {
  const matches = String(text || "").match(INTERNAL_CODE_PATTERN) || [];
  return Array.from(new Set(matches.map((m) => m.toUpperCase())));
}

export function stripInternalCodesForExternal(text: string): string {
  return String(text || "")
    .replace(/\s*\(\s*(?:OFF|REQ|CND|EXT|CLI|RSV|INT|INV|QUO)-\d{4}-\d+\s*\)/gi, "")
    .replace(/\s*\[\s*(?:OFF|REQ|CND|EXT|CLI|RSV|INT|INV|QUO)-\d{4}-\d+\s*\]/gi, "")
    .replace(/\s*(?:بخصوص العرض|عرض رقم|رقم العرض|رقم الطلب|للعرض|Offer|Request)\s*:?\s*(?:OFF|REQ|CND|EXT|CLI|RSV|INT)-\d{4}-\d+/gi, "")
    .replace(INTERNAL_CODE_PATTERN, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ \n/g, "\n")
    .replace(/ :\s*$/gm, "")
    .trim();
}

export const INTERVIEW_TEMPLATE_PLACEHOLDERS: Array<{
  token: string;
  labelAr: string;
  labelEn: string;
  audience?: InterviewMessageAudience;
}> = [
  { token: "{clientName}", labelAr: "اسم العميل", labelEn: "Client Name" },
  { token: "{candidateName}", labelAr: "اسم المرشحة / المرشح", labelEn: "Candidate Name" },
  { token: "{nationality}", labelAr: "الجنسية", labelEn: "Nationality" },
  { token: "{profession}", labelAr: "المهنة", labelEn: "Profession" },
  { token: "{dateTime}", labelAr: "الموعد (توقيت الرياض)", labelEn: "Date & Time (Riyadh)" },
  { token: "{officeName}", labelAr: "اسم المكتب", labelEn: "Office Name" },
  { token: "{meetingLine}", labelAr: "سطر رابط المقابلة (إن وجد)", labelEn: "Meeting Link Line" },
  { token: "{localTimeLine}", labelAr: "توقيت بلد المرشحة", labelEn: "Candidate Local Time", audience: "DELEGATE" },
];

export const DEFAULT_INTERVIEW_MESSAGE_TEMPLATES: InterviewMessageTemplate[] = [
  {
    id: "tpl-client-reminder-ar",
    nameAr: "تذكير موعد المقابلة (قياسي)",
    nameEn: "Standard Interview Reminder",
    audience: "CLIENT",
    lang: "ar",
    isBuiltIn: true,
    body: `السلام عليكم أ/ {clientName}،
تذكير ودي بموعد مقابلة الواتساب المجدولة مع {officeName}:
- المرشح/ـة: {candidateName} ({nationality} — {profession})
- الموعد (بتوقيت الرياض): {dateTime}{meetingLine}
نسعد بخدمتكم، ونأمل تأكيد جاهزيتكم في الموعد.`,
  },
  {
    id: "tpl-client-today-ar",
    nameAr: "تأكيد مقابلة اليوم (مختصر)",
    nameEn: "Today's Interview Confirmation",
    audience: "CLIENT",
    lang: "ar",
    isBuiltIn: true,
    body: `السلام عليكم أ/ {clientName}،
نذكّركم بأن موعد مقابلتكم اليوم مع {candidateName} ({profession} — {nationality}) سيكون الساعة {dateTime} بتوقيت الرياض عبر واتساب.{meetingLine}
نرجو التواصل في حال رغبتم بتعديل الموعد. مع تحيات {officeName}.`,
  },
  {
    id: "tpl-client-30m-ar",
    nameAr: "تذكير قبل الموعد بنصف ساعة",
    nameEn: "30-Minute Reminder",
    audience: "CLIENT",
    lang: "ar",
    isBuiltIn: true,
    body: `السلام عليكم أ/ {clientName}،
يتبقى وقت قصير على موعد مقابلة الواتساب مع {candidateName} ({nationality} — {profession}) عند الساعة {dateTime} بتوقيت الرياض.{meetingLine}
بانتظار جاهزيتكم، ويسعد فريق {officeName} بخدمتكم.`,
  },
  {
    id: "tpl-client-noshow-ar",
    nameAr: "متابعة بعد عدم الرد وإعادة التنسيق",
    nameEn: "No-Show Follow-up & Reschedule",
    audience: "CLIENT",
    lang: "ar",
    isBuiltIn: true,
    body: `السلام عليكم أ/ {clientName}،
حاولنا التواصل معكم في موعد المقابلة المحدد مع {candidateName} ({profession}) ولم نتمكن من الوصول إليكم.
نرحب بتحديد موعد بديل يناسبكم لإعادة تنسيق المقابلة في أقرب وقت.
مع خالص التحية، {officeName}.`,
  },
  {
    id: "tpl-client-reminder-en",
    nameAr: "تذكير العميل (English)",
    nameEn: "Client Interview Reminder (EN)",
    audience: "CLIENT",
    lang: "en",
    isBuiltIn: true,
    body: `Hello {clientName},
This is a friendly reminder from {officeName} for your scheduled WhatsApp interview:
- Candidate: {candidateName} ({nationality} — {profession})
- Scheduled Time (Riyadh): {dateTime}{meetingLine}
Please confirm your availability. We look forward to assisting you.`,
  },
  {
    id: "tpl-delegate-reminder-en",
    nameAr: "تذكير المندوب / المرشحة (English)",
    nameEn: "Delegate / Candidate Reminder (EN)",
    audience: "DELEGATE",
    lang: "en",
    isBuiltIn: true,
    body: `Hello,
Interview reminder from {officeName}:
- Candidate: {candidateName} ({profession})
- Riyadh Time: {dateTime}{localTimeLine}{meetingLine}
Please ensure the candidate is ready 10 minutes before the call with a stable internet connection.`,
  },
  {
    id: "tpl-delegate-reminder-ar",
    nameAr: "تذكير المندوب / المرشحة (عربي)",
    nameEn: "Delegate / Candidate Reminder (AR)",
    audience: "DELEGATE",
    lang: "ar",
    isBuiltIn: true,
    body: `مرحباً،
تذكير بموعد مقابلة مرشح/ـة عبر {officeName}:
- المرشح/ـة: {candidateName} ({profession})
- بتوقيت الرياض: {dateTime}{localTimeLine}{meetingLine}
يرجى التأكد من جاهزية المرشح/ـة واتصال الإنترنت قبل الموعد بـ 10 دقائق.`,
  },
];

export function loadInterviewMessageTemplates(): InterviewMessageTemplate[] {
  try {
    const raw = window.localStorage.getItem(INTERVIEW_TEMPLATES_STORAGE_KEY);
    if (!raw) return [...DEFAULT_INTERVIEW_MESSAGE_TEMPLATES];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [...DEFAULT_INTERVIEW_MESSAGE_TEMPLATES];
    }
    const clean = parsed.filter(
      (x): x is InterviewMessageTemplate =>
        Boolean(
          x &&
            typeof x.id === "string" &&
            typeof x.nameAr === "string" &&
            typeof x.body === "string" &&
            (x.audience === "CLIENT" || x.audience === "DELEGATE") &&
            (x.lang === "ar" || x.lang === "en")
        )
    );
    return clean.length > 0 ? clean : [...DEFAULT_INTERVIEW_MESSAGE_TEMPLATES];
  } catch {
    return [...DEFAULT_INTERVIEW_MESSAGE_TEMPLATES];
  }
}

export function saveInterviewMessageTemplates(templates: InterviewMessageTemplate[]): void {
  try {
    window.localStorage.setItem(INTERVIEW_TEMPLATES_STORAGE_KEY, JSON.stringify(templates));
  } catch {
    // ignore storage quota errors
  }
}

export function renderInterviewMessageTemplate(
  templateBody: string,
  iv: EnrichedInterview,
  officeName: string,
  lang: Lang
): string {
  const latest = iv.attempts[0];
  const dtStr = latest
    ? new Date(latest.scheduledAt).toLocaleString(lang === "ar" ? "ar-SA-u-nu-latn" : "en-GB", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "-";
  const meetingLine = latest?.meetingUrl
    ? lang === "ar"
      ? `\n- رابط المقابلة: ${latest.meetingUrl}`
      : `\n- Meeting Link: ${latest.meetingUrl}`
    : "";
  const tzHint = getCandidateLocalTimeHint(latest?.scheduledAt, iv.candidateNationality, lang);
  const localTimeLine = tzHint
    ? lang === "ar"
      ? `\n- التوقيت المحلي (${tzHint.candidateCity}): ${tzHint.candidateTime}`
      : `\n- Local Time (${tzHint.candidateCity}): ${tzHint.candidateTime}`
    : "";

  return templateBody
    .replace(/\{clientName\}|\{اسم_العميل\}/g, iv.customerName || "-")
    .replace(/\{candidateName\}|\{اسم_المرشح\}|\{اسم_المرشحة\}/g, iv.candidateName || "-")
    .replace(/\{nationality\}|\{الجنسية\}/g, iv.candidateNationality || "-")
    .replace(/\{profession\}|\{المهنة\}/g, iv.candidateProfession || "-")
    .replace(/\{dateTime\}|\{الموعد\}/g, dtStr)
    .replace(/\{officeName\}|\{اسم_المكتب\}/g, officeName || "وسيط التعاون للاستقدام")
    .replace(/\{meetingLine\}|\{رابط_المقابلة\}/g, meetingLine)
    .replace(/\{localTimeLine\}|\{توقيت_المرشح\}/g, localTimeLine)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function buildClientInterviewReminder(
  iv: EnrichedInterview,
  officeName: string,
  lang: Lang
): string {
  const defaultTpl =
    DEFAULT_INTERVIEW_MESSAGE_TEMPLATES.find((t) => t.audience === "CLIENT" && t.lang === lang) ||
    DEFAULT_INTERVIEW_MESSAGE_TEMPLATES[0];
  return renderInterviewMessageTemplate(defaultTpl.body, iv, officeName, lang);
}

export function buildDelegateInterviewReminder(
  iv: EnrichedInterview,
  officeName: string,
  lang: Lang
): string {
  const defaultTpl =
    DEFAULT_INTERVIEW_MESSAGE_TEMPLATES.find((t) => t.audience === "DELEGATE" && t.lang === lang) ||
    DEFAULT_INTERVIEW_MESSAGE_TEMPLATES[5];
  return renderInterviewMessageTemplate(defaultTpl.body, iv, officeName, lang);
}

export function buildRescheduleWhatsAppNotice(
  iv: EnrichedInterview,
  newScheduledIso: string,
  reason: string,
  officeName: string,
  lang: Lang
): string {
  const dtStr = new Date(newScheduledIso).toLocaleString(lang === "ar" ? "ar-SA-u-nu-latn" : "en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const roleLabel = iv.candidateProfession ? ` (${iv.candidateProfession})` : "";
  if (lang === "en") {
    return `Hello ${iv.customerName},\nYour WhatsApp interview with ${iv.candidateName}${roleLabel} via ${officeName} has been rescheduled to:\n${dtStr}\nReason: ${reason}`;
  }
  return `السلام عليكم أ/ ${iv.customerName}،\nنود إفادتكم بتحديث موعد مقابلة الواتساب مع المرشح/ـة ${iv.candidateName}${roleLabel} لدى ${officeName} إلى الموعد الجديد:\n${dtStr}\nالسبب: ${reason}`;
}

export function buildBatchScheduleWhatsApp(
  customerName: string,
  slots: Array<{ offerCode: string; candidateName: string; candidateNationality: string; scheduledAt: string }>,
  meetingUrl: string | null,
  officeName: string,
  lang: Lang
): string {
  const lines = slots.map((s, idx) => {
    const dt = new Date(s.scheduledAt).toLocaleString(lang === "ar" ? "ar-SA-u-nu-latn" : "en-GB", {
      dateStyle: "short",
      timeStyle: "short",
    });
    return `${idx + 1}. ${s.candidateName} (${s.candidateNationality}) — ${dt}`;
  });
  const linkLine = meetingUrl
    ? lang === "ar"
      ? `\nرابط الاجتماع: ${meetingUrl}`
      : `\nMeeting Link: ${meetingUrl}`
    : "";
  if (lang === "en") {
    return `Hello ${customerName},\nYour sequential WhatsApp interviews with ${officeName} are confirmed:\n${lines.join("\n")}${linkLine}`;
  }
  return `السلام عليكم أ/ ${customerName}،\nتم تأكيد جدول المقابلات المتتالية عبر ${officeName} بتوقيت الرياض:\n${lines.join("\n")}${linkLine}\nنتطلع لتواصلكم.`;
}

export interface ParsedInterviewQuery {
  presetOverride: InterviewPresetKey | null;
  textTokens: string[];
  chips: InterviewSmartChip[];
}

export function parseInterviewsSmartQuery(raw: string): ParsedInterviewQuery {
  const clean = raw.trim();
  if (!clean) {
    return { presetOverride: null, textTokens: [], chips: [] };
  }
  const lower = clean.toLowerCase();
  const chips: InterviewSmartChip[] = [];
  let presetOverride: InterviewPresetKey | null = null;
  let remainder = lower;

  const extract = (re: RegExp, key: InterviewPresetKey, labelAr: string, labelEn: string) => {
    if (re.test(remainder)) {
      presetOverride = key;
      chips.push({ key: `preset:${key}`, labelAr, labelEn });
      remainder = remainder.replace(re, " ").trim();
    }
  };

  extract(/(مقابلات\s+اليوم|اليوم|today)/gi, "TODAY", "مقابلات اليوم", "Today's Interviews");
  extract(
    /(بانتظار\s+تسجيل\s+النتيجة|بانتظار\s+النتيجة|بانتظار\s+القرار|awaiting|pending\s+outcome)/gi,
    "AWAITING_OUTCOME",
    "بانتظار تسجيل النتيجة",
    "Awaiting Outcome"
  );
  extract(
    /(مقبول\s+بعد\s+المقابلة|مقبولة|مقبول|accepted)/gi,
    "ACCEPTED",
    "مقبول بعد المقابلة",
    "Accepted"
  );
  extract(
    /(لم\s+يتم\s+الرد|لم\s+يحضر|إعادة\s+محاولة|اعادة\s+محاولة|no[\s-]*show|retry)/gi,
    "NO_SHOW_RETRY",
    "لم يتم الرد (إعادة محاولة)",
    "No-Show / Retry"
  );
  extract(
    /(مؤجلة|ملغاة|ملغي|انسحبت|cancelled|postponed|withdrew)/gi,
    "POSTPONED_CANCELLED",
    "مؤجلة / ملغاة",
    "Postponed / Cancelled"
  );

  const textTokens = remainder
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  return { presetOverride, textTokens, chips };
}

export function matchesInterviewPreset(iv: EnrichedInterview, preset: InterviewPresetKey): boolean {
  if (preset === "ALL") return true;
  const latest = iv.attempts[0];
  if (!latest) return false;
  const now = new Date();
  const nowMs = now.getTime();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const d = new Date(latest.scheduledAt);
  const key = Number.isFinite(d.getTime())
    ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
    : "";

  switch (preset) {
    case "TODAY":
      return latest.status === "SCHEDULED" && key === todayKey;
    case "AWAITING_OUTCOME":
      return (
        latest.status === "PENDING_DECISION" ||
        (latest.status === "SCHEDULED" && Number.isFinite(d.getTime()) && d.getTime() < nowMs)
      );
    case "ACCEPTED":
      return latest.status === "COMPLETED_ACCEPTED";
    case "NO_SHOW_RETRY":
      return latest.status === "NO_SHOW";
    case "POSTPONED_CANCELLED":
      return (
        latest.status === "CANCELLED" ||
        latest.status === "RESCHEDULED" ||
        latest.status === "CANDIDATE_WITHDREW" ||
        latest.status === "COMPLETED_REJECTED"
      );
    default:
      return true;
  }
}

export function filterInterviewsList(
  interviews: EnrichedInterview[],
  activePreset: InterviewPresetKey,
  searchQuery: string
): { items: EnrichedInterview[]; parsed: ParsedInterviewQuery } {
  const parsed = parseInterviewsSmartQuery(searchQuery);
  const effectivePreset = parsed.presetOverride || activePreset;

  const items = interviews.filter((iv) => {
    if (!matchesInterviewPreset(iv, effectivePreset)) return false;
    if (parsed.textTokens.length === 0) return true;
    const haystack = [
      iv.offerCode,
      iv.requestCode,
      iv.candidateName,
      iv.candidateCode,
      iv.candidateNationality,
      iv.candidateProfession,
      iv.customerName,
      iv.customerCode,
      iv.coordinatorName,
      ...iv.attempts.map((a) => `${a.outcomeNotes || ""} ${a.rescheduleReason || ""}`),
    ]
      .join(" ")
      .toLowerCase();

    return parsed.textTokens.every((tok) => haystack.includes(tok));
  });

  return { items, parsed };
}
