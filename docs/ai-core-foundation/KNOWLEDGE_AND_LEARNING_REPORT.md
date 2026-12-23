# Knowledge Acquisition & Learning Evaluation Report (Stage E & F)

## 1. Overview
`server/services/wasitSelfLearningEngine.ts` (`ALGORITHM_VERSION = "wasit-local-learn-v1.1"`) connects deterministic multi-domain pattern discovery with explicit **correlation-vs-causation distinction** and **synthetic learning effectiveness evaluation**.

## 2. Multi-Domain Pattern Discovery & Correlation-vs-Causation
`runSelfLearningCycle()` scans all operational domains and persists patterns in `store.botLearnedPatterns` alongside causal assessments in `store.botPatternCausalAssessments`:

| Problem Area | Pattern Type | Domain | Default Causal Classification | Key Confounders Tracked |
| :--- | :--- | :--- | :--- | :--- |
| Recruitment delays | `RECRUITMENT_DELAY_BOTTLENECK`, `PROFESSION_CANDIDATE_SHORTAGE` | `RECRUITMENT` | `CORRELATION_ONLY` / `PROBABLE_CONTRIBUTOR` | `profession_shortage`, `missing_candidate_docs`, `customer_approval_wait` |
| Missing candidate docs | `MISSING_CANDIDATE_DOCS` | `RECRUITMENT` | `PROBABLE_CONTRIBUTOR` | `delegate_upload_lag`, `medical_center_backlog` |
| Employee workload bottlenecks | `EMPLOYEE_SLA_BOTTLENECK` | `EMPLOYEE` | `CORRELATION_ONLY` / `PROBABLE_CONTRIBUTOR` | `external_delegate_delay`, `missing_candidate_documents`, `uneven_queue_assignment` |
| Customer follow-up delays | `CUSTOMER_FOLLOWUP_DELAY` | `CUSTOMER` | `CORRELATION_ONLY` | `employee_workload_bottleneck`, `unassigned_chat` |
| Financial collection delays | `REPEATED_PAYMENT_DELAY`, `MARGIN_DETERIORATION_SIGNAL` | `CUSTOMER` / `FINANCE` | `CORRELATION_ONLY` / `PROBABLE_CONTRIBUTOR` | `open_unfulfilled_request`, `possible_delivery_dispute`, `unbilled_additional_services` |
| WhatsApp delivery failures | `WHATSAPP_DELIVERY_FAILURE` | `CUSTOMER` | `CORRELATION_ONLY` / `PROBABLE_CONTRIBUTOR` | `baileys_session_disconnect`, `invalid_recipient_phone`, `rate_limiting` |
| Workflow errors | `WORKFLOW_EXECUTION_FAILURE` | `LANGUAGE` | `PROBABLE_CONTRIBUTOR` | `transient_downstream_timeout`, `validation_rejection`, `missing_approval` |
| Delegate procedure anomalies | `DELEGATE_PROCEDURE_ANOMALY` | `DELEGATE` | `CORRELATION_ONLY` | `country_medical_screening_strictness`, `candidate_pre_screening_gap` |
| Frequent bot commands | `FREQUENT_WORKFLOW_COMMAND` | `LANGUAGE` | `CORRELATION_ONLY` | `ui_discoverability_gap`, `batch_retry_behavior` |

`listLearnedPatternsWithCausal()` and `getPatternCausalAssessment(patternType, entityRef)` expose the causal assessment without mutating `BotLearnedPattern` in `src/shared/types.ts`.

## 3. Learning Effectiveness Evaluation (`evaluateLearningEffectiveness(dataset)`)
`evaluateLearningEffectiveness(dataset)` evaluates labeled `LearningEvaluationSample[]` records and returns a `LearningEvaluationReport` with:
- Confusion matrix (`tp`, `fp`, `tn`, `fn`), `precision`, `recall`, `f1Score`, `falsePositiveRate` (`FPR`), `falseNegativeRate` (`FNR`).
- Confidence calibration: 5-bin **Expected Calibration Error (ECE)**, **Brier Score**, `meanPredictedConfidence`, and `empiricalPositiveRate`.
- Human feedback aggregation: `ratedCount`, `meanScoreOutOf5`, `normalizedScore` (`mean / 5`).
- Per-domain breakdown (`byDomain`) and explicit `isSyntheticEvaluation: true` + `honestyDisclaimer` (never claiming 100% real-world accuracy).

## 4. Observed Synthetic Benchmark Results (`scripts/verify-master-memory-learning.ts`)
On the 12-sample multi-domain synthetic dataset (`TP=5, FP=2, TN=4, FN=1`):
- **Precision**: `0.7143` (`5/7`)
- **Recall**: `0.8333` (`5/6`)
- **F1 Score**: `0.7692`
- **FPR**: `0.3333` (`2/6`)
- **FNR**: `0.1667` (`1/6`)
- **ECE**: `0.1792`
- **Brier Score**: `0.1355`
- **Human Feedback Mean**: `3.9091 / 5` (`11` rated samples)
