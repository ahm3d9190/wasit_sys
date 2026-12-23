import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BookmarkPlus, Minus, Plus, Trash2 } from "lucide-react";
import {
  calculateAccountingTotals,
  normalizeTaxMode,
  type FinanceLineItem,
  type FinanceTaxSummary,
  type TaxMode,
} from "../../shared/taxCalculator.ts";
import { useI18n } from "../../i18n";
import { formatSarAmount } from "../../lib/financeSmartFilter.ts";
import { sanitizeLatinNumberInput, toLatinDigits } from "../../shared/latinDigits.ts";
import { normalizeArabicSearch } from "../../shared/referenceCatalog.ts";
import {
  addLineItemTag,
  getLineItemTags,
  removeLineItemTag,
  subscribeLineItemTags,
} from "../../shared/lineItemTagsStore.ts";

export interface SmartTaxLineItemsBuilderProps {
  items: FinanceLineItem[];
  taxMode: TaxMode;
  customPerItemVat: boolean;
  vatRate?: number;
  layout?: "stacked" | "two-column";
  rightTopSlot?: React.ReactNode;
  rightBottomSlot?: React.ReactNode;
  leftActionsSlot?: React.ReactNode;
  onChange: (next: {
    items: FinanceLineItem[];
    taxMode: TaxMode;
    customPerItemVat: boolean;
    summary: FinanceTaxSummary;
  }) => void;
}

