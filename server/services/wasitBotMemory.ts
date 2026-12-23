import crypto from "crypto";
import fs from "fs";
import path from "path";
import type {
  BotCustomPrompt,
  BotCustomPromptCategory,
  BotCustomPromptPriority,
  BotCustomPromptsContextPreview,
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

// ---------------------------------------------------------------------------
// Custom Prompts & Knowledge Base (`bot_custom_prompts` in PostgreSQL)
// ---------------------------------------------------------------------------

export const CUSTOM_PROMPT_MAX_TITLE_CHARS = 140;
export const CUSTOM_PROMPT_MAX_CONTENT_CHARS = 3000;
export const CUSTOM_PROMPT_CONTEXT_MAX_ITEMS = 12;
export const CUSTOM_PROMPT_CONTEXT_MAX_CHARS = 4000;
const CUSTOM_PROMPT_MAX_RECORDS = 250;

const VALID_CUSTOM_PROMPT_CATEGORIES = new Set<BotCustomPromptCategory>([
  "general",
  "customers",
  "candidates",
  "interviews",
  "whatsapp",
  "operations",
]);

function normalizeCustomPromptCategory(raw?: string): BotCustomPromptCategory {
  const val = String(raw || "general").trim().toLowerCase() as BotCustomPromptCategory;
  return VALID_CUSTOM_PROMPT_CATEGORIES.has(val) ? val : "general";
}

function normalizeCustomPromptPriority(raw?: string): BotCustomPromptPriority {
  return String(raw || "").trim().toLowerCase() === "high" ? "high" : "normal";
}

function sanitizeCustomPromptField(raw: string, maxLen: number): {
  text: string;
  injectionDetected: boolean;
} {
  const cleaned = scrubSensitiveText(String(raw || ""), { maskPhones: false }).trim();
  const injectionDetected = MEMORY_INJECTION_RE.test(cleaned);
  const neutralized = injectionDetected
    ? cleaned.replace(MEMORY_INJECTION_RE, "[BLOCKED_INJECTION_PATTERN]")
    : cleaned;
  return {
    text: neutralized.trim().slice(0, maxLen),
    injectionDetected,
  };
}

function tokenizePromptText(raw: string): Set<string> {
  const norm = normalizeArabicNlu(raw);
  if (!norm) return new Set();
  return new Set(
    norm
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2)
  );
}

function getCustomPromptsStoreArray(): BotCustomPrompt[] {
  const store = getStore();
  if (!Array.isArray(store.botCustomPrompts)) {
    store.botCustomPrompts = [];
  }
  return store.botCustomPrompts;
}

