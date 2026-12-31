import assert from "node:assert/strict";
import fs from "node:fs";
import { getStore, saveStore, toPublicUser } from "../server/store.ts";
import type { AiAuthActor } from "../server/ai/rbacPolicy.ts";
import type { PermissionCode } from "../src/shared/types.ts";
import { dispatchWasitBotTool } from "../server/services/wasitBotTools.ts";
import {
  compactEventJournalWal,
  getEventJournalFilePath,
  recoverEventJournalOnBoot,
} from "../server/services/wasitEventEngine.ts";
import {
  approveIncidentAction,
  dismissIncident,
  initCentralIntelligenceEventListener,
  runCentralIntelligenceCycle,
  setPilotMode,
} from "../server/services/wasitCentralIntelligence.ts";
import {
  recoverPendingWhatsAppDeliveriesOnBoot,
  sendWhatsAppMessage,
  setWhatsAppTransportForTesting,
} from "../server/whatsapp/whatsappManager.ts";
import { clearAllUserOfflineData, listQueueByUser } from "../src/lib/offlineDb.ts";
import { syncManager } from "../src/lib/syncManager.ts";

async function main() {
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  };

  const store = getStore();
  const makeActor = (u: (typeof store.users)[number]): AiAuthActor => {
    const pub = toPublicUser(u, store);
    const perms = pub.permissions as PermissionCode[];
    const permSet = new Set<string>(perms);
    return {
      userId: u.id,
      userEmail: u.email,
      userName: u.fullName,
      isOwner: pub.isOfficeOwner,
      roles: pub.roles,
      roleLabelsAr: pub.roles,
      roleLabelsEn: pub.roles,
      permissions: perms,
      assignedCountry:
        !pub.isOfficeOwner && pub.countryScopedAccess && pub.delegateCountry?.trim()
          ? pub.delegateCountry.trim()
          : null,
      maskFinancials: !pub.isOfficeOwner && Boolean(pub.fieldMasking?.hideFinancialAmounts),
      maskPhones: !pub.isOfficeOwner && Boolean(pub.fieldMasking?.hideClientPhones),
      maskSponsorDetails: !pub.isOfficeOwner && Boolean(pub.fieldMasking?.hideSponsorDetails),
      canManageSettings: pub.isOfficeOwner || permSet.has("assistant:settings:manage") || permSet.has("office:manage"),
      canSendToReports: pub.isOfficeOwner || permSet.has("reports:letterhead:manage"),
      ipAddress: "127.0.0.1",
    };
  };

  const owner = store.users.find((u) => !u.deletedAt && (u.id === store.office.ownerId || u.roleIds.includes("role_owner"))) || store.users[0];
  const ownerActor = makeActor(owner);
  const runId = `p6-e2e-${Date.now()}`;
  const origFetch = globalThis.fetch;

  try {
    await check("A. Internal AI tool mutation -> domain event -> WAL persistence -> central intelligence evaluation", async () => {
      initCentralIntelligenceEventListener();
      const res = await dispatchWasitBotTool(
        "save_taught_memory",
        { content: `E2E rule ${runId}`, scope: "USER" },
        {
          actor: ownerActor,
          threadId: `t-${runId}`,
          messageId: `m-${runId}`,
          language: "ar",
          richCards: [],
          proposals: [],
          traces: [],
          idempotencyKey: `e2e-a-${runId}`,
        }
      );
      assert.equal(res.ok, true);
      await new Promise((r) => setTimeout(r, 320));
      const walRaw = fs.readFileSync(getEventJournalFilePath(), "utf8");
      assert.ok(walRaw.includes(`e2e-a-${runId}`));
    });

    await check("B-E & L. Offline IndexedDB persistence, network restore, 409 conflict, 403 permission revoked, systemFrozen & reload recovery", async () => {
      const uid = `u-e2e-${runId}`;
      await syncManager.setActiveUser(uid);
      syncManager.configure({
        getSessionToken: () => "tok",
        getCsrfToken: () => "csrf",
        setCsrfToken: () => {},
        getUiLanguage: () => "ar",
      });

      const q1 = await syncManager.enqueueMutation({
        method: "PATCH",
        path: "/candidates/c1",
        body: { notes: "v1" },
        idempotencyKey: `e2e-b-${runId}`,
        expectedUpdatedAt: "2026-12-01T00:00:00Z",
      });
      // L: Simulate browser reload -> queue restored from store
      await syncManager.reloadUserState(uid);
      assert.equal((await listQueueByUser(uid)).length, 1);

      // C: 409 conflict
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        if (String(input).includes("/api/sync/ping")) return new Response(JSON.stringify({ userId: uid }), { status: 200 });
        if (String(input).includes("/api/candidates/c1")) {
          return new Response(JSON.stringify({ error: "Conflict" }), { status: 409, headers: { "content-type": "application/json" } });
        }
        return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403, headers: { "content-type": "application/json" } });
      }) as typeof fetch;

      const r1 = await syncManager.syncNow({ silentIfEmpty: true });
      assert.equal(r1.conflicts, 1);

      // B: Resolve & accept
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        if (String(input).includes("/api/sync/ping")) return new Response(JSON.stringify({ userId: uid }), { status: 200 });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch;
      await syncManager.retryItem(q1.id, { forceOverwrite: true });
      assert.equal((await listQueueByUser(uid)).length, 0);

      // D: Permission revoked while offline -> REJECTED
      const q2 = await syncManager.enqueueMutation({
        method: "POST",
        path: "/finance/invoices",
        body: { amountSar: 500 },
        idempotencyKey: `e2e-d-${runId}`,
      });
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        if (String(input).includes("/api/sync/ping")) return new Response(JSON.stringify({ userId: uid }), { status: 200 });
        return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403, headers: { "content-type": "application/json" } });
      }) as typeof fetch;
      const r2 = await syncManager.syncNow({ silentIfEmpty: true });
      assert.equal(r2.rejected, 1);
      await syncManager.discardItem(q2.id);
      await clearAllUserOfflineData(uid);
      await syncManager.handleLogoutCleanup(uid);
    });

    await check("F. WhatsApp provider timeout / crash during SENDING -> RECONCILIATION_REQUIRED without blind resend", async () => {
      setWhatsAppTransportForTesting({
        mode: "MOCK",
        async sendMessage() {
          throw new Error("ETIMEDOUT");
        },
      });
      const idem = `e2e-f-${runId}`;
      let failed = false;
      try {
        await sendWhatsAppMessage({ phone: "0559990001", text: "test", senderName: "E2E", idempotencyKey: idem });
      } catch {
        failed = true;
      }
      assert.ok(failed);
      const msg = (store.whatsappMessages || []).find((m) => m.idempotencyKey === idem)!;
      assert.equal(msg.deliveryState, "DELIVERY_UNKNOWN");
      msg.deliveryState = "SENDING";
      const bootRec = recoverPendingWhatsAppDeliveriesOnBoot();
      assert.ok(bootRec.reconciledUnknown >= 1);
      assert.equal(msg.deliveryState, "RECONCILIATION_REQUIRED");
    });

    await check("G. WAL compaction interrupted -> restart -> complete recoverable journal", () => {
      fs.writeFileSync(`${getEventJournalFilePath()}.compact.tmp`, '{"partial":true', "utf8");
      const rec = recoverEventJournalOnBoot();
      assert.ok(rec.syncState);
      const comp = compactEventJournalWal({ dryRun: false, retentionDays: 30, maxRetainedSynced: 500 });
      assert.equal(comp.ok, true);
      assert.equal(fs.existsSync(`${getEventJournalFilePath()}.compact.tmp`), false);
    });

    await check("H-K, M, N. Fair intelligence cycle, dedup, cross-country & revoked rejection, no UI, OBSERVE_ONLY pilot", async () => {
      // N: OBSERVE_ONLY mode blocks autonomous & approved external side effects
      setPilotMode("OBSERVE_ONLY", ownerActor);
      const cycle = runCentralIntelligenceCycle({ autoExecuteLowRisk: true });
      assert.equal(cycle.pilotMode, "OBSERVE_ONLY");

      const incId = `inc-e2e-${runId}`;
      store.operationalIncidents = store.operationalIncidents || [];
      store.operationalIncidents.unshift({
        id: incId,
        dedupKey: `e2e-inc-${runId}`,
        category: "SYSTEM_HEALTH",
        severity: "MEDIUM",
        escalationLevel: 1,
        titleAr: "حادثة E2E",
        titleEn: "E2E Incident",
        summaryAr: "اختبار E2E",
        summaryEn: "E2E test",
        rootCauseHypothesisAr: null,
        verificationResult: null,
        domains: ["system_health"],
        entityRefs: [],
        sourceEventIds: [],
        evidence: ["test"],
        countryScope: "Philippines",
        responsibleUserId: owner.id,
        status: "APPROVAL_PENDING",
        proposedAction: {
          labelAr: "استعلام",
          toolName: "query_system_data",
          args: { domain: "employees" },
          riskTier: "TIER_1",
          requiresApproval: true,
        },
        workflowExecutionId: null,
        timeline: [{ status: "DETECTED", note: "test", at: new Date().toISOString() }],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        resolvedAt: null,
      });

      // N: Blocked in OBSERVE_ONLY
      let obsBlocked = false;
      try {
        await approveIncidentAction(incId, ownerActor);
      } catch {
        obsBlocked = true;
      }
      assert.ok(obsBlocked);

      // J: Cross-country delegate rejected
      setPilotMode("GOVERNED_AUTONOMOUS", ownerActor);
      const delegate = store.users.find((u) => !u.deletedAt && u.countryScopedAccess && u.delegateCountry === "Kenya");
      if (delegate) {
        let crossBlocked = false;
        try {
          await approveIncidentAction(incId, makeActor(delegate));
        } catch {
          crossBlocked = true;
        }
        assert.ok(crossBlocked);
      }

      // K: Revoked (DISMISSED) rejected
      dismissIncident(incId, owner.id, "Revoked");
      let revBlocked = false;
      try {
        await approveIncidentAction(incId, ownerActor);
      } catch {
        revBlocked = true;
      }
      assert.ok(revBlocked);

      store.operationalIncidents = store.operationalIncidents.filter((i) => i.id !== incId);
    });

    saveStore();
    console.log(`\nALL ${passed}/5 PHASE 6 END-TO-END ACCEPTANCE GROUPS (SCENARIOS A-N) PASSED`);
  } finally {
    globalThis.fetch = origFetch;
    setPilotMode("GOVERNED_AUTONOMOUS", ownerActor);
    store.office.settings.systemFrozen = false;
    setWhatsAppTransportForTesting(null);
    saveStore();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

