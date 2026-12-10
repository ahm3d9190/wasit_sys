# Phase 4 Pre-Implementation Gap Report (`PHASE4_GAP_REPORT.md`)

**Validation Date:** 2026-12-03  
**Inspected:** `wasitEventEngine.ts`, `wasitCentralIntelligence.ts`, `wasitLivingSupervisor.ts`, `wasitBotWorkflow.ts`, `wasitBotTools.ts`, `wasitBotEngine.ts`, `whatsappManager.ts`, `store.ts`, `autoActivityLogger.ts`, `BotControlCenterPanel.tsx`, and Phase 2/3 verification suites.

## Verified Findings & Gaps Before Phase 4 Implementation

| Area | Current Verified State | Phase 4 Hardening Action |
|---|---|---|
| **Event-Triggered Intelligence** | `runCentralIntelligenceCycle()` only runs on 30s `wasitLivingSupervisor` tick or manual HTTP call. | Add `registerEventIntelligenceHook()` in `wasitEventEngine.ts` + debounced `scheduleEventTriggeredIntelligence()` in `wasitCentralIntelligence.ts` (keeping 30s supervisor tick as fallback). |
| **Internal Service Event Emitters** | HTTP routes (`autoActivityLogger.ts`) & `whatsappManager.ts` emit events; `wasitBotV3Engine.ts` (tasks/escalations), `watchdogService.ts` (automation tasks), and `executiveReportingService.ts` (EOD) do not. | Emit verified domain events from those 3 internal services on state transitions. |
| **Incident Completeness** | `OperationalIncident` lacks `category`, `rootCauseHypothesis` (separate from verified `evidence`), `verificationResult`, and `escalationLevel`. | Add those fields to `OperationalIncident` in `src/shared/types.ts` and populate/verify them in `wasitCentralIntelligence.ts`. |
| **Domain Supervision Coverage** | `runCentralIntelligenceCycle()` covers Recruitment+Docs, Overdue Invoices+Promises, and Sync Anomalies, but not Overdue/Unassigned Employee Tasks or Unanswered/Failed WhatsApp Conversations. | Add Employee Task Coordination & WhatsApp/Customer supervision rules (without inventing fake employee productivity scores). |
| **Cloud Sync Honesty** | `defaultLocalTransport` is local-only; `EventSyncState` does not explicitly expose `transportMode: "LOCAL_ONLY"`. | Expose `transportMode: "LOCAL_ONLY"` explicitly in `EventSyncState` and UI so local acknowledgment is never mistaken for remote cloud sync. |
| **Browser Offline Support** | Already implemented in `src/lib/offlineDb.ts`, `src/lib/syncManager.ts`, and `SyncCenterDrawer.tsx`; server-side WAL is in `storage/event_journal.jsonl`. | Document both layers clearly; single-process JSON storage boundary remains explicitly non-multi-instance. |

