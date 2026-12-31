import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import { X, AlertTriangle, CheckCircle2, Info, XCircle, ArrowUpRight } from "lucide-react";
import { STATUS_LABELS, useI18n } from "../i18n.tsx";
import { sanitizeLatinNumberInput, toLatinDigits } from "../shared/latinDigits.ts";
import {
  extractEntityTargetFromText,
  jumpToEntity,
  type EntityJumpDetail,
} from "./ui/EntityJumpLink.tsx";
import { UserSafeBoundary } from "../core/telemetry/UserSafeBoundary.tsx";

let activeScrollLocks = 0;
let prevHtmlOverflow = "";
let prevBodyOverflow = "";
let prevBodyPaddingRight = "";

export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked || typeof document === "undefined") return;
    if (activeScrollLocks === 0) {
      prevHtmlOverflow = document.documentElement.style.overflow;
      prevBodyOverflow = document.body.style.overflow;
      prevBodyPaddingRight = document.body.style.paddingRight;
      const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
      document.documentElement.classList.add("modal-open");
      document.documentElement.style.overflow = "hidden";
      document.body.style.overflow = "hidden";
      if (scrollbarWidth > 0) {
        document.body.style.paddingRight = `${scrollbarWidth}px`;
      }
    }
    activeScrollLocks += 1;
    return () => {
      activeScrollLocks = Math.max(0, activeScrollLocks - 1);
      if (activeScrollLocks === 0) {
        document.documentElement.classList.remove("modal-open");
        document.documentElement.style.overflow = prevHtmlOverflow;
        document.body.style.overflow = prevBodyOverflow;
        document.body.style.paddingRight = prevBodyPaddingRight;
      }
    };
  }, [locked]);
}

export function formatSar(amount: number, lang: "ar" | "en" = "ar"): string {
  const formatted = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);
  return lang === "ar" ? `${formatted} ر.س` : `SAR ${formatted}`;
}

export function formatDateTime(iso: string | null | undefined, lang: "ar" | "en" = "ar"): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString(lang === "ar" ? "ar-SA-u-nu-latn" : "en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function formatDate(iso: string | null | undefined, lang: "ar" | "en" = "ar"): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString(lang === "ar" ? "ar-SA-u-nu-latn" : "en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return iso;
  }
}

/**
 * Zero-Pill semantic status text (follows frontend-design constitution:
 * crisp typographic signal without heavy pill capsules).
 */
export function StatusText({ status, className = "" }: { status: string; className?: string }) {
  const { lang } = useI18n();
  const meta = STATUS_LABELS[status] || { ar: status, en: status, tone: "neutral" as const };
  const toneCls: Record<string, string> = {
    neutral: "text-slate-600",
    info: "text-[#0F766E]",
    success: "text-emerald-700",
    warn: "text-amber-700",
    danger: "text-rose-700",
  };
  const dotCls: Record<string, string> = {
    neutral: "bg-slate-400",
    info: "bg-[#0F766E]",
    success: "bg-emerald-600",
    warn: "bg-amber-600",
    danger: "bg-rose-600",
  };
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${toneCls[meta.tone]} ${className}`}>
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotCls[meta.tone]}`} />
      <span>{lang === "ar" ? meta.ar : meta.en}</span>
    </span>
  );
}

export { PageHeader, PageHeader as WasitPageHeader, type PageHeaderProps } from "./ui/PageHeader.tsx";
export {
  WasitActionButton,
  WasitCard,
  WasitTabBar,
  WasitStatusBadge,
  WasitEmptyState,
  WasitLoadingState,
  WasitErrorState,
  WasitDataTable,
  type WasitActionButtonProps,
  type WasitButtonVariant,
  type WasitButtonSize,
  type WasitCardProps,
  type WasitTabItem,
  type WasitTableColumn,
} from "./ui/WasitPrimitives.tsx";

