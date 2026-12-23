# Task Plan: Pre-Deployment Security Audit & Hardening (WASIT ERP)

## Goal
Produce an evidence-based pre-deployment security audit of the WASIT ERP codebase, remediate confirmed high-impact issues safely, add regression tests, and issue a defensible deployment-readiness decision with residual risks documented.

## Next Step
None — audit cycle complete. Post-deployment follow-ups are listed in `progress.md`.

## Current Phase
Complete

## Phases

### Phase 1: Discovery & Attack Surface Mapping
- [x] Inventory stack, components, entry points, storage and deployment model
- [x] Map auth/authz, trust boundaries and sensitive assets
- [x] Record baseline findings in findings.md
- **Status:** complete

### Phase 2: Audit (Secrets, AuthN/AuthZ, Input, API, DB, Deps, Config, Business Logic)
- [x] Secrets and credential exposure review
- [x] Authentication and session review
- [x] Authorization / IDOR / tenant-isolation review
- [x] Injection, upload, SSRF and XSS review
- [x] API, database, dependencies and configuration review
- [x] Business-logic and logging review
- **Status:** complete

### Phase 3: Findings Report
- [x] Classify findings with severity, confidence, CWE/OWASP and evidence
- [x] Write SECURITY_FINDINGS.md and SECURITY_AUDIT_REPORT.md
- **Status:** complete

### Phase 4: Remediation
- [x] Fix critical/high findings with minimal safe changes
- [x] Fix medium/low findings where safe
- [x] Document every change in SECURITY_FIXES.md
- **Status:** complete

### Phase 5: Security Testing
- [x] Add regression tests for fixed behaviors
- [x] Run security verification scripts and record real results
- **Status:** complete

### Phase 6: Regression & Build
- [x] Run lint, build and existing verification suites
- [x] Confirm no functional regression from fixes
- **Status:** complete

### Phase 7: Final Review & Deployment Decision
- [x] Re-scan changes, verify fixes, write remaining documents
- [x] Issue READY / READY WITH ACCEPTED RISKS / NOT READY / NOT VERIFIED
- **Status:** complete

## Decisions Made
| Decision | Rationale |
|----------|-----------|
| Use isolated plan under `.planning/2026-12-04-pre-deployment-security-audit/` | Root `task_plan.md` belongs to a different feature stream |
| Do not modify production database or storage state | Task rules forbid destructive/production data operations |
| Do not force dependency upgrades | `npm audit fix --force` is breaking; `xlsx` has no fix |
| Accept SEC-03 (developer step-up) rather than break the dev console | Server-only gating would break the existing UI |
| Keep legacy AES fallback | Removing it would make existing records unreadable |

## Errors Encountered
| Error | Resolution |
|-------|------------|
| Session/host restarted mid-audit | Resumed from persisted plan and findings |
| `verify-dev-and-auth.ts` expected user-enumeration messages | Updated the test to assert the new uniform-failure behavior |
| New security suite failed on cached store module order | Reordered the seed test before router imports |
