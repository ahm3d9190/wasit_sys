import type { Request } from "express";
import {
  DEFAULT_OFFICE_SECURITY_OTP_SETTINGS,
  type AuthCapabilitiesSummary,
  type AuthOtpChannel,
  type AuthOtpChannelStatus,
  type OfficeSecurityOtpSettings,
} from "../../src/shared/types.ts";
import { validateSafeOutboundHttpUrl } from "../core/security/serverHardening.ts";
import { isProductionRuntime, normalizeToE164 } from "../security.ts";
import { getStore, type DatabaseState, type InternalUser } from "../store.ts";

export interface ChannelDispatchResult {
  delivered: boolean;
  status: "SENT" | "UNCONFIGURED" | "FAILED";
  channel: AuthOtpChannel;
  maskedTarget: string | null;
  detailAr: string;
  detailEn: string;
}

function escapeHtml(raw: string): string {
  return String(raw || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function isValidEmailAddress(email: string | null | undefined): boolean {
  if (!email) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function maskEmailAddress(email: string | null | undefined): string | null {
  if (!email || !isValidEmailAddress(email)) return null;
  const clean = email.trim();
  const [local, domain] = clean.split("@");
  if (!local || !domain) return null;
  const visibleStart = local.slice(0, Math.min(2, local.length));
  const maskedLocal = local.length <= 2 ? `${local[0]}*` : `${visibleStart}${"*".repeat(Math.min(5, Math.max(2, local.length - 2)))}`;
  return `${maskedLocal}@${domain}`;
}

export function maskPhoneNumber(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const normalized = normalizeToE164(phone) || phone.trim();
  if (normalized.length < 6) return null;
  return `${normalized.slice(0, Math.min(5, normalized.length - 4))}****${normalized.slice(-4)}`;
}

export function getOfficeSecurityOtpSettings(store: DatabaseState = getStore()): OfficeSecurityOtpSettings {
  const raw = store.office?.settings?.securityOtp;
  const ttl = Number(raw?.otpTtlMinutes ?? DEFAULT_OFFICE_SECURITY_OTP_SETTINGS.otpTtlMinutes);
  const clampedTtl = Number.isFinite(ttl) ? Math.max(5, Math.min(10, Math.round(ttl))) : 10;
  return {
    managerOtpEnabled: Boolean(raw?.managerOtpEnabled),
    defaultChannel: raw?.defaultChannel === "WHATSAPP" ? "WHATSAPP" : "EMAIL",
    approvedWhatsappNumber: raw?.approvedWhatsappNumber?.trim() || null,
    otpTtlMinutes: clampedTtl,
    updatedAt: raw?.updatedAt || null,
    updatedByName: raw?.updatedByName || null,
  };
}

export function getGatewayCapabilities(store: DatabaseState = getStore()): {
  emailResendConfigured: boolean;
  emailWebhookConfigured: boolean;
  emailConfigured: boolean;
  whatsappGatewayConfigured: boolean;
  whatsappBaileysConnected: boolean;
  whatsappConfigured: boolean;
} {
  const resendKey = (process.env.RESEND_API_KEY || "").trim();
  const emailFrom = (process.env.EMAIL_FROM || "").trim();
  const emailWebhook = (
    process.env.AUTH_EMAIL_WEBHOOK_URL ||
    process.env.DAILY_REPORT_EMAIL_WEBHOOK_URL ||
    ""
  ).trim();
  const emailResendConfigured = Boolean(resendKey && emailFrom);
  const emailWebhookConfigured = Boolean(emailWebhook);
  const emailConfigured = emailResendConfigured || emailWebhookConfigured;

  const waApiUrl = (process.env.WHATSAPP_API_URL || "").trim();
  const waWebhookUrl = (process.env.WHATSAPP_WEBHOOK_URL || "").trim();
  const whatsappGatewayConfigured = Boolean(waApiUrl || waWebhookUrl);
  const whatsappBaileysConnected = Boolean(
    (store.whatsappAccounts || []).some((a) => a.status === "CONNECTED")
  );
  const whatsappConfigured = whatsappGatewayConfigured || whatsappBaileysConnected;

  return {
    emailResendConfigured,
    emailWebhookConfigured,
    emailConfigured,
    whatsappGatewayConfigured,
    whatsappBaileysConnected,
    whatsappConfigured,
  };
}

export function buildAuthCapabilitiesSummary(store: DatabaseState = getStore()): AuthCapabilitiesSummary {
  const caps = getGatewayCapabilities(store);
  const otpCfg = getOfficeSecurityOtpSettings(store);
  return {
    emailConfigured: caps.emailConfigured,
    whatsappConfigured: caps.whatsappConfigured,
    managerOtpEnabled: otpCfg.managerOtpEnabled,
    defaultOtpChannel: otpCfg.defaultChannel,
  };
}

export function resolveUserEmailTarget(user: InternalUser, store: DatabaseState = getStore()): string | null {
  if (isValidEmailAddress(user.email)) return user.email.trim().toLowerCase();
  if (user.id === store.office?.ownerId && isValidEmailAddress(store.office?.email)) {
    return store.office.email!.trim().toLowerCase();
  }
  return null;
}

export function resolveUserWhatsappTarget(
  user: InternalUser,
  store: DatabaseState = getStore(),
  useOfficeApprovedFallback = true
): string | null {
  const secCfg = getOfficeSecurityOtpSettings(store);
  const candidates: Array<string | null | undefined> = [];
  if (useOfficeApprovedFallback && (user.id === store.office?.ownerId || isGeneralManagerUser(user, store))) {
    candidates.push(secCfg.approvedWhatsappNumber);
  }
  candidates.push(user.phone);
  if (useOfficeApprovedFallback && user.id === store.office?.ownerId) {
    candidates.push(store.office?.phone);
  }
  for (const raw of candidates) {
    if (!raw) continue;
    const e164 = normalizeToE164(raw);
    if (e164) return e164;
  }
  return null;
}

export function isGeneralManagerUser(user: InternalUser, store: DatabaseState = getStore()): boolean {
  const gmRoleIds = new Set(
    (store.roles || [])
      .filter((r) => r.name === "General Manager" || r.name === "المدير العام" || r.name === "مدير المكتب")
      .map((r) => r.id)
  );
  return (user.roleIds || []).some((rid) => gmRoleIds.has(rid));
}

export function isManagerOrOwnerUser(user: InternalUser, store: DatabaseState = getStore()): boolean {
  if (!user || user.deletedAt) return false;
  if (store.office?.ownerId && user.id === store.office.ownerId) return true;
  return isGeneralManagerUser(user, store);
}

export function buildUserLoginOtpChannelStatuses(
  user: InternalUser,
  store: DatabaseState = getStore()
): AuthOtpChannelStatus[] {
  const caps = getGatewayCapabilities(store);
  const targetEmail = resolveUserEmailTarget(user, store);
  const targetWhatsapp = resolveUserWhatsappTarget(user, store, true);

  return [
    {
      channel: "EMAIL",
      configured: caps.emailConfigured && Boolean(targetEmail),
      maskedTarget: maskEmailAddress(targetEmail),
      noteAr: !targetEmail
        ? "لا يوجد بريد إلكتروني صالح مسجل لهذا الحساب"
        : !caps.emailConfigured
          ? "خدمة البريد (RESEND_API_KEY / EMAIL_FROM) غير مهيأة في متغيرات البيئة"
          : "جاهز للإرسال الفوري عبر البريد الإلكتروني",
      noteEn: !targetEmail
        ? "No valid email address is registered for this account"
        : !caps.emailConfigured
          ? "Email provider (RESEND_API_KEY / EMAIL_FROM) is not configured"
          : "Ready for instant email delivery",
    },
    {
      channel: "WHATSAPP",
      configured: caps.whatsappConfigured && Boolean(targetWhatsapp),
      maskedTarget: maskPhoneNumber(targetWhatsapp),
      noteAr: !targetWhatsapp
        ? "لم يتم تحديد رقم واتساب معتمد للمدير في إعدادات الأمان"
        : !caps.whatsappConfigured
          ? "بوابة واتساب (WHATSAPP_API_URL / WHATSAPP_API_TOKEN أو جلسة واتساب المتصلة) غير مضبوطة بعد"
          : "جاهز للإرسال عبر واتساب",
      noteEn: !targetWhatsapp
        ? "No approved manager WhatsApp number is configured"
        : !caps.whatsappConfigured
          ? "WhatsApp gateway (WHATSAPP_API_URL / WHATSAPP_API_TOKEN or connected session) is not configured yet"
          : "Ready for WhatsApp delivery",
    },
  ];
}

export function resolveSafeAppOrigin(req: Request): string {
  const configured = (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  if (configured) {
    try {
      const u = new URL(configured);
      if (u.protocol === "https:" || u.protocol === "http:") {
        return u.origin;
      }
    } catch {
      // ignore invalid env APP_URL
    }
  }

  const rawHost = ((req.headers["x-forwarded-host"] as string) || req.get("host") || "")
    .split(",")[0]
    .trim();
  const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : "localhost:3000";
  const rawProto = ((req.headers["x-forwarded-proto"] as string) || req.protocol || "https")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const safeProto = rawProto === "http" ? "http" : "https";
  return `${safeProto}://${safeHost}`;
}

async function dispatchEmailRaw(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  metadata?: Record<string, unknown>;
}): Promise<{ ok: boolean; status: "SENT" | "UNCONFIGURED" | "FAILED"; detailAr: string; detailEn: string }> {
  const resendKey = (process.env.RESEND_API_KEY || "").trim();
  const emailFrom = (process.env.EMAIL_FROM || "").trim();
  const webhookUrl = (
    process.env.AUTH_EMAIL_WEBHOOK_URL ||
    process.env.DAILY_REPORT_EMAIL_WEBHOOK_URL ||
    ""
  ).trim();

  if (resendKey && emailFrom) {
    try {
      const resp = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: emailFrom,
          to: [params.to],
          subject: params.subject,
          html: params.html,
          text: params.text,
        }),
      });
      if (!resp.ok) {
        const errBody = await resp.text().catch(() => "");
        throw new Error(`HTTP ${resp.status}: ${errBody.slice(0, 120)}`);
      }
      return {
        ok: true,
        status: "SENT",
        detailAr: "تم إرسال الرسالة عبر البريد الإلكتروني (Resend)",
        detailEn: "Sent via Email (Resend)",
      };
    } catch (err) {
      return {
        ok: false,
        status: "FAILED",
        detailAr: err instanceof Error ? `تعذر إرسال البريد الإلكتروني (${err.message.slice(0, 80)})` : "تعذر إرسال البريد الإلكتروني",
        detailEn: err instanceof Error ? `Email delivery failed (${err.message.slice(0, 80)})` : "Email delivery failed",
      };
    }
  }

  if (webhookUrl) {
    try {
      const safeUrl = validateSafeOutboundHttpUrl(webhookUrl, {
        allowHttpLocalhost: !isProductionRuntime(),
        label: "Auth Email Webhook",
      }).toString();
      const resp = await fetch(safeUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: params.to,
          subject: params.subject,
          html: params.html,
          text: params.text,
          ...(params.metadata || {}),
        }),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return {
        ok: true,
        status: "SENT",
        detailAr: "تم إرسال الرسالة عبر بوابة البريد الإلكتروني",
        detailEn: "Sent via Email Webhook",
      };
    } catch (err) {
      return {
        ok: false,
        status: "FAILED",
        detailAr: err instanceof Error ? `فشل إرسال البريد عبر البوابة (${err.message.slice(0, 80)})` : "فشل إرسال البريد",
        detailEn: err instanceof Error ? `Email webhook failed (${err.message.slice(0, 80)})` : "Email webhook failed",
      };
    }
  }

  return {
    ok: false,
    status: "UNCONFIGURED",
    detailAr: "مزود البريد الإلكتروني غير مهيأ بعد (RESEND_API_KEY / EMAIL_FROM)",
    detailEn: "Email provider is not configured yet (RESEND_API_KEY / EMAIL_FROM)",
  };
}

