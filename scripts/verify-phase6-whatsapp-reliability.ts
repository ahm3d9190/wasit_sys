import assert from "node:assert/strict";
import { getStore, saveStore } from "../server/store.ts";
import {
  applyWhatsAppDeliveryReceipt,
  recoverPendingWhatsAppDeliveriesOnBoot,
  sendWhatsAppMessage,
  setWhatsAppTransportForTesting,
} from "../server/whatsapp/whatsappManager.ts";

async function main() {
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  };

  const store = getStore();
  store.office.settings.systemFrozen = false;
  const runId = `p6-wa-${Date.now()}`;
  let sendCount = 0;

  try {
    await check("1. Pre-send PREPARED/SENDING persistence & ambiguous network timeout -> DELIVERY_UNKNOWN blocks blind retry", async () => {
      setWhatsAppTransportForTesting({
        mode: "MOCK",
        async sendMessage() {
          sendCount += 1;
          throw new Error("socket ETIMEDOUT after acceptance");
        },
      });

      const idem = `wa-ambig-${runId}`;
      let threw = false;
      try {
        await sendWhatsAppMessage({
          phone: "0556667788",
          text: "اختبار غموض التسليم",
          senderName: "Phase 6 WA",
          idempotencyKey: idem,
        });
      } catch {
        threw = true;
      }
      assert.ok(threw);
      const rec = (store.whatsappMessages || []).find((m) => m.idempotencyKey === idem);
      assert.ok(rec, "Durable message record must exist even after network timeout");
      assert.equal(rec.deliveryState, "DELIVERY_UNKNOWN");

      // Attempting to blindly retry same idempotencyKey must be blocked
      const countBefore = sendCount;
      let retryBlocked = false;
      try {
        await sendWhatsAppMessage({
          phone: "0556667788",
          text: "اختبار غموض التسليم",
          senderName: "Phase 6 WA",
          idempotencyKey: idem,
        });
      } catch (err) {
        retryBlocked = true;
        assert.ok(String((err as Error).message).includes("RECONCILIATION_REQUIRED"));
      }
      assert.ok(retryBlocked);
      assert.equal(sendCount, countBefore, "Blind retry must not call provider again");
    });

    await check("2. Boot recovery transitions interrupted SENDING -> RECONCILIATION_REQUIRED (no blind resend)", () => {
      const msgId = `msg-crash-${runId}`;
      store.whatsappMessages = store.whatsappMessages || [];
      store.whatsappMessages.unshift({
        id: msgId,
        chatId: `chat-${runId}`,
        accountId: "mock-wa-account",
        direction: "OUTBOUND",
        messageType: "TEXT",
        body: "رسالة متوقفة أثناء الإرسال",
        status: "SENT",
        deliveryState: "SENDING",
        senderName: "Phase 6 WA",
        idempotencyKey: `wa-crash-${runId}`,
        createdAt: new Date().toISOString(),
      });

      const rec = recoverPendingWhatsAppDeliveriesOnBoot();
      assert.ok(rec.reconciledUnknown >= 1);
      const updated = store.whatsappMessages.find((m) => m.id === msgId)!;
      assert.equal(updated.deliveryState, "RECONCILIATION_REQUIRED");
      assert.equal(updated.status, "FAILED");
    });

    await check("3. Duplicate & out-of-order delivery receipts: READ cannot downgrade to DELIVERED", async () => {
      const waId = `wa-id-${runId}`;
      setWhatsAppTransportForTesting({
        mode: "MOCK",
        async sendMessage() {
          sendCount += 1;
          return { key: { id: waId } };
        },
      });

      const sent = await sendWhatsAppMessage({
        phone: "0557778899",
        text: "اختبار ترتيب الإيصالات",
        senderName: "Phase 6 WA",
        idempotencyKey: `wa-order-${runId}`,
      });
      assert.equal(sent.message.deliveryState, "ACCEPTED");

      applyWhatsAppDeliveryReceipt(waId, "READ");
      assert.equal(sent.message.deliveryState, "READ");

      // Duplicate READ & late out-of-order DELIVERED must not downgrade READ
      applyWhatsAppDeliveryReceipt(waId, "READ");
      applyWhatsAppDeliveryReceipt(waId, "DELIVERED");
      assert.equal(sent.message.deliveryState, "READ");
      assert.equal(sent.message.status, "READ");
    });

    await check("4. Crash before acceptance: explicit non-network rejection transitions PREPARED -> FAILED and allows safe retry", async () => {
      let failMode = true;
      setWhatsAppTransportForTesting({
        mode: "MOCK",
        async sendMessage() {
          if (failMode) throw new Error("Recipient not registered on WhatsApp");
          return { key: { id: `wa-retry-ok-${runId}` } };
        },
      });

      const idem = `wa-explicit-fail-${runId}`;
      let firstFailed = false;
      try {
        await sendWhatsAppMessage({
          phone: "0553334455",
          text: "اختبار إعادة المحاولة",
          senderName: "Phase 6 WA",
          idempotencyKey: idem,
        });
      } catch {
        firstFailed = true;
      }
      assert.ok(firstFailed);
      const rec = (store.whatsappMessages || []).find((m) => m.idempotencyKey === idem);
      assert.equal(rec?.deliveryState, "FAILED");

      // Explicit FAILED allows controlled retry
      failMode = false;
      const retried = await sendWhatsAppMessage({
        phone: "0553334455",
        text: "اختبار إعادة المحاولة",
        senderName: "Phase 6 WA",
        idempotencyKey: idem,
      });
      assert.equal(retried.message.deliveryState, "ACCEPTED");
    });

    saveStore();
    console.log(`\nALL ${passed}/4 PHASE 6 WHATSAPP RELIABILITY CHECKS PASSED`);
  } finally {
    setWhatsAppTransportForTesting(null);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
