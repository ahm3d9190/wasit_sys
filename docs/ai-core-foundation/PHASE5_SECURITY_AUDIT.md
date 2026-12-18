# WASIT ERP — Phase 5: Security & Authorization Audit

## 1. Scope
Audited server-side RBAC, `countryScope` isolation, `systemFrozen` enforcement, approval revocation/expiration, actor identity preservation, tool allowlists, and forensic audit completeness across `server/services/wasitEventEngine.ts`, `server/services/wasitCentralIntelligence.ts`, `server/services/wasitBotWorkflow.ts`, `server/services/wasitBotEngine.ts`, and `server/whatsapp/whatsappManager.ts`.

---

## 2. Verified Security Controls & Fixes Applied

| Control | Verification / Fix | Result |
| :--- | :--- | :--- |
| **Seven-Role RBAC & Tool Filtering** | `getAllowedToolsForActor` + `executeGovernedBotTool` + `wasitBotTools.ts` | **PASS** — Unauthorized tools are never exposed and are rejected with `FAILED` audit (`verify-ai-core-foundation.ts` #1, #2; `verify-phase13.ts` #10). |
| **External Delegate `countryScope` Isolation** | Tested cross-country `approveIncidentAction`, `getSyncControlCenterSnapshot`, and `getExecutiveIntelligenceOverview` (`verify-phase5-reliability.ts` Scenario C) | **PASS** — Cross-country approval rejected (`النطاق الجغرافي`); cross-country events and incidents filtered out. |
| **Uppercase/Lowercase Domain RBAC Bug (Fixed)** | `isDomainAllowedForActor()` in `wasitEventEngine.ts` previously only matched lowercase domains; normalized with `String(domain).toLowerCase()` | **FIXED & PASS** — Uppercase domains (`FINANCE_DEBTS`, `WHATSAPP`, etc.) now enforce exact RBAC permissions. |
| **`systemFrozen` Enforcement** | Added missing `systemFrozen` guards to `sendWhatsAppMessage()` and `approveAndResumeWorkflowExecution()`, alongside `emitDomainEvent()`, `approveIncidentAction()`, and `runSupervisorTick()` | **FIXED & PASS** — All business mutations, workflows, and WhatsApp dispatches rejected when `systemFrozen = true` (`verify-phase5-reliability.ts` Scenario F). |
| **Approval Revocation & Expiration** | Added `DISMISSED` rejection, `RESOLVED`/`IN_PROGRESS` replay rejection, and 7-day expiration check to `approveIncidentAction()` | **FIXED & PASS** — Revoked and >7-day expired approvals rejected (`verify-phase5-reliability.ts` Scenario G). |
| **Actor Identity Preservation** | Fixed `cancelWorkflowExecution()` in `wasitBotWorkflow.ts` which previously hardcoded `userRole: "OWNER"` in audit logs | **FIXED & PASS** — Resolves actual actor role via `resolveAiActorForUserId(actorUserId)`. |
| **WhatsApp Opt-Out & Quiet Hours** | Verified `isPhoneOptedOut` and `isQuietHoursActive` in `sendWhatsAppMessage()` | **PASS** — Opted-out numbers blocked (`verify-phase5-reliability.ts` Scenario D). |
| **Secret Redaction in Audit & WAL** | `SENSITIVE_KEY_PATTERN` in `wasitEventEngine.ts` + `wasitBotAudit.ts` | **PASS** — Verified in `verify-phase13.ts` (#8) and `verify-living-bot.ts` (#8). |

## 3. Residual Security Note
- `dismissIncident()` accepts `actorUserId` directly as a service function; HTTP callers in `server/ai/aiRoutes.ts` enforce RBAC middleware before invoking it.

