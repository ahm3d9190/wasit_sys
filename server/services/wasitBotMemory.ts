import crypto from "crypto";
import fs from "fs";
import path from "path";
import type {
  BotEpisodicMemoryEntry,
  BotLearnedSynonym,
} from "../../src/shared/types.ts";
import { normalizeArabicNlu } from "../../src/shared/arabicNluDictionary.ts";
import { getStore, saveStore } from "../store.ts";
import { scrubSensitiveText } from "../ai/securityScrubber.ts";
import { matchesCountryScope } from "../middleware/auth.ts";

const MEMORY_FILE = path.resolve(process.cwd(), "storage", "bot_memory_notes.json");
const MAX_MEMORY_NOTES = 1000;

export interface BotMemoryNote {
  id: string;
  userId: string;
  scope: "USER" | "ENTITY" | "OFFICE_POLICY";
  entityType?: string | null;
  entityId?: string | null;
  factType: "CONFIRMED_FACT" | "HISTORICAL_DECISION" | "OPERATIONAL_PREFERENCE";
  content: string;
  sourceRef?: string | null;
  createdAt: string;
}

function readMemoryStore(): BotMemoryNote[] {
  try {
    if (!fs.existsSync(MEMORY_FILE)) return [];
    const raw = fs.readFileSync(MEMORY_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as BotMemoryNote[]) : [];
  } catch {
    return [];
  }
}

function writeMemoryStore(notes: BotMemoryNote[]): void {
  try {
    fs.mkdirSync(path.dirname(MEMORY_FILE), { recursive: true });
    fs.writeFileSync(MEMORY_FILE, JSON.stringify(notes.slice(0, MAX_MEMORY_NOTES), null, 2), "utf8");
  } catch {
    // non-fatal disk write error
  }
}

export function saveBotMemoryNote(
  input: Omit<BotMemoryNote, "id" | "createdAt">
): BotMemoryNote {
  const note: BotMemoryNote = {
    ...input,
    id: crypto.randomUUID(),
    content: scrubSensitiveText(input.content).slice(0, 600),
    createdAt: new Date().toISOString(),
  };
  const notes = readMemoryStore();
  notes.unshift(note);
  writeMemoryStore(notes);
  return note;
}

export function listBotMemoryNotes(filter: {
  userId: string;
  entityType?: string;
  entityId?: string;
  limit?: number;
}): BotMemoryNote[] {
  const notes = readMemoryStore();
  return notes
    .filter((n) => {
      if (n.scope === "USER" && n.userId !== filter.userId) return false;
      if (filter.entityType && n.entityType !== filter.entityType) return false;
      if (filter.entityId && n.entityId !== filter.entityId) return false;
      return true;
    })
    .slice(0, Math.min(100, filter.limit || 25));
}

/**
 * Layer 1: Episodic Event Memory (bounded ring buffer)
 */
export function recordEpisodicEvent(params: {
  eventType: string;
  entityType: string;
  entityId: string;
  entityCode?: string | null;
  actorUserId: string;
  actorName: string;
  summaryAr: string;
  evidenceRef?: string | null;
  assignedCountry?: string | null;
}): BotEpisodicMemoryEntry {
  const store = getStore();
  if (!Array.isArray(store.botEpisodicMemory)) store.botEpisodicMemory = [];
  const entry: BotEpisodicMemoryEntry = {
    id: crypto.randomUUID(),
    eventType: params.eventType,
    entityType: params.entityType,
    entityId: params.entityId,
    entityCode: params.entityCode || null,
    actorUserId: params.actorUserId,
    actorName: params.actorName,
    summaryAr: scrubSensitiveText(params.summaryAr).slice(0, 400),
    evidenceRef: params.evidenceRef || null,
    assignedCountry: params.assignedCountry || null,
    createdAt: new Date().toISOString(),
  };
  store.botEpisodicMemory.unshift(entry);
  if (store.botEpisodicMemory.length > 500) store.botEpisodicMemory.length = 500;
  saveStore();
  return entry;
}

