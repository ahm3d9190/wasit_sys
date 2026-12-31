# Security Findings — WASIT ERP

**Audit date:** 2026-12-04  
**Audit type:** Pre-deployment security audit and hardening  
**Scope:** Full repository (`server/`, `src/`, `scripts/`, deployment configuration, dependencies)  
**Method:** Manual code review, configuration review, dependency audit (`npm audit`), secret scanning, and execution of security regression suites.

> Severity uses a qualitative scale aligned with CVSS v4.0. CVSS vectors shown are **estimates** for prioritisation, not certified scores. Every finding below is linked to concrete code or configuration evidence.

## Status legend

| Status | Meaning |
|---|---|
| **Confirmed** | Reproduced by reading the actual code/config; not yet fixed. |
| **Fixed** | Code/config changed and the change is present in the working tree. |
| **Verified** | Fix exercised by an automated test or a runtime check that passed. |
| **Accepted Risk** | Deliberately not changed in this cycle; residual risk documented with compensating controls. |
| **False Positive** | Investigated and found not exploitable / already mitigated. |
| **Blocked** | Cannot be validated in this environment. |

## Severity scale

| Severity | CVSS v4.0 band | Meaning |
|---|---|---|
| Critical | 9.0 – 10.0 | Remote compromise of the whole system or owner account without prerequisites. |
| High | 7.0 – 8.9 | Serious confidentiality/integrity loss, or compromise after a low-cost prerequisite. |
| Medium | 4.0 – 6.9 | Meaningful weakness requiring specific conditions or limited impact. |
| Low | 0.1 – 3.9 | Defence-in-depth or information exposure with low impact. |

---

## Findings summary

| ID | Finding | Severity | CVSS v4.0 (est.) | CWE | OWASP | Status |
|---|---|---|---|---|---|---|
| SEC-01 | Production could seed demo accounts with the public password `Wasit@2026!` (owner included) | Critical | 9.3 | CWE-798, CWE-1188 | A07:2021 | **Fixed / Verified** |
| SEC-02 | Developer portal claim endpoint was reachable unless `NODE_ENV` was exactly `production` | Critical | 9.3 | CWE-306, CWE-1188 | A01:2021, A07:2021 | **Fixed / Verified** |
| SEC-03 | Developer portal privileged actions (reveal staff passwords, DB/SQL/backup) were gated by the developer password only | High | 8.3 | CWE-257, CWE-250 | A01:2021, A04:2021 | **Fixed / Verified** |
| SEC-04 | Developer AI repair tool reset accounts to the known password `Wasit@2026!` | High | 7.2 | CWE-798 | A07:2021 | **Fixed / Verified** |
| SEC-05 | Production boot without `SESSION_SECRET` silently used a local/ephemeral encryption key | High | 7.5 | CWE-321, CWE-1188 | A02:2021 | **Fixed / Verified** |
| SEC-06 | Unauthenticated candidate tracking allowed passport/code enumeration with no rate limit | High | 6.9 | CWE-307, CWE-200 | A01:2021, A04:2021 | **Fixed (rate limit) / Accepted residual** |
| SEC-07 | Known vulnerable dependencies (`xlsx` no fix, `firebase`/gRPC chain, `websocket-driver`) | High | 7.5 | CWE-1104 | A06:2021 | **Fixed / Verified (audit 0)** |
| SEC-08 | Login responses disclosed whether an account exists (user enumeration) | Medium | 6.9 | CWE-204 | A07:2021 | **Fixed / Verified** |
| SEC-09 | `getClientIp()` ignored Express trust-proxy, breaking per-IP rate limits/audit behind a proxy | Medium | 4.8 | CWE-348 | A09:2021 | **Fixed** |
| SEC-10 | Hard-coded legacy AES key fallback decrypts legacy records | Medium | 5.9 | CWE-321 | A02:2021 | **Fixed / Verified** |
| SEC-11 | Production CSP allowed inline scripts and no HSTS header was emitted | Medium | 4.2 | CWE-79, CWE-319 | A05:2021, A03:2021 | **Fixed** |
| SEC-12 | `GET /api/bot/knowledge` lacked a permission check (write routes had one) | Medium | 5.3 | CWE-862 | A01:2021 | **Fixed** |
| SEC-13 | Plaintext password-reset/activation tokens persisted in the JSON state (`rawTokenForDevPreview`) | Medium | 5.3 | CWE-256 | A02:2021 | **Fixed** |
| SEC-14 | Global 50 MB JSON body limit plus large base64 uploads enable memory/DoS pressure | Medium | 5.3 | CWE-400 | A04:2021 | **Fixed** |
| SEC-15 | No CI/CD security gates (dependency/secret/SAST) | Medium | 5.0 | CWE-1104 | A06:2021, A09:2021 | **Fixed** |
| SEC-16 | Public QR intake token `general` is always valid and never expires | Medium | 5.3 | CWE-798 | A01:2021 | **Fixed** |
| SEC-17 | `trust proxy` is enabled unconditionally; correctness depends on real proxy topology | Medium | 4.8 | CWE-348 | A05:2021 | **Fixed** |
| SEC-18 | Backups/state files contain encrypted PII and the developer credential vault | Medium | 5.9 | CWE-311 | A02:2021 | **Accepted Risk** |
| SEC-19 | Firebase web API key tracked in `firebase-applet-config.json` | Low | 3.1 | CWE-798 | A07:2021 | **Fixed** |
| SEC-20 | CSP still allows `'unsafe-inline'` styles and broad `https:` image/connect sources | Low | 3.1 | CWE-79 | A05:2021 | **Accepted Risk** |
| SEC-21 | No MFA for regular staff; developer TOTP is optional until vault setup | Low | 3.7 | CWE-308 | A07:2021 | **Accepted Risk** |

