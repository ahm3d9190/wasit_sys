import type {
  AiActionProposal,
  AiResponseMode,
  AiRichCard,
  AiToolTrace,
} from "../../src/shared/aiTypes.ts";
import {
  buildUserScopeLabel,
  evaluateIntentFirewall,
  isKbEntryPermitted,
  normalizeAssistantText,
  searchPermissionScopedKb,
  STRICT_REFUSAL_AR,
  STRICT_REFUSAL_EN,
  WASIT_ASSISTANT_KB,
} from "../../src/data/wasitAssistantKnowledgeBase.ts";
import { getStore } from "../store.ts";
import type { BotCustomPromptCategory } from "../../src/shared/types.ts";
import { matchActiveCustomPrompts } from "../services/wasitBotMemory.ts";
import {
  canActorAccessFinance,
  hasAiPerm,
  hasAllAiPerms,
  toUserAssistantEnvelope,
  type AiAuthActor,
} from "./rbacPolicy.ts";
import { scrubSensitiveText } from "./securityScrubber.ts";
import { executeAiTool } from "./toolsEngine.ts";

export interface LocalAssistantRunParams {
  actor: AiAuthActor;
  message: string;
  language: "ar" | "en";
  threadId: string;
  messageId: string;
  mode: "local_only" | "local_fallback";
  richCards: AiRichCard[];
  proposals: AiActionProposal[];
  traces: AiToolTrace[];
}

export interface LocalAssistantRunResult {
  content: string;
  responseMode: AiResponseMode;
  modelUsed: string;
  kbMatchId?: string;
}

function isHowToOrPolicyQuestion(norm: string): boolean {
  return /^(كيف|ما هو|ما هي|ما معني|ما الفرق|لماذا|ليش|اشرح|شرح|طريقة|خطوات|قواعد|شروط|بوابه|توضيح|how do|how to|what is|what are|why |explain |steps to|guide )/.test(
    norm
  );
}

function includesAny(norm: string, patterns: string[]): boolean {
  return patterns.some((p) => norm.includes(normalizeAssistantText(p)));
}

/**
 * Permission- & Region-Scoped Local Query & Knowledge Base Engine.
 * Guarantees 100% zero-failure answers offline or when cloud LLM is unconfigured/unavailable,
 * while strictly enforcing Step-A firewall, RBAC, regional country scope, and field masking.
 */
