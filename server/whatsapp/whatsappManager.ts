import fs from "fs";
import path from "path";
import crypto from "crypto";
import pino from "pino";
import QRCode from "qrcode";
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
  type WASocket,
} from "@whiskeysockets/baileys";
import { ensureDefaultWhatsAppState, getActiveStorageDir, getStore, readDocumentBuffer, saveStore } from "../store.ts";
import { broadcastDataChange } from "../sse.ts";
import { recordEntityActivity } from "../helpers/domainHelpers.ts";
import { emitDomainEvent } from "../services/wasitEventEngine.ts";
import {
  buildSendIdempotencyKey,
  checkDuplicateSend,
  checkWhatsAppRateLimit,
  isPhoneOptedOut,
  registerSentIdempotency,
  sendWithExponentialBackoff,
} from "./whatsappReliability.ts";
import { processInboundWhatsAppIntelligence } from "./whatsappIntelligence.ts";
import { handleInboundWhatsAppVoiceNote } from "./whatsappVoiceHandler.ts";
import type {
  WhatsAppAccountRecord,
  WhatsAppChatThread,
  WhatsAppLinkMethod,
  WhatsAppMessageRecord,
} from "../../src/shared/types.ts";

const logger = pino({ level: "silent" });
const activeSockets = new Map<string, WASocket>();
const manualDisconnects = new Set<string>();
const manuallyEndedSockets = new WeakSet<WASocket>();

export interface MockWhatsAppTransport {
  mode: "MOCK";
  sendMessage: (
    jid: string,
    payload: { text?: string; image?: Buffer; document?: Buffer; caption?: string; mimetype?: string; fileName?: string }
  ) => Promise<{ key?: { id?: string | null } }>;
}

let mockTransportForTesting: MockWhatsAppTransport | null = null;

export function setWhatsAppTransportForTesting(transport: MockWhatsAppTransport | null): void {
  mockTransportForTesting = transport;
}

export function isQuietHoursActive(now = new Date()): boolean {
  const store = getStore();
  const start = store.office?.settings?.quietHoursStart;
  const end = store.office?.settings?.quietHoursEnd;
  if (!start || !end) return false;
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  if (![sh, sm, eh, em].every(Number.isFinite)) return false;
  const curMin = now.getHours() * 60 + now.getMinutes();
  const startMin = sh * 60 + sm;
  const endMin = eh * 60 + em;
  if (startMin === endMin) return false;
  if (startMin < endMin) return curMin >= startMin && curMin < endMin;
  return curMin >= startMin || curMin < endMin;
}

const DELIVERY_RANK: Record<string, number> = {
  PREPARED: 1,
  QUEUED: 1,
  SENDING: 2,
  DELIVERY_UNKNOWN: 2,
  RECONCILIATION_REQUIRED: 2,
  ACCEPTED: 3,
  DELIVERED: 4,
  READ: 5,
  FAILED: 0,
};

export function recoverPendingWhatsAppDeliveriesOnBoot(): {
  reconciledUnknown: number;
  resetPrepared: number;
} {
  const store = getStore();
  let reconciledUnknown = 0;
  let resetPrepared = 0;
  for (const msg of store.whatsappMessages || []) {
    if (msg.direction !== "OUTBOUND") continue;
    if (msg.deliveryState === "SENDING") {
      msg.deliveryState = "RECONCILIATION_REQUIRED";
      msg.status = "FAILED";
      reconciledUnknown += 1;
    } else if (msg.deliveryState === "PREPARED") {
      msg.deliveryState = "FAILED";
      msg.status = "FAILED";
      resetPrepared += 1;
    }
  }
  if (reconciledUnknown > 0 || resetPrepared > 0) {
    saveStore();
  }
  return { reconciledUnknown, resetPrepared };
}

export function applyWhatsAppDeliveryReceipt(
  waMessageId: string,
  receiptState: "DELIVERED" | "READ" | "FAILED"
): WhatsAppMessageRecord | null {
  if (!waMessageId) return null;
  const store = getStore();
  const msg = (store.whatsappMessages || []).find((m) => m.waMessageId === waMessageId);
  if (!msg) return null;
  const currentRank = DELIVERY_RANK[msg.deliveryState || "ACCEPTED"] ?? 0;
  const nextRank = DELIVERY_RANK[receiptState] ?? 0;
  // Idempotent & out-of-order protection: never downgrade READ -> DELIVERED, or duplicate same state
  if (receiptState !== "FAILED" && msg.deliveryState === receiptState) {
    return msg;
  }
  if (receiptState !== "FAILED" && currentRank > nextRank && msg.deliveryState !== "FAILED") {
    return msg;
  }
  const nowIso = new Date().toISOString();
  msg.deliveryState = receiptState;
  if (receiptState === "DELIVERED") {
    msg.status = "DELIVERED";
    msg.deliveredAt = msg.deliveredAt || nowIso;
  } else if (receiptState === "READ") {
    msg.status = "READ";
    msg.deliveredAt = msg.deliveredAt || nowIso;
    msg.readAt = nowIso;
  } else if (receiptState === "FAILED") {
    msg.status = "FAILED";
  }
  saveStore();
  emitDomainEvent({
    eventType: "WHATSAPP_DELIVERY_UPDATED",
    domain: "WHATSAPP",
    entityType: "whatsapp_message",
    entityId: msg.id,
    actorUserId: msg.responsibleActorId || null,
    dedupKey: `wa-receipt:${waMessageId}:${receiptState}`,
    payload: {
      waMessageId,
      receiptState,
      status: msg.status,
      chatId: msg.chatId,
      accountId: msg.accountId,
    },
  });
  emitWhatsAppUpdate("/whatsapp/messages");
  return msg;
}
const reconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();

