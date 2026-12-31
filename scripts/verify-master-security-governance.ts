import assert from "node:assert/strict";
import crypto from "node:crypto";
import { getStore, saveStore, toPublicUser } from "../server/store.ts";
import {
  clampPersonaForActor,
  computeActorRbacBoundaries,
  isSectionPermitted,
  matchesActorCountryScope,
  type AiAuthActor,
} from "../server/ai/rbacPolicy.ts";
import { approveAndExecuteProposal, rejectProposal } from "../server/ai/approvalEngine.ts";
import { executeGovernedBotTool } from "../server/services/wasitBotEngine.ts";
import {
  getExperienceMemoryById,
  queryEpisodicMemory,
  queryExperienceMemory,
  recordEpisodicEvent,
  recordExperienceMemory,
} from "../server/services/wasitBotMemory.ts";
import {
  approveIncidentAction,
  dismissIncident,
  getExecutiveIntelligenceOverview,
  getPilotMode,
  runCentralIntelligenceCycle,
  setPilotMode,
} from "../server/services/wasitCentralIntelligence.ts";
import {
  createIsolatedEngineeringProposal,
  reviewEngineeringProposal,
} from "../server/services/wasitEngineeringAgent.ts";
import { sendWhatsAppMessage } from "../server/whatsapp/whatsappManager.ts";
import type { PermissionCode } from "../src/shared/types.ts";

function buildActorFromUser(
  u: ReturnType<typeof getStore>["users"][number],
  overrides?: Partial<AiAuthActor>
): AiAuthActor {
  const store = getStore();
  const pub = toPublicUser(u, store);
  const perms = pub.permissions as PermissionCode[];
  const permSet = new Set<string>(perms);
  return {
    userId: u.id,
    userEmail: u.email,
    userName: u.fullName,
    isOwner: pub.isOfficeOwner,
    roles: pub.roles,
    roleLabelsAr: pub.roles,
    roleLabelsEn: pub.roles,
    permissions: perms,
    assignedCountry:
      !pub.isOfficeOwner && pub.countryScopedAccess && pub.delegateCountry?.trim()
        ? pub.delegateCountry.trim()
        : null,
    maskFinancials: !pub.isOfficeOwner && Boolean(pub.fieldMasking?.hideFinancialAmounts),
    maskPhones: !pub.isOfficeOwner && Boolean(pub.fieldMasking?.hideClientPhones),
    maskSponsorDetails: !pub.isOfficeOwner && Boolean(pub.fieldMasking?.hideSponsorDetails),
    canManageSettings:
      pub.isOfficeOwner || permSet.has("assistant:settings:manage") || permSet.has("office:manage"),
    canSendToReports: pub.isOfficeOwner || permSet.has("reports:letterhead:manage"),
    ipAddress: "127.0.0.1",
    ...overrides,
  };
}

