/**
 * WhatsAppAutomationPanel.tsx
 * Phase 5 — Event-driven Automation Rules & Watchdog Execution Log
 */
import React, { useCallback, useEffect, useState } from "react";
import {
  Bot,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Zap,
} from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { toLatinDigits } from "../../shared/latinDigits.ts";
import type { WhatsAppAutomationRule } from "../../shared/types.ts";
import { WASIT_UI_CLASSES } from "../../styles/designTokens.ts";
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEAL, INPUT_CLS, Modal } from "../ui.tsx";

interface Props {
  isAr: boolean;
  onToast: (type: "success" | "error" | "info", msg: string) => void;
}

interface EvalEntry {
  id: string;
  ruleNameAr: string;
  triggerEvent: string;
  entityLabel: string;
  status: string;
  previewText: string;
}

const TRIGGERS: Array<{ value: WhatsAppAutomationRule["triggerEvent"]; labelAr: string; labelEn: string }> = [
  { value: "INTERVIEW_UPCOMING_24H", labelAr: "مقابلة قادمة خلال 24 ساعة", labelEn: "Interview within 24h" },
  { value: "INTERVIEW_UPCOMING_1H", labelAr: "مقابلة قادمة خلال ساعة", labelEn: "Interview within 1h" },
  { value: "DEBT_OVERDUE_7D", labelAr: "فاتورة متأخرة 7+ أيام", labelEn: "Invoice overdue 7+ days" },
  { value: "DEBT_OVERDUE_30D", labelAr: "فاتورة متأخرة 30+ يوماً", labelEn: "Invoice overdue 30+ days" },
  { value: "PROMISE_TO_PAY_DUE", labelAr: "حلول موعد وعد السداد", labelEn: "Payment promise due" },
  { value: "UNANSWERED_48H", labelAr: "محادثة بلا رد 48+ ساعة", labelEn: "Unanswered chat 48+ hours" },
  { value: "INCOMPLETE_REQUEST_7D", labelAr: "طلب ناقص مستندات 7+ أيام", labelEn: "Incomplete request 7+ days" },
];

