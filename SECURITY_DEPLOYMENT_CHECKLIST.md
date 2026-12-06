# Security Deployment Checklist — WASIT ERP

**Date:** 2026-12-04  
**Decision:** **READY WITH ACCEPTED RISKS**  
**Use this checklist for every production deployment.**

> Do not deploy until every **MUST** item is checked. **SHOULD** items are strongly recommended and should be scheduled.

---

## 0. Go / No-Go

| Gate | Status |
|---|---|
| Critical findings fixed and verified | ✅ SEC-01, SEC-02 |
| High findings fixed or accepted | ✅ SEC-04, SEC-05 fixed; SEC-03, SEC-06, SEC-07 accepted with controls |
| Lint (`tsc --noEmit`) | ✅ PASS (exit 0) |
| Build (`vite build`) | ✅ PASS |
| Security verification suites | ✅ PASS (see `SECURITY_TEST_PLAN.md`) |
| Dependency audit reviewed | ✅ 9 findings documented in `SECURITY_DEPENDENCIES.md` |
| Rollback plan | ✅ documented below |

**No-Go conditions:** missing `SESSION_SECRET`, `NODE_ENV` not set to `production`, demo seeding enabled, `/api/dev` publicly reachable without a network control, or unrotated default credentials.

---

## 1. Environment variables (MUST)

| Variable | Required | Value / rule |
|---|---|---|
| `NODE_ENV` | **MUST** | `production` |
| `SESSION_SECRET` | **MUST** | ≥ 32 random characters (e.g. `openssl rand -hex 32`). Never reuse across environments. |
| `PORT` | SHOULD | Platform-provided (Railway sets it). |
| `DATABASE_URL` | **MUST for persistent data** | PostgreSQL connection string. Without it, the JSON store lives on the container filesystem. |
| `FRESH_OFFICE_SETUP` | **MUST** | `true` for a new office; the app also forces this in production unless `SEED_DEMO_DATA=true`. |
| `SEED_DEMO_DATA` | **MUST be unset/false** | Never `true` in production. |
| `ALLOW_INSECURE_BOOT` | **MUST be unset** | Only for a controlled emergency; logs a warning. |
| `CORS_ALLOWED_ORIGINS` | SHOULD | Comma-separated exact origins if the SPA is served from a different origin. |
| `ENFORCE_FRAME_DENY` | SHOULD | `true` unless an AI Studio/preview iframe is required. |
| `TRUST_PROXY` / hop count | SHOULD | Ensure exactly one trusted proxy hop; review `app.set("trust proxy", 1)`. |
| `DEV_PORTAL_EMAIL` | If developer portal used | Vendor email. |
| `DEV_PORTAL_PASSWORD_HASH` | If developer portal used | Salted hash; never the plaintext password. |
| `DEV_CLAIM_TOKEN` | If developer portal used | Long random token; required outside local dev. |
| `DEV_VAULT_SECRET` | If vault used | Strong secret; enables Vault Key + TOTP gate. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | If Drive integration used | OAuth credentials with restricted redirect URIs. |
| `GEMINI_API_KEY` / `CUSTOM_AI_API_KEY` | If AI used | Provider keys with quota/billing limits. |
| `DEFAULT_OWNER_PASSWORD` / `DEFAULT_GM_PASSWORD` | Optional | Only if a deliberate recovery password is needed; otherwise a random one is generated and stored in the vault. |

**Never** commit `.env`, `.env.local`, `storage/`, or real credentials.

---

## 2. Secrets and credentials (MUST)

- [ ] Generate a fresh `SESSION_SECRET` for this deployment.
- [ ] Store secrets in the platform secret manager (Railway variables, Vault, etc.), not in the repo.
- [ ] Rotate any pre-existing demo credentials (`owner@wasit.sa`, `gm@wasit.sa`, `ops@wasit.sa`, `supervisor@wasit.sa`) if the state was seeded before this audit.
- [ ] Confirm no `Wasit@2026!` login works in production.
- [ ] If the developer portal is enabled, set a strong developer password and complete Vault Key + TOTP setup.
- [ ] Restrict `firebase-applet-config.json` key by HTTP referrer/API, or remove Firebase if unused.
- [ ] Confirm `GOOGLE_CLIENT_SECRET`, `GEMINI_API_KEY`, and `CUSTOM_AI_API_KEY` are present only in the secret store.

