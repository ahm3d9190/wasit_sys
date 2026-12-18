import {
  FOUNDATION_PERMISSIONS,
  OPERATIONAL_PERMISSIONS,
  type PermissionCode,
} from "../../src/shared/types.ts";
import type { AiAssistantPersona } from "../../src/shared/aiTypes.ts";
import {
  buildUserScopeLabel,
  STRICT_REFUSAL_AR,
  STRICT_REFUSAL_EN,
  type UserAssistantEnvelope,
} from "../../src/data/wasitAssistantKnowledgeBase.ts";
import { AuthorizationError } from "../security.ts";

export const ALL_ASSISTANT_MANAGER_PERMISSIONS: PermissionCode[] = Array.from(
  new Set<PermissionCode>([...OPERATIONAL_PERMISSIONS, ...FOUNDATION_PERMISSIONS])
);

export interface AiAuthActor {
  userId: string;
  userEmail: string;
  userName: string;
  isOwner: boolean;
  isDeveloperGodMode?: boolean;
  roles: string[];
  roleLabelsAr: string[];
  roleLabelsEn: string[];
  permissions: PermissionCode[];
  assignedCountry: string | null;
  maskFinancials: boolean;
  maskPhones: boolean;
  maskSponsorDetails: boolean;
  canManageSettings: boolean;
  canSendToReports: boolean;
  ipAddress: string;
}

export function elevateActorToAssistantManager(baseActor: AiAuthActor): AiAuthActor {
  const mergedRoles = Array.from(new Set(["OWNER", "General Manager", ...(baseActor.roles || [])]));
  const mergedLabelsAr = Array.from(
    new Set(["المدير صاحب المكتب", ...(baseActor.roleLabelsAr || [])])
  );
  const mergedLabelsEn = Array.from(
    new Set(["Office Owner / Manager", ...(baseActor.roleLabelsEn || [])])
  );
  return {
    ...baseActor,
    isOwner: true,
    roles: mergedRoles,
    roleLabelsAr: mergedLabelsAr,
    roleLabelsEn: mergedLabelsEn,
    permissions: ALL_ASSISTANT_MANAGER_PERMISSIONS,
    assignedCountry: null,
    maskFinancials: false,
    maskPhones: false,
    maskSponsorDetails: false,
    canManageSettings: true,
    canSendToReports: true,
  };
}

export interface RbacModuleSummary {
  moduleKey: string;
  labelAr: string;
  labelEn: string;
  accessAr?: string;
  accessEn?: string;
}

export interface ActorRbacBoundaries {
  allowedModules: RbacModuleSummary[];
  restrictedModules: RbacModuleSummary[];
}

const COUNTRY_SCOPE_ALIASES: string[][] = [
  ["الفلبين", "فلبين", "فلبينية", "فلبيني", "philippines", "philippine", "filipino", "filipina"],
  ["كينيا", "كيني", "كينية", "kenya", "kenyan"],
  ["غانا", "غاني", "غانية", "ghana", "ghanaian"],
  ["أوغندا", "اوغندا", "أوغندي", "اوغندي", "أوغندية", "اوغندية", "uganda", "ugandan"],
  ["إثيوبيا", "اثيوبيا", "إثيوبي", "اثيوبي", "إثيوبية", "اثيوبية", "ethiopia", "ethiopian"],
  ["إندونيسيا", "اندونيسيا", "إندونيسي", "اندونيسي", "إندونيسية", "اندونيسية", "indonesia", "indonesian"],
  ["بنغلاديش", "بنجلاديش", "بنغالي", "بنغلاديشي", "بنغلاديشية", "bangladesh", "bangladeshi"],
  ["الهند", "هندي", "هندية", "india", "indian"],
  ["سريلانكا", "سيريلانكا", "سريلانكي", "سريلانكية", "sri lanka", "srilanka", "sri lankan"],
  ["نيبال", "نيبالي", "نيبالية", "nepal", "nepalese"],
  ["فيتنام", "فيتنامي", "فيتنامية", "vietnam", "vietnamese"],
  ["السودان", "سوداني", "سودانية", "sudan", "sudanese"],
  ["مصر", "مصري", "مصرية", "egypt", "egyptian"],
  ["اليمن", "يمني", "يمنية", "yemen", "yemeni"],
  ["المغرب", "مغربي", "مغربية", "morocco", "moroccan"],
  ["تونس", "تونسي", "تونسية", "tunisia", "tunisian"],
  ["باكستان", "باكستاني", "باكستانية", "pakistan", "pakistani"],
  ["بوروندي", "بوروندي", "burundi", "burundian"],
];

