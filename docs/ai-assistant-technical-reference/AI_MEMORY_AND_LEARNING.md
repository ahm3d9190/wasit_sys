# Memory & Learning Architecture (`AI_MEMORY_AND_LEARNING.md`)

## 1. Three-Layer Memory Architecture

1. **Short-Term Contextual Memory (`server/services/wasitContextMemory.ts`):**
   - **Storage:** In-memory `Map<string, EmployeeContextSession>` keyed by `${userId}:${threadId}`.
   - **TTL:** 30 minutes (`CONTEXT_TTL_MS = 30 * 60_000`).
   - **Isolation:** Strictly keyed by `userId` and `threadId`; one employee can never resolve another employee's ordinal references (`الأول`, `الثاني`, `له`, `هذا العميل`).
   - **Limitation:** Ephemeral (cleared on server restart).
2. **Long-Term Semantic, Episodic & Synonym Memory (`server/services/wasitBotMemory.ts`):**
   - **Semantic Notes (`store.botMemoryNotes`):** Scoped as `"USER"` (private to `userId`) or `"OFFICE_POLICY"` (Owner-authored office-wide rules).
   - **Episodic Memory (`store.botEpisodicMemory`):** Records executed action outcomes (`SUCCESS`/`FAILED`, `entityCodes`, `summaryAr`), capped at 400 entries.
   - **Taught Synonyms (`store.botLearnedSynonyms`):** Created via Arabic `TEACH_RULE` (`عندما أقول X أقصد Y` in `aiRoutes.ts:590-607`), auto-approved if `actor.isOwner`, otherwise pending Owner approval via `PATCH /api/bot/synonyms/:id`.
3. **Institutional Knowledge Base (`server/services/wasitBotV3Engine.ts` + `aiRoutes.ts`):**
   - `store.aiCustomKbEntries`: Custom Q&A/policy articles managed by Owner.
   - `store.botKnowledgeSources`: Automatically indexed from ERP data (`syncInstitutionalKnowledgeBase` in `wasitBotV3Engine.ts:398`) and searched via `searchInstitutionalKnowledge`.

---

## 2. Learning, Skill Distillation & Rollback (`wasitSelfLearningEngine.ts` & `wasitBotV3Engine.ts`)

1. **Operational Pattern Mining (`wasitSelfLearningEngine.ts`):**
   - Runs every 15 minutes via `wasitLivingSupervisor.ts:58-64` (`self_learning_scheduler`) or manually via `POST /api/bot/learning/run`.
   - Deterministic heuristics detect repeated procedure delays, candidate rejection spikes, and frequent intents, storing `BotLearnedPattern` entries (`PENDING_REVIEW` -> Owner `APPROVED` / `REJECTED` via `PATCH /api/bot/learning/patterns/:id`).
2. **V3 Conversation Archival & Skill Distillation (`wasitBotV3Engine.ts`):**
   - When a conversation ends or is archived (`POST /api/bot/conversations/new`), `finalizeAndEnqueueConversation()` enqueues a `BotLearningQueueItem` into `store.botLearningQueue`.
   - `processBotLearningQueue()` runs every 20 seconds via `wasitLivingSupervisor.ts:70-75`, distilling reusable `BotLearnedSkill` rules (`distillConversationOffline`), with versioned rollback (`PATCH /api/bot/skills/:id`).
   - **Limitation:** Cross-model distillation uses deterministic keyword/pattern extraction offline rather than an external teacher LLM distillation call unless explicitly invoked.

---

## 3. Employee Isolation & Retention Rules

- **Thread Ownership:** `aiRoutes.ts` checks `thread.userId === actor.userId` on `GET /threads/:id`, `DELETE /threads/:id`, and `POST /messages`.
- **Owner Audit Boundary:** Only `isOwner` can access `GET /api/bot/audit-conversations` (`listAuditableEmployeeThreads`), and every audit view is recorded in `botInternalActivityLog`.
- **Retention:** `botEpisodicMemory` is capped at 400 items; `botInternalActivityLog` is capped; `wasitContextMemory` expires after 30 minutes.
