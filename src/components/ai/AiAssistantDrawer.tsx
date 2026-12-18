import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArchiveRestore,
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  History,
  ListTodo,
  Loader2,
  Maximize2,
  Mic,
  Minimize2,
  MousePointerClick,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Send,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  WifiOff,
  X,
  XCircle,
} from "lucide-react";
import type { BotEmployeeTask, PublicUser } from "../../shared/types.ts";
import type {
  AiActionProposal,
  AiAssistantPersona,
  AiMessage,
  AiModelTier,
  AiThread,
  AiUsageSummary,
} from "../../shared/aiTypes.ts";
import {
  buildClientOfflineFallbackAnswer,
  buildUserScopeLabel,
  type UserAssistantEnvelope,
} from "../../data/wasitAssistantKnowledgeBase.ts";
import { ApiError, apiRequest, generateIdempotencyKey } from "../../lib/api.ts";
import { setPendingOfficialReportDraft } from "../../lib/navFocus.ts";
import { describeMicrophoneError, VoiceRecorderController } from "../../lib/voiceRecorder.ts";
import { SECTION_LABELS, useI18n, type SectionKey } from "../../i18n.tsx";
import type { NavigationFilter } from "../../lib/navFocus.ts";
import { setSharedActiveChatId } from "../../lib/whatsappSharedStore.ts";
import { toLatinDigits } from "../../shared/latinDigits.ts";
import type { OpsChatThread } from "../whatsapp/types.ts";
import { AiRichCards } from "./AiRichCards.tsx";
import { BotControlCenterPanel, type BotControlCenterSection } from "./BotControlCenterPanel.tsx";
import { BotEmbeddedWhatsAppPanel } from "./BotEmbeddedWhatsAppPanel.tsx";
import { AiSettingsModal } from "./AiSettingsModal.tsx";
import {
  FloatingAiRobotLauncher,
  HOVER_TASKS_PREF_EVENT,
  readBotHoverTasksEnabled,
  writeBotHoverTasksEnabled,
} from "./FloatingAiRobotLauncher.tsx";
import { WasitRobotAvatar } from "./WasitRobotAvatar.tsx";

interface AiAssistantDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  floatingHidden?: boolean;
  floatingDisabledByPolicy?: boolean;
  onFloatingHiddenChange?: (hidden: boolean) => void;
  user: PublicUser;
  activeSection: SectionKey;
  subViewLabel: string | null;
  isOffline: boolean;
  onNavigate: (section: SectionKey, filter?: NavigationFilter) => void;
  onToast: (tone: "success" | "error" | "info", message: string) => void;
  onSessionExpired?: () => void;
  embedded?: boolean;
  requestFn?: typeof apiRequest;
  managerElevated?: boolean;
  initialWorkspaceSection?: BotControlCenterSection;
  headerExtra?: React.ReactNode;
  externalDraft?: { nonce: number; text: string } | null;
}

interface QuickPrompt {
  labelAr: string;
  labelEn: string;
  promptAr: string;
  promptEn: string;
}

const PERSONA_OPTIONS: Array<{
  id: AiAssistantPersona;
  labelAr: string;
  labelEn: string;
}> = [
  { id: "operations", labelAr: "منسّق العمليات", labelEn: "Operations Coord." },
  { id: "matcher", labelAr: "مطابقة المرشحين", labelEn: "Matching Advisor" },
  { id: "auditor", labelAr: "التدقيق والمالية", labelEn: "Audit & Finance" },
  { id: "communications", labelAr: "تواصل العملاء", labelEn: "Client Drafting" },
];

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Failed to read audio recording"));
    reader.readAsDataURL(blob);
  });
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0");
  const s = (seconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

/**
 * Safe lightweight text renderer (no dangerouslySetInnerHTML):
 * Formats paragraphs, bullet points, bold (**text**), and inline `code` safely.
 */
function SafeFormattedText({ text, isRtl }: { text: string; isRtl: boolean }) {
  const lines = text.split("\n");

  const renderInline = (line: string, lineKey: string) => {
    const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return tokens.map((tok, i) => {
      if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
        return (
          <strong key={`${lineKey}-${i}`} className="font-bold text-[#17243A]">
            {tok.slice(2, -2)}
          </strong>
        );
      }
      if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
        return (
          <code
            key={`${lineKey}-${i}`}
            dir="ltr"
            className="font-mono text-[11px] bg-slate-100 text-[#17243A] px-1.5 py-0.5 rounded"
          >
            {tok.slice(1, -1)}
          </code>
        );
      }
      return <React.Fragment key={`${lineKey}-${i}`}>{tok}</React.Fragment>;
    });
  };

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="space-y-1.5 text-[13px] leading-relaxed text-slate-800">
      {lines.map((rawLine, idx) => {
        const trimmed = rawLine.trim();
        if (!trimmed) return <div key={idx} className="h-1" />;
        if (trimmed.startsWith("### ")) {
          return (
            <div key={idx} className="font-bold text-[#17243A] text-xs pt-1">
              {renderInline(trimmed.slice(4), `h-${idx}`)}
            </div>
          );
        }
        if (trimmed.startsWith("- ") || trimmed.startsWith("• ") || trimmed.startsWith("* ")) {
          return (
            <div key={idx} className="flex items-start gap-2 ps-1">
              <span className="w-1.5 h-1.5 rounded-full bg-[#167D83] mt-2 shrink-0" />
              <span className="flex-1">{renderInline(trimmed.slice(2), `b-${idx}`)}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInline(trimmed, `p-${idx}`)}</p>;
      })}
    </div>
  );
}

interface ExtendedToolTrace {
  toolName: string;
  approvalLevel: "L1" | "L2" | "L3" | "L4";
  status: "OK" | "DENIED" | "PROPOSAL_CREATED" | "ERROR";
  summaryAr: string;
  summaryEn: string;
  riskTier?: string;
  undoId?: string;
}

interface ExtendedAiMessage extends AiMessage {
  undoId?: string;
  riskTier?: string;
  intentPreview?: string;
}

const AGENTIC_QUICK_ACTIONS: Array<{
  id: string;
  labelAr: string;
  labelEn: string;
  promptAr: string;
  promptEn: string;
  autoSend?: boolean;
  icon: "whatsapp" | "notification" | "task" | "analytics" | "restore";
}> = [
  {
    id: "whatsapp",
    labelAr: "إرسال واتساب",
    labelEn: "Send WhatsApp",
    promptAr: "أرسل رسالة واتساب إلى [اسم العميل أو الرقم] نصها: ",
    promptEn: "Send WhatsApp message to [customer/phone]: ",
    icon: "whatsapp",
  },
  {
    id: "notification",
    labelAr: "إرسال إشعار",
    labelEn: "Send Notification",
    promptAr: "أرسل إشعاراً داخلياً إلى [المستخدم/الدور] بعنوان: [العنوان] والمحتوى: ",
    promptEn: "Send in-app notification to [user/role] titled [title] with message: ",
    icon: "notification",
  },
  {
    id: "task",
    labelAr: "إنشاء مهمة متابعة",
    labelEn: "Create Follow-up Task",
    promptAr: "أنشئ مهمة متابعة بعنوان: [عنوان المهمة] للموظف [الاسم] مع الملاحظات: ",
    promptEn: "Create follow-up task titled [title] assigned to [staff] with notes: ",
    icon: "task",
  },
  {
    id: "analytics",
    labelAr: "ملخص التحليلات",
    labelEn: "Analytics Summary",
    promptAr: "اعرض ملخص تحليلات العمليات ومؤشرات الأداء الشاملة للنظام",
    promptEn: "Show comprehensive operations analytics & KPIs summary",
    autoSend: true,
    icon: "analytics",
  },
  {
    id: "restore",
    labelAr: "استعادة من سلة المحذوفات",
    labelEn: "Restore from Recycle Bin",
    promptAr: "استعد السجل من سلة المحذوفات (رقم السجل أو الاسم): ",
    promptEn: "Restore record from recycle bin (record ID or name): ",
    icon: "restore",
  },
];

function getRiskTierMeta(traces: ExtendedToolTrace[], explicitTier?: string) {
  const levels = traces.map((tr) => tr.approvalLevel);
  const highestLevel = levels.includes("L4")
    ? "L4"
    : levels.includes("L3")
      ? "L3"
      : levels.includes("L2")
        ? "L2"
        : "L1";
  const tierLabel =
    explicitTier ||
    traces.find((tr) => tr.riskTier)?.riskTier ||
    (highestLevel === "L4"
      ? "TIER_4 · CRITICAL"
      : highestLevel === "L3"
        ? "TIER_3 · ELEVATED"
        : highestLevel === "L2"
          ? "TIER_2 · STANDARD"
          : "TIER_1 · READ");
  const isHighRisk = highestLevel === "L3" || highestLevel === "L4";
  return { highestLevel, tierLabel, isHighRisk };
}