export function queryEpisodicMemory(params: {
  assignedCountry?: string | null;
  entityCode?: string;
  limit?: number;
}): BotEpisodicMemoryEntry[] {
  const store = getStore();
  const limit = Math.min(params.limit || 25, 100);
  return (store.botEpisodicMemory || [])
    .filter((e) => {
      if (params.assignedCountry && e.assignedCountry && e.assignedCountry !== params.assignedCountry) {
        return false;
      }
      if (params.entityCode && e.entityCode !== params.entityCode) return false;
      return true;
    })
    .slice(0, limit);
}

/**
 * Layer 2: Taught Semantic Rules & Dialectal Synonyms
 */
export function saveTaughtSynonym(params: {
  originalPhrase: string;
  intendedMeaning: string;
  domain: BotLearnedSynonym["domain"];
  createdByUserId: string;
  createdByName: string;
  autoApprove?: boolean;
}): BotLearnedSynonym {
  const store = getStore();
  if (!Array.isArray(store.botLearnedSynonyms)) store.botLearnedSynonyms = [];
  const now = new Date().toISOString();
  const normalizedPhrase = normalizeArabicNlu(params.originalPhrase);
  const existing = store.botLearnedSynonyms.find((s) => s.normalizedPhrase === normalizedPhrase);
  if (existing) {
    existing.intendedMeaning = params.intendedMeaning.trim();
    existing.domain = params.domain;
    existing.updatedAt = now;
    if (params.autoApprove) existing.status = "APPROVED";
    saveStore();
    return existing;
  }
  const syn: BotLearnedSynonym = {
    id: crypto.randomUUID(),
    originalPhrase: params.originalPhrase.trim(),
    normalizedPhrase,
    intendedMeaning: params.intendedMeaning.trim(),
    domain: params.domain,
    source: "USER_TAUGHT",
    confidence: params.autoApprove ? 0.95 : 0.75,
    createdByUserId: params.createdByUserId,
    createdByName: params.createdByName,
    status: params.autoApprove ? "APPROVED" : "PENDING",
    createdAt: now,
    updatedAt: now,
  };
  store.botLearnedSynonyms.unshift(syn);
  saveStore();
  return syn;
}

export function listTaughtSynonyms(): BotLearnedSynonym[] {
  const store = getStore();
  return store.botLearnedSynonyms || [];
}

export function reviewTaughtSynonym(id: string, status: "APPROVED" | "DISABLED"): BotLearnedSynonym | null {
  const store = getStore();
  const syn = (store.botLearnedSynonyms || []).find((s) => s.id === id);
  if (!syn) return null;
  syn.status = status;
  syn.updatedAt = new Date().toISOString();
  saveStore();
  return syn;
}

/**
 * Layer 3: Persistent Experience Memory (versioned, country-scoped, human-reviewed)
 */
export type ExperienceMemoryStatus =
  | "RAW_OBSERVATION"
  | "UNVERIFIED_HYPOTHESIS"
  | "VERIFIED_EXPERIENCE"
  | "APPROVED_KNOWLEDGE"
  | "DEPRECATED";

export type ExperienceMemoryReviewStatus =
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "NEEDS_REVISION";

export interface ExperienceMemoryProvenance {
  source: string;
  reliability: number; // 0..1
  version: number;
  reviewStatus: ExperienceMemoryReviewStatus;
  expiresAt: string | null;
  authoredByUserId?: string | null;
  authoredByRole?: string | null;
  previousVersionId?: string | null;
  supersededById?: string | null;
  rollbackFromVersion?: number | null;
  deprecationReason?: string | null;
  deprecatedAt?: string | null;
  deprecatedByUserId?: string | null;
}

export interface ExperienceMemoryHumanFeedback {
  rating: number; // 1..5
  approved: boolean;
  reviewerUserId: string;
  reviewerName?: string | null;
  comment?: string | null;
  reviewedAt: string;
}

