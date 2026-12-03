import { isProfessionMatch } from "../../src/shared/referenceCatalog.ts";
import { getStore } from "../store.ts";
import { computeEmployeeAccountabilityMetrics } from "./watchdogService.ts";

export interface PredictiveRiskItem {
  id: string;
  kind: "ALERT" | "PREDICTION" | "INCIDENT";
  category: "FINANCE" | "SLA" | "DELEGATE" | "RECRUITMENT" | "WHATSAPP" | "WORKFLOW";
  conditionAr: string;
  supportingEvidenceAr: string;
  supportingCodes: string[];
  confidenceLevel: number; // 0-100
  businessImpactAr: string;
  recommendedActionAr: string;
  responsiblePerson: string;
  urgency: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  requiredPermissions: string[];
  autoExecutable: false;
}

/**
 * Deterministic Proactive & Predictive Operations Intelligence Engine.
 * Separates confirmed incidents from predictions and alerts, and never
 * auto-executes high-risk recommendations.
 */
export function generatePredictiveAlerts(): PredictiveRiskItem[] {
  const store = getStore();
  const alerts: PredictiveRiskItem[] = [];
  const nowMs = Date.now();

  // 1. Payment Delay Risk (Invoices due within 48h or already overdue)
  for (const inv of store.invoices || []) {
    if (inv.status === "PAID" || inv.status === "VOIDED") continue;
    const rem = inv.totalAmountSar - inv.paidAmountSar;
    if (rem <= 0.01) continue;
    const dueMs = new Date(inv.dueDate).getTime();
    const hoursLeft = (dueMs - nowMs) / 3_600_000;
    if (hoursLeft <= 48) {
      const cust = store.customers.find((c) => c.id === inv.customerId);
      const isOverdue = hoursLeft < 0;
      alerts.push({
        id: `pred-inv-${inv.id}`,
        kind: isOverdue ? "INCIDENT" : "PREDICTION",
        category: "FINANCE",
        conditionAr: isOverdue
          ? `فاتورة متأخرة السداد: ${inv.code}`
          : `فاتورة تقترب من الاستحقاق: ${inv.code}`,
        supportingEvidenceAr: `العميل ${cust?.companyName || cust?.fullName || "-"} — المتبقي ${rem.toLocaleString("en-US")} SAR.`,
        supportingCodes: [inv.code],
        confidenceLevel: isOverdue ? 100 : 84,
        businessImpactAr: "تأخر التدفق النقدي وارتفاع الذمم المدينة.",
        recommendedActionAr: "إرسال تذكير سداد عبر مركز عمليات واتساب أو جدولة متابعة مالية.",
        responsiblePerson: "قسم الحسابات والتحصيل",
        urgency: isOverdue ? "HIGH" : "MEDIUM",
        requiredPermissions: ["finance:view"],
        autoExecutable: false,
      });
    }
  }

  // 2. Employee Workload Overload
  const { employees, reassignmentSuggestions } = computeEmployeeAccountabilityMetrics();
  for (const emp of employees) {
    if (emp.workloadStatus === "OVERLOADED") {
      const sug = reassignmentSuggestions.find((s) => s.fromUserId === emp.userId);
      alerts.push({
        id: `pred-emp-${emp.userId}`,
        kind: "ALERT",
        category: "SLA",
        conditionAr: `ضغط تشغيلي مرتفع على الموظف ${emp.fullName}`,
        supportingEvidenceAr: `${emp.assignedRequests} طلبات مسندة منها ${emp.overdueRequests} متأخرة (مؤشر SLA: ${emp.slaScore}%).`,
        supportingCodes: [],
        confidenceLevel: 90,
        businessImpactAr: "احتمال تجاوز مهلة SLA وتأخر الرد على العملاء.",
        recommendedActionAr: sug ? sug.reasonAr : "إعادة توزيع بعض الطلبات على موظف لديه سعة متاحة.",
        responsiblePerson: "مدير المكتب / المالك",
        urgency: emp.overdueRequests >= 3 ? "CRITICAL" : "HIGH",
        requiredPermissions: ["office:manage"],
        autoExecutable: false,
      });
    }
  }

  // 3. Stalled External Procedures (> 7 days without update)
  const stalledByDelegate = new Map<string, string[]>();
  for (const proc of store.procedures || []) {
    if (["HANDED_OVER", "FILE_CANCELLED", "ARRIVED_PENDING_HANDOVER"].includes(proc.stage)) continue;
    const ageDays = (nowMs - new Date(proc.updatedAt).getTime()) / 86_400_000;
    if (ageDays >= 7) {
      const key = proc.representativeUserId || "unassigned";
      const list = stalledByDelegate.get(key) || [];
      list.push(proc.code);
      stalledByDelegate.set(key, list);
    }
  }
  for (const [delId, codes] of stalledByDelegate.entries()) {
    const del = store.users.find((u) => u.id === delId);
    alerts.push({
      id: `pred-del-${delId}`,
      kind: "ALERT",
      category: "DELEGATE",
      conditionAr: `تكدّس إجراءات متوقفة لدى ${del?.fullName || "مندوب غير معيّن"}`,
      supportingEvidenceAr: `${codes.length} إجراءات لم تُحدّث منذ أكثر من 7 أيام (${codes.slice(0, 3).join("، ")}).`,
      supportingCodes: codes.slice(0, 5),
      confidenceLevel: 92,
      businessImpactAr: "تأخر سفر المرشحين وارتفاع احتمالية انسحاب العملاء.",
      recommendedActionAr: "متابعة المندوب الخارجي وإصدار تنبيه مستوى 3 عبر واتساب.",
      responsiblePerson: del?.fullName || "مشرف الإجراءات الخارجية",
      urgency: codes.length >= 3 ? "CRITICAL" : "HIGH",
      requiredPermissions: ["procedures:view"],
      autoExecutable: false,
    });
  }

  // 4. Profession Candidate Shortage (strictly enforcing isProfessionMatch)
  const reqProfCounts = new Map<string, string[]>();
  for (const req of store.requests || []) {
    if (["COMPLETED", "CANCELLED"].includes(req.status)) continue;
    for (const li of req.lineItems || []) {
      if ((li.quantities?.ruq ?? 0) <= 0 || !li.profession) continue;
      const list = reqProfCounts.get(li.profession) || [];
      if (!list.includes(req.code)) list.push(req.code);
      reqProfCounts.set(li.profession, list);
    }
  }
  for (const [prof, codes] of reqProfCounts.entries()) {
    const avail = (store.candidates || []).filter(
      (c) =>
        !c.rejectedAt &&
        !c.isHidden &&
        c.status === "AVAILABLE_FOR_MATCHING" &&
        !c.hasOperationalBlock &&
        isProfessionMatch(c.profession, prof)
    ).length;
    if (avail === 0 || codes.length > avail) {
      alerts.push({
        id: `pred-prof-${prof}`,
        kind: "PREDICTION",
        category: "RECRUITMENT",
        conditionAr: `نقص مرشحين متاحين لمهنة «${prof}»`,
        supportingEvidenceAr: `الطلبات المفتوحة: ${codes.length} مقابل ${avail} مرشحين متاحين مطابقين للمهنة.`,
        supportingCodes: codes.slice(0, 4),
        confidenceLevel: 88,
        businessImpactAr: "تعطّل الترشيح والمطابقة لهذه الطلبات.",
        recommendedActionAr: "توجيه المندوبين الخارجيين لاستقطاب مرشحين جدد بنفس المهنة.",
        responsiblePerson: "قسم الاستقدام والترشيح",
        urgency: avail === 0 ? "HIGH" : "MEDIUM",
        requiredPermissions: ["candidates:view"],
        autoExecutable: false,
      });
    }
  }

  // 5. Failed / Dead-Letter Workflows
  const failedWorkflows = (store.botWorkflowExecutions || []).filter(
    (w) => w.status === "FAILED" || w.status === "DEAD_LETTER"
  );
  if (failedWorkflows.length > 0) {
    alerts.push({
      id: "pred-workflows-failed",
      kind: "INCIDENT",
      category: "WORKFLOW",
      conditionAr: `توجد ${failedWorkflows.length} تدفقات عمل متعثرة تتطلب المراجعة`,
      supportingEvidenceAr: `أحدث تدفق متعثر: ${failedWorkflows[0].originalRequest.slice(0, 80)}`,
      supportingCodes: [],
      confidenceLevel: 100,
      businessImpactAr: "عدم اكتمال خطوات تشغيلية مطلوبة.",
      recommendedActionAr: "فتح تبويب مركز تدفقات العمل لإعادة المحاولة أو الإلغاء الآمن.",
      responsiblePerson: "المالك / مدير العمليات",
      urgency: "HIGH",
      requiredPermissions: ["office:manage"],
      autoExecutable: false,
    });
  }

  return alerts.slice(0, 40);
}
