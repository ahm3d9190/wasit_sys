import type { SectionKey } from "../../i18n.tsx";
import type { NavigationFilter } from "../../lib/navFocus.ts";

export interface GuideItemDefinition {
  id: string;
  section: SectionKey | "global";
  titleAr: string;
  titleEn: string;
  whatAr: string;
  whatEn: string;
  whyAr: string;
  whyEn: string;
  resultAr: string;
  resultEn: string;
}

export interface GuidedJourneyStep {
  guideId: string;
  section: SectionKey;
  navFilter?: NavigationFilter;
  noteAr?: string;
  noteEn?: string;
}

export interface GuidedJourney {
  id: string;
  titleAr: string;
  titleEn: string;
  summaryAr: string;
  summaryEn: string;
  roleHintAr: string;
  roleHintEn: string;
  estimatedMinutes: number;
  requiredSections: SectionKey[];
  steps: GuidedJourneyStep[];
}

/**
 * Local bilingual encyclopedia of WASIT UI controls & sections.
 * Zero external API / token cost — every entry maps 1:1 to a `data-guide-id` DOM landmark.
 */
export const GUIDE_ITEMS: Record<string, GuideItemDefinition> = {
  // =========================================================================
  // GLOBAL SHELL (Top Bar & Sidebar)
  // =========================================================================
  "shell-sidebar-nav": {
    id: "shell-sidebar-nav",
    section: "global",
    titleAr: "القائمة الرئيسية للتنقل",
    titleEn: "Primary Navigation Sidebar",
    whatAr: "شريط التنقل الجانبي الذي يضم جميع أقسام النظام المصرح بها لصلاحيات حسابك فقط، مع إمكانية طيّه إلى أيقونات.",
    whatEn: "Main sidebar displaying all system modules permitted for your role, with icon-rail collapse support.",
    whyAr: "استخدمه للانتقال السريع بين الأقسام التشغيلية أو استخدام اختصارات لوحة المفاتيح الظاهرة بجانب كل قسم.",
    whyEn: "Use it to switch rapidly between operational modules or check keyboard shortcuts shown beside each item.",
    resultAr: "فتح الشاشة المختارة مع حفظ مسار التنقل الحالي وتحديث عدادات الإشعارات تلقائياً.",
    resultEn: "Opens the selected workspace while preserving breadcrumbs and updating live indicators.",
  },
  "shell-global-search": {
    id: "shell-global-search",
    section: "global",
    titleAr: "البحث الذكي الشامل (Ctrl+K)",
    titleEn: "Global Smart Search (Ctrl+K)",
    whatAr: "محرك بحث موحد يبحث لحظياً في العملاء والمرشحين والطلبات والعروض والمقابلات والإجراءات والفواتير.",
    whatEn: "Unified command search scanning clients, candidates, requests, offers, interviews, procedures, and invoices.",
    whyAr: "استخدمه عندما تملك اسم عميل أو كود مثل REQ-2026-090 أو رقم جوال وتريد الوصول الفوري للسجل دون فتح كل شاشة.",
    whyEn: "Use it whenever you have a name, phone, or code like REQ-2026-090 and want instant direct jump access.",
    resultAr: "ينقلك مباشرة إلى الشاشة المعنية مع تمييز السجل المطلوب وإبراز تفاصيله.",
    resultEn: "Navigates directly to the target module and highlights the matched record.",
  },
  "shell-ai-assistant": {
    id: "shell-ai-assistant",
    section: "global",
    titleAr: "مساعد وسيط الذكي (Alt+A)",
    titleEn: "WASIT Smart Assistant (Alt+A)",
    whatAr: "مساعد تشغيلي ذكي يقرأ سياق الشاشة الحالية وصلاحياتك، ويجيب عن الأسئلة ويقترح إجراءات معتمدة.",
    whatEn: "Context-aware operational AI assistant grounded in your active screen, role permissions, and office SOPs.",
    whyAr: "استخدمه لصياغة رسائل واتساب، الاستعلام عن حالة الطلبات، تلخيص الحسابات، أو طلب شرح معمّق لأي إجراء.",
    whyEn: "Use it to draft WhatsApp messages, query request bottlenecks, summarize finance, or ask policy questions.",
    resultAr: "يفتح نافذة المحادثة الجانبية مع أدوات تنفيذ ذكية تحترم قواعد الاعتماد والموافقات.",
    resultEn: "Opens the assistant drawer equipped with policy-compliant lookup and action proposal tools.",
  },
  "shell-sync-status": {
    id: "shell-sync-status",
    section: "global",
    titleAr: "حالة الاتصال ومركز المزامنة",
    titleEn: "Connection & Sync Center",
    whatAr: "مؤشر حي لحالة الاتصال بالخادم وقائمة العمليات المعلقة في حال العمل دون إنترنت.",
    whatEn: "Live server connectivity monitor and offline-queued operations drawer.",
    whyAr: "راقبه إذا ظهر تنبيه انقطاع اتصال أو عملية معلقة لمراجعة المزامنة وإعادة الإرسال بأمان.",
    whyEn: "Check it whenever connectivity drops or pending sync items appear to review or retry queued actions.",
    resultAr: "عرض طابور المزامنة وإتاحة إعادة المحاولة دون فقدان البيانات المدخلة.",
    resultEn: "Opens the sync queue drawer to inspect or retry pending changes safely.",
  },
  "shell-notifications": {
    id: "shell-notifications",
    section: "global",
    titleAr: "جرس التنبيهات الفورية",
    titleEn: "Live Notification Center",
    whatAr: "يعرض أحدث تنبيهات النظام: مواعيد المقابلات القريبة، انتهاء صلاحية العروض، وتأخيرات الإجراءات SLA.",
    whatEn: "Displays urgent system alerts: upcoming interviews, expiring offers, and external procedure SLA delays.",
    whyAr: "راجعه في بداية دوامك وعند ظهور الشارة الحمراء للتأكد من عدم فوات أي متابعة عاجلة.",
    whyEn: "Check it at the start of your shift or whenever unread badges appear so urgent follow-ups are never missed.",
    resultAr: "يمكنك النقر على أي تنبيه للانتقال مباشرة إلى السجل المرتبط به أو تعليم الكل كمقروء.",
    resultEn: "Click any alert to jump straight to the linked record or mark alerts as read.",
  },
  "shell-lang-toggle": {
    id: "shell-lang-toggle",
    section: "global",
    titleAr: "تبديل لغة الواجهة (عربي / EN)",
    titleEn: "UI Language Switcher (AR / EN)",
    whatAr: "يحوّل لغة النظام بالكامل واتجاه العرض (RTL / LTR) بين العربية والإنجليزية فوراً.",
    whatEn: "Instantly switches the entire workspace language and layout direction between Arabic (RTL) and English (LTR).",
    whyAr: "استخدمه حسب تفضيل الموظف أو عند مراجعة البيانات مع مستخدمين ناطقين بالإنجليزية.",
    whyEn: "Use it according to staff preference or when reviewing screens in English.",
    resultAr: "تحديث النصوص والاتجاه فوراً مع حفظ الاختيار في حسابك.",
    resultEn: "Updates labels and direction immediately while saving your preference.",
  },
  "shell-smart-guide": {
    id: "shell-smart-guide",
    section: "global",
    titleAr: "قائمة الدليل الذكي التفاعلي",
    titleEn: "Interactive Smart Guide Menu",
    whatAr: "بوابة التدريب التفاعلي التي توفر جولة فورية لكل شاشة، ووضع الشرح الفوري للأزرار، ومسارات العمل المتكاملة.",
    whatEn: "Interactive onboarding hub providing step-by-step screen tours, safe Inspect Mode, and multi-screen workflows.",
    whyAr: "استخدمه عند تعلم شاشة جديدة أو لتدريب الموظفين الجدد دون التأثير على البيانات الحية.",
    whyEn: "Use it when exploring a screen or training new staff without risking changes to live data.",
    resultAr: "بدء جولة موجهة خطوة بخطوة أو تفعيل وضع فحص الأزرار بأمان تام.",
    resultEn: "Launches a guided spotlight tour or safe click-to-inspect mode.",
  },

  // =========================================================================
  // 1. DASHBOARD
  // =========================================================================
  "dash-time-filter": {
    id: "dash-time-filter",
    section: "dashboard",
    titleAr: "الفلتر الزمني الموحد",
    titleEn: "Unified Period Filter",
    whatAr: "يضبط النطاق الزمني لبطاقات المؤشرات والتقارير السريعة في لوحة التحكم (اليوم، الأسبوع، الشهر، الكل).",
    whatEn: "Filters operational KPIs and dashboard charts across Today, This Week, This Month, or All Time.",
    whyAr: "استخدمه لمقارنة أداء اليوم أو الأسبوع الحالي بإجمالي الأداء التشغيلي للمكتب.",
    whyEn: "Use it to monitor daily/weekly throughput versus overall office totals.",
    resultAr: "إعادة احتساب الأرقام والمخططات فوراً حسب الفترة المختارة.",
    resultEn: "Recomputes dashboard figures and trend views immediately for the chosen timeframe.",
  },
  "dash-customize": {
    id: "dash-customize",
    section: "dashboard",
    titleAr: "تخصيص عرض الأقسام",
    titleEn: "Customize Dashboard Sections",
    whatAr: "يتيح إظهار أو إخفاء أقسام لوحة التحكم وحفظ التخطيط المفضل على جهازك.",
    whatEn: "Lets you toggle individual dashboard panels on or off and saves your layout locally.",
    whyAr: "استخدمه للتركيز فقط على المؤشرات التي تهم دورك الوظيفي وتقليل التشتيت.",
    whyEn: "Use it to keep only the metrics relevant to your daily role visible.",
    resultAr: "تطبيق الترتيب المختار فوراً مع خيار استعادة العرض الافتراضي في أي وقت.",
    resultEn: "Applies visibility toggles immediately with a one-click reset option.",
  },
  "dash-refresh": {
    id: "dash-refresh",
    section: "dashboard",
    titleAr: "تحديث المؤشرات الحية",
    titleEn: "Refresh Live Metrics",
    whatAr: "يعيد تحميل بيانات لوحة التحكم ومؤشرات الكميات والتنبيهات مباشرة من قاعدة البيانات.",
    whatEn: "Pulls fresh operational counts, quantity engine balances, and alerts from the server.",
    whyAr: "اضغطه بعد تنفيذ عمليات كبيرة أو عند العودة للوحة التحكم لمتابعة آخر المستجدات.",
    whyEn: "Click after batch updates or returning to Home to view the latest live totals.",
    resultAr: "تحديث عداد آخر تحديث وجميع الأرقام التنفيذية دون إعادة تحميل الصفحة.",
    resultEn: "Updates all executive cards and timestamps seamlessly.",
  },
  "dash-quick-actions": {
    id: "dash-quick-actions",
    section: "dashboard",
    titleAr: "شريط الإجراءات السريعة",
    titleEn: "Quick Actions Dock",
    whatAr: "اختصارات مباشرة لبدء أهم العمليات اليومية: رفع سيرة ذاتية، إنشاء طلب، إضافة عميل، جدولة مقابلة، مطابقة، أو فاتورة.",
    whatEn: "Direct shortcuts for daily high-frequency workflows: Upload CV, New Request, Add Client, Interviews, Matching, or Invoice.",
    whyAr: "استخدمه عند بدء مهمة جديدة فوراً من الشاشة الرئيسية لتوفير خطوات التنقل.",
    whyEn: "Use it to launch common creation tasks in one click right from Home.",
    resultAr: "ينقلك إلى القسم المختص ويفتح نافذة الإنشاء المحددة تلقائياً.",
    resultEn: "Navigates directly to the target screen and opens the corresponding action dialog.",
  },
  "dash-kpi-grid": {
    id: "dash-kpi-grid",
    section: "dashboard",
    titleAr: "بطاقات المؤشرات التنفيذية التفاعلية",
    titleEn: "Interactive Executive KPI Cards",
    whatAr: "ملخص فوري للطلبات النشطة، المرشحين المتاحين، الإجراءات الجارية، والموقف المالي التشغيلي.",
    whatEn: "Real-time overview of Active Requests, Available Candidates, Active Procedures, and Operational Cash Position.",
    whyAr: "انقر على أي بطاقة للانتقال مباشرة إلى السجلات المفلترة الخاصة بذلك المؤشر.",
    whyEn: "Click any card to drill straight into the pre-filtered list behind that metric.",
    resultAr: "فتح الشاشة المرتبطة مع تطبيق الفلتر المطابق تلقائياً.",
    resultEn: "Opens the corresponding module with the matching filter automatically applied.",
  },

  // =========================================================================
  // 2. CANDIDATES
  // =========================================================================
  "cand-upload-cv": {
    id: "cand-upload-cv",
    section: "candidates",
    titleAr: "رفع سيرة ذاتية / مجلد كامل (Markdown)",
    titleEn: "Upload CV / Folder (Markdown)",
    whatAr: "أداة ذكية لاستقبال ملفات السير الذاتية الفردية أو المتعددة أو المجلدات الكاملة، مع «البيانات التفصيلية الشاملة» وتبويبة «الأعمال السابقة» (صور وفيديو) وحقل «نوع الخدمة» لوظائف التجميل والصالونات، دون حقل الفحص الطبي أثناء الرفع.",
    whatEn: "Smart intake uploader for single/batch CVs or full folders with Comprehensive Details, Previous Work Portfolio (photos & videos), and Service Delivery Type for beauty/salon roles — with no medical status field at intake.",
    whyAr: "استخدمه لتفريغ سير ذاتية جديدة بسرعة وحفظ صور/فيديوهات الأعمال السابقة تلقائياً في «مستندات الخزنة المحمية» (حيث يتوفر أيضاً رفع ملف الفحص الطبي لاحقاً).",
    whyEn: "Use it to parse new CVs fast and save portfolio media directly to Protected Vault (where Medical Check PDFs can also be uploaded later).",
    resultAr: "إدراج المرشحين بتاريخ الإضافة الدقيق في قائمة المراجعة مع فحص التكرار وحفظ المرفقات الأصلية والأعمال السابقة.",
    resultEn: "Creates timestamped candidate records with duplicate checking, original CV, and portfolio media saved safely.",
  },
  "cand-add-manual": {
    id: "cand-add-manual",
    section: "candidates",
    titleAr: "إضافة مرشح يدوياً",
    titleEn: "Add Candidate Manually",
    whatAr: "نموذج إدخال كامل يضم قسم «البيانات التفصيلية الشاملة» (بيانات شخصية وتواصل وطوارئ)، وتبويبة «الأعمال السابقة» (صور وفيديو)، و«نوع الخدمة» (Home Service / صالون / متعدد) لمهن التجميل فقط، مع إخفاء حالة الفحص الطبي من الإدخال.",
    whatEn: "Manual entry form with Comprehensive Details (contact/personal/emergency), Previous Work Portfolio media, and Service Delivery Type (Home Service / Salon / Multi) shown strictly for beauty/salon professions — no medical status at intake.",
    whyAr: "استخدمه عند تسجيل أو تعديل مرشح مباشرة من سجلات الوكالات المعتمدة، مع إمكانية مشاركة سيرة ذاتية تحمي خصوصية المرشحة دون إظهار الرموز الداخلية للعميل.",
    whyEn: "Use it to register/edit candidates manually; client-safe CVs automatically hide internal codes and showcase strengths and previous work.",
    resultAr: "حفظ ملف مرشح جديد بتاريخ إضافته جاهزاً للمراجعة والاعتماد والمطابقة.",
    resultEn: "Saves a timestamped candidate profile ready for screening, approval, and matching.",
  },
  "cand-qr-upload": {
    id: "cand-qr-upload",
    section: "candidates",
    titleAr: "توليد رمز QR لرفع السير الذاتية",
    titleEn: "Generate Upload QR Link",
    whatAr: "ينشئ رابطاً ورمز QR للتسجيل الذاتي من الجوال يضم جميع حقول «البيانات التفصيلية الشاملة»، و«الأعمال السابقة» (حتى 14 صورة أو فيديو)، و«نوع الخدمة» لمهن التجميل — دون حقل الفحص الطبي.",
    whatEn: "Generates a mobile-friendly QR self-registration link featuring all Comprehensive Details fields, Previous Work Portfolio (up to 14 photos/videos), and beauty/salon Service Delivery Type — without medical status.",
    whyAr: "استخدمه لتمكين المرشحين أو المندوبين من رفع بياناتهم وأعمالهم السابقة بسهولة من الجوال على جميع الأجهزة دون حساب في النظام.",
    whyEn: "Use it to let candidates or delegates submit rich profiles and work portfolios safely from any device without staff accounts.",
    resultAr: "إدراج الملفات والوسائط مباشرة في سجل المرشحين ومستندات الخزنة المحمية للمراجعة والاعتماد.",
    resultEn: "Routes submitted profiles and portfolio files directly into your review queue and Protected Vault.",
  },
  "cand-excel-actions": {
    id: "cand-excel-actions",
    section: "candidates",
    titleAr: "تصدير واستيراد Excel للمرشحين",
    titleEn: "Candidate Excel Import / Export",
    whatAr: "يتيح تنزيل قائمة المرشحين المفلترة كملف Excel منسق أو استيراد قوائم جماعية.",
    whatEn: "Exports the currently filtered candidate pool to styled Excel (.xlsx) or imports bulk rows.",
    whyAr: "استخدم التصدير لإعداد قوائم مراجعة، والاستيراد عند ترحيل قوائم كبيرة دفعة واحدة.",
    whyEn: "Export filtered pools for review or import structured spreadsheets in bulk.",
    resultAr: "توليد ملف xlsx فوري أو استيراد السجلات مع تقرير مطابقة الأعمدة.",
    resultEn: "Downloads an .xlsx spreadsheet or parses and validates imported candidate rows.",
  },
  "cand-status-tabs": {
    id: "cand-status-tabs",
    section: "candidates",
    titleAr: "تبويبات حالة المرشحين",
    titleEn: "Candidate Pipeline Status Tabs",
    whatAr: "تصنيف مباشر للمرشحين حسب حالتهم التشغيلية: الكل، متاح للمطابقة، محجوز، قيد الإجراء، تم توظيفه، أو مخفي.",
    whatEn: "Real-time pipeline filter grouping candidates by availability: All, Available, Reserved, In Progress, Hired, Hidden.",
    whyAr: "تذكّر أن المرشح يظهر في المطابقة فقط إذا كان معتمداً وحالته «متاح للمطابقة».",
    whyEn: "Remember: only approved candidates in the Available state can enter the Matching Engine.",
    resultAr: "تصفية القائمة فوراً وعرض العدد الدقيق لكل مرحلة.",
    resultEn: "Filters the visible pool immediately and displays accurate live counts per stage.",
  },
  "cand-filter-bar": {
    id: "cand-filter-bar",
    section: "candidates",
    titleAr: "شريط البحث والفلترة المتعددة",
    titleEn: "Multi-Criteria Filter Bar",
    whatAr: "تصفية فورية بالاسم، الكود، نص السيرة، المهنة، الجنسية، الديانة، الخبرة الخليجية، وفيديو التعريف.",
    whatEn: "Instant search across names, codes, and Markdown CVs plus filters for profession, nationality, religion, and GCC experience.",
    whyAr: "استخدمه لتطابق شروط العميل بدقة قبل فتح نافذة المطابقة أو إرسال عرض.",
    whyEn: "Use it to narrow candidates down to exact client preferences before nominating.",
    resultAr: "تحديث بطاقات المرشحين لحظياً وفق المعايير المختارة.",
    resultEn: "Refines candidate cards instantly to match all selected criteria.",
  },

  // =========================================================================
  // 3. CUSTOMERS
  // =========================================================================
  "cust-add-client": {
    id: "cust-add-client",
    section: "customers",
    titleAr: "إضافة عميل جديد",
    titleEn: "Add New Customer",
    whatAr: "إنشاء ملف عميل جديد (فرد أو شركة) مع التحقق الصارم من فصل رقم الهوية/الإقامة عن السجل التجاري.",
    whatEn: "Creates an individual or corporate client record with strict validation separating National ID/Iqama from CR.",
    whyAr: "ابدأ بهذه الخطوة دائماً لأي عميل جديد قبل إنشاء طلب استقدام أو عرض سعر له.",
    whyEn: "Always complete this step for first-time clients before creating a request or quote.",
    resultAr: "إنشاء ملف CUS-... مع بطاقة 360 تضم طلباته ومحادثاته وفواتيره.",
    resultEn: "Saves a new CUS-... profile with full 360-degree request, WhatsApp, and finance tabs.",
  },
  "cust-excel-import": {
    id: "cust-excel-import",
    section: "customers",
    titleAr: "استيراد وتصدير العملاء Excel",
    titleEn: "Customer Excel Import / Export",
    whatAr: "تصدير قاعدة بيانات العملاء المفلترة أو استيراد عملاء من جدول Excel.",
    whatEn: "Export filtered client lists to .xlsx or bulk-import client records from Excel.",
    whyAr: "استخدمه لأرشفة بيانات العملاء أو تحميل قوائم شركات جديدة.",
    whyEn: "Use it for clean backups or onboarding multiple client accounts at once.",
    resultAr: "تنزيل فوري أو إدراج آمن مع منع تكرار أرقام الهوية والجوال.",
    resultEn: "Generates an Excel export or safely imports non-duplicate client records.",
  },
  "cust-search-bar": {
    id: "cust-search-bar",
    section: "customers",
    titleAr: "البحث الذكي وفلاتر العملاء",
    titleEn: "Customer Multi-Field Search & Filters",
    whatAr: "بحث شامل برمز العميل CUS-... أو الاسم أو الجوال أو المدينة أو المهنة المطلوبة.",
    whatEn: "Instant filtering by client code CUS-..., name, phone, city, or requested profession.",
    whyAr: "استخدمه للوصول السريع لملف العميل عند اتصاله أو استفساره عن حالة طلبه.",
    whyEn: "Use it during client calls to pull up full 360 profile history in seconds.",
    resultAr: "حصر القائمة في العملاء المطابقين مع عدّاد النتائج.",
    resultEn: "Narrows the client directory instantaneously with live match counts.",
  },
  "cust-quick-pills": {
    id: "cust-quick-pills",
    section: "customers",
    titleAr: "تبويبات الفرز السريع للعملاء",
    titleEn: "Client Quick Filter Tabs",
    whatAr: "تصفية سريعة حسب التصنيف: الكل، لديهم طلبات نشطة، أفراد، شركات، أو موافقة واتساب.",
    whatEn: "One-click segmentation across All, Active Requests, Individuals, Corporates, and WhatsApp Consent.",
    whyAr: "مفيد لحملات المتابعة الدورية أو فرز عملاء الشركات عن الأفراد.",
    whyEn: "Ideal for targeted follow-ups or separating corporate vs individual accounts.",
    resultAr: "تحديث فوري لقائمة البطاقات حسب الشريحة المختارة.",
    resultEn: "Updates the visible customer cards immediately for the selected segment.",
  },
  "cust-results-list": {
    id: "cust-results-list",
    section: "customers",
    titleAr: "بطاقات العملاء التفاعلية (ملف 360)",
    titleEn: "Expandable Client 360 Cards",
    whatAr: "كل بطاقة تفتح تفاصيل العميل وطلباته وعروضه وزر إنشاء طلب سريع أو فتح محادثة واتساب مباشرة.",
    whatEn: "Compact cards that expand to reveal 360 history, one-click New Request creation, and direct WhatsApp links.",
    whyAr: "اضغط على أي بطاقة لعرض آخر مستجدات العميل أو إرسال ترشيحات معتمدة له.",
    whyEn: "Click any card to inspect history, nominate approved CVs, or launch a request.",
    resultAr: "عرض منظم يجمع كل تفاعلات العميل في مكان واحد.",
    resultEn: "Opens full client context without leaving the Customers screen.",
  },

  // =========================================================================
  // 4. REQUESTS
  // =========================================================================
  "req-new-request": {
    id: "req-new-request",
    section: "requests",
    titleAr: "إنشاء طلب استقدام جديد",
    titleEn: "Create Recruitment Request",
    whatAr: "ينشئ طلباً جديداً مرتبطاً بعميل مع دعم تعدد البنود والمهن والكميات (ORQ)، وتحديد «نوع الخدمة» (Home Service / صالون / متعدد) تلقائياً عند اختيار مهن الصالونات والتجميل.",
    whatEn: "Creates a multi-line client recruitment order with quotas (ORQ), automatically showing Service Delivery Type (Home Service / Salon / Multi) for beauty/salon professions.",
    whyAr: "هذه نقطة الانطلاق الرسمية لأي احتياج استقدام لتبدأ بعدها عمليات المطابقة والحجز وفق تاريخ الإضافة وشروط العميل.",
    whyEn: "Start here for every new client order so Matching, Interviews, and Procedures track quotas and service preferences accurately.",
    resultAr: "إصدار الطلب بتاريخ إضافته وتهيئة عدادات الكميات التلقائية لكل بند.",
    resultEn: "Issues a timestamped order and initializes automated quantity balances per line item.",
  },
  "req-quick-pdf": {
    id: "req-quick-pdf",
    section: "requests",
    titleAr: "تصدير سريع لملخص الطلبات PDF",
    titleEn: "Quick Official PDF Summary",
    whatAr: "يُولّد ملف PDF رسمي على ورق المكتب المعتمد بالطلبات الظاهرة وحالة أعدادها.",
    whatEn: "Generates a clean official WASIT-letterhead PDF summary of currently filtered requests and quota balances.",
    whyAr: "استخدمه لتقديم تقرير سريع للإدارة أو لطباعة كشف متابعة يومي.",
    whyEn: "Use it for instant management briefings or printable daily tracking sheets.",
    resultAr: "تجهيز ومعاينة/تنزيل ملف PDF منسق فورياً.",
    resultEn: "Generates a formatted A4 PDF report ready to save or print.",
  },
  "req-transfer-menu": {
    id: "req-transfer-menu",
    section: "requests",
    titleAr: "قائمة التصدير والاستيراد والمستندات",
    titleEn: "Export, Import & Document Upload Menu",
    whatAr: "تضم تصدير المراحل Excel، تصدير الطلبات، استيراد طلبات Excel، ورفع ملفات مراحل PDF/Excel.",
    whatEn: "Central menu for Stage Excel export, Request export/import, PDF/Excel stage parsing, and bulk CSV paste.",
    whyAr: "استخدمه لتحديث مراحل الطلبات من كشوف مساند أو ترحيل بيانات جماعية.",
    whyEn: "Use it when importing bulk orders or syncing stage files from external sheets.",
    resultAr: "تحديث السجلات وتطبيق معالجة المستندات مع منع تضارب الأكواد.",
    resultEn: "Imports or exports structured sheets with built-in conflict detection.",
  },
  "req-search-bar": {
    id: "req-search-bar",
    section: "requests",
    titleAr: "البحث الذكي وفلاتر الطلبات",
    titleEn: "Requests Smart Search & Filter Bar",
    whatAr: "بحث فوري برمز REQ-...، اسم العميل، المهنة، الجنسية، الموظف المسؤول، أو اسم المرشح المحجوز.",
    whatEn: "Instant search by REQ-... code, client name, profession, nationality, assigned staff, or allocated candidate.",
    whyAr: "استخدمه لتتبع الطلبات التي لا تزال بها شواغر متبقية (RUQ) أو المعلقة لدى طرف محدد.",
    whyEn: "Use it to locate orders with remaining open quantities (RUQ) or track a specific client order.",
    resultAr: "عرض مصفوفة الطلبات وبنودها مع حالة الكميات السباعية دقيقة بلحظتها.",
    resultEn: "Filters request cards and displays real-time 7-metric quota tracking per line.",
  },

  // =========================================================================
  // 5. MATCHING
  // =========================================================================
  "match-tab-engine": {
    id: "match-tab-engine",
    section: "matching",
    titleAr: "تبويب محرك المطابقة الذكي",
    titleEn: "Smart Matching Engine Tab",
    whatAr: "يقارن بنود الطلبات المفتوحة مع المرشحين المعتمدين المتاحين فقط ويعرض نسبة التطابق والملاحظات.",
    whatEn: "Scores available, approved candidates against open request line items and highlights compatibility criteria.",
    whyAr: "ابدأ هنا لاختيار أنسب المرشحين وإرسال عرض ترشيح رسمي للعميل.",
    whyEn: "Start here to shortlist best-fit candidates and issue formal candidate offers to clients.",
    resultAr: "إنشاء عرض ترشيح OFF-... مرتبط بالطلب مع صلاحية زمنية محددة.",
    resultEn: "Creates a tracked OFF-... offer linked to the request with configured expiry.",
  },
  "match-tab-offers": {
    id: "match-tab-offers",
    section: "matching",
    titleAr: "تبويب العروض وإفادات العملاء",
    titleEn: "Offers & Client Feedback Tab",
    whatAr: "يتابع عروض الترشيح المرسلة للعملاء ويسجل إفاداتهم قبل الحجز؛ وتُرسل رسائل الترشيح والمقارنة والسيرة الذاتية للعميل بصياغة نظيفة خالية من الرموز الداخلية مع إبراز نقاط القوة والأعمال السابقة.",
    whatEn: "Tracks issued offers and client feedback; all outbound client WhatsApp proposals, comparisons, and safe CVs automatically omit internal codes while highlighting fit strengths and portfolio.",
    whyAr: "مهم لضمان وجود موافقة واضحة من العميل أو جدولة مقابلة مع حماية خصوصية المرشح وعدم إرباك العميل برموز النظام.",
    whyEn: "Protects candidate privacy and keeps client-facing communications clear and code-free before atomic booking.",
    resultAr: "تجهيز العرض المؤهل لخطوة الحجز الذري أو توثيق سبب الرفض.",
    resultEn: "Prepares accepted offers for atomic reservation or archives declined feedback.",
  },
  "match-tab-reservations": {
    id: "match-tab-reservations",
    section: "matching",
    titleAr: "تبويب الحجوزات النشطة والملغاة",
    titleEn: "Active & Cancelled Reservations Tab",
    whatAr: "سجل الحجوزات الذرية المحمية ضد الازدواجية (RSV-...)، حيث يُخصم المرشح من المتاح ويُربط بالطلب.",
    whatEn: "Atomic duplicate-protected bookings ledger (RSV-...) that locks a candidate exclusively to one request line item.",
    whyAr: "استخدمه لمراجعة الحجوزات المعتمدة، بدء الإجراء الخارجي، أو معالجة طلبات الإلغاء والتبديل.",
    whyEn: "Use it to confirm active allocations, launch external procedures, or handle cancellation requests.",
    resultAr: "تحديث عداد المحجوز (AAQ) فوراً وضمان عدم ترشيح نفس العامل لعميل آخر.",
    resultEn: "Updates Allocated quota (AAQ) atomically and prevents double-booking.",
  },
  "match-search-bar": {
    id: "match-search-bar",
    section: "matching",
    titleAr: "بحث المطابقة والرادار",
    titleEn: "Matching & Radar Search",
    whatAr: "تصفية لحظية في نتائج المطابقة والعروض باسم المرشح أو العميل أو كود الطلب REQ-... أو المهنة.",
    whatEn: "Instant filtering across matching results, offers, and radar alerts by name, code, profession, or nationality.",
    whyAr: "استخدمه عند وجود عشرات الطلبات المفتوحة لتسريع ربط مرشح محدد بطلب مناسب.",
    whyEn: "Use it when managing many open orders to immediately pair a target candidate or request.",
    resultAr: "تركيز الشاشة فوراً على السجلات المطلوبة فقط.",
    resultEn: "Focuses the matching engine immediately on relevant pairs.",
  },

  // =========================================================================
  // 6. INTERVIEWS
  // =========================================================================
  "int-schedule-new": {
    id: "int-schedule-new",
    section: "interviews",
    titleAr: "جدولة مقابلة جديدة وتذكيرات القوالب المرنة",
    titleEn: "Schedule Interview & Editable Reminder Templates",
    whatAr: "تحديد موعد مقابلة فيديو أو حضورية، مع نافذة «إعداد وإرسال تذكير المقابلة» التي تتيح تعديل النص بحرية، وإضافة وتعديل وحذف القوالب المخصصة (عربي للعميل وإنجليزي/عربي للمندوب والمرشحة) دون أي رموز داخلية.",
    whatEn: "Books interviews and powers the flexible Reminder Composer with free editing, custom templates (add/edit/delete/reset), smart placeholders, AR/EN toggle, and automatic internal-code removal.",
    whyAr: "استخدم زر «تذكير العميل» أو «تذكير المندوب / المرشحة» داخل البطاقة أو المرافقة السريعة لصياغة رسالة احترافية واضحة مع حماية ضد تسريب رموز مثل OFF-... أو REQ-...",
    whyEn: "Use Remind Client / Delegate inside any card to send clean, personalized, code-free WhatsApp reminders with live guardrails.",
    resultAr: "إدراج الموعد وتنبيه الأطراف برسائل واضحة وخالية تماماً من معرفات النظام الداخلية.",
    resultEn: "Schedules the slot and dispatches clean, customizable, internal-code-free WhatsApp reminders.",
  },
  "int-batch-schedule": {
    id: "int-batch-schedule",
    section: "interviews",
    titleAr: "جدولة متتالية (2–3 مرشحين)",
    titleEn: "Batch Schedule (2–3 Candidates)",
    whatAr: "حجز سلسلة مقابلات متعاقبة لنفس العميل خلال جلسة واحدة مع فواصل زمنية منتظمة ورسالة جدول موحدة للعميل دون أي رموز داخلية.",
    whatEn: "Schedules back-to-back interviews for one client with regular intervals and a clean, code-free unified WhatsApp summary.",
    whyAr: "وفر وقت العميل والموظف عند عرض أكثر من مرشح بديل على نفس الطلب.",
    whyEn: "Saves coordination time when a client evaluates multiple shortlisted candidates sequentially.",
    resultAr: "توليد مواعيد متسلسلة خالية من التعارض تلقائياً.",
    resultEn: "Creates sequential, conflict-free interview slots automatically.",
  },
  "int-view-switcher": {
    id: "int-view-switcher",
    section: "interviews",
    titleAr: "التبديل بين جدول المقابلات ومركز الواتساب",
    titleEn: "Schedule vs WhatsApp Ops Switcher",
    whatAr: "يبدّل بين جدول مواعيد المقابلات ومركز عمليات واتساب المدمج لإدارة المحادثات وإرسال التذكيرات القابلة للتعديل والقوالب المخصصة.",
    whatEn: "Switches between the Interviews Schedule view and the integrated WhatsApp Operations Center with editable reminder templates.",
    whyAr: "استخدم مركز الواتساب لتأكيد المواعيد مع العملاء وإرسال بيانات المقابلة والردود الفورية.",
    whyEn: "Switch to WhatsApp Ops to confirm interview slots and coordinate live with clients.",
    resultAr: "عرض محادثات الواتساب المرتبطة بالسجلات دون مغادرة قسم المقابلات.",
    resultEn: "Opens live linked WhatsApp threads right inside the Interviews workspace.",
  },
  "int-kpi-strip": {
    id: "int-kpi-strip",
    section: "interviews",
    titleAr: "مؤشرات حالة المقابلات",
    titleEn: "Interview Status KPI Strip",
    whatAr: "يعرض مقابلات اليوم، القادمة، المنتظرة تسجيل النتيجة، والمقبولة الجاهزة للحجز الذري — وكل بطاقة تعمل كفلتر.",
    whatEn: "Displays Today's, Upcoming, Awaiting Outcome, and Accepted-Pending-Booking counts as clickable filters.",
    whyAr: "انتبه لبطاقة «بانتظار تسجيل النتيجة» لإغلاق المقابلات المنتهية وتحريك الطلب دون تأخير.",
    whyEn: "Monitor 'Awaiting Outcome' closely so completed interviews move quickly to booking or replacement.",
    resultAr: "تصفية قائمة المقابلات فوراً حسب الحالة المختارة.",
    resultEn: "Filters the interview list instantaneously on click.",
  },
  "int-search-bar": {
    id: "int-search-bar",
    section: "interviews",
    titleAr: "بحث المقابلات الذكي",
    titleEn: "Interviews Instant Search",
    whatAr: "البحث بكود العرض OFF-... أو الطلب REQ-... أو اسم العميل أو المرشح أو عبارات مثل «مقابلات اليوم».",
    whatEn: "Search by offer/request code, candidate/client name, or smart phrases like 'Today' and 'Awaiting Outcome'.",
    whyAr: "استخدمه قبل بدء الموعد للوصول السريع لبيانات الجلسة أو تسجيل النتيجة فوراً.",
    whyEn: "Use it to pull up session links or record interview outcomes right after a call.",
    resultAr: "حصر القائمة في المقابلات المطابقة وتحديث العداد.",
    resultEn: "Narrows the table to matching interview records.",
  },

  // =========================================================================
  // 7. PROCEDURES
  // =========================================================================
  "proc-export-excel": {
    id: "proc-export-excel",
    section: "procedures",
    titleAr: "تصدير الإجراءات الخارجية Excel",
    titleEn: "Export External Procedures Excel",
    whatAr: "تنزيل ملف Excel منسق بجميع ملفات الإجراءات الجارية ومراحلها وتواريخها وحالات SLA.",
    whatEn: "Downloads an .xlsx spreadsheet of filtered external procedure records, stages, and SLA flags.",
    whyAr: "استخدمه لمراجعة المندوبين الخارجيين أو إرسال كشف متابعة يومي للشركاء.",
    whyEn: "Use it for delegate reviews or sharing stage status sheets with external offices.",
    resultAr: "ملف Excel جاهز للمراجعة والطباعة دون تعديل بيانات النظام.",
    resultEn: "Produces a formatted spreadsheet safely without modifying database state.",
  },
  "proc-import-excel": {
    id: "proc-import-excel",
    section: "procedures",
    titleAr: "تحديث جماعي للإجراءات Excel",
    titleEn: "Bulk Import Procedure Updates",
    whatAr: "رفع تحديثات جماعية لمراحل مساند والفحص الطبي والتأشيرة والتذكرة دفعة واحدة.",
    whatEn: "Bulk-imports updated Musaned, medical, visa, and ticket milestones from a structured Excel sheet.",
    whyAr: "يوفر الوقت عند استلام كشف تحديث مجمع من المندوب الخارجي بدلاً من تعديل كل ملف يدوياً.",
    whyEn: "Saves hours when an external agency returns a batch milestone spreadsheet.",
    resultAr: "مطابقة الأكواد EXT-... وتحديث المراحل مع توثيق التغييرات في التدقيق.",
    resultEn: "Matches EXT-... records and updates stages with full audit logging.",
  },
  "proc-settings": {
    id: "proc-settings",
    section: "procedures",
    titleAr: "إعدادات المتابعة والقوالب (SLA)",
    titleEn: "Follow-up Controls & SLA Templates",
    whatAr: "ضبط عدد أيام السماح لكل مرحلة خارجية، تفعيل رادار التأخير SLA، وقوالب تذكير المندوب والعميل.",
    whatEn: "Configures stage SLA day thresholds, SLA radar automation, and delegate/client follow-up message templates.",
    whyAr: "استخدمه لضبط سياسة المكتب في متابعة التأخيرات وتوحيد صياغة رسائل التذكير.",
    whyEn: "Use it to standardize escalation timelines and approved messaging templates.",
    resultAr: "تحديث قواعد التنبيه التلقائي في قسم الإجراءات فور الحفظ.",
    resultEn: "Applies updated SLA thresholds and templates across the pipeline immediately.",
  },
  "proc-kpi-strip": {
    id: "proc-kpi-strip",
    section: "procedures",
    titleAr: "مؤشرات رادار الإجراءات والمسار التسلسلي (6 مراحل)",
    titleEn: "Pipeline Radar & Strict 6-Stage Sequential Flow",
    whatAr: "5 بطاقات تفاعلية: نشط، متأخر SLA، المندوب لا يرد، وصل بانتظار محضر التسليم، وتم التسليم — وداخل كل بطاقة مسار تسلسلي صارم يمنع تخطي أي مرحلة قبل إتمام السابقة مع إقفال المراحل القادمة بأيقونة قفل.",
    whatEn: "5 clickable radar counters plus a strictly sequential 6-stage pipeline per card that locks future stages until the previous milestone is completed (enforced in both UI and backend).",
    whyAr: "لضمان سلامة التنفيذ؛ وعند فتح «تحديث المرحلة» تتغيّر الحقول تلقائياً حسب المرحلة المختارة مع عرض «مهام هذه المرحلة» وملاحظات سريعة، ويصنّف النظام الملفات المرفوعة تلقائياً (مساند، فحص طبي، تأشيرة، تذكرة، وصول).",
    whyEn: "Stage Update dynamically displays only fields & tasks relevant to the active stage (e.g., Medical Check hides Musaned/visa/flight fields) and auto-classifies uploaded proof files with mismatch alerts.",
    resultAr: "تصفية دقيقة للحالات وتنفيذ متسلسل موثق لكل مرحلة ومستند.",
    resultEn: "Prevents skipped milestones and keeps stage data and proof files strictly aligned.",
  },
  "proc-search-bar": {
    id: "proc-search-bar",
    section: "procedures",
    titleAr: "بحث وفلاتر الإجراءات ومساند المرن",
    titleEn: "Procedures Search & Flexible Musaned Menu",
    whatAr: "بحث بكود EXT-...، الطلب، مساند، التأشيرة، أو اسم المندوب والعميل؛ ومع قائمة «مساند / التفويض» يمكنك رفع تقرير مساند جاهز كملف مباشرة حتى دون توفر رقم الهوية، بالإضافة لتنبيهات «تذكير ومتابعة الآن» للمندوب أو العميل أو المرشحة (تلقائياً بالإنجليزية للمرشحة).",
    whatEn: "Search by EXT-..., REQ-..., Musaned, visa, or names; hover/tap Musaned/Auth to upload a ready Musaned report file without requiring National ID, and send pings to Delegate, Client, or Candidate (auto-English for candidate).",
    whyAr: "استخدمه للوصول الفوري لأي ملف، رفع التقارير الجاهزة وقت ضغط منصة مساند، وتذكير الأطراف بلغة مناسبة وخالية من الرموز الداخلية.",
    whyEn: "Ideal when Musaned portal is busy or ID is unavailable, and for instant bilingual follow-ups without exposing internal codes.",
    resultAr: "إظهار الإجراءات المطابقة مع مؤشرات المرحلة والقفل والتاريخ الدقيق للإضافة.",
    resultEn: "Displays matching procedure cards with clear lock indicators, timestamps, and SLA alerts.",
  },

  // =========================================================================
  // 8. FINANCE
  // =========================================================================
  "fin-settings": {
    id: "fin-settings",
    section: "finance",
    titleAr: "إعدادات الحسابات والقوالب المالية",
    titleEn: "Finance Controls & Templates",
    whatAr: "إدارة ضريبة القيمة المضافة، قواعد الاعتماد، حسابات الخزينة والبنك، وقوالب رسائل التذكير بالسداد.",
    whatEn: "Configures VAT settings, expense approval rules, treasury/bank accounts, and payment reminder templates.",
    whyAr: "للمالك والمدير العام لضبط الحسابات البنكية المعتمدة ومعدلات الضريبة.",
    whyEn: "Owner/Manager control center for treasury accounts, VAT defaults, and financial governance.",
    resultAr: "تطبيق التعديلات على جميع الفواتير وعروض الأسعار الجديدة.",
    resultEn: "Applies updated defaults to newly issued quotes, invoices, and vouchers.",
  },
  "fin-new-quote": {
    id: "fin-new-quote",
    section: "finance",
    titleAr: "إنشاء عرض سعر (QUO)",
    titleEn: "Create Price Quote",
    whatAr: "إصدار عرض سعر رسمي بالريال السعودي مرتبط بعميل أو طلب مع احتساب الضريبة وصلاحية العرض.",
    whatEn: "Issues an official SAR price quotation linked to a client/request with VAT calculation and expiry date.",
    whyAr: "استخدمه عند طلب العميل تسعيرة رسمية قبل اعتماد الطلب وإصدار الفاتورة الضريبية.",
    whyEn: "Use it when a client requests an official cost breakdown prior to invoicing.",
    resultAr: "إنشاء سجل QUO-... قابل للطباعة أو التحويل لاحقاً إلى فاتورة.",
    resultEn: "Generates a printable QUO-... quote that can be tracked or converted to an invoice.",
  },
  "fin-new-invoice": {
    id: "fin-new-invoice",
    section: "finance",
    titleAr: "إصدار فاتورة رسمية (INV)",
    titleEn: "Issue Official Invoice",
    whatAr: "إصدار فاتورة مبيعات بالريال السعودي تترتب عليها التزامات التحصيل ولا تقبل الحذف المباشر (بالتصحيح العكسي فقط).",
    whatEn: "Issues a non-deletable SAR invoice linked to a client/request (corrections via approved reversals only).",
    whyAr: "استخدمه لتثبيت الاستحقاق المالي الرسمي لعقد أو طلب استقدام.",
    whyEn: "Use it to formally record client receivables for a confirmed order or service.",
    resultAr: "إنشاء فاتورة INV-... وتحديث إجمالي المفوتر والمستحقات تلقائياً.",
    resultEn: "Creates an INV-... record and updates Total Invoiced and Outstanding Receivables.",
  },
  "fin-record-payment": {
    id: "fin-record-payment",
    section: "finance",
    titleAr: "تسجيل دفعة / تحصيل (PMT)",
    titleEn: "Record Payment Receipt",
    whatAr: "توثيق دفعة نقدية أو تحويل بنكي على فاتورة مع منع تكرار أرقام المرجع البنكي وإرفاق الإثبات.",
    whatEn: "Records a cash or bank transfer receipt against an invoice with duplicate-reference protection.",
    whyAr: "استخدمه فور تأكيد استلام الحوالة لتحديث الرصيد المتبقي وإصدار سند قبض.",
    whyEn: "Use it once payment is verified to reduce outstanding balance and issue a receipt voucher.",
    resultAr: "إصدار سجل PMT-... وسند قبض وتحديث حالة الفاتورة (مدفوعة جزئياً / مسددة).",
    resultEn: "Posts a PMT-... receipt, updates invoice status, and increases Collected Cash.",
  },
  "fin-record-expense": {
    id: "fin-record-expense",
    section: "finance",
    titleAr: "تسجيل مصروف تشغيلي (EXP)",
    titleEn: "Record Operational Expense",
    whatAr: "قيد مصروف مباشر على طلب أو مندوب أو مصروف إداري عام مع توثيق الفئة والمرفق وسند الصرف.",
    whatEn: "Logs a direct request/delegate cost or general office expense with receipt proof and payment voucher.",
    whyAr: "استخدمه لتوثيق رسوم الفحص أو التأشيرة أو التذاكر أو المصروفات التشغيلية للمكتب.",
    whyEn: "Use it to track visa fees, medical costs, tickets, or general office overhead accurately.",
    resultAr: "إنشاء مصروف EXP-... وسند صرف وخصمه من الفائض النقدي التشغيلي بعد الاعتماد.",
    resultEn: "Posts an EXP-... voucher and updates Operational Expenses and Cash Surplus.",
  },
  "fin-kpi-strip": {
    id: "fin-kpi-strip",
    section: "finance",
    titleAr: "مؤشرات الدفتر المالي (ريال سعودي)",
    titleEn: "Operational Ledger KPI Cards",
    whatAr: "5 بطاقات دقيقة: إجمالي المفوتر، المحصّل، المستحقات المتبقية، المصروفات، والفائض النقدي التشغيلي.",
    whatEn: "5 financial cards: Total Invoiced, Collected, Outstanding Receivables, Expenses, and Cash Surplus.",
    whyAr: "اضغط على أي بطاقة للانتقال مباشرة إلى التبويب والفلتر الخاص بها (مثل الفواتير المستحقة).",
    whyEn: "Click any card to jump directly to its backing tab and preset (such as Overdue Invoices).",
    resultAr: "قراءة مالية واضحة تفصل بين التدفق النقدي المحاسبي والذمم غير المحصلة.",
    resultEn: "Surfaces cash position and overdue balances cleanly in SAR.",
  },

  // =========================================================================
  // 9. REPORTS
  // =========================================================================
  "rep-export-csv": {
    id: "rep-export-csv",
    section: "reports",
    titleAr: "تصدير البيانات التحليلية CSV",
    titleEn: "Export Analytics CSV",
    whatAr: "قائمة تصدير سريعة لملفات CSV للطلبات، المالية (وفق الصلاحية)، أداء الموظفين، والإجراءات الخارجية.",
    whatEn: "Quick CSV export menu covering Requests, Finance (RBAC-checked), Staff Performance, and External Procedures.",
    whyAr: "استخدمه عندما تحتاج بيانات خام للتحليل الخارجي أو الأرشفة الدورية.",
    whyEn: "Use it when raw spreadsheet data is needed for offline audits or external reporting.",
    resultAr: "تنزيل فوري لملف CSV مطابق لصلاحيات حسابك.",
    resultEn: "Downloads an RBAC-filtered CSV file immediately.",
  },
  "rep-print-a4": {
    id: "rep-print-a4",
    section: "reports",
    titleAr: "طباعة رسمية للتقرير (A4)",
    titleEn: "Print Official A4 Report",
    whatAr: "يفتح معاينة طباعة رسمية على ورق A4 تضم ترويسة وختم المكتب والمؤشرات المختارة.",
    whatEn: "Opens an A4 print preview styled with the office's official letterhead, logo, and selected report sections.",
    whyAr: "استخدمه قبل اعتماد التقارير الأسبوعية أو الشهرية أو تسليمها للإدارة.",
    whyEn: "Use it to produce clean, signed-ready management reports.",
    resultAr: "عرض نسخة جاهزة للطباعة أو الحفظ بصيغة PDF.",
    resultEn: "Launches print-ready A4 preview with letterhead branding.",
  },
  "rep-tabs": {
    id: "rep-tabs",
    section: "reports",
    titleAr: "أقسام التقارير الثلاثة",
    titleEn: "Reports Workspace Tabs",
    whatAr: "التقارير التحليلية الشاملة، محرر التقارير على ورق المكتب الرسمي بالجداول الحية، ومركز الطباعة الشامل.",
    whatEn: "Comprehensive Visual Analytics, Official A4 Letterhead Studio (with live tables), and Universal Print Center.",
    whyAr: "اختر «ورق المكتب الرسمي» لصياغة خطاب أو تقرير مخصص مدعوم بأرقام حية من النظام.",
    whyEn: "Switch to Official Letterhead Editor to author custom formal reports backed by live tables.",
    resultAr: "تبديل المحتوى بين المخططات التفاعلية ومحرر المستندات الرسمية ومركز الطباعة.",
    resultEn: "Switches cleanly between interactive BI charts, the A4 studio, and batch printing.",
  },
  "rep-period-bar": {
    id: "rep-period-bar",
    section: "reports",
    titleAr: "نطاق التقرير وتخصيص المحتوى",
    titleEn: "Report Period & Content Customization",
    whatAr: "تحديد الفترة الزمنية (اليوم، الأسبوع، الشهر، الربع، الكل، مخصص) والتحكم في الأقسام الظاهرة بالتقرير.",
    whatEn: "Selects reporting timeframes (Today to Custom range) and toggles which charts/tables appear.",
    whyAr: "اضبط الفترة ومحتوى التقرير قبل الضغط على «طباعة رسمية» لإخراج تقرير مخصص بدقة.",
    whyEn: "Configure scope and included sections prior to exporting or printing.",
    resultAr: "تحديث جميع المخططات والقمع التشغيلي فوراً.",
    resultEn: "Updates all charts, funnel metrics, and breakdown tables instantaneously.",
  },

  // =========================================================================
  // 10. OFFICE MANAGEMENT
  // =========================================================================
  "off-add-employee": {
    id: "off-add-employee",
    section: "office",
    titleAr: "إضافة موظف وإصدار رابط تفعيل",
    titleEn: "Add Employee & Issue Invite Link",
    whatAr: "تسجيل موظف أو مندوب جديد وتعيين أدواره ونطاق الدولة (إن وجد) وتوليد رابط تفعيل آمن لمدة 24 ساعة.",
    whatEn: "Registers a staff member or external delegate, assigns roles/country scope, and generates a 24h activation link.",
    whyAr: "استخدمه لضم أي عضو جديد للفريق مع تطبيق مبدأ أقل صلاحية لازمة لعمله.",
    whyEn: "Use it when onboarding new team members with strict role-based access control.",
    resultAr: "إنشاء الحساب وإظهار رابط التفعيل لنسخه ومشاركته مع الموظف.",
    resultEn: "Creates the staff account and displays a one-time activation link.",
  },
  "off-export-staff": {
    id: "off-export-staff",
    section: "office",
    titleAr: "تصدير كشف الموظفين Excel",
    titleEn: "Export Staff Directory Excel",
    whatAr: "تنزيل جدول الموظفين والمناديب وأدوارهم وحالة التفعيل كملف Excel.",
    whatEn: "Exports the staff directory, contact info, active flags, and delegate country assignments to Excel.",
    whyAr: "مفيد لمراجعة الصلاحيات الدورية وحفظ سجل الكادر الوظيفي.",
    whyEn: "Useful for periodic access reviews and HR directory snapshots.",
    resultAr: "ملف xlsx منسق باسم مكتبك.",
    resultEn: "Downloads an .xlsx staff roster immediately.",
  },
  "off-tabs": {
    id: "off-tabs",
    section: "office",
    titleAr: "تبويبات إدارة المكتب والحوكمة",
    titleEn: "Office Management & Governance Tabs",
    whatAr: "تضم: ملف المكتب، الموظفون والدعوات، الأدوار والصلاحيات، سجل التدقيق، والسجل المركزي للحركات.",
    whatEn: "Covers Office Profile, Employees & Invites, Roles & Permissions, Audit Logs, and Central Activity Hub.",
    whyAr: "استخدم «الأدوار والصلاحيات» لضبط الحجب والصلاحيات، و«سجل التدقيق» لمراجعة أي تغيير حساس.",
    whyEn: "Configure fine-grained RBAC rules in Roles and verify accountability inside Audit Logs.",
    resultAr: "تحكم إداري كامل بهيكل المكتب وسلامة الحوكمة.",
    resultEn: "Provides complete administrative governance across the single-tenant office.",
  },

  // =========================================================================
  // 11. SETTINGS
  // =========================================================================
  "set-tabs": {
    id: "set-tabs",
    section: "settings",
    titleAr: "أقسام الإعدادات والتخصيص",
    titleEn: "Settings & Governance Tabs",
    whatAr: "التبديل بين: استوديو المظهر والوضع الليلي، المحتوى والهوية، QR، الأمان، الإشعارات، النسخ الاحتياطي، والحوكمة.",
    whatEn: "Switches across Appearance & Dark Mode Studio, Branding, QR, Account Security, Notifications, Backups, and Governance.",
    whyAr: "استخدم «المظهر» لتغيير الثيم وحجم الخط، و«الأمان» لتحديث كلمة المرور وإدارة الجلسات.",
    whyEn: "Use Appearance to customize theme/dark mode, and Security to update passwords or revoke active sessions.",
    resultAr: "فتح أدوات التخصيص أو الحماية الخاصة بحسابك والمكتب.",
    resultEn: "Opens the corresponding configuration panel cleanly.",
  },

  // =========================================================================
  // 12. RECYCLE BIN
  // =========================================================================
  "rec-retention-settings": {
    id: "rec-retention-settings",
    section: "recycleBin",
    titleAr: "إعدادات الاحتفاظ والأمان",
    titleEn: "Retention & Purge Security",
    whatAr: "تحديد مدة الاحتفاظ التلقائي بالمحذوفات واشتراط كلمة المرور قبل الحذف النهائي.",
    whatEn: "Sets auto-retention duration and enforces password confirmation before permanent deletion.",
    whyAr: "للمالك والمدير العام لحماية السجلات من الحذف النهائي غير المقصود.",
    whyEn: "Owner/GM safeguard preventing accidental permanent loss of office records.",
    resultAr: "تحديث سياسة الاحتفاظ عبر السلة بالكامل.",
    resultEn: "Updates recycle bin retention rules across all record types.",
  },
  "rec-empty-bin": {
    id: "rec-empty-bin",
    section: "recycleBin",
    titleAr: "إفراغ سلة المهملات بالكامل",
    titleEn: "Empty Recycle Bin",
    whatAr: "حذف نهائي لجميع السجلات المؤرشفة في السلة بعد التحقق الأمني (لا يشمل السجلات المحمية بالنظام).",
    whatEn: "Permanently purges archived soft-deleted items after password verification (system-protected records remain safe).",
    whyAr: "استخدمه بحذر فقط بعد التأكد من عدم الحاجة لاستعادة أي سجل محذوف.",
    whyEn: "Use cautiously only after verifying no archived items need restoration.",
    resultAr: "تنظيف السلة نهائياً مع تسجيل العملية في سجل التدقيق.",
    resultEn: "Purges archived items and records the action in the audit trail.",
  },
  "rec-tabs": {
    id: "rec-tabs",
    section: "recycleBin",
    titleAr: "تصنيفات السجلات المحذوفة",
    titleEn: "Deleted Record Type Tabs",
    whatAr: "فرز المحذوفات حسب النوع: الحسابات، المرشحون، العملاء، الطلبات، المستندات، التقارير، التذكيرات، الدعم.",
    whatEn: "Segments deleted records by entity type: Finance, Candidates, Customers, Requests, Docs, Reports, Support.",
    whyAr: "استخدمه للعثور بسرعة على سجل محذوف ومراجعته أو استعادته بكبسة زر.",
    whyEn: "Quickly locate a deleted record to inspect its reason or restore it safely.",
    resultAr: "تضييق القائمة مع دعم الاستعادة الفردية أو الجماعية المترابطة.",
    resultEn: "Filters archived records and supports single or cascade restoration.",
  },
  "rec-search-bar": {
    id: "rec-search-bar",
    section: "recycleBin",
    titleAr: "البحث في سلة المهملات",
    titleEn: "Recycle Bin Search",
    whatAr: "البحث بالكود أو الاسم أو سبب الحذف أو اسم الموظف الذي نفّذ الحذف.",
    whatEn: "Search archived records by code, title, deletion reason, or deleting staff member.",
    whyAr: "يساعدك في تدقيق عمليات الحذف واسترجاع السجل الصحيح فوراً.",
    whyEn: "Helps audit deletions and recover exact records promptly.",
    resultAr: "إظهار السجلات المطابقة مع أزرار المعاينة والاستعادة.",
    resultEn: "Displays matching deleted items with Inspect and Restore controls.",
  },

  // =========================================================================
  // 13. SUPPORT
  // =========================================================================
  "sup-new-ticket": {
    id: "sup-new-ticket",
    section: "support",
    titleAr: "فتح تذكرة دعم أو استفسار داخلي",
    titleEn: "Open New Support Ticket",
    whatAr: "إنشاء تذكرة متسلسلة مرتبطة برقم سجل (REQ / INV / CND / EXT) مع إمكانية إرفاق مستندات وتعيين الأولوية.",
    whatEn: "Creates a threaded support ticket linked to a system record (REQ/INV/CND/EXT) with attachments and priority.",
    whyAr: "استخدمه عند مواجهة إشكالية تشغيلية أو الحاجة لموافقة أو تدخل من قسم آخر.",
    whyEn: "Use it to escalate operational blockers or request cross-department review with full record context.",
    resultAr: "فتح تذكرة SUP-... وتنبيه المسؤول المعني لمتابعتها والرد عليها.",
    resultEn: "Issues a SUP-... ticket and notifies the assigned team member.",
  },
  "sup-audio-toggle": {
    id: "sup-audio-toggle",
    section: "support",
    titleAr: "تفعيل أو كتم التنبيه الصوتي للتذاكر",
    titleEn: "Support Audio Alert Toggle",
    whatAr: "يتحكم في تشغيل النغمة التنبيهية عند وصول ردود أو تذاكر عاجلة جديدة.",
    whatEn: "Mutes or enables audio notification chimes when new replies or urgent tickets arrive.",
    whyAr: "اضبطه حسب بيئة عملك لضمان الانتباه للتذاكر العاجلة أو الهدوء عند الحاجة.",
    whyEn: "Toggle based on your desk environment.",
    resultAr: "حفظ تفضيل الصوت فوراً.",
    resultEn: "Saves your audio preference immediately.",
  },
  "sup-kpi-strip": {
    id: "sup-kpi-strip",
    section: "support",
    titleAr: "عدادات حالة تذاكر الدعم",
    titleEn: "Ticket Status Filter Cards",
    whatAr: "تعرض الكل، المفتوحة، العاجلة، المسندة لي، والمغلقة — انقر أي بطاقة للتصفية.",
    whatEn: "Displays All, Open, Urgent, Assigned to Me, and Resolved ticket counts as one-click filters.",
    whyAr: "استخدم بطاقة «المسندة لي» أو «العاجلة» لترتيب أولويات الرد والمتابعة.",
    whyEn: "Click 'Urgent' or 'Assigned to Me' to prioritize immediate responses.",
    resultAr: "تصفية قائمة التذاكر فوراً.",
    resultEn: "Filters the ticket list immediately.",
  },
  "sup-search-bar": {
    id: "sup-search-bar",
    section: "support",
    titleAr: "البحث في التذاكر والدليل التشغيلي",
    titleEn: "Search Tickets & SOP Guide",
    whatAr: "يبحث في التذاكر (SUP-...) والسجلات المرتبطة وبنود الدليل التشغيلي المعتمد للمكتب.",
    whatEn: "Searches across ticket codes, linked records, staff names, and the office's internal SOP articles.",
    whyAr: "ابحث أولاً في الدليل التشغيلي أو التذاكر السابقة قبل فتح تذكرة مكررة.",
    whyEn: "Check existing SOP guides or past resolutions before opening a duplicate ticket.",
    resultAr: "إظهار التذاكر وبنود الدليل المطابقة فوراً.",
    resultEn: "Surfaces matching tickets and SOP documentation together.",
  },
};

