# WhatsApp Autonomous Messaging Investigation (`AI_WHATSAPP_AUTOMATION.md`)

> **Priority:** Highest. This document traces every layer of the WhatsApp autonomous messaging pipeline based on direct code inspection. **No real WhatsApp messages were sent during this investigation.**

---

## A. Trigger

There are **four** distinct trigger points in the codebase:
1. **Scheduled Messages (`whatsappScheduledMessages`):** Polled every **15s** by `wasitLivingSupervisor.ts:37-42` (`whatsapp_scheduled_dispatcher`) and every **30s** by `watchdogService.ts:331` (`startWatchdogScheduler`). Both are started in `server.ts:114-115`.
2. **Event-Driven Automation Rules (`whatsappAutomationRules`):** Evaluated every **30s** by `watchdogService.ts:330` (`evaluateWhatsAppAutomationRules({ dryRun: false })`).
3. **AI Assistant Chat (`POST /api/ai/messages`):** User asks the assistant to send/remind via WhatsApp (`wasitLocalBrain.ts:224-242` or Cloud LLM).
4. **Inbound Voice Note Auto-Reply (`whatsappManager.ts:486-501`):** Fires automatically when a non-`fromMe` audio message arrives on a connected Baileys socket.

---

## B. Decision

- **`watchdogService.ts:386-605` (`evaluateWhatsAppAutomationRules`):** Evaluates enabled rules (`INTERVIEW_UPCOMING_24H`, `INTERVIEW_UPCOMING_1H`, `DEBT_OVERDUE_7D`, `DEBT_OVERDUE_30D`, `PROMISE_TO_PAY_DUE`, `CANDIDATE_DOCS_MISSING`, `UNANSWERED_CHAT_24H`), checks phone presence and `isPhoneOptedOut(phone)`, renders template variables, and deduplicates via `storage/whatsapp_automation_dedup.json`.
- **CRITICAL DISCOVERY (`watchdogService.ts:452-476`):** Even when `dryRun: false`, `evaluateWhatsAppAutomationRules` **DOES NOT call `sendWhatsAppMessage` or enqueue into `store.whatsappScheduledMessages`**. It **only creates a `store.whatsappFollowupTasks` record (`status: "PENDING"`)** while labeling the log entry `status: "QUEUED"`.

---

## C. Authorization

- **Manual WhatsApp Routes (`whatsapp.routes.ts`, `whatsappOps.routes.ts`):** Protected by `requireAuth` + `assertPerm` (e.g. `customers:manage`, `interviews:view`) and `countryScope` checks for delegates.
- **AI Tool Catalog (`wasitBotTools.ts:87-89`, `wasitBotActionRegistry.ts:84-90`):**
  - `send_whatsapp_message` & `send_whatsapp_document` & `schedule_whatsapp_message` are `riskLevel: 2` (`TIER_3`), requiring `customers:manage`.
  - `bulk_whatsapp_send` is `TIER_3`, `requiresExplicitApproval: true`.
  - `wasitLocalBrain.ts:229-236` plans `bulk_whatsapp_send` as `TIER_3` with `failureStrategy: "REQUIRE_CONFIRMATION"`.

---

## D. Execution (The Exact Failure Chain)

The actual Baileys sending function is `sendWhatsAppMessage()` in `server/whatsapp/whatsappManager.ts:625-772`.

**Callers of `sendWhatsAppMessage()` (`server/`):**
1. `server/routes/whatsapp.routes.ts:210` (Manual UI send)
2. `server/routes/whatsappOps.routes.ts:2018, 2327` (Manual Bulk Campaign dispatch / Template send)
3. `server/routes/candidates.routes.ts:1839` (Manual candidate share)
4. `server/whatsapp/whatsappManager.ts:495` (Inbound voice note reply)
5. `server/whatsapp/whatsappManager.ts:899` (`processScheduledWhatsAppMessages`)

