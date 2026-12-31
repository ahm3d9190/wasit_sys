import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Pre-deployment security regression checks.
 *
 * Covers the hardening introduced by the pre-deployment audit:
 *  - production runtime detection
 *  - high-entropy generated passwords
 *  - production never seeds the demo dataset / known default passwords
 *  - server-side string sanitizer still removes executable markup
 *
 * Run with: npx tsx scripts/verify-pre-deployment-security.ts
 */
async function main(): Promise<void> {
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  };

  const security = await import("../server/security.ts");

  await check("isProductionRuntime respects NODE_ENV", () => {
    const original = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = "production";
      assert.equal(security.isProductionRuntime(), true);
      process.env.NODE_ENV = "development";
      assert.equal(security.isProductionRuntime(), false);
      process.env.NODE_ENV = "test";
      assert.equal(security.isProductionRuntime(), false);
    } finally {
      if (original === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = original;
    }
  });

  await check("generated passwords satisfy the office password policy", () => {
    const passwords = new Set<string>();
    for (let i = 0; i < 25; i += 1) {
      const pwd = security.generateSecureRandomPassword();
      passwords.add(pwd);
      assert.ok(pwd.length >= 12, "generated password is too short");
      assert.ok(/[A-Za-z]/.test(pwd), "generated password must contain a letter");
      assert.ok(/[0-9]/.test(pwd), "generated password must contain a digit");
      assert.ok(/[^A-Za-z0-9]/.test(pwd), "generated password must contain a symbol");
      assert.equal(security.validatePasswordStrength(pwd).isValid, true);
    }
    assert.equal(passwords.size, 25, "generated passwords must be unique");
  });

  await check("server sanitizer strips script and event-handler payloads", async () => {
    const { sanitizeServerString } = await import("../server/core/security/serverHardening.ts");
    const payload = `<script>alert(1)</script><img src=x onerror="alert(2)"> javascript:alert(3)`;
    const sanitized = sanitizeServerString(payload);
    assert.ok(!/<script/i.test(sanitized));
    assert.ok(!/onerror/i.test(sanitized));
    assert.ok(!/javascript:/i.test(sanitized));
  });

  // Isolated production boot: must NOT create demo accounts with a known password.
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wasit-security-"));
  const originalEnv = {
    NODE_ENV: process.env.NODE_ENV,
    STORAGE_DIR: process.env.STORAGE_DIR,
    FRESH_OFFICE_SETUP: process.env.FRESH_OFFICE_SETUP,
    SEED_DEMO_DATA: process.env.SEED_DEMO_DATA,
    DATABASE_URL: process.env.DATABASE_URL,
    SESSION_SECRET: process.env.SESSION_SECRET,
  };
  try {
    process.env.NODE_ENV = "production";
    process.env.STORAGE_DIR = tmpDir;
    process.env.SESSION_SECRET = "test-only-session-secret-with-enough-entropy-1234567890";
    delete process.env.FRESH_OFFICE_SETUP;
    delete process.env.SEED_DEMO_DATA;
    delete process.env.DATABASE_URL;

    const storeModule = await import("../server/store.ts");
    const store = storeModule.getStore();

    await check("production boot does not seed demo users", () => {
      assert.equal(store.users.length, 0, "demo users must not be seeded in production");
      assert.equal(store.office.isInitialized, false, "office must start uninitialized in production");
    });

    await check("production boot does not contain the known demo password hash", () => {
      const knownHash = security.hashPasswordSync("Wasit@2026!");
      const hasKnownHash = store.users.some((u) => u.passwordHash === knownHash);
      assert.equal(hasKnownHash, false);
    });
  } finally {
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key as keyof typeof process.env];
      else process.env[key as keyof typeof process.env] = value;
    }
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // best-effort cleanup
    }
  }

  const runClaimCheck = async (
    nodeEnv: "production" | "test",
    expectedCode: string
  ): Promise<void> => {
    const original = process.env.NODE_ENV;
    const originalToken = process.env.DEV_CLAIM_TOKEN;
    try {
      process.env.NODE_ENV = nodeEnv;
      delete process.env.DEV_CLAIM_TOKEN;
      const express = (await import("express")).default;
      const { createDevConsoleRouter } = await import("../server/devConsole.ts");
      const app = express();
      app.use(express.json());
      app.use("/api/dev", createDevConsoleRouter());
      const server = app.listen(0);
      await new Promise<void>((resolve) => server.once("listening", () => resolve()));
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      try {
        const res = await fetch(`http://127.0.0.1:${port}/api/dev/auth/claim`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: "attacker@example.com", password: "AttackerPass1!" }),
        });
        assert.equal(res.status, 403);
        const body = (await res.json()) as { code?: string };
        assert.equal(body.code, expectedCode);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    } finally {
      if (original === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = original;
      if (originalToken === undefined) delete process.env.DEV_CLAIM_TOKEN;
      else process.env.DEV_CLAIM_TOKEN = originalToken;
    }
  };

  await check("developer claim is blocked on production hosts", async () => {
    await runClaimCheck("production", "DEV_CLAIM_DISABLED_IN_PROD");
  });

  await check("developer claim requires DEV_CLAIM_TOKEN outside local development", async () => {
    await runClaimCheck("test", "DEV_CLAIM_TOKEN_REQUIRED");
  });

  await check("legacy local-key ciphertext is upgraded to the runtime key", async () => {
    const crypto = await import("node:crypto");
    const legacyKey = crypto
      .createHash("sha256")
      .update("esnad2-wasit-local-vault-key-2026")
      .digest();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", legacyKey, iv);
    const encrypted = Buffer.concat([cipher.update("legacy-secret-value", "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    const legacyPayload = `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;

    const holder = { nested: [{ field: legacyPayload }] };
    const { reencryptLegacyEncryptedFields } = await import("../server/store.ts");
    const upgraded = reencryptLegacyEncryptedFields(holder);

    assert.equal(upgraded, 1, "exactly one legacy field must be upgraded");
    assert.notEqual(holder.nested[0].field, legacyPayload, "payload must be re-encrypted");
    assert.equal(security.decryptSensitiveField(holder.nested[0].field), "legacy-secret-value");
    assert.equal(
      security.tryDecryptLegacySensitiveField(holder.nested[0].field),
      null,
      "upgraded payload must no longer authenticate with the legacy key"
    );
  });

  console.log(`\nVERIFIED_PRE_DEPLOYMENT_SECURITY: ${passed}/${passed} checks PASSED`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
