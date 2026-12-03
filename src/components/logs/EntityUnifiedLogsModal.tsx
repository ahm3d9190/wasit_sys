import React from "react";
import { ExternalLink, UserCheck } from "lucide-react";
import { useI18n } from "../../i18n.tsx";
import type { NavigationFilter } from "../../lib/navFocus.ts";
import type { EntityActivityType } from "../../shared/types.ts";
import { Modal } from "../ui.tsx";
import { EntityActivityLogPanel } from "./EntityActivityLogPanel.tsx";

export interface UnifiedLogEntityTarget {
  entityType: EntityActivityType;
  entityId: string;
  entityName: string;
  entityCode?: string | null;
  targetSection?: "candidates" | "customers" | "office" | "finance" | "requests";
}

const ENTITY_TYPE_BADGE: Record<EntityActivityType, { ar: string; en: string; cls: string }> = {
  client: { ar: "عميل", en: "Client", cls: "bg-teal-100 text-teal-800 border-teal-200" },
  candidate: { ar: "مرشح", en: "Candidate", cls: "bg-indigo-100 text-indigo-800 border-indigo-200" },
  employee: { ar: "موظف", en: "Employee", cls: "bg-sky-100 text-sky-800 border-sky-200" },
  manager: { ar: "مدير / مالك", en: "Owner / Manager", cls: "bg-amber-100 text-amber-900 border-amber-200" },
  system: { ar: "النظام / المزامنة", en: "System / Sync", cls: "bg-slate-100 text-slate-700 border-slate-200" },
};

export function EntityUnifiedLogsModal({
  target,
  onClose,
  onNavigate,
  onToast,
}: {
  target: UnifiedLogEntityTarget | null;
  onClose: () => void;
  onNavigate?: (section: any, filter?: NavigationFilter) => void;
  onToast?: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { t } = useI18n();
  if (!target) return null;

  const badge = ENTITY_TYPE_BADGE[target.entityType] || ENTITY_TYPE_BADGE.employee;
  const fallbackSection =
    target.targetSection ||
    (target.entityType === "candidate"
      ? "candidates"
      : target.entityType === "client"
        ? "customers"
        : "office");

  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title={target.entityName || target.entityCode || target.entityId}
      subtitle={t("السجل الموحد الشامل 360° عبر جميع أقسام النظام", "Unified 360° Activity Log across all sections")}
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${badge.cls}`}>
              <UserCheck className="w-3 h-3" />
              <span>{t(badge.ar, badge.en)}</span>
            </span>
            {target.entityCode && (
              <span dir="ltr" className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-mono text-[11px] font-bold text-[#17243A]">
                {target.entityCode}
              </span>
            )}
          </div>

          {onNavigate && target.entityType !== "system" && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigate(fallbackSection, {
                  highlight: target.entityCode || target.entityName || target.entityId,
                });
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#167D83] hover:bg-[#12666b] text-white text-xs font-bold cursor-pointer transition"
            >
              <span>{t("فتح الملف في النظام ↗", "Open File in System ↗")}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <EntityActivityLogPanel
          entityType={target.entityType}
          entityId={target.entityId}
          entityName={target.entityName}
          entityCode={target.entityCode || undefined}
          mode="360"
          defaultModule="all"
          canAddNote={target.entityType === "candidate" || target.entityType === "client" || target.entityType === "employee"}
          onToast={onToast}
        />
      </div>
    </Modal>
  );
}

