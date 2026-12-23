import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Mail, MessageCircle, Save, ShieldCheck, AlertTriangle } from "lucide-react";
import { apiRequest, ApiError } from "../../lib/api.ts";
import { useI18n } from "../../i18n.tsx";
import type { AuthOtpChannel, OfficeProfile, OfficeSecurityOtpSettings } from "../../shared/types.ts";
import { BTN_PRIMARY, Field, INPUT_CLS, InlineAlert } from "../ui.tsx";

interface GatewayCapabilitiesResponse {
  emailResendConfigured: boolean;
  emailWebhookConfigured: boolean;
  emailConfigured: boolean;
  whatsappGatewayConfigured: boolean;
  whatsappBaileysConnected: boolean;
  whatsappConfigured: boolean;
}

interface SecurityOtpApiResponse {
  settings: OfficeSecurityOtpSettings;
  capabilities: GatewayCapabilitiesResponse;
  ownerEmailMasked: string | null;
  ownerWhatsappMasked: string | null;
}

interface ManagerSecurityOtpCardProps {
  onOfficeUpdated?: (office: OfficeProfile) => void;
  onFeedback?: (message: string, tone: "success" | "error") => void;
}

export function ManagerSecurityOtpCard({
  onOfficeUpdated,
  onFeedback,
}: ManagerSecurityOtpCardProps) {
  const { lang, t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [defaultChannel, setDefaultChannel] = useState<AuthOtpChannel>("EMAIL");
  const [approvedWhatsapp, setApprovedWhatsapp] = useState("");
  const [ttlMinutes, setTtlMinutes] = useState(10);
  const [capabilities, setCapabilities] = useState<GatewayCapabilitiesResponse | null>(null);
  const [ownerEmailMasked, setOwnerEmailMasked] = useState<string | null>(null);
  const [ownerWhatsappMasked, setOwnerWhatsappMasked] = useState<string | null>(null);
  const [updatedMeta, setUpdatedMeta] = useState<{ at: string | null; by: string | null }>({
    at: null,
    by: null,
  });

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<SecurityOtpApiResponse>("/office/security-otp", {
        skipOfflineCache: true,
      });
      setEnabled(Boolean(res.settings.managerOtpEnabled));
      setDefaultChannel(res.settings.defaultChannel === "WHATSAPP" ? "WHATSAPP" : "EMAIL");
      setApprovedWhatsapp(res.settings.approvedWhatsappNumber || "");
      setTtlMinutes(res.settings.otpTtlMinutes || 10);
      setCapabilities(res.capabilities);
      setOwnerEmailMasked(res.ownerEmailMasked);
      setOwnerWhatsappMasked(res.ownerWhatsappMasked);
      setUpdatedMeta({
        at: res.settings.updatedAt || null,
        by: res.settings.updatedByName || null,
      });
    } catch {
      // ignore if user isn't owner/GM
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest<{
        success: boolean;
        settings: OfficeSecurityOtpSettings;
        capabilities: GatewayCapabilitiesResponse;
        office: OfficeProfile;
      }>("/office/security-otp", {
        method: "PATCH",
        body: {
          managerOtpEnabled: enabled,
          defaultChannel,
          approvedWhatsappNumber: approvedWhatsapp.trim() || null,
          otpTtlMinutes: ttlMinutes,
        },
        skipOfflineQueue: true,
      });

      setEnabled(res.settings.managerOtpEnabled);
      setDefaultChannel(res.settings.defaultChannel);
      setApprovedWhatsapp(res.settings.approvedWhatsappNumber || "");
      setTtlMinutes(res.settings.otpTtlMinutes);
      setCapabilities(res.capabilities);
      setUpdatedMeta({
        at: res.settings.updatedAt || null,
        by: res.settings.updatedByName || null,
      });
      onOfficeUpdated?.(res.office);
      onFeedback?.(
        t(
          "تم حفظ إعدادات رمز التحقق الثنائي (OTP) لدخول المدير والمالك بنجاح.",
          "Manager/Owner 2FA OTP settings saved successfully."
        ),
        "success"
      );
    } catch (err) {
      onFeedback?.(
        err instanceof ApiError ? err.message : t("تعذر حفظ إعدادات التحقق الثنائي", "Could not save 2FA OTP settings"),
        "error"
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading && !capabilities) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="text-xs text-slate-500">
          {t("جارٍ تحميل إعدادات التحقق الثنائي (2FA / OTP)...", "Loading Manager 2FA OTP settings...")}
        </div>
      </section>
    );
  }

  const noGatewayConfigured =
    capabilities && !capabilities.emailConfigured && !capabilities.whatsappConfigured;

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2 font-bold text-[#0F2933]">
            <ShieldCheck className="w-4 h-4 text-[#0F766E] shrink-0" />
            <span>
              {t(
                "التحقق الثنائي عند تسجيل دخول المالك والمدير (2FA / OTP)",
                "Manager & Owner Login 2FA Verification (OTP)"
              )}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
            {t(
              "عند التفعيل، يُطلب رمز تحقق من 6 أرقام عبر البريد الإلكتروني أو واتساب بعد إدخال كلمة المرور لحساب مالك المكتب والمدير العام.",
              "When enabled, Owner and General Manager accounts must enter a 6-digit OTP via Email or WhatsApp after password sign-in."
            )}
          </p>
        </div>

        <label className="inline-flex items-center gap-2.5 cursor-pointer select-none bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="w-4 h-4 accent-[#0F766E] cursor-pointer"
          />
          <span className="text-xs font-bold text-[#0F2933]">
            {enabled ? t("مفعّل", "Enabled") : t("معطّل", "Disabled")}
          </span>
        </label>
      </div>

      {enabled && noGatewayConfigured && (
        <InlineAlert tone="warn">
          <div className="flex items-start gap-2 text-xs">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {t(
                "تنبيه: لم يتم ضبط مزود البريد (RESEND_API_KEY / EMAIL_FROM) أو بوابة واتساب (WHATSAPP_API_URL / WHATSAPP_API_TOKEN) بعد. يرجى ضبط أحدهما في متغيرات البيئة قبل تفعيل 2FA حتى لا يتعذر استلام الرمز.",
                "Warning: Neither Email (RESEND_API_KEY / EMAIL_FROM) nor WhatsApp gateway (WHATSAPP_API_URL / WHATSAPP_API_TOKEN) is configured yet. Configure at least one before enabling 2FA."
              )}
            </span>
          </div>
        </InlineAlert>
      )}

      <form onSubmit={handleSave} className="space-y-4">
        {/* Default Delivery Channel Selector */}
        <div className="space-y-2">
          <div className="text-xs font-bold text-[#0F2933]">
            {t("قناة الإرسال الافتراضية لرمز التحقق", "Default OTP Delivery Channel")}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setDefaultChannel("EMAIL")}
              className={`flex items-start gap-3 p-3.5 rounded-xl border text-start transition-all cursor-pointer ${
                defaultChannel === "EMAIL"
                  ? "border-[#0F766E] bg-[#F0F8F8] ring-2 ring-[#0F766E]/15"
                  : "border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Mail
                className={`w-4 h-4 mt-0.5 shrink-0 ${
                  defaultChannel === "EMAIL" ? "text-[#0F766E]" : "text-slate-400"
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#0F2933]">
                    {t("البريد الإلكتروني (Resend)", "Email (Resend)")}
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                      capabilities?.emailConfigured
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {capabilities?.emailConfigured ? t("جاهز", "Ready") : t("غير مهيأ", "Unconfigured")}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 mt-1" dir="ltr">
                  {ownerEmailMasked || t("بريد الحساب المسجل", "Registered account email")}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setDefaultChannel("WHATSAPP")}
              className={`flex items-start gap-3 p-3.5 rounded-xl border text-start transition-all cursor-pointer ${
                defaultChannel === "WHATSAPP"
                  ? "border-[#0F766E] bg-[#F0F8F8] ring-2 ring-[#0F766E]/15"
                  : "border-slate-200 hover:bg-slate-50"
              }`}
            >
              <MessageCircle
                className={`w-4 h-4 mt-0.5 shrink-0 ${
                  defaultChannel === "WHATSAPP" ? "text-[#0F766E]" : "text-slate-400"
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#0F2933]">
                    {t("واتساب", "WhatsApp")}
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                      capabilities?.whatsappConfigured
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {capabilities?.whatsappConfigured ? t("جاهز", "Ready") : t("غير مضبوط", "Unconfigured")}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 mt-1" dir="ltr">
                  {ownerWhatsappMasked || t("WHATSAPP_API_URL أو جلسة متصلة", "WHATSAPP_API_URL or connected session")}
                </div>
              </div>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field
            label={t("رقم واتساب المعتمد للمدير/المالك", "Approved Manager WhatsApp Number")}
          >
            <input
              type="text"
              dir="ltr"
              value={approvedWhatsapp}
              onChange={(e) => setApprovedWhatsapp(e.target.value)}
              className={INPUT_CLS}
              placeholder="+9665xxxxxxxx / 05xxxxxxxx"
            />
          </Field>

          <Field label={t("مدة صلاحية الرمز (دقائق)", "OTP Code Validity (Minutes)")}>
            <div className="grid grid-cols-3 gap-2">
              {[5, 7, 10].map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => setTtlMinutes(mins)}
                  className={`py-2 px-3 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                    ttlMinutes === mins
                      ? "bg-[#0F766E] text-white border-[#0F766E]"
                      : "bg-white text-[#0F2933] border-slate-200 hover:border-[#0F766E]"
                  }`}
                >
                  {lang === "ar" ? `${mins} دقائق` : `${mins} min`}
                </button>
              ))}
            </div>
          </Field>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            {updatedMeta.at && (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>
                  {t(
                    `آخر تحديث بواسطة ${updatedMeta.by || "الإدارة"}`,
                    `Last updated by ${updatedMeta.by || "Management"}`
                  )}
                </span>
              </>
            )}
          </div>

          <button type="submit" disabled={saving} className={BTN_PRIMARY}>
            <Save className="w-4 h-4" />
            <span>{saving ? t("جارٍ الحفظ...", "Saving...") : t("حفظ إعدادات التحقق الثنائي", "Save 2FA Settings")}</span>
          </button>
        </div>
      </form>
    </section>
  );
}
