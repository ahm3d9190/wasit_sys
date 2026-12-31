import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  BellRing,
  ChevronDown,
  ChevronUp,
  Download,
  Edit3,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Lock,
  MessageCircle,
  Paperclip,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  TrendingUp,
  Volume2,
  VolumeX,
  Wallet,
  X,
  Upload,
} from "lucide-react";
import { exportStyledExcel } from "../shared/excelEngine";
import { EXPENSE_IMPORT_COLUMNS } from "../shared/excelSchemas";
import { ExcelImportModal } from "../components/shared/ExcelImportModal";
import { apiRequest, isOfflineQueuedError } from "../lib/api";
import { escapeHtml } from "../core/security/sanitizers";
import { syncBus } from "../lib/syncBus";
import { scrollAndFocusTarget } from "../lib/navigationFocus";
import { navigateToWhatsAppChat } from "../lib/navFocus";
import { useAutoSync } from "../hooks/useAutoSync.ts";
import {
  getFinanceAudioMuted,
  playFinanceNotificationChime,
  setFinanceAudioMuted,
} from "../lib/audioChime";
import {
  buildFinanceWhatsAppHref,
  detectNaturalPreset,
  formatSarAmount,
  isInvoiceOverdue,
  formatFinanceDateTime,
  matchesFinanceQuery,
  renderFinanceTemplate,
  type FinanceDelegateDueRow,
  type FinancePayload,
  type FinanceRequestOption,
  type FinanceSmartPreset,
} from "../lib/financeSmartFilter";
import {
  buildInvoicePrintHtml,
  buildQuotePrintHtml,
  buildVoucherPrintHtml,
} from "../lib/printDocument";
import { localizeStatus, useI18n, type SectionKey } from "../i18n";
import {
  DEFAULT_FINANCE_SETTINGS,
  type FinanceSettings,
  type InvoiceRecord,
  type OfficeProfile,
  type PaymentMethod,
  type PaymentRecord,
  type PaymentType,
  type PublicUser,
  type QuoteRecord,
  type VoucherRecord,
} from "../shared/types";
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEAL, ConfirmDialog, EmptyState, KpiCard, PageHeader, StatusText } from "../components/ui";
import { EntityJumpLink } from "../components/ui/EntityJumpLink";
import { PrintPreviewModal } from "../components/PrintPreviewModal";
import { FinancialClaimModal } from "../components/finance/FinancialClaimModal";
import { FinanceSettingsDrawer } from "../components/finance/FinanceSettingsDrawer";
import { FinanceProfitabilityPanel } from "../components/finance/FinanceProfitabilityPanel";
import {
  FinanceAttachmentsModal,
  MetadataEditModal,
  NewInvoiceModal,
  NewQuoteModal,
  RecordExpenseModal,
  RecordPaymentModal,
  ReversalModal,
  type AttachmentModalTarget,
  type MetadataEditTarget,
} from "../components/finance/FinanceModals";
import { FinanceAuditLogTab } from "../components/finance/FinanceAuditLogTab.tsx";
import { AccountStatementTab } from "../components/finance/AccountStatementTab.tsx";
import { ClientFinancialFileDrawer } from "../components/finance/ClientFinancialFileDrawer.tsx";
import { UserSafeBoundary } from "../core/telemetry/UserSafeBoundary.tsx";
import { TreasuryTab } from "../components/finance/TreasuryTab.tsx";
import { JournalAndVatTab } from "../components/finance/JournalAndVatTab.tsx";
import { CandidateAccountsTab } from "../components/finance/CandidateAccountsTab.tsx";
import { PayrollTab } from "../components/finance/PayrollTab.tsx";
import {
  buildFinanceTabPdfReport,
  buildInvoiceWhatsAppHrefHelper,
  buildQuoteWhatsAppHrefHelper,
  buildReceiptWhatsAppHrefHelper,
} from "../components/finance/financeViewHelpers.ts";

type FinanceTabKey =
  | "invoices"
  | "payments"
  | "expenses"
  | "quotes"
  | "vouchers"
  | "profitability"
  | "statement"
  | "audit_log"
  | "treasury"
  | "journal_vat"
  | "candidate_accounts"
  | "payroll";

interface FinanceViewProps {
  currentUser: PublicUser;
  office?: OfficeProfile | null;
  onNavigate?: (section: SectionKey, filter?: { status?: string; search?: string; highlight?: string; role?: string; tab?: string }) => void;
  onUnreadChanged?: (count: number) => void;
  onToast: (type: "success" | "error" | "info", msg: string) => void;
  onSubViewChange?: (label: string | null) => void;
  navFilter?: { status?: string; search?: string; highlight?: string; role?: string; tab?: string } | null;
}