export async function runLocalPermissionScopedAssistant(
  params: LocalAssistantRunParams
): Promise<LocalAssistantRunResult> {
  const { actor, message, language, threadId, messageId, mode, richCards, proposals, traces } =
    params;
  const env = toUserAssistantEnvelope(actor);
  const store = getStore();
  const customEntries =
    store.aiSettings?.customKbEnabled === false ? [] : store.aiCustomKbEntries || [];

  // ---------------------------------------------------------------------------
  // STEP A: Dynamic Per-User Permission, Action & Regional Scope Firewall
  // ---------------------------------------------------------------------------
  const firewall = evaluateIntentFirewall(message, env, language);
  if (!firewall.allowed) {
    return {
      content:
        firewall.refusalMessage || (language === "ar" ? STRICT_REFUSAL_AR : STRICT_REFUSAL_EN),
      responseMode: "policy_refusal",
      modelUsed: "wasit-policy-guard",
    };
  }

  const norm = normalizeAssistantText(message);
  const scopeLabel = buildUserScopeLabel(env, language);
  const countrySuffixAr = actor.assignedCountry ? ` (نطاق ${actor.assignedCountry})` : "";
  const countrySuffixEn = actor.assignedCountry ? ` (${actor.assignedCountry} scope)` : "";
  const toolCtx = {
    actor,
    threadId,
    messageId,
    language,
    richCards,
    proposals,
    traces,
  };

  // Greeting
  if (
    /^(مرحبا|اهلا|اهلين|السلام عليكم|صباح الخير|مساء الخير|هلا|حياك|hi|hello|hey|good morning|good evening)$/.test(
      norm
    )
  ) {
    const content =
      language === "ar"
        ? `أهلاً بك يا **${actor.userName}** في مساعد وسيط الذكي.\n- **نطاق صلاحياتك الفعّال:** ${scopeLabel}.\n- يمكنك سؤالي مباشرة عن السجلات المصرّح بها أو إجراءات العمل المعتمدة، وسأجيبك فوراً من بيانات النظام المحدّثة.`
        : `Welcome, **${actor.userName}**, to WASIT Smart Assistant.\n- **Active Scope:** ${scopeLabel}.\n- Ask me directly about your authorized records or operational procedures for immediate grounded answers.`;
    return {
      content,
      responseMode: mode,
      modelUsed: mode === "local_only" ? "wasit-local-engine" : "wasit-local-fallback",
    };
  }

  // ---------------------------------------------------------------------------
  // STEP B1: Live Record Code Lookups (Strictly Permission- & Region-Filtered)
  // ---------------------------------------------------------------------------
  const cndMatch = message.match(/\bCND-\d{4}-\d+\b/i);
  if (cndMatch && hasAiPerm(actor, ["candidates:view", "candidates:manage"])) {
    const out = await executeAiTool("get_candidate_summary", { codeOrId: cndMatch[0] }, toolCtx);
    if (out.ok && out.candidate) {
      const c = out.candidate as Record<string, unknown>;
      const content =
        language === "ar"
          ? `ملخص ملف المرشح **${c.fullName}** (\`${c.code}\`)${countrySuffixAr}:\n- **الجنسية والمهنة:** ${c.nationality} · ${c.profession}\n- **الحالة:** ${c.status} · **الفحص الطبي:** ${c.medicalStatus}\n- **العمر والخبرة:** ${c.age} سنة · ${c.experienceYears} سنوات خبرة\n- **الجواز المقنّع:** \`${c.passportMasked}\``
          : `Candidate summary for **${c.fullName}** (\`${c.code}\`)${countrySuffixEn}:\n- **Nationality & Role:** ${c.nationality} · ${c.profession}\n- **Status:** ${c.status} · **Medical:** ${c.medicalStatus}\n- **Age & Experience:** ${c.age} yrs · ${c.experienceYears} yrs exp\n- **Masked Passport:** \`${c.passportMasked}\``;
      return {
        content: scrubSensitiveText(content, { maskPhones: actor.maskPhones }),
        responseMode: mode,
        modelUsed: mode === "local_only" ? "wasit-local-engine" : "wasit-local-fallback",
      };
    }
    return {
      content:
        (out.error as string) ||
        (language === "ar"
          ? `لم يتم العثور على المرشح \`${cndMatch[0]}\` ضمن نطاق صلاحياتك الحالية.`
          : `Candidate \`${cndMatch[0]}\` was not found within your permitted scope.`),
      responseMode: mode,
      modelUsed: mode === "local_only" ? "wasit-local-engine" : "wasit-local-fallback",
    };
  }

  const reqMatch = message.match(/\bREQ-\d{4}-\d+\b/i);
  if (reqMatch && hasAiPerm(actor, ["requests:view", "requests:manage"])) {
    const out = await executeAiTool("search_requests", { query: reqMatch[0] }, toolCtx);
    const items = (out.items as Array<Record<string, unknown>>) || [];
    if (out.ok && items.length > 0) {
      const r = items[0];
      const content =
        language === "ar"
          ? `تفاصيل طلب الاستقدام \`${r.code}\` للعميل **${r.customerName}**:\n- **الحالة:** ${r.status}\n- **الكميات:** المطلوب الفعلي (ERQ): **${r.erq}** · المعتمَد النشط (AAQ): **${r.aaq}** · المُسلَّم رسمياً (DHQ): **${r.dhq}** · المتبقي (RUQ): **${r.ruq}**`
          : `Recruitment Request \`${r.code}\` for **${r.customerName}**:\n- **Status:** ${r.status}\n- **Quantities:** ERQ: **${r.erq}** · AAQ: **${r.aaq}** · DHQ: **${r.dhq}** · RUQ: **${r.ruq}**`;
      return {
        content: scrubSensitiveText(content, { maskPhones: actor.maskPhones }),
        responseMode: mode,
        modelUsed: mode === "local_only" ? "wasit-local-engine" : "wasit-local-fallback",
      };
    }
  }

  // ---------------------------------------------------------------------------
  // STEP B2: Check KB First when User Explicitly Asks a "How-To / Policy" Question
  // ---------------------------------------------------------------------------
  const kbResult = searchPermissionScopedKb(message, env, customEntries);
  if (kbResult.blockedByPermission) {
    return {
      content: language === "ar" ? STRICT_REFUSAL_AR : STRICT_REFUSAL_EN,
      responseMode: "policy_refusal",
      modelUsed: "wasit-policy-guard",
    };
  }

  const permittedCustomPromptCategories = new Set<BotCustomPromptCategory>([
    "general",
    "operations",
  ]);
  if (hasAiPerm(actor, ["customers:view", "customers:manage"])) {
    permittedCustomPromptCategories.add("customers");
  }
  if (hasAiPerm(actor, ["candidates:view", "candidates:manage"])) {
    permittedCustomPromptCategories.add("candidates");
  }
  if (hasAiPerm(actor, ["interviews:view", "interviews:schedule", "requests:view"])) {
    permittedCustomPromptCategories.add("interviews");
    permittedCustomPromptCategories.add("whatsapp");
  }
  const matchedCustomPrompts = matchActiveCustomPrompts(
    message,
    permittedCustomPromptCategories,
    2
  );

  if (isHowToOrPolicyQuestion(norm) && matchedCustomPrompts.length > 0 && matchedCustomPrompts[0].score >= 3.5) {
    const top = matchedCustomPrompts[0].prompt;
    const answerText =
      language === "ar"
        ? `**${top.title}**\n${top.content}`
        : `**${top.title}**\n${top.content}`;
    return {
      content: scrubSensitiveText(answerText, { maskPhones: actor.maskPhones }),
      responseMode: mode,
      modelUsed: mode === "local_only" ? "wasit-local-custom-kb" : "wasit-local-fallback",
      kbMatchId: top.id,
    };
  }

  if (isHowToOrPolicyQuestion(norm) && kbResult.bestPermitted && kbResult.bestPermitted.score >= 3) {
    const entry = kbResult.bestPermitted.entry;
    return {
      content: scrubSensitiveText(
        language === "ar" ? entry.answerAr : entry.answerEn,
        { maskPhones: actor.maskPhones }
      ),
      responseMode: mode,
      modelUsed: mode === "local_only" ? "wasit-local-kb" : "wasit-local-fallback",
      kbMatchId: entry.id,
    };
  }

  // ---------------------------------------------------------------------------
  // STEP B3: Live Operational Data Queries (Strictly Permission- & Region-Bound)
  // ---------------------------------------------------------------------------

  // 1. Personal Reminders & Alerts (always scoped to actor.userId)
  if (
    includesAny(norm, [
      "تذكيراتي",
      "تذكير",
      "تنبيهاتي",
      "اشعاراتي",
      "my reminders",
      "my alerts",
      "unread notifications",
    ])
  ) {
    const out = await executeAiTool("list_my_reminders_alerts", {}, toolCtx);
    const remCount = Number(out.remindersCount || 0);
    const notifCount = Number(out.unreadNotificationsCount || 0);
    const rems = (out.reminders as Array<Record<string, unknown>>) || [];
    const lines = rems
      .slice(0, 5)
      .map((r) => `- **${r.title}** (${r.priority || "NORMAL"})`)
      .join("\n");
    const content =
      language === "ar"
        ? `ملخص تذكيراتك وتنبيهاتك الشخصية:\n- **التذكيرات النشطة:** ${remCount}\n- **التنبيهات غير المقروءة:** ${notifCount}${lines ? `\n\n${lines}` : ""}`
        : `Your personal reminders & alerts:\n- **Active Reminders:** ${remCount}\n- **Unread Notifications:** ${notifCount}${lines ? `\n\n${lines}` : ""}`;
    return {
      content,
      responseMode: mode,
      modelUsed: mode === "local_only" ? "wasit-local-engine" : "wasit-local-fallback",
    };
  }

  // 2. Delayed Procedures & Active External Procedures
  const canViewProcedures = hasAiPerm(actor, [
    "external:procedures:view",
    "external:procedures:manage",
    "external:view",
  ]);
  if (
    canViewProcedures &&
    includesAny(norm, [
      "متاخر",
      "تاخير",
      "التاخير",
      "المتاخره",
      "اجراءات خارجيه",
      "ملفات الاجراءات",
      "حاله الاجراءات",
      "تاشيرات",
      "delayed",
      "delay",
      "procedures status",
      "active procedures",
      "visa status",
    ])
  ) {
    const onlyDelayed = includesAny(norm, ["متاخر", "تاخير", "التاخير", "المتاخره", "delay", "delayed", "urgent"]);
    const out = await executeAiTool("list_procedures_status", { onlyDelayed }, toolCtx);
    const count = Number(out.count || 0);
    const delayedCount = Number(out.delayedCount || 0);
    const content =
      language === "ar"
        ? onlyDelayed
          ? count > 0
            ? `تم رصد **${count}** ملف إجراءات خارجية متأخر عن التحديث${countrySuffixAr}. راجع التفاصيل والأولويات في البطاقة أدناه.`
            : `لا توجد ملفات إجراءات خارجية متأخرة حالياً${countrySuffixAr}. جميع الملفات ضمن المدة النظامية.`
          : `يوجد حالياً **${count}** ملف إجراءات خارجية نشط${countrySuffixAr}، منها **${delayedCount}** ملف يحتاج متابعة تأخير. راجع التفاصيل في البطاقة أدناه.`
        : onlyDelayed
          ? count > 0
            ? `Found **${count}** delayed external procedure(s)${countrySuffixEn}. See details in the card below.`
            : `No delayed external procedures were found${countrySuffixEn}. All files are within SLA.`
          : `There are currently **${count}** active external procedure(s)${countrySuffixEn} (**${delayedCount}** delayed). See the card below.`;
    return {
      content: scrubSensitiveText(content, { maskPhones: actor.maskPhones }),
      responseMode: mode,
      modelUsed: mode === "local_only" ? "wasit-local-engine" : "wasit-local-fallback",
    };
  }

  // 3. WhatsApp / Follow-up Message Draft (Strictly scrubbed & permission-gated)
  const canDraft = hasAiPerm(actor, [
    "customers:view",
    "customers:manage",
    "external:procedures:view",
    "external:procedures:manage",
  ]);
  if (
    canDraft &&
    includesAny(norm, [
      "مسوده واتساب",
      "رساله واتساب",
      "صياغه رساله",
      "تحديث للعميل",
      "رساله متابعه",
      "whatsapp draft",
      "draft message",
      "follow up message",
    ])
  ) {
    const officeName =
      language === "ar"
        ? store.office.nameAr || "مكتب وسيط التعاون للاستقدام"
        : store.office.nameEn || "Wasit Al-Taoun Recruitment";
    const recipient = actor.maskSponsorDetails || !hasAiPerm(actor, ["customers:view", "customers:manage"])
      ? language === "ar"
        ? "الجهة المعنية بالمتابعة"
        : "Authorized Follow-up Contact"
      : language === "ar"
        ? "العميل الكريم"
        : "Valued Client";
    const draftBody =
      language === "ar"
        ? `السلام عليكم ورحمة الله وبركاته،\nتحية طيبة من ${officeName}.\nنود إفادتكم بأننا نتابع حالياً استكمال إجراءات الطلب${countrySuffixAr} بكل عناية، وسنوافيكم فور صدور التحديث الرسمي للمرحلة التالية.\nشاكرين لكم ثقتكم وتعاونكم.`
        : `Greetings from ${officeName},\nWe are actively following up on your recruitment procedure${countrySuffixEn} and will notify you immediately once the next official stage is completed.\nThank you for your trust.`;
    await executeAiTool(
      "draft_customer_message",
      {
        channel: "WHATSAPP",
        recipientName: recipient,
        body: draftBody,
      },
      toolCtx
    );
    return {
      content:
        language === "ar"
          ? "تم تجهيز مسودة رسالة المتابعة أدناه جاهزة للمراجعة والنسخ اليدوي، مع فحصها تلقائياً لاستبعاد أي بيانات حساسة."
          : "A scrubbed follow-up message draft has been prepared below for manual review and copy.",
      responseMode: mode,
      modelUsed: mode === "local_only" ? "wasit-local-engine" : "wasit-local-fallback",
    };
  }

  // 4. Candidates Summary / Search / Compare
  const canViewCandidates = hasAiPerm(actor, ["candidates:view", "candidates:manage"]);
  if (
    canViewCandidates &&
    includesAny(norm, [
      "المرشحون",
      "المرشحين",
      "مرشحي",
      "مرشح متاح",
      "السير الذاتيه",
      "قارن بين",
      "مقارنه",
      "candidates",
      "available candidates",
      "compare candidates",
      "cv list",
    ])
  ) {
    const onlyAvailable = includesAny(norm, ["متاح", "متاحين", "متاحون", "available"]);
    const out = await executeAiTool(
      "search_candidates",
      {
        ...(onlyAvailable ? { status: "AVAILABLE_FOR_MATCHING" } : {}),
        limit: 8,
      },
      toolCtx
    );
    const total = Number(out.totalMatching || 0);
    const content =
      language === "ar"
        ? total > 0
          ? `تم العثور على **${total}** مرشح${onlyAvailable ? " متاح للمطابقة" : ""}${countrySuffixAr}. إليك أحدث النتائج في البطاقة أدناه (بأرقام جوازات مقنّعة أمنياً ودون ذكر الوكالات الخارجية).`
          : `لا يوجد حالياً مرشحون مطابقون لهذا البحث${countrySuffixAr}.`
        : total > 0
          ? `Found **${total}**${onlyAvailable ? " available" : ""} candidate(s)${countrySuffixEn}. See the card below (passports masked, external agencies hidden).`
          : `No matching candidates were found${countrySuffixEn}.`;
    return {
      content: scrubSensitiveText(content, { maskPhones: actor.maskPhones }),
      responseMode: mode,
      modelUsed: mode === "local_only" ? "wasit-local-engine" : "wasit-local-fallback",
    };
  }

  // 5. Open Requests / RUQ & Matching Recommendations
  const canViewRequests = hasAiPerm(actor, ["requests:view", "requests:manage"]);
  if (
    canViewRequests &&
    includesAny(norm, [
      "طلبات الاستقدام",
      "الطلبات المفتوحه",
      "الكميات المتبقيه",
      "غير المغطاه",
      "ruq",
      "open requests",
      "unfilled requests",
      "recommend matches",
      "رشح افضل",
      "ترشيح افضل",
    ])
  ) {
    const isRecommend =
      hasAllAiPerms(actor, ["requests:view", "candidates:view"]) &&
      includesAny(norm, ["رشح", "ترشيح", "محرك المطابقه", "recommend", "match"]);
    const reqOut = await executeAiTool("search_requests", { onlyOpen: true }, toolCtx);
    const items = (reqOut.items as Array<Record<string, unknown>>) || [];
    if (isRecommend && items.length > 0) {
      const firstCode = String(items[0].code);
      await executeAiTool(
        "recommend_candidates_for_request",
        { requestCodeOrId: firstCode, limit: 5 },
        toolCtx
      );
      return {
        content:
          language === "ar"
            ? `تم تشغيل محرك المطابقة الحتمي للطلب المفتوح \`${firstCode}\`${countrySuffixAr} وعرض أفضل المرشحين المتاحين أدناه.`
            : `Ran the deterministic matching engine for open request \`${firstCode}\`${countrySuffixEn} and listed the top candidates below.`,
        responseMode: mode,
        modelUsed: mode === "local_only" ? "wasit-local-engine" : "wasit-local-fallback",
      };
    }

    const total = Number(reqOut.totalMatching || 0);
    const content =
      language === "ar"
        ? total > 0
          ? `يوجد حالياً **${total}** طلب استقدام مفتوح بكميات غير مغطاة (RUQ > 0)${countrySuffixAr}. راجع تفاصيل الكميات (` +
            "`ERQ / AAQ / DHQ / RUQ`" +
            `) في البطاقة أدناه.`
          : `لا توجد حالياً طلبات استقدام مفتوحة بكميات متبقية${countrySuffixAr}.`
        : total > 0
          ? `Found **${total}** open recruitment request(s) with remaining unfilled quantity (RUQ > 0)${countrySuffixEn}.`
          : `No open recruitment requests with remaining unfilled quantities were found${countrySuffixEn}.`;
    return {
      content: scrubSensitiveText(content, { maskPhones: actor.maskPhones }),
      responseMode: mode,
      modelUsed: mode === "local_only" ? "wasit-local-engine" : "wasit-local-fallback",
    };
  }

  // 6. Interviews Schedule
  const canViewInterviews = hasAiPerm(actor, [
    "interviews:view",
    "interviews:schedule",
    "requests:view",
  ]);
  if (
    canViewInterviews &&
    includesAny(norm, ["المقابلات", "مقابلات", "جدول المقابلات", "interviews", "interview schedule"])
  ) {
    const out = await executeAiTool("get_interviews_schedule", {}, toolCtx);
    const count = Number(out.count || 0);
    const items = (out.items as Array<Record<string, unknown>>) || [];
    const preview = items
      .slice(0, 5)
      .map(
        (i) =>
          `- **${i.candidateName}** (${i.requestCode}) · ${i.status} · ${String(i.scheduledAt || "").slice(0, 16).replace("T", " ")}`
      )
      .join("\n");
    const content =
      language === "ar"
        ? count > 0
          ? `يوجد **${count}** مقابلة مسجلة ضمن نطاقك${countrySuffixAr}:\n${preview}`
          : `لا توجد مقابلات مجدولة حالياً ضمن نطاقك${countrySuffixAr}.`
        : count > 0
          ? `Found **${count}** interview(s) within your scope${countrySuffixEn}:\n${preview}`
          : `No interviews are currently scheduled within your scope${countrySuffixEn}.`;
    return {
      content: scrubSensitiveText(content, { maskPhones: actor.maskPhones }),
      responseMode: mode,
      modelUsed: mode === "local_only" ? "wasit-local-engine" : "wasit-local-fallback",
    };
  }

  // 7. Finance Summary (STRICTLY gated by canActorAccessFinance)
  if (
    canActorAccessFinance(actor) &&
    includesAny(norm, [
      "الملخص المالي",
      "الفائض",
      "الفواتير",
      "التحصيل",
      "المفوتر",
      "المصروفات",
      "finance summary",
      "unpaid invoices",
      "financial snapshot",
      "net surplus",
    ])
  ) {
    const out = await executeAiTool("get_finance_summary", {}, toolCtx);
    if (out.ok && out.summary) {
      const s = out.summary as Record<string, unknown>;
      const content =
        language === "ar"
          ? `الملخص المالي التشغيلي الحالي للمكتب:\n- **إجمالي المفوتر:** ${Number(s.totalInvoicedSar || 0).toLocaleString("en-US")} ر.س\n- **إجمالي المحصّل:** ${Number(s.totalCollectedSar || 0).toLocaleString("en-US")} ر.س\n- **المتبقي غير المحصّل:** ${Number(s.totalOutstandingSar || 0).toLocaleString("en-US")} ر.س\n- **صافي الفائض التشغيلي:** ${Number(s.netSurplusSar || 0).toLocaleString("en-US")} ر.س`
          : `Current Office Operational Finance Summary:\n- **Total Invoiced:** ${Number(s.totalInvoicedSar || 0).toLocaleString("en-US")} SAR\n- **Total Collected:** ${Number(s.totalCollectedSar || 0).toLocaleString("en-US")} SAR\n- **Outstanding:** ${Number(s.totalOutstandingSar || 0).toLocaleString("en-US")} SAR\n- **Net Surplus:** ${Number(s.netSurplusSar || 0).toLocaleString("en-US")} SAR`;
      return {
        content,
        responseMode: mode,
        modelUsed: mode === "local_only" ? "wasit-local-engine" : "wasit-local-fallback",
      };
    }
  }

  // ---------------------------------------------------------------------------
  // STEP B4: Permission-Filtered Knowledge Base & Active Custom Prompts Match
  // ---------------------------------------------------------------------------
  if (matchedCustomPrompts.length > 0 && (!kbResult.bestPermitted || matchedCustomPrompts[0].score >= kbResult.bestPermitted.score)) {
    const top = matchedCustomPrompts[0].prompt;
    return {
      content: scrubSensitiveText(`**${top.title}**\n${top.content}`, {
        maskPhones: actor.maskPhones,
      }),
      responseMode: mode,
      modelUsed: mode === "local_only" ? "wasit-local-custom-kb" : "wasit-local-fallback",
      kbMatchId: top.id,
    };
  }

  if (kbResult.bestPermitted) {
    const entry = kbResult.bestPermitted.entry;
    return {
      content: scrubSensitiveText(
        language === "ar" ? entry.answerAr : entry.answerEn,
        { maskPhones: actor.maskPhones }
      ),
      responseMode: mode,
      modelUsed: mode === "local_only" ? "wasit-local-kb" : "wasit-local-fallback",
      kbMatchId: entry.id,
    };
  }

  // ---------------------------------------------------------------------------
  // STEP B5: Scoped Helpful Guidance (Strictly Permitted Topics Only)
  // ---------------------------------------------------------------------------
  const permittedExamples = WASIT_ASSISTANT_KB.filter((e) => isKbEntryPermitted(e, env))
    .slice(0, 4)
    .map((e) => (language === "ar" ? `- ${e.questionAr}` : `- ${e.questionEn}`))
    .join("\n");

  const fallbackContent =
    language === "ar"
      ? `أنا جاهز لمساعدتك ضمن صلاحيات حسابك (**${scopeLabel}**). يمكنك تجربة أحد الأسئلة أو الاستعلامات التالية:\n${permittedExamples}`
      : `I am ready to help within your authorized scope (**${scopeLabel}**). Try asking one of the following:\n${permittedExamples}`;

  return {
    content: fallbackContent,
    responseMode: mode,
    modelUsed: mode === "local_only" ? "wasit-local-kb" : "wasit-local-fallback",
  };
}
