import assert from "node:assert/strict";
import { getStore, toPublicUser } from "../server/store.ts";
import { getExecutiveIntelligenceOverview, getPilotMode, setPilotMode } from "../server/services/wasitCentralIntelligence.ts";
import { getSupervisorHealthSnapshot } from "../server/services/wasitLivingSupervisor.ts";

async function main() {
  const store = getStore();
  const owner = store.users.find((u) => !u.deletedAt && (u.id === store.office.ownerId || u.roleIds.includes("role_owner"))) || store.users[0];
  const pub = toPublicUser(owner, store);
  const health = getSupervisorHealthSnapshot();
  assert.ok(health.observability);
  const overview = getExecutiveIntelligenceOverview({
    userId: owner.id,
    isOwner: true,
    roles: pub.roles,
    permissions: pub.permissions,
  });
  assert.ok(overview.awareness);
  const prev = getPilotMode();
  setPilotMode("OBSERVE_ONLY", {
    userId: owner.id,
    userEmail: owner.email,
    userName: owner.fullName,
    isOwner: true,
    roles: pub.roles,
    roleLabelsAr: pub.roles,
    roleLabelsEn: pub.roles,
    permissions: pub.permissions,
    assignedCountry: null,
    maskFinancials: false,
    maskPhones: false,
    maskSponsorDetails: false,
    canManageSettings: true,
    canSendToReports: true,
    ipAddress: "127.0.0.1",
  });
  assert.equal(getPilotMode(), "OBSERVE_ONLY");
  setPilotMode(prev, {
    userId: owner.id,
    userEmail: owner.email,
    userName: owner.fullName,
    isOwner: true,
    roles: pub.roles,
    roleLabelsAr: pub.roles,
    roleLabelsEn: pub.roles,
    permissions: pub.permissions,
    assignedCountry: null,
    maskFinancials: false,
    maskPhones: false,
    maskSponsorDetails: false,
    canManageSettings: true,
    canSendToReports: true,
    ipAddress: "127.0.0.1",
  });
  console.log("PASS: PHASE 9 OWNER COMMAND CENTER VERIFIED");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

