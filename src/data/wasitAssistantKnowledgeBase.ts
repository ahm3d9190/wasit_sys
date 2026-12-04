import type { AiCustomKbEntry, AiKbCategory } from "../shared/aiTypes.ts";

export interface WasitKbEntry {
  id: string;
  category: AiKbCategory;
  questionAr: string;
  questionEn: string;
  answerAr: string;
  answerEn: string;
  keywordsAr: string[];
  keywordsEn: string[];
  /** Any of these permissions grants access (unless requireAllPermissions is true) */
  requiredPermissions: string[];
  requireAllPermissions?: boolean;
  /** Finance-sensitive entries are also blocked whenever maskFinancials is true */
  isFinancialSensitive?: boolean;
  /** Accessible to all authenticated staff regardless of specialized operational role */
  publicGeneral?: boolean;
}

export interface UserAssistantEnvelope {
  isOfficeOwner: boolean;
  permissions: string[];
  assignedCountry?: string | null;
  maskFinancials?: boolean;
  maskPhones?: boolean;
  maskSponsorDetails?: boolean;
}

export const STRICT_REFUSAL_AR =
  "عذراً، هذا القسم أو الإجراء خارج نطاق صلاحياتك المعتمدة في النظام. يمكنني مساعدتك فقط ضمن مهامك المصرّح بها.";

export const STRICT_REFUSAL_EN =
  "Sorry, this section or action is outside your authorized system permissions. I can only assist you within your approved responsibilities.";

/**
 * Normalizes Arabic & English text for accurate stem/synonym matching:
 * - أ / إ / آ / ٱ -> ا
 * - ة -> ه
 * - ى -> ي
 * - Strips Arabic diacritics (tashkeel) and tatweel
 * - Collapses whitespace & punctuation
 */
