# Workflow Execution Engine Design (`AI_WORKFLOW_EXECUTION_DESIGN.md`)

## 1. State Machine & Lifecycle
`QUEUED` -> `RUNNING` -> (`PENDING_APPROVAL` | `COMPLETED` | `FAILED` | `DEAD_LETTER` | `CANCELLED`)

- **Real Execution (`processPendingWorkflowQueue`):**
  1. Detects stuck `RUNNING` workflows (if `updatedAt` older than 5 minutes -> marks `FAILED` for retry or `DEAD_LETTER`).
  2. Resolves `actor` from `wf.userId` via `buildAiAuthActor()` (rejects if user deleted/suspended).
  3. Iterates from `wf.checkpointStepIndex`:
     - Looks up `getBotActionPolicy(step.toolName)`.
     - If `policy.riskTier === "TIER_3"` and step is not yet approved -> transitions `wf.status = "PENDING_APPROVAL"`, records `stateHistory`, and pauses without marking `COMPLETED`.
     - Otherwise calls `executeGovernedBotTool(step.toolName, step.args || {}, ...)`!
     - Only marks `step.status = "COMPLETED"` when `result.ok !== false`! If `result.ok === false` or an exception is thrown, records `step.status = "FAILED"`, increments `wf.retryCount`, and transitions to `FAILED` (or `DEAD_LETTER` if `retryCount >= maxRetries`).
- **Explicit Approval & Resume (`approveAndResumeWorkflowExecution`):**
  - Exposed via `POST /api/bot/workflows/:id/approve` (`requireAuth` + `assertPerm(["office:manage", "requests:manage"])`).
  - Records `approvedByUserId`, `approvedAt`, transitions `PENDING_APPROVAL -> RUNNING`, executes the approved `TIER_3` step via `executeGovernedBotTool`, advances `checkpointStepIndex`, and completes remaining steps (or pauses at the next `TIER_3` step).
  - Kept strictly separate from `AiActionProposal` (`approvalEngine.ts`).

