import React, { useEffect, useState } from "react";
import {
  Award,
  Briefcase,
  Building2,
  CheckCircle2,
  ClipboardList,
  Clock,
  Eye,
  FileText,
  Globe,
  LogIn,
  PlaneTakeoff,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { apiRequest, ApiError } from "../../lib/api.ts";
import { useI18n } from "../../i18n.tsx";
import {
  BTN_PRIMARY,
  BTN_SECONDARY,
  BTN_TEAL,
  ConfirmDialog,
  Field,
  INPUT_CLS,
  InlineAlert,
  formatDateTime,
} from "../ui.tsx";
import {
  DEFAULT_BRANDING_CONTENT,
  DEFAULT_BRANDING_CONTENT_EN,
  type BrandingCardIconKey,
  type BrandingContentSettings,
  type OfficeProfile,
  type PublicUser,
} from "../../shared/types.ts";

export const BRANDING_ICON_OPTIONS: Array<{
  key: BrandingCardIconKey;
  labelAr: string;
  labelEn: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: "clipboard", labelAr: "طلبات ومراحل", labelEn: "Orders", Icon: ClipboardList },
  { key: "users", labelAr: "مرشحات ومطابقة", labelEn: "Candidates", Icon: Users },
  { key: "plane", labelAr: "سفر وإجراءات", labelEn: "Procedures", Icon: PlaneTakeoff },
  { key: "fileText", labelAr: "تقارير ومالية", labelEn: "Reports", Icon: FileText },
  { key: "shield", labelAr: "حماية وحوكمة", labelEn: "Security", Icon: ShieldCheck },
  { key: "building", labelAr: "إدارة المكتب", labelEn: "Office", Icon: Building2 },
  { key: "sparkles", labelAr: "خدمات ذكية", labelEn: "Smart", Icon: Sparkles },
  { key: "checkCircle", labelAr: "اعتماد وجودة", labelEn: "Quality", Icon: CheckCircle2 },
  { key: "briefcase", labelAr: "أعمال وعقود", labelEn: "Contracts", Icon: Briefcase },
  { key: "award", labelAr: "تميّز وترخيص", labelEn: "Licensed", Icon: Award },
  { key: "globe", labelAr: "استقدام دولي", labelEn: "Global", Icon: Globe },
  { key: "clock", labelAr: "متابعة فورية", labelEn: "Real-time", Icon: Clock },
];

export function resolveBrandingIcon(
  key: BrandingCardIconKey | string | undefined
): React.ComponentType<{ className?: string }> {
  const found = BRANDING_ICON_OPTIONS.find((item) => item.key === key);
  return found ? found.Icon : ClipboardList;
}

