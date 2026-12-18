import assert from "node:assert/strict";
import { getStore, saveStore } from "../server/store.ts";
import { runCentralIntelligenceCycle } from "../server/services/wasitCentralIntelligence.ts";

async function main() {
  const store = getStore();
  const runId = `p7-adv-${Date.now()}`;
  const origInvoices = [...(store.invoices || [])];
  const origTasks = [...(store.botEmployeeTasks || [])];
  const origIncidents = [...(store.operationalIncidents || [])];
  const origCustomers = [...(store.customers || [])];

  try {
    const custId = `cust-p7-${runId}`;
    store.customers.unshift({
      id: custId,
      code: `CU-${runId}`,
      fullName: "عميل اختبار متناقض",
      phone: "0550007777",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as unknown as (typeof store.customers)[number]);

    store.invoices = [];
    store.botEmployeeTasks = [];
    store.operationalIncidents = [];

    const pastDue = new Date(Date.now() - 4 * 86_400_000).toISOString().slice(0, 10);
    const futureDue = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);

    // 110 TP overdue invoices + 110 TN paid/future invoices + 40 adversarial malformed/contradictory records = 260 scenarios
    for (let i = 0; i < 110; i++) {
      store.invoices.push({
        id: `p7-tp-inv-${i}`,
        code: `P7-TP-${i}`,
        customerId: custId,
        status: "OVERDUE",
        totalAmountSar: 1000,
        paidAmountSar: 0,
        dueDate: pastDue,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as unknown as (typeof store.invoices)[number]);
    }
    for (let i = 0; i < 110; i++) {
      store.invoices.push({
        id: `p7-tn-inv-${i}`,
        code: `P7-TN-${i}`,
        customerId: custId,
        status: i % 2 === 0 ? "PAID" : "ISSUED",
        totalAmountSar: 1000,
        paidAmountSar: i % 2 === 0 ? 1000 : 0,
        dueDate: i % 2 === 0 ? pastDue : futureDue,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as unknown as (typeof store.invoices)[number]);
    }
    // 40 adversarial malformed / contradictory records (must NOT crash or false-positive)
    for (let i = 0; i < 40; i++) {
      store.invoices.push({
        id: `p7-mal-${i}`,
        code: `P7-MAL-${i}`,
        customerId: "missing-cust",
        status: i % 2 === 0 ? "OVERDUE" : "VOIDED",
        totalAmountSar: i % 2 === 0 ? 0 : 1000,
        paidAmountSar: 0,
        dueDate: i % 3 === 0 ? "INVALID-DATE" : undefined,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as unknown as (typeof store.invoices)[number]);
    }

    // 260 invoices / 50 per page = 6 paginated cycles
    for (let c = 0; c < 6; c++) {
      runCentralIntelligenceCycle({ autoExecuteLowRisk: false });
    }

    let tp = 0;
    let fp = 0;
    for (let i = 0; i < 110; i++) {
      if (store.operationalIncidents.some((inc) => inc.dedupKey === `intel:fin-overdue:p7-tp-inv-${i}`)) tp++;
    }
    for (let i = 0; i < 110; i++) {
      if (store.operationalIncidents.some((inc) => inc.dedupKey === `intel:fin-overdue:p7-tn-inv-${i}`)) fp++;
    }
    for (let i = 0; i < 40; i++) {
      if (store.operationalIncidents.some((inc) => inc.dedupKey === `intel:fin-overdue:p7-mal-${i}`)) fp++;
    }

    assert.equal(tp, 110, "All 110 TP overdue invoices across 260 records must be detected without starvation");
    assert.equal(fp, 0, "Zero false positives on 110 TN + 40 malformed/contradictory records");
    console.log("PASS: 260/260 ADVERSARIAL & LARGE-DATASET AI SCENARIOS PASSED (TP=110, TN+Adversarial=150, FP=0)");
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

