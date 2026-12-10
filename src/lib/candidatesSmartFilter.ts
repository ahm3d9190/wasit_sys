import type { CandidateRecord, OfficeProfile } from "../shared/types";

export interface CandidateMatchingClient {
  customerId: string;
  customerCode: string;
  customerName: string;
  customerType: string;
  requestId: string;
  requestCode: string;
  lineItemId: string;
  profession: string;
  nationality: string;
  ruq: number;
  matchScore: number;
  matchReasonsAr: string[];
  matchReasonsEn: string[];
  mismatchReasonsAr: string[];
  mismatchReasonsEn: string[];
  alreadyProposed: boolean;
}

export interface CandidatesRbacFlags {
  hideFinancialAmounts: boolean;
  hideClientPhones: boolean;
  hideSponsorDetails: boolean;
  countryScope: string | null;
}

export interface EnrichedCandidate extends CandidateRecord {
  isHidden?: boolean;
  hiddenAt?: string | null;
  hiddenByUserId?: string | null;
  cvMarkdown?: string | null;
  cvFileName?: string | null;
  salaryMasked?: boolean;
  sourceMasked?: boolean;
  inExternalProcedures?: boolean;
  matchingClients?: CandidateMatchingClient[];
}

export type CandidatesTabKey =
  | "ALL_CVS"
  | "RAW_FILES"
  | "AVAILABLE_FOR_MATCHING"
  | "INCOMING_QR"
  | "REJECTED"
  | "REJECTED_QR"
  | "RESERVED"
  | "HIRED"
  | "UNDER_REVIEW"
  | "HIDDEN"
  | "ALL";

export interface CandidatesFilterState {
  tab: CandidatesTabKey;
  search: string;
  profession: string;
  nationality: string;
  religion: string;
  gccExperience: "ALL" | "YES" | "NO";
  hasVideo: "ALL" | "YES" | "NO";
}

export const INITIAL_CANDIDATES_FILTER: CandidatesFilterState = {
  tab: "ALL_CVS",
  search: "",
  profession: "ALL",
  nationality: "ALL",
  religion: "ALL",
  gccExperience: "ALL",
  hasVideo: "ALL",
};

export type OfficeBrandingSummary = Partial<OfficeProfile>;

export function normalizeCandidateSearchText(input: string): string {
  return (input || "")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, "") // strip Arabic diacritics
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractUniqueValues(
  list: EnrichedCandidate[] | null | undefined,
  getter: (c: EnrichedCandidate) => string
): string[] {
  if (!Array.isArray(list)) return [];
  const set = new Set<string>();
  for (const item of list) {
    if (!item) continue;
    const val = (getter(item) || "").trim();
    if (val) set.add(val);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, "ar"));
}

export function filterCandidates(
  candidates: EnrichedCandidate[] | null | undefined,
  filter: CandidatesFilterState
): EnrichedCandidate[] {
  if (!Array.isArray(candidates)) return [];
  const q = normalizeCandidateSearchText(filter.search);

  return candidates.filter((c) => {
    if (!c) return false;
    const hidden = Boolean(c.isHidden);

    // 1. Primary Tab Filter (Unified Pipeline + Status)
    const isRejectedInternally =
      c.pipelineStage === "REJECTED_INTERNALLY" || c.status === "REJECTED_INTERNALLY";
    const isRejectedQr = c.pipelineStage === "REJECTED_QR";

    if (filter.tab === "HIDDEN") {
      if (!hidden) return false;
    } else if (filter.tab === "REJECTED") {
      if (hidden || !isRejectedInternally || isRejectedQr) return false;
    } else if (filter.tab === "REJECTED_QR") {
      if (hidden || !isRejectedQr) return false;
    } else if (filter.tab === "ALL_CVS") {
      if (isRejectedQr || isRejectedInternally) return false;
    } else if (filter.tab === "ALL") {
      if (hidden || isRejectedQr || isRejectedInternally) return false;
    } else if (filter.tab === "RAW_FILES") {
      if (hidden || c.pipelineStage !== "RAW_FILES" || isRejectedInternally || isRejectedQr) return false;
    } else if (filter.tab === "INCOMING_QR") {
      if (hidden || c.pipelineStage !== "INCOMING_QR") return false;
    } else if (filter.tab === "AVAILABLE_FOR_MATCHING") {
      if (hidden || isRejectedInternally || isRejectedQr) return false;
      if (c.status !== "AVAILABLE_FOR_MATCHING") return false;
      if (c.pipelineStage && c.pipelineStage !== "APPROVED_MATCHING") return false;
    } else {
      if (hidden || isRejectedInternally || isRejectedQr) return false;
      if (c.status !== filter.tab) return false;
    }

    // 2. Structured Criteria Filters
    if (filter.profession !== "ALL" && (c.profession || "").trim() !== filter.profession) {
      return false;
    }
    if (filter.nationality !== "ALL" && (c.nationality || "").trim() !== filter.nationality) {
      return false;
    }
    if (filter.religion !== "ALL" && (c.religion || "").trim() !== filter.religion) {
      return false;
    }
    if (filter.gccExperience === "YES" && !c.gccExperience) return false;
    if (filter.gccExperience === "NO" && c.gccExperience) return false;

    if (filter.hasVideo === "YES" && !c.hasVideo) return false;
    if (filter.hasVideo === "NO" && c.hasVideo) return false;

    // 3. Free-Text Smart Search (Arabic/English normalized)
    if (q) {
      const haystack = normalizeCandidateSearchText(
        [
          c.fullName,
          c.code,
          c.profession,
          c.nationality,
          c.religion,
          Array.isArray(c.skills) ? c.skills.join(" ") : "",
          c.cvFileName || "",
          c.cvMarkdown || "",
        ].join(" ")
      );
      const tokens = q.split(" ").filter(Boolean);
      for (const tok of tokens) {
        if (!haystack.includes(tok)) return false;
      }
    }

    return true;
  });
}

