import React, { useRef, useState } from "react";
import { LatinDateInput } from "../ui/LatinDateTimeInput.tsx";
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  FileCode2,
  FileUp,
  FolderUp,
  Loader2,
  Play,
  Trash2,
  UploadCloud,
  XCircle,
} from "lucide-react";
import { apiRequest } from "../../lib/api";
import type { ExperienceCalculationSource, ParsedCvEvidence, ParsedCvResult } from "../../shared/types";
import { STANDARD_RELIGIONS, WORLD_NATIONALITIES } from "../../shared/referenceCatalog.ts";
import { SmartCombobox } from "../ui/SmartCombobox.tsx";
import { CandidateExtraFieldsSection } from "./CandidateExtraFieldsSection.tsx";
import { BeautyServiceTypeField, useProfessionsCatalog } from "./BeautyServiceTypeField.tsx";
import {
  EMPTY_CANDIDATE_EXTRA_FIELDS,
  buildCandidateExtraPayload,
  mergeSkillsWithChips,
  type CandidateExtraFieldsState,
} from "../../shared/candidateIntakeCatalog.ts";
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEAL, Field, INPUT_CLS, InlineAlert, Modal } from "../ui";

const EMPTY_SINGLE_FORM = {
  fullName: "",
  nationality: "",
  profession: "",
  dateOfBirth: "",
  religion: "",
  passportNumber: "",
  expectedSalarySar: "",
  experienceYears: "",
  gccExperience: false,
  hasVideo: false,
  heightCm: "",
  weightKg: "",
  skills: "",
  cvSource: "",
  cvMarkdown: "",
};

const TRACKED_SINGLE_FIELDS = [
  "fullName",
  "nationality",
  "profession",
  "dateOfBirth",
  "religion",
  "passportNumber",
  "expectedSalarySar",
  "experienceYears",
  "heightCm",
  "weightKg",
  "skills",
] as const;

const CANDIDATE_RELIGIONS = STANDARD_RELIGIONS.filter((r) => r.value !== "أي ديانة");

const ALLOWED_CV_EXT_RE = /\.(pdf|docx|doc|txt|csv|png|jpg|jpeg|webp)$/i;
const MAX_FILE_BYTES = 5 * 1024 * 1024;

type QueueItemStatus = "QUEUED" | "PARSING" | "DONE" | "FAILED";

interface BatchQueueItem {
  id: string;
  file: File;
  displayPath: string;
  status: QueueItemStatus;
  reason?: string;
  candidateCode?: string;
  candidateName?: string;
  driveArchived?: boolean;
  markdownPreview?: string;
}

interface GoogleDriveArchiveResult {
  driveFileId: string;
  driveWebViewLink: string | null;
  driveAccountEmail: string | null;
}

interface BatchCvUploadModalProps {
  open: boolean;
  lang: "ar" | "en";
  driveConnected: boolean;
  driveEmail?: string | null;
  onArchiveToDrive?: (file: File, folderName: string) => Promise<GoogleDriveArchiveResult | null>;
  onClose: () => void;
  onSuccess: (summaryMessage: string) => Promise<void> | void;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error("فشل قراءة الملف من الجهاز"));
    reader.readAsDataURL(file);
  });
}

// Recursive FileSystemEntry reader for drag-and-drop folders & subfolders
async function collectFilesFromDataTransfer(dt: DataTransfer): Promise<Array<{ file: File; path: string }>> {
  const results: Array<{ file: File; path: string }> = [];
  const items = Array.from(dt.items || []);

  const readEntry = async (entry: any, prefix: string): Promise<void> => {
    if (!entry) return;
    if (entry.isFile) {
      await new Promise<void>((resolve) => {
        entry.file(
          (f: File) => {
            results.push({ file: f, path: prefix ? `${prefix}/${f.name}` : f.name });
            resolve();
          },
          () => resolve()
        );
      });
    } else if (entry.isDirectory) {
      const dirReader = entry.createReader();
      const readAllChunks = async (): Promise<any[]> => {
        const all: any[] = [];
        while (true) {
          const chunk: any[] = await new Promise((resolve) => {
            dirReader.readEntries(
              (entries: any[]) => resolve(entries || []),
              () => resolve([])
            );
          });
          if (chunk.length === 0) break;
          all.push(...chunk);
        }
        return all;
      };
      const entries = await readAllChunks();
      for (const child of entries) {
        await readEntry(child, prefix ? `${prefix}/${entry.name}` : entry.name);
      }
    }
  };

  let usedEntries = false;
  for (const item of items) {
    const webkitEntry = (item as any).webkitGetAsEntry?.();
    if (webkitEntry) {
      usedEntries = true;
      await readEntry(webkitEntry, "");
    }
  }

  if (!usedEntries) {
    for (const f of Array.from(dt.files || [])) {
      const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
      results.push({ file: f, path: rel });
    }
  }

  return results;
}

