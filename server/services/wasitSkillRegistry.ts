import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { PermissionCode } from "../../src/shared/types.ts";
import { hasAllAiPerms, type AiAuthActor } from "../ai/rbacPolicy.ts";
import { getActiveStorageDir } from "../store.ts";
import { recordBotForensicAudit, type BotRiskTier } from "./wasitBotAudit.ts";
import { dispatchWasitBotTool, WASIT_BOT_TOOL_CATALOG } from "./wasitBotTools.ts";
import { recordBotInternalLog } from "./wasitBotV3Engine.ts";

export type SkillTestSuiteStatus = "UNTESTED" | "PASSING" | "FAILING";

export interface SkillFieldSchema {
  type: "string" | "number" | "boolean" | "object" | "array";
  required?: boolean;
  description?: string;
}

export interface SkillExecutionRecord {
  id: string;
  executedAt: string;
  actorUserId: string;
  actorName: string;
  status: "SUCCESS" | "FAILED" | "BLOCKED";
  durationMs: number;
  summary: string;
}

export interface SkillVersionSnapshot {
  version: number;
  name: string;
  description: string;
  requiredTools: string[];
  requiredPermissions: string[];
  inputSchema: Record<string, SkillFieldSchema>;
  outputSchema: Record<string, SkillFieldSchema>;
  riskTier: BotRiskTier;
  testSuiteStatus: SkillTestSuiteStatus;
  approvalRequired: boolean;
  savedAt: string;
}

export interface GovernedSkillDefinition {
  id: string;
  name: string;
  description: string;
  version: number;
  requiredTools: string[];
  requiredPermissions: string[];
  inputSchema: Record<string, SkillFieldSchema>;
  outputSchema: Record<string, SkillFieldSchema>;
  riskTier: BotRiskTier;
  testSuiteStatus: SkillTestSuiteStatus;
  lastTestedAt?: string | null;
  lastTestSummary?: string | null;
  executionHistory: SkillExecutionRecord[];
  approvalRequired: boolean;
  approvedByUserId?: string | null;
  approvedAt?: string | null;
  enabled: boolean;
  versionHistory: SkillVersionSnapshot[];
  createdAt: string;
  updatedAt: string;
}

const MAX_EXECUTION_HISTORY = 50;
const MAX_VERSION_HISTORY = 20;

function getRegistryFilePath(): string {
  return path.join(getActiveStorageDir(), "bot_skill_registry.json");
}

function readRegistry(): GovernedSkillDefinition[] {
  const filePath = getRegistryFilePath();
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as GovernedSkillDefinition[]) : [];
  } catch {
    return [];
  }
}

function writeRegistry(skills: GovernedSkillDefinition[]): void {
  const filePath = getRegistryFilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(skills, null, 2), "utf8");
}

export function validateSkillDefinition(skill: {
  id: string;
  name: string;
  description: string;
  requiredTools: string[];
  riskTier: BotRiskTier;
}): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!skill.id || !/^[a-z0-9_-]{3,80}$/i.test(skill.id)) {
    errors.push("Skill id must be 3-80 alphanumeric/hyphen/underscore characters.");
  }
  if (!skill.name || skill.name.trim().length < 3) {
    errors.push("Skill name must be at least 3 characters.");
  }
  if (!skill.description || skill.description.trim().length < 5) {
    errors.push("Skill description must be at least 5 characters.");
  }
  if (!Array.isArray(skill.requiredTools) || skill.requiredTools.length === 0) {
    errors.push("Skill must declare at least one required tool.");
  } else {
    const catalogNames = new Set(WASIT_BOT_TOOL_CATALOG.map((t) => t.name));
    for (const tool of skill.requiredTools) {
      if (!catalogNames.has(tool)) {
        errors.push(`Tool '${tool}' is not registered in WASIT_BOT_TOOL_CATALOG.`);
      }
    }
  }
  if (!["TIER_1", "TIER_2", "TIER_3"].includes(skill.riskTier)) {
    errors.push("Invalid riskTier; expected TIER_1, TIER_2, or TIER_3.");
  }
  return { valid: errors.length === 0, errors };
}

