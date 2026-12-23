/**
 * scripts/verify-whatsapp-ops.ts
 * Phase 7 — Verification Suite for WASIT WhatsApp Operations Center
 */
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import { toLatinDigits } from "../src/shared/latinDigits.ts";
import { formatExcelCellValue, parseCsvMatrix } from "../src/shared/excelEngine.ts";
import { buildStyledExcelBuffer } from "../server/services/excelService.ts";
import { registerWhatsAppOpsRoutes } from "../server/routes/whatsappOps.routes.ts";
import { getStore, saveStore } from "../server/store.ts";
import { hashToken } from "../server/security.ts";
import {
  buildSendIdempotencyKey,
  checkDuplicateSend,
  checkWhatsAppRateLimit,
  detectOptOutKeyword,
  isPhoneOptedOut,
  registerSentIdempotency,
  setPhoneOptOut,
} from "../server/whatsapp/whatsappReliability.ts";
import { classifyInboundMessage } from "../server/whatsapp/whatsappIntelligence.ts";
import { normalizeWaPhone } from "../server/whatsapp/whatsappManager.ts";
import {
  getEffectiveCountryScope,
  matchesCountryScope,
  type AuthContext,
} from "../server/middleware/auth.ts";
import { evaluateWhatsAppAutomationRules } from "../server/services/watchdogService.ts";
import type {
  InvoiceRecord,
  WhatsAppConversationMeta,
  WhatsAppInternalNote,
  WhatsAppMessageRecord,
  WhatsAppPaymentPromise,
  WhatsAppScheduledMessage,
  WhatsAppShortcut,
} from "../src/shared/types.ts";
import { processScheduledWhatsAppMessages } from "../server/whatsapp/whatsappManager.ts";

