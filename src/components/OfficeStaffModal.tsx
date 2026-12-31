import React, { useEffect, useMemo, useState } from "react";
import {
  Copy,
  Eye,
  Globe2,
  Lock,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
} from "lucide-react";
import { apiRequest, ApiError } from "../lib/api.ts";
import { localizeRole, useI18n } from "../i18n.tsx";
import {
  BTN_DANGER,
  BTN_SECONDARY,
  BTN_TEAL,
  Field,
  INPUT_CLS,
  InlineAlert,
  Modal,
} from "./ui.tsx";
import {
  SECTION_DEFINITIONS,
  type PermissionPreviewDraft,
} from "./OfficePermissionPreviewModal.tsx";
import { getPermissionLabel, getPermissionMeta } from "../shared/permissionCatalog.ts";
import {
  SOVEREIGN_PERMISSIONS,
  type DelegateCountryRecord,
  type ModuleVisibilityMap,
  type PermissionCatalogItem,
  type PermissionCode,
  type PublicUser,
  type RoleRecord,
  type UserFieldMasking,
} from "../shared/types.ts";

export interface RoleCountsSummary {
  totalRoles: number;
  canonicalRolesCount: number;
  customRolesCount: number;
  totalPermissions: number;
  operationalPermissionsCount: number;
  foundationPermissionsCount: number;
  sovereignPermissionsCount: number;
}

interface OfficeStaffModalProps {
  open: boolean;
  mode: "create" | "edit";
  targetEmployee: PublicUser | null;
  employees: PublicUser[];
  roles: RoleRecord[];
  permissions: PermissionCatalogItem[];
  delegateCountries: DelegateCountryRecord[];
  currentUser: PublicUser;
  onClose: () => void;
  onRoleCreated: (payload: {
    role: RoleRecord;
    roles: RoleRecord[];
    permissions: PermissionCatalogItem[];
    counts?: RoleCountsSummary;
  }) => void;
  onCountryCreated: (
    countries: DelegateCountryRecord[],
    country: DelegateCountryRecord
  ) => void;
  onSaved: (result: { employee: PublicUser; activationUrl?: string }) => void;
  onOpenPreview: (draft: PermissionPreviewDraft) => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}

const SOVEREIGN_SET = new Set<string>(SOVEREIGN_PERMISSIONS);

