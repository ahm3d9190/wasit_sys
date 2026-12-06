import crypto from "crypto";
import fs from "fs";
import path from "path";

const OPT_OUT_FILE = path.resolve(process.cwd(), "storage", "whatsapp_opt_outs.json");

interface IdempotencyEntry {
  messageId: string;
  createdAtMs: number;
}

const recentIdempotencyCache = new Map<string, IdempotencyEntry>();
const accountSendTimestamps = new Map<string, number[]>();

const IDEMPOTENCY_TTL_MS = 60_000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_PER_MIN = 30;

function normalizePhoneTail(raw?: string | null): string {
  const digits = String(raw || "").replace(/\D+/g, "");
  return digits.length >= 9 ? digits.slice(-9) : digits;
}

function loadOptOutSet(): Set<string> {
  try {
    if (!fs.existsSync(OPT_OUT_FILE)) return new Set<string>();
    const raw = fs.readFileSync(OPT_OUT_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.map((p) => String(p)));
    }
  } catch {
    // ignore corrupt opt-out file
  }
  return new Set<string>();
}

function saveOptOutSet(set: Set<string>): void {
  try {
    fs.mkdirSync(path.dirname(OPT_OUT_FILE), { recursive: true });
    fs.writeFileSync(OPT_OUT_FILE, JSON.stringify(Array.from(set), null, 2), "utf8");
  } catch {
    // ignore write failure
  }
}

export function isPhoneOptedOut(phone?: string | null): boolean {
  const tail = normalizePhoneTail(phone);
  if (!tail) return false;
  return loadOptOutSet().has(tail);
}

export function setPhoneOptOut(phone: string, optedOut: boolean): void {
  const tail = normalizePhoneTail(phone);
  if (!tail) return;
  const set = loadOptOutSet();
  if (optedOut) {
    set.add(tail);
  } else {
    set.delete(tail);
  }
  saveOptOutSet(set);
}

export function detectOptOutKeyword(text?: string | null): boolean {
  const norm = String(text || "").trim().toLowerCase();
  if (!norm) return false;
  return /^(stop|unsubscribe|optout|opt-out|إيقاف|توقف|الغاء الاشتراك|إلغاء الاشتراك|لا ترسل)$/i.test(norm);
}

export function buildSendIdempotencyKey(params: {
  explicitKey?: string;
  accountId: string;
  target: string;
  text?: string;
  attachmentName?: string;
}): string {
  if (params.explicitKey && params.explicitKey.trim()) {
    return params.explicitKey.trim();
  }
  const digest = crypto
    .createHash("sha256")
    .update(`${params.accountId}|${params.target}|${params.text || ""}|${params.attachmentName || ""}`)
    .digest("hex")
    .slice(0, 24);
  return `auto:${digest}`;
}

export function checkDuplicateSend(key: string): { duplicate: boolean; existingMessageId?: string } {
  const now = Date.now();
  for (const [k, entry] of recentIdempotencyCache.entries()) {
    if (now - entry.createdAtMs > IDEMPOTENCY_TTL_MS) {
      recentIdempotencyCache.delete(k);
    }
  }
  const hit = recentIdempotencyCache.get(key);
  if (hit && now - hit.createdAtMs <= IDEMPOTENCY_TTL_MS) {
    return { duplicate: true, existingMessageId: hit.messageId };
  }
  return { duplicate: false };
}

export function registerSentIdempotency(key: string, messageId: string): void {
  recentIdempotencyCache.set(key, { messageId, createdAtMs: Date.now() });
}

export function checkWhatsAppRateLimit(accountId: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const list = (accountSendTimestamps.get(accountId) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (list.length >= RATE_LIMIT_MAX_PER_MIN) {
    const oldest = list[0];
    const retryAfterSec = Math.max(1, Math.ceil((RATE_LIMIT_WINDOW_MS - (now - oldest)) / 1000));
    accountSendTimestamps.set(accountId, list);
    return { allowed: false, retryAfterSec };
  }
  list.push(now);
  accountSendTimestamps.set(accountId, list);
  return { allowed: true };
}

export async function sendWithExponentialBackoff<T>(
  operation: () => Promise<T>,
  maxAttempts = 3
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        const delayMs = 450 * Math.pow(2, attempt - 1);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
  throw lastError;
}

