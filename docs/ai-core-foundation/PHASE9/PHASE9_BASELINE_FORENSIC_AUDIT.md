# WASIT ERP — Phase 9: Baseline Forensic Audit

## 1. Existing Capability Classification (Actual Code Inspection)

| Capability | Classification | Source Evidence | Phase 9 Action |
| :--- | :--- | :--- | :--- |
| Event Engine, WAL & Compaction | `IMPLEMENTED_AND_INTEGRATED` | `server/services/wasitEventEngine.ts` | Reuse as-is |
| Central Intelligence & Incident Lifecycle | `IMPLEMENTED_AND_INTEGRATED` | `server/services/wasitCentralIntelligence.ts` | Add multi-step logical role orchestration |
| Single Living Supervisor Scheduler | `IMPLEMENTED_AND_INTEGRATED` | `server/services/wasitLivingSupervisor.ts` | Reuse as single scheduler |
| Operational & Experience Memory | `IMPLEMENTED_AND_INTEGRATED` | `server/services/wasitBotMemory.ts` | Add Procedural Memory, Failure Memory, and prompt-injection sanitization |
| Self-Learning & Causal Assessment | `IMPLEMENTED_AND_INTEGRATED` | `server/services/wasitSelfLearningEngine.ts` | Add evaluation-gated promotion & rollback |
| Skill Registry & Engineering Agent | `IMPLEMENTED_AND_INTEGRATED` | `server/services/wasitSkillRegistry.ts`, `wasitEngineeringAgent.ts` | Add full 9-stage skill lifecycle transitions |
| Multi-Model Orchestrator & Capability Registry | `PARTIALLY_IMPLEMENTED` | `server/services/wasitMultiModelOrchestrator.ts`, `server/ai/aiRoutes.ts` | Add `selectCapabilityCompatibleModel()` routing guard |
| Prompt-Injection Detection on Retrieved Data | `PARTIALLY_IMPLEMENTED` | `server/ai/securityScrubber.ts` | Add `detectPromptInjection()` for KB/documents/WhatsApp/memory/tools |
| WhatsApp Governance & Ambiguity Recovery | `IMPLEMENTED_AND_INTEGRATED` | `server/whatsapp/whatsappManager.ts` | Reuse & verify proactive governance |
| Owner Command Center & Pilot Modes | `IMPLEMENTED_AND_INTEGRATED` | `src/components/ai/BotControlCenterPanel.tsx` | Reuse & verify |

