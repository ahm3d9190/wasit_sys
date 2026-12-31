import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Plus,
  Printer,
  RefreshCw,
  Search,
  UserCheck,
  Wallet,
  X,
} from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { useI18n } from "../../i18n.tsx";
import { formatFinanceDateTime } from "../../lib/financeSmartFilter.ts";
import { sanitizeLatinNumberInput, toLatinDigits } from "../../shared/latinDigits.ts";
import { FinanceMethodFields } from "./FinanceModals.tsx";
import type { PaymentMethod, TreasuryAccountRecord } from "../../shared/types";

export interface CandidateLedgerItem {
  id: string;
  date: string;
  code: string;
  type: "EXPENSE" | "REPAYMENT";
  category: string;
  description: string;
  debitSar: number;
  creditSar: number;
  method: PaymentMethod;
  referenceNo: string;
  operationNo?: string | null;
  methodNote?: string | null;
  responsibleEmployeeName?: string | null;
}

export interface CandidateAccountSummaryRow {
  candidateId: string;
  candidateCode: string;
  fullName: string;
  nationality: string;
  passportNumber: string | null;
  status: string;
  totalChargedSar: number;
  totalRepaidSar: number;
  netBalanceSar: number;
  ledgerCount: number;
  ledger: CandidateLedgerItem[];
}

interface CandidateAccountsResponse {
  summary: {
    totalCandidatesWithDebt: number;
    totalChargedSar: number;
    totalRepaidSar: number;
    totalOutstandingSar: number;
  };
  accounts: CandidateAccountSummaryRow[];
}

const fmtSar = (n: number) => `${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ر.س`;

