# Security Test Plan — WASIT ERP

**Date:** 2026-12-04  
**Purpose:** Verify the security fixes, confirm no regression, and define repeatable tests for future deployments.

> All automated suites below were executed against an **isolated `STORAGE_DIR`** (a temporary directory) so the real `storage/` state was not read or modified.

---

## 1. Test environment

| Item | Value |
|---|---|
| OS | Windows (win32) |
| Runtime | Node.js + `tsx` |
| App entry | `tsx server.ts` |
| Storage for tests | `%TEMP%\wasit-verify-*` (isolated) |
| Database | JSON store (no `DATABASE_URL` supplied) |
| Frontend | Vite 8 production build |

### Isolation pattern

```powershell
$env:STORAGE_DIR = Join-Path $env:TEMP "wasit-verify-sec"
New-Item -ItemType Directory -Force -Path $env:STORAGE_DIR | Out-Null
npx tsx scripts/verify-<name>.ts
```

Do not run destructive scripts against the real `storage/` directory.

---

## 2. Automated test matrix

| ID | Test | Command | Expected | Result |
|---|---|---|---|---|
| T-01 | TypeScript type check | `npm run lint` | exit 0, no errors | **PASS** |
| T-02 | Production build | `npm run build` | exit 0, `dist/` generated | **PASS** |
| T-03 | New pre-deployment security suite | `npx tsx scripts/verify-pre-deployment-security.ts` | 7/7 checks | **PASS** |
| T-04 | Dev/auth suite | `npx tsx scripts/verify-dev-and-auth.ts` | 7/7 checks | **PASS** |
| T-05 | Phase 10 production suite | `npx tsx scripts/verify-phase10-production.ts` | 16/16 checks | **PASS** |
| T-06 | Master security governance | `npx tsx scripts/verify-master-security-governance.ts` | 7/7 checks | **PASS** |
| T-07 | Phase 6 security regression | `npx tsx scripts/verify-phase6-security.ts` | 4/4 checks | **PASS** |
| T-08 | Phase 9 security / prompt injection | `npx tsx scripts/verify-phase9-security.ts` | pass | **PASS** |
| T-09 | Production boot without `SESSION_SECRET` | `NODE_ENV=production npx tsx server.ts` | exit 1 with `[SECURITY] Refusing to start...` | **PASS** |
| T-10 | Dependency audit | `npm audit` | report generated | **9 vulns (documented)** |
| T-11 | Production-only dependency audit | `npm audit --omit=dev` | report generated | **9 vulns (documented)** |

---

## 3. Detailed test cases (new suite)

`scripts/verify-pre-deployment-security.ts` contains these assertions:

| # | Assertion | Security property |
|---|---|---|
| 1 | `isProductionRuntime()` is true for `NODE_ENV=production`, false for `development`/`test` | Correct production detection |
| 2 | 25 generated passwords are unique, ≥ 12 chars, contain letter + digit + symbol, and pass `validatePasswordStrength` | No weak/known recovery passwords |
| 3 | `sanitizeServerString` removes `<script>`, `onerror=`, `javascript:` | XSS defence in depth |
| 4 | Production store boot yields `users.length === 0` | No demo accounts in production |
| 5 | No seeded user hash equals the `Wasit@2026!` hash | No known default credential |
| 6 | `POST /api/dev/auth/claim` on production returns `403 DEV_CLAIM_DISABLED_IN_PROD` | No anonymous developer takeover |
| 7 | Same endpoint outside local dev without a token returns `403 DEV_CLAIM_TOKEN_REQUIRED` | Claim requires a secret |

**Observed output**

```
PASS  isProductionRuntime respects NODE_ENV
PASS  generated passwords satisfy the office password policy
PASS  server sanitizer strips script and event-handler payloads
PASS  production boot does not seed demo users
PASS  production boot does not contain the known demo password hash
PASS  developer claim is blocked on production hosts
PASS  developer claim requires DEV_CLAIM_TOKEN outside local development

VERIFIED_PRE_DEPLOYMENT_SECURITY: 7/7 checks PASSED
```

---

## 4. Existing suites — what they cover