---

## Detailed findings

### SEC-01 — Production could seed demo accounts with a public default password

- **Status:** Fixed / Verified
- **Severity:** Critical — CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H (est. 9.3)
- **CWE:** CWE-798 (Use of Hard-coded Credentials), CWE-1188 (Insecure Default Initialization)
- **OWASP:** A07:2021 Identification and Authentication Failures
- **Evidence (pre-fix):**
  - `server/store.ts` `createInitialSeedState()` created `owner@wasit.sa`, `gm@wasit.sa`, `ops@wasit.sa`, `supervisor@wasit.sa` and others with `hashPasswordSync("Wasit@2026!")`.
  - `ensureManagerAccountIntegrity()` reset the owner/GM hash to `process.env.DEFAULT_OWNER_PASSWORD || "Wasit@2026!"` whenever the stored hash was invalid.
  - `FRESH_OFFICE_SETUP` was empty in `.env.local`, so a new deployment without it produced a working Owner login with a publicly documented password.
- **Impact:** Full takeover of a fresh deployment (owner role, all PII, finance, WhatsApp, developer-adjacent data).
- **Remediation:**
  - Production hosts (`NODE_ENV=production`, `RAILWAY_ENVIRONMENT=production`, or `VERCEL_ENV=production`) are forced into the first-run setup flow (`FRESH_OFFICE_SETUP=true`) unless `SEED_DEMO_DATA=true` is explicitly set.
  - Recovery-password generation in production never falls back to `Wasit@2026!`; it uses `generateSecureRandomPassword()` and mirrors the value into the audited developer vault.
  - `server.ts` re-asserts the same guard before storage initialisation.
- **Verification:** `scripts/verify-pre-deployment-security.ts` boots the store in production mode against an isolated `STORAGE_DIR` and asserts `users.length === 0`, `office.isInitialized === false`, and no hash of `Wasit@2026!` exists. **PASS (8/8 suite).**
- **Residual:** An already-seeded production state file keeps its old accounts until credentials are rotated. Rotation is mandatory in the deployment checklist.

### SEC-02 — Developer portal claim endpoint reachable without exact `NODE_ENV=production`