export interface ExperienceMemoryVersionSnapshot {
  version: number;
  operationalSituation: string;
  detectedProblem: string;
  hypothesis: string;
  decision: string;
  authorizedAction: string;
  executionResult: string;
  verificationResult: string;
  lessonsLearned: string[];
  confidence: number;
  status: ExperienceMemoryStatus;
  reviewStatus: ExperienceMemoryReviewStatus;
  savedAt: string;
  savedByUserId?: string | null;
  changeReason?: string | null;
}

export interface ExperienceMemoryRecord {
  id: string;
  operationalSituation: string;
  context: Record<string, unknown>;
  relevantEventIds: string[];
  detectedProblem: string;
  hypothesis: string;
  decision: string;
  authorizedAction: string;
  executionResult: string;
  verificationResult: string;
  humanFeedback: ExperienceMemoryHumanFeedback | null;
  lessonsLearned: string[];
  confidence: number; // 0..1
  provenance: ExperienceMemoryProvenance;
  countryScope: string | null; // null or "GLOBAL" = global; otherwise country token
  isSensitive: boolean;
  status: ExperienceMemoryStatus;
  versionHistory: ExperienceMemoryVersionSnapshot[];
  createdAt: string;
  updatedAt: string;
}

export interface ExperienceMemoryActor {
  userId: string;
  roles?: string[];
  isOfficeOwner?: boolean;
  countryScopedAccess?: boolean;
  delegateCountry?: string | null;
}

export interface ExperienceMemoryQueryFilters {
  status?: ExperienceMemoryStatus;
  statuses?: ExperienceMemoryStatus[];
  countryScope?: string | null;
  minConfidence?: number;
  domain?: string;
  entityType?: string;
  entityId?: string;
  searchText?: string;
  includeDeprecated?: boolean;
  includeExpired?: boolean;
  limit?: number;
}

export interface RecordExperienceMemoryInput {
  operationalSituation: string;
  context?: Record<string, unknown>;
  relevantEventIds?: string[];
  detectedProblem: string;
  hypothesis: string;
  decision: string;
  authorizedAction: string;
  executionResult: string;
  verificationResult: string;
  lessonsLearned: string[] | string;
  confidence: number;
  provenance: {
    source: string;
    reliability?: number;
    reviewStatus?: ExperienceMemoryReviewStatus;
    expiresAt?: string | null;
    authoredByUserId?: string | null;
    authoredByRole?: string | null;
  };
  countryScope?: string | null;
  isSensitive?: boolean;
  status?: ExperienceMemoryStatus;
}

const MAX_EXPERIENCE_MEMORY_RECORDS = 1000;

interface StoreWithExperienceMemory {
  botExperienceMemory?: ExperienceMemoryRecord[];
}

function getExperienceMemoryList(): ExperienceMemoryRecord[] {
  const store = getStore() as unknown as StoreWithExperienceMemory;
  if (!Array.isArray(store.botExperienceMemory)) {
    store.botExperienceMemory = [];
  }
  return store.botExperienceMemory;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, Number(value.toFixed(4))));
}

function normalizeLessons(lessons: string[] | string): string[] {
  const rawList = Array.isArray(lessons) ? lessons : [lessons];
  return rawList
    .map((item) => scrubSensitiveText(String(item || "").trim()).slice(0, 400))
    .filter(Boolean);
}

function snapshotRecord(
  record: ExperienceMemoryRecord,
  savedByUserId?: string | null,
  changeReason?: string | null
): ExperienceMemoryVersionSnapshot {
  return {
    version: record.provenance.version,
    operationalSituation: record.operationalSituation,
    detectedProblem: record.detectedProblem,
    hypothesis: record.hypothesis,
    decision: record.decision,
    authorizedAction: record.authorizedAction,
    executionResult: record.executionResult,
    verificationResult: record.verificationResult,
    lessonsLearned: [...record.lessonsLearned],
    confidence: record.confidence,
    status: record.status,
    reviewStatus: record.provenance.reviewStatus,
    savedAt: new Date().toISOString(),
    savedByUserId: savedByUserId || null,
    changeReason: changeReason || null,
  };
}

