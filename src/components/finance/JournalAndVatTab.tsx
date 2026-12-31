import React, { useCallback, useEffect, useState } from "react";
import { Printer, RefreshCw } from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { useI18n } from "../../i18n.tsx";
import { LatinDateInput } from "../ui/LatinDateTimeInput.tsx";
import type { JournalEntryRecord } from "../../shared/types.ts";

interface JournalRow extends JournalEntryRecord {
  createdByName?: string;
}

interface VatSummaryResponse {
  invoiceCount: number;
  taxableBaseSar: number;
  exemptGovFeesSar: number;
  outputVatSar: number;
  netVatPayableSar: number;
  totalInvoicedSar: number;
  rows: Array<{
    id: string;
    code: string;
    date: string;
    customerName: string;
    clientTaxNumber: string;
    baseAmountSar: number;
    exemptGovFeesSar: number;
    vatAmountSar: number;
    totalAmountSar: number;
  }>;
}

export function JournalAndVatTab({
  canViewJournal,
  canViewVat,
  canExport,
  financialMasked,
  onPrintVat,
}: {
  canViewJournal: boolean;
  canViewVat: boolean;
  canExport: boolean;
  financialMasked: boolean;
  onPrintVat?: (vat: VatSummaryResponse) => void;
}) {
  const { t, lang } = useI18n();
  const [subTab, setSubTab] = useState<"journal" | "vat">(canViewJournal ? "journal" : "vat");
  const [entries, setEntries] = useState<JournalRow[]>([]);
  const [vat, setVat] = useState<VatSummaryResponse | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [loading, setLoading] = useState(false);

  const loadJournal = useCallback(async () => {
    if (!canViewJournal) return;
    setLoading(true);
    try {
      const res = await apiRequest<{ entries: JournalRow[] }>("/finance/journal");
      setEntries(res.entries || []);
    } finally {
      setLoading(false);
    }
  }, [canViewJournal]);

  const loadVat = useCallback(async () => {
    if (!canViewVat || financialMasked) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      const res = await apiRequest<VatSummaryResponse>(`/finance/vat-summary?${qs.toString()}`);
      setVat(res);
    } finally {
      setLoading(false);
    }
  }, [canViewVat, financialMasked, from, to]);

  useEffect(() => {
    if (subTab === "journal") void loadJournal();
    else void loadVat();
  }, [subTab, loadJournal, loadVat]);

  const fmt = (n: number) => (financialMasked ? "••••" : `${n.toLocaleString("en-US")} SAR`);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {canViewJournal && (
            <button
              type="button"
              onClick={() => setSubTab("journal")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                subTab === "journal" ? "bg-teal-700 text-white shadow-sm" : "bg-slate-100 text-slate-600 hover:bg-teal-50 hover:text-teal-800"
              }`}
            >
              {t("دفتر القيود التلقائية", "Auto Journal Entries")} ({entries.length})
            </button>
          )}
          {canViewVat && (
            <button
              type="button"
              onClick={() => setSubTab("vat")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                subTab === "vat" ? "bg-teal-700 text-white shadow-sm" : "bg-slate-100 text-slate-600 hover:bg-teal-50 hover:text-teal-800"
              }`}
            >
              {t("ملخص إقرار ضريبة القيمة المضافة (15%)", "15% VAT Return Summary")}
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => (subTab === "journal" ? void loadJournal() : void loadVat())}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>{t("تحديث", "Refresh")}</span>
        </button>
      </div>

      {subTab === "journal" && canViewJournal && (
        <div className="space-y-2.5">
          {entries.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-400">
              {t("لا توجد قيود يومية تلقائية مسجلة بعد.", "No auto journal entries recorded yet.")}
            </div>
          ) : (
            entries.map((j) => (
              <div key={j.id} className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-[#17243A]" dir="ltr">{j.code}</span>
                    <span className="px-2 py-0.5 rounded bg-teal-50 text-[#0F766E] text-[10px] font-bold">{j.sourceType}</span>
                    <span className="font-semibold text-slate-700">{j.description}</span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {j.createdByName ? `${t("بواسطة:", "By:")} ${j.createdByName} · ` : ""}
                    <span className="font-mono" dir="ltr">
                      {new Date(j.createdAt).toLocaleString(lang === "ar" ? "ar-SA-u-nu-latn" : "en-US")}
                    </span>
                  </div>
                </div>
                <table className="w-full text-xs text-start">
                  <thead className="border-b border-slate-100 text-slate-500">
                    <tr>
                      <th className="px-4 py-1.5 text-start">{t("رمز الحساب", "Account Code")}</th>
                      <th className="px-4 py-1.5 text-start">{t("اسم الحساب", "Account Name")}</th>
                      <th className="px-4 py-1.5 text-start">{t("مدين", "Debit")}</th>
                      <th className="px-4 py-1.5 text-start">{t("دائن", "Credit")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {j.lines.map((l, idx) => (
                      <tr key={idx}>
                        <td className="px-4 py-1.5 font-mono text-slate-500" dir="ltr">{l.accountCode}</td>
                        <td className="px-4 py-1.5 font-semibold text-[#17243A]">{l.accountName}</td>
                        <td className="px-4 py-1.5 font-mono text-rose-700" dir="ltr">{l.debitSar > 0 ? fmt(l.debitSar) : "—"}</td>
                        <td className="px-4 py-1.5 font-mono text-emerald-700" dir="ltr">{l.creditSar > 0 ? fmt(l.creditSar) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === "vat" && canViewVat && (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-36">
                <LatinDateInput value={from} onChange={setFrom} className="py-1.5" />
              </div>
              <div className="w-36">
                <LatinDateInput value={to} onChange={setTo} className="py-1.5" />
              </div>
            </div>
            {canExport && vat && !financialMasked && onPrintVat && (
              <button
                type="button"
                onClick={() => onPrintVat(vat)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 active:bg-teal-900 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition-all duration-150 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{t("تصدير PDF", "Export PDF")}</span>
              </button>
            )}
          </div>

          {vat && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="text-[11px] text-slate-500">{t("المبيعات الخاضعة للضريبة", "Taxable Base")}</div>
                  <div className="text-base font-extrabold font-mono text-[#17243A] mt-0.5" dir="ltr">{fmt(vat.taxableBaseSar)}</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="text-[11px] text-slate-500">{t("رسوم حكومية معفاة", "Exempt Gov Fees")}</div>
                  <div className="text-base font-extrabold font-mono text-slate-700 mt-0.5" dir="ltr">{fmt(vat.exemptGovFeesSar)}</div>
                </div>
                <div className="rounded-xl border border-[#0F766E]/40 bg-[#F0F8F8] p-3">
                  <div className="text-[11px] font-bold text-[#0F766E]">{t("ضريبة المخرجات (15%)", "Output VAT (15%)")}</div>
                  <div className="text-base font-extrabold font-mono text-[#17243A] mt-0.5" dir="ltr">{fmt(vat.outputVatSar)}</div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                  <div className="text-[11px] font-bold text-emerald-800">{t("صافي الضريبة المستحقة", "Net VAT Payable")}</div>
                  <div className="text-base font-extrabold font-mono text-emerald-900 mt-0.5" dir="ltr">{fmt(vat.netVatPayableSar)}</div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
                <table className="w-full text-xs text-start">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 text-start">{t("التاريخ", "Date")}</th>
                      <th className="px-3 py-2 text-start">{t("الفاتورة", "Invoice")}</th>
                      <th className="px-3 py-2 text-start">{t("العميل", "Client")}</th>
                      <th className="px-3 py-2 text-start">{t("الرقم الضريبي", "VAT No")}</th>
                      <th className="px-3 py-2 text-start">{t("الخاضع", "Taxable")}</th>
                      <th className="px-3 py-2 text-start">{t("المعفاة", "Exempt")}</th>
                      <th className="px-3 py-2 text-start">{t("الضريبة 15%", "VAT 15%")}</th>
                      <th className="px-3 py-2 text-start">{t("الإجمالي", "Total")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {vat.rows.map((r) => (
                      <tr key={r.id}>
                        <td className="px-3 py-2 font-mono text-slate-500" dir="ltr">{r.date}</td>
                        <td className="px-3 py-2 font-mono font-bold" dir="ltr">{r.code}</td>
                        <td className="px-3 py-2">{r.customerName}</td>
                        <td className="px-3 py-2 font-mono text-slate-500" dir="ltr">{r.clientTaxNumber}</td>
                        <td className="px-3 py-2 font-mono" dir="ltr">{fmt(r.baseAmountSar)}</td>
                        <td className="px-3 py-2 font-mono" dir="ltr">{fmt(r.exemptGovFeesSar)}</td>
                        <td className="px-3 py-2 font-mono font-bold text-[#0F766E]" dir="ltr">{fmt(r.vatAmountSar)}</td>
                        <td className="px-3 py-2 font-mono font-bold" dir="ltr">{fmt(r.totalAmountSar)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

