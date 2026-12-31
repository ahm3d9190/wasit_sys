# WASIT ERP — Phase 6: WAL Lifecycle Management Report

## 1. Implementation
Implemented in [`server/services/wasitEventEngine.ts`](file:///d:/ahmed/wasit-erp-sys-main/server/services/wasitEventEngine.ts):
- `getWalLifecycleStats()`: Reports active WAL file size, record count, in-memory journal count, unsynced count, dead-letter count, and checkpoint metadata (`event_wal_checkpoint.json`).
- `compactEventJournalWal({ dryRun, retentionDays, maxRetainedSynced })`:
  - Supports `dryRun: true` without mutating disk state.
  - Strictly retains all unsynchronized (`PENDING`, `SYNCING`, `FAILED`, `CONFLICT`) events and all `DEAD_LETTER` events.
  - Archives only `SYNCED` events older than `retentionDays` (default 30) and beyond `maxRetainedSynced` (default 1000) into `event_journal_archive_<timestamp>.jsonl`.
  - Verifies archive segment integrity (JSON parse + line count + SHA-256) and updates `event_wal_checkpoint.json` **before** atomically replacing `event_journal.jsonl` via temp-file rename.
  - Cleans up stale `.compact.tmp` files left by interrupted runs.
- `verifyWalArchiveSegment(segmentPath, expectedSha256)`: Verifies segment existence, SHA-256 checksum, and JSONL validity.

## 2. Verification Results
Verified in [`scripts/verify-phase6-wal-lifecycle.ts`](file:///d:/ahmed/wasit-erp-sys-main/scripts/verify-phase6-wal-lifecycle.ts): **4/4 PASS** (stats, dry-run, compaction + SHA-256 checkpoint + PENDING preservation + idempotency, interrupted `.compact.tmp` cleanup + corrupted archive detection).

