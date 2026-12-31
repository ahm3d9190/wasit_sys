# WASIT ERP — Phase 8: Security Regression Report

## 1. Preserved Invariants
- Seven-role RBAC, OWNER-only `setPilotMode` and `toggle_system_freeze`, `countryScope` isolation, `systemFrozen` enforcement, and encrypted API key storage (never returned in plain text) remain intact.
- Custom instructions (`customInstructions`) are strictly bounded to operational tone/formatting and cannot override RBAC, `countryScope`, `systemFrozen`, or approval requirements.
- Verified in `scripts/verify-phase8-ux-config.ts` and `scripts/verify-master-security-governance.ts`.

