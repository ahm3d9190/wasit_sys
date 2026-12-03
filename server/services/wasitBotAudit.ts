import crypto from "crypto";
import fs from "fs";
import path from "path";
import { scrubSensitiveText } from "../ai/securityScrubber.ts";

const FORENSIC_LOG_FILE = path.resolve(process.cwd(), "storage", "bot_forensic_audit.json");
const MAX_FORENSIC_RECORDS = 5000;

export type BotRiskTier = "TIER_1" | "TIER_2" | "TIER_3";

export interface BotForensicRecord {
  id: string;
  correlationId: string;
  workflowId?: string | null;
  timestamp: string;
  userId: string;
  userRole: string;
  technicalIdentity: string;
  channel: "WEB_DRAWER" | "VOICE" | "WHATSAPP" | "WATCHDOG" | "API";
  toolName: string;
  riskTier: BotRiskTier;
  targetEntityType?: string | null;
  targetEntityId?: string | null;
  // 4 Forensic Moments
  originalRequest: string;
  proposedActionArgs: Record<string, unknown>;
  securityDecision: {
    allowed: boolean;
    reason: string;
    approvalIdentity?: string | null;
  };
  observedEffect: {
    result: "SUCCESS" | "DENIED" | "FAILED" | "PENDING_APPROVAL";
    failureReason?: string | null;
    beforeState?: Record<string, unknown> | null;
    afterState?: Record<string, unknown> | null;
  };
}

function redactObjectSecrets(obj: Record<string, unknown> | null | undefined): Record<string, unknown> {
  if (!obj) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (/(password|token|secret|apiKey|credential|auth)/i.test(k)) {
      out[k] = "[REDACTED]";
    } else if (typeof v === "string") {
      out[k] = scrubSensitiveText(v);
    } else if (v && typeof v === "object" && !Array.isArray(v)) {
      out[k] = redactObjectSecrets(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function readForensicStore(): BotForensicRecord[] {
  try {
    if (!fs.existsSync(FORENSIC_LOG_FILE)) return [];
    const raw = fs.readFileSync(FORENSIC_LOG_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as BotForensicRecord[]) : [];
  } catch {
    return [];
  }
}

function writeForensicStore(records: BotForensicRecord[]): void {
  try {
    fs.mkdirSync(path.dirname(FORENSIC_LOG_FILE), { recursive: true });
    fs.writeFileSync(FORENSIC_LOG_FILE, JSON.stringify(records.slice(0, MAX_FORENSIC_RECORDS), null, 2), "utf8");
  } catch {
    // non-fatal disk write error
  }
}

export function recordBotForensicAudit(
  entry: Omit<BotForensicRecord, "id" | "timestamp" | "correlationId"> & { correlationId?: string }
): BotForensicRecord {
  const record: BotForensicRecord = {
    ...entry,
    id: crypto.randomUUID(),
    correlationId: entry.correlationId || crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    originalRequest: scrubSensitiveText(entry.originalRequest).slice(0, 500),
    proposedActionArgs: redactObjectSecrets(entry.proposedActionArgs),
    observedEffect: {
      ...entry.observedEffect,
      beforeState: entry.observedEffect.beforeState
        ? redactObjectSecrets(entry.observedEffect.beforeState)
        : null,
      afterState: entry.observedEffect.afterState
        ? redactObjectSecrets(entry.observedEffect.afterState)
        : null,
    },
  };

  const existing = readForensicStore();
  existing.unshift(record);
  writeForensicStore(existing);
  return record;
}

export function queryBotForensicAudit(filter?: {
  userId?: string;
  toolName?: string;
  riskTier?: BotRiskTier;
  limit?: number;
}): BotForensicRecord[] {
  const records = readForensicStore();
  const filtered = records.filter((r) => {
    if (filter?.userId && r.userId !== filter.userId) return false;
    if (filter?.toolName && r.toolName !== filter.toolName) return false;
    if (filter?.riskTier && r.riskTier !== filter.riskTier) return false;
    return true;
  });
  return filtered.slice(0, Math.min(500, filter?.limit || 100));
}

