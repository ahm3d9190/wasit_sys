import React from "react";
import {
  ChevronDown,
  ChevronUp,
  Loader2,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  WifiOff,
  X,
} from "lucide-react";
import { reportClientTelemetryError } from "./errorTracker.ts";
import { isDynamicImportError, triggerSingleVersionReload } from "../../lib/lazyWithRetry.ts";
import { syncBus } from "../../lib/syncBus.ts";

export type BoundaryScope = "app" | "module" | "panel" | "modal" | "widget";
export type BoundaryErrorCategory = "CHUNK_LOAD" | "NETWORK" | "RENDER";

export interface UserSafeBoundaryProps {
  children: React.ReactNode;
  /**
   * "app"    = full-viewport fallback (root shell)
   * "module" = inline workspace card (keeps sidebar & top header usable)
   * "panel"  = compact side-panel / drawer fallback (supports overlayFallback + dismiss/collapse)
   * "modal"  = dialog/modal fallback (supports close button + overlay backdrop)
   * "widget" = compact quiet strip (for bells, small widgets)
   */
  scope?: BoundaryScope;
  /** Automatically resets boundary when the user switches module/screen/tab */
  resetKey?: string | number | null;
  /** Internal telemetry tag (never displayed directly to non-admin users) */
  sectionLabel?: string;
  /** App-level connectivity state from syncManager */
  isOffline?: boolean;
  /** Gates the optional collapsed "تفاصيل تقنية" toggle (hidden for non-admin staff & clients) */
  isAdmin?: boolean;
  /** Called when the user closes/collapses a panel, drawer, modal, or widget fallback */
  onDismiss?: () => void;
  /**
   * When true, renders panel/modal/widget fallbacks as fixed overlays so they NEVER occupy
   * layout width inside flex shells (e.g., preventing a stuck left column in RTL app shell).
   */
  overlayFallback?: boolean;
  /** Optional hook invoked during manual or automatic retry */
  onRetry?: () => void;
  /** Maximum automatic reconnect retries before waiting for manual retry (default: 3) */
  autoRetryMax?: number;
  /** Optional concise Arabic title override */
  title?: string;
}

interface UserSafeBoundaryState {
  hasError: boolean;
  isRetrying: boolean;
  isReconnecting: boolean;
  retryCount: number;
  autoRetryCount: number;
  remountKey: number;
  dismissed: boolean;
  detailsOpen: boolean;
  browserOffline: boolean;
  errorCategory: BoundaryErrorCategory;
  errorDigest: string;
  errorTimestamp: string;
  chunkReloadBlocked: boolean;
}

const DEFAULT_AUTO_RETRY_MAX = 3;
const RECONNECT_DEBOUNCE_MS = 650;
const MANUAL_RETRY_FEEDBACK_MS = 220;
const HEALTHY_RESET_MS = 10_000;

function isNetworkLikeError(error: Error | null): boolean {
  if (!error) return false;
  const text = `${error.name || ""} ${error.message || ""}`;
  return (
    /Failed to fetch/i.test(text) ||
    /NetworkError/i.test(text) ||
    /ERR_NETWORK/i.test(text) ||
    /Load failed/i.test(text) ||
    /timeout/i.test(text) ||
    /AbortError/i.test(text) ||
    /offline/i.test(text) ||
    /ERR_INTERNET_DISCONNECTED/i.test(text)
  );
}

function classifyError(error: Error | null, currentlyOffline: boolean): BoundaryErrorCategory {
  if (error && isDynamicImportError(error)) return "CHUNK_LOAD";
  if (currentlyOffline || isNetworkLikeError(error)) return "NETWORK";
  return "RENDER";
}

function buildSafeErrorDigest(
  scope: BoundaryScope,
  sectionLabel: string,
  category: BoundaryErrorCategory,
  timestampIso: string
): string {
  const seed = `${scope}:${sectionLabel}:${category}:${timestampIso.slice(0, 16)}`;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const code = (hash >>> 0).toString(16).toUpperCase().padStart(6, "0").slice(0, 6);
  return `WS-${code}`;
}

function getCategoryLabelAr(category: BoundaryErrorCategory): string {
  if (category === "CHUNK_LOAD") return "تحديث ملفات الواجهة";
  if (category === "NETWORK") return "انقطاع اتصال مؤقت";
  return "تعثر عرض موضعي";
}

