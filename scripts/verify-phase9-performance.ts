import assert from "node:assert/strict";
import { runCentralIntelligenceCycle } from "../server/services/wasitCentralIntelligence.ts";
import { getWalLifecycleStats } from "../server/services/wasitEventEngine.ts";

async function main() {
  const t0 = Date.now();
  runCentralIntelligenceCycle({ autoExecuteLowRisk: false, dryRun: true });
  const cycleMs = Date.now() - t0;
  const wal = getWalLifecycleStats();
  assert.ok(cycleMs < 5000, `Intelligence cycle took too long: ${cycleMs}ms`);
  assert.ok(wal.exists);
  console.log(`PASS: PHASE 9 PERFORMANCE & RELIABILITY VERIFIED (cycle=${cycleMs}ms, walRecords=${wal.walRecordCount})`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

