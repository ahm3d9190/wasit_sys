import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  LayoutDashboard,
  Building2,
  Users,
  BriefcaseBusiness,
  ClipboardList,
  GitCompareArrows,
  Video,
  PlaneTakeoff,
  Wallet,
  BarChart3,
  Settings,
  LifeBuoy,
  LogOut,
  Bell,
  Languages,
  X,
  Trash2,
  Keyboard,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Home,
  Wifi,
  WifiOff,
  RefreshCw,
  AlertTriangle,
  CloudUpload,
  Search,
  Filter,
  PanelRightClose,
  PanelRightOpen,
  PanelLeftClose,
  PanelLeftOpen,
  MoreHorizontal,
  Smartphone,
  Eye,
} from "lucide-react";
import { ApiError, apiRequest, clearClientAuthTokens, setAuthTokens, setCsrfToken, subscribeDataMutations } from "./lib/api.ts";
import { startRealtimeSync, stopRealtimeSync } from "./lib/realtimeSync.ts";
import { syncBus } from "./lib/syncBus.ts";
import { useAutoSync } from "./hooks/useAutoSync.ts";
import { useOsPlatform } from "./hooks/useOsPlatform.ts";
import { useOfficeBranding } from "./hooks/useOfficeBranding.ts";
import { usePwaInstall } from "./lib/pwaInstall.ts";
import {
  clearOfflineShellSnapshot,
  getOfflineShellSnapshot,
  putOfflineShellSnapshot,
} from "./lib/offlineDb.ts";
import { SYNC_COMPLETED_EVENT, syncManager, useSyncState } from "./lib/syncManager.ts";
import {
  canAccessSection,
  getDefaultAllowedSection,
  hasActiveNavFilter,
  openWhatsAppStationChat,
  syncUrlWithNavigation,
  type NavigationFilter,
} from "./lib/navFocus.ts";
import { applyAppearanceToDocument, resolveEffectiveAppearance } from "./lib/themeStudio.ts";
import { I18nProvider, localizeRole, SECTION_LABELS, useI18n, type SectionKey } from "./i18n.tsx";
import { Modal, ToastHost, type ToastItem } from "./components/ui.tsx";
import { NavigationSpeedPill } from "./components/NavigationSpeedPill.tsx";
import { useNavigationSpeed } from "./hooks/useNavigationSpeed.ts";
import { WelcomeView } from "./views/WelcomeView.tsx";
import { AuthView, type DemoAccountSummary } from "./views/AuthView.tsx";
import { PublicIntakeView } from "./views/PublicIntakeView.tsx";
import { PublicTrackingView } from "./views/PublicTrackingView.tsx";
import { WasitRobotAvatar } from "./components/ai/WasitRobotAvatar.tsx";
import { SystemLockScreen } from "./components/SystemLockScreen.tsx";
import { installClientSecurityGuard } from "./core/security/clientGuard.ts";
import { installGlobalErrorTrackers } from "./core/telemetry/errorTracker.ts";
import { UserSafeBoundary } from "./core/telemetry/UserSafeBoundary.tsx";
import { NotificationBellDropdown } from "./components/NotificationBellDropdown.tsx";
import { GlobalTooltipLayer } from "./components/ui/GlobalTooltipLayer.tsx";
import type { EntityJumpDetail } from "./components/ui/EntityJumpLink.tsx";
import { WasitBrandLogo } from "./components/ui/WasitBrandLogo.tsx";
import { WasitSectionLoader } from "./components/ui/WasitSectionLoader.tsx";
import { scrollAndFocusTarget } from "./lib/navigationFocus.ts";
import { installVitePreloadErrorHandler, lazyWithRetry } from "./lib/lazyWithRetry.ts";
import { refreshPrintThemeConfigFromServer } from "./lib/printThemeRuntime.ts";
import { SmartGuideProvider } from "./components/guide/SmartGuideProvider.tsx";
import { SmartGuideHeaderTrigger, SmartGuideMobileButton, SpotlightOverlay } from "./components/guide/SpotlightOverlay.tsx";

const SyncCenterDrawer = lazyWithRetry(
  () => import("./components/SyncCenterDrawer.tsx").then((m) => ({ default: m.SyncCenterDrawer })),
  "SyncCenterDrawer"
);
const GlobalSearchModal = lazyWithRetry(
  () => import("./components/GlobalSearchModal.tsx").then((m) => ({ default: m.GlobalSearchModal })),
  "GlobalSearchModal"
);
const DashboardView = lazyWithRetry(
  () => import("./views/DashboardView.tsx").then((m) => ({ default: m.DashboardView })),
  "DashboardView"
);
const OfficeView = lazyWithRetry(
  () => import("./views/OfficeView.tsx").then((m) => ({ default: m.OfficeView })),
  "OfficeView"
);
const CandidatesView = lazyWithRetry(
  () => import("./views/CandidatesView.tsx").then((m) => ({ default: m.CandidatesView })),
  "CandidatesView"
);
const CustomersView = lazyWithRetry(
  () => import("./views/CustomersView.tsx").then((m) => ({ default: m.CustomersView })),
  "CustomersView"
);
const RequestsView = lazyWithRetry(
  () => import("./views/RequestsView.tsx").then((m) => ({ default: m.RequestsView })),
  "RequestsView"
);
const MatchingView = lazyWithRetry(
  () => import("./views/MatchingView.tsx").then((m) => ({ default: m.MatchingView })),
  "MatchingView"
);
const InterviewsView = lazyWithRetry(
  () => import("./views/InterviewsView.tsx").then((m) => ({ default: m.InterviewsView })),
  "InterviewsView"
);
const ProceduresView = lazyWithRetry(
  () => import("./views/ProceduresView.tsx").then((m) => ({ default: m.ProceduresView })),
  "ProceduresView"
);
const FinanceView = lazyWithRetry(
  () => import("./views/FinanceView.tsx").then((m) => ({ default: m.FinanceView })),
  "FinanceView"
);
const ReportsView = lazyWithRetry(
  () => import("./views/ReportsView.tsx").then((m) => ({ default: m.ReportsView })),
  "ReportsView"
);
const SettingsView = lazyWithRetry(
  () => import("./views/SettingsView.tsx").then((m) => ({ default: m.SettingsView })),
  "SettingsView"
);
const SupportView = lazyWithRetry(
  () => import("./views/SupportView.tsx").then((m) => ({ default: m.SupportView })),
  "SupportView"
);
const NotificationsView = lazyWithRetry(
  () => import("./views/NotificationsView.tsx").then((m) => ({ default: m.NotificationsView })),
  "NotificationsView"
);
const RecycleBinView = lazyWithRetry(
  () => import("./views/RecycleBinView.tsx").then((m) => ({ default: m.RecycleBinView })),
  "RecycleBinView"
);
const AiAssistantDrawer = lazyWithRetry(
  () => import("./components/ai/AiAssistantDrawer.tsx").then((m) => ({ default: m.AiAssistantDrawer })),
  "AiAssistantDrawer"
);
const FirstTimeOfficeSetupWizard = lazyWithRetry(
  () =>
    import("./components/FirstTimeOfficeSetupWizard.tsx").then((m) => ({
      default: m.FirstTimeOfficeSetupWizard,
    })),
  "FirstTimeOfficeSetupWizard"
);
const DevConsoleApp = lazyWithRetry(
  () => import("./dev-console/DevConsoleApp.tsx").then((m) => ({ default: m.DevConsoleApp })),
  "DevConsoleApp"
);
import { wasitSoundEngine } from "./core/notifications/soundEngine.ts";
import type {
  AuthCapabilitiesSummary,
  InAppNotification,
  ModuleVisibilityMap,
  NotificationSoundType,
  NotificationSystemSettings,
  OfficeProfile,
  PublicUser,
  RuntimePolicyResponse,
  SupportSessionBannerInfo,
} from "./shared/types.ts";

interface AuthMeResponse {
  authenticated: boolean;
  isOfficeInitialized?: boolean;
  user?: PublicUser;
  sessionToken?: string;
  csrfToken?: string;
  office: OfficeProfile;
  visibility?: ModuleVisibilityMap;
  unreadNotifications?: number;
  demoAccounts?: DemoAccountSummary[];
  runtimePolicy?: RuntimePolicyResponse;
  authCapabilities?: AuthCapabilitiesSummary;
  supportSession?: SupportSessionBannerInfo | null;
}

function isDevConsoleLocation(): boolean {
  if (typeof window === "undefined") return false;
  const pathname = window.location.pathname.replace(/\/+$/, "").toLowerCase();
  const hash = window.location.hash.split("?")[0].replace(/\/+$/, "").toLowerCase();
  const searchParams = new URLSearchParams(window.location.search);
  return (
    pathname === "/dev-console" ||
    pathname.endsWith("/dev-console") ||
    pathname.startsWith("/dev-console/") ||
    hash === "#/dev-console" ||
    hash === "#dev-console" ||
    hash.startsWith("#/dev-console/") ||
    searchParams.has("dev-console") ||
    searchParams.get("route") === "dev-console"
  );
}

interface ShortcutItem {
  combo: string;
  keyMatch: string;
  altRequired: boolean;
  section?: SectionKey;
  action?: "shortcuts" | "ai";
  labelAr: string;
  labelEn: string;
}

const KEYBOARD_SHORTCUTS: ShortcutItem[] = [
  { combo: "Alt + 1", keyMatch: "1", altRequired: true, section: "dashboard", labelAr: "الانتقال إلى الرئيسية", labelEn: "Go to Dashboard" },
  { combo: "Alt + 2", keyMatch: "2", altRequired: true, section: "office", labelAr: "الانتقال إلى إدارة المكتب", labelEn: "Go to Office Management" },
  { combo: "Alt + 3", keyMatch: "3", altRequired: true, section: "candidates", labelAr: "الانتقال إلى المرشحين", labelEn: "Go to Candidates" },
  { combo: "Alt + 4", keyMatch: "4", altRequired: true, section: "customers", labelAr: "الانتقال إلى العملاء", labelEn: "Go to Customers" },
  { combo: "Alt + 5", keyMatch: "5", altRequired: true, section: "requests", labelAr: "الانتقال إلى طلبات الاستقدام", labelEn: "Go to Recruitment Requests" },
  { combo: "Alt + 6", keyMatch: "6", altRequired: true, section: "matching", labelAr: "الانتقال إلى المطابقة والعروض", labelEn: "Go to Matching & Offers" },
  { combo: "Alt + 7", keyMatch: "7", altRequired: true, section: "interviews", labelAr: "الانتقال إلى المقابلات", labelEn: "Go to Interviews" },
  { combo: "Alt + 8", keyMatch: "8", altRequired: true, section: "procedures", labelAr: "الانتقال إلى الإجراءات الخارجية", labelEn: "Go to External Procedures" },
  { combo: "Alt + 9", keyMatch: "9", altRequired: true, section: "finance", labelAr: "الانتقال إلى الحسابات", labelEn: "Go to Finance" },
  { combo: "Alt + 0", keyMatch: "0", altRequired: true, section: "reports", labelAr: "الانتقال إلى التقارير", labelEn: "Go to Reports" },
  { combo: "Alt + N", keyMatch: "n", altRequired: true, section: "notifications", labelAr: "فتح مركز الإشعارات والتذكيرات", labelEn: "Open Notifications & Reminders" },
  { combo: "Alt + S", keyMatch: "s", altRequired: true, section: "settings", labelAr: "الانتقال إلى الإعدادات", labelEn: "Go to Settings" },
  { combo: "Alt + R", keyMatch: "r", altRequired: true, section: "recycleBin", labelAr: "فتح سلة المهملات", labelEn: "Open Recycle Bin" },
  { combo: "Alt + H", keyMatch: "h", altRequired: true, section: "support", labelAr: "فتح المساعدة والدعم", labelEn: "Open Help & Support" },
  { combo: "Ctrl + K / ⌘K", keyMatch: "k", altRequired: false, labelAr: "فتح البحث الذكي الشامل في جميع السجلات والأقسام", labelEn: "Open Global Smart Command Search" },
  { combo: "Alt + A", keyMatch: "a", altRequired: true, action: "ai", labelAr: "فتح / إغلاق مساعد وسيط الذكي", labelEn: "Toggle WASIT AI Assistant" },
  { combo: "Alt + K / ?", keyMatch: "k", altRequired: true, action: "shortcuts", labelAr: "عرض نافذة اختصارات لوحة المفاتيح", labelEn: "Show Keyboard Shortcuts" },
];

function parseInitialPublicRoute(): { mode: "login" | "forgot" | "reset" | "activate" | "intake" | "track"; token?: string } {
  const path = typeof window !== "undefined" ? window.location.pathname : "/";
  if (path.startsWith("/apply/")) {
    const tok = decodeURIComponent(path.slice("/apply/".length).split("/")[0] || "");
    if (tok) return { mode: "intake", token: tok };
  }
  if (path === "/track" || path.startsWith("/track/")) {
    const tok = path.startsWith("/track/") ? decodeURIComponent(path.slice("/track/".length).split("/")[0] || "") : "";
    return { mode: "track", token: tok || undefined };
  }
  if (path.startsWith("/activate/")) {
    const tok = decodeURIComponent(path.slice("/activate/".length).split("/")[0] || "");
    if (tok) return { mode: "activate", token: tok };
  }
  if (path.startsWith("/reset-password/")) {
    const tok = decodeURIComponent(path.slice("/reset-password/".length).split("/")[0] || "");
    if (tok) return { mode: "reset", token: tok };
  }
  if (typeof window !== "undefined") {
    const qs = new URLSearchParams(window.location.search);
    const resetTok = qs.get("resetToken")?.trim();
    if (resetTok) return { mode: "reset", token: resetTok };
  }
  return { mode: "login" };
}

