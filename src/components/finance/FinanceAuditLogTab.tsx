import React, { useCallback, useEffect, useState } from "react";
import { History, RefreshCw, Search } from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { useI18n } from "../../i18n.tsx";
import { LatinDateInput } from "../ui/LatinDateTimeInput.tsx";
import { RichEntityText } from "../ui/RichEntityText.tsx";

interface AuditLogRow {
  id: string;
  actionType: string;
  entityType: string;
  entityCode: string;
  amountSar: number;
  customerName?: string | null;
  delegateName?: string | null;
  actorId: string;
  actorName: string;
  beforeAfterSummary: string;
  notes?: string | null;
  createdAt: string;
}

interface AuditLogResponse {
  logs: AuditLogRow[];
  actors: Array<{ id: string; name: string }>;
  customers: Array<{ id: string; name: string }>;
  delegates: Array<{ id: string; name: string }>;
}

const ACTION_LABELS_AR: Record<string, string> = {
  FINANCE_QUOTE_CREATED: "إنشاء عرض سعر",
  FINANCE_QUOTE_CONVERTED_TO_INVOICE: "تحويل عرض لفاتورة",
  FINANCE_INVOICE_ISSUED: "إصدار فاتورة",
  FINANCE_PAYMENT_RECORDED: "تسجيل دفعة",
  FINANCE_PAYMENT_REVERSED: "قيد عكسي / استرداد",
  FINANCE_EXPENSE_RECORDED: "تسجيل مصروف",
};

export function FinanceAuditLogTab({ financialMasked }: { financialMasked: boolean }) {
  const { t, lang } = useI18n();
  const [data, setData] = useState<AuditLogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionType, setActionType] = useState("");
  const [actorId, setActorId] = useState("");
  const [partyId, setPartyId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [q, setQ] = useState("");

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (actionType) qs.set("actionType", actionType);
      if (actorId) qs.set("actorId", actorId);
      if (partyId) qs.set("partyId", partyId);
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      if (q.trim()) qs.set("q", q.trim());
      const res = await apiRequest<AuditLogResponse>(`/finance/audit-log?${qs.toString()}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [actionType, actorId, partyId, from, to, q]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const parties = [
    ...(data?.customers || []).map((c) => ({ id: c.id, label: `${t("عميل:", "Client:")} ${c.name}` })),
    ...(data?.delegates || []).map((d) => ({ id: d.id, label: `${t("مندوب:", "Delegate:")} ${d.name}` })),
  ];

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("بحث بالكود، الموظف، أو البيان...", "Search code, staff, or details...")}
            className="w-full rounded-lg border border-slate-200 ps-8 pe-3 py-1.5 text-xs focus:border-[#0F766E] focus:outline-none"
          />
        </div>
        <select
          value={actionType}
          onChange={(e) => setActionType(e.target.value)}
          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white"
        >
          <option value="">{t("كل الإجراءات", "All Actions")}</option>
          {Object.entries(ACTION_LABELS_AR).map(([k, lbl]) => (
            <option key={k} value={k}>
              {lang === "ar" ? lbl : k}
            </option>
          ))}
        </select>
        <select
          value={actorId}
          onChange={(e) => setActorId(e.target.value)}
          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white"
        >
          <option value="">{t("كل الموظفين", "All Staff")}</option>
          {(data?.actors || []).map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <select
          value={partyId}
          onChange={(e) => setPartyId(e.target.value)}
          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white"
        >
          <option value="">{t("كل الأطراف (عميل/مندوب)", "All Parties")}</option>
          {parties.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-1.5">
          <div className="w-full">
            <LatinDateInput value={from} onChange={setFrom} className="py-1.5 text-[11px]" />
          </div>
          <div className="w-full">
            <LatinDateInput value={to} onChange={setTo} className="py-1.5 text-[11px]" />
          </div>
          <button
            type="button"
            onClick={() => void loadLogs()}
            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 shrink-0 cursor-pointer"
            title={t("تحديث", "Refresh")}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-x-auto">
        <table className="w-full text-xs text-start">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
            <tr>
              <th className="px-3 py-2.5 text-start font-bold">{t("التاريخ", "Date")}</th>
              <th className="px-3 py-2.5 text-start font-bold">{t("الإجراء", "Action")}</th>
              <th className="px-3 py-2.5 text-start font-bold">{t("المرجع", "Code")}</th>
              <th className="px-3 py-2.5 text-start font-bold">{t("المبلغ", "Amount")}</th>
              <th className="px-3 py-2.5 text-start font-bold">{t("الطرف", "Party")}</th>
              <th className="px-3 py-2.5 text-start font-bold">{t("الموظف", "Staff")}</th>
              <th className="px-3 py-2.5 text-start font-bold">{t("البيان والتفاصيل", "Summary")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(data?.logs || []).length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                  <History className="w-5 h-5 mx-auto mb-1 opacity-50" />
                  {loading
                    ? t("جارٍ تحميل سجل الحركة المالية...", "Loading financial audit log...")
                    : t("لا توجد حركات مالية مطابقة للفلتر.", "No matching financial audit entries.")}
                </td>
              </tr>
            ) : (
              (data?.logs || []).map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/70">
                  <td className="px-3 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap" dir="ltr">
                    {new Date(row.createdAt).toLocaleString(lang === "ar" ? "ar-SA-u-nu-latn" : "en-US")}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <span className="px-2 py-0.5 rounded-full bg-teal-50 text-[#0F766E] border border-teal-200 text-[10px] font-bold">
                      {ACTION_LABELS_AR[row.actionType] || row.actionType}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 font-mono font-bold text-[#17243A] whitespace-nowrap" dir="ltr">
                    <RichEntityText text={row.entityCode} />
                  </td>
                  <td className="px-3 py-2.5 font-mono font-bold text-[#17243A] whitespace-nowrap" dir="ltr">
                    {financialMasked ? "••••" : `${row.amountSar.toLocaleString("en-US")} SAR`}
                  </td>
                  <td className="px-3 py-2.5 text-slate-700">
                    {row.customerName || row.delegateName || "—"}
                  </td>
                  <td className="px-3 py-2.5 font-semibold text-slate-700 whitespace-nowrap">
                    {row.actorName}
                  </td>
                  <td className="px-3 py-2.5 text-slate-700">
                    <div>
                      <RichEntityText text={row.beforeAfterSummary} />
                    </div>
                    {row.notes && (
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        <RichEntityText text={row.notes} />
                      </div>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