function normalizeDigitsOnly(raw?: string | null): string {
  return String(raw || "").replace(/\D+/g, "");
}

export function syncWhatsAppMessageToEntityLogs(params: {
  phone?: string | null;
  clientId?: string | null;
  direction: "INBOUND" | "OUTBOUND";
  body: string;
  senderName: string;
  actorId?: string;
  importance?: "important" | "normal";
  actionType?: string;
  extraMeta?: Record<string, unknown>;
}): { linkedClients: number; linkedCandidates: number } {
  const store = getStore();
  const digits = normalizeDigitsOnly(params.phone);
  const tail9 = digits.length >= 9 ? digits.slice(-9) : digits;
  const snippet = params.body.trim().slice(0, 260);
  if (!snippet) return { linkedClients: 0, linkedCandidates: 0 };

  const dirLabel = params.direction === "OUTBOUND" ? "صادر عبر واتساب" : "وارد عبر واتساب";
  let linkedClients = 0;
  let linkedCandidates = 0;

  const matchedCustomers = store.customers.filter((c) => {
    if (params.clientId && c.id === params.clientId) return true;
    if (!tail9) return false;
    const cDigits = normalizeDigitsOnly(c.phone);
    return cDigits.endsWith(tail9);
  });
  for (const cust of matchedCustomers) {
    recordEntityActivity({
      entityType: "client",
      entityId: cust.id,
      actionType: params.actionType || "WHATSAPP_MESSAGE",
      importance: params.importance || "normal",
      summaryAr: `[${dirLabel}] ${params.senderName}`,
      notes: snippet,
      actorId: params.actorId || "whatsapp-sync",
      actorName: params.senderName,
      metadataJson: {
        source: "whatsapp",
        direction: params.direction,
        phone: params.phone || null,
        ...(params.extraMeta || {}),
      },
    });
    linkedClients += 1;
  }

  const linkedCandIdsFromInterviews = new Set(
    tail9
      ? store.interviews
          .filter(
            (iv) =>
              (params.clientId && iv.customerId === params.clientId) ||
              iv.attempts.some(
                (a) =>
                  normalizeDigitsOnly(a.whatsappPhone).endsWith(tail9) ||
                  normalizeDigitsOnly(a.delegateWhatsappPhone).endsWith(tail9)
              )
          )
          .map((iv) => iv.candidateId)
      : []
  );
  const matchedCandidates = store.candidates.filter((cand) => linkedCandIdsFromInterviews.has(cand.id));
  for (const cand of matchedCandidates) {
    recordEntityActivity({
      entityType: "candidate",
      entityId: cand.id,
      actionType: params.actionType || "WHATSAPP_MESSAGE",
      importance: params.importance || "normal",
      summaryAr: `[${dirLabel}] ${params.senderName}`,
      notes: snippet,
      actorId: params.actorId || "whatsapp-sync",
      actorName: params.senderName,
      metadataJson: {
        source: "whatsapp",
        direction: params.direction,
        phone: params.phone || null,
        ...(params.extraMeta || {}),
      },
    });
    linkedCandidates += 1;
  }

  return { linkedClients, linkedCandidates };
}

function getSessionDir(accountId: string): string {
  const safeId = accountId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const dir = path.resolve(getActiveStorageDir(), "whatsapp_sessions", safeId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function normalizeWaPhone(raw: string | null | undefined): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.startsWith("05") && digits.length === 10) return `966${digits.slice(1)}`;
  if (digits.startsWith("5") && digits.length === 9) return `966${digits}`;
  return digits;
}

export function toWaJid(phoneOrJid: string): string {
  const trimmed = phoneOrJid.trim();
  if (trimmed.includes("@")) return trimmed;
  const digits = normalizeWaPhone(trimmed);
  return `${digits}@s.whatsapp.net`;
}

export function emitWhatsAppUpdate(subPath = "/whatsapp/update") {
  try {
    broadcastDataChange({
      scope: "whatsapp",
      method: "POST",
      path: subPath,
      timestamp: new Date().toISOString(),
    });
  } catch {
    // ignore SSE broadcast errors
  }
}

function findMatchedCustomerByPhone(phone: string) {
  const norm = normalizeWaPhone(phone);
  if (!norm) return null;
  const store = getStore();
  return (
    store.customers.find((c) => {
      const p1 = normalizeWaPhone(c.phone);
      const p2 = normalizeWaPhone(c.secondaryPhone || "");
      return (p1 && (p1 === norm || p1.endsWith(norm.slice(-9)))) ||
        (p2 && (p2 === norm || p2.endsWith(norm.slice(-9))));
    }) || null
  );
}