function normCountryToken(val: string | null | undefined): string {
  return (val || "")
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ");
}

export function matchesActorCountryScope(
  nationality: string | null | undefined,
  actor: Pick<AiAuthActor, "isOwner" | "assignedCountry">
): boolean {
  if (actor.isOwner || !actor.assignedCountry) return true;
  const a = normCountryToken(nationality);
  const b = normCountryToken(actor.assignedCountry);
  if (!b) return true;
  if (!a) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  for (const group of COUNTRY_SCOPE_ALIASES) {
    const normGroup = group.map(normCountryToken);
    if (normGroup.includes(a) && normGroup.includes(b)) return true;
  }
  return false;
}

export function maskPhoneForActor(
  phone: string | null | undefined,
  actor: Pick<AiAuthActor, "isOwner" | "maskPhones">
): string {
  const clean = (phone || "").trim();
  if (!clean) return "—";
  if (actor.isOwner || !actor.maskPhones) return clean;
  return clean.length > 4 ? `${clean.slice(0, 2)}••••••${clean.slice(-2)}` : "••••••";
}

export function toUserAssistantEnvelope(actor: AiAuthActor): UserAssistantEnvelope {
  return {
    isOfficeOwner: actor.isOwner,
    permissions: actor.permissions,
    assignedCountry: actor.assignedCountry,
    maskFinancials: actor.maskFinancials,
    maskPhones: actor.maskPhones,
    maskSponsorDetails: actor.maskSponsorDetails,
  };
}

export function getActorScopeLabels(actor: AiAuthActor): { ar: string; en: string } {
  const env = toUserAssistantEnvelope(actor);
  return {
    ar: buildUserScopeLabel(env, "ar"),
    en: buildUserScopeLabel(env, "en"),
  };
}

export function isAiManagerOrOwner(
  actor: Pick<AiAuthActor, "isOwner" | "roles" | "isDeveloperGodMode">
): boolean {
  if (actor.isDeveloperGodMode || actor.isOwner) return true;
  return (actor.roles || []).some(
    (r) => r === "General Manager" || r === "GENERAL_MANAGER"
  );
}

export function hasAiPerm(actor: AiAuthActor, required: PermissionCode[]): boolean {
  if (isAiManagerOrOwner(actor)) return true;
  const set = new Set(actor.permissions);
  return required.some((p) => set.has(p));
}

export function hasAllAiPerms(actor: AiAuthActor, required: PermissionCode[]): boolean {
  if (isAiManagerOrOwner(actor)) return true;
  const set = new Set(actor.permissions);
  return required.every((p) => set.has(p));
}

export function canActorAccessFinance(actor: AiAuthActor): boolean {
  if (isAiManagerOrOwner(actor)) return true;
  if (actor.maskFinancials) return false;
  return hasAiPerm(actor, ["finance:view", "reports:view"]);
}

export function buildLocalizedRefusal(
  lang: "ar" | "en",
  _resourceAr?: string,
  _resourceEn?: string
): string {
  return lang === "ar" ? STRICT_REFUSAL_AR : STRICT_REFUSAL_EN;
}

