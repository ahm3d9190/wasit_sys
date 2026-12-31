import React, { useMemo, useState } from "react";
import { RichEntityText } from "../ui/RichEntityText.tsx";
import { ExternalLink, X } from "lucide-react";
import type {
  ExpenseRecord,
  InvoiceRecord,
  PaymentRecord,
  VoucherRecord,
} from "../../shared/types.ts";
import { useI18n } from "../../i18n.tsx";
import { EntityActivityLogPanel } from "../logs/EntityActivityLogPanel.tsx";

type ClientFileSubTab = "invoices" | "payments" | "expenses" | "vouchers" | "statement" | "log";

export function ClientFinancialFileDrawer({
  customer,
  invoices,
  payments,
  expenses,
  vouchers,
  requestIds,
  financialMasked,
  onClose,
  onJumpToClientProfile,
}: {
  customer: { id: string; name: string } | null;
  invoices: InvoiceRecord[];
  payments: PaymentRecord[];
  expenses: ExpenseRecord[];
  vouchers: VoucherRecord[];
  requestIds: Set<string>;
  financialMasked: boolean;
  onClose: () => void;
  onJumpToClientProfile?: (customerId: string, customerName: string) => void;
}) {
  const { t, lang } = useI18n();
  const [subTab, setSubTab] = useState<ClientFileSubTab>("invoices");

  const clientData = useMemo(() => {
    if (!customer) {
      return {
        invList: [] as InvoiceRecord[],
        pmtList: [] as PaymentRecord[],
        expList: [] as ExpenseRecord[],
        vchList: [] as VoucherRecord[],
        ledgerRows: [] as Array<{
          id: string;
          date: string;
          code: string;
          desc: string;
          debit: number;
          credit: number;
          balance: number;
        }>,
        totalInvoiced: 0,
        billableExpenses: 0,
        officeDirectExpenses: 0,
        totalCollected: 0,
        remainingOnClient: 0,
      };
    }

    const invList = invoices.filter((i) => i.customerId === customer.id);
    const pmtList = payments.filter((p) => p.customerId === customer.id);
    const expList = expenses.filter(
      (e) => e.customerId === customer.id || (e.requestId && requestIds.has(e.requestId))
    );
    const linkedIds = new Set<string>([
      ...invList.map((i) => i.id),
      ...pmtList.map((p) => p.id),
      ...expList.map((e) => e.id),
    ]);
    const vchList = vouchers.filter((v) => linkedIds.has(v.linkedEntityId));

    const totalInvoiced = invList
      .filter((i) => i.status !== "VOIDED")
      .reduce((s, i) => s + i.totalAmountSar, 0);
    const billableExpenses = expList
      .filter((e) => e.chargeToClient)
      .reduce((s, e) => s + (e.isReversal ? -e.amountSar : e.amountSar), 0);
    const officeDirectExpenses = expList
      .filter((e) => !e.chargeToClient)
      .reduce((s, e) => s + (e.isReversal ? -e.amountSar : e.amountSar), 0);
    const totalCollected = pmtList.reduce(
      (s, p) => s + (p.isReversal ? -p.amountSar : p.amountSar),
      0
    );
    const remainingOnClient = Math.max(0, totalInvoiced + billableExpenses - totalCollected);

    const rawLedger = [
      ...invList
        .filter((i) => i.status !== "VOIDED")
        .map((i) => ({
          id: i.id,
          date: i.createdAt,
          code: i.code,
          desc: t("فاتورة", "Invoice") + (i.notes ? ` — ${i.notes}` : ""),
          debit: i.totalAmountSar,
          credit: 0,
        })),
      ...pmtList.map((p) => ({
        id: p.id,
        date: p.createdAt,
        code: p.code,
        desc: p.isReversal
          ? t("قيد عكسي / استرداد", "Reversal / Refund")
          : `${t("دفعة مستلمة", "Payment")} (${p.referenceNo})`,
        debit: p.isReversal ? p.amountSar : 0,
        credit: p.isReversal ? 0 : p.amountSar,
      })),
      ...expList
        .filter((e) => e.chargeToClient)
        .map((e) => ({
          id: e.id,
          date: e.createdAt,
          code: e.code,
          desc: `${t("مصروف محمّل على العميل", "Billable Expense")}: ${e.category}`,
          debit: e.isReversal ? 0 : e.amountSar,
          credit: e.isReversal ? e.amountSar : 0,
        })),
    ].sort((a, b) => a.date.localeCompare(b.date));

    let running = 0;
    const ledgerRows = rawLedger.map((r) => {
      running = Math.round((running + r.debit - r.credit) * 100) / 100;
      return { ...r, balance: running };
    });

    return {
      invList,
      pmtList,
      expList,
      vchList,
      ledgerRows,
      totalInvoiced,
      billableExpenses,
      officeDirectExpenses,
      totalCollected,
      remainingOnClient,
    };
  }, [customer, invoices, payments, expenses, vouchers, requestIds, t]);

  if (!customer) return null;

  const fmt = (n: number) => (financialMasked ? "••••" : `${n.toLocaleString("en-US")} SAR`);

  const subTabs: Array<{ key: ClientFileSubTab; label: string; count: number }> = [
    { key: "invoices", label: t("الفواتير", "Invoices"), count: clientData.invList.length },
    { key: "payments", label: t("الدفعات والعكس", "Payments"), count: clientData.pmtList.length },
    { key: "expenses", label: t("المصروفات والتذاكر", "Expenses"), count: clientData.expList.length },
    { key: "vouchers", label: t("السندات", "Vouchers"), count: clientData.vchList.length },
    { key: "statement", label: t("كشف الحساب التراكمي", "Ledger"), count: clientData.ledgerRows.length },
    { key: "log", label: t("سجل المالية", "Finance Log"), count: 0 },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#0F2033]/40 backdrop-blur-xs wasit-backdrop-enter"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl h-full bg-white/95 backdrop-blur-xl shadow-2xl border-s border-slate-200 flex flex-col overflow-hidden wasit-drawer-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative px-5 py-4 pe-14 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-l from-[#F0F8F8] to-white shrink-0">
          <div className="min-w-0">
            <div className="text-[11px] font-bold text-[#0F766E]">
              {t("الملف المحاسبي للعميل", "Client Financial File")}
            </div>
            <h3 className="text-lg font-extrabold text-[#17243A] truncate">{customer.name}</h3>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onJumpToClientProfile && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onJumpToClientProfile(customer.id, customer.name);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#0F766E]/30 bg-white text-[#0F766E] hover:bg-teal-50 text-xs font-bold cursor-pointer"
              >
                <span>{t("فتح ملف العميل الرئيسي", "Open Client Profile")}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("إغلاق", "Close")}
            className="absolute top-3 end-3 p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-[11px] text-slate-500">{t("إجمالي المفوتر", "Invoiced")}</div>
              <div className="text-sm font-extrabold font-mono text-[#17243A] mt-0.5" dir="ltr">
                {fmt(clientData.totalInvoiced)}
              </div>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
              <div className="text-[11px] text-amber-800">{t("المصروفات المحمّلة على العميل", "Billable Expenses")}</div>
              <div className="text-sm font-extrabold font-mono text-amber-900 mt-0.5" dir="ltr">
                {fmt(clientData.billableExpenses)}
              </div>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
              <div className="text-[11px] text-emerald-800">{t("إجمالي المحصّل", "Collected")}</div>
              <div className="text-sm font-extrabold font-mono text-emerald-800 mt-0.5" dir="ltr">
                {fmt(clientData.totalCollected)}
              </div>
            </div>
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3">
              <div className="text-[11px] text-rose-800">{t("المتبقي على العميل", "Remaining Due")}</div>
              <div className="text-sm font-extrabold font-mono text-rose-800 mt-0.5" dir="ltr">
                {fmt(clientData.remainingOnClient)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] text-slate-600">{t("المصروفات المباشرة على المكتب", "Office Direct Costs")}</div>
              <div className="text-sm font-extrabold font-mono text-slate-700 mt-0.5" dir="ltr">
                {fmt(clientData.officeDirectExpenses)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 pb-2">
            {subTabs.map((st) => (
              <button
                key={st.key}
                type="button"
                onClick={() => setSubTab(st.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition ${
                  subTab === st.key
                    ? "bg-[#0F766E] text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {st.label} ({st.count})
              </button>
            ))}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
            {subTab === "invoices" && (
              <table className="w-full text-xs text-start">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 text-start">{t("الكود", "Code")}</th>
                    <th className="px-3 py-2 text-start">{t("الإجمالي", "Total")}</th>
                    <th className="px-3 py-2 text-start">{t("المدفوع", "Paid")}</th>
                    <th className="px-3 py-2 text-start">{t("الحالة", "Status")}</th>
                    <th className="px-3 py-2 text-start">{t("التاريخ", "Date")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {clientData.invList.map((i) => (
                    <tr key={i.id}>
                      <td className="px-3 py-2 font-mono font-bold" dir="ltr"><RichEntityText text={i.code} /></td>
                      <td className="px-3 py-2 font-mono" dir="ltr">{fmt(i.totalAmountSar)}</td>
                      <td className="px-3 py-2 font-mono text-emerald-700" dir="ltr">{fmt(i.paidAmountSar)}</td>
                      <td className="px-3 py-2">{i.status}</td>
                      <td className="px-3 py-2 font-mono text-slate-500" dir="ltr">{i.createdAt.slice(0, 10)}</td>
                    </tr>
                  ))}
                  {clientData.invList.length === 0 && (
                    <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-400">{t("لا توجد فواتير", "No invoices")}</td></tr>
                  )}
                </tbody>
              </table>
            )}

            {subTab === "payments" && (
              <table className="w-full text-xs text-start">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 text-start">{t("الكود", "Code")}</th>
                    <th className="px-3 py-2 text-start">{t("المبلغ", "Amount")}</th>
                    <th className="px-3 py-2 text-start">{t("الطريقة / المرجع", "Method / Ref")}</th>
                    <th className="px-3 py-2 text-start">{t("التاريخ", "Date")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {clientData.pmtList.map((p) => (
                    <tr key={p.id}>
                      <td className="px-3 py-2 font-mono font-bold" dir="ltr"><RichEntityText text={p.code} /></td>
                      <td className={`px-3 py-2 font-mono font-bold ${p.isReversal ? "text-rose-700" : "text-emerald-700"}`} dir="ltr">
                        {p.isReversal ? "-" : ""}{fmt(p.amountSar)}
                      </td>
                      <td className="px-3 py-2">{p.method} · {p.referenceNo}</td>
                      <td className="px-3 py-2 font-mono text-slate-500" dir="ltr">{p.createdAt.slice(0, 10)}</td>
                    </tr>
                  ))}
                  {clientData.pmtList.length === 0 && (
                    <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-400">{t("لا توجد دفعات", "No payments")}</td></tr>
                  )}
                </tbody>
              </table>
            )}

            {subTab === "expenses" && (
              <table className="w-full text-xs text-start">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 text-start">{t("الكود", "Code")}</th>
                    <th className="px-3 py-2 text-start">{t("التصنيف والبيان", "Category & Details")}</th>
                    <th className="px-3 py-2 text-start">{t("التحميل", "Allocation")}</th>
                    <th className="px-3 py-2 text-start">{t("المبلغ", "Amount")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {clientData.expList.map((e) => (
                    <tr key={e.id}>
                      <td className="px-3 py-2 font-mono font-bold" dir="ltr"><RichEntityText text={e.code} /></td>
                      <td className="px-3 py-2">{e.category} — {e.description}</td>
                      <td className="px-3 py-2">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${e.chargeToClient ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700"}`}>
                          {e.chargeToClient ? t("محمّل على العميل", "Charged to Client") : t("على المكتب", "Office Cost")}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono font-bold" dir="ltr">{fmt(e.amountSar)}</td>
                    </tr>
                  ))}
                  {clientData.expList.length === 0 && (
                    <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-400">{t("لا توجد مصروفات مرتبطة", "No linked expenses")}</td></tr>
                  )}
                </tbody>
              </table>
            )}

            {subTab === "vouchers" && (
              <table className="w-full text-xs text-start">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 text-start">{t("السند", "Voucher")}</th>
                    <th className="px-3 py-2 text-start">{t("النوع", "Type")}</th>
                    <th className="px-3 py-2 text-start">{t("المبلغ", "Amount")}</th>
                    <th className="px-3 py-2 text-start">{t("البيان", "Description")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {clientData.vchList.map((v) => (
                    <tr key={v.id}>
                      <td className="px-3 py-2 font-mono font-bold" dir="ltr"><RichEntityText text={v.code} /></td>
                      <td className="px-3 py-2">{v.type === "RECEIPT" ? t("سند قبض", "Receipt") : t("سند صرف", "Payment")}</td>
                      <td className="px-3 py-2 font-mono font-bold" dir="ltr">{fmt(v.amountSar)}</td>
                      <td className="px-3 py-2">{v.description}</td>
                    </tr>
                  ))}
                  {clientData.vchList.length === 0 && (
                    <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-400">{t("لا توجد سندات", "No vouchers")}</td></tr>
                  )}
                </tbody>
              </table>
            )}

            {subTab === "statement" && (
              <table className="w-full text-xs text-start">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 text-start">{t("التاريخ", "Date")}</th>
                    <th className="px-3 py-2 text-start">{t("المرجع", "Code")}</th>
                    <th className="px-3 py-2 text-start">{t("البيان", "Description")}</th>
                    <th className="px-3 py-2 text-start">{t("مدين", "Debit")}</th>
                    <th className="px-3 py-2 text-start">{t("دائن", "Credit")}</th>
                    <th className="px-3 py-2 text-start">{t("الرصيد", "Balance")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {clientData.ledgerRows.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2 font-mono text-slate-500" dir="ltr">
                        {new Date(r.date).toLocaleDateString(lang === "ar" ? "ar-SA-u-nu-latn" : "en-US")}
                      </td>
                      <td className="px-3 py-2 font-mono font-bold" dir="ltr"><RichEntityText text={r.code} /></td>
                      <td className="px-3 py-2">{r.desc}</td>
                      <td className="px-3 py-2 font-mono text-rose-700" dir="ltr">{r.debit > 0 ? r.debit.toLocaleString("en-US") : "—"}</td>
                      <td className="px-3 py-2 font-mono text-emerald-700" dir="ltr">{r.credit > 0 ? r.credit.toLocaleString("en-US") : "—"}</td>
                      <td className="px-3 py-2 font-mono font-bold" dir="ltr">{fmt(r.balance)}</td>
                    </tr>
                  ))}
                  {clientData.ledgerRows.length === 0 && (
                    <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-400">{t("لا توجد حركات", "No ledger entries")}</td></tr>
                  )}
                </tbody>
              </table>
            )}

            {subTab === "log" && (
              <div className="p-3">
                <EntityActivityLogPanel
                  entityType="client"
                  entityId={customer.id}
                  entityName={customer.name}
                  mode="section"
                  defaultModule="finance"
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

