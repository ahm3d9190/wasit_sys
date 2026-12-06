# WASIT ERP — Application Performance & Route Loading Report

**Date:** 2026-12-03  
**Scope:** Stage A/C (Part 4 — Dashboard & Route Loading Optimization)  
**Modified Files:** `server/routes/dashboard.routes.ts`, `src/views/DashboardView.tsx`  
**Read-Only / Untouched:** `server/store.ts`, `src/lib/syncManager.ts`, `src/App.tsx`

---

## 1. Executive Summary & Root Causes

Users experienced prolonged `"جارٍ تجهيز قسم لوحة القيادة..."` (`WasitSectionLoader` in `src/components/ui/WasitSectionLoader.tsx:41`) followed by `"جارٍ تحميل المؤشرات الحية..."` (`WasitLoadingState` in `src/views/DashboardView.tsx`) when opening or returning to the Dashboard.

Forensic inspection and live profiling identified **five concrete root causes**:

1. **Synchronous Alert Sync + 11.2 MB Disk Write Inside `GET /api/dashboard/overview`** (`server/routes/dashboard.routes.ts:419-421`):
   - Every `GET /api/dashboard/overview` synchronously executed `syncOfficeDelayAlerts(store)` (**52.18 ms** measured) and `syncFinanceSmartAlerts(store)` (**8.33 ms** measured), and if any alert was created, called synchronous `saveStore()` which serializes and atomically writes `storage/esnad2_state.json` (**11,200,594 bytes / 11.2 MB**) to disk before sending the HTTP response.
2. **102 KB Redundant `office` Payload on Every Dashboard Request**:
   - `GET /api/dashboard/overview` returned the entire `store.office` object (**102,092 bytes** out of **126,972 bytes** total = **80.4%** of the response!), even though `DashboardView.tsx` only reads `office.nameAr` and `office.nameEn` (and `App.tsx` already fetches `store.office` in `/api/auth/me`).
   - Similarly, `recentRequests` serialized full `RecruitmentRequest` records (**10,133 bytes** for 6 items) instead of the fields rendered by the dashboard table.
3. **Monolithic Synchronous Analytics + `O(N*M)` Linear Scans**:
   - `GET /api/dashboard/overview` computed all 14 dashboard sections (including `jobRoleBreakdown`, `supplyDemandGap`, `slaTracking`, `conversionMetrics`, `stageDistribution`, `requestProgressSeries`, `teamActivitySnapshot`, `financialMedicalHolds`) before sending a single byte, even though `secondaryExpanded` in `DashboardView.tsx` is **collapsed by default** (`false`).
   - Multiple loops called `store.candidates.find(...)`, `store.customers.find(...)`, and `store.requests.find(...)` repeatedly instead of `O(1)` `Map` lookups.
4. **Blocking Client Render & Unsplit Secondary Widgets (`src/views/DashboardView.tsx`)**:
   - `DashboardView.tsx` statically imported `DashboardCharts.tsx` and `DashboardExecutiveInsights.tsx` into the initial `DashboardView` chunk (**86.37 kB** / **19.25 kB** gzip), even though both live inside the collapsed-by-default `secondaryExpanded` panel.
   - `DashboardView` had no stale-while-revalidate (SWR) cache, so every mount (including route switches and `syncRefreshSeq` remounts in `src/App.tsx:2093`) reset `data` to `null` and blocked the entire screen with `<WasitLoadingState />`.
5. **Global Chunking Bottlenecks (Observed in Vite Build)**:
   - `EntityActivityLogPanel` chunk is **1,300.27 kB** (**394.30 kB** gzip), `index` main entry is **591.16 kB** (**173.36 kB** gzip) before / **596.04 kB** (**174.74 kB** gzip) after, and `FirstTimeOfficeSetupWizard.tsx` triggers `[INEFFECTIVE_DYNAMIC_IMPORT]` because `src/components/ForgotPasswordModal.tsx:17` statically imports `evaluatePasswordStrength` from it.

---

## 2. Measured Before vs. After Performance

All measurements were collected directly on this workspace (`storage/esnad2_state.json`: 11,200,594 bytes; 7 requests, 8 candidates, 8 customers, 6 procedures, 5 interviews, 12 offers, 9 invoices, 13 payments, 6 expenses, 601 auditLogs, 562 notifications, 12 users) using Node/Express HTTP benchmarks and `vite build`.

### 2.1 Backend API Latency & Payload Size (`GET /api/dashboard/overview`)