async function dispatchWhatsAppRaw(params: {
  phoneE164: string;
  text: string;
  code?: string;
  magicLinkUrl?: string;
  purpose: "LOGIN_2FA" | "PASSWORD_RESET";
  idempotencyKey: string;
}): Promise<{ ok: boolean; status: "SENT" | "UNCONFIGURED" | "FAILED"; detailAr: string; detailEn: string }> {
  const apiUrl = (process.env.WHATSAPP_API_URL || "").trim();
  const apiToken = (process.env.WHATSAPP_API_TOKEN || "").trim();
  const webhookUrl = (process.env.WHATSAPP_WEBHOOK_URL || "").trim();
  const webhookSecret = (process.env.WHATSAPP_WEBHOOK_SECRET || "").trim();

  const endpointUrl = apiUrl || webhookUrl;
  const bearerToken = apiUrl ? apiToken : webhookSecret || apiToken;

  if (endpointUrl) {
    try {
      const safeUrl = validateSafeOutboundHttpUrl(endpointUrl, {
        allowHttpLocalhost: !isProductionRuntime(),
        label: "WhatsApp OTP Gateway",
      }).toString();

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (bearerToken) {
        headers.Authorization = `Bearer ${bearerToken}`;
      }

      const resp = await fetch(safeUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          to: params.phoneE164,
          phone: params.phoneE164,
          message: params.text,
          text: params.text,
          purpose: params.purpose,
          code: params.code || undefined,
          magicLink: params.magicLinkUrl || undefined,
        }),
      });
      if (!resp.ok) {
        const errBody = await resp.text().catch(() => "");
        throw new Error(`HTTP ${resp.status}: ${errBody.slice(0, 120)}`);
      }
      return {
        ok: true,
        status: "SENT",
        detailAr: "تم إرسال الرسالة عبر بوابة واتساب المعتمدة",
        detailEn: "Sent via WhatsApp API gateway",
      };
    } catch (err) {
      return {
        ok: false,
        status: "FAILED",
        detailAr: err instanceof Error ? `تعذر الإرسال عبر بوابة واتساب (${err.message.slice(0, 80)})` : "تعذر الإرسال عبر بوابة واتساب",
        detailEn: err instanceof Error ? `WhatsApp gateway failed (${err.message.slice(0, 80)})` : "WhatsApp gateway failed",
      };
    }
  }

  // Fallback to connected in-app Baileys WhatsApp session if present
  const store = getStore();
  const connectedAcc = (store.whatsappAccounts || []).find((a) => a.status === "CONNECTED");
  if (connectedAcc) {
    try {
      const { sendWhatsAppMessage } = await import("../whatsapp/whatsappManager.ts");
      await sendWhatsAppMessage({
        accountId: connectedAcc.id,
        phone: params.phoneE164,
        text: params.text,
        senderName: store.office?.nameAr || "نظام إسناد / وسيط",
        idempotencyKey: params.idempotencyKey,
        enforceQuietHours: false,
        initiatingEvent: params.purpose === "LOGIN_2FA" ? "AUTH_LOGIN_OTP" : "AUTH_PASSWORD_RECOVERY",
      });
      return {
        ok: true,
        status: "SENT",
        detailAr: "تم الإرسال عبر جلسة واتساب المتصلة بالنظام",
        detailEn: "Sent via connected WhatsApp session",
      };
    } catch (err) {
      return {
        ok: false,
        status: "FAILED",
        detailAr: err instanceof Error ? `تعذر الإرسال عبر جلسة واتساب (${err.message.slice(0, 80)})` : "تعذر الإرسال عبر واتساب",
        detailEn: err instanceof Error ? `WhatsApp delivery failed (${err.message.slice(0, 80)})` : "WhatsApp delivery failed",
      };
    }
  }

  return {
    ok: false,
    status: "UNCONFIGURED",
    detailAr:
      "بوابة واتساب غير مضبوطة بعد (WHATSAPP_API_URL / WHATSAPP_API_TOKEN أو ربط جلسة واتساب). يمكنك التحويل مؤقتاً لقناة البريد الإلكتروني.",
    detailEn:
      "WhatsApp gateway is not configured yet (WHATSAPP_API_URL / WHATSAPP_API_TOKEN or connected WhatsApp session). Please switch to Email.",
  };
}

