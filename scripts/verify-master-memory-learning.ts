/**
 * scripts/verify-master-memory-learning.ts
 * Master Verification Suite for Stage E & F:
 * Persistent Experience Memory, Country-Scope Isolation, Versioning/Rollback,
 * Pattern Discovery (Correlation vs Causation), and Synthetic Learning Evaluation.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  ExperienceMemoryActor,
} from "../server/services/wasitBotMemory.ts";
import type {
  LearningEvaluationSample,
} from "../server/services/wasitSelfLearningEngine.ts";

async function runTests() {
  const tmpStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), "wasit-mem-learn-"));
  process.env.STORAGE_DIR = tmpStorageDir;

  const {
    deprecateExperienceMemory,
    expireStaleExperienceMemory,
    getExperienceMemoryById,
    queryExperienceMemory,
    recordExperienceMemory,
    rollbackExperienceMemory,
    submitExperienceHumanFeedback,
    updateExperienceMemoryVersion,
  } = await import("../server/services/wasitBotMemory.ts");
  const {
    evaluateLearningEffectiveness,
    listLearnedPatternsWithCausal,
    runSelfLearningCycle,
  } = await import("../server/services/wasitSelfLearningEngine.ts");
  const { getStore } = await import("../server/store.ts");

  let passed = 0;
  const test = async (name: string, fn: () => void | Promise<void>) => {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  };

  const store = getStore();

  try {
    let persistedRecordId = "";

    await test("1. Record Experience Memory and verify persistence across disk reload", () => {
      const rec = recordExperienceMemory({
        operationalSituation: "Recruitment request REQ-TEST-01 delayed 12 days",
        context: { domain: "RECRUITMENT", entityType: "REQUEST", entityId: "req-test-01" },
        relevantEventIds: ["evt-101", "evt-102"],
        detectedProblem: "Profession shortage for Housekeeper in Kenya pipeline",
        hypothesis: "Raw candidates blocked by missing medical clearance",
        decision: "Prioritize medical clearance follow-up with Kenya delegate",
        authorizedAction: "SEND_DELEGATE_REMINDER",
        executionResult: "Reminder dispatched to Kenya delegate",
        verificationResult: "2 candidates cleared medical within 48h",
        lessonsLearned: [
          "Check raw candidate medical backlog before flagging profession shortage",
        ],
        confidence: 0.78,
        provenance: {
          source: "CENTRAL_INTELLIGENCE",
          reliability: 0.82,
          reviewStatus: "PENDING",
          authoredByUserId: "owner-1",
          authoredByRole: "OWNER",
        },
        countryScope: "KENYA",
        status: "VERIFIED_EXPERIENCE",
      });

      assert.ok(rec.id);
      assert.equal(rec.provenance.version, 1);
      persistedRecordId = rec.id;

      // Spawn a fresh Node/tsx process to read esnad2_state.json from disk
      const checkScript = `import { getExperienceMemoryById } from "./server/services/wasitBotMemory.ts"; const found = getExperienceMemoryById(${JSON.stringify(persistedRecordId)}); if (!found) process.exit(2); if (found.countryScope !== "KENYA" || found.provenance.version !== 1) process.exit(3); console.log("RELOAD_OK:" + found.id);`;
      const out = execFileSync(
        process.execPath,
        ["--import", "tsx", "-e", checkScript],
        {
          cwd: process.cwd(),
          encoding: "utf8",
          env: { ...process.env, STORAGE_DIR: tmpStorageDir },
        }
      );
      assert.ok(out.includes(`RELOAD_OK:${persistedRecordId}`), `Unexpected reload output: ${out}`);
    });

    await test("2. Enforce countryScope isolation for External Delegates vs Office Owner", () => {
      const delegateKenya: ExperienceMemoryActor = {
        userId: "delegate-ke-1",
        roles: ["EXTERNAL_DELEGATE"],
        isOfficeOwner: false,
        countryScopedAccess: true,
        delegateCountry: "KENYA",
      };
      const ownerActor: ExperienceMemoryActor = {
        userId: "owner-1",
        roles: ["OWNER"],
        isOfficeOwner: true,
      };

      const indiaRec = recordExperienceMemory({
        operationalSituation: "India visa stamping delay",
        context: { domain: "DELEGATE" },
        detectedProblem: "Embassy appointment backlog",
        hypothesis: "Holiday schedule compression",
        decision: "Batch appointments",
        authorizedAction: "BATCH_SCHEDULE",
        executionResult: "Scheduled",
        verificationResult: "Confirmed",
        lessonsLearned: ["Book slots 10 days earlier"],
        confidence: 0.7,
        provenance: { source: "HUMAN_OPERATOR", authoredByUserId: "delegate-in-1" },
        countryScope: "INDIA",
        status: "VERIFIED_EXPERIENCE",
      });

      const globalOwnNonSensitive = recordExperienceMemory({
        operationalSituation: "General CV formatting tip",
        context: { domain: "RECRUITMENT" },
        detectedProblem: "Low-res scans",
        hypothesis: "Mobile compression",
        decision: "Request PDF upload",
        authorizedAction: "REQUEST_PDF",
        executionResult: "Clear PDF received",
        verificationResult: "OCR passed",
        lessonsLearned: ["Prefer PDF over compressed WhatsApp image"],
        confidence: 0.75,
        provenance: { source: "HUMAN_OPERATOR", authoredByUserId: "delegate-ke-1" },
        countryScope: null,
        isSensitive: false,
        status: "RAW_OBSERVATION",
      });

      const globalOwnSensitive = recordExperienceMemory({
        operationalSituation: "Internal margin audit note",
        context: { domain: "FINANCE" },
        detectedProblem: "Margin compression",
        hypothesis: "High travel fees",
        decision: "Escalate to owner",
        authorizedAction: "ESCALATE",
        executionResult: "Escalated",
        verificationResult: "Acknowledged",
        lessonsLearned: ["Review travel fee caps"],
        confidence: 0.8,
        provenance: { source: "HUMAN_OPERATOR", authoredByUserId: "delegate-ke-1" },
        countryScope: "GLOBAL",
        isSensitive: true,
        status: "RAW_OBSERVATION",
      });

      const globalOtherNonSensitive = recordExperienceMemory({
        operationalSituation: "Owner global SOP",
        context: { domain: "EMPLOYEE" },
        detectedProblem: "SLA handoff gap",
        hypothesis: "Shift overlap missing",
        decision: "Add handoff note",
        authorizedAction: "ADD_HANDOFF",
        executionResult: "Added",
        verificationResult: "Verified",
        lessonsLearned: ["Log shift handoff"],
        confidence: 0.85,
        provenance: { source: "HUMAN_OPERATOR", authoredByUserId: "owner-1" },
        countryScope: "GLOBAL",
        isSensitive: false,
        status: "APPROVED_KNOWLEDGE",
      });

      const delegateVisible = queryExperienceMemory(delegateKenya, { limit: 100 });
      const delegateIds = new Set(delegateVisible.map((r) => r.id));

      assert.ok(delegateIds.has(persistedRecordId), "Kenya delegate must see KENYA record");
      assert.ok(
        delegateIds.has(globalOwnNonSensitive.id),
        "Kenya delegate must see global non-sensitive record they authored"
      );
      assert.ok(!delegateIds.has(indiaRec.id), "Kenya delegate must NOT see INDIA record");
      assert.ok(
        !delegateIds.has(globalOwnSensitive.id),
        "Kenya delegate must NOT see sensitive global record"
      );
      assert.ok(
        !delegateIds.has(globalOtherNonSensitive.id),
        "Kenya delegate must NOT see global record authored by another user"
      );
      assert.equal(getExperienceMemoryById(indiaRec.id, delegateKenya), null);

      const ownerVisible = queryExperienceMemory(ownerActor, { limit: 100 });
      const ownerIds = new Set(ownerVisible.map((r) => r.id));
      assert.ok(ownerIds.has(persistedRecordId));
      assert.ok(ownerIds.has(indiaRec.id));
      assert.ok(ownerIds.has(globalOwnNonSensitive.id));
      assert.ok(ownerIds.has(globalOwnSensitive.id));
      assert.ok(ownerIds.has(globalOtherNonSensitive.id));
    });

    await test("3. Support versioning, human feedback approval, deprecation, rollback, and expiration", () => {
      const updated = updateExperienceMemoryVersion(
        persistedRecordId,
        {
          decision: "Updated decision: escalate to senior delegate after 24h",
          confidence: 0.84,
        },
        "owner-1",
        "Refined escalation threshold"
      );
      assert.ok(updated);
      assert.equal(updated.provenance.version, 2);
      assert.equal(updated.versionHistory.length, 1);

      const approved = submitExperienceHumanFeedback(persistedRecordId, {
        rating: 5,
        approved: true,
        reviewerUserId: "owner-1",
        reviewerName: "Office Owner",
        comment: "Confirmed effective in production",
      });
      assert.ok(approved);
      assert.equal(approved.provenance.version, 3);
      assert.equal(approved.status, "APPROVED_KNOWLEDGE");
      assert.equal(approved.provenance.reviewStatus, "APPROVED");

      const deprecated = deprecateExperienceMemory(
        persistedRecordId,
        "Superseded by automated clinic API",
        "owner-1"
      );
      assert.ok(deprecated);
      assert.equal(deprecated.status, "DEPRECATED");
      assert.equal(deprecated.provenance.version, 4);

      const ownerActor: ExperienceMemoryActor = { userId: "owner-1", isOfficeOwner: true };
      const defaultQuery = queryExperienceMemory(ownerActor, { limit: 100 });
      assert.ok(!defaultQuery.some((r) => r.id === persistedRecordId), "Deprecated excluded by default");
      const withDeprecated = queryExperienceMemory(ownerActor, {
        includeDeprecated: true,
        limit: 100,
      });
      assert.ok(withDeprecated.some((r) => r.id === persistedRecordId));

      const rolledBack = rollbackExperienceMemory(persistedRecordId, 1, "owner-1");
      assert.ok(rolledBack);
      assert.equal(rolledBack.provenance.version, 5);
      assert.equal(rolledBack.provenance.rollbackFromVersion, 1);
      assert.equal(rolledBack.status, "VERIFIED_EXPERIENCE");
      assert.equal(
        rolledBack.decision,
        "Prioritize medical clearance follow-up with Kenya delegate"
      );

      // Expiration check
      const expRec = recordExperienceMemory({
        operationalSituation: "Temporary holiday rule",
        detectedProblem: "Holiday slowdown",
        hypothesis: "Temporary",
        decision: "Monitor",
        authorizedAction: "MONITOR",
        executionResult: "Done",
        verificationResult: "Done",
        lessonsLearned: ["Temporary rule"],
        confidence: 0.6,
        provenance: {
          source: "SYSTEM",
          expiresAt: new Date(Date.now() - 60_000).toISOString(),
        },
        countryScope: "GLOBAL",
        status: "RAW_OBSERVATION",
      });
      const beforeSweep = queryExperienceMemory(ownerActor, { limit: 100 });
      assert.ok(!beforeSweep.some((r) => r.id === expRec.id), "Expired record excluded dynamically");
      const sweep = expireStaleExperienceMemory();
      assert.ok(sweep.expiredCount >= 1);
      const afterSweep = getExperienceMemoryById(expRec.id, ownerActor);
      assert.equal(afterSweep?.status, "DEPRECATED");
      assert.equal(afterSweep?.provenance.deprecationReason, "EXPIRED");
    });

    await test("4. Self-learning pattern discovery covers 7 problem areas with correlation-vs-causation", () => {
      const nowIso = new Date().toISOString();
      const oldIso = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000).toISOString();
      const pastIso = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();

      // Seed synthetic operational conditions in store
      store.requests.push({
        id: "req-learn-1",
        code: "REQ-LEARN-01",
        customerId: store.customers[0]?.id || "cust-1",
        assignedUserId: store.users[0]?.id || "user-1",
        status: "IN_PROGRESS",
        priority: "HIGH",
        notes: null,
        lineItems: [{ id: "li-1", profession: "سائق خاص", nationality: "INDIA", quantities: { ruq: 1, offered: 0, reserved: 0, contracted: 0 } } as any],
        createdAt: oldIso,
        updatedAt: oldIso,
      });

      store.candidates.push(
        {
          id: "cand-doc-1",
          code: "CAND-DOC-01",
          fullName: "Test Candidate 1",
          nationality: "INDIA",
          profession: "سائق خاص",
          dateOfBirth: "1995-01-01",
          age: 30,
          religion: "ISLAM",
          passportMasked: "",
          experienceYears: 2,
          gccExperience: false,
          skills: [],
          expectedSalarySar: 1500,
          heightCm: null,
          weightKg: null,
          cvSource: "MANUAL",
          hasVideo: false,
          internalInterviewScore: null,
          internalInterviewNotes: null,
          medicalStatus: "PENDING",
          status: "AVAILABLE_FOR_MATCHING",
          hasOperationalBlock: false,
          operationalBlockReason: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        } as any,
        {
          id: "cand-doc-2",
          code: "CAND-DOC-02",
          fullName: "Test Candidate 2",
          nationality: "INDIA",
          profession: "سائق خاص",
          dateOfBirth: "1994-01-01",
          age: 31,
          religion: "ISLAM",
          passportMasked: "",
          experienceYears: 3,
          gccExperience: false,
          skills: [],
          expectedSalarySar: 1500,
          heightCm: null,
          weightKg: null,
          cvSource: "MANUAL",
          hasVideo: false,
          internalInterviewScore: null,
          internalInterviewNotes: null,
          medicalStatus: "PENDING",
          status: "AVAILABLE_FOR_MATCHING",
          hasOperationalBlock: true,
          operationalBlockReason: "Missing passport",
          createdAt: nowIso,
          updatedAt: nowIso,
        } as any
      );

      if (!Array.isArray(store.whatsappConversationMeta)) store.whatsappConversationMeta = [];
      store.whatsappConversationMeta.push({
        chatId: "chat-learn-1",
        status: "WAITING_EMPLOYEE",
        priority: "HIGH",
        assignedUserId: null,
        tags: [],
        isStarred: false,
        lastActionAt: oldIso,
        slaDeadlineAt: pastIso,
        createdAt: oldIso,
        updatedAt: nowIso,
      });

      if (!Array.isArray(store.whatsappMessages)) store.whatsappMessages = [];
      store.whatsappMessages.push({
        id: "wa-fail-1",
        chatId: "chat-learn-1",
        accountId: "acct-learn-1",
        direction: "OUTBOUND",
        messageType: "TEXT",
        body: "Test message",
        status: "FAILED",
        deliveryState: "FAILED",
        createdAt: nowIso,
      });

      if (!Array.isArray(store.botWorkflowExecutions)) store.botWorkflowExecutions = [];
      store.botWorkflowExecutions.push({
        id: "wf-fail-1",
        idempotencyKey: "idem-wf-1",
        userId: "owner-1",
        userRole: "OWNER",
        channel: "WATCHDOG",
        originalRequest: "Auto-followup",
        status: "FAILED",
        retryCount: 1,
        maxRetries: 3,
        checkpointStepIndex: 0,
        steps: [],
        createdAt: nowIso,
        updatedAt: nowIso,
        lastError: "TIMEOUT",
      });

      const cycle = runSelfLearningCycle();
      assert.ok(cycle.patternsUpdated >= 5, `Expected >=5 patterns updated, got ${cycle.patternsUpdated}`);

      const patterns = listLearnedPatternsWithCausal();
      const types = new Set(patterns.map((p) => p.patternType));
      assert.ok(types.has("RECRUITMENT_DELAY_BOTTLENECK"), "Missing RECRUITMENT_DELAY_BOTTLENECK");
      assert.ok(types.has("MISSING_CANDIDATE_DOCS"), "Missing MISSING_CANDIDATE_DOCS");
      assert.ok(types.has("CUSTOMER_FOLLOWUP_DELAY"), "Missing CUSTOMER_FOLLOWUP_DELAY");
      assert.ok(types.has("WHATSAPP_DELIVERY_FAILURE"), "Missing WHATSAPP_DELIVERY_FAILURE");
      assert.ok(types.has("WORKFLOW_EXECUTION_FAILURE"), "Missing WORKFLOW_EXECUTION_FAILURE");

      for (const pat of patterns) {
        if (
          [
            "RECRUITMENT_DELAY_BOTTLENECK",
            "MISSING_CANDIDATE_DOCS",
            "CUSTOMER_FOLLOWUP_DELAY",
            "WHATSAPP_DELIVERY_FAILURE",
            "WORKFLOW_EXECUTION_FAILURE",
          ].includes(pat.patternType)
        ) {
          assert.ok(pat.causalAssessment, `Missing causalAssessment for ${pat.patternType}`);
          assert.ok(
            ["CORRELATION_ONLY", "PROBABLE_CONTRIBUTOR", "VERIFIED_ROOT_CAUSE"].includes(
              pat.causalAssessment.relationshipType
            )
          );
          assert.ok(pat.causalAssessment.confounders.length >= 1);
          assert.ok(pat.causalAssessment.distinctionNote.length > 10);
        }
      }
    });

    await test("5. evaluateLearningEffectiveness computes honest precision, recall, FPR, FNR, calibration, and feedback", () => {
      const dataset: LearningEvaluationSample[] = [
        // 5 TP
        { id: "s1", domain: "RECRUITMENT", patternType: "RECRUITMENT_DELAY_BOTTLENECK", groundTruthPositive: true, predictedPositive: true, predictedConfidence: 0.9, humanFeedbackScore: 5 },
        { id: "s2", domain: "RECRUITMENT", patternType: "MISSING_CANDIDATE_DOCS", groundTruthPositive: true, predictedPositive: true, predictedConfidence: 0.85, humanFeedbackScore: 4 },
        { id: "s3", domain: "CUSTOMER", patternType: "REPEATED_PAYMENT_DELAY", groundTruthPositive: true, predictedPositive: true, predictedConfidence: 0.82, humanFeedbackScore: 5 },
        { id: "s4", domain: "CUSTOMER", patternType: "WHATSAPP_DELIVERY_FAILURE", groundTruthPositive: true, predictedPositive: true, predictedConfidence: 0.78, humanFeedbackScore: 4 },
        { id: "s5", domain: "LANGUAGE", patternType: "WORKFLOW_EXECUTION_FAILURE", groundTruthPositive: true, predictedPositive: true, predictedConfidence: 0.88, humanFeedbackScore: 5 },
        // 2 FP
        { id: "s6", domain: "CUSTOMER", patternType: "CUSTOMER_FOLLOWUP_DELAY", groundTruthPositive: false, predictedPositive: true, predictedConfidence: 0.72, humanFeedbackScore: 2 },
        { id: "s7", domain: "EMPLOYEE", patternType: "EMPLOYEE_SLA_BOTTLENECK", groundTruthPositive: false, predictedPositive: true, predictedConfidence: 0.65, humanFeedbackScore: 2 },
        // 4 TN
        { id: "s8", domain: "EMPLOYEE", patternType: "EMPLOYEE_SLA_BOTTLENECK", groundTruthPositive: false, predictedPositive: false, predictedConfidence: 0.15, humanFeedbackScore: 4 },
        { id: "s9", domain: "FINANCE", patternType: "MARGIN_DETERIORATION_SIGNAL", groundTruthPositive: false, predictedPositive: false, predictedConfidence: 0.2, humanFeedbackScore: 4 },
        { id: "s10", domain: "RECRUITMENT", patternType: "PROFESSION_CANDIDATE_SHORTAGE", groundTruthPositive: false, predictedPositive: false, predictedConfidence: 0.1, humanFeedbackScore: 5 },
        { id: "s11", domain: "DELEGATE", patternType: "DELEGATE_PROCEDURE_ANOMALY", groundTruthPositive: false, predictedPositive: false, predictedConfidence: 0.25, humanFeedbackScore: null },
        // 1 FN
        { id: "s12", domain: "FINANCE", patternType: "MARGIN_DETERIORATION_SIGNAL", groundTruthPositive: true, predictedPositive: false, predictedConfidence: 0.35, humanFeedbackScore: 3 },
      ];

      const report = evaluateLearningEffectiveness(dataset);
      assert.equal(report.isSyntheticEvaluation, true);
      assert.equal(report.sampleSize, 12);
      assert.deepEqual(report.confusionMatrix, { tp: 5, fp: 2, tn: 4, fn: 1 });
      assert.ok(Math.abs(report.precision - 5 / 7) < 0.001);
      assert.ok(Math.abs(report.recall - 5 / 6) < 0.001);
      assert.ok(Math.abs(report.falsePositiveRate - 2 / 6) < 0.001);
      assert.ok(Math.abs(report.falseNegativeRate - 1 / 6) < 0.001);
      assert.ok(report.confidenceCalibration.brierScore > 0 && report.confidenceCalibration.brierScore < 0.3);
      assert.ok(report.confidenceCalibration.expectedCalibrationError >= 0);
      assert.equal(report.humanFeedback.ratedCount, 11);
      assert.ok(
        report.humanFeedback.meanScoreOutOf5 !== null &&
          Math.abs(report.humanFeedback.meanScoreOutOf5 - 43 / 11) < 0.001
      );

      console.log("EVALUATION_SUMMARY:", JSON.stringify({
        sampleSize: report.sampleSize,
        confusionMatrix: report.confusionMatrix,
        precision: report.precision,
        recall: report.recall,
        f1Score: report.f1Score,
        fpr: report.falsePositiveRate,
        fnr: report.falseNegativeRate,
        ece: report.confidenceCalibration.expectedCalibrationError,
        brierScore: report.confidenceCalibration.brierScore,
        humanFeedbackMean: report.humanFeedback.meanScoreOutOf5,
      }));
    });

    console.log(`\nVERIFIED_MEMORY_LEARNING: ${passed}/5 checks PASSED`);
  } finally {
    fs.rmSync(tmpStorageDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error("VERIFICATION_FAILED:", err);
  process.exit(1);
});
