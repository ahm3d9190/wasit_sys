import React, { useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  BookOpen,
  Brain,
  CheckCircle2,
  Cpu,
  Edit3,
  Eye,
  EyeOff,
  GitBranch,
  KeyRound,
  Loader2,
  MessageCircle,
  Plus,
  RefreshCw,
  Save,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wifi,
  Wrench,
  X,
  Zap,
  AlertTriangle,
} from "lucide-react";
import { BotControlCenterPanel, type BotControlCenterSection } from "./BotControlCenterPanel.tsx";
import type {
  AiCustomKbEntry,
  AiKbCategory,
  AiModelTier,
  AiOperationMode,
  AiSettingsPublic,
  AiUsageSummary,
} from "../../shared/aiTypes.ts";
import { ApiError, apiRequest } from "../../lib/api.ts";
import { useI18n } from "../../i18n.tsx";

interface AiSettingsModalProps {
  open: boolean;
  onClose: () => void;
  onSettingsUpdated?: (usage?: AiUsageSummary) => void;
  onToast: (tone: "success" | "error" | "info", message: string) => void;
  requestFn?: typeof apiRequest;
  canManageProviderSettings?: boolean;
  canManageControlCenter?: boolean;
  modelTier?: AiModelTier;
  onModelTierChange?: (tier: AiModelTier) => void;
  engineMode?: "OFFLINE_LOCAL" | "CUSTOM_MULTI_MODEL";
  onEngineModeChange?: (mode: "OFFLINE_LOCAL" | "CUSTOM_MULTI_MODEL") => void;
  isOffline?: boolean;
  workspaceSection?: BotControlCenterSection;
  onSelectWorkspaceSection?: (section: BotControlCenterSection) => void;
}

const SETTINGS_MODEL_TIER_OPTIONS: Array<{
  id: AiModelTier;
  modelCode: string;
  labelAr: string;
  labelEn: string;
  hintAr: string;
  hintEn: string;
}> = [
  {
    id: "fast",
    modelCode: "gemini-3.1-flash-lite",
    labelAr: "سريع",
    labelEn: "Fast",
    hintAr: "استعلامات فورية (Flash-Lite)",
    hintEn: "Ultra-fast lookups (Flash-Lite)",
  },
  {
    id: "general",
    modelCode: "gemini-4-hydrogen",
    labelAr: "عام",
    labelEn: "General",
    hintAr: "متوازن للعمليات اليومية (Hydrogen)",
    hintEn: "Balanced daily ops (Hydrogen)",
  },
  {
    id: "complex",
    modelCode: "gemini-4-hydrogen",
    labelAr: "معقّد",
    labelEn: "Complex",
    hintAr: "تحليل تفاعلي مركّب (Hydrogen Medium)",
    hintEn: "Complex multi-step analysis (Hydrogen Medium)",
  },
  {
    id: "deep",
    modelCode: "gemini-4-hydrogen",
    labelAr: "عميق",
    labelEn: "Deep",
    hintAr: "استدلال وتدقيق عميق (Hydrogen High)",
    hintEn: "Deep reasoning & audit (Hydrogen High)",
  },
];

const MODE_OPTIONS: Array<{
  value: AiOperationMode;
  labelAr: string;
  labelEn: string;
  descAr: string;
  descEn: string;
  defaultModel: string;
}> = [
  {
    value: "hybrid",
    labelAr: "الوضع الهجين (سحابي + محلي تلقائي) — موصى به",
    labelEn: "Hybrid (Cloud + Automatic Local Fallback) — Recommended",
    descAr: "يستخدم النموذج السحابي عند توفر الاتصال والمفتاح، ويتحوّل تلقائياً وبصمت إلى قاعدة المعرفة المحلية عند انقطاع الإنترنت.",
    descEn: "Uses cloud AI when available and seamlessly falls back to the built-in local knowledge engine offline.",
    defaultModel: "gemini-4-hydrogen",
  },
  {
    value: "gemini",
    labelAr: "Google Gemini (سحابي)",
    labelEn: "Google Gemini (Cloud)",
    descAr: "اتصال مباشر بنماذج Google Gemini مع دعم الأدوات التشغيلية والعودة التلقائية للمحلي عند الطوارئ.",
    descEn: "Direct Google Gemini connection with operational tool calling and automatic emergency local fallback.",
    defaultModel: "gemini-2.5-flash",
  },
  {
    value: "openai",
    labelAr: "OpenAI / متوافق مع OpenAI (GLM / مخصص)",
    labelEn: "OpenAI / OpenAI-Compatible (GLM / Custom)",
    descAr: "ربط مباشر عبر مفتاح API المشفّر ورابط نقطة النهاية المخصص (مثل Z.ai / GLM / OpenAI).",
    descEn: "Direct integration via server-encrypted API key and optional custom Base URL.",
    defaultModel: "glm-5.3-flash",
  },
  {
    value: "openrouter",
    labelAr: "OpenRouter (نماذج متعددة)",
    labelEn: "OpenRouter (Multi-Model Gateway)",
    descAr: "يدعم أي نموذج متاح على منصة OpenRouter عبر معرف النموذج المخصص.",
    descEn: "Supports any model available on OpenRouter via custom model ID.",
    defaultModel: "google/gemini-2.5-flash",
  },
  {
    value: "local_only",
    labelAr: "وضع المعرفة المحلي فقط (بدون إنترنت / بدون API)",
    labelEn: "Local Knowledge Only (Offline / Zero API Key)",
    descAr: "يعمل بالكامل على الخادم المحلي عبر قاعدة المعرفة (60+ سؤالاً) ومحرك الاستعلام المقيّد بالصلاحيات دون أي اتصال خارجي.",
    descEn: "Runs 100% locally via the 60+ Q&A Knowledge Base and permission-bound live query engine with zero outbound API calls.",
    defaultModel: "wasit-local-engine",
  },
];

