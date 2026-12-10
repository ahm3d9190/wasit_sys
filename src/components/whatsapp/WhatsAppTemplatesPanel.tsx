/**
 * WhatsAppTemplatesPanel.tsx
 * Batch 2 — Smart Templates panel for WhatsApp Ops Center
 * Dynamic variable resolution + PDF document picker
 */
import React, { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  FileText,
  Loader2,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { toLatinDigits } from "../../shared/latinDigits.ts";
import { WASIT_UI_CLASSES } from "../../styles/designTokens.ts";
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEAL, INPUT_CLS, Modal } from "../ui.tsx";
import type { WhatsAppTemplate } from "../../shared/types.ts";

// ── Types ────────────────────────────────────────────────────────────────────

interface LinkedDocument {
  id: string;
  name: string;
  type: "invoice" | "quote" | "vault";
  url: string;
  entityName?: string;
}

interface VariableValues {
  customer_name?: string;
  candidate_name?: string;
  request_number?: string;
  invoice_number?: string;
  outstanding_balance?: string;
  payment_due_date?: string;
  interview_date?: string;
  interview_time?: string;
  employee_name?: string;
  [key: string]: string | undefined;
}

interface Props {
  isAr: boolean;
  onToast: (type: "success" | "error" | "info", msg: string) => void;
  /** Called when user applies a template — sets messageText and optional attachment in OpsCenter */
  onApplyTemplate: (text: string, attachmentId?: string, attachmentName?: string) => void;
  /** Context variables to auto-fill (from active chat entity) */
  contextVars?: VariableValues;
}

// ── Constants ────────────────────────────────────────────────────────────────

const ALL_VARIABLES = [
  { key: "customer_name", labelAr: "اسم العميل", labelEn: "Customer Name" },
  { key: "candidate_name", labelAr: "اسم المرشح", labelEn: "Candidate Name" },
  { key: "request_number", labelAr: "رقم الطلب", labelEn: "Request #" },
  { key: "invoice_number", labelAr: "رقم الفاتورة", labelEn: "Invoice #" },
  { key: "outstanding_balance", labelAr: "الرصيد المستحق", labelEn: "Outstanding Balance" },
  { key: "payment_due_date", labelAr: "تاريخ السداد", labelEn: "Payment Due Date" },
  { key: "interview_date", labelAr: "تاريخ المقابلة", labelEn: "Interview Date" },
  { key: "interview_time", labelAr: "وقت المقابلة", labelEn: "Interview Time" },
  { key: "employee_name", labelAr: "اسم الموظف", labelEn: "Employee Name" },
];

/** Resolve variables in template body */
const resolveVariables = (body: string, vars: VariableValues): string => {
  let result = body;
  for (const [key, val] of Object.entries(vars)) {
    if (val !== undefined) {
      result = result.replaceAll(`{${key}}`, toLatinDigits(val));
    }
  }
  return result;
};

// ── Empty form ────────────────────────────────────────────────────────────────

const EMPTY_FORM = { nameAr: "", nameEn: "", body: "", variables: [] as string[], attachmentType: "none" as "none" | "invoice" | "quote" | "vault" };

// ── Component ─────────────────────────────────────────────────────────────────

