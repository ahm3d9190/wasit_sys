import React from "react";
import { AlertCircle, Inbox, Loader2, RefreshCw } from "lucide-react";
import { STATUS_LABELS, useI18n } from "../../i18n.tsx";

export type WasitButtonVariant =
  | "primary"
  | "secondary"
  | "ghost"
  | "destructive"
  | "success"
  | "icon"
  | "table";

export type WasitButtonSize = "compact" | "default" | "large";

export interface WasitActionButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: WasitButtonVariant;
  size?: WasitButtonSize;
  loading?: boolean;
  icon?: React.ReactNode;
  tooltip?: string;
}

const BUTTON_VARIANT_CLS: Record<WasitButtonVariant, string> = {
  primary:
    "bg-[#0F766E] hover:bg-[#0D655E] active:bg-[#0B534D] text-white border border-transparent shadow-xs hover:shadow-sm",
  secondary:
    "bg-white hover:bg-[#F0FDFA] active:bg-[#CCFBF1]/50 text-[#0F2933] border border-[#E2E8F0] hover:border-[#0F766E]/40",
  ghost:
    "bg-transparent hover:bg-slate-100 active:bg-slate-200/70 text-[#0F2933] border border-transparent",
  destructive:
    "bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white border border-transparent shadow-xs",
  success:
    "bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white border border-transparent shadow-xs",
  icon:
    "bg-white hover:bg-[#F0FDFA] text-[#64748B] hover:text-[#0F766E] border border-[#E2E8F0] hover:border-[#0F766E]/40",
  table:
    "bg-[#F8FAFC] hover:bg-[#F0FDFA] text-[#0F2933] hover:text-[#0F766E] border border-[#E2E8F0] hover:border-[#0F766E]/40",
};

const BUTTON_SIZE_CLS: Record<WasitButtonSize, string> = {
  compact: "min-h-[38px] sm:min-h-0 sm:h-8 px-2.5 text-xs gap-1.5 rounded-xl sm:rounded-lg",
  default: "min-h-[40px] sm:min-h-0 sm:h-9 px-3 sm:px-3.5 text-xs sm:text-sm gap-2 rounded-xl",
  large: "min-h-[42px] sm:min-h-0 sm:h-10 px-4 text-sm gap-2 rounded-xl",
};

const ICON_ONLY_SIZE_CLS: Record<WasitButtonSize, string> = {
  compact: "h-9 w-9 sm:h-8 sm:w-8 p-0 rounded-xl sm:rounded-lg",
  default: "h-10 w-10 sm:h-9 sm:w-9 p-0 rounded-xl",
  large: "h-11 w-11 sm:h-10 sm:w-10 p-0 rounded-xl",
};

export function WasitActionButton({
  variant = "secondary",
  size = "default",
  loading = false,
  icon,
  tooltip,
  disabled,
  type = "button",
  className = "",
  children,
  ...rest
}: WasitActionButtonProps) {
  const isIconOnly = variant === "icon" || (!children && Boolean(icon));
  const sizeCls = isIconOnly ? ICON_ONLY_SIZE_CLS[size] : BUTTON_SIZE_CLS[size];
  const isDisabled = Boolean(disabled || loading);

  return (
    <button
      type={type}
      disabled={isDisabled}
      data-tooltip={tooltip}
      title={tooltip || rest.title}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center font-semibold whitespace-nowrap shrink-0 transition-all duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 focus-visible:ring-offset-1 ${BUTTON_VARIANT_CLS[variant]} ${sizeCls} ${className}`.trim()}
      {...rest}
    >
      {loading ? (
        <Loader2 className="w-4 h-4 animate-spin shrink-0" strokeWidth={1.75} />
      ) : icon ? (
        <span className="inline-flex items-center justify-center shrink-0">{icon}</span>
      ) : null}
      {children}
    </button>
  );
}

export interface WasitCardProps {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  padding?: "none" | "compact" | "default";
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}

export function WasitCard({
  title,
  subtitle,
  icon,
  actions,
  padding = "default",
  className = "",
  bodyClassName = "",
  children,
}: WasitCardProps) {
  const padCls =
    padding === "none" ? "" : padding === "compact" ? "p-3 sm:p-4" : "p-4 sm:p-5";

  return (
    <section
      className={`rounded-xl border border-[#E2E8F0] bg-white shadow-xs overflow-hidden min-w-0 ${className}`.trim()}
    >
      {(title || actions) && (
        <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC]/70 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {icon && <span className="text-[#0F766E] shrink-0">{icon}</span>}
            <div className="min-w-0 flex-1">
              {title && (
                <h2 className="text-sm font-bold text-[#0F2933] leading-snug truncate">
                  {title}
                </h2>
              )}
              {subtitle && (
                <p className="text-xs text-[#64748B] mt-0.5 leading-relaxed">{subtitle}</p>
              )}
            </div>
          </div>
          {actions && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
          )}
        </div>
      )}
      <div className={`${padCls} ${bodyClassName}`.trim()}>{children}</div>
    </section>
  );
}

