# Security Audit Report — WASIT ERP

**Project:** WASIT ERP (recruitment-agency ERP + WhatsApp operations + AI assistant)  
**Audit date:** 2026-12-04  
**Auditor:** Automated security review (OpenCode agent)  
**Report status:** Final for this pre-deployment cycle  
**Supersedes:** the earlier `SECURITY_AUDIT_REPORT.md` dated 2026-12-03 (Phase 10 self-assessment). This report independently re-verified the controls and adds deployment-specific findings.

---

## 1. Executive summary

The application is a mature Express + React/TypeScript ERP with a strong baseline: scrypt password hashing, opaque server-side sessions, CSRF double-submit, RBAC with sovereign Owner permissions, field-level encryption, brute-force limiting, audit logging, a system-freeze control, and extensive existing verification suites.

The audit found **two Critical** issues that could give an attacker full control of a fresh deployment:

1. **Production could seed demo accounts with the publicly known password `Wasit@2026!`**, including the Owner.
2. **The developer portal claim endpoint was reachable unless `NODE_ENV` was exactly `production`**, allowing an anonymous attacker to claim the vendor console on a PaaS host that omitted `NODE_ENV`.

Both are **fixed and verified** with automated tests. Two additional High issues were fixed: the developer AI repair tool no longer resets accounts to a known password, and production now refuses to boot without a strong `SESSION_SECRET`.

The remaining High items are documented as **accepted risks** with compensating controls: developer-portal step-up MFA for reveal-password/DB/SQL (requires a UI change), vulnerable dependencies (`xlsx` has no npm fix), public tracking residual enumeration, and backup/state secrecy.

**Final verdict: READY WITH ACCEPTED RISKS**, conditional on the deployment checklist.

---

## 2. Scope and method

### In scope
- Authentication, sessions, CSRF, password reset, account lifecycle.
- Authorization: RBAC, sovereign permissions, country scope, IDOR/BOLA/BFLA on route handlers.
- Public/unauthenticated endpoints (QR intake, candidate tracking, health, runtime policy, developer claim).
- Developer portal (`/api/dev/*`), SQL engine, database browser, backups, credential vault.
- Input handling: JSON body sanitisation, file/upload parsing, XSS sinks, Excel formula injection.
- Secrets and configuration: `.env*`, tracked config, encryption key management, deployment files.
- Data protection: encryption at rest, PII handling, audit logging.
- Dependencies (`npm audit`, production-only).
- Deployment configuration (Railway, Nginx guidance, headers, TLS, proxy trust).

### Out of scope / not performed
- Live penetration testing against a production instance.
- PostgreSQL live round-trip (no `DATABASE_URL` provided; Phase 10 A3 skips safely).
- WhatsApp/Baileys live session testing.
- External provider (Gemini/OpenAI/Google Drive) live credential testing.
- Destructive database migrations, data deletion, or production data changes.

### Method
1. Repository and attack-surface inventory.
2. Manual review of every router registration and high-risk handler.
3. Secret scanning of tracked files and git history.
4. `npm audit` (full and `--omit=dev`).
5. Execution of existing security verification suites against an isolated `STORAGE_DIR`.
6. New regression suite for the fixes (`scripts/verify-pre-deployment-security.ts`).
7. `npm run lint` (`tsc --noEmit`) and `npm run build`.
8. Production boot-failure test for missing `SESSION_SECRET`.

---

## 3. Architecture and trust boundaries

| Layer | Implementation |
|---|---|
| Runtime | Node.js + Express 4, `tsx server.ts` |
| Frontend | React 19 + Vite 8 SPA (`src/`), Tailwind 4 |
| Persistence | PostgreSQL when `DATABASE_URL` is set; otherwise JSON state + WAL (`storage/esnad2_state.json`) |
| Documents | `storage/secure_vault` with AES-256-GCM field encryption |
| AuthN | Opaque 32-byte session tokens, SHA-256 hash at rest, HttpOnly cookie + in-memory bearer, scrypt passwords |
| AuthZ | 7 default roles + custom roles, 95-permission catalog, sovereign Owner permissions, `countryScope`, field masking |
| Developer portal | Separate password (hashed) + optional Vault Key + TOTP, CSRF, 3-strike freeze |
| Integrations | Google Gemini / OpenAI-compatible LLM, Google Drive OAuth, WhatsApp (Baileys), Musaned lookup |

