# WASIT ERP — Phase 8: Stage 0 Baseline Forensic Audit

## 1. Baseline Verification Results (QA & Security)
Executed prior to any Phase 8 edits:
- `npm run lint` (`tsc --noEmit`): **PASS** (exit `0`, 0 TypeScript errors).
- `npx tsx scripts/verify-phase7-offline-multitab.ts`: **PASS** (exit `0`, `ALL 3/3 PHASE 7 MULTI-TAB OFFLINE SYNC CHECKS PASSED`).
- `npx tsx scripts/verify-master-security-governance.ts`: **PASS** (exit `0`, `VERIFIED_MASTER_SECURITY_GOVERNANCE: 7/7 checks PASSED`).

---

## 2. Floating Robot Launcher & Sidebar UI/UX Audit (`@floating-ui`)
### Files & Assets Inspected
- `src/components/ai/BotFloatingLivingWidget.tsx`: Currently active bottom-corner launcher rendered in `src/App.tsx:2394-2404` using `<WasitRobotAvatar variant="badge" />` inside a `w-12 h-12 rounded-2xl bg-[#0F2933]` button + `useBotLivingPresence`.
- `src/components/ai/FloatingAiRobotLauncher.tsx`: Existing draggable cutout launcher (`variant="cutout"`, bottom trash drop-zone, `wasit_ai_floating_pos_v1`), currently suppressed because `src/App.tsx:2372` passes hardcoded `floatingHidden={true}` to `AiAssistantDrawer`.
- `src/components/ai/AiAssistantDrawer.tsx`: Mounts `FloatingAiRobotLauncher` (`L953-969`) and renders the Eye/EyeOff restore/hide toggle in the drawer header (`L1012-1043`).
- `src/components/ai/WasitRobotAvatar.tsx` & `public/brand/wasit/wasit-ai-robot-cutout.png`: Self-contained inline SVG (`variant="cutout"` & `"badge"`) and PNG cutout asset.
- `src/App.tsx`:
  - Header assistant open/restore button (`L1698-1714`, `setAiOpen(prev => !prev)`).
  - Right-hand RTL sidebar `renderSidebar` (`L1409-1596`); desktop `<aside>` (`L1601-1607`, `hidden lg:block z-30`, `w-[76px]` collapsed / `w-[268px]` expanded); mobile overlay drawer (`L1640-1652`, `z-40`, `w-72 max-w-[85vw]`, `${isRtl ? "right-0" : "left-0"}`); mobile bottom nav (`L2232-2279`, `md:hidden fixed bottom-0 inset-x-0 z-40`).
- `src/index.css`: `.wasit-robot-float` & `.wasit-robot-shadow` keyframes + `@media (prefers-reduced-motion: reduce)` (`L412-454`).

### Identified Gaps & Risks
1. **Hardcoded `floatingHidden={true}` Desync**: `BotFloatingLivingWidget` has no drag, no trash-to-hide, and no hide button (`X` at `L156-166` only dismisses the ticker). Meanwhile `src/App.tsx:2372` passes `floatingHidden={true}` instead of `floatingAiHidden` (`L383-410`), leaving `AiAssistantDrawer`'s Eye/EyeOff button (`L1012-1043`) desynced and always showing "Show floating icon".
2. **Sidebar / Mobile Bottom-Nav Overlap**: `FloatingAiRobotLauncher.tsx` `clampPoint` (`L26-33`) clamps across full `vw`/`vh` (`EDGE_MARGIN=12`) ignoring desktop sidebar (`268px`/`76px` at `z-30` vs launcher `z-40`), allowing drag overlap over sidebar links. On `<768px`, `BotFloatingLivingWidget` (`bottom-4 z-40`) overlaps the fixed mobile bottom nav (`z-40`).
3. **Touch & Viewport Clamping Risks**: `BotFloatingLivingWidget` relies on `onMouseEnter`/`onMouseLeave`/`onFocus` (`L48-49, L173`). `FloatingAiRobotLauncher` quick-hide `w-5 h-5` `X` button (`L318-331`) uses `opacity-0 group-hover:opacity-100` (unreachable on touch, `<44px`), and `handlePointerMove` (`L199-200`) clamps to `window.innerWidth`/`innerHeight` rather than `visualViewport` used by `currentPos` (`L151-152`).
4. **Reduced Motion**: `src/index.css:449-454` disables `.wasit-robot-float` and `.wasit-robot-shadow`, but Tailwind `transition-*` classes on launcher/trash-zone still animate without `motion-reduce:transition-none`.

