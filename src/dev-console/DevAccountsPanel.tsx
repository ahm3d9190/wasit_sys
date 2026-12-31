import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from "lucide-react";
import { devApiRequest } from "../core/security/authHelpers";
import { normalizeDigitsToLatin, normalizePasswordInput } from "../shared/inputSanitizers";
import type { DevVaultStatusResponse } from "../shared/types";
import { DevVaultAuthModal, type VaultCredentialsPayload } from "./DevVaultAuthModal";

interface DevAccountRow {
  id: string;
  fullName: string;
  username: string | null;
  email: string;
  phone: string | null;
  status: string;
  isOwner: boolean;
  roleIds: string[];
  roles: string[];
  delegateCountry: string | null;
  countryScopedAccess: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  hasVaultPassword: boolean;
  vaultUpdatedAt: string | null;
}

interface RoleOption {
  id: string;
  name: string;
  displayNameAr: string;
  descriptionAr: string;
}

interface CountryOption {
  code: string;
  nameAr: string;
  nameEn: string;
  isActive: boolean;
}

interface DevAccountsPanelProps {
  onNotify: (message: string, tone?: "success" | "error") => void;
  vaultStatus: DevVaultStatusResponse | null;
  onGoToVaultSetup: () => void;
}

type PendingVaultAction =
  | { type: "REVEAL"; account: DevAccountRow }
  | { type: "SET_PASSWORD"; account: DevAccountRow; password: string };

function formatLatinDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function DevAccountsPanel({ onNotify, vaultStatus, onGoToVaultSetup }: DevAccountsPanelProps) {
  const [accounts, setAccounts] = useState<DevAccountRow[]>([]);
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [countries, setCountries] = useState<CountryOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  // Revealed passwords cache (in-memory only for current view)
  const [revealedMap, setRevealedMap] = useState<
    Record<string, { password: string | null; message?: string; loading?: boolean }>
  >({});
  const [copiedUserId, setCopiedUserId] = useState<string | null>(null);

  // Set Password Modal
  const [pwdModalUser, setPwdModalUser] = useState<DevAccountRow | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [pendingVaultAction, setPendingVaultAction] = useState<PendingVaultAction | null>(null);
  const [vaultBusy, setVaultBusy] = useState(false);
  const [vaultError, setVaultError] = useState<string | null>(null);

  // Create Account Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formFullName, setFormFullName] = useState("");
  const [formUsername, setFormUsername] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formRoleIds, setFormRoleIds] = useState<string[]>([]);
  const [formCountry, setFormCountry] = useState("");
  const [formCountryScoped, setFormCountryScoped] = useState(false);
  const [formPassword, setFormPassword] = useState("");
  const [showCreatePwd, setShowCreatePwd] = useState(false);
  const [formActive, setFormActive] = useState(true);

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await devApiRequest<{
        accounts: DevAccountRow[];
        roles: RoleOption[];
        countries: CountryOption[];
      }>("/accounts");
      setAccounts(res.accounts || []);
      setRoles(res.roles || []);
      setCountries(res.countries || []);
      if (res.roles?.length && formRoleIds.length === 0) {
        const defaultRole = res.roles.find((r) => r.name !== "General Manager") || res.roles[0];
        if (defaultRole) setFormRoleIds([defaultRole.id]);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "تعذر تحميل حسابات النظام", "error");
    } finally {
      setLoading(false);
    }
  }, [formRoleIds.length, onNotify]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const handleRevealPassword = (acc: DevAccountRow) => {
    if (revealedMap[acc.id]?.password) {
      setRevealedMap((prev) => {
        const copy = { ...prev };
        delete copy[acc.id];
        return copy;
      });
      return;
    }
    setVaultError(null);
    setPendingVaultAction({ type: "REVEAL", account: acc });
  };

  const handleCopyPassword = async (userId: string, pwd: string) => {
    try {
      await navigator.clipboard.writeText(pwd);
      setCopiedUserId(userId);
      setTimeout(() => setCopiedUserId((cur) => (cur === userId ? null : cur)), 2000);
      onNotify("تم نسخ كلمة المرور بنجاح");
    } catch {
      onNotify("تعذر النسخ التلقائي — يرجى النسخ يدوياً", "error");
    }
  };

  const handleSaveNewPassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pwdModalUser) return;
    setVaultError(null);
    setPendingVaultAction({
      type: "SET_PASSWORD",
      account: pwdModalUser,
      password: normalizePasswordInput(newPassword),
    });
  };

  const executeVaultAction = async (creds: VaultCredentialsPayload) => {
    if (!pendingVaultAction) return;
    setVaultBusy(true);
    setVaultError(null);
    try {
      if (pendingVaultAction.type === "REVEAL") {
        const acc = pendingVaultAction.account;
        setRevealedMap((prev) => ({ ...prev, [acc.id]: { password: null, loading: true } }));
        try {
          const res = await devApiRequest<{
            hasVaultPassword: boolean;
            password: string | null;
            message?: string;
          }>(`/accounts/${acc.id}/reveal-password`, { method: "POST", body: { ...creds } });
          setRevealedMap((prev) => ({
            ...prev,
            [acc.id]: { password: res.password, message: res.message, loading: false },
          }));
          setPendingVaultAction(null);
        } catch (err) {
          setRevealedMap((prev) => {
            const copy = { ...prev };
            delete copy[acc.id];
            return copy;
          });
          throw err;
        }
      } else {
        const { account, password } = pendingVaultAction;
        const res = await devApiRequest<{ success: boolean; message: string }>(
          `/accounts/${account.id}/set-password`,
          { method: "POST", body: { password, activate: true, ...creds } }
        );
        onNotify(res.message || "تم تحديث كلمة المرور بنجاح");
        setRevealedMap((prev) => ({
          ...prev,
          [account.id]: { password, loading: false },
        }));
        setPwdModalUser(null);
        setNewPassword("");
        setPendingVaultAction(null);
        await loadAccounts();
      }
    } catch (err) {
      setVaultError(err instanceof Error ? err.message : "تعذر تنفيذ الإجراء عبر درع الخزنة");
    } finally {
      setVaultBusy(false);
    }
  };

  const handleToggleStatus = async (acc: DevAccountRow) => {
    const nextStatus = acc.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    try {
      await devApiRequest(`/accounts/${acc.id}/status`, {
        method: "PATCH",
        body: { status: nextStatus },
      });
      onNotify(nextStatus === "ACTIVE" ? "تم تفعيل الحساب بنجاح" : "تم تعليق الحساب");
      await loadAccounts();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "تعذر تغيير حالة الحساب", "error");
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await devApiRequest<{ account: DevAccountRow }>("/accounts", {
        method: "POST",
        body: {
          fullName: formFullName.trim(),
          username: formUsername.trim() || null,
          email: formEmail.trim(),
          phone: formPhone ? normalizeDigitsToLatin(formPhone.trim()) : null,
          roleIds: formRoleIds,
          delegateCountry: formCountry || null,
          countryScopedAccess: formCountryScoped,
          password: normalizePasswordInput(formPassword),
          status: formActive ? "ACTIVE" : "SUSPENDED",
        },
      });
      onNotify(`تم إنشاء حساب (${res.account.fullName}) بنجاح`);
      setCreateOpen(false);
      setFormFullName("");
      setFormUsername("");
      setFormEmail("");
      setFormPhone("");
      setFormPassword("");
      setFormCountry("");
      setFormCountryScoped(false);
      await loadAccounts();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "تعذر إنشاء الحساب", "error");
    } finally {
      setCreating(false);
    }
  };

  const filteredAccounts = accounts.filter((acc) => {
    const q = normalizeDigitsToLatin(search).trim().toLowerCase();
    if (!q) return true;
    return (
      acc.fullName.toLowerCase().includes(q) ||
      (acc.username || "").toLowerCase().includes(q) ||
      acc.email.toLowerCase().includes(q) ||
      (acc.phone || "").toLowerCase().includes(q) ||
      acc.roles.some((r) => r.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-4" dir="rtl">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#0F766E]/25 bg-[#0F2933] p-4 text-white">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0F766E] text-white">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">إدارة حسابات النظام الحية</h2>
            <p className="text-xs text-slate-300">
              عرض جميع الحسابات، كشف أو تغيير كلمة السر فوراً (يدعم العربية والرموز والأرقام)، وإنشاء حسابات جديدة.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAccounts()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>تحديث</span>
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#C9A227] px-3.5 py-2 text-xs font-bold text-[#0F2933] hover:bg-[#d8b23b]"
          >
            <UserPlus className="h-4 w-4" />
            <span>إضافة حساب جديد</span>
          </button>
        </div>
      </div>

      {/* Search & Stats */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[260px] flex-1">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالاسم، اسم المستخدم، البريد، الجوال، أو الدور..."
            className="w-full rounded-xl border border-slate-700 bg-slate-900/90 py-2 pr-9 pl-3 text-xs text-white placeholder-slate-400 focus:border-[#0F766E] focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-300" dir="ltr">
          <span className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5">
            Total: <strong className="text-white">{accounts.length}</strong>
          </span>
          <span className="rounded-lg border border-[#0F766E]/40 bg-[#0F766E]/15 px-3 py-1.5 text-teal-300">
            Active: <strong>{accounts.filter((a) => a.status === "ACTIVE").length}</strong>
          </span>
        </div>
      </div>

      {/* Accounts Table */}
      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/80">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-slate-800 bg-[#0F2933]/80 text-slate-300">
            <tr>
              <th className="px-4 py-3 font-semibold">الاسم / اسم المستخدم</th>
              <th className="px-4 py-3 font-semibold">البريد والجوال</th>
              <th className="px-4 py-3 font-semibold">الدور والصلاحية</th>
              <th className="px-4 py-3 font-semibold">الحالة وآخر دخول</th>
              <th className="px-4 py-3 font-semibold">كلمة السر</th>
              <th className="px-4 py-3 font-semibold">الإجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                  جاري تحميل حسابات النظام...
                </td>
              </tr>
            ) : filteredAccounts.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                  لا توجد حسابات مطابقة.
                </td>
              </tr>
            ) : (
              filteredAccounts.map((acc) => {
                const revealed = revealedMap[acc.id];
                return (
                  <tr key={acc.id} className="hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-white">{acc.fullName}</span>
                        {acc.isOwner && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#C9A227]/20 px-2 py-0.5 text-[10px] font-bold text-[#C9A227]">
                            <ShieldCheck className="h-3 w-3" />
                            OWNER
                          </span>
                        )}
                      </div>
                      {acc.username && (
                        <div className="mt-0.5 text-[11px] text-teal-300">@{acc.username}</div>
                      )}
                    </td>
                    <td className="px-4 py-3" dir="ltr">
                      <div className="text-slate-200">{acc.email}</div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {acc.phone ? normalizeDigitsToLatin(acc.phone) : "—"}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {acc.isOwner ? (
                          <span className="rounded-md bg-[#0F766E]/25 px-2 py-0.5 text-[11px] font-semibold text-teal-300">
                            مالك المكتب (OWNER)
                          </span>
                        ) : (
                          acc.roles.map((r) => (
                            <span
                              key={r}
                              className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200"
                            >
                              {r}
                            </span>
                          ))
                        )}
                      </div>
                      {acc.delegateCountry && (
                        <div className="mt-1 text-[10px] text-amber-300">
                          نطاق الدولة: {acc.delegateCountry}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          acc.status === "ACTIVE"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : acc.status === "PENDING_ACTIVATION"
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-rose-500/20 text-rose-300"
                        }`}
                      >
                        {acc.status === "ACTIVE" ? "نشط" : acc.status === "PENDING_ACTIVATION" ? "بانتظار التفعيل" : "موقوف"}
                      </span>
                      <div className="mt-1 text-[10px] text-slate-400" dir="ltr">
                        {formatLatinDateTime(acc.lastLoginAt)}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {revealed?.loading ? (
                        <span className="text-slate-400">جاري الكشف...</span>
                      ) : revealed?.password ? (
                        <div className="flex items-center gap-1.5">
                          <code
                            dir="auto"
                            className="rounded bg-slate-950 px-2 py-1 font-mono text-[11px] text-[#C9A227] border border-[#C9A227]/30"
                          >
                            {revealed.password}
                          </code>
                          <button
                            type="button"
                            onClick={() => void handleCopyPassword(acc.id, revealed.password!)}
                            className="rounded p-1 text-slate-300 hover:bg-slate-800 hover:text-white"
                            title="نسخ كلمة السر"
                          >
                            {copiedUserId === acc.id ? (
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      ) : revealed?.message ? (
                        <span className="text-[11px] text-amber-300">{revealed.message}</span>
                      ) : (
                        <span className="text-[11px] text-slate-500">
                          {acc.hasVaultPassword ? "محفوظة بالخزنة" : "مشفرة (تراثية)"}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleRevealPassword(acc)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-[#0F766E] hover:text-white"
                        >
                          {revealed?.password ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          <span>{revealed?.password ? "إخفاء" : "كشف كلمة السر"}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPwdModalUser(acc);
                            setNewPassword("");
                            setShowNewPwd(false);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#0F766E] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0d655e]"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          <span>تغيير كلمة السر</span>
                        </button>
                        {!acc.isOwner && (
                          <button
                            type="button"
                            onClick={() => void handleToggleStatus(acc)}
                            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold ${
                              acc.status === "ACTIVE"
                                ? "bg-rose-950/60 text-rose-300 hover:bg-rose-900/70"
                                : "bg-emerald-950/60 text-emerald-300 hover:bg-emerald-900/70"
                            }`}
                          >
                            {acc.status === "ACTIVE" ? (
                              <>
                                <UserX className="h-3.5 w-3.5" />
                                <span>تعليق</span>
                              </>
                            ) : (
                              <>
                                <UserCheck className="h-3.5 w-3.5" />
                                <span>تفعيل</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Instant Set Password Modal */}
      {pwdModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#0F766E]/40 bg-[#0F2933] p-5 text-white shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">
                تعيين كلمة سر فورية — {pwdModalUser.fullName}
              </h3>
              <button
                type="button"
                onClick={() => setPwdModalUser(null)}
                className="text-xs text-slate-400 hover:text-white"
              >
                إغلاق
              </button>
            </div>
            <p className="mb-3 text-[11px] text-slate-300">
              يدعم النظام الحروف العربية والإنجليزية، الأرقام (0-9 و ٠-٩)، وجميع الرموز الخاصة (!@#$%^&*). الحد الأدنى 8 أحرف.
            </p>
            <form onSubmit={handleSaveNewPassword} className="space-y-3">
              <div className="relative">
                <input
                  type={showNewPwd ? "text" : "password"}
                  required
                  dir="auto"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="أدخل كلمة المرور الجديدة..."
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 py-2.5 pr-3 pl-10 text-xs text-white focus:border-[#C9A227] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPwd((v) => !v)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  {showNewPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPwdModalUser(null)}
                  className="rounded-lg border border-slate-600 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#C9A227] px-4 py-1.5 text-xs font-bold text-[#0F2933] hover:bg-[#d8b23b]"
                >
                  حفظ وتفعيل فوراً
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create New Account Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-[#0F766E]/40 bg-[#0F2933] p-5 text-white shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                <Plus className="h-4 w-4 text-[#C9A227]" />
                <span>إضافة حساب نظام جديد من وحدة المطور</span>
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="text-xs text-slate-400 hover:text-white"
              >
                إغلاق
              </button>
            </div>
            <form onSubmit={handleCreateAccount} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-slate-300">الاسم الكامل *</label>
                  <input
                    type="text"
                    required
                    dir="auto"
                    value={formFullName}
                    onChange={(e) => setFormFullName(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white focus:border-[#0F766E] focus:outline-none"
                    placeholder="مثال: خالد العتيبي"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">اسم المستخدم (عربي أو إنجليزي)</label>
                  <input
                    type="text"
                    dir="auto"
                    value={formUsername}
                    onChange={(e) => setFormUsername(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white focus:border-[#0F766E] focus:outline-none"
                    placeholder="مثال: مدير_النظام أو khaled"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">البريد الإلكتروني *</label>
                  <input
                    type="email"
                    required
                    dir="ltr"
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white focus:border-[#0F766E] focus:outline-none"
                    placeholder="user@wasit.sa"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">رقم الجوال</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white focus:border-[#0F766E] focus:outline-none"
                    placeholder="05xxxxxxxx"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-slate-300">الأدوار الوظيفية *</label>
                <div className="flex flex-wrap gap-2">
                  {roles.map((r) => {
                    const selected = formRoleIds.includes(r.id);
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() =>
                          setFormRoleIds((prev) =>
                            prev.includes(r.id) ? prev.filter((id) => id !== r.id) : [...prev, r.id]
                          )
                        }
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                          selected
                            ? "border-[#C9A227] bg-[#C9A227]/20 text-[#C9A227]"
                            : "border-slate-700 bg-slate-900 text-slate-300"
                        }`}
                      >
                        {r.displayNameAr || r.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-slate-300">نطاق الدولة (للمندوبين)</label>
                  <select
                    value={formCountry}
                    onChange={(e) => {
                      setFormCountry(e.target.value);
                      setFormCountryScoped(Boolean(e.target.value));
                    }}
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white focus:border-[#0F766E] focus:outline-none"
                  >
                    <option value="">كل الدول (بدون تقييد)</option>
                    {countries.map((c) => (
                      <option key={c.code} value={c.nameAr}>
                        {c.nameAr} ({c.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">كلمة المرور * (عربي/إنجليزي/رموز/أرقام)</label>
                  <div className="relative">
                    <input
                      type={showCreatePwd ? "text" : "password"}
                      required
                      dir="auto"
                      value={formPassword}
                      onChange={(e) => setFormPassword(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 py-2 pr-3 pl-9 text-white focus:border-[#C9A227] focus:outline-none"
                      placeholder="كلمة سر قوية..."
                    />
                    <button
                      type="button"
                      onClick={() => setShowCreatePwd((v) => !v)}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                    >
                      {showCreatePwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2 text-slate-200">
                <input
                  type="checkbox"
                  checked={formActive}
                  onChange={(e) => setFormActive(e.target.checked)}
                  className="h-4 w-4 accent-[#0F766E]"
                />
                <span>تفعيل الحساب مباشرةً (ACTIVE)</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-lg border border-slate-600 px-3 py-2 text-slate-300 hover:bg-slate-800"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={creating || formRoleIds.length === 0}
                  className="rounded-lg bg-[#C9A227] px-4 py-2 font-bold text-[#0F2933] hover:bg-[#d8b23b] disabled:opacity-50"
                >
                  {creating ? "جاري الإنشاء..." : "إنشاء الحساب الآن"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <DevVaultAuthModal
        open={Boolean(pendingVaultAction)}
        actionTitle={
          pendingVaultAction?.type === "REVEAL"
            ? "كشف كلمة مرور حساب نظام"
            : "تعيين كلمة مرور جديدة لحساب نظام"
        }
        actionDescription={
          pendingVaultAction?.type === "REVEAL"
            ? `يتطلب كشف كلمة مرور «${pendingVaultAction.account.fullName}» التحقق عبر مفتاح الخزنة ورمز TOTP.`
            : `يتطلب تعيين كلمة مرور «${pendingVaultAction?.account.fullName ?? ""}» التحقق عبر مفتاح الخزنة ورمز TOTP.`
        }
        dangerTone="warning"
        vaultStatus={vaultStatus}
        busy={vaultBusy}
        errorMessage={vaultError}
        onClose={() => {
          if (!vaultBusy) {
            setPendingVaultAction(null);
            setVaultError(null);
          }
        }}
        onGoToVaultSetup={onGoToVaultSetup}
        onConfirm={executeVaultAction}
      />
    </div>
  );
}

