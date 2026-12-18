# WASIT ERP — Phase 6: Baseline Forensic Audit (Post-Phase 5)

## 1. Purpose
This baseline audit verifies the actual implementation of WASIT ERP's AI Core, Event Engine, Offline Sync, WhatsApp Delivery, WAL Persistence, and Security Governance prior to Phase 6 hardening.

---

## 2. Actual Implementation & Identified Phase 6 Gaps

### 2.1 Event Coverage (`server/services/wasitBotTools.ts`, `server/middleware/autoActivityLogger.ts`)
- **Actual State**: `autoActivityLogger.ts` captures authenticated mutating HTTP routes (`POST`, `PUT`, `PATCH`, `DELETE`) and calls `emitDomainEvent()`. Internal services (`wasitBotV3Engine.ts`, `watchdogService.ts`, `executiveReportingService.ts`, `whatsappManager.ts`, `wasitCentralIntelligence.ts`) also call `emitDomainEvent()`.
- **Confirmed Gaps**:
  1. Four direct mutating tool handlers in `wasitBotTools.ts` (`save_taught_memory`, `toggle_system_freeze`, `add_whatsapp_internal_note`, `schedule_whatsapp_message`) mutate `store` without calling `emitDomainEvent()`.
  2. `autoActivityLogger.ts` only checks `auth.user.delegateCountry` and `reqBody.country` / `reqBody.nationality` for `countryScope`, missing `candObj?.nationality` / `reqObj?.nationality` when an Owner updates a country-scoped candidate or request without repeating `nationality` in the request body.

### 2.2 Offline-First Client Synchronization (`src/lib/offlineDb.ts`, `src/lib/syncManager.ts`, `src/components/ai/SyncCenterDrawer.tsx`)
- **Actual State**: IndexedDB (`esnad2_offline_store_v1`) with `readCache`, `drafts`, and `syncQueue` (with in-memory fallback). `syncManager.ts` replays queued mutations in FIFO order with `Idempotency-Key`, `X-Offline-Queued`, `X-Client-Timestamp`, CSRF refresh via `/api/sync/ping`, `409` -> `CONFLICT`, `4xx` -> `REJECTED`, `5xx` -> `PENDING`.
- **Confirmed Gaps**:
  1. `SyncItemStatus` lacks `DEAD_LETTER` for bounded retry exhaustion on repeated `5xx` failures (items can retry indefinitely).
  2. `OfflineQueueItem` lacks a `correlationId` field for end-to-end tracing into server WAL events.
  3. No cross-tab coordination (`BroadcastChannel` / `storage` listener) to prevent two open tabs from racing on `syncNow()` or showing stale queue snapshots.

### 2.3 WhatsApp Outbound Delivery Idempotency (`server/whatsapp/whatsappManager.ts`)
- **Actual State**: `sendWhatsAppMessage()` checks `isPhoneOptedOut`, `isQuietHoursActive`, `checkDuplicateSend(idemKey)`, and `checkWhatsAppRateLimit`, then calls `sendWithExponentialBackoff(() => activeSender.sendMessage(...))`, and *afterward* persists `WhatsAppMessageRecord` (`deliveryState: "ACCEPTED"`) + `registerSentIdempotency()` + `saveStore()`.
- **Confirmed Gaps**:
  1. No durable pre-send record (`PREPARED` / `SENDING`) is persisted before the network call. A crash after provider acceptance but before `saveStore()` leaves no `SENDING` record for boot reconciliation.
  2. `DELIVERY_UNKNOWN` / `RECONCILIATION_REQUIRED` states and boot recovery (`recoverPendingWhatsAppDeliveriesOnBoot`) do not exist.
  3. `applyWhatsAppDeliveryReceipt()` does not guard against out-of-order receipt downgrades (e.g., `DELIVERED` overwriting `READ`).

### 2.4 WAL Lifecycle Management (`server/services/wasitEventEngine.ts`)
- **Actual State**: `store.eventJournal` is capped in memory (`MAX_IN_MEMORY_EVENTS = 5000`), while `storage/event_journal.jsonl` grows append-only without rotation or compaction.
- **Confirmed Gap**: No crash-safe compaction, segment archival, or checkpointing exists yet for `event_journal.jsonl`.

### 2.5 Central Intelligence Fairness & Pilot Mode (`server/services/wasitCentralIntelligence.ts`)
- **Actual State**: `runCentralIntelligenceCycle()` scans `(store.invoices || []).slice(0, 50)` and `(store.botEmployeeTasks || []).slice(0, 50)`, which can starve records beyond index 50.
- **Confirmed Gaps**:
  1. Starvation risk above 50 active invoices/tasks; needs fair cursor-based pagination.
  2. No explicit `OBSERVE_ONLY` / `RECOMMEND_ONLY` / `APPROVAL_REQUIRED` / `GOVERNED_AUTONOMOUS` pilot mode governance or dry-run execution flag.