export function createDefaultLineItem(amount = 0, note = ""): FinanceLineItem {
  return {
    id:
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `li-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    amount,
    note,
    addVatOverride: false,
  };
}

export function SmartTaxLineItemsBuilder({
  items,
  taxMode,
  customPerItemVat,
  vatRate = 0.15,
  layout = "stacked",
  rightTopSlot,
  rightBottomSlot,
  leftActionsSlot,
  onChange,
}: SmartTaxLineItemsBuilderProps) {
  const { t } = useI18n();
  const [draftAmounts, setDraftAmounts] = useState<Record<string, string>>({});
  const [tags, setTags] = useState<string[]>(() => getLineItemTags());
  const [openTagRowId, setOpenTagRowId] = useState<string | null>(null);
  const [focusedRowId, setFocusedRowId] = useState<string | null>(null);
  const [activeTagIdx, setActiveTagIdx] = useState(0);
  const [portalPos, setPortalPos] = useState<{ bottom: number; left: number; width: number } | null>(null);
  const noteWrapRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const noteInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const amountInputRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const portalRef = useRef<HTMLDivElement | null>(null);
  const lastTabTimestampRef = useRef<number>(0);

  useEffect(() => subscribeLineItemTags(setTags), []);

  const updatePortalPos = useCallback((rowId: string | null) => {
    if (!rowId || typeof window === "undefined") {
      setPortalPos(null);
      return;
    }
    const el = noteInputRefs.current[rowId];
    if (!el) {
      setPortalPos(null);
      return;
    }
    const rect = el.getBoundingClientRect();
    setPortalPos({
      bottom: Math.max(8, window.innerHeight - rect.top + 6),
      left: Math.max(8, Math.min(rect.left, window.innerWidth - Math.max(240, rect.width) - 8)),
      width: Math.max(240, rect.width),
    });
  }, []);

  useEffect(() => {
    if (!openTagRowId) {
      setPortalPos(null);
      return;
    }
    updatePortalPos(openTagRowId);
    const onReposition = () => updatePortalPos(openTagRowId);
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const wrap = noteWrapRefs.current[openTagRowId];
      if (
        (!wrap || !wrap.contains(target)) &&
        (!portalRef.current || !portalRef.current.contains(target))
      ) {
        setOpenTagRowId(null);
      }
    };
    document.addEventListener("mousedown", onOutside);
    window.addEventListener("scroll", onReposition, true);
    window.addEventListener("resize", onReposition);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      window.removeEventListener("scroll", onReposition, true);
      window.removeEventListener("resize", onReposition);
    };
  }, [openTagRowId, updatePortalPos]);

  const safeItems = items.length > 0 ? items : [createDefaultLineItem(0, "")];
  const normalizedMode = normalizeTaxMode(taxMode);
  const effectiveCustom = normalizedMode === "INCLUSIVE_VAT" ? true : false;
  const summary = calculateAccountingTotals(safeItems, normalizedMode, vatRate, effectiveCustom);
  const displayVatRate = vatRate > 1 ? Math.round(vatRate) : Math.round(Math.max(0, vatRate) * 100);
  const vatPercentLabel = summary.hideVatBreakdown ? displayVatRate : Math.round(summary.vatRate * 100);
  const showRowVatCheckboxes = normalizedMode === "INCLUSIVE_VAT";

  const emit = (
    nextItems: FinanceLineItem[],
    nextTaxMode: TaxMode,
    nextCustomPerItemVat: boolean
  ) => {
    const cleanMode = normalizeTaxMode(nextTaxMode);
    const normalizedCustom = cleanMode === "INCLUSIVE_VAT" ? true : false;
    const normalizedItems =
      cleanMode === "ADD_VAT" || cleanMode === "NO_BREAKDOWN"
        ? nextItems.map((row) => ({ ...row, addVatOverride: false }))
        : nextItems;
    onChange({
      items: normalizedItems,
      taxMode: cleanMode,
      customPerItemVat: normalizedCustom,
      summary: calculateAccountingTotals(
        normalizedItems,
        cleanMode,
        vatRate,
        normalizedCustom
      ),
    });
  };

  const handleAddRow = () => {
    emit([...safeItems, createDefaultLineItem(0, "")], taxMode, effectiveCustom);
  };

  const handleRemoveRow = (rowId: string) => {
    if (safeItems.length <= 1) return;
    emit(
      safeItems.filter((row) => row.id !== rowId),
      taxMode,
      effectiveCustom
    );
  };

  const handleAmountChange = (rowId: string, rawVal: string) => {
    const normalized = sanitizeLatinNumberInput(rawVal, true);
    setDraftAmounts((prev) => ({ ...prev, [rowId]: normalized }));
    const parsed = normalized === "" || normalized === "." ? 0 : Math.max(0, Number(normalized) || 0);
    emit(
      safeItems.map((row) => (row.id === rowId ? { ...row, amount: parsed } : row)),
      taxMode,
      effectiveCustom
    );
  };

  const handleNoteChange = (rowId: string, nextNote: string) => {
    emit(
      safeItems.map((row) => (row.id === rowId ? { ...row, note: nextNote } : row)),
      taxMode,
      effectiveCustom
    );
  };

  const handleToggleRowVatOverride = (rowId: string, checked: boolean) => {
    emit(
      safeItems.map((row) =>
        row.id === rowId ? { ...row, addVatOverride: checked } : row
      ),
      taxMode,
      effectiveCustom
    );
  };

  const handleSelectTaxMode = (nextMode: TaxMode) => {
    const cleanNext = normalizeTaxMode(nextMode);
    if (cleanNext === normalizedMode) return;
    if (cleanNext === "ADD_VAT") {
      emit(safeItems, "ADD_VAT", false);
    } else if (cleanNext === "NO_BREAKDOWN") {
      emit(safeItems, "NO_BREAKDOWN", false);
    } else {
      // Automatically activate per-item custom tax logic behind the scenes when INCLUSIVE_VAT is chosen
      emit(safeItems, "INCLUSIVE_VAT", true);
    }
  };

  const getMatchingTags = useMemo(() => {
    return (noteVal: string) => {
      const nq = normalizeArabicSearch(noteVal);
      if (!nq) return tags;
      return tags.filter((tag) => normalizeArabicSearch(tag).includes(nq));
    };
  }, [tags]);

  const handleAddRowAndFocus = () => {
    const newIndex = safeItems.length;
    setOpenTagRowId(null);
    handleAddRow();
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        amountInputRefs.current[newIndex]?.focus();
      });
    });
  };

  const handleDoubleTabKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): boolean => {
    if (e.key === "Tab" && !e.shiftKey) {
      const now = Date.now();
      if (lastTabTimestampRef.current > 0 && now - lastTabTimestampRef.current <= 450) {
        e.preventDefault();
        e.stopPropagation();
        lastTabTimestampRef.current = 0;
        handleAddRowAndFocus();
        return true;
      }
      lastTabTimestampRef.current = now;
    }
    return false;
  };

  const applyQuickTag = (tag: string) => {
    const targetRow =
      (focusedRowId && safeItems.find((r) => r.id === focusedRowId)) ||
      [...safeItems].reverse().find((r) => !r.note.trim()) ||
      safeItems[safeItems.length - 1];
    if (!targetRow) return;
    handleNoteChange(targetRow.id, tag);
    setOpenTagRowId(null);
  };

  const activeDropdownRow = openTagRowId
    ? safeItems.find((r) => r.id === openTagRowId) || null
    : null;
  const activeMatchingTags = activeDropdownRow ? getMatchingTags(activeDropdownRow.note) : [];
  const activeTrimmedNote = activeDropdownRow ? activeDropdownRow.note.trim() : "";
  const activeCanSaveCustomTag =
    activeTrimmedNote.length >= 2 &&
    !tags.some((existing) => normalizeArabicSearch(existing) === normalizeArabicSearch(activeTrimmedNote));

  const lineItemsPanel = (
    <div className="rounded-xl border border-[#D8E1EB] bg-[#F8FAFC] p-3 space-y-2">
      {/* Always-Visible Compact Quick-Tags Bar (never clipped) */}
      {tags.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-[#E2E8F0]">
          <span className="text-[10px] font-bold text-slate-400 whitespace-nowrap shrink-0">
            {t("وسوم سريعة:", "Quick:")}
          </span>
          {tags.slice(0, 9).map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => applyQuickTag(tag)}
              className="rounded-full border border-[#CBD5E1] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#0F2933] hover:border-[#0F766E] hover:bg-teal-50 hover:text-[#0F766E] whitespace-nowrap shrink-0 transition"
            >
              {tag}
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-12 gap-2 items-center">
        <div className="col-span-5 sm:col-span-4 text-xs font-bold text-[#334155]">
          {t("المبلغ (ر.س)", "Amount (SAR)")} *
        </div>
        <div className="col-span-7 sm:col-span-8 flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-[#334155]">
            {t("الملاحظة / البيان", "Note / Description")}
          </span>
          <div className="flex items-center gap-1.5">
            <span
              className="hidden sm:inline-flex items-center rounded-md border border-[#CBD5E1] bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-500 font-mono"
              dir="ltr"
            >
              {t("Tab ×2 لإضافة بند سريع", "Tab ×2 new row")}
            </span>
            <button
              type="button"
              onClick={handleAddRowAndFocus}
              data-tooltip={t("إضافة بند مبلغ وملاحظة جديد", "Add new amount & note item")}
              aria-label={t("إضافة بند مبلغ وملاحظة جديد", "Add new amount & note item")}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#0F766E] text-white shadow-sm hover:bg-[#12666B] active:scale-95 transition"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-2 max-h-[220px] overflow-y-auto pe-0.5">
        {safeItems.map((row, idx) => {
          const matchingTags = getMatchingTags(row.note);
          const isDropdownOpen = openTagRowId === row.id;

          return (
            <div
              key={row.id}
              className="rounded-lg border border-[#E2E8F0] bg-white p-2 shadow-xs space-y-1.5"
            >
              <div className="grid grid-cols-12 gap-2 items-center">
                <div className="col-span-5 sm:col-span-4">
                  <input
                    ref={(el) => {
                      amountInputRefs.current[idx] = el;
                    }}
                    type="text"
                    lang="en"
                    inputMode="decimal"
                    dir="ltr"
                    required={idx === 0}
                    value={
                      draftAmounts[row.id] !== undefined
                        ? draftAmounts[row.id]
                        : row.amount === 0
                          ? ""
                          : toLatinDigits(row.amount)
                    }
                    placeholder={idx === 0 ? "15000" : "0.00"}
                    onFocus={(e) => {
                      setFocusedRowId(row.id);
                      if (row.amount === 0 || row.amount === 15000) {
                        setDraftAmounts((prev) => ({ ...prev, [row.id]: "" }));
                      } else {
                        e.currentTarget.select();
                      }
                    }}
                    onKeyDown={(e) => {
                      handleDoubleTabKeyDown(e);
                    }}
                    onChange={(e) => handleAmountChange(row.id, e.target.value)}
                    onBlur={() => {
                      setDraftAmounts((prev) => {
                        if (prev[row.id] === undefined) return prev;
                        const next = { ...prev };
                        delete next[row.id];
                        return next;
                      });
                    }}
                    className="w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-sm font-semibold text-[#17243A] tabular-nums focus:border-[#0F766E] focus:outline-none"
                  />
                </div>

                <div
                  ref={(el) => {
                    noteWrapRefs.current[row.id] = el;
                  }}
                  className="col-span-7 sm:col-span-8 flex items-center gap-1.5 relative"
                >
                  <div className="relative flex-1 min-w-0">
                    <input
                      ref={(el) => {
                        noteInputRefs.current[row.id] = el;
                      }}
                      type="text"
                      value={row.note}
                      placeholder={t(
                        "اكتب للبحث في الوسوم أو أدخل بياناً...",
                        "Type to search tags or enter description..."
                      )}
                      onFocus={() => {
                        setFocusedRowId(row.id);
                        setOpenTagRowId(row.id);
                        setActiveTagIdx(0);
                      }}
                      onChange={(e) => {
                        handleNoteChange(row.id, e.target.value);
                        setOpenTagRowId(row.id);
                        setActiveTagIdx(0);
                      }}
                      onKeyDown={(e) => {
                        if (handleDoubleTabKeyDown(e)) return;
                        if (!isDropdownOpen || matchingTags.length === 0) return;
                        if (e.key === "ArrowDown") {
                          e.preventDefault();
                          setActiveTagIdx((p) => Math.min(matchingTags.length - 1, p + 1));
                        } else if (e.key === "ArrowUp") {
                          e.preventDefault();
                          setActiveTagIdx((p) => Math.max(0, p - 1));
                        } else if (e.key === "Enter" && matchingTags[activeTagIdx]) {
                          e.preventDefault();
                          handleNoteChange(row.id, matchingTags[activeTagIdx]);
                          setOpenTagRowId(null);
                        } else if (e.key === "Escape") {
                          setOpenTagRowId(null);
                        }
                      }}
                      className="w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs sm:text-sm text-[#17243A] focus:border-[#0F766E] focus:outline-none"
                    />
                  </div>

                  {idx > 0 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveRow(row.id)}
                      data-tooltip={t("حذف هذا البند", "Remove this item")}
                      aria-label={t("حذف هذا البند", "Remove this item")}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 active:scale-95 transition"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              {showRowVatCheckboxes && (
                <div className="flex items-center justify-between pt-1 border-t border-[#F1F5F9]">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F5E63] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={Boolean(row.addVatOverride)}
                      onChange={(e) => handleToggleRowVatOverride(row.id, e.target.checked)}
                      className="h-4 w-4 rounded border-[#CBD5E1] text-[#0F766E] focus:ring-[#0F766E]"
                    />
                    <span>{t(`+ ضريبة ${vatPercentLabel}%`, `+ ${vatPercentLabel}% VAT`)}</span>
                  </label>
                  <span className="text-[11px] text-[#64748B] tabular-nums" dir="ltr">
                    {row.addVatOverride
                      ? t("يُضاف 15% لهذا البند", "Adds 15% on this row")
                      : t("مشمول الضريبة", "VAT included")}
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Upward Floating Portal Dropdown (never clipped by overflow-y-auto or modal containers) */}
      {typeof document !== "undefined" &&
        activeDropdownRow &&
        portalPos &&
        (activeMatchingTags.length > 0 || activeCanSaveCustomTag) &&
        createPortal(
          <div
            ref={portalRef}
            style={{
              position: "fixed",
              bottom: `${portalPos.bottom}px`,
              left: `${portalPos.left}px`,
              width: `${portalPos.width}px`,
              zIndex: 9999,
            }}
            className="rounded-xl border border-[#CBD5E1] bg-white shadow-2xl max-h-56 overflow-y-auto py-1 text-xs"
          >
            {!activeTrimmedNote && (
              <div className="px-2.5 py-1 text-[10px] font-bold text-slate-400 border-b border-slate-100">
                {t("وسوم مقترحة سريعة:", "Quick Suggested Tags:")}
              </div>
            )}
            {activeMatchingTags.map((tag, tIdx) => (
              <div
                key={tag}
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleNoteChange(activeDropdownRow.id, tag);
                  setOpenTagRowId(null);
                }}
                className={`flex items-center justify-between gap-2 px-2.5 py-1.5 cursor-pointer transition ${
                  tIdx === activeTagIdx
                    ? "bg-teal-50 text-[#0F2933] font-bold"
                    : "hover:bg-slate-50 text-slate-700"
                }`}
              >
                <span className="truncate">{tag}</span>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    removeLineItemTag(tag);
                  }}
                  title={t("حذف الوسم", "Delete tag")}
                  className="p-0.5 text-slate-400 hover:text-rose-600 rounded shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            {activeCanSaveCustomTag && (
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  addLineItemTag(activeTrimmedNote);
                  setOpenTagRowId(null);
                }}
                className="w-full flex items-center gap-1.5 px-2.5 py-1.5 text-[#0F766E] font-bold hover:bg-teal-50 border-t border-slate-100"
              >
                <BookmarkPlus className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {t(`+ حفظ كوسم: "${activeTrimmedNote}"`, `+ Save Tag: "${activeTrimmedNote}"`)}
                </span>
              </button>
            )}
          </div>,
          document.body
        )}
    </div>
  );

  // Clean 3-option VAT Mode Controller matching the exact panel styling & spacing
  const taxModePanel = (
    <div className="rounded-xl border border-[#E2E8F0] bg-white p-3 space-y-2">
      <div className="text-xs font-extrabold text-[#0F2933]">
        {t("نظام ضريبة القيمة المضافة", "VAT Calculation Mode")}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => handleSelectTaxMode("ADD_VAT")}
          className={`rounded-lg border px-3 py-2 text-xs font-bold transition text-center ${
            normalizedMode === "ADD_VAT"
              ? "border-[#0F766E] bg-[#0F766E] text-white shadow-xs"
              : "border-[#E2E8F0] bg-[#F8FAFC] text-[#0F2933] hover:bg-teal-50/50"
          }`}
        >
          {t(`إضافة الضريبة (${displayVatRate}%)`, `Add VAT (${displayVatRate}%)`)}
        </button>
        <button
          type="button"
          onClick={() => handleSelectTaxMode("INCLUSIVE_VAT")}
          className={`rounded-lg border px-3 py-2 text-xs font-bold transition text-center ${
            normalizedMode === "INCLUSIVE_VAT"
              ? "border-[#0F766E] bg-[#0F766E] text-white shadow-xs"
              : "border-[#E2E8F0] bg-[#F8FAFC] text-[#0F2933] hover:bg-teal-50/50"
          }`}
        >
          {t(`شامل الضريبة (${displayVatRate}%)`, `VAT Inclusive (${displayVatRate}%)`)}
        </button>
        <button
          type="button"
          onClick={() => handleSelectTaxMode("NO_BREAKDOWN")}
          className={`col-span-2 rounded-lg border px-3 py-2 text-xs font-bold transition text-center ${
            normalizedMode === "NO_BREAKDOWN"
              ? "border-[#0F766E] bg-[#0F766E] text-white shadow-xs"
              : "border-[#E2E8F0] bg-[#F8FAFC] text-[#0F2933] hover:bg-teal-50/50"
          }`}
        >
          {t("بدون تفصيل ضريبي / إجمالي", "No Tax Breakdown / Total")}
        </button>
      </div>
    </div>
  );

  const summaryCard = summary.hideVatBreakdown ? (
    <div className="rounded-xl border border-[#CBD5E1] bg-white overflow-hidden shadow-xs">
      <div className="px-3.5 py-3 flex items-center justify-between gap-2 bg-gradient-to-l from-[#ECFDF5] to-[#FFFBEB]/70">
        <span className="text-xs sm:text-sm font-extrabold text-[#0F2933]">
          {t("المبلغ الإجمالي:", "Total Amount:")}
        </span>
        <span className="text-base font-black text-[#0F766E] tabular-nums" dir="ltr">
          {formatSarAmount(summary.grandTotal)} SAR
        </span>
      </div>
    </div>
  ) : (
    <div className="rounded-xl border border-[#CBD5E1] bg-white overflow-hidden shadow-xs divide-y divide-[#E2E8F0]">
      <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        {summary.hasExtractedVat ? (
          <div className="w-full flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-[#475569]">
                {t("المبلغ الأصلي:", "Original Amount:")}
              </span>
              <span className="font-bold text-[#17243A] tabular-nums" dir="ltr">
                {formatSarAmount(summary.originalEnteredTotal)} SAR
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-[#475569]">
                {t("مخصوم منه الضريبة:", "Net Before VAT:")}
              </span>
              <span className="font-bold text-[#17243A] tabular-nums" dir="ltr">
                {formatSarAmount(summary.netBeforeVat)} SAR
              </span>
            </div>
          </div>
        ) : (
          <>
            <span className="font-semibold text-[#475569]">
              {t("المبلغ قبل الضريبة:", "Amount Before VAT:")}
            </span>
            <span className="font-bold text-[#17243A] tabular-nums" dir="ltr">
              {formatSarAmount(summary.netBeforeVat)} SAR
            </span>
          </>
        )}
      </div>

      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-[#475569]">
          {t(`قيمة الضريبة المضافة (${vatPercentLabel}%):`, `VAT Amount (${vatPercentLabel}%):`)}
        </span>
        <span className="font-bold text-[#0F766E] tabular-nums" dir="ltr">
          {formatSarAmount(summary.vatAmount)} SAR
        </span>
      </div>

      <div className="px-3.5 py-3 flex items-center justify-between gap-2 bg-gradient-to-l from-[#ECFDF5] to-[#FFFBEB]/70">
        <span className="text-xs sm:text-sm font-extrabold text-[#0F2933]">
          {t("المبلغ الإجمالي شامل الضريبة:", "Grand Total (Inc. VAT):")}
        </span>
        <span className="text-base font-black text-[#0F766E] tabular-nums" dir="ltr">
          {formatSarAmount(summary.grandTotal)} SAR
        </span>
      </div>
    </div>
  );

  if (layout === "two-column") {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-7 space-y-3">
          {rightTopSlot}
          {lineItemsPanel}
          {rightBottomSlot}
        </div>
        <div className="lg:col-span-5 flex flex-col justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 h-full">
          <div className="space-y-3">
            {taxModePanel}
            {summaryCard}
          </div>
          {leftActionsSlot}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {lineItemsPanel}
      {taxModePanel}
      {summaryCard}
    </div>
  );
}
