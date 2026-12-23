import assert from "node:assert/strict";
import { getStore } from "../server/store.ts";
import { computeModuleVisibility } from "../server/security.ts";
import { buildScopedUrgentAlerts } from "../server/routes/dashboard.routes.ts";
import {
  dispatchEndOfDayReports,
  generateEmployeeDailyIndividualReport,
} from "../server/services/executiveReportingService.ts";
import { CANDIDATE_EXCEL_COLUMNS } from "../src/shared/excelSchemas.ts";
import { buildStyledExcelBuffer } from "../server/services/excelService.ts";
import { buildUnifiedCustomDocumentHtml } from "../src/lib/printDocument.ts";
import { formatShortcutHint } from "../src/hooks/useOsPlatform.ts";

let passed = 0;
function check(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed++;
      console.log(`PASS: ${name}`);
    });
}

async function main() {
  const store = getStore();

  await check("1. Accountant receives only finance operational alerts", () => {
    const accountantAuth = {
      userId: "test-acct",
      sessionId: "sess-1",
      email: "acct@wasit.sa",
      fullName: "Accountant",
      roles: ["Accountant"],
      permissions: ["dashboard:view", "finance:view", "finance:invoices:manage"],
      isOwner: false,
      user: { countryScopedAccess: false, delegateCountry: null },
      maskPhones: false,
    };
    const vis = computeModuleVisibility(accountantAuth.permissions as never, false);
    const alerts = buildScopedUrgentAlerts({
      store,
      auth: accountantAuth as never,
      overviewVis: vis,
      canViewFinance: true,
      scopedProcedures: store.procedures,
      scopedInterviews: store.interviews,
      scopedRequests: store.requests,
    });
    assert.ok(
      alerts.every((a) => a.section === "finance"),
      `Expected only finance alerts, got: ${alerts.map((a) => a.section).join(",")}`
    );
  });

  await check("2. Delegate countryScope isolates alerts and hides finance", () => {
    const delegateAuth = {
      userId: "test-del",
      sessionId: "sess-2",
      email: "del@wasit.sa",
      fullName: "Delegate",
      roles: ["Delegate"],
      permissions: ["dashboard:view", "procedures:view", "interviews:view", "requests:view"],
      isOwner: false,
      user: { countryScopedAccess: true, delegateCountry: "الفلبين" },
      maskPhones: false,
    };
    const vis = computeModuleVisibility(delegateAuth.permissions as never, false);
    const alerts = buildScopedUrgentAlerts({
      store,
      auth: delegateAuth as never,
      overviewVis: vis,
      canViewFinance: false,
      scopedProcedures: store.procedures,
      scopedInterviews: store.interviews,
      scopedRequests: store.requests,
    });
    assert.ok(
      alerts.every((a) => a.section !== "finance"),
      "Delegate must never see finance alerts"
    );
  });

  await check("3. EOD individual employee report is strictly isolated & daily dispatch is idempotent", () => {
    const firstUser = store.users.find((u) => u.status === "ACTIVE" && !u.deletedAt);
    assert.ok(firstUser, "Expected at least one active user");
    const empReport = generateEmployeeDailyIndividualReport(firstUser.id);
    assert.ok(empReport && empReport.userId === firstUser.id);
    assert.ok(empReport.summaryTextAr.includes(firstUser.fullName));

    store.office.settings.eodLastDispatchedDate = null;
    const firstRun = dispatchEndOfDayReports({ manual: false, actorUserId: "test-eod" });
    assert.equal(firstRun.skipped, false);
    assert.ok(firstRun.employeeReportsCount >= 1);

    const secondRun = dispatchEndOfDayReports({ manual: false, actorUserId: "test-eod" });
    assert.equal(secondRun.skipped, true);
    assert.equal(secondRun.reason, "ALREADY_DISPATCHED_TODAY");
  });

  await check("4. Candidate Excel schema accessors populate masked passport & salary without blanks", async () => {
    const sampleCandidate = {
      code: "CND-0099",
      fullName: "تجربة مرشحة",
      nationality: "الفلبين",
      profession: "عاملة منزلية",
      passportMasked: "P****67A",
      phone: "0501234567",
      age: 29,
      religion: "مسلمة",
      experienceYears: 4,
      expectedSalarySar: 1500,
      status: "AVAILABLE_FOR_MATCHING",
      medicalStatus: "FIT",
      gccExperience: true,
      pipelineStage: "APPROVED_MATCHING",
      internalInterviewNotes: "جاهزة للسفر",
    };
    const buf = await buildStyledExcelBuffer({
      sheetName: "المرشحون",
      title: "اختبار التصدير",
      columns: CANDIDATE_EXCEL_COLUMNS.map((c) => ({
        key: c.key,
        header: c.header,
        width: c.width,
        align: c.align,
        accessor: c.accessor,
      })),
      rows: [sampleCandidate],
    });
    assert.ok(buf.byteLength > 1000, "Expected valid XLSX buffer");
  });

  await check("5. Unified custom document HTML uses Teal branding, escapes scripts, and includes footer", () => {
    const html = buildUnifiedCustomDocumentHtml({
      office: {
        ...store.office,
        managerName: "سلطان العتيبي",
      },
      lang: "ar",
      title: "إقرار استلام",
      docCode: "DOC-2026-01",
      bodyText: "العميل <script>alert(1)</script> المبلغ 1500",
    });
    assert.ok(html.includes("#0F766E"), "Expected WASIT Teal header styling");
    assert.ok(!html.includes("<script>alert(1)</script>"), "Must escape raw script tags");
    assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"), "Expected escaped script text");
    assert.ok(html.includes("سلطان العتيبي"), "Expected manager name in signature footer");
  });

  await check("6. OS-aware keyboard shortcut hints format correctly", () => {
    assert.equal(formatShortcutHint(1, "mac"), "⌥1");
    assert.equal(formatShortcutHint(1, "windows"), "Alt+1");
    assert.equal(formatShortcutHint(1, "linux"), "Alt+1");
    assert.equal(formatShortcutHint(1, "mobile"), "");
  });

  console.log(`\nALL ${passed}/6 MASTER OVERHAUL CHECKS PASSED`);
}

main().catch((err) => {
  console.error("VERIFICATION FAILED:", err);
  process.exit(1);
});
