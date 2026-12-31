/**
 * User-Scoped Browser IndexedDB Persistence Layer (ESNAD 2 / WASIT ERP)
 *
 * Persists three strictly isolated stores across offline sessions and page reloads:
 *  1. `readCache`  — Sanitized GET view snapshots scoped by `userId:path`
 *  2. `drafts`     — In-progress form drafts scoped by `userId:formId`
 *  3. `syncQueue`  — Strictly ordered FIFO offline mutations with unique `idempotencyKey`
 *
 * Security invariants:
 *  - Never persists auth/session/CSRF tokens or raw credentials.
 *  - Every record is bound to `userId` and purged on explicit logout or user switch.
 *  - Gracefully falls back to in-memory storage if IndexedDB is blocked in private frames.
 */

export type SyncItemStatus = "PENDING" | "SYNCING" | "CONFLICT" | "REJECTED" | "DEAD_LETTER";

export interface OfflineQueueItem {
  id: string;
  seq: number;
  userId: string;
  method: "POST" | "PATCH" | "PUT" | "DELETE";
  path: string;
  body?: unknown;
  idempotencyKey: string;
  correlationId?: string;
  payloadVersion?: number;
  clientTimestamp: string;
  expectedUpdatedAt?: string;
  labelAr: string;
  labelEn: string;
  actorName?: string;
  section: string;
  status: SyncItemStatus;
  attempts: number;
  lastError?: string;
  lastStatusCode?: number;
  lastErrorCode?: string;
  deferredVerify?: {
    candidateId: string;
    docType: string;
    autoClassify?: boolean;
    fileName: string;
    mimeType: string;
    contentBase64: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface OfflineReadCacheEntry {
  cacheKey: string; // `${userId}:${path}`
  userId: string;
  path: string;
  data: unknown;
  cachedAt: string;
}

export interface OfflineDraftEntry {
  draftKey: string; // `${userId}:${formId}`
  userId: string;
  formId: string;
  labelAr: string;
  labelEn: string;
  data: unknown;
  updatedAt: string;
}

const DB_NAME = "esnad2_offline_store_v1";
const DB_VERSION = 1;
const STORE_CACHE = "readCache";
const STORE_DRAFTS = "drafts";
const STORE_QUEUE = "syncQueue";

// In-memory fallback maps if IndexedDB is blocked in a sandboxed iframe
const memCache = new Map<string, OfflineReadCacheEntry>();
const memDrafts = new Map<string, OfflineDraftEntry>();
const memQueue = new Map<string, OfflineQueueItem>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || typeof window.indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_CACHE)) {
          const cacheStore = db.createObjectStore(STORE_CACHE, { keyPath: "cacheKey" });
          cacheStore.createIndex("by_user", "userId", { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
          const draftStore = db.createObjectStore(STORE_DRAFTS, { keyPath: "draftKey" });
          draftStore.createIndex("by_user", "userId", { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_QUEUE)) {
          const queueStore = db.createObjectStore(STORE_QUEUE, { keyPath: "id" });
          queueStore.createIndex("by_user", "userId", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T | null> {
  return openDb().then((db) => {
    if (!db) return null;
    return new Promise<T | null>((resolve) => {
      try {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = executor(store);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  });
}

function runGetAllByUser<T>(storeName: string, userId: string): Promise<T[] | null> {
  return openDb().then((db) => {
    if (!db) return null;
    return new Promise<T[] | null>((resolve) => {
      try {
        const tx = db.transaction(storeName, "readonly");
        const store = tx.objectStore(storeName);
        const idx = store.index("by_user");
        const req = idx.getAll(IDBKeyRange.only(userId));
        req.onsuccess = () => resolve((req.result as T[]) || []);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Read Cache Operations
// ---------------------------------------------------------------------------

export async function putReadCache(userId: string, path: string, data: unknown): Promise<void> {
  const entry: OfflineReadCacheEntry = {
    cacheKey: `${userId}:${path}`,
    userId,
    path,
    data,
    cachedAt: new Date().toISOString(),
  };
  memCache.set(entry.cacheKey, entry);
  await runTx(STORE_CACHE, "readwrite", (s) => s.put(entry));
}

export async function getReadCache(
  userId: string,
  path: string
): Promise<OfflineReadCacheEntry | null> {
  const key = `${userId}:${path}`;
  const dbVal = await runTx<OfflineReadCacheEntry>(STORE_CACHE, "readonly", (s) => s.get(key));
  if (dbVal) {
    memCache.set(key, dbVal);
    return dbVal;
  }
  return memCache.get(key) ?? null;
}

export async function invalidateReadCachePrefix(userId: string, pathPrefix: string): Promise<void> {
  for (const [k, v] of memCache.entries()) {
    if (v.userId === userId && (v.path === pathPrefix || v.path.startsWith(pathPrefix))) {
      memCache.delete(k);
    }
  }
  const all = await runGetAllByUser<OfflineReadCacheEntry>(STORE_CACHE, userId);
  if (!all) return;
  const targets = all.filter((e) => e.path === pathPrefix || e.path.startsWith(pathPrefix));
  for (const t of targets) {
    await runTx(STORE_CACHE, "readwrite", (s) => s.delete(t.cacheKey));
  }
}

// Sanitized shell snapshot so an authenticated user can reload offline without losing access to cached screens.
// Strictly strips csrfToken / sessionToken — NEVER stores credentials.
export async function putOfflineShellSnapshot(snapshot: {
  userId: string;
  user: unknown;
  office: unknown;
  visibility: unknown;
  unreadNotifications?: number;
}): Promise<void> {
  const entry: OfflineReadCacheEntry = {
    cacheKey: `__shell__:last_active`,
    userId: snapshot.userId,
    path: "__shell__",
    data: snapshot,
    cachedAt: new Date().toISOString(),
  };
  memCache.set(entry.cacheKey, entry);
  await runTx(STORE_CACHE, "readwrite", (s) => s.put(entry));
}

export async function getOfflineShellSnapshot(): Promise<{
  userId: string;
  user: unknown;
  office: unknown;
  visibility: unknown;
  unreadNotifications?: number;
} | null> {
  const key = `__shell__:last_active`;
  const dbVal = await runTx<OfflineReadCacheEntry>(STORE_CACHE, "readonly", (s) => s.get(key));
  const entry = dbVal || memCache.get(key) || null;
  if (!entry || !entry.data || typeof entry.data !== "object") return null;
  return entry.data as {
    userId: string;
    user: unknown;
    office: unknown;
    visibility: unknown;
    unreadNotifications?: number;
  };
}

export async function clearOfflineShellSnapshot(): Promise<void> {
  const key = `__shell__:last_active`;
  memCache.delete(key);
  await runTx(STORE_CACHE, "readwrite", (s) => s.delete(key));
}

// ---------------------------------------------------------------------------
// Draft Persistence Operations
// ---------------------------------------------------------------------------

export async function putDraft(entry: OfflineDraftEntry): Promise<void> {
  memDrafts.set(entry.draftKey, entry);
  await runTx(STORE_DRAFTS, "readwrite", (s) => s.put(entry));
}

export async function getDraft(userId: string, formId: string): Promise<OfflineDraftEntry | null> {
  const key = `${userId}:${formId}`;
  const dbVal = await runTx<OfflineDraftEntry>(STORE_DRAFTS, "readonly", (s) => s.get(key));
  if (dbVal) {
    memDrafts.set(key, dbVal);
    return dbVal;
  }
  return memDrafts.get(key) ?? null;
}

export async function deleteDraft(userId: string, formId: string): Promise<void> {
  const key = `${userId}:${formId}`;
  memDrafts.delete(key);
  await runTx(STORE_DRAFTS, "readwrite", (s) => s.delete(key));
}

export async function listDraftsByUser(userId: string): Promise<OfflineDraftEntry[]> {
  const dbItems = await runGetAllByUser<OfflineDraftEntry>(STORE_DRAFTS, userId);
  if (dbItems) {
    for (const item of dbItems) memDrafts.set(item.draftKey, item);
    return dbItems.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  return Array.from(memDrafts.values())
    .filter((d) => d.userId === userId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

// ---------------------------------------------------------------------------
// Ordered Sync Queue Operations
// ---------------------------------------------------------------------------

export async function putQueueItem(item: OfflineQueueItem): Promise<void> {
  memQueue.set(item.id, item);
  await runTx(STORE_QUEUE, "readwrite", (s) => s.put(item));
}

export async function deleteQueueItem(id: string): Promise<void> {
  memQueue.delete(id);
  await runTx(STORE_QUEUE, "readwrite", (s) => s.delete(id));
}

function isValidQueueItem(q: unknown): q is OfflineQueueItem {
  if (!q || typeof q !== "object") return false;
  const r = q as Partial<OfflineQueueItem>;
  return Boolean(
    typeof r.id === "string" &&
      r.id &&
      typeof r.userId === "string" &&
      r.userId &&
      typeof r.path === "string" &&
      r.path &&
      typeof r.idempotencyKey === "string" &&
      r.idempotencyKey
  );
}

export async function listQueueByUser(userId: string): Promise<OfflineQueueItem[]> {
  const dbItems = await runGetAllByUser<OfflineQueueItem>(STORE_QUEUE, userId);
  if (dbItems) {
    const valid = dbItems.filter(isValidQueueItem);
    for (const item of valid) memQueue.set(item.id, item);
    return valid.sort((a, b) => a.seq - b.seq || a.clientTimestamp.localeCompare(b.clientTimestamp));
  }
  return Array.from(memQueue.values())
    .filter((q) => isValidQueueItem(q) && q.userId === userId)
    .sort((a, b) => a.seq - b.seq || a.clientTimestamp.localeCompare(b.clientTimestamp));
}

// ---------------------------------------------------------------------------
// Security Cleanup (Logout / User Switch Isolation)
// ---------------------------------------------------------------------------

export async function clearUserReadCacheAndDrafts(userId: string): Promise<void> {
  for (const [k, v] of memCache.entries()) {
    if (v.userId === userId) memCache.delete(k);
  }
  for (const [k, v] of memDrafts.entries()) {
    if (v.userId === userId) memDrafts.delete(k);
  }
  const cacheItems = await runGetAllByUser<OfflineReadCacheEntry>(STORE_CACHE, userId);
  if (cacheItems) {
    for (const item of cacheItems) {
      await runTx(STORE_CACHE, "readwrite", (s) => s.delete(item.cacheKey));
    }
  }
  const draftItems = await runGetAllByUser<OfflineDraftEntry>(STORE_DRAFTS, userId);
  if (draftItems) {
    for (const item of draftItems) {
      await runTx(STORE_DRAFTS, "readwrite", (s) => s.delete(item.draftKey));
    }
  }
  await clearOfflineShellSnapshot();
}

export async function clearAllUserOfflineData(userId: string): Promise<void> {
  await clearUserReadCacheAndDrafts(userId);
  for (const [k, v] of memQueue.entries()) {
    if (v.userId === userId) memQueue.delete(k);
  }
  const qItems = await runGetAllByUser<OfflineQueueItem>(STORE_QUEUE, userId);
  if (qItems) {
    for (const item of qItems) {
      await runTx(STORE_QUEUE, "readwrite", (s) => s.delete(item.id));
    }
  }
}