export async function dispatchManagerLoginOtp(params: {
  user: InternalUser;
  channel: AuthOtpChannel;
  code: string;
  ttlMinutes: number;
  challengeId: string;
}): Promise<ChannelDispatchResult> {
  const store = getStore();
  const officeNameAr = store.office?.nameAr || "وسيط التعاون للاستقدام";
  const officeNameEn = store.office?.nameEn || "WASIT Recruitment";

  if (params.channel === "EMAIL") {
    const email = resolveUserEmailTarget(params.user, store);
    if (!email) {
      return {
        delivered: false,
        status: "UNCONFIGURED",
        channel: "EMAIL",
        maskedTarget: null,
        detailAr: "لا يوجد بريد إلكتروني صالح لهذا الحساب",
        detailEn: "No valid email address is registered for this account",
      };
    }

    const html = `
      <div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;background:#f8fafc;padding:24px;color:#0f2933;">
        <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
          <div style="background:#0f2933;color:#ffffff;padding:18px 22px;border-bottom:4px solid #c9a227;">
            <div style="font-size:17px;font-weight:700;">${escapeHtml(officeNameAr)}</div>
            <div style="font-size:12px;color:#cbd5e1;margin-top:3px;">رمز التحقق الثنائي لتسجيل الدخول · 2FA Verification</div>
          </div>
          <div style="padding:22px;">
            <p style="margin:0 0 12px;font-size:14px;">مرحباً <strong>${escapeHtml(params.user.fullName)}</strong>،</p>
            <p style="margin:0 0 16px;font-size:13px;color:#475569;line-height:1.7;">
              استخدم رمز التحقق التالي لإتمام تسجيل دخولك إلى نظام <strong>${escapeHtml(officeNameAr)}</strong>:
            </p>
            <div style="background:#f0fdfa;border:1px solid #99f6e4;border-radius:12px;padding:16px;text-align:center;margin-bottom:16px;">
              <div style="font-family:monospace;font-size:30px;font-weight:800;letter-spacing:8px;color:#0f766e;" dir="ltr">${escapeHtml(params.code)}</div>
            </div>
            <p style="margin:0;font-size:12px;color:#64748b;line-height:1.6;">
              • هذا الرمز صالح لمدة <strong>${params.ttlMinutes} دقائق</strong> ولمرة واحدة فقط.<br/>
              • إذا لم تقم بطلب تسجيل الدخول، يرجى تجاهل هذه الرسالة وتغيير كلمة مرورك فوراً.<br/>
              <span dir="ltr" style="display:inline-block;margin-top:6px;color:#94a3b8;">${escapeHtml(officeNameEn)} — Valid for ${params.ttlMinutes} min</span>
            </p>
          </div>
        </div>
      </div>
    `;

    const text =
      `${officeNameAr}\n` +
      `رمز التحقق لتسجيل الدخول: ${params.code}\n` +
      `صالح لمدة ${params.ttlMinutes} دقائق ولمرة واحدة فقط.\n` +
      `Login Verification Code: ${params.code} (valid ${params.ttlMinutes}m)`;

    const res = await dispatchEmailRaw({
      to: email,
      subject: `رمز التحقق للدخول (${params.code}) — ${officeNameAr}`,
      html,
      text,
      metadata: { purpose: "LOGIN_2FA" },
    });

    return {
      delivered: res.ok,
      status: res.status,
      channel: "EMAIL",
      maskedTarget: maskEmailAddress(email),
      detailAr: res.detailAr,
      detailEn: res.detailEn,
    };
  }

  // WHATSAPP
  const phone = resolveUserWhatsappTarget(params.user, store, true);
  if (!phone) {
    return {
      delivered: false,
      status: "UNCONFIGURED",
      channel: "WHATSAPP",
      maskedTarget: null,
      detailAr: "لم يتم ضبط رقم واتساب معتمد للمدير في إعدادات المكتب/الأمان",
      detailEn: "No approved WhatsApp number is configured in Office Security Settings",
    };
  }

  const waText =
    `🔐 *${officeNameAr}*\n` +
    `مرحباً ${params.user.fullName}،\n` +
    `رمز التحقق الثنائي لتسجيل الدخول هو:\n\n` +
    `*${params.code}*\n\n` +
    `⏳ صالح لمدة ${params.ttlMinutes} دقائق ولمرة واحدة فقط.\n` +
    `لا تشارك هذا الرمز مع أي شخص.`;

  const res = await dispatchWhatsAppRaw({
    phoneE164: phone,
    text: waText,
    code: params.code,
    purpose: "LOGIN_2FA",
    idempotencyKey: `auth-2fa:${params.challengeId}:${Date.now()}`,
  });

  return {
    delivered: res.ok,
    status: res.status,
    channel: "WHATSAPP",
    maskedTarget: maskPhoneNumber(phone),
    detailAr: res.detailAr,
    detailEn: res.detailEn,
  };
}

