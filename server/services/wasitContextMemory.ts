import { extractBrainEntities, normalizeArabicBrainText } from "./wasitLocalBrain.ts";

export interface ContextEntityItem {
  index: number;
  entityType: "request" | "client" | "candidate" | "invoice" | "quote" | "procedure" | "interview";
  entityId: string;
  code: string;
  label: string;
  customerId?: string | null;
  requestId?: string | null;
  phone?: string | null;
}

export interface EmployeeContextSession {
  sessionKey: string; // `${userId}::${threadId}`
  userId: string;
  threadId: string;
  lastDisplayedEntities: ContextEntityItem[];
  activeEntity: ContextEntityItem | null;
  lastIntent: string | null;
  pendingPlanId: string | null;
  updatedAt: string;
  expiresAt: number;
}

export interface ContextResolutionResult {
  resolved: boolean;
  ambiguous: boolean;
  entity: ContextEntityItem | null;
  clarificationPromptAr?: string;
}

const DEFAULT_TTL_MS = 30 * 60_000; // 30 minutes
const contextStore = new Map<string, EmployeeContextSession>();

function makeSessionKey(userId: string, threadId: string): string {
  return `${userId}::${threadId || "default"}`;
}

export function getEmployeeContextSession(
  userId: string,
  threadId: string
): EmployeeContextSession | null {
  const key = makeSessionKey(userId, threadId);
  const sess = contextStore.get(key);
  if (!sess) return null;
  // Strict per-employee isolation + TTL expiration
  if (sess.userId !== userId || Date.now() > sess.expiresAt) {
    contextStore.delete(key);
    return null;
  }
  return sess;
}

export function updateEmployeeContextSession(params: {
  userId: string;
  threadId: string;
  displayedEntities?: ContextEntityItem[];
  activeEntity?: ContextEntityItem | null;
  lastIntent?: string | null;
  pendingPlanId?: string | null;
  ttlMs?: number;
}): EmployeeContextSession {
  const key = makeSessionKey(params.userId, params.threadId);
  const existing = getEmployeeContextSession(params.userId, params.threadId);
  const next: EmployeeContextSession = {
    sessionKey: key,
    userId: params.userId,
    threadId: params.threadId || "default",
    lastDisplayedEntities:
      params.displayedEntities !== undefined
        ? params.displayedEntities.slice(0, 20)
        : existing?.lastDisplayedEntities || [],
    activeEntity:
      params.activeEntity !== undefined
        ? params.activeEntity
        : existing?.activeEntity || null,
    lastIntent: params.lastIntent !== undefined ? params.lastIntent : existing?.lastIntent || null,
    pendingPlanId:
      params.pendingPlanId !== undefined ? params.pendingPlanId : existing?.pendingPlanId || null,
    updatedAt: new Date().toISOString(),
    expiresAt: Date.now() + (params.ttlMs ?? DEFAULT_TTL_MS),
  };
  contextStore.set(key, next);
  return next;
}

export function clearEmployeeContextSession(userId: string, threadId: string): void {
  const key = makeSessionKey(userId, threadId);
  const existing = contextStore.get(key);
  if (existing && existing.userId === userId) {
    contextStore.delete(key);
  }
}

/**
 * Resolves multi-turn Arabic references like "افتح الأول", "أرسل للعميل", or "التاني"
 * strictly within the requesting employee's own isolated session.
 */
export function resolveContextualReference(params: {
  userId: string;
  threadId: string;
  rawText: string;
}): ContextResolutionResult {
  const sess = getEmployeeContextSession(params.userId, params.threadId);
  if (!sess) {
    return { resolved: false, ambiguous: false, entity: null };
  }

  const entities = extractBrainEntities(params.rawText);
  const norm = normalizeArabicBrainText(params.rawText);

  // 1. Explicit ordinal ("افتح الأول", "الثاني", "الأخير")
  if (entities.ordinalIndex !== null) {
    const list = sess.lastDisplayedEntities;
    if (list.length === 0) {
      return {
        resolved: false,
        ambiguous: true,
        entity: null,
        clarificationPromptAr: "لا توجد قائمة معروضة حالياً لاختيار العنصر منها. يرجى البحث أو ذكر الكود.",
      };
    }
    const idx = entities.ordinalIndex === -1 ? list.length - 1 : entities.ordinalIndex;
    const picked = list[idx] || null;
    if (!picked) {
      return {
        resolved: false,
        ambiguous: true,
        entity: null,
        clarificationPromptAr: `العنصر رقم ${idx + 1} غير موجود في القائمة الأخيرة (عددها ${list.length}).`,
      };
    }
    updateEmployeeContextSession({
      userId: params.userId,
      threadId: params.threadId,
      activeEntity: picked,
    });
    return { resolved: true, ambiguous: false, entity: picked };
  }

  // 2. Pronoun / role reference ("أرسل للعميل", "افتح الطلب")
  if (entities.pronounTarget) {
    if (sess.activeEntity) {
      return { resolved: true, ambiguous: false, entity: sess.activeEntity };
    }
    const matching = sess.lastDisplayedEntities.filter(
      (e) =>
        e.entityType === entities.pronounTarget ||
        (entities.pronounTarget === "customer" && Boolean(e.customerId))
    );
    if (matching.length === 1) {
      return { resolved: true, ambiguous: false, entity: matching[0] };
    }
    if (matching.length > 1) {
      return {
        resolved: false,
        ambiguous: true,
        entity: null,
        clarificationPromptAr: `يوجد ${matching.length} سجلات متاحة في الجلسة (${matching
          .slice(0, 3)
          .map((m) => m.code)
          .join("، ")}). أيّهم تقصد؟`,
      };
    }
  }

  // 3. Generic follow-up using activeEntity
  if (/(نفسه|هذا|عليه|له|بخصوصه)/.test(norm) && sess.activeEntity) {
    return { resolved: true, ambiguous: false, entity: sess.activeEntity };
  }

  return { resolved: false, ambiguous: false, entity: null };
}

