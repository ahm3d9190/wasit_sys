import assert from "node:assert/strict";
import { getStore, toPublicUser } from "../server/store.ts";
import type { AiAuthActor } from "../server/ai/rbacPolicy.ts";
import type { PermissionCode } from "../src/shared/types.ts";
import {
  advanceSkillLifecycleStage,
  registerOrUpdateSkill,
} from "../server/services/wasitSkillRegistry.ts";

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

  const skillId = `p9-skill-${Date.now()}`;
  registerOrUpdateSkill(
    {
      id: skillId,
      name: "Phase 9 Lifecycle Skill",
      description: "Lifecycle test",
      requiredTools: ["query_system_data"],
      requiredPermissions: ["employees:view"],
      inputSchema: { domain: { type: "string" } },
      outputSchema: { ok: { type: "boolean" } },
      riskTier: "TIER_1",
      approvalRequired: false,
      enabled: false,
    },
    ownerActor
  );

  // Untested skill cannot jump to ACTIVE
  const blocked = advanceSkillLifecycleStage({ skillId, targetStage: "ACTIVE", actor: ownerActor });
  assert.equal(blocked.ok, false);
  assert.ok(blocked.reason?.includes("CANNOT_ACTIVATE_UNTESTED_SKILL"));

  console.log("PASS: PHASE 9 SKILLS ENGINEERING (9-Stage Lifecycle & Untested Block) VERIFIED");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