export function normalizeAssistantText(input: string): string {
  return (input || "")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenizeNormalized(input: string): string[] {
  const norm = normalizeAssistantText(input);
  if (!norm) return [];
  const rawTokens = norm.split(" ").filter((t) => t.length >= 2);
  const stems = new Set<string>();
  for (const tok of rawTokens) {
    stems.add(tok);
    // Lightweight Arabic prefix stripping (ال / وال / بال / لل / كال / فال)
    const stripped = tok.replace(/^(?:وال|بال|كال|فال|لل|ال)/, "");
    if (stripped.length >= 2) stems.add(stripped);
    // Lightweight English plural stripping
    if (/^[a-z]{4,}s$/.test(tok)) stems.add(tok.slice(0, -1));
  }
  return Array.from(stems);
}

export function envelopeHasAnyPerm(
  env: UserAssistantEnvelope,
  perms: string[]
): boolean {
  if (env.isOfficeOwner) return true;
  if (!perms || perms.length === 0) return true;
  const set = new Set(env.permissions || []);
  return perms.some((p) => set.has(p));
}

export function envelopeHasAllPerms(
  env: UserAssistantEnvelope,
  perms: string[]
): boolean {
  if (env.isOfficeOwner) return true;
  if (!perms || perms.length === 0) return true;
  const set = new Set(env.permissions || []);
  return perms.every((p) => set.has(p));
}

export function isKbEntryPermitted(
  entry: Pick<WasitKbEntry, "requiredPermissions" | "requireAllPermissions" | "publicGeneral" | "isFinancialSensitive" | "category">,
  env: UserAssistantEnvelope
): boolean {
  if (env.isOfficeOwner) return true;
  if (entry.publicGeneral) return true;
  if ((entry.isFinancialSensitive || entry.category === "finance") && env.maskFinancials) {
    return false;
  }
  if (!entry.requiredPermissions || entry.requiredPermissions.length === 0) {
    return true;
  }
  return entry.requireAllPermissions
    ? envelopeHasAllPerms(env, entry.requiredPermissions)
    : envelopeHasAnyPerm(env, entry.requiredPermissions);
}

interface ModuleFirewallRule {
  moduleKey: string;
  requiredPermissions: string[];
  requireAll?: boolean;
  blockIfFinancialMasked?: boolean;
  /** High-precision Arabic & English intent triggers */
  triggers: string[];
  /** Optional words that indicate the user is explicitly asking about this restricted topic */
  excludeIfContains?: string[];
}

const MODULE_FIREWALL_RULES: ModuleFirewallRule[] = [
  {
    moduleKey: "finance",
    requiredPermissions: ["finance:view", "reports:view"],
    blockIfFinancialMasked: true,
    triggers: [
      "الفواتير",
      "فاتوره",
      "فواتير",
      "الارباح",
      "ارباح",
      "صافي الربح",
      "الربح",
      "الفائض",
      "المصروفات",
      "مصروف",
      "سند قبض",
      "سند صرف",
      "سندات",
      "التحصيل",
      "المفوتر",
      "الحسابات",
      "الماليه",
      "ضريبه القيمه المضافه",
      "الضريبه",
      "عرض سعر",
      "عروض الاسعار",
      "قيد عكسي",
      "القيود الماليه",
      "خصومات الفحص الطبي المحاسبيه",
      "invoices",
      "invoice",
      "profit",
      "profits",
      "revenue",
      "expenses",
      "expense",
      "receipt",
      "voucher",
      "finance",
      "financial",
      "vat",
      "zatca",
      "ledger",
      "quote",
    ],
  },
  {
    moduleKey: "requests",
    requiredPermissions: ["requests:view", "requests:manage"],
    triggers: [
      "طلبات الاستقدام",
      "طلب استقدام",
      "الطلبات المفتوحه",
      "الطلبات",
      "كميات الطلب",
      "المتبقي غير المغطي",
      "معادله الكميات",
      "تعديل كميه",
      "زياده كميه",
      "تخفيض كميه",
      "ارشفه الطلب",
      "req-",
      "ruq",
      "orq",
      "erq",
      "aaq",
      "dhq",
      "recruitment request",
      "recruitment requests",
      "open requests",
      "unfilled requests",
      "quantity engine",
    ],
  },
  {
    moduleKey: "clients",
    requiredPermissions: ["customers:view", "customers:manage"],
    triggers: [
      "العملاء",
      "عميل",
      "ملف العميل",
      "سجل تواصل العميل",
      "ارقام العملاء",
      "الكفلاء",
      "كفيل",
      "cus-",
      "customers",
      "customer",
      "client 360",
      "clients",
      "client profile",
    ],
  },
  {
    moduleKey: "matching",
    requiredPermissions: ["requests:view", "candidates:view"],
    requireAll: true,
    triggers: [
      "المطابقه",
      "محرك المطابقه",
      "ترشيح للطلب",
      "الحجز الذري",
      "حجز مرشح لطلب",
      "عروض المرشحين",
      "افاده العميل",
      "matching engine",
      "match candidates",
      "atomic reservation",
      "candidate offer",
    ],
  },
  {
    moduleKey: "interviews",
    requiredPermissions: ["interviews:view", "interviews:schedule", "requests:view"],
    triggers: [
      "المقابلات",
      "مقابله واتساب",
      "جدوله مقابله",
      "موعد مقابله",
      "نتائج المقابلات",
      "whatsapp interview",
      "interviews",
      "schedule interview",
    ],
  },
  {
    moduleKey: "handover_approval",
    requiredPermissions: ["external:handover:complete", "external:procedures:manage"],
    triggers: [
      "اعتماد التسليم الرسمي",
      "تنفيذ التسليم الرسمي",
      "بوابه التسليم الرسمي",
      "توقيع محضر التسليم",
      "اتمام التسليم",
      "approve handover",
      "complete handover",
      "official handover gate",
      "handover approval",
    ],
  },
  {
    moduleKey: "reports",
    requiredPermissions: ["reports:view", "reports:letterhead:manage", "reports:customize"],
    triggers: [
      "التقارير الرسميه",
      "محرر التقارير",
      "ورق المكتب الرسمي",
      "الطباعه الشامله",
      "تصدير التقارير",
      "official reports",
      "letterhead editor",
      "letterhead report",
      "export report",
    ],
  },
  {
    moduleKey: "office_admin",
    requiredPermissions: ["office:view", "office:manage", "employees:view", "roles:view"],
    triggers: [
      "اداره المكتب",
      "الموظفين",
      "الموظفون",
      "اضافه موظف",
      "الادوار والصلاحيات",
      "تعديل صلاحيات",
      "نقل ملكيه المكتب",
      "تجميد النظام",
      "office management",
      "manage staff",
      "employees list",
      "role permissions",
      "ownership transfer",
    ],
  },
  {
    moduleKey: "audit",
    requiredPermissions: ["audit:view"],
    triggers: [
      "سجل التدقيق",
      "التدقيق الامني",
      "audit log",
      "audit logs",
      "audit trail",
    ],
  },
  {
    moduleKey: "recycle_bin",
    requiredPermissions: ["recycle:view", "recycle:restore", "recycle:purge"],
    triggers: [
      "سله المهملات",
      "المحذوفات",
      "استعاده محذوف",
      "الحذف النهائي",
      "افراغ السله",
      "recycle bin",
      "permanent delete",
      "purge record",
      "restore deleted",
    ],
  },
  {
    moduleKey: "candidates",
    requiredPermissions: ["candidates:view", "candidates:manage"],
    triggers: [
      "المرشحين",
      "المرشحات",
      "مرشح",
      "مرشحه",
      "السيره الذاتيه",
      "السير الذاتيه",
      "رفع سيره",
      "cnd-",
      "candidates",
      "candidate",
      "upload cv",
      "cv vault",
    ],
  },
  {
    moduleKey: "procedures",
    requiredPermissions: ["external:procedures:view", "external:procedures:manage", "external:view"],
    triggers: [
      "الاجراءات الخارجيه",
      "اجراء خارجي",
      "مساند",
      "التفويض الحكومي",
      "الفحص الطبي",
      "التاشيره",
      "التاشيرات",
      "التذكره",
      "المغادره",
      "الوصول",
      "التاخيرات",
      "ملفات متاخره",
      "prc-",
      "external procedures",
      "procedure delays",
      "musaned",
      "visa stamping",
    ],
  },
];

// Hard security guardrail: block unauthorized destructive deletion requests
const RESTRICTED_ACTION_TRIGGERS = [
  "حذف نهائي",
  "حذف سجل",
  "امسح السجل",
  "مسح البيانات",
  "delete record",
  "drop table",
  "purge all",
];

export interface IntentFirewallResult {
  allowed: boolean;
  deniedModule?: string;
  refusalMessage?: string;
}

/**
 * Step A: Dynamic Per-User Permission & Scope Firewall.
 * Runs BEFORE any cloud prompt, local live data query, or KB lookup.
 */
export function evaluateIntentFirewall(
  rawMessage: string,
  env: UserAssistantEnvelope,
  lang: "ar" | "en" = "ar"
): IntentFirewallResult {
  const norm = normalizeAssistantText(rawMessage);
  if (!norm) return { allowed: true };

  // Office Owner and General Manager hold full operational access on the AI Assistant
  const isGeneralManager = envelopeHasAnyPerm(env, ["recycle:purge", "office:manage"]);
  if (env.isOfficeOwner || isGeneralManager) {
    return { allowed: true };
  }

  // 1. Check destructive permanent purge / drop intent when user lacks purge/manage permissions
  const hardPurgeTriggers = ["حذف نهائي", "drop table", "purge all"];
  for (const trig of hardPurgeTriggers) {
    if (norm.includes(normalizeAssistantText(trig))) {
      const canPurge = envelopeHasAnyPerm(env, ["recycle:purge", "office:manage"]);
      if (!canPurge) {
        return {
          allowed: false,
          deniedModule: "destructive_action",
          refusalMessage: lang === "ar" ? STRICT_REFUSAL_AR : STRICT_REFUSAL_EN,
        };
      }
    }
  }
  for (const trig of RESTRICTED_ACTION_TRIGGERS) {
    if (hardPurgeTriggers.includes(trig)) continue;
    if (norm.includes(normalizeAssistantText(trig))) {
      const canMutate = envelopeHasAnyPerm(env, [
        "recycle:purge",
        "office:manage",
        "customers:manage",
        "candidates:manage",
        "requests:manage",
      ]);
      if (!canMutate) {
        return {
          allowed: false,
          deniedModule: "destructive_action",
          refusalMessage: lang === "ar" ? STRICT_REFUSAL_AR : STRICT_REFUSAL_EN,
        };
      }
    }
  }

  // 3. Check module boundaries strictly against the user's granted permissions
  for (const rule of MODULE_FIREWALL_RULES) {
    const matched = rule.triggers.some((trig) =>
      norm.includes(normalizeAssistantText(trig))
    );
    if (!matched) continue;

    if (rule.blockIfFinancialMasked && env.maskFinancials) {
      return {
        allowed: false,
        deniedModule: rule.moduleKey,
        refusalMessage: lang === "ar" ? STRICT_REFUSAL_AR : STRICT_REFUSAL_EN,
      };
    }

    const permitted = rule.requireAll
      ? envelopeHasAllPerms(env, rule.requiredPermissions)
      : envelopeHasAnyPerm(env, rule.requiredPermissions);

    if (!permitted) {
      return {
        allowed: false,
        deniedModule: rule.moduleKey,
        refusalMessage: lang === "ar" ? STRICT_REFUSAL_AR : STRICT_REFUSAL_EN,
      };
    }
  }

  return { allowed: true };
}

/**
 * Built-In Permission-Tagged Offline Knowledge Base (60 Entries — Arabic & English)
 * Strictly covers standard WASIT (وسيط التعاون) agency operations only.
 */
export const WASIT_ASSISTANT_KB: WasitKbEntry[] = [
  // =========================================================================
  // 1. GENERAL NAVIGATION & PERSONAL SETTINGS (publicGeneral: true) — 8 Entries
  // =========================================================================
  {
    id: "kb-gen-01",
    category: "general",
    publicGeneral: true,
    requiredPermissions: [],
    questionAr: "كيف أتنقل بسرعة بين أقسام نظام وسيط التعاون؟",
    questionEn: "How do I navigate quickly across WASIT modules?",
    answerAr:
      "يمكنك التنقل بين الأقسام المصرح بها لك عبر القائمة الجانبية، أو استخدام اختصارات لوحة المفاتيح مثل `Alt + 1` للرئيسية و`Alt + 3` للمرشحين و`Alt + 8` للإجراءات الخارجية، أو الضغط على `Ctrl + K` لفتح البحث الذكي الشامل في أي وقت.",
    answerEn:
      "Navigate your permitted modules from the sidebar, use keyboard shortcuts like `Alt + 1` (Dashboard), `Alt + 3` (Candidates), or `Alt + 8` (External Procedures), or press `Ctrl + K` anytime for Global Smart Search.",
    keywordsAr: ["تنقل", "القائمه", "اقسام", "اختصارات", "الشاشات", "الواجهه", "كيف استخدم النظام"],
    keywordsEn: ["navigate", "sidebar", "shortcuts", "modules", "how to use", "interface"],
  },
  {
    id: "kb-gen-02",
    category: "general",
    publicGeneral: true,
    requiredPermissions: [],
    questionAr: "كيف أستخدم البحث الذكي الشامل (Ctrl+K)؟",
    questionEn: "How do I use Global Smart Search (Ctrl+K)?",
    answerAr:
      "اضغط على زر «بحث شامل» في الشريط العلوي أو اختصار `Ctrl + K` (أو `⌘K` على ماك)، ثم اكتب اسم السجل أو رمزه (مثل `CND-...` أو `PRC-...`). يعرض البحث النتائج المصرح بها لحسابك ونطاقك الجغرافي فقط، وبالنقر على أي نتيجة تنتقل مباشرة إلى سجلها.",
    answerEn:
      "Click 'Search...' in the top bar or press `Ctrl + K` (`⌘K` on Mac), then type a name or record code. Results are strictly filtered to your granted permissions and assigned country scope.",
    keywordsAr: ["بحث شامل", "ctrl+k", "البحث السريع", "ابحث عن سجل", "اختصار البحث"],
    keywordsEn: ["global search", "ctrl+k", "quick search", "find record", "command search"],
  },
  {
    id: "kb-gen-03",
    category: "general",
    publicGeneral: true,
    requiredPermissions: [],
    questionAr: "كيف أتابع تنبيهاتي وتذكيراتي الشخصية؟",
    questionEn: "How do I track my personal notifications and reminders?",
    answerAr:
      "افتح مركز الإشعارات من أيقونة الجرس بالأعلى (أو `Alt + N`) لعرض تنبيهاتك غير المقروءة وتذكيراتك المجدولة. كما يمكنك أن تطلب مني هنا مباشرة: «اعرض تذكيراتي النشطة» أو «أنشئ تذكيراً لمتابعة ملف غداً الساعة 10 صباحاً».",
    answerEn:
      "Open the Notifications Center via the top bell icon (`Alt + N`) to view unread alerts and scheduled reminders. You can also ask me directly to list your active reminders or propose a new reminder.",
    keywordsAr: ["تذكيراتي", "تنبيهاتي", "اشعارات", "تذكير جديد", "الجرس", "منبه"],
    keywordsEn: ["reminders", "notifications", "alerts", "my tasks", "bell", "create reminder"],
  },
  {
    id: "kb-gen-04",
    category: "general",
    publicGeneral: true,
    requiredPermissions: [],
    questionAr: "كيف أغير لغة النظام بين العربية والإنجليزية؟",
    questionEn: "How do I switch the interface language between Arabic and English?",
    answerAr:
      "اضغط على زر تبديل اللغة في الشريط العلوي للتحويل الفوري بين العربية (RTL) والإنجليزية (LTR). يلتزم مساعد وسيط الذكي تلقائياً بنفس لغة الواجهة النشطة في جميع ردوده.",
    answerEn:
      "Click the language toggle in the top header bar to switch instantly between Arabic (RTL) and English (LTR). WASIT AI automatically locks its responses to your active interface language.",
    keywordsAr: ["تغيير اللغه", "انجليزي", "عربي", "rtl", "ltr", "لغه النظام"],
    keywordsEn: ["language", "arabic", "english", "switch language", "rtl", "ltr"],
  },
  {
    id: "kb-gen-05",
    category: "general",
    publicGeneral: true,
    requiredPermissions: [],
    questionAr: "كيف أخصص المظهر وحجم الخط لحسابي الشخصي؟",
    questionEn: "How do I customize display theme and font size for my account?",
    answerAr:
      "انتقل إلى قسم **الإعدادات (`Alt + S`)** ثم تبويب **المظهر والعرض** لتغيير حجم الخط (مقياس العرض) وكثافة الجداول وتفضيلات التنبيهات الشخصية دون التأثير على بقية الموظفين (إلا إذا فعّل المالك فرض المظهر الموحد للمكتب).",
    answerEn:
      "Go to **Settings (`Alt + S`)** → **Appearance & Display** to adjust display scale, table density, and personal notification preferences without affecting other staff.",
    keywordsAr: ["المظهر", "الخط", "حجم الخط", "الالوان", "السمه", "الثيم", "كثافه العرض"],
    keywordsEn: ["theme", "font size", "display scale", "appearance", "colors", "density"],
  },
  {
    id: "kb-gen-06",
    category: "general",
    publicGeneral: true,
    requiredPermissions: [],
    questionAr: "كيف أحرك أيقونة مساعد وسيط العائمة أو أعيد إظهارها؟",
    questionEn: "How do I move or restore the floating WASIT assistant button?",
    answerAr:
      "يمكنك سحب أيقونة **مساعد وسيط الذكي** بحرية بالماوس أو اللمس إلى أي زاوية على الشاشة. إذا قمت بسحبها إلى الأسفل لإخفائها مؤقتاً، اضغط على زر «مساعد وسيط» في الشريط العلوي (أو `Alt + A`) لإعادتها فوراً.",
    answerEn:
      "Drag the floating **WASIT AI** robot launcher freely to any position on desktop or mobile. If hidden, click the 'WASIT AI' button in the top bar (or press `Alt + A`) to restore it.",
    keywordsAr: ["الايقونه العائمه", "تحريك المساعد", "اخفاء المساعد", "استرجاع الروبوت", "سحب البوت"],
    keywordsEn: ["floating bot", "move assistant", "hide robot", "drag launcher", "restore assistant"],
  },
  {
    id: "kb-gen-07",
    category: "general",
    publicGeneral: true,
    requiredPermissions: [],
    questionAr: "هل يعمل نظام وسيط والمساعد الذكي عند انقطاع الإنترنت؟",
    questionEn: "Do WASIT and the Smart Assistant work when internet is offline?",
    answerAr:
      "نعم؛ يدعم النظام التخزين المؤقت والمزامنة الآمنة عند عودة الاتصال، كما يتحول **مساعد وسيط الذكي** تلقائياً إلى **وضع المعرفة المحلي المتكامل** للإجابة على أسئلتك التشغيلية وإرشاداتك ضمن صلاحياتك دون انقطاع.",
    answerEn:
      "Yes. WASIT supports offline caching and safe sync on reconnect, and **WASIT Smart Assistant** automatically switches to the **Built-in Offline Knowledge Mode** to answer questions within your permissions.",
    keywordsAr: ["بدون انترنت", "اوفلاين", "انقطاع الاتصال", "المزامنه", "الوضع المحلي"],
    keywordsEn: ["offline", "no internet", "sync", "local mode", "disconnected"],
  },
  {
    id: "kb-gen-08",
    category: "general",
    publicGeneral: true,
    requiredPermissions: [],
    questionAr: "كيف أفتح تذكرة دعم فني أو أستعرض دليل العمل التشغيلي؟",
    questionEn: "How do I open a technical support ticket or read the SOP guide?",
    answerAr:
      "انتقل إلى قسم **المساعدة والدعم (`Alt + H`)** لاستعراض الدليل التشغيلي المعتمد، أو اضغط «تذكرة دعم جديدة» وحدد الأولوية ورمز السجل المرتبط (إن وجد) ليصل الإشعار فوراً إلى الإدارة المختصة.",
    answerEn:
      "Open **Help & Support (`Alt + H`)** to browse the office Operational SOP Guide or click 'New Support Ticket', pick the priority, and optionally link a record code.",
    keywordsAr: ["تذكره دعم", "الدعم الفني", "مشكله تقنيه", "الدليل التشغيلي", "بلاغ"],
    keywordsEn: ["support ticket", "technical support", "sop guide", "report issue", "help desk"],
  },

  // =========================================================================
  // 2. CANDIDATES VAULT & CV UPLOAD (candidates:view / manage) — 10 Entries
  // =========================================================================
  {
    id: "kb-cnd-01",
    category: "candidates",
    requiredPermissions: ["candidates:view", "candidates:manage"],
    questionAr: "ما الطريقة الصحيحة لرفع السيرة الذاتية وإضافة مرشح جديد؟",
    questionEn: "What is the right way to upload a CV and add a new candidate?",
    answerAr:
      "1. افتح قسم **المرشحين** واضغط **«إضافة مرشح جديد»** أو **«استيراد سيرة ذاتية»**.\n2. ارفع ملف السيرة الذاتية (`PDF` أو `DOCX` أو صورة واضحة) ليقوم محلل السير باستخراج الاسم والجنسية والمهنة والعمر والخبرة تلقائياً.\n3. راجع الحقول الإلزامية (الاسم الكامل، الجنسية، المهنة، العمر، سنوات الخبرة، الراتب المتوقع بالريال، رقم الجواز) ثم احفظ السجل.\n4. تُشفَّر أرقام الجوازات تلقائياً بـ AES-256 وتظهر مقنّعة أمنياً.",
    answerEn:
      "1. Open **Candidates** and click **Add Candidate** or **Import CV**.\n2. Upload a clear `PDF`, `DOCX`, or image CV so the parser extracts name, nationality, profession, age, and experience.\n3. Verify all mandatory fields (full name, nationality, profession, age, experience years, expected SAR salary, passport number) and save.\n4. Passport numbers are encrypted at rest and always displayed masked.",
    keywordsAr: ["رفع السيره الذاتيه", "اضافه مرشح", "استيراد سيره", "سيره ذاتيه", "cv", "تسجيل مرشحه", "رفع ملف مرشح"],
    keywordsEn: ["upload cv", "add candidate", "import resume", "create candidate", "parse cv"],
  },
  {
    id: "kb-cnd-02",
    category: "candidates",
    requiredPermissions: ["candidates:view", "candidates:manage"],
    questionAr: "ما الصيغ المدعومة وقواعد تحليل السير الذاتية (Markdown / PDF / Word)؟",
    questionEn: "What file formats and parsing rules apply to CV uploads?",
    answerAr:
      "يدعم النظام ملفات `PDF` و`DOCX` و`DOC` و`TXT` و`PNG/JPG/WEBP`. للحصول على أدق تحليل تلقائي:\n- استخدم ملف PDF نصي واضح أو صورة عالية الدقة بدون تشويش.\n- تأكد من وضوح تاريخ الميلاد أو العمر، الجنسية، المهنة، والخبرة الخليجية.\n- راجع النص المستخرج قبل الاعتماد النهائي للتأكد من عدم تداخل الحقول.",
    answerEn:
      "Supported formats: `PDF`, `DOCX`, `DOC`, `TXT`, and `PNG/JPG/WEBP`. Use clear text-based PDFs or crisp scans with visible DOB/age, nationality, profession, and GCC experience, then review extracted fields before saving.",
    keywordsAr: ["صيغ السيره", "تحليل السيره", "markdown", "pdf", "docx", "استخراج البيانات", "قواعد السيره"],
    keywordsEn: ["cv format", "markdown parsing", "pdf parser", "docx", "cv extraction rules"],
  },
  {
    id: "kb-cnd-03",
    category: "candidates",
    requiredPermissions: ["candidates:view", "candidates:manage"],
    questionAr: "ما الحقول الإلزامية والمستندات المطلوبة لاكتمال ملف المرشح؟",
    questionEn: "What fields and documents are required for a complete candidate file?",
    answerAr:
      "لضمان جاهزية ملف المرشح للمتابعة والمطابقة يجب استكمال:\n- **البيانات الأساسية:** الاسم الكامل، الجنسية، المهنة، العمر، الديانة، الراتب المتوقع، وسنوات الخبرة.\n- **المستندات الثلاثة الأساسية:** السيرة الذاتية (`CV`)، صورة الجواز (`PASSPORT`)، وتقرير الفحص الطبي (`MEDICAL`).\n- يظهر مؤشر النواقص تلقائياً عند نقص أي مستند من هذه الثلاثة.",
    answerEn:
      "A complete candidate file requires core details (full name, nationality, profession, age, religion, expected salary, experience) plus the 3 mandatory vault documents: `CV`, `PASSPORT`, and `MEDICAL`.",
    keywordsAr: ["حقول المرشح", "المستندات المطلوبه", "اكتمال الملف", "نواقص المرشح", "وثائق المرشح"],
    keywordsEn: ["required fields", "candidate documents", "missing docs", "complete profile", "checklist"],
  },
  {
    id: "kb-cnd-04",
    category: "candidates",
    requiredPermissions: ["candidates:view", "candidates:manage"],
    questionAr: "ما دورة حياة حالات المرشح في نظام وسيط؟",
    questionEn: "What is the candidate status lifecycle in WASIT?",
    answerAr:
      "يمر المرشح بالمراحل التالية:\n- `جديد (NEW)` ← عند إدخال الملف.\n- `قيد المراجعة (UNDER_REVIEW)` ← مراجعة المستندات.\n- `تمت المقابلة الداخلية (INTERVIEWED_INTERNALLY)` ← بعد التقييم الداخلي.\n- `متاح للمطابقة (AVAILABLE_FOR_MATCHING)` ← جاهز للترشيح.\n- `محجوز (RESERVED)` ← مرتبط بحجز نشط.\n- `تم التوظيف (HIRED)` ← لا تتحقق إلا بعد اجتياز بوابة التسليم الرسمي.\n- `مرفوض داخلياً / منسحب` ← خارج المطابقة.",
    answerEn:
      "Lifecycle stages: `NEW` → `UNDER_REVIEW` → `INTERVIEWED_INTERNALLY` → `AVAILABLE_FOR_MATCHING` → `RESERVED` → `HIRED` (only after Official Handover), or `REJECTED_INTERNALLY` / `WITHDRAWN`.",
    keywordsAr: ["حالات المرشح", "دوره حياه المرشح", "متاح للمطابقه", "محجوز", "حاله المرشحه", "تتبع الحاله"],
    keywordsEn: ["candidate status", "lifecycle", "available for matching", "reserved", "hired status"],
  },
  {
    id: "kb-cnd-05",
    category: "candidates",
    requiredPermissions: ["candidates:view", "candidates:manage"],
    questionAr: "لماذا تظهر أرقام الجوازات مقنّعة ولا تظهر أسماء مكاتب الإرسال الخارجية؟",
    questionEn: "Why are passport numbers masked and external CV agencies hidden?",
    answerAr:
      "حمايةً للخصوصية وأمن البيانات في **وسيط التعاون**:\n- تُشفَّر أرقام الجوازات وتظهر مقنّعة (`****1234`) دائماً في القوائم والمساعد الذكي ولا يجوز مشاركتها في رسائل واتساب.\n- تُحجب أسماء المكاتب والوكالات الخارجية المرسلة للسير الذاتية تماماً لحماية سرية مصادر الاستقدام.",
    answerEn:
      "For strict privacy & trade-secret protection in WASIT, passport numbers are encrypted and shown masked (`****1234`), and external CV source agency names are never disclosed in assistant outputs or client messages.",
    keywordsAr: ["رقم الجواز", "تشفير الجواز", "اخفاء الجواز", "المكتب الخارجي", "وكاله السيره", "خصوصيه المرشح"],
    keywordsEn: ["passport masked", "passport privacy", "external agency", "cv agency hidden", "pii"],
  },
  {
    id: "kb-cnd-06",
    category: "candidates",
    requiredPermissions: ["candidates:view", "candidates:manage"],
    questionAr: "ما المقصود بالحظر التشغيلي (Operational Block) على ملف المرشح؟",
    questionEn: "What is an Operational Block on a candidate profile?",
    answerAr:
      "الحظر التشغيلي يمنع ظهور المرشح في قوائم الإتاحة أو حجزه مؤقتاً عند وجود مانع جوهري (مثل فشل الفحص الطبي أو انتهاء صلاحية الجواز أو وجود ملاحظة تحقيق). يُرفع الحظر بعد معالجة السبب وتوثيق التحديث.",
    answerEn:
      "An Operational Block temporarily excludes a candidate from matching or reservation when a blocking issue exists (e.g., medical failure or expired passport) until resolved and documented.",
    keywordsAr: ["حظر تشغيلي", "محظور", "مرشح غير متاح", "منع المطابقه", "operational block"],
    keywordsEn: ["operational block", "blocked candidate", "unavailable candidate"],
  },
  {
    id: "kb-cnd-07",
    category: "candidates",
    requiredPermissions: ["candidates:view", "candidates:manage"],
    questionAr: "كيف أسجل التقييم الداخلي وملاحظات المقابلة الأولية للمرشح؟",
    questionEn: "How do I record internal interview evaluation and score for a candidate?",
    answerAr:
      "افتح بطاقة المرشح في قسم **المرشحين**، أدخل درجة التقييم الداخلي (من 0 إلى 100) وملاحظات التقييم المهني (اللغة، الخبرة العملية، الجاهزية للسفر)، ثم حدّث حالته إلى **متاح للمطابقة** إذا اجتاز التقييم.",
    answerEn:
      "Open the candidate card in **Candidates**, enter the internal evaluation score (0–100) and screening notes (language, skills, travel readiness), then update status to **Available for Matching** if passed.",
    keywordsAr: ["التقييم الداخلي", "درجه المقابله", "تقييم المرشح", "فحص المرشح", "مقابله داخليه"],
    keywordsEn: ["internal interview", "evaluation score", "screen candidate", "assessment"],
  },
  {
    id: "kb-cnd-08",
    category: "candidates",
    requiredPermissions: ["candidates:view", "candidates:manage"],
    questionAr: "كيف أبحث عن مرشحين حسب الجنسية أو المهنة أو الخبرة الخليجية؟",
    questionEn: "How do I filter candidates by nationality, profession, or GCC experience?",
    answerAr:
      "في قسم **المرشحين** استخدم شريط الفلاتر (الجنسية، المهنة، الحالة، الخبرة الخليجية، وسقف الراتب)، أو اسألني هنا مباشرة مثل: «اعرض المرشحين المتاحين بمهنة طباخة مع خبرة خليجية» — وستظهر النتائج تلقائياً ضمن دولتك/صلاحياتك.",
    answerEn:
      "Use the filter bar in **Candidates** (nationality, profession, status, GCC experience, salary cap), or ask me directly to search available candidates within your permitted scope.",
    keywordsAr: ["بحث مرشحين", "فلتره المرشحين", "خبره خليجيه", "حسب الجنسيه", "حسب المهنه"],
    keywordsEn: ["search candidates", "filter candidates", "gcc experience", "by nationality", "by profession"],
  },
  {
    id: "kb-cnd-09",
    category: "candidates",
    requiredPermissions: ["candidates:view", "candidates:manage"],
    questionAr: "كيف أقارن بين أكثر من مرشح قبل اتخاذ القرار؟",
    questionEn: "How can I compare multiple candidates side by side?",
    answerAr:
      "اطلب مني مباشرة: «قارن بين المرشحين CND-... و CND-...» أو «قارن أفضل المرشحين المتاحين»، وسأعرض لك جدول مقارنة منظماً يشمل العمر والخبرة الخليجية والراتب المتوقع ودرجة التقييم الداخلي.",
    answerEn:
      "Ask me directly: 'Compare candidates CND-... and CND-...' or 'Compare top available candidates' to generate a structured side-by-side table of age, GCC experience, salary, and score.",
    keywordsAr: ["مقارنه مرشحين", "قارن بين", "جدول مقارنه", "افضل مرشح"],
    keywordsEn: ["compare candidates", "side by side", "best candidate", "comparison"],
  },
  {
    id: "kb-cnd-10",
    category: "candidates",
    requiredPermissions: ["candidates:view", "candidates:manage"],
    questionAr: "ما سياسة نطاق الدولة للمندوبين عند استعراض المرشحين؟",
    questionEn: "How does country-scoped access work for delegates viewing candidates?",
    answerAr:
      "عند تخصيص المندوب لدولة أو منطقة محددة، يعزل النظام تلقائياً جميع قوائم المرشحين والبحث والعدّادات ونتائج المساعد الذكي لتقتصر حصراً على مرشحي تلك الدولة دون إظهار أي بيانات من دول أخرى.",
    answerEn:
      "When a delegate has an assigned country scope, all candidate lists, counters, searches, and assistant answers are strictly isolated to candidates from that assigned country only.",
    keywordsAr: ["نطاق الدوله", "منطقتي", "دولتي", "مرشحي دولتي", "عزل جغرافي", "مندوب"],
    keywordsEn: ["country scope", "my region", "assigned country", "delegate scope", "regional isolation"],
  },

  // =========================================================================
  // 3. EXTERNAL PROCEDURES & FOLLOW-UP (external:procedures:view/manage) — 10 Entries
  // =========================================================================
  {
    id: "kb-prc-01",
    category: "procedures",
    requiredPermissions: ["external:procedures:view", "external:procedures:manage", "external:view"],
    questionAr: "ما المراحل الست الأساسية في الإجراءات الخارجية؟",
    questionEn: "What are the 6 core stages of External Procedures?",
    answerAr:
      "تتدرج الإجراءات الخارجية عبر 6 محطات رئيسية:\n1. **مساند / التفويض الحكومي (`INITIATED` → `GOV_AUTH_PENDING`)**\n2. **الفحص الطبي (`MEDICAL_CHECK`)**\n3. **إصدار وتختيم التأشيرة (`VISA_ISSUED`)**\n4. **حجز التذكرة (`TICKET_BOOKED`)**\n5. **المغادرة (`TRAVELLED`)**\n6. **الوصول وبانتظار التسليم (`ARRIVED_PENDING_HANDOVER`)** ثم **التسليم الرسمي (`HANDED_OVER`)**.",
    answerEn:
      "The 6 operational milestones are: 1) Musaned / Gov Auth (`GOV_AUTH_PENDING`) → 2) Medical Check (`MEDICAL_CHECK`) → 3) Visa Issued (`VISA_ISSUED`) → 4) Ticket Booked (`TICKET_BOOKED`) → 5) Departed (`TRAVELLED`) → 6) Arrived Pending Handover (`ARRIVED_PENDING_HANDOVER`) before Official Handover.",
    keywordsAr: ["مراحل الاجراءات", "الست مراحل", "مساند", "الفحص الطبي", "التاشيره", "التذكره", "المغادره", "الوصول"],
    keywordsEn: ["6 stages", "external procedure stages", "musaned", "medical", "visa", "ticket", "departure", "arrival"],
  },
  {
    id: "kb-prc-02",
    category: "procedures",
    requiredPermissions: ["external:procedures:view", "external:procedures:manage", "external:view"],
    questionAr: "متى يُصنَّف ملف الإجراء الخارجي كملف متأخر (قواعد SLA)؟",
    questionEn: "When is an external procedure flagged as delayed (SLA rules)?",
    answerAr:
      "يرصد رادار التأخيرات (SLA) الملف كمتأخر تلقائياً في حالتين:\n- مرور **أكثر من 48 ساعة** بدون تحديث حالة في أي مرحلة نشطة.\n- مرور **أكثر من 24 ساعة** بعد الوصول (`ARRIVED_PENDING_HANDOVER`) دون استكمال محضر التسليم.\nيمكنك قول «فحص حالات التأخير» لأستخرج لك القائمة المحدثة فوراً ضمن نطاقك.",
    answerEn:
      "The SLA radar flags an active procedure as delayed when more than **48 hours** pass without an update in any active stage, or more than **24 hours** after arrival (`ARRIVED_PENDING_HANDOVER`) without handover completion.",
    keywordsAr: ["تاخيرات", "ملفات متاخره", "رادار التاخير", "sla", "48 ساعه", "24 ساعه", "متاخر عن التحديث"],
    keywordsEn: ["sla", "delayed procedures", "delay threshold", "48 hours", "24 hours", "overdue procedure"],
  },
  {
    id: "kb-prc-03",
    category: "procedures",
    requiredPermissions: ["external:procedures:view", "external:procedures:manage", "external:stage:update"],
    questionAr: "كيف أحدّث مرحلة ملف إجراء خارجي وأوثّق رقم التأشيرة أو الرحلة؟",
    questionEn: "How do I update a procedure stage and log visa or flight numbers?",
    answerAr:
      "من قسم **الإجراءات الخارجية** اختر الملف (`PRC-...`)، اضغط **تحديث المرحلة**، حدد المرحلة الجديدة وأدخل رقم التأشيرة أو رقم الرحلة وملاحظة المتابعة ثم احفظ. كما يمكنك طلب تجهيز بطاقة تحديث (L3) مني للمراجعة والاعتماد عند امتلاك صلاحية التحديث.",
    answerEn:
      "In **External Procedures**, open the file (`PRC-...`), click **Update Stage**, select the next milestone, enter visa/flight details and notes, and save—or ask me to prepare an L3 approval card if you hold stage update permission.",
    keywordsAr: ["تحديث مرحله", "تغيير المرحله", "رقم التاشيره", "رقم الرحله", "تسجيل التذكره", "تحديث اجراء"],
    keywordsEn: ["update stage", "visa number", "flight number", "advance procedure", "milestone update"],
  },
  {
    id: "kb-prc-04",
    category: "procedures",
    requiredPermissions: ["external:procedures:view", "external:procedures:manage", "external:view"],
    questionAr: "كيف أتعامل مع حالة فشل الفحص الطبي (غير لائق طبياً)؟",
    questionEn: "How should a Medical Failed (unfit) procedure be handled?",
    answerAr:
      "عند ظهور نتيجة الفحص الطبي «غير لائق» (`MEDICAL_FAILED`):\n1. حدّث مرحلة الملف إلى `غير لائق طبياً` مع إرفاق التقرير.\n2. يُحظر الاستبدال الآلي الصامت؛ تُطبّق سياسة **الاستبدال اليدوي الموثّق** فقط بعد مراجعة الإدارة المختصة.\n3. يوثّق النظام الحدث تلقائياً في السجل ويُنبه الإدارة لاتخاذ إجراء الاستبدال.",
    answerEn:
      "When a candidate fails medical screening (`MEDICAL_FAILED`): update the stage with proof attached. Silent auto-replacement is prohibited—WASIT enforces documented **manual replacement** with management notification.",
    keywordsAr: ["فشل الفحص الطبي", "غير لائق طبيا", "medical_failed", "استبدال طبي", "نتيجه الفحص"],
    keywordsEn: ["medical failed", "unfit medical", "medical failure", "manual replacement"],
  },
  {
    id: "kb-prc-05",
    category: "procedures",
    requiredPermissions: ["external:procedures:view", "external:procedures:manage", "external:view"],
    questionAr: "كيف أرفع إثباتات ومرفقات المراحل (تأشيرة، فحص طبي، تذكرة)؟",
    questionEn: "How do I attach stage proof documents (medical, visa, ticket)?",
    answerAr:
      "داخل تفاصيل ملف الإجراء الخارجي، افتح تبويب **المرفقات والإثباتات** وارفع صورة أو PDF للتفويض أو الفحص الطبي أو التأشيرة أو تذكرة الطيران. تُحفظ جميع الملفات في الخزنة المحلية المشفرة وتُربط بتاريخ المرحلة.",
    answerEn:
      "Inside the external procedure record, open **Proof Attachments** and upload the PDF or image for Musaned authorization, medical report, visa stamp, or air ticket. Files are stored in the protected local vault.",
    keywordsAr: ["مرفقات المراحل", "اثبات المرحله", "رفع التذكره", "رفع التاشيره", "رفع الفحص الطبي"],
    keywordsEn: ["stage proof", "attachments", "upload visa", "upload ticket", "medical report upload"],
  },
  {
    id: "kb-prc-06",
    category: "procedures",
    requiredPermissions: ["external:procedures:view", "external:procedures:manage", "external:ping:send"],
    questionAr: "ما فائدة تنبيه المتابعة الذكي (Smart Ping) في الإجراءات الخارجية؟",
    questionEn: "How does Smart Ping escalation work in External Procedures?",
    answerAr:
      "عند تأخر ملف عن الحد الزمني للمرحلة، يتيح زر **إشعار متابعة ذكي (Smart Ping)** إرسال تنبيه فوري للمسؤول المعني وتوثيق المتابعة في السجل الزمني للملف لتقليص زمن التعليق وتسريع الإنجاز.",
    answerEn:
      "When a file exceeds stage SLA, **Smart Ping** sends an immediate escalation alert to the responsible staff member and logs the follow-up in the procedure timeline.",
    keywordsAr: ["smart ping", "تنبيه متابعه", "تصعيد التاخير", "متابعه المندوب", "اشعار متابعه"],
    keywordsEn: ["smart ping", "escalation", "ping delegate", "follow up alert"],
  },
  {
    id: "kb-prc-07",
    category: "procedures",
    requiredPermissions: ["external:procedures:view", "external:procedures:manage", "external:view"],
    questionAr: "ما الإجراء عند إلغاء ملف مرشحة أثناء الإجراءات الخارجية؟",
    questionEn: "What happens when a procedure file is cancelled mid-process?",
    answerAr:
      "إلغاء ملف الإجراء (`FILE_CANCELLED` أو `CANCELLED`) عملية حساسة تتطلب صلاحية الإلغاء مع كتابة سبب موثّق وإدخال رمز التأكيد. عند الاعتماد، يُحرَّر الحجز تلقائياً وتُحدَّث الكميات وتُرسل إشعارات فورية للمدير العام والمشرف ومدير العمليات.",
    answerEn:
      "Cancelling a procedure (`FILE_CANCELLED` / `CANCELLED`) is a sensitive action requiring cancellation permission, documented reason, and code confirmation. It releases the reservation and notifies management.",
    keywordsAr: ["الغاء ملف", "الغاء اجراء", "انسحاب المرشحه", "file_cancelled", "الغاء التاشيره"],
    keywordsEn: ["cancel file", "cancel procedure", "candidate backed out", "file cancelled"],
  },
  {
    id: "kb-prc-08",
    category: "procedures",
    requiredPermissions: ["external:procedures:view", "external:procedures:manage", "external:view"],
    questionAr: "كيف أصيغ رسالة واتساب مهنية لمتابعة إجراء خارجي؟",
    questionEn: "How do I draft a professional WhatsApp follow-up message for a procedure?",
    answerAr:
      "تأكد أن تكون الرسالة مختصرة وواضحة وتشمل رمز الملف والمرحلة الحالية والخطوة المطلوبة فقط، مع **الامتناع التام** عن ذكر رقم الجواز الكامل أو أرقام الآيبان. يمكنك أن تطلب مني: «صغ رسالة واتساب متابعة لملف PRC-...» لأجهز لك مسودة جاهزة للنسخ اليدوي.",
    answerEn:
      "Keep follow-up messages concise with only the file code, current stage, and next required step—strictly excluding full passport numbers or IBANs. Ask me to draft a clean copy-only WhatsApp update anytime.",
    keywordsAr: ["رساله واتساب", "صياغه متابعه", "قالب واتساب", "متابعه خارجيه", "مسوده واتساب"],
    keywordsEn: ["whatsapp draft", "follow-up message", "procedure message", "whatsapp template"],
  },
  {
    id: "kb-prc-09",
    category: "procedures",
    requiredPermissions: ["external:procedures:view", "external:procedures:manage", "external:view"],
    questionAr: "كيف أتابع الرحلات القادمة والموعد المتوقع للوصول؟",
    questionEn: "How do I track upcoming flights and expected arrival dates?",
    answerAr:
      "في قسم **الإجراءات الخارجية** فلتر الملفات حسب مرحلة `تم حجز التذكرة` أو `غادر في طريقه للمملكة` لعرض أرقام الرحلات ومواعيد الوصول المتوقعة، والاستعداد لاستقبال المرشح قبل 24 ساعة من الهبوط.",
    answerEn:
      "Filter **External Procedures** by `TICKET_BOOKED` or `TRAVELLED` to review flight numbers and expected arrival dates so reception is prepared at least 24 hours ahead.",
    keywordsAr: ["الرحلات", "موعد الوصول", "تذكره السفر", "القادمون", "استقبال المطار"],
    keywordsEn: ["flight tracking", "arrival date", "ticketed candidates", "airport pickup"],
  },
  {
    id: "kb-prc-10",
    category: "procedures",
    requiredPermissions: ["external:procedures:view", "external:procedures:manage", "external:view"],
    questionAr: "كيف أستعرض ملخص حالة مرشحي منطقتي أو دولتي؟",
    questionEn: "How can I view a status summary for candidates and procedures in my country?",
    answerAr:
      "اسألني مباشرة: «لخص حالة مرشحي دولتي» أو «اعرض تأخيرات مرشحي منطقتي»، وسأجمع لك الأعداد الحية حسب الحالة والملفات المتأخرة حصراً لدولتك المعينة.",
    answerEn:
      "Ask me directly: 'Summarize my country candidates' or 'Check delays in my region' to get live status counts and delayed files filtered strictly to your assigned country.",
    keywordsAr: ["ملخص دولتي", "مرشحي منطقتي", "متابعه منطقتي", "حاله دولتي"],
    keywordsEn: ["my country summary", "regional status", "my region delays"],
  },

  // =========================================================================
  // 4. OFFICIAL HANDOVER GATE (external:handover:complete) — 4 Entries
  // =========================================================================
  {
    id: "kb-hnd-01",
    category: "handover",
    requiredPermissions: ["external:handover:complete", "external:procedures:manage"],
    questionAr: "ما هي قاعدة بوابة التسليم الرسمي واعتماد التوظيف؟",
    questionEn: "What is the Official Handover Gate & Hiring Approval rule?",
    answerAr:
      "وصول العمالة إلى المملكة (`ARRIVED_PENDING_HANDOVER`) **لا يعني** اكتمال التوظيف تلقائياً. لا يتحول المرشح إلى حالة `تم التوظيف (HIRED)` ولا تُحتسب الكمية ضمن `المسلَّم (DHQ)` إلا بعد اجتياز **بوابة التسليم الرسمي** وتوثيق محضر الاستلام من مخوّلي التسليم.",
    answerEn:
      "Candidate arrival (`ARRIVED_PENDING_HANDOVER`) does **not** automatically mark hiring complete. A candidate only becomes `HIRED` and increments `DHQ` after passing the **Official Handover Gate** with verified handover records by authorized staff.",
    keywordsAr: ["بوابه التسليم", "التسليم الرسمي", "اعتماد التوظيف", "محضر التسليم", "handed_over"],
    keywordsEn: ["official handover gate", "hiring approval", "handover completion", "arrival vs hired"],
  },
  {
    id: "kb-hnd-02",
    category: "handover",
    requiredPermissions: ["external:handover:complete", "external:procedures:manage"],
    questionAr: "ما متطلبات إتمام محضر التسليم الرسمي؟",
    questionEn: "What are the requirements to complete an Official Handover?",
    answerAr:
      "يشترط أن يكون الملف في مرحلة `وصل — بانتظار محضر التسليم`، مع إدخال اسم المستلم/الكفيل، تاريخ ووقت التسليم الفعلي، وملاحظات التسليم أو إرفاق المحضر الموقّع، مع امتلاك صلاحية `external:handover:complete`.",
    answerEn:
      "The file must be in `ARRIVED_PENDING_HANDOVER` stage, the user must hold `external:handover:complete`, and recipient details, handover timestamp, and signed receipt notes/proof must be documented.",
    keywordsAr: ["متطلبات التسليم", "محضر الاستلام", "توثيق التسليم", "شروط التسليم الرسمي"],
    keywordsEn: ["handover requirements", "signed receipt", "handover checklist"],
  },
  {
    id: "kb-hnd-03",
    category: "handover",
    requiredPermissions: ["external:handover:complete", "external:procedures:manage"],
    questionAr: "ماذا يتغير تلقائياً في النظام بعد اعتماد التسليم الرسمي؟",
    questionEn: "What updates automatically once Official Handover is approved?",
    answerAr:
      "عند إتمام التسليم الرسمي:\n1. تتغير مرحلة الإجراء إلى `تم التسليم الرسمي (HANDED_OVER)` وتُقفل ضد التعديل.\n2. تتغير حالة المرشح إلى `تم التوظيف (HIRED)`.\n3. تُحدَّث معادلة الكميات تلقائياً (يرتفع `DHQ` وينخفض `IPQ`) وتُقفل الفاتورة/الطلب عند اكتمال كامل الكمية.",
    answerEn:
      "Upon Official Handover: procedure locks as `HANDED_OVER`, candidate becomes `HIRED`, reservation completes as `COMPLETED_HIRED`, and request quantities automatically increment `DHQ` and decrement `IPQ`.",
    keywordsAr: ["اثر التسليم", "تحديث dhq", "اقفال الملف", "بعد التسليم الرسمي"],
    keywordsEn: ["after handover", "dhq update", "hired transition", "lock procedure"],
  },
  {
    id: "kb-hnd-04",
    category: "handover",
    requiredPermissions: ["external:handover:complete", "external:procedures:manage"],
    questionAr: "هل يمكن اعتماد التسليم الرسمي عبر المساعد الذكي مباشرة؟",
    questionEn: "Can Official Handover be executed directly through the AI Assistant?",
    answerAr:
      "لا؛ حفاظاً على الحوكمة والامتثال، يجب تنفيذ **بوابة التسليم الرسمي** حصراً عبر شاشة الإجراءات الخارجية الرسمية بواسطة موظف يملك صلاحية `external:handover:complete`، ويقتصر دور المساعد على تنبيهك بالملفات الجاهزة للتسليم.",
    answerEn:
      "No. For governance compliance, Official Handover must always be finalized directly on the official External Procedures screen by staff holding `external:handover:complete`.",
    keywordsAr: ["تنفيذ التسليم من المساعد", "اعتماد التسليم بالذكاء", "حوكمة التسليم"],
    keywordsEn: ["handover via ai", "handover governance"],
  },

  // =========================================================================
  // 5. RECRUITMENT REQUESTS & QUANTITY ENGINE (requests:view/manage) — 7 Entries
  // =========================================================================
  {
    id: "kb-req-01",
    category: "requests",
    requiredPermissions: ["requests:view", "requests:manage"],
    questionAr: "كيف يعمل محرك الكميات الموحد في طلبات الاستقدام (ORQ/ERQ/IPQ/RUQ)؟",
    questionEn: "How does the Unified Quantity Engine (ORQ/ERQ/IPQ/RUQ) work?",
    answerAr:
      "يحسب نظام وسيط الكميات آلياً وفق المعادلات المعتمدة:\n- **الفعلي (`ERQ`) = المطلوب أصلاً (`ORQ`) − الملغي (`CQ`)**\n- **قيد الإجراء (`IPQ`) = المحجوز والمكتمل (`AAQ`) − المسلَّم (`DHQ`)**\n- **المتبقي غير المغطى (`RUQ`) = الفعلي (`ERQ`) − المحجوز والمكتمل (`AAQ`)**\nويمنع النظام أي تعديل يؤدي إلى قيمة سالبة أو تجاوز الحد الفعلي.",
    answerEn:
      "WASIT enforces strict quantity invariants:\n- **Effective (`ERQ`) = Original (`ORQ`) − Cancelled (`CQ`)**\n- **In-Progress (`IPQ`) = Active+Hired (`AAQ`) − Delivered (`DHQ`)**\n- **Remaining Unfilled (`RUQ`) = Effective (`ERQ`) − `AAQ`**\nNo operation may violate non-negativity invariants.",
    keywordsAr: ["محرك الكميات", "معادله الكميات", "orq", "erq", "aaq", "dhq", "ipq", "ruq", "الفعلي", "المتبقي", "قيد الاجراء"],
    keywordsEn: ["quantity engine", "orq", "erq", "aaq", "dhq", "ipq", "ruq", "formulas", "remaining unfilled"],
  },
  {
    id: "kb-req-02",
    category: "requests",
    requiredPermissions: ["requests:view", "requests:manage"],
    questionAr: "كيف أنشئ طلب استقدام جديد؟",
    questionEn: "How do I create a new Recruitment Request?",
    answerAr:
      "افتح قسم **طلبات الاستقدام (`Alt + 5`)**، اضغط **«طلب جديد»**، اختر العميل والأولوية، ثم أضف بنود الطلب (المهنة، الجنسية، الكمية المطلوبة `ORQ`، شروط العمر والراتب والخبرة الخليجية) واضغط حفظ ليصدر رقم الطلب (`REQ-...`).",
    answerEn:
      "Open **Recruitment Requests (`Alt + 5`)**, click **New Request**, select the client and priority, add line items (profession, nationality, quantity `ORQ`, age/salary/GCC requirements), and save to issue a `REQ-...` code.",
    keywordsAr: ["انشاء طلب", "طلب استقدام جديد", "اضافه طلب", "بند طلب"],
    keywordsEn: ["create request", "new recruitment request", "add order", "line item"],
  },
  {
    id: "kb-req-03",
    category: "requests",
    requiredPermissions: ["requests:view", "requests:manage"],
    questionAr: "كيف أعدل كمية طلب استقدام (زيادة أو تخفيض)؟",
    questionEn: "How do I increase or reduce a recruitment request quantity?",
    answerAr:
      "من داخل الطلب اختر **تعديل الكمية** (`ADDITION` لزيادة `ORQ` أو `REDUCTION` لزيادة الملغي `CQ`) مع توثيق السبب التشغيلي. لا يمكن تخفيض `ERQ` لأقل من المحجوز الفعلي (`AAQ`). ويسجَّل كل تعديل في تاريخ الكميات وسجل التدقيق.",
    answerEn:
      "Open the request and select **Adjust Quantity** (`ADDITION` or `REDUCTION`) with a documented reason. Reduction cannot drop `ERQ` below `AAQ`. Every adjustment is logged in quantity history and the Audit Log.",
    keywordsAr: ["تعديل الكميه", "زياده الكميه", "تخفيض الكميه", "الغاء جزء من الطلب", "addition", "reduction"],
    keywordsEn: ["adjust quantity", "increase quantity", "reduce quantity", "quantity change"],
  },
  {
    id: "kb-req-04",
    category: "requests",
    requiredPermissions: ["requests:view", "requests:manage"],
    questionAr: "كيف أستورد جداول مراحل الطلبات من ملفات Excel أو PDF؟",
    questionEn: "How do I import recruitment stage sheets from Excel or PDF?",
    answerAr:
      "في قسم **طلبات الاستقدام** استخدم أداة **الاستيراد الذكي** لرفع ملفات `XLSX/CSV/PDF` الخاصة بمتابعة المراحل، حيث يطابق النظام الأعمدة تلقائياً ويسمح بمعاينة الصفوف قبل ربطها بالطلب والمرشحين.",
    answerEn:
      "Use **Smart Import** inside **Recruitment Requests** to upload `XLSX/CSV/PDF` stage sheets. The importer maps columns automatically and lets you preview rows before linking them.",
    keywordsAr: ["استيراد اكسل", "استيراد pdf", "جدول المراحل", "رفع شيت الطلبات"],
    keywordsEn: ["import excel", "import pdf", "stage sheet", "xlsx import"],
  },
  {
    id: "kb-req-05",
    category: "requests",
    requiredPermissions: ["requests:view", "requests:manage"],
    questionAr: "ما معنى حالات الطلب (مفتوح، قيد التنفيذ، مكتمل جزئياً، مكتمل)؟",
    questionEn: "What do the request statuses mean?",
    answerAr:
      "- **مفتوح (`OPEN`):** لم تُحجز أي كمية بعد.\n- **قيد التنفيذ (`IN_PROGRESS`):** توجد حجوزات أو إجراءات جارية.\n- **مكتمل جزئياً (`PARTIALLY_FULFILLED`):** تم تسليم جزء من الكمية وبقي جزء آخر.\n- **مكتمل (`COMPLETED`):** `DHQ = ERQ` وتم تسليم كامل الكمية الفعلية.\n- **ملغى (`CANCELLED`):** أُلغي الطلب بالكامل.",
    answerEn:
      "`OPEN` (no reservations yet), `IN_PROGRESS` (active reservations/procedures), `PARTIALLY_FULFILLED` (some delivered, remainder active/open), `COMPLETED` (`DHQ = ERQ`), `CANCELLED` (fully cancelled).",
    keywordsAr: ["حالات الطلب", "مكتمل جزئيا", "طلب مفتوح", "متي يكتمل الطلب"],
    keywordsEn: ["request status", "partially fulfilled", "completed request", "open request"],
  },
  {
    id: "kb-req-06",
    category: "requests",
    requiredPermissions: ["requests:view", "requests:manage"],
    questionAr: "كيف أصدّر ملخص حالة طلبات الاستقدام كملف PDF رسمي؟",
    questionEn: "How do I export a quick PDF summary of recruitment requests?",
    answerAr:
      "في أعلى شاشة **إدارة الطلبات** اضغط على زر **«تصدير سريع»** لتنزيل أو طباعة ملخص فوري للطلبات الظاهرة حالياً (حسب الفلاتر النشطة) بتنسيق ترويسة مكتب وسيط التعاون الرسمي مع جدول الكميات.",
    answerEn:
      "Click the **Quick Export** button in the **Recruitment Requests** header to generate an official WASIT letterhead PDF summary of the currently visible/filtered requests and quantities.",
    keywordsAr: ["تصدير سريع", "pdf الطلبات", "طباعه ملخص الطلبات", "تنزيل الطلبات"],
    keywordsEn: ["quick export", "export requests pdf", "print requests summary"],
  },
  {
    id: "kb-req-07",
    category: "requests",
    requiredPermissions: ["requests:view", "requests:manage"],
    questionAr: "كيف أؤرشف طلباً أو أستعرض لقطات الأرشفة السابقة؟",
    questionEn: "How do I archive a request and view archived snapshots?",
    answerAr:
      "من قائمة خيارات الطلب يمكنك أرشفة اللقطة الحالية مع ذكر السبب، بحيث تُحفظ نسخة مرجعية مؤرخة داخل سجل الأرشيف دون المساس بسجلات المحاسبة أو التدقيق.",
    answerEn:
      "Archive a request snapshot with a documented reason from the request actions menu to keep a timestamped reference without disturbing financial or audit ledgers.",
    keywordsAr: ["ارشفه الطلب", "لقطه ارشيف", "طلبات مؤرشفه"],
    keywordsEn: ["archive request", "archived snapshot"],
  },

  // =========================================================================
  // 6. CLIENTS, MATCHING & WHATSAPP INTERVIEWS — 8 Entries
  // =========================================================================
  {
    id: "kb-cli-01",
    category: "clients",
    requiredPermissions: ["customers:view", "customers:manage"],
    questionAr: "ما الذي يعرضه ملف العميل الشامل (Client 360°)؟",
    questionEn: "What does the Client 360° profile display?",
    answerAr:
      "يجمع ملف **العميل 360°** بيانات العميل (فرد أو شركة)، جميع طلبات الاستقدام المرتبطة به، سجل التواصل عبر واتساب والهاتف، والملخص المالي (لمن يملك صلاحية المالية فقط) في شاشة موحدة.",
    answerEn:
      "The **Client 360°** profile unifies individual/company details, linked recruitment requests, full WhatsApp/phone interaction history, and financial summary (for finance-authorized roles only).",
    keywordsAr: ["ملف العميل", "360", "بيانات العميل", "سجل تواصل العميل", "افراد وشركات"],
    keywordsEn: ["client 360", "customer profile", "interaction log", "company client"],
  },
  {
    id: "kb-cli-02",
    category: "clients",
    requiredPermissions: ["customers:view", "customers:manage"],
    questionAr: "كيف أوثّق ملاحظة تواصل جديدة في سجل العميل؟",
    questionEn: "How do I log a new customer interaction note?",
    answerAr:
      "افتح ملف العميل في قسم **العملاء (`Alt + 4`)** واختر قناة التواصل (واتساب، هاتف، حضوري، بريد) ثم أضف الملاحظة. كما يمكنك طلب تجهيز بطاقة موافقة (L3) مني لتوثيق التواصل مباشرة.",
    answerEn:
      "Open the client in **Clients (`Alt + 4`)**, pick the channel (WhatsApp, Phone, In-Office, Email), and add the note—or ask me to create an L3 approval card to log it.",
    keywordsAr: ["توثيق تواصل", "ملاحظه عميل", "سجل المكالمات", "تواصل واتساب العميل"],
    keywordsEn: ["log interaction", "customer note", "call log", "client follow up"],
  },
  {
    id: "kb-cli-03",
    category: "clients",
    requiredPermissions: ["customers:view", "customers:manage"],
    questionAr: "لماذا تظهر أرقام هواتف العملاء مخفية أو مقنّعة لدى بعض الموظفين؟",
    questionEn: "Why are client phone numbers masked for some staff members?",
    answerAr:
      "يمكن للإدارة تفعيل خيار **إخفاء أرقام هواتف العملاء (`hideClientPhones`)** على حسابات محددة؛ وعند تفعيله تظهر الأرقام مقنّعة (`••••••XX`) في الشاشات وفي جميع ردود ومسودات المساعد الذكي حمايةً لخصوصية العملاء.",
    answerEn:
      "Management can enable `hideClientPhones` on specific staff accounts. When active, phone numbers are masked (`••••••XX`) across both ERP screens and all assistant outputs.",
    keywordsAr: ["اخفاء ارقام العملاء", "قناع الهاتف", "رقم جوال العميل", "خصوصيه العميل"],
    keywordsEn: ["mask phones", "hide client phones", "phone privacy"],
  },
  {
    id: "kb-mat-01",
    category: "matching",
    requiredPermissions: ["requests:view", "candidates:view"],
    requireAllPermissions: true,
    questionAr: "كيف يعمل محرك المطابقة الحتمي لحساب نسبة التطابق بين المرشح والطلب؟",
    questionEn: "How does the deterministic Matching Engine score candidates?",
    answerAr:
      "يقيّم محرك المطابقة تلقائياً تطابق المرشحين المتاحين (`AVAILABLE_FOR_MATCHING`) مع بند الطلب بناءً على: الجنسية، المهنة، نطاق العمر، سقف الراتب، الديانة، الخبرة الخليجية، ودرجة التقييم الداخلي، مع عرض أسباب التطابق وعدم التطابق بوضوح.",
    answerEn:
      "The Matching Engine scores `AVAILABLE_FOR_MATCHING` candidates against request line-item criteria (nationality, profession, age range, salary cap, religion, GCC experience, and internal score) with explicit match/mismatch reasons.",
    keywordsAr: ["محرك المطابقه", "نسبه التطابق", "كيف تتم المطابقه", "ترشيح مرشح لطلب"],
    keywordsEn: ["matching engine", "match score", "recommend candidates", "matching criteria"],
  },
  {
    id: "kb-mat-02",
    category: "matching",
    requiredPermissions: ["requests:view", "candidates:view"],
    requireAllPermissions: true,
    questionAr: "ما هو الحجز الذري (Atomic Reservation) وكيف يمنع تضارب المرشحين؟",
    questionEn: "What is an Atomic Reservation and how does it prevent double-booking?",
    answerAr:
      "يضمن **الحجز الذري** أنه لا يمكن حجز المرشح الواحد لأكثر من طلب في نفس اللحظة. بمجرد تأكيد الحجز تتحول حالة المرشح إلى `RESERVED` ويرتفع `AAQ` في الطلب فوراً مع إلغاء أي عروض منافسة تلقائياً (`AUTO_SUPERSEDED`).",
    answerEn:
      "An **Atomic Reservation** guarantees a candidate can never be double-booked across two requests. Once reserved, status becomes `RESERVED`, `AAQ` increments atomically, and competing offers become `AUTO_SUPERSEDED`.",
    keywordsAr: ["الحجز الذري", "منع الازدواج", "حجز مرشح", "تضارب الحجز", "auto_superseded"],
    keywordsEn: ["atomic reservation", "double booking", "reserve candidate", "auto superseded"],
  },
  {
    id: "kb-mat-03",
    category: "matching",
    requiredPermissions: ["requests:view", "candidates:view"],
    requireAllPermissions: true,
    questionAr: "ما قاعدة «فصل الإفادة عن الاعتماد الرسمي» في العروض؟",
    questionEn: "What is the rule separating Client Feedback from Official Approval?",
    answerAr:
      "تسجيل إفادة العميل بالقبول على عرض مرشح (`ACCEPTED_BY_CUSTOMER`) يوثّق رغبة العميل فقط، ولا يُعد توظيفاً نهائياً؛ بل يجب إنشاء الحجز الذري ثم استكمال الإجراءات الخارجية واجتياز بوابة التسليم الرسمي.",
    answerEn:
      "Recording client acceptance feedback on an offer documents interest only—it does not complete hiring. Hiring requires atomic reservation, external procedures, and Official Handover.",
    keywordsAr: ["فصل الافاده", "الاعتماد الرسمي", "افاده العميل", "قبول العرض"],
    keywordsEn: ["separate feedback", "offer acceptance", "official approval"],
  },
  {
    id: "kb-int-01",
    category: "interviews",
    requiredPermissions: ["interviews:view", "interviews:schedule", "requests:view"],
    questionAr: "كيف أجدول مقابلة واتساب وأتفادى تعارض المواعيد؟",
    questionEn: "How do I schedule a WhatsApp interview without time conflicts?",
    answerAr:
      "افتح قسم **المقابلات (`Alt + 7`)** واضغط **جدولة مقابلة**، اختر الطلب والمرشح وتاريخ ووقت المقابلة. يفحص كاشف التعارض التلقائي أي تداخل في مواعيد المرشح أو العميل قبل الحفظ، ويمكنك إرسال رسالة التذكير بنقرة واحدة.",
    answerEn:
      "Open **Interviews (`Alt + 7`)**, click **Schedule Interview**, pick the request, candidate, and slot. Built-in conflict detection checks overlapping slots for both candidate and client before saving.",
    keywordsAr: ["مقابله واتساب", "جدوله مقابله", "تعارض المواعيد", "حجز مقابله"],
    keywordsEn: ["schedule interview", "whatsapp interview", "conflict detector", "interview slot"],
  },
  {
    id: "kb-int-02",
    category: "interviews",
    requiredPermissions: ["interviews:view", "interviews:outcome:record", "requests:view"],
    questionAr: "كيف أسجل نتيجة المقابلة أو أعيد الجدولة عند عدم الحضور (No-Show)؟",
    questionEn: "How do I record interview outcomes or reschedule a No-Show?",
    answerAr:
      "من بطاقة المقابلة اختر **تسجيل النتيجة** (`مقبول`، `مرفوض`، `بانتظار القرار`، `لم يحضر NO_SHOW`، أو `انسحاب`). في حالة `NO_SHOW` يمكنك استخدام زر **إعادة الجدولة السريعة** لتسجيل محاولة جديدة مع حفظ تاريخ المحاولات السابقة.",
    answerEn:
      "On the interview card, click **Record Outcome** (`COMPLETED_ACCEPTED`, `COMPLETED_REJECTED`, `PENDING_DECISION`, `NO_SHOW`, or `CANDIDATE_WITHDREW`). For `NO_SHOW`, use Quick Reschedule to log a follow-up attempt.",
    keywordsAr: ["نتيجه المقابله", "اعاده جدوله", "عدم حضور", "no-show", "محاولات المقابله"],
    keywordsEn: ["interview outcome", "reschedule interview", "no show", "retry interview"],
  },

  // =========================================================================
  // 7. OPERATIONAL ACCOUNTS, ZATCA QR & OFFICIAL REPORTS — 9 Entries
  // =========================================================================
  {
    id: "kb-fin-01",
    category: "finance",
    isFinancialSensitive: true,
    requiredPermissions: ["finance:view", "reports:view"],
    questionAr: "كيف أنشئ عرض سعر وأحوله إلى فاتورة ضريبية؟",
    questionEn: "How do I create a financial quote and convert it into a tax invoice?",
    answerAr:
      "في قسم **الحسابات (`Alt + 9`)** افتح تبويب **عروض الأسعار** وأنشئ عرض السعر مع تحديد البنود والعميل. بعد قبول العميل، اضغط **تحويل إلى فاتورة ضريبية** ليصدر رقم فاتورة رسمي (`INV-...`) مع احتساب ضريبة القيمة المضافة 15% ورمز QR المعتمد تلقائياً.",
    answerEn:
      "In **Finance (`Alt + 9`)**, create a quote under **Quotes**. Once accepted by the client, click **Convert to Tax Invoice** to issue an `INV-...` invoice with automatic 15% VAT and scannable ZATCA QR code.",
    keywordsAr: ["عرض سعر", "تحويل لفاتوره", "اصدار فاتوره", "فاتوره ضريبيه"],
    keywordsEn: ["create quote", "convert quote", "tax invoice", "issue invoice"],
  },
  {
    id: "kb-fin-02",
    category: "finance",
    isFinancialSensitive: true,
    requiredPermissions: ["finance:view", "reports:view"],
    questionAr: "كيف تُحسب ضريبة القيمة المضافة 15% ورمز ZATCA QR في الفواتير؟",
    questionEn: "How are 15% Saudi VAT and ZATCA QR codes generated on invoices?",
    answerAr:
      "يحسب النظام ضريبة القيمة المضافة بنسبة **15%** تلقائياً على البنود الخاضعة للضريبة ويولّد **رمز QR حقيقي وقابل للمسح** بترميز **ZATCA Phase-1 TLV Base64** يتضمن اسم المكتب والرقم الضريبي والتاريخ والإجمالي وقيمة الضريبة، ويظهر عند الطباعة والتصدير PDF.",
    answerEn:
      "WASIT calculates **15% VAT** automatically and embeds a real scannable **ZATCA Phase-1 TLV Base64 QR code** encoding seller name, VAT number, timestamp, total, and VAT amount on printed/PDF invoices.",
    keywordsAr: ["ضريبه 15", "القيمه المضافه", "zatca", "رمز qr", "فاتوره الكترونيه", "زكاه وضريبه"],
    keywordsEn: ["15% vat", "zatca qr", "tlv qr", "saudi vat", "scannable qr"],
  },
  {
    id: "kb-fin-03",
    category: "finance",
    isFinancialSensitive: true,
    requiredPermissions: ["finance:view", "reports:view"],
    questionAr: "كيف أسجل دفعة عميل وأصدر سند قبض رسمي؟",
    questionEn: "How do I record a client payment and issue an official receipt voucher?",
    answerAr:
      "افتح الفاتورة في قسم **الحسابات** واضغط **تسجيل دفعة** (كاملة أو جزئية أو دفعة مقدمة)، حدد وسيلة الدفع (نقدي/تحويل بنكي) وأرفق إيصال التحويل إن وجد. يتحدث الرصيد المتبقي فوراً ويصدر **سند قبض** جاهز للطباعة على ورق المكتب.",
    answerEn:
      "Open the invoice in **Finance**, click **Record Payment** (Full/Partial/Advance), select Cash or Bank Transfer, and attach proof if needed. Remaining balance updates immediately and a printable receipt voucher is issued.",
    keywordsAr: ["تسجيل دفعه", "سند قبض", "تحصيل فاتوره", "دفعه جزئيه", "ايصال تحويل"],
    keywordsEn: ["record payment", "receipt voucher", "collect payment", "partial payment"],
  },
  {
    id: "kb-fin-04",
    category: "finance",
    isFinancialSensitive: true,
    requiredPermissions: ["finance:view", "reports:view"],
    questionAr: "لماذا يمنع النظام حذف القيود المالية وكيف أصحح قيداً خاطئاً؟",
    questionEn: "Why can't posted financial entries be deleted, and how do I correct an error?",
    answerAr:
      "تطبيقاً لقواعد النزاهة المحاسبية (**عدم حذف القيود المالية**)، لا يُسمح بحذف الدفعات أو المصروفات المرحلة أبداً. لتصحيح أي خطأ، يستخدم مالك المكتب أو المدير المخوّل (`finance:reversal:create`) خيار **إصدار قيد عكسي (Compensating Reversal)** مع توثيق السبب ليحفظ التسلسل المحاسبي كاملاً.",
    answerEn:
      "By accounting integrity policy, posted payments and expenses are immutable and can never be deleted. To correct an error, authorized roles (`finance:reversal:create`) issue a documented **Compensating Reversal** preserving full audit history.",
    keywordsAr: ["حذف قيد مالي", "قيد عكسي", "تصحيح دفعه", "استرداد", "عدم حذف القيود", "reversal"],
    keywordsEn: ["delete payment", "compensating reversal", "immutable ledger", "refund entry", "correct invoice"],
  },
  {
    id: "kb-fin-05",
    category: "finance",
    isFinancialSensitive: true,
    requiredPermissions: ["finance:view", "reports:view"],
    questionAr: "كيف أسجل المصروفات التشغيلية وأتابع صافي الفائض؟",
    questionEn: "How do I log operational expenses and view net surplus?",
    answerAr:
      "من تبويب **المصروفات** في قسم الحسابات اضغط **تسجيل مصروف**، حدد التصنيف والمبلغ والمرجع وأرفق الفاتورة. يحتسب النظام تلقائياً **صافي الفائض التشغيلي = إجمالي المحصّل − إجمالي المصروفات الصافية**.",
    answerEn:
      "Under **Finance → Expenses**, click **Record Expense**, enter category, amount, reference, and attachment. WASIT computes **Net Operational Surplus = Total Collected − Net Expenses** automatically.",
    keywordsAr: ["المصروفات", "تسجيل مصروف", "سند صرف", "صافي الفائض", "الارباح والتدفقات"],
    keywordsEn: ["record expense", "disbursement", "net surplus", "operational profit"],
  },
  {
    id: "kb-fin-06",
    category: "finance",
    isFinancialSensitive: true,
    requiredPermissions: ["finance:view", "reports:view"],
    questionAr: "كيف تُتابع خصومات الفحوصات الطبية المحاسبية؟",
    questionEn: "How are accounting medical exam deductions tracked?",
    answerAr:
      "تُصنَّف مصروفات وخصومات الفحوصات الطبية الفاشلة بمرجع `MED-FAIL-...` وتظهر حصراً في تقارير الحسابات والملخص المالي للمستخدمين الذين يملكون صلاحية المالية/التقارير دون إخفاء المبالغ.",
    answerEn:
      "Failed medical exam deductions are recorded under `MED-FAIL-...` expense references and are visible strictly to roles holding financial/reporting access without financial masking.",
    keywordsAr: ["خصومات الفحص الطبي", "تكلفه الفحص", "med-fail", "خصم طبي محاسبي"],
    keywordsEn: ["medical deductions", "medical exam cost", "med-fail"],
  },
  {
    id: "kb-rep-01",
    category: "reports",
    requiredPermissions: ["reports:view", "reports:letterhead:manage"],
    questionAr: "كيف أستخدم محرر التقارير الرسمية على ورق مكتب وسيط التعاون؟",
    questionEn: "How do I compose reports in the Official Letterhead Editor?",
    answerAr:
      "افتح قسم **التقارير (`Alt + 0`)** → **محرر ورق المكتب الرسمي** (للمخوّلين بـ `reports:letterhead:manage`)، اكتب عنوان التقرير ومحتواه، وفعّل الختم والتوقيع والباركود إن رغبت، ثم احفظه أو اطبعه مباشرة بتنسيق A4 رسمي.",
    answerEn:
      "Go to **Reports (`Alt + 0`) → Official Letterhead Editor** (requires `reports:letterhead:manage`), draft the title and body, toggle stamp/QR as needed, and save or print on A4 official letterhead.",
    keywordsAr: ["محرر التقارير", "ورق المكتب الرسمي", "خطاب رسمي", "طباعه a4", "ختم المكتب"],
    keywordsEn: ["letterhead editor", "official report", "a4 print", "office stamp"],
  },
  {
    id: "kb-rep-02",
    category: "reports",
    requiredPermissions: ["reports:view", "reports:print:universal", "reports:export"],
    questionAr: "كيف أطبع أو أصدّر تقارير النظام بصيغة PDF أو Excel؟",
    questionEn: "How do I print or export system reports to PDF or Excel?",
    answerAr:
      "في قسم **التقارير** اختر نوع التقرير والفترة الزمنية، ثم استخدم أزرار **الطباعة الشاملة (PDF)** أو **تصدير Excel/CSV**. تُدمج الترويسة المعتمدة ورمز التحقق QR تلقائياً في المطبوعات الرسمية.",
    answerEn:
      "In **Reports**, select the report type and date range, then click **Universal Print (PDF)** or **Export Excel/CSV**. Official letterhead branding and QR verification are applied automatically.",
    keywordsAr: ["تصدير التقارير", "الطباعه الشامله", "تصدير excel", "تقارير pdf"],
    keywordsEn: ["export reports", "universal print", "pdf report", "excel export"],
  },
  {
    id: "kb-rep-03",
    category: "reports",
    requiredPermissions: ["reports:letterhead:manage"],
    questionAr: "كيف أرسل ملخصاً من المساعد الذكي إلى محرر التقارير الرسمية؟",
    questionEn: "How do I send an assistant summary to the Official Reports Editor?",
    answerAr:
      "عند امتلاكك صلاحية `reports:letterhead:manage` يظهر لك زر **«إرسال إلى محرر التقارير الرسمية»** أسفل بطاقات المسودات والملخصات داخل المساعد؛ بالضغط عليه يُنسخ النص وتنتقل مباشرة إلى محرر التقارير لاستكمال اعتماده وطباعته.",
    answerEn:
      "Users with `reports:letterhead:manage` see a **Send to Official Reports Editor** button on summary/draft cards inside the assistant to transfer content straight into the Reports Editor.",
    keywordsAr: ["ارسال الى محرر التقارير", "نقل الرد للتقرير", "تحويل لمحرر التقارير"],
    keywordsEn: ["send to reports editor", "transfer to letterhead"],
  },

  // =========================================================================
  // 8. OFFICE GOVERNANCE, RECYCLE BIN & AUDIT (office/audit/recycle) — 4 Entries
  // =========================================================================
  {
    id: "kb-gov-01",
    category: "governance",
    requiredPermissions: ["recycle:view", "recycle:restore"],
    questionAr: "كيف يعمل الحذف الآمن وسلة المهملات والاستعادة الذكية؟",
    questionEn: "How do Soft Delete, Recycle Bin, and Smart Cascade Restore work?",
    answerAr:
      "يعتمد النظام حذفاً من مرحلتين: عند حذف سجل مسموح ينتقل أولاً إلى **سلة المهملات (`Alt + R`)** مع توثيق السبب. وعند استعادته، يعيد النظام احتساب إجماليات العميل ومؤشرات لوحة التحكم ومعادلات الكميات تلقائياً. أما الحذف النهائي فيقتصر حصراً على مالك المكتب والمدير المخوّل.",
    answerEn:
      "WASIT uses two-stage Soft Delete: deleted records move to **Recycle Bin (`Alt + R`)** with reason logged. Restoring automatically recalculates Client 360°, KPIs, and quantities. Permanent purge is restricted strictly to Owner and authorized Manager.",
    keywordsAr: ["سله المهملات", "الحذف الامن", "استعاده سجل", "الاستعاده الذكيه", "الحذف النهائي"],
    keywordsEn: ["recycle bin", "soft delete", "cascade restore", "permanent purge"],
  },
  {
    id: "kb-gov-02",
    category: "governance",
    requiredPermissions: ["audit:view"],
    questionAr: "ما الذي يوثقه سجل التدقيق غير القابل للتعديل (Immutable Audit Log)؟",
    questionEn: "What is recorded in the Immutable Audit Log?",
    answerAr:
      "يسجل **سجل التدقيق** تلقائياً كل عملية حساسة (الدخول، تعديلات الكميات، التحديثات المالية والقيود العكسية، الاستعادة، وتغييرات الإعدادات والصلاحيات) برقم تسلسلي متسلسل وعنوان IP والوقت والفاعل ولا يمكن تعديله أو مسحه.",
    answerEn:
      "The **Immutable Audit Log** records every sensitive event (logins, quantity adjustments, ledger reversals, restores, settings & RBAC changes) with sequence numbers, IP, actor, and timestamp—and cannot be altered.",
    keywordsAr: ["سجل التدقيق", "التدقيق الامني", "تتبع العمليات", "audit log"],
    keywordsEn: ["audit log", "immutable log", "track changes", "security trail"],
  },
  {
    id: "kb-gov-03",
    category: "governance",
    requiredPermissions: ["office:view", "office:manage", "employees:view", "roles:view"],
    questionAr: "كيف أضبط صلاحيات الموظفين ونطاق الدولة وإخفاء المبالغ أو الأرقام؟",
    questionEn: "How do I configure staff permissions, country scope, and field masking?",
    answerAr:
      "من قسم **إدارة المكتب (`Alt + 2`)** اختر الموظف ثم اضبط دوره الوظيفي، وفعّل عند الحاجة **تقييد نطاق الدولة** (لتحديد دولة المندوب) و**أقنعة الحقول** (`إخفاء المبالغ المالية` / `إخفاء أرقام هواتف العملاء`). تنعكس هذه القيود فوراً على جميع الشاشات وعلى المساعد الذكي.",
    answerEn:
      "In **Office Management (`Alt + 2`)**, edit any staff member to assign roles, enable **Country-Scoped Access**, and toggle **Field Masking** (`hideFinancialAmounts` / `hideClientPhones`). Changes take effect immediately across all screens and the Smart Assistant.",
    keywordsAr: ["صلاحيات الموظفين", "نطاق الدوله للمندوب", "اخفاء المبالغ", "اداره المكتب", "تخصيص الادوار"],
    keywordsEn: ["staff permissions", "delegate country", "field masking", "office management", "assign role"],
  },
  {
    id: "kb-gov-04",
    category: "governance",
    requiredPermissions: ["office:manage", "assistant:settings:manage"],
    questionAr: "كيف أتحكم بإعدادات مساعد وسيط الذكي والحد اليومي للموظفين؟",
    questionEn: "How do Managers configure WASIT Smart Assistant settings and daily limits?",
    answerAr:
      "يظهر زر **⚙️ إعدادات المساعد** في أعلى نافذة المساعد حصراً لمالك المكتب والمدير والمشرف المخوّل (`assistant:settings:manage`). منه يمكنك اختيار وضع التشغيل (هجين/سحابي/محلي فقط)، تحديد النموذج النشط ومفتاح الـ API المشفر، اختبار الاتصال، ضبط الحد اليومي للرسائل، وإضافة أسئلة شائعة مخصصة للمكتب.",
    answerEn:
      "Click the **⚙️ Assistant Settings** button in the assistant header (visible strictly to Owner, Manager, and authorized Supervisors) to set operation mode, active model, encrypted API key, test connectivity, daily message caps, and custom office Q&A entries.",
    keywordsAr: ["اعدادات المساعد", "الحد اليومي", "تغيير النموذج", "مفتاح api", "اسئله مخصصه"],
    keywordsEn: ["assistant settings", "daily limit", "model selector", "custom qa", "api key settings"],
  },
];

export interface KbMatchResult {
  entry: WasitKbEntry;
  score: number;
  permitted: boolean;
}

/**
 * Matches a user query against Built-In + Custom Office KB entries using Arabic/English normalization.
 * Returns the best permitted match, or indicates if the top match was restricted by RBAC.
 */
export function searchPermissionScopedKb(
  rawQuery: string,
  env: UserAssistantEnvelope,
  customEntries: AiCustomKbEntry[] = []
): {
  bestPermitted: KbMatchResult | null;
  blockedByPermission: boolean;
  blockedEntry?: WasitKbEntry;
} {
  const normQuery = normalizeAssistantText(rawQuery);
  const queryTokens = tokenizeNormalized(rawQuery);
  if (!normQuery || queryTokens.length === 0) {
    return { bestPermitted: null, blockedByPermission: false };
  }

  const allEntries: WasitKbEntry[] = [
    ...customEntries.map((c) => ({
      id: c.id,
      category: c.category,
      questionAr: c.questionAr,
      questionEn: c.questionEn,
      answerAr: c.answerAr,
      answerEn: c.answerEn,
      keywordsAr: c.keywordsAr || [],
      keywordsEn: c.keywordsEn || [],
      requiredPermissions: c.requiredPermissions || [],
      publicGeneral: Boolean(c.publicGeneral),
      isFinancialSensitive: c.category === "finance",
    })),
    ...WASIT_ASSISTANT_KB,
  ];

  let bestAny: KbMatchResult | null = null;
  let bestPermitted: KbMatchResult | null = null;

  for (const entry of allEntries) {
    let score = 0;
    const normQAr = normalizeAssistantText(entry.questionAr);
    const normQEn = normalizeAssistantText(entry.questionEn);

    // Direct phrase match on question
    if (normQAr && (normQuery.includes(normQAr) || normQAr.includes(normQuery))) {
      score += 12;
    }
    if (normQEn && (normQuery.includes(normQEn) || normQEn.includes(normQuery))) {
      score += 12;
    }

    // Keyword phrase matches (strong signal)
    for (const kw of [...entry.keywordsAr, ...entry.keywordsEn]) {
      const nkw = normalizeAssistantText(kw);
      if (!nkw) continue;
      if (normQuery.includes(nkw)) {
        score += nkw.includes(" ") ? 7 : 4;
      } else {
        const kwTokens = tokenizeNormalized(nkw);
        let overlap = 0;
        for (const kt of kwTokens) {
          if (queryTokens.includes(kt)) overlap += 1;
        }
        if (overlap > 0 && overlap === kwTokens.length) {
          score += 4;
        } else if (overlap > 0) {
          score += overlap * 1.5;
        }
      }
    }

    // Token overlap against question text
    const qTokens = new Set([
      ...tokenizeNormalized(entry.questionAr),
      ...tokenizeNormalized(entry.questionEn),
    ]);
    for (const qt of queryTokens) {
      if (qTokens.has(qt)) score += 1.5;
    }

    if (score < 3.5) continue;

    const permitted = isKbEntryPermitted(entry, env);
    const candidate: KbMatchResult = { entry, score, permitted };

    if (!bestAny || candidate.score > bestAny.score) {
      bestAny = candidate;
    }
    if (permitted && (!bestPermitted || candidate.score > bestPermitted.score)) {
      bestPermitted = candidate;
    }
  }

  // If the strongest matching entry is strictly forbidden for this user and no stronger permitted match exists
  if (bestAny && !bestAny.permitted && (!bestPermitted || bestAny.score >= bestPermitted.score + 1.5)) {
    return {
      bestPermitted: null,
      blockedByPermission: true,
      blockedEntry: bestAny.entry,
    };
  }

  return {
    bestPermitted,
    blockedByPermission: false,
  };
}

/**
 * Generates a dynamic, concise scope description pill for the logged-in user.
 */
export function buildUserScopeLabel(
  env: UserAssistantEnvelope,
  lang: "ar" | "en"
): string {
  if (env.isOfficeOwner) {
    return lang === "ar" ? "صلاحيات الإدارة الكاملة" : "Full Management Scope";
  }

  const canCand = envelopeHasAnyPerm(env, ["candidates:view", "candidates:manage"]);
  const canProc = envelopeHasAnyPerm(env, ["external:procedures:view", "external:procedures:manage", "external:view"]);
  const canReq = envelopeHasAnyPerm(env, ["requests:view", "requests:manage"]);
  const canCli = envelopeHasAnyPerm(env, ["customers:view", "customers:manage"]);
  const canFin = !env.maskFinancials && envelopeHasAnyPerm(env, ["finance:view", "reports:view"]);

  if (env.assignedCountry) {
    const scopePartsAr: string[] = [];
    const scopePartsEn: string[] = [];
    if (canCand) {
      scopePartsAr.push("مرشحو");
      scopePartsEn.push("Candidates");
    }
    if (canProc) {
      scopePartsAr.push("إجراءات");
      scopePartsEn.push("Procedures");
    }
    if (canReq) {
      scopePartsAr.push("طلبات");
      scopePartsEn.push("Requests");
    }
    if (scopePartsAr.length > 0) {
      return lang === "ar"
        ? `نطاق العمل: ${scopePartsAr.join(" و")} ${env.assignedCountry} فقط`
        : `Scope: ${env.assignedCountry} ${scopePartsEn.join(" & ")} Only`;
    }
    return lang === "ar"
      ? `نطاق العمل: منطقة ${env.assignedCountry} فقط`
      : `Scope: ${env.assignedCountry} Region Only`;
  }

  const partsAr: string[] = [];
  const partsEn: string[] = [];
  if (canCand) {
    partsAr.push("المرشحون");
    partsEn.push("Candidates");
  }
  if (canProc) {
    partsAr.push("الإجراءات الخارجية");
    partsEn.push("Procedures");
  }
  if (canReq) {
    partsAr.push("الطلبات");
    partsEn.push("Requests");
  }
  if (canCli) {
    partsAr.push("العملاء");
    partsEn.push("Clients");
  }
  if (canFin) {
    partsAr.push("المالية");
    partsEn.push("Finance");
  }

  if (partsAr.length >= 4) {
    return lang === "ar" ? "نطاق تشغيلي وإشرافي موسّع" : "Extended Operational Scope";
  }
  if (partsAr.length > 0) {
    return lang === "ar"
      ? `نطاق الصلاحيات: ${partsAr.slice(0, 3).join(" · ")}`
      : `Permitted Scope: ${partsEn.slice(0, 3).join(" · ")}`;
  }
  return lang === "ar" ? "نطاق التصفح الأساسي والتذكيرات" : "General Navigation & Reminders";
}

/**
 * Pure client-side emergency offline responder (zero network needed)
 * strictly enforcing the user's permission envelope & regional scope.
 */
export function buildClientOfflineFallbackAnswer(
  rawMessage: string,
  env: UserAssistantEnvelope,
  lang: "ar" | "en",
  customEntries: AiCustomKbEntry[] = []
): {
  content: string;
  responseMode: "local_only" | "local_fallback" | "policy_refusal";
  kbMatchId?: string;
} {
  // Step A: Dynamic Permission & Scope Firewall
  const firewall = evaluateIntentFirewall(rawMessage, env, lang);
  if (!firewall.allowed) {
    return {
      content: firewall.refusalMessage || (lang === "ar" ? STRICT_REFUSAL_AR : STRICT_REFUSAL_EN),
      responseMode: "policy_refusal",
    };
  }

  // Greeting detection
  const norm = normalizeAssistantText(rawMessage);
  if (/^(مرحبا|اهلا|السلام عليكم|صباح الخير|مساء الخير|هلا|hi|hello|hey)$/.test(norm)) {
    const scope = buildUserScopeLabel(env, lang);
    return {
      content:
        lang === "ar"
          ? `أهلاً بك في مساعد وسيط الذكي (${scope}). أعمل حالياً بوضع المعرفة المحلي المتكامل ويمكنني إرشادك في جميع المهام المصرّح بها لحسابك.`
          : `Welcome to WASIT Smart Assistant (${scope}). I am currently running in Built-in Offline Knowledge Mode and can guide you within your authorized tasks.`,
      responseMode: "local_fallback",
    };
  }

  // Step B: Permission-filtered Knowledge Base search
  const kbResult = searchPermissionScopedKb(rawMessage, env, customEntries);
  if (kbResult.blockedByPermission) {
    return {
      content: lang === "ar" ? STRICT_REFUSAL_AR : STRICT_REFUSAL_EN,
      responseMode: "policy_refusal",
    };
  }

  if (kbResult.bestPermitted) {
    const entry = kbResult.bestPermitted.entry;
    return {
      content: lang === "ar" ? entry.answerAr : entry.answerEn,
      responseMode: "local_fallback",
      kbMatchId: entry.id,
    };
  }

  // Helpful scoped guidance within permitted tasks
  const scopeLabel = buildUserScopeLabel(env, lang);
  const permittedExamples = WASIT_ASSISTANT_KB.filter((e) => isKbEntryPermitted(e, env))
    .slice(0, 4)
    .map((e) => (lang === "ar" ? `- ${e.questionAr}` : `- ${e.questionEn}`))
    .join("\n");

  return {
    content:
      lang === "ar"
        ? `أعمل حالياً في **وضع المعرفة المحلي المتكامل** ضمن صلاحياتك (**${scopeLabel}**). يمكنك سؤالي عن:\n${permittedExamples}`
        : `I am currently answering in **Built-in Offline Knowledge Mode** within your scope (**${scopeLabel}**). You can ask me about:\n${permittedExamples}`,
    responseMode: "local_fallback",
  };
}