const VALID_SECTION_KEYS = new Set<SectionKey>([
  "dashboard",
  "office",
  "candidates",
  "customers",
  "requests",
  "matching",
  "interviews",
  "procedures",
  "finance",
  "reports",
  "settings",
  "recycleBin",
  "support",
  "notifications",
]);

function resolveSectionFromUrl(): SectionKey | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = new URLSearchParams(window.location.search).get("section")?.trim() || "";
    const normalized = raw === "clients" ? "customers" : raw;
    if (VALID_SECTION_KEYS.has(normalized as SectionKey)) {
      return normalized as SectionKey;
    }
  } catch {
    // ignore URL parse error
  }
  return null;
}

function resolveInitialSection(): SectionKey {
  const fromUrl = resolveSectionFromUrl();
  if (fromUrl) return fromUrl;
  if (typeof window !== "undefined") {
    try {
      const saved = window.sessionStorage.getItem("wasit_active_section");
      if (saved && VALID_SECTION_KEYS.has(saved as SectionKey)) {
        return saved as SectionKey;
      }
    } catch {
      // ignore storage restriction
    }
  }
  return "dashboard";
}

function resolveNavFilterFromUrl(): NavigationFilter | null {
  if (typeof window === "undefined") return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const focusId = params.get("focusId")?.trim() || params.get("highlight")?.trim() || "";
    const q = params.get("q")?.trim() || "";
    const tab = params.get("tab")?.trim() || "";
    const phone = params.get("phone")?.trim() || "";
    const clientId = params.get("clientId")?.trim() || "";
    const entityType = params.get("entityType")?.trim() as "client" | "candidate" | undefined;
    const entityCode = params.get("entityCode")?.trim() || "";
    const contactName = params.get("contactName")?.trim() || "";
    if (!focusId && !q && !tab && !phone && !clientId) return null;
    return {
      ...(focusId ? { highlight: focusId } : {}),
      ...(q ? { q } : {}),
      ...(tab ? { tab } : {}),
      ...(phone ? { phone } : {}),
      ...(clientId ? { clientId } : {}),
      ...(entityType === "client" || entityType === "candidate" ? { entityType } : {}),
      ...(entityCode ? { entityCode } : {}),
      ...(contactName ? { contactName } : {}),
    };
  } catch {
    return null;
  }
}

