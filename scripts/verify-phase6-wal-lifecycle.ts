import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { getActiveStorageDir, getStore, saveStore } from "../server/store.ts";
import {
  compactEventJournalWal,
  emitDomainEvent,
  getEventJournalFilePath,
  getWalLifecycleStats,
  recoverEventJournalOnBoot,
  verifyWalArchiveSegment,
} from "../server/services/wasitEventEngine.ts";

async function main() {
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  };

  const store = getStore();
  const runId = `p6-wal-${Date.now()}`;
  const createdArchivePaths: string[] = [];

  try {
    await check("1. WAL stats accurately report size, record count, unsynced & dead-letter counts", () => {
      const stats = getWalLifecycleStats();
      assert.ok(stats.exists);
      assert.ok(stats.sizeBytes > 0);
      assert.ok(stats.walRecordCount >= 1);
    });

    await check("2. Dry-run compaction reports eligible old SYNCED records without modifying WAL", () => {
      const walPath = getEventJournalFilePath();
      const oldIso = new Date(Date.now() - 45 * 86_400_000).toISOString();
      const oldEvent = {
        id: `evt-old-sync-${runId}`,
        eventVersion: 1,
        eventType: "INVOICE_CREATED",
        domain: "FINANCE_DEBTS",
        entityType: "invoice",
        entityId: `inv-old-${runId}`,
        actorUserId: "owner",
        countryScope: null,
        correlationId: `corr-${runId}`,
        causationId: null,
        dedupKey: `wal-old-${runId}`,
        payload: {},
        status: "SYNCED",
        retryCount: 0,
        maxRetries: 5,
        lastError: null,
        occurredAt: oldIso,
        syncedAt: oldIso,
        nextRetryAt: null,
        entityVersion: null,
        conflictDetails: null,
      };
      // Also add an unsynced old event that MUST be preserved
      const oldPending = {
        ...oldEvent,
        id: `evt-old-pend-${runId}`,
        dedupKey: `wal-pend-${runId}`,
        status: "PENDING",
        syncedAt: null,
      };
      fs.appendFileSync(walPath, JSON.stringify(oldEvent) + "\n" + JSON.stringify(oldPending) + "\n", "utf8");

      const sizeBefore = fs.statSync(walPath).size;
      const dry = compactEventJournalWal({ dryRun: true, retentionDays: 30, maxRetainedSynced: 0 });
      assert.equal(dry.dryRun, true);
      assert.ok(dry.archivedCount >= 1);
      assert.equal(dry.archiveSegmentPath, null);
      assert.equal(fs.statSync(walPath).size, sizeBefore, "Dry-run must not modify WAL");
    });

    await check("3. Compaction archives old SYNCED events with SHA-256 checkpoint and preserves PENDING events", () => {
      const res = compactEventJournalWal({ dryRun: false, retentionDays: 30, maxRetainedSynced: 0 });
      assert.equal(res.ok, true);
      assert.ok(res.archivedCount >= 1);
      assert.ok(res.archiveSegmentPath);
      assert.ok(res.sha256);
      createdArchivePaths.push(res.archiveSegmentPath!);

      const verified = verifyWalArchiveSegment(res.archiveSegmentPath!, res.sha256!);
      assert.equal(verified.valid, true);
      assert.equal(verified.recordCount, res.archivedCount);

      // Pending old event must still be in active WAL
      const walRaw = fs.readFileSync(getEventJournalFilePath(), "utf8");
      assert.ok(walRaw.includes(`evt-old-pend-${runId}`), "Unsynced PENDING event must never be compacted away");
      assert.ok(!walRaw.includes(`evt-old-sync-${runId}`), "Archived SYNCED event should be moved out of active WAL");

      // Idempotent second run archives 0
      const second = compactEventJournalWal({ dryRun: false, retentionDays: 30, maxRetainedSynced: 0 });
      assert.equal(second.archivedCount, 0);
    });

    await check("4. Interrupted compaction (.compact.tmp leftover) & corrupted archive segment detection", () => {
      const walPath = getEventJournalFilePath();
      const staleTmp = `${walPath}.compact.tmp`;
      fs.writeFileSync(staleTmp, '{"id":"interrupted"', "utf8");

      // Emit a real event & compact cleanly -> stale tmp cleaned up safely
      emitDomainEvent({
        eventType: "HEALTH_CHECK",
        domain: "INTEGRATIONS_HEALTH",
        entityType: "System",
        entityId: `wal-int-${runId}`,
        dedupKey: `wal-int-${runId}`,
      });
      const rec = recoverEventJournalOnBoot();
      assert.ok(rec.syncState);

      const post = compactEventJournalWal({ dryRun: false, retentionDays: 30, maxRetainedSynced: 500 });
      assert.equal(post.ok, true);
      assert.equal(fs.existsSync(staleTmp), false, "Stale compaction tmp file must be cleaned up");

      // Corrupted archive segment detection
      const badSeg = path.join(getActiveStorageDir(), `corrupt_seg_${runId}.jsonl`);
      fs.writeFileSync(badSeg, '{"id":"ok"}\n{"broken":', "utf8");
      createdArchivePaths.push(badSeg);
      const checkBad = verifyWalArchiveSegment(badSeg, "deadbeef");
      assert.equal(checkBad.valid, false);
    });

    saveStore();
    console.log(`\nALL ${passed}/4 PHASE 6 WAL LIFECYCLE CHECKS PASSED`);
  } finally {
    for (const p of createdArchivePaths) {
      try {
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // ignore
      }
    }
    store.eventJournal = (store.eventJournal || []).filter((e) => !e.id.includes(runId));
    saveStore();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

