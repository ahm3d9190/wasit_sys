import assert from "node:assert/strict";
import { getStore, saveStore, toPublicUser } from "../server/store.ts";
import type { AiAuthActor } from "../server/ai/rbacPolicy.ts";
import type { PermissionCode } from "../src/shared/types.ts";
import {
  BOT_TOOL_HANDLER_CLASSIFICATION,
  dispatchWasitBotTool,
} from "../server/services/wasitBotTools.ts";
import { setWhatsAppTransportForTesting } from "../server/whatsapp/whatsappManager.ts";
import { getEventCoverageMatrix } from "../server/services/wasitEventEngine.ts";

async function main() {
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  };

  const store = getStore();
  const owner = store.users.find((u) => !u.deletedAt && (u.id === store.office.ownerId || u.roleIds.includes("role_owner"))) || store.users[0];
  assert.ok(owner);
  const pub = toPublicUser(owner, store);
  const ownerActor: AiAuthActor = {
    userId: owner.id,
    userEmail: owner.email,
    userName: owner.fullName,
    isOwner: true,
    roles: pub.roles,
    roleLabelsAr: pub.roles,
    roleLabelsEn: pub.roles,
    permissions: pub.permissions as PermissionCode[],
    assignedCountry: null,
    maskFinancials: false,
    maskPhones: false,
    maskSponsorDetails: false,
    canManageSettings: true,
    canSendToReports: true,
    ipAddress: "127.0.0.1",
  };

  const runId = `p6-cov-${Date.now()}`;
  setWhatsAppTransportForTesting({
    mode: "MOCK",
    async sendMessage() {
      return { key: { id: `wa-${runId}` } };
    },
  });

  try {
    await check("1. All mutating handlers in BOT_TOOL_HANDLER_CLASSIFICATION are marked emitsDomainEvent=true", () => {
      const mutating = Object.entries(BOT_TOOL_HANDLER_CLASSIFICATION).filter(
        ([, meta]) => meta.classification !== "READ_ONLY"
      );
      assert.equal(mutating.length, 5);
      for (const [name, meta] of mutating) {
        assert.equal(meta.emitsDomainEvent, true, `Handler ${name} must emit domain event`);
      }
    });

    await check("2. save_taught_memory emits BOT_MEMORY_TAUGHT with actorUserId & idempotency", async () => {
      const before = (store.eventJournal || []).length;
      const res = await dispatchWasitBotTool(
        "save_taught_memory",
        { content: `قاعدة تغطية ${runId}`, scope: "USER" },
        {
          actor: ownerActor,
          threadId: `t-${runId}`,
          messageId: `m1-${runId}`,
          language: "ar",
          richCards: [],
          proposals: [],
          traces: [],
          idempotencyKey: `idem-mem-${runId}`,
        }
      );
      assert.equal(res.ok, true);
      const evt = (store.eventJournal || []).find((e) => e.dedupKey === `bot-mem:idem-mem-${runId}`);
      assert.ok(evt, "BOT_MEMORY_TAUGHT event must be emitted");
      assert.equal(evt.actorUserId, owner.id);
      assert.ok((store.eventJournal || []).length > before);
    });

    await check("3. add_whatsapp_internal_note & schedule_whatsapp_message emit WHATSAPP domain events", async () => {
      const noteRes = await dispatchWasitBotTool(
        "add_whatsapp_internal_note",
        { chatId: `chat-${runId}`, text: "ملاحظة داخلية" },
        {
          actor: ownerActor,
          threadId: `t-${runId}`,
          messageId: `m2-${runId}`,
          language: "ar",
          richCards: [],
          proposals: [],
          traces: [],
          idempotencyKey: `idem-note-${runId}`,
        }
      );
      assert.equal(noteRes.ok, true);
      assert.ok((store.eventJournal || []).some((e) => e.dedupKey === `wa-note:idem-note-${runId}`));

      const schedRes = await dispatchWasitBotTool(
        "schedule_whatsapp_message",
        { phone: "0554443322", text: "رسالة مجدولة", scheduledAt: new Date(Date.now() + 3600_000).toISOString() },
        {
          actor: ownerActor,
          threadId: `t-${runId}`,
          messageId: `m3-${runId}`,
          language: "ar",
          richCards: [],
          proposals: [],
          traces: [],
          idempotencyKey: `idem-sched-${runId}`,
        }
      );
      assert.equal(schedRes.ok, true);
      assert.ok((store.eventJournal || []).some((e) => e.dedupKey === `wa-sched:idem-sched-${runId}`));
    });

    await check("4. toggle_system_freeze emits SYSTEM_FREEZE_TOGGLED even when freezing", async () => {
      const freezeRes = await dispatchWasitBotTool(
        "toggle_system_freeze",
        { frozen: true, reason: "Phase 6 coverage check" },
        {
          actor: ownerActor,
          threadId: `t-${runId}`,
          messageId: `m4-${runId}`,
          language: "ar",
          richCards: [],
          proposals: [],
          traces: [],
          idempotencyKey: `idem-frz-${runId}`,
        }
      );
      assert.equal(freezeRes.ok, true);
      assert.ok((store.eventJournal || []).some((e) => e.dedupKey === `sys-freeze:idem-frz-${runId}`));

      // Unfreeze cleanly
      await dispatchWasitBotTool(
        "toggle_system_freeze",
        { frozen: false, reason: "Restore after test" },
        {
          actor: ownerActor,
          threadId: `t-${runId}`,
          messageId: `m5-${runId}`,
          language: "ar",
          richCards: [],
          proposals: [],
          traces: [],
          idempotencyKey: `idem-unfrz-${runId}`,
        }
      );
    });

    await check("5. Event coverage matrix reports 10 ERP domains accurately", () => {
      const matrix = getEventCoverageMatrix();
      assert.equal(matrix.length, 10);
    });

    saveStore();
    console.log(`\nALL ${passed}/5 PHASE 6 EVENT COVERAGE CHECKS PASSED`);
  } finally {
    store.office.settings.systemFrozen = false;
    setWhatsAppTransportForTesting(null);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

