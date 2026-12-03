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
import type { ParsedCvResult } from "../../shared/types";
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEAL, Field, INPUT_CLS, InlineAlert, Modal } from "../ui";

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
  const [singleForm, setSingleForm] = useState({
    fullName: "",
    nationality: "الفلبين",
    profession: "عاملة منزلية",
    dateOfBirth: "1996-05-15",
    religion: "مسلمة",
    passportNumber: "",
    expectedSalarySar: "1500",
    experienceYears: "2",
    gccExperience: false,
    hasVideo: false,
    medicalStatus: "PENDING" as "PENDING" | "FIT" | "UNFIT",
    heightCm: "",
    weightKg: "",
    skills: "",
    cvSource: "استيراد سيرة ذاتية تلقائي",
    cvMarkdown: "",
  });

  const resetAll = () => {
    setQueue([]);
    setBatchRunning(false);
    setBatchFinished(false);
    setSingleFile(null);
    setSingleBase64("");
    setSingleDuplicate(null);
    setSingleError("");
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
    setSingleDuplicate(null);
    setSingleError("");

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
      setSingleForm({
        fullName: p.fullName || "",
        nationality: p.nationality || "الفلبين",
        profession: p.profession || "عاملة منزلية",
        dateOfBirth: p.dateOfBirth || "1996-05-15",
        religion: p.religion || "مسلمة",
        passportNumber: p.passportNumber || "",
        expectedSalarySar: String(p.expectedSalarySar || 1500),
        experienceYears: String(p.experienceYears ?? 2),
        gccExperience: Boolean(p.gccExperience),
        hasVideo: Boolean(p.hasVideo),
        medicalStatus: p.medicalStatus || "PENDING",
        heightCm: p.heightCm ? String(p.heightCm) : "",
        weightKg: p.weightKg ? String(p.weightKg) : "",
        skills: (p.skills || []).join("، "),
        cvSource: p.cvSource || "استيراد سيرة ذاتية تلقائي",
        cvMarkdown: p.markdownContent || "",
      });
    } catch (err: any) {
      setSingleError(err?.message || t("تعذر قراءة السيرة الذاتية", "Failed to parse CV"));
    } finally {
      setSingleParsing(false);
    }
  };

  const enqueueFiles = async (entries: Array<{ file: File; path: string }>) => {
    const validOrReportable = entries.filter((e) => !e.file.name.startsWith("."));
    if (validOrReportable.length === 0) return;

    // If queue is empty and exactly 1 file was chosen, open rich single-file review + Markdown editor
    if (queue.length === 0 && validOrReportable.length === 1 && !batchRunning) {
      await prepareSingleFile(validOrReportable[0].file);
      return;
    }

    // Multi-file or folder batch mode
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
          fullName: singleForm.fullName.trim(),
          nationality: singleForm.nationality.trim(),
          profession: singleForm.profession.trim(),
          dateOfBirth: singleForm.dateOfBirth,
          religion: singleForm.religion.trim(),
          passportNumber: singleForm.passportNumber.trim() || undefined,
          expectedSalarySar: Number(singleForm.expectedSalarySar) || 1500,
          experienceYears: Number(singleForm.experienceYears) || 0,
          gccExperience: singleForm.gccExperience,
          hasVideo: singleForm.hasVideo,
          medicalStatus: singleForm.medicalStatus,
          heightCm: singleForm.heightCm ? Number(singleForm.heightCm) : null,
          weightKg: singleForm.weightKg ? Number(singleForm.weightKg) : null,
          skills: singleForm.skills
            .split(/[,،]/)
            .map((s) => s.trim())
            .filter(Boolean),
          cvSource: singleForm.cvSource.trim() || "استيراد سيرة ذاتية تلقائي",
          cvMarkdown: singleForm.cvMarkdown.trim() || undefined,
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

        const res = await apiRequest<{
          candidate: { code: string; fullName: string; cvMarkdown?: string | null };
        }>("/candidates/upload-cv", {
          method: "POST",
          body: {
            fileName: item.file.name,
            mimeType: item.file.type || "application/octet-stream",
            contentBase64: base64,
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
      maxWidth="max-w-3xl"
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
            // @ts-expect-error webkitdirectory is standard in modern Chromium/Firefox/Safari browsers
            webkitdirectory=""
            directory=""
            onChange={(e) => {
              const list = Array.from(e.target.files || []).map((f) => ({
                file: f,
                path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name,
              }));
              e.target.value = "";
              void enqueueFiles(list);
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

            {!singleParsing && !singleDuplicate?.exists && !singleError && (
              <div className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <Field label={t("اسم المرشح الكامل", "Full Name")} required>
                      <input
                        required
                        className={INPUT_CLS}
                        value={singleForm.fullName}
                        onChange={(e) => setSingleForm({ ...singleForm, fullName: e.target.value })}
                      />
                    </Field>
                  </div>
                  <Field label={t("الجنسية", "Nationality")} required>
                    <input
                      required
                      className={INPUT_CLS}
                      value={singleForm.nationality}
                      onChange={(e) => setSingleForm({ ...singleForm, nationality: e.target.value })}
                    />
                  </Field>
                  <Field label={t("المهنة / الوظيفة", "Profession")} required>
                    <input
                      required
                      className={INPUT_CLS}
                      value={singleForm.profession}
                      onChange={(e) => setSingleForm({ ...singleForm, profession: e.target.value })}
                    />
                  </Field>
                  <Field label={t("تاريخ الميلاد", "Date of Birth")} required>
                    <LatinDateInput
                      required
                      value={singleForm.dateOfBirth}
                      onChange={(val) => setSingleForm({ ...singleForm, dateOfBirth: val })}
                    />
                  </Field>
                  <Field label={t("الديانة", "Religion")} required>
                    <input
                      required
                      className={INPUT_CLS}
                      value={singleForm.religion}
                      onChange={(e) => setSingleForm({ ...singleForm, religion: e.target.value })}
                    />
                  </Field>
                  <Field label={t("رقم جواز السفر", "Passport Number")}>
                    <input
                      dir="ltr"
                      className={`${INPUT_CLS} font-mono`}
                      value={singleForm.passportNumber}
                      onChange={(e) => setSingleForm({ ...singleForm, passportNumber: e.target.value })}
                    />
                  </Field>
                  <Field label={t("الراتب المتوقع (ر.س)", "Expected Salary (SAR)")} required>
                    <input
                      required
                      type="number"
                      className={`${INPUT_CLS} font-mono`}
                      value={singleForm.expectedSalarySar}
                      onChange={(e) => setSingleForm({ ...singleForm, expectedSalarySar: e.target.value })}
                    />
                  </Field>
                  <Field label={t("سنوات الخبرة", "Experience Years")} required>
                    <input
                      required
                      type="number"
                      min={0}
                      className={`${INPUT_CLS} font-mono`}
                      value={singleForm.experienceYears}
                      onChange={(e) => setSingleForm({ ...singleForm, experienceYears: e.target.value })}
                    />
                  </Field>
                  <Field label={t("حالة الفحص الطبي", "Medical Status")}>
                    <select
                      className={INPUT_CLS}
                      value={singleForm.medicalStatus}
                      onChange={(e) =>
                        setSingleForm({ ...singleForm, medicalStatus: e.target.value as "PENDING" | "FIT" | "UNFIT" })
                      }
                    >
                      <option value="PENDING">{t("قيد الانتظار", "Pending")}</option>
                      <option value="FIT">{t("لائق طبياً", "Medically Fit")}</option>
                      <option value="UNFIT">{t("غير لائق طبياً", "Medically Unfit")}</option>
                    </select>
                  </Field>
                  <Field label={t("الطول (سم)", "Height (cm)")}>
                    <input
                      type="number"
                      min={120}
                      max={220}
                      className={`${INPUT_CLS} font-mono`}
                      value={singleForm.heightCm}
                      onChange={(e) => setSingleForm({ ...singleForm, heightCm: e.target.value })}
                    />
                  </Field>
                  <Field label={t("الوزن (كجم)", "Weight (kg)")}>
                    <input
                      type="number"
                      min={35}
                      max={160}
                      className={`${INPUT_CLS} font-mono`}
                      value={singleForm.weightKg}
                      onChange={(e) => setSingleForm({ ...singleForm, weightKg: e.target.value })}
                    />
                  </Field>
                  <div className="sm:col-span-2">
                    <Field label={t("المهارات", "Skills")}>
                      <input
                        className={INPUT_CLS}
                        value={singleForm.skills}
                        onChange={(e) => setSingleForm({ ...singleForm, skills: e.target.value })}
                      />
                    </Field>
                  </div>
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={singleForm.gccExperience}
                      onChange={(e) => setSingleForm({ ...singleForm, gccExperience: e.target.checked })}
                    />
                    <span>{t("خبرة خليجية سابقة", "Prior GCC Experience")}</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={singleForm.hasVideo}
                      onChange={(e) => setSingleForm({ ...singleForm, hasVideo: e.target.checked })}
                    />
                    <span>{t("يتوفر فيديو تعريفي", "Intro Video Available")}</span>
                  </label>
                </div>

                {/* Live Parsed Markdown Box */}
                <div className="border border-teal-200 rounded-xl p-3 bg-teal-50/30 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#167D83]">
                    <FileCode2 className="w-4 h-4" />
                    <span>{t("السيرة الذاتية المفرّغة بصيغة Markdown (قابلة للتعديل)", "Parsed CV Markdown (Editable)")}</span>
                  </div>
                  <textarea
                    rows={6}
                    className={`${INPUT_CLS} font-mono text-xs leading-relaxed`}
                    value={singleForm.cvMarkdown}
                    onChange={(e) => setSingleForm({ ...singleForm, cvMarkdown: e.target.value })}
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
            )}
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