- **Status:** Fixed / Verified
- **Severity:** Critical — CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H (est. 9.3)
- **CWE:** CWE-306 (Missing Authentication for Critical Function), CWE-1188
- **OWASP:** A01:2021 Broken Access Control, A07:2021
- **Evidence (pre-fix):** `server/devConsole.ts` `POST /api/dev/auth/claim` blocked only when `process.env.NODE_ENV === "production"`. `DEV_CLAIM_TOKEN` was optional and empty. The app is started with `tsx server.ts`, so `NODE_ENV` is frequently unset on PaaS hosts.
- **Impact:** Any network client could claim the vendor console and obtain database/SQL/backup/staff-credential access.
- **Remediation:**
  - Added `isProductionRuntime()` in `server/security.ts` (positive detection via `NODE_ENV`, `RAILWAY_ENVIRONMENT`, `VERCEL_ENV`).
  - Claim is always rejected on production hosts (`DEV_CLAIM_DISABLED_IN_PROD`).
  - Outside an explicit local development runtime (`NODE_ENV=development`) **and** loopback, a configured `DEV_CLAIM_TOKEN` is mandatory (`DEV_CLAIM_TOKEN_REQUIRED`).
- **Verification:** Automated HTTP tests in `scripts/verify-pre-deployment-security.ts` assert 403 + correct error code for production and non-development runtimes. **PASS.**

### SEC-03 — Developer portal privileged actions relied on a single password

- **Status:** Fixed / Verified
- **Severity:** High — CVSS:4.0/AV:N/AC:L/AT:P/PR:L/UI:N/VC:H/VI:H/VA:H (est. 8.3)
- **CWE:** CWE-257 (Storing Passwords in a Recoverable Format), CWE-250 (Execution with Unnecessary Privileges)
- **OWASP:** A01:2021, A04:2021
- **Evidence (pre-fix):** `server/devConsole.ts` `POST /api/dev/accounts/:userId/reveal-password`, `/db/*`, and `/sql/execute` required only `requireDevAuth`. `server/store.ts` `setDevVaultPassword()` stores `encryptSensitiveField(plainPassword)` and `getDevVaultPassword()` decrypts it. The Zero-Trust Vault gate was applied to other developer actions but not these.
- **Impact:** A single developer-password compromise yielded plaintext staff credentials, arbitrary data mutation, and full exports.
- **Remediation:**
  - `verifyZeroTrustVaultGate()` is now enforced on `reveal-password`, `set-password`, `db/tables/:table/rows` (POST/PATCH/DELETE), `sql/execute`, and `sql/snapshots/:id/restore`. Each call requires the server Vault Key **and** a current TOTP code, with the existing 3-strike / 30-minute intrusion freeze.
  - The gate is exported from `server/devVaultController.ts` and reused by `server/devConsole.ts`.
  - `DevAccountsPanel` and `DevDatabasePanel` now open the shared `DevVaultAuthModal` and forward `{ vaultKey, totpCode }` with the request; setup-required (412) and freeze (423) responses are surfaced in the UI with a link to the vault tab.
  - Passwords remain recoverable by design for vendor support, but only after a successful zero-trust step-up.
- **Verification:** `scripts/verify-dev-and-auth.ts` check 9 proves `reveal-password` and `sql/execute` reject requests without Vault Key + TOTP (`400 VAULT_CREDENTIALS_MISSING`), while check 5 proves the same endpoints succeed with valid credentials. **PASS (9/9).**
- **Residual:** Vault Key/TOTP setup is mandatory before any sensitive developer action; deployments must complete it before go-live and restrict `/api/dev` to a management network.

### SEC-04 — Developer AI repair tool reset accounts to a public password

