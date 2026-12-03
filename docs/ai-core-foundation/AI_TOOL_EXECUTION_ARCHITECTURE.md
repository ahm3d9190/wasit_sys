# Unified Governed Tool Execution Architecture (`AI_TOOL_EXECUTION_ARCHITECTURE.md`)

## 1. Authoritative Registry & RBAC Schema Filtering
- **Problem Resolved:** Previously `toolsEngine.ts` exposed 15 tools to the Cloud LLM while `wasitBotTools.ts` listed 63 tools and silently returned `{ ok: true }` on unimplemented tools (`L503-509`).
- **Unified Flow:**
  1. `WASIT_BOT_TOOL_CATALOG` (`server/services/wasitBotTools.ts`) is the single authoritative metadata registry (module, `riskLevel`, `requiredPerms`, `implemented: boolean`).
  2. `getAuthorizedBotToolsForActor(actor)` filters the catalog strictly using `hasAllAiPerms(actor, tool.requiredPerms)` and `actor.isOwner` — **never** exposing an unauthorized tool schema to any model or UI.
  3. `executeGovernedBotTool()` (`server/services/wasitBotEngine.ts`) enforces `getBotActionPolicy(toolName)`, invokes `dispatchWasitBotTool()`, and writes an immutable `recordBotForensicAudit()` entry.
  4. `dispatchWasitBotTool()` executes implemented tools (`query_system_data`, `executeAiTool` legacy 15 tools, `send_whatsapp_message`, `schedule_whatsapp_message`, etc.) and **explicitly returns `{ ok: false, errorCode: "TOOL_NOT_IMPLEMENTED" }` (and throws/records `FAILED` in audit)** for any unimplemented or unknown tool — zero silent-success fallback.