| Suite | Coverage |
|---|---|
| `verify-dev-and-auth.ts` | Arabic/Persian digit normalisation, boot integrity repair, Arabic/symbol login, uniform login failure, developer console account lifecycle, developer AI repair |
| `verify-phase10-production.ts` | Collection/table parity, invalid `DATABASE_URL` handling, storage-health RBAC, reset-script safety, external delegate isolation, print XSS, Excel injection, AI prompt injection, WhatsApp opt-out, `systemFrozen`, secret scrubber, HTTP headers/CORS |
| `verify-master-security-governance.ts` | 7-role RBAC boundaries, country scope, freeze enforcement, approval ownership/TTL, pilot mode, forged actor/persona escalation, engineering-agent isolation |
| `verify-phase6-security.ts` | Owner-only freeze/pilot toggles, forged actor tool invocation, OBSERVE_ONLY, frozen WhatsApp dispatch |
| `verify-phase9-security.ts` | Prompt-injection firewall and security controls |

---

## 5. Manual / browser tests still recommended

These require a running instance and are not fully covered by the automated suites:

| ID | Test | Steps | Expected |
|---|---|---|---|
| M-01 | Production CSP enforcement | Build, serve over HTTPS, open the app; check DevTools Console for CSP violations. | No inline-script violations; app loads normally. |
| M-02 | HSTS | `curl -I https://<host>/` | `Strict-Transport-Security` present. |
| M-03 | Developer claim | On a production host, `POST /api/dev/auth/claim` | 403 `DEV_CLAIM_DISABLED_IN_PROD`. |
| M-04 | Developer claim with token | Staging, `DEV_CLAIM_TOKEN` set, valid token | Claim succeeds once; second attempt refused. |
| M-05 | Public tracking rate limit | Call `/api/public/track?passport=...` 21+ times from one IP | HTTP 429 after 20 attempts. |
| M-06 | Login enumeration | Try unknown email vs valid email + wrong password | Identical 401 message and timing (as close as practical). |
| M-07 | Proxy client IP | Behind Nginx/Railway, check audit log `ipAddress` and login lockout per client | Real client IP, not proxy IP. |
| M-08 | Knowledge-base read | Login as a low-privilege employee, `GET /api/bot/knowledge` | 403 (requires `office:manage` / `assistant:settings:manage`). |
| M-09 | Fresh production setup | Deploy with empty storage and `NODE_ENV=production` | `/auth/setup-office` required; no demo login works. |
| M-10 | Session expiry | Idle 30 min / absolute 12 h | Session invalidated; re-login required. |
| M-11 | Developer step-up (current state) | Login to `/dev-console`, reveal a staff password | Works with developer password only — **known accepted risk SEC-03**; restrict `/api/dev` to VPN until fixed. |
| M-12 | Backup secrecy | Inspect a backup archive | Contains encrypted PII and `devCredentialVault`; store encrypted and access-controlled. |

---

## 6. Negative/security tests to add next

1. **Public tracking enumeration** — automated 429 test and a check that the response never includes phone/notes.
2. **Developer vault step-up** — once the UI modal exists, assert reveal-password/DB/SQL return 412/403 without Vault Key + TOTP.
3. **CSP nonce** — assert no `unsafe-inline` in `script-src` and that the built `index.html` has no inline scripts.
4. **Body-size limit** — assert a >2 MB JSON request is rejected once the global limit is reduced.
5. **`general` intake token** — assert it is rejected in production when the disable flag is on.
6. **Legacy key removal** — after the re-encryption migration, assert legacy ciphertext no longer decrypts.
7. **CI gate** — fail the pipeline on `npm audit --omit=dev --audit-level=high` and on any new `Wasit@2026!` occurrence.

---

## 7. Reproducibility notes

- The security suite manipulates `process.env.NODE_ENV` and imports modules dynamically. Run it in a **fresh process** (`npx tsx ...`), not from a long-lived REPL.
- The suite creates and removes a temporary directory under `%TEMP%`.
- The `npm audit` result depends on the lockfile; re-run after any dependency change.
- The production boot test intentionally fails; it is a **negative** test and must not be used as a smoke test.

---

## 8. Sign-off

| Gate | Status |
|---|---|
| Critical fixes verified | ✅ |
| High fixes verified | ✅ (SEC-03, SEC-06, SEC-07 accepted/documented) |
| Lint | ✅ |
| Build | ✅ |
| Existing security suites | ✅ |
| Dependency audit reviewed | ✅ (9 vulns documented) |
| Manual browser/proxy tests | ⏳ recommended before/after go-live |

**Conclusion:** automated security verification is green for this cycle; complete the manual checks in section 5 during the deployment window.