- **Status:** Fixed / Verified
- **Severity:** High — CVSS:4.0/AV:N/AC:L/AT:P/PR:H/UI:N/VC:H/VI:H (est. 7.2)
- **CWE:** CWE-798
- **OWASP:** A07:2021
- **Evidence (pre-fix):** `server/services/wasitDeveloperBotTools.ts` used `const nextPwd = resetPassword || "Wasit@2026!";` during auto-repair.
- **Impact:** An operator or compromised developer session could silently set any account back to a known password.
- **Remediation:** Replaced the fallback with `generateSecureRandomPassword()`; the generated value is stored in the developer vault and audited.
- **Verification:** Generated-password policy/entropy test in `verify-pre-deployment-security.ts` (25 unique values, policy-compliant). **PASS.**

### SEC-05 — Production boot without `SESSION_SECRET` used an ephemeral/file key

- **Status:** Fixed / Verified
- **Severity:** High — CVSS:4.0/AV:N/AC:L/AT:P/PR:L/UI:N/VC:H/VI:N/VA:N (est. 7.5)
- **CWE:** CWE-321 (Use of Hard-coded Cryptographic Key), CWE-1188
- **OWASP:** A02:2021 Cryptographic Failures
- **Evidence:** `server/security.ts` `resolveRuntimeEncryptionKey()` falls back to `storage/.runtime_secret` when `SESSION_SECRET` is empty; `.env.local` has `SESSION_SECRET` empty. In a multi-instance deployment this key is not shared, and a lost `storage/` directory makes encrypted PII unrecoverable.
- **Remediation:** `server.ts` now refuses to start in production when `SESSION_SECRET` is missing or shorter than 32 characters, unless `ALLOW_INSECURE_BOOT=true` is explicitly set (logged as insecure). The runtime key remains file-based only for local development.
- **Verification:** Ran `NODE_ENV=production npx tsx server.ts` with no `SESSION_SECRET`; process exited 1 with `[SECURITY] Refusing to start in production without a strong SESSION_SECRET`. **PASS.**

### SEC-06 — Public candidate tracking allowed enumeration

- **Status:** Fixed (rate limit) / Accepted residual
- **Severity:** High (privacy) — CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:L/VI:N/VA:N (est. 6.9)
- **CWE:** CWE-307 (Improper Restriction of Excessive Authentication Attempts), CWE-200
- **OWASP:** A01:2021, A04:2021
- **Evidence:** `server/routes/public.routes.ts` `GET /api/public/track` matched `trackingToken`, raw `c.code` (`CND-YYYY-NNNN`), or decrypted passport numbers, with no rate limiter.
- **Impact:** Unauthenticated enumeration of candidate name, profession, nationality and pipeline status; passport-guessing oracle.
- **Remediation:** Added a per-IP `BruteForceLimiter` (20 attempts / 10 min, 15 min lock) to `/public/track`. The response remains privacy-minimal (no phone, notes or client data).
- **Residual:** Passport number remains a bearer-style lookup factor by product design. Rate limiting slows but does not eliminate guessing. Long-term: require the full tracking token, or a second factor (DOB + passport).
- **Verification:** Code review + lint/build. `verify-dev-and-auth.ts` covers the adjacent auth surfaces; an endpoint-level rate-limit test is listed in the test plan.

### SEC-07 — Vulnerable dependencies

- **Status:** Fixed / Verified
- **Severity:** High — CVSS v4.0 depends on the vulnerable path (est. 7.5)
- **CWE:** CWE-1104 (Use of Unmaintained Third Party Components)
- **OWASP:** A06:2021 Vulnerable and Outdated Components
- **Evidence (pre-fix):** `npm audit` reported 9 vulnerabilities: 6 high, 2 moderate, 1 low. Full detail in `SECURITY_DEPENDENCIES.md`.
- **Remediation:**
  - Removed the unused `firebase` dependency (no application imports; the tracked `firebase-applet-config.json` was deleted), eliminating the `@grpc/grpc-js`/`websocket-driver` chains.
  - Replaced `xlsx@0.18.5` (no npm fix) with the maintained SheetJS build `xlsx@0.20.3` from the official CDN tarball.
  - Upgraded `esbuild` to `0.28.2` and added an `overrides.uuid` pin (`^11.1.1`) for `exceljs`.