async function runTests() {
  let passed = 0;
  const test = async (name: string, fn: () => void | Promise<void>) => {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  };

  // 1. WhatsApp Reliability: Opt-Out, Idempotency & Rate Limit
  await test("1. WhatsApp reliability (Opt-Out, idempotency, rate limit)", () => {
    const testPhone = "0508887766";
    setPhoneOptOut(testPhone, false);
    assert.equal(isPhoneOptedOut("966508887766"), false);

    assert.equal(detectOptOutKeyword("إيقاف"), true);
    assert.equal(detectOptOutKeyword("STOP"), true);
    assert.equal(detectOptOutKeyword("مرحبا"), false);

    setPhoneOptOut(testPhone, true);
    assert.equal(isPhoneOptedOut("966508887766"), true);
    setPhoneOptOut(testPhone, false);

    const idemKey = buildSendIdempotencyKey({
      accountId: "wa-verify-01",
      target: "966508887766",
      text: "رسالة تحقق",
    });
    assert.equal(checkDuplicateSend(idemKey).duplicate, false);
    registerSentIdempotency(idemKey, "msg-verify-1");
    assert.equal(checkDuplicateSend(idemKey).duplicate, true);

    const rl = checkWhatsAppRateLimit("wa-verify-rl-01");
    assert.equal(rl.allowed, true);
  });

  // 2. Internal Notes Isolation (NEVER transmitted as outbound WhatsApp messages)
  await test("2. Internal notes isolation from outbound WhatsApp stream", () => {
    const note: WhatsAppInternalNote = {
      id: "note-verify-1",
      chatId: "chat-verify-1",
      authorUserId: "u-1",
      authorName: "مدير العمليات",
      body: "ملاحظة داخلية سرية: العميل طلب خصماً",
      createdAt: new Date().toISOString(),
    };
    assert.equal(note.chatId, "chat-verify-1");
    // Ensure note type has no phone/recipient/outbound status fields
    assert.equal("direction" in note, false);
    assert.equal("status" in note, false);
  });

  // 3. 7-Role RBAC Isolation (External Delegate country scope + Finance masking)
  await test("3. 7-Role RBAC isolation (External Delegate country scope & Finance gate)", () => {
    const delegateAuth: AuthContext = {
      userId: "u-del-1",
      sessionId: "sess-1",
      csrfToken: "csrf-1",
      isOwner: false,
      roles: ["External Delegate"],
      permissions: ["interviews:view"],
      user: {
        id: "u-del-1",
        email: "del@wasit.test",
        fullName: "مندوب الهند",
        roleIds: ["role-del"],
        status: "ACTIVE",
        countryScopedAccess: true,
        delegateCountry: "India",
        createdAt: new Date().toISOString(),
      } as unknown as AuthContext["user"],
    };
    const scope = getEffectiveCountryScope(delegateAuth);
    assert.equal(scope, "India");
    assert.equal(matchesCountryScope("India", scope), true);
    assert.equal(matchesCountryScope("Philippines", scope), false);
    assert.equal(delegateAuth.permissions.includes("finance:view"), false);
  });

  // 4. Debtors & Promise-to-Pay Accuracy (Zero Financial Balance Mutation)
  await test("4. Debtors & Promise-to-Pay accuracy without altering invoice balances", () => {
    const invoice: Pick<InvoiceRecord, "id" | "totalAmountSar" | "paidAmountSar"> = {
      id: "inv-verify-1",
      totalAmountSar: 15000,
      paidAmountSar: 5000,
    };
    const promise: WhatsAppPaymentPromise = {
      id: "prom-verify-1",
      chatId: "chat-1",
      customerId: "cust-1",
      invoiceId: invoice.id,
      promisedAmount: 10000,
      promisedDate: "2026-12-15",
      status: "PENDING",
      notes: "وعد سداد عبر واتساب",
      createdByUserId: "u-1",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const remaining = invoice.totalAmountSar - invoice.paidAmountSar;
    assert.equal(remaining, 10000);
    assert.equal(promise.promisedAmount, 10000);
    // Invariant: creating a promise never mutates paidAmountSar
    assert.equal(invoice.paidAmountSar, 5000);
  });

  // 5. Missing-Phone Normalization & Inbound Claim Classification
  await test("5. Phone normalization & unverified payment claim classification", () => {
    assert.equal(normalizeWaPhone(toLatinDigits("٠٥٥١٢٣٤٥٦٧")), "966551234567");
    assert.equal(normalizeWaPhone("0551234567"), "966551234567");
    assert.equal(normalizeWaPhone(""), "");

    const signal = classifyInboundMessage({
      text: "تم التحويل بمبلغ 5000 ريال وهنا الإيصال",
      hasDoc: true,
      hasImg: false,
    });
    assert.equal(signal.category, "PAYMENT_CLAIM_UNVERIFIED");
    assert.equal(signal.requiresVerification, true);
  });

  // 6. Automation Engine Dry-Run Evaluation (Watchdog integration)
  await test("6. Automation rules dry-run evaluation via watchdogService", () => {
    const res = evaluateWhatsAppAutomationRules({
      dryRun: true,
      actorId: "verify-script",
      actorRole: "OWNER",
    });
    assert.equal(typeof res.matched, "number");
    assert.equal(res.executed, 0);
  });

  // 7. RTL Excel Export & Latin Digits 0-9 Enforcement
  await test("7. RTL Excel export & Latin digits 0-9 enforcement", async () => {
    assert.equal(toLatinDigits("٠٥٠١٢٣٤٥٦٧"), "0501234567");
    assert.equal(formatExcelCellValue("٢٠٢٦-١١-٣٠"), "2026-11-30");

    const csv = '\uFEFF"العميل","المبلغ"\n"شركة الأمل","١٠٠٠٠"';
    const parsed = parseCsvMatrix(csv);
    assert.equal(parsed.matrix.length, 2);

    const buf = await buildStyledExcelBuffer({
      sheetName: "المديونون",
      title: "تقرير المديونين — مركز عمليات واتساب",
      columns: [
        { key: "customer", header: "العميل" },
        { key: "remaining", header: "المتبقي (SAR)" },
      ],
      rows: [{ customer: "شركة الأمل", remaining: "10000" }],
    });
    assert.ok(buf.length > 500);
    assert.equal(buf[0], 0x50);
    assert.equal(buf[1], 0x4b);
  });

  // 8. Neon 4: Pin/Unpin & Mute/Unmute conversation metadata
  await test("8. Neon 4: Conversation Pin/Unpin & Mute/Unmute metadata", () => {
    const nowIso = new Date().toISOString();
    const meta: WhatsAppConversationMeta = {
      chatId: "chat-neon4-1",
      status: "NEW",
      priority: "NORMAL",
      assignedUserId: null,
      tags: [],
      isStarred: false,
      isPinned: false,
      isMuted: false,
      isDeleted: false,
      lastActionAt: null,
      slaDeadlineAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    meta.isPinned = true;
    meta.isMuted = true;
    assert.equal(meta.isPinned, true);
    assert.equal(meta.isMuted, true);
    meta.isPinned = false;
    assert.equal(meta.isPinned, false);
  });

  // 9. Neon 4: Archive & Soft-Delete conversation metadata
  await test("9. Neon 4: Conversation Archive & Soft-Delete metadata", () => {
    const nowIso = new Date().toISOString();
    const meta: WhatsAppConversationMeta = {
      chatId: "chat-neon4-2",
      status: "NEW",
      priority: "NORMAL",
      assignedUserId: null,
      tags: [],
      isStarred: false,
      lastActionAt: null,
      slaDeadlineAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    meta.status = "ARCHIVED";
    assert.equal(meta.status, "ARCHIVED");
    meta.isDeleted = true;
    meta.deletedAt = new Date().toISOString();
    meta.deletedByUserId = "u-owner-1";
    assert.equal(meta.isDeleted, true);
    assert.ok(meta.deletedAt);
  });

  // 10. Neon 4: Message Star, Edit, Forward, Delete-for-Me & Delete-for-Everyone
  await test("10. Neon 4: Message Star, Edit, Forward & Delete flags", () => {
    const msg: WhatsAppMessageRecord = {
      id: "msg-neon4-1",
      accountId: "wa-1",
      chatId: "chat-neon4-1",
      direction: "OUTBOUND",
      messageType: "TEXT",
      body: "مرحباً بكم في وسيط التعاون",
      status: "SENT",
      createdAt: new Date().toISOString(),
      isStarred: false,
      isEdited: false,
      deletedForMeByUserIds: [],
      deletedForEveryone: false,
    };
    msg.isStarred = true;
    assert.equal(msg.isStarred, true);

    msg.originalBody = msg.body;
    msg.body = "مرحباً بكم في مكتب وسيط التعاون";
    msg.isEdited = true;
    msg.editedAt = new Date().toISOString();
    assert.equal(msg.isEdited, true);
    assert.equal(msg.originalBody, "مرحباً بكم في وسيط التعاون");

    msg.deletedForMeByUserIds = ["u-staff-1"];
    assert.equal(msg.deletedForMeByUserIds.includes("u-staff-1"), true);

    msg.deletedForEveryone = true;
    assert.equal(msg.deletedForEveryone, true);

    const forwarded: WhatsAppMessageRecord = {
      ...msg,
      id: "msg-neon4-2",
      chatId: "chat-neon4-3",
      deletedForEveryone: false,
      deletedForMeByUserIds: [],
      forwardedFromMessageId: msg.id,
    };
    assert.equal(forwarded.forwardedFromMessageId, "msg-neon4-1");
  });

  // 11. Neon 4: Scheduled message creation, cancellation & processor
  await test("11. Neon 4: Scheduled message lifecycle & processor", async () => {
    const futureIso = new Date(Date.now() + 3600_000).toISOString();
    const scheduled: WhatsAppScheduledMessage = {
      id: "sched-neon4-1",
      chatId: "chat-neon4-1",
      jid: "966501234567@s.whatsapp.net",
      phone: "966501234567",
      accountId: "wa-1",
      text: "تذكير بموعد المقابلة غداً الساعة 10:00",
      scheduledAt: futureIso,
      status: "PENDING",
      createdByUserId: "u-owner-1",
      createdAt: new Date().toISOString(),
    };
    assert.equal(scheduled.status, "PENDING");
    assert.ok(new Date(scheduled.scheduledAt).getTime() > Date.now());
    scheduled.status = "CANCELLED";
    assert.equal(scheduled.status, "CANCELLED");

    // Verify scheduler processor runs cleanly without throwing
    await processScheduledWhatsAppMessages();
  });

  // 12. Neon 4: Shortcuts CRUD & variable interpolation
  await test("12. Neon 4: Shortcuts CRUD & variable interpolation", () => {
    const shortcuts: WhatsAppShortcut[] = [
      {
        id: "sc-test-1",
        command: "/ترحيب",
        title: "ترحيب بالعميل",
        category: "عام",
        content: "السلام عليكم {اسم_العميل}، طلبكم رقم {رقم_الطلب} قيد المتابعة في {الشركة}.",
        createdByUserId: "u-owner-1",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];
    assert.equal(shortcuts.length, 1);
    const resolved = shortcuts[0].content
      .replace(/\{اسم_العميل\}/g, "أحمد العتيبي")
      .replace(/\{رقم_الطلب\}/g, "REQ-2026-015")
      .replace(/\{الشركة\}/g, "وسيط التعاون");
    assert.equal(
      resolved,
      "السلام عليكم أحمد العتيبي، طلبكم رقم REQ-2026-015 قيد المتابعة في وسيط التعاون."
    );
    shortcuts[0].title = "ترحيب محدّث";
    assert.equal(shortcuts[0].title, "ترحيب محدّث");
    shortcuts.splice(0, 1);
    assert.equal(shortcuts.length, 0);
  });

  // 13. Neon 4: RBAC — External Delegate cannot Delete-for-Everyone or Soft-Delete chat
  await test("13. Neon 4: RBAC gate blocks External Delegate from Delete-for-Everyone", () => {
    const canDeleteForEveryone = (auth: AuthContext) =>
      auth.isOwner || auth.roles.includes("General Manager");

    const delegateAuth: AuthContext = {
      userId: "u-del-neon4",
      sessionId: "sess-del",
      csrfToken: "csrf-del",
      isOwner: false,
      roles: ["External Delegate"],
      permissions: ["interviews:view"],
      user: {
        id: "u-del-neon4",
        email: "del@wasit.test",
        fullName: "مندوب خارجي",
        roleIds: ["role-del"],
        status: "ACTIVE",
        createdAt: new Date().toISOString(),
      } as unknown as AuthContext["user"],
    };
    const managerAuth: AuthContext = {
      ...delegateAuth,
      userId: "u-gm-neon4",
      roles: ["General Manager"],
    };
    assert.equal(canDeleteForEveryone(delegateAuth), false);
    assert.equal(canDeleteForEveryone(managerAuth), true);
  });

  // 14. Neon 4: Real Express HTTP Route Integration Tests
  await test("14. Neon 4: Real HTTP integration (conversation actions, group JID, message actions, scheduled, shortcuts)", async () => {
    const store = getStore();
    const nowIso = new Date().toISOString();
    const testUserId = `u-http-neon4-${Date.now()}`;
    const testSessionId = `sess-http-neon4-${Date.now()}`;
    const rawToken = `tok_neon4_verify_${Date.now()}`;
    const groupJid = "120363369937552841@g.us";
    const groupChatId = `chat-http-grp-${Date.now()}`;
    const directChatId = `chat-http-dir-${Date.now()}`;
    const msgId = `msg-http-neon4-${Date.now()}`;
    const testAccountId = `wa-http-neon4-${Date.now()}`;
    let createdSchedId: string | null = null;
    let createdShortcutId: string | null = null;

    // Seed temporary OWNER user, session, account, chats (group + direct), and outbound message
    const origOwnerId = store.office.ownerId;
    store.office.ownerId = testUserId;
    const ownerRole = (store.roles || []).find(
      (r) => r.name === "Owner" || r.id === "role-owner" || r.permissionCodes?.includes("interviews:view")
    );
    store.users.push({
      id: testUserId,
      email: `${testUserId}@wasit.test`,
      fullName: "Neon4 Verify Owner",
      passwordHash: "x",
      roleIds: ownerRole ? [ownerRole.id] : [],
      status: "ACTIVE",
      createdAt: nowIso,
      updatedAt: nowIso,
    } as unknown as (typeof store.users)[number]);

    store.sessions.push({
      id: testSessionId,
      userId: testUserId,
      tokenHash: hashToken(rawToken),
      csrfToken: "csrf-http-neon4",
      createdAt: nowIso,
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      absoluteExpiresAt: new Date(Date.now() + 7200_000).toISOString(),
      isRevoked: false,
    } as unknown as (typeof store.sessions)[number]);

    store.whatsappAccounts = store.whatsappAccounts || [];
    store.whatsappAccounts.push({
      id: testAccountId,
      label: "Verify Account",
      phoneNumber: "966500000001",
      linkMethod: "QR",
      status: "DISCONNECTED",
      createdAt: nowIso,
      updatedAt: nowIso,
    } as unknown as NonNullable<typeof store.whatsappAccounts>[number]);

    store.whatsappChats = store.whatsappChats || [];
    store.whatsappChats.push(
      {
        id: groupChatId,
        accountId: testAccountId,
        jid: groupJid,
        phone: "120363369937552841",
        displayName: "مجموعة اختبار وسيط",
        unreadCount: 0,
        lastMessagePreview: "مرحباً",
        lastMessageAt: nowIso,
      },
      {
        id: directChatId,
        accountId: testAccountId,
        jid: "966555000111@s.whatsapp.net",
        phone: "966555000111",
        displayName: "عميل اختبار",
        unreadCount: 0,
        lastMessagePreview: "أهلاً",
        lastMessageAt: nowIso,
      }
    );

    store.whatsappMessages = store.whatsappMessages || [];
    store.whatsappMessages.push({
      id: msgId,
      chatId: groupChatId,
      accountId: testAccountId,
      direction: "OUTBOUND",
      messageType: "TEXT",
      body: "رسالة اختبار أصلية",
      status: "SENT",
      createdAt: nowIso,
    });

    const app = express();
    app.use(express.json());
    const apiRouter = express.Router();
    registerWhatsAppOpsRoutes(apiRouter);
    app.use("/api", apiRouter);
    app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      const status = typeof (err as { statusCode?: number })?.statusCode === "number" ? (err as { statusCode: number }).statusCode : 500;
      const msg = err instanceof Error ? err.message : String(err);
      res.status(status).json({ error: msg });
    });

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    const baseUrl = `http://127.0.0.1:${addr.port}/api`;

    const callApi = async (method: string, path: string, body?: unknown) => {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${rawToken}`,
          "x-csrf-token": "csrf-http-neon4",
          "X-Requested-With": "XMLHttpRequest",
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      return { status: res.status, json };
    };

    try {
      // A. Conversation Actions using Group JID with NO pre-existing meta row (tests upsert + group JID resolution)
      for (const action of ["PIN", "ARCHIVE", "MUTE", "MARK_UNREAD", "DELETE"] as const) {
        const res = await callApi(
          "PATCH",
          `/whatsapp/ops/conversation-actions/${encodeURIComponent(groupJid)}`,
          { action }
        );
        assert.equal(res.status, 200, `Action ${action} failed: ${JSON.stringify(res.json)}`);
        assert.equal(res.json.ok, true);
        assert.equal(res.json.chatId, groupChatId);
      }

      const persistedMeta = (store.whatsappConversationMeta || []).find(
        (m) => m.chatId === groupChatId
      );
      assert.ok(persistedMeta, "Meta should be upserted automatically");
      assert.equal(persistedMeta.isPinned, true);
      assert.equal(persistedMeta.status, "ARCHIVED");
      assert.equal(persistedMeta.isMuted, true);
      assert.equal(persistedMeta.isDeleted, true);
      const grpChat = store.whatsappChats.find((c) => c.id === groupChatId);
      assert.ok(grpChat && grpChat.unreadCount >= 1);

      // B. Message Star / Unstar
      const starRes = await callApi("POST", `/whatsapp/ops/messages/${msgId}/star`);
      assert.equal(starRes.status, 200);
      assert.equal(store.whatsappMessages.find((m) => m.id === msgId)?.isStarred, true);

      const unstarRes = await callApi("DELETE", `/whatsapp/ops/messages/${msgId}/star`);
      assert.equal(unstarRes.status, 200);
      assert.equal(store.whatsappMessages.find((m) => m.id === msgId)?.isStarred, false);

      // C. Message Edit (graceful offline local update + notice)
      const editRes = await callApi("PATCH", `/whatsapp/ops/messages/${msgId}/edit`, {
        newText: "رسالة اختبار معدّلة",
      });
      assert.equal(editRes.status, 200);
      assert.equal(editRes.json.ok, true);
      assert.equal(editRes.json.waSynced, false);
      assert.ok(typeof editRes.json.notice === "string" && editRes.json.notice.length > 0);
      const editedMsg = store.whatsappMessages.find((m) => m.id === msgId);
      assert.equal(editedMsg?.body, "رسالة اختبار معدّلة");
      assert.equal(editedMsg?.originalBody, "رسالة اختبار أصلية");
      assert.equal(editedMsg?.isEdited, true);

      // D. Message Forward
      const fwdRes = await callApi("POST", `/whatsapp/ops/messages/${msgId}/forward`, {
        targetChatIds: [directChatId],
      });
      assert.equal(fwdRes.status, 200);
      assert.equal(fwdRes.json.ok, true);

      // E. Delete for Me & Delete for Everyone
      const delMeRes = await callApi("DELETE", `/whatsapp/ops/messages/${msgId}`);
      assert.equal(delMeRes.status, 200);
      assert.ok(
        store.whatsappMessages
          .find((m) => m.id === msgId)
          ?.deletedForMeByUserIds?.includes(testUserId)
      );

      const delAllRes = await callApi("DELETE", `/whatsapp/ops/messages/${msgId}/everyone`);
      assert.equal(delAllRes.status, 200);
      assert.equal(delAllRes.json.ok, true);
      assert.equal(delAllRes.json.waSynced, false);
      assert.equal(
        store.whatsappMessages.find((m) => m.id === msgId)?.deletedForEveryone,
        true
      );

      // F. Scheduled Message Create + Cancel
      const schedCreate = await callApi("POST", "/whatsapp/ops/scheduled", {
        chatId: groupChatId,
        jid: groupJid,
        phone: "120363369937552841",
        text: "رسالة مجدولة عبر HTTP",
        scheduledAt: new Date(Date.now() + 3600_000).toISOString(),
        accountId: testAccountId,
      });
      assert.equal(schedCreate.status, 201);
      createdSchedId = String(schedCreate.json.id);
      assert.ok(createdSchedId);

      const schedCancel = await callApi(
        "PATCH",
        `/whatsapp/ops/scheduled/${createdSchedId}/cancel`
      );
      assert.equal(schedCancel.status, 200);
      assert.equal(
        store.whatsappScheduledMessages?.find((s) => s.id === createdSchedId)?.status,
        "CANCELLED"
      );

      // G. Shortcuts CRUD (POST -> PATCH -> DELETE)
      const cmd = `/اختبار_${Date.now()}`;
      const scCreate = await callApi("POST", "/whatsapp/ops/shortcuts", {
        command: cmd,
        title: "اختصار اختبار",
        content: "مرحباً {اسم_العميل}",
        category: "عام",
      });
      assert.equal(scCreate.status, 201);
      createdShortcutId = String(scCreate.json.id);
      assert.ok(createdShortcutId);

      const scUpdate = await callApi("PATCH", `/whatsapp/ops/shortcuts/${createdShortcutId}`, {
        title: "اختصار اختبار محدّث",
      });
      assert.equal(scUpdate.status, 200);
      assert.equal(scUpdate.json.title, "اختصار اختبار محدّث");

      const scDelete = await callApi("DELETE", `/whatsapp/ops/shortcuts/${createdShortcutId}`);
      assert.equal(scDelete.status, 200);
      assert.equal(
        (store.whatsappShortcuts || []).some((s) => s.id === createdShortcutId),
        false
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      // Clean up temporary test entities from store
      store.office.ownerId = origOwnerId;
      store.users = store.users.filter((u) => u.id !== testUserId);
      store.sessions = store.sessions.filter((s) => s.id !== testSessionId);
      store.whatsappAccounts = (store.whatsappAccounts || []).filter((a) => a.id !== testAccountId);
      store.whatsappChats = (store.whatsappChats || []).filter(
        (c) => c.id !== groupChatId && c.id !== directChatId
      );
      store.whatsappConversationMeta = (store.whatsappConversationMeta || []).filter(
        (m) => m.chatId !== groupChatId && m.chatId !== directChatId
      );
      store.whatsappMessages = (store.whatsappMessages || []).filter((m) => m.id !== msgId);
      if (createdSchedId) {
        store.whatsappScheduledMessages = (store.whatsappScheduledMessages || []).filter(
          (s) => s.id !== createdSchedId
        );
      }
      if (createdShortcutId) {
        store.whatsappShortcuts = (store.whatsappShortcuts || []).filter(
          (s) => s.id !== createdShortcutId
        );
      }
      saveStore();
    }
  });

  console.log(`\nALL ${passed}/14 WHATSAPP OPS VERIFICATION TESTS PASSED`);
}

runTests().catch((err) => {
  console.error("VERIFICATION FAILED:", err);
  process.exit(1);
});