export interface WasitTabItem<T extends string = string> {
  key: T;
  label: string;
  count?: number;
  icon?: React.ReactNode;
  disabled?: boolean;
}

export function WasitTabBar<T extends string>({
  tabs,
  active,
  onChange,
  className = "",
}: {
  tabs: Array<WasitTabItem<T>>;
  active: T;
  onChange: (key: T) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={`flex items-center gap-1 border-b border-[#E2E8F0] overflow-x-auto max-w-full ${className}`.trim()}
    >
      {tabs.map((tab) => {
        const isActive = tab.key === active;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            disabled={tab.disabled}
            onClick={() => onChange(tab.key)}
            className={`inline-flex items-center gap-2 h-10 px-3.5 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/35 ${
              isActive
                ? "border-[#0F766E] text-[#0F2933] bg-[#F0FDFA]/50"
                : "border-transparent text-[#64748B] hover:text-[#0F2933] hover:bg-slate-50/70"
            }`}
          >
            {tab.icon && <span className="shrink-0">{tab.icon}</span>}
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span
                dir="ltr"
                className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold tabular-nums ${
                  isActive
                    ? "bg-[#0F766E] text-white"
                    : "bg-slate-100 text-[#64748B]"
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function WasitStatusBadge({
  status,
  className = "",
}: {
  status: string;
  className?: string;
}) {
  const { lang } = useI18n();
  const meta = STATUS_LABELS[status] || { ar: status, en: status, tone: "neutral" as const };
  const toneCls: Record<string, string> = {
    neutral: "bg-slate-100 text-[#64748B] border-slate-200",
    info: "bg-[#F0FDFA] text-[#0F766E] border-[#0F766E]/25",
    success: "bg-emerald-50 text-emerald-700 border-emerald-200",
    warn: "bg-[#FFFBEB] text-[#92400E] border-[#C9A227]/40",
    danger: "bg-rose-50 text-rose-700 border-rose-200",
  };
  const dotCls: Record<string, string> = {
    neutral: "bg-slate-400",
    info: "bg-[#0F766E]",
    success: "bg-emerald-600",
    warn: "bg-[#C9A227]",
    danger: "bg-rose-600",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap ${toneCls[meta.tone]} ${className}`.trim()}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotCls[meta.tone]}`} />
      <span>{lang === "ar" ? meta.ar : meta.en}</span>
    </span>
  );
}

export function WasitEmptyState({
  title,
  message,
  action,
  icon,
}: {
  title?: string;
  message: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <div className="py-10 px-4 text-center border border-dashed border-[#E2E8F0] rounded-xl bg-[#F8FAFC]/70 flex flex-col items-center justify-center gap-2">
      <div className="w-10 h-10 rounded-xl bg-white border border-[#E2E8F0] flex items-center justify-center text-[#64748B]">
        {icon || <Inbox className="w-5 h-5" strokeWidth={1.75} />}
      </div>
      {title && <div className="text-sm font-bold text-[#0F2933]">{title}</div>}
      <p className="text-xs sm:text-sm text-[#64748B] max-w-md">{message}</p>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function WasitLoadingState({
  message,
  rows = 3,
}: {
  message?: string;
  rows?: number;
}) {
  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-white p-6 space-y-3" aria-busy="true">
      {message && (
        <div className="flex items-center justify-center gap-2 text-xs font-semibold text-[#64748B] pb-1">
          <Loader2 className="w-4 h-4 animate-spin text-[#0F766E]" />
          <span>{message}</span>
        </div>
      )}
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-9 rounded-lg bg-slate-100/80 animate-pulse"
          style={{ opacity: 1 - i * 0.18 }}
        />
      ))}
    </div>
  );
}

export function WasitErrorState({
  title,
  message,
  onRetry,
  retryLabel,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  const { t } = useI18n();
  return (
    <div
      role="alert"
      className="rounded-xl border border-rose-200 bg-rose-50/80 p-4 flex flex-wrap items-center justify-between gap-3 text-rose-950"
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        <AlertCircle className="w-4 h-4 text-rose-600 mt-0.5 shrink-0" strokeWidth={1.75} />
        <div className="min-w-0">
          {title && <div className="text-xs font-bold">{title}</div>}
          <div className="text-xs leading-relaxed">{message}</div>
        </div>
      </div>
      {onRetry && (
        <WasitActionButton
          variant="secondary"
          size="compact"
          onClick={onRetry}
          icon={<RefreshCw className="w-3.5 h-3.5" />}
        >
          {retryLabel || t("إعادة المحاولة", "Retry")}
        </WasitActionButton>
      )}
    </div>
  );
}

export interface WasitTableColumn<T> {
  key: string;
  header: React.ReactNode;
  align?: "start" | "center" | "end";
  className?: string;
  render: (row: T) => React.ReactNode;
}

export function WasitDataTable<T>({
  columns,
  rows,
  rowKey,
  density = "comfortable",
  loading = false,
  error = null,
  emptyMessage,
  onRetry,
  onRowClick,
  selectedKey,
  footer,
}: {
  columns: Array<WasitTableColumn<T>>;
  rows: T[];
  rowKey: (row: T) => string;
  density?: "compact" | "comfortable";
  loading?: boolean;
  error?: string | null;
  emptyMessage: string;
  onRetry?: () => void;
  onRowClick?: (row: T) => void;
  selectedKey?: string | null;
  footer?: React.ReactNode;
}) {
  if (loading && rows.length === 0) {
    return <WasitLoadingState rows={4} />;
  }
  if (error) {
    return <WasitErrorState message={error} onRetry={onRetry} />;
  }
  if (rows.length === 0) {
    return <WasitEmptyState message={emptyMessage} />;
  }

  const cellPad = density === "compact" ? "px-3 py-2" : "px-4 py-3";

  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-bold text-[#0F2933]">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={`${cellPad} whitespace-nowrap ${
                    col.align === "end"
                      ? "text-end"
                      : col.align === "center"
                        ? "text-center"
                        : "text-start"
                  } ${col.className || ""}`}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => {
              const key = rowKey(row);
              const isSelected = selectedKey === key;
              return (
                <tr
                  key={key}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={`transition-colors ${
                    isSelected
                      ? "bg-[#F0FDFA]/80"
                      : "hover:bg-[#F0FDFA]/45"
                  } ${onRowClick ? "cursor-pointer" : ""}`}
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`${cellPad} ${
                        col.align === "end"
                          ? "text-end"
                          : col.align === "center"
                            ? "text-center"
                            : "text-start"
                      } ${col.className || ""}`}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {footer && (
        <div className="px-4 py-2.5 border-t border-[#E2E8F0] bg-[#F8FAFC]/60">
          {footer}
        </div>
      )}
    </div>
  );
}

