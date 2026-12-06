# Community 40

> 24 nodes

## Key Concepts

- **localQueryEngine.ts** (32 connections) — `server/ai/localQueryEngine.ts`
- **wasitAssistantKnowledgeBase.ts** (27 connections) — `src/data/wasitAssistantKnowledgeBase.ts`
- **runLocalPermissionScopedAssistant()** (17 connections) — `server/ai/localQueryEngine.ts`
- **buildUserScopeLabel()** (9 connections) — `src/data/wasitAssistantKnowledgeBase.ts`
- **evaluateIntentFirewall()** (9 connections) — `src/data/wasitAssistantKnowledgeBase.ts`
- **buildClientOfflineFallbackAnswer()** (8 connections) — `src/data/wasitAssistantKnowledgeBase.ts`
- **normalizeAssistantText()** (8 connections) — `src/data/wasitAssistantKnowledgeBase.ts`
- **isKbEntryPermitted()** (7 connections) — `src/data/wasitAssistantKnowledgeBase.ts`
- **searchPermissionScopedKb()** (7 connections) — `src/data/wasitAssistantKnowledgeBase.ts`
- **toUserAssistantEnvelope()** (6 connections) — `server/ai/rbacPolicy.ts`
- **getActorScopeLabels()** (5 connections) — `server/ai/rbacPolicy.ts`
- **AiResponseMode** (4 connections) — `src/shared/aiTypes.ts`
- **envelopeHasAnyPerm()** (4 connections) — `src/data/wasitAssistantKnowledgeBase.ts`
- **includesAny()** (3 connections) — `server/ai/localQueryEngine.ts`
- **envelopeHasAllPerms()** (3 connections) — `src/data/wasitAssistantKnowledgeBase.ts`
- **tokenizeNormalized()** (3 connections) — `src/data/wasitAssistantKnowledgeBase.ts`
- **WASIT_ASSISTANT_KB** (3 connections) — `src/data/wasitAssistantKnowledgeBase.ts`
- **LocalAssistantRunResult** (2 connections) — `server/ai/localQueryEngine.ts`
- **isHowToOrPolicyQuestion()** (2 connections) — `server/ai/localQueryEngine.ts`
- **IntentFirewallResult** (1 connections) — `src/data/wasitAssistantKnowledgeBase.ts`
- **KbMatchResult** (1 connections) — `src/data/wasitAssistantKnowledgeBase.ts`
- **ModuleFirewallRule** (1 connections) — `src/data/wasitAssistantKnowledgeBase.ts`
- **MODULE_FIREWALL_RULES** (1 connections) — `src/data/wasitAssistantKnowledgeBase.ts`
- **RESTRICTED_ACTION_TRIGGERS** (1 connections) — `src/data/wasitAssistantKnowledgeBase.ts`

## Relationships

- [Community 26](Community_26.md) (18 shared connections)
- [Community 28](Community_28.md) (11 shared connections)
- [Community 25](Community_25.md) (11 shared connections)
- [Community 29](Community_29.md) (6 shared connections)
- [Community 50](Community_50.md) (5 shared connections)
- [Community 2](Community_2.md) (2 shared connections)
- [Community 19](Community_19.md) (1 shared connections)

## Source Files

- `server/ai/localQueryEngine.ts`
- `server/ai/rbacPolicy.ts`
- `src/data/wasitAssistantKnowledgeBase.ts`
- `src/shared/aiTypes.ts`

## Audit Trail

- EXTRACTED: 109 (100%)
- INFERRED: 0 (0%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*