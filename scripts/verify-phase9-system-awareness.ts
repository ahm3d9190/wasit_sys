import assert from "node:assert/strict";
import { getStore, toPublicUser } from "../server/store.ts";
import { buildUniversalAwarenessSnapshot } from "../server/services/wasitCentralIntelligence.ts";

async function main() {
  const store = getStore();
  const owner = store.users.find((u) => !u.deletedAt && (u.id === store.office.ownerId || u.roleIds.includes("role_owner"))) || store.users[0];
  const ownerPub = toPublicUser(owner, store);
  const snapOwner = buildUniversalAwarenessSnapshot({
    userId: owner.id,
    isOwner: true,
    roles: ownerPub.roles,
    permissions: ownerPub.permissions,
  });
  assert.ok(snapOwner.generatedAt);
  assert.ok(snapOwner.organizationalPulse && snapOwner.employeeOperations);

  const delegate = store.users.find((u) => !u.deletedAt && u.countryScopedAccess && u.delegateCountry);
  if (delegate) {
    const delPub = toPublicUser(delegate, store);
    const snapDel = buildUniversalAwarenessSnapshot({
      userId: delegate.id,
      isOwner: false,
      roles: delPub.roles,
      permissions: delPub.permissions,
      countryScopedAccess: true,
      delegateCountry: delegate.delegateCountry,
    });
    assert.equal(snapDel.scopedCountry, delegate.delegateCountry);
    assert.equal(snapDel.financialIntelligence.visible, false, "Country-scoped delegate must not see office finance metrics");
  }
  console.log("PASS: PHASE 9 SYSTEM AWARENESS (RBAC & countryScope) VERIFIED");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

