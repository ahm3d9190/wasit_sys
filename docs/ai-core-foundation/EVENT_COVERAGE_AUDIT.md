# Universal Event Coverage Audit (`EVENT_COVERAGE_AUDIT.md`)

- **Audit Date:** 2026-12-02
- **Durable WAL:** `storage/event_journal.jsonl`
- **State Store:** `storage/esnad2_state.json` (`server/store.ts`)
- **Global Mutation Hook:** `server/middleware/autoActivityLogger.ts` -> `emitDomainEvent()`
- **Direct Service Emitters:** `server/whatsapp/whatsappManager.ts` (`WHATSAPP_MESSAGE_SENT`, `WHATSAPP_DELIVERY_UPDATED`, `WHATSAPP_INBOUND_RECEIVED`), `server/services/wasitEventEngine.ts` (`correlateOperationalEvents`, `reconcileEventJournal`).

| Domain | Module (AR) | Emitter Source | Survives Restart | Syncs on Reconnect | Automated Test |
|---|---|---|---|---|---|
| `employees` | الموظفون والمهام التنظيمية | `autoActivityLogger.ts` | Yes (WAL) | Yes | `verify-phase2-events.ts` |
| `candidates` | المرشحون والاستقدام | `autoActivityLogger.ts` | Yes (WAL) | Yes | `verify-phase2-events.ts` |
| `customers` | العملاء وعلاقات العملاء | `autoActivityLogger.ts` | Yes (WAL) | Yes | `verify-phase2-events.ts` |
| `requests` | الطلبات والطلبات غير المكتملة | `autoActivityLogger.ts` | Yes (WAL) | Yes | `verify-phase2-events.ts` |
| `finance` | المالية والفواتير والديون | `autoActivityLogger.ts` | Yes (WAL) | Yes | `verify-phase2-events.ts` |
| `payments` | الدفعات ووعود السداد | `autoActivityLogger.ts` | Yes (WAL) | Yes | `verify-phase2-events.ts` |
| `whatsapp` | رسائل وحالات تسليم واتساب | `whatsappManager.ts` + `autoActivityLogger.ts` | Yes (WAL) | Yes | `verify-phase2-events.ts` |
| `documents` | المستندات وتواريخ الانتهاء | `autoActivityLogger.ts` | Yes (WAL) | Yes | `verify-phase2-events.ts` |
| `approvals` | الاعتمادات والتعديلات الإدارية | `autoActivityLogger.ts` | Yes (WAL) | Yes | `verify-phase2-events.ts` |
| `system_health` | صحة النظام وأعطال التكامل | `wasitEventEngine.ts` + `wasitLivingSupervisor.ts` | Yes (WAL) | Yes | `verify-phase2-events.ts` |

## Remaining Gaps Noted Honestly
- Internal service mutations that bypass Express HTTP middleware (e.g. direct background supervisor mutations outside `whatsappManager.ts`) only emit domain events when they explicitly call `emitDomainEvent()`.
- Remote sync transport defaults to `defaultLocalTransport` (local acknowledgment) until an external cloud sync endpoint is configured.