export function CandidateAccountsTab({
  canManage,
  canExport,
  treasuryAccounts,
  staffOptions = [],
  currentUserName = "",
  highlightTarget,
  onToast,
  onAfterMutation,
  onPrintCandidateLedger,
}: {
  canManage: boolean;
  canExport: boolean;
  treasuryAccounts: TreasuryAccountRecord[];
  staffOptions?: Array<{ id: string; fullName: string; roleLabel?: string }>;
  currentUserName?: string;
  highlightTarget?: string | null;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
  onAfterMutation: () => void;
  onPrintCandidateLedger: (account: CandidateAccountSummaryRow) => void;
}) {
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<CandidateAccountsResponse | null>(null);
  const [search, setSearch] = useState("");
  const [onlyDebt, setOnlyDebt] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [repayTarget, setRepayTarget] = useState<CandidateAccountSummaryRow | null>(null);

  const [amountSar, setAmountSar] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("BANK_TRANSFER");
  const [treasuryAccountId, setTreasuryAccountId] = useState<string>("");
  const [referenceNo, setReferenceNo] = useState("");
  const [methodNote, setMethodNote] = useState("");
  const [responsibleEmployeeName, setResponsibleEmployeeName] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<CandidateAccountsResponse>("/finance/candidate-accounts");
      setData(res);
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر تحميل ذمم المرشحين", "Failed to load candidate accounts"));
    } finally {
      setLoading(false);
    }
  }, [onToast, t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!highlightTarget || !data?.accounts.length) return;
    const match = data.accounts.find(
      (a) => a.candidateCode === highlightTarget || a.candidateId === highlightTarget
    );
    if (match) setExpandedId(match.candidateId);
  }, [highlightTarget, data]);

  useEffect(() => {
    if (method === "CASH") {
      setReferenceNo(`CASH-CAND-${Date.now().toString().slice(-6)}`);
    } else if (referenceNo.startsWith("CASH-CAND-")) {
      setReferenceNo("");
    }
  }, [method]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.accounts || []).filter((a) => {
      if (onlyDebt && a.netBalanceSar <= 0) return false;
      if (!q) return true;
      return (
        a.fullName.toLowerCase().includes(q) ||
        a.candidateCode.toLowerCase().includes(q) ||
        (a.passportNumber || "").toLowerCase().includes(q)
      );
    });
  }, [data, search, onlyDebt]);

  const openRepayModal = (acc: CandidateAccountSummaryRow) => {
    setRepayTarget(acc);
    setAmountSar(acc.netBalanceSar > 0 ? String(acc.netBalanceSar) : "");
    setMethod("BANK_TRANSFER");
    const defaultAcc = treasuryAccounts.find((x) => x.isActive && x.type === "BANK") || treasuryAccounts[0];
    setTreasuryAccountId(defaultAcc?.id || "");
    setReferenceNo("");
    setMethodNote("");
    setResponsibleEmployeeName(currentUserName || "");
    setNotes("");
  };

  const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  const repayRemainingSar = repayTarget ? Math.max(0, round2(repayTarget.netBalanceSar)) : 0;
  const repayEnteredSar = round2(Number(amountSar) || 0);
  const isRepayZero = Boolean(repayTarget && repayRemainingSar <= 0);
  const isRepayOverpaying = Boolean(repayTarget && repayRemainingSar > 0 && repayEnteredSar > repayRemainingSar);

  const submitRepayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repayTarget) return;
    if (repayRemainingSar <= 0) {
      onToast("error", t("لا توجد ذمة مالية متبقية على هذا المرشح", "No remaining debt due for this candidate"));
      return;
    }
    const num = round2(Number(amountSar) || 0);
    if (!Number.isFinite(num) || num <= 0) {
      onToast("error", t("يرجى إدخال مبلغ صحيح", "Enter a valid amount"));
      return;
    }
    if (num > repayRemainingSar) {
      onToast(
        "error",
        t(
          `المبلغ يتجاوز الذمة المتبقية على المرشح (${fmtSar(repayRemainingSar)})`,
          `Amount exceeds remaining candidate debt (${fmtSar(repayRemainingSar)})`
        )
      );
      return;
    }
    if (method === "BANK_TRANSFER" && referenceNo.trim().length < 2) {
      onToast("error", t("يرجى إدخال الرقم المرجعي / رقم الحوالة", "Enter a valid bank reference"));
      return;
    }
    if (method === "OTHER" && methodNote.trim().length < 3) {
      onToast("error", t("يرجى كتابة توضيح / ملاحظة طريقة السداد عند اختيار (أخرى)", "Method note is required for Other"));
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest(`/finance/candidate-accounts/${repayTarget.candidateId}/repayments`, {
        method: "POST",
        body: {
          amountSar: num,
          method,
          treasuryAccountId: treasuryAccountId || null,
          referenceNo: method === "BANK_TRANSFER" ? referenceNo.trim() : undefined,
          methodNote: methodNote.trim() || undefined,
          responsibleEmployeeName: method === "CASH" ? (responsibleEmployeeName.trim() || currentUserName || undefined) : undefined,
          notes: notes.trim() || undefined,
        },
      });
      onToast("success", t("تم تسجيل سداد المرشح وإصدار سند القبض والقيد المحاسبي", "Repayment recorded with receipt & journal entry"));
      setRepayTarget(null);
      await load();
      onAfterMutation();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر تسجيل السداد", "Failed to record repayment"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500 font-semibold">{t("إجمالي الذمم المستحقة", "Total Outstanding")}</p>
          <p className="text-xl font-black text-rose-700 mt-1">{fmtSar(data?.summary.totalOutstandingSar || 0)}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500 font-semibold">{t("إجمالي المحمّل على المرشحين", "Total Charged")}</p>
          <p className="text-xl font-black text-slate-900 mt-1">{fmtSar(data?.summary.totalChargedSar || 0)}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500 font-semibold">{t("إجمالي السداد المحصّل", "Total Repaid")}</p>
          <p className="text-xl font-black text-emerald-700 mt-1">{fmtSar(data?.summary.totalRepaidSar || 0)}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500 font-semibold">{t("مرشحون عليهم ذمم", "Candidates With Debt")}</p>
          <p className="text-xl font-black text-[#0F766E] mt-1">{data?.summary.totalCandidatesWithDebt || 0}</p>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("ابحث باسم المرشح أو الكود أو الجواز...", "Search candidate name, code, passport...")}
              className="w-full pr-9 pl-3 py-2 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50">
            <input
              type="checkbox"
              checked={onlyDebt}
              onChange={(e) => setOnlyDebt(e.target.checked)}
              className="rounded text-[#0F766E]"
            />
            <span>{t("عليهم ذمة مستحقة فقط", "With balance > 0 only")}</span>
          </label>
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

      {loading && !data ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          {t("جاري تحميل ذمم المرشحين...", "Loading candidate accounts...")}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          {t("لا توجد ذمم أو حركات مالية مسجلة على المرشحين حالياً. يمكنك تحميل أي مصروف على ذمة المرشح من زر تسجيل مصروف.", "No candidate receivable accounts yet.")}
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((acc) => {
            const isExpanded = expandedId === acc.candidateId;
            return (
              <div
                key={acc.candidateId}
                data-focus-target={`finance:${acc.candidateId}`}
                data-wasit-entity-id={acc.candidateCode}
                className="bg-white rounded-xl border border-slate-200 overflow-hidden"
              >
                <div
                  data-wasit-entity-id={acc.candidateId}
                  className="p-4 flex flex-wrap items-center justify-between gap-3 bg-white hover:bg-slate-50/70 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
                      <UserCheck className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-black text-slate-900 text-sm">{acc.fullName}</span>
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold">
                          {acc.candidateCode}
                        </span>
                        <span className="text-[11px] text-slate-500">{acc.nationality}</span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {t("محمّل:", "Charged:")} <strong className="text-slate-700">{fmtSar(acc.totalChargedSar)}</strong> ·{" "}
                        {t("مسدد:", "Repaid:")} <strong className="text-emerald-700">{fmtSar(acc.totalRepaidSar)}</strong> ·{" "}
                        {t("الحركات:", "Entries:")} <strong>{acc.ledgerCount}</strong>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`px-3 py-1.5 rounded-lg text-xs font-black border ${
                        acc.netBalanceSar > 0
                          ? "bg-rose-50 text-rose-700 border-rose-200"
                          : "bg-emerald-50 text-emerald-700 border-emerald-200"
                      }`}
                    >
                      {acc.netBalanceSar > 0
                        ? `${t("متبقي عليه:", "Due:")} ${fmtSar(acc.netBalanceSar)}`
                        : t("مسدد بالكامل", "Settled")}
                    </span>

                    {canManage && (
                      <button
                        type="button"
                        onClick={() => openRepayModal(acc)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] text-white text-xs font-bold hover:bg-[#12666b]"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t("تسجيل سداد", "Record Repayment")}</span>
                      </button>
                    )}

                    {canExport && (
                      <button
                        type="button"
                        onClick={() => onPrintCandidateLedger(acc)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>{t("طباعة / PDF", "PDF")}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : acc.candidateId)}
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                    >
                      {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-slate-100 bg-slate-50/50 p-3 overflow-x-auto">
                    <table className="w-full text-xs text-right">
                      <thead>
                        <tr className="text-slate-500 border-b border-slate-200">
                          <th className="py-2 px-2 font-bold">{t("التاريخ", "Date")}</th>
                          <th className="py-2 px-2 font-bold">{t("المرجع / السند", "Code")}</th>
                          <th className="py-2 px-2 font-bold">{t("البيان", "Description")}</th>
                          <th className="py-2 px-2 font-bold">{t("مدين (عليه)", "Debit")}</th>
                          <th className="py-2 px-2 font-bold">{t("دائن (مسدد)", "Credit")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {acc.ledger.map((row) => (
                          <tr key={row.id} className="border-b border-slate-100 last:border-0">
                            <td className="py-2 px-2 font-mono text-slate-600" dir="ltr">{formatFinanceDateTime(row.date)}</td>
                            <td className="py-2 px-2">
                              <div className="font-mono font-bold text-slate-800">{row.code}</div>
                              {row.operationNo && <div className="font-mono text-[10px] text-[#0F766E]">{row.operationNo}</div>}
                            </td>
                            <td className="py-2 px-2 text-slate-700">
                              <div><span className="font-bold">{row.category}</span> — {row.description}</div>
                              {(row.responsibleEmployeeName || row.methodNote) && (
                                <div className="text-[10px] text-slate-500 mt-0.5">
                                  {row.responsibleEmployeeName ? `${t("المسؤول:", "Custodian:")} ${row.responsibleEmployeeName}` : ""}
                                  {row.responsibleEmployeeName && row.methodNote ? " · " : ""}
                                  {row.methodNote || ""}
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-2 font-bold text-rose-700">
                              {row.debitSar > 0 ? fmtSar(row.debitSar) : "—"}
                            </td>
                            <td className="py-2 px-2 font-bold text-emerald-700">
                              {row.creditSar > 0 ? fmtSar(row.creditSar) : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {repayTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <div className="flex items-center gap-2">
                <Wallet className="w-5 h-5 text-[#0F766E]" />
                <h3 className="font-black text-slate-900 text-sm">
                  {t("تسجيل سداد من المرشح", "Record Candidate Repayment")}
                </h3>
              </div>
              <button type="button" onClick={() => setRepayTarget(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={submitRepayment} className="p-5 space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200 flex items-center justify-between">
                <div>
                  <p className="font-black text-slate-900">{repayTarget.fullName}</p>
                  <p className="text-[11px] text-slate-600">{repayTarget.candidateCode}</p>
                </div>
                <div className="text-left">
                  <p className="text-[11px] text-slate-500">{t("الرصيد المستحق", "Current Balance")}</p>
                  <p className="font-black text-rose-700">{fmtSar(repayTarget.netBalanceSar)}</p>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">{t("المبلغ المسدد (ر.س) *", "Amount (SAR) *")}</label>
                <input
                  type="text"
                  inputMode="decimal"
                  lang="en"
                  dir="ltr"
                  required
                  value={toLatinDigits(amountSar)}
                  onChange={(e) => setAmountSar(sanitizeLatinNumberInput(e.target.value, true))}
                  className={`w-full px-3 py-2 rounded-lg border font-bold tabular-nums focus:outline-none ${
                    isRepayOverpaying || isRepayZero
                      ? "border-[#DC2626] bg-[#FEF2F2]"
                      : "border-slate-200 focus:border-[#0F766E]"
                  }`}
                />
                {isRepayZero && (
                  <p role="alert" className="mt-1 text-[11px] font-semibold text-[#DC2626]">
                    {t("لا توجد ذمة مستحقة حالياً على هذا المرشح (0.00 ر.س)", "No outstanding balance due (0.00 SAR)")}
                  </p>
                )}
                {isRepayOverpaying && (
                  <p role="alert" className="mt-1 text-[11px] font-semibold text-[#DC2626]">
                    {t(
                      `المبلغ يتجاوز الذمة المتبقية على المرشح (${fmtSar(repayRemainingSar)})`,
                      `Amount exceeds remaining candidate debt (${fmtSar(repayRemainingSar)})`
                    )}
                  </p>
                )}
              </div>

              <FinanceMethodFields
                method={method}
                onMethodChange={setMethod}
                referenceNo={referenceNo}
                onReferenceNoChange={setReferenceNo}
                methodNote={methodNote}
                onMethodNoteChange={setMethodNote}
                responsibleEmployeeName={responsibleEmployeeName}
                onResponsibleEmployeeNameChange={setResponsibleEmployeeName}
                treasuryAccountId={treasuryAccountId}
                onTreasuryAccountIdChange={setTreasuryAccountId}
                treasuryAccounts={treasuryAccounts}
                staffOptions={staffOptions}
                currentUserName={currentUserName}
                methodLabel={t("طريقة السداد", "Payment Method")}
                treasuryLabel={t("الحساب / الخزينة المستلمة", "Receiving Treasury")}
              />

              <div>
                <label className="block font-bold text-slate-700 mb-1">{t("ملاحظات", "Notes")}</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t("اختياري — مثال: دفعة من أصل تذكرة / فحص طبي", "Optional notes...")}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRepayTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 font-bold text-slate-700"
                >
                  {t("إلغاء", "Cancel")}
                </button>
                <button
                  type="submit"
                  disabled={submitting || isRepayZero || repayEnteredSar <= 0 || isRepayOverpaying}
                  className="px-4 py-2 rounded-lg bg-[#0F766E] text-white font-bold hover:bg-[#12666b] disabled:opacity-50"
                >
                  {submitting ? t("جاري الحفظ...", "Saving...") : t("اعتماد السداد وإصدار السند", "Confirm Repayment")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
