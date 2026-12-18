import React, { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Edit3,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { apiRequest, ApiError } from "../../lib/api.ts";
import { localizeStatus, useI18n } from "../../i18n.tsx";
import {
  BTN_SECONDARY,
  BTN_TEAL,
  ConfirmDialog,
  Field,
  INPUT_CLS,
  Modal,
} from "../ui.tsx";
import type { SupportGuideArticle, SupportGuideCategory } from "../../shared/types.ts";

const GUIDE_CATEGORIES: SupportGuideCategory[] = [
  "GOVERNANCE",
  "RECRUITMENT_MUSANED",
  "CLIENTS_INTERVIEWS",
  "FINANCE_BILLING",
  "GENERAL",
];

export function SupportGuidePanel({
  articles,
  searchQuery,
  canManageGuide,
  onArticlesUpdated,
  onToast,
}: {
  articles: SupportGuideArticle[];
  searchQuery: string;
  canManageGuide: boolean;
  onArticlesUpdated: (list: SupportGuideArticle[]) => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { lang, t } = useI18n();
  const [catFilter, setCatFilter] = useState<"ALL" | SupportGuideCategory>("ALL");
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set(["sop-core-1", "sop-core-2", "sop-core-3", "sop-core-4"]));
  const [editingArticle, setEditingArticle] = useState<SupportGuideArticle | null>(null);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SupportGuideArticle | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [form, setForm] = useState({
    titleAr: "",
    titleEn: "",
    category: "GENERAL" as SupportGuideCategory,
    bodyAr: "",
    bodyEn: "",
  });

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return articles.filter((a) => {
      if (catFilter !== "ALL" && a.category !== catFilter) return false;
      if (!q) return true;
      return (
        a.titleAr.toLowerCase().includes(q) ||
        a.titleEn.toLowerCase().includes(q) ||
        a.bodyAr.toLowerCase().includes(q) ||
        a.bodyEn.toLowerCase().includes(q)
      );
    });
  }, [articles, catFilter, searchQuery]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openCreate = () => {
    setEditingArticle(null);
    setForm({
      titleAr: "",
      titleEn: "",
      category: catFilter === "ALL" ? "GENERAL" : catFilter,
      bodyAr: "",
      bodyEn: "",
    });
    setCreating(true);
  };

  const openEdit = (article: SupportGuideArticle) => {
    setCreating(false);
    setEditingArticle(article);
    setForm({
      titleAr: article.titleAr,
      titleEn: article.titleEn,
      category: article.category,
      bodyAr: article.bodyAr,
      bodyEn: article.bodyEn,
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingArticle) {
        const res = await apiRequest<{ guideArticles: SupportGuideArticle[] }>(
          `/support/guide/${editingArticle.id}`,
          {
            method: "PATCH",
            body: form,
          }
        );
        onArticlesUpdated(res.guideArticles);
        setEditingArticle(null);
        onToast("success", t("تم تحديث بند الدليل التشغيلي", "SOP article updated"));
      } else {
        const res = await apiRequest<{ guideArticles: SupportGuideArticle[] }>("/support/guide", {
          method: "POST",
          body: form,
        });
        onArticlesUpdated(res.guideArticles);
        setCreating(false);
        onToast("success", t("تمت إضافة البند الجديد للدليل التشغيلي", "New SOP article added"));
      }
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر حفظ البند", "Failed to save article"));
    } finally {
      setSaving(false);
    }
  };

  const handleReorder = async (id: string, direction: "UP" | "DOWN") => {
    try {
      const res = await apiRequest<{ guideArticles: SupportGuideArticle[] }>(
        `/support/guide/${id}/reorder`,
        {
          method: "POST",
          body: { direction },
        }
      );
      onArticlesUpdated(res.guideArticles);
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر إعادة الترتيب", "Failed to reorder"));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await apiRequest<{ guideArticles: SupportGuideArticle[] }>(
        `/support/guide/${deleteTarget.id}`,
        { method: "DELETE" }
      );
      onArticlesUpdated(res.guideArticles);
      setDeleteTarget(null);
      onToast("success", t("تم حذف البند المخصص من الدليل", "Custom article deleted"));
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر حذف البند", "Failed to delete"));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 h-fit space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-bold text-[#17243A]">
          <BookOpen className="w-4 h-4 text-[#167D83]" />
          <span>{t("الدليل التشغيلي السريع — وسيط التعاون للاستقدام", "Quick Operational Guide — WASIT SOP")}</span>
        </div>
        {canManageGuide && (
          <button type="button" onClick={openCreate} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#167D83] text-white hover:bg-[#13696e] cursor-pointer">
            <Plus className="w-3.5 h-3.5" />
            <span>{t("إضافة إرشاد", "Add SOP")}</span>
          </button>
        )}
      </div>

      {/* Category Filter Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-100 pb-3">
        <button
          type="button"
          onClick={() => setCatFilter("ALL")}
          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer border ${
            catFilter === "ALL"
              ? "bg-[#17243A] text-white border-[#17243A]"
              : "bg-slate-50 text-slate-600 border-slate-200 hover:text-[#17243A]"
          }`}
        >
          {t("الكل", "All")} ({articles.length})
        </button>
        {GUIDE_CATEGORIES.map((cat) => {
          const count = articles.filter((a) => a.category === cat).length;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCatFilter(cat)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer border ${
                catFilter === cat
                  ? "bg-[#167D83] text-white border-[#167D83]"
                  : "bg-slate-50 text-slate-600 border-slate-200 hover:text-[#17243A]"
              }`}
            >
              {localizeStatus(cat, lang)} ({count})
            </button>
          );
        })}
      </div>

      {/* SOP Article Cards */}
      <div className="space-y-2.5">
        {filtered.length === 0 ? (
          <div className="text-xs text-slate-500 py-4 text-center">
            {t("لا توجد بنود مطابقة في الدليل التشغيلي.", "No matching operational guide articles.")}
          </div>
        ) : (
          filtered.map((art, index) => {
            const expanded = expandedIds.has(art.id) || searchQuery.trim().length > 0;
            return (
              <div
                key={art.id}
                className="border border-slate-200 rounded-xl p-3 bg-white space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => toggleExpand(art.id)}
                    className="text-start flex-1 min-w-0 cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#17243A]">
                      {art.isCoreGovernance && (
                        <ShieldCheck className="w-3.5 h-3.5 text-[#D69A36] shrink-0" />
                      )}
                      <span className="truncate">{lang === "ar" ? art.titleAr : art.titleEn}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {localizeStatus(art.category, lang)}
                      {art.isCoreGovernance
                        ? ` · ${t("حوكمة أساسية", "Core Governance")}`
                        : ""}
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    {canManageGuide && (
                      <>
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => handleReorder(art.id, "UP")}
                          title={t("رفع الأولوية", "Move Up")}
                          className="p-1 text-slate-400 hover:text-[#17243A] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={index === filtered.length - 1}
                          onClick={() => handleReorder(art.id, "DOWN")}
                          title={t("خفض الأولوية", "Move Down")}
                          className="p-1 text-slate-400 hover:text-[#17243A] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(art)}
                          title={t("تعديل", "Edit")}
                          className="p-1 text-slate-500 hover:text-[#167D83] cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {!art.isCoreGovernance && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(art)}
                            title={t("حذف", "Delete")}
                            className="p-1 text-slate-400 hover:text-rose-700 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleExpand(art.id)}
                      className="p-1 text-slate-400 hover:text-[#17243A] cursor-pointer"
                    >
                      {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {expanded && (
                  <p className="text-xs text-slate-700 leading-relaxed pt-1 border-t border-slate-100 whitespace-pre-wrap">
                    {lang === "ar" ? art.bodyAr : art.bodyEn}
                  </p>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Add / Edit SOP Modal */}
      <Modal
        open={creating || Boolean(editingArticle)}
        onClose={() => {
          if (saving) return;
          setCreating(false);
          setEditingArticle(null);
        }}
        title={
          editingArticle
            ? t("تعديل بند في الدليل التشغيلي", "Edit SOP Article")
            : t("إضافة قاعدة أو إرشاد تشغيلي جديد", "Add Operational SOP Article")
        }
      >
        <form onSubmit={handleSave} className="space-y-4">
          <Field label={t("التصنيف", "Category")}>
            <select
              className={INPUT_CLS}
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value as SupportGuideCategory })}
            >
              {GUIDE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {localizeStatus(cat, lang)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("العنوان بالعربية", "Title (Arabic)")} required>
            <input
              required
              minLength={3}
              className={INPUT_CLS}
              value={form.titleAr}
              onChange={(e) => setForm({ ...form, titleAr: e.target.value })}
            />
          </Field>
          <Field label={t("العنوان بالإنجليزية (اختياري)", "Title (English, optional)")}>
            <input
              dir="ltr"
              className={INPUT_CLS}
              value={form.titleEn}
              onChange={(e) => setForm({ ...form, titleEn: e.target.value })}
            />
          </Field>
          <Field label={t("الشرح والإجراء المعتمد بالعربية", "Procedure Body (Arabic)")} required>
            <textarea
              required
              minLength={6}
              rows={4}
              className={INPUT_CLS}
              value={form.bodyAr}
              onChange={(e) => setForm({ ...form, bodyAr: e.target.value })}
            />
          </Field>
          <Field label={t("الشرح بالإنجليزية (اختياري)", "Procedure Body (English, optional)")}>
            <textarea
              dir="ltr"
              rows={3}
              className={INPUT_CLS}
              value={form.bodyEn}
              onChange={(e) => setForm({ ...form, bodyEn: e.target.value })}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setCreating(false);
                setEditingArticle(null);
              }}
              className={BTN_SECONDARY}
            >
              {t("إلغاء", "Cancel")}
            </button>
            <button type="submit" disabled={saving} className={BTN_TEAL}>
              {saving ? t("جارٍ الحفظ...", "Saving...") : t("حفظ البند", "Save SOP")}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        loading={deleting}
        title={t("تأكيد حذف البند التشغيلي", "Confirm Delete SOP Article")}
        message={
          deleteTarget
            ? t(
                `هل تريد حذف البند «${deleteTarget.titleAr}» من الدليل التشغيلي؟`,
                `Delete SOP article "${deleteTarget.titleEn}"?`
              )
            : ""
        }
        confirmLabel={t("حذف البند", "Delete")}
        tone="danger"
      />
    </section>
  );
}
