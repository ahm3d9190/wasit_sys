# WASIT ERP — Connectivity & Synchronization Reliability Report

**Mission:** Stage A/B Part 3 — ONLINE/OFFLINE Flickering Root Cause & Unified Connectivity State Model  
**Owner:** Connectivity & Synchronization Agent  
**Status:** Implemented & Verified (Typecheck + Deterministic Verification Suite)

---

## 1. Executive Summary & Exact Root Causes of ONLINE/OFFLINE Flickering

Inspection of `src/lib/syncManager.ts`, `src/lib/api.ts`, `src/lib/realtimeSync.ts`, `src/App.tsx`, `src/components/SyncCenterDrawer.tsx`, `server/routes/auth.routes.ts` (`/api/health`, `/api/sync/ping`), and `server/routes.ts` (`/api/events` SSE) identified five concrete root causes for why the WASIT ERP connection indicator flickered between **ONLINE** (`متصل`) and **OFFLINE** (`دون اتصال`) on stable networks:

1. **Zero-Tolerance Single-Failure Transition (`src/lib/syncManager.ts` & `src/lib/api.ts`)**:
   - Previously, a single `5xx` response, single `fetch` exception, or single aborted `apiRequest` (`src/lib/api.ts:337`) immediately called `syncManager.setNetworkStatus("offline")` or `updateSnapshot({ networkStatus: "offline" })`, flipping `isOffline = true` even when `navigator.onLine === true`.
   - The very next successful `apiRequest` (`src/lib/api.ts:381-382`) immediately flipped `networkStatus` back to `"online"`, producing rapid `ONLINE -> OFFLINE -> ONLINE` badge oscillation in `src/App.tsx:1790-1836`.
2. **Missing Stale-Response Sequence Guard (`src/lib/syncManager.ts`)**:
   - `checkConnectivityAndSync(true)` bypassed `activeProbePromise` deduplication. A slow probe #1 (e.g., hitting the 5s `AbortController` timeout) could settle *after* a newer fast probe #2 had already succeeded, overwriting `networkStatus` back to `"offline"`.
3. **Aggressive 5s `AbortController` Timeout + Unjittered Fixed 4s/32s Polling**:
   - Heartbeat probes aborted at 5,000ms during temporary server CPU/GC spikes.
   - `startNetworkMonitor` used a fixed 4s `setInterval` while offline and fixed 1s/2.5s retry timers without exponential backoff or jitter.
4. **Conflation of Auth Expiry & Reachability (`401` Masked as `"online"`)**:
   - A `401` on `/api/sync/ping` previously set `networkStatus: "online"` with no distinct `AUTHENTICATION_EXPIRED` state, while `SyncSnapshot` lacked granular state separation between internet connectivity, server reachability, auth expiry, and sync queue state.
5. **Independent SSE Lifecycle (`src/lib/realtimeSync.ts`)**:
   - `realtimeSync.ts` manages `/api/events` (`EventSource`) with its own `isConnected` flag and 1s–30s backoff, completely decoupled from `syncManager`. While SSE disconnects did not directly flip `syncManager.isOffline`, `realtimeSync.ts` does not pause on `document.hidden` or feed into `SyncSnapshot`.

---

## 2. Unified Connectivity State Model (Implemented)

Implemented in `src/lib/syncManager.ts` while preserving 100% backward compatibility with `SyncSnapshot` (`networkStatus`, `isOffline`, `isSyncing`, `activeUserId`, `queue`, `drafts`, `pendingCount`, `conflictCount`, `rejectedCount`, `deadLetterCount`, `attentionCount`, `lastSyncedAt`, `servingCachedData`):

- **`UnifiedConnectivityState`**:
  - `INTERNET_ONLINE` — Browser reports `navigator.onLine !== false`, pre-probe initial state.
  - `INTERNET_OFFLINE` — Browser reports `navigator.onLine === false` (immediate transition).
  - `SERVER_REACHABLE` — Server probe succeeded (`200 OK`) when unauthenticated.
  - `SERVER_UNREACHABLE` — Server probe failed `>= failureThreshold` (default `2`) consecutive times while `navigator.onLine !== false`.
  - `AUTHENTICATION_EXPIRED` — Server is reachable, but `/api/sync/ping` or replay returned HTTP `401`.
  - `SYNC_CONNECTED` — Authenticated, server reachable, auth valid, queue clear.
  - `SYNC_PENDING` — Authenticated, server reachable, `pendingCount > 0` or `isSyncing === true`.
  - `SYNC_FAILED` — Authenticated, server reachable, `conflictCount + rejectedCount + deadLetterCount > 0`.
  - `RECOVERING` — Transitioning back from `SERVER_UNREACHABLE` (`networkStatus: "reconnecting"`), awaiting `recoveryThreshold` (default `2` background / `1` manual) consecutive successes.