- **Verification:** `npm audit` now reports **0 vulnerabilities** (info/low/moderate/high/critical = 0). `npm run lint` and `npm run build` pass. `xlsx` read/write and `exceljs` buffer generation were smoke-tested under Node.
- **Residual:** The `xlsx` tarball is fetched from `cdn.sheetjs.com`; pin the exact URL and monitor the CDN in CI. The `uuid` override is a transitive pin that must be revisited when `exceljs` updates.

### SEC-08 — Login user enumeration

- **Status:** Fixed / Verified
- **Severity:** Medium — CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:L/VI:N/VA:N (est. 6.9)
- **CWE:** CWE-204 (Observable Response Discrepancy)
- **OWASP:** A07:2021
- **Evidence (pre-fix):** `server/routes/auth.routes.ts` returned distinct messages for `ACCOUNT_NOT_FOUND`, `ACCOUNT_STATUS_*`, and `INVALID_PASSWORD`, and checked status before password verification.
- **Remediation:** Unknown identifier and wrong password now return the identical message `بيانات الدخول غير صحيحة...`; account status is only disclosed after a correct password. Failed-attempt auditing is preserved.
- **Verification:** Updated `scripts/verify-dev-and-auth.ts` asserts both responses are 401 and byte-identical. **PASS (9/9 suite).**

### SEC-09 — Client IP ignored trust proxy

- **Status:** Fixed
- **Severity:** Medium — CVSS:4.0/AV:N/AC:L/AT:P/PR:L/UI:N/VC:N/VI:N/VA:L (est. 4.8)
- **CWE:** CWE-348 (Use of Less Trusted Source)
- **OWASP:** A09:2021
- **Evidence:** `server/middleware/auth.ts` `getClientIp()` returned `req.socket.remoteAddress`, while `server.ts` sets `trust proxy`. Behind Nginx/Railway every caller shares the proxy IP.
- **Impact:** Global login lockout/DoS and inaccurate audit trails; per-IP throttling ineffective.
- **Remediation:** `getClientIp()` now returns `req.ip || req.socket.remoteAddress`, using Express's trust-proxy-validated value. `serverHardening.ts` already used this pattern.
- **Residual:** `trust proxy 1` is still unconditional; operators must ensure exactly one trusted proxy hop (documented in the deployment checklist).

### SEC-10 — Hard-coded legacy AES key

- **Status:** Fixed / Verified
- **Severity:** Medium — CVSS:4.0/AV:N/AC:H/AT:P/PR:L/UI:N/VC:H/VI:N/VA:N (est. 5.9)
- **CWE:** CWE-321
- **OWASP:** A02:2021
- **Evidence (pre-fix):** `server/security.ts` defined `LEGACY_LOCAL_ENC_KEY = sha256("esnad2-wasit-local-vault-key-2026")` and `decryptSensitiveField()` fell back to it when the runtime key failed.
- **Remediation:** Added an idempotent, cycle-safe boot migration (`reencryptLegacyEncryptedFields()` in `server/store.ts`) that walks the loaded state, detects AES-GCM payloads that authenticate against the legacy key, and re-encrypts them with the runtime key. `tryDecryptLegacySensitiveField()` in `server/security.ts` performs the legacy-only probe. The migration runs once per boot and persists only when something changed.
- **Verification:** `scripts/verify-pre-deployment-security.ts` constructs a legacy-key ciphertext, runs the migration, and asserts (a) exactly one field is upgraded, (b) the plaintext still decrypts with the runtime key, and (c) the upgraded payload no longer authenticates with the legacy key. **PASS (8/8).**
- **Residual:** The legacy constant remains in the code as a one-release read fallback so pre-migration backups can still be opened. Remove it after every deployment has booted once and backups have been rotated.

### SEC-11 — Weak production CSP and missing HSTS

