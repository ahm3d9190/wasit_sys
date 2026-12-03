import React, { useState } from "react";
import { sanitizeLatinNumberInput, toLatinDigits } from "../../shared/latinDigits.ts";
import {
  Bot,
  Check,
  MessageCircle,
  Pencil,
  PhoneCall,
  Trash2,
  X,
} from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { openWhatsAppStationChat } from "../../lib/navFocus.ts";
import { useI18n } from "../../i18n.tsx";
import type { CandidateRecord } from "../../shared/types.ts";

export function InternalInterviewActions({
  candidate,
  canConduct,
  onToast,
  onRefresh,
}: {
  candidate: CandidateRecord;
  canConduct: boolean;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
  onRefresh: () => void;
}) {
  const { t } = useI18n();
  const [activePanel, setActivePanel] = useState<"NONE" | "NOTE" | "APPROVE" | "REJECT">("NONE");
  const [channel, setChannel] = useState("اتصال هاتفي");
  const [notes, setNotes] = useState("");
  const [score, setScore] = useState(String(candidate.internalInterviewScore ?? 88));
  const [submitting, setSubmitting] = useState(false);

  const [editingLogId, setEditingLogId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [editingChannel, setEditingChannel] = useState("");

  if (!canConduct) return null;

  const logs = candidate.internalInterviewLogs || [];

  const toggleAiFollowUp = async () => {
    setSubmitting(true);
    try {
      const nextVal = !candidate.aiFollowUpEnabled;
      await apiRequest(`/candidates/${candidate.id}/ai-followup`, {
        method: "PATCH",
        body: { aiFollowUpEnabled: nextVal },
      });
      onToast(
        "success",
        nextVal
          ? t("تم تفعيل متابعة مساعد وسيط تلقائياً", "AI follow-up enabled")
          : t("تم إيقاف متابعة مساعد وسيط", "AI follow-up disabled")
      );
      onRefresh();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر تحديث متابعة مساعد وسيط", "Failed to toggle AI follow-up"));
    } finally {
      setSubmitting(false);
    }
  };

  const submitAction = async (decision: "NOTE_ONLY" | "AVAILABLE_FOR_MATCHING" | "REJECTED_INTERNALLY") => {
    if (decision === "NOTE_ONLY" && notes.trim().length < 2) {
      onToast("error", t("يرجى كتابة ملاحظة التواصل", "Enter contact note"));
      return;
    }
    if (decision === "REJECTED_INTERNALLY" && notes.trim().length < 3) {
      onToast("error", t("يرجى كتابة سبب الرفض الإلزامي", "Mandatory rejection reason required"));
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest(`/candidates/${candidate.id}/internal-interview`, {
        method: "POST",
        body: {
          decision,
          channel,
          notes: notes.trim(),
          score: decision === "AVAILABLE_FOR_MATCHING" ? Number(score || 88) : undefined,
          aiFollowUpEnabled: candidate.aiFollowUpEnabled,
        },
      });
      onToast(
        "success",
        decision === "AVAILABLE_FOR_MATCHING"
          ? t("تم اعتماد المرشح ونقله إلى متاح للمطابقة", "Candidate approved for matching")
          : decision === "REJECTED_INTERNALLY"
            ? t("تم رفض المرشح ونقله إلى المرشحين الملغيين", "Candidate moved to Rejected")
            : t("تم حفظ ملاحظة المقابلة الداخلية", "Interview note saved")
      );
      setActivePanel("NONE");
      setNotes("");
      onRefresh();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر تنفيذ الإجراء", "Action failed"));
    } finally {
      setSubmitting(false);
    }
  };

  const saveEditLog = async (logId: string) => {
    if (editingText.trim().length < 2) return;
    setSubmitting(true);
    try {
      await apiRequest(`/candidates/${candidate.id}/internal-interview/logs/${logId}`, {
        method: "PATCH",
        body: { notes: editingText.trim(), channel: editingChannel },
      });
      setEditingLogId(null);
      onToast("success", t("تم تعديل الملاحظة", "Note updated"));
      onRefresh();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر تعديل الملاحظة", "Failed to update note"));
    } finally {
      setSubmitting(false);
    }
  };

  const deleteLog = async (logId: string) => {
    setSubmitting(true);
    try {
      await apiRequest(`/candidates/${candidate.id}/internal-interview/logs/${logId}`, {
        method: "DELETE",
      });
      onToast("info", t("تم حذف الملاحظة", "Note deleted"));
      onRefresh();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر حذف الملاحظة", "Failed to delete note"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() =>
            openWhatsAppStationChat({
              phone: candidate.phone || "",
              name: candidate.fullName,
              entityType: "candidate",
              entityId: candidate.id,
              entityCode: candidate.code,
              onToast,
            })
          }
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
        >
          <MessageCircle className="w-3.5 h-3.5" />
          <span>{t("مقابلة واتساب", "WhatsApp Interview")}</span>
        </button>

        <button
          type="button"
          disabled={submitting}
          onClick={toggleAiFollowUp}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
            candidate.aiFollowUpEnabled
              ? "bg-indigo-600 text-white border-indigo-600"
              : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
          }`}
          title={t("تفعيل متابعة مساعد وسيط تلقائياً", "Toggle AI Follow-up")}
        >
          <Bot className="w-3.5 h-3.5" />
          <span>{t("متابعة مساعد وسيط", "AI Follow-up")}</span>
        </button>

        <button
          type="button"
          onClick={() => setActivePanel(activePanel === "NOTE" ? "NONE" : "NOTE")}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-[11px] font-bold"
        >
          <PhoneCall className="w-3.5 h-3.5 text-[#167D83]" />
          <span>{t("تواصل خارجي / ملاحظة", "External Contact / Note")}</span>
        </button>

        <button
          type="button"
          onClick={() => setActivePanel(activePanel === "APPROVE" ? "NONE" : "APPROVE")}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#167D83] hover:bg-[#12666b] text-white text-[11px] font-bold"
        >
          <Check className="w-3.5 h-3.5" />
          <span>{t("اعتماد ونقل إلى متاح للمطابقة", "Approve to Matching")}</span>
        </button>

        <button
          type="button"
          onClick={() => setActivePanel(activePanel === "REJECT" ? "NONE" : "REJECT")}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold"
        >
          <X className="w-3.5 h-3.5" />
          <span>{t("رفض وإلغاء", "Reject & Cancel")}</span>
        </button>
      </div>

      {activePanel !== "NONE" && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2 text-xs">
          {activePanel === "NOTE" && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={channel}
                  onChange={(e) => setChannel(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold"
                >
                  <option value="اتصال هاتفي">{t("اتصال هاتفي", "Phone Call")}</option>
                  <option value="إيمو">{t("إيمو (imo)", "imo")}</option>
                  <option value="تيليجرام">{t("تيليجرام", "Telegram")}</option>
                  <option value="أخرى">{t("قناة أخرى", "Other")}</option>
                </select>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t("تفاصيل وملاحظات المقابلة / التواصل...", "Interview / contact notes...")}
                  className="sm:col-span-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div className="flex justify-end gap-1.5">
                <button type="button" onClick={() => setActivePanel("NONE")} className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white font-bold">
                  {t("إلغاء", "Cancel")}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void submitAction("NOTE_ONLY")}
                  className="px-3 py-1 rounded-lg bg-[#167D83] text-white font-bold"
                >
                  {t("حفظ الملاحظة", "Save Note")}
                </button>
              </div>
            </>
          )}

          {activePanel === "APPROVE" && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-0.5">
                    {t("تقييم الاستجابة (0-100)", "Responsiveness Score")}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    lang="en"
                    dir="ltr"
                    value={toLatinDigits(score)}
                    onChange={(e) => setScore(sanitizeLatinNumberInput(e.target.value, false))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold tabular-nums"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-600 mb-0.5">
                    {t("ملاحظة الاعتماد (اختياري)", "Approval Note (Optional)")}
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={t("مثال: متجاوبة وجاهزة للسفر", "e.g. Responsive & ready")}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-1.5">
                <button type="button" onClick={() => setActivePanel("NONE")} className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white font-bold">
                  {t("إلغاء", "Cancel")}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void submitAction("AVAILABLE_FOR_MATCHING")}
                  className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold"
                >
                  {t("تأكيد الاعتماد ونقل للمطابقة", "Confirm Approval")}
                </button>
              </div>
            </>
          )}

          {activePanel === "REJECT" && (
            <>
              <div>
                <label className="block text-[11px] font-bold text-rose-700 mb-1">
                  {t("سبب الرفض والإلغاء (إلزامي) *", "Mandatory Rejection Reason *")}
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t("اذكر سبب رفض المرشح لنقله إلى المرشحين الملغيين...", "Enter rejection reason...")}
                  className="w-full rounded-lg border border-rose-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div className="flex justify-end gap-1.5">
                <button type="button" onClick={() => setActivePanel("NONE")} className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white font-bold">
                  {t("إلغاء", "Cancel")}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void submitAction("REJECTED_INTERNALLY")}
                  className="px-3 py-1 rounded-lg bg-rose-600 text-white font-bold"
                >
                  {t("تأكيد الرفض والإلغاء", "Confirm Reject")}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {logs.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-1.5">
          <p className="text-[11px] font-bold text-slate-600">{t("سجل ملاحظات المقابلة الداخلية:", "Internal Interview Notes:")}</p>
          {logs.map((log) => (
            <div key={log.id} className="text-[11px] bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-100 flex items-start justify-between gap-2">
              {editingLogId === log.id ? (
                <div className="flex-1 flex flex-wrap gap-1.5">
                  <input
                    type="text"
                    value={editingChannel}
                    onChange={(e) => setEditingChannel(e.target.value)}
                    className="w-28 rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
                  />
                  <input
                    type="text"
                    value={editingText}
                    onChange={(e) => setEditingText(e.target.value)}
                    className="flex-1 min-w-[160px] rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
                  />
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void saveEditLog(log.id)}
                    className="px-2 py-1 rounded bg-[#167D83] text-white font-bold"
                  >
                    {t("حفظ", "Save")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingLogId(null)}
                    className="px-2 py-1 rounded border border-slate-200 bg-white font-bold"
                  >
                    {t("إلغاء", "Cancel")}
                  </button>
                </div>
              ) : (
                <>
                  <div className="min-w-0">
                    <span className="font-bold text-[#167D83]">{log.channel}</span>{" "}
                    <span className="text-slate-700">— {log.notes}</span>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      {log.authorName} · {log.createdAt.slice(0, 16).replace("T", " ")}
                    </div>
                  </div>
                  <div className="inline-flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingLogId(log.id);
                        setEditingChannel(log.channel);
                        setEditingText(log.notes);
                      }}
                      className="p-1 text-slate-400 hover:text-[#167D83]"
                      title={t("تعديل", "Edit")}
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteLog(log.id)}
                      className="p-1 text-slate-400 hover:text-rose-600"
                      title={t("حذف", "Delete")}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
