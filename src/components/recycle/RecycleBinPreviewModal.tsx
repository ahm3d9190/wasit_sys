import React from "react";
import { AlertTriangle, Clock, GitMerge, RotateCcw, ShieldAlert } from "lucide-react";
import { useI18n } from "../../i18n.tsx";
import type { RecycleBinEntityType } from "../../shared/types.ts";
import {
  BTN_SECONDARY,
  BTN_TEAL,
  InlineAlert,
  Modal,
  StatusText,
  formatDateTime,
} from "../ui.tsx";

export interface MissingParentItem {
  recycleId: string;
  entityType: RecycleBinEntityType;
  entityId: string;
  displayTitle: string;
}

export interface PreviewFieldRow {
  labelAr: string;
  labelEn: string;
  value: string;
  isLtr?: boolean;
  isMasked?: boolean;
}

export interface RecycleBinPreviewData {
  id: string;
  entityType: RecycleBinEntityType;
  categoryTab: string;
  entityId: string;
  displayTitle: string;
  displaySubtitle: string;
  deletionReason: string | null;
  deletedByName: string;
  deletedAt: string;
  remainingDays: number | null;
  fields: PreviewFieldRow[];
  duplicatePassportConflict: {
    candidateId: string;
    code: string;
    fullName: string;
    reasonAr: string;
    reasonEn: string;
  } | null;
  parentDependencies: MissingParentItem[];
}

export function RecycleBinPreviewModal({
  open,
  onClose,
  preview,
  loading,
  canRestore,
  restoring,
  onRestore,
}: {
  open: boolean;
  onClose: () => void;
  preview: RecycleBinPreviewData | null;
  loading: boolean;
  canRestore: boolean;
  restoring: boolean;
  onRestore: (cascadeParent: boolean) => void;
}) {
  const { lang, t } = useI18n();

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("معاينة السجل المحذوف", "Deleted Record Inspection")}
      subtitle={
        preview
          ? preview.displayTitle
          : t("مراجعة كاملة لبيانات السجل قبل قرار الاستعادة", "Full snapshot review prior to restoration")
      }
      maxWidth="max-w-2xl"
    >
      {loading ? (
        <div className="py-12 text-center text-sm text-slate-500">
          {t("جارٍ تحميل تفاصيل السجل المحذوف...", "Loading deleted record snapshot...")}
        </div>
      ) : !preview ? (
        <div className="py-8 text-center text-sm text-slate-500">
          {t("تعذر عرض بيانات السجل", "Unable to display record snapshot")}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Metadata summary header */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <StatusText status={preview.entityType} />
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 tabular-nums">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                {preview.remainingDays === null ? (
                  <span>{t("احتفاظ دائم (بدون حذف تلقائي)", "Permanent retention")}</span>
                ) : (
                  <span>
                    {t(
                      `متبقي ${preview.remainingDays} يوماً قبل الحذف التلقائي`,
                      `${preview.remainingDays} days left before auto-purge`
                    )}
                  </span>
                )}
              </span>
            </div>
            <div className="text-base font-bold text-[#17243A]">{preview.displayTitle}</div>
            {preview.displaySubtitle && (
              <div className="text-xs text-slate-600">{preview.displaySubtitle}</div>
            )}
            <div className="pt-2 border-t border-slate-200/80 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-600">
              <div>
                <span className="text-slate-400">{t("حُذف بواسطة:", "Deleted By:")} </span>
                <span className="font-semibold text-[#17243A]">{preview.deletedByName}</span>
              </div>
              <div>
                <span className="text-slate-400">{t("تاريخ الحذف:", "Deleted At:")} </span>
                <span dir="ltr" className="font-mono tabular-nums text-[#17243A] inline-block">
                  {formatDateTime(preview.deletedAt, lang)}
                </span>
              </div>
              <div className="sm:col-span-2">
                <span className="text-slate-400">{t("سبب الحذف:", "Deletion Reason:")} </span>
                <span className="font-medium text-[#17243A]">
                  {preview.deletionReason || t("غير محدد", "Not specified")}
                </span>
              </div>
            </div>
          </div>

          {/* Conflict / Dependency warnings */}
          {preview.duplicatePassportConflict && (
            <InlineAlert
              tone="danger"
              title={t("تعارض رقم جواز السفر — تعذر الاستعادة", "Duplicate Passport Conflict")}
            >
              {lang === "ar"
                ? preview.duplicatePassportConflict.reasonAr
                : preview.duplicatePassportConflict.reasonEn}
            </InlineAlert>
          )}

          {preview.parentDependencies.length > 0 && (
            <InlineAlert
              tone="warn"
              title={t("تنبيه السجل المرتبط في سلة المهملات", "Parent Record Deleted Alert")}
            >
              <div className="space-y-1.5">
                <p>
                  {t(
                    "هذا السجل يتبع لسجلات مرتبطة موجودة حالياً في سلة المهملات. يجب استعادة السجل المرتبط مع هذا السجل للحفاظ على سلامة الترابط:",
                    "This record depends on deleted parent records currently in the Recycle Bin. Cascade restore is required to maintain data integrity:"
                  )}
                </p>
                <ul className="list-disc ps-5 text-xs font-semibold space-y-0.5">
                  {preview.parentDependencies.map((dep) => (
                    <li key={dep.recycleId}>{dep.displayTitle}</li>
                  ))}
                </ul>
              </div>
            </InlineAlert>
          )}

          {/* Record fields table (respecting RBAC field masking) */}
          <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-bold text-[#17243A]">
                {t("محتويات السجل المحفوظة", "Preserved Record Snapshot")}
              </span>
              {preview.fields.some((f) => f.isMasked) && (
                <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 font-medium">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  {t("تُطبَّق سياسة حجب البيانات الحساسة", "Field masking policy active")}
                </span>
              )}
            </div>
            <div className="divide-y divide-slate-100">
              {preview.fields.map((field, idx) => (
                <div
                  key={`${field.labelEn}-${idx}`}
                  className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-sm"
                >
                  <span className="text-xs font-semibold text-slate-500">
                    {lang === "ar" ? field.labelAr : field.labelEn}
                  </span>
                  <span
                    dir={field.isLtr ? "ltr" : undefined}
                    className={`font-medium text-[#17243A] break-words ${
                      field.isLtr ? "font-mono tabular-nums text-xs sm:text-sm" : ""
                    }`}
                  >
                    {field.value}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200">
            <button type="button" onClick={onClose} className={BTN_SECONDARY}>
              {t("إغلاق", "Close")}
            </button>
            {canRestore && !preview.duplicatePassportConflict && (
              preview.parentDependencies.length > 0 ? (
                <button
                  type="button"
                  disabled={restoring}
                  onClick={() => onRestore(true)}
                  className={BTN_TEAL}
                >
                  <GitMerge className="w-4 h-4" />
                  <span>
                    {restoring
                      ? t("جارٍ الاستعادة المترابطة...", "Cascade restoring...")
                      : t("استعادة السجل مع السجل المرتبط به", "Restore with Linked Parent")}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={restoring}
                  onClick={() => onRestore(false)}
                  className={BTN_TEAL}
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>
                    {restoring ? t("جارٍ الاستعادة...", "Restoring...") : t("استعادة السجل", "Restore Record")}
                  </span>
                </button>
              )
            )}
            {preview.duplicatePassportConflict && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700">
                <AlertTriangle className="w-4 h-4" />
                {t("الاستعادة محجوبة لتعارض رقم الجواز", "Restore blocked by passport conflict")}
              </span>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
