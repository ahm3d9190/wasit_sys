import express from "express";
import { requireAuth, type AuthContext } from "../middleware/auth.ts";
import { AuthorizationError } from "../security.ts";
import { getStorageHealthReport } from "../db/storageHealth.ts";

function isOwnerOrGeneralManager(auth: AuthContext): boolean {
  if (auth.isOwner) return true;
  return auth.roles.some(
    (role) => role === "General Manager" || role === "GENERAL_MANAGER"
  );
}

export function registerSystemRoutes(router: express.Router): void {
  router.get("/system/storage-health", requireAuth, async (req, res, next) => {
    try {
      if (!isOwnerOrGeneralManager(req.auth!)) {
        throw new AuthorizationError(
          "عرض حالة التخزين وقاعدة البيانات مقصور على المالك والمدير العام فقط"
        );
      }
      const report = await getStorageHealthReport();
      res.json(report);
    } catch (err) {
      next(err);
    }
  });
}
