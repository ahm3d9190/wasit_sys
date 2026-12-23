import React, { useEffect, useMemo, useState } from "react";
import { Briefcase, Plus, Trash2, Users } from "lucide-react";
import { apiRequest, ApiError, isOfflineQueuedError } from "../../lib/api.ts";
import { useI18n } from "../../i18n.tsx";
import { BTN_SECONDARY, BTN_TEAL, Field, INPUT_CLS, Modal } from "../ui.tsx";
import { SmartCombobox } from "../ui/SmartCombobox.tsx";
import { STANDARD_PROFESSIONS, STANDARD_RELIGIONS, WORLD_NATIONALITIES } from "../../shared/referenceCatalog.ts";
import { sanitizeLatinNumberInput, toLatinDigits } from "../../shared/latinDigits.ts";
import type { CustomersRbacFlags, EnrichedCustomer } from "../../lib/customersSmartFilter.ts";

interface QuickLineItemDraft {
  uid: string;
  profession: string;
  nationality: string;
  orq: number;
  religion: string;
  maxSalarySar: string;
  requireGccExperience: boolean;
  notes: string;
}

const COMMON_PROFESSIONS = [
  "عاملة منزلية",
  "سائق خاص",
  "طباخة منزلية",
  "مربية أطفال",
  "ممرضة منزلية",
  "مقدم رعاية",
  "عامل منزلي",
  "حارس",
  "مزارع",
];

const COMMON_NATIONALITIES = [
  "الفلبين",
  "كينيا",
  "أوغندا",
  "إثيوبيا",
  "الهند",
  "إندونيسيا",
  "بنغلاديش",
  "باكستان",
  "سريلانكا",
  "مصر",
  "اليمن",
  "نيبال",
];

