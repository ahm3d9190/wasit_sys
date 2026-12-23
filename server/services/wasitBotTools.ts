import crypto from "crypto";
import { allocateNextCodeNumber, getStore, saveStore, appendAuditLog } from "../store.ts";
import { isProfessionMatch } from "../../src/shared/referenceCatalog.ts";
import { calculateFinanceTaxSummary } from "../../src/shared/taxCalculator.ts";
import { normalizeArabicNlu } from "../../src/shared/arabicNluDictionary.ts";
import {
  assertAiPerm,
  canActorAccessFinance,
  hasAiPerm,
  isAiManagerOrOwner,
  matchesActorCountryScope,
  type AiAuthActor,
} from "../ai/rbacPolicy.ts";
import { executeAiTool } from "../ai/toolsEngine.ts";
import type { AiActionProposal, AiRichCard, AiToolTrace } from "../../src/shared/aiTypes.ts";
import { listBotMemoryNotes, saveBotMemoryNote } from "./wasitBotMemory.ts";
import { computeEmployeeAccountabilityMetrics, scanWatchdogFindings } from "./watchdogService.ts";
import { sendWhatsAppMessage } from "../whatsapp/whatsappManager.ts";
import { emitDomainEvent } from "./wasitEventEngine.ts";
import { normalizeToE164 } from "../security.ts";
import { assertBulkDeleteSafety, assertNotProtectedRecord } from "../core/security/protectedRecords.ts";
import { registerBotUndoSnapshot } from "./wasitBotActionRegistry.ts";
import type { PermissionCode, RecycleBinEntityType } from "../../src/shared/types.ts";

function enforcePerm(actor: AiAuthActor, required: PermissionCode[]): void {
  if (actor.isDeveloperGodMode === true) return;
  assertAiPerm(actor, required);
}

export type BotToolMutationClass =
  | "READ_ONLY"
  | "BUSINESS_MUTATION"
  | "EXTERNAL_SIDE_EFFECT"
  | "FINANCIAL_MUTATION"
  | "ADMINISTRATIVE_ACTION";

export const BOT_TOOL_HANDLER_CLASSIFICATION: Record<string, { classification: BotToolMutationClass; emitsDomainEvent: boolean }> = {
  query_system_data: { classification: "READ_ONLY", emitsDomainEvent: false },
  match_candidates_for_request: { classification: "READ_ONLY", emitsDomainEvent: false },
  get_customer_360: { classification: "READ_ONLY", emitsDomainEvent: false },
  get_candidate_details: { classification: "READ_ONLY", emitsDomainEvent: false },
  list_procedures: { classification: "READ_ONLY", emitsDomainEvent: false },
  list_interviews: { classification: "READ_ONLY", emitsDomainEvent: false },
  list_overdue_invoices: { classification: "READ_ONLY", emitsDomainEvent: false },
  get_employee_discipline_scores: { classification: "READ_ONLY", emitsDomainEvent: false },
  list_recycle_bin: { classification: "READ_ONLY", emitsDomainEvent: false },
  query_audit_logs: { classification: "READ_ONLY", emitsDomainEvent: false },
  find_candidate_alternatives: { classification: "READ_ONLY", emitsDomainEvent: false },
  list_employees_and_workload: { classification: "READ_ONLY", emitsDomainEvent: false },
  save_taught_memory: { classification: "ADMINISTRATIVE_ACTION", emitsDomainEvent: true },
  toggle_system_freeze: { classification: "ADMINISTRATIVE_ACTION", emitsDomainEvent: true },
  add_whatsapp_internal_note: { classification: "BUSINESS_MUTATION", emitsDomainEvent: true },
  send_whatsapp_message: { classification: "EXTERNAL_SIDE_EFFECT", emitsDomainEvent: true },
  schedule_whatsapp_message: { classification: "EXTERNAL_SIDE_EFFECT", emitsDomainEvent: true },
  execute_customer_crud: { classification: "BUSINESS_MUTATION", emitsDomainEvent: true },
  execute_candidate_crud: { classification: "BUSINESS_MUTATION", emitsDomainEvent: true },
  execute_request_crud: { classification: "BUSINESS_MUTATION", emitsDomainEvent: true },
  execute_interview_crud: { classification: "BUSINESS_MUTATION", emitsDomainEvent: true },
  execute_procedure_crud: { classification: "BUSINESS_MUTATION", emitsDomainEvent: true },
  execute_finance_crud: { classification: "FINANCIAL_MUTATION", emitsDomainEvent: true },
  execute_reminder_or_task: { classification: "BUSINESS_MUTATION", emitsDomainEvent: true },
  create_followup_task: { classification: "BUSINESS_MUTATION", emitsDomainEvent: true },
  send_staff_notification: { classification: "BUSINESS_MUTATION", emitsDomainEvent: true },
  send_in_app_notification: { classification: "BUSINESS_MUTATION", emitsDomainEvent: true },
  restore_from_recycle_bin: { classification: "ADMINISTRATIVE_ACTION", emitsDomainEvent: true },
  analyze_operations_kpis: { classification: "READ_ONLY", emitsDomainEvent: false },
};

export interface BotToolMeta {
  name: string;
  module:
    | "customers"
    | "candidates"
    | "requests"
    | "interviews"
    | "procedures"
    | "finance"
    | "whatsapp"
    | "office"
    | "analytics"
    | "memory";
  riskLevel: 0 | 1 | 2;
  requiredPerms: string[];
  descriptionAr: string;
}