| Metric | Before (Monolithic) | After (`?scope=core`) | After (`?scope=secondary`) | After (Default `full`) |
| --- | ---: | ---: | ---: | ---: |
| **Payload Size (bytes)** | **126,972 B** (124.0 KB) | **3,401 B** (3.3 KB) **(-97.3%)** | **14,024 B** (13.7 KB) | **127,031 B** |
| **Cold Request Latency** | **606.57 ms** | **226.96 ms** **(-62.6%)** | **30.18 ms** | **10.25 ms** (warm store) |
| **Warm Avg (10 runs)** | **49.11 ms** | **5.65 ms** **(-88.5%)** | **5.00 ms** | **7.22 ms** **(-85.3%)** |
| **Warm p50** | **46.18 ms** | **4.44 ms** | **3.89 ms** | **6.09 ms** |
| **Warm p95** | **97.81 ms** | **11.61 ms** | **12.27 ms** | **18.75 ms** |
| **Warm Min / Max** | 16.71 / 97.81 ms | 3.12 / 11.61 ms | 2.85 / 12.27 ms | 5.22 / 18.75 ms |
| **`X-Response-Time` Header** | Not present | **3.62 ms** | **27.72 ms** (first call) | **2.01 ms** |

> **Note:** Cold store load (`getStore()`) from the 11.2 MB `esnad2_state.json` was measured separately at **800.78 ms** (once per server process boot).

### 2.2 Frontend Bundle & Chunk Sizes (`vite build`)

| Chunk / Asset | Before Size (Raw / Gzip) | After Size (Raw / Gzip) | Change |
| --- | --- | --- | --- |
| `DashboardView-*.js` | 86.37 kB / 19.25 kB | **64.12 kB / 15.57 kB** | **-25.8% raw (-19.1% gzip)** |
| `DashboardCharts-*.js` | *(bundled in DashboardView)* | **11.98 kB / 3.44 kB** | Deferred lazy chunk |
| `DashboardExecutiveInsights-*.js` | *(bundled in DashboardView)* | **13.80 kB / 3.44 kB** | Deferred lazy chunk |
| `index-*.js` (Main Entry) | 591.16 kB / 173.36 kB | 596.04 kB / 174.74 kB | +4.88 kB (SWR/telemetry) |
| `index-*.css` | 166.85 kB / 25.60 kB | 167.03 kB / 25.62 kB | +0.18 kB |
| Total Build Time | 24.68 s | 3.85 s | Warm OS cache |

---

## 3. Optimizations Implemented

### 3.1 `server/routes/dashboard.routes.ts`
- **Throttled Async Alert Sync:** Replaced synchronous `syncOfficeDelayAlerts(store)` + `syncFinanceSmartAlerts(store)` + `saveStore()` on `GET /dashboard/overview` with a 60-second in-process throttle (`DASHBOARD_ALERT_SYNC_TTL_MS = 60_000`) dispatched via `setImmediate` using `scheduleDebouncedSave(1000)`.
- **Scoped Payloads (`?scope=core | secondary | full`):**
  - `scope=core`: Returns `office` projected to `{ id, nameAr, nameEn }`, `quickActions`, `kpis`, `todayTomorrowArrivals`, `urgentAlerts`, `recentRequests` (projected to rendered fields), and `recentAudit`.
  - `scope=secondary`: Returns `jobRoleBreakdown`, `supplyDemandGap`, `slaTracking`, `conversionMetrics`, `stageDistribution`, `requestProgressSeries`, `teamActivitySnapshot`, and `financialMedicalHolds`.
  - `scope=full` (default): Preserves 100% backwards compatibility for any external caller.
- **`O(1)` Map Lookups:** Built `candidateById`, `customerById`, and `requestById` maps once per request to eliminate repeated `.find()` linear scans.
- **Response-Time Telemetry:** Added `X-Response-Time` HTTP response header and `telemetry: { totalMs, scope }` in the JSON body.

### 3.2 `src/views/DashboardView.tsx`
- **Parallel Core + Secondary Fetches:** Launches `/dashboard/overview?scope=core` and `/dashboard/overview?scope=secondary` in parallel with a `loadSeqRef` stale-response guard. Primary KPIs, Quick Actions, Urgent Alerts, Arrivals, Recent Requests, and Audit Trail render as soon as `core` resolves without waiting for secondary analytics.
- **Stale-While-Revalidate (SWR) Cache:** Added `dashboardOverviewCache` keyed by `DashboardPeriod` so revisiting the Dashboard or switching periods renders cached data immediately (`0 ms` blocking spinner) while refreshing in the background.
- **Lazy-Loaded Secondary Widgets:** Converted `DashboardCharts` and `DashboardExecutiveInsights` to `React.lazy()` wrapped in `<Suspense>` inside `{secondaryExpanded && (...)}`.
- **Client Telemetry:** Records `coreMs`, `secondaryMs`, `cacheHit`, `serverCoreMs`, and `serverSecondaryMs` on `window.__WASIT_DASHBOARD_TELEMETRY__`.

