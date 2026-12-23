import crypto from "crypto";
import type { Request, Response } from "express";
import type { EntityActivityModule, EntityActivityType, WasitEventDomain } from "../../src/shared/types.ts";
import { recordEntityActivity } from "../helpers/domainHelpers.ts";
import { emitDomainEvent } from "../services/wasitEventEngine.ts";
import { getStore, saveStore } from "../store.ts";

interface ResolvedActivityMeta {
  entityType: EntityActivityType;
  entityId: string;
  entityName?: string | null;
  entityCode?: string | null;
  module: EntityActivityModule;
  actionType: string;
  importance: "important" | "normal";
  summaryAr: string;
  notes?: string | null;
  taskRefId?: string | null;
}

function inferModuleFromPath(cleanPath: string): EntityActivityModule {
  if (cleanPath.startsWith("/finance")) return "finance";
  if (cleanPath.startsWith("/candidates")) return "candidates";
  if (cleanPath.startsWith("/customers")) return "clients";
  if (cleanPath.startsWith("/requests") || cleanPath.startsWith("/offers") || cleanPath.startsWith("/reservations")) {
    return "requests";
  }
  if (cleanPath.startsWith("/interviews")) return "interviews";
  if (cleanPath.startsWith("/procedures") || cleanPath.startsWith("/external-procedures")) return "procedures";
  if (cleanPath.startsWith("/whatsapp")) return "whatsapp";
  if (cleanPath.startsWith("/office") || cleanPath.startsWith("/employees") || cleanPath.startsWith("/roles")) {
    return "office";
  }
  return "office";
}

function inferActionLabelAr(cleanPath: string, method: string, moduleName: string): string {
  if (cleanPath.includes("/cancel")) return "إلغاء موعد / سجل";
  if (cleanPath.includes("/reschedule")) return "إعادة جدولة موعد";
  if (cleanPath.includes("/outcome")) return "تحديث نتيجة المقابلة";
  if (cleanPath.includes("/schedule")) return "جدولة مقابلة جديدة";
  if (cleanPath.includes("/verify-musaned")) return "استعلام / تحقق مساند";
  if (cleanPath.includes("/stage")) return "تحديث مرحلة الإجراء";
  if (cleanPath.includes("/handover")) return "إتمام محضر التسليم";
  if (cleanPath.includes("/restore")) return "استعادة ملف ملغي / مرفوض";
  if (cleanPath.includes("/line-items")) return "إضافة مهنة / تعديل بند طلب";
  if (cleanPath.includes("/repayments")) return "تسجيل سداد ذمة مرشح";
  if (cleanPath.includes("/pay")) return "صرف راتب / دفعة مالية";
  if (cleanPath.includes("/approve")) return "اعتماد مصروف / طلب";
  if (method === "POST") return `إضافة / تنفيذ إجراء في ${moduleName}`;
  if (method === "DELETE") return `حذف / إلغاء سجل في ${moduleName}`;
  return `تحديث بيانات في ${moduleName}`;
}

