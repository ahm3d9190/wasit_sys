import express from "express";
import crypto from "crypto";
import { z } from "zod";
import { getStore, saveStore } from "../store.ts";
import { AppError, AuthorizationError, NotFoundError, resolveSafeMimeType, ValidationError } from "../security.ts";
import { assertPerm, requireAuth, type AuthContext } from "../middleware/auth.ts";
import {
  connectWhatsAppAccount,
  disconnectWhatsAppAccount,
  normalizeWaPhone,
  sendWhatsAppMessage,
  startOrOpenChatThread,
  syncWhatsAppMessageToEntityLogs,
} from "../whatsapp/whatsappManager.ts";

function isWhatsAppAdmin(auth: AuthContext): boolean {
  return auth.isOwner || auth.roles.includes("General Manager");
}

function assertWhatsAppAdmin(auth: AuthContext): void {
  if (!isWhatsAppAdmin(auth)) {
    throw new AuthorizationError(
      "لوح ربط واتساب وإدارة الأجهزة مقصور حصرياً على مالك المكتب والمدير العام"
    );
  }
}

export function registerWhatsAppRoutes(router: express.Router): void {
  // Operational station state (chats, approved candidates for quick CV send, accounts)
  router.get("/whatsapp/station", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, [
        "interviews:view",
        "interviews:schedule",
        "customers:view",
        "requests:view",
      ]);
      const store = getStore();
      const isAdmin = isWhatsAppAdmin(req.auth!);
      const accounts = (store.whatsappAccounts || []).map((a) => ({
        ...a,
        qrDataUrl: isAdmin ? a.qrDataUrl : null,
        pairingCode: isAdmin ? a.pairingCode : null,
      }));

      const chats = [...(store.whatsappChats || [])]
        .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt))
        .map((chat) => {
          const normPhone = normalizeWaPhone(chat.phone);
          const customer =
            (chat.clientId
              ? store.customers.find((c) => c.id === chat.clientId)
              : null) ||
            store.customers.find(
              (c) =>
                normalizeWaPhone(c.phone) === normPhone ||
                normalizeWaPhone(c.secondaryPhone || "") === normPhone
            );
          const linkedReq = customer
            ? store.requests.find((r) => r.customerId === customer.id && r.status !== "CANCELLED")
            : null;
          const linkedCand = linkedReq
            ? store.candidates.find((c) =>
                store.offers.some(
                  (o) => o.requestId === linkedReq.id && o.candidateId === c.id
                ) ||
                store.reservations.some(
                  (rv) => rv.requestId === linkedReq.id && rv.candidateId === c.id
                )
              )
            : null;
          return {
            ...chat,
            clientName: customer ? customer.companyName || customer.fullName : chat.displayName,
            linkedRequestCode: linkedReq?.code || null,
            linkedCandidateName: linkedCand?.fullName || null,
          };
        });

      const approvedCandidates = store.candidates
        .filter((c) => !c.isHidden && c.status === "AVAILABLE_FOR_MATCHING")
        .slice(0, 60)
        .map((c) => {
          const cvDoc = store.documents.find(
            (d) => d.entityType === "CANDIDATE" && d.entityId === c.id && d.docType === "CV"
          );
          const anyDoc =
            cvDoc ||
            store.documents.find((d) => d.entityType === "CANDIDATE" && d.entityId === c.id);
          return {
            id: c.id,
            code: c.code,
            fullName: c.fullName,
            profession: c.profession,
            nationality: c.nationality,
            cvDocumentId: anyDoc?.id || null,
            cvFileName: anyDoc?.fileName || null,
          };
        });

      const clients = store.customers
        .filter((c) => Boolean(c.phone))
        .slice(0, 120)
        .map((c) => ({
          id: c.id,
          code: c.code,
          name: c.companyName || c.fullName,
          phone: c.phone,
        }));

      res.json({
        isAdmin,
        accounts,
        chats,
        approvedCandidates,
        clients,
      });
    } catch (err) {
      next(err);
    }
  });

  // Load messages for a chat thread & clear unread count
  router.get("/whatsapp/chats/:chatId/messages", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, [
        "interviews:view",
        "interviews:schedule",
        "customers:view",
        "requests:view",
      ]);
      const store = getStore();
      const chat = (store.whatsappChats || []).find((c) => c.id === req.params.chatId);
      if (!chat) throw new NotFoundError("محادثة واتساب");
      if (chat.unreadCount > 0) {
        chat.unreadCount = 0;
        saveStore();
      }
      const messages = (store.whatsappMessages || []).filter((m) => m.chatId === chat.id);
      res.json({ chat, messages });
    } catch (err) {
      next(err);
    }
  });

  // Open or initialize a live chat thread by phone / clientId
  router.post("/whatsapp/chats/start", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, [
        "interviews:view",
        "interviews:schedule",
        "customers:view",
        "requests:view",
      ]);
      const schema = z.object({
        phone: z.string().trim().min(7, "يرجى إدخال رقم جوال صالح"),
        clientId: z.string().nullable().optional(),
        displayName: z.string().trim().optional(),
        entityType: z.enum(["client", "candidate"]).nullable().optional(),
        entityCode: z.string().trim().nullable().optional(),
        accountId: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message || "رقم الجوال غير صالح");
      }
      const thread = startOrOpenChatThread({
        accountId: parsed.data.accountId,
        phone: parsed.data.phone,
        clientId: parsed.data.clientId,
        displayName: parsed.data.displayName,
        entityType: parsed.data.entityType,
        entityCode: parsed.data.entityCode,
      });
      res.json({ chat: thread });
    } catch (err) {
      next(err);
    }
  });

  // Send text, attachment, or vault CV PDF via connected Baileys socket
  router.post("/whatsapp/send", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, [
        "interviews:view",
        "interviews:schedule",
        "customers:view",
        "requests:view",
      ]);
      const schema = z.object({
        accountId: z.string().optional(),
        chatId: z.string().optional(),
        phone: z.string().optional(),
        clientId: z.string().nullable().optional(),
        text: z.string().max(4000).optional(),
        vaultDocumentId: z.string().optional(),
        idempotencyKey: z.string().max(120).optional(),
        attachment: z
          .object({
            fileName: z.string().min(1).max(200),
            mimeType: z.string().min(3),
            contentBase64: z.string().min(4).max(15_000_000),
          })
          .optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("بيانات رسالة واتساب غير صالحة");
      }
      if (parsed.data.attachment) {
        const safeMime = resolveSafeMimeType(parsed.data.attachment.fileName);
        if (!safeMime) {
          throw new ValidationError("نوع المرفق غير مسموح به أمنياً");
        }
      }
      try {
        const result = await sendWhatsAppMessage({
          ...parsed.data,
          senderName: req.auth!.user.fullName,
        });
        res.json(result);
      } catch (sendErr) {
        if (sendErr instanceof AppError) throw sendErr;
        const msg = sendErr instanceof Error ? sendErr.message : "تعذر إرسال رسالة واتساب حالياً";
        throw new AppError(msg, 409, msg, "WHATSAPP_UNAVAILABLE");
      }
    } catch (err) {
      next(err);
    }
  });

  // Pin / Save a WhatsApp message as an important note into linked Candidate/Client activity logs (for مساعد وسيط)
  router.post("/whatsapp/log-note", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, [
        "interviews:view",
        "interviews:schedule",
        "customers:view",
        "requests:view",
      ]);
      const schema = z.object({
        chatId: z.string().min(1),
        messageId: z.string().optional(),
        body: z.string().trim().min(1).max(2000),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("بيانات الملاحظة غير صالحة");
      }
      const store = getStore();
      const thread = (store.whatsappChats || []).find((c) => c.id === parsed.data.chatId);
      if (!thread) {
        throw new NotFoundError("المحادثة");
      }
      const linked = syncWhatsAppMessageToEntityLogs({
        phone: thread.phone,
        clientId: thread.clientId || null,
        direction: "INBOUND",
        body: parsed.data.body,
        senderName: req.auth!.user.fullName,
        actorId: req.auth!.userId,
        importance: "important",
        actionType: "WHATSAPP_NOTE",
        extraMeta: {
          chatId: thread.id,
          messageId: parsed.data.messageId || null,
          pinnedBy: req.auth!.user.fullName,
        },
      });
      saveStore();
      res.status(201).json({ success: true, ...linked });
    } catch (err) {
      next(err);
    }
  });

  // ADMIN-ONLY: Create new WhatsApp account
  router.post("/whatsapp/accounts", requireAuth, (req, res, next) => {
    try {
      assertWhatsAppAdmin(req.auth!);
      const schema = z.object({
        label: z.string().trim().min(2).max(80),
        department: z.string().trim().min(2).max(80).default("خدمة العملاء"),
        linkMethod: z.enum(["QR", "PAIRING_CODE"]).default("QR"),
        phoneNumber: z.string().trim().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("بيانات حساب واتساب غير مكتملة");
      }
      const store = getStore();
      if (!Array.isArray(store.whatsappAccounts)) store.whatsappAccounts = [];
      const acc = {
        id: `wa-${crypto.randomUUID().slice(0, 8)}`,
        label: parsed.data.label,
        department: parsed.data.department,
        phoneNumber: parsed.data.phoneNumber ? normalizeWaPhone(parsed.data.phoneNumber) : null,
        connectedPhone: null,
        linkMethod: parsed.data.linkMethod,
        status: "DISCONNECTED" as const,
        qrDataUrl: null,
        qrUpdatedAt: null,
        pairingCode: null,
        lastConnectedAt: null,
        lastError: null,
        createdAt: new Date().toISOString(),
      };
      store.whatsappAccounts.push(acc);
      saveStore();
      res.status(201).json({ account: acc });
    } catch (err) {
      next(err);
    }
  });

  // ADMIN-ONLY: Start / refresh QR or Pairing Code linking
  router.post("/whatsapp/accounts/:id/link", requireAuth, async (req, res, next) => {
    try {
      assertWhatsAppAdmin(req.auth!);
      const schema = z.object({
        method: z.enum(["QR", "PAIRING_CODE"]).optional(),
        phoneNumber: z.string().trim().optional(),
        forceFresh: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) throw new ValidationError("بيانات الربط غير صالحة");
      if (parsed.data.method === "PAIRING_CODE" && !parsed.data.phoneNumber) {
        throw new ValidationError("يرجى إدخال رقم الجوال بالصيغة الدولية لاستخراج كود الاقتران");
      }
      const account = await connectWhatsAppAccount(req.params.id, {
        method: parsed.data.method,
        phoneNumber: parsed.data.phoneNumber,
        forceFresh: parsed.data.forceFresh ?? true,
      });
      res.json({ account });
    } catch (err) {
      next(err);
    }
  });

  // ADMIN-ONLY: Disconnect account
  router.post("/whatsapp/accounts/:id/disconnect", requireAuth, async (req, res, next) => {
    try {
      assertWhatsAppAdmin(req.auth!);
      await disconnectWhatsAppAccount(req.params.id);
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  });

  // ADMIN-ONLY: Delete secondary account
  router.delete("/whatsapp/accounts/:id", requireAuth, async (req, res, next) => {
    try {
      assertWhatsAppAdmin(req.auth!);
      const store = getStore();
      const idx = (store.whatsappAccounts || []).findIndex((a) => a.id === req.params.id);
      if (idx === -1) throw new NotFoundError("حساب واتساب");
      if (store.whatsappAccounts![idx].id === "wa-main-01") {
        throw new ValidationError("لا يمكن حذف الحساب الرسمي الرئيسي");
      }
      await disconnectWhatsAppAccount(req.params.id);
      store.whatsappAccounts!.splice(idx, 1);
      saveStore();
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  });
}