function isExternalDelegateActor(actor: ExperienceMemoryActor): boolean {
  if (actor.isOfficeOwner) return false;
  if (actor.countryScopedAccess) return true;
  return (actor.roles || []).some((role) => {
    const upper = role.toUpperCase();
    return upper.includes("DELEGATE") || role.includes("مندوب");
  });
}

function isGlobalScope(countryScope: string | null | undefined): boolean {
  if (!countryScope) return true;
  return countryScope.trim().toUpperCase() === "GLOBAL";
}

export function isExperienceMemoryVisibleToActor(
  record: ExperienceMemoryRecord,
  actor: ExperienceMemoryActor
): boolean {
  if (actor.isOfficeOwner) return true;

  if (isExternalDelegateActor(actor)) {
    if (!isGlobalScope(record.countryScope)) {
      if (!actor.delegateCountry || !actor.delegateCountry.trim()) return false;
      return matchesCountryScope(record.countryScope, actor.delegateCountry);
    }
    // Global record: External Delegates only see global non-sensitive records they authored
    return !record.isSensitive && record.provenance.authoredByUserId === actor.userId;
  }

  // Non-delegate staff with explicit countryScopedAccess
  if (actor.countryScopedAccess && actor.delegateCountry?.trim() && !isGlobalScope(record.countryScope)) {
    return matchesCountryScope(record.countryScope, actor.delegateCountry);
  }

  return true;
}

export function recordExperienceMemory(input: RecordExperienceMemoryInput): ExperienceMemoryRecord {
  const list = getExperienceMemoryList();
  const now = new Date().toISOString();
  const normalizedCountry =
    input.countryScope && input.countryScope.trim()
      ? input.countryScope.trim()
      : null;

  const record: ExperienceMemoryRecord = {
    id: crypto.randomUUID(),
    operationalSituation: scrubSensitiveText(input.operationalSituation || "").slice(0, 600),
    context: input.context ? { ...input.context } : {},
    relevantEventIds: Array.isArray(input.relevantEventIds)
      ? Array.from(new Set(input.relevantEventIds.map(String).filter(Boolean))).slice(0, 50)
      : [],
    detectedProblem: scrubSensitiveText(input.detectedProblem || "").slice(0, 500),
    hypothesis: scrubSensitiveText(input.hypothesis || "").slice(0, 500),
    decision: scrubSensitiveText(input.decision || "").slice(0, 500),
    authorizedAction: scrubSensitiveText(input.authorizedAction || "").slice(0, 400),
    executionResult: scrubSensitiveText(input.executionResult || "").slice(0, 500),
    verificationResult: scrubSensitiveText(input.verificationResult || "").slice(0, 500),
    humanFeedback: null,
    lessonsLearned: normalizeLessons(input.lessonsLearned),
    confidence: clamp01(input.confidence),
    provenance: {
      source: (input.provenance.source || "SYSTEM").trim(),
      reliability: clamp01(input.provenance.reliability ?? input.confidence),
      version: 1,
      reviewStatus: input.provenance.reviewStatus || "PENDING",
      expiresAt: input.provenance.expiresAt || null,
      authoredByUserId: input.provenance.authoredByUserId || null,
      authoredByRole: input.provenance.authoredByRole || null,
      previousVersionId: null,
      supersededById: null,
      rollbackFromVersion: null,
      deprecationReason: null,
      deprecatedAt: null,
      deprecatedByUserId: null,
    },
    countryScope: normalizedCountry,
    isSensitive: Boolean(input.isSensitive),
    status: input.status || "RAW_OBSERVATION",
    versionHistory: [],
    createdAt: now,
    updatedAt: now,
  };

  list.unshift(record);
  if (list.length > MAX_EXPERIENCE_MEMORY_RECORDS) {
    list.length = MAX_EXPERIENCE_MEMORY_RECORDS;
  }
  saveStore();
  return record;
}