function extractEntityFromBodies(
  cleanPath: string,
  method: string,
  reqParams: Record<string, string>,
  reqBody: Record<string, unknown>,
  resBody: Record<string, unknown>,
  actorId: string,
  actorName: string
): ResolvedActivityMeta | null {
  const store = getStore();
  const mod = inferModuleFromPath(cleanPath);
  const paramId = reqParams?.id;

  const ivObj =
    (resBody.interview as { id?: string; candidateId?: string; customerId?: string; offerId?: string } | undefined) ||
    (cleanPath.startsWith("/interviews") && paramId
      ? store.interviews.find((i) => i.id === paramId)
      : undefined);
  const procObj =
    (resBody.procedure as { id?: string; code?: string; candidateId?: string; customerId?: string; candidateName?: string } | undefined) ||
    ((cleanPath.startsWith("/procedures") || cleanPath.startsWith("/external-procedures")) && paramId
      ? store.procedures.find((p) => p.id === paramId)
      : undefined);
  const reqObj =
    (resBody.request as { id?: string; code?: string; customerId?: string } | undefined) ||
    (reqBody.requestId ? store.requests.find((r) => r.id === reqBody.requestId) : undefined) ||
    (cleanPath.startsWith("/requests") && paramId
      ? store.requests.find((r) => r.id === paramId)
      : undefined);
  const candObj =
    (resBody.candidate as { id?: string; code?: string; fullName?: string } | undefined) ||
    (reqBody.candidateId ? store.candidates.find((c) => c.id === reqBody.candidateId) : undefined) ||
    (ivObj?.candidateId ? store.candidates.find((c) => c.id === ivObj.candidateId) : undefined) ||
    (procObj?.candidateId ? store.candidates.find((c) => c.id === procObj.candidateId) : undefined) ||
    (cleanPath.startsWith("/candidates") && paramId
      ? store.candidates.find((c) => c.id === paramId)
      : undefined);
  const custObj =
    (resBody.customer as { id?: string; code?: string; fullName?: string; companyName?: string | null } | undefined) ||
    (reqObj?.customerId ? store.customers.find((c) => c.id === reqObj.customerId) : undefined) ||
    (ivObj?.customerId ? store.customers.find((c) => c.id === ivObj.customerId) : undefined) ||
    (procObj?.customerId ? store.customers.find((c) => c.id === procObj.customerId) : undefined) ||
    (reqBody.customerId ? store.customers.find((c) => c.id === reqBody.customerId) : undefined) ||
    (cleanPath.startsWith("/customers") && paramId
      ? store.customers.find((c) => c.id === paramId)
      : undefined);

  let entityType: EntityActivityType = "employee";
  let entityId = actorId;
  let entityName: string | null = actorName;
  let entityCode: string | null = null;
  let taskRefId: string | null = ivObj?.id || procObj?.id || reqObj?.id || null;

  if (candObj?.id) {
    entityType = "candidate";
    entityId = candObj.id;
    entityName = candObj.fullName || null;
    entityCode = procObj?.code || candObj.code || null;
  } else if (procObj?.candidateId) {
    entityType = "candidate";
    entityId = procObj.candidateId;
    entityName = (procObj as { candidateName?: string }).candidateName || null;
    entityCode = procObj.code || null;
  } else if (custObj?.id) {
    entityType = "client";
    entityId = custObj.id;
    entityName = custObj.companyName || custObj.fullName || null;
    entityCode = reqObj?.code || custObj.code || null;
  } else if (reqObj?.id) {
    entityType = "client";
    entityId = reqObj.customerId || reqObj.id;
    entityCode = reqObj.code || null;
    taskRefId = reqObj.id;
  }

  const moduleAr: Record<EntityActivityModule, string> = {
    finance: "الحسابات",
    candidates: "المرشحين",
    clients: "العملاء",
    requests: "طلبات الاستقدام",
    matching: "المطابقة",
    interviews: "المقابلات",
    procedures: "الإجراءات الخارجية",
    whatsapp: "محطة واتساب",
    office: "إدارة المكتب",
    sync: "المزامنة",
  };

  const actionLabel = inferActionLabelAr(cleanPath, method, moduleAr[mod]);
  const codePart = entityCode ? ` (${entityCode})` : "";
  const namePart = entityName && entityName !== actorName ? ` — ${entityName}` : "";
  const rawNote =
    (typeof reqBody.reason === "string" && reqBody.reason.trim()) ||
    (typeof reqBody.note === "string" && reqBody.note.trim()) ||
    (typeof reqBody.notes === "string" && reqBody.notes.trim()) ||
    (typeof reqBody.outcomeNotes === "string" && reqBody.outcomeNotes.trim()) ||
    (typeof reqBody.editReason === "string" && reqBody.editReason.trim()) ||
    "";
  const notes = rawNote ? `الملاحظة: ${rawNote.slice(0, 240)}` : null;

  return {
    entityType,
    entityId,
    entityName,
    entityCode,
    module: mod,
    actionType: `AUTO_${mod.toUpperCase()}_${method}`,
    importance:
      method === "DELETE" || cleanPath.includes("/cancel") || Boolean(rawNote)
        ? "important"
        : "normal",
    summaryAr: `${actionLabel}${codePart}${namePart}`,
    notes,
    taskRefId,
  };
}