---

## 4. Route-by-Route Inventory (`src/App.tsx` + `vite build`)

### 4.1 Frontend Routes & Lazy Chunks

| Section / Route | Component | Loading Strategy | Measured Chunk Size (After) | Gzip Size |
| --- | --- | --- | ---: | ---: |
| `welcome` | `WelcomeView` | Static (in `index`) | — | — |
| `login/forgot/reset/activate` | `AuthView` | Static (in `index`) | — | — |
| `public-intake` | `PublicIntakeView` | Static (in `index`) | — | — |
| `public-tracking` | `PublicTrackingView` | Static (in `index`) | — | — |
| `dashboard` | `DashboardView` | `React.lazy` + sub-lazy | 64.12 kB | 15.57 kB |
| `office` | `OfficeView` | `React.lazy` | 190.91 kB | 42.44 kB |
| `candidates` | `CandidatesView` | `React.lazy` | 153.57 kB | 39.45 kB |
| `customers` | `CustomersView` | `React.lazy` | 126.34 kB | 30.79 kB |
| `requests` | `RequestsView` | `React.lazy` | 172.52 kB | 41.78 kB |
| `matching` | `MatchingView` | `React.lazy` | 105.44 kB | 25.02 kB |
| `interviews` | `InterviewsView` | `React.lazy` | 284.78 kB | 65.10 kB |
| `procedures` | `ProceduresView` | `React.lazy` | 124.16 kB | 29.84 kB |
| `finance` | `FinanceView` | `React.lazy` | 261.78 kB | 53.67 kB |
| `reports` | `ReportsView` | `React.lazy` | 122.78 kB | 29.97 kB |
| `settings` | `SettingsView` | `React.lazy` | 97.16 kB | 23.86 kB |
| `support` | `SupportView` | `React.lazy` | 62.47 kB | 15.75 kB |
| `notifications` | `NotificationsView` | `React.lazy` | 57.03 kB | 13.83 kB |
| `recycleBin` | `RecycleBinView` | `React.lazy` | 43.30 kB | 10.68 kB |
| `dev-console` | `DevConsoleApp` | `React.lazy` | 152.30 kB | 32.70 kB |
| AI Drawer | `AiAssistantDrawer` | `React.lazy` | 255.03 kB | 67.90 kB |
| Sync Drawer | `SyncCenterDrawer` | `React.lazy` | 16.90 kB | 5.26 kB |
| Global Search | `GlobalSearchModal` | `React.lazy` | 9.98 kB | 3.89 kB |

### 4.2 Heavy Shared Chunks Observed (Out of Scope for This Pass, Recommended Next)

| Chunk | Size (Raw / Gzip) | Observation |
| --- | ---: | --- |
| `EntityActivityLogPanel-*.js` | 1,300.27 kB / 394.31 kB | Shared bundle pulling heavy dependencies across lazy views; should be split via `manualChunks` in `vite.config.ts`. |
| `pdf.worker.min-*.mjs` | 1,271.91 kB | PDF.js worker asset (loaded on demand when viewing PDFs). |
| `CandidateWorkspaceExtras-*.js` | 512.19 kB / 156.48 kB | Heavy candidate extras bundle. |
| `jspdf.es.min-*.js` | 411.69 kB / 134.98 kB | PDF export library. |
| `html2canvas-*.js` | 201.02 kB / 47.70 kB | Canvas export library. |
| `FirstTimeOfficeSetupWizard` | *(in `index`)* | `[INEFFECTIVE_DYNAMIC_IMPORT]` caused by `ForgotPasswordModal.tsx:17` importing `evaluatePasswordStrength` statically. |

---

## 5. Verification Results

- `npm run build` (`vite build`): **PASS** (exit code `0`, 2089 modules, 3.85s).
- `npm run lint` (`tsc --noEmit`): **0 errors** in `server/routes/dashboard.routes.ts` and `src/views/DashboardView.tsx`. (Global `tsc --noEmit` currently exits `1` due to 3 unrelated errors in concurrent Stage H/Memory files: `server/services/wasitEngineeringAgent.ts(173,51)` and `server/services/wasitSelfLearningEngine.ts(230,49; 232,36)`.)
- `graphify update .` — run after final edits to keep `graphify-out/` current.
