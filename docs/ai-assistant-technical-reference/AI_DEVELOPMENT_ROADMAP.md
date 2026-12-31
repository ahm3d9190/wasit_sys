# Prioritized AI Development Roadmap (`AI_DEVELOPMENT_ROADMAP.md`)

1. **Priority 1 — Wire Real WhatsApp Execution & Approval Flow:**
   - Implement explicit handlers in `wasitBotTools.ts` for `send_whatsapp_message`, `send_whatsapp_document`, and `schedule_whatsapp_message` that create an `AiActionProposal` (for human-in-the-loop) or enqueue into `whatsappScheduledMessages` (when pre-authorized by Owner policy), and remove the silent `catch { return { ok: true } }` in `wasitBotTools.ts:503-509`.
   - Update `watchdogService.ts:452-476` so enabled automation rules with `autoSend: true` enqueue into `store.whatsappScheduledMessages` (consumed by `processScheduledWhatsAppMessages()`), while keeping `whatsappFollowupTasks` for manual-only rules.
2. **Priority 2 — Make `processPendingWorkflowQueue()` Actually Execute Steps:**
   - Connect `wasitBotWorkflow.ts:227-241` to `executeGovernedBotTool(step.toolName, step.args, ...)` and add an Owner/Manager approval endpoint (`POST /api/bot/workflows/:id/approve`) that resumes `PENDING_APPROVAL` workflows.
3. **Priority 3 — Expose Curated `WASIT_BOT_TOOL_CATALOG` Tools to Cloud LLM:**
   - Generate `FunctionDeclaration` schemas from `WASIT_BOT_TOOL_CATALOG` in `toolsEngine.ts` (scoped by `actor` RBAC) so Cloud models can invoke the full toolset instead of only 15 legacy tools.
4. **Priority 4 — Unify `wasitMultiModelOrchestrator.ts` with `providerAdapter.ts`:**
   - Route `CUSTOM_MULTI_MODEL` chat calls through the orchestrator with full tool-calling preservation across `FAILOVER`, `SMART_ROLE`, and `CRITIC_VERIFY`.
5. **Priority 5 — WhatsApp Delivery ACKs, Retry Queue & Idempotency Lock:**
   - Add an in-flight lock to `processScheduledWhatsAppMessages()`, retry transient failures with backoff, and listen to Baileys `messages.update` to transition `SENT` -> `DELIVERED` / `READ`.
