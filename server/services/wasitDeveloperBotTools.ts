import crypto from "crypto";
import type { AiAuthActor } from "../ai/rbacPolicy.ts";
import { getStorageHealthReport } from "../db/storageHealth.ts";
import {
  createTableSnapshot,
  getTableRowsRef,
  resolveTableDescriptor,
} from "../repositories/storeRepository.ts";
import { generateSecureRandomPassword, hashPasswordSync } from "../security.ts";
import { getSseClientCount, broadcastDataChange } from "../sse.ts";
import {
  appendAuditLog,
  ensureManagerAccountIntegrity,
  getDevVaultPassword,
  getStore,
  isGeneralManagerUser,
  saveStore,
  setDevVaultPassword,
  toPublicUser,
} from "../store.ts";
import { queryBotForensicAudit } from "./wasitBotAudit.ts";
import { normalizeAuthIdentifier, normalizePasswordInput } from "../../src/shared/inputSanitizers.ts";
import { assertBulkDeleteSafety, assertNotProtectedRecord } from "../core/security/protectedRecords.ts";

export interface DeveloperToolResult {
  [key: string]: unknown;
  ok: boolean;
  toolName: string;
  summaryAr: string;
  summaryEn: string;
  data?: Record<string, unknown>;
  errorAr?: string;
}

function assertDeveloperAuthority(actor: AiAuthActor): void {
  if (!actor.isDeveloperGodMode) {
    throw new Error("DEVELOPER_GOD_MODE_REQUIRED: هذه الأداة محصورة لجلسات المطور الموثقة فقط.");
  }
}

