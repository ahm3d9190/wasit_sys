import React, { useEffect, useMemo, useState } from "react";
import { SmartCombobox } from "../ui/SmartCombobox.tsx";
import { sanitizeLatinNumberInput, toLatinDigits } from "../../shared/latinDigits.ts";
import { STANDARD_PROFESSIONS, STANDARD_RELIGIONS, WORLD_NATIONALITIES } from "../../shared/referenceCatalog.ts";
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  FileUp,
  Image as ImageIcon,
  Loader2,
  MessageCircle,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserCog,
} from "lucide-react";
import {
  apiRequest,
  ApiError,
  downloadProtectedFile,
  fetchProtectedFileBlob,
  fileToBase64,
} from "../../lib/api.ts";
import { openWhatsAppStationChat } from "../../lib/navFocus.ts";
import {
  localizeNationality,
  localizeProfession,
  localizeStatus,
  useI18n,
} from "../../i18n.tsx";
import {
  BTN_PRIMARY,
  BTN_SECONDARY,
  BTN_TEAL,
  ConfirmDialog,
  EmptyState,
  Field,
  INPUT_CLS,
  InlineAlert,
  Modal,
  formatDateTime,
} from "../ui.tsx";
import {
  SERVICE_DELIVERY_TYPE_OPTIONS,
  isBeautyOrSalonProfession,
} from "../../shared/candidateIntakeCatalog.ts";
import type {
  MatchSuggestion,
  ProtectedDocument,
  RequestDocumentCategory,
  RequestLineItem,
  RequestStaffOption,
  ServiceDeliveryType,
} from "../../shared/types.ts";
import { computeRequestTotals, type EnrichedRequest } from "../../lib/requestSmartFilter.ts";

export const REQUEST_DOC_CATEGORIES: Array<{
  key: RequestDocumentCategory;
  ar: string;
  en: string;
}> = [
  { key: "MUSANED_CONTRACT", ar: "عقد مساند", en: "Musaned Contract" },
  { key: "DELEGATION", ar: "تفويض", en: "Delegation" },
  { key: "VISA", ar: "تأشيرة", en: "Visa" },
  { key: "HANDOVER_MINUTES", ar: "محضر تسليم", en: "Handover Minutes" },
  { key: "REQUEST_FILE", ar: "ملف الطلب (PDF / Excel)", en: "Request Sheet (PDF / Excel)" },
  { key: "OTHER", ar: "مستند داعم آخر", en: "Other Document" },
];

