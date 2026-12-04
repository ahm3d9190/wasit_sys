import React, { useCallback, useEffect, useState } from "react";
import { RichEntityText } from "../ui/RichEntityText.tsx";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Brain,
  Check,
  CheckCircle2,
  Cpu,
  Download,
  GitBranch,
  Lock,
  MessageCircle,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  Users,
  Wifi,
  Wrench,
  X,
} from "lucide-react";
import type {
  BotLearnedPattern,
  BotOperatingMode,
  BotPilotMode,
  BotWorkerHealthRecord,
  BotWorkflowExecution,
  OperationalIncident,
  SyncControlCenterSnapshot,
  UniversalAwarenessSnapshot,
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
    observability?: {
      walHealth: { exists: boolean; sizeBytes: number; archiveSegments?: number };
      outboxBacklog: number;
      failedEvents: number;
      deadLetterEvents: number;
      transportMode: string;
      lastReconcileAt: string | null;
      intelligenceCycleLatencyMs: number;
      intelligenceLastCycleAt: string | null;
      incidentBacklog: number;
      approvalBacklog?: number;
      whatsappHealth: { totalOutbound: number; deliveredOrRead: number; failed: number; uncertain?: number };
      persistence: { mode: string; storageDir: string; stateSizeBytes?: number };
      actionableAlerts?: string[];
    };
  };
  learnedPatterns?: BotLearnedPattern[];
  pilotMode?: BotPilotMode;
  incidents?: OperationalIncident[];
  awareness?: UniversalAwarenessSnapshot;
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

export type BotControlCenterSection =
  | "command_center"
  | "chat"
  | "autonomous_ops"
  | "memory_learning"
  | "skills_tools"
  | "whatsapp_ops"
  | "analytics_reports"
  | "governance_security";

const PILOT_MODE_OPTIONS: Array<{
  mode: BotPilotMode;
  labelAr: string;
  labelEn: string;
  descAr: string;
  descEn: string;
}> = [
  {
    mode: "OBSERVE_ONLY",
    labelAr: "مراقبة فقط",
    labelEn: "Observe Only",
    descAr: "رصد الأحداث والمؤشرات دون اقتراح أو تنفيذ أي إجراء",
    descEn: "Monitor telemetry and events without proposing or executing actions",
  },
  {
    mode: "RECOMMEND_ONLY",
    labelAr: "توصيات فقط",
    labelEn: "Recommend Only",
    descAr: "تحليل الحوادث وتقديم توصيات بدون تنفيذ آلي",
    descEn: "Analyze incidents and surface recommendations without auto-execution",
  },
  {
    mode: "APPROVAL_REQUIRED",
    labelAr: "يتطلب اعتماداً",
    labelEn: "Approval Required",
    descAr: "إنشاء طلبات اعتماد صريحة قبل تنفيذ الإجراءات",
    descEn: "Queue explicit approval requests before executing actions",
  },
  {
    mode: "GOVERNED_AUTONOMOUS",
    labelAr: "تشغيل ذاتي محكوم",
    labelEn: "Governed Autonomous",
    descAr: "تنفيذ آلي لإجراءات TIER_1 منخفضة المخاطر مع تدقيق كامل",
    descEn: "Auto-execute low-risk TIER_1 actions with full forensic audit",
  },
];