---

## 3. Network and TLS (MUST)

- [ ] Serve the app over HTTPS only (Railway/Nginx/load balancer).
- [ ] Force HTTP → HTTPS redirect at the proxy.
- [ ] Confirm HSTS is returned: `curl -I https://<host>/` → `Strict-Transport-Security`.
- [ ] Configure exactly one trusted proxy hop; do not expose the Node port directly to the internet.
- [ ] Restrict `/api/dev` and `/dev-console` to a management network/VPN or IP allowlist.
- [ ] Set a reverse-proxy request body limit (e.g. 25 MB) and timeouts.
- [ ] Confirm CORS: only the real SPA origin is allowed.

---

## 4. Application setup (MUST)

- [ ] Deploy with `NODE_ENV=production` and a strong `SESSION_SECRET`.
- [ ] Confirm the server starts; check logs for `[SECURITY]` warnings.
- [ ] Complete `/auth/setup-office` (office name, CR/license, owner email, strong password).
- [ ] Confirm the setup wizard is now locked (`OFFICE_ALREADY_INITIALIZED`).
- [ ] Log in as the Owner; verify dashboard, candidates, finance, WhatsApp, and AI modules load.
- [ ] Create at least one non-owner staff account with the correct role and country scope.
- [ ] Verify `systemFrozen` behaviour (optional maintenance test).
- [ ] Confirm audit logs record login, setup, and account changes.

---

## 5. Data and persistence (MUST)

- [ ] Use PostgreSQL (`DATABASE_URL`) for production. Railway containers have ephemeral storage; the JSON store is not durable across redeploys.
- [ ] If the JSON store is intentionally used, mount a persistent volume for `storage/` and back it up.
- [ ] Confirm `storage/secure_vault` (documents) is on persistent storage.
- [ ] Configure encrypted, access-controlled backups (PostgreSQL dump + vault).
- [ ] Test a restore in a staging environment.
- [ ] Confirm backups do not expose `SESSION_SECRET` or plaintext credentials.

---

## 6. Developer portal (MUST if enabled)

- [ ] `DEV_CLAIM_TOKEN` is set (required outside local development).
- [ ] `DEV_PORTAL_EMAIL` + `DEV_PORTAL_PASSWORD_HASH` are configured (or the portal is claimed once and the claim endpoint is then blocked).
- [ ] Vault Key + TOTP are configured; the 3-strike freeze works.
- [ ] `/api/dev` is not publicly reachable (VPN/IP allowlist).
- [ ] **Accepted risk SEC-03:** reveal-password/DB/SQL are protected by the developer password only. Until step-up MFA is added, treat developer credentials as highly privileged and restrict network access.
- [ ] Confirm `POST /api/dev/auth/claim` returns 403 in production.

---

## 7. Dependencies and build (MUST)

- [ ] `npm ci` from the lockfile.
- [ ] `npm run lint` passes.
- [ ] `npm run build` passes.
- [ ] `npm audit --omit=dev` reviewed; no un-reviewed Critical/High.
- [ ] Remove unused `firebase` if possible.
- [ ] Plan the `xlsx` replacement (no npm fix).
- [ ] Add a CI security gate (audit + secret scan + verify suites).

---

## 8. Post-deployment verification (MUST)

Run these against the deployed instance (use a staging copy first):

