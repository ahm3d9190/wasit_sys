import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Plus,
  Upload,
  Trash2,
  FileUp,
  FileSpreadsheet,
  FileText,
  Download,
  AlertTriangle,
  Archive,
  CheckSquare,
  Sparkles,
  RefreshCw,
  Search,
  X,
  RotateCcw,
  Filter,
  ShieldAlert,
  Wand2,
  UserCheck,
  Clock,
  Building2,
  Layers,
  ChevronDown,
} from "lucide-react";
import { apiRequest, ApiError, downloadProtectedFile, fileToBase64 } from "../lib/api.ts";
import { exportStyledExcel } from "../shared/excelEngine.ts";
import { REQUEST_EXCEL_COLUMNS } from "../shared/excelSchemas.ts";
import { ExcelImportModal } from "../components/shared/ExcelImportModal.tsx";
import { useAutoSync } from "../hooks/useAutoSync.ts";
import { matchesHighlight, matchesRoleFilter, navigateToWhatsAppChat, type NavigationFilter } from "../lib/navFocus.ts";
import {
  QUANTITY_LABELS,
  localizeNationality,
  localizeProcedureRaw,
  localizeProfession,
  localizeStatus,
  useI18n,
  type SectionKey,
} from "../i18n.tsx";
import {
  BTN_PRIMARY,
  BTN_SECONDARY,
  BTN_TEAL,
  ConfirmDialog,
  EmptyState,
  Field,
  INPUT_CLS,
  Input,
  InlineAlert,
  Modal,
  PageHeader,
  TabStrip,
  formatDateTime,
} from "../components/ui.tsx";
import { PrintPreviewModal } from "../components/PrintPreviewModal.tsx";
import {
  buildRequestWorkOrderPrintHtml,
  buildRequestsSummaryPrintHtml,
  downloadPdfFromPrintHtml,
} from "../lib/printDocument.ts";
import { RequestCard } from "../components/requests/RequestCard.tsx";
import { STANDARD_PROFESSIONS, WORLD_NATIONALITIES } from "../shared/referenceCatalog.ts";
import {
  SERVICE_DELIVERY_TYPE_OPTIONS,
  isBeautyOrSalonProfession,
} from "../shared/candidateIntakeCatalog.ts";
import { SmartCombobox } from "../components/ui/SmartCombobox.tsx";
import { AddRequestProfessionModal } from "../components/requests/AddRequestProfessionModal.tsx";
import { CandidateFullProfileModal } from "../components/candidates/CandidateWorkspaceExtras.tsx";
import {
  CandidateNominationModal,
  EditRequestModal,
  RequestAttachmentsModal,
  RequestWhatsAppModal,
} from "../components/requests/RequestModals.tsx";
import {
  buildRequestSearchHaystack,
  computeRequestTotals,
  matchesPreset,
  matchesSmartChip,
  normalizeArabicSearch,
  parseNaturalRequestQuery,
  type EnrichedRequest,
  type SmartFilterChip,
  type SmartPresetKey,
} from "../lib/requestSmartFilter.ts";
import type {
  ArchivedRequestSnapshot,
  CustomerRecord,
  ImportConflictItem,
  OfficeProfile,
  ProtectedDocument,
  PublicUser,
  RequestLineItem,
  RequestStaffOption,
  RequestStatus,
  SmartDocumentParseResult,
  SmartImportRow,
} from "../shared/types.ts";

interface QueuedSourceFile {
  fileName: string;
  mimeType: string;
  contentBase64: string;
  sizeBytes: number;
  format: "EXCEL" | "CSV" | "PDF";
  templateType: "WASIT_STAGES_14COL" | "STANDARD_BULK";
  rowCount: number;
}

const SAMPLE_BULK = `سعد بن حمد الحربي,INDIVIDUAL,1098451200,0558123400,جدة,سائق خاص,باكستان,1
شركة آفاق الضيافة الحديثة,COMPANY,4030778899,0509988776,مكة,عامل نظافة,بنغلاديش,3
شركة آفاق الضيافة الحديثة,COMPANY,4030778899,0509988776,مكة,مقدم طعام,الفلبين,2`;

const COMMON_NATIONALITIES = [
  "الفلبين",
  "إندونيسيا",
  "أوغندا",
  "كينيا",
  "إثيوبيا",
  "بنغلاديش",
  "باكستان",
  "الهند",
  "سريلانكا",
  "نيبال",
];

function recomputeMissingFields(row: SmartImportRow): string[] {
  const missing: string[] = [];
  if (!row.customerName.trim()) missing.push("customerName");
  if (!row.specialization.trim()) missing.push("specialization");
  if (!row.nationality.trim()) missing.push("nationality");
  if (!row.location.trim()) missing.push("location");
  if (!row.jobOrderDate.trim()) missing.push("jobOrderDate");
  if (!row.officer.trim()) missing.push("officer");
  if (!row.candidateName.trim()) missing.push("candidateName");
  if (!row.visaNo.trim()) missing.push("visaNo");
  return missing;
}

