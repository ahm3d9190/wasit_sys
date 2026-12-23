# WASIT ERP — Master Baseline Forensic Audit (Post-Phase 7)

**Audit Date:** 2026-12-03  
**Auditor:** QA, Testing & Reliability Agent (`@qa`)  
**Workspace:** `d:\ahmed\wasit-erp-sys-main`

---

## 1. Executive Summary

An independent forensic audit was performed against [`docs/ai-core-foundation/PHASE7_PRODUCTION_READINESS_REPORT.md`](file:///d:/ahmed/wasit-erp-sys-main/docs/ai-core-foundation/PHASE7_PRODUCTION_READINESS_REPORT.md), the live Phase 7 verification scripts, Phase 6 verification scripts, `server/` scheduler wiring, and the `storage/` directory.

All four executed live baseline checks (`npm run lint` and the three `scripts/verify-phase7-*.ts` suites) **passed with exit code 0**. However, independent inspection uncovered **four concrete forensic gaps** not surfaced in the Phase 7 summary report:

1. **Duplicate Scheduler Execution (`watchdogService.ts` vs `wasitLivingSupervisor.ts`)**: `runWatchdogSweep(false)` and `evaluateWhatsAppAutomationRules({ dryRun: false })` are scheduled by **two separate active timers** in production startup, and `startWatchdogScheduler()` is invoked redundantly in both `server.ts` and `server/routes.ts`.
2. **Test Artifacts & Stale Checkpoint References in `storage/`**: Live `storage/` contains leftover test artifacts from WAL verification runs (`storage/event_journal_archive_1796290191761.jsonl`, `evt-p7-pend-*` in `storage/event_journal.jsonl`, and 6 test-generated segment entries in `storage/event_wal_checkpoint.json` where 5 referenced archive files no longer exist on disk).
3. **Scope & Realism Limits in Phase 7 Tests**:
   - `verify-phase7-ai-adversarial.ts` ("260/260") tests **1 rule** (`fin-overdue` in `runCentralIntelligenceCycle`) over 260 synthetic invoice records, not 260 distinct adversarial AI/RBAC/prompt-injection scenarios.
   - `verify-phase7-offline-multitab.ts` runs in Node with an in-memory `localStorage` polyfill and mocked `globalThis.fetch`, not real browser IndexedDB/multi-tab concurrency.
   - `verify-phase7-wal-crash-recovery.ts` mutates the live `storage/` WAL and checkpoint files directly instead of using an isolated temporary directory.
4. **No Git Repository Detected**: Running `git status` in `d:\ahmed\wasit-erp-sys-main` failed (`fatal: not a git repository`), meaning uncommitted vs committed state cannot be tracked via Git in this workspace.

---

## 2. Live Baseline Execution Results (Observed)

| Check | Command | Observed Result | Exit Code | Notes / Scope |
|---|---|---|---|---|
| TypeScript Lint | `npm run lint` (`tsc --noEmit`) | **PASS** (no errors) | `0` | Clean typecheck across workspace |
| Phase 7 Multi-Tab Offline Sync | `npx tsx scripts/verify-phase7-offline-multitab.ts` | **3/3 PASS** | `0` | Node polyfill (`localStorage` Map + mocked `fetch`) |
| Phase 7 WAL Crash Recovery | `npx tsx scripts/verify-phase7-wal-crash-recovery.ts` | **2/2 PASS** | `0` | Mutates live `storage/event_journal.jsonl` & `event_wal_checkpoint.json` |
| Phase 7 Adversarial AI Eval | `npx tsx scripts/verify-phase7-ai-adversarial.ts` | **260/260 PASS** (`TP=110, TN+Adversarial=150, FP=0`) | `0` | Single-rule (`fin-overdue`) synthetic dataset of 260 invoices |

> **Note on `npm run build` & Phase 6 Suites:** `npm run build` (`vite build`) and `scripts/verify-phase6-*.ts` were **not executed** in this audit turn; Phase 6 scripts were inspected statically (see Section 3).

---

## 3. Static Inspection of `scripts/verify-phase6-*.ts` & `PHASE7_PRODUCTION_READINESS_REPORT.md`

Comparing [`PHASE7_PRODUCTION_READINESS_REPORT.md`](file:///d:/ahmed/wasit-erp-sys-main/docs/ai-core-foundation/PHASE7_PRODUCTION_READINESS_REPORT.md) against the actual test scripts:

| Script | Check Structure (Inspected) | Gaps / Observations |
|---|---|---|
| [`scripts/verify-phase6-ai-evaluation.ts`](file:///d:/ahmed/wasit-erp-sys-main/scripts/verify-phase6-ai-evaluation.ts) | 220 synthetic scenarios (`TP=120`, `FP=0`, `FN=0`, `Duplicates=0`, `Resolution Verification Accuracy=10/10`) | Synthetic in-memory dataset |
| [`scripts/verify-phase6-end-to-end.ts`](file:///d:/ahmed/wasit-erp-sys-main/scripts/verify-phase6-end-to-end.ts) | 4 composite checks (`A`, `B-E & L`, `F`, `G`) | Uses live `storage/` WAL |
| [`scripts/verify-phase6-event-coverage.ts`](file:///d:/ahmed/wasit-erp-sys-main/scripts/verify-phase6-event-coverage.ts) | 3 checks asserting 5 mutating handlers in `BOT_TOOL_HANDLER_CLASSIFICATION` have `emitsDomainEvent=true` | Covers bot tool handlers only |
| [`scripts/verify-phase6-offline-sync.ts`](file:///d:/ahmed/wasit-erp-sys-main/scripts/verify-phase6-offline-sync.ts) | 4 checks (enqueue, `SYNCING` recovery, corrupted queue filtering, 409/403 handling) | Node-mode `OfflineSyncManager` |
| [`scripts/verify-phase6-security.ts`](file:///d:/ahmed/wasit-erp-sys-main/scripts/verify-phase6-security.ts) | 4 checks (owner-only freeze/pilotMode, unprivileged tool block, `OBSERVE_ONLY` block, `systemFrozen` block) | Core governance guards |
| [`scripts/verify-phase6-wal-lifecycle.ts`](file:///d:/ahmed/wasit-erp-sys-main/scripts/verify-phase6-wal-lifecycle.ts) | 3 checks (WAL stats, dry-run compaction, SHA-256 checkpoint compaction) | Leftover archive artifact observed in `storage/` |
| [`scripts/verify-phase6-whatsapp-reliability.ts`](file:///d:/ahmed/wasit-erp-sys-main/scripts/verify-phase6-whatsapp-reliability.ts) | 3 checks (`DELIVERY_UNKNOWN`, boot recovery to `RECONCILIATION_REQUIRED`, monotonic receipt states) | Mocked provider timeout |

---

## 4. Duplicate Services & Scheduler Audit

Inspection of `server/` for `setInterval` and scheduler entrypoints found:

1. **Duplicate Scheduling of `runWatchdogSweep(false)` and `evaluateWhatsAppAutomationRules({ dryRun: false })`:**
   - [`server/services/watchdogService.ts`](file:///d:/ahmed/wasit-erp-sys-main/server/services/watchdogService.ts#L323-L339): `startWatchdogScheduler()` starts `watchdogIntervalHandle` (`SWEEP_MIN_INTERVAL_MS = 5 * 60 * 1000`, i.e., 5 minutes) which calls `runWatchdogSweep(false)` and `evaluateWhatsAppAutomationRules({ dryRun: false })`.
   - [`server/services/wasitLivingSupervisor.ts`](file:///d:/ahmed/wasit-erp-sys-main/server/services/wasitLivingSupervisor.ts#L45-L67): `startLivingSupervisor()` starts `supervisorTimer` (`intervalMs: 60_000` for `watchdog_sweep` calling `runWatchdogSweep(false)`, and `intervalMs: 30_000` for `whatsapp_automation_rules` calling `evaluateWhatsAppAutomationRules({ dryRun: false })`).
   - Both `startWatchdogScheduler()` and `startLivingSupervisor()` are started on boot in [`server.ts`](file:///d:/ahmed/wasit-erp-sys-main/server.ts#L114-L115), and `startWatchdogScheduler()` is also called in [`server/routes.ts`](file:///d:/ahmed/wasit-erp-sys-main/server/routes.ts#L427). (While `startWatchdogScheduler()` has an `if (watchdogIntervalHandle) return;` guard, `watchdogIntervalHandle` and `supervisorTimer` still run concurrently and invoke the same two functions on overlapping schedules.)
   - Note: Scheduled WhatsApp message dispatch (`processScheduledWhatsAppMessages`) is **not** duplicated (`watchdogService.ts:331` explicitly delegates it to `wasitLivingSupervisor`).
2. **Other `setInterval` Timers:**
   - [`server/routes.ts`](file:///d:/ahmed/wasit-erp-sys-main/server/routes.ts#L331-L333): SSE heartbeat (`heartbeatAllClients()`, every 25s) — single instance.

---

## 5. `storage/` Forensics & Test Artifact Findings

Directory listing of `storage/` at audit time:
- `secure_vault/` (dir), `whatsapp_sessions/` (dir), `.runtime_secret` (64 bytes)
- `esnad2_state.json` (11,194,979 bytes)
- `bot_forensic_audit.json` (1,601,119 bytes)
- `bot_memory_notes.json` (5,019 bytes)
- `watchdog_state.json` (3,613 bytes)
- `whatsapp_opt_outs.json` (2 bytes)
- `event_journal.jsonl` (1,791,988 bytes, 2,976 lines)
- `event_journal_archive_1796290191761.jsonl` (547 bytes, 1 line)
- `event_wal_checkpoint.json` (1,498 bytes)

**Concrete Artifacts Found in `storage/`:**
1. **`storage/event_journal_archive_1796290191761.jsonl`**: Contains 1 synthetic test record (`evt-old-pend-p6-wal-1796290114938`) from `verify-phase6-wal-lifecycle.ts`.
2. **`storage/event_journal.jsonl`**: Line 1 contains `evt-p7-pend-p7-wal-crash-1796291106470` appended by `verify-phase7-wal-crash-recovery.ts` (its `finally` block cleans `store.eventJournal` in memory and calls `saveStore()`, but does not strip the appended line from `event_journal.jsonl`). Also contains `PERF_PROBE_EVENT` entries (`perf-p3-*`) and Phase 6 test events (`BOT_MEMORY_TAUGHT`, `WHATSAPP_INTERNAL_NOTE_ADDED`, `WHATSAPP_MESSAGE_SCHEDULED`).
3. **`storage/event_wal_checkpoint.json`**: Records `totalArchivedRecords: 9` across 6 test-run `segments` (`1796288152446`, `1796288707688`, `1796290033945`, `1796290115575`, `1796290191761`, `1796291108222`), 5 of which were deleted from disk by test cleanup while remaining referenced in the checkpoint manifest.

---

## 6. Recommended Remediation Actions

1. **Remove Duplicate Scheduler**: Retire `startWatchdogScheduler()` from `server.ts` / `server/routes.ts` (or make it a no-op / delegate) so `wasitLivingSupervisor` is the single owner of `watchdog_sweep` and `whatsapp_automation_rules`.
2. **Isolate WAL & Store Tests**: Update `verify-phase7-wal-crash-recovery.ts` (and Phase 6 WAL/E2E scripts) to run against an isolated temp `storage/` directory instead of mutating live `storage/`.
3. **Clean `storage/` Test Artifacts**: Remove `storage/event_journal_archive_1796290191761.jsonl`, strip test `evt-p7-pend-*` / `perf-p3-*` entries from `event_journal.jsonl`, and reset `event_wal_checkpoint.json` to match real archive segments.
4. **Expand AI Adversarial Coverage**: Add tests covering prompt injection, RBAC bypass attempts, tool-argument validation, and non-invoice intelligence rules alongside `fin-overdue`.