export function KpiCard({
  label,
  value,
  meta,
  accent = "navy",
  onClick,
}: {
  label: string;
  value: string | number;
  meta?: string;
  accent?: "navy" | "teal" | "gold" | "danger" | "emerald";
  onClick?: () => void;
}) {
  const valColor: Record<string, string> = {
    navy: "text-[#0F2933]",
    teal: "text-[#0F766E]",
    gold: "text-[#C9A227]",
    danger: "text-rose-700",
    emerald: "text-emerald-700",
  };
  const Comp = onClick ? "button" : "div";
  return (
    <Comp
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={`bg-white border border-slate-200/90 rounded-xl p-3 sm:p-4 text-start transition-colors min-w-0 overflow-hidden ${
        onClick ? "hover:border-[#0F766E]/60 cursor-pointer" : ""
      }`}
    >
      <div className="text-[11px] sm:text-xs font-medium text-slate-500 leading-snug line-clamp-2" title={label}>
        {label}
      </div>
      <div
        className={`text-lg sm:text-2xl font-bold tabular-nums mt-1 sm:mt-1.5 truncate ${valColor[accent]}`}
        title={String(value)}
      >
        {value}
      </div>
      {meta && (
        <div className="text-[11px] sm:text-xs text-slate-500 mt-1 sm:mt-1.5 truncate" title={meta}>
          {meta}
        </div>
      )}
    </Comp>
  );
}

