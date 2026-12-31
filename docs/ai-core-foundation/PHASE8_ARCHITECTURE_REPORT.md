# WASIT ERP — Phase 8: Target Architecture & Remediation Design Report

## 1. Phase 8 Architectural Objectives
Phase 8 addresses four high-priority user-facing and operational reliability pillars without regressing Phase 1–7 security, RBAC, WAL durability, or offline multi-tab sync guarantees:
1. **Animated Draggable Floating Robot Launcher & Sidebar Interaction (`@floating-ui`)**
2. **AI Configuration & Model Persistence Remediation (`@ai-config`)**
3. **Knowledge Base & Custom Instructions Expansion (`@kb-agent`)**
4. **Owner Control Center ("مركز تحكم المالك والمراقبة") State & Routing Stability (`@owner-ctrl`)**

---

## 2. Workstream Architecture & File Ownership

```mermaid
flowchart TB
    subgraph UI["Frontend (React + Tailwind RTL/LTR)"]
        APP["src/App.tsx\n(floatingAiHidden, Header Restore, Sidebar)"]
        ROBOT["FloatingAiRobotLauncher.tsx + WasitRobotAvatar.tsx\n(Drag, Hover Nudge, ALT+Drag, Trash Zone)"]
        DRAWER["AiAssistantDrawer.tsx\n(Chat Workspace, Server-Synced Config)"]
        MODAL["AiSettingsModal.tsx\n(Ref-Stabilized Tabs, Capability Badges)"]
        CTRL["BotControlCenterPanel.tsx\n(Owner Control Center, Stable Drafts)"]
    end

    subgraph API["Backend Gateway & Engines"]
        ROUTES["server/ai/aiRoutes.ts\n(/messages, /settings, /kb, /engine-config)"]
        ORCH["wasitMultiModelOrchestrator.ts\n(botEngineConfig, Failover, Primary Provider)"]
        ADAPT["providerAdapter.ts\n(Model Tier & Capability Resolution)"]
        KB["wasitBotV3Engine.ts\n(botKnowledgeSources, Institutional KB)"]
        STORE["server/store.ts\n(aiSettings, botEngineConfig, aiCustomKbEntries)"]
    end

    APP --> ROBOT
    APP --> DRAWER
    DRAWER --> MODAL
    MODAL --> CTRL
    DRAWER --> ROUTES
    MODAL --> ROUTES
    CTRL --> ROUTES
    ROUTES --> ORCH
    ROUTES --> ADAPT
    ROUTES --> KB
    ORCH --> STORE
    KB --> STORE
    ROUTES --> STORE
```

---

## 3. Detailed Remediation Architecture by Pillar

### 3.1 Floating Robot Launcher & Sidebar Interaction
- **Single Consolidated Launcher**: `FloatingAiRobotLauncher.tsx` + `WasitRobotAvatar.tsx` become the single active draggable launcher in `src/App.tsx`, replacing the duplicate static `BotFloatingLivingWidget` mount and fixing the hardcoded `floatingHidden={true}` prop so `floatingAiHidden` (`wasit_floating_bot_hidden` in `localStorage`) stays synchronized across the launcher, drawer header toggle, and top-bar restore button.
- **Pointer & Viewport Physics**:
  - Unified Pointer Events (`touch-none`) with a `>= 6px` movement threshold separating drag from click-to-open.
  - Clamping against `window.visualViewport` bounds and the mobile bottom navigation bar (`md:hidden`) to prevent unreachable or clipped states.
- **Sidebar Hover Nudge & `ALT + Drag`**:
  - Overlap detection against right-hand RTL sidebar navigation items (`.wasit-sidebar-nav-item` / `<aside>` links) applies a temporary visual nudge on hover without mutating the persisted position, returning smoothly on pointer leave.
  - Holding `ALT` while dragging over the sidebar disables the temporary nudge and commits the user-chosen coordinates on drop; coordinates recalculate on sidebar expand/collapse.
- **Trash-to-Hide & Reduced Motion**:
  - Bottom-center drop zone (`"إخفاء المساعد"`) hides only the floating launcher (`wasit_floating_bot_hidden = true`) without affecting chat threads, settings, or background services; the top header button restores it cleanly without duplication.
  - Respects `@media (prefers-reduced-motion: reduce)` and `motion-reduce:transition-none`.

### 3.2 AI Configuration, Model Persistence & Runtime Routing
- **Frontend Draft & Load Stabilization**:
  - In `AiSettingsModal.tsx` and `BotControlCenterPanel.tsx`, `loadAll` / `loadData` callbacks are decoupled from unstable parent prop identities (`onClose`, `onToast`, `t`) via refs, guarded by `hasLoadedForOpenRef` and monotonic request sequence IDs (`saveSeqRef`) so parent re-renders (`setUsage`, thread switches, or tab switches) never re-fetch and overwrite unsaved user drafts.
  - Saves wait for server confirmation, display explicit saving feedback, and roll back only on confirmed backend error.
- **Unified Config Persistence & Runtime Resolution**:
  - `server/ai/aiRoutes.ts` eliminates the duplicate `GET /bot/control-center` handler (`L1530`) so `engineConfig` is consistently exposed from the canonical control-center endpoint.
  - `POST /api/ai/messages` honors persisted `store.botEngineConfig` (`engineMode`, `primaryProvider`, `providers[pid].model`, `routingStrategy`, `backupProviders`) and `store.aiSettings` (`operationMode`, `activeModel`) on the server, preventing stale client `localStorage` (`wasit_ai_engine_mode_v1` defaulting to `"OFFLINE_LOCAL"`) from silently overriding server configuration.
  - Model selections are validated against a server-side **Model Capability Registry** (`text`, `arabicQuality`, `structuredJson`, `toolCalling`, `longContext`, `vision`, `reasoning`, `streaming`) without expanding RBAC permissions.
  - Provider secrets remain server-side (`encryptedApiKey` masked as `hasKey: boolean` via `getPublicBotEngineConfig`).

### 3.3 Knowledge Base & Custom Instructions
- **Custom Instructions & Behavior Preferences**:
  - `store.aiSettings` (`GET/PUT /api/assistant/settings`) is extended with validated `customInstructions` (plus tone, verbosity, and language preferences) injected safely into assistant system instructions without bypassing `MODULE_FIREWALL_RULES`, `FORBIDDEN_DEV_KEYWORDS_RE`, or RBAC tool scoping.
- **Knowledge Base CRUD & Search**:
  - Expands `AiSettingsModal.tsx` and `BotControlCenterPanel.tsx` knowledge management to support search/filtering, Custom Office Q&A (`aiCustomKbEntries`) and Custom Instructions management, backed by `appendAuditLog` accountability.

---

## 4. Stage 5 Integration Verification Plan
Once Stages 1–4 complete, QA & Security will verify:
1. `npm run lint` (`tsc --noEmit`) and `npm run build` pass with exit code `0`.
2. Existing baseline regressions remain green:
   - `npx tsx scripts/verify-phase7-offline-multitab.ts`
   - `npx tsx scripts/verify-master-security-governance.ts`
3. Phase 8 integration & security checks (model selection persistence across reload/thread switch, `POST /messages` runtime provider/model resolution, `customInstructions` & KB RBAC/audit logging + secret non-leakage, and floating launcher state/sidebar/reduced-motion behavior).
4. `graphify update .` after all code edits conclude.
