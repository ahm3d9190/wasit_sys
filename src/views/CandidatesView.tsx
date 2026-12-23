import React, { useEffect, useMemo, useState } from "react";
import { LatinDateInput } from "../components/ui/LatinDateTimeInput.tsx";
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  CloudUpload,
  ExternalLink,
  EyeOff,
  FileCode2,
  FileUp,
  Filter,
  FolderUp,
  LogOut,
  Mail,
  MessageCircle,
  Pencil,
  QrCode,
  RotateCcw,
  Search,
  Shield,
  Sparkles,
  UserPlus,
  Users,
  Video,
  FileSpreadsheet,
  Upload,
} from "lucide-react";
import { exportStyledExcel } from "../shared/excelEngine.ts";
import { CANDIDATE_EXCEL_COLUMNS } from "../shared/excelSchemas.ts";
import { ExcelImportModal } from "../components/shared/ExcelImportModal.tsx";
import { CandidateExtraFieldsSection } from "../components/candidates/CandidateExtraFieldsSection.tsx";
import { BeautyServiceTypeField, useProfessionsCatalog } from "../components/candidates/BeautyServiceTypeField.tsx";
import {
  EMPTY_CANDIDATE_EXTRA_FIELDS,
  buildCandidateExtraPayload,
  mergeSkillsWithChips,
  readCandidateExtraFields,
  type CandidateExtraFieldsState,
} from "../shared/candidateIntakeCatalog.ts";
import {
  apiRequest,
  ApiError,
  downloadProtectedFile,
  fileToBase64,
  generateIdempotencyKey,
} from "../lib/api.ts";
import { syncManager, useSyncState } from "../lib/syncManager.ts";
import { useAutoSync } from "../hooks/useAutoSync.ts";
import { useTargetLandingHighlight } from "../hooks/useTargetLandingHighlight.ts";
import { matchesHighlight, matchesRoleFilter, openWhatsAppStationChat, type NavigationFilter } from "../lib/navFocus.ts";
import {
  DEFAULT_DRIVE_EMAIL,
  GoogleDriveNotConfiguredError,
  archiveCvToGoogleDrive,
  getGoogleDriveConnectionState,
  hydrateGoogleDriveStatus,
  signInGoogleDrive,
  signOutGoogleDrive,
  subscribeGoogleDriveState,
} from "../lib/googleDrive.ts";
import { useI18n } from "../i18n.tsx";
import {
  BTN_PRIMARY,
  BTN_SECONDARY,
  BTN_TEAL,
  ConfirmDialog,
  EmptyState,
  Field,
  INPUT_CLS,
  Input,
  InlineAlert,
  Modal,
  PageHeader,
} from "../components/ui.tsx";
import type {
  CandidateDocumentType,
  CandidateIntakeToken,
  CandidatePipelineStage,
  CandidateRecord,
  ExperienceCalculationSource,
  ParsedCvEvidence,
  ParsedCvResult,
  ProtectedDocument,
  PublicUser,
} from "../shared/types.ts";
import {
  INITIAL_CANDIDATES_FILTER,
  extractUniqueValues,
  filterCandidates,
  type CandidateMatchingClient,
  type CandidatesFilterState,
  type CandidatesRbacFlags,
  type CandidatesTabKey,
  type EnrichedCandidate,
  type OfficeBrandingSummary,
} from "../lib/candidatesSmartFilter.ts";
import { CompactCandidateCard } from "../components/candidates/CompactCandidateCard.tsx";
import { SmartCombobox } from "../components/ui/SmartCombobox.tsx";
import { STANDARD_RELIGIONS, WORLD_NATIONALITIES } from "../shared/referenceCatalog.ts";
import { InternalInterviewActions } from "../components/candidates/InternalInterviewActions.tsx";
import { BatchCvUploadModal } from "../components/candidates/BatchCvUploadModal.tsx";
import { CandidateMarkdownModal } from "../components/candidates/CandidateMarkdownModal.tsx";
import { CandidateShareModal } from "../components/candidates/CandidateShareModal.tsx";
import { CandidatePrintModal } from "../components/candidates/CandidatePrintModal.tsx";
import {
  CandidateDocumentPreviewModal,
  CandidateFullProfileModal,
  CandidateQrIntakeModal,
  QrCodeDataImg,
} from "../components/candidates/CandidateWorkspaceExtras.tsx";

interface DuplicateCheckResult {
  exists: boolean;
  candidateId?: string;
  candidateCode?: string;
  candidateName?: string;
  reasonAr?: string;
  reasonEn?: string;
}

function GoogleSignInButton({
  onClick,
  loading,
  label,
}: {
  onClick: () => void;
  loading: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      className="inline-flex items-center gap-2.5 bg-white hover:bg-slate-50 border border-[#747775]/40 text-[#1F1F1F] rounded-lg px-3.5 py-2 text-xs font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
    >
      <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
        <path
          fill="#EA4335"
          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
        />
        <path
          fill="#4285F4"
          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
        />
        <path
          fill="#FBBC05"
          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
        />
        <path
          fill="#34A853"
          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
        />
      </svg>
      <span>{label}</span>
    </button>
  );
}

