import React, { useCallback, useEffect, useState } from "react";
import { RichEntityText } from "../ui/RichEntityText.tsx";
import {
  Activity,
  AlertTriangle,
  Brain,
  Check,
  CheckCircle2,
  Cpu,
  Download,
  GitBranch,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type {
  BotLearnedPattern,
  BotOperatingMode,
  BotWorkerHealthRecord,
  BotWorkflowExecution,
} from "../../shared/types.ts";
import { apiRequest } from "../../lib/api.ts";
import { toLatinDigits } from "../../shared/latinDigits.ts";
import { WASIT_UI_CLASSES } from "../../styles/designTokens.ts";
import { useI18n } from "../../i18n.tsx";

interface ControlCenterPayload {
  digest: {
    generatedAt: string;
    finance: {
      totalInvoicedSar: number;
      totalCollectedSar: number;
      outstandingReceivablesSar: number;
      overdueInvoicesCount: number;
      estimatedNetCashflowSar: number;
    };
    recruitment: {
      openRequestsCount: number;
      availableCandidatesCount: number;
      activeProceduresCount: number;
    };
    whatsapp: {
      unreadThreadsCount: number;
      connectedAccountsCount: number;
      totalAccountsCount: number;
    };
    employeeAccountability: {
      employees: Array<{
        userId: string;
        fullName: string;
        assignedRequests: number;
        fulfilledRequests: number;
        overdueRequests: number;
        slaScore: number;
        workloadStatus: "OVERLOADED" | "BALANCED" | "SPARE_CAPACITY";
      }>;
      reassignmentSuggestions: Array<{
        fromUserId: string;
        fromName: string;
        toUserId: string;
        toName: string;
        reasonAr: string;
      }>;
    };
    insights: Array<{
      id: string;
      severity: "INFO" | "WARNING" | "CRITICAL";
      titleAr: string;
      evidenceAr: string;
      supportingCodes: string[];
      suggestedActionAr: string;
    }>;
  };
  forensicAudit: Array<{
    id: string;
    timestamp: string;
    userRole: string;
    channel: string;
    toolName: string;
    riskTier: "TIER_1" | "TIER_2" | "TIER_3";
    originalRequest: string;
    observedEffect: { result: string; failureReason?: string | null };
  }>;
  actionRegistry: Array<{
    toolName: string;
    riskTier: "TIER_1" | "TIER_2" | "TIER_3";
    reversible: boolean;
    requiresExplicitApproval: boolean;
    descriptionAr: string;
  }>;
  watchdogFindings: Array<{
    key: string;
    category: string;
    titleAr: string;
    detailsAr: string;
    escalationLevel: 1 | 2 | 3 | 4;
    overdueHours: number;
  }>;
  memoryNotes: Array<{
    id: string;
    scope: string;
    factType: string;
    content: string;
    createdAt: string;
  }>;
  supervisor?: {
    active: boolean;
    startedAt: string | null;
    heartbeatIntervalMs: number;
    maintenanceMode: boolean;
    systemFrozen: boolean;
    operatingMode: BotOperatingMode;
    pendingJobs: number;
    failedJobs: number;
    workers: BotWorkerHealthRecord[];
  };
  learnedPatterns?: BotLearnedPattern[];
  predictiveAlerts?: Array<{
    id: string;
    kind: "ALERT" | "PREDICTION" | "INCIDENT";
    category: string;
    conditionAr: string;
    supportingEvidenceAr: string;
    supportingCodes: string[];
    confidenceLevel: number;
    businessImpactAr: string;
    recommendedActionAr: string;
    responsiblePerson: string;
    urgency: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  }>;
  workflows?: BotWorkflowExecution[];
  operatingMode?: BotOperatingMode;
  maintenanceMode?: boolean;
  aiProviderConfigured?: boolean;
  engineConfig?: {
    engineMode: "OFFLINE_LOCAL" | "CUSTOM_MULTI_MODEL";
    routingStrategy: "FAILOVER" | "SMART_ROLE" | "CRITIC_VERIFY";
    primaryProvider: "openai" | "gemini" | "anthropic" | "deepseek" | "openrouter" | "ollama";
    backupProviders: string[];
    ollamaBaseUrl: string;
    ollamaModel: string;
    providers: Record<
      string,
      {
        provider: string;
        enabled: boolean;
        model: string;
        baseUrl?: string | null;
        hasKey: boolean;
        timeoutMs: number;
      }
    >;
    stats?: {
      totalRequests: number;
      successCount: number;
      failureCount: number;
      failoverCount: number;
      localFallbackCount: number;
      avgLatencyMs: number;
      lastProviderUsed: string | null;
      lastError: string | null;
    };
  };
  episodicMemory?: Array<{
    id: string;
    eventType: string;
    entityType: string;
    entityCode?: string | null;
    actorName: string;
    summaryAr: string;
    createdAt: string;
  }>;
  taughtSynonyms?: Array<{
    id: string;
    originalPhrase: string;
    intendedMeaning: string;
    domain: string;
    status: "APPROVED" | "PENDING" | "DISABLED";
    createdByName: string;
  }>;
  learnedSkills?: Array<{
    id: string;
    version: number;
    nameAr: string;
    domain: string;
    toolSequence: string[];
    riskLevel: 0 | 1 | 2;
    confidence: number;
    status: string;
    usageCount: number;
    successCount: number;
    failureCount: number;
    sourceProvider: string;
  }>;
  knowledgeSources?: Array<{
    id: string;
    sourceType: string;
    domain: string;
    titleAr: string;
    contentAr: string;
    version: number;
    scope: string;
    validationStatus: string;
  }>;
  internalLogs?: Array<{
    id: string;
    eventCategory: string;
    actorName: string;
    entityRef?: string | null;
    status: string;
    summaryAr: string;
    createdAt: string;
  }>;
  employeeTasks?: Array<{
    id: string;
    title: string;
    description: string;
    assigneeName: string;
    priority: string;
    status: string;
    dueDate: string;
    entityCode?: string | null;
    source: string;
  }>;
  auditableThreads?: Array<{
    threadId: string;
    userId: string;
    userName: string;
    title: string;
    lastSection: string;
    messageCount: number;
    executedToolsCount: number;
    updatedAt: string;
  }>;
}

export function BotControlCenterPanel({
  onToast,
}: {
  onToast?: (type: "success" | "error", msg: string) => void;
}) {
  const { t } = useI18n();
  const [data, setData] = useState<ControlCenterPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningSweep, setRunningSweep] = useState(false);
  const [newMemory, setNewMemory] = useState("");
  const [savingMemory, setSavingMemory] = useState(false);
  const [runningLearn, setRunningLearn] = useState(false);
  const [riskFilter, setRiskFilter] = useState<"ALL" | "TIER_1" | "TIER_2" | "TIER_3">("ALL");
  const [subTab, setSubTab] = useState<
    | "watchdog"
    | "engine"
    | "skills_kb"
    | "internal_log"
    | "tasks"
    | "audit_threads"
    | "predictive"
    | "learning"
    | "workflows"
    | "accountability"
    | "forensic"
    | "memory"
  >("watchdog");
  const [logSearch, setLogSearch] = useState("");
  const [selectedAuditThread, setSelectedAuditThread] = useState<{
    threadId: string;
    filter: "ALL" | "IMPORTANT" | "NOTES";
    messages: Array<{ id: string; role: string; content: string; createdAt: string }>;
  } | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskDue, setNewTaskDue] = useState(new Date(Date.now() + 86_400_000).toISOString().slice(0, 10));
  const [testingProvider, setTestingProvider] = useState<string | null>(null);
  const [savingEngine, setSavingEngine] = useState(false);
  const [apiKeyDrafts, setApiKeyDrafts] = useState<Record<string, string>>({});
  const [modelDrafts, setModelDrafts] = useState<Record<string, string>>({});
  const [enabledDrafts, setEnabledDrafts] = useState<Record<string, boolean>>({});
  const [engineModeDraft, setEngineModeDraft] = useState<"OFFLINE_LOCAL" | "CUSTOM_MULTI_MODEL">("OFFLINE_LOCAL");
  const [strategyDraft, setStrategyDraft] = useState<"FAILOVER" | "SMART_ROLE" | "CRITIC_VERIFY">("FAILOVER");
  const [primaryDraft, setPrimaryDraft] = useState<string>("gemini");
  const [ollamaUrlDraft, setOllamaUrlDraft] = useState("http://127.0.0.1:11434");

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<ControlCenterPayload>("/bot/control-center");
      setData(res);
      if (res.engineConfig) {
        setEngineModeDraft(res.engineConfig.engineMode);
        setStrategyDraft(res.engineConfig.routingStrategy);
        setPrimaryDraft(res.engineConfig.primaryProvider);
        setOllamaUrlDraft(res.engineConfig.ollamaBaseUrl || "http://127.0.0.1:11434");
        const m: Record<string, string> = {};
        const en: Record<string, boolean> = {};
        for (const [k, v] of Object.entries(res.engineConfig.providers || {})) {
          m[k] = v.model;
          en[k] = v.enabled;
        }
        setModelDrafts(m);
        setEnabledDrafts(en);
      }
    } catch (err) {
      onToast?.("error", (err as Error)?.message || t("تعذر تحميل مركز التحكم", "Failed to load control center"));
    } finally {
      setLoading(false);
    }
  }, [onToast, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleRunWatchdog = async () => {
    setRunningSweep(true);
    try {
      const res = await apiRequest<{ findingsCount: number; escalatedCount: number }>("/watchdog/run", {
        method: "POST",
      });
      onToast?.(
        "success",
        toLatinDigits(
          t(
            `تم الفحص: ${res.findingsCount} ملاحظة، وتصعيد ${res.escalatedCount} تنبيهات`,
            `Sweep complete: ${res.findingsCount} findings, ${res.escalatedCount} escalated`
          )
        )
      );
      await loadData();
    } catch (err) {
      onToast?.("error", (err as Error)?.message || t("تعذر تشغيل المراقب", "Failed to run watchdog"));
    } finally {
      setRunningSweep(false);
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newMemory.trim().length < 3) return;
    setSavingMemory(true);
    try {
      await apiRequest("/bot/memory", {
        method: "POST",
        body: { scope: "OFFICE_POLICY", factType: "CONFIRMED_FACT", content: newMemory.trim() },
      });
      setNewMemory("");
      onToast?.("success", t("تم حفظ الملاحظة في الذاكرة المؤسسية", "Memory note saved"));
      await loadData();
    } catch (err) {
      onToast?.("error", (err as Error)?.message || t("تعذر الحفظ", "Save failed"));
    } finally {
      setSavingMemory(false);
    }
  };

  const handleChangeOperatingMode = async (mode: BotOperatingMode) => {
    try {
      await apiRequest("/bot/operating-mode", { method: "POST", body: { mode } });
      onToast?.("success", t("تم تحديث وضع التشغيل الذاتي", "Operating mode updated"));
      await loadData();
    } catch (err) {
      onToast?.("error", (err as Error)?.message || t("تعذر تغيير الوضع", "Failed to update mode"));
    }
  };

  const handleToggleMaintenance = async () => {
    try {
      const next = !data?.maintenanceMode;
      await apiRequest("/bot/supervisor/maintenance", { method: "POST", body: { enabled: next } });
      onToast?.(
        "success",
        next ? t("تم تفعيل وضع الصيانة وإيقاف العوامل", "Maintenance mode enabled") : t("تم استئناف العوامل الخلفية", "Operations resumed")
      );
      await loadData();
    } catch (err) {
      onToast?.("error", (err as Error)?.message || t("تعذر تغيير وضع الصيانة", "Failed to toggle maintenance"));
    }
  };

  const handleRunLearning = async () => {
    setRunningLearn(true);
    try {
      const res = await apiRequest<{ patternsUpdated: number; totalPatterns: number }>("/bot/learning/run", {
        method: "POST",
      });
      onToast?.(
        "success",
        toLatinDigits(
          t(`تم تحديث ${res.patternsUpdated} أنماط (الإجمالي ${res.totalPatterns})`, `Updated ${res.patternsUpdated} patterns`)
        )
      );
      await loadData();
    } catch (err) {
      onToast?.("error", (err as Error)?.message || t("تعذر تشغيل التعلم الذاتي", "Learning cycle failed"));
    } finally {
      setRunningLearn(false);
    }
  };

  const handleReviewPattern = async (id: string, status: "APPROVED" | "REJECTED") => {
    try {
      await apiRequest(`/bot/learning/patterns/${id}`, { method: "PATCH", body: { status } });
      await loadData();
    } catch (err) {
      onToast?.("error", (err as Error)?.message || t("تعذر تحديث النمط", "Review failed"));
    }
  };

  const handleDeletePattern = async (id: string) => {
    try {
      await apiRequest(`/bot/learning/patterns/${id}`, { method: "DELETE" });
      await loadData();
    } catch (err) {
      onToast?.("error", (err as Error)?.message || t("تعذر حذف النمط", "Delete failed"));
    }
  };

  const handleWorkflowAction = async (id: string, action: "retry" | "cancel") => {
    try {
      await apiRequest(`/bot/workflows/${id}/${action}`, { method: "POST" });
      await loadData();
    } catch (err) {
      onToast?.("error", (err as Error)?.message || t("تعذر تنفيذ إجراء التدفق", "Workflow action failed"));
    }
  };

  const handleExportForensicCsv = () => {
    if (!data?.forensicAudit) return;
    const rows = data.forensicAudit
      .filter((r) => riskFilter === "ALL" || r.riskTier === riskFilter)
      .map((r) => [r.timestamp, r.userRole, r.channel, r.toolName, r.riskTier, r.observedEffect.result, r.originalRequest.replace(/"/g, '""')]);
    const csv = `\uFEFF"Timestamp","Role","Channel","Tool","Risk","Result","Request"\n` + rows.map((r) => r.map((c) => `"${c}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `wasit-forensic-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading && !data) {
    return (
      <div className={WASIT_UI_CLASSES.loadingBox}>
        {t("جارٍ تحميل بيانات مركز تحكم المالك...", "Loading Owner Control Center...")}
      </div>
    );
  }

  if (!data) {
    return (
      <div className={WASIT_UI_CLASSES.errorBox}>
        {t("لا تتوفر بيانات لمركز التحكم أو الصلاحية مقتصرة على الإدارة.", "Control center unavailable or restricted.")}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Live Supervisor & Operating Mode Control Strip */}
      <div className="rounded-xl border border-[#CBD5E1] bg-gradient-to-l from-[#0F2933] to-[#0F2933]/95 text-white p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Cpu className="w-4 h-4 text-[#C9A227]" />
            <span className="font-extrabold">{t("العقل المحلي السيادي + المشرف الحي", "Sovereign Local Brain & Living Supervisor")}</span>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${data.supervisor?.active && !data.maintenanceMode ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/30" : "bg-amber-500/20 text-amber-300 border border-amber-400/30"}`}>
              {data.maintenanceMode ? t("وضع الصيانة", "Maintenance") : data.supervisor?.active ? t("نشط 10s نبض", "Live 10s Heartbeat") : t("متوقف", "Stopped")}
            </span>
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-slate-200">
              {data.aiProviderConfigured ? t("ذكاء سحابي مساند: متاح", "Cloud AI: Configured") : t("وضع محلي سيادي: نشط", "Local Sovereign Active")}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={data.operatingMode || "DIRECT_COMMAND"}
              onChange={(e) => void handleChangeOperatingMode(e.target.value as BotOperatingMode)}
              className="rounded-lg border border-white/20 bg-white/10 px-2.5 py-1 text-[11px] font-bold text-white focus:outline-none"
            >
              <option value="DIRECT_COMMAND" className="text-[#0F2933]">{t("أمر مباشر", "Direct Command")}</option>
              <option value="AUTOPILOT_24_7" className="text-[#0F2933]">{t("طيار آلي 24/7", "Autopilot 24/7")}</option>
              <option value="STRICT_AUDITOR" className="text-[#0F2933]">{t("مدقق صارم", "Strict Auditor")}</option>
              <option value="LOCAL_SOVEREIGN" className="text-[#0F2933]">{t("محلي سيادي فقط", "Local-Only Sovereign")}</option>
            </select>
            <button
              type="button"
              onClick={() => void handleToggleMaintenance()}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${data.maintenanceMode ? "bg-[#0F766E] text-white" : "bg-[#C9A227]/20 text-[#C9A227] border border-[#C9A227]/40 hover:bg-[#C9A227]/30"}`}
            >
              {data.maintenanceMode ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
              <span>{data.maintenanceMode ? t("استئناف العوامل", "Resume") : t("إيقاف صيانة", "Maintenance")}</span>
            </button>
          </div>
        </div>

        {data.supervisor?.workers && data.supervisor.workers.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/10">
            {data.supervisor.workers.map((w) => (
              <span
                key={w.workerId}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2 py-0.5 text-[10px] text-slate-100"
              >
                <span className={`w-2 h-2 rounded-full ${w.status === "HEALTHY" ? "bg-emerald-400" : w.status === "STOPPED" ? "bg-slate-400" : "bg-amber-400"}`} />
                <span>{w.nameAr}</span>
                {w.restartCount > 0 && <span className="font-mono text-[#C9A227]">({toLatinDigits(String(w.restartCount))})</span>}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Executive KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className={WASIT_UI_CLASSES.card + " p-3"}>
          <div className="text-[11px] font-bold text-slate-500">{t("تنبيهات المراقب", "Watchdog Alerts")}</div>
          <div className="mt-1 text-lg font-extrabold text-[#0F766E] tabular-nums" dir="ltr">
            {toLatinDigits(String(data.watchdogFindings.length))}
          </div>
        </div>
        <div className={WASIT_UI_CLASSES.card + " p-3"}>
          <div className="text-[11px] font-bold text-slate-500">{t("فواتير متأخرة", "Overdue Invoices")}</div>
          <div className="mt-1 text-lg font-extrabold text-rose-700 tabular-nums" dir="ltr">
            {toLatinDigits(String(data.digest.finance.overdueInvoicesCount))}
          </div>
        </div>
        <div className={WASIT_UI_CLASSES.card + " p-3"}>
          <div className="text-[11px] font-bold text-slate-500">{t("واتساب بانتظار الرد", "Unread WhatsApp")}</div>
          <div className="mt-1 text-lg font-extrabold text-amber-700 tabular-nums" dir="ltr">
            {toLatinDigits(String(data.digest.whatsapp.unreadThreadsCount))}
          </div>
        </div>
        <div className={WASIT_UI_CLASSES.card + " p-3"}>
          <div className="text-[11px] font-bold text-slate-500">{t("سجلات التدقيق", "Forensic Logs")}</div>
          <div className="mt-1 text-lg font-extrabold text-[#17243A] tabular-nums" dir="ltr">
            {toLatinDigits(String(data.forensicAudit.length))}
          </div>
        </div>
      </div>

      {/* Sub-navigation + Sweep Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { key: "watchdog" as const, label: t("المراقب 24/7", "Watchdog"), icon: AlertTriangle },
            { key: "engine" as const, label: t("المحرك الهجين والنماذج", "Hybrid Engine"), icon: ShieldCheck },
            { key: "skills_kb" as const, label: t(`المهارات والمعرفة (${toLatinDigits(String(data.learnedSkills?.length || 0))})`, "Skills & KB"), icon: Sparkles },
            { key: "internal_log" as const, label: t("السجل الداخلي للبوت", "Bot Internal Log"), icon: Activity },
            { key: "tasks" as const, label: t(`مهام الموظفين (${toLatinDigits(String(data.employeeTasks?.length || 0))})`, "Employee Tasks"), icon: CheckCircle2 },
            { key: "audit_threads" as const, label: t("مراجعة محادثات الموظفين", "AI Chat Audit"), icon: Users },
            { key: "predictive" as const, label: t(`التنبؤ (${toLatinDigits(String(data.predictiveAlerts?.length || 0))})`, "Predictive"), icon: Sparkles },
            { key: "learning" as const, label: t(`التعلم الذاتي (${toLatinDigits(String(data.learnedPatterns?.length || 0))})`, "Self-Learning"), icon: Brain },
            { key: "workflows" as const, label: t(`التدفقات (${toLatinDigits(String(data.workflows?.length || 0))})`, "Workflows"), icon: GitBranch },
            { key: "accountability" as const, label: t("انضباط الموظفين", "SLA Scores"), icon: Users },
            { key: "forensic" as const, label: t("التدقيق الجنائي", "Forensic Audit"), icon: ShieldCheck },
            { key: "memory" as const, label: t("الذاكرة والسجل", "Memory & Registry"), icon: Activity },
          ].map((item) => {
            const Icon = item.icon;
            const active = subTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setSubTab(item.key)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                  active ? WASIT_UI_CLASSES.pillActive : WASIT_UI_CLASSES.pillInactive
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{t("تحديث", "Refresh")}</span>
          </button>
          <button
            type="button"
            disabled={runningSweep}
            onClick={() => void handleRunWatchdog()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white px-3 py-1.5 text-xs font-bold cursor-pointer disabled:opacity-60"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{runningSweep ? t("جارٍ الفحص...", "Running...") : t("تشغيل فحص المراقب", "Run Watchdog")}</span>
          </button>
        </div>
      </div>

      {/* Tab Content */}
      {subTab === "watchdog" && (
        <div className="space-y-2.5">
          {data.watchdogFindings.length === 0 ? (
            <div className={WASIT_UI_CLASSES.card + " p-4 flex items-center gap-2 text-xs text-teal-800 bg-teal-50/40"}>
              <CheckCircle2 className="w-4 h-4 text-[#0F766E]" />
              <span>{t("لا توجد تأخيرات أو مخالفات مرصودة حالياً.", "No operational delays or watchdog alerts.")}</span>
            </div>
          ) : (
            data.watchdogFindings.map((f) => (
              <div key={f.key} className={WASIT_UI_CLASSES.card + " p-3 flex items-start justify-between gap-3"}>
                <div>
                  <div className="text-xs font-bold text-[#17243A]">{toLatinDigits(f.titleAr)}</div>
                  <div className="text-[11px] text-slate-600 mt-0.5">{toLatinDigits(f.detailsAr)}</div>
                </div>
                <span className={f.escalationLevel >= 3 ? WASIT_UI_CLASSES.badgeDanger : WASIT_UI_CLASSES.badgeGold}>
                  L{toLatinDigits(String(f.escalationLevel))}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === "accountability" && (
        <div className="space-y-3">
          <div className={WASIT_UI_CLASSES.tableWrap}>
            <table className="w-full text-xs">
              <thead className={WASIT_UI_CLASSES.tableHead}>
                <tr>
                  <th className="px-3 py-2 text-start">{t("الموظف", "Employee")}</th>
                  <th className="px-3 py-2 text-center">{t("الطلبات", "Assigned")}</th>
                  <th className="px-3 py-2 text-center">{t("المتأخرة", "Overdue")}</th>
                  <th className="px-3 py-2 text-center">{t("مؤشر الانضباط", "SLA Score")}</th>
                  <th className="px-3 py-2 text-center">{t("العبء", "Workload")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.digest.employeeAccountability.employees.map((emp) => (
                  <tr key={emp.userId} className={WASIT_UI_CLASSES.tableRow}>
                    <td className="px-3 py-2 font-bold text-[#17243A]">{emp.fullName}</td>
                    <td className="px-3 py-2 text-center tabular-nums">{toLatinDigits(String(emp.assignedRequests))}</td>
                    <td className="px-3 py-2 text-center tabular-nums text-rose-700">{toLatinDigits(String(emp.overdueRequests))}</td>
                    <td className="px-3 py-2 text-center font-bold text-[#0F766E] tabular-nums">
                      {toLatinDigits(String(emp.slaScore))}%
                    </td>
                    <td className="px-3 py-2 text-center">
                      <span className={emp.workloadStatus === "OVERLOADED" ? WASIT_UI_CLASSES.badgeDanger : WASIT_UI_CLASSES.badgeTeal}>
                        {emp.workloadStatus}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.digest.employeeAccountability.reassignmentSuggestions.map((s, idx) => (
            <div key={idx} className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900">
              {toLatinDigits(s.reasonAr)}
            </div>
          ))}
        </div>
      )}

      {subTab === "predictive" && (
        <div className="space-y-2 max-h-80 overflow-y-auto">
          {!data.predictiveAlerts || data.predictiveAlerts.length === 0 ? (
            <div className="text-xs text-slate-500 p-4 text-center">{t("لا توجد مخاطر تنبؤية حالياً.", "No predictive risks detected.")}</div>
          ) : (
            data.predictiveAlerts.map((al) => (
              <div key={al.id} className={WASIT_UI_CLASSES.card + " p-3 text-xs space-y-1.5"}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-extrabold text-[#0F2933]">{al.conditionAr}</span>
                  <div className="flex items-center gap-1.5">
                    <span className={al.urgency === "CRITICAL" || al.urgency === "HIGH" ? WASIT_UI_CLASSES.badgeDanger : WASIT_UI_CLASSES.badgeGold}>
                      {al.urgency} · {toLatinDigits(String(al.confidenceLevel))}%
                    </span>
                    <span className={WASIT_UI_CLASSES.badgeTeal}>{al.kind}</span>
                  </div>
                </div>
                <div className="text-[11px] text-slate-600"><RichEntityText text={toLatinDigits(al.supportingEvidenceAr)} /></div>
                <div className="text-[11px] font-semibold text-[#0F766E]">{t("الإجراء الموصى به:", "Recommended:")} {al.recommendedActionAr}</div>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === "learning" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#0F2933]">{t("الأنماط المؤسسية المتعلّمة بالأدلة", "Evidence-Backed Learned Patterns")}</span>
            <button
              type="button"
              disabled={runningLearn}
              onClick={() => void handleRunLearning()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#115E59] disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${runningLearn ? "animate-spin" : ""}`} />
              <span>{t("تشغيل دورة تعلم الآن", "Run Learning Cycle")}</span>
            </button>
          </div>
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {!data.learnedPatterns || data.learnedPatterns.length === 0 ? (
              <div className="text-xs text-slate-500 p-4 text-center">{t("لم تُسجّل أنماط متعلّمة بعد — اضغط تشغيل دورة تعلم.", "No patterns yet — click Run Learning Cycle.")}</div>
            ) : (
              data.learnedPatterns.map((pat) => (
                <div key={pat.id} className={WASIT_UI_CLASSES.card + " p-3 text-xs space-y-1.5"}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className={WASIT_UI_CLASSES.badgeTeal}>{pat.domain}</span>
                      <span className="font-mono text-[11px] text-slate-500">{pat.patternType}</span>
                      <span className="font-bold text-[#0F2933] tabular-nums">{toLatinDigits(String(pat.confidenceScore))}% ({toLatinDigits(String(pat.evidenceCount))})</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className={pat.status === "APPROVED" ? WASIT_UI_CLASSES.badgeTeal : pat.status === "REJECTED" ? WASIT_UI_CLASSES.badgeDanger : WASIT_UI_CLASSES.badgeGold}>
                        {pat.status}
                      </span>
                      <button type="button" onClick={() => void handleReviewPattern(pat.id, "APPROVED")} title={t("اعتماد", "Approve")} className="p-1 rounded hover:bg-emerald-50 text-emerald-700"><Check className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => void handleReviewPattern(pat.id, "REJECTED")} title={t("رفض", "Reject")} className="p-1 rounded hover:bg-amber-50 text-amber-700"><X className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => void handleDeletePattern(pat.id)} title={t("حذف", "Delete")} className="p-1 rounded hover:bg-rose-50 text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-700"><RichEntityText text={toLatinDigits(pat.summaryAr)} /></div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === "workflows" && (
        <div className="space-y-2 max-h-80 overflow-y-auto">
          {!data.workflows || data.workflows.length === 0 ? (
            <div className="text-xs text-slate-500 p-4 text-center">{t("لا توجد تدفقات عمل مسجلة بعد.", "No workflow executions recorded yet.")}</div>
          ) : (
            data.workflows.map((wf) => (
              <div key={wf.id} className={WASIT_UI_CLASSES.card + " p-3 text-xs space-y-1.5"}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[#0F2933] truncate">{toLatinDigits(wf.originalRequest)}</span>
                  <div className="flex items-center gap-1.5">
                    <span className={wf.status === "COMPLETED" ? WASIT_UI_CLASSES.badgeTeal : wf.status === "FAILED" || wf.status === "DEAD_LETTER" ? WASIT_UI_CLASSES.badgeDanger : WASIT_UI_CLASSES.badgeGold}>
                      {wf.status}
                    </span>
                    {(wf.status === "FAILED" || wf.status === "DEAD_LETTER" || wf.status === "PENDING_APPROVAL") && (
                      <button type="button" onClick={() => void handleWorkflowAction(wf.id, "retry")} title={t("إعادة المحاولة", "Retry")} className="p-1 rounded bg-teal-50 text-[#0F766E] hover:bg-teal-100"><RotateCcw className="w-3.5 h-3.5" /></button>
                    )}
                    {wf.status !== "COMPLETED" && wf.status !== "CANCELLED" && (
                      <button type="button" onClick={() => void handleWorkflowAction(wf.id, "cancel")} title={t("إلغاء", "Cancel")} className="p-1 rounded bg-rose-50 text-rose-600 hover:bg-rose-100"><X className="w-3.5 h-3.5" /></button>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {wf.steps.map((st) => (
                    <span key={st.stepKey} className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                      {st.labelAr} ({st.status})
                    </span>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === "forensic" && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {(["ALL", "TIER_1", "TIER_2", "TIER_3"] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setRiskFilter(tier)}
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${riskFilter === tier ? WASIT_UI_CLASSES.pillActive : WASIT_UI_CLASSES.pillInactive}`}
                >
                  {tier}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleExportForensicCsv}
              className="inline-flex items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-bold text-[#0F2933] hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5 text-[#0F766E]" />
              <span>{t("تصدير CSV", "Export CSV")}</span>
            </button>
          </div>
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {data.forensicAudit.filter((r) => riskFilter === "ALL" || r.riskTier === riskFilter).length === 0 ? (
              <div className="text-xs text-slate-500 p-4 text-center">{t("لا توجد عمليات مسجلة بعد.", "No forensic records yet.")}</div>
            ) : (
              data.forensicAudit
                .filter((r) => riskFilter === "ALL" || r.riskTier === riskFilter)
                .slice(0, 30)
                .map((rec) => (
                  <div key={rec.id} className={WASIT_UI_CLASSES.card + " p-3 text-xs space-y-1"}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#17243A] font-mono">{rec.toolName}</span>
                      <div className="flex items-center gap-1.5">
                        <span className={WASIT_UI_CLASSES.badgeTeal}>{rec.riskTier}</span>
                        <span className={rec.observedEffect.result === "FAILED" ? WASIT_UI_CLASSES.badgeDanger : WASIT_UI_CLASSES.badgeGold}>
                          {rec.observedEffect.result}
                        </span>
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-600">
                      <RichEntityText text={toLatinDigits(rec.originalRequest)} />
                    </div>
                  </div>
                ))
            )}
          </div>
        </div>
      )}

      {subTab === "memory" && (
        <div className="space-y-3">
          <form onSubmit={handleAddMemory} className="flex items-center gap-2">
            <input
              type="text"
              value={newMemory}
              onChange={(e) => setNewMemory(e.target.value)}
              placeholder={t("أضف سياسة أو حقيقة تشغيلية مؤكدة للذاكرة المؤسسية...", "Add confirmed office policy to institutional memory...")}
              className="flex-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs focus:outline-none focus:border-[#0F766E]"
            />
            <button
              type="submit"
              disabled={savingMemory || newMemory.trim().length < 3}
              className="rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white px-3 py-1.5 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {t("حفظ", "Save")}
            </button>
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className={WASIT_UI_CLASSES.card + " p-3 space-y-1.5"}>
              <div className="text-xs font-bold text-[#17243A] flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[#0F766E]" />
                <span>{t("سجل الإجراءات المصنفة", "Registered Actions")}</span>
              </div>
              <div className="max-h-40 overflow-y-auto space-y-1">
                {data.actionRegistry.map((act) => (
                  <div key={act.toolName} className="flex items-center justify-between text-[11px] border-b border-slate-100 pb-1">
                    <span className="font-mono text-slate-700">{act.toolName}</span>
                    <span className={act.riskTier === "TIER_3" ? WASIT_UI_CLASSES.badgeDanger : WASIT_UI_CLASSES.badgeTeal}>
                      {act.riskTier}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div className={WASIT_UI_CLASSES.card + " p-3 space-y-1.5"}>
              <div className="text-xs font-bold text-[#0F2933] flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-[#0F766E]" />
                <span>{t("الذاكرة المؤسسية (الملاحظات والأحداث والمرادفات)", "Institutional Memory")}</span>
              </div>
              <div className="max-h-40 overflow-y-auto space-y-1">
                {data.memoryNotes.length === 0 && !(data.episodicMemory?.length) && !(data.taughtSynonyms?.length) ? (
                  <div className="text-[11px] text-slate-400">{t("لا توجد ملاحظات محفوظة بعد.", "No memory notes yet.")}</div>
                ) : (
                  <>
                    {data.memoryNotes.map((m) => (
                      <div key={m.id} className="text-[11px] text-slate-700 border-b border-slate-100 pb-1">
                        {toLatinDigits(m.content)}
                      </div>
                    ))}
                    {(data.episodicMemory || []).slice(0, 8).map((ev) => (
                      <div key={ev.id} className="text-[11px] text-slate-600 border-b border-slate-100 pb-1">
                        <span className="font-bold text-[#0F766E]">{ev.actorName}:</span> {toLatinDigits(ev.summaryAr)}
                      </div>
                    ))}
                    {(data.taughtSynonyms || []).map((syn) => (
                      <div key={syn.id} className="flex items-center justify-between gap-2 text-[11px] border-b border-slate-100 pb-1">
                        <span>
                          «{syn.originalPhrase}» → <strong>{syn.intendedMeaning}</strong> ({syn.status})
                        </span>
                        {syn.status !== "APPROVED" && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest(`/bot/synonyms/${syn.id}`, {
                                method: "PATCH",
                                body: { status: "APPROVED" },
                              });
                              onToast?.("success", t("تم اعتماد المرادف", "Synonym approved"));
                              await loadData();
                            }}
                            className="text-[10px] font-bold text-[#0F766E] hover:underline cursor-pointer"
                          >
                            {t("اعتماد", "Approve")}
                          </button>
                        )}
                      </div>
                    ))}
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {subTab === "engine" && (
        <div className="space-y-3">
          {data.engineConfig?.stats && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <div className={WASIT_UI_CLASSES.card + " p-2.5"}>
                <div className="text-[10px] text-slate-500">{t("إجمالي الطلبات", "Requests")}</div>
                <div className="text-sm font-bold tabular-nums">{toLatinDigits(String(data.engineConfig.stats.totalRequests))}</div>
              </div>
              <div className={WASIT_UI_CLASSES.card + " p-2.5"}>
                <div className="text-[10px] text-slate-500">{t("النجاح", "Success")}</div>
                <div className="text-sm font-bold text-emerald-700 tabular-nums">{toLatinDigits(String(data.engineConfig.stats.successCount))}</div>
              </div>
              <div className={WASIT_UI_CLASSES.card + " p-2.5"}>
                <div className="text-[10px] text-slate-500">{t("التبديل الاحتياطي", "Failovers")}</div>
                <div className="text-sm font-bold text-amber-700 tabular-nums">{toLatinDigits(String(data.engineConfig.stats.failoverCount))}</div>
              </div>
              <div className={WASIT_UI_CLASSES.card + " p-2.5"}>
                <div className="text-[10px] text-slate-500">{t("العودة للمحلي", "Local Fallback")}</div>
                <div className="text-sm font-bold text-[#0F766E] tabular-nums">{toLatinDigits(String(data.engineConfig.stats.localFallbackCount))}</div>
              </div>
              <div className={WASIT_UI_CLASSES.card + " p-2.5"}>
                <div className="text-[10px] text-slate-500">{t("متوسط الاستجابة", "Avg Latency")}</div>
                <div className="text-sm font-bold tabular-nums" dir="ltr">{toLatinDigits(String(data.engineConfig.stats.avgLatencyMs))}ms</div>
              </div>
            </div>
          )}

          <div className={WASIT_UI_CLASSES.card + " p-3.5 space-y-3"}>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
              <div>
                <div className="font-bold text-[#0F2933] mb-1">{t("وضع المحرك الافتراضي", "Default Engine Mode")}</div>
                <select
                  value={engineModeDraft}
                  onChange={(e) => setEngineModeDraft(e.target.value as "OFFLINE_LOCAL" | "CUSTOM_MULTI_MODEL")}
                  className="w-full rounded-lg border border-[#E2E8F0] px-2.5 py-1.5 text-xs"
                >
                  <option value="OFFLINE_LOCAL">{t("بدون إنترنت — محلي مستقل", "Offline Local")}</option>
                  <option value="CUSTOM_MULTI_MODEL">{t("مخصص — نموذج أو عدة نماذج", "Custom Multi-Model")}</option>
                </select>
              </div>
              <div>
                <div className="font-bold text-[#0F2933] mb-1">{t("استراتيجية التوجيه", "Routing Strategy")}</div>
                <select
                  value={strategyDraft}
                  onChange={(e) => setStrategyDraft(e.target.value as "FAILOVER" | "SMART_ROLE" | "CRITIC_VERIFY")}
                  className="w-full rounded-lg border border-[#E2E8F0] px-2.5 py-1.5 text-xs"
                >
                  <option value="FAILOVER">{t("الأساسي + التبديل التلقائي", "Primary + Failover")}</option>
                  <option value="SMART_ROLE">{t("التوجيه الذكي حسب المهمة", "Smart Role Routing")}</option>
                  <option value="CRITIC_VERIFY">{t("نموذج مقترح + مدقق حقائق", "Multi-Model Critic & Verify")}</option>
                </select>
              </div>
              <div>
                <div className="font-bold text-[#0F2933] mb-1">{t("المزود الأساسي", "Primary Provider")}</div>
                <select
                  value={primaryDraft}
                  onChange={(e) => setPrimaryDraft(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8F0] px-2.5 py-1.5 text-xs"
                >
                  <option value="gemini">Google Gemini</option>
                  <option value="openai">OpenAI GPT</option>
                  <option value="anthropic">Anthropic Claude</option>
                  <option value="deepseek">DeepSeek</option>
                  <option value="openrouter">OpenRouter</option>
                  <option value="ollama">Ollama (Local)</option>
                </select>
              </div>
              <div>
                <div className="font-bold text-[#0F2933] mb-1">{t("رابط Ollama المحلي", "Ollama Local URL")}</div>
                <input
                  dir="ltr"
                  value={ollamaUrlDraft}
                  onChange={(e) => setOllamaUrlDraft(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8F0] px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {Object.entries(data.engineConfig?.providers || {}).map(([pid, ep]) => (
                <div key={pid} className="border border-[#E2E8F0] rounded-xl p-2.5 bg-[#F8FAFC]/60 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-1.5 font-bold text-[#0F2933] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={enabledDrafts[pid] ?? ep.enabled}
                        onChange={(e) => setEnabledDrafts((prev) => ({ ...prev, [pid]: e.target.checked }))}
                        className="accent-[#0F766E]"
                      />
                      <span className="uppercase">{pid}</span>
                    </label>
                    <span className={ep.hasKey ? WASIT_UI_CLASSES.badgeTeal : WASIT_UI_CLASSES.badgeGold}>
                      {ep.hasKey ? t("مهيأ", "Configured") : t("بدون مفتاح", "No Key")}
                    </span>
                  </div>
                  <input
                    dir="ltr"
                    value={modelDrafts[pid] ?? ep.model}
                    onChange={(e) => setModelDrafts((prev) => ({ ...prev, [pid]: e.target.value }))}
                    placeholder="Model ID"
                    className="w-full rounded-lg border border-[#E2E8F0] bg-white px-2 py-1 text-[11px] font-mono"
                  />
                  {pid !== "ollama" && (
                    <input
                      type="password"
                      dir="ltr"
                      value={apiKeyDrafts[pid] || ""}
                      onChange={(e) => setApiKeyDrafts((prev) => ({ ...prev, [pid]: e.target.value }))}
                      placeholder={ep.hasKey ? "•••••••• (محفوظ مشفراً)" : "API Key..."}
                      className="w-full rounded-lg border border-[#E2E8F0] bg-white px-2 py-1 text-[11px] font-mono"
                    />
                  )}
                  <button
                    type="button"
                    disabled={testingProvider === pid}
                    onClick={async () => {
                      setTestingProvider(pid);
                      try {
                        const res = await apiRequest<{ ok: boolean; messageAr: string }>("/ai/engine-config/test", {
                          method: "POST",
                          body: { provider: pid },
                        });
                        onToast?.(res.ok ? "success" : "error", res.messageAr);
                      } catch (err) {
                        onToast?.("error", (err as Error)?.message || t("فشل اختبار الاتصال", "Connection test failed"));
                      } finally {
                        setTestingProvider(null);
                      }
                    }}
                    className="w-full rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F0FDFA] py-1 text-[11px] font-bold text-[#0F766E] cursor-pointer"
                  >
                    {testingProvider === pid ? t("جارٍ الاختبار...", "Testing...") : t("اختبار الاتصال", "Test Connection")}
                  </button>
                </div>
              ))}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={savingEngine}
                onClick={async () => {
                  setSavingEngine(true);
                  try {
                    const providersPatch: Record<string, unknown> = {};
                    for (const pid of Object.keys(data.engineConfig?.providers || {})) {
                      providersPatch[pid] = {
                        enabled: enabledDrafts[pid],
                        model: modelDrafts[pid],
                        ...(apiKeyDrafts[pid]?.trim() ? { apiKey: apiKeyDrafts[pid].trim() } : {}),
                      };
                    }
                    await apiRequest("/ai/engine-config", {
                      method: "PUT",
                      body: {
                        engineMode: engineModeDraft,
                        routingStrategy: strategyDraft,
                        primaryProvider: primaryDraft,
                        ollamaBaseUrl: ollamaUrlDraft,
                        providers: providersPatch,
                      },
                    });
                    setApiKeyDrafts({});
                    onToast?.("success", t("تم حفظ إعدادات المحرك الهجين وتشفير المفاتيح بنجاح", "Engine config saved securely"));
                    await loadData();
                  } catch (err) {
                    onToast?.("error", (err as Error)?.message || t("تعذر حفظ الإعدادات", "Failed to save engine config"));
                  } finally {
                    setSavingEngine(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white px-4 py-2 text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                <span>{savingEngine ? t("جارٍ الحفظ...", "Saving...") : t("حفظ إعدادات المحرك الهجين", "Save Hybrid Engine Config")}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {subTab === "skills_kb" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-[#0F2933]">
              {t("المهارات المقطّرة وقواعد المعرفة المؤسسية", "Distilled Offline Skills & Institutional Knowledge")}
            </div>
            <button
              type="button"
              onClick={async () => {
                await apiRequest("/bot/knowledge/sync", { method: "POST" });
                onToast?.("success", t("تمت مزامنة قاعدة المعرفة بنجاح", "Knowledge base synced"));
                await loadData();
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white px-3 py-1.5 text-xs font-bold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t("مزامنة قاعدة المعرفة", "Sync Knowledge Base")}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className={WASIT_UI_CLASSES.card + " p-3 space-y-2"}>
              <div className="text-xs font-bold text-[#0F2933]">{t("المهارات المتعلّمة (Offline Skills)", "Learned Skills")}</div>
              {(data.learnedSkills || []).length === 0 ? (
                <div className="text-xs text-slate-400 py-4 text-center">{t("لا توجد مهارات مقطّرة بعد.", "No distilled skills yet.")}</div>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {(data.learnedSkills || []).map((sk) => (
                    <div key={sk.id} className="border border-[#E2E8F0] rounded-lg p-2.5 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#0F2933]">{sk.nameAr} (v{toLatinDigits(String(sk.version))})</span>
                        <span className={sk.status === "ACTIVE" ? WASIT_UI_CLASSES.badgeTeal : WASIT_UI_CLASSES.badgeGold}>
                          {sk.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#64748B]">
                        {t("الاستخدام:", "Uses:")} {toLatinDigits(String(sk.usageCount))} · {t("المصدر:", "Source:")} {sk.sourceProvider}
                      </div>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {sk.status !== "ACTIVE" && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest(`/bot/skills/${sk.id}`, { method: "PATCH", body: { action: "APPROVE" } });
                              await loadData();
                            }}
                            className="px-2 py-0.5 rounded bg-[#0F766E] text-white text-[10px] font-bold cursor-pointer"
                          >
                            {t("تفعيل", "Activate")}
                          </button>
                        )}
                        {sk.status === "ACTIVE" && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest(`/bot/skills/${sk.id}`, { method: "PATCH", body: { action: "SUSPEND" } });
                              await loadData();
                            }}
                            className="px-2 py-0.5 rounded bg-amber-600 text-white text-[10px] font-bold cursor-pointer"
                          >
                            {t("تعليق", "Suspend")}
                          </button>
                        )}
                        {sk.version > 1 && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest(`/bot/skills/${sk.id}`, { method: "PATCH", body: { action: "ROLLBACK" } });
                              await loadData();
                            }}
                            className="px-2 py-0.5 rounded border border-[#E2E8F0] text-[#0F2933] text-[10px] font-bold cursor-pointer"
                          >
                            {t("تراجع إصدار", "Rollback")}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className={WASIT_UI_CLASSES.card + " p-3 space-y-2"}>
              <div className="text-xs font-bold text-[#0F2933]">{t("مصادر المعرفة المؤسسية", "Knowledge Sources")}</div>
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {(data.knowledgeSources || []).map((ks) => (
                  <div key={ks.id} className="border border-[#E2E8F0] rounded-lg p-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#0F2933]">{ks.titleAr}</span>
                      <span className={WASIT_UI_CLASSES.badgeTeal}>v{toLatinDigits(String(ks.version))}</span>
                    </div>
                    <p className="text-[11px] text-[#64748B] mt-1 leading-relaxed">{ks.contentAr}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {subTab === "internal_log" && (
        <div className={WASIT_UI_CLASSES.card + " p-3.5 space-y-3"}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              value={logSearch}
              onChange={(e) => setLogSearch(e.target.value)}
              placeholder={t("ابحث في السجل الداخلي للبوت...", "Search internal bot log...")}
              className="flex-1 min-w-[200px] rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs"
            />
            <span className="text-[11px] font-mono text-[#64748B]" dir="ltr">
              {(data.internalLogs || []).length} events
            </span>
          </div>
          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
            {(data.internalLogs || [])
              .filter((l) => !logSearch.trim() || `${l.summaryAr} ${l.actorName} ${l.eventCategory}`.includes(logSearch.trim()))
              .map((l) => (
                <div key={l.id} className="py-2 flex items-start justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-[#0F2933]">{toLatinDigits(l.summaryAr)}</div>
                    <div className="text-[10px] text-[#64748B]">
                      {l.actorName} · {l.eventCategory} ·{" "}
                      <span dir="ltr" className="font-mono">{toLatinDigits(new Date(l.createdAt).toLocaleString("en-GB"))}</span>
                    </div>
                  </div>
                  <span className={l.status === "FAILED" ? WASIT_UI_CLASSES.badgeDanger : WASIT_UI_CLASSES.badgeTeal}>
                    {l.status}
                  </span>
                </div>
              ))}
          </div>
        </div>
      )}

      {subTab === "tasks" && (
        <div className="space-y-3">
          <div className={WASIT_UI_CLASSES.card + " p-3 flex flex-wrap items-center gap-2"}>
            <input
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder={t("عنوان مهمة موظف جديدة...", "New employee task title...")}
              className="flex-1 min-w-[200px] rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs"
            />
            <input
              type="date"
              dir="ltr"
              value={newTaskDue}
              onChange={(e) => setNewTaskDue(e.target.value)}
              className="rounded-lg border border-[#E2E8F0] px-2.5 py-1.5 text-xs font-mono"
            />
            <button
              type="button"
              disabled={!newTaskTitle.trim()}
              onClick={async () => {
                await apiRequest("/bot/tasks", {
                  method: "POST",
                  body: { title: newTaskTitle.trim(), dueDate: new Date(newTaskDue).toISOString(), priority: "HIGH" },
                });
                setNewTaskTitle("");
                onToast?.("success", t("تم إنشاء المهمة", "Task created"));
                await loadData();
              }}
              className="rounded-lg bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-50 text-white px-3 py-1.5 text-xs font-bold cursor-pointer"
            >
              {t("إضافة مهمة", "Add Task")}
            </button>
          </div>
          <div className="space-y-2">
            {(data.employeeTasks || []).map((tk) => (
              <div key={tk.id} className={WASIT_UI_CLASSES.card + " p-3 flex items-center justify-between gap-2 text-xs"}>
                <div>
                  <div className="font-bold text-[#0F2933]">{tk.title}</div>
                  <div className="text-[11px] text-[#64748B]">
                    {tk.assigneeName} · {t("المصدر:", "Source:")} {tk.source} · {t("الاستحقاق:", "Due:")}{" "}
                    <span dir="ltr" className="font-mono">{toLatinDigits(tk.dueDate.slice(0, 10))}</span>
                  </div>
                </div>
                <span className={tk.status === "OVERDUE" ? WASIT_UI_CLASSES.badgeDanger : WASIT_UI_CLASSES.badgeTeal}>
                  {tk.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === "audit_threads" && (
        <div className="space-y-3">
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-950">
            {t(
              "تنبيه الحوكمة والشفافية: كل عملية اطلاع إداري على محادثات الموظفين تُسجّل آلياً في سجل التدقيق دون تعديل حالة القراءة لدى الموظف.",
              "Governance Notice: Every administrative conversation review is logged automatically without altering the employee's read status."
            )}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            <div className="lg:col-span-5 space-y-1.5 max-h-80 overflow-y-auto">
              {(data.auditableThreads || []).map((th) => (
                <button
                  key={th.threadId}
                  type="button"
                  onClick={async () => {
                    const res = await apiRequest<{ messages: Array<{ id: string; role: string; content: string; createdAt: string }> }>(
                      `/bot/audit-conversations/${th.threadId}?filter=ALL`
                    );
                    setSelectedAuditThread({ threadId: th.threadId, filter: "ALL", messages: res.messages || [] });
                  }}
                  className="w-full text-start border border-[#E2E8F0] bg-white hover:border-[#0F766E] rounded-xl p-2.5 text-xs cursor-pointer"
                >
                  <div className="font-bold text-[#0F2933] truncate">{th.userName} — {th.title}</div>
                  <div className="text-[10px] text-[#64748B] mt-0.5 tabular-nums">
                    {toLatinDigits(String(th.messageCount))} {t("رسالة", "msgs")} · {toLatinDigits(String(th.executedToolsCount))} {t("أداة منفذة", "tools")}
                  </div>
                </button>
              ))}
            </div>
            <div className={WASIT_UI_CLASSES.card + " lg:col-span-7 p-3 max-h-80 overflow-y-auto space-y-2"}>
              {!selectedAuditThread ? (
                <div className="text-xs text-slate-400 text-center py-10">
                  {t("اختر محادثة من القائمة للمراجعة المصرح بها.", "Select a conversation to audit.")}
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-1.5 pb-2 border-b border-slate-100">
                    {(["ALL", "IMPORTANT", "NOTES"] as const).map((flt) => (
                      <button
                        key={flt}
                        type="button"
                        onClick={async () => {
                          const res = await apiRequest<{ messages: Array<{ id: string; role: string; content: string; createdAt: string }> }>(
                            `/bot/audit-conversations/${selectedAuditThread.threadId}?filter=${flt}`
                          );
                          setSelectedAuditThread({ threadId: selectedAuditThread.threadId, filter: flt, messages: res.messages || [] });
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                          selectedAuditThread.filter === flt ? WASIT_UI_CLASSES.pillActive : WASIT_UI_CLASSES.pillInactive
                        }`}
                      >
                        {flt === "ALL"
                          ? t("الكل", "All")
                          : flt === "IMPORTANT"
                            ? t("المهم والأوامر المنفذة", "Important & Executed")
                            : t("الملاحظات", "Notes")}
                      </button>
                    ))}
                  </div>
                  {selectedAuditThread.messages.map((m) => (
                    <div key={m.id} className="text-xs border border-slate-100 rounded-lg p-2 bg-[#F8FAFC]">
                      <div className="font-bold text-[#0F766E]">{m.role}</div>
                      <div className="text-[#0F2933] mt-0.5 whitespace-pre-wrap">{m.content}</div>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