export async function dispatchPasswordRecoveryMessage(params: {
  user: InternalUser;
  channel: AuthOtpChannel;
  code: string;
  magicLinkUrl: string;
  ttlMinutes: number;
  challengeId: string;
}): Promise<ChannelDispatchResult> {
  const store = getStore();
  const officeNameAr = store.office?.nameAr || "وسيط التعاون للاستقدام";
  const officeNameEn = store.office?.nameEn || "WASIT Recruitment";

  if (params.channel === "EMAIL") {
    const email = resolveUserEmailTarget(params.user, store);
    if (!email) {
      return {
        delivered: false,
        status: "UNCONFIGURED",
        channel: "EMAIL",
        maskedTarget: null,
        detailAr: "لا يوجد بريد إلكتروني مسجل لهذا الحساب",
        detailEn: "No valid email is registered for this account",
      };
    }

    const html = `
      <div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;background:#f8fafc;padding:24px;color:#0f2933;">
        <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
          <div style="background:#0f2933;color:#ffffff;padding:18px 22px;border-bottom:4px solid #c9a227;">
            <div style="font-size:17px;font-weight:700;">${escapeHtml(officeNameAr)}</div>
            <div style="font-size:12px;color:#cbd5e1;margin-top:3px;">استعادة كلمة المرور · Password Recovery</div>
          </div>
          <div style="padding:22px;">
            <p style="margin:0 0 12px;font-size:14px;">مرحباً <strong>${escapeHtml(params.user.fullName)}</strong>،</p>
            <p style="margin:0 0 16px;font-size:13px;color:#475569;line-height:1.7;">
              تلقينا طلباً لاستعادة كلمة المرور الخاصة بحسابك. يمكنك استخدام <strong>الرابط المباشر</strong> أدناه لفتح شاشة تعيين كلمة المرور الجديدة فوراً، أو إدخال <strong>رمز التحقق المكون من 6 أرقام</strong>:
            </p>
            <div style="text-align:center;margin:18px 0;">
              <a href="${escapeHtml(params.magicLinkUrl)}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 26px;border-radius:10px;">
                تعيين كلمة المرور الجديدة الآن
              </a>
            </div>
            <div style="background:#f0fdfa;border:1px solid #99f6e4;border-radius:12px;padding:14px;text-align:center;margin:16px 0;">
              <div style="font-size:11px;color:#0f766e;font-weight:700;margin-bottom:6px;">أو استخدم رمز التحقق المكون من 6 أرقام:</div>
              <div style="font-family:monospace;font-size:28px;font-weight:800;letter-spacing:8px;color:#0f2933;" dir="ltr">${escapeHtml(params.code)}</div>
            </div>
            <p style="margin:0;font-size:12px;color:#64748b;line-height:1.6;">
              • الرابط والرمز صالحان لمدة <strong>${params.ttlMinutes} دقائق</strong> ولمرة واحدة فقط.<br/>
              • إذا لم تطلب استعادة كلمة المرور، يمكنك تجاهل هذه الرسالة بأمان.<br/>
              <span dir="ltr" style="display:inline-block;margin-top:6px;color:#94a3b8;">${escapeHtml(officeNameEn)} — Magic Link & OTP valid for ${params.ttlMinutes} min</span>
            </p>
          </div>
        </div>
      </div>
    `;

    const text =
      `${officeNameAr} — استعادة كلمة المرور\n\n` +
      `رابط التعيين المباشر (صالح ${params.ttlMinutes} دقائق):\n${params.magicLinkUrl}\n\n` +
      `أو رمز التحقق (6 أرقام): ${params.code}`;

    const res = await dispatchEmailRaw({
      to: email,
      subject: `استعادة كلمة المرور — ${officeNameAr}`,
      html,
      text,
      metadata: { purpose: "PASSWORD_RESET" },
    });

    return {
      delivered: res.ok,
      status: res.status,
      channel: "EMAIL",
      maskedTarget: maskEmailAddress(email),
      detailAr: res.detailAr,
      detailEn: res.detailEn,
    };
  }

  // WHATSAPP
  const phone = resolveUserWhatsappTarget(params.user, store, true);
  if (!phone) {
    return {
      delivered: false,
      status: "UNCONFIGURED",
      channel: "WHATSAPP",
      maskedTarget: null,
      detailAr: "لا يوجد رقم واتساب مرتبط بهذا الحساب",
      detailEn: "No WhatsApp number is linked to this account",
    };
  }

  const waText =
    `🔑 *استعادة كلمة المرور — ${officeNameAr}*\n` +
    `مرحباً ${params.user.fullName}،\n\n` +
    `1️⃣ اضغط على الرابط المباشر لتعيين كلمة مرور جديدة فوراً:\n` +
    `${params.magicLinkUrl}\n\n` +
    `2️⃣ أو أدخل رمز التحقق التالي:\n` +
    `*${params.code}*\n\n` +
    `⏳ صالح لمدة ${params.ttlMinutes} دقائق ولمرة واحدة فقط.\n` +
    `إذا لم تطلب ذلك، تجاهل هذه الرسالة.`;

  const res = await dispatchWhatsAppRaw({
    phoneE164: phone,
    text: waText,
    code: params.code,
    magicLinkUrl: params.magicLinkUrl,
    purpose: "PASSWORD_RESET",
    idempotencyKey: `auth-reset:${params.challengeId}`,
  });

  return {
    delivered: res.ok,
    status: res.status,
    channel: "WHATSAPP",
    maskedTarget: maskPhoneNumber(phone),
    detailAr: res.detailAr,
    detailEn: res.detailEn,
  };
}
