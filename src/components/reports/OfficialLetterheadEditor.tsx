import React, { useEffect, useState } from "react";
import { consumePendingOfficialReportDraft } from "../../lib/navFocus.ts";
import { LatinDateInput } from "../ui/LatinDateTimeInput.tsx";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bold,
  Copy,
  Eraser,
  FilePlus2,
  FileText,
  Italic,
  List,
  ListOrdered,
  Lock,
  Minus,
  Pencil,
  Plus,
  Printer,
  Save,
  Sparkles,
  Table2,
  Trash2,
  Underline,
} from "lucide-react";
import { apiRequest, ApiError } from "../../lib/api.ts";
import { buildLetterheadReportPrintHtml } from "../../lib/printDocument.ts";
import {
  applyPrintThemeToHtml,
  resolveRuntimePrintTheme,
  subscribePrintThemeConfig,
} from "../../lib/printThemeRuntime.ts";
import { ManualLayoutCanvas } from "../print/ManualLayoutCanvas.tsx";
import {
  PRINT_THEME_PRESETS,
  evaluatePrintContrast,
  type PrintThemeConfig,
} from "../../shared/printTheme.ts";
import { localizeRole, localizeStatus, useI18n } from "../../i18n.tsx";
import type { CustomOfficeReport, CustomReportBlock } from "../../shared/types.ts";
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEAL, ConfirmDialog, formatSar } from "../ui.tsx";
import type { ReportsOverviewResponse } from "./ReportsTypes.ts";

function createTextBlock(
  text = "",
  fontSize = 15,
  align: "right" | "center" | "left" | "justify" = "right"
): CustomReportBlock {
  return {
    id: `blk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    blockType: "TEXT",
    text,
    fontSize,
    bold: false,
    italic: false,
    underline: false,
    align,
    color: "#17243A",
    listType: "none",
  };
}

function createTableBlock(title: string, headers: string[], rows: string[][]): CustomReportBlock {
  return {
    id: `tbl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    blockType: "TABLE",
    text: title,
    tableHeaders: headers,
    tableRows: rows,
    fontSize: 13,
    bold: false,
    italic: false,
    underline: false,
    align: "right",
    color: "#17243A",
    listType: "none",
  };
}