export const WASIT_BOT_TOOL_CATALOG: BotToolMeta[] = [
  // Analytics & Dynamic Query
  { name: "query_system_data", module: "analytics", riskLevel: 0, requiredPerms: [], descriptionAr: "محرك الاستعلام والتحليل الديناميكي المعتمد على الصلاحيات" },
  { name: "analyze_operations_kpis", module: "analytics", riskLevel: 0, requiredPerms: [], descriptionAr: "تحليل مؤشرات الأداء التشغيلية الشاملة عبر كافة الوحدات" },
  // Customers (7)
  { name: "search_customers", module: "customers", riskLevel: 0, requiredPerms: ["customers:view"], descriptionAr: "البحث في ملفات العملاء" },
  { name: "get_customer_360", module: "customers", riskLevel: 0, requiredPerms: ["customers:view"], descriptionAr: "عرض ملف العميل الشامل 360" },
  { name: "create_customer", module: "customers", riskLevel: 1, requiredPerms: ["customers:manage"], descriptionAr: "إنشاء عميل جديد" },
  { name: "update_customer", module: "customers", riskLevel: 1, requiredPerms: ["customers:manage"], descriptionAr: "تحديث بيانات عميل" },
  { name: "archive_customer", module: "customers", riskLevel: 2, requiredPerms: ["customers:manage"], descriptionAr: "أرشفة ملف عميل" },
  { name: "add_customer_note", module: "customers", riskLevel: 1, requiredPerms: ["customers:manage"], descriptionAr: "إضافة ملاحظة متابعة للعميل" },
  { name: "get_customer_statement", module: "customers", riskLevel: 0, requiredPerms: ["finance:statement:view", "finance:view"], descriptionAr: "جلب كشف حساب العميل" },
  // Candidates (7)
  { name: "search_candidates", module: "candidates", riskLevel: 0, requiredPerms: ["candidates:view"], descriptionAr: "البحث في ملفات المرشحين" },
  { name: "get_candidate_details", module: "candidates", riskLevel: 0, requiredPerms: ["candidates:view"], descriptionAr: "عرض تفاصيل المرشح" },
  { name: "create_candidate", module: "candidates", riskLevel: 1, requiredPerms: ["candidates:manage"], descriptionAr: "إضافة مرشح جديد" },
  { name: "update_candidate", module: "candidates", riskLevel: 1, requiredPerms: ["candidates:manage"], descriptionAr: "تحديث بيانات مرشح" },
  { name: "archive_candidate", module: "candidates", riskLevel: 2, requiredPerms: ["candidates:manage"], descriptionAr: "أرشفة مرشح" },
  { name: "match_candidates_for_request", module: "candidates", riskLevel: 0, requiredPerms: ["candidates:view", "requests:view"], descriptionAr: "ترشيح مطابقين للطلب عبر isProfessionMatch" },
  { name: "find_candidate_alternatives", module: "candidates", riskLevel: 0, requiredPerms: ["candidates:view"], descriptionAr: "إيجاد بدائل متاحين بنفس المهنة" },
  // Requests & Matching (7)
  { name: "search_requests", module: "requests", riskLevel: 0, requiredPerms: ["requests:view"], descriptionAr: "البحث في طلبات الاستقدام" },
  { name: "create_request", module: "requests", riskLevel: 1, requiredPerms: ["requests:manage"], descriptionAr: "إنشاء طلب استقدام" },
  { name: "update_request", module: "requests", riskLevel: 1, requiredPerms: ["requests:manage"], descriptionAr: "تحديث طلب استقدام" },
  { name: "close_or_reopen_request", module: "requests", riskLevel: 2, requiredPerms: ["requests:manage"], descriptionAr: "إغلاق أو إعادة فتح طلب" },
  { name: "create_matching_offer", module: "requests", riskLevel: 1, requiredPerms: ["requests:manage"], descriptionAr: "إنشاء عرض ترشيح لطلب" },
  { name: "update_offer_status", module: "requests", riskLevel: 1, requiredPerms: ["requests:manage"], descriptionAr: "تحديث حالة عرض مطابقة" },
  { name: "rescue_stalled_request", module: "requests", riskLevel: 1, requiredPerms: ["requests:manage"], descriptionAr: "إنقاذ طلب متوقف وإعادة فتحه للمطابقة" },
  // Interviews (5)
  { name: "list_interviews", module: "interviews", riskLevel: 0, requiredPerms: ["interviews:view"], descriptionAr: "عرض جدول المقابلات" },
  { name: "schedule_interview", module: "interviews", riskLevel: 1, requiredPerms: ["interviews:schedule"], descriptionAr: "جدولة مقابلة" },
  { name: "reschedule_interview", module: "interviews", riskLevel: 1, requiredPerms: ["interviews:reschedule"], descriptionAr: "إعادة جدولة مقابلة" },
  { name: "cancel_interview", module: "interviews", riskLevel: 2, requiredPerms: ["interviews:cancel"], descriptionAr: "إلغاء مقابلة مع تسجيل السبب" },
  { name: "record_interview_result", module: "interviews", riskLevel: 1, requiredPerms: ["interviews:outcome:record"], descriptionAr: "تسجيل نتيجة مقابلة" },
  // External Procedures (5)
  { name: "list_procedures", module: "procedures", riskLevel: 0, requiredPerms: ["external:procedures:view", "external:view"], descriptionAr: "عرض الإجراءات الخارجية" },
  { name: "advance_procedure_stage", module: "procedures", riskLevel: 2, requiredPerms: ["external:stage:update", "external:procedures:manage"], descriptionAr: "تحديث مرحلة إجراء خارجي" },
  { name: "update_procedure_details", module: "procedures", riskLevel: 1, requiredPerms: ["external:records:edit", "external:procedures:manage"], descriptionAr: "تحديث تفاصيل إجراء خارجي" },
  { name: "run_musaned_check", module: "procedures", riskLevel: 0, requiredPerms: ["external:procedures:view", "external:view"], descriptionAr: "فحص حالة مساند للإجراء" },
  { name: "assign_delegate", module: "procedures", riskLevel: 1, requiredPerms: ["external:procedures:manage"], descriptionAr: "إسناد مندوب للإجراء الخارجي" },
  // Finance (9)
  { name: "create_quote", module: "finance", riskLevel: 2, requiredPerms: ["finance:quote:create"], descriptionAr: "إنشاء عرض سعر مالي" },
  { name: "update_quote", module: "finance", riskLevel: 2, requiredPerms: ["finance:quote:create"], descriptionAr: "تحديث عرض سعر" },
  { name: "convert_quote_to_invoice", module: "finance", riskLevel: 2, requiredPerms: ["finance:invoice:create"], descriptionAr: "تحويل عرض سعر إلى فاتورة" },
  { name: "create_invoice", module: "finance", riskLevel: 2, requiredPerms: ["finance:invoice:create"], descriptionAr: "إنشاء فاتورة ضريبية 15%" },
  { name: "record_payment", module: "finance", riskLevel: 2, requiredPerms: ["finance:payment:record"], descriptionAr: "تسجيل دفعة مالية" },
  { name: "record_expense", module: "finance", riskLevel: 2, requiredPerms: ["finance:expense:record"], descriptionAr: "تسجيل مصروف تشغيلي" },
  { name: "reverse_financial_entry", module: "finance", riskLevel: 2, requiredPerms: ["finance:reversal:create"], descriptionAr: "إصدار قيد عكسي معتمد" },
  { name: "get_financial_summary", module: "finance", riskLevel: 0, requiredPerms: ["finance:view"], descriptionAr: "جلب الملخص المالي التشغيلي" },
  { name: "list_overdue_invoices", module: "finance", riskLevel: 0, requiredPerms: ["finance:view"], descriptionAr: "عرض الفواتير المتأخرة" },
  // WhatsApp Ops (9)
  { name: "search_whatsapp_chats", module: "whatsapp", riskLevel: 0, requiredPerms: ["customers:view", "interviews:view"], descriptionAr: "البحث في محادثات واتساب" },
  { name: "read_whatsapp_messages", module: "whatsapp", riskLevel: 0, requiredPerms: ["customers:view", "interviews:view"], descriptionAr: "قراءة رسائل محادثة واتساب" },
  { name: "send_whatsapp_message", module: "whatsapp", riskLevel: 2, requiredPerms: ["customers:manage", "interviews:view"], descriptionAr: "إرسال رسالة واتساب" },
  { name: "send_whatsapp_document", module: "whatsapp", riskLevel: 2, requiredPerms: ["customers:manage", "finance:view"], descriptionAr: "إرسال مستند PDF عبر واتساب" },
  { name: "schedule_whatsapp_message", module: "whatsapp", riskLevel: 2, requiredPerms: ["customers:manage"], descriptionAr: "جدولة رسالة واتساب" },
  { name: "manage_whatsapp_chat", module: "whatsapp", riskLevel: 1, requiredPerms: ["customers:manage"], descriptionAr: "تثبيت/كتم/أرشفة محادثة واتساب" },
  { name: "add_whatsapp_internal_note", module: "whatsapp", riskLevel: 1, requiredPerms: ["customers:view"], descriptionAr: "إضافة ملاحظة داخلية على المحادثة" },
  { name: "create_followup_task", module: "whatsapp", riskLevel: 1, requiredPerms: ["customers:view", "requests:view"], descriptionAr: "إنشاء مهمة متابعة" },
  { name: "record_payment_promise", module: "whatsapp", riskLevel: 1, requiredPerms: ["finance:view", "customers:view"], descriptionAr: "تسجيل وعد سداد للعميل" },
  // Office, Governance & Memory (13)
  { name: "list_employees_and_workload", module: "office", riskLevel: 0, requiredPerms: ["employees:view"], descriptionAr: "عرض الموظفين وأعباء العمل" },
  { name: "create_employee", module: "office", riskLevel: 2, requiredPerms: ["employees:create"], descriptionAr: "إنشاء حساب موظف" },
  { name: "update_employee_role_or_status", module: "office", riskLevel: 2, requiredPerms: ["roles:assign", "employees:status:update"], descriptionAr: "تعديل دور أو حالة موظف" },
  { name: "reassign_task_or_record", module: "office", riskLevel: 1, requiredPerms: ["requests:manage"], descriptionAr: "إعادة إسناد طلب أو مهمة لموظف" },
  { name: "get_employee_discipline_scores", module: "office", riskLevel: 0, requiredPerms: ["logs:employee_tasks:view", "audit:view"], descriptionAr: "عرض مؤشرات انضباط وأداء الموظفين" },
  { name: "send_in_app_notification", module: "office", riskLevel: 1, requiredPerms: ["office:view"], descriptionAr: "إرسال إشعار داخلي" },
  { name: "query_audit_logs", module: "office", riskLevel: 0, requiredPerms: ["audit:view"], descriptionAr: "استعراض سجل التدقيق الأمني" },
  { name: "list_recycle_bin", module: "office", riskLevel: 0, requiredPerms: ["recycle:view"], descriptionAr: "عرض سلة المهملات" },
  { name: "restore_from_recycle_bin", module: "office", riskLevel: 2, requiredPerms: ["recycle:restore"], descriptionAr: "استعادة سجل من سلة المهملات" },
  { name: "export_report_file", module: "office", riskLevel: 1, requiredPerms: ["reports:export"], descriptionAr: "تصدير ملف تقرير Excel/PDF" },
  { name: "toggle_system_freeze", module: "office", riskLevel: 2, requiredPerms: ["office:manage"], descriptionAr: "تجميد/فك تجميد النظام (حصري للمالك)" },
  { name: "undo_bot_action", module: "office", riskLevel: 2, requiredPerms: ["office:manage"], descriptionAr: "التراجع عن إجراء منفذ عبر المساعد" },
  { name: "navigate_and_focus_ui", module: "office", riskLevel: 0, requiredPerms: [], descriptionAr: "توجيه الواجهة وفتح السجل المستهدف" },
  { name: "save_taught_memory", module: "memory", riskLevel: 1, requiredPerms: [], descriptionAr: "حفظ قاعدة أو تفضيل تشغيلي في الذاكرة الدلالية" },
];

export function getAuthorizedBotToolsForActor(actor: AiAuthActor): BotToolMeta[] {
  if (actor.isOwner || actor.isDeveloperGodMode === true || isAiManagerOrOwner(actor)) {
    return [...WASIT_BOT_TOOL_CATALOG];
  }
  return WASIT_BOT_TOOL_CATALOG.filter((tool) => {
    if (tool.requiredPerms.length === 0) return true;
    return hasAiPerm(actor, tool.requiredPerms as PermissionCode[]);
  });
}

export interface DynamicQueryParams {
  domain: "requests" | "candidates" | "customers" | "procedures" | "interviews" | "finance" | "employees" | "watchdog";
  operation?: "list" | "count" | "sum" | "group_by" | "rank" | "bottlenecks";
  country?: string;
  profession?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  stalledDays?: number;
  limit?: number;
}

/**
 * Universal Permission-Scoped Dynamic Query & Analytics Engine (`query_system_data`)
 * Strictly parameterized, RBAC + countryScope enforced, zero arbitrary SQL.
 */
