# WASIT ERP — Phase 5: Universal Event Coverage Matrix

## 1. Coverage Methodology & Honesty Rule
We inspected all mutating HTTP routes (`server/middleware/autoActivityLogger.ts`) and direct internal service/tool paths (`server/services/`, `server/whatsapp/`) across 13 operational domains.

- **Total Inspected Mutation Surfaces (Denominator)**: **18** primary mutation surfaces (10 HTTP domain routers captured by `autoActivityLogger.ts` + 8 internal/background mutation paths).
- **Verified Event-Emitting Surfaces (Numerator)**: **15** surfaces emit durable `WasitDomainEvent` records into `event_journal.jsonl`.
- **Measured Coverage**: **15 / 18 = 83.3%** (NOT 100%, because 3 internal AI tool mutation paths inside `wasitBotTools.ts` mutate `store` directly without calling `emitDomainEvent` when invoked outside HTTP).

---

## 2. Domain-by-Domain Event Matrix

| # | Business Area | Source Service / Route | Event Type(s) | Emission Point | Actor Identity | Tenant / Country Scope | Correlation ID | Idempotency / Dedup Key | Audit Record | Coverage Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | Recruitment (Procedures/Interviews) | `/procedures`, `/external-procedures`, `/interviews` | `PROCEDURE_UPDATED`, `REQUEST_UPDATED` | `autoActivityLogger.ts:352` | `req.auth.userId` | `delegateCountry` or `reqBody.country` | `x-correlation-id` / `corr-*` | `x-idempotency-key` / composite | `entityActivityLogs` | **COVERED (HTTP)** |
| 2 | Candidates | `/candidates/*` | `CANDIDATE_CREATED/UPDATED/STAGE_CHANGED/RESERVED` | `autoActivityLogger.ts:352` | `req.auth.userId` | `delegateCountry` or `reqBody.nationality` | `corr-*` | Composite / header | `entityActivityLogs` | **COVERED (HTTP)** |
| 3 | Orders & Requests | `/requests/*`, `/offers/*`, `/reservations/*` | `REQUEST_CREATED/UPDATED/STATUS_CHANGED` | `autoActivityLogger.ts:352` | `req.auth.userId` | `delegateCountry` or `reqBody.country` | `corr-*` | Composite / header | `entityActivityLogs` | **COVERED (HTTP)** |
| 4 | Customers | `/customers/*` | `CUSTOMER_CREATED/UPDATED/DELETED` | `autoActivityLogger.ts:352` | `req.auth.userId` | `delegateCountry` / null | `corr-*` | Composite / header | `entityActivityLogs` | **COVERED (HTTP)** |
| 5 | Employees | `/employees/*`, `/roles/*` | `EMPLOYEE_CREATED/UPDATED/DELETED` | `autoActivityLogger.ts:352` | `req.auth.userId` | null | `corr-*` | Composite / header | `entityActivityLogs` | **COVERED (HTTP)** |
| 6 | Employee Tasks (Internal V3) | `wasitBotV3Engine.ts` (`completeBotEmployeeTask`, `escalateOverdueBotTasks`) | `EMPLOYEE_TASK_COMPLETED`, `EMPLOYEE_TASK_ESCALATED` | `wasitBotV3Engine.ts:595,618` | `actorUserId` / `"watchdog"` | null | `corr-*` | `task-complete:*`, `task-esc:*` | `botInternalLogs` | **COVERED (Internal)** |
| 7 | Finance (Invoices, Quotes, Expenses, Vouchers) | `/finance/*`, `/invoices/*`, `/quotes/*`, `/expenses/*`, `/vouchers/*` | `INVOICE_CREATED`, `QUOTE_CREATED`, `EXPENSE_RECORDED`, `VOUCHER_CREATED` | `autoActivityLogger.ts:352` | `req.auth.userId` | null | `corr-*` | Composite / header | `entityActivityLogs` | **COVERED (HTTP)** |
| 8 | Accounting (Journal / Payments) | `/journal/*`, `/*/payments`, `/*/repayments`, `/*/promises` | `JOURNAL_POSTED`, `PAYMENT_RECORDED`, `REPAYMENT_RECORDED`, `PAYMENT_PROMISE_*` | `autoActivityLogger.ts:352` | `req.auth.userId` | null | `corr-*` | Composite / header | `entityActivityLogs` | **COVERED (HTTP)** |
| 9 | WhatsApp (Outbound & Receipts) | `whatsappManager.ts` (`sendWhatsAppMessage`, `applyWhatsAppDeliveryReceipt`, inbound) | `WHATSAPP_MESSAGE_SENT`, `WHATSAPP_DELIVERY_UPDATED`, `WHATSAPP_INBOUND_RECEIVED` | `whatsappManager.ts:89,558,877` | `responsibleActorId` / null | null | `corr-*` | `wa-sent:*`, `wa-receipt:*` | `entityActivityLogs` | **COVERED (Internal + HTTP)** |
| 10 | Documents & Vault | `/documents/*`, `/vault/*`, `/*/upload` | `DOCUMENT_CREATED/UPDATED/DELETED` | `autoActivityLogger.ts:352` | `req.auth.userId` | `delegateCountry` / null | `corr-*` | Composite / header | `documentAccessLogs` | **COVERED (HTTP)** |
| 11 | Reports (EOD Dispatch) | `executiveReportingService.ts` (`dispatchEndOfDayReports`) | `EOD_REPORT_DISPATCHED` | `executiveReportingService.ts:381` | `"system-eod"` | null | `corr-*` | `eod-dispatch:*` | `botInternalLogs` | **COVERED (Internal)** |
| 12 | Administrative Operations | `/office/*`, `/bot/*` approvals | `OFFICE_UPDATED`, `APPROVAL_GRANTED` | `autoActivityLogger.ts:352` | `req.auth.userId` | null | `corr-*` | Composite / header | `auditLogs` | **COVERED (HTTP)** |
| 13 | Watchdog Automation Rules | `watchdogService.ts` (`evaluateWhatsAppAutomationRules`) | `AUTOMATION_FOLLOWUP_TASK_CREATED` | `watchdogService.ts:477` | `"watchdog-automation"` | null | `corr-*` | `auto-rule:*` | `botForensicAudit` | **COVERED (Internal)** |
| 14 | Central Intelligence Incidents | `wasitCentralIntelligence.ts` (`upsertIncident`) | `OPERATIONAL_INCIDENT_DETECTED` | `wasitCentralIntelligence.ts:398` | `"central-intelligence"` | `inc.countryScope` | `corr-*` | `inc-evt:*` | `botForensicAudit` | **COVERED (Internal)** |
| 15 | Imports & Integrations | `/integrations/*`, `/*/verify-musaned` | `MUSANED_VERIFIED`, `INTEGRATION_*` | `autoActivityLogger.ts:352` | `req.auth.userId` | `delegateCountry` / null | `corr-*` | Composite / header | `entityActivityLogs` | **COVERED (HTTP)** |
| 16 | Direct AI Tool: Finance Mutations | `wasitBotTools.ts` (`create_invoice`, `record_payment`, etc.) | *None when invoked via internal workflow* | — | `ctx.actor.userId` | null | — | `ctx.idempotencyKey` | `botForensicAudit` | **GAP (Audit only, no WAL event)** |
| 17 | Direct AI Tool: Candidate/Request Mutations | `wasitBotTools.ts` (`update_candidate_stage`, etc.) | *None when invoked via internal workflow* | — | `ctx.actor.userId` | `actor.assignedCountry` | — | `ctx.idempotencyKey` | `botForensicAudit` | **GAP (Audit only, no WAL event)** |
| 18 | HTTP Fallback Metadata Edge Case | HTTP mutations lacking `reqBody.country` when executed by Owner | `countryScope` may resolve to `null` | `autoActivityLogger.ts:346` | `req.auth.userId` | `null` (partial) | `corr-*` | Composite | `entityActivityLogs` | **PARTIAL GAP** |