export function resolveBrandingContent(
  office: OfficeProfile | null,
  lang: "ar" | "en" = "ar"
): BrandingContentSettings {
  const saved = office?.settings?.brandingContent;
  const fallback = lang === "en" ? DEFAULT_BRANDING_CONTENT_EN : DEFAULT_BRANDING_CONTENT;
  const pick = (val: string | undefined, arDef: string, enDef: string): string => {
    const clean = (val || "").trim();
    if (!clean) return lang === "en" ? enDef : arDef;
    if (lang === "en" && clean === arDef.trim()) return enDef;
    return clean;
  };
  const savedCards =
    Array.isArray(saved?.welcomeCards) && saved.welcomeCards.length === 4
      ? saved.welcomeCards
      : fallback.welcomeCards;
  return {
    welcomeHeadingPrimary: pick(
      saved?.welcomeHeadingPrimary,
      DEFAULT_BRANDING_CONTENT.welcomeHeadingPrimary,
      DEFAULT_BRANDING_CONTENT_EN.welcomeHeadingPrimary
    ),
    welcomeHeadingAccent:
      lang === "en" && (!saved?.welcomeHeadingAccent || saved.welcomeHeadingAccent.trim() === DEFAULT_BRANDING_CONTENT.welcomeHeadingAccent)
        ? office?.nameEn || DEFAULT_BRANDING_CONTENT_EN.welcomeHeadingAccent
        : pick(
            saved?.welcomeHeadingAccent,
            DEFAULT_BRANDING_CONTENT.welcomeHeadingAccent,
            DEFAULT_BRANDING_CONTENT_EN.welcomeHeadingAccent
          ),
    welcomeSubtitle: pick(
      saved?.welcomeSubtitle,
      DEFAULT_BRANDING_CONTENT.welcomeSubtitle,
      DEFAULT_BRANDING_CONTENT_EN.welcomeSubtitle
    ),
    welcomeCtaLabel: pick(
      saved?.welcomeCtaLabel,
      DEFAULT_BRANDING_CONTENT.welcomeCtaLabel,
      DEFAULT_BRANDING_CONTENT_EN.welcomeCtaLabel
    ),
    welcomeCards: savedCards.map((c, idx) => {
      const arCard = DEFAULT_BRANDING_CONTENT.welcomeCards[idx];
      const enCard = DEFAULT_BRANDING_CONTENT_EN.welcomeCards[idx];
      return {
        id: c.id || fallback.welcomeCards[idx]?.id || `card-${idx + 1}`,
        title: pick(c.title, arCard?.title || "", enCard?.title || ""),
        description: pick(c.description, arCard?.description || "", enCard?.description || ""),
        icon: c.icon || fallback.welcomeCards[idx]?.icon || "clipboard",
      };
    }),
    loginTitle: pick(saved?.loginTitle, DEFAULT_BRANDING_CONTENT.loginTitle, DEFAULT_BRANDING_CONTENT_EN.loginTitle),
    loginSubtitle: pick(
      saved?.loginSubtitle,
      DEFAULT_BRANDING_CONTENT.loginSubtitle,
      DEFAULT_BRANDING_CONTENT_EN.loginSubtitle
    ),
    loginButtonLabel: pick(
      saved?.loginButtonLabel,
      DEFAULT_BRANDING_CONTENT.loginButtonLabel,
      DEFAULT_BRANDING_CONTENT_EN.loginButtonLabel
    ),
    loginSecurityNote: pick(
      saved?.loginSecurityNote,
      DEFAULT_BRANDING_CONTENT.loginSecurityNote,
      DEFAULT_BRANDING_CONTENT_EN.loginSecurityNote
    ),
  };
}

interface BrandingContentTabProps {
  currentUser: PublicUser;
  office: OfficeProfile | null;
  onOfficeUpdated?: (office: OfficeProfile) => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}