export function registerOrUpdateSkill(
  input: {
    id: string;
    name: string;
    description: string;
    requiredTools: string[];
    requiredPermissions?: string[];
    inputSchema?: Record<string, SkillFieldSchema>;
    outputSchema?: Record<string, SkillFieldSchema>;
    riskTier: BotRiskTier;
    approvalRequired?: boolean;
    enabled?: boolean;
  },
  actor: Pick<AiAuthActor, "userId" | "userName" | "isOwner">
): GovernedSkillDefinition {
  const validation = validateSkillDefinition({
    id: input.id,
    name: input.name,
    description: input.description,
    requiredTools: input.requiredTools,
    riskTier: input.riskTier,
  });
  if (!validation.valid) {
    throw new Error(`Invalid skill definition: ${validation.errors.join(" ")}`);
  }

  const skills = readRegistry();
  const now = new Date().toISOString();
  const idx = skills.findIndex((s) => s.id === input.id);

  if (idx >= 0) {
    const existing = skills[idx];
    const snapshot: SkillVersionSnapshot = {
      version: existing.version,
      name: existing.name,
      description: existing.description,
      requiredTools: [...existing.requiredTools],
      requiredPermissions: [...existing.requiredPermissions],
      inputSchema: { ...existing.inputSchema },
      outputSchema: { ...existing.outputSchema },
      riskTier: existing.riskTier,
      testSuiteStatus: existing.testSuiteStatus,
      approvalRequired: existing.approvalRequired,
      savedAt: now,
    };
    existing.versionHistory = [snapshot, ...existing.versionHistory].slice(0, MAX_VERSION_HISTORY);
    existing.version += 1;
    existing.name = input.name.trim();
    existing.description = input.description.trim();
    existing.requiredTools = [...input.requiredTools];
    existing.requiredPermissions = [...(input.requiredPermissions || [])];
    existing.inputSchema = input.inputSchema || {};
    existing.outputSchema = input.outputSchema || {};
    existing.riskTier = input.riskTier;
    existing.approvalRequired = input.approvalRequired ?? existing.riskTier !== "TIER_1";
    // Any code/tool update resets test status to UNTESTED until re-verified
    existing.testSuiteStatus = "UNTESTED";
    existing.approvedByUserId = null;
    existing.approvedAt = null;
    if (typeof input.enabled === "boolean") existing.enabled = input.enabled;
    existing.updatedAt = now;
    writeRegistry(skills);

    recordBotInternalLog({
      eventCategory: "SKILL_STATE_CHANGED",
      actorUserId: actor.userId,
      actorName: actor.userName,
      skillId: existing.id,
      status: "SUCCESS",
      summaryAr: `تحديث المهارة (${existing.name}) إلى الإصدار v${existing.version} (بانتظار الاختبار)`,
    });
    return existing;
  }

  const created: GovernedSkillDefinition = {
    id: input.id,
    name: input.name.trim(),
    description: input.description.trim(),
    version: 1,
    requiredTools: [...input.requiredTools],
    requiredPermissions: [...(input.requiredPermissions || [])],
    inputSchema: input.inputSchema || {},
    outputSchema: input.outputSchema || {},
    riskTier: input.riskTier,
    testSuiteStatus: "UNTESTED",
    lastTestedAt: null,
    lastTestSummary: null,
    executionHistory: [],
    approvalRequired: input.approvalRequired ?? input.riskTier !== "TIER_1",
    approvedByUserId: null,
    approvedAt: null,
    enabled: input.enabled ?? false,
    versionHistory: [],
    createdAt: now,
    updatedAt: now,
  };
  skills.unshift(created);
  writeRegistry(skills);

  recordBotInternalLog({
    eventCategory: "SKILL_DISTILLED",
    actorUserId: actor.userId,
    actorName: actor.userName,
    skillId: created.id,
    status: "SUCCESS",
    summaryAr: `تسجيل مهارة جديدة (${created.name}) v1 — غير مختبرة`,
  });
  return created;
}

export function recordSkillTestResult(
  skillId: string,
  status: SkillTestSuiteStatus,
  summary: string,
  actor: Pick<AiAuthActor, "userId" | "userName">
): GovernedSkillDefinition {
  const skills = readRegistry();
  const skill = skills.find((s) => s.id === skillId);
  if (!skill) throw new Error(`Skill '${skillId}' not found.`);

  const now = new Date().toISOString();
  skill.testSuiteStatus = status;
  skill.lastTestedAt = now;
  skill.lastTestSummary = summary.slice(0, 400);
  if (status !== "PASSING") {
    skill.enabled = false;
  }
  skill.updatedAt = now;
  writeRegistry(skills);

  recordBotInternalLog({
    eventCategory: "SKILL_STATE_CHANGED",
    actorUserId: actor.userId,
    actorName: actor.userName,
    skillId: skill.id,
    status: status === "PASSING" ? "SUCCESS" : "FAILED",
    summaryAr: `نتيجة اختبار المهارة (${skill.name}): ${status}`,
  });
  return skill;
}

