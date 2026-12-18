import React, { useCallback, useEffect, useState } from "react";
import {
  Banknote,
  Calendar,
  CheckCircle2,
  Plus,
  Printer,
  RefreshCw,
  Users,
  X,
} from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { useI18n } from "../../i18n.tsx";
import { formatFinanceDateTime } from "../../lib/financeSmartFilter.ts";
import { SmartCombobox } from "../ui/SmartCombobox.tsx";
import { sanitizeLatinNumberInput, toLatinDigits } from "../../shared/latinDigits.ts";
import { FinanceMethodFields } from "./FinanceModals.tsx";
import type { PaymentMethod, PayrollRecord, TreasuryAccountRecord } from "../../shared/types";

export interface PayrollStaffOption {
  id: string;
  fullName: string;
  roleLabel: string;
}

export interface PayrollSummary {
  totalEmployees: number;
  paidCount: number;
  pendingCount: number;
  totalNetSar: number;
  totalPaidSar: number;
  totalPendingSar: number;
}

interface PayrollResponse {
  month: string;
  summary: PayrollSummary;
  payrolls: PayrollRecord[];
}

const fmtSar = (n: number) => `${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ر.س`;

export function PayrollTab({
  canManage,
  canExport,
  staffOptions,
  treasuryAccounts,
  currentUserName = "",
  onToast,
  onAfterMutation,
  onPrintPayrollSheet,
  onPrintPayslip,
}: {
  canManage: boolean;
  canExport: boolean;
  staffOptions: PayrollStaffOption[];
  treasuryAccounts: TreasuryAccountRecord[];
  currentUserName?: string;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
  onAfterMutation: () => void;
  onPrintPayrollSheet: (month: string, summary: PayrollSummary, rows: PayrollRecord[]) => void;
  onPrintPayslip: (row: PayrollRecord) => void;
}) {
  const { t } = useI18n();
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PayrollResponse | null>(null);

  const [showAddModal, setShowAddModal] = useState(false);
  const [employeeUserId, setEmployeeUserId] = useState("");
  const [baseSalarySar, setBaseSalarySar] = useState("");
  const [allowancesSar, setAllowancesSar] = useState("0");
  const [deductionsSar, setDeductionsSar] = useState("0");
  const [notes, setNotes] = useState("");

  const [payTarget, setPayTarget] = useState<PayrollRecord | null>(null);
  const [payMethod, setPayMethod] = useState<PaymentMethod>("BANK_TRANSFER");
  const [payTreasuryId, setPayTreasuryId] = useState("");
  const [payRef, setPayRef] = useState("");
  const [payMethodNote, setPayMethodNote] = useState("");
  const [payCustodian, setPayCustodian] = useState("");
  const [payNotes, setPayNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<PayrollResponse>(`/finance/payroll?month=${encodeURIComponent(month)}`);
      setData(res);
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر تحميل مسيّر الرواتب", "Failed to load payroll"));
    } finally {
      setLoading(false);
    }
  }, [month, onToast, t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (payMethod === "CASH") {
      setPayRef(`CASH-PAY-${Date.now().toString().slice(-6)}`);
    } else if (payRef.startsWith("CASH-PAY-")) {
      setPayRef("");
    }
  }, [payMethod]);

  const handleGenerateRun = async () => {
    setSubmitting(true);
    try {
      const res = await apiRequest<{ createdCount: number }>("/finance/payroll", {
        method: "POST",
        body: { month, generateMonthlyRun: true },
      });
      onToast(
        "success",
        res.createdCount > 0
          ? t(`تم توليد ${res.createdCount} بند راتب لشهر ${month}`, `Generated ${res.createdCount} payroll entries`)
          : t("جميع الموظفين النشطين مضافون مسبقاً لهذا الشهر", "All active staff already have entries for this month")
      );
      await load();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر توليد مسيّر الشهر", "Failed to generate monthly run"));
    } finally {
      setSubmitting(false);
    }
  };

  const openEditOrAdd = (row?: PayrollRecord) => {
    if (row) {
      setEmployeeUserId(row.employeeUserId);
      setBaseSalarySar(String(row.baseSalarySar));
      setAllowancesSar(String(row.allowancesSar));
      setDeductionsSar(String(row.deductionsSar));
      setNotes(row.notes || "");
    } else {
      setEmployeeUserId(staffOptions[0]?.id || "");
      setBaseSalarySar("");
      setAllowancesSar("0");
      setDeductionsSar("0");
      setNotes("");
    }
    setShowAddModal(true);
  };

  const submitPayrollEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!employeeUserId) return;
    setSubmitting(true);
    try {
      await apiRequest("/finance/payroll", {
        method: "POST",
        body: {
          month,
          employeeUserId,
          baseSalarySar: Number(baseSalarySar || 0),
          allowancesSar: Number(allowancesSar || 0),
          deductionsSar: Number(deductionsSar || 0),
          notes: notes.trim() || undefined,
        },
      });
      onToast("success", t("تم حفظ بند الراتب", "Payroll entry saved"));
      setShowAddModal(false);
      await load();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر حفظ بند الراتب", "Failed to save payroll"));
    } finally {
      setSubmitting(false);
    }
  };

  const openPayModal = (row: PayrollRecord) => {
    setPayTarget(row);
    setPayMethod("BANK_TRANSFER");
    const defaultAcc = treasuryAccounts.find((a) => a.isActive && a.type === "BANK") || treasuryAccounts[0];
    setPayTreasuryId(defaultAcc?.id || "");
    setPayRef("");
    setPayMethodNote("");
    setPayCustodian(currentUserName || "");
    setPayNotes("");
  };

  const submitPay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    if (payMethod === "BANK_TRANSFER" && payRef.trim().length < 2) {
      onToast("error", t("يرجى إدخال الرقم المرجعي / رقم الحوالة", "Enter bank reference"));
      return;
    }
    if (payMethod === "OTHER" && payMethodNote.trim().length < 3) {
      onToast("error", t("يرجى كتابة توضيح / ملاحظة طريقة الصرف عند اختيار (أخرى)", "Method note is required for Other"));
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest(`/finance/payroll/${payTarget.id}/pay`, {
        method: "POST",
        body: {
          method: payMethod,
          treasuryAccountId: payTreasuryId || null,
          referenceNo: payMethod === "BANK_TRANSFER" ? payRef.trim() : undefined,
          methodNote: payMethodNote.trim() || undefined,
          responsibleEmployeeName: payMethod === "CASH" ? (payCustodian.trim() || currentUserName || undefined) : undefined,
          notes: payNotes.trim() || undefined,
        },
      });
      onToast("success", t("تم صرف الراتب وخصمه من الخزينة وترحيل القيد المحاسبي", "Salary paid & posted"));
      setPayTarget(null);
      await load();
      onAfterMutation();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر صرف الراتب", "Failed to pay salary"));
    } finally {
      setSubmitting(false);
    }
  };

  const rows = data?.payrolls || [];
  const summary: PayrollSummary = data?.summary || {
    totalEmployees: 0,
    paidCount: 0,
    pendingCount: 0,
    totalNetSar: 0,
    totalPaidSar: 0,
    totalPendingSar: 0,
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500 font-semibold">{t("إجمالي مسيّر الشهر", "Total Monthly Payroll")}</p>
          <p className="text-xl font-black text-slate-900 mt-1">{fmtSar(summary.totalNetSar)}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500 font-semibold">{t("الرواتب المصروفة", "Paid Salaries")}</p>
          <p className="text-xl font-black text-emerald-700 mt-1">{fmtSar(summary.totalPaidSar)}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500 font-semibold">{t("رواتب قيد الانتظار", "Pending Payout")}</p>
          <p className="text-xl font-black text-amber-700 mt-1">{fmtSar(summary.totalPendingSar)}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500 font-semibold">{t("عدد الموظفين بالمسيّر", "Employees in Run")}</p>
          <p className="text-xl font-black text-[#0F766E] mt-1">
            {summary.totalEmployees} ({summary.paidCount} {t("مصروف", "paid")})
          </p>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50">
            <Calendar className="w-4 h-4 text-[#0F766E]" />
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>{t("تحديث", "Refresh")}</span>
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {canExport && rows.length > 0 && (
            <button
              type="button"
              onClick={() => onPrintPayrollSheet(month, summary, rows)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t("طباعة مسيّر الرواتب (PDF)", "Print Payroll (PDF)")}</span>
            </button>
          )}
          {canManage && (
            <>
              <button
                type="button"
                disabled={submitting}
                onClick={handleGenerateRun}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-teal-200 bg-teal-50 text-[#0F766E] text-xs font-bold hover:bg-teal-100"
              >
                <Users className="w-3.5 h-3.5" />
                <span>{t("توليد مسيّر الشهر", "Generate Monthly Run")}</span>
              </button>
              <button
                type="button"
                onClick={() => openEditOrAdd()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0F766E] text-white text-xs font-bold hover:bg-[#12666b]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t("إضافة / تعديل راتب", "Add / Edit Salary")}</span>
              </button>
            </>
          )}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        {loading && !data ? (
          <div className="p-10 text-center text-sm text-slate-500">{t("جاري تحميل مسيّر الرواتب...", "Loading payroll...")}</div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            {t(`لا توجد بنود رواتب مسجلة لشهر ${month}. اضغط "إضافة / تعديل راتب" أو "توليد مسيّر الشهر".`, "No payroll entries for this month.")}
          </div>
        ) : (
          <table className="w-full text-xs text-right">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-3 px-3 font-bold">{t("الكود", "Code")}</th>
                <th className="py-3 px-3 font-bold">{t("الموظف", "Employee")}</th>
                <th className="py-3 px-3 font-bold">{t("الأساسي", "Base")}</th>
                <th className="py-3 px-3 font-bold">{t("البدلات", "Allowances")}</th>
                <th className="py-3 px-3 font-bold">{t("الاستقطاعات", "Deductions")}</th>
                <th className="py-3 px-3 font-bold">{t("الصافي", "Net")}</th>
                <th className="py-3 px-3 font-bold">{t("الحالة", "Status")}</th>
                <th className="py-3 px-3 font-bold text-left">{t("إجراءات", "Actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-3 font-mono font-bold text-slate-700">{row.code}</td>
                  <td className="py-3 px-3">
                    <p className="font-black text-slate-900">{row.employeeName}</p>
                    <p className="text-[11px] text-slate-500">{row.roleLabel || "—"}</p>
                  </td>
                  <td className="py-3 px-3 font-semibold text-slate-700">{fmtSar(row.baseSalarySar)}</td>
                  <td className="py-3 px-3 font-semibold text-emerald-700">{fmtSar(row.allowancesSar)}</td>
                  <td className="py-3 px-3 font-semibold text-rose-700">{fmtSar(row.deductionsSar)}</td>
                  <td className="py-3 px-3 font-black text-slate-900">{fmtSar(row.netSalarySar)}</td>
                  <td className="py-3 px-3">
                    {row.status === "PAID" ? (
                      <div className="space-y-0.5">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[11px]">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>{t("مصروف", "Paid")} ({row.voucherCode})</span>
                        </span>
                        <div className="text-[10px] font-mono text-slate-500" dir="ltr">
                          {formatFinanceDateTime(row.paidAt || row.createdAt)}
                        </div>
                        {(row.operationNo || row.responsibleEmployeeName) && (
                          <div className="text-[10px] text-slate-600">
                            {row.operationNo ? <span className="font-mono text-[#0F766E]">{row.operationNo}</span> : null}
                            {row.operationNo && row.responsibleEmployeeName ? " · " : null}
                            {row.responsibleEmployeeName || null}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-0.5">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-bold text-[11px]">
                          {t("مسودة / بانتظار الصرف", "Draft")}
                        </span>
                        <div className="text-[10px] font-mono text-slate-500" dir="ltr">
                          {formatFinanceDateTime(row.createdAt)}
                        </div>
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-3 text-left">
                    <div className="inline-flex items-center gap-1.5">
                      {canManage && row.status !== "PAID" && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditOrAdd(row)}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-700 font-bold hover:bg-slate-100"
                          >
                            {t("تعديل", "Edit")}
                          </button>
                          <button
                            type="button"
                            disabled={row.netSalarySar <= 0}
                            onClick={() => openPayModal(row)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F766E] text-white font-bold hover:bg-[#12666b] disabled:opacity-40"
                          >
                            <Banknote className="w-3.5 h-3.5" />
                            <span>{t("صرف الراتب", "Pay")}</span>
                          </button>
                        </>
                      )}
                      {canExport && (
                        <button
                          type="button"
                          onClick={() => onPrintPayslip(row)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-slate-700 font-bold hover:bg-slate-100"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>{t("قسيمة PDF", "Payslip")}</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <h3 className="font-black text-slate-900 text-sm">{t(`إعداد راتب موظف (${month})`, `Payroll Entry (${month})`)}</h3>
              <button type="button" onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={submitPayrollEntry} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">{t("الموظف *", "Employee *")}</label>
                <SmartCombobox
                  required
                  value={employeeUserId}
                  onChange={setEmployeeUserId}
                  options={staffOptions.map((s) => ({
                    value: s.id,
                    label: s.fullName,
                    subtitle: s.roleLabel,
                  }))}
                  placeholder={t("ابحث واختر الموظف...", "Search employee...")}
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{t("الأساسي *", "Base *")}</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    lang="en"
                    dir="ltr"
                    required
                    value={toLatinDigits(baseSalarySar)}
                    onChange={(e) => setBaseSalarySar(sanitizeLatinNumberInput(e.target.value, true))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{t("البدلات", "Allowances")}</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    lang="en"
                    dir="ltr"
                    value={toLatinDigits(allowancesSar)}
                    onChange={(e) => setAllowancesSar(sanitizeLatinNumberInput(e.target.value, true))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{t("الاستقطاعات", "Deductions")}</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    lang="en"
                    dir="ltr"
                    value={toLatinDigits(deductionsSar)}
                    onChange={(e) => setDeductionsSar(sanitizeLatinNumberInput(e.target.value, true))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 tabular-nums"
                  />
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="font-bold text-slate-600">{t("صافي الراتب المستحق:", "Net Salary:")}</span>
                <span className="font-black text-[#0F766E]">
                  {fmtSar(Math.max(0, Number(baseSalarySar || 0) + Number(allowancesSar || 0) - Number(deductionsSar || 0)))}
                </span>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">{t("ملاحظات", "Notes")}</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button type="button" onClick={() => setShowAddModal(false)} className="px-4 py-2 rounded-lg border border-slate-200 font-bold">
                  {t("إلغاء", "Cancel")}
                </button>
                <button type="submit" disabled={submitting} className="px-4 py-2 rounded-lg bg-[#0F766E] text-white font-bold">
                  {submitting ? t("جاري الحفظ...", "Saving...") : t("حفظ البند", "Save")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {payTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <h3 className="font-black text-slate-900 text-sm">{t("صرف راتب الموظف", "Disburse Salary")}</h3>
              <button type="button" onClick={() => setPayTarget(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={submitPay} className="p-5 space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200 flex items-center justify-between">
                <div>
                  <p className="font-black text-slate-900">{payTarget.employeeName}</p>
                  <p className="text-[11px] text-slate-600">{payTarget.month} · {payTarget.code}</p>
                </div>
                <p className="font-black text-[#0F766E] text-sm">{fmtSar(payTarget.netSalarySar)}</p>
              </div>
              <FinanceMethodFields
                method={payMethod}
                onMethodChange={setPayMethod}
                referenceNo={payRef}
                onReferenceNoChange={setPayRef}
                methodNote={payMethodNote}
                onMethodNoteChange={setPayMethodNote}
                responsibleEmployeeName={payCustodian}
                onResponsibleEmployeeNameChange={setPayCustodian}
                treasuryAccountId={payTreasuryId}
                onTreasuryAccountIdChange={setPayTreasuryId}
                treasuryAccounts={treasuryAccounts}
                staffOptions={staffOptions}
                currentUserName={currentUserName}
                methodLabel={t("طريقة الصرف", "Disbursement Method")}
                treasuryLabel={t("الخزينة / البنك", "Treasury / Bank")}
              />
              <div>
                <label className="block font-bold text-slate-700 mb-1">{t("ملاحظات", "Notes")}</label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button type="button" onClick={() => setPayTarget(null)} className="px-4 py-2 rounded-lg border border-slate-200 font-bold">
                  {t("إلغاء", "Cancel")}
                </button>
                <button type="submit" disabled={submitting} className="px-4 py-2 rounded-lg bg-[#0F766E] text-white font-bold">
                  {submitting ? t("جاري الصرف...", "Paying...") : t("تأكيد الصرف وإصدار السند", "Confirm Payment")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
