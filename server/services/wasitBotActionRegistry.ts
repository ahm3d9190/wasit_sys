import crypto from "crypto";
import type { BotRiskTier } from "./wasitBotAudit.ts";
import { WASIT_BOT_TOOL_CATALOG } from "./wasitBotTools.ts";

export interface BotActionPolicy {
  toolName: string;
  riskTier: BotRiskTier;
  reversible: boolean;
  requiresExplicitApproval: boolean;
  descriptionAr: string;
}

const ACTION_REGISTRY: Record<string, BotActionPolicy> = {
  search_customers: {
    toolName: "search_customers",
    riskTier: "TIER_1",
    reversible: true,
    requiresExplicitApproval: false,
    descriptionAr: "بحث وقراءة بيانات العملاء المصرح بها",
  },
  search_candidates: {
    toolName: "search_candidates",
    riskTier: "TIER_1",
    reversible: true,
    requiresExplicitApproval: false,
    descriptionAr: "بحث وقراءة ملفات المرشحين المصرح بها",
  },
  search_requests: {
    toolName: "search_requests",
    riskTier: "TIER_1",
    reversible: true,
    requiresExplicitApproval: false,
    descriptionAr: "بحث وقراءة طلبات الاستقدام",
  },
  get_dashboard_summary: {
    toolName: "get_dashboard_summary",
    riskTier: "TIER_1",
    reversible: true,
    requiresExplicitApproval: false,
    descriptionAr: "ملخص لوحة القيادة والمؤشرات",
  },
  create_entity_note: {
    toolName: "create_entity_note",
    riskTier: "TIER_1",
    reversible: true,
    requiresExplicitApproval: false,
    descriptionAr: "إضافة ملاحظة أو تذكير تشغيلي",
  },
  update_customer: {
    toolName: "update_customer",
    riskTier: "TIER_2",
    reversible: true,
    requiresExplicitApproval: true,
    descriptionAr: "تعديل بيانات العميل",
  },
  update_candidate_status: {
    toolName: "update_candidate_status",
    riskTier: "TIER_2",
    reversible: true,
    requiresExplicitApproval: true,
    descriptionAr: "تحديث حالة المرشح",
  },
  schedule_interview: {
    toolName: "schedule_interview",
    riskTier: "TIER_2",
    reversible: true,
    requiresExplicitApproval: true,
    descriptionAr: "جدولة أو تعديل مقابلة",
  },
  update_procedure_stage: {
    toolName: "update_procedure_stage",
    riskTier: "TIER_2",
    reversible: true,
    requiresExplicitApproval: true,
    descriptionAr: "تحديث مرحلة إجراء خارجي",
  },
  post_financial_entry: {
    toolName: "post_financial_entry",
    riskTier: "TIER_3",
    reversible: false,
    requiresExplicitApproval: true,
    descriptionAr: "ترحيل أو تعديل قيد/فاتورة/سند مالي (يتطلب قيداً عكسياً عند التراجع)",
  },
  bulk_whatsapp_send: {
    toolName: "bulk_whatsapp_send",
    riskTier: "TIER_3",
    reversible: false,
    requiresExplicitApproval: true,
    descriptionAr: "إرسال رسائل واتساب جماعية",
  },
  manage_employee_account: {
    toolName: "manage_employee_account",
    riskTier: "TIER_3",
    reversible: false,
    requiresExplicitApproval: true,
    descriptionAr: "تعديل حساب موظف أو صلاحياته",
  },
};

export function getBotActionPolicy(toolName: string): BotActionPolicy {
  const known = ACTION_REGISTRY[toolName];
  if (known) return known;
  const cat = WASIT_BOT_TOOL_CATALOG.find((t) => t.name === toolName);
  if (cat) {
    const riskTier: BotRiskTier =
      cat.riskLevel === 2 ? "TIER_3" : cat.riskLevel === 1 ? "TIER_2" : "TIER_1";
    return {
      toolName: cat.name,
      riskTier,
      reversible: cat.riskLevel < 2,
      requiresExplicitApproval: cat.riskLevel === 2,
      descriptionAr: cat.descriptionAr,
    };
  }
  // Default conservative classification: unknown mutating tools default to TIER_2 with approval
  if (/^(get|list|search|read|analyze|summarize|query)_/i.test(toolName)) {
    return {
      toolName,
      riskTier: "TIER_1",
      reversible: true,
      requiresExplicitApproval: false,
      descriptionAr: "عملية قراءة وتحليل",
    };
  }
  return {
    toolName,
    riskTier: "TIER_2",
    reversible: true,
    requiresExplicitApproval: true,
    descriptionAr: "عملية تعديل خاضعة للموافقة",
  };
}

export function listRegisteredBotActions(): BotActionPolicy[] {
  const seen = new Map<string, BotActionPolicy>();
  for (const p of Object.values(ACTION_REGISTRY)) seen.set(p.toolName, p);
  for (const t of WASIT_BOT_TOOL_CATALOG) {
    if (!seen.has(t.name)) seen.set(t.name, getBotActionPolicy(t.name));
  }
  return Array.from(seen.values());
}

export interface UndoSnapshot {
  undoId: string;
  toolName: string;
  entityType: string;
  entityId: string;
  beforeVersionHash: string;
  afterVersionHash: string;
  beforeState: Record<string, unknown>;
  isFinancialRecord: boolean;
  createdBy: string;
  createdAt: string;
  undoneAt?: string | null;
}

const undoSnapshots = new Map<string, UndoSnapshot>();

export function registerBotUndoSnapshot(params: {
  toolName: string;
  entityType: string;
  entityId: string;
  beforeVersionHash: string;
  afterVersionHash: string;
  beforeState: Record<string, unknown>;
  isFinancialRecord?: boolean;
  createdBy: string;
}): UndoSnapshot {
  const snap: UndoSnapshot = {
    undoId: crypto.randomUUID(),
    toolName: params.toolName,
    entityType: params.entityType,
    entityId: params.entityId,
    beforeVersionHash: params.beforeVersionHash,
    afterVersionHash: params.afterVersionHash,
    beforeState: params.beforeState,
    isFinancialRecord: Boolean(params.isFinancialRecord),
    createdBy: params.createdBy,
    createdAt: new Date().toISOString(),
    undoneAt: null,
  };
  undoSnapshots.set(snap.undoId, snap);
  return snap;
}

export function validateBotUndoEligibility(params: {
  undoId: string;
  currentVersionHash: string;
}): { eligible: boolean; reason?: string; snapshot?: UndoSnapshot } {
  const snap = undoSnapshots.get(params.undoId);
  if (!snap) {
    return { eligible: false, reason: "سجل التراجع غير موجود أو انتهت صلاحيته." };
  }
  if (snap.undoneAt) {
    return { eligible: false, reason: "تم التراجع عن هذه العملية مسبقاً." };
  }
  if (snap.isFinancialRecord) {
    return {
      eligible: false,
      reason: "لا يُسمح بالحذف المباشر للسجلات المالية المرحّلة — يجب إنشاء قيد عكسي رسمي.",
      snapshot: snap,
    };
  }
  if (snap.afterVersionHash !== params.currentVersionHash) {
    return {
      eligible: false,
      reason: "تغيّر السجل بعد تنفيذ العملية الأصلية، لذلك تم إيقاف التراجع الآلي منعاً لتضارب البيانات.",
      snapshot: snap,
    };
  }
  return { eligible: true, snapshot: snap };
}

export function markBotUndoCompleted(undoId: string): void {
  const snap = undoSnapshots.get(undoId);
  if (snap) {
    snap.undoneAt = new Date().toISOString();
  }
}

