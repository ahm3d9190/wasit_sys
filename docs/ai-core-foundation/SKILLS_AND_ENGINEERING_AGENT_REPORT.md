# Governed Skills Registry & Isolated Engineering Agent Report

## 1. Governed Skills & Tools Registry (`server/services/wasitSkillRegistry.ts`)
- **Schema & Metadata:** Every skill stores `id`, `name`, `description`, `version`, `requiredTools`, `requiredPermissions`, `inputSchema`, `outputSchema`, `riskTier` (`TIER_1 | TIER_2 | TIER_3`), `testSuiteStatus` (`UNTESTED | PASSING | FAILING`), `executionHistory` (bounded to 50), `approvalRequired`, `enabled`, and `versionHistory` (bounded to 20).
- **Persistence:** Stored in `bot_skill_registry.json` under `getActiveStorageDir()`.
- **Safety Gates (`executeRegisteredSkill`):**
  1. **Test Gate:** Blocks any skill with `testSuiteStatus !== "PASSING"` (`UNTESTED_OR_FAILING_SKILL`). Updating a skill automatically resets `testSuiteStatus` to `UNTESTED`.
  2. **Enablement Gate:** Blocks disabled skills (`SKILL_DISABLED`).
  3. **RBAC Gate:** Enforces `requiredPermissions` via `hasAllAiPerms` (unless `actor.isOwner`).
  4. **Approval Gate:** Blocks `approvalRequired` skills when `approvalGranted !== true`.
  5. **Input Schema Gate:** Validates required fields and primitive/array types before tool dispatch.
- **Versioning & Rollback:** `registerOrUpdateSkill` snapshots prior versions; `rollbackSkillVersion` restores a target version cleanly (Owner/GM only).

## 2. Isolated Engineering Self-Improvement Agent (`server/services/wasitEngineeringAgent.ts`)
- **Read-Only Diagnostics (`runEngineeringDiagnostics`):**
  - Inspects `getSupervisorHealthSnapshot()`, `getWalLifecycleStats()`, `queryBotInternalLog({ status: "FAILED" })`, and `WASIT_BOT_TOOL_CATALOG` coverage.
  - Detects `DEAD_LETTER_GROWTH`, `SLOW_INTELLIGENCE_CYCLE`, `STALE_WAL`, `UNIMPLEMENTED_TOOL_CATALOG`, `WORKER_INSTABILITY`, and `INTERNAL_ERROR_SPIKE`.
- **Hard Guardrails (`createIsolatedEngineeringProposal` & `reviewEngineeringProposal`):**
  1. `autoApplied` is strictly `false` — proposals never mutate source code or production state.
  2. `FORBIDDEN_TARGET_DOMAIN` blocks any proposal targeting `auth`, `rbac`, `security`, `taxCalculator`, `finance`, `ledger`, `approvalEngine`, `store.ts`, or `.env`.
  3. Explicit Owner-only review (`actor.isOwner`) is enforced on `reviewEngineeringProposal`.
- **Persistence:** Proposals are stored in `engineering_proposals.json` under `getActiveStorageDir()`.

## 3. Verification
- Executed `npx tsx scripts/verify-master-skills-engineering.ts` (7/7 assertions covering tool validation, untested-skill execution blocking, RBAC discovery & execution gating, versioning & rollback, diagnostics detection, forbidden-domain blocking, and Owner-only proposal review).
- Executed `npm run lint` (`tsc --noEmit`).