export function sortBotCustomPrompts(list: BotCustomPrompt[]): BotCustomPrompt[] {
  return [...list].sort((a, b) => {
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    if (a.priority !== b.priority) return a.priority === "high" ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

export function listBotCustomPrompts(filter?: {
  category?: BotCustomPromptCategory | "ALL";
  activeOnly?: boolean;
  search?: string;
}): BotCustomPrompt[] {
  const raw = getCustomPromptsStoreArray();
  const qNorm = normalizeArabicNlu(filter?.search || "");
  const filtered = raw.filter((p) => {
    if (filter?.activeOnly && !p.isActive) return false;
    if (filter?.category && filter.category !== "ALL" && p.category !== filter.category) {
      return false;
    }
    if (qNorm) {
      const hay = normalizeArabicNlu(`${p.title} ${p.content} ${p.category}`);
      if (!hay.includes(qNorm)) return false;
    }
    return true;
  });
  return sortBotCustomPrompts(filtered);
}

export function detectCustomPromptConflictHint(params: {
  title: string;
  content: string;
  category: BotCustomPromptCategory;
  excludeId?: string;
}): { exactDuplicate: boolean; warningAr: string | null } {
  const list = getCustomPromptsStoreArray();
  const normTitle = normalizeArabicNlu(params.title);
  const normContent = normalizeArabicNlu(params.content);
  const newTokens = tokenizePromptText(`${params.title} ${params.content}`);

  for (const existing of list) {
    if (params.excludeId && existing.id === params.excludeId) continue;
    if (existing.category !== params.category) continue;
    const exTitle = normalizeArabicNlu(existing.title);
    const exContent = normalizeArabicNlu(existing.content);
    if (exContent && exContent === normContent) {
      return {
        exactDuplicate: true,
        warningAr: `يوجد موجه مطابق بالفعل في نفس التصنيف: «${existing.title}»`,
      };
    }
    if (normTitle && exTitle === normTitle) {
      return {
        exactDuplicate: false,
        warningAr: `تنبيه: يوجد موجه بنفس العنوان داخل نفس التصنيف («${existing.title}»).`,
      };
    }
    const exTokens = tokenizePromptText(`${existing.title} ${existing.content}`);
    if (newTokens.size >= 3 && exTokens.size >= 3) {
      let overlap = 0;
      for (const tok of newTokens) {
        if (exTokens.has(tok)) overlap += 1;
      }
      const jaccard = overlap / (newTokens.size + exTokens.size - overlap);
      if (jaccard >= 0.72) {
        return {
          exactDuplicate: false,
          warningAr: `تنبيه تشابه: المحتوى قريب جداً من الموجه «${existing.title}» في نفس التصنيف.`,
        };
      }
    }
  }
  return { exactDuplicate: false, warningAr: null };
}

export function createBotCustomPrompt(input: {
  title?: string;
  content: string;
  category?: BotCustomPromptCategory;
  isActive?: boolean;
  learnContinuously?: boolean;
  priority?: BotCustomPromptPriority;
}): { prompt: BotCustomPrompt; warningAr: string | null } {
  const safeContent = sanitizeCustomPromptField(input.content, CUSTOM_PROMPT_MAX_CONTENT_CHARS);
  if (safeContent.injectionDetected) {
    throw new Error("تم رفض الموجه لاحتوائه على نمط حقن أوامر غير آمن");
  }
  if (!safeContent.text || safeContent.text.length < 3) {
    throw new Error("محتوى الموجه مطلوب (3 أحرف على الأقل)");
  }

  const derivedTitle =
    (input.title || "").trim() ||
    safeContent.text.split(/\r?\n/)[0].slice(0, 60).trim() ||
    "موجه مخصص";
  const safeTitle = sanitizeCustomPromptField(derivedTitle, CUSTOM_PROMPT_MAX_TITLE_CHARS);
  if (safeTitle.injectionDetected) {
    throw new Error("تم رفض عنوان الموجه لاحتوائه على نمط حقن أوامر غير آمن");
  }

  const category = normalizeCustomPromptCategory(input.category);
  const priority = normalizeCustomPromptPriority(input.priority);
  const conflict = detectCustomPromptConflictHint({
    title: safeTitle.text,
    content: safeContent.text,
    category,
  });

  const list = getCustomPromptsStoreArray();
  const nowIso = new Date().toISOString();
  const prompt: BotCustomPrompt = {
    id: `cp-${crypto.randomUUID().slice(0, 10)}`,
    title: safeTitle.text,
    content: safeContent.text,
    category,
    isActive: input.isActive !== undefined ? Boolean(input.isActive) : true,
    learnContinuously:
      input.learnContinuously !== undefined ? Boolean(input.learnContinuously) : true,
    priority,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  list.unshift(prompt);
  if (list.length > CUSTOM_PROMPT_MAX_RECORDS) {
    list.length = CUSTOM_PROMPT_MAX_RECORDS;
  }
  saveStore();
  return { prompt, warningAr: conflict.warningAr };
}

export function updateBotCustomPrompt(
  id: string,
  patch: Partial<{
    title: string;
    content: string;
    category: BotCustomPromptCategory;
    isActive: boolean;
    learnContinuously: boolean;
    priority: BotCustomPromptPriority;
  }>
): { prompt: BotCustomPrompt; warningAr: string | null } | null {
  const list = getCustomPromptsStoreArray();
  const existing = list.find((p) => p.id === id);
  if (!existing) return null;

  let nextTitle = existing.title;
  if (patch.title !== undefined) {
    const safeTitle = sanitizeCustomPromptField(patch.title, CUSTOM_PROMPT_MAX_TITLE_CHARS);
    if (safeTitle.injectionDetected) {
      throw new Error("تم رفض عنوان الموجه لاحتوائه على نمط حقن أوامر غير آمن");
    }
    if (!safeTitle.text) {
      throw new Error("عنوان الموجه لا يمكن أن يكون فارغاً");
    }
    nextTitle = safeTitle.text;
  }

  let nextContent = existing.content;
  if (patch.content !== undefined) {
    const safeContent = sanitizeCustomPromptField(patch.content, CUSTOM_PROMPT_MAX_CONTENT_CHARS);
    if (safeContent.injectionDetected) {
      throw new Error("تم رفض محتوى الموجه لاحتوائه على نمط حقن أوامر غير آمن");
    }
    if (!safeContent.text || safeContent.text.length < 3) {
      throw new Error("محتوى الموجه مطلوب (3 أحرف على الأقل)");
    }
    nextContent = safeContent.text;
  }

  const nextCategory =
    patch.category !== undefined ? normalizeCustomPromptCategory(patch.category) : existing.category;
  const nextPriority =
    patch.priority !== undefined ? normalizeCustomPromptPriority(patch.priority) : existing.priority;

  const conflict = detectCustomPromptConflictHint({
    title: nextTitle,
    content: nextContent,
    category: nextCategory,
    excludeId: existing.id,
  });

  existing.title = nextTitle;
  existing.content = nextContent;
  existing.category = nextCategory;
  existing.priority = nextPriority;
  if (typeof patch.isActive === "boolean") existing.isActive = patch.isActive;
  if (typeof patch.learnContinuously === "boolean") {
    existing.learnContinuously = patch.learnContinuously;
  }
  existing.updatedAt = new Date().toISOString();

  saveStore();
  return { prompt: existing, warningAr: conflict.warningAr };
}

export function deleteBotCustomPrompt(id: string): BotCustomPrompt | null {
  const list = getCustomPromptsStoreArray();
  const idx = list.findIndex((p) => p.id === id);
  if (idx === -1) return null;
  const [removed] = list.splice(idx, 1);
  saveStore();
  return removed;
}

export function importBotCustomPrompts(
  items: Array<{
    title?: string;
    content: string;
    category?: BotCustomPromptCategory;
    isActive?: boolean;
    learnContinuously?: boolean;
    priority?: BotCustomPromptPriority;
  }>
): { importedCount: number; skippedCount: number; prompts: BotCustomPrompt[] } {
  const bounded = Array.isArray(items) ? items.slice(0, 50) : [];
  let importedCount = 0;
  let skippedCount = 0;
  const imported: BotCustomPrompt[] = [];

  for (const item of bounded) {
    if (!item || typeof item.content !== "string" || item.content.trim().length < 3) {
      skippedCount += 1;
      continue;
    }
    const category = normalizeCustomPromptCategory(item.category);
    const candidateTitle =
      String(item.title || "").trim() ||
      item.content.trim().split(/\r?\n/)[0].slice(0, 60).trim() ||
      "موجه مستورد";
    const dupCheck = detectCustomPromptConflictHint({
      title: candidateTitle,
      content: item.content,
      category,
    });
    if (dupCheck.exactDuplicate) {
      skippedCount += 1;
      continue;
    }
    try {
      const { prompt } = createBotCustomPrompt({
        title: candidateTitle,
        content: item.content,
        category,
        isActive: item.isActive,
        learnContinuously: item.learnContinuously,
        priority: item.priority,
      });
      imported.push(prompt);
      importedCount += 1;
    } catch {
      skippedCount += 1;
    }
  }

  return {
    importedCount,
    skippedCount,
    prompts: imported,
  };
}

export function buildActiveCustomPromptsContext(opts?: {
  category?: BotCustomPromptCategory;
  queryText?: string;
  maxChars?: number;
  maxItems?: number;
}): BotCustomPromptsContextPreview {
  const maxChars = Math.max(400, Math.min(8000, opts?.maxChars ?? CUSTOM_PROMPT_CONTEXT_MAX_CHARS));
  const maxItems = Math.max(1, Math.min(30, opts?.maxItems ?? CUSTOM_PROMPT_CONTEXT_MAX_ITEMS));
  const activePrompts = getCustomPromptsStoreArray().filter((p) => p.isActive);

  if (activePrompts.length === 0) {
    return {
      promptBlock: "",
      activeCount: 0,
      includedCount: 0,
      charCount: 0,
      maxChars,
      truncated: false,
      includedIds: [],
    };
  }

  const queryTokens = tokenizePromptText(opts?.queryText || "");
  const scored = activePrompts
    .map((p) => {
      let score = p.priority === "high" ? 100 : 10;
      if (opts?.category && p.category === opts.category) score += 40;
      if (p.learnContinuously) score += 5;
      if (queryTokens.size > 0) {
        const pTokens = tokenizePromptText(`${p.title} ${p.content}`);
        let overlap = 0;
        for (const qt of queryTokens) {
          if (pTokens.has(qt)) overlap += 1;
        }
        score += Math.min(50, overlap * 12);
      }
      return { prompt: p, score };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.prompt.updatedAt.localeCompare(a.prompt.updatedAt);
    });

  const lines: string[] = [];
  const includedIds: string[] = [];
  let charCount = 0;
  let truncated = false;

  for (const item of scored) {
    if (includedIds.length >= maxItems) {
      truncated = true;
      break;
    }
    const p = item.prompt;
    const priorityTag = p.priority === "high" ? "أولوية عالية" : "عادي";
    const linePrefix = `- [${priorityTag} | ${p.category}] ${p.title}: `;
    const remainingBudget = maxChars - charCount - linePrefix.length - 1;
    if (remainingBudget < 40) {
      truncated = true;
      break;
    }
    const singleLineContent = p.content.replace(/\r?\n+/g, " ").replace(/\s+/g, " ").trim();
    let finalBody = singleLineContent;
    if (finalBody.length > remainingBudget) {
      finalBody = `${finalBody.slice(0, Math.max(20, remainingBudget - 1)).trim()}…`;
      truncated = true;
    }
    const line = `${linePrefix}${finalBody}`;
    lines.push(line);
    includedIds.push(p.id);
    charCount += line.length + 1;
  }

  if (includedIds.length < activePrompts.length) {
    truncated = true;
  }

  const promptBlock = lines.join("\n");
  return {
    promptBlock,
    activeCount: activePrompts.length,
    includedCount: includedIds.length,
    charCount: promptBlock.length,
    maxChars,
    truncated,
    includedIds,
  };
}

export function matchActiveCustomPrompts(
  queryText: string,
  allowedCategories?: Set<BotCustomPromptCategory>,
  limit = 2
): Array<{ prompt: BotCustomPrompt; score: number }> {
  const queryTokens = tokenizePromptText(queryText);
  const queryNorm = normalizeArabicNlu(queryText);
  if (queryTokens.size === 0 && !queryNorm) return [];

  const activePrompts = getCustomPromptsStoreArray().filter((p) => {
    if (!p.isActive) return false;
    if (allowedCategories && !allowedCategories.has(p.category)) return false;
    return true;
  });

  const matches: Array<{ prompt: BotCustomPrompt; score: number }> = [];
  for (const p of activePrompts) {
    const titleNorm = normalizeArabicNlu(p.title);
    const contentNorm = normalizeArabicNlu(p.content);
    let score = 0;
    if (titleNorm && queryNorm.includes(titleNorm)) score += 6;
    if (contentNorm && queryNorm.length >= 6 && contentNorm.includes(queryNorm)) score += 5;

    const pTokens = tokenizePromptText(`${p.title} ${p.content}`);
    for (const qt of queryTokens) {
      if (pTokens.has(qt)) score += 1.5;
    }
    if (p.priority === "high" && score > 0) score += 1;

    if (score >= 3) {
      matches.push({ prompt: p, score });
    }
  }

  return matches
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, limit));
}