export function BotControlCenterPanel({
  onToast,
  initialSection = "command_center",
  onOpenChat,
  onOpenWhatsApp,
}: {
  onToast?: (type: "success" | "error", msg: string) => void;
  initialSection?: BotControlCenterSection;
  onOpenChat?: () => void;
  onOpenWhatsApp?: () => void;
}) {
  const { t } = useI18n();
  const [data, setData] = useState<ControlCenterPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningSweep, setRunningSweep] = useState(false);
  const [newMemory, setNewMemory] = useState("");
  const [savingMemory, setSavingMemory] = useState(false);
  const [runningLearn, setRunningLearn] = useState(false);
  const [riskFilter, setRiskFilter] = useState<"ALL" | "TIER_1" | "TIER_2" | "TIER_3">("ALL");
  const [section, setSection] = useState<BotControlCenterSection>(initialSection);
  const [opsSubTab, setOpsSubTab] = useState<"workflows" | "tasks" | "approvals">("workflows");
  const [skillsSubTab, setSkillsSubTab] = useState<"skills" | "registry" | "knowledge" | "engine">("skills");
  const [analyticsSubTab, setAnalyticsSubTab] = useState<"digest" | "predictive" | "accountability">("digest");
  const [govSubTab, setGovSubTab] = useState<"controls" | "forensic" | "internal_log">("controls");
  const [pilotModeBusy, setPilotModeBusy] = useState(false);
  const [freezeReason, setFreezeReason] = useState("");
  const [freezing, setFreezing] = useState(false);
  const [syncCenter, setSyncCenter] = useState<SyncControlCenterSnapshot | null>(null);
  const [syncLoading, setSyncLoading] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncBusy, setSyncBusy] = useState<"connectivity" | "sync" | "reconcile" | null>(null);
  const [intelOverview, setIntelOverview] = useState<{
    awareness: UniversalAwarenessSnapshot;
    incidents: OperationalIncident[];
  } | null>(null);
  const [intelLoading, setIntelLoading] = useState(false);
  const [intelBusy, setIntelBusy] = useState(false);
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

  const onToastRef = React.useRef(onToast);
  const tRef = React.useRef(t);
  onToastRef.current = onToast;
  tRef.current = t;
  const loadSeqRef = React.useRef(0);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  const loadData = useCallback(async () => {
    const reqSeq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const res = await apiRequest<ControlCenterPayload>("/bot/control-center");
      if (reqSeq !== loadSeqRef.current) return;
      setData(res);
      if (res.awareness && res.incidents) {
        setIntelOverview({ awareness: res.awareness, incidents: res.incidents });
      }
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
      if (reqSeq !== loadSeqRef.current) return;
      onToastRef.current?.("error", (err as Error)?.message || tRef.current("تعذر تحميل مركز التحكم", "Failed to load control center"));
    } finally {
      if (reqSeq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (section === "whatsapp_ops" && !syncCenter && !syncLoading) {
      setSyncLoading(true);
      apiRequest<SyncControlCenterSnapshot>("/bot/sync-center")
        .then((res) => {
          setSyncCenter(res);
          setSyncError(null);
        })
        .catch((e) => setSyncError(e instanceof Error ? e.message : "Sync load failed"))
        .finally(() => setSyncLoading(false));
    }
    if ((section === "command_center" || section === "autonomous_ops") && !intelOverview && !intelLoading) {
      setIntelLoading(true);
      apiRequest<{ awareness: UniversalAwarenessSnapshot; incidents: OperationalIncident[] }>("/bot/intelligence/overview")
        .then((res) => setIntelOverview(res))
        .catch(() => {})
        .finally(() => setIntelLoading(false));
    }
  }, [section, syncCenter, syncLoading, intelOverview, intelLoading]);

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

  const handleWorkflowAction = async (id: string, action: "retry" | "cancel" | "approve") => {
    try {
      await apiRequest(`/bot/workflows/${id}/${action}`, { method: "POST" });
      onToast?.("success", t("تم تحديث حالة التدفق", "Workflow updated"));
      await loadData();
    } catch (err) {
      onToast?.("error", (err as Error)?.message || t("تعذر تنفيذ إجراء التدفق", "Workflow action failed"));
    }
  };

  const handleChangePilotMode = async (mode: BotPilotMode) => {
    setPilotModeBusy(true);
    try {
      await apiRequest("/bot/pilot-mode", { method: "POST", body: { mode } });
      onToast?.("success", t("تم تحديث وضع التشغيل التجريبي (Pilot Mode)", "Pilot mode updated"));
      await loadData();
    } catch (err) {
      onToast?.("error", (err as Error)?.message || t("تغيير وضع Pilot Mode مقصور على مالك المكتب", "Failed to update pilot mode"));
    } finally {
      setPilotModeBusy(false);
    }
  };

  const handleToggleSystemFreeze = async () => {
    const currentlyFrozen = Boolean(data?.supervisor?.systemFrozen);
    setFreezing(true);
    try {
      await apiRequest("/office/system-freeze", {
        method: "POST",
        body: {
          frozen: !currentlyFrozen,
          reason: !currentlyFrozen ? freezeReason.trim() || undefined : undefined,
        },
      });
      setFreezeReason("");
      onToast?.(
        "success",
        !currentlyFrozen
          ? t("تم تفعيل التجميد الطارئ للنظام وإلغاء الجلسات غير المالكة", "Emergency system freeze activated")
          : t("تم فك تجميد النظام واستئناف العمليات", "System freeze lifted")
      );
      await loadData();
    } catch (err) {
      onToast?.("error", (err as Error)?.message || t("فشل تنفيذ التجميد السيادي", "System freeze action failed"));
    } finally {
      setFreezing(false);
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
      {/* Live Supervisor, Pilot Mode & Operating Mode Control Strip */}
      <div className="rounded-xl border border-[#CBD5E1] bg-gradient-to-l from-[#0F2933] to-[#0F2933]/95 text-white p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Cpu className="w-4 h-4 text-[#C9A227]" />
            <span className="font-extrabold">{t("العقل المحلي السيادي + المشرف الحي", "Sovereign Local Brain & Living Supervisor")}</span>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${data.supervisor?.systemFrozen ? "bg-rose-500/30 text-rose-200 border border-rose-400/50" : data.supervisor?.active && !data.maintenanceMode ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/30" : "bg-amber-500/20 text-amber-300 border border-amber-400/30"}`}>
              {data.supervisor?.systemFrozen
                ? t("النظام مجمّد طارئاً", "SYSTEM FROZEN")
                : data.maintenanceMode
                  ? t("وضع الصيانة", "Maintenance")
                  : data.supervisor?.active
                    ? t("نشط 10s نبض", "Live 10s Heartbeat")
                    : t("متوقف", "Stopped")}
            </span>
            {data.pilotMode && (
              <span className="rounded-full bg-[#C9A227]/20 text-[#C9A227] border border-[#C9A227]/40 px-2 py-0.5 text-[10px] font-bold">
                Pilot: {data.pilotMode}
              </span>
            )}
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-slate-200">
              {data.aiProviderConfigured ? t("ذكاء سحابي مساند: متاح", "Cloud AI: Configured") : t("وضع محلي سيادي: نشط", "Local Sovereign Active")}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t("وضع التشغيل التجريبي", "Pilot Mode")}
              disabled={pilotModeBusy}
              value={data.pilotMode || "APPROVAL_REQUIRED"}
              onChange={(e) => void handleChangePilotMode(e.target.value as BotPilotMode)}
              className="rounded-lg border border-[#C9A227]/40 bg-[#C9A227]/15 px-2.5 py-1 text-[11px] font-bold text-[#FDE68A] focus:outline-none"
            >
              {PILOT_MODE_OPTIONS.map((pm) => (
                <option key={pm.mode} value={pm.mode} className="text-[#0F2933]">
                  {t(pm.labelAr, pm.labelEn)}
                </option>
              ))}
            </select>
            <select
              aria-label={t("وضع التشغيل الذاتي", "Operating Mode")}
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
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${data.maintenanceMode ? "bg-[#0F766E] text-white" : "bg-[#C9A227]/20 text-[#C9A227] border border-[#C9A227]/40 hover:bg-[#C9A227]/30"}`}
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

        {data.supervisor?.observability && (
          <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-white/10 text-[10px] text-slate-200">
            <span className="rounded bg-white/10 px-2 py-0.5 font-mono" dir="ltr">
              WAL: {data.supervisor.observability.walHealth.exists ? `${toLatinDigits(String(data.supervisor.observability.walHealth.sizeBytes))}B` : "MISSING"}
            </span>
            <span className="rounded bg-white/10 px-2 py-0.5 font-mono" dir="ltr">
              Outbox: {toLatinDigits(String(data.supervisor.observability.outboxBacklog))} | DLQ: {toLatinDigits(String(data.supervisor.observability.deadLetterEvents))}
            </span>
            <span className="rounded bg-white/10 px-2 py-0.5 font-mono" dir="ltr">
              Intel Latency: {toLatinDigits(String(data.supervisor.observability.intelligenceCycleLatencyMs))}ms | Incidents: {toLatinDigits(String(data.supervisor.observability.incidentBacklog))}
            </span>
            <span className="rounded bg-white/10 px-2 py-0.5 font-mono" dir="ltr">
              WA: {toLatinDigits(String(data.supervisor.observability.whatsappHealth.deliveredOrRead))}/{toLatinDigits(String(data.supervisor.observability.whatsappHealth.totalOutbound))} OK (Fail: {toLatinDigits(String(data.supervisor.observability.whatsappHealth.failed))}, Unc: {toLatinDigits(String(data.supervisor.observability.whatsappHealth.uncertain ?? 0))})
            </span>
            <span className="rounded bg-white/10 px-2 py-0.5 font-mono" dir="ltr">
              Approvals: {toLatinDigits(String(data.supervisor.observability.approvalBacklog ?? 0))} | {data.supervisor.observability.transportMode}
            </span>
            {data.supervisor.observability.actionableAlerts && data.supervisor.observability.actionableAlerts.length > 0 && (
              <span className="rounded bg-amber-500/20 text-amber-200 px-2 py-0.5 font-semibold">
                ⚠ {data.supervisor.observability.actionableAlerts[0]}
              </span>
            )}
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
          <div className="mt-1 text-lg font-extrabold text-[#0F2933] tabular-nums" dir="ltr">
            {toLatinDigits(String(data.forensicAudit.length))}
          </div>
        </div>
      </div>

      {/* 8-Section Operational Workspace Navigation + Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { key: "command_center" as const, label: t("1. مركز القيادة", "1. Command Center"), icon: Cpu },
            { key: "chat" as const, label: t("2. المحادثة والمساعد", "2. Chat & Copilot"), icon: MessageCircle },
            { key: "autonomous_ops" as const, label: t(`3. العمليات الذاتية (${toLatinDigits(String((data.workflows?.length || 0) + (data.employeeTasks?.length || 0)))})`, "3. Autonomous Ops"), icon: GitBranch },
            { key: "memory_learning" as const, label: t(`4. الذاكرة والتعلم (${toLatinDigits(String(data.learnedPatterns?.length || 0))})`, "4. Memory & Learning"), icon: Brain },
            { key: "skills_tools" as const, label: t(`5. المهارات والأدوات (${toLatinDigits(String(data.learnedSkills?.length || 0))})`, "5. Skills & Tools"), icon: Wrench },
            { key: "whatsapp_ops" as const, label: t("6. عمليات واتساب", "6. WhatsApp Ops"), icon: Wifi },
            { key: "analytics_reports" as const, label: t("7. التحليلات والتقارير", "7. Analytics & Reports"), icon: BarChart3 },
            { key: "governance_security" as const, label: t("8. الحوكمة والأمان", "8. Governance & Security"), icon: ShieldCheck },
          ].map((item) => {
            const Icon = item.icon;
            const active = section === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setSection(item.key)}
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
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white px-3 py-1.5 text-xs font-bold cursor-pointer disabled:opacity-60"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{runningSweep ? t("جارٍ الفحص...", "Running...") : t("تشغيل فحص المراقب", "Run Watchdog")}</span>
          </button>
        </div>
      </div>

      {/* 1. AI Command Center */}
      {section === "command_center" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-[#0F2933]">
                {t("مركز الذكاء التنفيذي والوعي التشغيلي الشامل", "Executive Intelligence & Universal Awareness Center")}
              </h3>
              <p className="text-[11px] text-[#64748B]">
                {intelOverview
                  ? `${t("وضع التحليل:", "Analysis Mode:")} ${intelOverview.awareness.analysisMode} · ${t("آخر تحديث:", "Updated:")} ${toLatinDigits(intelOverview.awareness.generatedAt.slice(0, 19).replace("T", " "))}`
                  : t("بيانات حية من السجلات المعتمدة وسجل الأحداث الدائم", "Live state from verified records and durable event journal")}
              </p>
            </div>
            <button
              type="button"
              disabled={intelBusy || intelLoading}
              onClick={async () => {
                setIntelBusy(true);
                try {
                  await apiRequest("/bot/intelligence/run", { method: "POST" });
                  const next = await apiRequest<{ awareness: UniversalAwarenessSnapshot; incidents: OperationalIncident[] }>("/bot/intelligence/overview");
                  setIntelOverview(next);
                  onToast?.("success", t("تم تشغيل دورة الذكاء التنفيذي والارتباط بنجاح", "Central intelligence cycle completed"));
                } catch (e) {
                  onToast?.("error", e instanceof Error ? e.message : "Failed");
                } finally {
                  setIntelBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white px-3 py-1.5 text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{intelBusy ? t("جارٍ التحليل...", "Analyzing...") : t("تشغيل دورة التحليل الآن", "Run Intelligence Cycle")}</span>
            </button>
          </div>

          {intelLoading && !intelOverview ? (
            <div className={WASIT_UI_CLASSES.card + " p-4 text-xs text-slate-500"}>
              {t("جارٍ تحميل مؤشرات الوعي الشامل...", "Loading universal awareness...")}
            </div>
          ) : intelOverview ? (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {/* 1. Organizational Pulse */}
                <div className={WASIT_UI_CLASSES.card + " p-3.5 space-y-1.5"}>
                  <div className="text-xs font-extrabold text-[#0F2933] flex items-center justify-between">
                    <span>{t("نبض المنظمة", "Organizational Pulse")}</span>
                    <span className={intelOverview.awareness.organizationalPulse.healthStatus === "CRITICAL" ? WASIT_UI_CLASSES.badgeDanger : WASIT_UI_CLASSES.badgeTeal}>
                      {intelOverview.awareness.organizationalPulse.healthStatus}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 grid grid-cols-2 gap-1 tabular-nums" dir="ltr">
                    <span>Active Incidents: {intelOverview.awareness.organizationalPulse.activeIncidentsCount}</span>
                    <span>Critical: {intelOverview.awareness.organizationalPulse.criticalIncidentsCount}</span>
                    <span>Pending Approvals: {intelOverview.awareness.organizationalPulse.pendingApprovalsCount}</span>
                    <span>Events: {intelOverview.awareness.organizationalPulse.recentEventsCount}</span>
                  </div>
                </div>

                {/* 2. Employee Operations */}
                {intelOverview.awareness.employeeOperations.visible && (
                  <div className={WASIT_UI_CLASSES.card + " p-3.5 space-y-1.5"}>
                    <div className="text-xs font-extrabold text-[#0F2933]">{t("عمليات الموظفين", "Employee Operations")}</div>
                    <div className="text-[11px] text-slate-600 grid grid-cols-2 gap-1 tabular-nums" dir="ltr">
                      <span>Active Tasks: {intelOverview.awareness.employeeOperations.activeTasksCount}</span>
                      <span>Overdue: {intelOverview.awareness.employeeOperations.overdueTasksCount}</span>
                      <span>Escalated: {intelOverview.awareness.employeeOperations.escalatedTasksCount}</span>
                      <span>Unassigned: {intelOverview.awareness.employeeOperations.unassignedRequestsCount}</span>
                    </div>
                  </div>
                )}

                {/* 3. Recruitment Intelligence */}
                {intelOverview.awareness.recruitmentIntelligence.visible && (
                  <div className={WASIT_UI_CLASSES.card + " p-3.5 space-y-1.5"}>
                    <div className="text-xs font-extrabold text-[#0F2933]">{t("ذكاء الاستقدام", "Recruitment Intelligence")}</div>
                    <div className="text-[11px] text-slate-600 grid grid-cols-2 gap-1 tabular-nums" dir="ltr">
                      <span>Active Orders: {intelOverview.awareness.recruitmentIntelligence.activeOrdersCount}</span>
                      <span>Delayed: {intelOverview.awareness.recruitmentIntelligence.delayedOrdersCount}</span>
                      <span>Available Cands: {intelOverview.awareness.recruitmentIntelligence.availableCandidatesCount}</span>
                      <span>Missing Docs: {intelOverview.awareness.recruitmentIntelligence.missingRequirementsCount}</span>
                    </div>
                  </div>
                )}

                {/* 4. Financial Intelligence */}
                {intelOverview.awareness.financialIntelligence.visible && (
                  <div className={WASIT_UI_CLASSES.card + " p-3.5 space-y-1.5"}>
                    <div className="text-xs font-extrabold text-[#0F2933]">{t("الذكاء المالي", "Financial Intelligence")}</div>
                    <div className="text-[11px] text-slate-600 grid grid-cols-2 gap-1 tabular-nums" dir="ltr">
                      <span>Receivables: {intelOverview.awareness.financialIntelligence.outstandingReceivablesSar.toLocaleString("en-US")} SAR</span>
                      <span>Overdue Inv: {intelOverview.awareness.financialIntelligence.overdueInvoicesCount}</span>
                      <span>Overdue Promises: {intelOverview.awareness.financialIntelligence.overduePromisesCount}</span>
                      <span>Recon Alerts: {intelOverview.awareness.financialIntelligence.reconciliationAlertsCount}</span>
                    </div>
                  </div>
                )}

                {/* 5. Communication Intelligence */}
                {intelOverview.awareness.communicationIntelligence.visible && (
                  <div className={WASIT_UI_CLASSES.card + " p-3.5 space-y-1.5"}>
                    <div className="text-xs font-extrabold text-[#0F2933]">{t("ذكاء التواصل وواتساب", "Communication Intelligence")}</div>
                    <div className="text-[11px] text-slate-600 grid grid-cols-2 gap-1 tabular-nums" dir="ltr">
                      <span>Unanswered: {intelOverview.awareness.communicationIntelligence.unansweredChatsCount}</span>
                      <span>Failed WA: {intelOverview.awareness.communicationIntelligence.failedMessagesCount}</span>
                      <span>Follow-ups: {intelOverview.awareness.communicationIntelligence.pendingFollowupsCount}</span>
                      <span>Opted-Out: {intelOverview.awareness.communicationIntelligence.optedOutCount}</span>
                    </div>
                  </div>
                )}

                {/* 6. AI Operations */}
                <div className={WASIT_UI_CLASSES.card + " p-3.5 space-y-1.5"}>
                  <div className="text-xs font-extrabold text-[#0F2933]">{t("عمليات الذكاء الاصطناعي", "AI Operations")}</div>
                  <div className="text-[11px] text-slate-600 grid grid-cols-2 gap-1 tabular-nums" dir="ltr">
                    <span>Workers: {intelOverview.awareness.aiOperations.activeWorkersCount}</span>
                    <span>Events: {intelOverview.awareness.aiOperations.eventsProcessedCount}</span>
                    <span>Incidents: {intelOverview.awareness.aiOperations.incidentsDetectedCount}</span>
                    <span>Executed: {intelOverview.awareness.aiOperations.executedActionsCount}</span>
                  </div>
                </div>
              </div>

              {/* Incidents List */}
              <div className="space-y-2">
                <div className="text-xs font-extrabold text-[#0F2933]">
                  {t(`الحوادث التشغيلية المترابطة (${toLatinDigits(String(intelOverview.incidents.length))})`, `Connected Operational Incidents (${intelOverview.incidents.length})`)}
                </div>
                {intelOverview.incidents.length === 0 ? (
                  <div className={WASIT_UI_CLASSES.card + " p-4 text-xs text-teal-800 bg-teal-50/40"}>
                    {t("لا توجد حوادث تشغيلية مفتوحة حالياً.", "No active operational incidents.")}
                  </div>
                ) : (
                  intelOverview.incidents.map((inc) => (
                    <div key={inc.id} className={WASIT_UI_CLASSES.card + " p-3.5 space-y-2"}>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-[#0F2933]">
                            {inc.category ? `[${inc.category}] ` : ""}{toLatinDigits(inc.titleAr)}
                          </div>
                          <div className="text-[11px] text-slate-600 mt-0.5">{toLatinDigits(inc.summaryAr)}</div>
                          {inc.rootCauseHypothesisAr && (
                            <div className="text-[10px] text-amber-800 bg-amber-50/60 border border-amber-200/60 rounded px-2 py-0.5 mt-1">
                              {toLatinDigits(inc.rootCauseHypothesisAr)}
                            </div>
                          )}
                          {inc.verificationResult && (
                            <div className="text-[10px] text-teal-800 mt-0.5">
                              {inc.verificationResult.verified ? "✓ " : "✗ "}{toLatinDigits(inc.verificationResult.note)}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className={inc.severity === "CRITICAL" ? WASIT_UI_CLASSES.badgeDanger : WASIT_UI_CLASSES.badgeGold}>
                            {inc.severity}
                          </span>
                          <span className={WASIT_UI_CLASSES.badgeTeal}>{inc.status}</span>
                        </div>
                      </div>
                      {inc.evidence.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {inc.evidence.map((ev, idx) => (
                            <span key={idx} className="text-[10px] px-2 py-0.5 rounded bg-[#F8FAFC] border border-[#E2E8F0] text-slate-600">
                              {toLatinDigits(ev)}
                            </span>
                          ))}
                        </div>
                      )}
                      {inc.status !== "RESOLVED" && inc.status !== "DISMISSED" && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {inc.proposedAction && inc.status === "APPROVAL_PENDING" && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await apiRequest(`/bot/intelligence/incidents/${inc.id}/approve`, { method: "POST" });
                                  const next = await apiRequest<{ awareness: UniversalAwarenessSnapshot; incidents: OperationalIncident[] }>("/bot/intelligence/overview");
                                  setIntelOverview(next);
                                  onToast?.("success", t("تم اعتماد وتنفيذ إجراء الحادثة", "Incident action approved"));
                                } catch (e) {
                                  onToast?.("error", e instanceof Error ? e.message : "Failed");
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[#0F766E] text-white text-[11px] font-bold cursor-pointer"
                            >
                              {t("اعتماد وتنفيذ", "Approve & Execute")}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiRequest(`/bot/intelligence/incidents/${inc.id}/dismiss`, { method: "POST" });
                                const next = await apiRequest<{ awareness: UniversalAwarenessSnapshot; incidents: OperationalIncident[] }>("/bot/intelligence/overview");
                                setIntelOverview(next);
                              } catch (e) {
                                onToast?.("error", e instanceof Error ? e.message : "Failed");
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-600 text-[11px] font-bold cursor-pointer"
                          >
                            {t("إغلاق / تجاهل", "Dismiss")}
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </>
          ) : null}

          {/* Watchdog Findings inside AI Command Center */}
          <div className="space-y-2 pt-2 border-t border-[#E2E8F0]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-[#0F2933] flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-[#C9A227]" />
                <span>{t(`تنبيهات المراقب 24/7 (${toLatinDigits(String(data.watchdogFindings.length))})`, `Watchdog 24/7 Findings (${data.watchdogFindings.length})`)}</span>
              </span>
            </div>
            {data.watchdogFindings.length === 0 ? (
              <div className={WASIT_UI_CLASSES.card + " p-3 flex items-center gap-2 text-xs text-teal-800 bg-teal-50/40"}>
                <CheckCircle2 className="w-4 h-4 text-[#0F766E]" />
                <span>{t("لا توجد تأخيرات أو مخالفات مرصودة حالياً.", "No operational delays or watchdog alerts.")}</span>
              </div>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {data.watchdogFindings.map((f) => (
                  <div key={f.key} className={WASIT_UI_CLASSES.card + " p-3 flex items-start justify-between gap-3"}>
                    <div>
                      <div className="text-xs font-bold text-[#0F2933]">{toLatinDigits(f.titleAr)}</div>
                      <div className="text-[11px] text-slate-600 mt-0.5">{toLatinDigits(f.detailsAr)}</div>
                    </div>
                    <span className={f.escalationLevel >= 3 ? WASIT_UI_CLASSES.badgeDanger : WASIT_UI_CLASSES.badgeGold}>
                      L{toLatinDigits(String(f.escalationLevel))}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 6. WhatsApp Operations & Sync Center */}
      {section === "whatsapp_ops" && (
        <div className="space-y-3">
          <div className={WASIT_UI_CLASSES.card + " p-3.5 flex flex-wrap items-center justify-between gap-3 bg-[#F0FDFA]/50"}>
            <div className="space-y-1">
              <div className="text-xs font-extrabold text-[#0F2933]">
                {t("عمليات واتساب والتواصل المباشر", "WhatsApp Operations & Live Messaging")}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#64748B] tabular-nums">
                <span>
                  {t("الحسابات المتصلة:", "Connected Accounts:")}{" "}
                  <strong className="text-[#0F766E]">
                    {toLatinDigits(String(data.digest.whatsapp.connectedAccountsCount))}/{toLatinDigits(String(data.digest.whatsapp.totalAccountsCount))}
                  </strong>
                </span>
                <span>
                  {t("محادثات بانتظار الرد:", "Unread Threads:")}{" "}
                  <strong className="text-amber-700">{toLatinDigits(String(data.digest.whatsapp.unreadThreadsCount))}</strong>
                </span>
                {data.supervisor?.observability?.whatsappHealth && (
                  <span>
                    {t("الإرسال:", "Delivery:")}{" "}
                    <strong className="text-[#0F2933]" dir="ltr">
                      {toLatinDigits(String(data.supervisor.observability.whatsappHealth.deliveredOrRead))}/
                      {toLatinDigits(String(data.supervisor.observability.whatsappHealth.totalOutbound))} OK
                      {" · "}Fail: {toLatinDigits(String(data.supervisor.observability.whatsappHealth.failed))}
                    </strong>
                  </span>
                )}
              </div>
            </div>
            {onOpenWhatsApp && (
              <button
                type="button"
                onClick={onOpenWhatsApp}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white px-3 py-1.5 text-xs font-bold cursor-pointer"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>{t("فتح لوحة واتساب المباشرة", "Open Live WhatsApp")}</span>
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className={syncCenter?.syncState.online ? WASIT_UI_CLASSES.badgeTeal : WASIT_UI_CLASSES.badgeDanger}>
                {syncCenter?.syncState.online ? t("متصل (ONLINE)", "ONLINE") : t("غير متصل (OFFLINE)", "OFFLINE")}
              </span>
              {syncCenter?.syncState.transportMode && (
                <span className={WASIT_UI_CLASSES.badgeGold}>
                  {syncCenter.syncState.transportMode === "LOCAL_ONLY" ? t("مزامنة محلية فقط", "LOCAL_ONLY") : "REMOTE_HTTP"}
                </span>
              )}
              <span className="text-[11px] text-slate-600 font-mono tabular-nums" dir="ltr">
                {syncCenter ? `Pending: ${syncCenter.syncState.pendingCount} | Synced: ${syncCenter.syncState.totalSynced} | Failed: ${syncCenter.syncState.totalFailed} | Conflicts: ${syncCenter.syncState.totalConflicts} | DLQ: ${syncCenter.syncState.totalDeadLetter}` : ""}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={syncBusy !== null}
                onClick={async () => {
                  setSyncBusy("connectivity");
                  try {
                    await apiRequest("/bot/events/connectivity", { method: "POST", body: { online: !syncCenter?.syncState.online } });
                    setSyncCenter(await apiRequest<SyncControlCenterSnapshot>("/bot/sync-center"));
                  } finally {
                    setSyncBusy(null);
                  }
                }}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 cursor-pointer"
              >
                {syncCenter?.syncState.online ? t("محاكاة انقطاع الاتصال", "Simulate Offline") : t("إعادة الاتصال", "Go Online")}
              </button>
              <button
                type="button"
                disabled={syncBusy !== null}
                onClick={async () => {
                  setSyncBusy("sync");
                  try {
                    await apiRequest("/bot/events/sync", { method: "POST" });
                    setSyncCenter(await apiRequest<SyncControlCenterSnapshot>("/bot/sync-center"));
                  } finally {
                    setSyncBusy(null);
                  }
                }}
                className="px-2.5 py-1.5 rounded-lg bg-[#0F766E] text-white text-xs font-bold cursor-pointer"
              >
                {t("مزامنة الآن", "Sync Now")}
              </button>
              <button
                type="button"
                disabled={syncBusy !== null}
                onClick={async () => {
                  setSyncBusy("reconcile");
                  try {
                    await apiRequest("/bot/events/reconcile", { method: "POST" });
                    setSyncCenter(await apiRequest<SyncControlCenterSnapshot>("/bot/sync-center"));
                  } finally {
                    setSyncBusy(null);
                  }
                }}
                className="px-2.5 py-1.5 rounded-lg border border-[#0F766E]/30 bg-[#F0FDFA] text-[#0F766E] text-xs font-bold cursor-pointer"
              >
                {t("تشغيل التسوية", "Reconcile")}
              </button>
            </div>
          </div>
          {syncLoading && <div className="text-xs text-slate-500">{t("جارٍ التحميل...", "Loading...")}</div>}
          {syncError && <div className="text-xs text-rose-700">{syncError}</div>}
          {syncCenter && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className={WASIT_UI_CLASSES.card + " p-3 space-y-2"}>
                <div className="text-xs font-bold text-[#0F2933]">{t("أحدث الأحداث الدائمة", "Recent Journal Events")}</div>
                <div className="space-y-1.5 max-h-72 overflow-y-auto">
                  {syncCenter.recentEvents.slice(0, 20).map((ev) => (
                    <div key={ev.id} className="text-[11px] border border-slate-100 rounded-lg p-2 bg-[#F8FAFC] flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#0F2933] truncate" dir="ltr">{ev.eventType}</span>
                      <span className={ev.status === "SYNCED" ? WASIT_UI_CLASSES.badgeTeal : WASIT_UI_CLASSES.badgeGold}>{ev.status}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className={WASIT_UI_CLASSES.card + " p-3 space-y-2"}>
                <div className="text-xs font-bold text-[#0F2933]">{t("تغطية النطاقات العشرة", "10-Domain Coverage")}</div>
                <div className="space-y-1.5 max-h-72 overflow-y-auto">
                  {syncCenter.coverageMatrix.map((c) => (
                    <div key={c.domain} className="text-[11px] border border-slate-100 rounded-lg p-2 bg-[#F8FAFC] flex items-center justify-between gap-2">
                      <span className="font-bold text-[#0F2933]">{c.labelAr}</span>
                      <span className="font-mono text-slate-600 tabular-nums" dir="ltr">Total: {c.syncedCount + c.pendingCount + c.failedCount + c.deadLetterCount} | Pending: {c.pendingCount}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 7. Analytics & Reports */}
      {section === "analytics_reports" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { key: "digest" as const, label: t("الملخص التنفيذي والمالي", "Executive & Financial Digest") },
              { key: "predictive" as const, label: t(`التنبيهات التنبؤية (${toLatinDigits(String(data.predictiveAlerts?.length || 0))})`, "Predictive Alerts") },
              { key: "accountability" as const, label: t("انضباط الموظفين (SLA)", "Employee SLA Scores") },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setAnalyticsSubTab(item.key)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  analyticsSubTab === item.key ? WASIT_UI_CLASSES.pillActive : WASIT_UI_CLASSES.pillInactive
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {analyticsSubTab === "digest" && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className={WASIT_UI_CLASSES.card + " p-3"}>
                  <div className="text-[10px] text-slate-500">{t("إجمالي المفوتر", "Total Invoiced")}</div>
                  <div className="text-sm font-extrabold text-[#0F2933] tabular-nums" dir="ltr">
                    {toLatinDigits(data.digest.finance.totalInvoicedSar.toLocaleString("en-US"))} SAR
                  </div>
                </div>
                <div className={WASIT_UI_CLASSES.card + " p-3"}>
                  <div className="text-[10px] text-slate-500">{t("المحصل", "Collected")}</div>
                  <div className="text-sm font-extrabold text-[#0F766E] tabular-nums" dir="ltr">
                    {toLatinDigits(data.digest.finance.totalCollectedSar.toLocaleString("en-US"))} SAR
                  </div>
                </div>
                <div className={WASIT_UI_CLASSES.card + " p-3"}>
                  <div className="text-[10px] text-slate-500">{t("المستحقات القائمة", "Receivables")}</div>
                  <div className="text-sm font-extrabold text-amber-700 tabular-nums" dir="ltr">
                    {toLatinDigits(data.digest.finance.outstandingReceivablesSar.toLocaleString("en-US"))} SAR
                  </div>
                </div>
                <div className={WASIT_UI_CLASSES.card + " p-3"}>
                  <div className="text-[10px] text-slate-500">{t("الاستقدام النشط", "Recruitment")}</div>
                  <div className="text-xs font-bold text-[#0F2933] tabular-nums" dir="ltr">
                    {toLatinDigits(String(data.digest.recruitment.openRequestsCount))} req · {toLatinDigits(String(data.digest.recruitment.availableCandidatesCount))} cands
                  </div>
                </div>
              </div>
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {data.digest.insights.length === 0 ? (
                  <div className="text-xs text-slate-500 p-4 text-center">{t("لا توجد رؤى تنفيذية مسجلة حالياً.", "No executive insights right now.")}</div>
                ) : (
                  data.digest.insights.map((ins) => (
                    <div key={ins.id} className={WASIT_UI_CLASSES.card + " p-3 text-xs space-y-1"}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#0F2933]">{toLatinDigits(ins.titleAr)}</span>
                        <span className={ins.severity === "CRITICAL" ? WASIT_UI_CLASSES.badgeDanger : ins.severity === "WARNING" ? WASIT_UI_CLASSES.badgeGold : WASIT_UI_CLASSES.badgeTeal}>
                          {ins.severity}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600"><RichEntityText text={toLatinDigits(ins.evidenceAr)} /></div>
                      <div className="text-[11px] font-semibold text-[#0F766E]">{toLatinDigits(ins.suggestedActionAr)}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {analyticsSubTab === "accountability" && (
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
                        <td className="px-3 py-2 font-bold text-[#0F2933]">{emp.fullName}</td>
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

          {analyticsSubTab === "predictive" && (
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
        </div>
      )}

      {/* 4. Memory & Learning */}
      {section === "memory_learning" && (
        <div className="space-y-4">
          {/* Institutional & Experience Memory */}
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
                className="rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white px-3 py-1.5 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {t("حفظ", "Save")}
              </button>
            </form>

            <div className={WASIT_UI_CLASSES.card + " p-3 space-y-1.5"}>
              <div className="text-xs font-bold text-[#0F2933] flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-[#0F766E]" />
                <span>{t("الذاكرة المؤسسية وذاكرة الخبرة والأحداث والمرادفات", "Institutional & Experience Memory")}</span>
              </div>
              <div className="max-h-52 overflow-y-auto space-y-1">
                {data.memoryNotes.length === 0 && !(data.episodicMemory?.length) && !(data.taughtSynonyms?.length) ? (
                  <div className="text-[11px] text-slate-400">{t("لا توجد ملاحظات محفوظة بعد.", "No memory notes yet.")}</div>
                ) : (
                  <>
                    {data.memoryNotes.map((m) => (
                      <div key={m.id} className="text-[11px] text-slate-700 border-b border-slate-100 pb-1">
                        <span className="font-mono text-[10px] text-[#0F766E] me-1">[{m.factType}]</span>
                        {toLatinDigits(m.content)}
                      </div>
                    ))}
                    {(data.episodicMemory || []).slice(0, 12).map((ev) => (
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

          {/* Learned Patterns */}
          <div className="space-y-3 pt-2 border-t border-[#E2E8F0]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#0F2933]">{t("الأنماط المؤسسية المتعلّمة بالأدلة", "Evidence-Backed Learned Patterns")}</span>
              <button
                type="button"
                disabled={runningLearn}
                onClick={() => void handleRunLearning()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0D655E] disabled:opacity-50 cursor-pointer"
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
                        <button type="button" onClick={() => void handleReviewPattern(pat.id, "APPROVED")} title={t("اعتماد", "Approve")} className="p-1 rounded hover:bg-emerald-50 text-emerald-700 cursor-pointer"><Check className="w-3.5 h-3.5" /></button>
                        <button type="button" onClick={() => void handleReviewPattern(pat.id, "REJECTED")} title={t("رفض", "Reject")} className="p-1 rounded hover:bg-amber-50 text-amber-700 cursor-pointer"><X className="w-3.5 h-3.5" /></button>
                        <button type="button" onClick={() => void handleDeletePattern(pat.id)} title={t("حذف", "Delete")} className="p-1 rounded hover:bg-rose-50 text-rose-600 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-700"><RichEntityText text={toLatinDigits(pat.summaryAr)} /></div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. Autonomous Operations (Workflows, Tasks, Approvals) */}
      {section === "autonomous_ops" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { key: "workflows" as const, label: t(`التدفقات (${toLatinDigits(String(data.workflows?.length || 0))})`, "Workflows") },
              { key: "tasks" as const, label: t(`المهام (${toLatinDigits(String(data.employeeTasks?.length || 0))})`, "Employee Tasks") },
              {
                key: "approvals" as const,
                label: t(
                  `الاعتمادات المعلقة (${toLatinDigits(String((intelOverview?.incidents || data.incidents || []).filter((i) => i.status === "APPROVAL_PENDING").length + (data.workflows || []).filter((w) => w.status === "PENDING_APPROVAL").length))})`,
                  "Pending Approvals"
                ),
              },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setOpsSubTab(item.key)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  opsSubTab === item.key ? WASIT_UI_CLASSES.pillActive : WASIT_UI_CLASSES.pillInactive
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {opsSubTab === "workflows" && (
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
                        {wf.status === "PENDING_APPROVAL" && (
                          <button type="button" onClick={() => void handleWorkflowAction(wf.id, "approve")} title={t("اعتماد", "Approve")} className="p-1 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"><Check className="w-3.5 h-3.5" /></button>
                        )}
                        {(wf.status === "FAILED" || wf.status === "DEAD_LETTER" || wf.status === "PENDING_APPROVAL") && (
                          <button type="button" onClick={() => void handleWorkflowAction(wf.id, "retry")} title={t("إعادة المحاولة", "Retry")} className="p-1 rounded bg-teal-50 text-[#0F766E] hover:bg-teal-100 cursor-pointer"><RotateCcw className="w-3.5 h-3.5" /></button>
                        )}
                        {wf.status !== "COMPLETED" && wf.status !== "CANCELLED" && (
                          <button type="button" onClick={() => void handleWorkflowAction(wf.id, "cancel")} title={t("إلغاء", "Cancel")} className="p-1 rounded bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer"><X className="w-3.5 h-3.5" /></button>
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

          {opsSubTab === "tasks" && (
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
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {(data.employeeTasks || []).map((tk) => (
                  <div key={tk.id} className={WASIT_UI_CLASSES.card + " p-3 flex items-center justify-between gap-2 text-xs"}>
                    <div>
                      <div className="font-bold text-[#0F2933]">{tk.title}</div>
                      <div className="text-[11px] text-[#64748B]">
                        {tk.assigneeName} · {t("المصدر:", "Source:")} {tk.source} · {t("الاستحقاق:", "Due:")}{" "}
                        <span dir="ltr" className="font-mono">{toLatinDigits(tk.dueDate.slice(0, 10))}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={tk.status === "OVERDUE" ? WASIT_UI_CLASSES.badgeDanger : WASIT_UI_CLASSES.badgeTeal}>
                        {tk.status}
                      </span>
                      {(tk.status === "PENDING" || tk.status === "IN_PROGRESS" || tk.status === "OVERDUE") && (
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/bot/tasks/${tk.id}/complete`, {
                              method: "PATCH",
                              body: { evidence: "Completed via Control Center" },
                            });
                            onToast?.("success", t("تم إتمام المهمة", "Task completed"));
                            await loadData();
                          }}
                          className="px-2 py-0.5 rounded bg-[#0F766E] text-white text-[10px] font-bold cursor-pointer"
                        >
                          {t("إتمام", "Complete")}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {opsSubTab === "approvals" && (
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {(data.workflows || [])
                .filter((w) => w.status === "PENDING_APPROVAL")
                .map((wf) => (
                  <div key={wf.id} className={WASIT_UI_CLASSES.card + " p-3 text-xs flex items-center justify-between gap-2"}>
                    <div className="min-w-0">
                      <div className="font-bold text-[#0F2933] truncate">{toLatinDigits(wf.originalRequest)}</div>
                      <div className="text-[10px] text-[#64748B]">Workflow · {wf.status}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleWorkflowAction(wf.id, "approve")}
                        className="px-2.5 py-1 rounded-lg bg-[#0F766E] text-white text-[11px] font-bold cursor-pointer"
                      >
                        {t("اعتماد", "Approve")}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleWorkflowAction(wf.id, "cancel")}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-600 text-[11px] font-bold cursor-pointer"
                      >
                        {t("رفض", "Cancel")}
                      </button>
                    </div>
                  </div>
                ))}
              {(intelOverview?.incidents || data.incidents || [])
                .filter((i) => i.status === "APPROVAL_PENDING")
                .map((inc) => (
                  <div key={inc.id} className={WASIT_UI_CLASSES.card + " p-3 text-xs flex items-center justify-between gap-2"}>
                    <div className="min-w-0">
                      <div className="font-bold text-[#0F2933]">{toLatinDigits(inc.titleAr)}</div>
                      <div className="text-[11px] text-[#64748B]">{toLatinDigits(inc.summaryAr)}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/bot/intelligence/incidents/${inc.id}/approve`, { method: "POST" });
                          const next = await apiRequest<{ awareness: UniversalAwarenessSnapshot; incidents: OperationalIncident[] }>("/bot/intelligence/overview");
                          setIntelOverview(next);
                          onToast?.("success", t("تم اعتماد الحادثة", "Incident approved"));
                          await loadData();
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#0F766E] text-white text-[11px] font-bold cursor-pointer"
                      >
                        {t("اعتماد وتنفيذ", "Approve")}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/bot/intelligence/incidents/${inc.id}/dismiss`, { method: "POST" });
                          const next = await apiRequest<{ awareness: UniversalAwarenessSnapshot; incidents: OperationalIncident[] }>("/bot/intelligence/overview");
                          setIntelOverview(next);
                          await loadData();
                        }}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-600 text-[11px] font-bold cursor-pointer"
                      >
                        {t("تجاهل", "Dismiss")}
                      </button>
                    </div>
                  </div>
                ))}
              {(data.workflows || []).filter((w) => w.status === "PENDING_APPROVAL").length === 0 &&
                (intelOverview?.incidents || data.incidents || []).filter((i) => i.status === "APPROVAL_PENDING").length === 0 && (
                  <div className="text-xs text-slate-500 p-4 text-center">
                    {t("لا توجد طلبات اعتماد معلقة حالياً.", "No pending approvals right now.")}
                  </div>
                )}
            </div>
          )}
        </div>
      )}

      {/* 8. Governance & Security (Pilot Mode, Emergency Freeze, Forensic Audit, Internal Log) */}
      {section === "governance_security" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { key: "controls" as const, label: t("ضوابط الحوكمة والتجميد الطارئ", "Pilot Mode & Emergency Freeze") },
              { key: "forensic" as const, label: t(`التدقيق الجنائي (${toLatinDigits(String(data.forensicAudit.length))})`, "Forensic Audit") },
              { key: "internal_log" as const, label: t(`السجل الداخلي للبوت (${toLatinDigits(String(data.internalLogs?.length || 0))})`, "Bot Internal Log") },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setGovSubTab(item.key)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  govSubTab === item.key ? WASIT_UI_CLASSES.pillActive : WASIT_UI_CLASSES.pillInactive
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {govSubTab === "controls" && (
            <div className="space-y-3">
              {/* Pilot Mode Governance */}
              <div className={WASIT_UI_CLASSES.card + " p-3.5 space-y-2.5"}>
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-extrabold text-[#0F2933]">
                    {t("وضع التشغيل التجريبي المحكوم (Pilot Mode)", "Governed Pilot Mode")}
                  </div>
                  <span className={WASIT_UI_CLASSES.badgeGold}>
                    {data.pilotMode || "APPROVAL_REQUIRED"}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {PILOT_MODE_OPTIONS.map((pm) => {
                    const active = (data.pilotMode || "APPROVAL_REQUIRED") === pm.mode;
                    return (
                      <button
                        key={pm.mode}
                        type="button"
                        disabled={pilotModeBusy}
                        onClick={() => void handleChangePilotMode(pm.mode)}
                        className={`text-start rounded-xl border p-2.5 transition-colors cursor-pointer disabled:opacity-60 ${
                          active
                            ? "border-[#0F766E] bg-[#F0FDFA]"
                            : "border-[#E2E8F0] bg-white hover:bg-[#F8FAFC]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#0F2933]">
                          <span>{t(pm.labelAr, pm.labelEn)}</span>
                          {active && <CheckCircle2 className="w-3.5 h-3.5 text-[#0F766E]" />}
                        </div>
                        <div className="text-[11px] text-[#64748B] mt-0.5">{t(pm.descAr, pm.descEn)}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Emergency System Freeze */}
              <div className={`rounded-xl border p-3.5 space-y-2.5 ${data.supervisor?.systemFrozen ? "border-rose-300 bg-rose-50/70" : "border-[#E2E8F0] bg-white"}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {data.supervisor?.systemFrozen ? (
                      <Lock className="w-4 h-4 text-rose-700" />
                    ) : (
                      <Unlock className="w-4 h-4 text-[#0F766E]" />
                    )}
                    <span className="text-xs font-extrabold text-[#0F2933]">
                      {t("التجميد الطارئ للنظام (Emergency System Freeze)", "Emergency System Freeze")}
                    </span>
                  </div>
                  <span className={data.supervisor?.systemFrozen ? WASIT_UI_CLASSES.badgeDanger : WASIT_UI_CLASSES.badgeTeal}>
                    {data.supervisor?.systemFrozen ? t("مجمّد حالياً", "FROZEN") : t("نشط طبيعياً", "ACTIVE")}
                  </span>
                </div>
                <p className="text-[11px] text-[#64748B]">
                  {t(
                    "إجراء سيادي حصري لمالك المكتب: يوقف التنفيذ الذاتي والاعتمادات وإرسال واتساب الآلي ويلغي جلسات الموظفين فوراً.",
                    "Owner-only sovereign control: halts autonomous execution, approvals, and outbound automation, and revokes non-owner sessions immediately."
                  )}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {!data.supervisor?.systemFrozen && (
                    <input
                      type="text"
                      value={freezeReason}
                      onChange={(e) => setFreezeReason(e.target.value)}
                      placeholder={t("سبب التجميد الطارئ (اختياري)...", "Emergency freeze reason (optional)...")}
                      className="flex-1 min-w-[200px] rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs"
                    />
                  )}
                  <button
                    type="button"
                    disabled={freezing}
                    onClick={() => void handleToggleSystemFreeze()}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white cursor-pointer disabled:opacity-60 ${
                      data.supervisor?.systemFrozen
                        ? "bg-[#0F766E] hover:bg-[#0D655E]"
                        : "bg-rose-700 hover:bg-rose-800"
                    }`}
                  >
                    {data.supervisor?.systemFrozen ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                    <span>
                      {freezing
                        ? t("جارٍ التنفيذ...", "Processing...")
                        : data.supervisor?.systemFrozen
                          ? t("فك تجميد النظام", "Unfreeze System")
                          : t("تفعيل التجميد الطارئ", "Activate Emergency Freeze")}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {govSubTab === "forensic" && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {(["ALL", "TIER_1", "TIER_2", "TIER_3"] as const).map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => setRiskFilter(tier)}
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold cursor-pointer ${riskFilter === tier ? WASIT_UI_CLASSES.pillActive : WASIT_UI_CLASSES.pillInactive}`}
                    >
                      {tier}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleExportForensicCsv}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-bold text-[#0F2933] hover:bg-slate-50 cursor-pointer"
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
                          <span className="font-bold text-[#0F2933] font-mono">{rec.toolName}</span>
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

          {govSubTab === "internal_log" && (
            <div className={WASIT_UI_CLASSES.card + " p-3.5 space-y-3"}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder={t("ابحث في السجل الداخلي للبوت...", "Search internal bot log...")}
                  className="flex-1 min-w-[200px] rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs"
                />
                <span className="text-[11px] font-mono text-[#64748B]" dir="ltr">
                  {toLatinDigits(String((data.internalLogs || []).length))} events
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
        </div>
      )}

      {/* 5. Skills & Tools (Governed Skill Registry, Tool Risk Registry, Knowledge Sources, Hybrid Engine) */}
      {section === "skills_tools" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { key: "skills" as const, label: t(`المهارات المحكومة (${toLatinDigits(String(data.learnedSkills?.length || 0))})`, "Governed Skills") },
              { key: "registry" as const, label: t(`سجل الأدوات والمخاطر (${toLatinDigits(String(data.actionRegistry.length))})`, "Tool Risk Registry") },
              { key: "knowledge" as const, label: t(`مصادر المعرفة (${toLatinDigits(String(data.knowledgeSources?.length || 0))})`, "Knowledge Sources") },
              { key: "engine" as const, label: t("المحرك الهجين والنماذج", "Hybrid Engine") },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setSkillsSubTab(item.key)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  skillsSubTab === item.key ? WASIT_UI_CLASSES.pillActive : WASIT_UI_CLASSES.pillInactive
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {skillsSubTab === "engine" && (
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

          {skillsSubTab === "skills" && (
            <div className={WASIT_UI_CLASSES.card + " p-3 space-y-2"}>
              <div className="text-xs font-bold text-[#0F2933]">{t("المهارات المتعلّمة والمحكومة (Governed Skills)", "Governed Skills Registry")}</div>
              {(data.learnedSkills || []).length === 0 ? (
                <div className="text-xs text-slate-400 py-4 text-center">{t("لا توجد مهارات مقطّرة بعد.", "No distilled skills yet.")}</div>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {(data.learnedSkills || []).map((sk) => (
                    <div key={sk.id} className="border border-[#E2E8F0] rounded-lg p-2.5 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#0F2933]">{sk.nameAr} (v{toLatinDigits(String(sk.version))})</span>
                        <span className={sk.status === "ACTIVE" ? WASIT_UI_CLASSES.badgeTeal : WASIT_UI_CLASSES.badgeGold}>
                          {sk.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#64748B]">
                        {t("الاستخدام:", "Uses:")} {toLatinDigits(String(sk.usageCount))} · {t("المصدر:", "Source:")} {sk.sourceProvider} · {t("الأدوات:", "Tools:")} {sk.toolSequence.join(" → ")}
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
          )}

          {skillsSubTab === "registry" && (
            <div className={WASIT_UI_CLASSES.card + " p-3 space-y-2"}>
              <div className="text-xs font-bold text-[#0F2933] flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[#0F766E]" />
                <span>{t("سجل الأدوات والإجراءات المصنفة بالمخاطر", "Registered Tools & Risk Tiers")}</span>
              </div>
              <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                {data.actionRegistry.map((act) => (
                  <div key={act.toolName} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-mono font-bold text-[#0F2933]">{act.toolName}</div>
                      <div className="text-[11px] text-[#64748B]">{act.descriptionAr}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {act.requiresExplicitApproval && (
                        <span className={WASIT_UI_CLASSES.badgeGold}>{t("يتطلب اعتماد", "Approval")}</span>
                      )}
                      <span className={act.riskTier === "TIER_3" ? WASIT_UI_CLASSES.badgeDanger : WASIT_UI_CLASSES.badgeTeal}>
                        {act.riskTier}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {skillsSubTab === "knowledge" && (
            <div className={WASIT_UI_CLASSES.card + " p-3 space-y-2"}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-[#0F2933]">{t("مصادر المعرفة المؤسسية", "Institutional Knowledge Sources")}</div>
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
          )}
        </div>
      )}

      {/* 2. Chat & Copilot (Live Launcher + AI Chat Audit) */}
      {section === "chat" && (
        <div className="space-y-3">
          {onOpenChat && (
            <div className={WASIT_UI_CLASSES.card + " p-3.5 flex flex-wrap items-center justify-between gap-2 bg-[#F0FDFA]/50"}>
              <div>
                <div className="text-xs font-extrabold text-[#0F2933]">
                  {t("المحادثة والمساعد التنفيذي (Chat & Copilot)", "Live Chat & Copilot Workspace")}
                </div>
                <div className="text-[11px] text-[#64748B]">
                  {t("انتقل مباشرةً إلى نافذة المحادثة الفورية والأوامر الصوتية وتنفيذ المهام.", "Switch directly to the live conversational copilot and voice workspace.")}
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenChat}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white px-3 py-1.5 text-xs font-bold cursor-pointer"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>{t("فتح المحادثة المباشرة", "Open Live Chat")}</span>
              </button>
            </div>
          )}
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

