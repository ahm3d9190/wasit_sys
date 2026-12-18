# WASIT ERP — Phase 8: AI Configuration & Persistence Fix Report

## 1. Root Causes of Model Selection Reset Bug
1. **Unstable `useEffect` / `useCallback` Reload Loop**: `AiAssistantDrawer` passed inline arrow callbacks (`onClose`, `onSettingsUpdated`) to [`AiSettingsModal.tsx`](file:///d:/ahmed/wasit-erp-sys-main/src/components/ai/AiSettingsModal.tsx), whose `loadAll` depended on `[onClose, onToast, t]`. Saving settings triggered a parent re-render that re-ran `loadAll()` and overwrote form state. The exact same `loadData` dependency loop existed in [`BotControlCenterPanel.tsx`](file:///d:/ahmed/wasit-erp-sys-main/src/components/ai/BotControlCenterPanel.tsx).
2. **Disconnected Runtime & `localStorage` Override**: `POST /messages` in [`server/ai/aiRoutes.ts`](file:///d:/ahmed/wasit-erp-sys-main/server/ai/aiRoutes.ts) allowed `AiAssistantDrawer`'s `localStorage` default (`"OFFLINE_LOCAL"`) to override the server's `botEngineConfig.engineMode` and ignored `botEngineConfig.providers[primaryProvider].model`. Duplicate `GET /bot/control-center` at L1530 also omitted `engineConfig`.

## 2. Implemented Fixes
- Stabilized `loadAll` (`AiSettingsModal.tsx`) and `loadData` (`BotControlCenterPanel.tsx`) using refs + request sequence guards (`loadSeqRef`, `saveSeqRef`) and rollback on save failure.
- Wrapped `handleSettingsClose` / `handleSettingsUpdated` in `useCallback` and synced `engineMode` from `/ai/engine-config` in [`AiAssistantDrawer.tsx`](file:///d:/ahmed/wasit-erp-sys-main/src/components/ai/AiAssistantDrawer.tsx).
- Added `MODEL_CAPABILITY_REGISTRY`, `customInstructions`, `responseTone`, `responseVerbosity`, and `languagePreference` to `aiRoutes.ts` and `AiSettingsModal.tsx` (new `التوجيهات والسلوك` tab), and wired `POST /messages` to honor persisted `botEngineConfig` + `aiSettings`.