function createDefaultLineItem(): QuickLineItemDraft {
  return {
    uid: `li-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    profession: "عاملة منزلية",
    nationality: "الفلبين",
    orq: 1,
    religion: "",
    maxSalarySar: "",
    requireGccExperience: false,
    notes: "",
  };
}

export function QuickRequestModal({
  open,
  customer,
  rbac,
  onClose,
  onSuccess,
  onToast,
}: {
  open: boolean;
  customer: EnrichedCustomer | null;
  rbac: CustomersRbacFlags;
  onClose: () => void;
  onSuccess: () => Promise<void> | void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { t } = useI18n();
  const [priority, setPriority] = useState<"LOW" | "MEDIUM" | "HIGH" | "URGENT">("MEDIUM");
  const [generalNotes, setGeneralNotes] = useState("");
  const [lines, setLines] = useState<QuickLineItemDraft[]>([createDefaultLineItem()]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setPriority("MEDIUM");
      setGeneralNotes("");
      setLines([createDefaultLineItem()]);
      setSubmitting(false);
    }
  }, [open, customer?.id]);

  const summary = useMemo(() => {
    const totalWorkers = lines.reduce((sum, li) => sum + Math.max(1, Number(li.orq) || 1), 0);
    const distinctNats = new Set(lines.map((li) => li.nationality.trim()).filter(Boolean)).size;
    const distinctRoles = new Set(lines.map((li) => li.profession.trim()).filter(Boolean)).size;
    return { totalWorkers, distinctNats, distinctRoles };
  }, [lines]);

  const updateLine = (uid: string, patch: Partial<QuickLineItemDraft>) => {
    setLines((prev) => prev.map((li) => (li.uid === uid ? { ...li, ...patch } : li)));
  };

  const addLine = () => {
    setLines((prev) => [
      ...prev,
      {
        ...createDefaultLineItem(),
        profession: prev.length === 1 && prev[0].profession === "عاملة منزلية" ? "سائق خاص" : "عاملة منزلية",
        nationality: prev.length === 1 && prev[0].nationality === "الفلبين" ? "الهند" : "كينيا",
      },
    ]);
  };

  const removeLine = (uid: string) => {
    setLines((prev) => (prev.length > 1 ? prev.filter((li) => li.uid !== uid) : prev));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer) return;

    const preparedLines = lines.map((li) => ({
      profession: li.profession.trim(),
      nationality: li.nationality.trim(),
      orq: Math.max(1, Math.min(50, Math.round(Number(li.orq) || 1))),
      religion: li.religion.trim() || null,
      maxSalarySar:
        !rbac.hideFinancialAmounts && li.maxSalarySar.trim()
          ? Math.max(500, Math.min(25000, Number(li.maxSalarySar)))
          : null,
      requireGccExperience: li.requireGccExperience,
      notes: li.notes.trim() || null,
    }));

    if (preparedLines.some((li) => li.profession.length < 2 || li.nationality.length < 2)) {
      onToast(
        "error",
        t("يرجى تحديد المهنة والجنسية المطلوبة في جميع البنود", "Please fill profession and nationality for all lines")
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{ request: { code: string } }>("/requests", {
        method: "POST",
        offlineLabel: {
          ar: `إنشاء طلب استقدام سريع للعميل (${customer.companyName || customer.fullName})`,
          en: `Quick recruitment request (${customer.companyName || customer.fullName})`,
        },
        body: {
          customerId: customer.id,
          priority,
          notes: generalNotes.trim() || null,
          lineItems: preparedLines,
        },
      });
      onToast(
        "success",
        t(
          `تم إنشاء طلب الاستقدام (${res.request.code}) بعدد ${summary.totalWorkers} عامل/عاملة وتحديث اقتراحات المرشحات المعتمدات`,
          `Request ${res.request.code} created for ${summary.totalWorkers} worker(s)`
        )
      );
      onClose();
      await onSuccess();
    } catch (err) {
      if (isOfflineQueuedError(err)) {
        onToast("info", err.message);
        onClose();
        return;
      }
      onToast(
        "error",
        err instanceof ApiError
          ? err.message
          : t("تعذر إنشاء طلب الاستقدام السريع", "Failed to create quick request")
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open && Boolean(customer)}
      onClose={() => !submitting && onClose()}
      title={t("إنشاء طلب استقدام سريع للعميل", "Quick Recruitment Request Builder")}
      subtitle={
        customer
          ? `${customer.companyName || customer.fullName} · ${customer.code} · ${customer.city}`
          : ""
      }
      maxWidth="max-w-3xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Live Multi-Line Summary Banner */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#17243A] text-white text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Users className="w-4 h-4 text-[#D69A36] shrink-0" />
            <span className="font-bold">
              {t("ملخص بنود العمالة المطلوبة:", "Requested Workers Summary:")}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3 tabular-nums">
            <span>
              {t("إجمالي العمالة:", "Total Workers:")}{" "}
              <strong className="text-[#D69A36] text-sm">{summary.totalWorkers}</strong>
            </span>
            <span className="opacity-40">|</span>
            <span>
              {t("البنود:", "Lines:")} <strong>{lines.length}</strong>
            </span>
            <span className="opacity-40">|</span>
            <span>
              {t("الجنسيات:", "Nationalities:")} <strong>{summary.distinctNats}</strong>
            </span>
          </div>
        </div>

        {/* Request Priority & General Notes */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label={t("أولوية الطلب", "Request Priority")} required>
            <select
              className={INPUT_CLS}
              value={priority}
              onChange={(e) => setPriority(e.target.value as "LOW" | "MEDIUM" | "HIGH" | "URGENT")}
            >
              <option value="LOW">{t("منخفضة", "Low")}</option>
              <option value="MEDIUM">{t("متوسطة", "Medium")}</option>
              <option value="HIGH">{t("عالية", "High")}</option>
              <option value="URGENT">{t("عاجلة", "Urgent")}</option>
            </select>
          </Field>
          <div className="sm:col-span-2">
            <Field label={t("ملاحظات عامة على الطلب (اختياري)", "General Request Notes (Optional)")}>
              <input
                className={INPUT_CLS}
                placeholder={t("مثال: تفضيل سرعة الوصول أو شروط إضافية للأسرة/المنشأة...", "E.g., urgent mobilization or special household requirements...")}
                value={generalNotes}
                onChange={(e) => setGeneralNotes(e.target.value)}
              />
            </Field>
          </div>
        </div>

        {/* Dynamic Request Line Items Builder */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#17243A]">
              <Briefcase className="w-4 h-4 text-[#167D83]" />
              <span>{t("بنود العمالة المطلوبة (مهن وجنسيات متعددة)", "Requested Worker Lines (Multi-Role / Multi-Nationality)")}</span>
            </div>
            <button
              type="button"
              onClick={addLine}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#167D83] bg-[#F0F8F8] text-[#17243A] text-xs font-bold hover:bg-[#167D83] hover:text-white transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t("+ إضافة مهنة / جنسية أخرى", "+ Add Another Role / Nationality")}</span>
            </button>
          </div>

          <datalist id="wasit-quick-professions">
            {COMMON_PROFESSIONS.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
          <datalist id="wasit-quick-nationalities">
            {COMMON_NATIONALITIES.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>

          <div className="space-y-3">
            {lines.map((line, index) => (
              <div
                key={line.uid}
                className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#17243A]">
                    <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-[#17243A] text-white text-[11px] tabular-nums">
                      {index + 1}
                    </span>
                    <span>
                      {t(`بند العمالة #${index + 1}`, `Worker Line #${index + 1}`)}
                    </span>
                  </div>
                  {lines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeLine(line.uid)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t("حذف البند", "Remove")}</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <Field label={t("المهنة المطلوبة", "Job Role")} required>
                    <SmartCombobox
                      required
                      allowCustom
                      value={line.profession}
                      onChange={(val) => updateLine(line.uid, { profession: val })}
                      options={STANDARD_PROFESSIONS}
                      placeholder={t("مثال: عاملة منزلية", "e.g., Domestic Worker")}
                    />
                  </Field>

                  <Field label={t("الجنسية المطلوبة", "Nationality")} required>
                    <SmartCombobox
                      required
                      allowCustom
                      value={line.nationality}
                      onChange={(val) => updateLine(line.uid, { nationality: val })}
                      options={WORLD_NATIONALITIES}
                      placeholder={t("مثال: الفلبين", "e.g., Philippines")}
                    />
                  </Field>

                  <Field label={t("العدد المطلوب", "Quantity")} required>
                    <input
                      type="text"
                      inputMode="numeric"
                      lang="en"
                      required
                      dir="ltr"
                      className={`${INPUT_CLS} bg-white font-mono tabular-nums`}
                      value={toLatinDigits(line.orq)}
                      onChange={(e) =>
                        updateLine(line.uid, {
                          orq: Math.max(1, Math.min(50, Number(sanitizeLatinNumberInput(e.target.value, false)) || 1)),
                        })
                      }
                    />
                  </Field>

                  <Field label={t("الديانة", "Religion")}>
                    <SmartCombobox
                      allowCustom
                      value={line.religion}
                      onChange={(val) => updateLine(line.uid, { religion: val })}
                      options={STANDARD_RELIGIONS}
                      placeholder={t("أي ديانة", "Any Religion")}
                    />
                  </Field>

                  {!rbac.hideFinancialAmounts && (
                    <Field label={t("الحد الأقصى للراتب (ر.س)", "Max Salary (SAR)")}>
                      <input
                        type="text"
                        inputMode="numeric"
                        lang="en"
                        dir="ltr"
                        placeholder="1500"
                        className={`${INPUT_CLS} bg-white font-mono tabular-nums`}
                        value={toLatinDigits(line.maxSalarySar)}
                        onChange={(e) => updateLine(line.uid, { maxSalarySar: sanitizeLatinNumberInput(e.target.value, false) })}
                      />
                    </Field>
                  )}

                  <div className={rbac.hideFinancialAmounts ? "sm:col-span-2 lg:col-span-4" : "sm:col-span-2 lg:col-span-3"}>
                    <Field label={t("شروط ومهارات مطلوبة", "Conditions & Required Skills")}>
                      <input
                        className={`${INPUT_CLS} bg-white`}
                        placeholder={t("مثال: تجيد الطبخ الخليجي، رعاية الأطفال، رخصة قيادة سارية...", "e.g., Gulf cooking, childcare, valid driving license...")}
                        value={line.notes}
                        onChange={(e) => updateLine(line.uid, { notes: e.target.value })}
                      />
                    </Field>
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#17243A] cursor-pointer pt-0.5">
                  <input
                    type="checkbox"
                    checked={line.requireGccExperience}
                    onChange={(e) =>
                      updateLine(line.uid, { requireGccExperience: e.target.checked })
                    }
                  />
                  <span>{t("اشتراط خبرة خليجية سابقة لهذا البند", "Require prior GCC experience for this line")}</span>
                </label>
              </div>
            ))}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200">
          <button
            type="button"
            onClick={addLine}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#167D83] hover:underline cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t("إضافة بند مهنة / جنسية آخر", "Add another role / nationality")}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className={BTN_SECONDARY}
            >
              {t("إلغاء", "Cancel")}
            </button>
            <button type="submit" disabled={submitting} className={BTN_TEAL}>
              <Plus className="w-4 h-4" />
              <span>
                {submitting
                  ? t("جاري إنشاء الطلب...", "Creating Request...")
                  : t(`حفظ وإنشاء الطلب (${summary.totalWorkers})`, `Create Request (${summary.totalWorkers})`)}
              </span>
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
