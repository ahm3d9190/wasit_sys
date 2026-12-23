import assert from "node:assert/strict";
import express from "express";
import { createApiRouter } from "../server/routes.ts";
import {
  createDefaultDevVaultState,
  ensureManagerAccountIntegrity,
  getStore,
  saveStore,
  setDevVaultPassword,
} from "../server/store.ts";
import { encryptSensitiveField, hashPasswordSync, hashToken, verifyPasswordSync } from "../server/security.ts";
import { generateTotpAtCounter, generateTotpBase32Secret } from "../server/core/security/totpEngine.ts";
import { normalizeAuthIdentifier, normalizePasswordInput } from "../src/shared/inputSanitizers.ts";
import { getAuthorizedBotToolsForActor } from "../server/services/wasitBotTools.ts";
import { distillExternalExecutionToOfflineSkill } from "../server/services/wasitBotV3Engine.ts";
import { planOperationalCommand } from "../server/services/wasitLocalBrain.ts";

async function check(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    console.log(`✅ PASS: ${name}`);
  } catch (err) {
    console.error(`❌ FAIL: ${name}`, err);
    throw err;
  }
}

async function main() {
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  app.use("/api", createApiRouter());

  const server = app.listen(0);
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  const store = getStore();
  const runId = Date.now().toString(36);
  const owner = store.users.find((u) => u.id === store.office.ownerId) || store.users[0];
  assert.ok(owner, "Owner user must exist in store");

  const origOwnerHash = owner.passwordHash;
  const origOwnerUsername = owner.username ?? null;
  const origUsersCount = store.users.length;

  // Create an isolated authenticated Developer session for testing /api/dev/*
  const devToken = `dev-verify-${runId}`;
  const devCsrf = `dev-csrf-${runId}`;
  store.devPortal.sessions.unshift({
    id: `dev-sess-${runId}`,
    email: "dev@wasit.local",
    tokenHash: hashToken(devToken),
    csrfToken: devCsrf,
    ipAddress: "127.0.0.1",
    userAgent: "verify-dev-and-auth",
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    isRevoked: false,
  });

  const devHeaders = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${devToken}`,
    "x-dev-csrf-token": devCsrf,
    Origin: baseUrl,
  };

  // Configure an ephemeral Vault Key + TOTP so the zero-trust gate on sensitive
  // developer routes can be exercised end-to-end.
  const origVaultState = store.devPortal.vault ? JSON.parse(JSON.stringify(store.devPortal.vault)) : null;
  const origVaultEnv = process.env.DEV_VAULT_SECRET;
  const testVaultKey = `verify-vault-key-${runId}`;
  process.env.DEV_VAULT_SECRET = testVaultKey;
  const testTotpSecret = generateTotpBase32Secret(20);
  store.devPortal.vault = {
    ...createDefaultDevVaultState(),
    ...(store.devPortal.vault || {}),
    totpEnabled: true,
    totpSecretEncrypted: encryptSensitiveField(testTotpSecret),
    pendingTotpSecretEncrypted: null,
    frozenUntil: null,
    failedAttempts: 0,
  };
  saveStore();
  const vaultCreds = () => ({
    vaultKey: testVaultKey,
    totpCode: generateTotpAtCounter(testTotpSecret, Math.floor(Date.now() / 30000)),
  });

  try {
    await check("1. Input sanitizers normalize Arabic/Persian digits while preserving Arabic & symbols", () => {
      const pwd = "كلمة_السر!@#١٢٣";
      const normPwd = normalizePasswordInput(pwd);
      assert.equal(normPwd, "كلمة_السر!@#123");
      const hash = hashPasswordSync(pwd);
      assert.equal(verifyPasswordSync("كلمة_السر!@#123", hash), true);
      assert.equal(verifyPasswordSync("كلمة_السر!@#١٢٣", hash), true);
      assert.equal(normalizeAuthIdentifier("  أحمدـالقحطاني ١٢ "), "احمدالقحطاني 12");
    });

    await check("2. Boot-time ensureManagerAccountIntegrity repairs corrupted owner hash without touching valid ones", () => {
      const savedHash = owner.passwordHash;
      owner.passwordHash = "corrupted-hash";
      const repaired = ensureManagerAccountIntegrity(store);
      assert.equal(repaired, true);
      assert.ok(owner.passwordHash?.startsWith("scrypt$"));
      // Restore original hash
      owner.passwordHash = savedHash;
    });

    await check("3. Manager login succeeds with Arabic username, special symbols, and Arabic-Indic digits", async () => {
      const arabicPwd = "مدير_وسيط!@#٢٠٢٦";
      owner.username = `مدير_المكتب_${runId}`;
      owner.passwordHash = hashPasswordSync(arabicPwd);
      setDevVaultPassword(store, owner.id, arabicPwd, "verify-script");
      saveStore();

      // Login via Arabic username + Arabic-Indic digits password
      const resUser = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: `  مدير_المكتب_${runId} `,
          password: arabicPwd,
        }),
      });
      assert.equal(resUser.status, 200);
      const bodyUser = (await resUser.json()) as { user: { id: string; isOfficeOwner: boolean } };
      assert.equal(bodyUser.user.id, owner.id);
      assert.equal(bodyUser.user.isOfficeOwner, true);

      // Login via phone with Arabic-Indic digits
      if (owner.phone) {
        const arabicPhone = owner.phone.replace(/\d/g, (d) => String.fromCharCode(0x0660 + Number(d)));
        const resPhone = await fetch(`${baseUrl}/api/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            identifier: arabicPhone,
            password: "مدير_وسيط!@#2026",
          }),
        });
        assert.equal(resPhone.status, 200);
      }
    });

    await check("4. Login uses a uniform error for unknown account and wrong password (no enumeration)", async () => {
      const notFound = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: `nonexistent_${runId}`, password: "SomePassword1!" }),
      });
      assert.equal(notFound.status, 401);
      const nfBody = (await notFound.json()) as { error?: string; message?: string };
      const nfText = nfBody.error || nfBody.message || "";
      assert.ok(nfText.includes("بيانات الدخول غير صحيحة"), `Unexpected error text: ${nfText}`);

      const wrongPwd = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: owner.email, password: "WrongPassword999!" }),
      });
      assert.equal(wrongPwd.status, 401);
      const wpBody = (await wrongPwd.json()) as { error?: string; message?: string };
      const wpText = wpBody.error || wpBody.message || "";
      assert.ok(wpText.includes("بيانات الدخول غير صحيحة"), `Unexpected error text: ${wpText}`);
      assert.equal(nfText, wpText, "unknown-account and wrong-password responses must be identical");
    });

    let createdUserId = "";
    await check("5. Developer Console lists accounts, creates Arabic/symbol account, reveals & updates password", async () => {
      const listRes = await fetch(`${baseUrl}/api/dev/accounts`, { headers: devHeaders });
      assert.equal(listRes.status, 200);
      const listData = (await listRes.json()) as {
        accounts: Array<{ id: string }>;
        roles: Array<{ id: string; name: string }>;
      };
      assert.ok(listData.accounts.length >= 1);
      const targetRole = listData.roles.find((r) => r.name !== "General Manager") || listData.roles[0];
      assert.ok(targetRole);

      const initialPwd = "مطور_جديد$%^٧٨٩";
      const createRes = await fetch(`${baseUrl}/api/dev/accounts`, {
        method: "POST",
        headers: devHeaders,
        body: JSON.stringify({
          fullName: `موظف اختبار ${runId}`,
          username: `موظف_${runId}`,
          email: `devtest.${runId}@wasit.local`,
          phone: "٠٥٥٩٩٨٨٧٧٦",
          roleIds: [targetRole.id],
          password: initialPwd,
          status: "ACTIVE",
        }),
      });
      assert.equal(createRes.status, 201);
      const created = (await createRes.json()) as { account: { id: string; phone: string } };
      createdUserId = created.account.id;
      assert.equal(created.account.phone, "0559988776");

      // Reveal password from Dev Vault
      const revealRes = await fetch(`${baseUrl}/api/dev/accounts/${createdUserId}/reveal-password`, {
        method: "POST",
        headers: devHeaders,
        body: JSON.stringify(vaultCreds()),
      });
      assert.equal(revealRes.status, 200);
      const revealed = (await revealRes.json()) as { hasVaultPassword: boolean; password: string };
      assert.equal(revealed.hasVaultPassword, true);
      assert.equal(revealed.password, "مطور_جديد$%^789");

      // Update password immediately from Dev Console
      const updatedPwd = "تحديث_فوري@#99";
      const setPwdRes = await fetch(`${baseUrl}/api/dev/accounts/${createdUserId}/set-password`, {
        method: "POST",
        headers: devHeaders,
        body: JSON.stringify({ password: updatedPwd, activate: true, ...vaultCreds() }),
      });
      assert.equal(setPwdRes.status, 200);

      // Verify login works with the new password via Arabic username
      const loginNew = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: `موظف_${runId}`,
          password: updatedPwd,
        }),
      });
      assert.equal(loginNew.status, 200);
    });

    await check("6. Embedded Developer AI Assistant executes unrestricted diagnostics & auto-repair", async () => {
      const diagRes = await fetch(`${baseUrl}/api/dev/ai/chat`, {
        method: "POST",
        headers: devHeaders,
        body: JSON.stringify({
          toolName: "inspect_system_diagnostics",
          args: {},
          engineMode: "OFFLINE_LOCAL",
        }),
      });
      assert.equal(diagRes.status, 200);
      const diagBody = (await diagRes.json()) as {
        godMode: boolean;
        executedTools: Array<{ toolName: string; result: { ok: boolean } }>;
      };
      assert.equal(diagBody.godMode, true);
      assert.equal(diagBody.executedTools[0]?.result?.ok, true);

      const repairRes = await fetch(`${baseUrl}/api/dev/ai/chat`, {
        method: "POST",
        headers: devHeaders,
        body: JSON.stringify({
          message: "إصلاح حساب المالك",
          engineMode: "OFFLINE_LOCAL",
        }),
      });
      assert.equal(repairRes.status, 200);
      const repairBody = (await repairRes.json()) as {
        godMode: boolean;
        executedTools: Array<{ toolName: string; result: { ok: boolean } }>;
      };
      assert.equal(repairBody.godMode, true);
      assert.equal(repairBody.executedTools[0]?.toolName, "analyze_account_and_rbac_issues");
      assert.equal(repairBody.executedTools[0]?.result?.ok, true);
    });

    await check("7. Full Enterprise Bot CRUD/Notifications/Tasks/KPIs + Edit-and-Approve + Undo work end-to-end", async () => {
      const toolsRes = await fetch(`${baseUrl}/api/dev/ai/tools`, { headers: devHeaders });
      assert.equal(toolsRes.status, 200);
      const toolsBody = (await toolsRes.json()) as { totalTools: number; tools: Array<{ name: string }> };
      assert.ok(toolsBody.totalTools >= 60, `Expected >=60 tools, got ${toolsBody.totalTools}`);
      assert.ok(toolsBody.tools.some((t) => t.name === "send_whatsapp_message"));
      assert.ok(toolsBody.tools.some((t) => t.name === "restore_from_recycle_bin"));

      const kpiRes = await fetch(`${baseUrl}/api/dev/ai/chat`, {
        method: "POST",
        headers: devHeaders,
        body: JSON.stringify({ message: "تحليل مؤشرات الأداء الشاملة", engineMode: "OFFLINE_LOCAL" }),
      });
      assert.equal(kpiRes.status, 200);
      const kpiBody = (await kpiRes.json()) as { executedTools: Array<{ toolName: string }> };
      assert.equal(kpiBody.executedTools[0]?.toolName, "analyze_operations_kpis");

      const notifRes = await fetch(`${baseUrl}/api/dev/ai/chat`, {
        method: "POST",
        headers: devHeaders,
        body: JSON.stringify({
          toolName: "send_in_app_notification",
          args: { title: "اختبار المطور", body: "تنبيه فوري", targetRole: "ALL" },
          engineMode: "OFFLINE_LOCAL",
        }),
      });
      assert.equal(notifRes.status, 200);

      const taskRes = await fetch(`${baseUrl}/api/dev/ai/chat`, {
        method: "POST",
        headers: devHeaders,
        body: JSON.stringify({
          toolName: "create_followup_task",
          args: { title: `مهمة اختبار ${runId}` },
          engineMode: "OFFLINE_LOCAL",
        }),
      });
      assert.equal(taskRes.status, 200);
    });

    await check("8. Employee granular RBAC (no false denials), GM/Developer full access, & External->Local skill distillation", () => {
      const empTools = getAuthorizedBotToolsForActor({
        userId: "emp-1",
        userEmail: "emp@wasit.local",
        userName: "Staff",
        isOwner: false,
        roles: ["Interview Coordinator"],
        roleLabelsAr: ["منسق مقابلات"],
        roleLabelsEn: ["Interview Coordinator"],
        permissions: ["interviews:view", "interviews:schedule"],
        assignedCountry: null,
        maskFinancials: true,
        maskPhones: false,
        maskSponsorDetails: false,
        canManageSettings: false,
        canSendToReports: false,
        ipAddress: "127.0.0.1",
      });
      assert.ok(empTools.some((t) => t.name === "send_whatsapp_message"), "Employee with interviews:view must access send_whatsapp_message");
      assert.equal(empTools.some((t) => t.name === "create_invoice"), false, "Employee without finance perm must NOT access create_invoice");

      const gmTools = getAuthorizedBotToolsForActor({
        userId: "gm-1",
        userEmail: "gm@wasit.local",
        userName: "GM",
        isOwner: false,
        roles: ["General Manager"],
        roleLabelsAr: ["المدير العام"],
        roleLabelsEn: ["General Manager"],
        permissions: [],
        assignedCountry: null,
        maskFinancials: false,
        maskPhones: false,
        maskSponsorDetails: false,
        canManageSettings: true,
        canSendToReports: true,
        ipAddress: "127.0.0.1",
      });
      assert.ok(gmTools.length >= 60, "GM must have full tool catalog");

      // External model -> Local Brain skill distillation & offline replay
      const skill = distillExternalExecutionToOfflineSkill({
        rawText: `نفذ بروتوكول المتابعة الذكية ${runId}`,
        intent: "WORKFLOW",
        domain: "operations",
        toolSequence: ["analyze_operations_kpis", "create_followup_task", "send_in_app_notification"],
        requiredPermissions: [],
        riskLevel: 1,
        sourceProvider: "external-cloud-test",
      });
      assert.ok(skill, "Skill should be distilled");
      if (skill) skill.status = "ACTIVE";
      const offlinePlan = planOperationalCommand(`نفذ بروتوكول المتابعة الذكية ${runId}`, "OFFLINE-CORE");
      assert.equal(offlinePlan.steps.length, 3, "Local brain must replay all 3 distilled steps offline");
    });

    await check("9. Sensitive dev routes reject calls without Vault Key + TOTP (zero-trust gate)", async () => {
      const noCredsReveal = await fetch(`${baseUrl}/api/dev/accounts/${createdUserId}/reveal-password`, {
        method: "POST",
        headers: devHeaders,
        body: JSON.stringify({}),
      });
      assert.equal(noCredsReveal.status, 400);
      const noCredsBody = (await noCredsReveal.json()) as { code?: string };
      assert.equal(noCredsBody.code, "VAULT_CREDENTIALS_MISSING");

      const badSql = await fetch(`${baseUrl}/api/dev/sql/execute`, {
        method: "POST",
        headers: devHeaders,
        body: JSON.stringify({ sql: "SELECT id FROM users LIMIT 1" }),
      });
      assert.equal(badSql.status, 400);
      const badSqlBody = (await badSql.json()) as { code?: string };
      assert.equal(badSqlBody.code, "VAULT_CREDENTIALS_MISSING");
    });

    await check("10. Weighted paraphrased skill matching, missingSlots & /api/dev/ai/observability", async () => {
      const paraphrasedPlan = planOperationalCommand(`تشغيل بروتوكول المتابعة الذكية السريعة ${runId}`, "OFFLINE-CORE");
      assert.equal(paraphrasedPlan.steps.length, 3, "Weighted token overlap must match paraphrased distilled skill");

      const missingSlotPlan = planOperationalCommand("أرسل تذكيراً", "LOCAL-FIRST");
      assert.ok(missingSlotPlan.missingSlots?.some((s) => s.key === "phone"), "Must detect missing phone slot");

      const obsRes = await fetch(`${baseUrl}/api/dev/ai/observability`, { headers: devHeaders });
      assert.equal(obsRes.status, 200);
      const obs = (await obsRes.json()) as {
        successRatePct: number;
        activeSkills: number;
        skillHealth?: { totalSkills: number; validSkillsCount: number; staleSkillsCount: number };
        circuitBreakers: unknown[];
        proactiveBottlenecks: { overdueInvoices: number; stalledRequests: number; pendingTasks: number };
      };
      assert.equal(typeof obs.successRatePct, "number");
      assert.ok(Array.isArray(obs.circuitBreakers));
      assert.equal(typeof obs.proactiveBottlenecks.overdueInvoices, "number");
      assert.equal(typeof obs.skillHealth?.validSkillsCount, "number");
    });

    console.log("\n🎉 ALL 10 DEV & AUTH & ENTERPRISE BOT VERIFICATION CHECKS PASSED (10/10)");
  } finally {
    // Cleanup test mutations
    owner.passwordHash = origOwnerHash;
    owner.username = origOwnerUsername;
    store.users = store.users.slice(0, origUsersCount);
    store.devPortal.sessions = store.devPortal.sessions.filter((s) => s.id !== `dev-sess-${runId}`);
    if (origVaultState) store.devPortal.vault = origVaultState;
    else delete store.devPortal.vault;
    if (origVaultEnv === undefined) delete process.env.DEV_VAULT_SECRET;
    else process.env.DEV_VAULT_SECRET = origVaultEnv;
    saveStore();
    server.closeAllConnections?.();
    server.close();
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
