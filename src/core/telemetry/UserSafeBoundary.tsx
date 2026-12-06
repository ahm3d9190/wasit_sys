import React from "react";
import { RefreshCw, ShieldCheck } from "lucide-react";
import { reportClientTelemetryError } from "./errorTracker.ts";

export interface UserSafeBoundaryProps {
  children: React.ReactNode;
  /**
   * "app"    = full-viewport fallback (root shell)
   * "module" = inline workspace card (keeps sidebar & top header usable)
   * "widget" = compact quiet strip (for drawers, bells, search modals)
   */
  scope?: "app" | "module" | "widget";
  /** Automatically resets boundary when the user switches module/screen */
  resetKey?: string | number | null;
  /** Internal telemetry tag (never displayed to agency staff) */
  sectionLabel?: string;
}

interface UserSafeBoundaryState {
  hasError: boolean;
  retryCount: number;
}

/**
 * User-Facing Runtime Error Shield:
 * Guarantees that agency users NEVER see a blank white screen, raw JavaScript exception,
 * or stack trace. Silently forwards exact file/line coordinates to the internal error tracker
 * while presenting a calm, branded Arabic recovery card with an instant retry action.
 */
export class UserSafeBoundary extends React.Component<
  UserSafeBoundaryProps,
  UserSafeBoundaryState
> {
  constructor(props: UserSafeBoundaryProps) {
    super(props);
    this.state = { hasError: false, retryCount: 0 };
  }

  static getDerivedStateFromError(): Partial<UserSafeBoundaryState> {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: UserSafeBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    reportClientTelemetryError({
      source: "FRONTEND_REACT",
      errorType: error?.name || "ReactRenderError",
      message: error?.message || "Unexpected UI render exception",
      stackTrace: [error?.stack || "", info?.componentStack || ""].filter(Boolean).join("\n"),
      meta: {
        scope: this.props.scope || "module",
        sectionLabel: this.props.sectionLabel || "unknown",
        componentStack: (info?.componentStack || "").slice(0, 1500),
      },
    });
  }

  private handleRetry = (): void => {
    this.setState((prev) => ({ hasError: false, retryCount: prev.retryCount + 1 }));
  };

  private handleFullReload = (): void => {
    this.setState({ hasError: false });
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const scope = this.props.scope || "module";

    if (scope === "widget") {
      return (
        <div
          dir="rtl"
          role="status"
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-[#17243A] shadow-xs"
        >
          <ShieldCheck className="w-3.5 h-3.5 text-[#167D83] shrink-0" />
          <span className="truncate">
            حدث تعثّر مؤقت — بياناتك محفوظة
          </span>
          <button
            type="button"
            onClick={this.handleRetry}
            className="text-[#167D83] font-bold hover:underline shrink-0 cursor-pointer"
          >
            إعادة المحاولة
          </button>
        </div>
      );
    }

    const isAppScope = scope === "app";

    return (
      <div
        dir="rtl"
        role="alert"
        className={
          isAppScope
            ? "min-h-screen bg-[#F2F5F8] flex items-center justify-center p-4 sm:p-6 text-[#17243A]"
            : "w-full py-10 px-4 flex items-center justify-center text-[#17243A]"
        }
      >
        <div className="max-w-md w-full bg-white border border-slate-200/95 rounded-2xl p-6 sm:p-7 text-center shadow-sm space-y-4">
          <div className="w-12 h-12 mx-auto rounded-xl bg-[#F0F8F8] border border-[#167D83]/25 text-[#167D83] flex items-center justify-center">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-[#17243A] leading-snug">
              حدث تعثّر مؤقت أثناء عرض هذه الجزئية — جميع بياناتك محفوظة بأمان
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              يمكنك المحاولة مجدداً فوراً دون فقدان أي سجل أو عملية مسجّلة في النظام.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={this.handleRetry}
              className="inline-flex items-center justify-center gap-2 min-h-[40px] px-5 py-2 rounded-lg bg-[#167D83] hover:bg-[#12666B] text-white text-xs font-bold transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>إعادة المحاولة الآن</span>
            </button>
            {isAppScope && this.state.retryCount > 0 && (
              <button
                type="button"
                onClick={this.handleFullReload}
                className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#17243A] text-xs font-semibold transition-colors cursor-pointer"
              >
                <span>تحديث الصفحة</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
