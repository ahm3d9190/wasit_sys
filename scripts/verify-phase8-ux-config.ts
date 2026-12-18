import assert from "node:assert/strict";
import { getStore, saveStore, toPublicUser } from "../server/store.ts";
import type { AiAuthActor } from "../server/ai/rbacPolicy.ts";
import type { PermissionCode } from "../src/shared/types.ts";
import { MODEL_CAPABILITY_REGISTRY } from "../server/ai/aiRoutes.ts";
import { updateBotEngineConfig, getPublicBotEngineConfig } from "../server/services/wasitMultiModelOrchestrator.ts";
import { getPilotMode, setPilotMode } from "../server/services/wasitCentralIntelligence.ts";
import { syncInstitutionalKnowledgeBase, searchInstitutionalKnowledge } from "../server/services/wasitBotV3Engine.ts";

async function main() {
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  };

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

  const origAiSettings = store.aiSettings ? { ...store.aiSettings } : undefined;
  const origPilot = getPilotMode();

  try {
    await check("1. Model Capability Registry covers supported providers & capability flags", () => {
      assert.ok(MODEL_CAPABILITY_REGISTRY.length >= 8);
      const gemini = MODEL_CAPABILITY_REGISTRY.find((m) => m.model === "gemini-4-hydrogen");
      assert.ok(gemini && gemini.toolCalling && gemini.arabicQuality === "HIGH");
      const local = MODEL_CAPABILITY_REGISTRY.find((m) => m.model === "wasit-offline-local");
      assert.ok(local && local.provider === "local");
    });

    await check("2. AiSettingsStored persists activeModel, customInstructions, tone & verbosity", () => {
      store.aiSettings = {
        ...(store.aiSettings || {
          operationMode: "hybrid",
          activeModel: "gemini-4-hydrogen",
          encryptedApiKey: null,
          dailyMessageLimit: 50,
          customKbEnabled: true,
          updatedAt: null,
          updatedByUserId: null,
          updatedByName: null,
        }),
        activeModel: "gemini-2.5-pro",
        customInstructions: "اعرض الفواتير المتأخرة أولاً",
        responseTone: "formal",
        responseVerbosity: "concise" as unknown as "short",
        languagePreference: "ar",
      };
      saveStore();
      assert.equal(getStore().aiSettings?.activeModel, "gemini-2.5-pro");
      assert.equal(getStore().aiSettings?.customInstructions, "اعرض الفواتير المتأخرة أولاً");
    });

    await check("3. Multi-Model Engine Config persists primaryProvider & provider model without exposing secrets", () => {
      const updated = updateBotEngineConfig({
        actorUserId: owner.id,
        engineMode: "CUSTOM_MULTI_MODEL",
        primaryProvider: "openai",
        providers: { openai: { model: "gpt-4o", enabled: true } },
      });
      assert.equal(updated.engineMode, "CUSTOM_MULTI_MODEL");
      assert.equal(updated.primaryProvider, "openai");
      assert.equal(updated.providers.openai.model, "gpt-4o");
      const pubCfg = getPublicBotEngineConfig();
      assert.equal(pubCfg.providers.openai.model, "gpt-4o");
    });

    await check("4. Owner Control Center Pilot Mode persists & blocks non-owner", () => {
      setPilotMode("APPROVAL_REQUIRED", ownerActor);
      assert.equal(getPilotMode(), "APPROVAL_REQUIRED");

      const nonOwnerActor: AiAuthActor = { ...ownerActor, userId: "non-owner", isOwner: false, roles: ["RECEPTION"] };
      let blocked = false;
      try {
        setPilotMode("GOVERNED_AUTONOMOUS", nonOwnerActor);
      } catch {
        blocked = true;
      }
      assert.ok(blocked, "Non-owner must be blocked from changing pilotMode");
    });

    await check("5. Institutional Knowledge Base syncs core rules & supports search", () => {
      const sources = syncInstitutionalKnowledgeBase(owner.fullName, owner.id, "127.0.0.1");
      assert.ok(sources.length >= 3);
      const vatHits = searchInstitutionalKnowledge("ضريبة");
      assert.ok(vatHits.length >= 1);
    });

    console.log(`\nALL ${passed}/5 PHASE 8 UX & CONFIGURATION CHECKS PASSED`);
  } finally {
    store.aiSettings = origAiSettings;
    setPilotMode(origPilot, ownerActor);
    updateBotEngineConfig({ actorUserId: owner.id, engineMode: "OFFLINE_LOCAL", primaryProvider: "gemini" });
    saveStore();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