export function CandidatesView({
  currentUser,
  onNavigate,
  onToast,
  onSubViewChange,
  navFilter,
}: {
  currentUser: PublicUser;
  onNavigate?: (section: "finance", filter?: NavigationFilter) => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
  onSubViewChange?: (label: string | null) => void;
  navFilter?: NavigationFilter | null;
}) {
  const { lang, t } = useI18n();
  const syncState = useSyncState();
  const [candidates, setCandidates] = useState<EnrichedCandidate[]>([]);
  const [activeExpandedId, setActiveExpandedId] = useState<string | null>(null);
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(() => new Set());
  const handleToggleCardExpand = (id: string) => {
    if (pinnedIds.has(id)) return;
    setActiveExpandedId((prev) => (prev === id ? null : id));
  };
  const handleToggleCardPin = (id: string) => {
    setPinnedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        setActiveExpandedId((cur) => (cur === id ? null : cur));
      } else {
        next.add(id);
      }
      return next;
    });
  };
  const [documents, setDocuments] = useState<ProtectedDocument[]>([]);
  const [office, setOffice] = useState<OfficeBrandingSummary | null>(null);
  const [rbac, setRbac] = useState<CandidatesRbacFlags>({
    hideFinancialAmounts: false,
    hideClientPhones: false,
    hideSponsorDetails: false,
    countryScope: null,
  });

  const [filter, setFilter] = useState<CandidatesFilterState>(() => ({
    ...INITIAL_CANDIDATES_FILTER,
    tab: (navFilter?.status as CandidatesTabKey) || "ALL_CVS",
    search: navFilter?.highlight || navFilter?.role || navFilter?.q || "",
  }));

  const [revealedPassports, setRevealedPassports] = useState<Record<string, string>>({});
  const [proposingKey, setProposingKey] = useState<string | null>(null);
  const [togglingVisibilityId, setTogglingVisibilityId] = useState<string | null>(null);

  // Google Drive archiving state (strictly in-memory OAuth token)
  const [driveState, setDriveState] = useState(() => getGoogleDriveConnectionState());
  const [driveHintEmail, setDriveHintEmail] = useState(DEFAULT_DRIVE_EMAIL);
  const [driveConnecting, setDriveConnecting] = useState(false);

  // Modals
  const [showAdd, setShowAdd] = useState(false);
  const [showExcelImport, setShowExcelImport] = useState(false);
  const [showBatchCv, setShowBatchCv] = useState(false);
  const [editTarget, setEditTarget] = useState<EnrichedCandidate | null>(null);
  const [evalTarget, setEvalTarget] = useState<EnrichedCandidate | null>(null);
  const [uploadTarget, setUploadTarget] = useState<EnrichedCandidate | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EnrichedCandidate | null>(null);
  const [markdownTarget, setMarkdownTarget] = useState<EnrichedCandidate | null>(null);
  const [shareTarget, setShareTarget] = useState<EnrichedCandidate | null>(null);
  const [printTarget, setPrintTarget] = useState<EnrichedCandidate | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Add Candidate modal state (strictly empty neutral defaults — zero guessing / zero leakage)
  const EMPTY_CANDIDATE_FORM = {
    fullName: "",
    nationality: "",
    profession: "",
    dateOfBirth: "",
    religion: "",
    passportNumber: "",
    experienceYears: "",
    gccExperience: false,
    skills: "",
    expectedSalarySar: "",
    heightCm: "",
    weightKg: "",
    cvSource: "",
    hasVideo: false,
    cvMarkdown: "",
  };
  const CANDIDATE_RELIGIONS = STANDARD_RELIGIONS.filter((r) => r.value !== "أي ديانة");
  const [form, setForm] = useState({ ...EMPTY_CANDIDATE_FORM });
  const [addCvFile, setAddCvFile] = useState<File | null>(null);
  const [addCvBase64, setAddCvBase64] = useState<string | null>(null);
  const [addCvDuplicate, setAddCvDuplicate] = useState<DuplicateCheckResult | null>(null);
  const [addCvEvidence, setAddCvEvidence] = useState<ParsedCvEvidence>({});
  const [addCvMissingFields, setAddCvMissingFields] = useState<Set<string>>(() => new Set());
  const [addCvExpSource, setAddCvExpSource] = useState<ExperienceCalculationSource>(null);
  const [addCvExpNote, setAddCvExpNote] = useState<string | null>(null);
  const [addCvLanguage, setAddCvLanguage] = useState<ParsedCvResult["language"]>("unknown");
  const [addParsing, setAddParsing] = useState(false);
  const [addSaving, setAddSaving] = useState(false);
  const professionsCatalog = useProfessionsCatalog();
  const [addExtra, setAddExtra] = useState<CandidateExtraFieldsState>({ ...EMPTY_CANDIDATE_EXTRA_FIELDS });
  const [addPortfolioFiles, setAddPortfolioFiles] = useState<File[]>([]);

  const resetAddCandidateModal = () => {
    setForm({ ...EMPTY_CANDIDATE_FORM });
    setAddExtra({ ...EMPTY_CANDIDATE_EXTRA_FIELDS });
    setAddPortfolioFiles([]);
    setAddCvFile(null);
    setAddCvBase64(null);
    setAddCvDuplicate(null);
    setAddCvEvidence({});
    setAddCvMissingFields(new Set());
    setAddCvExpSource(null);
    setAddCvExpNote(null);
    setAddCvLanguage("unknown");
  };

  // Edit Candidate modal state (includes structured fields + cvMarkdown)
  const [editForm, setEditForm] = useState({
    fullName: "",
    nationality: "",
    profession: "",
    dateOfBirth: "",
    religion: "",
    passportNumber: "",
    experienceYears: "",
    gccExperience: false,
    skills: "",
    expectedSalarySar: "",
    heightCm: "",
    weightKg: "",
    cvSource: "",
    hasVideo: false,
    status: "AVAILABLE_FOR_MATCHING" as CandidateRecord["status"],
    cvMarkdown: "",
  });
  const [editExtra, setEditExtra] = useState<CandidateExtraFieldsState>({ ...EMPTY_CANDIDATE_EXTRA_FIELDS });
  const [editSaving, setEditSaving] = useState(false);

  const [evalForm, setEvalForm] = useState({
    score: "88",
    notes: "",
    decision: "AVAILABLE_FOR_MATCHING" as "AVAILABLE_FOR_MATCHING" | "REJECTED_INTERNALLY",
  });

  const [docType, setDocType] = useState<CandidateDocumentType>("CV");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploadingDoc, setUploadingDoc] = useState(false);

  const [intakeTokens, setIntakeTokens] = useState<CandidateIntakeToken[]>([]);
  const [driveSyncEmail, setDriveSyncEmail] = useState<string>(DEFAULT_DRIVE_EMAIL);
  const [editingDriveEmail, setEditingDriveEmail] = useState(false);
  const [driveEmailDraft, setDriveEmailDraft] = useState("");
  const [savingDriveEmail, setSavingDriveEmail] = useState(false);
  const [previewModalState, setPreviewModalState] = useState<{
    candidateId: string;
    initialDocId?: string | null;
  } | null>(null);
  const [fullProfileCandidateId, setFullProfileCandidateId] = useState<string | null>(null);
  const [qrIntakeOpen, setQrIntakeOpen] = useState(false);
  const [trackingQrCandidate, setTrackingQrCandidate] = useState<EnrichedCandidate | null>(null);
  const [trackingEmailInput, setTrackingEmailInput] = useState("");
  const [trackingEmailError, setTrackingEmailError] = useState(false);
  const [sendingTrackingEmail, setSendingTrackingEmail] = useState(false);
  const [networkOrigin, setNetworkOrigin] = useState<string>("");
  const [driveConfigMissingKeys, setDriveConfigMissingKeys] = useState<string[] | null>(null);

  const perms = new Set(currentUser.permissions);
  const canManage = currentUser.isOfficeOwner || perms.has("candidates:manage");
  const canApproveRawToMatching =
    currentUser.isOfficeOwner || perms.has("candidates:approve_raw_to_matching");
  const canViewMatching =
    currentUser.isOfficeOwner || perms.has("candidates:view_matching");
  const canViewMatchingSuggestions =
    currentUser.isOfficeOwner || perms.has("candidates:matching_suggestions:view");
  const canConductInternalInterview =
    currentUser.isOfficeOwner || perms.has("candidates:internal_interview:manage");
  const canManageRejected =
    currentUser.isOfficeOwner || perms.has("candidates:rejected:manage");
  const { containerRef: candResultsRef, glowActive: candGlowActive } = useTargetLandingHighlight(navFilter);
  const canEditDriveSync =
    currentUser.isOfficeOwner || currentUser.roles.includes("General Manager");
  const canPropose = currentUser.isOfficeOwner || perms.has("candidates:manage") || perms.has("requests:manage");
  const canRevealPassport =
    currentUser.isOfficeOwner || perms.has("candidates:manage") || perms.has("external:procedures:manage");

  useEffect(() => {
    const unsub = subscribeGoogleDriveState(setDriveState);
    void hydrateGoogleDriveStatus();
    return unsub;
  }, []);

  useEffect(() => {
    if (!navFilter) {
      setFilter((prev) => ({ ...prev, search: "", tab: "ALL_CVS" }));
      return;
    }
    if (navFilter.action === "upload") {
      setShowBatchCv(true);
    } else if (navFilter.action === "create") {
      setShowAdd(true);
    }
    const validTabs: CandidatesTabKey[] = [
      "ALL_CVS",
      "RAW_FILES",
      "ALL",
      "AVAILABLE_FOR_MATCHING",
      "INCOMING_QR",
      "REJECTED",
      "REJECTED_QR",
      "RESERVED",
      "HIRED",
      "UNDER_REVIEW",
      "HIDDEN",
    ];
    const nextTab =
      navFilter.status && validTabs.includes(navFilter.status as CandidatesTabKey)
        ? (navFilter.status as CandidatesTabKey)
        : "ALL_CVS";
    setFilter((prev) => ({
      ...prev,
      tab: nextTab,
      search: navFilter.highlight || navFilter.role || navFilter.q || "",
    }));
  }, [navFilter]);

  useEffect(() => {
    if (!navFilter?.highlight || candidates.length === 0) return;
    const match = candidates.find((c) => matchesHighlight([c.id, c.code], navFilter.highlight));
    if (match) setActiveExpandedId(match.id);
  }, [navFilter?.highlight, candidates]);

  useEffect(() => {
    if (!onSubViewChange) return;
    if (showBatchCv) onSubViewChange(t("رفع سير ذاتية وتفريغ Markdown", "Batch CV Upload & Markdown"));
    else if (showAdd) onSubViewChange(t("إضافة مرشح جديد", "Add Candidate"));
    else if (editTarget) onSubViewChange(`${t("تعديل بيانات:", "Edit:")} ${editTarget.fullName}`);
    else if (filter.tab !== "ALL_CVS") {
      const map: Record<string, string> = {
        ALL: t("جميع الحالات النشطة", "Active Pool"),
        AVAILABLE_FOR_MATCHING: t("متاح للمطابقة", "Available"),
        UNDER_REVIEW: t("قيد المراجعة", "Under Review"),
        RESERVED: t("محجوز", "Reserved"),
        HIRED: t("تم التوظيف والتسليم", "Hired & Delivered"),
        HIDDEN: t("المرشحون المخفيون", "Hidden"),
      };
      onSubViewChange(map[filter.tab] || null);
    } else {
      onSubViewChange(null);
    }
  }, [showBatchCv, showAdd, editTarget, filter.tab, lang]);

  const load = async (fresh = false) => {
    try {
      const res = await apiRequest<{
        candidates: EnrichedCandidate[];
        documents: ProtectedDocument[];
        rbac?: CandidatesRbacFlags;
        office?: OfficeBrandingSummary;
        driveSyncEmail?: string;
        intakeTokens?: CandidateIntakeToken[];
      }>("/candidates", fresh ? { skipOfflineCache: true } : undefined);
      setCandidates(Array.isArray(res?.candidates) ? res.candidates : []);
      setDocuments(Array.isArray(res?.documents) ? res.documents : []);
      if (res?.rbac) setRbac(res.rbac);
      if (res?.office) setOffice(res.office);
      if (res?.driveSyncEmail) {
        setDriveSyncEmail(res.driveSyncEmail);
      } else if (res?.office?.email) {
        setDriveSyncEmail(res.office.email);
      }
      if (Array.isArray(res?.intakeTokens)) setIntakeTokens(res.intakeTokens);
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تحميل المرشحين", "Failed to load candidates"));
    }
  };

  useEffect(() => {
    void load();
    void apiRequest<{ origin?: string }>("/system/network-origin", { skipOfflineCache: true })
      .then((res) => {
        if (res?.origin) setNetworkOrigin(res.origin);
      })
      .catch(() => {});
  }, []);

  useAutoSync(() => void load(true), ["candidates", "documents", "matching", "office"]);

  const handleSaveDriveSyncEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDriveEmail(true);
    try {
      const res = await apiRequest<{ email: string }>("/office/drive-sync-email", {
        method: "PATCH",
        body: { email: driveEmailDraft.trim() },
      });
      setDriveSyncEmail(res.email);
      setEditingDriveEmail(false);
      onToast("success", t("تم تحديث بريد المزامنة التلقائية مع Google Drive.", "Google Drive auto-sync email updated."));
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تحديث البريد", "Failed to update email"));
    } finally {
      setSavingDriveEmail(false);
    }
  };

  const handleQuickUploadDoc = async (
    cand: EnrichedCandidate,
    docTypeArg: CandidateDocumentType,
    file: File
  ) => {
    try {
      const lower = file.name.toLowerCase();
      if (docTypeArg === "VIDEO") {
        const validExt = [".mp4", ".webm", ".mov"].some((ext) => lower.endsWith(ext));
        if (!file.type.startsWith("video/") || !validExt) {
          onToast("error", t("يرجى رفع ملف فيديو صالح فقط (MP4 / WebM / MOV)", "Please upload a valid video file only (MP4 / WebM / MOV)"));
          return;
        }
      }

      const contentBase64 = await fileToBase64(file);
      const mime = file.type || "application/octet-stream";

      const queueForDeferredVerification = async () => {
        await syncManager.enqueueMutation({
          method: "POST",
          path: "/documents/upload",
          body: {
            entityType: "CANDIDATE",
            entityId: cand.id,
            docType: docTypeArg,
            fileName: file.name,
            mimeType: mime,
            contentBase64,
            verificationStatus: "pending_ai_verification",
          },
          idempotencyKey: generateIdempotencyKey(),
          offlineLabel: {
            ar: `رفع مستند (${file.name}) — بانتظار الفحص`,
            en: `Upload document (${file.name}) — pending AI check`,
          },
          deferredVerify: {
            candidateId: cand.id,
            docType: docTypeArg,
            autoClassify: false,
            fileName: file.name,
            mimeType: mime,
            contentBase64,
          },
        });
      };

      const isCurrentlyOffline =
        (typeof navigator !== "undefined" && !navigator.onLine) || syncManager.getSnapshot().isOffline;

      if (isCurrentlyOffline) {
        await queueForDeferredVerification();
        onToast(
          "info",
          t(
            "تم حفظ المستند في قائمة الانتظار المحلية — سيتم فحصه ومزامنته تلقائياً عند عودة الإنترنت",
            "Document saved to offline queue — AI verification will run automatically on reconnect"
          )
        );
        return;
      }

      let verifyRes: {
        verified: boolean;
        pendingAiVerification?: boolean;
        detectedDocType?: CandidateDocumentType;
        canAutoRoute?: boolean;
        reasonAr?: string;
        extracted?: {
          fullName?: string | null;
          nationality?: string | null;
          dateOfBirth?: string | null;
          passportNumber?: string | null;
        } | null;
      };
      try {
        verifyRes = await apiRequest("/candidates/verify-document", {
          method: "POST",
          body: {
            candidateId: cand.id,
            docType: docTypeArg,
            fileName: file.name,
            mimeType: mime,
            contentBase64,
          },
        });
      } catch (verifyErr) {
        if (!(verifyErr instanceof ApiError) || verifyErr.status === 503 || verifyErr.status === 0) {
          await queueForDeferredVerification();
          onToast(
            "info",
            t(
              "تعذر الوصول لخدمة الفحص حالياً — تم حفظ المستند وبانتظار الفحص عند عودة الإنترنت",
              "Verification service unreachable — document queued for deferred AI check"
            )
          );
          return;
        }
        throw verifyErr;
      }

      if (verifyRes.pendingAiVerification) {
        await apiRequest("/documents/upload", {
          method: "POST",
          body: {
            entityType: "CANDIDATE",
            entityId: cand.id,
            docType: docTypeArg,
            fileName: file.name,
            mimeType: mime,
            contentBase64,
            verificationStatus: "pending_ai_verification",
            verificationReasonAr: verifyRes.reasonAr || null,
          },
        });
        await queueForDeferredVerification();
        onToast(
          "info",
          t(
            "تم حفظ المستند في الخزنة — بانتظار الفحص عند عودة الإنترنت",
            "Document saved to vault — pending AI verification on reconnect"
          )
        );
        await load();
        return;
      }

      let targetDocType: CandidateDocumentType = docTypeArg;
      if (!verifyRes.verified) {
        if (verifyRes.canAutoRoute && verifyRes.detectedDocType && verifyRes.detectedDocType !== "OTHER") {
          const ok = window.confirm(
            `${verifyRes.reasonAr || t("الملف لا يطابق هذه الخانة.", "File mismatch.")}\n\n${t(
              "هل تريد حفظه تلقائياً في الخانة الصحيحة؟",
              "Do you want to place it automatically in the matching slot?"
            )}`
          );
          if (!ok) return;
          targetDocType = verifyRes.detectedDocType;
        } else {
          onToast(
            "error",
            verifyRes.reasonAr || t("الملف المرفوع لا يطابق فئة المستند المطلوبة.", "Uploaded file does not match the selected document category.")
          );
          return;
        }
      }

      await apiRequest("/documents/upload", {
        method: "POST",
        body: {
          entityType: "CANDIDATE",
          entityId: cand.id,
          docType: targetDocType,
          fileName: file.name,
          mimeType: mime,
          contentBase64,
        },
      });

      if (verifyRes.extracted) {
        const patch: Record<string, unknown> = {};
        if (verifyRes.extracted.fullName && !cand.fullName) patch.fullName = verifyRes.extracted.fullName;
        if (verifyRes.extracted.nationality && !cand.nationality) patch.nationality = verifyRes.extracted.nationality;
        if (verifyRes.extracted.dateOfBirth && !cand.dateOfBirth) patch.dateOfBirth = verifyRes.extracted.dateOfBirth;
        if (verifyRes.extracted.passportNumber && (!cand.passportMasked || cand.passportMasked === "*****")) {
          patch.passportNumber = verifyRes.extracted.passportNumber;
        }
        if (Object.keys(patch).length > 0) {
          await apiRequest(`/candidates/${cand.id}`, { method: "PATCH", body: patch }).catch(() => {});
        }
      }

      onToast("success", t("تم التحقق من المستند وحفظه في الخزنة بنجاح.", "Document verified and uploaded to vault."));
      await load();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر رفع المستند", "Failed to upload document"));
    }
  };

  const handleMultiAutoUpload = async (cand: EnrichedCandidate, files: File[]) => {
    let uploaded = 0;
    let queued = 0;
    let rejected = 0;
    const isCurrentlyOffline =
      (typeof navigator !== "undefined" && !navigator.onLine) || syncManager.getSnapshot().isOffline;

    for (const file of files) {
      try {
        const contentBase64 = await fileToBase64(file);
        const mime = file.type || "application/octet-stream";

        const enqueueDoc = async () => {
          await syncManager.enqueueMutation({
            method: "POST",
            path: "/documents/upload",
            body: {
              entityType: "CANDIDATE",
              entityId: cand.id,
              docType: "OTHER",
              fileName: file.name,
              mimeType: mime,
              contentBase64,
              verificationStatus: "pending_ai_verification",
            },
            idempotencyKey: generateIdempotencyKey(),
            offlineLabel: {
              ar: `رفع مستند (${file.name}) — بانتظار الفحص`,
              en: `Upload document (${file.name}) — pending AI check`,
            },
            deferredVerify: {
              candidateId: cand.id,
              docType: "OTHER",
              autoClassify: true,
              fileName: file.name,
              mimeType: mime,
              contentBase64,
            },
          });
        };

        if (isCurrentlyOffline) {
          await enqueueDoc();
          queued += 1;
          continue;
        }

        let verifyRes: {
          verified: boolean;
          pendingAiVerification?: boolean;
          detectedDocType?: CandidateDocumentType;
          reasonAr?: string;
          extracted?: {
            fullName?: string | null;
            nationality?: string | null;
            dateOfBirth?: string | null;
            passportNumber?: string | null;
          } | null;
        };
        try {
          verifyRes = await apiRequest("/candidates/verify-document", {
            method: "POST",
            body: {
              candidateId: cand.id,
              autoClassify: true,
              fileName: file.name,
              mimeType: mime,
              contentBase64,
            },
          });
        } catch (verifyErr) {
          if (!(verifyErr instanceof ApiError) || verifyErr.status === 503 || verifyErr.status === 0) {
            await enqueueDoc();
            queued += 1;
            continue;
          }
          throw verifyErr;
        }

        if (verifyRes.pendingAiVerification) {
          await enqueueDoc();
          queued += 1;
          continue;
        }

        if (!verifyRes.verified) {
          rejected += 1;
          onToast("error", `${file.name}: ${verifyRes.reasonAr || t("مرفوض", "Rejected")}`);
          continue;
        }

        const docTypeTarget: CandidateDocumentType = verifyRes.detectedDocType || "OTHER";
        await apiRequest("/documents/upload", {
          method: "POST",
          body: {
            entityType: "CANDIDATE",
            entityId: cand.id,
            docType: docTypeTarget,
            fileName: file.name,
            mimeType: mime,
            contentBase64,
          },
        });
        uploaded += 1;

        if (verifyRes.extracted) {
          const patch: Record<string, unknown> = {};
          if (verifyRes.extracted.fullName && !cand.fullName) patch.fullName = verifyRes.extracted.fullName;
          if (verifyRes.extracted.nationality && !cand.nationality) patch.nationality = verifyRes.extracted.nationality;
          if (verifyRes.extracted.dateOfBirth && !cand.dateOfBirth) patch.dateOfBirth = verifyRes.extracted.dateOfBirth;
          if (verifyRes.extracted.passportNumber && (!cand.passportMasked || cand.passportMasked === "*****")) {
            patch.passportNumber = verifyRes.extracted.passportNumber;
          }
          if (Object.keys(patch).length > 0) {
            await apiRequest(`/candidates/${cand.id}`, { method: "PATCH", body: patch }).catch(() => {});
          }
        }
      } catch (err) {
        rejected += 1;
        onToast("error", `${file.name}: ${err instanceof Error ? err.message : t("تعذر الرفع", "Upload failed")}`);
      }
    }
    if (uploaded > 0 || queued > 0) {
      onToast(
        uploaded > 0 ? "success" : "info",
        queued > 0
          ? t(
              `تم حفظ ${queued} ملف بانتظار الفحص عند عودة الإنترنت${uploaded > 0 ? `، ورفع ${uploaded}` : ""}.`,
              `Queued ${queued} file(s) for deferred AI check on reconnect${uploaded > 0 ? `, uploaded ${uploaded}` : ""}.`
            )
          : t(
              `تم فرز ورفع ${uploaded} ملف تلقائياً${rejected > 0 ? ` (واستبعاد ${rejected})` : ""}.`,
              `Auto-classified and uploaded ${uploaded} file(s).`
            )
      );
      if (uploaded > 0) await load();
    }
  };

  const handleDeleteDoc = async (doc: ProtectedDocument) => {
    if (
      !window.confirm(
        t(`هل تريد حذف المستند (${doc.fileName}) من الخزنة نهائياً؟`, `Delete document (${doc.fileName}) from vault?`)
      )
    ) {
      return;
    }
    try {
      await apiRequest(`/documents/${doc.id}`, { method: "DELETE" });
      onToast("success", t("تم حذف المستند بنجاح.", "Document deleted."));
      await load();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر حذف المستند", "Failed to delete document"));
    }
  };

  const handleQrDecision = async (c: EnrichedCandidate, decision: "ACCEPT_TO_RAW" | "REJECT") => {
    let reason = "";
    if (decision === "REJECT") {
      const entered = window.prompt(
        t(
          "يرجى كتابة سبب رفض طلب الوارد QR (سيُرسل إشعار بالرفض للمرشح ويُحفظ 48 ساعة قبل الحذف التلقائي):",
          "Enter mandatory QR rejection reason (candidate will be notified and entry auto-deleted in 48h):"
        )
      );
      if (!entered || entered.trim().length < 3) {
        onToast("error", t("سبب الرفض إلزامي (3 أحرف على الأقل).", "Rejection reason is required (min 3 chars)."));
        return;
      }
      reason = entered.trim();
    }
    try {
      await apiRequest(`/candidates/${c.id}/qr-decision`, {
        method: "POST",
        body: { decision, reason: reason || undefined },
      });
      onToast(
        "success",
        decision === "ACCEPT_TO_RAW"
          ? t("تم قبول الطلب ونقله إلى الملفات الخام (بانتظار اعتماد الإدارة).", "Accepted and moved to Raw Files.")
          : t("تم رفض طلب الوارد ونقله إلى الملفات المرفوضة (QR) لمدة 48 ساعة.", "QR submission rejected (48h archive).")
      );
      await load();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تنفيذ القرار", "Failed to apply decision"));
    }
  };

  const handleRestoreCandidate = async (c: EnrichedCandidate) => {
    try {
      await apiRequest(`/candidates/${c.id}/restore`, { method: "POST" });
      onToast("success", t("تمت استعادة المرشح بنجاح مع كامل ملاحظاته.", "Candidate restored with all notes."));
      await load();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر استعادة المرشح", "Failed to restore candidate"));
    }
  };

  const handlePermanentDeleteCandidate = async (c: EnrichedCandidate) => {
    if (
      !window.confirm(
        t(`هل أنت متأكد من الحذف النهائي للمرشح ${c.fullName} (${c.code})؟ لا يمكن التراجع.`, `Permanently delete ${c.fullName}?`)
      )
    ) {
      return;
    }
    try {
      await apiRequest(`/candidates/${c.id}/permanent`, { method: "DELETE" });
      onToast("info", t("تم الحذف النهائي للمرشح.", "Candidate permanently deleted."));
      await load();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر الحذف النهائي", "Failed to delete permanently"));
    }
  };

  const handleApproveMatching = async (c: EnrichedCandidate) => {
    try {
      await apiRequest(`/candidates/${c.id}/approve-matching`, {
        method: "POST",
      });
      onToast("success", t("تم الاعتماد النهائي ونقل المرشح إلى متاح للمطابقة.", "Approved and moved to Available for Matching."));
      await load();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر الاعتماد النهائي", "Failed to approve candidate"));
    }
  };

  const handleConnectDrive = async () => {
    setDriveConnecting(true);
    try {
      const res = await signInGoogleDrive(driveHintEmail || DEFAULT_DRIVE_EMAIL);
      onToast(
        "success",
        t(
          `تم ربط Google Drive بنجاح بحساب (${res.email}) لأرشفة السير الذاتية تلقائياً`,
          `Connected Google Drive (${res.email}) for automatic CV archiving`
        )
      );
    } catch (err) {
      if (err instanceof GoogleDriveNotConfiguredError) {
        setDriveConfigMissingKeys(err.missingKeys);
        return;
      }
      onToast(
        "error",
        err instanceof Error
          ? err.message
          : t("تعذر تسجيل الدخول إلى Google Drive", "Google Drive sign-in failed")
      );
    } finally {
      setDriveConnecting(false);
    }
  };

  const handleDisconnectDrive = async () => {
    try {
      await signOutGoogleDrive();
      onToast("info", t("تم فصل جلسة Google Drive", "Disconnected Google Drive session"));
    } catch {
      // ignore
    }
  };

  const maybeArchiveFileToDrive = async (
    file: File,
    meta: { candidateName?: string; candidateCode?: string }
  ) => {
    if (!driveState.connected) return null;
    try {
      const archived = await archiveCvToGoogleDrive({
        file,
        candidateName: meta.candidateName,
        candidateCode: meta.candidateCode,
        interactiveSignIn: false,
      });
      return archived;
    } catch (err) {
      onToast(
        "info",
        err instanceof Error
          ? `${t("تم الحفظ بالنظام لكن تعذرت أرشفة Drive:", "Saved locally, Drive archive skipped:")} ${err.message}`
          : t("تعذرت أرشفة الملف تلقائياً في Drive", "Auto-archive to Drive skipped")
      );
      return null;
    }
  };

  // Optional CV upload inside Add Candidate modal (strict zero-hallucination reset!)
  const handleSelectAddFormCv = async (file: File | null) => {
    setForm({ ...EMPTY_CANDIDATE_FORM });
    setAddExtra({ ...EMPTY_CANDIDATE_EXTRA_FIELDS });
    setAddCvFile(file);
    setAddCvBase64(null);
    setAddCvDuplicate(null);
    setAddCvEvidence({});
    setAddCvMissingFields(new Set());
    setAddCvExpSource(null);
    setAddCvExpNote(null);
    setAddCvLanguage("unknown");
    if (!file) return;

    setAddParsing(true);
    try {
      const b64 = await fileToBase64(file);
      setAddCvBase64(b64);
      const res = await apiRequest<{ parsed: ParsedCvResult; duplicate: DuplicateCheckResult }>(
        "/candidates/parse-cv",
        {
          method: "POST",
          body: {
            fileName: file.name,
            mimeType: file.type || "application/octet-stream",
            contentBase64: b64,
          },
        }
      );
      setAddCvDuplicate(res.duplicate);
      if (res.duplicate.exists) {
        onToast(
          "error",
          lang === "ar"
            ? res.duplicate.reasonAr || "تم اكتشاف سيرة ذاتية مكررة"
            : res.duplicate.reasonEn || "Duplicate CV detected"
        );
      } else {
        const p = res.parsed;
        const f = p.fields || p;
        const nextForm = {
          fullName: f.fullName ?? "",
          nationality: f.nationality ?? "",
          profession: f.profession ?? "",
          dateOfBirth: f.dateOfBirth ?? "",
          religion: f.religion ?? "",
          passportNumber: f.passportNumber ?? "",
          experienceYears: f.experienceYears !== null && f.experienceYears !== undefined ? String(f.experienceYears) : "",
          gccExperience: f.gccExperience === true,
          hasVideo: f.hasVideo === true,
          expectedSalarySar: f.expectedSalarySar !== null && f.expectedSalarySar !== undefined ? String(f.expectedSalarySar) : "",
          heightCm: f.heightCm !== null && f.heightCm !== undefined ? String(f.heightCm) : "",
          weightKg: f.weightKg !== null && f.weightKg !== undefined ? String(f.weightKg) : "",
          skills: Array.isArray(f.skills) && f.skills.length > 0 ? f.skills.join("، ") : "",
          cvSource: "",
          cvMarkdown: p.markdown ?? p.markdownContent ?? "",
        };
        const missing = new Set<string>();
        const checkKeys = [
          "fullName",
          "nationality",
          "profession",
          "dateOfBirth",
          "religion",
          "passportNumber",
          "experienceYears",
          "expectedSalarySar",
          "heightCm",
          "weightKg",
          "skills",
        ] as const;
        for (const k of checkKeys) {
          if (!String(nextForm[k] ?? "").trim()) {
            missing.add(k);
          }
        }
        setForm(nextForm);
        setAddExtra({
          ...EMPTY_CANDIDATE_EXTRA_FIELDS,
          email: typeof f.email === "string" ? f.email : "",
          phone: typeof f.phone === "string" ? f.phone : "",
          whatsapp: typeof f.phone === "string" ? f.phone : "",
        });
        setAddCvEvidence(p.evidence || {});
        setAddCvMissingFields(missing);
        setAddCvExpSource(p.experienceSource ?? null);
        setAddCvExpNote(p.experienceCalculationNote ?? null);
        setAddCvLanguage(p.language ?? "unknown");
        onToast(
          "info",
          t(
            "تم استخراج الحقول المؤكدة فقط وترك غير المذكور فارغاً للتدقيق اليدوي",
            "Verified fields extracted only; unmentioned fields left blank for manual entry"
          )
        );
      }
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تحليل الملف المرفق", "Failed to parse attached CV"));
    } finally {
      setAddParsing(false);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (addCvDuplicate?.exists) {
      onToast("error", t("تم منع الحفظ لوجود سيرة ذاتية مكررة", "Blocked due to duplicate CV"));
      return;
    }
    setAddSaving(true);
    try {
      let driveInfo = null;
      if (addCvFile) {
        driveInfo = await maybeArchiveFileToDrive(addCvFile, { candidateName: form.fullName });
      }
      const createRes = await apiRequest<{ candidate?: { id: string } }>("/candidates", {
        method: "POST",
        skipOfflineQueue: true,
        body: {
          ...form,
          experienceYears: form.experienceYears.trim() ? Number(form.experienceYears) : null,
          expectedSalarySar: form.expectedSalarySar.trim() ? Number(form.expectedSalarySar) : null,
          heightCm: form.heightCm.trim() ? Number(form.heightCm) : null,
          weightKg: form.weightKg.trim() ? Number(form.weightKg) : null,
          skills: mergeSkillsWithChips(form.skills, addExtra.selectedSkills),
          ...buildCandidateExtraPayload(addExtra),
          cvMarkdown: form.cvMarkdown.trim() || undefined,
          cvFile:
            addCvFile && addCvBase64
              ? {
                  fileName: addCvFile.name,
                  mimeType: addCvFile.type || "application/octet-stream",
                  contentBase64: addCvBase64,
                  driveFileId: driveInfo?.driveFileId || null,
                  driveWebViewLink: driveInfo?.driveWebViewLink || null,
                  driveAccountEmail: driveInfo?.driveAccountEmail || null,
                }
              : null,
        },
      });
      const createdId = createRes?.candidate?.id;
      if (createdId && addPortfolioFiles.length > 0) {
        for (const pFile of addPortfolioFiles.slice(0, 12)) {
          try {
            const pB64 = await fileToBase64(pFile);
            await apiRequest("/documents/upload", {
              method: "POST",
              body: {
                entityType: "CANDIDATE",
                entityId: createdId,
                docType: "PORTFOLIO",
                fileName: pFile.name,
                mimeType: pFile.type || "application/octet-stream",
                contentBase64: pB64,
              },
            });
          } catch {
            // Continue uploading remaining portfolio media files
          }
        }
      }
      setShowAdd(false);
      resetAddCandidateModal();
      onToast(
        "success",
        driveInfo
          ? t("تم إضافة المرشح وأرشفة السيرة الذاتية في Google Drive بنجاح", "Candidate saved & CV archived to Google Drive")
          : t("تم إضافة المرشح وتشفير رقم الجواز بنجاح", "Candidate created with encrypted passport")
      );
      await load(true);
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر إضافة المرشح", "Create failed"));
    } finally {
      setAddSaving(false);
    }
  };

  const openEditModal = (cand: EnrichedCandidate) => {
    setEditTarget(cand);
    setEditForm({
      fullName: cand.fullName,
      nationality: cand.nationality || "",
      profession: cand.profession || "",
      dateOfBirth: cand.dateOfBirth || "",
      religion: cand.religion || "",
      passportNumber: "",
      experienceYears: cand.experienceYears !== undefined && cand.experienceYears !== null ? String(cand.experienceYears) : "",
      gccExperience: Boolean(cand.gccExperience),
      skills: (cand.skills || []).join("، "),
      expectedSalarySar: cand.salaryMasked || !cand.expectedSalarySar ? "" : String(cand.expectedSalarySar),
      heightCm: cand.heightCm ? String(cand.heightCm) : "",
      weightKg: cand.weightKg ? String(cand.weightKg) : "",
      cvSource: cand.sourceMasked ? "" : (cand.cvSource || ""),
      hasVideo: Boolean(cand.hasVideo),
      status: cand.status,
      cvMarkdown: cand.cvMarkdown || "",
    });
    const hydratedExtra = readCandidateExtraFields(cand);
    if (cand.sourceMasked) {
      hydratedExtra.phone = "";
      hydratedExtra.whatsapp = "";
      hydratedExtra.email = "";
      hydratedExtra.emergencyContactName = "";
      hydratedExtra.emergencyContactRelation = "";
      hydratedExtra.emergencyContactPhone = "";
    }
    setEditExtra(hydratedExtra);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setEditSaving(true);
    try {
      const payload: Record<string, unknown> = {
        fullName: editForm.fullName,
        nationality: editForm.nationality,
        profession: editForm.profession,
        dateOfBirth: editForm.dateOfBirth,
        religion: editForm.religion,
        experienceYears:
          editForm.experienceYears.trim() && Number.isFinite(Number(editForm.experienceYears))
            ? Number(editForm.experienceYears)
            : 0,
        gccExperience: editForm.gccExperience,
        skills: mergeSkillsWithChips(editForm.skills, editExtra.selectedSkills),
        heightCm:
          editForm.heightCm.trim() && Number.isFinite(Number(editForm.heightCm))
            ? Number(editForm.heightCm)
            : null,
        weightKg:
          editForm.weightKg.trim() && Number.isFinite(Number(editForm.weightKg))
            ? Number(editForm.weightKg)
            : null,
        hasVideo: editForm.hasVideo,
        cvMarkdown: editForm.cvMarkdown,
        ...buildCandidateExtraPayload(editExtra),
      };
      if (rbac.hideSponsorDetails || editTarget.sourceMasked) {
        delete payload.phone;
        delete payload.whatsapp;
        delete payload.email;
        delete payload.emergencyContactName;
        delete payload.emergencyContactRelation;
        delete payload.emergencyContactPhone;
      }
      if (!rbac.hideFinancialAmounts && editForm.expectedSalarySar.trim()) {
        payload.expectedSalarySar = Number(editForm.expectedSalarySar) || 1500;
      }
      if (!rbac.hideSponsorDetails && editForm.cvSource.trim()) {
        payload.cvSource = editForm.cvSource.trim();
      }
      if (editForm.passportNumber.trim()) {
        payload.passportNumber = editForm.passportNumber.trim();
      }
      if (editTarget.status !== "RESERVED" && editTarget.status !== "HIRED") {
        payload.status = editForm.status;
      }

      await apiRequest(`/candidates/${editTarget.id}`, {
        method: "PATCH",
        body: payload,
      });
      setEditTarget(null);
      onToast("success", t("تم تحديث بيانات المرشح والسيرة الذاتية بنجاح", "Candidate details & CV updated"));
      await load();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تحديث بيانات المرشح", "Update failed"));
    } finally {
      setEditSaving(false);
    }
  };

  const handleToggleHidden = async (cand: EnrichedCandidate) => {
    setTogglingVisibilityId(cand.id);
    try {
      const nextHidden = !Boolean(cand.isHidden);
      await apiRequest(`/candidates/${cand.id}/visibility`, {
        method: "PATCH",
        body: { isHidden: nextHidden },
      });
      onToast(
        "info",
        nextHidden
          ? t(
              `تم إخفاء المرشح (${cand.fullName}) من قوائم المطابقة النشطة بدون حذفه`,
              `Hidden (${cand.fullName}) from active matching lists without deleting`
            )
          : t(
              `تم إظهار المرشح (${cand.fullName}) وإعادته إلى قوائم المطابقة`,
              `Unhidden (${cand.fullName}) and restored to active lists`
            )
      );
      await load();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تحديث حالة الظهور", "Failed to toggle visibility"));
    } finally {
      setTogglingVisibilityId(null);
    }
  };

  const handleProposeClient = async (cand: EnrichedCandidate, match: CandidateMatchingClient) => {
    const key = `${cand.id}:${match.requestId}:${match.lineItemId}`;
    setProposingKey(key);
    try {
      const res = await apiRequest<{ offer: { code: string } }>(`/candidates/${cand.id}/propose-client`, {
        method: "POST",
        body: {
          requestId: match.requestId,
          lineItemId: match.lineItemId,
        },
      });
      onToast(
        "success",
        t(
          `تم ترشيح (${cand.fullName}) بنجاح للعميل (${match.customerName}) على الطلب ${match.requestCode} — رقم العرض ${res.offer.code}`,
          `Proposed (${cand.fullName}) to (${match.customerName}) on ${match.requestCode} — Offer ${res.offer.code}`
        )
      );
      await load();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تنفيذ الترشيح للعميل", "Failed to propose candidate"));
    } finally {
      setProposingKey(null);
    }
  };

  const handleDeleteCandidate = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleting(true);
    try {
      await apiRequest(`/candidates/${target.id}`, {
        method: "DELETE",
        skipOfflineQueue: true,
      });
      setDeleteTarget(null);
      setCandidates((prev) => prev.filter((c) => c.id !== target.id));
      onToast(
        "info",
        t(
          `تم نقل المرشح (${target.fullName}) إلى سلة المهملات`,
          `Moved candidate (${target.fullName}) to Recycle Bin`
        )
      );
      await load(true);
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر حذف المرشح", "Delete failed"));
    } finally {
      setDeleting(false);
    }
  };

  const handleEval = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evalTarget) return;
    try {
      await apiRequest(`/candidates/${evalTarget.id}/internal-interview`, {
        method: "POST",
        body: {
          score: Number(evalForm.score),
          notes: evalForm.notes,
          decision: evalForm.decision,
        },
      });
      setEvalTarget(null);
      setEvalForm({ score: "88", notes: "", decision: "AVAILABLE_FOR_MATCHING" });
      onToast("success", t("تم اعتماد تقييم المقابلة الداخلية", "Internal interview evaluation saved"));
      await load();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر حفظ التقييم", "Evaluation failed"));
    }
  };

  const handleRevealPassport = async (candidateId: string) => {
    try {
      const res = await apiRequest<{ passportNumber: string }>(`/candidates/${candidateId}/reveal-passport`, {
        method: "POST",
      });
      setRevealedPassports((prev) => ({ ...prev, [candidateId]: res.passportNumber }));
      onToast("info", t("تم كشف رقم الجواز وتسجيل الوصول في سجل التدقيق الأمني", "Passport revealed & logged in audit trail"));
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("غير مصرح بكشف الجواز", "Unauthorized"));
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadTarget || selectedFiles.length === 0) return;
    setUploadingDoc(true);
    try {
      let lastDriveInfo = null;
      for (const file of selectedFiles.slice(0, 12)) {
        const contentBase64 = await fileToBase64(file);
        let driveInfo = null;
        if (docType === "CV") {
          driveInfo = await maybeArchiveFileToDrive(file, {
            candidateName: uploadTarget.fullName,
            candidateCode: uploadTarget.code,
          });
          lastDriveInfo = driveInfo;
        }
        await apiRequest("/documents/upload", {
          method: "POST",
          body: {
            entityType: "CANDIDATE",
            entityId: uploadTarget.id,
            docType,
            fileName: file.name,
            mimeType: file.type || "application/octet-stream",
            contentBase64,
            driveFileId: driveInfo?.driveFileId || null,
            driveWebViewLink: driveInfo?.driveWebViewLink || null,
            driveAccountEmail: driveInfo?.driveAccountEmail || null,
          },
        });
      }
      setUploadTarget(null);
      setSelectedFiles([]);
      onToast(
        "success",
        lastDriveInfo
          ? t("تم رفع السيرة الذاتية وأرشفتها في Google Drive بنجاح", "CV uploaded & archived to Google Drive")
          : selectedFiles.length > 1
            ? t(`تم رفع ${selectedFiles.length} ملفات في الخزنة المحمية بنجاح`, `${selectedFiles.length} files stored in protected vault`)
            : t("تم رفع المستند في الخزنة المحمية بنجاح", "Document stored in protected vault")
      );
      await load();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("فشل رفع المستند", "Upload failed"));
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleDownloadDoc = async (doc: ProtectedDocument) => {
    try {
      await downloadProtectedFile(`/documents/${doc.id}/download`, doc.fileName);
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر تحميل المستند", "Download failed"));
    }
  };

  const safeCandidates = useMemo(() => (Array.isArray(candidates) ? candidates : []), [candidates]);
  const safeDocuments = useMemo(() => (Array.isArray(documents) ? documents : []), [documents]);

  // Distinct dropdown options derived from scoped candidates
  const professionOptions = useMemo(() => extractUniqueValues(safeCandidates, (c) => c.profession), [safeCandidates]);
  const nationalityOptions = useMemo(() => extractUniqueValues(safeCandidates, (c) => c.nationality), [safeCandidates]);
  const religionOptions = useMemo(() => extractUniqueValues(safeCandidates, (c) => c.religion), [safeCandidates]);

  const docsByCandidateId = useMemo(() => {
    const map = new Map<string, ProtectedDocument[]>();
    for (const d of safeDocuments) {
      const arr = map.get(d.entityId) || [];
      arr.push(d);
      map.set(d.entityId, arr);
    }
    for (const q of syncState.queue || []) {
      if (!q.deferredVerify || q.status === "REJECTED") continue;
      const dv = q.deferredVerify;
      const arr = map.get(dv.candidateId) || [];
      const alreadyPresent = arr.some((d) => d.fileName === dv.fileName && d.verificationStatus === "pending_ai_verification");
      if (!alreadyPresent) {
        arr.unshift({
          id: `offline-${q.id}`,
          entityType: "CANDIDATE",
          entityId: dv.candidateId,
          docType: (dv.docType as ProtectedDocument["docType"]) || "OTHER",
          fileName: dv.fileName,
          mimeType: dv.mimeType,
          sizeBytes: Math.round((dv.contentBase64.length * 3) / 4),
          verificationStatus: "pending_ai_verification",
          uploadedByUserId: q.userId,
          createdAt: q.createdAt,
        });
        map.set(dv.candidateId, arr);
      }
    }
    return map;
  }, [safeDocuments, syncState.queue]);

  // Tab counts
  const counts = useMemo(() => {
    let active = 0;
    let available = 0;
    let reserved = 0;
    let hired = 0;
    let underReview = 0;
    let hidden = 0;
    for (const c of safeCandidates) {
      if (c.isHidden) {
        hidden++;
        continue;
      }
      active++;
      if (c.status === "AVAILABLE_FOR_MATCHING") available++;
      if (c.status === "RESERVED") reserved++;
      if (c.status === "HIRED") hired++;
      if (c.status === "UNDER_REVIEW") underReview++;
    }
    return {
      allCvs: safeCandidates.length,
      active,
      available,
      reserved,
      hired,
      underReview,
      hidden,
    };
  }, [safeCandidates]);

  const pipelineCounts = useMemo(() => {
    let incomingQr = 0;
    let rawFiles = 0;
    let approvedMatching = 0;
    let rejected = 0;
    let rejectedQr = 0;
    for (const c of safeCandidates) {
      if (c.isHidden) continue;
      const stage: CandidatePipelineStage = c.pipelineStage || "APPROVED_MATCHING";
      if (stage === "REJECTED_QR") {
        rejectedQr += 1;
      } else if (stage === "REJECTED_INTERNALLY" || c.status === "REJECTED_INTERNALLY") {
        rejected += 1;
      } else if (stage === "INCOMING_QR") {
        incomingQr += 1;
      } else if (stage === "RAW_FILES") {
        rawFiles += 1;
      } else if (stage === "APPROVED_MATCHING") {
        approvedMatching += 1;
      }
    }
    return { incomingQr, rawFiles, approvedMatching, rejected, rejectedQr };
  }, [safeCandidates]);

  const filteredCandidates = useMemo(() => {
    if (navFilter?.highlight) {
      const highlighted = safeCandidates.filter((c) => matchesHighlight([c.id, c.code], navFilter.highlight));
      if (highlighted.length > 0) return highlighted;
    }
    const base = filterCandidates(safeCandidates, filter);
    if (filter.tab === "AVAILABLE_FOR_MATCHING") {
      return [...base].sort((a, b) => (b.internalInterviewScore ?? 0) - (a.internalInterviewScore ?? 0));
    }
    if (navFilter?.role && base.length === 0) {
      return safeCandidates.filter((c) => matchesRoleFilter(c.profession, navFilter.role!, navFilter.roleAliases));
    }
    return base;
  }, [safeCandidates, filter, navFilter]);

  const previewModalCandidate = useMemo(() => {
    if (!previewModalState) return null;
    return safeCandidates.find((c) => c.id === previewModalState.candidateId) || null;
  }, [safeCandidates, previewModalState]);

  const fullProfileCandidate = useMemo(() => {
    if (!fullProfileCandidateId) return null;
    return safeCandidates.find((c) => c.id === fullProfileCandidateId) || null;
  }, [safeCandidates, fullProfileCandidateId]);

  const hasActiveSecondaryFilters =
    filter.search.trim() !== "" ||
    filter.profession !== "ALL" ||
    filter.nationality !== "ALL" ||
    filter.religion !== "ALL" ||
    filter.gccExperience !== "ALL" ||
    filter.hasVideo !== "ALL";

  const tabs: Array<{ key: CandidatesTabKey; label: string; count: number; icon?: React.ReactNode }> = [
    {
      key: "ALL_CVS",
      label: t("ملفات السيرة الذاتية الكل", "All CVs"),
      count: counts.allCvs,
      icon: <FileCode2 className="w-3.5 h-3.5" />,
    },
    {
      key: "RAW_FILES",
      label: t("الملفات الخام", "Raw Files"),
      count: pipelineCounts.rawFiles,
    },
    ...(canViewMatching
      ? [
          {
            key: "AVAILABLE_FOR_MATCHING" as CandidatesTabKey,
            label: t("متاح للمطابقة", "Available"),
            count: pipelineCounts.approvedMatching,
          },
        ]
      : []),
    {
      key: "INCOMING_QR",
      label: t("طلبات الوارد (QR)", "Incoming QR"),
      count: pipelineCounts.incomingQr,
    },
    ...(canManageRejected
      ? [
          {
            key: "REJECTED" as CandidatesTabKey,
            label: t("المرشحون الملغيون", "Rejected Candidates"),
            count: pipelineCounts.rejected,
          },
          {
            key: "REJECTED_QR" as CandidatesTabKey,
            label: t("الملفات المرفوضة (QR)", "Rejected QR (48h)"),
            count: pipelineCounts.rejectedQr,
          },
        ]
      : []),
    {
      key: "RESERVED",
      label: t("محجوز", "Reserved"),
      count: counts.reserved,
    },
    {
      key: "HIRED",
      label: t("تم التوظيف والتسليم", "Hired & Delivered"),
      count: counts.hired,
    },
    {
      key: "UNDER_REVIEW",
      label: t("قيد المراجعة", "Under Review"),
      count: counts.underReview,
    },
    {
      key: "HIDDEN",
      label: t("المخفية", "Hidden"),
      count: counts.hidden,
      icon: <EyeOff className="w-3.5 h-3.5" />,
    },
  ];

  return (
    <div className="space-y-3">
      <PageHeader
        title={t("إدارة المرشحين والخزنة المحمية", "Candidates & Protected Vault")}
        subtitle={t(
          "بوابة الفرز الثلاثية، المعاينة الفورية للوثائق، الرفع الجماعي إلى Markdown، وحماية مشفرة للخزنة.",
          "3-stage verification pipeline, instant document preview, bulk Markdown upload, and encrypted vault."
        )}
        actions={
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
            {canManage && (
              <span data-guide-id="cand-excel-actions" className="contents sm:inline-flex sm:flex-wrap sm:items-center sm:gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    void exportStyledExcel({
                      filename: "wasit-candidates",
                      sheetName: "المرشحون",
                      title: "قائمة المرشحين — وسيط التعاون",
                      columns: CANDIDATE_EXCEL_COLUMNS,
                      rows: filteredCandidates as unknown as Record<string, unknown>[],
                    }).then(() => onToast("success", t("تم تصدير المرشحين بصيغة Excel (.xlsx)", "Candidates exported to Excel")))
                  }
                  className={`${BTN_SECONDARY} w-full sm:w-auto`}
                >
                  <FileSpreadsheet className="w-4 h-4 text-teal-700 shrink-0" />
                  <span className="truncate">{t("تصدير Excel", "Export Excel")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowExcelImport(true)}
                  className={`${BTN_SECONDARY} w-full sm:w-auto`}
                >
                  <Upload className="w-4 h-4 text-teal-700 shrink-0" />
                  <span className="truncate">{t("استيراد Excel", "Import Excel")}</span>
                </button>
              </span>
            )}
            {canManage && (
              <button
                type="button"
                data-guide-id="cand-qr-upload"
                onClick={() => setQrIntakeOpen(true)}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-xl border border-[#0F766E]/30 bg-[#0F766E]/10 hover:bg-[#0F766E]/15 text-[#0F766E] text-xs font-extrabold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t("توليد QR للرفع", "Upload QR")}</span>
              </button>
            )}
            <button
              type="button"
              data-guide-id="cand-upload-cv"
              onClick={() => setShowBatchCv(true)}
              className={`${BTN_TEAL} w-full sm:w-auto ${!canManage ? "col-span-2 sm:col-span-1" : ""}`}
            >
              <FolderUp className="w-4 h-4 shrink-0" />
              <span className="sm:hidden truncate">{t("رفع سيرة / مجلد", "Upload CV")}</span>
              <span className="hidden sm:inline">{t("رفع سيرة ذاتية / مجلد كامل (Markdown)", "Upload CV / Folder (Markdown)")}</span>
            </button>
            {canManage && (
              <button
                type="button"
                data-guide-id="cand-add-manual"
                onClick={() => {
                  resetAddCandidateModal();
                  setShowAdd(true);
                }}
                className={`${BTN_PRIMARY} col-span-2 sm:col-span-1 w-full sm:w-auto`}
              >
                <UserPlus className="w-4 h-4 shrink-0" />
                <span>{t("إضافة مرشح يدوياً", "Add Candidate")}</span>
              </button>
            )}
          </div>
        }
      />

      {/* Compact Auto-Synced Office Email Google Drive Bar (Strictly Office Owner / General Manager Only) */}
      {canEditDriveSync && (
        <div className="bg-white rounded-2xl border border-slate-200 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 shadow-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-extrabold">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span>{t(`مزامنة تلقائية نشطة · ${driveSyncEmail}`, `Auto-Sync Active · ${driveSyncEmail}`)}</span>
            </span>
            {canEditDriveSync && !editingDriveEmail && (
              <button
                type="button"
                onClick={() => {
                  setDriveEmailDraft(driveSyncEmail);
                  setEditingDriveEmail(true);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 text-[11px] font-semibold"
              >
                <Pencil className="w-3 h-3" />
                <span>{t("تعديل البريد", "Edit Email")}</span>
              </button>
            )}
            {canEditDriveSync && editingDriveEmail && (
              <form onSubmit={(e) => void handleSaveDriveSyncEmail(e)} className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
                <input
                  type="email"
                  dir="ltr"
                  required
                  value={driveEmailDraft}
                  onChange={(e) => setDriveEmailDraft(e.target.value)}
                  className="px-2 py-1 rounded-lg border border-slate-200 text-xs font-mono min-w-0 flex-1 sm:w-48 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
                />
                <button
                  type="submit"
                  disabled={savingDriveEmail}
                  className="px-2.5 py-1 rounded-lg bg-[#0F766E] text-white text-[11px] font-bold disabled:opacity-60"
                >
                  {savingDriveEmail ? t("حفظ...", "Saving...") : t("حفظ", "Save")}
                </button>
                <button
                  type="button"
                  onClick={() => setEditingDriveEmail(false)}
                  className="px-2 py-1 rounded-lg border border-slate-200 text-[11px] text-slate-600"
                >
                  {t("إلغاء", "Cancel")}
                </button>
              </form>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!driveState.connected ? (
            <GoogleSignInButton
              onClick={() => void handleConnectDrive()}
              loading={driveConnecting}
              label={
                driveConnecting
                  ? t("جارٍ الربط...", "Connecting...")
                  : t("ربط Google Drive", "Connect Google Drive")
              }
            />
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{t(`متصل · ${driveState.email || driveSyncEmail}`, `Connected · ${driveState.email || driveSyncEmail}`)}</span>
              </span>
              <button
                type="button"
                onClick={() => void handleDisconnectDrive()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 text-slate-600 hover:text-rose-700 text-[11px] font-semibold transition-colors"
              >
                <LogOut className="w-3 h-3" />
                <span>{t("فصل الربط", "Disconnect")}</span>
              </button>
            </div>
          )}
        </div>
      </div>
      )}

      {/* RBAC Enforcement Notice (Country Scope or Field Masking) */}
      {(rbac.countryScope || rbac.hideFinancialAmounts || rbac.hideSponsorDetails) && (
        <div className="bg-amber-50/90 border border-amber-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center gap-2.5 text-xs text-amber-900">
          <Shield className="w-4 h-4 text-[#C9A227] shrink-0" />
          <span className="font-bold">{t("نطاق الصلاحيات النشط:", "Active Access Scope:")}</span>
          {rbac.countryScope && (
            <span className="px-2 py-0.5 rounded-md bg-white border border-amber-300 font-bold text-[#0F2933]">
              {t("نطاق بلد المندوب:", "Delegate Country:")} {rbac.countryScope}
            </span>
          )}
          {rbac.hideFinancialAmounts && (
            <span className="px-2 py-0.5 rounded-md bg-white border border-amber-300 font-semibold">
              {t("الرواتب والمبالغ المالية محجوبة", "Salaries & Financial Amounts Masked")}
            </span>
          )}
          {rbac.hideSponsorDetails && (
            <span className="px-2 py-0.5 rounded-md bg-white border border-amber-300 font-semibold">
              {t("مصادر السير الذاتية والوكالات الخارجية محجوبة", "External CV Sources Masked")}
            </span>
          )}
        </div>
      )}

      {/* All CVs + Status Tabs Strip (Zero "Duplicate Files" tab/section!) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3 space-y-3 shadow-xs">
        <div data-guide-id="cand-status-tabs" className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 sm:flex-wrap">
          {tabs.map((tab) => {
            const active = filter.tab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilter((prev) => ({ ...prev, tab: tab.key }))}
                className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? tab.key === "ALL_CVS"
                      ? "bg-teal-700 text-white shadow-sm"
                      : tab.key === "HIDDEN"
                        ? "bg-slate-600 text-white shadow-sm"
                        : "bg-teal-700 text-white shadow-sm"
                    : "bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200/80"
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                <span
                  className={`font-mono text-[10px] px-1.5 py-0.5 rounded-md ${
                    active ? "bg-white/20 text-white" : "bg-white text-slate-600 border border-slate-200"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Multi-Criteria Filter Bar */}
        <div data-guide-id="cand-filter-bar" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 pt-1 border-t border-slate-100">
          {/* Smart Search */}
          <div className="lg:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
            <input
              type="text"
              value={filter.search}
              onChange={(e) => setFilter((prev) => ({ ...prev, search: e.target.value }))}
              placeholder={t(
                "ابحث بالاسم، الكود، المهنة، المهارات، أو نص السيرة المفرّغة...",
                "Search name, code, profession, skills, or Markdown CV..."
              )}
              className={`${INPUT_CLS} ps-9`}
            />
          </div>

          {/* Profession */}
          <div className="lg:col-span-2">
            <SmartCombobox
              value={filter.profession}
              onChange={(v) => setFilter((prev) => ({ ...prev, profession: v || "ALL" }))}
              options={[
                { value: "ALL", label: t("كل المهن / الوظائف", "All Professions") },
                ...professionOptions.map((prof) => ({ value: prof, label: prof })),
              ]}
              placeholder={t("كل المهن / الوظائف", "All Professions")}
            />
          </div>

          {/* Nationality */}
          <div className="lg:col-span-2">
            <SmartCombobox
              value={filter.nationality}
              onChange={(v) => setFilter((prev) => ({ ...prev, nationality: v || "ALL" }))}
              options={[
                { value: "ALL", label: t("كل الجنسيات", "All Nationalities") },
                ...nationalityOptions.map((nat) => ({ value: nat, label: nat })),
              ]}
              placeholder={t("كل الجنسيات", "All Nationalities")}
            />
          </div>

          {/* Religion */}
          <div className="lg:col-span-2">
            <SmartCombobox
              value={filter.religion}
              onChange={(v) => setFilter((prev) => ({ ...prev, religion: v || "ALL" }))}
              options={[
                { value: "ALL", label: t("كل الديانات", "All Religions") },
                ...religionOptions.map((rel) => ({ value: rel, label: rel })),
              ]}
              placeholder={t("كل الديانات", "All Religions")}
            />
          </div>

          {/* Quick Boolean Toggles: GCC Experience & Intro Video */}
          <div className="lg:col-span-2 grid grid-cols-2 sm:flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                setFilter((prev) => ({
                  ...prev,
                  gccExperience: prev.gccExperience === "YES" ? "ALL" : "YES",
                }))
              }
              className={`min-h-[40px] sm:min-h-[36px] flex-1 inline-flex items-center justify-center gap-1 px-2 py-2 rounded-xl sm:rounded-lg border text-[11px] font-bold transition-colors ${
                filter.gccExperience === "YES"
                  ? "bg-amber-500 text-white border-amber-500"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-amber-50"
              }`}
              title={t("خبرة خليجية فقط", "Prior GCC Experience Only")}
            >
              <Award className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t("خليج", "GCC")}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setFilter((prev) => ({
                  ...prev,
                  hasVideo: prev.hasVideo === "YES" ? "ALL" : "YES",
                }))
              }
              className={`min-h-[40px] sm:min-h-[36px] flex-1 inline-flex items-center justify-center gap-1 px-2 py-2 rounded-xl sm:rounded-lg border text-[11px] font-bold transition-colors ${
                filter.hasVideo === "YES"
                  ? "bg-indigo-600 text-white border-indigo-600"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-indigo-50"
              }`}
              title={t("يتوفر فيديو تعريفي فقط", "Intro Video Available Only")}
            >
              <Video className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t("فيديو", "Video")}</span>
            </button>
          </div>
        </div>

        {/* Filter Status Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-1">
          <div className="flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-[#0F766E]" />
            <span>
              {t(
                `عرض ${filteredCandidates.length} من أصل ${candidates.length} سيرة مرشح — انقر مرة لفتح البطاقة، ومرتين لتثبيتها.`,
                `Showing ${filteredCandidates.length} of ${candidates.length} candidates — click once to open card, double-click to pin.`
              )}
            </span>
          </div>
          {hasActiveSecondaryFilters && (
            <button
              type="button"
              onClick={() => setFilter((prev) => ({ ...INITIAL_CANDIDATES_FILTER, tab: prev.tab }))}
              className="inline-flex items-center gap-1 text-[#0F766E] hover:underline font-bold"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{t("إعادة ضبط الفلاتر", "Reset Filters")}</span>
            </button>
          )}
        </div>
      </div>

      {/* Candidate Cards List (Full-Width) */}
      {filteredCandidates.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8">
          <EmptyState
            message={
              filter.tab === "HIDDEN"
                ? t("لا يوجد مرشحون مخفيون حالياً.", "No hidden candidates found.")
                : t(
                    "لا توجد سجلات مرشحين مطابقة لمعايير البحث أو التصفية الحالية.",
                    "No candidate profiles match your current search or filter criteria."
                  )
            }
          />
          <div className="flex justify-center mt-4">
            <button type="button" onClick={() => setShowBatchCv(true)} className={BTN_TEAL}>
              <FileUp className="w-4 h-4" />
              <span>{t("رفع سير ذاتية جديدة الآن", "Upload New CVs Now")}</span>
            </button>
          </div>
        </div>
      ) : (
        <div
          ref={candResultsRef}
          data-wasit-results-container="true"
          className={`space-y-2.5 scroll-mt-20 rounded-2xl ${candGlowActive ? "wasit-target-highlight" : ""}`}
        >
          {filteredCandidates.map((cand) => {
            const stage: CandidatePipelineStage = cand.pipelineStage || "APPROVED_MATCHING";
            const isHighlighted = matchesHighlight([cand.id, cand.code], navFilter?.highlight);
            return (
              <div key={cand.id} data-focus-target={`candidate:${cand.id}`} data-entity-id={cand.id} data-wasit-entity-id={cand.code} data-wasit-entity-code={cand.id} className="rounded-2xl">
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-slate-50 border border-b-0 border-slate-200 rounded-t-2xl text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`px-2 py-0.5 rounded-full font-extrabold ${
                        cand.inExternalProcedures
                          ? "bg-teal-100 text-teal-800"
                          : stage === "REJECTED_INTERNALLY" || cand.status === "REJECTED_INTERNALLY" || stage === "REJECTED_QR"
                            ? "bg-rose-100 text-rose-800"
                            : stage === "INCOMING_QR"
                              ? "bg-amber-100 text-amber-800"
                              : stage === "RAW_FILES"
                                ? "bg-sky-100 text-sky-800"
                                : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {cand.inExternalProcedures
                        ? t("الإجراءات الخارجية", "External Procedures")
                        : stage === "REJECTED_QR"
                          ? t("مرفوض (QR)", "Rejected QR")
                          : stage === "REJECTED_INTERNALLY" || cand.status === "REJECTED_INTERNALLY"
                            ? t("ملغي / مرفوض داخلياً", "Rejected Internally")
                            : stage === "INCOMING_QR"
                              ? t("طلبات الوارد (QR)", "Incoming QR")
                              : stage === "RAW_FILES"
                                ? t("الملفات الخام (بانتظار اعتماد الإدارة)", "Raw Files (Pending Approval)")
                                : t("متاح للمطابقة", "Available for Matching")}
                    </span>
                    {stage === "REJECTED_QR" && cand.autoDeleteAt && (
                      <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 font-bold border border-rose-200">
                        {t(
                          `يُحذف تلقائياً خلال ${Math.max(1, Math.ceil((new Date(cand.autoDeleteAt).getTime() - Date.now()) / 3600000))} ساعة`,
                          `Auto-deletes in ${Math.max(1, Math.ceil((new Date(cand.autoDeleteAt).getTime() - Date.now()) / 3600000))}h`
                        )}
                      </span>
                    )}
                    {cand.uploadedByDelegateName && (
                      <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-bold border border-indigo-200">
                        {t(`مندوب: ${cand.uploadedByDelegateName}`, `Delegate: ${cand.uploadedByDelegateName}`)}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {canManage && stage === "INCOMING_QR" && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleQrDecision(cand, "ACCEPT_TO_RAW")}
                          className="px-2 py-0.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-bold"
                        >
                          {t("قبول ← الملفات الخام", "Accept to Raw")}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleQrDecision(cand, "REJECT")}
                          className="px-2 py-0.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold"
                        >
                          {t("رفض", "Reject")}
                        </button>
                      </>
                    )}
                    {stage === "RAW_FILES" && cand.status !== "REJECTED_INTERNALLY" && !canConductInternalInterview && (
                      <span className="px-2.5 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 font-bold">
                        {t("⏳ بانتظار اعتماد الإدارة", "⏳ Awaiting Management Approval")}
                      </span>
                    )}
                    {(stage === "REJECTED_QR" || stage === "REJECTED_INTERNALLY" || cand.status === "REJECTED_INTERNALLY") &&
                      canManageRejected && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleRestoreCandidate(cand)}
                            className="px-2.5 py-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                          >
                            {stage === "REJECTED_QR"
                              ? t("استعادة إلى طلبات الوارد QR", "Restore to Incoming QR")
                              : t("استعادة إلى الملفات الخام", "Restore to Raw Files")}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handlePermanentDeleteCandidate(cand)}
                            className="px-2.5 py-0.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold"
                          >
                            {t("حذف نهائي", "Delete Permanently")}
                          </button>
                        </>
                      )}
                    <button
                      type="button"
                      onClick={() => {
                        setTrackingQrCandidate(cand);
                        setTrackingEmailInput(cand.email || "");
                        setTrackingEmailError(false);
                      }}
                      className="px-2 py-0.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold"
                    >
                      {t("QR المتابعة", "Tracking QR")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFullProfileCandidateId(cand.id)}
                      className="px-2.5 py-0.5 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold"
                    >
                      {t("فتح ملف المرشح", "Open Profile")}
                    </button>
                  </div>
                </div>
                {stage === "RAW_FILES" && cand.status !== "REJECTED_INTERNALLY" && canConductInternalInterview && (
                  <div className="px-3 py-2 bg-slate-50/70 border border-b-0 border-slate-200">
                    <InternalInterviewActions
                      candidate={cand}
                      canConduct={canConductInternalInterview}
                      onToast={onToast}
                      onRefresh={() => void load()}
                    />
                  </div>
                )}
                {(stage === "REJECTED_QR" || stage === "REJECTED_INTERNALLY" || cand.status === "REJECTED_INTERNALLY") &&
                  cand.rejectionReason && (
                    <div className="px-3 py-2 bg-rose-50/80 border border-b-0 border-rose-200 text-[11px] text-rose-800 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong>{t("سبب الرفض:", "Rejection Reason:")}</strong> {cand.rejectionReason}
                      </span>
                      <span className="text-[10px] text-rose-600">
                        {cand.rejectedByName ? `${t("بواسطة:", "By:")} ${cand.rejectedByName}` : ""}
                        {cand.rejectedAt ? ` · ${cand.rejectedAt.slice(0, 16).replace("T", " ")}` : ""}
                      </span>
                    </div>
                  )}
                <CompactCandidateCard
                  candidate={cand}
                  open={activeExpandedId === cand.id}
                  pinned={pinnedIds.has(cand.id)}
                  onOpenFinanceAccount={(c) =>
                    onNavigate?.("finance", { tab: "candidate_accounts", highlight: c.code } as NavigationFilter)
                  }
                  onToggleExpand={() => handleToggleCardExpand(cand.id)}
                  onTogglePin={() => handleToggleCardPin(cand.id)}
                  documents={docsByCandidateId.get(cand.id) || []}
                  revealedPassport={revealedPassports[cand.id]}
                  rbac={rbac}
                  lang={lang}
                  canManage={canManage}
                  canPropose={canPropose}
                  canRevealPassport={canRevealPassport}
                  canViewMatching={canViewMatchingSuggestions}
                  isHighlighted={isHighlighted}
                  proposingKey={proposingKey}
                  togglingVisibility={togglingVisibilityId === cand.id}
                  onEdit={openEditModal}
                  onPrint={(c) => setPrintTarget(c)}
                  onToggleHidden={(c) => void handleToggleHidden(c)}
                  onDelete={(c) => setDeleteTarget(c)}
                  onViewMarkdown={(c) => setMarkdownTarget(c)}
                  onShareClientSafe={(c) => setShareTarget(c)}
                  onRevealPassport={(id) => void handleRevealPassport(id)}
                  onEvaluate={(c) => {
                    setEvalTarget(c);
                    setEvalForm({
                      score: String(c.internalInterviewScore ?? 88),
                      notes: c.internalInterviewNotes || "",
                      decision: "AVAILABLE_FOR_MATCHING",
                    });
                  }}
                  onUploadDoc={(c) => {
                    setUploadTarget(c);
                    setDocType("CV");
                    setSelectedFiles([]);
                  }}
                  onDownloadDoc={(doc) => void handleDownloadDoc(doc)}
                  onDeleteDoc={(doc) => void handleDeleteDoc(doc)}
                  onPreviewFiles={(c, initialDocId) =>
                    setPreviewModalState({ candidateId: c.id, initialDocId: initialDocId || null })
                  }
                  onQuickUploadDoc={(c, docTypeArg, file) => void handleQuickUploadDoc(c, docTypeArg, file)}
                  onMultiAutoUpload={(c, files) => void handleMultiAutoUpload(c, files)}
                  onProposeClient={(c, m) => void handleProposeClient(c, m)}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Multi-File & Full-Folder CV Upload + Individual Markdown Parsing Modal */}
      <BatchCvUploadModal
        open={showBatchCv}
        lang={lang}
        driveConnected={driveState.connected}
        driveEmail={driveState.email}
        onArchiveToDrive={async (file) => {
          const archived = await maybeArchiveFileToDrive(file, {});
          if (!archived) return null;
          return {
            driveFileId: archived.driveFileId,
            driveWebViewLink: archived.driveWebViewLink,
            driveAccountEmail: archived.driveAccountEmail,
          };
        }}
        onClose={() => setShowBatchCv(false)}
        onSuccess={async (msg) => {
          onToast("success", msg);
          setFilter((prev) => ({ ...prev, tab: "ALL_CVS" }));
          await load();
        }}
      />

      {/* Safe React Markdown Preview Modal */}
      <CandidateMarkdownModal
        open={Boolean(markdownTarget)}
        candidate={markdownTarget}
        lang={lang}
        canManage={canManage}
        onClose={() => setMarkdownTarget(null)}
        onEdit={(c) => openEditModal(c)}
      />

      {/* Client-Safe Share Modal (Omits Passport, External Source & Internal Codes) */}
      <CandidateShareModal
        open={Boolean(shareTarget)}
        candidate={shareTarget}
        office={office}
        hideFinancialAmounts={rbac.hideFinancialAmounts}
        lang={lang}
        portfolioCount={
          shareTarget
            ? safeDocuments.filter((d) => d.entityId === shareTarget.id && d.docType === "PORTFOLIO").length
            : 0
        }
        onClose={() => setShareTarget(null)}
      />

      {/* Dual-Mode Print Modal (Internal Full vs Client-Safe with Office Logo/Stamp) */}
      <CandidatePrintModal
        open={Boolean(printTarget)}
        candidate={printTarget}
        revealedPassport={printTarget ? revealedPassports[printTarget.id] : undefined}
        office={office}
        rbac={rbac}
        lang={lang}
        portfolioCount={
          printTarget
            ? safeDocuments.filter((d) => d.entityId === printTarget.id && d.docType === "PORTFOLIO").length
            : 0
        }
        onClose={() => setPrintTarget(null)}
      />

      {/* Add Candidate Modal (with optional CV Upload & auto-fill) */}
      <Modal
        open={showAdd}
        onClose={() => {
          setShowAdd(false);
          resetAddCandidateModal();
        }}
        title={t("تسجيل مرشح جديد", "Register New Candidate")}
        subtitle={t(
          "يمكنك رفع السيرة الذاتية داخل النموذج لتعبئة الحقول وتفريغ Markdown تلقائياً وأرشفتها في Google Drive.",
          "Attach a CV directly inside this form to auto-fill details, generate Markdown, and archive to Google Drive."
        )}
        maxWidth="max-w-5xl"
      >
        <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="sm:col-span-2 lg:col-span-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3 py-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="min-w-0">
                <span className="text-xs font-bold text-[#0F2933] block">
                  {t("إرفاق السيرة الذاتية للمرشح (اختياري — استخراج تلقائي)", "Attach Candidate CV (Optional — Auto-Fill)")}
                </span>
                {addParsing && (
                  <span className="text-[11px] font-semibold text-[#0F766E]">
                    {t("جارٍ قراءة وتفريغ الملف...", "Parsing file...")}
                  </span>
                )}
              </div>
              <input
                type="file"
                accept=".pdf,.docx,.doc,.txt,.csv,.png,.jpg,.jpeg,.webp"
                onChange={(e) => void handleSelectAddFormCv(e.target.files?.[0] || null)}
                className={`${INPUT_CLS} sm:max-w-sm py-1.5 text-xs`}
              />
            </div>
            {addCvDuplicate?.exists && (
              <div className="mt-1.5 text-xs font-semibold text-rose-700 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{lang === "ar" ? addCvDuplicate.reasonAr : addCvDuplicate.reasonEn}</span>
              </div>
            )}
          </div>

          {(() => {
            const renderAddHint = (key: keyof ParsedCvEvidence, val: string) => {
              if (!addCvFile) return null;
              const isMissing = addCvMissingFields.has(key) && !val.trim();
              const ev = addCvEvidence[key];
              if (isMissing) {
                return (
                  <span className="mt-1 inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                    {t("غير مذكور في الملف - يتطلب إدخالاً يدوياً", "Not mentioned in file - manual entry required")}
                  </span>
                );
              }
              if (ev) {
                return (
                  <span
                    title={ev}
                    className="mt-1 block truncate rounded-md border border-emerald-200/80 bg-emerald-50/70 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800"
                  >
                    {t("دليل:", "Evidence:")} «{ev}»
                  </span>
                );
              }
              return null;
            };

            return (
              <>
                <div className="sm:col-span-2 lg:col-span-2">
                  <Field label={t("الاسم الكامل", "Full Name")} htmlFor="add-candidate-fullName" required>
                    <input
                      id="add-candidate-fullName"
                      name="fullName"
                      required
                      className={INPUT_CLS}
                      placeholder={t("أدخل الاسم الكامل...", "Enter full name...")}
                      value={form.fullName}
                      onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                    />
                    {renderAddHint("fullName", form.fullName)}
                  </Field>
                </div>
                <Field label={t("الجنسية", "Nationality")} htmlFor="add-candidate-nationality">
                  <SmartCombobox
                    id="add-candidate-nationality"
                    name="nationality"
                    allowCustom
                    value={form.nationality}
                    onChange={(v) => setForm({ ...form, nationality: v })}
                    options={WORLD_NATIONALITIES}
                    placeholder={t("غير محدد / اختر الدولة...", "Not specified / Select country...")}
                  />
                  {renderAddHint("nationality", form.nationality)}
                </Field>
                <Field label={t("المهنة", "Profession")} htmlFor="add-candidate-profession">
                  <SmartCombobox
                    id="add-candidate-profession"
                    name="profession"
                    allowCustom
                    value={form.profession}
                    onChange={(v) => setForm({ ...form, profession: v })}
                    options={professionsCatalog}
                    placeholder={t("غير محدد / اختر المهنة...", "Not specified / Select profession...")}
                  />
                  {renderAddHint("profession", form.profession)}
                </Field>

                <div className="sm:col-span-2 lg:col-span-4">
                  <BeautyServiceTypeField
                    profession={form.profession}
                    secondaryProfession={addExtra.secondaryProfession}
                    value={addExtra.serviceDeliveryType}
                    onChange={(next) => setAddExtra((prev) => ({ ...prev, serviceDeliveryType: next }))}
                    lang={lang}
                  />
                </div>

                <Field label={t("تاريخ الميلاد", "Date of Birth")} htmlFor="add-candidate-dob">
                  <LatinDateInput
                    id="add-candidate-dob"
                    name="dateOfBirth"
                    value={form.dateOfBirth}
                    onChange={(val) => setForm({ ...form, dateOfBirth: val })}
                  />
                  {renderAddHint("dateOfBirth", form.dateOfBirth)}
                </Field>
                <Field label={t("الديانة", "Religion")} htmlFor="add-candidate-religion">
                  <SmartCombobox
                    id="add-candidate-religion"
                    name="religion"
                    allowCustom
                    value={form.religion}
                    onChange={(v) => setForm({ ...form, religion: v })}
                    options={CANDIDATE_RELIGIONS}
                    placeholder={t("غير محدد / اختر الديانة...", "Not specified / Select religion...")}
                  />
                  {renderAddHint("religion", form.religion)}
                </Field>
                <Field label={t("رقم جواز السفر", "Passport Number")} htmlFor="add-candidate-passportNumber">
                  <input
                    id="add-candidate-passportNumber"
                    name="passportNumber"
                    dir="ltr"
                    placeholder={t("غير محدد", "Not specified")}
                    className={`${INPUT_CLS} font-mono`}
                    value={form.passportNumber}
                    onChange={(e) => setForm({ ...form, passportNumber: e.target.value })}
                  />
                  {renderAddHint("passportNumber", form.passportNumber)}
                </Field>

                <Field label={t("الراتب المتوقع (ر.س)", "Expected Salary (SAR)")} htmlFor="add-candidate-salary">
                  <Input
                    id="add-candidate-salary"
                    name="expectedSalarySar"
                    type="number"
                    inputMode="decimal"
                    placeholder={t("غير محدد — أدخل يدوياً", "Not specified — enter manually")}
                    className="font-mono"
                    value={form.expectedSalarySar}
                    onChange={(e) => setForm({ ...form, expectedSalarySar: e.target.value })}
                  />
                  {renderAddHint("expectedSalarySar", form.expectedSalarySar)}
                </Field>
                <Field label={t("سنوات الخبرة", "Experience Years")} htmlFor="add-candidate-experience">
                  <Input
                    id="add-candidate-experience"
                    name="experienceYears"
                    type="number"
                    step="0.1"
                    inputMode="decimal"
                    placeholder={t("غير محدد — أدخل يدوياً", "Not specified — enter manually")}
                    className="font-mono"
                    value={form.experienceYears}
                    onChange={(e) => setForm({ ...form, experienceYears: e.target.value })}
                  />
                  {renderAddHint("experienceYears", form.experienceYears)}
                  {addCvExpSource && addCvExpNote && form.experienceYears.trim() && (
                    <span className="mt-1 block text-[10px] font-medium text-sky-700">
                      {addCvExpSource === "CALCULATED_FROM_DATES"
                        ? t("محسوب من تواريخ العمل:", "Calculated from dates:")
                        : t("مذكور صراحة:", "Explicitly stated:")}{" "}
                      {addCvExpNote}
                    </span>
                  )}
                </Field>
                <Field label={t("الطول (سم — اختياري)", "Height (cm — optional)")} htmlFor="add-candidate-height">
                  <Input
                    id="add-candidate-height"
                    name="heightCm"
                    type="number"
                    inputMode="numeric"
                    placeholder={t("غير محدد", "Not specified")}
                    className="font-mono"
                    value={form.heightCm}
                    onChange={(e) => setForm({ ...form, heightCm: e.target.value })}
                  />
                  {renderAddHint("heightCm", form.heightCm)}
                </Field>
                <Field label={t("الوزن (كجم — اختياري)", "Weight (kg — optional)")} htmlFor="add-candidate-weight">
                  <Input
                    id="add-candidate-weight"
                    name="weightKg"
                    type="number"
                    inputMode="numeric"
                    placeholder={t("غير محدد", "Not specified")}
                    className="font-mono"
                    value={form.weightKg}
                    onChange={(e) => setForm({ ...form, weightKg: e.target.value })}
                  />
                  {renderAddHint("weightKg", form.weightKg)}
                </Field>

                <Field label={t("مصدر السيرة الذاتية", "CV Source")} htmlFor="add-candidate-cvSource">
                  <input
                    id="add-candidate-cvSource"
                    name="cvSource"
                    placeholder={t("أدخل مصدر السيرة الذاتية...", "Enter CV source...")}
                    className={INPUT_CLS}
                    value={form.cvSource}
                    onChange={(e) => setForm({ ...form, cvSource: e.target.value })}
                  />
                </Field>
                <div className="sm:col-span-2 lg:col-span-3">
                  <Field label={t("المهارات (مفصولة بفاصلة)", "Skills (comma separated)")} htmlFor="add-candidate-skills">
                    <input
                      id="add-candidate-skills"
                      name="skills"
                      placeholder={t("غير مذكور في الملف — أضف المهارات يدوياً", "Not mentioned — enter skills manually")}
                      className={INPUT_CLS}
                      value={form.skills}
                      onChange={(e) => setForm({ ...form, skills: e.target.value })}
                    />
                    {renderAddHint("skills", form.skills)}
                  </Field>
                </div>

                <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center gap-6 py-0.5">
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      name="gccExperience"
                      checked={form.gccExperience}
                      onChange={(e) => setForm({ ...form, gccExperience: e.target.checked })}
                    />
                    <span>{t("خبرة عمل سابقة في الخليج", "Prior GCC Experience")}</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      name="hasVideo"
                      checked={form.hasVideo}
                      onChange={(e) => setForm({ ...form, hasVideo: e.target.checked })}
                    />
                    <span>{t("يتوفر فيديو تعريفي", "Intro Video Available")}</span>
                  </label>
                </div>

                <div className="sm:col-span-2 lg:col-span-4">
                  <CandidateExtraFieldsSection
                    value={addExtra}
                    onChange={setAddExtra}
                    lang={lang}
                    defaultOpen
                    profession={form.profession}
                    hideBeautyServiceType
                  />
                </div>

                <div className="sm:col-span-2 lg:col-span-4 rounded-xl border border-teal-200 bg-teal-50/40 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#0F2933]">
                      {t("الأعمال السابقة (صور / فيديو تعريفي — اختياري)", "Previous Work Portfolio (Photos / Video — Optional)")}
                    </span>
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0d645d] text-white text-xs font-bold cursor-pointer transition">
                      <span>{t("إرفاق صور أو فيديو", "Attach Photos / Video")}</span>
                      <input
                        type="file"
                        multiple
                        accept="image/*,video/*,.mp4,.mov,.webm,.jpg,.jpeg,.png,.webp"
                        className="hidden"
                        onChange={(e) => {
                          const picked = Array.from(e.target.files || []);
                          e.target.value = "";
                          if (picked.length > 0) {
                            setAddPortfolioFiles((prev) => [...prev, ...picked].slice(0, 12));
                          }
                        }}
                      />
                    </label>
                  </div>
                  {addPortfolioFiles.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {addPortfolioFiles.map((f, idx) => (
                        <span
                          key={`${f.name}-${idx}`}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-teal-200 px-2 py-1 text-[11px] font-semibold text-[#0F2933]"
                        >
                          <span className="max-w-[180px] truncate">{f.name}</span>
                          <button
                            type="button"
                            onClick={() => setAddPortfolioFiles((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-rose-600 hover:text-rose-800 cursor-pointer font-bold"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      {t(
                        "تُحفظ الصور ومقاطع الفيديو تلقائياً في تبويب «الأعمال السابقة» ضمن مستندات الخزنة المحمية لتعرض للعميل عند الترشيح.",
                        "Photos and videos are automatically stored under Portfolio in Protected Vault Documents."
                      )}
                    </p>
                  )}
                </div>

                <div className="sm:col-span-2 lg:col-span-4">
                  <Field
                    label={t(
                      "التفريغ النصي للسيرة الذاتية (Markdown بلغته الأصلية — اختياري)",
                      "Original-Language CV Markdown (Optional)"
                    )}
                    htmlFor="add-candidate-cvMarkdown"
                  >
                    <textarea
                      id="add-candidate-cvMarkdown"
                      name="cvMarkdown"
                      rows={3}
                      dir={addCvLanguage === "en" ? "ltr" : "auto"}
                      className={`${INPUT_CLS} font-mono text-xs resize-y`}
                      placeholder={t("يُعرض النص المفرّغ بلغته الأصلية دون إضافة بيانات غير موجودة...", "Shows transcribed original-language text with zero fabricated data...")}
                      value={form.cvMarkdown}
                      onChange={(e) => setForm({ ...form, cvMarkdown: e.target.value })}
                    />
                  </Field>
                </div>
                <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAdd(false);
                      resetAddCandidateModal();
                    }}
                    className={BTN_SECONDARY}
                  >
                    {t("إلغاء", "Cancel")}
                  </button>
                  <button
                    id="add-candidate-submit-btn"
                    type="submit"
                    disabled={addSaving || addParsing || Boolean(addCvDuplicate?.exists)}
                    className={BTN_TEAL}
                  >
                    {addSaving ? t("جارٍ الحفظ...", "Saving...") : t("حفظ المرشح", "Save Candidate")}
                  </button>
                </div>
              </>
            );
          })()}
        </form>
      </Modal>

      {/* Edit Candidate Modal (Wide 4-Column Layout for Zero Desktop Scroll) */}
      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={t("تعديل بيانات المرشح والسيرة المفرّغة", "Edit Candidate & Parsed CV")}
        subtitle={editTarget ? `${editTarget.fullName} (${editTarget.code})` : ""}
        maxWidth="max-w-5xl"
      >
        <form onSubmit={handleSaveEdit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="sm:col-span-2 lg:col-span-2">
            <Field label={t("الاسم الكامل", "Full Name")} required>
              <input
                required
                className={INPUT_CLS}
                value={editForm.fullName}
                onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
              />
            </Field>
          </div>
          <Field label={t("الجنسية", "Nationality")} required>
            <SmartCombobox
              required
              allowCustom
              value={editForm.nationality}
              onChange={(v) => setEditForm({ ...editForm, nationality: v })}
              options={WORLD_NATIONALITIES}
              placeholder={t("ابحث عن الدولة / الجنسية...", "Search country...")}
            />
          </Field>
          <Field label={t("المهنة", "Profession")} required>
            <SmartCombobox
              required
              allowCustom
              value={editForm.profession}
              onChange={(v) => setEditForm({ ...editForm, profession: v })}
              options={professionsCatalog}
              placeholder={t("ابحث أو اختر المهنة...", "Search profession...")}
            />
          </Field>

          <div className="sm:col-span-2 lg:col-span-4">
            <BeautyServiceTypeField
              profession={editForm.profession}
              secondaryProfession={editExtra.secondaryProfession}
              value={editExtra.serviceDeliveryType}
              onChange={(next) => setEditExtra((prev) => ({ ...prev, serviceDeliveryType: next }))}
              lang={lang}
            />
          </div>

          <Field label={t("تاريخ الميلاد", "Date of Birth")} required>
            <LatinDateInput
              required
              value={editForm.dateOfBirth}
              onChange={(val) => setEditForm({ ...editForm, dateOfBirth: val })}
            />
          </Field>
          <Field label={t("الديانة", "Religion")}>
            <SmartCombobox
              allowCustom
              value={editForm.religion}
              onChange={(v) => setEditForm({ ...editForm, religion: v })}
              options={CANDIDATE_RELIGIONS}
              placeholder={t("غير محدد / اختر الديانة...", "Not specified / Select religion...")}
            />
          </Field>
          <Field label={t("رقم جواز جديد (اختياري)", "New Passport (optional)")}>
            <input
              dir="ltr"
              className={`${INPUT_CLS} font-mono`}
              placeholder={editTarget?.passportMasked || ""}
              value={editForm.passportNumber}
              onChange={(e) => setEditForm({ ...editForm, passportNumber: e.target.value })}
            />
          </Field>

          {!rbac.hideFinancialAmounts && (
            <Field label={t("الراتب المتوقع (ر.س)", "Expected Salary (SAR)")} required>
              <Input
                required
                type="number"
                inputMode="decimal"
                className="font-mono"
                value={editForm.expectedSalarySar}
                onChange={(e) => setEditForm({ ...editForm, expectedSalarySar: e.target.value })}
              />
            </Field>
          )}
          <Field label={t("سنوات الخبرة", "Experience Years")} required>
            <Input
              required
              type="number"
              inputMode="numeric"
              className="font-mono"
              value={editForm.experienceYears}
              onChange={(e) => setEditForm({ ...editForm, experienceYears: e.target.value })}
            />
          </Field>
          <Field label={t("الطول (سم — اختياري)", "Height (cm — optional)")}>
            <Input
              type="number"
              inputMode="numeric"
              placeholder={t("مثلاً: 162", "e.g., 162")}
              className="font-mono"
              value={editForm.heightCm}
              onChange={(e) => setEditForm({ ...editForm, heightCm: e.target.value })}
            />
          </Field>
          <Field label={t("الوزن (كجم — اختياري)", "Weight (kg — optional)")}>
            <Input
              type="number"
              inputMode="numeric"
              placeholder={t("مثلاً: 58", "e.g., 58")}
              className="font-mono"
              value={editForm.weightKg}
              onChange={(e) => setEditForm({ ...editForm, weightKg: e.target.value })}
            />
          </Field>

          {editTarget && editTarget.status !== "RESERVED" && editTarget.status !== "HIRED" && (
            <Field label={t("حالة المرشح", "Candidate Status")}>
              <select
                className={INPUT_CLS}
                value={editForm.status}
                onChange={(e) => setEditForm({ ...editForm, status: e.target.value as CandidateRecord["status"] })}
              >
                <option value="AVAILABLE_FOR_MATCHING">{t("متاح للمطابقة", "Available for Matching")}</option>
                <option value="UNDER_REVIEW">{t("قيد المراجعة", "Under Review")}</option>
                <option value="REJECTED_INTERNALLY">{t("مرفوض داخلياً", "Rejected Internally")}</option>
                <option value="WITHDRAWN">{t("منسحب", "Withdrawn")}</option>
              </select>
            </Field>
          )}
          {!rbac.hideSponsorDetails && (
            <Field label={t("مصدر السيرة الذاتية", "CV Source")} required>
              <input
                required
                className={INPUT_CLS}
                value={editForm.cvSource}
                onChange={(e) => setEditForm({ ...editForm, cvSource: e.target.value })}
              />
            </Field>
          )}
          <div className="sm:col-span-2 lg:col-span-2">
            <Field label={t("المهارات (مفصولة بفاصلة)", "Skills (comma separated)")}>
              <input
                className={INPUT_CLS}
                value={editForm.skills}
                onChange={(e) => setEditForm({ ...editForm, skills: e.target.value })}
              />
            </Field>
          </div>

          <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center gap-6 py-0.5">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={editForm.gccExperience}
                onChange={(e) => setEditForm({ ...editForm, gccExperience: e.target.checked })}
              />
              <span>{t("خبرة خليجية سابقة", "Prior GCC Experience")}</span>
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={editForm.hasVideo}
                onChange={(e) => setEditForm({ ...editForm, hasVideo: e.target.checked })}
              />
              <span>{t("يتوفر فيديو تعريفي", "Intro Video Available")}</span>
            </label>
          </div>

          <div className="sm:col-span-2 lg:col-span-4">
            <CandidateExtraFieldsSection
              value={editExtra}
              onChange={setEditExtra}
              lang={lang}
              defaultOpen
              profession={editForm.profession}
              hideBeautyServiceType
              hidePersonalAndContact={Boolean(rbac.hideSponsorDetails || editTarget?.sourceMasked)}
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-4">
            <Field label={t("نص السيرة الذاتية المفرّغة (Markdown)", "Parsed CV Content (Markdown)")}>
              <textarea
                rows={3}
                className={`${INPUT_CLS} font-mono text-xs leading-relaxed resize-y`}
                value={editForm.cvMarkdown}
                onChange={(e) => setEditForm({ ...editForm, cvMarkdown: e.target.value })}
              />
            </Field>
          </div>
          <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={() => setEditTarget(null)} className={BTN_SECONDARY}>
              {t("إلغاء", "Cancel")}
            </button>
            <button type="submit" disabled={editSaving} className={BTN_TEAL}>
              {editSaving ? t("جارٍ الحفظ...", "Saving...") : t("حفظ التعديلات", "Save Changes")}
            </button>
          </div>
        </form>
      </Modal>

      {/* Internal Interview Modal */}
      <Modal
        open={Boolean(evalTarget)}
        onClose={() => setEvalTarget(null)}
        title={t("تقييم المقابلة الداخلية للمرشح", "Internal Interview Evaluation")}
        subtitle={evalTarget ? `${evalTarget.fullName} (${evalTarget.code})` : ""}
      >
        <form onSubmit={handleEval} className="space-y-4">
          <Field label={t("درجة التقييم (من 100)", "Score (0-100)")} required>
            <Input
              type="number"
              inputMode="numeric"
              required
              className="font-mono"
              value={evalForm.score}
              onChange={(e) => setEvalForm({ ...evalForm, score: e.target.value })}
            />
          </Field>
          <Field label={t("قرار التقييم", "Decision")} required>
            <select
              className={INPUT_CLS}
              value={evalForm.decision}
              onChange={(e) =>
                setEvalForm({
                  ...evalForm,
                  decision: e.target.value as "AVAILABLE_FOR_MATCHING" | "REJECTED_INTERNALLY",
                })
              }
            >
              <option value="AVAILABLE_FOR_MATCHING">{t("إتاحة للمطابقة", "Approve for Matching")}</option>
              <option value="REJECTED_INTERNALLY">{t("رفض داخلي", "Reject Internally")}</option>
            </select>
          </Field>
          <Field label={t("ملاحظات المقابلة", "Interview Notes")} required>
            <textarea
              required
              rows={3}
              className={INPUT_CLS}
              value={evalForm.notes}
              onChange={(e) => setEvalForm({ ...evalForm, notes: e.target.value })}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEvalTarget(null)} className={BTN_SECONDARY}>
              {t("إلغاء", "Cancel")}
            </button>
            <button type="submit" className={BTN_PRIMARY}>
              {t("اعتماد النتيجة", "Save Decision")}
            </button>
          </div>
        </form>
      </Modal>

      {/* Upload Protected Document Modal */}
      <Modal
        open={Boolean(uploadTarget)}
        onClose={() => setUploadTarget(null)}
        title={t("رفع مستند إلى الخزنة المحمية", "Upload to Protected Vault")}
        subtitle={uploadTarget ? `${uploadTarget.fullName} (${uploadTarget.code})` : ""}
      >
        <form onSubmit={handleUpload} className="space-y-4">
          <InlineAlert tone="info">
            {t(
              "تُفحص السير الذاتية تلقائياً وتُؤرشف في Google Drive عند الربط، مع تسجيل كامل في سجل التدقيق.",
              "CVs are validated, auto-archived to Google Drive when connected, and logged in the audit trail."
            )}
          </InlineAlert>
          <Field label={t("نوع المستند", "Document Type")} required>
            <select
              className={INPUT_CLS}
              value={docType}
              disabled={!canManage}
              onChange={(e) => {
                setDocType(e.target.value as CandidateDocumentType);
                setSelectedFiles([]);
              }}
            >
              <option value="CV">{t("سيرة ذاتية", "CV / Resume")}</option>
              {canManage && <option value="PASSPORT">{t("صورة جواز سفر", "Passport Copy")}</option>}
              {canManage && <option value="PHOTO">{t("صورة شخصية", "Personal Photo")}</option>}
              {canManage && <option value="PORTFOLIO">{t("الأعمال السابقة (صور / فيديو)", "Portfolio (Photos / Video)")}</option>}
              {canManage && <option value="VIDEO">{t("فيديو تعريفي", "Intro Video")}</option>}
              {canManage && <option value="EXPERIENCE_CERT">{t("شهادة خبرة", "Experience Certificate")}</option>}
              {canManage && <option value="DRIVING_LICENSE">{t("رخصة قيادة", "Driving License")}</option>}
              {canManage && <option value="POLICE_CLEARANCE">{t("خلو السوابق", "Police Clearance")}</option>}
              {canManage && <option value="MEDICAL">{t("تقرير فحص طبي", "Medical Report")}</option>}
              {canManage && <option value="OTHER">{t("مستند آخر", "Other")}</option>}
            </select>
          </Field>
          <Field
            label={
              docType === "PORTFOLIO"
                ? t("اختر صوراً أو مقاطع فيديو للأعمال السابقة (يمكن تحديد عدة ملفات)", "Select portfolio photos or videos (multiple allowed)")
                : t("اختر الملف (PDF / PNG / JPG / DOCX — بحد أقصى 5MB)", "Select File (max 5MB)")
            }
            required
          >
            <input
              type="file"
              required
              multiple={docType === "PORTFOLIO"}
              accept={
                docType === "PORTFOLIO" || docType === "VIDEO"
                  ? "image/*,video/*,.mp4,.mov,.webm,.jpg,.jpeg,.png,.webp"
                  : ".pdf,.png,.jpg,.jpeg,.webp,.txt,.doc,.docx"
              }
              className={INPUT_CLS}
              onChange={(e) => setSelectedFiles(Array.from(e.target.files || []))}
            />
            {selectedFiles.length > 1 && (
              <div className="mt-1 text-[11px] font-semibold text-teal-800">
                {t(`تم تحديد ${selectedFiles.length} ملفات للرفع`, `${selectedFiles.length} files selected`)}
              </div>
            )}
          </Field>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setUploadTarget(null)} className={BTN_SECONDARY}>
              {t("إلغاء", "Cancel")}
            </button>
            <button type="submit" disabled={uploadingDoc} className={BTN_TEAL}>
              {uploadingDoc ? t("جارٍ الرفع...", "Uploading...") : t("رفع وحفظ آمن", "Upload Securely")}
            </button>
          </div>
        </form>
      </Modal>

      {/* Soft Delete Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        onConfirm={handleDeleteCandidate}
        loading={deleting}
        title={t("تأكيد حذف المرشح", "Confirm Delete Candidate")}
        message={t(
          `هل أنت متأكد من حذف المرشح (${deleteTarget?.fullName || ""})؟ سيتم نقله إلى سلة المهملات ويمكن استعادته لاحقاً.`,
          `Are you sure you want to delete (${deleteTarget?.fullName || ""})? The record will be moved to the Recycle Bin and can be restored later.`
        )}
      />

      {/* Shareable Public QR Intake Generator Modal */}
      <CandidateQrIntakeModal
        open={qrIntakeOpen}
        onClose={() => setQrIntakeOpen(false)}
        intakeTokens={intakeTokens}
        onTokenCreated={() => void load()}
        onToast={onToast}
        publicOrigin={
          typeof window !== "undefined" &&
          (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") &&
          networkOrigin
            ? networkOrigin
            : typeof window !== "undefined"
            ? window.location.origin
            : ""
        }
        t={t}
      />

      {/* Centered Multi-Format Document Preview Modal */}
      <CandidateDocumentPreviewModal
        candidate={previewModalCandidate}
        documents={previewModalCandidate ? docsByCandidateId.get(previewModalCandidate.id) || [] : []}
        initialDocId={previewModalState?.initialDocId}
        lang={lang}
        t={t}
        canManage={canManage}
        canApproveRawToMatching={canApproveRawToMatching}
        onClose={() => setPreviewModalState(null)}
        onDownloadDoc={(doc) => void handleDownloadDoc(doc)}
        onDeleteDoc={(doc) => void handleDeleteDoc(doc)}
        onQrDecision={(c, decision) => void handleQrDecision(c, decision)}
        onApproveMatching={(c) => void handleApproveMatching(c)}
        onQuickUploadDoc={(c, docTypeArg, file) => void handleQuickUploadDoc(c, docTypeArg, file)}
      />

      {/* Dedicated Full Candidate Profile Modal */}
      <CandidateFullProfileModal
        candidate={fullProfileCandidate}
        documents={fullProfileCandidate ? docsByCandidateId.get(fullProfileCandidate.id) || [] : []}
        currentUser={currentUser}
        onClose={() => setFullProfileCandidateId(null)}
        onRefresh={() => void load()}
        onToast={onToast}
        canManage={canManage}
        t={t}
      />

      {/* Privacy-Safe Candidate Tracking QR Modal */}
      <Modal
        open={Boolean(trackingQrCandidate)}
        onClose={() => {
          setTrackingQrCandidate(null);
          setTrackingEmailInput("");
          setTrackingEmailError(false);
        }}
        title={t("رمز QR لمتابعة حالة المرشح (آمن للخصوصية)", "Privacy-Safe Candidate Tracking QR")}
        maxWidth="max-w-md"
      >
        {trackingQrCandidate && (() => {
          const trackToken = trackingQrCandidate.trackingToken || `TRK-${trackingQrCandidate.code}`;
          const browserOrigin = typeof window !== "undefined" ? window.location.origin : "";
          const isLocalBrowser =
            typeof window !== "undefined" &&
            (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");
          let publicOrigin = isLocalBrowser && networkOrigin ? networkOrigin : browserOrigin;
          if (isLocalBrowser && networkOrigin && typeof window !== "undefined" && window.location.port) {
            try {
              const u = new URL(networkOrigin);
              u.port = window.location.port;
              publicOrigin = u.toString().replace(/\/+$/, "");
            } catch {
              // keep networkOrigin
            }
          }
          const trackUrl = `${publicOrigin}/track/${encodeURIComponent(trackToken)}`;
          const waMsg = `مرحباً، يمكنكم متابعة حالة ملف المرشح (${trackingQrCandidate.fullName} - ${trackingQrCandidate.code}) عبر الرابط الآمن التالي:\n${trackUrl}`;

          const handleSendEmail = async () => {
            const targetEmail = trackingEmailInput.trim();
            if (!targetEmail) {
              setTrackingEmailError(true);
              onToast(
                "error",
                t(
                  "لا يوجد بريد مسجل للمرشح في السيرة الذاتية — يرجى إدخال بريد المرشح أولاً",
                  "No candidate email found in CV — please enter the candidate email first"
                )
              );
              return;
            }
            setTrackingEmailError(false);
            setSendingTrackingEmail(true);
            try {
              const res = await apiRequest<{ sent: boolean; email: string }>("/tracking/send-email", {
                method: "POST",
                body: {
                  candidateId: trackingQrCandidate.id,
                  email: targetEmail,
                  trackingUrl: trackUrl,
                },
              });
              onToast(
                "success",
                t(
                  `تم إرسال رابط المتابعة ورمز QR إلى بريد المرشح (${res.email}) بنجاح.`,
                  `Tracking link & QR sent to candidate email (${res.email}).`
                )
              );
            } catch (err) {
              onToast(
                "error",
                err instanceof ApiError ? err.message : t("تعذر إرسال البريد الإلكتروني", "Failed to send email")
              );
            } finally {
              setSendingTrackingEmail(false);
            }
          };

          return (
            <div className="space-y-4 text-center">
              <div className="text-xs font-bold text-[#0F2933]">
                {trackingQrCandidate.fullName} — <span className="font-mono" dir="ltr">{trackingQrCandidate.code}</span>
              </div>
              <div className="flex items-center justify-center">
                <div className="flex items-center justify-center p-4 rounded-2xl bg-white border border-slate-200 shadow-xs">
                  <QrCodeDataImg value={trackUrl} size={240} className="w-52 h-52 block" />
                </div>
              </div>
              <div className="text-[11px] font-mono text-slate-500 break-all" dir="ltr">
                {trackUrl}
              </div>
              <p className="text-[11px] text-slate-500">
                {t(
                  "يعرض هذا الرابط حالة الطلب فقط دون أي بيانات شخصية أو جواز سفر أو مستندات.",
                  "This link displays application status only — zero personal data, passport numbers, or documents."
                )}
              </p>

              {/* Candidate email (auto-filled from CV; highlighted if missing) */}
              <div className="space-y-1 text-start">
                <label className="text-[11px] font-bold text-slate-600">
                  {t("بريد المرشح (مستخرج من السيرة الذاتية)", "Candidate Email (from CV)")}
                </label>
                <input
                  type="email"
                  dir="ltr"
                  value={trackingEmailInput}
                  onChange={(e) => {
                    setTrackingEmailInput(e.target.value);
                    if (trackingEmailError) setTrackingEmailError(false);
                  }}
                  placeholder={t("أدخل بريد المرشح الإلكتروني...", "Enter candidate email...")}
                  className={`${INPUT_CLS} ${
                    trackingEmailError ? "border-rose-500 ring-2 ring-rose-500/25 bg-rose-50/40" : ""
                  }`}
                />
                {trackingEmailError && (
                  <p className="text-[11px] font-semibold text-rose-600">
                    {t(
                      "لا يوجد بريد مسجل للمرشح في السيرة الذاتية — يرجى إدخال بريد المرشح أولاً",
                      "No candidate email found in CV — please enter the candidate email first"
                    )}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(trackUrl);
                    onToast("success", t("تم نسخ رابط المتابعة الآمن.", "Tracking link copied."));
                  }}
                  className={BTN_TEAL}
                >
                  {t("نسخ رابط المتابعة", "Copy Tracking Link")}
                </button>
                <a
                  href={trackUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[#0F2933] text-xs font-bold transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#0F766E]" />
                  <span>{t("فتح الرابط", "Open Link")}</span>
                </a>
                <button
                  type="button"
                  onClick={() => {
                    openWhatsAppStationChat({
                      phone: (trackingQrCandidate as { phone?: string | null }).phone || null,
                      name: trackingQrCandidate.fullName,
                      entityType: "candidate",
                      entityId: trackingQrCandidate.id,
                      entityCode: trackingQrCandidate.code,
                      prefillText: waMsg,
                      onToast,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>{t("إرسال عبر واتساب", "Send via WhatsApp")}</span>
                </button>
                <button
                  type="button"
                  disabled={sendingTrackingEmail}
                  onClick={() => void handleSendEmail()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white text-xs font-bold shadow-sm transition-all duration-150 disabled:opacity-60"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>
                    {sendingTrackingEmail
                      ? t("جارٍ الإرسال...", "Sending...")
                      : t("إرسال عبر البريد تلقائياً", "Auto-Send Email")}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTrackingQrCandidate(null);
                    setTrackingEmailInput("");
                  }}
                  className={BTN_SECONDARY}
                >
                  {t("إغلاق", "Close")}
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Calm Google Drive OAuth Configuration Guide Modal */}
      <Modal
        open={Boolean(driveConfigMissingKeys)}
        onClose={() => setDriveConfigMissingKeys(null)}
        title={t("إعداد ربط Google Drive OAuth 2.0", "Configure Google Drive OAuth 2.0")}
        maxWidth="max-w-md"
      >
        <div className="space-y-3 text-xs text-slate-700">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900 font-semibold leading-relaxed">
            {t(
              "لربط Google Drive بأمان عبر الخادم دون الاعتماد على Firebase، يرجى إضافة مفاتيح Google OAuth 2.0 في ملف البيئة (.env.local) ثم إعادة تشغيل الخادم:",
              "To connect Google Drive securely via server-side OAuth 2.0, add the following keys to .env.local and restart the server:"
            )}
          </div>
          <pre
            dir="ltr"
            className="rounded-xl bg-slate-900 text-emerald-300 p-3 font-mono text-[11px] overflow-x-auto"
          >
            {(driveConfigMissingKeys || ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"])
              .map((k) => `${k}=your_value_here`)
              .join("\n")}
          </pre>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setDriveConfigMissingKeys(null)}
              className={BTN_PRIMARY}
            >
              {t("حسناً", "Understood")}
            </button>
          </div>
        </div>
      </Modal>

      <ExcelImportModal
        open={showExcelImport}
        onClose={() => setShowExcelImport(false)}
        title={t("استيراد المرشحين من Excel / CSV", "Import Candidates from Excel / CSV")}
        templateFilename="wasit-candidates-template"
        sheetName="المرشحون"
        columns={CANDIDATE_EXCEL_COLUMNS}
        onToast={onToast}
        onCommit={async (validRows) => {
          const res = await apiRequest<{ importedCount: number; message: string }>(
            "/excel/import/candidates",
            { method: "POST", body: JSON.stringify({ rows: validRows }) }
          );
          await load();
          return res;
        }}
      />
    </div>
  );
}