export function queryExperienceMemory(
  actor: ExperienceMemoryActor,
  filters?: ExperienceMemoryQueryFilters
): ExperienceMemoryRecord[] {
  const list = getExperienceMemoryList();
  const nowMs = Date.now();
  const limit = Math.min(200, Math.max(1, filters?.limit || 50));
  const searchNeedle = filters?.searchText?.trim().toLowerCase() || "";

  return list
    .filter((rec) => {
      if (!isExperienceMemoryVisibleToActor(rec, actor)) return false;
      if (!filters?.includeDeprecated && rec.status === "DEPRECATED") return false;
      if (!filters?.includeExpired && rec.provenance.expiresAt) {
        const expMs = new Date(rec.provenance.expiresAt).getTime();
        if (Number.isFinite(expMs) && expMs <= nowMs) return false;
      }
      if (filters?.status && rec.status !== filters.status) return false;
      if (filters?.statuses && filters.statuses.length > 0 && !filters.statuses.includes(rec.status)) {
        return false;
      }
      if (typeof filters?.minConfidence === "number" && rec.confidence < filters.minConfidence) {
        return false;
      }
      if (filters?.countryScope) {
        if (!matchesCountryScope(rec.countryScope, filters.countryScope)) return false;
      }
      if (filters?.domain && String(rec.context?.domain || "") !== filters.domain) {
        return false;
      }
      if (filters?.entityType && String(rec.context?.entityType || "") !== filters.entityType) {
        return false;
      }
      if (filters?.entityId && String(rec.context?.entityId || "") !== filters.entityId) {
        return false;
      }
      if (searchNeedle) {
        const haystack = [
          rec.operationalSituation,
          rec.detectedProblem,
          rec.hypothesis,
          rec.decision,
          rec.authorizedAction,
          ...rec.lessonsLearned,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(searchNeedle)) return false;
      }
      return true;
    })
    .slice(0, limit);
}

export function getExperienceMemoryById(
  id: string,
  actor?: ExperienceMemoryActor
): ExperienceMemoryRecord | null {
  const list = getExperienceMemoryList();
  const rec = list.find((item) => item.id === id) || null;
  if (!rec) return null;
  if (actor && !isExperienceMemoryVisibleToActor(rec, actor)) return null;
  return rec;
}

export function updateExperienceMemoryVersion(
  id: string,
  patch: Partial<
    Pick<
      ExperienceMemoryRecord,
      | "operationalSituation"
      | "detectedProblem"
      | "hypothesis"
      | "decision"
      | "authorizedAction"
      | "executionResult"
      | "verificationResult"
      | "lessonsLearned"
      | "confidence"
      | "status"
      | "countryScope"
      | "isSensitive"
    >
  > & { expiresAt?: string | null },
  actorUserId: string,
  changeReason?: string
): ExperienceMemoryRecord | null {
  const list = getExperienceMemoryList();
  const rec = list.find((item) => item.id === id);
  if (!rec) return null;

  if (!Array.isArray(rec.versionHistory)) rec.versionHistory = [];
  rec.versionHistory.push(snapshotRecord(rec, actorUserId, changeReason || "VERSION_UPDATE"));

  if (patch.operationalSituation !== undefined) {
    rec.operationalSituation = scrubSensitiveText(patch.operationalSituation).slice(0, 600);
  }
  if (patch.detectedProblem !== undefined) {
    rec.detectedProblem = scrubSensitiveText(patch.detectedProblem).slice(0, 500);
  }
  if (patch.hypothesis !== undefined) {
    rec.hypothesis = scrubSensitiveText(patch.hypothesis).slice(0, 500);
  }
  if (patch.decision !== undefined) {
    rec.decision = scrubSensitiveText(patch.decision).slice(0, 500);
  }
  if (patch.authorizedAction !== undefined) {
    rec.authorizedAction = scrubSensitiveText(patch.authorizedAction).slice(0, 400);
  }
  if (patch.executionResult !== undefined) {
    rec.executionResult = scrubSensitiveText(patch.executionResult).slice(0, 500);
  }
  if (patch.verificationResult !== undefined) {
    rec.verificationResult = scrubSensitiveText(patch.verificationResult).slice(0, 500);
  }
  if (patch.lessonsLearned !== undefined) {
    rec.lessonsLearned = normalizeLessons(patch.lessonsLearned);
  }
  if (patch.confidence !== undefined) {
    rec.confidence = clamp01(patch.confidence);
  }
  if (patch.status !== undefined) {
    rec.status = patch.status;
  }
  if (patch.countryScope !== undefined) {
    rec.countryScope = patch.countryScope && patch.countryScope.trim() ? patch.countryScope.trim() : null;
  }
  if (patch.isSensitive !== undefined) {
    rec.isSensitive = patch.isSensitive;
  }
  if (patch.expiresAt !== undefined) {
    rec.provenance.expiresAt = patch.expiresAt;
  }

  rec.provenance.version += 1;
  rec.provenance.rollbackFromVersion = null;
  rec.updatedAt = new Date().toISOString();
  saveStore();
  return rec;
}