export function TabStrip<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: Array<{ key: T; label: string; count?: number }>;
  active: T;
  onChange: (key: T) => void;
}) {
  return (
    <div className="flex items-center gap-1 border-b border-slate-200 mb-4 sm:mb-5 overflow-x-auto pb-px">
      {tabs.map((tab) => {
        const isActive = tab.key === active;
        return (
          <button
            key={tab.key}
            type="button"
            onClick={() => onChange(tab.key)}
            className={`min-h-[42px] px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
              isActive
                ? "border-[#0F766E] text-[#0F2933]"
                : "border-transparent text-slate-500 hover:text-[#0F2933]"
            }`}
          >
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span className="ms-1.5 text-[11px] sm:text-xs tabular-nums text-slate-400">({tab.count})</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function InlineAlert({
  tone = "info",
  title,
  children,
}: {
  tone?: "info" | "warn" | "danger" | "success";
  title?: React.ReactNode;
  children: React.ReactNode;
}) {
  const styles: Record<string, string> = {
    info: "bg-[#F0FDFA] border-[#0F766E]/25 text-[#0F2933]",
    warn: "bg-amber-50/80 border-amber-300/70 text-amber-950",
    danger: "bg-rose-50/80 border-rose-300/70 text-rose-950",
    success: "bg-emerald-50/80 border-emerald-300/70 text-emerald-950",
  };
  const Icon =
    tone === "danger" ? XCircle : tone === "warn" ? AlertTriangle : tone === "success" ? CheckCircle2 : Info;
  const iconCls: Record<string, string> = {
    info: "text-[#0F766E]",
    warn: "text-amber-600",
    danger: "text-rose-600",
    success: "text-emerald-600",
  };
  return (
    <div className={`border rounded-xl p-3.5 flex items-start gap-3 text-sm ${styles[tone]}`}>
      <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${iconCls[tone]}`} />
      <div className="min-w-0 flex-1">
        {title && <div className="font-bold mb-0.5">{title}</div>}
        <div className="leading-relaxed">{children}</div>
      </div>
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = "max-w-xl",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  useBodyScrollLock(open);
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[110] pointer-events-auto flex items-center justify-center bg-[#0F2033]/55 p-2.5 sm:p-4 backdrop-blur-[1px] overscroll-none wasit-backdrop-enter"
      onClick={onClose}
      onWheel={(e) => {
        if (e.target === e.currentTarget) e.preventDefault();
      }}
      onTouchMove={(e) => {
        if (e.target === e.currentTarget) e.preventDefault();
      }}
    >
      <div
        className={`bg-white border border-slate-200/90 rounded-2xl shadow-2xl w-[95vw] sm:w-full ${maxWidth} max-h-[90dvh] flex flex-col overflow-hidden pointer-events-auto wasit-modal-enter`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative flex items-start gap-3 px-4 sm:px-5 py-3.5 sm:py-4 pe-12 sm:pe-12 border-b border-slate-200/80 bg-gradient-to-l from-teal-50/40 to-white dark:from-slate-800/90 dark:to-slate-900 shrink-0">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-bold text-[#0F2933] leading-snug">{title}</h2>
            {subtitle && <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3 end-3 min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 sm:p-5 overflow-y-auto overscroll-contain flex-1 min-w-0">
          <UserSafeBoundary
            scope="modal"
            sectionLabel={title}
            resetKey={open ? title : "closed"}
            onDismiss={onClose}
          >
            {children}
          </UserSafeBoundary>
        </div>
      </div>
    </div>,
    document.body
  );
}

export function Field({
  label,
  required,
  hint,
  tooltip,
  htmlFor,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  tooltip?: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  const labelHeader = (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5">
      <span>
        {label}
        {required && <span className="text-rose-600 ms-1">*</span>}
      </span>
      {tooltip && (
        <span
          data-tooltip={tooltip}
          className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-slate-100 text-slate-500 hover:bg-[#0F766E]/15 hover:text-[#0F766E] text-[10px] font-bold cursor-help"
        >
          ؟
        </span>
      )}
    </span>
  );

  if (htmlFor) {
    return (
      <div className="block">
        <label htmlFor={htmlFor} className="block cursor-pointer">
          {labelHeader}
        </label>
        {children}
        {hint && <span className="block text-[11px] text-slate-500 mt-1">{hint}</span>}
      </div>
    );
  }

  return (
    <label className="block">
      {labelHeader}
      {children}
      {hint && <span className="block text-[11px] text-slate-500 mt-1">{hint}</span>}
    </label>
  );
}

export const INPUT_CLS =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0F2933] placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15 transition-colors";

export function Input({
  type,
  inputMode,
  lang,
  dir,
  className = "",
  onChange,
  value,
  defaultValue,
  ...rest
}: React.InputHTMLAttributes<HTMLInputElement>) {
  const isNumberType = type === "number";
  const isNumericOrTemporal =
    isNumberType ||
    type === "date" ||
    type === "time" ||
    type === "datetime-local" ||
    inputMode === "numeric" ||
    inputMode === "decimal";

  const resolvedType = isNumberType ? "text" : type;
  const resolvedInputMode = inputMode ?? (isNumberType ? "decimal" : undefined);
  const resolvedValue =
    isNumberType && value !== undefined && value !== null ? toLatinDigits(value as string | number) : value;
  const resolvedDefaultValue =
    isNumberType && defaultValue !== undefined && defaultValue !== null
      ? toLatinDigits(defaultValue as string | number)
      : defaultValue;

  return (
    <input
      {...rest}
      type={resolvedType}
      inputMode={resolvedInputMode}
      lang={lang ?? (isNumericOrTemporal ? "en" : undefined)}
      dir={dir ?? (isNumericOrTemporal ? "ltr" : undefined)}
      value={resolvedValue}
      defaultValue={resolvedDefaultValue}
      onChange={(e) => {
        if (isNumberType || inputMode === "numeric" || inputMode === "decimal") {
          const allowDecimal = resolvedInputMode !== "numeric";
          const normalized = sanitizeLatinNumberInput(e.target.value, allowDecimal);
          if (normalized !== e.target.value) {
            e.target.value = normalized;
          }
        } else if (isNumericOrTemporal && e.target.value) {
          const normalized = toLatinDigits(e.target.value);
          if (normalized !== e.target.value) {
            e.target.value = normalized;
          }
        }
        onChange?.(e);
      }}
      className={`${INPUT_CLS} ${isNumericOrTemporal ? "tabular-nums" : ""} ${className}`.trim()}
    />
  );
}

export const BTN_PRIMARY =
  "inline-flex items-center justify-center gap-2 min-h-[40px] sm:min-h-[36px] rounded-xl bg-[#0F766E] hover:bg-[#0D655E] active:bg-[#0B534D] active:scale-[0.98] px-3.5 sm:px-4 py-1.5 text-xs sm:text-sm font-semibold text-white shadow-xs hover:shadow-sm disabled:opacity-50 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 whitespace-nowrap shrink-0 cursor-pointer";

export const BTN_TEAL =
  "inline-flex items-center justify-center gap-2 min-h-[40px] sm:min-h-[36px] rounded-xl bg-[#0F766E] hover:bg-[#0D655E] active:bg-[#0B534D] active:scale-[0.98] px-3.5 sm:px-4 py-1.5 text-xs sm:text-sm font-semibold text-white shadow-xs hover:shadow-sm disabled:opacity-50 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 whitespace-nowrap shrink-0 cursor-pointer";

export const BTN_SECONDARY =
  "inline-flex items-center justify-center gap-2 min-h-[40px] sm:min-h-[36px] rounded-xl border border-[#E2E8F0] bg-white px-3 sm:px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-[#0F2933] hover:bg-[#F0FDFA] hover:border-[#0F766E]/40 active:scale-[0.98] disabled:opacity-50 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/35 whitespace-nowrap shrink-0 cursor-pointer";

export const BTN_DANGER =
  "inline-flex items-center justify-center gap-2 min-h-[40px] sm:min-h-[36px] rounded-xl bg-rose-600 px-3 sm:px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-white hover:bg-rose-700 active:scale-[0.98] disabled:opacity-50 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/35 whitespace-nowrap shrink-0 cursor-pointer";

export function EmptyState({ message }: { message: string }) {
  return (
    <div className="py-10 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl bg-slate-50/40">
      {message}
    </div>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel,
  cancelLabel,
  tone = "danger",
  loading = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "warn";
  loading?: boolean;
}) {
  const { t } = useI18n();
  if (!open) return null;
  return (
    <Modal open={open} onClose={onClose} title={title} maxWidth="max-w-md">
      <div className="space-y-4">
        <div
          className={`flex items-start gap-3 p-3.5 rounded-xl border text-sm ${
            tone === "danger"
              ? "bg-rose-50/80 border-rose-200 text-rose-950"
              : "bg-amber-50/80 border-amber-200 text-amber-950"
          }`}
        >
          <AlertTriangle
            className={`w-5 h-5 shrink-0 mt-0.5 ${tone === "danger" ? "text-rose-600" : "text-amber-600"}`}
          />
          <p className="leading-relaxed">{message}</p>
        </div>
        <div className="flex items-center justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} disabled={loading} className={BTN_SECONDARY}>
            {cancelLabel || t("إلغاء", "Cancel")}
          </button>
          <button
            type="button"
            onClick={() => void onConfirm()}
            disabled={loading}
            className={tone === "danger" ? BTN_DANGER : BTN_PRIMARY}
          >
            {loading ? t("جارٍ التنفيذ...", "Processing...") : confirmLabel || t("تأكيد الحذف", "Confirm Delete")}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export interface ToastItem {
  id: string;
  tone: "success" | "error" | "info" | "warning";
  message: string;
  target?: EntityJumpDetail;
}

export function ToastHost({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-4 left-1/2 -translate-x-1/2 z-[120] flex flex-col items-center gap-2.5 w-full max-w-md px-4 pointer-events-none"
    >
      {toasts.map((item) => {
        const variant =
          item.tone === "error"
            ? {
                card: "bg-rose-50/95 border-rose-300 text-rose-950",
                badge: "bg-rose-600 text-white",
                Icon: XCircle,
              }
            : item.tone === "warning"
              ? {
                  card: "bg-amber-50/95 border-amber-300 text-amber-950",
                  badge: "bg-amber-500 text-white",
                  Icon: AlertTriangle,
                }
              : item.tone === "info"
                ? {
                    card: "bg-[#0f2933]/95 border-teal-500/30 text-white",
                    badge: "bg-teal-500/20 text-teal-300",
                    Icon: Info,
                  }
                : {
                    card: "bg-white/95 border-teal-200 text-slate-800",
                    badge: "bg-teal-600 text-white",
                    Icon: CheckCircle2,
                  };
        const { Icon } = variant;
        const resolvedTarget = item.target || extractEntityTargetFromText(item.message);
        const isClickable = Boolean(resolvedTarget);
        return (
          <div
            key={item.id}
            role={isClickable ? "button" : undefined}
            tabIndex={isClickable ? 0 : undefined}
            onClick={
              resolvedTarget
                ? () => {
                    jumpToEntity(resolvedTarget);
                    onDismiss(item.id);
                  }
                : undefined
            }
            onKeyDown={
              resolvedTarget
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      jumpToEntity(resolvedTarget);
                      onDismiss(item.id);
                    }
                  }
                : undefined
            }
            className={`pointer-events-auto w-full rounded-2xl shadow-xl border backdrop-blur-md px-4 py-3 flex items-center justify-between gap-3 text-sm wasit-toast-enter ${variant.card} ${
              isClickable
                ? "cursor-pointer hover:border-[#0F766E] hover:shadow-2xl hover:ring-2 hover:ring-[#C9A227]/35 transition"
                : ""
            }`}
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <span className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${variant.badge}`}>
                <Icon className="w-4 h-4" />
              </span>
              <div className="min-w-0 flex-1 flex flex-wrap items-center gap-1.5">
                <span className="leading-snug font-semibold break-words">{item.message}</span>
                {isClickable && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-[#0F766E]/10 border border-[#0F766E]/30 px-2 py-0.5 text-[10px] font-extrabold text-[#0F766E] whitespace-nowrap">
                    <span>عرض التفاصيل</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDismiss(item.id);
              }}
              aria-label="Close"
              className="rounded-lg p-1 opacity-65 hover:opacity-100 hover:bg-black/5 transition cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
