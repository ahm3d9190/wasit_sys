import React, { useCallback, useEffect, useState } from "react";
import { ArrowRightLeft, Landmark, Plus, RefreshCw, Wallet } from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { useI18n } from "../../i18n.tsx";
import type { TreasuryAccountRecord } from "../../shared/types.ts";
import { sanitizeLatinNumberInput, toLatinDigits } from "../../shared/latinDigits.ts";

interface TreasuryMovement {
  id: string;
  actionType: string;
  entityCode: string;
  amountSar: number;
  actorName: string;
  beforeAfterSummary: string;
  createdAt: string;
}

export function TreasuryTab({
  canManageTreasury,
  financialMasked,
  onToast,
  onRefreshParent,
}: {
  canManageTreasury: boolean;
  financialMasked: boolean;
  onToast: (type: "success" | "error" | "info", msg: string) => void;
  onRefreshParent: () => Promise<void>;
}) {
  const { t, lang } = useI18n();
  const [accounts, setAccounts] = useState<TreasuryAccountRecord[]>([]);
  const [movements, setMovements] = useState<TreasuryMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [showTransfer, setShowTransfer] = useState(false);

  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<"CASH" | "BANK">("CASH");
  const [newAcctNo, setNewAcctNo] = useState("");
  const [newOpening, setNewOpening] = useState("0");

  const [fromId, setFromId] = useState("");
  const [toId, setToId] = useState("");
  const [transferAmt, setTransferAmt] = useState("");
  const [transferNotes, setTransferNotes] = useState("");
  const [busy, setBusy] = useState(false);

  const loadTreasury = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ accounts: TreasuryAccountRecord[]; movements: TreasuryMovement[] }>(
        "/finance/treasury"
      );
      setAccounts(res.accounts || []);
      setMovements(res.movements || []);
      if (res.accounts.length >= 2) {
        setFromId((prev) => prev || res.accounts[0].id);
        setToId((prev) => prev || res.accounts[1].id);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTreasury();
  }, [loadTreasury]);

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusy(true);
    try {
      await apiRequest("/finance/treasury", {
        method: "POST",
        body: {
          name: newName.trim(),
          type: newType,
          accountNumber: newAcctNo.trim() || null,
          openingBalanceSar: Number(newOpening) || 0,
        },
      });
      onToast("success", t("تمت إضافة حساب الخزينة بنجاح", "Treasury account created"));
      setShowAdd(false);
      setNewName("");
      setNewAcctNo("");
      setNewOpening("0");
      await loadTreasury();
      await onRefreshParent();
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(transferAmt);
    if (!fromId || !toId || fromId === toId || !Number.isFinite(amt) || amt <= 0) {
      onToast("error", t("يرجى اختيار حسابين مختلفين ومبلغ صحيح", "Select two different accounts and a valid amount"));
      return;
    }
    setBusy(true);
    try {
      await apiRequest("/finance/treasury/transfer", {
        method: "POST",
        body: {
          fromAccountId: fromId,
          toAccountId: toId,
          amountSar: amt,
          notes: transferNotes.trim() || undefined,
        },
      });
      onToast("success", t("تم تنفيذ التحويل الداخلي وتوثيقه في القيود", "Internal transfer completed & journalized"));
      setShowTransfer(false);
      setTransferAmt("");
      setTransferNotes("");
      await loadTreasury();
      await onRefreshParent();
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const fmt = (n: number) => (financialMasked ? "••••" : `${n.toLocaleString("en-US")} SAR`);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-bold text-[#17243A]">
          {t("أرصدة الخزائن والحسابات البنكية", "Cashbox & Bank Account Balances")}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadTreasury()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>{t("تحديث", "Refresh")}</span>
          </button>
          {canManageTreasury && (
            <>
              <button
                type="button"
                onClick={() => {
                  setShowTransfer((p) => !p);
                  setShowAdd(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F766E] bg-white px-3 py-1.5 text-xs font-bold text-[#0F766E] hover:bg-teal-50 cursor-pointer"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                <span>{t("تحويل داخلي", "Internal Transfer")}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAdd((p) => !p);
                  setShowTransfer(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#12666B] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t("إضافة خزينة / بنك", "Add Account")}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {showAdd && canManageTreasury && (
        <form
          onSubmit={handleAddAccount}
          className="rounded-xl border border-[#0F766E]/30 bg-[#F0F8F8] p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
        >
          <div>
            <label className="block text-xs font-semibold text-[#17243A] mb-1">{t("اسم الحساب / الصندوق", "Account Name")} *</label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#17243A] mb-1">{t("النوع", "Type")}</label>
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value as "CASH" | "BANK")}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
            >
              <option value="CASH">{t("صندوق نقدي", "Cashbox")}</option>
              <option value="BANK">{t("حساب بنكي", "Bank Account")}</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#17243A] mb-1">{t("رقم الحساب / IBAN (اختياري)", "Account / IBAN")}</label>
            <input
              type="text"
              dir="ltr"
              value={newAcctNo}
              onChange={(e) => setNewAcctNo(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono"
            />
          </div>
          <div className="flex items-center gap-2">
            <div className="flex-1">
              <label className="block text-xs font-semibold text-[#17243A] mb-1">{t("الرصيد الافتتاحي", "Opening SAR")}</label>
              <input
                type="text"
                inputMode="decimal"
                lang="en"
                dir="ltr"
                value={toLatinDigits(newOpening)}
                onChange={(e) => setNewOpening(sanitizeLatinNumberInput(e.target.value, true))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono tabular-nums"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="mt-5 rounded-lg bg-[#0F766E] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#12666B] cursor-pointer disabled:opacity-50"
            >
              {t("حفظ", "Save")}
            </button>
          </div>
        </form>
      )}

      {showTransfer && canManageTreasury && (
        <form
          onSubmit={handleTransfer}
          className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
        >
          <div>
            <label className="block text-xs font-semibold text-[#17243A] mb-1">{t("من حساب", "From")}</label>
            <select
              value={fromId}
              onChange={(e) => setFromId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#17243A] mb-1">{t("إلى حساب", "To")}</label>
            <select
              value={toId}
              onChange={(e) => setToId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#17243A] mb-1">{t("المبلغ (ر.س)", "Amount (SAR)")} *</label>
            <input
              type="text"
              inputMode="decimal"
              lang="en"
              required
              dir="ltr"
              value={toLatinDigits(transferAmt)}
              onChange={(e) => setTransferAmt(sanitizeLatinNumberInput(e.target.value, true))}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono tabular-nums"
            />
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={transferNotes}
              onChange={(e) => setTransferNotes(e.target.value)}
              placeholder={t("ملاحظة التحويل...", "Transfer note...")}
              className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-teal-700 hover:bg-teal-800 active:bg-teal-900 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition-all duration-150 cursor-pointer disabled:opacity-50"
            >
              {t("تنفيذ", "Transfer")}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {accounts.map((a) => (
          <div key={a.id} className="rounded-xl border border-slate-200 bg-white p-4 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 font-bold text-sm text-[#17243A]">
                {a.type === "CASH" ? (
                  <Wallet className="w-4 h-4 text-emerald-700" />
                ) : (
                  <Landmark className="w-4 h-4 text-[#0F766E]" />
                )}
                <span>{a.name}</span>
              </div>
              <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-600" dir="ltr">
                {a.code}
              </span>
            </div>
            {a.accountNumber && (
              <div className="font-mono text-[11px] text-slate-500" dir="ltr">{a.accountNumber}</div>
            )}
            <div className="text-lg font-extrabold font-mono text-[#17243A] pt-1" dir="ltr">
              {fmt(a.currentBalanceSar)}
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 text-xs font-bold text-[#17243A]">
          {t("آخر الحركات على الخزائن والبنوك", "Recent Treasury Movements")}
        </div>
        <table className="w-full text-xs text-start">
          <thead className="border-b border-slate-200 text-slate-600">
            <tr>
              <th className="px-3 py-2 text-start">{t("التاريخ", "Date")}</th>
              <th className="px-3 py-2 text-start">{t("المرجع", "Code")}</th>
              <th className="px-3 py-2 text-start">{t("المبلغ", "Amount")}</th>
              <th className="px-3 py-2 text-start">{t("المنفّذ", "Actor")}</th>
              <th className="px-3 py-2 text-start">{t("البيان", "Details")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {movements.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-400">{t("لا توجد حركات بعد", "No movements yet")}</td></tr>
            ) : (
              movements.map((m) => (
                <tr key={m.id}>
                  <td className="px-3 py-2 font-mono text-[11px] text-slate-500" dir="ltr">
                    {new Date(m.createdAt).toLocaleString(lang === "ar" ? "ar-SA-u-nu-latn" : "en-US")}
                  </td>
                  <td className="px-3 py-2 font-mono font-bold" dir="ltr">{m.entityCode}</td>
                  <td className="px-3 py-2 font-mono font-bold" dir="ltr">{fmt(m.amountSar)}</td>
                  <td className="px-3 py-2">{m.actorName}</td>
                  <td className="px-3 py-2 text-slate-700">{m.beforeAfterSummary}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

