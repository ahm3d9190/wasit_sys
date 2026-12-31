import { toLatinDigits } from "../../src/shared/latinDigits.ts";
import {
  ARABIC_DOMAIN_SYNONYMS,
  fuzzyArabicSimilarity,
  normalizeArabicNlu,
} from "../../src/shared/arabicNluDictionary.ts";
import type { BotCustomPrompt, BotCustomPromptCategory } from "../../src/shared/types.ts";
import { getStore, type DatabaseState } from "../store.ts";
import type { BotRiskTier } from "./wasitBotAudit.ts";

export type BrainOperatingMode = "LOCAL-FIRST" | "HYBRID" | "OFFLINE-CORE";
export type BrainSpeechAct = "COMMAND" | "QUESTION" | "CONFIRMATION" | "FOLLOW_UP";

export interface ExtractedBrainEntities {
  identifiers: Array<{ prefix: string; code: string; entityType: string }>;
  amountsSar: number[];
  phones: string[];
  relativeDaysOffset: number | null;
  relativeHoursOffset: number | null;
  ordinalIndex: number | null; // 0-based ("الأول" => 0, "الثاني" => 1, -1 => last)
  pronounTarget: "customer" | "candidate" | "request" | "invoice" | null;
  fuzzyKeywords: string[];
}

export interface PlannedActionStep {
  stepKey: string;
  order: number;
  intent: string;
  toolName: string;
  labelAr: string;
  requiredPermissions: string[];
  preconditions: string[];
  dependencies: string[];
  riskTier: BotRiskTier;
  expectedOutcomeAr: string;
  failureStrategy: "STOP_WORKFLOW" | "CONTINUE_WITH_WARNING" | "REQUIRE_CONFIRMATION";
  args: Record<string, unknown>;
}

export interface MissingSlotField {
  key: string;
  labelAr: string;
  labelEn: string;
  type: "phone" | "amount" | "text";
}

export interface BrainExecutionPlan {
  planId: string;
  normalizedText: string;
  speechAct: BrainSpeechAct;
  operatingMode: BrainOperatingMode;
  entities: ExtractedBrainEntities;
  overallRiskTier: BotRiskTier;
  requiresConfirmation: boolean;
  ambiguityReasonAr?: string | null;
  missingSlots?: MissingSlotField[];
  steps: PlannedActionStep[];
}

const IDENTIFIER_REGEX =
  /\b(INV-\d{4}-\d+|QUO-\d{4}-\d+|REQ-\d{4}-\d+|CND-\d{4}-\d+|CUS-\d{4}-\d+|EXT-\d{4}-\d+|PROC-\d+|INT-\d+|PAY-\d+|EXP-\d+|OP-[A-Z]+-\d+)\b/gi;

const PREFIX_TO_TYPE: Record<string, string> = {
  "INV-": "invoice",
  "QUO-": "quote",
  "REQ-": "request",
  "CND-": "candidate",
  "CUS-": "client",
  "EXT-": "procedure",
  "PROC-": "procedure",
  "INT-": "interview",
  "PAY-": "payment",
  "EXP-": "expense",
  "OP-": "payment",
};

const SYNONYM_MAP: Array<[RegExp, string]> = [
  [/(?<=^|\s)(وريني|طلع لي|جيب لي|هات لي|اعطني|عطني|شوف لي|اظهر|ابغى|ابي|ابغا)(?=\s|$)/g, "اعرض"],
  [/(?<=^|\s)(ايش وضع|وش وضع|وش صار|ايش صار|وش اخبار|ما وضع)(?=\s|$)/g, "اعرض حالة"],
  [/(?<=^|\s)(افتح لي|خش على|ادخل على|خش علي|ادخل علي)(?=\s|$)/g, "افتح"],
  [/(?<=^|\s)(طاف موعدهم|متعثرين|متاخرين|متاخره|تأخير|تاخير)(?=\s|$)/g, "متاخر"],
  [/(?<=^|\s)(ذكرهم|نبههم|راسلهم|بلغهم)(?=\s|$)/g, "ارسل تذكير"],
  [/(?<=^|\s)(قروش|فلوس|حسابات|مديونيه|مستحقات|دخلنا|ارباح|صرفيات|مصاريف)(?=\s|$)/g, "مالية"],
  [/(?<=^|\s)(خادمه|شغاله|عامله)(?=\s|$)/g, "مرشحه"],
  [/(?<=^|\s)(معامله|تفييز)(?=\s|$)/g, "اجراء"],
  [/(?<=^|\s)(معقب)(?=\s|$)/g, "مندوب"],
  [/(?<=^|\s)(بكره|غدا|بكرا)(?=\s|$)/g, "بعد 1 يوم"],
  [/(?<=^|\s)(بعد يومين|بعد بكره)(?=\s|$)/g, "بعد 2 يوم"],
  [/(?<=^|\s)(الاسبوع الجاي|بعد اسبوع)(?=\s|$)/g, "بعد 7 يوم"],
];

