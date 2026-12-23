# WASIT AI Core — Foundation Implementation Report (`AI_FOUNDATION_IMPLEMENTATION_REPORT.md`)

## 1. Scope Implemented (Smallest Safe Vertical Slice)
Following `AI_CORE_FOUNDATION_PLAN.md`, the foundation vertical slice was implemented without altering existing RBAC, `countryScope`, 15% VAT, `isProfessionMatch`, `musanedAutoCheck`, or enabling unrestricted live autonomous WhatsApp messaging.

### Modified Files
1. `src/shared/types.ts` — Added backward-compatible optional delivery receipt fields (`deliveryState`, `acceptedAt`, `deliveredAt`, `readAt`, `transportMode`, `initiatingEvent`, `responsibleActorId`) on `WhatsAppMessageRecord`, retry/event fields on `WhatsAppScheduledMessage`, and approval/transition fields (`approvedByUserId`, `approvedAt`, `stateHistory`) on `BotWorkflowExecution`.
2. `server/services/wasitBotTools.ts` — Added `getAuthorizedBotToolsForActor(actor)` for RBAC-filtered tool visibility, implemented governed `send_whatsapp_message` & `schedule_whatsapp_message` handlers, and removed the silent-success `catch` fallback in favor of explicit `TOOL_NOT_IMPLEMENTED` rejection.
3. `server/services/wasitBotEngine.ts` — Updated `executeGovernedBotTool()` to propagate `idempotencyKey` and record `FAILED` in `botForensicAuditLogs` when a tool returns `{ ok: false }`.
4. `server/services/wasitBotWorkflow.ts` — Repaired `processPendingWorkflowQueue()` to resolve real `AiAuthActor`s, execute steps via `executeGovernedBotTool()`, pause `TIER_3` steps at `PENDING_APPROVAL`, recover stuck `RUNNING` workflows, and added `approveAndResumeWorkflowExecution()` for explicit approval resumption.
5. `server/routes.ts` — Added `POST /api/bot/workflows/:id/approve` (`requireAuth` + `assertPerm(["office:manage"])`).
6. `server/whatsapp/whatsappManager.ts` — Added isolated `setWhatsAppTransportForTesting()` mock transport, `isQuietHoursActive()`, `applyWhatsAppDeliveryReceipt()` (`ACCEPTED` -> `DELIVERED` / `READ` / `FAILED`), and an in-flight mutex + retry counter on `processScheduledWhatsAppMessages()`.
7. `server/services/watchdogService.ts` — Removed duplicate `processScheduledWhatsAppMessages()` polling so `wasitLivingSupervisor.ts` (`whatsapp_scheduled_dispatcher`) is the single authoritative scheduler.
8. `tsconfig.json` — Excluded `docs/` extracted reference copies from `tsc --noEmit`.
9. `scripts/verify-ai-core-foundation.ts` — Added 6-point automated vertical-slice test suite using the isolated mock WhatsApp transport.

## 2. Unresolved Blockers & Next Slice Dependencies
- **Live Cloud LLM Schema Exposure:** `toolsEngine.ts` (`getAllowedFunctionDeclarations`) still exposes the legacy 15 declarations to Cloud LLMs; wiring `getAuthorizedBotToolsForActor` into `FunctionDeclaration` generation is the next slice.
- **Automation Rules Auto-Send Toggle:** `watchdogService.ts` (`evaluateWhatsAppAutomationRules`) still creates `whatsappFollowupTasks` only; enabling auto-enqueue into `whatsappScheduledMessages` remains gated until policy UI opt-in is added.
- **Single-Process JSON Persistence:** Runtime storage (`server/store.ts` -> `storage/esnad2_state.json`) is single-process JSON; horizontal multi-instance deployment requires migrating `store.ts` to PostgreSQL + distributed locking.


## 3. Verification Evidence (Observed After Final Edit)
- `npm run lint` (`tsc --noEmit`): **exit code 0**
- `npm run build` (`vite build`): **exit code 0**
- `npx tsx scripts/verify-ai-core-foundation.ts`: **6/6 PASS** (exit code 0) — verified explicit `TOOL_NOT_IMPLEMENTED` rejection + `FAILED` audit, RBAC schema filtering, real `TIER_1` execution, `TIER_3` `PENDING_APPROVAL` -> approval resume via mock WhatsApp transport, `DEAD_LETTER` retry handling, and mock WhatsApp lifecycle (`ACCEPTED` -> `DELIVERED`, idempotency, opt-out, scheduled dispatch).
- `npx tsx scripts/verify-living-bot.ts`: **14/14 PASS** (exit code 0)
- `npx tsx scripts/verify-whatsapp-ops.ts`: **14/14 PASS** (exit code 0)
- `npx tsx scripts/verify-phase13.ts`: **10/10 PASS** (exit code 0)
- `graphify update .`: **exit code 0** (`3354 nodes, 15176 edges, 115 communities`)
