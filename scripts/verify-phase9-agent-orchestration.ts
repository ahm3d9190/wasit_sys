import assert from "node:assert/strict";
import { getStore, toPublicUser } from "../server/store.ts";
import type { AiAuthActor } from "../server/ai/rbacPolicy.ts";
import type { PermissionCode } from "../src/shared/types.ts";
import { orchestrateLogicalAgentTask } from "../server/services/wasitCentralIntelligence.ts";

async function main() {
  const store = getStore();
  const owner = store.users.find((u) => !u.deletedAt && (u.id === store.office.ownerId || u.roleIds.includes("role_owner"))) || store.users[0];
  const pub = toPublicUser(owner, store);
  const ownerActor: AiAuthActor = {
    userId: owner.id,
    userEmail: owner.email,
    userName: owner.fullName,
    isOwner: true,
    roles: pub.roles,
    roleLabelsAr: pub.roles,
    roleLabelsEn: pub.roles,
    permissions: pub.permissions as PermissionCode[],
    assignedCountry: null,
    maskFinancials: false,
    maskPhones: false,
    maskSponsorDetails: false,
    canManageSettings: true,
    canSendToReports: true,
    ipAddress: "127.0.0.1",
  };

  const res = await orchestrateLogicalAgentTask({
    role: "EMPLOYEE_OPS_ANALYST",
    titleAr: "فحص طاقم الموظفين",
    actor: ownerActor,
    steps: [{ stepKey: "s1", labelAr: "استعلام الموظفين", toolName: "query_system_data", args: { domain: "employees" } }],
  });
  assert.equal(res.ok, true);
  assert.equal(res.completedSteps, 1);

  // Unprivileged actor must NOT inherit privileges from logical role
  const unpriv: AiAuthActor = { ...ownerActor, userId: "low", isOwner: false, roles: ["RECEPTION"], permissions: [] };
  const blocked = await orchestrateLogicalAgentTask({
    role: "FINANCE_MONITOR",
    titleAr: "محاولة تصعيد",
    actor: unpriv,
    steps: [{ stepKey: "s1", labelAr: "مالية", toolName: "list_overdue_invoices", args: {} }],
  });
  assert.equal(blocked.ok, false);
  console.log("PASS: PHASE 9 AGENT ORCHESTRATION (Logical Roles & Zero Privilege Escalation) VERIFIED");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

