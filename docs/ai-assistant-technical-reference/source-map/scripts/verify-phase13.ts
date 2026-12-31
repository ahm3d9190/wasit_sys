import assert from "node:assert/strict";
import { toLatinDigits } from "../src/shared/latinDigits.ts";
import {
  FOUNDATION_PERMISSIONS,
  OPERATIONAL_PERMISSIONS,
} from "../src/shared/types.ts";
import {
  PERMISSION_META_MAP,
  ROLE_DEFAULT_PERMISSIONS,
} from "../src/shared/permissionCatalog.ts";
import { calculateFinanceTaxSummary } from "../src/shared/taxCalculator.ts";
import { formatExcelCellValue, parseCsvMatrix } from "../src/shared/excelEngine.ts";
import { buildStyledExcelBuffer } from "../server/services/excelService.ts";
import {
  buildSendIdempotencyKey,
  checkDuplicateSend,
  checkWhatsAppRateLimit,
  detectOptOutKeyword,
  isPhoneOptedOut,
  registerSentIdempotency,
  setPhoneOptOut,
} from "../server/whatsapp/whatsappReliability.ts";
import { classifyInboundMessage } from "../server/whatsapp/whatsappIntelligence.ts";
import {
  getBotActionPolicy,
  registerBotUndoSnapshot,
  validateBotUndoEligibility,
} from "../server/services/wasitBotActionRegistry.ts";
import { queryBotForensicAudit, recordBotForensicAudit } from "../server/services/wasitBotAudit.ts";
import {
  computeEmployeeAccountabilityMetrics,
  scanWatchdogFindings,
} from "../server/services/watchdogService.ts";

