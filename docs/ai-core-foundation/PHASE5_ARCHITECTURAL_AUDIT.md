# WASIT ERP — Phase 5: Architectural Audit (Phases 1–4 Forensic Inspection)

## 1. Scope & Methodology
This audit inspects the actual implementation of the WASIT AI Core across `server/services/`, `server/whatsapp/`, `server/middleware/`, `server/store.ts`, and `src/components/ai/BotControlCenterPanel.tsx` after Phases 1–4, plus Phase 5 hardening fixes.

---

## 2. Subsystem-by-Subsystem Audit

### 2.1 Event Engine & WAL (`server/services/wasitEventEngine.ts`)
- **Actual Implementation**: `emitDomainEvent()` scrubs sensitive keys (`SENSITIVE_KEY_PATTERN`), computes a `dedupKey`, appends synchronously (`fs.appendFileSync`) to `storage/event_journal.jsonl` via `appendToEventJournalWal()`, pushes to `store.eventJournal` (capped at `MAX_IN_MEMORY_EVENTS = 5000`), and schedules a 150ms debounced `saveStore()`.
- **Evidence**: `server/services/wasitEventEngine.ts` (L62–63, L285–380).
- **Identified Failure Modes**:
  1. Crash within the 150ms deferred `saveStore()` window leaves the event in WAL but not in `esnad2_state.json`.
  2. Partial/truncated trailing JSON line in `event_journal.jsonl` after an unclean power-off.
  3. **Fixed in Phase 5**: `isDomainAllowedForActor()` (L857–884) previously matched only lowercase domain strings (`"finance"`, `"whatsapp"`), causing uppercase domains emitted by `autoActivityLogger.ts` and `whatsappManager.ts` (`"FINANCE_DEBTS"`, `"WHATSAPP"`) to return `false` for non-Owner actors. Normalized via `String(domain).toLowerCase()`.
  4. **Fixed in Phase 5**: `getEventCoverageMatrix()` previously hardcoded `covered: true`; updated to `covered: domainEvents.length > 0`.
- **Existing Protections**: Synchronous O(1) WAL append before remote sync; `readEventJournalWal()` skips corrupted/truncated trailing lines; `dedupKey` deduplication across `eventJournal` and `eventDeadLetters`.
- **Remaining Limitations**: Once `store.eventJournal` exceeds 5000 events and trims old `SYNCED` events, `reconcileWalWithStore()` can re-hydrate trimmed `SYNCED` events from the unbounded `event_journal.jsonl` file until WAL compaction is added.
- **Recommended Remediation**: Add periodic WAL compaction/rotation for `SYNCED` events older than 30 days.

### 2.2 Event Outbox Processing & Recovery (`wasitEventEngine.ts`)
- **Actual Implementation**: `processEventOutbox(syncTransport = defaultLocalTransport)` uses a single-flight promise mutex (`outboxInFlight`), resets stuck `SYNCING` events to `PENDING`, checks `state.online`, sorts causally (`sortEventsCausally`), and processes retries with exponential backoff up to `maxRetries` (default 5) before moving to `eventDeadLetters`.
- **Evidence**: `server/services/wasitEventEngine.ts` (L143, L397–562, L610–635).
- **Identified Failure Modes**: Concurrent outbox calls, transient transport failures, `SYNCING` interruption on crash, and causal out-of-order delivery.
- **Existing Protections**: Single-flight `outboxInFlight` mutex, `SYNCING -> PENDING` boot & pre-run recovery, `CONFLICT` state tracking, and `DEAD_LETTER` isolation.
- **Remaining Limitations**: Default `defaultLocalTransport` marks events `SYNCED` in-process (`transportMode: "LOCAL_ONLY"`). No remote cloud receiver is configured by default.

### 2.3 Event-Triggered Intelligence, 250ms Batching & 30s Fallback (`wasitCentralIntelligence.ts`, `wasitLivingSupervisor.ts`)
- **Actual Implementation**: `initCentralIntelligenceEventListener()` registers a hook via `registerEventIntelligenceHook()` that debounces `runCentralIntelligenceCycle()` by 250ms, ignoring `OPERATIONAL_INCIDENT_DETECTED` and `PERF_PROBE_EVENT` to prevent loops. `wasitLivingSupervisor.ts` wires this at boot and retains a 30s `central_intelligence_orchestrator` fallback worker.
- **Evidence**: `server/services/wasitCentralIntelligence.ts` (L27–49, L417–718); `server/services/wasitLivingSupervisor.ts` (L265).
- **Identified Failure Modes**: Overlapping intelligence cycles, unbounded loop on incident emission, or missed events if timer is dropped.
- **Existing Protections**: `cycleInFlight` guard, 250ms debounce, loop-prevention filter, 30s supervisor fallback.
- **Remaining Limitations**: Scans `.slice(0, 50)` on `invoices` and `botEmployeeTasks` per cycle for bounded latency.

