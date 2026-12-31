# WASIT ERP — Phase 6: WhatsApp Delivery Reliability & Idempotency Report

## 1. Durable Outbound State Machine
Implemented in [`server/whatsapp/whatsappManager.ts`](file:///d:/ahmed/wasit-erp-sys-main/server/whatsapp/whatsappManager.ts) and [`src/shared/types.ts`](file:///d:/ahmed/wasit-erp-sys-main/src/shared/types.ts):
`PREPARED` -> `SENDING` -> `ACCEPTED` / `DELIVERY_UNKNOWN` / `FAILED` -> `DELIVERED` -> `READ` (with `RECONCILIATION_REQUIRED` on boot recovery for interrupted `SENDING`).

## 2. Guarantees & Semantics
- **Semantics**: **At-least-once with pre-send durable state & ambiguous-outcome hold** (never falsely claims exactly-once external delivery).
- **Pre-Send Persistence**: Outbound attempts are persisted as `PREPARED` + `registerSentIdempotency()` before network dispatch, then transitioned to `SENDING`.
- **Ambiguous Network Failure**: Timeouts/socket resets set `DELIVERY_UNKNOWN`, blocking blind automated resends until reconciled.
- **Boot Recovery**: `recoverPendingWhatsAppDeliveriesOnBoot()` (wired in `wasitLivingSupervisor.ts`) transitions interrupted `SENDING` records to `RECONCILIATION_REQUIRED`.
- **Receipt Ordering**: `applyWhatsAppDeliveryReceipt()` enforces monotonic rank (`READ > DELIVERED > ACCEPTED`) to ignore duplicate or out-of-order downgrades.

## 3. Verification Results
Verified in [`scripts/verify-phase6-whatsapp-reliability.ts`](file:///d:/ahmed/wasit-erp-sys-main/scripts/verify-phase6-whatsapp-reliability.ts): **4/4 PASS**.

