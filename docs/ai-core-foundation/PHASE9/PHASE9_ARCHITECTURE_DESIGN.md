# WASIT ERP — Phase 9: Architecture Design

## 1. Design Principles
- **Zero Duplicate Engines**: Reuse `wasitEventEngine`, `wasitCentralIntelligence`, `wasitLivingSupervisor`, `wasitBotMemory`, `wasitSelfLearningEngine`, `wasitSkillRegistry`, `wasitEngineeringAgent`, `wasitMultiModelOrchestrator`, and `whatsappManager`.
- **Single-Process Boundary**: Preserve `storage/esnad2_state.json` + `storage/event_journal.jsonl` single-process guarantees.
- **Zero Privilege Escalation**: Logical task roles (`RECRUITMENT_ANALYST`, `EMPLOYEE_OPS_ANALYST`, `FINANCE_MONITOR`, `CUSTOMER_FOLLOWUP`, `WHATSAPP_OPS`, `SYSTEM_RELIABILITY`, `REPORTING_ANALYST`) inherit at most the initiating actor's `AiAuthActor` permissions and `countryScope`.

## 2. Phase 9 Integration Contracts
1. **Memory (`wasitBotMemory.ts`)**: `Operational` + `Experience` + `Procedural` (`ProceduralMemoryRecord`) + `Failure` (`FailureMemoryRecord`) + `User Preferences`, all protected by `detectPromptInjection` and `countryScope`.
2. **Learning (`wasitSelfLearningEngine.ts`)**: `evaluateAndPromotePattern()` requires passing synthetic/historical evaluation thresholds before promotion, and `rollbackPromotedPattern()` reverts safely.
3. **Orchestration (`wasitCentralIntelligence.ts`)**: `planAndExecuteOperationalWorkflow()` maps domain scenarios to logical analyst roles, executes governed steps via `executeGovernedBotTool`, verifies outcomes, and records Experience/Failure memory.
4. **Skills (`wasitSkillRegistry.ts`)**: Full 9-stage lifecycle (`DISCOVERED -> PROPOSED -> IMPLEMENTED -> TESTED -> SECURITY_REVIEW -> APPROVED -> ACTIVE -> MONITORED -> DEPRECATED`).
5. **Security (`securityScrubber.ts`)**: `detectPromptInjection()` screens retrieved knowledge, documents, WhatsApp inbound messages, memory entries, and tool outputs.
6. **Model Routing (`wasitMultiModelOrchestrator.ts`)**: `selectCapabilityCompatibleModel()` checks `MODEL_CAPABILITY_REGISTRY` before routing `vision` / `toolCalling` / `reasoning` / `structuredJson` workloads.