---

## 3. AI Configuration & Model Selection Persistence Audit (`@ai-config`)
### Root Causes of "Model Selection Resets to Default" & Settings Resets
1. **Unstable `useEffect` / `useCallback` Reload Loops (Both Modals)**:
   - `src/components/ai/AiAssistantDrawer.tsx:1826-1833` passes inline arrow functions `onClose={() => setSettingsOpen(false)}` and `onSettingsUpdated={(nextUsage) => ...}` to `AiSettingsModal`.
   - `src/components/ai/AiSettingsModal.tsx:226-266` wraps `loadAll` in `useCallback(..., [onClose, onToast, t])` and runs `useEffect(..., [open, loadAll])`. Any parent re-render in `AiAssistantDrawer` (including `handleSaveSettings` calling `onSettingsUpdated?.(res.usage)` at `L302` -> `setUsage`) recreates `onClose`, changes `loadAll`, re-triggers `loadAll()`, sets `loading = true` (`L227`), unmounts `<BotControlCenterPanel />` (`L522-528`), and overwrites `operationMode`, `activeModel`, `dailyLimit`, `customKbEnabled` (`L239-242`).
   - Same bug pattern in `src/components/ai/BotControlCenterPanel.tsx:378-409` ("مركز تحكم المالك والمراقبة"): `loadData` depends on `[onToast, t]` (`L405`) and `useEffect(() => { void loadData(); }, [loadData])` (`L407-409`). Any `onToast`/`t` change or tab/section unmount (`AiSettingsModal.tsx:527-529`, `AiAssistantDrawer.tsx:1282`) re-fetches `/bot/control-center` and resets `engineModeDraft`, `strategyDraft`, `primaryDraft`, `ollamaUrlDraft`, `modelDrafts`, and `enabledDrafts` (`L387-398`).
2. **Disconnected Config Stores & Dead Runtime Routing**:
   - `AiSettingsModal` reads/writes `store.aiSettings` (`GET/PUT /api/assistant/settings`, `server/ai/aiRoutes.ts:1072,1089`; defaults `operationMode: "hybrid"`, `activeModel: "gemini-4-hydrogen"` at `server/store.ts:298-309`).
   - `BotControlCenterPanel` reads `store.botEngineConfig` from `GET /api/bot/control-center` (`server/routes.ts:478,508`) and writes via `PUT /api/ai/engine-config` (`server/ai/aiRoutes.ts:1444` -> `updateBotEngineConfig` in `server/services/wasitMultiModelOrchestrator.ts:113-181`).
   - **Runtime Bug in `POST /messages` (`server/ai/aiRoutes.ts:569-734`)**: Reads `runtimeConfig = getOfficeAiRuntimeConfig()` (`L569`) and `engineConfig = getPublicBotEngineConfig()` (`L570`), but only checks `engineConfig.engineMode` (`L571,574`). It never calls `wasitMultiModelOrchestrator` and never uses `botEngineConfig.primaryProvider`, `routingStrategy`, `backupProviders`, or `providers[pid].model` / `encryptedApiKey`. Cloud execution (`L711-714`) only calls `getAiProviderAdapter().generateWithTools({ modelTier, runtimeConfig })` using `store.aiSettings`.
