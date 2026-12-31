import React from "react";

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
  primaryAction?: React.ReactNode;
  secondaryActions?: React.ReactNode;
  actions?: React.ReactNode;
  compact?: boolean;
}

/**
 * Standardized, crush-proof RTL-safe PageHeader for all WASIT views.
 * - Protects the title block with `min-w-[260px] flex-1` and `whitespace-normal break-words`
 *   so multi-button action toolbars wrap cleanly instead of crushing the title vertically.
 * - Supports both two-tier (`primaryAction` + `secondaryActions`) and single `actions` prop.
 */
export function PageHeader({
  title,
  subtitle,
  badge,
  primaryAction,
  secondaryActions,
  actions,
  compact = false,
}: PageHeaderProps) {
  const hasTwoTier = Boolean(primaryAction || secondaryActions);

  if (hasTwoTier) {
    return (
      <div
        className={`flex flex-col gap-2.5 border-b border-slate-200/80 w-full max-w-full min-w-0 ${
          compact ? "pb-2.5 mb-2.5" : "pb-3.5 mb-4"
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2.5 sm:gap-3 w-full min-w-0">
          <div className="min-w-0 w-full sm:w-auto sm:min-w-[240px] flex-1 max-w-full">
            <div className="flex flex-wrap items-center gap-2">
              <h1
                data-tooltip={compact && subtitle ? subtitle : undefined}
                className="text-base sm:text-xl font-bold text-[#0F2933] tracking-tight whitespace-normal break-words leading-snug"
              >
                {title}
              </h1>
              {badge}
            </div>
            {subtitle && !compact && (
              <p className="text-xs text-slate-600 mt-1 max-w-3xl leading-relaxed whitespace-normal break-words">
                {subtitle}
              </p>
            )}
          </div>
          {primaryAction && (
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
              {primaryAction}
            </div>
          )}
        </div>
        {(secondaryActions || actions) && (
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 w-full min-w-0">
            {secondaryActions}
            {actions}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`flex flex-wrap items-start justify-between gap-2.5 sm:gap-3 border-b border-slate-200/80 w-full max-w-full min-w-0 ${
        compact ? "pb-2.5 mb-2.5" : "pb-3.5 mb-4"
      }`}
    >
      <div className="min-w-0 w-full sm:w-auto sm:min-w-[240px] flex-1 max-w-full">
        <div className="flex flex-wrap items-center gap-2">
          <h1
            data-tooltip={compact && subtitle ? subtitle : undefined}
            className="text-base sm:text-xl font-bold text-[#0F2933] tracking-tight whitespace-normal break-words leading-snug"
          >
            {title}
          </h1>
          {badge}
        </div>
        {subtitle && !compact && (
          <p className="text-xs text-slate-600 mt-1 max-w-3xl leading-relaxed whitespace-normal break-words">
            {subtitle}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto min-w-0 max-w-full">
          {actions}
        </div>
      )}
    </div>
  );
}

