# AI Assistant Execution Flows (`AI_EXECUTION_FLOWS.md`)

All 9 diagrams below reflect the **actual verified code paths** in the repository, including where bridges are incomplete.

## 1. Overall AI Architecture

```mermaid
flowchart LR
    User["Employee / Owner"] --> Drawer["AiAssistantDrawer.tsx"]
    Drawer -->|"POST /api/ai/messages"| AIRouter["aiRoutes.ts"]
    AIRouter --> Firewall["evaluatePreModelFirewall()"]
    Firewall --> Context["resolveContextualReference()"]
    Context --> Brain["planOperationalCommand()"]
    Brain -->|"steps >= 2"| Queue["enqueueBotWorkflow()"]
    AIRouter -->|"OFFLINE_LOCAL / budget=0"| Local["runLocalPermissionScopedAssistant()"]
    AIRouter -->|"CUSTOM_MULTI_MODEL"| Adapter["providerAdapter.ts (Gemini/OpenAI/OpenRouter)"]
    Adapter -->|"15 declarations only"| Tools["executeGovernedBotTool() -> dispatchWasitBotTool()"]
    Tools --> Store[("server/store.ts")]
    Queue -->|"60s supervisor tick"| WFQ["processPendingWorkflowQueue() (no tool call)"]
```

## 2. User Message Lifecycle

```mermaid
sequenceDiagram
    participant UI as AiAssistantDrawer
    participant API as POST /api/ai/messages
    participant RBAC as rbacPolicy + Firewall
    participant Mem as wasitContextMemory
    participant Brain as wasitLocalBrain
    participant LLM as providerAdapter / localQueryEngine
    participant Store as server/store.ts

    UI->>API: { threadId, content, engineMode, contextPointer }
    API->>RBAC: buildAiAuthActor(req.auth) + evaluatePreModelFirewall()
    alt Blocked by RBAC
        API-->>UI: 200 { responseMode: "policy_refusal" }
    else Allowed
        API->>Mem: resolveContextualReference(userId, threadId, text)
        API->>Brain: resolveArabicIntent() + planOperationalCommand()
        opt steps >= 2
            API->>Store: enqueueBotWorkflow(QUEUED)
        end
        alt OFFLINE_LOCAL or local_only or budget exhausted
            API->>LLM: runLocalPermissionScopedAssistant()
        else Cloud Enabled
            API->>LLM: adapter.generateWithTools(15 allowedDeclarations)
            Note over API,LLM: orchestrateMultiModelPrompt() is NOT called here
        end
        API->>Store: Save aiMessages + aiUsageRecords + botInternalActivityLog
        API-->>UI: { assistantMessage, richCards, proposals, traces }
    end
```

## 3. AI Model Orchestration and Failover

```mermaid
flowchart TD
    Start["Chat Request (Cloud Mode)"] --> PathA["Actual Path: aiRoutes.ts -> getAiProviderAdapter()"]
    PathA -->|"runtimeConfig.activeModel"| GeminiOrOAI["Gemini / OpenAI / OpenRouter (Single Provider)"]
    GeminiOrOAI -->|"Throws Error"| CatchFallback["aiRoutes.ts catch -> runLocalPermissionScopedAssistant()"]

    OrchEntry["Configured Engine: wasitMultiModelOrchestrator.ts"] -.->|"NOT wired to aiRoutes chat"| OrchModes{"routingStrategy"}
    OrchModes -->|FAILOVER| Loop["Loop enabled providers by priority"]
    OrchModes -->|SMART_ROLE| Simple["complexity=simple -> fast provider (Groq/Gemini/Ollama)"]
    OrchModes -->|CRITIC_VERIFY| TwoPass["Primary response + Critic review pass"]
    Loop & Simple & TwoPass --> TextOnly["callConfiguredProviderText() (No Function Calling)"]
```

## 4. Tool Discovery and Execution

```mermaid
flowchart TD
    Catalog["WASIT_BOT_TOOL_CATALOG (63 tools in wasitBotTools.ts)"]
    Exposed["getAllowedFunctionDeclarations() (15 tools in toolsEngine.ts)"]
    Catalog -.->|"48 tools NOT exposed to LLM"| Exposed
    Exposed --> LLMCall["LLM invokes toolName"]
    LLMCall --> Gov["executeGovernedBotTool() (wasitBotEngine.ts)"]
    Gov --> Policy["getBotActionPolicy() (wasitBotActionRegistry.ts)"]
    Gov --> Dispatch["dispatchWasitBotTool() (wasitBotTools.ts)"]
    Dispatch -->|"query_system_data + ~11 handlers"| RealExec["Executed + Audited"]
    Dispatch -->|"Fallback"| Legacy["executeAiTool() (toolsEngine.ts)"]
    Legacy -->|"Unknown tool (e.g. send_whatsapp_message)"| Caught["try/catch swallows error -> returns { ok: true }"]
```

