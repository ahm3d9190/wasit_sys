import React, { useState } from "react";
import { ArrowDownLeft, CheckCircle2, Clock, PlusCircle, TrendingUp, Users } from "lucide-react";
import { localizeStatus, useI18n } from "../../i18n";
import {
  formatSarAmount,
  type FinanceDelegateDueRow,
  type FinanceProfitabilityRow,
} from "../../lib/financeSmartFilter";
import { EmptyState, StatusText } from "../ui";

interface FinanceProfitabilityPanelProps {
  profitability: FinanceProfitabilityRow[];
  delegateDues: FinanceDelegateDueRow[];
  canRecordExpense: boolean;
  financialMasked: boolean;
  searchQuery: string;
  onRecordDelegateCommission: (due: FinanceDelegateDueRow) => void;
  onRecordRequestExpense: (requestId: string) => void;
  onJumpToRequest?: (requestCode: string) => void;
}

export function FinanceProfitabilityPanel({
  profitability,
  delegateDues,
  canRecordExpense,
  financialMasked,
  searchQuery,
  onRecordDelegateCommission,
  onRecordRequestExpense,
  onJumpToRequest,
}: FinanceProfitabilityPanelProps) {
  const { t, lang } = useI18n();
  const [subMode, setSubMode] = useState<"REQUESTS" | "DELEGATES">("REQUESTS");

  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي")
      .trim();
  const q = norm(searchQuery);

  const filteredProf = profitability.filter((row) => {
    if (!q) return true;
    return norm(`${row.requestCode} ${row.customerName} ${row.requestStatus}`).includes(q);
  });

  const filteredDues = delegateDues.filter((d) => {
    if (!q) return true;
    return norm(`${d.procedureCode} ${d.requestCode} ${d.delegateName} ${d.candidateName} ${d.customerName}`).includes(q);
  });

  const totalMargin = filteredProf.reduce((s, r) => s + r.netOperationalMarginSar, 0);
  const totalDirectExp = filteredProf.reduce((s, r) => s + r.directExpensesSar, 0);
  const pendingDuesCount = filteredDues.filter((d) => !d.commissionRecorded).length;

  return (
    <div className="space-y-4">
      {/* Sub-navigation & Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubMode("REQUESTS")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition whitespace-nowrap shrink-0 ${
              subMode === "REQUESTS"
                ? "bg-[#17243A] text-white"
                : "bg-white text-[#334155] border border-[#D8E1EB] hover:bg-[#F1F5F9]"
            }`}
          >
            <TrendingUp className="h-3.5 w-3.5" />
            {t("ربحية طلبات الاستقدام", "Request Profitability")} ({filteredProf.length})
          </button>
          <button
            type="button"
            onClick={() => setSubMode("DELEGATES")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition whitespace-nowrap shrink-0 ${
              subMode === "DELEGATES"
                ? "bg-[#17243A] text-white"
                : "bg-white text-[#334155] border border-[#D8E1EB] hover:bg-[#F1F5F9]"
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            {t("مستحقات وعمولات المندوبين", "Delegate Commission Dues")} ({filteredDues.length})
            {pendingDuesCount > 0 && (
              <span className="ms-1 rounded bg-[#D69A36]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#9A6700]">
                {pendingDuesCount}
              </span>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div>
            <span className="text-[#64748B]">{t("إجمالي المصاريف المباشرة:", "Direct Request Costs:")} </span>
            <span className="font-bold text-[#B91C1C] tabular-nums" dir="ltr">
              {formatSarAmount(totalDirectExp, financialMasked)} SAR
            </span>
          </div>
          <div>
            <span className="text-[#64748B]">{t("صافي الهامش التشغيلي:", "Net Operational Margin:")} </span>
            <span
              className={`font-bold tabular-nums ${totalMargin >= 0 ? "text-[#0F766E]" : "text-[#B91C1C]"}`}
              dir="ltr"
            >
              {formatSarAmount(totalMargin, financialMasked)} SAR
            </span>
          </div>
        </div>
      </div>

      {subMode === "REQUESTS" ? (
        filteredProf.length === 0 ? (
          <EmptyState message={t("لا توجد طلبات استقدام مطابقة للبحث", "No matching recruitment requests found")} />
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white">
              <table className="w-full text-sm">
                <thead className="bg-[#F8FAFC] text-xs font-bold text-[#475569] border-b border-[#E2E8F0]">
                  <tr>
                    <th className="px-4 py-3 text-start">{t("الطلب والعميل", "Request & Client")}</th>
                    <th className="px-4 py-3 text-start">{t("المفوتر", "Invoiced")}</th>
                    <th className="px-4 py-3 text-start">{t("المحصّل", "Collected")}</th>
                    <th className="px-4 py-3 text-start">{t("المصاريف المباشرة", "Direct Expenses")}</th>
                    <th className="px-4 py-3 text-start">{t("الهامش التشغيلي", "Operational Margin")}</th>
                    <th className="px-4 py-3 text-start">{t("الإنجاز الخارجي", "External Delivery")}</th>
                    <th className="px-4 py-3 text-end">{t("إجراءات", "Actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F6]">
                  {filteredProf.map((row) => {
                    const breakdownEntries = Object.entries(row.expenseBreakdown).slice(0, 3);
                    return (
                      <tr key={row.requestId} className="hover:bg-[#F8FAFC]/80">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onJumpToRequest?.(row.requestCode)}
                              className="font-mono text-xs font-bold text-[#0F766E] hover:underline"
                              dir="ltr"
                            >
                              {row.requestCode}
                            </button>
                            <StatusText status={row.requestStatus} />
                          </div>
                          <div className="text-xs font-semibold text-[#17243A] mt-0.5">{row.customerName}</div>
                        </td>
                        <td className="px-4 py-3 font-semibold text-[#17243A] tabular-nums" dir="ltr">
                          {formatSarAmount(row.invoicedSar, financialMasked)} SAR
                        </td>
                        <td className="px-4 py-3 font-semibold text-[#047857] tabular-nums" dir="ltr">
                          {formatSarAmount(row.collectedSar, financialMasked)} SAR
                          {row.outstandingSar > 0 && !financialMasked && (
                            <div className="text-[11px] text-[#B45309] font-normal">
                              {t("متبقي", "Due")}: {formatSarAmount(row.outstandingSar)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[#B91C1C] tabular-nums" dir="ltr">
                            {formatSarAmount(row.directExpensesSar, financialMasked)} SAR
                          </div>
                          {breakdownEntries.length > 0 && !financialMasked && (
                            <div className="text-[11px] text-[#64748B] mt-0.5">
                              {breakdownEntries
                                .map(([cat, amt]) => `${cat}: ${formatSarAmount(amt)}`)
                                .join(" · ")}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div
                            className={`font-bold tabular-nums ${
                              row.netOperationalMarginSar >= 0 ? "text-[#0F766E]" : "text-[#B91C1C]"
                            }`}
                            dir="ltr"
                          >
                            {formatSarAmount(row.netOperationalMarginSar, financialMasked)} SAR
                          </div>
                          {!financialMasked && row.collectedSar > 0 && (
                            <div className="text-[11px] text-[#64748B] tabular-nums" dir="ltr">
                              {row.marginPercent}%
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-[#475569]">
                          <div>
                            {t("مسلّم:", "Delivered:")} <strong className="tabular-nums">{row.handedOverCount}</strong>
                            {" · "}
                            {t("وصل:", "Arrived:")} <strong className="tabular-nums">{row.arrivedCount}</strong>
                          </div>
                          <div className="text-[11px] text-[#64748B]">
                            {t("إجمالي الملفات:", "Total Files:")} {row.proceduresCount}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-end">
                          {canRecordExpense && !financialMasked && (
                            <button
                              type="button"
                              onClick={() => onRecordRequestExpense(row.requestId)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#17243A] hover:bg-[#F8FAFC] whitespace-nowrap shrink-0"
                            >
                              <PlusCircle className="h-3.5 w-3.5 text-[#0F766E]" />
                              {t("مصروف مباشر", "Direct Cost")}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden space-y-2.5">
              {filteredProf.map((row) => (
                <div key={row.requestId} className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-[#0F766E]" dir="ltr">
                      {row.requestCode}
                    </span>
                    <StatusText status={row.requestStatus} />
                  </div>
                  <div className="text-sm font-bold text-[#17243A]">{row.customerName}</div>
                  <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#F8FAFC] p-2.5 text-xs">
                    <div>
                      <div className="text-[10px] text-[#64748B]">{t("المحصّل", "Collected")}</div>
                      <div className="font-bold text-[#047857] tabular-nums" dir="ltr">
                        {formatSarAmount(row.collectedSar, financialMasked)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#64748B]">{t("المصاريف", "Costs")}</div>
                      <div className="font-bold text-[#B91C1C] tabular-nums" dir="ltr">
                        {formatSarAmount(row.directExpensesSar, financialMasked)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#64748B]">{t("الهامش", "Margin")}</div>
                      <div className="font-bold text-[#0F766E] tabular-nums" dir="ltr">
                        {formatSarAmount(row.netOperationalMarginSar, financialMasked)}
                      </div>
                    </div>
                  </div>
                  {canRecordExpense && !financialMasked && (
                    <button
                      type="button"
                      onClick={() => onRecordRequestExpense(row.requestId)}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D8E1EB] py-1.5 text-xs font-semibold text-[#17243A]"
                    >
                      <PlusCircle className="h-3.5 w-3.5 text-[#0F766E]" />
                      {t("تسجيل مصروف مباشر على الطلب", "Record Direct Request Expense")}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </>
        )
      ) : filteredDues.length === 0 ? (
        <EmptyState
          message={t(
            "لا توجد ملفات واصلة أو مسلّمة حالياً لاستحقاق عمولات المندوبين",
            "No arrived or handed-over procedures eligible for delegate commission yet"
          )}
        />
      ) : (
        <>
          {/* Desktop Delegate Dues Table */}
          <div className="hidden md:block overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white">
            <table className="w-full text-sm">
              <thead className="bg-[#F8FAFC] text-xs font-bold text-[#475569] border-b border-[#E2E8F0]">
                <tr>
                  <th className="px-4 py-3 text-start">{t("المندوب الخارجي", "External Delegate")}</th>
                  <th className="px-4 py-3 text-start">{t("ملف الإجراء والطلب", "Procedure & Request")}</th>
                  <th className="px-4 py-3 text-start">{t("المرشحة والعميل", "Candidate & Client")}</th>
                  <th className="px-4 py-3 text-start">{t("حالة الوصول / التسليم", "Arrival / Handover")}</th>
                  <th className="px-4 py-3 text-start">{t("العمولة المصروفة", "Paid Commission")}</th>
                  <th className="px-4 py-3 text-end">{t("إجراء الصرف", "Disbursement")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F6]">
                {filteredDues.map((d) => (
                  <tr key={d.procedureId} className="hover:bg-[#F8FAFC]/80">
                    <td className="px-4 py-3 font-semibold text-[#17243A]">{d.delegateName}</td>
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs font-bold text-[#17243A]" dir="ltr">
                        {d.procedureCode}
                      </div>
                      <div className="font-mono text-[11px] text-[#0F766E]" dir="ltr">
                        {d.requestCode}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-xs font-semibold text-[#17243A]">{d.candidateName}</div>
                      <div className="text-[11px] text-[#64748B]">
                        {d.customerName} · {d.candidateNationality}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={d.stage} />
                      <div className="text-[11px] text-[#64748B] mt-0.5 tabular-nums" dir="ltr">
                        {(d.handoverCompletedAt || d.arrivalDate || "").slice(0, 10) || "—"}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {d.commissionRecorded ? (
                        <div className="inline-flex items-center gap-1 text-xs font-bold text-[#047857] tabular-nums" dir="ltr">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {formatSarAmount(d.paidCommissionSar, financialMasked)} SAR
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1 text-xs font-semibold text-[#B45309]">
                          <Clock className="h-3.5 w-3.5" />
                          {t("بانتظار صرف العمولة", "Pending Commission")}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-end">
                      {canRecordExpense && !financialMasked && (
                        <button
                          type="button"
                          onClick={() => onRecordDelegateCommission(d)}
                          className="inline-flex items-center gap-1 rounded-xl bg-teal-700 hover:bg-teal-800 active:bg-teal-900 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition-all duration-150 whitespace-nowrap shrink-0"
                        >
                          <ArrowDownLeft className="h-3.5 w-3.5 text-[#D69A36]" />
                          {d.commissionRecorded
                            ? t("صرف دفعة إضافية", "Add Commission")
                            : t("صرف عمولة المندوب", "Pay Commission")}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Delegate Dues Cards */}
          <div className="md:hidden space-y-2.5">
            {filteredDues.map((d) => (
              <div key={d.procedureId} className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-sm text-[#17243A]">{d.delegateName}</span>
                  <StatusText status={d.stage} />
                </div>
                <div className="text-xs text-[#475569]">
                  {d.candidateName} — {d.customerName}
                </div>
                <div className="flex items-center justify-between text-xs text-[#64748B]">
                  <span className="font-mono" dir="ltr">
                    {d.procedureCode} · {d.requestCode}
                  </span>
                  <span className="font-bold text-[#17243A] tabular-nums" dir="ltr">
                    {d.commissionRecorded
                      ? `${formatSarAmount(d.paidCommissionSar, financialMasked)} SAR`
                      : localizeStatus("PENDING", lang)}
                  </span>
                </div>
                {canRecordExpense && !financialMasked && (
                  <button
                    type="button"
                    onClick={() => onRecordDelegateCommission(d)}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 active:bg-teal-900 py-1.5 text-xs font-semibold text-white shadow-sm transition-all duration-150"
                  >
                    <ArrowDownLeft className="h-3.5 w-3.5 text-[#D69A36]" />
                    {t("صرف عمولة المندوب وإصدار سند صرف", "Pay Delegate Commission")}
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
