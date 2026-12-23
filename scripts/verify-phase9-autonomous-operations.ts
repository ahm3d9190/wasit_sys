import assert from "node:assert/strict";
import { getStore, toPublicUser } from "../server/store.ts";
import { runCentralIntelligenceCycle } from "../server/services/wasitCentralIntelligence.ts";

async function main() {
  const store = getStore();
  const owner = store.users.find((u) => !u.deletedAt && (u.id === store.office.ownerId || u.roleIds.includes("role_owner"))) || store.users[0];
  void toPublicUser(owner, store);
  const res = runCentralIntelligenceCycle({ autoExecuteLowRisk: false, dryRun: true });
  assert.equal(res.dryRun, true);
  assert.equal(res.skipped, false);
  console.log("PASS: PHASE 9 AUTONOMOUS OPERATIONS (Dry-Run & Cycle Execution) VERIFIED");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

