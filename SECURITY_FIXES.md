# Security Fixes — WASIT ERP

**Date:** 2026-12-04  
**Companion documents:** `SECURITY_FINDINGS.md`, `SECURITY_TEST_PLAN.md`, `SECURITY_AUDIT_REPORT.md`

This file records every code/configuration change made during the pre-deployment security audit, why it was made, how it was verified, and how to roll it back. No database migration, data deletion, or destructive operation was performed.

---

## Summary

| # | Fix | Severity addressed | Files | Verification |
|---|---|---|---|---|
| FIX-01 | Disable demo-data seeding in production | Critical (SEC-01) | `server/store.ts`, `server.ts` | New security suite |
| FIX-02 | Random recovery passwords in production | Critical (SEC-01) | `server/store.ts`, `server/security.ts` | New security suite |
| FIX-03 | Harden developer claim endpoint | Critical (SEC-02) | `server/devConsole.ts`, `server/security.ts` | New security suite |
| FIX-04 | Remove known-password fallback from AI repair tool | High (SEC-04) | `server/services/wasitDeveloperBotTools.ts` | New security suite |
| FIX-05 | Refuse production boot without strong `SESSION_SECRET` | High (SEC-05) | `server.ts` | Live boot test |
| FIX-06 | Uniform login failure (no user enumeration) | Medium (SEC-08) | `server/routes/auth.routes.ts` | Updated auth suite |
| FIX-07 | Trust-proxy-aware client IP | Medium (SEC-09) | `server/middleware/auth.ts` | Lint/build |
| FIX-08 | Rate-limit public candidate tracking | High (SEC-06) | `server/routes/public.routes.ts` | Lint/build |
| FIX-09 | Require permission on knowledge-base read | Medium (SEC-12) | `server/routes.ts` | Lint/build |
| FIX-10 | Production CSP + HSTS + frame-ancestors | Medium (SEC-11) | `server/core/security/serverHardening.ts` | Build + Phase 10 C12 |
| FIX-11 | Regression tests for the fixes | — | `scripts/verify-pre-deployment-security.ts`, `scripts/verify-dev-and-auth.ts` | Executed (8/8 and 9/9) |
| FIX-12 | Fix edit-and-approve proposal payload field (lint blocker) | Functional | `server/ai/aiRoutes.ts` | `tsc` exit 0 + auth suite 9/9 |
| FIX-13 | Zero-trust Vault Key + TOTP gate on sensitive developer actions | High (SEC-03) | `server/devConsole.ts`, `server/devVaultController.ts`, `src/dev-console/DevAccountsPanel.tsx`, `src/dev-console/DevDatabasePanel.tsx`, `src/dev-console/DevConsoleApp.tsx` | Auth suite check 9 |
| FIX-14 | Dependency cleanup and upgrade | High (SEC-07) | `package.json`, `package-lock.json`, `firebase-applet-config.json` (deleted) | `npm audit` = 0 |
| FIX-15 | Legacy-key ciphertext re-encryption migration | Medium (SEC-10) | `server/security.ts`, `server/store.ts` | Security suite check 8 |
| FIX-16 | Encrypt reset/activation tokens at rest | Medium (SEC-13) | `server/routes/auth.routes.ts`, `server/routes/office.routes.ts`, `server/store.ts` | Lint/build + auth suite |
| FIX-17 | Body-size, trust-proxy and QR-token configuration | Medium (SEC-14/SEC-16/SEC-17) | `server.ts`, `server/routes/public.routes.ts` | Lint/build |
| FIX-18 | CI security gates and Dependabot | Medium (SEC-15) | `.github/workflows/security.yml`, `.github/dependabot.yml` | Mirrors local PASS commands |

---

## FIX-01 — Disable demo-data seeding in production

**Finding:** SEC-01 (Critical)  
**Files:** `server/store.ts`, `server.ts`

### Change
- Added `isProductionRuntime()` to `server/security.ts` (positive detection: `NODE_ENV=production`, `RAILWAY_ENVIRONMENT=production`, or `VERCEL_ENV=production`).
- In `server/store.ts`, at module load:
  ```ts
  if (isProductionRuntime() && process.env.SEED_DEMO_DATA !== "true") {
    process.env.FRESH_OFFICE_SETUP = "true";
  }
  ```
- In `server.ts`, `assertProductionSecurityConfig()` re-asserts the same guard before storage initialisation, so a late `.env` load cannot re-enable demo seeding.
- `createInitialSeedState()` now uses a random hash in production (defence in depth; the function is not reached with users in production).

