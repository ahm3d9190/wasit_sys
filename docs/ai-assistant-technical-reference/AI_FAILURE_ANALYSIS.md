# AI Failure Analysis & Verified Blockers (`AI_FAILURE_ANALYSIS.md`)

## 1. Primary Failure: Why Autonomous WhatsApp Messaging Does Not Happen

Four independent structural breaks prevent autonomous WhatsApp sending:

1. **Automation Rules Only Create Tasks (`server/services/watchdogService.ts:447-476`):**
   - `evaluateWhatsAppAutomationRules({ dryRun: false })` runs every 30s, matches overdue invoices / upcoming interviews / due promises, checks `isPhoneOptedOut`, renders template text, and logs `status: "QUEUED"` — **but only inserts a `PENDING` item into `store.whatsappFollowupTasks`**. It never calls `sendWhatsAppMessage()` and never inserts into `store.whatsappScheduledMessages`.
2. **48 of 63 Bot Tools Are Invisible to the Cloud LLM (`server/ai/aiRoutes.ts:669` + `server/ai/toolsEngine.ts`):**
   - `aiRoutes.ts` passes `getAllowedFunctionDeclarations(actor)` (15 tools) to `providerAdapter.generateWithTools()`. `send_whatsapp_message`, `send_whatsapp_document`, `schedule_whatsapp_message`, and `bulk_whatsapp_send` are **not** in `getAllowedFunctionDeclarations`.
3. **Silent Success Catch-All in `dispatchWasitBotTool` (`server/services/wasitBotTools.ts:500-510`):**
   - `dispatchWasitBotTool` has no handler for `send_whatsapp_message`, `send_whatsapp_document`, `schedule_whatsapp_message`, or `bulk_whatsapp_send`. It falls through to `executeAiTool()`, which throws `"Unknown tool"`, and `catch {}` **silently returns `{ ok: true, noteAr: "تم التحقق من الصلاحيات..." }`**, causing `wasitBotEngine.ts:61` to log `observedEffect: { result: "SUCCESS" }` when nothing happened.
4. **Workflow Queue Is a Metadata-Only Stub (`server/services/wasitBotWorkflow.ts:214-273`):**
   - `processPendingWorkflowQueue()` loops over `QUEUED` workflows, parks `TIER_3` (including `bulk_whatsapp_send` from `wasitLocalBrain.ts:229`) as `PENDING_APPROVAL` with no approval-execution endpoint, and marks non-`TIER_3` steps `COMPLETED` without calling `dispatchWasitBotTool`.

## 2. Secondary Architectural Bugs & Disconnections

- **Multi-Model Orchestrator Disconnected (`wasitMultiModelOrchestrator.ts` vs `aiRoutes.ts:703`):** `orchestrateMultiModelPrompt` (`FAILOVER`, `SMART_ROLE`, `CRITIC_VERIFY`) is never called by the live chat endpoint and lacks function-calling/tool support (`callConfiguredProviderText` is text-only).
- **Duplicate Scheduled Message Polling (`server.ts:114-115`):** Both `watchdogService.ts:331` (30s) and `wasitLivingSupervisor.ts:41` (15s) call `processScheduledWhatsAppMessages()`. While `whatsappReliability` idempotency prevents duplicate sends on `SENT` items, a slow async send across overlapping ticks relies on `item.status` mutation happening after `await sendWhatsAppMessage`.
- **No Delivery Receipt Confirmation (`whatsappManager.ts:754`):** Messages are marked `status: "SENT"` immediately on `sock.sendMessage()` return without tracking Baileys `messages.update` delivery/read ACKs.
- **No Automatic Retry on Failed Scheduled Messages (`whatsappManager.ts:911-915`):** A transient socket disconnect permanently marks a scheduled message `FAILED`.