export function OfficeStaffModal({
  open,
  mode,
  targetEmployee,
  employees,
  roles,
  permissions,
  delegateCountries,
  currentUser,
  onClose,
  onRoleCreated,
  onCountryCreated,
  onSaved,
  onOpenPreview,
  onToast,
}: OfficeStaffModalProps) {
  const { lang, t } = useI18n();

  // Basic info
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");

  // Roles & delegate country
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [delegateCountry, setDelegateCountry] = useState<string>("");
  const [countryScopedAccess, setCountryScopedAccess] = useState(false);

  // Granular overrides, locked sections, field masking
  const [grantedOverrides, setGrantedOverrides] = useState<PermissionCode[]>([]);
  const [revokedOverrides, setRevokedOverrides] = useState<PermissionCode[]>([]);
  const [lockedSections, setLockedSections] = useState<Array<keyof ModuleVisibilityMap>>([]);
  const [fieldMasking, setFieldMasking] = useState<UserFieldMasking>({
    hideFinancialAmounts: false,
    hideClientPhones: false,
    hideSponsorDetails: false,
  });

  // UI states inside modal
  const [cloneFromId, setCloneFromId] = useState("");
  const [activeGovTab, setActiveGovTab] = useState<"sections" | "overrides">("sections");
  const [showAdvancedPerms, setShowAdvancedPerms] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Inline Create Custom Role
  const [showCustomRoleForm, setShowCustomRoleForm] = useState(false);
  const [customRoleNameAr, setCustomRoleNameAr] = useState("");
  const [customRoleDescAr, setCustomRoleDescAr] = useState("");
  const [customRolePerms, setCustomRolePerms] = useState<PermissionCode[]>([
    "auth:login",
    "dashboard:view",
  ]);
  const [creatingCustomRole, setCreatingCustomRole] = useState(false);

  // Inline Add Country
  const [showAddCountry, setShowAddCountry] = useState(false);
  const [newCountryAr, setNewCountryAr] = useState("");
  const [newCountryEn, setNewCountryEn] = useState("");
  const [addingCountry, setAddingCountry] = useState(false);

  const actorPermSet = useMemo(() => new Set(currentUser.permissions), [currentUser.permissions]);
  const nonSovereignPermissions = useMemo(
    () => permissions.filter((p) => !SOVEREIGN_SET.has(p.code) && p.code !== "auth:login"),
    [permissions]
  );
  const permCatalogMap = useMemo(() => {
    const m = new Map<PermissionCode, PermissionCatalogItem>();
    for (const p of permissions) m.set(p.code, p);
    return m;
  }, [permissions]);

  // Reset state when modal opens
  useEffect(() => {
    if (!open) return;
    setCloneFromId("");
    setShowCustomRoleForm(false);
    setShowAddCountry(false);
    setActiveGovTab("sections");
    setCustomRoleNameAr("");
    setCustomRoleDescAr("");
    setCustomRolePerms(["auth:login", "dashboard:view"]);
    setNewCountryAr("");
    setNewCountryEn("");

    if (mode === "edit" && targetEmployee) {
      setFullName(targetEmployee.fullName || "");
      setEmail(targetEmployee.email || "");
      setPhone(targetEmployee.phone || "");
      setRoleIds([...(targetEmployee.roleIds || [])]);
      setDelegateCountry(targetEmployee.delegateCountry || "");
      setCountryScopedAccess(Boolean(targetEmployee.countryScopedAccess));
      setGrantedOverrides([...(targetEmployee.permissionOverrides?.granted || [])]);
      setRevokedOverrides([...(targetEmployee.permissionOverrides?.revoked || [])]);
      setLockedSections([...(targetEmployee.lockedSections || [])]);
      setFieldMasking({
        hideFinancialAmounts: Boolean(targetEmployee.fieldMasking?.hideFinancialAmounts),
        hideClientPhones: Boolean(targetEmployee.fieldMasking?.hideClientPhones),
        hideSponsorDetails: Boolean(targetEmployee.fieldMasking?.hideSponsorDetails),
      });
    } else {
      setFullName("");
      setEmail("");
      setPhone("");
      setRoleIds([]);
      setDelegateCountry("");
      setCountryScopedAccess(false);
      setGrantedOverrides([]);
      setRevokedOverrides([]);
      setLockedSections([]);
      setFieldMasking({
        hideFinancialAmounts: false,
        hideClientPhones: false,
        hideSponsorDetails: false,
      });
    }
  }, [open, mode, targetEmployee]);

  // Compute selected roles and base vs effective permissions
  const selectedRoles = useMemo(
    () => roles.filter((r) => roleIds.includes(r.id)),
    [roles, roleIds]
  );

  const isDelegateSelected = useMemo(() => {
    if (delegateCountry) return true;
    return selectedRoles.some((r) => {
      const n = `${r.name} ${r.displayNameAr}`.toLowerCase();
      return n.includes("representative") || n.includes("مندوب") || n.includes("delegate");
    });
  }, [selectedRoles, delegateCountry]);

  const baseRolePermSet = useMemo(() => {
    const s = new Set<PermissionCode>(["auth:login"]);
    for (const r of selectedRoles) {
      for (const code of r.permissionCodes) {
        if (!SOVEREIGN_SET.has(code)) s.add(code);
      }
    }
    return s;
  }, [selectedRoles]);

  const effectivePermissions = useMemo(() => {
    const s = new Set<PermissionCode>(baseRolePermSet);
    for (const g of grantedOverrides) {
      if (!SOVEREIGN_SET.has(g)) s.add(g);
    }
    for (const r of revokedOverrides) {
      if (r !== "auth:login") s.delete(r);
    }
    return Array.from(s);
  }, [baseRolePermSet, grantedOverrides, revokedOverrides]);

  // Live diff when editing an existing staff member
  const editDiff = useMemo(() => {
    if (mode !== "edit" || !targetEmployee) return null;
    const prevPerms = new Set(targetEmployee.permissions || []);
    const nextPerms = new Set(effectivePermissions);
    const addedPermissions = effectivePermissions.filter((p) => !prevPerms.has(p));
    const removedPermissions = (targetEmployee.permissions || []).filter((p) => !nextPerms.has(p));

    const prevRoleIds = new Set(targetEmployee.roleIds || []);
    const nextRoleIds = new Set(roleIds);
    const addedRoles = roles.filter((r) => nextRoleIds.has(r.id) && !prevRoleIds.has(r.id));
    const removedRoles = roles.filter((r) => prevRoleIds.has(r.id) && !nextRoleIds.has(r.id));

    const prevLocked = new Set(targetEmployee.lockedSections || []);
    const nextLocked = new Set(lockedSections);
    const newlyLocked = lockedSections.filter((s) => !prevLocked.has(s));
    const newlyUnlocked = (targetEmployee.lockedSections || []).filter((s) => !nextLocked.has(s));

    const countryChanged =
      (targetEmployee.delegateCountry || "") !== (delegateCountry || "") ||
      Boolean(targetEmployee.countryScopedAccess) !== Boolean(countryScopedAccess && delegateCountry);

    const prevMask = targetEmployee.fieldMasking || {
      hideFinancialAmounts: false,
      hideClientPhones: false,
      hideSponsorDetails: false,
    };
    const maskingChanged =
      prevMask.hideFinancialAmounts !== fieldMasking.hideFinancialAmounts ||
      prevMask.hideClientPhones !== fieldMasking.hideClientPhones ||
      prevMask.hideSponsorDetails !== fieldMasking.hideSponsorDetails;

    const hasChanges =
      addedPermissions.length > 0 ||
      removedPermissions.length > 0 ||
      addedRoles.length > 0 ||
      removedRoles.length > 0 ||
      newlyLocked.length > 0 ||
      newlyUnlocked.length > 0 ||
      countryChanged ||
      maskingChanged;

    return {
      addedPermissions,
      removedPermissions,
      addedRoles,
      removedRoles,
      newlyLocked,
      newlyUnlocked,
      countryChanged,
      maskingChanged,
      hasChanges,
    };
  }, [
    mode,
    targetEmployee,
    effectivePermissions,
    roleIds,
    roles,
    lockedSections,
    delegateCountry,
    countryScopedAccess,
    fieldMasking,
  ]);

  // Cloneable employees (non-owner, not the current target)
  const cloneCandidates = useMemo(
    () =>
      employees.filter(
        (e) =>
          !e.isOfficeOwner &&
          (!targetEmployee || e.id !== targetEmployee.id) &&
          (currentUser.isOfficeOwner || !e.roles.includes("General Manager"))
      ),
    [employees, targetEmployee, currentUser.isOfficeOwner]
  );

  const handleApplyClone = () => {
    if (!cloneFromId) return;
    const src = employees.find((e) => e.id === cloneFromId);
    if (!src) return;

    const filteredRoles = src.roleIds.filter((rid) => {
      const r = roles.find((item) => item.id === rid);
      if (!r) return false;
      if (r.name === "General Manager" && !currentUser.isOfficeOwner) return false;
      return true;
    });
    const safeGranted = (src.permissionOverrides?.granted || []).filter(
      (p) => !SOVEREIGN_SET.has(p) && (currentUser.isOfficeOwner || actorPermSet.has(p))
    );
    const safeRevoked = (src.permissionOverrides?.revoked || []).filter((p) => p !== "auth:login");

    setRoleIds(filteredRoles);
    setDelegateCountry(src.delegateCountry || "");
    setCountryScopedAccess(Boolean(src.countryScopedAccess && src.delegateCountry));
    setGrantedOverrides(safeGranted);
    setRevokedOverrides(safeRevoked);
    setLockedSections([...(src.lockedSections || [])]);
    setFieldMasking({
      hideFinancialAmounts: Boolean(src.fieldMasking?.hideFinancialAmounts),
      hideClientPhones: Boolean(src.fieldMasking?.hideClientPhones),
      hideSponsorDetails: Boolean(src.fieldMasking?.hideSponsorDetails),
    });
    onToast(
      "info",
      t(
        `تم نسخ الأدوار والصلاحيات والإعدادات من (${src.fullName}) — يمكنك التعديل قبل الحفظ`,
        `Cloned roles, overrides & masking from ${src.fullName}`
      )
    );
  };

  const togglePermissionOverride = (code: PermissionCode) => {
    if (SOVEREIGN_SET.has(code) || code === "auth:login") return;
    const isInBase = baseRolePermSet.has(code);
    const isCurrentlyEffective = effectivePermissions.includes(code);

    if (isCurrentlyEffective) {
      // Turn OFF
      setGrantedOverrides((prev) => prev.filter((p) => p !== code));
      if (isInBase) {
        setRevokedOverrides((prev) => (prev.includes(code) ? prev : [...prev, code]));
      }
    } else {
      // Turn ON (check actor permission if non-owner)
      if (!currentUser.isOfficeOwner && !actorPermSet.has(code)) {
        onToast(
          "error",
          t(
            "لا يمكنك منح صلاحية غير متاحة ضمن صلاحياتك الحالية",
            "Cannot grant a permission you do not hold"
          )
        );
        return;
      }
      setRevokedOverrides((prev) => prev.filter((p) => p !== code));
      if (!isInBase) {
        setGrantedOverrides((prev) => (prev.includes(code) ? prev : [...prev, code]));
      }
    }
  };

  const handleCreateCustomRoleInline = async () => {
    const cleanName = customRoleNameAr.trim();
    if (cleanName.length < 2) {
      onToast("error", t("يرجى إدخال اسم الدور المخصص", "Please enter a custom role name"));
      return;
    }
    if (customRolePerms.length === 0) {
      onToast("error", t("يرجى اختيار صلاحية واحدة على الأقل للدور", "Select at least one permission"));
      return;
    }
    setCreatingCustomRole(true);
    try {
      const res = await apiRequest<{
        role: RoleRecord;
        roles: RoleRecord[];
        permissions: PermissionCatalogItem[];
        counts?: RoleCountsSummary;
      }>("/roles", {
        method: "POST",
        body: {
          displayNameAr: cleanName,
          name: cleanName,
          descriptionAr: customRoleDescAr.trim() || undefined,
          permissionCodes: customRolePerms,
        },
      });
      onRoleCreated(res);
      setRoleIds((prev) => (prev.includes(res.role.id) ? prev : [...prev, res.role.id]));
      setCustomRoleNameAr("");
      setCustomRoleDescAr("");
      setCustomRolePerms(["auth:login", "dashboard:view"]);
      setShowCustomRoleForm(false);
      onToast(
        "success",
        t(
          `تم إنشاء الدور المخصص (${res.role.displayNameAr}) وإسناده تلقائياً`,
          `Custom role "${res.role.displayNameAr}" created & selected`
        )
      );
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError ? err.message : t("تعذر إنشاء الدور المخصص", "Failed to create custom role")
      );
    } finally {
      setCreatingCustomRole(false);
    }
  };

  const handleAddCountryInline = async () => {
    const cleanAr = newCountryAr.trim();
    if (cleanAr.length < 2) {
      onToast("error", t("يرجى إدخال اسم الدولة الجديد", "Please enter country name"));
      return;
    }
    setAddingCountry(true);
    try {
      const res = await apiRequest<{
        country: DelegateCountryRecord;
        countries: DelegateCountryRecord[];
      }>("/office/countries", {
        method: "POST",
        body: {
          nameAr: cleanAr,
          nameEn: newCountryEn.trim() || cleanAr,
        },
      });
      onCountryCreated(res.countries, res.country);
      setDelegateCountry(res.country.nameAr);
      setNewCountryAr("");
      setNewCountryEn("");
      setShowAddCountry(false);
      onToast(
        "success",
        t(
          `تم حفظ الدولة (${res.country.nameAr}) وتحديدها للمندوب`,
          `Country "${res.country.nameAr}" saved & selected`
        )
      );
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError ? err.message : t("تعذر إضافة الدولة", "Failed to add country")
      );
    } finally {
      setAddingCountry(false);
    }
  };

  const handleTriggerPreview = () => {
    onOpenPreview({
      employeeName: fullName.trim() || targetEmployee?.fullName || t("موظف جديد", "New Employee"),
      employeeEmail: email.trim() || targetEmployee?.email || "",
      roleLabels: selectedRoles.map((r) =>
        lang === "ar" ? r.displayNameAr : localizeRole(r.name, "en")
      ),
      permissions: effectivePermissions,
      lockedSections,
      fieldMasking,
      delegateCountry: delegateCountry || null,
      countryScopedAccess: Boolean(countryScopedAccess && delegateCountry),
      isOfficeOwner: false,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (roleIds.length === 0) {
      onToast("error", t("يرجى اختيار دور وظيفي واحد على الأقل", "Please select at least one role"));
      return;
    }
    if (fullName.trim().length < 3) {
      onToast("error", t("يرجى إدخال الاسم الكامل (3 أحرف على الأقل)", "Enter full name (min 3 chars)"));
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        fullName: fullName.trim(),
        phone: phone.trim() || null,
        roleIds,
        delegateCountry: delegateCountry || null,
        countryScopedAccess: Boolean(countryScopedAccess && delegateCountry),
        permissionOverrides: {
          granted: grantedOverrides,
          revoked: revokedOverrides,
        },
        lockedSections,
        fieldMasking,
      };

      if (mode === "create") {
        const res = await apiRequest<{ employee: PublicUser; activationUrl: string }>("/employees", {
          method: "POST",
          body: {
            ...payload,
            email: email.trim(),
          },
        });
        onToast(
          "success",
          t(
            "تم إنشاء الموظف وإصدار رابط التفعيل بنجاح",
            "Employee created and activation link issued"
          )
        );
        onSaved({ employee: res.employee, activationUrl: res.activationUrl });
      } else if (targetEmployee) {
        const res = await apiRequest<{ employee: PublicUser }>(`/employees/${targetEmployee.id}`, {
          method: "PATCH",
          body: payload,
        });
        onToast(
          "success",
          t(
            "تم حفظ تعديلات الموظف والصلاحيات وإلغاء جلساته النشطة فوراً",
            "Staff updates & permissions saved; active sessions revoked"
          )
        );
        onSaved({ employee: res.employee });
      }
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError
          ? err.message
          : t("تعذر حفظ بيانات الموظف", "Failed to save employee")
      );
    } finally {
      setSubmitting(false);
    }
  };

  const canCreateCustomRole =
    currentUser.isOfficeOwner ||
    currentUser.roles.includes("General Manager") ||
    actorPermSet.has("roles:manage") ||
    actorPermSet.has("roles:assign");

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        mode === "create"
          ? t("إضافة موظف جديد وإعداد الصلاحيات", "Add New Staff & Configure Governance")
          : t("تعديل الموظف والأدوار والصلاحيات", "Edit Staff, Roles & Granular Governance")
      }
      subtitle={
        mode === "create"
          ? t(
              "تعيين الدور أو إنشاء دور مخصص، تخصيص دولة المندوب، التحكم بالصلاحيات الفردية، وإصدار رابط التفعيل.",
              "Assign roles or create a custom role, configure delegate country, set overrides & masking, and issue invite."
            )
          : targetEmployee
            ? `${targetEmployee.fullName} · ${targetEmployee.email}`
            : ""
      }
      maxWidth="max-w-3xl"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Clone Permissions Bar */}
        {cloneCandidates.length > 0 && (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#17243A]">
              <Copy className="w-4 h-4 text-[#167D83] shrink-0" />
              <span>{t("نسخ الصلاحيات من موظف آخر:", "Clone permissions from staff:")}</span>
            </div>
            <div className="flex items-center gap-2 flex-1 sm:max-w-sm">
              <select
                className={`${INPUT_CLS} !py-1.5 text-xs`}
                value={cloneFromId}
                onChange={(e) => setCloneFromId(e.target.value)}
              >
                <option value="">{t("اختر موظفاً لنسخ صلاحياته...", "Select staff member...")}</option>
                {cloneCandidates.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.fullName} ({emp.roles.map((r) => localizeRole(r, lang)).join(" / ")})
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!cloneFromId}
                onClick={handleApplyClone}
                className={`${BTN_SECONDARY} !py-1.5 !px-3 text-xs`}
              >
                {t("نسخ", "Clone")}
              </button>
            </div>
          </div>
        )}

        {/* Section 1: Basic Info */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label={t("الاسم الكامل", "Full Name")} required>
            <input
              required
              className={INPUT_CLS}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={t("مثال: خالد العتيبي", "e.g. Khalid Al-Otaibi")}
            />
          </Field>
          <Field label={t("البريد الإلكتروني", "Email")} required>
            <input
              required
              type="email"
              dir="ltr"
              disabled={mode === "edit"}
              className={`${INPUT_CLS} font-mono ${mode === "edit" ? "bg-slate-50 text-slate-500" : ""}`}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="staff@wasit.sa"
            />
          </Field>
          <Field label={t("رقم الجوال", "Phone")}>
            <input
              dir="ltr"
              className={`${INPUT_CLS} font-mono`}
              placeholder="+9665XXXXXXXX"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </Field>
        </div>

        {/* Section 2: Roles + Inline Custom Role Creator */}
        <div className="border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-[#17243A] flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#167D83]" />
                <span>{t("الأدوار الوظيفية *", "Assigned Roles *")}</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {t(
                  "الصلاحيات السيادية (إغلاق المكتب، نقل الملكية، تجميد النظام) حصرية لمالك المكتب فقط.",
                  "Sovereign permissions remain exclusive to the Office Owner."
                )}
              </p>
            </div>
            {canCreateCustomRole && (
              <button
                type="button"
                onClick={() => setShowCustomRoleForm((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#167D83] hover:text-[#12686D] border border-[#167D83]/30 bg-[#F0F8F8] px-2.5 py-1.5 rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t("إنشاء دور مخصص", "Create Custom Role")}</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {roles.map((r) => {
              const checked = roleIds.includes(r.id);
              const isGm = r.name === "General Manager";
              const disabled = isGm && !currentUser.isOfficeOwner;
              return (
                <label
                  key={r.id}
                  className={`flex items-start justify-between gap-2 border rounded-lg px-3 py-2.5 text-xs transition-colors ${
                    disabled
                      ? "opacity-55 bg-slate-50 border-slate-200 cursor-not-allowed"
                      : checked
                        ? "border-[#167D83] bg-[#F0F8F8] cursor-pointer"
                        : "border-slate-200 hover:bg-slate-50 cursor-pointer"
                  }`}
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <input
                      type="checkbox"
                      disabled={disabled}
                      checked={checked}
                      onChange={() => {
                        setRoleIds((prev) =>
                          checked ? prev.filter((id) => id !== r.id) : [...prev, r.id]
                        );
                        if (mode === "create") {
                          setGrantedOverrides([]);
                          setRevokedOverrides([]);
                        }
                      }}
                      className="mt-0.5 accent-[#0F766E]"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-[#17243A] truncate">
                        {lang === "ar" ? r.displayNameAr : localizeRole(r.name, "en")}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {isGm
                          ? t("حصري لمالك المكتب", "Owner-only seat")
                          : r.isCustom
                            ? t("دور مخصص", "Custom role")
                            : r.name === "Supervisor"
                              ? t("صلاحيات إشرافية مرنة", "Flexible supervisory role")
                              : t("دور تشغيلي", "Operational role")}
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
                    {r.permissionCodes.length}
                  </span>
                </label>
              );
            })}
          </div>

          {/* Inline Custom Role Sub-form */}
          {showCustomRoleForm && (
            <div className="mt-3 border border-[#167D83]/35 bg-[#F7FAFA] rounded-xl p-3.5 space-y-3">
              <div className="text-xs font-bold text-[#17243A]">
                {t(
                  "إنشاء دور مخصص جديد (يُحفظ فوراً في النظام ويُسند للموظف)",
                  "Create New Custom Role (Saved immediately & assigned)"
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  className={`${INPUT_CLS} text-xs`}
                  placeholder={t("اسم الدور (مثال: مراقب نظام، محاسب خارجي)", "Role name (e.g. External Auditor)")}
                  value={customRoleNameAr}
                  onChange={(e) => setCustomRoleNameAr(e.target.value)}
                />
                <input
                  className={`${INPUT_CLS} text-xs`}
                  placeholder={t("وصف مختصر للدور (اختياري)", "Short role description (optional)")}
                  value={customRoleDescAr}
                  onChange={(e) => setCustomRoleDescAr(e.target.value)}
                />
              </div>
              <div>
                <div className="text-[11px] font-semibold text-slate-600 mb-1.5">
                  {t(
                    "الصلاحيات الافتراضية للدور (الصلاحيات السيادية مستثناة تلقائياً):",
                    "Default role permissions (sovereign permissions excluded):"
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-36 overflow-y-auto bg-white border border-slate-200 rounded-lg p-2">
                  {nonSovereignPermissions.map((perm) => {
                    const allowed = currentUser.isOfficeOwner || actorPermSet.has(perm.code);
                    const isChecked = customRolePerms.includes(perm.code);
                    return (
                      <label
                        key={perm.code}
                        className={`flex items-center gap-2 text-[11px] px-2 py-1 rounded ${
                          allowed ? "cursor-pointer hover:bg-slate-50" : "opacity-45 cursor-not-allowed"
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={!allowed}
                          checked={isChecked}
                          onChange={() =>
                            setCustomRolePerms((prev) =>
                              isChecked ? prev.filter((p) => p !== perm.code) : [...prev, perm.code]
                            )
                          }
                          className="accent-[#167D83]"
                        />
                        <span className="truncate text-[#17243A]">
                          {lang === "ar" ? perm.displayNameAr : perm.displayNameEn}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCustomRoleForm(false)}
                  className={`${BTN_SECONDARY} !py-1.5 text-xs`}
                >
                  {t("إلغاء", "Cancel")}
                </button>
                <button
                  type="button"
                  disabled={creatingCustomRole}
                  onClick={handleCreateCustomRoleInline}
                  className={`${BTN_TEAL} !py-1.5 text-xs`}
                >
                  {creatingCustomRole
                    ? t("جارٍ الحفظ...", "Saving...")
                    : t("حفظ الدور وإسناده", "Save & Assign Role")}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Section 3: Country-Based Delegate Configuration */}
        {isDelegateSelected && (
          <div className="border border-[#D69A36]/45 bg-amber-50/40 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#17243A] flex items-center gap-1.5">
                <Globe2 className="w-4 h-4 text-[#B87D1E]" />
                <span>{t("تخصيص المندوب الخارجي حسب الدولة", "Delegate Country Assignment")}</span>
              </div>
              <button
                type="button"
                onClick={() => setShowAddCountry((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#17243A] border border-slate-300 bg-white px-2.5 py-1 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#167D83]" />
                <span>{t("إضافة دولة جديدة", "Add New Country")}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <Field label={t("الدولة المسندة للمندوب", "Assigned Country")}>
                <select
                  className={INPUT_CLS}
                  value={delegateCountry}
                  onChange={(e) => {
                    setDelegateCountry(e.target.value);
                    if (!e.target.value) setCountryScopedAccess(false);
                  }}
                >
                  <option value="">{t("— بدون تحديد دولة —", "— No specific country —")}</option>
                  {delegateCountries.map((c) => (
                    <option key={c.id} value={c.nameAr}>
                      {lang === "ar" ? `${c.nameAr} (${c.nameEn})` : `${c.nameEn} (${c.nameAr})`}
                    </option>
                  ))}
                </select>
              </Field>

              <label
                className={`flex items-start gap-2.5 border rounded-lg px-3 py-2.5 text-xs bg-white ${
                  delegateCountry ? "border-slate-200 cursor-pointer" : "border-slate-200 opacity-55 cursor-not-allowed"
                }`}
              >
                <input
                  type="checkbox"
                  disabled={!delegateCountry}
                  checked={Boolean(countryScopedAccess && delegateCountry)}
                  onChange={(e) => setCountryScopedAccess(e.target.checked)}
                  className="mt-0.5 accent-[#167D83]"
                />
                <div>
                  <div className="font-semibold text-[#17243A]">
                    {t("تقييد الوصول بدولة المندوب فقط", "Country-Scoped Access Only")}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {t(
                      "يقتصر عرض المرشحين والطلبات على الدولة المختارة أعلاه فقط",
                      "Restrict candidates & requests strictly to the selected country"
                    )}
                  </div>
                </div>
              </label>
            </div>

            {showAddCountry && (
              <div className="bg-white border border-slate-200 rounded-lg p-3 grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
                <input
                  className={`${INPUT_CLS} text-xs`}
                  placeholder={t("اسم الدولة بالعربية (مثال: نيبال)", "Country name (Arabic)")}
                  value={newCountryAr}
                  onChange={(e) => setNewCountryAr(e.target.value)}
                />
                <input
                  className={`${INPUT_CLS} text-xs`}
                  dir="ltr"
                  placeholder="English Name (optional)"
                  value={newCountryEn}
                  onChange={(e) => setNewCountryEn(e.target.value)}
                />
                <div className="flex items-center gap-1.5 justify-end">
                  <button
                    type="button"
                    onClick={() => setShowAddCountry(false)}
                    className={`${BTN_SECONDARY} !py-1.5 !px-2.5 text-xs`}
                  >
                    {t("إلغاء", "Cancel")}
                  </button>
                  <button
                    type="button"
                    disabled={addingCountry}
                    onClick={handleAddCountryInline}
                    className={`${BTN_TEAL} !py-1.5 !px-3 text-xs`}
                  >
                    {addingCountry ? t("جارٍ الحفظ...", "Saving...") : t("حفظ الدولة", "Save Country")}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Section 4: Granular Governance — Section Locks, Field Masking & Per-User Overrides */}
        <div className="border border-slate-200 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between gap-2 bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex-wrap">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#17243A]">
              <SlidersHorizontal className="w-4 h-4 text-[#167D83]" />
              <span>
                {t(
                  "تخصيص دقيق للموظف (إقفال الأقسام، إخفاء الحقول، وتجاوزات الصلاحيات)",
                  "Granular User Governance (Section Locks, Masking & Overrides)"
                )}
              </span>
            </div>
            <div className="flex items-center gap-1 text-xs">
              <button
                type="button"
                onClick={() => setActiveGovTab("sections")}
                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                  activeGovTab === "sections"
                    ? "bg-teal-700 text-white"
                    : "text-slate-600 hover:bg-slate-200/70"
                }`}
              >
                {t("الأقسام وإخفاء الحقول", "Sections & Masking")}
                {(lockedSections.length > 0 ||
                  fieldMasking.hideFinancialAmounts ||
                  fieldMasking.hideClientPhones ||
                  fieldMasking.hideSponsorDetails) && (
                  <span className="ms-1 font-mono text-[10px] opacity-85">
                    (
                    {lockedSections.length +
                      Number(fieldMasking.hideFinancialAmounts) +
                      Number(fieldMasking.hideClientPhones) +
                      Number(fieldMasking.hideSponsorDetails)}
                    )
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveGovTab("overrides")}
                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                  activeGovTab === "overrides"
                    ? "bg-teal-700 text-white"
                    : "text-slate-600 hover:bg-slate-200/70"
                }`}
              >
                {t("الصلاحيات الفردية", "Per-User Overrides")}
                {(grantedOverrides.length > 0 || revokedOverrides.length > 0) && (
                  <span className="ms-1 font-mono text-[10px] opacity-85">
                    (+{grantedOverrides.length}/-{revokedOverrides.length})
                  </span>
                )}
              </button>
            </div>
          </div>

          <div className="p-4">
            {activeGovTab === "sections" ? (
              <div className="space-y-4">
                {/* Field-Level Masking */}
                <div>
                  <div className="text-xs font-bold text-[#17243A] mb-2">
                    {t("إخفاء الحقول والتفاصيل الحساسة (Field-Level Masking)", "Field-Level Masking")}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <label className="flex items-start gap-2 border border-slate-200 rounded-lg p-2.5 text-xs cursor-pointer hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={fieldMasking.hideFinancialAmounts}
                        onChange={(e) =>
                          setFieldMasking((prev) => ({
                            ...prev,
                            hideFinancialAmounts: e.target.checked,
                          }))
                        }
                        className="mt-0.5 accent-[#167D83]"
                      />
                      <div>
                        <div className="font-semibold text-[#17243A]">
                          {t("إخفاء المبالغ المالية", "Hide Financial Amounts")}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {t("حجب الرسوم والمدفوعات والأرباح", "Mask fees, invoices & revenue")}
                        </div>
                      </div>
                    </label>

                    <label className="flex items-start gap-2 border border-slate-200 rounded-lg p-2.5 text-xs cursor-pointer hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={fieldMasking.hideClientPhones}
                        onChange={(e) =>
                          setFieldMasking((prev) => ({
                            ...prev,
                            hideClientPhones: e.target.checked,
                          }))
                        }
                        className="mt-0.5 accent-[#167D83]"
                      />
                      <div>
                        <div className="font-semibold text-[#17243A]">
                          {t("إخفاء أرقام جوالات العملاء", "Hide Client Phones")}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {t("إظهار رقم مقنّع للخصوصية", "Display masked phone digits")}
                        </div>
                      </div>
                    </label>

                    <label className="flex items-start gap-2 border border-slate-200 rounded-lg p-2.5 text-xs cursor-pointer hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={fieldMasking.hideSponsorDetails}
                        onChange={(e) =>
                          setFieldMasking((prev) => ({
                            ...prev,
                            hideSponsorDetails: e.target.checked,
                          }))
                        }
                        className="mt-0.5 accent-[#167D83]"
                      />
                      <div>
                        <div className="font-semibold text-[#17243A]">
                          {t("إخفاء تفاصيل الكفيل والهوية", "Hide Sponsor Details")}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {t("حجب الهوية الوطنية وعنوان الكفيل", "Mask sponsor ID & address")}
                        </div>
                      </div>
                    </label>
                  </div>
                </div>

                {/* Locked Sections */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="text-xs font-bold text-[#17243A] flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-rose-700" />
                      <span>
                        {t(
                          "إقفال وإخفاء أقسام كاملة من النظام لهذا الموظف",
                          "Lock & Hide Entire System Sections"
                        )}
                      </span>
                    </div>
                    {lockedSections.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setLockedSections([])}
                        className="text-[11px] font-semibold text-[#167D83] hover:underline cursor-pointer"
                      >
                        {t("إلغاء جميع الأقفال", "Clear all locks")}
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {SECTION_DEFINITIONS.map((sec) => {
                      const isLocked = lockedSections.includes(sec.key);
                      return (
                        <label
                          key={sec.key}
                          className={`flex items-center gap-2 border rounded-lg px-2.5 py-2 text-xs cursor-pointer transition-colors ${
                            isLocked
                              ? "border-rose-300 bg-rose-50/70 text-rose-900"
                              : "border-slate-200 hover:bg-slate-50 text-[#17243A]"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isLocked}
                            onChange={() =>
                              setLockedSections((prev) =>
                                isLocked ? prev.filter((k) => k !== sec.key) : [...prev, sec.key]
                              )
                            }
                            className="accent-rose-700"
                          />
                          <span className="font-semibold truncate">
                            {lang === "ar" ? sec.labelAr : sec.labelEn}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (() => {
              const isManagerRole = selectedRoles.some(
                (r) => r.name === "General Manager" || r.name === "Operations Manager"
              );
              const visiblePerms = nonSovereignPermissions.filter((perm) => {
                const meta = getPermissionMeta(perm.code);
                if (!meta.isExecutiveOnly) return true;
                return isManagerRole || showAdvancedPerms || effectivePermissions.includes(perm.code);
              });
              const groupedModules = new Map<string, typeof visiblePerms>();
              for (const perm of visiblePerms) {
                const meta = getPermissionMeta(perm.code);
                const gName = lang === "ar" ? meta.moduleGroupAr : meta.moduleGroupEn;
                const arr = groupedModules.get(gName) || [];
                arr.push(perm);
                groupedModules.set(gName, arr);
              }
              const specLabel =
                selectedRoles.length > 0
                  ? selectedRoles
                      .map((r) => (lang === "ar" ? r.displayNameAr : localizeRole(r.name, "en")))
                      .join(" + ")
                  : t("بدون تخصص", "None");

              return (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#0F766E]/25 bg-[#F0FDFA]/70 px-3 py-2 text-xs">
                    <div className="font-semibold text-[#0F2933]">
                      {t("التخصص:", "Specialization:")}{" "}
                      <span className="text-[#0F766E] font-bold">{specLabel}</span>
                      {" — "}
                      {t("عدد الصلاحيات المفعّلة:", "Enabled Permissions:")}{" "}
                      <span dir="ltr" className="font-mono font-bold tabular-nums text-[#0F2933]">
                        {effectivePermissions.length}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {!isManagerRole && (
                        <button
                          type="button"
                          onClick={() => setShowAdvancedPerms((v) => !v)}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                            showAdvancedPerms
                              ? "border-amber-300 bg-amber-50 text-amber-900"
                              : "border-[#E2E8F0] bg-white text-[#64748B] hover:text-[#0F2933]"
                          }`}
                        >
                          <span>
                            {showAdvancedPerms
                              ? t("إخفاء الصلاحيات المتقدمة", "Hide Advanced Perms")
                              : t("إظهار صلاحيات إضافية متقدمة", "Show Advanced Governance Perms")}
                          </span>
                        </button>
                      )}
                      {(grantedOverrides.length > 0 || revokedOverrides.length > 0) && (
                        <button
                          type="button"
                          onClick={() => {
                            setGrantedOverrides([]);
                            setRevokedOverrides([]);
                          }}
                          className="text-[#0F766E] font-semibold hover:underline cursor-pointer text-[11px]"
                        >
                          {t("إعادة لضبط التخصص", "Reset to role defaults")}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2.5 max-h-72 overflow-y-auto pe-1">
                    {Array.from(groupedModules.entries()).map(([groupName, groupPerms]) => {
                      const allEnabled = groupPerms.every((p) => effectivePermissions.includes(p.code));
                      const toggleGroup = () => {
                        for (const p of groupPerms) {
                          const isEff = effectivePermissions.includes(p.code);
                          const canGrant = currentUser.isOfficeOwner || actorPermSet.has(p.code);
                          if (allEnabled && isEff) togglePermissionOverride(p.code);
                          else if (!allEnabled && !isEff && canGrant) togglePermissionOverride(p.code);
                        }
                      };
                      return (
                        <div key={groupName} className="border border-[#E2E8F0] rounded-xl bg-white overflow-hidden">
                          <div className="px-3 py-2 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#0F2933]">{groupName}</span>
                            <button
                              type="button"
                              onClick={toggleGroup}
                              className="text-[11px] font-semibold text-[#0F766E] hover:underline cursor-pointer"
                            >
                              {allEnabled
                                ? t("إلغاء تحديد القسم", "Clear section")
                                : t("تحديد الكل للقسم", "Select all in section")}
                            </button>
                          </div>
                          <div className="p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {groupPerms.map((perm) => {
                              const meta = getPermissionMeta(perm.code);
                              const isInBase = baseRolePermSet.has(perm.code);
                              const isEffective = effectivePermissions.includes(perm.code);
                              const isGrantedOverride = grantedOverrides.includes(perm.code);
                              const isRevokedOverride = revokedOverrides.includes(perm.code);
                              const canGrantThis = currentUser.isOfficeOwner || actorPermSet.has(perm.code);

                              return (
                                <label
                                  key={perm.code}
                                  className={`flex items-start justify-between gap-2 border rounded-lg px-2.5 py-2 text-xs transition-colors ${
                                    isGrantedOverride
                                      ? "border-emerald-300 bg-emerald-50/70"
                                      : isRevokedOverride
                                        ? "border-rose-300 bg-rose-50/70"
                                        : isEffective
                                          ? "border-[#0F766E]/35 bg-[#F0FDFA]/70"
                                          : "border-[#E2E8F0] bg-white"
                                  } ${!isEffective && !canGrantThis ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
                                >
                                  <div className="flex items-start gap-2 min-w-0">
                                    <input
                                      type="checkbox"
                                      checked={isEffective}
                                      disabled={!isEffective && !canGrantThis}
                                      onChange={() => togglePermissionOverride(perm.code)}
                                      className="mt-0.5 accent-[#0F766E]"
                                    />
                                    <span className="font-semibold text-[#0F2933] leading-snug">
                                      {lang === "ar" ? meta.labelAr : meta.labelEn}
                                    </span>
                                  </div>
                                  <span className="text-[10px] font-semibold shrink-0 whitespace-nowrap">
                                    {isGrantedOverride ? (
                                      <span className="text-emerald-700">{t("+ استثناء", "+ Override")}</span>
                                    ) : isRevokedOverride ? (
                                      <span className="text-rose-700">{t("− مسحوبة", "− Revoked")}</span>
                                    ) : isInBase ? (
                                      <span className="text-[#0F766E]">{t("من التخصص", "Role")}</span>
                                    ) : (
                                      <span className="text-slate-400">—</span>
                                    )}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>

        {/* Live Role & Permission Change Diff Preview (Edit Mode) */}
        {mode === "edit" && editDiff && (
          <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/60 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#17243A] flex items-center gap-1.5">
                <UserCheck className="w-4 h-4 text-[#167D83]" />
                <span>
                  {t(
                    "ملخص الفروقات قبل الحفظ (يُوثَّق تلقائياً في سجل التدقيق)",
                    "Change Diff Preview (Logged automatically to Audit Log)"
                  )}
                </span>
              </div>
              {editDiff.hasChanges && (
                <span className="text-[11px] font-semibold text-amber-700">
                  {t("سيتم إلغاء جلسات الموظف النشطة فوراً", "Active sessions will be revoked")}
                </span>
              )}
            </div>

            {!editDiff.hasChanges ? (
              <div className="text-xs text-slate-500">
                {t("لا توجد تغييرات في الأدوار أو الصلاحيات حتى الآن.", "No role or permission changes yet.")}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="bg-white border border-emerald-200/80 rounded-lg p-2.5">
                  <div className="font-bold text-emerald-800 mb-1">
                    {t(
                      `+ إضافات (${editDiff.addedRoles.length} أدوار · ${editDiff.addedPermissions.length} صلاحيات)`,
                      `+ Added (${editDiff.addedRoles.length} roles · ${editDiff.addedPermissions.length} perms)`
                    )}
                  </div>
                  {editDiff.addedRoles.length > 0 && (
                    <div className="text-emerald-700 mb-1">
                      {t("أدوار:", "Roles:")}{" "}
                      {editDiff.addedRoles.map((r) => (lang === "ar" ? r.displayNameAr : r.name)).join("، ")}
                    </div>
                  )}
                  {editDiff.addedPermissions.length > 0 ? (
                    <div className="text-[11px] text-emerald-700 leading-relaxed">
                      {editDiff.addedPermissions
                        .map((code) => getPermissionLabel(code, lang))
                        .join(" · ")}
                    </div>
                  ) : (
                    editDiff.addedRoles.length === 0 && (
                      <div className="text-[11px] text-slate-400">{t("لا توجد صلاحيات مضافة", "None")}</div>
                    )
                  )}
                </div>

                <div className="bg-white border border-rose-200/80 rounded-lg p-2.5">
                  <div className="font-bold text-rose-800 mb-1">
                    {t(
                      `− سحب وتقييد (${editDiff.removedRoles.length} أدوار · ${editDiff.removedPermissions.length} صلاحيات)`,
                      `− Removed (${editDiff.removedRoles.length} roles · ${editDiff.removedPermissions.length} perms)`
                    )}
                  </div>
                  {editDiff.removedRoles.length > 0 && (
                    <div className="text-rose-700 mb-1">
                      {t("أدوار:", "Roles:")}{" "}
                      {editDiff.removedRoles.map((r) => (lang === "ar" ? r.displayNameAr : r.name)).join("، ")}
                    </div>
                  )}
                  {editDiff.removedPermissions.length > 0 ? (
                    <div className="text-[11px] text-rose-700 leading-relaxed">
                      {editDiff.removedPermissions
                        .map((code) => getPermissionLabel(code, lang))
                        .join(" · ")}
                    </div>
                  ) : (
                    editDiff.removedRoles.length === 0 && (
                      <div className="text-[11px] text-slate-400">{t("لا توجد صلاحيات مسحوبة", "None")}</div>
                    )
                  )}
                </div>

                {(editDiff.newlyLocked.length > 0 ||
                  editDiff.newlyUnlocked.length > 0 ||
                  editDiff.countryChanged ||
                  editDiff.maskingChanged) && (
                  <div className="sm:col-span-2 text-[11px] text-slate-700 bg-white border border-slate-200 rounded-lg px-3 py-2 flex flex-wrap gap-x-4 gap-y-1">
                    {editDiff.newlyLocked.length > 0 && (
                      <span className="text-rose-700 font-semibold">
                        {t(`إقفال ${editDiff.newlyLocked.length} قسم`, `Locked ${editDiff.newlyLocked.length} section(s)`)}
                      </span>
                    )}
                    {editDiff.newlyUnlocked.length > 0 && (
                      <span className="text-emerald-700 font-semibold">
                        {t(`فتح ${editDiff.newlyUnlocked.length} قسم`, `Unlocked ${editDiff.newlyUnlocked.length} section(s)`)}
                      </span>
                    )}
                    {editDiff.countryChanged && (
                      <span className="text-[#167D83] font-semibold">
                        {t("تحديث دولة ونطاق المندوب", "Delegate country/scope updated")}
                      </span>
                    )}
                    {editDiff.maskingChanged && (
                      <span className="text-[#B87D1E] font-semibold">
                        {t("تحديث قواعد إخفاء الحقول الحساسة", "Field masking rules updated")}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {mode === "edit" && (
          <InlineAlert tone="warn">
            {t(
              "حفظ تعديلات الأدوار أو الصلاحيات أو الأقفال يؤدي فوراً إلى إنهاء جميع جلسات الموظف النشطة لتطبيق السياسة الجديدة بأمان.",
              "Saving role, permission, or lock edits immediately revokes all active sessions for this employee."
            )}
          </InlineAlert>
        )}

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
          <button
            type="button"
            onClick={handleTriggerPreview}
            className={BTN_SECONDARY}
          >
            <Eye className="w-4 h-4 text-[#167D83]" />
            <span>{t("معاينة النظام بصلاحيات الموظف", "Preview Employee View")}</span>
          </button>

          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className={BTN_SECONDARY}>
              {t("إلغاء", "Cancel")}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={mode === "edit" ? BTN_DANGER : BTN_TEAL}
            >
              {submitting
                ? t("جارٍ الحفظ...", "Saving...")
                : mode === "create"
                  ? t("إنشاء وإصدار رابط التفعيل", "Create & Issue Link")
                  : t("حفظ التعديلات وإلغاء الجلسات", "Save & Revoke Sessions")}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