### Why
A fresh deployment without `FRESH_OFFICE_SETUP=true` previously created Owner/GM/staff accounts with the public password `Wasit@2026!`.

### Verification
`scripts/verify-pre-deployment-security.ts` boots the store with `NODE_ENV=production` in an isolated `STORAGE_DIR` and asserts:
- `store.users.length === 0`
- `store.office.isInitialized === false`
- no user hash matches `Wasit@2026!`

**Result: PASS.**

### Rollback
Revert the two guards. Do **not** roll back in production; use `SEED_DEMO_DATA=true` only in an isolated demo environment.

---

## FIX-02 — Random recovery passwords in production

**Finding:** SEC-01 (Critical)  
**Files:** `server/store.ts`, `server/security.ts`

### Change
- Added `generateSecureRandomPassword()` to `server/security.ts` (18 random bytes, base64url, plus `Aa1!` to satisfy the password policy).
- Added `resolveRecoveryPassword()` in `server/store.ts`:
  - uses `DEFAULT_OWNER_PASSWORD` / `DEFAULT_GM_PASSWORD` when configured;
  - otherwise, in production, generates a random password and mirrors it into the audited developer vault;
  - otherwise (development) keeps `Wasit@2026!` for local convenience.
- `ensureManagerAccountIntegrity()` now uses this helper instead of `|| "Wasit@2026!"`.

### Why
The boot-time integrity repair could silently reset the Owner/GM to a known password.

### Verification
- Generated-password policy/entropy test (25 unique, policy-compliant values): **PASS**.
- Existing `verify-dev-and-auth.ts` check 2 (integrity repair) still passes: **PASS**.

### Rollback
Revert the helper and restore the two `|| "Wasit@2026!"` fallbacks. Not recommended.

---

## FIX-03 — Harden the developer claim endpoint

**Finding:** SEC-02 (Critical)  
**Files:** `server/devConsole.ts`, `server/security.ts`

### Change
`POST /api/dev/auth/claim` now:
1. Rejects all production hosts with `403 DEV_CLAIM_DISABLED_IN_PROD` using `isProductionRuntime()` (not the literal `NODE_ENV` check).
2. Outside an explicit local development runtime (`NODE_ENV=development`) **and** a loopback request, requires `DEV_CLAIM_TOKEN`; otherwise returns `403 DEV_CLAIM_TOKEN_REQUIRED`.
3. Still verifies the token in constant time and still refuses to re-claim a configured portal.

### Why
The app runs via `tsx server.ts`; on PaaS hosts `NODE_ENV` is often unset. The previous literal check left the claim endpoint open to the internet.

### Verification
`scripts/verify-pre-deployment-security.ts` starts the real dev router and asserts:
- `NODE_ENV=production` → `403 DEV_CLAIM_DISABLED_IN_PROD`
- `NODE_ENV=test` without token → `403 DEV_CLAIM_TOKEN_REQUIRED`

**Result: PASS (2/2).**

### Rollback
Revert the guard block. This reopens a Critical vulnerability; do not roll back without an equivalent control.

---

## FIX-04 — Remove known-password fallback from the AI repair tool

**Finding:** SEC-04 (High)  
**File:** `server/services/wasitDeveloperBotTools.ts`

### Change
```ts
// before
const nextPwd = resetPassword || "Wasit@2026!";
// after
const nextPwd = resetPassword || generateSecureRandomPassword();
```
The generated password is stored in the developer vault and the repair is audited.

### Why
An operator or compromised developer session could silently restore a known password on any account.

### Verification
Generated-password policy/entropy test: **PASS**. `verify-dev-and-auth.ts` check 6 (developer AI repair) still passes: **PASS**.

### Rollback
Revert the single line. Not recommended.

---

## FIX-05 — Refuse production boot without a strong `SESSION_SECRET`

**Finding:** SEC-05 (High)  
**File:** `server.ts`

### Change
Added `assertProductionSecurityConfig()` and call it at the start of `startServer()`:
- In production, `SESSION_SECRET` must be present and at least 32 characters, otherwise the process throws and exits 1.
- `ALLOW_INSECURE_BOOT=true` is the only escape hatch; it logs a loud warning.
- Warns if the host looks like production but `NODE_ENV` is not `production`.
- Forces `FRESH_OFFICE_SETUP=true` unless `SEED_DEMO_DATA=true`.