function getScopeLabelAr(scope: BoundaryScope): string {
  switch (scope) {
    case "app":
      return "واجهة النظام";
    case "module":
      return "القسم الرئيسي";
    case "panel":
      return "اللوحة الجانبية";
    case "modal":
      return "النافذة المنبثقة";
    case "widget":
      return "عنصر واجهة";
  }
}

/**
 * Unified, resilient Arabic RTL Error Boundary.
 * - Isolates errors by scope (app / module / panel / modal / widget)
 * - Prevents stuck side columns via overlayFallback + dismiss/collapse controls
 * - Auto-recovers with debounce & retry cap on network reconnect (online / sync / isOffline transition)
 * - Handles post-deploy Vite/Vercel chunk mismatches with single-session safe reload guard
 * - Never exposes raw stack traces, tokens, cookies, SQL, or PII in user-facing UI
 */
export class UserSafeBoundary extends React.Component<
  UserSafeBoundaryProps,
  UserSafeBoundaryState
> {
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private retryFeedbackTimer: ReturnType<typeof setTimeout> | null = null;
  private healthyResetTimer: ReturnType<typeof setTimeout> | null = null;
  private unsubscribeSync: (() => void) | null = null;

  constructor(props: UserSafeBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      isRetrying: false,
      isReconnecting: false,
      retryCount: 0,
      autoRetryCount: 0,
      remountKey: 0,
      dismissed: false,
      detailsOpen: false,
      browserOffline: typeof navigator !== "undefined" ? navigator.onLine === false : false,
      errorCategory: "RENDER",
      errorDigest: "",
      errorTimestamp: "",
      chunkReloadBlocked: false,
    };
  }

  static getDerivedStateFromError(): Partial<UserSafeBoundaryState> {
    return { hasError: true, dismissed: false, isRetrying: false };
  }

  componentDidMount(): void {
    if (typeof window !== "undefined") {
      window.addEventListener("online", this.handleBrowserOnline);
      window.addEventListener("offline", this.handleBrowserOffline);
    }
    this.unsubscribeSync = syncBus.subscribe((event) => {
      if (event.endpoint === "/sync/completed" && this.state.hasError && !this.state.dismissed) {
        this.scheduleAutoReconnectRecovery("sync-completed");
      }
    });
  }

  componentWillUnmount(): void {
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.handleBrowserOnline);
      window.removeEventListener("offline", this.handleBrowserOffline);
    }
    if (this.unsubscribeSync) {
      this.unsubscribeSync();
      this.unsubscribeSync = null;
    }
    this.clearTimers();
  }

  componentDidUpdate(prevProps: UserSafeBoundaryProps): void {
    // Reset cleanly when navigating to a different section / tab / modal open state
    if (prevProps.resetKey !== this.props.resetKey) {
      if (this.state.hasError || this.state.dismissed) {
        this.clearTimers();
        this.setState((prev) => ({
          hasError: false,
          dismissed: false,
          isRetrying: false,
          isReconnecting: false,
          detailsOpen: false,
          autoRetryCount: 0,
          chunkReloadBlocked: false,
          remountKey: prev.remountKey + 1,
        }));
      }
      return;
    }

    // Auto-recover when app-level network status transitions offline -> online
    if (
      prevProps.isOffline === true &&
      this.props.isOffline === false &&
      this.state.hasError &&
      !this.state.dismissed
    ) {
      this.scheduleAutoReconnectRecovery("app-online");
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    const scope = this.props.scope || "module";
    const sectionLabel = this.props.sectionLabel || "unknown";
    const currentlyOffline = Boolean(this.props.isOffline || this.state.browserOffline);
    const category = classifyError(error, currentlyOffline);
    const timestamp = new Date().toISOString();
    const digest = buildSafeErrorDigest(scope, sectionLabel, category, timestamp);

    // Clear any pending "healthy" reset timer because a new error just occurred
    if (this.healthyResetTimer) {
      clearTimeout(this.healthyResetTimer);
      this.healthyResetTimer = null;
    }

    let chunkReloadBlocked = false;
    if (category === "CHUNK_LOAD" && !currentlyOffline) {
      // Single-session reload guard (prevents infinite reload loops)
      const reloaded = triggerSingleVersionReload();
      chunkReloadBlocked = !reloaded;
    }

    this.setState({
      errorCategory: category,
      errorDigest: digest,
      errorTimestamp: timestamp,
      isReconnecting: false,
      isRetrying: false,
      chunkReloadBlocked,
    });

    // Structured, sanitized console log (never prints tokens, cookies, PII, SQL, or raw stack traces)
    if (typeof console !== "undefined") {
      const logPayload = {
        scope,
        section: sectionLabel.slice(0, 64),
        category,
        digest,
        timestamp,
        offline: currentlyOffline,
        chunkReloadBlocked,
      };
      console.warn("[WasitBoundary]", logPayload);
    }

    // Silently forward internal diagnostics to the backend error tracker
    reportClientTelemetryError({
      source: "FRONTEND_REACT",
      errorType: category === "CHUNK_LOAD" ? "ChunkLoadError" : error?.name || "ReactRenderError",
      message: error?.message || "Unexpected UI render exception",
      stackTrace: [error?.stack || "", info?.componentStack || ""].filter(Boolean).join("\n"),
      meta: {
        scope,
        sectionLabel,
        category,
        digest,
        offline: currentlyOffline,
        componentStack: (info?.componentStack || "").slice(0, 1500),
      },
    });
  }

  private clearTimers(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.retryFeedbackTimer) {
      clearTimeout(this.retryFeedbackTimer);
      this.retryFeedbackTimer = null;
    }
    if (this.healthyResetTimer) {
      clearTimeout(this.healthyResetTimer);
      this.healthyResetTimer = null;
    }
  }

  private handleBrowserOnline = (): void => {
    this.setState({ browserOffline: false });
    if (this.state.hasError && !this.state.dismissed) {
      this.scheduleAutoReconnectRecovery("browser-online");
    }
  };

  private handleBrowserOffline = (): void => {
    this.setState({ browserOffline: true, isReconnecting: false });
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  };

  private scheduleAutoReconnectRecovery(reason: string): void {
    const maxAutoRetries = this.props.autoRetryMax ?? DEFAULT_AUTO_RETRY_MAX;
    if (this.state.autoRetryCount >= maxAutoRetries) return;
    if (this.state.errorCategory === "CHUNK_LOAD" && this.state.chunkReloadBlocked) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }

    this.setState({ isReconnecting: true });
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.state.hasError || this.state.dismissed) {
        this.setState({ isReconnecting: false });
        return;
      }

      if (typeof console !== "undefined") {
        console.info("[WasitBoundary] auto-recovery", {
          scope: this.props.scope || "module",
          reason,
          attempt: this.state.autoRetryCount + 1,
          max: maxAutoRetries,
        });
      }

      this.setState((prev) => ({
        hasError: false,
        isReconnecting: false,
        isRetrying: false,
        detailsOpen: false,
        autoRetryCount: prev.autoRetryCount + 1,
        remountKey: prev.remountKey + 1,
      }));
      this.props.onRetry?.();
      this.scheduleHealthyAutoRetryReset();
    }, RECONNECT_DEBOUNCE_MS);
  }

  private scheduleHealthyAutoRetryReset(): void {
    if (this.healthyResetTimer) {
      clearTimeout(this.healthyResetTimer);
    }
    this.healthyResetTimer = setTimeout(() => {
      this.healthyResetTimer = null;
      if (!this.state.hasError && this.state.autoRetryCount > 0) {
        this.setState({ autoRetryCount: 0 });
      }
    }, HEALTHY_RESET_MS);
  }

  private handleRetry = (): void => {
    if (this.state.isRetrying) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.setState({ isRetrying: true, isReconnecting: false });

    this.retryFeedbackTimer = setTimeout(() => {
      this.retryFeedbackTimer = null;
      this.setState((prev) => ({
        hasError: false,
        isRetrying: false,
        dismissed: false,
        detailsOpen: false,
        retryCount: prev.retryCount + 1,
        remountKey: prev.remountKey + 1,
      }));
      this.props.onRetry?.();
      this.scheduleHealthyAutoRetryReset();
    }, MANUAL_RETRY_FEEDBACK_MS);
  };

  private handleFullReload = (): void => {
    this.clearTimers();
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  private handleDismiss = (): void => {
    this.clearTimers();
    this.setState({
      dismissed: true,
      isRetrying: false,
      isReconnecting: false,
      detailsOpen: false,
    });
    this.props.onDismiss?.();
  };

  private toggleDetails = (): void => {
    this.setState((prev) => ({ detailsOpen: !prev.detailsOpen }));
  };

  private getEffectiveOffline(): boolean {
    return Boolean(this.props.isOffline || this.state.browserOffline);
  }

  private getCopy(): { title: string; subtitle: string; isChunk: boolean; isOfflineNow: boolean } {
    const isOfflineNow = this.getEffectiveOffline();
    const isChunk = this.state.errorCategory === "CHUNK_LOAD";

    if (this.props.title) {
      return {
        title: this.props.title,
        subtitle: isOfflineNow
          ? "بانتظار عودة الاتصال — سنعيد المحاولة تلقائياً بمجرد استقرار الشبكة."
          : isChunk
            ? "يتوفر تحديث جديد للنظام؛ يرجى تحديث الصفحة للمتابعة بأمان."
            : "يمكنك إعادة المحاولة الآن دون فقدان أي سجل أو عملية.",
        isChunk,
        isOfflineNow,
      };
    }

    if (isChunk) {
      return {
        title: "تم تحديث النظام — يرجى إعادة تحميل الصفحة",
        subtitle: "بياناتك محفوظة بالكامل. اضغط تحديث الصفحة لتحميل النسخة الأحدث.",
        isChunk: true,
        isOfflineNow,
      };
    }

    if (isOfflineNow || this.state.errorCategory === "NETWORK") {
      return {
        title: "حدث تعثّر مؤقت في الاتصال — بياناتك محفوظة",
        subtitle: isOfflineNow
          ? "أنت غير متصل حالياً. ستتم استعادة العرض تلقائياً عند عودة الشبكة."
          : this.state.isReconnecting
            ? "جارٍ استعادة العرض تلقائياً بعد عودة الاتصال..."
            : "تعذر إكمال التحميل لحظياً؛ يمكنك المحاولة مجدداً بأمان.",
        isChunk: false,
        isOfflineNow,
      };
    }

    return {
      title: "حدث تعثّر مؤقت — بياناتك محفوظة",
      subtitle: "يمكنك إعادة المحاولة الآن أو إغلاق هذه اللوحة مؤقتاً دون التأثير على عملك.",
      isChunk: false,
      isOfflineNow,
    };
  }

  private renderTechnicalDetails(compact = false): React.ReactNode {
    if (!this.props.isAdmin || !this.state.errorDigest) return null;
    const scope = this.props.scope || "module";
    const formattedTime = this.state.errorTimestamp
      ? this.state.errorTimestamp.replace("T", " ").slice(0, 19)
      : "—";

    return (
      <div className={compact ? "pt-1.5 border-t border-slate-100" : "pt-2 border-t border-slate-100 text-start"}>
        <button
          type="button"
          onClick={this.toggleDetails}
          aria-expanded={this.state.detailsOpen}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-[#17243A] transition-colors cursor-pointer"
        >
          <span>تفاصيل تقنية</span>
          {this.state.detailsOpen ? (
            <ChevronUp className="w-3 h-3" />
          ) : (
            <ChevronDown className="w-3 h-3" />
          )}
        </button>
        {this.state.detailsOpen && (
          <dl className="mt-2 rounded-lg bg-[#F2F5F8] border border-slate-200/80 px-2.5 py-2 text-[11px] text-slate-600 space-y-1 text-start">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-400">النطاق</dt>
              <dd className="font-medium text-[#17243A]">{getScopeLabelAr(scope)}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-400">التصنيف</dt>
              <dd className="font-medium text-[#17243A]">
                {getCategoryLabelAr(this.state.errorCategory)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-400">رمز المرجع</dt>
              <dd className="font-mono font-semibold text-[#167D83]" dir="ltr">
                {this.state.errorDigest}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-400">الوقت (UTC)</dt>
              <dd className="font-mono text-slate-500" dir="ltr">
                {formattedTime}
              </dd>
            </div>
          </dl>
        )}
      </div>
    );
  }

  private renderStatusIcon(isChunk: boolean, isOfflineNow: boolean, sizeClass = "w-5 h-5"): React.ReactNode {
    if (isOfflineNow) return <WifiOff className={sizeClass} />;
    if (isChunk) return <RotateCw className={sizeClass} />;
    return <ShieldCheck className={sizeClass} />;
  }

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return (
        <React.Fragment key={this.state.remountKey}>{this.props.children}</React.Fragment>
      );
    }

    if (this.state.dismissed) {
      return null;
    }

    const scope = this.props.scope || "module";
    const overlayFallback = Boolean(this.props.overlayFallback);
    const { title, subtitle, isChunk, isOfflineNow } = this.getCopy();
    const canDismiss = scope === "panel" || scope === "modal" || scope === "widget";
    const showReload = isChunk || scope === "app" || this.state.retryCount > 0;
    const isBusy = this.state.isRetrying || this.state.isReconnecting;

    // 1. Compact Widget Strip
    if (scope === "widget") {
      const strip = (
        <div
          dir="rtl"
          role="status"
          className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200/95 bg-white text-xs text-[#17243A] shadow-sm max-w-[calc(100vw-2rem)] ${
            overlayFallback ? "fixed bottom-20 left-4 lg:bottom-5 lg:left-5 z-[120]" : ""
          }`}
        >
          <span className="w-6 h-6 rounded-lg bg-[#F0F8F8] text-[#167D83] flex items-center justify-center shrink-0">
            {this.renderStatusIcon(isChunk, isOfflineNow, "w-3.5 h-3.5")}
          </span>
          <span className="truncate font-medium">{title}</span>
          <button
            type="button"
            disabled={isBusy}
            onClick={isChunk ? this.handleFullReload : this.handleRetry}
            className="inline-flex items-center gap-1 text-[#167D83] font-bold hover:underline shrink-0 cursor-pointer disabled:opacity-60"
          >
            {isBusy && <Loader2 className="w-3 h-3 animate-spin" />}
            <span>{isChunk ? "تحديث" : "إعادة المحاولة"}</span>
          </button>
          {canDismiss && (
            <button
              type="button"
              onClick={this.handleDismiss}
              aria-label="إغلاق"
              title="إغلاق"
              className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      );
      return strip;
    }

    // 2. Side Panel / Drawer Fallback (floating when overlayFallback=true so it NEVER steals flex width)
    if (scope === "panel") {
      const panelCard = (
        <div
          dir="rtl"
          role="alert"
          className={
            overlayFallback
              ? "fixed bottom-20 left-4 lg:bottom-6 lg:left-6 z-[120] w-[calc(100vw-2rem)] max-w-[360px] bg-white border border-slate-200/95 rounded-2xl shadow-xl p-4 space-y-3 text-[#17243A]"
              : "w-full bg-white border border-slate-200/95 rounded-2xl shadow-sm p-4 space-y-3 text-[#17243A]"
          }
        >
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                  isOfflineNow
                    ? "bg-amber-50 border-amber-200 text-amber-600"
                    : "bg-[#F0F8F8] border-[#167D83]/25 text-[#167D83]"
                }`}
              >
                {this.renderStatusIcon(isChunk, isOfflineNow, "w-4.5 h-4.5")}
              </div>
              <div className="min-w-0 space-y-0.5">
                <h3 className="text-sm font-bold text-[#17243A] leading-snug">{title}</h3>
                <p className="text-[11px] text-slate-500 leading-relaxed">{subtitle}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={this.handleDismiss}
              aria-label="طي اللوحة"
              title="طي اللوحة"
              className="p-1.5 rounded-lg text-slate-400 hover:text-[#17243A] hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={this.handleRetry}
              className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-lg bg-[#167D83] hover:bg-[#12666B] text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-70"
            >
              {isBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{this.state.isReconnecting ? "جارٍ الاستعادة..." : "إعادة المحاولة"}</span>
            </button>

            {showReload && (
              <button
                type="button"
                onClick={this.handleFullReload}
                className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#17243A] text-xs font-semibold transition-colors cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>تحديث الصفحة</span>
              </button>
            )}

            <button
              type="button"
              onClick={this.handleDismiss}
              className="ms-auto inline-flex items-center justify-center min-h-[36px] px-2.5 py-1.5 rounded-lg text-slate-500 hover:text-[#17243A] hover:bg-slate-100 text-xs font-medium transition-colors cursor-pointer"
            >
              طي
            </button>
          </div>

          {this.renderTechnicalDetails(true)}
        </div>
      );
      return panelCard;
    }

    // 3. Modal Fallback (centered card with close button)
    if (scope === "modal") {
      const card = (
        <div
          dir="rtl"
          role="alert"
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-md bg-white border border-slate-200/95 rounded-2xl p-5 sm:p-6 shadow-xl space-y-4 text-[#17243A]"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                  isOfflineNow
                    ? "bg-amber-50 border-amber-200 text-amber-600"
                    : "bg-[#F0F8F8] border-[#167D83]/25 text-[#167D83]"
                }`}
              >
                {this.renderStatusIcon(isChunk, isOfflineNow, "w-5 h-5")}
              </div>
              <div className="space-y-1">
                <h2 className="text-sm sm:text-base font-bold text-[#17243A] leading-snug">
                  {title}
                </h2>
                <p className="text-xs text-slate-500 leading-relaxed">{subtitle}</p>
              </div>
            </div>
            {this.props.onDismiss && (
              <button
                type="button"
                onClick={this.handleDismiss}
                aria-label="إغلاق"
                title="إغلاق"
                className="p-1.5 rounded-lg text-slate-400 hover:text-[#17243A] hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={this.handleRetry}
              className="inline-flex items-center justify-center gap-2 min-h-[38px] px-4 py-2 rounded-lg bg-[#167D83] hover:bg-[#12666B] text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-70"
            >
              {isBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{this.state.isReconnecting ? "جارٍ الاستعادة..." : "إعادة المحاولة"}</span>
            </button>

            {showReload && (
              <button
                type="button"
                onClick={this.handleFullReload}
                className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#17243A] text-xs font-semibold transition-colors cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>تحديث الصفحة</span>
              </button>
            )}

            {this.props.onDismiss && (
              <button
                type="button"
                onClick={this.handleDismiss}
                className="ms-auto inline-flex items-center justify-center min-h-[38px] px-3 py-2 rounded-lg text-slate-500 hover:text-[#17243A] hover:bg-slate-100 text-xs font-medium transition-colors cursor-pointer"
              >
                إغلاق
              </button>
            )}
          </div>

          {this.renderTechnicalDetails(true)}
        </div>
      );

      if (overlayFallback) {
        return (
          <div
            className="fixed inset-0 z-[125] flex items-center justify-center bg-[#0F2033]/50 p-4 backdrop-blur-[1px]"
            onClick={this.props.onDismiss ? this.handleDismiss : undefined}
          >
            {card}
          </div>
        );
      }

      return <div className="w-full py-4 flex items-center justify-center">{card}</div>;
    }

    // 4. Module / App Scope Fallback
    const isAppScope = scope === "app";
    return (
      <div
        dir="rtl"
        role="alert"
        className={
          isAppScope
            ? "min-h-screen bg-[#F2F5F8] flex items-center justify-center p-4 sm:p-6 text-[#17243A]"
            : "w-full py-8 sm:py-10 px-4 flex items-center justify-center text-[#17243A]"
        }
      >
        <div className="max-w-md w-full bg-white border border-slate-200/95 rounded-2xl p-6 sm:p-7 text-center shadow-sm space-y-4">
          <div
            className={`w-12 h-12 mx-auto rounded-xl border flex items-center justify-center ${
              isOfflineNow
                ? "bg-amber-50 border-amber-200 text-amber-600"
                : "bg-[#F0F8F8] border-[#167D83]/25 text-[#167D83]"
            }`}
          >
            {this.renderStatusIcon(isChunk, isOfflineNow, "w-6 h-6")}
          </div>

          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-[#17243A] leading-snug">{title}</h2>
            <p className="text-xs text-slate-500 leading-relaxed">{subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={isBusy}
              onClick={this.handleRetry}
              className="inline-flex items-center justify-center gap-2 min-h-[40px] px-5 py-2 rounded-lg bg-[#167D83] hover:bg-[#12666B] text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-70"
            >
              {isBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>
                {this.state.isReconnecting ? "جارٍ الاستعادة..." : "إعادة المحاولة الآن"}
              </span>
            </button>

            {showReload && (
              <button
                type="button"
                onClick={this.handleFullReload}
                className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#17243A] text-xs font-semibold transition-colors cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>تحديث الصفحة</span>
              </button>
            )}
          </div>

          {this.renderTechnicalDetails(false)}
        </div>
      </div>
    );
  }
}
