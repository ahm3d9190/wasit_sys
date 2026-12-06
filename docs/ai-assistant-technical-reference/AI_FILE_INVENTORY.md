# Complete AI & WhatsApp File Inventory (`AI_FILE_INVENTORY.md`)

Total identified files: **58** (56 extracted verbatim into `source-map/`, plus 2 large shared files `server/store.ts` and `src/shared/types.ts` documented by exact line ranges).

## 1. Backend AI Core (`server/ai/`)

| File | Responsibility | Key Exports | Callers | Status |
|---|---|---|---|---|
| `server/ai/aiRoutes.ts` | `/api/ai/*` endpoints (threads, messages, proposals, transcribe, usage, settings, KB, engine-config) | `assistantRouter` | `server/routes.ts` | Operational |
| `server/ai/rbacPolicy.ts` | Builds `AiAuthActor`, module/section visibility, `countryScope`, RBAC assertions | `buildAiAuthActor`, `assertAiPerm`, `isSectionPermitted`, `matchesActorCountryScope` | `aiRoutes.ts`, `toolsEngine.ts`, `wasitBotTools.ts` | Operational & Verified |
| `server/ai/securityScrubber.ts` | Masks phones/passports, strips secrets, wraps untrusted data against prompt injection | `scrubSensitiveText`, `sanitizeForLlm`, `wrapUntrustedData`, `computeEntityVersionHash` | `aiRoutes.ts`, `toolsEngine.ts`, `localQueryEngine.ts` | Operational |
| `server/ai/promptRegistry.ts` | Builds system instructions with role, RBAC boundaries, language rules, hydrated context | `buildEsnadSystemInstruction`, `hydrateContextSummary` | `aiRoutes.ts` | Operational |
| `server/ai/providerAdapter.ts` | Cloud LLM tool-calling loop (`Gemini`, `OpenAI`, `OpenRouter`) + audio transcription | `getAiProviderAdapter`, `MODEL_BY_TIER`, `resolveModelForTier` | `aiRoutes.ts`, `whatsappVoiceHandler.ts` | Operational |
| `server/ai/geminiModelResolver.ts` | Resolves/caches working Gemini model fallback chain | `resolveWorkingGeminiModel` | `providerAdapter.ts` | Operational |
| `server/ai/toolsEngine.ts` | Defines 15 `FunctionDeclaration`s + executes 11 read/draft + 4 proposal tools | `getAllowedFunctionDeclarations`, `executeAiTool` | `aiRoutes.ts`, `wasitBotTools.ts` | Operational (15 tools only) |
| `server/ai/approvalEngine.ts` | Executes approved `TIER_2`/`TIER_3` proposals with optimistic version hash check | `executeApprovedProposal`, `rejectProposal` | `aiRoutes.ts` | Operational (4 proposal types only) |
| `server/ai/localQueryEngine.ts` | Deterministic offline Arabic/English assistant + RBAC firewall | `runLocalPermissionScopedAssistant`, `evaluatePreModelFirewall` | `aiRoutes.ts` | Operational |

## 2. Backend Autonomous Bot & Living Services (`server/services/`)