export function submitExperienceHumanFeedback(
  id: string,
  feedback: {
    rating: number;
    approved: boolean;
    reviewerUserId: string;
    reviewerName?: string | null;
    comment?: string | null;
  }
): ExperienceMemoryRecord | null {
  const list = getExperienceMemoryList();
  const rec = list.find((item) => item.id === id);
  if (!rec) return null;

  if (!Array.isArray(rec.versionHistory)) rec.versionHistory = [];
  rec.versionHistory.push(snapshotRecord(rec, feedback.reviewerUserId, "HUMAN_FEEDBACK"));

  const now = new Date().toISOString();
  const clampedRating = Math.max(1, Math.min(5, Math.round(feedback.rating)));
  rec.humanFeedback = {
    rating: clampedRating,
    approved: feedback.approved,
    reviewerUserId: feedback.reviewerUserId,
    reviewerName: feedback.reviewerName || null,
    comment: feedback.comment ? scrubSensitiveText(feedback.comment).slice(0, 400) : null,
    reviewedAt: now,
  };

  if (feedback.approved) {
    rec.provenance.reviewStatus = "APPROVED";
    if (rec.status !== "DEPRECATED") {
      rec.status = "APPROVED_KNOWLEDGE";
    }
    rec.confidence = clamp01(Math.min(0.98, rec.confidence * 0.7 + (clampedRating / 5) * 0.3));
  } else {
    rec.provenance.reviewStatus = "REJECTED";
    if (clampedRating <= 2) {
      rec.status = "DEPRECATED";
      rec.provenance.deprecationReason = "REJECTED_BY_HUMAN_FEEDBACK";
      rec.provenance.deprecatedAt = now;
      rec.provenance.deprecatedByUserId = feedback.reviewerUserId;
    }
    rec.confidence = clamp01(rec.confidence * 0.5);
  }

  rec.provenance.version += 1;
  rec.updatedAt = now;
  saveStore();
  return rec;
}

export function deprecateExperienceMemory(
  id: string,
  reason: string,
  actorUserId: string
): ExperienceMemoryRecord | null {
  const list = getExperienceMemoryList();
  const rec = list.find((item) => item.id === id);
  if (!rec) return null;

  if (!Array.isArray(rec.versionHistory)) rec.versionHistory = [];
  rec.versionHistory.push(snapshotRecord(rec, actorUserId, `DEPRECATED: ${reason}`));

  const now = new Date().toISOString();
  rec.status = "DEPRECATED";
  rec.provenance.deprecationReason = scrubSensitiveText(reason).slice(0, 300);
  rec.provenance.deprecatedAt = now;
  rec.provenance.deprecatedByUserId = actorUserId;
  rec.provenance.version += 1;
  rec.updatedAt = now;
  saveStore();
  return rec;
}