function upsertChatThread(params: {
  accountId: string;
  jid: string;
  phone: string;
  displayName?: string;
  clientId?: string | null;
  entityType?: "client" | "candidate" | null;
  entityCode?: string | null;
  preview: string;
  incrementUnread?: boolean;
}): WhatsAppChatThread {
  const store = getStore();
  if (!Array.isArray(store.whatsappChats)) store.whatsappChats = [];
  const normPhone = normalizeWaPhone(params.phone);
  const existing = store.whatsappChats.find(
    (c) =>
      c.accountId === params.accountId &&
      (c.jid === params.jid || (normPhone && normalizeWaPhone(c.phone) === normPhone))
  );
  const matchedCustomer =
    params.entityType === "candidate"
      ? null
      : (params.clientId
          ? store.customers.find((c) => c.id === params.clientId)
          : findMatchedCustomerByPhone(normPhone));
  const now = new Date().toISOString();

  if (existing) {
    existing.jid = params.jid || existing.jid;
    if (normPhone) existing.phone = normPhone;
    if (params.entityType) existing.entityType = params.entityType;
    if (params.entityCode) existing.entityCode = params.entityCode;
    if (matchedCustomer) {
      existing.clientId = matchedCustomer.id;
      existing.entityType = existing.entityType || "client";
      existing.entityCode = existing.entityCode || matchedCustomer.code;
      existing.displayName = matchedCustomer.companyName || matchedCustomer.fullName;
    } else if (params.displayName && (existing.displayName === existing.phone || params.entityType === "candidate")) {
      existing.displayName = params.displayName;
    }
    if (params.preview) {
      existing.lastMessagePreview = params.preview.slice(0, 120);
      existing.lastMessageAt = now;
    }
    if (params.incrementUnread) {
      existing.unreadCount = (existing.unreadCount || 0) + 1;
    }
    return existing;
  }

  const thread: WhatsAppChatThread = {
    id: crypto.randomUUID(),
    accountId: params.accountId,
    jid: params.jid,
    phone: normPhone || params.phone,
    displayName:
      matchedCustomer?.companyName ||
      matchedCustomer?.fullName ||
      params.displayName ||
      normPhone ||
      params.phone,
    clientId: matchedCustomer?.id || params.clientId || null,
    entityType: params.entityType || (matchedCustomer ? "client" : null),
    entityCode: params.entityCode || matchedCustomer?.code || null,
    unreadCount: params.incrementUnread ? 1 : 0,
    lastMessagePreview: params.preview.slice(0, 120),
    lastMessageAt: now,
  };
  store.whatsappChats.unshift(thread);
  return thread;
}

function appendMessageRecord(msg: WhatsAppMessageRecord): void {
  const store = getStore();
  if (!Array.isArray(store.whatsappMessages)) store.whatsappMessages = [];
  if (msg.waMessageId && store.whatsappMessages.some((m) => m.waMessageId === msg.waMessageId)) {
    return;
  }
  store.whatsappMessages.push(msg);
  if (store.whatsappMessages.length > 5000) {
    store.whatsappMessages = store.whatsappMessages.slice(-4000);
  }
}