async function runTests() {
  let passed = 0;
  const test = async (name: string, fn: () => void | Promise<void>) => {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  };

  await test("1. Latin digits enforcement (0-9)", () => {
    assert.equal(toLatinDigits("٠٥٠١٢٣٤٥٦٧"), "0501234567");
    assert.equal(toLatinDigits("١٤,٥٠٠.٢٥"), "14,500.25");
  });

  await test("2. Finance VAT summary (ADD_VAT 15%, grandTotal = net + vat)", () => {
    // calculateFinanceTaxSummary(items, taxMode, customPerItemVat, vatRate)
    const res = calculateFinanceTaxSummary(
      [{ id: "1", amount: 10000, note: "خدمة استقدام" }],
      "ADD_VAT",
      false,
      0.15
    );
    assert.equal(res.vatAmount, 1500);
    assert.equal(res.grandTotal, 11500);
    assert.equal(res.netBeforeVat, 10000);
    assert.equal(res.taxMode, "ADD_VAT");
  });

  await test("3. Excel CSV parser (UTF-8 BOM, quoted multiline Arabic, embedded commas)", () => {
    const csv = '\uFEFF"الاسم","الجوال","ملاحظات"\n"أحمد محمد","٠٥٠١٢٣٤٥٦٧","سطر ١،\nسطر ٢, مع فاصلة"';
    const parsed = parseCsvMatrix(csv);
    assert.equal(parsed.delimiter, ",");
    assert.equal(parsed.matrix.length, 2);
    assert.equal(parsed.matrix[1].length, 3);
    assert.equal(formatExcelCellValue("٠٥٠١٢٣٤٥٦٧"), "0501234567");
  });

  await test("4. Server ExcelJS genuine XLSX buffer generation (PK header)", async () => {
    const buf = await buildStyledExcelBuffer({
      sheetName: "اختبار",
      title: "تقرير اختباري",
      columns: [
        { key: "code", header: "الرمز" },
        { key: "phone", header: "الجوال" },
      ],
      rows: [{ code: "REQ-2026-0001", phone: "0501234567" }],
    });
    assert.ok(buf.length > 500);
    assert.equal(buf[0], 0x50); // 'P'
    assert.equal(buf[1], 0x4b); // 'K'
  });

  await test("5. WhatsApp reliability (idempotency, rate limit, opt-out)", () => {
    const key = buildSendIdempotencyKey({
      accountId: "test-acc",
      target: "966500000001",
      text: "مرحبا",
    });
    assert.equal(checkDuplicateSend(key).duplicate, false);
    registerSentIdempotency(key, "msg-1");
    assert.equal(checkDuplicateSend(key).duplicate, true);

    assert.equal(detectOptOutKeyword("إيقاف"), true);
    setPhoneOptOut("0509998877", true);
    assert.equal(isPhoneOptedOut("966509998877"), true);
    setPhoneOptOut("0509998877", false);
    assert.equal(isPhoneOptedOut("966509998877"), false);

    assert.equal(checkWhatsAppRateLimit("test-rate-acc").allowed, true);
  });

  await test("6. WhatsApp inbound intelligence requires verification for payment claims", () => {
    const sig = classifyInboundMessage({
      text: "تم التحويل البنكي اليوم",
      hasDoc: false,
      hasImg: false,
    });
    assert.equal(sig.category, "PAYMENT_CLAIM_UNVERIFIED");
    assert.equal(sig.requiresVerification, true);
  });

  await test("7. Bot Action Registry risk tiers & financial undo guard", () => {
    assert.equal(getBotActionPolicy("search_customers").riskTier, "TIER_1");
    assert.equal(getBotActionPolicy("update_customer").riskTier, "TIER_2");
    assert.equal(getBotActionPolicy("post_financial_entry").riskTier, "TIER_3");

    const finSnap = registerBotUndoSnapshot({
      toolName: "post_financial_entry",
      entityType: "invoice",
      entityId: "inv-1",
      beforeVersionHash: "h1",
      afterVersionHash: "h2",
      beforeState: { status: "DRAFT" },
      isFinancialRecord: true,
      createdBy: "u1",
    });
    assert.equal(
      validateBotUndoEligibility({ undoId: finSnap.undoId, currentVersionHash: "h2" }).eligible,
      false
    );

    const custSnap = registerBotUndoSnapshot({
      toolName: "update_customer",
      entityType: "client",
      entityId: "c-1",
      beforeVersionHash: "v1",
      afterVersionHash: "v2",
      beforeState: { notes: "old" },
      isFinancialRecord: false,
      createdBy: "u1",
    });
    assert.equal(
      validateBotUndoEligibility({ undoId: custSnap.undoId, currentVersionHash: "v3-changed" }).eligible,
      false
    );
    assert.equal(
      validateBotUndoEligibility({ undoId: custSnap.undoId, currentVersionHash: "v2" }).eligible,
      true
    );
  });

  await test("8. Bot forensic audit redacts secrets", () => {
    const rec = recordBotForensicAudit({
      userId: "test-user",
      userRole: "OWNER",
      technicalIdentity: "test-runner",
      channel: "API",
      toolName: "search_customers",
      riskTier: "TIER_1",
      originalRequest: "اختبار تدقيق",
      proposedActionArgs: { apiKey: "secret-123", query: "آفاق" },
      securityDecision: { allowed: true, reason: "test" },
      observedEffect: { result: "SUCCESS" },
    });
    assert.equal(rec.proposedActionArgs.apiKey, "[REDACTED]");
    assert.ok(queryBotForensicAudit({ userId: "test-user", limit: 5 }).length >= 1);
  });

  await test("9. Watchdog findings & accountability scan safely", () => {
    const findings = scanWatchdogFindings();
    assert.ok(Array.isArray(findings));
    const acc = computeEmployeeAccountabilityMetrics();
    assert.ok(Array.isArray(acc.employees));
  });

  await test("10. RBAC Least-Privilege & Zero Raw Permission Code Catalog", () => {
    const allCodes = [...OPERATIONAL_PERMISSIONS, ...FOUNDATION_PERMISSIONS];
    for (const code of allCodes) {
      const meta = PERMISSION_META_MAP[code];
      assert.ok(meta, `Missing permission catalog entry for ${code}`);
      assert.ok(!meta.labelAr.includes(":"), `Raw colon slug in Arabic label: ${meta.labelAr}`);
      assert.ok(!meta.labelEn.includes(":"), `Raw colon slug in English label: ${meta.labelEn}`);
    }
    const nonManagerRoles = [
      "Operations Manager",
      "Supervisor",
      "Representative",
      "Candidate Officer",
      "Customer Service",
    ] as const;
    for (const role of nonManagerRoles) {
      const perms = ROLE_DEFAULT_PERMISSIONS[role];
      assert.ok(!perms.some((p) => p.startsWith("finance:")), `${role} must not hold finance:*`);
      assert.ok(!perms.includes("office:manage"), `${role} must not hold office:manage`);
      assert.ok(!perms.includes("roles:manage"), `${role} must not hold roles:manage`);
      assert.ok(!perms.includes("users:manage"), `${role} must not hold users:manage`);
    }
    assert.ok(ROLE_DEFAULT_PERMISSIONS["General Manager"].includes("finance:view"));
    assert.ok(!ROLE_DEFAULT_PERMISSIONS["General Manager"].includes("office:manage"));
  });

  console.log(`\nALL ${passed} PHASE 13 VERIFICATION TESTS PASSED.`);
}

runTests().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});