/**
 * Ordered step list of `GUIDE_ITEMS` IDs for each section's "علّمني هذه الشاشة" (Smart Screen Tour).
 */
export const SCREEN_TOUR_ORDER: Record<SectionKey, string[]> = {
  dashboard: ["dash-quick-actions", "dash-kpi-grid", "dash-time-filter", "dash-customize", "dash-refresh"],
  candidates: ["cand-upload-cv", "cand-add-manual", "cand-qr-upload", "cand-status-tabs", "cand-filter-bar", "cand-excel-actions"],
  customers: ["cust-add-client", "cust-search-bar", "cust-quick-pills", "cust-results-list", "cust-excel-import"],
  requests: ["req-new-request", "req-search-bar", "req-quick-pdf", "req-transfer-menu"],
  matching: ["match-tab-engine", "match-search-bar", "match-tab-offers", "match-tab-reservations"],
  interviews: ["int-schedule-new", "int-batch-schedule", "int-view-switcher", "int-kpi-strip", "int-search-bar"],
  procedures: ["proc-kpi-strip", "proc-search-bar", "proc-settings", "proc-import-excel", "proc-export-excel"],
  finance: ["fin-kpi-strip", "fin-new-quote", "fin-new-invoice", "fin-record-payment", "fin-record-expense", "fin-settings"],
  reports: ["rep-tabs", "rep-period-bar", "rep-print-a4", "rep-export-csv"],
  office: ["off-tabs", "off-add-employee", "off-export-staff"],
  settings: ["set-tabs", "shell-lang-toggle", "shell-ai-assistant"],
  recycleBin: ["rec-tabs", "rec-search-bar", "rec-retention-settings", "rec-empty-bin"],
  support: ["sup-new-ticket", "sup-kpi-strip", "sup-search-bar", "sup-audio-toggle"],
  notifications: ["shell-notifications", "shell-global-search", "shell-ai-assistant"],
};

