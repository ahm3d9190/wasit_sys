# WASIT ERP — Phase 8: Owner Control Center & Knowledge Base Report

## 1. Owner Control Center Persistence & Governance
- Fixed `loadData` draft-reset loop in [`src/components/ai/BotControlCenterPanel.tsx`](file:///d:/ahmed/wasit-erp-sys-main/src/components/ai/BotControlCenterPanel.tsx) using `onToastRef`, `tRef`, and `loadSeqRef`.
- Unified `GET /api/bot/control-center` in `server/ai/aiRoutes.ts` to always return `engineConfig`, `pilotMode`, `supervisor.observability`, `incidents`, `awareness`, `learnedPatterns`, and `forensicAudit`.
- Preserved OWNER-only authorization for `setPilotMode()` and `systemFrozen`.

## 2. Knowledge Base & Custom Instructions
- Added **Behavior & Instructions** (`التوجيهات والسلوك`) tab in [`AiSettingsModal.tsx`](file:///d:/ahmed/wasit-erp-sys-main/src/components/ai/AiSettingsModal.tsx) with explicit governance notice that custom instructions cannot override RBAC, `countryScope`, `systemFrozen`, or approval gates.
- Preserved institutional KB sync (`syncInstitutionalKnowledgeBase`) and search (`searchInstitutionalKnowledge`) in [`wasitBotV3Engine.ts`](file:///d:/ahmed/wasit-erp-sys-main/server/services/wasitBotV3Engine.ts) alongside Office Custom Q&A CRUD in `aiRoutes.ts`.

