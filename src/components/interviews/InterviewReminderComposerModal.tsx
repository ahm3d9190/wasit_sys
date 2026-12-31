import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  Edit3,
  MessageCircle,
  Plus,
  RotateCcw,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { useI18n, type Lang } from "../../i18n.tsx";
import {
  DEFAULT_INTERVIEW_MESSAGE_TEMPLATES,
  INTERVIEW_TEMPLATE_PLACEHOLDERS,
  buildWhatsAppLink,
  detectInternalCodesInText,
  loadInterviewMessageTemplates,
  renderInterviewMessageTemplate,
  saveInterviewMessageTemplates,
  stripInternalCodesForExternal,
  type EnrichedInterview,
  type InterviewMessageAudience,
  type InterviewMessageTemplate,
} from "../../lib/interviewsSmartFilter.ts";
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEAL, Modal } from "../ui.tsx";

interface InterviewReminderComposerModalProps {
  open: boolean;
  interview: EnrichedInterview | null;
  officeName: string;
  initialAudience?: InterviewMessageAudience;
  onClose: () => void;
}

export function InterviewReminderComposerModal({
  open,
  interview,
  officeName,
  initialAudience = "CLIENT",
  onClose,
}: InterviewReminderComposerModalProps) {
  const { lang: uiLang } = useI18n();
  const isAr = uiLang === "ar";

  const [templates, setTemplates] = useState<InterviewMessageTemplate[]>(() =>
    typeof window !== "undefined" ? loadInterviewMessageTemplates() : [...DEFAULT_INTERVIEW_MESSAGE_TEMPLATES]
  );
  const [audience, setAudience] = useState<InterviewMessageAudience>(initialAudience);
  const [msgLang, setMsgLang] = useState<Lang>(initialAudience === "DELEGATE" ? "en" : "ar");
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
  const [messageText, setMessageText] = useState<string>("");
  const [copied, setCopied] = useState(false);

  // Template manager state (create / edit)
  const [managerMode, setManagerMode] = useState<"NONE" | "CREATE" | "EDIT">("NONE");
  const [tplName, setTplName] = useState("");
  const [tplBody, setTplBody] = useState("");
  const [tplError, setTplError] = useState<string | null>(null);
  const [tplSavedNote, setTplSavedNote] = useState<string | null>(null);

  const tplBodyRef = useRef<HTMLTextAreaElement | null>(null);

  const filteredTemplates = useMemo(
    () => templates.filter((t) => t.audience === audience && t.lang === msgLang),
    [templates, audience, msgLang]
  );

  // Sync on open / initialAudience change
  useEffect(() => {
    if (!open || !interview) return;
    const loaded = loadInterviewMessageTemplates();
    setTemplates(loaded);
    const nextAudience = initialAudience;
    const nextLang: Lang = nextAudience === "DELEGATE" ? "en" : "ar";
    setAudience(nextAudience);
    setMsgLang(nextLang);
    setManagerMode("NONE");
    setTplError(null);
    setTplSavedNote(null);
    setCopied(false);

    const matching = loaded.filter((t) => t.audience === nextAudience && t.lang === nextLang);
    const first = matching[0] || loaded.find((t) => t.audience === nextAudience) || loaded[0];
    if (first) {
      setSelectedTemplateId(first.id);
      setMessageText(renderInterviewMessageTemplate(first.body, interview, officeName, first.lang));
    }
  }, [open, interview, initialAudience, officeName]);

  // Apply template when switching audience/lang manually
  const selectAudienceAndLang = (nextAudience: InterviewMessageAudience, nextLang: Lang) => {
    if (!interview) return;
    setAudience(nextAudience);
    setMsgLang(nextLang);
    setManagerMode("NONE");
    setTplError(null);
    const matching = templates.filter((t) => t.audience === nextAudience && t.lang === nextLang);
    const first = matching[0];
    if (first) {
      setSelectedTemplateId(first.id);
      setMessageText(renderInterviewMessageTemplate(first.body, interview, officeName, nextLang));
    } else {
      setSelectedTemplateId("");
      setMessageText("");
    }
  };

  const handleSelectTemplate = (tplId: string) => {
    if (!interview) return;
    setSelectedTemplateId(tplId);
    setManagerMode("NONE");
    setTplError(null);
    const tpl = templates.find((t) => t.id === tplId);
    if (tpl) {
      setMessageText(renderInterviewMessageTemplate(tpl.body, interview, officeName, tpl.lang));
    }
  };

  const flashSaved = (msg: string) => {
    setTplSavedNote(msg);
    window.setTimeout(() => setTplSavedNote(null), 2600);
  };

  const openCreateTemplate = (seedFromCurrentText = false) => {
    setTplError(null);
    setTplName("");
    setTplBody(
      seedFromCurrentText
        ? messageText
        : selectedTemplate?.body ||
            (msgLang === "ar"
              ? `السلام عليكم أ/ {clientName}،\nتذكير بموعد مقابلة الواتساب مع {candidateName} ({nationality} — {profession}) يوم {dateTime} بتوقيت الرياض.{meetingLine}\nنسعد بخدمتكم، {officeName}.`
              : `Hello {clientName},\nReminder for your WhatsApp interview with {candidateName} ({nationality} — {profession}) on {dateTime} (Riyadh time).{meetingLine}\nThank you, {officeName}.`)
    );
    setManagerMode("CREATE");
  };

  const openEditTemplate = () => {
    if (!selectedTemplate) return;
    setTplError(null);
    setTplName(selectedTemplate.nameAr);
    setTplBody(selectedTemplate.body);
    setManagerMode("EDIT");
  };

  const insertPlaceholder = (token: string) => {
    const el = tplBodyRef.current;
    if (!el) {
      setTplBody((prev) => prev + token);
      return;
    }
    const start = el.selectionStart ?? tplBody.length;
    const end = el.selectionEnd ?? tplBody.length;
    const next = tplBody.slice(0, start) + token + tplBody.slice(end);
    setTplBody(next);
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const handleSaveTemplate = () => {
    if (!interview) return;
    const cleanName = tplName.trim();
    const cleanBody = tplBody.trim();
    if (cleanName.length < 2) {
      setTplError(isAr ? "يرجى إدخال اسم واضح للقالب (حرفين على الأقل)." : "Please enter a template name (min 2 chars).");
      return;
    }
    if (cleanBody.length < 10) {
      setTplError(isAr ? "يرجى كتابة نص القالب (10 أحرف على الأقل)." : "Please enter template content (min 10 chars).");
      return;
    }

    let nextTemplates: InterviewMessageTemplate[];
    let targetId: string;

    if (managerMode === "EDIT" && selectedTemplateId) {
      targetId = selectedTemplateId;
      nextTemplates = templates.map((t) =>
        t.id === selectedTemplateId
          ? {
              ...t,
              nameAr: cleanName,
              nameEn: cleanName,
              body: cleanBody,
            }
          : t
      );
      flashSaved(isAr ? "تم تحديث القالب وحفظه." : "Template updated.");
    } else {
      targetId = `tpl-custom-${Date.now()}`;
      const created: InterviewMessageTemplate = {
        id: targetId,
        nameAr: cleanName,
        nameEn: cleanName,
        audience,
        lang: msgLang,
        body: cleanBody,
        isBuiltIn: false,
      };
      nextTemplates = [created, ...templates];
      flashSaved(isAr ? "تمت إضافة القالب الجديد بنجاح." : "New template added.");
    }

    setTemplates(nextTemplates);
    saveInterviewMessageTemplates(nextTemplates);
    setSelectedTemplateId(targetId);
    setMessageText(renderInterviewMessageTemplate(cleanBody, interview, officeName, msgLang));
    setManagerMode("NONE");
    setTplError(null);
  };

  const handleDeleteTemplate = () => {
    if (!interview || !selectedTemplate || selectedTemplate.isBuiltIn) return;
    const nextTemplates = templates.filter((t) => t.id !== selectedTemplate.id);
    setTemplates(nextTemplates);
    saveInterviewMessageTemplates(nextTemplates);
    const fallback = nextTemplates.find((t) => t.audience === audience && t.lang === msgLang);
    setSelectedTemplateId(fallback?.id || "");
    setMessageText(fallback ? renderInterviewMessageTemplate(fallback.body, interview, officeName, msgLang) : "");
    setManagerMode("NONE");
    flashSaved(isAr ? "تم حذف القالب المخصص." : "Custom template deleted.");
  };

  const handleResetDefaults = () => {
    if (!interview) return;
    const customOnly = templates.filter((t) => !t.isBuiltIn);
    const merged = [...DEFAULT_INTERVIEW_MESSAGE_TEMPLATES, ...customOnly];
    setTemplates(merged);
    saveInterviewMessageTemplates(merged);
    const first = merged.find((t) => t.audience === audience && t.lang === msgLang) || merged[0];
    setSelectedTemplateId(first.id);
    setMessageText(renderInterviewMessageTemplate(first.body, interview, officeName, first.lang));
    setManagerMode("NONE");
    flashSaved(isAr ? "تمت استعادة القوالب الافتراضية (مع الإبقاء على قوالبك المخصصة)." : "Default templates restored.");
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(messageText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard fallback ignored
    }
  };

  if (!interview) return null;

  const latest = interview.attempts[0];
  const selectedTemplate = templates.find((t) => t.id === selectedTemplateId) || null;
  const recipientPhone = audience === "CLIENT" ? interview.customerPhoneRaw : latest?.delegateWhatsappPhone || "";
  const recipientDisplay = audience === "CLIENT" ? interview.customerPhone : latest?.delegateWhatsappPhone || "";
  const detectedCodes = detectInternalCodesInText(messageText);
  const waHref = buildWhatsAppLink(recipientPhone, messageText);

  const visiblePlaceholders = INTERVIEW_TEMPLATE_PLACEHOLDERS.filter(
    (p) => !p.audience || p.audience === audience
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isAr ? "إعداد وإرسال تذكير المقابلة" : "Compose & Send Interview Reminder"}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        {/* Recipient summary strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
          <div className="min-w-0">
            <span className="font-bold text-[#17243A]">
              {audience === "CLIENT" ? interview.customerName : isAr ? "المندوب / المرشحة" : "Delegate / Candidate"}
            </span>
            <span className="mx-1.5 text-slate-300">·</span>
            <span className="text-slate-600">
              {interview.candidateName} ({interview.candidateNationality} — {interview.candidateProfession})
            </span>
          </div>
          <span dir="ltr" className="font-mono tabular-nums text-slate-700 font-medium">
            {recipientDisplay || (isAr ? "بدون رقم" : "No phone")}
          </span>
        </div>

        {/* Audience + Language Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => selectAudienceAndLang("CLIENT", "ar")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors cursor-pointer ${
                audience === "CLIENT" ? "bg-[#17243A] text-white" : "text-slate-600 hover:text-[#17243A]"
              }`}
            >
              <MessageCircle className="h-3.5 w-3.5" />
              {isAr ? "تذكير العميل" : "Client"}
            </button>
            <button
              type="button"
              onClick={() => selectAudienceAndLang("DELEGATE", "en")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors cursor-pointer ${
                audience === "DELEGATE" ? "bg-[#167D83] text-white" : "text-slate-600 hover:text-[#17243A]"
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              {isAr ? "المندوب / المرشحة" : "Delegate / Candidate"}
            </button>
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => selectAudienceAndLang(audience, "ar")}
              className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                msgLang === "ar" ? "bg-teal-50 text-[#0F766E] border border-teal-200" : "text-slate-500"
              }`}
            >
              العربية
            </button>
            <button
              type="button"
              onClick={() => selectAudienceAndLang(audience, "en")}
              className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                msgLang === "en" ? "bg-teal-50 text-[#0F766E] border border-teal-200" : "text-slate-500"
              }`}
            >
              English
            </button>
          </div>
        </div>

        {/* Template Selector + Controls */}
        <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-bold text-[#17243A] flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-[#167D83]" />
              {isAr ? "قوالب الرسائل الجاهزة والمخصصة" : "Ready & Custom Message Templates"}
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => openCreateTemplate(false)}
                className="inline-flex items-center gap-1 rounded-md border border-[#167D83]/30 bg-teal-50/70 px-2 py-1 text-[11px] font-semibold text-[#0F766E] hover:bg-teal-100/70 cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                {isAr ? "قالب جديد" : "New Template"}
              </button>
              {selectedTemplate && (
                <button
                  type="button"
                  onClick={openEditTemplate}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Edit3 className="h-3 w-3" />
                  {isAr ? "تعديل" : "Edit"}
                </button>
              )}
              {selectedTemplate && !selectedTemplate.isBuiltIn && (
                <button
                  type="button"
                  onClick={handleDeleteTemplate}
                  className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  {isAr ? "حذف" : "Delete"}
                </button>
              )}
              <button
                type="button"
                onClick={handleResetDefaults}
                title={isAr ? "استعادة القوالب الافتراضية" : "Restore default templates"}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-500 hover:bg-slate-50 hover:text-slate-700 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                {isAr ? "الافتراضي" : "Reset"}
              </button>
            </div>
          </div>

          <select
            value={selectedTemplateId}
            onChange={(e) => handleSelectTemplate(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#17243A] focus:border-[#167D83] focus:outline-none focus:ring-2 focus:ring-[#167D83]/20"
          >
            {filteredTemplates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nameAr}
                {t.isBuiltIn ? "" : isAr ? " (مخصص)" : " (Custom)"}
              </option>
            ))}
          </select>

          {tplSavedNote && (
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
              <Check className="h-3.5 w-3.5" />
              <span>{tplSavedNote}</span>
            </div>
          )}

          {/* Inline Create / Edit Template Form */}
          {managerMode !== "NONE" && (
            <div className="mt-2 space-y-2.5 rounded-lg border border-[#167D83]/30 bg-teal-50/30 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#0F2933]">
                  {managerMode === "CREATE"
                    ? isAr
                      ? "إضافة قالب رسالة جديد"
                      : "Create New Template"
                    : isAr
                      ? "تعديل القالب المحدد"
                      : "Edit Selected Template"}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setManagerMode("NONE");
                    setTplError(null);
                  }}
                  className="text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {isAr ? "اسم القالب *" : "Template Name *"}
                </label>
                <input
                  type="text"
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  placeholder={isAr ? "مثال: تذكير مسائي مهذب للعميل" : "e.g. Polite Evening Reminder"}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-[#167D83] focus:outline-none focus:ring-2 focus:ring-[#167D83]/20"
                />
              </div>

              <div>
                <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
                  <label className="text-[11px] font-semibold text-slate-600">
                    {isAr ? "نص القالب (اضغط على المتغير لإدراجه)" : "Template Body (click a tag to insert)"}
                  </label>
                </div>
                <div className="mb-1.5 flex flex-wrap gap-1">
                  {visiblePlaceholders.map((p) => (
                    <button
                      key={p.token}
                      type="button"
                      onClick={() => insertPlaceholder(p.token)}
                      className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#0F766E] hover:border-[#167D83] hover:bg-teal-50 cursor-pointer"
                    >
                      + {isAr ? p.labelAr : p.labelEn}
                    </button>
                  ))}
                </div>
                <textarea
                  ref={tplBodyRef}
                  rows={5}
                  dir={msgLang === "ar" ? "rtl" : "ltr"}
                  value={tplBody}
                  onChange={(e) => setTplBody(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-relaxed focus:border-[#167D83] focus:outline-none focus:ring-2 focus:ring-[#167D83]/20"
                />
              </div>

              {tplError && <p className="text-[11px] font-medium text-rose-700">{tplError}</p>}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setManagerMode("NONE");
                    setTplError(null);
                  }}
                  className={`${BTN_SECONDARY} text-xs py-1 px-2.5`}
                >
                  {isAr ? "إلغاء" : "Cancel"}
                </button>
                <button
                  type="button"
                  onClick={handleSaveTemplate}
                  className={`${BTN_TEAL} text-xs py-1 px-3`}
                >
                  <Save className="h-3.5 w-3.5" />
                  {isAr ? "حفظ القالب وتطبيقه" : "Save & Apply"}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Editable Message Box */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-bold text-[#17243A]">
              {isAr ? "نص الرسالة قبل الإرسال (قابل للتعديل الحر)" : "Message Preview (Fully Editable)"}
            </label>
            <button
              type="button"
              onClick={() => openCreateTemplate(true)}
              className="text-[11px] font-semibold text-[#167D83] hover:underline cursor-pointer"
            >
              {isAr ? "حفظ هذا النص كقالب جديد" : "Save text as new template"}
            </button>
          </div>

          <textarea
            rows={7}
            dir={msgLang === "ar" ? "rtl" : "ltr"}
            value={messageText}
            onChange={(e) => setMessageText(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-[#17243A] focus:border-[#167D83] focus:outline-none focus:ring-2 focus:ring-[#167D83]/20"
          />

          {/* Guard against internal system codes */}
          {detectedCodes.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <div className="flex items-center gap-1.5">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  {isAr
                    ? `تم اكتشاف رموز داخلية داخل الرسالة (${detectedCodes.join("، ")}). يُفضّل عدم إرسالها للعميل.`
                    : `Internal codes detected (${detectedCodes.join(", ")}). Avoid sending internal IDs to clients.`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMessageText((prev) => stripInternalCodesForExternal(prev))}
                className="rounded-md border border-amber-300 bg-white px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
              >
                {isAr ? "إزالة الرموز تلقائياً" : "Remove Codes"}
              </button>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className={`${BTN_SECONDARY} text-xs py-1.5 px-3`}
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? (isAr ? "تم النسخ" : "Copied") : isAr ? "نسخ الرسالة" : "Copy Message"}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className={`${BTN_SECONDARY} text-xs py-1.5 px-3`}>
              {isAr ? "إلغاء" : "Cancel"}
            </button>
            {waHref ? (
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className={`${BTN_PRIMARY} text-xs py-1.5 px-4 bg-[#0F766E] hover:bg-[#115E59]`}
              >
                <MessageCircle className="h-3.5 w-3.5" />
                {isAr ? "إرسال عبر واتساب" : "Send via WhatsApp"}
              </a>
            ) : (
              <span className="text-[11px] text-slate-400">
                {interview.customerPhoneMasked && audience === "CLIENT"
                  ? isAr
                    ? "رقم العميل محجوب بالصلاحية"
                    : "Client phone masked by RBAC"
                  : isAr
                    ? "لا يوجد رقم واتساب صالح — يمكنك النسخ"
                    : "No valid WhatsApp number — copy instead"}
              </span>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
