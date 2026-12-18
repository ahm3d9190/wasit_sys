import type { ExternalProcedure } from "../../src/shared/types.ts";

export async function performMusanedLookup(proc: ExternalProcedure): Promise<{
  status: "verified" | "not_found" | "manual_verification_required";
  summaryAr: string;
}> {
  const queryRef = (proc.visaNumber || proc.musanedContractNo || "").trim();
  if (!queryRef) {
    return {
      status: "not_found",
      summaryAr: "لا يوجد رقم تأشيرة أو عقد مساند مسجل — يرجى إدخاله أو إكمال الاستعلام يدوياً",
    };
  }
  try {
    const resp = await fetch("https://musaned.gov.sa/ar/visa-status-inquiry", {
      method: "GET",
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        Accept: "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(4500),
    });
    const html = await resp.text().catch(() => "");
    if (
      !resp.ok ||
      /captcha|cloudflare|waf|challenge|verify you are human|g-recaptcha|turnstile/i.test(html)
    ) {
      return {
        status: "manual_verification_required",
        summaryAr: "يتطلب موقع مساند التحقق البشري (CAPTCHA/WAF) — استخدم زر «فتح استعلام مساند» ثم أكد الحالة",
      };
    }
    return {
      status: "manual_verification_required",
      summaryAr: "بوابة مساند تتطلب إدخال رمز التحقق التفاعلي — افتح استعلام مساند ثم أكد الحالة",
    };
  } catch {
    return {
      status: "manual_verification_required",
      summaryAr: "تعذر الوصول الآلي لبوابة مساند حالياً — يمكنك الاستعلام يدوياً عبر زر «فتح استعلام مساند»",
    };
  }
}

