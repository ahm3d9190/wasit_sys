# WASIT AI Assistant — Master Reverse-Engineering Report (`AI_ASSISTANT_MASTER_REPORT.md`)

## 1. Executive Answers to the 12 Core Questions

1. **What exactly is the current WASIT AI Assistant?**  
   A dual-generation hybrid operations system: a governed 15-tool Cloud/Local assistant (`server/ai/*`) layered alongside a V3 autonomous bot framework (`server/services/wasit*.ts`, `watchdogService.ts`) backed by JSON persistence (`server/store.ts`) and Baileys WhatsApp (`server/whatsapp/*`).
2. **What can it actually do today?**  
   Answer RBAC- and `countryScope`-scoped queries in Arabic/English (`OFFLINE_LOCAL` or `Gemini`/`OpenAI`/`OpenRouter`), resolve ordinal references (`wasitContextMemory.ts`), draft WhatsApp/Email text, propose 4 mutating ERP actions via `approvalEngine.ts`, run 24/7 watchdog scans, manage employee tasks/escalations, transcribe inbound WhatsApp voice notes, and dispatch manually created/scheduled WhatsApp messages.
3. **What is implemented but not operational?**  
   (a) Autonomous WhatsApp sending from AI tools & automation rules; (b) `wasitMultiModelOrchestrator.ts` (`FAILOVER`, `SMART_ROLE`, `CRITIC_VERIFY`) in live chat; (c) `processPendingWorkflowQueue()` actual tool execution; (d) 48 of 63 cataloged tools in `WASIT_BOT_TOOL_CATALOG` for Cloud LLMs.
4. **What does it still depend on?**  
   `server/store.ts` JSON storage, paired Baileys WhatsApp sessions (`whatsappAccounts`), optional cloud API keys (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY`, etc.), and `startWatchdogScheduler()` + `startLivingSupervisor()` in `server.ts`.
5. **How does it make decisions?**  
   In `aiRoutes.ts`, `evaluatePreModelFirewall()` checks RBAC first, `wasitContextMemory` resolves pronouns/ordinals, `wasitLocalBrain` classifies Arabic intent (`arabicNluDictionary.ts`) and plans steps, and then either `localQueryEngine.ts` (deterministic) or `providerAdapter.ts` (Cloud LLM with 15 tools) generates the response.
6. **How does it execute actions?**  
   Read/query tools execute synchronously (`toolsEngine.ts` + `wasitBotTools.ts` `query_system_data`). The 4 supported mutations create `AiActionProposal` cards executed on user click via `POST /api/ai/proposals/:id/approve` (`approvalEngine.ts`).
7. **How does it use memory?**  
   3 layers: 30-min in-memory per-user/thread context (`wasitContextMemory.ts`), persisted semantic notes + episodic outcomes + taught synonyms (`wasitBotMemory.ts`), and custom/indexed KB (`wasitBotV3Engine.ts`).
8. **How does it learn?**  
   `wasitSelfLearningEngine.ts` mines operational patterns every 15m for Owner approval; `wasitBotV3Engine.ts` enqueues archived chats into `botLearningQueue` and distills offline skills every 20s with versioned rollback.
9. **How does it interact with WhatsApp?**  
   Manual UI routes, scheduled queue (`processScheduledWhatsAppMessages`), and inbound voice note auto-replies call `sendWhatsAppMessage()` (`whatsappManager.ts`). AI chat only drafts text (`draft_customer_message`) or adds internal notes (`add_whatsapp_internal_note`).
10. **Why does autonomous WhatsApp messaging fail or remain unverified?**  
    Four exact breaks: (1) `watchdogService.ts:452-476` only creates `whatsappFollowupTasks`, never sends/schedules WhatsApp; (2) `toolsEngine.ts` doesn't expose `send_whatsapp_*` to the LLM; (3) `wasitBotTools.ts:500-510` has no WhatsApp send handlers and silently catches errors returning `{ ok: true }`; (4) `wasitBotWorkflow.ts:214-273` marks queued steps `COMPLETED` without executing tools.
11. **What are the most important architectural weaknesses?**  
    Split registries (63 cataloged vs 15 exposed), silent error-swallowing fallback in `wasitBotTools.ts:503`, stubbed workflow queue execution, disconnected multi-model orchestrator, and lack of Baileys delivery ACK tracking.
12. **What should be developed next, and in what order?**  
    (1) Wire WhatsApp send/schedule handlers + automation-to-scheduled-queue bridge; (2) Wire `processPendingWorkflowQueue()` to `executeGovernedBotTool` + approval endpoint; (3) Expose full RBAC-filtered tool schemas to Cloud LLM; (4) Connect `wasitMultiModelOrchestrator` with tool-calling support; (5) Add WhatsApp delivery ACKs & retry logic.

---

## 2. Feature Maturity Matrix

| Feature / Subsystem | Classification | Evidence |
|---|---|---|
| RBAC Firewall, `countryScope`, Secret Scrubbing | **Operational and verified** | `rbacPolicy.ts`, `securityScrubber.ts`, `verify-living-bot.ts` |
| Offline Arabic NLU & `localQueryEngine.ts` | **Operational and verified** | `wasitLocalBrain.ts`, `arabicNluDictionary.ts`, `verify-living-bot.ts` |
| 15 Core LLM Tools & 4 `approvalEngine` Proposals | **Operational and verified** | `toolsEngine.ts`, `approvalEngine.ts`, `aiRoutes.ts` |
| Context, Semantic, Episodic & Synonym Memory | **Operational and verified** | `wasitContextMemory.ts`, `wasitBotMemory.ts` |
| V3 Employee Tasks, Escalation & Floating Widget | **Operational and verified** | `wasitBotV3Engine.ts`, `BotFloatingLivingWidget.tsx`, `verify-living-bot.ts` |
| Manual & Scheduled WhatsApp Dispatch (`whatsappManager`) | **Operational when paired** | `whatsappManager.ts:625,878`, `verify-whatsapp-ops.ts` |
| Inbound WhatsApp Voice Auto-Reply | **Implemented but unverified** | `whatsappVoiceHandler.ts`, `whatsappManager.ts:486` (needs live Baileys + Gemini) |
| `wasitMultiModelOrchestrator` (`FAILOVER`/`SMART_ROLE`/`CRITIC_VERIFY`) | **Disconnected** | `wasitMultiModelOrchestrator.ts` (never called by `aiRoutes.ts` chat) |
| `evaluateWhatsAppAutomationRules` Auto-Sending | **Partially implemented** | `watchdogService.ts:452-476` (creates tasks only, never sends WA) |
| `processPendingWorkflowQueue` Autonomous Execution | **Broken** | `wasitBotWorkflow.ts:214-273` (marks `COMPLETED` without tool execution) |
| `send_whatsapp_message` / `bulk_whatsapp_send` via Bot Tools | **Broken / Missing** | `wasitBotTools.ts:500-510` (no handler; silent `ok: true` catch-all) |