### Why
Without `SESSION_SECRET`, the AES key is derived from `storage/.runtime_secret`, which is instance-local and lost if storage is lost; multi-instance deployments cannot decrypt each other's data.

### Verification
```
NODE_ENV=production npx tsx server.ts   # no SESSION_SECRET
```
Process exited 1 with:
`[SECURITY] Refusing to start in production without a strong SESSION_SECRET (>= 32 chars).`

**Result: PASS.**

### Rollback
Remove the function and its call. Not recommended for production.

---

## FIX-06 — Uniform login failure (no user enumeration)

**Finding:** SEC-08 (Medium)  
**File:** `server/routes/auth.routes.ts`

### Change
- Unknown identifier and wrong password now return the same 401 message: `بيانات الدخول غير صحيحة. يرجى التحقق من المعرف وكلمة المرور.`
- Password verification happens before the account-status check, so `PENDING_ACTIVATION` / suspended status is only disclosed after a correct password.
- Failed-attempt auditing (`ACCOUNT_NOT_FOUND`, `INVALID_PASSWORD`, `ACCOUNT_STATUS_*`) is preserved internally.

### Why
Distinct messages allowed an attacker to confirm valid staff identifiers.

### Verification
Updated `scripts/verify-dev-and-auth.ts` check 4 asserts both responses are 401 and identical. **PASS (6/6 suite).**

### Rollback
Revert the message/order. Not recommended.

---

## FIX-07 — Trust-proxy-aware client IP

**Finding:** SEC-09 (Medium)  
**File:** `server/middleware/auth.ts`

### Change
```ts
// before
return req.socket.remoteAddress || "127.0.0.1";
// after
return req.ip || req.socket?.remoteAddress || "127.0.0.1";
```
`serverHardening.ts` already used `req.ip`; both paths are now consistent.

### Why
Behind Nginx/Railway, `socket.remoteAddress` is the proxy address, so per-IP rate limits and audit logs were wrong.

### Verification
`npm run lint` and `npm run build` pass. Login rate-limit behaviour is covered indirectly by existing auth tests.

### Rollback
Revert the one line. Ensure the proxy topology is documented either way.

---

## FIX-08 — Rate-limit public candidate tracking

**Finding:** SEC-06 (High)  
**File:** `server/routes/public.routes.ts`

### Change
Added `trackingInquiryLimiter` (`BruteForceLimiter`, 20 attempts / 10 min, 15 min lock) and applied it at the start of `GET /api/public/track`. Exceeding the limit returns HTTP 429.

### Why
The endpoint is unauthenticated and matches passport numbers and sequential candidate codes, enabling enumeration.

### Verification
Lint/build pass. Endpoint-level test is listed in `SECURITY_TEST_PLAN.md` as a recommended follow-up.

### Rollback
Remove the limiter. Not recommended.

---

## FIX-09 — Require permission on knowledge-base read

**Finding:** SEC-12 (Medium)  
**File:** `server/routes.ts`

### Change
`GET /bot/knowledge` now calls:
```ts
assertPerm(req.auth!, ["office:manage", "assistant:settings:manage"]);
```
matching the write routes.

### Why
Any authenticated employee could read institutional knowledge sources while writes were restricted.

### Verification
Lint/build pass. The only frontend call is `/bot/knowledge/sync` (POST), already protected.

### Rollback
Remove the `assertPerm` line. Not recommended.

---

## FIX-10 — Production CSP, HSTS and frame-ancestors

**Finding:** SEC-11 (Medium)  
**File:** `server/core/security/serverHardening.ts`

### Change
- Production `script-src` changed from `'self' 'unsafe-inline' blob:` to `'self' blob:`.
- Development keeps `'unsafe-inline' 'unsafe-eval'` for Vite HMR.
- Added `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload` when the request is HTTPS (direct or `X-Forwarded-Proto`).
- Added `frame-ancestors 'none'` when framing is blocked (API paths or `ENFORCE_FRAME_DENY=true`).

### Why
Inline scripts weaken XSS mitigation; HSTS prevents first-visit downgrade.

### Verification
- `npm run build` succeeds.
- `verify-phase10-production.ts` check C12 (HTTP security headers) passes.

### Rollback
Restore `'unsafe-inline'` and remove the HSTS block. Not recommended.

### Note
`style-src` still allows `'unsafe-inline'` because the UI/print pipeline relies on inline styles (documented as SEC-20).

---

## FIX-11 — Regression tests

**Files:** `scripts/verify-pre-deployment-security.ts` (new), `scripts/verify-dev-and-auth.ts` (updated)