export function OfficialLetterheadEditor({
  data,
  savedReports,
  onSavedReportsChange,
  onOpenPrintPreview,
  onToast,
}: {
  data: ReportsOverviewResponse;
  savedReports: CustomOfficeReport[];
  onSavedReportsChange: React.Dispatch<React.SetStateAction<CustomOfficeReport[]>>;
  onOpenPrintPreview: (payload: { title: string; html: string; fileName: string }) => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { lang, t } = useI18n();
  const canManage = data.rbac.canManageLetterhead;
  const defaultFooterAr = data.settings.defaultLetterheadFooterAr;
  const defaultFooterEn = data.settings.defaultLetterheadFooterEn;

  const [editingReportId, setEditingReportId] = useState<string | null>(null);
  const [reportTitle, setReportTitle] = useState(
    lang === "ar" ? "تقرير متابعة عمليات الاستقدام" : "Recruitment Operations Follow-Up Report"
  );
  const [refNumber, setRefNumber] = useState(`RT-${new Date().getFullYear()}-001`);
  const [reportDate, setReportDate] = useState(new Date().toISOString().slice(0, 10));
  const [hijriDate, setHijriDate] = useState("");
  const [recipient, setRecipient] = useState(
    lang === "ar" ? "السادة / إدارة العمليات المحترمين" : "To: Operations Management"
  );
  const [subject, setSubject] = useState(
    lang === "ar" ? "ملخص سير طلبات الاستقدام والإجراءات" : "Recruitment Operations Summary"
  );
  const [signatoryName, setSignatoryName] = useState(
    data.office.nameAr ? `إدارة ${data.office.nameAr}` : "إدارة مكتب وسيط التعاون للاستقدام"
  );
  const [signatoryTitle, setSignatoryTitle] = useState(lang === "ar" ? "المدير العام" : "General Manager");

  // Full Header / Footer / Stamp / Signature Controls
  const [showLetterhead, setShowLetterhead] = useState(true);
  const [showDocTypeBadge, setShowDocTypeBadge] = useState(true);
  const [showHeaderSubMeta, setShowHeaderSubMeta] = useState(true);
  const [showStamp, setShowStamp] = useState(data.settings.features.officialStampDefaultOn);
  const [showSignature, setShowSignature] = useState(true);
  const [showFooter, setShowFooter] = useState(true);
  const [customFooterAr, setCustomFooterAr] = useState(defaultFooterAr);
  const [customFooterEn, setCustomFooterEn] = useState(defaultFooterEn);

  // Collapsible Manual Layout & Reactive Theme Binding
  const [manualStudioOpen, setManualStudioOpen] = useState(false);
  const [themeTick, setThemeTick] = useState(0);
  const [localThemeOverride, setLocalThemeOverride] = useState<PrintThemeConfig | null>(null);

  useEffect(() => subscribePrintThemeConfig(() => setThemeTick((n) => n + 1)), []);

  const baseTheme = resolveRuntimePrintTheme({
    templateId: "letterhead_report",
    docType: "letter",
  }).theme;
  const effectiveTheme: PrintThemeConfig = localThemeOverride || baseTheme;
  const themeContrast = evaluatePrintContrast(effectiveTheme.colors);
  void themeTick;

  const [blocks, setBlocks] = useState<CustomReportBlock[]>([
    createTextBlock(
      lang === "ar"
        ? "السلام عليكم ورحمة الله وبركاته،،\n\nنفيدكم بمستجدات طلبات الاستقدام ومراحل إجراءات المرشحات للفترة الحالية. يمكنكم التحكم في عناصر الورقة الرسمية أعلاه، وإدراج جداول حية من النظام وتعديل أي خلية أو فقرة مباشرة قبل الحفظ أو الطباعة."
        : "Dear Stakeholders,\n\nPlease find below our latest recruitment operations summary. You may toggle header elements, insert live editable system tables, or edit any block directly before saving or printing.",
      15,
      lang === "ar" ? "right" : "left"
    ),
  ]);
  const [activeBlockId, setActiveBlockId] = useState<string | null>(blocks[0]?.id || null);

  useEffect(() => {
    const applyDraft = () => {
      const pending = consumePendingOfficialReportDraft();
      if (!pending) return;
      setReportTitle(pending.title);
      if (pending.subject) setSubject(pending.subject);
      const nextBlocks: CustomReportBlock[] = [
        createTextBlock(pending.bodyText, 15, lang === "ar" ? "right" : "left"),
        ...(pending.tables || []).map((tbl) =>
          createTableBlock(tbl.title, tbl.headers, tbl.rows)
        ),
      ];
      setBlocks(nextBlocks);
      setActiveBlockId(nextBlocks[0]?.id || null);
      onToast(
        "success",
        t(
          "تم استيراد مسودة التقرير الرسمي من المساعد بنجاح — يمكنك التعديل والطباعة الآن.",
          "Official report draft imported from Assistant — ready to edit or print."
        )
      );
    };
    applyDraft();
    window.addEventListener("wasit:official-report-draft", applyDraft);
    return () => window.removeEventListener("wasit:official-report-draft", applyDraft);
  }, [lang, onToast, t]);
  const [showLivePicker, setShowLivePicker] = useState(false);
  const [savingReport, setSavingReport] = useState(false);
  const [deleteReportTarget, setDeleteReportTarget] = useState<CustomOfficeReport | null>(null);
  const [deletingReport, setDeletingReport] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");

  const activeBlock = blocks.find((b) => b.id === activeBlockId) || blocks[0] || null;
  const activeIdx = activeBlock ? blocks.findIndex((b) => b.id === activeBlock.id) : -1;

  const updateActiveBlock = (patch: Partial<CustomReportBlock>) => {
    if (!activeBlock || !canManage) return;
    setBlocks((prev) => prev.map((b) => (b.id === activeBlock.id ? { ...b, ...patch } : b)));
  };

  const handleAddTextBlock = (presetText = "") => {
    if (!canManage) return;
    const nb = createTextBlock(presetText, activeBlock?.fontSize || 15, lang === "ar" ? "right" : "left");
    setBlocks((prev) => [...prev, nb]);
    setActiveBlockId(nb.id);
  };

  const handleAddTableBlock = (title: string, headers: string[], rows: string[][]) => {
    if (!canManage) return;
    const tb = createTableBlock(title, headers, rows);
    setBlocks((prev) => [...prev, tb]);
    setActiveBlockId(tb.id);
    setShowLivePicker(false);
  };

  const handleDeleteActiveBlock = () => {
    if (!activeBlock || !canManage) return;
    if (blocks.length <= 1) {
      const fresh = createTextBlock("", 15, lang === "ar" ? "right" : "left");
      setBlocks([fresh]);
      setActiveBlockId(fresh.id);
      return;
    }
    const remaining = blocks.filter((b) => b.id !== activeBlock.id);
    setBlocks(remaining);
    setActiveBlockId(remaining[Math.max(0, activeIdx - 1)]?.id || null);
  };

  const handleMoveBlock = (dir: -1 | 1) => {
    if (!canManage || activeIdx < 0) return;
    const targetIdx = activeIdx + dir;
    if (targetIdx < 0 || targetIdx >= blocks.length) return;
    const copy = [...blocks];
    const [moved] = copy.splice(activeIdx, 1);
    copy.splice(targetIdx, 0, moved);
    setBlocks(copy);
  };

  const handleClearAllText = () => {
    if (!canManage) return;
    const fresh = createTextBlock("", 15, lang === "ar" ? "right" : "left");
    setBlocks([fresh]);
    setActiveBlockId(fresh.id);
    onToast("info", t("تم مسح محتوى التقرير بالكامل", "Report content cleared"));
  };

  const insertLiveOption = (kind: "SUMMARY" | "REQUESTS" | "FINANCE" | "PROCEDURES" | "STAFF" | "EMPTY_TABLE") => {
    if (!canManage) return;
    if (kind === "SUMMARY") {
      const vk = data.vitalKpis;
      const finLine =
        !data.rbac.hideFinancialAmounts && data.finance
          ? lang === "ar"
            ? `\n• إجمالي التحصيل المالي: ${formatSar(data.finance.totalCollectedSar, "ar")} (الفائض النقدي التشغيلي: ${formatSar(data.finance.cashSurplusSar, "ar")})`
            : `\n• Total Collected: ${formatSar(data.finance.totalCollectedSar, "en")} (Cash Surplus: ${formatSar(data.finance.cashSurplusSar, "en")})`
          : "";
      const txt =
        lang === "ar"
          ? `ملخص المؤشرات التشغيلية الحية:\n• إجمالي الطلبات: ${vk.totalRequests} طلب (العدد الفعلي: ${vk.totalErq} · المحجوز: ${vk.totalBookedAaq} · قيد الإجراء: ${vk.totalInProgressIpq} · المسلّم رسمياً: ${vk.totalDeliveredDhq} · المتبقي: ${vk.totalRemainingRuq})\n• نسبة قبول العروض: ${vk.offersAcceptanceRate}%\n• التزام المناديب بـ SLA: ${vk.slaComplianceRate}%${finLine}`
          : `Live Operational Summary:\n• Requests: ${vk.totalRequests} (Effective: ${vk.totalErq} · Booked: ${vk.totalBookedAaq} · In Progress: ${vk.totalInProgressIpq} · Delivered: ${vk.totalDeliveredDhq} · Remaining: ${vk.totalRemainingRuq})\n• Offer Acceptance: ${vk.offersAcceptanceRate}%\n• SLA Compliance: ${vk.slaComplianceRate}%${finLine}`;
      handleAddTextBlock(txt);
      setShowLivePicker(false);
      onToast("success", t("تم إدراج ملخص المؤشرات الحية", "Live metrics summary inserted"));
      return;
    }

    if (kind === "REQUESTS") {
      const rows = data.liveSnapshot.activeRequests.map((r) => [
        r.code,
        r.customerName,
        r.professionSummary || "—",
        String(r.orq),
        String(r.erq),
        String(r.aaq),
        String(r.dhq),
        String(r.ruq),
      ]);
      handleAddTableBlock(
        t("جدول طلبات الاستقدام النشطة وتفصيل الأعداد", "Active Recruitment Requests & Quota Breakdown"),
        [
          t("الطلب", "Code"),
          t("العميل", "Client"),
          t("المهن المطلوبة", "Professions"),
          t("أصلاً", "ORQ"),
          t("فعلي", "ERQ"),
          t("محجوز", "AAQ"),
          t("مسلّم", "DHQ"),
          t("متبقي", "RUQ"),
        ],
        rows.length > 0 ? rows : [["—", t("لا توجد طلبات نشطة", "No active requests"), "—", "0", "0", "0", "0", "0"]]
      );
      onToast("success", t("تم إدراج جدول الطلبات النشطة القابل للتعديل", "Inserted editable active requests table"));
      return;
    }

    if (kind === "FINANCE") {
      if (data.rbac.hideFinancialAmounts || !data.finance) {
        onToast("error", t("المبالغ المالية محجوبة وفق صلاحيتك", "Financial figures are masked by RBAC"));
        return;
      }
      handleAddTableBlock(
        t("جدول الملخص المالي والتدفق النقدي (ريال سعودي)", "Financial & Cashflow Summary (SAR)"),
        [t("البند المالي", "Metric"), t("القيمة (ر.س)", "Amount (SAR)"), t("ملاحظة", "Note")],
        [
          [t("إجمالي المفوتر", "Total Invoiced"), formatSar(data.finance.totalInvoicedSar, lang), "—"],
          [t("إجمالي المحصّل الفعلي", "Total Collected"), formatSar(data.finance.totalCollectedSar, lang), "—"],
          [t("إجمالي المصروفات التشغيلية", "Operational Expenses"), formatSar(data.finance.totalExpensesSar, lang), "—"],
          [
            t("الفائض النقدي التشغيلي", "Operational Cash Surplus"),
            formatSar(data.finance.cashSurplusSar, lang),
            t("التحصيل − المصروفات (تدفق نقدي)", "Cashflow"),
          ],
        ]
      );
      onToast("success", t("تم إدراج جدول الملخص المالي", "Inserted editable financial table"));
      return;
    }

    if (kind === "PROCEDURES") {
      const rows = data.liveSnapshot.activeProcedures.map((p) => [
        p.code,
        p.candidateName,
        p.customerName,
        p.delegateName,
        localizeStatus(p.stage, lang),
        localizeStatus(p.slaStatus, lang),
        `${p.stageAgeDays}d`,
      ]);
      handleAddTableBlock(
        t("جدول متابعة الإجراءات الخارجية ومؤشر SLA", "External Procedures & SLA Tracker"),
        [
          t("الإجراء", "Code"),
          t("المرشحة", "Candidate"),
          t("العميل", "Client"),
          t("المندوب", "Delegate"),
          t("المرحلة", "Stage"),
          t("SLA", "SLA"),
          t("المدة", "Age"),
        ],
        rows.length > 0 ? rows : [["—", t("لا توجد إجراءات جارية", "No active procedures"), "—", "—", "—", "—", "0d"]]
      );
      onToast("success", t("تم إدراج جدول الإجراءات الخارجية", "Inserted editable procedures table"));
      return;
    }

    if (kind === "STAFF") {
      const rows = data.employeePerformance.map((e) => [
        e.fullName,
        localizeRole(e.role, lang),
        String(e.requestsAssigned),
        String(e.offersCreated),
        String(e.interviewsCoordinated),
        String(e.proceduresHandled),
        String(e.auditActions),
      ]);
      handleAddTableBlock(
        t("جدول مؤشرات إنتاجية فريق العمل", "Staff KPI & Productivity Table"),
        [
          t("الموظف", "Staff"),
          t("الدور", "Role"),
          t("الطلبات", "Requests"),
          t("العروض", "Offers"),
          t("المقابلات", "Interviews"),
          t("الإجراءات", "Procedures"),
          t("التدقيق", "Audits"),
        ],
        rows.length > 0 ? rows : [["—", "—", "0", "0", "0", "0", "0"]]
      );
      onToast("success", t("تم إدراج جدول أداء الفريق", "Inserted editable staff KPI table"));
      return;
    }

    handleAddTableBlock(
      t("جدول مخصص", "Custom Table"),
      [t("العمود 1", "Column 1"), t("العمود 2", "Column 2"), t("العمود 3", "Column 3")],
      [
        ["", "", ""],
        ["", "", ""],
      ]
    );
  };

  // Inline Table Cell/Row/Col Mutation Helpers
  const updateTableBlock = (blockId: string, updater: (blk: CustomReportBlock) => CustomReportBlock) => {
    if (!canManage) return;
    setBlocks((prev) => prev.map((b) => (b.id === blockId ? updater(b) : b)));
  };

  const handleNewReport = () => {
    setEditingReportId(null);
    setReportTitle(lang === "ar" ? "تقرير رسمي جديد" : "New Official Report");
    setRefNumber(`RT-${new Date().getFullYear()}-${String(savedReports.length + 1).padStart(3, "0")}`);
    setReportDate(new Date().toISOString().slice(0, 10));
    setHijriDate("");
    setRecipient("");
    setSubject("");
    setShowLetterhead(true);
    setShowStamp(data.settings.features.officialStampDefaultOn);
    setShowSignature(true);
    setShowFooter(true);
    setCustomFooterAr(defaultFooterAr);
    setCustomFooterEn(defaultFooterEn);
    const fresh = createTextBlock("", 15, lang === "ar" ? "right" : "left");
    setBlocks([fresh]);
    setActiveBlockId(fresh.id);
  };

  const handleLoadSavedReport = (rep: CustomOfficeReport) => {
    setEditingReportId(rep.id);
    setReportTitle(rep.title);
    setRefNumber(rep.refNumber);
    setReportDate(rep.reportDate);
    setHijriDate(rep.hijriDate || "");
    setRecipient(rep.recipient);
    setSubject(rep.subject || "");
    setSignatoryName(rep.signatoryName);
    setSignatoryTitle(rep.signatoryTitle);
    setShowLetterhead(rep.showLetterhead ?? true);
    setShowStamp(rep.showStamp ?? data.settings.features.officialStampDefaultOn);
    setShowSignature(rep.showSignature ?? true);
    setShowFooter(rep.showFooter ?? true);
    setCustomFooterAr(rep.customFooterAr || defaultFooterAr);
    setCustomFooterEn(rep.customFooterEn || defaultFooterEn);
    const loadedBlocks = rep.blocks.length > 0 ? rep.blocks : [createTextBlock("", 15)];
    setBlocks(loadedBlocks);
    setActiveBlockId(loadedBlocks[0]?.id || null);
  };

  const handleSaveReport = async () => {
    if (!canManage) return;
    if (!reportTitle.trim()) {
      onToast("error", t("يرجى إدخال عنوان التقرير قبل الحفظ", "Please enter a report title"));
      return;
    }
    setSavingReport(true);
    try {
      const payload = {
        title: reportTitle.trim(),
        refNumber: refNumber.trim(),
        reportDate: reportDate.trim(),
        hijriDate: hijriDate.trim(),
        subject: subject.trim(),
        recipient: recipient.trim(),
        signatoryName: signatoryName.trim(),
        signatoryTitle: signatoryTitle.trim(),
        showLetterhead,
        showStamp,
        showSignature,
        showFooter,
        customFooterAr: customFooterAr.trim(),
        customFooterEn: customFooterEn.trim(),
        blocks,
      };
      if (editingReportId) {
        const res = await apiRequest<{ report: CustomOfficeReport }>(`/reports/custom/${editingReportId}`, {
          method: "PATCH",
          body: payload,
        });
        onSavedReportsChange((prev) => prev.map((r) => (r.id === res.report.id ? res.report : r)));
        onToast("success", t("تم تحديث التقرير الرسمي وحفظ كافة التعديلات بنجاح", "Official report updated"));
      } else {
        const res = await apiRequest<{ report: CustomOfficeReport }>("/reports/custom", {
          method: "POST",
          body: payload,
        });
        setEditingReportId(res.report.id);
        onSavedReportsChange((prev) => [res.report, ...prev]);
        onToast("success", t("تم حفظ التقرير الرسمي في النظام بنجاح", "Official report saved"));
      }
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر حفظ التقرير", "Failed to save report"));
    } finally {
      setSavingReport(false);
    }
  };

  const handleDuplicateReport = async (rep: CustomOfficeReport) => {
    if (!canManage) return;
    try {
      const res = await apiRequest<{ report: CustomOfficeReport }>(`/reports/custom/${rep.id}/duplicate`, {
        method: "POST",
      });
      onSavedReportsChange((prev) => [res.report, ...prev]);
      handleLoadSavedReport(res.report);
      onToast("success", t("تم إنشاء نسخة قابلة للتعديل من التقرير الرسمي", "Report duplicated successfully"));
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر نسخ التقرير", "Failed to duplicate report"));
    }
  };

  const handleCommitRename = async (rep: CustomOfficeReport) => {
    if (!canManage || !renameText.trim()) {
      setRenamingId(null);
      return;
    }
    try {
      const res = await apiRequest<{ report: CustomOfficeReport }>(`/reports/custom/${rep.id}`, {
        method: "PATCH",
        body: { title: renameText.trim() },
      });
      onSavedReportsChange((prev) => prev.map((r) => (r.id === res.report.id ? res.report : r)));
      if (editingReportId === rep.id) setReportTitle(res.report.title);
      onToast("success", t("تمت إعادة تسمية التقرير بنجاح", "Report renamed"));
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر إعادة التسمية", "Rename failed"));
    } finally {
      setRenamingId(null);
    }
  };

  const handleConfirmDeleteSavedReport = async () => {
    if (!deleteReportTarget) return;
    setDeletingReport(true);
    try {
      await apiRequest(`/reports/custom/${deleteReportTarget.id}`, { method: "DELETE" });
      onSavedReportsChange((prev) => prev.filter((r) => r.id !== deleteReportTarget.id));
      if (editingReportId === deleteReportTarget.id) handleNewReport();
      setDeleteReportTarget(null);
      onToast("success", t("تم نقل التقرير المحفوظ إلى سلة المهملات", "Saved report moved to Recycle Bin"));
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر حذف التقرير", "Failed to delete report"));
    } finally {
      setDeletingReport(false);
    }
  };

  const handlePrintCurrentOrReport = (custom?: CustomOfficeReport) => {
    const target = custom || {
      title: reportTitle,
      refNumber,
      reportDate,
      hijriDate,
      subject,
      recipient,
      signatoryName,
      signatoryTitle,
      showLetterhead,
      showStamp,
      showSignature,
      showFooter,
      customFooterAr,
      customFooterEn,
      blocks,
    };
    const rawHtml = buildLetterheadReportPrintHtml({
      office: data.office,
      title: target.title,
      refNumber: target.refNumber,
      reportDate: target.reportDate,
      hijriDate: target.hijriDate,
      subject: target.subject,
      recipient: target.recipient,
      signatoryName: target.signatoryName,
      signatoryTitle: target.signatoryTitle,
      showLetterhead: target.showLetterhead ?? true,
      showStamp: target.showStamp ?? true,
      showSignature: target.showSignature ?? true,
      showFooter: target.showFooter ?? true,
      customFooterAr: target.customFooterAr || defaultFooterAr,
      customFooterEn: target.customFooterEn || defaultFooterEn,
      blocks: target.blocks,
      lang,
    });
    const html = applyPrintThemeToHtml(
      rawHtml,
      {
        ...effectiveTheme,
        visibility: {
          ...effectiveTheme.visibility,
          hideHeader: !(target.showLetterhead ?? true),
          headerMode: !(target.showLetterhead ?? true)
            ? "hidden"
            : effectiveTheme.visibility.headerMode === "hidden"
              ? "original"
              : effectiveTheme.visibility.headerMode,
          showDocTypeBadge,
          showHeaderSubMeta,
        },
      },
      { templateId: "letterhead_report", docType: "letter", isNoBreakdown: false }
    );
    apiRequest("/reports/universal-print/audit", {
      method: "POST",
      body: { category: "CUSTOM_REPORT", targetId: target.refNumber || target.title, format: "PRINT" },
    }).catch(() => {});

    onOpenPrintPreview({
      title: t("طباعة / PDF — تقرير رسمي على ورق المكتب", "Print / PDF — Official Letterhead Report"),
      html,
      fileName: `${target.refNumber || "official-report"}.html`,
    });
  };

  const officeNameAr = data.office.nameAr || "وسيط التعاون للاستقدام";
  const officeNameEn = data.office.nameEn || "WASIT AL TAOUN for Recruitment";

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[300px_1fr] gap-5 items-start">
      {/* Saved Reports Sidebar */}
      <aside className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 print:hidden no-print">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-[#17243A]">
            {t("التقارير الرسمية المحفوظة", "Saved Official Reports")}
          </h3>
          {canManage && (
            <button
              type="button"
              onClick={handleNewReport}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#167D83] hover:underline cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>{t("جديد", "New")}</span>
            </button>
          )}
        </div>

        {!canManage && (
          <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5 flex items-start gap-2">
            <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{t("وضع استعراض وطباعة فقط حسب صلاحيتك.", "View & print only mode.")}</span>
          </div>
        )}

        {savedReports.length === 0 ? (
          <div className="text-xs text-slate-500 py-5 text-center border border-dashed border-slate-200 rounded-lg">
            {t("لا توجد تقارير محفوظة بعد؛ اكتب تقريرك واحفظه ليظهر هنا.", "No saved reports yet.")}
          </div>
        ) : (
          <div className="space-y-2 max-h-[480px] overflow-y-auto">
            {savedReports.map((rep) => {
              const selected = editingReportId === rep.id;
              const isRenaming = renamingId === rep.id;
              return (
                <div
                  key={rep.id}
                  className={`border rounded-lg p-2.5 text-xs transition-colors ${
                    selected ? "border-[#167D83] bg-[#F0F8F8]" : "border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {isRenaming ? (
                    <div className="flex items-center gap-1.5 mb-2">
                      <input
                        value={renameText}
                        onChange={(e) => setRenameText(e.target.value)}
                        className="flex-1 text-xs border border-[#167D83] rounded px-2 py-1 bg-white focus:outline-none"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => handleCommitRename(rep)}
                        className="text-xs font-bold text-[#167D83] px-1.5 cursor-pointer"
                      >
                        {t("حفظ", "Save")}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleLoadSavedReport(rep)}
                      className="w-full text-start cursor-pointer"
                    >
                      <div className="font-bold text-[#17243A] truncate">{rep.title}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums" dir="ltr">
                        {rep.refNumber || "—"} · {rep.reportDate}
                      </div>
                    </button>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 mt-2 pt-1.5 border-t border-slate-200/70">
                    <span className="text-[10px] text-slate-500 truncate max-w-[110px]">{rep.createdByName}</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handlePrintCurrentOrReport(rep)}
                        className="text-[#167D83] hover:text-[#0F5B60] cursor-pointer"
                        title={t("طباعة / PDF", "Print / PDF")}
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </button>
                      {canManage && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(rep.id);
                              setRenameText(rep.title);
                            }}
                            className="text-slate-600 hover:text-[#17243A] cursor-pointer"
                            title={t("إعادة تسمية", "Rename")}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDuplicateReport(rep)}
                            className="text-slate-600 hover:text-[#17243A] cursor-pointer"
                            title={t("نسخ التقرير", "Duplicate")}
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteReportTarget(rep)}
                            className="text-rose-600 hover:text-rose-800 cursor-pointer"
                            title={t("حذف", "Delete")}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="pt-3 border-t border-slate-100 space-y-2">
          <a
            href="/brand/wasit/office-letterhead.pdf"
            download="wasit-office-letterhead.pdf"
            className={`${BTN_SECONDARY} w-full`}
          >
            <FileText className="w-4 h-4 text-[#C49B2F]" />
            <span>{t("تحميل القالب الأصلي (PDF)", "Download Blank Letterhead PDF")}</span>
          </a>
        </div>
      </aside>

      {/* Main Editor + A4 Paper */}
      <div className="space-y-3.5 min-w-0">
        {/* Letterhead Elements Visibility & Action Header */}
        <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-3 print:hidden no-print">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-bold text-[#17243A]">{t("عناصر الورق الرسمي:", "Paper Elements:")}</span>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={showLetterhead}
                  onChange={(e) => setShowLetterhead(e.target.checked)}
                  className="accent-[#167D83]"
                />
                <span>{t("شعار وترويسة المكتب", "Letterhead & Logo")}</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={showStamp}
                  onChange={(e) => setShowStamp(e.target.checked)}
                  className="accent-[#167D83]"
                />
                <span>{t("الختم الرسمي", "Official Stamp")}</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={showSignature}
                  onChange={(e) => setShowSignature(e.target.checked)}
                  className="accent-[#167D83]"
                />
                <span>{t("التوقيع المعتمد", "Signature Block")}</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={showFooter}
                  onChange={(e) => setShowFooter(e.target.checked)}
                  className="accent-[#167D83]"
                />
                <span>{t("تذييل بيانات التواصل", "Contact Footer")}</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={showDocTypeBadge}
                  onChange={(e) => setShowDocTypeBadge(e.target.checked)}
                  className="accent-[#167D83]"
                />
                <span>{t("شارة «خطاب / تقرير رسمي»", "Doc-Type Badge")}</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={showHeaderSubMeta}
                  onChange={(e) => setShowHeaderSubMeta(e.target.checked)}
                  className="accent-[#167D83]"
                />
                <span>{t("المرجع والتاريخ بالرأس", "Header Ref/Date")}</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setManualStudioOpen((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${
                  manualStudioOpen || localThemeOverride
                    ? "border-[#167D83] bg-[#F0F8F8] text-[#167D83]"
                    : "border-slate-200 bg-white text-[#17243A] hover:bg-slate-50"
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{t("التحكم اليدوي والألوان", "Manual Layout & Theme")}</span>
              </button>
              {canManage && (
                <button type="button" disabled={savingReport} onClick={handleSaveReport} className={BTN_PRIMARY}>
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingReport ? t("جارٍ الحفظ...", "Saving...") : t("حفظ التقرير", "Save Report")}</span>
                </button>
              )}
              <button type="button" onClick={() => handlePrintCurrentOrReport()} className={BTN_TEAL}>
                <Printer className="w-3.5 h-3.5" />
                <span>{t("طباعة / PDF", "Print / PDF")}</span>
              </button>
            </div>
          </div>

          {/* Collapsible Manual Layout & Reactive Color Binding Panel */}
          {manualStudioOpen && (
            <div className="rounded-xl border border-[#167D83]/25 bg-[#F0F8F8]/40 p-3 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-[#17243A]">
                  {t("التحكم اليدوي المباشر (مرتبط لحظياً بألوان الجداول والورقة الرسمية)", "Reactive Manual Layout & Color Binding")}
                </span>
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${
                      themeContrast.passed ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"
                    }`}
                  >
                    {t("تباين الرأس:", "Header Contrast:")} {themeContrast.headerRatio}:1
                  </span>
                  {localThemeOverride && (
                    <button
                      type="button"
                      onClick={() => setLocalThemeOverride(null)}
                      className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                    >
                      {t("العودة لافتراضي الإعدادات", "Reset to Studio Default")}
                    </button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                <label className="space-y-0.5">
                  <span className="text-[10.5px] text-slate-600 block">{t("قالب الألوان", "Preset")}</span>
                  <select
                    value={effectiveTheme.presetId}
                    onChange={(e) => {
                      const p = PRINT_THEME_PRESETS.find((x) => x.id === e.target.value);
                      if (!p) return;
                      setLocalThemeOverride({
                        ...effectiveTheme,
                        presetId: p.id,
                        colors: { ...p.colors },
                      });
                    }}
                    className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
                  >
                    {PRINT_THEME_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.labelAr}
                      </option>
                    ))}
                  </select>
                </label>
                {(
                  [
                    ["tableHeaderBg", t("رأس الجدول", "Header BG")],
                    ["tableZebraBg", t("صف متناوب", "Zebra BG")],
                    ["tableBorder", t("الحدود", "Borders")],
                    ["accent", t("التمييز", "Accent")],
                  ] as const
                ).map(([k, lbl]) => (
                  <label key={k} className="space-y-0.5">
                    <span className="text-[10.5px] text-slate-600 block">{lbl}</span>
                    <div className="flex items-center gap-1 rounded border border-slate-200 bg-white px-1.5 py-0.5">
                      <input
                        type="color"
                        value={effectiveTheme.colors[k]}
                        onChange={(e) =>
                          setLocalThemeOverride({
                            ...effectiveTheme,
                            presetId: "custom",
                            colors: { ...effectiveTheme.colors, [k]: e.target.value.toUpperCase() },
                          })
                        }
                        className="w-4 h-4 rounded border-0 cursor-pointer bg-transparent p-0"
                      />
                      <span className="font-mono text-[9.5px] text-slate-600" dir="ltr">
                        {effectiveTheme.colors[k]}
                      </span>
                    </div>
                  </label>
                ))}
                <label className="space-y-0.5">
                  <span className="text-[10.5px] text-slate-600 block">{t("الكثافة", "Density")}</span>
                  <select
                    value={effectiveTheme.density}
                    onChange={(e) =>
                      setLocalThemeOverride({
                        ...effectiveTheme,
                        density: e.target.value as PrintThemeConfig["density"],
                      })
                    }
                    className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
                  >
                    <option value="compact">{t("مضغوط", "Compact")}</option>
                    <option value="comfortable">{t("متوازن", "Comfortable")}</option>
                    <option value="spacious">{t("واسع", "Spacious")}</option>
                  </select>
                </label>
              </div>
              <div className="pt-2.5 border-t border-[#167D83]/15">
                <ManualLayoutCanvas
                  theme={effectiveTheme}
                  compact
                  showColorBinding={false}
                  hiddenSlots={["totals"]}
                  onChange={(updater) =>
                    setLocalThemeOverride((prev) => updater(prev || effectiveTheme))
                  }
                />
              </div>
            </div>
          )}

          {/* Formatting & Block Operations Toolbar */}
          {canManage && (
            <div className="flex flex-wrap items-center gap-1.5 relative">
              <div className="inline-flex items-center border border-slate-200 rounded-lg overflow-hidden">
                <button
                  type="button"
                  onClick={() => activeBlock && updateActiveBlock({ fontSize: Math.max(10, activeBlock.fontSize - 2) })}
                  className="px-2.5 py-1.5 hover:bg-slate-100 text-[#17243A] cursor-pointer"
                  title={t("تصغير الخط", "Decrease Font Size")}
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <select
                  value={activeBlock?.fontSize || 15}
                  onChange={(e) => updateActiveBlock({ fontSize: Number(e.target.value) })}
                  className="px-2 py-1.5 text-xs font-mono font-bold text-[#17243A] bg-white border-x border-slate-200 focus:outline-none"
                >
                  {[12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 32].map((sz) => (
                    <option key={sz} value={sz}>
                      {sz}px
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => activeBlock && updateActiveBlock({ fontSize: Math.min(36, activeBlock.fontSize + 2) })}
                  className="px-2.5 py-1.5 hover:bg-slate-100 text-[#17243A] cursor-pointer"
                  title={t("تكبير الخط", "Increase Font Size")}
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="inline-flex items-center border border-slate-200 rounded-lg overflow-hidden">
                <button
                  type="button"
                  onClick={() => activeBlock && updateActiveBlock({ bold: !activeBlock.bold })}
                  className={`p-1.5 cursor-pointer ${activeBlock?.bold ? "bg-[#17243A] text-white" : "hover:bg-slate-100 text-slate-700"}`}
                  title={t("خط عريض", "Bold")}
                >
                  <Bold className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => activeBlock && updateActiveBlock({ italic: !activeBlock.italic })}
                  className={`p-1.5 border-x border-slate-200 cursor-pointer ${activeBlock?.italic ? "bg-[#17243A] text-white" : "hover:bg-slate-100 text-slate-700"}`}
                  title={t("خط مائل", "Italic")}
                >
                  <Italic className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => activeBlock && updateActiveBlock({ underline: !activeBlock.underline })}
                  className={`p-1.5 cursor-pointer ${activeBlock?.underline ? "bg-[#17243A] text-white" : "hover:bg-slate-100 text-slate-700"}`}
                  title={t("تسطير", "Underline")}
                >
                  <Underline className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="inline-flex items-center border border-slate-200 rounded-lg overflow-hidden">
                {(
                  [
                    { k: "right", icon: AlignRight, tip: t("محاذاة لليمين", "Align Right") },
                    { k: "center", icon: AlignCenter, tip: t("توسيط", "Align Center") },
                    { k: "left", icon: AlignLeft, tip: t("محاذاة لليسار", "Align Left") },
                    { k: "justify", icon: AlignJustify, tip: t("ضبط", "Justify") },
                  ] as const
                ).map((al) => {
                  const Icon = al.icon;
                  return (
                    <button
                      key={al.k}
                      type="button"
                      onClick={() => updateActiveBlock({ align: al.k })}
                      className={`p-1.5 cursor-pointer ${
                        activeBlock?.align === al.k ? "bg-[#167D83] text-white" : "hover:bg-slate-100 text-slate-700"
                      }`}
                      title={al.tip}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </button>
                  );
                })}
              </div>

              <div className="inline-flex items-center border border-slate-200 rounded-lg overflow-hidden">
                <button
                  type="button"
                  onClick={() =>
                    activeBlock &&
                    updateActiveBlock({ listType: activeBlock.listType === "bullet" ? "none" : "bullet" })
                  }
                  className={`p-1.5 cursor-pointer ${
                    activeBlock?.listType === "bullet" ? "bg-[#167D83] text-white" : "hover:bg-slate-100 text-slate-700"
                  }`}
                  title={t("قائمة نقطية", "Bullet List")}
                >
                  <List className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    activeBlock &&
                    updateActiveBlock({ listType: activeBlock.listType === "number" ? "none" : "number" })
                  }
                  className={`p-1.5 border-s border-slate-200 cursor-pointer ${
                    activeBlock?.listType === "number" ? "bg-[#167D83] text-white" : "hover:bg-slate-100 text-slate-700"
                  }`}
                  title={t("قائمة مرقمة", "Numbered List")}
                >
                  <ListOrdered className="w-3.5 h-3.5" />
                </button>
              </div>

              <input
                type="color"
                value={activeBlock?.color || "#17243A"}
                onChange={(e) => updateActiveBlock({ color: e.target.value })}
                className="w-8 h-8 rounded border border-slate-200 p-0.5 cursor-pointer bg-white"
                title={t("لون النص", "Text Color")}
              />

              <button
                type="button"
                onClick={() => handleAddTextBlock("")}
                className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-[#17243A] cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-[#167D83]" />
                <span>{t("فقرة جديدة", "Paragraph")}</span>
              </button>

              <button
                type="button"
                onClick={() => insertLiveOption("EMPTY_TABLE")}
                className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-[#17243A] cursor-pointer whitespace-nowrap"
              >
                <Table2 className="w-3.5 h-3.5 text-[#D69A36]" />
                <span>{t("جدول فارغ", "Blank Table")}</span>
              </button>

              {/* Smart Live Data & Table Picker */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowLivePicker((s) => !s)}
                  className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-[#167D83]/40 bg-[#F0F8F8] hover:bg-[#E1F3F3] text-[#167D83] cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t("إدراج بيانات أو جدول حي من النظام", "Insert Live Data / Table")}</span>
                </button>

                {showLivePicker && (
                  <div className="absolute start-0 top-full mt-1.5 z-30 w-72 bg-white border border-slate-200 rounded-xl shadow-xl p-1.5 text-xs space-y-1">
                    <button
                      type="button"
                      onClick={() => insertLiveOption("SUMMARY")}
                      className="w-full text-start px-3 py-2 rounded-lg hover:bg-slate-50 font-semibold text-[#17243A] cursor-pointer"
                    >
                      {t("1. ملخص المؤشرات الحية (نص منسق)", "1. Live Operational Summary (Text)")}
                    </button>
                    <button
                      type="button"
                      onClick={() => insertLiveOption("REQUESTS")}
                      className="w-full text-start px-3 py-2 rounded-lg hover:bg-slate-50 font-semibold text-[#17243A] cursor-pointer"
                    >
                      {t("2. جدول الطلبات النشطة (ORQ/ERQ/DHQ)", "2. Active Requests Table")}
                    </button>
                    {!data.rbac.hideFinancialAmounts && (
                      <button
                        type="button"
                        onClick={() => insertLiveOption("FINANCE")}
                        className="w-full text-start px-3 py-2 rounded-lg hover:bg-slate-50 font-semibold text-[#17243A] cursor-pointer"
                      >
                        {t("3. جدول الملخص المالي والتدفق النقدي", "3. Financial Summary Table")}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => insertLiveOption("PROCEDURES")}
                      className="w-full text-start px-3 py-2 rounded-lg hover:bg-slate-50 font-semibold text-[#17243A] cursor-pointer"
                    >
                      {t("4. جدول الإجراءات الخارجية وتأخر SLA", "4. External Procedures & SLA Table")}
                    </button>
                    <button
                      type="button"
                      onClick={() => insertLiveOption("STAFF")}
                      className="w-full text-start px-3 py-2 rounded-lg hover:bg-slate-50 font-semibold text-[#17243A] cursor-pointer"
                    >
                      {t("5. جدول أداء وإنتاجية فريق العمل", "5. Staff KPIs Table")}
                    </button>
                  </div>
                )}
              </div>

              <div className="inline-flex items-center border border-slate-200 rounded-lg overflow-hidden">
                <button
                  type="button"
                  disabled={activeIdx <= 0}
                  onClick={() => handleMoveBlock(-1)}
                  className="p-1.5 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  title={t("تحريك لأعلى", "Move Up")}
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={activeIdx < 0 || activeIdx >= blocks.length - 1}
                  onClick={() => handleMoveBlock(1)}
                  className="p-1.5 border-s border-slate-200 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  title={t("تحريك لأسفل", "Move Down")}
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleDeleteActiveBlock}
                className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-700 cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t("حذف العنصر", "Delete Block")}</span>
              </button>
              <button
                type="button"
                onClick={handleClearAllText}
                className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer whitespace-nowrap"
              >
                <Eraser className="w-3.5 h-3.5" />
                <span>{t("مسح الكل", "Clear All")}</span>
              </button>
            </div>
          )}
        </div>

        {/* Authentic A4 Official Letterhead Canvas */}
        <div className="bg-white border border-slate-300 shadow-sm rounded-lg max-w-[840px] mx-auto min-h-[1060px] flex flex-col justify-between p-6 sm:p-11">
          <div>
            {/* Conditional Office Letterhead Header */}
            {showLetterhead && (
              <div
                className="flex flex-col items-center pb-3 border-b-[4px]"
                style={{ borderBottomColor: effectiveTheme.colors.accent }}
              >
                <div className="flex items-center justify-center gap-3">
                  <img
                    src={data.office.logoDataUrl || "/brand/wasit/wasit-logo-light.png"}
                    alt={officeNameAr}
                    className="h-16 w-auto object-contain"
                  />
                  <div className="text-center sm:text-start">
                    <div
                      className="text-base sm:text-lg font-extrabold tracking-wide"
                      dir="ltr"
                      style={{ color: effectiveTheme.colors.headingColor }}
                    >
                      {officeNameEn}
                    </div>
                    <div
                      className="text-lg sm:text-xl font-extrabold mt-0.5"
                      style={{ color: effectiveTheme.colors.headingColor }}
                    >
                      {officeNameAr}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Editable Metadata Grid */}
            <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-slate-50/70 border border-slate-200/80 rounded-lg p-3">
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-600 whitespace-nowrap">{t("المرجع:", "Ref:")}</span>
                <input
                  readOnly={!canManage}
                  value={refNumber}
                  onChange={(e) => setRefNumber(e.target.value)}
                  dir="ltr"
                  className="flex-1 min-w-0 bg-transparent border-b border-dashed border-slate-300 focus:border-[#167D83] focus:outline-none px-1 py-0.5 font-mono text-[#17243A]"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-600 whitespace-nowrap">{t("الميلادي:", "Gregorian:")}</span>
                <LatinDateInput
                  disabled={!canManage}
                  value={reportDate}
                  onChange={setReportDate}
                  className="bg-transparent border-0 border-b border-dashed border-slate-300 rounded-none px-1 py-0.5"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-600 whitespace-nowrap">{t("الهجري:", "Hijri:")}</span>
                <input
                  readOnly={!canManage}
                  value={hijriDate}
                  onChange={(e) => setHijriDate(e.target.value)}
                  placeholder={t("مثال: 1448/06/12 هـ", "Optional Hijri date")}
                  className="flex-1 min-w-0 bg-transparent border-b border-dashed border-slate-300 focus:border-[#167D83] focus:outline-none px-1 py-0.5 font-mono text-[#17243A]"
                />
              </div>
              <div className="sm:col-span-3 flex items-center gap-2">
                <span className="font-bold text-slate-600 whitespace-nowrap">{t("إلى / الجهة:", "To:")}</span>
                <input
                  readOnly={!canManage}
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value)}
                  placeholder={t("اسم الجهة أو العميل المرسل إليه...", "Recipient name or organization...")}
                  className="flex-1 bg-transparent border-b border-dashed border-slate-300 focus:border-[#167D83] focus:outline-none px-1 py-0.5 font-semibold text-[#17243A]"
                />
              </div>
              <div className="sm:col-span-3 flex items-center gap-2">
                <span className="font-bold text-slate-600 whitespace-nowrap">{t("الموضوع:", "Subject:")}</span>
                <input
                  readOnly={!canManage}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder={t("موضوع الخطاب أو التقرير...", "Letter / report subject...")}
                  className="flex-1 bg-transparent border-b border-dashed border-slate-300 focus:border-[#167D83] focus:outline-none px-1 py-0.5 text-[#17243A]"
                />
              </div>
            </div>

            {/* Editable Title */}
            <div className="mt-5 mb-5">
              <input
                readOnly={!canManage}
                value={reportTitle}
                onChange={(e) => setReportTitle(e.target.value)}
                placeholder={t("عنوان التقرير الرسمي...", "Official Report Title...")}
                className="w-full text-center text-xl font-extrabold text-[#17243A] bg-transparent border-b border-dashed border-slate-200 focus:border-[#167D83] focus:outline-none py-1.5"
              />
            </div>

            {/* Blocks (TEXT or inline editable TABLE) */}
            <div className="space-y-4">
              {blocks.map((blk) => {
                const isFocused = activeBlock?.id === blk.id;
                const alignCls =
                  blk.align === "center"
                    ? "text-center"
                    : blk.align === "left"
                      ? "text-left"
                      : blk.align === "justify"
                        ? "text-justify"
                        : "text-right";

                if (blk.blockType === "TABLE") {
                  const headers = blk.tableHeaders || [];
                  const rows = blk.tableRows || [];
                  return (
                    <div
                      key={blk.id}
                      onClick={() => setActiveBlockId(blk.id)}
                      className={`rounded-lg border p-3 transition-colors ${
                        isFocused ? "border-[#167D83] bg-[#F0F8F8]/30" : "border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                        <input
                          readOnly={!canManage}
                          value={blk.text}
                          onChange={(e) =>
                            updateTableBlock(blk.id, (cur) => ({ ...cur, text: e.target.value }))
                          }
                          placeholder={t("عنوان الجدول...", "Table title...")}
                          className="flex-1 min-w-[200px] text-xs font-bold text-[#17243A] bg-transparent border-b border-dashed border-slate-300 focus:border-[#167D83] focus:outline-none py-0.5"
                        />
                        {canManage && (
                          <div data-editor-chrome="true" className="no-print flex items-center gap-1.5 text-[11px]">
                            <button
                              type="button"
                              onClick={() =>
                                updateTableBlock(blk.id, (cur) => ({
                                  ...cur,
                                  tableRows: [...(cur.tableRows || []), new Array(headers.length).fill("")],
                                }))
                              }
                              className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 font-semibold text-[#167D83] cursor-pointer"
                            >
                              + {t("صف", "Row")}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateTableBlock(blk.id, (cur) => ({
                                  ...cur,
                                  tableHeaders: [...(cur.tableHeaders || []), t("عمود جديد", "Column")],
                                  tableRows: (cur.tableRows || []).map((r) => [...r, ""]),
                                }))
                              }
                              className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 font-semibold text-[#17243A] cursor-pointer"
                            >
                              + {t("عمود", "Col")}
                            </button>
                          </div>
                        )}
                      </div>

                      <div
                        className="overflow-x-auto border rounded-lg bg-white"
                        style={{ borderColor: effectiveTheme.colors.tableBorder }}
                      >
                        <table className="w-full text-xs">
                          <thead
                            style={{
                              background: effectiveTheme.colors.tableHeaderBg,
                              color: effectiveTheme.colors.tableHeaderText,
                            }}
                          >
                            <tr>
                              {headers.map((h, cIdx) => (
                                <th
                                  key={cIdx}
                                  className="px-2 py-1.5 border-e last:border-e-0"
                                  style={{
                                    borderColor: effectiveTheme.colors.tableBorder,
                                    color: effectiveTheme.colors.tableHeaderText,
                                  }}
                                >
                                  <div className="flex items-center gap-1">
                                    <input
                                      readOnly={!canManage}
                                      value={h}
                                      onChange={(e) =>
                                        updateTableBlock(blk.id, (cur) => ({
                                          ...cur,
                                          tableHeaders: (cur.tableHeaders || []).map((hdr, i) =>
                                            i === cIdx ? e.target.value : hdr
                                          ),
                                        }))
                                      }
                                      style={{ color: effectiveTheme.colors.tableHeaderText }}
                                      className="w-full bg-transparent font-bold focus:outline-none min-w-[60px]"
                                    />
                                    {canManage && headers.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateTableBlock(blk.id, (cur) => ({
                                            ...cur,
                                            tableHeaders: (cur.tableHeaders || []).filter((_, i) => i !== cIdx),
                                            tableRows: (cur.tableRows || []).map((r) =>
                                              r.filter((_, i) => i !== cIdx)
                                            ),
                                          }))
                                        }
                                        data-editor-chrome="true"
                                        className="no-print text-rose-300 hover:text-white cursor-pointer"
                                        title={t("حذف العمود", "Remove Column")}
                                      >
                                        ×
                                      </button>
                                    )}
                                  </div>
                                </th>
                              ))}
                              {canManage && <th data-editor-chrome="true" className="no-print w-8" />}
                            </tr>
                          </thead>
                          <tbody>
                            {rows.map((row, rIdx) => (
                              <tr
                                key={rIdx}
                                style={{
                                  background: rIdx % 2 === 1 ? effectiveTheme.colors.tableZebraBg : "#FFFFFF",
                                  borderTop: `1px solid ${effectiveTheme.colors.tableBorder}`,
                                }}
                              >
                                {headers.map((_, cIdx) => (
                                  <td key={cIdx} className="px-2 py-1.5 border-e border-slate-200 last:border-e-0">
                                    <input
                                      readOnly={!canManage}
                                      value={row[cIdx] ?? ""}
                                      onChange={(e) =>
                                        updateTableBlock(blk.id, (cur) => ({
                                          ...cur,
                                          tableRows: (cur.tableRows || []).map((r, ri) =>
                                            ri === rIdx ? r.map((cell, ci) => (ci === cIdx ? e.target.value : cell)) : r
                                          ),
                                        }))
                                      }
                                      className="w-full bg-transparent text-[#17243A] focus:outline-none min-w-[55px]"
                                    />
                                  </td>
                                ))}
                                {canManage && (
                                  <td data-editor-chrome="true" className="no-print px-1 text-center">
                                    <button
                                      type="button"
                                      disabled={rows.length <= 1}
                                      onClick={() =>
                                        updateTableBlock(blk.id, (cur) => ({
                                          ...cur,
                                          tableRows: (cur.tableRows || []).filter((_, ri) => ri !== rIdx),
                                        }))
                                      }
                                      className="text-rose-500 hover:text-rose-700 disabled:opacity-30 cursor-pointer"
                                      title={t("حذف الصف", "Remove Row")}
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={blk.id}
                    onClick={() => setActiveBlockId(blk.id)}
                    className={`rounded-lg transition-colors p-2 -mx-2 ${
                      isFocused ? "ring-1 ring-[#167D83]/50 bg-[#F0F8F8]/30" : "hover:bg-slate-50/70"
                    }`}
                  >
                    <textarea
                      readOnly={!canManage}
                      value={blk.text}
                      onFocus={() => setActiveBlockId(blk.id)}
                      onChange={(e) =>
                        setBlocks((prev) =>
                          prev.map((x) => (x.id === blk.id ? { ...x, text: e.target.value } : x))
                        )
                      }
                      rows={Math.max(3, blk.text.split("\n").length + 1)}
                      placeholder={t("اكتب نص التقرير هنا...", "Type your report content here...")}
                      style={{
                        fontSize: `${blk.fontSize}px`,
                        color: blk.color,
                        fontWeight: blk.bold ? 700 : 400,
                        fontStyle: blk.italic ? "italic" : "normal",
                        textDecoration: blk.underline ? "underline" : "none",
                        lineHeight: 1.8,
                      }}
                      className={`w-full bg-transparent focus:outline-none resize-y ${alignCls}`}
                    />
                  </div>
                );
              })}
            </div>

            {/* Stamp & Signatory Block */}
            {(showStamp || showSignature) && (
              <div className="mt-10 pt-4 flex flex-wrap items-end justify-between gap-6">
                <div>
                  {showStamp && (
                    <div className="text-center">
                      {data.office.stampDataUrl ? (
                        <img
                          src={data.office.stampDataUrl}
                          alt={t("الختم الرسمي", "Official Stamp")}
                          className="h-24 w-auto object-contain mx-auto opacity-90"
                        />
                      ) : (
                        <div className="w-24 h-24 rounded-full border-2 border-dashed border-[#C49B2F]/70 flex items-center justify-center text-[10px] font-bold text-[#17243A] p-2 text-center">
                          {officeNameAr}
                        </div>
                      )}
                      <div className="text-[10px] text-slate-500 mt-1">{t("الختم الرسمي", "Official Seal")}</div>
                    </div>
                  )}
                </div>

                {showSignature && (
                  <div className="w-64 text-center space-y-1">
                    <input
                      readOnly={!canManage}
                      value={signatoryTitle}
                      onChange={(e) => setSignatoryTitle(e.target.value)}
                      className="w-full text-center text-xs font-bold text-slate-600 bg-transparent border-b border-dashed border-slate-200 focus:border-[#167D83] focus:outline-none"
                    />
                    <input
                      readOnly={!canManage}
                      value={signatoryName}
                      onChange={(e) => setSignatoryName(e.target.value)}
                      className="w-full text-center text-sm font-extrabold text-[#17243A] bg-transparent border-b border-dashed border-slate-200 focus:border-[#167D83] focus:outline-none"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Conditional Editable Letterhead Footer */}
          {showFooter && (
            <div className="mt-10 pt-3 border-t-[4px] border-[#B8922E] grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px] text-[#17243A]">
              <input
                readOnly={!canManage}
                value={customFooterAr}
                onChange={(e) => setCustomFooterAr(e.target.value)}
                dir="rtl"
                className="w-full bg-transparent border-b border-dashed border-slate-200 focus:border-[#167D83] focus:outline-none py-0.5 text-right"
              />
              <input
                readOnly={!canManage}
                value={customFooterEn}
                onChange={(e) => setCustomFooterEn(e.target.value)}
                dir="ltr"
                className="w-full bg-transparent border-b border-dashed border-slate-200 focus:border-[#167D83] focus:outline-none py-0.5 text-left"
              />
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteReportTarget)}
        onClose={() => !deletingReport && setDeleteReportTarget(null)}
        onConfirm={handleConfirmDeleteSavedReport}
        loading={deletingReport}
        title={t("تأكيد نقل التقرير إلى سلة المهملات", "Confirm Move Report to Recycle Bin")}
        message={
          deleteReportTarget
            ? t(
                `هل أنت متأكد من حذف التقرير الرسمي «${deleteReportTarget.title}» (${deleteReportTarget.refNumber})؟ سيتم نقله إلى سلة المهملات ويمكن استعادته لاحقاً.`,
                `Are you sure you want to delete report "${deleteReportTarget.title}" (${deleteReportTarget.refNumber})?`
              )
            : ""
        }
        confirmLabel={t("نقل إلى سلة المهملات", "Move to Recycle Bin")}
        tone="danger"
      />
    </div>
  );
}