**Trust boundaries**
1. Browser SPA ↔ Express API (cookie session + CSRF).
2. Public internet ↔ unauthenticated routes (`/public/*`, `/auth/login`, `/auth/setup-office`, `/api/dev/auth/*`).
3. Authenticated staff ↔ tenant-wide data (RBAC + country scope).
4. Developer portal ↔ full system control.
5. Express ↔ PostgreSQL / JSON state / vault.
6. Express ↔ external LLM, Google Drive, WhatsApp.

---

## 4. Domain results

### 4.1 Secrets and configuration
- `.env*` is gitignored (except `.env.example`); `.env.local` was never committed. Git history contains only `.env.example`.
- No private keys, `sk-*`, `AIza*` (other than the Firebase web key), or GitHub tokens were found in source.
- **Fixed:** production now refuses to boot without a strong `SESSION_SECRET`; demo seeding is disabled in production.
- **Accepted:** Firebase web API key in `firebase-applet-config.json` (public by design; restrict it).
- **Accepted:** hard-coded legacy AES fallback (needs a re-encryption migration).

### 4.2 Authentication and sessions
- Session tokens are random and stored hashed; idle 30 min / absolute 12 h; rolling refresh.
- CSRF double-submit + Origin/Host validation; login rate limiting; per-account lockout.
- **Fixed:** login no longer discloses whether an account exists; status is only revealed after a correct password.
- **Fixed:** `getClientIp()` now respects `trust proxy`.
- **Accepted:** password-only staff login; TOTP is optional for the developer portal.

### 4.3 Authorization
- Route handlers consistently call `assertPerm`, owner/GM helpers, or explicit role checks. Country scope and field masking are enforced in the AI/RBAC layer.
- **Fixed:** `GET /bot/knowledge` now requires `office:manage` or `assistant:settings:manage`.
- **Accepted:** developer-portal privileged actions are not yet vault-gated (SEC-03).
- No confirmed IDOR/BOLA was found in the reviewed finance, office, candidates, procedures, requests, WhatsApp, or AI routes; ownership checks are present (e.g., AI threads filter by `userId`, WhatsApp tasks by assignee/creator, finance by permission + masking).

### 4.4 Injection, upload and XSS
- Server sanitises JSON strings recursively and strips `<script>`, `on*=` and `javascript:`.
- Print/PDF templates escape HTML; Phase 10 C4 confirms XSS neutralisation.
- Excel exports neutralise formula injection; Phase 10 C5 confirms.
- Uploads are size-capped and extension-whitelisted; base64 is decoded server-side.
- **Accepted:** 50 MB global JSON limit (DoS pressure); `xlsx` parser is vulnerable (see dependencies).

### 4.5 API and database
- The developer SQL console uses a guarded parser with snapshots and read-only table protection; it operates on the JSON store.
- PostgreSQL persistence uses parameterised values for row data; table names are resolved from an internal mapping (not user input).
- **Accepted:** developer DB/SQL endpoints rely on the developer password only (SEC-03).
- **Accepted:** state/backups contain encrypted PII and the developer vault (SEC-18).

### 4.6 Business logic
- `systemFrozen` returns 423 for non-Owner logins and mutating tools; Owner emergency access is preserved.
- Approval workflows enforce ownership, TTL and L4 confirmation; pilot mode blocks autonomous writes.
- WhatsApp opt-out, rate limiting and duplicate-send protection are enforced.
- **Accepted:** public tracking still allows passport-based lookup (rate-limited); `general` intake token never expires.

### 4.7 Logging and monitoring
- Audit log covers auth, finance, developer actions, SQL mutations, backups and account changes; secrets are scrubbed by `securityScrubber.ts`.
- **Gap:** no centralised SIEM/alerting and no CI security gates (SEC-15).

### 4.8 Configuration and headers
- `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-XSS-Protection: 0`, CORS allowlist.
- **Fixed:** production CSP no longer allows inline scripts; HSTS added; `frame-ancestors 'none'` when framing is blocked.
- **Accepted:** inline styles and broad `https:` sources remain (SEC-20).

