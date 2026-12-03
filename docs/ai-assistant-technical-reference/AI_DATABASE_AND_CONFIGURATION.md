# Database & Configuration Dependencies (`AI_DATABASE_AND_CONFIGURATION.md`)

## 1. Storage Architecture (`server/store.ts`)
WASIT ERP persists all state in a local JSON store (`storage/db.json` or `STORAGE_DIR`) via `getStore()` / `saveStore()`. **No PostgreSQL/Prisma/Drizzle database or SQL migrations are executed at runtime.**

### AI, Bot & WhatsApp Collections in `DatabaseState` (`server/store.ts:216-254`)
- **Core AI:** `aiThreads`, `aiMessages`, `aiProposals`, `aiUsageRecords`, `aiSettings`, `aiCustomKbEntries`.
- **Living & V3 Bot:** `botOperatingMode`, `botMaintenanceMode`, `botLearnedPatterns`, `botWorkflowExecutions`, `botWorkerHealth`, `botEngineConfig`, `botEngineStats`, `botEpisodicMemory`, `botLearnedSynonyms`, `botLearnedSkills`, `botKnowledgeSources`, `botInternalActivityLog`, `botEmployeeTasks`, `botLearningQueue`.
- **WhatsApp:** `whatsappAccounts`, `whatsappChats`, `whatsappMessages`, `whatsappConversationMeta`, `whatsappInternalNotes`, `whatsappTemplates`, `whatsappPaymentPromises`, `whatsappFollowupTasks`, `whatsappBulkCampaigns`, `whatsappAutomationRules`, `whatsappScheduledMessages`, `whatsappShortcuts`.
- **In-Memory Only:** `wasitContextMemory.ts` (`Map`, 30-min TTL), `whatsappManager.ts` (`activeSockets` Map), `whatsappReliability.ts` (rate-limit & idempotency Maps), `storage/whatsapp_automation_dedup.json` (dedup file).

## 2. Environment Variable Names (Values Never Exposed)

| Variable Name | Purpose | Required / Optional |
|---|---|---|
| `GEMINI_API_KEY` | Primary Google Gemini API key (`providerAdapter.ts`, `whatsappVoiceHandler.ts`) | Optional (Required for Cloud Gemini) |
| `GEMINI_MODEL` | Override Gemini model name (`geminiModelResolver.ts`) | Optional |
| `OPENAI_API_KEY` | Fallback/provider key for OpenAI (`providerAdapter.ts`, `wasitMultiModelOrchestrator.ts`) | Optional |
| `ANTHROPIC_API_KEY` | Provider key for Anthropic (`wasitMultiModelOrchestrator.ts`) | Optional |
| `OPENROUTER_API_KEY` | Provider key for OpenRouter (`providerAdapter.ts`, `wasitMultiModelOrchestrator.ts`) | Optional |
| `DEEPSEEK_API_KEY` | Referenced in orchestrator/config | Optional |
| `SESSION_SECRET` | Auth/encryption secret (`security.ts`) | Required in Prod |
| `STORAGE_DIR` | Custom storage directory path | Optional |
| `PORT` / `NODE_ENV` | HTTP server port & runtime mode | Optional |
| `DATABASE_URL` | Referenced in config/env; not used by `server/store.ts` JSON runtime | Unused at runtime |
| `APP_URL` / `NEXT_PUBLIC_APP_URL` | Public URL generation for links/QR | Optional |

## 3. Runtime & External Dependencies
- **Always Running:** `startWatchdogScheduler()` (30s) & `startLivingSupervisor()` (10s) inside `server.ts:114-115`.
- **WhatsApp:** `@whiskeysockets/baileys` WebSocket connection to WhatsApp Web (requires QR scan pairing).
- **Cloud AI:** HTTPS outbound access to Google Gemini / OpenAI / OpenRouter / Anthropic / Groq, or local `ollama` endpoint.