/**
 * Generates a strictly Client-Safe candidate summary text.
 * NEVER includes passport number or external agency/CV source.
 * Omits expected salary when financial masking is active.
 */
export function buildClientSafeCandidateShareText(params: {
  candidate: EnrichedCandidate;
  officeName?: string | null;
  lang: "ar" | "en";
  hideFinancialAmounts?: boolean;
}): string {
  const { candidate, officeName, lang, hideFinancialAmounts = false } = params;
  const maskSalary = hideFinancialAmounts || Boolean(candidate.salaryMasked);
  const officeLabel = officeName?.trim() || (lang === "ar" ? "وسيط التعاون للاستقدام" : "WASIT Recruitment");

  if (lang === "ar") {
    const lines: string[] = [
      `📋 *بطاقة عرض مرشح معتمد — ${officeLabel}*`,
      `• *الكود المرجعي:* ${candidate.code}`,
      `• *الاسم:* ${candidate.fullName}`,
      `• *المهنة:* ${candidate.profession}`,
      `• *الجنسية:* ${candidate.nationality}`,
      `• *العمر:* ${candidate.age} سنة | *الديانة:* ${candidate.religion}`,
      `• *سنوات الخبرة:* ${candidate.experienceYears} سنوات${candidate.gccExperience ? " (خبرة خليجية سابقة)" : ""}`,
    ];
    if (!maskSalary && candidate.expectedSalarySar > 0) {
      lines.push(`• *الراتب المتوقع:* ${candidate.expectedSalarySar} ر.س`);
    }
    if (candidate.heightCm || candidate.weightKg) {
      lines.push(
        `• *الطول / الوزن:* ${candidate.heightCm ? `${candidate.heightCm} سم` : "—"} / ${
          candidate.weightKg ? `${candidate.weightKg} كجم` : "—"
        }`
      );
    }
    if (candidate.hasVideo) {
      lines.push(`• *فيديو تعريفي:* متوفر عند الطلب`);
    }
    if (candidate.skills.length > 0) {
      lines.push(`• *المهارات:* ${candidate.skills.join("، ")}`);
    }
    if (candidate.internalInterviewScore !== null) {
      lines.push(`• *تقييم المقابلة الداخلية:* ${candidate.internalInterviewScore}/100`);
    }
    lines.push("");
    lines.push("يسعدنا تواصلكم لتنسيق المقابلة أو اعتماد الاختيار.");
    return lines.join("\n");
  }

  const linesEn: string[] = [
    `📋 *Approved Candidate Profile — ${officeLabel}*`,
    `• *Reference:* ${candidate.code}`,
    `• *Name:* ${candidate.fullName}`,
    `• *Profession:* ${candidate.profession}`,
    `• *Nationality:* ${candidate.nationality}`,
    `• *Age:* ${candidate.age} yrs | *Religion:* ${candidate.religion}`,
    `• *Experience:* ${candidate.experienceYears} yrs${candidate.gccExperience ? " (Prior GCC Experience)" : ""}`,
  ];
  if (!maskSalary && candidate.expectedSalarySar > 0) {
    linesEn.push(`• *Expected Salary:* ${candidate.expectedSalarySar} SAR`);
  }
  if (candidate.heightCm || candidate.weightKg) {
    linesEn.push(
      `• *Height / Weight:* ${candidate.heightCm ? `${candidate.heightCm} cm` : "—"} / ${
        candidate.weightKg ? `${candidate.weightKg} kg` : "—"
      }`
    );
  }
  if (candidate.hasVideo) {
    linesEn.push(`• *Intro Video:* Available upon request`);
  }
  if (candidate.skills.length > 0) {
    linesEn.push(`• *Skills:* ${candidate.skills.join(", ")}`);
  }
  if (candidate.internalInterviewScore !== null) {
    linesEn.push(`• *Internal Evaluation:* ${candidate.internalInterviewScore}/100`);
  }
  linesEn.push("");
  linesEn.push("Please let us know if you would like to schedule an interview or proceed.");
  return linesEn.join("\n");
}

export function buildSafeWhatsAppShareLink(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
