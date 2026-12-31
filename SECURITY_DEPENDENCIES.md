# Security Dependencies Report — WASIT ERP

**Date:** 2026-12-04  
**Tool:** `npm audit` (npm 10.x lockfile)  
**Commands run:**

```bash
npm audit
npm audit --omit=dev
npm audit --json
```

---

## 1. Summary (post-remediation)

| Severity | Before | After |
|---|---:|---:|
| Critical | 0 | 0 |
| High | 6 | 0 |
| Moderate | 2 | 0 |
| Low | 1 | 0 |
| **Total** | **9** | **0** |

`npm audit --json` after remediation:

```json
{"info":0,"low":0,"moderate":0,"high":0,"critical":0,"total":0}
```

---

## 2. Remediation applied

| Package | Before | Action | Result |
|---|---|---|---|
| `firebase` (+ `@firebase/*`, `@grpc/grpc-js`, `websocket-driver`) | High | Removed the unused dependency (88 packages) and deleted the tracked `firebase-applet-config.json`. No application imports existed. | Findings gone |
| `xlsx` | High (CVE-2023-30533, CVE-2024-22363; no npm fix) | Replaced `0.18.5` with the maintained SheetJS build `0.20.3` from the official CDN tarball. | Findings gone |
| `exceljs` → `uuid` | Moderate | Added `overrides.uuid = "^11.1.1"`. | Finding gone |
| `esbuild` | Low (dev server file read on Windows) | Upgraded to `0.28.2`. | Finding gone |

Verification after the change:

- `npm audit` → 0 vulnerabilities.
- `xlsx` `read`/`write` and `exceljs` `writeBuffer` smoke-tested under Node.
- `npm run lint` (tsc) → exit 0.
- `npm run build` (vite) → exit 0.

---

## 3. Current dependency notes

| Dependency | Role | Note |
|---|---|---|
| `xlsx@0.20.3` | Spreadsheet import/export (`server/documentParser.ts`, `server/routes/*.ts`, `src/shared/excelEngine.ts`) | Installed from `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`. Pin the exact URL and monitor CDN availability/supply chain. |
| `exceljs@4.4.0` | XLSX generation | `uuid` is pinned to `^11.1.1` via `overrides`; revisit when `exceljs` updates. |
| `@whiskeysockets/baileys` | WhatsApp integration | Large transitive tree; keep Dependabot alerts enabled. |
| `playwright-core` | Browser automation | Keep updated; only used server-side. |
| `pdfjs-dist`, `unpdf`, `mammoth`, `jspdf` | Document parsing/PDF | Size-capped upload paths; re-audit on upgrade. |

---

## 4. Supply-chain controls now in place

- `.github/workflows/security.yml` fails the build on `npm audit --omit=dev --audit-level=high`.
- `.github/dependabot.yml` checks npm and GitHub Actions weekly.
- `package-lock.json` is committed and CI uses `npm ci`.
- The SheetJS CDN tarball is the only non-registry dependency; pin and review it.

---

## 5. Residual risk

The vulnerability count is now **0**, but residual supply-chain risk remains:

- The `xlsx` tarball is fetched from a third-party CDN rather than the npm registry. If the CDN is unavailable, installs fail; if compromised, arbitrary code could enter the build. Mitigation: pin the exact versioned URL, verify the downloaded archive, and consider vendoring it into the repository.
- The `uuid` override is a transitive pin. Re-test Excel import/export after any `exceljs` upgrade.
- New advisories can appear at any time; the CI audit gate is the ongoing control.

**Status:** ✅ All known `npm audit` findings remediated and verified; ongoing monitoring via CI + Dependabot.