/**
 * Normalizes Arabic text: removes diacritics/tatweel, standardizes alef/ya/taa-marbuta,
 * converts Arabic-Indic digits to Latin 0-9, and applies operational synonyms.
 */
export function normalizeArabicBrainText(raw: string): string {
  let text = normalizeArabicNlu(raw);

  // Apply approved user-taught synonyms safely (never unapproved ones)
  try {
    const store = getStore();
    for (const syn of store.botLearnedSynonyms || []) {
      if (syn.status === "APPROVED" && syn.normalizedPhrase && syn.intendedMeaning) {
        if (text.includes(syn.normalizedPhrase)) {
          text = text.replace(syn.normalizedPhrase, syn.intendedMeaning);
        }
      }
    }
    // Apply lightweight inline synonym directives from active custom prompts (e.g. "عندما أقول X أقصد Y" or "X => Y")
    for (const cp of store.botCustomPrompts || []) {
      if (!cp.isActive || !cp.content) continue;
      const lines = cp.content.split(/\r?\n/).slice(0, 10);
      for (const line of lines) {
        const arrowMatch = line.match(/^["«]?([^"»=>]{2,40})["»]?\s*(?:=>|->)\s*["«]?([^"»]{2,40})["»]?$/);
        const teachMatch = line.match(/عندما\s+أقول\s+([^\s].{1,35}?)\s+أقصد\s+(.{2,40})$/);
        const pair = arrowMatch || teachMatch;
        if (!pair) continue;
        const fromNorm = normalizeArabicNlu(pair[1]);
        const toClean = normalizeArabicNlu(pair[2]);
        if (fromNorm && toClean && fromNorm !== toClean && text.includes(fromNorm)) {
          text = text.replace(fromNorm, toClean);
        }
      }
    }
  } catch {
    // Store may not be initialized in isolated unit tests
  }

  for (const [pattern, replacement] of SYNONYM_MAP) {
    text = text.replace(pattern, replacement);
  }
  return text.replace(/\s+/g, " ").trim();
}

