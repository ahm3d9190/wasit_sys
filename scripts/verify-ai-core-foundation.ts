import assert from "node:assert/strict";
import { getStore } from "../server/store.ts";
import { executeGovernedBotTool } from "../server/services/wasitBotEngine.ts";
import { getAuthorizedBotToolsForActor } from "../server/services/wasitBotTools.ts";
import {
  approveAndResumeWorkflowExecution,
  enqueueBotWorkflow,
  processPendingWorkflowQueue,
} from "../server/services/wasitBotWorkflow.ts";
import { queryBotForensicAudit } from "../server/services/wasitBotAudit.ts";
import {
  applyWhatsAppDeliveryReceipt,
  processScheduledWhatsAppMessages,
  sendWhatsAppMessage,
  setWhatsAppTransportForTesting,
} from "../server/whatsapp/whatsappManager.ts";
import { setPhoneOptOut } from "../server/whatsapp/whatsappReliability.ts";
import type { AiAuthActor } from "../server/ai/rbacPolicy.ts";

let passed = 0;
function check(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed++;
      console.log(`PASS: ${name}`);
    });
}

async function main() {
  const store = getStore();
  const owner = store.users.find((u) => u.id === store.office.ownerId) || store.users[0];
  assert.ok(owner, "Expected owner user in store");

  const ownerActor: AiAuthActor = {
    userId: owner.id,
    userEmail: owner.email,
    userName: owner.fullName,
    isOwner: true,
    roles: ["Owner"],
    roleLabelsAr: ["مالك المكتب"],
    roleLabelsEn: ["Owner"],
    permissions: [],
    assignedCountry: null,
    maskFinancials: false,
    maskPhones: false,
    maskSponsorDetails: false,
    canManageSettings: true,
    canSendToReports: true,
    ipAddress: "127.0.0.1",
  };

  const limitedActor: AiAuthActor = {
    ...ownerActor,
    userId: "limited-user",
    isOwner: false,
    roles: ["Candidate Officer"],
    permissions: ["candidates:view"],
  };

  const mockRunId = Date.now();
  const mockSentCalls: Array<{ jid: string; text?: string }> = [];
  setWhatsAppTransportForTesting({
    mode: "MOCK",
    sendMessage: async (jid, payload) => {
      mockSentCalls.push({ jid, text: payload.text });
      return { key: { id: `mock-wa-${mockRunId}-${mockSentCalls.length}` } };
    },
  });

  try {
    await check("1. Unknown/unimplemented tool is explicitly rejected & audited as FAILED (no silent ok:true)", async () => {
      const res = await executeGovernedBotTool(
        "non_existent_unwired_tool",
        {},
        {
          actor: ownerActor,
          threadId: "t-test-1",
          messageId: "m-test-1",
          language: "ar",
          richCards: [],
          proposals: [],
          traces: [],
          channel: "API",
        }
      );
      assert.equal((res as { ok?: boolean }).ok, false);
      assert.equal((res as { errorCode?: string }).errorCode, "TOOL_NOT_IMPLEMENTED");
      const latestAudit = queryBotForensicAudit({ limit: 5 }).find(
        (a) => a.toolName === "non_existent_unwired_tool"
      );
      assert.ok(latestAudit && latestAudit.observedEffect.result === "FAILED");
    });

    await check("2. RBAC tool schema filtering never exposes unauthorized tools", () => {
      const limitedTools = getAuthorizedBotToolsForActor(limitedActor).map((t) => t.name);
      assert.ok(limitedTools.includes("search_candidates"));
      assert.ok(!limitedTools.includes("send_whatsapp_message"));
      assert.ok(!limitedTools.includes("create_invoice"));
      assert.ok(!limitedTools.includes("toggle_system_freeze"));

      const ownerTools = getAuthorizedBotToolsForActor(ownerActor).map((t) => t.name);
      assert.ok(ownerTools.includes("send_whatsapp_message"));
      assert.ok(ownerTools.includes("create_invoice"));
    });

    await check("3. Real TIER_1 workflow executes actual tool & populates real resultSummary", async () => {
      const { execution } = enqueueBotWorkflow({
        idempotencyKey: `wf-real-t1-${Date.now()}`,
        userId: owner.id,
        userRole: "OWNER",
        channel: "API",
        originalRequest: "استعلام عدد الطلبات",
        steps: [
          {
            stepKey: "step_query",
            labelAr: "استعلام الطلبات",
            toolName: "query_system_data",
            args: { domain: "requests", operation: "count" },
          },
        ],
      });
      await processPendingWorkflowQueue();
      const updated = (store.botWorkflowExecutions || []).find((w) => w.id === execution.id)!;
      assert.equal(updated.status, "COMPLETED");
      assert.equal(updated.steps[0].status, "COMPLETED");
      assert.ok(updated.steps[0].resultSummary?.includes("requests"), "Expected real query result JSON");
    });

    await check("4. TIER_3 WhatsApp workflow pauses PENDING_APPROVAL, then executes on mock transport after approval", async () => {
      const beforeCount = mockSentCalls.length;
      const { execution } = enqueueBotWorkflow({
        idempotencyKey: `wf-wa-t3-${Date.now()}`,
        userId: owner.id,
        userRole: "OWNER",
        channel: "API",
        originalRequest: "إرسال رسالة واتساب تجريبية",
        steps: [
          {
            stepKey: "step_wa",
            labelAr: "إرسال واتساب",
            toolName: "send_whatsapp_message",
            args: { phone: "966501112233", text: "مرحباً عميلنا العزيز (اختبار)" },
          },
        ],
      });
      await processPendingWorkflowQueue();
      const paused = (store.botWorkflowExecutions || []).find((w) => w.id === execution.id)!;
      assert.equal(paused.status, "PENDING_APPROVAL");
      assert.equal(mockSentCalls.length, beforeCount, "Must NOT send before explicit approval");

      const resumed = await approveAndResumeWorkflowExecution(execution.id, owner.id);
      assert.ok(resumed);
      assert.equal(resumed.status, "COMPLETED");
      assert.equal(resumed.approvedByUserId, owner.id);
      assert.equal(mockSentCalls.length, beforeCount + 1, "Expected 1 mock dispatch after approval");
    });

    await check("5. Failing workflow retries and moves to DEAD_LETTER at maxRetries", async () => {
      const { execution } = enqueueBotWorkflow({
        idempotencyKey: `wf-dlq-${Date.now()}`,
        userId: owner.id,
        userRole: "OWNER",
        channel: "API",
        originalRequest: "أداة غير موجودة",
        steps: [
          {
            stepKey: "step_fail",
            labelAr: "خطوة فاشلة",
            toolName: "non_existent_unwired_tool",
            args: {},
          },
        ],
      });
      execution.maxRetries = 1;
      await processPendingWorkflowQueue();
      const dlq = (store.botWorkflowExecutions || []).find((w) => w.id === execution.id)!;
      assert.equal(dlq.status, "DEAD_LETTER");
      assert.equal(dlq.steps[0].status, "FAILED");
    });

    await check("6. Mock WhatsApp lifecycle enforces idempotency, opt-out, ACCEPTED->DELIVERED receipts & scheduled dispatch", async () => {
      const testPhone = "966509998877";
      const beforeCount = mockSentCalls.length;
      const idem = `idem-mock-${Date.now()}`;

      const first = await sendWhatsAppMessage({
        phone: testPhone,
        text: "اختبار التوصيل الموثوق",
        senderName: "Mock Tester",
        idempotencyKey: idem,
        initiatingEvent: "UNIT_TEST",
        responsibleActorId: owner.id,
      });
      assert.equal(first.message.deliveryState, "ACCEPTED");
      assert.equal(first.message.transportMode, "MOCK");
      assert.equal(mockSentCalls.length, beforeCount + 1);

      // Duplicate idempotency key does NOT re-send
      const dup = await sendWhatsAppMessage({
        phone: testPhone,
        text: "اختبار التوصيل الموثوق",
        senderName: "Mock Tester",
        idempotencyKey: idem,
      });
      assert.equal(dup.message.id, first.message.id);
      assert.equal(mockSentCalls.length, beforeCount + 1);

      // Delivery receipt transitions ACCEPTED -> DELIVERED
      const delivered = applyWhatsAppDeliveryReceipt(first.message.waMessageId!, "DELIVERED");
      assert.ok(delivered);
      assert.equal(delivered.deliveryState, "DELIVERED");
      assert.equal(delivered.status, "DELIVERED");

      // Opt-out blocks subsequent sends
      setPhoneOptOut(testPhone, true);
      await assert.rejects(
        () =>
          sendWhatsAppMessage({
            phone: testPhone,
            text: "رسالة بعد الإيقاف",
            senderName: "Mock Tester",
          }),
        /Opt-Out/
      );
      setPhoneOptOut(testPhone, false);

      // Scheduled message queue dispatch via single authoritative scheduler
      if (!Array.isArray(store.whatsappScheduledMessages)) store.whatsappScheduledMessages = [];
      const schedId = `sched-test-${Date.now()}`;
      store.whatsappScheduledMessages.push({
        id: schedId,
        accountId: "mock-wa-account",
        chatId: first.chat.id,
        jid: `${testPhone}@s.whatsapp.net`,
        phone: testPhone,
        text: "رسالة مجدولة تجريبية",
        scheduledAt: new Date(Date.now() - 5000).toISOString(),
        status: "PENDING",
        initiatingEvent: "SCHEDULED_TEST",
        createdByUserId: owner.id,
        createdAt: new Date().toISOString(),
      });
      const schedRes = await processScheduledWhatsAppMessages();
      assert.ok(schedRes.sent >= 1);
      const schedRow = store.whatsappScheduledMessages.find((s) => s.id === schedId)!;
      assert.equal(schedRow.status, "SENT");
    });
  } finally {
    setWhatsAppTransportForTesting(null);
  }

  console.log(`\nALL ${passed}/6 AI CORE FOUNDATION CHECKS PASSED`);
}

main().catch((err) => {
  console.error("FOUNDATION VERIFICATION FAILED:", err);
  process.exit(1);
});

