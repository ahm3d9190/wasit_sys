import type { ExternalProcedure, PermissionCode } from "../../src/shared/types.ts";
import { getStore, toPublicUser } from "../store.ts";
import {
  type AuthContext,
  getEffectiveCountryScope,
  isRequestInCountryScope,
  matchesCountryScope,
} from "../middleware/auth.ts";

export const EXTERNAL_ANY_VIEW_PERMS: PermissionCode[] = [
  "external:view",
  "external:stage:update",
  "external:ping:send",
  "external:handover:complete",
  "external:cancel",
  "external:records:edit",
  "external:attachments:manage",
  "external:templates:manage",
  "external:settings:manage",
  "external:procedures:view",
  "external:procedures:manage",
];

export const FINANCE_ANY_VIEW_PERMS: PermissionCode[] = [
  "finance:view",
  "finance:quote:create",
  "finance:invoice:create",
  "finance:payment:record",
  "finance:expense:record",
  "finance:reversal:create",
  "finance:attachments:manage",
  "finance:metadata:edit",
  "finance:settings:manage",
  "reports:view",
  "office:view",
  "requests:manage",
];

export function isFinanceOwnerOrManager(auth: AuthContext): boolean {
  return auth.isOwner || auth.roles.includes("General Manager");
}

export function getFinanceOwnerAndManagerIds(store: ReturnType<typeof getStore>): string[] {
  const gmRoleIds = new Set(
    store.roles.filter((r) => r.name === "General Manager").map((r) => r.id)
  );
  return store.users
    .filter(
      (u) =>
        u.status === "ACTIVE" &&
        !u.deletedAt &&
        (store.office.ownerId === u.id || u.roleIds.some((rid) => gmRoleIds.has(rid)))
    )
    .map((u) => u.id);
}

export function getFinanceAlertRecipientIds(store: ReturnType<typeof getStore>): string[] {
  const rolePermMap = new Map(store.roles.map((r) => [r.id, new Set(r.permissionCodes)]));
  return store.users
    .filter((u) => {
      if (u.status !== "ACTIVE" || u.deletedAt) return false;
      if (store.office.ownerId === u.id) return true;
      if (u.fieldMasking?.hideFinancialAmounts) return false;
      for (const rid of u.roleIds) {
        const pset = rolePermMap.get(rid);
        if (
          pset &&
          (pset.has("finance:view") ||
            pset.has("finance:payment:record") ||
            pset.has("finance:invoice:create") ||
            pset.has("finance:settings:manage"))
        ) {
          return true;
        }
      }
      return false;
    })
    .map((u) => u.id);
}

export function canManageExternalSettings(auth: AuthContext): boolean {
  return (
    auth.isOwner ||
    auth.roles.includes("General Manager") ||
    auth.roles.includes("Operations Manager") ||
    auth.roles.includes("Supervisor") ||
    auth.permissions.includes("external:settings:manage")
  );
}

export function canManageExternalTemplates(auth: AuthContext): boolean {
  return (
    canManageExternalSettings(auth) ||
    auth.permissions.includes("external:templates:manage")
  );
}

export function isProcedureInCountryScope(
  proc: ExternalProcedure,
  store: ReturnType<typeof getStore>,
  auth: AuthContext
): boolean {
  const scope = getEffectiveCountryScope(auth);
  if (!scope) return true;
  const cand = store.candidates.find((c) => c.id === proc.candidateId);
  if (cand && matchesCountryScope(cand.nationality, scope)) return true;
  const reqObj = store.requests.find((r) => r.id === proc.requestId);
  if (reqObj && isRequestInCountryScope(reqObj, auth)) return true;
  return false;
}

export function getCountryScopedProcedureRecipients(
  store: ReturnType<typeof getStore>,
  nationality: string | null | undefined,
  extraIds: string[] = []
): string[] {
  const staff = store.users
    .filter((u) => !u.deletedAt && u.status === "ACTIVE")
    .filter((u) => {
      const pub = toPublicUser(u, store);
      const hasAccess =
        pub.isOfficeOwner ||
        EXTERNAL_ANY_VIEW_PERMS.some((perm) => pub.permissions.includes(perm));
      if (!hasAccess) return false;
      if (
        nationality &&
        pub.countryScopedAccess &&
        pub.delegateCountry &&
        !matchesCountryScope(nationality, pub.delegateCountry)
      ) {
        return false;
      }
      return true;
    })
    .map((u) => u.id);

  return Array.from(new Set([...staff, ...extraIds.filter(Boolean)]));
}

export function getRequestManagerUserIds(
  store: ReturnType<typeof getStore>,
  countryFilter?: string | null
): string[] {
  return store.users
    .filter((u) => !u.deletedAt && u.status === "ACTIVE")
    .filter((u) => {
      const p = toPublicUser(u, store);
      if (!p.isOfficeOwner && !p.permissions.includes("requests:manage")) return false;
      if (
        countryFilter &&
        p.countryScopedAccess &&
        p.delegateCountry &&
        !matchesCountryScope(countryFilter, p.delegateCountry)
      ) {
        return false;
      }
      return true;
    })
    .map((u) => u.id);
}

export function canManageInterviewSettings(auth: AuthContext): boolean {
  return (
    auth.isOwner ||
    auth.roles.includes("General Manager") ||
    auth.permissions.includes("interviews:settings:manage")
  );
}

export function isInterviewInCountryScope(
  interview: ReturnType<typeof getStore>["interviews"][number],
  store: ReturnType<typeof getStore>,
  auth: AuthContext
): boolean {
  const scope = getEffectiveCountryScope(auth);
  if (!scope) return true;
  const cand = store.candidates.find((c) => c.id === interview.candidateId);
  if (cand && matchesCountryScope(cand.nationality, scope)) return true;
  const reqObj = store.requests.find((r) => r.id === interview.requestId);
  if (reqObj && isRequestInCountryScope(reqObj, auth)) return true;
  return false;
}

export function getInterviewAlertRecipients(
  store: ReturnType<typeof getStore>,
  coordinatorUserId: string,
  countryFilter?: string | null
): string[] {
  return store.users
    .filter((u) => !u.deletedAt && u.status === "ACTIVE")
    .filter((u) => {
      if (u.id === store.office.ownerId) return true;
      if (countryFilter && u.countryScopedAccess && u.delegateCountry && !matchesCountryScope(countryFilter, u.delegateCountry)) {
        return false;
      }
      if (u.id === coordinatorUserId) return true;
      const roleNames = u.roleIds
        .map((rid) => store.roles.find((r) => r.id === rid)?.name || "")
        .filter(Boolean);
      return roleNames.some((rn) =>
        ["General Manager", "Operations Manager", "Supervisor", "Customer Service"].includes(rn)
      );
    })
    .map((u) => u.id);
}

