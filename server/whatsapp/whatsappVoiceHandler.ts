import { downloadMediaMessage, type WAMessage } from "@whiskeysockets/baileys";
import { getStore, saveStore } from "../store.ts";
import { getAiProviderAdapter } from "../ai/providerAdapter.ts";
import { runLocalPermissionScopedAssistant } from "../ai/localQueryEngine.ts";
import { scrubSensitiveText } from "../ai/securityScrubber.ts";
import { decryptSensitiveField } from "../security.ts";
import { recordBotForensicAudit } from "../services/wasitBotAudit.ts";
import { processInboundWhatsAppIntelligence } from "./whatsappIntelligence.ts";
import type { WhatsAppChatThread } from "../../src/shared/types.ts";

function normalizeTail9(raw?: string | null): string {
  const digits = String(raw || "").replace(/\D+/g, "");
  return digits.length >= 9 ? digits.slice(-9) : digits;
}

function findVerifiedOwnerByPhone(phone: string) {
  const tail9 = normalizeTail9(phone);
  if (!tail9) return null;
  const store = getStore();
  const ownerRoleIds = new Set(
    (store.roles || [])
      .filter((r) => r.name === "OWNER" || r.name === "Owner" || r.isSystem)
      .map((r) => r.id)
  );

  // Match strictly against verified user phone / office phone — NEVER pushName
  return (
    (store.users || []).find((u) => {
      if (u.status !== "ACTIVE") return false;
      const isOwner = u.roleIds.some((rid) => ownerRoleIds.has(rid));
      if (!isOwner) return false;
      const userTail = normalizeTail9((u as { phone?: string | null }).phone);
      const officeTail = normalizeTail9(store.office?.phone);
      return (userTail && userTail === tail9) || (officeTail && officeTail === tail9);
    }) || null
  );
}

export async function handleInboundWhatsAppVoiceNote(params: {
  rawMessage: WAMessage;
  messageRecordId: string;
  accountId: string;
  phone: string;
  senderName: string;
  thread: WhatsAppChatThread;
  sendReply: (text: string) => Promise<void>;
  syncEntityLog: (text: string) => void;
}): Promise<void> {
  const audioMsg = params.rawMessage.message?.audioMessage;
  if (!audioMsg) return;

  const store = getStore();
  const ownerUser = findVerifiedOwnerByPhone(params.phone);

  if (ownerUser) {
    await params
      .sendReply("تم استلام رسالتك الصوتية بنجاح — جارٍ تفريغ الصوت وتنفيذ الطلب...")
      .catch(() => {});
  }

  let audioBuffer: Buffer;
  try {
    audioBuffer = (await downloadMediaMessage(params.rawMessage, "buffer", {})) as Buffer;
  } catch (err) {
    console.error("[WASIT WhatsApp Voice] Failed to download audio:", (err as Error)?.message);
    return;
  }

  if (!audioBuffer || audioBuffer.length === 0) return;

  const rawMime = (audioMsg.mimetype || "audio/ogg").split(";")[0].trim().toLowerCase();
  const mimeType = rawMime.includes("ogg") ? "audio/ogg" : rawMime;
  const voiceOpMode = store.aiSettings?.operationMode || "hybrid";
  const apiKey =
    (voiceOpMode === "gemini" || voiceOpMode === "hybrid") && store.aiSettings?.encryptedApiKey
      ? decryptSensitiveField(store.aiSettings.encryptedApiKey)
      : process.env.GEMINI_API_KEY || null;

  let transcript = "";
  try {
    const adapter = getAiProviderAdapter();
    const res = await adapter.transcribeAudio({
      audioBase64: audioBuffer.toString("base64"),
      mimeType,
      language: "ar",
      apiKey,
    });
    transcript = scrubSensitiveText(res.text || "").trim();
  } catch (err) {
    transcript = "";
    console.warn("[WASIT WhatsApp Voice] Transcription unavailable:", (err as Error)?.message);
  }

  if (!transcript) return;

  const msgRec = (store.whatsappMessages || []).find((m) => m.id === params.messageRecordId);
  if (msgRec) {
    msgRec.body = `🎙️ [تفريغ صوتي]: ${transcript}`;
  }
  params.thread.lastMessagePreview = `🎙️ ${transcript}`.slice(0, 120);
  params.syncEntityLog(`[تفريغ رسالة صوتية]: ${transcript}`);

  recordBotForensicAudit({
    userId: ownerUser?.id || `wa:${params.phone}`,
    userRole: ownerUser ? "OWNER" : "EXTERNAL_CONTACT",
    technicalIdentity: "wasit-whatsapp-voice",
    channel: "WHATSAPP",
    toolName: "whatsapp_voice_transcribe",
    riskTier: "TIER_1",
    targetEntityType: params.thread.entityType || null,
    targetEntityId: params.thread.clientId || null,
    originalRequest: "[WhatsApp Voice Note]",
    proposedActionArgs: { phone: params.phone, mimeType },
    securityDecision: {
      allowed: true,
      reason: ownerUser ? "Verified owner voice command" : "Inbound contact voice note",
      approvalIdentity: ownerUser?.id || null,
    },
    observedEffect: {
      result: "SUCCESS",
      afterState: { transcriptPreview: transcript.slice(0, 120) },
    },
  });

  if (ownerUser) {
    try {
      const permissionCodes = Array.from(
        new Set(
          ownerUser.roleIds.flatMap(
            (rid) => (store.roles || []).find((r) => r.id === rid)?.permissionCodes || []
          )
        )
      );
      const actor = {
        userId: ownerUser.id,
        userEmail: ownerUser.email,
        userName: ownerUser.fullName,
        isOwner: true,
        roles: ["OWNER"],
        roleLabelsAr: ["المالك"],
        roleLabelsEn: ["Owner"],
        permissions: permissionCodes,
        assignedCountry: null,
        maskFinancials: false,
        maskPhones: false,
        maskSponsorDetails: false,
        canManageSettings: true,
        canSendToReports: true,
        ipAddress: "whatsapp-voice",
      };
      const localRes = await runLocalPermissionScopedAssistant({
        actor,
        message: transcript,
        language: "ar",
        threadId: `wa-voice-${params.accountId}`,
        messageId: params.messageRecordId,
        mode: "local_only",
        richCards: [],
        proposals: [],
        traces: [],
      });
      await params
        .sendReply(`🎙️ *ملخص الأمر الصوتي:*\n${transcript}\n\n📋 *النتيجة:*\n${localRes.content}`)
        .catch(() => {});
    } catch (err) {
      await params
        .sendReply(`تعذر تنفيذ الأمر الصوتي تلقائياً: ${(err as Error)?.message || "خطأ غير متوقع"}`)
        .catch(() => {});
    }
  } else {
    processInboundWhatsAppIntelligence({
      phone: params.phone,
      senderName: params.senderName,
      text: transcript,
      hasDoc: false,
      hasImg: false,
      thread: params.thread,
    });
  }

  saveStore();
}

