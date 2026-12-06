# WASIT ERP — Phase 7: Distributed Architecture Assessment

## 1. Current Single-Process JSON + WAL Limitations
- State is cached in-memory (`stateCache` in `server/store.ts`) and flushed atomically to `storage/esnad2_state.json`, paired with `storage/event_journal.jsonl`.
- Concurrency relies on Node's single-threaded event loop and in-memory promise mutexes (`outboxInFlight`, `cycleInFlight`, `incidentApprovalsInFlight`, `workflowQueueInFlight`).
- **Verdict**: **Multi-instance deployment is NOT supported** on the current storage engine (would cause split-brain `stateCache`, lost updates, and duplicate background worker execution).

## 2. Target Multi-Instance Migration Architecture (Design Only — Not Executed)
1. **PostgreSQL Primary Store**: Replace `esnad2_state.json` collections with normalized tables, `updated_at` optimistic concurrency columns, and `SELECT ... FOR UPDATE` row locks.
2. **Transactional Outbox Table**: Insert `domain_events` inside the same SQL `BEGIN ... COMMIT` transaction as business mutations (eliminating the 150ms deferred-save crash window).
3. **Redis + BullMQ**: Distributed worker ownership, lease locks (`SET NX PX`), rate limiting, and scheduled job queues (`whatsapp_scheduled_dispatcher`, `workflow_queue_processor`).
4. **Multi-Instance Idempotency**: Unique constraint `(user_id, endpoint, idempotency_key)` in PostgreSQL replacing `store.idempotencyRecords`.
5. **Backup, Recovery & Rollback**: Automated `pg_dump` / WAL-G PITR backups; dual-write shadow verification phase before cutover; reversible via feature flag keeping JSON snapshot export.

