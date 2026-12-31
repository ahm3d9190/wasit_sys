# WASIT ERP — AI Security, RBAC & Data Governance Report

## 1. Executive Summary
This report covers Stage G (Part 14 — Security, RBAC & Data Governance Regression) for WASIT ERP AI Core Foundation.
All 7 canonical RBAC roles, Owner sovereign boundaries, General Manager restrictions, External Delegate `countryScope` isolation (across tools, Command Center awareness/incidents, and Experience Memory), `systemFrozen` kill-switch enforcement, approval expiration & revocation, Pilot Mode (`OBSERVE_ONLY`), forged-actor & persona-escalation defenses, and Engineering Agent patch isolation were inspected and verified.

## 2. Verified Security Vulnerability Fixed
- **Finding (`server/ai/approvalEngine.ts` — `approveAndExecuteProposal`)**:
  - Previously, `approveAndExecuteProposal()` did not check `store.office?.settings?.systemFrozen` before executing an already-created `PENDING` `AiActionProposal`. A proposal created prior to an emergency system freeze could still be approved and executed while the system was frozen.
  - **Remediation**: Added an explicit `store.office?.settings?.systemFrozen` guard in `approveAndExecuteProposal()` (`server/ai/approvalEngine.ts`) that throws `AuthorizationError` and blocks execution whenever the system is frozen.

## 3. RBAC Matrix Across All 7 Roles
Verified against `src/shared/permissionCatalog.ts`, `server/store.ts`, `server/ai/rbacPolicy.ts`, and `server/services/wasitBotEngine.ts`:

| Role | Identity / Seeded User | Allowed Domains / Capabilities | Strictly Restricted / Sovereign Boundaries |
| :--- | :--- | :--- | :--- |
| **Owner** | `user-owner` (`OfficeProfile.ownerId`, `isOfficeOwner: true`) | Full access to all modules, finance, audit, settings, reports, `toggle_system_freeze`, `setPilotMode`, `reviewEngineeringProposal` | None (`restrictedModules: []`) |
| **General Manager** | `user-gm` (`role-gm`, `OFFICE_MANAGER`) | Operational modules, `finance:view`, `audit:view`, `reports:letterhead:manage`, `assistant:settings:manage`, unlimited AI quota | Lacks `office:manage`, `users:manage`, `roles:manage`; blocked from `toggle_system_freeze`, `setPilotMode`, `reviewEngineeringProposal`, `/api/bot/control-center`, `/api/bot/pilot-mode` |
| **Operations Manager** | `user-om` (`role-om`) | `requests:view/manage`, `candidates:view/manage`, `interviews:*`, `external:procedures:view`, `reports:view` | Lacks `finance:view`, `customers`, `office`, `audit:view`, sovereign controls |
| **Supervisor** | `user-sup` (`role-sup`) | `external:*` (procedures, stage updates, handover complete, cancel, records edit), `candidates:view`, `requests:view` | Lacks `finance`, `customers`, `interviews:view`, `audit:view`, sovereign controls |
| **Representative (External Delegate)** | `user-rep` (`role-rep`) | `external:procedures:view/manage`, `external:stage:update`, `candidates:view/manage` (strictly within `countryScope` when scoped) | Lacks `external:handover:complete`, `external:cancel`, `requests`, `customers`, `finance`, `audit:view`, sovereign controls |
| **Candidate Officer** | `user-co` (`role-co`) | `candidates:*`, `requests:view`, `logs:section:view` | Lacks `procedures`, `customers`, `interviews:view`, `finance`, `audit:view`, sovereign controls |
| **Customer Service** | `user-cs` (`role-cs`) | `customers:view/manage`, `requests:view/manage`, `candidates:view`, `interviews:*` | Lacks `procedures`, `finance`, `audit:view`, sovereign controls |

## 4. Governance & Isolation Controls Verified
1. **External Delegate `countryScope` Isolation**:
   - `matchesActorCountryScope()` normalizes Arabic/English country aliases (e.g. `الفلبين` / `Philippines` vs `كينيا` / `Kenya`).
   - `query_system_data` filters candidates, requests, and procedures to the delegate's assigned country.
   - `getExecutiveIntelligenceOverview()` / `buildUniversalAwarenessSnapshot()` sets `scopedCountry`, hides `financialIntelligence` (`visible: false`), and filters `incidents` by `countryScope`.
   - `approveIncidentAction()` revalidates `countryScope` at execution time and rejects cross-country approvals.
   - `queryEpisodicMemory()` and `queryExperienceMemory()` / `getExperienceMemoryById()` (`server/services/wasitBotMemory.ts`) isolate cross-country memory records.
2. **`systemFrozen` Emergency Kill-Switch**:
   - Blocks mutating bot tools (`wasitBotTools.ts`), pending proposal approvals (`approvalEngine.ts`), incident action approvals (`wasitCentralIntelligence.ts`), and outbound WhatsApp messages (`whatsappManager.ts`) even for the Owner, while allowing read-only queries and Owner-only `toggle_system_freeze`.
3. **Approval Ownership, TTL Expiration, L4 Confirmation & Revocation**:
   - Cross-user approval/rejection of `AiActionProposal` is rejected (`AuthorizationError`).
   - Expired proposals (`expiresAt < now`) transition to `EXPIRED` and throw `ValidationError`.
   - Rejected proposals (`REJECTED`) and dismissed incidents (`DISMISSED`) cannot be subsequently approved/executed.
   - L4 proposals enforce `reason.length >= 4` and exact `confirmedCode` match.
4. **Pilot Mode (`OBSERVE_ONLY`)**:
   - `setPilotMode()` is strictly Owner-only.
   - In `OBSERVE_ONLY`, `runCentralIntelligenceCycle()` disables autonomous low-risk writes and `approveIncidentAction()` rejects execution.
5. **Forged Actor & Persona Escalation**:
   - Unprivileged/forged actors are rejected from `send_whatsapp_message`, `query_audit_logs`, `toggle_system_freeze`, `setPilotMode`, and `reviewEngineeringProposal`.
   - `clampPersonaForActor()` clamps unauthorized `auditor`, `matcher`, and `communications` persona requests back to `operations`.
6. **Engineering Agent Patch Isolation (`server/services/wasitEngineeringAgent.ts`)**:
   - All `EngineeringProposal` records are created with `autoApplied: false` and `status: "PENDING_OWNER_REVIEW"`.
   - `assertSafeEngineeringTargetFiles()` blocks any patch targeting `auth`, `rbac`, `security`, `taxCalculator`, `finance`, `ledger`, `approvalEngine`, `store.ts`, or `.env` (`FORBIDDEN_TARGET_DOMAIN`).
   - `reviewEngineeringProposal()` enforces Owner-only review.

## 5. Verification Results
- `npx tsx scripts/verify-master-security-governance.ts`: **PASS** (`VERIFIED_MASTER_SECURITY_GOVERNANCE: 7/7 checks PASSED`)
- `npx tsx scripts/verify-phase6-security.ts`: **PASS** (`ALL 4/4 PHASE 6 SECURITY REGRESSION CHECKS PASSED`)
- `npm run lint` (`tsc --noEmit`): **0 errors** in `server/ai/approvalEngine.ts` and `scripts/verify-master-security-governance.ts` (remaining global errors are only in `@uiux`'s in-progress `src/components/ai/BotControlCenterPanel.tsx`).
