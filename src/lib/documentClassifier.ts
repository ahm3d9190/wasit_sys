import type { CandidateDocumentType } from "../shared/types.ts";

export interface CandidateDocChecklistMeta {
  docType: CandidateDocumentType;
  labelAr: string;
  labelEn: string;
  isRequiredForProfession: (profession: string) => boolean;
}

export const CANDIDATE_DOC_CHECKLIST: CandidateDocChecklistMeta[] = [
  { docType: "CV", labelAr: "السيرة الذاتية", labelEn: "CV / Resume", isRequiredForProfession: () => true },
  { docType: "PASSPORT", labelAr: "جواز السفر", labelEn: "Passport", isRequiredForProfession: () => true },
  { docType: "PHOTO", labelAr: "الصورة الشخصية", labelEn: "Personal Photo", isRequiredForProfession: () => false },
  { docType: "MEDICAL", labelAr: "الفحص الطبي", labelEn: "Medical Check", isRequiredForProfession: () => false },
  { docType: "EXPERIENCE_CERT", labelAr: "شهادة الخبرة", labelEn: "Experience Cert", isRequiredForProfession: () => false },
  {
    docType: "DRIVING_LICENSE",
    labelAr: "رخصة القيادة",
    labelEn: "Driving License",
    isRequiredForProfession: (prof) => /(سائق|driver|chauffeur|قيادة)/i.test(prof || ""),
  },
  { docType: "POLICE_CLEARANCE", labelAr: "خلو السوابق", labelEn: "Police Clearance", isRequiredForProfession: () => false },
  { docType: "VIDEO", labelAr: "فيديو تعريفي", labelEn: "Intro Video", isRequiredForProfession: () => false },
  { docType: "PORTFOLIO", labelAr: "الأعمال السابقة", labelEn: "Portfolio (Photos / Video)", isRequiredForProfession: () => false },
];

export function classifyCandidateDocument(fileName: string, mimeType = ""): CandidateDocumentType {
  const name = (fileName || "").toLowerCase();
  const mime = (mimeType || "").toLowerCase();

  if (/(portfolio|work[\s_-]*sample|showcase|gallery|أعمال|اعمال|نماذج|شغلي|معرض)/i.test(name)) {
    return "PORTFOLIO";
  }
  if (mime.startsWith("video/") || /\.(mp4|mov|webm|avi|mkv)$/i.test(name) || /(video|فيديو|مقطع)/i.test(name)) {
    return "VIDEO";
  }
  if (/(passport|pass|جواز|باسبور)/i.test(name)) {
    return "PASSPORT";
  }
  if (/(medical|gamca|wafid|health|فحص|طبي|مختبر|تحليل)/i.test(name)) {
    return "MEDICAL";
  }
  if (/(license|licence|driving|dl|رخصة|قيادة|سياقة)/i.test(name)) {
    return "DRIVING_LICENSE";
  }
  if (/(police|clearance|criminal|nbi|good\s*conduct|سوابق|أمني|فيش|صحيفة)/i.test(name)) {
    return "POLICE_CLEARANCE";
  }
  if (/(experience|cert|certificate|diploma|خبرة|شهادة)/i.test(name)) {
    return "EXPERIENCE_CERT";
  }
  if (/(photo|avatar|portrait|pic|selfie|صورة|شخصية)/i.test(name) || mime.startsWith("image/")) {
    // Distinguish general images: if explicitly named cv/resume, treat as CV; otherwise PHOTO
    if (/(cv|resume|biodata|سيرة)/i.test(name)) return "CV";
    return "PHOTO";
  }
  if (/(cv|resume|biodata|سيرة)/i.test(name) || /\.(pdf|docx|doc)$/i.test(name)) {
    return "CV";
  }
  return "OTHER";
}

export function getCandidateDocLabelAr(docType: string): string {
  return CANDIDATE_DOC_CHECKLIST.find((d) => d.docType === docType)?.labelAr || "مستند آخر";
}

