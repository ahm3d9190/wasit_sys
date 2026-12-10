# WASIT AI Assistant Architecture (`AI_ASSISTANT_ARCHITECTURE.md`)

## 1. High-Level Architectural Reality

The WASIT ERP AI Assistant (`مساعد وسيط`) is a **hybrid, multi-layered operations engine** built on top of an Express + JSON-store (`server/store.ts`) backend and a React 19 + Vite frontend. Rather than a single monolithic LLM wrapper, it spans **two generations of architecture** that currently coexist with several incomplete bridges:

1. **Core Governed AI Layer (`server/ai/*`):**
   - HTTP router (`server/ai/aiRoutes.ts`), policy guard (`rbacPolicy.ts`), PII/secret scrubber (`securityScrubber.ts`), 15-tool `FunctionDeclaration` engine (`toolsEngine.ts`), two-step human approval engine (`approvalEngine.ts`), offline deterministic assistant (`localQueryEngine.ts`), and single-provider adapter (`providerAdapter.ts`).
2. **Living Autonomous & V3 Layer (`server/services/wasit*.ts` + `watchdogService.ts`):**
   - Arabic NLU (`src/shared/arabicNluDictionary.ts`), deterministic command planner (`wasitLocalBrain.ts`), short-term ordinal context (`wasitContextMemory.ts`), 3-layer memory (`wasitBotMemory.ts`), 63-tool catalog (`wasitBotTools.ts`), risk-tier policy registry (`wasitBotActionRegistry.ts`), governed tool wrapper (`wasitBotEngine.ts`), persistent workflow queue (`wasitBotWorkflow.ts`), 24/7 supervisor (`wasitLivingSupervisor.ts`), self-learning & predictive intelligence (`wasitSelfLearningEngine.ts`, `wasitPredictiveIntelligence.ts`), V3 skill distillation & employee task escalation (`wasitBotV3Engine.ts`), and 6-provider orchestrator (`wasitMultiModelOrchestrator.ts`).
3. **WhatsApp Infrastructure (`server/whatsapp/*` + `server/routes/whatsapp*.ts`):**
   - Baileys WebSocket session manager (`whatsappManager.ts`), idempotency/opt-out/rate-limit/backoff (`whatsappReliability.ts`), inbound text/payment-claim classifier (`whatsappIntelligence.ts`), and voice note transcription/auto-reply (`whatsappVoiceHandler.ts`).

---

## 2. Overall Architecture Diagram

```mermaid
flowchart TB
    subgraph UI["Frontend UI (React 19)"]
        Drawer["AiAssistantDrawer.tsx"]
        Floating["BotFloatingLivingWidget.tsx + useBotLivingPresence.ts"]
        Control["BotControlCenterPanel.tsx"]
        WAEmbedded["BotEmbeddedWhatsAppPanel.tsx"]
        WAGroup["WhatsAppOpsCenter.tsx"]
    end

    subgraph API["Express API Layer"]
        AIRoutes["server/ai/aiRoutes.ts (/api/ai/*)"]
        BotRoutes["server/routes.ts (/api/bot/*)"]
        WARoutes["whatsapp.routes.ts & whatsappOps.routes.ts"]
    end

    subgraph CoreAI["Core AI Pipeline"]
        RBAC["rbacPolicy.ts + securityScrubber.ts"]
        Context["wasitContextMemory.ts"]
        Brain["wasitLocalBrain.ts + arabicNluDictionary.ts"]
        LocalQ["localQueryEngine.ts"]
        Adapter["providerAdapter.ts (Gemini/OpenAI/OpenRouter)"]
        Tools15["toolsEngine.ts (15 exposed tools)"]
        Approval["approvalEngine.ts (4 mutating proposals)"]
    end

    subgraph LivingV3["Living & V3 Services"]
        BotEngine["wasitBotEngine.ts -> wasitBotTools.ts (63 catalog)"]
        Workflow["wasitBotWorkflow.ts (Queue - metadata only)"]
        V3["wasitBotV3Engine.ts (Skills, KB, Tasks, Audit)"]
        Orch["wasitMultiModelOrchestrator.ts (6 providers - disconnected from chat)"]
        Supervisor["wasitLivingSupervisor.ts (60s/15s/10s ticks)"]
        Watchdog["watchdogService.ts (30s alerts + automation rules)"]
    end

    subgraph WhatsApp["WhatsApp Engine"]
        WAMgr["whatsappManager.ts (Baileys)"]
        WARel["whatsappReliability.ts"]
        WAIntel["whatsappIntelligence.ts"]
        WAVoice["whatsappVoiceHandler.ts"]
    end

    Store[("server/store.ts (JSON db.json)")]

    Drawer & Floating & Control --> AIRoutes & BotRoutes
    WAEmbedded & WAGroup --> WARoutes
    AIRoutes --> RBAC --> Context --> Brain
    Brain --> LocalQ
    AIRoutes --> Adapter --> Tools15
    Tools15 --> BotEngine
    AIRoutes --> Approval
    Supervisor --> Workflow & V3 & Watchdog & WAMgr
    WAMgr --> WARel & WAIntel & WAVoice
    CoreAI & LivingV3 & WhatsApp --> Store
```

---

## 3. Subsystem Responsibilities & Wiring Reality

| Subsystem | Intended Role | Actual Wired State |
|---|---|---|
| `wasitLocalBrain.ts` | Deterministic Arabic intent, entity extraction, and compound step planning | **Wired into `aiRoutes.ts:569`**; enqueues multi-step workflows, **but** step execution in `wasitBotWorkflow.ts` does not invoke tools |
| `wasitContextMemory.ts` | Per-employee/thread ordinal & pronoun resolution (`الأول`, `له`) | **Wired into `aiRoutes.ts:545`** with 30-min TTL and employee isolation |
| `wasitBotTools.ts` | Unified 63-tool catalog + dynamic query engine | **Partially wired**: `query_system_data` and ~11 custom tools work; **WhatsApp send/schedule tools have NO handlers** and silently return `ok: true` via `catch` fallback |
| `wasitMultiModelOrchestrator.ts` | `FAILOVER`, `SMART_ROLE`, `CRITIC_VERIFY` across 6 providers | **Disconnected from `aiRoutes.ts` chat** (chat calls `providerAdapter.ts` instead); only used by `/api/bot/engine-config/test` and tests |
| `watchdogService.ts` | 24/7 operational watchdog + WhatsApp automation evaluator | **Running every 30s**, but `evaluateWhatsAppAutomationRules` **only creates `whatsappFollowupTasks`** — never calls `sendWhatsAppMessage` |
| `whatsappManager.ts` | Baileys socket management, QR pairing, scheduled dispatch, voice reply | **Operational** when WhatsApp Web session is paired & connected; `processScheduledWhatsAppMessages` runs every 15s/30s |