const MODEL_PRESETS: Record<AiOperationMode, string[]> = {
  hybrid: ["gemini-4-hydrogen", "gemini-2.5-flash", "gemini-2.5-pro", "gemini-3.1-flash-lite"],
  gemini: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-4-hydrogen", "gemini-3.1-flash-lite"],
  openai: ["glm-5.3-flash", "gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"],
  openrouter: ["google/gemini-2.5-flash", "openai/gpt-4o-mini", "anthropic/claude-3.5-sonnet"],
  local_only: ["wasit-local-engine"],
};

const KB_SCOPE_PRESETS: Array<{
  id: string;
  labelAr: string;
  labelEn: string;
  category: AiKbCategory;
  publicGeneral: boolean;
  permissions: string[];
}> = [
  {
    id: "public",
    labelAr: "عام — متاح لجميع موظفي المكتب",
    labelEn: "General — Available to all office staff",
    category: "general",
    publicGeneral: true,
    permissions: [],
  },
  {
    id: "candidates",
    labelAr: "المرشحون والسير الذاتية (candidates:view / manage)",
    labelEn: "Candidates & CVs (candidates:view / manage)",
    category: "candidates",
    publicGeneral: false,
    permissions: ["candidates:view", "candidates:manage"],
  },
  {
    id: "procedures",
    labelAr: "الإجراءات الخارجية والتأشيرات (external:procedures:view)",
    labelEn: "External Procedures & Visas (external:procedures:view)",
    category: "procedures",
    publicGeneral: false,
    permissions: ["external:procedures:view", "external:procedures:manage", "external:view"],
  },
  {
    id: "handover",
    labelAr: "بوابة التسليم الرسمي (external:handover:complete)",
    labelEn: "Official Handover Gate (external:handover:complete)",
    category: "handover",
    publicGeneral: false,
    permissions: ["external:handover:complete", "external:procedures:manage"],
  },
  {
    id: "requests",
    labelAr: "طلبات الاستقدام والكميات (requests:view / manage)",
    labelEn: "Recruitment Requests (requests:view / manage)",
    category: "requests",
    publicGeneral: false,
    permissions: ["requests:view", "requests:manage"],
  },
  {
    id: "clients",
    labelAr: "العملاء وسجل التواصل (customers:view / manage)",
    labelEn: "Clients & Interactions (customers:view / manage)",
    category: "clients",
    publicGeneral: false,
    permissions: ["customers:view", "customers:manage"],
  },
  {
    id: "interviews",
    labelAr: "مقابلات واتساب (interviews:view / schedule)",
    labelEn: "WhatsApp Interviews (interviews:view / schedule)",
    category: "interviews",
    publicGeneral: false,
    permissions: ["interviews:view", "interviews:schedule"],
  },
  {
    id: "finance",
    labelAr: "الحسابات والفواتير والأرباح — حساس مالياً (finance:view)",
    labelEn: "Finance, Invoices & Profits — Sensitive (finance:view)",
    category: "finance",
    publicGeneral: false,
    permissions: ["finance:view", "reports:view"],
  },
  {
    id: "reports",
    labelAr: "التقارير الرسمية وورق المكتب (reports:view / letterhead)",
    labelEn: "Official Reports & Letterhead (reports:view)",
    category: "reports",
    publicGeneral: false,
    permissions: ["reports:view", "reports:letterhead:manage"],
  },
  {
    id: "governance",
    labelAr: "الإدارة والحوكمة وسجل التدقيق (office:manage / audit:view)",
    labelEn: "Management, RBAC & Audit Logs (office:manage)",
    category: "governance",
    publicGeneral: false,
    permissions: ["office:manage", "audit:view"],
  },
];

