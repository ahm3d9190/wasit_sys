# WASIT AI Core — Foundation Implementation Plan (`AI_CORE_FOUNDATION_PLAN.md`)

## 1. Reconciled Runtime Reality
- **Runtime Storage:** Local JSON persistence (`storage/esnad2_state.json`, or `STORAGE_DIR`) via `server/store.ts` (`getStore()` / `saveStore()`). **No PostgreSQL or RLS is used at runtime.** Multi-instance horizontal scaling with shared mutable JSON files is **not safe** without an external database + distributed lock; current deployment is single-process Node/Express.
- **Security Boundary:** Seven-role RBAC + 95 permissions (`src/shared/permissionCatalog.ts`, `server/middleware/auth.ts`), `countryScope` isolation (`matchesActorCountryScope`), field masking (`maskPhones`, `maskFinancials`), and `systemFrozen`.
- **Existing Schedulers (`server.ts:114-115`):** Both `startWatchdogScheduler()` (`watchdogService.ts:325`, 30s) and `startLivingSupervisor()` (`wasitLivingSupervisor.ts:221`, 10s tick) run in the same Node process and both call `processScheduledWhatsAppMessages()`.

## 2. Exact Files to Change (Smallest Safe Vertical Slice)
1. `src/shared/types.ts` — Add optional `deliveryStatus` / `acceptedAt` / `deliveredAt` / `readAt` / `transportMode` / `initiatingEvent` / `responsibleActorId` / `retryCount` fields on `WhatsAppMessageRecord` / `WhatsAppScheduledMessage` and optional `approvedByUserId` / `approvedAt` / `stateHistory` on `BotWorkflowExecution` (100% backward-compatible optional fields).
2. `server/services/wasitBotTools.ts` — Remove silent-success `catch { return { ok: true } }` fallback (`L503-509`), reject unknown/unimplemented tools explicitly (`{ ok: false, errorCode: "TOOL_NOT_IMPLEMENTED" }`), add RBAC-filtered `getAuthoritativeBotToolDeclarations(actor)` helper, and implement governed `send_whatsapp_message` & `schedule_whatsapp_message` routing through the WhatsApp autonomy bridge (mock-capable, approval-aware).
3. `server/services/wasitBotWorkflow.ts` — Repair `processPendingWorkflowQueue()` to resolve `actor` from `wf.userId`, re-check RBAC, execute each step via `executeGovernedBotTool`, handle `TIER_3` `PENDING_APPROVAL` pause + `approveAndResumeWorkflowExecution(workflowId, approverActor)` resume, record `stateHistory`, and detect/recover stuck `RUNNING` workflows.
4. `server/routes.ts` — Add `POST /api/bot/workflows/:id/approve` protected by `requireAuth` + `assertPerm(["office:manage", "requests:manage"])`.
5. `server/whatsapp/whatsappManager.ts` — Introduce injectable `WhatsAppTransport` (`live` Baileys vs `mock` isolated test transport), enforce quiet hours + opt-out + rate limit + idempotency, track `ACCEPTED` vs `DELIVERED` vs `READ` vs `FAILED` states, and add an in-flight lock to `processScheduledWhatsAppMessages()`.
6. `server/services/watchdogService.ts` — Remove duplicate `processScheduledWhatsAppMessages()` call at `L331` so `wasitLivingSupervisor.ts` (`whatsapp_scheduled_dispatcher`) is the single authoritative scheduler for `whatsappScheduledMessages`.

## 3. Existing Services Reused
- `server/ai/rbacPolicy.ts` (`buildAiAuthActor`, `assertAiPerm`, `matchesActorCountryScope`)
- `server/services/wasitBotEngine.ts` (`executeGovernedBotTool`)
- `server/services/wasitBotActionRegistry.ts` (`getBotActionPolicy`)
- `server/services/wasitBotAudit.ts` (`recordBotForensicAudit`)
- `server/whatsapp/whatsappReliability.ts` (`isPhoneOptedOut`, `checkDuplicateSend`, `checkWhatsAppRateLimit`, `sendWithExponentialBackoff`)
- `server/sse.ts` (`broadcastDataChange`) & `src/lib/syncEvents.ts`

## 4. Backward Compatibility, Security & Rollback Plan
- **Backward Compatibility:** All new schema fields in `src/shared/types.ts` are optional; existing `esnad2_state.json` files hydrate cleanly.
- **Security:** Unauthorized tools are never exposed in declarations and re-checked at execution time. Live autonomous WhatsApp sending remains gated behind explicit approval (`TIER_3`) or `office.settings.whatsappEnabled` + quiet hours + opt-out; automated tests run exclusively against the isolated `mock` transport.
- **Rollback:** Each slice is isolated behind additive functions/routes; reverting the 6 touched files restores prior behavior without data migration.

## 5. Verification Strategy
- `npm run lint` (`tsc --noEmit`), `npm run build` (`vite build`)
- `scripts/verify-ai-core-foundation.ts` (new vertical-slice test suite covering tool rejection, RBAC declarations, real workflow execution + approval resume + dead-letter, and mock-transport WhatsApp dispatch lifecycle)
- Existing regression suites: `scripts/verify-living-bot.ts`, `scripts/verify-whatsapp-ops.ts`, `scripts/verify-phase13.ts`.