export function approveSkillForProduction(
  skillId: string,
  actor: Pick<AiAuthActor, "userId" | "userName" | "isOwner" | "roles">
): GovernedSkillDefinition {
  if (!actor.isOwner && !actor.roles.includes("General Manager")) {
    throw new Error("اعتماد المهارات للإنتاج مقصور على المالك أو المدير العام فقط.");
  }
  const skills = readRegistry();
  const skill = skills.find((s) => s.id === skillId);
  if (!skill) throw new Error(`Skill '${skillId}' not found.`);
  if (skill.testSuiteStatus !== "PASSING") {
    throw new Error(
      `لا يمكن اعتماد المهارة '${skill.id}' قبل اجتياز الاختبارات (الحالة الحالية: ${skill.testSuiteStatus}).`
    );
  }
  const now = new Date().toISOString();
  skill.approvedByUserId = actor.userId;
  skill.approvedAt = now;
  skill.enabled = true;
  skill.updatedAt = now;
  writeRegistry(skills);
  return skill;
}

export function setSkillEnabled(
  skillId: string,
  enabled: boolean,
  actor: Pick<AiAuthActor, "userId" | "userName" | "isOwner" | "roles">
): GovernedSkillDefinition {
  if (!actor.isOwner && !actor.roles.includes("General Manager")) {
    throw new Error("تفعيل أو تعطيل المهارات مقصور على المالك أو المدير العام فقط.");
  }
  const skills = readRegistry();
  const skill = skills.find((s) => s.id === skillId);
  if (!skill) throw new Error(`Skill '${skillId}' not found.`);
  if (enabled && skill.testSuiteStatus !== "PASSING") {
    throw new Error(`Cannot enable skill '${skill.id}' while testSuiteStatus=${skill.testSuiteStatus}.`);
  }
  skill.enabled = enabled;
  skill.updatedAt = new Date().toISOString();
  writeRegistry(skills);
  return skill;
}

export function rollbackSkillVersion(
  skillId: string,
  targetVersion: number | undefined,
  actor: Pick<AiAuthActor, "userId" | "userName" | "isOwner" | "roles">
): GovernedSkillDefinition {
  if (!actor.isOwner && !actor.roles.includes("General Manager")) {
    throw new Error("التراجع عن إصدار المهارة مقصور على المالك أو المدير العام فقط.");
  }
  const skills = readRegistry();
  const skill = skills.find((s) => s.id === skillId);
  if (!skill) throw new Error(`Skill '${skillId}' not found.`);
  if (skill.versionHistory.length === 0) {
    throw new Error(`No previous version history available for skill '${skillId}'.`);
  }

  const snap =
    typeof targetVersion === "number"
      ? skill.versionHistory.find((v) => v.version === targetVersion)
      : skill.versionHistory[0];
  if (!snap) {
    throw new Error(`Target version v${targetVersion} not found for skill '${skillId}'.`);
  }

  skill.version = snap.version;
  skill.name = snap.name;
  skill.description = snap.description;
  skill.requiredTools = [...snap.requiredTools];
  skill.requiredPermissions = [...snap.requiredPermissions];
  skill.inputSchema = { ...snap.inputSchema };
  skill.outputSchema = { ...snap.outputSchema };
  skill.riskTier = snap.riskTier;
  skill.testSuiteStatus = snap.testSuiteStatus;
  skill.approvalRequired = snap.approvalRequired;
  skill.enabled = snap.testSuiteStatus === "PASSING";
  skill.updatedAt = new Date().toISOString();
  writeRegistry(skills);

  recordBotInternalLog({
    eventCategory: "SKILL_STATE_CHANGED",
    actorUserId: actor.userId,
    actorName: actor.userName,
    skillId: skill.id,
    status: "SUCCESS",
    summaryAr: `تراجع عن المهارة (${skill.name}) إلى الإصدار v${snap.version}`,
  });
  return skill;
}

export function listRegisteredSkills(filter?: {
  enabledOnly?: boolean;
  passingOnly?: boolean;
}): GovernedSkillDefinition[] {
  return readRegistry().filter((s) => {
    if (filter?.enabledOnly && !s.enabled) return false;
    if (filter?.passingOnly && s.testSuiteStatus !== "PASSING") return false;
    return true;
  });
}

export function getRegisteredSkill(skillId: string): GovernedSkillDefinition | null {
  return readRegistry().find((s) => s.id === skillId) || null;
}