- **Status:** Fixed
- **Severity:** Medium — CVSS:4.0/AV:N/AC:H/AT:P/PR:N/UI:R/VC:L/VI:L/VA:N (est. 4.2)
- **CWE:** CWE-79, CWE-319
- **OWASP:** A05:2021, A03:2021
- **Evidence (pre-fix):** `server/core/security/serverHardening.ts` used `script-src 'self' 'unsafe-inline' blob:` in production; no `Strict-Transport-Security` header.
- **Remediation:** Production `script-src` is now `'self' blob:` (no `unsafe-inline`); HSTS (`max-age=31536000; includeSubDomains; preload`) is emitted when the request is HTTPS; `frame-ancestors 'none'` is added when framing is blocked.
- **Verification:** `npm run build` succeeds; Phase 10 suite (`verify-phase10-production.ts`, check C12) passes HTTP security-header assertions.
- **Note:** `style-src` still allows `'unsafe-inline'` because the UI and print pipeline rely on inline styles. Browser-level CSP verification is still recommended (see test plan).

### SEC-12 — Knowledge-base read lacked authorization

- **Status:** Fixed
- **Severity:** Medium — CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:L/VI:N/VA:N (est. 5.3)
- **CWE:** CWE-862 (Missing Authorization)
- **OWASP:** A01:2021
- **Evidence (pre-fix):** `server/routes.ts` `GET /bot/knowledge` had `requireAuth` but no `assertPerm`, while POST/PUT/DELETE/sync required `office:manage` or `assistant:settings:manage`.
- **Remediation:** Added the same `assertPerm(req.auth!, ["office:manage", "assistant:settings:manage"])` to the GET handler.
- **Verification:** Lint/build pass. The only frontend reference is `/bot/knowledge/sync` (POST), which was already protected.

### SEC-13 — Plaintext reset/activation tokens at rest

- **Status:** Fixed
- **Severity:** Medium — CVSS:4.0/AV:N/AC:H/AT:P/PR:L/UI:N/VC:H/VI:N/VA:N (est. 5.3)
- **CWE:** CWE-256 (Plaintext Storage of a Password)
- **OWASP:** A02:2021
- **Evidence (pre-fix):** `server/store.ts` `PasswordResetTokenRecord` and activation-token records included `rawTokenForDevPreview`; `auth.routes.ts` and `office.routes.ts` persisted the raw token alongside its hash.
- **Remediation:** Raw reset/activation tokens are now persisted with `encryptSensitiveField(rawToken)` in `auth.routes.ts` and both `office.routes.ts` creation paths. `server/store.ts` decrypts the value on demand via `resolveInvitationToken()` (with a legacy-plaintext fallback for records written before this change) only when an authorized invitation preview is explicitly requested.
- **Impact removed:** A stolen JSON state/backup no longer yields replayable reset/activation links without the runtime encryption key.
- **Verification:** `npm run lint` and `npm run build` pass; `verify-dev-and-auth.ts` exercises the office invitation/activation flow (9/9).

### SEC-14 — Large request body limit

- **Status:** Fixed
- **Severity:** Medium — CVSS:4.0/AV:N/AC:L/AT:P/PR:L/UI:N/VC:N/VI:N/VA:L (est. 5.3)
- **CWE:** CWE-400 (Uncontrolled Resource Consumption)
- **OWASP:** A04:2021
- **Evidence (pre-fix):** `server.ts` used `express.json({ limit: "50mb" })` and `express.urlencoded({ limit: "50mb" })`.
- **Remediation:** The global JSON limit is now `MAX_JSON_BODY_SIZE` (default **20 MB**, enough for the largest accepted base64 upload of ~11.5 MB), and URL-encoded bodies are capped at **2 MB**. A reverse proxy should enforce the same or a lower cap.
- **Residual:** Authenticated upload endpoints can still allocate up to 20 MB per request; per-route streaming/multipart handling is the next step.

### SEC-15 — No CI/CD security gates

