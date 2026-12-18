import React, { useEffect, useState } from "react";
import {
  Bot,
  Bug,
  Check,
  Copy,
  Database,
  KeyRound,
  LogOut,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldCheck,
  Sliders,
  Terminal,
  Users,
} from "lucide-react";
import {
  clearDevAuthCredentials,
  devApiRequest,
  setDevAuthCredentials,
} from "../core/security/authHelpers";
import type {
  DevVaultStatusResponse,
  EvaluatedLicenseSummary,
  LicenseState,
  VendorBroadcast,
  VendorFeatureFlags,
} from "../shared/types";
import { DevAuthScreen } from "./DevAuthScreen";
import { DevDatabasePanel, type DbHealthSummary } from "./DevDatabasePanel";
import { DevLicensePanel } from "./DevLicensePanel";
import { DevSecurityVaultPanel } from "./DevSecurityVaultPanel";
import { DevSupportAccessPanel, type ActiveSupportSessionRow } from "./DevSupportAccessPanel";
import { DevSystemResetBackupPanel } from "./DevSystemResetBackupPanel";
import { DevTelemetryPanel } from "./DevTelemetryPanel";
import { DevVendorControlPanel } from "./DevVendorControlPanel";
import { DevAccountsPanel } from "./DevAccountsPanel";
import { DevAiAssistantPanel } from "./DevAiAssistantPanel";

type DevTab = "license" | "accounts" | "ai" | "vault" | "system" | "support" | "database" | "telemetry" | "vendor";

interface OverviewData {
  officeNameAr: string;
  license: LicenseState;
  evaluatedLicense: EvaluatedLicenseSummary;
  dbHealth: DbHealthSummary;
  featureFlags: VendorFeatureFlags;
  broadcasts: VendorBroadcast[];
  activeSupportSessions: ActiveSupportSessionRow[];
  telemetrySummary: {
    totalErrors: number;
    unresolvedErrors: number;
    resolvedErrors: number;
  };
  snapshotsCount: number;
}