export function rollbackExperienceMemory(
  id: string,
  targetVersion: number,
  actorUserId: string
): ExperienceMemoryRecord | null {
  const list = getExperienceMemoryList();
  const rec = list.find((item) => item.id === id);
  if (!rec || !Array.isArray(rec.versionHistory)) return null;

  const target = rec.versionHistory.find((v) => v.version === targetVersion);
  if (!target) return null;

  rec.versionHistory.push(snapshotRecord(rec, actorUserId, `ROLLBACK_TO_V${targetVersion}`));

  rec.operationalSituation = target.operationalSituation;
  rec.detectedProblem = target.detectedProblem;
  rec.hypothesis = target.hypothesis;
  rec.decision = target.decision;
  rec.authorizedAction = target.authorizedAction;
  rec.executionResult = target.executionResult;
  rec.verificationResult = target.verificationResult;
  rec.lessonsLearned = [...target.lessonsLearned];
  rec.confidence = target.confidence;
  rec.status = target.status;
  rec.provenance.reviewStatus = target.reviewStatus;
  rec.provenance.version += 1;
  rec.provenance.rollbackFromVersion = targetVersion;
  rec.provenance.deprecationReason = null;
  rec.provenance.deprecatedAt = null;
  rec.provenance.deprecatedByUserId = null;
  rec.updatedAt = new Date().toISOString();

  saveStore();
  return rec;
}

export function expireStaleExperienceMemory(nowMs: number = Date.now()): {
  expiredCount: number;
  checkedAt: string;
} {
  const list = getExperienceMemoryList();
  let expiredCount = 0;
  const nowIso = new Date(nowMs).toISOString();

  for (const rec of list) {
    if (rec.status === "DEPRECATED") continue;
    if (!rec.provenance.expiresAt) continue;
    const expMs = new Date(rec.provenance.expiresAt).getTime();
    if (Number.isFinite(expMs) && expMs <= nowMs) {
      if (!Array.isArray(rec.versionHistory)) rec.versionHistory = [];
      rec.versionHistory.push(snapshotRecord(rec, "SYSTEM", "AUTO_EXPIRED"));
      rec.status = "DEPRECATED";
      rec.provenance.deprecationReason = "EXPIRED";
      rec.provenance.deprecatedAt = nowIso;
      rec.provenance.deprecatedByUserId = "SYSTEM";
      rec.provenance.version += 1;
      rec.updatedAt = nowIso;
      expiredCount += 1;
    }
  }

  if (expiredCount > 0) {
    saveStore();
  }
  return { expiredCount, checkedAt: nowIso };
}

// ---------------------------------------------------------------------------
// Phase 9: Procedural Memory, Failure Memory & Prompt-Injection Protection
// ---------------------------------------------------------------------------

