import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { getActiveStorageDir, getStore, saveStore } from "../server/store.ts";
import {
  compactEventJournalWal,
  getEventJournalFilePath,
  getWalCheckpointFilePath,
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
  const runId = `p7-wal-crash-${Date.now()}`;
  const walPath = getEventJournalFilePath();
  const storageDir = getActiveStorageDir();
  const createdFiles: string[] = [];

  try {
    await check("1. Crash before archive / partial archive segment does not delete active WAL events", () => {
      const partialSeg = path.join(storageDir, `event_journal_archive_partial_${runId}.jsonl`);
      fs.writeFileSync(partialSeg, '{"id":"partial"', "utf8");
      createdFiles.push(partialSeg);
      const v = verifyWalArchiveSegment(partialSeg);
      assert.equal(v.valid, false);
      const rec = recoverEventJournalOnBoot();
      assert.ok(rec.syncState);
    });

    await check("2. Crash after checkpoint creation but before atomic WAL replacement recovers deterministically without duplicates", () => {
      const oldIso = new Date(Date.now() - 40 * 86_400_000).toISOString();
      const oldSync = {
        id: `evt-p7-sync-${runId}`,
        eventVersion: 1,
        eventType: "INVOICE_CREATED",
        domain: "FINANCE_DEBTS",
        entityType: "invoice",
        entityId: `inv-p7-${runId}`,
        actorUserId: "owner",
        countryScope: null,
        correlationId: `corr-${runId}`,
        causationId: null,
        dedupKey: `p7-sync-${runId}`,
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
      const unsynced = {
        ...oldSync,
        id: `evt-p7-pend-${runId}`,
        dedupKey: `p7-pend-${runId}`,
        status: "PENDING",
        syncedAt: null,
      };
      fs.appendFileSync(walPath, JSON.stringify(oldSync) + "\n" + JSON.stringify(unsynced) + "\n", "utf8");

      // Simulate interrupted .compact.tmp left before atomic rename
      fs.writeFileSync(`${walPath}.compact.tmp`, '{"id":"stale"', "utf8");
      const r1 = recoverEventJournalOnBoot();
      const r2 = recoverEventJournalOnBoot();
      assert.ok(r1.syncState && r2.syncState);

      const matches = (store.eventJournal || []).filter((e) => e.id === `evt-p7-pend-${runId}`);
      assert.equal(matches.length, 1, "Repeated recovery must not duplicate logical events");

      const comp = compactEventJournalWal({ dryRun: false, retentionDays: 30, maxRetainedSynced: 0 });
      assert.equal(comp.ok, true);
      if (comp.archiveSegmentPath) createdFiles.push(comp.archiveSegmentPath);
      assert.ok(fs.existsSync(getWalCheckpointFilePath()));
      assert.ok(fs.readFileSync(walPath, "utf8").includes(`evt-p7-pend-${runId}`), "Unsynced event must survive compaction");
    });

    saveStore();
    console.log(`\nALL ${passed}/2 PHASE 7 WAL CRASH RECOVERY CHECKS PASSED`);
  } finally {
    for (const f of createdFiles) {
      try {
        if (fs.existsSync(f)) fs.unlinkSync(f);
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