### New suite (`verify-pre-deployment-security.ts`) — 8 checks
1. `isProductionRuntime` respects `NODE_ENV`.
2. Generated passwords satisfy the office policy and are unique.
3. Server sanitizer strips script/event-handler payloads.
4. Production boot does not seed demo users.
5. Production boot contains no `Wasit@2026!` hash.
6. Developer claim blocked on production hosts.
7. Developer claim requires `DEV_CLAIM_TOKEN` outside local development.
8. Legacy local-key ciphertext is re-encrypted with the runtime key.

### Updated suite (`verify-dev-and-auth.ts`)
Check 4 asserts a **uniform** login failure and byte-identical responses (no enumeration), replacing the old assertion that required distinct messages. Check 9 asserts the new zero-trust gate rejects `reveal-password` and `sql/execute` without Vault Key + TOTP.

### Run
```bash
npx tsx scripts/verify-pre-deployment-security.ts
npx tsx scripts/verify-dev-and-auth.ts
```

**Result: 8/8 and 9/9 PASS.**

---

## FIX-12 — Fix edit-and-approve proposal payload field

**Files:** `server/ai/aiRoutes.ts`

### Change
```ts
// before
proposal.toolArgs = { ...(proposal.toolArgs || {}), ...body.args };
// after
proposal.payload = { ...(proposal.payload || {}), ...body.args };
```
`AiActionProposal` has no `toolArgs` field; the approval engine executes `proposal.payload`. The old line failed `tsc` and would not have persisted edited arguments into the executed payload.

### Why
This was the last `npm run lint` blocker in the working tree. It also fixes a real edit-and-approve bug: edited arguments are now merged into the field the execution engine reads.

### Verification
- `npm run lint` → **exit 0**.
- `verify-dev-and-auth.ts` check 7 (Edit-and-Approve end-to-end) → **PASS (7/7 suite)**.

### Rollback
Revert to `toolArgs` only if a matching field is added to `AiActionProposal` and the approval engine is changed to read it. Not recommended.

---

## FIX-13 — Zero-trust Vault Key + TOTP gate on sensitive developer actions

**Finding:** SEC-03 (High)  
**Files:** `server/devConsole.ts`, `server/devVaultController.ts`, `src/dev-console/DevAccountsPanel.tsx`, `src/dev-console/DevDatabasePanel.tsx`, `src/dev-console/DevConsoleApp.tsx`

### Change
- Exported `verifyZeroTrustVaultGate()` and `DevAuthedReq` from `server/devVaultController.ts`.
- Added the gate to `POST /accounts/:id/reveal-password`, `POST /accounts/:id/set-password`, `POST/PATCH/DELETE /db/tables/:table/rows`, `POST /sql/execute`, and `POST /sql/snapshots/:id/restore`.
- `DevAccountsPanel` and `DevDatabasePanel` now open `DevVaultAuthModal`, send `{ vaultKey, totpCode }` with the action, and display 412 (setup required) / 423 (frozen) responses.
- `DevConsoleApp` passes `vaultStatus` and an `onGoToVaultSetup` callback to both panels.

### Why
A compromised developer password alone must not expose plaintext staff credentials or allow arbitrary database mutation.

### Verification
`verify-dev-and-auth.ts` check 9: requests without credentials return `400 VAULT_CREDENTIALS_MISSING`; check 5: valid Vault Key + TOTP succeeds. **PASS (9/9).**

### Rollback
Remove the `verifyZeroTrustVaultGate` calls and the modal wiring. Not recommended; it reopens SEC-03.

---

## FIX-14 — Dependency cleanup and upgrade

**Finding:** SEC-07 (High), SEC-19 (Low)  
**Files:** `package.json`, `package-lock.json`, `firebase-applet-config.json` (deleted)

### Change
- Removed unused `firebase` (88 packages) and deleted the tracked `firebase-applet-config.json`.
- Replaced `xlsx@0.18.5` with `xlsx@0.20.3` from the official SheetJS CDN tarball.
- Upgraded `esbuild` to `0.28.2`; added `overrides.uuid = "^11.1.1"` for `exceljs`.

### Verification
`npm audit` reports **0 vulnerabilities**; `xlsx` read/write and `exceljs` buffer generation smoke-tested; `npm run lint` and `npm run build` pass.

### Rollback
`npm install firebase@13.4.0 xlsx@0.18.5` and remove the override — not recommended (reintroduces known vulnerabilities).

---