export function AiSettingsModal({
  open,
  onClose,
  onSettingsUpdated,
  onToast,
  requestFn = apiRequest,
  canManageProviderSettings = true,
  canManageControlCenter = true,
  modelTier = "general",
  onModelTierChange,
  engineMode = "CUSTOM_MULTI_MODEL",
  onEngineModeChange,
  isOffline = false,
  workspaceSection = "chat",
  onSelectWorkspaceSection,
}: AiSettingsModalProps) {
  const reqFn = requestFn;
  const { lang, t } = useI18n();
  const [activeTab, setActiveTab] = useState<
    "workspace_modes" | "provider" | "instructions" | "kb" | "control_center"
  >("workspace_modes");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const onCloseRef = React.useRef(onClose);
  const onToastRef = React.useRef(onToast);
  const tRef = React.useRef(t);
  onCloseRef.current = onClose;
  onToastRef.current = onToast;
  tRef.current = t;
  const loadSeqRef = React.useRef(0);
  const saveSeqRef = React.useRef(0);

  // Settings form state
  const [settings, setSettings] = useState<(AiSettingsPublic & {
    customInstructions?: string;
    responseTone?: "formal" | "balanced" | "concise";
    responseVerbosity?: "short" | "medium" | "detailed";
    languagePreference?: "auto" | "ar" | "en";
  }) | null>(null);
  const [operationMode, setOperationMode] = useState<AiOperationMode>("hybrid");
  const [activeModel, setActiveModel] = useState("gemini-4-hydrogen");
  const [customBaseUrl, setCustomBaseUrl] = useState("");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [clearSavedKey, setClearSavedKey] = useState(false);
  const [dailyLimit, setDailyLimit] = useState(50);
  const [customKbEnabled, setCustomKbEnabled] = useState(true);
  const [customInstructions, setCustomInstructions] = useState("");
  const [responseTone, setResponseTone] = useState<"formal" | "balanced" | "concise">("balanced");
  const [responseVerbosity, setResponseVerbosity] = useState<"short" | "medium" | "detailed">("medium");
  const [languagePreference, setLanguagePreference] = useState<"auto" | "ar" | "en">("auto");
  const [builtinKbCount, setBuiltinKbCount] = useState(60);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    messageAr: string;
    messageEn: string;
    latencyMs: number;
  } | null>(null);

  // Custom KB CRUD state
  const [kbEntries, setKbEntries] = useState<AiCustomKbEntry[]>([]);
  const [editingKbId, setEditingKbId] = useState<string | null>(null);
  const [kbScopeId, setKbScopeId] = useState("public");
  const [kbQuestionAr, setKbQuestionAr] = useState("");
  const [kbQuestionEn, setKbQuestionEn] = useState("");
  const [kbAnswerAr, setKbAnswerAr] = useState("");
  const [kbAnswerEn, setKbAnswerEn] = useState("");
  const [kbKeywords, setKbKeywords] = useState("");
  const [savingKb, setSavingKb] = useState(false);

  const loadAll = useCallback(async () => {
    const reqSeq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const [settingsRes, kbRes] = await Promise.all([
        reqFn<{
          settings: AiSettingsPublic & {
            customInstructions?: string;
            responseTone?: "formal" | "balanced" | "concise";
            responseVerbosity?: "short" | "medium" | "detailed";
            languagePreference?: "auto" | "ar" | "en";
          };
          builtinKbCount: number;
          customKbCount: number;
        }>("/assistant/settings"),
        reqFn<{ entries: AiCustomKbEntry[]; builtinCount: number }>("/assistant/kb"),
      ]);
      if (reqSeq !== loadSeqRef.current) return;
      const s = settingsRes.settings;
      setSettings(s);
      setOperationMode(s.operationMode);
      setActiveModel(s.activeModel);
      setCustomBaseUrl(s.customBaseUrl || "");
      setDailyLimit(s.dailyMessageLimit);
      setCustomKbEnabled(s.customKbEnabled);
      setCustomInstructions(s.customInstructions || "");
      setResponseTone(s.responseTone || "balanced");
      setResponseVerbosity(s.responseVerbosity || "medium");
      setLanguagePreference(s.languagePreference || "auto");
      setBuiltinKbCount(settingsRes.builtinKbCount || kbRes.builtinCount || 60);
      setApiKeyInput("");
      setClearSavedKey(false);
      setKbEntries(kbRes.entries || []);
    } catch (err) {
      if (reqSeq !== loadSeqRef.current) return;
      const msg =
        err instanceof ApiError
          ? err.message
          : tRef.current("تعذر تحميل إعدادات المساعد الذكي", "Failed to load assistant settings");
      onToastRef.current("error", msg);
      if (err instanceof ApiError && err.status === 403) {
        onCloseRef.current();
      }
    } finally {
      if (reqSeq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [reqFn]);

  useEffect(() => {
    if (open) {
      setTestResult(null);
      if (canManageProviderSettings) {
        void loadAll();
      } else {
        setActiveTab("workspace_modes");
      }
    }
  }, [open, canManageProviderSettings, loadAll]);

  const getFamily = (m: AiOperationMode) =>
    m === "openai" ? "openai" : m === "openrouter" ? "openrouter" : m === "local_only" ? "local" : "gemini";

  const handleModeChange = (nextMode: AiOperationMode) => {
    const switchingFamily = getFamily(operationMode) !== getFamily(nextMode);
    setOperationMode(nextMode);
    setTestResult(null);
    if (switchingFamily) {
      setApiKeyInput("");
      setClearSavedKey(false);
    }
    const meta = MODE_OPTIONS.find((m) => m.value === nextMode);
    if (meta && !MODEL_PRESETS[nextMode].includes(activeModel)) {
      setActiveModel(meta.defaultModel);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const mySaveSeq = ++saveSeqRef.current;
    const prevConfirmed = settings;
    setSaving(true);
    setTestResult(null);
    try {
      const res = await reqFn<{
        settings: AiSettingsPublic & {
          customInstructions?: string;
          responseTone?: "formal" | "balanced" | "concise";
          responseVerbosity?: "short" | "medium" | "detailed";
          languagePreference?: "auto" | "ar" | "en";
        };
        usage: AiUsageSummary;
      }>("/assistant/settings", {
        method: "PUT",
        body: {
          operationMode,
          activeModel: activeModel.trim() || "glm-5.3-flash",
          customBaseUrl: customBaseUrl.trim() || null,
          dailyMessageLimit: Math.max(5, Math.min(500, Number(dailyLimit) || 50)),
          customKbEnabled,
          customInstructions: customInstructions.trim(),
          responseTone,
          responseVerbosity,
          languagePreference,
          ...(clearSavedKey
            ? { clearApiKey: true }
            : apiKeyInput.trim()
              ? { apiKey: apiKeyInput.trim() }
              : {}),
        },
      });
      if (mySaveSeq !== saveSeqRef.current) return;
      setSettings(res.settings);
      setOperationMode(res.settings.operationMode);
      setActiveModel(res.settings.activeModel);
      setCustomBaseUrl(res.settings.customBaseUrl || "");
      setDailyLimit(res.settings.dailyMessageLimit);
      setCustomKbEnabled(res.settings.customKbEnabled);
      setCustomInstructions(res.settings.customInstructions || "");
      setResponseTone(res.settings.responseTone || "balanced");
      setResponseVerbosity(res.settings.responseVerbosity || "medium");
      setLanguagePreference(res.settings.languagePreference || "auto");
      setApiKeyInput("");
      setClearSavedKey(false);
      onSettingsUpdated?.(res.usage);
      onToastRef.current(
        "success",
        tRef.current(
          "تم حفظ إعدادات المساعد الذكي وتطبيقها على جميع مستخدمي المكتب",
          "Smart Assistant settings saved and applied office-wide"
        )
      );
    } catch (err) {
      if (mySaveSeq !== saveSeqRef.current) return;
      if (prevConfirmed) {
        setOperationMode(prevConfirmed.operationMode);
        setActiveModel(prevConfirmed.activeModel);
        setDailyLimit(prevConfirmed.dailyMessageLimit);
        setCustomKbEnabled(prevConfirmed.customKbEnabled);
        setCustomInstructions(prevConfirmed.customInstructions || "");
      }
      const msg =
        err instanceof ApiError
          ? err.message
          : tRef.current("تعذر حفظ الإعدادات", "Failed to save settings");
      onToastRef.current("error", msg);
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await reqFn<{
        result: {
          ok: boolean;
          messageAr: string;
          messageEn: string;
          latencyMs: number;
        };
      }>("/assistant/settings/test", {
        method: "POST",
        body: {
          operationMode,
          activeModel: activeModel.trim() || "glm-5.3-flash",
          customBaseUrl: customBaseUrl.trim() || null,
          ...(apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
        },
      });
      setTestResult(res.result);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : t("فشل اختبار الاتصال", "Connection test failed");
      setTestResult({
        ok: false,
        messageAr: msg,
        messageEn: msg,
        latencyMs: 0,
      });
    } finally {
      setTesting(false);
    }
  };

  const resetKbForm = () => {
    setEditingKbId(null);
    setKbScopeId("public");
    setKbQuestionAr("");
    setKbQuestionEn("");
    setKbAnswerAr("");
    setKbAnswerEn("");
    setKbKeywords("");
  };

  const startEditKb = (entry: AiCustomKbEntry) => {
    setEditingKbId(entry.id);
    const matchedPreset = KB_SCOPE_PRESETS.find((p) =>
      entry.publicGeneral ? p.publicGeneral : p.category === entry.category
    );
    setKbScopeId(matchedPreset?.id || "public");
    setKbQuestionAr(entry.questionAr);
    setKbQuestionEn(entry.questionEn || "");
    setKbAnswerAr(entry.answerAr);
    setKbAnswerEn(entry.answerEn || "");
    setKbKeywords([...(entry.keywordsAr || []), ...(entry.keywordsEn || [])].join("، "));
  };

  const handleSaveKbEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kbQuestionAr.trim() || !kbAnswerAr.trim()) return;
    setSavingKb(true);
    try {
      const preset = KB_SCOPE_PRESETS.find((p) => p.id === kbScopeId) || KB_SCOPE_PRESETS[0];
      const kwList = kbKeywords
        .split(/[,،\n]+/)
        .map((k) => k.trim())
        .filter(Boolean);
      const payload = {
        category: preset.category,
        questionAr: kbQuestionAr.trim(),
        questionEn: kbQuestionEn.trim() || kbQuestionAr.trim(),
        answerAr: kbAnswerAr.trim(),
        answerEn: kbAnswerEn.trim() || kbAnswerAr.trim(),
        keywordsAr: kwList,
        keywordsEn: kwList.filter((k) => /^[A-Za-z0-9\s-]+$/.test(k)),
        requiredPermissions: preset.permissions,
        publicGeneral: preset.publicGeneral,
      };

      if (editingKbId) {
        const res = await reqFn<{ entry: AiCustomKbEntry }>(`/assistant/kb/${editingKbId}`, {
          method: "PUT",
          body: payload,
        });
        setKbEntries((prev) => prev.map((it) => (it.id === editingKbId ? res.entry : it)));
        onToast("success", t("تم تحديث السؤال في قاعدة المعرفة", "Knowledge Base entry updated"));
      } else {
        const res = await reqFn<{ entry: AiCustomKbEntry }>("/assistant/kb", {
          method: "POST",
          body: payload,
        });
        setKbEntries((prev) => [res.entry, ...prev]);
        onToast("success", t("تمت إضافة السؤال إلى قاعدة المعرفة", "Knowledge Base entry added"));
      }
      resetKbForm();
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : t("تعذر حفظ السؤال", "Failed to save KB entry");
      onToast("error", msg);
    } finally {
      setSavingKb(false);
    }
  };

  const handleDeleteKbEntry = async (id: string) => {
    try {
      await reqFn(`/assistant/kb/${id}`, { method: "DELETE" });
      setKbEntries((prev) => prev.filter((it) => it.id !== id));
      if (editingKbId === id) resetKbForm();
      onToast("info", t("تم حذف السؤال من قاعدة المعرفة", "Knowledge Base entry deleted"));
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : t("تعذر حذف السؤال", "Failed to delete entry");
      onToast("error", msg);
    }
  };

  if (!open) return null;

  const presetsForMode = MODEL_PRESETS[operationMode] || [];

  return (
    <div
      className="fixed inset-0 z-[70] bg-[#0F2033]/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label={t("إعدادات مساعد وسيط الذكي", "WASIT Smart Assistant Settings")}
    >
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="relative bg-[#17243A] text-white px-5 py-3.5 pe-14 flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-xl bg-[#167D83] flex items-center justify-center shrink-0">
              <Cpu className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold truncate">
                {t("إعدادات المساعد الذكي وقاعدة المعرفة", "Smart Assistant & Knowledge Base Settings")}
              </h2>
              <p className="text-[11px] text-teal-200/90 truncate">
                {canManageProviderSettings
                  ? t(
                      "أوضاع المحادثة والأقسام التشغيلية + إعدادات مزود الذكاء وقاعدة المعرفة",
                      "Chat modes & workspace sections + central AI provider & Knowledge Base settings"
                    )
                  : t(
                      "تخصيص وضع الذكاء وسرعة الاستجابة والأقسام التشغيلية",
                      "Customize AI mode, speed tier, and operational sections"
                    )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3 end-3 p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            aria-label={t("إغلاق", "Close")}
            title={t("إغلاق", "Close")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Bar */}
        <div className="bg-slate-50 border-b border-slate-200 px-5 pt-2.5 flex items-center gap-1.5 overflow-x-auto shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab("workspace_modes")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-t-xl border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === "workspace_modes"
                ? "border-[#0F766E] text-[#17243A] bg-white"
                : "border-transparent text-slate-500 hover:text-[#17243A]"
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>{t("الأوضاع والأقسام", "Modes & Sections")}</span>
          </button>
          {canManageProviderSettings && (
            <>
              <button
                type="button"
                onClick={() => setActiveTab("provider")}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-t-xl border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === "provider"
                    ? "border-[#167D83] text-[#17243A] bg-white"
                    : "border-transparent text-slate-500 hover:text-[#17243A]"
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{t("مزود الذكاء الاصطناعي والحدود", "AI Provider & Rate Limits")}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("kb")}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-t-xl border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === "kb"
                    ? "border-[#0F766E] text-[#17243A] bg-white"
                    : "border-transparent text-slate-500 hover:text-[#17243A]"
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>
                  {t("قاعدة المعرفة المخصصة", "Custom Office Q&A")} ({kbEntries.length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("instructions")}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-t-xl border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === "instructions"
                    ? "border-[#167D83] text-[#17243A] bg-white"
                    : "border-transparent text-slate-500 hover:text-[#17243A]"
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{t("التوجيهات والسلوك", "Behavior & Instructions")}</span>
              </button>
              {canManageControlCenter && (
                <button
                  type="button"
                  onClick={() => setActiveTab("control_center")}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-t-xl border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    activeTab === "control_center"
                      ? "border-[#0F766E] text-[#17243A] bg-white"
                      : "border-transparent text-slate-500 hover:text-[#17243A]"
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{t("مركز تحكم المالك والمراقب", "Owner Control Center")}</span>
                </button>
              )}
            </>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {activeTab === "workspace_modes" ? (
            <div className="space-y-5">
              {/* 1. 4-Tier Gemini Model Switcher */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2.5">
                <div>
                  <h3 className="text-xs font-bold text-[#17243A]">
                    {t("مستوى الذكاء وسرعة الاستجابة", "Response Speed & Reasoning Tier")}
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {t(
                      "اختر مستوى المعالجة المناسب لمحادثاتك الحالية دون ازدحام شاشة المحادثة.",
                      "Select the reasoning tier for your current chats while keeping the chat screen clean."
                    )}
                  </p>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {SETTINGS_MODEL_TIER_OPTIONS.map((opt) => {
                    const active = modelTier === opt.id;
                    const Icon =
                      opt.id === "fast"
                        ? Zap
                        : opt.id === "deep"
                          ? Brain
                          : opt.id === "complex"
                            ? Cpu
                            : Sparkles;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onModelTierChange?.(opt.id)}
                        className={`flex flex-col items-start gap-1 p-3 rounded-xl border text-start transition-colors cursor-pointer ${
                          active
                            ? "bg-[#17243A] text-white border-[#17243A] shadow-xs"
                            : "bg-white text-[#17243A] border-slate-200 hover:border-[#167D83]"
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-bold">
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{lang === "ar" ? opt.labelAr : opt.labelEn}</span>
                        </div>
                        <span
                          className={`text-[10px] leading-snug ${
                            active ? "text-teal-200" : "text-slate-500"
                          }`}
                        >
                          {lang === "ar" ? opt.hintAr : opt.hintEn}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Engine Mode Switcher (OFFLINE_LOCAL vs CUSTOM_MULTI_MODEL) */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2.5">
                <div>
                  <h3 className="text-xs font-bold text-[#17243A]">
                    {t("وضع محرك الذكاء", "AI Engine Mode")}
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {isOffline
                      ? t("وضع متصفح غير متصل — معرفة محلية فقط", "Browser Offline — Local KB")
                      : engineMode === "OFFLINE_LOCAL"
                        ? t(
                            "محرك عربي محلي + بيانات الخادم الحية (دون استدعاء خارجي)",
                            "Local Arabic NLU + Live Server (No External AI)"
                          )
                        : t("توجيه سحابي/مخصص مع تعافي محلي تلقائي", "Multi-Model + Local Failover")}
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onEngineModeChange?.("OFFLINE_LOCAL")}
                    className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer text-start ${
                      engineMode === "OFFLINE_LOCAL"
                        ? "bg-[#0F766E] text-white border-[#0F766E] shadow-xs"
                        : "bg-white text-[#0F2933] border-slate-200 hover:border-[#0F766E]"
                    }`}
                  >
                    {t("بدون إنترنت — محلي مستقل", "Offline — Local Brain")}
                  </button>
                  <button
                    type="button"
                    onClick={() => onEngineModeChange?.("CUSTOM_MULTI_MODEL")}
                    className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer text-start ${
                      engineMode === "CUSTOM_MULTI_MODEL"
                        ? "bg-[#0F2933] text-white border-[#0F2933] shadow-xs"
                        : "bg-white text-[#0F2933] border-slate-200 hover:border-[#0F2933]"
                    }`}
                  >
                    {t("مخصص — نموذج أو عدة نماذج", "Custom — Single / Multi-Model")}
                  </button>
                </div>
              </div>

              {/* 3. Operational Workspace Sections */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2.5">
                <div>
                  <h3 className="text-xs font-bold text-[#17243A]">
                    {t("أقسام مساحة عمل البوت", "Assistant Workspace Sections")}
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {t(
                      "انتقل إلى أي وحدة متقدمة من هنا، أو عد إلى شاشة المحادثة الصافية.",
                      "Switch to any operational module here, or return to the clean chat screen."
                    )}
                  </p>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    ...(canManageControlCenter
                      ? [
                          {
                            key: "command_center" as const,
                            label: t("مركز القيادة", "Command Center"),
                            icon: Cpu,
                          },
                        ]
                      : []),
                    { key: "chat" as const, label: t("المحادثة", "Chat & Copilot"), icon: Sparkles },
                    {
                      key: "autonomous_ops" as const,
                      label: t("العمليات الذاتية", "Autonomous Ops"),
                      icon: GitBranch,
                    },
                    ...(canManageControlCenter
                      ? [
                          {
                            key: "memory_learning" as const,
                            label: t("الذاكرة والتعلم", "Memory & Learning"),
                            icon: Brain,
                          },
                          {
                            key: "skills_tools" as const,
                            label: t("المهارات والأدوات", "Skills & Tools"),
                            icon: Wrench,
                          },
                        ]
                      : []),
                    {
                      key: "whatsapp_ops" as const,
                      label: t("عمليات واتساب", "WhatsApp Ops"),
                      icon: MessageCircle,
                    },
                    ...(canManageControlCenter
                      ? [
                          {
                            key: "analytics_reports" as const,
                            label: t("التحليلات", "Analytics"),
                            icon: BarChart3,
                          },
                          {
                            key: "governance_security" as const,
                            label: t("الحوكمة والأمان", "Governance"),
                            icon: Shield,
                          },
                        ]
                      : []),
                  ].map((nav) => {
                    const Icon = nav.icon;
                    const active = workspaceSection === nav.key;
                    return (
                      <button
                        key={nav.key}
                        type="button"
                        onClick={() => {
                          onSelectWorkspaceSection?.(nav.key);
                          onClose();
                        }}
                        className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                          active
                            ? "bg-[#0F766E] text-white border-[#0F766E] shadow-xs"
                            : nav.key === "whatsapp_ops"
                              ? "bg-[#F0FDFA] text-[#0F766E] border-[#0F766E]/25 hover:bg-[#CCFBF1]/50"
                              : "bg-white text-[#0F2933] border-slate-200 hover:border-[#167D83]"
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{nav.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-[#17243A] hover:bg-[#1E2F4C] text-white text-xs font-bold cursor-pointer"
                >
                  {t("تم — العودة إلى المساعد", "Done — Back to Assistant")}
                </button>
              </div>
            </div>
          ) : loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500 text-xs">
              <Loader2 className="w-6 h-6 text-[#0F766E] animate-spin" />
              <span>{t("جارٍ تحميل الإعدادات...", "Loading settings...")}</span>
            </div>
          ) : activeTab === "control_center" ? (
            <BotControlCenterPanel onToast={onToast} requestFn={reqFn} />
          ) : activeTab === "instructions" ? (
            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900">
                {t(
                  "ملاحظة حوكمة: التوجيهات المخصصة تحدد أسلوب الرد وتفضيلات العمل فقط، ولا يمكنها تجاوز صلاحيات RBAC أو النطاق الجغرافي أو تجميد النظام أو متطلبات الموافقة.",
                  "Governance rule: Custom instructions customize tone and business preferences only; they can never override RBAC, countryScope, systemFrozen, or approval gates."
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#17243A] mb-1">
                    {t("نبرة التواصل", "Response Tone")}
                  </label>
                  <select
                    value={responseTone}
                    onChange={(e) => setResponseTone(e.target.value as "formal" | "balanced" | "concise")}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
                  >
                    <option value="formal">{t("رسمي تنفيذي", "Formal")}</option>
                    <option value="balanced">{t("متوازن (افتراضي)", "Balanced")}</option>
                    <option value="concise">{t("مختصر مباشر", "Concise")}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#17243A] mb-1">
                    {t("تفصيل الإجابة", "Verbosity")}
                  </label>
                  <select
                    value={responseVerbosity}
                    onChange={(e) => setResponseVerbosity(e.target.value as "short" | "medium" | "detailed")}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
                  >
                    <option value="short">{t("مقتضب", "Short")}</option>
                    <option value="medium">{t("متوسط", "Medium")}</option>
                    <option value="detailed">{t("تفصيلي", "Detailed")}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#17243A] mb-1">
                    {t("تفضيل اللغة", "Language Preference")}
                  </label>
                  <select
                    value={languagePreference}
                    onChange={(e) => setLanguagePreference(e.target.value as "auto" | "ar" | "en")}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
                  >
                    <option value="auto">{t("تلقائي حسب المستخدم", "Auto")}</option>
                    <option value="ar">{t("العربية", "Arabic")}</option>
                    <option value="en">{t("الإنجليزية", "English")}</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#17243A] mb-1">
                  {t("التوجيهات التشغيلية المخصصة للمكتب", "Custom Operational Instructions")}
                </label>
                <textarea
                  rows={5}
                  value={customInstructions}
                  onChange={(e) => setCustomInstructions(e.target.value)}
                  maxLength={2000}
                  placeholder={t(
                    "مثال: اعرض ملخص الفواتير المتأخرة بالريال السعودي أولاً، مع إبراز أرقام العقود...",
                    "Example: Prioritize overdue SAR invoices first and highlight contract codes..."
                  )}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0c625b] text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  <span>{saving ? t("جارٍ الحفظ...", "Saving...") : t("حفظ التوجيهات", "Save Instructions")}</span>
                </button>
              </div>
            </form>
          ) : activeTab === "provider" ? (
            <form onSubmit={handleSaveSettings} className="space-y-4">
              {/* Operation Mode */}
              <div>
                <label className="block text-xs font-bold text-[#17243A] mb-1.5">
                  {t("وضع التشغيل ومزود الذكاء الاصطناعي", "Operation Mode & AI Provider")}
                </label>
                <div className="space-y-2">
                  {MODE_OPTIONS.map((opt) => {
                    const selected = operationMode === opt.value;
                    return (
                      <label
                        key={opt.value}
                        className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                          selected
                            ? "border-[#167D83] bg-[#F0F8F8]"
                            : "border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <input
                          type="radio"
                          name="ai_op_mode"
                          checked={selected}
                          onChange={() => handleModeChange(opt.value)}
                          className="mt-0.5 accent-[#167D83]"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#17243A]">
                            {lang === "ar" ? opt.labelAr : opt.labelEn}
                          </div>
                          <div className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                            {lang === "ar" ? opt.descAr : opt.descEn}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Global Model Selector */}
              {operationMode !== "local_only" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#17243A] mb-1">
                      {t("النموذج المعتمد عالمياً للمكتب", "Office-Wide Global Model")}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={activeModel}
                      onChange={(e) => setActiveModel(e.target.value)}
                      placeholder="glm-5.3-flash"
                      className="w-full text-xs font-mono bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 focus:bg-white focus:border-[#167D83] focus:outline-none"
                    />
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {presetsForMode.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setActiveModel(preset)}
                          className={`text-[10px] font-mono px-2 py-0.5 rounded-md border transition-colors cursor-pointer ${
                            activeModel === preset
                              ? "bg-[#17243A] text-white border-[#17243A]"
                              : "bg-slate-50 text-slate-600 border-slate-200 hover:border-[#167D83]"
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Encrypted API Key Input */}
                  <div>
                    <label className="block text-xs font-bold text-[#17243A] mb-1">
                      {t("مفتاح API السري (مشفّر AES-256-GCM)", "API Key (Encrypted AES-256-GCM)")}
                    </label>
                    <div className="relative">
                      <input
                        type={showKey ? "text" : "password"}
                        dir="ltr"
                        autoComplete="new-password"
                        value={apiKeyInput}
                        onChange={(e) => {
                          setApiKeyInput(e.target.value);
                          if (e.target.value) setClearSavedKey(false);
                        }}
                        placeholder={
                          settings?.hasApiKey &&
                          !clearSavedKey &&
                          getFamily(operationMode) === getFamily(settings.operationMode)
                            ? "•••••••••••• (محفوظ ومشفّر)"
                            : settings?.hasServerEnvGeminiKey &&
                                (operationMode === "hybrid" || operationMode === "gemini")
                              ? t("يستخدم مفتاح الخادم الافتراضي تلقائياً", "Uses server default key automatically")
                              : operationMode === "openai" || operationMode === "openrouter"
                                ? "sk-..."
                                : "AIza..."
                        }
                        className="w-full text-xs font-mono bg-slate-50 border border-slate-300 rounded-xl ps-3 pe-9 py-2 focus:bg-white focus:border-[#167D83] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey((s) => !s)}
                        className="absolute end-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                        title={showKey ? t("إخفاء", "Hide") : t("إظهار", "Show")}
                      >
                        {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px]">
                      <span className="text-emerald-700 inline-flex items-center gap-1">
                        <ShieldCheck className="w-3 h-3" />
                        {settings?.hasApiKey &&
                        !clearSavedKey &&
                        getFamily(operationMode) === getFamily(settings.operationMode)
                          ? t("مفتاح المكتب محفوظ ومقنّع أمنياً", "Office key encrypted & masked")
                          : settings?.hasServerEnvGeminiKey &&
                              (operationMode === "hybrid" || operationMode === "gemini")
                            ? t("مفتاح الخادم السحابي متاح وجاهز", "Server cloud key available")
                            : getFamily(operationMode) !== getFamily(settings?.operationMode || operationMode)
                              ? t("أدخل مفتاحاً متوافقاً مع المزود المختار", "Enter an API key for the selected provider")
                              : t("لا يُعرض المفتاح لغير المديرين أبداً", "Never exposed to regular staff")}
                      </span>
                      {settings?.hasApiKey &&
                        !clearSavedKey &&
                        getFamily(operationMode) === getFamily(settings.operationMode) && (
                        <button
                          type="button"
                          onClick={() => {
                            setClearSavedKey(true);
                            setApiKeyInput("");
                          }}
                          className="text-rose-600 hover:underline font-semibold cursor-pointer"
                        >
                          {t("مسح المفتاح", "Clear Key")}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Custom API Base URL (for custom / OpenAI-compatible models) */}
                  {(operationMode === "openai" || operationMode === "openrouter") && (
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-bold text-[#17243A] mb-1">
                        {t("رابط نقطة النهاية (API Base URL — للنماذج المخصصة)", "API Base URL (For Custom / OpenAI-Compatible Models)")}
                      </label>
                      <input
                        type="url"
                        dir="ltr"
                        value={customBaseUrl}
                        onChange={(e) => setCustomBaseUrl(e.target.value)}
                        placeholder="https://api.openai.com/v1"
                        className="w-full text-xs font-mono bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 focus:bg-white focus:border-[#167D83] focus:outline-none"
                      />
                      <p className="mt-1 text-[10px] text-slate-500">
                        {t(
                          "اتركه فارغاً لاستخدام الرابط الافتراضي للمزود، أو أدخل رابط أي منصة متوافقة مع OpenAI (مع كتابة معرف النموذج أعلاه مثل glm-5.3-flash).",
                          "Leave empty for provider default, or enter any OpenAI-compatible /v1 endpoint alongside your custom Model ID above."
                        )}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Rate Limit & Custom KB Toggle */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <label className="block text-xs font-bold text-[#17243A] mb-1">
                    {t("الحد اليومي للرسائل لكل موظف", "Daily Message Limit per Staff")}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={5}
                      max={500}
                      value={dailyLimit}
                      onChange={(e) => setDailyLimit(Number(e.target.value))}
                      className="w-24 text-xs font-mono font-bold text-[#17243A] bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 focus:border-[#167D83] focus:outline-none"
                    />
                    <span className="text-[11px] text-slate-500">
                      {t("رسالة / يوم (الافتراضي 50)", "messages / day (default 50)")}
                    </span>
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-[#17243A]">
                      {t("تفعيل الأسئلة المخصصة للمكتب", "Enable Custom Office Q&A")}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {t(
                        `يدمج ${kbEntries.length} سؤالاً مخصصاً مع ${builtinKbCount} سؤالاً مدمجاً.`,
                        `Combines ${kbEntries.length} custom entries with ${builtinKbCount} built-in FAQs.`
                      )}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={customKbEnabled}
                    onChange={(e) => setCustomKbEnabled(e.target.checked)}
                    className="w-4 h-4 accent-[#167D83] cursor-pointer shrink-0"
                  />
                </div>
              </div>

              {/* Connection Test Result Banner */}
              {testResult && (
                <div
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                    testResult.ok
                      ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                      : "bg-amber-50 border-amber-200 text-amber-900"
                  }`}
                >
                  {testResult.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  )}
                  <div className="leading-relaxed">
                    {lang === "ar" ? testResult.messageAr : testResult.messageEn}
                  </div>
                </div>
              )}

              {/* Action Footer */}
              <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={testing || saving}
                  onClick={() => void handleTestConnection()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#167D83] text-[#167D83] hover:bg-[#F0F8F8] text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                >
                  {testing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Wifi className="w-3.5 h-3.5" />
                  )}
                  <span>{t("اختبار الاتصال والمفتاح الآن", "Test Connection & Key Now")}</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                  >
                    {t("إلغاء", "Cancel")}
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#167D83] hover:bg-[#12666B] text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {saving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>{t("حفظ وتطبيق على المكتب", "Save & Apply Office-Wide")}</span>
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              {/* Built-in KB Counter Summary */}
              <div className="bg-[#F0F8F8] border border-[#167D83]/25 rounded-xl p-3 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 text-[#17243A]">
                  <ShieldCheck className="w-4 h-4 text-[#167D83] shrink-0" />
                  <span>
                    {t(
                      `قاعدة المعرفة المحلية النشطة: ${builtinKbCount} سؤالاً مدمجاً + ${kbEntries.length} سؤالاً مخصصاً للمكتب (جميعها مقيّدة بصلاحيات كل مستخدم).`,
                      `Active Local Knowledge Base: ${builtinKbCount} built-in FAQs + ${kbEntries.length} custom office entries (all permission-gated per user).`
                    )}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void loadAll()}
                  className="p-1.5 rounded-lg text-[#167D83] hover:bg-white cursor-pointer shrink-0"
                  title={t("تحديث", "Refresh")}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Add / Edit Custom Q&A Form */}
              <form
                onSubmit={handleSaveKbEntry}
                className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-[#17243A] flex items-center gap-1.5">
                    <Plus className="w-3.5 h-3.5 text-[#167D83]" />
                    <span>
                      {editingKbId
                        ? t("تعديل سؤال مخصص", "Edit Custom Q&A")
                        : t("إضافة سؤال وإجابة مخصصة للمكتب", "Add Custom Office Q&A")}
                    </span>
                  </div>
                  {editingKbId && (
                    <button
                      type="button"
                      onClick={resetKbForm}
                      className="text-[11px] text-slate-500 hover:underline cursor-pointer"
                    >
                      {t("إلغاء التعديل", "Cancel Edit")}
                    </button>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {t("نطاق الصلاحية المسموح له برؤية هذه الإجابة", "Permission Scope Allowed to See This Answer")}
                  </label>
                  <select
                    value={kbScopeId}
                    onChange={(e) => setKbScopeId(e.target.value)}
                    className="w-full text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-2 focus:border-[#167D83] focus:outline-none"
                  >
                    {KB_SCOPE_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {lang === "ar" ? p.labelAr : p.labelEn}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {t("السؤال (بالعربية) *", "Question (Arabic) *")}
                    </label>
                    <input
                      type="text"
                      required
                      value={kbQuestionAr}
                      onChange={(e) => setKbQuestionAr(e.target.value)}
                      placeholder={t("مثال: ما سياسة المكتب في استقبال الشكاوى؟", "e.g. What is our office policy...")}
                      className="w-full text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-2 focus:border-[#167D83] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {t("السؤال (بالإنجليزية — اختياري)", "Question (English — Optional)")}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={kbQuestionEn}
                      onChange={(e) => setKbQuestionEn(e.target.value)}
                      placeholder="Optional English question..."
                      className="w-full text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-2 focus:border-[#167D83] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {t("الإجابة المعتمدة (بالعربية) *", "Approved Answer (Arabic) *")}
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={kbAnswerAr}
                    onChange={(e) => setKbAnswerAr(e.target.value)}
                    placeholder={t("اكتب الإجابة الواضحة والدقيقة كما تريد أن يعرضها المساعد...", "Write the clear approved answer...")}
                    className="w-full text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-2 focus:border-[#167D83] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {t("الإجابة (بالإنجليزية — اختياري)", "Answer (English — Optional)")}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={kbAnswerEn}
                      onChange={(e) => setKbAnswerEn(e.target.value)}
                      placeholder="Optional English answer..."
                      className="w-full text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-2 focus:border-[#167D83] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {t("كلمات مفتاحية (مفصولة بفاصلة)", "Keywords (comma-separated)")}
                    </label>
                    <input
                      type="text"
                      value={kbKeywords}
                      onChange={(e) => setKbKeywords(e.target.value)}
                      placeholder={t("مثال: دوام المكتب، ساعات العمل، العنوان", "e.g. office hours, location, policy")}
                      className="w-full text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-2 focus:border-[#167D83] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingKb}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold shadow-sm transition-all duration-150 cursor-pointer disabled:opacity-50"
                  >
                    {savingKb ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {editingKbId
                        ? t("تحديث السؤال", "Update Q&A")
                        : t("إضافة إلى قاعدة المعرفة", "Add to Knowledge Base")}
                    </span>
                  </button>
                </div>
              </form>

              {/* List of Custom Entries */}
              <div className="space-y-2">
                {kbEntries.length === 0 ? (
                  <div className="text-center py-6 text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                    {t(
                      "لا توجد أسئلة مخصصة بعد. تعمل حالياً الأسئلة المدمجة (60 سؤالاً) بكامل كفاءتها.",
                      "No custom Q&A entries yet. All 60 built-in FAQs are active."
                    )}
                  </div>
                ) : (
                  kbEntries.map((entry) => {
                    const scopeMeta = KB_SCOPE_PRESETS.find((p) =>
                      entry.publicGeneral ? p.publicGeneral : p.category === entry.category
                    );
                    return (
                      <div
                        key={entry.id}
                        className="bg-white border border-slate-200 rounded-xl p-3 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-bold text-[#17243A]">
                              {lang === "ar" ? entry.questionAr : entry.questionEn || entry.questionAr}
                            </span>
                            <span className="text-[10px] font-semibold bg-slate-100 text-slate-600 px-2 py-0.5 rounded">
                              {scopeMeta
                                ? lang === "ar"
                                  ? scopeMeta.labelAr.split("(")[0].trim()
                                  : scopeMeta.labelEn.split("(")[0].trim()
                                : entry.category}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 mt-1 line-clamp-2 leading-relaxed">
                            {lang === "ar" ? entry.answerAr : entry.answerEn || entry.answerAr}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEditKb(entry)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-[#167D83] hover:bg-slate-50 cursor-pointer"
                            title={t("تعديل", "Edit")}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteKbEntry(entry.id)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title={t("حذف", "Delete")}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
