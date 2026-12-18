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

