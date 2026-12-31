import { toLatinDigits } from "./latinDigits.ts";

export interface DomainSynonymEntry {
  canonical: string;
  domain: "finance" | "candidates" | "requests" | "procedures" | "interviews" | "office" | "general";
  variants: string[];
}

export const ARABIC_DOMAIN_SYNONYMS: DomainSynonymEntry[] = [
  // Finance
  {
    canonical: "مالية",
    domain: "finance",
    variants: [
      "فلوس", "قروش", "مستحقات", "مديونية", "مديونيه", "باقي عليه", "كم باقي",
      "حساب", "حسابات", "رصيد", "دخل", "دخلنا", "أرباح", "ارباح", "خسائر",
      "مصاريف", "مصروفات", "صرفيات", "سند", "قبض", "عرض", "تسعيرة", "تسعيره",
      "متأخرات", "متاخرات", "فواتير", "فاتورة", "فاتوره",
    ],
  },
  // Candidates
  {
    canonical: "مرشحين",
    domain: "candidates",
    variants: [
      "خادمة", "خادمه", "شغالة", "شغاله", "عاملة", "عامله", "سائق", "سواق",
      "مرشح", "مرشحة", "مرشحه", "سيرة", "سيره", "cv", "متاحة", "متاحه",
      "جاهزة", "جاهزه", "مرفوضة", "مرفوضه", "محجوزة", "محجوزه",
    ],
  },
  // Requests & Procedures
  {
    canonical: "اجراءات",
    domain: "procedures",
    variants: [
      "معاملة", "معامله", "تفييز", "تأشيرة", "تاشيرة", "تاشيره", "تفويض",
      "مساند", "فحص طبي", "بصمة", "بصمه", "تذكرة", "تذكره", "وصول",
      "معقب", "مندوب", "اجراء", "إجراء",
    ],
  },
  {
    canonical: "طلبات",
    domain: "requests",
    variants: ["طلب", "طلبات الاستقدام", "أمر عمل", "امر عمل"],
  },
  // Interviews & Office
  {
    canonical: "مقابلات",
    domain: "interviews",
    variants: ["مقابلة", "مقابله", "موعد", "تقييم", "حضور", "اعتذار", "تأجيل", "تاجيل"],
  },
  {
    canonical: "مكتب",
    domain: "office",
    variants: ["موظف", "موظفين", "صلاحية", "صلاحيه", "صلاحيات", "إشعار", "اشعار", "تنبيه"],
  },
  // Dialectal verbs & interrogatives (Yemeni / Saudi / Gulf / MSA)
  {
    canonical: "اعرض",
    domain: "general",
    variants: [
      "ابغى", "ابي", "أبغى", "أبي", "شوف لي", "وريني", "عطني", "اعطني",
      "طلع لي", "جيب لي", "هات لي", "ايش وضع", "وش صار", "وش وضع", "ما وضع",
    ],
  },
  {
    canonical: "تذكير",
    domain: "general",
    variants: ["ذكرهم", "نبههم", "راسلهم", "بلغهم", "ارسل تذكير"],
  },
];

/**
 * Non-destructive Arabic text normalization for NLU matching.
 * Preserves original text separately for display/audit.
 */
export function normalizeArabicNlu(raw: string): string {
  return toLatinDigits(String(raw || ""))
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[،؛؟!.,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function levenshteinDistance(a: string, b: string): number {
  const s1 = a;
  const s2 = b;
  if (s1 === s2) return 0;
  if (!s1.length) return s2.length;
  if (!s2.length) return s1.length;

  const dp: number[] = Array.from({ length: s2.length + 1 }, (_, i) => i);
  for (let i = 1; i <= s1.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= s2.length; j++) {
      const temp = dp[j];
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[s2.length];
}

export function fuzzyArabicSimilarity(query: string, candidate: string): number {
  const nq = normalizeArabicNlu(query);
  const nc = normalizeArabicNlu(candidate);
  if (!nq || !nc) return 0;
  if (nc.includes(nq) || nq.includes(nc)) return 0.95;

  const qTokens = nq.split(" ").filter((t) => t.length >= 2);
  const cTokens = nc.split(" ").filter((t) => t.length >= 2);
  if (qTokens.length === 0 || cTokens.length === 0) return 0;

  let matched = 0;
  for (const qt of qTokens) {
    let best = 0;
    for (const ct of cTokens) {
      if (ct.includes(qt) || qt.includes(ct)) {
        best = Math.max(best, 0.9);
      } else {
        const dist = levenshteinDistance(qt, ct);
        const maxLen = Math.max(qt.length, ct.length);
        const sim = maxLen > 0 ? 1 - dist / maxLen : 0;
        if (sim >= 0.72) best = Math.max(best, sim);
      }
    }
    matched += best;
  }
  return Math.min(1, matched / qTokens.length);
}

