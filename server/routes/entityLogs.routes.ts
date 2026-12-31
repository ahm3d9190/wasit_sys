import express from "express";
import { z } from "zod";
import { getStore, saveStore } from "../store.ts";
import { AuthorizationError, NotFoundError, ValidationError } from "../security.ts";
import { requireAuth, type AuthContext } from "../middleware/auth.ts";
import { recordEntityActivity } from "../helpers/domainHelpers.ts";

function canViewEntityAuditLog(auth: AuthContext): boolean {
  return (
    auth.isOwner ||
    auth.permissions.includes("can_view_entity_audit_log") ||
    auth.permissions.includes("logs:section:view") ||
    auth.permissions.includes("logs:profile_360:view")
  );
}

function assertCanViewEntityAuditLog(auth: AuthContext): void {
  if (!canViewEntityAuditLog(auth)) {
    throw new AuthorizationError(
      "سجل الحركة والملاحظات الموحد مقصور على الإدارة أو الأدوار المصرح لها فقط"
    );
  }
}

export function registerEntityLogRoutes(router: express.Router): void {
  // Contextual Section-Scoped & 360° Full Profile Activity Logs (immutable append-only)
  router.get("/audit-logs/entity", requireAuth, (req, res, next) => {
    try {
      const auth = req.auth!;
      const entityType = String(req.query.entityType || "").toLowerCase();
      const entityId = String(req.query.entityId || "").trim();
      const taskRefId = String(req.query.taskRefId || "").trim();
      const entityCode = String(req.query.entityCode || "").trim();
      const moduleFilter = String(req.query.module || "").toLowerCase();
      const importance = String(req.query.importance || "important").toLowerCase();

      const hasSectionPerm = auth.isOwner || auth.permissions.includes("logs:section:view") || auth.permissions.includes("can_view_entity_audit_log");
      const has360Perm = auth.isOwner || auth.permissions.includes("logs:profile_360:view") || auth.permissions.includes("can_view_entity_audit_log");
      if (moduleFilter && moduleFilter !== "all") {
        if (!hasSectionPerm && !has360Perm) {
          throw new AuthorizationError("عرض سجل الحركة الخاص بالقسم يتطلب صلاحية logs:section:view");
        }
      } else if (!has360Perm) {
        throw new AuthorizationError("عرض السجل الشامل (360°) يتطلب صلاحية logs:profile_360:view");
      }

      if (entityType === "manager" && !auth.isOwner && !auth.permissions.includes("logs:owner_activity:view")) {
        throw new AuthorizationError("عرض سجل حركات مالك المكتب والمدير العام يتطلب صلاحية logs:owner_activity:view");
      }
      if (moduleFilter === "sync" && !auth.isOwner && !auth.permissions.includes("logs:sync:view")) {
        throw new AuthorizationError("عرض سجل عمليات المزامنة يتطلب صلاحية logs:sync:view");
      }

      const store = getStore();
      const canSeeOwner = auth.isOwner || auth.permissions.includes("logs:owner_activity:view");
      const canSeeSync = auth.isOwner || auth.permissions.includes("logs:sync:view");
      const ownerRoleId = store.roles.find((r) => r.name === "Office Owner")?.id;
      const ownerUserIds = new Set(
        store.users.filter((u) => ownerRoleId && u.roleIds.includes(ownerRoleId)).map((u) => u.id)
      );

      let logs = (store.entityActivityLogs || []).filter((l) => {
        if (taskRefId || entityCode) {
          const matchesTask = taskRefId && l.taskRefId === taskRefId;
          const matchesCode = entityCode && l.entityCode === entityCode;
          const matchesEntity = (!entityType || l.entityType === entityType) && (!entityId || l.entityId === entityId);
          if (!matchesTask && !matchesCode && !matchesEntity) return false;
        } else {
          if (entityType && l.entityType !== entityType) return false;
          if (entityId && l.entityId !== entityId) return false;
        }
        if (!canSeeOwner && (l.entityType === "manager" || ownerUserIds.has(l.actorId))) return false;
        if (!canSeeSync && (l.module === "sync" || l.entityType === "system")) return false;
        if (moduleFilter && moduleFilter !== "all" && (l.module || "candidates") !== moduleFilter) return false;
        return true;
      });

      if (importance === "important") {
        logs = logs.filter((l) => l.importance === "important");
      }

      logs.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      res.json({
        logs: logs.slice(0, 250),
        permissions: {
          canViewSection: hasSectionPerm,
          canView360: has360Perm,
          canViewOwnerActivity: canSeeOwner,
          canViewSync: canSeeSync,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // Record clean human-readable Offline Sync event into Entity Activity Logs (module: 'sync')
  router.post("/audit-logs/sync-event", requireAuth, (req, res, next) => {
    try {
      const schema = z.object({
        actionLabelAr: z.string().trim().min(2).max(240),
        outcome: z.enum(["SYNCED", "FAILED", "DISCARDED"]),
        sectionLabelAr: z.string().trim().max(120).optional(),
        detailsAr: z.string().trim().max(400).optional(),
        actorName: z.string().trim().max(140).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات سجل المزامنة غير صالحة");

      const outcomeAr =
        parsed.data.outcome === "SYNCED"
          ? "تمت المزامنة"
          : parsed.data.outcome === "FAILED"
            ? "فشل المزامنة"
            : "تم التجاهل";

      recordEntityActivity({
        entityType: "system",
        entityId: "SYNC_CENTER",
        entityName: "مركز المزامنة",
        module: "sync",
        actionType: `SYNC_${parsed.data.outcome}`,
        importance: "important",
        summaryAr: `${parsed.data.actionLabelAr} — ${outcomeAr}`,
        notes: parsed.data.detailsAr || parsed.data.sectionLabelAr || null,
        actorId: req.auth!.userId,
        actorName: parsed.data.actorName || req.auth!.user.fullName,
      });
      saveStore();
      res.status(201).json({ success: true });
    } catch (err) {
      next(err);
    }
  });

  // Employee Task Lifecycle & Performance Evaluation (logs:employee_tasks:view)
  router.get("/audit-logs/employee-tasks/:employeeId", requireAuth, (req, res, next) => {
    try {
      const auth = req.auth!;
      if (!auth.isOwner && !auth.permissions.includes("logs:employee_tasks:view")) {
        throw new AuthorizationError("عرض سجل مهام الموظفين وتقييم الأداء يتطلب صلاحية logs:employee_tasks:view");
      }
      const employeeId = String(req.params.employeeId || "").trim();
      const store = getStore();
      const emp = store.users.find((u) => u.id === employeeId);
      if (!emp) throw new NotFoundError("الموظف");

      const custMap = new Map(store.customers.map((c) => [c.id, c.companyName || c.fullName]));
      const candMap = new Map(store.candidates.map((c) => [c.id, c.fullName]));
      const nowMs = Date.now();

      type TaskItem = {
        id: string;
        code: string;
        titleAr: string;
        module: string;
        stage: "STARTED" | "IN_PROGRESS" | "COMPLETED" | "DELAYED" | "CANCELLED";
        startedAt: string;
        completedAt: string | null;
        durationMinutes: number | null;
        targetSection: "requests" | "procedures" | "interviews" | "candidates";
        targetCode: string;
        linkedPartyName: string | null;
      };

      const tasks: TaskItem[] = [];

      for (const r of store.requests) {
        if (r.assignedUserId !== employeeId) continue;
        const isDone = r.status === "COMPLETED";
        const isCancelled = r.status === "CANCELLED";
        const startMs = new Date(r.createdAt).getTime();
        const endIso = isDone || isCancelled ? r.updatedAt : null;
        const durMin = endIso ? Math.max(1, Math.round((new Date(endIso).getTime() - startMs) / 60000)) : null;
        const ageHours = (nowMs - startMs) / 3600000;
        const stage: TaskItem["stage"] = isCancelled
          ? "CANCELLED"
          : isDone
            ? "COMPLETED"
            : ageHours > 72
              ? "DELAYED"
              : "IN_PROGRESS";
        tasks.push({
          id: `req-${r.id}`,
          code: r.code,
          titleAr: `متابعة طلب استقدام (${r.code})`,
          module: "requests",
          stage,
          startedAt: r.createdAt,
          completedAt: endIso,
          durationMinutes: durMin,
          targetSection: "requests",
          targetCode: r.code,
          linkedPartyName: custMap.get(r.customerId) || null,
        });
      }

      for (const p of store.procedures || []) {
        if (p.representativeUserId !== employeeId) continue;
        const isDone = p.stage === "HANDED_OVER";
        const isCancelled = p.stage === "CANCELLED";
        const startMs = new Date(p.createdAt).getTime();
        const endIso = isDone || isCancelled ? p.updatedAt : null;
        const durMin = endIso ? Math.max(1, Math.round((new Date(endIso).getTime() - startMs) / 60000)) : null;
        const ageHours = (nowMs - startMs) / 3600000;
        const stage: TaskItem["stage"] = isCancelled
          ? "CANCELLED"
          : isDone
            ? "COMPLETED"
            : ageHours > 96
              ? "DELAYED"
              : "IN_PROGRESS";
        tasks.push({
          id: `proc-${p.id}`,
          code: p.code,
          titleAr: `إجراء خارجي (${p.code}) — ${p.stage}`,
          module: "procedures",
          stage,
          startedAt: p.createdAt,
          completedAt: endIso,
          durationMinutes: durMin,
          targetSection: "procedures",
          targetCode: p.code,
          linkedPartyName: candMap.get(p.candidateId) || custMap.get(p.customerId) || null,
        });
      }

      for (const iv of store.interviews || []) {
        if (iv.coordinatorUserId !== employeeId) continue;
        const latestAttempt = iv.attempts?.[0];
        const latestStatus = latestAttempt?.status || "SCHEDULED";
        const isDone = ["COMPLETED_ACCEPTED", "COMPLETED_REJECTED"].includes(latestStatus);
        const isCancelled = latestStatus === "CANCELLED" || latestStatus === "CANDIDATE_WITHDREW";
        const startMs = new Date(iv.createdAt).getTime();
        const latestAt = latestAttempt?.startedAt || latestAttempt?.scheduledAt || iv.createdAt;
        const endIso = isDone || isCancelled ? latestAt : null;
        const durMin = endIso ? Math.max(1, Math.round((new Date(endIso).getTime() - startMs) / 60000)) : null;
        tasks.push({
          id: `iv-${iv.id}`,
          code: iv.id.slice(0, 8).toUpperCase(),
          titleAr: `تنسيق مقابلة (${candMap.get(iv.candidateId) || "مرشح"})`,
          module: "interviews",
          stage: isCancelled ? "CANCELLED" : isDone ? "COMPLETED" : "IN_PROGRESS",
          startedAt: iv.createdAt,
          completedAt: endIso,
          durationMinutes: durMin,
          targetSection: "interviews",
          targetCode: iv.id,
          linkedPartyName: custMap.get(iv.customerId) || null,
        });
      }

      tasks.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
      const completed = tasks.filter((t) => t.stage === "COMPLETED");
      const durations = completed.map((t) => t.durationMinutes).filter((n): n is number => n !== null);
      const avgDurationMinutes =
        durations.length > 0 ? Math.round(durations.reduce((s, x) => s + x, 0) / durations.length) : 0;

      res.json({
        employee: { id: emp.id, fullName: emp.fullName, email: emp.email },
        summary: {
          totalCount: tasks.length,
          completedCount: completed.length,
          inProgressCount: tasks.filter((t) => t.stage === "IN_PROGRESS" || t.stage === "STARTED").length,
          delayedCount: tasks.filter((t) => t.stage === "DELAYED").length,
          avgDurationMinutes,
        },
        tasks: tasks.slice(0, 150),
      });
    } catch (err) {
      next(err);
    }
  });
  // Strictly RBAC-protected Entity Activity & Notes Log (HTTP 403 for unauthorized roles)
  router.get("/audit-logs/:entityType/:entityId", requireAuth, (req, res, next) => {
    try {
      assertCanViewEntityAuditLog(req.auth!);
      const entityType = String(req.params.entityType || "").toLowerCase();
      if (!["candidate", "client", "employee"].includes(entityType)) {
        throw new ValidationError("نوع الكيان غير صالح");
      }
      const entityId = String(req.params.entityId || "").trim();
      const importanceFilter = String(req.query.importance || "").toLowerCase();

      const store = getStore();
      let logs = (store.entityActivityLogs || []).filter(
        (l) => l.entityType === entityType && l.entityId === entityId
      );
      if (importanceFilter === "important") {
        logs = logs.filter((l) => l.importance === "important");
      }
      res.json({ logs: logs.slice(0, 150) });
    } catch (err) {
      next(err);
    }
  });

  // Add manual timestamped note to entity activity log
  router.post("/audit-logs/:entityType/:entityId/notes", requireAuth, (req, res, next) => {
    try {
      assertCanViewEntityAuditLog(req.auth!);
      const entityType = String(req.params.entityType || "").toLowerCase() as
        | "candidate"
        | "client"
        | "employee";
      if (!["candidate", "client", "employee"].includes(entityType)) {
        throw new ValidationError("نوع الكيان غير صالح");
      }
      const schema = z.object({
        notes: z.string().trim().min(2, "يرجى كتابة الملاحظة").max(2000),
        importance: z.enum(["important", "normal"]).default("normal"),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message || "بيانات الملاحظة غير صالحة");
      }

      recordEntityActivity({
        entityType,
        entityId: String(req.params.entityId || "").trim(),
        actionType: "MANUAL_NOTE",
        importance: parsed.data.importance,
        summaryAr: "ملاحظة إدارية موثقة",
        notes: parsed.data.notes,
        actorId: req.auth!.userId,
        actorName: req.auth!.user.fullName,
      });
      saveStore();
      res.status(201).json({ success: true });
    } catch (err) {
      next(err);
    }
  });

  // Central Activity Hub across Employees, Clients, Candidates, and Finance (office:central_logs:view)
  router.get("/audit-logs/central", requireAuth, (req, res, next) => {
    try {
      const auth = req.auth!;
      if (!auth.isOwner && !auth.permissions.includes("office:central_logs:view") && !auth.permissions.includes("office:manage")) {
        throw new AuthorizationError("السجل المركزي للحركات مقصور على مالك المكتب والأدوار المصرح لها");
      }
      const store = getStore();
      const scope = String(req.query.scope || "all").toLowerCase(); // all | employees | clients | candidates | finance | sync | managers
      const canSeeOwner = auth.isOwner || auth.permissions.includes("logs:owner_activity:view");
      const canSeeSync = auth.isOwner || auth.permissions.includes("logs:sync:view");
      if (scope === "managers" && !canSeeOwner) {
        throw new AuthorizationError("عرض سجل حركات مالك المكتب والمدير العام يتطلب صلاحية logs:owner_activity:view");
      }
      if (scope === "sync" && !canSeeSync) {
        throw new AuthorizationError("عرض سجل عمليات المزامنة يتطلب صلاحية logs:sync:view");
      }
      const importance = String(req.query.importance || "").toLowerCase();
      const actorId = String(req.query.actorId || "").trim();
      const from = String(req.query.from || "").trim();
      const to = String(req.query.to || "").trim();
      const q = String(req.query.q || "").trim().toLowerCase();

      const candMap = new Map(store.candidates.map((c) => [c.id, { name: c.fullName, code: c.code }]));
      const custMap = new Map(store.customers.map((c) => [c.id, { name: c.companyName || c.fullName, code: c.code }]));
      const empMap = new Map(store.users.map((u) => [u.id, { name: u.fullName, code: u.email }]));
      const ownerRoleId = store.roles.find((r) => r.name === "Office Owner")?.id;
      const ownerIds = new Set(
        store.users.filter((u) => ownerRoleId && u.roleIds.includes(ownerRoleId)).map((u) => u.id)
      );
      const reqMap = new Map(store.requests.map((r) => [r.id, r.code]));

      type CentralRow = {
        id: string;
        category: "employees" | "clients" | "candidates" | "finance" | "sync" | "managers";
        module: string;
        entityType?: string;
        entityId?: string;
        actionType: string;
        importance: "important" | "normal";
        summaryAr: string;
        notes: string | null;
        actorId: string;
        actorName: string;
        createdAt: string;
        targetSection: "candidates" | "customers" | "office" | "finance" | "requests";
        targetCode: string | null;
        entityLabel: string | null;
        requestCode: string | null;
      };

      const rows: CentralRow[] = [];

      if (scope === "all" || scope === "employees" || scope === "clients" || scope === "candidates" || scope === "sync" || scope === "managers") {
        for (const l of store.entityActivityLogs || []) {
          const isSync = l.module === "sync" || l.entityType === "system";
          const isManager = l.entityType === "manager" || ownerIds.has(l.actorId);
          if (isSync && !canSeeSync) continue;
          if (isManager && !canSeeOwner) continue;

          const cat: CentralRow["category"] = isSync
            ? "sync"
            : isManager && scope === "managers"
              ? "managers"
              : l.entityType === "employee" || l.entityType === "manager"
                ? "employees"
                : l.entityType === "client"
                  ? "clients"
                  : "candidates";
          if (scope !== "all" && scope !== cat) continue;
          const info =
            l.entityType === "candidate"
              ? candMap.get(l.entityId)
              : l.entityType === "client"
                ? custMap.get(l.entityId)
                : empMap.get(l.entityId);
          rows.push({
            id: l.id,
            category: cat,
            module: l.module || (cat === "sync" ? "sync" : cat === "clients" ? "clients" : cat === "employees" ? "office" : "candidates"),
            entityType: l.entityType,
            entityId: l.entityId,
            actionType: l.actionType,
            importance: l.importance,
            summaryAr: l.summaryAr,
            notes: l.notes || null,
            actorId: l.actorId,
            actorName: l.actorName,
            createdAt: l.createdAt,
            targetSection:
              l.entityType === "candidate"
                ? "candidates"
                : l.entityType === "client"
                  ? "customers"
                  : "office",
            targetCode: l.entityCode || info?.code || null,
            entityLabel: l.entityName || info?.name || null,
            requestCode: null,
          });
        }
      }

      if (scope === "all" || scope === "finance") {
        for (const fl of store.financeAuditLogs || []) {
          if (!canSeeOwner && ownerIds.has(fl.actorId)) continue;
          const cust = fl.customerId ? custMap.get(fl.customerId) : undefined;
          const del = fl.delegateUserId ? empMap.get(fl.delegateUserId) : undefined;
          rows.push({
            id: `fin-${fl.id}`,
            category: "finance",
            module: "finance",
            entityType: fl.customerId ? "client" : "employee",
            entityId: fl.customerId || fl.delegateUserId || fl.actorId,
            actionType: fl.actionType,
            importance: "important",
            summaryAr: fl.beforeAfterSummary,
            notes: fl.notes || null,
            actorId: fl.actorId,
            actorName: fl.actorName,
            createdAt: fl.createdAt,
            targetSection: "finance",
            targetCode: fl.entityCode,
            entityLabel: cust?.name || del?.name || fl.entityCode,
            requestCode: fl.requestId ? reqMap.get(fl.requestId) || null : null,
          });
        }
      }

      let filtered = rows.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      if (importance === "important") filtered = filtered.filter((r) => r.importance === "important");
      if (actorId) filtered = filtered.filter((r) => r.actorId === actorId);
      if (from) filtered = filtered.filter((r) => r.createdAt.slice(0, 10) >= from);
      if (to) filtered = filtered.filter((r) => r.createdAt.slice(0, 10) <= to);
      if (q) {
        filtered = filtered.filter(
          (r) =>
            r.summaryAr.toLowerCase().includes(q) ||
            (r.notes || "").toLowerCase().includes(q) ||
            r.actorName.toLowerCase().includes(q) ||
            (r.entityLabel || "").toLowerCase().includes(q) ||
            (r.targetCode || "").toLowerCase().includes(q)
        );
      }

      res.json({
        logs: filtered.slice(0, 300),
        actors: Array.from(new Map(rows.map((r) => [r.actorId, { id: r.actorId, name: r.actorName }])).values()),
      });
    } catch (err) {
      next(err);
    }
  });

  // Quick Employee / External Agent profile summary (used by Procedures quick-access drawer)
  router.get("/employees/:id/quick-profile", requireAuth, (req, res, next) => {
    try {
      const store = getStore();
      const emp = store.users.find((u) => u.id === req.params.id && !u.deletedAt);
      if (!emp) throw new NotFoundError("الموظف / المندوب");

      const roles = store.roles
        .filter((r) => emp.roleIds.includes(r.id))
        .map((r) => r.name);
      const procs = store.procedures.filter((p) => p.representativeUserId === emp.id);
      const activeProceduresCount = procs.filter(
        (p) => p.stage !== "HANDED_OVER" && p.stage !== "FILE_CANCELLED" && p.stage !== "CANCELLED"
      ).length;
      const completedCount = procs.filter((p) => p.stage === "HANDED_OVER").length;

      res.json({
        employee: {
          id: emp.id,
          fullName: emp.fullName,
          email: emp.email,
          phone: emp.phone || null,
          status: emp.status,
          roles,
          delegateCountry: emp.delegateCountry || null,
          countryScopedAccess: Boolean(emp.countryScopedAccess),
          activeProceduresCount,
          completedCount,
          totalProceduresCount: procs.length,
        },
      });
    } catch (err) {
      next(err);
    }
  });
}

