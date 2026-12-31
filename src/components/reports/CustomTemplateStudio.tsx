import React, { useEffect, useRef, useState } from "react";
import { Eye, FileText, Plus, Printer, Save, Trash2 } from "lucide-react";
import { useI18n } from "../../i18n.tsx";
import { buildUnifiedCustomDocumentHtml } from "../../lib/printDocument.ts";
import { toLatinDigits } from "../../shared/latinDigits.ts";
import type { OfficeProfile } from "../../shared/types.ts";
import { BTN_PRIMARY, BTN_SECONDARY, INPUT_CLS } from "../ui.tsx";

export interface CustomDocumentTemplate {
  id: string;
  title: string;
  docCodePrefix: string;
  body: string;
  updatedAt: string;
}

const STORAGE_KEY = "wasit_custom_print_templates_v1";

const DEFAULT_TEMPLATES: CustomDocumentTemplate[] = [
  {
    id: "tpl-handover-ack",
    title: "إقرار استلام عمالة منزلية",
    docCodePrefix: "DOC-HND",
    body: `نشهد نحن مكتب وسيط التعاون للاستقدام بأن العميل / {اسم_العميل} (رقم الهوية: {رقم_الهوية})\nقد استلم المرشح / {اسم_المرشح} (رقم الجواز: {رقم_الجواز}) بموجب الطلب رقم {رقم_الطلب}.\n\nالمبلغ المسدد: {المبلغ} ر.س\nتاريخ الاستلام: {التاريخ}\nاعتماد الإدارة: {اسم_المدير}`,
    updatedAt: "2026-12-01T00:00:00Z",
  },
  {
    id: "tpl-official-letter",
    title: "خطاب تعريف / متابعة رسمي",
    docCodePrefix: "DOC-LTR",
    body: `السادة المحترمون،\nالسلام عليكم ورحمة الله وبركاته،،،\n\nنفيدكم بأن الطلب رقم {رقم_الطلب} الخاص بالعميل {اسم_العميل} (هوية: {رقم_الهوية}) قيد المتابعة للمرشح {اسم_المرشح} (جواز: {رقم_الجواز}).\n\nوتفضلوا بقبول فائق الاحترام والتقدير.\nالتاريخ: {التاريخ}\nالمدير المعتمد: {اسم_المدير}`,
    updatedAt: "2026-12-01T00:00:00Z",
  },
];

const VARIABLE_CHIPS = [
  { token: "{اسم_العميل}", labelAr: "اسم العميل", labelEn: "Client Name" },
  { token: "{رقم_الهوية}", labelAr: "رقم الهوية", labelEn: "ID Number" },
  { token: "{رقم_الطلب}", labelAr: "رقم الطلب", labelEn: "Request Code" },
  { token: "{اسم_المرشح}", labelAr: "اسم المرشح", labelEn: "Candidate Name" },
  { token: "{رقم_الجواز}", labelAr: "رقم الجواز", labelEn: "Passport No." },
  { token: "{المبلغ}", labelAr: "المبلغ", labelEn: "Amount" },
  { token: "{التاريخ}", labelAr: "التاريخ", labelEn: "Date" },
  { token: "{اسم_المدير}", labelAr: "اسم المدير", labelEn: "Manager Name" },
];