export function executeDynamicSystemQuery(actor: AiAuthActor, params: DynamicQueryParams) {
  const store = getStore();
  const limit = Math.min(Math.max(Number(params.limit) || 20, 1), 50);
  const op = params.operation || "list";

  if (params.domain === "finance") {
    if (!canActorAccessFinance(actor)) {
      return { allowed: false, errorAr: "ليس لديك صلاحية الوصول للبيانات المالية.", records: [] };
    }
    const invoices = (store.invoices || []).filter((inv) => {
      if (params.status && inv.status !== params.status) return false;
      if (params.dateFrom && inv.createdAt < params.dateFrom) return false;
      if (params.dateTo && inv.createdAt > params.dateTo) return false;
      return true;
    });
    const expenses = (store.expenses || []).filter((exp) => {
      if (params.dateFrom && exp.createdAt < params.dateFrom) return false;
      if (params.dateTo && exp.createdAt > params.dateTo) return false;
      return true;
    });
    const totalInvoicedSar = invoices.reduce((s, i) => s + (i.totalAmountSar || 0), 0);
    const totalPaidSar = invoices.reduce((s, i) => s + (i.paidAmountSar || 0), 0);
    const totalExpensesSar = expenses.reduce((s, e) => s + (e.amountSar || 0), 0);
    const overdue = invoices.filter(
      (i) => Math.max(0, (i.totalAmountSar || 0) - (i.paidAmountSar || 0)) > 0 && i.status !== "VOIDED"
    );
    const sampleCalc = calculateFinanceTaxSummary(
      [{ id: "check", amount: totalInvoicedSar, note: "check" }],
      "ADD_VAT",
      false,
      0.15
    );

    return {
      allowed: true,
      domain: "finance",
      summary: {
        invoicesCount: invoices.length,
        overdueInvoicesCount: overdue.length,
        totalInvoicedSar,
        totalPaidSar,
        outstandingReceivablesSar: overdue.reduce(
          (s, i) => s + Math.max(0, (i.totalAmountSar || 0) - (i.paidAmountSar || 0)),
          0
        ),
        totalExpensesSar,
        netOperationalSurplusSar: totalPaidSar - totalExpensesSar,
        vatRateApplied: 0.15,
        vatPreviewSar: sampleCalc.vatAmount,
      },
      evidenceCodes: overdue.slice(0, limit).map((i) => ({
        code: i.code,
        remainingSar: Math.max(0, (i.totalAmountSar || 0) - (i.paidAmountSar || 0)),
        status: i.status,
      })),
    };
  }

  if (params.domain === "procedures") {
    assertAiPerm(actor, ["external:procedures:view", "external:view"]);
    const procs = (store.procedures || [])
      .map((p) => {
        const cand = (store.candidates || []).find((c) => c.id === p.candidateId);
        return { proc: p, country: cand?.nationality || "" };
      })
      .filter(({ proc: p, country }) => {
        if (!matchesActorCountryScope(country, actor)) return false;
        if (params.country && normalizeArabicNlu(country) !== normalizeArabicNlu(params.country)) return false;
        if (params.status && p.stage !== params.status) return false;
        return true;
      });
    if (op === "rank" || op === "bottlenecks") {
      const byDelegate = new Map<string, { delegateId: string; total: number; delayed: number; codes: string[] }>();
      const now = Date.now();
      for (const { proc: p } of procs) {
        if (["HANDED_OVER", "CANCELLED", "FILE_CANCELLED"].includes(p.stage)) continue;
        const hrs = (now - new Date(p.updatedAt).getTime()) / 3_600_000;
        const delId = p.representativeUserId || "unassigned";
        const entry = byDelegate.get(delId) || {
          delegateId: delId,
          total: 0,
          delayed: 0,
          codes: [] as string[],
        };
        entry.total += 1;
        if (hrs > 48) {
          entry.delayed += 1;
          entry.codes.push(p.code);
        }
        byDelegate.set(delId, entry);
      }
      const ranked = Array.from(byDelegate.values())
        .sort((a, b) => b.delayed - a.delayed)
        .slice(0, limit)
        .map((r) => {
          const u = store.users.find((x) => x.id === r.delegateId);
          return { delegateName: u?.fullName || r.delegateId, ...r, codes: r.codes.slice(0, 5) };
        });
      return { allowed: true, domain: "procedures", operation: op, ranked };
    }
    return {
      allowed: true,
      domain: "procedures",
      count: procs.length,
      records: procs.slice(0, limit).map(({ proc: p, country }) => ({
        code: p.code,
        country,
        stage: p.stage,
        updatedAt: p.updatedAt,
      })),
    };
  }

  if (params.domain === "requests") {
    assertAiPerm(actor, ["requests:view"]);
    const stalledCutoff = params.stalledDays ? Date.now() - params.stalledDays * 86_400_000 : null;
    const reqs = (store.requests || []).filter((r) => {
      if (params.status && r.status !== params.status) return false;
      if (stalledCutoff && new Date(r.updatedAt).getTime() > stalledCutoff) return false;
      return true;
    });
    if (op === "group_by") {
      const byProf = new Map<string, number>();
      for (const r of reqs) {
        for (const li of r.lineItems || []) {
          byProf.set(li.profession, (byProf.get(li.profession) || 0) + (li.quantities?.erq || 1));
        }
      }
      return {
        allowed: true,
        domain: "requests",
        groupedByProfession: Array.from(byProf.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, limit)
          .map(([profession, requestedQty]) => ({ profession, requestedQty })),
      };
    }
    return {
      allowed: true,
      domain: "requests",
      count: reqs.length,
      records: reqs.slice(0, limit).map((r) => ({
        code: r.code,
        status: r.status,
        updatedAt: r.updatedAt,
        professions: (r.lineItems || []).map((li) => li.profession),
      })),
    };
  }

  if (params.domain === "candidates") {
    assertAiPerm(actor, ["candidates:view"]);
    const cands = (store.candidates || []).filter((c) => {
      if (!matchesActorCountryScope(c.nationality, actor)) return false;
      if (params.status && c.status !== params.status) return false;
      if (params.profession && !isProfessionMatch(c.profession, params.profession)) return false;
      return true;
    });
    return {
      allowed: true,
      domain: "candidates",
      count: cands.length,
      records: cands.slice(0, limit).map((c) => ({
        code: c.code,
        fullName: c.fullName,
        profession: c.profession,
        nationality: c.nationality,
        status: c.status,
      })),
    };
  }

  if (params.domain === "employees") {
    assertAiPerm(actor, ["employees:view", "logs:employee_tasks:view", "audit:view"]);
    const metrics = computeEmployeeAccountabilityMetrics();
    return {
      allowed: true,
      domain: "employees",
      summary: metrics.employees.slice(0, limit),
    };
  }

  if (params.domain === "watchdog") {
    return {
      allowed: true,
      domain: "watchdog",
      findings: scanWatchdogFindings().slice(0, limit),
    };
  }

  assertAiPerm(actor, ["customers:view"]);
  const customers = (store.customers || []).slice(0, limit);
  return {
    allowed: true,
    domain: "customers",
    count: store.customers.length,
    records: customers.map((c) => ({
      code: c.code,
      fullName: c.fullName,
      city: c.city,
    })),
  };
}

/**
 * Executes any tool in the unified WASIT Bot Tool Registry with strict RBAC & idempotency.
 */
