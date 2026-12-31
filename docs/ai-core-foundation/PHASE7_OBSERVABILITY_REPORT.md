# WASIT ERP — Phase 7: Production Observability Report

## 1. Owner Control Center Metrics & Actionable Alerts
Implemented in [`server/services/wasitLivingSupervisor.ts`](file:///d:/ahmed/wasit-erp-sys-main/server/services/wasitLivingSupervisor.ts) (`getSupervisorHealthSnapshot()`) and rendered in [`src/components/ai/BotControlCenterPanel.tsx`](file:///d:/ahmed/wasit-erp-sys-main/src/components/ai/BotControlCenterPanel.tsx):
1. **Event Processing & Sync**: `outboxBacklog`, `failedEvents`, `deadLetterEvents`, `transportMode`, `lastReconcileAt`.
2. **WAL & Storage Health**: `walHealth.exists`, `walHealth.sizeBytes`, `walHealth.archiveSegments`, `persistence.mode`, `persistence.stateSizeBytes`.
3. **Intelligence & Approvals**: `intelligenceCycleLatencyMs`, `intelligenceLastCycleAt`, `incidentBacklog`, `approvalBacklog`.
4. **WhatsApp Delivery Health**: `totalOutbound`, `deliveredOrRead`, `failed`, `uncertain` (`DELIVERY_UNKNOWN` + `RECONCILIATION_REQUIRED`).
5. **Worker Health**: Per-worker `status`, `lastHeartbeatAt`, `lastSuccessAt`, `restartCount`, `consecutiveFailures`.
6. **Actionable Alerts (`actionableAlerts[]`)**: Automatically surfaces concrete Arabic alerts when uncertain WhatsApp messages, dead-letter events, sync failures, pending approvals, or >5MB WAL size are detected.