export async function connectWhatsAppAccount(
  accountId: string,
  options?: { method?: WhatsAppLinkMethod; phoneNumber?: string; forceFresh?: boolean }
): Promise<WhatsAppAccountRecord> {
  const store = getStore();
  const account = (store.whatsappAccounts || []).find((a) => a.id === accountId);
  if (!account) {
    throw new Error("حساب واتساب غير موجود");
  }

  const prevTimer = reconnectTimers.get(accountId);
  if (prevTimer) {
    clearTimeout(prevTimer);
    reconnectTimers.delete(accountId);
  }

  const existingSock = activeSockets.get(accountId);
  if (existingSock) {
    manuallyEndedSockets.add(existingSock);
    activeSockets.delete(accountId);
    try {
      existingSock.end(undefined);
    } catch {
      // ignore close errors
    }
  }

  const sessionDir = getSessionDir(accountId);
  if (options?.forceFresh) {
    fs.rmSync(sessionDir, { recursive: true, force: true });
    fs.mkdirSync(sessionDir, { recursive: true });
  }

  if (options?.method) account.linkMethod = options.method;
  if (options?.phoneNumber) account.phoneNumber = normalizeWaPhone(options.phoneNumber);
  account.status = "CONNECTING";
  account.lastError = null;
  account.qrDataUrl = null;
  account.pairingCode = null;
  saveStore();
  emitWhatsAppUpdate("/whatsapp/status");

  const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
  let version: [number, number, number] | undefined;
  try {
    const latest = await fetchLatestBaileysVersion();
    version = latest.version;
  } catch {
    // fallback to Baileys bundled version
  }

  manualDisconnects.delete(accountId);
  const sock = makeWASocket({
    ...(version ? { version } : {}),
    auth: state,
    logger,
    browser: Browsers.windows("Desktop"),
    printQRInTerminal: false,
    syncFullHistory: false,
    markOnlineOnConnect: true,
  });

  activeSockets.set(accountId, sock);

  const isStaleSocket = () => activeSockets.get(accountId) !== sock;

  sock.ev.on("creds.update", async () => {
    if (isStaleSocket() || manuallyEndedSockets.has(sock) || manualDisconnects.has(accountId)) return;
    try {
      fs.mkdirSync(sessionDir, { recursive: true });
      await saveCreds();
    } catch {
      // ignore transient fs errors during disconnect/logout
    }
  });

  let pairingRequested = false;

  sock.ev.on("connection.update", async (update) => {
    if (isStaleSocket()) return;
    const storeNow = getStore();
    const acc = (storeNow.whatsappAccounts || []).find((a) => a.id === accountId);
    if (!acc) return;

    if (update.qr) {
      if (acc.linkMethod === "PAIRING_CODE" && acc.phoneNumber && !state.creds.registered && !pairingRequested) {
        pairingRequested = true;
        try {
          const rawCode = await sock.requestPairingCode(normalizeWaPhone(acc.phoneNumber));
          acc.pairingCode = rawCode.match(/.{1,4}/g)?.join("-") || rawCode;
          acc.status = "WAITING_PAIRING";
          acc.qrDataUrl = null;
          acc.lastError = null;
          saveStore();
          emitWhatsAppUpdate("/whatsapp/pairing");
        } catch (err) {
          acc.lastError = (err as Error)?.message || "تعذر إنشاء كود الاقتران";
          saveStore();
          emitWhatsAppUpdate("/whatsapp/status");
        }
      } else if (acc.linkMethod === "QR" || !acc.phoneNumber) {
        try {
          acc.qrDataUrl = await QRCode.toDataURL(update.qr, { width: 280, margin: 2 });
          acc.qrUpdatedAt = new Date().toISOString();
          acc.status = "WAITING_QR";
          acc.pairingCode = null;
          acc.lastError = null;
          saveStore();
          emitWhatsAppUpdate("/whatsapp/qr");
        } catch {
          // ignore QR render errors
        }
      }
    }

    if (update.connection === "open") {
      acc.status = "CONNECTED";
      acc.qrDataUrl = null;
      acc.pairingCode = null;
      acc.lastError = null;
      acc.lastConnectedAt = new Date().toISOString();
      const userJid = sock.user?.id || "";
      acc.connectedPhone = userJid ? userJid.split(":")[0].split("@")[0] : acc.phoneNumber || null;
      saveStore();
      emitWhatsAppUpdate("/whatsapp/connected");
    }

    if (update.connection === "close") {
      const wasManuallyEnded = manuallyEndedSockets.has(sock);
      if (isStaleSocket() || wasManuallyEnded) {
        return;
      }
      activeSockets.delete(accountId);
      const statusCode = (update.lastDisconnect?.error as { output?: { statusCode?: number } })?.output
        ?.statusCode;
      const isLoggedOut = statusCode === DisconnectReason.loggedOut;
      const isManual = manualDisconnects.has(accountId);

      if (isLoggedOut || isManual) {
        manualDisconnects.delete(accountId);
        acc.status = "DISCONNECTED";
        acc.qrDataUrl = null;
        acc.pairingCode = null;
        if (isLoggedOut) {
          try {
            fs.rmSync(getSessionDir(accountId), { recursive: true, force: true });
            fs.mkdirSync(getSessionDir(accountId), { recursive: true });
          } catch {
            // ignore cleanup errors
          }
        }
        saveStore();
        emitWhatsAppUpdate("/whatsapp/disconnected");
      } else {
        acc.status = "CONNECTING";
        saveStore();
        emitWhatsAppUpdate("/whatsapp/status");
        const timer = setTimeout(() => {
          reconnectTimers.delete(accountId);
          void connectWhatsAppAccount(accountId).catch(() => {});
        }, 3500);
        reconnectTimers.set(accountId, timer);
      }
    }
  });

  sock.ev.on("messages.upsert", (upsert) => {
    if (isStaleSocket()) return;
    if (!upsert.messages || upsert.messages.length === 0) return;
    let changed = false;
    for (const m of upsert.messages) {
      const remoteJid = m.key.remoteJid || "";
      if (!remoteJid || remoteJid === "status@broadcast" || remoteJid.endsWith("@g.us")) continue;
      const isFromMe = Boolean(m.key.fromMe);
      const textBody =
        m.message?.conversation ||
        m.message?.extendedTextMessage?.text ||
        m.message?.imageMessage?.caption ||
        m.message?.documentMessage?.caption ||
        "";
      const hasDoc = Boolean(m.message?.documentMessage);
      const hasImg = Boolean(m.message?.imageMessage);
      const hasAudio = Boolean(m.message?.audioMessage);
      const fileName = m.message?.documentMessage?.fileName || (hasImg ? "image.jpg" : hasAudio ? "voice-note.ogg" : null);
      const preview =
        textBody ||
        (hasDoc ? `📄 ${fileName || "مستند"}` : hasImg ? "🖼️ صورة" : hasAudio ? "🎙️ رسالة صوتية" : "");
      if (!preview) continue;

      const phone = remoteJid.split("@")[0];
      const thread = upsertChatThread({
        accountId,
        jid: remoteJid,
        phone,
        displayName: !isFromMe ? m.pushName || phone : undefined,
        preview,
        incrementUnread: !isFromMe,
      });

      const msgId = crypto.randomUUID();
      appendMessageRecord({
        id: msgId,
        chatId: thread.id,
        accountId,
        direction: isFromMe ? "OUTBOUND" : "INBOUND",
        messageType: hasDoc ? "DOCUMENT" : hasImg ? "IMAGE" : "TEXT",
        body: textBody || preview,
        fileName,
        mimeType:
          m.message?.documentMessage?.mimetype ||
          m.message?.imageMessage?.mimetype ||
          m.message?.audioMessage?.mimetype ||
          null,
        status: isFromMe ? "SENT" : "DELIVERED",
        senderName: isFromMe ? "المكتب" : m.pushName || thread.displayName,
        waMessageId: m.key.id || null,
        createdAt: m.messageTimestamp
          ? new Date(Number(m.messageTimestamp) * 1000).toISOString()
          : new Date().toISOString(),
      });
      syncWhatsAppMessageToEntityLogs({
        phone,
        clientId: thread.clientId || null,
        direction: isFromMe ? "OUTBOUND" : "INBOUND",
        body: textBody || preview,
        senderName: isFromMe ? "المكتب" : m.pushName || thread.displayName || phone,
      });
      if (!isFromMe) {
        emitDomainEvent({
          eventType: "WHATSAPP_INBOUND_RECEIVED",
          domain: "WHATSAPP",
          entityType: "whatsapp_message",
          entityId: msgId,
          dedupKey: `wa-inbound:${accountId}:${m.key.id || msgId}`,
          payload: {
            chatId: thread.id,
            accountId,
            messageType: hasDoc ? "DOCUMENT" : hasImg ? "IMAGE" : "TEXT",
            clientId: thread.clientId || null,
            waMessageId: m.key.id || null,
          },
        });
      }
      if (!isFromMe && hasAudio) {
        void handleInboundWhatsAppVoiceNote({
          rawMessage: m,
          messageRecordId: msgId,
          accountId,
          phone,
          senderName: m.pushName || thread.displayName || phone,
          thread,
          sendReply: async (replyText) => {
            await sendWhatsAppMessage({
              accountId,
              chatId: thread.id,
              text: replyText,
              senderName: "مساعد وسيط الصوتي",
            });
          },
          syncEntityLog: (transcriptBody) => {
            syncWhatsAppMessageToEntityLogs({
              phone,
              clientId: thread.clientId || null,
              direction: "INBOUND",
              body: transcriptBody,
              senderName: m.pushName || thread.displayName || phone,
              actionType: "WHATSAPP_VOICE_TRANSCRIPT",
            });
          },
        }).catch(() => {});
      } else if (!isFromMe) {
        processInboundWhatsAppIntelligence({
          phone,
          senderName: m.pushName || thread.displayName || phone,
          text: textBody || preview,
          hasDoc,
          hasImg,
          thread,
        });
      }
      changed = true;
    }
    if (changed) {
      saveStore();
      emitWhatsAppUpdate("/whatsapp/messages");
    }
  });

  return account;
}

