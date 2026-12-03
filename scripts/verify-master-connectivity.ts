import assert from "node:assert/strict";
import { clearAllUserOfflineData } from "../src/lib/offlineDb.ts";
import { computeBackoffMs, OfflineSyncManager } from "../src/lib/syncManager.ts";

async function main() {
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  };

  const origFetch = globalThis.fetch;
  const origNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const origWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  const origDocumentDescriptor = Object.getOwnPropertyDescriptor(globalThis, "document");

  const uid = `u-master-conn-${Date.now()}`;

  try {
    await check("1. Single failed probe or transient apiRequest failure does NOT flicker offline (threshold >= 2)", async () => {
      const mgr = new OfflineSyncManager({
        failureThreshold: 2,
        recoveryThreshold: 2,
        probeTimeoutMs: 2000,
      });
      await mgr.setActiveUser(uid);
      mgr.configure({
        getSessionToken: () => "tok-1",
        getCsrfToken: () => "csrf-1",
        setCsrfToken: () => {},
        getUiLanguage: () => "en",
      });

      // 1st probe fails with 503 -> stays online (no single-probe flicker)
      globalThis.fetch = (async () => new Response("unavailable", { status: 503 })) as typeof fetch;
      const first = await mgr.checkConnectivityAndSync(false);
      assert.equal(first, false);
      assert.equal(mgr.getSnapshot().consecutiveFailures, 1);
      assert.equal(mgr.getSnapshot().isOffline, false, "Single failure must NOT flip isOffline to true");
      assert.equal(mgr.getSnapshot().networkStatus, "online");
      assert.ok(mgr.getSnapshot().backoffMs > 0);

      // 2nd consecutive failure -> crosses threshold -> SERVER_UNREACHABLE & offline
      const second = await mgr.checkConnectivityAndSync(false);
      assert.equal(second, false);
      assert.equal(mgr.getSnapshot().consecutiveFailures, 2);
      assert.equal(mgr.getSnapshot().isOffline, true);
      assert.equal(mgr.getSnapshot().connectivityState, "SERVER_UNREACHABLE");

      // Separate instance: single transient setNetworkStatus("offline") does not flicker when navigator.onLine !== false
      const mgr2 = new OfflineSyncManager({ failureThreshold: 2 });
      mgr2.setNetworkStatus("offline");
      assert.equal(mgr2.getSnapshot().isOffline, false);
      assert.equal(mgr2.getSnapshot().consecutiveFailures, 1);
      mgr2.setNetworkStatus("offline");
      assert.equal(mgr2.getSnapshot().isOffline, true);
      assert.equal(mgr2.getSnapshot().connectivityState, "SERVER_UNREACHABLE");
    });

    await check("2. Recovery confirmation requires consecutive successes (SERVER_UNREACHABLE -> RECOVERING -> SYNC_CONNECTED)", async () => {
      const mgr = new OfflineSyncManager({
        failureThreshold: 2,
        recoveryThreshold: 2,
      });
      await mgr.setActiveUser(uid);
      mgr.configure({
        getSessionToken: () => "tok-2",
        getCsrfToken: () => "csrf-2",
        setCsrfToken: () => {},
        getUiLanguage: () => "en",
      });

      globalThis.fetch = (async () => {
        throw new Error("ECONNREFUSED");
      }) as typeof fetch;
      await mgr.checkConnectivityAndSync(false);
      await mgr.checkConnectivityAndSync(false);
      assert.equal(mgr.getSnapshot().connectivityState, "SERVER_UNREACHABLE");
      assert.equal(mgr.getSnapshot().isOffline, true);

      // 1st recovery probe succeeds -> RECOVERING
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ ok: true, userId: uid, csrfToken: "csrf-new" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })) as typeof fetch;

      const r1 = await mgr.checkConnectivityAndSync(false);
      assert.equal(r1, false, "First background recovery probe enters RECOVERING, not yet confirmed");
      assert.equal(mgr.getSnapshot().connectivityState, "RECOVERING");
      assert.equal(mgr.getSnapshot().networkStatus, "reconnecting");
      assert.equal(mgr.getSnapshot().consecutiveSuccesses, 1);

      // 2nd consecutive recovery probe succeeds -> SYNC_CONNECTED
      const r2 = await mgr.checkConnectivityAndSync(false);
      assert.equal(r2, true);
      assert.equal(mgr.getSnapshot().connectivityState, "SYNC_CONNECTED");
      assert.equal(mgr.getSnapshot().networkStatus, "online");
      assert.equal(mgr.getSnapshot().isOffline, false);
      assert.equal(mgr.getSnapshot().consecutiveFailures, 0);
      assert.equal(mgr.getSnapshot().backoffMs, 0);
    });

    await check("3. Stale-response sequence guard prevents slow failed probe from overwriting newer healthy probe", async () => {
      const mgr = new OfflineSyncManager({
        failureThreshold: 1,
        recoveryThreshold: 1,
      });
      await mgr.setActiveUser(uid);

      let callNum = 0;
      globalThis.fetch = (async () => {
        callNum += 1;
        if (callNum === 1) {
          // Slow probe #1: resolves late with 503
          await new Promise((r) => setTimeout(r, 100));
          return new Response("slow fail", { status: 503 });
        }
        // Fast probe #2: resolves quickly with 200 OK
        await new Promise((r) => setTimeout(r, 10));
        return new Response(JSON.stringify({ ok: true, userId: uid }), { status: 200 });
      }) as typeof fetch;

      const slowProbe = mgr.checkConnectivityAndSync(false);
      await new Promise((r) => setTimeout(r, 15));
      const fastProbe = mgr.checkConnectivityAndSync(true);

      const fastOk = await fastProbe;
      assert.equal(fastOk, true);
      assert.equal(mgr.getSnapshot().connectivityState, "SYNC_CONNECTED");

      await slowProbe;
      // Even after slowProbe settles, state MUST remain SYNC_CONNECTED (not overwritten by stale 503)
      assert.equal(mgr.getSnapshot().connectivityState, "SYNC_CONNECTED");
      assert.equal(mgr.getSnapshot().isOffline, false);
      assert.equal(mgr.getSnapshot().consecutiveFailures, 0);
    });

    await check("4. Unified states: AUTHENTICATION_EXPIRED, SYNC_PENDING, SYNC_FAILED, INTERNET_OFFLINE", async () => {
      const mgr = new OfflineSyncManager({ failureThreshold: 2, recoveryThreshold: 1 });
      let sessionExpiredFired = false;
      await mgr.setActiveUser(uid);
      mgr.configure({
        getSessionToken: () => "tok-401",
        getCsrfToken: () => "c",
        setCsrfToken: () => {},
        getUiLanguage: () => "en",
        onSessionExpired: () => {
          sessionExpiredFired = true;
        },
      });

      // 401 -> AUTHENTICATION_EXPIRED (server reachable, not offline)
      globalThis.fetch = (async () => new Response("Unauthorized", { status: 401 })) as typeof fetch;
      const reachable = await mgr.checkConnectivityAndSync(false);
      assert.equal(reachable, true);
      assert.equal(sessionExpiredFired, true);
      assert.equal(mgr.getSnapshot().connectivityState, "AUTHENTICATION_EXPIRED");
      assert.equal(mgr.getSnapshot().isOffline, false);

      // 200 OK clears authExpired; enqueue item -> SYNC_PENDING
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ ok: true, userId: uid }), { status: 200 })) as typeof fetch;
      await mgr.enqueueMutation({
        method: "POST",
        path: "/customers",
        body: { fullName: "Pending Customer" },
        idempotencyKey: `mc-pend-${Date.now()}`,
      });
      // Probe without auto-syncing by checking snapshot right after enqueue while authExpired resets
      await mgr.setActiveUser(uid); // resets authExpired
      assert.equal(mgr.getSnapshot().connectivityState, "SYNC_PENDING");

      // Simulate 409 conflict during syncNow -> SYNC_FAILED
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        if (String(input).includes("/api/sync/ping")) {
          return new Response(JSON.stringify({ ok: true, userId: uid }), { status: 200 });
        }
        return new Response(JSON.stringify({ error: "Conflict", code: "CONCURRENCY_CONFLICT" }), {
          status: 409,
          headers: { "content-type": "application/json" },
        });
      }) as typeof fetch;
      await mgr.syncNow({ silentIfEmpty: true });
      assert.equal(mgr.getSnapshot().connectivityState, "SYNC_FAILED");

      // navigator.onLine = false -> INTERNET_OFFLINE
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: { onLine: false },
      });
      await mgr.checkConnectivityAndSync(false);
      assert.equal(mgr.getSnapshot().connectivityState, "INTERNET_OFFLINE");
      assert.equal(mgr.getSnapshot().isOffline, true);

      if (origNavigatorDescriptor) {
        Object.defineProperty(globalThis, "navigator", origNavigatorDescriptor);
      }
    });

    await check("5. Jittered bounded exponential backoff grows and stays within bounds", () => {
      const b1 = computeBackoffMs(1, 4000, 60_000, 0.25, () => 0.5); // 4000
      const b2 = computeBackoffMs(2, 4000, 60_000, 0.25, () => 0.5); // 8000
      const b3 = computeBackoffMs(3, 4000, 60_000, 0.25, () => 0.5); // 16000
      const b6 = computeBackoffMs(6, 4000, 60_000, 0.25, () => 1.0); // capped at 60000
      const bMin = computeBackoffMs(1, 4000, 60_000, 0.25, () => 0.0); // 3000

      assert.equal(b1, 4000);
      assert.equal(b2, 8000);
      assert.equal(b3, 16000);
      assert.equal(b6, 60_000);
      assert.equal(bMin, 3000);
    });

    await check("6. Pause nonessential polling when tab is hidden & reconcile on visibility restore", async () => {
      const winListeners = new Map<string, Set<() => void>>();
      const docListeners = new Map<string, Set<() => void>>();
      const mockDoc = {
        hidden: true,
        visibilityState: "hidden" as DocumentVisibilityState,
        addEventListener(type: string, fn: () => void) {
          if (!docListeners.has(type)) docListeners.set(type, new Set());
          docListeners.get(type)!.add(fn);
        },
        removeEventListener(type: string, fn: () => void) {
          docListeners.get(type)?.delete(fn);
        },
      };
      const mockWin = {
        addEventListener(type: string, fn: () => void) {
          if (!winListeners.has(type)) winListeners.set(type, new Set());
          winListeners.get(type)!.add(fn);
        },
        removeEventListener(type: string, fn: () => void) {
          winListeners.get(type)?.delete(fn);
        },
      };

      Object.defineProperty(globalThis, "window", { configurable: true, value: mockWin });
      Object.defineProperty(globalThis, "document", { configurable: true, value: mockDoc });
      Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } });

      let probeCalls = 0;
      globalThis.fetch = (async () => {
        probeCalls += 1;
        return new Response(JSON.stringify({ ok: true, userId: uid }), { status: 200 });
      }) as typeof fetch;

      const mgr = new OfflineSyncManager({
        onlineHeartbeatMs: 25,
        baseBackoffMs: 25,
      });
      await mgr.setActiveUser(uid);
      const stop = mgr.startNetworkMonitor();

      // While hidden, no background heartbeat probes should fire
      await new Promise((r) => setTimeout(r, 90));
      assert.equal(probeCalls, 0, "Polling must pause while document.hidden is true");

      // Restore visibility -> must immediately reconcile
      mockDoc.hidden = false;
      mockDoc.visibilityState = "visible";
      for (const fn of docListeners.get("visibilitychange") || []) {
        fn();
      }
      await new Promise((r) => setTimeout(r, 30));
      assert.ok(probeCalls >= 1, "Visibility restore must trigger immediate reconciliation probe");

      stop();
    });

    console.log(`\nALL ${passed}/6 MASTER CONNECTIVITY CHECKS PASSED`);
  } finally {
    globalThis.fetch = origFetch;
    if (origNavigatorDescriptor) {
      Object.defineProperty(globalThis, "navigator", origNavigatorDescriptor);
    }
    if (origWindowDescriptor) {
      Object.defineProperty(globalThis, "window", origWindowDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).window;
    }
    if (origDocumentDescriptor) {
      Object.defineProperty(globalThis, "document", origDocumentDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).document;
    }
    await clearAllUserOfflineData(uid);
  }
}

main().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});

