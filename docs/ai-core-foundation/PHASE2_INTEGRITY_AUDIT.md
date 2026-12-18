# Phase 2 Integrity Audit — Verified Gap Report (`PHASE2_INTEGRITY_AUDIT.md`)

**Audit Date:** 2026-12-02  
**Inspected Files:** `wasitEventEngine.ts`, `autoActivityLogger.ts`, `store.ts`, `wasitLivingSupervisor.ts`, `EVENT_COVERAGE_AUDIT.json`, `EVENT_COVERAGE_AUDIT.md`, `PHASE2_EVENT_ENGINE_REPORT.md`, `verify-phase2-events.ts`.

| # | Audit Question | Verified Reality |
|---|---|---|
| 1 | **Does every important business mutation produce an event?** | **Partial.** HTTP mutations through Express (`autoActivityLogger.ts`) and `whatsappManager.ts` emit `WasitDomainEvent`s. Direct internal service mutations bypassing Express do not emit unless they explicitly call `emitDomainEvent()`. |
| 2 | **Are internal service ops, scheduled jobs, workers, imports & message-processing covered?** | **Partial.** `whatsappManager.ts` emits on send/delivery/inbound; background workers (`watchdogService`, `wasitBotV3Engine`, `executiveReportingService`) did not all emit domain events for internal escalations/dispatches. |
| 3 | **Can an event be lost between business mutation and journal persistence?** | **Yes (narrow window).** `autoActivityLogger.ts` emits on `res.on("finish")`, so a hard process crash between `saveStore()` in a route handler and `finish` can drop the event; `appendToEventJournalWal` also swallows FS errors with `console.error`. |
| 4 | **Is JSONL concurrent append safe?** | **Single-process only.** Within one Node process, `fs.appendFileSync` is synchronous on the event loop (safe). Across multiple OS processes, there is no file lock. |
| 5 | **Can an incomplete final journal record be recovered?** | **Yes (safely skipped).** `readEventJournalWal()` wraps `JSON.parse` in `try/catch` (`wasitEventEngine.ts:220-227`), preserving all complete prior records while ignoring a truncated trailing line. |
| 6 | **Does recovery prevent duplicate business actions?** | **Yes.** `emitDomainEvent` deduplicates via `dedupKey` across `eventJournal` and `eventDeadLetters`; WhatsApp sends use `whatsappReliability` idempotency; workflows use `idempotencyKey`. |
| 7 | **Is `defaultLocalTransport` actually local-only?** | **Yes.** `wasitEventEngine.ts` `defaultLocalTransport` returns `{ ok: true }` locally without external network calls. |
| 8 | **Is there a real external synchronization receiver?** | **No.** `processEventOutbox` supports an injectable `EventSyncTransport`, but no remote HTTP event sink is configured in production yet. |
| 9 | **Is offline support server-side only, or does it include employee browsers/devices?** | **Both exist separately.** Server-side offline WAL/outbox lives in `wasitEventEngine.ts`; browser-side offline mutation queuing lives in `src/lib/offlineDb.ts` + `src/lib/syncManager.ts` + `SyncCenterDrawer.tsx`. |
| 10 | **Are background workers truly independent of the assistant UI?** | **Yes.** `startLivingSupervisor()` and `startWatchdogScheduler()` start in `server.ts:114-115` with zero UI dependency. |