## 5. Memory Retrieval and Storage

```mermaid
flowchart LR
    Msg["User Message"] --> Ctx["wasitContextMemory.ts (In-Memory Map, 30m TTL, userId+threadId)"]
    Msg --> Semantic["wasitBotMemory.ts: botMemoryNotes (USER vs OFFICE_POLICY)"]
    Msg --> Episodic["wasitBotMemory.ts: botEpisodicMemory (Recent outcomes)"]
    Msg --> Synonyms["wasitBotMemory.ts: botLearnedSynonyms (TEACH_RULE)"]
    Msg --> Skills["wasitBotV3Engine.ts: botLearnedSkills (matchAndRecordOfflineSkill)"]
    Msg --> KB["wasitBotV3Engine.ts: botKnowledgeSources + aiCustomKbEntries"]
```

## 6. Autonomous Workflow Lifecycle

```mermaid
stateDiagram-v2
    [*] --> QUEUED: enqueueBotWorkflow() (aiRoutes.ts / API)
    QUEUED --> RUNNING: processPendingWorkflowQueue() (Supervisor 10s tick)
    RUNNING --> PENDING_APPROVAL: step.riskTier == "TIER_3"
    RUNNING --> COMPLETED: Marks step COMPLETED without calling dispatchWasitBotTool()
    PENDING_APPROVAL --> CANCELLED: POST /api/bot/workflows/:id/cancel
    FAILED --> QUEUED: POST /api/bot/workflows/:id/retry
    FAILED --> DEAD_LETTER: retryCount >= maxRetries
```

## 7. WhatsApp Message Lifecycle (Manual vs. Autonomous)

```mermaid
flowchart TD
    Manual["Manual UI / API: POST /whatsapp/send"] --> SendFn["sendWhatsAppMessage() (whatsappManager.ts)"]
    Scheduled["Scheduled UI: POST /whatsapp/ops/scheduled"] --> SchedTable[("store.whatsappScheduledMessages")]
    SchedTable -->|"15s/30s tick"| ProcSched["processScheduledWhatsAppMessages()"] --> SendFn

    AutoRule["WhatsApp Automation Rule (watchdogService.ts)"] -->|"30s tick (dryRun: false)"| TaskOnly["Creates store.whatsappFollowupTasks (PENDING)"]
    TaskOnly -.->|"NEVER calls sendWhatsAppMessage()"| DeadEnd1["No WhatsApp Sent"]

    BotChat["AI Chat: 'أرسل واتساب للعميل'"] -->|"Cloud: tool not exposed / Local: workflow stubbed"| DeadEnd2["Draft only or silent no-op"]

    SendFn --> Checks["Connected Account + activeSockets + Opt-Out + Idempotency + Rate Limit"]
    Checks --> Baileys["sock.sendMessage(jid) with Exponential Backoff"]
    Baileys -->|"Resolves key.id"| MarkedSent["Saved with status='SENT' (No delivery ACK wait)"]
```

## 8. Background Scheduler and Queue Architecture

```mermaid
flowchart TB
    Boot["server.ts"] --> WDSched["startWatchdogScheduler() (30s interval)"]
    Boot --> Sup["startLivingSupervisor() (10s tick)"]

    WDSched --> WD1["runWatchdogSweep(false)"]
    WDSched --> WD2["evaluateWhatsAppAutomationRules({ dryRun: false })"]
    WDSched --> WD3["processScheduledWhatsAppMessages()"]

    Sup --> W1["watchdog_sweep (60s)"]
    Sup --> W2["whatsapp_scheduled_dispatcher (15s)"]
    Sup --> W3["workflow_queue_processor (10s)"]
    Sup --> W4["self_learning_scheduler (15m)"]
    Sup --> W5["learning_queue_processor (20s)"]
    Sup --> W6["task_escalation_monitor (30s)"]
    Sup --> W7["eod_report_scheduler (60s)"]
```

## 9. Employee Task and Escalation Lifecycle

```mermaid
stateDiagram-v2
    [*] --> OPEN: createBotEmployeeTask() (POST /api/bot/tasks)
    OPEN --> COMPLETED: completeBotEmployeeTask() (requires completionNote)
    OPEN --> ESCALATED: escalateOverdueBotTasks() (30s Supervisor tick when dueAt < now)
    ESCALATED --> COMPLETED: completeBotEmployeeTask()
```