3. **Client `localStorage` Override & Model Reset Paths**:
   - `src/components/ai/AiAssistantDrawer.tsx:241-248` initializes `engineMode` from `localStorage.getItem("wasit_ai_engine_mode_v1")` (default `"OFFLINE_LOCAL"`) without syncing from `GET /api/ai/engine-config`; on send (`L884`), it posts `engineMode`, overriding `engineConfig.engineMode` at `server/ai/aiRoutes.ts:571`.
   - `AiAssistantDrawer.tsx:452` (`loadThread`) overwrites `modelTier` from `res.thread.modelTier` on thread switch; footer (`L1816`) falls back to `activeTierMeta.modelCode` (`"gemini-4-hydrogen"`, `L100`); `server/ai/providerAdapter.ts:29-31` (`resolveModelForTier`) overrides `"gemini-4-hydrogen"` to `"gemini-3.1-flash-lite"` when `tier === "fast"`.
   - `AiSettingsModal.tsx:268-275` (`handleModeChange`) resets `activeModel` to `meta.defaultModel` if absent from `MODEL_PRESETS[nextMode]`.
   - Duplicate `router.get("/bot/control-center", ...)` in `server/ai/aiRoutes.ts:1530` omits `engineConfig` (unlike `server/routes.ts:478,508`).
4. **Disk Persistence**: `server/store.ts` `saveStore()` persists both `aiSettings` and `botEngineConfig`; the runtime resets stem from the UI reload loops, `localStorage` override, and `POST /messages` ignoring `botEngineConfig`.

---

## 4. Knowledge Base & Custom Instructions Audit (`@kb-agent`)
### Existing Implementation & Audit Logging
- **Custom Office Q&A (`server/ai/aiRoutes.ts`)**: `GET /kb` (`L1217`), `POST /kb` (`L1233`), `PUT /kb/:id` (`L1316`), `DELETE /kb/:id` (`L1398`) under `/assistant/kb`, gated by `requireAuth` + `assertCanManageAssistantSettings` (Owner/Manager/Supervisor), Zod-validated + `FORBIDDEN_DEV_KEYWORDS_RE` guarded, persisted in `store.aiCustomKbEntries` via `saveStore()`. Emits `appendAuditLog` (`AI_KB_ENTRY_CREATED`, `AI_KB_ENTRY_UPDATED`, `AI_KB_ENTRY_DELETED`).
- **Settings Toggle (`server/ai/aiRoutes.ts`)**: `GET/PUT /settings` (`L1072, L1089`) supports `customKbEnabled`.
- **Institutional KB (`server/services/wasitBotV3Engine.ts` & `server/routes.ts`)**: `syncInstitutionalKnowledgeBase` (`L399`) and `searchInstitutionalKnowledge` (`L470`) manage `store.botKnowledgeSources` with 3 hardcoded `coreRules` (`core:vat-15`, `core:profession-match`, `core:musaned-procedure`). Exposed via `GET /bot/knowledge` (`server/routes.ts:592`, `requireAuth`) and `POST /bot/knowledge/sync` (`server/routes.ts:601`, `office:manage` | `assistant:settings:manage`). `syncInstitutionalKnowledgeBase` writes to `recordBotInternalLog` (`KNOWLEDGE_SYNC`), not `appendAuditLog` (`autoActivityLogger.ts:224` maps `/bot/knowledge/sync` to `INTEGRATIONS_HEALTH`).
- **Frontend**: `src/data/wasitAssistantKnowledgeBase.ts` (`WASIT_ASSISTANT_KB`, `isKbEntryPermitted`, `MODULE_FIREWALL_RULES`, `normalizeAssistantText`, `tokenizeNormalized`); `src/components/ai/AiSettingsModal.tsx` (`L494, L766-970`) provides full CRUD for `/assistant/kb` + `customKbEnabled`; `src/components/ai/BotControlCenterPanel.tsx` (`L2144-2173`) renders `data.knowledgeSources` read-only + `POST /bot/knowledge/sync` button.

### Missing Capabilities
1. **No Custom Instructions Support**: Neither `aiRoutes.ts` (`/settings` or `/kb`) nor `AiSettingsModal.tsx` / `BotControlCenterPanel.tsx` exposes `customInstructions` storage, validation, or UI.
2. **Read-Only Institutional KB Tab in `BotControlCenterPanel.tsx`**: `skillsSubTab === "knowledge"` has no CRUD for `botKnowledgeSources` or `aiCustomKbEntries` and no search/filter over institutional sources.
3. **No Custom `botKnowledgeSources` CRUD/Approval Endpoints**: `wasitBotV3Engine.ts` / `server/routes.ts` have no CRUD or approval endpoints beyond the 3 static `coreRules`.
