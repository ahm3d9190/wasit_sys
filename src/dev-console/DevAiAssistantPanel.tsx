import React, { useEffect, useState } from "react";
import {
  Activity,
  Bot,
  ChevronDown,
  ChevronUp,
  Cpu,
  Play,
  Send,
  ShieldAlert,
  Sparkles,
  Terminal,
  Wrench,
} from "lucide-react";
import { devApiRequest } from "../core/security/authHelpers";

interface DevAiMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: string;
  executedTools?: Array<{ toolName: string; result: unknown }>;
}

interface DevAiAssistantPanelProps {
  onNotify: (message: string, tone?: "success" | "error") => void;
}

const QUICK_DEV_PROMPTS = [
  {
    label: "تشخيص شامل للنظام",
    prompt: "افحص تشخيصات النظام وحالة التخزين والأخطاء",
    toolName: "inspect_system_diagnostics",
    args: {},
  },
  {
    label: "فحص حساب المالك",
    prompt: "افحص حساب المالك والصلاحيات",
    toolName: "analyze_account_and_rbac_issues",
    args: { identifier: "owner", autoRepair: false },
  },
  {
    label: "إصلاح حسابات الإدارة",
    prompt: "إصلاح تلقائي لحساب المالك والمدير العام",
    toolName: "analyze_account_and_rbac_issues",
    args: { identifier: "owner", autoRepair: true },
  },
  {
    label: "تحليل الأخطاء والسجلات",
    prompt: "تحليل سجلات الأخطاء والتدقيق",
    toolName: "analyze_codebase_and_logs",
    args: {},
  },
  {
    label: "تشغيل الإصلاح الذاتي",
    prompt: "تشغيل الإصلاح الذاتي للنظام وتنظيف الجلسات",
    toolName: "run_system_health_repair",
    args: {},
  },
  {
    label: "مؤشرات الأداء الشاملة",
    prompt: "تحليل مؤشرات الأداء الشاملة عبر كافة الوحدات",
    toolName: "analyze_operations_kpis",
    args: {},
  },
  {
    label: "سلة المهملات",
    prompt: "استعراض العناصر المحذوفة في سلة المهملات",
    toolName: "list_recycle_bin",
    args: {},
  },
  {
    label: "محادثات واتساب",
    prompt: "عرض محادثات واتساب النشطة",
    toolName: "search_whatsapp_chats",
    args: { query: "" },
  },
];

interface DevToolEntry {
  name: string;
  module?: string;
  labelAr: string;
}

