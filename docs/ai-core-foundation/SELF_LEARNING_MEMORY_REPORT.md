# Self-Learning Memory Report (Stage E & F — Persistent Experience Memory)

## 1. Overview
`server/services/wasitBotMemory.ts` now implements **Layer 3: Persistent Experience Memory** alongside existing Layers 1 (Episodic Event Memory) and 2 (Taught Semantic Rules & Dialectal Synonyms), without modifying `src/shared/types.ts`.

## 2. Experience Memory Schema (`ExperienceMemoryRecord`)
Each record persisted in `store.botExperienceMemory` (`esnad2_state.json`, bounded to `1000` records) captures:
- **Operational Trace**: `operationalSituation`, `context`, `relevantEventIds`, `detectedProblem`, `hypothesis`, `decision`, `authorizedAction`, `executionResult`, `verificationResult`.
- **Feedback & Lessons**: `humanFeedback` (`rating` 1..5, `approved`, `reviewerUserId`, `reviewerName`, `comment`, `reviewedAt`), `lessonsLearned` (`string[]`, sensitive-text scrubbed).
- **Confidence & Lifecycle**: `confidence` (clamped `0..1`), `status` (`RAW_OBSERVATION | UNVERIFIED_HYPOTHESIS | VERIFIED_EXPERIENCE | APPROVED_KNOWLEDGE | DEPRECATED`).
- **Provenance**: `source`, `reliability` (`0..1`), `version`, `reviewStatus` (`PENDING | APPROVED | REJECTED | NEEDS_REVISION`), `expiresAt`, `authoredByUserId`, `authoredByRole`, `rollbackFromVersion`, and deprecation metadata (`deprecationReason`, `deprecatedAt`, `deprecatedByUserId`).
- **Isolation**: `countryScope` (`null` / `"GLOBAL"` or country token) and `isSensitive` (`boolean`).
- **Versioning**: `versionHistory` (`ExperienceMemoryVersionSnapshot[]`) storing immutable pre-change snapshots.

## 3. Country-Scope Isolation (`queryExperienceMemory` & `getExperienceMemoryById`)
Visibility is enforced via `isExperienceMemoryVisibleToActor(record, actor)` using `matchesCountryScope` from `server/middleware/auth.ts`:
- **Office Owner** (`isOfficeOwner: true`): full visibility.
- **External Delegates** (`countryScopedAccess: true` or `DELEGATE`/`مندوب` role):
  - Country-scoped records: visible **only** when `actor.delegateCountry` is non-empty and matches `record.countryScope`.
  - Global records (`null` or `"GLOBAL"`): visible **only** when `!record.isSensitive` **and** `record.provenance.authoredByUserId === actor.userId`.

## 4. Lifecycle Operations
- `recordExperienceMemory(input)`: creates v1 record, scrubs sensitive text, persists via `saveStore()`.
- `updateExperienceMemoryVersion(id, patch, actorUserId, changeReason)`: snapshots prior version, increments `provenance.version`, updates fields.
- `submitExperienceHumanFeedback(id, feedback)`: promotes approved records to `APPROVED_KNOWLEDGE` (bounded confidence update) or deprecates low-rated rejections (`rating <= 2`).
- `deprecateExperienceMemory(id, reason, actorUserId)`: marks `DEPRECATED` (excluded from default `queryExperienceMemory` unless `includeDeprecated: true`).
- `rollbackExperienceMemory(id, targetVersion, actorUserId)`: restores target snapshot while incrementing `provenance.version` and setting `rollbackFromVersion`.
- `expireStaleExperienceMemory(nowMs)`: marks records past `provenance.expiresAt` as `DEPRECATED` (`EXPIRED`), while `queryExperienceMemory` also filters expired records dynamically.

## 5. Verification Summary
Verified via `npx tsx scripts/verify-master-memory-learning.ts` (exit `0`, `5/5` checks passed):
- Disk reload persistence confirmed in an isolated child Node/tsx process reading `esnad2_state.json`.
- External Delegate cross-country and sensitive-global isolation confirmed.
- Versioning, human feedback approval, deprecation, rollback to v1, and expiration confirmed.
