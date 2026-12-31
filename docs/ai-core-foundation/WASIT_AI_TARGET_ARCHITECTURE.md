# WASIT AI Target Architecture (Mapped onto Existing Engines)

> **Purpose:** Map the 8-pillar WASIT AI Target Architecture directly onto the verified codebase (`server/services/wasit*.ts`, `server/ai/*.ts`, `server/routes.ts`, `src/components/ai/*.tsx`), identifying exact reuse points, integration gaps, and the target remediation path.

---

## Architecture Overview

```mermaid
flowchart TB
    UI["Command Center & Drawer UI\n(BotControlCenterPanel.tsx + AiAssistantDrawer.tsx)"]
    GW["API & RBAC Gateway\n(aiRoutes.ts + routes.ts + rbacPolicy.ts)"]
    
    subgraph Core["8 Target Architecture Pillars"]
        CC["1. Command Center & Hybrid Router\n(aiRoutes + wasitMultiModelOrchestrator + localQueryEngine)"]
        EM["2. Experience Memory\n(wasitBotMemory + wasitContextMemory)"]
        KA["3. Knowledge Acquisition\n(wasitBotV3Engine KB + aiCustomKbEntries)"]
        PD["4. Pattern Discovery\n(wasitSelfLearningEngine + wasitPredictiveIntelligence)"]
        AO["5. Autonomous Operations\n(wasitLivingSupervisor + wasitCentralIntelligence + wasitEventEngine)"]
        SR["6. Skills Registry\n(wasitBotV3Engine Skills + wasitBotTools + wasitBotWorkflow)"]
        EA["7. Engineering Agent\n(NOT IMPLEMENTED — Target Extension)"]
        PG["8. Pilot Governance\n(wasitCentralIntelligence PilotMode + SystemFreeze + ApprovalEngine)"]
    end

    UI --> GW
    GW --> CC
    CC --> EM
    CC --> KA
    CC --> SR
    AO --> PD
    AO --> SR
    AO --> PG
    PD --> SR
    EA -.-> AO
```

---

## Pillar-by-Pillar Mapping

### 1. Command Center (Control Plane & Hybrid Model Router)
- **Existing Assets:**
  - Frontend: `src/components/ai/BotControlCenterPanel.tsx` (14 sub-tabs covering Watchdog, Executive Intelligence, Sync Center, Hybrid Engine, Skills & KB, Internal Log, Tasks, Audit Threads, Predictive, Self-Learning, Workflows, Accountability, Forensic Audit, Memory & Registry) and `src/components/ai/AiAssistantDrawer.tsx`.
  - Backend: `GET /api/bot/control-center` (`server/routes.ts:477`), `POST /api/ai/messages` (`server/ai/aiRoutes.ts:407`), `server/services/wasitMultiModelOrchestrator.ts`, `server/ai/providerAdapter.ts`, `server/ai/localQueryEngine.ts`.
- **Current Gap:** `wasitMultiModelOrchestrator.ts` (`orchestrateMultiModelPrompt`) is disconnected from `POST /api/ai/messages`, which routes directly to `GeminiProviderAdapter` or `runLocalPermissionScopedAssistant`.
- **Target State:** Unify `POST /api/ai/messages` to route through `wasitMultiModelOrchestrator` when `engineMode === "CUSTOM_MULTI_MODEL"`, preserving `localQueryEngine` as the zero-failure sovereign/offline fallback.

### 2. Experience Memory (Episodic, Semantic & Conversational Context)
- **Existing Assets:**
  - `server/services/wasitBotMemory.ts`:
    - `saveBotMemoryNote` / `listBotMemoryNotes` (`storage/bot_memory_notes.json`, scoped to `USER` | `ENTITY` | `OFFICE_POLICY`).
    - `recordEpisodicEvent` / `queryEpisodicMemory` (`store.botEpisodicMemory`, 500-entry ring buffer).
    - `saveTaughtSynonym` / `reviewTaughtSynonym` (`store.botLearnedSynonyms`).
  - `server/services/wasitContextMemory.ts`: Pronoun/index resolution (`resolveContextualReference`).
- **Current Gap:** `bot_memory_notes.json` is not injected into cloud LLM context hydration (`hydrateContextSummary`), and `wasitContextMemory` is volatile (in-memory `Map`).
- **Target State:** Inject scoped `OFFICE_POLICY` + `USER` memory notes into `buildEsnadSystemInstruction` and persist short-lived context pointers per `threadId`.

### 3. Knowledge Acquisition (Institutional Rules & Custom KB)
- **Existing Assets:**
  - `server/services/wasitBotV3Engine.ts`: `syncInstitutionalKnowledgeBase` & `searchInstitutionalKnowledge` (`store.botKnowledgeSources`).
  - `server/ai/aiRoutes.ts:1209-1420`: CRUD for `store.aiCustomKbEntries`.
  - `src/data/wasitAssistantKnowledgeBase.ts`: Static permission-scoped KB.
- **Current Gap:** `syncInstitutionalKnowledgeBase` only indexes 3 hardcoded core rules (`core:vat-15`, `core:profession-match`, `core:musaned-procedure`).
- **Target State:** Expand `syncInstitutionalKnowledgeBase` to index dynamic office policies, approved `botLearnedPatterns`, and `aiCustomKbEntries` into a unified searchable index used by both `localQueryEngine` and cloud RAG context.