export function extractBrainEntities(rawText: string): ExtractedBrainEntities {
  const latinRaw = toLatinDigits(rawText || "");
  const norm = normalizeArabicBrainText(rawText);

  const identifiers: ExtractedBrainEntities["identifiers"] = [];
  const seenCodes = new Set<string>();
  let m: RegExpExecArray | null;
  const idRx = new RegExp(IDENTIFIER_REGEX.source, "gi");
  while ((m = idRx.exec(latinRaw)) !== null) {
    const code = m[1].toUpperCase();
    if (seenCodes.has(code)) continue;
    seenCodes.add(code);
    const prefix = Object.keys(PREFIX_TO_TYPE).find((p) => code.startsWith(p)) || "REQ-";
    identifiers.push({ prefix, code, entityType: PREFIX_TO_TYPE[prefix] || "request" });
  }

  const amountsSar: number[] = [];
  const amtRx = /(\d+(?:\.\d{1,2})?)\s*(?:ريال|رس|ر\.س|sar)/gi;
  while ((m = amtRx.exec(latinRaw)) !== null) {
    const val = Number(m[1]);
    if (Number.isFinite(val) && val > 0) amountsSar.push(val);
  }

  const phones: string[] = [];
  const phoneRx = /(?:\+?966|0)?5\d{8}/g;
  while ((m = phoneRx.exec(latinRaw.replace(/\s+/g, ""))) !== null) {
    const p = m[0].replace(/^\+/, "");
    phones.push(p.startsWith("05") ? `966${p.slice(1)}` : p.startsWith("5") ? `966${p}` : p);
  }

  let relativeDaysOffset: number | null = null;
  const daysMatch = norm.match(/بعد\s*(\d+)\s*(?:يوم|ايام)/);
  if (daysMatch) relativeDaysOffset = Number(daysMatch[1]);
  else if (norm.includes("اليوم")) relativeDaysOffset = 0;

  let relativeHoursOffset: number | null = null;
  const hoursMatch = norm.match(/بعد\s*(\d+)\s*(?:ساعه|ساعات)/);
  if (hoursMatch) relativeHoursOffset = Number(hoursMatch[1]);
  else if (norm.includes("بعد ساعه")) relativeHoursOffset = 1;

  let ordinalIndex: number | null = null;
  if (/(?<=^|\s)(الاول|الاولي|رقم 1)(?=\s|$)/.test(norm)) ordinalIndex = 0;
  else if (/(?<=^|\s)(الثاني|الثانيه|التاني|التانيه|رقم 2)(?=\s|$)/.test(norm)) ordinalIndex = 1;
  else if (/(?<=^|\s)(الثالث|الثالثه|رقم 3)(?=\s|$)/.test(norm)) ordinalIndex = 2;
  else if (/(?<=^|\s)(الاخير|الاخيره)(?=\s|$)/.test(norm)) ordinalIndex = -1;

  let pronounTarget: ExtractedBrainEntities["pronounTarget"] = null;
  if (/(?<=^|\s)(العميل|للعميل|الشركه)(?=\s|$)/.test(norm)) pronounTarget = "customer";
  else if (/(?<=^|\s)(المرشح|المرشحه|للمرشح)(?=\s|$)/.test(norm)) pronounTarget = "candidate";
  else if (/(?<=^|\s)(الطلب|للطلب)(?=\s|$)/.test(norm)) pronounTarget = "request";
  else if (/(?<=^|\s)(الفاتوره|للفاتوره)(?=\s|$)/.test(norm)) pronounTarget = "invoice";

  const stopWords = new Set([
    "اعرض", "افتح", "ارسل", "تذكير", "سجل", "متابعه", "حدد", "ثم", "بعد", "من", "الي",
    "على", "في", "عن", "لي", "اللي", "هذا", "هذه", "كم", "ما", "هل", "كيف",
  ]);
  const fuzzyKeywords = norm
    .split(" ")
    .filter((w) => w.length >= 3 && !stopWords.has(w) && !/^\d+$/.test(w))
    .slice(0, 8);

  return {
    identifiers,
    amountsSar,
    phones,
    relativeDaysOffset,
    relativeHoursOffset,
    ordinalIndex,
    pronounTarget,
    fuzzyKeywords,
  };
}

export function detectSpeechAct(normText: string, entities: ExtractedBrainEntities): BrainSpeechAct {
  if (/^(نعم|ايوه|موافق|اعتمد|اكد|تأكيد|تاكيد|ok|yes|confirm)(?=\s|$)/.test(normText)) {
    return "CONFIRMATION";
  }
  if (
    entities.ordinalIndex !== null ||
    (entities.pronounTarget !== null && entities.identifiers.length === 0 && normText.split(" ").length <= 8)
  ) {
    return "FOLLOW_UP";
  }
  if (/^(كم|ما|هل|كيف|لماذا|اين|متي|من)\b/.test(normText)) {
    return "QUESTION";
  }
  return "COMMAND";
}

