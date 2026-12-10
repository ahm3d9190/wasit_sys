import React, { useCallback, useEffect, useState } from "react";
import { RichEntityText } from "../ui/RichEntityText.tsx";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  Brain,
  Check,
  CheckCircle2,
  Clipboard,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  GitBranch,
  Lock,
  MessageCircle,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  Users,
  Wifi,
  Wrench,
  X,
} from "lucide-react";
import type {
  BotCustomPrompt,
  BotCustomPromptCategory,
  BotCustomPromptPriority,
  BotCustomPromptsContextPreview,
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
import {
  loadWhatsAppStation,
  useSharedWhatsAppState,
} from "../../lib/whatsappSharedStore.ts";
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
  customPrompts?: BotCustomPrompt[];
  customPromptsContextPreview?: BotCustomPromptsContextPreview;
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
  onOpenInInterviews,
  requestFn = apiRequest,
}: {
  onToast?: (type: "success" | "error", msg: string) => void;
  initialSection?: BotControlCenterSection;
  onOpenChat?: () => void;
  onOpenWhatsApp?: () => void;
  onOpenInInterviews?: () => void;
  requestFn?: typeof apiRequest;
}) {
  const reqFn = requestFn;
  const { t } = useI18n();
  const sharedWa = useSharedWhatsAppState();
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

  // Custom Prompts & Knowledge Base UI state
  const [cpTitle, setCpTitle] = useState("");
  const [cpContent, setCpContent] = useState("");
  const [cpCategory, setCpCategory] = useState<BotCustomPromptCategory>("general");
  const [cpPriority, setCpPriority] = useState<BotCustomPromptPriority>("normal");
  const [cpIsActive, setCpIsActive] = useState(true);
  const [cpLearnContinuously, setCpLearnContinuously] = useState(true);
  const [cpSaving, setCpSaving] = useState(false);
  const [cpError, setCpError] = useState<string | null>(null);
  const [cpSearch, setCpSearch] = useState("");
  const [cpCategoryFilter, setCpCategoryFilter] = useState<BotCustomPromptCategory | "ALL">("ALL");
  const [cpActiveOnlyFilter, setCpActiveOnlyFilter] = useState(false);
  const [cpShowContextPreview, setCpShowContextPreview] = useState(false);
  const [cpEditingId, setCpEditingId] = useState<string | null>(null);
  const [cpEditTitle, setCpEditTitle] = useState("");
  const [cpEditContent, setCpEditContent] = useState("");
  const [cpEditCategory, setCpEditCategory] = useState<BotCustomPromptCategory>("general");
  const [cpEditPriority, setCpEditPriority] = useState<BotCustomPromptPriority>("normal");
  const [cpEditIsActive, setCpEditIsActive] = useState(true);
  const [cpEditLearnContinuously, setCpEditLearnContinuously] = useState(true);
  const [cpUpdatingId, setCpUpdatingId] = useState<string | null>(null);
  const [cpConfirmDeleteId, setCpConfirmDeleteId] = useState<string | null>(null);
  const [cpDeletingId, setCpDeletingId] = useState<string | null>(null);
  const [cpImporting, setCpImporting] = useState(false);
  const cpImportInputRef = React.useRef<HTMLInputElement | null>(null);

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
      const res = await reqFn<ControlCenterPayload>("/bot/control-center");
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
  }, [reqFn]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    if (section === "whatsapp_ops") {
      void loadWhatsAppStation({ silent: true, skipDefaultChatSelection: true, requestFn: reqFn }).catch(() => {});
      if (!syncCenter && !syncLoading) {
        setSyncLoading(true);
        reqFn<SyncControlCenterSnapshot>("/bot/sync-center")
          .then((res) => {
            setSyncCenter(res);
            setSyncError(null);
          })
          .catch((e) => setSyncError(e instanceof Error ? e.message : "Sync load failed"))
          .finally(() => setSyncLoading(false));
      }
    }
    if ((section === "command_center" || section === "autonomous_ops") && !intelOverview && !intelLoading) {
      setIntelLoading(true);
      reqFn<{ awareness: UniversalAwarenessSnapshot; incidents: OperationalIncident[] }>("/bot/intelligence/overview")
        .then((res) => setIntelOverview(res))
        .catch(() => {})
        .finally(() => setIntelLoading(false));
    }
  }, [section, syncCenter, syncLoading, intelOverview, intelLoading, reqFn]);

  const handleRunWatchdog = async () => {
    setRunningSweep(true);
    try {
      const res = await reqFn<{ findingsCount: number; escalatedCount: number }>("/watchdog/run", {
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
      await reqFn("/bot/memory", {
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
      await reqFn("/bot/operating-mode", { method: "POST", body: { mode } });
      onToast?.("success", t("تم تحديث وضع التشغيل الذاتي", "Operating mode updated"));
      await loadData();
    } catch (err) {
      onToast?.("error", (err as Error)?.message || t("تعذر تغيير الوضع", "Failed to update mode"));
    }
  };

  const handleToggleMaintenance = async () => {
    try {
      const next = !data?.maintenanceMode;
      await reqFn("/bot/supervisor/maintenance", { method: "POST", body: { enabled: next } });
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
      const res = await reqFn<{ patternsUpdated: number; totalPatterns: number }>("/bot/learning/run", {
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
      await reqFn(`/bot/learning/patterns/${id}`, { method: "PATCH", body: { status } });
      await loadData();
    } catch (err) {
      onToast?.("error", (err as Error)?.message || t("تعذر تحديث النمط", "Review failed"));
    }
  };

  const handleDeletePattern = async (id: string) => {
    try {
      await reqFn(`/bot/learning/patterns/${id}`, { method: "DELETE" });
      await loadData();
    } catch (err) {
      onToast?.("error", (err as Error)?.message || t("تعذر حذف النمط", "Delete failed"));
    }
  };

  const cpCategoryLabels: Record<BotCustomPromptCategory, { ar: string; en: string }> = {
    general: { ar: "عام", en: "General" },
    customers: { ar: "العملاء", en: "Customers" },
    candidates: { ar: "المرشحون", en: "Candidates" },
    interviews: { ar: "المقابلات", en: "Interviews" },
    whatsapp: { ar: "واتساب", en: "WhatsApp" },
    operations: { ar: "العمليات", en: "Operations" },
  };

  const duplicateClientHint = React.useMemo(() => {
    const trimmedContent = cpContent.trim().toLowerCase();
    const trimmedTitle = cpTitle.trim().toLowerCase();
    if (!trimmedContent && !trimmedTitle) return null;
    const sameCategory = (data?.customPrompts || []).filter((p) => p.category === cpCategory);
    const exactMatch = sameCategory.find(
      (p) => trimmedContent.length >= 3 && p.content.trim().toLowerCase() === trimmedContent
    );
    if (exactMatch) {
      return t(
        `يوجد موجه مطابق بالفعل في نفس التصنيف: «${exactMatch.title}»`,
        `An identical prompt already exists in this category: "${exactMatch.title}"`
      );
    }
    const titleMatch = sameCategory.find(
      (p) => trimmedTitle.length >= 2 && p.title.trim().toLowerCase() === trimmedTitle
    );
    if (titleMatch) {
      return t(
        `تنبيه: يوجد موجه بنفس العنوان في نفس التصنيف («${titleMatch.title}»)`,
        `Hint: Another prompt with the same title exists in this category ("${titleMatch.title}")`
      );
    }
    return null;
  }, [cpContent, cpTitle, cpCategory, data?.customPrompts, t]);

  const handlePasteCustomPrompt = async () => {
    try {
      if (typeof navigator === "undefined" || !navigator.clipboard?.readText) {
        onToast?.("error", t("المتصفح لا يدعم القراءة المباشرة من الحافظة — الصق بالضغط داخل مربع النص (Ctrl+V)", "Direct clipboard read unavailable — please paste with Ctrl+V"));
        return;
      }
      const clipText = await navigator.clipboard.readText();
      if (!clipText.trim()) {
        onToast?.("error", t("الحافظة فارغة حالياً", "Clipboard is currently empty"));
        return;
      }
      setCpContent((prev) => (prev.trim() ? `${prev.trim()}\n${clipText.trim()}` : clipText.trim()));
      setCpError(null);
      onToast?.("success", t("تم لصق النص من الحافظة", "Pasted from clipboard"));
    } catch {
      onToast?.("error", t("يرجى السماح بالوصول للحافظة أو اللصق مباشرة بـ Ctrl+V", "Allow clipboard permission or paste directly with Ctrl+V"));
    }
  };

  const handleCreateCustomPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanContent = cpContent.trim();
    if (cleanContent.length < 3) {
      setCpError(t("يرجى إدخال نص الموجه (3 أحرف على الأقل)", "Please enter prompt content (at least 3 characters)"));
      return;
    }
    setCpError(null);
    setCpSaving(true);
    try {
      const res = await reqFn<{ prompt: BotCustomPrompt; warningAr?: string | null }>("/bot/custom-prompts", {
        method: "POST",
        body: {
          title: cpTitle.trim() || undefined,
          content: cleanContent,
          category: cpCategory,
          priority: cpPriority,
          isActive: cpIsActive,
          learnContinuously: cpLearnContinuously,
        },
      });
      setCpTitle("");
      setCpContent("");
      onToast?.(
        "success",
        res.warningAr
          ? `${t("تم الحفظ في قاعدة المعرفة", "Saved to Knowledge Base")} — ${res.warningAr}`
          : t("تم حفظ الموجه في قاعدة المعرفة بنجاح", "Custom prompt saved to Knowledge Base")
      );
      await loadData();
    } catch (err) {
      const msg = (err as Error)?.message || t("تعذر حفظ الموجه المخصص", "Failed to save custom prompt");
      setCpError(msg);
      onToast?.("error", msg);
    } finally {
      setCpSaving(false);
    }
  };

  const handleToggleCustomPromptField = async (
    prompt: BotCustomPrompt,
    field: "isActive" | "learnContinuously"
  ) => {
    setCpUpdatingId(prompt.id);
    try {
      await reqFn(`/bot/custom-prompts/${prompt.id}`, {
        method: "PATCH",
        body: { [field]: !prompt[field] },
      });
      onToast?.(
        "success",
        field === "isActive"
          ? !prompt.isActive
            ? t("تم تفعيل الموجه في سياق المساعد", "Prompt activated in assistant context")
            : t("تم إيقاف الموجه مؤقتاً", "Prompt paused")
          : !prompt.learnContinuously
            ? t("تم تفعيل التعلم المستمر للموجه", "Continuous learning enabled")
            : t("تم إيقاف التعلم المستمر للموجه", "Continuous learning paused")
      );
      await loadData();
    } catch (err) {
      onToast?.("error", (err as Error)?.message || t("تعذر تحديث الموجه", "Failed to update prompt"));
    } finally {
      setCpUpdatingId(null);
    }
  };

  const startEditingCustomPrompt = (p: BotCustomPrompt) => {
    setCpEditingId(p.id);
    setCpEditTitle(p.title);
    setCpEditContent(p.content);
    setCpEditCategory(p.category);
    setCpEditPriority(p.priority);
    setCpEditIsActive(p.isActive);
    setCpEditLearnContinuously(p.learnContinuously);
  };

  const handleSaveEditedCustomPrompt = async (id: string) => {
    if (cpEditContent.trim().length < 3 || !cpEditTitle.trim()) {
      onToast?.("error", t("العنوان والمحتوى مطلوبان للتعديل", "Title and content are required"));
      return;
    }
    setCpUpdatingId(id);
    try {
      await reqFn(`/bot/custom-prompts/${id}`, {
        method: "PATCH",
        body: {
          title: cpEditTitle.trim(),
          content: cpEditContent.trim(),
          category: cpEditCategory,
          priority: cpEditPriority,
          isActive: cpEditIsActive,
          learnContinuously: cpEditLearnContinuously,
        },
      });
      setCpEditingId(null);
      onToast?.("success", t("تم تحديث الموجه المخصص", "Custom prompt updated"));
      await loadData();
    } catch (err) {
      onToast?.("error", (err as Error)?.message || t("تعذر حفظ التعديلات", "Failed to save edits"));
    } finally {
      setCpUpdatingId(null);
    }
  };

  const handleDeleteCustomPrompt = async (id: string) => {
    setCpDeletingId(id);
    try {
      await reqFn(`/bot/custom-prompts/${id}`, { method: "DELETE" });
      setCpConfirmDeleteId(null);
      onToast?.("success", t("تم حذف الموجه المخصص", "Custom prompt deleted"));
      await loadData();
    } catch (err) {
      onToast?.("error", (err as Error)?.message || t("تعذر حذف الموجه", "Failed to delete prompt"));
    } finally {
      setCpDeletingId(null);
    }
  };

  const handleExportCustomPromptsJson = () => {
    const prompts = data?.customPrompts || [];
    if (prompts.length === 0) {
      onToast?.("error", t("لا توجد موجهات مخصصة للتصدير", "No custom prompts to export"));
      return;
    }
    const payload = {
      exportedAt: new Date().toISOString(),
      source: "WASIT Custom Prompts & Knowledge Base",
      prompts: prompts.map((p) => ({
        title: p.title,
        content: p.content,
        category: p.category,
        priority: p.priority,
        isActive: p.isActive,
        learnContinuously: p.learnContinuously,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `wasit-custom-prompts-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportCustomPromptsFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setCpImporting(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const rawList = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === "object" && Array.isArray((parsed as { prompts?: unknown[] }).prompts)
          ? (parsed as { prompts: unknown[] }).prompts
          : null;
      if (!rawList || rawList.length === 0) {
        onToast?.("error", t("ملف JSON لا يحتوي على مصفوفة موجهات صالحة", "JSON file does not contain a valid prompts array"));
        return;
      }
      const res = await reqFn<{ importedCount: number; skippedCount: number }>("/bot/custom-prompts/import", {
        method: "POST",
        body: { prompts: rawList.slice(0, 50) },
      });
      onToast?.(
        "success",
        toLatinDigits(
          t(
            `تم استيراد ${res.importedCount} موجه(ات) وتخطي ${res.skippedCount}`,
            `Imported ${res.importedCount} prompt(s), skipped ${res.skippedCount}`
          )
        )
      );
      await loadData();
    } catch (err) {
      onToast?.("error", (err as Error)?.message || t("فشل استيراد ملف JSON", "JSON import failed"));
    } finally {
      setCpImporting(false);
    }
  };

  const handleWorkflowAction = async (id: string, action: "retry" | "cancel" | "approve") => {
    try {
      await reqFn(`/bot/workflows/${id}/${action}`, { method: "POST" });
      onToast?.("success", t("تم تحديث حالة التدفق", "Workflow updated"));
      await loadData();
    } catch (err) {
      onToast?.("error", (err as Error)?.message || t("تعذر تنفيذ إجراء التدفق", "Workflow action failed"));
    }
  };

  const handleChangePilotMode = async (mode: BotPilotMode) => {
    setPilotModeBusy(true);
    try {
      await reqFn("/bot/pilot-mode", { method: "POST", body: { mode } });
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
      await reqFn("/office/system-freeze", {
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
            { key: "memory_learning" as const, label: t(`4. الذاكرة والتعلم (${toLatinDigits(String((data.learnedPatterns?.length || 0) + (data.customPrompts?.length || 0)))})`, `4. Memory & Learning (${toLatinDigits(String((data.learnedPatterns?.length || 0) + (data.customPrompts?.length || 0)))})`), icon: Brain },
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
                  await reqFn("/bot/intelligence/run", { method: "POST" });
                  const next = await reqFn<{ awareness: UniversalAwarenessSnapshot; incidents: OperationalIncident[] }>("/bot/intelligence/overview");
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
                                  await reqFn(`/bot/intelligence/incidents/${inc.id}/approve`, { method: "POST" });
                                  const next = await reqFn<{ awareness: UniversalAwarenessSnapshot; incidents: OperationalIncident[] }>("/bot/intelligence/overview");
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
                                await reqFn(`/bot/intelligence/incidents/${inc.id}/dismiss`, { method: "POST" });
                                const next = await reqFn<{ awareness: UniversalAwarenessSnapshot; incidents: OperationalIncident[] }>("/bot/intelligence/overview");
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
                    {toLatinDigits(
                      String(
                        sharedWa.hasLoadedOnce
                          ? sharedWa.station.accounts.filter((a) => a.status === "CONNECTED").length
                          : data.digest.whatsapp.connectedAccountsCount
                      )
                    )}
                    /
                    {toLatinDigits(
                      String(
                        sharedWa.hasLoadedOnce
                          ? sharedWa.station.accounts.length
                          : data.digest.whatsapp.totalAccountsCount
                      )
                    )}
                  </strong>
                </span>
                <span>
                  {t("محادثات بانتظار الرد:", "Unread Threads:")}{" "}
                  <strong className="text-amber-700">
                    {toLatinDigits(
                      String(
                        sharedWa.hasLoadedOnce
                          ? sharedWa.station.chats.filter((c) => !c.meta?.isDeleted && (c.unreadCount || 0) > 0).length
                          : data.digest.whatsapp.unreadThreadsCount
                      )
                    )}
                  </strong>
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
            <div className="flex flex-wrap items-center gap-2">
              {onOpenWhatsApp && (
                <button
                  type="button"
                  onClick={onOpenWhatsApp}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white px-3 py-1.5 text-xs font-bold whitespace-nowrap cursor-pointer"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>{t("فتح لوحة واتساب المباشرة", "Open Live WhatsApp")}</span>
                </button>
              )}
              {onOpenInInterviews && (
                <button
                  type="button"
                  onClick={onOpenInInterviews}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F766E]/30 bg-white hover:bg-teal-50 text-[#0F766E] px-3 py-1.5 text-xs font-bold whitespace-nowrap cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{t("فتح في قسم المقابلات", "Open in Interviews")}</span>
                </button>
              )}
            </div>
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
                    await reqFn("/bot/events/connectivity", { method: "POST", body: { online: !syncCenter?.syncState.online } });
                    setSyncCenter(await reqFn<SyncControlCenterSnapshot>("/bot/sync-center"));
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
                    await reqFn("/bot/events/sync", { method: "POST" });
                    setSyncCenter(await reqFn<SyncControlCenterSnapshot>("/bot/sync-center"));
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
                    await reqFn("/bot/events/reconcile", { method: "POST" });
                    setSyncCenter(await reqFn<SyncControlCenterSnapshot>("/bot/sync-center"));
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
          {/* Custom Prompts & Knowledge Base */}
          <div className={WASIT_UI_CLASSES.card + " p-4 space-y-3 border-teal-200/80"}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-0.5">
                <div className="text-xs font-extrabold text-[#0F2933] flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4 text-[#0F766E]" />
                  <span>{t("الموجهات المخصصة وقاعدة المعرفة", "Custom Prompts & Knowledge Base")}</span>
                  <span className={WASIT_UI_CLASSES.badgeTeal + " tabular-nums"} dir="ltr">
                    {toLatinDigits(String((data.customPrompts || []).filter((p) => p.isActive).length))}/
                    {toLatinDigits(String((data.customPrompts || []).length))}
                  </span>
                </div>
                <p className="text-[11px] text-[#64748B]">
                  {t(
                    "أدخل أو الصق توجيهاً واحداً أو عدة موجهات لتُحفظ في قاعدة البيانات ويقرأها المساعد الذكي ويتعلم منها باستمرار.",
                    "Enter or paste one or more prompts persisted in PostgreSQL for continuous assistant context and self-learning."
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {data.customPromptsContextPreview && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                      data.customPromptsContextPreview.truncated
                        ? "bg-amber-50 text-amber-800 border border-amber-200"
                        : "bg-slate-100 text-slate-700"
                    }`}
                    dir="ltr"
                  >
                    {t("سياق:", "Ctx:")} {toLatinDigits(String(data.customPromptsContextPreview.charCount))}/
                    {toLatinDigits(String(data.customPromptsContextPreview.maxChars))}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setCpShowContextPreview((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-[#0F2933] hover:bg-slate-50 cursor-pointer"
                >
                  {cpShowContextPreview ? <EyeOff className="w-3.5 h-3.5 text-[#0F766E]" /> : <Eye className="w-3.5 h-3.5 text-[#0F766E]" />}
                  <span>{t("معاينة السياق", "Context Preview")}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportCustomPromptsJson}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-[#0F2933] hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#0F766E]" />
                  <span>{t("تصدير JSON", "Export")}</span>
                </button>
                <button
                  type="button"
                  disabled={cpImporting}
                  onClick={() => cpImportInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-[#0F2933] hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-[#0F766E]" />
                  <span>{cpImporting ? t("جارٍ الاستيراد...", "Importing...") : t("استيراد JSON", "Import")}</span>
                </button>
                <input
                  ref={cpImportInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={handleImportCustomPromptsFile}
                />
              </div>
            </div>

            {cpShowContextPreview && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-[#0F2933]">
                  <span>
                    {t(
                      "الموجهات الفعّالة المحقونة في سياق المساعد الآن:",
                      "Active prompts currently injected into assistant context:"
                    )}
                  </span>
                  {data.customPromptsContextPreview?.truncated && (
                    <span className="text-amber-700 font-semibold">
                      {t("تم الاقتصار على أعلى الموجهات أولوية ضمن حد السياق الآمن.", "Bounded to highest-priority active prompts within context limit.")}
                    </span>
                  )}
                </div>
                {data.customPromptsContextPreview?.promptBlock ? (
                  <pre className="whitespace-pre-wrap break-words text-[11px] leading-relaxed text-slate-700 bg-white rounded-lg border border-slate-200 p-2.5 max-h-48 overflow-y-auto font-sans">
                    {toLatinDigits(data.customPromptsContextPreview.promptBlock)}
                  </pre>
                ) : (
                  <div className="text-[11px] text-slate-500">
                    {t("لا توجد موجهات نشطة حالياً في السياق.", "No active prompts are currently included in context.")}
                  </div>
                )}
              </div>
            )}

            {/* Prompt Composer Form */}
            <form onSubmit={handleCreateCustomPrompt} className="rounded-xl border border-[#E2E8F0] bg-slate-50/70 p-3 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  value={cpTitle}
                  onChange={(e) => setCpTitle(e.target.value)}
                  maxLength={140}
                  placeholder={t("عنوان الموجه (اختياري — يُستخرج تلقائياً إن تُرك فارغاً)", "Prompt title (optional — auto-derived if empty)")}
                  className="sm:col-span-6 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs focus:outline-none focus:border-[#0F766E]"
                />
                <select
                  value={cpCategory}
                  onChange={(e) => setCpCategory(e.target.value as BotCustomPromptCategory)}
                  className="sm:col-span-3 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0F2933] focus:outline-none focus:border-[#0F766E]"
                >
                  {(Object.keys(cpCategoryLabels) as BotCustomPromptCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {t(cpCategoryLabels[cat].ar, cpCategoryLabels[cat].en)}
                    </option>
                  ))}
                </select>
                <select
                  value={cpPriority}
                  onChange={(e) => setCpPriority(e.target.value as BotCustomPromptPriority)}
                  className="sm:col-span-3 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0F2933] focus:outline-none focus:border-[#0F766E]"
                >
                  <option value="normal">{t("أولوية عادية", "Normal Priority")}</option>
                  <option value="high">{t("أولوية عالية", "High Priority")}</option>
                </select>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-bold text-[#0F2933]">
                    {t("نص الموجه أو التعليمات المخصصة", "Prompt / Knowledge Instructions")}
                  </label>
                  <button
                    type="button"
                    onClick={() => void handlePasteCustomPrompt()}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-[#0F766E] hover:bg-teal-50 cursor-pointer"
                  >
                    <Clipboard className="w-3 h-3" />
                    <span>{t("لصق من الحافظة", "Paste from Clipboard")}</span>
                  </button>
                </div>
                <textarea
                  rows={4}
                  value={cpContent}
                  maxLength={3000}
                  onChange={(e) => {
                    setCpContent(e.target.value);
                    if (cpError) setCpError(null);
                  }}
                  placeholder={t(
                    "اكتب أو الصق هنا التوجيهات التشغيلية، قواعد الرد على العملاء، مصطلحات المكتب (مثل: عندما أقول ملف متعثر أقصد متأخر الفحص)، أو إرشادات المقابلات وواتساب...",
                    "Write or paste office guidelines, client reply standards, internal terminology, or operational instructions..."
                  )}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed focus:outline-none focus:border-[#0F766E]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-[#0F2933]">
                      <input
                        type="checkbox"
                        checked={cpIsActive}
                        onChange={(e) => setCpIsActive(e.target.checked)}
                        className="rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
                      />
                      <span>{t("مفعّل في السياق", "Active in Context")}</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-[#0F2933]">
                      <input
                        type="checkbox"
                        checked={cpLearnContinuously}
                        onChange={(e) => setCpLearnContinuously(e.target.checked)}
                        className="rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
                      />
                      <span>{t("تعلّم مستمر من هذا الموجه", "Learn Continuously")}</span>
                    </label>
                  </div>
                  <span className="tabular-nums font-mono" dir="ltr">
                    {toLatinDigits(String(cpContent.length))}/{toLatinDigits("3000")}
                  </span>
                </div>
              </div>

              {cpError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700">
                  {cpError}
                </div>
              )}
              {duplicateClientHint && !cpError && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-800 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{duplicateClientHint}</span>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={cpSaving || cpContent.trim().length < 3}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-50 text-white px-3.5 py-1.5 text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{cpSaving ? t("جارٍ الحفظ...", "Saving...") : t("حفظ في قاعدة المعرفة", "Save to Knowledge Base")}</span>
                </button>
              </div>
            </form>

            {/* Filter & Search Bar */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 start-2.5" />
                <input
                  type="text"
                  value={cpSearch}
                  onChange={(e) => setCpSearch(e.target.value)}
                  placeholder={t("ابحث في الموجهات المخصصة...", "Search custom prompts...")}
                  className="w-full rounded-lg border border-slate-200 bg-white ps-8 pe-3 py-1.5 text-xs focus:outline-none focus:border-[#0F766E]"
                />
              </div>
              <select
                value={cpCategoryFilter}
                onChange={(e) => setCpCategoryFilter(e.target.value as BotCustomPromptCategory | "ALL")}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0F2933]"
              >
                <option value="ALL">{t("كل التصنيفات", "All Categories")}</option>
                {(Object.keys(cpCategoryLabels) as BotCustomPromptCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {t(cpCategoryLabels[cat].ar, cpCategoryLabels[cat].en)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setCpActiveOnlyFilter((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer border ${
                  cpActiveOnlyFilter
                    ? "bg-[#0F766E] text-white border-[#0F766E]"
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                }`}
              >
                {t("المفعّلة فقط", "Active Only")}
              </button>
            </div>

            {/* Saved Custom Prompts List */}
            <div className="space-y-2 max-h-96 overflow-y-auto">
              {(() => {
                const q = cpSearch.trim().toLowerCase();
                const filteredPrompts = (data.customPrompts || []).filter((p) => {
                  if (cpCategoryFilter !== "ALL" && p.category !== cpCategoryFilter) return false;
                  if (cpActiveOnlyFilter && !p.isActive) return false;
                  if (q && !`${p.title} ${p.content} ${p.category}`.toLowerCase().includes(q)) return false;
                  return true;
                });

                if (filteredPrompts.length === 0) {
                  return (
                    <div className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                      {(data.customPrompts || []).length === 0
                        ? t("لم تُضف موجهات مخصصة بعد — استخدم النموذج أعلاه لإضافة أول موجه.", "No custom prompts saved yet — use the form above to add one.")
                        : t("لا توجد موجهات مطابقة للبحث أو التصفية.", "No custom prompts match the current filter.")}
                    </div>
                  );
                }

                return filteredPrompts.map((p) => {
                  const isEditing = cpEditingId === p.id;
                  const isBusy = cpUpdatingId === p.id || cpDeletingId === p.id;
                  return (
                    <div
                      key={p.id}
                      className={`rounded-xl border p-3 text-xs space-y-2 transition-colors ${
                        p.isActive ? "border-[#E2E8F0] bg-white" : "border-slate-200 bg-slate-50/70 opacity-80"
                      }`}
                    >
                      {isEditing ? (
                        <div className="space-y-2">
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                            <input
                              type="text"
                              value={cpEditTitle}
                              maxLength={140}
                              onChange={(e) => setCpEditTitle(e.target.value)}
                              className="sm:col-span-6 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold"
                            />
                            <select
                              value={cpEditCategory}
                              onChange={(e) => setCpEditCategory(e.target.value as BotCustomPromptCategory)}
                              className="sm:col-span-3 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                            >
                              {(Object.keys(cpCategoryLabels) as BotCustomPromptCategory[]).map((cat) => (
                                <option key={cat} value={cat}>
                                  {t(cpCategoryLabels[cat].ar, cpCategoryLabels[cat].en)}
                                </option>
                              ))}
                            </select>
                            <select
                              value={cpEditPriority}
                              onChange={(e) => setCpEditPriority(e.target.value as BotCustomPromptPriority)}
                              className="sm:col-span-3 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                            >
                              <option value="normal">{t("أولوية عادية", "Normal")}</option>
                              <option value="high">{t("أولوية عالية", "High")}</option>
                            </select>
                          </div>
                          <textarea
                            rows={3}
                            maxLength={3000}
                            value={cpEditContent}
                            onChange={(e) => setCpEditContent(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs leading-relaxed"
                          />
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-3 text-[11px]">
                              <label className="inline-flex items-center gap-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={cpEditIsActive}
                                  onChange={(e) => setCpEditIsActive(e.target.checked)}
                                />
                                <span>{t("مفعّل", "Active")}</span>
                              </label>
                              <label className="inline-flex items-center gap-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={cpEditLearnContinuously}
                                  onChange={(e) => setCpEditLearnContinuously(e.target.checked)}
                                />
                                <span>{t("تعلّم مستمر", "Learn Continuously")}</span>
                              </label>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleSaveEditedCustomPrompt(p.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#0F766E] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#0D655E] cursor-pointer"
                              >
                                <Check className="w-3 h-3" />
                                <span>{t("حفظ", "Save")}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setCpEditingId(null)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                                <span>{t("إلغاء", "Cancel")}</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              <span className="font-bold text-[#0F2933] truncate max-w-[260px]">
                                {toLatinDigits(p.title)}
                              </span>
                              <span className={WASIT_UI_CLASSES.badgeTeal}>
                                {t(cpCategoryLabels[p.category]?.ar || p.category, cpCategoryLabels[p.category]?.en || p.category)}
                              </span>
                              {p.priority === "high" && (
                                <span className={WASIT_UI_CLASSES.badgeGold}>
                                  {t("أولوية عالية", "High Priority")}
                                </span>
                              )}
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  p.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-200 text-slate-600"
                                }`}
                              >
                                {p.isActive ? t("مفعّل", "Active") : t("متوقف", "Inactive")}
                              </span>
                              {p.learnContinuously && (
                                <span className="rounded-full bg-teal-50 text-[#0F766E] px-2 py-0.5 text-[10px] font-semibold">
                                  {t("تعلّم مستمر", "Continuous Learning")}
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleToggleCustomPromptField(p, "isActive")}
                                title={p.isActive ? t("إيقاف الموجه", "Deactivate") : t("تفعيل الموجه", "Activate")}
                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer border ${
                                  p.isActive
                                    ? "border-slate-200 text-slate-700 hover:bg-slate-100"
                                    : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                }`}
                              >
                                {p.isActive ? t("تعطيل", "Pause") : t("تفعيل", "Enable")}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleToggleCustomPromptField(p, "learnContinuously")}
                                title={t("تبديل التعلم المستمر", "Toggle continuous learning")}
                                className="px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer border border-slate-200 text-[#0F766E] hover:bg-teal-50"
                              >
                                {p.learnContinuously ? t("إيقاف التعلم", "Unlearn") : t("تفعيل التعلم", "Learn")}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => startEditingCustomPrompt(p)}
                                title={t("تعديل", "Edit")}
                                className="p-1 rounded hover:bg-slate-100 text-slate-700 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              {cpConfirmDeleteId === p.id ? (
                                <span className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleDeleteCustomPrompt(p.id)}
                                    className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                                  >
                                    {t("تأكيد", "Confirm")}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setCpConfirmDeleteId(null)}
                                    className="px-1.5 py-0.5 rounded border border-slate-200 text-[10px] text-slate-600 cursor-pointer"
                                  >
                                    {t("إلغاء", "Cancel")}
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setCpConfirmDeleteId(p.id)}
                                  title={t("حذف", "Delete")}
                                  className="p-1 rounded hover:bg-rose-50 text-rose-600 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="whitespace-pre-wrap break-words text-[11px] leading-relaxed text-slate-700 bg-slate-50/70 rounded-lg border border-slate-100 p-2">
                            {toLatinDigits(p.content)}
                          </div>

                          <div className="flex items-center justify-between text-[10px] text-slate-400">
                            <span dir="ltr" className="font-mono">
                              {t("آخر تحديث:", "Updated:")} {toLatinDigits(p.updatedAt.slice(0, 16).replace("T", " "))}
                            </span>
                            <span dir="ltr" className="font-mono">
                              {toLatinDigits(String(p.content.length))} {t("حرف", "chars")}
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                  );
                });
              })()}
            </div>
          </div>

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
                              await reqFn(`/bot/synonyms/${syn.id}`, {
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
                    await reqFn("/bot/tasks", {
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
                            await reqFn(`/bot/tasks/${tk.id}/complete`, {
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
                          await reqFn(`/bot/intelligence/incidents/${inc.id}/approve`, { method: "POST" });
                          const next = await reqFn<{ awareness: UniversalAwarenessSnapshot; incidents: OperationalIncident[] }>("/bot/intelligence/overview");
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
                          await reqFn(`/bot/intelligence/incidents/${inc.id}/dismiss`, { method: "POST" });
                          const next = await reqFn<{ awareness: UniversalAwarenessSnapshot; incidents: OperationalIncident[] }>("/bot/intelligence/overview");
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
                        const res = await reqFn<{ ok: boolean; messageAr: string }>("/ai/engine-config/test", {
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
                    await reqFn("/ai/engine-config", {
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
                              await reqFn(`/bot/skills/${sk.id}`, { method: "PATCH", body: { action: "APPROVE" } });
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
                              await reqFn(`/bot/skills/${sk.id}`, { method: "PATCH", body: { action: "SUSPEND" } });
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
                              await reqFn(`/bot/skills/${sk.id}`, { method: "PATCH", body: { action: "ROLLBACK" } });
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
                    await reqFn("/bot/knowledge/sync", { method: "POST" });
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
                    const res = await reqFn<{ messages: Array<{ id: string; role: string; content: string; createdAt: string }> }>(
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
                          const res = await reqFn<{ messages: Array<{ id: string; role: string; content: string; createdAt: string }> }>(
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