export const WhatsAppTemplatesPanel: React.FC<Props> = ({ isAr, onToast, onApplyTemplate, contextVars = {} }) => {
  const [templates, setTemplates] = useState<WhatsAppTemplate[]>([]);
  const [documents, setDocuments] = useState<LinkedDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedTemplate, setSelectedTemplate] = useState<WhatsAppTemplate | null>(null);
  const [previewVars, setPreviewVars] = useState<VariableValues>({});
  const [selectedDocId, setSelectedDocId] = useState<string>("");
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ nameAr: "", nameEn: "", body: "", variables: [] as string[], attachmentType: "none" as "none" | "invoice" | "quote" | "vault" });
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);

  const ar = (a: string, b: string) => (isAr ? a : b);

  // ── Fetch ──────────────────────────────────────────────────────────────────

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [tRes, dRes] = await Promise.all([
        apiRequest<{ templates: WhatsAppTemplate[] }>("/whatsapp/ops/templates"),
        apiRequest<{
          documents: Array<{
            id: string;
            name?: string;
            title?: string;
            fileName?: string;
            type?: "invoice" | "quote" | "vault";
            kind?: string;
            url?: string;
            entityName?: string;
            entityCode?: string | null;
          }>;
        }>("/whatsapp/ops/documents"),
      ]);
      setTemplates(tRes.templates ?? []);
      setDocuments(
        (dRes.documents ?? []).map((d) => ({
          id: d.id,
          name: d.name || d.title || d.fileName || d.id,
          type:
            d.type ||
            (d.kind === "INVOICE" ? "invoice" : d.kind === "QUOTE" ? "quote" : "vault"),
          url: d.url || "",
          entityName: d.entityName || d.entityCode || undefined,
        }))
      );
    } catch (e) {
      onToast("error", (e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => { void load(); }, [load]);

  // Merge context vars with manual overrides
  useEffect(() => {
    setPreviewVars({ ...contextVars });
  }, [contextVars]);

  // ── Derived ────────────────────────────────────────────────────────────────

  const filtered = templates.filter((t) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (t.nameAr + " " + t.nameEn).toLowerCase().includes(q) || t.body.toLowerCase().includes(q);
  });

  const previewText = selectedTemplate
    ? resolveVariables(selectedTemplate.body, previewVars)
    : "";

  const selectedDoc = documents.find((d) => d.id === selectedDocId);

  // Extract variables used in template body
  const usedVars = selectedTemplate
    ? ALL_VARIABLES.filter((v) => selectedTemplate.body.includes(`{${v.key}}`))
    : [];

  // ── Apply ──────────────────────────────────────────────────────────────────

  const handleApply = () => {
    if (!selectedTemplate) return;
    onApplyTemplate(previewText, selectedDocId || undefined, selectedDoc?.name);
    onToast("success", ar("تم تطبيق القالب", "Template applied"));
  };

  // ── Create ─────────────────────────────────────────────────────────────────

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.nameAr.trim() || !form.body.trim()) return;
    setSubmitting(true);
    try {
      await apiRequest("/whatsapp/ops/templates", {
        method: "POST",
        body: { nameAr: form.nameAr, nameEn: form.nameEn || form.nameAr, body: form.body, variables: form.variables, attachmentType: form.attachmentType },
      });
      onToast("success", ar("تم إنشاء القالب", "Template created"));
      setCreateOpen(false);
      setForm({ nameAr: "", nameEn: "", body: "", variables: [], attachmentType: "none" });
      void load();
    } catch (e) {
      onToast("error", (e as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeleting(id);
    try {
      await apiRequest(`/whatsapp/ops/templates`, {
        method: "DELETE",
        body: { id },
      });
      setTemplates((prev) => prev.filter((t) => t.id !== id));
      if (selectedTemplate?.id === id) setSelectedTemplate(null);
      onToast("success", ar("تم حذف القالب", "Template deleted"));
    } catch (e) {
      onToast("error", (e as Error).message);
    } finally {
      setDeleting(null);
    }
  };

  // Insert variable into form body
  const insertVar = (key: string) => {
    setForm((f) => ({ ...f, body: f.body + `{${key}}`, variables: Array.from(new Set([...f.variables, key])) }));
  };

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className={`flex flex-col gap-4 ${isAr ? "font-arabic" : ""}`} dir={isAr ? "rtl" : "ltr"}>
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BookOpen className="w-5 h-5 text-[#0F766E]" />
          <h2 className="text-base font-extrabold text-[#0F2933]">{ar("القوالب الذكية", "Smart Templates")}</h2>
          <span className="text-xs bg-[#0F766E]/10 text-[#0F766E] font-bold px-2 py-0.5 rounded-full">
            {toLatinDigits(String(filtered.length))}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute start-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
            <input
              className={`${INPUT_CLS} ps-8 w-44 text-sm`}
              placeholder={ar("بحث بالقوالب...", "Search templates...")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <button className={BTN_SECONDARY} onClick={() => void load()}><RefreshCw className="w-3.5 h-3.5" /></button>
          <button className={BTN_PRIMARY} onClick={() => setCreateOpen(true)}>
            <Plus className="w-3.5 h-3.5" />
            {ar("قالب جديد", "New Template")}
          </button>
        </div>
      </div>

      {/* Two-column layout */}
      <div className="grid grid-cols-5 gap-4">
        {/* Left: Template list */}
        <div className={`col-span-2 ${WASIT_UI_CLASSES.card} overflow-y-auto max-h-[480px]`}>
          {loading ? (
            <div className="flex items-center justify-center h-32 gap-2 text-slate-400">
              <RefreshCw className="w-4 h-4 animate-spin" />{ar("جار التحميل...", "Loading...")}
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-400">
              {ar("لا توجد قوالب", "No templates found")}
            </div>
          ) : (
            <ul className="divide-y divide-[#E2E8F0]">
              {filtered.map((tmpl) => (
                <li
                  key={tmpl.id}
                  className={`flex items-start gap-2 p-3 cursor-pointer hover:bg-teal-50 transition-colors
                    ${selectedTemplate?.id === tmpl.id ? "bg-teal-50 border-s-2 border-[#0F766E]" : ""}`}
                  onClick={() => { setSelectedTemplate(tmpl); setSelectedDocId(""); }}
                >
                  <BookOpen className="w-4 h-4 text-[#0F766E] flex-shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-[#0F2933] truncate">{isAr ? tmpl.nameAr : tmpl.nameEn}</p>
                    <p className="text-xs text-slate-400 truncate mt-0.5">{tmpl.body.substring(0, 60)}...</p>
                  </div>
                  <button
                    className="p-1 rounded hover:bg-red-100 text-slate-300 hover:text-red-500 transition-colors flex-shrink-0"
                    onClick={(e) => { e.stopPropagation(); void handleDelete(tmpl.id); }}
                    disabled={deleting === tmpl.id}
                    title={ar("حذف القالب", "Delete template")}
                  >
                    {deleting === tmpl.id
                      ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      : <Trash2 className="w-3.5 h-3.5" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Right: Preview & variable editor */}
        <div className="col-span-3 flex flex-col gap-3">
          {selectedTemplate ? (
            <>
              {/* Variable inputs */}
              {usedVars.length > 0 && (
                <div className={`${WASIT_UI_CLASSES.card} p-3`}>
                  <p className="text-xs font-bold text-slate-500 mb-2">{ar("تعبئة المتغيرات", "Fill Variables")}</p>
                  <div className="grid grid-cols-2 gap-2">
                    {usedVars.map((v) => (
                      <div key={v.key}>
                        <label className="block text-xs text-slate-500 mb-0.5">{isAr ? v.labelAr : v.labelEn}</label>
                        <input
                          className={`${INPUT_CLS} text-xs py-1`}
                          value={previewVars[v.key] ?? ""}
                          onChange={(e) => setPreviewVars((prev) => ({ ...prev, [v.key]: e.target.value }))}
                          placeholder={`{${v.key}}`}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Preview */}
              <div className={`${WASIT_UI_CLASSES.card} p-3 flex-1`}>
                <p className="text-xs font-bold text-slate-500 mb-2">{ar("معاينة الرسالة", "Message Preview")}</p>
                <div
                  className="bg-[#DCF8C6] rounded-xl p-3 text-sm text-[#0F2933] leading-relaxed whitespace-pre-wrap min-h-[80px] shadow-sm"
                  dir="auto"
                >
                  {previewText || <span className="text-slate-300">{ar("اختر قالباً للمعاينة...", "Select a template to preview...")}</span>}
                </div>
              </div>

              {/* Document picker */}
              <div className={`${WASIT_UI_CLASSES.card} p-3`}>
                <p className="text-xs font-bold text-slate-500 mb-2 flex items-center gap-1">
                  <Paperclip className="w-3.5 h-3.5" />
                  {ar("إرفاق مستند (اختياري)", "Attach Document (Optional)")}
                </p>
                <select
                  className={`${INPUT_CLS} text-xs`}
                  value={selectedDocId}
                  onChange={(e) => setSelectedDocId(e.target.value)}
                >
                  <option value="">{ar("— بدون مرفق —", "— No attachment —")}</option>
                  {documents.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      [{isAr
                        ? doc.type === "invoice" ? "فاتورة"
                        : doc.type === "quote" ? "عرض سعر" : "وثيقة"
                        : doc.type === "invoice" ? "Invoice"
                        : doc.type === "quote" ? "Quote" : "Doc"}]
                      {" "}{doc.name}{doc.entityName ? ` — ${doc.entityName}` : ""}
                    </option>
                  ))}
                </select>
              </div>

              {/* Apply button */}
              <button className={`${BTN_TEAL} w-full`} onClick={handleApply}>
                {ar("تطبيق القالب وإرساله", "Apply Template & Send")}
              </button>
            </>
          ) : (
            <div className={`${WASIT_UI_CLASSES.card} p-10 text-center flex-1`}>
              <BookOpen className="w-10 h-10 text-slate-200 mx-auto mb-2" />
              <p className="text-sm text-slate-400">
                {ar("اختر قالباً من القائمة للمعاينة والتعبئة", "Select a template from the list to preview and fill")}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Create template modal */}
      {createOpen && (
        <Modal
          open={createOpen}
          title={ar("إنشاء قالب جديد", "Create New Template")}
          onClose={() => { setCreateOpen(false); setForm({ ...EMPTY_FORM }); }}
        >
          <form onSubmit={(e) => void handleCreate(e)} className="space-y-4" dir={isAr ? "rtl" : "ltr"}>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">{ar("الاسم بالعربية *", "Name (Arabic) *")}</label>
                <input
                  className={INPUT_CLS}
                  value={form.nameAr}
                  onChange={(e) => setForm((f) => ({ ...f, nameAr: e.target.value }))}
                  placeholder="مثال: تذكير بالمديونية"
                  dir="rtl"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{ar("الاسم بالإنجليزية", "Name (English)")}</label>
                <input
                  className={INPUT_CLS}
                  value={form.nameEn}
                  onChange={(e) => setForm((f) => ({ ...f, nameEn: e.target.value }))}
                  placeholder="e.g. Debt Reminder"
                  dir="ltr"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">{ar("نص الرسالة *", "Message Body *")}</label>
              <textarea
                className={`${INPUT_CLS} h-32 resize-none`}
                value={form.body}
                onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
                placeholder={ar("أدخل نص الرسالة، استخدم {customer_name} للمتغيرات", "Enter message, use {customer_name} for variables")}
                dir="auto"
                required
              />
              {/* Variable insertion chips */}
              <div className="flex flex-wrap gap-1 mt-2">
                <span className="text-xs text-slate-400 me-1">{ar("إدراج:", "Insert:")}</span>
                {ALL_VARIABLES.map((v) => (
                  <button
                    type="button"
                    key={v.key}
                    className="text-xs px-2 py-0.5 rounded-full bg-slate-100 hover:bg-teal-100 hover:text-[#0F766E] text-slate-600 font-mono transition-colors"
                    onClick={() => insertVar(v.key)}
                  >
                    {`{${v.key}}`}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className={BTN_SECONDARY} onClick={() => { setCreateOpen(false); setForm({ ...EMPTY_FORM }); }}>
                {ar("إلغاء", "Cancel")}
              </button>
              <button type="submit" className={BTN_TEAL} disabled={submitting}>
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {ar("إنشاء القالب", "Create Template")}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