function ExecutionTraceBadge({
  msg,
  lang,
  t,
  onUndo,
  undoneIds,
  undoingId,
}: {
  msg: ExtendedAiMessage;
  lang: "ar" | "en";
  t: (ar: string, en: string) => string;
  onUndo: (undoId: string) => Promise<void>;
  undoneIds: Record<string, boolean>;
  undoingId: string | null;
}) {
  const [expandedTrace, setExpandedTrace] = useState(false);
  const traces = (msg.toolTraces || []) as ExtendedToolTrace[];
  const traceUndoId = msg.undoId || traces.find((tr) => tr.undoId)?.undoId;
  const { highestLevel, tierLabel, isHighRisk } = getRiskTierMeta(traces, msg.riskTier);

  if (traces.length === 0 && !msg.modelUsed && !msg.intentPreview) return null;

  return (
    <div className="mb-2.5 rounded-xl border border-[#0F766E]/20 bg-[#F8FAFC] p-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <button
          type="button"
          onClick={() => setExpandedTrace((v) => !v)}
          className="inline-flex items-center gap-1.5 text-[10px] font-bold text-[#0F2933] hover:text-[#0F766E] cursor-pointer"
        >
          <Terminal className="w-3 h-3 text-[#0F766E] shrink-0" />
          <span>
            {t("تتبع التنفيذ ومعاينة النية", "Intent Preview & Execution Trace")} (
            {toLatinDigits(String(traces.length))})
          </span>
          <span
            dir="ltr"
            className={`px-1.5 py-0.5 rounded font-mono text-[9px] font-bold ${
              isHighRisk
                ? "bg-[#C9A227]/20 text-[#0F2933] border border-[#C9A227]/50"
                : "bg-[#0F766E]/15 text-[#0F766E]"
            }`}
          >
            {highestLevel} · {tierLabel}
          </span>
          {traces.length > 0 &&
            (expandedTrace ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
        </button>

        <div className="flex items-center gap-1.5">
          {traceUndoId && (
            <button
              type="button"
              disabled={Boolean(undoneIds[traceUndoId]) || undoingId === traceUndoId}
              onClick={() => void onUndo(traceUndoId)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-60 ${
                undoneIds[traceUndoId]
                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                  : "bg-[#0F2933] text-[#C9A227] hover:bg-[#173A47]"
              }`}
            >
              {undoingId === traceUndoId ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <RotateCcw className="w-3 h-3" />
              )}
              <span>
                {undoneIds[traceUndoId] ? t("تم التراجع", "Rolled Back") : t("تراجع فوري (Undo)", "1-Click Undo")}
              </span>
            </button>
          )}
          {msg.modelUsed && (
            <span className="text-[10px] font-mono text-slate-400" dir="ltr">
              {msg.modelUsed}
            </span>
          )}
        </div>
      </div>

      {msg.intentPreview && (
        <div className="mt-1 text-[10px] text-[#0F2933]/80 font-medium">{msg.intentPreview}</div>
      )}

      {traces.length > 0 && (
        <div className={`flex flex-wrap gap-1.5 ${expandedTrace ? "mt-2 pt-1.5 border-t border-slate-200/70" : "mt-1.5"}`}>
          {traces.map((tr, i) => (
            <span
              key={`${tr.toolName}-${i}`}
              className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md border ${
                tr.status === "DENIED" || tr.status === "ERROR"
                  ? "bg-rose-50 text-rose-700 border-rose-200"
                  : tr.status === "PROPOSAL_CREATED"
                    ? "bg-[#C9A227]/15 text-[#0F2933] border-[#C9A227]/40"
                    : "bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/20"
              }`}
            >
              <CheckCircle2 className="w-3 h-3 shrink-0" />
              {expandedTrace && (
                <span dir="ltr" className="font-mono text-[9px] opacity-80">
                  [{tr.toolName} · {tr.approvalLevel}]
                </span>
              )}
              <span>{lang === "ar" ? tr.summaryAr : tr.summaryEn}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function EnterpriseProposalCard({
  proposal,
  onUpdated,
  onToast,
  onUndo,
  undoneIds,
  undoingId,
  requestFn = apiRequest,
}: {
  proposal: AiActionProposal;
  onUpdated: (updated: AiActionProposal) => void;
  onToast: (tone: "success" | "error" | "info", message: string) => void;
  onUndo: (undoId: string) => Promise<void>;
  undoneIds: Record<string, boolean>;
  undoingId: string | null;
  requestFn?: typeof apiRequest;
}) {
  const { lang, isRtl, t } = useI18n();
  const [reason, setReason] = useState("");
  const [confirmedCode, setConfirmedCode] = useState("");
  const [submitting, setSubmitting] = useState<"approve" | "edit-approve" | "reject" | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [isEditingArgs, setIsEditingArgs] = useState(false);
  const [editedArgsJson, setEditedArgsJson] = useState(() =>
    JSON.stringify(proposal.payload || {}, null, 2)
  );
  const [returnedUndoId, setReturnedUndoId] = useState<string | null>(() => {
    const p = proposal as AiActionProposal & { undoId?: string };
    const exec = proposal.executionResult as (AiActionProposal["executionResult"] & { undoId?: string }) | null;
    return exec?.undoId || p.undoId || null;
  });
  const [idemKey] = useState(() => generateIdempotencyKey());

  const isL4 = proposal.approvalLevel === "L4";
  const isExpired =
    proposal.status === "EXPIRED" ||
    (proposal.status === "PENDING" && new Date(proposal.expiresAt) <= new Date());
  const isPending = proposal.status === "PENDING" && !isExpired;
  const DiffArrow = isRtl ? ArrowLeft : ArrowRight;

  const validateL4 = () => {
    if (isL4 && proposal.reasonRequired && reason.trim().length < 4) {
      setLocalError(
        t(
          "يرجى كتابة مبرر واضح (4 أحرف على الأقل) قبل اعتماد العملية الحساسة.",
          "Please provide a clear justification (at least 4 characters) before approving."
        )
      );
      return false;
    }
    if (
      isL4 &&
      proposal.confirmationCodeRequired &&
      confirmedCode.trim().toUpperCase() !== proposal.targetCode.trim().toUpperCase()
    ) {
      setLocalError(
        t(
          `يرجى كتابة كود السجل للتأكيد الثانوي: ${proposal.targetCode}`,
          `Please type the exact record code to confirm: ${proposal.targetCode}`
        )
      );
      return false;
    }
    return true;
  };

  const handleApprove = async () => {
    setLocalError(null);
    if (!validateL4()) return;

    setSubmitting("approve");
    try {
      const res = await requestFn<{
        proposal: AiActionProposal & { undoId?: string };
        undoId?: string;
      }>(`/ai/proposals/${proposal.id}/approve`, {
        method: "POST",
        idempotencyKey: idemKey,
        body: {
          reason: reason.trim() || undefined,
          confirmedCode: confirmedCode.trim() || undefined,
        },
      });
      const nextUndoId =
        res.undoId ||
        res.proposal?.undoId ||
        (res.proposal?.executionResult as { undoId?: string } | null)?.undoId ||
        null;
      if (nextUndoId) setReturnedUndoId(nextUndoId);
      onUpdated(res.proposal);
      onToast(
        "success",
        lang === "ar"
          ? res.proposal.executionResult?.messageAr || "تم اعتماد وتنفيذ العملية بنجاح"
          : res.proposal.executionResult?.messageEn || "Action approved and executed"
      );
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : t("تعذر تنفيذ الاعتماد حالياً", "Unable to execute approval");
      setLocalError(msg);
      onToast("error", msg);
    } finally {
      setSubmitting(null);
    }
  };

  const handleEditAndApprove = async () => {
    setLocalError(null);
    if (!validateL4()) return;

    let parsedArgs: Record<string, unknown>;
    try {
      const parsed = JSON.parse(editedArgsJson);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        setLocalError(t("يجب أن تكون المعاملات كائن JSON صالح", "Args must be a valid JSON object"));
        return;
      }
      parsedArgs = parsed as Record<string, unknown>;
    } catch {
      setLocalError(t("صيغة JSON غير صالحة — يرجى المراجعة", "Invalid JSON syntax — please check"));
      return;
    }

    setSubmitting("edit-approve");
    try {
      const res = await requestFn<{
        proposal: AiActionProposal & { undoId?: string };
        undoId?: string;
      }>(`/ai/proposals/${proposal.id}/edit-and-approve`, {
        method: "POST",
        idempotencyKey: `${idemKey}-edit`,
        body: {
          args: parsedArgs,
          payload: parsedArgs,
          reason: reason.trim() || undefined,
          confirmedCode: confirmedCode.trim() || undefined,
        },
      });
      const nextUndoId =
        res.undoId ||
        res.proposal?.undoId ||
        (res.proposal?.executionResult as { undoId?: string } | null)?.undoId ||
        null;
      if (nextUndoId) setReturnedUndoId(nextUndoId);
      setIsEditingArgs(false);
      onUpdated(res.proposal);
      onToast(
        "success",
        lang === "ar"
          ? res.proposal.executionResult?.messageAr || "تم تعديل المعاملات واعتماد العملية"
          : res.proposal.executionResult?.messageEn || "Args modified and action executed"
      );
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : t("تعذر تعديل واعتماد العملية", "Unable to modify and approve");
      setLocalError(msg);
      onToast("error", msg);
    } finally {
      setSubmitting(null);
    }
  };

  const handleReject = async () => {
    setLocalError(null);
    setSubmitting("reject");
    try {
      const res = await requestFn<{ proposal: AiActionProposal }>(
        `/ai/proposals/${proposal.id}/reject`,
        {
          method: "POST",
          body: { reason: reason.trim() || undefined },
        }
      );
      setIsEditingArgs(false);
      onUpdated(res.proposal);
      onToast("info", t("تم رفض المقترح دون إجراء أي تعديل", "Proposal rejected with no changes"));
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : t("تعذر رفض المقترح", "Failed to reject proposal");
      setLocalError(msg);
    } finally {
      setSubmitting(null);
    }
  };

  const borderTone =
    proposal.status === "EXECUTED"
      ? "border-emerald-300 bg-emerald-50/40"
      : proposal.status === "REJECTED" || isExpired || proposal.status === "FAILED"
        ? "border-slate-200 bg-slate-50/80"
        : isL4
          ? "border-[#C9A227] bg-amber-50/40"
          : "border-[#0F766E]/45 bg-white";

  return (
    <div className={`mt-2.5 rounded-xl border-2 overflow-hidden shadow-xs ${borderTone}`}>
      {/* Header */}
      <div
        className={`px-3.5 py-2.5 border-b flex items-center justify-between gap-2 ${
          isL4
            ? "bg-amber-50 border-amber-200/80"
            : proposal.status === "EXECUTED"
              ? "bg-emerald-50 border-emerald-200/80"
              : "bg-[#F0FDFA] border-[#0F766E]/20"
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {isL4 ? (
            <ShieldAlert className="w-4 h-4 text-[#C9A227] shrink-0" />
          ) : (
            <ShieldCheck className="w-4 h-4 text-[#0F766E] shrink-0" />
          )}
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#0F2933] truncate">
              {lang === "ar" ? proposal.titleAr : proposal.titleEn}
            </div>
            <div className="text-[11px] text-slate-600 truncate">
              {lang === "ar" ? proposal.summaryAr : proposal.summaryEn}
            </div>
          </div>
        </div>
        <span
          dir="ltr"
          className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded shrink-0 ${
            isL4 ? "bg-[#C9A227]/25 text-[#0F2933]" : "bg-[#0F2933] text-white"
          }`}
        >
          {proposal.approvalLevel}
        </span>
      </div>

      {/* Diff & Inline Args Editor */}
      <div className="p-3 space-y-2.5">
        {proposal.diff && proposal.diff.length > 0 && (
          <div className="bg-white border border-slate-200/80 rounded-lg divide-y divide-slate-100">
            {proposal.diff.map((row, idx) => (
              <div key={idx} className="px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-500 font-semibold">
                  {lang === "ar" ? row.fieldAr : row.fieldEn}
                </span>
                <div className="flex items-center gap-2 font-medium">
                  <span className="text-slate-400 line-through">{row.before}</span>
                  <DiffArrow className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                  <span className="text-[#0F2933] font-bold">{row.after}</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {isPending && isEditingArgs && (
          <div className="space-y-1.5 rounded-lg border border-[#0F766E]/30 bg-[#F8FAFC] p-2.5">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#0F2933]">
              <span>{t("تعديل المعاملات قبل الاعتماد (JSON)", "Modify Args Inline (JSON)")}</span>
              <span dir="ltr" className="font-mono text-[10px] text-[#0F766E]">
                {proposal.toolName}
              </span>
            </div>
            <textarea
              dir="ltr"
              rows={5}
              value={editedArgsJson}
              onChange={(e) => setEditedArgsJson(e.target.value)}
              className="w-full font-mono text-[11px] bg-white border border-slate-300 rounded-lg p-2 text-[#0F2933] focus:outline-none focus:border-[#0F766E]"
            />
          </div>
        )}

        {isPending && isL4 && (
          <div className="space-y-2 pt-1">
            <div className="text-[11px] font-semibold text-amber-900 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-[#C9A227]" />
              <span>
                {t(
                  "عملية حساسة (Level 4): تتطلب توثيق المبرر وتأكيد كود السجل قبل التنفيذ.",
                  "Sensitive Operation (Level 4): Requires justification and record code confirmation."
                )}
              </span>
            </div>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("اكتب سبب ومبرر تنفيذ هذه العملية...", "Enter mandatory justification reason...")}
              className="w-full text-xs bg-white border border-amber-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#C9A227]/40"
            />
            {proposal.confirmationCodeRequired && (
              <input
                type="text"
                dir="ltr"
                value={confirmedCode}
                onChange={(e) => setConfirmedCode(e.target.value)}
                placeholder={t(
                  `للتأكيد اكتب الكود: ${proposal.targetCode}`,
                  `Type ${proposal.targetCode} to confirm`
                )}
                className="w-full text-xs font-mono bg-white border border-amber-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#C9A227]/40"
              />
            )}
          </div>
        )}

        {localError && (
          <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
            {localError}
          </div>
        )}

        {/* Enterprise Three-Option Rule: Approve | Modify Args & Approve | Reject */}
        {isPending ? (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {isEditingArgs ? (
              <>
                <button
                  type="button"
                  disabled={submitting !== null}
                  onClick={() => void handleEditAndApprove()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold text-[#0F2933] bg-[#C9A227] hover:bg-[#b8921f] transition-colors cursor-pointer disabled:opacity-60"
                >
                  {submitting === "edit-approve" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>{t("حفظ واعتماد", "Save & Approve")}</span>
                </button>
                <button
                  type="button"
                  disabled={submitting !== null}
                  onClick={() => setIsEditingArgs(false)}
                  className="px-3 py-2 rounded-lg text-xs font-semibold border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  {t("رجوع", "Back")}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={submitting !== null}
                  onClick={() => void handleApprove()}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold text-white transition-colors cursor-pointer disabled:opacity-60 ${
                    isL4
                      ? "bg-[#C9A227] text-[#0F2933] hover:bg-[#b8921f]"
                      : "bg-[#0F766E] hover:bg-[#0D655E]"
                  }`}
                >
                  {submitting === "approve" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  <span>{t("اعتماد", "Approve")}</span>
                </button>
                <button
                  type="button"
                  disabled={submitting !== null}
                  onClick={() => setIsEditingArgs(true)}
                  className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg text-xs font-bold border border-[#0F2933]/25 bg-[#F8FAFC] text-[#0F2933] hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <Edit3 className="w-3.5 h-3.5 text-[#0F766E]" />
                  <span>{t("تعديل واعتماد", "Modify & Approve")}</span>
                </button>
                <button
                  type="button"
                  disabled={submitting !== null}
                  onClick={() => void handleReject()}
                  className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg text-xs font-semibold border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer disabled:opacity-60"
                >
                  {submitting === "reject" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5" />
                  )}
                  <span>{t("رفض", "Reject")}</span>
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
            {proposal.status === "EXECUTED" ? (
              <div className="flex items-center gap-1.5 text-emerald-800 font-semibold">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {lang === "ar"
                    ? proposal.executionResult?.messageAr || "تم التنفيذ والتوثيق"
                    : proposal.executionResult?.messageEn || "Executed & Audited"}
                </span>
              </div>
            ) : proposal.status === "REJECTED" ? (
              <div className="flex items-center gap-1.5 text-slate-600 font-medium">
                <XCircle className="w-4 h-4 shrink-0" />
                <span>{t("تم رفض العملية دون تنفيذ", "Rejected — no changes made")}</span>
              </div>
            ) : isExpired ? (
              <div className="flex items-center gap-1.5 text-slate-500 font-medium">
                <Clock className="w-4 h-4 shrink-0" />
                <span>{t("انتهت صلاحية المقترح", "Proposal expired")}</span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-rose-700 font-medium">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{t("تعذر التنفيذ", "Execution failed")}</span>
              </div>
            )}

            <div className="flex items-center gap-2">
              {proposal.status === "EXECUTED" && returnedUndoId && (
                <button
                  type="button"
                  disabled={Boolean(undoneIds[returnedUndoId]) || undoingId === returnedUndoId}
                  onClick={() => void onUndo(returnedUndoId)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-60 ${
                    undoneIds[returnedUndoId]
                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                      : "bg-[#0F2933] text-[#C9A227] hover:bg-[#173A47]"
                  }`}
                >
                  {undoingId === returnedUndoId ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <RotateCcw className="w-3 h-3" />
                  )}
                  <span>
                    {undoneIds[returnedUndoId]
                      ? t("تم التراجع", "Rolled Back")
                      : t("تراجع فوري (Undo)", "1-Click Undo")}
                  </span>
                </button>
              )}

              {proposal.executionResult?.auditSequenceNumber && (
                <span className="font-mono text-[10px] text-slate-500" dir="ltr">
                  Audit #{toLatinDigits(String(proposal.executionResult.auditSequenceNumber))}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function AiAssistantDrawer({
  open,
  onOpenChange,
  floatingHidden = false,
  floatingDisabledByPolicy = false,
  onFloatingHiddenChange,
  user,
  activeSection,
  subViewLabel,
  isOffline,
  onNavigate,
  onToast,
  onSessionExpired,
  embedded = false,
  requestFn = apiRequest,
  managerElevated = true,
  initialWorkspaceSection = "chat",
  headerExtra,
  externalDraft = null,
}: AiAssistantDrawerProps) {
  const reqFn = requestFn;
  const reqFnRef = useRef(reqFn);
  reqFnRef.current = reqFn;
  const isElevatedManager = Boolean(managerElevated || user.isOfficeOwner);
  const { lang, isRtl, t } = useI18n();

  const [expanded, setExpanded] = useState(embedded);
  const [showHistory, setShowHistory] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [threads, setThreads] = useState<AiThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [proposalsById, setProposalsById] = useState<Record<string, AiActionProposal>>({});
  const [pendingCount, setPendingCount] = useState(0);
  const [usage, setUsage] = useState<AiUsageSummary | null>(null);

  const [modelTier, setModelTier] = useState<AiModelTier>("general");
  const [engineMode, setEngineMode] = useState<"OFFLINE_LOCAL" | "CUSTOM_MULTI_MODEL">(() => {
    try {
      const saved = typeof window !== "undefined" ? window.localStorage.getItem("wasit_ai_engine_mode_v1") : null;
      return saved === "OFFLINE_LOCAL" ? "OFFLINE_LOCAL" : "CUSTOM_MULTI_MODEL";
    } catch {
      return "CUSTOM_MULTI_MODEL";
    }
  });
  const handleEngineModeChange = (nextMode: "OFFLINE_LOCAL" | "CUSTOM_MULTI_MODEL") => {
    setEngineMode(nextMode);
    try {
      window.localStorage.setItem("wasit_ai_engine_mode_v1", nextMode);
    } catch {
      // ignore storage errors
    }
  };
  const [persona, setPersona] = useState<AiAssistantPersona>("operations");
  const [workspaceSection, setWorkspaceSection] = useState<BotControlCenterSection>(initialWorkspaceSection);
  useEffect(() => {
    setWorkspaceSection(initialWorkspaceSection);
  }, [initialWorkspaceSection]);
  const [hoverTasksEnabled, setHoverTasksEnabled] = useState<boolean>(() =>
    readBotHoverTasksEnabled()
  );
  useEffect(() => {
    const syncHoverPref = () => setHoverTasksEnabled(readBotHoverTasksEnabled());
    window.addEventListener(HOVER_TASKS_PREF_EVENT, syncHoverPref);
    window.addEventListener("storage", syncHoverPref);
    return () => {
      window.removeEventListener(HOVER_TASKS_PREF_EVENT, syncHoverPref);
      window.removeEventListener("storage", syncHoverPref);
    };
  }, []);
  const canManageControlCenter = Boolean(isElevatedManager || user.permissions.includes("office:manage"));
  const [waInitialQuery, setWaInitialQuery] = useState<string>("");
  const handleSettingsClose = useCallback(() => setSettingsOpen(false), []);
  const handleSettingsUpdated = useCallback((nextUsage?: AiUsageSummary) => {
    if (nextUsage) setUsage(nextUsage);
  }, []);

  useEffect(() => {
    const canEdit = Boolean(
      isElevatedManager ||
        user.permissions.includes("assistant:settings:manage") ||
        user.permissions.includes("office:manage")
    );
    if (!open || !canEdit) return;
    reqFnRef.current<{ config?: { engineMode?: "OFFLINE_LOCAL" | "CUSTOM_MULTI_MODEL" } }>("/ai/engine-config")
      .then((res) => {
        if (res?.config?.engineMode) {
          setEngineMode(res.config.engineMode);
        }
      })
      .catch(() => {});
  }, [open, user, isElevatedManager]);
  const [drawerTasks, setDrawerTasks] = useState<BotEmployeeTask[]>([]);
  const [loadingTasks, setLoadingTasks] = useState(false);

  const loadDrawerTasks = useCallback(async () => {
    setLoadingTasks(true);
    try {
      const res = await reqFnRef.current<{ tasks?: BotEmployeeTask[] }>("/bot/tasks");
      setDrawerTasks(res.tasks || []);
    } catch {
      // non-fatal
    } finally {
      setLoadingTasks(false);
    }
  }, []);

  const [draft, setDraft] = useState("");
  const lastExternalDraftNonceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!externalDraft || !externalDraft.text) return;
    if (lastExternalDraftNonceRef.current === externalDraft.nonce) return;
    lastExternalDraftNonceRef.current = externalDraft.nonce;
    setWorkspaceSection("chat");
    setDraft(externalDraft.text);
    window.setTimeout(() => composerRef.current?.focus(), 80);
  }, [externalDraft]);
  const [sending, setSending] = useState(false);
  const [loadingThreads, setLoadingThreads] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Voice recording & transcription state (16kHz PCM WAV -> gemini-3.5-transcribe)
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const voiceRecorderRef = useRef<VoiceRecorderController | null>(null);
  const recordingActiveRef = useRef(false);
  const timerIntervalRef = useRef<number | null>(null);

  // Context ribbon pinning & module switch awareness
  const [pinnedSection, setPinnedSection] = useState<SectionKey>(activeSection);
  const [isContextPinned, setIsContextPinned] = useState(false);

  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const effectiveSection = isContextPinned ? pinnedSection : activeSection;
  const hasSectionChangedWhilePinned = isContextPinned && pinnedSection !== activeSection;

  const hasPerm = useCallback(
    (code: string) => isElevatedManager || user.permissions.includes(code as never),
    [isElevatedManager, user]
  );

  // Authoritative per-user permission, masking & regional scope envelope
  const assignedCountry = useMemo(() => {
    if (isElevatedManager) return null;
    if (user.countryScopedAccess && user.delegateCountry?.trim()) {
      return user.delegateCountry.trim();
    }
    return usage?.assignedCountry || null;
  }, [isElevatedManager, user, usage?.assignedCountry]);

  const maskFinancials = !isElevatedManager && Boolean(user.fieldMasking?.hideFinancialAmounts);
  const maskPhones = !isElevatedManager && Boolean(user.fieldMasking?.hideClientPhones);
  const maskSponsorDetails = !isElevatedManager && Boolean(user.fieldMasking?.hideSponsorDetails);

  const canManageSettings = Boolean(
    usage?.canManageSettings ??
      (isElevatedManager ||
        hasPerm("assistant:settings:manage") ||
        hasPerm("office:manage"))
  );

  const canSendToReports = Boolean(
    usage?.canSendToReports ??
      (isElevatedManager || hasPerm("reports:letterhead:manage"))
  );

  const userEnvelope = useMemo<UserAssistantEnvelope>(
    () => ({
      isOfficeOwner: isElevatedManager,
      permissions: user.permissions as string[],
      assignedCountry,
      maskFinancials,
      maskPhones,
      maskSponsorDetails,
    }),
    [isElevatedManager, user.permissions, assignedCountry, maskFinancials, maskPhones, maskSponsorDetails]
  );

  const activeScopeLabel = useMemo(() => {
    if (lang === "ar" && usage?.scopeLabelAr) return usage.scopeLabelAr;
    if (lang === "en" && usage?.scopeLabelEn) return usage.scopeLabelEn;
    return buildUserScopeLabel(userEnvelope, lang);
  }, [lang, usage?.scopeLabelAr, usage?.scopeLabelEn, userEnvelope]);

  const allowedPersonaOptions = useMemo(() => {
    return PERSONA_OPTIONS.filter((p) => {
      if (p.id === "operations") return true;
      if (p.id === "matcher") {
        return (
          (hasPerm("candidates:view") || hasPerm("candidates:manage")) &&
          (hasPerm("requests:view") || hasPerm("requests:manage"))
        );
      }
      if (p.id === "auditor") {
        return (!maskFinancials && (hasPerm("finance:view") || hasPerm("reports:view"))) || hasPerm("audit:view");
      }
      if (p.id === "communications") {
        return (
          hasPerm("customers:view") ||
          hasPerm("customers:manage") ||
          hasPerm("external:procedures:view") ||
          hasPerm("external:procedures:manage")
        );
      }
      return false;
    });
  }, [hasPerm, maskFinancials]);

  useEffect(() => {
    if (!allowedPersonaOptions.some((p) => p.id === persona)) {
      setPersona("operations");
    }
  }, [allowedPersonaOptions, persona]);

  const handleSendToReports = useCallback(
    (title: string, body: string) => {
      if (!canSendToReports) return;
      setPendingOfficialReportDraft({
        title,
        subject: title,
        bodyText: body,
      });
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(`${title}\n\n${body}`).catch(() => {});
      }
      onNavigate("reports");
      if (expanded) setExpanded(false);
      onToast(
        "success",
        t(
          "تم تجهيز المسودة ونقلك إلى محرر التقارير الرسمية",
          "Draft prepared and opened in Official Reports Editor"
        )
      );
    },
    [canSendToReports, expanded, onNavigate, onToast, t]
  );

  const cleanupRecordingStream = useCallback(() => {
    recordingActiveRef.current = false;
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (voiceRecorderRef.current) {
      voiceRecorderRef.current.cancel();
      voiceRecorderRef.current = null;
    }
    setIsRecording(false);
    setRecordingSeconds(0);
    setAudioLevel(0);
  }, []);

  useEffect(() => {
    return () => cleanupRecordingStream();
  }, [cleanupRecordingStream]);

  const onSessionExpiredRef = useRef(onSessionExpired);
  onSessionExpiredRef.current = onSessionExpired;

  const fetchThreadsList = useCallback(async () => {
    setLoadingThreads(true);
    try {
      const res = await reqFnRef.current<{
        threads: AiThread[];
        pendingProposalsCount: number;
        usage: AiUsageSummary;
      }>("/ai/threads");
      setThreads(res.threads);
      setPendingCount(res.pendingProposalsCount);
      setUsage(res.usage);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSessionExpiredRef.current?.();
      }
    } finally {
      setLoadingThreads(false);
    }
  }, []);

  const loadThread = useCallback(
    async (threadId: string) => {
      setErrorBanner(null);
      try {
        const res = await reqFnRef.current<{
          thread: AiThread;
          messages: AiMessage[];
          proposals: AiActionProposal[];
        }>(`/ai/threads/${threadId}`);
        setActiveThreadId(res.thread.id);
        setMessages(res.messages);
        if (res.thread.modelTier) setModelTier(res.thread.modelTier);
        if (res.thread.persona) setPersona(res.thread.persona);
        const map: Record<string, AiActionProposal> = {};
        for (const p of res.proposals) map[p.id] = p;
        setProposalsById(map);
        setShowHistory(false);
      } catch (err) {
        const msg =
          err instanceof ApiError ? err.message : t("تعذر تحميل المحادثة", "Failed to load thread");
        setErrorBanner(msg);
      }
    },
    [t]
  );

  useEffect(() => {
    void fetchThreadsList();
  }, [fetchThreadsList]);

  useEffect(() => {
    if (open) {
      void fetchThreadsList();
      if (!embedded) {
        setTimeout(() => composerRef.current?.focus(), 140);
      }
    }
  }, [open, embedded, fetchThreadsList]);

  useEffect(() => {
    if (!isContextPinned) {
      setPinnedSection(activeSection);
    }
  }, [activeSection, isContextPinned]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  useEffect(() => {
    if (!open || embedded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onOpenChange(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, embedded, onOpenChange]);

  const stopAndTranscribe = useCallback(async () => {
    if (!recordingActiveRef.current || !voiceRecorderRef.current) return;
    recordingActiveRef.current = false;

    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }

    const recorder = voiceRecorderRef.current;
    voiceRecorderRef.current = null;
    setIsRecording(false);
    setRecordingSeconds(0);
    setAudioLevel(0);

    let captured;
    try {
      captured = await recorder.stop();
    } catch {
      captured = null;
    }

    if (!captured || captured.blob.size < 256) {
      setErrorBanner(
        t(
          "التسجيل قصير جداً أو فارغ، يرجى التحدث بوضوح ثم الضغط على «إيقاف وتفريغ».",
          "Recording was too short or empty. Please speak clearly and tap Stop & Transcribe."
        )
      );
      return;
    }

    // Warn immediately if the microphone produced pure silence (muted OS mic / wrong device)
    if (captured.peakLevel < 0.0015 && captured.durationSec >= 0.5) {
      setErrorBanner(
        t(
          "لم يلتقط الميكروفون أي إشارة صوتية. يرجى التأكد من أن الميكروفون غير مكتوم في إعدادات الجهاز أو المتصفح ثم المحاولة مجدداً.",
          "No audio signal was detected from your microphone. Please check that your mic is not muted in system or browser settings and try again."
        )
      );
      return;
    }

    setTranscribing(true);
    try {
      const audioBase64 = await blobToBase64(captured.blob);
      const res = await reqFnRef.current<{
        text: string;
        model: string;
        usage?: AiUsageSummary;
      }>("/ai/transcribe", {
        method: "POST",
        body: {
          audioBase64,
          mimeType: captured.mimeType,
          language: lang,
        },
      });

      if (res.usage) setUsage(res.usage);

      if (res.text && res.text.trim()) {
        setDraft((prev) => (prev.trim() ? `${prev.trim()} ${res.text.trim()}` : res.text.trim()));
        onToast(
          "success",
          t("تم تحويل الصوت إلى نص بنجاح", "Audio transcribed successfully")
        );
        setTimeout(() => composerRef.current?.focus(), 60);
      } else {
        const noSpeechMsg = t(
          "لم يتم التقاط كلام واضح في التسجيل. حاول التحدث بصوت أوضح قرب الميكروفون.",
          "No clear speech detected in the recording. Please try speaking closer to the microphone."
        );
        setErrorBanner(noSpeechMsg);
        onToast("info", noSpeechMsg);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSessionExpired?.();
      }
      const msg =
        err instanceof ApiError
          ? err.message
          : t("تعذر تفريغ التسجيل الصوتي حالياً", "Unable to transcribe audio right now");
      setErrorBanner(msg);
      onToast("error", msg);
    } finally {
      setTranscribing(false);
    }
  }, [lang, onSessionExpired, onToast, t]);

  const startVoiceRecording = async () => {
    if (isRecording || transcribing || isOffline) return;
    setErrorBanner(null);

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setErrorBanner(
        t(
          "المتصفح الحالي أو الاتصال غير الآمن لا يدعم التسجيل الصوتي عبر الميكروفون.",
          "Your current browser or connection does not support microphone audio recording."
        )
      );
      return;
    }

    try {
      const recorder = new VoiceRecorderController();
      voiceRecorderRef.current = recorder;
      await recorder.start((lvl) => setAudioLevel(lvl));

      recordingActiveRef.current = true;
      setIsRecording(true);
      setRecordingSeconds(0);
      timerIntervalRef.current = window.setInterval(() => {
        setRecordingSeconds((sec) => {
          if (sec >= 119) {
            void stopAndTranscribe();
            return 120;
          }
          return sec + 1;
        });
      }, 1000);
    } catch (err) {
      cleanupRecordingStream();
      setErrorBanner(describeMicrophoneError(err, lang));
    }
  };

  const cancelVoiceRecording = () => {
    cleanupRecordingStream();
  };

  // Dynamic Per-User Permission & Regional Scope Quick Prompts (Zero Overreach)
  const quickPrompts = useMemo<QuickPrompt[]>(() => {
    const prompts: QuickPrompt[] = [];
    const canCand = hasPerm("candidates:view") || hasPerm("candidates:manage");
    const canProc =
      hasPerm("external:procedures:view") ||
      hasPerm("external:procedures:manage") ||
      hasPerm("external:view");
    const canReq = hasPerm("requests:view") || hasPerm("requests:manage");
    const canFin = !maskFinancials && (hasPerm("finance:view") || hasPerm("reports:view"));

    // Specialized regional delegate prompts (e.g. Philippines/Kenya CV & Procedures delegate)
    if (assignedCountry) {
      if (canProc) {
        prompts.push({
          labelAr: `فحص تأخيرات إجراءات ${assignedCountry}`,
          labelEn: `Check ${assignedCountry} procedure delays`,
          promptAr: `هل توجد ملفات إجراءات خارجية متأخرة لمرشحي ${assignedCountry} تحتاج متابعة اليوم؟`,
          promptEn: `Are there any delayed external procedures for ${assignedCountry} candidates today?`,
        });
      }
      if (canCand) {
        prompts.push(
          {
            labelAr: "دليل رفع السيرة الذاتية والبيانات الإلزامية",
            labelEn: "CV upload & required fields guide",
            promptAr: "كيف أرفع سيرة ذاتية جديدة لمرشح وما البيانات الإلزامية لقبول الملف؟",
            promptEn: "How do I upload a new candidate CV and what fields are mandatory?",
          },
          {
            labelAr: `ملخص مرشحي ${assignedCountry} المتاحين`,
            labelEn: `Available ${assignedCountry} candidates`,
            promptAr: `اعرض ملخص مرشحي ${assignedCountry} المتاحين حالياً وحالة الفحص الطبي لكل منهم.`,
            promptEn: `Summarize currently available ${assignedCountry} candidates and their medical status.`,
          }
        );
      }
      if (canReq && prompts.length < 4) {
        prompts.push({
          labelAr: `الطلبات المفتوحة لنطاق ${assignedCountry}`,
          labelEn: `Open requests for ${assignedCountry}`,
          promptAr: `ما الطلبات المفتوحة المرتبطة بمرشحي ${assignedCountry} حالياً؟`,
          promptEn: `Which open requests are currently linked to ${assignedCountry}?`,
        });
      }
      if (prompts.length < 4) {
        prompts.push({
          labelAr: "تذكيراتي وتنبيهاتي النشطة",
          labelEn: "My active reminders & alerts",
          promptAr: "اعرض تذكيراتي النشطة وتنبيهاتي غير المقروءة.",
          promptEn: "Show my active reminders and unread alerts.",
        });
      }
      return prompts.slice(0, 4);
    }

    // Section-aware + strictly permission-gated prompts for office staff
    if (effectiveSection === "candidates" && canCand) {
      prompts.push(
        {
          labelAr: "المرشحون المتاحون للمطابقة",
          labelEn: "Available candidates",
          promptAr: "اعرض جميع المرشحين المتاحين للمطابقة حالياً مع أعمارهم ورواتبهم.",
          promptEn: "List all candidates currently available for matching with age and salary.",
        },
        {
          labelAr: "دليل رفع السيرة الذاتية والفحص الطبي",
          labelEn: "CV upload & medical guide",
          promptAr: "كيف أرفع سيرة ذاتية جديدة لمرشح وما البيانات الإلزامية لقبول الملف؟",
          promptEn: "How do I upload a new candidate CV and what fields are mandatory?",
        }
      );
    } else if (effectiveSection === "requests" && canReq) {
      prompts.push(
        {
          labelAr: "الطلبات ذات الكميات غير المغطاة (RUQ)",
          labelEn: "Unfilled requests (RUQ)",
          promptAr: "ما طلبات الاستقدام التي ما زالت تحتوي على كميات متبقية غير مغطاة (RUQ)؟",
          promptEn: "Which recruitment requests still have remaining unfilled quantity (RUQ > 0)?",
        },
        ...(canCand
          ? [
              {
                labelAr: "ترشيح أفضل المرشحين لطلب مفتوح",
                labelEn: "Recommend matches for open request",
                promptAr: "شغّل محرك المطابقة ورشّح أفضل المرشحين لأول طلب مفتوح غير مكتمل.",
                promptEn: "Run the matching engine and recommend the best candidates for the first open request.",
              },
            ]
          : [])
      );
    } else if (effectiveSection === "procedures" && canProc) {
      prompts.push(
        {
          labelAr: "الملفات المتأخرة عن التحديث",
          labelEn: "Delayed procedures",
          promptAr: "اعرض جميع ملفات الإجراءات الخارجية المتأخرة عن التحديث حالياً.",
          promptEn: "Show all delayed external recruitment procedures right now.",
        },
        {
          labelAr: "ملخص مراحل الإجراءات النشطة",
          labelEn: "Active procedures summary",
          promptAr: "لخّص حالة جميع الإجراءات الخارجية النشطة وأرقام التأشيرات الصادرة.",
          promptEn: "Summarize all active external procedures and issued visa numbers.",
        }
      );
    } else if (effectiveSection === "finance" && canFin) {
      prompts.push({
        labelAr: "الملخص المالي والفواتير المتبقية",
        labelEn: "Finance & unpaid invoices",
        promptAr: "اعرض الملخص المالي التشغيلي والفواتير غير المسددة بالكامل.",
        promptEn: "Show the operational finance summary and unpaid invoices.",
      });
    }

    if (prompts.length < 4 && canProc) {
      prompts.push({
        labelAr: "فحص حالات التأخير اليوم",
        labelEn: "Check today's delays",
        promptAr: "هل توجد ملفات إجراءات خارجية متأخرة تحتاج متابعة عاجلة اليوم؟",
        promptEn: "Are there any delayed external procedures needing urgent follow-up today?",
      });
    }
    if (prompts.length < 4 && canReq) {
      prompts.push({
        labelAr: "الطلبات المفتوحة وكمياتها",
        labelEn: "Open requests & quantities",
        promptAr: "لخّص طلبات الاستقدام المفتوحة ووضح الكميات المتبقية لكل طلب.",
        promptEn: "Summarize open recruitment requests and remaining quantities.",
      });
    }
    if (prompts.length < 4 && canCand && !canReq) {
      prompts.push({
        labelAr: "المرشحون المتاحون ودليل السير الذاتية",
        labelEn: "Available candidates & CV guide",
        promptAr: "اعرض المرشحين المتاحين حالياً مع حالة الفحص الطبي لكل مرشح.",
        promptEn: "Show currently available candidates and their medical status.",
      });
    }
    if (prompts.length < 4 && canFin) {
      prompts.push({
        labelAr: "ملخص الفائض والتحصيل المالي",
        labelEn: "Financial surplus snapshot",
        promptAr: "قدّم لي ملخصاً مالياً سريعاً لإجمالي المفوتر والمحصّل والفائض التشغيلي.",
        promptEn: "Give me a quick financial snapshot of invoiced, collected, and net surplus.",
      });
    }
    if (prompts.length < 4) {
      prompts.push({
        labelAr: "تذكيراتي وتنبيهاتي النشطة",
        labelEn: "My reminders & alerts",
        promptAr: "اعرض تذكيراتي النشطة وتنبيهاتي غير المقروءة.",
        promptEn: "Show my active reminders and unread alerts.",
      });
    }

    const seen = new Set<string>();
    return prompts
      .filter((p) => {
        if (seen.has(p.labelAr)) return false;
        seen.add(p.labelAr);
        return true;
      })
      .slice(0, 4);
  }, [assignedCountry, effectiveSection, hasPerm, maskFinancials]);

  const handleNewChat = () => {
    const prevId = activeThreadId;
    if (prevId && !isOffline) {
      void reqFnRef.current("/bot/conversations/new", {
        method: "POST",
        body: { previousThreadId: prevId },
      }).catch(() => {});
    }
    setActiveThreadId(null);
    setMessages([]);
    setProposalsById({});
    setErrorBanner(null);
    setShowHistory(false);
    setWorkspaceSection("chat");
    setTimeout(() => composerRef.current?.focus(), 60);
  };

  const handleDeleteThread = async (threadId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await reqFnRef.current(`/ai/threads/${threadId}`, { method: "DELETE" });
      setThreads((prev) => prev.filter((tItem) => tItem.id !== threadId));
      if (activeThreadId === threadId) {
        handleNewChat();
      }
      onToast("info", t("تم حذف المحادثة", "Conversation deleted"));
    } catch {
      onToast("error", t("تعذر حذف المحادثة", "Failed to delete conversation"));
    }
  };

  const appendClientOfflineFallback = useCallback(
    (userMsg: AiMessage, rawText: string) => {
      const offlineRes = buildClientOfflineFallbackAnswer(rawText, userEnvelope, lang);
      const localAssistantMsg: AiMessage = {
        id: `local-${Date.now()}`,
        threadId: activeThreadId || "offline-local",
        role: "ASSISTANT",
        content: offlineRes.content,
        contextSection: effectiveSection,
        modelUsed: offlineRes.responseMode === "policy_refusal" ? "wasit-policy-guard" : "wasit-local-kb",
        responseMode: offlineRes.responseMode,
        kbMatchId: offlineRes.kbMatchId,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev.filter((m) => m.id !== userMsg.id), userMsg, localAssistantMsg]);
    },
    [activeThreadId, effectiveSection, lang, userEnvelope]
  );

  const sendMessage = async (overrideText?: string) => {
    const textToSend = (overrideText ?? draft).trim();
    if (!textToSend || sending) return;

    setErrorBanner(null);
    const optimisticUserMsg: AiMessage = {
      id: `temp-${Date.now()}`,
      threadId: activeThreadId || "pending",
      role: "USER",
      content: textToSend,
      contextSection: effectiveSection,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);
    if (!overrideText) setDraft("");

    // Zero-failure seamless offline mode: answer immediately via permission-scoped Knowledge Base
    if (isOffline) {
      appendClientOfflineFallback(optimisticUserMsg, textToSend);
      return;
    }

    setSending(true);
    try {
      const res = await reqFnRef.current<{
        thread: AiThread;
        userMessage: AiMessage;
        assistantMessage: AiMessage;
        proposals: AiActionProposal[];
        usage: AiUsageSummary;
      }>("/ai/messages", {
        method: "POST",
        body: {
          threadId: activeThreadId || undefined,
          message: textToSend,
          language: lang,
          modelTier,
          engineMode,
          persona,
          contextPointer: {
            section: effectiveSection,
            subView: effectiveSection === activeSection ? subViewLabel : null,
            language: lang,
          },
        },
      });

      setActiveThreadId(res.thread.id);
      setUsage(res.usage);
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticUserMsg.id),
        res.userMessage,
        res.assistantMessage,
      ]);

      if (res.proposals.length > 0) {
        setProposalsById((prev) => {
          const next = { ...prev };
          for (const p of res.proposals) next[p.id] = p;
          return next;
        });
        setPendingCount((c) => c + res.proposals.length);
      }

      setThreads((prev) => {
        const without = prev.filter((item) => item.id !== res.thread.id);
        return [res.thread, ...without];
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setMessages((prev) => prev.filter((m) => m.id !== optimisticUserMsg.id));
        if (!overrideText) setDraft(textToSend);
        setErrorBanner(
          t(
            "انتهت صلاحية الجلسة. تم الاحتفاظ بنص رسالتك — يرجى إعادة تسجيل الدخول.",
            "Session expired. Your draft has been preserved — please sign in again."
          )
        );
        onSessionExpired?.();
      } else if (err instanceof ApiError && err.status === 429) {
        setMessages((prev) => prev.filter((m) => m.id !== optimisticUserMsg.id));
        if (!overrideText) setDraft(textToSend);
        setErrorBanner(err.message);
      } else {
        // Zero-failure seamless fallback to built-in permission-scoped Knowledge Base (NO dead-end error banner!)
        appendClientOfflineFallback(optimisticUserMsg, textToSend);
      }
    } finally {
      setSending(false);
    }
  };

  const [undoneIds, setUndoneIds] = useState<Record<string, boolean>>({});
  const [undoingId, setUndoingId] = useState<string | null>(null);

  const handleUndo = useCallback(
    async (undoId: string) => {
      if (!undoId || undoneIds[undoId] || undoingId) return;
      setUndoingId(undoId);
      try {
        const res = await reqFnRef.current<{
          success?: boolean;
          messageAr?: string;
          messageEn?: string;
        }>(`/ai/undo/${undoId}`, { method: "POST" });
        setUndoneIds((prev) => ({ ...prev, [undoId]: true }));
        onToast(
          "success",
          lang === "ar"
            ? res?.messageAr || "تم التراجع عن العملية واستعادة الحالة السابقة بنجاح"
            : res?.messageEn || "Action rolled back and previous state restored"
        );
      } catch (err) {
        const msg =
          err instanceof ApiError
            ? err.message
            : t("تعذر التراجع عن العملية", "Failed to roll back action");
        onToast("error", msg);
      } finally {
        setUndoingId(null);
      }
    },
    [lang, onToast, t, undoneIds, undoingId]
  );

  const handleAgenticQuickAction = useCallback(
    (action: (typeof AGENTIC_QUICK_ACTIONS)[number]) => {
      const prompt = lang === "ar" ? action.promptAr : action.promptEn;
      if (action.autoSend) {
        void sendMessage(prompt);
        return;
      }
      setDraft(prompt);
      setTimeout(() => composerRef.current?.focus(), 60);
    },
    [lang]
  );

  const handleProposalUpdated = (updated: AiActionProposal) => {
    setProposalsById((prev) => ({ ...prev, [updated.id]: updated }));
    if (updated.status !== "PENDING") {
      setPendingCount((c) => Math.max(0, c - 1));
    }
  };

  const sectionInfo = SECTION_LABELS[effectiveSection] || SECTION_LABELS.dashboard;

  return (
    <>
      {/* Global Floating WASIT AI Launcher (draggable across screen, drag down to trash or click × to hide) */}
      {!embedded && (
        <FloatingAiRobotLauncher
          visible={!open && !floatingHidden && !floatingDisabledByPolicy}
          isRtl={isRtl}
          pendingCount={pendingCount}
          t={t}
          isOffline={isOffline}
          userName={user.fullName}
          onNavigate={onNavigate}
          onToast={onToast}
          onOpenChat={() => onOpenChange(true)}
          onHide={() => {
            onFloatingHiddenChange?.(true);
            onToast(
              "info",
              t(
                "تم إخفاء الأيقونة العائمة — يمكنك فتح المساعد من «مساعد وسيط» بالأعلى أو إظهارها من داخل رأس المساعد",
                "Floating icon hidden — open from 'WASIT AI' in the top bar or re-enable it from the assistant header"
              )
            );
          }}
        />
      )}

      {/* Docked Contextual Side Drawer + Expandable Workspace (or Embedded Dev Console Workspace) */}
      {open && (
        <div
          className={
            embedded
              ? "w-full h-[780px] min-h-[640px] flex rounded-2xl overflow-hidden border border-slate-200 shadow-xs"
              : "fixed inset-0 z-50 flex print:hidden no-print pointer-events-none"
          }
          {...(embedded
            ? {}
            : { "aria-modal": true, role: "dialog" })}
          aria-label={t("مساعد وسيط الذكي", "WASIT AI Assistant")}
        >
          {!embedded && (
            <div
              className={`flex-1 pointer-events-auto transition-opacity ${
                expanded ? "bg-[#0F2033]/45 backdrop-blur-[1px]" : "bg-[#0F2033]/20 lg:bg-transparent"
              }`}
              onClick={() => onOpenChange(false)}
            />
          )}

          <aside
            className={
              embedded
                ? "w-full h-full bg-[#F2F5F8] flex flex-col"
                : `pointer-events-auto h-full bg-[#F2F5F8] border-s border-slate-200 shadow-2xl flex flex-col transition-all duration-200 ${
                    expanded
                      ? "w-full max-w-[920px]"
                      : "w-full sm:w-[440px] max-w-[100vw]"
                  }`
            }
          >
            {/* Header Bar (#17243A Deep Navy) */}
            <div className="bg-[#17243A] text-white px-4 py-3 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <WasitRobotAvatar
                  variant="badge"
                  alt={t("مساعد وسيط الذكي", "WASIT AI")}
                  className="w-10 h-10 shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold leading-tight truncate">
                    {t("مساعد وسيط الذكي", "WASIT AI Assistant")}
                  </div>
                  <div className="text-[11px] text-teal-200/90 truncate mt-0.5">
                    {t("ذكاء تشغيلي متعدد النماذج + إدخال صوتي", "Multi-Model Ops AI + Voice Input")}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {headerExtra}
                {!embedded && !floatingDisabledByPolicy && !floatingHidden && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = !hoverTasksEnabled;
                      setHoverTasksEnabled(next);
                      writeBotHoverTasksEnabled(next);
                      onToast(
                        "info",
                        next
                          ? t("تم تفعيل فتح قائمة المهام عند التمرير على البوت", "Hover tasks list enabled")
                          : t(
                              "تم إيقاف فتح قائمة المهام عند التمرير والاكتفاء بالتنبيهات الجانبية",
                              "Hover tasks list disabled — side alerts only"
                            )
                      );
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      hoverTasksEnabled
                        ? "bg-teal-400/15 text-[#7CEBFF] hover:bg-teal-400/25"
                        : "bg-amber-400/15 text-amber-200 hover:bg-amber-400/25"
                    }`}
                    title={
                      hoverTasksEnabled
                        ? t(
                            "قائمة المهام عند التمرير على البوت: مفعّلة (اضغط للإيقاف والاكتفاء بالتنبيهات الجانبية)",
                            "Hover tasks list on robot: ON (click to disable and keep side alerts only)"
                          )
                        : t(
                            "قائمة المهام عند التمرير على البوت: متوقفة (اضغط للتفعيل)",
                            "Hover tasks list on robot: OFF (click to enable)"
                          )
                    }
                    aria-label={
                      hoverTasksEnabled
                        ? t("إيقاف قائمة المهام عند التمرير", "Disable hover tasks list")
                        : t("تفعيل قائمة المهام عند التمرير", "Enable hover tasks list")
                    }
                  >
                    <MousePointerClick className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">
                      {hoverTasksEnabled ? t("تمرير المهام: مفعّل", "Hover Tasks: On") : t("تمرير المهام: متوقف", "Hover Tasks: Off")}
                    </span>
                  </button>
                )}
                {!embedded && !floatingDisabledByPolicy && onFloatingHiddenChange && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextHidden = !floatingHidden;
                      onFloatingHiddenChange(nextHidden);
                      onToast(
                        "info",
                        nextHidden
                          ? t("تم إخفاء الأيقونة العائمة", "Floating icon hidden")
                          : t("تم إظهار الأيقونة العائمة", "Floating icon shown")
                      );
                    }}
                    className={`p-2 rounded-lg transition-colors cursor-pointer ${
                      floatingHidden
                        ? "bg-amber-400/15 text-amber-200 hover:bg-amber-400/25 hover:text-white"
                        : "text-slate-300 hover:text-white hover:bg-white/10"
                    }`}
                    title={
                      floatingHidden
                        ? t("إظهار الأيقونة العائمة", "Show floating icon")
                        : t("إخفاء الأيقونة العائمة", "Hide floating icon")
                    }
                    aria-label={
                      floatingHidden
                        ? t("إظهار الأيقونة العائمة", "Show floating icon")
                        : t("إخفاء الأيقونة العائمة", "Hide floating icon")
                    }
                  >
                    {floatingHidden ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="p-2 rounded-lg text-teal-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  title={t("إعدادات المساعد والأوضاع والأقسام", "Assistant Settings, Modes & Sections")}
                  aria-label={t("إعدادات المساعد", "Assistant Settings")}
                >
                  <Settings className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleNewChat}
                  className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  title={t("محادثة جديدة", "New Conversation")}
                >
                  <Plus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowHistory((s) => !s)}
                  className={`p-2 rounded-lg transition-colors cursor-pointer ${
                    showHistory
                      ? "bg-[#167D83] text-white"
                      : "text-slate-300 hover:text-white hover:bg-white/10"
                  }`}
                  title={t("سجل المحادثات", "Conversation History")}
                >
                  <History className="w-4 h-4" />
                </button>
                {!embedded && (
                  <>
                    <button
                      type="button"
                      onClick={() => setExpanded((e) => !e)}
                      className="hidden sm:inline-flex p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                      title={expanded ? t("تصغير للوضع الجانبي", "Dock to Side") : t("توسيع مساحة العمل", "Expand Workspace")}
                    >
                      {expanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenChange(false)}
                      className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                      title={t("إغلاق (Esc)", "Close (Esc)")}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Teal Context Ribbon */}
            <div className="bg-[#167D83] text-white px-4 py-1.5 flex items-center justify-between gap-2 text-xs shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="w-3.5 h-3.5 text-teal-100 shrink-0" />
                <span className="truncate font-medium">
                  {t("السياق:", "Context:")}{" "}
                  <strong>{lang === "ar" ? sectionInfo.ar : sectionInfo.en}</strong>
                  {effectiveSection === activeSection && subViewLabel ? ` · ${subViewLabel}` : ""}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (isContextPinned) {
                    setIsContextPinned(false);
                    setPinnedSection(activeSection);
                  } else {
                    setPinnedSection(activeSection);
                    setIsContextPinned(true);
                  }
                }}
                className="inline-flex items-center gap-1 text-[11px] bg-white/15 hover:bg-white/25 px-2 py-0.5 rounded transition-colors cursor-pointer shrink-0"
              >
                {isContextPinned ? <PinOff className="w-3 h-3" /> : <Pin className="w-3 h-3" />}
                <span>{isContextPinned ? t("مثبَّت", "Pinned") : t("تثبيت", "Pin")}</span>
              </button>
            </div>

            {/* Compact Bar shown ONLY when viewing non-chat workspace sections moved to Settings */}
            {workspaceSection !== "chat" && (
              <div className="bg-white border-b border-slate-200 px-3.5 py-2 flex items-center justify-between gap-2 shrink-0">
                <span className="text-xs font-bold text-[#17243A] truncate">
                  {workspaceSection === "command_center"
                    ? t("مركز القيادة", "Command Center")
                    : workspaceSection === "autonomous_ops"
                      ? t("العمليات الذاتية", "Autonomous Ops")
                      : workspaceSection === "memory_learning"
                        ? t("الذاكرة والتعلم", "Memory & Learning")
                        : workspaceSection === "skills_tools"
                          ? t("المهارات والأدوات", "Skills & Tools")
                          : workspaceSection === "whatsapp_ops"
                            ? t("عمليات واتساب", "WhatsApp Ops")
                            : workspaceSection === "analytics_reports"
                              ? t("التحليلات", "Analytics")
                              : t("الحوكمة والأمان", "Governance")}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-[#17243A] cursor-pointer whitespace-nowrap"
                  >
                    {t("الأوضاع والأقسام", "Modes & Sections")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setWorkspaceSection("chat")}
                    className="px-2.5 py-1 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                  >
                    {t("العودة للمحادثة", "Back to Chat")}
                  </button>
                </div>
              </div>
            )}

            {/* Gentle notification when user navigated elsewhere while context is pinned */}
            {hasSectionChangedWhilePinned && (
              <div className="bg-[#F0F8F8] border-b border-[#167D83]/25 px-4 py-1.5 flex items-center justify-between gap-2 text-[11px] text-[#17243A] shrink-0">
                <span className="truncate">
                  {t(
                    `انتقلت إلى «${SECTION_LABELS[activeSection].ar}» — تحديث سياق المساعد؟`,
                    `Moved to "${SECTION_LABELS[activeSection].en}" — switch assistant context?`
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setPinnedSection(activeSection);
                    setIsContextPinned(false);
                  }}
                  className="font-bold text-[#167D83] hover:underline shrink-0 cursor-pointer"
                >
                  {t("تحديث السياق", "Update")}
                </button>
              </div>
            )}

            {/* Main Body: 8-Section Workspace */}
            {workspaceSection === "whatsapp_ops" ? (
              <div className="flex-1 min-h-0 overflow-hidden">
                <BotEmbeddedWhatsAppPanel
                  initialQuery={waInitialQuery}
                  onClose={() => setWorkspaceSection("chat")}
                  requestFn={reqFn}
                  onOpenInInterviews={(chat: OpsChatThread | null) => {
                    if (chat?.id) setSharedActiveChatId(chat.id);
                    onNavigate("interviews", {
                      tab: "whatsapp",
                      ...(chat?.id ? { chatId: chat.id } : {}),
                      ...(chat?.phone ? { phone: chat.phone } : {}),
                      ...(chat?.clientId ? { clientId: chat.clientId } : {}),
                      ...(chat?.entityType
                        ? { entityType: chat.entityType === "candidate" ? "candidate" : "client" }
                        : {}),
                      ...(chat?.entityCode ? { entityCode: chat.entityCode } : {}),
                      ...(chat?.clientName || chat?.displayName
                        ? { contactName: chat.clientName || chat.displayName }
                        : {}),
                    });
                    if (!embedded) onOpenChange(false);
                  }}
                  onToast={onToast}
                />
              </div>
            ) : canManageControlCenter &&
              (workspaceSection === "command_center" ||
                workspaceSection === "memory_learning" ||
                workspaceSection === "skills_tools" ||
                workspaceSection === "analytics_reports" ||
                workspaceSection === "governance_security") ? (
              <div className="flex-1 min-h-0 overflow-y-auto p-3.5 bg-[#F8FAFC]">
                <BotControlCenterPanel
                  initialSection={workspaceSection}
                  onToast={onToast}
                  requestFn={reqFn}
                  onOpenChat={() => setWorkspaceSection("chat")}
                  onOpenWhatsApp={() => {
                    setWaInitialQuery("");
                    setWorkspaceSection("whatsapp_ops");
                  }}
                  onOpenInInterviews={() => {
                    onNavigate("interviews", { tab: "whatsapp" });
                    if (!embedded) onOpenChange(false);
                  }}
                />
              </div>
            ) : workspaceSection === "autonomous_ops" ? (
              <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3 bg-[#F8FAFC]">
                {canManageControlCenter && (
                  <div className="rounded-xl border border-[#0F766E]/25 bg-[#F0FDFA] p-3 flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0F2933]">
                      {t("إدارة التدفقات والاعتمادات المعلقة متاحة في مركز القيادة", "Full workflows & approvals are available in Command Center")}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (!expanded) setExpanded(true);
                        setWorkspaceSection("command_center");
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#0F766E] text-white text-[11px] font-bold cursor-pointer shrink-0"
                    >
                      {t("فتح مركز القيادة", "Open Command Center")}
                    </button>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#0F2933]">
                    {t("مهامك ومتابعاتك الذكية", "Your Intelligent Tasks")}
                  </span>
                  <button
                    type="button"
                    onClick={() => void loadDrawerTasks()}
                    className="text-[11px] font-semibold text-[#0F766E] hover:underline cursor-pointer"
                  >
                    {loadingTasks ? t("جارٍ التحديث...", "Refreshing...") : t("تحديث", "Refresh")}
                  </button>
                </div>
                {[
                  {
                    title: t("المهام الواجب إنجازها الآن", "Due / Active Now"),
                    items: drawerTasks.filter((tk) => tk.status === "PENDING" || tk.status === "IN_PROGRESS"),
                    tone: "border-[#0F766E]/30 bg-white",
                  },
                  {
                    title: t("المهام المتأخرة / غير المنجزة", "Overdue / Incomplete"),
                    items: drawerTasks.filter((tk) => tk.status === "OVERDUE"),
                    tone: "border-rose-200 bg-rose-50/40",
                  },
                  {
                    title: t("المهام المنجزة والمؤرشفة", "Completed & Archived"),
                    items: drawerTasks.filter((tk) => tk.status === "COMPLETED" || tk.status === "ARCHIVED"),
                    tone: "border-slate-200 bg-slate-50/70",
                  },
                ].map((grp) => (
                  <div key={grp.title} className="space-y-1.5">
                    <div className="text-[11px] font-bold text-[#64748B]">
                      {grp.title} ({toLatinDigits(String(grp.items.length))})
                    </div>
                    {grp.items.length === 0 ? (
                      <div className="text-[11px] text-slate-400 px-2 py-1">—</div>
                    ) : (
                      grp.items.map((tk) => (
                        <div key={tk.id} className={`rounded-xl border p-2.5 text-xs ${grp.tone}`}>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-[#0F2933]">{tk.title}</span>
                            {tk.entityCode && (
                              <span dir="ltr" className="font-mono text-[10px] text-[#0F766E] font-bold">
                                {tk.entityCode}
                              </span>
                            )}
                          </div>
                          {tk.description && (
                            <div className="text-[11px] text-[#64748B] mt-0.5">{tk.description}</div>
                          )}
                          {(tk.status === "PENDING" || tk.status === "IN_PROGRESS" || tk.status === "OVERDUE") && (
                            <div className="mt-2 flex justify-end">
                              <button
                                type="button"
                                onClick={async () => {
                                  await reqFnRef.current(`/bot/tasks/${tk.id}/complete`, {
                                    method: "PATCH",
                                    body: { evidence: `تمت المتابعة والإغلاق من المساعد (${user.fullName})` },
                                  });
                                  onToast("success", t("تم إتمام المهمة وأرشفتها", "Task completed & archived"));
                                  void loadDrawerTasks();
                                }}
                                className="px-2.5 py-1 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white text-[11px] font-bold cursor-pointer"
                              >
                                {t("إتمام وتوثيق", "Complete")}
                              </button>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                ))}
              </div>
            ) : (
            <div className="flex-1 flex min-h-0 overflow-hidden">
              {showHistory && (
                <div className="w-60 max-w-[72%] bg-white border-e border-slate-200 flex flex-col shrink-0">
                  <div className="px-3 py-2.5 border-b border-slate-100 flex items-center justify-between">
                    <span className="text-xs font-bold text-[#17243A]">
                      {t("محادثاتك السابقة", "Your Conversations")}
                    </span>
                    <button
                      type="button"
                      onClick={handleNewChat}
                      className="text-[11px] font-semibold text-[#167D83] hover:underline cursor-pointer"
                    >
                      + {t("جديد", "New")}
                    </button>
                  </div>
                  <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                    {loadingThreads && threads.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-400">
                        {t("جارٍ التحميل...", "Loading...")}
                      </div>
                    ) : threads.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-400">
                        {t("لا توجد محادثات سابقة بعد.", "No past threads yet.")}
                      </div>
                    ) : (
                      threads.map((th) => (
                        <div
                          key={th.id}
                          onClick={() => void loadThread(th.id)}
                          className={`p-2.5 cursor-pointer flex items-start justify-between gap-2 transition-colors ${
                            th.id === activeThreadId
                              ? "bg-[#F0F8F8] border-s-2 border-[#167D83]"
                              : "hover:bg-slate-50"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#17243A] truncate">
                              {th.title}
                            </div>
                            <div className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-1.5">
                              <span>{th.messageCount} {t("رسالة", "msgs")}</span>
                              <span>·</span>
                              <span className="font-mono">{th.totalTokens} tok</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => void handleDeleteThread(th.id, e)}
                            className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer shrink-0"
                            title={t("حذف", "Delete")}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* Scrollable Chat Feed */}
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {messages.length === 0 ? (
                  <div className="space-y-4 py-2">
                    <div className="bg-white border border-slate-200/90 rounded-2xl p-4 text-center shadow-xs">
                      <WasitRobotAvatar
                        variant="badge"
                        alt={t("مساعد وسيط الذكي", "WASIT AI")}
                        className="w-16 h-16 mx-auto mb-2.5 drop-shadow-sm"
                      />
                      <h3 className="text-sm font-bold text-[#17243A]">
                        {t(`أهلاً ${user.fullName}`, `Hello, ${user.fullName}`)}
                      </h3>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        {t(
                          "تحدث بالصوت عبر الميكروفون أو اكتب سؤالك لاختبار المطابقة، متابعة التأخيرات، أو تجهيز إجراءات موثّقة وفق صلاحياتك.",
                          "Speak via microphone or type your question to run matching, track delays, or prepare audited actions within your permissions."
                        )}
                      </p>
                      <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
                        <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#17243A] bg-slate-100 border border-slate-200 rounded-lg px-2.5 py-1">
                          <Shield className="w-3.5 h-3.5 text-[#167D83] shrink-0" />
                          <span>{activeScopeLabel}</span>
                        </div>
                        {(isOffline || usage?.operationMode === "local_only") && (
                          <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#167D83] bg-[#F0F8F8] border border-[#167D83]/25 rounded-lg px-2 py-1">
                            <span>
                              {t(
                                "وضع المعرفة المحلي المتكامل — يعمل بدون إنترنت",
                                "Built-in Local Knowledge Mode — Works Offline"
                              )}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] font-bold text-slate-500 mb-2">
                        {t("أوامر سريعة مقترحة ضمن صلاحياتك", "Suggested Actions Within Your Scope")}
                      </div>
                      <div className="grid grid-cols-1 gap-2">
                        {quickPrompts.map((qp, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => void sendMessage(lang === "ar" ? qp.promptAr : qp.promptEn)}
                            className="text-start bg-white hover:bg-[#F0F8F8] border border-slate-200 hover:border-[#167D83]/50 rounded-xl px-3.5 py-2.5 transition-colors cursor-pointer group"
                          >
                            <div className="text-xs font-bold text-[#17243A] group-hover:text-[#167D83]">
                              {lang === "ar" ? qp.labelAr : qp.labelEn}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                              {lang === "ar" ? qp.promptAr : qp.promptEn}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isUser = msg.role === "USER";
                    const isLocalMode =
                      msg.responseMode === "local_fallback" || msg.responseMode === "local_only";
                    const linkedProposals = (msg.proposalIds || [])
                      .map((pid) => proposalsById[pid])
                      .filter((p): p is AiActionProposal => Boolean(p));

                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
                      >
                        {isUser ? (
                          <div className="max-w-[88%] bg-[#17243A] text-white rounded-2xl rounded-ee-sm px-3.5 py-2.5 text-[13px] leading-relaxed shadow-xs">
                            {msg.content}
                          </div>
                        ) : (
                          <div className="w-full max-w-[96%]">
                            <div className="flex items-start gap-2">
                              <WasitRobotAvatar
                                variant="badge"
                                alt={t("مساعد وسيط الذكي", "WASIT AI")}
                                className="w-7 h-7 shrink-0 mt-0.5"
                              />
                              <div className="flex-1 min-w-0 bg-white border border-slate-200/90 rounded-2xl rounded-es-sm p-3.5 shadow-xs">
                                {isLocalMode && (
                                  <div className="mb-2 inline-flex items-center gap-1.5 text-[10px] font-semibold text-[#167D83] bg-[#F0F8F8] border border-[#167D83]/20 rounded-md px-2 py-0.5">
                                    <Shield className="w-3 h-3 shrink-0" />
                                    <span>
                                      {t(
                                        "وضع المعرفة المحلي المتكامل — يعمل بدون إنترنت",
                                        "Built-in Local Knowledge Mode — Works Offline"
                                      )}
                                    </span>
                                  </div>
                                )}

                                <ExecutionTraceBadge
                                  msg={msg as ExtendedAiMessage}
                                  lang={lang}
                                  t={t}
                                  onUndo={handleUndo}
                                  undoneIds={undoneIds}
                                  undoingId={undoingId}
                                />

                                <SafeFormattedText text={msg.content} isRtl={isRtl} />

                                {msg.richCards && msg.richCards.length > 0 && (
                                  <AiRichCards
                                    cards={msg.richCards}
                                    onJumpToSection={(sec) => {
                                      onNavigate(sec);
                                      if (expanded) setExpanded(false);
                                    }}
                                    onToast={onToast}
                                    canSendToReports={canSendToReports}
                                    maskFinancials={maskFinancials}
                                    onSendToReports={handleSendToReports}
                                  />
                                )}

                                {canSendToReports &&
                                  msg.responseMode !== "policy_refusal" &&
                                  msg.content.length > 90 &&
                                  (!msg.richCards ||
                                    !msg.richCards.some((c) => c.type === "MESSAGE_DRAFT")) && (
                                    <div className="mt-2.5 pt-2 border-t border-slate-100 flex justify-end">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleSendToReports(
                                            t("ملخص تنفيذي من مساعد وسيط", "Executive Summary from WASIT Assistant"),
                                            msg.content
                                          )
                                        }
                                        className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#17243A] hover:text-[#167D83] bg-slate-50 hover:bg-[#F0F8F8] border border-slate-200 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                                      >
                                        <FileText className="w-3.5 h-3.5" />
                                        <span>
                                          {t("إرسال إلى محرر التقارير الرسمية", "Send to Official Reports Editor")}
                                        </span>
                                      </button>
                                    </div>
                                  )}

                                {linkedProposals.map((prop) => (
                                  <EnterpriseProposalCard
                                    key={prop.id}
                                    proposal={prop}
                                    onUpdated={handleProposalUpdated}
                                    onToast={onToast}
                                    onUndo={handleUndo}
                                    undoneIds={undoneIds}
                                    undoingId={undoingId}
                                    requestFn={reqFn}
                                  />
                                ))}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}

                {sending && (
                  <div className="flex items-start gap-2">
                    <WasitRobotAvatar
                      variant="badge"
                      alt={t("مساعد وسيط الذكي", "WASIT AI")}
                      className="w-7 h-7 shrink-0 animate-pulse"
                    />
                    <div className="bg-white border border-slate-200 rounded-2xl px-3.5 py-2.5 flex items-center gap-2 text-xs text-slate-600">
                      <Loader2 className="w-3.5 h-3.5 text-[#167D83] animate-spin" />
                      <span>
                        {t("جارٍ التحقق من البيانات وتجهيز الاستجابة...", "Querying verified system data...")}
                      </span>
                    </div>
                  </div>
                )}

                <div ref={feedEndRef} />
              </div>
            </div>
            )}

            {/* Subtle Offline Mode Indicator (Non-blocking) or Auth/Quota Notice */}
            {(errorBanner || isOffline) && (
              <div
                className={`px-4 py-2 border-t flex items-center justify-between gap-2 text-xs shrink-0 ${
                  errorBanner
                    ? "bg-amber-50 border-amber-200 text-amber-900"
                    : "bg-[#F0F8F8] border-[#167D83]/20 text-[#17243A]"
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {isOffline && !errorBanner ? (
                    <WifiOff className="w-3.5 h-3.5 text-[#167D83] shrink-0" />
                  ) : (
                    <Clock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  )}
                  <span className="leading-snug">
                    {errorBanner ||
                      t(
                        "وضع المعرفة المحلي المتكامل — يعمل بدون إنترنت",
                        "Built-in Local Knowledge Mode — Works Offline"
                      )}
                  </span>
                </div>
                {errorBanner && (
                  <button
                    type="button"
                    onClick={() => setErrorBanner(null)}
                    className="text-amber-700 hover:text-amber-950 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            {/* Composer Footer with Voice Microphone Recording & Transcription */}
            <div className="bg-white border-t border-slate-200 p-3 shrink-0">
              {isRecording ? (
                <div className="flex items-center justify-between gap-2 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-pulse shrink-0" />
                    <div className="text-xs font-bold text-rose-900 truncate">
                      {t("جارٍ التسجيل...", "Recording...")}
                    </div>
                    <div
                      className="flex items-end gap-0.5 h-4 px-1"
                      aria-label={t("مستوى الصوت الملتقط", "Captured audio level")}
                    >
                      {[0.35, 0.65, 1, 0.8, 0.5].map((weight, idx) => {
                        const pct = Math.max(
                          18,
                          Math.min(100, Math.round(audioLevel * weight + (audioLevel > 4 ? 12 : 0)))
                        );
                        return (
                          <span
                            key={idx}
                            className={`w-1 rounded-full transition-all duration-75 ${
                              audioLevel > 4 ? "bg-rose-600" : "bg-rose-300"
                            }`}
                            style={{ height: `${pct}%` }}
                          />
                        );
                      })}
                    </div>
                    <span className="font-mono text-xs font-bold text-rose-700 tabular-nums" dir="ltr">
                      {formatTimer(recordingSeconds)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={cancelVoiceRecording}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-white border border-slate-200 cursor-pointer"
                    >
                      {t("إلغاء", "Cancel")}
                    </button>
                    <button
                      type="button"
                      onClick={() => void stopAndTranscribe()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#167D83] hover:bg-[#12666B] text-white text-xs font-bold cursor-pointer"
                    >
                      <Square className="w-3 h-3 fill-current" />
                      <span>{t("إيقاف وتفريغ", "Stop & Transcribe")}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-end gap-2">
                  <textarea
                    ref={composerRef}
                    rows={2}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void sendMessage();
                      }
                    }}
                    placeholder={
                      transcribing
                        ? t("جارٍ تحويل الصوت إلى نص...", "Transcribing audio...")
                        : t(
                            "اكتب سؤالك أو اضغط الميكروفون للتحدث مباشرة...",
                            "Type your question or tap the mic to speak..."
                          )
                    }
                    className="flex-1 resize-none text-xs bg-[#F2F5F8] border border-slate-200 focus:border-[#167D83] focus:bg-white rounded-xl px-3 py-2.5 focus:outline-none transition-colors leading-relaxed"
                  />
                  <button
                    type="button"
                    disabled={sending || transcribing || isOffline}
                    onClick={() => void startVoiceRecording()}
                    className={`h-10 w-10 rounded-xl border flex items-center justify-center transition-colors cursor-pointer shrink-0 disabled:opacity-45 ${
                      transcribing
                        ? "border-[#167D83] bg-[#F0F8F8] text-[#167D83]"
                        : "border-slate-200 bg-slate-50 hover:bg-[#F0F8F8] hover:border-[#167D83]/50 text-[#17243A]"
                    }`}
                    title={t("تسجيل صوتي وتفريغ نصي", "Voice Input & Transcription")}
                    aria-label={t("تسجيل صوتي", "Record Voice")}
                  >
                    {transcribing ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Mic className="w-4 h-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={sending || transcribing || !draft.trim()}
                    onClick={() => void sendMessage()}
                    className="h-10 w-10 rounded-xl bg-[#167D83] hover:bg-[#12666B] disabled:opacity-45 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                    title={t("إرسال (Enter)", "Send (Enter)")}
                    aria-label={t("إرسال", "Send")}
                  >
                    {sending ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className={`w-4 h-4 ${isRtl ? "-scale-x-100" : ""}`} />
                    )}
                  </button>
                </div>
              )}

              <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400 gap-2">
                <span className="truncate">
                  {usage ? (
                    usage.isUnlimitedQuota ? (
                      <>
                        {t("الحصة:", "Quota:")}{" "}
                        <strong className="text-[#0F766E] font-bold">{t("غير محدود ∞", "Unlimited ∞")}</strong>
                      </>
                    ) : (
                      <>
                        {t("اليوم:", "Today:")}{" "}
                        <strong className="font-mono text-slate-600">
                          {usage.dailyMessagesUsed}/{usage.dailyMessageLimit}
                        </strong>
                      </>
                    )
                  ) : (
                    activeScopeLabel
                  )}
                </span>
                <span className="font-mono text-slate-400 shrink-0" dir="ltr">
                  {usage?.operationMode === "local_only"
                    ? "wasit-local-engine"
                    : usage?.activeModel || "glm-5.3-flash"}
                </span>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Assistant Settings, Modes, Workspace Sections & Knowledge Base Modal */}
      <AiSettingsModal
        open={settingsOpen}
        onClose={handleSettingsClose}
        onSettingsUpdated={handleSettingsUpdated}
        onToast={onToast}
        requestFn={reqFn}
        canManageProviderSettings={canManageSettings}
        canManageControlCenter={canManageControlCenter}
        modelTier={modelTier}
        onModelTierChange={setModelTier}
        engineMode={engineMode}
        onEngineModeChange={handleEngineModeChange}
        isOffline={isOffline}
        workspaceSection={workspaceSection}
        onSelectWorkspaceSection={(sec) => {
          if (sec === "whatsapp_ops") setWaInitialQuery("");
          if (sec === "autonomous_ops") void loadDrawerTasks();
          if (
            (sec === "command_center" ||
              sec === "memory_learning" ||
              sec === "skills_tools" ||
              sec === "analytics_reports" ||
              sec === "governance_security") &&
            !expanded
          ) {
            setExpanded(true);
          }
          setWorkspaceSection(sec);
        }}
      />
    </>
  );
}