function classifyClause(
  clauseNorm: string,
  order: number,
  entities: ExtractedBrainEntities
): PlannedActionStep | null {
  const stepKey = `step-${order}`;
  const prevDep = order > 1 ? [`step-${order - 1}`] : [];

  if (/(فاتور|فواتير|متاخر.*دفع|مديون|تحصيل|مالية|overdue_invoices|invoice)/.test(clauseNorm) && /(اعرض|جلب|بحث|كم|ما|حدد|list|show)/.test(clauseNorm)) {
    return {
      stepKey,
      order,
      intent: "QUERY_OVERDUE_INVOICES",
      toolName: "get_dashboard_summary",
      labelAr: "جلب الفواتير المتأخرة والعملاء المستحقين",
      requiredPermissions: ["finance:view"],
      preconditions: ["user_authenticated", "finance_module_enabled"],
      dependencies: prevDep,
      riskTier: "TIER_1",
      expectedOutcomeAr: "قائمة الفواتير المتأخرة وأرصدة العملاء المتأخرين",
      failureStrategy: "STOP_WORKFLOW",
      args: { filter: "OVERDUE_INVOICES" },
    };
  }

  if (/(ارسل|تذكير|واتساب|رساله)/.test(clauseNorm)) {
    return {
      stepKey,
      order,
      intent: "SEND_WHATSAPP_REMINDER",
      toolName: "bulk_whatsapp_send",
      labelAr: "إرسال تذكير واتساب للعميل/العملاء المحددين",
      requiredPermissions: ["interviews:view"],
      preconditions: ["whatsapp_opt_out_checked", "phone_normalized"],
      dependencies: prevDep,
      riskTier: "TIER_3",
      expectedOutcomeAr: "تجهيز وإرسال رسائل التذكير عبر واتساب بعد التحقق من Opt-Out",
      failureStrategy: "REQUIRE_CONFIRMATION",
      args: {
        phones: entities.phones,
        identifiers: entities.identifiers.map((i) => i.code),
      },
    };
  }

  if (/(سجل|انشئ|اضف).*(متابعه|ملاحظه|مهمه|تذكير)/.test(clauseNorm)) {
    return {
      stepKey,
      order,
      intent: "CREATE_FOLLOWUP_TASK",
      toolName: "create_entity_note",
      labelAr: "تسجيل مهمة/ملاحظة متابعة مجدولة",
      requiredPermissions: ["requests:view"],
      preconditions: ["target_entity_resolved"],
      dependencies: prevDep,
      riskTier: "TIER_1",
      expectedOutcomeAr: `توثيق متابعة مجدولة${entities.relativeDaysOffset !== null ? ` بعد ${entities.relativeDaysOffset} يوم` : ""}`,
      failureStrategy: "CONTINUE_WITH_WARNING",
      args: {
        dueDaysOffset: entities.relativeDaysOffset ?? 2,
        identifiers: entities.identifiers.map((i) => i.code),
      },
    };
  }

  if (/(طلب|طلبات)/.test(clauseNorm)) {
    return {
      stepKey,
      order,
      intent: "QUERY_REQUESTS",
      toolName: "search_requests",
      labelAr: "البحث في طلبات الاستقدام",
      requiredPermissions: ["requests:view"],
      preconditions: ["user_authenticated"],
      dependencies: prevDep,
      riskTier: "TIER_1",
      expectedOutcomeAr: "قائمة الطلبات المطابقة مع الأكواد والحالات",
      failureStrategy: "STOP_WORKFLOW",
      args: { overdueOnly: clauseNorm.includes("متاخر"), keywords: entities.fuzzyKeywords },
    };
  }

  if (/(مرشح|مرشحات|سيره)/.test(clauseNorm)) {
    return {
      stepKey,
      order,
      intent: "QUERY_CANDIDATES",
      toolName: "search_candidates",
      labelAr: "البحث في ملفات المرشحين",
      requiredPermissions: ["candidates:view"],
      preconditions: ["user_authenticated"],
      dependencies: prevDep,
      riskTier: "TIER_1",
      expectedOutcomeAr: "قائمة المرشحين المتاحين وفق نطاق الصلاحية",
      failureStrategy: "STOP_WORKFLOW",
      args: { keywords: entities.fuzzyKeywords },
    };
  }

  if (/(عميل|عملاء|شركه|clients|customer)/.test(clauseNorm)) {
    return {
      stepKey,
      order,
      intent: "QUERY_CUSTOMERS",
      toolName: "search_customers",
      labelAr: "البحث في بيانات العملاء",
      requiredPermissions: ["customers:view"],
      preconditions: ["user_authenticated"],
      dependencies: prevDep,
      riskTier: "TIER_1",
      expectedOutcomeAr: "بيانات العملاء المطابقين",
      failureStrategy: "STOP_WORKFLOW",
      args: { keywords: entities.fuzzyKeywords },
    };
  }

  return null;
}