```bash
# 1. Health
curl -fsS https://<host>/api/health

# 2. Headers
curl -I https://<host>/ | grep -Ei 'strict-transport|content-security|x-frame|x-content-type|referrer-policy|permissions-policy'

# 3. Developer claim is closed
curl -i -X POST https://<host>/api/dev/auth/claim \
  -H 'Content-Type: application/json' \
  -d '{"email":"x@example.com","password":"Whatever1!"}'
# expect 403 DEV_CLAIM_DISABLED_IN_PROD

# 4. Demo login must fail
curl -i -X POST https://<host>/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"owner@wasit.sa","password":"Wasit@2026!"}'
# expect 401

# 5. Public tracking rate limit
for i in $(seq 1 25); do curl -s -o /dev/null -w "%{http_code}\n" \
  "https://<host>/api/public/track?passport=TEST$i"; done
# expect 429 after 20 attempts

# 6. Setup wizard locked after initialization
curl -i -X POST https://<host>/api/auth/setup-office -H 'Content-Type: application/json' -d '{}'
# expect 403 OFFICE_ALREADY_INITIALIZED
```

- [ ] All six checks behave as expected.
- [ ] No `[SECURITY]` warnings in the startup logs.
- [ ] Audit log shows the real client IP, not the proxy IP.
- [ ] Login lockout works per client (not globally).
- [ ] SSE (`/api/events`) connects and reconnects.

---

## 9. Monitoring and alerting (SHOULD)

- [ ] Alert on repeated 401/429/423 responses and login lockouts.
- [ ] Alert on `DEV_PORTAL_LOGIN`, `DEV_SQL_MUTATION_EXECUTED`, `SYSTEM_BACKUP_EXPORTED`, and `DEV_AI_ACCOUNT_REPAIRED`.
- [ ] Alert on `VAULT_FROZEN` and repeated `VAULT_AUTH_FAILED`.
- [ ] Ship audit logs to a central store with retention.
- [ ] Monitor disk/storage health (`/api/system/storage-health`, Owner/GM only).
- [ ] Monitor AI provider spend and quota.

---

## 10. Rollback plan

1. Keep the previous release artifact/image available.
2. Database: take a backup **before** deploying; rollback uses the backup, not destructive SQL.
3. Application: redeploy the previous image; keep the same `SESSION_SECRET` so encrypted data remains readable.
4. If the new release fails to start due to the `SESSION_SECRET` guard, set a strong secret — do **not** set `ALLOW_INSECURE_BOOT=true` in production.
5. If a bad state is detected, restore `storage/` / PostgreSQL from the pre-deploy backup and re-run the post-deployment checks.
6. Rotate any credential that may have been exposed during the incident.

---

## 11. Accepted risks acknowledged at go-live

| ID | Risk | Control |
|---|---|---|
| SEC-03 | Developer portal privileged actions rely on the developer password | Restrict `/api/dev` to VPN/IP allowlist; plan step-up MFA |
| SEC-06 | Public tracking can still be probed with passport numbers | Per-IP rate limit; privacy-minimal response |
| SEC-07 | `xlsx`/Firebase dependency vulnerabilities | Authenticated uploads; remove unused Firebase; plan replacement |
| SEC-10 | Hard-coded legacy AES fallback | Re-encryption migration planned |
| SEC-13 | Plaintext reset/activation tokens at rest | Encrypted, access-controlled state/backups |
| SEC-14 | 50 MB body limit | Reverse-proxy body cap; reduce global limit |
| SEC-15 | No CI security gates | Add pipeline before next release |
| SEC-16 | `general` intake token never expires | Rate-limited; plan expiry/disable flag |
| SEC-18 | Backups contain encrypted PII/vault | Encrypted, access-controlled backups |
| SEC-19 | Firebase web key tracked | Restrict key or remove Firebase |
| SEC-20 | Broad CSP style/img/connect sources | Nonce/CSP-report follow-up |
| SEC-21 | Staff MFA optional | Enable TOTP for Owner/GM |

---

## 12. Sign-off

| Role | Name | Date | Signature |
|---|---|---|---|
| Security reviewer | | 2026-12-04 | |
| Deployment owner | | | |
| Office owner | | | |

**Final decision:** READY WITH ACCEPTED RISKS — deploy only after all **MUST** items are checked and the post-deployment verification passes.
