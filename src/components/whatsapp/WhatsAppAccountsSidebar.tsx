import React, { useState } from "react";
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  QrCode,
  RefreshCw,
  Smartphone,
  Trash2,
  Unplug,
  Wifi,
  WifiOff,
} from "lucide-react";
import { toLatinDigits } from "../../shared/latinDigits.ts";
import { WASIT_UI_CLASSES } from "../../styles/designTokens.ts";
import type { WhatsAppAccountRecord, WhatsAppLinkMethod } from "../../shared/types.ts";
import type { OpsChatThread } from "./types.ts";

interface WhatsAppAccountsSidebarProps {
  accounts: WhatsAppAccountRecord[];
  chats: OpsChatThread[];
  selectedAccountId: string;
  isAdmin: boolean;
  isAr: boolean;
  linkingBusyId: string | null;
  onSelectAccount: (id: string) => void;
  onOpenNewAccountModal: () => void;
  onStartLink: (accountId: string, method: WhatsAppLinkMethod, phoneNumber?: string) => void;
  onDisconnect: (accountId: string) => void;
  onDeleteAccount: (accountId: string) => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

export function WhatsAppAccountsSidebar({
  accounts,
  chats,
  selectedAccountId,
  isAdmin,
  isAr,
  linkingBusyId,
  onSelectAccount,
  onOpenNewAccountModal,
  onStartLink,
  onDisconnect,
  onDeleteAccount,
  collapsed,
  onToggleCollapse,
}: WhatsAppAccountsSidebarProps) {
  const [pairingPhoneInput, setPairingPhoneInput] = useState("");
  const [confirmDisconnectId, setConfirmDisconnectId] = useState<string | null>(null);

  const selectedAccount = accounts.find((a) => a.id === selectedAccountId) || accounts[0] || null;

  const statusBadge = (status: WhatsAppAccountRecord["status"]) => {
    if (status === "CONNECTED") {
      return (
        <span className={WASIT_UI_CLASSES.badgeTeal}>
          <Wifi className="w-3 h-3" />
          <span>{isAr ? "متصل" : "Connected"}</span>
        </span>
      );
    }
    if (status === "WAITING_QR" || status === "WAITING_PAIRING" || status === "CONNECTING") {
      return (
        <span className={WASIT_UI_CLASSES.badgeGold}>
          <Loader2 className="w-3 h-3 animate-spin" />
          <span>{isAr ? "قيد الربط" : "Linking"}</span>
        </span>
      );
    }
    return (
      <span className={WASIT_UI_CLASSES.badgeDanger}>
        <WifiOff className="w-3 h-3" />
        <span>{isAr ? "غير متصل" : "Offline"}</span>
      </span>
    );
  };

  return collapsed ? (
    <aside className="rounded-2xl border border-[#E2E8F0] bg-white shadow-xs flex flex-col items-center justify-between py-3 px-1.5 overflow-hidden h-full w-full lg:w-14 shrink-0">
      <div className="flex flex-col items-center gap-2.5 w-full">
        {onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            title={isAr ? "توسيع قائمة الحسابات" : "Expand accounts"}
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#0F2933] hover:bg-[#F0FDFA] hover:text-[#0F766E] hover:border-[#0F766E]/30 transition-colors cursor-pointer"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        )}
        <div className="w-6 border-t border-[#E2E8F0]" />
        <div className="flex flex-col items-center gap-2 overflow-y-auto max-h-[540px] py-1">
          {accounts.map((acc) => {
            const isSelected = acc.id === selectedAccount?.id;
            const dotColor =
              acc.status === "CONNECTED"
                ? "bg-emerald-500"
                : acc.status === "WAITING_QR" || acc.status === "WAITING_PAIRING" || acc.status === "CONNECTING"
                  ? "bg-[#C9A227]"
                  : "bg-rose-500";
            return (
              <button
                key={acc.id}
                type="button"
                onClick={() => onSelectAccount(acc.id)}
                title={`${acc.label} (${acc.status === "CONNECTED" ? (isAr ? "متصل" : "Connected") : isAr ? "غير متصل" : "Offline"})`}
                className={`relative flex items-center justify-center w-9 h-9 rounded-xl border transition-colors cursor-pointer ${
                  isSelected
                    ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]"
                    : "border-[#E2E8F0] bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                <Smartphone className="w-4 h-4" />
                <span className={`absolute -top-0.5 -end-0.5 w-2.5 h-2.5 rounded-full border-2 border-white ${dotColor}`} />
              </button>
            );
          })}
        </div>
      </div>

      {isAdmin && (
        <button
          type="button"
          onClick={onOpenNewAccountModal}
          title={isAr ? "إضافة حساب واتساب" : "Add WhatsApp Account"}
          className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-[#0F766E] text-white hover:bg-[#0D655E] transition-colors shadow-xs cursor-pointer"
        >
          <Plus className="w-4 h-4" />
        </button>
      )}
    </aside>
  ) : (
    <aside className="rounded-2xl border border-[#E2E8F0] bg-white shadow-xs flex flex-col overflow-hidden h-full">
      <div className="px-3.5 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC]/90 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[#F0FDFA] border border-[#0F766E]/20 text-[#0F766E] flex items-center justify-center shrink-0">
            <Smartphone className="w-3.5 h-3.5" />
          </div>
          <h3 className="text-xs font-extrabold text-[#0F2933] truncate">
            {isAr ? "أجهزة وحسابات واتساب" : "WhatsApp Accounts"}
          </h3>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {isAdmin && (
            <button
              type="button"
              onClick={onOpenNewAccountModal}
              className="inline-flex items-center gap-1 rounded-xl bg-[#0F766E] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#0D655E] transition-colors cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>{isAr ? "إضافة" : "Add"}</span>
            </button>
          )}
          {onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              title={isAr ? "طي قائمة الحسابات" : "Collapse accounts"}
              className="hidden lg:inline-flex items-center justify-center rounded-xl border border-[#E2E8F0] bg-white p-1.5 text-slate-600 hover:bg-teal-50 hover:text-[#0F766E] transition-colors cursor-pointer"
            >
              <PanelLeftClose className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Accounts list */}
      <div className="divide-y divide-[#E2E8F0] overflow-y-auto flex-1 min-h-0 lg:max-h-72">
        {accounts.map((acc) => {
          const isSelected = acc.id === selectedAccount?.id;
          const accUnread = chats
            .filter((c) => c.accountId === acc.id)
            .reduce((s, c) => s + (c.unreadCount || 0), 0);
          const phoneDisplay = toLatinDigits(acc.connectedPhone || acc.phoneNumber || "—");

          return (
            <button
              key={acc.id}
              type="button"
              onClick={() => onSelectAccount(acc.id)}
              className={`w-full text-start p-3 transition ${
                isSelected ? "bg-teal-50/70 border-s-4 border-[#0F766E]" : "hover:bg-[#F8FAFC]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-[#0F2933] truncate">{acc.label}</span>
                {statusBadge(acc.status)}
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px] text-slate-600">
                <span className="font-mono tabular-nums" dir="ltr">
                  {phoneDisplay}
                </span>
                {accUnread > 0 && (
                  <span className="rounded-full bg-[#0F766E] px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                    {toLatinDigits(String(accUnread))}
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-[10px] text-slate-500 truncate">{acc.department}</div>
            </button>
          );
        })}
        {accounts.length === 0 && (
          <div className="p-4 text-center text-xs text-slate-400">
            {isAr ? "لا توجد حسابات مضافة" : "No accounts"}
          </div>
        )}
      </div>

      {/* Selected account connection & recovery diagnostics */}
      {selectedAccount && (
        <div className="mt-auto border-t border-[#E2E8F0] bg-[#F8FAFC] p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[#0F2933]">
              {isAr ? "حالة الاتصال" : "Connection"}
            </span>
            {selectedAccount.lastConnectedAt && (
              <span className="text-[10px] text-slate-500 tabular-nums">
                {toLatinDigits(
                  new Date(selectedAccount.lastConnectedAt).toLocaleString("en-GB", {
                    month: "2-digit",
                    day: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                )}
              </span>
            )}
          </div>

          {selectedAccount.lastError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
              {selectedAccount.lastError}
            </div>
          )}

          {/* QR / Pairing Code Display (Admin only) */}
          {isAdmin && selectedAccount.status === "CONNECTING" && !selectedAccount.qrDataUrl && (
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 text-center">
              <RefreshCw className="mx-auto h-6 w-6 animate-spin text-[#0F766E]" />
              <p className="mt-2 text-[11px] font-semibold text-[#0F2933]">
                {isAr ? "جارٍ تجهيز رمز QR للربط..." : "Generating WhatsApp QR code..."}
              </p>
              <p className="mt-0.5 text-[10px] text-slate-500">
                {isAr ? "انتظر ثوانٍ قليلة حتى يظهر الرمز" : "Please wait a few seconds"}
              </p>
            </div>
          )}

          {isAdmin && selectedAccount.status === "WAITING_QR" && selectedAccount.qrDataUrl && (
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-2 text-center">
              <img
                src={selectedAccount.qrDataUrl}
                alt="WhatsApp QR"
                className="mx-auto h-40 w-40 object-contain"
              />
              <p className="mt-1 text-[10px] font-medium text-slate-600">
                {isAr ? "امسح الرمز من واتساب ← الأجهزة المرتبطة" : "Scan QR from WhatsApp → Linked Devices"}
              </p>
            </div>
          )}

          {isAdmin && selectedAccount.status === "WAITING_PAIRING" && selectedAccount.pairingCode && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-center">
              <div className="text-[10px] font-bold text-amber-800">
                {isAr ? "رمز الاقتران" : "Pairing Code"}
              </div>
              <div className="mt-1 font-mono text-base font-extrabold tracking-widest text-[#0F2933]" dir="ltr">
                {toLatinDigits(selectedAccount.pairingCode)}
              </div>
            </div>
          )}

          {isAdmin && (
            <div className="space-y-1.5">
              {selectedAccount.status === "CONNECTED" ? (
                confirmDisconnectId === selectedAccount.id ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDisconnectId(null);
                        onDisconnect(selectedAccount.id);
                      }}
                      className="flex-1 rounded-lg bg-rose-600 px-2 py-1.5 text-[11px] font-bold text-white hover:bg-rose-700"
                    >
                      {isAr ? "تأكيد قطع الاتصال" : "Confirm Disconnect"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDisconnectId(null)}
                      className="rounded-lg border border-[#E2E8F0] bg-white px-2 py-1.5 text-[11px] font-bold text-slate-600"
                    >
                      {isAr ? "إلغاء" : "Cancel"}
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F766E] flex-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{isAr ? "جاهز للإرسال" : "Ready"}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setConfirmDisconnectId(selectedAccount.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-50"
                    >
                      <Unplug className="w-3 h-3" />
                      <span>{isAr ? "قطع" : "Disconnect"}</span>
                    </button>
                  </div>
                )
              ) : (
                <>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={linkingBusyId === selectedAccount.id}
                      onClick={() => onStartLink(selectedAccount.id, "QR")}
                      className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-[#0F766E] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#115E59] disabled:opacity-50"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>{isAr ? "ربط QR" : "Link QR"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={linkingBusyId === selectedAccount.id}
                      onClick={() => onStartLink(selectedAccount.id, selectedAccount.linkMethod)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2 py-1.5 text-[11px] font-bold text-[#0F2933] hover:bg-teal-50"
                      title={isAr ? "إعادة الاتصال" : "Reconnect"}
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${linkingBusyId === selectedAccount.id ? "animate-spin" : ""}`} />
                    </button>
                    {accounts.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteAccount(selectedAccount.id)}
                        className="inline-flex items-center rounded-lg border border-rose-200 bg-white px-2 py-1.5 text-[11px] text-rose-600 hover:bg-rose-50"
                        title={isAr ? "حذف الحساب" : "Delete account"}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      dir="ltr"
                      value={pairingPhoneInput}
                      onChange={(e) => setPairingPhoneInput(toLatinDigits(e.target.value))}
                      placeholder="9665XXXXXXXX"
                      className="flex-1 rounded-lg border border-[#E2E8F0] bg-white px-2 py-1 text-[11px] font-mono"
                    />
                    <button
                      type="button"
                      disabled={!pairingPhoneInput.trim() || linkingBusyId === selectedAccount.id}
                      onClick={() => onStartLink(selectedAccount.id, "PAIRING_CODE", pairingPhoneInput)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2 py-1 text-[11px] font-bold text-[#0F2933] hover:bg-teal-50 disabled:opacity-50"
                    >
                      <KeyRound className="w-3 h-3" />
                      <span>{isAr ? "كود" : "Code"}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}