| File | Responsibility | Key Exports | Callers | Status |
|---|---|---|---|---|
| `server/services/wasitLocalBrain.ts` | Arabic intent resolution, entity extraction, multi-step workflow planner | `resolveArabicIntent`, `planOperationalCommand`, `extractEntities` | `aiRoutes.ts`, `wasitBotV3Engine.ts` | Operational |
| `server/services/wasitContextMemory.ts` | 30-min TTL per-employee contextual entity stack & ordinal resolution | `resolveContextualReference`, `updateEmployeeContextSession` | `aiRoutes.ts`, `localQueryEngine.ts` | Operational & Verified |
| `server/services/wasitBotMemory.ts` | 3-layer memory: semantic notes, episodic events, taught synonyms | `saveBotMemoryNote`, `recordEpisodicEvent`, `saveTaughtSynonym` | `wasitBotTools.ts`, `aiRoutes.ts`, `server/routes.ts` | Operational |
| `server/services/wasitBotTools.ts` | 63-tool catalog + `executeDynamicSystemQuery` + `dispatchWasitBotTool` | `WASIT_BOT_TOOL_CATALOG`, `executeDynamicSystemQuery`, `dispatchWasitBotTool` | `wasitBotEngine.ts`, `aiRoutes.ts` | **Partially Broken** (WhatsApp send tools unimplemented, swallowed by catch) |
| `server/services/wasitBotActionRegistry.ts` | Maps tools to `TIER_1`/`TIER_2`/`TIER_3` risk & approval policy | `getBotActionPolicy`, `listRegisteredBotActions` | `wasitBotEngine.ts` | Operational |
| `server/services/wasitBotEngine.ts` | Wraps tool dispatch with risk policy check & forensic audit logging | `executeGovernedBotTool` | `aiRoutes.ts` | Operational |
| `server/services/wasitBotAudit.ts` | Immutable bot forensic audit log with secret redaction | `recordBotForensicAudit`, `queryBotForensicAudit` | `wasitBotEngine.ts`, `wasitBotWorkflow.ts` | Operational & Verified |
| `server/services/wasitBotWorkflow.ts` | Multi-step workflow execution & `botWorkflowExecutions` queue | `executeMultiStepBotWorkflow`, `enqueueBotWorkflow`, `processPendingWorkflowQueue` | `aiRoutes.ts`, `wasitLivingSupervisor.ts`, `server/routes.ts` | **Broken/Stubbed** (Queue marks steps COMPLETED without calling tools) |
| `server/services/wasitLivingSupervisor.ts` | Background worker supervisor (6 workers: watchdog, WA scheduled, workflow queue, learning, learning queue, task escalation, EOD) | `startLivingSupervisor`, `stopLivingSupervisor`, `getSupervisorHealthSnapshot` | `server.ts`, `server/routes.ts` | Operational |
| `server/services/wasitSelfLearningEngine.ts` | Scans store for operational patterns (delays, rejections) with Owner review | `runSelfLearningCycle`, `reviewLearnedPattern` | `wasitLivingSupervisor.ts`, `server/routes.ts` | Operational |
| `server/services/wasitPredictiveIntelligence.ts` | Deterministic SLA, interview & overdue invoice risk alerts | `generatePredictiveAlerts` | `server/routes.ts` (`control-center`) | Operational |
| `server/services/wasitMultiModelOrchestrator.ts` | 6-provider text orchestrator (`FAILOVER`, `SMART_ROLE`, `CRITIC_VERIFY`) + encrypted keys | `orchestrateMultiModelPrompt`, `callConfiguredProviderText`, `updateBotEngineConfig` | `aiRoutes.ts` (`engine-config` only), `verify-living-bot.ts` | **Disconnected from live chat tool loop** |
| `server/services/wasitBotV3Engine.ts` | V3 conversation archival, learning queue, offline skill distillation/rollback, KB sync, internal ledger, employee tasks & escalation, presence | `finalizeAndEnqueueConversation`, `processBotLearningQueue`, `matchAndRecordOfflineSkill`, `createBotEmployeeTask`, `escalateOverdueBotTasks`, `getBotFloatingPresence` | `aiRoutes.ts`, `wasitLivingSupervisor.ts`, `server/routes.ts` | Operational & Verified |
| `server/services/watchdogService.ts` | 24/7 operational watchdog + `evaluateWhatsAppAutomationRules` | `startWatchdogScheduler`, `runWatchdogSweep`, `evaluateWhatsAppAutomationRules` | `server.ts`, `wasitLivingSupervisor.ts`, `whatsappOps.routes.ts` | **Partially Implemented** (Automation only creates tasks, never sends WhatsApp) |
| `server/services/executiveReportingService.ts` | Daily Executive Digest + isolated Employee EOD reports | `generateDailyExecutiveDigest`, `dispatchEndOfDayReports` | `wasitLivingSupervisor.ts`, `office.routes.ts` | Operational & Verified |

## 3. WhatsApp Infrastructure (`server/whatsapp/` & `server/routes/whatsapp*.ts`)

| File | Responsibility | Key Exports | Status |
|---|---|---|---|
| `server/whatsapp/whatsappManager.ts` | Baileys multi-account sessions, QR pairing, `sendWhatsAppMessage`, `processScheduledWhatsAppMessages` | `sendWhatsAppMessage`, `processScheduledWhatsAppMessages`, `connectWhatsAppAccount` | Operational when paired |
| `server/whatsapp/whatsappReliability.ts` | Phone opt-out, SHA-256 send idempotency, sliding-window rate limit, exponential backoff | `isPhoneOptedOut`, `checkDuplicateSend`, `checkWhatsAppRateLimit`, `sendWithExponentialBackoff` | Operational & Verified |
| `server/whatsapp/whatsappIntelligence.ts` | Inbound message intent classification (`PAYMENT_CLAIM`, `INQUIRY`, `OPT_OUT`) | `processInboundWhatsAppIntelligence` | Operational |
| `server/whatsapp/whatsappVoiceHandler.ts` | Transcribes inbound audio notes via Gemini & auto-replies via `sendWhatsAppMessage` | `handleInboundWhatsAppVoiceNote` | Operational (requires `GEMINI_API_KEY` + paired WA) |
| `server/routes/whatsapp.routes.ts` | `/api/whatsapp/*` account pairing, chats, manual send, edit, forward, delete | `registerWhatsAppRoutes` | Operational |
| `server/routes/whatsappOps.routes.ts` | `/api/whatsapp/ops/*` templates, promises, tasks, bulk campaigns, automation rules, scheduled messages | `registerWhatsAppOpsRoutes` | Operational |

## 4. Shared, Frontend AI/WhatsApp & Verification Scripts

- **Shared (`src/shared/`):** `aiTypes.ts`, `arabicNluDictionary.ts`, `permissionCatalog.ts`, `types.ts` (L215–L256, `Bot*`/`WhatsApp*` interfaces).
- **Frontend AI (`src/components/ai/` & `src/hooks/`):** `AiAssistantDrawer.tsx`, `BotControlCenterPanel.tsx`, `BotFloatingLivingWidget.tsx`, `useBotLivingPresence.ts`, `BotEmbeddedWhatsAppPanel.tsx`, `AiApprovalCard.tsx`, `AiRichCards.tsx`, `AiSettingsModal.tsx`, `FloatingAiRobotLauncher.tsx`, `WasitRobotAvatar.tsx`, `src/lib/navFocus.ts` (`PendingOfficialReportDraft`).
- **Frontend WhatsApp (`src/components/whatsapp/`):** `WhatsAppOpsCenter.tsx`, `WhatsAppAutomationPanel.tsx`, `WhatsAppBulkCampaignTab.tsx`, plus supporting tabs.
- **Verification Scripts (`scripts/`):** `verify-living-bot.ts` (14 checks), `verify-whatsapp-ops.ts` (14 checks), `verify-phase13.ts` (10 checks).
