import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tempStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), "wasit-skills-eng-"));
process.env.STORAGE_DIR = tempStorageDir;

import type { AiAuthActor } from "../server/ai/rbacPolicy.ts";
const {
  approveSkillForProduction,
  discoverSkillsForActor,
  executeRegisteredSkill,
  getRegisteredSkill,
  recordSkillTestResult,
  registerOrUpdateSkill,
  rollbackSkillVersion,
  validateSkillDefinition,
} = await import("../server/services/wasitSkillRegistry.ts");
const {
  createIsolatedEngineeringProposal,
  listEngineeringProposals,
  reviewEngineeringProposal,
  runEngineeringDiagnostics,
} = await import("../server/services/wasitEngineeringAgent.ts");

const ownerActor: AiAuthActor = {
  userId: "usr-owner-1",
  userEmail: "owner@wasit.local",
  userName: "System Owner",
  isOwner: true,
  roles: ["Owner"],
  roleLabelsAr: ["مالك المكتب"],
  roleLabelsEn: ["Owner"],
  permissions: ["office:manage", "candidates:view", "requests:view"],
  assignedCountry: null,
  maskFinancials: false,
  maskPhones: false,
  maskSponsorDetails: false,
  canManageSettings: true,
  canSendToReports: true,
  ipAddress: "127.0.0.1",
};

const restrictedActor: AiAuthActor = {
  ...ownerActor,
  userId: "usr-emp-1",
  userEmail: "emp@wasit.local",
  userName: "Restricted Employee",
  isOwner: false,
  roles: ["Coordinator"],
  roleLabelsAr: ["منسق"],
  roleLabelsEn: ["Coordinator"],
  permissions: ["requests:view"],
  canManageSettings: false,
  canSendToReports: false,
};

