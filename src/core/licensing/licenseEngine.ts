import type {
  EvaluatedLicenseSummary,
  LicensePlanType,
  LicenseState,
  ModuleVisibilityMap,
  VendorFeatureFlags,
} from "../../shared/types.ts";

export const DEFAULT_VENDOR_FEATURE_FLAGS: VendorFeatureFlags = {
  candidates: true,
  customers: true,
  requests: true,
  matching: true,
  interviews: true,
  procedures: true,
  finance: true,
  reports: true,
  recycleBin: true,
  support: true,
  aiAssistant: true,
};

export const LICENSE_PLAN_DAYS: Record<LicensePlanType, number | null> = {
  TRIAL_30D: 30,
  MONTHLY: 30,
  ANNUAL: 365,
  LIFETIME: null,
};

export const LICENSE_PLAN_LABELS_AR: Record<LicensePlanType, string> = {
  TRIAL_30D: "فترة تجريبية مجانية (30 يوماً)",
  MONTHLY: "اشتراك شهري",
  ANNUAL: "اشتراك سنوي",
  LIFETIME: "اشتراك دائم (مدى الحياة)",
};

export function computeExpiryForPlan(plan: LicensePlanType, fromDate: Date = new Date()): string | null {
  const days = LICENSE_PLAN_DAYS[plan];
  if (days === null) return null;
  const expiry = new Date(fromDate.getTime() + days * 24 * 60 * 60 * 1000);
  return expiry.toISOString();
}

export function createDefaultLicenseState(now: Date = new Date()): LicenseState {
  const startedAt = now.toISOString();
  return {
    plan: "TRIAL_30D",
    startedAt,
    expiresAt: computeExpiryForPlan("TRIAL_30D", now),
    killSwitchActive: false,
    killSwitchReason: "",
    devToolsLockEnabled: true,
    lockScreenTitleAr: "انتهت صلاحية اشتراك النظام — يرجى التواصل مع المطور لتجديد الترخيص",
    lockScreenMessageAr:
      "تم تجميد العمليات مؤقتاً مع الاحتفاظ بكامل بيانات المكتب وسجلاته بأمان تام. يرجى التواصل مع مزوّد النظام لتجديد الاشتراك أو إدخال مفتاح التجديد أدناه.",
    developerContactName: "فريق تطوير وسيط التعاون (WASIT)",
    developerContactPhone: "+966 50 000 0000",
    developerContactEmail: "licensing@wasit-platform.sa",
    updatedAt: startedAt,
    renewalKeys: [],
  };
}

export function computeRemainingDays(expiresAt: string | null, now: Date = new Date()): number | null {
  if (!expiresAt) return null;
  const target = new Date(expiresAt).getTime();
  if (Number.isNaN(target)) return 0;
  const diffMs = target - now.getTime();
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / (24 * 60 * 60 * 1000));
}

export function evaluateLicenseStatus(license: LicenseState, now: Date = new Date()): EvaluatedLicenseSummary {
  const isLifetime = license.plan === "LIFETIME" || !license.expiresAt;
  const expiresMs = license.expiresAt ? new Date(license.expiresAt).getTime() : Number.POSITIVE_INFINITY;
  const isExpired = !isLifetime && (Number.isNaN(expiresMs) || now.getTime() >= expiresMs);
  const remainingDays = isLifetime ? null : computeRemainingDays(license.expiresAt, now);

  let lockReason: "KILL_SWITCH" | "EXPIRED" | null = null;
  if (license.killSwitchActive) {
    lockReason = "KILL_SWITCH";
  } else if (isExpired) {
    lockReason = "EXPIRED";
  }

  return {
    plan: license.plan,
    isExpired,
    killSwitchActive: Boolean(license.killSwitchActive),
    isLocked: lockReason !== null,
    lockReason,
    remainingDays,
    startedAt: license.startedAt,
    expiresAt: isLifetime ? null : license.expiresAt,
  };
}

export function applyVendorFlagsToVisibility(
  visibility: ModuleVisibilityMap,
  flags?: Partial<VendorFeatureFlags> | null
): ModuleVisibilityMap {
  if (!flags) return visibility;
  const merged = { ...DEFAULT_VENDOR_FEATURE_FLAGS, ...flags };
  return {
    ...visibility,
    candidates: visibility.candidates && merged.candidates,
    customers: visibility.customers && merged.customers,
    requests: visibility.requests && merged.requests,
    matching: visibility.matching && merged.matching,
    interviews: visibility.interviews && merged.interviews,
    procedures: visibility.procedures && merged.procedures,
    finance: visibility.finance && merged.finance,
    reports: visibility.reports && merged.reports,
    recycleBin: visibility.recycleBin && merged.recycleBin,
    support: visibility.support && merged.support,
  };
}
