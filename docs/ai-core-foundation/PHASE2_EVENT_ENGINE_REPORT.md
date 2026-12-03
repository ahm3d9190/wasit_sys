# WASIT ERP — Phase 2: Offline-First Event Engine & Universal System Monitoring Report

## 1. Exact Files Changed / Added
- `src/shared/types.ts` — Added `WasitEventDomain`, `WasitDomainEventStatus`, `WasitDomainEvent`, `EventCorrelationAlert`, `EventSyncState`, `EventCoverageDomainEntry`, and `SyncControlCenterSnapshot`.
- `server/store.ts` — Added `eventJournal`, `eventDeadLetters`, `correlatedRisks`, `eventSyncState` to `DatabaseState` + `createDefaultEventSyncState()` + `getActiveStorageDir()`.
- `server/services/wasitEventEngine.ts` — Core durable Write-Ahead Log (`event_journal.jsonl`), `emitDomainEvent()`, `processEventOutbox()`, `recoverEventJournalOnBoot()`, `reconcileEventJournal()`, `correlateOperationalEvents()`, `setConnectivityMode()`, `getSyncControlCenterSnapshot()` (domain RBAC + `countryScope` gated), and `getEventCoverageMatrix()`.
- `server/middleware/autoActivityLogger.ts` — Hooked successful HTTP mutations across all 10 ERP domains to `emitDomainEvent()`.
- `server/whatsapp/whatsappManager.ts` — Emits `WHATSAPP_MESSAGE_SENT`, `WHATSAPP_DELIVERY_UPDATED`, and `WHATSAPP_INBOUND_RECEIVED`.
- `server/services/wasitLivingSupervisor.ts` — Registered `event_outbox_processor` (15s) and `event_reconciliation_worker` (60s) + boot WAL recovery.
- `server/routes.ts` — Added RBAC-protected `/bot/sync-center`, `/bot/events/sync`, `/bot/events/reconcile`, `/bot/events/connectivity`, and `/bot/events/coverage`.
- `src/components/ai/BotControlCenterPanel.tsx` — Added live **مركز المزامنة والأحداث** tab backed by `/api/bot/sync-center`.
- `scripts/verify-phase2-events.ts` — Automated 20-point failure, offline, restart, concurrency, and RBAC test suite.
- `docs/ai-core-foundation/EVENT_COVERAGE_AUDIT.json` & `EVENT_COVERAGE_AUDIT.md`.

## 2. Event Architecture Diagram

```mermaid
flowchart LR
    HTTP["Express Mutating Routes"] --> AutoLog["autoActivityLogger.ts"]
    WA["whatsappManager.ts"] --> Emit["emitDomainEvent()"]
    AutoLog --> Emit
    Emit --> Scrub["scrubEventPayload() + systemFrozen + dedupKey"]
    Scrub --> WAL[("storage/event_journal.jsonl (Durable WAL)")]
    Scrub --> Store[("server/store.ts (eventJournal)")]
    Store --> Corr["correlateOperationalEvents() -> correlatedRisks"]
    Sup["wasitLivingSupervisor.ts (15s/60s)"] --> Outbox["processEventOutbox()"]
    Sup --> Recon["reconcileEventJournal()"]
    Outbox -->|"Online"| Sync["Sync Transport -> SYNCED / CONFLICT / FAILED -> DEAD_LETTER"]
    Outbox -->|"Offline"| Skip["Skipped (Retained in WAL & PENDING)"]
    UI["BotControlCenterPanel (Sync Center Tab)"] -->|"GET /api/bot/sync-center"| RBAC["Domain RBAC + countryScope Filter"]
```

## 3. Storage & Durability Decisions
- Runtime storage remains single-process JSON (`storage/esnad2_state.json`) with atomic temp-file + rename (`saveStore()`).
- Events are appended synchronously to `storage/event_journal.jsonl` **before** any remote sync attempt (`emitDomainEvent()`), and `recoverEventJournalOnBoot()` replays un-synced WAL entries on startup and recovers interrupted `SYNCING` entries back to `PENDING`.
- **Single-process boundary:** Because JSON files do not provide cross-process distributed locking, multi-instance horizontal scaling is explicitly not claimed until migrated to PostgreSQL.

## 4. Module-by-Module Event Coverage
See [EVENT_COVERAGE_AUDIT.md](./EVENT_COVERAGE_AUDIT.md) and [EVENT_COVERAGE_AUDIT.json](./EVENT_COVERAGE_AUDIT.json) covering all 10 ERP domains (`employees`, `candidates`, `customers`, `requests`, `finance`, `payments`, `whatsapp`, `documents`, `approvals`, `system_health`).

## 5. Offline Recovery & Sync Lifecycle Demonstration (Verified in `scripts/verify-phase2-events.ts`)
- Disconnecting (`setConnectivityMode(false)`) halts remote outbox sync (`reason: "OFFLINE"`) while continuing local WAL persistence, causal chaining (`causationId`), and offline risk correlation without Cloud AI.
- Simulated restart (`recoverEventJournalOnBoot`) replays missing in-memory pending events from `event_journal.jsonl`.
- Reconnecting (`setConnectivityMode(true)`) resumes `processEventOutbox()` in causal order, enforces `dedupKey` idempotency, recovers `SYNCING` entries, retries `FAILED` entries with backoff, routes exhausted retries to `DEAD_LETTER`, and records `CONFLICT` on version mismatch.

## 6. Test Names & Exact Verification Results (After Final Edit)
- `npm run lint` (`tsc --noEmit`): **exit code 0**
- `npm run build` (`vite build`): **exit code 0**
- `npx tsx scripts/verify-phase2-events.ts`: **20/20 PASS** (exit code 0)
- `npx tsx scripts/verify-ai-core-foundation.ts`: **6/6 PASS** (exit code 0)
- `npx tsx scripts/verify-living-bot.ts`: **14/14 PASS** (exit code 0)
- `npx tsx scripts/verify-whatsapp-ops.ts`: **14/14 PASS** (exit code 0)
- `npx tsx scripts/verify-phase13.ts`: **10/10 PASS** (exit code 0)
- `graphify update .`: **exit code 0** (`3409 nodes, 15386 edges, 98 communities`)

## 7. Known Limitations, Remaining Risks & Next Phase
- **Known Limitations:** Remote sync defaults to `defaultLocalTransport` until a dedicated cloud event sink is configured; non-HTTP internal mutations must call `emitDomainEvent()` explicitly.
- **Remaining Risks:** Single-process JSON persistence (`esnad2_state.json` + `event_journal.jsonl`) is not safe for multi-node active-active scaling.
- **Recommended Next Phase (Phase 3):** Wire `getAuthorizedBotToolsForActor` into Cloud LLM `FunctionDeclaration`s, unify `wasitMultiModelOrchestrator` with tool calling, and add policy-gated `autoSend` toggle for WhatsApp automation rules.