export function BatchCvUploadModal({
  open,
  lang,
  driveConnected,
  driveEmail,
  onArchiveToDrive,
  onClose,
  onSuccess,
}: BatchCvUploadModalProps) {
  const t = (ar: string, en: string) => (lang === "ar" ? ar : en);
  const professionsCatalog = useProfessionsCatalog();
  const filesInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const [queue, setQueue] = useState<BatchQueueItem[]>([]);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchFinished, setBatchFinished] = useState(false);

  // Single-file editable review mode (when exactly 1 file is chosen)
  const [singleFile, setSingleFile] = useState<File | null>(null);
  const [singleBase64, setSingleBase64] = useState("");
  const [singleParsing, setSingleParsing] = useState(false);
  const [singleSaving, setSingleSaving] = useState(false);
  const [singleDuplicate, setSingleDuplicate] = useState<{
    exists: boolean;
    reasonAr?: string;
    reasonEn?: string;
  } | null>(null);
  const [singleError, setSingleError] = useState("");
  const [singleForm, setSingleForm] = useState({ ...EMPTY_SINGLE_FORM });
  const [singleEvidence, setSingleEvidence] = useState<ParsedCvEvidence>({});
  const [singleMissingFields, setSingleMissingFields] = useState<Set<string>>(() => new Set());
  const [singleExpSource, setSingleExpSource] = useState<ExperienceCalculationSource>(null);
  const [singleExpNote, setSingleExpNote] = useState<string | null>(null);
  const [singleLanguage, setSingleLanguage] = useState<ParsedCvResult["language"]>("unknown");
  const [singleExtra, setSingleExtra] = useState<CandidateExtraFieldsState>({ ...EMPTY_CANDIDATE_EXTRA_FIELDS });
  const [batchExtra, setBatchExtra] = useState<CandidateExtraFieldsState>({ ...EMPTY_CANDIDATE_EXTRA_FIELDS });
  const [batchIsFolder, setBatchIsFolder] = useState(false);

  const resetSingleMeta = () => {
    setSingleForm({ ...EMPTY_SINGLE_FORM });
    setSingleEvidence({});
    setSingleMissingFields(new Set());
    setSingleExpSource(null);
    setSingleExpNote(null);
    setSingleLanguage("unknown");
    setSingleExtra({ ...EMPTY_CANDIDATE_EXTRA_FIELDS });
  };

  const resetAll = () => {
    setQueue([]);
    setBatchRunning(false);
    setBatchFinished(false);
    setBatchIsFolder(false);
    setBatchExtra({ ...EMPTY_CANDIDATE_EXTRA_FIELDS });
    setSingleFile(null);
    setSingleBase64("");
    setSingleDuplicate(null);
    setSingleError("");
    resetSingleMeta();
  };

  const handleClose = () => {
    if (batchRunning || singleSaving) return;
    resetAll();
    onClose();
  };

  const prepareSingleFile = async (file: File) => {
    setQueue([]);
    setBatchFinished(false);
    setSingleFile(file);
    setSingleBase64("");
    setSingleDuplicate(null);
    setSingleError("");
    // Always wipe previous candidate state before parsing a new CV (zero state leakage!)
    resetSingleMeta();

    if (!ALLOWED_CV_EXT_RE.test(file.name)) {
      setSingleError(t("صيغة الملف غير مدعومة (المسموح: PDF, DOCX, DOC, TXT, صور)", "Unsupported file format"));
      return;
    }
    if (file.size === 0 || file.size > MAX_FILE_BYTES) {
      setSingleError(t("حجم الملف يجب ألا يتجاوز 5 ميجابايت", "File size must be under 5MB"));
      return;
    }

    setSingleParsing(true);
    try {
      const base64 = await readFileAsBase64(file);
      setSingleBase64(base64);
      const res = await apiRequest<{
        parsed: ParsedCvResult;
        duplicate: { exists: boolean; reasonAr?: string; reasonEn?: string };
      }>("/candidates/parse-cv", {
        method: "POST",
        body: {
          fileName: file.name,
          mimeType: file.type || "application/octet-stream",
          contentBase64: base64,
        },
      });
      setSingleDuplicate(res.duplicate);
      const p = res.parsed;
      const f = p.fields || p;
      const nextForm = {
        fullName: f.fullName ?? "",
        nationality: f.nationality ?? "",
        profession: f.profession ?? "",
        dateOfBirth: f.dateOfBirth ?? "",
        religion: f.religion ?? "",
        passportNumber: f.passportNumber ?? "",
        expectedSalarySar: f.expectedSalarySar !== null && f.expectedSalarySar !== undefined ? String(f.expectedSalarySar) : "",
        experienceYears: f.experienceYears !== null && f.experienceYears !== undefined ? String(f.experienceYears) : "",
        gccExperience: f.gccExperience === true,
        hasVideo: f.hasVideo === true,
        heightCm: f.heightCm !== null && f.heightCm !== undefined ? String(f.heightCm) : "",
        weightKg: f.weightKg !== null && f.weightKg !== undefined ? String(f.weightKg) : "",
        skills: Array.isArray(f.skills) && f.skills.length > 0 ? f.skills.join("، ") : "",
        cvSource: "",
        cvMarkdown: p.markdown ?? p.markdownContent ?? "",
      };
      const missing = new Set<string>();
      for (const k of TRACKED_SINGLE_FIELDS) {
        if (!String(nextForm[k] ?? "").trim()) {
          missing.add(k);
        }
      }
      setSingleForm(nextForm);
      setSingleExtra({
        ...EMPTY_CANDIDATE_EXTRA_FIELDS,
        email: typeof f.email === "string" ? f.email : "",
        phone: typeof f.phone === "string" ? f.phone : "",
        whatsapp: typeof f.phone === "string" ? f.phone : "",
      });
      setSingleEvidence(p.evidence || {});
      setSingleMissingFields(missing);
      setSingleExpSource(p.experienceSource ?? null);
      setSingleExpNote(p.experienceCalculationNote ?? null);
      setSingleLanguage(p.language ?? "unknown");
    } catch (err: any) {
      setSingleError(err?.message || t("تعذر قراءة السيرة الذاتية", "Failed to parse CV"));
    } finally {
      setSingleParsing(false);
    }
  };

  const enqueueFiles = async (entries: Array<{ file: File; path: string }>, fromFolder = false) => {
    const validOrReportable = entries.filter((e) => !e.file.name.startsWith("."));
    if (validOrReportable.length === 0) return;

    // If queue is empty and exactly 1 file was chosen, open rich single-file review + Markdown editor
    if (queue.length === 0 && validOrReportable.length === 1 && !batchRunning && !fromFolder) {
      await prepareSingleFile(validOrReportable[0].file);
      return;
    }

    // Multi-file or folder batch mode
    const hasNestedPath = fromFolder || validOrReportable.some((e) => e.path.includes("/"));
    if (hasNestedPath) setBatchIsFolder(true);
    setSingleFile(null);
    setSingleDuplicate(null);
    setSingleError("");
    setBatchFinished(false);

    const nextItems: BatchQueueItem[] = validOrReportable.map((entry, idx) => {
      const unsupported = !ALLOWED_CV_EXT_RE.test(entry.file.name);
      const tooLarge = entry.file.size === 0 || entry.file.size > MAX_FILE_BYTES;
      return {
        id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        file: entry.file,
        displayPath: entry.path || entry.file.name,
        status: unsupported || tooLarge ? "FAILED" : "QUEUED",
        reason: unsupported
          ? t("صيغة غير مدعومة (PDF/DOCX/DOC/TXT/صور فقط)", "Unsupported file type")
          : tooLarge
            ? t("حجم الملف أكبر من 5MB أو فارغ", "File exceeds 5MB or is empty")
            : undefined,
      };
    });

    setQueue((prev) => [...prev, ...nextItems]);
  };

  const handleSaveSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!singleFile || !singleBase64) return;
    setSingleSaving(true);
    setSingleError("");
    try {
      let driveMeta: GoogleDriveArchiveResult | null = null;
      if (driveConnected && onArchiveToDrive) {
        try {
          driveMeta = await onArchiveToDrive(singleFile, "Wasit_Candidates_CVs");
        } catch {
          driveMeta = null;
        }
      }

      await apiRequest("/candidates/upload-cv", {
        method: "POST",
        body: {
          fileName: singleFile.name,
          mimeType: singleFile.type || "application/octet-stream",
          contentBase64: singleBase64,
          fullName: singleForm.fullName.trim() || null,
          nationality: singleForm.nationality.trim() || null,
          profession: singleForm.profession.trim() || null,
          dateOfBirth: singleForm.dateOfBirth.trim() || null,
          religion: singleForm.religion.trim() || null,
          passportNumber: singleForm.passportNumber.trim() || null,
          expectedSalarySar: singleForm.expectedSalarySar.trim() ? Number(singleForm.expectedSalarySar) : null,
          experienceYears: singleForm.experienceYears.trim() ? Number(singleForm.experienceYears) : null,
          gccExperience: singleForm.gccExperience,
          hasVideo: singleForm.hasVideo,
          heightCm: singleForm.heightCm.trim() ? Number(singleForm.heightCm) : null,
          weightKg: singleForm.weightKg.trim() ? Number(singleForm.weightKg) : null,
          skills: mergeSkillsWithChips(singleForm.skills, singleExtra.selectedSkills),
          cvSource: singleForm.cvSource.trim() || null,
          cvMarkdown: singleForm.cvMarkdown.trim() || null,
          ...buildCandidateExtraPayload(singleExtra),
          driveFileId: driveMeta?.driveFileId || null,
          driveWebViewLink: driveMeta?.driveWebViewLink || null,
          driveAccountEmail: driveMeta?.driveAccountEmail || driveEmail || null,
        },
      });

      const msg = driveMeta?.driveFileId
        ? t(
            "تم تفريغ السيرة الذاتية إلى Markdown وإضافتها إلى (ملفات السيرة الذاتية الكل) وأرشفتها في Google Drive.",
            "CV parsed to Markdown, added to All CVs, and archived to Google Drive."
          )
        : t(
            "تم تفريغ السيرة الذاتية إلى Markdown وإضافتها مباشرة إلى (ملفات السيرة الذاتية الكل).",
            "CV parsed to Markdown and added directly to All CVs."
          );
      resetAll();
      await onSuccess(msg);
      onClose();
    } catch (err: any) {
      setSingleError(err?.message || t("فشل حفظ السيرة الذاتية", "Failed to save CV"));
    } finally {
      setSingleSaving(false);
    }
  };

  const runBatchUpload = async () => {
    const pending = queue.filter((q) => q.status === "QUEUED");
    if (pending.length === 0) return;

    setBatchRunning(true);
    setBatchFinished(false);
    let addedCount = 0;
    let failedCount = 0;

    for (const item of pending) {
      setQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: "PARSING", reason: undefined } : q))
      );

      try {
        const base64 = await readFileAsBase64(item.file);
        let driveMeta: GoogleDriveArchiveResult | null = null;
        if (driveConnected && onArchiveToDrive) {
          try {
            driveMeta = await onArchiveToDrive(item.file, "Wasit_Candidates_CVs");
          } catch {
            driveMeta = null;
          }
        }

        const batchDefaultsPayload = buildCandidateExtraPayload(batchExtra, { omitEmpty: true });
        const res = await apiRequest<{
          candidate: { code: string; fullName: string; cvMarkdown?: string | null };
        }>("/candidates/upload-cv", {
          method: "POST",
          body: {
            fileName: item.file.name,
            mimeType: item.file.type || "application/octet-stream",
            contentBase64: base64,
            ...batchDefaultsPayload,
            ...(batchExtra.selectedSkills.length > 0
              ? { skills: batchExtra.selectedSkills, mergeSkills: true }
              : {}),
            ...(batchIsFolder ? { intakeSource: "BULK_FOLDER" } : {}),
            driveFileId: driveMeta?.driveFileId || null,
            driveWebViewLink: driveMeta?.driveWebViewLink || null,
            driveAccountEmail: driveMeta?.driveAccountEmail || driveEmail || null,
          },
        });

        addedCount += 1;
        setQueue((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  status: "DONE",
                  candidateCode: res.candidate.code,
                  candidateName: res.candidate.fullName,
                  driveArchived: Boolean(driveMeta?.driveFileId),
                  markdownPreview: res.candidate.cvMarkdown || undefined,
                }
              : q
          )
        );
      } catch (err: any) {
        failedCount += 1;
        setQueue((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  status: "FAILED",
                  reason: err?.message || t("تعذر تحليل أو حفظ الملف", "Failed to parse or import file"),
                }
              : q
          )
        );
      }
    }

    setBatchRunning(false);
    setBatchFinished(true);
    if (addedCount > 0) {
      await onSuccess(
        t(
          `تم تفريغ وإضافة ${addedCount} سيرة ذاتية بصيغة Markdown إلى (ملفات السيرة الذاتية الكل)${
            failedCount > 0 ? ` — تعذّر ${failedCount} ملف` : ""
          }.`,
          `Parsed and added ${addedCount} CVs to All CVs${failedCount > 0 ? ` (${failedCount} failed)` : ""}.`
        )
      );
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (batchRunning) return;
    const files = await collectFilesFromDataTransfer(e.dataTransfer);
    await enqueueFiles(files);
  };

  const queuedCount = queue.filter((q) => q.status === "QUEUED").length;
  const doneCount = queue.filter((q) => q.status === "DONE").length;
  const failedCount = queue.filter((q) => q.status === "FAILED").length;
  const totalCount = queue.length;

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={t("رفع السير الذاتية (ملف، عدة ملفات، أو مجلد كامل) وتفريغها إلى Markdown", "Upload CVs (Single, Multi-File, or Full Folder) & Parse to Markdown")}
      subtitle={t(
        "يعالج النظام كل سيرة ذاتية على حدة، يفرّغ محتواها إلى Markdown منظّم، ويضيفها مباشرة إلى (ملفات السيرة الذاتية الكل).",
        "Processes each CV individually into structured Markdown and adds all parsed candidates directly to All CVs."
      )}
      maxWidth="max-w-5xl"
    >
      <div className="space-y-4">
        {/* Dropzone + Multi-file & Full Folder Buttons */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => void handleDrop(e)}
          className={`border-2 border-dashed rounded-2xl p-5 text-center transition-colors ${
            dragActive
              ? "border-[#167D83] bg-teal-50/70"
              : "border-slate-300 bg-slate-50/70 hover:border-[#167D83]/60"
          }`}
        >
          {/* Multi-file input */}
          <input
            ref={filesInputRef}
            type="file"
            multiple
            accept=".pdf,.docx,.doc,.txt,.csv,.png,.jpg,.jpeg,.webp"
            onChange={(e) => {
              const list = Array.from(e.target.files || []).map((f) => ({ file: f, path: f.name }));
              e.target.value = "";
              void enqueueFiles(list);
            }}
            className="hidden"
          />

          {/* Full folder (including subfolders) input */}
          <input
            ref={folderInputRef}
            type="file"
            multiple
            webkitdirectory=""
            {...({ directory: "" } as Record<string, string>)}
            onChange={(e) => {
              const list = Array.from(e.target.files || []).map((f) => ({
                file: f,
                path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name,
              }));
              e.target.value = "";
              void enqueueFiles(list, true);
            }}
            className="hidden"
          />

          <UploadCloud className="w-9 h-9 mx-auto text-[#167D83] mb-2" />
          <p className="text-sm font-extrabold text-[#17243A]">
            {t("اسحب وأفلت ملفات السير الذاتية أو مجلد كامل هنا", "Drag & drop CV files or an entire folder here")}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {t(
              "الصيغ المدعومة: PDF · DOCX · DOC · TXT · صور السيرة الذاتية (حتى 5MB لكل ملف) — يدعم المجلدات الفرعية",
              "Supported: PDF · DOCX · DOC · TXT · CV Images (up to 5MB/file) — supports nested subfolders"
            )}
          </p>

          <div className="flex flex-wrap items-center justify-center gap-2.5 mt-4">
            <button
              type="button"
              disabled={batchRunning || singleParsing}
              onClick={() => filesInputRef.current?.click()}
              className={BTN_PRIMARY}
            >
              <FileUp className="w-4 h-4" />
              <span>{t("اختيار ملف أو عدة ملفات", "Select File(s)")}</span>
            </button>

            <button
              type="button"
              disabled={batchRunning || singleParsing}
              onClick={() => folderInputRef.current?.click()}
              className={BTN_TEAL}
            >
              <FolderUp className="w-4 h-4" />
              <span>{t("رفع مجلد كامل (بما في ذلك المجلدات الفرعية)", "Upload Full Folder (incl. Subfolders)")}</span>
            </button>
          </div>

          {driveConnected && (
            <div className="mt-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold">
              <Cloud className="w-3.5 h-3.5" />
              <span>
                {t("الأرشفة التلقائية إلى Google Drive مفعّلة", "Auto-Archiving to Google Drive Active")}
                {driveEmail ? ` (${driveEmail})` : ""}
              </span>
            </div>
          )}
        </div>

        {/* Mode A: Single-File Review + Markdown Editor */}
        {singleFile && queue.length === 0 && (
          <form onSubmit={handleSaveSingle} className="space-y-4">
            {singleParsing && (
              <div className="flex items-center justify-center gap-2 py-6 text-sm font-bold text-[#167D83]">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>{t("جارٍ قراءة الملف وتفريغه إلى Markdown...", "Parsing CV and converting to Markdown...")}</span>
              </div>
            )}

            {singleError && <InlineAlert tone="danger">{singleError}</InlineAlert>}

            {singleDuplicate?.exists && (
              <InlineAlert tone="danger" title={t("تم اكتشاف ملف مطابق مسبقاً", "Duplicate Candidate Detected")}>
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>{lang === "ar" ? singleDuplicate.reasonAr : singleDuplicate.reasonEn}</span>
                </div>
              </InlineAlert>
            )}

            {!singleParsing && !singleDuplicate?.exists && !singleError && (() => {
              const renderFieldHint = (key: keyof ParsedCvEvidence, currentVal: string) => {
                const isMissing = singleMissingFields.has(key) && !currentVal.trim();
                const ev = singleEvidence[key];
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

              const updateSingle = <K extends keyof typeof singleForm>(key: K, val: (typeof singleForm)[K]) => {
                setSingleForm((prev) => ({ ...prev, [key]: val }));
              };

              return (
              <div className="space-y-3.5">
                {singleMissingFields.size > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11px] font-semibold text-amber-900">
                    {t(
                      "التدقيق الصارم مفعّل: لم يتم تخمين أي حقل غير موجود في السيرة الذاتية. الحقول الفارغة معلمة بوضوح لتعبئتها يدوياً عند الحاجة (يمكنك الحفظ مباشرة أو التعديل).",
                      "Strict zero-hallucination extraction active: missing fields are left blank with no defaults. You can enter them manually or save as-is."
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <Field label={t("اسم المرشح الكامل", "Full Name")}>
                      <input
                        className={INPUT_CLS}
                        placeholder={t("أدخل الاسم الكامل يدوياً إذا لم يُستخرج", "Enter full name manually if missing")}
                        value={singleForm.fullName}
                        onChange={(e) => updateSingle("fullName", e.target.value)}
                      />
                      {renderFieldHint("fullName", singleForm.fullName)}
                    </Field>
                  </div>
                  <Field label={t("الجنسية", "Nationality")}>
                    <SmartCombobox
                      allowCustom
                      value={singleForm.nationality}
                      onChange={(v) => updateSingle("nationality", v)}
                      options={WORLD_NATIONALITIES}
                      placeholder={t("غير محدد / اختر الجنسية...", "Not specified / Select nationality...")}
                    />
                    {renderFieldHint("nationality", singleForm.nationality)}
                  </Field>
                  <Field label={t("المهنة / الوظيفة", "Profession")}>
                    <SmartCombobox
                      allowCustom
                      value={singleForm.profession}
                      onChange={(v) => updateSingle("profession", v)}
                      options={professionsCatalog}
                      placeholder={t("غير محدد / اختر المهنة...", "Not specified / Select profession...")}
                    />
                    {renderFieldHint("profession", singleForm.profession)}
                  </Field>
                  <div className="sm:col-span-2">
                    <BeautyServiceTypeField
                      profession={singleForm.profession}
                      secondaryProfession={singleExtra.secondaryProfession}
                      value={singleExtra.serviceDeliveryType}
                      onChange={(next) => setSingleExtra((prev) => ({ ...prev, serviceDeliveryType: next }))}
                      lang={lang}
                    />
                  </div>
                  <Field label={t("تاريخ الميلاد", "Date of Birth")}>
                    <LatinDateInput
                      value={singleForm.dateOfBirth}
                      onChange={(val) => updateSingle("dateOfBirth", val)}
                    />
                    {renderFieldHint("dateOfBirth", singleForm.dateOfBirth)}
                  </Field>
                  <Field label={t("الديانة", "Religion")}>
                    <SmartCombobox
                      allowCustom
                      value={singleForm.religion}
                      onChange={(v) => updateSingle("religion", v)}
                      options={CANDIDATE_RELIGIONS}
                      placeholder={t("غير محدد / اختر الديانة...", "Not specified / Select religion...")}
                    />
                    {renderFieldHint("religion", singleForm.religion)}
                  </Field>
                  <Field label={t("رقم جواز السفر", "Passport Number")}>
                    <input
                      dir="ltr"
                      className={`${INPUT_CLS} font-mono`}
                      placeholder={t("غير محدد", "Not specified")}
                      value={singleForm.passportNumber}
                      onChange={(e) => updateSingle("passportNumber", e.target.value)}
                    />
                    {renderFieldHint("passportNumber", singleForm.passportNumber)}
                  </Field>
                  <Field label={t("الراتب المتوقع (ر.س)", "Expected Salary (SAR)")}>
                    <input
                      type="number"
                      className={`${INPUT_CLS} font-mono`}
                      placeholder={t("غير محدد — أدخل يدوياً", "Not specified — enter manually")}
                      value={singleForm.expectedSalarySar}
                      onChange={(e) => updateSingle("expectedSalarySar", e.target.value)}
                    />
                    {renderFieldHint("expectedSalarySar", singleForm.expectedSalarySar)}
                  </Field>
                  <Field label={t("سنوات الخبرة", "Experience Years")}>
                    <input
                      type="number"
                      step="0.1"
                      min={0}
                      className={`${INPUT_CLS} font-mono`}
                      placeholder={t("غير محدد — أدخل يدوياً", "Not specified — enter manually")}
                      value={singleForm.experienceYears}
                      onChange={(e) => updateSingle("experienceYears", e.target.value)}
                    />
                    {renderFieldHint("experienceYears", singleForm.experienceYears)}
                    {singleExpSource && singleExpNote && singleForm.experienceYears.trim() && (
                      <span className="mt-1 block text-[10px] font-medium text-sky-700">
                        {singleExpSource === "CALCULATED_FROM_DATES"
                          ? t("محسوب من تواريخ العمل:", "Calculated from dates:")
                          : t("مذكور صراحة:", "Explicitly stated:")}{" "}
                        {singleExpNote}
                      </span>
                    )}
                  </Field>
                  <Field label={t("الطول (سم)", "Height (cm)")}>
                    <input
                      type="number"
                      min={120}
                      max={220}
                      placeholder={t("غير محدد", "Not specified")}
                      className={`${INPUT_CLS} font-mono`}
                      value={singleForm.heightCm}
                      onChange={(e) => updateSingle("heightCm", e.target.value)}
                    />
                    {renderFieldHint("heightCm", singleForm.heightCm)}
                  </Field>
                  <Field label={t("الوزن (كجم)", "Weight (kg)")}>
                    <input
                      type="number"
                      min={35}
                      max={160}
                      placeholder={t("غير محدد", "Not specified")}
                      className={`${INPUT_CLS} font-mono`}
                      value={singleForm.weightKg}
                      onChange={(e) => updateSingle("weightKg", e.target.value)}
                    />
                    {renderFieldHint("weightKg", singleForm.weightKg)}
                  </Field>
                  <div className="sm:col-span-2">
                    <Field label={t("المهارات", "Skills")}>
                      <input
                        className={INPUT_CLS}
                        placeholder={t("غير مذكور في الملف — أضف المهارات مفصولة بفاصلة", "Not mentioned — add comma-separated skills")}
                        value={singleForm.skills}
                        onChange={(e) => updateSingle("skills", e.target.value)}
                      />
                      {renderFieldHint("skills", singleForm.skills)}
                    </Field>
                  </div>
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={singleForm.gccExperience}
                      onChange={(e) => updateSingle("gccExperience", e.target.checked)}
                    />
                    <span>{t("خبرة خليجية سابقة", "Prior GCC Experience")}</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={singleForm.hasVideo}
                      onChange={(e) => updateSingle("hasVideo", e.target.checked)}
                    />
                    <span>{t("يتوفر فيديو تعريفي", "Intro Video Available")}</span>
                  </label>
                </div>

                <CandidateExtraFieldsSection
                  value={singleExtra}
                  onChange={setSingleExtra}
                  lang={lang}
                  defaultOpen
                  profession={singleForm.profession}
                  hideBeautyServiceType
                />

                {/* Live Parsed Original-Language Markdown Box */}
                <div className="border border-teal-200 rounded-xl p-3 bg-teal-50/30 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold text-[#167D83]">
                    <div className="flex items-center gap-1.5">
                      <FileCode2 className="w-4 h-4" />
                      <span>{t("التفريغ النصي بصيغة Markdown (بلغته الأصلية — قابل للتعديل)", "Original-Language CV Markdown Transcription (Editable)")}</span>
                    </div>
                    {singleLanguage !== "unknown" && (
                      <span className="rounded-md bg-white border border-teal-200 px-2 py-0.5 text-[10px] font-bold text-[#167D83]">
                        {singleLanguage === "ar" ? t("عربي", "Arabic") : singleLanguage === "en" ? t("إنجليزي", "English") : t("مختلط", "Mixed")}
                      </span>
                    )}
                  </div>
                  <textarea
                    rows={6}
                    dir={singleLanguage === "en" ? "ltr" : "auto"}
                    className={`${INPUT_CLS} font-mono text-xs leading-relaxed`}
                    placeholder={t("لا يوجد نص قابل للاستخراج من هذا الملف...", "No extractable text found in this file...")}
                    value={singleForm.cvMarkdown}
                    onChange={(e) => updateSingle("cvMarkdown", e.target.value)}
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button type="button" onClick={handleClose} className={BTN_SECONDARY}>
                    {t("إلغاء", "Cancel")}
                  </button>
                  <button type="submit" disabled={singleSaving} className={BTN_TEAL}>
                    {singleSaving
                      ? t("جارٍ الحفظ والأرشفة...", "Saving & Archiving...")
                      : t("اعتماد وإضافة إلى الكل", "Confirm & Add to All CVs")}
                  </button>
                </div>
              </div>
              );
            })()}
          </form>
        )}

        {/* Mode B: Multi-File & Folder Batch Queue */}
        {queue.length > 0 && (
          <div className="space-y-3">
            {/* Progress Summary Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-3 font-bold">
                <span className="text-[#17243A]">
                  {t("الإجمالي:", "Total:")} {totalCount}
                </span>
                <span className="text-slate-500">
                  {t("في الانتظار:", "Queued:")} {queuedCount}
                </span>
                <span className="text-emerald-700">
                  {t("تمت الإضافة للكل:", "Added:")} {doneCount}
                </span>
                {failedCount > 0 && (
                  <span className="text-rose-600">
                    {t("تعذّر:", "Failed:")} {failedCount}
                  </span>
                )}
              </div>

              {!batchRunning && (
                <button
                  type="button"
                  onClick={resetAll}
                  className="text-xs font-semibold text-rose-600 hover:underline inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t("مسح القائمة", "Clear Queue")}</span>
                </button>
              )}
            </div>

            {/* Progress Bar Visual */}
            <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
              <div
                className="h-full bg-gradient-to-l from-[#167D83] to-[#D69A36] transition-all duration-300"
                style={{
                  width: `${totalCount > 0 ? Math.round(((doneCount + failedCount) / totalCount) * 100) : 0}%`,
                }}
              />
            </div>

            {/* Individual File Rows */}
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white">
              {queue.map((item) => (
                <div key={item.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-[#17243A] truncate" title={item.displayPath}>
                      {item.displayPath}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                      <span className="font-mono" dir="ltr">
                        {(item.file.size / 1024).toFixed(0)} KB
                      </span>
                      {item.candidateCode && (
                        <span className="font-mono font-bold text-[#167D83]" dir="ltr">
                          {item.candidateCode}
                        </span>
                      )}
                      {item.candidateName && <span className="font-semibold text-slate-700">{item.candidateName}</span>}
                      {item.driveArchived && (
                        <span className="inline-flex items-center gap-0.5 text-emerald-700 font-semibold">
                          <Cloud className="w-3 h-3" /> Drive
                        </span>
                      )}
                      {item.reason && <span className="text-rose-600 font-semibold">{item.reason}</span>}
                    </div>
                  </div>

                  <div className="shrink-0">
                    {item.status === "QUEUED" && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 text-slate-600 text-[11px] font-bold">
                        {t("في الانتظار", "Queued")}
                      </span>
                    )}
                    {item.status === "PARSING" && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-teal-50 text-[#167D83] border border-teal-200 text-[11px] font-bold">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>{t("جاري التفريغ إلى Markdown", "Parsing to Markdown")}</span>
                      </span>
                    )}
                    {item.status === "DONE" && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{t("تمت الإضافة إلى الكل", "Added to All CVs")}</span>
                      </span>
                    )}
                    {item.status === "FAILED" && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold">
                        <XCircle className="w-3.5 h-3.5" />
                        <span>{t("فشل مع السبب", "Failed")}</span>
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {queuedCount > 0 && !batchRunning && (
              <CandidateExtraFieldsSection
                value={batchExtra}
                onChange={setBatchExtra}
                lang={lang}
                defaultOpen
                hidePassportDetails
                titleAr="بيانات مشتركة تُطبَّق على كل ملفات الدفعة/المجلد (اختياري)"
                titleEn="Shared Defaults Applied to All Batch/Folder Files (Optional)"
                subtitleAr="الحقول الفارغة لا تستبدل البيانات المستخرجة تلقائياً من كل سيرة ذاتية — والمهارات المختارة تُدمج معها"
                subtitleEn="Blank fields will not overwrite auto-extracted CV details — selected skills are merged"
              />
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button type="button" onClick={handleClose} disabled={batchRunning} className={BTN_SECONDARY}>
                {batchFinished ? t("إغلاق", "Close") : t("إلغاء", "Cancel")}
              </button>
              {queuedCount > 0 && (
                <button
                  type="button"
                  disabled={batchRunning}
                  onClick={() => void runBatchUpload()}
                  className={BTN_TEAL}
                >
                  {batchRunning ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t("جارٍ المعالجة الفردية للملفات...", "Processing Files Individually...")}</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4" />
                      <span>
                        {t(
                          `بدء التفريغ والإضافة (${queuedCount} ملف)`,
                          `Start Parsing & Import (${queuedCount} files)`
                        )}
                      </span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
