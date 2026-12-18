# WASIT ERP — Phase 6: Controlled Pilot Readiness Report

## 1. Pilot Modes
Implemented `BotPilotMode` (`OBSERVE_ONLY`, `RECOMMEND_ONLY`, `APPROVAL_REQUIRED`, `GOVERNED_AUTONOMOUS`) and `dryRun` support in [`server/services/wasitCentralIntelligence.ts`](file:///d:/ahmed/wasit-erp-sys-main/server/services/wasitCentralIntelligence.ts) and [`src/shared/types.ts`](file:///d:/ahmed/wasit-erp-sys-main/src/shared/types.ts):
- `OBSERVE_ONLY`: Detects incidents and records evidence/hypotheses; blocks auto-execution AND blocks `approveIncidentAction`.
- `RECOMMEND_ONLY`: Proposes actions without auto-executing `TIER_1` tasks.
- `APPROVAL_REQUIRED`: Holds all proposed actions for explicit authorized approval.
- `GOVERNED_AUTONOMOUS`: Permits low-risk `TIER_1` internal task creation when not frozen/maintenance; `TIER_3` always requires explicit approval.

## 2. Rollback Procedure
1. Switch `pilotMode` to `OBSERVE_ONLY` via `setPilotMode("OBSERVE_ONLY", ownerActor)` or enable `systemFrozen = true`.
2. Pause background workers via `setSupervisorMaintenanceMode({ enabled: true, ... })`.
3. Review `operationalIncidents`, `botForensicAudit`, and `eventDeadLetters` in the Owner Control Center.