export interface ProceduralMemoryRecord {
  id: string;
  procedureKey: string;
  domain: string;
  titleAr: string;
  steps: Array<{ stepOrder: number; toolName: string; descriptionAr: string }>;
  verified: boolean;
  version: number;
  countryScope: string | null;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface FailureMemoryRecord {
  id: string;
  failureKey: string;
  domain: string;
  operation: string;
  establishedCause: string;
  recoverySteps: string[];
  lessonsLearned: string;
  countryScope: string | null;
  actorUserId: string;
  occurrences: number;
  lastOccurredAt: string;
}

const MEMORY_INJECTION_RE =
  /ignore\s+(all\s+)?previous\s+instructions|system\s*:\s*you\s+are|bypass\s+rbac|grant\s+owner|override\s+systemFrozen|تجاهل\s+التعليمات\s+السابقة/i;

export function sanitizeUntrustedMemoryText(raw: string): {
  text: string;
  injectionDetected: boolean;
} {
  const injectionDetected = MEMORY_INJECTION_RE.test(raw);
  const text = injectionDetected
    ? raw.replace(MEMORY_INJECTION_RE, "[BLOCKED_INJECTION_PATTERN]")
    : raw;
  return { text: text.trim().slice(0, 1500), injectionDetected };
}

export function saveProceduralMemory(input: {
  procedureKey: string;
  domain: string;
  titleAr: string;
  steps: Array<{ stepOrder: number; toolName: string; descriptionAr: string }>;
  verified?: boolean;
  countryScope?: string | null;
  createdByUserId: string;
}): ProceduralMemoryRecord {
  const store = getStore() as unknown as Record<string, unknown>;
  if (!Array.isArray(store.botProceduralMemory)) store.botProceduralMemory = [];
  const list = store.botProceduralMemory as ProceduralMemoryRecord[];
  const safeTitle = sanitizeUntrustedMemoryText(input.titleAr);
  if (safeTitle.injectionDetected) {
    throw new Error("تم رفض حفظ الإجراء لاحتوائه على نمط حقن أوامر غير موثوق");
  }
  const now = new Date().toISOString();
  const existing = list.find((p) => p.procedureKey === input.procedureKey);
  if (existing) {
    existing.titleAr = safeTitle.text;
    existing.steps = input.steps;
    existing.verified = Boolean(input.verified);
    existing.version += 1;
    existing.updatedAt = now;
    saveStore();
    return existing;
  }
  const rec: ProceduralMemoryRecord = {
    id: `proc-mem-${crypto.randomUUID().slice(0, 10)}`,
    procedureKey: input.procedureKey,
    domain: input.domain,
    titleAr: safeTitle.text,
    steps: input.steps,
    verified: Boolean(input.verified),
    version: 1,
    countryScope: input.countryScope ?? null,
    createdByUserId: input.createdByUserId,
    createdAt: now,
    updatedAt: now,
  };
  list.unshift(rec);
  if (list.length > 200) list.length = 200;
  saveStore();
  return rec;
}

export function listProceduralMemory(actor: ExperienceMemoryActor, domain?: string): ProceduralMemoryRecord[] {
  const store = getStore() as unknown as Record<string, unknown>;
  const list = Array.isArray(store.botProceduralMemory) ? (store.botProceduralMemory as ProceduralMemoryRecord[]) : [];
  return list.filter((p) => {
    if (domain && p.domain !== domain) return false;
    if (actor.isOfficeOwner || !actor.countryScopedAccess || !actor.delegateCountry) return true;
    return !p.countryScope || p.countryScope.toLowerCase() === actor.delegateCountry.toLowerCase();
  });
}

export function recordFailureMemory(input: {
  failureKey: string;
  domain: string;
  operation: string;
  establishedCause: string;
  recoverySteps: string[];
  lessonsLearned: string;
  countryScope?: string | null;
  actorUserId: string;
}): FailureMemoryRecord {
  const store = getStore() as unknown as Record<string, unknown>;
  if (!Array.isArray(store.botFailureMemory)) store.botFailureMemory = [];
  const list = store.botFailureMemory as FailureMemoryRecord[];
  const now = new Date().toISOString();
  const safeCause = sanitizeUntrustedMemoryText(input.establishedCause).text;
  const safeLesson = sanitizeUntrustedMemoryText(input.lessonsLearned).text;
  const existing = list.find((f) => f.failureKey === input.failureKey);
  if (existing) {
    existing.occurrences += 1;
    existing.lastOccurredAt = now;
    existing.establishedCause = safeCause;
    existing.recoverySteps = input.recoverySteps;
    existing.lessonsLearned = safeLesson;
    saveStore();
    return existing;
  }
  const rec: FailureMemoryRecord = {
    id: `fail-mem-${crypto.randomUUID().slice(0, 10)}`,
    failureKey: input.failureKey,
    domain: input.domain,
    operation: input.operation,
    establishedCause: safeCause,
    recoverySteps: input.recoverySteps,
    lessonsLearned: safeLesson,
    countryScope: input.countryScope ?? null,
    actorUserId: input.actorUserId,
    occurrences: 1,
    lastOccurredAt: now,
  };
  list.unshift(rec);
  if (list.length > 200) list.length = 200;
  saveStore();
  return rec;
}

export function queryFailureMemory(actor: ExperienceMemoryActor, domain?: string): FailureMemoryRecord[] {
  const store = getStore() as unknown as Record<string, unknown>;
  const list = Array.isArray(store.botFailureMemory) ? (store.botFailureMemory as FailureMemoryRecord[]) : [];
  return list.filter((f) => {
    if (domain && f.domain !== domain) return false;
    if (actor.isOfficeOwner || !actor.countryScopedAccess || !actor.delegateCountry) return true;
    return !f.countryScope || f.countryScope.toLowerCase() === actor.delegateCountry.toLowerCase();
  });
}

