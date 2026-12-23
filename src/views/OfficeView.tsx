import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LatinDateInput } from "../components/ui/LatinDateTimeInput.tsx";
import {
  Activity,
  ArrowRightLeft,
  Ban,
  Building2,
  CheckCircle2,
  Copy,
  Crown,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  Filter,
  Globe2,
  ImagePlus,
  KeyRound,
  Lock,
  Pin,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Snowflake,
  Stamp,
  Trash2,
  UserPlus,
  FileSpreadsheet,
} from "lucide-react";
import { exportStyledExcel } from "../shared/excelEngine.ts";
import { apiRequest, ApiError } from "../lib/api.ts";
import { useAutoSync } from "../hooks/useAutoSync.ts";
import { buildDefaultOfficeStampDataUrl } from "../lib/defaultOfficeStamp.ts";
import { publishOfficeBrandingUpdate } from "../hooks/useOfficeBranding.ts";
import { getArabicPermissionLabel, groupPermissionsArabic } from "../lib/permissionLabelsAr.ts";
import {
  localizeAuditAction,
  localizeAuditEntity,
  localizeRole,
  useI18n,
} from "../i18n.tsx";
import {
  BTN_DANGER,
  BTN_PRIMARY,
  BTN_SECONDARY,
  BTN_TEAL,
  ConfirmDialog,
  EmptyState,
  Field,
  INPUT_CLS,
  InlineAlert,
  KpiCard,
  Modal,
  PageHeader,
  StatusText,
  TabStrip,
  formatDateTime,
} from "../components/ui.tsx";
import {
  OfficePermissionPreviewModal,
  type PermissionPreviewDraft,
} from "../components/OfficePermissionPreviewModal.tsx";
import {
  OfficeStaffModal,
  type RoleCountsSummary,
} from "../components/OfficeStaffModal.tsx";
import {
  SOVEREIGN_PERMISSIONS,
  type AuditLogEntry,
  type DelegateCountryRecord,
  type OfficeProfile,
  type PermissionCatalogItem,
  type PermissionCode,
  type PublicUser,
  type RoleRecord,
  type StaffPasswordResetRequest,
} from "../shared/types.ts";
import type { NavigationFilter } from "../lib/navFocus.ts";
import { CentralActivityHubTab } from "../components/office/CentralActivityHubTab.tsx";
import { OfficeDailyReportsTab } from "../components/office/OfficeDailyReportsTab.tsx";
import { EmployeeLifecycleAuditPanel } from "../components/office/EmployeeLifecycleAuditPanel.tsx";
import { EntityActivityLogPanel } from "../components/logs/EntityActivityLogPanel.tsx";
import { ManagerSecurityOtpCard } from "../components/settings/ManagerSecurityOtpCard.tsx";
import {
  getPermissionLabel,
  ROLE_DEFAULT_PERMISSIONS,
} from "../shared/permissionCatalog.ts";

interface OfficeViewProps {
  currentUser: PublicUser;
  onOfficeUpdated: (office: OfficeProfile) => void;
  onOpenActivationLink: (token: string) => void;
  onNavigate?: (section: any, filter?: NavigationFilter) => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
  onSubViewChange?: (label: string | null) => void;
}

const SOVEREIGN_SET = new Set<string>(SOVEREIGN_PERMISSIONS);
const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_UPLOAD_BYTES = 450 * 1024;

function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? "");
  const safe = /^[\t\r ]*[=+\-@]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

async function readAndOptimizeBrandImage(file: File): Promise<string> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error("يُسمح فقط بصور PNG أو JPG أو WEBP (لا يُقبل SVG)");
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("تعذر قراءة ملف الصورة"));
    reader.readAsDataURL(file);
  });

  // If already small enough, use directly
  if (file.size <= MAX_UPLOAD_BYTES && dataUrl.length <= 620_000) {
    return dataUrl;
  }

  // Otherwise downscale smoothly on canvas to fit securely within backend limit
  return new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 640;
      const ratio = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * ratio));
      canvas.height = Math.max(1, Math.round(img.height * ratio));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("تعذر معالجة الصورة"));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const outMime = file.type === "image/png" ? "image/png" : "image/jpeg";
      const outUrl = canvas.toDataURL(outMime, 0.85);
      if (outUrl.length > 620_000) {
        resolve(canvas.toDataURL("image/jpeg", 0.75));
      } else {
        resolve(outUrl);
      }
    };
    img.onerror = () => reject(new Error("ملف الصورة غير صالح أو تالف"));
    img.src = dataUrl;
  });
}

