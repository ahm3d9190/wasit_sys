# WASIT ERP — Phase 9: Proactive Communication Report
- Reuses [`server/whatsapp/whatsappManager.ts`](file:///d:/ahmed/wasit-erp-sys-main/server/whatsapp/whatsappManager.ts) (`PREPARED -> SENDING -> ACCEPTED -> DELIVERED -> READ`, `DELIVERY_UNKNOWN -> RECONCILIATION_REQUIRED`).
- Enforces opt-out, quiet hours, rate limiting, `systemFrozen`, and mock-only isolation in tests (verified in `verify-phase9-whatsapp-governance.ts`).

