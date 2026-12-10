# WASIT ERP — Phase 8: Knowledge Base Management Report

## 1. Architecture
- **Office Custom Q&A (`store.aiCustomKbEntries`)**: Full CRUD via `GET/POST/PUT/DELETE /api/assistant/kb` in [`server/ai/aiRoutes.ts`](file:///d:/ahmed/wasit-erp-sys-main/server/ai/aiRoutes.ts) with `appendAuditLog`, Zod validation, and `FORBIDDEN_DEV_KEYWORDS_RE` protection.
- **Institutional Knowledge (`store.botKnowledgeSources`)**: Managed by `syncInstitutionalKnowledgeBase` & `searchInstitutionalKnowledge` in [`server/services/wasitBotV3Engine.ts`](file:///d:/ahmed/wasit-erp-sys-main/server/services/wasitBotV3Engine.ts) with `sourceOrigin` (`SYSTEM_INSTRUCTION` / `CUSTOM_INSTRUCTION` / `INTERNAL_KNOWLEDGE`) and `indexingStatus` (`INDEXED` / `PENDING` / `STALE`).
- **Behavior & Custom Instructions**: Configured via `PUT /api/assistant/settings` and the `التوجيهات والسلوك` tab in [`AiSettingsModal.tsx`](file:///d:/ahmed/wasit-erp-sys-main/src/components/ai/AiSettingsModal.tsx).