async function runTests() {
  let passed = 0;

  // 1. Skill Registry: validation rejects unknown tools
  const badValidation = validateSkillDefinition({
    id: "bad-skill",
    name: "Bad Skill",
    description: "References a nonexistent tool",
    requiredTools: ["nonexistent_tool_xyz"],
    riskTier: "TIER_1",
  });
  assert.equal(badValidation.valid, false, "Unknown tool must fail validation");
  passed++;

  // 2. Skill Registry: register v1, block untested execution
  const v1 = registerOrUpdateSkill(
    {
      id: "cand-alt-finder",
      name: "Candidate Alternatives Finder",
      description: "Finds available matching candidates for a profession",
      requiredTools: ["find_candidate_alternatives"],
      requiredPermissions: ["candidates:view"],
      inputSchema: {
        profession: { type: "string", required: true },
      },
      outputSchema: {
        candidates: { type: "array" },
      },
      riskTier: "TIER_1",
      approvalRequired: false,
      enabled: true,
    },
    ownerActor
  );
  assert.equal(v1.version, 1);
  assert.equal(v1.testSuiteStatus, "UNTESTED");

  const blockedUntested = await executeRegisteredSkill({
    skillId: "cand-alt-finder",
    args: { profession: "سائق خاص" },
    actor: ownerActor,
  });
  assert.equal(blockedUntested.ok, false);
  assert.ok(blockedUntested.blockedReason?.startsWith("UNTESTED_OR_FAILING_SKILL"));
  passed++;

  // 3. Skill Registry: pass tests -> approve -> discover -> execute -> RBAC block
  recordSkillTestResult("cand-alt-finder", "PASSING", "Unit + RBAC assertions passed", ownerActor);
  approveSkillForProduction("cand-alt-finder", ownerActor);

  const ownerDiscovered = discoverSkillsForActor(ownerActor, "Alternatives");
  assert.equal(ownerDiscovered.length, 1);
  const restrictedDiscovered = discoverSkillsForActor(restrictedActor, "Alternatives");
  assert.equal(restrictedDiscovered.length, 0, "Restricted actor without candidates:view must not discover skill");

  const execRestricted = await executeRegisteredSkill({
    skillId: "cand-alt-finder",
    args: { profession: "سائق خاص" },
    actor: restrictedActor,
  });
  assert.equal(execRestricted.ok, false);
  assert.equal(execRestricted.blockedReason, "PERMISSION_DENIED");

  const execOwner = await executeRegisteredSkill({
    skillId: "cand-alt-finder",
    args: { profession: "سائق خاص" },
    actor: ownerActor,
  });
  assert.equal(execOwner.ok, true, "Passing + approved + permitted skill must execute");
  passed++;

  // 4. Skill Registry: versioning + rollback
  const v2 = registerOrUpdateSkill(
    {
      id: "cand-alt-finder",
      name: "Candidate Alternatives Finder v2",
      description: "Updated version awaiting tests",
      requiredTools: ["find_candidate_alternatives"],
      requiredPermissions: ["candidates:view"],
      inputSchema: { profession: { type: "string", required: true } },
      riskTier: "TIER_1",
    },
    ownerActor
  );
  assert.equal(v2.version, 2);
  assert.equal(v2.testSuiteStatus, "UNTESTED");

  const rolledBack = rollbackSkillVersion("cand-alt-finder", 1, ownerActor);
  assert.equal(rolledBack.version, 1);
  assert.equal(rolledBack.testSuiteStatus, "PASSING");
  assert.equal(getRegisteredSkill("cand-alt-finder")?.version, 1);
  passed++;

  // 5. Engineering Agent: read-only diagnostics detect catalog gap
  const diag = runEngineeringDiagnostics();
  assert.ok(diag.metrics.unimplementedCatalogTools > 0, "Should detect unimplemented catalog tools");
  assert.ok(diag.issues.some((i) => i.category === "UNIMPLEMENTED_TOOL_CATALOG"));
  passed++;

  // 6. Engineering Agent: blocks forbidden auth/financial/store targets
  assert.throws(
    () =>
      createIsolatedEngineeringProposal(
        {
          issueCategory: "UNIMPLEMENTED_TOOL_CATALOG",
          severity: "HIGH",
          title: "Unsafe auth patch",
          rationale: "Should be blocked",
          targetFiles: ["server/ai/rbacPolicy.ts"],
          proposedPatchPreview: "// forbidden",
          rollbackPlan: "N/A",
        },
        ownerActor
      ),
    /FORBIDDEN_TARGET_DOMAIN/
  );
  passed++;

  // 7. Engineering Agent: creates isolated non-auto-applied proposal & enforces Owner-only review
  const proposal = createIsolatedEngineeringProposal(
    {
      issueCategory: "UNIMPLEMENTED_TOOL_CATALOG",
      severity: "MEDIUM",
      title: "Wire list_recycle_bin metadata",
      rationale: "Catalog alignment",
      targetFiles: ["server/services/wasitBotTools.ts"],
      proposedPatchPreview: "--- a/wasitBotTools.ts\n+++ b/wasitBotTools.ts\n+// patch preview",
      rollbackPlan: "Revert commit",
    },
    ownerActor
  );
  assert.equal(proposal.autoApplied, false);
  assert.equal(proposal.status, "PENDING_OWNER_REVIEW");
  assert.equal(listEngineeringProposals("PENDING_OWNER_REVIEW").length, 1);

  assert.throws(
    () => reviewEngineeringProposal(proposal.id, "APPROVED_FOR_MANUAL_APPLY", "try", restrictedActor),
    /Owner-only/
  );
  const reviewed = reviewEngineeringProposal(
    proposal.id,
    "APPROVED_FOR_MANUAL_APPLY",
    "Verified diff manually",
    ownerActor
  );
  assert.equal(reviewed.status, "APPROVED_FOR_MANUAL_APPLY");
  assert.equal(reviewed.autoApplied, false);
  passed++;

  console.log(`VERIFIED_SKILLS_ENGINEERING: ${passed}/7 checks PASSED`);
}

try {
  await runTests();
} finally {
  fs.rmSync(tempStorageDir, { recursive: true, force: true });
}