export async function runDeveloperBotTool(
  toolName: string,
  args: Record<string, unknown>,
  actor: AiAuthActor
): Promise<DeveloperToolResult> {
  assertDeveloperAuthority(actor);
  const store = getStore();

  switch (toolName) {
    case "inspect_system_diagnostics": {
      const storageHealth = await getStorageHealthReport();
      const sseClients = getSseClientCount();
      const unresolvedErrors = (store.devPortal?.errorLogs || []).filter((e) => !e.resolvedAt);
      const activeWorkers = (store.botWorkerHealth || []).map((w) => ({
        workerId: w.workerId,
        nameAr: w.nameAr,
        status: w.status,
        lastHeartbeatAt: w.lastHeartbeatAt,
        consecutiveFailures: w.consecutiveFailures,
      }));
      const activeUsers = store.users.filter((u) => !u.deletedAt && u.status === "ACTIVE").length;
      const totalUsers = store.users.filter((u) => !u.deletedAt).length;

      return {
        ok: true,
        toolName,
        summaryAr: `فحص النظام: التخزين (${storageHealth.activeBackend}) بحالة (${storageHealth.connectionStatus})، جلسات SSE النشطة (${sseClients})، الأخطاء غير المحلولة (${unresolvedErrors.length})، المستخدمون النشطون (${activeUsers}/${totalUsers}).`,
        summaryEn: `Diagnostics: storage (${storageHealth.activeBackend}) is ${storageHealth.connectionStatus}, SSE clients=${sseClients}, unresolved errors=${unresolvedErrors.length}, active users=${activeUsers}/${totalUsers}.`,
        data: {
          storageHealth,
          sseClients,
          systemFrozen: Boolean(store.office?.settings?.systemFrozen),
          unresolvedErrorsCount: unresolvedErrors.length,
          recentErrors: unresolvedErrors.slice(0, 5),
          workerHeartbeats: activeWorkers,
          collections: {
            users: totalUsers,
            customers: store.customers.length,
            candidates: store.candidates.length,
            requests: store.requests.length,
            invoices: store.invoices.length,
            procedures: store.procedures.length,
            whatsappChats: (store.whatsappChats || []).length,
          },
        },
      };
    }

    case "analyze_account_and_rbac_issues": {
      const query = String(args.identifier || args.email || args.userId || "").trim();
      const autoRepair = Boolean(args.autoRepair);
      const resetPassword = typeof args.newPassword === "string" && args.newPassword.length >= 8
        ? normalizePasswordInput(args.newPassword)
        : null;

      let target = store.users.find((u) => {
        if (query === "owner" || query === "OWNER") return u.id === store.office?.ownerId;
        if (query === "gm" || query === "GENERAL_MANAGER") return isGeneralManagerUser(u, store);
        if (!query) return u.id === store.office?.ownerId;
        const norm = normalizeAuthIdentifier(query);
        return (
          u.id === query ||
          normalizeAuthIdentifier(u.email) === norm ||
          (u.username ? normalizeAuthIdentifier(u.username) === norm : false) ||
          normalizeAuthIdentifier(u.fullName) === norm
        );
      });

      if (!target && autoRepair) {
        ensureManagerAccountIntegrity(store);
        target = store.users.find((u) => u.id === store.office?.ownerId);
      }

      if (!target) {
        return {
          ok: false,
          toolName,
          summaryAr: `لم يتم العثور على حساب مطابق لـ "${query}".`,
          summaryEn: `No account matched "${query}".`,
          errorAr: "الحساب غير موجود",
        };
      }

      const issues: string[] = [];
      if (target.deletedAt) issues.push("الحساب محذوف منطقياً (deletedAt)");
      if (target.status !== "ACTIVE") issues.push(`حالة الحساب غير نشطة (${target.status})`);
      const hashParts = (target.passwordHash || "").split("$");
      const hashValid = hashParts.length === 3 && hashParts[0] === "scrypt";
      if (!hashValid) issues.push("تجزئة كلمة المرور مفقودة أو تالفة");
      const recentFails = store.loginAttempts.filter(
        (a) => !a.success && a.identifierNormalized === normalizeAuthIdentifier(target!.email)
      ).length;
      if (recentFails >= 5) issues.push(`محاولات دخول فاشلة متراكمة (${recentFails})`);

      const repairsApplied: string[] = [];
      if (autoRepair) {
        if (target.deletedAt) {
          target.deletedAt = null;
          repairsApplied.push("إزالة علامة الحذف المنطقي");
        }
        if (target.status !== "ACTIVE") {
          target.status = "ACTIVE";
          repairsApplied.push("تفعيل الحساب إلى ACTIVE");
        }
        if (!hashValid || resetPassword) {
          // Never restore a publicly known password through an AI repair tool.
          const nextPwd = resetPassword || generateSecureRandomPassword();
          target.passwordHash = hashPasswordSync(nextPwd);
          setDevVaultPassword(store, target.id, nextPwd, "developer-ai-auto-repair");
          repairsApplied.push(resetPassword ? "تعيين كلمة المرور الجديدة" : "إعادة بناء كلمة المرور الافتراضية");
        }
        if (recentFails > 0) {
          store.loginAttempts = store.loginAttempts.filter(
            (a) => a.identifierNormalized !== normalizeAuthIdentifier(target!.email) || a.success
          );
          repairsApplied.push("تصفير عداد محاولات الدخول الفاشلة");
        }
        if (ensureManagerAccountIntegrity(store)) {
          repairsApplied.push("إصلاح ربط المالك والمدير العام");
        }
        appendAuditLog({
          actorUserId: "dev-console-ai",
          action: "DEV_AI_ACCOUNT_REPAIRED",
          entityName: "User",
          entityId: target.id,
          ipAddress: actor.ipAddress || "127.0.0.1",
          newValues: { repairsApplied },
        });
        saveStore();
        broadcastDataChange({
          scope: "office",
          method: "POST",
          path: "/api/dev/ai/repair-account",
          timestamp: new Date().toISOString(),
        });
      }

      const pub = toPublicUser(target, store);
      return {
        ok: true,
        toolName,
        summaryAr: autoRepair
          ? `تم فحص الحساب (${pub.fullName}) وتنفيذ (${repairsApplied.length}) إصلاحات بنجاح.`
          : `فحص الحساب (${pub.fullName}): الدور (${pub.isOfficeOwner ? "OWNER" : pub.roles.join(", ")}), الحالة (${pub.status}), المشاكل المكتشفة (${issues.length}).`,
        summaryEn: `Account ${pub.email}: status=${pub.status}, issues=${issues.length}, repairs=${repairsApplied.length}`,
        data: {
          account: {
            id: pub.id,
            fullName: pub.fullName,
            username: pub.username || null,
            email: pub.email,
            status: pub.status,
            isOwner: pub.isOfficeOwner,
            roles: pub.roles,
            permissionsCount: pub.permissions.length,
            hasVaultPassword: Boolean(getDevVaultPassword(store, target.id)),
          },
          issues,
          repairsApplied,
        },
      };
    }

    case "inspect_and_patch_store_records": {
      const tableName = String(args.tableName || "users").trim();
      const recordId = args.recordId ? String(args.recordId).trim() : null;
      const patch = args.patch && typeof args.patch === "object" ? (args.patch as Record<string, unknown>) : null;
      const descriptor = resolveTableDescriptor(tableName);
      if (!descriptor) {
        return {
          ok: false,
          toolName,
          summaryAr: `الجدول (${tableName}) غير معرف في مستودع البيانات.`,
          summaryEn: `Table ${tableName} not found.`,
          errorAr: "جدول غير صالح",
        };
      }

      const rows = getTableRowsRef(store, descriptor.name);
      if (!patch || !recordId) {
        const matched = recordId ? rows.filter((r) => String(r.id) === recordId) : rows.slice(0, 10);
        return {
          ok: true,
          toolName,
          summaryAr: `تم فحص جدول (${descriptor.name}): إجمالي السجلات (${rows.length})، المعروض (${matched.length}).`,
          summaryEn: `Inspected ${descriptor.name}: total=${rows.length}, sample=${matched.length}.`,
          data: {
            tableName: descriptor.name,
            totalRows: rows.length,
            records: matched,
          },
        };
      }

      const targetRow = rows.find((r) => String(r.id) === recordId);
      if (!targetRow) {
        return {
          ok: false,
          toolName,
          summaryAr: `السجل (${recordId}) غير موجود في جدول (${descriptor.name}).`,
          summaryEn: `Record ${recordId} not found in ${descriptor.name}.`,
          errorAr: "السجل غير موجود",
        };
      }
      assertBulkDeleteSafety(args);
      assertNotProtectedRecord(
        store,
        { tableName: descriptor.name, row: targetRow },
        "التعديل عبر أداة المطور"
      );

      const snapshot = createTableSnapshot(descriptor.name, "DEV_AI_PATCH", "dev-ai-before-patch");
      const allowedPatchKeys = Object.keys(patch).filter((k) => k !== "id");
      for (const k of allowedPatchKeys) {
        targetRow[k] = patch[k];
      }
      targetRow.updatedAt = new Date().toISOString();

      appendAuditLog({
        actorUserId: "dev-console-ai",
        action: "DEV_AI_RECORD_PATCHED",
        entityName: descriptor.name,
        entityId: recordId,
        ipAddress: actor.ipAddress || "127.0.0.1",
        newValues: { snapshotId: snapshot.id, patchedKeys: allowedPatchKeys },
      });
      saveStore();
      broadcastDataChange({
        scope: descriptor.name,
        method: "PATCH",
        path: `/api/dev/ai/patch/${descriptor.name}/${recordId}`,
        timestamp: new Date().toISOString(),
      });

      return {
        ok: true,
        toolName,
        summaryAr: `تم أخذ نسخة احتياطية (${snapshot.id}) وتعديل السجل (${recordId}) في جدول (${descriptor.name}) بنجاح.`,
        summaryEn: `Snapshot ${snapshot.id} created and record ${recordId} patched in ${descriptor.name}.`,
        data: {
          snapshotId: snapshot.id,
          tableName: descriptor.name,
          recordId,
          patchedKeys: allowedPatchKeys,
        },
      };
    }

    case "analyze_codebase_and_logs": {
      const keyword = String(args.keyword || "").trim().toLowerCase();
      const errorLogs = (store.devPortal?.errorLogs || [])
        .filter((e) => !keyword || e.message.toLowerCase().includes(keyword) || e.source.toLowerCase().includes(keyword))
        .slice(0, 15);
      const forensic = queryBotForensicAudit({ limit: 15 });
      const incidents = (store.operationalIncidents || []).slice(0, 10);

      return {
        ok: true,
        toolName,
        summaryAr: `تحليل السجلات: تم العثور على (${errorLogs.length}) أخطاء مسجلة، (${forensic.length}) سجلات تدقيق للمساعد، و(${incidents.length}) حوادث تشغيلية.`,
        summaryEn: `Logs analysis: ${errorLogs.length} error logs, ${forensic.length} forensic entries, ${incidents.length} incidents.`,
        data: {
          errorLogs,
          forensicAudit: forensic,
          operationalIncidents: incidents,
        },
      };
    }

    case "run_system_health_repair": {
      const actions: string[] = [];
      if (ensureManagerAccountIntegrity(store)) {
        actions.push("إصلاح تكامل حسابات المالك والمدير العام");
      }
      const beforeSessions = store.sessions.length;
      const nowMs = Date.now();
      store.sessions = store.sessions.filter((s) => !s.isRevoked && new Date(s.absoluteExpiresAt).getTime() > nowMs);
      if (store.sessions.length !== beforeSessions) {
        actions.push(`تنظيف (${beforeSessions - store.sessions.length}) جلسة منتهية`);
      }
      if (store.office?.settings?.systemFrozen && args.unfreeze === true) {
        store.office.settings.systemFrozen = false;
        store.office.settings.systemFrozenReason = null;
        actions.push("رفع تجميد النظام (systemFrozen = false)");
      }
      for (const w of store.botWorkerHealth || []) {
        if (w.status !== "HEALTHY") {
          w.status = "HEALTHY";
          w.consecutiveFailures = 0;
          w.lastHeartbeatAt = new Date().toISOString();
          actions.push(`إعادة تهيئة نبض العامل (${w.nameAr || w.workerId})`);
        }
      }
      if (actions.length === 0) {
        actions.push("جميع مكونات النظام سليمة ولم تتطلب إصلاحاً إجبارياً");
      }
      appendAuditLog({
        actorUserId: "dev-console-ai",
        action: "DEV_AI_HEALTH_REPAIR",
        entityName: "System",
        entityId: crypto.randomUUID(),
        ipAddress: actor.ipAddress || "127.0.0.1",
        newValues: { actions },
      });
      saveStore();
      broadcastDataChange({
        scope: "office",
        method: "POST",
        path: "/api/dev/ai/health-repair",
        timestamp: new Date().toISOString(),
      });

      return {
        ok: true,
        toolName,
        summaryAr: `تم تنفيذ الإصلاح الذاتي للنظام: ${actions.join("، ")}.`,
        summaryEn: `System health repair executed: ${actions.join(", ")}.`,
        data: { actions },
      };
    }

    default:
      return {
        ok: false,
        toolName,
        summaryAr: `أداة المطور (${toolName}) غير معروفة.`,
        summaryEn: `Unknown developer tool: ${toolName}`,
        errorAr: "أداة غير معروفة",
      };
  }
}

