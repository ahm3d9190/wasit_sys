# Central Event Awareness Design (`AI_EVENT_ENGINE_DESIGN.md`)

## 1. Existing Event Infrastructure Reconciled
- **Backend SSE (`server/sse.ts`):** `broadcastDataChange(method, path)` fires after mutating HTTP requests in `server/routes.ts` to notify connected frontend tabs (`src/lib/syncEvents.ts`: `WASIT_DATA_MUTATED_EVENT`).
- **Audit / Activity Logs (`server/store.ts`):** `appendAuditLog()` and `recordEntityActivity()` record domain mutations synchronously.
- **Gap:** Domain routes do not yet emit typed internal business events into a central event bus for the AI Core.

## 2. Central Domain Event Contract (Phase 4 Design)
Every future domain event emitted by ERP services follows one typed envelope:
```ts
interface WasitDomainEvent {
  id: string;
  eventType:
    | "CANDIDATE_STAGE_CHANGED"
    | "REQUEST_CREATED_OR_UPDATED"
    | "CUSTOMER_INTERACTION_ADDED"
    | "INTERVIEW_SCHEDULED_OR_COMPLETED"
    | "PROCEDURE_STAGE_TRANSITIONED"
    | "DOCUMENT_EXPIRING"
    | "INVOICE_DUE_OR_OVERDUE"
    | "PROMISE_TO_PAY_DUE"
    | "EMPLOYEE_TASK_OVERDUE"
    | "WHATSAPP_INBOUND_OR_DELIVERY_FAILED";
  entityType: string;
  entityId: string;
  actorUserId: string;
  countryScope: string | null;
  dedupKey: string;
  payload: Record<string, unknown>;
  occurredAt: string;
}
```
- **Security Rule:** Consumers (AI Supervisor / Automation Rules) **must** construct an `AiAuthActor` for the responsible actor or policy owner and run `assertAiPerm` + `matchesActorCountryScope` before executing any action — event payloads never bypass RBAC.
- **Deduplication & Retention:** Keyed by `dedupKey` with bounded window retention (`botInternalActivityLog` + dedup store).

