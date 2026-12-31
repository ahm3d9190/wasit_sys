import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  Coins,
  Download,
  MessageSquare,
  Search,
} from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { LatinDateInput } from "../ui/LatinDateTimeInput.tsx";
import { openWhatsAppStationChat } from "../../lib/navFocus.ts";
import { exportStyledExcel } from "../../shared/excelEngine.ts";
import { toLatinDigits } from "../../shared/latinDigits.ts";
import { WASIT_UI_CLASSES } from "../../styles/designTokens.ts";
import { BTN_PRIMARY, BTN_SECONDARY, INPUT_CLS, Modal } from "../ui.tsx";
import { EntityJumpLink } from "../ui/EntityJumpLink.tsx";
import type { WhatsAppPaymentPromise } from "../../shared/types.ts";

interface DebtorRow {
  invoiceId: string;
  invoiceNumber: string;
  customerId: string | null;
  customerName: string;
  customerPhone: string | null;
  amountDue: number;
  totalAmount: number;
  dueDate: string | null;
  daysOverdue: number;
  status: string;
}

type DebtorCategory = "ALL" | "DUE_SOON" | "OVERDUE_1_7" | "OVERDUE_8_30" | "OVERDUE_30_PLUS" | "PROMISED" | "PARTIAL";

export function WhatsAppDebtorsTab({
  isAr,
  onToast,
  onOpenChatByPhone,
}: {
  isAr: boolean;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
  onOpenChatByPhone: (phone: string, clientId?: string | null, name?: string | null, prefill?: string) => void;
}) {
  const [debtors, setDebtors] = useState<DebtorRow[]>([]);
  const [promises, setPromises] = useState<WhatsAppPaymentPromise[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<DebtorCategory>("ALL");

  const [promiseModalRow, setPromiseModalRow] = useState<DebtorRow | null>(null);
  const [promisedAmount, setPromisedAmount] = useState("");
  const [promisedDate, setPromisedDate] = useState("");
  const [promisedNotes, setPromisedNotes] = useState("");
  const [savingPromise, setSavingPromise] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [debRes, promRes] = await Promise.all([
        apiRequest<{ debtors: DebtorRow[] }>("/whatsapp/ops/debtors", { skipOfflineCache: true }),
        apiRequest<{ promises: WhatsAppPaymentPromise[] }>("/whatsapp/ops/payment-promises", {
          skipOfflineCache: true,
        }),
      ]);
      setDebtors(debRes.debtors || []);
      setPromises(promRes.promises || []);
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const promiseByInvoice = useMemo(() => {
    const map = new Map<string, WhatsAppPaymentPromise>();
    for (const p of promises) {
      if (p.invoiceId && p.status === "PENDING") map.set(p.invoiceId, p);
    }
    return map;
  }, [promises]);

  const summary = useMemo(() => {
    const totalOutstanding = debtors.reduce((s, d) => s + d.amountDue, 0);
    const overdueAmount = debtors
      .filter((d) => d.daysOverdue > 0)
      .reduce((s, d) => s + d.amountDue, 0);
    const pendingPromises = promises.filter((p) => p.status === "PENDING").length;
    return {
      totalOutstanding,
      debtorCount: new Set(debtors.map((d) => d.customerId).filter(Boolean)).size,
      overdueAmount,
      pendingPromises,
    };
  }, [debtors, promises]);

  const filtered = useMemo(() => {
    const q = toLatinDigits(search.trim().toLowerCase());
    return debtors.filter((d) => {
      if (category === "DUE_SOON" && d.daysOverdue > 0) return false;
      if (category === "OVERDUE_1_7" && (d.daysOverdue < 1 || d.daysOverdue > 7)) return false;
      if (category === "OVERDUE_8_30" && (d.daysOverdue < 8 || d.daysOverdue > 30)) return false;
      if (category === "OVERDUE_30_PLUS" && d.daysOverdue <= 30) return false;
      if (category === "PROMISED" && !promiseByInvoice.has(d.invoiceId)) return false;
      if (category === "PARTIAL" && d.status !== "PARTIALLY_PAID") return false;
      if (!q) return true;
      return `${d.customerName} ${d.invoiceNumber} ${d.customerPhone || ""}`.toLowerCase().includes(q);
    });
  }, [debtors, category, search, promiseByInvoice]);

  const handleExportExcel = async () => {
    try {
      await exportStyledExcel({
        filename: `wasit-debtors-${new Date().toISOString().slice(0, 10)}.xlsx`,
        sheetName: "المديونون والتحصيل",
        title: "تقرير المديونين والتحصيل — وسيط التعاون",
        rtl: true,
        columns: [
          { key: "invoiceNumber", header: "رقم الفاتورة", width: 18 },
          { key: "customerName", header: "العميل", width: 28 },
          { key: "customerPhone", header: "الجوال", width: 18 },
          { key: "amountDue", header: "المتبقي (SAR)", width: 16 },
          { key: "totalAmount", header: "الإجمالي (SAR)", width: 16 },
          { key: "daysOverdue", header: "أيام التأخير", width: 14 },
          { key: "dueDate", header: "تاريخ الاستحقاق", width: 16 },
        ],
        rows: filtered.map((d) => ({
          invoiceNumber: toLatinDigits(d.invoiceNumber),
          customerName: d.customerName,
          customerPhone: toLatinDigits(d.customerPhone || "—"),
          amountDue: d.amountDue,
          totalAmount: d.totalAmount,
          daysOverdue: d.daysOverdue,
          dueDate: d.dueDate ? toLatinDigits(d.dueDate.slice(0, 10)) : "—",
        })),
      });
      onToast("success", isAr ? "تم تصدير تقرير المديونين (Excel RTL)" : "Debtors Excel exported");
    } catch (err) {
      onToast("error", (err as Error).message);
    }
  };

  const handleSavePromise = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promiseModalRow) return;
    const cleanDate = toLatinDigits(promisedDate || "").trim();
    if (!cleanDate) {
      onToast("error", isAr ? "يرجى تحديد تاريخ السداد الموعود" : "Please select a promised date");
      return;
    }
    const cleanAmount = Number(toLatinDigits(promisedAmount || "")) || promiseModalRow.amountDue;
    setSavingPromise(true);
    try {
      const res = await apiRequest<{ promise: WhatsAppPaymentPromise }>("/whatsapp/ops/payment-promises", {
        method: "POST",
        body: {
          chatId: `inv-${promiseModalRow.invoiceId}`,
          customerId: promiseModalRow.customerId,
          invoiceId: promiseModalRow.invoiceId,
          invoiceNumber: promiseModalRow.invoiceNumber,
          customerName: promiseModalRow.customerName,
          phone: promiseModalRow.customerPhone || undefined,
          promisedAmount: cleanAmount,
          promisedDate: cleanDate,
          notes: promisedNotes,
        },
      });
      if (res?.promise) {
        setPromises((prev) => [res.promise, ...prev.filter((p) => p.id !== res.promise.id)]);
      }
      // Best-effort follow-up task creation (never blocks modal close or promise persistence)
      void apiRequest("/whatsapp/ops/tasks", {
        method: "POST",
        body: {
          linkedEntityType: "invoice",
          linkedEntityId: promiseModalRow.invoiceId,
          linkedEntityCode: promiseModalRow.invoiceNumber,
          title: `متابعة وعد سداد فاتورة ${promiseModalRow.invoiceNumber} (${promiseModalRow.customerName})`,
          priority: "HIGH",
          dueAt: cleanDate,
        },
      }).catch(() => undefined);

      setPromiseModalRow(null);
      setPromisedAmount("");
      setPromisedDate("");
      setPromisedNotes("");
      onToast("success", isAr ? "تم تسجيل وعد السداد بنجاح" : "Promise-to-pay saved");
      void loadData();
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setSavingPromise(false);
    }
  };

  const handleUpdatePromiseStatus = async (
    id: string,
    status: WhatsAppPaymentPromise["status"]
  ) => {
    try {
      await apiRequest(`/whatsapp/ops/payment-promises/${id}`, {
        method: "PATCH",
        body: { status },
      });
      await loadData();
    } catch (err) {
      onToast("error", (err as Error).message);
    }
  };

  const sendReminder = (row: DebtorRow) => {
    const msg = `مرحباً ${row.customerName}،\nنذكركم بأن الفاتورة رقم ${row.invoiceNumber} مستحقة السداد بمبلغ متبقٍ ${toLatinDigits(row.amountDue.toFixed(2))} ر.س.\nنأمل المبادرة بالسداد أو تزويدنا بموعد السداد المتوقع.`;
    if (row.customerPhone) {
      onOpenChatByPhone(row.customerPhone, row.customerId, row.customerName, msg);
    } else {
      openWhatsAppStationChat({
        phone: "",
        name: row.customerName,
        entityType: "client",
        entityId: row.customerId,
        entityCode: row.invoiceNumber,
        invoiceId: row.invoiceId,
        prefillText: msg,
      });
    }
  };

  if (loading) {
    return <div className={WASIT_UI_CLASSES.loadingBox}>{isAr ? "جارٍ تحميل المديونين..." : "Loading debtors..."}</div>;
  }

  return (
    <div className="space-y-3">
      {/* KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className={`${WASIT_UI_CLASSES.card} p-3`}>
          <div className="text-[11px] font-bold text-slate-500">{isAr ? "إجمالي المبالغ المستحقة" : "Total Outstanding"}</div>
          <div className="mt-1 text-lg font-extrabold text-[#0F2933] tabular-nums">
            {toLatinDigits(summary.totalOutstanding.toLocaleString("en-US"))} SAR
          </div>
        </div>
        <div className={`${WASIT_UI_CLASSES.card} p-3`}>
          <div className="text-[11px] font-bold text-slate-500">{isAr ? "عدد العملاء المديونين" : "Debtors"}</div>
          <div className="mt-1 text-lg font-extrabold text-[#0F766E] tabular-nums">
            {toLatinDigits(String(summary.debtorCount))}
          </div>
        </div>
        <div className={`${WASIT_UI_CLASSES.card} p-3`}>
          <div className="text-[11px] font-bold text-slate-500">{isAr ? "المتأخرات المستحقة" : "Overdue Amount"}</div>
          <div className="mt-1 text-lg font-extrabold text-rose-700 tabular-nums">
            {toLatinDigits(summary.overdueAmount.toLocaleString("en-US"))} SAR
          </div>
        </div>
        <div className={`${WASIT_UI_CLASSES.card} p-3`}>
          <div className="text-[11px] font-bold text-slate-500">{isAr ? "وعود سداد نشطة" : "Active Promises"}</div>
          <div className="mt-1 text-lg font-extrabold text-[#C9A227] tabular-nums">
            {toLatinDigits(String(summary.pendingPromises))}
          </div>
        </div>
      </div>

      {/* Filters + Export */}
      <div className={`${WASIT_UI_CLASSES.card} p-3 flex flex-wrap items-center justify-between gap-2`}>
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["ALL", isAr ? "الكل" : "All"],
              ["DUE_SOON", isAr ? "مستحقة قريباً" : "Due Soon"],
              ["OVERDUE_1_7", isAr ? "تأخير 1-7 أيام" : "1-7d"],
              ["OVERDUE_8_30", isAr ? "تأخير 8-30 يوم" : "8-30d"],
              ["OVERDUE_30_PLUS", isAr ? "+30 يوم" : "30+d"],
              ["PROMISED", isAr ? "وعد سداد" : "Promised"],
              ["PARTIAL", isAr ? "مدفوعة جزئياً" : "Partial"],
            ] as Array<[DebtorCategory, string]>
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setCategory(k)}
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                category === k ? WASIT_UI_CLASSES.pillActive : WASIT_UI_CLASSES.pillInactive
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute start-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isAr ? "بحث بالعميل أو الفاتورة..." : "Search..."}
              className="rounded-lg border border-[#E2E8F0] ps-8 pe-2.5 py-1.5 text-xs"
            />
          </div>
          <button
            type="button"
            onClick={() => void handleExportExcel()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-bold text-[#0F766E] hover:bg-teal-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isAr ? "تصدير Excel" : "Export Excel"}</span>
          </button>
        </div>
      </div>

      {/* Table */}
      <div className={WASIT_UI_CLASSES.tableWrap}>
        <table className="w-full text-xs">
          <thead className={WASIT_UI_CLASSES.tableHead}>
            <tr>
              <th className="p-3 text-start">{isAr ? "الفاتورة" : "Invoice"}</th>
              <th className="p-3 text-start">{isAr ? "العميل" : "Customer"}</th>
              <th className="p-3 text-start">{isAr ? "المبلغ المتبقي" : "Due"}</th>
              <th className="p-3 text-start">{isAr ? "التأخير" : "Overdue"}</th>
              <th className="p-3 text-start">{isAr ? "وعد السداد" : "Promise"}</th>
              <th className="p-3 text-end">{isAr ? "إجراءات" : "Actions"}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0]">
            {filtered.map((d) => {
              const activePromise = promiseByInvoice.get(d.invoiceId);
              return (
                <tr key={d.invoiceId} className={WASIT_UI_CLASSES.tableRow}>
                  <td className="p-3 font-mono font-bold text-[#0F2933]">{toLatinDigits(d.invoiceNumber)}</td>
                  <td className="p-3">
                    <div className="font-bold text-[#0F2933]">{d.customerName}</div>
                    <div className="flex items-center gap-2 text-[11px] text-slate-500">
                      <span dir="ltr">{toLatinDigits(d.customerPhone || "بدون رقم")}</span>
                      {d.customerId && (
                        <EntityJumpLink entityType="client" entityId={d.customerId} label={isAr ? "ملف العميل" : "Profile"} />
                      )}
                    </div>
                  </td>
                  <td className="p-3 font-extrabold text-rose-700 tabular-nums">
                    {toLatinDigits(d.amountDue.toLocaleString("en-US"))} SAR
                  </td>
                  <td className="p-3">
                    {d.daysOverdue > 0 ? (
                      <span className={WASIT_UI_CLASSES.badgeDanger}>
                        {toLatinDigits(String(d.daysOverdue))} {isAr ? "يوم" : "d"}
                      </span>
                    ) : (
                      <span className={WASIT_UI_CLASSES.badgeTeal}>{isAr ? "جاري" : "Current"}</span>
                    )}
                  </td>
                  <td className="p-3">
                    {activePromise ? (
                      <div className="space-y-1">
                        <span className={WASIT_UI_CLASSES.badgeGold}>
                          <CalendarClock className="w-3 h-3" />
                          {toLatinDigits(activePromise.promisedDate.slice(0, 10))}
                        </span>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => void handleUpdatePromiseStatus(activePromise.id, "FULFILLED")}
                            className="text-[10px] font-bold text-[#0F766E] hover:underline"
                          >
                            {isAr ? "تم السداد" : "Fulfilled"}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUpdatePromiseStatus(activePromise.id, "BROKEN")}
                            className="text-[10px] font-bold text-rose-600 hover:underline"
                          >
                            {isAr ? "مخالف" : "Broken"}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="p-3 text-end">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => sendReminder(d)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#0F766E] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#115E59]"
                      >
                        <MessageSquare className="w-3 h-3" />
                        <span>{isAr ? "تذكير واتساب" : "Remind"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPromiseModalRow(d);
                          setPromisedAmount(String(d.amountDue));
                          setPromisedDate(new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10));
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-[11px] font-bold text-[#0F2933] hover:bg-amber-50"
                      >
                        <Coins className="w-3 h-3 text-[#C9A227]" />
                        <span>{isAr ? "وعد سداد" : "Promise"}</span>
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={6} className="p-8 text-center text-slate-400">
                  <CheckCircle2 className="w-6 h-6 mx-auto mb-1 text-[#0F766E]" />
                  {isAr ? "لا توجد مديونيات مطابقة" : "No matching debtors"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Promise-to-Pay Modal */}
      {promiseModalRow && (
        <Modal
          open={Boolean(promiseModalRow)}
          title={isAr ? `تسجيل وعد سداد — ${promiseModalRow.invoiceNumber}` : "Record Promise to Pay"}
          onClose={() => setPromiseModalRow(null)}
        >
          <form onSubmit={(e) => void handleSavePromise(e)} className="space-y-3">
            <div className="text-xs text-slate-600">
              {isAr ? "العميل: " : "Customer: "}
              <strong>{promiseModalRow.customerName}</strong>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-bold mb-1">{isAr ? "المبلغ الموعود (SAR)" : "Amount"}</label>
                <input
                  type="number"
                  className={INPUT_CLS}
                  value={promisedAmount}
                  onChange={(e) => setPromisedAmount(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{isAr ? "تاريخ السداد" : "Date"}</label>
                <LatinDateInput
                  value={promisedDate}
                  onChange={setPromisedDate}
                  required
                  isAr={isAr}
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">{isAr ? "ملاحظات" : "Notes"}</label>
              <textarea
                rows={2}
                className={INPUT_CLS}
                value={promisedNotes}
                onChange={(e) => setPromisedNotes(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPromiseModalRow(null)} className={BTN_SECONDARY}>
                {isAr ? "إلغاء" : "Cancel"}
              </button>
              <button type="submit" disabled={savingPromise} className={BTN_PRIMARY}>
                {isAr ? "حفظ الوعد" : "Save Promise"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

