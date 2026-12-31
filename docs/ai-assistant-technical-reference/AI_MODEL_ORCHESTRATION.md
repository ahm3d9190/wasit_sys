# AI Model Orchestration (`AI_MODEL_ORCHESTRATION.md`)

## 1. Two Parallel Provider Implementations

The codebase contains **two separate provider layers**:

1. **Active Chat Adapter (`server/ai/providerAdapter.ts`) — Used by Live Chat (`aiRoutes.ts:703`):**
   - Supports **Gemini** (`@google/genai`), **OpenAI** (`api.openai.com/v1/chat/completions`), and **OpenRouter** (`openrouter.ai/api/v1/chat/completions`).
   - Supports **Function Calling / Tool Execution** (`generateWithTools`) and Gemini audio transcription (`transcribeAudio`).
   - **Model Tiers:** `fast: "gemini-3.1-flash-lite"`, `general/complex/deep: "gemini-4-hydrogen"`, resolved dynamically via `geminiModelResolver.ts` (`resolveWorkingGeminiModel`).
   - **Failover:** If the configured cloud adapter throws, `aiRoutes.ts:743-760` catches the error and falls back seamlessly to `runLocalPermissionScopedAssistant()` (`local_fallback`).

2. **Multi-Model Orchestrator (`server/services/wasitMultiModelOrchestrator.ts`) — Configured in UI, Disconnected from Live Chat:**
   - Supports **6 providers:** `gemini`, `openai`, `anthropic`, `groq`, `openrouter`, `ollama`.
   - **Key Management:** API keys are encrypted at rest in `store.botEngineConfig.providers[id].encryptedApiKey` using `encryptSensitiveField()` (`server/security.ts`) and never returned in `getPublicBotEngineConfig()` (only `hasKey: boolean`). Falls back to env vars (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`).
   - **Routing Strategies Implemented:**
     - `FAILOVER`: Loops through enabled providers sorted by `priority`; if index > 0 succeeds, marks `usedFailover = true`.
     - `SMART_ROLE`: When `complexity === "simple"`, prefers fast providers (`groq`, `gemini`, `ollama`).
     - `CRITIC_VERIFY`: Calls primary provider, then sends primary response + `evidenceSummary` to a second provider (`critic`) for verification.
   - **Critical Limitation:** `orchestrateMultiModelPrompt()` only calls `callConfiguredProviderText()` (**plain text only — zero tool/function calling support**), and **is NOT called by `aiRoutes.ts` during chat** (only tested via `POST /api/ai/engine-config/test` and `scripts/verify-living-bot.ts`).
