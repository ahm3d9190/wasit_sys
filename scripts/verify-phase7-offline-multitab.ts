import assert from "node:assert/strict";
import { clearAllUserOfflineData, listQueueByUser, putQueueItem } from "../src/lib/offlineDb.ts";
import { OfflineSyncManager } from "../src/lib/syncManager.ts";

async function main() {
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  };

  // Provide a minimal localStorage polyfill for Node multi-tab simulation
  const storageMap = new Map<string, string>();
  const origLocalStorage = (globalThis as { localStorage?: Storage }).localStorage;
  const origFetch = globalThis.fetch;
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    get length() {
      return storageMap.size;
    },
    clear() {
      storageMap.clear();
    },
    getItem(k: string) {
      return storageMap.get(k) ?? null;
    },
    key(i: number) {
      return Array.from(storageMap.keys())[i] ?? null;
    },
    removeItem(k: string) {
      storageMap.delete(k);
    },
    setItem(k: string, v: string) {
      storageMap.set(k, v);
    },
  };

  const uid = `u-p7-mt-${Date.now()}`;
  const tabA = new OfflineSyncManager();
  const tabB = new OfflineSyncManager();

  try {
    await check("1. Simultaneous syncNow() across Tab A and Tab B is serialized by cross-tab lock", async () => {
      await tabA.setActiveUser(uid);
      await tabB.setActiveUser(uid);
      tabA.configure({ getSessionToken: () => "t1", getCsrfToken: () => "c1", setCsrfToken: () => {}, getUiLanguage: () => "ar" });
      tabB.configure({ getSessionToken: () => "t1", getCsrfToken: () => "c1", setCsrfToken: () => {}, getUiLanguage: () => "ar" });

      await tabA.enqueueMutation({
        method: "PATCH",
        path: "/candidates/mt-1",
        body: { notes: "multi-tab" },
        idempotencyKey: `mt-idem-${Date.now()}`,
      });
      await tabB.reloadUserState(uid);

      let serverCalls = 0;
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/sync/ping")) {
          await new Promise((r) => setTimeout(r, 40));
          return new Response(JSON.stringify({ userId: uid, csrfToken: "c2" }), { status: 200 });
        }
        if (url.includes("/api/candidates/mt-1")) {
          serverCalls += 1;
        }
        await new Promise((r) => setTimeout(r, 40));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch;

      const [resA, resB] = await Promise.all([
        tabA.syncNow({ silentIfEmpty: true }),
        tabB.syncNow({ silentIfEmpty: true }),
      ]);
      assert.equal(resA.synced + resB.synced, 1, "Only one tab may execute the queued mutation");
      assert.equal(serverCalls, 1, "Server must receive exactly 1 replay call");
    });

    await check("2. Tab close mid-sync (stale lease + SYNCING item) recovers cleanly on Tab B reload", async () => {
      const item = await tabA.enqueueMutation({
        method: "POST",
        path: "/customers",
        body: { fullName: "عميل تعافي" },
        idempotencyKey: `mt-crash-${Date.now()}`,
      });
      await putQueueItem({ ...item, status: "SYNCING" });
      // Simulate expired lease left by crashed Tab A
      storageMap.set("wasit_sync_lock_v1", JSON.stringify({ tabId: "crashed-tab", expiresAt: Date.now() - 1000 }));

      await tabB.reloadUserState(uid);
      assert.equal(tabB.getSnapshot().queue[0].status, "PENDING");

      globalThis.fetch = (async (input: RequestInfo | URL) => {
        if (String(input).includes("/api/sync/ping")) return new Response(JSON.stringify({ userId: uid }), { status: 200 });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch;

      const res = await tabB.syncNow({ silentIfEmpty: true });
      assert.equal(res.synced, 1);
    });

    await check("3. Session expiration (401) during replay pauses batch and preserves item as PENDING", async () => {
      await tabB.enqueueMutation({
        method: "POST",
        path: "/requests",
        body: { notes: "session exp" },
        idempotencyKey: `mt-401-${Date.now()}`,
      });

      let expiredTriggered = false;
      tabB.configure({
        getSessionToken: () => "expired",
        getCsrfToken: () => "c",
        setCsrfToken: () => {},
        getUiLanguage: () => "ar",
        onSessionExpired: () => {
          expiredTriggered = true;
        },
      });

      globalThis.fetch = (async (input: RequestInfo | URL) => {
        if (String(input).includes("/api/sync/ping")) return new Response(JSON.stringify({ userId: uid }), { status: 200 });
        return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
      }) as typeof fetch;

      await tabB.syncNow({ silentIfEmpty: true });
      assert.ok(expiredTriggered);
      const q = await listQueueByUser(uid);
      assert.equal(q.length, 1);
      assert.equal(q[0].status, "PENDING");
      await clearAllUserOfflineData(uid);
    });

    console.log(`\nALL ${passed}/3 PHASE 7 MULTI-TAB OFFLINE SYNC CHECKS PASSED`);
  } finally {
    globalThis.fetch = origFetch;
    if (origLocalStorage) {
      (globalThis as unknown as { localStorage: Storage }).localStorage = origLocalStorage;
    } else {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

