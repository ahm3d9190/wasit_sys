import { normalizePasswordInput } from "./inputSanitizers.ts";

export interface PasswordStrengthResult {
  score: number; // 0..5
  labelAr: string;
  labelEn: string;
  barClass: string;
  textClass: string;
  checks: {
    length: boolean;
    upper: boolean;
    lower: boolean;
    digit: boolean;
    symbol: boolean;
  };
}

export function evaluatePasswordStrength(pwd: string): PasswordStrengthResult {
  const normalized = normalizePasswordInput(pwd || "");
  const hasArabicOrLatinLetter = /[A-Za-z\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(normalized);
  const checks = {
    length: normalized.length >= 8,
    upper: /[A-Z]/.test(normalized) || /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(normalized),
    lower: /[a-z]/.test(normalized) || hasArabicOrLatinLetter,
    digit: /[0-9]/.test(normalized),
    symbol: /[^A-Za-z0-9\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\s]/.test(normalized),
  };
  const score = Object.values(checks).filter(Boolean).length;
  if (!pwd) {
    return {
      score: 0,
      labelAr: "أدخل كلمة مرور قوية",
      labelEn: "Enter a strong password",
      barClass: "bg-slate-200",
      textClass: "text-slate-500",
      checks,
    };
  }
  if (score <= 2) {
    return {
      score,
      labelAr: "ضعيفة",
      labelEn: "Weak",
      barClass: "bg-rose-500",
      textClass: "text-rose-700",
      checks,
    };
  }
  if (score === 3) {
    return {
      score,
      labelAr: "متوسطة",
      labelEn: "Fair",
      barClass: "bg-amber-500",
      textClass: "text-amber-700",
      checks,
    };
  }
  if (score === 4) {
    return {
      score,
      labelAr: "جيدة — أضف الشرط المتبقي",
      labelEn: "Good — add remaining requirement",
      barClass: "bg-[#167D83]",
      textClass: "text-[#167D83]",
      checks,
    };
  }
  return {
    score: 5,
    labelAr: "قوية ومعتمدة",
    labelEn: "Strong & Approved",
    barClass: "bg-emerald-600",
    textClass: "text-emerald-700",
    checks,
  };
}