function inferEventDomain(cleanPath: string): WasitEventDomain {
  if (
    cleanPath.includes("/repayments") ||
    cleanPath.includes("/payments") ||
    cleanPath.includes("/promises") ||
    cleanPath.endsWith("/pay")
  ) {
    return "PAYMENTS_PROMISES";
  }
  if (
    cleanPath.startsWith("/finance") ||
    cleanPath.startsWith("/invoices") ||
    cleanPath.startsWith("/quotes") ||
    cleanPath.startsWith("/expenses") ||
    cleanPath.startsWith("/vouchers") ||
    cleanPath.startsWith("/journal")
  ) {
    return "FINANCE_DEBTS";
  }
  if (cleanPath.startsWith("/whatsapp")) return "WHATSAPP";
  if (
    cleanPath.startsWith("/documents") ||
    cleanPath.startsWith("/vault") ||
    cleanPath.includes("/documents") ||
    cleanPath.includes("/upload")
  ) {
    return "DOCUMENTS";
  }
  if (cleanPath.startsWith("/candidates")) return "CANDIDATES";
  if (cleanPath.startsWith("/customers")) return "CUSTOMERS";
  if (
    cleanPath.startsWith("/requests") ||
    cleanPath.startsWith("/offers") ||
    cleanPath.startsWith("/reservations") ||
    cleanPath.startsWith("/interviews") ||
    cleanPath.startsWith("/procedures") ||
    cleanPath.startsWith("/external-procedures")
  ) {
    return "REQUESTS_ORDERS";
  }
  if (
    cleanPath.startsWith("/employees") ||
    cleanPath.startsWith("/bot/tasks") ||
    cleanPath.startsWith("/tasks") ||
    cleanPath.startsWith("/roles")
  ) {
    return "EMPLOYEES_TASKS";
  }
  if (
    cleanPath.startsWith("/integrations") ||
    cleanPath.includes("/verify-musaned") ||
    cleanPath.startsWith("/bot/supervisor") ||
    cleanPath.startsWith("/bot/knowledge/sync") ||
    cleanPath.startsWith("/health")
  ) {
    return "INTEGRATIONS_HEALTH";
  }
  return "APPROVALS_OFFICE";
}

function inferDomainEventType(
  domain: WasitEventDomain,
  cleanPath: string,
  method: string
): string {
  const verb = method === "POST" ? "CREATED" : method === "DELETE" ? "DELETED" : "UPDATED";
  switch (domain) {
    case "EMPLOYEES_TASKS":
      if (cleanPath.includes("/tasks")) {
        return cleanPath.includes("/complete") ? "TASK_COMPLETED" : "TASK_ASSIGNED";
      }
      return `EMPLOYEE_${verb}`;
    case "CANDIDATES":
      if (cleanPath.includes("/stage")) return "CANDIDATE_STAGE_CHANGED";
      if (cleanPath.includes("/reserve")) return "CANDIDATE_RESERVED";
      return `CANDIDATE_${verb}`;
    case "CUSTOMERS":
      return `CUSTOMER_${verb}`;
    case "REQUESTS_ORDERS":
      if (cleanPath.includes("/procedures") || cleanPath.includes("/external-procedures")) {
        return "PROCEDURE_UPDATED";
      }
      if (cleanPath.includes("/status") || cleanPath.includes("/stage")) {
        return "REQUEST_STATUS_CHANGED";
      }
      return `REQUEST_${verb}`;
    case "FINANCE_DEBTS":
      if (cleanPath.includes("/invoice")) return "INVOICE_CREATED";
      if (cleanPath.includes("/quote")) return "QUOTE_CREATED";
      if (cleanPath.includes("/expense")) return "EXPENSE_RECORDED";
      if (cleanPath.includes("/voucher")) return "VOUCHER_CREATED";
      return "JOURNAL_POSTED";
    case "PAYMENTS_PROMISES":
      if (cleanPath.includes("/promise")) return `PAYMENT_PROMISE_${verb}`;
      if (cleanPath.includes("/repayment")) return "REPAYMENT_RECORDED";
      return "PAYMENT_RECORDED";
    case "WHATSAPP":
      return `WHATSAPP_MUTATION_${verb}`;
    case "DOCUMENTS":
      return `DOCUMENT_${verb}`;
    case "INTEGRATIONS_HEALTH":
      if (cleanPath.includes("/verify-musaned")) return "MUSANED_VERIFIED";
      return `INTEGRATION_${verb}`;
    case "APPROVALS_OFFICE":
    default:
      if (cleanPath.includes("/approve")) return "APPROVAL_GRANTED";
      return `OFFICE_${verb}`;
  }
}