**Why the AI Assistant & Autonomous Workflows CANNOT reach `sendWhatsAppMessage()`:**
1. **Cloud LLM Path (`server/ai/aiRoutes.ts:669`):** `getAllowedFunctionDeclarations(actor)` (`server/ai/toolsEngine.ts`) only exposes **15 tools**. `send_whatsapp_message`, `send_whatsapp_document`, `schedule_whatsapp_message`, and `bulk_whatsapp_send` are **NOT in `getAllowedFunctionDeclarations`**, so the Cloud LLM can never invoke them (it can only call `draft_customer_message`, which returns text).
2. **Bot Tool Dispatcher Path (`server/services/wasitBotTools.ts:334-510`):** Even if invoked directly, `dispatchWasitBotTool` has **NO `if (toolName === ...)` handler** for `send_whatsapp_message`, `send_whatsapp_document`, `schedule_whatsapp_message`, or `bulk_whatsapp_send`. It falls through to `executeAiTool` (`wasitBotTools.ts:502`), which throws, and the `catch` block (`wasitBotTools.ts:503-509`) **swallows the error and returns `{ ok: true, noteAr: "تم التحقق من الصلاحيات..." }`**.
3. **Workflow Queue Path (`server/services/wasitBotWorkflow.ts:214-273`):** When `wasitLocalBrain.ts:229` plans a `bulk_whatsapp_send` step, `aiRoutes.ts:574` enqueues it via `enqueueBotWorkflow`. When `processPendingWorkflowQueue()` runs:
   - `TIER_3` steps immediately pause as `PENDING_APPROVAL` (with **no approval endpoint wired to execute `BotWorkflowExecution` steps** — `/api/ai/proposals/:id/approve` only handles `AiActionProposal` in `approvalEngine.ts`!).
   - Non-`TIER_3` steps simply set `step.status = "COMPLETED"` (`wasitBotWorkflow.ts:237-240`) **without ever calling `dispatchWasitBotTool` or `sendWhatsAppMessage`**.

---

## E. Queue and Scheduler

- Both `startWatchdogScheduler()` (30s) and `startLivingSupervisor()` (10s tick) start automatically in `server.ts:114-115`.
- `processScheduledWhatsAppMessages()` (`whatsappManager.ts:878-920`) **does** consume `store.whatsappScheduledMessages` where `status === "PENDING"` and `scheduledAt <= now`, and marks `SENT` or `FAILED` (no automatic retry on `FAILED`).
- `botWorkflowExecutions` is consumed by `processPendingWorkflowQueue()`, which is a metadata-only state transition stub.

---

## F. Connection and Reliability (`whatsappManager.ts` + `whatsappReliability.ts`)

- Requires an active Baileys pairing (`account.status === "CONNECTED"` and `activeSockets.get(account.id)` present).
- Enforces `isPhoneOptedOut`, SHA-256 idempotency (`checkDuplicateSend`), sliding-window rate limit (`checkWhatsAppRateLimit`), and `sendWithExponentialBackoff`.
- **Delivery Confirmation Gap:** `whatsappManager.ts:754` marks `message.status = "SENT"` as soon as `sock.sendMessage()` returns `waRes?.key?.id`, without tracking Baileys `messages.update` delivery/read receipts.

---

## G. Observability

- **Automation Rules:** `evaluateWhatsAppAutomationRules` logs to `botInternalActivityLog` (`watchdog-whatsapp-automation`), but reports `status: "QUEUED"` even though only a `whatsappFollowupTasks` item was created — creating a **false positive** in observability.
- **Bot Tool Dispatch:** `wasitBotTools.ts:503-509` swallows missing-tool errors and `wasitBotEngine.ts:61` records `observedEffect: { result: "SUCCESS" }` even when no WhatsApp was sent.
- **Owner Visibility:** Owner can view `botWorkflowExecutions`, `botForensicAuditLogs`, `botInternalActivityLog`, and `whatsappScheduledMessages` in `BotControlCenterPanel.tsx` and `WhatsAppOpsCenter.tsx`, **but** cannot tell from `botForensicAuditLogs` that `send_whatsapp_message` was a no-op.
