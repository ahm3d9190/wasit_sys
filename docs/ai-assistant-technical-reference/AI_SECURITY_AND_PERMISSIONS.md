# AI Security, RBAC, Isolation & Approval Boundaries (`AI_SECURITY_AND_PERMISSIONS.md`)

## 1. Authentication & Actor Construction (`server/ai/rbacPolicy.ts`)
- Every `/api/ai/*` and `/api/bot/*` endpoint requires `requireAuth` (`server/middleware/auth.ts`).
- `buildAiAuthActor(req.auth)` constructs an immutable `AiAuthActor` containing `userId`, `roles`, `permissions`, `isOwner`, `assignedCountry`, `countryScopedAccess`, `maskFinancials`, `maskPhones`, and `ipAddress`.
- **Owner / GM Bypass Rules:** `isOwner` bypasses permission checks for control-center, system freeze, and conversation audit (`GET /api/bot/audit-conversations` is **Owner-only**), while General Manager receives explicit role permissions (`office:profile:update`, etc.) without bypassing Owner-sovereign gates.

## 2. Pre-Model Firewall & Prompt Injection Defense
- `evaluatePreModelFirewall()` (`server/ai/localQueryEngine.ts`) blocks requests targeting modules outside `isSectionPermitted(actor, section)` before any LLM call and logs `AI_ACCESS_DENIED` (`aiRoutes.ts:533`).
- `securityScrubber.ts` wraps record payloads with `wrapUntrustedData()` and scrubs phones/passports/API keys via `scrubSensitiveText()` when `maskPhones` or `maskFinancials` is active.

## 3. Data Isolation (`countryScope` & Employee Memory)
- **Country Scope:** `matchesActorCountryScope()` filters candidates, requests, interviews, and procedures in `toolsEngine.ts`, `wasitBotTools.ts`, and `localQueryEngine.ts`.
- **Employee Context Isolation:** `wasitContextMemory.ts` keys sessions by `${userId}:${threadId}`. `aiRoutes.ts` verifies `thread.userId === actor.userId`.
- **Note on PostgreSQL RLS:** The runtime uses JSON-file persistence (`server/store.ts`), not PostgreSQL RLS; all isolation is enforced in the Express application layer.

## 4. Two-Step Approval & Risk Tiers
- **Active Proposal Engine (`approvalEngine.ts`):** Handles 4 `AiActionProposal` types (`propose_create_reminder`, `propose_add_customer_interaction`, `propose_update_procedure_stage`, `propose_adjust_request_quantity`) with `computeEntityVersionHash` optimistic concurrency.
- **Bot Action Registry (`wasitBotActionRegistry.ts`):** Classifies tools into `TIER_1` (read/note), `TIER_2` (reversible edit), and `TIER_3` (financial/bulk WhatsApp/employee account).
- **Gap:** `BotWorkflowExecution` (`PENDING_APPROVAL` for `TIER_3`) has no approval execution endpoint wired to `approvalEngine.ts`.
