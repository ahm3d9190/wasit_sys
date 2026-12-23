import React, { useEffect, useState } from "react";
import {
  Bot,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  Loader2,
  Save,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";
import { apiRequest, fileToBase64 } from "../../lib/api";
import { useI18n } from "../../i18n";
import type { EnrichedProcedure } from "../../lib/proceduresSmartFilter";
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEAL, InlineAlert, INPUT_CLS, Modal } from "../ui";

interface MusanedVerifyModalProps {
  procedure: EnrichedProcedure | null;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  onToast: (type: "success" | "error" | "info", msg: string) => void;
}

interface AutoVerifyResponse {
  ok: boolean;
  statusSummary: string;
  rawResultText: string;
  checkedAt: string;
  needsVisibleMode?: boolean;
  errorMessage?: string;
}

const MUSANED_INQUIRY_URL = "https://musaned.com.sa/services/visa-status";

export function MusanedVerifyModal({
  procedure,
  onClose,
  onSaved,
  onToast,
}: MusanedVerifyModalProps) {
  const { lang } = useI18n();
  const isAr = lang === "ar";
  const [nationalIdOrIqama, setNationalIdOrIqama] = useState("");
  const [hijriDobOrIqamaExpiry, setHijriDobOrIqamaExpiry] = useState("");
  const [musanedRequestNo, setMusanedRequestNo] = useState("");
  const [statusNote, setStatusNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [autoRunning, setAutoRunning] = useState<"visible" | "background" | null>(null);
  const [autoResult, setAutoResult] = useState<AutoVerifyResponse | null>(null);
  const [uploadingReport, setUploadingReport] = useState(false);

  const handleUploadReadyReport = async (file: File | null) => {
    if (!file || !procedure) return;
    setUploadingReport(true);
    try {
      const fileBase64 = await fileToBase64(file);
      await apiRequest(`/procedures/${procedure.id}/attachments`, {
        method: "POST",
        body: {
          fileName: file.name,
          fileBase64,
          category: "MUSANED_REPORT",
          docType: "OTHER",
        },
      });
      await onSaved();
      onToast(
        "success",
        isAr
          ? `تم حفظ تقرير مساند الجاهز (${file.name}) بنجاح دون اشتراط رقم الهوية`
          : `Ready Musaned report (${file.name}) saved successfully`
      );
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : isAr ? "تعذر رفع التقرير" : "Upload failed");
    } finally {
      setUploadingReport(false);
    }
  };

  useEffect(() => {
    if (!procedure) return;
    setNationalIdOrIqama(procedure.customerIdentifier || "");
    setHijriDobOrIqamaExpiry(procedure.customerHijriDobOrIqamaExpiry || "");
    const candidateReq = procedure.musanedRequestNo || procedure.musanedContractNo || "";
    setMusanedRequestNo(/^REQ-/i.test(candidateReq.trim()) ? "" : candidateReq);
    setStatusNote("");
    setAutoResult(null);
  }, [procedure]);

  if (!procedure) return null;

  const isInternalReqCode = /^REQ-/i.test(musanedRequestNo.trim());
  const missingAnyField =
    !nationalIdOrIqama.trim() ||
    !hijriDobOrIqamaExpiry.trim() ||
    !musanedRequestNo.trim() ||
    isInternalReqCode;

  const copyField = (label: string, val: string) => {
    if (!val.trim()) {
      onToast("error", isAr ? `حقل ${label} فارغ حالياً` : `${label} is empty`);
      return;
    }
    void navigator.clipboard.writeText(val.trim());
    onToast("info", isAr ? `تم نسخ ${label}` : `${label} copied`);
  };

  const handleSaveData = async () => {
    setBusy(true);
    try {
      await apiRequest(`/external-procedures/${procedure.id}/verify-musaned`, {
        method: "POST",
        body: {
          saveOnly: true,
          nationalIdOrIqama: nationalIdOrIqama.trim(),
          hijriDobOrIqamaExpiry: hijriDobOrIqamaExpiry.trim(),
          musanedRequestNo: musanedRequestNo.trim(),
        },
      });
      await onSaved();
      onToast("success", isAr ? "تم حفظ بيانات مساند في ملف العميل والإجراء" : "Musaned data saved");
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : isAr ? "تعذر حفظ البيانات" : "Save failed");
    } finally {
      setBusy(false);
    }
  };

  const handleAutoVerify = async (mode: "visible" | "background") => {
    if (missingAnyField) {
      onToast(
        "error",
        isInternalReqCode
          ? "رقم طلب مساند يجب أن يكون رقم الطلب في منصة مساند وليس رمز REQ-..."
          : "يرجى تعبئة الحقول الثلاثة قبل بدء التحقق الأوتوماتيكي"
      );
      return;
    }
    setAutoRunning(mode);
    setAutoResult(null);
    try {
      const res = await apiRequest<AutoVerifyResponse>(
        `/procedures/${procedure.id}/verify-musaned/auto`,
        {
          method: "POST",
          body: {
            nationalId: nationalIdOrIqama.trim(),
            hijriDate: hijriDobOrIqamaExpiry.trim(),
            requestNo: musanedRequestNo.trim(),
            mode,
          },
        }
      );
      setAutoResult(res);
      await onSaved();
      if (res.ok) {
        onToast("success", isAr ? "تم استخراج نتيجة مساند وحفظها في السجل" : "Musaned result saved");
      } else if (res.needsVisibleMode) {
        onToast(
          "info",
          isAr
            ? "يتطلب مساند تحقق أمان — اضغط على «تحقق أوتوماتيكي (مشاهدة العملية)»"
            : "Captcha detected — use Visible Mode"
        );
      } else {
        onToast("error", res.statusSummary);
      }
    } catch (err) {
      onToast(
        "error",
        err instanceof Error ? err.message : isAr ? "تعذر التحقق الأوتوماتيكي" : "Auto verify failed"
      );
    } finally {
      setAutoRunning(null);
    }
  };

  const handleConfirmStatus = async (status: "VERIFIED" | "NOT_FOUND") => {
    setBusy(true);
    try {
      const res = await apiRequest<{
        verification: { summaryAr: string };
      }>(`/external-procedures/${procedure.id}/verify-musaned`, {
        method: "POST",
        body: {
          confirmManualStatus: status,
          nationalIdOrIqama: nationalIdOrIqama.trim(),
          hijriDobOrIqamaExpiry: hijriDobOrIqamaExpiry.trim(),
          musanedRequestNo: musanedRequestNo.trim(),
          note: statusNote.trim() || undefined,
        },
      });
      await onSaved();
      onToast("success", res.verification.summaryAr);
      onClose();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : isAr ? "تعذر تسجيل النتيجة" : "Failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={Boolean(procedure)}
      onClose={onClose}
      title={isAr ? "التحقق من حالة التأشيرة في مساند" : "Musaned Visa Verification"}
      subtitle={`${procedure.code} · ${procedure.candidateName} ← ${procedure.customerName}`}
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        {procedure.musanedVerification && !autoResult && (
          <InlineAlert
            tone={procedure.musanedVerification.status === "verified" ? "success" : "warn"}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>{procedure.musanedVerification.summaryAr}</span>
              <span dir="ltr" className="font-mono text-[11px] opacity-80">
                {new Date(procedure.musanedVerification.checkedAt).toLocaleString("ar-SA-u-nu-latn")}
              </span>
            </div>
          </InlineAlert>
        )}

        {autoRunning && (
          <div className="flex items-center gap-2.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-3 text-xs font-semibold text-sky-900">
            <Loader2 className="w-4 h-4 animate-spin text-[#167D83] shrink-0" />
            <span>
              {isAr
                ? "جاري الدخول إلى منصة مساند وإدخال البيانات واستخراج النتيجة..."
                : "Opening Musaned, filling fields, and extracting result..."}
            </span>
          </div>
        )}

        {autoResult && (
          <div
            className={`rounded-xl border p-3.5 text-xs space-y-1.5 ${
              autoResult.ok
                ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                : "border-amber-300 bg-amber-50 text-amber-950"
            }`}
          >
            <div className="flex items-center justify-between gap-2 font-bold">
              <span>
                {autoResult.ok
                  ? isAr
                    ? "نتيجة الاستعلام المباشر من مساند"
                    : "Live Musaned Result"
                  : isAr
                    ? "تنبيه التحقق الأوتوماتيكي"
                    : "Auto-Verification Notice"}
              </span>
              <span dir="ltr" className="font-mono text-[11px] opacity-80">
                {new Date(autoResult.checkedAt).toLocaleString("ar-SA-u-nu-latn")}
              </span>
            </div>
            <p className="leading-relaxed">{autoResult.statusSummary}</p>
          </div>
        )}

        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
          <div>
            <label className="block text-xs font-bold text-[#17243A] mb-1">
              {isAr ? "1. رقم الهوية أو الإقامة" : "1. National ID / Iqama"}
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                dir="ltr"
                value={nationalIdOrIqama}
                onChange={(e) => setNationalIdOrIqama(e.target.value)}
                placeholder="10XXXXXXXX"
                className={`${INPUT_CLS} font-mono flex-1`}
              />
              <button
                type="button"
                onClick={() => copyField(isAr ? "رقم الهوية/الإقامة" : "ID", nationalIdOrIqama)}
                className={BTN_SECONDARY}
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{isAr ? "نسخ" : "Copy"}</span>
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#17243A] mb-1">
              {isAr
                ? "2. تاريخ الميلاد أو تاريخ انتهاء الإقامة (بالهجري)"
                : "2. Hijri DOB or Iqama Expiry"}
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                dir="ltr"
                value={hijriDobOrIqamaExpiry}
                onChange={(e) => setHijriDobOrIqamaExpiry(e.target.value)}
                placeholder={isAr ? "DD/MM/YYYY — مثال: 15/05/1410" : "DD/MM/YYYY — e.g. 15/05/1410"}
                className={`${INPUT_CLS} font-mono flex-1`}
              />
              <button
                type="button"
                onClick={() =>
                  copyField(isAr ? "التاريخ الهجري" : "Hijri Date", hijriDobOrIqamaExpiry)
                }
                className={BTN_SECONDARY}
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{isAr ? "نسخ" : "Copy"}</span>
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#17243A] mb-1">
              {isAr ? "3. رقم الطلب (مساند)" : "3. Musaned Request No."}
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                dir="ltr"
                value={musanedRequestNo}
                onChange={(e) => setMusanedRequestNo(e.target.value)}
                placeholder={
                  isAr
                    ? "أدخل رقم طلب التأشيرة في مساند (أرقام فقط)"
                    : "Enter Musaned visa request number"
                }
                className={`${INPUT_CLS} font-mono flex-1`}
              />
              <button
                type="button"
                onClick={() => copyField(isAr ? "رقم الطلب" : "Request No.", musanedRequestNo)}
                className={BTN_SECONDARY}
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{isAr ? "نسخ" : "Copy"}</span>
              </button>
            </div>
            {isInternalReqCode && (
              <p className="text-[11px] font-semibold text-rose-600 mt-1">
                {isAr
                  ? "لا تستخدم رمز الطلب الداخلي REQ-...؛ أدخل رقم الطلب الفعلي من منصة مساند."
                  : "Do not use internal REQ-... code; enter the actual Musaned request number."}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/80">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy || Boolean(autoRunning) || missingAnyField}
                title={
                  missingAnyField
                    ? isAr
                      ? "أكمل الحقول الثلاثة بشكل صحيح لتفعيل التحقق الأوتوماتيكي"
                      : "Complete all 3 fields first"
                    : undefined
                }
                onClick={() => void handleAutoVerify("visible")}
                className={BTN_PRIMARY}
              >
                <Eye className="w-4 h-4" />
                <span>
                  {isAr ? "تحقق أوتوماتيكي (مشاهدة العملية)" : "Auto Verify (Watch)"}
                </span>
              </button>
              <button
                type="button"
                disabled={busy || Boolean(autoRunning) || missingAnyField}
                title={
                  missingAnyField
                    ? isAr
                      ? "أكمل الحقول الثلاثة بشكل صحيح لتفعيل التحقق الأوتوماتيكي"
                      : "Complete all 3 fields first"
                    : undefined
                }
                onClick={() => void handleAutoVerify("background")}
                className={BTN_SECONDARY}
              >
                <Bot className="w-4 h-4" />
                <span>
                  {isAr ? "تحقق أوتوماتيكي (في الخلفية)" : "Auto Verify (Background)"}
                </span>
              </button>
            </div>

            {missingAnyField && (
              <span className="text-[11px] text-amber-700 font-medium">
                {isAr
                  ? "أكمل الحقول الثلاثة لتفعيل التحقق الأوتوماتيكي"
                  : "Fill all 3 fields to enable auto-verify"}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={busy || Boolean(autoRunning)}
              onClick={() => void handleSaveData()}
              className={BTN_SECONDARY}
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isAr ? "حفظ البيانات" : "Save Data"}</span>
            </button>
            <a
              href={MUSANED_INQUIRY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#167D83] hover:underline"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>{isAr ? "فتح صفحة الاستعلام في مساند ↗" : "Open Musaned Inquiry ↗"}</span>
            </a>
          </div>
        </div>

        <div className="space-y-2 rounded-xl border border-teal-200 bg-teal-50/50 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#0F2933]">
                <UploadCloud className="w-4 h-4 text-[#0F766E]" />
                <span>{isAr ? "رفع تقرير مساند جاهز (بدون اشتراط رقم الهوية)" : "Upload Ready Musaned Report (No ID Needed)"}</span>
              </div>
              <p className="text-[11px] text-slate-600">
                {isAr
                  ? "في حال لم يُشارك الكفيل رقم الهوية أو كان موقع مساند مزدحماً، ارفع ملف PDF أو صورة التقرير مباشرة."
                  : "If National ID is unavailable or Musaned portal is busy, attach the PDF or image report directly."}
              </p>
            </div>
            <label className={`${BTN_TEAL} cursor-pointer shrink-0`}>
              <UploadCloud className="w-4 h-4" />
              <span>{uploadingReport ? (isAr ? "جارٍ الرفع..." : "Uploading...") : (isAr ? "اختيار ملف التقرير" : "Choose Report File")}</span>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx"
                disabled={uploadingReport}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  e.target.value = "";
                  void handleUploadReadyReport(file);
                }}
              />
            </label>
          </div>
        </div>

        <div className="space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#17243A]">
            <ShieldCheck className="w-4 h-4 text-[#167D83]" />
            <span>{isAr ? "تأكيد حالة التأشيرة يدوياً" : "Confirm Visa Status Manually"}</span>
          </div>
          <input
            type="text"
            value={statusNote}
            onChange={(e) => setStatusNote(e.target.value)}
            placeholder={
              isAr
                ? "ملاحظة نتيجة الاستعلام (اختياري)..."
                : "Verification note (optional)..."
            }
            className={INPUT_CLS}
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={busy || Boolean(autoRunning)}
              onClick={() => void handleConfirmStatus("NOT_FOUND")}
              className={BTN_SECONDARY}
            >
              <span>{isAr ? "غير متوفر / متابعة" : "Not Found / Continue"}</span>
            </button>
            <button
              type="button"
              disabled={busy || Boolean(autoRunning)}
              onClick={() => void handleConfirmStatus("VERIFIED")}
              className={BTN_TEAL}
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isAr ? "تأكيد حالة التأشيرة" : "Confirm Visa Verified"}</span>
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
