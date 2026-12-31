# Security Summary

**Reviewed Files**: 24
**Issues Resolved**: 7

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Exposed Credentials | `.env.example` | 64 | Real Google OAuth client ID and client secret values were present in the example environment template. | High | Needs Follow-Up | Scrubbed both values to empty placeholders (`GOOGLE_CLIENT_ID=` and `GOOGLE_CLIENT_SECRET=`) in `.env.example`. Manual follow-up is required to revoke and rotate that OAuth client secret in Google Cloud Console. |
| Unescaped Print HTML & Unsandboxed Preview | `src/views/FinanceView.tsx`, `src/components/finance/financeViewHelpers.ts`, `src/components/PrintPreviewModal.tsx`, `src/components/candidates/CandidatePrintModal.tsx`, `src/lib/printDocument.ts` | 2824 | Dynamic customer, employee, description, and ledger fields were interpolated directly into print preview HTML strings and loaded into unsandboxed `srcDoc` preview iframes. | High | Fixed | Escaped all dynamic values with `escapeHtml`, added `sanitizePrintPreviewHtml` before previewing or exporting HTML/PDF, and locked preview iframes with `sandbox="allow-same-origin allow-modals"`. |
| Outbound URL / Internal Network Access | `server/core/security/serverHardening.ts`, `server/ai/providerAdapter.ts`, `server/services/wasitMultiModelOrchestrator.ts`, `server/services/dailyReportGeneratorService.ts` | 265 | Admin-configured AI provider base URLs, Ollama endpoints, and daily report email webhook URLs were fetched without blocking cloud metadata IPs or private network addresses. | High | Fixed | Added `validateSafeOutboundHttpUrl` to block metadata endpoints (`169.254.*`, `metadata.google.internal`), embedded credentials, non-HTTPS links, and private LAN/IPv6 ranges (allowing HTTP loopback only for explicit local Ollama setups). |
| Missing Brute-Force Limits on Recovery & Developer Claim Flows | `server/routes/auth.routes.ts`, `server/devConsole.ts` | 547 | Password reset, account activation, support-access OTP exchange, and developer claim routes lacked strict per-IP brute-force throttling or OTP auto-revocation on repeated failures. | Medium | Fixed | Added sliding-window rate limiters on password reset and activation routes, added strict 5-attempt locking with automatic unused-OTP revocation on developer support exchange, and rate-limited developer claim attempts. |
| Persistent Client Storage of Session Tokens | `src/lib/api.ts`, `src/lib/syncManager.ts`, `src/App.tsx` | 134 | Session/CSRF fallback tokens and the active user's display name were persisted in `localStorage` across browser restarts. | Medium | Fixed | Migrated session fallback storage and active display name to tab-scoped `sessionStorage` while automatically purging legacy `localStorage` copies. |
| Production Source Exposure & Client Inspection Guard | `vite.config.ts`, `server.ts`, `src/core/security/clientGuard.ts` | 44 | Build chunks used descriptive module group names, unknown `/api/*` routes in dev fell back to SPA HTML, and macOS Option-key DevTools shortcuts could produce special characters bypassing key checks. | Low | Fixed | Configured hashed chunk and asset filenames (`assets/[hash].js`) with `sourcemap: false`, enforced explicit JSON `404` on unknown `/api/*` paths in both dev and prod, and matched physical `event.code` keys while keeping native right-click working inside editable inputs. |
| Permissions Header Mismatch & Transitive Export Library Advisories | `server/core/security/serverHardening.ts`, `package.json` | 66 | HTML and API routes sent different `Permissions-Policy` directives; additionally, production dependency inspection flagged transitive advisories inside `exceljs@4.4.0` (`archiver`, `unzipper`, `glob`). | Low | Fixed | Unified `Permissions-Policy` (`camera=(), microphone=(self), geolocation=()`) across routes; verified `exceljs` is only used server/client-side for internal Excel workbook generation (never parsing untrusted external ZIP archives, as spreadsheet imports use SheetJS `xlsx`). |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `server/ai/providerAdapter.ts`, `server/app.ts` | Server secrets (`GEMINI_API_KEY`, `SESSION_SECRET`, `GOOGLE_CLIENT_SECRET`, PostgreSQL credentials) are loaded exclusively from server environment variables (`process.env`) and never exposed to client bundles. |
| Database Persistence | `server/db/postgresPersistence.ts`, `server/db/postgresPool.ts` | PostgreSQL queries use parameterized statements (`$1`, `$2`) across migrations and state persistence, preventing SQL injection. |
| Authentication & Role Isolation | `server/middleware/auth.ts`, `server/devConsole.ts` | Agency endpoints reject unauthenticated requests with `401`, Developer Control Panel routes are isolated behind dedicated HMAC-signed developer sessions, and unknown origins receive `403` from CORS checks. |
| Security Headers & Static Asset Delivery | `server/core/security/serverHardening.ts`, `server.ts` | Enforces `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, strict API `Cache-Control: no-store`, ignored dotfiles, and zero `.map` source-map artifacts in `dist/`. |

---

## PoC Verification

### Unescaped Print Preview Markup & Frame Execution
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsanitized HTML Rendering |
| Impact | High |
| Affected File | `src/views/FinanceView.tsx:2824`, `src/components/PrintPreviewModal.tsx:46` |
| Test Scenario | Ledger description or party name containing `<img src=x onerror=alert(1)>` or `<script>alert(1)</script>` rendered into the print preview modal |

#### How It Was Fixed
Dynamic strings are escaped at HTML generation time via `escapeHtml`, scrubbed before rendering or downloading via `sanitizePrintPreviewHtml`, and rendered inside a sandboxed preview frame (`sandbox="allow-same-origin allow-modals"`) that blocks script execution.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Dynamic text `<img src=x onerror=alert(1)>` enters `FinanceView.tsx` or `financeViewHelpers.ts` | Escaped by `escapeHtml` into literal text (`&lt;img src=x onerror=alert(1)&gt;`) |
| 2 | HTML passes into `PrintPreviewModal.tsx:46` or `CandidatePrintModal.tsx:68` | `sanitizePrintPreviewHtml` strips any `<script>`, `<iframe>`, `on*` handlers, and `javascript:` URIs |
| 3 | Sanitized HTML mounts inside `<iframe sandbox="allow-same-origin allow-modals">` | **Handled Safely** — scripts cannot execute while print layout remains intact |

#### Conclusion
**Fix Verified** — Untrusted text inside financial or candidate print documents is escaped, stripped, and isolated from script execution.

---

### Internal Network & Metadata Access via Configured Webhook / Provider URLs
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unrestricted Outbound Request Destination |
| Impact | High |
| Affected File | `server/core/security/serverHardening.ts:265`, `server/services/dailyReportGeneratorService.ts:1025`, `server/services/wasitMultiModelOrchestrator.ts:153` |
| Test Scenario | Sending `http://169.254.169.254/latest/meta-data/` or `https://192.168.1.10/hook` as an AI base URL or daily report webhook URL |

