import React, { useEffect, useMemo, useState } from "react";
import { UserPlus, FileSpreadsheet, Upload } from "lucide-react";
import { exportStyledExcel } from "../shared/excelEngine.ts";
import { CUSTOMER_EXCEL_COLUMNS } from "../shared/excelSchemas.ts";
import { ExcelImportModal } from "../components/shared/ExcelImportModal.tsx";
import { apiRequest, ApiError, isOfflineQueuedError } from "../lib/api.ts";
import { useAutoSync } from "../hooks/useAutoSync.ts";
import { useTargetLandingHighlight } from "../hooks/useTargetLandingHighlight.ts";
import { matchesHighlight, navigateToWhatsAppChat, type NavigationFilter } from "../lib/navFocus.ts";
import { useOfflineDraft } from "../hooks/useOfflineDraft.ts";
import { useI18n, type SectionKey } from "../i18n.tsx";
import { buildCustomer360PrintHtml } from "../lib/printDocument.ts";
import { PrintPreviewModal } from "../components/PrintPreviewModal.tsx";
import {
  BTN_SECONDARY,
  BTN_TEAL,
  ConfirmDialog,
  EmptyState,
  Field,
  INPUT_CLS,
  Modal,
  PageHeader,
} from "../components/ui.tsx";
import { CustomersSearchFilterBar } from "../components/customers/CustomersSearchFilterBar.tsx";
import { CompactClientCard } from "../components/customers/CompactClientCard.tsx";
import { Client360Modal, type Client360TabKey } from "../components/customers/Client360Modal.tsx";
import { QuickRequestModal } from "../components/customers/QuickRequestModal.tsx";
import {
  INITIAL_CUSTOMERS_FILTER_STATE,
  computeSmartPresetCounts,
  extractDynamicFilterOptions,
  matchesCustomerMultiFieldSearch,
  matchesCustomerStructuredFilters,
  type ClientOfficeBranding,
  type CustomersFilterState,
  type CustomersRbacFlags,
  type EnrichedCustomer,
  type SuggestedApprovedCandidate,
} from "../lib/customersSmartFilter.ts";
import type { PublicUser } from "../shared/types.ts";

type QuickPillKey =
  | "ALL"
  | "INDIVIDUAL"
  | "COMPANY"
  | "AWAITING_NOMINATION"
  | "NOMINATED"
  | "HAS_DUES";

const EMPTY_CLIENT_FORM = {
  customerType: "INDIVIDUAL" as "INDIVIDUAL" | "COMPANY",
  fullName: "",
  companyName: "",
  nationalIdOrIqama: "",
  crNumber: "",
  phone: "",
  city: "جدة",
  email: "",
  address: "",
  consentNotifications: true,
};