export function discoverSkillsForActor(
  actor: Pick<AiAuthActor, "isOwner" | "permissions">,
  query?: string
): GovernedSkillDefinition[] {
  const q = (query || "").trim().toLowerCase();
  return readRegistry().filter((s) => {
    if (!s.enabled || s.testSuiteStatus !== "PASSING") return false;
    if (
      !actor.isOwner &&
      s.requiredPermissions.length > 0 &&
      !hasAllAiPerms(actor as AiAuthActor, s.requiredPermissions as PermissionCode[])
    ) {
      return false;
    }
    if (!q) return true;
    return (
      s.id.toLowerCase().includes(q) ||
      s.name.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q)
    );
  });
}

function validateInputArgs(
  schema: Record<string, SkillFieldSchema>,
  args: Record<string, unknown>
): string[] {
  const errors: string[] = [];
  for (const [field, spec] of Object.entries(schema)) {
    const val = args[field];
    if (spec.required && (val === undefined || val === null || val === "")) {
      errors.push(`Missing required input field '${field}'.`);
      continue;
    }
    if (val === undefined || val === null) continue;
    if (spec.type === "array" && !Array.isArray(val)) {
      errors.push(`Field '${field}' must be an array.`);
    } else if (spec.type !== "array" && typeof val !== spec.type) {
      errors.push(`Field '${field}' must be of type '${spec.type}'.`);
    }
  }
  return errors;
}

export async function executeRegisteredSkill(params: {
  skillId: string;
  args: Record<string, unknown>;
  actor: AiAuthActor;
  approvalGranted?: boolean;
  threadId?: string;
}): Promise<{
  ok: boolean;
  blockedReason?: string;
  skillId: string;
  version?: number;
  outputs?: Array<Record<string, unknown>>;
}> {
  const skills = readRegistry();
  const skill = skills.find((s) => s.id === params.skillId);
  if (!skill) {
    return { ok: false, skillId: params.skillId, blockedReason: "SKILL_NOT_FOUND" };
  }

  const startMs = Date.now();
  const recordAttempt = (status: "SUCCESS" | "FAILED" | "BLOCKED", summary: string) => {
    skill.executionHistory.unshift({
      id: crypto.randomUUID(),
      executedAt: new Date().toISOString(),
      actorUserId: params.actor.userId,
      actorName: params.actor.userName,
      status,
      durationMs: Date.now() - startMs,
      summary: summary.slice(0, 240),
    });
    if (skill.executionHistory.length > MAX_EXECUTION_HISTORY) {
      skill.executionHistory.length = MAX_EXECUTION_HISTORY;
    }
    skill.updatedAt = new Date().toISOString();
    writeRegistry(skills);
  };

  // Gate 1: Block untested or failing skills from production execution
  if (skill.testSuiteStatus !== "PASSING") {
    recordAttempt("BLOCKED", `Blocked: testSuiteStatus=${skill.testSuiteStatus}`);
    return {
      ok: false,
      skillId: skill.id,
      version: skill.version,
      blockedReason: `UNTESTED_OR_FAILING_SKILL:${skill.testSuiteStatus}`,
    };
  }

  // Gate 2: Block disabled skills
  if (!skill.enabled) {
    recordAttempt("BLOCKED", "Blocked: skill is disabled");
    return { ok: false, skillId: skill.id, version: skill.version, blockedReason: "SKILL_DISABLED" };
  }

  // Gate 3: RBAC permission enforcement
  if (
    !params.actor.isOwner &&
    skill.requiredPermissions.length > 0 &&
    !hasAllAiPerms(params.actor, skill.requiredPermissions as PermissionCode[])
  ) {
    recordAttempt("BLOCKED", "Blocked: insufficient permissions");
    return { ok: false, skillId: skill.id, version: skill.version, blockedReason: "PERMISSION_DENIED" };
  }

  // Gate 4: Approval gate for TIER_2 / TIER_3 or approvalRequired skills
  if (skill.approvalRequired && !params.approvalGranted) {
    recordAttempt("BLOCKED", "Blocked: explicit approval required");
    return { ok: false, skillId: skill.id, version: skill.version, blockedReason: "APPROVAL_REQUIRED" };
  }

  // Gate 5: Input schema validation
  const inputErrors = validateInputArgs(skill.inputSchema, params.args);
  if (inputErrors.length > 0) {
    recordAttempt("BLOCKED", `Blocked: ${inputErrors.join("; ")}`);
    return {
      ok: false,
      skillId: skill.id,
      version: skill.version,
      blockedReason: `INVALID_INPUT:${inputErrors.join(" ")}`,
    };
  }

  // Execute required tools through governed dispatcher
  const outputs: Array<Record<string, unknown>> = [];
  try {
    for (const toolName of skill.requiredTools) {
      const out = await dispatchWasitBotTool(toolName, params.args, {
        actor: params.actor,
        threadId: params.threadId || `skill-${skill.id}`,
        messageId: crypto.randomUUID(),
        language: "ar",
        richCards: [],
        proposals: [],
        traces: [],
      });
      if (out && typeof out === "object" && (out as { ok?: unknown }).ok === false) {
        const reason = String((out as { errorCode?: unknown; errorAr?: unknown }).errorCode || "TOOL_FAILED");
        recordAttempt("FAILED", `Tool '${toolName}' failed: ${reason}`);
        return { ok: false, skillId: skill.id, version: skill.version, blockedReason: reason, outputs };
      }
      outputs.push(out);
    }

    recordAttempt("SUCCESS", `Executed ${skill.requiredTools.length} tool(s) cleanly`);
    recordBotForensicAudit({
      userId: params.actor.userId,
      userRole: params.actor.roles.join(", ") || (params.actor.isOwner ? "OWNER" : "USER"),
      technicalIdentity: "wasit-skill-registry",
      channel: "API",
      toolName: `skill:${skill.id}@v${skill.version}`,
      riskTier: skill.riskTier,
      originalRequest: `Execute governed skill ${skill.name}`,
      proposedActionArgs: params.args,
      securityDecision: {
        allowed: true,
        reason: "Skill passed test, RBAC, approval, and schema gates",
        approvalIdentity: params.actor.userId,
      },
      observedEffect: { result: "SUCCESS", afterState: { version: skill.version, tools: skill.requiredTools } },
    });

    return { ok: true, skillId: skill.id, version: skill.version, outputs };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    recordAttempt("FAILED", msg);
    return { ok: false, skillId: skill.id, version: skill.version, blockedReason: msg, outputs };
  }
}

