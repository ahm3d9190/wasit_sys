# WASIT ERP — Phase 6: Offline-First Synchronization Integrity Report

## 1. Architecture & Enhancements
Reused [`src/lib/offlineDb.ts`](file:///d:/ahmed/wasit-erp-sys-main/src/lib/offlineDb.ts), [`src/lib/syncManager.ts`](file:///d:/ahmed/wasit-erp-sys-main/src/lib/syncManager.ts), [`src/components/SyncCenterDrawer.tsx`](file:///d:/ahmed/wasit-erp-sys-main/src/components/SyncCenterDrawer.tsx), and server-side idempotency + `expectedUpdatedAt` checks in [`server/middleware/auth.ts`](file:///d:/ahmed/wasit-erp-sys-main/server/middleware/auth.ts):
- Added `correlationId`, `payloadVersion`, and `DEAD_LETTER` status to `OfflineQueueItem` / `SyncItemStatus`.
- Added corrupted-record filtering (`isValidQueueItem`) in `listQueueByUser()`.
- Added bounded retry exhaustion (`maxOfflineAttempts = 5`) on `5xx` failures before moving to `DEAD_LETTER`.
- Restricted `forceOverwrite` in `retryItem()` strictly to `CONFLICT` items (never `REJECTED`).
- Propagated `X-Correlation-Id` on every replayed request.

## 2. Conflict & Security Replay Matrix
| Scenario | Handling Strategy | Verified |
| :--- | :--- | :--- |
| Concurrent edit (`expectedUpdatedAt` mismatch -> `409`) | Marked `CONFLICT`; requires explicit user retry/resolution | **PASS** (`verify-phase6-offline-sync.ts` #4) |
| Permission revoked while offline (`403`) | Marked `REJECTED`; `forceOverwrite` cannot bypass server RBAC | **PASS** (`verify-phase6-offline-sync.ts` #4) |
| Interrupted `SYNCING` on reload/crash | Automatically reset to `PENDING` on `reloadUserState()` | **PASS** (`verify-phase6-offline-sync.ts` #2) |
| Repeated `5xx` transient errors | Bounded to 5 attempts -> `DEAD_LETTER` | **PASS** (`verify-phase6-offline-sync.ts` #5) |
| Corrupted IndexedDB / queue entry | Safely filtered by `isValidQueueItem()` | **PASS** (`verify-phase6-offline-sync.ts` #3) |

## 3. Honest Browser Storage Limitations
- Browser IndexedDB storage is subject to browser quota limits and user/incognito eviction; `offlineDb.ts` falls back to in-memory storage when IndexedDB is unavailable.
- Multi-instance server sync remains unsupported; all client replays target the single-process server with `Idempotency-Key` protection.