export function RequestsView({
  currentUser,
  office,
  onToast,
  onSubViewChange,
  onNavigate,
  navFilter,
}: {
  currentUser: PublicUser;
  office?: OfficeProfile | null;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
  onSubViewChange?: (label: string | null) => void;
  onNavigate?: (section: SectionKey, filter?: NavigationFilter) => void;
  navFilter?: NavigationFilter | null;
}) {
  const { lang, t } = useI18n();
  const [requests, setRequests] = useState<EnrichedRequest[]>([]);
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
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [documents, setDocuments] = useState<ProtectedDocument[]>([]);
  const [staff, setStaff] = useState<RequestStaffOption[]>([]);
  const [rbacMeta, setRbacMeta] = useState<{
    countryScope: string | null;
    fieldMasking: {
      hideClientPhones: boolean;
      hideSponsorDetails: boolean;
      hideFinancialAmounts: boolean;
    };
  }>({
    countryScope: null,
    fieldMasking: {
      hideClientPhones: false,
      hideSponsorDetails: false,
      hideFinancialAmounts: false,
    },
  });

  const [exportingQuickPdf, setExportingQuickPdf] = useState(false);
  const [addProfessionTarget, setAddProfessionTarget] = useState<{
    id: string;
    code: string;
    customerName: string;
  } | null>(null);

  // Step 2: Instant Search, Structured Filters & Smart Filter State
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | RequestStatus>("ALL");
  const [professionFilter, setProfessionFilter] = useState<string>("ALL");
  const [nationalityFilter, setNationalityFilter] = useState<string>("ALL");
  const [staffFilter, setStaffFilter] = useState<string>("ALL");
  const [clientTypeFilter, setClientTypeFilter] = useState<"ALL" | "INDIVIDUAL" | "COMPANY">("ALL");
  const [activePresets, setActivePresets] = useState<SmartPresetKey[]>([]);
  const [naturalInput, setNaturalInput] = useState("");
  const [smartChips, setSmartChips] = useState<SmartFilterChip[]>([]);
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [targetGlowActive, setTargetGlowActive] = useState(false);
  const resultsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!navFilter || (!navFilter.metric && !navFilter.highlight && !navFilter.status && !navFilter.role && !navFilter.q)) {
      return;
    }
    setTargetGlowActive(true);
    const scrollTimer = window.setTimeout(() => {
      resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
    const glowTimer = window.setTimeout(() => {
      setTargetGlowActive(false);
    }, 2800);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(glowTimer);
    };
  }, [navFilter?.metric, navFilter?.highlight, navFilter?.status, navFilter?.role, navFilter?.q]);

  // Operational Modals State (Steps 3 & 4)
  const [archiveModalReq, setArchiveModalReq] = useState<EnrichedRequest | null>(null);
  const [deleteRequestTarget, setDeleteRequestTarget] = useState<EnrichedRequest | null>(null);
  const [deletingRequest, setDeletingRequest] = useState(false);
  const [editRequestTarget, setEditRequestTarget] = useState<EnrichedRequest | null>(null);
  const [nominateTarget, setNominateTarget] = useState<{ request: EnrichedRequest; lineItem: RequestLineItem } | null>(null);
  const [attachmentsModalReq, setAttachmentsModalReq] = useState<EnrichedRequest | null>(null);
  const [whatsAppModalReq, setWhatsAppModalReq] = useState<EnrichedRequest | null>(null);
  const [printPreview, setPrintPreview] = useState<{ title: string; html: string; fileName: string } | null>(null);
  const [quickViewCandidate, setQuickViewCandidate] = useState<any | null>(null);
  const [quickViewDocs, setQuickViewDocs] = useState<ProtectedDocument[]>([]);
  const [showTransferMenu, setShowTransferMenu] = useState(false);
  const transferMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showTransferMenu) return;
    const onDocClick = (e: MouseEvent) => {
      if (transferMenuRef.current && !transferMenuRef.current.contains(e.target as Node)) {
        setShowTransferMenu(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [showTransferMenu]);

  const handleQuickViewCandidate = async (candidateId: string, candidateCode?: string) => {
    try {
      const res = await apiRequest<{ candidates: any[]; documents: ProtectedDocument[] }>("/candidates");
      const found =
        res.candidates.find((c) => c.id === candidateId) ||
        (candidateCode ? res.candidates.find((c) => c.code === candidateCode) : undefined);
      if (!found) {
        onToast("error", t("تعذر العثور على ملف المرشح", "Candidate profile not found"));
        return;
      }
      setQuickViewCandidate(found);
      setQuickViewDocs((res.documents || []).filter((d) => d.entityId === found.id));
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تحميل ملف المرشح", "Failed to load candidate profile"));
    }
  };

  const [showCreate, setShowCreate] = useState(navFilter?.action === "create");
  const [showExcelImport, setShowExcelImport] = useState(false);
  const [showBulk, setShowBulk] = useState(false);

  useEffect(() => {
    if (navFilter?.action === "create") {
      setShowCreate(true);
    }
  }, [navFilter]);
  const [showDocModal, setShowDocModal] = useState(false);
  const [docModalTab, setDocModalTab] = useState<"import" | "attach">("import");
  const [adjustTarget, setAdjustTarget] = useState<{ request: EnrichedRequest; lineItem: RequestLineItem } | null>(null);

  const [newReq, setNewReq] = useState({
    customerId: "",
    priority: "MEDIUM" as "LOW" | "MEDIUM" | "HIGH" | "URGENT",
    notes: "",
    lineItems: [
      {
        profession: "عاملة منزلية",
        nationality: "الفلبين",
        orq: 1,
        religion: "مسلمة",
        maxSalarySar: 1600,
        requireGccExperience: false,
        minHeightCm: "",
        maxHeightCm: "",
        minWeightKg: "",
        maxWeightKg: "",
        serviceDeliveryType: "" as "" | "HOME_SERVICE" | "SALON_ONLY" | "MULTI",
      },
    ],
  });

  const [adjustForm, setAdjustForm] = useState({
    mode: "REDUCTION" as "REDUCTION" | "ADDITION",
    amount: "1",
    reason: "",
  });

  const [bulkRaw, setBulkRaw] = useState("");

  // Smart Multi-File PDF / Excel Import State
  const [queuedFiles, setQueuedFiles] = useState<QueuedSourceFile[]>([]);
  const [parsingDoc, setParsingDoc] = useState(false);
  const [smartRows, setSmartRows] = useState<SmartImportRow[]>([]);
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(new Set());
  const [previewFilter, setPreviewFilter] = useState<"all" | "missing" | "vacant">("all");
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [rawTextPreview, setRawTextPreview] = useState("");
  const [submittingDocImport, setSubmittingDocImport] = useState(false);

  // Batch-Fill Controls for Empty Fields (Single or Multiple Files)
  const [batchNationality, setBatchNationality] = useState("الفلبين");
  const [batchLocation, setBatchLocation] = useState("");
  const [batchOfficer, setBatchOfficer] = useState(currentUser.fullName);

  // Conflict Detection Modal State
  const [conflicts, setConflicts] = useState<ImportConflictItem[]>([]);
  const [showConflictModal, setShowConflictModal] = useState(false);

  // Attach Document to Existing Request State
  const [attachRequestId, setAttachRequestId] = useState("");
  const [attachDocType, setAttachDocType] = useState<"REQUEST_FILE" | "OTHER">("REQUEST_FILE");
  const [attachFile, setAttachFile] = useState<File | null>(null);
  const [uploadingAttach, setUploadingAttach] = useState(false);

  const perms = new Set(currentUser.permissions);
  const canManage = currentUser.isOfficeOwner || perms.has("requests:manage");
  const hideClientPhones = rbacMeta.fieldMasking.hideClientPhones;
  const hideFinancialAmounts = rbacMeta.fieldMasking.hideFinancialAmounts;

  const qLabel = (k: keyof typeof QUANTITY_LABELS) => (lang === "ar" ? QUANTITY_LABELS[k].ar : QUANTITY_LABELS[k].en);

  const load = async (fresh = false) => {
    try {
      const res = await apiRequest<{
        requests: EnrichedRequest[];
        customers: CustomerRecord[];
        documents?: ProtectedDocument[];
        staff?: RequestStaffOption[];
        rbac?: {
          countryScope: string | null;
          fieldMasking: {
            hideClientPhones: boolean;
            hideSponsorDetails: boolean;
            hideFinancialAmounts: boolean;
          };
        };
      }>("/requests", fresh ? { skipOfflineCache: true } : undefined);
      const safeRequests = Array.isArray(res?.requests) ? res.requests : [];
      const safeCustomers = Array.isArray(res?.customers) ? res.customers : [];
      setRequests(safeRequests);
      setCustomers(safeCustomers);
      setDocuments(Array.isArray(res?.documents) ? res.documents : []);
      setStaff(Array.isArray(res?.staff) ? res.staff : []);
      if (res?.rbac) {
        setRbacMeta(res.rbac);
        if (res.rbac.countryScope) {
          setNewReq((prev) => ({
            ...prev,
            lineItems: prev.lineItems.map((li) => ({ ...li, nationality: res.rbac!.countryScope! })),
          }));
        }
      }
      if (!newReq.customerId && safeCustomers.length > 0) {
        setNewReq((prev) => ({ ...prev, customerId: safeCustomers[0].id }));
      }
      if (!attachRequestId && safeRequests.length > 0) {
        setAttachRequestId(safeRequests[0].id);
      }
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تحميل الطلبات", "Failed to load requests"));
    }
  };

  useEffect(() => {
    void load();
  }, []);

  useAutoSync(() => void load(true), ["requests", "customers", "candidates", "matching"]);

  // Auto-scroll and expand highlighted request when navigated from Global Search or Dashboard
  useEffect(() => {
    if (!navFilter?.highlight || requests.length === 0) return;
    const match = requests.find((r) => matchesHighlight([r.id, r.code, r.customerName], navFilter.highlight));
    if (match) setActiveExpandedId(match.id);
    const timer = window.setTimeout(() => {
      const el = document.querySelector('[data-highlight-target="true"]');
      if (el instanceof HTMLElement) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [navFilter?.highlight, requests]);

  useEffect(() => {
    if (showDocModal) {
      onSubViewChange?.(
        docModalTab === "import"
          ? t("استيراد ذكي (PDF / Excel)", "Smart Import (PDF / Excel)")
          : t("إرفاق مستند لطلب", "Attach Request Document")
      );
    } else if (showCreate) {
      onSubViewChange?.(t("طلب استقدام جديد", "New Request"));
    } else if (showBulk) {
      onSubViewChange?.(t("لصق مجمع (CSV)", "Paste Bulk (CSV)"));
    } else if (archiveModalReq) {
      onSubViewChange?.(`${archiveModalReq.code} · ${t("أرشيف النسخ", "Archived Revisions")}`);
    } else if (editRequestTarget) {
      onSubViewChange?.(`${editRequestTarget.code} · ${t("تعديل الطلب", "Edit Request")}`);
    } else if (attachmentsModalReq) {
      onSubViewChange?.(`${attachmentsModalReq.code} · ${t("مستندات الطلب", "Request Attachments")}`);
    } else if (nominateTarget) {
      onSubViewChange?.(`${nominateTarget.request.code} · ${t("ترشيح مرشح معتمد", "Nominate Approved Candidate")}`);
    } else {
      onSubViewChange?.(null);
    }
    return () => onSubViewChange?.(null);
  }, [
    showDocModal,
    docModalTab,
    showCreate,
    showBulk,
    archiveModalReq,
    editRequestTarget,
    attachmentsModalReq,
    nominateTarget,
    lang,
  ]);

  // Dynamic Filter Dropdown Options populated from live requests
  const dynamicProfessions = useMemo(() => {
    const set = new Set<string>();
    for (const r of requests) {
      for (const li of r.lineItems) {
        if (li.profession.trim()) set.add(li.profession.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "ar"));
  }, [requests]);

  const dynamicNationalities = useMemo(() => {
    const set = new Set<string>();
    for (const r of requests) {
      for (const li of r.lineItems) {
        if (li.nationality.trim()) set.add(li.nationality.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "ar"));
  }, [requests]);

  const dynamicStaffOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const st of staff) {
      map.set(st.id, st.fullName);
    }
    for (const r of requests) {
      const label = (r.officerName || r.assignedUserName || "").trim();
      if (label && !Array.from(map.values()).includes(label)) {
        map.set(`name:${label}`, label);
      }
    }
    return Array.from(map.entries()).map(([value, label]) => ({ value, label }));
  }, [staff, requests]);

  const dynamicCities = useMemo(() => {
    const set = new Set<string>();
    for (const r of requests) {
      if (r.location?.trim()) set.add(r.location.trim());
      if (r.customerCity?.trim()) set.add(r.customerCity.trim());
    }
    return Array.from(set);
  }, [requests]);

  // Base list respecting Dashboard/Global Search navFilter
  const navScopedRequests = useMemo(() => {
    return requests.filter((r) => {
      if (navFilter?.highlight) {
        return matchesHighlight([r.id, r.code, r.customerName], navFilter.highlight);
      }
      if (navFilter?.status === "ACTIVE" && ["COMPLETED", "CANCELLED"].includes(r.status)) {
        return false;
      }
      if (navFilter?.role || navFilter?.metric) {
        return r.lineItems.some((li) => {
          const roleOk = navFilter.role
            ? matchesRoleFilter(li.profession, navFilter.role, navFilter.roleAliases)
            : true;
          const metricOk = navFilter.metric ? li.quantities[navFilter.metric] > 0 : true;
          return roleOk && metricOk;
        });
      }
      return true;
    });
  }, [requests, navFilter]);

  // Live Preset Counts over navScopedRequests
  const presetCounts = useMemo<Record<SmartPresetKey, number>>(() => {
    return {
      hasRemaining: navScopedRequests.filter((r) => matchesPreset(r, "hasRemaining")).length,
      readyToMatch: navScopedRequests.filter((r) => matchesPreset(r, "readyToMatch")).length,
      corporateMultiLine: navScopedRequests.filter((r) => matchesPreset(r, "corporateMultiLine")).length,
      overdueFollowUp: navScopedRequests.filter((r) => matchesPreset(r, "overdueFollowUp")).length,
    };
  }, [navScopedRequests]);

  // Unified Filtered Requests (Instant Search + Structured Filters + Smart Presets + Smart Chips)
  const visibleRequests = useMemo(() => {
    const normSearch = normalizeArabicSearch(searchQuery);
    const searchTokens = normSearch ? normSearch.split(" ").filter(Boolean) : [];

    return navScopedRequests.filter((r) => {
      if (statusFilter !== "ALL" && r.status !== statusFilter) return false;
      if (clientTypeFilter !== "ALL" && r.customerType !== clientTypeFilter) return false;
      if (
        professionFilter !== "ALL" &&
        !r.lineItems.some((li) => li.profession.trim() === professionFilter)
      ) {
        return false;
      }
      if (
        nationalityFilter !== "ALL" &&
        !r.lineItems.some((li) => li.nationality.trim() === nationalityFilter)
      ) {
        return false;
      }
      if (staffFilter !== "ALL") {
        if (staffFilter.startsWith("name:")) {
          const expected = normalizeArabicSearch(staffFilter.slice(5));
          const actual = normalizeArabicSearch(r.officerName || r.assignedUserName);
          if (!actual.includes(expected)) return false;
        } else if (r.assignedUserId !== staffFilter) {
          return false;
        }
      }
      for (const preset of activePresets) {
        if (!matchesPreset(r, preset)) return false;
      }
      for (const chip of smartChips) {
        if (!matchesSmartChip(r, chip)) return false;
      }
      if (searchTokens.length > 0) {
        const haystack = buildRequestSearchHaystack(r);
        if (!searchTokens.every((tok) => haystack.includes(tok))) return false;
      }
      return true;
    });
  }, [
    navScopedRequests,
    searchQuery,
    statusFilter,
    clientTypeFilter,
    professionFilter,
    nationalityFilter,
    staffFilter,
    activePresets,
    smartChips,
  ]);

  const hasActiveLocalFilters =
    Boolean(searchQuery.trim()) ||
    statusFilter !== "ALL" ||
    professionFilter !== "ALL" ||
    nationalityFilter !== "ALL" ||
    staffFilter !== "ALL" ||
    clientTypeFilter !== "ALL" ||
    activePresets.length > 0 ||
    smartChips.length > 0;

  const resetAllFilters = () => {
    setSearchQuery("");
    setStatusFilter("ALL");
    setProfessionFilter("ALL");
    setNationalityFilter("ALL");
    setStaffFilter("ALL");
    setClientTypeFilter("ALL");
    setActivePresets([]);
    setSmartChips([]);
    setNaturalInput("");
  };

  const togglePreset = (key: SmartPresetKey) => {
    setActivePresets((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const applyNaturalQuery = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    const parsed = parseNaturalRequestQuery(clean, {
      staffNames: dynamicStaffOptions.map((s) => s.label),
      customerNames: requests.map((r) => r.customerName),
      extraProfessions: dynamicProfessions,
      extraNationalities: dynamicNationalities,
      extraCities: dynamicCities,
    });
    if (parsed.length === 0) {
      onToast(
        "info",
        t("لم يتم التعرف على معيار محدد — جرب صياغة مثل «طلبات مفتوحة سائق خاص»", "No criteria recognized — try e.g. 'open private driver'")
      );
      return;
    }
    setSmartChips((prev) => {
      const existingIds = new Set(prev.map((c) => c.id));
      const merged = [...prev];
      for (const chip of parsed) {
        if (!existingIds.has(chip.id)) merged.push(chip);
      }
      return merged;
    });
    setNaturalInput("");
  };

  const handlePrintRequest = (req: EnrichedRequest) => {
    const html = buildRequestWorkOrderPrintHtml({
      request: req,
      office,
      lang,
      hideClientPhones,
      hideFinancialAmounts,
    });
    setPrintPreview({
      title: `${req.code} · ${t("أمر عمل وملخص طلب الاستقدام", "Recruitment Request Work Order")}`,
      html,
      fileName: `wasit-request-${req.code}`,
    });
  };

  const handleConfirmDeleteRequest = async () => {
    if (!deleteRequestTarget) return;
    const target = deleteRequestTarget;
    setDeletingRequest(true);
    try {
      await apiRequest(`/requests/${target.id}`, {
        method: "DELETE",
        skipOfflineQueue: true,
      });
      setDeleteRequestTarget(null);
      setRequests((prev) => prev.filter((r) => r.id !== target.id));
      onToast("success", t("تم نقل طلب الاستقدام إلى سلة المهملات", "Recruitment request moved to Recycle Bin"));
      await load(true);
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر حذف طلب الاستقدام", "Failed to delete request"));
    } finally {
      setDeletingRequest(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/requests", {
        method: "POST",
        body: {
          customerId: newReq.customerId,
          priority: newReq.priority,
          notes: newReq.notes || null,
          lineItems: newReq.lineItems.map((li) => ({
            profession: li.profession,
            nationality: li.nationality,
            orq: Number(li.orq),
            religion: li.religion || null,
            maxSalarySar: li.maxSalarySar ? Number(li.maxSalarySar) : null,
            requireGccExperience: li.requireGccExperience,
            minHeightCm: li.minHeightCm ? Number(li.minHeightCm) : null,
            maxHeightCm: li.maxHeightCm ? Number(li.maxHeightCm) : null,
            minWeightKg: li.minWeightKg ? Number(li.minWeightKg) : null,
            maxWeightKg: li.maxWeightKg ? Number(li.maxWeightKg) : null,
            serviceDeliveryType: isBeautyOrSalonProfession(li.profession)
              ? li.serviceDeliveryType || null
              : null,
          })),
        },
      });
      setShowCreate(false);
      onToast("success", t("تم إنشاء طلب الاستقدام بنجاح", "Recruitment request created"));
      await load(true);
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر إنشاء الطلب", "Failed to create request"));
    }
  };

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    try {
      await apiRequest(
        `/requests/${adjustTarget.request.id}/line-items/${adjustTarget.lineItem.id}/adjust-quantity`,
        {
          method: "POST",
          body: {
            mode: adjustForm.mode,
            amount: Number(adjustForm.amount),
            reason: adjustForm.reason,
          },
        }
      );
      setAdjustTarget(null);
      setAdjustForm({ mode: "REDUCTION", amount: "1", reason: "" });
      onToast("success", t("تم تعديل الكمية وتحديث حالة الطلب بدقة", "Quantity updated accurately"));
      await load(true);
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تعديل الكمية", "Quantity adjustment failed"));
    }
  };

  const parseBulkRows = (raw: string) => {
    return raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const parts = line.split(/[,\t]/).map((p) => p.trim());
        const type: "INDIVIDUAL" | "COMPANY" =
          parts[1]?.toUpperCase() === "COMPANY" ? "COMPANY" : "INDIVIDUAL";
        return {
          customerName: parts[0] || "",
          customerType: type,
          identifier: parts[2] || "",
          phone: parts[3] || "",
          city: parts[4] || "جدة",
          profession: parts[5] || "",
          nationality: parts[6] || "",
          orq: Math.max(1, Number(parts[7]) || 1),
        };
      })
      .filter((r) => r.customerName && r.identifier && r.profession && r.nationality);
  };

  const parsedBulk = parseBulkRows(bulkRaw);

  const handleBulkSubmit = async () => {
    if (parsedBulk.length === 0) {
      onToast("error", t("لا توجد صفوف صالحة للاستيراد", "No valid rows to import"));
      return;
    }
    try {
      const res = await apiRequest<{
        createdRequests: string[];
        createdCustomers: number;
        reusedCustomers: number;
        skippedDuplicates?: number;
        skippedDetails?: Array<{ customerName: string; identifier: string; profession: string; nationality: string }>;
      }>("/requests/bulk-import", {
        method: "POST",
        body: { rows: parsedBulk },
      });
      // Immediately clear input area so subsequent openings never re-import old rows
      setBulkRaw("");
      setShowBulk(false);
      const skipped = res.skippedDuplicates || 0;
      if (res.createdRequests.length === 0 && skipped > 0) {
        onToast(
          "info",
          t(
            `تم تجاهل ${skipped} سجل مكرر لأنها موجودة مسبقاً في النظام ولم يتم إنشاء طلبات جديدة.`,
            `Skipped ${skipped} duplicate row(s) already present in the system; no new requests were created.`
          )
        );
      } else if (skipped > 0) {
        onToast(
          "success",
          t(
            `تم استيراد ${res.createdRequests.length} طلب استقدام (${res.createdCustomers} عميل جديد، ${res.reusedCustomers} عميل مطابق) وتم تخطي ${skipped} سجل مكرر تلقائياً.`,
            `Imported ${res.createdRequests.length} request(s) (${res.createdCustomers} new, ${res.reusedCustomers} reused) and automatically skipped ${skipped} duplicate(s).`
          )
        );
      } else {
        onToast(
          "success",
          t(
            `تم استيراد ${res.createdRequests.length} طلب استقدام (${res.createdCustomers} عميل جديد، ${res.reusedCustomers} عميل مطابق).`,
            `Imported ${res.createdRequests.length} requests (${res.createdCustomers} new customers, ${res.reusedCustomers} reused).`
          )
        );
      }
      await load(true);
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("فشل الاستيراد المجمع", "Bulk import failed"));
    }
  };

  const resetDocImportState = () => {
    setQueuedFiles([]);
    setSmartRows([]);
    setSelectedRowIds(new Set());
    setPreviewFilter("all");
    setParseWarnings([]);
    setRawTextPreview("");
    setConflicts([]);
    setShowConflictModal(false);
  };

  const handleSelectImportFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    if (fileList.length === 0) return;

    setParsingDoc(true);
    const newQueued: QueuedSourceFile[] = [];
    const newRows: SmartImportRow[] = [];
    const newWarnings: string[] = [];
    const previews: string[] = [];

    try {
      for (const file of fileList) {
        if (!/\.(pdf|xlsx|xls|csv)$/i.test(file.name)) {
          onToast("error", t(`صيغة غير مدعومة: ${file.name}`, `Unsupported format: ${file.name}`));
          continue;
        }
        if (file.size > 5 * 1024 * 1024) {
          onToast("error", t(`حجم الملف يتجاوز 5MB: ${file.name}`, `File exceeds 5MB: ${file.name}`));
          continue;
        }
        const contentBase64 = await fileToBase64(file);
        const parsed = await apiRequest<SmartDocumentParseResult>("/requests/parse-document", {
          method: "POST",
          body: { fileName: file.name, contentBase64 },
        });
        newQueued.push({
          fileName: file.name,
          mimeType: file.type || "application/octet-stream",
          contentBase64,
          sizeBytes: file.size,
          format: parsed.format,
          templateType: parsed.templateType,
          rowCount: parsed.rows.length,
        });
        newRows.push(...parsed.rows);
        if (parsed.warnings.length > 0) newWarnings.push(...parsed.warnings.map((w) => `[${file.name}] ${w}`));
        if (parsed.rawTextPreview) previews.push(`--- ${file.name} ---\n${parsed.rawTextPreview}`);
      }

      if (newQueued.length > 0) {
        setQueuedFiles((prev) => [...prev, ...newQueued]);
        setSmartRows((prev) => [...prev, ...newRows]);
        setParseWarnings((prev) => [...prev, ...newWarnings]);
        setRawTextPreview((prev) => [prev, ...previews].filter(Boolean).join("\n\n"));

        const missingNatCount = newRows.filter((r) => !r.nationality.trim()).length;
        onToast(
          missingNatCount > 0 ? "info" : "success",
          missingNatCount > 0
            ? t(
              `تم تحليل ${newQueued.length} ملف واستخراج ${newRows.length} صفاً — يوجد ${missingNatCount} صف بدون جنسية يمكنك تعبئتها بضغطة واحدة أدناه.`,
              `Parsed ${newQueued.length} file(s), ${newRows.length} rows — ${missingNatCount} rows missing nationality.`
            )
            : t(
              `تم تحليل ${newQueued.length} ملف واستخراج ${newRows.length} صفاً بنجاح.`,
              `Parsed ${newQueued.length} file(s) and extracted ${newRows.length} rows.`
            )
        );
      }
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تحليل الملفات", "Failed to parse files"));
    } finally {
      setParsingDoc(false);
      e.target.value = "";
    }
  };

  const handleRemoveQueuedFile = (fileName: string) => {
    setQueuedFiles((prev) => prev.filter((f) => f.fileName !== fileName));
    setSmartRows((prev) => prev.filter((r) => r.sourceFileName !== fileName));
  };

  const updateSmartRow = (rowId: string, patch: Partial<SmartImportRow>) => {
    setSmartRows((prev) =>
      prev.map((row) => {
        if (row.rowId !== rowId) return row;
        const next = { ...row, ...patch };
        return { ...next, missingFields: recomputeMissingFields(next) };
      })
    );
  };

  const handleApplyBatchField = (
    field: "nationality" | "location" | "officer",
    value: string,
    scope: "selected" | "empty_all" | "all"
  ) => {
    const clean = value.trim();
    if (!clean) {
      onToast("error", t("يرجى إدخال أو اختيار القيمة أولاً", "Please enter or select a value first"));
      return;
    }
    let updatedCount = 0;
    setSmartRows((prev) =>
      prev.map((row) => {
        const matches =
          scope === "all" ||
          (scope === "selected" && selectedRowIds.has(row.rowId)) ||
          (scope === "empty_all" && !row[field].trim());
        if (!matches) return row;
        updatedCount++;
        const next = { ...row, [field]: clean };
        return { ...next, missingFields: recomputeMissingFields(next) };
      })
    );
    if (updatedCount > 0) {
      onToast(
        "success",
        t(`تم تطبيق القيمة على ${updatedCount} صفاً عبر الملفات المرفوعة`, `Applied to ${updatedCount} rows`)
      );
    } else {
      onToast("info", t("لا توجد صفوف مطابقة للتحديث", "No matching rows to update"));
    }
  };

  const executeSmartImport = async (conflictResolution: "UPDATE" | "ARCHIVE_AND_REPLACE" | "SKIP_CONFLICTS") => {
    setSubmittingDocImport(true);
    try {
      const res = await apiRequest<{
        createdRequests: string[];
        updatedRequests: string[];
        archivedRequests: string[];
        skippedRequests: string[];
        createdCustomers: number;
        reusedCustomers: number;
        createdCandidates: number;
        updatedCandidates: number;
        createdProcedures: number;
        updatedProcedures: number;
        attachedDocumentsCount: number;
      }>("/requests/smart-import", {
        method: "POST",
        body: {
          rows: smartRows,
          conflictResolution,
          sourceDocuments: queuedFiles.map((f) => ({
            fileName: f.fileName,
            mimeType: f.mimeType,
            contentBase64: f.contentBase64,
          })),
        },
      });

      setShowConflictModal(false);
      setShowDocModal(false);
      resetDocImportState();

      const parts: string[] = [];
      if (res.createdRequests.length > 0) parts.push(t(`${res.createdRequests.length} طلب جديد`, `${res.createdRequests.length} new requests`));
      if (res.updatedRequests.length > 0) parts.push(t(`${res.updatedRequests.length} طلب محدّث`, `${res.updatedRequests.length} updated requests`));
      if (res.archivedRequests.length > 0) parts.push(t(`${res.archivedRequests.length} نسخة مؤرشفة`, `${res.archivedRequests.length} archived`));
      if (res.createdCandidates + res.updatedCandidates > 0) {
        parts.push(t(`${res.createdCandidates + res.updatedCandidates} مرشحة`, `${res.createdCandidates + res.updatedCandidates} candidates`));
      }
      if (res.createdProcedures + res.updatedProcedures > 0) {
        parts.push(t(`${res.createdProcedures + res.updatedProcedures} إجراء خارجي`, `${res.createdProcedures + res.updatedProcedures} procedures`));
      }
      if (res.skippedRequests.length > 0) parts.push(t(`تخطي ${res.skippedRequests.length} مكرر`, `skipped ${res.skippedRequests.length}`));

      onToast(
        "success",
        t(
          `تم الاستيراد الذكي بنجاح: ${parts.join(" · ")} وحفظ الملفات في الخزنة المحمية.`,
          `Smart import complete: ${parts.join(" · ")} and archived in Vault.`
        )
      );
      await load(true);
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("فشل الاستيراد الذكي", "Smart import failed"));
    } finally {
      setSubmittingDocImport(false);
    }
  };

  const handleStartSmartImport = async () => {
    const validRows = smartRows.filter((r) => r.customerName.trim());
    if (validRows.length === 0) {
      onToast("error", t("يرجى التأكد من وجود اسم العميل في صف واحد على الأقل", "At least one row must have a customer name"));
      return;
    }

    setSubmittingDocImport(true);
    try {
      const check = await apiRequest<{ conflicts: ImportConflictItem[] }>("/requests/check-conflicts", {
        method: "POST",
        body: { rows: validRows },
      });
      if (check.conflicts && check.conflicts.length > 0) {
        setConflicts(check.conflicts);
        setShowConflictModal(true);
        setSubmittingDocImport(false);
        return;
      }
      await executeSmartImport("UPDATE");
    } catch (err) {
      setSubmittingDocImport(false);
      onToast("error", err instanceof ApiError ? err.message : t("تعذر فحص التعارضات", "Conflict check failed"));
    }
  };

  const handleAttachDocumentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attachRequestId || !attachFile) {
      onToast("error", t("يرجى اختيار طلب الاستقدام والملف المراد إرفاقه", "Select a request and file"));
      return;
    }
    if (attachFile.size > 5 * 1024 * 1024) {
      onToast("error", t("حجم الملف يتجاوز 5MB", "File size exceeds 5MB"));
      return;
    }
    setUploadingAttach(true);
    try {
      const contentBase64 = await fileToBase64(attachFile);
      await apiRequest("/documents/upload", {
        method: "POST",
        body: {
          entityType: "REQUEST",
          entityId: attachRequestId,
          docType: attachDocType,
          fileName: attachFile.name,
          mimeType: attachFile.type || "application/octet-stream",
          contentBase64,
        },
      });
      setAttachFile(null);
      setShowDocModal(false);
      onToast("success", t("تم إرفاق المستند وحفظه في الخزنة المحمية بنجاح", "Document attached & stored in Protected Vault"));
      await load(true);
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر رفع المستند", "Document upload failed"));
    } finally {
      setUploadingAttach(false);
    }
  };

  const handleDownloadExcelTemplate = async () => {
    try {
      await downloadProtectedFile("/requests/excel-template", "wasit-recruitment-stages-template.xlsx");
      onToast("success", t("تم تحميل قالب مراحل الاستقدام (Excel) بنجاح", "Recruitment stages Excel template downloaded"));
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تحميل القالب", "Failed to download template"));
    }
  };

  const handleExportStagesExcel = async () => {
    try {
      await downloadProtectedFile("/requests/export-stages-excel", "wasit-recruitment-stages-export.xlsx");
      onToast("success", t("تم تصدير جدول مراحل الاستقدام بصيغة Excel بنجاح", "Exported stages workbook to Excel"));
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر التصدير", "Export failed"));
    }
  };

  const handleQuickExportPdf = async () => {
    if (visibleRequests.length === 0) {
      onToast(
        "info",
        t("لا توجد طلبات استقدام معروضة حالياً لتصديرها.", "No recruitment requests currently visible to export.")
      );
      return;
    }

    setExportingQuickPdf(true);
    try {
      const rows = visibleRequests.map((req) => {
        const totals = computeRequestTotals(req);
        const professions = Array.from(
          new Set(req.lineItems.map((li) => localizeProfession(li.profession, lang)).filter(Boolean))
        );
        const nationalities = Array.from(
          new Set(req.lineItems.map((li) => localizeNationality(li.nationality, lang)).filter(Boolean))
        );
        return {
          code: req.code,
          customerName: req.customerName,
          customerType: req.customerType,
          status: req.status,
          priority: req.priority,
          assignedUserName: req.officerName || req.assignedUserName,
          createdAt: req.createdAt,
          jobOrderDate: req.jobOrderDate,
          ...totals,
          professions,
          nationalities,
        };
      });

      const filterSummaryAr = hasActiveLocalFilters
        ? `نطاق مفلتر (${visibleRequests.length} من أصل ${navScopedRequests.length} طلب استقدام)`
        : `جميع طلبات الاستقدام الحالية (${visibleRequests.length} طلب)`;
      const filterSummaryEn = hasActiveLocalFilters
        ? `Filtered View (${visibleRequests.length} of ${navScopedRequests.length} recruitment requests)`
        : `All Active Recruitment Requests (${visibleRequests.length} requests)`;

      const html = buildRequestsSummaryPrintHtml({
        requests: rows,
        office,
        lang,
        filterSummaryAr,
        filterSummaryEn,
        preparedByName: currentUser.fullName,
        showStamp: true,
      });

      const dateStr = new Date().toISOString().slice(0, 10);
      await downloadPdfFromPrintHtml(html, `wasit-requests-summary-${dateStr}`);
      onToast(
        "success",
        t(
          "تم تنزيل ملخص حالة طلبات الاستقدام بصيغة PDF بتنسيق مكتب وسيط الرسمي بنجاح.",
          "Recruitment requests status summary PDF downloaded in official WASIT letterhead format."
        )
      );
    } catch {
      onToast(
        "error",
        t("تعذر إنشاء ملف PDF للملخص السريع. يرجى المحاولة مجدداً.", "Failed to generate quick summary PDF.")
      );
    } finally {
      setExportingQuickPdf(false);
    }
  };

  const handleDownloadRequestDoc = async (doc: ProtectedDocument) => {
    try {
      await downloadProtectedFile(`/documents/${doc.id}/download`, doc.fileName);
      onToast("success", t("تم تحميل المستند وتسجيل الوصول في سجل التدقيق", "Document downloaded & audited"));
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تحميل المستند", "Download failed"));
    }
  };

  // Compute live diagnostics over smartRows
  const emptyCounts = {
    nationality: smartRows.filter((r) => !r.nationality.trim()).length,
    location: smartRows.filter((r) => !r.location.trim()).length,
    officer: smartRows.filter((r) => !r.officer.trim()).length,
    jobOrderDate: smartRows.filter((r) => !r.jobOrderDate.trim()).length,
    specialization: smartRows.filter((r) => !r.specialization.trim()).length,
    candidateName: smartRows.filter((r) => !r.candidateName.trim()).length,
    visaNo: smartRows.filter((r) => !r.visaNo.trim()).length,
  };
  const namedCandidatesCount = smartRows.filter((r) => r.candidateName.trim() || r.candidateNumber.trim()).length;
  const proceduresCount = smartRows.filter((r) => r.procedures.trim() || r.visaNo.trim() || r.deployment.trim()).length;
  const uniqueCustomersCount = new Set(smartRows.map((r) => r.customerName.trim().toLowerCase()).filter(Boolean)).size;

  const filteredSmartRows = smartRows.filter((r) => {
    if (previewFilter === "missing") {
      return !r.nationality.trim() || !r.location.trim() || !r.specialization.trim() || !r.customerName.trim();
    }
    if (previewFilter === "vacant") {
      return !r.candidateName.trim();
    }
    return true;
  });

  const toggleSelectRow = (rowId: string) => {
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  };

  return (
    <div>
      <PageHeader
        compact={Boolean(navFilter || hasActiveLocalFilters)}
        title={t("طلبات الاستقدام ومتابعة الأعداد والمراحل", "Recruitment Requests, Quotas & Stages")}
        subtitle={t(
          "إدارة الطلبات متعددة البنود مع تتبع فوري لحالة الأعداد (المطلوب أصلاً، الملغي، الفعلي، المحجوز، قيد الإجراء، المسلّم، والمتبقي) ورفع ملفات مراحل الاستقدام PDF و Excel.",
          "Manage multi-line recruitment orders with clear quota tracking (Requested, Cancelled, Net Needed, Allocated, In Progress, Delivered, Remaining) and smart PDF/Excel stage imports."
        )}
        primaryAction={
          canManage ? (
            <button type="button" data-guide-id="req-new-request" onClick={() => setShowCreate(true)} className={`${BTN_TEAL} w-full sm:w-auto`}>
              <Plus className="w-4 h-4 shrink-0" />
              <span>{t("طلب استقدام جديد", "New Request")}</span>
            </button>
          ) : undefined
        }
        secondaryActions={
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              data-guide-id="req-quick-pdf"
              onClick={handleQuickExportPdf}
              disabled={exportingQuickPdf}
              data-tooltip={t(
                "تنزيل ملخص فوري لحالة طلبات الاستقدام الحالية كملف PDF بتنسيق مكتب وسيط الرسمي",
                "Download instant official WASIT letterhead PDF summary of current recruitment requests"
              )}
              className={`${BTN_PRIMARY} w-full sm:w-auto`}
            >
              {exportingQuickPdf ? (
                <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <FileText className="w-4 h-4 text-[#C9A227] shrink-0" />
              )}
              <span className="truncate">{exportingQuickPdf ? t("جارٍ التصدير...", "Exporting...") : t("تصدير سريع", "Quick Export")}</span>
              <span className="text-[10px] font-mono opacity-80 shrink-0" dir="ltr">
                PDF
              </span>
            </button>

            <div ref={transferMenuRef} className="relative w-full sm:w-auto">
              <button
                type="button"
                data-guide-id="req-transfer-menu"
                onClick={() => setShowTransferMenu((prev) => !prev)}
                className={`${BTN_SECONDARY} w-full sm:w-auto`}
              >
                <FileSpreadsheet className="w-4 h-4 text-teal-700 shrink-0" />
                <span className="truncate">{t("تصدير / استيراد", "Export / Import")}</span>
                <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${showTransferMenu ? "rotate-180" : ""}`} />
              </button>

              {showTransferMenu && (
                <div className="win11-glass-popover wasit-popover-enter absolute top-full mt-1.5 end-0 sm:end-auto sm:start-0 z-40 w-64 max-w-[calc(100vw-24px)] p-1.5 space-y-1 shadow-xl border border-slate-200 bg-white rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setShowTransferMenu(false);
                      void handleExportStagesExcel();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-slate-700 hover:bg-teal-50 hover:text-teal-800 transition-colors cursor-pointer text-start"
                  >
                    <Download className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    <span>{t("تصدير المراحل Excel", "Export Stages Excel")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowTransferMenu(false);
                      void exportStyledExcel({
                        filename: "wasit-requests",
                        sheetName: "طلبات الاستقدام",
                        title: "قائمة طلبات الاستقدام — وسيط التعاون",
                        columns: REQUEST_EXCEL_COLUMNS,
                        rows: visibleRequests.map((r) => {
                          const first = r.lineItems?.[0];
                          return {
                            code: r.code,
                            customerName: r.customerName,
                            customerPhone: (r as unknown as Record<string, unknown>).customerPhone || "",
                            profession: first ? localizeProfession(first.profession, lang) : "",
                            nationality: first ? localizeNationality(first.nationality, lang) : "",
                            quantity: r.lineItems?.reduce((acc, li) => acc + (li.quantities?.orq || 0), 0) || 1,
                            salarySar: first?.maxSalarySar || 1200,
                            city: r.location || "",
                            status: r.status,
                            notes: r.notes || "",
                          };
                        }),
                      }).then(() =>
                        onToast("success", t("تم تصدير طلبات الاستقدام بصيغة Excel (.xlsx)", "Requests exported to Excel"))
                      );
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-slate-700 hover:bg-teal-50 hover:text-teal-800 transition-colors cursor-pointer text-start"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    <span>{t("تصدير الطلبات (.xlsx)", "Export Requests (.xlsx)")}</span>
                  </button>
                  {canManage && (
                    <>
                      <div className="my-1 border-t border-slate-100" />
                      <button
                        type="button"
                        onClick={() => {
                          setShowTransferMenu(false);
                          setShowExcelImport(true);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-slate-700 hover:bg-teal-50 hover:text-teal-800 transition-colors cursor-pointer text-start"
                      >
                        <Upload className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                        <span>{t("استيراد طلبات Excel", "Import Requests Excel")}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowTransferMenu(false);
                          setDocModalTab("import");
                          setShowDocModal(true);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-slate-700 hover:bg-teal-50 hover:text-teal-800 transition-colors cursor-pointer text-start"
                      >
                        <FileUp className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                        <span>{t("رفع مستندات (PDF / Excel)", "Upload Documents (PDF / Excel)")}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowTransferMenu(false);
                          setShowBulk(true);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-slate-700 hover:bg-teal-50 hover:text-teal-800 transition-colors cursor-pointer text-start"
                      >
                        <Upload className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                        <span>{t("لصق مجمع (CSV)", "Paste Bulk (CSV)")}</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        }
      />

      {/* RBAC Country-Scoped Access Banner (Shown only for Country-Scoped Delegates) */}
      {rbacMeta.countryScope && (
        <div className="mb-4 px-4 py-2.5 rounded-xl border border-[#C9A227]/40 bg-amber-50/70 flex flex-wrap items-center justify-between gap-2 text-xs text-[#0F2933]">
          <div className="flex items-center gap-2 font-semibold">
            <ShieldAlert className="w-4 h-4 text-[#C9A227] shrink-0" />
            <span>
              {t(
                `نطاق الصلاحية الجغرافي مفعّل: تظهر الطلبات المرتبطة بدولة «${localizeNationality(rbacMeta.countryScope, "ar")}» فقط وفق صلاحيات دورك.`,
                `Country-Scoped RBAC Active: Displaying only requests linked to "${localizeNationality(rbacMeta.countryScope, "en")}".`
              )}
            </span>
          </div>
          {(hideClientPhones || hideFinancialAmounts) && (
            <span className="text-[11px] text-amber-800 font-medium">
              {t("تم تطبيق حجب البيانات الحساسة تلقائياً", "Sensitive field masking active")}
            </span>
          )}
        </div>
      )}

      {/* Step 2: Unified Instant Search, Multi-Criteria Filters & Smart Filter Bar */}
      <section
        data-guide-id="req-search-bar"
        aria-label={t("البحث والفلترة الذكية لطلبات الاستقدام", "Search and Smart Filters")}
        className="bg-white border border-slate-200 rounded-xl p-3 mb-3 space-y-2.5"
      >
        {/* Row 1: Instant Multi-Field Search + Natural Arabic Smart Query Parser + Filter Toggle */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-center">
          {/* Instant Multi-Field Search */}
          <div className="lg:col-span-5 relative">
            <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t(
                "بحث فوري: رمز الطلب REQ-...، العميل، المهنة، الجنسية، الشروط، المسؤول، أو اسم/رمز المرشح...",
                "Instant search: REQ code, client, role, nationality, notes, staff, or candidate..."
              )}
              className="w-full rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white ps-9 pe-24 py-2 text-xs sm:text-sm text-[#0F2933] placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 transition-colors"
            />
            <div className="absolute top-1/2 -translate-y-1/2 end-2 flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-500 tabular-nums whitespace-nowrap px-1.5">
                {visibleRequests.length} / {navScopedRequests.length}
              </span>
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  title={t("مسح البحث", "Clear search")}
                  aria-label={t("مسح البحث", "Clear search")}
                  className="w-6 h-6 rounded-md inline-flex items-center justify-center text-slate-500 hover:text-[#0F2933] hover:bg-slate-200/70 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Smart Filter Natural Arabic Query Input + Advanced Filter Toggle */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              applyNaturalQuery(naturalInput);
            }}
            className="lg:col-span-7 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
          >
            <div className="relative flex-1 min-w-0">
              <Wand2 className="w-4 h-4 text-[#0F766E] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <input
                type="text"
                value={naturalInput}
                onChange={(e) => setNaturalInput(e.target.value)}
                placeholder={t(
                  "الفلتر الذكي: اكتب مثلاً «طلبات مفتوحة سائق خاص» أو «طلبات شركات الرياض»...",
                  "Smart Query: e.g. 'open private driver' or 'companies Riyadh remaining'..."
                )}
                className="w-full rounded-lg border border-[#0F766E]/35 bg-[#F0FDFA]/50 focus:bg-white ps-9 pe-3 py-2 text-xs sm:text-sm text-[#0F2933] placeholder:text-slate-500 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 transition-colors"
              />
            </div>
            <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
              <button
                type="submit"
                disabled={!naturalInput.trim()}
                className="min-h-[40px] sm:min-h-[36px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 active:bg-teal-900 disabled:opacity-45 text-white px-3 py-2 text-xs font-semibold shadow-sm transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#C9A227] shrink-0" />
                <span>{t("تحليل ذكي", "Parse")}</span>
              </button>
              <button
                type="button"
                onClick={() => setFiltersExpanded((v) => !v)}
                aria-expanded={filtersExpanded}
                data-tooltip={t("إظهار أو إخفاء الفلاتر المتقدمة", "Toggle Advanced Filters")}
                className={`min-h-[40px] sm:min-h-[36px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl sm:rounded-lg border px-3 py-2 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${filtersExpanded || hasActiveLocalFilters
                    ? "bg-[#0F766E]/10 border-[#0F766E]/40 text-[#0F766E]"
                    : "bg-slate-50 border-slate-200 text-[#0F2933] hover:bg-slate-100"
                  }`}
              >
                <Filter className="w-3.5 h-3.5 shrink-0" />
                <span>{t("فلاتر", "Filters")}</span>
                {activePresets.length + (statusFilter !== "ALL" ? 1 : 0) + (professionFilter !== "ALL" ? 1 : 0) + (nationalityFilter !== "ALL" ? 1 : 0) + (staffFilter !== "ALL" ? 1 : 0) + (clientTypeFilter !== "ALL" ? 1 : 0) > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#0F766E] text-white text-[10px] font-mono tabular-nums">
                    {activePresets.length + (statusFilter !== "ALL" ? 1 : 0) + (professionFilter !== "ALL" ? 1 : 0) + (nationalityFilter !== "ALL" ? 1 : 0) + (staffFilter !== "ALL" ? 1 : 0) + (clientTypeFilter !== "ALL" ? 1 : 0)}
                  </span>
                )}
              </button>
            </div>
          </form>
        </div>

        {filtersExpanded && (
          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            {/* Row 2: One-Click Smart Presets (with live counters) */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 sm:flex-wrap max-w-full">
                {(
                  [
                    {
                      key: "hasRemaining" as SmartPresetKey,
                      labelAr: "طلبات بها متبقي للترشيح",
                      labelEn: "Has Remaining Slots",
                      icon: Layers,
                    },
                    {
                      key: "readyToMatch" as SmartPresetKey,
                      labelAr: "جاهزة للمطابقة الفورية",
                      labelEn: "Ready to Match Now",
                      icon: UserCheck,
                    },
                    {
                      key: "corporateMultiLine" as SmartPresetKey,
                      labelAr: "طلبات الشركات متعددة البنود",
                      labelEn: "Corporate / Multi-Line",
                      icon: Building2,
                    },
                    {
                      key: "overdueFollowUp" as SmartPresetKey,
                      labelAr: "طلبات متأخرة / تحتاج متابعة",
                      labelEn: "Overdue / Needs Follow-up",
                      icon: Clock,
                    },
                  ]
                ).map((preset) => {
                  const active = activePresets.includes(preset.key);
                  const Icon = preset.icon;
                  return (
                    <button
                      key={preset.key}
                      type="button"
                      onClick={() => togglePreset(preset.key)}
                      aria-pressed={active}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${active
                          ? "bg-[#0F766E] border-[#0F766E] text-white"
                          : "bg-white border-slate-200 text-[#0F2933] hover:border-[#0F766E]/50 hover:bg-[#F0FDFA]/60"
                        }`}
                    >
                      <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? "text-white" : "text-[#0F766E]"}`} />
                      <span>{lang === "ar" ? preset.labelAr : preset.labelEn}</span>
                      <span
                        dir="ltr"
                        className={`font-mono text-[11px] tabular-nums px-1.5 py-0.5 rounded ${active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                          }`}
                      >
                        {presetCounts[preset.key]}
                      </span>
                    </button>
                  );
                })}
              </div>

              {hasActiveLocalFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t("إعادة ضبط الفلاتر", "Reset Filters")}</span>
                </button>
              )}
            </div>

            {/* Row 3: Structured Multi-Criteria Filter Dropdowns */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 pt-2 border-t border-slate-100">
              {/* Status */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  {t("حالة الطلب", "Status")}
                </label>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as "ALL" | RequestStatus)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-[#0F2933] focus:outline-none focus:border-[#0F766E]"
                >
                  <option value="ALL">{t("الكل", "All Statuses")}</option>
                  <option value="OPEN">{t("مفتوح", "Open")}</option>
                  <option value="IN_PROGRESS">{t("قيد التنفيذ", "In Progress")}</option>
                  <option value="PARTIALLY_FULFILLED">{t("مكتمل جزئياً", "Partially Fulfilled")}</option>
                  <option value="COMPLETED">{t("مكتمل", "Completed")}</option>
                  <option value="CANCELLED">{t("ملغي", "Cancelled")}</option>
                </select>
              </div>

              {/* Job Role (Dynamic) */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  {t("المهنة", "Job Role")}
                </label>
                <SmartCombobox
                  value={professionFilter}
                  onChange={(v) => setProfessionFilter(v || "ALL")}
                  options={[
                    { value: "ALL", label: t("جميع المهن", "All Roles") },
                    ...dynamicProfessions.map((prof) => ({
                      value: prof,
                      label: localizeProfession(prof, lang),
                    })),
                  ]}
                  placeholder={t("جميع المهن", "All Roles")}
                />
              </div>

              {/* Nationality (Dynamic) */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  {t("الجنسية", "Nationality")}
                </label>
                <SmartCombobox
                  value={nationalityFilter}
                  onChange={(v) => setNationalityFilter(v || "ALL")}
                  options={[
                    { value: "ALL", label: t("جميع الجنسيات", "All Nationalities") },
                    ...dynamicNationalities.map((nat) => ({
                      value: nat,
                      label: localizeNationality(nat, lang),
                    })),
                  ]}
                  placeholder={t("جميع الجنسيات", "All Nationalities")}
                />
              </div>

              {/* Assigned Staff */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  {t("الموظف المسؤول", "Assigned Staff")}
                </label>
                <select
                  value={staffFilter}
                  onChange={(e) => setStaffFilter(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-[#0F2933] focus:outline-none focus:border-[#0F766E]"
                >
                  <option value="ALL">{t("جميع الموظفين", "All Staff")}</option>
                  {dynamicStaffOptions.map((st) => (
                    <option key={st.value} value={st.value}>
                      {st.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Client Type */}
              <div className="col-span-2 sm:col-span-1">
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  {t("نوع العميل", "Client Type")}
                </label>
                <select
                  value={clientTypeFilter}
                  onChange={(e) => setClientTypeFilter(e.target.value as "ALL" | "INDIVIDUAL" | "COMPANY")}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-[#0F2933] focus:outline-none focus:border-[#0F766E]"
                >
                  <option value="ALL">{t("الكل (أفراد وشركات)", "All Clients")}</option>
                  <option value="INDIVIDUAL">{t("أفراد", "Individuals")}</option>
                  <option value="COMPANY">{t("شركات ومؤسسات", "Companies")}</option>
                </select>
              </div>
            </div>
          </div>
        )}

        {/* Active Smart Query Chips OR Clickable Example Queries */}
        {smartChips.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F2933] me-1">
              <Filter className="w-3.5 h-3.5 text-[#0F766E]" />
              <span>{t("فلاتر ذكية نشطة:", "Active Smart Filters:")}</span>
            </span>
            {smartChips.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setSmartChips((prev) => prev.filter((c) => c.id !== chip.id))}
                title={t("إزالة هذا الفلتر", "Remove filter")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F766E]/35 bg-[#F0FDFA] hover:bg-rose-50 hover:border-rose-300 text-[#0F2933] px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer"
              >
                <span>{lang === "ar" ? chip.labelAr : chip.labelEn}</span>
                <X className="w-3 h-3 text-slate-500" />
              </button>
            ))}
            <button
              type="button"
              onClick={() => setSmartChips([])}
              className="text-[11px] font-semibold text-slate-500 hover:text-rose-700 ms-1 cursor-pointer"
            >
              {t("مسح الشرائح", "Clear chips")}
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px] text-slate-500">
            <span className="font-semibold text-slate-600">{t("جرب الفلتر الذكي:", "Try smart query:")}</span>
            {[
              t("طلبات مفتوحة سائق خاص", "open private driver"),
              t("طلبات شركات الرياض", "companies Riyadh"),
              t("طلبات بها متبقي من الفلبين", "remaining Philippines"),
            ].map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => applyNaturalQuery(sample)}
                className="text-[#0F766E] hover:underline font-medium cursor-pointer px-1.5 py-0.5 rounded hover:bg-[#F0FDFA]"
              >
                «{sample}»
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Step 1: Compact Expandable Request Cards List */}
      {visibleRequests.length === 0 ? (
        <div className="space-y-3">
          <EmptyState
            message={
              hasActiveLocalFilters || navFilter
                ? t(
                  "لا توجد طلبات استقدام مطابقة لمعايير البحث أو الفلترة المحددة حالياً.",
                  "No recruitment requests match the currently active search or filters."
                )
                : t(
                  "لا توجد طلبات استقدام — ابدأ بإنشاء طلب استقدام جديد أو برفع ملف مراحل الاستقدام (PDF أو Excel).",
                  "No recruitment requests yet — start by creating a request or uploading a PDF/Excel recruitment stages sheet."
                )
            }
          />
          {hasActiveLocalFilters && (
            <div className="flex justify-center">
              <button type="button" onClick={resetAllFilters} className={BTN_SECONDARY}>
                <RotateCcw className="w-4 h-4" />
                <span>{t("إظهار جميع الطلبات", "Show All Requests")}</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <div
          ref={resultsRef}
          data-wasit-results-container="true"
          className={`space-y-3 scroll-mt-20 rounded-xl ${targetGlowActive ? "wasit-target-highlight" : ""
            }`}
        >
          {visibleRequests.map((r) => {
            const reqDocs = documents.filter((d) => d.entityId === r.id);
            const isHighlighted = matchesHighlight([r.id, r.code], navFilter?.highlight);

            return (
              <div key={r.id} data-focus-target={`request:${r.id}`} data-entity-id={r.id} data-wasit-entity-id={r.code} data-wasit-entity-code={r.id} className="rounded-xl">
              <RequestCard
                key={r.id}
                request={r}
                open={activeExpandedId === r.id}
                pinned={pinnedIds.has(r.id)}
                canViewSectionLogs={
                  currentUser.isOfficeOwner || currentUser.permissions.includes("logs:section:view")
                }
                onToggleExpand={() => handleToggleCardExpand(r.id)}
                onTogglePin={() => handleToggleCardPin(r.id)}
                documents={reqDocs}
                canManage={canManage}
                hideClientPhones={hideClientPhones}
                hideFinancialAmounts={hideFinancialAmounts}
                isHighlighted={isHighlighted}
                onNavigate={onNavigate}
                onAdjustQuantity={(req, li) => {
                  setAdjustTarget({ request: req, lineItem: li });
                  setAdjustForm({ mode: "REDUCTION", amount: "1", reason: "" });
                }}
                onNominateCandidate={(req, li) => setNominateTarget({ request: req, lineItem: li })}
                onEditRequest={(req) => setEditRequestTarget(req)}
                onOpenAttachments={(req) => setAttachmentsModalReq(req)}
                onPrintRequest={handlePrintRequest}
                onOpenWhatsApp={(req) => {
                  if (!hideClientPhones && req.customerPhone && onNavigate) {
                    navigateToWhatsAppChat(onNavigate, req.customerPhone, {
                      clientId: req.customerId,
                      clientName: req.customerName,
                    });
                  } else {
                    setWhatsAppModalReq(req);
                  }
                }}
                onOpenArchive={(req) => setArchiveModalReq(req)}
                onDeleteRequest={(req) => setDeleteRequestTarget(req)}
                onDownloadDoc={handleDownloadRequestDoc}
                onQuickViewCandidate={(candId, candCode) => void handleQuickViewCandidate(candId, candCode)}
                onAddProfession={(req) =>
                  setAddProfessionTarget({ id: req.id, code: req.code, customerName: req.customerName })
                }
              />
              </div>
            );
          })}
        </div>
      )}

      {/* Smart Multi-File PDF / Excel Upload & Import Modal */}
      <Modal
        open={showDocModal}
        onClose={() => setShowDocModal(false)}
        title={t("رفع مستندات ومراحل الاستقدام (PDF / Excel)", "Upload Recruitment Stages Documents (PDF / Excel)")}
        subtitle={t(
          "متوافق مع نموذج وسيط التعاون (14 عموداً) مع تغذية ذكية للأقسام، تنبيه الحقول الفارغة، وتعبئة جماعية لملف أو عدة ملفات معاً.",
          "Supports the 14-column Wasit Al-Taoun template with smart multi-module routing, empty-field alerts, and batch fill across multiple files."
        )}
        maxWidth="max-w-6xl"
      >
        <div className="mb-4">
          <TabStrip
            active={docModalTab}
            onChange={(v) => setDocModalTab(v as "import" | "attach")}
            tabs={[
              { key: "import", label: t("استيراد ذكي من ملف أو عدة ملفات (PDF / Excel)", "Smart Multi-File Import (PDF / Excel)") },
              { key: "attach", label: t("إرفاق مستند بطلب قائم", "Attach Document to Existing Request") },
            ]}
          />
        </div>

        {docModalTab === "import" ? (
          <div className="space-y-4">
            {/* Multi-File Drop Zone & Template Download */}
            <div className="border border-dashed border-slate-300 bg-slate-50/70 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-sm font-bold text-[#0F2933]">
                  {t(
                    "اختر ملفاً أو عدة ملفات مراحل استقدام (PDF أو Excel أو CSV)",
                    "Select one or multiple Recruitment Stages files (PDF, Excel, or CSV)"
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  {t(
                    "يتعرف النظام تلقائياً على الأعمدة الـ 14 (الموظف، الموقع، العميل، تاريخ الطلب، المرشحة ورقمها، التخصص، الإجراءات، التاريخ، التأشيرة، الوصول، الحالة، والملاحظات) ويحفظ الملفات الأصلية في الخزنة المحمية.",
                    "Automatically parses all 14 columns including merged cells and archives the original files in the Protected Vault."
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button type="button" onClick={handleDownloadExcelTemplate} className={BTN_SECONDARY}>
                  <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                  <span>{t("تحميل قالب مراحل الاستقدام (Excel)", "Download 14-Col Excel Template")}</span>
                </button>
                <label className={`${BTN_TEAL} cursor-pointer`}>
                  <FileUp className="w-4 h-4" />
                  <span>
                    {parsingDoc
                      ? t("جارٍ تحليل الملفات...", "Analyzing files...")
                      : queuedFiles.length > 0
                        ? t("إضافة ملفات أخرى", "Add More Files")
                        : t("اختيار ملفات PDF / Excel", "Choose PDF / Excel Files")}
                  </span>
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.xlsx,.xls,.csv"
                    onChange={handleSelectImportFiles}
                    disabled={parsingDoc}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            {/* Queued Files Strip */}
            {queuedFiles.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-white border border-slate-200 rounded-lg px-4 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-[#0F2933]">
                    {t(`الملفات المحللة (${queuedFiles.length}):`, `Queued Files (${queuedFiles.length}):`)}
                  </span>
                  {queuedFiles.map((qf) => (
                    <span
                      key={qf.fileName}
                      className="inline-flex items-center gap-1.5 border border-slate-200 bg-slate-50 rounded-md px-2.5 py-1"
                    >
                      {qf.format === "PDF" ? (
                        <FileText className="w-3.5 h-3.5 text-rose-700" />
                      ) : (
                        <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                      )}
                      <span className="font-semibold text-[#0F2933] max-w-[200px] truncate">{qf.fileName}</span>
                      <span className="text-slate-400 font-mono">({qf.rowCount})</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveQueuedFile(qf.fileName)}
                        className="text-rose-600 hover:text-rose-800 cursor-pointer"
                        title={t("إزالة الملف", "Remove file")}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={resetDocImportState}
                  className="text-rose-700 hover:underline font-semibold cursor-pointer whitespace-nowrap"
                >
                  {t("مسح الدفعة", "Clear Batch")}
                </button>
              </div>
            )}

            {/* Auto-Detected Target Modules Summary */}
            {smartRows.length > 0 && (
              <div className="border border-[#0F766E]/25 bg-[#F0FDFA] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 font-bold text-[#0F2933]">
                  <Sparkles className="w-4 h-4 text-[#0F766E] shrink-0" />
                  <span>{t("الأقسام التي سيتم تغذيتها تلقائياً من هذه الدفعة:", "Modules Auto-Populated by This Batch:")}</span>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[#0F2933] font-semibold">
                  <span>{t(`العملاء والطلبات (${uniqueCustomersCount})`, `Customers & Requests (${uniqueCustomersCount})`)}</span>
                  <span className="text-slate-300">·</span>
                  <span className={namedCandidatesCount > 0 ? "text-[#0F766E]" : "text-slate-400"}>
                    {t(`المرشحات (${namedCandidatesCount})`, `Candidates (${namedCandidatesCount})`)}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className={proceduresCount > 0 ? "text-[#0F766E]" : "text-slate-400"}>
                    {t(`الإجراءات الخارجية (${proceduresCount})`, `External Procedures (${proceduresCount})`)}
                  </span>
                  {emptyCounts.candidateName > 0 && (
                    <>
                      <span className="text-slate-300">·</span>
                      <span className="text-amber-700">
                        {t(`مقاعد شاغرة (${emptyCounts.candidateName})`, `Vacant Slots (${emptyCounts.candidateName})`)}
                      </span>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Empty-Fields Diagnostic Alert + Quick Batch-Fill Bar */}
            {smartRows.length > 0 &&
              (emptyCounts.nationality > 0 || emptyCounts.location > 0 || emptyCounts.officer > 0 || emptyCounts.specialization > 0) && (
                <div className="border border-amber-300 bg-amber-50/70 rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 font-bold text-amber-900">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>
                        {t(
                          "تنبيه: توجد حقول فارغة في الملف المرفوع — يمكنك تعبئة كل صف يدوياً أو تعبئة الكل / المحدد دفعة واحدة:",
                          "Notice: Empty fields detected in the uploaded file — fill row-by-row or batch-fill across all files:"
                        )}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-amber-800">
                      {emptyCounts.nationality > 0 && (
                        <span>{t(`بدون جنسية: ${emptyCounts.nationality}`, `Missing Nationality: ${emptyCounts.nationality}`)}</span>
                      )}
                      {emptyCounts.location > 0 && (
                        <span>· {t(`بدون موقع: ${emptyCounts.location}`, `Missing Location: ${emptyCounts.location}`)}</span>
                      )}
                      {emptyCounts.officer > 0 && (
                        <span>· {t(`بدون موظف: ${emptyCounts.officer}`, `Missing Officer: ${emptyCounts.officer}`)}</span>
                      )}
                      {emptyCounts.specialization > 0 && (
                        <span>· {t(`بدون تخصص: ${emptyCounts.specialization}`, `Missing Spec: ${emptyCounts.specialization}`)}</span>
                      )}
                    </div>
                  </div>

                  {/* Quick Batch-Fill Controls */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-amber-200/80">
                    {/* Batch Nationality */}
                    <div className="flex items-center gap-1.5">
                      <select
                        value={batchNationality}
                        onChange={(e) => setBatchNationality(e.target.value)}
                        className="flex-1 bg-white border border-amber-300 rounded-lg px-2.5 py-1.5 text-xs text-[#0F2933]"
                      >
                        {COMMON_NATIONALITIES.map((nat) => (
                          <option key={nat} value={nat}>
                            {localizeNationality(nat, lang)}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          handleApplyBatchField(
                            "nationality",
                            batchNationality,
                            selectedRowIds.size > 0 ? "selected" : "empty_all"
                          )
                        }
                        className="px-2.5 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white text-[11px] font-semibold shadow-sm transition-all duration-150 cursor-pointer whitespace-nowrap"
                      >
                        {selectedRowIds.size > 0
                          ? t(`تطبيق الجنسية على المحدد (${selectedRowIds.size})`, `Apply to Selected (${selectedRowIds.size})`)
                          : t("تطبيق الجنسية على كل الفارغ", "Fill All Empty Nat.")}
                      </button>
                    </div>

                    {/* Batch Location */}
                    <div className="flex items-center gap-1.5">
                      <input
                        value={batchLocation}
                        onChange={(e) => setBatchLocation(e.target.value)}
                        placeholder={t("الموقع (مثلاً: الرياض / جدة)", "Location (e.g. Riyadh)")}
                        className="flex-1 bg-white border border-amber-300 rounded-lg px-2.5 py-1.5 text-xs text-[#0F2933]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          handleApplyBatchField(
                            "location",
                            batchLocation,
                            selectedRowIds.size > 0 ? "selected" : "empty_all"
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-amber-100 border border-amber-400 text-amber-900 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                      >
                        {t("تطبيق الموقع", "Apply Location")}
                      </button>
                    </div>

                    {/* Batch Officer */}
                    <div className="flex items-center gap-1.5">
                      <input
                        value={batchOfficer}
                        onChange={(e) => setBatchOfficer(e.target.value)}
                        placeholder={t("اسم الموظف المسؤول", "Responsible Officer")}
                        className="flex-1 bg-white border border-amber-300 rounded-lg px-2.5 py-1.5 text-xs text-[#0F2933]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          handleApplyBatchField(
                            "officer",
                            batchOfficer,
                            selectedRowIds.size > 0 ? "selected" : "empty_all"
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-amber-100 border border-amber-400 text-amber-900 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                      >
                        {t("تطبيق الموظف", "Apply Officer")}
                      </button>
                    </div>
                  </div>
                </div>
              )}

            {parseWarnings.length > 0 && (
              <InlineAlert tone="warn">
                <ul className="list-disc list-inside space-y-1">
                  {parseWarnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </InlineAlert>
            )}

            {/* Filter & Row Controls Header */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
                  {(
                    [
                      { k: "all", label: t(`الكل (${smartRows.length})`, `All (${smartRows.length})`) },
                      {
                        k: "missing",
                        label: t(
                          `حقول فارغة (${smartRows.filter((r) => !r.nationality.trim() || !r.location.trim() || !r.specialization.trim()).length})`,
                          `Empty Fields (${smartRows.filter((r) => !r.nationality.trim() || !r.location.trim() || !r.specialization.trim()).length})`
                        ),
                      },
                      {
                        k: "vacant",
                        label: t(`مقاعد شاغرة (${emptyCounts.candidateName})`, `Vacant (${emptyCounts.candidateName})`),
                      },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.k}
                      type="button"
                      onClick={() => setPreviewFilter(tab.k)}
                      className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${previewFilter === tab.k
                          ? "bg-white text-[#0F2933] shadow-sm"
                          : "text-slate-600 hover:text-[#0F2933]"
                        }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {smartRows.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedRowIds.size === filteredSmartRows.length) {
                        setSelectedRowIds(new Set());
                      } else {
                        setSelectedRowIds(new Set(filteredSmartRows.map((r) => r.rowId)));
                      }
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#0F2933] cursor-pointer"
                  >
                    <CheckSquare className="w-3.5 h-3.5 text-[#0F766E]" />
                    <span>
                      {selectedRowIds.size === filteredSmartRows.length && filteredSmartRows.length > 0
                        ? t("إلغاء تحديد الكل", "Deselect All")
                        : t("تحديد المعروض", "Select Visible")}
                    </span>
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() =>
                  setSmartRows((prev) => [
                    ...prev,
                    {
                      rowId: `manual-${Date.now()}`,
                      sourceFileName: queuedFiles[0]?.fileName || t("إدخال يدوي", "Manual"),
                      officer: currentUser.fullName,
                      location: "جدة",
                      customerName: "",
                      customerType: "COMPANY",
                      identifier: "",
                      phone: "",
                      jobOrderDate: new Date().toISOString().slice(0, 10),
                      candidateName: "",
                      candidateNumber: "",
                      specialization: "",
                      nationality: "",
                      orq: 1,
                      maxSalarySar: null,
                      procedures: "",
                      procedureDate: "",
                      visaType: "",
                      visaNo: "",
                      deployment: "",
                      stageStatus: "",
                      notes: "",
                      isBackout: false,
                      missingFields: ["customerName", "specialization", "nationality"],
                    },
                  ])
                }
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t("إضافة صف يدوياً", "Add Row Manually")}</span>
              </button>
            </div>

            {/* Editable 14-Column + Nationality Preview Grid */}
            {filteredSmartRows.length > 0 ? (
              <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-80">
                <table className="w-full text-[11px] min-w-[1180px]">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0 z-10">
                    <tr>
                      <th className="w-8 px-2 py-2 text-center">#</th>
                      <th className="text-start px-2 py-2">{t("اسم العميل", "Customer")}</th>
                      <th className="text-start px-2 py-2">{t("الموقع", "Location")}</th>
                      <th className="text-start px-2 py-2">{t("تاريخ الطلب", "Order Date")}</th>
                      <th className="text-start px-2 py-2">{t("الموظف", "Officer")}</th>
                      <th className="text-start px-2 py-2">{t("اسم المرشحة", "Candidate")}</th>
                      <th className="text-start px-2 py-2">{t("التخصص", "Specialization")}</th>
                      <th className="text-start px-2 py-2">{t("الجنسية", "Nationality")}</th>
                      <th className="text-start px-2 py-2">{t("الإجراءات", "Procedures")}</th>
                      <th className="text-start px-2 py-2">{t("التاريخ", "Date")}</th>
                      <th className="text-start px-2 py-2">{t("رقم التأشيرة", "Visa No")}</th>
                      <th className="text-start px-2 py-2">{t("ملاحظات", "Notes")}</th>
                      <th className="px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {filteredSmartRows.map((row) => {
                      const isSelected = selectedRowIds.has(row.rowId);
                      const emptyCls = "border-amber-400 bg-amber-50/70";
                      const normalCls = "border-slate-200 bg-white";
                      return (
                        <tr key={row.rowId} className={isSelected ? "bg-[#F0FDFA]" : row.isBackout ? "bg-rose-50/30" : ""}>
                          <td className="px-2 py-1.5 text-center">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectRow(row.rowId)}
                              className="cursor-pointer"
                            />
                          </td>
                          <td className="px-1.5 py-1.5 min-w-[165px]">
                            <input
                              value={row.customerName}
                              onChange={(e) => updateSmartRow(row.rowId, { customerName: e.target.value })}
                              placeholder={t("مطلوب*", "Required*")}
                              className={`w-full border rounded px-1.5 py-1 text-[11px] font-semibold ${!row.customerName.trim() ? emptyCls : normalCls
                                }`}
                            />
                          </td>
                          <td className="px-1.5 py-1.5 w-24">
                            <input
                              value={row.location}
                              onChange={(e) => updateSmartRow(row.rowId, { location: e.target.value })}
                              placeholder={t("فارغ", "Empty")}
                              className={`w-full border rounded px-1.5 py-1 text-[11px] ${!row.location.trim() ? emptyCls : normalCls
                                }`}
                            />
                          </td>
                          <td className="px-1.5 py-1.5 w-24">
                            <input
                              value={row.jobOrderDate}
                              onChange={(e) => updateSmartRow(row.rowId, { jobOrderDate: e.target.value })}
                              dir="ltr"
                              placeholder="—"
                              className="w-full border border-slate-200 rounded px-1.5 py-1 text-[11px] font-mono"
                            />
                          </td>
                          <td className="px-1.5 py-1.5 w-28">
                            <input
                              value={row.officer}
                              onChange={(e) => updateSmartRow(row.rowId, { officer: e.target.value })}
                              placeholder={t("فارغ", "Empty")}
                              className={`w-full border rounded px-1.5 py-1 text-[11px] ${!row.officer.trim() ? emptyCls : normalCls
                                }`}
                            />
                          </td>
                          <td className="px-1.5 py-1.5 min-w-[135px]">
                            <input
                              value={row.candidateName}
                              onChange={(e) => updateSmartRow(row.rowId, { candidateName: e.target.value })}
                              placeholder={t("مقعد شاغر", "Vacant slot")}
                              className="w-full border border-slate-200 rounded px-1.5 py-1 text-[11px]"
                            />
                          </td>
                          <td className="px-1.5 py-1.5 min-w-[130px]">
                            <input
                              value={row.specialization}
                              onChange={(e) => updateSmartRow(row.rowId, { specialization: e.target.value })}
                              placeholder={t("التخصص", "Spec")}
                              className={`w-full border rounded px-1.5 py-1 text-[11px] ${!row.specialization.trim() ? emptyCls : normalCls
                                }`}
                            />
                          </td>
                          <td className="px-1.5 py-1.5 w-28">
                            <input
                              value={row.nationality}
                              onChange={(e) => updateSmartRow(row.rowId, { nationality: e.target.value })}
                              placeholder={t("فارغ*", "Empty*")}
                              className={`w-full border rounded px-1.5 py-1 text-[11px] ${!row.nationality.trim() ? emptyCls : normalCls
                                }`}
                            />
                          </td>
                          <td className="px-1.5 py-1.5 w-28">
                            <input
                              value={row.procedures}
                              onChange={(e) => updateSmartRow(row.rowId, { procedures: e.target.value })}
                              placeholder="—"
                              className="w-full border border-slate-200 rounded px-1.5 py-1 text-[11px]"
                            />
                          </td>
                          <td className="px-1.5 py-1.5 w-24">
                            <input
                              value={row.procedureDate}
                              onChange={(e) => updateSmartRow(row.rowId, { procedureDate: e.target.value })}
                              dir="ltr"
                              placeholder="—"
                              className="w-full border border-slate-200 rounded px-1.5 py-1 text-[11px] font-mono"
                            />
                          </td>
                          <td className="px-1.5 py-1.5 w-28">
                            <input
                              value={row.visaNo}
                              onChange={(e) => updateSmartRow(row.rowId, { visaNo: e.target.value })}
                              dir="ltr"
                              placeholder="—"
                              className="w-full border border-slate-200 rounded px-1.5 py-1 text-[11px] font-mono"
                            />
                          </td>
                          <td className="px-1.5 py-1.5 min-w-[130px]">
                            <input
                              value={row.notes}
                              onChange={(e) => updateSmartRow(row.rowId, { notes: e.target.value })}
                              placeholder="—"
                              className={`w-full border rounded px-1.5 py-1 text-[11px] ${row.isBackout ? "border-rose-300 text-rose-700" : "border-slate-200"
                                }`}
                            />
                          </td>
                          <td className="px-1.5 py-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => setSmartRows((prev) => prev.filter((x) => x.rowId !== row.rowId))}
                              className="text-rose-600 hover:text-rose-800 p-1 cursor-pointer"
                              aria-label="Remove row"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="border border-slate-200 rounded-xl p-6 text-center text-xs text-slate-500">
                {t(
                  "اختر ملف PDF أو Excel (أو عدة ملفات معاً) ليتم تحليل الصفوف والأعمدة الـ 14 تلقائياً هنا.",
                  "Upload one or more PDF/Excel files to extract and preview all 14 columns here."
                )}
              </div>
            )}

            {rawTextPreview && (
              <details className="text-xs border border-slate-200 rounded-lg p-3 bg-slate-50">
                <summary className="cursor-pointer font-semibold text-slate-600">
                  {t("معاينة ملخص النص المستخرج من الملفات", "View Extracted Raw Text Summary")}
                </summary>
                <pre className="mt-2 whitespace-pre-wrap font-mono text-[11px] text-slate-600 max-h-36 overflow-y-auto">
                  {rawTextPreview}
                </pre>
              </details>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onClick={() => setShowDocModal(false)} className={BTN_SECONDARY}>
                {t("إلغاء", "Cancel")}
              </button>
              <button
                type="button"
                disabled={submittingDocImport || smartRows.length === 0}
                onClick={handleStartSmartImport}
                className={BTN_TEAL}
              >
                {submittingDocImport
                  ? t("جارٍ الفحص والاعتماد...", "Checking & Importing...")
                  : t(
                    `فحص التعارضات واعتماد الاستيراد (${smartRows.length} صف)`,
                    `Check Conflicts & Import (${smartRows.length} rows)`
                  )}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleAttachDocumentSubmit} className="space-y-4">
            <InlineAlert tone="info">
              {t(
                "يمكنك إرفاق ملفات PDF أو Excel أو مستندات العميل بأي طلب استقدام قائم ليتم حفظها في الخزنة المحمية مع تسجيل كل عملية تحميل في سجل التدقيق.",
                "Attach PDF, Excel, or client documents to any existing request inside the Protected Vault with audited downloads."
              )}
            </InlineAlert>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label={t("طلب الاستقدام", "Recruitment Request")} required>
                <select
                  value={attachRequestId}
                  onChange={(e) => setAttachRequestId(e.target.value)}
                  className={INPUT_CLS}
                  required
                >
                  {requests.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.code} — {r.customerName}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t("تصنيف المستند", "Document Classification")}>
                <select
                  value={attachDocType}
                  onChange={(e) => setAttachDocType(e.target.value as "REQUEST_FILE" | "OTHER")}
                  className={INPUT_CLS}
                >
                  <option value="REQUEST_FILE">{t("ملف طلب استقدام (PDF / Excel)", "Recruitment Request File (PDF / Excel)")}</option>
                  <option value="OTHER">{t("مرفق داعم آخر", "Other Supporting Attachment")}</option>
                </select>
              </Field>
            </div>
            <Field label={t("اختر الملف (PDF, Excel, CSV, صورة, Word — حتى 5MB)", "Select File (up to 5MB)")} required>
              <input
                type="file"
                required
                accept=".pdf,.xlsx,.xls,.csv,.doc,.docx,.png,.jpg,.jpeg"
                onChange={(e) => setAttachFile(e.target.files?.[0] || null)}
                className={INPUT_CLS}
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowDocModal(false)} className={BTN_SECONDARY}>
                {t("إلغاء", "Cancel")}
              </button>
              <button type="submit" disabled={uploadingAttach || !attachFile} className={BTN_PRIMARY}>
                {uploadingAttach ? t("جارٍ الحفظ في الخزنة...", "Saving to Vault...") : t("حفظ المرفق في الخزنة المحمية", "Save to Protected Vault")}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Conflict Resolution Modal (Approve Update / Archive Old & Import New / Skip or Reject) */}
      <Modal
        open={showConflictModal}
        onClose={() => setShowConflictModal(false)}
        title={t("تنبيه: تم العثور على بيانات مطابقة مسبقاً في النظام", "Conflict Alert: Existing Matching Records Found")}
        subtitle={t(
          "يرجى مراجعة المقارنة بين البيانات القائمة والبيانات الجديدة واختيار إجراء التحديث أو الأرشفة أو الرفض.",
          "Review the Old vs. New comparison below and choose whether to update, archive the old version, or skip conflicts."
        )}
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4">
          <InlineAlert tone="warn">
            {t(
              `تم اكتشاف ${conflicts.length} طلب/تأشيرة مسجّلة مسبقاً تطابق بيانات الملف الجديد. اختر ما إذا كنت توافق على تحديثها، أو أرشفة النسخة القديمة قبل اعتماد الجديدة، أو تخطي المكرر.`,
              `Detected ${conflicts.length} existing request(s)/visa(s) matching the uploaded file. Choose Update, Archive Old & Replace, or Skip Conflicts.`
            )}
          </InlineAlert>

          <div className="border border-slate-200 rounded-xl overflow-hidden max-h-72 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                <tr>
                  <th className="text-start px-3 py-2">{t("الطلب / العميل", "Request / Customer")}</th>
                  <th className="text-start px-3 py-2">{t("البيانات القديمة في النظام", "Existing Data")}</th>
                  <th className="text-start px-3 py-2">{t("البيانات الجديدة في الملف", "Incoming File Data")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {conflicts.map((c) => (
                  <tr key={c.conflictKey}>
                    <td className="px-3 py-2.5">
                      <div className="font-mono font-bold text-[#0F2933]">{c.existingRequestCode}</div>
                      <div className="text-slate-600 font-semibold">{c.customerName}</div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 bg-slate-50/50">{c.oldSummary}</td>
                    <td className="px-3 py-2.5 text-[#0F766E] font-semibold bg-[#F0FDFA]/50">{c.newSummary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={submittingDocImport}
              onClick={() => setShowConflictModal(false)}
              className={BTN_SECONDARY}
            >
              {t("رفض وإلغاء العملية", "Reject & Cancel")}
            </button>
            <button
              type="button"
              disabled={submittingDocImport}
              onClick={() => executeSmartImport("SKIP_CONFLICTS")}
              className={BTN_SECONDARY}
            >
              {t("تخطي المكرر واستيراد الجديد فقط", "Skip Duplicates, Import New Only")}
            </button>
            <button
              type="button"
              disabled={submittingDocImport}
              onClick={() => executeSmartImport("ARCHIVE_AND_REPLACE")}
              className="inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <Archive className="w-4 h-4" />
              <span>{t("أرشفة البيانات القديمة واعتماد الجديدة", "Archive Old & Apply New")}</span>
            </button>
            <button
              type="button"
              disabled={submittingDocImport}
              onClick={() => executeSmartImport("UPDATE")}
              className={BTN_TEAL}
            >
              <RefreshCw className="w-4 h-4" />
              <span>{t("موافق — تحديث البيانات القائمة", "Approve — Update Existing")}</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* Archived Revisions Modal */}
      <Modal
        open={Boolean(archiveModalReq)}
        onClose={() => setArchiveModalReq(null)}
        title={t("أرشيف النسخ السابقة للطلب", "Archived Request Revisions")}
        subtitle={archiveModalReq ? `${archiveModalReq.code} · ${archiveModalReq.customerName}` : ""}
        maxWidth="max-w-4xl"
      >
        {archiveModalReq && (
          <div className="space-y-4">
            {(archiveModalReq.archivedRevisions || []).map((rev: ArchivedRequestSnapshot, idx: number) => (
              <div key={rev.id} className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="font-bold text-[#0F2933]">
                    {t(`نسخة مؤرشفة #${(archiveModalReq.archivedRevisions?.length || 0) - idx}`, `Archived Snapshot #${(archiveModalReq.archivedRevisions?.length || 0) - idx}`)}
                    <span className="text-slate-400 mx-2">·</span>
                    <span className="font-normal text-slate-600">{rev.archivedByName}</span>
                  </div>
                  <div className="text-slate-500 font-mono tabular-nums">
                    {formatDateTime(rev.archivedAt, lang)} · {localizeStatus(rev.status, lang)}
                  </div>
                </div>
                <div className="px-4 py-2 text-xs text-slate-600 border-b border-slate-100">{rev.reason}</div>
                {rev.stageRows.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-[11px]">
                      <thead className="bg-slate-50/70 text-slate-500 border-b border-slate-100">
                        <tr>
                          <th className="text-start px-3 py-1.5">{t("المرشحة", "Candidate")}</th>
                          <th className="text-start px-2 py-1.5">{t("التخصص", "Spec")}</th>
                          <th className="text-start px-2 py-1.5">{t("الإجراء", "Procedure")}</th>
                          <th className="text-start px-2 py-1.5">{t("التأشيرة", "Visa No")}</th>
                          <th className="text-start px-3 py-1.5">{t("ملاحظات", "Notes")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {rev.stageRows.map((sr) => (
                          <tr key={sr.id}>
                            <td className="px-3 py-1.5 font-semibold text-[#0F2933]">{sr.candidateName || t("مقعد شاغر", "Vacant")}</td>
                            <td className="px-2 py-1.5 text-slate-600">{localizeProfession(sr.specialization, lang) || "—"}</td>
                            <td className="px-2 py-1.5 text-slate-700">{localizeProcedureRaw(sr.procedures, lang) || "—"}</td>
                            <td className="px-2 py-1.5 font-mono text-slate-600">{sr.visaNo || "—"}</td>
                            <td className="px-3 py-1.5 text-slate-500">{sr.notes || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="p-3 text-xs text-slate-500">
                    {t(`عدد البنود المؤرشفة: ${rev.lineItems.length}`, `Archived line items: ${rev.lineItems.length}`)}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Modal>

      {/* Create Request Modal */}
      <Modal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        title={t("إنشاء طلب استقدام جديد", "Create Recruitment Request")}
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={t("العميل", "Customer")} required>
              <SmartCombobox
                required
                value={newReq.customerId}
                onChange={(v) => setNewReq({ ...newReq, customerId: v })}
                options={customers.map((c) => ({
                  value: c.id,
                  label: `${c.code} — ${c.companyName || c.fullName}`,
                  subtitle: c.phone || undefined,
                  keywords: [c.code, c.companyName || "", c.fullName, c.phone || ""],
                }))}
                placeholder={t("ابحث باسم العميل أو الكود أو الجوال...", "Search client...")}
              />
            </Field>
            <Field
              label={t("الأولوية", "Priority")}
              tooltip={t(
                "تحدد سرعة المتابعة وظهور الطلب في رادار المطابقة العاجل",
                "Sets follow-up urgency and priority in Auto-Match Radar"
              )}
            >
              <select
                value={newReq.priority}
                onChange={(e) => setNewReq({ ...newReq, priority: e.target.value as "LOW" | "MEDIUM" | "HIGH" | "URGENT" })}
                className={INPUT_CLS}
              >
                <option value="LOW">{t("منخفضة", "Low")}</option>
                <option value="MEDIUM">{t("متوسطة", "Medium")}</option>
                <option value="HIGH">{t("عالية", "High")}</option>
                <option value="URGENT">{t("عاجلة", "Urgent")}</option>
              </select>
            </Field>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#0F2933]">{t("بنود الطلب", "Request Line Items")}</span>
              <button
                type="button"
                onClick={() =>
                  setNewReq({
                    ...newReq,
                    lineItems: [
                      ...newReq.lineItems,
                      {
                        profession: "سائق خاص",
                        nationality: rbacMeta.countryScope || "باكستان",
                        orq: 1,
                        religion: "مسلم",
                        maxSalarySar: hideFinancialAmounts ? 0 : 1800,
                        requireGccExperience: false,
                        minHeightCm: "",
                        maxHeightCm: "",
                        minWeightKg: "",
                        maxWeightKg: "",
                        serviceDeliveryType: "" as "" | "HOME_SERVICE" | "SALON_ONLY" | "MULTI",
                      },
                    ],
                  })
                }
                className="text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
              >
                + {t("إضافة بند آخر", "Add Line Item")}
              </button>
            </div>

            {newReq.lineItems.map((li, idx) => (
              <div key={idx} className="border border-slate-200 rounded-lg p-3.5 space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 items-end">
                  <div className="col-span-2">
                    <Field label={t("المهنة", "Profession")} required>
                      <SmartCombobox
                        required
                        allowCustom
                        value={li.profession}
                        onChange={(val) => {
                          const copy = [...newReq.lineItems];
                          copy[idx].profession = val;
                          setNewReq({ ...newReq, lineItems: copy });
                        }}
                        options={STANDARD_PROFESSIONS}
                        placeholder={t("ابحث أو اختر المهنة...", "Search profession...")}
                      />
                    </Field>
                  </div>
                  {isBeautyOrSalonProfession(li.profession) && (
                    <div className="col-span-2 sm:col-span-6 rounded-lg border border-teal-200 bg-teal-50/70 p-2.5 space-y-1.5">
                      <div className="text-[11px] font-bold text-[#0F2933]">
                        {t("نوع الخدمة المطلوبة (خاص بقطاع الصالونات والتجميل)", "Required Service Type (Beauty & Salon)")}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                        {SERVICE_DELIVERY_TYPE_OPTIONS.map((opt) => {
                          const selected = li.serviceDeliveryType === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => {
                                const copy = [...newReq.lineItems];
                                copy[idx].serviceDeliveryType = selected ? "" : opt.value;
                                setNewReq({ ...newReq, lineItems: copy });
                              }}
                              className={`rounded-lg border px-2.5 py-1.5 text-start text-[11px] font-bold transition cursor-pointer ${
                                selected
                                  ? "bg-teal-700 text-white border-teal-700"
                                  : "bg-white text-slate-700 border-slate-200 hover:border-teal-400"
                              }`}
                            >
                              {lang === "ar" ? opt.labelAr : opt.labelEn}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <div className="col-span-2">
                    <Field label={t("الجنسية", "Nationality")} required>
                      <SmartCombobox
                        required
                        allowCustom
                        disabled={Boolean(rbacMeta.countryScope)}
                        value={rbacMeta.countryScope || li.nationality}
                        onChange={(val) => {
                          if (rbacMeta.countryScope) return;
                          const copy = [...newReq.lineItems];
                          copy[idx].nationality = val;
                          setNewReq({ ...newReq, lineItems: copy });
                        }}
                        options={WORLD_NATIONALITIES}
                        placeholder={t("ابحث عن الدولة / الجنسية...", "Search country...")}
                      />
                    </Field>
                  </div>
                  <div>
                    <Field
                      label={qLabel("orq")}
                      required
                      tooltip={t(
                        "العدد الأساسي المطلوب في العقد قبل أي تعديلات أو إلغاءات",
                        "Original requested quantity before any adjustments"
                      )}
                    >
                      <Input
                        type="number"
                        inputMode="numeric"
                        value={li.orq}
                        onChange={(e) => {
                          const copy = [...newReq.lineItems];
                          copy[idx].orq = Math.max(0, Number(e.target.value) || 0);
                          setNewReq({ ...newReq, lineItems: copy });
                        }}
                      />
                    </Field>
                  </div>
                  <div className="flex items-center justify-end">
                    {newReq.lineItems.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setNewReq({
                            ...newReq,
                            lineItems: newReq.lineItems.filter((_, i) => i !== idx),
                          })
                        }
                        className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                        aria-label="Remove item"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100">
                  <Field
                    label={t("الطول الأدنى (سم — اختياري)", "Min Height (cm — opt.)")}
                    tooltip={t(
                      "اختياري — يُستخدم لتصفية المرشحين المطابقين بدقة",
                      "Optional — filters matching candidates by minimum height"
                    )}
                  >
                    <Input
                      type="number"
                      inputMode="numeric"
                      placeholder="155"
                      value={li.minHeightCm}
                      onChange={(e) => {
                        const copy = [...newReq.lineItems];
                        copy[idx].minHeightCm = e.target.value;
                        setNewReq({ ...newReq, lineItems: copy });
                      }}
                      className="font-mono text-xs"
                    />
                  </Field>
                  <Field label={t("الطول الأقصى (سم — اختياري)", "Max Height (cm — opt.)")}>
                    <Input
                      type="number"
                      inputMode="numeric"
                      placeholder="175"
                      value={li.maxHeightCm}
                      onChange={(e) => {
                        const copy = [...newReq.lineItems];
                        copy[idx].maxHeightCm = e.target.value;
                        setNewReq({ ...newReq, lineItems: copy });
                      }}
                      className="font-mono text-xs"
                    />
                  </Field>
                  <Field label={t("الوزن الأدنى (كجم — اختياري)", "Min Weight (kg — opt.)")}>
                    <Input
                      type="number"
                      inputMode="numeric"
                      placeholder="48"
                      value={li.minWeightKg}
                      onChange={(e) => {
                        const copy = [...newReq.lineItems];
                        copy[idx].minWeightKg = e.target.value;
                        setNewReq({ ...newReq, lineItems: copy });
                      }}
                      className="font-mono text-xs"
                    />
                  </Field>
                  <Field label={t("الوزن الأقصى (كجم — اختياري)", "Max Weight (kg — opt.)")}>
                    <Input
                      type="number"
                      inputMode="numeric"
                      placeholder="75"
                      value={li.maxWeightKg}
                      onChange={(e) => {
                        const copy = [...newReq.lineItems];
                        copy[idx].maxWeightKg = e.target.value;
                        setNewReq({ ...newReq, lineItems: copy });
                      }}
                      className={`${INPUT_CLS} font-mono text-xs`}
                    />
                  </Field>
                </div>
              </div>
            ))}
          </div>

          <Field label={t("ملاحظات الطلب", "Notes")}>
            <textarea
              rows={2}
              value={newReq.notes}
              onChange={(e) => setNewReq({ ...newReq, notes: e.target.value })}
              className={INPUT_CLS}
            />
          </Field>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowCreate(false)} className={BTN_SECONDARY}>
              {t("إلغاء", "Cancel")}
            </button>
            <button type="submit" className={BTN_PRIMARY}>
              {t("حفظ الطلب", "Create Request")}
            </button>
          </div>
        </form>
      </Modal>

      {/* Quantity Adjustment Modal */}
      <Modal
        open={Boolean(adjustTarget)}
        onClose={() => setAdjustTarget(null)}
        title={t("تعديل كمية بند الطلب", "Adjust Line Item Quantity")}
        subtitle={
          adjustTarget
            ? `${adjustTarget.request.code} · ${localizeProfession(adjustTarget.lineItem.profession, lang)} (${qLabel("erq")}: ${adjustTarget.lineItem.quantities.erq} · ${qLabel("aaq")}: ${adjustTarget.lineItem.quantities.aaq} · ${qLabel("ruq")}: ${adjustTarget.lineItem.quantities.ruq})`
            : ""
        }
      >
        <form onSubmit={handleAdjust} className="space-y-4">
          <InlineAlert tone="info">
            {t(
              "لا يسمح النظام بتخفيض العدد الفعلي أقل من العدد المحجوز والمسلّم بالفعل. كل تعديل يُسجّل في سجل الكميات وسجل التدقيق.",
              "Net Needed cannot be reduced below already Allocated candidates. Every adjustment is logged in the audit trail."
            )}
          </InlineAlert>
          <div className="grid grid-cols-2 gap-4">
            <Field label={t("نوع التعديل", "Adjustment Mode")}>
              <select
                value={adjustForm.mode}
                onChange={(e) => setAdjustForm({ ...adjustForm, mode: e.target.value as "REDUCTION" | "ADDITION" })}
                className={INPUT_CLS}
              >
                <option value="REDUCTION">{t("تخفيض / إلغاء جزئي", "Reduction / Partial Cancel")}</option>
                <option value="ADDITION">{t("زيادة العدد المطلوب", "Increase Requested Count")}</option>
              </select>
            </Field>
            <Field label={t("المقدار", "Amount")} required>
              <Input
                type="number"
                inputMode="numeric"
                required
                value={adjustForm.amount}
                onChange={(e) => setAdjustForm({ ...adjustForm, amount: e.target.value })}
              />
            </Field>
          </div>
          <Field label={t("السبب الموثق", "Documented Reason")} required>
            <input
              required
              minLength={4}
              value={adjustForm.reason}
              onChange={(e) => setAdjustForm({ ...adjustForm, reason: e.target.value })}
              className={INPUT_CLS}
              placeholder={t("مثلاً: طلب العميل تخفيض العدد بموجب رسالة واتساب", "e.g., Customer requested reduction")}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAdjustTarget(null)} className={BTN_SECONDARY}>
              {t("إلغاء", "Cancel")}
            </button>
            <button type="submit" className={BTN_PRIMARY}>
              {t("اعتماد التعديل", "Apply Adjustment")}
            </button>
          </div>
        </form>
      </Modal>

      {/* Bulk CSV Paste Modal */}
      <Modal
        open={showBulk}
        onClose={() => setShowBulk(false)}
        title={t("لصق مجمع لطلبات الاستقدام (CSV)", "Paste Bulk Recruitment Requests (CSV)")}
        subtitle={t(
          "الصيغة: الاسم، النوع (INDIVIDUAL/COMPANY)، الهوية/السجل، الجوال، المدينة، المهنة، الجنسية، العدد — يتم فحص ومنع التكرار تلقائياً.",
          "Format: Name, INDIVIDUAL|COMPANY, ID/CR, Phone, City, Profession, Nationality, Quantity — duplicates are automatically skipped."
        )}
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600">
              {t("الصق صفوف CSV هنا (سطر لكل طلب):", "Paste CSV rows below (one request per line):")}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setBulkRaw(SAMPLE_BULK)}
                className="text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
              >
                {t("تحميل نموذج تجريبي", "Load Sample")}
              </button>
              {bulkRaw.trim().length > 0 && (
                <>
                  <span className="text-slate-300">|</span>
                  <button
                    type="button"
                    onClick={() => setBulkRaw("")}
                    className="text-xs font-semibold text-slate-500 hover:text-rose-600 hover:underline cursor-pointer"
                  >
                    {t("مسح النص", "Clear")}
                  </button>
                </>
              )}
            </div>
          </div>

          <textarea
            rows={5}
            value={bulkRaw}
            onChange={(e) => setBulkRaw(e.target.value)}
            placeholder={t(
              "مثال:\nفهد سعود الحربي,INDIVIDUAL,1098441200,+966501112233,جدة,عاملة منزلية,الفلبين,1",
              "Example:\nFahad Saud Alharbi,INDIVIDUAL,1098441200,+966501112233,Jeddah,Domestic Worker,Philippines,1"
            )}
            className={`${INPUT_CLS} font-mono text-xs`}
          />

          <div className="border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="text-start px-3 py-2">{t("العميل", "Customer")}</th>
                  <th className="text-start px-3 py-2">{t("الهوية / السجل", "ID / CR")}</th>
                  <th className="text-start px-3 py-2">{t("المهنة", "Profession")}</th>
                  <th className="text-start px-3 py-2">{t("الجنسية", "Nationality")}</th>
                  <th className="text-center px-3 py-2">{qLabel("orq")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {parsedBulk.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-slate-400">
                      {t(
                        "لم يتم إدخال صفوف صالحة بعد. الصق بيانات CSV أعلاه أو اضغط «تحميل نموذج تجريبي» للتجربة.",
                        "No valid rows yet. Paste CSV data above or click 'Load Sample' to try an example."
                      )}
                    </td>
                  </tr>
                ) : (
                  parsedBulk.map((row, i) => (
                    <tr key={i}>
                      <td className="px-3 py-2 font-semibold text-[#0F2933]">{row.customerName}</td>
                      <td className="px-3 py-2 font-mono">{row.identifier}</td>
                      <td className="px-3 py-2">{localizeProfession(row.profession, lang)}</td>
                      <td className="px-3 py-2">{localizeNationality(row.nationality, lang)}</td>
                      <td className="px-3 py-2 text-center font-mono font-bold">{row.orq}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowBulk(false)} className={BTN_SECONDARY}>
              {t("إلغاء", "Cancel")}
            </button>
            <button
              type="button"
              onClick={handleBulkSubmit}
              disabled={parsedBulk.length === 0}
              className={`${BTN_TEAL} disabled:opacity-50 disabled:cursor-not-allowed`}
            >
              {t(`تأكيد الاستيراد (${parsedBulk.length} بند)`, `Confirm Import (${parsedBulk.length} rows)`)}
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteRequestTarget)}
        onClose={() => !deletingRequest && setDeleteRequestTarget(null)}
        onConfirm={handleConfirmDeleteRequest}
        loading={deletingRequest}
        title={t("تأكيد نقل طلب الاستقدام إلى سلة المهملات", "Confirm Move Request to Recycle Bin")}
        message={
          deleteRequestTarget
            ? t(
              `هل أنت متأكد من حذف طلب الاستقدام «${deleteRequestTarget.code}» للعميل «${deleteRequestTarget.customerName}»؟ سيتم نقله إلى سلة المهملات ويمكن استعادته لاحقاً.`,
              `Are you sure you want to delete request "${deleteRequestTarget.code}" for "${deleteRequestTarget.customerName}"? It will be moved to the Recycle Bin and can be restored later.`
            )
            : ""
        }
        confirmLabel={t("نقل إلى سلة المهملات", "Move to Recycle Bin")}
        tone="danger"
      />

      {/* Step 3 & Step 4 Operational Modals */}
      <EditRequestModal
        request={editRequestTarget}
        staff={staff}
        hideFinancialAmounts={hideFinancialAmounts}
        onClose={() => setEditRequestTarget(null)}
        onSaved={() => load(true)}
        onToast={onToast}
      />

      <CandidateNominationModal
        target={nominateTarget}
        hideFinancialAmounts={hideFinancialAmounts}
        onClose={() => setNominateTarget(null)}
        onCompleted={() => load(true)}
        onToast={onToast}
      />

      <RequestAttachmentsModal
        request={attachmentsModalReq}
        documents={documents}
        canManage={canManage}
        onClose={() => setAttachmentsModalReq(null)}
        onChanged={() => load(true)}
        onToast={onToast}
      />

      <RequestWhatsAppModal
        request={whatsAppModalReq}
        officeName={office?.nameAr || t("مكتب وسيط التعاون للاستقدام", "WASIT AL TAOUN for Recruitment")}
        hideClientPhones={hideClientPhones}
        onClose={() => setWhatsAppModalReq(null)}
        onToast={onToast}
      />

      <PrintPreviewModal
        open={Boolean(printPreview)}
        title={printPreview?.title || ""}
        html={printPreview?.html || ""}
        fileName={printPreview?.fileName || "wasit-request"}
        onClose={() => setPrintPreview(null)}
      />

      <CandidateFullProfileModal
        candidate={quickViewCandidate}
        documents={quickViewDocs}
        currentUser={currentUser}
        onClose={() => setQuickViewCandidate(null)}
        onRefresh={() => {
          if (quickViewCandidate) {
            void handleQuickViewCandidate(quickViewCandidate.id, quickViewCandidate.code);
          }
          void load(true);
        }}
        onToast={onToast}
        canManage={canManage}
        t={t}
      />

      <AddRequestProfessionModal
        request={addProfessionTarget}
        onClose={() => setAddProfessionTarget(null)}
        onSaved={() => void load(true)}
        onToast={onToast}
      />

      <ExcelImportModal
        open={showExcelImport}
        onClose={() => setShowExcelImport(false)}
        title={t("استيراد طلبات الاستقدام من Excel / CSV", "Import Requests from Excel / CSV")}
        templateFilename="wasit-requests-template"
        sheetName="طلبات الاستقدام"
        columns={REQUEST_EXCEL_COLUMNS}
        onToast={onToast}
        onCommit={async (validRows) => {
          const res = await apiRequest<{ importedCount: number; message: string }>(
            "/excel/import/requests",
            { method: "POST", body: JSON.stringify({ rows: validRows }) }
          );
          await load(true);
          return res;
        }}
      />
    </div>
  );
}