export function CustomTemplateStudio({
  office,
  onOpenPrintPreview,
  onToast,
}: {
  office?: Partial<OfficeProfile> | null;
  onOpenPrintPreview: (payload: { title: string; html: string; fileName: string }) => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { lang, t } = useI18n();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [templates, setTemplates] = useState<CustomDocumentTemplate[]>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CustomDocumentTemplate[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_TEMPLATES;
  });

  const [selectedId, setSelectedId] = useState<string>(() => templates[0]?.id || DEFAULT_TEMPLATES[0].id);
  const activeTpl = templates.find((item) => item.id === selectedId) || templates[0];

  const [title, setTitle] = useState(activeTpl?.title || "");
  const [docCode, setDocCode] = useState(
    `${activeTpl?.docCodePrefix || "DOC"}-${toLatinDigits(new Date().toISOString().slice(0, 10)).replace(/-/g, "")}`
  );
  const [body, setBody] = useState(activeTpl?.body || "");

  const [varsMap, setVarsMap] = useState<Record<string, string>>({
    "{اسم_العميل}": "",
    "{رقم_الهوية}": "",
    "{رقم_الطلب}": "",
    "{اسم_المرشح}": "",
    "{رقم_الجواز}": "",
    "{المبلغ}": "",
    "{التاريخ}": toLatinDigits(new Date().toISOString().slice(0, 10)),
    "{اسم_المدير}": office?.managerName || "",
  });

  useEffect(() => {
    if (office?.managerName && !varsMap["{اسم_المدير}"]) {
      setVarsMap((prev) => ({ ...prev, "{اسم_المدير}": office.managerName || "" }));
    }
  }, [office?.managerName]);

  const persistTemplates = (next: CustomDocumentTemplate[]) => {
    setTemplates(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota
    }
  };

  const handleSelectTemplate = (tpl: CustomDocumentTemplate) => {
    setSelectedId(tpl.id);
    setTitle(tpl.title);
    setDocCode(
      `${tpl.docCodePrefix || "DOC"}-${toLatinDigits(new Date().toISOString().slice(0, 10)).replace(/-/g, "")}`
    );
    setBody(tpl.body);
  };

  const handleNewTemplate = () => {
    const id = `tpl-${Date.now()}`;
    const created: CustomDocumentTemplate = {
      id,
      title: t("قالب مستند جديد", "New Document Template"),
      docCodePrefix: "DOC",
      body: t(
        "عزيزي العميل {اسم_العميل}،\nبخصوص الطلب رقم {رقم_الطلب}...\n\nالتاريخ: {التاريخ}\nالمدير: {اسم_المدير}",
        "Dear {اسم_العميل},\nRegarding request {رقم_الطلب}...\n\nDate: {التاريخ}\nManager: {اسم_المدير}"
      ),
      updatedAt: new Date().toISOString(),
    };
    const next = [created, ...templates];
    persistTemplates(next);
    handleSelectTemplate(created);
    onToast("info", t("تم إنشاء قالب جديد — عدّل النص ثم احفظ", "New template created"));
  };

  const handleSaveTemplate = () => {
    if (!title.trim()) {
      onToast("error", t("يرجى إدخال عنوان القالب", "Please enter a template title"));
      return;
    }
    const next = templates.map((item) =>
      item.id === selectedId
        ? { ...item, title: title.trim(), body, updatedAt: new Date().toISOString() }
        : item
    );
    persistTemplates(next);
    onToast("success", t("تم حفظ القالب بنجاح", "Template saved"));
  };

  const handleDeleteTemplate = (id: string) => {
    if (templates.length <= 1) {
      onToast("error", t("يجب الإبقاء على قالب واحد على الأقل", "At least one template must remain"));
      return;
    }
    const next = templates.filter((item) => item.id !== id);
    persistTemplates(next);
    if (selectedId === id && next[0]) {
      handleSelectTemplate(next[0]);
    }
    onToast("success", t("تم حذف القالب", "Template deleted"));
  };

  const insertTokenAtCursor = (token: string) => {
    const el = textareaRef.current;
    if (!el) {
      setBody((prev) => `${prev}${prev.endsWith(" ") || !prev ? "" : " "}${token}`);
      return;
    }
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const nextBody = body.slice(0, start) + token + body.slice(end);
    setBody(nextBody);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const resolveInterpolatedBody = (): string => {
    let out = body;
    for (const [token, val] of Object.entries(varsMap)) {
      const replacement = toLatinDigits(val || "").trim();
      out = out.split(token).join(replacement || token);
    }
    return toLatinDigits(out);
  };

  const handlePreviewAndPrint = () => {
    const html = buildUnifiedCustomDocumentHtml({
      office,
      lang,
      title: title || t("مستند رسمي", "Official Document"),
      docCode: docCode || "DOC-001",
      bodyText: resolveInterpolatedBody(),
      issueDate: varsMap["{التاريخ}"] || undefined,
      qrSettings: office?.settings?.qrSettings,
      showStamp: true,
    });
    onOpenPrintPreview({
      title: title || t("مستند رسمي", "Official Document"),
      html,
      fileName: `${docCode || "wasit-document"}.pdf`,
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* Templates Sidebar */}
      <div className="lg:col-span-4 border border-[#E2E8F0] rounded-xl bg-white p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-[#0F2933] flex items-center gap-1.5">
            <FileText className="w-4 h-4 text-[#0F766E]" />
            <span>{t("القوالب المحفوظة", "Saved Templates")}</span>
          </span>
          <button
            type="button"
            onClick={handleNewTemplate}
            className={`${BTN_SECONDARY} !py-1 !px-2.5 text-[11px]`}
          >
            <Plus className="w-3.5 h-3.5 text-[#0F766E]" />
            <span>{t("قالب جديد", "New")}</span>
          </button>
        </div>
        <div className="space-y-1.5 max-h-[380px] overflow-y-auto">
          {templates.map((tpl) => {
            const active = tpl.id === selectedId;
            return (
              <div
                key={tpl.id}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 transition-colors cursor-pointer ${
                  active
                    ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F2933]"
                    : "border-[#E2E8F0] bg-white hover:bg-slate-50 text-slate-700"
                }`}
                onClick={() => handleSelectTemplate(tpl)}
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold truncate">{tpl.title}</div>
                  <div className="text-[10px] text-slate-400 font-mono" dir="ltr">
                    {tpl.docCodePrefix}
                  </div>
                </div>
                {templates.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteTemplate(tpl.id);
                    }}
                    className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                    title={t("حذف القالب", "Delete Template")}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Live Editor + Dynamic Variable Chips */}
      <div className="lg:col-span-8 border border-[#E2E8F0] rounded-xl bg-white p-4 space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-[#0F2933] mb-1">
              {t("عنوان المستند", "Document Title")}
            </label>
            <input
              className={INPUT_CLS}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-[#0F2933] mb-1">
              {t("رقم المرجع", "Reference Code")}
            </label>
            <input
              dir="ltr"
              className={`${INPUT_CLS} font-mono`}
              value={docCode}
              onChange={(e) => setDocCode(toLatinDigits(e.target.value))}
            />
          </div>
        </div>

        {/* Variable Chips */}
        <div>
          <div className="text-[11px] font-bold text-[#64748B] mb-1.5">
            {t("إدراج متغير ديناميكي عند موضع المؤشر:", "Insert dynamic variable at cursor:")}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {VARIABLE_CHIPS.map((chip) => (
              <button
                key={chip.token}
                type="button"
                onClick={() => insertTokenAtCursor(chip.token)}
                className="px-2.5 py-1 rounded-lg border border-[#0F766E]/30 bg-[#F0FDFA] hover:bg-[#0F766E] text-[#0F766E] hover:text-white text-[11px] font-bold transition-colors cursor-pointer"
              >
                {lang === "ar" ? chip.labelAr : chip.labelEn}{" "}
                <span className="font-mono opacity-75" dir="ltr">
                  {chip.token}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Live Textarea */}
        <div>
          <label className="block text-[11px] font-bold text-[#0F2933] mb-1">
            {t("محتوى المستند الرسمي", "Official Document Body")}
          </label>
          <textarea
            ref={textareaRef}
            rows={8}
            className={`${INPUT_CLS} leading-relaxed`}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </div>

        {/* Quick Variable Fillers */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3">
          {VARIABLE_CHIPS.map((chip) => (
            <div key={chip.token}>
              <label className="block text-[10px] font-semibold text-[#64748B] mb-0.5 truncate">
                {lang === "ar" ? chip.labelAr : chip.labelEn}
              </label>
              <input
                className={`${INPUT_CLS} !py-1 !text-xs`}
                value={varsMap[chip.token] || ""}
                onChange={(e) =>
                  setVarsMap((prev) => ({ ...prev, [chip.token]: toLatinDigits(e.target.value) }))
                }
                placeholder={chip.token}
              />
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button type="button" onClick={handleSaveTemplate} className={BTN_SECONDARY}>
            <Save className="w-4 h-4 text-[#0F766E]" />
            <span>{t("حفظ القالب", "Save Template")}</span>
          </button>
          <button type="button" onClick={handlePreviewAndPrint} className={BTN_PRIMARY}>
            <Eye className="w-4 h-4" />
            <Printer className="w-4 h-4" />
            <span>{t("معاينة وطباعة بالهوية الرسمية", "Preview & Print Official PDF")}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

