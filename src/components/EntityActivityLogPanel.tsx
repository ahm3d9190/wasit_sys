import React, { useCallback, useEffect, useState } from "react";
import { ClipboardList, Loader2, Plus, ShieldAlert, Star } from "lucide-react";
import { apiRequest } from "../lib/api.ts";
import { useI18n } from "../i18n.tsx";
import { formatDateTime } from "./ui.tsx";
import type { EntityActivityLogRecord, EntityActivityType, PublicUser } from "../shared/types.ts";

export function EntityActivityLogPanel({
  entityType,
  entityId,
  currentUser,
}: {
  entityType: EntityActivityType;
  entityId: string;
  currentUser?: PublicUser | null;
}) {
  const { lang, t } = useI18n();
  const canView = Boolean(
    currentUser &&
      (currentUser.isOfficeOwner || currentUser.permissions.includes("can_view_entity_audit_log"))
  );

  const [logs, setLogs] = useState<EntityActivityLogRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [onlyImportant, setOnlyImportant] = useState(false);
  const [noteText, setNoteText] = useState("");
  const [noteImportance, setNoteImportance] = useState<"important" | "normal">("normal");
  const [savingNote, setSavingNote] = useState(false);

  const loadLogs = useCallback(async () => {
    if (!canView || !entityId) return;
    setLoading(true);
    try {
      const qs = onlyImportant ? "?importance=important" : "";
      const res = await apiRequest<{ logs: EntityActivityLogRecord[] }>(
        `/audit-logs/${entityType}/${entityId}${qs}`,
        { skipOfflineCache: true }
      );
      setLogs(res.logs || []);
    } catch {
      setLogs([]);
    } finally {
      setLoading(false);
    }
  }, [canView, entityType, entityId, onlyImportant]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  if (!canView) return null;

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    setSavingNote(true);
    try {
      await apiRequest(`/audit-logs/${entityType}/${entityId}/notes`, {
        method: "POST",
        body: {
          notes: noteText.trim(),
          importance: noteImportance,
        },
      });
      setNoteText("");
      await loadLogs();
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#17243A]">
          <ClipboardList className="w-4 h-4 text-[#167D83]" />
          <span>{t("سجل الحركة والملاحظات", "Activity & Notes Log")}</span>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-bold">
          <button
            type="button"
            onClick={() => setOnlyImportant(false)}
            className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
              !onlyImportant ? "bg-teal-700 text-white shadow-sm" : "text-slate-600 hover:text-teal-800"
            }`}
          >
            {t("كل الإجراءات", "All Activity")}
          </button>
          <button
            type="button"
            onClick={() => setOnlyImportant(true)}
            className={`px-2.5 py-1 rounded-md inline-flex items-center gap-1 cursor-pointer transition-colors ${
              onlyImportant ? "bg-amber-600 text-white" : "text-slate-600 hover:text-[#17243A]"
            }`}
          >
            <Star className="w-3 h-3" />
            <span>{t("المهم فقط", "Important Only")}</span>
          </button>
        </div>
      </div>

      {/* Add Timestamped Note */}
      <form onSubmit={handleAddNote} className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={noteText}
          onChange={(e) => setNoteText(e.target.value)}
          placeholder={t("أضف ملاحظة موثقة بالتاريخ والوقت...", "Add timestamped note...")}
          className="flex-1 min-w-[180px] rounded-lg border border-slate-200 bg-slate-50 focus:bg-white px-2.5 py-1.5 text-xs text-[#17243A] focus:outline-none focus:border-[#167D83]"
        />
        <select
          value={noteImportance}
          onChange={(e) => setNoteImportance(e.target.value as "important" | "normal")}
          className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-[#17243A]"
        >
          <option value="normal">{t("عادي", "Normal")}</option>
          <option value="important">{t("مهم", "Important")}</option>
        </select>
        <button
          type="submit"
          disabled={savingNote || !noteText.trim()}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#167D83] hover:bg-[#12686D] disabled:opacity-45 text-white text-[11px] font-bold cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{savingNote ? t("جارٍ الحفظ...", "Saving...") : t("حفظ الملاحظة", "Add Note")}</span>
        </button>
      </form>

      {/* Logs Feed */}
      <div className="max-h-56 overflow-y-auto overscroll-contain divide-y divide-slate-100 border border-slate-100 rounded-lg">
        {loading ? (
          <div className="py-6 flex items-center justify-center text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin me-2" />
            {t("جارٍ تحميل السجل...", "Loading activity...")}
          </div>
        ) : logs.length === 0 ? (
          <div className="py-5 text-center text-[11px] text-slate-400">
            {t("لا توجد حركات أو ملاحظات مسجلة بعد.", "No activity logs recorded yet.")}
          </div>
        ) : (
          logs.map((l) => (
            <div key={l.id} className="p-2.5 text-xs space-y-0.5 hover:bg-slate-50/70">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[#17243A] inline-flex items-center gap-1.5">
                  {l.importance === "important" && (
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  )}
                  <span>{l.summaryAr}</span>
                </span>
                <span className="text-[10px] text-slate-400 shrink-0">
                  {formatDateTime(l.createdAt, lang)}
                </span>
              </div>
              {l.notes && <div className="text-[11px] text-slate-600">{l.notes}</div>}
              <div className="text-[10px] text-slate-400">
                {t("بواسطة:", "By:")} {l.actorName}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

