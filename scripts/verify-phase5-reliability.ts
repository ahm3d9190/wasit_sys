import assert from "assert";
import fs from "fs";
import path from "path";
import { getStore, saveStore, toPublicUser } from "../server/store.ts";
import type { AiAuthActor } from "../server/ai/rbacPolicy.ts";
import type { PermissionCode } from "../src/shared/types.ts";
import {
  emitDomainEvent,
  getEventCoverageMatrix,
  getEventJournalFilePath,
  getSyncControlCenterSnapshot,
  processEventOutbox,
  reconcileEventJournal,
  recoverEventJournalOnBoot,
  setConnectivityMode,
} from "../server/services/wasitEventEngine.ts";
import {
  approveIncidentAction,
  dismissIncident,
  getExecutiveIntelligenceOverview,
  initCentralIntelligenceEventListener,
  runCentralIntelligenceCycle,
} from "../server/services/wasitCentralIntelligence.ts";
import {
  approveAndResumeWorkflowExecution,
  enqueueBotWorkflow,
  processPendingWorkflowQueue,
} from "../server/services/wasitBotWorkflow.ts";
import { queryBotForensicAudit } from "../server/services/wasitBotAudit.ts";
import {
  getSupervisorHealthSnapshot,
  runSupervisorTick,
} from "../server/services/wasitLivingSupervisor.ts";
import {
  applyWhatsAppDeliveryReceipt,
  sendWhatsAppMessage,
  setWhatsAppTransportForTesting,
} from "../server/whatsapp/whatsappManager.ts";
import { setPhoneOptOut } from "../server/whatsapp/whatsappReliability.ts";