## FIX-15 — Legacy-key ciphertext re-encryption migration

**Finding:** SEC-10 (Medium)  
**Files:** `server/security.ts`, `server/store.ts`

### Change
- Added `tryDecryptLegacySensitiveField()` (legacy-key-only probe).
- Added `reencryptLegacyEncryptedFields()` and invoked it from `getStore()` before the state is returned. Only AES-GCM-shaped strings that authenticate with the legacy key are upgraded; the state is persisted once.

### Verification
`verify-pre-deployment-security.ts` check 8 builds a legacy ciphertext, runs the migration, and asserts the payload is upgraded, decrypts with the runtime key, and no longer authenticates with the legacy key. **PASS (8/8).**

### Rollback
Remove the migration call. Existing legacy records remain readable through the fallback.

---

## FIX-16 — Encrypt reset/activation tokens at rest

**Finding:** SEC-13 (Medium)  
**Files:** `server/routes/auth.routes.ts`, `server/routes/office.routes.ts`, `server/store.ts`

### Change
- Persist `rawTokenForDevPreview` as `encryptSensitiveField(rawToken)` in password-reset and both invitation paths.
- Added `resolveInvitationToken()` in `server/store.ts` to decrypt on demand, with a legacy-plaintext fallback, used only by `toPublicUser(..., includeInvitePreview)`.

### Verification
`npm run lint`/`npm run build` pass; `verify-dev-and-auth.ts` exercises invitation/activation flows (9/9).

### Rollback
Revert to plaintext persistence — not recommended.

---

## FIX-17 — Body-size, trust-proxy and QR-token configuration

**Findings:** SEC-14, SEC-16, SEC-17 (Medium)  
**Files:** `server.ts`, `server/routes/public.routes.ts`

### Change
- `express.json` limit is `MAX_JSON_BODY_SIZE` (default 20 MB); `express.urlencoded` is 2 MB.
- `resolveTrustProxySetting()` honours `TRUST_PROXY` (boolean / hop count / proxy list; default 1).
- Added `isGeneralIntakeAllowed()`: `DISABLE_GENERAL_INTAKE=true` disables the legacy `general` token; `GENERAL_INTAKE_EXPIRES_AT` gives it an expiry.

### Verification
`npm run lint`/`npm run build` pass.

### Rollback
Restore the previous constants/env behaviour.

---

## FIX-18 — CI security gates and Dependabot

**Finding:** SEC-15 (Medium)  
**Files:** `.github/workflows/security.yml` (new), `.github/dependabot.yml` (new)

### Change
- CI runs `npm ci`, `npm run lint`, `npm run build`, `npm audit --omit=dev --audit-level=high`, and the pre-deployment, dev/auth, phase 10, master-governance, phase 6 and phase 9 security suites against an isolated `STORAGE_DIR`.
- Dependabot checks npm and GitHub Actions weekly.

### Verification
All commands pass locally; the workflow must be confirmed on the first push.

### Rollback
Delete the workflow files.

---

## Files changed (working tree)

```
server.ts
server/security.ts
server/store.ts
server/devConsole.ts
server/devVaultController.ts
server/middleware/auth.ts
server/routes.ts
server/routes/auth.routes.ts
server/routes/office.routes.ts
server/routes/public.routes.ts
server/core/security/serverHardening.ts
server/services/wasitDeveloperBotTools.ts
server/ai/aiRoutes.ts                       (FIX-12)
src/dev-console/DevAccountsPanel.tsx        (FIX-13)
src/dev-console/DevDatabasePanel.tsx        (FIX-13)
src/dev-console/DevConsoleApp.tsx           (FIX-13)
package.json                                (FIX-14)
package-lock.json                           (FIX-14)
firebase-applet-config.json                 (deleted, FIX-14)
.github/workflows/security.yml              (new, FIX-18)
.github/dependabot.yml                      (new, FIX-18)
scripts/verify-pre-deployment-security.ts   (new)
scripts/verify-dev-and-auth.ts              (updated assertion + check 9)
SECURITY_FINDINGS.md                        (new)
SECURITY_AUDIT_REPORT.md                    (rewritten)
SECURITY_FIXES.md                           (new)
SECURITY_TEST_PLAN.md                       (new)
SECURITY_DEPENDENCIES.md                    (new)
SECURITY_DEPLOYMENT_CHECKLIST.md            (new)
```

No database migration, no data deletion, and no destructive command was executed. All verification suites ran against an isolated `STORAGE_DIR`.