- **Status:** Fixed
- **Severity:** Medium — CVSS:4.0/AV:N/AC:H/AT:N/PR:N/UI:N/VC:L/VI:L/VA:N (est. 5.0)
- **CWE:** CWE-1104
- **OWASP:** A06:2021, A09:2021
- **Evidence (pre-fix):** No `.github/workflows`, Dependabot, secret-scanning or SAST configuration in the repository.
- **Remediation:**
  - Added `.github/workflows/security.yml`: installs with `npm ci`, runs `npm run lint`, `npm run build`, `npm audit --omit=dev --audit-level=high`, and the pre-deployment, dev/auth, phase 10, master-governance, phase 6 and phase 9 security suites against an isolated `STORAGE_DIR`.
  - Added `.github/dependabot.yml` for weekly npm and GitHub Actions updates.
- **Verification:** The workflow mirrors commands that pass locally (`lint` exit 0, `build` exit 0, `npm audit` 0, all suites PASS). CI execution itself must be confirmed after the first push.

### SEC-16 — Permanent `general` public intake token

- **Status:** Fixed
- **Severity:** Medium — CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:L/VI:L/VA:N (est. 5.3)
- **CWE:** CWE-798
- **OWASP:** A01:2021
- **Evidence (pre-fix):** `server/routes/public.routes.ts` accepted `rawToken === "general"` on `GET/POST /public/intake/:token` without an expiry.
- **Remediation:** The legacy `general` token is now conditional on `isGeneralIntakeAllowed()`: it is rejected when `DISABLE_GENERAL_INTAKE=true`, and it expires at `GENERAL_INTAKE_EXPIRES_AT` when set. Existing printed QR codes keep working until the operator opts out.
- **Mitigation retained:** Intake submission remains rate-limited (15 / 15 min per IP) and lands in `INCOMING_QR` for review.

### SEC-17 — Unconditional trust proxy

- **Status:** Fixed
- **Severity:** Medium — CVSS:4.0/AV:N/AC:H/AT:P/PR:N/UI:N/VC:N/VI:N/VA:L (est. 4.8)
- **CWE:** CWE-348
- **OWASP:** A05:2021
- **Evidence (pre-fix):** `server.ts` called `app.set("trust proxy", 1)` unconditionally.
- **Remediation:** Added `resolveTrustProxySetting()` driven by `TRUST_PROXY` (boolean, hop count, or proxy list; default `1` for Railway/Nginx). Operators can set `TRUST_PROXY=false` when the app is exposed directly, preventing `X-Forwarded-For` spoofing.
- **Verification:** `npm run lint`/`npm run build` pass; the deployment checklist documents the required value per topology.

### SEC-18 — Backups/state contain secrets

- **Status:** Accepted Risk
- **Severity:** Medium — CVSS:4.0/AV:N/AC:H/AT:P/PR:H/UI:N/VC:H/VI:N/VA:N (est. 5.9)
- **CWE:** CWE-311 (Missing Encryption of Sensitive Data)
- **OWASP:** A02:2021
- **Evidence:** `storage/esnad2_state.json` contains sessions, encrypted passports, and `devPortal.devCredentialVault`; the deployment guide instructs backing up `storage/`.
- **Impact:** A leaked backup plus a weak/known key yields PII and recoverable credentials.
- **Recommended:** Encrypt backups at rest with a key not stored beside them, restrict access, and rotate `SESSION_SECRET` only with a re-encryption plan.

### SEC-19 — Tracked Firebase web API key

- **Status:** Fixed
- **Severity:** Low — CVSS:4.0/AV:N/AC:H/AT:P/PR:N/UI:N/VC:L/VI:N/VA:N (est. 3.1)
- **CWE:** CWE-798
- **OWASP:** A07:2021
- **Evidence (pre-fix):** `firebase-applet-config.json` was tracked and contained a Firebase web API key and OAuth client ID. The value is redacted in this report.
- **Remediation:** Confirmed no application imports of `firebase` (only an unused UI string), then deleted `firebase-applet-config.json` and removed the `firebase` dependency. The `@grpc/grpc-js` and `websocket-driver` advisories disappeared with it.
- **Verification:** `npm audit` reports 0 vulnerabilities; `git grep` shows no remaining Firebase imports or config references.