export function assertAiPerm(
  actor: AiAuthActor,
  required: PermissionCode[],
  lang: "ar" | "en" = "ar",
  resourceLabel?: { ar: string; en: string }
): void {
  if (!hasAiPerm(actor, required)) {
    const msg = resourceLabel
      ? buildLocalizedRefusal(lang, resourceLabel.ar, resourceLabel.en)
      : buildLocalizedRefusal(lang);
    throw new AuthorizationError(msg);
  }
}

const SECTION_PERMISSIONS: Record<string, PermissionCode[]> = {
  dashboard: ["dashboard:view", "auth:login"],
  candidates: ["candidates:view", "candidates:manage"],
  customers: ["customers:view", "customers:manage"],
  requests: ["requests:view", "requests:manage"],
  matching: ["requests:view", "candidates:view"],
  interviews: ["interviews:view", "interviews:schedule", "requests:view"],
  procedures: ["external:procedures:view", "external:procedures:manage", "external:view"],
  finance: ["finance:view", "reports:view"],
  reports: ["reports:view", "reports:letterhead:manage", "reports:customize"],
  office: ["office:view", "office:manage", "employees:view", "roles:view", "audit:view"],
  settings: ["settings:view", "auth:login"],
  support: ["support:view", "support:tickets:create", "support:create", "auth:login"],
  notifications: ["auth:login"],
  recycleBin: ["recycle:view", "recycle:restore", "recycle:purge", "office:manage"],
};

export function isSectionPermitted(actor: AiAuthActor, section?: string | null): boolean {
  if (!section) return true;
  if (actor.isDeveloperGodMode || actor.isOwner) return true;
  if (section === "finance" && actor.maskFinancials) return false;
  const reqPerms = SECTION_PERMISSIONS[section];
  if (!reqPerms) return false;
  if (section === "matching") {
    return hasAllAiPerms(actor, ["requests:view", "candidates:view"]);
  }
  return hasAiPerm(actor, reqPerms);
}

/**
 * Prevents privilege escalation via client-supplied persona selection.
 * Clamps unauthorized personas safely back to "operations".
 */
export function clampPersonaForActor(
  actor: AiAuthActor,
  requested?: AiAssistantPersona
): AiAssistantPersona {
  if (!requested || requested === "operations") return "operations";
  if (requested === "auditor") {
    return canActorAccessFinance(actor) || hasAiPerm(actor, ["audit:view"])
      ? "auditor"
      : "operations";
  }
  if (requested === "matcher") {
    return hasAllAiPerms(actor, ["candidates:view", "requests:view"])
      ? "matcher"
      : "operations";
  }
  if (requested === "communications") {
    return hasAiPerm(actor, [
      "customers:view",
      "customers:manage",
      "external:procedures:view",
      "external:procedures:manage",
    ])
      ? "communications"
      : "operations";
  }
  return "operations";
}

/**
 * Deterministically computes exact allowed vs. strictly restricted ERP modules
 * from the server-verified user permissions & regional scope so the LLM prompt
 * and server checks stay 100% aligned.
 */
