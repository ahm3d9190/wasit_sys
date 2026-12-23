# WASIT ERP — Phase 7: Baseline Forensic Revalidation Audit (Post-Phase 6)

## 1. Event Coverage Reconciliation
- **Mutating HTTP Routes Inspected**: **207** `.post/.put/.patch/.delete` routes across `server/routes/*.ts`.
- **HTTP Interceptor**: `server/routes.ts:339-352` intercepts mutating HTTP responses (`2xx` `res.json`) and invokes `autoLogSuccessfulMutation(req, res, body)`.
- **Explicitly Excluded / Non-Emitting HTTP Paths**:
  - `/auth/*` (10 auth/login/password-reset routes — skipped by `routes.ts:351` & `autoActivityLogger.ts:290`).
  - `/telemetry/*`, `/audit-logs/*`, `/bot/events/*` (system/telemetry routes).
  - Unauthenticated public routes (e.g., public candidate intake where `req.auth?.userId` is absent, returning early at `autoActivityLogger.ts:308`).
- **`countryScope` Derivation**: `autoActivityLogger.ts:346-365` derives `countryScope` from `auth.user.delegateCountry`, `reqBody.country/nationality`, `matchedCand?.nationality`, and `matchedReq?.lineItems[].nationality`.
- **Direct AI Tool & Internal Service Emitters**: All 5 mutating handlers in `wasitBotTools.ts` and internal emitters (`wasitBotV3Engine.ts`, `watchdogService.ts`, `executiveReportingService.ts`, `whatsappManager.ts`, `wasitCentralIntelligence.ts`) emit WAL events via `emitDomainEvent()`.

## 2. Offline Multi-Tab Synchronization Gap
- **Actual State**: `src/lib/syncManager.ts` uses an in-memory `activeSyncPromise` mutex (`line 748`). While sufficient within a single tab, **in-memory promises do not coordinate across separate browser tabs**. Two open tabs can simultaneously call `syncNow()`, race on IndexedDB `syncQueue`, or display stale queue snapshots.
- **Phase 7 Remediation**: Add cross-tab locking (`navigator.locks` when available, with a `localStorage` lease fallback) + `BroadcastChannel` / `storage` event notifications for live cross-tab queue reconciliation.

## 3. WAL Compaction & Crash Recovery Verification
- **Actual State**: `compactEventJournalWal()` (`wasitEventEngine.ts`) writes the archive segment -> verifies SHA-256 -> writes `event_wal_checkpoint.json` -> writes `.compact.tmp` -> atomically renames to `event_journal.jsonl`.
- **Phase 7 Remediation**: Add deterministic crash-injection tests for all 6 compaction stages (before archive, during archive write, before checksum, after checkpoint, before atomic rename, after rename) on Windows.

## 4. AI Evaluation Honesty
- **Phase 6 220-Scenario Suite**: Genuinely tested 220 independent records (`70` overdue invoices + `60` paid/future invoices + `50` overdue tasks + `40` completed tasks) across 4 paginated cycles (`366ms`).
- **Honesty Boundary**: Synthetic deterministic tests measure rule/pagination correctness, **not** real-world production accuracy on noisy/malformed/contradictory data. Phase 7 expands this to malformed, contradictory, out-of-order, multi-country, frozen, and unauthorized-actor scenarios.

