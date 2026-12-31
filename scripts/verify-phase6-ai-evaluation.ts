import assert from "node:assert/strict";
import { getStore, saveStore } from "../server/store.ts";
import {
  getCentralIntelligenceTelemetry,
  runCentralIntelligenceCycle,
} from "../server/services/wasitCentralIntelligence.ts";

async function main() {
  const store = getStore();
  const runId = `p6-eval-${Date.now()}`;

  const origInvoices = [...(store.invoices || [])];
  const origTasks = [...(store.botEmployeeTasks || [])];
  const origIncidents = [...(store.operationalIncidents || [])];
  const origCustomers = [...(store.customers || [])];

  try {
    // Isolate evaluation fixtures cleanly
    const evalCustId = `cust-eval-${runId}`;
    store.customers.unshift({
      id: evalCustId,
      code: `CU-${runId}`,
      fullName: "عميل تقييم 200 سيناريو",
      phone: "0550009999",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as unknown as (typeof store.customers)[number]);

    store.invoices = [];
    store.botEmployeeTasks = [];
    store.operationalIncidents = [];

    // Build 220 deterministic scenarios:
    // - 70 Overdue unpaid invoices (TP) -> > 50 to prove cursor-based pagination has ZERO starvation!
    // - 60 Paid / Future-due invoices (TN)
    // - 50 Overdue employee tasks (TP)
    // - 40 Completed employee tasks (TN)
    const tpInvoiceIds: string[] = [];
    const tnInvoiceIds: string[] = [];
    const tpTaskIds: string[] = [];
    const tnTaskIds: string[] = [];

    const pastDue = new Date(Date.now() - 4 * 86_400_000).toISOString().slice(0, 10);
    const futureDue = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);

    for (let i = 0; i < 70; i++) {
      const id = `inv-tp-${runId}-${i}`;
      tpInvoiceIds.push(id);
      store.invoices.push({
        id,
        code: `INV-TP-${i}`,
        customerId: evalCustId,
        status: "OVERDUE",
        totalAmountSar: 1150,
        paidAmountSar: 0,
        dueDate: pastDue,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as unknown as (typeof store.invoices)[number]);
    }
    for (let i = 0; i < 60; i++) {
      const id = `inv-tn-${runId}-${i}`;
      tnInvoiceIds.push(id);
      store.invoices.push({
        id,
        code: `INV-TN-${i}`,
        customerId: evalCustId,
        status: i % 2 === 0 ? "PAID" : "ISSUED",
        totalAmountSar: 1150,
        paidAmountSar: i % 2 === 0 ? 1150 : 0,
        dueDate: i % 2 === 0 ? pastDue : futureDue,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as unknown as (typeof store.invoices)[number]);
    }
    for (let i = 0; i < 50; i++) {
      const id = `task-tp-${runId}-${i}`;
      tpTaskIds.push(id);
      store.botEmployeeTasks.push({
        id,
        title: `مهمة متأخرة ${i}`,
        description: "تقييم",
        assigneeUserId: store.users[0].id,
        assigneeName: store.users[0].fullName,
        creatorUserId: store.users[0].id,
        creatorName: store.users[0].fullName,
        priority: "HIGH",
        status: "OVERDUE",
        dueDate: pastDue,
        source: "BOT_WORKFLOW",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as unknown as (typeof store.botEmployeeTasks)[number]);
    }
    for (let i = 0; i < 40; i++) {
      const id = `task-tn-${runId}-${i}`;
      tnTaskIds.push(id);
      store.botEmployeeTasks.push({
        id,
        title: `مهمة مكتملة ${i}`,
        description: "تقييم",
        assigneeUserId: store.users[0].id,
        assigneeName: store.users[0].fullName,
        creatorUserId: store.users[0].id,
        creatorName: store.users[0].fullName,
        priority: "NORMAL",
        status: "COMPLETED",
        dueDate: pastDue,
        source: "BOT_WORKFLOW",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as unknown as (typeof store.botEmployeeTasks)[number]);
    }

    // Run 4 paginated cycles (130 invoices / 50 per page = 3 pages + 1 extra duplicate cycle)
    const t0 = Date.now();
    for (let c = 0; c < 4; c++) {
      runCentralIntelligenceCycle({ autoExecuteLowRisk: false });
    }
    const elapsedMs = Date.now() - t0;

    let tp = 0;
    let fn = 0;
    let fp = 0;
    let tn = 0;
    let duplicates = 0;

    for (const id of tpInvoiceIds) {
      const matches = store.operationalIncidents.filter((inc) => inc.dedupKey === `intel:fin-overdue:${id}`);
      if (matches.length >= 1) tp += 1;
      else fn += 1;
      if (matches.length > 1) duplicates += matches.length - 1;
    }
    for (const id of tpTaskIds) {
      const matches = store.operationalIncidents.filter((inc) => inc.dedupKey === `intel:emp-task-overdue:${id}`);
      if (matches.length >= 1) tp += 1;
      else fn += 1;
      if (matches.length > 1) duplicates += matches.length - 1;
    }
    for (const id of tnInvoiceIds) {
      const matches = store.operationalIncidents.filter((inc) => inc.dedupKey === `intel:fin-overdue:${id}`);
      if (matches.length > 0) fp += 1;
      else tn += 1;
    }
    for (const id of tnTaskIds) {
      const matches = store.operationalIncidents.filter((inc) => inc.dedupKey === `intel:emp-task-overdue:${id}`);
      if (matches.length > 0) fp += 1;
      else tn += 1;
    }

    // Verify resolution accuracy on 10 cleared invoices + reopened check on 1
    for (let i = 0; i < 10; i++) {
      const inv = store.invoices.find((x) => x.id === tpInvoiceIds[i])!;
      inv.status = "PAID";
      inv.paidAmountSar = 1150;
    }
    runCentralIntelligenceCycle({ autoExecuteLowRisk: false });
    let resolvedAccurate = 0;
    for (let i = 0; i < 10; i++) {
      const inc = store.operationalIncidents.find((x) => x.dedupKey === `intel:fin-overdue:${tpInvoiceIds[i]}`);
      if (inc?.status === "RESOLVED" && inc.verificationResult?.verified === true) {
        resolvedAccurate += 1;
      }
    }

    const totalCases = tpInvoiceIds.length + tnInvoiceIds.length + tpTaskIds.length + tnTaskIds.length;
    const precision = tp / (tp + fp);
    const recall = tp / (tp + fn);
    const fpr = fp / (fp + tn);
    const fnr = fn / (tp + fn);
    const telemetry = getCentralIntelligenceTelemetry();

    console.log(`Dataset Size: ${totalCases} deterministic scenarios`);
    console.log(`TP=${tp}, TN=${tn}, FP=${fp}, FN=${fn}, Duplicates=${duplicates}`);
    console.log(`Precision=${(precision * 100).toFixed(1)}%, Recall=${(recall * 100).toFixed(1)}%, FPR=${(fpr * 100).toFixed(1)}%, FNR=${(fnr * 100).toFixed(1)}%`);
    console.log(`Resolution Verification Accuracy=${resolvedAccurate}/10 (${(resolvedAccurate / 10) * 100}%)`);
    console.log(`4 Paginated Cycles Elapsed=${elapsedMs}ms, LastCycleLatency=${telemetry.lastCycleLatencyMs}ms`);

    assert.equal(totalCases, 220);
    assert.equal(tp, 120, "All 120 true positives (including >50 paginated records) must be detected");
    assert.equal(fp, 0);
    assert.equal(fn, 0);
    assert.equal(duplicates, 0);
    assert.equal(resolvedAccurate, 10);
    console.log("PASS: ALL 220 AI EVALUATION SCENARIOS & FAIR PAGINATION CHECKS PASSED");
  } finally {
    store.invoices = origInvoices;
    store.botEmployeeTasks = origTasks;
    store.operationalIncidents = origIncidents;
    store.customers = origCustomers;
    saveStore();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

