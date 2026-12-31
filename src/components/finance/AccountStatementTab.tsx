import React, { useCallback, useEffect, useState } from "react";
import { Printer, RefreshCw } from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { formatFinanceDateTime } from "../../lib/financeSmartFilter.ts";
import { useI18n } from "../../i18n.tsx";
import { SmartCombobox } from "../ui/SmartCombobox.tsx";
import { LatinDateInput } from "../ui/LatinDateTimeInput.tsx";

interface StatementRow {
  id: string;
  date: string;
  code: string;
  description: string;
  debit: number;
  credit: number;
  runningBalance: number;
  kind: string;
}

interface StatementResponse {
  partyType: "customer" | "delegate" | "candidate";
  partyId: string;
  partyName: string;
  from: string | null;
  to: string | null;
  openingBalance: number;
  closingBalance: number;
  totalDebit: number;
  totalCredit: number;
  rows: StatementRow[];
}

export function AccountStatementTab({
  customers,
  delegates,
  candidates = [],
  canExport,
  financialMasked,
  onPrintStatement,
}: {
  customers: Array<{ id: string; name: string }>;
  delegates: Array<{ id: string; name: string }>;
  candidates?: Array<{ id: string; name: string }>;
  canExport: boolean;
  financialMasked: boolean;
  onPrintStatement: (stmt: StatementResponse) => void;
}) {
  const { t, lang } = useI18n();
  const [partyType, setPartyType] = useState<"customer" | "delegate" | "candidate">("customer");
  const [partyId, setPartyId] = useState<string>(customers[0]?.id || "");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [statement, setStatement] = useState<StatementResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const partyOptions =
    partyType === "customer" ? customers : partyType === "candidate" ? candidates : delegates;

  useEffect(() => {
    if (!partyId && partyOptions.length > 0) {
      setPartyId(partyOptions[0].id);
    } else if (partyId && !partyOptions.some((p) => p.id === partyId)) {
      setPartyId(partyOptions[0]?.id || "");
    }
  }, [partyType, partyOptions, partyId]);

  const loadStatement = useCallback(async () => {
    if (!partyId || financialMasked) {
      setStatement(null);
      return;
    }
    setLoading(true);
    try {
      const qs = new URLSearchParams({ partyType, partyId });
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      const res = await apiRequest<StatementResponse>(`/finance/statement?${qs.toString()}`);
      setStatement(res);
    } finally {
      setLoading(false);
    }
  }, [partyType, partyId, from, to, financialMasked]);

  useEffect(() => {
    void loadStatement();
  }, [loadStatement]);

  if (financialMasked) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-center text-xs font-semibold text-amber-900">
        {t("كشف الحساب محجوب عند تفعيل إخفاء المبالغ المالية.", "Account statement is hidden when financial masking is active.")}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={partyType}
            onChange={(e) => setPartyType(e.target.value as "customer" | "delegate" | "candidate")}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold bg-white"
          >
            <option value="customer">{t("عميل", "Client")}</option>
            <option value="delegate">{t("مندوب", "Delegate")}</option>
            <option value="candidate">{t("مرشح", "Candidate")}</option>
          </select>
          <div className="min-w-[230px]">
            <SmartCombobox
              value={partyId}
              onChange={setPartyId}
              options={partyOptions.map((p) => ({ value: p.id, label: p.name }))}
              placeholder={t("ابحث واختر الطرف...", "Search party...")}
            />
          </div>
          <div className="w-36">
            <LatinDateInput value={from} onChange={setFrom} className="py-1.5" />
          </div>
          <div className="w-36">
            <LatinDateInput value={to} onChange={setTo} className="py-1.5" />
          </div>
          <button
            type="button"
            onClick={() => void loadStatement()}
            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer"
            title={t("تحديث", "Refresh")}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>

        <div className="flex items-center gap-2">
          {statement && canExport && (
            <button
              type="button"
              onClick={() => onPrintStatement(statement)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 active:bg-teal-900 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition-all duration-150 active:scale-[0.98] cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t("تصدير PDF", "Export PDF")}</span>
            </button>
          )}
        </div>
      </div>

      {statement && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-[11px] text-slate-500">{t("الرصيد الافتتاحي", "Opening Balance")}</div>
              <div className="text-base font-extrabold font-mono text-[#17243A] mt-0.5" dir="ltr">
                {statement.openingBalance.toLocaleString("en-US")} SAR
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-[11px] text-slate-500">{t("إجمالي المدين", "Total Debit")}</div>
              <div className="text-base font-extrabold font-mono text-rose-700 mt-0.5" dir="ltr">
                {statement.totalDebit.toLocaleString("en-US")} SAR
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-[11px] text-slate-500">{t("إجمالي الدائن", "Total Credit")}</div>
              <div className="text-base font-extrabold font-mono text-emerald-700 mt-0.5" dir="ltr">
                {statement.totalCredit.toLocaleString("en-US")} SAR
              </div>
            </div>
            <div className="rounded-xl border border-[#0F766E]/40 bg-[#F0F8F8] p-3">
              <div className="text-[11px] text-[#0F766E] font-bold">{t("الرصيد الختامي", "Closing Balance")}</div>
              <div className="text-base font-extrabold font-mono text-[#17243A] mt-0.5" dir="ltr">
                {statement.closingBalance.toLocaleString("en-US")} SAR
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-x-auto">
            <table className="w-full text-xs text-start">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 text-start font-bold">{t("التاريخ", "Date")}</th>
                  <th className="px-3 py-2.5 text-start font-bold">{t("المرجع/الكود", "Reference")}</th>
                  <th className="px-3 py-2.5 text-start font-bold">{t("البيان", "Description")}</th>
                  <th className="px-3 py-2.5 text-start font-bold">{t("مدين", "Debit")}</th>
                  <th className="px-3 py-2.5 text-start font-bold">{t("دائن", "Credit")}</th>
                  <th className="px-3 py-2.5 text-start font-bold">{t("الرصيد التراكمي", "Running Balance")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {statement.rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      {t("لا توجد حركات مالية في هذه الفترة.", "No transactions in this period.")}
                    </td>
                  </tr>
                ) : (
                  statement.rows.map((r) => (
                    <tr
                      key={r.id}
                      data-focus-target={`statement:${r.id}`}
                      data-entity-id={r.code || r.id}
                      className="hover:bg-slate-50/70"
                    >
                      <td className="px-3 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap" dir="ltr">
                        {formatFinanceDateTime(r.date)}
                      </td>
                      <td className="px-3 py-2.5 font-mono font-bold text-[#17243A] whitespace-nowrap" dir="ltr">
                        {r.code}
                      </td>
                      <td className="px-3 py-2.5 text-slate-700">{r.description}</td>
                      <td className="px-3 py-2.5 font-mono text-rose-700 whitespace-nowrap" dir="ltr">
                        {r.debit > 0 ? r.debit.toLocaleString("en-US") : "—"}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-emerald-700 whitespace-nowrap" dir="ltr">
                        {r.credit > 0 ? r.credit.toLocaleString("en-US") : "—"}
                      </td>
                      <td className="px-3 py-2.5 font-mono font-bold text-[#17243A] whitespace-nowrap" dir="ltr">
                        {r.runningBalance.toLocaleString("en-US")} SAR
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