export async function disconnectWhatsAppAccount(accountId: string): Promise<void> {
  const prevTimer = reconnectTimers.get(accountId);
  if (prevTimer) {
    clearTimeout(prevTimer);
    reconnectTimers.delete(accountId);
  }
  manualDisconnects.add(accountId);
  const sock = activeSockets.get(accountId);
  if (sock) {
    manuallyEndedSockets.add(sock);
    activeSockets.delete(accountId);
    try {
      await sock.logout();
    } catch {
      try {
        sock.end(undefined);
      } catch {
        // ignore
      }
    }
  }
  try {
    fs.rmSync(getSessionDir(accountId), { recursive: true, force: true });
    fs.mkdirSync(getSessionDir(accountId), { recursive: true });
  } catch {
    // ignore cleanup errors
  }
  const store = getStore();
  const acc = (store.whatsappAccounts || []).find((a) => a.id === accountId);
  if (acc) {
    acc.status = "DISCONNECTED";
    acc.qrDataUrl = null;
    acc.pairingCode = null;
    acc.connectedPhone = null;
    acc.lastError = null;
    saveStore();
  }
  emitWhatsAppUpdate("/whatsapp/disconnected");
}

export async function initWhatsAppAccounts(): Promise<void> {
  try {
    const store = getStore();
    for (const acc of store.whatsappAccounts || []) {
      const credsFile = path.join(getSessionDir(acc.id), "creds.json");
      if (fs.existsSync(credsFile)) {
        void connectWhatsAppAccount(acc.id).catch(() => {});
      } else if (acc.status !== "DISCONNECTED") {
        acc.status = "DISCONNECTED";
        acc.qrDataUrl = null;
        acc.pairingCode = null;
      }
    }
    saveStore();
  } catch (err) {
    console.error("[WASIT WhatsApp] Startup restore error:", err);
  }
}