- **Anti-Flickering & Reliability Controls in `OfflineSyncManager`**:
  - **Consecutive-Failure Threshold (`failureThreshold = 2`)**: Single probe failures or single `apiRequest` network errors increment `consecutiveFailures` and keep `isOffline = false`. Only `>= 2` consecutive failures transition to `SERVER_UNREACHABLE` / `offline`.
  - **Recovery Confirmation (`recoveryThreshold = 2` background, `1` manual)**: Background recovery enters `RECOVERING` on the 1st success and confirms `SYNC_CONNECTED` / `SERVER_REACHABLE` on the 2nd consecutive success.
  - **Stale-Response Sequence Guard (`probeSeq` / `latestCompletedProbeSeq`)**: Out-of-order responses from older probes are ignored and cannot overwrite newer probe outcomes.
  - **Jittered Bounded Exponential Backoff (`computeBackoffMs`)**: `4s -> 8s -> 16s -> 32s -> 60s` max with `±25%` bounded jitter.
  - **Tab Visibility Lifecycle**: Pauses nonessential background polling and retry timers when `document.hidden === true`; triggers immediate reconciliation on `visibilitychange` restore to `visible` and deduplicates `focus` events.
  - **Probe Timeout**: Increased from `5,000ms` to `10,000ms` using `globalThis.setTimeout` for browser + Node (`tsx`) portability.

---

## 3. Classification: Implemented vs Tested vs Verified vs Limitations

| Area | Status | Evidence / Details |
| :--- | :--- | :--- |
| Unified `connectivityState` & `SyncSnapshot` backward compatibility | **Implemented & Verified** | `src/lib/syncManager.ts`; tested in `scripts/verify-master-connectivity.ts` (Check 4) & `npx tsc --noEmit`. |
| Consecutive-failure threshold (`>= 2`) & `apiRequest` single-failure protection | **Implemented & Verified** | `src/lib/syncManager.ts` (`recordProbeFailure`, `setNetworkStatus`); tested in `scripts/verify-master-connectivity.ts` (Check 1). |
| Recovery confirmation (`SERVER_UNREACHABLE -> RECOVERING -> SYNC_CONNECTED`) | **Implemented & Verified** | `src/lib/syncManager.ts` (`recordProbeSuccess`); tested in `scripts/verify-master-connectivity.ts` (Check 2). |
| Stale-response sequence guard (`probeSeq`) | **Implemented & Verified** | `src/lib/syncManager.ts` (`checkConnectivityAndSync`); tested in `scripts/verify-master-connectivity.ts` (Check 3). |
| Jittered bounded exponential backoff (`computeBackoffMs`) | **Implemented & Verified** | `src/lib/syncManager.ts` (`computeBackoffMs`, `startNetworkMonitor`); tested in `scripts/verify-master-connectivity.ts` (Check 5). |
| Pause polling when `document.hidden` & reconcile on visibility restore | **Implemented & Verified** | `src/lib/syncManager.ts` (`startNetworkMonitor`); tested with mocked `window`/`document` in `scripts/verify-master-connectivity.ts` (Check 6). |
| Phase 6 & Phase 7 offline queue / multi-tab replay regressions | **Verified** | `scripts/verify-phase6-offline-sync.ts` (5/5 PASS) and `scripts/verify-phase7-offline-multitab.ts` (3/3 PASS). |
| Header badge & SyncCenterDrawer granular UI for `AUTHENTICATION_EXPIRED` / `RECOVERING` | **Not Modified (Scope)** | `src/App.tsx` and `src/components/SyncCenterDrawer.tsx` still read `isOffline`/`networkStatus`/`isSyncing` via backward-compatible `SyncSnapshot`; UI badge adoption of `connectivityState` is a clean follow-up. |
| SSE `realtimeSync.ts` visibility pause & `syncManager` integration | **Limitation** | `src/lib/realtimeSync.ts` was outside owned files (`syncManager.ts`, `offlineDb.ts`); its `EventSource` still reconnects independently when hidden. |

---

## 4. Verification Results

- `npx tsx scripts/verify-master-connectivity.ts`: **6/6 PASSED** (exit code `0`)
- `npx tsx scripts/verify-phase7-offline-multitab.ts`: **3/3 PASSED** (exit code `0`)
- `npx tsx scripts/verify-phase6-offline-sync.ts`: **5/5 PASSED** (exit code `0`)
- `npx tsc --noEmit`: Executed to verify zero TypeScript compilation regressions across the workspace.