export function autoLogSuccessfulMutation(
  req: Request,
  res: Response,
  responseBody: unknown
): void {
  try {
    const cleanPath = req.path.split("?")[0];
    if (
      cleanPath.startsWith("/auth/") ||
      cleanPath.startsWith("/telemetry/") ||
      cleanPath.startsWith("/audit-logs/") ||
      cleanPath.startsWith("/bot/events/")
    ) {
      return;
    }

    const auth = (req as unknown as {
      auth?: {
        userId: string;
        user?: {
          fullName?: string;
          countryScopedAccess?: boolean;
          delegateCountry?: string | null;
        };
      };
    }).auth;
    if (!auth?.userId) return;

    const actorName = auth.user?.fullName || "مستخدم النظام";
    const reqBody =
      req.body && typeof req.body === "object" && !Array.isArray(req.body)
        ? (req.body as Record<string, unknown>)
        : {};
    const resBody =
      responseBody && typeof responseBody === "object" && !Array.isArray(responseBody)
        ? (responseBody as Record<string, unknown>)
        : {};

    const method = req.method.toUpperCase();
    const meta = extractEntityFromBodies(
      cleanPath,
      method,
      (req.params as Record<string, string>) || {},
      reqBody,
      resBody,
      auth.userId,
      actorName
    );
    if (!meta) return;

    const domain = inferEventDomain(cleanPath);
    const eventType = inferDomainEventType(domain, cleanPath, method);
    const headerCorr = req.headers["x-correlation-id"] || req.headers["x-request-id"];
    const correlationId =
      typeof headerCorr === "string" && headerCorr.trim()
        ? headerCorr.trim()
        : `corr-${crypto.randomUUID()}`;
    const headerIdem = req.headers["x-idempotency-key"];
    const bodyIdem = typeof reqBody.idempotencyKey === "string" ? reqBody.idempotencyKey.trim() : "";
    const dedupKey =
      (typeof headerIdem === "string" && headerIdem.trim()) ||
      bodyIdem ||
      `${domain}:${eventType}:${meta.entityType}:${meta.entityId}:${correlationId}`;

    const storeSnapshot = getStore();
    const matchedCand =
      meta.entityType === "candidate"
        ? storeSnapshot.candidates.find((c) => c.id === meta.entityId)
        : undefined;
    const matchedReq =
      meta.taskRefId
        ? storeSnapshot.requests.find((r) => r.id === meta.taskRefId)
        : undefined;
    const reqLineCountry = matchedReq?.lineItems?.find((li) => li.nationality)?.nationality;
    const countryScope =
      (auth.user?.countryScopedAccess && auth.user?.delegateCountry?.trim()) ||
      (typeof reqBody.country === "string" && reqBody.country.trim()) ||
      (typeof reqBody.nationality === "string" && reqBody.nationality.trim()) ||
      matchedCand?.nationality ||
      reqLineCountry ||
      null;

    emitDomainEvent({
      eventType,
      domain,
      entityType: meta.entityType,
      entityId: meta.entityId,
      actorUserId: auth.userId,
      countryScope,
      correlationId,
      dedupKey,
      payload: {
        method,
        path: cleanPath,
        module: meta.module,
        actionType: meta.actionType,
        entityCode: meta.entityCode || null,
        summaryAr: meta.summaryAr,
        taskRefId: meta.taskRefId || null,
      },
    });

    if (res.locals?.activityLogged) return;

    // Deduplicate if an explicit recordEntityActivity just logged for the same entity in the last 800ms
    const store = getStore();
    const recent = (store.entityActivityLogs || [])[0];
    if (
      recent &&
      recent.actorId === auth.userId &&
      recent.entityId === meta.entityId &&
      Date.now() - new Date(recent.createdAt).getTime() < 800
    ) {
      return;
    }

    recordEntityActivity({
      entityType: meta.entityType,
      entityId: meta.entityId,
      entityName: meta.entityName,
      entityCode: meta.entityCode,
      module: meta.module,
      actionType: meta.actionType,
      importance: meta.importance,
      summaryAr: meta.summaryAr,
      notes: meta.notes,
      actorId: auth.userId,
      actorName,
      taskRefId: meta.taskRefId,
    });
    saveStore();
  } catch {
    // Never let activity logger break API responses
  }
}

