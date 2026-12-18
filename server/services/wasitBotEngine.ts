import { type AiAuthActor } from "../ai/rbacPolicy.ts";
import { dispatchWasitBotTool } from "./wasitBotTools.ts";
import { runDeveloperBotTool } from "./wasitDeveloperBotTools.ts";
import type { AiActionProposal, AiRichCard, AiToolTrace } from "../../src/shared/aiTypes.ts";
import { getBotActionPolicy } from "./wasitBotActionRegistry.ts";
import { recordBotForensicAudit } from "./wasitBotAudit.ts";

export { executeMultiStepBotWorkflow } from "./wasitBotWorkflow.ts";
export { saveBotMemoryNote, listBotMemoryNotes } from "./wasitBotMemory.ts";
export { getBotActionPolicy, listRegisteredBotActions } from "./wasitBotActionRegistry.ts";
export { queryBotForensicAudit, recordBotForensicAudit } from "./wasitBotAudit.ts";

export interface GovernedToolContext {
  actor: AiAuthActor;
  threadId: string;
  messageId: string;
  language: "ar" | "en";
  richCards: AiRichCard[];
  proposals: AiActionProposal[];
  traces: AiToolTrace[];
  channel?: "WEB_DRAWER" | "VOICE" | "WHATSAPP" | "WATCHDOG" | "API";
  originalRequest?: string;
  idempotencyKey?: string;
}

const circuitStates = new Map<
  string,
  { consecutiveFailures: number; lastFailureAt: number; openUntil: number }
>();

export function getBotCircuitBreakerStatus(): Array<{
  toolName: string;
  consecutiveFailures: number;
  isOpen: boolean;
  openUntil: string | null;
}> {
  const now = Date.now();
  return Array.from(circuitStates.entries()).map(([toolName, st]) => ({
    toolName,
    consecutiveFailures: st.consecutiveFailures,
    isOpen: st.openUntil > now,
    openUntil: st.openUntil > now ? new Date(st.openUntil).toISOString() : null,
  }));
}

function recordToolOutcomeForCircuit(toolName: string, success: boolean): void {
  const now = Date.now();
  const prev = circuitStates.get(toolName) || { consecutiveFailures: 0, lastFailureAt: 0, openUntil: 0 };
  if (success) {
    circuitStates.delete(toolName);
    return;
  }
  const withinWindow = now - prev.lastFailureAt < 5 * 60_000;
  const consecutiveFailures = withinWindow ? prev.consecutiveFailures + 1 : 1;
  circuitStates.set(toolName, {
    consecutiveFailures,
    lastFailureAt: now,
    openUntil: consecutiveFailures >= 3 ? now + 60_000 : 0,
  });
}

export async function executeGovernedBotTool(
  toolName: string,
  args: Record<string, unknown>,
  ctx: GovernedToolContext
) {
  const policy = getBotActionPolicy(toolName);
  const roleLabel = ctx.actor.isDeveloperGodMode
    ? "DEVELOPER_GOD_MODE"
    : ctx.actor.roles.join(", ") || (ctx.actor.isOwner ? "OWNER" : "USER");
  const channel = ctx.channel || "WEB_DRAWER";
  const proposalsBefore = ctx.proposals.length;

  // Circuit breaker protection against runaway failing tool loops (bypassed in DEVELOPER_GOD_MODE)
  const circuit = circuitStates.get(toolName);
  if (!ctx.actor.isDeveloperGodMode && circuit && circuit.openUntil > Date.now()) {
    return {
      ok: false,
      errorCode: "CIRCUIT_BREAKER_OPEN",
      errorAr: `تم إيقاف الأداة (${toolName}) مؤقتاً لمدة 60 ثانية بسبب تكرار فشلها 3 مرات متتالية لحماية النظام.`,
    };
  }

  const DEV_ONLY_TOOLS = new Set([
    "inspect_system_diagnostics",
    "analyze_account_and_rbac_issues",
    "inspect_and_patch_store_records",
    "analyze_codebase_and_logs",
    "run_system_health_repair",
  ]);

  try {
    const out = DEV_ONLY_TOOLS.has(toolName)
      ? await runDeveloperBotTool(toolName, args, ctx.actor)
      : await dispatchWasitBotTool(toolName, args, {
          actor: ctx.actor,
          threadId: ctx.threadId,
          messageId: ctx.messageId,
          language: ctx.language,
          richCards: ctx.richCards,
          proposals: ctx.proposals,
          traces: ctx.traces,
          idempotencyKey: ctx.idempotencyKey,
        });

    const newProposal = ctx.proposals.length > proposalsBefore ? ctx.proposals[ctx.proposals.length - 1] : null;
    const toolFailed = out && typeof out === "object" && (out as { ok?: unknown }).ok === false;
    recordToolOutcomeForCircuit(toolName, !toolFailed);
    const failureReason = toolFailed
      ? String((out as { errorAr?: unknown; errorCode?: unknown }).errorAr || (out as { errorCode?: unknown }).errorCode || "Tool returned ok:false")
      : undefined;

    recordBotForensicAudit({
      userId: ctx.actor.userId,
      userRole: roleLabel,
      technicalIdentity: "wasit-bot-engine",
      channel,
      toolName,
      riskTier: policy.riskTier,
      originalRequest: ctx.originalRequest || toolName,
      proposedActionArgs: args,
      securityDecision: {
        allowed: !toolFailed,
        reason: newProposal
          ? "Queued for explicit user approval"
          : toolFailed
          ? failureReason || "Rejected by tool"
          : "Authorized & executed",
        approvalIdentity: newProposal ? null : ctx.actor.userId,
      },
      observedEffect: {
        result: newProposal ? "PENDING_APPROVAL" : toolFailed ? "FAILED" : "SUCCESS",
        failureReason,
        afterState: newProposal ? { proposalId: newProposal.id } : undefined,
      },
    });

    return out;
  } catch (err) {
    recordToolOutcomeForCircuit(toolName, false);
    const errMsg = (err as Error)?.message || "Tool execution failed";
    recordBotForensicAudit({
      userId: ctx.actor.userId,
      userRole: roleLabel,
      technicalIdentity: "wasit-bot-engine",
      channel,
      toolName,
      riskTier: policy.riskTier,
      originalRequest: ctx.originalRequest || toolName,
      proposedActionArgs: args,
      securityDecision: {
        allowed: false,
        reason: errMsg,
      },
      observedEffect: {
        result: "FAILED",
        failureReason: errMsg,
      },
    });
    throw err;
  }
}