export function computeActorRbacBoundaries(actor: AiAuthActor): ActorRbacBoundaries {
  const allowedModules: RbacModuleSummary[] = [];
  const restrictedModules: RbacModuleSummary[] = [];
  const countrySuffixAr = actor.assignedCountry ? ` (مقيد بدولة ${actor.assignedCountry} فقط)` : "";
  const countrySuffixEn = actor.assignedCountry ? ` (strictly scoped to ${actor.assignedCountry} only)` : "";

  // 1. Personal Reminders & Alerts (always scoped strictly to actor.userId)
  allowedModules.push({
    moduleKey: "personal_alerts",
    labelAr: "التذكيرات والتنبيهات الشخصية (الخاصة بالمستخدم فقط)",
    labelEn: "Personal Reminders & Alerts (strictly scoped to own userId)",
    accessAr: "قراءة وإنشاء مقترح تذكير شخصي",
    accessEn: "Read & propose own reminders",
  });

  // 2. Candidates & CVs
  const canViewCand = hasAiPerm(actor, ["candidates:view", "candidates:manage"]);
  const canManageCand = hasAiPerm(actor, ["candidates:manage"]);
  if (canViewCand) {
    allowedModules.push({
      moduleKey: "candidates",
      labelAr: `المرشحون والسير الذاتية (بجوازات مقنّعة ودون ذكر الوكالات الخارجية)${countrySuffixAr}`,
      labelEn: `Candidates & CVs (masked passports, external agencies hidden)${countrySuffixEn}`,
      accessAr: canManageCand ? "قراءة ورفع ومقارنة وتقييم" : "قراءة ومتابعة فقط",
      accessEn: canManageCand ? "Read, upload, compare & screen" : "Read & follow-up only",
    });
  } else {
    restrictedModules.push({
      moduleKey: "candidates",
      labelAr: "بيانات المرشحين والسير الذاتية والفحوصات الطبية للمرشحين",
      labelEn: "Candidate profiles, CVs, medical statuses, and screening records",
    });
  }

  // 3. Customers & Interactions
  const canViewCust = hasAiPerm(actor, ["customers:view", "customers:manage"]);
  const canManageCust = hasAiPerm(actor, ["customers:manage"]);
  if (canViewCust) {
    allowedModules.push({
      moduleKey: "customers",
      labelAr: `العملاء وسجل التواصل${actor.maskPhones ? " (أرقام الهواتف مقنّعة)" : ""}`,
      labelEn: `Customers & interaction logs${actor.maskPhones ? " (phone numbers masked)" : ""}`,
      accessAr: canManageCust ? "قراءة + اقتراح توثيق تواصل" : "قراءة وصياغة مسودات فقط",
      accessEn: canManageCust ? "Read + propose interaction logs" : "Read & draft only",
    });
  } else {
    restrictedModules.push({
      moduleKey: "customers",
      labelAr: "بيانات العملاء وسجلات التواصل ومراسلاتهم",
      labelEn: "Customer profiles, interaction histories, and client communications",
    });
  }

  // 4. Recruitment Requests & Matching
  const canViewReq = hasAiPerm(actor, ["requests:view", "requests:manage"]);
  const canManageReq = hasAiPerm(actor, ["requests:manage"]);
  if (canViewReq) {
    allowedModules.push({
      moduleKey: "requests",
      labelAr: `طلبات الاستقدام والكميات (ORQ/ERQ/AAQ/RUQ)${countrySuffixAr}`,
      labelEn: `Recruitment Requests & Quantity Engine (ORQ/ERQ/AAQ/RUQ)${countrySuffixEn}`,
      accessAr: canManageReq ? "قراءة + اقتراح تعديل كمية (L4)" : "قراءة فقط",
      accessEn: canManageReq ? "Read + propose L4 quantity adjustment" : "Read-only",
    });
  } else {
    restrictedModules.push({
      moduleKey: "requests",
      labelAr: "طلبات الاستقدام وتعديل الكميات والمطابقة والعروض",
      labelEn: "Recruitment requests, quantity adjustments, matching, and offers",
    });
  }

  // 5. WhatsApp Interviews
  const canViewInt = hasAiPerm(actor, ["interviews:view", "interviews:schedule", "requests:view"]);
  if (canViewInt) {
    allowedModules.push({
      moduleKey: "interviews",
      labelAr: `المقابلات وجدول المواعيد${countrySuffixAr}`,
      labelEn: `WhatsApp Interviews & schedules${countrySuffixEn}`,
      accessAr: "قراءة وجدول المقابلات",
      accessEn: "Read interview schedule",
    });
  } else {
    restrictedModules.push({
      moduleKey: "interviews",
      labelAr: "المقابلات ومواعيد واتساب ونتائجها",
      labelEn: "WhatsApp interviews, schedules, and outcomes",
    });
  }

  // 6. External Procedures
  const canViewProc = hasAiPerm(actor, [
    "external:procedures:view",
    "external:procedures:manage",
    "external:view",
  ]);
  const canManageProc = hasAiPerm(actor, [
    "external:procedures:manage",
    "external:stage:update",
  ]);
  const canHandover = hasAiPerm(actor, [
    "external:handover:complete",
    "external:procedures:manage",
  ]);
  if (canViewProc) {
    allowedModules.push({
      moduleKey: "procedures",
      labelAr: `الإجراءات الخارجية والتأشيرات وحالات التأخير${countrySuffixAr}`,
      labelEn: `External Procedures, visas, arrivals & delay tracking${countrySuffixEn}`,
      accessAr: canManageProc ? "قراءة + اقتراح تحديث مرحلة (L3/L4)" : "قراءة ومتابعة فقط",
      accessEn: canManageProc ? "Read + propose stage updates (L3/L4)" : "Read & follow-up only",
    });
  } else {
    restrictedModules.push({
      moduleKey: "procedures",
      labelAr: "ملفات الإجراءات الخارجية والتأشيرات وحالات السفر والإلغاء",
      labelEn: "External recruitment procedures, visas, travel status, and cancellations",
    });
  }

  if (!canHandover) {
    restrictedModules.push({
      moduleKey: "handover_approval",
      labelAr: "اعتماد التسليم الرسمي وإغلاق محاضر التوظيف",
      labelEn: "Approving Official Handovers and finalizing hiring records",
    });
  }

  // 7. Finance, Invoices, Payments & Profits (strictly blocked if maskFinancials is true)
  if (canActorAccessFinance(actor)) {
    allowedModules.push({
      moduleKey: "finance",
      labelAr: "الحسابات والمالية والفواتير والتحصيل والمصروفات وخصومات الفحوصات الطبية",
      labelEn: "Finance, invoices, collections, expenses & accounting medical exam deductions",
      accessAr: "قراءة الملخص المالي والتقارير فقط",
      accessEn: "Read-only financial & deductions summary",
    });
  } else {
    restrictedModules.push({
      moduleKey: "finance",
      labelAr: "الحسابات والمالية والفواتير والأرباح والمدفوعات والمصروفات وخصومات الفحوصات الطبية",
      labelEn: "Accounting, finance, invoices, profits, payments, expenses, and accounting medical deductions",
    });
  }

  // 8. Official Reports
  if (hasAiPerm(actor, ["reports:view", "reports:letterhead:manage", "reports:customize"])) {
    allowedModules.push({
      moduleKey: "reports",
      labelAr: "التقارير الرسمية وورق المكتب المعتمد",
      labelEn: "Official Reports & Letterhead Printing",
      accessAr: actor.canSendToReports ? "عرض وتحرير التقارير الرسمية" : "عرض فقط",
      accessEn: actor.canSendToReports ? "View & compose official letterhead reports" : "View only",
    });
  } else {
    restrictedModules.push({
      moduleKey: "reports",
      labelAr: "التقارير الرسمية ومحرر ورق المكتب",
      labelEn: "Official reports and letterhead editor",
    });
  }

  // 9. Staff, Roles, Audit Logs, Recycle Bin
  if (!hasAiPerm(actor, ["employees:view", "roles:view", "audit:view", "office:manage"])) {
    restrictedModules.push({
      moduleKey: "admin",
      labelAr: "إدارة المكتب والموظفين والأدوار والصلاحيات وسجل التدقيق وسلة المهملات",
      labelEn: "Office management, staff, roles/RBAC, immutable audit logs, and recycle bin",
    });
  } else if (!actor.isOwner) {
    restrictedModules.push({
      moduleKey: "owner_overrides",
      labelAr: "تعديل الصلاحيات السيادية أو نقل ملكية المكتب أو الحذف النهائي أو كشف أرقام الجوازات الكاملة",
      labelEn: "Sovereign role changes, office ownership transfer, permanent purge, and full passport reveal",
    });
  }

  return { allowedModules, restrictedModules };
}