function AppShell() {
  const { lang, isRtl, toggleLang, t } = useI18n();
  const initialRoute = parseInitialPublicRoute();
  if (initialRoute.mode === "intake" && initialRoute.token) {
    return <PublicIntakeView token={initialRoute.token} />;
  }
  if (initialRoute.mode === "track") {
    return <PublicTrackingView initialToken={initialRoute.token} />;
  }

  const [booting, setBooting] = useState(true);
  const [officeInitialized, setOfficeInitialized] = useState(true);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [office, setOffice] = useState<OfficeProfile | null>(null);
  const [visibility, setVisibility] = useState<ModuleVisibilityMap | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccountSummary[]>([]);
  const [runtimePolicy, setRuntimePolicy] = useState<RuntimePolicyResponse | null>(null);
  const [authCapabilities, setAuthCapabilities] = useState<AuthCapabilitiesSummary | null>(null);
  const [supportSession, setSupportSession] = useState<SupportSessionBannerInfo | null>(null);
  const [supportMinutesLeft, setSupportMinutesLeft] = useState<number>(15);
  const [dismissedBroadcastIds, setDismissedBroadcastIds] = useState<string[]>([]);

  const [authMode, setAuthMode] = useState<"login" | "forgot" | "reset" | "activate">(
    initialRoute.mode === "intake" ? "login" : initialRoute.mode
  );
  const [authToken, setAuthToken] = useState<string | undefined>(initialRoute.token);
  const [forcePublicAuth, setForcePublicAuth] = useState(
    initialRoute.mode === "activate" || initialRoute.mode === "reset"
  );
  const [showWelcome, setShowWelcome] = useState(() => {
    try {
      if (typeof window !== "undefined" && window.sessionStorage.getItem("wasit_skip_welcome_once") === "1") {
        window.sessionStorage.removeItem("wasit_skip_welcome_once");
        return false;
      }
    } catch {
      // ignore storage restriction
    }
    return initialRoute.mode === "login";
  });

  const [activeSection, setActiveSection] = useState<SectionKey>(() => resolveInitialSection());
  const [activeNavFilter, setActiveNavFilter] = useState<NavigationFilter | null>(() =>
    resolveNavFilterFromUrl()
  );
  const [subViewLabel, setSubViewLabel] = useState<string | null>(null);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const shortcutsRef = useRef<HTMLDivElement | null>(null);
  const userMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!shortcutsOpen && !userMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (shortcutsOpen && shortcutsRef.current && !shortcutsRef.current.contains(target)) {
        setShortcutsOpen(false);
      }
      if (userMenuOpen && userMenuRef.current && !userMenuRef.current.contains(target)) {
        setUserMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShortcutsOpen(false);
        setUserMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [shortcutsOpen, userMenuOpen]);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPrefillDraft, setAiPrefillDraft] = useState<{ nonce: number; text: string } | null>(null);
  const [floatingAiHidden, setFloatingAiHidden] = useState<boolean>(() => {
    try {
      if (typeof window === "undefined") return false;
      const stored = window.localStorage.getItem("wasit_floating_bot_hidden");
      if (stored !== null) return stored === "true";
      return window.localStorage.getItem("wasit_ai_floating_hidden_v1") === "true";
    } catch {
      return false;
    }
  });
  const handleFloatingAiHiddenChange = useCallback((hidden: boolean) => {
    setFloatingAiHidden(hidden);
    try {
      window.localStorage.setItem("wasit_floating_bot_hidden", hidden ? "true" : "false");
      window.localStorage.removeItem("wasit_ai_floating_hidden_v1");
    } catch {
      // Ignore storage errors
    }
  }, []);
  useEffect(() => {
    const handleStorageSync = (e: StorageEvent) => {
      if (e.key === "wasit_floating_bot_hidden") {
        setFloatingAiHidden(e.newValue === "true");
      }
    };
    window.addEventListener("storage", handleStorageSync);
    return () => window.removeEventListener("storage", handleStorageSync);
  }, []);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return typeof window !== "undefined" && window.localStorage.getItem("wasit_sidebar_collapsed_v1") === "collapsed";
    } catch {
      return false;
    }
  });
  const [railTooltip, setRailTooltip] = useState<{
    label: string;
    shortcut?: string;
    top: number;
    anchorX: number;
  } | null>(null);
  const toggleSidebarCollapsed = useCallback(() => {
    setRailTooltip(null);
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("wasit_sidebar_collapsed_v1", next ? "collapsed" : "expanded");
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);
  const showRailTooltip = useCallback(
    (el: HTMLElement, label: string, shortcut?: string) => {
      const rect = el.getBoundingClientRect();
      setRailTooltip({
        label,
        shortcut,
        top: rect.top + rect.height / 2,
        anchorX: isRtl ? window.innerWidth - rect.left + 12 : rect.right + 12,
      });
    },
    [isRtl]
  );
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [recentNotifications, setRecentNotifications] = useState<InAppNotification[]>([]);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const pollBootstrappedRef = useRef(false);
  const [syncDrawerOpen, setSyncDrawerOpen] = useState(false);
  const [syncRefreshSeq, setSyncRefreshSeq] = useState(0);
  const [recheckingNet, setRecheckingNet] = useState(false);
  const syncState = useSyncState();
  const isOffline = syncState.isOffline;
  const isBoundaryAdmin = Boolean(
    user && (user.isOfficeOwner || user.roles?.includes("General Manager"))
  );
  const { isMac, isMobile, formatShortcut } = useOsPlatform();
  const branding = useOfficeBranding(office);
  const pwa = usePwaInstall();
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  // Preserve user-entered agency name verbatim across AR/EN language changes
  const officeDisplayName = branding.nameAr || branding.nameEn || "وسيط التعاون للاستقدام";

  const toastTimersRef = useRef<Map<string, number>>(new Map());
  const lastNetworkErrorToastAtRef = useRef<number>(0);
  const lastSameToastRef = useRef<{ key: string; at: number } | null>(null);

  const addToast = useCallback(
    (
      tone: "success" | "error" | "info",
      message: string,
      options?: { id?: string; durationMs?: number; target?: EntityJumpDetail }
    ) => {
      const normalizedTone =
        tone === "error" &&
        (message.includes("تم حفظ العملية محلياً") || message.includes("Saved offline"))
          ? "info"
          : tone;

      const isNetworkOutageMsg =
        message.includes("تعذر الاتصال بالخادم") ||
        message.includes("Unable to reach the server") ||
        message.includes("انتهت مهلة الاتصال بالخادم") ||
        message.includes("Request timed out") ||
        message.includes("انقطع الاتصال بالشبكة") ||
        message.includes("Network offline") ||
        message.includes("Server is still unreachable");

      const isNetworkRestoredMsg =
        normalizedTone === "success" &&
        (options?.id === "network-status" ||
          message.includes("تمت استعادة الاتصال") ||
          message.includes("Server connection restored"));

      const now = Date.now();
      if (isNetworkRestoredMsg) {
        lastNetworkErrorToastAtRef.current = 0;
      }

      if (isNetworkOutageMsg) {
        if (now - lastNetworkErrorToastAtRef.current < 30_000) {
          return;
        }
        lastNetworkErrorToastAtRef.current = now;
      } else if (!options?.id) {
        const dedupKey = `${normalizedTone}:${message}`;
        if (
          lastSameToastRef.current &&
          lastSameToastRef.current.key === dedupKey &&
          now - lastSameToastRef.current.at < 3500
        ) {
          return;
        }
        lastSameToastRef.current = { key: dedupKey, at: now };
      }

      const id = isNetworkOutageMsg
        ? "network-status"
        : options?.id || `${now}-${Math.random().toString(36).slice(2, 7)}`;
      const existingTimer = toastTimersRef.current.get(id);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        toastTimersRef.current.delete(id);
      }
      setToasts((prev) => [
        ...prev.filter((x) => x.id !== id).slice(-3),
        { id, tone: normalizedTone, message, target: options?.target },
      ]);
      const duration = options?.durationMs ?? (id === "network-status" ? 4000 : 5200);
      const timer = window.setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((x) => x.id !== id));
      }, duration);
      toastTimersRef.current.set(id, timer);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    const existingTimer = toastTimersRef.current.get(id);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((x) => x.id !== id));
  }, []);

  const navSpeed = useNavigationSpeed(activeSection);
  const { markNavigationStart } = navSpeed;

  const navigateSection = useCallback(
    (section: SectionKey, filter?: NavigationFilter) => {
      if (visibility && !canAccessSection(visibility, section)) {
        addToast(
          "error",
          t("ليس لديك صلاحية للوصول إلى هذا القسم", "You do not have permission to access this section")
        );
        const fallback = getDefaultAllowedSection(visibility);
        setActiveSection(fallback);
        setActiveNavFilter(null);
        setSubViewLabel(null);
        syncUrlWithNavigation(fallback, null);
        return;
      }
      markNavigationStart(section);
      const nextFilter = filter && (hasActiveNavFilter(filter) || filter.action) ? filter : null;
      setActiveSection(section);
      setActiveNavFilter(nextFilter);
      setSubViewLabel(null);
      try {
        window.sessionStorage.setItem("wasit_active_section", section);
      } catch {
        // ignore storage restriction
      }
      syncUrlWithNavigation(section, hasActiveNavFilter(nextFilter) ? nextFilter : null);
      if (typeof window !== "undefined" && !hasActiveNavFilter(nextFilter)) {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    },
    [markNavigationStart, visibility, addToast, t]
  );

  useEffect(() => {
    const target = activeNavFilter?.highlight || activeNavFilter?.q;
    if (!target) return;
    return scrollAndFocusTarget(target);
  }, [activeSection, activeNavFilter]);

  // Persist activeSection in sessionStorage & support browser Back/Forward (popstate)
  useEffect(() => {
    try {
      window.sessionStorage.setItem("wasit_active_section", activeSection);
    } catch {
      // ignore storage restriction
    }
  }, [activeSection]);

  // Enforce RBAC section guard whenever visibility loads or activeSection/URL changes
  useEffect(() => {
    if (!visibility) return;
    if (!canAccessSection(visibility, activeSection)) {
      const fallback = getDefaultAllowedSection(visibility);
      setActiveSection(fallback);
      setActiveNavFilter(null);
      setSubViewLabel(null);
      syncUrlWithNavigation(fallback, null);
      addToast(
        "error",
        t("ليس لديك صلاحية للوصول إلى هذا القسم", "You do not have permission to access this section")
      );
    }
  }, [visibility, activeSection, addToast, t]);

  useEffect(() => {
    const onPopState = () => {
      const next = resolveSectionFromUrl() || "dashboard";
      if (visibility && !canAccessSection(visibility, next)) {
        const fallback = getDefaultAllowedSection(visibility);
        setActiveSection(fallback);
        setActiveNavFilter(null);
        syncUrlWithNavigation(fallback, null);
        addToast(
          "error",
          t("ليس لديك صلاحية للوصول إلى هذا القسم", "You do not have permission to access this section")
        );
        return;
      }
      setActiveSection(next);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [visibility, addToast, t]);

  // Handle Service Worker Web Push click navigation & subscription rotation
  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; url?: string } | null;
      if (!data?.type) return;
      if (data.type === "WASIT_PUSH_RESUBSCRIBE") {
        void import("./lib/webPushClient.ts").then((m) => m.resyncGrantedPushSubscriptionSilently());
        return;
      }
      if (data.type === "WASIT_PUSH_NAVIGATE" && typeof data.url === "string") {
        try {
          const parsed = new URL(data.url, window.location.origin);
          if (parsed.origin !== window.location.origin) return;
          const nextUrl = `${parsed.pathname}${parsed.search}${parsed.hash}`;
          window.history.pushState(null, "", nextUrl);
          const next = resolveSectionFromUrl() || "notifications";
          if (visibility && !canAccessSection(visibility, next)) {
            return;
          }
          setActiveSection(next);
          const highlight = parsed.searchParams.get("highlight");
          const tabParam = parsed.searchParams.get("tab");
          setActiveNavFilter(
            highlight || tabParam
              ? {
                  highlight: highlight || undefined,
                  tab: tabParam || undefined,
                }
              : null
          );
        } catch {
          // ignore malformed push URLs
        }
      }
    };
    navigator.serviceWorker.addEventListener("message", onSwMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onSwMessage);
  }, [visibility]);

  useEffect(() => {
    if (!activeNavFilter?.highlight) return;
    const timer = window.setTimeout(() => {
      const el = document.querySelector<HTMLElement>('[data-highlight-target="true"]');
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 260);
    return () => window.clearTimeout(timer);
  }, [activeSection, activeNavFilter?.highlight]);

  const authRequestSeqRef = useRef(0);
  const lastAuthenticatedAtRef = useRef(0);

  const fetchAuthMe = useCallback(async (options?: { nonDestructive?: boolean }) => {
    const reqSeq = ++authRequestSeqRef.current;
    try {
      const res = await apiRequest<AuthMeResponse>("/auth/me", { skipOfflineCache: true });
      // Ignore stale responses superseded by a newer login, logout, or auth check
      if (reqSeq !== authRequestSeqRef.current) return;

      setOfficeInitialized(res.isOfficeInitialized !== false);
      setOffice(res.office);
      setDemoAccounts(res.demoAccounts || []);
      if (res.runtimePolicy) {
        setRuntimePolicy(res.runtimePolicy);
      }
      if (res.authCapabilities) {
        setAuthCapabilities(res.authCapabilities);
      }
      setSupportSession(res.supportSession || null);
      if (res.authenticated && res.user && res.visibility) {
        setUser(res.user);
        setVisibility(res.visibility);
        if (res.sessionToken) {
          setAuthTokens(res.sessionToken, res.csrfToken || null);
        } else {
          setCsrfToken(res.csrfToken || null);
        }
        setUnreadCount(res.unreadNotifications || 0);
        void putOfflineShellSnapshot({
          userId: res.user.id,
          user: res.user,
          office: res.office,
          visibility: res.visibility,
          unreadNotifications: res.unreadNotifications || 0,
        });
        if (typeof window !== "undefined") {
          try {
            window.sessionStorage.setItem("wasit_active_user_name", res.user.fullName);
            window.localStorage.removeItem("wasit_active_user_name");
          } catch {
            // ignore storage restriction
          }
        }
        void syncManager.setActiveUser(res.user.id);
        void refreshPrintThemeConfigFromServer();
      } else {
        const justSignedIn = Date.now() - lastAuthenticatedAtRef.current < 3500;
        if (options?.nonDestructive || justSignedIn) {
          return;
        }
        setUser(null);
        setVisibility(null);
        clearClientAuthTokens();
        if (typeof window !== "undefined") {
          try {
            window.sessionStorage.removeItem("wasit_active_user_name");
            window.localStorage.removeItem("wasit_active_user_name");
          } catch {
            // ignore storage restriction
          }
        }
        setUnreadCount(0);
        void clearOfflineShellSnapshot();
        void syncManager.setActiveUser(null);
      }
    } catch (err) {
      if (reqSeq !== authRequestSeqRef.current) return;
      const isTransientFailure =
        (typeof navigator !== "undefined" && !navigator.onLine) ||
        (err instanceof ApiError && (err.status === 0 || err.status === 408 || err.status >= 500));

      if (isTransientFailure) {
        const snap = await getOfflineShellSnapshot();
        if (reqSeq !== authRequestSeqRef.current) return;
        if (snap && snap.user && snap.visibility && snap.office) {
          setUser((prev) => prev || (snap.user as PublicUser));
          setOffice((prev) => prev || (snap.office as OfficeProfile));
          setVisibility((prev) => prev || (snap.visibility as ModuleVisibilityMap));
          setUnreadCount((prev) => prev || snap.unreadNotifications || 0);
          if (typeof navigator !== "undefined" && !navigator.onLine) {
            syncManager.setNetworkStatus("offline");
          }
          void syncManager.setActiveUser(snap.userId);
        }
        // Preserve tokens and existing authenticated session across cold-start / transient retries
        return;
      }

      if (options?.nonDestructive || Date.now() - lastAuthenticatedAtRef.current < 3500) {
        return;
      }

      clearClientAuthTokens();
      setUser(null);
      setVisibility(null);
      void syncManager.setActiveUser(null);
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    void fetchAuthMe();
  }, [fetchAuthMe]);

  useEffect(() => {
    applyAppearanceToDocument(resolveEffectiveAppearance(office, user));
  }, [office, user]);

  useEffect(() => {
    syncManager.configure({
      onToast: (ev) =>
        addToast(ev.tone, lang === "ar" ? ev.messageAr : ev.messageEn, {
          id: ev.id,
          durationMs: ev.durationMs,
        }),
      onSessionExpired: () => {
        if (Date.now() - lastAuthenticatedAtRef.current < 3500) return;
        void fetchAuthMe();
      },
    });
  }, [addToast, fetchAuthMe, lang]);

  // Network & Server Connectivity Listener + Automatic Reconnect Sync
  const checkServerConnectivity = useCallback(
    async (manual = false) => {
      if (manual) setRecheckingNet(true);
      try {
        const reachable = await syncManager.checkConnectivityAndSync(manual);
        if (!reachable && manual) {
          addToast(
            "info",
            t(
              "تعذر الاتصال بالخادم حالياً — يمكنك مواصلة العمل محلياً وستُحفظ التعديلات في قائمة المزامنة",
              "Server is still unreachable — you can keep working locally and actions will queue for sync"
            ),
            { id: "network-status", durationMs: 4000 }
          );
        }
      } finally {
        if (manual) setRecheckingNet(false);
      }
    },
    [addToast, t]
  );

  useEffect(() => {
    const stopNetworkMonitor = syncManager.startNetworkMonitor({
      onOfflineTransition: () => {
        addToast(
          "info",
          t(
            "انقطع الاتصال بالشبكة — يمكنك متابعة العمل وسيتم حفظ التعديلات محلياً ومزامنتها تلقائياً",
            "Network offline — you can continue working; changes will queue locally and sync automatically"
          ),
          { id: "network-status", durationMs: 4000 }
        );
      },
    });
    const handleSyncCompleted = () => {
      syncBus.emit({ scope: "all", endpoint: "/sync/completed" });
    };
    window.addEventListener(SYNC_COMPLETED_EVENT, handleSyncCompleted);
    const unsubscribeMutations = subscribeDataMutations((detail) => {
      void pollLiveNotifications();
      const p = detail.path;
      if (
        p.startsWith("/office") ||
        p.startsWith("/employees") ||
        p.startsWith("/roles") ||
        p.startsWith("/settings") ||
        p.startsWith("/account")
      ) {
        void fetchAuthMe();
      }
    });
    return () => {
      stopNetworkMonitor();
      window.removeEventListener(SYNC_COMPLETED_EVENT, handleSyncCompleted);
      unsubscribeMutations();
    };
  }, [addToast, t]);

  // Initialize Web Audio Auto-Unlock once on mount
  useEffect(() => {
    return wasitSoundEngine.initAutoUnlock();
  }, []);

  // Global JS Guard: block accidental text selection & Ctrl+C / Copy outside editable form fields
  useEffect(() => {
    const isEditableTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof Element)) return false;
      return Boolean(
        target.closest('input, textarea, [contenteditable="true"], [contenteditable=""]')
      );
    };
    const onSelectStart = (e: Event) => {
      if (!isEditableTarget(e.target)) {
        e.preventDefault();
      }
    };
    const onCopy = (e: ClipboardEvent) => {
      if (!isEditableTarget(e.target)) {
        e.preventDefault();
      }
    };
    document.addEventListener("selectstart", onSelectStart, true);
    document.addEventListener("copy", onCopy, true);
    return () => {
      document.removeEventListener("selectstart", onSelectStart, true);
      document.removeEventListener("copy", onCopy, true);
    };
  }, []);

  // Global WhatsApp Station Router + Toast Bridge (unifies all WhatsApp buttons across WASIT)
  useEffect(() => {
    const onOpenWa = (e: Event) => {
      const detail = (e as CustomEvent<{
        phone?: string;
        name?: string;
        entityType?: "client" | "candidate";
        entityId?: string;
        entityCode?: string;
        prefillText?: string;
        missingPhoneCompose?: boolean;
      }>).detail;
      if (!detail?.phone && !detail?.missingPhoneCompose) return;
      navigateSection("interviews", {
        tab: "whatsapp",
        ...(detail.phone ? { phone: detail.phone } : {}),
        ...(detail.entityId ? { clientId: detail.entityId } : {}),
        entityType: detail.entityType || "client",
        ...(detail.entityCode ? { entityCode: detail.entityCode } : {}),
        ...(detail.name ? { contactName: detail.name } : {}),
        ...(detail.prefillText ? { q: detail.prefillText } : {}),
        labelAr: detail.name ? `محادثة واتساب: ${detail.name}` : "محطة واتساب الفورية",
        labelEn: detail.name ? `WhatsApp Chat: ${detail.name}` : "Live WhatsApp Station",
      });
    };
    const onCustomToast = (e: Event) => {
      const d = (e as CustomEvent<{ tone?: "success" | "error" | "info"; message?: string }>).detail;
      if (d?.message) addToast(d.tone || "info", d.message);
    };
    const onJumpEntity = (e: Event) => {
      const detail = (e as CustomEvent<EntityJumpDetail>).detail;
      if (!detail?.entityId) return;
      const id = detail.entityId;
      const label = detail.label || detail.subLabel || id;
      let section: SectionKey = "dashboard";
      let tab: string | undefined;
      let focusKey = id;

      switch (detail.entityType) {
        case "client":
          section = "customers";
          focusKey = id.startsWith("client:") ? id : `client:${id}`;
          break;
        case "candidate":
          section = "candidates";
          focusKey = id.startsWith("candidate:") ? id : `candidate:${id}`;
          break;
        case "request":
          section = "requests";
          focusKey = id.startsWith("request:") ? id : `request:${id}`;
          break;
        case "invoice":
          section = "finance";
          tab = "invoices";
          focusKey = id.startsWith("invoice:") ? id : `invoice:${id}`;
          break;
        case "quote":
          section = "finance";
          tab = "quotes";
          focusKey = id.startsWith("quote:") ? id : `quote:${id}`;
          break;
        case "payment":
          section = "finance";
          tab = "payments";
          focusKey = id.startsWith("finance:") ? id : `finance:${id}`;
          break;
        case "expense":
          section = "finance";
          tab = "expenses";
          focusKey = id.startsWith("finance:") ? id : `finance:${id}`;
          break;
        case "procedure":
          section = "procedures";
          focusKey = id.startsWith("procedure:") ? id : `procedure:${id}`;
          break;
        case "interview":
          section = "interviews";
          focusKey = id.startsWith("interview:") ? id : `interview:${id}`;
          break;
        case "employee":
          section = "office";
          tab = "employees";
          focusKey = id.startsWith("employee:") ? id : `employee:${id}`;
          break;
      }

      if (visibility && !canAccessSection(visibility, section)) {
        addToast(
          "error",
          t("ليس لديك صلاحية للوصول إلى هذا القسم", "You do not have permission to access this section")
        );
        return;
      }

      navigateSection(section, {
        ...(tab ? { tab } : {}),
        highlight: focusKey,
        labelAr: `التركيز على: ${label}`,
        labelEn: `Focus: ${label}`,
      });
      scrollAndFocusTarget(focusKey);
    };
    const onWaLinkClick = (e: MouseEvent) => {
      const anchor = (e.target as Element | null)?.closest?.(
        'a[href*="wa.me"], a[href*="api.whatsapp.com"]'
      ) as HTMLAnchorElement | null;
      if (!anchor) return;
      e.preventDefault();
      e.stopPropagation();
      try {
        const u = new URL(anchor.href);
        const phone = u.pathname.replace(/\D/g, "") || u.searchParams.get("phone") || "";
        const text = u.searchParams.get("text") || "";
        openWhatsAppStationChat({
          phone,
          prefillText: text || undefined,
          onToast: addToast,
        });
      } catch {
        addToast("info", "لا يوجد رقم جوال مسجل لهذا السجل");
      }
    };
    window.addEventListener("wasit:open-whatsapp-chat", onOpenWa);
    window.addEventListener("wasit:toast", onCustomToast);
    window.addEventListener("wasit:jump-entity", onJumpEntity);
    document.addEventListener("click", onWaLinkClick, true);
    return () => {
      window.removeEventListener("wasit:open-whatsapp-chat", onOpenWa);
      window.removeEventListener("wasit:toast", onCustomToast);
      window.removeEventListener("wasit:jump-entity", onJumpEntity);
      document.removeEventListener("click", onWaLinkClick, true);
    };
  }, [navigateSection, addToast]);

  // Global 30-second Notification & Due Manual Reminder Poller with Real-Time Audio Chime
  const pollLiveNotifications = useCallback(async () => {
    if (!user || forcePublicAuth || isOffline) return;
    try {
      const res = await apiRequest<{
        unreadCount: number;
        dueTriggeredCount?: number;
        recentNotifications: InAppNotification[];
        unreadNotifications?: Array<{
          id: string;
          soundType?: NotificationSoundType;
          priority: string;
          titleAr: string;
          bodyAr: string;
          category: string;
        }>;
        notificationSettings?: NotificationSystemSettings;
      }>("/notifications/poll", { skipOfflineCache: true });

      if (res.notificationSettings) {
        wasitSoundEngine.applyOfficePolicy(res.notificationSettings);
      }
      setUnreadCount(res.unreadCount || 0);
      setRecentNotifications(res.recentNotifications || []);

      const unreadList = res.unreadNotifications || [];
      if (!pollBootstrappedRef.current) {
        pollBootstrappedRef.current = true;
        seenNotifIdsRef.current = new Set(unreadList.map((n) => n.id));
        return;
      }

      const newlyArrived = unreadList.filter((n) => !seenNotifIdsRef.current.has(n.id));
      for (const n of unreadList) {
        seenNotifIdsRef.current.add(n.id);
      }

      if (newlyArrived.length > 0) {
        // Pick highest-urgency chime among newly arrived alerts
        let chimeType: NotificationSoundType = "standard";
        if (
          newlyArrived.some(
            (n) =>
              n.soundType === "urgent" ||
              n.priority === "URGENT" ||
              n.priority === "HIGH" ||
              n.category === "DELAY_ALERT"
          )
        ) {
          chimeType = "urgent";
        } else if (
          newlyArrived.some((n) => n.soundType === "reminder" || n.category === "REMINDER")
        ) {
          chimeType = "reminder";
        }
        wasitSoundEngine.playChime(chimeType);
        const latestAlert = newlyArrived[0];
        if (latestAlert) {
          addToast(
            chimeType === "urgent" ? "error" : "info",
            latestAlert.bodyAr || latestAlert.titleAr
          );
        }
        window.dispatchEvent(new Event("wasit:notifications-updated"));
      }
    } catch {
      // ignore transient network errors during background poll
    }
  }, [user, forcePublicAuth, isOffline, addToast]);

  useEffect(() => {
    if (!user || forcePublicAuth) {
      pollBootstrappedRef.current = false;
      seenNotifIdsRef.current.clear();
      setRecentNotifications([]);
      return;
    }
    void pollLiveNotifications();
    const timer = window.setInterval(() => {
      void pollLiveNotifications();
    }, 30_000);
    const unsubSync = syncBus.subscribe((event) => {
      if (
        event.fromServer &&
        (event.scope === "candidates" ||
          event.scope === "requests" ||
          event.scope === "notifications" ||
          event.scope === "procedures" ||
          event.scope === "all")
      ) {
        void pollLiveNotifications();
      }
    });
    return () => {
      window.clearInterval(timer);
      unsubSync();
    };
  }, [user, forcePublicAuth, pollLiveNotifications]);

  // Global Keyboard Shortcut Manager
  useEffect(() => {
    if (!user || !visibility || forcePublicAuth) return;

    const isSectionVisible = (section: SectionKey): boolean => {
      if (section === "notifications") return true;
      if (section === "recycleBin") return visibility.recycleBin ?? true;
      return Boolean(visibility[section]);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      // Ctrl+K / Cmd+K opens Global Smart Command Search even while focused in an input
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key.toLowerCase() === "k" || e.code === "KeyK")) {
        e.preventDefault();
        setGlobalSearchOpen((prev) => !prev);
        return;
      }

      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (e.key === "Escape" && shortcutsOpen) {
        setShortcutsOpen(false);
        return;
      }

      if (isEditable) return;

      // "?" opens shortcuts modal
      if (e.key === "?" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const keyLower = e.key.toLowerCase();
        // Also support physical digit/letter codes for Arabic keyboard layouts
        const codeDigit = e.code.startsWith("Digit") ? e.code.slice(5) : "";
        const codeKey = e.code.startsWith("Key") ? e.code.slice(3).toLowerCase() : "";
        const matched = KEYBOARD_SHORTCUTS.find(
          (s) =>
            s.altRequired &&
            (s.keyMatch === keyLower || s.keyMatch === codeDigit || s.keyMatch === codeKey)
        );
        if (!matched) return;
        e.preventDefault();
        if (matched.action === "shortcuts") {
          setShortcutsOpen((prev) => !prev);
          return;
        }
        if (matched.action === "ai") {
          setAiOpen((prev) => !prev);
          return;
        }
        if (matched.section) {
          if (isSectionVisible(matched.section)) {
            navigateSection(matched.section);
          } else {
            addToast(
              "info",
              t("لا تملك صلاحية الوصول إلى هذا القسم", "You do not have access to this section")
            );
          }
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [user, visibility, forcePublicAuth, shortcutsOpen, navigateSection, addToast, t]);

  const handleLogout = useCallback(async () => {
    authRequestSeqRef.current += 1;
    lastAuthenticatedAtRef.current = 0;
    stopRealtimeSync();
    const currentUserId = user?.id ?? null;
    try {
      await apiRequest("/auth/logout", { method: "POST", skipOfflineQueue: true });
    } catch {
      // ignore if already expired
    }
    await syncManager.handleLogoutCleanup(currentUserId);
    setUser(null);
    setVisibility(null);
    clearClientAuthTokens();
    setActiveSection("dashboard");
    try {
      window.sessionStorage.removeItem("wasit_active_section");
    } catch {
      // ignore
    }
    setSubViewLabel(null);
    setAuthMode("login");
    setShowWelcome(false);
    setForcePublicAuth(false);
    window.history.replaceState({}, "", "/");
    addToast("info", t("تم تسجيل الخروج بنجاح", "Signed out successfully"));
  }, [user?.id, addToast, t]);

  // Keep Top Header Notification Bell counter live silently via useAutoSync
  useAutoSync(
    () => {
      void pollLiveNotifications();
    },
    ["all"],
    { enabled: Boolean(user?.id && !forcePublicAuth) }
  );

  // Client-side inactivity watcher synced with user's Auto-Logout Idle Timeout setting
  useEffect(() => {
    if (user?.id) {
      startRealtimeSync();
      return () => stopRealtimeSync();
    } else {
      stopRealtimeSync();
      return undefined;
    }
  }, [user?.id]);

  useEffect(() => {
    if (!user || forcePublicAuth) return;
    const mins = user.idleTimeoutMinutes ?? 30;
    if (!mins || mins <= 0) return;

    const timeoutMs = mins * 60_000;
    let lastActivity = Date.now();
    const bump = () => {
      lastActivity = Date.now();
    };
    const events: Array<keyof WindowEventMap> = ["mousemove", "keydown", "mousedown", "touchstart", "scroll"];
    for (const ev of events) {
      window.addEventListener(ev, bump, { passive: true });
    }
    const timer = window.setInterval(() => {
      if (Date.now() - lastActivity >= timeoutMs) {
        void handleLogout();
      }
    }, 30_000);

    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, bump);
      }
      window.clearInterval(timer);
    };
  }, [user, forcePublicAuth, handleLogout]);

  const handleOpenActivationLink = (token: string) => {
    setAuthToken(token);
    setAuthMode("activate");
    setForcePublicAuth(true);
    window.history.pushState({}, "", `/activate/${encodeURIComponent(token)}`);
  };

  // Global silent error tracker + anti-inspection guard (right-click & DevTools lock)
  useEffect(() => {
    const uninstallTelemetry = installGlobalErrorTrackers();
    const onLicenseLocked = () => {
      void fetchAuthMe();
    };
    window.addEventListener("wasit:license-locked", onLicenseLocked);
    return () => {
      uninstallTelemetry();
      window.removeEventListener("wasit:license-locked", onLicenseLocked);
    };
  }, [fetchAuthMe]);

  useEffect(() => {
    const uninstallGuard = installClientSecurityGuard({
      isEnabled: () => runtimePolicy?.devToolsLockEnabled !== false,
      onBlocked: (msg) => addToast("info", msg),
    });
    return uninstallGuard;
  }, [runtimePolicy?.devToolsLockEnabled, addToast]);

  // Live 15-minute countdown for consent-based temporary support sessions
  useEffect(() => {
    if (!supportSession?.active || !supportSession.expiresAt) return;
    const updateRemaining = () => {
      const diffMs = new Date(supportSession.expiresAt).getTime() - Date.now();
      if (diffMs <= 0) {
        setSupportMinutesLeft(0);
        void fetchAuthMe();
      } else {
        setSupportMinutesLeft(Math.max(1, Math.ceil(diffMs / 60_000)));
      }
    };
    updateRemaining();
    const timer = window.setInterval(updateRemaining, 15_000);
    return () => window.clearInterval(timer);
  }, [supportSession, fetchAuthMe]);

  const handleEndSupportSession = useCallback(async () => {
    try {
      await apiRequest("/account/support-access/revoke", { method: "POST" });
    } catch {
      // ignore and refresh session state
    }
    setSupportSession(null);
    await fetchAuthMe();
  }, [fetchAuthMe]);

  if (booting) {
    return (
      <div className="min-h-dvh bg-[#F2F5F8] flex flex-col items-center justify-center gap-3 text-sm text-slate-600">
        <img src="/brand/wasit/wasit-logo-light.png" alt={officeDisplayName} className="h-16 w-auto object-contain" />
        <span>{t("جارٍ تهيئة النظام...", "Initializing system...")}</span>
      </div>
    );
  }

  if (runtimePolicy?.locked && !isDevConsoleLocation()) {
    return (
      <>
        <SystemLockScreen
          policy={runtimePolicy}
          onUnlocked={(nextPolicy) => {
            setRuntimePolicy(nextPolicy);
            void fetchAuthMe();
          }}
          onOpenDevConsole={() => {
            window.dispatchEvent(new CustomEvent("wasit:open-dev-console"));
          }}
        />
        <ToastHost toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  if (!officeInitialized) {
    return (
      <>
      <UserSafeBoundary
        scope="app"
        sectionLabel="office-setup"
        isOffline={isOffline}
        isAdmin={isBoundaryAdmin}
      >
        <Suspense
          fallback={
            <WasitSectionLoader sectionLabel="setup" isAr={lang === "ar"} fullScreen />
          }
        >
          <FirstTimeOfficeSetupWizard
            onCompleted={(payload) => {
              authRequestSeqRef.current += 1;
              lastAuthenticatedAtRef.current = Date.now();
              setAuthTokens(payload.sessionToken || null, payload.csrfToken);
              setOfficeInitialized(true);
              setUser(payload.user);
              setOffice(payload.office);
              setVisibility(payload.visibility);
              setForcePublicAuth(false);
              setShowWelcome(false);
              setActiveSection("dashboard");
    try {
      window.sessionStorage.removeItem("wasit_active_section");
    } catch {
      // ignore
    }
              setSubViewLabel(null);
              void syncManager.setActiveUser(payload.user.id);
              void putOfflineShellSnapshot({
                userId: payload.user.id,
                user: payload.user,
                office: payload.office,
                visibility: payload.visibility,
                unreadNotifications: 0,
              });
              window.history.replaceState({}, "", "/");
              addToast(
                "success",
                t("تمت تهيئة المكتب وحفظ مفتاح الاسترداد بنجاح", "Office initialized successfully")
              );
              void fetchAuthMe({ nonDestructive: true });
            }}
          />
        </Suspense>
      </UserSafeBoundary>
        <ToastHost toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  if (!user || !visibility || forcePublicAuth) {
    if (showWelcome && !forcePublicAuth && authMode === "login") {
      return (
        <>
          <WelcomeView office={office} onEnterSystem={() => setShowWelcome(false)} />
          <ToastHost toasts={toasts} onDismiss={dismissToast} />
        </>
      );
    }
    return (
      <>
        <UserSafeBoundary
          scope="app"
          sectionLabel={`auth-${authMode}`}
          resetKey={authMode}
          isOffline={isOffline}
          isAdmin={false}
        >
          <AuthView
            mode={authMode}
            token={authToken}
            office={office}
          demoAccounts={demoAccounts}
          authCapabilities={authCapabilities}
          onShowWelcome={() => setShowWelcome(true)}
          onNavigateAuthMode={(m, tok) => {
            setAuthMode(m);
            setAuthToken(tok);
            setForcePublicAuth(m === "activate" || m === "reset");
            if (m === "login") window.history.replaceState({}, "", "/");
          }}
          onAuthenticated={(payload) => {
            authRequestSeqRef.current += 1;
            lastAuthenticatedAtRef.current = Date.now();
            setAuthTokens(payload.sessionToken || null, payload.csrfToken);
            setUser(payload.user);
            setOffice(payload.office);
            setVisibility(payload.visibility);
            if (typeof payload.unreadNotifications === "number") {
              setUnreadCount(payload.unreadNotifications);
            }
            if (payload.runtimePolicy) {
              setRuntimePolicy(payload.runtimePolicy);
            }
            setForcePublicAuth(false);
            setShowWelcome(false);
            setActiveSection("dashboard");
    try {
      window.sessionStorage.removeItem("wasit_active_section");
    } catch {
      // ignore
    }
            setSubViewLabel(null);
            void syncManager.setActiveUser(payload.user.id);
            void putOfflineShellSnapshot({
              userId: payload.user.id,
              user: payload.user,
              office: payload.office,
              visibility: payload.visibility,
              unreadNotifications: payload.unreadNotifications || 0,
            });
            window.history.replaceState({}, "", "/");
            void fetchAuthMe({ nonDestructive: true });
          }}
        />
        </UserSafeBoundary>
        <ToastHost toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const navItems: Array<{
    key: SectionKey;
    icon: React.ComponentType<{ className?: string }>;
    visible: boolean;
    shortcutHint?: string;
  }> = [
    { key: "dashboard", icon: LayoutDashboard, visible: visibility.dashboard, shortcutHint: formatShortcut(1) },
    { key: "candidates", icon: Users, visible: visibility.candidates, shortcutHint: formatShortcut(3) },
    { key: "customers", icon: BriefcaseBusiness, visible: visibility.customers, shortcutHint: formatShortcut(4) },
    { key: "requests", icon: ClipboardList, visible: visibility.requests, shortcutHint: formatShortcut(5) },
    { key: "matching", icon: GitCompareArrows, visible: visibility.matching, shortcutHint: formatShortcut(6) },
    { key: "interviews", icon: Video, visible: visibility.interviews, shortcutHint: formatShortcut(7) },
    { key: "procedures", icon: PlaneTakeoff, visible: visibility.procedures, shortcutHint: formatShortcut(8) },
    { key: "finance", icon: Wallet, visible: visibility.finance, shortcutHint: formatShortcut(9) },
    { key: "reports", icon: BarChart3, visible: visibility.reports, shortcutHint: formatShortcut(0) },
    { key: "settings", icon: Settings, visible: visibility.settings, shortcutHint: isMobile ? "" : isMac ? "⌥S" : "Alt+S" },
    { key: "recycleBin", icon: Trash2, visible: visibility.recycleBin ?? true, shortcutHint: isMobile ? "" : isMac ? "⌥R" : "Alt+R" },
    { key: "support", icon: LifeBuoy, visible: visibility.support, shortcutHint: isMobile ? "" : isMac ? "⌥H" : "Alt+H" },
  ];

  const userRoleLabel = user.isOfficeOwner
    ? t("مالك المكتب", "Office Owner")
    : user.roles.map((r) => localizeRole(r, lang)).join(" · ") || t("موظف", "Staff");

  const CrumbSeparator = isRtl ? ChevronLeft : ChevronRight;

  const CollapseIcon = isRtl
    ? sidebarCollapsed
      ? PanelRightOpen
      : PanelRightClose
    : sidebarCollapsed
      ? PanelLeftOpen
      : PanelLeftClose;

  const renderSidebar = () => {
    const collapsed = sidebarCollapsed;
    return (
      <div className="flex flex-col h-full bg-[#0F2033] text-slate-200 select-none overflow-hidden">
        {/* Top Brand Area + Dual-Mode Collapse / Expand Toggle */}
        <div
          className={`relative border-b border-white/10 flex flex-col items-center justify-center text-center shrink-0 transition-all duration-300 ease-in-out ${
            collapsed ? "px-2 py-4 gap-3" : "px-4 pt-4 pb-5"
          }`}
        >
          <button
            type="button"
            onClick={toggleSidebarCollapsed}
              onMouseEnter={(e) => {
                if (collapsed) {
                  showRailTooltip(e.currentTarget, t("توسيع القائمة", "Expand sidebar"));
                }
              }}
              onMouseLeave={() => setRailTooltip(null)}
              onFocus={(e) => {
                if (collapsed) {
                  showRailTooltip(e.currentTarget, t("توسيع القائمة", "Expand sidebar"));
                }
              }}
              onBlur={() => setRailTooltip(null)}
              className={`hidden lg:inline-flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer ${
                collapsed ? "w-9 h-9" : "absolute top-3 end-3 p-1.5"
              }`}
              title={
                collapsed
                  ? t("توسيع القائمة", "Expand sidebar")
                  : t("طي القائمة إلى أيقونات", "Collapse to icons")
              }
              aria-label={
                collapsed
                  ? t("توسيع القائمة", "Expand sidebar")
                  : t("طي القائمة إلى أيقونات", "Collapse to icons")
              }
              aria-expanded={!collapsed}
            >
              <CollapseIcon className="w-4 h-4" />
            </button>

          {collapsed ? (
            <div
              onMouseEnter={(e) => showRailTooltip(e.currentTarget, officeDisplayName)}
              onMouseLeave={() => setRailTooltip(null)}
            >
              <WasitBrandLogo
                size="sm"
                variant="monogram"
                animated
                interactive
                logoUrl={branding.logoDataUrl}
                title={officeDisplayName}
                onClick={() => {
                  setRailTooltip(null);
                  navigateSection("dashboard");
                }}
              />
            </div>
          ) : (
            <WasitBrandLogo
              size="lg"
              variant="dark"
              animated
              interactive
              showSubtitle
              logoUrl={branding.logoDataUrl}
              subtitleAr={officeDisplayName}
              title={officeDisplayName}
              className="mt-1"
              onClick={() => navigateSection("dashboard")}
            />
          )}
        </div>

        {/* Scrollable Navigation Menu with Slim Dark Custom Scrollbar & Bottom Clearance */}
        <nav
          data-guide-id="shell-sidebar-nav"
          aria-label={t("القائمة الرئيسية", "Primary Navigation")}
          onScroll={() => {
            if (railTooltip) setRailTooltip(null);
          }}
          className={`wasit-sidebar-scroll flex-1 min-h-0 overflow-y-auto overflow-x-hidden pt-3.5 pb-6 space-y-1 ${
            collapsed ? "px-2" : "px-3"
          }`}
        >
          {navItems
            .filter((item) => item.visible)
            .map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.key;
              const lbl = SECTION_LABELS[item.key];
              const labelText = lang === "ar" ? lbl.ar : lbl.en;

              if (collapsed) {
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setRailTooltip(null);
                      navigateSection(item.key);
                    }}
                    onMouseEnter={(e) => showRailTooltip(e.currentTarget, labelText, item.shortcutHint)}
                    onMouseLeave={() => setRailTooltip(null)}
                    onFocus={(e) => showRailTooltip(e.currentTarget, labelText, item.shortcutHint)}
                    onBlur={() => setRailTooltip(null)}
                    aria-label={labelText}
                    aria-current={isActive ? "page" : undefined}
                    className={`wasit-sidebar-nav-item w-11 h-11 mx-auto flex items-center justify-center rounded-xl transition-all duration-200 cursor-pointer relative ${
                      isActive
                        ? "bg-[#0F766E] text-white shadow-md ring-1 ring-[#C9A227]/50"
                        : "text-slate-300 hover:bg-white/[0.08] hover:text-white"
                    }`}
                  >
                    <Icon className="w-5 h-5 shrink-0" />
                  </button>
                );
              }

              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => navigateSection(item.key)}
                  aria-current={isActive ? "page" : undefined}
                  className={`wasit-sidebar-nav-item w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-[13.5px] font-medium transition-all duration-200 cursor-pointer whitespace-nowrap relative ${
                    isActive
                      ? "bg-[#0F766E] text-white font-semibold shadow-sm ring-1 ring-[#C9A227]/40"
                      : "text-slate-300 hover:bg-white/[0.06] hover:text-white"
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{labelText}</span>
                  </span>
                  {item.shortcutHint && (
                    <span
                      dir="ltr"
                      className={`hidden xl:inline text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded shrink-0 ${
                        isActive ? "bg-white/15 text-white" : "text-slate-500"
                      }`}
                    >
                      {item.shortcutHint}
                    </span>
                  )}
                </button>
              );
            })}
        </nav>

        {/* Elevated Frosted Footer with Gradient Fade Separator & Fixed Navigation Speed Indicator */}
        <div className="wasit-sidebar-footer shrink-0 bg-black/15 backdrop-blur-sm">
          <div className="wasit-sidebar-footer-divider" aria-hidden="true" />
          <div className={collapsed ? "p-2.5 flex justify-center" : "p-3 flex justify-center"}>
            <NavigationSpeedPill
              variant="sidebarIcon"
              collapsed={collapsed}
              isRtl={isRtl}
              latest={navSpeed.latest}
              history={navSpeed.history}
              averageMs={navSpeed.averageMs}
              totalCount={navSpeed.totalCount}
              lang={lang}
              t={t}
              onReset={navSpeed.resetHistory}
            />
          </div>
        </div>
      </div>
    );
  };

  return (
    <SmartGuideProvider
      activeSection={activeSection}
      visibility={visibility}
      onNavigate={navigateSection}
      onAskAssistant={(promptText) => {
        setAiPrefillDraft({ nonce: Date.now(), text: promptText });
        setAiOpen(true);
      }}
    >
    <div className="h-dvh w-full max-w-full bg-[#F8FAFC] flex overflow-hidden">
      {/* Desktop Dual-Mode Collapsible Sidebar (>= 1024px only; mobile & tablet use bottom navigation without side drawer) */}
      <aside
        data-wasit-sidebar="true"
        className={`hidden lg:block shrink-0 sticky top-0 h-dvh overflow-y-auto z-30 transition-all duration-300 ease-in-out print:hidden no-print ${
          sidebarCollapsed ? "w-[76px]" : "w-[268px]"
        }`}
      >
        {renderSidebar()}
      </aside>

      {/* Rich Floating Hover Tooltip for Collapsed Icon Rail (Desktop >= 1024px) */}
      {sidebarCollapsed && railTooltip && (
        <div
          role="tooltip"
          style={{
            top: railTooltip.top,
            ...(isRtl ? { right: railTooltip.anchorX } : { left: railTooltip.anchorX }),
          }}
          className="hidden lg:flex fixed z-[60] -translate-y-1/2 pointer-events-none items-center gap-2 px-3 py-1.5 rounded-xl bg-[#0F2033]/95 backdrop-blur-md text-white text-xs font-semibold border border-white/15 shadow-xl whitespace-nowrap"
        >
          <span
            aria-hidden="true"
            className={`absolute top-1/2 -translate-y-1/2 w-2 h-2 rotate-45 bg-[#0F2033] border-white/15 ${
              isRtl ? "-right-1 border-t border-r" : "-left-1 border-b border-l"
            }`}
          />
          <span>{railTooltip.label}</span>
          {railTooltip.shortcut && (
            <>
              <span className="text-slate-500" aria-hidden="true">
                ·
              </span>
              <span dir="ltr" className="font-mono text-[10px] text-[#D69A36] tabular-nums">
                {railTooltip.shortcut}
              </span>
            </>
          )}
        </div>
      )}

      {/* Main Content Workspace (Always 100% width below 1024px without mobile sidebar) */}
      <div className="flex-1 flex flex-col w-full max-w-full min-w-0 h-dvh overflow-hidden transition-all duration-300 ease-in-out">
        {/* Top Bar (Single crisp row on mobile < 640px, full executive bar on sm+ / Desktop) */}
        <header className="app-header sticky top-0 z-30 bg-white border-b border-[#E2E8F0] px-3 sm:px-4 lg:px-7 py-1.5 sm:py-2 h-14 sm:h-auto sm:min-h-16 w-full max-w-full min-w-0 flex flex-nowrap sm:flex-wrap items-center justify-between gap-2 lg:gap-4 print:hidden no-print">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-sm font-bold text-[#0F2933] truncate leading-snug">
                  {lang === "ar" ? SECTION_LABELS[activeSection].ar : SECTION_LABELS[activeSection].en}
                </span>
                {(isOffline || syncState.attentionCount > 0) && (
                  <button
                    type="button"
                    onClick={() => setSyncDrawerOpen(true)}
                    className={`sm:hidden inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold shrink-0 cursor-pointer ${
                      syncState.conflictCount > 0 || syncState.rejectedCount > 0
                        ? "bg-rose-100 text-rose-700"
                        : isOffline
                          ? "bg-amber-100 text-amber-800"
                          : "bg-teal-50 text-[#0F766E]"
                    }`}
                    aria-label={t("حالة المزامنة", "Sync status")}
                  >
                    {isOffline ? <WifiOff className="w-3 h-3" /> : <RefreshCw className="w-3 h-3" />}
                    {syncState.attentionCount > 0 && (
                      <span className="font-mono tabular-nums">{syncState.attentionCount}</span>
                    )}
                  </button>
                )}
              </div>
              <div className="text-[11px] text-[#64748B] hidden md:block truncate">
                {officeDisplayName}
              </div>
            </div>
          </div>

          <div className="flex flex-nowrap sm:flex-wrap items-center justify-end gap-1.5 sm:gap-2 min-w-0 max-w-full shrink-0">
            {/* Prominent Global Smart Command Search Button (All Pages, Ctrl+K / Cmd+K) */}
            <button
              type="button"
              data-guide-id="shell-global-search"
              onClick={() => setGlobalSearchOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 sm:gap-2 w-10 h-10 sm:w-auto sm:h-9 sm:min-h-[36px] px-0 sm:px-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-white hover:border-[#0F766E] text-[#0F2933] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title={t("البحث الذكي الشامل (Ctrl+K)", "Global Smart Search (Ctrl+K)")}
              aria-label={t("البحث الذكي الشامل", "Global Smart Search")}
            >
              <Search className="w-4 h-4 text-[#0F766E] shrink-0" strokeWidth={1.75} />
              <span className="hidden md:inline">{t("بحث شامل...", "Search...")}</span>
              {!isMobile && (
              <kbd
                dir="ltr"
                className="hidden xl:inline-block font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-500"
              >
                {isMac ? "⌘K" : "Ctrl+K"}
              </kbd>
              )}
            </button>

            <SmartGuideHeaderTrigger />

            <button
              type="button"
              data-guide-id="shell-ai-assistant"
              onClick={() => {
                const policyDisabled =
                  office?.settings?.assistantBotVisible === false ||
                  runtimePolicy?.featureFlags?.aiAssistant === false;
                if (floatingAiHidden && !policyDisabled) {
                  handleFloatingAiHiddenChange(false);
                  addToast("info", t("تمت استعادة المساعد العائم", "Floating assistant restored"));
                } else {
                  setAiOpen((prev) => !prev);
                }
              }}
              data-testid="header-ai-btn"
              className={`inline-flex items-center justify-center gap-1.5 w-10 h-10 sm:w-auto sm:h-9 sm:min-h-[36px] px-0 sm:px-2.5 rounded-xl border transition-colors cursor-pointer shrink-0 motion-reduce:transition-none ${
                aiOpen
                  ? "border-[#167D83] bg-[#17243A] text-white"
                  : floatingAiHidden &&
                      office?.settings?.assistantBotVisible !== false &&
                      runtimePolicy?.featureFlags?.aiAssistant !== false
                    ? "border-[#C9A227]/60 bg-[#FEF9E7] text-[#0F2933] hover:border-[#C9A227]"
                    : "border-[#167D83]/35 bg-[#F0F8F8] text-[#17243A] hover:border-[#167D83] hover:bg-[#E4F4F4]"
              }`}
              title={
                floatingAiHidden &&
                office?.settings?.assistantBotVisible !== false &&
                runtimePolicy?.featureFlags?.aiAssistant !== false
                  ? t("إظهار المساعد العائم", "Restore floating assistant")
                  : t("مساعد وسيط الذكي (Alt+A)", "WASIT AI Assistant (Alt+A)")
              }
              aria-label={
                floatingAiHidden &&
                office?.settings?.assistantBotVisible !== false &&
                runtimePolicy?.featureFlags?.aiAssistant !== false
                  ? t("إظهار المساعد العائم", "Restore floating assistant")
                  : t("مساعد وسيط الذكي", "WASIT AI Assistant")
              }
            >
              <WasitRobotAvatar
                variant="badge"
                alt={t("مساعد وسيط الذكي", "WASIT AI")}
                className="w-5 h-5 shrink-0"
              />
              {floatingAiHidden &&
                office?.settings?.assistantBotVisible !== false &&
                runtimePolicy?.featureFlags?.aiAssistant !== false && (
                  <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-bold">
                    <Eye className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                    <span>{t("إظهار المساعد", "Show AI")}</span>
                  </span>
                )}
            </button>

            {/* Icon-Only Keyboard Shortcuts Trigger + Windows 11 Glassmorphism Popover (Hidden on Mobile/Touch) */}
            {!isMobile && (
            <div ref={shortcutsRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setShortcutsOpen((prev) => !prev)}
                aria-expanded={shortcutsOpen}
                aria-haspopup="dialog"
                title={t(
                  isMac ? "اختصارات لوحة المفاتيح (⌥K / ?)" : "اختصارات لوحة المفاتيح (Alt+K / ?)",
                  isMac ? "Keyboard Shortcuts (⌥K / ?)" : "Keyboard Shortcuts (Alt+K / ?)"
                )}
                aria-label={t("اختصارات لوحة المفاتيح", "Keyboard Shortcuts")}
                className={`relative inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                  shortcutsOpen
                    ? "border-[#167D83] bg-[#F0F8F8] text-[#167D83]"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-[#17243A]"
                }`}
              >
                <Keyboard className="w-4 h-4 shrink-0" />
                <span className="font-mono text-[10px] font-bold px-1 rounded bg-slate-100 text-slate-600 leading-tight">
                  ?
                </span>
              </button>

              {shortcutsOpen && (
                <div
                  role="dialog"
                  dir={isRtl ? "rtl" : "ltr"}
                  aria-label={t("اختصارات لوحة المفاتيح", "Keyboard Shortcuts")}
                  className="win11-glass-popover absolute top-full mt-2 end-0 w-80 sm:w-96 max-w-[calc(100vw-24px)] z-50 overflow-hidden"
                >
                  <div className="px-3.5 py-2.5 bg-slate-50/70 dark:bg-slate-800/70 border-b border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Keyboard className="w-4 h-4 text-[#167D83] shrink-0" />
                      <span className="text-xs font-bold text-[#17243A] dark:text-slate-100 truncate">
                        {t("اختصارات لوحة المفاتيح", "Keyboard Shortcuts")}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShortcutsOpen(false)}
                      className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/50 transition-colors cursor-pointer"
                      aria-label={t("إغلاق", "Close")}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="p-2.5 max-h-80 overflow-y-auto divide-y divide-slate-200/50 dark:divide-slate-700/50">
                    {KEYBOARD_SHORTCUTS.map((sc) => {
                      const displayCombo = isMac
                        ? sc.combo.replace(/Alt \+ /g, "⌥").replace("Ctrl + K / ⌘K", "⌘K")
                        : sc.combo.replace("Ctrl + K / ⌘K", "Ctrl+K");
                      return (
                      <div key={sc.combo} className="py-2 px-1.5 flex items-center justify-between gap-3 text-xs">
                        <span className="text-slate-700 dark:text-slate-200 font-medium leading-snug">
                          {lang === "ar" ? sc.labelAr : sc.labelEn}
                        </span>
                        <kbd
                          className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded-md bg-white/80 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 text-[#17243A] dark:text-slate-100 shrink-0"
                          dir="ltr"
                        >
                          {displayCombo}
                        </kbd>
                      </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            )}

            {/* Connection & Pending Sync Status Control (Desktop / Tablet Header; on <sm inside Account & More) */}
            <button
              type="button"
              data-guide-id="shell-sync-status"
              onClick={() => setSyncDrawerOpen(true)}
              className={`hidden sm:inline-flex relative items-center justify-center gap-1.5 h-9 px-2.5 xl:min-w-[128px] rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                syncState.conflictCount + syncState.rejectedCount + syncState.deadLetterCount > 0
                  ? "border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100"
                  : isOffline
                    ? "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                    : syncState.pendingCount > 0 || syncState.isSyncing
                      ? "border-[#167D83]/40 bg-[#F0F8F8] text-[#167D83] hover:bg-[#E4F4F4]"
                      : "border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100/70"
              }`}
              title={t("حالة الاتصال ومركز المزامنة", "Connection & Sync Center")}
              aria-label={t("حالة الاتصال ومركز المزامنة", "Connection & Sync Center")}
            >
              {syncState.isSyncing && syncState.pendingCount > 0 ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#167D83]" />
              ) : syncState.conflictCount + syncState.rejectedCount + syncState.deadLetterCount > 0 ? (
                <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
              ) : isOffline ? (
                <WifiOff className="w-3.5 h-3.5 text-amber-700" />
              ) : (
                <Wifi className="w-3.5 h-3.5 text-emerald-600" />
              )}
              <span className="hidden xl:inline">
                {syncState.isSyncing && syncState.pendingCount > 0
                  ? t("جارٍ المزامنة", "Syncing")
                  : isOffline
                    ? t("دون اتصال", "Offline")
                    : syncState.conflictCount + syncState.rejectedCount + syncState.deadLetterCount > 0
                      ? t("تنبيه مزامنة", "Sync Alert")
                      : syncState.pendingCount > 0
                        ? t("متصل · معلّقة", "Online · Pending")
                        : t("متصل", "Online")}
              </span>
              {syncState.attentionCount > 0 && (
                <span
                  className={`min-w-[18px] h-[18px] px-1 rounded-full text-white text-[10px] font-bold font-mono flex items-center justify-center tabular-nums ${
                    syncState.conflictCount + syncState.rejectedCount + syncState.deadLetterCount > 0
                      ? "bg-rose-600"
                      : "bg-[#167D83]"
                  }`}
                >
                  {syncState.attentionCount}
                </span>
              )}
            </button>

            <div data-guide-id="shell-notifications" className="shrink-0">
              <UserSafeBoundary
                scope="widget"
                sectionLabel="notification-bell"
                isOffline={isOffline}
                isAdmin={isBoundaryAdmin}
              >
                <NotificationBellDropdown
                  unreadCount={unreadCount}
                  recentNotifications={recentNotifications}
                  activeSection={activeSection}
                  visibility={visibility}
                  lang={lang}
                  onNavigate={navigateSection}
                  onRefreshNotifications={pollLiveNotifications}
                  onToast={addToast}
                />
              </UserSafeBoundary>
            </div>

            <button
              type="button"
              data-guide-id="shell-lang-toggle"
              onClick={toggleLang}
              className="hidden sm:inline-flex items-center gap-1 h-9 text-xs font-semibold text-[#17243A] border border-slate-200 hover:bg-slate-50 rounded-xl px-2.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Languages className="w-3.5 h-3.5 text-[#167D83]" />
              <span>{lang === "ar" ? "EN" : "عربي"}</span>
            </button>

            <div ref={userMenuRef} className="relative sm:ps-3 sm:border-s sm:border-slate-200 shrink-0">
              <button
                type="button"
                onClick={() => setUserMenuOpen((prev) => !prev)}
                aria-expanded={userMenuOpen}
                aria-haspopup="menu"
                aria-label={t("قائمة الحساب والأدوات", "Account & Quick Tools")}
                className={`flex items-center justify-center sm:justify-start gap-2 w-10 h-10 sm:w-auto sm:h-auto sm:px-2 sm:py-1 rounded-xl border border-slate-200 sm:border-transparent transition-colors cursor-pointer ${
                  userMenuOpen ? "bg-slate-100" : "hover:bg-slate-50"
                }`}
              >
                <div className="text-end hidden sm:block">
                  <div className="text-xs font-bold text-[#17243A] leading-tight">{user.fullName}</div>
                  <div
                    className={`text-[11px] font-semibold leading-tight mt-0.5 ${
                      user.isOfficeOwner ? "text-[#B87D1E]" : "text-[#167D83]"
                    }`}
                  >
                    {userRoleLabel}
                  </div>
                </div>
                <div className="sm:hidden w-7 h-7 rounded-lg bg-[#17243A] text-white text-[11px] font-bold flex items-center justify-center">
                  {user.fullName.trim().charAt(0)}
                </div>
                <ChevronDown
                  className={`hidden sm:block w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${
                    userMenuOpen ? "rotate-180 text-[#17243A]" : ""
                  }`}
                />
              </button>

              {userMenuOpen && (
                <div
                  role="menu"
                  dir={isRtl ? "rtl" : "ltr"}
                  className="win11-glass-popover absolute top-full mt-2 end-0 w-72 sm:w-64 max-w-[calc(100vw-24px)] z-50 overflow-hidden p-1.5"
                >
                  <div className="px-3 py-2.5 border-b border-slate-200/70 dark:border-slate-700/70 mb-1">
                    <div className="text-xs font-bold text-[#17243A] dark:text-slate-100 truncate">
                      {user.fullName}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5" dir="ltr">
                      {user.email}
                    </div>
                    <span
                      className={`inline-block mt-1.5 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        user.isOfficeOwner
                          ? "bg-amber-100/80 text-[#9A6715]"
                          : "bg-teal-50 text-[#167D83]"
                      }`}
                    >
                      {userRoleLabel}
                    </span>
                  </div>

                  {/* Mobile Quick Controls (moved out of header so mobile top bar stays spacious & balanced) */}
                  <div className="sm:hidden grid grid-cols-3 gap-1.5 px-1.5 py-2 border-b border-slate-200/70 dark:border-slate-700/70 mb-1">
                    <button
                      type="button"
                      onClick={() => {
                        toggleLang();
                        setUserMenuOpen(false);
                      }}
                      className="min-h-[40px] flex flex-col items-center justify-center gap-1 px-1.5 py-1.5 rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white/80 dark:bg-slate-800 text-[10px] font-bold text-[#17243A] dark:text-slate-100 cursor-pointer"
                    >
                      <Languages className="w-3.5 h-3.5 text-[#167D83]" />
                      <span>{lang === "ar" ? "EN" : "عربي"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        setSyncDrawerOpen(true);
                      }}
                      className={`min-h-[40px] flex flex-col items-center justify-center gap-1 px-1.5 py-1.5 rounded-xl border text-[10px] font-bold cursor-pointer ${
                        syncState.conflictCount > 0 || syncState.rejectedCount > 0
                          ? "border-rose-300 bg-rose-50 text-rose-800"
                          : isOffline
                            ? "border-amber-300 bg-amber-50 text-amber-900"
                            : "border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:bg-slate-800 dark:border-slate-700 dark:text-emerald-300"
                      }`}
                    >
                      {isOffline ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
                      <span className="truncate max-w-full">
                        {syncState.attentionCount > 0
                          ? `${t("المزامنة", "Sync")} (${syncState.attentionCount})`
                          : isOffline
                            ? t("غير متصل", "Offline")
                            : t("متصل", "Online")}
                      </span>
                    </button>
                    <SmartGuideMobileButton onTriggered={() => setUserMenuOpen(false)} variant="compact" />
                  </div>

                  {visibility?.office && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setUserMenuOpen(false);
                        navigateSection("office");
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#17243A] dark:text-slate-100 hover:bg-slate-100/80 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
                    >
                      <Building2 className="w-4 h-4 text-[#167D83] shrink-0" />
                      <span>{t("إعدادات المكتب", "Office Settings")}</span>
                    </button>
                  )}

                  {visibility?.settings && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setUserMenuOpen(false);
                        navigateSection("settings");
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#17243A] dark:text-slate-100 hover:bg-slate-100/80 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
                    >
                      <Settings className="w-4 h-4 text-slate-500 shrink-0" />
                      <span>{t("تفضيلات الحساب", "Account Preferences")}</span>
                    </button>
                  )}

                  <div className="my-1 border-t border-slate-200/70 dark:border-slate-700/70" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setUserMenuOpen(false);
                      void handleLogout();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50/90 dark:hover:bg-rose-950/50 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4 shrink-0" />
                    <span>{t("تسجيل الخروج", "Logout")}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Consent-Based Temporary Support Session Active Banner */}
        {supportSession?.active && (
          <div
            role="status"
            className="bg-[#17243A] text-white border-b border-[#D69A36]/40 px-4 lg:px-7 py-2 flex flex-wrap items-center justify-between gap-2 text-xs print:hidden no-print"
          >
            <div className="font-semibold">
              جلسة دعم فني مرخّصة — تنتهي خلال{" "}
              <span dir="ltr" className="font-mono text-[#D69A36] tabular-nums">
                {supportMinutesLeft}
              </span>{" "}
              دقيقة (بموافقة: {supportSession.grantedByName})
            </div>
            <button
              type="button"
              onClick={() => void handleEndSupportSession()}
              className="px-3 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
            >
              إنهاء جلسة الدعم الآن
            </button>
          </div>
        )}

        {/* Active Vendor Maintenance / Update Broadcast Banner */}
        {(runtimePolicy?.broadcasts || [])
          .filter((b) => !dismissedBroadcastIds.includes(b.id))
          .slice(0, 1)
          .map((notice) => (
            <div
              key={notice.id}
              className={`border-b px-4 lg:px-7 py-2 flex flex-wrap items-center justify-between gap-2 text-xs print:hidden no-print ${
                notice.severity === "MAINTENANCE"
                  ? "bg-amber-50 border-amber-200 text-amber-950"
                  : notice.severity === "WARNING"
                    ? "bg-rose-50 border-rose-200 text-rose-900"
                    : "bg-[#F0F8F8] border-[#167D83]/25 text-[#17243A]"
              }`}
            >
              <div className="min-w-0">
                <span className="font-bold">{notice.titleAr}: </span>
                <span>{notice.messageAr}</span>
              </div>
              <button
                type="button"
                onClick={() => setDismissedBroadcastIds((prev) => [...prev, notice.id])}
                className="text-[11px] font-semibold underline shrink-0 cursor-pointer"
              >
                {t("إخفاء", "Dismiss")}
              </button>
            </div>
          ))}

        {/* Dynamic Breadcrumb Navigation Trail */}
        <nav
          aria-label="Breadcrumb"
          className="bg-slate-50/90 border-b border-slate-200/80 px-2.5 sm:px-4 lg:px-7 py-2 w-full max-w-full min-w-0 flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 text-xs print:hidden no-print"
        >
          <ol className="flex items-center gap-1.5 text-slate-500 min-w-0 flex-1 overflow-x-auto">
            <li className="shrink-0">
              <button
                type="button"
                onClick={() => navigateSection("dashboard")}
                className="inline-flex items-center gap-1 hover:text-[#167D83] transition-colors cursor-pointer font-medium"
              >
                <Home className="w-3.5 h-3.5" />
                <span>{t("الرئيسية", "Home")}</span>
              </button>
            </li>
            {activeSection !== "dashboard" && (
              <>
                <li className="shrink-0 text-slate-400">
                  <CrumbSeparator className="w-3.5 h-3.5" />
                </li>
                <li className="shrink-0">
                  <button
                    type="button"
                    onClick={() => setSubViewLabel(null)}
                    className={`transition-colors cursor-pointer ${
                      subViewLabel
                        ? "hover:text-[#167D83] text-slate-600 font-medium"
                        : "text-[#17243A] font-bold"
                    }`}
                  >
                    {lang === "ar" ? SECTION_LABELS[activeSection].ar : SECTION_LABELS[activeSection].en}
                  </button>
                </li>
              </>
            )}
            {subViewLabel && (
              <>
                <li className="shrink-0 text-slate-400">
                  <CrumbSeparator className="w-3.5 h-3.5" />
                </li>
                <li className="text-[#167D83] font-bold truncate">{subViewLabel}</li>
              </>
            )}
          </ol>
        </nav>

        {/* Active Contextual Filter / Highlight Pill Strip (Compact Inline) */}
        {hasActiveNavFilter(activeNavFilter) && (
          <div className="px-2.5 sm:px-4 lg:px-7 pt-2 pb-0.5 flex flex-wrap items-center gap-2 print:hidden no-print">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#F0F8F8] border border-[#167D83]/30 text-xs text-[#17243A] max-w-full">
              <Filter className="w-3.5 h-3.5 text-[#167D83] shrink-0" />
              <span className="font-semibold truncate">
                {lang === "ar"
                  ? activeNavFilter?.labelAr ||
                    (activeNavFilter?.highlight
                      ? `عرض نتيجة البحث: ${activeNavFilter.highlight}`
                      : `تصفية نشطة: ${activeNavFilter?.role || activeNavFilter?.stage || activeNavFilter?.status || ""}`)
                  : activeNavFilter?.labelEn ||
                    (activeNavFilter?.highlight
                      ? `Showing result: ${activeNavFilter.highlight}`
                      : `Active filter: ${activeNavFilter?.role || activeNavFilter?.stage || activeNavFilter?.status || ""}`)}
              </span>
              <button
                type="button"
                onClick={() => navigateSection(activeSection)}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border border-[#167D83]/30 bg-white hover:bg-rose-50 text-[#17243A] hover:text-rose-700 text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                <X className="w-3 h-3 text-rose-600" />
                <span>{activeNavFilter?.highlight ? t("عرض الكل", "Show All") : t("إلغاء التصفية", "Clear Filter")}</span>
              </button>
            </div>
          </div>
        )}

        {/* Active Section Body */}
        <main
          key={`sync-${syncRefreshSeq}`}
          className="flex-1 overflow-y-auto overflow-x-clip p-3 pb-24 sm:p-5 sm:pb-24 lg:p-8 lg:pb-8 w-full max-w-[1440px] mx-auto min-w-0"
        >
          <UserSafeBoundary
            scope="module"
            resetKey={`${activeSection}-${syncRefreshSeq}`}
            sectionLabel={activeSection}
            isOffline={isOffline}
            isAdmin={isBoundaryAdmin}
            onRetry={() => setSyncRefreshSeq((n) => n + 1)}
          >
            <Suspense
              fallback={
                <WasitSectionLoader sectionLabel={activeSection} isAr={lang === "ar"} />
              }
            >
              {activeSection === "dashboard" && canAccessSection(visibility, "dashboard") && (
                <DashboardView onNavigate={navigateSection} onToast={addToast} />
              )}
              {activeSection === "office" && canAccessSection(visibility, "office") && (
                <OfficeView
                  currentUser={user}
                  onOfficeUpdated={(updated) => setOffice(updated)}
                  onOpenActivationLink={handleOpenActivationLink}
                  onNavigate={navigateSection}
                  onToast={addToast}
                  onSubViewChange={setSubViewLabel}
                />
              )}
              {activeSection === "candidates" && canAccessSection(visibility, "candidates") && (
                <CandidatesView
                  currentUser={user}
                  onNavigate={navigateSection}
                  onToast={addToast}
                  onSubViewChange={setSubViewLabel}
                  navFilter={activeNavFilter}
                />
              )}
              {activeSection === "customers" && canAccessSection(visibility, "customers") && (
                <CustomersView
                  currentUser={user}
                  onNavigate={navigateSection}
                  onToast={addToast}
                  onSubViewChange={setSubViewLabel}
                  navFilter={activeNavFilter}
                />
              )}
              {activeSection === "requests" && canAccessSection(visibility, "requests") && (
                <RequestsView
                  currentUser={user}
                  office={office}
                  onNavigate={navigateSection}
                  onToast={addToast}
                  onSubViewChange={setSubViewLabel}
                  navFilter={activeNavFilter}
                />
              )}
              {activeSection === "matching" && canAccessSection(visibility, "matching") && (
                <MatchingView
                  currentUser={user}
                  office={office}
                  navFilter={activeNavFilter}
                  onNavigate={navigateSection}
                  onUnreadChanged={setUnreadCount}
                  onSubViewChange={setSubViewLabel}
                  onToast={addToast}
                />
              )}
              {activeSection === "interviews" && canAccessSection(visibility, "interviews") && (
                <InterviewsView
                  currentUser={user}
                  office={office}
                  onNavigate={navigateSection}
                  onUnreadChanged={setUnreadCount}
                  onToast={addToast}
                  onSubViewChange={setSubViewLabel}
                  navFilter={activeNavFilter}
                />
              )}
              {activeSection === "procedures" && canAccessSection(visibility, "procedures") && (
                <ProceduresView
                  currentUser={user}
                  office={office}
                  onNavigate={navigateSection}
                  onUnreadChanged={setUnreadCount}
                  onToast={addToast}
                  onSubViewChange={setSubViewLabel}
                  navFilter={activeNavFilter}
                />
              )}
              {activeSection === "finance" && canAccessSection(visibility, "finance") && (
                <FinanceView
                  currentUser={user}
                  office={office}
                  onNavigate={navigateSection}
                  onUnreadChanged={setUnreadCount}
                  onToast={addToast}
                  onSubViewChange={setSubViewLabel}
                  navFilter={activeNavFilter}
                />
              )}
              {activeSection === "reports" && canAccessSection(visibility, "reports") && (
                <ReportsView onToast={addToast} onSubViewChange={setSubViewLabel} />
              )}
              {activeSection === "settings" && canAccessSection(visibility, "settings") && (
                <SettingsView
                  currentUser={user}
                  office={office}
                  onOfficeUpdated={(updated) => setOffice(updated)}
                  onAppearanceApplied={(cfg) => applyAppearanceToDocument(cfg)}
                  onUnreadChanged={setUnreadCount}
                  onForceLogout={handleLogout}
                  onRefreshUser={fetchAuthMe}
                  onToast={addToast}
                />
              )}
              {activeSection === "recycleBin" && canAccessSection(visibility, "recycleBin") && (
                <RecycleBinView currentUser={user} onToast={addToast} onSubViewChange={setSubViewLabel} />
              )}
              {activeSection === "support" && canAccessSection(visibility, "support") && (
                <SupportView
                  currentUser={user}
                  onToast={addToast}
                  onNavigate={navigateSection}
                  navFilter={activeNavFilter}
                  onUnreadChanged={setUnreadCount}
                />
              )}
              {activeSection === "notifications" && (
                <NotificationsView
                  currentUser={user}
                  onNavigate={navigateSection}
                  onUnreadChanged={setUnreadCount}
                  onToast={addToast}
                  onSubViewChange={setSubViewLabel}
                />
              )}
            </Suspense>
          </UserSafeBoundary>
        </main>

        {/* Mobile & Tablet Bottom Navigation Bar (< 1024px) with >=48px touch targets + safe-area */}
        <nav
          aria-label={t("التنقل السريع للجوال", "Mobile Bottom Navigation")}
          className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-[#E2E8F0] dark:border-slate-700/90 shadow-[0_-4px_16px_rgba(15,41,51,0.06)] dark:shadow-[0_-4px_20px_rgba(0,0,0,0.45)] print:hidden no-print"
          style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
        >
          <div className="grid grid-cols-5 gap-1 px-2 py-1.5 max-w-2xl mx-auto">
            {navItems
              .filter((i) => i.visible)
              .slice(0, 4)
              .map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.key;
                const lbl = SECTION_LABELS[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      navigateSection(item.key);
                    }}
                    className={`relative min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 text-[10.5px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? "bg-[#F0FDFA] text-[#0F766E] dark:bg-teal-950/60 dark:text-teal-300"
                        : "text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    }`}
                  >
                    {active && (
                      <span className="absolute top-0.5 w-6 h-0.5 rounded-full bg-[#0F766E] dark:bg-teal-400" />
                    )}
                    <Icon className="w-[19px] h-[19px] shrink-0" />
                    <span className="truncate max-w-full leading-tight">
                      {lang === "ar" ? lbl.ar : lbl.en}
                    </span>
                  </button>
                );
              })}
            <button
              type="button"
              onClick={() => setMobileMoreOpen((p) => !p)}
              className={`relative min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 text-[10.5px] font-semibold transition-colors cursor-pointer ${
                mobileMoreOpen
                  ? "bg-[#0F766E] text-white"
                  : "text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60"
              }`}
            >
              <MoreHorizontal className="w-[19px] h-[19px] shrink-0" />
              <span className="truncate max-w-full leading-tight">{t("المزيد", "More")}</span>
            </button>
          </div>
        </nav>

        {/* Mobile & Tablet "More" Bottom Sheet + Quick Utilities + PWA Install */}
        {mobileMoreOpen && (
          <div
            className="lg:hidden fixed inset-0 z-50 bg-[#0F2933]/45 backdrop-blur-[2px] flex items-end print:hidden no-print"
            onClick={() => setMobileMoreOpen(false)}
          >
            <div
              className="w-full max-w-2xl mx-auto bg-white dark:bg-slate-900 rounded-t-3xl border-t border-[#E2E8F0] dark:border-slate-700 shadow-2xl px-4 pt-2.5 pb-4 max-h-[80vh] overflow-y-auto"
              style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 1rem)" }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-10 h-1 bg-slate-300 dark:bg-slate-600 rounded-full mx-auto mb-2.5" />
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-[#0F2933] dark:text-slate-100">
                    {t("جميع الأقسام والأدوات", "All Sections & Tools")}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMoreOpen(false)}
                  className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                  aria-label={t("إغلاق", "Close")}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Mobile Quick Utilities Row (Language, Sync Center, Interactive Smart Guide) */}
              <div className="sm:hidden grid grid-cols-3 gap-2 mb-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    toggleLang();
                    setMobileMoreOpen(false);
                  }}
                  className="min-h-[44px] flex flex-col items-center justify-center gap-1 px-2 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[11px] font-bold text-[#0F2933] dark:text-slate-100 cursor-pointer"
                >
                  <Languages className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
                  <span>{lang === "ar" ? "English" : "العربية"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    setSyncDrawerOpen(true);
                  }}
                  className={`min-h-[44px] flex flex-col items-center justify-center gap-1 px-2 py-2 rounded-xl border text-[11px] font-bold cursor-pointer ${
                    syncState.conflictCount > 0 || syncState.rejectedCount > 0
                      ? "border-rose-300 bg-rose-50 text-rose-800"
                      : isOffline
                        ? "border-amber-300 bg-amber-50 text-amber-900"
                        : "border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:bg-slate-800 dark:border-slate-700 dark:text-emerald-300"
                  }`}
                >
                  {isOffline ? <WifiOff className="w-4 h-4" /> : <Wifi className="w-4 h-4" />}
                  <span className="truncate max-w-full">
                    {syncState.attentionCount > 0
                      ? `${t("المزامنة", "Sync")} (${syncState.attentionCount})`
                      : isOffline
                        ? t("غير متصل", "Offline")
                        : t("المزامنة", "Sync")}
                  </span>
                </button>
                <SmartGuideMobileButton onTriggered={() => setMobileMoreOpen(false)} variant="tile" />
              </div>

              <div className="grid grid-cols-2 gap-2">
                {navItems
                  .filter((i) => i.visible)
                  .map((item) => {
                    const Icon = item.icon;
                    const active = activeSection === item.key;
                    const lbl = SECTION_LABELS[item.key];
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => {
                          setMobileMoreOpen(false);
                          navigateSection(item.key);
                        }}
                        className={`min-h-[48px] flex items-center gap-2.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer text-start ${
                          active
                            ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F766E] dark:bg-teal-950/60 dark:border-teal-500/60 dark:text-teal-300"
                            : "border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800/80 text-[#0F2933] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
                        }`}
                      >
                        <span
                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                            active
                              ? "bg-[#0F766E] text-white"
                              : "bg-[#F0FDFA] text-[#0F766E] dark:bg-slate-700 dark:text-teal-400"
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                        </span>
                        <span className="truncate">{lang === "ar" ? lbl.ar : lbl.en}</span>
                      </button>
                    );
                  })}
              </div>

              {!pwa.installed && (pwa.canInstallPrompt || pwa.isIos) && (
                <div className="mt-4 pt-3 border-t border-[#E2E8F0]">
                  {pwa.canInstallPrompt ? (
                    <button
                      type="button"
                      onClick={() => void pwa.triggerInstall()}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold px-4 py-2.5 cursor-pointer"
                    >
                      <Smartphone className="w-4 h-4" />
                      <span>{t("تثبيت تطبيق وسيط التعاون على جهازك", "Install WASIT App")}</span>
                    </button>
                  ) : (
                    <div className="rounded-xl bg-[#F0FDFA] border border-[#0F766E]/25 p-3 text-xs text-[#0F2933]">
                      <div className="font-bold flex items-center gap-1.5 text-[#0F766E] mb-1">
                        <Smartphone className="w-4 h-4" />
                        <span>{t("تثبيت التطبيق على iPhone / iPad", "Install App on iOS Safari")}</span>
                      </div>
                      <p className="text-[11px] text-[#475569] leading-relaxed">
                        {t(
                          "اضغط على زر المشاركة (Share) في شريط Safari ثم اختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).",
                          "Tap the Share icon in Safari, then choose 'Add to Home Screen'."
                        )}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <UserSafeBoundary
        scope="panel"
        sectionLabel="ai-assistant"
        overlayFallback
        resetKey={aiOpen ? "open" : "closed"}
        isOffline={isOffline}
        isAdmin={isBoundaryAdmin}
        onDismiss={() => setAiOpen(false)}
      >
        <Suspense fallback={null}>
          <AiAssistantDrawer
            open={aiOpen}
            onOpenChange={setAiOpen}
            externalDraft={aiPrefillDraft}
            floatingHidden={floatingAiHidden}
            floatingDisabledByPolicy={
              office?.settings?.assistantBotVisible === false ||
              runtimePolicy?.featureFlags?.aiAssistant === false
            }
            onFloatingHiddenChange={handleFloatingAiHiddenChange}
            user={user}
            activeSection={activeSection}
            subViewLabel={subViewLabel}
            isOffline={isOffline}
            onNavigate={navigateSection}
            onToast={addToast}
            onSessionExpired={() => {
              if (Date.now() - lastAuthenticatedAtRef.current < 3500) return;
              void fetchAuthMe();
            }}
          />
        </Suspense>
      </UserSafeBoundary>

      {/* Floating Robot Launcher is rendered inside AiAssistantDrawer via FloatingAiRobotLauncher (single unified instance) */}

      {globalSearchOpen && (
        <UserSafeBoundary
          scope="modal"
          sectionLabel="global-search"
          overlayFallback
          resetKey={globalSearchOpen ? "open" : "closed"}
          isOffline={isOffline}
          isAdmin={isBoundaryAdmin}
          onDismiss={() => setGlobalSearchOpen(false)}
        >
          <Suspense fallback={null}>
            <GlobalSearchModal
              open={globalSearchOpen}
              visibility={visibility}
              onClose={() => setGlobalSearchOpen(false)}
              onSelectResult={navigateSection}
            />
          </Suspense>
        </UserSafeBoundary>
      )}

      {syncDrawerOpen && (
        <UserSafeBoundary
          scope="panel"
          sectionLabel="sync-center"
          overlayFallback
          resetKey={syncDrawerOpen ? "open" : "closed"}
          isOffline={isOffline}
          isAdmin={isBoundaryAdmin}
          onDismiss={() => setSyncDrawerOpen(false)}
        >
          <Suspense fallback={null}>
            <SyncCenterDrawer
              open={syncDrawerOpen}
              onClose={() => setSyncDrawerOpen(false)}
              onNavigate={navigateSection}
              onToast={addToast}
            />
          </Suspense>
        </UserSafeBoundary>
      )}

      <ToastHost toasts={toasts} onDismiss={dismissToast} />
      <SpotlightOverlay />
    </div>
    </SmartGuideProvider>
  );
}

export default function App() {
  const [devRoute, setDevRoute] = useState<boolean>(() => isDevConsoleLocation());

  useEffect(() => {
    const syncRoute = () => setDevRoute(isDevConsoleLocation());
    window.addEventListener("hashchange", syncRoute);
    window.addEventListener("popstate", syncRoute);

    const openHiddenDevPortal = () => {
      if (isDevConsoleLocation()) return;
      try {
        window.location.hash = "#/dev-console";
      } catch {
        // Fallback if hash mutation is restricted
      }
      setDevRoute(true);
    };

    const exitDevPortal = () => {
      try {
        const url = new URL(window.location.href);
        const pathLower = url.pathname.replace(/\/+$/, "").toLowerCase();
        if (pathLower === "/dev-console" || pathLower.endsWith("/dev-console") || pathLower.includes("/dev-console/")) {
          url.pathname = "/";
        }
        url.searchParams.delete("dev-console");
        if (url.searchParams.get("route") === "dev-console") {
          url.searchParams.delete("route");
        }
        const hashLower = url.hash.split("?")[0].replace(/\/+$/, "").toLowerCase();
        if (
          hashLower === "#/dev-console" ||
          hashLower === "#dev-console" ||
          hashLower.startsWith("#/dev-console/")
        ) {
          url.hash = "";
        }
        window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}` || "/");
      } catch {
        try {
          window.location.hash = "";
        } catch {
          // ignore
        }
      }
      setDevRoute(false);
    };

    // Completely silent desktop hotkey: Ctrl + Alt + Shift + D (zero visible UI)
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.altKey && e.shiftKey && e.key.toLowerCase() === "d") {
        e.preventDefault();
        openHiddenDevPortal();
      }
    };

    // Completely silent mobile/desktop gesture: 7 rapid taps within 5 seconds on brand logo or header title (zero visible UI)
    let logoTapCount = 0;
    let firstTapAt = 0;
    const onPointerUp = (e: PointerEvent) => {
      if (!e.isPrimary || isDevConsoleLocation()) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      // Ignore interactive controls so normal buttons/links are never affected
      if (target.closest("button, a, input, select, textarea")) return;

      const img = target.closest("img") as HTMLImageElement | null;
      const src = img?.getAttribute("src") || "";
      const isBrandLogo =
        Boolean(img) &&
        (src.includes("/brand/wasit/") ||
          Boolean(img?.closest("header")) ||
          Boolean(img?.closest("aside")));
      const isHeaderTitle = Boolean(target.closest("header.app-header"));

      if (!isBrandLogo && !isHeaderTitle) return;

      const now = Date.now();
      if (now - firstTapAt > 5000) {
        logoTapCount = 1;
        firstTapAt = now;
      } else {
        logoTapCount += 1;
      }

      if (logoTapCount >= 7) {
        logoTapCount = 0;
        firstTapAt = 0;
        openHiddenDevPortal();
      }
    };

    const removePreloadListener = installVitePreloadErrorHandler();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("wasit:open-dev-console", openHiddenDevPortal);
    window.addEventListener("wasit:exit-dev-console", exitDevPortal);
    document.addEventListener("pointerup", onPointerUp, true);

    return () => {
      removePreloadListener();
      window.removeEventListener("hashchange", syncRoute);
      window.removeEventListener("popstate", syncRoute);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("wasit:open-dev-console", openHiddenDevPortal);
      window.removeEventListener("wasit:exit-dev-console", exitDevPortal);
      document.removeEventListener("pointerup", onPointerUp, true);
    };
  }, []);

  if (devRoute || isDevConsoleLocation()) {
    return (
      <UserSafeBoundary scope="app" sectionLabel="dev-console" isAdmin>
        <Suspense
          fallback={
            <WasitSectionLoader sectionLabel="dev-console" isAr={false} fullScreen />
          }
        >
          <DevConsoleApp />
        </Suspense>
      </UserSafeBoundary>
    );
  }

  return (
    <UserSafeBoundary scope="app" sectionLabel="app-root">
      <I18nProvider>
        <AppShell />
        <GlobalTooltipLayer />
      </I18nProvider>
    </UserSafeBoundary>
  );
}