export const WhatsAppAutomationPanel: React.FC<Props> = ({ isAr, onToast }) => {
  const ar = (a: string, b: string) => (isAr ? a : b);

  const [rules, setRules] = useState<WhatsAppAutomationRule[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [evalEntries, setEvalEntries] = useState<EvalEntry[]>([]);
  const [evaluating, setEvaluating] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [nameAr, setNameAr] = useState("");
  const [triggerEvent, setTriggerEvent] = useState<WhatsAppAutomationRule["triggerEvent"]>("DEBT_OVERDUE_7D");
  const [customBody, setCustomBody] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ rules: WhatsAppAutomationRule[]; canManage: boolean }>(
        "/whatsapp/ops/automation-rules"
      );
      setRules(res.rules || []);
      setCanManage(Boolean(res.canManage));
    } catch (e) {
      onToast("error", (e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/whatsapp/ops/automation-rules", {
        method: "POST",
        body: { nameAr, triggerEvent, customBody, isEnabled: true },
      });
      setCreateOpen(false);
      setNameAr("");
      setCustomBody("");
      onToast("success", ar("تمت إضافة قاعدة الأتمتة", "Automation rule created"));
      await load();
    } catch (err) {
      onToast("error", (err as Error).message);
    }
  };

  const handleToggle = async (rule: WhatsAppAutomationRule) => {
    try {
      await apiRequest(`/whatsapp/ops/automation-rules/${rule.id}`, {
        method: "PATCH",
        body: { isEnabled: !rule.isEnabled },
      });
      setRules((prev) => prev.map((r) => (r.id === rule.id ? { ...r, isEnabled: !r.isEnabled } : r)));
    } catch (err) {
      onToast("error", (err as Error).message);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiRequest(`/whatsapp/ops/automation-rules/${id}`, { method: "DELETE" });
      setRules((prev) => prev.filter((r) => r.id !== id));
      onToast("success", ar("تم حذف القاعدة", "Rule deleted"));
    } catch (err) {
      onToast("error", (err as Error).message);
    }
  };

  const handleEvaluate = async (dryRun: boolean) => {
    setEvaluating(true);
    try {
      const res = await apiRequest<{
        skippedFrozen: boolean;
        matched: number;
        executed: number;
        entries: EvalEntry[];
      }>("/whatsapp/ops/automation-rules/evaluate", {
        method: "POST",
        body: { dryRun },
      });
      setEvalEntries(res.entries || []);
      if (res.skippedFrozen) {
        onToast("info", ar("النظام مجمّد — تم إيقاف التنفيذ الفعلي", "System frozen — live execution skipped"));
      } else {
        onToast(
          "success",
          dryRun
            ? ar(`معاينة تجريبية: ${toLatinDigits(String(res.matched))} مطابقة`, `Dry-run: ${res.matched} matched`)
            : ar(`تم تنفيذ ${toLatinDigits(String(res.executed))} إجراء أتمتة`, `Executed ${res.executed} actions`)
        );
      }
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setEvaluating(false);
    }
  };

  return (
    <div className="space-y-4" dir={isAr ? "rtl" : "ltr"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Zap className="w-5 h-5 text-[#0F766E]" />
          <h3 className="text-sm font-extrabold text-[#0F2933]">
            {ar("محرك الأتمتة المبني على الأحداث (Watchdog)", "Event-Driven Automation Engine")}
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <button className={BTN_SECONDARY} onClick={() => void load()}>
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          {canManage && (
            <>
              <button
                className={BTN_SECONDARY}
                disabled={evaluating}
                onClick={() => void handleEvaluate(true)}
              >
                <Bot className="w-3.5 h-3.5" />
                {ar("معاينة تجريبية", "Dry Run")}
              </button>
              <button
                className={BTN_TEAL}
                disabled={evaluating}
                onClick={() => void handleEvaluate(false)}
              >
                <Play className="w-3.5 h-3.5" />
                {ar("تشغيل التقييم الآن", "Evaluate Now")}
              </button>
              <button className={BTN_PRIMARY} onClick={() => setCreateOpen(true)}>
                <Plus className="w-3.5 h-3.5" />
                {ar("قاعدة جديدة", "New Rule")}
              </button>
            </>
          )}
        </div>
      </div>

      {!canManage && (
        <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          {ar("تعديل قواعد الأتمتة مقصور على المالك والمدير العام.", "Automation management is restricted to Owner & GM.")}
        </div>
      )}

      {loading ? (
        <div className="p-6 text-center text-xs text-slate-400">{ar("جار التحميل...", "Loading...")}</div>
      ) : rules.length === 0 ? (
        <div className={`${WASIT_UI_CLASSES.card} p-8 text-center text-xs text-slate-400`}>
          {ar("لا توجد قواعد أتمتة مضافة بعد", "No automation rules configured yet")}
        </div>
      ) : (
        <div className="space-y-2">
          {rules.map((r) => {
            const trig = TRIGGERS.find((t) => t.value === r.triggerEvent);
            return (
              <div key={r.id} className={`${WASIT_UI_CLASSES.card} p-3 flex items-center justify-between gap-3`}>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-xs text-[#0F2933]">{r.nameAr}</span>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-teal-50 text-[#0F766E] font-semibold">
                      {isAr ? trig?.labelAr || r.triggerEvent : trig?.labelEn || r.triggerEvent}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 truncate mt-1">{r.customBody}</p>
                </div>
                {canManage && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggle(r)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition ${
                        r.isEnabled
                          ? "bg-[#0F766E] text-white"
                          : "bg-slate-200 text-slate-600"
                      }`}
                    >
                      {r.isEnabled ? ar("مفعّل", "Enabled") : ar("معطّل", "Paused")}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(r.id)}
                      className="p-1.5 rounded hover:bg-red-50 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {evalEntries.length > 0 && (
        <div className={`${WASIT_UI_CLASSES.card} p-3 space-y-2`}>
          <div className="text-xs font-extrabold text-[#0F2933]">
            {ar("نتائج آخر تقييم للأتمتة (مع مفاتيح عدم التكرار)", "Latest Automation Evaluation")}
          </div>
          <div className="max-h-48 overflow-y-auto space-y-1.5">
            {evalEntries.map((ev) => (
              <div key={ev.id} className="text-xs p-2 rounded bg-slate-50 border border-[#E2E8F0] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-bold text-[#0F2933]">{ev.ruleNameAr}</span>
                  <span className="text-slate-500"> — {ev.entityLabel}</span>
                </div>
                <span className="px-2 py-0.5 rounded bg-white border border-[#E2E8F0] font-mono text-[10px]">
                  {ev.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {createOpen && (
        <Modal
          open={createOpen}
          title={ar("إضافة قاعدة أتمتة جديدة", "New Automation Rule")}
          onClose={() => setCreateOpen(false)}
        >
          <form onSubmit={(e) => void handleCreate(e)} className="space-y-3" dir={isAr ? "rtl" : "ltr"}>
            <div>
              <label className="block text-xs font-bold mb-1">{ar("اسم القاعدة *", "Rule Name *")}</label>
              <input
                className={INPUT_CLS}
                value={nameAr}
                onChange={(e) => setNameAr(e.target.value)}
                placeholder={ar("مثال: تذكير الفاتورة المتأخرة 7 أيام", "e.g. 7-day overdue reminder")}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">{ar("الحدث المشغّل", "Trigger Event")}</label>
              <select
                className={INPUT_CLS}
                value={triggerEvent}
                onChange={(e) => setTriggerEvent(e.target.value as WhatsAppAutomationRule["triggerEvent"])}
              >
                {TRIGGERS.map((t) => (
                  <option key={t.value} value={t.value}>
                    {isAr ? t.labelAr : t.labelEn}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">{ar("نص الرسالة / المهمة *", "Message / Task Body *")}</label>
              <textarea
                className={`${INPUT_CLS} h-24 resize-none`}
                value={customBody}
                onChange={(e) => setCustomBody(e.target.value)}
                placeholder={ar("السلام عليكم {customer_name}...", "Hello {customer_name}...")}
                required
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className={BTN_SECONDARY} onClick={() => setCreateOpen(false)}>
                {ar("إلغاء", "Cancel")}
              </button>
              <button type="submit" className={BTN_TEAL}>
                {ar("حفظ القاعدة", "Save Rule")}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};