export function FinanceView({
  currentUser,
  office: parentOffice,
  onNavigate,
  onUnreadChanged,
  onToast,
  onSubViewChange,
  navFilter,
}: FinanceViewProps) {
  const { t, lang } = useI18n();
  const [data, setData] = useState<FinancePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<FinanceTabKey>("invoices");
  const [showExpenseImport, setShowExpenseImport] = useState(false);

  // Search & Smart Filter State
  const [searchQuery, setSearchQuery] = useState("");
  const [preset, setPreset] = useState<FinanceSmartPreset>("ALL");
  const [highlightCode, setHighlightCode] = useState<string | null>(null);
  const [expandedMobileIds, setExpandedMobileIds] = useState<Record<string, boolean>>({});

  // Audio Chime Mute State
  const [audioMuted, setAudioMuted] = useState<boolean>(() => getFinanceAudioMuted());
  const seenAlertIdsRef = useRef<Set<string>>(new Set());
  const initialLoadDoneRef = useRef(false);

  // Modals & Drawers
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [quoteModalOpen, setQuoteModalOpen] = useState(false);
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentPreselectedInvoiceId, setPaymentPreselectedInvoiceId] = useState<string | undefined>(undefined);
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [expensePreselectedRequestId, setExpensePreselectedRequestId] = useState<string | null>(null);
  const [expensePreselectedDelegate, setExpensePreselectedDelegate] = useState<{
    userId: string;
    procedureId: string;
    category: string;
    description: string;
  } | null>(null);
  const [reversalTarget, setReversalTarget] = useState<PaymentRecord | null>(null);
  const [metadataTarget, setMetadataTarget] = useState<MetadataEditTarget | null>(null);
  const [attachmentTarget, setAttachmentTarget] = useState<AttachmentModalTarget | null>(null);
  const [clientDrawerTarget, setClientDrawerTarget] = useState<{ id: string; name: string } | null>(null);
  const [convertingQuoteId, setConvertingQuoteId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    type: "QUOTE" | "INVOICE" | "EXPENSE";
    id: string;
    code: string;
    label: string;
  } | null>(null);
  const [deletingRecord, setDeletingRecord] = useState(false);

  // Print Preview Modal
  const [printPreview, setPrintPreview] = useState<{
    title: string;
    html: string;
    fileName: string;
    onOpenFinancialClaim?: () => void;
  } | null>(null);

  // Financial Claim Sheet ("المطالبة المالية") Modal
  const [financialClaimTarget, setFinancialClaimTarget] = useState<{
    docKind: "invoice" | "quote";
    docCode: string;
    requestCode?: string;
    customerName: string;
    customerPhone?: string;
    customerTaxNumber?: string;
    amountSar: number;
    dueDate?: string;
    isNoBreakdown: boolean;
    primaryDocHtml: string;
  } | null>(null);

  const syncHeaderBell = useCallback(async () => {
    if (!onUnreadChanged) return;
    try {
      const res = await apiRequest<{ unreadCount: number }>("/notifications?limit=1");
      if (typeof res?.unreadCount === "number") onUnreadChanged(res.unreadCount);
    } catch {
      // non-blocking
    }
  }, [onUnreadChanged]);

  const loadFinance = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await apiRequest<FinancePayload>("/finance");
        setData(res);

        // Trigger Web Audio chime when brand-new urgent/high smart alerts appear (if enabled & unmuted)
        if (res.settings?.features?.audioNotificationsEnabled && !getFinanceAudioMuted()) {
          const newAlerts = (res.activeAlerts || []).filter((a) => !seenAlertIdsRef.current.has(a.id));
          if (initialLoadDoneRef.current && newAlerts.length > 0) {
            const hasUrgent = newAlerts.some((a) => a.severity === "URGENT");
            playFinanceNotificationChime(hasUrgent ? "urgent" : "alert");
          }
        }
        for (const a of res.activeAlerts || []) seenAlertIdsRef.current.add(a.id);
        initialLoadDoneRef.current = true;
      } catch (err: unknown) {
        onToast("error", err instanceof Error ? err.message : t("تعذر تحميل بيانات الحسابات", "Failed to load accounts"));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [onToast, t]
  );

  useEffect(() => {
    loadFinance();
  }, [loadFinance]);

  useAutoSync(() => void loadFinance(true), ["finance", "requests", "procedures", "customers"]);

  // Handle cross-module deep links (Global Search / Smart Notifications / Client 360 / EntityJumpLink)
  useEffect(() => {
    if (!navFilter) return;
    const validTabs: FinanceTabKey[] = [
      "invoices",
      "payments",
      "expenses",
      "quotes",
      "vouchers",
      "profitability",
      "statement",
      "audit_log",
      "treasury",
      "journal_vat",
      "candidate_accounts",
      "payroll",
    ];
    if (navFilter.tab && validTabs.includes(navFilter.tab as FinanceTabKey)) {
      setTab(navFilter.tab as FinanceTabKey);
    }
    const rawHighlight = (navFilter.highlight || "").trim();
    const explicitSearch = (navFilter.search || "").trim();
    if (explicitSearch) {
      setSearchQuery(explicitSearch);
    } else if (rawHighlight && !rawHighlight.includes(":")) {
      setSearchQuery(rawHighlight);
    }
    const code = rawHighlight || explicitSearch;
    if (code) {
      setPreset("ALL");
      setHighlightCode(code);
      const upper = code.toUpperCase();
      if (navFilter.tab === "candidate_accounts" || upper.startsWith("CND-")) setTab("candidate_accounts");
      else if (navFilter.tab === "payroll" || upper.startsWith("PRL-")) setTab("payroll");
      else if (upper.startsWith("QUOTE:") || upper.startsWith("QUO-")) setTab("quotes");
      else if (upper.startsWith("INVOICE:") || upper.startsWith("INV-")) setTab("invoices");
      else if (upper.startsWith("PMT-")) setTab("payments");
      else if (upper.startsWith("EXP-")) setTab("expenses");
      else if (upper.startsWith("RCV-") || upper.startsWith("PAY-")) setTab("vouchers");
    }
  }, [navFilter]);

  // Breadcrumb sub-view label sync
  useEffect(() => {
    if (!onSubViewChange) return;
    const labels: Record<FinanceTabKey, string> = {
      invoices: t("الفواتير والمستحقات", "Invoices"),
      payments: t("الدفعات والقيود العكسية", "Payments & Reversals"),
      expenses: t("المصروفات التشغيلية", "Expenses"),
      quotes: t("عروض الأسعار", "Quotes"),
      vouchers: t("سندات القبض والصرف", "Vouchers"),
      profitability: t("ربحية الطلبات والمندوبين", "Profitability & Delegates"),
      statement: t("كشف الحساب التفصيلي", "Account Statement"),
      audit_log: t("سجل الحركة المالية", "Financial Audit Log"),
      treasury: t("الخزائن والبنوك", "Treasury & Banks"),
      journal_vat: t("القيود والضريبة", "Journal & VAT"),
      candidate_accounts: t("ذمم المرشحين", "Candidate Accounts"),
      payroll: t("رواتب الموظفين", "Employee Payroll"),
    };
    onSubViewChange(labels[tab]);
    return () => onSubViewChange(null);
  }, [tab, onSubViewChange, t]);

  const settings: FinanceSettings = data?.settings || DEFAULT_FINANCE_SETTINGS;
  const rbac = data?.rbac || {
    canView: true,
    canCreateQuote: false,
    canCreateInvoice: false,
    canRecordPayment: false,
    canRecordExpense: false,
    canReversePayment: currentUser.isOfficeOwner || Boolean(currentUser.permissions?.includes("finance:reversal:create")),
    canManageAttachments: false,
    canEditMetadata: false,
    canManageSettings: currentUser.isOfficeOwner || currentUser.roles.includes("General Manager"),
    canViewAuditLog: currentUser.isOfficeOwner,
    canViewStatement: currentUser.isOfficeOwner,
    canViewProfitability: currentUser.isOfficeOwner,
    canDeleteInvoice: currentUser.isOfficeOwner,
    canApproveExpense: currentUser.isOfficeOwner || Boolean(currentUser.permissions?.includes("finance:expense:approve")),
    canExport: currentUser.isOfficeOwner,
    canManageTreasury: currentUser.isOfficeOwner || Boolean(currentUser.permissions?.includes("finance:treasury:manage")),
    canViewJournal: currentUser.isOfficeOwner || Boolean(currentUser.permissions?.includes("finance:journal:view")),
    canViewVat: currentUser.isOfficeOwner || Boolean(currentUser.permissions?.includes("finance:vat:view")),
    financialMasked: Boolean(currentUser.fieldMasking?.hideFinancialAmounts),
    phonesMasked: Boolean(currentUser.fieldMasking?.hideClientPhones),
  };

  // Fallback tab if profitability feature gets toggled off
  useEffect(() => {
    if (tab === "profitability" && !settings.features.requestProfitabilityEnabled) {
      setTab("invoices");
    }
  }, [tab, settings.features.requestProfitabilityEnabled]);

  const requestMap = useMemo(() => {
    const map = new Map<string, FinanceRequestOption>();
    for (const r of data?.requests || []) map.set(r.id, r);
    return map;
  }, [data?.requests]);

  const invoiceMap = useMemo(() => {
    const map = new Map<string, InvoiceRecord>();
    for (const inv of data?.invoices || []) map.set(inv.id, inv);
    return map;
  }, [data?.invoices]);

  const paymentMap = useMemo(() => {
    const map = new Map<string, PaymentRecord>();
    for (const p of data?.payments || []) map.set(p.id, p);
    return map;
  }, [data?.payments]);

  const reversedOriginalIds = useMemo(() => {
    const set = new Set<string>();
    for (const p of data?.payments || []) {
      if (p.isReversal && p.reversedPaymentId) set.add(p.reversedPaymentId);
    }
    return set;
  }, [data?.payments]);

  const effectiveOfficePrint = useMemo(() => {
    const src = data?.office;
    return {
      nameAr: src?.nameAr || parentOffice?.nameAr || "وسيط التعاون للاستقدام",
      nameEn: src?.nameEn || parentOffice?.nameEn || "WASIT AL TAOUN for Recruitment",
      crNumber: src?.crNumber ?? parentOffice?.crNumber ?? null,
      licenseNumber: src?.licenseNumber ?? parentOffice?.licenseNumber ?? null,
      phone: src?.phone ?? parentOffice?.phone ?? null,
      email: src?.email ?? parentOffice?.email ?? null,
      addressAr: src?.addressAr ?? parentOffice?.addressAr ?? null,
      addressEn: src?.addressEn ?? parentOffice?.addressEn ?? null,
      logoDataUrl: src?.logoDataUrl ?? parentOffice?.logoDataUrl ?? null,
      stampDataUrl: src?.stampDataUrl ?? parentOffice?.stampDataUrl ?? null,
      taxNumber: src?.taxNumber ?? settings.officeTaxNumber ?? null,
      iban: src?.iban ?? settings.officeIban ?? null,
    };
  }, [data?.office, parentOffice, settings.officeTaxNumber, settings.officeIban]);

  // Effective preset (supports natural Arabic search terms automatically)
  const naturalPreset = detectNaturalPreset(searchQuery);
  const activePreset = preset !== "ALL" ? preset : naturalPreset || "ALL";
  const effectiveQuery = naturalPreset && preset === "ALL" ? "" : searchQuery;

  // Filtered datasets across all tabs
  const filteredInvoices = useMemo(() => {
    return (data?.invoices || []).filter((inv) => {
      const reqInfo = requestMap.get(inv.requestId);
      if (activePreset === "OVERDUE" && !isInvoiceOverdue(inv)) return false;
      if (activePreset === "PARTIAL" && inv.status !== "PARTIALLY_PAID") return false;
      if (activePreset === "REVERSALS" && inv.status !== "REFUNDED") return false;
      if (activePreset === "LINKED_REQUESTS" && !inv.requestId) return false;
      return matchesFinanceQuery(effectiveQuery, [
        inv.code,
        reqInfo?.code,
        reqInfo?.customerName,
        inv.status,
        inv.notes,
        inv.clientTaxNumber,
      ]);
    });
  }, [data?.invoices, requestMap, activePreset, effectiveQuery]);

  const filteredPayments = useMemo(() => {
    return (data?.payments || []).filter((p) => {
      const inv = invoiceMap.get(p.invoiceId);
      const reqInfo = requestMap.get(p.requestId);
      if (activePreset === "REVERSALS" && !p.isReversal) return false;
      if (activePreset === "PARTIAL" && p.paymentType !== "PARTIAL") return false;
      if (activePreset === "LINKED_REQUESTS" && !p.requestId) return false;
      return matchesFinanceQuery(effectiveQuery, [
        p.code,
        p.referenceNo,
        inv?.code,
        reqInfo?.code,
        reqInfo?.customerName,
        p.paymentNotes,
        p.method,
      ]);
    });
  }, [data?.payments, invoiceMap, requestMap, activePreset, effectiveQuery]);

  const filteredExpenses = useMemo(() => {
    return (data?.expenses || []).filter((e) => {
      const reqInfo = e.requestId ? requestMap.get(e.requestId) : undefined;
      if (activePreset === "LINKED_REQUESTS" && !e.requestId) return false;
      if (activePreset === "GENERAL_EXPENSES" && Boolean(e.requestId)) return false;
      if (activePreset === "REVERSALS" && !e.isReversal) return false;
      return matchesFinanceQuery(effectiveQuery, [
        e.code,
        e.referenceNo,
        e.category,
        e.description,
        reqInfo?.code,
        reqInfo?.customerName,
        e.requestId ? "طلب" : "عام عامه مصروف عام",
      ]);
    });
  }, [data?.expenses, requestMap, activePreset, effectiveQuery]);

  const filteredQuotes = useMemo(() => {
    return (data?.quotes || []).filter((q) => {
      const reqInfo = requestMap.get(q.requestId);
      if (activePreset === "LINKED_REQUESTS" && !q.requestId) return false;
      return matchesFinanceQuery(effectiveQuery, [
        q.code,
        reqInfo?.code,
        reqInfo?.customerName,
        q.status,
        q.notes,
      ]);
    });
  }, [data?.quotes, requestMap, activePreset, effectiveQuery]);

  const filteredVouchers = useMemo(() => {
    return (data?.vouchers || []).filter((v) => {
      if (activePreset === "REVERSALS" && !v.referenceNo.startsWith("REV-")) return false;
      return matchesFinanceQuery(effectiveQuery, [
        v.code,
        v.referenceNo,
        v.partyName,
        v.description,
        v.paymentNotes,
        v.type,
      ]);
    });
  }, [data?.vouchers, activePreset, effectiveQuery]);

  // Toggle audio mute
  function handleToggleMute() {
    const next = !audioMuted;
    setAudioMuted(next);
    setFinanceAudioMuted(next);
    if (!next && settings.features.audioNotificationsEnabled) {
      playFinanceNotificationChime("payment");
    }
    onToast(
      "info",
      next
        ? t("تم كتم التنبيهات الصوتية المالية", "Financial audio alerts muted")
        : t("تم تفعيل التنبيهات الصوتية المالية", "Financial audio alerts enabled")
    );
  }

  // Action Handlers
  async function handleSaveSettings(next: FinanceSettings) {
    try {
      await apiRequest("/finance/settings", { method: "PATCH", body: next });
      onToast("success", t("تم حفظ إعدادات الحسابات والقوالب وتوثيقها في سجل التدقيق", "Finance controls & templates saved"));
      await loadFinance(true);
    } catch (err: unknown) {
      onToast("error", err instanceof Error ? err.message : t("تعذر حفظ الإعدادات", "Failed to save settings"));
      throw err;
    }
  }

  async function handleCreateQuote(payload: {
    requestId: string;
    baseAmountSar: number;
    exemptGovFeesSar: number;
    vatIncluded: boolean;
    vatRate: number;
    amountSar: number;
    lineItems?: import("../shared/types").FinanceLineItem[];
    taxMode?: import("../shared/types").TaxMode;
    customPerItemVat?: boolean;
    originalEnteredTotalSar?: number;
    validDays: number;
    clientTaxNumber: string | null;
    notes: string | null;
  }) {
    try {
      const res = await apiRequest<{ quote: QuoteRecord }>("/finance/quotes", {
        method: "POST",
        body: payload,
      });
      setData((prev) =>
        prev ? { ...prev, quotes: [res.quote, ...prev.quotes.filter((q) => q.id !== res.quote.id)] } : prev
      );
      syncBus.emit({ scope: "finance", endpoint: "/finance/quotes", method: "POST" });
      onToast("success", `${t("تم إصدار عرض السعر بنجاح:", "Quote created:")} ${res.quote.code}`);
      setTab("quotes");
      setHighlightCode(res.quote.code);
      scrollAndFocusTarget(`quote:${res.quote.id}`);
      openQuotePrint(res.quote);
      void loadFinance(true);
    } catch (err: unknown) {
      onToast("error", err instanceof Error ? err.message : t("تعذر إنشاء عرض السعر", "Failed to create quote"));
      throw err;
    }
  }

  async function handleConvertQuote(quote: QuoteRecord) {
    setConvertingQuoteId(quote.id);
    try {
      const res = await apiRequest<{ invoice: InvoiceRecord }>(`/finance/quotes/${quote.id}/convert`, {
        method: "POST",
        body: { dueDays: settings.defaultInvoiceDueDays },
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              invoices: [res.invoice, ...prev.invoices.filter((inv) => inv.id !== res.invoice.id)],
              quotes: prev.quotes.map((q) =>
                q.id === quote.id ? { ...q, convertedInvoiceId: res.invoice.id } : q
              ),
            }
          : prev
      );
      syncBus.emit({ scope: "finance", endpoint: `/finance/quotes/${quote.id}/convert`, method: "POST" });
      onToast(
        "success",
        t(
          `تم تحويل عرض السعر ${quote.code} إلى الفاتورة الرسمية ${res.invoice.code}`,
          `Converted ${quote.code} into invoice ${res.invoice.code}`
        )
      );
      setTab("invoices");
      setHighlightCode(res.invoice.code);
      scrollAndFocusTarget(`invoice:${res.invoice.id}`);
      openInvoicePrint(res.invoice);
      void loadFinance(true);
    } catch (err: unknown) {
      onToast("error", err instanceof Error ? err.message : t("تعذر تحويل عرض السعر", "Failed to convert quote"));
    } finally {
      setConvertingQuoteId(null);
    }
  }

  async function handleCreateInvoice(payload: {
    requestId: string;
    baseAmountSar: number;
    exemptGovFeesSar: number;
    vatIncluded: boolean;
    vatRate: number;
    totalAmountSar: number;
    lineItems?: import("../shared/types").FinanceLineItem[];
    taxMode?: import("../shared/types").TaxMode;
    customPerItemVat?: boolean;
    originalEnteredTotalSar?: number;
    dueDays: number;
    clientTaxNumber: string | null;
    notes: string | null;
  }) {
    try {
      const res = await apiRequest<{ invoice: InvoiceRecord }>("/finance/invoices", {
        method: "POST",
        body: payload,
      });
      setData((prev) =>
        prev ? { ...prev, invoices: [res.invoice, ...prev.invoices.filter((inv) => inv.id !== res.invoice.id)] } : prev
      );
      syncBus.emit({ scope: "finance", endpoint: "/finance/invoices", method: "POST" });
      onToast("success", `${t("تم إصدار الفاتورة بنجاح:", "Invoice issued:")} ${res.invoice.code}`);
      setTab("invoices");
      setHighlightCode(res.invoice.code);
      scrollAndFocusTarget(`invoice:${res.invoice.id}`);
      openInvoicePrint(res.invoice);
      void loadFinance(true);
    } catch (err: unknown) {
      onToast("error", err instanceof Error ? err.message : t("تعذر إصدار الفاتورة", "Failed to issue invoice"));
      throw err;
    }
  }

  async function handleRecordPayment(payload: {
    invoiceId: string;
    amountSar: number;
    paymentType: PaymentType;
    method: PaymentMethod;
    treasuryAccountId?: string | null;
    referenceNo?: string;
    paymentNotes?: string;
    methodNote?: string;
    responsibleEmployeeName?: string;
    proofFileName?: string;
    proofFileBase64?: string;
  }) {
    try {
      const res = await apiRequest<{ payment: PaymentRecord; voucher: VoucherRecord }>("/finance/payments", {
        method: "POST",
        idempotencyKey: `pay-${payload.invoiceId}-${Date.now()}`,
        body: payload,
      });
      if (settings.features.audioNotificationsEnabled && !audioMuted) {
        playFinanceNotificationChime("payment");
      }
      onToast(
        "success",
        t(
          `تم اعتماد الدفعة ${res.payment.code} وإصدار سند القبض ${res.voucher.code}`,
          `Posted payment ${res.payment.code} & receipt ${res.voucher.code}`
        )
      );
      await loadFinance(true);
      await syncHeaderBell();
    } catch (err: unknown) {
      onToast("error", err instanceof Error ? err.message : t("تعذر تسجيل الدفعة", "Failed to record payment"));
      throw err;
    }
  }

  async function handleReversePayment(paymentId: string, reason: string) {
    try {
      const res = await apiRequest<{ reversal: PaymentRecord; voucher: VoucherRecord }>(
        `/finance/payments/${paymentId}/reverse`,
        {
          method: "POST",
          idempotencyKey: `rev-${paymentId}-${Date.now()}`,
          body: { reason },
        }
      );
      if (settings.features.audioNotificationsEnabled && !audioMuted) {
        playFinanceNotificationChime("urgent");
      }
      onToast(
        "success",
        t(
          `تم إصدار القيد العكسي ${res.reversal.code} وسند الصرف ${res.voucher.code}`,
          `Issued reversal ${res.reversal.code} & voucher ${res.voucher.code}`
        )
      );
      await loadFinance(true);
      await syncHeaderBell();
    } catch (err: unknown) {
      onToast("error", err instanceof Error ? err.message : t("تعذر تنفيذ القيد العكسي", "Failed to reverse payment"));
      throw err;
    }
  }

  async function handleApproveExpense(expenseId: string) {
    try {
      await apiRequest(`/finance/expenses/${expenseId}/approve`, { method: "POST", body: {} });
      onToast("success", t("تم اعتماد المصروف وخصمه من الخزينة", "Expense approved & posted"));
      await loadFinance(true);
    } catch (err: unknown) {
      onToast("error", err instanceof Error ? err.message : t("تعذر اعتماد المصروف", "Approval failed"));
    }
  }

  async function handleRejectExpense(expenseId: string) {
    const reason = window.prompt(t("يرجى كتابة سبب رفض المصروف:", "Enter rejection reason:"));
    if (!reason || reason.trim().length < 2) return;
    try {
      await apiRequest(`/finance/expenses/${expenseId}/reject`, {
        method: "POST",
        body: { reason: reason.trim() },
      });
      onToast("info", t("تم رفض المصروف", "Expense rejected"));
      await loadFinance(true);
    } catch (err: unknown) {
      onToast("error", err instanceof Error ? err.message : t("تعذر رفض المصروف", "Rejection failed"));
    }
  }

  async function handleConfirmDeleteFinanceRecord() {
    if (!deleteTarget || deletingRecord) return;
    setDeletingRecord(true);
    const endpoint =
      deleteTarget.type === "QUOTE"
        ? `/finance/quotes/${deleteTarget.id}`
        : deleteTarget.type === "INVOICE"
          ? `/finance/invoices/${deleteTarget.id}`
          : `/finance/expenses/${deleteTarget.id}`;
    try {
      await apiRequest(endpoint, { method: "DELETE", skipOfflineQueue: true });
      const deletedCode = deleteTarget.code;
      setDeleteTarget(null);
      onToast(
        "info",
        t(
          `تم نقل السجل المالي (${deletedCode}) إلى سلة المهملات`,
          `Moved (${deletedCode}) to Recycle Bin`
        )
      );
      await loadFinance(true);
    } catch (err: unknown) {
      onToast(
        "error",
        err instanceof Error ? err.message : t("تعذر حذف السجل المالي", "Delete failed")
      );
    } finally {
      setDeletingRecord(false);
    }
  }

  async function handleRecordExpense(payload: {
    requestId: string | null;
    chargeToClient?: boolean;
    chargeToCandidate?: boolean;
    candidateId?: string | null;
    delegateUserId: string | null;
    procedureId: string | null;
    category: string;
    description: string;
    amountSar: number;
    method: PaymentMethod;
    treasuryAccountId?: string | null;
    referenceNo?: string;
    methodNote?: string;
    responsibleEmployeeName?: string;
    proofFileName?: string;
    proofFileBase64?: string;
  }) {
    try {
      const res = await apiRequest<{ expense: { code: string }; voucher: { code: string } }>("/finance/expenses", {
        method: "POST",
        idempotencyKey: `exp-${Date.now()}`,
        body: payload,
      });
      onToast(
        "success",
        t(
          `تم تسجيل المصروف ${res.expense.code} وإصدار سند الصرف ${res.voucher.code}`,
          `Posted expense ${res.expense.code} & voucher ${res.voucher.code}`
        )
      );
      await loadFinance(true);
    } catch (err: unknown) {
      if (isOfflineQueuedError(err)) {
        onToast("info", err.message);
      } else {
        onToast("error", err instanceof Error ? err.message : t("تعذر تسجيل المصروف", "Failed to record expense"));
      }
      throw err;
    }
  }

  async function handleSaveMetadata(
    entityType: "INVOICE" | "QUOTE" | "PAYMENT" | "EXPENSE",
    id: string,
    payload: Record<string, string | null>
  ) {
    try {
      await apiRequest(`/finance/metadata/${entityType}/${id}`, {
        method: "PATCH",
        body: payload,
      });
      onToast("success", t("تم حفظ التعديل الوصفي وتوثيقه في سجل التدقيق", "Non-ledger metadata updated & audited"));
      await loadFinance(true);
    } catch (err: unknown) {
      onToast("error", err instanceof Error ? err.message : t("تعذر حفظ التعديل", "Failed to update metadata"));
      throw err;
    }
  }

  async function handleUploadAttachment(
    targetType: AttachmentModalTarget["targetType"],
    targetId: string,
    fileName: string,
    contentBase64: string
  ) {
    try {
      await apiRequest("/finance/attachments", {
        method: "POST",
        body: { targetType, targetId, fileName, contentBase64 },
      });
      onToast("success", t("تم رفع مرفق الإثبات المالي بنجاح", "Proof attachment uploaded"));
      await loadFinance(true);
    } catch (err: unknown) {
      onToast("error", err instanceof Error ? err.message : t("تعذر رفع المرفق", "Failed to upload attachment"));
    }
  }

  async function handleReplaceAttachment(docId: string, fileName: string, contentBase64: string) {
    try {
      await apiRequest(`/finance/attachments/${docId}`, {
        method: "PATCH",
        body: { fileName, contentBase64 },
      });
      onToast("success", t("تم استبدال مرفق الإثبات المالي بنجاح", "Proof attachment replaced"));
      await loadFinance(true);
    } catch (err: unknown) {
      onToast("error", err instanceof Error ? err.message : t("تعذر استبدال المرفق", "Failed to replace attachment"));
    }
  }

  async function handleDeleteAttachment(docId: string) {
    try {
      await apiRequest(`/finance/attachments/${docId}`, { method: "DELETE" });
      onToast("success", t("تم حذف المرفق المالي وتوثيقه في سجل التدقيق", "Attachment deleted"));
      await loadFinance(true);
    } catch (err: unknown) {
      onToast("error", err instanceof Error ? err.message : t("تعذر حذف المرفق", "Failed to delete attachment"));
    }
  }

  // Organized PDF-Only Export via PrintPreviewModal (Strictly blocked when hideFinancialAmounts or !canExport!)
  function handleExportPdf() {
    if (rbac.financialMasked || rbac.canExport === false) {
      onToast("error", t("التصدير المالي محجوب وفق إعدادات صلاحيات حسابك", "Financial export is restricted for your account"));
      return;
    }
    setPrintPreview(
      buildFinanceTabPdfReport({
        tab,
        lang,
        officeName: data?.office?.nameAr || "وسيط التعاون للاستقدام",
        summary,
        filteredInvoices,
        filteredPayments,
        filteredExpenses,
        filteredQuotes,
        filteredVouchers,
        profitability: data?.profitability || [],
        requestMap,
        invoiceMap,
      })
    );
  }

  // Print Preview Helpers
  function openInvoicePrint(inv: InvoiceRecord) {
    if (rbac.financialMasked) return;
    const reqInfo = requestMap.get(inv.requestId);
    const linkedPayments = (data?.payments || []).filter((p) => p.invoiceId === inv.id);
    const html = buildInvoicePrintHtml({
      invoice: inv,
      customerName: reqInfo?.customerName || "-",
      customerPhone: rbac.phonesMasked ? undefined : reqInfo?.customerPhone,
      requestCode: reqInfo?.code || "-",
      payments: linkedPayments,
      office: effectiveOfficePrint,
      lang,
    });
    setPrintPreview({
      title: `${inv.code} — ${
        inv.taxMode === "NO_BREAKDOWN"
          ? t("فاتورة مالية رسمية", "Official Financial Invoice")
          : t("فاتورة ضريبية رسمية", "Official Tax Invoice")
      }`,
      html,
      fileName: `${inv.code}.pdf`,
      onOpenFinancialClaim: () => {
        setPrintPreview(null);
        openFinancialClaimForInvoice(inv);
      },
    });
  }

  function openFinancialClaimForInvoice(inv: InvoiceRecord) {
    if (rbac.financialMasked) return;
    const reqInfo = requestMap.get(inv.requestId);
    const linkedPayments = (data?.payments || []).filter((p) => p.invoiceId === inv.id);
    const primaryDocHtml = buildInvoicePrintHtml({
      invoice: inv,
      customerName: reqInfo?.customerName || "-",
      customerPhone: rbac.phonesMasked ? undefined : reqInfo?.customerPhone,
      requestCode: reqInfo?.code || "-",
      payments: linkedPayments,
      office: effectiveOfficePrint,
      lang,
    });
    const remaining = Math.max(0, inv.totalAmountSar - inv.paidAmountSar);
    setFinancialClaimTarget({
      docKind: "invoice",
      docCode: inv.code,
      requestCode: reqInfo?.code || "",
      customerName: reqInfo?.customerName || "العميل الكريم",
      customerPhone: rbac.phonesMasked ? undefined : reqInfo?.customerPhone,
      customerTaxNumber: inv.clientTaxNumber || undefined,
      amountSar: remaining > 0 ? remaining : inv.totalAmountSar,
      dueDate: inv.dueDate,
      isNoBreakdown: inv.taxMode === "NO_BREAKDOWN",
      primaryDocHtml,
    });
  }

  function openFinancialClaimForQuote(q: QuoteRecord) {
    if (rbac.financialMasked) return;
    const reqInfo = requestMap.get(q.requestId);
    const primaryDocHtml = buildQuotePrintHtml({
      quote: q,
      customerName: reqInfo?.customerName || "-",
      customerPhone: rbac.phonesMasked ? undefined : reqInfo?.customerPhone,
      requestCode: reqInfo?.code || "-",
      office: effectiveOfficePrint,
      lang,
    });
    setFinancialClaimTarget({
      docKind: "quote",
      docCode: q.code,
      requestCode: reqInfo?.code || "",
      customerName: reqInfo?.customerName || "العميل الكريم",
      customerPhone: rbac.phonesMasked ? undefined : reqInfo?.customerPhone,
      customerTaxNumber: q.clientTaxNumber || undefined,
      amountSar: q.amountSar,
      dueDate: q.validUntil,
      isNoBreakdown: q.taxMode === "NO_BREAKDOWN",
      primaryDocHtml,
    });
  }

  function openQuotePrint(q: QuoteRecord) {
    if (rbac.financialMasked) return;
    const reqInfo = requestMap.get(q.requestId);
    const html = buildQuotePrintHtml({
      quote: q,
      customerName: reqInfo?.customerName || "-",
      customerPhone: rbac.phonesMasked ? undefined : reqInfo?.customerPhone,
      requestCode: reqInfo?.code || "-",
      office: effectiveOfficePrint,
      lang,
    });
    setPrintPreview({
      title: `${q.code} — ${t("عرض سعر رسمي", "Official Quotation")}`,
      html,
      fileName: `${q.code}.pdf`,
      onOpenFinancialClaim: () => {
        setPrintPreview(null);
        openFinancialClaimForQuote(q);
      },
    });
  }

  function openVoucherPrint(v: VoucherRecord) {
    if (rbac.financialMasked) return;
    const linkedPayment = paymentMap.get(v.linkedEntityId);
    const linkedInvoice = linkedPayment ? invoiceMap.get(linkedPayment.invoiceId) : null;
    const html = buildVoucherPrintHtml({
      voucher: v,
      linkedInvoice,
      office: effectiveOfficePrint,
      lang,
    });
    setPrintPreview({
      title: `${v.code} — ${v.type === "RECEIPT" ? t("سند قبض", "Receipt Voucher") : t("سند صرف", "Payment Voucher")}`,
      html,
      fileName: `${v.code}.pdf`,
    });
  }

  // WhatsApp Builders (respecting whatsappFinanceRemindersEnabled, hideClientPhones, consentNotifications)
  function sendInvoiceViaWhatsApp(inv: InvoiceRecord) {
    const reqInfo = requestMap.get(inv.requestId);
    const remaining = Math.max(0, inv.totalAmountSar - inv.paidAmountSar);
    const msg = renderFinanceTemplate(settings.templates.PAYMENT_REMINDER, {
      customerName: reqInfo?.customerName || "عميلنا العزيز",
      requestCode: reqInfo?.code || "",
      code: inv.code,
      amountSar: remaining > 0 ? remaining : inv.totalAmountSar,
      dueDate: inv.dueDate,
      officeName: effectiveOfficePrint.nameAr,
      officeIban: effectiveOfficePrint.iban,
    });
    navigateToWhatsAppChat(onNavigate, reqInfo?.customerPhoneRaw, {
      clientId: inv.customerId,
      clientName: reqInfo?.customerName || inv.code,
      entityType: "client",
      entityId: inv.customerId,
      entityCode: inv.code,
      invoiceId: inv.id,
      prefillMessage: msg,
      onToast,
    });
  }

  function sendQuoteViaWhatsApp(q: QuoteRecord) {
    const reqInfo = requestMap.get(q.requestId);
    const msg = renderFinanceTemplate(settings.templates.QUOTE_SHARE, {
      customerName: reqInfo?.customerName || "عميلنا العزيز",
      requestCode: reqInfo?.code || "",
      code: q.code,
      amountSar: q.amountSar,
      dueDate: q.validUntil,
      officeName: effectiveOfficePrint.nameAr,
      officeIban: effectiveOfficePrint.iban,
    });
    navigateToWhatsAppChat(onNavigate, reqInfo?.customerPhoneRaw, {
      clientId: q.customerId,
      clientName: reqInfo?.customerName || q.code,
      entityType: "client",
      entityId: q.customerId,
      entityCode: q.code,
      quoteId: q.id,
      prefillMessage: msg,
      onToast,
    });
  }

  function getInvoiceWhatsAppHref(inv: InvoiceRecord): string | null {
    return buildInvoiceWhatsAppHrefHelper(
      inv,
      requestMap.get(inv.requestId),
      settings,
      effectiveOfficePrint,
      Boolean(rbac.phonesMasked || rbac.financialMasked)
    );
  }

  function getQuoteWhatsAppHref(q: QuoteRecord): string | null {
    return buildQuoteWhatsAppHrefHelper(
      q,
      requestMap.get(q.requestId),
      settings,
      effectiveOfficePrint,
      Boolean(rbac.phonesMasked || rbac.financialMasked)
    );
  }

  function sendReceiptViaWhatsApp(v: VoucherRecord) {
    const pay = paymentMap.get(v.linkedEntityId);
    const reqInfo = pay ? requestMap.get(pay.requestId) : undefined;
    const msg = `السلام عليكم ${v.partyName}، نرفق لكم إشعار سند القبض رقم ${v.code} بمبلغ ${v.amountSar} ريال سعودي — ${effectiveOfficePrint.nameAr}.`;
    navigateToWhatsAppChat(onNavigate, reqInfo?.customerPhoneRaw, {
      clientId: pay?.customerId || undefined,
      clientName: v.partyName || v.code,
      entityType: "client",
      entityId: pay?.customerId || undefined,
      entityCode: v.code,
      prefillMessage: msg,
      onToast,
    });
  }

  function getReceiptWhatsAppHref(v: VoucherRecord): string | null {
    const pay = paymentMap.get(v.linkedEntityId);
    return buildReceiptWhatsAppHrefHelper(
      v,
      pay,
      pay ? requestMap.get(pay.requestId) : undefined,
      settings,
      effectiveOfficePrint,
      Boolean(rbac.phonesMasked || rbac.financialMasked)
    );
  }

  function openDelegateCommissionExpense(due: FinanceDelegateDueRow) {
    setExpensePreselectedRequestId(due.requestId);
    setExpensePreselectedDelegate({
      userId: due.delegateUserId,
      procedureId: due.procedureId,
      category: "عمولة مندوب خارجي",
      description: `عمولة المندوب ${due.delegateName} عن المرشحة ${due.candidateName} (${due.procedureCode} / ${due.requestCode})`,
    });
    setExpenseModalOpen(true);
  }

  function openDirectRequestExpense(requestId: string) {
    setExpensePreselectedRequestId(requestId);
    setExpensePreselectedDelegate(null);
    setExpenseModalOpen(true);
  }

  const toggleMobileCard = (id: string) =>
    setExpandedMobileIds((prev) => ({ ...prev, [id]: !prev[id] }));

  if (loading && !data) {
    return (
      <div className="space-y-4 p-4">
        <div className="h-16 rounded-xl bg-slate-100 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="h-24 rounded-xl bg-slate-100 animate-pulse" />
          ))}
        </div>
        <div className="h-64 rounded-xl bg-slate-100 animate-pulse" />
      </div>
    );
  }

  const summary = data?.summary || {
    currency: "SAR" as const,
    totalInvoicedSar: 0,
    totalCollectedSar: 0,
    outstandingReceivablesSar: 0,
    totalExpensesSar: 0,
    operationalCashSurplusSar: 0,
  };

  const attachmentsByEntity = data?.attachmentsByEntity || {};
  const activeAlerts = data?.activeAlerts || [];
  const activeAttachmentList = attachmentTarget
    ? attachmentsByEntity[`${attachmentTarget.targetType}:${attachmentTarget.targetId}`] || []
    : [];

  const tabs: Array<{ key: FinanceTabKey; label: string; count: number }> = [
    { key: "invoices", label: t("الفواتير", "Invoices"), count: filteredInvoices.length },
    { key: "payments", label: t("الدفعات والعكس", "Payments & Reversals"), count: filteredPayments.length },
    { key: "expenses", label: t("المصروفات", "Expenses"), count: filteredExpenses.length },
    { key: "quotes", label: t("عروض الأسعار", "Quotes"), count: filteredQuotes.length },
    { key: "vouchers", label: t("سندات القبض والصرف", "Vouchers"), count: filteredVouchers.length },
    ...(settings.features.requestProfitabilityEnabled && !rbac.financialMasked && rbac.canViewProfitability !== false
      ? [
          {
            key: "profitability" as const,
            label: t("ربحية الطلبات والمندوبين", "Profitability & Delegates"),
            count: (data?.profitability || []).length,
          },
        ]
      : []),
    ...(rbac.canViewStatement
      ? [
          {
            key: "statement" as const,
            label: t("كشف الحساب", "Statement"),
            count: (data?.requests || []).length,
          },
        ]
      : []),
    ...(rbac.canViewAuditLog
      ? [
          {
            key: "audit_log" as const,
            label: t("سجل الحركة المالية", "Audit Log"),
            count: 0,
          },
        ]
      : []),
    {
      key: "treasury" as const,
      label: t("الخزائن والبنوك", "Treasury & Banks"),
      count: (data?.treasuryAccounts || []).length,
    },
    ...(rbac.canViewJournal || rbac.canViewVat
      ? [
          {
            key: "journal_vat" as const,
            label: t("القيود والضريبة", "Journal & VAT"),
            count: 0,
          },
        ]
      : []),
    ...(rbac.canViewCandidateLedger
      ? [
          {
            key: "candidate_accounts" as const,
            label: t("ذمم المرشحين", "Candidate Accounts"),
            count: (data?.candidates || []).filter((c) => c.currentDebtSar > 0).length,
          },
        ]
      : []),
    ...(rbac.canViewPayroll
      ? [
          {
            key: "payroll" as const,
            label: t("رواتب الموظفين", "Payroll"),
            count: (data?.staffOptions || []).length,
          },
        ]
      : []),
  ];

  const presets: Array<{ key: FinanceSmartPreset; label: string }> = [
    { key: "ALL", label: t("الكل", "All") },
    { key: "OVERDUE", label: t("فواتير متأخرة / مستحقة", "Overdue / Due") },
    { key: "PARTIAL", label: t("مدفوعة جزئياً", "Partially Paid") },
    { key: "REVERSALS", label: t("قيود عكسية واسترداد", "Reversals & Refunds") },
    { key: "LINKED_REQUESTS", label: t("مرتبطة بطلبات استقدام", "Linked to Requests") },
    { key: "GENERAL_EXPENSES", label: t("مصروفات عامة", "General Expenses") },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("الحسابات التشغيلية (ريال سعودي)", "Operational Accounts (SAR)")}
        subtitle={t(
          "دفتر مالي تشغيلي محصّن ضد الحذف وتكرار الحوالات — التصحيح يتم بالقيود العكسية المعتمدة فقط",
          "Non-deletable operational ledger with duplicate reference guard — corrections via compensating reversals only"
        )}
        actions={
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
            {/* Manager Settings Button (Owner & Office Manager ONLY) */}
            {rbac.canManageSettings && (
              <button
                type="button"
                data-guide-id="fin-settings"
                onClick={() => setSettingsOpen(true)}
                className="w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1 inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[36px] rounded-xl border border-[#C9A227]/50 bg-[#FFFBEB] px-3 sm:px-3.5 py-1.5 text-xs sm:text-sm font-bold text-[#92400E] hover:bg-[#FEF3C7] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Settings2 className="h-4 w-4 shrink-0" />
                <span className="truncate">{t("إعدادات الحسابات والقوالب", "Controls & Templates")}</span>
              </button>
            )}

            {rbac.canCreateQuote && !rbac.financialMasked && (
              <button
                type="button"
                data-guide-id="fin-new-quote"
                onClick={() => setQuoteModalOpen(true)}
                className={`${BTN_SECONDARY} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1`}
              >
                <Plus className="h-4 w-4 text-[#0F766E] shrink-0" />
                <span className="truncate">{t("عرض سعر", "Quote")}</span>
              </button>
            )}

            {rbac.canCreateInvoice && !rbac.financialMasked && (
              <button
                type="button"
                data-guide-id="fin-new-invoice"
                onClick={() => setInvoiceModalOpen(true)}
                className={`${BTN_TEAL} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1`}
              >
                <Plus className="h-4 w-4 shrink-0" />
                <span className="truncate">{t("فاتورة", "Invoice")}</span>
              </button>
            )}

            {rbac.canRecordPayment && !rbac.financialMasked && (
              <button
                type="button"
                data-guide-id="fin-record-payment"
                onClick={() => {
                  setPaymentPreselectedInvoiceId(undefined);
                  setPaymentModalOpen(true);
                }}
                className="w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1 inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[36px] rounded-xl bg-[#047857] px-3 sm:px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-white hover:bg-[#065F46] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Receipt className="h-4 w-4 shrink-0" />
                <span className="truncate">{t("تسجيل دفعة", "Payment")}</span>
              </button>
            )}

            {rbac.canRecordExpense && !rbac.financialMasked && (
              <button
                type="button"
                data-guide-id="fin-record-expense"
                onClick={() => {
                  setExpensePreselectedRequestId(null);
                  setExpensePreselectedDelegate(null);
                  setExpenseModalOpen(true);
                }}
                className={`${BTN_PRIMARY} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1`}
              >
                <Plus className="h-4 w-4 text-[#C9A227] shrink-0" />
                <span className="truncate">{t("مصروف", "Expense")}</span>
              </button>
            )}
          </div>
        }
      />

      {/* Financial Masking Notice */}
      {rbac.financialMasked && (
        <div className="flex items-start gap-2.5 rounded-xl border border-[#FCD34D] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E]">
          <Lock className="h-4.5 w-4.5 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">{t("وضع حجب البيانات المالية مفعّل على حسابك", "Financial Amount Masking Active")}</div>
            <div className="mt-0.5">
              {t(
                "وفقاً لإعدادات حوكمة المكتب، تم إخفاء المبالغ المالية وتصدير PDF ومعاينة المرفقات المالية لحسابك.",
                "Per Office Management governance, monetary values, PDF exports, and financial attachments are masked for your account."
              )}
            </div>
          </div>
        </div>
      )}

      {/* Live Financial Smart Alerts Strip */}
      {activeAlerts.length > 0 && !rbac.financialMasked && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2]/70 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#991B1B]">
              <BellRing className="h-4 w-4 shrink-0" />
              <span>
                {t(
                  `تنبيهات مالية ذكية تتطلب متابعة (${activeAlerts.length})`,
                  `Actionable Financial Smart Alerts (${activeAlerts.length})`
                )}
              </span>
            </div>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
            {activeAlerts.slice(0, 4).map((alert) => {
              const waHref =
                alert.type === "FINANCE_INVOICE_OVERDUE" &&
                settings.features.whatsappFinanceRemindersEnabled &&
                !rbac.phonesMasked &&
                alert.customerConsent &&
                alert.customerPhoneRaw
                  ? buildFinanceWhatsAppHref(
                      alert.customerPhoneRaw,
                      renderFinanceTemplate(settings.templates.PAYMENT_REMINDER, {
                        customerName: alert.customerName,
                        requestCode: alert.requestCode,
                        code: alert.code,
                        amountSar: alert.amountSar,
                        remainingSar: alert.amountSar,
                        dueDate: alert.dueDate || "",
                        officeName: effectiveOfficePrint.nameAr,
                        officeIban: effectiveOfficePrint.iban,
                      })
                    )
                  : null;

              return (
                <div
                  key={alert.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#FCA5A5]/60 bg-white px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-bold text-[#0F2933]">
                      <AlertTriangle
                        className={`h-3.5 w-3.5 shrink-0 ${
                          alert.severity === "URGENT" ? "text-[#DC2626]" : "text-[#C9A227]"
                        }`}
                      />
                      <span className="truncate">{lang === "ar" ? alert.titleAr : alert.titleEn}</span>
                    </div>
                    <div className="text-[11px] text-[#475569] mt-0.5 truncate">
                      {lang === "ar" ? alert.bodyAr : alert.bodyEn}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const upperCode = String(alert.code || "").toUpperCase();
                        const targetTab: FinanceTabKey =
                          alert.type === "FINANCE_QUOTE_EXPIRING" || upperCode.startsWith("QUO-")
                            ? "quotes"
                            : alert.type === "FINANCE_PAYMENT_RECEIVED" ||
                                alert.type === "FINANCE_REVERSAL_ISSUED" ||
                                upperCode.startsWith("PMT-")
                              ? "payments"
                              : upperCode.startsWith("EXP-")
                                ? "expenses"
                                : "invoices";
                        const targetPrefix =
                          targetTab === "quotes"
                            ? "quote"
                            : targetTab === "payments"
                              ? "payment"
                              : targetTab === "expenses"
                                ? "expense"
                                : "invoice";
                        setPreset("ALL");
                        setTab(targetTab);
                        setSearchQuery(alert.code);
                        setHighlightCode(alert.code);
                        const focusKey = `${targetPrefix}:${alert.entityId || alert.code}`;
                        window.requestAnimationFrame(() => {
                          scrollAndFocusTarget(focusKey);
                        });
                      }}
                      className="rounded-md border border-[#CBD5E1] px-2 py-1 text-[11px] font-semibold text-[#0F2933] hover:bg-[#F8FAFC] whitespace-nowrap shrink-0"
                    >
                      {t("عرض", "Inspect")}
                    </button>
                    {waHref && (
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md bg-[#0F766E] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#0D655E] whitespace-nowrap shrink-0"
                      >
                        <MessageCircle className="h-3 w-3" />
                        {t("تذكير واتساب", "WhatsApp")}
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 5 KPI Summary Cards (Single-Elevation, 2-col balanced mobile grid) */}
      <div data-guide-id="fin-kpi-strip" className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 sm:gap-3 [&>*:last-child]:col-span-2 lg:[&>*:last-child]:col-span-1">
        <KpiCard
          label={t("إجمالي المفوتر", "Total Invoiced")}
          value={`${formatSarAmount(summary.totalInvoicedSar, rbac.financialMasked)} SAR`}
          meta={t(`${(data?.invoices || []).length} فاتورة`, `${(data?.invoices || []).length} invoices`)}
          onClick={() => setTab("invoices")}
        />
        <KpiCard
          label={t("إجمالي المحصّل", "Total Collected")}
          value={`${formatSarAmount(summary.totalCollectedSar, rbac.financialMasked)} SAR`}
          meta={t("صافي بعد القيود العكسية", "Net after reversals")}
          accent="teal"
          onClick={() => setTab("payments")}
        />
        <KpiCard
          label={t("المستحقات المتبقية", "Outstanding Receivables")}
          value={`${formatSarAmount(summary.outstandingReceivablesSar, rbac.financialMasked)} SAR`}
          meta={t("فواتير غير مسددة بالكامل", "Unpaid invoice balance")}
          accent="gold"
          onClick={() => {
            setTab("invoices");
            setPreset("OVERDUE");
          }}
        />
        <KpiCard
          label={t("المصروفات التشغيلية", "Operational Expenses")}
          value={`${formatSarAmount(summary.totalExpensesSar, rbac.financialMasked)} SAR`}
          meta={t("طلبات مباشرة + عامة", "Direct & office costs")}
          onClick={() => setTab("expenses")}
        />
        <KpiCard
          label={t("الفائض النقدي التشغيلي", "Operational Cash Surplus")}
          value={`${formatSarAmount(summary.operationalCashSurplusSar, rbac.financialMasked)} SAR`}
          meta={t(
            "تدفق نقدي (المحصّل − المصروفات) وليس صافي ربح محاسبي",
            "Cash flow surplus (Collected − Expenses), not net profit"
          )}
          accent={summary.operationalCashSurplusSar >= 0 ? "teal" : "danger"}
        />
      </div>

      {/* Unified Search + Smart Filter Presets + Excel/CSV Export Bar */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 space-y-3">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setHighlightCode(null);
              }}
              placeholder={t(
                "بحث فوري: INV-... أو QUO-... أو RCV-... أو TRF-... أو REQ-... أو اسم العميل...",
                "Instant search: INV-..., QUO-..., RCV-..., TRF-..., REQ-..., or Client Name..."
              )}
              className="w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] py-2 ps-9 pe-9 text-xs text-[#0F2933] focus:border-[#0F766E] focus:bg-white focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setHighlightCode(null);
                }}
                className="absolute end-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F2933]"
                aria-label={t("مسح البحث", "Clear")}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto shrink-0">
          <button
            type="button"
            disabled={rbac.financialMasked || rbac.canExport === false}
            onClick={handleExportPdf}
            title={
              rbac.financialMasked
                ? t("التصدير محجوب عند تفعيل إخفاء المبالغ المالية", "Export blocked while amounts are masked")
                : t("تصدير العرض الحالي كملف PDF منظم", "Export current view as organized PDF")
            }
            className="w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1 min-h-[40px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-teal-700 bg-white px-3 sm:px-3.5 py-2 text-xs font-bold text-teal-800 hover:bg-teal-50 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="h-4 w-4 shrink-0" />
            <span className="truncate">{t("تصدير PDF", "Export PDF")}</span>
          </button>

          <button
            type="button"
            disabled={rbac.financialMasked || rbac.canExport === false}
            onClick={() => {
              if (tab === "quotes") {
                void exportStyledExcel({
                  filename: "wasit-finance-quotes",
                  sheetName: "عروض الأسعار",
                  title: "عروض الأسعار — وسيط التعاون",
                  columns: [
                    { key: "code", header: "رقم العرض", width: 14 },
                    { key: "customerName", header: "العميل", width: 24 },
                    { key: "amountSar", header: "الإجمالي (ر.س)", width: 16, align: "center" },
                    { key: "vatAmountSar", header: "الضريبة (ر.س)", width: 14, align: "center" },
                    { key: "status", header: "الحالة", width: 14 },
                    { key: "validUntil", header: "صالح حتى", width: 16 },
                    { key: "createdAt", header: "تاريخ الإنشاء", width: 20, accessor: (r) => formatFinanceDateTime(String(r.createdAt || "")) },
                  ],
                  rows: filteredQuotes as unknown as Record<string, unknown>[],
                }).then(() => onToast("success", t("تم تصدير عروض الأسعار إلى Excel", "Quotes exported to Excel")));
              } else if (tab === "payments") {
                void exportStyledExcel({
                  filename: "wasit-finance-payments",
                  sheetName: "الدفعات",
                  title: "سجل الدفعات — وسيط التعاون",
                  columns: [
                    { key: "code", header: "رقم السند", width: 14 },
                    { key: "customerName", header: "العميل", width: 24 },
                    { key: "amountSar", header: "المبلغ (ر.س)", width: 16, align: "center" },
                    { key: "method", header: "طريقة الدفع", width: 16 },
                    { key: "operationNo", header: "رقم العملية", width: 16 },
                    { key: "referenceNo", header: "المرجع", width: 18 },
                    { key: "createdAt", header: "التاريخ والوقت", width: 20, accessor: (r) => formatFinanceDateTime(String(r.createdAt || "")) },
                  ],
                  rows: filteredPayments as unknown as Record<string, unknown>[],
                }).then(() => onToast("success", t("تم تصدير الدفعات إلى Excel", "Payments exported to Excel")));
              } else if (tab === "expenses") {
                void exportStyledExcel({
                  filename: "wasit-finance-expenses",
                  sheetName: "المصروفات",
                  title: "سجل المصروفات — وسيط التعاون",
                  columns: [
                    { key: "code", header: "رقم المصروف", width: 14 },
                    { key: "category", header: "التصنيف", width: 18 },
                    { key: "description", header: "البيان", width: 28 },
                    { key: "amountSar", header: "المبلغ (ر.س)", width: 16, align: "center" },
                    { key: "method", header: "الطريقة", width: 14 },
                    { key: "operationNo", header: "رقم العملية", width: 16 },
                    { key: "createdAt", header: "التاريخ والوقت", width: 20, accessor: (r) => formatFinanceDateTime(String(r.createdAt || "")) },
                  ],
                  rows: filteredExpenses as unknown as Record<string, unknown>[],
                }).then(() => onToast("success", t("تم تصدير المصروفات إلى Excel", "Expenses exported to Excel")));
              } else if (tab === "vouchers") {
                void exportStyledExcel({
                  filename: "wasit-finance-vouchers",
                  sheetName: "السندات",
                  title: "سجل سندات القبض والصرف — وسيط التعاون",
                  columns: [
                    { key: "code", header: "رقم السند", width: 14 },
                    { key: "type", header: "النوع", width: 14, accessor: (r) => (r.type === "RECEIPT" ? "سند قبض" : "سند صرف") },
                    { key: "partyName", header: "الطرف", width: 24 },
                    { key: "description", header: "البيان", width: 28 },
                    { key: "amountSar", header: "المبلغ (ر.س)", width: 16, align: "center" },
                    { key: "method", header: "طريقة الدفع", width: 14 },
                    { key: "referenceNo", header: "المرجع", width: 18 },
                    { key: "createdAt", header: "التاريخ والوقت", width: 20, accessor: (r) => formatFinanceDateTime(String(r.createdAt || "")) },
                  ],
                  rows: filteredVouchers as unknown as Record<string, unknown>[],
                }).then(() => onToast("success", t("تم تصدير السندات إلى Excel", "Vouchers exported to Excel")));
              } else if (tab === "profitability") {
                void exportStyledExcel({
                  filename: "wasit-finance-profitability",
                  sheetName: "ربحية الطلبات",
                  title: "تحليل ربحية الطلبات — وسيط التعاون",
                  columns: [
                    { key: "requestCode", header: "رقم الطلب", width: 14 },
                    { key: "customerName", header: "العميل", width: 24 },
                    { key: "totalInvoicedSar", header: "المفوتر (ر.س)", width: 16, align: "center" },
                    { key: "totalCollectedSar", header: "المحصل (ر.س)", width: 16, align: "center" },
                    { key: "totalExpensesSar", header: "المصروفات (ر.س)", width: 16, align: "center" },
                    { key: "netProfitSar", header: "صافي الربح (ر.س)", width: 16, align: "center" },
                  ],
                  rows: (data?.profitability || []) as unknown as Record<string, unknown>[],
                }).then(() => onToast("success", t("تم تصدير ربحية الطلبات إلى Excel", "Profitability exported to Excel")));
              } else {
                void exportStyledExcel({
                  filename: "wasit-finance-invoices",
                  sheetName: "الفواتير",
                  title: "سجل الفواتير — وسيط التعاون",
                  columns: [
                    { key: "code", header: "رقم الفاتورة", width: 14 },
                    { key: "customerName", header: "العميل", width: 24 },
                    { key: "totalAmountSar", header: "الإجمالي (ر.س)", width: 16, align: "center" },
                    { key: "paidAmountSar", header: "المدفوع (ر.س)", width: 16, align: "center" },
                    { key: "status", header: "الحالة", width: 14 },
                    { key: "dueDate", header: "تاريخ الاستحقاق", width: 16 },
                    { key: "createdAt", header: "تاريخ الإنشاء", width: 20, accessor: (r) => formatFinanceDateTime(String(r.createdAt || "")) },
                  ],
                  rows: filteredInvoices as unknown as Record<string, unknown>[],
                }).then(() => onToast("success", t("تم تصدير الفواتير إلى Excel", "Invoices exported to Excel")));
              }
            }}
            className="w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1 min-h-[40px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50/80 px-3 sm:px-3.5 py-2 text-xs font-bold text-teal-800 hover:bg-teal-100 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="h-4 w-4 text-teal-700 shrink-0" />
            <span className="truncate">{t("تصدير Excel", "Export Excel")}</span>
          </button>

          {rbac.canRecordExpense && (
            <button
              type="button"
              onClick={() => setShowExpenseImport(true)}
              className="w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1 min-h-[40px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50/80 px-3 sm:px-3.5 py-2 text-xs font-bold text-teal-800 hover:bg-teal-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="h-4 w-4 text-teal-700 shrink-0" />
              <span className="truncate">{t("استيراد مصروفات Excel", "Import Expenses")}</span>
            </button>
          )}
          </div>
        </div>

        {/* Smart Filter Preset Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 sm:flex-wrap">
          {presets.map((p) => {
            const active = activePreset === p.key;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => {
                  setPreset(p.key);
                  if (p.key === "OVERDUE" || p.key === "PARTIAL") setTab("invoices");
                  else if (p.key === "REVERSALS") setTab("payments");
                  else if (p.key === "GENERAL_EXPENSES") setTab("expenses");
                }}
                className={`min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-semibold transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? "bg-teal-700 text-white shadow-sm"
                    : "bg-white text-slate-700 border border-slate-200 hover:bg-teal-50 hover:border-teal-200"
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Section Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto border-b border-[#E2E8F0] pb-px">
        {tabs.map((item) => {
          const isActive = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`min-h-[42px] inline-flex items-center gap-1.5 rounded-t-lg px-3 sm:px-3.5 py-2 text-xs font-bold border-b-2 transition whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? "border-[#0F766E] text-[#0F2933] bg-white"
                  : "border-transparent text-[#64748B] hover:text-[#0F2933]"
              }`}
            >
              {item.key === "profitability" && <TrendingUp className="h-3.5 w-3.5 text-[#0F766E]" />}
              <span>{item.label}</span>
              <span className="text-[11px] font-mono text-[#64748B]" dir="ltr">
                ({item.count})
              </span>
            </button>
          );
        })}
      </div>

      <UserSafeBoundary
        scope="module"
        sectionLabel={`finance-${tab}`}
        resetKey={tab}
        isAdmin={Boolean(currentUser.isOfficeOwner || currentUser.roles.includes("General Manager"))}
        onRetry={() => void loadFinance(true)}
      >
      {/* TAB 1: INVOICES */}
      {tab === "invoices" && (
        filteredInvoices.length === 0 ? (
          <EmptyState message={t("لا توجد فواتير مطابقة للبحث أو الفلتر المحدد", "No invoices match the current filter")} />
        ) : (
          <>
            {/* Desktop Invoices Table */}
            <div data-wasit-results-container="true" className="hidden md:block overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white">
              <table className="w-full text-sm">
                <thead className="bg-[#F8FAFC] text-xs font-bold text-[#475569] border-b border-[#E2E8F0]">
                  <tr>
                    <th className="px-4 py-3 text-start">{t("رقم الفاتورة", "Invoice #")}</th>
                    <th className="px-4 py-3 text-start">{t("العميل والطلب", "Client & Request")}</th>
                    <th className="px-4 py-3 text-start">{t("الإجمالي والضريبة", "Total & VAT")}</th>
                    <th className="px-4 py-3 text-start">{t("المدفوع / المتبقي", "Paid / Due")}</th>
                    <th className="px-4 py-3 text-start">{t("الاستحقاق والحالة", "Due & Status")}</th>
                    <th className="px-4 py-3 text-end">{t("الإجراءات", "Actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F6]">
                  {filteredInvoices.map((inv) => {
                    const reqInfo = requestMap.get(inv.requestId);
                    const remaining = Math.max(0, inv.totalAmountSar - inv.paidAmountSar);
                    const overdue = isInvoiceOverdue(inv);
                    const waHref = getInvoiceWhatsAppHref(inv);
                    const attCount = (attachmentsByEntity[`INVOICE:${inv.id}`] || []).length;
                    const isHighlighted = highlightCode && inv.code.toLowerCase() === highlightCode.toLowerCase();

                    return (
                      <tr
                        key={inv.id}
                        data-focus-target={`invoice:${inv.id}`}
                        data-entity-id={inv.code}
                        data-wasit-entity-id={inv.code}
                        data-wasit-entity-code={inv.id}
                        className={`hover:bg-[#F8FAFC]/80 ${isHighlighted ? "bg-[#F0FDFA]" : ""}`}
                      >
                        <td className="px-4 py-3">
                          <div className="font-mono text-xs font-bold text-[#0F2933]" dir="ltr">
                            {inv.code}
                          </div>
                          <div className="font-mono text-[11px] text-[#64748B]" dir="ltr">
                            {formatFinanceDateTime(inv.createdAt)}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          {reqInfo ? (
                            <button
                              type="button"
                              onClick={() => setClientDrawerTarget({ id: reqInfo.customerId, name: reqInfo.customerName })}
                              className="font-semibold text-[#0F2933] hover:text-[#0F766E] hover:underline text-xs text-start cursor-pointer"
                            >
                              {reqInfo.customerName}
                            </button>
                          ) : (
                            <div className="font-semibold text-[#0F2933] text-xs">-</div>
                          )}
                          {reqInfo ? (
                            <EntityJumpLink
                              entityType="request"
                              entityId={reqInfo.id}
                              label={reqInfo.code}
                              className="font-mono text-[11px] block"
                            />
                          ) : (
                            <span className="font-mono text-[11px] text-[#64748B] block" dir="ltr">-</span>
                          )}
                          {rbac.canViewActor && data?.actorNameByUserId?.[inv.createdByUserId] && (
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              {t("بواسطة:", "By:")} {data.actorNameByUserId[inv.createdByUserId]}
                            </div>
                          )}
                          {inv.notes && <div className="text-[11px] text-[#64748B] truncate max-w-[220px]">{inv.notes}</div>}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-bold text-[#0F2933] tabular-nums" dir="ltr">
                            {formatSarAmount(inv.totalAmountSar, rbac.financialMasked)} SAR
                          </div>
                          {!rbac.financialMasked && inv.taxMode === "NO_BREAKDOWN" ? (
                            <div className="text-[11px] text-[#64748B]">
                              {t("بدون تفصيل ضريبي", "No tax breakdown")}
                            </div>
                          ) : (
                            !rbac.financialMasked && (inv.vatAmountSar || 0) > 0 && (
                              <div className="text-[11px] text-[#64748B] tabular-nums" dir="ltr">
                                VAT ({inv.vatRate ?? 15}%): {formatSarAmount(inv.vatAmountSar || 0)}
                                {(inv.exemptGovFeesSar || 0) > 0
                                  ? ` · Gov: ${formatSarAmount(inv.exemptGovFeesSar || 0)}`
                                  : ""}
                              </div>
                            )
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <div className="font-semibold text-[#047857] tabular-nums" dir="ltr">
                            {formatSarAmount(inv.paidAmountSar, rbac.financialMasked)} SAR
                          </div>
                          <div
                            className={`tabular-nums font-semibold ${
                              remaining > 0 ? "text-[#B45309]" : "text-[#64748B]"
                            }`}
                            dir="ltr"
                          >
                            {t("متبقي:", "Rem:")} {formatSarAmount(remaining, rbac.financialMasked)} SAR
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusText status={inv.status} />
                            {overdue && <StatusText status="OVERDUE" />}
                          </div>
                          <div className="font-mono text-[11px] text-[#64748B] mt-0.5 tabular-nums" dir="ltr">
                            {inv.dueDate.slice(0, 10)}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-end">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {rbac.canRecordPayment && !rbac.financialMasked && remaining > 0.01 && inv.status !== "VOIDED" && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPaymentPreselectedInvoiceId(inv.id);
                                  setPaymentModalOpen(true);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#047857] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#065F46] whitespace-nowrap shrink-0"
                              >
                                <Receipt className="h-3.5 w-3.5" />
                                {t("سداد", "Pay")}
                              </button>
                            )}
                            {settings.features.whatsappFinanceRemindersEnabled && !rbac.phonesMasked && !rbac.financialMasked && (
                              <button
                                type="button"
                                onClick={() => sendInvoiceViaWhatsApp(inv)}
                                className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50/80 px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-100 whitespace-nowrap shrink-0 cursor-pointer"
                                title={t("إرسال الفاتورة عبر واتساب", "Send Invoice via WhatsApp")}
                              >
                                <MessageCircle className="h-3.5 w-3.5 text-teal-700" />
                                {t("إرسال واتساب", "WhatsApp")}
                              </button>
                            )}
                            {settings.features.receiptAttachmentsEnabled && !rbac.financialMasked && (
                              <button
                                type="button"
                                onClick={() =>
                                  setAttachmentTarget({
                                    targetType: "INVOICE",
                                    targetId: inv.id,
                                    code: inv.code,
                                    label: reqInfo?.customerName || inv.code,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EB] px-2 py-1 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC] whitespace-nowrap shrink-0"
                                title={t("مرفقات الفاتورة", "Invoice Attachments")}
                              >
                                <Paperclip className="h-3.5 w-3.5" />
                                {attCount > 0 && <span className="tabular-nums">{attCount}</span>}
                              </button>
                            )}
                            {rbac.canEditMetadata && (
                              <button
                                type="button"
                                onClick={() => setMetadataTarget({ type: "INVOICE", record: inv })}
                                className="inline-flex items-center rounded-lg border border-[#D8E1EB] p-1.5 text-[#475569] hover:bg-[#F8FAFC]"
                                title={t("تعديل البيانات الوصفية فقط", "Edit Non-Ledger Metadata")}
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {!rbac.financialMasked && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openFinancialClaimForInvoice(inv)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#167D83]/35 bg-[#F0F8F8] px-2 py-1 text-xs font-semibold text-[#0F766E] hover:bg-[#E1F3F3] whitespace-nowrap shrink-0 cursor-pointer"
                                  title={t("إنشاء وتصدير المطالبة المالية (صفحة 2)", "Open Financial Claim Sheet")}
                                >
                                  <FilePlus2 className="h-3.5 w-3.5" />
                                  <span className="hidden xl:inline">{t("المطالبة المالية", "Claim")}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openInvoicePrint(inv)}
                                  className="inline-flex items-center rounded-lg border border-[#D8E1EB] p-1.5 text-[#0F2933] hover:bg-[#F8FAFC] cursor-pointer"
                                  title={t("طباعة الفاتورة الضريبية", "Print Tax Invoice")}
                                >
                                  <Printer className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                            {rbac.canDeleteInvoice &&
                              inv.paidAmountSar <= 0 &&
                              inv.status !== "PAID" &&
                              inv.status !== "PARTIALLY_PAID" &&
                              inv.status !== "REFUNDED" &&
                              !(data?.payments || []).some((p) => p.invoiceId === inv.id) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteTarget({
                                      type: "INVOICE",
                                      id: inv.id,
                                      code: inv.code,
                                      label: `${inv.code} (${reqInfo?.customerName || "-"})`,
                                    })
                                  }
                                  className="inline-flex items-center rounded-lg border border-rose-200 bg-rose-50/70 p-1.5 text-rose-600 hover:bg-rose-100 cursor-pointer"
                                  title={t("نقل الفاتورة غير المسددة إلى سلة المهملات", "Move unsettled invoice to Recycle Bin")}
                                  aria-label={t("حذف الفاتورة", "Delete Invoice")}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Invoices Expandable Cards */}
            <div className="md:hidden space-y-2.5">
              {filteredInvoices.map((inv) => {
                const reqInfo = requestMap.get(inv.requestId);
                const remaining = Math.max(0, inv.totalAmountSar - inv.paidAmountSar);
                const overdue = isInvoiceOverdue(inv);
                const waHref = getInvoiceWhatsAppHref(inv);
                const isOpen = Boolean(expandedMobileIds[inv.id]);
                return (
                  <div
                    key={inv.id}
                    data-focus-target={`invoice:${inv.id}`}
                    data-entity-id={inv.code}
                    data-wasit-entity-id={inv.code}
                    data-wasit-entity-code={inv.id}
                    className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 space-y-2"
                  >
                    <button
                      type="button"
                      onClick={() => toggleMobileCard(inv.id)}
                      className="w-full flex items-center justify-between gap-2 text-start"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#0F2933]" dir="ltr">
                            {inv.code}
                          </span>
                          <StatusText status={inv.status} />
                          {overdue && <StatusText status="OVERDUE" />}
                        </div>
                        <div className="text-xs font-semibold text-[#334155] truncate mt-0.5">
                          {reqInfo?.customerName || "-"}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-bold text-xs text-[#0F2933] tabular-nums" dir="ltr">
                          {formatSarAmount(inv.totalAmountSar, rbac.financialMasked)} SAR
                        </span>
                        {isOpen ? <ChevronUp className="h-4 w-4 text-[#64748B]" /> : <ChevronDown className="h-4 w-4 text-[#64748B]" />}
                      </div>
                    </button>

                    {isOpen && (
                      <div className="pt-2 border-t border-[#EEF2F6] space-y-2.5 text-xs">
                        <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F8FAFC] p-2.5">
                          <div>
                            <div className="text-[10px] text-[#64748B]">{t("المدفوع", "Paid")}</div>
                            <div className="font-bold text-[#047857] tabular-nums" dir="ltr">
                              {formatSarAmount(inv.paidAmountSar, rbac.financialMasked)} SAR
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-[#64748B]">{t("المتبقي", "Remaining")}</div>
                            <div className="font-bold text-[#B45309] tabular-nums" dir="ltr">
                              {formatSarAmount(remaining, rbac.financialMasked)} SAR
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-[#64748B]">{t("الطلب", "Request")}</div>
                            <div className="font-mono text-[#0F766E]" dir="ltr">{reqInfo?.code || "-"}</div>
                          </div>
                          <div>
                            <div className="text-[10px] text-[#64748B]">{t("تاريخ الاستحقاق", "Due Date")}</div>
                            <div className="font-mono text-[#475569]" dir="ltr">{inv.dueDate.slice(0, 10)}</div>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {rbac.canRecordPayment && !rbac.financialMasked && remaining > 0.01 && inv.status !== "VOIDED" && (
                            <button
                              type="button"
                              onClick={() => {
                                setPaymentPreselectedInvoiceId(inv.id);
                                setPaymentModalOpen(true);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#047857] px-2.5 py-1.5 text-xs font-semibold text-white"
                            >
                              <Receipt className="h-3.5 w-3.5" />
                              {t("تسجيل دفعة", "Record Payment")}
                            </button>
                          )}
                          {waHref && (
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg bg-[#0F766E] px-2.5 py-1.5 text-xs font-semibold text-white"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              {t("تذكير واتساب", "WhatsApp")}
                            </a>
                          )}
                          {!rbac.financialMasked && (
                            <>
                              <button
                                type="button"
                                onClick={() => openFinancialClaimForInvoice(inv)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#167D83]/35 bg-[#F0F8F8] px-2.5 py-1.5 text-xs font-semibold text-[#0F766E]"
                              >
                                <FilePlus2 className="h-3.5 w-3.5" />
                                {t("المطالبة المالية", "Claim")}
                              </button>
                              <button
                                type="button"
                                onClick={() => openInvoicePrint(inv)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EB] px-2.5 py-1.5 text-xs font-semibold text-[#0F2933]"
                              >
                                <Printer className="h-3.5 w-3.5" />
                                {t("طباعة", "Print")}
                              </button>
                            </>
                          )}
                          {rbac.canDeleteInvoice &&
                            inv.paidAmountSar <= 0 &&
                            inv.status !== "PAID" &&
                            inv.status !== "PARTIALLY_PAID" &&
                            inv.status !== "REFUNDED" &&
                            !(data?.payments || []).some((p) => p.invoiceId === inv.id) && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDeleteTarget({
                                    type: "INVOICE",
                                    id: inv.id,
                                    code: inv.code,
                                    label: `${inv.code} (${reqInfo?.customerName || "-"})`,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-600 cursor-pointer"
                                aria-label={t("حذف الفاتورة", "Delete Invoice")}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                {t("حذف", "Delete")}
                              </button>
                            )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )
      )}

      {/* TAB 2: PAYMENTS & REVERSALS */}
      {tab === "payments" && (
        filteredPayments.length === 0 ? (
          <EmptyState message={t("لا توجد دفعات أو قيود عكسية مطابقة للبحث", "No payments or reversals match the filter")} />
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white">
              <table className="w-full text-sm">
                <thead className="bg-[#F8FAFC] text-xs font-bold text-[#475569] border-b border-[#E2E8F0]">
                  <tr>
                    <th className="px-4 py-3 text-start">{t("رقم القيد", "Payment #")}</th>
                    <th className="px-4 py-3 text-start">{t("العميل والفاتورة", "Client & Invoice")}</th>
                    <th className="px-4 py-3 text-start">{t("الطريقة والمرجع", "Method & Ref")}</th>
                    <th className="px-4 py-3 text-start">{t("المبلغ", "Amount")}</th>
                    <th className="px-4 py-3 text-start">{t("النوع / الحالة", "Type")}</th>
                    <th className="px-4 py-3 text-end">{t("الإجراءات", "Actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F6]">
                  {filteredPayments.map((p) => {
                    const inv = invoiceMap.get(p.invoiceId);
                    const reqInfo = requestMap.get(p.requestId);
                    const alreadyReversed = reversedOriginalIds.has(p.id);
                    const attCount = (attachmentsByEntity[`PAYMENT:${p.id}`] || []).length;
                    const linkedVoucher = (data?.vouchers || []).find((v) => v.id === p.receiptVoucherId);
                    const isHighlighted = highlightCode && p.code.toLowerCase() === highlightCode.toLowerCase();

                    return (
                      <tr
                        key={p.id}
                        data-focus-target={`payment:${p.id}`}
                        data-entity-id={p.code}
                        data-wasit-entity-id={p.code}
                        data-wasit-entity-code={p.id}
                        className={`hover:bg-[#F8FAFC]/80 ${
                          isHighlighted ? "bg-[#F0FDFA]" : p.isReversal ? "bg-[#FEF2F2]/40" : ""
                        }`}
                      >
                        <td className="px-4 py-3">
                          <div className="font-mono text-xs font-bold text-[#0F2933]" dir="ltr">{p.code}</div>
                          <div className="font-mono text-[11px] text-[#64748B]" dir="ltr">{formatFinanceDateTime(p.createdAt)}</div>
                        </td>
                        <td className="px-4 py-3">
                          {reqInfo ? (
                            <button
                              type="button"
                              onClick={() => setClientDrawerTarget({ id: reqInfo.customerId, name: reqInfo.customerName })}
                              className="text-xs font-semibold text-[#0F2933] hover:text-[#0F766E] hover:underline text-start cursor-pointer"
                            >
                              {reqInfo.customerName}
                            </button>
                          ) : (
                            <div className="text-xs font-semibold text-[#0F2933]">-</div>
                          )}
                          <div className="font-mono text-[11px] text-[#0F766E]" dir="ltr">
                            {inv?.code || "-"} · {reqInfo?.code || "-"}
                          </div>
                          {rbac.canViewActor && data?.actorNameByUserId?.[p.recordedByUserId] && (
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              {t("بواسطة:", "By:")} {data.actorNameByUserId[p.recordedByUserId]}
                            </div>
                          )}
                          {p.paymentNotes && <div className="text-[11px] text-[#64748B] truncate max-w-[220px]">{p.paymentNotes}</div>}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <div className="font-semibold text-[#334155]">{localizeStatus(p.method, lang)}</div>
                          <div className="font-mono text-[11px] text-[#64748B]" dir="ltr">{p.referenceNo}</div>
                          {p.operationNo && (
                            <div className="font-mono text-[10px] text-[#0F766E]" dir="ltr">{p.operationNo}</div>
                          )}
                          {p.responsibleEmployeeName && (
                            <div className="text-[10px] text-slate-600">{t("المسؤول:", "Custodian:")} {p.responsibleEmployeeName}</div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`font-bold tabular-nums ${p.isReversal ? "text-[#DC2626]" : "text-[#047857]"}`}
                            dir="ltr"
                          >
                            {p.isReversal ? "-" : "+"}
                            {formatSarAmount(p.amountSar, rbac.financialMasked)} SAR
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <StatusText status={p.isReversal ? "REFUND" : p.paymentType} />
                          {alreadyReversed && (
                            <div className="text-[11px] font-semibold text-[#DC2626] mt-0.5">
                              {t("تم عكس هذه الدفعة", "Reversed")}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-end">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {settings.features.receiptAttachmentsEnabled && !rbac.financialMasked && (
                              <button
                                type="button"
                                onClick={() =>
                                  setAttachmentTarget({
                                    targetType: "PAYMENT",
                                    targetId: p.id,
                                    code: p.code,
                                    label: `${reqInfo?.customerName || "-"} (${p.referenceNo})`,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EB] px-2 py-1 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC] whitespace-nowrap shrink-0"
                                title={t("إثبات التحويل البنكي", "Transfer Proof")}
                              >
                                <Paperclip className="h-3.5 w-3.5 text-[#0F766E]" />
                                {attCount > 0 ? <span className="tabular-nums">{attCount}</span> : t("إثبات", "Proof")}
                              </button>
                            )}
                            {rbac.canEditMetadata && (
                              <button
                                type="button"
                                onClick={() => setMetadataTarget({ type: "PAYMENT", record: p })}
                                className="inline-flex items-center rounded-lg border border-[#D8E1EB] p-1.5 text-[#475569] hover:bg-[#F8FAFC]"
                                title={t("تعديل الملاحظات فقط", "Edit Notes Only")}
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {linkedVoucher && !rbac.financialMasked && (
                              <button
                                type="button"
                                onClick={() => openVoucherPrint(linkedVoucher)}
                                className="inline-flex items-center rounded-lg border border-[#D8E1EB] p-1.5 text-[#0F2933] hover:bg-[#F8FAFC]"
                                title={t("طباعة السند", "Print Voucher")}
                              >
                                <Printer className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {rbac.canReversePayment && !p.isReversal && !alreadyReversed && !rbac.financialMasked && (
                              <button
                                type="button"
                                onClick={() => setReversalTarget(p)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-1 text-xs font-bold text-[#DC2626] hover:bg-[#FEE2E2] whitespace-nowrap shrink-0"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                {t("قيد عكسي", "Reverse")}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Payments Cards */}
            <div className="md:hidden space-y-2.5">
              {filteredPayments.map((p) => {
                const reqInfo = requestMap.get(p.requestId);
                const alreadyReversed = reversedOriginalIds.has(p.id);
                const isOpen = Boolean(expandedMobileIds[p.id]);
                return (
                  <div key={p.id} className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 space-y-2">
                    <button
                      type="button"
                      onClick={() => toggleMobileCard(p.id)}
                      className="w-full flex items-center justify-between gap-2 text-start"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#0F2933]" dir="ltr">{p.code}</span>
                          <StatusText status={p.isReversal ? "REFUND" : p.paymentType} />
                        </div>
                        <div className="text-xs text-[#475569] truncate mt-0.5">{reqInfo?.customerName || "-"}</div>
                      </div>
                      <span
                        className={`font-bold text-xs tabular-nums shrink-0 ${p.isReversal ? "text-[#DC2626]" : "text-[#047857]"}`}
                        dir="ltr"
                      >
                        {p.isReversal ? "-" : "+"}
                        {formatSarAmount(p.amountSar, rbac.financialMasked)} SAR
                      </span>
                    </button>
                    {isOpen && (
                      <div className="pt-2 border-t border-[#EEF2F6] space-y-2 text-xs">
                        <div className="flex justify-between text-[#64748B]">
                          <span>{localizeStatus(p.method, lang)}</span>
                          <span className="font-mono" dir="ltr">{p.referenceNo}</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {settings.features.receiptAttachmentsEnabled && !rbac.financialMasked && (
                            <button
                              type="button"
                              onClick={() =>
                                setAttachmentTarget({
                                  targetType: "PAYMENT",
                                  targetId: p.id,
                                  code: p.code,
                                  label: reqInfo?.customerName || p.code,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EB] px-2.5 py-1 text-xs font-semibold text-[#334155]"
                            >
                              <Paperclip className="h-3.5 w-3.5" />
                              {t("المرفقات", "Proofs")}
                            </button>
                          )}
                          {rbac.canReversePayment && !p.isReversal && !alreadyReversed && !rbac.financialMasked && (
                            <button
                              type="button"
                              onClick={() => setReversalTarget(p)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#DC2626] px-2.5 py-1 text-xs font-bold text-white"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              {t("قيد عكسي / استرداد", "Reverse")}
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )
      )}

      {/* TAB 3: EXPENSES */}
      {tab === "expenses" && (
        filteredExpenses.length === 0 ? (
          <EmptyState message={t("لا توجد مصروفات مطابقة للبحث أو الفلتر المحدد", "No expenses match the current filter")} />
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white">
              <table className="w-full text-sm">
                <thead className="bg-[#F8FAFC] text-xs font-bold text-[#475569] border-b border-[#E2E8F0]">
                  <tr>
                    <th className="px-4 py-3 text-start">{t("رقم المصروف", "Expense #")}</th>
                    <th className="px-4 py-3 text-start">{t("التصنيف والبيان", "Category & Description")}</th>
                    <th className="px-4 py-3 text-start">{t("النطاق / الطلب", "Scope / Request")}</th>
                    <th className="px-4 py-3 text-start">{t("الطريقة والمرجع", "Method & Ref")}</th>
                    <th className="px-4 py-3 text-start">{t("المبلغ", "Amount")}</th>
                    <th className="px-4 py-3 text-end">{t("الإجراءات", "Actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F6]">
                  {filteredExpenses.map((e) => {
                    const reqInfo = e.requestId ? requestMap.get(e.requestId) : undefined;
                    const attCount = (attachmentsByEntity[`EXPENSE:${e.id}`] || []).length;
                    const linkedVoucher = (data?.vouchers || []).find((v) => v.id === e.paymentVoucherId);
                    const isHighlighted = highlightCode && e.code.toLowerCase() === highlightCode.toLowerCase();

                    return (
                      <tr
                        key={e.id}
                        data-focus-target={`expense:${e.id}`}
                        data-entity-id={e.code}
                        data-wasit-entity-id={e.code}
                        data-wasit-entity-code={e.id}
                        className={`hover:bg-[#F8FAFC]/80 ${isHighlighted ? "bg-[#F0FDFA]" : ""}`}
                      >
                        <td className="px-4 py-3">
                          <div className="font-mono text-xs font-bold text-[#0F2933]" dir="ltr">{e.code}</div>
                          <div className="font-mono text-[11px] text-[#64748B]" dir="ltr">{formatFinanceDateTime(e.createdAt)}</div>
                          {e.operationNo && (
                            <div className="font-mono text-[10px] text-[#0F766E]" dir="ltr">{e.operationNo}</div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-xs font-bold text-[#0F2933] flex flex-wrap items-center gap-1.5">
                            <span>{e.category}</span>
                            {e.chargeToClient && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                {t("على العميل", "Client Billable")}
                              </span>
                            )}
                            {e.approvalStatus === "PENDING_APPROVAL" && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                {t("بانتظار الاعتماد", "Pending Approval")}
                              </span>
                            )}
                            {e.approvalStatus === "APPROVED" && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                {t("معتمد", "Approved")}
                              </span>
                            )}
                            {e.approvalStatus === "REJECTED" && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold">
                                {t("مرفوض", "Rejected")}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[#475569] max-w-[260px] truncate">{e.description}</div>
                          {e.approvedByName && (
                            <div className="text-[10px] text-emerald-700 mt-0.5">
                              {e.approvalStatus === "REJECTED" ? t("رُفض بواسطة:", "Rejected by:") : t("اعتمد بواسطة:", "Approved by:")} {e.approvedByName}
                            </div>
                          )}
                          {rbac.canViewActor && data?.actorNameByUserId?.[e.recordedByUserId] && (
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              {t("بواسطة:", "By:")} {data.actorNameByUserId[e.recordedByUserId]}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {reqInfo ? (
                            <button
                              type="button"
                              onClick={() => onNavigate?.("requests", { highlight: reqInfo.code })}
                              className="font-mono font-semibold text-[#0F766E] hover:underline"
                              dir="ltr"
                            >
                              {reqInfo.code}
                            </button>
                          ) : (
                            <span className="text-[#64748B]">{t("مصروف تشغيلي عام", "General Office")}</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <div className="font-semibold text-[#334155]">{localizeStatus(e.method, lang)}</div>
                          <div className="font-mono text-[11px] text-[#64748B]" dir="ltr">{e.referenceNo}</div>
                        </td>
                        <td className="px-4 py-3 font-bold text-[#B91C1C] tabular-nums" dir="ltr">
                          -{formatSarAmount(e.amountSar, rbac.financialMasked)} SAR
                        </td>
                        <td className="px-4 py-3 text-end">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {rbac.canApproveExpense && e.approvalStatus === "PENDING_APPROVAL" && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleApproveExpense(e.id)}
                                  className="inline-flex items-center rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 cursor-pointer"
                                >
                                  {t("اعتماد", "Approve")}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleRejectExpense(e.id)}
                                  className="inline-flex items-center rounded-lg border border-rose-300 bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                                >
                                  {t("رفض", "Reject")}
                                </button>
                              </>
                            )}
                            {settings.features.receiptAttachmentsEnabled && !rbac.financialMasked && (
                              <button
                                type="button"
                                onClick={() =>
                                  setAttachmentTarget({
                                    targetType: "EXPENSE",
                                    targetId: e.id,
                                    code: e.code,
                                    label: `${e.category} — ${e.description}`,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EB] px-2 py-1 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC] whitespace-nowrap shrink-0"
                              >
                                <Paperclip className="h-3.5 w-3.5 text-[#0F766E]" />
                                {attCount > 0 ? <span className="tabular-nums">{attCount}</span> : t("فاتورة", "Bill")}
                              </button>
                            )}
                            {rbac.canEditMetadata && (
                              <button
                                type="button"
                                onClick={() => setMetadataTarget({ type: "EXPENSE", record: e })}
                                className="inline-flex items-center rounded-lg border border-[#D8E1EB] p-1.5 text-[#475569] hover:bg-[#F8FAFC]"
                                title={t("تعديل التصنيف والبيان فقط", "Edit Category/Description Only")}
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {linkedVoucher && !rbac.financialMasked && (
                              <button
                                type="button"
                                onClick={() => openVoucherPrint(linkedVoucher)}
                                className="inline-flex items-center rounded-lg border border-[#D8E1EB] p-1.5 text-[#0F2933] hover:bg-[#F8FAFC] cursor-pointer"
                                title={t("طباعة سند الصرف", "Print Payment Voucher")}
                              >
                                <Printer className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {(rbac.canDeleteInvoice || rbac.canApproveExpense) &&
                              !e.isReversal &&
                              (e.approvalStatus === "PENDING_APPROVAL" || e.approvalStatus === "REJECTED") && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteTarget({
                                      type: "EXPENSE",
                                      id: e.id,
                                      code: e.code,
                                      label: `${e.code} (${e.category})`,
                                    })
                                  }
                                  className="inline-flex items-center rounded-lg border border-rose-200 bg-rose-50/70 p-1.5 text-rose-600 hover:bg-rose-100 cursor-pointer"
                                  title={t("نقل المصروف غير المعتمد إلى سلة المهملات", "Move unposted expense to Recycle Bin")}
                                  aria-label={t("حذف المصروف", "Delete Expense")}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Expenses Cards */}
            <div className="md:hidden space-y-2.5">
              {filteredExpenses.map((e) => {
                const reqInfo = e.requestId ? requestMap.get(e.requestId) : undefined;
                const isOpen = Boolean(expandedMobileIds[e.id]);
                return (
                  <div key={e.id} className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 space-y-2">
                    <button
                      type="button"
                      onClick={() => toggleMobileCard(e.id)}
                      className="w-full flex items-center justify-between gap-2 text-start"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-[#0F2933] truncate">{e.category}</div>
                        <div className="font-mono text-[11px] text-[#64748B]" dir="ltr">
                          {e.code} · {reqInfo?.code || t("مصروف عام", "General")}
                        </div>
                      </div>
                      <span className="font-bold text-xs text-[#B91C1C] tabular-nums shrink-0" dir="ltr">
                        -{formatSarAmount(e.amountSar, rbac.financialMasked)} SAR
                      </span>
                    </button>
                    {isOpen && (
                      <div className="pt-2 border-t border-[#EEF2F6] space-y-2 text-xs">
                        <div className="text-[#475569]">{e.description}</div>
                        <div className="flex justify-between text-[#64748B]">
                          <span>{localizeStatus(e.method, lang)}</span>
                          <span className="font-mono" dir="ltr">{e.referenceNo}</span>
                        </div>
                        {(rbac.canDeleteInvoice || rbac.canApproveExpense) &&
                          !e.isReversal &&
                          (e.approvalStatus === "PENDING_APPROVAL" || e.approvalStatus === "REJECTED") && (
                            <div className="pt-1 flex justify-end">
                              <button
                                type="button"
                                onClick={() =>
                                  setDeleteTarget({
                                    type: "EXPENSE",
                                    id: e.id,
                                    code: e.code,
                                    label: `${e.code} (${e.category})`,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-600 cursor-pointer"
                                aria-label={t("حذف المصروف", "Delete Expense")}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                {t("حذف", "Delete")}
                              </button>
                            </div>
                          )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )
      )}

      {/* TAB 4: QUOTES */}
      {tab === "quotes" && (
        filteredQuotes.length === 0 ? (
          <EmptyState message={t("لا توجد عروض أسعار مطابقة للبحث", "No quotes match the current filter")} />
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white">
              <table className="w-full text-sm">
                <thead className="bg-[#F8FAFC] text-xs font-bold text-[#475569] border-b border-[#E2E8F0]">
                  <tr>
                    <th className="px-4 py-3 text-start">{t("رقم العرض", "Quote #")}</th>
                    <th className="px-4 py-3 text-start">{t("العميل والطلب", "Client & Request")}</th>
                    <th className="px-4 py-3 text-start">{t("المبلغ وتفصيل الضريبة", "Amount & VAT")}</th>
                    <th className="px-4 py-3 text-start">{t("الصلاحية والحالة", "Validity & Status")}</th>
                    <th className="px-4 py-3 text-end">{t("الإجراءات", "Actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F6]">
                  {filteredQuotes.map((q) => {
                    const reqInfo = requestMap.get(q.requestId);
                    const waHref = getQuoteWhatsAppHref(q);
                    const canConvert =
                      settings.features.quoteToInvoiceEnabled &&
                      rbac.canCreateInvoice &&
                      !rbac.financialMasked &&
                      !q.convertedInvoiceId &&
                      q.status !== "REJECTED" &&
                      q.status !== "EXPIRED";
                    const isHighlighted = highlightCode && q.code.toLowerCase() === highlightCode.toLowerCase();

                    return (
                      <tr
                        key={q.id}
                        data-focus-target={`quote:${q.id}`}
                        data-entity-id={q.code}
                        data-wasit-entity-id={q.code}
                        data-wasit-entity-code={q.id}
                        className={`hover:bg-[#F8FAFC]/80 ${isHighlighted ? "bg-[#F0FDFA]" : ""}`}
                      >
                        <td className="px-4 py-3">
                          <div className="font-mono text-xs font-bold text-[#0F2933]" dir="ltr">{q.code}</div>
                          <div className="font-mono text-[11px] text-[#64748B]" dir="ltr">{formatFinanceDateTime(q.createdAt)}</div>
                        </td>
                        <td className="px-4 py-3">
                          {reqInfo ? (
                            <button
                              type="button"
                              onClick={() => setClientDrawerTarget({ id: reqInfo.customerId, name: reqInfo.customerName })}
                              className="text-xs font-semibold text-[#0F2933] hover:text-[#0F766E] hover:underline text-start cursor-pointer"
                            >
                              {reqInfo.customerName}
                            </button>
                          ) : (
                            <div className="text-xs font-semibold text-[#0F2933]">-</div>
                          )}
                          {reqInfo ? (
                            <EntityJumpLink
                              entityType="request"
                              entityId={reqInfo.id}
                              label={reqInfo.code}
                              className="font-mono text-[11px] block"
                            />
                          ) : (
                            <div className="font-mono text-[11px] text-[#64748B]" dir="ltr">-</div>
                          )}
                          {rbac.canViewActor && data?.actorNameByUserId?.[q.createdByUserId] && (
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              {t("بواسطة:", "By:")} {data.actorNameByUserId[q.createdByUserId]}
                            </div>
                          )}
                          {q.notes && <div className="text-[11px] text-[#64748B] truncate max-w-[220px]">{q.notes}</div>}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-bold text-[#0F2933] tabular-nums" dir="ltr">
                            {formatSarAmount(q.amountSar, rbac.financialMasked)} SAR
                          </div>
                          {!rbac.financialMasked && (
                            <div className="text-[11px] text-[#64748B] tabular-nums" dir="ltr">
                              {q.taxMode === "NO_BREAKDOWN"
                                ? t("بدون تفصيل ضريبي", "No tax breakdown")
                                : q.vatIncluded
                                  ? `VAT ${q.vatRate ?? 15}%: ${formatSarAmount(q.vatAmountSar ?? 0)}`
                                  : t("بدون ضريبة", "No VAT")}
                              {(q.exemptGovFeesSar || 0) > 0
                                ? ` · Gov: ${formatSarAmount(q.exemptGovFeesSar || 0)}`
                                : ""}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusText status={q.convertedInvoiceId ? "CONVERTED" : q.status} />
                          </div>
                          <div className="font-mono text-[11px] text-[#64748B] mt-0.5 tabular-nums" dir="ltr">
                            {t("حتى:", "Until:")} {q.validUntil.slice(0, 10)}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-end">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {canConvert && (
                              <button
                                type="button"
                                disabled={convertingQuoteId === q.id}
                                onClick={() => handleConvertQuote(q)}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#0F766E] px-2.5 py-1 text-xs font-bold text-white hover:bg-[#0D655E] disabled:opacity-50 whitespace-nowrap shrink-0"
                              >
                                <ArrowRightLeft className="h-3.5 w-3.5" />
                                {convertingQuoteId === q.id
                                  ? t("جاري التحويل...", "Converting...")
                                  : t("تحويل إلى فاتورة", "Convert to Invoice")}
                              </button>
                            )}
                            {settings.features.whatsappFinanceRemindersEnabled && !rbac.phonesMasked && !rbac.financialMasked && (
                              <button
                                type="button"
                                onClick={() => sendQuoteViaWhatsApp(q)}
                                className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50/80 px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-100 whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <MessageCircle className="h-3.5 w-3.5 text-teal-700" />
                                {t("إرسال واتساب", "WhatsApp")}
                              </button>
                            )}
                            {rbac.canEditMetadata && (
                              <button
                                type="button"
                                onClick={() => setMetadataTarget({ type: "QUOTE", record: q })}
                                className="inline-flex items-center rounded-lg border border-[#D8E1EB] p-1.5 text-[#475569] hover:bg-[#F8FAFC]"
                                title={t("تعديل الملاحظات والصلاحية", "Edit Notes & Validity")}
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {!rbac.financialMasked && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openFinancialClaimForQuote(q)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#167D83]/35 bg-[#F0F8F8] px-2 py-1 text-xs font-semibold text-[#0F766E] hover:bg-[#E1F3F3] whitespace-nowrap shrink-0 cursor-pointer"
                                  title={t("إنشاء وتصدير المطالبة المالية لعرض السعر", "Open Financial Claim Sheet")}
                                >
                                  <FilePlus2 className="h-3.5 w-3.5" />
                                  <span className="hidden xl:inline">{t("المطالبة المالية", "Claim")}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openQuotePrint(q)}
                                  className="inline-flex items-center rounded-lg border border-[#D8E1EB] p-1.5 text-[#0F2933] hover:bg-[#F8FAFC] cursor-pointer"
                                  title={t("طباعة عرض السعر", "Print Quote")}
                                >
                                  <Printer className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                            {rbac.canDeleteInvoice && !q.convertedInvoiceId && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDeleteTarget({
                                    type: "QUOTE",
                                    id: q.id,
                                    code: q.code,
                                    label: `${q.code} (${reqInfo?.customerName || "-"})`,
                                  })
                                }
                                className="inline-flex items-center rounded-lg border border-rose-200 bg-rose-50/70 p-1.5 text-rose-600 hover:bg-rose-100 cursor-pointer"
                                title={t("نقل عرض السعر إلى سلة المهملات", "Move quote to Recycle Bin")}
                                aria-label={t("حذف عرض السعر", "Delete Quote")}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Quotes Cards */}
            <div className="md:hidden space-y-2.5">
              {filteredQuotes.map((q) => {
                const reqInfo = requestMap.get(q.requestId);
                const waHref = getQuoteWhatsAppHref(q);
                const canConvert =
                  settings.features.quoteToInvoiceEnabled &&
                  rbac.canCreateInvoice &&
                  !rbac.financialMasked &&
                  !q.convertedInvoiceId &&
                  q.status !== "REJECTED" &&
                  q.status !== "EXPIRED";
                return (
                  <div
                    key={q.id}
                    data-focus-target={`quote:${q.id}`}
                    data-entity-id={q.code}
                    data-wasit-entity-id={q.code}
                    data-wasit-entity-code={q.id}
                    className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-[#0F2933]" dir="ltr">{q.code}</span>
                      <StatusText status={q.convertedInvoiceId ? "CONVERTED" : q.status} />
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#334155]">{reqInfo?.customerName || "-"}</span>
                      <span className="font-bold text-[#0F2933] tabular-nums" dir="ltr">
                        {formatSarAmount(q.amountSar, rbac.financialMasked)} SAR
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {canConvert && (
                        <button
                          type="button"
                          onClick={() => handleConvertQuote(q)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#0F766E] px-2.5 py-1.5 text-xs font-bold text-white"
                        >
                          <ArrowRightLeft className="h-3.5 w-3.5" />
                          {t("تحويل إلى فاتورة", "To Invoice")}
                        </button>
                      )}
                      {waHref && (
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-[#0F766E] px-2.5 py-1.5 text-xs font-semibold text-[#0F766E]"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          {t("واتساب", "WhatsApp")}
                        </a>
                      )}
                      {!rbac.financialMasked && (
                        <>
                          <button
                            type="button"
                            onClick={() => openFinancialClaimForQuote(q)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#167D83]/35 bg-[#F0F8F8] px-2.5 py-1.5 text-xs font-semibold text-[#0F766E]"
                          >
                            <FilePlus2 className="h-3.5 w-3.5" />
                            {t("المطالبة المالية", "Claim")}
                          </button>
                          <button
                            type="button"
                            onClick={() => openQuotePrint(q)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EB] px-2.5 py-1.5 text-xs font-semibold text-[#0F2933]"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            {t("طباعة", "Print")}
                          </button>
                        </>
                      )}
                      {rbac.canDeleteInvoice && !q.convertedInvoiceId && (
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              type: "QUOTE",
                              id: q.id,
                              code: q.code,
                              label: `${q.code} (${reqInfo?.customerName || "-"})`,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-600 cursor-pointer"
                          aria-label={t("حذف عرض السعر", "Delete Quote")}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {t("حذف", "Delete")}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )
      )}

      {/* TAB 5: VOUCHERS */}
      {tab === "vouchers" && (
        filteredVouchers.length === 0 ? (
          <EmptyState message={t("لا توجد سندات قبض أو صرف مطابقة للبحث", "No vouchers match the current filter")} />
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white">
              <table className="w-full text-sm">
                <thead className="bg-[#F8FAFC] text-xs font-bold text-[#475569] border-b border-[#E2E8F0]">
                  <tr>
                    <th className="px-4 py-3 text-start">{t("رقم السند", "Voucher #")}</th>
                    <th className="px-4 py-3 text-start">{t("النوع والطرف", "Type & Party")}</th>
                    <th className="px-4 py-3 text-start">{t("البيان", "Description")}</th>
                    <th className="px-4 py-3 text-start">{t("الطريقة والمرجع", "Method & Ref")}</th>
                    <th className="px-4 py-3 text-start">{t("المبلغ", "Amount")}</th>
                    <th className="px-4 py-3 text-end">{t("الإجراءات", "Actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F6]">
                  {filteredVouchers.map((v) => {
                    const isReceipt = v.type === "RECEIPT";
                    const waHref = getReceiptWhatsAppHref(v);
                    const isHighlighted = highlightCode && v.code.toLowerCase() === highlightCode.toLowerCase();
                    return (
                      <tr
                        key={v.id}
                        data-focus-target={`receipt:${v.id}`}
                        data-entity-id={v.code}
                        data-wasit-entity-id={v.code}
                        data-wasit-entity-code={v.id}
                        className={`hover:bg-[#F8FAFC]/80 ${isHighlighted ? "bg-[#F0FDFA]" : ""}`}
                      >
                        <td className="px-4 py-3">
                          <div className="font-mono text-xs font-bold text-[#0F2933]" dir="ltr">{v.code}</div>
                          <div className="font-mono text-[11px] text-[#64748B]" dir="ltr">{formatFinanceDateTime(v.createdAt)}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-xs font-bold text-[#0F2933]">{v.partyName}</div>
                          <div className={`text-[11px] font-semibold ${isReceipt ? "text-[#047857]" : "text-[#B91C1C]"}`}>
                            {isReceipt ? t("سند قبض", "Receipt Voucher") : t("سند صرف", "Payment Voucher")}
                          </div>
                          {rbac.canViewActor && data?.actorNameByUserId?.[v.issuedByUserId] && (
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              {t("بواسطة:", "By:")} {data.actorNameByUserId[v.issuedByUserId]}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-[#475569] max-w-[260px] truncate">{v.description}</td>
                        <td className="px-4 py-3 text-xs">
                          <div>{localizeStatus(v.method, lang)}</div>
                          <div className="font-mono text-[11px] text-[#64748B]" dir="ltr">{v.referenceNo}</div>
                          {v.operationNo && (
                            <div className="font-mono text-[10px] text-[#0F766E]" dir="ltr">{v.operationNo}</div>
                          )}
                          {v.responsibleEmployeeName && (
                            <div className="text-[10px] text-slate-600">{t("المسؤول:", "Custodian:")} {v.responsibleEmployeeName}</div>
                          )}
                        </td>
                        <td
                          className={`px-4 py-3 font-bold tabular-nums ${isReceipt ? "text-[#047857]" : "text-[#B91C1C]"}`}
                          dir="ltr"
                        >
                          {formatSarAmount(v.amountSar, rbac.financialMasked)} SAR
                        </td>
                        <td className="px-4 py-3 text-end">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {v.type === "RECEIPT" && !rbac.financialMasked && !rbac.phonesMasked && (
                              <button
                                type="button"
                                onClick={() => sendReceiptViaWhatsApp(v)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#0F766E]/40 bg-[#F0FDFA] px-2.5 py-1 text-xs font-semibold text-[#115E59] hover:bg-[#CCFBF1] whitespace-nowrap shrink-0"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                                {t("إرسال السند واتساب", "WhatsApp Receipt")}
                              </button>
                            )}
                            {!rbac.financialMasked && (
                              <button
                                type="button"
                                onClick={() => openVoucherPrint(v)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EB] px-2.5 py-1 text-xs font-semibold text-[#0F2933] hover:bg-[#F8FAFC] whitespace-nowrap shrink-0"
                              >
                                <Printer className="h-3.5 w-3.5" />
                                {t("طباعة السند", "Print")}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Vouchers Cards */}
            <div className="md:hidden space-y-2.5">
              {filteredVouchers.map((v) => {
                const isReceipt = v.type === "RECEIPT";
                const waHref = getReceiptWhatsAppHref(v);
                return (
                  <div key={v.id} className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-[#0F2933]" dir="ltr">{v.code}</span>
                      <span className={`font-bold text-xs tabular-nums ${isReceipt ? "text-[#047857]" : "text-[#B91C1C]"}`} dir="ltr">
                        {formatSarAmount(v.amountSar, rbac.financialMasked)} SAR
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-[#334155]">{v.partyName}</div>
                    <div className="text-[11px] text-[#64748B]">{v.description}</div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {v.type === "RECEIPT" && !rbac.financialMasked && !rbac.phonesMasked && (
                        <button
                          type="button"
                          onClick={() => sendReceiptViaWhatsApp(v)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#0F766E] px-2.5 py-1.5 text-xs font-semibold text-white"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          {t("إرسال واتساب", "WhatsApp")}
                        </button>
                      )}
                      {!rbac.financialMasked && (
                        <button
                          type="button"
                          onClick={() => openVoucherPrint(v)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EB] px-2.5 py-1.5 text-xs font-semibold text-[#0F2933]"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          {t("طباعة", "Print")}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )
      )}

      {/* TAB 6: REQUEST PROFITABILITY & DELEGATE DUES */}
      {tab === "profitability" &&
        settings.features.requestProfitabilityEnabled &&
        !rbac.financialMasked &&
        rbac.canViewProfitability !== false && (
        <FinanceProfitabilityPanel
          profitability={data?.profitability || []}
          delegateDues={data?.delegateDues || []}
          canRecordExpense={rbac.canRecordExpense}
          financialMasked={rbac.financialMasked}
          searchQuery={searchQuery}
          onRecordDelegateCommission={openDelegateCommissionExpense}
          onRecordRequestExpense={openDirectRequestExpense}
          onJumpToRequest={(reqCode) => onNavigate?.("requests", { highlight: reqCode })}
        />
      )}

      {/* TAB 7: CUSTOMER & DELEGATE ACCOUNT STATEMENT */}
      {tab === "statement" && rbac.canViewStatement && (
        <AccountStatementTab
          customers={Array.from(
            new Map((data?.requests || []).map((r) => [r.customerId, { id: r.customerId, name: r.customerName }])).values()
          )}
          delegates={(data?.delegates || []).map((d) => ({ id: d.id, name: d.fullName }))}
          candidates={(data?.candidates || []).map((c) => ({ id: c.id, name: `${c.code} — ${c.fullName}` }))}
          canExport={rbac.canExport !== false}
          financialMasked={rbac.financialMasked}
          onPrintStatement={(stmt) => {
            const esc = (v: string | number | null | undefined) => escapeHtml(String(v ?? ""));
            const rowsHtml = stmt.rows
              .map(
                (r) =>
                  `<tr><td>${esc(formatFinanceDateTime(r.date))}</td><td>${esc(r.code)}</td><td>${esc(r.description)}</td><td>${esc(r.debit)}</td><td>${esc(r.credit)}</td><td>${esc(r.runningBalance)}</td></tr>`
              )
              .join("");
            setPrintPreview({
              title: `${t("كشف حساب", "Account Statement")} — ${stmt.partyName}`,
              fileName: `statement-${stmt.partyType}-${stmt.partyId}`,
              html: `<div dir="rtl" style="font-family:sans-serif;padding:16px"><h2>${t("كشف الحساب التفصيلي", "Account Statement")}: ${esc(stmt.partyName)}</h2><p>${t("الرصيد الافتتاحي", "Opening Balance")}: ${esc(stmt.openingBalance)} SAR | ${t("الرصيد الختامي", "Closing Balance")}: ${esc(stmt.closingBalance)} SAR</p><table border="1" cellspacing="0" cellpadding="6" style="width:100%;border-collapse:collapse;font-size:12px"><thead><tr><th>${t("التاريخ", "Date")}</th><th>${t("المرجع", "Code")}</th><th>${t("البيان", "Description")}</th><th>${t("مدين", "Debit")}</th><th>${t("دائن", "Credit")}</th><th>${t("الرصيد", "Balance")}</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`,
            });
          }}
        />
      )}

      {/* TAB 8: DETAILED FINANCIAL AUDIT LOG */}
      {tab === "audit_log" && rbac.canViewAuditLog && (
        <FinanceAuditLogTab financialMasked={rbac.financialMasked} />
      )}

      {/* TAB 9: TREASURY (CASHBOXES & BANKS) */}
      {tab === "treasury" && (
        <TreasuryTab
          canManageTreasury={Boolean(rbac.canManageTreasury)}
          financialMasked={rbac.financialMasked}
          onToast={onToast}
          onRefreshParent={() => loadFinance(true)}
        />
      )}

      {/* TAB 10: AUTO JOURNAL ENTRIES & VAT RETURN */}
      {tab === "journal_vat" && (rbac.canViewJournal || rbac.canViewVat) && (
        <JournalAndVatTab
          canViewJournal={Boolean(rbac.canViewJournal)}
          canViewVat={Boolean(rbac.canViewVat)}
          canExport={rbac.canExport !== false}
          financialMasked={rbac.financialMasked}
          onPrintVat={(vat) => {
            const esc = (v: string | number | null | undefined) => escapeHtml(String(v ?? ""));
            const rowsHtml = vat.rows
              .map(
                (r) =>
                  `<tr><td style="padding:5px;border-bottom:1px solid #e2e8f0">${esc(r.date)}</td><td style="padding:5px;border-bottom:1px solid #e2e8f0">${esc(r.code)}</td><td style="padding:5px;border-bottom:1px solid #e2e8f0">${esc(r.customerName)}</td><td style="padding:5px;border-bottom:1px solid #e2e8f0">${esc(r.baseAmountSar)}</td><td style="padding:5px;border-bottom:1px solid #e2e8f0">${esc(r.exemptGovFeesSar)}</td><td style="padding:5px;border-bottom:1px solid #e2e8f0">${esc(r.vatAmountSar)}</td><td style="padding:5px;border-bottom:1px solid #e2e8f0">${esc(r.totalAmountSar)}</td></tr>`
              )
              .join("");
            setPrintPreview({
              title: t("ملخص إقرار ضريبة القيمة المضافة (15%)", "15% VAT Return Summary"),
              fileName: "wasit-vat-return.pdf",
              html: `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;padding:18px"><h2 style="margin-bottom:8px">${t("ملخص إقرار ضريبة القيمة المضافة (15%)", "15% VAT Return Summary")}</h2><p style="font-size:12px;margin-bottom:12px">${t("الخاضع للضريبة:", "Taxable:")} ${esc(vat.taxableBaseSar)} SAR | ${t("رسوم معفاة:", "Exempt:")} ${esc(vat.exemptGovFeesSar)} SAR | ${t("صافي الضريبة المستحقة:", "Net VAT:")} <strong>${esc(vat.netVatPayableSar)} SAR</strong></p><table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="background:#0F766E;color:#fff"><th style="padding:6px;text-align:right">التاريخ</th><th style="padding:6px;text-align:right">الفاتورة</th><th style="padding:6px;text-align:right">العميل</th><th style="padding:6px;text-align:right">الخاضع</th><th style="padding:6px;text-align:right">المعفاة</th><th style="padding:6px;text-align:right">الضريبة 15%</th><th style="padding:6px;text-align:right">الإجمالي</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`,
            });
          }}
        />
      )}

      {/* TAB 11: CANDIDATE RECEIVABLE / ADVANCE LEDGER */}
      {tab === "candidate_accounts" && rbac.canViewCandidateLedger && (
        <CandidateAccountsTab
          canManage={Boolean(rbac.canManageCandidateLedger)}
          canExport={rbac.canExport !== false}
          treasuryAccounts={data?.treasuryAccounts || []}
          staffOptions={data?.staffOptions || []}
          currentUserName={currentUser.fullName}
          highlightTarget={highlightCode}
          onToast={onToast}
          onAfterMutation={() => void loadFinance(true)}
          onPrintCandidateLedger={(acc) => {
            const esc = (v: string | number | null | undefined) => escapeHtml(String(v ?? ""));
            const rowsHtml = acc.ledger
              .map(
                (r) =>
                  `<tr><td style="padding:6px;border-bottom:1px solid #e2e8f0;direction:ltr">${esc(formatFinanceDateTime(r.date))}</td><td style="padding:6px;border-bottom:1px solid #e2e8f0">${esc(r.code)}${r.operationNo ? `<br/><small style="color:#0F766E">${esc(r.operationNo)}</small>` : ""}</td><td style="padding:6px;border-bottom:1px solid #e2e8f0">${esc(r.category)} — ${esc(r.description)}${r.responsibleEmployeeName ? `<br/><small>المسؤول: ${esc(r.responsibleEmployeeName)}</small>` : ""}</td><td style="padding:6px;border-bottom:1px solid #e2e8f0">${esc(r.debitSar || "—")}</td><td style="padding:6px;border-bottom:1px solid #e2e8f0">${esc(r.creditSar || "—")}</td></tr>`
              )
              .join("");
            setPrintPreview({
              title: `${t("كشف ذمة مرشح", "Candidate Ledger")} — ${acc.fullName} (${acc.candidateCode})`,
              fileName: `candidate-ledger-${acc.candidateCode}.pdf`,
              html: `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;padding:18px"><h2 style="margin-bottom:6px">${t("كشف حساب وذمة مرشح", "Candidate Receivable Statement")}: ${esc(acc.fullName)} (${esc(acc.candidateCode)})</h2><p style="font-size:12px;margin-bottom:12px">${t("إجمالي المحمّل:", "Charged:")} ${esc(acc.totalChargedSar)} ر.س | ${t("إجمالي المسدد:", "Repaid:")} ${esc(acc.totalRepaidSar)} ر.س | ${t("الرصيد المتبقي:", "Balance:")} <strong>${esc(acc.netBalanceSar)} ر.س</strong></p><table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="background:#0F766E;color:#fff"><th style="padding:6px;text-align:right">التاريخ والوقت</th><th style="padding:6px;text-align:right">المرجع / العملية</th><th style="padding:6px;text-align:right">البيان</th><th style="padding:6px;text-align:right">مدين (عليه)</th><th style="padding:6px;text-align:right">دائن (مسدد)</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`,
            });
          }}
        />
      )}

      {/* TAB 12: EMPLOYEE PAYROLL */}
      {tab === "payroll" && rbac.canViewPayroll && (
        <PayrollTab
          canManage={Boolean(rbac.canManagePayroll)}
          canExport={rbac.canExport !== false}
          staffOptions={data?.staffOptions || []}
          treasuryAccounts={data?.treasuryAccounts || []}
          currentUserName={currentUser.fullName}
          onToast={onToast}
          onAfterMutation={() => void loadFinance(true)}
          onPrintPayrollSheet={(month, summary, rows) => {
            const esc = (v: string | number | null | undefined) => escapeHtml(String(v ?? ""));
            const rowsHtml = rows
              .map(
                (r) =>
                  `<tr><td style="padding:6px;border-bottom:1px solid #e2e8f0">${esc(r.code)}</td><td style="padding:6px;border-bottom:1px solid #e2e8f0">${esc(r.employeeName)}</td><td style="padding:6px;border-bottom:1px solid #e2e8f0">${esc(r.baseSalarySar)}</td><td style="padding:6px;border-bottom:1px solid #e2e8f0">${esc(r.allowancesSar)}</td><td style="padding:6px;border-bottom:1px solid #e2e8f0">${esc(r.deductionsSar)}</td><td style="padding:6px;border-bottom:1px solid #e2e8f0"><strong>${esc(r.netSalarySar)}</strong></td><td style="padding:6px;border-bottom:1px solid #e2e8f0">${r.status === "PAID" ? `مصروف (${esc(r.voucherCode)})` : "قيد الانتظار"}</td></tr>`
              )
              .join("");
            setPrintPreview({
              title: `${t("مسيّر رواتب الموظفين", "Monthly Payroll Sheet")} — ${month}`,
              fileName: `payroll-${month}.pdf`,
              html: `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;padding:18px"><h2 style="margin-bottom:6px">${t("مسيّر رواتب الموظفين لشهر", "Payroll Sheet for")} ${esc(month)}</h2><p style="font-size:12px;margin-bottom:12px">${t("إجمالي الصافي:", "Total Net:")} <strong>${esc(summary.totalNetSar)} ر.س</strong> | ${t("المصروف:", "Paid:")} ${esc(summary.totalPaidSar)} ر.س | ${t("المتبقي:", "Pending:")} ${esc(summary.totalPendingSar)} ر.س</p><table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="background:#0F766E;color:#fff"><th style="padding:6px;text-align:right">الكود</th><th style="padding:6px;text-align:right">الموظف</th><th style="padding:6px;text-align:right">الأساسي</th><th style="padding:6px;text-align:right">البدلات</th><th style="padding:6px;text-align:right">الاستقطاعات</th><th style="padding:6px;text-align:right">الصافي</th><th style="padding:6px;text-align:right">الحالة</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`,
            });
          }}
          onPrintPayslip={(row) => {
            const esc = (v: string | number | null | undefined) => escapeHtml(String(v ?? ""));
            setPrintPreview({
              title: `${t("قسيمة راتب", "Payslip")} — ${row.employeeName} (${row.month})`,
              fileName: `payslip-${row.code}.pdf`,
              html: `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;padding:24px;max-width:600px;margin:0 auto;border:1px solid #cbd5e1;border-radius:10px"><h2 style="margin-bottom:4px">${t("قسيمة راتب موظف", "Employee Payslip")}</h2><p style="color:#475569;font-size:12px;margin-bottom:16px">${esc(row.employeeName)} (${esc(row.roleLabel || "موظف")}) · ${esc(row.month)} · ${esc(row.code)}</p><table style="width:100%;border-collapse:collapse;font-size:13px"><tr><td style="padding:8px;border-bottom:1px solid #e2e8f0">الراتب الأساسي</td><td style="padding:8px;border-bottom:1px solid #e2e8f0;font-weight:bold">${esc(row.baseSalarySar)} ر.س</td></tr><tr><td style="padding:8px;border-bottom:1px solid #e2e8f0">البدلات</td><td style="padding:8px;border-bottom:1px solid #e2e8f0;color:#047857">${esc(row.allowancesSar)} ر.س</td></tr><tr><td style="padding:8px;border-bottom:1px solid #e2e8f0">الاستقطاعات</td><td style="padding:8px;border-bottom:1px solid #e2e8f0;color:#be123c">${esc(row.deductionsSar)} ر.س</td></tr><tr style="background:#f8fafc"><td style="padding:10px;font-weight:bold">صافي الراتب المستحق</td><td style="padding:10px;font-weight:bold;color:#0F766E;font-size:15px">${esc(row.netSalarySar)} ر.س</td></tr></table><p style="font-size:11px;color:#64748B;margin-top:14px">${row.status === "PAID" ? `تم الصرف بموجب سند ${esc(row.voucherCode || "")} (مرجع: ${esc(row.referenceNo || "-")})` : "مسودة / بانتظار الصرف"}</p></div>`,
            });
          }}
        />
      )}

      </UserSafeBoundary>

      {/* Footer Ledger Integrity Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-[11px] text-[#475569]">
        <div className="inline-flex items-center gap-1.5">
          <ShieldCheck className="h-4 w-4 text-[#0F766E] shrink-0" />
          <span>
            {t(
              "حماية دفتر الأستاذ: القيود المرحلة غير قابلة للحذف أو تعديل المبالغ — التصحيح حصرياً عبر القيود العكسية لمالك المكتب ومدير المكتب.",
              "Ledger Integrity Active: Posted entries cannot be deleted or amount-mutated — Owner/Manager reversals only."
            )}
          </span>
        </div>
        <div className="inline-flex items-center gap-1 font-mono text-[#64748B]" dir="ltr">
          <FileText className="h-3.5 w-3.5" />
          <span>SAR · VAT {settings.defaultVatRate}%</span>
        </div>
      </div>

      {/* Drawers & Modals */}
      <UserSafeBoundary
        scope="panel"
        sectionLabel="finance-settings-drawer"
        overlayFallback
        resetKey={settingsOpen ? "open" : "closed"}
        isAdmin={Boolean(currentUser.isOfficeOwner || currentUser.roles.includes("General Manager"))}
        onDismiss={() => setSettingsOpen(false)}
      >
        <FinanceSettingsDrawer
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          settings={settings}
          onSave={handleSaveSettings}
        />
      </UserSafeBoundary>

      <NewQuoteModal
        open={quoteModalOpen}
        onClose={() => setQuoteModalOpen(false)}
        requests={data?.requests || []}
        settings={settings}
        onSubmit={handleCreateQuote}
      />

      <NewInvoiceModal
        open={invoiceModalOpen}
        onClose={() => setInvoiceModalOpen(false)}
        requests={data?.requests || []}
        expenses={data?.expenses || []}
        settings={settings}
        onSubmit={handleCreateInvoice}
      />

      <RecordPaymentModal
        open={paymentModalOpen}
        onClose={() => setPaymentModalOpen(false)}
        invoices={data?.invoices || []}
        preselectedInvoiceId={paymentPreselectedInvoiceId}
        requestMap={requestMap}
        treasuryAccounts={data?.treasuryAccounts || []}
        staffOptions={data?.staffOptions || []}
        currentUserName={currentUser.fullName}
        nextVoucherCode={data?.nextVoucherCode || "RCV-2026-1"}
        attachmentsEnabled={settings.features.receiptAttachmentsEnabled}
        onSubmit={handleRecordPayment}
      />

      <RecordExpenseModal
        open={expenseModalOpen}
        onClose={() => setExpenseModalOpen(false)}
        requests={data?.requests || []}
        delegates={data?.delegates || []}
        candidates={data?.candidates || []}
        invoices={data?.invoices || []}
        quotes={data?.quotes || []}
        expenses={data?.expenses || []}
        treasuryAccounts={data?.treasuryAccounts || []}
        staffOptions={data?.staffOptions || []}
        currentUserName={currentUser.fullName}
        preselectedRequestId={expensePreselectedRequestId}
        preselectedDelegate={expensePreselectedDelegate}
        attachmentsEnabled={settings.features.receiptAttachmentsEnabled}
        onSubmit={handleRecordExpense}
      />

      <ReversalModal
        payment={reversalTarget}
        onClose={() => setReversalTarget(null)}
        onSubmit={handleReversePayment}
      />

      <MetadataEditModal
        target={metadataTarget}
        onClose={() => setMetadataTarget(null)}
        onSave={handleSaveMetadata}
      />

      <FinanceAttachmentsModal
        target={attachmentTarget}
        attachments={activeAttachmentList}
        canManage={rbac.canManageAttachments}
        canUpload={rbac.canManageAttachments || rbac.canRecordPayment || rbac.canRecordExpense}
        onClose={() => setAttachmentTarget(null)}
        onUpload={handleUploadAttachment}
        onReplace={handleReplaceAttachment}
        onDelete={handleDeleteAttachment}
      />

      <UserSafeBoundary
        scope="panel"
        sectionLabel="client-financial-drawer"
        overlayFallback
        resetKey={clientDrawerTarget?.id || "closed"}
        isAdmin={Boolean(currentUser.isOfficeOwner || currentUser.roles.includes("General Manager"))}
        onDismiss={() => setClientDrawerTarget(null)}
      >
        <ClientFinancialFileDrawer
          customer={clientDrawerTarget}
          invoices={data?.invoices || []}
          payments={data?.payments || []}
          expenses={data?.expenses || []}
          vouchers={data?.vouchers || []}
          requestIds={
            new Set(
              (data?.requests || [])
                .filter((r) => clientDrawerTarget && r.customerId === clientDrawerTarget.id)
                .map((r) => r.id)
            )
          }
          financialMasked={rbac.financialMasked}
          onClose={() => setClientDrawerTarget(null)}
          onJumpToClientProfile={(custId, custName) =>
            onNavigate?.("customers", { highlight: custName || custId })
          }
        />
      </UserSafeBoundary>

      {printPreview && (
        <PrintPreviewModal
          open={Boolean(printPreview)}
          title={printPreview.title}
          html={printPreview.html}
          fileName={printPreview.fileName}
          onOpenFinancialClaim={printPreview.onOpenFinancialClaim}
          onClose={() => setPrintPreview(null)}
        />
      )}

      {financialClaimTarget && (
        <FinancialClaimModal
          open={Boolean(financialClaimTarget)}
          onClose={() => setFinancialClaimTarget(null)}
          docKind={financialClaimTarget.docKind}
          docCode={financialClaimTarget.docCode}
          requestCode={financialClaimTarget.requestCode}
          customerName={financialClaimTarget.customerName}
          customerPhone={financialClaimTarget.customerPhone}
          customerTaxNumber={financialClaimTarget.customerTaxNumber}
          amountSar={financialClaimTarget.amountSar}
          dueDate={financialClaimTarget.dueDate}
          isNoBreakdown={financialClaimTarget.isNoBreakdown}
          primaryDocHtml={financialClaimTarget.primaryDocHtml}
          office={effectiveOfficePrint}
          onToast={onToast}
        />
      )}

      <ExcelImportModal
        open={showExpenseImport}
        onClose={() => setShowExpenseImport(false)}
        title={t("استيراد المصروفات المالية من Excel / CSV", "Import Expenses from Excel / CSV")}
        templateFilename="wasit-expenses-template"
        sheetName="المصروفات"
        columns={EXPENSE_IMPORT_COLUMNS}
        onToast={onToast}
        onCommit={async (validRows) => {
          const res = await apiRequest<{ importedCount: number; message: string }>(
            "/excel/import/expenses",
            { method: "POST", body: JSON.stringify({ rows: validRows }) }
          );
          await loadFinance(true);
          return res;
        }}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => !deletingRecord && setDeleteTarget(null)}
        onConfirm={handleConfirmDeleteFinanceRecord}
        loading={deletingRecord}
        title={t("تأكيد نقل السجل المالي لسلة المهملات", "Confirm Move to Recycle Bin")}
        message={t(
          `هل أنت متأكد من نقل (${deleteTarget?.label || ""}) إلى سلة المهملات؟ يمكن استعادته لاحقاً من قائمة سلة المهملات وتبقى القيود المرحلة محمية.`,
          `Are you sure you want to move (${deleteTarget?.label || ""}) to the Recycle Bin? Posted ledger entries remain strictly protected.`
        )}
      />
    </div>
  );
}
