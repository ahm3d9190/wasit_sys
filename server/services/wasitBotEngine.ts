import { type AiAuthActor } from "../ai/rbacPolicy.ts";
import { dispatchWasitBotTool } from "./wasitBotTools.ts";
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

export async function executeGovernedBotTool(
  toolName: string,
  args: Record<string, unknown>,
  ctx: GovernedToolContext
) {
  const policy = getBotActionPolicy(toolName);
  const roleLabel = ctx.actor.roles.join(", ") || (ctx.actor.isOwner ? "OWNER" : "USER");
  const channel = ctx.channel || "WEB_DRAWER";
  const proposalsBefore = ctx.proposals.length;

  try {
    const out = await dispatchWasitBotTool(toolName, args, {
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