/**
 * Role-based multi-screen onboarding journeys that guide staff step-by-step across screens.
 */
export const GUIDED_JOURNEYS: GuidedJourney[] = [
  {
    id: "journey-client-intake",
    titleAr: "مسار استقبال العميل وطلب الاستقدام",
    titleEn: "Customer Intake & Recruitment Order Flow",
    summaryAr: "من تسجيل العميل الجديد والتحقق من بياناته إلى إنشاء طلب الاستقدام وتتبّع كمياته.",
    summaryEn: "From onboarding a new client profile to creating a multi-line recruitment request and tracking quotas.",
    roleHintAr: "مناسب لخدمة العملاء والمبيعات",
    roleHintEn: "Ideal for Customer Service & Sales",
    estimatedMinutes: 2,
    requiredSections: ["dashboard", "customers", "requests"],
    steps: [
      {
        guideId: "dash-quick-actions",
        section: "dashboard",
        noteAr: "الخطوة 1: يمكنك بدء إضافة عميل أو طلب مباشرة من شريط الإجراءات السريعة، أو الانتقال لقسم العملاء.",
        noteEn: "Step 1: You can start a client or request right from Quick Actions, or jump into Customers.",
      },
      {
        guideId: "cust-add-client",
        section: "customers",
        noteAr: "الخطوة 2: أنشئ ملف العميل هنا أولاً وتأكد من صحة الهوية/السجل التجاري وموافقة الواتساب.",
        noteEn: "Step 2: Register the client profile first with verified ID/CR and WhatsApp consent.",
      },
      {
        guideId: "req-new-request",
        section: "requests",
        noteAr: "الخطوة 3: اربط العميل بطلب استقدام جديد وحدد المهن والجنسيات والكمية المطلوبة (ORQ).",
        noteEn: "Step 3: Link the client to a new request specifying roles, nationalities, and requested quota (ORQ).",
      },
      {
        guideId: "req-search-bar",
        section: "requests",
        noteAr: "الخطوة 4: استخدم البحث الذكي لمتابعة شواغر الطلب أو تحديث مراحل المستندات لاحقاً.",
        noteEn: "Step 4: Use Smart Search to track remaining open positions or upload stage documents.",
      },
    ],
  },
  {
    id: "journey-matching-interviews",
    titleAr: "مسار فرز المرشحين والمطابقة والمقابلات",
    titleEn: "Candidate Screening, Matching & Interviews Flow",
    summaryAr: "كيف ترفع السير الذاتية المعتمدة، تطابقها مع الطلبات، ترسل عرضاً وتجدول مقابلة قبل الحجز.",
    summaryEn: "How to upload approved CVs, match open requests, issue offers, and schedule client interviews.",
    roleHintAr: "مناسب لمسؤولي المطابقة والتوظيف",
    roleHintEn: "Ideal for Matching & Recruitment Coordinators",
    estimatedMinutes: 3,
    requiredSections: ["candidates", "matching", "interviews"],
    steps: [
      {
        guideId: "cand-upload-cv",
        section: "candidates",
        noteAr: "الخطوة 1: ارفع السير الذاتية أو المجلدات مع البيانات التفصيلية الشاملة والأعمال السابقة (صور/فيديو) ونوع الخدمة لوظائف التجميل دون حقل الفحص الطبي.",
        noteEn: "Step 1: Upload CVs/folders with Comprehensive Details, Portfolio media, and beauty Service Type (no intake medical field).",
      },
      {
        guideId: "cand-status-tabs",
        section: "candidates",
        noteAr: "الخطوة 2: تأكد أن المرشحين المراد ترشيحهم تم اعتمادهم وهم في تبويب «متاح للمطابقة».",
        noteEn: "Step 2: Verify shortlisted candidates are approved and inside the Available tab.",
      },
      {
        guideId: "match-tab-engine",
        section: "matching",
        noteAr: "الخطوة 3: شغّل محرك المطابقة الذكي لإصدار عرض ترشيح ومشاركة سيرة ذاتية تحمي خصوصية المرشح دون رموز داخلية للعميل.",
        noteEn: "Step 3: Run Smart Matching to issue offers and share code-free, privacy-safe client CVs.",
      },
      {
        guideId: "match-tab-offers",
        section: "matching",
        noteAr: "الخطوة 4: تابع إفادة العميل على العرض هنا قبل التحويل إلى الحجز الذري.",
        noteEn: "Step 4: Track client feedback on issued offers here before atomic booking.",
      },
      {
        guideId: "int-schedule-new",
        section: "interviews",
        noteAr: "الخطوة 5: جدول المقابلة واستخدم محرر التذكير المرن بالقوالب المخصصة (عربي للعميل وإنجليزي/عربي للمندوب) دون أي رموز داخلية.",
        noteEn: "Step 5: Schedule interviews and send editable, template-driven reminders free of internal codes.",
      },
    ],
  },
  {
    id: "journey-procedures-handover",
    titleAr: "مسار الإجراءات الخارجية وبوابة التسليم الرسمي",
    titleEn: "External Procedures & Official Handover Flow",
    summaryAr: "تتبع المراحل الست بالتسلسل الإلزامي مع حقول ومهام ديناميكية وتصنيف ذكي للمرفقات حتى محضر التسليم الرسمي.",
    summaryEn: "Follow the strictly sequential 6-stage pipeline with dynamic forms, task guides, and smart file classification through official handover.",
    roleHintAr: "مناسب لمتابعة المناديب والإجراءات الخارجية",
    roleHintEn: "Ideal for External Ops & Delegate Coordinators",
    estimatedMinutes: 2,
    requiredSections: ["procedures"],
    steps: [
      {
        guideId: "proc-kpi-strip",
        section: "procedures",
        noteAr: "الخطوة 1: راقب حالات SLA والمسار التسلسلي المقفل لمنع تخطي أي مرحلة قبل السابقة.",
        noteEn: "Step 1: Monitor SLA alerts and the locked sequential 6-stage pipeline preventing skipped milestones.",
      },
      {
        guideId: "proc-search-bar",
        section: "procedures",
        noteAr: "الخطوة 2: افتح أي ملف لتحديث مرحلته بحقولها الخاصة ومهامها، أو ارفع تقرير مساند جاهز دون رقم هوية، وصنّف المرفقات تلقائياً.",
        noteEn: "Step 2: Open any file for stage-specific forms/tasks, upload ready Musaned reports without ID, and auto-classify attachments.",
      },
      {
        guideId: "proc-settings",
        section: "procedures",
        noteAr: "الخطوة 3: اضبط حدود أيام SLA وقوالب تذكير المندوب والعميل والمرشح من إعدادات المتابعة.",
        noteEn: "Step 3: Review SLA deadlines and bilingual follow-up templates in Follow-up Controls.",
      },
    ],
  },
  {
    id: "journey-finance-reports",
    titleAr: "مسار الفوترة والتحصيل والتقارير الرسمية",
    titleEn: "Finance Invoicing, Collections & Official Reports Flow",
    summaryAr: "إصدار عرض السعر والفاتورة، تسجيل التحصيل والمصروفات، ثم إخراج تقرير رسمي على ورق المكتب.",
    summaryEn: "Issue quotes and invoices, record SAR receipts/expenses, and produce official A4 letterhead reports.",
    roleHintAr: "مناسب للمحاسبة والإدارة",
    roleHintEn: "Ideal for Finance & Management",
    estimatedMinutes: 3,
    requiredSections: ["finance", "reports"],
    steps: [
      {
        guideId: "fin-kpi-strip",
        section: "finance",
        noteAr: "الخطوة 1: راجع المؤشرات الخمسة التي تفصل بدقة بين الفواتير والمحصّل والمستحقات والفائض النقدي.",
        noteEn: "Step 1: Review the 5 SAR cards separating invoiced totals, collections, receivables, and cash surplus.",
      },
      {
        guideId: "fin-new-invoice",
        section: "finance",
        noteAr: "الخطوة 2: أصدر الفاتورة الرسمية (INV-...) عند تأكيد التزام العميل.",
        noteEn: "Step 2: Issue a formal INV-... invoice for confirmed client orders.",
      },
      {
        guideId: "fin-record-payment",
        section: "finance",
        noteAr: "الخطوة 3: سجّل كل حوالة واردة أو دفعة نقدية مع رقم المرجع لمنع التكرار وإصدار السند.",
        noteEn: "Step 3: Post each verified transfer or cash payment with bank reference duplicate protection.",
      },
      {
        guideId: "rep-tabs",
        section: "reports",
        noteAr: "الخطوة 4: انتقل إلى التقارير لاستعراض التحليلات الحية أو كتابة خطاب رسمي بالجداول.",
        noteEn: "Step 4: Open Reports to review analytics or author formal A4 letterhead documents.",
      },
      {
        guideId: "rep-print-a4",
        section: "reports",
        noteAr: "الخطوة 5: اطبع التقرير المعتمد بصيغة A4 الرسمية متى ما اكتمل التخصيص.",
        noteEn: "Step 5: Print or export the finalized official A4 report with office letterhead.",
      },
    ],
  },
];

