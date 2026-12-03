import assert from "node:assert/strict";
import fs from "node:fs";
import { getStore, saveStore } from "../server/store.ts";
import {
  correlateOperationalEvents,
  emitDomainEvent,
  getConnectivityMode,
  getEventCoverageMatrix,
  getEventJournalFilePath,
  getSyncControlCenterSnapshot,
  processEventOutbox,
  reconcileEventJournal,
  recoverEventJournalOnBoot,
  setConnectivityMode,
  type EventSyncTransport,
} from "../server/services/wasitEventEngine.ts";
import { executeGovernedBotTool } from "../server/services/wasitBotEngine.ts";
import {
  sendWhatsAppMessage,
  setWhatsAppTransportForTesting,
} from "../server/whatsapp/whatsappManager.ts";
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
  const prevOnline = getConnectivityMode();
  const prevFrozen = Boolean(store.office.settings.systemFrozen);
  const testRunId = `p2-${Date.now()}`;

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

  setWhatsAppTransportForTesting({
    mode: "MOCK",
    sendMessage: async () => ({ key: { id: `mock-${testRunId}-${Math.random()}` } }),
  });

  try {
    await check("1. Event capture during normal operation", () => {
      setConnectivityMode(true);
      const ev = emitDomainEvent({
        eventType: "REQUEST_CREATED",
        domain: "requests",
        entityType: "RecruitmentRequest",
        entityId: `req-${testRunId}`,
        actorUserId: owner.id,
        dedupKey: `t1-${testRunId}`,
        payload: { code: "REQ-T1", password: "secret-should-be-scrubbed" },
      });
      assert.ok(ev && ev.status === "PENDING");
      assert.equal(ev.payload.password, "[REDACTED]");
    });

    await check("2. Event persistence to durable WAL before synchronization", () => {
      const walPath = getEventJournalFilePath();
      assert.ok(fs.existsSync(walPath), "Expected event_journal.jsonl to exist");
      const content = fs.readFileSync(walPath, "utf8");
      assert.ok(content.includes(`t1-${testRunId}`), "Expected event persisted in WAL before sync");
    });

    await check("3. Internet disconnection (offline mode blocks remote sync)", async () => {
      setConnectivityMode(false);
      assert.equal(getConnectivityMode(), false);
      const res = await processEventOutbox();
      assert.equal(res.skipped, true);
      assert.equal(res.reason, "OFFLINE");
    });

    await check("4. Multiple offline business mutations continue recording locally", () => {
      setConnectivityMode(false);
      const e1 = emitDomainEvent({
        eventType: "CANDIDATE_UPDATED",
        domain: "candidates",
        entityType: "Candidate",
        entityId: `cand-${testRunId}`,
        countryScope: "الفلبين",
        dedupKey: `t4a-${testRunId}`,
        payload: { stage: "APPROVED_MATCHING" },
      });
      const e2 = emitDomainEvent({
        eventType: "PAYMENT_RECORDED",
        domain: "payments",
        entityType: "Payment",
        entityId: `pay-${testRunId}`,
        causationId: e1?.id || null,
        correlationId: e1?.correlationId,
        dedupKey: `t4b-${testRunId}`,
        payload: { amountSar: 1500 },
      });
      assert.ok(e1 && e1.status === "PENDING");
      assert.ok(e2 && e2.status === "PENDING");
      assert.equal(e2.causationId, e1.id);
    });

    await check("5. Process restart recovery with pending events from WAL", () => {
      const beforeCount = (store.eventJournal || []).length;
      // Simulate process restart losing in-memory store entry for t4a while WAL retains it
      store.eventJournal = (store.eventJournal || []).filter((e) => e.dedupKey !== `t4a-${testRunId}`);
      const rec = recoverEventJournalOnBoot();
      assert.ok(rec.reconciledCount >= 1, "Expected WAL replay on boot");
      assert.ok((store.eventJournal || []).some((e) => e.dedupKey === `t4a-${testRunId}`));
      assert.ok((store.eventJournal || []).length >= beforeCount);
    });

    await check("6. Automatic synchronization after reconnection", async () => {
      setConnectivityMode(true);
      const syncedIds: string[] = [];
      const mockSync: EventSyncTransport = async (ev) => {
        syncedIds.push(ev.dedupKey);
        return { ok: true };
      };
      const res = await processEventOutbox(mockSync);
      assert.ok(res.synced >= 3);
      assert.ok(syncedIds.includes(`t1-${testRunId}`));
      assert.ok(syncedIds.includes(`t4a-${testRunId}`));
      assert.ok(syncedIds.includes(`t4b-${testRunId}`));
    });

    await check("7. Duplicate event prevention via dedupKey", () => {
      const first = emitDomainEvent({
        eventType: "CUSTOMER_CREATED",
        domain: "customers",
        entityType: "Customer",
        entityId: `cust-${testRunId}`,
        dedupKey: `dup-evt-${testRunId}`,
      });
      const second = emitDomainEvent({
        eventType: "CUSTOMER_CREATED",
        domain: "customers",
        entityType: "Customer",
        entityId: `cust-${testRunId}`,
        dedupKey: `dup-evt-${testRunId}`,
      });
      assert.equal(first?.id, second?.id);
    });

    await check("8. Duplicate action prevention (WhatsApp mock idempotency)", async () => {
      let sends = 0;
      setWhatsAppTransportForTesting({
        mode: "MOCK",
        sendMessage: async () => {
          sends++;
          return { key: { id: `mock-idem-${testRunId}-${sends}` } };
        },
      });
      const r1 = await sendWhatsAppMessage({
        phone: "966508887766",
        text: "Phase 2 Idempotency",
        senderName: "Tester",
        idempotencyKey: `p2-wa-idem-${testRunId}`,
      });
      const r2 = await sendWhatsAppMessage({
        phone: "966508887766",
        text: "Phase 2 Idempotency",
        senderName: "Tester",
        idempotencyKey: `p2-wa-idem-${testRunId}`,
      });
      assert.equal(sends, 1);
      assert.equal(r1.message.id, r2.message.id);
    });

    await check("9. Interrupted synchronization recovery (SYNCING -> PENDING -> SYNCED)", async () => {
      setConnectivityMode(true);
      const ev = emitDomainEvent({
        eventType: "DOCUMENT_UPLOADED",
        domain: "documents",
        entityType: "Document",
        entityId: `doc-${testRunId}`,
        dedupKey: `interrupted-${testRunId}`,
      })!;
      ev.status = "SYNCING";
      const res = await processEventOutbox(async () => ({ ok: true }));
      assert.ok(res.recoveredSyncing >= 1);
      assert.equal(ev.status, "SYNCED");
    });

    await check("10. Retry recovery after transient transport failure", async () => {
      setConnectivityMode(true);
      const ev = emitDomainEvent({
        eventType: "INTERVIEW_SCHEDULED",
        domain: "interviews",
        entityType: "Interview",
        entityId: `intv-${testRunId}`,
        dedupKey: `retry-${testRunId}`,
        maxRetries: 3,
      })!;
      await processEventOutbox(async (item) =>
        item.dedupKey === `retry-${testRunId}` ? { ok: false, error: "503 Transient" } : { ok: true }
      );
      assert.equal(ev.status, "FAILED");
      assert.equal(ev.retryCount, 1);
      ev.nextRetryAt = new Date(Date.now() - 1000).toISOString();
      await processEventOutbox(async () => ({ ok: true }));
      assert.equal(ev.status, "SYNCED");
    });

    await check("11. Dead-letter handling when maxRetries reached", async () => {
      setConnectivityMode(true);
      const ev = emitDomainEvent({
        eventType: "INTEGRATION_ERROR",
        domain: "system_health",
        entityType: "Integration",
        entityId: `intg-${testRunId}`,
        dedupKey: `dlq-${testRunId}`,
        maxRetries: 1,
      })!;
      await processEventOutbox(async (item) =>
        item.dedupKey === `dlq-${testRunId}` ? { ok: false, error: "Fatal 400" } : { ok: true }
      );
      assert.equal(ev.status, "DEAD_LETTER");
      assert.ok((store.eventDeadLetters || []).some((d) => d.id === ev.id));
    });

    await check("12. Event ordering (causal/chronological order preserved during sync)", async () => {
      setConnectivityMode(true);
      const eA = emitDomainEvent({
        eventType: "ORDER_A",
        domain: "requests",
        entityType: "Request",
        entityId: `ord-${testRunId}`,
        dedupKey: `ord-a-${testRunId}`,
      })!;
      const eB = emitDomainEvent({
        eventType: "ORDER_B",
        domain: "requests",
        entityType: "Request",
        entityId: `ord-${testRunId}`,
        causationId: eA.id,
        dedupKey: `ord-b-${testRunId}`,
      })!;
      const order: string[] = [];
      await processEventOutbox(async (item) => {
        if (item.dedupKey === `ord-a-${testRunId}` || item.dedupKey === `ord-b-${testRunId}`) {
          order.push(item.dedupKey);
        }
        return { ok: true };
      });
      assert.deepEqual(order, [`ord-a-${testRunId}`, `ord-b-${testRunId}`]);
      assert.equal(eB.causationId, eA.id);
    });

    await check("13. Conflict detection (CONFLICT state recorded)", async () => {
      setConnectivityMode(true);
      const ev = emitDomainEvent({
        eventType: "FINANCE_INVOICE_UPDATED",
        domain: "finance",
        entityType: "Invoice",
        entityId: `inv-${testRunId}`,
        dedupKey: `conflict-${testRunId}`,
      })!;
      await processEventOutbox(async (item) =>
        item.dedupKey === `conflict-${testRunId}`
          ? { ok: false, conflict: true, error: "Version mismatch v2 vs v1" }
          : { ok: true }
      );
      assert.equal(ev.status, "CONFLICT");
      assert.ok(ev.conflictDetails?.includes("Version mismatch"));
    });

    await check("14. Concurrent writes & single-flight outbox mutex safety", async () => {
      setConnectivityMode(true);
      const items = await Promise.all(
        Array.from({ length: 5 }, (_, idx) =>
          Promise.resolve(
            emitDomainEvent({
              eventType: "CONCURRENT_TASK",
              domain: "employees",
              entityType: "Task",
              entityId: `t-${testRunId}-${idx}`,
              dedupKey: `conc-${testRunId}-${idx}`,
            })
          )
        )
      );
      assert.equal(items.filter(Boolean).length, 5);
      const [r1, r2] = await Promise.all([
        processEventOutbox(async () => ({ ok: true })),
        processEventOutbox(async () => ({ ok: true })),
      ]);
      assert.equal(r1.synced, r2.synced, "Outbox mutex should share in-flight result");
    });

    await check("15. RBAC isolation on Sync Control Center snapshot", () => {
      const staffSnap = getSyncControlCenterSnapshot({
        userId: "staff-1",
        isOwner: false,
        roles: ["Customer Service"],
        permissions: ["customers:view"],
        user: { countryScopedAccess: false, delegateCountry: null },
      });
      assert.ok(
        staffSnap.recentEvents.every((e) => e.domain !== "finance" && e.domain !== "payments"),
        "User without finance:view must not see finance/payment events"
      );
    });

    await check("16. countryScope isolation on Sync Center & correlated risks", () => {
      emitDomainEvent({
        eventType: "CANDIDATE_MISSING_DOCS",
        domain: "candidates",
        entityType: "Candidate",
        entityId: `cand-id-${testRunId}`,
        countryScope: "إندونيسيا",
        dedupKey: `scope-id-${testRunId}`,
      });
      const phSnap = getSyncControlCenterSnapshot({
        userId: "del-ph",
        isOwner: false,
        roles: ["Delegate"],
        permissions: ["candidates:view", "requests:view"],
        user: { countryScopedAccess: true, delegateCountry: "الفلبين" },
      });
      assert.equal(phSnap.scopedCountry, "الفلبين");
      assert.ok(
        phSnap.recentEvents.every((e) => e.countryScope !== "إندونيسيا"),
        "Philippines delegate must not see Indonesia-scoped events"
      );
    });

    await check("17. systemFrozen enforcement blocks business mutation events", () => {
      store.office.settings.systemFrozen = true;
      const blocked = emitDomainEvent({
        eventType: "CUSTOMER_UPDATED",
        domain: "customers",
        entityType: "Customer",
        entityId: `cust-frz-${testRunId}`,
        dedupKey: `frz-${testRunId}`,
      });
      assert.equal(blocked, null);
      store.office.settings.systemFrozen = false;
    });

    await check("18. Cloud AI unavailability still allows local correlation & monitoring", () => {
      setConnectivityMode(false);
      const risks = correlateOperationalEvents(store);
      assert.ok(Array.isArray(risks));
      const recon = reconcileEventJournal();
      assert.equal(recon.ok, true);
      assert.ok(recon.alertsCount >= 0);
    });

    await check("19. Background processing works while assistant UI is closed (server-side outbox + supervisor)", async () => {
      setConnectivityMode(true);
      const ev = emitDomainEvent({
        eventType: "BACKGROUND_CHECK",
        domain: "system_health",
        entityType: "Worker",
        entityId: `bg-${testRunId}`,
        dedupKey: `bg-${testRunId}`,
      })!;
      const out = await processEventOutbox(async () => ({ ok: true }));
      assert.ok(out.ok && ev.status === "SYNCED");
      const matrix = getEventCoverageMatrix();
      assert.equal(matrix.length, 10, "Expected all 10 ERP domains in coverage matrix");
    });

    await check("20. Data integrity after simulated failures & bot tool rejection", async () => {
      const toolRes = await executeGovernedBotTool(
        "unimplemented_phase2_probe",
        {},
        {
          actor: ownerActor,
          threadId: "t-p2",
          messageId: "m-p2",
          language: "ar",
          richCards: [],
          proposals: [],
          traces: [],
          channel: "API",
        }
      );
      assert.equal((toolRes as { ok?: boolean }).ok, false);
      const walLines = fs
        .readFileSync(getEventJournalFilePath(), "utf8")
        .trim()
        .split(/\r?\n/)
        .filter(Boolean);
      for (const line of walLines.slice(-20)) {
        assert.doesNotThrow(() => JSON.parse(line), "Every WAL line must be valid JSON");
      }
    });
  } finally {
    setWhatsAppTransportForTesting(null);
    store.office.settings.systemFrozen = prevFrozen;
    setConnectivityMode(prevOnline);
    saveStore();
  }

  console.log(`\nALL ${passed}/20 PHASE 2 EVENT ENGINE TESTS PASSED`);
}

main().catch((err) => {
  console.error("PHASE 2 VERIFICATION FAILED:", err);
  process.exit(1);
});