export function OfficeView({
  currentUser,
  onOfficeUpdated,
  onOpenActivationLink,
  onNavigate,
  onToast,
  onSubViewChange,
}: OfficeViewProps) {
  const { lang, t } = useI18n();
  const [tab, setTab] = useState<"profile" | "employees" | "roles" | "audit" | "central" | "dailyReports">(() => {
    if (typeof window !== "undefined") {
      try {
        const raw = new URLSearchParams(window.location.search).get("tab");
        if (
          raw === "profile" ||
          raw === "employees" ||
          raw === "roles" ||
          raw === "audit" ||
          raw === "central" ||
          raw === "dailyReports"
        ) {
          return raw;
        }
      } catch {
        // ignore
      }
    }
    return "profile";
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", tab);
      window.history.replaceState({}, "", `${url.pathname}${url.search}`);
    } catch {
      // ignore
    }
  }, [tab]);
  const [office, setOffice] = useState<OfficeProfile | null>(null);
  const [ownerInfo, setOwnerInfo] = useState<{ id: string; fullName: string; email: string } | null>(null);
  const [canEditProfile, setCanEditProfile] = useState(false);

  // Staff & summary
  const [employees, setEmployees] = useState<PublicUser[]>([]);
  const [empAuditTarget, setEmpAuditTarget] = useState<PublicUser | null>(null);
  const [empSummary, setEmpSummary] = useState({
    total: 0,
    active: 0,
    suspended: 0,
    pendingInvitations: 0,
  });
  const [empSearch, setEmpSearch] = useState("");
  const [delegateCountries, setDelegateCountries] = useState<DelegateCountryRecord[]>([]);

  // Roles & unified counts
  const [roles, setRoles] = useState<RoleRecord[]>([]);
  const [permissions, setPermissions] = useState<PermissionCatalogItem[]>([]);
  const [roleCounts, setRoleCounts] = useState<RoleCountsSummary>({
    totalRoles: 0,
    canonicalRolesCount: 0,
    customRolesCount: 0,
    totalPermissions: 0,
    operationalPermissionsCount: 0,
    foundationPermissionsCount: 0,
    sovereignPermissionsCount: 3,
  });

  // Audit logs + filters
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditActors, setAuditActors] = useState<string[]>([]);
  const [auditActions, setAuditActions] = useState<string[]>([]);
  const [auditTotalLogs, setAuditTotalLogs] = useState(0);
  const [auditTotalMatching, setAuditTotalMatching] = useState(0);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditFilterQ, setAuditFilterQ] = useState("");
  const [auditFilterActor, setAuditFilterActor] = useState("");
  const [auditFilterAction, setAuditFilterAction] = useState("");
  const [auditFilterFrom, setAuditFilterFrom] = useState("");
  const [auditFilterTo, setAuditFilterTo] = useState("");
  const [showAuditPrintModal, setShowAuditPrintModal] = useState(false);

  const [loading, setLoading] = useState(true);

  // Office form + branding
  const [formOffice, setFormOffice] = useState({
    nameAr: "",
    nameEn: "",
    crNumber: "",
    licenseNumber: "",
    phone: "",
    email: "",
    addressAr: "",
    addressEn: "",
    offerValidityDays: "",
    logoDataUrl: null as string | null,
    stampDataUrl: null as string | null,
    managerName: "",
    managerSignatureDataUrl: null as string | null,
    eodReportEnabled: false,
    eodReportTime: "18:00",
    eodIncludeEmployeeIndividualReports: true,
  });
  const [savingOffice, setSavingOffice] = useState(false);
  const [autoSaveStatus, setAutoSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [dispatchingEod, setDispatchingEod] = useState(false);
  const officeHydratedRef = useRef(false);
  const autoSaveSeqRef = useRef(0);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const stampInputRef = useRef<HTMLInputElement | null>(null);
  const managerSigInputRef = useRef<HTMLInputElement | null>(null);

  // Staff modal (unified create + edit)
  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [staffModalMode, setStaffModalMode] = useState<"create" | "edit">("create");
  const [staffModalTarget, setStaffModalTarget] = useState<PublicUser | null>(null);
  const [createdInviteUrl, setCreatedInviteUrl] = useState<string | null>(null);

  // Preview modal
  const [previewDraft, setPreviewDraft] = useState<PermissionPreviewDraft | null>(null);

  // Suspension & Safe Deletion confirmation dialogs
  const [suspendTarget, setSuspendTarget] = useState<PublicUser | null>(null);
  const [suspending, setSuspending] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PublicUser | null>(null);
  const [deletingEmp, setDeletingEmp] = useState(false);

  // Sovereign controls: System Freeze
  const [freezeModalOpen, setFreezeModalOpen] = useState(false);
  const [freezeReason, setFreezeReason] = useState("");
  const [freezeProcessing, setFreezeProcessing] = useState(false);

  // Roles hover-preview & click-to-pin state
  const [hoveredRoleId, setHoveredRoleId] = useState<string | null>(null);
  const [pinnedRoleId, setPinnedRoleId] = useState<string | null>(null);

  // Role Editor Modal & Custom Role Creation Modal (Roles Tab)
  const [editingRole, setEditingRole] = useState<RoleRecord | null>(null);
  const [editingRolePerms, setEditingRolePerms] = useState<PermissionCode[]>([]);
  const [editingRoleDescAr, setEditingRoleDescAr] = useState("");
  const [savingRolePerms, setSavingRolePerms] = useState(false);

  const [createRoleModalOpen, setCreateRoleModalOpen] = useState(false);
  const [newRoleNameAr, setNewRoleNameAr] = useState("");
  const [newRoleDescAr, setNewRoleDescAr] = useState("");
  const [newRolePerms, setNewRolePerms] = useState<PermissionCode[]>(["auth:login", "dashboard:view"]);
  const [creatingRole, setCreatingRole] = useState(false);

  const perms = useMemo(() => new Set(currentUser.permissions), [currentUser.permissions]);
  const isOfficeManager = currentUser.roles.includes("General Manager");
  const canCreateEmp = currentUser.isOfficeOwner || perms.has("employees:create") || perms.has("users:manage");
  const canManageStatus =
    currentUser.isOfficeOwner || perms.has("employees:status:update") || perms.has("users:manage");
  const canManageInvites =
    currentUser.isOfficeOwner || perms.has("employees:invitation:manage") || perms.has("users:manage");
  const canAssignRoles = currentUser.isOfficeOwner || perms.has("roles:assign") || perms.has("roles:manage");
  const canManageCustomRoles =
    currentUser.isOfficeOwner || isOfficeManager || perms.has("roles:manage") || perms.has("roles:assign");
  const canViewAudit = currentUser.isOfficeOwner || perms.has("audit:view");
  const canManagePasswordResets =
    currentUser.isOfficeOwner || isOfficeManager || perms.has("users:manage");

  // Pending staff password reset requests (Owner / Manager approval queue)
  const [passwordResetRequests, setPasswordResetRequests] = useState<StaffPasswordResetRequest[]>([]);
  const [resetReqActionId, setResetReqActionId] = useState<string | null>(null);
  const [issuedTempPassword, setIssuedTempPassword] = useState<{
    targetName: string;
    targetEmail: string;
    tempPassword: string;
  } | null>(null);

  const permCatalogMap = useMemo(() => {
    const m = new Map<PermissionCode, PermissionCatalogItem>();
    for (const p of permissions) m.set(p.code, p);
    return m;
  }, [permissions]);

  const loadAuditLogs = useCallback(
    async (filters?: { q?: string; actor?: string; action?: string; from?: string; to?: string }) => {
      if (!canViewAudit) return;
      setAuditLoading(true);
      try {
        const params = new URLSearchParams();
        const qVal = filters ? filters.q : auditFilterQ;
        const actorVal = filters ? filters.actor : auditFilterActor;
        const actionVal = filters ? filters.action : auditFilterAction;
        const fromVal = filters ? filters.from : auditFilterFrom;
        const toVal = filters ? filters.to : auditFilterTo;
        if (qVal?.trim()) params.set("q", qVal.trim());
        if (actorVal) params.set("actor", actorVal);
        if (actionVal) params.set("action", actionVal);
        if (fromVal) params.set("from", fromVal);
        if (toVal) params.set("to", toVal);
        params.set("limit", "300");

        const queryStr = params.toString() ? `?${params.toString()}` : "";
        const res = await apiRequest<{
          auditLogs: AuditLogEntry[];
          totalMatching: number;
          totalLogs: number;
          actors: string[];
          actions: string[];
        }>(`/audit-logs${queryStr}`).catch(() => null);

        if (res) {
          setAuditLogs(res.auditLogs || []);
          setAuditTotalMatching(res.totalMatching ?? res.auditLogs.length);
          setAuditTotalLogs(res.totalLogs ?? res.auditLogs.length);
          setAuditActors(res.actors || []);
          setAuditActions(res.actions || []);
        }
      } finally {
        setAuditLoading(false);
      }
    },
    [canViewAudit, auditFilterQ, auditFilterActor, auditFilterAction, auditFilterFrom, auditFilterTo]
  );

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [offRes, empRes, roleRes, resetReqRes] = await Promise.all([
        apiRequest<{
          office: OfficeProfile;
          owner: { id: string; fullName: string; email: string } | null;
          canEditProfile: boolean;
          delegateCountries?: DelegateCountryRecord[];
        }>("/office").catch(() => null),
        apiRequest<{
          employees: PublicUser[];
          roles: RoleRecord[];
          delegateCountries?: DelegateCountryRecord[];
          summary?: { total: number; active: number; suspended: number; pendingInvitations: number };
        }>("/employees").catch(() => null),
        apiRequest<{
          roles: RoleRecord[];
          permissions: PermissionCatalogItem[];
          counts?: RoleCountsSummary;
        }>("/roles").catch(() => null),
        canManagePasswordResets
          ? apiRequest<{
              pendingCount: number;
              requests: StaffPasswordResetRequest[];
            }>("/office/password-reset-requests").catch(() => null)
          : Promise.resolve(null),
      ]);

      if (resetReqRes) {
        setPasswordResetRequests(resetReqRes.requests || []);
      }

      if (offRes) {
        setOffice(offRes.office);
        setOwnerInfo(offRes.owner);
        setCanEditProfile(offRes.canEditProfile);
        if (offRes.delegateCountries) setDelegateCountries(offRes.delegateCountries);
        setFormOffice({
          nameAr: offRes.office.nameAr || "",
          nameEn: offRes.office.nameEn || "",
          crNumber: offRes.office.crNumber || "",
          licenseNumber: offRes.office.licenseNumber || "",
          phone: offRes.office.phone || "",
          email: offRes.office.email || "",
          addressAr: offRes.office.addressAr || "",
          addressEn: offRes.office.addressEn || "",
          offerValidityDays: offRes.office.settings.offerValidityDays
            ? String(offRes.office.settings.offerValidityDays)
            : "",
          logoDataUrl: offRes.office.logoDataUrl || null,
          stampDataUrl: offRes.office.stampDataUrl || null,
          managerName: offRes.office.managerName || "",
          managerSignatureDataUrl: offRes.office.managerSignatureDataUrl || null,
          eodReportEnabled: Boolean(offRes.office.settings.eodReportEnabled),
          eodReportTime: offRes.office.settings.eodReportTime || "18:00",
          eodIncludeEmployeeIndividualReports:
            offRes.office.settings.eodIncludeEmployeeIndividualReports !== false,
        });
        publishOfficeBrandingUpdate(offRes.office);
        setTimeout(() => {
          officeHydratedRef.current = true;
        }, 50);
      }
      if (empRes) {
        setEmployees(empRes.employees);
        if (empRes.delegateCountries) setDelegateCountries(empRes.delegateCountries);
        if (empRes.summary) {
          setEmpSummary(empRes.summary);
        } else {
          setEmpSummary({
            total: empRes.employees.length,
            active: empRes.employees.filter((e) => e.status === "ACTIVE").length,
            suspended: empRes.employees.filter((e) => e.status === "SUSPENDED").length,
            pendingInvitations: empRes.employees.filter((e) => e.status === "PENDING_ACTIVATION").length,
          });
        }
      }
      if (roleRes) {
        setRoles(roleRes.roles);
        setPermissions(roleRes.permissions);
        if (roleRes.counts) {
          setRoleCounts(roleRes.counts);
        } else {
          const op = roleRes.permissions.filter((p) => p.category === "OPERATIONAL").length;
          const fd = roleRes.permissions.filter((p) => p.category === "FOUNDATION").length;
          const sv = roleRes.permissions.filter((p) => p.isSovereign || SOVEREIGN_SET.has(p.code)).length;
          const custom = roleRes.roles.filter((r) => Boolean(r.isCustom)).length;
          setRoleCounts({
            totalRoles: roleRes.roles.length,
            canonicalRolesCount: roleRes.roles.length - custom,
            customRolesCount: custom,
            totalPermissions: roleRes.permissions.length,
            operationalPermissionsCount: op,
            foundationPermissionsCount: fd,
            sovereignPermissionsCount: sv,
          });
        }
      }
      if (canViewAudit) {
        await loadAuditLogs();
      }
    } finally {
      setLoading(false);
    }
  }, [canViewAudit, loadAuditLogs]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useAutoSync(
    () => {
      void loadAll(true);
      if (canViewAudit) void loadAuditLogs();
    },
    ["office", "settings"]
  );

  useEffect(() => {
    const labels: Record<typeof tab, string> = {
      profile: t("ملف المكتب", "Office Profile"),
      employees: t("الموظفون والدعوات", "Employees & Invites"),
      roles: t("الأدوار والصلاحيات", "Roles & Permissions"),
      audit: t("سجل التدقيق", "Audit Logs"),
      central: t("السجل المركزي للحركات", "Central Activity Hub"),
      dailyReports: t("التقارير اليومية", "Daily Reports"),
    };
    onSubViewChange?.(labels[tab]);
    return () => onSubViewChange?.(null);
  }, [tab, lang, onSubViewChange, t]);

  // Refetch audit logs when filters change
  useEffect(() => {
    if (tab !== "audit" || !canViewAudit) return;
    const handle = window.setTimeout(() => {
      void loadAuditLogs();
    }, 200);
    return () => window.clearTimeout(handle);
  }, [
    tab,
    canViewAudit,
    auditFilterQ,
    auditFilterActor,
    auditFilterAction,
    auditFilterFrom,
    auditFilterTo,
    loadAuditLogs,
  ]);

  const handleUploadBrandAsset = async (
    kind: "logoDataUrl" | "stampDataUrl" | "managerSignatureDataUrl",
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const optimized = await readAndOptimizeBrandImage(file);
      const nextForm = { ...formOffice, [kind]: optimized };
      setFormOffice(nextForm);
      void persistOfficeProfile(nextForm, false);
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر تحميل الصورة", "Image upload failed"));
    }
  };

  const persistOfficeProfile = useCallback(
    async (snapshot: typeof formOffice, showToast: boolean) => {
      if (!canEditProfile || !snapshot.nameAr.trim() || snapshot.nameAr.trim().length < 2) return;
      const seq = ++autoSaveSeqRef.current;
      setAutoSaveStatus("saving");
      if (showToast) setSavingOffice(true);
      try {
        const res = await apiRequest<{ office: OfficeProfile }>("/office", {
          method: "PATCH",
          body: {
            nameAr: snapshot.nameAr,
            nameEn: snapshot.nameEn || snapshot.nameAr,
            crNumber: snapshot.crNumber || null,
            licenseNumber: snapshot.licenseNumber || null,
            phone: snapshot.phone || null,
            email: snapshot.email || null,
            addressAr: snapshot.addressAr || null,
            addressEn: snapshot.addressEn || null,
            logoDataUrl: snapshot.logoDataUrl,
            stampDataUrl: snapshot.stampDataUrl,
            managerName: snapshot.managerName || null,
            managerSignatureDataUrl: snapshot.managerSignatureDataUrl,
            settings: {
              offerValidityDays: snapshot.offerValidityDays ? Number(snapshot.offerValidityDays) : null,
              eodReportEnabled: snapshot.eodReportEnabled,
              eodReportTime: snapshot.eodReportTime || "18:00",
              eodIncludeEmployeeIndividualReports: snapshot.eodIncludeEmployeeIndividualReports,
            },
          },
        });
        if (seq !== autoSaveSeqRef.current) return; // Out-of-order guard
        setOffice(res.office);
        onOfficeUpdated(res.office);
        publishOfficeBrandingUpdate(res.office);
        setAutoSaveStatus("saved");
        if (showToast) {
          onToast("success", t("تم حفظ بيانات المكتب والهوية الرسمية بنجاح", "Office profile & branding saved"));
        }
        if (canViewAudit) void loadAuditLogs();
      } catch (err) {
        if (seq !== autoSaveSeqRef.current) return;
        setAutoSaveStatus("error");
        if (showToast) {
          onToast("error", err instanceof ApiError ? err.message : t("تعذر حفظ التعديلات", "Save failed"));
        }
      } finally {
        if (showToast) setSavingOffice(false);
      }
    },
    [canEditProfile, canViewAudit, loadAuditLogs, onOfficeUpdated, onToast, t]
  );

  // Debounced auto-save (~600ms) for text fields
  useEffect(() => {
    if (!officeHydratedRef.current || !canEditProfile) return;
    const timer = window.setTimeout(() => {
      void persistOfficeProfile(formOffice, false);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [
    formOffice.nameAr,
    formOffice.nameEn,
    formOffice.crNumber,
    formOffice.licenseNumber,
    formOffice.phone,
    formOffice.email,
    formOffice.addressAr,
    formOffice.addressEn,
    formOffice.managerName,
    formOffice.offerValidityDays,
    formOffice.eodReportTime,
    canEditProfile,
    persistOfficeProfile,
  ]);

  const handleSaveOffice = async (e: React.FormEvent) => {
    e.preventDefault();
    await persistOfficeProfile(formOffice, true);
  };

  const handleDispatchEodNow = async () => {
    setDispatchingEod(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        result: { managementRecipientsCount: number; employeeReportsCount: number };
      }>("/office/eod-report/dispatch", { method: "POST" });
      onToast(
        "success",
        t(
          `تم إرسال ملخص نهاية اليوم لـ ${res.result.managementRecipientsCount} من الإدارة و${res.result.employeeReportsCount} تقرير فردي للموظفين`,
          `Dispatched EOD report to ${res.result.managementRecipientsCount} managers and ${res.result.employeeReportsCount} employees`
        )
      );
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر إرسال تقرير نهاية اليوم", "EOD dispatch failed"));
    } finally {
      setDispatchingEod(false);
    }
  };

  const handleSystemFreezeSubmit = async () => {
    if (!office) return;
    const nextFrozen = !Boolean(office.settings.systemFrozen);
    setFreezeProcessing(true);
    try {
      const res = await apiRequest<{ office: OfficeProfile; revokedSessionsCount: number }>(
        "/office/system-freeze",
        {
          method: "POST",
          body: {
            frozen: nextFrozen,
            reason: freezeReason.trim() || undefined,
          },
        }
      );
      setOffice(res.office);
      onOfficeUpdated(res.office);
      setFreezeModalOpen(false);
      setFreezeReason("");
      onToast(
        nextFrozen ? "info" : "success",
        nextFrozen
          ? t(
              `تم تجميد النظام وإلغاء ${res.revokedSessionsCount} جلسة نشطة للموظفين`,
              `System frozen and ${res.revokedSessionsCount} staff session(s) revoked`
            )
          : t("تم إلغاء تجميد النظام واستئناف التشغيل", "System freeze lifted")
      );
      if (canViewAudit) void loadAuditLogs();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تنفيذ الإجراء السيادي", "Action failed"));
    } finally {
      setFreezeProcessing(false);
    }
  };

  const handleConfirmDeleteEmployee = async () => {
    if (!deleteTarget) return;
    setDeletingEmp(true);
    try {
      await apiRequest(`/employees/${deleteTarget.id}`, { method: "DELETE" });
      onToast(
        "success",
        t(
          `تم حذف بيانات دخول (${deleteTarget.fullName}) مع الاحتفاظ بكامل معاملاته وسجلاته السابقة`,
          `Credentials removed for "${deleteTarget.fullName}" while preserving all historical records`
        )
      );
      setDeleteTarget(null);
      await loadAll();
      if (canViewAudit) void loadAuditLogs();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر حذف الموظف", "Delete failed"));
    } finally {
      setDeletingEmp(false);
    }
  };

  const handleConfirmSuspend = async () => {
    if (!suspendTarget) return;
    setSuspending(true);
    try {
      await apiRequest(`/employees/${suspendTarget.id}/status`, {
        method: "POST",
        body: { status: "SUSPENDED" },
      });
      onToast(
        "success",
        t(
          `تم تعليق حساب (${suspendTarget.fullName}) وإلغاء جميع جلساته النشطة فوراً`,
          `Account "${suspendTarget.fullName}" suspended & active sessions revoked`
        )
      );
      setSuspendTarget(null);
      await loadAll();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تعليق الحساب", "Suspension failed"));
    } finally {
      setSuspending(false);
    }
  };

  const handleReactivate = async (emp: PublicUser) => {
    try {
      await apiRequest(`/employees/${emp.id}/status`, {
        method: "POST",
        body: { status: "ACTIVE" },
      });
      onToast("success", t("تم إعادة تنشيط حساب الموظف بنجاح", "Employee account reactivated"));
      await loadAll();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر إعادة التنشيط", "Reactivation failed"));
    }
  };

  const handleInvitationAction = async (emp: PublicUser, action: "REISSUE" | "REVOKE") => {
    try {
      const res = await apiRequest<{ activationUrl: string | null }>(`/employees/${emp.id}/invitation`, {
        method: "POST",
        body: { action },
      });
      if (action === "REISSUE" && res.activationUrl) {
        setCreatedInviteUrl(res.activationUrl);
        onToast("success", t("تم إعادة إصدار رابط تفعيل جديد (صالح 24 ساعة)", "New 24-hour activation link issued"));
      } else {
        onToast("info", t("تم إبطال رابط الدعوة الحالي", "Invitation link revoked"));
      }
      await loadAll();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("فشل إجراء الدعوة", "Invitation action failed"));
    }
  };

  const copyText = (text: string) => {
    const fullUrl = text.startsWith("http") ? text : `${window.location.origin}${text}`;
    navigator.clipboard?.writeText(fullUrl).then(
      () => onToast("success", t("تم نسخ رابط التفعيل إلى الحافظة", "Activation link copied")),
      () => onToast("info", fullUrl)
    );
  };

  const handleIssueTempPassword = async (reqItem: StaffPasswordResetRequest) => {
    setResetReqActionId(reqItem.id);
    try {
      const res = await apiRequest<{
        success: boolean;
        request: StaffPasswordResetRequest;
        tempPassword: string;
        targetEmail: string;
        targetName: string;
        message: string;
      }>(`/office/password-reset-requests/${reqItem.id}/issue-temp-password`, {
        method: "POST",
      });
      setIssuedTempPassword({
        targetName: res.targetName,
        targetEmail: res.targetEmail,
        tempPassword: res.tempPassword,
      });
      onToast("success", res.message);
      await loadAll();
      if (canViewAudit) void loadAuditLogs();
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError ? err.message : t("تعذر تعيين كلمة مرور مؤقتة", "Failed to issue temporary password")
      );
    } finally {
      setResetReqActionId(null);
    }
  };

  const handleDismissResetRequest = async (reqItem: StaffPasswordResetRequest) => {
    setResetReqActionId(reqItem.id);
    try {
      await apiRequest(`/office/password-reset-requests/${reqItem.id}/dismiss`, {
        method: "POST",
      });
      onToast("info", t("تم تجاهل طلب إعادة التعيين وإغلاقه", "Password reset request dismissed"));
      await loadAll();
      if (canViewAudit) void loadAuditLogs();
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError ? err.message : t("تعذر إغلاق الطلب", "Failed to dismiss request")
      );
    } finally {
      setResetReqActionId(null);
    }
  };

  const openEmployeePreview = (emp: PublicUser) => {
    setPreviewDraft({
      employeeName: emp.fullName,
      employeeEmail: emp.email,
      roleLabels: emp.isOfficeOwner
        ? [t("مالك المكتب", "Office Owner")]
        : emp.roles.map((r) => localizeRole(r, lang)),
      permissions: emp.permissions,
      lockedSections: emp.lockedSections || [],
      fieldMasking: emp.fieldMasking || {
        hideFinancialAmounts: false,
        hideClientPhones: false,
        hideSponsorDetails: false,
      },
      delegateCountry: emp.delegateCountry || null,
      countryScopedAccess: Boolean(emp.countryScopedAccess),
      isOfficeOwner: emp.isOfficeOwner,
    });
  };

  // Role Permission Editor
  const openRoleEditor = (role: RoleRecord) => {
    setEditingRole(role);
    setEditingRolePerms([...role.permissionCodes]);
    setEditingRoleDescAr(role.descriptionAr || "");
  };

  const roleEditDiff = useMemo(() => {
    if (!editingRole) return { added: [] as PermissionCode[], removed: [] as PermissionCode[] };
    const oldSet = new Set(editingRole.permissionCodes);
    const newSet = new Set(editingRolePerms);
    return {
      added: editingRolePerms.filter((p) => !oldSet.has(p)),
      removed: editingRole.permissionCodes.filter((p) => !newSet.has(p)),
    };
  }, [editingRole, editingRolePerms]);

  const handleSaveRolePermissions = async () => {
    if (!editingRole) return;
    setSavingRolePerms(true);
    try {
      const res = await apiRequest<{
        role: RoleRecord;
        roles: RoleRecord[];
        permissions: PermissionCatalogItem[];
        counts?: RoleCountsSummary;
      }>(`/roles/${editingRole.id}`, {
        method: "PATCH",
        body: {
          descriptionAr: editingRoleDescAr.trim() || undefined,
          permissionCodes: editingRolePerms,
        },
      });
      setRoles(res.roles);
      setPermissions(res.permissions);
      if (res.counts) setRoleCounts(res.counts);
      setEditingRole(null);
      onToast(
        "success",
        t(
          "تم تحديث صلاحيات الدور وإلغاء جلسات الموظفين المرتبطين به فوراً",
          "Role permissions updated & affected staff sessions revoked"
        )
      );
      await loadAll();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تحديث الدور", "Role update failed"));
    } finally {
      setSavingRolePerms(false);
    }
  };

  const handleResetRoleDefaults = async (role: RoleRecord) => {
    try {
      const res = await apiRequest<{
        role: RoleRecord;
        roles: RoleRecord[];
        permissions: PermissionCatalogItem[];
        counts?: RoleCountsSummary;
      }>(`/roles/${role.id}/reset-defaults`, { method: "POST" });
      setRoles(res.roles);
      setPermissions(res.permissions);
      if (res.counts) setRoleCounts(res.counts);
      onToast(
        "success",
        t(
          `تمت استعادة الصلاحيات الافتراضية للتخصص (${role.displayNameAr})`,
          `Restored default specialization permissions for ${role.name}`
        )
      );
      await loadAll();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر استعادة الافتراضي", "Reset failed"));
    }
  };

  const handleCreateCustomRoleFromTab = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newRoleNameAr.trim().length < 2) {
      onToast("error", t("يرجى إدخال اسم الدور المخصص", "Enter custom role name"));
      return;
    }
    setCreatingRole(true);
    try {
      const res = await apiRequest<{
        role: RoleRecord;
        roles: RoleRecord[];
        permissions: PermissionCatalogItem[];
        counts?: RoleCountsSummary;
      }>("/roles", {
        method: "POST",
        body: {
          displayNameAr: newRoleNameAr.trim(),
          name: newRoleNameAr.trim(),
          descriptionAr: newRoleDescAr.trim() || undefined,
          permissionCodes: newRolePerms,
        },
      });
      setRoles(res.roles);
      setPermissions(res.permissions);
      if (res.counts) setRoleCounts(res.counts);
      setCreateRoleModalOpen(false);
      setNewRoleNameAr("");
      setNewRoleDescAr("");
      setNewRolePerms(["auth:login", "dashboard:view"]);
      onToast(
        "success",
        t(`تم إنشاء الدور المخصص (${res.role.displayNameAr}) بنجاح`, `Custom role "${res.role.displayNameAr}" created`)
      );
      if (canViewAudit) void loadAuditLogs();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر إنشاء الدور", "Failed to create role"));
    } finally {
      setCreatingRole(false);
    }
  };

  // Audit Log Export CSV (UTF-8 BOM + formula-injection safe)
  const handleExportAuditCsv = () => {
    const headers = ["#", "Action", "Actor", "Entity", "EntityID", "Timestamp", "Details"];
    const rows = auditLogs.map((log) => {
      const added = Array.isArray(log.newValues?.addedPermissions)
        ? (log.newValues?.addedPermissions as string[]).join(" | ")
        : "";
      const removed = Array.isArray(log.newValues?.removedPermissions)
        ? (log.newValues?.removedPermissions as string[]).join(" | ")
        : "";
      const details = [added ? `+ ${added}` : "", removed ? `- ${removed}` : ""]
        .filter(Boolean)
        .join(" ; ");
      return [
        log.sequenceNumber,
        localizeAuditAction(log.action, lang),
        log.actorName,
        localizeAuditEntity(log.entityName, lang),
        log.entityId,
        log.createdAt,
        details,
      ]
        .map(sanitizeCsvCell)
        .join(",");
    });
    const csv = `\uFEFF${headers.map(sanitizeCsvCell).join(",")}\r\n${rows.join("\r\n")}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `wasit-audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onToast("success", t("تم تصدير سجل التدقيق بصيغة CSV بنجاح", "Audit log exported as CSV"));
  };

  // Filtered employees
  const filteredEmployees = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter((e) => {
      const hay = [
        e.fullName,
        e.email,
        e.phone || "",
        e.delegateCountry || "",
        ...e.roles.map((r) => `${r} ${localizeRole(r, "ar")}`),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [employees, empSearch]);

  const nonSovereignCatalog = useMemo(
    () => permissions.filter((p) => !SOVEREIGN_SET.has(p.code) && p.code !== "auth:login"),
    [permissions]
  );
  const sovereignCatalog = useMemo(
    () => permissions.filter((p) => p.isSovereign || SOVEREIGN_SET.has(p.code)),
    [permissions]
  );
  const foundationNonSovCatalog = useMemo(
    () => permissions.filter((p) => p.category === "FOUNDATION" && !p.isSovereign && !SOVEREIGN_SET.has(p.code)),
    [permissions]
  );
  const operationalCatalog = useMemo(
    () => permissions.filter((p) => p.category === "OPERATIONAL"),
    [permissions]
  );

  const activeNonOwnerEmployees = useMemo(
    () => employees.filter((e) => !e.isOfficeOwner && e.status === "ACTIVE"),
    [employees]
  );

  const canEditSpecificRole = (role: RoleRecord): boolean => {
    if (role.isSystem) return false;
    if (currentUser.isOfficeOwner) return true;
    if (role.name === "General Manager") return false;
    return isOfficeManager || perms.has("roles:manage");
  };

  const canEditEmployeeGovernance = (emp: PublicUser): boolean => {
    if (emp.isOfficeOwner || emp.id === currentUser.id) return false;
    if (!canAssignRoles) return false;
    if (!currentUser.isOfficeOwner && emp.roles.includes("General Manager")) return false;
    return true;
  };

  const canSuspendEmployee = (emp: PublicUser): boolean => {
    if (emp.isOfficeOwner || emp.id === currentUser.id) return false;
    if (!canManageStatus) return false;
    if (!currentUser.isOfficeOwner && emp.roles.includes("General Manager")) return false;
    return true;
  };

  const headerSubtitle =
    roleCounts.totalRoles > 0
      ? t(
          `إدارة الملف المؤسسي والختم الرسمي، الموظفين، التسلسل الهرمي لـ ${roleCounts.totalRoles} أدوار (${roleCounts.canonicalRolesCount} أساسية + ${roleCounts.customRolesCount} مخصصة) و ${roleCounts.totalPermissions} صلاحية، وسجل التدقيق غير القابل للتعديل.`,
          `Manage office branding, staff, ${roleCounts.totalRoles} roles (${roleCounts.canonicalRolesCount} core + ${roleCounts.customRolesCount} custom), ${roleCounts.totalPermissions} permissions, and immutable audit logs.`
        )
      : t(
          "إدارة الملف المؤسسي، الموظفين، مصفوفة الأدوار والصلاحيات، وسجل التدقيق غير القابل للتعديل.",
          "Manage office profile, staff, roles & permissions matrix, and immutable audit logs."
        );

  const hasActiveAuditFilters = Boolean(
    auditFilterQ || auditFilterActor || auditFilterAction || auditFilterFrom || auditFilterTo
  );

  const activeLogoSrc = formOffice.logoDataUrl || office?.logoDataUrl || "/brand/wasit/wasit-logo-light.png";

  return (
    <>
    <div className="print:hidden">
      <PageHeader
        title={t("إدارة المكتب والموظفين والحوكمة", "Office, Staff & Governance")}
        subtitle={headerSubtitle}
        actions={
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              data-guide-id="off-export-staff"
              onClick={() =>
                void exportStyledExcel({
                  filename: "wasit-office-employees",
                  sheetName: "الموظفون والمناديب",
                  title: "قائمة الموظفين والمناديب — وسيط التعاون",
                  columns: [
                    { key: "fullName", header: "الاسم الكامل", width: 24 },
                    { key: "email", header: "البريد الإلكتروني", width: 24 },
                    { key: "phone", header: "الجوال", width: 16 },
                    { key: "isActive", header: "نشط", width: 10, align: "center" },
                    { key: "delegateCountry", header: "دولة المندوب", width: 16 },
                  ],
                  rows: filteredEmployees as unknown as Record<string, unknown>[],
                }).then(() => onToast("success", t("تم تصدير الموظفين إلى Excel (.xlsx)", "Employees exported to Excel")))
              }
              className={`${BTN_SECONDARY} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1`}
            >
              <FileSpreadsheet className="w-4 h-4 text-teal-700 shrink-0" />
              <span className="truncate">{t("تصدير الموظفين Excel", "Export Staff Excel")}</span>
            </button>
            {canCreateEmp && (
              <button
                type="button"
                data-guide-id="off-add-employee"
                onClick={() => {
                  setCreatedInviteUrl(null);
                  setStaffModalMode("create");
                  setStaffModalTarget(null);
                  setStaffModalOpen(true);
                }}
                className={`${BTN_TEAL} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1`}
              >
                <UserPlus className="w-4 h-4 shrink-0" />
                <span className="truncate">{t("إضافة موظف جديد", "Add Employee")}</span>
              </button>
            )}
          </div>
        }
      />

      {office?.settings.systemFrozen && (
        <div className="mb-5">
          <InlineAlert
            tone="danger"
            title={t("النظام في وضع التجميد المؤقت بأمر مالك المكتب", "System Freeze Mode Active (Owner Action)")}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>
                {office.settings.systemFrozenReason ||
                  t("تم تعليق جلسات الموظفين مؤقتاً لحين إلغاء التجميد.", "Staff sessions suspended until unfrozen.")}
                {office.settings.systemFrozenAt && (
                  <>
                    {" · "}
                    <span className="font-mono tabular-nums" dir="ltr">
                      {formatDateTime(office.settings.systemFrozenAt, lang)}
                    </span>
                  </>
                )}
              </span>
              {currentUser.isOfficeOwner && (
                <button
                  type="button"
                  onClick={() => setFreezeModalOpen(true)}
                  className="font-bold underline cursor-pointer"
                >
                  {t("إلغاء التجميد الآن", "Lift Freeze")}
                </button>
              )}
            </div>
          </InlineAlert>
        </div>
      )}

      <div data-guide-id="off-tabs">
        <TabStrip
          active={tab}
          onChange={(key) =>
            setTab(key as "profile" | "employees" | "roles" | "audit" | "central" | "dailyReports")
          }
          tabs={[
            { key: "profile", label: t("ملف المكتب", "Office Profile") },
            { key: "employees", label: t("الموظفون والدعوات", "Employees & Invites"), count: employees.length },
            {
              key: "roles",
              label: t("الأدوار والصلاحيات", "Roles & Permissions"),
              count: roleCounts.totalRoles || roles.length,
            },
            ...(currentUser.isOfficeOwner ||
            isOfficeManager ||
            perms.has("office:manage") ||
            perms.has("reports:view")
              ? [{ key: "dailyReports" as const, label: t("التقارير اليومية", "Daily Reports") }]
              : []),
            ...(canViewAudit
              ? [{ key: "audit" as const, label: t("سجل التدقيق", "Audit Logs"), count: auditTotalLogs || auditLogs.length }]
              : []),
            ...(currentUser.isOfficeOwner || currentUser.permissions?.includes("office:central_logs:view")
              ? [{ key: "central" as const, label: t("السجل المركزي للحركات", "Central Activity Hub") }]
              : []),
          ]}
        />
      </div>

      {createdInviteUrl && (
        <div className="mb-5">
          <InlineAlert
            tone="success"
            title={t("رابط تفعيل الموظف جاهز للمشاركة (صالح 24 ساعة)", "Employee Activation Link Ready (24h Valid)")}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 mt-1.5">
              <code
                dir="ltr"
                className="text-xs font-mono bg-white px-2.5 py-1 rounded border border-emerald-200 break-all"
              >
                {createdInviteUrl}
              </code>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => copyText(createdInviteUrl)} className={BTN_SECONDARY}>
                  <Copy className="w-3.5 h-3.5" />
                  <span>{t("نسخ الرابط", "Copy Link")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenActivationLink(createdInviteUrl.split("/").pop() || "")}
                  className={BTN_TEAL}
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{t("اختبار التفعيل الآن", "Test Activation")}</span>
                </button>
              </div>
            </div>
          </InlineAlert>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 1: OFFICE PROFILE, BRANDING & OWNER SOVEREIGN GOVERNANCE      */}
      {/* ================================================================= */}
      {tab === "profile" && (
        <div className="space-y-6 max-w-5xl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-5 mb-5 border-b border-slate-200">
              <div className="flex items-center gap-4 min-w-0">
                <img
                  src={activeLogoSrc}
                  alt={office?.nameAr || "Wasit"}
                  className="h-14 max-w-[140px] object-contain rounded-lg border border-slate-100 bg-slate-50/60 p-1.5"
                />
                <div className="min-w-0">
                  <div className="text-base font-bold text-[#0F2933] truncate">
                    {office?.nameAr || office?.nameEn || "وسيط التعاون للاستقدام"}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span>
                      {t("مالك المكتب:", "Office Owner:")}{" "}
                      <span className="font-semibold text-[#0F2933]">{ownerInfo?.fullName || "—"}</span>
                    </span>
                    {ownerInfo?.email && (
                      <span className="font-mono text-slate-500" dir="ltr">
                        {ownerInfo.email}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="text-xs font-semibold text-slate-500">
                {canEditProfile
                  ? t("مصرّح بالتعديل", "Edit authorized")
                  : t("عرض فقط", "Read-only")}
              </div>
            </div>

            {/* Official Branding Uploaders: Logo & Official Stamp */}
            <div className="mb-6">
              <div className="text-xs font-bold text-[#0F2933] mb-3 flex items-center gap-2">
                <Stamp className="w-4 h-4 text-[#0F766E]" />
                <span>
                  {t(
                    "الهوية الرسمية والتوثيق (شعار المكتب والختم الرسمي للمستندات والتقارير)",
                    "Official Branding (Office Logo & Official Stamp for Reports & Receipts)"
                  )}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Office Logo Card */}
                <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/40 flex flex-col justify-between gap-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-[#0F2933]">
                        {t("شعار المكتب (Logo)", "Office Logo")}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {t(
                          "يظهر في ترويسة التقارير ومحاضر الاستلام والفواتير (PNG / JPG / WEBP).",
                          "Displayed on report headers, handover forms & receipts (PNG/JPG/WEBP)."
                        )}
                      </p>
                    </div>
                    <div className="w-16 h-16 rounded-lg border border-slate-200 bg-white flex items-center justify-center p-1.5 shrink-0">
                      <img
                        src={activeLogoSrc}
                        alt="Office Logo"
                        className="max-w-full max-h-full object-contain"
                      />
                    </div>
                  </div>
                  {canEditProfile && (
                    <div className="flex items-center gap-2 pt-2 border-t border-slate-200/70">
                      <input
                        ref={logoInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => void handleUploadBrandAsset("logoDataUrl", e)}
                      />
                      <button
                        type="button"
                        onClick={() => logoInputRef.current?.click()}
                        className={`${BTN_SECONDARY} !py-1.5 !px-3 text-xs`}
                      >
                        <ImagePlus className="w-3.5 h-3.5 text-[#0F766E]" />
                        <span>{formOffice.logoDataUrl ? t("تغيير الشعار", "Change Logo") : t("رفع شعار المكتب", "Upload Logo")}</span>
                      </button>
                      {formOffice.logoDataUrl && (
                        <button
                          type="button"
                          onClick={() => setFormOffice((p) => ({ ...p, logoDataUrl: null }))}
                          className="text-xs font-semibold text-rose-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{t("استعادة الافتراضي", "Reset Default")}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Official Stamp Card */}
                <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/40 flex flex-col justify-between gap-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-[#0F2933]">
                        {t("الختم الرسمي للمكتب (Official Stamp)", "Official Office Stamp")}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {t(
                          "يُفضل صورة PNG بخلفية شفافة لاستخدامه في التوقيع والتصديق الرسمي.",
                          "Transparent PNG recommended for official receipts & handover minutes."
                        )}
                      </p>
                    </div>
                    <div className="w-16 h-16 rounded-lg border border-dashed border-slate-300 bg-white flex items-center justify-center p-1.5 shrink-0">
                      <img
                        src={
                          formOffice.stampDataUrl ||
                          buildDefaultOfficeStampDataUrl(formOffice.nameAr, formOffice.nameEn)
                        }
                        alt="Official Stamp"
                        className="max-w-full max-h-full object-contain"
                      />
                    </div>
                  </div>
                  {canEditProfile && (
                    <div className="flex items-center gap-2 pt-2 border-t border-slate-200/70">
                      <input
                        ref={stampInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => void handleUploadBrandAsset("stampDataUrl", e)}
                      />
                      <button
                        type="button"
                        onClick={() => stampInputRef.current?.click()}
                        className={`${BTN_SECONDARY} !py-1.5 !px-3 text-xs`}
                      >
                        <Stamp className="w-3.5 h-3.5 text-[#C9A227]" />
                        <span>{formOffice.stampDataUrl ? t("تغيير الختم", "Change Stamp") : t("رفع الختم الرسمي", "Upload Stamp")}</span>
                      </button>
                      {formOffice.stampDataUrl && (
                        <button
                          type="button"
                          onClick={() => setFormOffice((p) => ({ ...p, stampDataUrl: null }))}
                          className="text-xs font-semibold text-rose-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{t("إزالة الختم", "Remove")}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Compact Letterhead & Stamp Document Preview */}
              <div className="mt-3 border border-slate-200 rounded-xl p-3.5 bg-white flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <img src={activeLogoSrc} alt="" className="h-9 max-w-[90px] object-contain" />
                  <div>
                    <div className="text-[11px] font-semibold text-slate-400">
                      {t("معاينة ترويسة وتصديق السندات ومحاضر التسليم", "Document Header & Stamp Preview")}
                    </div>
                    <div className="text-xs font-bold text-[#0F2933]">
                      {formOffice.nameAr || "وسيط التعاون للاستقدام"}{" "}
                      {formOffice.licenseNumber && (
                        <span className="font-mono font-normal text-slate-500" dir="ltr">
                          · Lic: {formOffice.licenseNumber}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 text-[11px] text-slate-500">
                  <span>{t("ختم التصديق:", "Official Stamp:")}</span>
                  <img
                    src={
                      formOffice.stampDataUrl ||
                      buildDefaultOfficeStampDataUrl(formOffice.nameAr, formOffice.nameEn)
                    }
                    alt="Stamp Preview"
                    className="h-11 w-11 object-contain opacity-90"
                  />
                  {!formOffice.stampDataUrl && (
                    <span className="text-[10px] font-semibold text-[#0F766E] bg-teal-50 px-2 py-0.5 rounded-full">
                      {t("الختم الافتراضي للنظام", "Default System Stamp")}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Office Profile Fields */}
            <form onSubmit={handleSaveOffice} className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Field label={t("اسم المكتب (عربي)", "Office Name (Arabic)")} required>
                <input
                  className={INPUT_CLS}
                  disabled={!canEditProfile}
                  value={formOffice.nameAr}
                  onChange={(e) => setFormOffice({ ...formOffice, nameAr: e.target.value })}
                />
              </Field>
              <Field label={t("اسم المكتب (إنجليزي)", "Office Name (English)")} required>
                <input
                  className={INPUT_CLS}
                  dir="ltr"
                  disabled={!canEditProfile}
                  value={formOffice.nameEn}
                  onChange={(e) => setFormOffice({ ...formOffice, nameEn: e.target.value })}
                />
              </Field>
              <Field label={t("رقم السجل التجاري", "CR Number")}>
                <input
                  className={`${INPUT_CLS} font-mono`}
                  dir="ltr"
                  disabled={!canEditProfile}
                  value={formOffice.crNumber}
                  onChange={(e) => setFormOffice({ ...formOffice, crNumber: e.target.value })}
                />
              </Field>
              <Field label={t("رقم ترخيص الاستقدام / مساند", "Musaned / License Number")}>
                <input
                  className={`${INPUT_CLS} font-mono`}
                  dir="ltr"
                  disabled={!canEditProfile}
                  value={formOffice.licenseNumber}
                  onChange={(e) => setFormOffice({ ...formOffice, licenseNumber: e.target.value })}
                />
              </Field>
              <Field label={t("هاتف المكتب", "Office Phone")}>
                <input
                  className={`${INPUT_CLS} font-mono`}
                  dir="ltr"
                  disabled={!canEditProfile}
                  value={formOffice.phone}
                  onChange={(e) => setFormOffice({ ...formOffice, phone: e.target.value })}
                />
              </Field>
              <Field label={t("البريد الرسمي", "Official Email")}>
                <input
                  className={`${INPUT_CLS} font-mono`}
                  dir="ltr"
                  type="email"
                  disabled={!canEditProfile}
                  value={formOffice.email}
                  onChange={(e) => setFormOffice({ ...formOffice, email: e.target.value })}
                />
              </Field>
              <Field label={t("العنوان (عربي)", "Address (Arabic)")}>
                <input
                  className={INPUT_CLS}
                  disabled={!canEditProfile}
                  value={formOffice.addressAr}
                  onChange={(e) => setFormOffice({ ...formOffice, addressAr: e.target.value })}
                />
              </Field>
              <Field
                label={t("مدة صلاحية العروض بالأيام (اختياري)", "Offer Validity Days (Optional)")}
                hint={t("اتركه فارغاً ليكون العرض بلا تاريخ انتهاء تلقائي", "Leave blank for no automatic expiry")}
              >
                <input
                  className={`${INPUT_CLS} font-mono`}
                  dir="ltr"
                  type="number"
                  min={1}
                  max={90}
                  disabled={!canEditProfile}
                  value={formOffice.offerValidityDays}
                  onChange={(e) => setFormOffice({ ...formOffice, offerValidityDays: e.target.value })}
                />
              </Field>
              <Field label={t("اسم المدير المعتمد للتوقيع (اختياري)", "Authorized Manager Name")}>
                <input
                  className={INPUT_CLS}
                  disabled={!canEditProfile}
                  placeholder={t("مثال: سلطان فهد العتيبي", "e.g. Sultan Al-Otaibi")}
                  value={formOffice.managerName}
                  onChange={(e) => setFormOffice({ ...formOffice, managerName: e.target.value })}
                />
              </Field>
              <Field label={t("توقيع المدير الرسمي (PNG شفاف)", "Manager Official Signature (PNG)")}>
                <div className="flex items-center gap-2">
                  <input
                    ref={managerSigInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => void handleUploadBrandAsset("managerSignatureDataUrl", e)}
                  />
                  <button
                    type="button"
                    disabled={!canEditProfile}
                    onClick={() => managerSigInputRef.current?.click()}
                    className={`${BTN_SECONDARY} !py-2 text-xs`}
                  >
                    <span>
                      {formOffice.managerSignatureDataUrl
                        ? t("تغيير التوقيع", "Change Signature")
                        : t("رفع توقيع المدير", "Upload Signature")}
                    </span>
                  </button>
                  {formOffice.managerSignatureDataUrl && (
                    <>
                      <img
                        src={formOffice.managerSignatureDataUrl}
                        alt="Manager Signature"
                        className="h-9 max-w-[110px] object-contain border border-slate-200 rounded-lg bg-white px-1.5"
                      />
                      {canEditProfile && (
                        <button
                          type="button"
                          onClick={() => {
                            const next = { ...formOffice, managerSignatureDataUrl: null };
                            setFormOffice(next);
                            void persistOfficeProfile(next, false);
                          }}
                          className="text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
                        >
                          {t("إزالة", "Remove")}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </Field>

              {/* EOD Automated Reporting Controls (Upgrade 6) */}
              <div className="md:col-span-2 rounded-xl border border-[#0F766E]/25 bg-[#F0FDFA]/50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-[#0F2933]">
                      {t("تقارير نهاية اليوم التلقائية والفردية (EOD)", "Automated End-of-Day & Individual Reports")}
                    </div>
                    <p className="text-[11px] text-[#64748B] mt-0.5">
                      {t(
                        "إرسال ملخص الشركة التنفيذي للإدارة وتقارير أداء فردية معزولة لكل موظف يومياً.",
                        "Automatically dispatch daily executive summary to management and isolated performance reports to each employee."
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!canEditProfile || dispatchingEod}
                    onClick={() => void handleDispatchEodNow()}
                    className={`${BTN_SECONDARY} !py-1.5 !px-3 text-xs border-[#0F766E]/40 text-[#0F766E]`}
                  >
                    <span>
                      {dispatchingEod
                        ? t("جارٍ الإرسال...", "Dispatching...")
                        : t("إرسال ملخص نهاية اليوم الآن", "Send End-of-Day Summary Now")}
                    </span>
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F2933] cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canEditProfile}
                      checked={formOffice.eodReportEnabled}
                      onChange={(e) => {
                        const next = { ...formOffice, eodReportEnabled: e.target.checked };
                        setFormOffice(next);
                        void persistOfficeProfile(next, false);
                      }}
                      className="rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
                    />
                    <span>{t("تفعيل الإرسال اليومي التلقائي", "Enable Daily Auto-Dispatch")}</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F2933] cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canEditProfile}
                      checked={formOffice.eodIncludeEmployeeIndividualReports}
                      onChange={(e) => {
                        const next = {
                          ...formOffice,
                          eodIncludeEmployeeIndividualReports: e.target.checked,
                        };
                        setFormOffice(next);
                        void persistOfficeProfile(next, false);
                      }}
                      className="rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
                    />
                    <span>{t("تضمين تقارير الموظفين الفردية", "Include Individual Staff Reports")}</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold text-[#64748B] whitespace-nowrap">
                      {t("وقت الإرسال:", "Dispatch Time:")}
                    </span>
                    <input
                      type="time"
                      dir="ltr"
                      disabled={!canEditProfile}
                      value={formOffice.eodReportTime}
                      onChange={(e) => setFormOffice({ ...formOffice, eodReportTime: e.target.value })}
                      className={`${INPUT_CLS} !py-1.5 font-mono text-xs`}
                    />
                  </div>
                </div>
              </div>

              {canEditProfile && (
                <div className="md:col-span-2 pt-2 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs font-semibold">
                    {autoSaveStatus === "saving" && (
                      <span className="text-[#0F766E]">
                        {t("جاري الحفظ التلقائي...", "Auto-saving...")}
                      </span>
                    )}
                    {autoSaveStatus === "saved" && (
                      <span className="text-emerald-700">
                        {t("تم الحفظ تلقائياً ✓", "Auto-saved ✓")}
                      </span>
                    )}
                    {autoSaveStatus === "error" && (
                      <span className="text-rose-700">
                        {t("تعذر الحفظ التلقائي — استخدم زر الحفظ", "Auto-save failed — use Save button")}
                      </span>
                    )}
                  </div>
                  <button type="submit" disabled={savingOffice} className={BTN_PRIMARY}>
                    <Building2 className="w-4 h-4" />
                    <span>
                      {savingOffice
                        ? t("جارٍ الحفظ...", "Saving...")
                        : t("حفظ بيانات المكتب والهوية", "Save Office Profile & Branding")}
                    </span>
                  </button>
                </div>
              )}
            </form>
          </div>

          {/* Sovereign Owner Governance Panel */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-4 mb-4 border-b border-slate-200">
              <div>
                <div className="text-sm font-bold text-[#0F2933] flex items-center gap-2">
                  <Crown className="w-4 h-4 text-[#C9A227]" />
                  <span>{t("الحوكمة السيادية لمالك المكتب", "Office Owner Sovereign Governance")}</span>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  {t(
                    "هذه الصلاحيات السيادية معزولة بالكامل عن مدير المكتب والمشرفين وجميع الموظفين ولا يمكن تفويضها من الواجهة التشغيلية.",
                    "Sovereign controls are strictly isolated from Office Manager, Supervisor, and all staff accounts."
                  )}
                </p>
              </div>
              <span className="text-xs font-semibold text-[#C9A227]">
                {currentUser.isOfficeOwner
                  ? t("متاح لك بصفتك مالك المكتب", "Active Owner Privileges")
                  : t("محمي — لمالك المكتب حصراً", "Protected — Owner Only")}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {/* Protection */}
              <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/40">
                <div className="font-bold text-[#0F2933] flex items-center gap-1.5 mb-1">
                  <Lock className="w-3.5 h-3.5 text-[#C9A227]" />
                  <span>{t("حماية حساب المالك", "Owner Account Protection")}</span>
                </div>
                <p className="text-slate-600 leading-relaxed">
                  {t(
                    "حساب المالك محصّن ضد التعديل أو التقييد أو التعليق من أي حساب آخر في النظام.",
                    "Owner account is permanently protected from modification or suspension by any user."
                  )}
                </p>
              </div>

              {/* System Freeze */}
              <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/40 flex flex-col justify-between gap-3">
                <div>
                  <div className="font-bold text-[#0F2933] flex items-center gap-1.5 mb-1">
                    <Snowflake className="w-3.5 h-3.5 text-[#0F766E]" />
                    <span>{t("تجميد النظام مؤقتاً", "Emergency System Freeze")}</span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    {t(
                      "يوقف التشغيل ويلغي جميع جلسات الموظفين النشطة فوراً مع إبقاء المالك متصلاً.",
                      "Freezes operations and revokes all non-owner sessions immediately."
                    )}
                  </p>
                </div>
                {currentUser.isOfficeOwner && (
                  <button
                    type="button"
                    onClick={() => setFreezeModalOpen(true)}
                    className={office?.settings.systemFrozen ? BTN_TEAL : BTN_SECONDARY}
                  >
                    <Snowflake className="w-3.5 h-3.5" />
                    <span>
                      {office?.settings.systemFrozen
                        ? t("إلغاء تجميد النظام", "Unfreeze System")
                        : t("تجميد النظام", "Freeze System")}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {(currentUser.isOfficeOwner || currentUser.roles.includes("General Manager")) && (
            <ManagerSecurityOtpCard
              onOfficeUpdated={(updated) => {
                setOffice(updated);
                onOfficeUpdated(updated);
              }}
              onFeedback={(msg, tone) => onToast(tone, msg)}
            />
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: STAFF & INVITATIONS                                        */}
      {/* ================================================================= */}
      {tab === "employees" && (
        <div className="space-y-4">
          {/* Compact Staff Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            <KpiCard
              label={t("إجمالي الموظفين", "Total Staff")}
              value={empSummary.total}
              accent="navy"
              meta={t("شامل مالك المكتب", "Including Office Owner")}
            />
            <KpiCard
              label={t("النشطون", "Active")}
              value={empSummary.active}
              accent="emerald"
              meta={t("حسابات مفعّلة", "Activated accounts")}
            />
            <KpiCard
              label={t("المعلّقون", "Suspended")}
              value={empSummary.suspended}
              accent="danger"
              meta={t("جلساتهم ملغاة", "Sessions revoked")}
            />
            <KpiCard
              label={t("دعوات بانتظار التفعيل", "Pending Invitations")}
              value={empSummary.pendingInvitations}
              accent="gold"
              meta={t("روابط تفعيل 24 ساعة", "24h activation links")}
            />
          </div>

          {/* Pending Staff Password Reset Requests (Owner / Manager Only) */}
          {canManagePasswordResets && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-[#C9A227]/15 text-[#C9A227] flex items-center justify-center shrink-0">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#0F2933]">
                      {t("طلبات إعادة تعيين كلمة المرور للموظفين", "Staff Password Reset Requests")}
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      {t(
                        "اعتماد طلبات استعادة الدخول المرسلة من شاشة تسجيل الدخول وتعيين كلمة مرور مؤقتة بضغطة زر مع التوثيق في سجل التدقيق.",
                        "Approve password reset requests submitted from the login screen with one-click temporary password assignment."
                      )}
                    </p>
                  </div>
                </div>
                <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 tabular-nums">
                  {t(
                    `${passwordResetRequests.filter((r) => r.status === "PENDING").length} طلب معلق`,
                    `${passwordResetRequests.filter((r) => r.status === "PENDING").length} pending`
                  )}
                </span>
              </div>

              {issuedTempPassword && (
                <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5 text-xs">
                    <div className="font-bold text-emerald-900">
                      {t(
                        `تم تعيين كلمة مرور مؤقتة للموظف: ${issuedTempPassword.targetName}`,
                        `Temporary password issued for: ${issuedTempPassword.targetName}`
                      )}
                    </div>
                    <div className="text-emerald-800 flex flex-wrap items-center gap-2">
                      <span className="font-mono" dir="ltr">
                        {issuedTempPassword.targetEmail}
                      </span>
                      <span>·</span>
                      <code
                        dir="ltr"
                        className="px-2 py-0.5 rounded bg-white border border-emerald-300 font-mono font-bold text-[#0F2933] select-all"
                      >
                        {issuedTempPassword.tempPassword}
                      </code>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(issuedTempPassword.tempPassword);
                        onToast("success", t("تم نسخ كلمة المرور المؤقتة", "Temporary password copied"));
                      }}
                      className={`${BTN_TEAL} !py-1.5 !px-3 text-xs`}
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{t("نسخ كلمة المرور", "Copy Password")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIssuedTempPassword(null)}
                      className="text-xs font-semibold text-emerald-800 hover:underline cursor-pointer"
                    >
                      {t("إغلاق", "Dismiss")}
                    </button>
                  </div>
                </div>
              )}

              {passwordResetRequests.filter((r) => r.status === "PENDING").length === 0 ? (
                <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200/70 rounded-lg px-3.5 py-2.5">
                  {t(
                    "لا توجد طلبات إعادة تعيين كلمة مرور معلقة حالياً.",
                    "No pending staff password reset requests at the moment."
                  )}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {passwordResetRequests
                    .filter((r) => r.status === "PENDING")
                    .map((reqItem) => {
                      const busy = resetReqActionId === reqItem.id;
                      return (
                        <div
                          key={reqItem.id}
                          className="p-3 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="text-xs font-bold text-[#0F2933] flex flex-wrap items-center gap-2">
                              <span>{reqItem.userName}</span>
                              <span className="font-mono text-slate-500 font-normal" dir="ltr">
                                {reqItem.userEmail}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2">
                              <span>
                                {reqItem.userRoles.map((r) => localizeRole(r, lang)).join(" · ") || t("موظف", "Staff")}
                              </span>
                              <span>·</span>
                              <span className="font-mono tabular-nums" dir="ltr">
                                {formatDateTime(reqItem.createdAt, lang)}
                              </span>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleIssueTempPassword(reqItem)}
                              className={`${BTN_PRIMARY} !py-1.5 !px-3 text-xs`}
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              <span>
                                {busy
                                  ? t("جارٍ التعيين...", "Issuing...")
                                  : t("تعيين كلمة مرور مؤقتة", "Set Temporary Password")}
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDismissResetRequest(reqItem)}
                              className={`${BTN_SECONDARY} !py-1.5 !px-3 text-xs`}
                            >
                              {t("تجاهل", "Dismiss")}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {/* Search toolbar */}
            <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                <input
                  className={`${INPUT_CLS} ps-9 !py-1.5 text-xs`}
                  placeholder={t(
                    "بحث بالاسم، البريد، الجوال، الدور، أو دولة المندوب...",
                    "Search by name, email, phone, role, or delegate country..."
                  )}
                  value={empSearch}
                  onChange={(e) => setEmpSearch(e.target.value)}
                />
              </div>
              <div className="text-xs text-slate-500 font-mono tabular-nums">
                {t(`عرض ${filteredEmployees.length} من ${employees.length}`, `Showing ${filteredEmployees.length} of ${employees.length}`)}
              </div>
            </div>

            {loading && employees.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">{t("جارٍ التحميل...", "Loading...")}</div>
            ) : filteredEmployees.length === 0 ? (
              <div className="p-6">
                <EmptyState message={t("لا يوجد موظفون مطابقون لبحثك", "No matching staff members")} />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="text-start font-semibold px-4 py-3">{t("الموظف", "Employee")}</th>
                      <th className="text-start font-semibold px-4 py-3">{t("الدور والنطاق", "Role & Scope")}</th>
                      <th className="text-start font-semibold px-4 py-3">{t("الحالة", "Status")}</th>
                      <th className="text-start font-semibold px-4 py-3">{t("آخر دخول", "Last Login")}</th>
                      <th className="text-start font-semibold px-4 py-3">{t("الإجراءات", "Actions")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredEmployees.map((emp) => {
                      const overrideCount =
                        (emp.permissionOverrides?.granted?.length || 0) +
                        (emp.permissionOverrides?.revoked?.length || 0);
                      const lockedCount = emp.lockedSections?.length || 0;
                      const maskCount =
                        Number(Boolean(emp.fieldMasking?.hideFinancialAmounts)) +
                        Number(Boolean(emp.fieldMasking?.hideClientPhones)) +
                        Number(Boolean(emp.fieldMasking?.hideSponsorDetails));

                      return (
                        <tr key={emp.id} data-focus-target={`employee:${emp.id}`} data-entity-id={emp.id} data-wasit-entity-id={emp.id} className="hover:bg-slate-50/60 align-top">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-[#0F2933] flex items-center gap-1.5">
                              <span>{emp.fullName}</span>
                              {emp.isOfficeOwner && (
                                <Crown className="w-3.5 h-3.5 text-[#C9A227] shrink-0" />
                              )}
                            </div>
                            <div className="mt-0.5 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-500">
                              <span className="font-mono" dir="ltr">
                                {emp.email}
                              </span>
                              {emp.phone && (
                                <span className="font-mono tabular-nums text-slate-500" dir="ltr">
                                  {emp.phone}
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="px-4 py-3 text-xs">
                            {emp.isOfficeOwner ? (
                              <div className="space-y-1">
                                <div className="font-bold text-[#C9A227] flex items-center gap-1">
                                  <Lock className="w-3 h-3" />
                                  <span>{t("مالك المكتب — حساب محمي", "Office Owner — Protected")}</span>
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {t(
                                    "غير قابل للتعديل أو التعليق · صلاحيات سيادية حصرية",
                                    "Non-editable & non-suspendable · Sovereign access"
                                  )}
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-1">
                                <div className="font-semibold text-[#0F2933]">
                                  {emp.roles.map((r) => localizeRole(r, lang)).join(" · ") || "—"}
                                </div>
                                {emp.delegateCountry && (
                                  <div className="text-[11px] text-[#0F766E] font-semibold flex items-center gap-1">
                                    <Globe2 className="w-3 h-3 shrink-0" />
                                    <span>
                                      {emp.delegateCountry}
                                      {emp.countryScopedAccess
                                        ? ` · ${t("عرض مقيد بالدولة", "Country-scoped")}`
                                        : ""}
                                    </span>
                                  </div>
                                )}
                                {(overrideCount > 0 || lockedCount > 0 || maskCount > 0) && (
                                  <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-2">
                                    {overrideCount > 0 && (
                                      <span>
                                        {t(`${overrideCount} تخصيص صلاحية`, `${overrideCount} overrides`)}
                                      </span>
                                    )}
                                    {lockedCount > 0 && (
                                      <span className="text-rose-700">
                                        {t(`${lockedCount} قسم مقفل`, `${lockedCount} locked`)}
                                      </span>
                                    )}
                                    {maskCount > 0 && (
                                      <span className="text-[#C9A227]">
                                        {t(`${maskCount} إخفاء حقول`, `${maskCount} masked`)}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </td>

                          <td className="px-4 py-3">
                            <StatusText status={emp.status} />
                          </td>

                          <td className="px-4 py-3 text-xs text-slate-500">
                            <span className="font-mono tabular-nums inline-block" dir="ltr">
                              {formatDateTime(emp.lastLoginAt, lang)}
                            </span>
                          </td>

                          <td className="px-4 py-3">
                            {emp.isOfficeOwner ? (
                              <div className="inline-flex items-center gap-1 text-xs font-semibold text-slate-400">
                                <Lock className="w-3.5 h-3.5 text-[#C9A227]" />
                                <span>{t("حساب محمي", "Protected")}</span>
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                                {canEditEmployeeGovernance(emp) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setStaffModalMode("edit");
                                      setStaffModalTarget(emp);
                                      setStaffModalOpen(true);
                                    }}
                                    className="text-[#0F766E] font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                    <span>{t("تعديل الصلاحيات", "Edit & Perms")}</span>
                                  </button>
                                )}

                                {(currentUser.isOfficeOwner || canAssignRoles) && (
                                  <button
                                    type="button"
                                    onClick={() => openEmployeePreview(emp)}
                                    className="text-[#0F2933] font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                  >
                                    <Eye className="w-3.5 h-3.5 text-slate-500" />
                                    <span>{t("معاينة", "Preview")}</span>
                                  </button>
                                )}

                                {(currentUser.isOfficeOwner ||
                                  perms.has("logs:profile_360:view") ||
                                  perms.has("logs:employee_tasks:view")) && (
                                  <button
                                    type="button"
                                    onClick={() => setEmpAuditTarget(emp)}
                                    className="text-[#0F766E] font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                  >
                                    <Activity className="w-3.5 h-3.5" />
                                    <span>{t("السجل والأداء", "Audit & KPIs")}</span>
                                  </button>
                                )}

                                {canSuspendEmployee(emp) && emp.status === "ACTIVE" && (
                                  <button
                                    type="button"
                                    onClick={() => setSuspendTarget(emp)}
                                    className="text-rose-700 font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                  >
                                    <Ban className="w-3.5 h-3.5" />
                                    <span>{t("تعليق", "Suspend")}</span>
                                  </button>
                                )}

                                {canSuspendEmployee(emp) && emp.status === "SUSPENDED" && (
                                  <button
                                    type="button"
                                    onClick={() => void handleReactivate(emp)}
                                    className="text-emerald-700 font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>{t("إعادة تنشيط", "Reactivate")}</span>
                                  </button>
                                )}

                                {currentUser.isOfficeOwner && !emp.isOfficeOwner && (
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTarget(emp)}
                                    className="text-rose-700 font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>{t("حذف", "Delete")}</span>
                                  </button>
                                )}

                                {canManageInvites && emp.status === "PENDING_ACTIVATION" && (
                                  <>
                                    {emp.activeInvitationUrl && (
                                      <button
                                        type="button"
                                        onClick={() => copyText(emp.activeInvitationUrl!)}
                                        className="text-[#0F766E] font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                      >
                                        <Copy className="w-3.5 h-3.5" />
                                        <span>{t("نسخ الدعوة", "Copy Link")}</span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => void handleInvitationAction(emp, "REISSUE")}
                                      className="text-[#0F2933] font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                    >
                                      <RefreshCw className="w-3.5 h-3.5" />
                                      <span>{t("إعادة إرسال", "Resend")}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleInvitationAction(emp, "REVOKE")}
                                      className="text-rose-700 font-semibold hover:underline cursor-pointer whitespace-nowrap"
                                    >
                                      {t("إبطال", "Revoke")}
                                    </button>
                                  </>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: ROLES HIERARCHY & UNIFIED PERMISSIONS MATRIX               */}
      {/* ================================================================= */}
      {tab === "roles" && (
        <div className="space-y-5">
          {/* Unified Governance Summary Alert */}
          <InlineAlert tone="info">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs leading-relaxed">
                {t(
                  `الهيكل الموحد المعتمد: مالك المكتب (صفة سيادية مستقلة بـ ${roleCounts.sovereignPermissionsCount} صلاحيات سيادية حصرية) + ${roleCounts.totalRoles} أدوار (${roleCounts.canonicalRolesCount} أدوار تشغيلية أساسية + ${roleCounts.customRolesCount} أدوار مخصصة) بإجمالي ${roleCounts.totalPermissions} صلاحية (${roleCounts.operationalPermissionsCount} تشغيلية + ${roleCounts.foundationPermissionsCount} تأسيسية).`,
                  `Unified Governance: Office Owner (${roleCounts.sovereignPermissionsCount} exclusive sovereign perms) + ${roleCounts.totalRoles} roles (${roleCounts.canonicalRolesCount} core + ${roleCounts.customRolesCount} custom) across ${roleCounts.totalPermissions} total permissions (${roleCounts.operationalPermissionsCount} operational + ${roleCounts.foundationPermissionsCount} foundation).`
                )}
              </div>
              {canManageCustomRoles && (
                <button
                  type="button"
                  onClick={() => setCreateRoleModalOpen(true)}
                  className={`${BTN_TEAL} !py-1.5 !px-3 text-xs`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t("إنشاء دور مخصص", "Create Custom Role")}</span>
                </button>
              )}
            </div>
          </InlineAlert>

          {/* 3-Tier Role Hierarchy Separation */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex items-center gap-2 text-xs font-bold text-[#0F2933] mb-1.5">
                <Crown className="w-4 h-4 text-[#C9A227]" />
                <span>{t("1. مالك المكتب (سيادي)", "1. Office Owner (Sovereign)")}</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {t(
                  "ينفرد بالصلاحيات السيادية (تجميد النظام، حماية الحساب، حذف حسابات الموظفين) وله السلطة الكاملة لتفعيل أو تعطيل أي صلاحية لمدير المكتب أو المشرف أو أي موظف.",
                  "Exclusively holds sovereign actions (system freeze, owner protection, staff credential deletion) and full authority over all roles."
                )}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex items-center gap-2 text-xs font-bold text-[#0F2933] mb-1.5">
                <ShieldCheck className="w-4 h-4 text-[#0F766E]" />
                <span>{t("2. مدير المكتب / المدير العام", "2. Office Manager (GM)")}</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {t(
                  "يمتلك جميع الصلاحيات التشغيلية ويمكنه منح أو سحب أي صلاحية غير سيادية للموظفين، إقفال الأقسام، وإخفاء التفاصيل الحساسة، دون المساس بحساب المالك أو الإجراءات السيادية.",
                  "Holds all operational permissions and can grant/revoke non-sovereign permissions, lock sections, or mask fields for staff without sovereign powers."
                )}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex items-center gap-2 text-xs font-bold text-[#0F2933] mb-1.5">
                <ShieldAlert className="w-4 h-4 text-slate-600" />
                <span>{t("3. المشرف والأدوار التشغيلية والمخصصة", "3. Supervisor, Operational & Custom")}</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {t(
                  "يبدأ المشرف بحزمة صلاحيات تشغيلية محددة (أقل من المالك ومدير المكتب) قابلة للتوسيع أو التقييد في أي وقت، مع دعم إنشاء أدوار مخصصة غير محدودة.",
                  "Supervisor starts with a scoped operational subset expandable or restrictable anytime, alongside unlimited custom roles."
                )}
              </p>
            </div>
          </div>

          {/* Roles Matrix Cards (Compact by default + Windows 11 Glassmorphism Hover Preview & Click-to-Pin) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {roles.map((role) => {
              const editable = canEditSpecificRole(role);
              const assignedCount = employees.filter((e) => e.roleIds.includes(role.id)).length;
              const isPinned = pinnedRoleId === role.id;
              const isOpen = isPinned || hoveredRoleId === role.id;
              const groupedPerms = groupPermissionsArabic(role.permissionCodes);

              return (
                <div
                  key={role.id}
                  onMouseEnter={() => setHoveredRoleId(role.id)}
                  onMouseLeave={() => setHoveredRoleId((prev) => (prev === role.id ? null : prev))}
                  onClick={() => setPinnedRoleId((prev) => (prev === role.id ? null : role.id))}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setPinnedRoleId((prev) => (prev === role.id ? null : role.id));
                    }
                  }}
                  aria-expanded={isOpen}
                  className={`relative bg-white border rounded-xl p-4 sm:p-5 flex flex-col justify-between transition-all duration-200 cursor-pointer select-none ${
                    isPinned
                      ? "border-[#0F766E] ring-2 ring-[#0F766E]/20 shadow-md z-20"
                      : isOpen
                        ? "border-slate-300 shadow-sm z-20"
                        : "border-slate-200 hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-bold text-[#0F2933] flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-[#0F766E] shrink-0" />
                        <span className="truncate">
                          {lang === "ar" ? role.displayNameAr : localizeRole(role.name, "en")}
                        </span>
                        {isPinned && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-50 text-[#0F766E] border border-[#0F766E]/30 shrink-0">
                            <Pin className="w-2.5 h-2.5" />
                            <span>{t("مثبّت", "Pinned")}</span>
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-semibold text-slate-500 mt-0.5 flex items-center gap-2">
                        <span className={role.isCustom ? "text-[#0F766E]" : role.name === "General Manager" ? "text-[#C9A227]" : "text-slate-500"}>
                          {role.isCustom
                            ? t("دور مخصص", "Custom Role")
                            : role.name === "General Manager"
                              ? t("مستوى مدير المكتب (مقعد واحد)", "Office Manager Tier (Single Seat)")
                              : role.name === "Supervisor"
                                ? t("مستوى المشرف", "Supervisor Tier")
                                : t("دور تشغيلي أساسي", "Core Operational Role")}
                        </span>
                        <span>·</span>
                        <span className="font-mono tabular-nums">
                          {assignedCount} {t("موظف", "staff")}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1.5 line-clamp-2">
                        {lang === "ar" ? role.descriptionAr : role.descriptionEn}
                      </p>
                    </div>

                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-full bg-slate-100 text-[#0F2933] tabular-nums">
                        {role.permissionCodes.length} {t("صلاحية", "perms")}
                      </span>
                      {editable && (
                        <div className="flex flex-col items-end gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openRoleEditor(role);
                            }}
                            className="text-xs font-semibold text-[#0F766E] hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>{t("تعديل الصلاحيات", "Edit Perms")}</span>
                          </button>
                          {!role.isCustom && role.name in ROLE_DEFAULT_PERMISSIONS && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleResetRoleDefaults(role);
                              }}
                              className="text-[11px] font-semibold text-[#64748B] hover:text-[#0F766E] hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span>{t("استعادة الصلاحيات الافتراضية للتخصص", "Reset Role Defaults")}</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Windows 11 Glassmorphism Hover / Pinned Permissions Panel */}
                  {isOpen && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="win11-glass-popover mt-3 p-3.5 space-y-2.5 cursor-default"
                    >
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/70">
                        <span className="text-[11px] font-bold text-[#0F2933]">
                          {t("الصلاحيات الممنوحة (بالعربية)", "Granted Permissions")}
                        </span>
                        <button
                          type="button"
                          onClick={() => setPinnedRoleId(isPinned ? null : role.id)}
                          className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full transition-colors cursor-pointer ${
                            isPinned
                              ? "bg-[#0F766E] text-white"
                              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                          }`}
                        >
                          <Pin className="w-3 h-3" />
                          <span>{isPinned ? t("إلغاء التثبيت", "Unpin") : t("تثبيت العرض", "Pin")}</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-60 overflow-y-auto pe-1">
                        {groupedPerms.map((grp) => (
                          <div
                            key={grp.groupAr}
                            className="rounded-xl bg-white/65 border border-slate-200/70 p-2.5 space-y-1.5"
                          >
                            <div className="text-[11px] font-bold text-[#0F766E]">
                              {grp.groupAr}
                            </div>
                            <ul className="space-y-1">
                              {grp.labels.map((lbl) => (
                                <li
                                  key={lbl}
                                  className="text-[11px] text-slate-700 flex items-center gap-1.5"
                                >
                                  <span className="w-1.5 h-1.5 rounded-full bg-[#0F2933]/40 shrink-0" />
                                  <span>{lbl}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Unified Permission Catalog */}
          {permissions.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <h3 className="text-sm font-bold text-[#0F2933]">
                  {t(
                    `دليل الصلاحيات المعتمد (${roleCounts.totalPermissions || permissions.length} صلاحية)`,
                    `Unified Permission Catalog (${roleCounts.totalPermissions || permissions.length} Permissions)`
                  )}
                </h3>
                <div className="text-xs font-mono text-slate-500 tabular-nums">
                  {t(
                    `${roleCounts.sovereignPermissionsCount} سيادية · ${roleCounts.foundationPermissionsCount - roleCounts.sovereignPermissionsCount} تأسيسية عامة · ${roleCounts.operationalPermissionsCount} تشغيلية`,
                    `${roleCounts.sovereignPermissionsCount} sovereign · ${roleCounts.foundationPermissionsCount - roleCounts.sovereignPermissionsCount} foundation · ${roleCounts.operationalPermissionsCount} operational`
                  )}
                </div>
              </div>

              {/* Sovereign Permissions */}
              <div>
                <div className="text-xs font-bold text-[#C9A227] flex items-center gap-1.5 mb-2">
                  <Crown className="w-3.5 h-3.5" />
                  <span>
                    {t(
                      `الصلاحيات السيادية الحصرية لمالك المكتب (${sovereignCatalog.length})`,
                      `Exclusive Office Owner Sovereign Permissions (${sovereignCatalog.length})`
                    )}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  {sovereignCatalog.map((p) => (
                    <div
                      key={p.code}
                      className="border border-amber-200/80 rounded-lg px-3 py-2 bg-amber-50/40"
                    >
                      <div className="font-bold text-[#0F2933] flex items-center justify-between gap-2">
                        <span>{lang === "ar" ? getArabicPermissionLabel(p.code) : p.displayNameEn}</span>
                        <Lock className="w-3 h-3 text-[#C9A227] shrink-0" />
                      </div>
                      <div className="text-slate-600 mt-0.5 text-[11px]">
                        {lang === "ar" ? p.displayNameAr : p.displayNameEn}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Foundation Non-Sovereign Permissions */}
              <div>
                <div className="text-xs font-bold text-[#0F2933] mb-2">
                  {t(
                    `الصلاحيات التأسيسية العامة (${foundationNonSovCatalog.length})`,
                    `General Foundation Permissions (${foundationNonSovCatalog.length})`
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  {foundationNonSovCatalog.map((p) => (
                    <div key={p.code} className="border border-slate-200/80 rounded-lg px-3 py-2 bg-slate-50/50">
                      <div className="font-bold text-[#0F2933]">
                        {lang === "ar" ? getArabicPermissionLabel(p.code) : p.displayNameEn}
                      </div>
                      <div className="text-slate-600 mt-0.5 text-[11px]">
                        {lang === "ar" ? p.displayNameAr : p.displayNameEn}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Operational Permissions */}
              <div>
                <div className="text-xs font-bold text-[#0F766E] mb-2">
                  {t(
                    `الصلاحيات التشغيلية (${operationalCatalog.length})`,
                    `Operational Permissions (${operationalCatalog.length})`
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                  {operationalCatalog.map((p) => (
                    <div key={p.code} className="border border-slate-100 rounded-lg px-3 py-2 bg-slate-50/50">
                      <div className="font-bold text-[#0F2933]">
                        {lang === "ar" ? getArabicPermissionLabel(p.code) : p.displayNameEn}
                      </div>
                      <div className="text-slate-600 mt-0.5 text-[11px]">
                        {lang === "ar" ? p.displayNameAr : p.displayNameEn}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "central" && (currentUser.isOfficeOwner || currentUser.permissions?.includes("office:central_logs:view")) && (
        <CentralActivityHubTab onNavigate={onNavigate} />
      )}

      {tab === "dailyReports" &&
        (currentUser.isOfficeOwner ||
          isOfficeManager ||
          perms.has("office:manage") ||
          perms.has("reports:view")) && <OfficeDailyReportsTab onToast={onToast} />}

      {/* ================================================================= */}
      {/* TAB 4: IMMUTABLE AUDIT LOG + FILTERS + CSV/PDF EXPORT             */}
      {/* ================================================================= */}
      {tab === "audit" && (
        <div className="space-y-4">
          <InlineAlert tone="info">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>
                {t(
                  "سجل التدقيق محمي وغير قابل للتعديل أو الحذف (Immutable). يُسجل تلقائياً كل تعديل في الصلاحيات والأدوار والتعليق وتجميد النظام.",
                  "Immutable append-only audit log (no edit or delete). Automatically captures all role/permission diffs, suspensions, and sovereign actions."
                )}
              </span>
              <span className="font-mono font-semibold tabular-nums text-[#0F2933]">
                {t(`المطابق: ${auditTotalMatching} من ${auditTotalLogs}`, `Matched: ${auditTotalMatching} / ${auditTotalLogs}`)}
              </span>
            </div>
          </InlineAlert>

          {/* Filter & Export Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#0F2933] flex items-center gap-1.5">
                <Filter className="w-3.5 h-3.5 text-[#0F766E]" />
                <span>{t("تصفية وتصدير سجل التدقيق", "Filter & Export Audit Log")}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {hasActiveAuditFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuditFilterQ("");
                      setAuditFilterActor("");
                      setAuditFilterAction("");
                      setAuditFilterFrom("");
                      setAuditFilterTo("");
                    }}
                    className={`${BTN_SECONDARY} !py-1.5 !px-3 text-xs`}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{t("إعادة تعيين", "Reset")}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={auditLogs.length === 0}
                  onClick={() => setShowAuditPrintModal(true)}
                  className={`${BTN_PRIMARY} !py-1.5 !px-3 text-xs`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{t("تصدير PDF / طباعة", "Export PDF / Print")}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                <input
                  className={`${INPUT_CLS} ps-8 !py-1.5 text-xs`}
                  placeholder={t("بحث بالرقم أو الكيان أو المنفذ...", "Search ID, entity, actor...")}
                  value={auditFilterQ}
                  onChange={(e) => setAuditFilterQ(e.target.value)}
                />
              </div>

              <select
                className={`${INPUT_CLS} !py-1.5 text-xs`}
                value={auditFilterActor}
                onChange={(e) => setAuditFilterActor(e.target.value)}
              >
                <option value="">{t("جميع المنفّذين", "All Actors")}</option>
                {auditActors.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>

              <select
                className={`${INPUT_CLS} !py-1.5 text-xs`}
                value={auditFilterAction}
                onChange={(e) => setAuditFilterAction(e.target.value)}
              >
                <option value="">{t("جميع العمليات", "All Actions")}</option>
                {auditActions.map((act) => (
                  <option key={act} value={act}>
                    {localizeAuditAction(act, lang)}
                  </option>
                ))}
              </select>

              <LatinDateInput
                className="!py-1.5 text-xs"
                value={auditFilterFrom}
                onChange={setAuditFilterFrom}
              />

              <LatinDateInput
                className="!py-1.5 text-xs"
                value={auditFilterTo}
                onChange={setAuditFilterTo}
              />
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {auditLoading && auditLogs.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">{t("جارٍ التحميل...", "Loading...")}</div>
            ) : auditLogs.length === 0 ? (
              <div className="p-6">
                <EmptyState message={t("لا توجد قيود تدقيق مطابقة للتصفية الحالية", "No audit records match current filters")} />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="text-start font-semibold px-4 py-2.5">#</th>
                      <th className="text-start font-semibold px-4 py-2.5">{t("العملية والتفاصيل", "Action & Diff")}</th>
                      <th className="text-start font-semibold px-4 py-2.5">{t("المنفّذ", "Actor")}</th>
                      <th className="text-start font-semibold px-4 py-2.5">{t("الكيان", "Entity")}</th>
                      <th className="text-start font-semibold px-4 py-2.5">{t("التوقيت", "Timestamp")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditLogs.map((log) => {
                      const addedPerms = Array.isArray(log.newValues?.addedPermissions)
                        ? (log.newValues?.addedPermissions as string[])
                        : [];
                      const removedPerms = Array.isArray(log.newValues?.removedPermissions)
                        ? (log.newValues?.removedPermissions as string[])
                        : [];
                      const reasonText =
                        typeof log.newValues?.reason === "string" ? log.newValues.reason : null;

                      return (
                        <tr key={log.id} className="hover:bg-slate-50/70 align-top">
                          <td className="px-4 py-2.5 font-mono text-slate-400 tabular-nums" dir="ltr">
                            {log.sequenceNumber}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-[#0F2933]">
                              {localizeAuditAction(log.action, lang)}
                            </div>
                            {(addedPerms.length > 0 || removedPerms.length > 0) && (
                              <div className="mt-1 space-y-0.5 text-[11px] font-mono" dir="ltr">
                                {addedPerms.length > 0 && (
                                  <div className="text-emerald-700">+ {addedPerms.join(", ")}</div>
                                )}
                                {removedPerms.length > 0 && (
                                  <div className="text-rose-700">− {removedPerms.join(", ")}</div>
                                )}
                              </div>
                            )}
                            {reasonText && (
                              <div className="mt-0.5 text-[11px] text-slate-500">{reasonText}</div>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-slate-700 font-medium">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>{log.actorName}</span>
                              {log.actorDeleted && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200">
                                  {t("حساب محذوف", "Deleted Account")}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-slate-600">
                            <span>{localizeAuditEntity(log.entityName, lang)}</span>{" "}
                            <span
                              dir="ltr"
                              className="inline-block text-slate-400 font-mono text-[11px] tabular-nums"
                            >
                              ({log.entityId.slice(0, 8)})
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-slate-500">
                            <span className="font-mono tabular-nums inline-block" dir="ltr">
                              {formatDateTime(log.createdAt, lang)}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODALS                                                            */}
      {/* ================================================================= */}

      {/* Enhanced Add / Edit Staff Modal */}
      <OfficeStaffModal
        open={staffModalOpen}
        mode={staffModalMode}
        targetEmployee={staffModalTarget}
        employees={employees}
        roles={roles}
        permissions={permissions}
        delegateCountries={delegateCountries}
        currentUser={currentUser}
        onClose={() => setStaffModalOpen(false)}
        onRoleCreated={(payload) => {
          setRoles(payload.roles);
          setPermissions(payload.permissions);
          if (payload.counts) setRoleCounts(payload.counts);
        }}
        onCountryCreated={(countries) => {
          setDelegateCountries(countries);
        }}
        onSaved={(result) => {
          setStaffModalOpen(false);
          if (result.activationUrl) setCreatedInviteUrl(result.activationUrl);
          void loadAll();
        }}
        onOpenPreview={(draft) => setPreviewDraft(draft)}
        onToast={onToast}
      />

      {/* Employee Permission & Sidebar Preview Modal */}
      <OfficePermissionPreviewModal
        open={Boolean(previewDraft)}
        onClose={() => setPreviewDraft(null)}
        draft={previewDraft}
        permissionCatalog={permissions}
      />

      {/* Suspension Confirmation Modal (Never window.confirm!) */}
      <ConfirmDialog
        open={Boolean(suspendTarget)}
        onClose={() => setSuspendTarget(null)}
        onConfirm={handleConfirmSuspend}
        loading={suspending}
        tone="danger"
        title={t("تأكيد تعليق حساب الموظف", "Confirm Staff Suspension")}
        message={
          suspendTarget
            ? t(
                `هل أنت متأكد من تعليق حساب الموظف (${suspendTarget.fullName})؟ سيتم إلغاء جميع جلساته النشطة فوراً ومنعه من الدخول، وتوثيق الإجراء في سجل التدقيق غير القابل للتعديل.`,
                `Suspend "${suspendTarget.fullName}"? All active sessions will be revoked immediately and logged to the immutable audit trail.`
              )
            : ""
        }
        confirmLabel={t("تأكيد التعليق وإلغاء الجلسات", "Confirm Suspend & Revoke")}
      />

      {/* System Freeze Confirmation Modal (Owner Sovereign) */}
      <Modal
        open={freezeModalOpen}
        onClose={() => setFreezeModalOpen(false)}
        title={
          office?.settings.systemFrozen
            ? t("إلغاء تجميد النظام", "Lift Emergency System Freeze")
            : t("تأكيد تجميد النظام مؤقتاً", "Confirm Emergency System Freeze")
        }
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <InlineAlert tone={office?.settings.systemFrozen ? "info" : "danger"}>
            {office?.settings.systemFrozen
              ? t(
                  "سيؤدي إلغاء التجميد إلى السماح للموظفين النشطين بتسجيل الدخول واستئناف العمل بشكل طبيعي.",
                  "Lifting the freeze allows active staff to sign back in and resume operations."
                )
              : t(
                  "تجميد النظام إجراء سيادي يؤدي فوراً إلى إنهاء جميع جلسات الموظفين النشطة مع إبقاء حساب مالك المكتب متصلاً فقط.",
                  "Freezing the system immediately terminates all non-owner sessions while keeping only the Office Owner signed in."
                )}
          </InlineAlert>
          {!office?.settings.systemFrozen && (
            <Field label={t("سبب التجميد (يُوثَّق في سجل التدقيق)", "Freeze Reason (Logged to Audit)")}>
              <input
                className={INPUT_CLS}
                placeholder={t("مثال: مراجعة أمنية أو جرد طارئ", "e.g. Security audit or maintenance")}
                value={freezeReason}
                onChange={(e) => setFreezeReason(e.target.value)}
              />
            </Field>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setFreezeModalOpen(false)} className={BTN_SECONDARY}>
              {t("إلغاء", "Cancel")}
            </button>
            <button
              type="button"
              disabled={freezeProcessing}
              onClick={() => void handleSystemFreezeSubmit()}
              className={office?.settings.systemFrozen ? BTN_TEAL : BTN_DANGER}
            >
              {freezeProcessing
                ? t("جارٍ التنفيذ...", "Processing...")
                : office?.settings.systemFrozen
                  ? t("تأكيد إلغاء التجميد", "Confirm Unfreeze")
                  : t("تأكيد تجميد النظام", "Confirm System Freeze")}
            </button>
          </div>
        </div>
      </Modal>

      {/* Safe Credential-Only Employee Deletion Confirmation (Owner Only) */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t("حذف حساب الموظف (حذف آمن)", "Delete Employee Account (Safe)")}
        message={
          deleteTarget
            ? `${t(
                "سيتم حذف صلاحية الدخول والبريد وكلمة المرور نهائياً مع الاحتفاظ بكامل المعاملات والسجلات السابقة للموظف.",
                "Login access, email, and password will be permanently deleted while preserving all historical transactions and records."
              )} (${deleteTarget.fullName})`
            : ""
        }
        confirmLabel={deletingEmp ? t("جارٍ الحذف...", "Deleting...") : t("تأكيد الحذف الآمن", "Confirm Safe Delete")}
        cancelLabel={t("إلغاء", "Cancel")}
        tone="danger"
        loading={deletingEmp}
        onConfirm={() => void handleConfirmDeleteEmployee()}
        onClose={() => setDeleteTarget(null)}
      />

      {/* Employee 360° Activity Log & Task Performance Modal */}
      <Modal
        open={Boolean(empAuditTarget)}
        onClose={() => setEmpAuditTarget(null)}
        title={
          empAuditTarget
            ? `${t("سجل وتقييم أداء الموظف", "Employee Audit & Performance")} — ${empAuditTarget.fullName}`
            : ""
        }
        maxWidth="max-w-4xl"
      >
        {empAuditTarget && (
          <div className="space-y-5">
            {(currentUser.isOfficeOwner || perms.has("logs:employee_tasks:view")) && (
              <EmployeeLifecycleAuditPanel
                employeeId={empAuditTarget.id}
                onNavigate={(sec, flt) => {
                  setEmpAuditTarget(null);
                  onNavigate?.(sec, flt);
                }}
              />
            )}
            <div className="border-t border-slate-200 pt-4">
              <h4 className="text-xs font-black text-slate-800 mb-2">
                {t("السجل الشامل (360°) للحركات", "360° Activity Log")}
              </h4>
              <EntityActivityLogPanel
                entityType={empAuditTarget.isOfficeOwner ? "manager" : "employee"}
                entityId={empAuditTarget.id}
                entityName={empAuditTarget.fullName}
                mode="360"
                canAddNote={currentUser.isOfficeOwner}
                onToast={onToast}
              />
            </div>
          </div>
        )}
      </Modal>

      {/* Role Permission Editor Modal */}
      <Modal
        open={Boolean(editingRole)}
        onClose={() => setEditingRole(null)}
        title={
          editingRole
            ? t(
                `تعديل صلاحيات الدور: ${editingRole.displayNameAr}`,
                `Edit Role Permissions: ${editingRole.name}`
              )
            : ""
        }
        subtitle={t(
          "يمكن تفعيل أو تعطيل أي صلاحية غير سيادية، وسيتم إلغاء جلسات الموظفين المرتبطين بالدور فوراً.",
          "Toggle any non-sovereign permission; affected users' active sessions are revoked immediately."
        )}
        maxWidth="max-w-2xl"
      >
        {editingRole && (
          <div className="space-y-4">
            <Field label={t("وصف الدور", "Role Description")}>
              <input
                className={INPUT_CLS}
                value={editingRoleDescAr}
                onChange={(e) => setEditingRoleDescAr(e.target.value)}
              />
            </Field>

            <div>
              <div className="text-xs font-bold text-[#0F2933] mb-2">
                {t(
                  "الصلاحيات التشغيلية والتأسيسية (الصلاحيات السيادية محمية للمالك حصراً):",
                  "Operational & Foundation Permissions (Sovereign perms locked to Owner):"
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-64 overflow-y-auto pe-1">
                {nonSovereignCatalog.map((perm) => {
                  const checked = editingRolePerms.includes(perm.code);
                  const allowed = currentUser.isOfficeOwner || perms.has(perm.code);
                  return (
                    <label
                      key={perm.code}
                      className={`flex items-start gap-2 border rounded-lg px-2.5 py-2 text-xs ${
                        checked
                          ? "border-[#0F766E] bg-[#F0FDFA]"
                          : "border-slate-200 bg-white"
                      } ${!checked && !allowed ? "opacity-45 cursor-not-allowed" : "cursor-pointer"}`}
                    >
                      <input
                        type="checkbox"
                        disabled={!checked && !allowed}
                        checked={checked}
                        onChange={() =>
                          setEditingRolePerms((prev) =>
                            checked ? prev.filter((p) => p !== perm.code) : [...prev, perm.code]
                          )
                        }
                        className="mt-0.5 accent-[#0F766E]"
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-[#0F2933] leading-snug">
                          {getPermissionLabel(perm.code, lang)}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            {(roleEditDiff.added.length > 0 || roleEditDiff.removed.length > 0) && (
              <div className="border border-slate-200 rounded-xl p-3 bg-slate-50 text-xs space-y-1.5">
                <div className="font-bold text-[#0F2933]">
                  {t("معاينة الفروقات قبل الحفظ:", "Permission Diff Preview:")}
                </div>
                {roleEditDiff.added.length > 0 && (
                  <div className="text-emerald-700">
                    <strong>+ {t("ستُضاف:", "Added:")}</strong>{" "}
                    {roleEditDiff.added
                      .map((c) => getPermissionLabel(c, lang))
                      .join(" · ")}
                  </div>
                )}
                {roleEditDiff.removed.length > 0 && (
                  <div className="text-rose-700">
                    <strong>− {t("ستُسحب:", "Removed:")}</strong>{" "}
                    {roleEditDiff.removed
                      .map((c) => getPermissionLabel(c, lang))
                      .join(" · ")}
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingRole(null)} className={BTN_SECONDARY}>
                {t("إلغاء", "Cancel")}
              </button>
              <button
                type="button"
                disabled={savingRolePerms}
                onClick={() => void handleSaveRolePermissions()}
                className={BTN_DANGER}
              >
                {savingRolePerms
                  ? t("جارٍ الحفظ...", "Saving...")
                  : t("حفظ الصلاحيات وإلغاء الجلسات", "Save & Revoke Sessions")}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Create Custom Role Modal (from Roles Tab) */}
      <Modal
        open={createRoleModalOpen}
        onClose={() => setCreateRoleModalOpen(false)}
        title={t("إنشاء دور وظيفي مخصص جديد", "Create Custom Operational Role")}
        subtitle={t(
          "أضف دوراً جديداً مثل (مراقب نظام، محاسب خارجي، منسق فلبين) بصلاحيات افتراضية قابلة للتعديل.",
          "Create a tailored role (e.g. System Auditor, External Accountant) with default non-sovereign permissions."
        )}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleCreateCustomRoleFromTab} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label={t("اسم الدور المخصص", "Custom Role Name")} required>
              <input
                required
                className={INPUT_CLS}
                placeholder={t("مثال: مراقب نظام / محاسب خارجي", "e.g. System Auditor")}
                value={newRoleNameAr}
                onChange={(e) => setNewRoleNameAr(e.target.value)}
              />
            </Field>
            <Field label={t("وصف مختصر", "Short Description")}>
              <input
                className={INPUT_CLS}
                placeholder={t("نطاق مهام الدور", "Role scope summary")}
                value={newRoleDescAr}
                onChange={(e) => setNewRoleDescAr(e.target.value)}
              />
            </Field>
          </div>

          <div>
            <div className="text-xs font-bold text-[#0F2933] mb-2">
              {t("الصلاحيات الافتراضية للدور *", "Default Role Permissions *")}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-60 overflow-y-auto pe-1">
              {nonSovereignCatalog.map((perm) => {
                const checked = newRolePerms.includes(perm.code);
                const allowed = currentUser.isOfficeOwner || perms.has(perm.code);
                return (
                  <label
                    key={perm.code}
                    className={`flex items-start gap-2 border rounded-lg px-2.5 py-2 text-xs ${
                      checked ? "border-[#0F766E] bg-[#F0FDFA]" : "border-slate-200 bg-white"
                    } ${!allowed ? "opacity-45 cursor-not-allowed" : "cursor-pointer"}`}
                  >
                    <input
                      type="checkbox"
                      disabled={!allowed}
                      checked={checked}
                      onChange={() =>
                        setNewRolePerms((prev) =>
                          checked ? prev.filter((p) => p !== perm.code) : [...prev, perm.code]
                        )
                      }
                      className="mt-0.5 accent-[#0F766E]"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-[#0F2933] leading-snug">
                        {getPermissionLabel(perm.code, lang)}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateRoleModalOpen(false)} className={BTN_SECONDARY}>
              {t("إلغاء", "Cancel")}
            </button>
            <button type="submit" disabled={creatingRole} className={BTN_TEAL}>
              {creatingRole ? t("جارٍ الإنشاء...", "Creating...") : t("حفظ الدور المخصص", "Save Custom Role")}
            </button>
          </div>
        </form>
      </Modal>

      {/* Audit Log PDF / Print Report Modal (Uses window.print(), NEVER window.open) */}
      <Modal
        open={showAuditPrintModal}
        onClose={() => setShowAuditPrintModal(false)}
        title={t("معاينة وطباعة تقرير سجل التدقيق (PDF)", "Audit Log Report Preview (Print / Save PDF)")}
        subtitle={t(
          "يمكنك اختيار «حفظ بتنسيق PDF» من نافذة الطباعة لحفظ نسخة رسمية معتمدة بشعار وختم المكتب.",
          "Choose 'Save as PDF' in the print dialog to export an official stamped report."
        )}
        maxWidth="max-w-4xl"
      >
        <div className="space-y-4">
          <div className="border border-slate-200 rounded-xl p-5 bg-white">
            {/* Report Header */}
            <div className="flex items-center justify-between gap-4 pb-4 mb-4 border-b border-slate-200">
              <div className="flex items-center gap-3">
                <img src={activeLogoSrc} alt="Logo" className="h-11 max-w-[110px] object-contain" />
                <div>
                  <div className="text-sm font-bold text-[#0F2933]">
                    {office?.nameAr || "وسيط التعاون للاستقدام"}
                  </div>
                  <div className="text-xs text-slate-500">
                    {t("تقرير سجل التدقيق غير القابل للتعديل", "Immutable Governance Audit Log Report")}
                  </div>
                </div>
              </div>
              <div className="text-end text-[11px] text-slate-500 font-mono tabular-nums" dir="ltr">
                <div>{new Date().toISOString().slice(0, 16).replace("T", " ")}</div>
                <div>{auditLogs.length} records</div>
              </div>
            </div>

            <div className="overflow-x-auto max-h-[45vh] overflow-y-auto">
              <table className="w-full text-[11px] border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="text-start p-2">#</th>
                    <th className="text-start p-2">{t("العملية", "Action")}</th>
                    <th className="text-start p-2">{t("المنفّذ", "Actor")}</th>
                    <th className="text-start p-2">{t("الكيان", "Entity")}</th>
                    <th className="text-start p-2">{t("التوقيت", "Timestamp")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="p-2 font-mono tabular-nums" dir="ltr">
                        {log.sequenceNumber}
                      </td>
                      <td className="p-2 font-semibold text-[#0F2933]">
                        {localizeAuditAction(log.action, lang)}
                      </td>
                      <td className="p-2">{log.actorName}</td>
                      <td className="p-2">
                        {localizeAuditEntity(log.entityName, lang)}{" "}
                        <span className="font-mono text-slate-400" dir="ltr">
                          ({log.entityId.slice(0, 8)})
                        </span>
                      </td>
                      <td className="p-2 font-mono tabular-nums" dir="ltr">
                        {formatDateTime(log.createdAt, lang)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {office?.stampDataUrl && (
              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-end gap-3">
                <span className="text-xs text-slate-500">{t("الختم الرسمي المعتمد:", "Official Stamp:")}</span>
                <img src={office.stampDataUrl} alt="Official Stamp" className="h-14 w-14 object-contain" />
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={() => setShowAuditPrintModal(false)} className={BTN_SECONDARY}>
              {t("إغلاق", "Close")}
            </button>
            <button
              type="button"
              onClick={() => {
                window.print();
              }}
              className={BTN_PRIMARY}
            >
              <Printer className="w-4 h-4" />
              <span>{t("طباعة / حفظ كـ PDF", "Print / Save as PDF")}</span>
            </button>
          </div>
        </div>
      </Modal>
    </div>

    {/* Dedicated Print-Only Official Audit Report Sheet for Clean PDF Export */}
    <div className="hidden print:block bg-white text-[#0F2933] p-4">
      <div className="flex items-center justify-between gap-4 pb-4 mb-4 border-b border-slate-300">
        <div className="flex items-center gap-3">
          <img src={activeLogoSrc} alt="Logo" className="h-12 max-w-[120px] object-contain" />
          <div>
            <div className="text-base font-bold text-[#0F2933]">
              {office?.nameAr || "وسيط التعاون للاستقدام"}
            </div>
            <div className="text-xs text-slate-600">
              {t("تقرير سجل التدقيق غير القابل للتعديل", "Immutable Governance Audit Log Report")}
            </div>
          </div>
        </div>
        <div className="text-end text-xs text-slate-600 font-mono tabular-nums" dir="ltr">
          <div>{new Date().toISOString().slice(0, 16).replace("T", " ")}</div>
          <div>{auditLogs.length} records</div>
        </div>
      </div>

      <table className="w-full text-[11px] border-collapse">
        <thead>
          <tr className="bg-slate-100 border-b border-slate-300 text-slate-700">
            <th className="text-start p-2">#</th>
            <th className="text-start p-2">{t("العملية", "Action")}</th>
            <th className="text-start p-2">{t("المنفّذ", "Actor")}</th>
            <th className="text-start p-2">{t("الكيان", "Entity")}</th>
            <th className="text-start p-2">{t("التوقيت", "Timestamp")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {auditLogs.map((log) => (
            <tr key={log.id}>
              <td className="p-2 font-mono tabular-nums" dir="ltr">
                {log.sequenceNumber}
              </td>
              <td className="p-2 font-semibold">{localizeAuditAction(log.action, lang)}</td>
              <td className="p-2">{log.actorName}</td>
              <td className="p-2">
                {localizeAuditEntity(log.entityName, lang)}{" "}
                <span className="font-mono text-slate-500" dir="ltr">
                  ({log.entityId.slice(0, 8)})
                </span>
              </td>
              <td className="p-2 font-mono tabular-nums" dir="ltr">
                {formatDateTime(log.createdAt, lang)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {office?.stampDataUrl && (
        <div className="mt-6 pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
          <span className="text-xs text-slate-600">{t("الختم الرسمي المعتمد:", "Official Stamp:")}</span>
          <img src={office.stampDataUrl} alt="Official Stamp" className="h-16 w-16 object-contain" />
        </div>
      )}
    </div>
    </>
  );
}
