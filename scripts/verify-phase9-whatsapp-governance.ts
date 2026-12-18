import assert from "node:assert/strict";
import { getStore } from "../server/store.ts";
import { sendWhatsAppMessage, setWhatsAppTransportForTesting } from "../server/whatsapp/whatsappManager.ts";
import { setPhoneOptOut } from "../server/whatsapp/whatsappReliability.ts";

async function main() {
  const store = getStore();
  store.office.settings.systemFrozen = false;
  const runId = `p9-wa-${Date.now()}`;
  setWhatsAppTransportForTesting({
    mode: "MOCK",
    async sendMessage() {
      return { key: { id: `wa-${runId}` } };
    },
  });
  try {
    setPhoneOptOut("0507776655", true);
    let blocked = false;
    try {
      await sendWhatsAppMessage({ phone: "0507776655", text: "test", senderName: "P9" });
    } catch {
      blocked = true;
    } finally {
      setPhoneOptOut("0507776655", false);
    }
    assert.ok(blocked, "Opt-out must block proactive WhatsApp communication");
    const okRes = await sendWhatsAppMessage({ phone: "0557776655", text: `P9 governed ${runId}`, senderName: "P9", idempotencyKey: `p9-wa-${runId}` });
    assert.equal(okRes.message.deliveryState, "ACCEPTED");
    console.log("PASS: PHASE 9 WHATSAPP PROACTIVE GOVERNANCE VERIFIED");
  } finally {
    setWhatsAppTransportForTesting(null);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