export function startOrOpenChatThread(params: {
  accountId?: string;
  phone: string;
  clientId?: string | null;
  displayName?: string;
  entityType?: "client" | "candidate" | null;
  entityCode?: string | null;
}): WhatsAppChatThread {
  const store = getStore();
  ensureDefaultWhatsAppState(store);
  const accounts = store.whatsappAccounts || [];
  const chosenAccount =
    accounts.find((a) => a.id === params.accountId) ||
    accounts.find((a) => a.status === "CONNECTED") ||
    accounts[0];
  if (!chosenAccount) {
    throw new Error("لا يوجد حساب واتساب متاح");
  }
  const jid = toWaJid(params.phone);
  const thread = upsertChatThread({
    accountId: chosenAccount.id,
    jid,
    phone: params.phone,
    displayName: params.displayName,
    clientId: params.clientId,
    entityType: params.entityType,
    entityCode: params.entityCode,
    preview: "",
    incrementUnread: false,
  });
  saveStore();
  return thread;
}

export async function sendWhatsAppMessage(params: {
  accountId?: string;
  chatId?: string;
  phone?: string;
  clientId?: string | null;
  text?: string;
  vaultDocumentId?: string;
  attachment?: {
    fileName: string;
    mimeType: string;
    contentBase64: string;
  };
  senderName: string;
  idempotencyKey?: string;
  enforceQuietHours?: boolean;
  initiatingEvent?: string | null;
  responsibleActorId?: string | null;
}): Promise<{ chat: WhatsAppChatThread; message: WhatsAppMessageRecord }> {
  const store = getStore();
  if (store.office?.settings?.systemFrozen) {
    throw new Error("النظام في حالة تجميد حالياً — لا يمكن إرسال رسائل واتساب");
  }
  const usingMock = Boolean(mockTransportForTesting);
  if (params.enforceQuietHours && isQuietHoursActive()) {
    throw new Error("لا يمكن الإرسال التلقائي خلال ساعات الهدوء المعتمدة للمكتب");
  }

  const accounts = store.whatsappAccounts || [];
  const account =
    accounts.find((a) => a.id === params.accountId && a.status === "CONNECTED") ||
    accounts.find((a) => a.status === "CONNECTED");

  if (!account && !usingMock) {
    throw new Error("لا يوجد حساب واتساب متصل حالياً — يرجى ربط حساب من لوح الربط أولاً");
  }

  const resolvedAccountId = account?.id || params.accountId || "mock-wa-account";
  const sock = usingMock ? null : activeSockets.get(resolvedAccountId);
  if (!sock && !usingMock) {
    throw new Error("جلسة واتساب غير نشطة حالياً — جارٍ إعادة الاتصال");
  }
  const activeSender = usingMock
    ? mockTransportForTesting!
    : (sock as unknown as MockWhatsAppTransport);

  let thread = params.chatId
    ? (store.whatsappChats || []).find((c) => c.id === params.chatId)
    : undefined;
  if (!thread) {
    if (!params.phone) throw new Error("يرجى تحديد رقم الهاتف أو المحادثة");
    thread = startOrOpenChatThread({
      accountId: resolvedAccountId,
      phone: params.phone,
      clientId: params.clientId,
    });
  }

  if (isPhoneOptedOut(thread.phone)) {
    throw new Error("طلب هذا المستلم إيقاف الرسائل الآلية (Opt-Out) ولا يمكن الإرسال إليه");
  }

  const text = (params.text || "").trim();
  const idemKey = buildSendIdempotencyKey({
    explicitKey: params.idempotencyKey,
    accountId: resolvedAccountId,
    target: thread.phone,
    text,
    attachmentName: params.attachment?.fileName || params.vaultDocumentId,
  });
  const dup = checkDuplicateSend(idemKey);
  if (dup.duplicate && dup.existingMessageId) {
    const existing = (store.whatsappMessages || []).find((m) => m.id === dup.existingMessageId);
    if (existing) {
      if (
        existing.deliveryState === "DELIVERY_UNKNOWN" ||
        existing.deliveryState === "RECONCILIATION_REQUIRED" ||
        existing.deliveryState === "SENDING"
      ) {
        throw new Error("هذه الرسالة في حالة تسليم غير مؤكدة (RECONCILIATION_REQUIRED) — يمنع إعادة الإرسال التلقائي قبل التحقق");
      }
      if (existing.deliveryState !== "FAILED") {
        return { chat: thread, message: existing };
      }
    }
  }

  const rate = checkWhatsAppRateLimit(resolvedAccountId);
  if (!rate.allowed) {
    throw new Error(`تم تجاوز حد الإرسال المؤقت لهذا الحساب — يرجى الانتظار ${rate.retryAfterSec || 10} ثوانٍ`);
  }

  const jid = thread.jid || toWaJid(thread.phone);
  const preparedAt = new Date().toISOString();
  const message: WhatsAppMessageRecord = {
    id: crypto.randomUUID(),
    chatId: thread.id,
    accountId: resolvedAccountId,
    direction: "OUTBOUND",
    messageType: "TEXT",
    body: text || "...",
    fileName: null,
    mimeType: null,
    vaultDocumentId: params.vaultDocumentId || null,
    status: "SENT",
    deliveryState: "PREPARED",
    acceptedAt: null,
    deliveredAt: null,
    readAt: null,
    transportMode: usingMock ? "MOCK" : "LIVE_BAILEYS",
    initiatingEvent: params.initiatingEvent || null,
    responsibleActorId: params.responsibleActorId || null,
    senderName: params.senderName,
    waMessageId: null,
    idempotencyKey: idemKey,
    createdAt: preparedAt,
  };
  appendMessageRecord(message);
  registerSentIdempotency(idemKey, message.id);
  saveStore();

  let waRes: { key?: { id?: string | null } } | undefined;
  let messageType: "TEXT" | "DOCUMENT" | "IMAGE" = "TEXT";
  let fileName: string | null = null;
  let mimeType: string | null = null;

  message.deliveryState = "SENDING";
  saveStore();

  try {
    if (params.vaultDocumentId) {
      const doc = store.documents.find((d) => d.id === params.vaultDocumentId);
      if (!doc) throw new Error("المستند المطلوب غير موجود في الخزنة");
      const buf = readDocumentBuffer(doc);
      if (!buf || buf.length === 0) throw new Error("تعذر قراءة ملف المستند من الخزنة");
      fileName = doc.fileName;
      mimeType = doc.mimeType || "application/pdf";
      const isImage = mimeType.startsWith("image/");
      messageType = isImage ? "IMAGE" : "DOCUMENT";
      waRes = await sendWithExponentialBackoff(() =>
        isImage
          ? activeSender.sendMessage(jid, { image: buf, caption: text || doc.fileName })
          : activeSender.sendMessage(jid, {
              document: buf,
              mimetype: mimeType!,
              fileName: doc.fileName,
              caption: text || undefined,
            })
      );
    } else if (params.attachment) {
      const cleanB64 = params.attachment.contentBase64.replace(/^data:[^;]+;base64,/, "");
      const buf = Buffer.from(cleanB64, "base64");
      fileName = params.attachment.fileName;
      mimeType = params.attachment.mimeType || "application/octet-stream";
      const isImage = mimeType.startsWith("image/");
      messageType = isImage ? "IMAGE" : "DOCUMENT";
      waRes = await sendWithExponentialBackoff(() =>
        isImage
          ? activeSender.sendMessage(jid, { image: buf, caption: text || fileName! })
          : activeSender.sendMessage(jid, {
              document: buf,
              mimetype: mimeType!,
              fileName: fileName!,
              caption: text || undefined,
            })
      );
    } else {
      if (!text) throw new Error("لا يمكن إرسال رسالة فارغة");
      waRes = await sendWithExponentialBackoff(() => activeSender.sendMessage(jid, { text }));
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    const isAmbiguous = /timeout|ETIMEDOUT|ECONNRESET|socket|network|hang up/i.test(errMsg);
    message.deliveryState = isAmbiguous ? "DELIVERY_UNKNOWN" : "FAILED";
    message.status = "FAILED";
    saveStore();
    throw err;
  }

  const preview =
    text || (messageType === "IMAGE" ? `🖼️ ${fileName || "صورة"}` : `📄 ${fileName || "مستند"}`);
  thread.lastMessagePreview = preview.slice(0, 120);
  thread.lastMessageAt = new Date().toISOString();

  const acceptedNow = new Date().toISOString();
  message.messageType = messageType;
  message.body = text || preview;
  message.fileName = fileName;
  message.mimeType = mimeType;
  message.status = "SENT";
  message.deliveryState = "ACCEPTED";
  message.acceptedAt = acceptedNow;
  message.waMessageId = waRes?.key?.id || null;

  syncWhatsAppMessageToEntityLogs({
    phone: thread.phone,
    clientId: thread.clientId || params.clientId || null,
    direction: "OUTBOUND",
    body: text || preview,
    senderName: params.senderName,
  });
  saveStore();
  emitDomainEvent({
    eventType: "WHATSAPP_MESSAGE_SENT",
    domain: "WHATSAPP",
    entityType: "whatsapp_message",
    entityId: message.id,
    actorUserId: params.responsibleActorId || null,
    dedupKey: `wa-sent:${idemKey}`,
    payload: {
      chatId: thread.id,
      accountId: resolvedAccountId,
      messageType,
      transportMode: message.transportMode,
      clientId: thread.clientId || params.clientId || null,
      initiatingEvent: params.initiatingEvent || null,
      waMessageId: message.waMessageId || null,
    },
  });
  emitWhatsAppUpdate("/whatsapp/messages");
  return { chat: thread, message };
}

export async function editWhatsAppMessage(params: {
  messageId: string;
  newText: string;
}): Promise<{
  message: WhatsAppMessageRecord;
  originalBody: string;
  waSynced: boolean;
  notice?: string;
}> {
  const store = getStore();
  const msg = (store.whatsappMessages || []).find((m) => m.id === params.messageId);
  if (!msg) throw new Error("الرسالة غير موجودة");
  if (msg.direction !== "OUTBOUND" || msg.messageType !== "TEXT") {
    throw new Error("يمكن تعديل الرسائل النصية الصادرة فقط");
  }
  if (msg.deletedForEveryone) {
    throw new Error("لا يمكن تعديل رسالة محذوفة");
  }
  const cleanText = params.newText.trim();
  if (!cleanText) throw new Error("نص الرسالة لا يمكن أن يكون فارغاً");

  const chat = (store.whatsappChats || []).find((c) => c.id === msg.chatId);
  const jid = chat?.jid || (chat?.phone ? toWaJid(chat.phone) : "");
  const sock = activeSockets.get(msg.accountId);
  let waSynced = false;
  let notice: string | undefined;

  if (sock && msg.waMessageId && jid) {
    try {
      await sendWithExponentialBackoff(() =>
        sock.sendMessage(jid, {
          text: cleanText,
          edit: { remoteJid: jid, fromMe: true, id: msg.waMessageId! },
        })
      );
      waSynced = true;
    } catch (waErr) {
      const errMsg = waErr instanceof Error ? waErr.message : String(waErr);
      notice = `تم التعديل محلياً، لكن تعذّر التحديث في واتساب (${errMsg})`;
    }
  } else {
    notice = "تم التعديل محلياً (جهاز واتساب غير متصل حالياً أو الرسالة بدون معرف واتساب)";
  }

  const originalBody = msg.originalBody ?? msg.body;
  msg.originalBody = originalBody;
  msg.body = cleanText;
  msg.isEdited = true;
  msg.editedAt = new Date().toISOString();
  if (chat && chat.lastMessageAt <= msg.createdAt) {
    chat.lastMessagePreview = cleanText.slice(0, 120);
  }
  saveStore();
  emitWhatsAppUpdate("/whatsapp/messages");
  return { message: msg, originalBody, waSynced, notice };
}

export async function revokeWhatsAppMessage(params: {
  messageId: string;
}): Promise<{
  message: WhatsAppMessageRecord;
  previousBody: string;
  waSynced: boolean;
  notice?: string;
}> {
  const store = getStore();
  const msg = (store.whatsappMessages || []).find((m) => m.id === params.messageId);
  if (!msg) throw new Error("الرسالة غير موجودة");
  if (msg.direction !== "OUTBOUND") {
    throw new Error("يمكن حذف الرسائل الصادرة فقط لدى الجميع");
  }

  const chat = (store.whatsappChats || []).find((c) => c.id === msg.chatId);
  const jid = chat?.jid || (chat?.phone ? toWaJid(chat.phone) : "");
  const sock = activeSockets.get(msg.accountId);
  let waSynced = false;
  let notice: string | undefined;

  if (sock && msg.waMessageId && jid) {
    try {
      await sendWithExponentialBackoff(() =>
        sock.sendMessage(jid, {
          delete: { remoteJid: jid, fromMe: true, id: msg.waMessageId! },
        })
      );
      waSynced = true;
    } catch (waErr) {
      const errMsg = waErr instanceof Error ? waErr.message : String(waErr);
      notice = `تم الحذف محلياً، لكن تعذّر السحب من واتساب (${errMsg})`;
    }
  } else {
    notice = "تم الحذف محلياً (جهاز واتساب غير متصل حالياً أو انتهت نافذة السحب)";
  }

  const previousBody = msg.body;
  msg.originalBody = msg.originalBody ?? previousBody;
  msg.deletedForEveryone = true;
  msg.deletedAt = new Date().toISOString();
  msg.body = "تم حذف هذه الرسالة";
  saveStore();
  emitWhatsAppUpdate("/whatsapp/messages");
  return { message: msg, previousBody, waSynced, notice };
}

let isProcessingScheduledMessages = false;

export async function processScheduledWhatsAppMessages(): Promise<{
  processed: number;
  sent: number;
  failed: number;
}> {
  if (isProcessingScheduledMessages) {
    return { processed: 0, sent: 0, failed: 0 };
  }
  isProcessingScheduledMessages = true;
  try {
    const store = getStore();
    if (store.office?.settings?.systemFrozen) {
      return { processed: 0, sent: 0, failed: 0 };
    }
    const queue = store.whatsappScheduledMessages || [];
    const nowMs = Date.now();
    const due = queue.filter(
      (s) => s.status === "PENDING" && new Date(s.scheduledAt).getTime() <= nowMs
    );
    if (due.length === 0) return { processed: 0, sent: 0, failed: 0 };

    let sent = 0;
    let failed = 0;
    for (const item of due) {
      try {
        const creator = (store.users || []).find((u) => u.id === item.createdByUserId);
        await sendWhatsAppMessage({
          accountId: item.accountId,
          chatId: item.chatId,
          phone: item.phone,
          text: item.text,
          attachment: item.attachment || undefined,
          senderName: creator?.fullName || "إرسال مجدول",
          idempotencyKey: `sched:${item.id}`,
          enforceQuietHours: Boolean(item.initiatingEvent),
          initiatingEvent: item.initiatingEvent || "SCHEDULED_DISPATCH",
          responsibleActorId: item.createdByUserId,
        });
        item.status = "SENT";
        item.sentAt = new Date().toISOString();
        sent++;
      } catch (err) {
        const retries = (item.retryCount || 0) + 1;
        const maxRetries = item.maxRetries ?? 2;
        item.retryCount = retries;
        item.errorMessage = err instanceof Error ? err.message : "فشل الإرسال المجدول";
        if (retries >= maxRetries) {
          item.status = "FAILED";
        }
        failed++;
      }
    }
    saveStore();
    emitWhatsAppUpdate("/whatsapp/ops/scheduled");
    return { processed: due.length, sent, failed };
  } finally {
    isProcessingScheduledMessages = false;
  }
}
