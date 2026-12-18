# WASIT ERP — Phase 5: Production Readiness & Offline/Sync Truthfulness Report

## 1. Offline & Synchronization Truthfulness
To maintain strict architectural honesty:
1. **Server-Local Event Durability**: **Implemented & Verified** — Events append synchronously to `storage/event_journal.jsonl` (WAL) before deferred `esnad2_state.json` save, with boot recovery (`recoverEventJournalOnBoot()`).
2. **Browser / Device Offline Persistence**: **Implemented on Client** — IndexedDB queue (`src/lib/offlineDb.ts`) + sync manager (`src/lib/syncManager.ts`) + `SyncCenterDrawer.tsx` operate independently on the browser and replay into server API endpoints when online.
3. **Remote Cloud Synchronization**: **Not Configured by Default (`LOCAL_ONLY`)** — `EventSyncState.transportMode` accurately reports `"LOCAL_ONLY"` when using `defaultLocalTransport`. There is no active remote HTTP cloud receiver configured in this repository; `"REMOTE_HTTP"` is only set if an external `EventSyncTransport` adapter is supplied.
4. **Multi-Instance Synchronization**: **Not Supported** — The runtime uses single-process JSON (`storage/esnad2_state.json`) + local WAL (`storage/event_journal.jsonl`) + in-memory promise mutexes. Horizontal scaling across multiple Node instances requires migrating to PostgreSQL + Redis/BullMQ.

---

## 2. Production Observability
`getSupervisorHealthSnapshot()` in [`server/services/wasitLivingSupervisor.ts`](file:///d:/ahmed/wasit-erp-sys-main/server/services/wasitLivingSupervisor.ts) and the Owner-only [`BotControlCenterPanel.tsx`](file:///d:/ahmed/wasit-erp-sys-main/src/components/ai/BotControlCenterPanel.tsx) now expose:
- WAL health (`exists`, `sizeBytes`)
- Outbox backlog (`PENDING` + `SYNCING`), failed/conflict events, and dead-letter queue count
- Transport mode (`LOCAL_ONLY` / `REMOTE_HTTP`) and `lastReconcileAt`
- Intelligence cycle latency (`intelligenceCycleLatencyMs`, `intelligenceLastCycleAt`) and active incident backlog
- WhatsApp delivery health (`deliveredOrRead / totalOutbound`, `failed`)
- Persistence mode (`SINGLE_PROCESS_JSON_PLUS_WAL`)

---

## 3. Production Deployment Verdict
**Verdict: CONDITIONALLY SAFE FOR SINGLE-PROCESS PRODUCTION DEPLOYMENT**

### Conditions & Boundaries
1. **Single-Process Only**: Deploy as a single Node.js process (`pm2` fork mode / single container) with persistent disk for `storage/`. Do **not** run multiple processes against the same `esnad2_state.json` file.
2. **Local Sync Honesty**: Operate with `transportMode: "LOCAL_ONLY"` until a verified remote HTTP receiver is implemented and tested.
3. **Known Residual Gaps**:
   - Direct internal AI tool mutations in `wasitBotTools.ts` (`15/18 = 83.3%` surface coverage) are audited in `botForensicAudit` but do not emit WAL domain events unless invoked via HTTP or dedicated service emitters.
   - `store.eventJournal` trims `SYNCED` entries above `MAX_IN_MEMORY_EVENTS = 5000`, while `event_journal.jsonl` grows append-only until WAL compaction is added.