---

## 5. Findings summary

| Severity | Count | Fixed / Verified | Accepted Risk | Partial |
|---|---:|---:|---:|---:|
| Critical | 2 | 2 | 0 | 0 |
| High | 5 | 3 | 2 | 1 |
| Medium | 11 | 5 | 6 | 1 |
| Low | 3 | 0 | 3 | 0 |
| **Total** | **21** | **10** | **11** | **2** |

Full evidence, CVSS estimates, CWE/OWASP mapping and remediation details are in `SECURITY_FINDINGS.md`.

---

## 6. Remediation performed in this cycle

| Fix | File(s) | Verification |
|---|---|---|
| Production never seeds demo data / known passwords | `server/store.ts`, `server.ts` | `verify-pre-deployment-security.ts` (production boot) |
| Random recovery passwords in production | `server/store.ts`, `server/security.ts` | generated-password policy test |
| Developer claim blocked on production; token required elsewhere | `server/devConsole.ts`, `server/security.ts` | HTTP claim tests (403 + codes) |
| AI repair tool no longer uses a known password | `server/services/wasitDeveloperBotTools.ts` | generated-password test |
| Production boot requires strong `SESSION_SECRET` | `server.ts` | live boot test (exit 1) |
| Uniform login failure (no enumeration) | `server/routes/auth.routes.ts` | updated `verify-dev-and-auth.ts` |
| Trust-proxy-aware client IP | `server/middleware/auth.ts` | lint/build |
| Public tracking rate limit | `server/routes/public.routes.ts` | code review / lint |
| Knowledge-base read authorization | `server/routes.ts` | lint/build |
| Production CSP + HSTS | `server/core/security/serverHardening.ts` | build + Phase 10 C12 |

Detailed before/after and rollback notes are in `SECURITY_FIXES.md`.

---

## 7. Test evidence

All commands were run against an isolated `STORAGE_DIR` so the real `storage/` state was not modified.

| Suite / command | Result |
|---|---|
| `npm run lint` (`tsc --noEmit`) | **PASS** (exit 0) |
| `npm run build` (`vite build`) | **PASS** (chunk-size warnings only) |
| `npx tsx scripts/verify-pre-deployment-security.ts` | **7/7 PASS** |
| `npx tsx scripts/verify-dev-and-auth.ts` | **7/7 PASS** |
| `npx tsx scripts/verify-phase10-production.ts` | **16/16 PASS** |
| `npx tsx scripts/verify-master-security-governance.ts` | **7/7 PASS** |
| `npx tsx scripts/verify-phase6-security.ts` | **4/4 PASS** |
| `npx tsx scripts/verify-phase9-security.ts` | **PASS** |
| Production boot without `SESSION_SECRET` | **Correctly refused to start (exit 1)** |
| `npm audit` | **9 vulnerabilities** (6 high, 2 moderate, 1 low) — documented |

The test plan, including manual/browser checks still recommended, is in `SECURITY_TEST_PLAN.md`.

---

## 8. Deployment decision

**Verdict: READY WITH ACCEPTED RISKS.**

Rationale:
- The two Critical remote-takeover findings are fixed and verified.
- All executed regression/security suites pass; `npm run lint` (exit 0) and `vite build` pass.
- No same-day, unauthenticated remote-takeover path remains on a correctly configured deployment.
- Residual risks are documented, have compensating controls, and are either UI/product changes, dependency replacements, or operational controls.

**Mandatory conditions before go-live**
1. `NODE_ENV=production` and a `SESSION_SECRET` of at least 32 random characters.
2. `FRESH_OFFICE_SETUP=true` (or `SEED_DEMO_DATA` unset) and first-run office setup completed; rotate any pre-existing demo credentials.
3. `/api/dev` restricted to a management network/VPN, or developer step-up MFA implemented.
4. `DEV_CLAIM_TOKEN` set if the developer portal is used; never enable demo seeding in production.
5. Dependencies reviewed (`xlsx`, `firebase`) and a CI security gate added.

The full checklist is in `SECURITY_DEPLOYMENT_CHECKLIST.md`.
