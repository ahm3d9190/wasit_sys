import assert from "node:assert/strict";
import { getStore, saveStore } from "../server/store.ts";
import {
  evaluateAndPromotePattern,
  rollbackPromotedPattern,
} from "../server/services/wasitSelfLearningEngine.ts";

async function main() {
  const store = getStore();
  if (!Array.isArray(store.botLearnedPatterns)) store.botLearnedPatterns = [];
  const patId = `pat-p9-${Date.now()}`;
  store.botLearnedPatterns.unshift({
    id: patId,
    domain: "RECRUITMENT",
    patternType: "REQUEST_DELAY",
    entityRef: "REQ-1",
    titleAr: "نمط تجريبي",
    descriptionAr: "تحليل تأخر الطلبات",
    evidenceCount: 5,
    confidence: 82,
    sampleEntityCodes: ["REQ-1"],
    recommendedActionAr: "متابعة",
    status: "PENDING_REVIEW",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  } as unknown as (typeof store.botLearnedPatterns)[number]);

  // Low-precision dataset must reject promotion
  const lowEval = evaluateAndPromotePattern({
    patternId: patId,
    evaluationSamples: [
      { id: "1", domain: "RECRUITMENT", patternType: "REQUEST_DELAY", predictedPositive: true, groundTruthPositive: false, predictedConfidence: 0.9 },
      { id: "2", domain: "RECRUITMENT", patternType: "REQUEST_DELAY", predictedPositive: true, groundTruthPositive: false, predictedConfidence: 0.8 },
      { id: "3", domain: "RECRUITMENT", patternType: "REQUEST_DELAY", predictedPositive: true, groundTruthPositive: true, predictedConfidence: 0.8 },
      { id: "4", domain: "RECRUITMENT", patternType: "REQUEST_DELAY", predictedPositive: false, groundTruthPositive: false, predictedConfidence: 0.2 },
    ],
    actorUserId: "owner",
    isOwner: true,
  });
  assert.equal(lowEval.promoted, false, "Low-precision pattern must be rejected from promotion");

  // High-precision dataset promotes, then rollback restores PENDING_REVIEW
  const highEval = evaluateAndPromotePattern({
    patternId: patId,
    evaluationSamples: [
      { id: "1", domain: "RECRUITMENT", patternType: "REQUEST_DELAY", predictedPositive: true, groundTruthPositive: true, predictedConfidence: 0.9 },
      { id: "2", domain: "RECRUITMENT", patternType: "REQUEST_DELAY", predictedPositive: true, groundTruthPositive: true, predictedConfidence: 0.85 },
      { id: "3", domain: "RECRUITMENT", patternType: "REQUEST_DELAY", predictedPositive: false, groundTruthPositive: false, predictedConfidence: 0.1 },
      { id: "4", domain: "RECRUITMENT", patternType: "REQUEST_DELAY", predictedPositive: false, groundTruthPositive: false, predictedConfidence: 0.15 },
    ],
    actorUserId: "owner",
    isOwner: true,
  });
  assert.equal(highEval.promoted, true);
  assert.equal(highEval.pattern?.status, "APPROVED");

  const rb = rollbackPromotedPattern({ patternId: patId, actorUserId: "owner", isOwner: true, reason: "Regression check" });
  assert.equal(rb.rolledBack, true);
  assert.equal(rb.pattern?.status, "PENDING_REVIEW");

  store.botLearnedPatterns = store.botLearnedPatterns.filter((p) => p.id !== patId);
  saveStore();
  console.log("PASS: PHASE 9 CONTINUOUS SELF-LEARNING (Evaluation-Gated Promotion & Rollback) VERIFIED");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