export async function dispatchWasitBotTool(
  toolName: string,
  args: Record<string, unknown>,
  ctx: {
    actor: AiAuthActor;
    threadId: string;
    messageId: string;
    language: "ar" | "en";
    richCards: AiRichCard[];
    proposals: AiActionProposal[];
    traces: AiToolTrace[];
    idempotencyKey?: string;
  }
): Promise<Record<string, unknown>> {
  const store = getStore();
  if (
    ctx.actor.isDeveloperGodMode !== true &&
    store.office?.settings?.systemFrozen &&
    toolName !== "toggle_system_freeze" &&
    !toolName.startsWith("query") &&
    !toolName.startsWith("search") &&
    !toolName.startsWith("list") &&
    !toolName.startsWith("get") &&
    !toolName.startsWith("analyze")
  ) {
    return { ok: false, errorAr: "النظام في حالة تجميد حالياً — تم إيقاف عمليات التعديل." };
  }

  if (toolName === "query_system_data") {
    return executeDynamicSystemQuery(ctx.actor, args as unknown as DynamicQueryParams);
  }

  if (toolName === "match_candidates_for_request") {
    return executeAiTool("recommend_candidates_for_request", args, ctx);
  }

  if (toolName === "get_customer_360") {
    return executeAiTool("search_customers", args, ctx);
  }

  if (toolName === "get_candidate_details") {
    return executeAiTool("get_candidate_summary", args, ctx);
  }

  if (toolName === "list_procedures") {
    return executeAiTool("list_procedures_status", args, ctx);
  }

  if (toolName === "list_interviews") {
    return executeAiTool("get_interviews_schedule", args, ctx);
  }

  if (toolName === "list_overdue_invoices") {
    return executeDynamicSystemQuery(ctx.actor, { domain: "finance", operation: "list" });
  }

  if (toolName === "get_employee_discipline_scores") {
    return executeDynamicSystemQuery(ctx.actor, { domain: "employees" });
  }

  if (toolName === "save_taught_memory") {
    const content = String(args.content || "").trim();
    if (!content) return { ok: false, errorAr: "النص المراد حفظه فارغ." };
    const note = saveBotMemoryNote({
      userId: ctx.actor.userId,
      scope: args.scope === "OFFICE_POLICY" && ctx.actor.isOwner ? "OFFICE_POLICY" : "USER",
      factType: "OPERATIONAL_PREFERENCE",
      content,
    });
    emitDomainEvent({
      eventType: "BOT_MEMORY_TAUGHT",
      domain: "APPROVALS_OFFICE",
      entityType: "bot_memory_note",
      entityId: note.id,
      actorUserId: ctx.actor.userId,
      countryScope: ctx.actor.assignedCountry || null,
      dedupKey: ctx.idempotencyKey ? `bot-mem:${ctx.idempotencyKey}` : `bot-mem:${note.id}`,
      payload: { scope: note.scope, actorRole: ctx.actor.roles[0] || "USER", source: "wasitBotTools" },
    });
    return { ok: true, note };
  }

  if (toolName === "toggle_system_freeze") {
    if (!ctx.actor.isOwner) {
      return { ok: false, errorAr: "تجميد النظام حصري لمالك المكتب فقط." };
    }
    const nextFreeze = Boolean(args.frozen);
    if (store.office?.settings) {
      store.office.settings.systemFrozen = nextFreeze;
    }
    appendAuditLog({
      actorUserId: ctx.actor.userId,
      action: nextFreeze ? "SYSTEM_FROZEN_BY_BOT" : "SYSTEM_UNFROZEN_BY_BOT",
      entityName: "Office",
      entityId: store.office.id,
      ipAddress: "bot-engine",
      newValues: { systemFrozen: nextFreeze, reason: args.reason || null },
    });
    saveStore();
    emitDomainEvent({
      eventType: "SYSTEM_FREEZE_TOGGLED",
      domain: "APPROVALS_OFFICE",
      entityType: "Office",
      entityId: store.office.id,
      actorUserId: ctx.actor.userId,
      allowWhenFrozen: true,
      dedupKey: ctx.idempotencyKey ? `sys-freeze:${ctx.idempotencyKey}` : undefined,
      payload: { systemFrozen: nextFreeze, reason: args.reason || null, actorRole: ctx.actor.roles[0] || "OWNER", source: "wasitBotTools" },
    });
    return { ok: true, systemFrozen: nextFreeze };
  }

  if (toolName === "list_recycle_bin") {
    assertAiPerm(ctx.actor, ["recycle:view"]);
    return {
      ok: true,
      count: (store.recycleBin || []).length,
      items: (store.recycleBin || []).slice(0, 20).map((r) => ({
        id: r.id,
        entityType: r.entityType,
        displayLabel: r.displayTitle,
        deletedAt: r.deletedAt,
      })),
    };
  }

  if (toolName === "query_audit_logs") {
    assertAiPerm(ctx.actor, ["audit:view"]);
    return {
      ok: true,
      logs: (store.auditLogs || []).slice(-20).reverse().map((l) => ({
        seq: l.sequenceNumber,
        action: l.action,
        entityName: l.entityName,
        actorName: l.actorName,
        createdAt: l.createdAt,
      })),
    };
  }

  if (toolName === "find_candidate_alternatives") {
    assertAiPerm(ctx.actor, ["candidates:view"]);
    const prof = String(args.profession || "").trim();
    const matches = (store.candidates || []).filter(
      (c) =>
        !c.rejectedAt &&
        !c.isHidden &&
        c.status === "AVAILABLE_FOR_MATCHING" &&
        matchesActorCountryScope(c.nationality, ctx.actor) &&
        (!prof || isProfessionMatch(c.profession, prof))
    );
    return {
      ok: true,
      count: matches.length,
      candidates: matches.slice(0, 10).map((c) => ({
        code: c.code,
        fullName: c.fullName,
        profession: c.profession,
        nationality: c.nationality,
      })),
    };
  }

  if (toolName === "list_employees_and_workload") {
    assertAiPerm(ctx.actor, ["employees:view"]);
    return {
      ok: true,
      employees: (store.users || []).map((u) => ({
        id: u.id,
        fullName: u.fullName,
        status: u.status,
        delegateCountry: u.delegateCountry || null,
      })),
    };
  }

  if (toolName === "add_whatsapp_internal_note") {
    assertAiPerm(ctx.actor, ["customers:view"]);
    const chatId = String(args.chatId || "").trim();
    const noteText = String(args.text || "").trim();
    if (!chatId || !noteText) return { ok: false, errorAr: "معرف المحادثة أو نص الملاحظة مفقود." };
    if (!Array.isArray(store.whatsappInternalNotes)) store.whatsappInternalNotes = [];
    const note = {
      id: crypto.randomUUID(),
      chatId,
      authorUserId: ctx.actor.userId,
      authorName: ctx.actor.userName,
      body: noteText,
      createdAt: new Date().toISOString(),
    };
    store.whatsappInternalNotes.unshift(note);
    saveStore();
    emitDomainEvent({
      eventType: "WHATSAPP_INTERNAL_NOTE_ADDED",
      domain: "WHATSAPP",
      entityType: "whatsapp_internal_note",
      entityId: note.id,
      actorUserId: ctx.actor.userId,
      countryScope: ctx.actor.assignedCountry || null,
      dedupKey: ctx.idempotencyKey ? `wa-note:${ctx.idempotencyKey}` : `wa-note:${note.id}`,
      payload: { chatId, actorRole: ctx.actor.roles[0] || "USER", source: "wasitBotTools" },
    });
    return { ok: true, note };
  }

  if (toolName === "send_whatsapp_message") {
    enforcePerm(ctx.actor, ["customers:manage"]);
    const rawPhone = String(args.phone || "").trim();
    const chatId = String(args.chatId || "").trim() || undefined;
    const text = String(args.text || "").trim();
    if ((!rawPhone && !chatId) || !text) {
      return { ok: false, errorCode: "INVALID_ARGS", errorAr: "رقم الجوال/المحادثة ونص الرسالة مطلوبان." };
    }
    const phone = rawPhone ? (normalizeToE164(rawPhone) || rawPhone).replace(/^\+/, "") : undefined;
    if (ctx.actor.isDeveloperGodMode !== true && phone) {
      const matchedCust = (store.customers || []).find((c) => c.phone && c.phone.replace(/\D/g, "").endsWith(phone.slice(-9)));
      if (matchedCust && matchedCust.consentNotifications === false) {
        return { ok: false, errorCode: "OPTED_OUT", errorAr: "العميل ألغى اشتراكه في رسائل واتساب (Opt-Out)." };
      }
    }
    const res = await sendWhatsAppMessage({
      chatId,
      phone,
      text,
      senderName: ctx.actor.userName || "مساعد وسيط",
      idempotencyKey: ctx.idempotencyKey,
      enforceQuietHours: true,
      initiatingEvent: "AI_BOT_TOOL",
      responsibleActorId: ctx.actor.userId,
    });
    return {
      ok: true,
      messageId: res.message.id,
      waMessageId: res.message.waMessageId || null,
      deliveryState: res.message.deliveryState || "ACCEPTED",
      transportMode: res.message.transportMode || "LIVE_BAILEYS",
      chatId: res.chat.id,
    };
  }

  if (toolName === "schedule_whatsapp_message") {
    assertAiPerm(ctx.actor, ["customers:manage"]);
    const rawPhone = String(args.phone || "").trim();
    const text = String(args.text || "").trim();
    const scheduledAt = String(args.scheduledAt || "").trim();
    if (!rawPhone || !text || !scheduledAt) {
      return { ok: false, errorCode: "INVALID_ARGS", errorAr: "رقم الجوال ونص الرسالة وموعد الإرسال مطلوبون." };
    }
    const phone = (normalizeToE164(rawPhone) || rawPhone).replace(/^\+/, "");
    const acc = (store.whatsappAccounts || []).find((a) => a.status === "CONNECTED") || (store.whatsappAccounts || [])[0];
    const sched = {
      id: `sched-${crypto.randomUUID().slice(0, 10)}`,
      accountId: acc?.id || "default",
      chatId: String(args.chatId || `pending-${phone}`),
      jid: `${phone}@s.whatsapp.net`,
      phone,
      text,
      attachment: null,
      scheduledAt,
      status: "PENDING" as const,
      retryCount: 0,
      maxRetries: 2,
      initiatingEvent: "AI_BOT_SCHEDULE",
      createdByUserId: ctx.actor.userId,
      createdAt: new Date().toISOString(),
    };
    if (!Array.isArray(store.whatsappScheduledMessages)) store.whatsappScheduledMessages = [];
    store.whatsappScheduledMessages.push(sched);
    saveStore();
    emitDomainEvent({
      eventType: "WHATSAPP_MESSAGE_SCHEDULED",
      domain: "WHATSAPP",
      entityType: "whatsapp_scheduled_message",
      entityId: sched.id,
      actorUserId: ctx.actor.userId,
      countryScope: ctx.actor.assignedCountry || null,
      dedupKey: ctx.idempotencyKey ? `wa-sched:${ctx.idempotencyKey}` : `wa-sched:${sched.id}`,
      payload: { scheduledAt, chatId: sched.chatId, actorRole: ctx.actor.roles[0] || "USER", source: "wasitBotTools" },
    });
    return { ok: true, scheduledId: sched.id, status: sched.status, scheduledAt };
  }

  if (toolName === "execute_customer_crud") {
    const action = String(args.action || "").toUpperCase();
    enforcePerm(ctx.actor, [action === "READ" ? "customers:view" : "customers:manage"]);
    const nowIso = new Date().toISOString();
    if (action === "READ") {
      const ref = String(args.customerRef || args.query || "").trim().toLowerCase();
      const list = (store.customers || []).filter(
        (c) => !ref || c.id.toLowerCase() === ref || c.code.toLowerCase() === ref || c.phone.includes(ref) || c.fullName.toLowerCase().includes(ref)
      );
      return {
        ok: true,
        action: "READ",
        count: list.length,
        customers: list.slice(0, 20).map((c) => ({
          id: c.id,
          code: c.code,
          fullName: c.fullName,
          phone: ctx.actor.maskPhones && ctx.actor.isDeveloperGodMode !== true ? "***" + c.phone.slice(-4) : c.phone,
          city: c.city,
        })),
      };
    }
    if (action === "CREATE") {
      const fullName = String(args.fullName || "").trim();
      const phone = String(args.phone || "").trim();
      if (!fullName || !phone) {
        return { ok: false, errorCode: "INVALID_ARGS", errorAr: "اسم العميل ورقم الجوال مطلوبان للإضافة." };
      }
      const seq = await allocateNextCodeNumber("customer");
      const code = `CUS-${new Date().getFullYear()}-${String(seq).padStart(4, "0")}`;
      const newCust = {
        id: `cust-${crypto.randomUUID().slice(0, 10)}`,
        code,
        customerType: "INDIVIDUAL" as const,
        fullName,
        companyName: null,
        nationalIdOrIqama: args.nationalId ? String(args.nationalId).trim() : null,
        crNumber: null,
        phone,
        secondaryPhone: null,
        email: null,
        city: args.city ? String(args.city).trim() : "الرياض",
        address: null,
        consentNotifications: true,
        interactions: args.notes
          ? [{ id: `int-${Date.now()}`, type: "NOTE" as const, summary: String(args.notes).trim(), createdAt: nowIso, createdByUserId: ctx.actor.userId }]
          : [],
        createdAt: nowIso,
      } as unknown as (typeof store.customers)[number];
      store.customers.unshift(newCust);
      appendAuditLog({
        actorUserId: ctx.actor.userId,
        action: "BOT_CUSTOMER_CREATED",
        entityName: "Customer",
        entityId: newCust.id,
        ipAddress: ctx.actor.ipAddress,
        newValues: { code, fullName },
      });
      saveStore();
      emitDomainEvent({
        eventType: "CUSTOMER_CREATED",
        domain: "CUSTOMER",
        entityType: "customer",
        entityId: newCust.id,
        actorUserId: ctx.actor.userId,
        dedupKey: `bot-cust-create:${newCust.id}`,
        payload: { code, source: "wasitBotTools" },
      });
      return { ok: true, action: "CREATE", customer: { id: newCust.id, code, fullName, phone } };
    }
    const ref = String(args.customerRef || "").trim().toLowerCase();
    const targetIdx = store.customers.findIndex(
      (c) => c.id.toLowerCase() === ref || c.code.toLowerCase() === ref || c.phone.includes(ref) || c.fullName.toLowerCase().includes(ref)
    );
    if (targetIdx === -1) return { ok: false, errorCode: "NOT_FOUND", errorAr: "لم يتم العثور على العميل المطلوب." };
    const target = store.customers[targetIdx];
    assertNotProtectedRecord(store, { id: target.id, code: target.code }, "تعديل أو حذف العميل");
    if (action === "UPDATE") {
      const beforeState = { ...target };
      const beforeHash = crypto.createHash("sha256").update(JSON.stringify(beforeState)).digest("hex").slice(0, 16);
      if (args.fullName) target.fullName = String(args.fullName).trim();
      if (args.phone) target.phone = String(args.phone).trim();
      if (args.city) target.city = String(args.city).trim();
      if (args.notes !== undefined) {
        target.interactions = target.interactions || [];
        target.interactions.unshift({
          id: `int-${Date.now()}`,
          note: String(args.notes).trim(),
          channel: "AI_BOT",
          actorUserId: ctx.actor.userId,
          createdAt: nowIso,
        });
      }
      const afterHash = crypto.createHash("sha256").update(JSON.stringify(target)).digest("hex").slice(0, 16);
      const snap = registerBotUndoSnapshot({
        toolName,
        entityType: "CUSTOMER",
        entityId: target.id,
        beforeVersionHash: beforeHash,
        afterVersionHash: afterHash,
        beforeState: beforeState as unknown as Record<string, unknown>,
        createdBy: ctx.actor.userId,
      });
      appendAuditLog({
        actorUserId: ctx.actor.userId,
        action: "BOT_CUSTOMER_UPDATED",
        entityName: "Customer",
        entityId: target.id,
        ipAddress: ctx.actor.ipAddress,
        newValues: { code: target.code },
      });
      saveStore();
      return { ok: true, action: "UPDATE", code: target.code, fullName: target.fullName, undoId: snap.undoId };
    }
    if (action === "DELETE") {
      assertBulkDeleteSafety(args);
      const beforeHash = crypto.createHash("sha256").update(JSON.stringify(target)).digest("hex").slice(0, 16);
      store.customers.splice(targetIdx, 1);
      const rbId = `rb-${crypto.randomUUID().slice(0, 10)}`;
      store.recycleBin.unshift({
        id: rbId,
        entityType: "CUSTOMER",
        entityId: target.id,
        displayTitle: target.fullName,
        displaySubtitle: `${target.code} — ${target.phone}`,
        deletionReason: String(args.reason || "حذف عبر المساعد الذكي"),
        deletedByUserId: ctx.actor.userId,
        deletedByName: ctx.actor.userName,
        deletedAt: nowIso,
        payload: target as unknown as Record<string, unknown>,
      });
      const snap = registerBotUndoSnapshot({
        toolName,
        entityType: "CUSTOMER",
        entityId: target.id,
        beforeVersionHash: beforeHash,
        afterVersionHash: `DELETED:${rbId}`,
        beforeState: target as unknown as Record<string, unknown>,
        createdBy: ctx.actor.userId,
      });
      appendAuditLog({
        actorUserId: ctx.actor.userId,
        action: "BOT_CUSTOMER_SOFT_DELETED",
        entityName: "Customer",
        entityId: target.id,
        ipAddress: ctx.actor.ipAddress,
        newValues: { code: target.code },
      });
      saveStore();
      return { ok: true, action: "DELETE", movedToRecycleBin: true, recycleId: rbId, code: target.code, undoId: snap.undoId };
    }
    return { ok: false, errorCode: "INVALID_ACTION", errorAr: "الإجراء غير معروف." };
  }

  if (toolName === "execute_candidate_crud") {
    const action = String(args.action || "").toUpperCase();
    enforcePerm(ctx.actor, [action === "READ" ? "candidates:view" : "candidates:manage"]);
    const nowIso = new Date().toISOString();
    if (action === "READ") {
      const ref = String(args.candidateRef || args.query || "").trim().toLowerCase();
      const list = (store.candidates || []).filter(
        (c) =>
          (ctx.actor.isDeveloperGodMode === true || matchesActorCountryScope(c.nationality, ctx.actor)) &&
          (!ref || c.id.toLowerCase() === ref || c.code.toLowerCase() === ref || c.fullName.toLowerCase().includes(ref))
      );
      return {
        ok: true,
        action: "READ",
        count: list.length,
        candidates: list.slice(0, 20).map((c) => ({
          id: c.id,
          code: c.code,
          fullName: c.fullName,
          nationality: c.nationality,
          profession: c.profession,
          status: c.status,
        })),
      };
    }
    if (action === "CREATE") {
      const fullName = String(args.fullName || "").trim();
      const nationality = String(args.nationality || "").trim();
      const profession = String(args.profession || "").trim();
      if (!fullName || !nationality || !profession) {
        return { ok: false, errorCode: "INVALID_ARGS", errorAr: "اسم المرشح والجنسية والمهنة مطلوبون." };
      }
      if (ctx.actor.isDeveloperGodMode !== true && !matchesActorCountryScope(nationality, ctx.actor)) {
        return { ok: false, errorCode: "COUNTRY_SCOPE_DENIED", errorAr: "لا يمكنك إضافة مرشح خارج نطاق الدولة المصرح لك." };
      }
      const seq = await allocateNextCodeNumber("candidate");
      const code = `CND-${new Date().getFullYear()}-${String(seq).padStart(4, "0")}`;
      const cand = {
        id: `cand-${crypto.randomUUID().slice(0, 10)}`,
        code,
        fullName,
        nationality,
        profession,
        status: (String(args.status || "AVAILABLE").toUpperCase()) as (typeof store.candidates)[number]["status"],
        expectedSalarySar: typeof args.salarySar === "number" ? args.salarySar : 1200,
        createdAt: nowIso,
        updatedAt: nowIso,
      } as unknown as (typeof store.candidates)[number];
      store.candidates.unshift(cand);
      appendAuditLog({
        actorUserId: ctx.actor.userId,
        action: "BOT_CANDIDATE_CREATED",
        entityName: "Candidate",
        entityId: cand.id,
        ipAddress: ctx.actor.ipAddress,
        newValues: { code, nationality, profession },
      });
      saveStore();
      return { ok: true, action: "CREATE", candidate: { id: cand.id, code, fullName, nationality, profession } };
    }
    const ref = String(args.candidateRef || "").trim().toLowerCase();
    const targetIdx = store.candidates.findIndex(
      (c) => c.id.toLowerCase() === ref || c.code.toLowerCase() === ref || c.fullName.toLowerCase().includes(ref)
    );
    if (targetIdx === -1) return { ok: false, errorCode: "NOT_FOUND", errorAr: "لم يتم العثور على المرشح." };
    const target = store.candidates[targetIdx];
    if (ctx.actor.isDeveloperGodMode !== true && !matchesActorCountryScope(target.nationality, ctx.actor)) {
      return { ok: false, errorCode: "COUNTRY_SCOPE_DENIED", errorAr: "هذا المرشح خارج نطاق الدولة المصرح لحسابك." };
    }
    assertNotProtectedRecord(
      store,
      { id: target.id, code: target.code, row: target as unknown as Record<string, unknown> },
      "تعديل أو حذف المرشح"
    );
    if (action === "UPDATE") {
      const beforeState = { ...target };
      const beforeHash = crypto.createHash("sha256").update(JSON.stringify(beforeState)).digest("hex").slice(0, 16);
      if (args.fullName) target.fullName = String(args.fullName).trim();
      if (args.profession) target.profession = String(args.profession).trim();
      if (args.status) target.status = String(args.status).toUpperCase() as typeof target.status;
      if (typeof args.salarySar === "number") target.expectedSalarySar = args.salarySar;
      target.updatedAt = nowIso;
      const afterHash = crypto.createHash("sha256").update(JSON.stringify(target)).digest("hex").slice(0, 16);
      const snap = registerBotUndoSnapshot({
        toolName,
        entityType: "CANDIDATE",
        entityId: target.id,
        beforeVersionHash: beforeHash,
        afterVersionHash: afterHash,
        beforeState: beforeState as unknown as Record<string, unknown>,
        createdBy: ctx.actor.userId,
      });
      appendAuditLog({
        actorUserId: ctx.actor.userId,
        action: "BOT_CANDIDATE_UPDATED",
        entityName: "Candidate",
        entityId: target.id,
        ipAddress: ctx.actor.ipAddress,
        newValues: { code: target.code, status: target.status },
      });
      saveStore();
      return { ok: true, action: "UPDATE", code: target.code, status: target.status, undoId: snap.undoId };
    }
    if (action === "DELETE") {
      assertBulkDeleteSafety(args);
      const beforeHash = crypto.createHash("sha256").update(JSON.stringify(target)).digest("hex").slice(0, 16);
      store.candidates.splice(targetIdx, 1);
      const rbId = `rb-${crypto.randomUUID().slice(0, 10)}`;
      store.recycleBin.unshift({
        id: rbId,
        entityType: "CANDIDATE",
        entityId: target.id,
        displayTitle: target.fullName,
        displaySubtitle: `${target.code} — ${target.nationality} — ${target.profession}`,
        countryHint: target.nationality,
        deletionReason: String(args.reason || "حذف عبر المساعد الذكي"),
        deletedByUserId: ctx.actor.userId,
        deletedByName: ctx.actor.userName,
        deletedAt: nowIso,
        payload: target as unknown as Record<string, unknown>,
      });
      const snap = registerBotUndoSnapshot({
        toolName,
        entityType: "CANDIDATE",
        entityId: target.id,
        beforeVersionHash: beforeHash,
        afterVersionHash: `DELETED:${rbId}`,
        beforeState: target as unknown as Record<string, unknown>,
        createdBy: ctx.actor.userId,
      });
      appendAuditLog({
        actorUserId: ctx.actor.userId,
        action: "BOT_CANDIDATE_SOFT_DELETED",
        entityName: "Candidate",
        entityId: target.id,
        ipAddress: ctx.actor.ipAddress,
        newValues: { code: target.code },
      });
      saveStore();
      return { ok: true, action: "DELETE", movedToRecycleBin: true, recycleId: rbId, code: target.code, undoId: snap.undoId };
    }
    return { ok: false, errorCode: "INVALID_ACTION", errorAr: "الإجراء غير معروف." };
  }

  if (toolName === "execute_request_crud") {
    const action = String(args.action || "").toUpperCase();
    enforcePerm(ctx.actor, [action === "READ" ? "requests:view" : "requests:manage"]);
    const nowIso = new Date().toISOString();
    if (action === "READ") {
      const ref = String(args.requestRef || args.query || "").trim().toLowerCase();
      const list = (store.requests || []).filter(
        (r) => !ref || r.id.toLowerCase() === ref || r.code.toLowerCase() === ref
      );
      return {
        ok: true,
        action: "READ",
        count: list.length,
        requests: list.slice(0, 20).map((r) => ({ id: r.id, code: r.code, status: r.status, customerId: r.customerId })),
      };
    }
    if (action === "CREATE") {
      const custRef = String(args.customerRef || "").trim().toLowerCase();
      const cust = store.customers.find(
        (c) => c.id.toLowerCase() === custRef || c.code.toLowerCase() === custRef || c.fullName.toLowerCase().includes(custRef)
      );
      const profession = String(args.profession || "عاملة منزلية").trim();
      const qty = Math.max(1, Number(args.quantity) || 1);
      const seq = await allocateNextCodeNumber("request");
      const code = `REQ-${new Date().getFullYear()}-${String(seq).padStart(4, "0")}`;
      const reqObj = {
        id: `req-${crypto.randomUUID().slice(0, 10)}`,
        code,
        customerId: cust?.id || "",
        customerName: cust?.fullName || String(args.customerRef || "عميل"),
        status: "OPEN",
        lineItems: [
          {
            id: `li-${crypto.randomUUID().slice(0, 8)}`,
            profession,
            preferredNationality: args.nationality ? String(args.nationality).trim() : undefined,
            quantities: { erq: qty, matched: 0, interviewed: 0, contracted: 0, arrived: 0 },
          },
        ],
        notes: args.notes ? String(args.notes).trim() : undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      } as unknown as (typeof store.requests)[number];
      store.requests.unshift(reqObj);
      appendAuditLog({
        actorUserId: ctx.actor.userId,
        action: "BOT_REQUEST_CREATED",
        entityName: "RecruitmentRequest",
        entityId: reqObj.id,
        ipAddress: ctx.actor.ipAddress,
        newValues: { code, profession, qty },
      });
      saveStore();
      return { ok: true, action: "CREATE", request: { id: reqObj.id, code, profession, qty } };
    }
    const ref = String(args.requestRef || "").trim().toLowerCase();
    const targetIdx = store.requests.findIndex(
      (r) => r.id.toLowerCase() === ref || r.code.toLowerCase() === ref
    );
    if (targetIdx === -1) return { ok: false, errorCode: "NOT_FOUND", errorAr: "لم يتم العثور على الطلب." };
    const target = store.requests[targetIdx];
    assertNotProtectedRecord(
      store,
      { id: target.id, code: target.code, customerId: target.customerId },
      "تعديل أو حذف الطلب"
    );
    if (action === "UPDATE") {
      if (args.status) target.status = String(args.status).toUpperCase() as typeof target.status;
      if (args.notes !== undefined) target.notes = String(args.notes).trim();
      target.updatedAt = nowIso;
      appendAuditLog({
        actorUserId: ctx.actor.userId,
        action: "BOT_REQUEST_UPDATED",
        entityName: "RecruitmentRequest",
        entityId: target.id,
        ipAddress: ctx.actor.ipAddress,
        newValues: { code: target.code, status: target.status },
      });
      saveStore();
      return { ok: true, action: "UPDATE", code: target.code, status: target.status };
    }
    if (action === "DELETE") {
      assertBulkDeleteSafety(args);
      store.requests.splice(targetIdx, 1);
      const rbId = `rb-${crypto.randomUUID().slice(0, 10)}`;
      store.recycleBin.unshift({
        id: rbId,
        entityType: "REQUEST",
        entityId: target.id,
        displayTitle: target.code,
        displaySubtitle: `طلب استقدام (${target.status})`,
        deletionReason: String(args.reason || "حذف عبر المساعد الذكي"),
        deletedByUserId: ctx.actor.userId,
        deletedByName: ctx.actor.userName,
        deletedAt: nowIso,
        payload: target as unknown as Record<string, unknown>,
      });
      appendAuditLog({
        actorUserId: ctx.actor.userId,
        action: "BOT_REQUEST_SOFT_DELETED",
        entityName: "RecruitmentRequest",
        entityId: target.id,
        ipAddress: ctx.actor.ipAddress,
        newValues: { code: target.code },
      });
      saveStore();
      return { ok: true, action: "DELETE", movedToRecycleBin: true, recycleId: rbId, code: target.code };
    }
    return { ok: false, errorCode: "INVALID_ACTION", errorAr: "الإجراء غير معروف." };
  }

  if (toolName === "execute_interview_crud") {
    const action = String(args.action || "").toUpperCase();
    enforcePerm(ctx.actor, [action === "READ" ? "interviews:view" : "interviews:schedule"]);
    const nowIso = new Date().toISOString();
    if (action === "READ") {
      const list = (store.interviews || []).slice(0, 20);
      return { ok: true, action: "READ", count: (store.interviews || []).length, interviews: list };
    }
    if (action === "CREATE") {
      const reqRef = String(args.requestRef || "").trim().toLowerCase();
      const candRef = String(args.candidateRef || "").trim().toLowerCase();
      const reqObj = store.requests.find((r) => r.id.toLowerCase() === reqRef || r.code.toLowerCase() === reqRef);
      const candObj = store.candidates.find((c) => c.id.toLowerCase() === candRef || c.code.toLowerCase() === candRef || c.fullName.toLowerCase().includes(candRef));
      if (!reqObj || !candObj) {
        return { ok: false, errorCode: "NOT_FOUND", errorAr: "الطلب أو المرشح غير موجود لجدولة المقابلة." };
      }
      const reqProf = reqObj.lineItems?.[0]?.profession || "";
      if (reqProf && !isProfessionMatch(candObj.profession, reqProf)) {
        return { ok: false, errorCode: "PROFESSION_MISMATCH", errorAr: `تعذر جدولة المقابلة: مهنة المرشح (${candObj.profession}) لا تطابق مهنة الطلب (${reqProf}).` };
      }
      const scheduledAt = String(args.scheduledAt || new Date(Date.now() + 86_400_000).toISOString());
      const inv = {
        id: `int-${crypto.randomUUID().slice(0, 10)}`,
        offerId: "",
        requestId: reqObj.id,
        customerId: reqObj.customerId,
        candidateId: candObj.id,
        coordinatorUserId: ctx.actor.userId,
        attempts: [
          {
            id: `att-${crypto.randomUUID().slice(0, 8)}`,
            attemptNumber: 1,
            scheduledAt,
            mode: "VIDEO",
            outcome: "SCHEDULED",
            notes: args.notes ? String(args.notes).trim() : "",
            updatedAt: nowIso,
          },
        ],
        createdAt: nowIso,
      } as unknown as (typeof store.interviews)[number];
      store.interviews.unshift(inv);
      appendAuditLog({
        actorUserId: ctx.actor.userId,
        action: "BOT_INTERVIEW_CREATED",
        entityName: "Interview",
        entityId: inv.id,
        ipAddress: ctx.actor.ipAddress,
        newValues: { interviewId: inv.id, requestCode: reqObj.code, candidateCode: candObj.code },
      });
      saveStore();
      return { ok: true, action: "CREATE", interview: { id: inv.id, scheduledAt } };
    }
    const ref = String(args.interviewRef || "").trim().toLowerCase();
    const targetIdx = store.interviews.findIndex((i) => i.id.toLowerCase() === ref);
    if (targetIdx === -1) return { ok: false, errorCode: "NOT_FOUND", errorAr: "لم يتم العثور على المقابلة." };
    const target = store.interviews[targetIdx];
    assertNotProtectedRecord(
      store,
      { id: target.id, customerId: target.customerId, requestId: target.requestId },
      "تعديل أو حذف المقابلة"
    );
    if (action === "DELETE") {
      assertBulkDeleteSafety(args);
      store.interviews.splice(targetIdx, 1);
      const rbId = `rb-${crypto.randomUUID().slice(0, 10)}`;
      store.recycleBin.unshift({
        id: rbId,
        entityType: "INTERVIEW" as unknown as RecycleBinEntityType,
        entityId: target.id,
        displayTitle: `مقابلة ${target.id}`,
        displaySubtitle: `طلب ${target.requestId}`,
        deletionReason: String(args.reason || "حذف عبر المساعد الذكي"),
        deletedByUserId: ctx.actor.userId,
        deletedByName: ctx.actor.userName,
        deletedAt: nowIso,
        payload: target as unknown as Record<string, unknown>,
      });
      appendAuditLog({
        actorUserId: ctx.actor.userId,
        action: "BOT_INTERVIEW_SOFT_DELETED",
        entityName: "Interview",
        entityId: target.id,
        ipAddress: ctx.actor.ipAddress,
        newValues: { interviewId: target.id },
      });
      saveStore();
      return { ok: true, action: "DELETE", movedToRecycleBin: true, recycleId: rbId, interviewId: target.id };
    }
    const lastAttempt = target.attempts?.[target.attempts.length - 1];
    if (lastAttempt) {
      if (action === "CANCEL") lastAttempt.status = "CANCELLED" as typeof lastAttempt.status;
      else if (action === "UPDATE") {
        if (args.scheduledAt) lastAttempt.scheduledAt = String(args.scheduledAt);
        if (args.notes !== undefined) lastAttempt.rescheduleReason = String(args.notes).trim();
      }
    }
    appendAuditLog({
      actorUserId: ctx.actor.userId,
      action: `BOT_INTERVIEW_${action}`,
      entityName: "Interview",
      entityId: target.id,
      ipAddress: ctx.actor.ipAddress,
      newValues: { interviewId: target.id },
    });
    saveStore();
    return { ok: true, action, interviewId: target.id };
  }

  if (toolName === "execute_procedure_crud") {
    const action = String(args.action || "").toUpperCase();
    enforcePerm(ctx.actor, [action === "READ" ? "external:procedures:view" : "external:procedures:manage"]);
    const nowIso = new Date().toISOString();
    if (!Array.isArray(store.procedures)) store.procedures = [];
    if (action === "READ") {
      const ref = String(args.procedureRef || args.query || "").trim().toLowerCase();
      const list = store.procedures.filter(
        (p) => !ref || p.id.toLowerCase() === ref || (p.code || "").toLowerCase() === ref || ((p as { candidateName?: string }).candidateName || "").toLowerCase().includes(ref)
      );
      return { ok: true, action: "READ", count: list.length, procedures: list.slice(0, 20) };
    }
    if (action === "CREATE") {
      const procSeq = await allocateNextCodeNumber("procedure");
      const proc = {
        id: `proc-${crypto.randomUUID().slice(0, 10)}`,
        code: `PRC-${new Date().getFullYear()}-${String(procSeq).padStart(4, "0")}`,
        requestId: String(args.requestId || ""),
        candidateId: String(args.candidateId || ""),
        candidateName: String(args.candidateName || "مرشح"),
        customerName: String(args.customerName || "عميل"),
        country: String(args.country || ctx.actor.assignedCountry || "الفلبين"),
        currentStage: String(args.stage || "MUSANED_CONTRACT"),
        status: "IN_PROGRESS",
        notes: args.notes ? String(args.notes).trim() : "",
        createdAt: nowIso,
        updatedAt: nowIso,
      } as unknown as (typeof store.procedures)[number];
      store.procedures.unshift(proc);
      appendAuditLog({
        actorUserId: ctx.actor.userId,
        action: "BOT_PROCEDURE_CREATED",
        entityName: "ExternalProcedure",
        entityId: proc.id,
        ipAddress: ctx.actor.ipAddress,
        newValues: { code: proc.code },
      });
      saveStore();
      return { ok: true, action: "CREATE", procedure: proc };
    }
    const ref = String(args.procedureRef || "").trim().toLowerCase();
    const targetIdx = store.procedures.findIndex((p) => p.id.toLowerCase() === ref || (p.code || "").toLowerCase() === ref);
    if (targetIdx === -1) return { ok: false, errorCode: "NOT_FOUND", errorAr: "لم يتم العثور على الإجراء الخارجي." };
    const target = store.procedures[targetIdx];
    assertNotProtectedRecord(
      store,
      {
        id: target.id,
        code: (target as { code?: string }).code,
        requestId: (target as { requestId?: string }).requestId,
      },
      "تعديل أو حذف الإجراء الخارجي"
    );
    if (action === "UPDATE") {
      if (args.stage) (target as { currentStage?: string }).currentStage = String(args.stage);
      if (args.status) (target as { status?: string }).status = String(args.status);
      if (args.notes !== undefined) (target as { notes?: string }).notes = String(args.notes).trim();
      (target as { updatedAt?: string }).updatedAt = nowIso;
      appendAuditLog({
        actorUserId: ctx.actor.userId,
        action: "BOT_PROCEDURE_UPDATED",
        entityName: "ExternalProcedure",
        entityId: target.id,
        ipAddress: ctx.actor.ipAddress,
        newValues: { id: target.id },
      });
      saveStore();
      return { ok: true, action: "UPDATE", procedureId: target.id };
    }
    if (action === "DELETE") {
      assertBulkDeleteSafety(args);
      store.procedures.splice(targetIdx, 1);
      const rbId = `rb-${crypto.randomUUID().slice(0, 10)}`;
      store.recycleBin.unshift({
        id: rbId,
        entityType: "PROCEDURE" as unknown as RecycleBinEntityType,
        entityId: target.id,
        displayTitle: (target as { code?: string }).code || target.id,
        displaySubtitle: `إجراء خارجي`,
        deletionReason: String(args.reason || "حذف عبر المساعد الذكي"),
        deletedByUserId: ctx.actor.userId,
        deletedByName: ctx.actor.userName,
        deletedAt: nowIso,
        payload: target as unknown as Record<string, unknown>,
      });
      appendAuditLog({
        actorUserId: ctx.actor.userId,
        action: "BOT_PROCEDURE_SOFT_DELETED",
        entityName: "ExternalProcedure",
        entityId: target.id,
        ipAddress: ctx.actor.ipAddress,
        newValues: { id: target.id },
      });
      saveStore();
      return { ok: true, action: "DELETE", movedToRecycleBin: true, recycleId: rbId, procedureId: target.id };
    }
    return { ok: false, errorCode: "INVALID_ACTION", errorAr: "الإجراء غير معروف." };
  }

  if (toolName === "execute_finance_crud") {
    const action = String(args.action || "").toUpperCase();
    const recordType = String(args.recordType || "INVOICE").toUpperCase(); // INVOICE | PAYMENT | EXPENSE
    if (ctx.actor.isDeveloperGodMode !== true && !canActorAccessFinance(ctx.actor)) {
      return { ok: false, errorCode: "FORBIDDEN", errorAr: "غير مصرح لك بالوصول إلى السجلات المالية." };
    }
    enforcePerm(ctx.actor, [action === "READ" ? "finance:view" : "finance:invoice:create"]);
    const nowIso = new Date().toISOString();
    const collectionKey = recordType === "PAYMENT" ? "payments" : recordType === "EXPENSE" ? "expenses" : "invoices";
    const list = (store[collectionKey] || []) as unknown as Array<Record<string, unknown>>;
    if (!Array.isArray(store[collectionKey])) (store as unknown as Record<string, unknown[]>)[collectionKey] = list;

    if (action === "READ") {
      const masked = ctx.actor.maskFinancials && ctx.actor.isDeveloperGodMode !== true;
      return {
        ok: true,
        action: "READ",
        recordType,
        count: list.length,
        records: list.slice(0, 20).map((r) => (masked ? { id: r.id, code: r.code, status: r.status, amount: "***" } : r)),
      };
    }
    if (action === "CREATE") {
      const amount = Number(args.amount || 0);
      if (amount <= 0) return { ok: false, errorCode: "INVALID_ARGS", errorAr: "المبلغ يجب أن يكون أكبر من صفر." };
      const id = `${recordType.toLowerCase().slice(0, 3)}-${crypto.randomUUID().slice(0, 10)}`;
      const counterKey = recordType === "PAYMENT" ? "payment" : recordType === "EXPENSE" ? "expense" : "invoice";
      const finSeq = await allocateNextCodeNumber(counterKey);
      const code = `${recordType.slice(0, 3)}-${new Date().getFullYear()}-${String(finSeq).padStart(4, "0")}`;
      const rec: Record<string, unknown> = {
        id,
        code,
        amount,
        totalSar: amount,
        customerId: args.customerId ? String(args.customerId) : undefined,
        description: String(args.description || args.notes || "قيد مالي عبر المساعد الذكي"),
        status: recordType === "INVOICE" ? "ISSUED" : "RECORDED",
        createdByUserId: ctx.actor.userId,
        createdAt: nowIso,
      };
      list.unshift(rec);
      appendAuditLog({
        actorUserId: ctx.actor.userId,
        action: `BOT_${recordType}_CREATED`,
        entityName: recordType,
        entityId: id,
        ipAddress: ctx.actor.ipAddress,
        newValues: { code, amount },
      });
      saveStore();
      return { ok: true, action: "CREATE", recordType, record: rec };
    }
    const ref = String(args.recordRef || args.targetId || "").trim().toLowerCase();
    const targetIdx = list.findIndex((r) => String(r.id || "").toLowerCase() === ref || String(r.code || "").toLowerCase() === ref);
    if (targetIdx === -1) return { ok: false, errorCode: "NOT_FOUND", errorAr: "لم يتم العثور على السجل المالي." };
    const target = list[targetIdx];
    assertNotProtectedRecord(store, { row: target }, "تعديل أو حذف السجل المالي");
    if (action === "UPDATE") {
      if (args.status) target.status = String(args.status).toUpperCase();
      if (args.description !== undefined) target.description = String(args.description).trim();
      target.updatedAt = nowIso;
      appendAuditLog({
        actorUserId: ctx.actor.userId,
        action: `BOT_${recordType}_UPDATED`,
        entityName: recordType,
        entityId: String(target.id),
        ipAddress: ctx.actor.ipAddress,
        newValues: { status: target.status },
      });
      saveStore();
      return { ok: true, action: "UPDATE", recordType, id: target.id };
    }
    if (action === "DELETE") {
      assertBulkDeleteSafety(args);
      list.splice(targetIdx, 1);
      const rbId = `rb-${crypto.randomUUID().slice(0, 10)}`;
      store.recycleBin.unshift({
        id: rbId,
        entityType: (recordType === "INVOICE" ? "FINANCE_INVOICE" : recordType) as unknown as RecycleBinEntityType,
        entityId: String(target.id),
        displayTitle: String(target.code || target.id),
        displaySubtitle: `سجل مالي (${recordType})`,
        deletionReason: String(args.reason || "حذف عبر المساعد الذكي"),
        deletedByUserId: ctx.actor.userId,
        deletedByName: ctx.actor.userName,
        deletedAt: nowIso,
        payload: target,
      });
      appendAuditLog({
        actorUserId: ctx.actor.userId,
        action: `BOT_${recordType}_SOFT_DELETED`,
        entityName: recordType,
        entityId: String(target.id),
        ipAddress: ctx.actor.ipAddress,
        newValues: { id: target.id },
      });
      saveStore();
      return { ok: true, action: "DELETE", movedToRecycleBin: true, recycleId: rbId, recordType, id: target.id };
    }
    return { ok: false, errorCode: "INVALID_ACTION", errorAr: "الإجراء غير معروف." };
  }

  if (toolName === "execute_reminder_or_task") {
    enforcePerm(ctx.actor, ["auth:login"]);
    const action = String(args.action || "").toUpperCase();
    const nowIso = new Date().toISOString();
    if (action === "CREATE_REMINDER") {
      const rem = {
        id: `rem-${crypto.randomUUID().slice(0, 10)}`,
        userId: String(args.assigneeUserId || ctx.actor.userId),
        title: String(args.title || "تذكير تشغيلي"),
        notes: args.notes ? String(args.notes).trim() : "",
        dueAt: String(args.dueDate || new Date(Date.now() + 86_400_000).toISOString()),
        isCompleted: false,
        createdAt: nowIso,
      };
      if (!Array.isArray(store.reminders)) store.reminders = [];
      store.reminders.unshift(rem as unknown as (typeof store.reminders)[number]);
      saveStore();
      return { ok: true, action, reminder: rem };
    }
    if (action === "COMPLETE_REMINDER" || action === "DELETE_REMINDER") {
      const id = String(args.targetId || "").trim();
      const idx = (store.reminders || []).findIndex((r) => r.id === id);
      if (idx === -1) return { ok: false, errorCode: "NOT_FOUND", errorAr: "لم يتم العثور على التذكير." };
      if (action === "DELETE_REMINDER") {
        store.reminders.splice(idx, 1);
      } else {
        (store.reminders[idx] as { isCompleted?: boolean }).isCompleted = true;
      }
      saveStore();
      return { ok: true, action, targetId: id };
    }
    if (action === "CREATE_BOT_TASK") {
      const assigneeId = String(args.assigneeUserId || ctx.actor.userId);
      const assignee = store.users.find((u) => u.id === assigneeId);
      const task = {
        id: `task-${crypto.randomUUID().slice(0, 10)}`,
        titleAr: String(args.title || "مهمة تشغيلية"),
        descriptionAr: String(args.notes || ""),
        assignedToUserId: assigneeId,
        assignedToName: assignee?.fullName || ctx.actor.userName,
        createdByUserId: ctx.actor.userId,
        createdByName: ctx.actor.userName,
        priority: (String(args.priority || "MEDIUM").toUpperCase()) as "LOW" | "MEDIUM" | "HIGH" | "URGENT",
        status: "PENDING" as const,
        dueAt: args.dueDate ? String(args.dueDate) : new Date(Date.now() + 86_400_000).toISOString(),
        escalated: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      if (!Array.isArray(store.botEmployeeTasks)) store.botEmployeeTasks = [];
      store.botEmployeeTasks.unshift(task as unknown as (typeof store.botEmployeeTasks)[number]);
      saveStore();
      return { ok: true, action, task };
    }
    if (action === "COMPLETE_BOT_TASK" || action === "DELETE_BOT_TASK") {
      const id = String(args.targetId || "").trim();
      const tasksList = store.botEmployeeTasks || [];
      const idx = tasksList.findIndex((t) => t.id === id);
      if (idx === -1) return { ok: false, errorCode: "NOT_FOUND", errorAr: "لم يتم العثور على المهمة." };
      const task = tasksList[idx];
      if (action === "DELETE_BOT_TASK") {
        tasksList.splice(idx, 1);
        const rbId = `rb-${crypto.randomUUID().slice(0, 10)}`;
        store.recycleBin.unshift({
          id: rbId,
          entityType: "BOT_TASK" as unknown as RecycleBinEntityType,
          entityId: task.id,
          displayTitle: task.title,
          displaySubtitle: "مهمة متابعة",
          deletionReason: String(args.reason || "حذف عبر المساعد الذكي"),
          deletedByUserId: ctx.actor.userId,
          deletedByName: ctx.actor.userName,
          deletedAt: nowIso,
          payload: task as unknown as Record<string, unknown>,
        });
        saveStore();
        return { ok: true, action, movedToRecycleBin: true, recycleId: rbId, targetId: id };
      }
      task.status = "COMPLETED";
      task.completedAt = nowIso;
      task.updatedAt = nowIso;
      saveStore();
      return { ok: true, action, targetId: id };
    }
    return { ok: false, errorCode: "INVALID_ACTION", errorAr: "الإجراء غير معروف." };
  }

  if (toolName === "create_followup_task") {
    enforcePerm(ctx.actor, ["auth:login"]);
    const nowIso = new Date().toISOString();
    const assigneeId = String(args.assigneeUserId || ctx.actor.userId);
    const assignee = store.users.find((u) => u.id === assigneeId);
    const task = {
      id: `task-${crypto.randomUUID().slice(0, 10)}`,
      titleAr: String(args.title || args.titleAr || "مهمة متابعة"),
      descriptionAr: String(args.notes || args.description || ""),
      assignedToUserId: assigneeId,
      assignedToName: assignee?.fullName || ctx.actor.userName,
      createdByUserId: ctx.actor.userId,
      createdByName: ctx.actor.userName,
      priority: (String(args.priority || "MEDIUM").toUpperCase()) as "LOW" | "MEDIUM" | "HIGH" | "URGENT",
      status: "PENDING" as const,
      dueAt: args.dueDate ? String(args.dueDate) : new Date(Date.now() + 86_400_000).toISOString(),
      escalated: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    if (!Array.isArray(store.botEmployeeTasks)) store.botEmployeeTasks = [];
    store.botEmployeeTasks.unshift(task as unknown as (typeof store.botEmployeeTasks)[number]);
    appendAuditLog({
      actorUserId: ctx.actor.userId,
      action: "BOT_FOLLOWUP_TASK_CREATED",
      entityName: "BotEmployeeTask",
      entityId: task.id,
      ipAddress: ctx.actor.ipAddress,
      newValues: { titleAr: task.titleAr, assignedToUserId: assigneeId },
    });
    saveStore();
    return { ok: true, task };
  }

  if (toolName === "send_staff_notification" || toolName === "send_in_app_notification") {
    enforcePerm(ctx.actor, ["auth:login"]);
    const targetUserId = String(args.targetUserId || ctx.actor.userId);
    const titleAr = String(args.titleAr || args.title || "إشعار تشغيلي").trim();
    const bodyAr = String(args.bodyAr || args.body || args.message || "").trim();
    if (!bodyAr) return { ok: false, errorCode: "INVALID_ARGS", errorAr: "نص الإشعار مطلوب." };
    const nowIso = new Date().toISOString();
    const targetUsers = args.targetRole
      ? (store.users || []).filter((u) => Array.isArray(u.roleIds) && u.roleIds.includes(String(args.targetRole)))
      : [{ id: targetUserId }];
    const recipients = targetUsers.length > 0 ? targetUsers : [{ id: targetUserId }];
    if (!Array.isArray(store.notifications)) store.notifications = [];
    const createdIds: string[] = [];
    for (const u of recipients) {
      const notif = {
        id: `notif-${crypto.randomUUID().slice(0, 10)}`,
        userId: u.id,
        type: "AI_ACTION",
        priority: (String(args.priority || "NORMAL").toUpperCase()) as "NORMAL" | "HIGH" | "URGENT",
        titleAr,
        bodyAr,
        linkedSection: args.linkedSection ? String(args.linkedSection) : undefined,
        isRead: false,
        createdAt: nowIso,
      };
      store.notifications.unshift(notif as unknown as (typeof store.notifications)[number]);
      createdIds.push(notif.id);
    }
    appendAuditLog({
      actorUserId: ctx.actor.userId,
      action: "BOT_NOTIFICATION_SENT",
      entityName: "Notification",
      entityId: createdIds[0],
      ipAddress: ctx.actor.ipAddress,
      newValues: { targetUserId, targetRole: args.targetRole || null, count: createdIds.length, titleAr },
    });
    saveStore();
    return { ok: true, notificationId: createdIds[0], count: createdIds.length, targetUserId, titleAr };
  }

  if (toolName === "restore_from_recycle_bin") {
    enforcePerm(ctx.actor, ["recycle:restore"]);
    const ref = String(args.recycleId || args.entityId || args.ref || "").trim().toLowerCase();
    if (!ref) return { ok: false, errorCode: "INVALID_ARGS", errorAr: "معرف السجل في سلة المهملات مطلوب." };
    const idx = (store.recycleBin || []).findIndex(
      (r) => r.id.toLowerCase() === ref || r.entityId.toLowerCase() === ref || (r.displayTitle || "").toLowerCase().includes(ref)
    );
    if (idx === -1) return { ok: false, errorCode: "NOT_FOUND", errorAr: "لم يتم العثور على السجل في سلة المهملات." };
    const item = store.recycleBin[idx];
    const et = String(item.entityType || "").toUpperCase();
    const payload = item.payload as Record<string, unknown>;
    if (et === "CUSTOMER") store.customers.unshift(payload as unknown as (typeof store.customers)[number]);
    else if (et === "CANDIDATE") store.candidates.unshift(payload as unknown as (typeof store.candidates)[number]);
    else if (et === "REQUEST") store.requests.unshift(payload as unknown as (typeof store.requests)[number]);
    else if (et === "INTERVIEW") store.interviews.unshift(payload as unknown as (typeof store.interviews)[number]);
    else if (et === "PROCEDURE") {
      if (!Array.isArray(store.procedures)) store.procedures = [];
      store.procedures.unshift(payload as unknown as (typeof store.procedures)[number]);
    } else if (et === "INVOICE") store.invoices.unshift(payload as unknown as (typeof store.invoices)[number]);
    else if (et === "PAYMENT") store.payments.unshift(payload as unknown as (typeof store.payments)[number]);
    else if (et === "EXPENSE") store.expenses.unshift(payload as unknown as (typeof store.expenses)[number]);
    else if (et === "BOT_TASK") {
      if (!Array.isArray(store.botEmployeeTasks)) store.botEmployeeTasks = [];
      store.botEmployeeTasks.unshift(payload as unknown as (typeof store.botEmployeeTasks)[number]);
    } else if (et === "REMINDER") {
      if (!Array.isArray(store.reminders)) store.reminders = [];
      store.reminders.unshift(payload as unknown as (typeof store.reminders)[number]);
    } else {
      return { ok: false, errorCode: "UNSUPPORTED_ENTITY", errorAr: `نوع السجل (${et}) غير مدعوم للاستعادة.` };
    }
    store.recycleBin.splice(idx, 1);
    appendAuditLog({
      actorUserId: ctx.actor.userId,
      action: "BOT_RECYCLE_BIN_RESTORED",
      entityName: et,
      entityId: item.entityId,
      ipAddress: ctx.actor.ipAddress,
      newValues: { recycleId: item.id, displayTitle: item.displayTitle },
    });
    saveStore();
    return { ok: true, restored: true, entityType: et, entityId: item.entityId, displayTitle: item.displayTitle };
  }

  if (toolName === "analyze_operations_kpis") {
    const canFin = ctx.actor.isDeveloperGodMode === true || (canActorAccessFinance(ctx.actor) && !ctx.actor.maskFinancials);
    const scopedCandidates = (store.candidates || []).filter(
      (c) => ctx.actor.isDeveloperGodMode === true || matchesActorCountryScope(c.nationality, ctx.actor)
    );
    const totalInvoicesSar = canFin
      ? (store.invoices || []).reduce((acc, inv) => acc + Number((inv as { totalSar?: number }).totalSar || 0), 0)
      : null;
    const totalPaymentsSar = canFin
      ? (store.payments || []).reduce((acc, p) => acc + Number((p as { amount?: number; amountSar?: number }).amountSar || (p as { amount?: number }).amount || 0), 0)
      : null;
    return {
      ok: true,
      scope: ctx.actor.isDeveloperGodMode === true ? "DEVELOPER_GOD_MODE" : ctx.actor.assignedCountry || "ALL",
      kpis: {
        customersCount: (store.customers || []).length,
        candidatesCount: scopedCandidates.length,
        availableCandidatesCount: scopedCandidates.filter((c) => c.status === "AVAILABLE_FOR_MATCHING" || (c.status as string) === "AVAILABLE").length,
        requestsCount: (store.requests || []).length,
        openRequestsCount: (store.requests || []).filter((r) => r.status === "OPEN").length,
        interviewsCount: (store.interviews || []).length,
        proceduresCount: (store.procedures || []).length,
        pendingTasksCount: (store.botEmployeeTasks || []).filter((t) => t.status === "PENDING").length,
        recycleBinCount: (store.recycleBin || []).length,
        finance: canFin ? { totalInvoicesSar, totalPaymentsSar, invoicesCount: (store.invoices || []).length } : "MASKED_BY_RBAC",
      },
    };
  }

  // Fallback to legacy governed toolsEngine implementations; never fake success for unknown tools
  try {
    const legacyRes = await executeAiTool(toolName, args, ctx);
    if (
      legacyRes &&
      typeof legacyRes === "object" &&
      (legacyRes as { ok?: unknown }).ok === false &&
      !(legacyRes as { errorCode?: unknown }).errorCode
    ) {
      return {
        ...legacyRes,
        errorCode: "TOOL_NOT_IMPLEMENTED",
      };
    }
    return legacyRes;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("Unknown tool") || msg.includes("غير معروفة")) {
      return {
        ok: false,
        errorCode: "TOOL_NOT_IMPLEMENTED",
        toolName,
        errorAr: `الأداة (${toolName}) مسجلة في الكتالوج لكنها غير مربوطة بمعالج تنفيذي بعد.`,
      };
    }
    throw err;
  }
}