export function CustomersView({
  currentUser,
  onNavigate,
  onToast,
  onSubViewChange,
  navFilter,
}: {
  currentUser: PublicUser;
  onNavigate?: (section: SectionKey, filter?: NavigationFilter) => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
  onSubViewChange?: (label: string | null) => void;
  navFilter?: NavigationFilter | null;
}) {
  const { lang, t } = useI18n();
  const { containerRef: custResultsRef, glowActive: custGlowActive } = useTargetLandingHighlight(navFilter);
  const [customers, setCustomers] = useState<EnrichedCustomer[]>([]);
  const [showExcelImport, setShowExcelImport] = useState(false);
  const [activeExpandedId, setActiveExpandedId] = useState<string | null>(null);
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(() => new Set());
  const handleToggleCardExpand = (id: string) => {
    if (pinnedIds.has(id)) return;
    setActiveExpandedId((prev) => (prev === id ? null : id));
  };
  const handleToggleCardPin = (id: string) => {
    setPinnedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        setActiveExpandedId((cur) => (cur === id ? null : cur));
      } else {
        next.add(id);
      }
      return next;
    });
  };
  const [officeBranding, setOfficeBranding] = useState<ClientOfficeBranding | null>(null);
  const [search, setSearch] = useState(navFilter?.highlight || navFilter?.q || "");
  const [filters, setFilters] = useState<CustomersFilterState>(INITIAL_CUSTOMERS_FILTER_STATE);
  const [smartOriginKeys, setSmartOriginKeys] = useState<Set<string>>(() => new Set());
  const [rbacFlags, setRbacFlags] = useState<CustomersRbacFlags>(() => ({
    hideClientPhones: !currentUser.isOfficeOwner && Boolean(currentUser.fieldMasking?.hideClientPhones),
    hideFinancialAmounts:
      !currentUser.isOfficeOwner && Boolean(currentUser.fieldMasking?.hideFinancialAmounts),
  }));

  const [selected, setSelected] = useState<EnrichedCustomer | null>(null);
  const [selectedTab, setSelectedTab] = useState<Client360TabKey>("profile");
  const [showClientFormModal, setShowClientFormModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<EnrichedCustomer | null>(null);
  const [editForm, setEditForm] = useState(EMPTY_CLIENT_FORM);
  const [savingClient, setSavingClient] = useState(false);

  const [quickRequestTarget, setQuickRequestTarget] = useState<EnrichedCustomer | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EnrichedCustomer | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [nominatingKey, setNominatingKey] = useState<string | null>(null);

  const [printPreview, setPrintPreview] = useState<{
    open: boolean;
    title: string;
    html: string;
    fileName: string;
  }>({ open: false, title: "", html: "", fileName: "client-profile.pdf" });

  useEffect(() => {
    if (!navFilter) {
      setSearch("");
      return;
    }
    if (navFilter.action === "create") {
      setEditingCustomer(null);
      setShowClientFormModal(true);
    }
    if (navFilter.highlight) {
      setFilters(INITIAL_CUSTOMERS_FILTER_STATE);
      setSmartOriginKeys(new Set());
    }
    setSearch(navFilter.highlight || navFilter?.q || "");
  }, [navFilter]);

  useEffect(() => {
    if (!navFilter?.highlight || customers.length === 0) return;
    const match = customers.find((c) => matchesHighlight([c.id, c.code], navFilter.highlight));
    if (match) setActiveExpandedId(match.id);
  }, [navFilter?.highlight, customers]);

  const {
    value: createDraftForm,
    setValue: setCreateDraftForm,
    clearDraft: clearCustomerDraft,
  } = useOfflineDraft({
    formId: "customer-create",
    initialValue: EMPTY_CLIENT_FORM,
    labelAr: "مسودة تسجيل عميل جديد",
    labelEn: "New customer registration draft",
  });

  const activeForm = editingCustomer ? editForm : createDraftForm;
  const setActiveForm = (next: typeof EMPTY_CLIENT_FORM) => {
    if (editingCustomer) {
      setEditForm(next);
    } else {
      setCreateDraftForm(next);
    }
  };

  const perms = new Set(currentUser.permissions);
  const canManage = currentUser.isOfficeOwner || perms.has("customers:manage");
  const canCreateRequest = currentUser.isOfficeOwner || perms.has("requests:manage");

  const load = async () => {
    try {
      const res = await apiRequest<{
        customers: EnrichedCustomer[];
        rbac?: CustomersRbacFlags;
        office?: ClientOfficeBranding;
      }>("/customers");
      const safeCustomers = Array.isArray(res?.customers) ? res.customers : [];
      setCustomers(safeCustomers);
      if (res?.rbac) setRbacFlags(res.rbac);
      if (res?.office) setOfficeBranding(res.office);
      setSelected((prev) =>
        prev ? safeCustomers.find((c) => c.id === prev.id) || null : null
      );
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError ? err.message : t("تعذر تحميل العملاء", "Failed to load customers")
      );
    }
  };

  useEffect(() => {
    void load();
  }, []);

  useAutoSync(() => void load(), ["customers", "requests", "matching"]);

  useEffect(() => {
    if (selected) {
      onSubViewChange?.(selected.companyName || selected.fullName);
    } else if (showClientFormModal) {
      onSubViewChange?.(
        editingCustomer
          ? t("تعديل بيانات العميل", "Edit Customer")
          : t("إضافة عميل جديد", "Add Customer")
      );
    } else if (quickRequestTarget) {
      onSubViewChange?.(t("إنشاء طلب استقدام سريع", "Quick Request"));
    } else {
      onSubViewChange?.(null);
    }
    return () => onSubViewChange?.(null);
  }, [selected, showClientFormModal, editingCustomer, quickRequestTarget, lang]);

  const openAddModal = () => {
    setEditingCustomer(null);
    setShowClientFormModal(true);
  };

  const openEditModal = (cust: EnrichedCustomer) => {
    setEditingCustomer(cust);
    setEditForm({
      customerType: cust.customerType,
      fullName: cust.fullName,
      companyName: cust.companyName || "",
      nationalIdOrIqama: cust.nationalIdOrIqama || "",
      crNumber: cust.crNumber || "",
      phone: cust.phone,
      city: cust.city,
      email: cust.email || "",
      address: cust.address || "",
      consentNotifications: cust.consentNotifications,
    });
    setShowClientFormModal(true);
  };

  const handleSaveClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingClient(true);
    try {
      const payload = {
        customerType: activeForm.customerType,
        fullName: activeForm.fullName,
        companyName: activeForm.customerType === "COMPANY" ? activeForm.companyName : null,
        nationalIdOrIqama: activeForm.customerType === "INDIVIDUAL" ? activeForm.nationalIdOrIqama : null,
        crNumber: activeForm.customerType === "COMPANY" ? activeForm.crNumber : null,
        phone: activeForm.phone,
        city: activeForm.city,
        email: activeForm.email || null,
        address: activeForm.address || null,
        consentNotifications: activeForm.consentNotifications,
      };

      if (editingCustomer) {
        await apiRequest(`/customers/${editingCustomer.id}`, {
          method: "PATCH",
          body: payload,
        });
        setShowClientFormModal(false);
        setEditingCustomer(null);
        onToast("success", t("تم تحديث بيانات العميل بنجاح", "Customer updated successfully"));
        await load();
      } else {
        await apiRequest("/customers", {
          method: "POST",
          offlineLabel: {
            ar: `تسجيل عميل جديد (${activeForm.companyName || activeForm.fullName})`,
            en: `Register customer (${activeForm.companyName || activeForm.fullName})`,
          },
          body: payload,
        });
        setShowClientFormModal(false);
        await clearCustomerDraft();
        onToast("success", t("تم تسجيل العميل بنجاح", "Customer registered successfully"));
        await load();
      }
    } catch (err) {
      if (isOfflineQueuedError(err)) {
        setShowClientFormModal(false);
        if (!editingCustomer) await clearCustomerDraft();
        onToast("info", err.message);
        return;
      }
      onToast(
        "error",
        err instanceof ApiError
          ? err.message
          : t("تعذر حفظ بيانات العميل", "Failed to save customer")
      );
    } finally {
      setSavingClient(false);
    }
  };

  const handleConfirmDeleteCustomer = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/customers/${deleteTarget.id}`, { method: "DELETE" });
      if (selected?.id === deleteTarget.id) setSelected(null);
      setDeleteTarget(null);
      onToast("success", t("تم نقل ملف العميل إلى سلة المهملات", "Customer moved to Recycle Bin"));
      await load();
    } catch (err) {
      if (isOfflineQueuedError(err)) {
        setDeleteTarget(null);
        onToast("info", err.message);
        return;
      }
      onToast(
        "error",
        err instanceof ApiError ? err.message : t("تعذر حذف العميل", "Failed to delete customer")
      );
    } finally {
      setDeleting(false);
    }
  };

  const handleAddInteraction = async (
    customerId: string,
    channel: string,
    note: string
  ): Promise<boolean> => {
    const cust = customers.find((c) => c.id === customerId);
    try {
      await apiRequest(`/customers/${customerId}/interactions`, {
        method: "POST",
        offlineLabel: {
          ar: `توثيق تفاعل للعميل (${cust?.companyName || cust?.fullName || ""})`,
          en: `Log interaction (${cust?.companyName || cust?.fullName || ""})`,
        },
        body: { note, channel },
      });
      onToast("success", t("تم توثيق التفاعل في ملف العميل", "Interaction logged"));
      await load();
      return true;
    } catch (err) {
      if (isOfflineQueuedError(err)) {
        onToast("info", err.message);
        return true;
      }
      onToast("error", err instanceof ApiError ? err.message : t("تعذر حفظ التفاعل", "Failed"));
      return false;
    }
  };

  const handleDirectWhatsAppWarn = (cust: EnrichedCustomer) => {
    onToast(
      "info",
      t(
        `تنبيه لطيف: العميل «${cust.companyName || cust.fullName}» لم يفعّل خيار الموافقة على رسائل واتساب في ملفه.`,
        `Gentle notice: "${cust.companyName || cust.fullName}" has not enabled WhatsApp consent.`
      )
    );
  };

  const handleNominateWhatsApp = async (
    cust: EnrichedCustomer,
    cand: SuggestedApprovedCandidate
  ) => {
    if (!cust.consentNotifications) {
      handleDirectWhatsAppWarn(cust);
    }
    if (!canManage && !canCreateRequest) return;

    const opKey = `${cust.id}:${cand.candidateId}`;
    setNominatingKey(opKey);
    try {
      await apiRequest(`/customers/${cust.id}/nominate-whatsapp`, {
        method: "POST",
        body: {
          requestId: cand.requestId,
          lineItemId: cand.lineItemId,
          candidateId: cand.candidateId,
        },
      });
      onToast(
        "success",
        t(
          `تم تسجيل ترشيح (${cand.fullName}) في سجل تفاعلات العميل وتحديث الحالة إلى «تم الترشيح»`,
          `Nomination for ${cand.fullName} recorded and client status updated to Nominated`
        )
      );
      await load();
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError
          ? err.message
          : t("تم فتح واتساب لكن تعذر تسجيل الترشيح تلقائياً", "WhatsApp opened, but auto-logging failed")
      );
    } finally {
      setNominatingKey(null);
    }
  };

  const handlePrintClient = (cust: EnrichedCustomer) => {
    const financeHidden = rbacFlags.hideFinancialAmounts || Boolean(cust.financialsMasked);
    const proceduresList = (cust.pipelineEntries || [])
      .filter((p) => p.type === "PROCEDURE")
      .map((p) => ({
        code: p.code,
        stage: p.stage || p.status,
        candidateName: `${p.candidateName} (${p.candidateCode})`,
        updatedAt: p.updatedAt,
      }));
    const nominationsList = (cust.pipelineEntries || [])
      .filter((p) => p.type !== "PROCEDURE")
      .map((p) => ({
        code: p.code,
        candidateName: p.candidateName,
        candidateCode: p.candidateCode,
        status: p.status,
        requestCode: p.requestCode,
      }));
    const requestsList = (cust.requestsSummary || []).map((r) => ({
      code: r.code,
      status: r.status,
      createdAt: r.createdAt,
      erq: r.erq,
      dhq: r.dhq,
    }));

    const html = buildCustomer360PrintHtml({
      customer: {
        code: cust.code,
        customerType: cust.customerType,
        name: cust.companyName ? `${cust.companyName} (${cust.fullName})` : cust.fullName,
        nationalIdOrIqama: cust.nationalIdOrIqama,
        crNumber: cust.crNumber,
        phone: cust.phone,
        secondaryPhone: cust.secondaryPhone,
        email: cust.email,
        city: cust.city,
        address: cust.address,
        taxNumber: cust.taxNumber,
        createdAt: cust.createdAt,
      },
      requests: requestsList,
      procedures: proceduresList,
      nominations: nominationsList,
      linkedFamilyMembers: (cust.linkedFamilyMembers || []).map((m) => ({
        code: m.code,
        fullName: m.fullName,
        city: m.city,
      })),
      financialSummary: financeHidden
        ? null
        : {
            invoicedSar: cust.totalInvoicedSar,
            paidSar: cust.totalPaidSar,
          },
      office: officeBranding,
      showStamp: true,
      lang,
    });

    setPrintPreview({
      open: true,
      title: `${t("طباعة ملف العميل", "Client Profile Sheet")} — ${cust.companyName || cust.fullName}`,
      html,
      fileName: `WASIT-${cust.code}.pdf`,
    });
  };

  const handleSelectFamilyMember = (memberId: string) => {
    const target = customers.find((c) => c.id === memberId);
    if (target) {
      setSelected(target);
      setSelectedTab("profile");
    }
  };

  const dynamicOptions = useMemo(
    () => extractDynamicFilterOptions(customers),
    [customers]
  );

  const presetCounts = useMemo(
    () => computeSmartPresetCounts(customers, rbacFlags),
    [customers, rbacFlags]
  );

  // Quick Filter Pills Counts
  const quickPillCounts = useMemo(() => {
    let individuals = 0;
    let companies = 0;
    let awaitingNom = 0;
    let nominated = 0;
    let hasDues = 0;
    for (const c of customers) {
      if (c.customerType === "INDIVIDUAL") individuals++;
      if (c.customerType === "COMPANY") companies++;
      if (c.operationalStatuses?.includes("AWAITING_NOMINATION")) awaitingNom++;
      if (c.operationalStatuses?.includes("NOMINATED")) nominated++;
      if (!rbacFlags.hideFinancialAmounts && c.hasOutstandingBalance) hasDues++;
    }
    return {
      ALL: customers.length,
      INDIVIDUAL: individuals,
      COMPANY: companies,
      AWAITING_NOMINATION: awaitingNom,
      NOMINATED: nominated,
      HAS_DUES: hasDues,
    };
  }, [customers, rbacFlags.hideFinancialAmounts]);

  const activeQuickPill: QuickPillKey | null = useMemo(() => {
    const isSimpleBase =
      !filters.city &&
      !filters.role &&
      !filters.nationality &&
      !filters.smartPreset;
    if (!isSimpleBase) return null;
    if (
      filters.customerType === "ALL" &&
      filters.operationalStatus === "ALL" &&
      filters.attributes.length === 0
    ) {
      return "ALL";
    }
    if (
      filters.customerType === "INDIVIDUAL" &&
      filters.operationalStatus === "ALL" &&
      filters.attributes.length === 0
    ) {
      return "INDIVIDUAL";
    }
    if (
      filters.customerType === "COMPANY" &&
      filters.operationalStatus === "ALL" &&
      filters.attributes.length === 0
    ) {
      return "COMPANY";
    }
    if (
      filters.customerType === "ALL" &&
      filters.operationalStatus === "AWAITING_NOMINATION" &&
      filters.attributes.length === 0
    ) {
      return "AWAITING_NOMINATION";
    }
    if (
      filters.customerType === "ALL" &&
      filters.operationalStatus === "NOMINATED" &&
      filters.attributes.length === 0
    ) {
      return "NOMINATED";
    }
    if (
      filters.customerType === "ALL" &&
      filters.operationalStatus === "ALL" &&
      filters.attributes.length === 1 &&
      filters.attributes[0] === "HAS_DUES"
    ) {
      return "HAS_DUES";
    }
    return null;
  }, [filters]);

  const applyQuickPill = (key: QuickPillKey) => {
    setSmartOriginKeys(new Set());
    if (key === "ALL") {
      setFilters(INITIAL_CUSTOMERS_FILTER_STATE);
    } else if (key === "INDIVIDUAL") {
      setFilters({ ...INITIAL_CUSTOMERS_FILTER_STATE, customerType: "INDIVIDUAL" });
    } else if (key === "COMPANY") {
      setFilters({ ...INITIAL_CUSTOMERS_FILTER_STATE, customerType: "COMPANY" });
    } else if (key === "AWAITING_NOMINATION") {
      setFilters({ ...INITIAL_CUSTOMERS_FILTER_STATE, operationalStatus: "AWAITING_NOMINATION" });
    } else if (key === "NOMINATED") {
      setFilters({ ...INITIAL_CUSTOMERS_FILTER_STATE, operationalStatus: "NOMINATED" });
    } else if (key === "HAS_DUES" && !rbacFlags.hideFinancialAmounts) {
      setFilters({ ...INITIAL_CUSTOMERS_FILTER_STATE, attributes: ["HAS_DUES"] });
    }
  };

  const filtered = useMemo(() => {
    if (navFilter?.highlight) {
      const highlighted = customers.filter((c) =>
        matchesHighlight([c.id, c.code], navFilter.highlight)
      );
      if (highlighted.length > 0) return highlighted;
    }
    return customers.filter((c) => {
      if (!matchesCustomerStructuredFilters(c, filters, rbacFlags)) {
        return false;
      }
      if (!matchesCustomerMultiFieldSearch(c, search, rbacFlags)) {
        return false;
      }
      return true;
    });
  }, [customers, navFilter?.highlight, filters, search, rbacFlags]);

  const handleResetAllFilters = () => {
    setSearch("");
    setFilters(INITIAL_CUSTOMERS_FILTER_STATE);
    setSmartOriginKeys(new Set());
  };

  const quickPills: Array<{ key: QuickPillKey; ar: string; en: string; hidden?: boolean }> = [
    { key: "ALL", ar: "الكل", en: "All" },
    { key: "INDIVIDUAL", ar: "أفراد", en: "Individuals" },
    { key: "COMPANY", ar: "شركات", en: "Companies" },
    { key: "AWAITING_NOMINATION", ar: "بانتظار الترشيح", en: "Awaiting Nomination" },
    { key: "NOMINATED", ar: "تم الترشيح", en: "Nominated" },
    {
      key: "HAS_DUES",
      ar: "لديهم مستحقات مالية",
      en: "Unpaid Dues",
      hidden: rbacFlags.hideFinancialAmounts,
    },
  ];

  return (
    <div>
      <PageHeader
        title={t("ملفات العملاء (أفراد وشركات)", "Customers (Individuals & Companies)")}
        subtitle={t(
          "فصل صارم بين الهوية الوطنية/الإقامة للأفراد والسجل التجاري للشركات، مع بطاقات ذكية قابلة للتوسيع واقتراح المرشحات المعتمدات والترشيح الفوري عبر واتساب.",
          "Strict identifier separation (ID/Iqama vs CR), compact expandable cards, approved-only candidate suggestions, and one-click WhatsApp proposals."
        )}
        actions={
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
            <span data-guide-id="cust-excel-import" className="contents sm:inline-flex sm:flex-wrap sm:items-center sm:gap-1.5">
              <button
                type="button"
                onClick={() =>
                  void exportStyledExcel({
                    filename: "wasit-customers",
                    sheetName: "العملاء",
                    title: "قائمة العملاء — وسيط التعاون",
                    columns: CUSTOMER_EXCEL_COLUMNS,
                    rows: filtered as unknown as Record<string, unknown>[],
                  }).then(() => onToast("success", t("تم تصدير العملاء بصيغة Excel (.xlsx)", "Customers exported to Excel")))
                }
                className={`${BTN_SECONDARY} w-full sm:w-auto ${!canManage ? "col-span-2 sm:col-span-1" : ""}`}
              >
                <FileSpreadsheet className="w-4 h-4 text-teal-700 shrink-0" />
                <span className="truncate">{t("تصدير Excel", "Export Excel")}</span>
              </button>
              {canManage && (
                <button
                  type="button"
                  onClick={() => setShowExcelImport(true)}
                  className={`${BTN_SECONDARY} w-full sm:w-auto`}
                >
                  <Upload className="w-4 h-4 text-teal-700 shrink-0" />
                  <span className="truncate">{t("استيراد Excel", "Import Excel")}</span>
                </button>
              )}
            </span>
            {canManage && (
              <button
                type="button"
                data-guide-id="cust-add-client"
                onClick={openAddModal}
                className={`${BTN_TEAL} col-span-2 sm:col-span-1 w-full sm:w-auto`}
              >
                <UserPlus className="w-4 h-4 shrink-0" />
                <span>{t("إضافة عميل", "Add Customer")}</span>
              </button>
            )}
          </div>
        }
      />

      {/* Enhanced Instant Multi-Field Search + Multi-Criteria Filters + Smart Filter */}
      <div data-guide-id="cust-search-bar">
        <CustomersSearchFilterBar
          search={search}
          onSearchChange={setSearch}
          filters={filters}
          onFiltersChange={setFilters}
          smartOriginKeys={smartOriginKeys}
          onSmartOriginKeysChange={setSmartOriginKeys}
          totalCount={customers.length}
          filteredCount={filtered.length}
          cities={dynamicOptions.cities}
          roles={dynamicOptions.roles}
          nationalities={dynamicOptions.nationalities}
          presetCounts={presetCounts}
          rbac={rbacFlags}
          onResetAll={handleResetAllFilters}
        />
      </div>

      {/* Quick Filter Tabs / Pills Bar */}
      <div data-guide-id="cust-quick-pills" className="mb-4 flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 sm:flex-wrap">
        {quickPills
          .filter((p) => !p.hidden)
          .map((pill) => {
            const active = activeQuickPill === pill.key;
            const count = quickPillCounts[pill.key];
            return (
              <button
                key={pill.key}
                type="button"
                onClick={() => applyQuickPill(pill.key)}
                className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? "border-teal-700 bg-teal-700 text-white shadow-sm"
                    : "border-slate-200 bg-white text-slate-700 hover:border-teal-200 hover:bg-teal-50"
                }`}
              >
                <span>{lang === "ar" ? pill.ar : pill.en}</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums ${
                    active ? "bg-white/15 text-[#C9A227]" : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
      </div>

      {/* Compact Hover & Tap Expandable Client Cards List */}
      {filtered.length === 0 ? (
        <EmptyState message={t("لا يوجد عملاء مطابقون", "No matching customers")} />
      ) : (
        <div
          ref={custResultsRef}
          data-guide-id="cust-results-list"
          data-wasit-results-container="true"
          className={`space-y-2.5 scroll-mt-20 rounded-xl ${custGlowActive ? "wasit-target-highlight" : ""}`}
        >
          {filtered.map((c) => {
            const isHighlighted = matchesHighlight([c.id, c.code], navFilter?.highlight);
            return (
              <div key={c.id} data-focus-target={`client:${c.id}`} data-entity-id={c.id} data-wasit-entity-id={c.code} data-wasit-entity-code={c.id} className="rounded-xl">
              <CompactClientCard
                key={c.id}
                customer={c}
                isHighlighted={isHighlighted}
                open={activeExpandedId === c.id}
                pinned={pinnedIds.has(c.id)}
                onToggleExpand={() => handleToggleCardExpand(c.id)}
                onTogglePin={() => handleToggleCardPin(c.id)}
                rbac={rbacFlags}
                office={officeBranding}
                canManage={canManage}
                canCreateRequest={canCreateRequest}
                nominatingKey={nominatingKey}
                onOpen360={(cust, tab = "profile") => {
                  setSelected(cust);
                  setSelectedTab(tab);
                }}
                onEdit={openEditModal}
                onDelete={(cust) => setDeleteTarget(cust)}
                onPrint={handlePrintClient}
                onOpenQuickRequest={(cust) => setQuickRequestTarget(cust)}
                onSelectFamilyMember={handleSelectFamilyMember}
                onDirectWhatsAppWarn={handleDirectWhatsAppWarn}
                onNominateWhatsApp={handleNominateWhatsApp}
                onOpenWhatsAppChat={(cust) =>
                  navigateToWhatsAppChat(onNavigate, cust.phone, {
                    clientId: cust.id,
                    clientName: cust.companyName || cust.fullName,
                  })
                }
              />
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Customer Modal */}
      <Modal
        open={showClientFormModal}
        onClose={() => {
          if (!savingClient) {
            setShowClientFormModal(false);
            setEditingCustomer(null);
          }
        }}
        title={
          editingCustomer
            ? t(`تعديل بيانات العميل (${editingCustomer.code})`, `Edit Customer (${editingCustomer.code})`)
            : t("تسجيل عميل جديد", "Register Customer")
        }
        subtitle={t(
          "رقم الجوال غير فريد (يدعم اشتراك أفراد العائلة بنفس الجوال مع فصل صارم بين الهوية والسجل التجاري).",
          "Phone number is intentionally non-unique to support shared family accounts."
        )}
      >
        <form onSubmit={handleSaveClient} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {(["INDIVIDUAL", "COMPANY"] as const).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setActiveForm({ ...activeForm, customerType: type })}
                className={`py-2.5 rounded-lg border text-xs font-bold cursor-pointer ${
                  activeForm.customerType === type
                    ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F2933]"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
              >
                {type === "INDIVIDUAL"
                  ? t("عميل فرد (هوية / إقامة)", "Individual (ID/Iqama)")
                  : t("عميل شركة (سجل تجاري)", "Company (CR)")}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {activeForm.customerType === "COMPANY" && (
              <div className="sm:col-span-2">
                <Field label={t("اسم المنشأة / الشركة", "Company Name")} required>
                  <input
                    required
                    className={INPUT_CLS}
                    value={activeForm.companyName}
                    onChange={(e) => setActiveForm({ ...activeForm, companyName: e.target.value })}
                  />
                </Field>
              </div>
            )}
            <Field
              label={
                activeForm.customerType === "COMPANY"
                  ? t("اسم المفوض / المسؤول", "Authorized Contact")
                  : t("الاسم الكامل", "Full Name")
              }
              required
            >
              <input
                required
                className={INPUT_CLS}
                value={activeForm.fullName}
                onChange={(e) => setActiveForm({ ...activeForm, fullName: e.target.value })}
              />
            </Field>
            {activeForm.customerType === "INDIVIDUAL" ? (
              <Field label={t("رقم الهوية الوطنية أو الإقامة", "National ID / Iqama")} required>
                <input
                  required
                  dir="ltr"
                  className={`${INPUT_CLS} font-mono`}
                  value={activeForm.nationalIdOrIqama}
                  onChange={(e) =>
                    setActiveForm({ ...activeForm, nationalIdOrIqama: e.target.value })
                  }
                />
              </Field>
            ) : (
              <Field label={t("رقم السجل التجاري", "Commercial Registration (CR)")} required>
                <input
                  required
                  dir="ltr"
                  className={`${INPUT_CLS} font-mono`}
                  value={activeForm.crNumber}
                  onChange={(e) => setActiveForm({ ...activeForm, crNumber: e.target.value })}
                />
              </Field>
            )}
            <Field label={t("رقم الجوال (E.164 أو 05X)", "Phone Number")} required>
              <input
                required
                dir="ltr"
                disabled={Boolean(editingCustomer && rbacFlags.hideClientPhones)}
                className={`${INPUT_CLS} font-mono disabled:bg-slate-100 disabled:text-slate-400`}
                placeholder="05XXXXXXXX"
                value={activeForm.phone}
                onChange={(e) => setActiveForm({ ...activeForm, phone: e.target.value })}
              />
            </Field>
            <Field label={t("المدينة", "City")} required>
              <input
                required
                className={INPUT_CLS}
                value={activeForm.city}
                onChange={(e) => setActiveForm({ ...activeForm, city: e.target.value })}
              />
            </Field>
            <Field label={t("البريد الإلكتروني", "Email")}>
              <input
                type="email"
                dir="ltr"
                className={INPUT_CLS}
                value={activeForm.email}
                onChange={(e) => setActiveForm({ ...activeForm, email: e.target.value })}
              />
            </Field>
            <Field label={t("العنوان", "Address")}>
              <input
                className={INPUT_CLS}
                value={activeForm.address}
                onChange={(e) => setActiveForm({ ...activeForm, address: e.target.value })}
              />
            </Field>
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={activeForm.consentNotifications}
              onChange={(e) =>
                setActiveForm({ ...activeForm, consentNotifications: e.target.checked })
              }
            />
            <span>
              {t(
                "موافقة العميل على استلام تنبيهات واتساب والرسائل النصية التشغيلية",
                "Customer consents to WhatsApp/SMS operational notifications"
              )}
            </span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={savingClient}
              onClick={() => {
                setShowClientFormModal(false);
                setEditingCustomer(null);
              }}
              className={BTN_SECONDARY}
            >
              {t("إلغاء", "Cancel")}
            </button>
            <button type="submit" disabled={savingClient} className={BTN_TEAL}>
              {savingClient
                ? t("جاري الحفظ...", "Saving...")
                : editingCustomer
                  ? t("حفظ التعديلات", "Save Changes")
                  : t("حفظ العميل", "Save Customer")}
            </button>
          </div>
        </form>
      </Modal>

      {/* Multi-Role & Multi-Nationality Quick Recruitment Request Modal */}
      <QuickRequestModal
        open={Boolean(quickRequestTarget)}
        customer={quickRequestTarget}
        rbac={rbacFlags}
        onClose={() => setQuickRequestTarget(null)}
        onSuccess={load}
        onToast={onToast}
      />

      {/* Structured 4-Tab Client 360° & Interactions Modal */}
      <Client360Modal
        open={Boolean(selected)}
        customer={selected}
        initialTab={selectedTab}
        rbac={rbacFlags}
        office={officeBranding}
        canManage={canManage}
        canCreateRequest={canCreateRequest}
        onClose={() => setSelected(null)}
        onSelectFamilyMember={handleSelectFamilyMember}
        onEdit={(cust) => {
          setSelected(null);
          openEditModal(cust);
        }}
        onPrint={handlePrintClient}
        onOpenQuickRequest={(cust) => {
          setSelected(null);
          setQuickRequestTarget(cust);
        }}
        onDirectWhatsAppWarn={handleDirectWhatsAppWarn}
        onNominateWhatsApp={handleNominateWhatsApp}
        onAddInteraction={handleAddInteraction}
        nominatingKey={nominatingKey}
        currentUser={currentUser}
      />

      {/* Print-Ready Client Profile & Summary Sheet Modal */}
      <PrintPreviewModal
        open={printPreview.open}
        title={printPreview.title}
        html={printPreview.html}
        fileName={printPreview.fileName}
        onClose={() => setPrintPreview((prev) => ({ ...prev, open: false }))}
      />

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        onConfirm={handleConfirmDeleteCustomer}
        loading={deleting}
        title={t("تأكيد نقل العميل إلى سلة المهملات", "Confirm Move Customer to Recycle Bin")}
        message={
          deleteTarget
            ? t(
                `هل أنت متأكد من حذف ملف العميل «${deleteTarget.companyName || deleteTarget.fullName}» (${deleteTarget.code})؟ سيتم نقله إلى سلة المهملات ويمكن استعادته لاحقاً.`,
                `Are you sure you want to delete customer "${deleteTarget.companyName || deleteTarget.fullName}" (${deleteTarget.code})? It will be moved to the Recycle Bin and can be restored later.`
              )
            : ""
        }
        confirmLabel={t("نقل إلى سلة المهملات", "Move to Recycle Bin")}
        tone="danger"
      />

      <ExcelImportModal
        open={showExcelImport}
        onClose={() => setShowExcelImport(false)}
        title={t("استيراد العملاء من Excel / CSV", "Import Customers from Excel / CSV")}
        templateFilename="wasit-customers-template"
        sheetName="العملاء"
        columns={CUSTOMER_EXCEL_COLUMNS}
        onToast={onToast}
        onCommit={async (validRows) => {
          const res = await apiRequest<{ importedCount: number; message: string }>(
            "/excel/import/customers",
            { method: "POST", body: JSON.stringify({ rows: validRows }) }
          );
          await load();
          return res;
        }}
      />
    </div>
  );
}
