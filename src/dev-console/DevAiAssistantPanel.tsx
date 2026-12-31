import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Bot,
  ChevronDown,
  ChevronUp,
  Cpu,
  Play,
  ShieldAlert,
  Sparkles,
  Terminal,
  Wrench,
} from "lucide-react";
import { DevApiError, devApiRequest } from "../core/security/authHelpers";
import { ApiError, type apiRequest } from "../lib/api";
import { I18nProvider, SECTION_LABELS, type SectionKey } from "../i18n";
import { AiAssistantDrawer } from "../components/ai/AiAssistantDrawer";
import { UserSafeBoundary } from "../core/telemetry/UserSafeBoundary";
import {
  FOUNDATION_PERMISSIONS,
  OPERATIONAL_PERMISSIONS,
  type PermissionCode,
  type PublicUser,
} from "../shared/types";

interface DevAiAssistantPanelProps {
  onNotify: (message: string, tone?: "success" | "error") => void;
}

interface DevToolEntry {
  name: string;
  module?: string;
  labelAr: string;
}

interface QuickDiagAction {
  label: string;
  prompt: string;
  toolName: string;
  args: Record<string, unknown>;
}

const QUICK_DEV_DIAGNOSTICS: QuickDiagAction[] = [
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
];

const devBridgeRequest: typeof apiRequest = async <T,>(
  path: string,
  options: Parameters<typeof apiRequest>[1] = {}
): Promise<T> => {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  try {
    return await devApiRequest<T>(`/assistant-bridge${normalizedPath}`, {
      method: options.method,
      body: options.body,
      idempotencyKey: options.idempotencyKey,
    });
  } catch (err) {
    if (err instanceof DevApiError) {
      throw new ApiError(err.message, err.status, err.code);
    }
    throw err;
  }
};