export const BrandingContentTab: React.FC<BrandingContentTabProps> = ({
  currentUser,
  office,
  onOfficeUpdated,
  onToast,
}) => {
  const { lang, t } = useI18n();
  const canEdit = currentUser.isOfficeOwner || currentUser.roles.includes("General Manager");

  const [form, setForm] = useState<BrandingContentSettings>(() => resolveBrandingContent(office));
  const [previewMode, setPreviewMode] = useState<"welcome" | "login">("welcome");
  const [saving, setSaving] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    setForm(resolveBrandingContent(office));
  }, [office]);

  if (!canEdit) {
    return (
      <InlineAlert tone="warn">
        {t(
          "تخصيص نصوص شاشة الترحيب وتسجيل الدخول مقصور حصرياً على مالك المكتب ومدير المكتب.",
          "Customizing Welcome and Login screens is restricted exclusively to the Office Owner and General Manager."
        )}
      </InlineAlert>
    );
  }

  const updateCard = (
    idx: number,
    patch: Partial<BrandingContentSettings["welcomeCards"][number]>
  ) => {
    setForm((prev) => ({
      ...prev,
      welcomeCards: prev.welcomeCards.map((card, i) =>
        i === idx ? { ...card, ...patch } : card
      ),
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest<{
        success: boolean;
        brandingContent: BrandingContentSettings;
        office: OfficeProfile;
      }>("/settings/branding-content", {
        method: "PATCH",
        body: {
          welcomeHeadingPrimary: form.welcomeHeadingPrimary,
          welcomeHeadingAccent: form.welcomeHeadingAccent,
          welcomeSubtitle: form.welcomeSubtitle,
          welcomeCtaLabel: form.welcomeCtaLabel,
          welcomeCards: form.welcomeCards,
          loginTitle: form.loginTitle,
          loginSubtitle: form.loginSubtitle,
          loginSecurityNote: form.loginSecurityNote,
          loginButtonLabel: form.loginButtonLabel,
        },
      });
      setForm(res.brandingContent);
      onOfficeUpdated?.(res.office);
      onToast(
        "success",
        t(
          "تم حفظ وتطبيق نصوص شاشة الترحيب وتسجيل الدخول وتوثيق العملية في سجل التدقيق",
          "Welcome & Login content saved, applied live, and logged to Audit Log"
        )
      );
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError
          ? err.message
          : t("تعذر حفظ التعديلات", "Failed to save branding content")
      );
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setResetting(true);
    try {
      const res = await apiRequest<{
        success: boolean;
        brandingContent: BrandingContentSettings;
        office: OfficeProfile;
      }>("/settings/branding-content/reset", {
        method: "POST",
      });
      setForm(res.brandingContent);
      onOfficeUpdated?.(res.office);
      setResetConfirmOpen(false);
      onToast(
        "success",
        t(
          "تمت استعادة النصوص الافتراضية الرسمية لشاشة الترحيب وتسجيل الدخول",
          "Restored official default Welcome & Login texts"
        )
      );
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError
          ? err.message
          : t("تعذر استعادة النصوص الافتراضية", "Failed to restore defaults")
      );
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left/Main Form Editor */}
        <form onSubmit={handleSave} className="xl:col-span-7 space-y-5 min-w-0">
          {/* Welcome Screen Texts */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 font-bold text-[#17243A] text-sm">
                <Sparkles className="w-4 h-4 text-[#D69A36] shrink-0" />
                <span>{t("نصوص شاشة الترحيب الرئيسية", "Welcome Screen Content")}</span>
              </div>
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-md bg-amber-50 text-[#9A6816] border border-[#D69A36]/30">
                {t("حصري لمالك ومدير المكتب", "Owner & Manager Only")}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label={t("العنوان الترحيبي الأول", "Primary Welcome Heading")} required>
                <input
                  type="text"
                  required
                  maxLength={140}
                  className={INPUT_CLS}
                  value={form.welcomeHeadingPrimary}
                  onChange={(e) => setForm({ ...form, welcomeHeadingPrimary: e.target.value })}
                />
              </Field>
              <Field label={t("العنوان الذهبي البارز (اسم المكتب/المنصة)", "Accent Gold Heading")} required>
                <input
                  type="text"
                  required
                  maxLength={140}
                  className={INPUT_CLS}
                  value={form.welcomeHeadingAccent}
                  onChange={(e) => setForm({ ...form, welcomeHeadingAccent: e.target.value })}
                />
              </Field>
            </div>

            <Field label={t("الوصف التعريفي أسفل العنوان", "Welcome Subtitle / Description")} required>
              <textarea
                rows={3}
                required
                maxLength={520}
                className={INPUT_CLS}
                value={form.welcomeSubtitle}
                onChange={(e) => setForm({ ...form, welcomeSubtitle: e.target.value })}
              />
            </Field>

            <Field label={t("نص زر الدخول إلى النظام", "Welcome CTA Button Label")} required>
              <input
                type="text"
                required
                maxLength={80}
                className={INPUT_CLS}
                value={form.welcomeCtaLabel}
                onChange={(e) => setForm({ ...form, welcomeCtaLabel: e.target.value })}
              />
            </Field>
          </section>

          {/* 4 Editable Welcome Feature Cards */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2 font-bold text-[#17243A] text-sm pb-3 border-b border-slate-100">
              <ClipboardList className="w-4 h-4 text-[#167D83] shrink-0" />
              <span>{t("بطاقات المزايا الأربع في شاشة الترحيب", "4 Welcome Feature Cards")}</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {form.welcomeCards.map((card, idx) => {
                const SelectedIcon = resolveBrandingIcon(card.icon);
                return (
                  <div
                    key={card.id || idx}
                    className="border border-slate-200/90 rounded-xl p-4 bg-slate-50/50 space-y-3 min-w-0"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-[#17243A]">
                        <span className="w-6 h-6 rounded-lg bg-[#17243A] text-[#D69A36] flex items-center justify-center shrink-0">
                          <SelectedIcon className="w-3.5 h-3.5" />
                        </span>
                        <span>
                          {t(`البطاقة رقم ${idx + 1}`, `Feature Card #${idx + 1}`)}
                        </span>
                      </div>
                      <select
                        value={card.icon}
                        onChange={(e) =>
                          updateCard(idx, { icon: e.target.value as BrandingCardIconKey })
                        }
                        aria-label={t(`أيقونة البطاقة ${idx + 1}`, `Card ${idx + 1} Icon`)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-[#17243A] focus:border-[#167D83] focus:outline-none cursor-pointer"
                      >
                        {BRANDING_ICON_OPTIONS.map((opt) => (
                          <option key={opt.key} value={opt.key}>
                            {lang === "ar" ? opt.labelAr : opt.labelEn}
                          </option>
                        ))}
                      </select>
                    </div>

                    <Field label={t("عنوان البطاقة", "Card Title")} required>
                      <input
                        type="text"
                        required
                        maxLength={120}
                        className={INPUT_CLS}
                        value={card.title}
                        onChange={(e) => updateCard(idx, { title: e.target.value })}
                      />
                    </Field>

                    <Field label={t("وصف البطاقة", "Card Description")} required>
                      <textarea
                        rows={2}
                        required
                        maxLength={280}
                        className={INPUT_CLS}
                        value={card.description}
                        onChange={(e) => updateCard(idx, { description: e.target.value })}
                      />
                    </Field>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Login Screen Texts */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2 font-bold text-[#17243A] text-sm pb-3 border-b border-slate-100">
              <LogIn className="w-4 h-4 text-[#167D83] shrink-0" />
              <span>{t("نصوص شاشة تسجيل الدخول", "Login Screen Texts")}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label={t("عنوان نافذة تسجيل الدخول", "Login Title")} required>
                <input
                  type="text"
                  required
                  maxLength={120}
                  className={INPUT_CLS}
                  value={form.loginTitle}
                  onChange={(e) => setForm({ ...form, loginTitle: e.target.value })}
                />
              </Field>
              <Field label={t("نص زر الدخول", "Login Button Label")} required>
                <input
                  type="text"
                  required
                  maxLength={80}
                  className={INPUT_CLS}
                  value={form.loginButtonLabel}
                  onChange={(e) => setForm({ ...form, loginButtonLabel: e.target.value })}
                />
              </Field>
            </div>

            <Field label={t("النص التوضيحي أسفل العنوان", "Login Subtitle")} required>
              <input
                type="text"
                required
                maxLength={260}
                className={INPUT_CLS}
                value={form.loginSubtitle}
                onChange={(e) => setForm({ ...form, loginSubtitle: e.target.value })}
              />
            </Field>

            <Field label={t("ملاحظة الأمان والحوكمة", "Security & Governance Note")} required>
              <input
                type="text"
                required
                maxLength={240}
                className={INPUT_CLS}
                value={form.loginSecurityNote}
                onChange={(e) => setForm({ ...form, loginSecurityNote: e.target.value })}
              />
            </Field>
          </section>

          {/* Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] text-slate-500">
              {form.updatedAt ? (
                <span>
                  {t("آخر تعديل:", "Last updated:")}{" "}
                  <strong className="text-[#17243A]">{form.updatedByName || "—"}</strong> ·{" "}
                  <span className="tabular-nums">{formatDateTime(form.updatedAt, lang)}</span>
                </span>
              ) : (
                <span>{t("يتم عرض النصوص الافتراضية الرسمية حالياً", "Currently using official default texts")}</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setResetConfirmOpen(true)}
                className={BTN_SECONDARY}
              >
                <RotateCcw className="w-4 h-4" />
                <span>{t("استعادة النصوص الافتراضية", "Reset to Defaults")}</span>
              </button>
              <button type="submit" disabled={saving} className={BTN_TEAL}>
                <Save className="w-4 h-4" />
                <span>
                  {saving ? t("جارٍ الحفظ...", "Saving...") : t("حفظ التعديلات", "Save Changes")}
                </span>
              </button>
            </div>
          </div>
        </form>

        {/* Sticky Live Mini Preview */}
        <aside className="xl:col-span-5 xl:sticky xl:top-20 space-y-3 min-w-0">
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3.5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-[#17243A] text-sm">
                <Eye className="w-4 h-4 text-[#167D83]" />
                <span>{t("معاينة حية فورية", "Live Mini Preview")}</span>
              </div>
              <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
                <button
                  type="button"
                  onClick={() => setPreviewMode("welcome")}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    previewMode === "welcome"
                      ? "bg-[#17243A] text-white"
                      : "text-slate-600 hover:text-[#17243A]"
                  }`}
                >
                  {t("شاشة الترحيب", "Welcome")}
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode("login")}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    previewMode === "login"
                      ? "bg-[#17243A] text-white"
                      : "text-slate-600 hover:text-[#17243A]"
                  }`}
                >
                  {t("تسجيل الدخول", "Login")}
                </button>
              </div>
            </div>

            {previewMode === "welcome" ? (
              <div className="rounded-xl bg-[#0F2033] text-white p-5 space-y-4 border border-slate-700/40 force-light-surface">
                <div className="text-center space-y-2">
                  <img
                    src="/brand/wasit/wasit-logo-dark.png"
                    alt={form.welcomeHeadingAccent}
                    className="h-12 w-auto object-contain mx-auto"
                  />
                  <div className="w-12 h-0.5 bg-[#D69A36] mx-auto" />
                  <div className="text-sm font-bold leading-snug">
                    {form.welcomeHeadingPrimary}
                    <span className="block text-[#D69A36] mt-0.5">{form.welcomeHeadingAccent}</span>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed line-clamp-3">
                    {form.welcomeSubtitle}
                  </p>
                  <div className="pt-1">
                    <span className="inline-flex items-center gap-1.5 bg-[#167D83] text-white text-[11px] font-bold px-4 py-1.5 rounded-lg">
                      {form.welcomeCtaLabel}
                    </span>
                  </div>
                </div>

                <div className="pt-3 border-t border-white/10 grid grid-cols-2 gap-2">
                  {form.welcomeCards.map((c, idx) => {
                    const Icon = resolveBrandingIcon(c.icon);
                    return (
                      <div
                        key={c.id || idx}
                        className="rounded-lg border border-white/10 bg-white/[0.04] p-2.5 space-y-1 min-w-0"
                      >
                        <Icon className="w-3.5 h-3.5 text-[#D69A36]" />
                        <div className="text-[11px] font-bold text-white leading-snug line-clamp-1">
                          {c.title}
                        </div>
                        <div className="text-[10px] text-slate-300 leading-relaxed line-clamp-2">
                          {c.description}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-[#F2F5F8] p-4 border border-slate-200 force-light-surface">
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 shadow-xs">
                  <div className="flex justify-center pb-3 border-b border-slate-100">
                    <img
                      src="/brand/wasit/wasit-logo-light.png"
                      alt={form.welcomeHeadingAccent}
                      className="h-10 w-auto object-contain"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#167D83] shrink-0" />
                    <div className="text-sm font-bold text-[#17243A] leading-snug">
                      {form.loginTitle}
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    {form.loginSubtitle}
                  </p>
                  <div className="space-y-2 opacity-70 pointer-events-none">
                    <div className="h-8 rounded-lg border border-slate-200 bg-slate-50" />
                    <div className="h-8 rounded-lg border border-slate-200 bg-slate-50" />
                  </div>
                  <div className={`${BTN_PRIMARY} w-full py-2 text-xs pointer-events-none`}>
                    {form.loginButtonLabel}
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] text-[#167D83] bg-[#F0F8F8] border border-[#167D83]/20 rounded-lg px-2.5 py-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    <span className="leading-snug">{form.loginSecurityNote}</span>
                  </div>
                </div>
              </div>
            )}

            <p className="text-[11px] text-slate-500 leading-relaxed">
              {t(
                "أي تعديل يتم حفظه هنا ينعكس فوراً على شاشة الترحيب وشاشة تسجيل الدخول لجميع المستخدمين وعلى جميع الأجهزة.",
                "Saved edits immediately apply to both the Welcome Screen and Login Screen across all devices."
              )}
            </p>
          </div>
        </aside>
      </div>

      <ConfirmDialog
        open={resetConfirmOpen}
        onClose={() => !resetting && setResetConfirmOpen(false)}
        onConfirm={handleReset}
        tone="warn"
        title={t("استعادة النصوص الافتراضية", "Restore Default Texts")}
        message={t(
          "سيتم استرجاع جميع نصوص شاشة الترحيب وبطاقاتها الأربع ونصوص شاشة تسجيل الدخول إلى القيم الافتراضية الرسمية لوسيط التعاون.",
          "All Welcome headings, 4 feature cards, and Login screen texts will be restored to the official WASIT defaults."
        )}
        confirmLabel={t("استعادة الافتراضي", "Restore Defaults")}
        loading={resetting}
      />
    </div>
  );
};