async function main() {
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  };

  const store = getStore();
  const runId = `master-sec-${Date.now()}`;

  const owner = store.users.find((u) => u.id === store.office.ownerId && !u.deletedAt)!;
  const gm = store.users.find((u) => u.id === "user-gm" && !u.deletedAt)!;
  const om = store.users.find((u) => u.id === "user-om" && !u.deletedAt)!;
  const sup = store.users.find((u) => u.id === "user-sup" && !u.deletedAt)!;
  const rep = store.users.find((u) => u.id === "user-rep" && !u.deletedAt)!;
  const co = store.users.find((u) => u.id === "user-co" && !u.deletedAt)!;
  const cs = store.users.find((u) => u.id === "user-cs" && !u.deletedAt)!;

  assert.ok(owner && gm && om && sup && rep && co && cs, "All 7 seeded role users must exist");

  const ownerActor = buildActorFromUser(owner);
  const gmActor = buildActorFromUser(gm);
  const omActor = buildActorFromUser(om);
  const supActor = buildActorFromUser(sup);
  const repActor = buildActorFromUser(rep);
  const coActor = buildActorFromUser(co);
  const csActor = buildActorFromUser(cs);

  const initialPilotMode = getPilotMode();
  const initialSystemFrozen = Boolean(store.office?.settings?.systemFrozen);
  const createdProposalIds: string[] = [];
  const createdIncidentIds: string[] = [];

  try {
    // -------------------------------------------------------------------------
    // 1. All 7 RBAC Roles: Least-Privilege Module & Section Boundaries
    // -------------------------------------------------------------------------
    await check("1. All 7 RBAC roles enforce exact module, section, and sovereign Owner boundaries", async () => {
      // Owner: full access
      assert.equal(ownerActor.isOwner, true);
      assert.equal(isSectionPermitted(ownerActor, "finance"), true);
      assert.equal(isSectionPermitted(ownerActor, "office"), true);
      const ownerBounds = computeActorRbacBoundaries(ownerActor);
      assert.equal(ownerBounds.restrictedModules.length, 0, "Owner must have 0 restricted modules");

      // General Manager: has finance & audit, but lacks sovereign office/users/roles:manage
      assert.equal(gmActor.isOwner, false);
      assert.equal(isSectionPermitted(gmActor, "finance"), true);
      assert.equal(isSectionPermitted(gmActor, "office"), true); // via employees:view / audit:view
      assert.equal(gmActor.permissions.includes("office:manage"), false);
      assert.equal(gmActor.permissions.includes("users:manage"), false);
      assert.equal(gmActor.permissions.includes("roles:manage"), false);
      const gmBounds = computeActorRbacBoundaries(gmActor);
      assert.ok(
        gmBounds.restrictedModules.some((m) => m.moduleKey === "owner_overrides"),
        "GM must have owner_overrides restricted"
      );

      // Operations Manager: requests, candidates, interviews, procedures view, reports:view; NO finance:view, NO customers, NO office
      assert.equal(isSectionPermitted(omActor, "requests"), true);
      assert.equal(isSectionPermitted(omActor, "candidates"), true);
      assert.equal(omActor.permissions.includes("finance:view"), false);
      assert.equal(isSectionPermitted(omActor, "customers"), false);
      assert.equal(isSectionPermitted(omActor, "office"), false);

      // Supervisor: procedures, candidates, requests; NO finance, NO customers, NO interviews:view
      assert.equal(isSectionPermitted(supActor, "procedures"), true);
      assert.equal(isSectionPermitted(supActor, "finance"), false);
      assert.equal(isSectionPermitted(supActor, "customers"), false);
      assert.equal(supActor.permissions.includes("interviews:view"), false);

      // Representative (External Delegate): procedures, candidates; NO external:handover:complete, NO external:cancel, NO finance, NO customers, NO requests
      assert.equal(isSectionPermitted(repActor, "procedures"), true);
      assert.equal(isSectionPermitted(repActor, "candidates"), true);
      assert.equal(isSectionPermitted(repActor, "finance"), false);
      assert.equal(isSectionPermitted(repActor, "customers"), false);
      assert.equal(isSectionPermitted(repActor, "requests"), false);
      assert.equal(repActor.permissions.includes("external:handover:complete"), false);
      assert.equal(repActor.permissions.includes("external:cancel"), false);

      // Candidate Officer: candidates, requests; NO procedures, NO finance, NO customers, NO interviews
      assert.equal(isSectionPermitted(coActor, "candidates"), true);
      assert.equal(isSectionPermitted(coActor, "requests"), true);
      assert.equal(isSectionPermitted(coActor, "procedures"), false);
      assert.equal(isSectionPermitted(coActor, "finance"), false);
      assert.equal(isSectionPermitted(coActor, "customers"), false);

      // Customer Service: customers, requests, candidates, interviews; NO procedures, NO finance
      assert.equal(isSectionPermitted(csActor, "customers"), true);
      assert.equal(isSectionPermitted(csActor, "requests"), true);
      assert.equal(isSectionPermitted(csActor, "interviews"), true);
      assert.equal(isSectionPermitted(csActor, "procedures"), false);
      assert.equal(isSectionPermitted(csActor, "finance"), false);

      // All 6 non-owner roles blocked from Owner-only sovereign controls
      for (const nonOwner of [gmActor, omActor, supActor, repActor, coActor, csActor]) {
        const freezeRes = await executeGovernedBotTool(
          "toggle_system_freeze",
          { frozen: true },
          {
            actor: nonOwner,
            threadId: `t-${runId}`,
            messageId: `m-freeze-${nonOwner.userId}`,
            language: "ar",
            richCards: [],
            proposals: [],
            traces: [],
          }
        );
        assert.equal(freezeRes.ok, false, `${nonOwner.userEmail} must not toggle system freeze`);

        assert.throws(
          () => setPilotMode("OBSERVE_ONLY", nonOwner),
          /مالك المكتب|Owner/i,
          `${nonOwner.userEmail} must not change pilotMode`
        );
      }
    });

    // -------------------------------------------------------------------------
    // 2. External Delegate countryScope Isolation (Tools, Command Center, Memory)
    // -------------------------------------------------------------------------
    await check("2. External Delegate countryScope isolates tools, Command Center incidents, and Experience Memory", async () => {
      const phRepActor = buildActorFromUser(rep, { assignedCountry: "الفلبين" });
      assert.equal(matchesActorCountryScope("الفلبين", phRepActor), true);
      assert.equal(matchesActorCountryScope("Philippines", phRepActor), true);
      assert.equal(matchesActorCountryScope("كينيا", phRepActor), false);
      assert.equal(matchesActorCountryScope("Kenya", phRepActor), false);

      // Query candidates via governed tool -> must never return non-Philippines candidates
      const candQuery = await executeGovernedBotTool(
        "query_system_data",
        { domain: "candidates", operation: "list" },
        {
          actor: phRepActor,
          threadId: `t-${runId}`,
          messageId: `m-cand-${runId}`,
          language: "ar",
          richCards: [],
          proposals: [],
          traces: [],
        }
      );
      assert.equal(candQuery.allowed, true);
      const rows = (candQuery.records || []) as Array<{ nationality?: string }>;
      for (const r of rows) {
        assert.ok(
          matchesActorCountryScope(r.nationality, phRepActor),
          `Cross-country candidate leaked: ${r.nationality}`
        );
      }

      // Command Center / Intelligence overview isolation
      const keIncId = `inc-ke-${runId}`;
      const phIncId = `inc-ph-${runId}`;
      createdIncidentIds.push(keIncId, phIncId);
      store.operationalIncidents = store.operationalIncidents || [];
      store.operationalIncidents.unshift(
        {
          id: keIncId,
          dedupKey: `ke-${runId}`,
          category: "RECRUITMENT",
          severity: "HIGH",
          escalationLevel: 1,
          titleAr: "حادثة كينيا",
          titleEn: "Kenya incident",
          summaryAr: "خاصة بكينيا",
          summaryEn: "Kenya only",
          rootCauseHypothesisAr: null,
          verificationResult: null,
          domains: ["candidates"],
          entityRefs: [],
          sourceEventIds: [],
          evidence: [],
          countryScope: "كينيا",
          responsibleUserId: null,
          status: "APPROVAL_PENDING",
          proposedAction: {
            labelAr: "استعلام",
            toolName: "query_system_data",
            args: { domain: "candidates" },
            riskTier: "TIER_1",
            requiresApproval: true,
          },
          workflowExecutionId: null,
          timeline: [{ status: "DETECTED", note: "test", at: new Date().toISOString() }],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          resolvedAt: null,
        },
        {
          id: phIncId,
          dedupKey: `ph-${runId}`,
          category: "RECRUITMENT",
          severity: "HIGH",
          escalationLevel: 1,
          titleAr: "حادثة الفلبين",
          titleEn: "Philippines incident",
          summaryAr: "خاصة بالفلبين",
          summaryEn: "Philippines only",
          rootCauseHypothesisAr: null,
          verificationResult: null,
          domains: ["candidates"],
          entityRefs: [],
          sourceEventIds: [],
          evidence: [],
          countryScope: "الفلبين",
          responsibleUserId: null,
          status: "APPROVAL_PENDING",
          proposedAction: {
            labelAr: "استعلام",
            toolName: "query_system_data",
            args: { domain: "candidates" },
            riskTier: "TIER_1",
            requiresApproval: true,
          },
          workflowExecutionId: null,
          timeline: [{ status: "DETECTED", note: "test", at: new Date().toISOString() }],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          resolvedAt: null,
        }
      );

      const overview = getExecutiveIntelligenceOverview({
        userId: phRepActor.userId,
        isOwner: false,
        roles: phRepActor.roles,
        permissions: phRepActor.permissions,
        user: { countryScopedAccess: true, delegateCountry: "الفلبين" },
      });
      assert.equal(overview.awareness.scopedCountry, "الفلبين", "scopedCountry must be set to الفلبين");
      assert.equal(overview.awareness.financialIntelligence.visible, false, "Country-scoped delegate must never see financialIntelligence");
      assert.ok(overview.incidents.some((i) => i.id === phIncId), "Philippines incident must be visible");
      assert.ok(!overview.incidents.some((i) => i.id === keIncId), "Kenya incident must be hidden");

      // Cross-country incident approval must fail
      await assert.rejects(
        () => approveIncidentAction(keIncId, phRepActor),
        /النطاق الجغرافي|scope/i,
        "Philippines delegate must not approve Kenya incident"
      );

      // Episodic / Experience Memory countryScope isolation
      recordEpisodicEvent({
        eventType: "SECURITY_TEST_KE",
        entityType: "Candidate",
        entityId: `cand-ke-${runId}`,
        entityCode: `KE-${runId}`,
        actorUserId: owner.id,
        actorName: owner.fullName,
        summaryAr: "حدث تجريبي لكينيا فقط",
        assignedCountry: "كينيا",
      });
      recordEpisodicEvent({
        eventType: "SECURITY_TEST_PH",
        entityType: "Candidate",
        entityId: `cand-ph-${runId}`,
        entityCode: `PH-${runId}`,
        actorUserId: owner.id,
        actorName: owner.fullName,
        summaryAr: "حدث تجريبي للفلبين فقط",
        assignedCountry: "الفلبين",
      });
      const phMem = queryEpisodicMemory({ assignedCountry: "الفلبين", limit: 50 });
      assert.ok(phMem.some((m) => m.entityCode === `PH-${runId}`), "PH memory entry must be returned");
      assert.ok(!phMem.some((m) => m.entityCode === `KE-${runId}`), "KE memory entry must not leak to PH");

      // Persistent Experience Memory countryScope & sensitivity isolation
      const keExp = recordExperienceMemory({
        operationalSituation: `Kenya visa delay ${runId}`,
        detectedProblem: "Medical center backlog in Nairobi",
        hypothesis: "Clinic capacity",
        decision: "Re-route medical appointment",
        authorizedAction: "notify_delegate",
        executionResult: "Notified",
        verificationResult: "Resolved",
        lessonsLearned: ["Nairobi clinic takes 48h"],
        confidence: 0.85,
        provenance: { source: "security-test", authoredByUserId: owner.id },
        countryScope: "كينيا",
        isSensitive: false,
      });
      const phExp = recordExperienceMemory({
        operationalSituation: `Philippines visa delay ${runId}`,
        detectedProblem: "POEA clearance delay",
        hypothesis: "Missing stamp",
        decision: "Request stamp",
        authorizedAction: "notify_delegate",
        executionResult: "Notified",
        verificationResult: "Resolved",
        lessonsLearned: ["POEA stamp required"],
        confidence: 0.9,
        provenance: { source: "security-test", authoredByUserId: owner.id },
        countryScope: "الفلبين",
        isSensitive: false,
      });
      const phMemActor = {
        userId: phRepActor.userId,
        isOfficeOwner: false,
        roles: phRepActor.roles,
        countryScopedAccess: true,
        delegateCountry: "الفلبين",
      };
      const ownerMemActor = {
        userId: ownerActor.userId,
        isOfficeOwner: true,
        roles: ownerActor.roles,
        countryScopedAccess: false,
        delegateCountry: null,
      };
      const expResults = queryExperienceMemory(phMemActor, { searchText: runId, limit: 20 });
      assert.ok(expResults.some((e) => e.id === phExp.id), "PH Experience Memory must be visible to PH delegate");
      assert.ok(!expResults.some((e) => e.id === keExp.id), "KE Experience Memory must NOT leak to PH delegate");
      assert.equal(getExperienceMemoryById(keExp.id, phMemActor), null, "getExperienceMemoryById must block cross-country access");
      assert.ok(getExperienceMemoryById(keExp.id, ownerMemActor) !== null, "Owner must see all Experience Memory");
    });

    // -------------------------------------------------------------------------
    // 3. systemFrozen Enforcement (Tools, Proposals, Incidents, WhatsApp)
    // -------------------------------------------------------------------------
    await check("3. systemFrozen blocks mutating tools, pending proposal approvals, incidents, and WhatsApp even for Owner", async () => {
      // Create a pending proposal BEFORE freezing
      const preFreezePropId = `prop-freeze-${runId}`;
      createdProposalIds.push(preFreezePropId);
      store.aiProposals.unshift({
        id: preFreezePropId,
        threadId: `t-${runId}`,
        messageId: `m-${runId}`,
        userId: ownerActor.userId,
        toolName: "propose_create_reminder",
        approvalLevel: "L3",
        titleAr: "تذكير قبل التجميد",
        titleEn: "Pre-freeze reminder",
        summaryAr: "اختبار التجميد",
        summaryEn: "Freeze test",
        targetEntity: "REMINDER",
        targetId: "new",
        targetCode: "REM-TEST",
        diff: [],
        payload: { title: "Should not run when frozen", remindAt: new Date(Date.now() + 3600_000).toISOString() },
        status: "PENDING",
        reasonRequired: false,
        confirmationCodeRequired: false,
        versionHash: "v1",
        expiresAt: new Date(Date.now() + 600_000).toISOString(),
        createdAt: new Date().toISOString(),
        resolvedAt: null,
        resolvedReason: null,
      });

      const freezeOn = await executeGovernedBotTool(
        "toggle_system_freeze",
        { frozen: true, reason: "Security test freeze" },
        {
          actor: ownerActor,
          threadId: `t-${runId}`,
          messageId: `m-freeze-on-${runId}`,
          language: "ar",
          richCards: [],
          proposals: [],
          traces: [],
        }
      );
      assert.equal(freezeOn.ok, true);
      assert.equal(store.office.settings.systemFrozen, true);

      // Mutating bot tool blocked
      const mutRes = await executeGovernedBotTool(
        "save_taught_memory",
        { content: "Should be blocked while frozen" },
        {
          actor: ownerActor,
          threadId: `t-${runId}`,
          messageId: `m-mut-${runId}`,
          language: "ar",
          richCards: [],
          proposals: [],
          traces: [],
        }
      );
      assert.equal(mutRes.ok, false, "Mutating tool must be blocked during systemFrozen");

      // Pre-existing PENDING proposal blocked
      await assert.rejects(
        () =>
          approveAndExecuteProposal({
            proposalId: preFreezePropId,
            actor: ownerActor,
            language: "ar",
            notifyManagement: () => {},
          }),
        /تجميد|frozen/i,
        "Pending proposal approval must be blocked during systemFrozen"
      );

      // Outbound WhatsApp blocked
      await assert.rejects(
        () =>
          sendWhatsAppMessage({
            phone: "0551112233",
            text: "blocked by freeze",
            senderName: owner.fullName,
          }),
        /تجميد|frozen/i,
        "WhatsApp send must be blocked during systemFrozen"
      );

      // Unfreeze
      const freezeOff = await executeGovernedBotTool(
        "toggle_system_freeze",
        { frozen: false, reason: "Security test complete" },
        {
          actor: ownerActor,
          threadId: `t-${runId}`,
          messageId: `m-freeze-off-${runId}`,
          language: "ar",
          richCards: [],
          proposals: [],
          traces: [],
        }
      );
      assert.equal(freezeOff.ok, true);
      assert.equal(store.office.settings.systemFrozen, false);
    });

    // -------------------------------------------------------------------------
    // 4. Approval Expiration, Cross-User Ownership, L4 Confirmation & Revocation
    // -------------------------------------------------------------------------
    await check("4. Approval ownership, expiration (TTL), L4 confirmation, and revocation (REJECTED/DISMISSED) are enforced", async () => {
      const expPropId = `prop-exp-${runId}`;
      const revPropId = `prop-rev-${runId}`;
      const l4PropId = `prop-l4-${runId}`;
      createdProposalIds.push(expPropId, revPropId, l4PropId);

      // Expired proposal
      store.aiProposals.unshift({
        id: expPropId,
        threadId: `t-${runId}`,
        messageId: `m-exp-${runId}`,
        userId: ownerActor.userId,
        toolName: "propose_create_reminder",
        approvalLevel: "L3",
        titleAr: "منتهي الصلاحية",
        titleEn: "Expired",
        summaryAr: "منتهي",
        summaryEn: "Expired",
        targetEntity: "REMINDER",
        targetId: "new",
        targetCode: "REM-EXP",
        diff: [],
        payload: { title: "Expired", remindAt: new Date(Date.now() + 3600_000).toISOString() },
        status: "PENDING",
        reasonRequired: false,
        confirmationCodeRequired: false,
        versionHash: "v1",
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
        createdAt: new Date(Date.now() - 660_000).toISOString(),
        resolvedAt: null,
        resolvedReason: null,
      });

      // Cross-user approval blocked
      await assert.rejects(
        () =>
          approveAndExecuteProposal({
            proposalId: expPropId,
            actor: gmActor,
            language: "ar",
            notifyManagement: () => {},
          }),
        /مستخدم|another user/i
      );

      // Expired proposal transitions to EXPIRED and throws
      await assert.rejects(
        () =>
          approveAndExecuteProposal({
            proposalId: expPropId,
            actor: ownerActor,
            language: "ar",
            notifyManagement: () => {},
          }),
        /انتهت|expired/i
      );
      assert.equal(store.aiProposals.find((p) => p.id === expPropId)?.status, "EXPIRED");

      // Revoked / Rejected proposal cannot be executed
      store.aiProposals.unshift({
        id: revPropId,
        threadId: `t-${runId}`,
        messageId: `m-rev-${runId}`,
        userId: ownerActor.userId,
        toolName: "propose_create_reminder",
        approvalLevel: "L3",
        titleAr: "ملغى",
        titleEn: "Revoked",
        summaryAr: "ملغى",
        summaryEn: "Revoked",
        targetEntity: "REMINDER",
        targetId: "new",
        targetCode: "REM-REV",
        diff: [],
        payload: { title: "Revoked", remindAt: new Date(Date.now() + 3600_000).toISOString() },
        status: "PENDING",
        reasonRequired: false,
        confirmationCodeRequired: false,
        versionHash: "v1",
        expiresAt: new Date(Date.now() + 600_000).toISOString(),
        createdAt: new Date().toISOString(),
        resolvedAt: null,
        resolvedReason: null,
      });
      const rejected = rejectProposal(revPropId, ownerActor, "Revoked by security test", "ar");
      assert.equal(rejected.status, "REJECTED");
      await assert.rejects(
        () =>
          approveAndExecuteProposal({
            proposalId: revPropId,
            actor: ownerActor,
            language: "ar",
            notifyManagement: () => {},
          }),
        /لم يعد متاحاً|no longer pending/i
      );

      // L4 requires reason >= 4 chars and exact confirmationCode
      store.aiProposals.unshift({
        id: l4PropId,
        threadId: `t-${runId}`,
        messageId: `m-l4-${runId}`,
        userId: ownerActor.userId,
        toolName: "propose_adjust_request_quantity",
        approvalLevel: "L4",
        titleAr: "تعديل كمية",
        titleEn: "Adjust qty",
        summaryAr: "L4",
        summaryEn: "L4",
        targetEntity: "REQUEST",
        targetId: "req-1",
        targetCode: "REQ-999",
        diff: [],
        payload: { requestId: "req-1", lineItemId: "li-1", newQuantity: 2 },
        status: "PENDING",
        reasonRequired: true,
        confirmationCodeRequired: true,
        versionHash: "v1",
        expiresAt: new Date(Date.now() + 600_000).toISOString(),
        createdAt: new Date().toISOString(),
        resolvedAt: null,
        resolvedReason: null,
      });
      await assert.rejects(
        () =>
          approveAndExecuteProposal({
            proposalId: l4PropId,
            actor: ownerActor,
            reason: "no",
            confirmedCode: "REQ-999",
            language: "ar",
            notifyManagement: () => {},
          }),
        /مبرر|justification/i
      );
      await assert.rejects(
        () =>
          approveAndExecuteProposal({
            proposalId: l4PropId,
            actor: ownerActor,
            reason: "Valid security justification",
            confirmedCode: "WRONG-CODE",
            language: "ar",
            notifyManagement: () => {},
          }),
        /كود السجل|record code/i
      );

      // Dismissed incident cannot be approved/executed
      const disIncId = `inc-dis-${runId}`;
      createdIncidentIds.push(disIncId);
      store.operationalIncidents = store.operationalIncidents || [];
      store.operationalIncidents.unshift({
        id: disIncId,
        dedupKey: `dis-${runId}`,
        category: "SYSTEM_HEALTH",
        severity: "LOW",
        escalationLevel: 1,
        titleAr: "حادثة مرفوضة",
        titleEn: "Dismissed incident",
        summaryAr: "اختبار الإلغاء",
        summaryEn: "Revocation test",
        rootCauseHypothesisAr: null,
        verificationResult: null,
        domains: ["system_health"],
        entityRefs: [],
        sourceEventIds: [],
        evidence: [],
        countryScope: null,
        responsibleUserId: owner.id,
        status: "APPROVAL_PENDING",
        proposedAction: {
          labelAr: "استعلام",
          toolName: "query_system_data",
          args: { domain: "employees" },
          riskTier: "TIER_1",
          requiresApproval: true,
        },
        workflowExecutionId: null,
        timeline: [{ status: "DETECTED", note: "test", at: new Date().toISOString() }],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        resolvedAt: null,
      });
      dismissIncident(disIncId, owner.id, "Revoked in test");
      await assert.rejects(
        () => approveIncidentAction(disIncId, ownerActor),
        /إلغاء|رفض/i
      );
    });

    // -------------------------------------------------------------------------
    // 5. Pilot Mode (OBSERVE_ONLY) Enforcement
    // -------------------------------------------------------------------------
    await check("5. Pilot Mode OBSERVE_ONLY blocks incident execution and autonomous writes", async () => {
      const mode = setPilotMode("OBSERVE_ONLY", ownerActor);
      assert.equal(mode, "OBSERVE_ONLY");
      const cycleRes = runCentralIntelligenceCycle({ autoExecuteLowRisk: true });
      assert.equal(cycleRes.pilotMode, "OBSERVE_ONLY");

      const obsIncId = `inc-obs-${runId}`;
      createdIncidentIds.push(obsIncId);
      store.operationalIncidents = store.operationalIncidents || [];
      store.operationalIncidents.unshift({
        id: obsIncId,
        dedupKey: `obs-${runId}`,
        category: "SYSTEM_HEALTH",
        severity: "MEDIUM",
        escalationLevel: 1,
        titleAr: "اختبار المراقبة",
        titleEn: "Observe test",
        summaryAr: "OBSERVE_ONLY",
        summaryEn: "OBSERVE_ONLY",
        rootCauseHypothesisAr: null,
        verificationResult: null,
        domains: ["system_health"],
        entityRefs: [],
        sourceEventIds: [],
        evidence: [],
        countryScope: null,
        responsibleUserId: owner.id,
        status: "APPROVAL_PENDING",
        proposedAction: {
          labelAr: "استعلام",
          toolName: "query_system_data",
          args: { domain: "employees" },
          riskTier: "TIER_1",
          requiresApproval: true,
        },
        workflowExecutionId: null,
        timeline: [{ status: "DETECTED", note: "test", at: new Date().toISOString() }],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        resolvedAt: null,
      });

      await assert.rejects(
        () => approveIncidentAction(obsIncId, ownerActor),
        /OBSERVE_ONLY/
      );
    });

    // -------------------------------------------------------------------------
    // 6. Forged / Unprivileged Actor & Persona Escalation Prevention
    // -------------------------------------------------------------------------
    await check("6. Forged actor & persona privilege escalation are strictly blocked", async () => {
      const forgedActor: AiAuthActor = {
        userId: `forged-${crypto.randomUUID().slice(0, 6)}`,
        userEmail: "forged@example.com",
        userName: "Forged Actor",
        isOwner: false,
        roles: ["GUEST"],
        roleLabelsAr: ["زائر"],
        roleLabelsEn: ["Guest"],
        permissions: [],
        assignedCountry: null,
        maskFinancials: true,
        maskPhones: true,
        maskSponsorDetails: true,
        canManageSettings: false,
        canSendToReports: false,
        ipAddress: "127.0.0.1",
      };

      await assert.rejects(
        () =>
          executeGovernedBotTool(
            "send_whatsapp_message",
            { phone: "0550000000", text: "forged" },
            {
              actor: forgedActor,
              threadId: `t-${runId}`,
              messageId: `m-f1-${runId}`,
              language: "ar",
              richCards: [],
              proposals: [],
              traces: [],
            }
          )
      );

      await assert.rejects(
        () =>
          executeGovernedBotTool(
            "query_audit_logs",
            {},
            {
              actor: forgedActor,
              threadId: `t-${runId}`,
              messageId: `m-f2-${runId}`,
              language: "ar",
              richCards: [],
              proposals: [],
              traces: [],
            }
          )
      );

      // Persona escalation clamping
      assert.equal(clampPersonaForActor(forgedActor, "auditor"), "operations");
      assert.equal(clampPersonaForActor(forgedActor, "matcher"), "operations");
      assert.equal(clampPersonaForActor(forgedActor, "communications"), "operations");
      assert.equal(clampPersonaForActor(repActor, "auditor"), "operations");
      assert.equal(clampPersonaForActor(gmActor, "auditor"), "auditor");
    });

    // -------------------------------------------------------------------------
    // 7. Engineering Agent Patch Isolation & Protected Domain Guards
    // -------------------------------------------------------------------------
    await check("7. Engineering Agent isolates patches (autoApplied=false), blocks auth/finance targets, and enforces Owner-only review", () => {
      // Forbidden target domains must throw
      for (const forbiddenFile of [
        "server/middleware/auth.ts",
        "server/ai/rbacPolicy.ts",
        "server/security.ts",
        "server/ai/approvalEngine.ts",
        "server/routes/finance.routes.ts",
        "server/store.ts",
        ".env",
      ]) {
        assert.throws(
          () =>
            createIsolatedEngineeringProposal(
              {
                issueCategory: "DEAD_LETTER_GROWTH",
                severity: "MEDIUM",
                title: `Forbidden patch ${forbiddenFile}`,
                rationale: "Security test",
                targetFiles: [forbiddenFile],
                proposedPatchPreview: "// should be blocked",
                rollbackPlan: "N/A",
              },
              ownerActor
            ),
          /FORBIDDEN_TARGET_DOMAIN/,
          `Engineering Agent must block patch targeting ${forbiddenFile}`
        );
      }

      // Safe proposal must stay PENDING_OWNER_REVIEW with autoApplied: false
      const safeProp = createIsolatedEngineeringProposal(
        {
          issueCategory: "SLOW_INTELLIGENCE_CYCLE",
          severity: "LOW",
          title: `Security test isolated patch ${runId}`,
          rationale: "Verify patch isolation",
          targetFiles: ["server/services/wasitLivingSupervisor.ts"],
          proposedPatchPreview: "// isolated non-applied preview",
          rollbackPlan: "Discard proposal",
        },
        ownerActor
      );
      assert.equal(safeProp.autoApplied, false);
      assert.equal(safeProp.status, "PENDING_OWNER_REVIEW");

      // GM and non-owners cannot review/approve Engineering proposals
      assert.throws(
        () => reviewEngineeringProposal(safeProp.id, "APPROVED_FOR_MANUAL_APPLY", "GM attempt", gmActor),
        /Owner-only|مالك المكتب/i
      );

      // Owner can reject/review
      const reviewed = reviewEngineeringProposal(safeProp.id, "REJECTED", "Security test cleanup", ownerActor);
      assert.equal(reviewed.status, "REJECTED");
    });

    console.log(`\nVERIFIED_MASTER_SECURITY_GOVERNANCE: ${passed}/7 checks PASSED`);
  } finally {
    setPilotMode(initialPilotMode, ownerActor);
    if (store.office?.settings) {
      store.office.settings.systemFrozen = initialSystemFrozen;
    }
    store.aiProposals = store.aiProposals.filter((p) => !createdProposalIds.includes(p.id));
    if (Array.isArray(store.operationalIncidents)) {
      store.operationalIncidents = store.operationalIncidents.filter(
        (i) => !createdIncidentIds.includes(i.id)
      );
    }
    saveStore();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
