import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  BookMarked,
  Check,
  Edit2,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { toLatinDigits } from "../../shared/latinDigits.ts";
import { INPUT_CLS, Modal } from "../ui.tsx";
import type { WhatsAppShortcut } from "../../shared/types.ts";

interface WhatsAppShortcutsPanelProps {
  isAr: boolean;
  currentUserId: string;
  isAdmin: boolean;
  /** Values for live variable substitution in shortcut content */
  activeConversationVars?: Record<string, string>;
  onInsert: (text: string) => void;
  onClose: () => void;
}

const VARIABLE_CHIPS: Array<{ key: string; label: string }> = [
  { key: "{اسم_العميل}", label: "اسم العميل" },
  { key: "{الشركة}", label: "الشركة" },
  { key: "{الرصيد}", label: "الرصيد" },
  { key: "{التاريخ}", label: "التاريخ" },
  { key: "{رقم_الطلب}", label: "رقم الطلب" },
  { key: "{اسم_المرشح}", label: "اسم المرشح" },
];

function resolveVars(text: string, vars: Record<string, string> = {}): string {
  let out = text;
  const today = new Date().toLocaleDateString("en-GB");
  const defaults: Record<string, string> = { "{التاريخ}": today, ...vars };
  for (const [k, v] of Object.entries(defaults)) {
    out = out.replaceAll(k, v);
  }
  return out;
}

