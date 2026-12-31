import React, { useEffect, useMemo, useState } from "react";
import {
  QrCode,
  ShieldCheck,
  Lock,
  Download,
  Save,
  Sparkles,
  Eye,
  EyeOff,
  CheckCircle2,
  Building2,
  Link2,
  FileText,
  LayoutGrid,
} from "lucide-react";
import { apiRequest, ApiError } from "../../lib/api.ts";
import { renderQrSvg } from "../../lib/qrCode.ts";
import { useI18n } from "../../i18n.tsx";
import { BTN_SECONDARY, BTN_TEAL, INPUT_CLS, formatDateTime } from "../ui.tsx";
import {
  DEFAULT_QR_CODE_SETTINGS,
  type OfficeProfile,
  type PublicUser,
  type QrCodeSettings,
  type QrContentMode,
  type QrPlacement,
  type QrSizePx,
} from "../../shared/types.ts";

interface QrSettingsTabProps {
  currentUser: PublicUser;
  office: OfficeProfile | null;
  onOfficeUpdated?: (office: OfficeProfile) => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}

export function QrSettingsTab({
  currentUser,
  office,
  onOfficeUpdated,
  onToast,
}: QrSettingsTabProps) {
  const { lang, t } = useI18n();
  const initialCanManage =
    currentUser.isOfficeOwner ||
    currentUser.roles.includes("General Manager") ||
    currentUser.permissions.includes("office:manage");

  const [canManage, setCanManage] = useState(initialCanManage);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [settings, setSettings] = useState<QrCodeSettings>(() => ({
    ...DEFAULT_QR_CODE_SETTINGS,
    ...(office?.settings?.qrSettings || {}),
    qrOnTaxInvoices: true,
  }));

  // Instant Custom QR Generator state
  const [customPayload, setCustomPayload] = useState(() => {
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    return `REQ-SUM-${today}|${office?.nameAr || "مكتب وسيط التعاون للاستقدام"}|${office?.phone || "+966120000000"}`;
  });
  const [customLabel, setCustomLabel] = useState(() => {
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    return `REQ-SUM-${today}`;
  });
  const [showPrintFooterPreview, setShowPrintFooterPreview] = useState(true);
  const [downloadingPng, setDownloadingPng] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiRequest<{ qrSettings: QrCodeSettings; canManageQr: boolean }>(
          "/settings/qr"
        );
        if (!active) return;
        setSettings({
          ...DEFAULT_QR_CODE_SETTINGS,
          ...(res.qrSettings || {}),
          qrOnTaxInvoices: true,
        });
        setCanManage(Boolean(res.canManageQr));
      } catch {
        // fallback to office prop settings
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const qrPreviewSvg = useMemo(() => {
    const text = customPayload.trim() || office?.nameAr || "WASIT AL TAOUN";
    return renderQrSvg(text, { sizePx: settings.sizePx, darkColor: "#0F172A" });
  }, [customPayload, office?.nameAr, settings.sizePx]);

  const qrLargePreviewSvg = useMemo(() => {
    const text = customPayload.trim() || office?.nameAr || "WASIT AL TAOUN";
    return renderQrSvg(text, { sizePx: 148, darkColor: "#0F172A" });
  }, [customPayload, office?.nameAr]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    setSaving(true);
    try {
      const res = await apiRequest<{ qrSettings: QrCodeSettings; office: OfficeProfile }>(
        "/settings/qr",
        {
          method: "PATCH",
          body: {
            qrOnReports: settings.qrOnReports,
            qrOnCandidateProposals: settings.qrOnCandidateProposals,
            qrOnVouchers: settings.qrOnVouchers,
            placement: settings.placement,
            contentMode: settings.contentMode,
            customBaseUrl: settings.customBaseUrl,
            sizePx: settings.sizePx,
          },
        }
      );
      setSettings({
        ...DEFAULT_QR_CODE_SETTINGS,
        ...res.qrSettings,
        qrOnTaxInvoices: true,
      });
      if (res.office && onOfficeUpdated) {
        onOfficeUpdated(res.office);
      }
      onToast(
        "success",
        t(
          "تم حفظ إعدادات رموز QR وتطبيقها فوراً على كافة المستندات وتوثيقها في سجل التدقيق",
          "QR Code settings saved, applied to all printable documents, and recorded in Audit Log"
        )
      );
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError
          ? err.message
          : t("تعذر حفظ إعدادات رموز QR", "Failed to save QR settings")
      );
    } finally {
      setSaving(false);
    }
  };

  const handleQuickFillOffice = () => {
    const nameAr = office?.nameAr || "مكتب وسيط التعاون للاستقدام";
    const phone = office?.phone || "+966 12 000 0000";
    const email = office?.email || "wasitaltaoun@gmail.com";
    const cr = office?.crNumber || "7034477831";
    const license = office?.licenseNumber || "—";

    if (settings.contentMode === "official_url" && settings.customBaseUrl.trim()) {
      setCustomPayload(settings.customBaseUrl.trim());
      setCustomLabel(office?.crNumber ? `CR-${office.crNumber}` : "WASIT-OFFICIAL");
      return;
    }

    setCustomPayload(
      `${nameAr}\nالهاتف: ${phone}\nالبريد: ${email}\nالسجل التجاري: ${cr}\nالترخيص: ${license}`
    );
    setCustomLabel(office?.crNumber ? `WASIT-${office.crNumber}` : "WASIT-OFFICE");
  };

  const handleDownloadPng = async () => {
    const text = customPayload.trim();
    if (!text) {
      onToast("error", t("يرجى إدخال نص أو رابط لتوليد رمز QR أولاً", "Please enter text or URL first"));
      return;
    }
    setDownloadingPng(true);
    try {
      const exportSize = 512;
      const svgMarkup = renderQrSvg(text, { sizePx: exportSize, darkColor: "#0F172A" });
      const svgBlob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
      const svgUrl = URL.createObjectURL(svgBlob);

      await new Promise<void>((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          try {
            const pad = 32;
            const labelHeight = customLabel.trim() ? 48 : 0;
            const canvas = document.createElement("canvas");
            canvas.width = exportSize + pad * 2;
            canvas.height = exportSize + pad * 2 + labelHeight;
            const ctx = canvas.getContext("2d");
            if (!ctx) throw new Error("Canvas unavailable");

            ctx.fillStyle = "#FFFFFF";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, pad, pad, exportSize, exportSize);

            if (customLabel.trim()) {
              ctx.fillStyle = "#17243A";
              ctx.font = "bold 22px 'IBM Plex Mono', monospace";
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              ctx.fillText(
                customLabel.trim().slice(0, 42),
                canvas.width / 2,
                exportSize + pad + labelHeight / 2 + 4
              );
            }

            const pngUrl = canvas.toDataURL("image/png");
            const safeSlug = (customLabel.trim() || "custom")
              .replace(/[^a-zA-Z0-9_-]+/g, "-")
              .slice(0, 32);
            const a = document.createElement("a");
            a.href = pngUrl;
            a.download = `wasit-qr-${safeSlug || "code"}.png`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            resolve();
          } catch (e) {
            reject(e);
          } finally {
            URL.revokeObjectURL(svgUrl);
          }
        };
        img.onerror = () => {
          URL.revokeObjectURL(svgUrl);
          reject(new Error("Image load error"));
        };
        img.src = svgUrl;
      });
      onToast("success", t("تم تنزيل صورة رمز QR بصيغة PNG بنجاح", "QR Code PNG downloaded successfully"));
    } catch {
      onToast("error", t("تعذر تصدير صورة PNG حالياً", "Failed to export PNG"));
    } finally {
      setDownloadingPng(false);
    }
  };

  const docToggles: Array<{
    key: "qrOnReports" | "qrOnCandidateProposals" | "qrOnVouchers";
    titleAr: string;
    titleEn: string;
    descAr: string;
    descEn: string;
  }> = [
    {
      key: "qrOnReports",
      titleAr: "ملخصات الطلبات والتقارير الرسمية",
      titleEn: "Request Summaries & Official Reports",
      descAr: "ملخص حالة طلبات الاستقدام (REQ-SUM)، التقارير التحليلية، والخطابات على ورق المكتب.",
      descEn: "Request status summaries (REQ-SUM), analytical reports, and official letterhead documents.",
    },
    {
      key: "qrOnCandidateProposals",
      titleAr: "سير المرشحين المقترحة للعملاء",
      titleEn: "Client Candidate Proposal Profiles",
      descAr: "بطاقة السيرة المعتمدة للمرشحة وبطاقات مقارنة المرشحين المرسلة للعملاء.",
      descEn: "Approved candidate profile sheets and side-by-side comparison sheets for clients.",
    },
    {
      key: "qrOnVouchers",
      titleAr: "سندات القبض والصرف وعروض الأسعار",
      titleEn: "Receipt & Payment Vouchers & Quotes",
      descAr: "سندات القبض والصرف المالية الرسمية وعروض الأسعار الصادرة من قسم الحسابات.",
      descEn: "Official financial receipt/payment vouchers and client price quotations.",
    },
  ];

  const sizeOptions: Array<{ value: QrSizePx; labelAr: string; labelEn: string }> = [
    { value: 72, labelAr: "صغير (72px)", labelEn: "Small (72px)" },
    { value: 84, labelAr: "متوسط (84px - افتراضي)", labelEn: "Medium (84px - Default)" },
    { value: 96, labelAr: "كبير (96px)", labelEn: "Large (96px)" },
  ];

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
        {t("جارٍ تحميل إعدادات رموز QR...", "Loading QR Code settings...")}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-[#17243A] text-white rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-[var(--wasit-secondary,#167D83)]/25 border border-[var(--wasit-secondary,#167D83)]/50 flex items-center justify-center shrink-0">
            <QrCode className="w-6 h-6 text-[var(--wasit-accent,#D69A36)]" />
          </div>
          <div>
            <h2 className="text-base font-bold flex items-center gap-2 flex-wrap">
              <span>{t("إعدادات وتوليد رموز QR الرسمية", "QR Code Controls & Instant Generator")}</span>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-400/30">
                {t("مرتبط تلقائياً بالطباعة الشاملة", "Synced with Universal Print")}
              </span>
            </h2>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed max-w-2xl">
              {t(
                "تحكّم في تفعيل وموضع وحجم ومحتوى رمز التحقق QR في جميع مطبوعات مكتب وسيط التعاون (صف التوقيعات الموحّد من 3 أعمدة في صفحة A4 واحدة)، مع أداة فورية لتوليد وتنزيل رموز QR مخصصة.",
                "Configure visibility, placement, size, and payload of verification QR codes across all WASIT printable documents, plus generate and download custom PNG QR codes instantly."
              )}
            </p>
          </div>
        </div>
        {!canManage && (
          <div className="px-3 py-2 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-100 text-xs font-semibold shrink-0">
            {t("وضع استعراض فقط — التعديل لمالك ومدير المكتب", "Read-only — Owner & GM only")}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left/Right Column 1: Settings Form (7 cols) */}
        <form onSubmit={handleSaveSettings} className="xl:col-span-7 space-y-5">
          {/* Section 1: Per-Document QR Visibility Toggles */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <FileText className="w-4 h-4 text-[var(--wasit-secondary,#167D83)]" />
              <h3 className="text-sm font-bold text-[#17243A]">
                {t("تفعيل QR حسب نوع المستند", "Per-Document QR Visibility")}
              </h3>
            </div>

            <div className="space-y-3">
              {docToggles.map((item) => {
                const checked = settings[item.key];
                return (
                  <label
                    key={item.key}
                    className={`flex items-start justify-between gap-4 p-3.5 rounded-xl border transition-colors ${
                      canManage ? "cursor-pointer hover:bg-slate-50" : "opacity-80"
                    } ${
                      checked
                        ? "border-[var(--wasit-secondary,#167D83)]/35 bg-[#F0F8F8]/50"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#17243A]">
                        {t(item.titleAr, item.titleEn)}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                        {t(item.descAr, item.descEn)}
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      disabled={!canManage}
                      checked={checked}
                      onChange={(e) =>
                        setSettings((prev) => ({ ...prev, [item.key]: e.target.checked }))
                      }
                      className="mt-0.5 w-4 h-4 accent-[var(--wasit-secondary,#167D83)] rounded shrink-0 cursor-pointer disabled:cursor-not-allowed"
                    />
                  </label>
                );
              })}

              {/* ZATCA Tax Invoices — Strictly Locked ON */}
              <div className="flex items-start justify-between gap-4 p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/60">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#17243A] flex items-center gap-2 flex-wrap">
                    <span>{t("الفواتير الضريبية (ZATCA)", "Tax Invoices (ZATCA)")}</span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-700 text-white">
                      <Lock className="w-2.5 h-2.5" />
                      {t("إلزامي نظاماً — ZATCA", "Mandatory — ZATCA")}
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-900/80 mt-1 leading-relaxed">
                    {t(
                      "يتم توليد رمز الاستجابة السريعة بترميز TLV Base64 المتوافق مع هيئة الزكاة والضريبة والجمارك إلزامياً ولا يمكن تعطيله.",
                      "TLV Base64 QR code compliant with ZATCA is permanently enforced and cannot be turned off."
                    )}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={true}
                  disabled
                  readOnly
                  className="mt-0.5 w-4 h-4 accent-emerald-700 rounded shrink-0 cursor-not-allowed"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Placement, Content Mode & Size */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-5">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <LayoutGrid className="w-4 h-4 text-[var(--wasit-secondary,#167D83)]" />
              <h3 className="text-sm font-bold text-[#17243A]">
                {t("موضع ومحتوى وحجم الرمز", "Placement, Payload Content & Size")}
              </h3>
            </div>

            {/* Placement Selector */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700">
                {t("موضع رمز QR في المستندات المطبوعة", "QR Placement on Printable Documents")}
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(
                  [
                    {
                      value: "bottom_signatures" as QrPlacement,
                      titleAr: "بجانب التوقيعات في الأسفل (موصى به)",
                      titleEn: "Beside Signatures at Bottom (Recommended)",
                      descAr: "صف أفقي موحّد من 3 أعمدة يمنع انقسام الصفحة ويحافظ على توازن صفحة A4.",
                      descEn: "Unified 3-column bottom row keeping A4 layout crisp and balanced.",
                    },
                    {
                      value: "top_header_left" as QrPlacement,
                      titleAr: "في الترويسة العلوية اليسرى",
                      titleEn: "Top-Left Header Area",
                      descAr: "يظهر بجانب رقم المستند وتاريخ الإصدار أعلى الصفحة الرسمية.",
                      descEn: "Appears beside document code and issue date in the top header.",
                    },
                  ] as const
                ).map((opt) => {
                  const selected = settings.placement === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={!canManage}
                      onClick={() => setSettings((prev) => ({ ...prev, placement: opt.value }))}
                      className={`text-start p-3 rounded-xl border transition-all cursor-pointer disabled:cursor-not-allowed ${
                        selected
                          ? "border-[var(--wasit-secondary,#167D83)] bg-[#F0F8F8] ring-1 ring-[var(--wasit-secondary,#167D83)]/30"
                          : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      <div className="text-xs font-bold text-[#17243A] flex items-center justify-between gap-1">
                        <span>{t(opt.titleAr, opt.titleEn)}</span>
                        {selected && (
                          <CheckCircle2 className="w-4 h-4 text-[var(--wasit-secondary,#167D83)] shrink-0" />
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                        {t(opt.descAr, opt.descEn)}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Content Mode Selector */}
            <div className="space-y-2.5">
              <label className="block text-xs font-bold text-slate-700">
                {t("محتوى البيانات المشفّرة داخل رمز QR", "Encoded QR Payload Content Mode")}
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(
                  [
                    {
                      value: "reference_verify" as QrContentMode,
                      titleAr: "بيانات التحقق المرجعي",
                      titleEn: "Reference Verification Data",
                      descAr: "رقم المستند + اسم المكتب + تاريخ الإصدار + بصمة التحقق.",
                      descEn: "Document code + office name + issue date + verification hash.",
                    },
                    {
                      value: "official_url" as QrContentMode,
                      titleAr: "رابط التحقق / تواصل المكتب الرسمي",
                      titleEn: "Official Verification / Contact URL",
                      descAr: "يوجه الماسح لرابط التحقق الرسمي للمكتب أو واتساب المكتب.",
                      descEn: "Directs scanners to your official verification or office contact URL.",
                    },
                  ] as const
                ).map((opt) => {
                  const selected = settings.contentMode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={!canManage}
                      onClick={() => setSettings((prev) => ({ ...prev, contentMode: opt.value }))}
                      className={`text-start p-3 rounded-xl border transition-all cursor-pointer disabled:cursor-not-allowed ${
                        selected
                          ? "border-[var(--wasit-secondary,#167D83)] bg-[#F0F8F8] ring-1 ring-[var(--wasit-secondary,#167D83)]/30"
                          : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      <div className="text-xs font-bold text-[#17243A] flex items-center justify-between gap-1">
                        <span>{t(opt.titleAr, opt.titleEn)}</span>
                        {selected && (
                          <CheckCircle2 className="w-4 h-4 text-[var(--wasit-secondary,#167D83)] shrink-0" />
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                        {t(opt.descAr, opt.descEn)}
                      </p>
                    </button>
                  );
                })}
              </div>

              {settings.contentMode === "official_url" && (
                <div className="pt-1">
                  <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-[var(--wasit-secondary,#167D83)]" />
                    <span>{t("الرابط الأساسي للتحقق أو موقع المكتب (اختياري)", "Official Verification Base URL (Optional)")}</span>
                  </label>
                  <input
                    type="url"
                    dir="ltr"
                    disabled={!canManage}
                    value={settings.customBaseUrl}
                    onChange={(e) =>
                      setSettings((prev) => ({ ...prev, customBaseUrl: e.target.value }))
                    }
                    placeholder="https://wasit-office.sa/verify"
                    className={`${INPUT_CLS} font-mono text-xs`}
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    {t(
                      "يُلحق به رمز المستند تلقائياً (?ref=...)، وعند تركه فارغاً يُستخدم رابط واتساب الرسمي للمكتب.",
                      "Document code (?ref=...) is appended automatically. Leave blank to fall back to official office WhatsApp contact."
                    )}
                  </p>
                </div>
              )}
            </div>

            {/* Size Selector */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700">
                {t("حجم رمز QR في المطبوعات", "Printed QR Code Size")}
              </label>
              <div className="grid grid-cols-3 gap-2">
                {sizeOptions.map((opt) => {
                  const active = settings.sizePx === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={!canManage}
                      onClick={() => setSettings((prev) => ({ ...prev, sizePx: opt.value }))}
                      className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-colors cursor-pointer disabled:cursor-not-allowed ${
                        active
                          ? "bg-[var(--wasit-primary,#17243A)] text-white border-[var(--wasit-primary,#17243A)] shadow-sm"
                          : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      {t(opt.labelAr, opt.labelEn)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Save Bar */}
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="text-[11px] text-slate-500">
                {settings.updatedAt ? (
                  <span>
                    {t("آخر حفظ:", "Last saved:")}{" "}
                    <span className="font-semibold text-slate-700">{settings.updatedByName || "—"}</span>{" "}
                    ·{" "}
                    <span dir="ltr" className="font-mono tabular-nums">
                      {formatDateTime(settings.updatedAt, lang)}
                    </span>
                  </span>
                ) : (
                  <span>{t("الإعدادات الافتراضية القياسية مفعّلة", "Standard default configuration active")}</span>
                )}
              </div>
              {canManage && (
                <button type="submit" disabled={saving} className={BTN_TEAL}>
                  <Save className="w-4 h-4" />
                  <span>
                    {saving
                      ? t("جارٍ الحفظ...", "Saving...")
                      : t("حفظ إعدادات QR وتطبيقها", "Save & Apply QR Settings")}
                  </span>
                </button>
              )}
            </div>
          </div>
        </form>

        {/* Column 2: Instant Custom QR Generator & Live Preview (5 cols) */}
        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--wasit-accent,#D69A36)]" />
              <h3 className="text-sm font-bold text-[#17243A]">
                {t("أداة توليد واختبار QR فورية", "Instant Custom QR Generator & Preview")}
              </h3>
            </div>
            <button
              type="button"
              onClick={handleQuickFillOffice}
              className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1.5 rounded-lg bg-[#F0F8F8] border border-[var(--wasit-secondary,#167D83)]/30 text-[var(--wasit-secondary,#167D83)] hover:bg-[#E1F3F3] transition-colors cursor-pointer"
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>{t("توليد رمز لبيانات المكتب الحالية", "Fill Current Office Data")}</span>
            </button>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {t("النص أو رقم المستند أو الرابط أو رقم واتساب", "Custom Text, Document Code, Phone or URL")}
              </label>
              <textarea
                rows={3}
                value={customPayload}
                onChange={(e) => setCustomPayload(e.target.value)}
                placeholder={t(
                  "مثال: REQ-2026-0001 أو https://wa.me/966500000000 أو بيانات المكتب...",
                  "e.g., REQ-2026-0001, INV-2026-0010, or https://wa.me/966..."
                )}
                className={`${INPUT_CLS} text-xs leading-relaxed`}
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {t("التسمية المرجعية أسفل الرمز (اختياري)", "Reference Code Label Underneath (Optional)")}
              </label>
              <input
                type="text"
                dir="ltr"
                value={customLabel}
                onChange={(e) => setCustomLabel(e.target.value)}
                placeholder="REQ-SUM-20261124"
                className={`${INPUT_CLS} font-mono text-xs`}
              />
            </div>
          </div>

          {/* Live Crisp QR Card */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 flex flex-col items-center justify-center gap-3">
            <div
              className="bg-white p-3 rounded-xl border border-slate-300 shadow-xs flex flex-col items-center gap-1.5"
              aria-label={t("معاينة رمز QR الفورية", "Live QR Code Preview")}
            >
              <div
                className="leading-none"
                dangerouslySetInnerHTML={{ __html: qrLargePreviewSvg }}
              />
              {customLabel.trim() && (
                <div
                  dir="ltr"
                  className="font-mono text-[11px] font-bold text-slate-600 tabular-nums"
                >
                  {customLabel.trim()}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 w-full">
              <button
                type="button"
                disabled={downloadingPng}
                onClick={() => void handleDownloadPng()}
                className={BTN_TEAL}
              >
                <Download className="w-4 h-4" />
                <span>
                  {downloadingPng
                    ? t("جارٍ تجهيز PNG...", "Generating PNG...")
                    : t("تنزيل صورة QR (PNG)", "Download QR Image (PNG)")}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setShowPrintFooterPreview((prev) => !prev)}
                className={BTN_SECONDARY}
              >
                {showPrintFooterPreview ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
                <span>
                  {showPrintFooterPreview
                    ? t("إخفاء معاينة التذييل", "Hide Footer Preview")
                    : t("معاينة تذييل الطباعة", "Print-Footer Preview")}
                </span>
              </button>
            </div>
          </div>

          {/* Live Print-Footer 3-Column Alignment Preview */}
          {showPrintFooterPreview && (
            <div className="border border-slate-200 rounded-xl bg-white p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-600">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[var(--wasit-secondary,#167D83)]" />
                  {t(
                    settings.placement === "bottom_signatures"
                      ? "معاينة صف التوقيعات و QR الموحّد (3 أعمدة — A4)"
                      : "معاينة موضع الترويسة العلوية اليسرى",
                    settings.placement === "bottom_signatures"
                      ? "Unified 3-Column Signatures + QR Preview (A4)"
                      : "Top-Left Header QR Placement Preview"
                  )}
                </span>
                <span dir="ltr" className="font-mono text-[10px] text-slate-400">
                  {settings.sizePx}×{settings.sizePx}px
                </span>
              </div>

              {settings.placement === "bottom_signatures" ? (
                <div
                  dir="rtl"
                  className="grid grid-cols-[1fr_1fr_auto] gap-3 items-end pt-3 pb-2 px-2 bg-slate-50/70 rounded-lg border border-dashed border-slate-300"
                >
                  <div className="text-center">
                    <div className="mt-7 border-t border-slate-400 pt-1 text-[10px] font-bold text-slate-700">
                      إعداد قسم الاستقدام
                    </div>
                    <div className="text-[9px] text-slate-400">قسم عمليات الاستقدام</div>
                  </div>
                  <div className="text-center">
                    <div className="mt-7 border-t border-slate-400 pt-1 text-[10px] font-bold text-slate-700">
                      اعتماد إدارة المكتب
                    </div>
                    <div className="text-[9px] text-slate-400">الختم والتوقيع الرسمي</div>
                  </div>
                  <div className="bg-white border border-slate-300 rounded-lg p-1.5 flex flex-col items-center gap-0.5">
                    <div
                      className="leading-none"
                      dangerouslySetInnerHTML={{ __html: qrPreviewSvg }}
                    />
                    <span dir="ltr" className="font-mono text-[8px] font-semibold text-slate-500">
                      {(customLabel.trim() || "REQ-SUM").slice(0, 18)}
                    </span>
                  </div>
                </div>
              ) : (
                <div
                  dir="rtl"
                  className="flex items-center justify-between gap-3 p-2.5 bg-slate-50/70 rounded-lg border border-dashed border-slate-300 border-b-2 border-b-[#B8922E]"
                >
                  <div className="text-right">
                    <div className="text-xs font-extrabold text-[#17243A]">
                      {office?.nameAr || "مكتب وسيط التعاون للاستقدام"}
                    </div>
                    <div className="text-[10px] text-slate-500" dir="ltr">
                      {office?.nameEn || "WASIT AL TAOUN for Recruitment"}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="text-left">
                      <div className="text-[10px] font-bold text-[#17243A]">ملخص حالة الطلبات</div>
                      <div dir="ltr" className="font-mono text-[9px] font-bold text-[#167D83]">
                        {(customLabel.trim() || "REQ-SUM").slice(0, 18)}
                      </div>
                    </div>
                    <div className="bg-white border border-slate-300 rounded-lg p-1 flex flex-col items-center">
                      <div
                        className="leading-none"
                        dangerouslySetInnerHTML={{ __html: qrPreviewSvg }}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