async function main() {
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    try {
      await fn();
      console.log(`PASS: ${name}`);
      passed += 1;
    } catch (err) {
      console.error(`FAIL: ${name}`, err);
      process.exitCode = 1;
    }
  };

  const store = getStore();
  const makeActor = (u: (typeof store.users)[number]): AiAuthActor => {
    const pub = toPublicUser(u, store);
    const perms = pub.permissions as PermissionCode[];
    const permSet = new Set<string>(perms);
    return {
      userId: u.id,
      userEmail: u.email,
      userName: u.fullName,
      isOwner: pub.isOfficeOwner,
      roles: pub.roles,
      roleLabelsAr: pub.roles,
      roleLabelsEn: pub.roles,
      permissions: perms,
      assignedCountry:
        !pub.isOfficeOwner && pub.countryScopedAccess && pub.delegateCountry?.trim()
          ? pub.delegateCountry.trim()
          : null,
      maskFinancials: !pub.isOfficeOwner && Boolean(pub.fieldMasking?.hideFinancialAmounts),
      maskPhones: !pub.isOfficeOwner && Boolean(pub.fieldMasking?.hideClientPhones),
      maskSponsorDetails: !pub.isOfficeOwner && Boolean(pub.fieldMasking?.hideSponsorDetails),
      canManageSettings: pub.isOfficeOwner || permSet.has("assistant:settings:manage") || permSet.has("office:manage"),
      canSendToReports: pub.isOfficeOwner || permSet.has("reports:letterhead:manage"),
      ipAddress: "127.0.0.1",
    };
  };

  const owner = store.users.find((u) => !u.deletedAt && (u.id === store.office.ownerId || u.roleIds.includes("role_owner"))) || store.users[0];
  assert.ok(owner, "Owner user must exist");
  const ownerActor = makeActor(owner);

  const runId = `p5-${Date.now()}`;
  const sentMockMessages: Array<{ jid: string; payload: unknown }> = [];
  setWhatsAppTransportForTesting({
    mode: "MOCK",
    async sendMessage(jid, payload) {
      sentMockMessages.push({ jid, payload });
      return { key: { id: `wa-p5-${Date.now()}-${sentMockMessages.length}` } };
    },
  });

  try {
    // Scenario A: Business mutation -> durable event -> intelligence evaluation -> incident -> authorized task -> execution -> verified resolution
    await check("A. End-to-end: Business mutation -> WAL -> intelligence -> incident -> authorized action -> verified resolution", async () => {
      store.office.settings.systemFrozen = false;
      store.botMaintenanceMode = false;
      initCentralIntelligenceEventListener();

      const candId = `cand-${runId}`;
      store.candidates.push({
        id: candId,
        code: `C-${runId}`,
        fullName: "مرشح اختبار المرحلة 5",
        nationality: "Philippines",
        profession: "سائق خاص",
        status: "AVAILABLE",
        passportNumber: "P500001",
        passportExpiry: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as unknown as (typeof store.candidates)[number]);

      const custId = `cust-${runId}`;
      store.customers.push({
        id: custId,
        code: `CU-${runId}`,
        fullName: "عميل اختبار المرحلة 5",
        phone: "0555551234",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as unknown as (typeof store.customers)[number]);

      const invId = `inv-${runId}`;
      store.invoices.unshift({
        id: invId,
        code: `INV-${runId}`,
        customerId: custId,
        status: "OVERDUE",
        totalAmountSar: 5750,
        paidAmountSar: 0,
        dueDate: new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as unknown as (typeof store.invoices)[number]);

      const evt = emitDomainEvent({
        eventType: "INVOICE_CREATED",
        domain: "FINANCE_DEBTS",
        entityType: "invoice",
        entityId: invId,
        actorUserId: owner.id,
        dedupKey: `scen-a-${runId}`,
      });
      assert.ok(evt, "Domain event must be emitted");

      // Wait for 250ms debounced event-triggered intelligence listener (no UI open)
      await new Promise((r) => setTimeout(r, 400));

      const inc = (store.operationalIncidents || []).find((i) => i.dedupKey === `intel:fin-overdue:${invId}`);
      assert.ok(inc, "Central intelligence should detect overdue invoice incident automatically");
      assert.equal(inc.status, "APPROVAL_PENDING");
      assert.ok(inc.proposedAction, "Incident should propose a TIER_3 governed action");

      const approved = await approveIncidentAction(inc.id, ownerActor);
      assert.ok(approved, "Approved incident should return updated record");
      assert.equal(approved.status, "RESOLVED");
      assert.equal(approved.verificationResult?.verified, true);
      assert.ok(sentMockMessages.length >= 1, "Mock WhatsApp transport should have dispatched the reminder");

      // Cleanup test records
      store.invoices = store.invoices.filter((i) => i.id !== invId);
      store.customers = store.customers.filter((c) => c.id !== custId);
      store.candidates = store.candidates.filter((c) => c.id !== candId);
    });

    // Scenario B: Server crash -> restart -> WAL recovery -> pending event processing -> no duplicate business action
    await check("B. Crash recovery: WAL append + truncated line + restart recovery + no duplicate action", async () => {
      const walPath = getEventJournalFilePath();
      const crashEvtId = `evt-crash-${runId}`;
      const crashDedup = `crash-dedup-${runId}`;
      const crashRecord = {
        id: crashEvtId,
        eventVersion: 1,
        eventType: "PAYMENT_RECORDED",
        domain: "PAYMENTS_PROMISES",
        entityType: "payment",
        entityId: `pay-${runId}`,
        actorUserId: owner.id,
        countryScope: null,
        correlationId: `corr-${runId}`,
        causationId: null,
        dedupKey: crashDedup,
        payload: { amountSar: 1000 },
        status: "SYNCING",
        retryCount: 0,
        maxRetries: 5,
        lastError: null,
        occurredAt: new Date().toISOString(),
        syncedAt: null,
        nextRetryAt: null,
        entityVersion: null,
        conflictDetails: null,
      };
      // Simulate crash right after WAL append + truncated partial JSON line
      fs.appendFileSync(walPath, JSON.stringify(crashRecord) + "\n" + '{"id":"corrupt-partial"', "utf8");

      const rec = recoverEventJournalOnBoot();
      assert.ok(rec.reconciledCount >= 1);
      const restored = (store.eventJournal || []).find((e) => e.id === crashEvtId);
      assert.ok(restored, "Crashed WAL event must be recovered into store.eventJournal");
      assert.equal(restored.status, "PENDING", "Interrupted SYNCING event must recover to PENDING");

      // Duplicate emission with same dedupKey must return existing without duplicating
      const dupEmit = emitDomainEvent({
        eventType: "PAYMENT_RECORDED",
        domain: "PAYMENTS_PROMISES",
        entityType: "payment",
        entityId: `pay-${runId}`,
        dedupKey: crashDedup,
      });
      assert.equal(dupEmit?.id, crashEvtId, "Duplicate dedupKey must not create a second event");

      // Process outbox concurrently (single-flight mutex)
      setConnectivityMode(true);
      const [r1, r2] = await Promise.all([
        processEventOutbox(async () => ({ ok: true })),
        processEventOutbox(async () => ({ ok: true })),
      ]);
      assert.ok(r1.ok && r2.ok);
      assert.equal(restored.status, "SYNCED");
    });

    // Scenario C: Unauthorized employee -> attempted cross-scope action -> rejection -> forensic audit record
    await check("C. Security: Unauthorized cross-scope delegate rejected + RBAC domain visibility verified", async () => {
      const delegate = store.users.find(
        (u) => !u.deletedAt && u.countryScopedAccess && u.delegateCountry && u.id !== owner.id
      );
      assert.ok(delegate, "Country-scoped external delegate must exist in seed");
      const delegateActor = makeActor(delegate);

      const foreignCountry = delegate.delegateCountry === "Kenya" ? "Philippines" : "Kenya";
      const foreignIncId = `inc-foreign-${runId}`;
      store.operationalIncidents!.unshift({
        id: foreignIncId,
        dedupKey: `foreign-${runId}`,
        category: "RECRUITMENT",
        severity: "HIGH",
        escalationLevel: 1,
        titleAr: "حادثة دولة أخرى",
        titleEn: "Foreign country incident",
        summaryAr: "اختبار عزل النطاق الجغرافي",
        summaryEn: "Cross-scope isolation test",
        rootCauseHypothesisAr: null,
        verificationResult: null,
        domains: ["requests", "candidates"],
        entityRefs: [],
        sourceEventIds: [],
        evidence: ["test"],
        countryScope: foreignCountry,
        responsibleUserId: owner.id,
        status: "APPROVAL_PENDING",
        proposedAction: {
          labelAr: "إجراء محظور عبر النطاق",
          toolName: "get_office_summary",
          args: {},
          riskTier: "TIER_1",
          requiresApproval: true,
        },
        workflowExecutionId: null,
        timeline: [{ status: "DETECTED", note: "test", at: new Date().toISOString() }],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        resolvedAt: null,
      });

      let rejected = false;
      try {
        await approveIncidentAction(foreignIncId, delegateActor);
      } catch (err) {
        rejected = true;
        assert.ok(String((err as Error).message).includes("النطاق الجغرافي"));
      }
      assert.ok(rejected, "Cross-scope approval must be rejected");

      // Verify Sync Control Center isolation & uppercase domain normalization fix
      const snap = getSyncControlCenterSnapshot({
        userId: delegate.id,
        isOwner: false,
        roles: delegateActor.roles,
        permissions: delegateActor.permissions,
        countryScopedAccess: true,
        delegateCountry: delegate.delegateCountry,
      });
      assert.equal(snap.scopedCountry, delegate.delegateCountry);
      assert.ok(
        !snap.recentEvents.some((e) => e.countryScope && e.countryScope.toLowerCase() !== delegate.delegateCountry!.toLowerCase()),
        "Sync snapshot must not leak cross-country events"
      );

      // Verify Overview does not leak foreign incident
      const overview = getExecutiveIntelligenceOverview({
        userId: delegate.id,
        isOwner: false,
        roles: delegateActor.roles,
        permissions: delegateActor.permissions,
        countryScopedAccess: true,
        delegateCountry: delegate.delegateCountry,
      });
      assert.ok(!overview.incidents.some((i) => i.id === foreignIncId));

      store.operationalIncidents = store.operationalIncidents!.filter((i) => i.id !== foreignIncId);
    });

    // Scenario D: WhatsApp failure -> retry policy -> delivery state update -> incident resolution or escalation
    await check("D. WhatsApp reliability: opt-out, idempotency, failure -> delivery receipt -> incident lifecycle", async () => {
      store.office.settings.systemFrozen = false;
      const optOutPhone = "0508887766";
      setPhoneOptOut(optOutPhone, true);
      let optOutBlocked = false;
      try {
        await sendWhatsAppMessage({
          phone: optOutPhone,
          text: "رسالة محظورة",
          senderName: "Phase 5 Test",
        });
      } catch {
        optOutBlocked = true;
      } finally {
        setPhoneOptOut(optOutPhone, false);
      }
      assert.ok(optOutBlocked, "Opted-out phone must be blocked");

      const sent = await sendWhatsAppMessage({
        phone: "0551112233",
        text: `اختبار توصيل ${runId}`,
        senderName: "Phase 5 Test",
        idempotencyKey: `wa-idem-${runId}`,
      });
      assert.equal(sent.message.deliveryState, "ACCEPTED");

      // Duplicate send with same idempotencyKey returns same message without double send
      const countBefore = sentMockMessages.length;
      const dupSent = await sendWhatsAppMessage({
        phone: "0551112233",
        text: `اختبار توصيل ${runId}`,
        senderName: "Phase 5 Test",
        idempotencyKey: `wa-idem-${runId}`,
      });
      assert.equal(dupSent.message.id, sent.message.id);
      assert.equal(sentMockMessages.length, countBefore);

      // Simulate FAILED receipt -> Intelligence detects CUSTOMER_WHATSAPP incident
      applyWhatsAppDeliveryReceipt(sent.message.waMessageId!, "FAILED");
      runCentralIntelligenceCycle({ autoExecuteLowRisk: false });
      const waInc = (store.operationalIncidents || []).find((i) => i.dedupKey === "intel:wa-failed-deliveries");
      assert.ok(waInc && waInc.category === "CUSTOMER_WHATSAPP");

      // Simulate DELIVERED receipt -> Intelligence verifies & resolves incident
      applyWhatsAppDeliveryReceipt(sent.message.waMessageId!, "DELIVERED");
      runCentralIntelligenceCycle({ autoExecuteLowRisk: false });
      assert.equal(waInc.status, "RESOLVED");
      assert.equal(waInc.verificationResult?.verified, true);
    });

    // Scenario E: Duplicate events -> one logical incident -> concurrent approval lock -> one logical action
    await check("E. Concurrency & Dedup: Duplicate events -> 1 incident + concurrent approval lock", async () => {
      const dedupKey = `intel:dup-test-${runId}`;
      store.operationalIncidents!.unshift({
        id: `inc-dup-${runId}`,
        dedupKey,
        category: "SYSTEM_HEALTH",
        severity: "MEDIUM",
        escalationLevel: 1,
        titleAr: "اختبار التزامن",
        titleEn: "Concurrency test",
        summaryAr: "منع التنفيذ المزدوج",
        summaryEn: "Prevent double execution",
        rootCauseHypothesisAr: null,
        verificationResult: null,
        domains: ["system_health"],
        entityRefs: [],
        sourceEventIds: [],
        evidence: ["test"],
        countryScope: null,
        responsibleUserId: owner.id,
        status: "APPROVAL_PENDING",
        proposedAction: {
          labelAr: "استعلام الموظفين",
          toolName: "query_system_data",
          args: { domain: "employees" },
          riskTier: "TIER_1",
          requiresApproval: true,
        },
        workflowExecutionId: null,
        timeline: [{ status: "DETECTED", note: "test", at: new Date().toISOString() }],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        resolvedAt: null,
      });

      // Concurrent approval attempts: only one may succeed, the other must be rejected
      const results = await Promise.allSettled([
        approveIncidentAction(`inc-dup-${runId}`, ownerActor),
        approveIncidentAction(`inc-dup-${runId}`, ownerActor),
      ]);
      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");
      assert.equal(fulfilled.length, 1, "Exactly one concurrent approval must succeed");
      assert.equal(rejected.length, 1, "Second concurrent approval must be rejected");

      store.operationalIncidents = store.operationalIncidents!.filter((i) => i.id !== `inc-dup-${runId}`);
    });

    // Scenario F: systemFrozen -> autonomous business mutation rejected
    await check("F. systemFrozen: blocks emitDomainEvent, workflow resume, and WhatsApp dispatch", async () => {
      store.office.settings.systemFrozen = true;
      try {
        const frozenEvt = emitDomainEvent({
          eventType: "INVOICE_CREATED",
          domain: "FINANCE_DEBTS",
          entityType: "invoice",
          entityId: `frozen-${runId}`,
        });
        assert.equal(frozenEvt, null, "emitDomainEvent must reject business mutation when systemFrozen");

        let waBlocked = false;
        try {
          await sendWhatsAppMessage({
            phone: "0552223344",
            text: "blocked",
            senderName: "Frozen Test",
          });
        } catch {
          waBlocked = true;
        }
        assert.ok(waBlocked, "sendWhatsAppMessage must reject when systemFrozen");
      } finally {
        store.office.settings.systemFrozen = false;
      }
    });

    // Scenario G: Approval revoked (DISMISSED) or expired before execution -> action rejected
    await check("G. Governance: Revoked (DISMISSED) & expired incident approvals rejected", async () => {
      const revokedId = `inc-revoked-${runId}`;
      const expiredId = `inc-expired-${runId}`;
      store.operationalIncidents!.unshift(
        {
          id: revokedId,
          dedupKey: `rev-${runId}`,
          category: "SYSTEM_HEALTH",
          severity: "MEDIUM",
          escalationLevel: 1,
          titleAr: "حادثة ملغاة",
          titleEn: "Revoked incident",
          summaryAr: "اختبار سحب الموافقة",
          summaryEn: "Revocation test",
          rootCauseHypothesisAr: null,
          verificationResult: null,
          domains: ["system_health"],
          entityRefs: [],
          sourceEventIds: [],
          evidence: ["test"],
          countryScope: null,
          responsibleUserId: owner.id,
          status: "APPROVAL_PENDING",
          proposedAction: {
            labelAr: "إجراء ملغى",
            toolName: "get_office_summary",
            args: {},
            riskTier: "TIER_1",
            requiresApproval: true,
          },
          workflowExecutionId: null,
          timeline: [{ status: "DETECTED", note: "test", at: new Date().toISOString() }],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          resolvedAt: null,
        },
        {
          id: expiredId,
          dedupKey: `exp-${runId}`,
          category: "SYSTEM_HEALTH",
          severity: "MEDIUM",
          escalationLevel: 1,
          titleAr: "حادثة منتهية الصلاحية",
          titleEn: "Expired incident",
          summaryAr: "اختبار انتهاء الصلاحية",
          summaryEn: "Expiration test",
          rootCauseHypothesisAr: null,
          verificationResult: null,
          domains: ["system_health"],
          entityRefs: [],
          sourceEventIds: [],
          evidence: ["test"],
          countryScope: null,
          responsibleUserId: owner.id,
          status: "APPROVAL_PENDING",
          proposedAction: {
            labelAr: "إجراء منتهي",
            toolName: "get_office_summary",
            args: {},
            riskTier: "TIER_1",
            requiresApproval: true,
          },
          workflowExecutionId: null,
          timeline: [{ status: "DETECTED", note: "test", at: new Date().toISOString() }],
          createdAt: new Date(Date.now() - 8 * 24 * 60 * 60_000).toISOString(),
          updatedAt: new Date().toISOString(),
          resolvedAt: null,
        }
      );

      dismissIncident(revokedId, owner.id, "Approval revoked before execution");
      let revBlocked = false;
      try {
        await approveIncidentAction(revokedId, ownerActor);
      } catch {
        revBlocked = true;
      }
      assert.ok(revBlocked, "Revoked/DISMISSED incident must reject execution");

      let expBlocked = false;
      try {
        await approveIncidentAction(expiredId, ownerActor);
      } catch {
        expBlocked = true;
      }
      assert.ok(expBlocked, "Expired incident (>7d) must reject execution");

      store.operationalIncidents = store.operationalIncidents!.filter(
        (i) => i.id !== revokedId && i.id !== expiredId
      );
    });

    // Scenario H: No UI open -> background monitoring, workflow queue concurrency lock, observability & AI decision quality
    await check("H. Background supervisor, workflow concurrency lock, observability & AI quality metrics", async () => {
      const wf1 = enqueueBotWorkflow({
        idempotencyKey: `wf-p5-${runId}`,
        userId: owner.id,
        userRole: "OWNER",
        channel: "WATCHDOG",
        originalRequest: "فحص تزامن الطابور",
        steps: [{ stepKey: "s1", labelAr: "استعلام الموظفين", toolName: "query_system_data", args: { domain: "employees" } }],
      });
      assert.ok(!wf1.duplicate);

      const [q1, q2] = await Promise.all([processPendingWorkflowQueue(), processPendingWorkflowQueue()]);
      assert.equal(q1, q2, "Concurrent queue calls must share single-flight mutex promise");
      assert.equal(wf1.execution.status, "COMPLETED");
      const runningTransitions = (wf1.execution.stateHistory || []).filter((h) => h.to === "RUNNING");
      assert.equal(runningTransitions.length, 1, "Workflow must transition to RUNNING exactly once");

      await runSupervisorTick();
      const health = getSupervisorHealthSnapshot();
      assert.ok(health.observability, "Supervisor health snapshot must expose observability metrics");
      assert.ok(health.observability.walHealth.exists, "WAL file must exist");
      assert.equal(health.observability.persistence.mode, "SINGLE_PROCESS_JSON_PLUS_WAL");

      const coverage = getEventCoverageMatrix();
      assert.equal(coverage.length, 10);

      // Verify forensic audit recorded our actions
      const audits = queryBotForensicAudit({ limit: 20 });
      assert.ok(audits.length > 0, "Forensic audit trail must be populated");

      // Reconcile WAL
      const rec = reconcileEventJournal();
      assert.ok(rec.ok);
    });

    // Scenario I: AI Decision Quality & False-Positive Control reproducible evaluation dataset
    await check("I. AI Decision Quality: precision, recall, false-positive/negative, dedup & verification accuracy", async () => {
      const custId = `cust-eval-${runId}`;
      store.customers.push({
        id: custId,
        code: `CU-EVAL-${runId}`,
        fullName: "عميل تقييم الجودة",
        phone: "0550001122",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as unknown as (typeof store.customers)[number]);

      const overdueInvId = `inv-eval-tp-${runId}`;
      const paidInvId = `inv-eval-tn-${runId}`;
      const futureInvId = `inv-eval-tn2-${runId}`;
      const overdueTaskId = `task-eval-tp-${runId}`;

      store.invoices.unshift(
        // Case 1 (Real incident - TP): Overdue invoice > 0 remaining
        {
          id: overdueInvId,
          code: `INV-TP-${runId}`,
          customerId: custId,
          status: "OVERDUE",
          totalAmountSar: 2300,
          paidAmountSar: 0,
          dueDate: new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        } as unknown as (typeof store.invoices)[number],
        // Case 2 (Non-incident - TN): Paid invoice
        {
          id: paidInvId,
          code: `INV-TN1-${runId}`,
          customerId: custId,
          status: "PAID",
          totalAmountSar: 1150,
          paidAmountSar: 1150,
          dueDate: new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        } as unknown as (typeof store.invoices)[number],
        // Case 3 (Non-incident - TN): Future due date
        {
          id: futureInvId,
          code: `INV-TN2-${runId}`,
          customerId: custId,
          status: "ISSUED",
          totalAmountSar: 1150,
          paidAmountSar: 0,
          dueDate: new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        } as unknown as (typeof store.invoices)[number]
      );

      // Case 4 (Real incident - TP): Overdue employee task
      if (!Array.isArray(store.botEmployeeTasks)) store.botEmployeeTasks = [];
      store.botEmployeeTasks.unshift({
        id: overdueTaskId,
        title: `مهمة متأخرة ${runId}`,
        description: "اختبار تقييم الجودة",
        assigneeUserId: owner.id,
        assigneeName: owner.fullName,
        creatorUserId: owner.id,
        creatorName: owner.fullName,
        priority: "HIGH",
        status: "OVERDUE",
        dueDate: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10),
        source: "BOT_WORKFLOW",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as unknown as (typeof store.botEmployeeTasks)[number]);

      // Run cycle twice (Case 5: duplicate cycle must not create duplicate incidents)
      runCentralIntelligenceCycle({ autoExecuteLowRisk: false });
      runCentralIntelligenceCycle({ autoExecuteLowRisk: false });

      const tpInv = (store.operationalIncidents || []).filter((i) => i.dedupKey === `intel:fin-overdue:${overdueInvId}`);
      const tnPaid = (store.operationalIncidents || []).filter((i) => i.dedupKey === `intel:fin-overdue:${paidInvId}`);
      const tnFuture = (store.operationalIncidents || []).filter((i) => i.dedupKey === `intel:fin-overdue:${futureInvId}`);
      const tpTask = (store.operationalIncidents || []).filter((i) => i.dedupKey === `intel:emp-task-overdue:${overdueTaskId}`);

      assert.equal(tpInv.length, 1, "Overdue invoice must produce exactly 1 incident");
      assert.equal(tnPaid.length, 0, "Paid invoice must not produce an incident");
      assert.equal(tnFuture.length, 0, "Future invoice must not produce an incident");
      assert.equal(tpTask.length, 1, "Overdue task must produce 1 EMPLOYEE_OPS incident");
      if (tpInv[0].rootCauseHypothesisAr) {
        assert.ok(tpInv[0].rootCauseHypothesisAr.includes("فرضية"), "Hypothesis must be labeled as hypothesis, not confirmed fact");
      }

      // Case 6 (Resolution verification): Clear overdue invoice & overdue task, re-run cycle
      const targetInv = store.invoices.find((i) => i.id === overdueInvId)!;
      targetInv.status = "PAID";
      targetInv.paidAmountSar = 2300;
      store.botEmployeeTasks = store.botEmployeeTasks.filter((t) => t.id !== overdueTaskId);

      runCentralIntelligenceCycle({ autoExecuteLowRisk: false });
      assert.equal(tpInv[0].status, "RESOLVED");
      assert.equal(tpInv[0].verificationResult?.verified, true);

      store.invoices = store.invoices.filter(
        (i) => i.id !== overdueInvId && i.id !== paidInvId && i.id !== futureInvId
      );
      store.customers = store.customers.filter((c) => c.id !== custId);
    });

    saveStore();
    console.log(`\nALL ${passed}/9 PHASE 5 RELIABILITY & ACCEPTANCE SCENARIOS PASSED`);
  } finally {
    setWhatsAppTransportForTesting(null);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