export function DevAiAssistantPanel({ onNotify }: DevAiAssistantPanelProps) {
  const [diagOpen, setDiagOpen] = useState(false);
  const [diagEngineMode, setDiagEngineMode] = useState<"OFFLINE_LOCAL" | "CUSTOM_MULTI_MODEL">(
    "OFFLINE_LOCAL"
  );
  const [runningDiag, setRunningDiag] = useState(false);
  const [toolsList, setToolsList] = useState<DevToolEntry[]>([]);
  const [selectedTool, setSelectedTool] = useState("inspect_system_diagnostics");
  const [toolArgsJson, setToolArgsJson] = useState("{}");
  const [diagOutput, setDiagOutput] = useState<{
    title: string;
    reply: string;
    executedTools?: Array<{ toolName: string; result: unknown }>;
    timestamp: string;
  } | null>(null);
  const [observability, setObservability] = useState<{
    successRatePct: number;
    totalExecutions: number;
    activeSkills: number;
    totalSkills: number;
    proactiveBottlenecks: { overdueInvoices: number; stalledRequests: number; pendingTasks: number };
  } | null>(null);

  const devManagerUser = useMemo<PublicUser>(() => {
    const allPerms: PermissionCode[] = [
      ...OPERATIONAL_PERMISSIONS,
      ...FOUNDATION_PERMISSIONS,
    ];
    return {
      id: "dev-console",
      email: "dev-console@wasit.local",
      username: "dev-console",
      fullName: "المطور · المدير صاحب المكتب",
      phone: null,
      status: "ACTIVE",
      isOfficeOwner: true,
      roleIds: ["role-owner", "role-gm"],
      roles: ["OWNER", "General Manager", "DEVELOPER_GOD_MODE"],
      permissions: allPerms,
      delegateCountry: null,
      countryScopedAccess: false,
      fieldMasking: {
        hideFinancialAmounts: false,
        hideClientPhones: false,
        hideSponsorDetails: false,
      },
      lastLoginAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      notificationPrefs: {
        inApp: true,
        whatsapp: true,
        sms: false,
        consentGiven: true,
        quietHoursStart: "22:00",
        quietHoursEnd: "08:00",
      },
    };
  }, []);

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

  const runDiagnosticTool = useCallback(
    async (label: string, prompt: string, toolName: string, args: Record<string, unknown>) => {
      setRunningDiag(true);
      setDiagOpen(true);
      try {
        const res = await devApiRequest<{
          reply: string;
          executedTools: Array<{ toolName: string; result: unknown }>;
        }>("/ai/chat", {
          method: "POST",
          body: {
            message: prompt,
            toolName,
            args,
            engineMode: diagEngineMode,
            language: "ar",
          },
        });
        setDiagOutput({
          title: label,
          reply: res.reply,
          executedTools: res.executedTools,
          timestamp: new Date().toLocaleTimeString("en-GB", { hour12: false }),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "تعذر تنفيذ أداة تشخيص المطور";
        onNotify(msg, "error");
      } finally {
        setRunningDiag(false);
      }
    },
    [diagEngineMode, onNotify]
  );

  const handleRunDirectTool = async () => {
    try {
      const parsedArgs = JSON.parse(toolArgsJson || "{}") as Record<string, unknown>;
      await runDiagnosticTool(`أداة: ${selectedTool}`, `تشغيل الأداة: ${selectedTool}`, selectedTool, parsedArgs);
    } catch {
      onNotify("صيغة JSON للمعاملات غير صالحة", "error");
    }
  };

  const handleAssistantToast = useCallback(
    (tone: "success" | "error" | "info", message: string) => {
      onNotify(message, tone === "error" ? "error" : "success");
    },
    [onNotify]
  );

  const handleAssistantNavigate = useCallback(
    (section: SectionKey) => {
      const label = SECTION_LABELS[section]?.ar || section;
      onNotify(`تم تجهيز الانتقال إلى قسم «${label}» في واجهة المكتب الرئيسية`, "success");
    },
    [onNotify]
  );

  return (
    <I18nProvider>
      <div className="space-y-4" dir="rtl">
        {/* Executive Status & Developer Diagnostics Strip */}
        <div className="rounded-2xl border border-[#0F766E]/35 bg-[#0F2933] p-4 text-white space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0F766E] text-white shrink-0">
                <Bot className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-bold text-white">
                    مساعد وسيط الذكي — لوحة المطور
                  </h2>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#C9A227]/20 px-2.5 py-0.5 text-[10px] font-bold text-[#C9A227]">
                    <ShieldAlert className="h-3 w-3" />
                    صلاحيات المدير صاحب المكتب + DEVELOPER_GOD_MODE
                  </span>
                </div>
                <p className="text-xs text-slate-300 mt-0.5">
                  واجهة مساعد وسيط الذكي الكاملة بجميع أقسامها الثمانية مع صلاحيات تنفيذ شاملة وحماية السجلات المحمية.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setDiagOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#C9A227]/40 bg-slate-900/70 px-3 py-1.5 text-xs font-bold text-[#C9A227] hover:bg-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Terminal className="h-3.5 w-3.5 shrink-0" />
              <span>أدوات تشخيص المطور ({toolsList.length || 69})</span>
              {diagOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          </div>

          {/* Observability Metrics Strip */}
          {observability && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-[11px]" dir="ltr">
              <div className="rounded-xl border border-[#0F766E]/35 bg-slate-900/80 px-3 py-2 text-slate-200">
                Success Rate: <strong className="text-emerald-400">{observability.successRatePct}%</strong> ({observability.totalExecutions})
              </div>
              <div className="rounded-xl border border-[#0F766E]/35 bg-slate-900/80 px-3 py-2 text-slate-200">
                Local Skills: <strong className="text-teal-300">{observability.activeSkills}/{observability.totalSkills}</strong>
              </div>
              <button
                type="button"
                disabled={runningDiag}
                onClick={() =>
                  void runDiagnosticTool(
                    "فحص الفواتير المتأخرة",
                    "فحص الفواتير المفتوحة والمتأخرة",
                    "list_overdue_invoices",
                    {}
                  )
                }
                className="rounded-xl border border-[#C9A227]/35 bg-slate-900/80 px-3 py-2 text-left text-slate-200 hover:bg-[#C9A227]/15 cursor-pointer"
              >
                Open Invoices: <strong className="text-[#C9A227]">{observability.proactiveBottlenecks.overdueInvoices}</strong>
              </button>
              <button
                type="button"
                disabled={runningDiag}
                onClick={() =>
                  void runDiagnosticTool(
                    "مؤشرات الأداء والمهام",
                    "تحليل مؤشرات الأداء والطلبات والمهام المعلقة",
                    "analyze_operations_kpis",
                    {}
                  )
                }
                className="rounded-xl border border-[#C9A227]/35 bg-slate-900/80 px-3 py-2 text-left text-slate-200 hover:bg-[#C9A227]/15 cursor-pointer"
              >
                Open Requests / Tasks: <strong className="text-[#C9A227]">{observability.proactiveBottlenecks.stalledRequests} / {observability.proactiveBottlenecks.pendingTasks}</strong>
              </button>
            </div>
          )}

          {/* Collapsible Developer Diagnostics & Direct JSON Tool Runner */}
          {diagOpen && (
            <div className="rounded-xl border border-white/15 bg-slate-950/75 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  {QUICK_DEV_DIAGNOSTICS.map((item) => (
                    <button
                      key={item.toolName + item.label}
                      type="button"
                      disabled={runningDiag}
                      onClick={() => void runDiagnosticTool(item.label, item.prompt, item.toolName, item.args)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F766E]/45 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-teal-200 hover:bg-[#0F766E]/25 disabled:opacity-50 cursor-pointer"
                    >
                      <Wrench className="h-3.5 w-3.5 text-[#C9A227]" />
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 rounded-lg border border-white/15 bg-slate-900 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setDiagEngineMode("OFFLINE_LOCAL")}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                      diagEngineMode === "OFFLINE_LOCAL" ? "bg-[#0F766E] text-white" : "text-slate-300"
                    }`}
                  >
                    <Cpu className="h-3 w-3" />
                    <span>OFFLINE_LOCAL</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiagEngineMode("CUSTOM_MULTI_MODEL")}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                      diagEngineMode === "CUSTOM_MULTI_MODEL" ? "bg-[#C9A227] text-[#0F2933]" : "text-slate-300"
                    }`}
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>CUSTOM_MULTI_MODEL</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-300">تنفيذ أداة مباشرة (صلاحيات المدير + المطور)</label>
                  <select
                    value={selectedTool}
                    onChange={(e) => setSelectedTool(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-[#C9A227] focus:outline-none"
                  >
                    {toolsList.map((tool) => (
                      <option key={tool.name} value={tool.name}>
                        {tool.name} — {tool.labelAr}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-300">المعاملات (JSON Args)</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      dir="ltr"
                      value={toolArgsJson}
                      onChange={(e) => setToolArgsJson(e.target.value)}
                      className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-amber-200 focus:border-[#C9A227] focus:outline-none"
                      placeholder='{"query": ""}'
                    />
                    <button
                      type="button"
                      disabled={runningDiag}
                      onClick={() => void handleRunDirectTool()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A227] px-3.5 py-2 text-xs font-bold text-[#0F2933] hover:bg-[#d8b23b] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>{runningDiag ? "تنفيذ..." : "تشغيل"}</span>
                    </button>
                  </div>
                </div>
              </div>

              {diagOutput && (
                <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between text-[11px] text-[#C9A227] font-bold">
                    <span>{diagOutput.title}</span>
                    <span dir="ltr" className="text-slate-400">{diagOutput.timestamp}</span>
                  </div>
                  <div className="whitespace-pre-wrap text-slate-100 leading-relaxed">{diagOutput.reply}</div>
                  {diagOutput.executedTools && diagOutput.executedTools.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-white/10">
                      {diagOutput.executedTools.map((exec, idx) => (
                        <details key={`${exec.toolName}-${idx}`} className="rounded-lg bg-slate-950/80 p-2">
                          <summary className="flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-[#C9A227]">
                            <Terminal className="h-3.5 w-3.5" />
                            <span>{exec.toolName}</span>
                            <Activity className="h-3 w-3 text-emerald-400" />
                          </summary>
                          <pre dir="ltr" className="mt-2 max-h-48 overflow-auto text-[10px] text-slate-300">
                            {JSON.stringify(exec.result, null, 2)}
                          </pre>
                        </details>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Full Embedded WASIT Smart Assistant (All 8 Workspace Modules + Custom Prompts + Manager Privileges) */}
        <UserSafeBoundary scope="panel" sectionLabel="dev-ai-assistant" isAdmin>
          <AiAssistantDrawer
            embedded
            open
            onOpenChange={() => {}}
            user={devManagerUser}
            activeSection="dashboard"
            subViewLabel="لوحة تحكم المطور — صلاحيات المدير صاحب المكتب"
            isOffline={typeof navigator !== "undefined" ? !navigator.onLine : false}
            requestFn={devBridgeRequest}
            managerElevated
            initialWorkspaceSection="chat"
            onNavigate={handleAssistantNavigate}
            onToast={handleAssistantToast}
            headerExtra={
              <span className="hidden md:inline-flex items-center gap-1 rounded-lg bg-[#C9A227]/20 border border-[#C9A227]/35 px-2.5 py-1 text-[10px] font-bold text-[#FDE68A] whitespace-nowrap shrink-0">
                <ShieldAlert className="w-3 h-3 shrink-0" />
                <span>صلاحيات المدير صاحب المكتب</span>
              </span>
            }
          />
        </UserSafeBoundary>
      </div>
    </I18nProvider>
  );
}