export function DevAiAssistantPanel({ onNotify }: DevAiAssistantPanelProps) {
  const [engineMode, setEngineMode] = useState<"OFFLINE_LOCAL" | "CUSTOM_MULTI_MODEL">(
    "OFFLINE_LOCAL"
  );
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [toolsList, setToolsList] = useState<DevToolEntry[]>([]);
  const [runnerOpen, setRunnerOpen] = useState(false);
  const [selectedTool, setSelectedTool] = useState("inspect_system_diagnostics");
  const [toolArgsJson, setToolArgsJson] = useState("{}");
  const [observability, setObservability] = useState<{
    successRatePct: number;
    totalExecutions: number;
    activeSkills: number;
    totalSkills: number;
    proactiveBottlenecks: { overdueInvoices: number; stalledRequests: number; pendingTasks: number };
  } | null>(null);

  useEffect(() => {
    void devApiRequest<{ tools: DevToolEntry[] }>("/ai/tools")
      .then((res) => {
        if (Array.isArray(res.tools)) setToolsList(res.tools);
      })
      .catch(() => {});
    void devApiRequest<{
      successRatePct: number;
      totalExecutions: number;
      activeSkills: number;
      totalSkills: number;
      proactiveBottlenecks: { overdueInvoices: number; stalledRequests: number; pendingTasks: number };
    }>("/ai/observability")
      .then((obs) => setObservability(obs))
      .catch(() => {});
  }, []);

  const handleRunDirectTool = async () => {
    try {
      const parsedArgs = JSON.parse(toolArgsJson || "{}") as Record<string, unknown>;
      await sendMessage(`تشغيل الأداة: ${selectedTool}`, {
        toolName: selectedTool,
        args: parsedArgs,
      });
    } catch {
      onNotify("صيغة JSON للمعاملات غير صالحة", "error");
    }
  };
  const [messages, setMessages] = useState<DevAiMessage[]>([
    {
      id: "welcome-dev-ai",
      role: "assistant",
      text: "مرحباً بك في «مساعد المطور الشامل» (DEVELOPER_GOD_MODE). لديك صلاحية قراءة وكتابة وتشخيص وإصلاح غير مقيدة عبر جميع وحدات النظام وقاعدة البيانات، ويعمل المساعد محلياً (OFFLINE_LOCAL) أو عبر النماذج المتصلة (CUSTOM_MULTI_MODEL).",
      timestamp: new Date().toLocaleTimeString("en-GB", { hour12: false }),
    },
  ]);

  const sendMessage = async (
    text: string,
    explicitTool?: { toolName: string; args: Record<string, unknown> }
  ) => {
    const trimmed = text.trim();
    if (!trimmed && !explicitTool) return;

    const userMsg: DevAiMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: trimmed || explicitTool?.toolName || "",
      timestamp: new Date().toLocaleTimeString("en-GB", { hour12: false }),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setSending(true);

    try {
      const res = await devApiRequest<{
        reply: string;
        engineMode: string;
        godMode: boolean;
        executedTools: Array<{ toolName: string; result: unknown }>;
      }>("/ai/chat", {
        method: "POST",
        body: {
          message: trimmed,
          toolName: explicitTool?.toolName,
          args: explicitTool?.args,
          engineMode,
          language: "ar",
        },
      });

      const assistantMsg: DevAiMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        text: res.reply,
        timestamp: new Date().toLocaleTimeString("en-GB", { hour12: false }),
        executedTools: res.executedTools,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "تعذر تنفيذ أمر مساعد المطور";
      onNotify(msg, "error");
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          text: `خطأ: ${msg}`,
          timestamp: new Date().toLocaleTimeString("en-GB", { hour12: false }),
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-4" dir="rtl">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#0F766E]/35 bg-[#0F2933] p-4 text-white">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0F766E] text-white">
            <Bot className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-white">مساعد المطور الشامل (مساعد وسيط)</h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#C9A227]/20 px-2.5 py-0.5 text-[10px] font-bold text-[#C9A227]">
                <ShieldAlert className="h-3 w-3" />
                DEVELOPER_GOD_MODE
              </span>
            </div>
            <p className="text-xs text-slate-300">
              صلاحية غير مقيدة للفحص والتشخيص والإصلاح التلقائي عبر كافة الوحدات والسجلات وقواعد البيانات.
            </p>
          </div>
        </div>

        {/* Engine Mode Switch */}
        <div className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-900/70 p-1 text-[11px]">
          <button
            type="button"
            onClick={() => setEngineMode("OFFLINE_LOCAL")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition ${
              engineMode === "OFFLINE_LOCAL"
                ? "bg-[#0F766E] text-white"
                : "text-slate-300 hover:text-white"
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            <span>OFFLINE_LOCAL</span>
          </button>
          <button
            type="button"
            onClick={() => setEngineMode("CUSTOM_MULTI_MODEL")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition ${
              engineMode === "CUSTOM_MULTI_MODEL"
                ? "bg-[#C9A227] text-[#0F2933]"
                : "text-slate-300 hover:text-white"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>CUSTOM_MULTI_MODEL</span>
          </button>
        </div>
      </div>

      {/* Observability & Proactive Bottlenecks Strip */}
      {observability && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-[11px]" dir="ltr">
          <div className="rounded-xl border border-[#0F766E]/35 bg-slate-900/90 px-3 py-2 text-slate-200">
            Success Rate: <strong className="text-emerald-400">{observability.successRatePct}%</strong> ({observability.totalExecutions})
          </div>
          <div className="rounded-xl border border-[#0F766E]/35 bg-slate-900/90 px-3 py-2 text-slate-200">
            Local Skills: <strong className="text-teal-300">{observability.activeSkills}/{observability.totalSkills}</strong>
          </div>
          <button
            type="button"
            disabled={sending}
            onClick={() =>
              void sendMessage("فحص الفواتير المفتوحة والمتأخرة", {
                toolName: "list_overdue_invoices",
                args: {},
              })
            }
            className="rounded-xl border border-[#C9A227]/35 bg-slate-900/90 px-3 py-2 text-left text-slate-200 hover:bg-[#C9A227]/15 cursor-pointer"
          >
            Open Invoices: <strong className="text-[#C9A227]">{observability.proactiveBottlenecks.overdueInvoices}</strong>
          </button>
          <button
            type="button"
            disabled={sending}
            onClick={() =>
              void sendMessage("تحليل مؤشرات الأداء والطلبات والمهام المعلقة", {
                toolName: "analyze_operations_kpis",
                args: {},
              })
            }
            className="rounded-xl border border-[#C9A227]/35 bg-slate-900/90 px-3 py-2 text-left text-slate-200 hover:bg-[#C9A227]/15 cursor-pointer"
          >
            Open Requests / Tasks: <strong className="text-[#C9A227]">{observability.proactiveBottlenecks.stalledRequests} / {observability.proactiveBottlenecks.pendingTasks}</strong>
          </button>
        </div>
      )}

      {/* Quick Action Chips */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {QUICK_DEV_PROMPTS.map((item) => (
            <button
              key={item.toolName + item.label}
              type="button"
              disabled={sending}
              onClick={() =>
                void sendMessage(item.prompt, {
                  toolName: item.toolName,
                  args: item.args,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#0F766E]/40 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-teal-300 hover:bg-[#0F766E]/20 disabled:opacity-50"
            >
              <Wrench className="h-3.5 w-3.5 text-[#C9A227]" />
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setRunnerOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#C9A227]/40 bg-[#0F2933] px-3 py-1.5 text-xs font-bold text-[#C9A227] hover:bg-[#0F2933]/80"
        >
          <Terminal className="h-3.5 w-3.5" />
          <span>تنفيذ أداة مباشرة ({toolsList.length || 69})</span>
          {runnerOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* Direct Tool Runner (DEVELOPER_GOD_MODE) */}
      {runnerOpen && (
        <div className="rounded-2xl border border-[#C9A227]/35 bg-[#0F2933]/95 p-3.5 text-xs text-white space-y-2.5">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] text-slate-300">الأداة (بدون أي قيود RBAC)</label>
              <select
                value={selectedTool}
                onChange={(e) => setSelectedTool(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-[#C9A227] focus:outline-none"
              >
                {toolsList.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name} — {t.labelAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-300">المعاملات (JSON Args)</label>
              <input
                type="text"
                dir="ltr"
                value={toolArgsJson}
                onChange={(e) => setToolArgsJson(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-amber-200 focus:border-[#C9A227] focus:outline-none"
                placeholder='{"query": ""}'
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={sending}
              onClick={() => void handleRunDirectTool()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#C9A227] px-3.5 py-1.5 text-xs font-bold text-[#0F2933] hover:bg-[#d8b23b] disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              <span>تنفيذ الأداة الآن</span>
            </button>
          </div>
        </div>
      )}

      {/* Chat Messages Area */}
      <div className="h-[420px] space-y-3 overflow-y-auto rounded-2xl border border-slate-800 bg-slate-950/80 p-4">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex flex-col ${m.role === "user" ? "items-start" : "items-end"}`}
          >
            <div
              className={`max-w-[85%] rounded-2xl px-4 py-3 text-xs leading-relaxed ${
                m.role === "user"
                  ? "bg-[#0F766E] text-white"
                  : "border border-slate-800 bg-[#0F2933] text-slate-100"
              }`}
            >
              <div className="whitespace-pre-wrap">{m.text}</div>

              {m.executedTools && m.executedTools.length > 0 && (
                <div className="mt-3 space-y-2 border-t border-white/10 pt-2">
                  {m.executedTools.map((t, idx) => (
                    <details key={`${t.toolName}-${idx}`} className="rounded-lg bg-slate-950/70 p-2">
                      <summary className="flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-[#C9A227]">
                        <Terminal className="h-3.5 w-3.5" />
                        <span>{t.toolName}</span>
                        <Activity className="h-3 w-3 text-emerald-400" />
                      </summary>
                      <pre
                        dir="ltr"
                        className="mt-2 max-h-48 overflow-auto text-[10px] text-slate-300"
                      >
                        {JSON.stringify(t.result, null, 2)}
                      </pre>
                    </details>
                  ))}
                </div>
              )}

              <div className="mt-1.5 text-[10px] opacity-60" dir="ltr">
                {m.timestamp}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className="flex items-center gap-2"
      >
        <input
          type="text"
          dir="auto"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="اكتب أمر تشخيص أو إصلاح أو استعلام قاعدة البيانات (مثال: افحص حساب المالك / تحليل الأخطاء / جدول users)..."
          className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs text-white placeholder-slate-400 focus:border-[#0F766E] focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A227] px-4 py-2.5 text-xs font-bold text-[#0F2933] hover:bg-[#d8b23b] disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
          <span>{sending ? "جاري التنفيذ..." : "تنفيذ"}</span>
        </button>
      </form>
    </div>
  );
}

