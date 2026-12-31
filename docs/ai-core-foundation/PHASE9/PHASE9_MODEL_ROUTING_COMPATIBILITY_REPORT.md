# WASIT ERP — Phase 9: Model Routing & Compatibility Report
- Implemented `selectCapabilityCompatibleModel()` in [`server/services/wasitMultiModelOrchestrator.ts`](file:///d:/ahmed/wasit-erp-sys-main/server/services/wasitMultiModelOrchestrator.ts) backed by `CAPABILITY_MATRIX` (`toolCalling`, `structuredJson`, `vision`, `reasoning`, `longContext`).
- Prevents incompatible models from silently receiving unsupported tasks and records explicit fallback reasons (verified in `verify-phase9-model-routing.ts`).