// ---------------------------------------------------------------------------
// Phase 9: 9-Stage Governed Skill Lifecycle
// ---------------------------------------------------------------------------

export type SkillLifecycleStage =
  | "DISCOVERED"
  | "PROPOSED"
  | "IMPLEMENTED"
  | "TESTED"
  | "SECURITY_REVIEW"
  | "APPROVED"
  | "ACTIVE"
  | "MONITORED"
  | "DEPRECATED";

const STAGE_ORDER: SkillLifecycleStage[] = [
  "DISCOVERED",
  "PROPOSED",
  "IMPLEMENTED",
  "TESTED",
  "SECURITY_REVIEW",
  "APPROVED",
  "ACTIVE",
  "MONITORED",
  "DEPRECATED",
];

export function advanceSkillLifecycleStage(params: {
  skillId: string;
  targetStage: SkillLifecycleStage;
  actor: AiAuthActor;
}): { ok: boolean; stage?: SkillLifecycleStage; reason?: string } {
  const skill = getRegisteredSkill(params.skillId);
  if (!skill) return { ok: false, reason: "SKILL_NOT_FOUND" };

  if (
    (params.targetStage === "APPROVED" || params.targetStage === "ACTIVE" || params.targetStage === "MONITORED") &&
    !params.actor.isOwner
  ) {
    return { ok: false, reason: "OWNER_APPROVAL_REQUIRED" };
  }

  if (
    (params.targetStage === "ACTIVE" || params.targetStage === "MONITORED") &&
    skill.testSuiteStatus !== "PASSING"
  ) {
    return { ok: false, reason: `CANNOT_ACTIVATE_UNTESTED_SKILL:${skill.testSuiteStatus}` };
  }

  const targetIdx = STAGE_ORDER.indexOf(params.targetStage);
  if (targetIdx === -1) return { ok: false, reason: "INVALID_STAGE" };

  (skill as unknown as Record<string, unknown>).lifecycleStage = params.targetStage;
  (skill as unknown as Record<string, unknown>).lifecycleUpdatedAt = new Date().toISOString();
  (skill as unknown as Record<string, unknown>).lifecycleUpdatedBy = params.actor.userId;

  if (params.targetStage === "APPROVED" || params.targetStage === "ACTIVE") {
    approveSkillForProduction(skill.id, params.actor);
    setSkillEnabled(skill.id, true, params.actor);
  } else if (params.targetStage === "DEPRECATED") {
    setSkillEnabled(skill.id, false, params.actor);
  }

  return { ok: true, stage: params.targetStage };
}