export function WhatsAppShortcutsPanel({
  isAr,
  currentUserId,
  isAdmin,
  activeConversationVars = {},
  onInsert,
  onClose,
}: WhatsAppShortcutsPanelProps) {
  const [shortcuts, setShortcuts] = useState<WhatsAppShortcut[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<WhatsAppShortcut | null>(null);
  const [form, setForm] = useState({
    command: "",
    title: "",
    content: "",
    category: "عام",
  });
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const contentRef = useRef<HTMLTextAreaElement>(null);

  const fetchShortcuts = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<WhatsAppShortcut[]>("/whatsapp/ops/shortcuts");
      setShortcuts(data || []);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchShortcuts();
  }, [fetchShortcuts]);

  const filtered = shortcuts.filter((s) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return s.command.includes(q) || s.title.includes(q) || s.content.includes(q);
  });

  function openAdd() {
    setEditTarget(null);
    setForm({ command: "", title: "", content: "", category: "عام" });
    setModalOpen(true);
  }

  function openEdit(s: WhatsAppShortcut) {
    setEditTarget(s);
    setForm({ command: s.command, title: s.title, content: s.content, category: s.category || "عام" });
    setModalOpen(true);
  }

  function insertChip(chip: string) {
    const el = contentRef.current;
    if (!el) {
      setForm((f) => ({ ...f, content: f.content + chip }));
      return;
    }
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const newVal = el.value.slice(0, start) + chip + el.value.slice(end);
    setForm((f) => ({ ...f, content: newVal }));
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + chip.length, start + chip.length);
    }, 0);
  }

  async function handleSave() {
    if (!form.command.trim() || !form.content.trim()) return;
    setSaving(true);
    try {
      if (editTarget) {
        const updated = await apiRequest<WhatsAppShortcut>(
          `/whatsapp/ops/shortcuts/${editTarget.id}`,
          {
            method: "PATCH",
            body: {
              title: form.title,
              content: form.content,
              category: form.category,
            },
          }
        );
        setShortcuts((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      } else {
        const created = await apiRequest<WhatsAppShortcut>("/whatsapp/ops/shortcuts", {
          method: "POST",
          body: form,
        });
        setShortcuts((prev) => [created, ...prev]);
      }
      setModalOpen(false);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : (isAr ? "فشل حفظ الاختصار" : "Failed to save shortcut"));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    try {
      await apiRequest(`/whatsapp/ops/shortcuts/${id}`, { method: "DELETE" });
      setShortcuts((prev) => prev.filter((s) => s.id !== id));
      setConfirmDeleteId(null);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : (isAr ? "فشل حذف الاختصار" : "Failed to delete shortcut"));
    }
  }

  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-white shadow-xl max-h-80 flex flex-col overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] px-3 py-2 bg-[#0F2933]">
        <div className="flex items-center gap-1.5">
          <BookMarked className="w-3.5 h-3.5 text-[#C9A227]" />
          <span className="text-xs font-extrabold text-white">
            {isAr ? "الاختصارات السريعة" : "Quick Shortcuts"}
          </span>
          <span className="rounded-full bg-[#0F766E] px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
            {toLatinDigits(String(shortcuts.length))}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-1 rounded-lg bg-[#0F766E] px-2 py-0.5 text-[10px] font-bold text-white hover:bg-[#115E59]"
          >
            <Plus className="w-3 h-3" />
            {isAr ? "إضافة" : "Add"}
          </button>
          <button type="button" onClick={onClose} className="text-slate-300 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="relative border-b border-[#E2E8F0] px-2 py-1.5">
        <Search className="absolute start-4 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={isAr ? "ابحث بالاختصار أو العنوان..." : "Search shortcut or title..."}
          className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] ps-7 pe-2 py-1 text-[11px] focus:border-[#0F766E] focus:outline-none"
        />
      </div>

      {errorMsg && (
        <div className="bg-rose-50 border-b border-rose-200 px-3 py-1.5 text-[11px] font-semibold text-rose-700 flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-rose-500 hover:text-rose-800">
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Shortcut rows */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#E2E8F0]">
        {loading ? (
          <div className="p-4 text-center text-xs text-slate-400">
            {isAr ? "جارٍ التحميل..." : "Loading..."}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-4 text-center text-xs text-slate-400">
            {isAr ? "لا توجد اختصارات مطابقة" : "No shortcuts found"}
          </div>
        ) : (
          filtered.map((s) => {
            const resolved = resolveVars(s.content, activeConversationVars);
            const canDelete = s.createdByUserId === currentUserId || isAdmin;
            return (
              <div
                key={s.id}
                className="group flex items-start gap-2 px-3 py-2 hover:bg-teal-50/60 transition cursor-pointer"
                role="button"
                tabIndex={0}
                onClick={() => onInsert(resolved)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") onInsert(resolved);
                }}
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 mb-0.5">
                    <span className="rounded-full bg-[#0F766E]/10 px-1.5 py-0.5 text-[10px] font-extrabold text-[#0F766E] font-mono">
                      {s.command}
                    </span>
                    <span className="text-[11px] font-bold text-[#0F2933] truncate">
                      {s.title}
                    </span>
                    {s.category && (
                      <span className="rounded-full bg-amber-50 border border-amber-200 px-1 py-0 text-[9px] font-semibold text-amber-700">
                        {s.category}
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-500 line-clamp-1" dir="rtl">
                    {toLatinDigits(resolved)}
                  </p>
                </div>
                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onInsert(resolved);
                    }}
                    className="rounded p-0.5 text-[#0F766E] hover:bg-[#0F766E] hover:text-white"
                    title={isAr ? "إدراج" : "Insert"}
                  >
                    <Check className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openEdit(s);
                    }}
                    className="rounded p-0.5 text-slate-400 hover:text-[#0F766E]"
                    title={isAr ? "تعديل" : "Edit"}
                  >
                    <Edit2 className="w-3 h-3" />
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDeleteId(s.id);
                      }}
                      className="rounded p-0.5 text-slate-400 hover:text-rose-600"
                      title={isAr ? "حذف" : "Delete"}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Add/Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editTarget
            ? isAr
              ? "تعديل الاختصار"
              : "Edit Shortcut"
            : isAr
              ? "إضافة اختصار جديد"
              : "Add Shortcut"
        }
      >
        <div className="space-y-3 min-w-[320px]">
          {!editTarget && (
            <div>
              <label className="block text-xs font-bold text-[#0F2933] mb-1">
                {isAr ? "الاختصار (مثل: /ترحيب)" : "Command (e.g. /welcome)"}
              </label>
              <input
                type="text"
                value={form.command}
                onChange={(e) => setForm((f) => ({ ...f, command: e.target.value }))}
                className={INPUT_CLS}
                placeholder="/اكتب_الاختصار"
                dir="ltr"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-bold text-[#0F2933] mb-1">
              {isAr ? "العنوان" : "Title"}
            </label>
            <input
              type="text"
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              className={INPUT_CLS}
              placeholder={isAr ? "وصف مختصر" : "Short description"}
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-[#0F2933] mb-1">
              {isAr ? "نص الرسالة (يدعم المتغيرات)" : "Message Text (supports variables)"}
            </label>
            <div className="flex flex-wrap gap-1 mb-1.5">
              {VARIABLE_CHIPS.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => insertChip(chip.key)}
                  className="rounded-full bg-[#0F766E]/10 px-1.5 py-0.5 text-[10px] font-bold text-[#0F766E] hover:bg-[#0F766E]/20 font-mono"
                >
                  {chip.key}
                </button>
              ))}
            </div>
            <textarea
              ref={contentRef}
              rows={4}
              value={form.content}
              onChange={(e) => setForm((f) => ({ ...f, content: e.target.value }))}
              className={`${INPUT_CLS} resize-none`}
              placeholder={isAr ? "نص الرسالة..." : "Message text..."}
              dir="rtl"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-[#0F2933] mb-1">
              {isAr ? "الفئة" : "Category"}
            </label>
            <input
              type="text"
              value={form.category}
              onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
              className={INPUT_CLS}
              placeholder={isAr ? "مثل: تحصيل، توظيف، عام" : "e.g. finance, hr, general"}
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-xs font-bold text-[#0F2933] hover:bg-slate-50"
            >
              {isAr ? "إلغاء" : "Cancel"}
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving || !form.command.trim() || !form.content.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-bold text-white hover:bg-[#115E59] disabled:opacity-50"
            >
              {saving
                ? isAr
                  ? "جارٍ الحفظ..."
                  : "Saving..."
                : isAr
                  ? "حفظ"
                  : "Save"}
            </button>
          </div>
        </div>
      </Modal>

      {/* Confirm Delete */}
      {confirmDeleteId && (
        <Modal
          open={true}
          onClose={() => setConfirmDeleteId(null)}
          title={isAr ? "تأكيد الحذف" : "Confirm Delete"}
        >
          <div className="space-y-4 min-w-[260px]">
            <p className="text-sm text-[#0F2933]">
              {isAr ? "هل تريد حذف هذا الاختصار؟" : "Delete this shortcut?"}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-xs font-bold text-[#0F2933] hover:bg-slate-50"
              >
                {isAr ? "إلغاء" : "Cancel"}
              </button>
              <button
                type="button"
                onClick={() => void handleDelete(confirmDeleteId)}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700"
              >
                {isAr ? "حذف" : "Delete"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