### 2.4 Operational Incident Lifecycle & Governed Tool Execution (`wasitCentralIntelligence.ts`, `wasitBotEngine.ts`, `wasitBotWorkflow.ts`)
- **Actual Implementation**: `upsertIncident()` deduplicates by `dedupKey`, distinguishes `rootCauseHypothesisAr` from verified `evidence`, and sets `TIER_3` actions to `APPROVAL_PENDING`. `approveIncidentAction()` revalidates `systemFrozen`, `countryScope`, enqueues a workflow, and calls `executeGovernedBotTool()`.
- **Evidence**: `server/services/wasitCentralIntelligence.ts` (L310–410, L720–850); `server/services/wasitBotEngine.ts` (L25–101); `server/services/wasitBotWorkflow.ts` (L265–466).
- **Identified Failure Modes Found & Fixed in Phase 5**:
  1. `approveIncidentAction()` lacked an in-flight lock and state-transition guard, allowing concurrent or post-dismissal/post-resolution execution. **Fixed**: Added `incidentApprovalsInFlight`, status guards (`DISMISSED`, `RESOLVED`, `IN_PROGRESS`), and 7-day approval expiration.
  2. `processPendingWorkflowQueue()` lacked a concurrency mutex. **Fixed**: Added `workflowQueueInFlight`.
  3. `approveAndResumeWorkflowExecution()` did not check `systemFrozen`. **Fixed**: Added `systemFrozen` rejection.
  4. `runWorkflowStepsFromCheckpoint()` had no per-step execution timeout. **Fixed**: Added 30,000ms `Promise.race` timeout.
  5. `cancelWorkflowExecution()` hardcoded `userRole: "OWNER"` in audit logs. **Fixed**: Resolves actual actor role.

### 2.5 WhatsApp Transport & Delivery Lifecycle (`server/whatsapp/whatsappManager.ts`)
- **Actual Implementation**: Enforces opt-out (`isPhoneOptedOut`), quiet hours (`isQuietHoursActive`), rate limiting (`checkWhatsAppRateLimit`), send idempotency (`buildSendIdempotencyKey` + `checkDuplicateSend`), exponential backoff (`sendWithExponentialBackoff`), and receipt updates (`applyWhatsAppDeliveryReceipt`).
- **Evidence**: `server/whatsapp/whatsappManager.ts` (L52–106, L712–890, L1004–1062).
- **Fixed in Phase 5**: `sendWhatsAppMessage()` did not check `store.office.settings.systemFrozen` directly (only `processScheduledWhatsAppMessages` did). Added `systemFrozen` guard to `sendWhatsAppMessage()`.
- **Remaining Limitations**: If a crash occurs *after* `activeSender.sendMessage()` succeeds over the network and *before* `registerSentIdempotency()` + `saveStore()`, an immediate retry could re-send (at-least-once semantics).

### 2.6 Persistence & Concurrency Architecture (`server/store.ts`)
- **Actual Implementation**: Single-process in-memory `stateCache` persisted atomically via temp-file write + `fs.renameSync` to `storage/esnad2_state.json`, paired with append-only `storage/event_journal.jsonl`.
- **Concurrency Verdict**: Safe **only for single-process deployment** where Node's single-threaded event loop + in-memory promise mutexes (`outboxInFlight`, `cycleInFlight`, `incidentApprovalsInFlight`, `workflowQueueInFlight`, `isProcessingScheduledMessages`) serialize async operations.
- **Multi-Instance Limitation**: **Cannot safely support multi-instance horizontal scaling** (would cause split-brain `stateCache`, lost updates on `esnad2_state.json`, and duplicate worker execution).
- **Database Migration Architecture (If Multi-Instance Needed)**: Migrate `store.ts` collections to PostgreSQL with row-level `SELECT ... FOR UPDATE` / advisory locks, transactional outbox table, and Redis/BullMQ for distributed worker leasing. No destructive migration was performed in Phase 5.

