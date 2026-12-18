/**
 * 100% Arabic Permission Dictionary (Delegates to src/shared/permissionCatalog.ts)
 * Zero raw English system slugs.
 */
import {
  PERMISSION_META_MAP,
  getPermissionLabel,
  groupPermissionsByModule,
} from "../shared/permissionCatalog.ts";

export interface PermissionArabicMeta {
  labelAr: string;
  groupAr: string;
}

export const PERMISSION_ARABIC_MAP: Record<string, PermissionArabicMeta> = Object.fromEntries(
  Object.entries(PERMISSION_META_MAP).map(([code, meta]) => [
    code,
    { labelAr: meta.labelAr, groupAr: meta.moduleGroupAr },
  ])
);

export function getArabicPermissionLabel(code: string): string {
  return getPermissionLabel(code, "ar");
}

export function groupPermissionsArabic(
  codes: string[]
): Array<{ groupAr: string; labels: string[] }> {
  return groupPermissionsByModule(codes, "ar").map((g) => ({
    groupAr: g.groupLabel,
    labels: g.labels,
  }));
}
