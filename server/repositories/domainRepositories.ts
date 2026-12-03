import type {
  CandidateRecord,
  CustomerRecord,
  ExternalProcedure,
  InterviewRecord,
  InvoiceRecord,
  QuoteRecord,
  RecruitmentRequest,
} from "../../src/shared/types.ts";
import { NotFoundError } from "../security.ts";
import { appendAuditLog, getStore, saveStore, type DatabaseState, type InternalUser } from "../store.ts";

/**
 * Domain-specific repository boundaries over the WASIT store.
 * Enforces validated lookups, authorization context metadata, audit logging, and atomic persistence.
 */
export interface RepositoryContext {
  actorUserId: string;
  ipAddress?: string;
}

function commitWithAudit(
  ctx: RepositoryContext,
  action: string,
  entityName: string,
  entityId: string,
  newValues?: Record<string, unknown>
): void {
  appendAuditLog({
    actorUserId: ctx.actorUserId,
    action,
    entityName,
    entityId,
    ipAddress: ctx.ipAddress || "127.0.0.1",
    newValues,
  });
  saveStore();
}

export const CustomersRepository = {
  list(store: DatabaseState = getStore()): CustomerRecord[] {
    return store.customers;
  },
  findById(id: string, store: DatabaseState = getStore()): CustomerRecord | undefined {
    return store.customers.find((c) => c.id === id);
  },
  requireById(id: string, store: DatabaseState = getStore()): CustomerRecord {
    const found = store.customers.find((c) => c.id === id);
    if (!found) throw new NotFoundError("العميل");
    return found;
  },
  commit(ctx: RepositoryContext, action: string, customerId: string, newValues?: Record<string, unknown>): void {
    commitWithAudit(ctx, action, "Customer", customerId, newValues);
  },
};

export const CandidatesRepository = {
  list(store: DatabaseState = getStore()): CandidateRecord[] {
    return store.candidates;
  },
  findById(id: string, store: DatabaseState = getStore()): CandidateRecord | undefined {
    return store.candidates.find((c) => c.id === id);
  },
  requireById(id: string, store: DatabaseState = getStore()): CandidateRecord {
    const found = store.candidates.find((c) => c.id === id);
    if (!found) throw new NotFoundError("المرشح");
    return found;
  },
  commit(ctx: RepositoryContext, action: string, candidateId: string, newValues?: Record<string, unknown>): void {
    commitWithAudit(ctx, action, "Candidate", candidateId, newValues);
  },
};

export const RequestsRepository = {
  list(store: DatabaseState = getStore()): RecruitmentRequest[] {
    return store.requests;
  },
  findById(id: string, store: DatabaseState = getStore()): RecruitmentRequest | undefined {
    return store.requests.find((r) => r.id === id);
  },
  requireById(id: string, store: DatabaseState = getStore()): RecruitmentRequest {
    const found = store.requests.find((r) => r.id === id);
    if (!found) throw new NotFoundError("طلب الاستقدام");
    return found;
  },
  commit(ctx: RepositoryContext, action: string, requestId: string, newValues?: Record<string, unknown>): void {
    commitWithAudit(ctx, action, "RecruitmentRequest", requestId, newValues);
  },
};

export const InterviewsRepository = {
  list(store: DatabaseState = getStore()): InterviewRecord[] {
    return store.interviews;
  },
  findById(id: string, store: DatabaseState = getStore()): InterviewRecord | undefined {
    return store.interviews.find((i) => i.id === id);
  },
  requireById(id: string, store: DatabaseState = getStore()): InterviewRecord {
    const found = store.interviews.find((i) => i.id === id);
    if (!found) throw new NotFoundError("المقابلة");
    return found;
  },
  commit(ctx: RepositoryContext, action: string, interviewId: string, newValues?: Record<string, unknown>): void {
    commitWithAudit(ctx, action, "Interview", interviewId, newValues);
  },
};

export const ProceduresRepository = {
  list(store: DatabaseState = getStore()): ExternalProcedure[] {
    return store.procedures;
  },
  findById(id: string, store: DatabaseState = getStore()): ExternalProcedure | undefined {
    return store.procedures.find((p) => p.id === id);
  },
  requireById(id: string, store: DatabaseState = getStore()): ExternalProcedure {
    const found = store.procedures.find((p) => p.id === id);
    if (!found) throw new NotFoundError("الإجراء الخارجي");
    return found;
  },
  commit(ctx: RepositoryContext, action: string, procedureId: string, newValues?: Record<string, unknown>): void {
    commitWithAudit(ctx, action, "ExternalProcedure", procedureId, newValues);
  },
};

export const FinanceRepository = {
  listQuotes(store: DatabaseState = getStore()): QuoteRecord[] {
    return store.quotes;
  },
  listInvoices(store: DatabaseState = getStore()): InvoiceRecord[] {
    return store.invoices;
  },
  requireInvoiceById(id: string, store: DatabaseState = getStore()): InvoiceRecord {
    const found = store.invoices.find((inv) => inv.id === id);
    if (!found) throw new NotFoundError("الفاتورة");
    return found;
  },
  commit(ctx: RepositoryContext, action: string, entityName: string, entityId: string, newValues?: Record<string, unknown>): void {
    commitWithAudit(ctx, action, entityName, entityId, newValues);
  },
};

export const EmployeesRepository = {
  listActive(store: DatabaseState = getStore()): InternalUser[] {
    return store.users.filter((u) => !u.deletedAt && u.status === "ACTIVE");
  },
  findById(id: string, store: DatabaseState = getStore()): InternalUser | undefined {
    return store.users.find((u) => u.id === id && !u.deletedAt);
  },
  commit(ctx: RepositoryContext, action: string, userId: string, newValues?: Record<string, unknown>): void {
    commitWithAudit(ctx, action, "Employee", userId, newValues);
  },
};

export const WhatsAppRepository = {
  listAccounts(store: DatabaseState = getStore()) {
    return store.whatsappAccounts || [];
  },
  commit(ctx: RepositoryContext, action: string, accountId: string, newValues?: Record<string, unknown>): void {
    commitWithAudit(ctx, action, "WhatsAppAccount", accountId, newValues);
  },
};

export const BotOperationsRepository = {
  listActivityLogs(store: DatabaseState = getStore()) {
    return store.entityActivityLogs || [];
  },
  commit(ctx: RepositoryContext, action: string, entityId: string, newValues?: Record<string, unknown>): void {
    commitWithAudit(ctx, action, "BotOperation", entityId, newValues);
  },
};

