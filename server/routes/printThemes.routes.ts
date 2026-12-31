import type { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { getClientIp, requireAuth } from "../middleware/auth.ts";
import { AuthorizationError, ValidationError } from "../security.ts";
import { appendAuditLog, getStore, saveStore } from "../store.ts";
import { getPostgresPool, isPostgresConfigured } from "../db/postgresPool.ts";
import {
  PRINT_DOCUMENT_TYPES,
  PRINT_TEMPLATE_CATALOG,
  PRINT_THEME_PRESETS,
  SYSTEM_FALLBACK_PRINT_THEME,
  createDefaultPrintThemeStoreConfig,
  mergePrintTheme,
  sanitizePartialPrintTheme,
  sanitizePrintThemeStoreConfig,
  type PrintDocumentType,
  type PrintTemplateId,
  type PrintThemeStoreConfig,
} from "../../src/shared/printTheme.ts";

let tableEnsured = false;
const memoryFallbackStore = createDefaultPrintThemeStoreConfig();

function readFallbackPrintThemeConfig(): PrintThemeStoreConfig {
  try {
    const store = getStore() as { office?: { settings?: Record<string, unknown> } };
    const saved = store?.office?.settings?.printThemeConfig;
    if (saved && typeof saved === "object") {
      return sanitizePrintThemeStoreConfig(saved);
    }
  } catch {
    // ignore if store not ready
  }
  return sanitizePrintThemeStoreConfig(memoryFallbackStore);
}

function writeFallbackPrintThemeConfig(config: PrintThemeStoreConfig): void {
  const clean = sanitizePrintThemeStoreConfig(config);
  memoryFallbackStore.global = clean.global;
  memoryFallbackStore.docTypes = clean.docTypes;
  memoryFallbackStore.templates = clean.templates;
  memoryFallbackStore.updatedAt = clean.updatedAt;
  memoryFallbackStore.updatedBy = clean.updatedBy;
  try {
    const store = getStore() as { office?: { settings?: Record<string, unknown> } };
    if (store?.office) {
      if (!store.office.settings) store.office.settings = {};
      store.office.settings.printThemeConfig = clean;
      saveStore();
    }
  } catch {
    // keep in memory fallback
  }
}

async function ensurePrintThemeTable(): Promise<void> {
  if (!isPostgresConfigured() || tableEnsured) return;
  const pool = getPostgresPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS print_theme_profiles (
      id TEXT PRIMARY KEY,
      scope TEXT NOT NULL,
      scope_key TEXT NOT NULL,
      data JSONB NOT NULL,
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_print_theme_profiles_scope_key ON print_theme_profiles (scope, scope_key)`
  );
  tableEnsured = true;
}

function canManagePrintThemes(req: Request): boolean {
  const auth = req.auth;
  if (!auth) return false;
  if (auth.isOwner) return true;
  if (auth.roles.includes("General Manager")) return true;
  return auth.permissions.includes("office:manage");
}

const VALID_DOC_TYPES = new Set<string>(PRINT_DOCUMENT_TYPES.map((d) => d.id));
const VALID_TEMPLATE_IDS = new Set<string>(PRINT_TEMPLATE_CATALOG.map((t) => t.id));

export async function loadPrintThemeStoreConfig(): Promise<PrintThemeStoreConfig> {
  if (!isPostgresConfigured()) {
    return readFallbackPrintThemeConfig();
  }
  try {
    await ensurePrintThemeTable();
    const pool = getPostgresPool();
    const res = await pool.query<{
      scope: string;
      scope_key: string;
      data: unknown;
      updated_by: string | null;
      updated_at: Date;
    }>(`SELECT scope, scope_key, data, updated_by, updated_at FROM print_theme_profiles ORDER BY updated_at ASC`);

    const config = createDefaultPrintThemeStoreConfig();
    let latestUpdatedAt: string | null = null;
    let latestUpdatedBy: string | null = null;

    for (const row of res.rows) {
      const clean = sanitizePartialPrintTheme(row.data);
      const iso = row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at || "");
      if (iso && (!latestUpdatedAt || iso > latestUpdatedAt)) {
        latestUpdatedAt = iso;
        latestUpdatedBy = row.updated_by || null;
      }

      if (row.scope === "global" && row.scope_key === "default") {
        config.global = mergePrintTheme(SYSTEM_FALLBACK_PRINT_THEME, clean);
      } else if (row.scope === "docType" && VALID_DOC_TYPES.has(row.scope_key)) {
        if (Object.keys(clean).length > 0) {
          config.docTypes[row.scope_key as PrintDocumentType] = clean;
        }
      } else if (row.scope === "template" && VALID_TEMPLATE_IDS.has(row.scope_key)) {
        if (Object.keys(clean).length > 0) {
          config.templates[row.scope_key as PrintTemplateId] = clean;
        }
      }
    }

    config.updatedAt = latestUpdatedAt;
    config.updatedBy = latestUpdatedBy;
    return config;
  } catch (err) {
    console.warn("[printThemes] Falling back to default config:", err instanceof Error ? err.message : String(err));
    return readFallbackPrintThemeConfig();
  }
}

async function upsertProfileRow(
  scope: "global" | "docType" | "template",
  scopeKey: string,
  data: Record<string, unknown>,
  updatedBy: string
): Promise<void> {
  if (!isPostgresConfigured()) {
    const config = readFallbackPrintThemeConfig();
    const clean = sanitizePartialPrintTheme(data);
    if (scope === "global") {
      config.global = mergePrintTheme(SYSTEM_FALLBACK_PRINT_THEME, clean);
    } else if (scope === "docType" && VALID_DOC_TYPES.has(scopeKey)) {
      config.docTypes[scopeKey as PrintDocumentType] = clean;
    } else if (scope === "template" && VALID_TEMPLATE_IDS.has(scopeKey)) {
      config.templates[scopeKey as PrintTemplateId] = clean;
    }
    config.updatedAt = new Date().toISOString();
    config.updatedBy = updatedBy;
    writeFallbackPrintThemeConfig(config);
    return;
  }
  await ensurePrintThemeTable();
  const pool = getPostgresPool();
  const id = `${scope}:${scopeKey}`;
  await pool.query(
    `INSERT INTO print_theme_profiles (id, scope, scope_key, data, updated_by, updated_at)
     VALUES ($1, $2, $3, $4::jsonb, $5, NOW())
     ON CONFLICT (scope, scope_key)
     DO UPDATE SET data = EXCLUDED.data, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [id, scope, scopeKey, JSON.stringify(data), updatedBy]
  );
}

async function deleteProfileRow(scope: "global" | "docType" | "template", scopeKey: string): Promise<void> {
  if (!isPostgresConfigured()) {
    const config = readFallbackPrintThemeConfig();
    if (scope === "global") {
      config.global = mergePrintTheme(SYSTEM_FALLBACK_PRINT_THEME, {});
    } else if (scope === "docType") {
      delete config.docTypes[scopeKey as PrintDocumentType];
    } else if (scope === "template") {
      delete config.templates[scopeKey as PrintTemplateId];
    }
    config.updatedAt = new Date().toISOString();
    writeFallbackPrintThemeConfig(config);
    return;
  }
  await ensurePrintThemeTable();
  const pool = getPostgresPool();
  await pool.query(`DELETE FROM print_theme_profiles WHERE scope = $1 AND scope_key = $2`, [
    scope,
    scopeKey,
  ]);
}

const bulkApplySchema = z.object({
  theme: z.record(z.string(), z.unknown()),
  targetMode: z.enum(["all", "docTypes", "templates"]),
  docTypeKeys: z.array(z.string()).optional(),
  templateKeys: z.array(z.string()).optional(),
  clearLowerOverrides: z.boolean().optional(),
});

export function registerPrintThemeRoutes(router: Router): void {
  // Read print theme configuration (all authenticated staff may read for previews & per-print overrides)
  router.get("/settings/print-themes", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const config = await loadPrintThemeStoreConfig();
      res.json({
        config,
        docTypes: PRINT_DOCUMENT_TYPES,
        templates: PRINT_TEMPLATE_CATALOG,
        presets: PRINT_THEME_PRESETS,
        canManageGlobal: canManagePrintThemes(req),
      });
    } catch (err) {
      next(err);
    }
  });

  // Update global default print theme (Admin-only)
  router.put("/settings/print-themes/global", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!canManagePrintThemes(req)) {
        throw new AuthorizationError("حفظ تنسيق الطباعة العام متاح لمالك المكتب أو المدير العام فقط.");
      }
      const patch = sanitizePartialPrintTheme(req.body?.theme ?? req.body);
      const nextGlobal = mergePrintTheme(SYSTEM_FALLBACK_PRINT_THEME, patch);
      const actorName = req.auth!.user.fullName || req.auth!.user.email || req.auth!.user.id;
      await upsertProfileRow("global", "default", nextGlobal as unknown as Record<string, unknown>, actorName);

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "PRINT_THEME_GLOBAL_UPDATED",
        entityName: "PrintThemeProfile",
        entityId: "print-theme:global",
        ipAddress: getClientIp(req),
        newValues: { layoutMode: nextGlobal.layoutMode, presetId: nextGlobal.presetId, sideHeaderEnabled: nextGlobal.sideHeader.enabled },
      });
      saveStore();

      const config = await loadPrintThemeStoreConfig();
      res.json({ config, ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Update document-type default override (Admin-only)
  router.put("/settings/print-themes/doc-type/:docType", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!canManagePrintThemes(req)) {
        throw new AuthorizationError("تعديل تنسيق نوع المستند متاح للمشرفين والمدير العام فقط.");
      }
      const docType = String(req.params.docType || "");
      if (!VALID_DOC_TYPES.has(docType)) {
        throw new ValidationError("نوع المستند غير معروف.");
      }
      const patch = sanitizePartialPrintTheme(req.body?.theme ?? req.body);
      const actorName = req.auth!.user.fullName || req.auth!.user.email || req.auth!.user.id;
      if (Object.keys(patch).length === 0) {
        await deleteProfileRow("docType", docType);
      } else {
        await upsertProfileRow("docType", docType, patch as unknown as Record<string, unknown>, actorName);
      }

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "PRINT_THEME_DOCTYPE_UPDATED",
        entityName: "PrintThemeProfile",
        entityId: `print-theme:docType:${docType}`,
        ipAddress: getClientIp(req),
        newValues: { docType, layoutMode: patch.layoutMode, presetId: patch.presetId, sideHeaderEnabled: patch.sideHeader?.enabled },
      });
      saveStore();

      const config = await loadPrintThemeStoreConfig();
      res.json({ config, ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Update specific template override (Admin-only)
  router.put("/settings/print-themes/template/:templateId", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!canManagePrintThemes(req)) {
        throw new AuthorizationError("تعديل تنسيق القالب متاح للمشرفين والمدير العام فقط.");
      }
      const templateId = String(req.params.templateId || "");
      if (!VALID_TEMPLATE_IDS.has(templateId)) {
        throw new ValidationError("معرّف قالب الطباعة غير معروف.");
      }
      const patch = sanitizePartialPrintTheme(req.body?.theme ?? req.body);
      const actorName = req.auth!.user.fullName || req.auth!.user.email || req.auth!.user.id;
      if (Object.keys(patch).length === 0) {
        await deleteProfileRow("template", templateId);
      } else {
        await upsertProfileRow("template", templateId, patch as unknown as Record<string, unknown>, actorName);
      }

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "PRINT_THEME_TEMPLATE_UPDATED",
        entityName: "PrintThemeProfile",
        entityId: `print-theme:template:${templateId}`,
        ipAddress: getClientIp(req),
        newValues: { templateId, layoutMode: patch.layoutMode, presetId: patch.presetId, sideHeaderEnabled: patch.sideHeader?.enabled },
      });
      saveStore();

      const config = await loadPrintThemeStoreConfig();
      res.json({ config, ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Bulk apply ("تعميم على الكل") with explicit scope selection (Admin-only)
  router.post("/settings/print-themes/bulk-apply", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!canManagePrintThemes(req)) {
        throw new AuthorizationError("تعميم تنسيق الطباعة متاح لمالك المكتب أو المدير العام فقط.");
      }
      const parsed = bulkApplySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("بيانات التعميم غير صالحة.");
      }

      const { theme, targetMode, docTypeKeys = [], templateKeys = [], clearLowerOverrides = false } = parsed.data;
      const patch = sanitizePartialPrintTheme(theme);
      const actorName = req.auth!.user.fullName || req.auth!.user.email || req.auth!.user.id;
      let affectedCount = 0;

      if (targetMode === "all") {
        const nextGlobal = mergePrintTheme(SYSTEM_FALLBACK_PRINT_THEME, patch);
        await upsertProfileRow("global", "default", nextGlobal as unknown as Record<string, unknown>, actorName);
        affectedCount = 1;
        if (clearLowerOverrides) {
          if (!isPostgresConfigured()) {
            const config = readFallbackPrintThemeConfig();
            affectedCount +=
              Object.keys(config.docTypes).length + Object.keys(config.templates).length;
            config.docTypes = {};
            config.templates = {};
            config.updatedAt = new Date().toISOString();
            config.updatedBy = actorName;
            writeFallbackPrintThemeConfig(config);
          } else {
            await ensurePrintThemeTable();
            const pool = getPostgresPool();
            const delRes = await pool.query(
              `DELETE FROM print_theme_profiles WHERE scope IN ('docType', 'template')`
            );
            affectedCount += delRes.rowCount || 0;
          }
        }
      } else if (targetMode === "docTypes") {
        const keys = docTypeKeys.filter((k) => VALID_DOC_TYPES.has(k));
        if (keys.length === 0) {
          throw new ValidationError("يرجى اختيار نوع مستند واحد على الأقل للتعميم.");
        }
        for (const k of keys) {
          await upsertProfileRow("docType", k, patch as unknown as Record<string, unknown>, actorName);
          affectedCount += 1;
        }
      } else if (targetMode === "templates") {
        const keys = templateKeys.filter((k) => VALID_TEMPLATE_IDS.has(k));
        if (keys.length === 0) {
          throw new ValidationError("يرجى اختيار قالب واحد على الأقل للتعميم.");
        }
        for (const k of keys) {
          await upsertProfileRow("template", k, patch as unknown as Record<string, unknown>, actorName);
          affectedCount += 1;
        }
      }

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "PRINT_THEME_BULK_APPLIED",
        entityName: "PrintThemeProfile",
        entityId: "print-theme:bulk",
        ipAddress: getClientIp(req),
        newValues: { targetMode, affectedCount, clearLowerOverrides, presetId: patch.presetId, layoutMode: patch.layoutMode },
      });
      saveStore();

      const config = await loadPrintThemeStoreConfig();
      res.json({ config, affectedCount, ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Delete an override so it falls back to its parent scope (Admin-only)
  router.delete("/settings/print-themes/:scope/:scopeKey", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!canManagePrintThemes(req)) {
        throw new AuthorizationError("إعادة ضبط تنسيق القالب متاحة للمشرفين والمدير العام فقط.");
      }
      const scope = String(req.params.scope || "");
      const scopeKey = String(req.params.scopeKey || "");
      if (scope !== "docType" && scope !== "template" && scope !== "global") {
        throw new ValidationError("نطاق التنسيق غير صالح.");
      }
      if (scope === "docType" && !VALID_DOC_TYPES.has(scopeKey)) {
        throw new ValidationError("نوع المستند غير معروف.");
      }
      if (scope === "template" && !VALID_TEMPLATE_IDS.has(scopeKey)) {
        throw new ValidationError("معرّف القالب غير معروف.");
      }
      await deleteProfileRow(scope, scope === "global" ? "default" : scopeKey);

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "PRINT_THEME_OVERRIDE_RESET",
        entityName: "PrintThemeProfile",
        entityId: `print-theme:${scope}:${scopeKey}`,
        ipAddress: getClientIp(req),
        newValues: { scope, scopeKey, resetToParent: true },
      });
      saveStore();

      const config = sanitizePrintThemeStoreConfig(await loadPrintThemeStoreConfig());
      res.json({ config, ok: true });
    } catch (err) {
      next(err);
    }
  });
}
