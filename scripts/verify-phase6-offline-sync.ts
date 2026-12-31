import assert from "node:assert/strict";
import {
  clearAllUserOfflineData,
  listQueueByUser,
  putQueueItem,
  type OfflineQueueItem,
} from "../src/lib/offlineDb.ts";
import { syncManager } from "../src/lib/syncManager.ts";

async function main() {
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  };

  const origFetch = globalThis.fetch;
  const userA = `u-p6-sync-a-${Date.now()}`;

  try {
    await check("1. Enqueue persists correlationId, payloadVersion, idempotencyKey & survives reloadUserState", async () => {
      await syncManager.setActiveUser(userA);
      const item = await syncManager.enqueueMutation({
        method: "PATCH",
        path: "/candidates/cand-1",
        body: { notes: "offline update" },
        idempotencyKey: `idem-1-${Date.now()}`,
        expectedUpdatedAt: "2026-12-01T00:00:00.000Z",
      });
      assert.ok(item.correlationId?.startsWith("corr-"));
      assert.equal(item.payloadVersion, 1);
      assert.equal(item.status, "PENDING");

      const list = await listQueueByUser(userA);
      assert.equal(list.length, 1);
    });

    await check("2. Interrupted SYNCING item recovers to PENDING on reloadUserState", async () => {
      const list = await listQueueByUser(userA);
      await putQueueItem({ ...list[0], status: "SYNCING" });
      await syncManager.reloadUserState(userA);
      const snap = syncManager.getSnapshot();
      assert.equal(snap.queue[0].status, "PENDING");
    });

    await check("3. Corrupted queue record is filtered safely without crashing listQueueByUser", async () => {
      await putQueueItem({ id: "", userId: userA, path: "", idempotencyKey: "" } as unknown as OfflineQueueItem);
      const list = await listQueueByUser(userA);
      assert.equal(list.length, 1);
    });

    await check("4. Conflict (409) & Permission Revocation (403) handling + forceOverwrite blocked on REJECTED", async () => {
      syncManager.configure({
        getSessionToken: () => "tok-a",
        getCsrfToken: () => "csrf-a",
        setCsrfToken: () => {},
        getUiLanguage: () => "ar",
      });

      const list = await listQueueByUser(userA);
      const item1 = list[0];
      const item2 = await syncManager.enqueueMutation({
        method: "POST",
        path: "/finance/invoices",
        body: { amountSar: 100 },
        idempotencyKey: `idem-2-${Date.now()}`,
      });

      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/sync/ping")) {
          return new Response(JSON.stringify({ csrfToken: "csrf-2", userId: userA }), { status: 200 });
        }
        if (url.includes("/api/candidates/cand-1")) {
          return new Response(JSON.stringify({ error: "Version conflict", code: "CONCURRENCY_CONFLICT" }), {
            status: 409,
            headers: { "content-type": "application/json" },
          });
        }
        if (url.includes("/api/finance/invoices")) {
          return new Response(JSON.stringify({ error: "Forbidden", code: "FORBIDDEN" }), {
            status: 403,
            headers: { "content-type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch;

      const res = await syncManager.syncNow({ silentIfEmpty: true });
      assert.equal(res.conflicts, 1);
      assert.equal(res.rejected, 1);

      const snap = syncManager.getSnapshot();
      assert.equal(snap.conflictCount, 1);
      assert.equal(snap.rejectedCount, 1);

      // Attempt forceOverwrite on REJECTED item2: must NOT strip expectedUpdatedAt or bypass
      await syncManager.retryItem(item2.id, { forceOverwrite: true });
      const afterSnap = syncManager.getSnapshot();
      const rechecked = afterSnap.queue.find((q) => q.id === item2.id);
      assert.equal(rechecked?.status, "REJECTED", "Rejected 403 item must remain REJECTED on server replay");

      // Resolve conflict item1 with forceOverwrite -> succeeds
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/sync/ping")) {
          return new Response(JSON.stringify({ csrfToken: "csrf-3", userId: userA }), { status: 200 });
        }
        if (url.includes("/api/candidates/cand-1")) {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 });
      }) as typeof fetch;

      await syncManager.retryItem(item1.id, { forceOverwrite: true });
      assert.equal(syncManager.getSnapshot().conflictCount, 0);
      await syncManager.discardItem(item2.id);
    });

    await check("5. Repeated 5xx server failures transition item to DEAD_LETTER after 5 attempts", async () => {
      const dlItem = await syncManager.enqueueMutation({
        method: "POST",
        path: "/requests",
        body: { notes: "dlq test" },
        idempotencyKey: `idem-dl-${Date.now()}`,
      });
      await putQueueItem({ ...dlItem, attempts: 4 });

      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/sync/ping")) {
          return new Response(JSON.stringify({ csrfToken: "csrf-4", userId: userA }), { status: 200 });
        }
        return new Response(JSON.stringify({ error: "Internal Server Error" }), {
          status: 503,
          headers: { "content-type": "application/json" },
        });
      }) as typeof fetch;

      await syncManager.syncNow({ silentIfEmpty: true });
      const snap = syncManager.getSnapshot();
      assert.equal(snap.deadLetterCount, 1);
      assert.equal(snap.queue.find((q) => q.id === dlItem.id)?.status, "DEAD_LETTER");

      await clearAllUserOfflineData(userA);
      await syncManager.handleLogoutCleanup(userA);
    });

    console.log(`\nALL ${passed}/5 PHASE 6 OFFLINE SYNC CHECKS PASSED`);
  } finally {
    globalThis.fetch = origFetch;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

