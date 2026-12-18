# WASIT ERP — Phase 5: Failure Injection & Crash Recovery Report

## 1. Adversarial Scenarios Tested
All failure-injection scenarios were executed against the live TypeScript modules in [`scripts/verify-phase5-reliability.ts`](file:///d:/ahmed/wasit-erp-sys-main/scripts/verify-phase5-reliability.ts) and [`scripts/verify-phase2-events.ts`](file:///d:/ahmed/wasit-erp-sys-main/scripts/verify-phase2-events.ts) using mock WhatsApp transport (`setWhatsAppTransportForTesting`).

| # | Failure Scenario | Expected Behavior | Observed Result | Source Verification |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **Crash immediately after WAL append** (before 150ms deferred `saveStore()`) | Event survives in `event_journal.jsonl` and is restored to `PENDING` on boot | **PASS** — `recoverEventJournalOnBoot()` restored the crashed event (`reconciledCount >= 1`) | `verify-phase5-reliability.ts` (Scenario B) |
| 2 | **Truncated / corrupted trailing WAL line** (`{"id":"corrupt-partial"`) | Corrupted trailing line is skipped safely without crashing recovery | **PASS** — Valid preceding WAL records recovered cleanly | `verify-phase5-reliability.ts` (Scenario B) + `verify-phase4-director.ts` (#4) |
| 3 | **Crash during outbox `SYNCING` state** | Interrupted `SYNCING` event resets to `PENDING` on recovery | **PASS** — `status` reset `SYNCING -> PENDING` then `SYNCED` | `verify-phase5-reliability.ts` (Scenario B) + `verify-phase2-events.ts` (#9) |
| 4 | **Duplicate event delivery (`dedupKey` replay)** | Second emission returns existing event without creating duplicate record | **PASS** — `dupEmit.id === crashEvtId` | `verify-phase5-reliability.ts` (Scenario B) + `verify-phase2-events.ts` (#7) |
| 5 | **Concurrent `processEventOutbox()` calls** | Single-flight mutex (`outboxInFlight`) serializes execution | **PASS** — Both callers share single flight; 0 duplicate syncs | `verify-phase5-reliability.ts` (Scenario B) + `verify-phase2-events.ts` (#14) |
| 6 | **Concurrent `approveIncidentAction()` calls** | `incidentApprovalsInFlight` lock + status guard allows 1 execution, rejects 2nd | **PASS** — `Promise.allSettled`: 1 fulfilled, 1 rejected | `verify-phase5-reliability.ts` (Scenario E) |
| 7 | **Concurrent `processPendingWorkflowQueue()` calls** | `workflowQueueInFlight` mutex executes workflow once (`RUNNING` transition count = 1) | **PASS** — `q1 === q2`, `runningTransitions.length === 1` | `verify-phase5-reliability.ts` (Scenario H) |
| 8 | **Transient transport failure & bounded retry -> DLQ** | Exponential backoff up to `maxRetries`, then `DEAD_LETTER` | **PASS** — Verified in `verify-phase2-events.ts` (#10, #11) and `verify-ai-core-foundation.ts` (#5) | `verify-phase2-events.ts`, `verify-ai-core-foundation.ts` |
| 9 | **WhatsApp delivery failure receipt -> recovery** | `FAILED` receipt triggers `CUSTOMER_WHATSAPP` incident; `DELIVERED` resolves it | **PASS** — Incident created on `FAILED`, `RESOLVED` with `verified: true` on `DELIVERED` | `verify-phase5-reliability.ts` (Scenario D) |

## 2. Semantics Guarantee Statement
- **Delivery Semantics**: **At-least-once** delivery with durable `dedupKey` / `idempotencyKey` guards.
- **Honest Boundary**: External network calls (e.g., live Baileys `sendMessage`) are not wrapped in a two-phase distributed commit; if the Node process crashes *after* the remote socket accepts a message and *before* `saveStore()` persists `whatsappIdempotency`, a restart retry could re-send that message.