### 4. Pattern Discovery (Self-Learning & Predictive Intelligence)
- **Existing Assets:**
  - `server/services/wasitSelfLearningEngine.ts`: `runSelfLearningCycle()` across 6 domains (`CUSTOMER`, `EMPLOYEE`, `DELEGATE`, `RECRUITMENT`, `FINANCE`, `LANGUAGE`) writing to `store.botLearnedPatterns` (owner-reviewed).
  - `server/services/wasitPredictiveIntelligence.ts`: `generatePredictiveAlerts()`.
  - `server/services/wasitBotV3Engine.ts`: `finalizeAndEnqueueConversation` & `distillConversationOffline` (`store.botLearningQueue`).
- **Current Gap:** Discovered patterns in `botLearnedPatterns` are displayed in the Control Center but not fed back into `wasitCentralIntelligence` incident scoring or `Knowledge Acquisition`.
- **Target State:** Feed `APPROVED` patterns into Central Intelligence incident prioritization and Knowledge Base indexing.

### 5. Autonomous Operations (Event Backbone, Supervisor & Central Intelligence)
- **Existing Assets:**
  - `server/services/wasitEventEngine.ts`: Durable WAL (`storage/event_journal.jsonl`), outbox processor, causal sorting, dead-letter queue, SHA-256 WAL compaction.
  - `server/services/wasitLivingSupervisor.ts`: 11-worker heartbeat loop with exponential backoff, timeout guards, and maintenance mode.
  - `server/services/wasitCentralIntelligence.ts`: Event-triggered (250ms debounce) + periodic (30s) correlation cycle producing `OperationalIncident` records with `APPROVAL_PENDING` / `RESOLVED` lifecycle.
- **Current Gap:**
  1. `server.ts:114-115` starts both `startWatchdogScheduler()` and `startLivingSupervisor()` (which also runs `watchdog_sweep`), creating duplicate watchdog sweeps.
  2. `wasitEventEngine` uses `defaultLocalTransport` (`LOCAL_ONLY`).
- **Target State:** Consolidate watchdog scheduling exclusively under `wasitLivingSupervisor`, keep `wasitEventEngine` as the single source of truth for domain events, and wire remote HTTP transport only when multi-node sync is introduced.

### 6. Skills Registry & Governed Tool Execution
- **Existing Assets:**
  - `server/services/wasitBotV3Engine.ts`: `distillExternalExecutionToOfflineSkill`, `matchAndRecordOfflineSkill`, `updateBotSkillState` (versioning + rollback in `store.botLearnedSkills`).
  - `server/services/wasitBotTools.ts`: `WASIT_BOT_TOOL_CATALOG` (64 declared tools) + `dispatchWasitBotTool`.
  - `server/ai/toolsEngine.ts`: 15 implemented tools + 4 proposal builders.
  - `server/services/wasitBotWorkflow.ts`: Multi-step durable workflow queue (`store.botWorkflowExecutions`).
- **Current Gaps:**
  1. ~32 of 64 cataloged tools in `WASIT_BOT_TOOL_CATALOG` return `TOOL_NOT_IMPLEMENTED`.
  2. `matchAndRecordOfflineSkill` in `aiRoutes.ts:616-634` never executes `matchedSkill.toolSequence`.
  3. Multi-step `brainPlan` in `aiRoutes.ts:573-588` enqueues a workflow without returning or binding it to the chat response.
- **Target State:**
  - Close the tool implementation gap in `wasitBotTools.ts` (prioritizing read/safe operational tools and L3/L4 proposal-wrapped mutations).
  - Execute `ACTIVE` matched skills deterministically through `executeGovernedBotTool` when permissions & parameters match.

### 7. Engineering Agent (System Diagnostics & Self-Healing)
- **Existing Assets:** None (`NOT IMPLEMENTED`). Observability primitives exist in `getSupervisorHealthSnapshot()` (`wasitLivingSupervisor.ts:316-405`) and `queryBotInternalLog()` (`wasitBotV3Engine.ts:55`).
- **Target State:** Introduce a read-only diagnostic & health-triage agent that consumes `getSupervisorHealthSnapshot()`, `eventDeadLetters`, and `botWorkerHealth` to surface root-cause advisories in the Command Center (strictly non-mutating on source code without human approval).

### 8. Pilot Governance (Safety, RBAC, Approvals & Kill-Switches)
- **Existing Assets:**
  - `server/ai/rbacPolicy.ts` + `evaluateIntentFirewall` (Step-A firewall before any LLM call).
  - `server/ai/approvalEngine.ts` (L3/L4 before/after approval cards).
  - `server/services/wasitCentralIntelligence.ts:36-55`: `getPilotMode()` / `setPilotMode()` (`OBSERVE_ONLY` vs `GOVERNED_AUTONOMOUS`).
  - `store.office.settings.systemFrozen` & `store.botMaintenanceMode`.
- **Current Gap:** `setPilotMode()` has no HTTP endpoint in `server/routes.ts` and no UI toggle in `BotControlCenterPanel.tsx`.
- **Target State:** Expose `GET/POST /api/bot/intelligence/pilot-mode` (Owner-only) and add a Pilot Mode governance switch in `BotControlCenterPanel.tsx` alongside System Freeze and Maintenance Mode.
