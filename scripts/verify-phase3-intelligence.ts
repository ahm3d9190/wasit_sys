import assert from "node:assert/strict";
import { getStore, saveStore } from "../server/store.ts";
import {
  approveIncidentAction,
  buildUniversalAwarenessSnapshot,
  dismissIncident,
  getExecutiveIntelligenceOverview,
  runCentralIntelligenceCycle,
} from "../server/services/wasitCentralIntelligence.ts";
import {
  emitDomainEvent,
  getConnectivityMode,
  setConnectivityMode,
} from "../server/services/wasitEventEngine.ts";
import { setWhatsAppTransportForTesting } from "../server/whatsapp/whatsappManager.ts";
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
  const runId = `p3-${Date.now()}`;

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

  let mockWaSends = 0;
  setWhatsAppTransportForTesting({
    mode: "MOCK",
    sendMessage: async () => {
      mockWaSends++;
      return { key: { id: `mock-p3-${runId}-${mockWaSends}` } };
    },
  });

  // Seed connected cross-module test records (cleanup in finally)
  const testReqId = `req-${runId}`;
  const testCandId = `cand-${runId}`;
  const testProcId = `proc-${runId}`;
  const testInvId = `inv-${runId}`;
  const testCustId = store.customers[0]?.id || "cust-1";

  store.candidates.push({
    id: testCandId,
    code: `CND-${runId}`,
    fullName: "مرشحة اختبار الترابط",
    nationality: "إندونيسيا",
    profession: "عاملة منزلية",
    dateOfBirth: "1996-01-01",
    age: 30,
    religion: "مسلمة",
    passportMasked: "",
    encryptedPassport: "",
    experienceYears: 3,
    gccExperience: false,
    skills: [],
    expectedSalarySar: 1200,
    heightCm: null,
    weightKg: null,
    cvSource: "TEST",
    hasVideo: false,
    internalInterviewScore: null,
    internalInterviewNotes: null,
    medicalStatus: "PENDING",
    status: "RESERVED",
    hasOperationalBlock: false,
    operationalBlockReason: null,
    createdAt: new Date(Date.now() - 6 * 86_400_000).toISOString(),
  } as never);

  store.requests.unshift({
    id: testReqId,
    code: `REQ-${runId}`,
    customerId: testCustId,
    status: "OPEN",
    location: "الرياض",
    notes: "Test connected risk",
    lineItems: [
      {
        id: `li-${runId}`,
        profession: "عاملة منزلية",
        nationality: "إندونيسيا",
        quantities: { orq: 1, cq: 0, erq: 1, aaq: 0, dhq: 0, ipq: 0, ruq: 0 },
      },
    ],
    createdAt: new Date(Date.now() - 6 * 86_400_000).toISOString(),
    updatedAt: new Date(Date.now() - 6 * 86_400_000).toISOString(),
  } as never);

  store.procedures.unshift({
    id: testProcId,
    code: `PRC-${runId}`,
    requestId: testReqId,
    candidateId: testCandId,
    customerId: testCustId,
    stage: "MEDICAL_PENDING",
    timeline: [],
    createdAt: new Date(Date.now() - 6 * 86_400_000).toISOString(),
    updatedAt: new Date(Date.now() - 6 * 86_400_000).toISOString(),
  } as never);

  store.invoices.unshift({
    id: testInvId,
    code: `INV-${runId}`,
    customerId: testCustId,
    status: "ISSUED",
    totalAmountSar: 5000,
    paidAmountSar: 0,
    dueDate: new Date(Date.now() - 4 * 86_400_000).toISOString(),
    createdAt: new Date(Date.now() - 10 * 86_400_000).toISOString(),
  } as never);

  try {
    await check("1. Offline local analysis & cross-module connected risk detection (Cloud AI unavailable)", () => {
      setConnectivityMode(false);
      const cycle = runCentralIntelligenceCycle({ autoExecuteLowRisk: true });
      assert.equal(cycle.skipped, false);
      assert.ok(cycle.createdCount >= 2, "Expected connected request + finance incidents");

      const reqInc = (store.operationalIncidents || []).find(
        (i) => i.dedupKey === `intel:req-risk:${testReqId}`
      );
      assert.ok(reqInc, "Expected connected recruitment/docs/employee incident");
      assert.ok(reqInc.domains.includes("requests") && reqInc.domains.includes("candidates") && reqInc.domains.includes("documents"));
      assert.equal(reqInc.status, "IN_PROGRESS", "Low-risk TIER_1 task auto-created");

      const awareness = buildUniversalAwarenessSnapshot({
        userId: owner.id,
        isOwner: true,
        roles: ["Owner"],
        permissions: [],
        user: { countryScopedAccess: false, delegateCountry: null },
      });
      assert.equal(awareness.analysisMode, "OFFLINE_DETERMINISTIC");
      assert.ok(awareness.organizationalPulse.activeIncidentsCount >= 2);
    });

    await check("2. Duplicate incident prevention on repeated cycles", () => {
      const before = (store.operationalIncidents || []).length;
      const cycle2 = runCentralIntelligenceCycle({ autoExecuteLowRisk: false });
      assert.equal(cycle2.createdCount, 0);
      assert.equal((store.operationalIncidents || []).length, before);
    });

    await check("3. Sensitive TIER_3 WhatsApp incident requires approval, then executes via mock transport", async () => {
      const finInc = (store.operationalIncidents || []).find(
        (i) => i.dedupKey === `intel:fin-overdue:${testInvId}`
      );
      assert.ok(finInc, "Expected overdue finance incident");
      assert.equal(finInc.status, "APPROVAL_PENDING");
      const beforeSends = mockWaSends;

      const approved = await approveIncidentAction(finInc.id, ownerActor);
      assert.ok(approved);
      assert.equal(approved.status, "RESOLVED");
      assert.equal(mockWaSends, beforeSends + 1, "Expected 1 mock WhatsApp send after approval");
    });

    await check("4. Incident auto-resolution & REOPENED lifecycle when risk recurs", () => {
      const reqObj = store.requests.find((r) => r.id === testReqId)!;
      reqObj.status = "COMPLETED";
      const res1 = runCentralIntelligenceCycle({ autoExecuteLowRisk: false });
      assert.ok(res1.resolvedCount >= 1);
      const resolvedInc = (store.operationalIncidents || []).find(
        (i) => i.dedupKey === `intel:req-risk:${testReqId}`
      )!;
      assert.equal(resolvedInc.status, "RESOLVED");

      // Reopen when condition recurs
      reqObj.status = "OPEN";
      const res2 = runCentralIntelligenceCycle({ autoExecuteLowRisk: false });
      assert.ok(res2.reopenedCount >= 1);
      assert.equal(resolvedInc.status, "REOPENED");

      // Dismiss test
      const dismissed = dismissIncident(resolvedInc.id, owner.id, "Reviewed in test");
      assert.equal(dismissed?.status, "DISMISSED");
    });

    await check("5. RBAC & countryScope isolation on Executive Intelligence Overview", () => {
      const csOverview = getExecutiveIntelligenceOverview({
        userId: "cs-test",
        isOwner: false,
        roles: ["Customer Service"],
        permissions: ["customers:view"],
        user: { countryScopedAccess: false, delegateCountry: null },
      });
      assert.equal(csOverview.awareness.financialIntelligence.visible, false);
      assert.equal(csOverview.awareness.employeeOperations.visible, false);

      const phOverview = getExecutiveIntelligenceOverview({
        userId: "del-ph",
        isOwner: false,
        roles: ["Delegate"],
        permissions: ["requests:view", "candidates:view"],
        user: { countryScopedAccess: true, delegateCountry: "الفلبين" },
      });
      assert.ok(
        phOverview.incidents.every((i) => i.countryScope !== "إندونيسيا"),
        "Philippines delegate must not see Indonesia incidents"
      );
    });

    await check("6. systemFrozen blocks incident action approval", async () => {
      store.office.settings.systemFrozen = true;
      const finInc = (store.operationalIncidents || []).find(
        (i) => i.dedupKey === `intel:fin-overdue:${testInvId}`
      )!;
      await assert.rejects(() => approveIncidentAction(finInc.id, ownerActor), /تجميد/);
      store.office.settings.systemFrozen = false;
    });

    await check("7. Large backlog (250 events) & concurrent cycle performance", () => {
      const t0 = Date.now();
      for (let i = 0; i < 250; i++) {
        emitDomainEvent({
          eventType: "PERF_PROBE_EVENT",
          domain: "requests",
          entityType: "Request",
          entityId: `perf-${runId}-${i}`,
          dedupKey: `perf-${runId}-${i}`,
        });
      }
      const cycle = runCentralIntelligenceCycle({ autoExecuteLowRisk: false, maxBatchSize: 100 });
      const elapsedMs = Date.now() - t0;
      assert.equal(cycle.skipped, false);
      assert.ok(elapsedMs < 5000, `Expected <5000ms for 250-event backlog + cycle, took ${elapsedMs}ms`);
      console.log(`   -> Benchmark: 250 WAL events + intelligence cycle completed in ${elapsedMs}ms`);
    });
  } finally {
    setWhatsAppTransportForTesting(null);
    store.office.settings.systemFrozen = prevFrozen;
    setConnectivityMode(prevOnline);
    store.candidates = store.candidates.filter((c) => c.id !== testCandId);
    store.requests = store.requests.filter((r) => r.id !== testReqId);
    store.procedures = store.procedures.filter((p) => p.id !== testProcId);
    store.invoices = store.invoices.filter((i) => i.id !== testInvId);
    store.operationalIncidents = (store.operationalIncidents || []).filter(
      (i) => !i.dedupKey.includes(runId)
    );
    saveStore();
  }

  console.log(`\nALL ${passed}/7 PHASE 3 CENTRAL INTELLIGENCE TESTS PASSED`);
}

main().catch((err) => {
  console.error("PHASE 3 VERIFICATION FAILED:", err);
  process.exit(1);
});