export interface GuideUpdateEntry {
  id: string;
  date: string;
  section: SectionKey;
  titleAr: string;
  titleEn: string;
  summaryAr: string;
  summaryEn: string;
}

/**
 * Rolling registry of newly shipped features inside the Interactive Smart Guide.
 * Updated automatically alongside every new system enhancement.
 */
export const GUIDE_WHATS_NEW: GuideUpdateEntry[] = [
  {
    id: "upd-accounting-no-breakdown-mode",
    date: "2026-12-23",
    section: "finance",
    titleAr: "خيار «بدون تفصيل ضريبي / إجمالي» في الحسابات والفواتير وعروض الأسعار",
    titleEn: "No Tax Breakdown / Total Mode Across Accounting",
    summaryAr:
      "إضافة خيار ثالث بجانب إضافة الضريبة وشامل الضريبة للاحتفاظ بقيم البنود كما هي دون ضرب أو قسمة على 1.15، مع إخفاء صف وقيمة الضريبة في بطاقة الملخص والجداول والطباعة/PDF وحفظ الخيار على السجل.",
    summaryEn:
      "Added a third 'No Tax Breakdown / Total' VAT mode across quotes, invoices, modals, and print/PDF templates that preserves exact line-item amounts, hides VAT breakdown rows/columns, and persists taxMode on each record.",
  },
  {
    id: "upd-pdf-print-pagination-fix",
    date: "2026-12-23",
    section: "reports",
    titleAr: "تحسين تنسيق الطباعة وتصدير PDF لجميع التقارير",
    titleEn: "Clean A4 Print & PDF Pagination Across All Reports",
    summaryAr:
      "تجميع التوقيعات والختم ورمز التحقق QR وتذييل بيانات المكتب في كتلة واحدة لا تنقسم بين الصفحات، إزالة قص overflow المخفي، منع انقسام صفوف الجداول وبطاقات المؤشرات والعناوين اليتيمة، وضبط هوامش A4 إلى 10mm 12mm مع ملاءمة التقارير من صفحة واحدة دون صفحة ثانية فارغة.",
    summaryEn:
      "Grouped signatures, stamp, QR code, and company footer into one indivisible block, removed print-breaking overflow clipping, protected table rows/KPI cards and headings from awkward breaks, and aligned A4 10mm 12mm pagination for both print and direct PDF export.",
  },
  {
    id: "upd-beauty-professions-registry",
    date: "2026-12-23",
    section: "candidates",
    titleAr: "دليل مهن السعودية والتجميل الذكي وتعدد المهن",
    titleEn: "Saudi & Beauty Professions Registry & Multi-Profession Service Type",
    summaryAr:
      "توسيع قائمة المهن لتشمل مهن مساند الحديثة ومهن الصالونات والتجميل (أظافر، شعر، مكياج، بشرة، سبا، حناء، حمام مغربي)، مع ظهور حقل «نوع الخدمة» مباشرة أسفل المهنة عند اختيار مهنة تجميل واحدة أو ضمن مهن متعددة (مع توضيح المهنة المرتبطة)، وإمكانية تسجيل أي مهنة جديدة تلقائياً ضمن سجل التجميل.",
    summaryEn:
      "Expanded professions catalog with Musaned personal-care and 15 specialized beauty/salon roles, automatic Service Delivery Type directly beneath Profession (explicitly linked to the beauty role even with multiple professions), and one-click custom beauty registry saving.",
  },
  {
    id: "upd-interview-templates-clean-msg",
    date: "2026-12-23",
    section: "interviews",
    titleAr: "محرر تذكير المقابلة وقوالب الرسائل المخصصة",
    titleEn: "Editable Interview Reminders & Custom Templates",
    summaryAr:
      "إزالة الرموز الداخلية (OFF/REQ/CND) من جميع رسائل العملاء والمندوبين، وإضافة محرر مرن لتعديل الرسالة وإضافة/تعديل/حذف قوالب مخصصة بمتغيرات ذكية وتنبيه تلقائي ضد الرموز الداخلية.",
    summaryEn:
      "Removed internal codes from client-facing messages and added a flexible composer with editable text, custom reusable templates, dynamic tags, and an internal-code guardrail.",
  },
  {
    id: "upd-proc-sequential-smart-files",
    date: "2026-12-23",
    section: "procedures",
    titleAr: "تسلسل المراحل الإلزامي والحقول الديناميكية والتصنيف الذكي للمرفقات",
    titleEn: "Strict Sequential Stages, Dynamic Fields & Smart File Detection",
    summaryAr:
      "منع تخطي أي مرحلة خارجية (واجهة وخادم)، وإظهار الحقول والمهام الخاصة بكل مرحلة فقط، والتعرّف التلقائي على نوع الملفات المرفوعة (مساند، فحص طبي، تأشيرة، تذكرة، وصول) مع تنبيه عدم التطابق.",
    summaryEn:
      "Enforced strict sequential stage progression, dynamic stage-only forms & checklists, and smart attachment auto-classification with mismatch warnings.",
  },
  {
    id: "upd-musaned-flex-and-ping",
    date: "2026-12-23",
    section: "procedures",
    titleAr: "مرونة مساند (رفع تقرير جاهز) وتذكير المرشح بالإنجليزية",
    titleEn: "Flexible Musaned Upload & Candidate English Pings",
    summaryAr:
      "إمكانية رفع تقرير مساند جاهز مباشرة من قائمة «مساند / التفويض» دون اشتراط رقم الهوية، وإرسال تذكيرات المتابعة للمندوب أو العميل أو المرشحة (تلقائياً بالإنجليزية للمرشحة).",
    summaryEn:
      "Upload ready Musaned reports directly without National ID and send follow-up pings to Delegate, Client, or Candidate (auto-English for candidate).",
  },
  {
    id: "upd-portfolio-beauty-service-safe-cv",
    date: "2026-12-23",
    section: "candidates",
    titleAr: "البيانات التفصيلية الشاملة، الأعمال السابقة، ونوع الخدمة للتجميل",
    titleEn: "Comprehensive Details, Portfolio Vault & Beauty Service Type",
    summaryAr:
      "توحيد «البيانات التفصيلية الشاملة» في QR والرفع اليدوي والآلي دون حقل الفحص الطبي، إضافة تبويبة «الأعمال السابقة» (صور وفيديو) في الخزنة المحمية، وحقل «نوع الخدمة» لوظائف التجميل، وسيرة ذاتية للعميل تحمي الخصوصية وتخفي الرموز الداخلية.",
    summaryEn:
      "Unified Comprehensive Details across QR/manual/batch uploads (no intake medical field), added Previous Work Portfolio media in Vault, beauty/salon Service Delivery Type, and code-free privacy-safe Client CVs.",
  },
];