/**
 * Converts a single or compound Arabic command into a structured, permission-aware
 * multi-step execution plan without requiring any external LLM.
 */
export function planOperationalCommand(
  rawText: string,
  operatingMode: BrainOperatingMode = "LOCAL-FIRST"
): BrainExecutionPlan {
  const normalizedText = normalizeArabicBrainText(rawText);
  const entities = extractBrainEntities(rawText);
  const speechAct = detectSpeechAct(normalizedText, entities);

  const clauses = normalizedText
    .split(/\s+(?:ثم|وبعدين|وبعدها)\s+|\s+و(?=ارسل|سجل|حدد|افتح|اعرض|اضف)/)
    .map((c) => c.trim())
    .filter(Boolean);

  const steps: PlannedActionStep[] = [];
  for (const clause of clauses) {
    const step = classifyClause(clause, steps.length + 1, entities);
    if (step) steps.push(step);
  }

  // Consult skills distilled from external models using weighted token-overlap similarity
  if (steps.length === 0 || (steps.length === 1 && clauses.length === 1)) {
    try {
      const store = getStore();
      const queryTokens = new Set(
        normalizedText
          .split(/\s+/)
          .map((t) => t.trim())
          .filter((t) => t.length >= 2)
      );
      let bestSkill: NonNullable<typeof store.botLearnedSkills>[number] | undefined;
      let bestScore = 0;

      for (const sk of store.botLearnedSkills || []) {
        if (sk.status !== "ACTIVE" || sk.toolSequence.length === 0) continue;
        for (const variant of sk.expressionVariants || []) {
          if (variant === normalizedText || (variant.length >= 12 && normalizedText.includes(variant))) {
            bestSkill = sk;
            bestScore = 1;
            break;
          }
          const vTokens = new Set(
            variant
              .split(/\s+/)
              .map((t) => t.trim())
              .filter((t) => t.length >= 2)
          );
          if (vTokens.size === 0 || queryTokens.size === 0) continue;
          let intersection = 0;
          for (const qt of queryTokens) {
            if (vTokens.has(qt)) intersection += 1;
          }
          const union = queryTokens.size + vTokens.size - intersection;
          const jaccard = union > 0 ? intersection / union : 0;
          if (jaccard > bestScore) {
            bestScore = jaccard;
            bestSkill = sk;
          }
        }
        if (bestScore === 1) break;
      }

      if (bestSkill && bestScore >= 0.45 && bestSkill.toolSequence.length > steps.length) {
        steps.length = 0;
        bestSkill.toolSequence.forEach((toolName, idx) => {
          steps.push({
            stepKey: `step-${idx + 1}`,
            order: idx + 1,
            intent: bestSkill!.normalizedIntent,
            toolName,
            labelAr: `مهارة متعلّمة محلياً: ${toolName}`,
            requiredPermissions: bestSkill!.requiredPermissions || [],
            preconditions: ["user_authenticated"],
            dependencies: idx > 0 ? [`step-${idx}`] : [],
            riskTier: bestSkill!.riskLevel === 2 ? "TIER_3" : bestSkill!.riskLevel === 1 ? "TIER_2" : "TIER_1",
            expectedOutcomeAr: "تنفيذ الإجراء المكتسب محلياً بدون نموذج خارجي",
            failureStrategy: "CONTINUE_WITH_WARNING",
            args: { learnedSkillId: bestSkill!.id, keywords: entities.fuzzyKeywords, matchScore: Number(bestScore.toFixed(2)) },
          });
        });
      }
    } catch {
      // Ignore if store not hydrated
    }
  }

  const missingSlots: MissingSlotField[] = [];
  if (
    steps.some((s) => s.intent === "SEND_WHATSAPP_REMINDER") &&
    entities.phones.length === 0 &&
    entities.identifiers.length === 0
  ) {
    missingSlots.push({
      key: "phone",
      labelAr: "رقم الجوال أو كود العميل",
      labelEn: "Phone number or Client code",
      type: "phone",
    });
  }

  const highestRisk: BotRiskTier = steps.some((s) => s.riskTier === "TIER_3")
    ? "TIER_3"
    : steps.some((s) => s.riskTier === "TIER_2")
      ? "TIER_2"
      : "TIER_1";

  const hasAmbiguousHighRisk =
    highestRisk === "TIER_3" &&
    entities.identifiers.length === 0 &&
    entities.phones.length === 0 &&
    entities.pronounTarget === null;

  return {
    planId: `plan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    normalizedText,
    speechAct,
    operatingMode,
    entities,
    overallRiskTier: highestRisk,
    requiresConfirmation: highestRisk === "TIER_3" || highestRisk === "TIER_2" || hasAmbiguousHighRisk,
    ambiguityReasonAr: hasAmbiguousHighRisk
      ? "الأمر يتضمن إجراءً عالي الحساسية دون تحديد رقم مرجعي أو جهة مستهدفة صريحة — يرجى التأكيد أو تحديد الكود."
      : null,
    missingSlots: missingSlots.length > 0 ? missingSlots : undefined,
    steps,
  };
}

export type StructuredArabicIntentType =
  | "QUERY"
  | "CREATE"
  | "UPDATE"
  | "DELETE_OR_REVERSE"
  | "SEND_WHATSAPP"
  | "NOTIFY"
  | "SCHEDULE"
  | "MATCH"
  | "EXPORT"
  | "NAVIGATE"
  | "TEACH_RULE"
  | "MULTI_STEP_WORKFLOW";

export interface StructuredArabicIntent {
  intent: StructuredArabicIntentType;
  domain: "finance" | "candidates" | "requests" | "procedures" | "interviews" | "office" | "general";
  confidence: number;
  uncertain: boolean;
  entities: ExtractedBrainEntities;
  normalizedText: string;
}

export function resolveArabicIntent(rawText: string): StructuredArabicIntent {
  const norm = normalizeArabicBrainText(rawText);
  const entities = extractBrainEntities(rawText);
  const plan = planOperationalCommand(rawText, "LOCAL-FIRST");

  let domain: StructuredArabicIntent["domain"] = "general";
  for (const entry of ARABIC_DOMAIN_SYNONYMS) {
    if (entry.domain !== "general" && (norm.includes(entry.canonical) || entry.variants.some((v) => norm.includes(normalizeArabicNlu(v))))) {
      domain = entry.domain;
      break;
    }
  }
  if (domain === "general" && entities.identifiers[0]) {
    const t = entities.identifiers[0].entityType;
    if (t === "invoice" || t === "quote" || t === "payment" || t === "expense") domain = "finance";
    else if (t === "candidate") domain = "candidates";
    else if (t === "request") domain = "requests";
    else if (t === "procedure") domain = "procedures";
    else if (t === "interview") domain = "interviews";
  }

  let intent: StructuredArabicIntentType = "QUERY";
  let confidence = 0.82;

  if (/^(تذكر ان|اعلم ان|احفظ قاعدة|عندما اقول)/.test(norm) || norm.includes("تذكر ان")) {
    intent = "TEACH_RULE";
    confidence = 0.94;
  } else if (plan.steps.length >= 2) {
    intent = "MULTI_STEP_WORKFLOW";
    confidence = 0.9;
  } else if (/(واتساب|ارسل.*رساله|ارسل.*فاتور|ارسل.*تذكير|راسل)/.test(norm)) {
    intent = "SEND_WHATSAPP";
    confidence = 0.91;
  } else if (/(احذف|الغ|الغي|عكس قيد|استرداد)/.test(norm)) {
    intent = "DELETE_OR_REVERSE";
    confidence = 0.88;
  } else if (/(جدول|موعد|احجز موعد)/.test(norm) && domain === "interviews") {
    intent = "SCHEDULE";
    confidence = 0.88;
  } else if (/(طابق|رشح|ترشيح|مطابقه)/.test(norm)) {
    intent = "MATCH";
    confidence = 0.88;
  } else if (/(صدر|تصدير|اكسل|excel|pdf)/.test(norm)) {
    intent = "EXPORT";
    confidence = 0.9;
  } else if (/(افتح|انتقل|اذهب الي)/.test(norm)) {
    intent = "NAVIGATE";
    confidence = 0.86;
  } else if (/(نبه|اشعار|بلغ)/.test(norm)) {
    intent = "NOTIFY";
    confidence = 0.84;
  } else if (/(عدل|غير|حدث|تحديث|حول)/.test(norm)) {
    intent = "UPDATE";
    confidence = 0.85;
  } else if (/(انشئ|اضف|سجل|اصدر|اعمل)/.test(norm)) {
    intent = "CREATE";
    confidence = 0.85;
  } else if (/(كم|ما|ايش|وش|ليش|لماذا|اعرض|قائمه|ابحث|اكثر|متاخر|صافي)/.test(norm)) {
    intent = "QUERY";
    confidence = 0.87;
  } else {
    confidence = 0.55;
  }

  return {
    intent,
    domain,
    confidence,
    uncertain: confidence < 0.7,
    entities,
    normalizedText: norm,
  };
}

export interface FuzzyEntityMatch {
  entityType: "customer" | "candidate" | "employee";
  id: string;
  code: string;
  label: string;
  score: number;
}

export function resolveFuzzyEntity(
  rawQuery: string,
  storeOverride?: DatabaseState
): {
  exactOrHighMatch: FuzzyEntityMatch | null;
  ambiguousMatches: FuzzyEntityMatch[];
} {
  const store = storeOverride || getStore();
  const matches: FuzzyEntityMatch[] = [];

  for (const c of store.customers || []) {
    const score = fuzzyArabicSimilarity(rawQuery, `${c.fullName} ${c.companyName || ""} ${c.code}`);
    if (score >= 0.72) {
      matches.push({ entityType: "customer", id: c.id, code: c.code, label: c.fullName, score });
    }
  }
  for (const cand of store.candidates || []) {
    const score = fuzzyArabicSimilarity(rawQuery, `${cand.fullName} ${cand.code}`);
    if (score >= 0.72) {
      matches.push({ entityType: "candidate", id: cand.id, code: cand.code, label: cand.fullName, score });
    }
  }
  for (const u of store.users || []) {
    const score = fuzzyArabicSimilarity(rawQuery, u.fullName);
    if (score >= 0.72) {
      matches.push({ entityType: "employee", id: u.id, code: u.email, label: u.fullName, score });
    }
  }

  matches.sort((a, b) => b.score - a.score);
  const top = matches[0] || null;
  const second = matches[1] || null;

  if (top && top.score >= 0.85 && (!second || top.score - second.score >= 0.12)) {
    return { exactOrHighMatch: top, ambiguousMatches: [] };
  }
  return {
    exactOrHighMatch: null,
    ambiguousMatches: matches.slice(0, 5),
  };
}

export function getMatchedBrainCustomPrompts(
  rawQuery: string,
  category?: BotCustomPromptCategory,
  limit = 5
): BotCustomPrompt[] {
  try {
    const store = getStore();
    const qNorm = normalizeArabicNlu(rawQuery || "");
    const qTokens = new Set(qNorm.split(/\s+/).filter((t) => t.length >= 2));
    return (store.botCustomPrompts || [])
      .filter((p) => p.isActive && (!category || p.category === category))
      .map((p) => {
        let score = p.priority === "high" ? 2 : 0;
        const pNorm = normalizeArabicNlu(`${p.title} ${p.content}`);
        for (const qt of qTokens) {
          if (pNorm.includes(qt)) score += 1;
        }
        return { p, score };
      })
      .filter((x) => (qTokens.size === 0 ? true : x.score >= 2))
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(1, limit))
      .map((x) => x.p);
  } catch {
    return [];
  }
}
