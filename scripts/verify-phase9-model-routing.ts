import assert from "node:assert/strict";
import { selectCapabilityCompatibleModel } from "../server/services/wasitMultiModelOrchestrator.ts";

async function main() {
  const ok = selectCapabilityCompatibleModel({
    requestedModel: "gemini-4-hydrogen",
    requiredCapabilities: ["toolCalling", "vision", "reasoning"],
  });
  assert.equal(ok.compatible, true);
  assert.equal(ok.fallbackUsed, false);

  const fb = selectCapabilityCompatibleModel({
    requestedModel: "qwen2.5:14b",
    requiredCapabilities: ["toolCalling", "vision"],
  });
  assert.equal(fb.compatible, true);
  assert.equal(fb.fallbackUsed, true);
  assert.ok(fb.reason.includes("FALLBACK_FOR_MISSING_CAPABILITIES"));

  const unk = selectCapabilityCompatibleModel({
    requestedModel: "nonexistent-model-xyz",
    requiredCapabilities: ["toolCalling"],
  });
  assert.equal(unk.compatible, false);
  console.log("PASS: PHASE 9 MODEL ROUTING & CAPABILITY COMPATIBILITY VERIFIED");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

