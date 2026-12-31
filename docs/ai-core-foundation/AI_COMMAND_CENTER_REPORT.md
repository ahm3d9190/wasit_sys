# AI Command Center Report (WASIT ERP)

## 1. Executive Summary
The WASIT ERP AI Command Center (`GET /api/bot/control-center`) and Pilot Mode Governance (`GET /api/bot/pilot-mode`, `POST /api/bot/pilot-mode`) provide a unified, RBAC-governed operational control plane for monitoring background workers, cross-module operational incidents, universal awareness snapshots, learned patterns, and forensic audit trails.

## 2. Endpoints & Governance
Exposed in both `server/routes.ts` (mounted at `/api`) and `server/ai/aiRoutes.ts` (mounted at `/api/ai` and `/api/assistant`):

| Endpoint | Method | Access Control | Purpose |
| --- | --- | --- | --- |
| `/api/bot/pilot-mode` | `GET` | **Owner-only** (`isOwner === true`, 403 otherwise) | Returns current `pilotMode` via `getPilotMode()`. |
| `/api/bot/pilot-mode` | `POST` | **Owner-only** (`isOwner === true`, 403 otherwise) | Validates `mode` via Zod (`OBSERVE_ONLY \| RECOMMEND_ONLY \| APPROVAL_REQUIRED \| GOVERNED_AUTONOMOUS`), calls `setPilotMode()`, and records a `TIER_3` forensic audit entry. |
| `/api/bot/control-center` | `GET` | `office:manage` (or Owner) + `countryScope` & domain filtering | Returns real Command Center telemetry: `pilotMode`, `supervisor` (including `supervisor.observability`), `incidents`, `awareness`, `learnedPatterns`, `forensicAudit`, plus digest, workflows, memory, and tasks. |

## 3. Command Center Data Model
- **`pilotMode`**: Current graduated autonomy mode (`OBSERVE_ONLY`, `RECOMMEND_ONLY`, `APPROVAL_REQUIRED`, `GOVERNED_AUTONOMOUS`).
- **`supervisor.observability`**: Live telemetry from `getSupervisorHealthSnapshot()` in `server/services/wasitLivingSupervisor.ts`, including `walHealth` (`exists`, `sizeBytes`, `archiveSegments`), `outboxBacklog`, `failedEvents`, `deadLetterEvents`, `transportMode`, `lastReconcileAt`, `intelligenceCycleLatencyMs`, `intelligenceLastCycleAt`, `incidentBacklog`, `approvalBacklog`, `whatsappHealth`, `persistence`, and `actionableAlerts`.
- **`incidents` & `awareness`**: Returned from `getExecutiveIntelligenceOverview(actor)` in `server/services/wasitCentralIntelligence.ts`, filtered by `isDomainAllowedForActor` and `isItemInActorScope` (`countryScope` isolation).
- **`learnedPatterns`**: Returned from `listLearnedPatterns()` in `server/services/wasitSelfLearningEngine.ts`.
- **`forensicAudit`**: Returned from `queryBotForensicAudit({ limit: 50 })` in `server/services/wasitBotAudit.ts` (secrets redacted).

## 4. Verification
- `npx tsx scripts/verify-phase5-reliability.ts`: **9/9 scenarios PASSED**.
- `npx tsx scripts/verify-phase6-end-to-end.ts`: **5/5 acceptance groups (Scenarios A–N) PASSED**.
- `npm run lint` (`tsc --noEmit`): 0 TypeScript errors in `server/routes.ts`, `server/ai/aiRoutes.ts`, `server/services/wasitCentralIntelligence.ts`, `server/services/wasitLivingSupervisor.ts`, `server/services/watchdogService.ts`, and `server.ts`.
