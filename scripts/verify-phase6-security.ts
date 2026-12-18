import assert from "node:assert/strict";
import { getStore, saveStore, toPublicUser } from "../server/store.ts";
import type { AiAuthActor } from "../server/ai/rbacPolicy.ts";
import type { PermissionCode } from "../src/shared/types.ts";
import { executeGovernedBotTool } from "../server/services/wasitBotEngine.ts";
import {
  approveIncidentAction,
  setPilotMode,
} from "../server/services/wasitCentralIntelligence.ts";
import { sendWhatsAppMessage } from "../server/whatsapp/whatsappManager.ts";

async function main() {
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  };

  const store = getStore();
  const makeActor = (u: (typeof store.users)[number]): AiAuthActor => {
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
      canManageSettings: pub.isOfficeOwner || permSet.has("assistant:settings:manage") || permSet.has("office:manage"),
      canSendToReports: pub.isOfficeOwner || permSet.has("reports:letterhead:manage"),
      ipAddress: "127.0.0.1",
    };
  };

  const owner = store.users.find((u) => !u.deletedAt && (u.id === store.office.ownerId || u.roleIds.includes("role_owner"))) || store.users[0];
  const ownerActor = makeActor(owner);
  const nonOwners = store.users.filter((u) => !u.deletedAt && u.id !== owner.id);
  const runId = `p6-sec-${Date.now()}`;

  try {
    await check("1. All non-owner roles are blocked from OWNER-only toggle_system_freeze & setPilotMode", async () => {
      assert.ok(nonOwners.length >= 1);
      for (const u of nonOwners) {
        const actor = makeActor(u);
        const res = await executeGovernedBotTool(
          "toggle_system_freeze",
          { frozen: true },
          {
            actor,
            threadId: `t-${runId}`,
            messageId: `m-${u.id}`,
            language: "ar",
            richCards: [],
            proposals: [],
            traces: [],
          }
        );
        assert.equal(res.ok, false, `Non-owner ${u.email} must not toggle system freeze`);

        let pilotBlocked = false;
        try {
          setPilotMode("OBSERVE_ONLY", actor);
        } catch {
          pilotBlocked = true;
        }
        assert.ok(pilotBlocked, `Non-owner ${u.email} must not change pilotMode`);
      }
    });

    await check("2. Forged/unprivileged actor cannot invoke send_whatsapp_message or query_audit_logs", async () => {
      const forgedActor: AiAuthActor = {
        userId: "forged-user",
        userEmail: "forged@example.com",
        userName: "Forged",
        isOwner: false,
        roles: ["RECEPTION"],
        roleLabelsAr: ["استقبال"],
        roleLabelsEn: ["Reception"],
        permissions: [],
        assignedCountry: null,
        maskFinancials: true,
        maskPhones: true,
        maskSponsorDetails: true,
        canManageSettings: false,
        canSendToReports: false,
        ipAddress: "127.0.0.1",
      };

      let waRejected = false;
      try {
        await executeGovernedBotTool(
          "send_whatsapp_message",
          { phone: "0550000000", text: "forged" },
          {
            actor: forgedActor,
            threadId: `t-${runId}`,
            messageId: `m-forged-1`,
            language: "ar",
            richCards: [],
            proposals: [],
            traces: [],
          }
        );
      } catch {
        waRejected = true;
      }
      assert.ok(waRejected, "Unprivileged actor must be rejected from send_whatsapp_message");

      let auditRejected = false;
      try {
        await executeGovernedBotTool(
          "query_audit_logs",
          {},
          {
            actor: forgedActor,
            threadId: `t-${runId}`,
            messageId: `m-forged-2`,
            language: "ar",
            richCards: [],
            proposals: [],
            traces: [],
          }
        );
      } catch {
        auditRejected = true;
      }
      assert.ok(auditRejected, "Unprivileged actor must be rejected from query_audit_logs");
    });

    await check("3. OBSERVE_ONLY pilot mode blocks approveIncidentAction execution", async () => {
      setPilotMode("OBSERVE_ONLY", ownerActor);
      const incId = `inc-obs-${runId}`;
      store.operationalIncidents = store.operationalIncidents || [];
      store.operationalIncidents.unshift({
        id: incId,
        dedupKey: `obs-${runId}`,
        category: "SYSTEM_HEALTH",
        severity: "MEDIUM",
        escalationLevel: 1,
        titleAr: "اختبار وضع المراقبة",
        titleEn: "Observe mode test",
        summaryAr: "منع التنفيذ في OBSERVE_ONLY",
        summaryEn: "Block execution in OBSERVE_ONLY",
        rootCauseHypothesisAr: null,
        verificationResult: null,
        domains: ["system_health"],
        entityRefs: [],
        sourceEventIds: [],
        evidence: ["test"],
        countryScope: null,
        responsibleUserId: owner.id,
        status: "APPROVAL_PENDING",
        proposedAction: {
          labelAr: "استعلام الموظفين",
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

      let obsBlocked = false;
      try {
        await approveIncidentAction(incId, ownerActor);
      } catch (err) {
        obsBlocked = true;
        assert.ok(String((err as Error).message).includes("OBSERVE_ONLY"));
      }
      assert.ok(obsBlocked, "OBSERVE_ONLY mode must block execution");
      store.operationalIncidents = store.operationalIncidents.filter((i) => i.id !== incId);
    });

    await check("4. systemFrozen blocks WhatsApp dispatch even for Owner", async () => {
      store.office.settings.systemFrozen = true;
      let frozenBlocked = false;
      try {
        await sendWhatsAppMessage({
          phone: "0551112233",
          text: "blocked",
          senderName: owner.fullName,
        });
      } catch {
        frozenBlocked = true;
      } finally {
        store.office.settings.systemFrozen = false;
      }
      assert.ok(frozenBlocked);
    });

    console.log(`\nALL ${passed}/4 PHASE 6 SECURITY REGRESSION CHECKS PASSED`);
  } finally {
    setPilotMode("GOVERNED_AUTONOMOUS", ownerActor);
    store.office.settings.systemFrozen = false;
    saveStore();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

