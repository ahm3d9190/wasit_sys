import React, { useEffect, useState } from "react";
import {
  Palette,
  Type,
  ZoomIn,
  SlidersHorizontal,
  RotateCcw,
  Save,
  Eye,
  Building2,
  Sun,
  Moon,
  Check,
} from "lucide-react";
import { apiRequest, ApiError } from "../../lib/api.ts";
import { useI18n } from "../../i18n.tsx";
import {
  CURATED_THEMES,
  DENSITY_OPTIONS,
  FONT_OPTIONS,
  SCALE_OPTIONS,
  adjustHexBrightness,
  applyAppearanceToDocument,
  ensureReadableOnDark,
  ensureReadableOnLight,
  hexToRgba,
  sanitizeAppearanceSettings,
} from "../../lib/themeStudio.ts";
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEAL, InlineAlert } from "../ui.tsx";
import {
  DEFAULT_APPEARANCE_SETTINGS,
  type AppearanceSettings,
  type OfficeProfile,
  type PublicUser,
} from "../../shared/types.ts";

export function AppearanceStudioTab({
  currentUser,
  office,
  initialEffective,
  onApplied,
  onOfficeUpdated,
  onRefreshUser,
  onToast,
}: {
  currentUser: PublicUser;
  office: OfficeProfile | null;
  initialEffective: AppearanceSettings;
  onApplied: (cfg: AppearanceSettings) => void;
  onOfficeUpdated?: (office: OfficeProfile) => void;
  onRefreshUser: () => Promise<void>;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { lang, t } = useI18n();
  const isOwnerOrManager = currentUser.isOfficeOwner || currentUser.roles.includes("General Manager");
  const officeEnforced = Boolean(office?.settings?.appearanceSettings?.enforceOfficeWide);

  const [draft, setDraft] = useState<AppearanceSettings>(() =>
    sanitizeAppearanceSettings({
      ...initialEffective,
      enforceOfficeWide: officeEnforced,
    })
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(
      sanitizeAppearanceSettings({
        ...initialEffective,
        enforceOfficeWide: Boolean(office?.settings?.appearanceSettings?.enforceOfficeWide),
      })
    );
  }, [initialEffective, office?.settings?.appearanceSettings?.enforceOfficeWide]);

  const previewFont = FONT_OPTIONS.find((f) => f.id === draft.fontFamily) || FONT_OPTIONS[0];
  const isDarkPreview = draft.mode === "dark";
  const previewSecondaryInk = isDarkPreview
    ? ensureReadableOnDark(draft.secondaryColor, 0.42)
    : ensureReadableOnLight(draft.secondaryColor, 0.24);
  const previewAccentInk = isDarkPreview
    ? ensureReadableOnDark(draft.accentColor, 0.55)
    : ensureReadableOnLight(draft.accentColor, 0.34);

  const updateDraft = (patch: Partial<AppearanceSettings>) => {
    setDraft((prev) => {
      const next = sanitizeAppearanceSettings({ ...prev, ...patch });
      applyAppearanceToDocument(next);
      return next;
    });
  };

  const handleSelectTheme = (presetId: string) => {
    const preset = CURATED_THEMES.find((p) => p.id === presetId);
    if (!preset) return;
    updateDraft({
      themeId: preset.id,
      mode: preset.mode,
      primaryColor: preset.primaryColor,
      secondaryColor: preset.secondaryColor,
      accentColor: preset.accentColor,
    });
  };

  const handleSave = async (targetCfg?: AppearanceSettings, toastMsg?: string) => {
    const payload = sanitizeAppearanceSettings(targetCfg || draft);
    setSaving(true);
    try {
      const res = await apiRequest<{
        appearancePrefs: AppearanceSettings;
        officeAppearance: AppearanceSettings | null;
        office: OfficeProfile;
      }>("/account/appearance", {
        method: "PATCH",
        body: payload,
      });
      const finalApplied = applyAppearanceToDocument(
        res.office?.settings?.appearanceSettings?.enforceOfficeWide
          ? res.office.settings.appearanceSettings
          : payload
      );
      onApplied(finalApplied);
      if (res.office && onOfficeUpdated) onOfficeUpdated(res.office);
      await onRefreshUser();
      onToast(
        "success",
        toastMsg || t("تم حفظ وتطبيق إعدادات المظهر والخطوط بنجاح", "Appearance & display studio settings saved")
      );
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError ? err.message : t("تعذر حفظ إعدادات المظهر", "Failed to save appearance")
      );
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = async () => {
    const resetCfg: AppearanceSettings = {
      ...DEFAULT_APPEARANCE_SETTINGS,
      enforceOfficeWide: isOwnerOrManager ? false : undefined,
    };
    setDraft(resetCfg);
    applyAppearanceToDocument(resetCfg);
    await handleSave(
      resetCfg,
      t("تمت استعادة الهوية الافتراضية لوسيط التعاون بنجاح", "Default WASIT Classic identity restored")
    );
  };

  return (
    <div className="space-y-5">
      {officeEnforced && !isOwnerOrManager && (
        <InlineAlert tone="info" title={t("مظهر المكتب الموحد مفعّل", "Office-Wide Theme Enforced")}>
          {t(
            "قام مالك المكتب أو المدير العام بتعميم هذا المظهر على جميع موظفي المكتب. يمكنك معاينة الخيارات هنا، أو التواصل مع الإدارة لتحديث التعميم.",
            "The Office Owner or General Manager has standardized this appearance across all office staff."
          )}
        </InlineAlert>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Controls Column */}
        <div className="xl:col-span-7 space-y-5">
          {/* 1. Curated Themes (8 presets) */}
          <section className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2 font-bold text-[#17243A]">
                <Palette className="w-4 h-4 text-[#167D83]" />
                <span>{t("الثيمات المعتمدة الجاهزة (8 ثيمات)", "Curated Identity Themes (8 Presets)")}</span>
              </div>
              <div className="flex items-center gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => updateDraft({ mode: "light" })}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-semibold cursor-pointer ${
                    draft.mode === "light"
                      ? "bg-[#17243A] text-white border-[#17243A]"
                      : "bg-white text-slate-600 border-slate-200"
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  <span>{t("نهاري", "Light")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateDraft({ mode: "dark" })}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-semibold cursor-pointer ${
                    draft.mode === "dark"
                      ? "bg-[#17243A] text-white border-[#17243A]"
                      : "bg-white text-slate-600 border-slate-200"
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  <span>{t("ليلي", "Dark")}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {CURATED_THEMES.map((preset) => {
                const selected = draft.themeId === preset.id && draft.mode === preset.mode;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectTheme(preset.id)}
                    className={`text-start border rounded-xl p-3.5 transition-all cursor-pointer ${
                      selected
                        ? "border-[#167D83] ring-2 ring-[#167D83]/20 bg-[#F0F8F8]/60"
                        : "border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-4 h-4 rounded border border-black/10"
                          style={{ backgroundColor: preset.primaryColor }}
                        />
                        <span
                          className="w-4 h-4 rounded border border-black/10"
                          style={{ backgroundColor: preset.secondaryColor }}
                        />
                        <span
                          className="w-4 h-4 rounded border border-black/10"
                          style={{ backgroundColor: preset.accentColor }}
                        />
                      </div>
                      <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                        {preset.mode === "dark" ? <Moon className="w-3 h-3" /> : <Sun className="w-3 h-3" />}
                        {selected && <Check className="w-3.5 h-3.5 text-[#167D83]" />}
                      </span>
                    </div>
                    <div className="text-xs font-bold text-[#17243A] mt-2">
                      {lang === "ar" ? preset.nameAr : preset.nameEn}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                      {lang === "ar" ? preset.descAr : preset.descEn}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Custom Color Pickers */}
            <div className="mt-5 pt-4 border-t border-slate-200">
              <div className="text-xs font-bold text-[#17243A] mb-3">
                {t("تخصيص ألوان الهوية يدوياً", "Custom Brand Color Pickers")}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  {
                    key: "primaryColor" as const,
                    label: t("اللون الأساسي", "Primary Color"),
                    value: draft.primaryColor,
                  },
                  {
                    key: "secondaryColor" as const,
                    label: t("اللون الثانوي", "Secondary Color"),
                    value: draft.secondaryColor,
                  },
                  {
                    key: "accentColor" as const,
                    label: t("لون التمييز", "Accent Color"),
                    value: draft.accentColor,
                  },
                ].map((c) => (
                  <label
                    key={c.key}
                    className="border border-slate-200 rounded-lg p-2.5 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div>
                      <div className="text-[11px] font-semibold text-slate-600">{c.label}</div>
                      <div className="text-xs font-mono font-bold text-[#17243A] mt-0.5" dir="ltr">
                        {c.value}
                      </div>
                    </div>
                    <input
                      type="color"
                      value={c.value}
                      onChange={(e) =>
                        updateDraft({
                          themeId: "custom",
                          [c.key]: e.target.value.toUpperCase(),
                        })
                      }
                      className="w-9 h-9 rounded-md border border-slate-200 cursor-pointer bg-transparent p-0"
                    />
                  </label>
                ))}
              </div>
            </div>
          </section>

          {/* 2. Typography Selector */}
          <section className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center gap-2 font-bold text-[#17243A] mb-4">
              <Type className="w-4 h-4 text-[#167D83]" />
              <span>{t("خط النظام والطباعة اليومية", "System Typography")}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {FONT_OPTIONS.map((font) => {
                const active = draft.fontFamily === font.id;
                return (
                  <button
                    key={font.id}
                    type="button"
                    onClick={() => updateDraft({ fontFamily: font.id })}
                    className={`text-start border rounded-xl p-3 transition-all cursor-pointer ${
                      active
                        ? "border-[#167D83] ring-2 ring-[#167D83]/20 bg-[#F0F8F8]/60"
                        : "border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#17243A]">
                        {lang === "ar" ? font.labelAr : font.labelEn}
                      </span>
                      {active && <Check className="w-3.5 h-3.5 text-[#167D83] shrink-0" />}
                    </div>
                    <div
                      className="text-xs text-slate-500 mt-1.5"
                      style={{ fontFamily: lang === "ar" ? font.stackAr : font.stackEn }}
                    >
                      {lang === "ar" ? font.sampleAr : font.sampleEn}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 3. Scale & Density */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <div>
              <div className="flex items-center gap-2 font-bold text-[#17243A] mb-3">
                <ZoomIn className="w-4 h-4 text-[#167D83]" />
                <span>{t("مقياس وحجم العرض", "Display Scale & Zoom")}</span>
              </div>
              <div className="grid grid-cols-5 gap-2">
                {SCALE_OPTIONS.map((sc) => {
                  const active = draft.displayScale === sc.value;
                  return (
                    <button
                      key={sc.value}
                      type="button"
                      onClick={() => updateDraft({ displayScale: sc.value })}
                      className={`border rounded-xl py-2.5 px-2 text-center transition-all cursor-pointer ${
                        active
                          ? "bg-[#17243A] text-white border-[#17243A]"
                          : "border-slate-200 text-[#17243A] hover:border-slate-300"
                      }`}
                    >
                      <div className="text-sm font-bold font-mono tabular-nums" dir="ltr">
                        {sc.label}
                      </div>
                      <div className={`text-[10px] mt-0.5 ${active ? "text-white/80" : "text-slate-500"}`}>
                        {lang === "ar" ? sc.descAr : sc.descEn}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200">
              <div className="flex items-center gap-2 font-bold text-[#17243A] mb-3">
                <SlidersHorizontal className="w-4 h-4 text-[#167D83]" />
                <span>{t("كثافة واجهة المستخدم", "Interface Density")}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {DENSITY_OPTIONS.map((den) => {
                  const active = draft.density === den.id;
                  return (
                    <button
                      key={den.id}
                      type="button"
                      onClick={() => updateDraft({ density: den.id })}
                      className={`text-start border rounded-xl p-3 transition-all cursor-pointer ${
                        active
                          ? "border-[#167D83] ring-2 ring-[#167D83]/20 bg-[#F0F8F8]/60"
                          : "border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#17243A]">
                          {lang === "ar" ? den.labelAr : den.labelEn}
                        </span>
                        {active && <Check className="w-3.5 h-3.5 text-[#167D83]" />}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1">
                        {lang === "ar" ? den.descAr : den.descEn}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Office-Wide Toggle & Save Bar */}
            <div className="pt-4 border-t border-slate-200 space-y-4">
              {isOwnerOrManager && (
                <label className="flex items-start gap-3 border border-slate-200 rounded-xl p-3.5 cursor-pointer bg-slate-50/70">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.enforceOfficeWide)}
                    onChange={(e) => updateDraft({ enforceOfficeWide: e.target.checked })}
                    className="mt-1"
                  />
                  <div>
                    <div className="text-xs font-bold text-[#17243A] flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-[#167D83]" />
                      <span>{t("تعميم المظهر على جميع موظفي المكتب", "Enforce Appearance Across All Office Staff")}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {t(
                        "عند التفعيل، يتم اعتماد هذا الثيم والخط وحجم العرض كهوية رسمية موحدة لجميع حسابات المكتب.",
                        "When enabled, this theme, font, and scale become the unified office-wide visual standard for all staff."
                      )}
                    </div>
                  </div>
                </label>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleResetDefaults()}
                  className={BTN_SECONDARY}
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{t("استعادة الإعدادات الافتراضية", "Reset to Defaults")}</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className={BTN_TEAL}
                >
                  <Save className="w-4 h-4" />
                  <span>{saving ? t("جارٍ الحفظ...", "Saving...") : t("حفظ وتطبيق المظهر", "Save & Apply Appearance")}</span>
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* Sticky Live Interactive Mini Preview Column */}
        <aside className="xl:col-span-5 xl:sticky xl:top-24">
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-sm text-[#17243A]">
                <Eye className="w-4 h-4 text-[#167D83]" />
                <span>{t("نموذج معاينة مصغر حيّ", "Live Interactive Mini Preview")}</span>
              </div>
              <span className="text-[11px] font-mono text-slate-500 tabular-nums" dir="ltr">
                {Math.round(draft.displayScale * 100)}% · {draft.density}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              {t(
                "يعرض هذا النموذج التغييرات فوراً قبل الحفظ للتأكد من تباين الألوان ووضوح الخطوط.",
                "Instant live simulation of colors, typography, zoom, and density before saving."
              )}
            </p>

            {/* Isolated Preview Canvas */}
            <div
              className="rounded-xl border overflow-hidden transition-all"
              style={{
                backgroundColor: isDarkPreview ? "#0B1220" : "#F2F5F8",
                borderColor: isDarkPreview ? "#334155" : "#CBD5E1",
                fontFamily: lang === "ar" ? previewFont.stackAr : previewFont.stackEn,
                fontSize: `${Math.round(13 * draft.displayScale)}px`,
              }}
            >
              {/* Mini Topbar */}
              <div
                className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-white"
                style={{ backgroundColor: adjustHexBrightness(draft.primaryColor, -6) }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: draft.accentColor }}
                  />
                  <span className="font-bold text-xs truncate">
                    {office?.nameAr || t("وسيط التعاون للاستقدام", "WASIT Cooperative")}
                  </span>
                </div>
                <span
                  className="text-[10px] font-semibold px-2 py-0.5 rounded"
                  style={{ backgroundColor: draft.secondaryColor }}
                >
                  {draft.mode === "dark" ? t("ليلي", "Dark") : t("نهاري", "Light")}
                </span>
              </div>

              {/* Mini Body */}
              <div
                className="space-y-3"
                style={{
                  padding:
                    draft.density === "compact"
                      ? "10px"
                      : draft.density === "spacious"
                        ? "18px"
                        : "14px",
                  color: isDarkPreview ? "#F1F5F9" : draft.primaryColor,
                }}
              >
                {/* Mini KPI Cards */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div
                    className="rounded-lg border p-2.5"
                    style={{
                      backgroundColor: isDarkPreview ? "#1E293B" : "#FFFFFF",
                      borderColor: isDarkPreview ? "#334155" : "#E2E8F0",
                    }}
                  >
                    <div
                      className="text-[10px]"
                      style={{ color: isDarkPreview ? "#94A3B8" : "#64748B" }}
                    >
                      {t("الطلبات النشطة", "Active Requests")}
                    </div>
                    <div
                      className="text-lg font-bold tabular-nums mt-0.5"
                      style={{ color: previewSecondaryInk }}
                    >
                      28
                    </div>
                  </div>
                  <div
                    className="rounded-lg border p-2.5"
                    style={{
                      backgroundColor: isDarkPreview ? "#1E293B" : "#FFFFFF",
                      borderColor: isDarkPreview ? "#334155" : "#E2E8F0",
                    }}
                  >
                    <div
                      className="text-[10px]"
                      style={{ color: isDarkPreview ? "#94A3B8" : "#64748B" }}
                    >
                      {t("بانتظار الإجراء", "Pending Action")}
                    </div>
                    <div
                      className="text-lg font-bold tabular-nums mt-0.5"
                      style={{ color: previewAccentInk }}
                    >
                      7
                    </div>
                  </div>
                </div>

                {/* Sample Request Card */}
                <div
                  className="rounded-lg border p-3 space-y-2"
                  style={{
                    backgroundColor: isDarkPreview ? "#1E293B" : "#FFFFFF",
                    borderColor: isDarkPreview ? "#334155" : "#E2E8F0",
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-xs">
                      {t("طلب استقدام #REQ-1042 — عاملة منزلية", "Request #REQ-1042 — Domestic Worker")}
                    </span>
                    <span
                      className="text-[10px] font-semibold px-1.5 py-0.5 rounded"
                      style={{
                        backgroundColor: hexToRgba(previewSecondaryInk, isDarkPreview ? 0.16 : 0.12),
                        color: previewSecondaryInk,
                      }}
                    >
                      {t("قيد التنفيذ", "In Progress")}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <span
                      className="px-2.5 py-1 rounded-md text-[11px] font-semibold text-white"
                      style={{ backgroundColor: draft.primaryColor }}
                    >
                      {t("إجراء أساسي", "Primary CTA")}
                    </span>
                    <span
                      className="px-2.5 py-1 rounded-md text-[11px] font-semibold text-white"
                      style={{ backgroundColor: draft.secondaryColor }}
                    >
                      {t("زر ثانوي", "Secondary CTA")}
                    </span>
                  </div>
                </div>

                {/* Mini Table Row */}
                <div
                  className="rounded-lg border overflow-hidden"
                  style={{
                    backgroundColor: isDarkPreview ? "#1E293B" : "#FFFFFF",
                    borderColor: isDarkPreview ? "#334155" : "#E2E8F0",
                  }}
                >
                  <div
                    className="px-3 py-1.5 text-[10px] font-semibold flex justify-between border-b"
                    style={{
                      backgroundColor: isDarkPreview ? "#162032" : "#F8FAFC",
                      borderColor: isDarkPreview ? "#334155" : "#E2E8F0",
                      color: isDarkPreview ? "#94A3B8" : "#64748B",
                    }}
                  >
                    <span>{t("الرمز / المرشحة", "Code / Candidate")}</span>
                    <span>{t("المبلغ", "Amount")}</span>
                  </div>
                  <div className="px-3 py-2 text-[11px] flex items-center justify-between">
                    <span>INV-2026-019 · {t("الفلبين", "Philippines")}</span>
                    <span className="font-mono font-bold tabular-nums" dir="ltr">
                      14,950 SAR
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
              <span>{t("الخط النشط:", "Active Font:")}</span>
              <span className="font-semibold text-[#17243A]">
                {lang === "ar" ? previewFont.labelAr : previewFont.labelEn}
              </span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
