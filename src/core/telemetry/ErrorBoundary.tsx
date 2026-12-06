import React from "react";
import { reportClientTelemetryError } from "./errorTracker";

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

/**
 * Silent production ErrorBoundary:
 * Captures React render exceptions with exact component/stack coordinates and ships them
 * to /api/telemetry/client-error while presenting a clean, stack-free Arabic recovery screen.
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    reportClientTelemetryError({
      source: "FRONTEND_REACT",
      errorType: error.name || "ReactRenderError",
      message: error.message || "Unexpected UI render exception",
      stackTrace: [error.stack || "", info.componentStack || ""].filter(Boolean).join("\n"),
      meta: { componentStack: (info.componentStack || "").slice(0, 1500) },
    });
  }

  handleReload = (): void => {
    this.setState({ hasError: false });
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-slate-50 flex items-center justify-center p-6 text-slate-900"
        >
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 text-center space-y-4">
            <div className="w-12 h-12 mx-auto rounded-lg bg-[#17243A] text-white flex items-center justify-center text-lg font-bold">
              !
            </div>
            <h1 className="text-lg font-bold text-[#17243A]">
              حدث خطأ تقني غير متوقع في الواجهة
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              تم توثيق العطل تلقائياً لدى فريق الدعم الفني دون أي تأثير على بيانات المكتب أو سجلاته. يرجى إعادة تحميل الصفحة للمتابعة.
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="w-full py-2.5 px-4 rounded-lg bg-[#167D83] hover:bg-[#12686D] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              إعادة تحميل الصفحة
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
