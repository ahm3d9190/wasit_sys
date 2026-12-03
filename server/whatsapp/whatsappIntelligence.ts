import crypto from "crypto";
import { getStore, saveStore } from "../store.ts";
import { recordEntityActivity } from "../helpers/domainHelpers.ts";
import { getFinanceOwnerAndManagerIds } from "../helpers/rbacHelpers.ts";
import { detectOptOutKeyword, setPhoneOptOut } from "./whatsappReliability.ts";
import type { WhatsAppChatThread } from "../../src/shared/types.ts";

export interface InboundIntelligenceSignal {
  category:
    | "OPT_OUT"
    | "PAYMENT_CLAIM_UNVERIFIED"
    | "APPROVAL_OR_REJECTION"
    | "INTERVIEW_CHANGE"
    | "DOCUMENT_SUBMISSION"
    | "GENERAL";
  requiresVerification: boolean;
  summaryAr: string;
}

export function classifyInboundMessage(params: {
  text: string;
  hasDoc: boolean;
  hasImg: boolean;
}): InboundIntelligenceSignal {
  const clean = params.text.trim();
  const lower = clean.toLowerCase();

  if (detectOptOutKeyword(clean)) {
    return {
      category: "OPT_OUT",
      requiresVerification: false,
      summaryAr: "طلب إيقاف الرسائل التسويقية/الآلية (Opt-Out)",
    };
  }

  if (
    /(تم التحويل|حولت|حوالة|ايصال|إيصال|سداد|دفعة|دفعت|paid|transfer|receipt)/i.test(lower)
  ) {
    return {
      category: "PAYMENT_CLAIM_UNVERIFIED",
      requiresVerification: true,
      summaryAr: "ادعاء سداد/تحويل مالي وارد عبر واتساب — يتطلب التحقق المحاسبي قبل الاعتماد",
    };
  }

  if (
    /(موافق|أوافق|تم الاعتماد|اعتماد|مرفوض|أرفض|إلغاء|الغاء|approved|rejected|cancel)/i.test(lower)
  ) {
    return {
      category: "APPROVAL_OR_REJECTION",
      requiresVerification: true,
      summaryAr: "إشارة موافقة أو رفض عبر واتساب — تتطلب توثيقاً ومراجعة رسمية",
    };
  }

  if (/(مقابلة|المقابلة|تأجيل|تغيير الموعد|موعد|interview|reschedule)/i.test(lower)) {
    return {
      category: "INTERVIEW_CHANGE",
      requiresVerification: false,
      summaryAr: "طلب/إشعار متعلق بموعد مقابلة عبر واتساب",
    };
  }

  if (params.hasDoc || params.hasImg || /(جواز|تأشيرة|هوية|مستند|صورة|ملف)/i.test(lower)) {
    return {
      category: "DOCUMENT_SUBMISSION",
      requiresVerification: false,
      summaryAr: "استلام مستند أو مرفق عبر واتساب",
    };
  }

  return {
    category: "GENERAL",
    requiresVerification: false,
    summaryAr: "رسالة واتساب واردة",
  };
}

export function processInboundWhatsAppIntelligence(params: {
  phone: string;
  senderName: string;
  text: string;
  hasDoc: boolean;
  hasImg: boolean;
  thread: WhatsAppChatThread;
}): InboundIntelligenceSignal {
  const signal = classifyInboundMessage({
    text: params.text,
    hasDoc: params.hasDoc,
    hasImg: params.hasImg,
  });

  if (signal.category === "OPT_OUT") {
    setPhoneOptOut(params.phone, true);
  }

  if (signal.category === "GENERAL") {
    return signal;
  }

  const store = getStore();
  if (params.thread.clientId) {
    recordEntityActivity({
      entityType: params.thread.entityType === "candidate" ? "candidate" : "client",
      entityId: params.thread.clientId,
      actionType: `WHATSAPP_SIGNAL_${signal.category}`,
      importance: "important",
      summaryAr: `${signal.summaryAr} — ${params.senderName}`,
      notes: params.text.slice(0, 260),
      actorId: "whatsapp-intelligence",
      actorName: params.senderName,
      metadataJson: {
        category: signal.category,
        requiresVerification: signal.requiresVerification,
        phone: params.phone,
      },
    });
  }

  const recipientIds = getFinanceOwnerAndManagerIds(store);
  const linkedTab =
    signal.category === "PAYMENT_CLAIM_UNVERIFIED"
      ? "finance"
      : signal.category === "INTERVIEW_CHANGE"
      ? "interviews"
      : "customers";
  for (const recipientId of recipientIds.slice(0, 3)) {
    store.notifications.unshift({
      id: crypto.randomUUID(),
      userId: recipientId,
      titleAr: signal.summaryAr,
      titleEn: `WhatsApp Signal: ${signal.category}`,
      bodyAr: `${params.senderName} (${params.phone}): ${params.text.slice(0, 140)}`,
      bodyEn: `${params.senderName} (${params.phone}): ${params.text.slice(0, 140)}`,
      priority: signal.requiresVerification ? "HIGH" : "MEDIUM",
      category: signal.category,
      linkedSection: linkedTab,
      isRead: false,
      actionTarget: params.thread.entityCode
        ? { section: linkedTab, highlight: params.thread.entityCode }
        : undefined,
      createdAt: new Date().toISOString(),
    });
  }
  if (recipientIds.length > 0) {
    saveStore();
  }

  return signal;
}