### SEC-20 — Broad CSP sources

- **Status:** Accepted Risk
- **Severity:** Low — CVSS:4.0/AV:N/AC:H/AT:P/PR:N/UI:R/VC:L/VI:N/VA:N (est. 3.1)
- **CWE:** CWE-79
- **OWASP:** A05:2021
- **Evidence:** `style-src 'self' 'unsafe-inline'`, `img-src ... https:`, `connect-src 'self' https: wss:`.
- **Impact:** Inline-style injection and data exfiltration to arbitrary HTTPS origins remain possible if an XSS sink exists.
- **Recommended:** Introduce nonces for styles, restrict image/connect hosts to the actual providers (Google APIs, WhatsApp, AI endpoints), and monitor CSP reports.

### SEC-21 — Limited MFA coverage

- **Status:** Accepted Risk
- **Severity:** Low — CVSS:4.0/AV:N/AC:H/AT:P/PR:L/UI:N/VC:L/VI:L/VA:N (est. 3.7)
- **CWE:** CWE-308 (Use of Single-factor Authentication)
- **OWASP:** A07:2021
- **Evidence:** Staff login is password-only; the developer portal supports TOTP but it is optional until vault setup.
- **Recommended:** Offer TOTP for Owner/GM and require it for the developer portal before enabling privileged actions.

---

## Investigated and marked False Positive / already mitigated

| Area | Evidence | Conclusion |
|---|---|---|
| Print/PDF XSS sink (`src/lib/printDocument.ts` `root.innerHTML = ...`) | Phase 10 check C4: print-template XSS payloads are neutralised via `escapeHtml`; server-side sanitizer strips `<script>`, `on*=` and `javascript:`. | **False Positive / Mitigated** |
| Excel formula injection | Phase 10 check C5 verifies `=`, `+`, `-`, `@` neutralisation without corrupting negative numbers. | **Mitigated** |
| AI prompt injection / RBAC escalation | `verify-phase9-security.ts`, `verify-master-security-governance.ts`, Phase 10 C6 pass. | **Mitigated** |
| CSRF on cookie sessions | Double-submit token + Origin/Host validation in `server/middleware/auth.ts`; Phase 10 header/CORS tests pass. | **Mitigated** |
| SQL injection in the developer SQL console | `server/devSqlEngine.ts` parses/whitelists statements, blocks read-only tables, and snapshots mutations; it operates on the JSON store, not raw SQL. | **Mitigated (by design)** |
| Session token theft from storage | Sessions store SHA-256 token hashes, not raw tokens; cookies are HttpOnly/SameSite. | **Mitigated** |
| Password hashing | scrypt with per-password salt and constant-time comparison (`server/security.ts`). | **Mitigated** |
| CORS | Strict same-origin/allowlist policy in `serverHardening.ts`; Phase 10 C12 passes. | **Mitigated** |
| `systemFrozen` bypass | Phase 10 C9–C10 and Phase 6/9 security suites confirm 423 for non-Owner and mutating tools. | **Mitigated** |

---

## Residual risk statement

After this cycle, the two Critical findings that allowed full remote takeover of a fresh deployment are fixed and verified. SEC-03 (developer step-up), SEC-07 (dependencies), SEC-10 (legacy key), SEC-13 (token encryption), SEC-14 (body limits), SEC-15 (CI gates), SEC-16 (general QR token), SEC-17 (trust proxy) and SEC-19 (Firebase) are also fixed. Remaining items are defence-in-depth or operational (SEC-06 rate-limit residual, SEC-18 backup encryption, SEC-20 CSP breadth, SEC-21 staff MFA). None is a same-day, unauthenticated remote-takeover vector on a correctly configured deployment.

**Deployment verdict:** **READY WITH ACCEPTED RISKS** — conditional on the checklist in `SECURITY_DEPLOYMENT_CHECKLIST.md` (strong `SESSION_SECRET`, `NODE_ENV=production`, no demo seeding, completed Vault Key + TOTP setup, restricted `/api/dev`, credential rotation).