export function localizeRequestDocCategory(
  category: string | null | undefined,
  docType: string,
  lang: "ar" | "en"
): string {
  const key = category || (docType === "HANDOVER_MINUTES" ? "HANDOVER_MINUTES" : docType === "REQUEST_FILE" ? "REQUEST_FILE" : "OTHER");
  const found = REQUEST_DOC_CATEGORIES.find((c) => c.key === key);
  if (!found) return key;
  return lang === "ar" ? found.ar : found.en;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function normalizePhoneForWhatsApp(raw: string): string | null {
  const digits = (raw || "").replace(/[^\d]/g, "");
  if (!digits) return null;
  if (digits.startsWith("966") && digits.length >= 12) return digits;
  if (digits.startsWith("05") && digits.length === 10) return `966${digits.slice(1)}`;
  if (digits.startsWith("5") && digits.length === 9) return `966${digits}`;
  if (digits.length >= 10 && digits.length <= 15) return digits;
  return null;
}

// ---------------------------------------------------------------------------
// 1. Edit Request & Reassign Staff Modal
// ---------------------------------------------------------------------------
export function EditRequestModal({
  request,
  staff,
  hideFinancialAmounts,
  onClose,
  onSaved,
  onToast,
}: {
  request: EnrichedRequest | null;
  staff: RequestStaffOption[];
  hideFinancialAmounts: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { t, lang } = useI18n();
  const [saving, setSaving] = useState(false);
  const [assignedUserId, setAssignedUserId] = useState("");
  const [priority, setPriority] = useState<"LOW" | "MEDIUM" | "HIGH" | "URGENT">("MEDIUM");
  const [status, setStatus] = useState<"OPEN" | "IN_PROGRESS" | "PARTIALLY_FULFILLED" | "COMPLETED" | "CANCELLED">("OPEN");
  const [location, setLocation] = useState("");
  const [jobOrderDate, setJobOrderDate] = useState("");
  const [notes, setNotes] = useState("");
  const [lineEdits, setLineEdits] = useState<
    Array<{
      id: string;
      profession: string;
      nationality: string;
      religion: string;
      gender: "FEMALE" | "MALE" | "ANY";
      minAge: string;
      maxAge: string;
      minExperienceYears: string;
      maxSalarySar: string;
      requestedQty: string;
      requireGccExperience: boolean;
      serviceDeliveryType: ServiceDeliveryType | "";
      notes: string;
    }>
  >([]);

  useEffect(() => {
    if (!request) return;
    setAssignedUserId(request.assignedUserId || "");
    setPriority(request.priority);
    setStatus(request.status);
    setLocation(request.location || request.customerCity || "");
    setJobOrderDate(request.jobOrderDate || "");
    setNotes(request.notes || "");
    setLineEdits(
      request.lineItems.map((li) => ({
        id: li.id,
        profession: li.profession,
        nationality: li.nationality,
        religion: li.religion || "",
        gender: li.gender || "ANY",
        minAge: li.minAge != null ? String(li.minAge) : "",
        maxAge: li.maxAge != null ? String(li.maxAge) : "",
        minExperienceYears: li.minExperienceYears != null ? String(li.minExperienceYears) : "",
        maxSalarySar: li.maxSalarySar != null ? String(li.maxSalarySar) : "",
        requestedQty: String(li.quantities.orq),
        requireGccExperience: Boolean(li.requireGccExperience),
        serviceDeliveryType: li.serviceDeliveryType || "",
        notes: li.notes || "",
      }))
    );
  }, [request]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!request) return;
    setSaving(true);
    try {
      await apiRequest(`/requests/${request.id}`, {
        method: "PATCH",
        body: {
          assignedUserId: assignedUserId || undefined,
          priority,
          status,
          location: location.trim() || null,
          jobOrderDate: jobOrderDate.trim() || null,
          notes: notes.trim() || null,
          lineItemUpdates: lineEdits.map((le) => ({
            id: le.id,
            profession: le.profession.trim(),
            nationality: le.nationality.trim(),
            religion: le.religion.trim() || null,
            gender: le.gender,
            minAge: le.minAge ? Number(le.minAge) : null,
            maxAge: le.maxAge ? Number(le.maxAge) : null,
            minExperienceYears: le.minExperienceYears ? Number(le.minExperienceYears) : null,
            requestedQty: le.requestedQty ? Number(le.requestedQty) : undefined,
            ...(hideFinancialAmounts
              ? {}
              : { maxSalarySar: le.maxSalarySar ? Number(le.maxSalarySar) : null }),
            requireGccExperience: le.requireGccExperience,
            serviceDeliveryType: isBeautyOrSalonProfession(le.profession)
              ? le.serviceDeliveryType || null
              : null,
            notes: le.notes.trim() || null,
          })),
        },
      });
      onToast("success", t("تم تحديث بيانات الطلب وتسجيل التغيير في سجل التدقيق", "Request updated & audited"));
      onClose();
      await onSaved();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تحديث الطلب", "Failed to update request"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={Boolean(request)}
      onClose={onClose}
      title={t("تعديل الطلب وتغيير الموظف المسؤول", "Edit Request & Reassign Staff")}
      subtitle={request ? `${request.code} · ${request.customerName}` : ""}
      maxWidth="max-w-3xl"
    >
      {request && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={t("الموظف المسؤول", "Assigned Staff Member")}>
              <select
                value={assignedUserId}
                onChange={(e) => setAssignedUserId(e.target.value)}
                className={INPUT_CLS}
              >
                {staff.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.fullName}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("الأولوية", "Priority")}>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as "LOW" | "MEDIUM" | "HIGH" | "URGENT")}
                className={INPUT_CLS}
              >
                <option value="LOW">{t("منخفضة", "Low")}</option>
                <option value="MEDIUM">{t("متوسطة", "Medium")}</option>
                <option value="HIGH">{t("عالية", "High")}</option>
                <option value="URGENT">{t("عاجلة", "Urgent")}</option>
              </select>
            </Field>
            <Field label={t("الموقع / المدينة", "Location / City")}>
              <input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder={t("مثلاً: الرياض / جدة", "e.g., Riyadh / Jeddah")}
                className={INPUT_CLS}
              />
            </Field>
            <Field label={t("تاريخ طلب التوظيف", "Job Order Date")}>
              <input
                value={jobOrderDate}
                onChange={(e) => setJobOrderDate(e.target.value)}
                dir="ltr"
                placeholder="2026-11-23"
                className={`${INPUT_CLS} font-mono tabular-nums`}
              />
            </Field>
            <Field label={t("حالة الطلب", "Request Status")}>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as typeof status)}
                className={INPUT_CLS}
              >
                <option value="OPEN">{t("مفتوح", "Open")}</option>
                <option value="IN_PROGRESS">{t("قيد التنفيذ", "In Progress")}</option>
                <option value="PARTIALLY_FULFILLED">{t("مكتمل جزئياً", "Partially Fulfilled")}</option>
                <option value="COMPLETED">{t("مكتمل", "Completed")}</option>
                <option value="CANCELLED">{t("ملغي", "Cancelled")}</option>
              </select>
            </Field>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <div className="text-xs font-bold text-[#17243A]">
              {t("تعديل البنود والشروط والمواصفات والعدد المطلوب", "Edit Line Items, Conditions & Requested Quantity")}
            </div>
            {lineEdits.map((le, idx) => (
              <div key={le.id} className="border border-slate-200 rounded-lg p-3 bg-slate-50/50 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <Field label={t("نوع المهنة", "Profession")} required>
                    <SmartCombobox
                      required
                      allowCustom
                      value={le.profession}
                      onChange={(val) =>
                        setLineEdits((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, profession: val } : x))
                        )
                      }
                      options={STANDARD_PROFESSIONS}
                      placeholder={t("ابحث أو اختر المهنة...", "Search profession...")}
                    />
                  </Field>
                  <Field label={t("الجنسية", "Nationality")} required>
                    <SmartCombobox
                      required
                      allowCustom
                      value={le.nationality}
                      onChange={(val) =>
                        setLineEdits((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, nationality: val } : x))
                        )
                      }
                      options={WORLD_NATIONALITIES}
                      placeholder={t("ابحث عن الدولة / الجنسية...", "Search country...")}
                    />
                  </Field>
                  <Field label={t("الديانة", "Religion")}>
                    <SmartCombobox
                      allowCustom
                      value={le.religion}
                      onChange={(val) =>
                        setLineEdits((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, religion: val } : x))
                        )
                      }
                      options={STANDARD_RELIGIONS}
                      placeholder={t("أي ديانة", "Any")}
                    />
                  </Field>
                  <Field label={t("نوع المرشح", "Gender")}>
                    <select
                      value={le.gender}
                      onChange={(e) =>
                        setLineEdits((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, gender: e.target.value as "FEMALE" | "MALE" | "ANY" } : x))
                        )
                      }
                      className={INPUT_CLS}
                    >
                      <option value="ANY">{t("الكل", "Any")}</option>
                      <option value="FEMALE">{t("أنثى", "Female")}</option>
                      <option value="MALE">{t("ذكر", "Male")}</option>
                    </select>
                  </Field>
                  <Field label={t("العدد المطلوب", "Requested Qty")}>
                    <input
                      type="text"
                      inputMode="numeric"
                      lang="en"
                      dir="ltr"
                      value={toLatinDigits(le.requestedQty)}
                      onChange={(e) =>
                        setLineEdits((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, requestedQty: sanitizeLatinNumberInput(e.target.value, false) } : x))
                        )
                      }
                      className={`${INPUT_CLS} font-mono tabular-nums`}
                    />
                  </Field>
                  {isBeautyOrSalonProfession(le.profession) && (
                    <div className="sm:col-span-2 lg:col-span-4 rounded-lg border border-teal-200 bg-teal-50/70 p-2.5 space-y-1.5">
                      <div className="text-[11px] font-bold text-[#0F2933]">
                        {t("نوع الخدمة (خاص بقطاع الصالونات والتجميل)", "Service Delivery Type (Beauty & Salon)")}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                        {SERVICE_DELIVERY_TYPE_OPTIONS.map((opt) => {
                          const selected = le.serviceDeliveryType === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() =>
                                setLineEdits((prev) =>
                                  prev.map((x, i) =>
                                    i === idx
                                      ? { ...x, serviceDeliveryType: selected ? "" : opt.value }
                                      : x
                                  )
                                )
                              }
                              className={`rounded-lg border px-2.5 py-1.5 text-start text-[11px] font-bold transition cursor-pointer ${
                                selected
                                  ? "bg-teal-700 text-white border-teal-700"
                                  : "bg-white text-slate-700 border-slate-200 hover:border-teal-400"
                              }`}
                            >
                              {lang === "ar" ? opt.labelAr : opt.labelEn}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <Field label={t("العمر من", "Min Age")}>
                    <input
                      type="text"
                      inputMode="numeric"
                      lang="en"
                      dir="ltr"
                      value={toLatinDigits(le.minAge)}
                      onChange={(e) =>
                        setLineEdits((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, minAge: sanitizeLatinNumberInput(e.target.value, false) } : x))
                        )
                      }
                      className={`${INPUT_CLS} font-mono tabular-nums`}
                    />
                  </Field>
                  <Field label={t("العمر إلى", "Max Age")}>
                    <input
                      type="text"
                      inputMode="numeric"
                      lang="en"
                      dir="ltr"
                      value={toLatinDigits(le.maxAge)}
                      onChange={(e) =>
                        setLineEdits((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, maxAge: sanitizeLatinNumberInput(e.target.value, false) } : x))
                        )
                      }
                      className={`${INPUT_CLS} font-mono tabular-nums`}
                    />
                  </Field>
                  <Field label={t("سنوات الخبرة (الأدنى)", "Min Exp (Years)")}>
                    <input
                      type="text"
                      inputMode="numeric"
                      lang="en"
                      dir="ltr"
                      value={toLatinDigits(le.minExperienceYears)}
                      onChange={(e) =>
                        setLineEdits((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, minExperienceYears: sanitizeLatinNumberInput(e.target.value, false) } : x))
                        )
                      }
                      className={`${INPUT_CLS} font-mono tabular-nums`}
                    />
                  </Field>
                  {!hideFinancialAmounts && (
                    <Field label={t("حد الراتب (ر.س)", "Max Salary (SAR)")}>
                      <input
                        type="text"
                        inputMode="numeric"
                        lang="en"
                        dir="ltr"
                        value={toLatinDigits(le.maxSalarySar)}
                        onChange={(e) =>
                          setLineEdits((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, maxSalarySar: sanitizeLatinNumberInput(e.target.value, false) } : x))
                          )
                        }
                        className={`${INPUT_CLS} font-mono tabular-nums`}
                      />
                    </Field>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={le.requireGccExperience}
                      onChange={(e) =>
                        setLineEdits((prev) =>
                          prev.map((x, i) =>
                            i === idx ? { ...x, requireGccExperience: e.target.checked } : x
                          )
                        )
                      }
                    />
                    <span>{t("يشترط خبرة خليجية", "Requires GCC Experience")}</span>
                  </label>
                  <input
                    value={le.notes}
                    onChange={(e) =>
                      setLineEdits((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, notes: e.target.value } : x))
                      )
                    }
                    placeholder={t("ملاحظة خاصة بالبند...", "Line item note...")}
                    className="flex-1 min-w-[200px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-[#17243A]"
                  />
                </div>
              </div>
            ))}
          </div>

          <Field label={t("ملاحظات الطلب العامة", "General Request Notes")}>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={INPUT_CLS}
            />
          </Field>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={onClose} disabled={saving} className={BTN_SECONDARY}>
              {t("إلغاء", "Cancel")}
            </button>
            <button type="submit" disabled={saving} className={BTN_PRIMARY}>
              <UserCog className="w-4 h-4" />
              <span>{saving ? t("جارٍ الحفظ...", "Saving...") : t("حفظ التعديلات", "Save Changes")}</span>
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// 2. Approved Candidate Nomination Picker Modal (Cross-Module Sync)
// ---------------------------------------------------------------------------
export function CandidateNominationModal({
  target,
  hideFinancialAmounts,
  onClose,
  onCompleted,
  onToast,
}: {
  target: { request: EnrichedRequest; lineItem: RequestLineItem } | null;
  hideFinancialAmounts: boolean;
  onClose: () => void;
  onCompleted: () => Promise<void>;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { lang, t } = useI18n();
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<MatchSuggestion[]>([]);
  const [searchText, setSearchText] = useState("");
  const [note, setNote] = useState("");
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  useEffect(() => {
    if (!target) {
      setSuggestions([]);
      setSearchText("");
      setNote("");
      return;
    }
    let cancelled = false;
    setLoading(true);
    apiRequest<{ suggestions: MatchSuggestion[] }>(
      `/matching/suggestions/${target.request.id}/${target.lineItem.id}`,
      { skipOfflineCache: true }
    )
      .then((res) => {
        if (!cancelled) {
          // Strictly approved & available candidates only
          setSuggestions((res.suggestions || []).filter((s) => s.isEligible));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          onToast("error", err instanceof ApiError ? err.message : t("تعذر جلب المرشحين المعتمدين", "Failed to load approved candidates"));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [target]);

  const filteredSuggestions = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return suggestions;
    return suggestions.filter((s) => {
      const hay = `${s.candidate.code} ${s.candidate.fullName} ${s.candidate.profession} ${s.candidate.nationality}`.toLowerCase();
      return hay.includes(q);
    });
  }, [suggestions, searchText]);

  const handleAction = async (candidateId: string, mode: "NOMINATE_OFFER" | "RESERVE_NOW") => {
    if (!target) return;
    setSubmittingId(`${candidateId}:${mode}`);
    try {
      await apiRequest(`/requests/${target.request.id}/line-items/${target.lineItem.id}/nominate`, {
        method: "POST",
        body: {
          candidateId,
          mode,
          notes: note.trim() || undefined,
        },
      });
      onToast(
        "success",
        mode === "RESERVE_NOW"
          ? t(
              "تم حجز المرشح المعتمد وتحديث أعداد الطلب وسجل العميل وبدء الإجراء الخارجي فوراً",
              "Approved candidate reserved — request quotas, client log, and external procedure synced"
            )
          : t(
              "تم ترشيح المرشح المعتمد وإرسال العرض وتوثيقه في سجل العميل",
              "Approved candidate nominated and logged in Client history"
            )
      );
      onClose();
      await onCompleted();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تنفيذ الترشيح", "Nomination failed"));
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title={t("ترشيح مرشح معتمد ومتاح للمطابقة", "Nominate Approved & Available Candidate")}
      subtitle={
        target
          ? `${target.request.code} · ${target.request.customerName} · ${localizeProfession(target.lineItem.profession, lang)} (${localizeNationality(target.lineItem.nationality, lang)}) · ${t("المتبقي:", "Remaining:")} ${target.lineItem.quantities.ruq}`
          : ""
      }
      maxWidth="max-w-3xl"
    >
      {target && (
        <div className="space-y-4">
          <InlineAlert tone="info">
            {t(
              "تظهر هنا فقط المرشحات والمرشحون المعتمدون بحالة «متاح للمطابقة» (يتم استبعاد غير المراجَعين والمرفوضين والمنسحبين والمحجوزين تلقائياً). الحجز الفوري يحدّث «المحجوز» و«المتبقي» وسجل العميل وحالة المرشح والإجراءات الخارجية معاً.",
              "Only approved candidates in Available for Matching status are listed (unreviewed, rejected, withdrawn, and reserved profiles are excluded). Direct reservation syncs request quotas, client log, candidate status, and external procedures atomically."
            )}
          </InlineAlert>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={t("ابحث باسم المرشح أو الرمز أو الجنسية...", "Filter by candidate name, code, or nationality...")}
              className={INPUT_CLS}
            />
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("ملاحظة توثيقية تضاف لسجل العميل (اختياري)...", "Optional note logged to Client record...")}
              className={INPUT_CLS}
            />
          </div>

          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-[#167D83]" />
              <span>{t("جارٍ فحص خزنة المرشحين المعتمدين...", "Checking approved candidates vault...")}</span>
            </div>
          ) : filteredSuggestions.length === 0 ? (
            <EmptyState
              message={t(
                "لا يوجد حالياً مرشحون معتمدون ومتاحون للمطابقة ضمن نطاق صلاحياتك.",
                "No approved & available candidates currently match within your access scope."
              )}
            />
          ) : (
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden max-h-[420px] overflow-y-auto">
              {filteredSuggestions.map((s) => {
                const c = s.candidate;
                const reasons = lang === "ar" ? s.matchReasonsAr : s.matchReasonsEn;
                const mismatches = lang === "ar" ? s.mismatchReasonsAr : s.mismatchReasonsEn;
                const isSubmittingOffer = submittingId === `${c.id}:NOMINATE_OFFER`;
                const isSubmittingReserve = submittingId === `${c.id}:RESERVE_NOW`;
                const busy = submittingId !== null;
                return (
                  <div key={c.id} className="p-3.5 bg-white hover:bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span dir="ltr" className="font-mono font-bold text-[#17243A] tabular-nums">
                          {c.code}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="font-bold text-[#17243A]">{c.fullName}</span>
                        <span className="text-slate-300">·</span>
                        <span className="text-xs font-semibold text-[#167D83] tabular-nums">
                          {t(`تطابق ${s.matchScore}%`, `${s.matchScore}% Match`)}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2">
                        <span>{localizeProfession(c.profession, lang)}</span>
                        <span className="text-slate-300">·</span>
                        <span>{localizeNationality(c.nationality, lang)}</span>
                        <span className="text-slate-300">·</span>
                        <span className="tabular-nums">{t(`${c.age} سنة`, `${c.age} yrs`)}</span>
                        {!hideFinancialAmounts && c.expectedSalarySar > 0 && (
                          <>
                            <span className="text-slate-300">·</span>
                            <span className="font-mono tabular-nums">{c.expectedSalarySar} {t("ر.س", "SAR")}</span>
                          </>
                        )}
                      </div>
                      {reasons.length > 0 && (
                        <div className="text-[11px] text-emerald-700 leading-relaxed">
                          {reasons.slice(0, 3).join(" · ")}
                        </div>
                      )}
                      {mismatches.length > 0 && (
                        <div className="text-[11px] text-amber-700 leading-relaxed">
                          {mismatches.slice(0, 2).join(" · ")}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap sm:flex-col gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleAction(c.id, "RESERVE_NOW")}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#167D83] hover:bg-[#12686D] text-white px-3 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>
                          {isSubmittingReserve
                            ? t("جارٍ الحجز...", "Reserving...")
                            : t("حجز واعتماد مباشر", "Reserve & Assign")}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleAction(c.id, "NOMINATE_OFFER")}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[#17243A] px-3 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <UserCheck className="w-3.5 h-3.5 text-[#167D83]" />
                        <span>
                          {isSubmittingOffer
                            ? t("جارٍ الترشيح...", "Nominating...")
                            : t("ترشيح للعميل (عرض)", "Send Offer")}
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// 3. Categorized Request Attachments Manager Modal
// ---------------------------------------------------------------------------
export function RequestAttachmentsModal({
  request,
  documents,
  canManage,
  onClose,
  onChanged,
  onToast,
}: {
  request: EnrichedRequest | null;
  documents: ProtectedDocument[];
  canManage: boolean;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { lang, t } = useI18n();
  const [category, setCategory] = useState<RequestDocumentCategory>("MUSANED_CONTRACT");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [filterCat, setFilterCat] = useState<"ALL" | RequestDocumentCategory>("ALL");
  const [previewDoc, setPreviewDoc] = useState<{
    doc: ProtectedDocument;
    url: string;
    contentType: string;
  } | null>(null);
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProtectedDocument | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    return () => {
      if (previewDoc?.url) URL.revokeObjectURL(previewDoc.url);
    };
  }, [previewDoc]);

  const reqDocs = useMemo(() => {
    if (!request) return [];
    const list = documents.filter((d) => d.entityId === request.id);
    if (filterCat === "ALL") return list;
    return list.filter((d) => (d.category || "REQUEST_FILE") === filterCat);
  }, [request, documents, filterCat]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!request || !file) return;
    if (file.size > 5 * 1024 * 1024) {
      onToast("error", t("حجم الملف يتجاوز الحد المسموح (5MB)", "File exceeds 5MB limit"));
      return;
    }
    setUploading(true);
    try {
      const contentBase64 = await fileToBase64(file);
      await apiRequest("/documents/upload", {
        method: "POST",
        body: {
          entityType: "REQUEST",
          entityId: request.id,
          docType: category === "HANDOVER_MINUTES" ? "HANDOVER_MINUTES" : category === "OTHER" ? "OTHER" : "REQUEST_FILE",
          category,
          fileName: file.name,
          mimeType: file.type || "application/octet-stream",
          contentBase64,
        },
      });
      setFile(null);
      onToast("success", t("تم رفع المستند وتصنيفه داخل الخزنة المحمية", "Document uploaded & categorized in Vault"));
      await onChanged();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر رفع المستند", "Failed to upload document"));
    } finally {
      setUploading(false);
    }
  };

  const handlePreview = async (doc: ProtectedDocument) => {
    const canInline = /\.(pdf|png|jpg|jpeg|webp)$/i.test(doc.fileName);
    if (!canInline) {
      await handleDownload(doc);
      return;
    }
    setLoadingPreviewId(doc.id);
    try {
      const { blob, contentType } = await fetchProtectedFileBlob(`/documents/${doc.id}/download?inline=1`);
      if (previewDoc?.url) URL.revokeObjectURL(previewDoc.url);
      const url = URL.createObjectURL(blob);
      setPreviewDoc({ doc, url, contentType });
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر معاينة المستند", "Preview failed"));
    } finally {
      setLoadingPreviewId(null);
    }
  };

  const handleDownload = async (doc: ProtectedDocument) => {
    try {
      await downloadProtectedFile(`/documents/${doc.id}/download`, doc.fileName);
      onToast("success", t("تم تحميل المستند وتسجيل الوصول في سجل التدقيق", "Document downloaded & audited"));
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تحميل المستند", "Download failed"));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/documents/${deleteTarget.id}`, { method: "DELETE" });
      if (previewDoc?.doc.id === deleteTarget.id) {
        URL.revokeObjectURL(previewDoc.url);
        setPreviewDoc(null);
      }
      setDeleteTarget(null);
      onToast("success", t("تم حذف المستند وتوثيق العملية في سجل التدقيق", "Document deleted & audited"));
      await onChanged();
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر حذف المستند", "Delete failed"));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <Modal
        open={Boolean(request)}
        onClose={() => {
          if (previewDoc?.url) URL.revokeObjectURL(previewDoc.url);
          setPreviewDoc(null);
          onClose();
        }}
        title={t("إدارة مستندات الطلب المصنّفة", "Categorized Request Attachments Manager")}
        subtitle={request ? `${request.code} · ${request.customerName}` : ""}
        maxWidth="max-w-4xl"
      >
        {request && (
          <div className="space-y-4">
            {/* Upload Categorized Document Form */}
            {canManage && (
              <form
                onSubmit={handleUpload}
                className="border border-slate-200 rounded-xl p-4 bg-slate-50/70 space-y-3"
              >
                <div className="text-xs font-bold text-[#17243A]">
                  {t("رفع مرفق جديد للطلب", "Upload New Categorized Attachment")}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <Field label={t("تصنيف المستند", "Document Category")}>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value as RequestDocumentCategory)}
                      className={INPUT_CLS}
                    >
                      {REQUEST_DOC_CATEGORIES.map((c) => (
                        <option key={c.key} value={c.key}>
                          {lang === "ar" ? c.ar : c.en}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t("الملف (PDF, صورة, Excel, Word — حتى 5MB)", "File (up to 5MB)")} required>
                    <input
                      type="file"
                      required
                      accept=".pdf,.xlsx,.xls,.csv,.doc,.docx,.png,.jpg,.jpeg,.webp"
                      onChange={(e) => setFile(e.target.files?.[0] || null)}
                      className={`${INPUT_CLS} text-xs`}
                    />
                  </Field>
                  <button
                    type="submit"
                    disabled={uploading || !file}
                    className={`${BTN_TEAL} w-full sm:w-auto`}
                  >
                    <FileUp className="w-4 h-4" />
                    <span>{uploading ? t("جارٍ الرفع...", "Uploading...") : t("حفظ في الخزنة", "Save to Vault")}</span>
                  </button>
                </div>
              </form>
            )}

            {/* Category Filter Strip */}
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => setFilterCat("ALL")}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  filterCat === "ALL"
                    ? "bg-[#17243A] text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {t("الكل", "All")} ({documents.filter((d) => d.entityId === request.id).length})
              </button>
              {REQUEST_DOC_CATEGORIES.map((c) => {
                const count = documents.filter(
                  (d) => d.entityId === request.id && (d.category || "REQUEST_FILE") === c.key
                ).length;
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setFilterCat(c.key)}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      filterCat === c.key
                        ? "bg-[#167D83] text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {lang === "ar" ? c.ar : c.en}
                    {count > 0 ? ` (${count})` : ""}
                  </button>
                );
              })}
            </div>

            {/* Inline Preview Box */}
            {previewDoc && (
              <div className="border border-[#167D83]/40 rounded-xl overflow-hidden bg-slate-900/5">
                <div className="px-4 py-2 bg-slate-100 border-b border-slate-200 flex items-center justify-between text-xs">
                  <span className="font-bold text-[#17243A] truncate">{previewDoc.doc.fileName}</span>
                  <button
                    type="button"
                    onClick={() => {
                      URL.revokeObjectURL(previewDoc.url);
                      setPreviewDoc(null);
                    }}
                    className="text-slate-600 hover:text-[#17243A] font-semibold cursor-pointer"
                  >
                    {t("إغلاق المعاينة", "Close Preview")}
                  </button>
                </div>
                {previewDoc.contentType.startsWith("image/") ? (
                  <div className="p-4 flex justify-center bg-white max-h-96 overflow-auto">
                    <img
                      src={previewDoc.url}
                      alt={previewDoc.doc.fileName}
                      className="max-h-88 object-contain rounded"
                    />
                  </div>
                ) : (
                  <iframe
                    src={previewDoc.url}
                    title={previewDoc.doc.fileName}
                    className="w-full h-96 bg-white"
                  />
                )}
              </div>
            )}

            {/* Documents List */}
            {reqDocs.length === 0 ? (
              <EmptyState
                message={t(
                  "لا توجد مستندات مرفقة لهذا الطلب ضمن هذا التصنيف بعد.",
                  "No attachments uploaded for this request under this category yet."
                )}
              />
            ) : (
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                {reqDocs.map((doc) => {
                  const isExcel = /\.(xlsx|xls|csv)$/i.test(doc.fileName);
                  const isImg = /\.(png|jpg|jpeg|webp)$/i.test(doc.fileName);
                  const canInline = isImg || /\.pdf$/i.test(doc.fileName);
                  return (
                    <div
                      key={doc.id}
                      className="px-4 py-3 bg-white hover:bg-slate-50/70 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {isExcel ? (
                          <FileSpreadsheet className="w-5 h-5 text-emerald-700 shrink-0" />
                        ) : isImg ? (
                          <ImageIcon className="w-5 h-5 text-[#167D83] shrink-0" />
                        ) : (
                          <FileText className="w-5 h-5 text-rose-700 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#17243A] truncate">{doc.fileName}</div>
                          <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2 mt-0.5">
                            <span className="font-semibold text-[#167D83]">
                              {localizeRequestDocCategory(doc.category, doc.docType, lang)}
                            </span>
                            <span>·</span>
                            <span dir="ltr" className="font-mono tabular-nums">{formatBytes(doc.sizeBytes)}</span>
                            <span>·</span>
                            <span dir="ltr" className="tabular-nums">{formatDateTime(doc.createdAt, lang)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {canInline && (
                          <button
                            type="button"
                            disabled={loadingPreviewId === doc.id}
                            onClick={() => void handlePreview(doc)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#17243A] cursor-pointer whitespace-nowrap"
                          >
                            {loadingPreviewId === doc.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Eye className="w-3.5 h-3.5 text-[#167D83]" />
                            )}
                            <span>{t("معاينة", "Preview")}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDownload(doc)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#17243A] cursor-pointer whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5 text-slate-500" />
                          <span>{t("تحميل", "Download")}</span>
                        </button>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(doc)}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title={t("حذف المستند", "Delete document")}
                            aria-label={t("حذف المستند", "Delete document")}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        loading={deleting}
        title={t("تأكيد حذف مستند الطلب", "Confirm Delete Attachment")}
        message={
          deleteTarget
            ? t(
                `هل أنت متأكد من حذف المستند «${deleteTarget.fileName}»؟ سيتم تسجيل عملية الحذف في سجل التدقيق.`,
                `Delete "${deleteTarget.fileName}"? This deletion will be recorded in the Audit Log.`
              )
            : ""
        }
        confirmLabel={t("حذف المستند", "Delete Document")}
        tone="danger"
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// 4. Client WhatsApp Status Update Modal (Consent-Aware & RBAC Phone-Mask Safe)
// ---------------------------------------------------------------------------
export function RequestWhatsAppModal({
  request,
  officeName,
  hideClientPhones,
  onClose,
  onToast,
}: {
  request: EnrichedRequest | null;
  officeName: string;
  hideClientPhones: boolean;
  onClose: () => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { t } = useI18n();
  const [message, setMessage] = useState("");
  const [logging, setLogging] = useState(false);
  const [copied, setCopied] = useState(false);

  const phoneRestricted = hideClientPhones || Boolean(request?.customerPhoneMasked);
  const waPhone = request && !phoneRestricted ? normalizePhoneForWhatsApp(request.customerPhone) : null;

  useEffect(() => {
    if (!request) return;
    const totals = computeRequestTotals(request);
    const itemsSummary = request.lineItems
      .map((li) => `• ${li.profession} (${li.nationality}): الفعلي ${li.quantities.erq} | المحجوز ${li.quantities.aaq} | المسلّم ${li.quantities.dhq} | المتبقي ${li.quantities.ruq}`)
      .join("\n");
    const statusAr = localizeStatus(request.status, "ar");
    setMessage(
      `السلام عليكم ورحمة الله وبركاته\n` +
        `عزيزنا العميل ${request.customerName}،\n` +
        `نفيدكم بتحديث حالة طلب الاستقدام الخاص بكم لدى ${officeName}:\n` +
        `• الحالة الحالية: ${statusAr}\n` +
        `• الملخص: المطلوب (${totals.erq}) · المحجوز (${totals.aaq}) · قيد الإجراء (${totals.ipq}) · المسلّم (${totals.dhq}) · المتبقي (${totals.ruq})\n` +
        `${itemsSummary}\n` +
        `يسعدنا تواصلكم لأي استفسار.`
    );
    setCopied(false);
  }, [request, officeName]);

  const waHref = waPhone ? `https://wa.me/${waPhone}?text=${encodeURIComponent(message)}` : null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      onToast("success", t("تم نسخ نص رسالة واتساب", "WhatsApp message copied"));
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onToast("error", t("تعذر النسخ التلقائي", "Failed to copy text"));
    }
  };

  const handleLogInteraction = async () => {
    if (!request) return;
    setLogging(true);
    try {
      await apiRequest(`/customers/${request.customerId}/interactions`, {
        method: "POST",
        body: {
          channel: "WhatsApp",
          note: `تحديث حالة الطلب ${request.code} عبر واتساب (${localizeStatus(request.status, "ar")})`,
        },
      });
      onToast("success", t("تم توثيق إرسال التحديث في سجل تفاعلات العميل", "Logged update in Client interaction history"));
    } catch {
      // Non-blocking if user lacks customers:manage
    } finally {
      setLogging(false);
    }
  };

  return (
    <Modal
      open={Boolean(request)}
      onClose={onClose}
      title={t("إرسال تحديث حالة الطلب عبر واتساب", "Client WhatsApp Status Update")}
      subtitle={request ? `${request.code} · ${request.customerName}` : ""}
      maxWidth="max-w-xl"
    >
      {request && (
        <div className="space-y-4">
          {phoneRestricted && (
            <InlineAlert tone="warn">
              {t(
                "رقم جوال العميل محجوب وفق سياسة صلاحيات حسابك (RBAC). لا يمكن فتح محادثة واتساب مباشرة، ويمكنك فقط مراجعة نص التحديث.",
                "Client phone number is masked under your RBAC policy. Direct WhatsApp launch is disabled."
              )}
            </InlineAlert>
          )}

          {!phoneRestricted && request.customerConsentNotifications === false && (
            <InlineAlert tone="warn">
              {t(
                "تنبيه موافقة الإشعارات: هذا العميل لم يمنح موافقة استلام رسائل واتساب الخارجية في ملفه. يرجى التحقق قبل الإرسال.",
                "Consent Warning: This client has not consented to external WhatsApp alerts. Verify before messaging."
              )}
            </InlineAlert>
          )}

          {!phoneRestricted && (
            <div className="flex items-center justify-between text-xs bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
              <span className="text-slate-600 font-semibold">{t("رقم واتساب العميل:", "Client Phone:")}</span>
              <span dir="ltr" className="font-mono font-bold text-[#17243A] tabular-nums">
                {request.customerPhone || t("غير مسجل", "Not recorded")}
              </span>
            </div>
          )}

          <Field label={t("نص التحديث المقترح (خالي من البيانات السرية)", "Prepared Status Message (Safe, No Sensitive IDs)")}>
            <textarea
              rows={7}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className={`${INPUT_CLS} leading-relaxed`}
            />
          </Field>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={() => void handleCopy()} className={BTN_SECONDARY}>
              {copied ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? t("تم النسخ", "Copied") : t("نسخ الرسالة", "Copy Text")}</span>
            </button>

            <div className="flex items-center gap-2">
              <button type="button" onClick={onClose} className={BTN_SECONDARY}>
                {t("إغلاق", "Close")}
              </button>
              {waHref && (
                <button
                  type="button"
                  onClick={() => {
                    void handleLogInteraction();
                    openWhatsAppStationChat({
                      phone: waPhone,
                      name: request.customerName,
                      entityType: "client",
                      entityId: request.customerId,
                      entityCode: request.customerCode,
                      prefillText: message,
                      onToast,
                    });
                    onClose();
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>{logging ? t("جارٍ التوثيق...", "Logging...") : t("فتح محادثة واتساب", "Open WhatsApp")}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
