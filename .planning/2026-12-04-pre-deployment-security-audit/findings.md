# Findings (final status) — Pre-Deployment Security Audit

Full evidence, CVSS estimates and remediation detail: `../../SECURITY_FINDINGS.md`.

## Confirmed / fixed / verified

| ID | Finding | Severity | Status |
|---|---|---|---|
| SEC-01 | Production could seed demo accounts with `Wasit@2026!` (owner included) | Critical | Fixed / Verified |
| SEC-02 | Developer claim reachable unless `NODE_ENV` was exactly `production` | Critical | Fixed / Verified |
| SEC-04 | AI repair tool reset accounts to a known password | High | Fixed / Verified |
| SEC-05 | Production boot without `SESSION_SECRET` used a local/ephemeral key | High | Fixed / Verified |
| SEC-08 | Login user enumeration | Medium | Fixed / Verified |
| SEC-09 | `getClientIp()` ignored trust proxy | Medium | Fixed |
| SEC-11 | Production CSP allowed inline scripts; no HSTS | Medium | Fixed |
| SEC-12 | `GET /bot/knowledge` lacked permission check | Medium | Fixed |
| SEC-06 | Public tracking enumeration | High | Rate-limited; residual accepted |
| SEC-17 | Unconditional `trust proxy` | Medium | Documented |

## Accepted risks

| ID | Finding | Severity | Reason |
|---|---|---|---|
| SEC-03 | Developer portal privileged actions rely on developer password; staff passwords recoverable | High | Requires matching UI step-up; restrict `/api/dev` |
| SEC-06 | Passport-based tracking lookup remains possible | High | Product design; rate-limited |
| SEC-07 | Dependency vulnerabilities (`xlsx` no fix, Firebase chain, `websocket-driver`) | High | Controlled follow-up |
| SEC-10 | Hard-coded legacy AES key fallback | Medium | Needs re-encryption migration |
| SEC-13 | Plaintext reset/activation tokens at rest | Medium | Shared type/UI change required |
| SEC-14 | 50 MB JSON body limit | Medium | Reduce with route-specific limits |
| SEC-15 | No CI security gates | Medium | Infrastructure follow-up |
| SEC-16 | `general` intake token never expires | Medium | Add expiry/disable flag |
| SEC-18 | Backups/state contain secrets | Medium | Operational control |
| SEC-19 | Firebase web API key tracked | Low | Restrict or remove Firebase |
| SEC-20 | Broad CSP style/img/connect sources | Low | Nonce/CSP-report follow-up |
| SEC-21 | Staff MFA optional | Low | Enable TOTP for Owner/GM |

## Verified controls (no finding)

- scrypt password hashing with per-password salt and constant-time comparison.
- Opaque session tokens stored as SHA-256 hashes; HttpOnly/SameSite cookies.
- CSRF double-submit + Origin/Host validation.
- RBAC + sovereign Owner permissions + country scope + field masking.
- `systemFrozen` 423 enforcement for non-Owner and mutating tools.
- Excel formula-injection neutralisation.
- Print/PDF XSS escaping.
- AI prompt-injection firewall and forged-actor blocking.
- CORS allowlist and security headers.
- WhatsApp opt-out, duplicate-send protection and rate limiting.
- Audit logging with secret scrubbing.

## Deployment verdict

**READY WITH ACCEPTED RISKS** — see `../../SECURITY_DEPLOYMENT_CHECKLIST.md`.
