import crypto from "crypto";
import { getStore, saveStore, appendAuditLog } from "../store.ts";
import { isProfessionMatch } from "../../src/shared/referenceCatalog.ts";
import { calculateFinanceTaxSummary } from "../../src/shared/taxCalculator.ts";
import { normalizeArabicNlu } from "../../src/shared/arabicNluDictionary.ts";
import {
  assertAiPerm,
  canActorAccessFinance,
  hasAllAiPerms,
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
import type { PermissionCode } from "../../src/shared/types.ts";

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
  if (actor.isOwner) return [...WASIT_BOT_TOOL_CATALOG];
  return WASIT_BOT_TOOL_CATALOG.filter((tool) => {
    if (tool.requiredPerms.length === 0) return true;
    return hasAllAiPerms(actor, tool.requiredPerms as PermissionCode[]);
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
  if (store.office?.settings?.systemFrozen && toolName !== "toggle_system_freeze" && !toolName.startsWith("query") && !toolName.startsWith("search") && !toolName.startsWith("list") && !toolName.startsWith("get")) {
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
    assertAiPerm(ctx.actor, ["customers:manage"]);
    const rawPhone = String(args.phone || "").trim();
    const chatId = String(args.chatId || "").trim() || undefined;
    const text = String(args.text || "").trim();
    if ((!rawPhone && !chatId) || !text) {
      return { ok: false, errorCode: "INVALID_ARGS", errorAr: "رقم الجوال/المحادثة ونص الرسالة مطلوبان." };
    }
    const phone = rawPhone ? (normalizeToE164(rawPhone) || rawPhone).replace(/^\+/, "") : undefined;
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