export function DevConsoleApp() {
  const [authStatus, setAuthStatus] = useState<{
    checked: boolean;
    authenticated: boolean;
    email: string | null;
    needsInitialSetup: boolean;
    envConfigured: boolean;
    envMissingInProduction: boolean;
    missingEnvVars: string[];
    totpEnabled: boolean;
    masterRecoveryConfigured: boolean;
  }>({
    checked: false,
    authenticated: false,
    email: null,
    needsInitialSetup: false,
    envConfigured: false,
    envMissingInProduction: false,
    missingEnvVars: [],
    totpEnabled: false,
    masterRecoveryConfigured: false,
  });

  const [envHashBanner, setEnvHashBanner] = useState<string | null>(null);
  const [copiedEnvHash, setCopiedEnvHash] = useState(false);
  const [activeTab, setActiveTab] = useState<DevTab>("license");
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [vaultStatus, setVaultStatus] = useState<DevVaultStatusResponse | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: "success" | "error" } | null>(null);

  const notify = (message: string, tone: "success" | "error" = "success") => {
    setToast({ message, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  };

  const checkStatus = async () => {
    try {
      const res = await devApiRequest<{
        authenticated: boolean;
        email: string | null;
        csrfToken: string | null;
        needsInitialSetup: boolean;
        envConfigured: boolean;
        envMissingInProduction?: boolean;
        missingEnvVars?: string[];
        totpEnabled?: boolean;
        masterRecoveryConfigured?: boolean;
      }>("/auth/status");
      if (res.csrfToken) {
        setDevAuthCredentials(res.csrfToken);
      }
      setAuthStatus({
        checked: true,
        authenticated: res.authenticated,
        email: res.email,
        needsInitialSetup: res.needsInitialSetup,
        envConfigured: res.envConfigured,
        envMissingInProduction: Boolean(res.envMissingInProduction),
        missingEnvVars: Array.isArray(res.missingEnvVars) ? res.missingEnvVars : [],
        totpEnabled: Boolean(res.totpEnabled),
        masterRecoveryConfigured: Boolean(res.masterRecoveryConfigured),
      });
    } catch {
      setAuthStatus((prev) => ({ ...prev, checked: true, authenticated: false }));
    }
  };

  const loadVaultStatus = async () => {
    try {
      const data = await devApiRequest<DevVaultStatusResponse>("/vault/status");
      setVaultStatus(data);
    } catch {
      // Keep previous vaultStatus on transient errors
    }
  };

  const loadOverview = async () => {
    setLoadingOverview(true);
    try {
      const [data, vault] = await Promise.all([
        devApiRequest<OverviewData>("/overview"),
        devApiRequest<DevVaultStatusResponse>("/vault/status").catch(() => null),
      ]);
      setOverview(data);
      if (vault) setVaultStatus(vault);
    } catch {
      // If session expired, reset auth status
      setAuthStatus((prev) => ({ ...prev, authenticated: false }));
    } finally {
      setLoadingOverview(false);
    }
  };

  useEffect(() => {
    void checkStatus();
  }, []);

  useEffect(() => {
    if (authStatus.authenticated) {
      void loadOverview();
    }
  }, [authStatus.authenticated]);

  const handleLogout = async () => {
    try {
      await devApiRequest("/auth/logout", { method: "POST" });
    } catch {
      // ignore
    }
    clearDevAuthCredentials();
    setOverview(null);
    setVaultStatus(null);
    setAuthStatus((prev) => ({ ...prev, authenticated: false, email: null }));
  };

  if (!authStatus.checked) {
    return (
      <div dir="rtl" className="min-h-screen bg-[#0F1828] text-slate-200 flex items-center justify-center text-sm">
        جارٍ التحقق من جلسة بوابة المطور...
      </div>
    );
  }

  if (!authStatus.authenticated) {
    return (
      <DevAuthScreen
        needsInitialSetup={authStatus.needsInitialSetup}
        envConfigured={authStatus.envConfigured}
        envMissingInProduction={authStatus.envMissingInProduction}
        missingEnvVars={authStatus.missingEnvVars}
        totpEnabled={authStatus.totpEnabled}
        masterRecoveryConfigured={authStatus.masterRecoveryConfigured}
        onAuthenticated={(email, envHashHelper) => {
          if (envHashHelper) setEnvHashBanner(envHashHelper);
          setAuthStatus((prev) => ({
            ...prev,
            checked: true,
            authenticated: true,
            email,
            needsInitialSetup: false,
          }));
        }}
      />
    );
  }

  const tabs: Array<{ id: DevTab; label: string; icon: React.ReactNode; badge?: number | string }> = [
    { id: "license", label: "الاشتراكات والإيقاف الطارئ", icon: <Shield className="w-4 h-4" /> },
    { id: "accounts", label: "إدارة حسابات النظام", icon: <Users className="w-4 h-4" /> },
    { id: "ai", label: "مساعد وسيط الذكي", icon: <Bot className="w-4 h-4" /> },
    {
      id: "vault",
      label: "الأمان والخزنة (2FA)",
      icon: <ShieldCheck className="w-4 h-4" />,
      badge: vaultStatus?.isFrozen ? "مجمّد" : vaultStatus && !vaultStatus.vaultReady ? "إعداد" : undefined,
    },
    { id: "system", label: "التحكم والتهيئة والنسخ", icon: <RotateCcw className="w-4 h-4" /> },
    {
      id: "support",
      label: "الدخول المؤقت بموافقة المكتب",
      icon: <KeyRound className="w-4 h-4" />,
      badge: overview?.activeSupportSessions.length || undefined,
    },
    { id: "database", label: "قاعدة البيانات وأوامر SQL", icon: <Database className="w-4 h-4" /> },
    {
      id: "telemetry",
      label: "استكشاف الأخطاء بالسطر",
      icon: <Bug className="w-4 h-4" />,
      badge: overview?.telemetrySummary.unresolvedErrors || undefined,
    },
    { id: "vendor", label: "الوحدات والإشعارات", icon: <Sliders className="w-4 h-4" /> },
  ];

  return (
    <div dir="rtl" className="min-h-screen bg-[#F8FAFC] text-slate-900">
      {/* Executive Top Header */}
      <header className="bg-[#17243A] text-white border-b border-slate-800 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#167D83] flex items-center justify-center text-white shrink-0">
              <Terminal className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight flex items-center gap-2">
                <span>بوابة المطور والتحكم المعزولة</span>
                <span dir="ltr" className="text-[11px] font-mono text-[#D69A36]">
                  /dev-console
                </span>
              </div>
              <div className="text-[11px] text-slate-300">
                النظام المدار: {overview?.officeNameAr || "وسيط التعاون للاستقدام"}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span dir="ltr" className="hidden sm:inline text-xs font-mono text-slate-300">
              {authStatus.email}
            </span>
            <button
              type="button"
              onClick={() => setActiveTab("ai")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                activeTab === "ai"
                  ? "bg-[#167D83] text-white"
                  : "bg-slate-800 hover:bg-slate-700 text-teal-200"
              }`}
              title="فتح مساعد وسيط الذكي بصلاحيات المدير صاحب المكتب"
            >
              <Bot className="w-3.5 h-3.5 shrink-0" />
              <span>مساعد وسيط الذكي</span>
            </button>
            <button
              type="button"
              onClick={() => void loadOverview()}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
              title="تحديث البيانات"
            >
              <RefreshCw className={`w-4 h-4 ${loadingOverview ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="px-3 py-1.5 rounded-lg bg-rose-600/90 hover:bg-rose-600 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>خروج</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs Bar */}
        <div className="bg-[#1E2E47] border-t border-slate-700/60">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 flex items-center gap-1 overflow-x-auto py-2">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap flex items-center gap-2 transition-colors cursor-pointer ${
                    active
                      ? "bg-[#167D83] text-white"
                      : "text-slate-200 hover:bg-white/10"
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                  {tab.badge ? (
                    <span
                      dir="ltr"
                      className="px-1.5 py-0.5 rounded bg-[#D69A36] text-[#17243A] text-[10px] font-mono font-bold tabular-nums"
                    >
                      {tab.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        {toast && (
          <div
            className={`px-4 py-3 rounded-lg border text-xs font-semibold flex items-center justify-between ${
              toast.tone === "error"
                ? "bg-rose-50 border-rose-200 text-rose-800"
                : "bg-emerald-50 border-emerald-200 text-emerald-900"
            }`}
          >
            <span>{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-[11px] underline cursor-pointer"
            >
              إغلاق
            </button>
          </div>
        )}

        {envHashBanner && (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-2">
            <div className="font-bold">توصية أمنية للنشر الإنتاجي (Secrets)</div>
            <p>
              تم حفظ تجزئة كلمة مرور المطور محلياً للمعاينة. قبل النشر الإنتاجي، أضف المتغيرات التالية في لوحة الأسرار (Environment Secrets):
            </p>
            <div className="flex flex-wrap items-center gap-2 bg-white border border-amber-200 rounded-lg p-2.5">
              <code dir="ltr" className="text-[11px] font-mono break-all flex-1 text-left">
                DEV_PORTAL_EMAIL={authStatus.email} | DEV_PORTAL_PASSWORD_HASH={envHashBanner}
              </code>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(
                    `DEV_PORTAL_EMAIL=${authStatus.email}\nDEV_PORTAL_PASSWORD_HASH=${envHashBanner}`
                  );
                  setCopiedEnvHash(true);
                  setTimeout(() => setCopiedEnvHash(false), 1800);
                }}
                className="px-2.5 py-1 rounded bg-[#17243A] text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
              >
                {copiedEnvHash ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedEnvHash ? "تم النسخ" : "نسخ"}</span>
              </button>
              <button
                type="button"
                onClick={() => setEnvHashBanner(null)}
                className="text-[11px] text-amber-900 underline cursor-pointer"
              >
                إخفاء
              </button>
            </div>
          </div>
        )}

        {!overview ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
            جارٍ تحميل بيانات بوابة المطور...
          </div>
        ) : (
          <>
            {activeTab === "license" && (
              <DevLicensePanel
                license={overview.license}
                evaluated={overview.evaluatedLicense}
                onUpdated={loadOverview}
                onNotify={notify}
              />
            )}
            {activeTab === "accounts" && (
              <DevAccountsPanel
                onNotify={notify}
                vaultStatus={vaultStatus}
                onGoToVaultSetup={() => setActiveTab("vault")}
              />
            )}
            {activeTab === "ai" && <DevAiAssistantPanel onNotify={notify} />}
            {activeTab === "vault" && (
              <DevSecurityVaultPanel
                vaultStatus={vaultStatus}
                onRefreshVault={loadVaultStatus}
                onRefreshOverview={loadOverview}
                onNotify={notify}
              />
            )}
            {activeTab === "system" && (
              <DevSystemResetBackupPanel
                vaultStatus={vaultStatus}
                onRefreshVault={loadVaultStatus}
                onRefreshOverview={loadOverview}
                onGoToVaultSetup={() => setActiveTab("vault")}
                onNotify={notify}
              />
            )}
            {activeTab === "support" && (
              <DevSupportAccessPanel
                activeSessions={overview.activeSupportSessions}
                onRefresh={loadOverview}
                onNotify={notify}
              />
            )}
            {activeTab === "database" && (
              <DevDatabasePanel
                dbHealth={overview.dbHealth}
                onRefreshOverview={loadOverview}
                onNotify={notify}
                vaultStatus={vaultStatus}
                onGoToVaultSetup={() => setActiveTab("vault")}
              />
            )}
            {activeTab === "telemetry" && <DevTelemetryPanel onNotify={notify} />}
            {activeTab === "vendor" && (
              <DevVendorControlPanel
                featureFlags={overview.featureFlags}
                broadcasts={overview.broadcasts}
                onUpdated={loadOverview}
                onOpenBackupCenter={() => setActiveTab("system")}
                onNotify={notify}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