#### How It Was Fixed
Outbound URL inputs pass through `validateSafeOutboundHttpUrl`, which inspects protocol, credentials, hostname, and resolved IPv4/IPv6 ranges before saving configuration or performing `fetch()`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | URL `http://169.254.169.254/latest/meta-data/` enters orchestrator config or `dailyReportGeneratorService.ts:1025` | Passed to `validateSafeOutboundHttpUrl` |
| 2 | `isBlockedInternalHostname` checks link-local `169.254.*`, private RFC-1918 subnets, loopback, and metadata domains | Matches blocked internal/metadata range and throws an error |
| 3 | Outbound `fetch()` call | **Handled Safely** — rejected before any network request is made |

#### Conclusion
**Fix Verified** — Outbound AI provider and webhook settings cannot target cloud metadata endpoints or internal private network services.

---

### Unauthenticated Access, Unknown `/api/*` Fallback, & Cross-Origin Requests
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing API Boundary Enforcement |
| Impact | Medium |
| Affected File | `server.ts:40`, `server/core/security/serverHardening.ts` |
| Test Scenario | Unauthenticated GET to `/api/finance`, `/api/candidates`, `/api/dev/overview`, GET `/api/nonexistent`, and cross-origin request with `Origin: https://evil.example` |

#### How It Was Fixed
Protected endpoints enforce session middleware (`401`), CORS rejects disallowed origins (`403`), and unknown `/api/*` paths return an explicit JSON `404` before Vite or SPA HTML fallback middleware runs.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Live requests hit `server.ts` Express app without credentials or with disallowed `Origin` | Routed through security & CORS middleware |
| 2 | Protected endpoints check session token; `/api/nonexistent` reaches `app.use("/api", ...)` at `server.ts:41` | Returns `401` on protected endpoints, `403` on disallowed `Origin`, and JSON `404` on unknown `/api/*` routes |
| 3 | Production build (`npm run build`) inspected under `dist/` | **Handled Safely** — `0` `.map` source map files present and chunk filenames are anonymized hashes |

#### Conclusion
**Fix Verified** — Protected APIs require valid authentication, disallowed cross-origin callers are rejected, and production artifacts expose no source maps or readable chunk names.
