import assert from "node:assert/strict";
import fs from "node:fs";
import { getStore, saveStore } from "../server/store.ts";
import {
  initCentralIntelligenceEventListener,
  runCentralIntelligenceCycle,
} from "../server/services/wasitCentralIntelligence.ts";
import {
  emitDomainEvent,
  getEventJournalFilePath,
  processEventOutbox,
  recoverEventJournalOnBoot,
  registerEventIntelligenceHook,
  setConnectivityMode,
} from "../server/services/wasitEventEngine.ts";
import { escalateOverdueBotTasks } from "../server/services/wasitBotV3Engine.ts";
import { dispatchEndOfDayReports } from "../server/services/executiveReportingService.ts";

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
  const runId = `p4-${Date.now()}`;
  const prevOnline = store.eventSyncState?.online ?? true;
  const owner = store.users.find((u) => u.id === store.office.ownerId) || store.users[0];
  assert.ok(owner, "Expected owner user");

  const testTaskId = `task-${runId}`;
  const testWaMsgId = `wa-fail-${runId}`;

  try {
    await check("1. Event-triggered intelligence processes real domain events promptly without UI", async () => {
      initCentralIntelligenceEventListener();
      let triggered = false;
      const origHook = registerEventIntelligenceHook;
      assert.equal(typeof origHook, "function");

      const reqId = `req-${runId}`;
      store.requests.unshift({
        id: reqId,
        code: `REQ-${runId}`,
        customerId: store.customers[0]?.id || "cust-1",
        status: "OPEN",
        location: "الرياض",
        notes: "Event-triggered test",
        lineItems: [
          {
            id: `li-${runId}`,
            profession: "سائق خاص",
            nationality: "الهند",
            quantities: { orq: 1, cq: 0, erq: 1, aaq: 0, dhq: 0, ipq: 0, ruq: 0 },
          },
        ],
        createdAt: new Date(Date.now() - 4 * 86_400_000).toISOString(),
        updatedAt: new Date(Date.now() - 4 * 86_400_000).toISOString(),
      } as never);

      emitDomainEvent({
        eventType: "REQUEST_CREATED",
        domain: "requests",
        entityType: "RecruitmentRequest",
        entityId: reqId,
        actorUserId: owner.id,
        dedupKey: `p4-ev-${runId}`,
      });

      await new Promise((r) => setTimeout(r, 380));
      const inc = (store.operationalIncidents || []).find(
        (i) => i.dedupKey === `intel:req-risk:${reqId}`
      );
      if (inc) triggered = true;
      assert.ok(triggered, "Expected event-triggered intelligence to create incident automatically");
      assert.equal(inc?.category, "RECRUITMENT");
      assert.ok(inc?.rootCauseHypothesisAr);

      store.requests = store.requests.filter((r) => r.id !== reqId);
      runCentralIntelligenceCycle({ autoExecuteLowRisk: false });
      assert.equal(inc?.status, "RESOLVED");
      assert.equal(inc?.verificationResult?.verified, true);
    });

    await check("2. Internal service emitters: escalateOverdueBotTasks & dispatchEndOfDayReports emit domain events", () => {
      if (!Array.isArray(store.botEmployeeTasks)) store.botEmployeeTasks = [];
      store.botEmployeeTasks.unshift({
        id: testTaskId,
        title: `مهمة متأخرة ${runId}`,
        description: "Test overdue task",
        assigneeUserId: owner.id,
        assigneeName: owner.fullName,
        creatorUserId: owner.id,
        creatorName: owner.fullName,
        priority: "URGENT",
        status: "PENDING",
        dueDate: new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10),
        escalatedAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as never);

      const escCount = escalateOverdueBotTasks();
      assert.ok(escCount >= 1);
      assert.ok(
        (store.eventJournal || []).some(
          (e) => e.eventType === "EMPLOYEE_TASK_ESCALATED" && e.entityId === testTaskId
        )
      );

      dispatchEndOfDayReports({ manual: true, actorUserId: owner.id });
      assert.ok((store.eventJournal || []).some((e) => e.eventType === "EOD_REPORT_DISPATCHED"));
    });

    await check("3. Employee Ops & Failed WhatsApp incidents detected with category & hypothesis", () => {
      if (!Array.isArray(store.whatsappMessages)) store.whatsappMessages = [];
      store.whatsappMessages.unshift({
        id: testWaMsgId,
        chatId: "chat-test",
        accountId: "acc-test",
        direction: "OUTBOUND",
        messageType: "TEXT",
        body: "Failed test",
        status: "FAILED",
        createdAt: new Date().toISOString(),
      });

      runCentralIntelligenceCycle({ autoExecuteLowRisk: false });
      const empInc = (store.operationalIncidents || []).find(
        (i) => i.dedupKey === `intel:emp-task-overdue:${testTaskId}`
      );
      assert.ok(empInc && empInc.category === "EMPLOYEE_OPS");

      const waInc = (store.operationalIncidents || []).find(
        (i) => i.dedupKey === "intel:wa-failed-deliveries"
      );
      assert.ok(waInc && waInc.category === "CUSTOMER_WHATSAPP");
    });

    await check("4. Local-only transport honesty & truncated WAL trailing line recovery", async () => {
      setConnectivityMode(true);
      const out = await processEventOutbox();
      assert.equal(out.syncState.transportMode, "LOCAL_ONLY");

      const walPath = getEventJournalFilePath();
      const origSize = fs.statSync(walPath).size;
      fs.appendFileSync(walPath, '{"id":"truncated-incomplete-line"', "utf8");
      const rec = recoverEventJournalOnBoot();
      assert.ok(rec.syncState);
      fs.truncateSync(walPath, origSize);
    });
  } finally {
    registerEventIntelligenceHook(null);
    store.botEmployeeTasks = (store.botEmployeeTasks || []).filter((t) => t.id !== testTaskId);
    store.whatsappMessages = (store.whatsappMessages || []).filter((m) => m.id !== testWaMsgId);
    store.operationalIncidents = (store.operationalIncidents || []).filter(
      (i) => !i.dedupKey.includes(runId)
    );
    setConnectivityMode(prevOnline);
    saveStore();
  }

  console.log(`\nALL ${passed}/4 PHASE 4 DIRECTOR & HARDENING TESTS PASSED`);
}

main().catch((err) => {
  console.error("PHASE 4 VERIFICATION FAILED:", err);
  process.exit(1);
});

