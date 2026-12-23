# WASIT ERP — AI Assistant Technical Reference

> **Extraction Date:** 2026-12-02  
> **Scope:** Complete reverse-engineering, architectural mapping, autonomous WhatsApp failure analysis, and source extraction of the existing WASIT ERP AI Assistant (`مساعد وسيط`).

## Navigation Guide

| Document | Purpose |
|---|---|
| [AI_ASSISTANT_MASTER_REPORT.md](./AI_ASSISTANT_MASTER_REPORT.md) | Executive synthesis, 12 architectural answers, and complete feature maturity matrix |
| [AI_ASSISTANT_ARCHITECTURE.md](./AI_ASSISTANT_ARCHITECTURE.md) | System-wide architecture, subsystem interactions, and component responsibilities |
| [AI_FILE_INVENTORY.md](./AI_FILE_INVENTORY.md) | Complete inventory of all 58+ identified backend, frontend, shared, and test files |
| [AI_EXECUTION_FLOWS.md](./AI_EXECUTION_FLOWS.md) | End-to-end execution flows with 9 Mermaid diagrams |
| [AI_TOOL_REGISTRY.md](./AI_TOOL_REGISTRY.md) | Complete catalog of all 63+ registered tools vs. the 15 LLM-exposed tools |
| [AI_MEMORY_AND_LEARNING.md](./AI_MEMORY_AND_LEARNING.md) | Context, semantic, episodic memory, learning queue, skill distillation, and isolation |
| [AI_MODEL_ORCHESTRATION.md](./AI_MODEL_ORCHESTRATION.md) | Cloud provider adapters, `FAILOVER`, `SMART_ROLE`, `CRITIC_VERIFY`, and key security |
| [AI_WHATSAPP_AUTOMATION.md](./AI_WHATSAPP_AUTOMATION.md) | Deep-dive into WhatsApp Baileys, reliability, schedulers, and autonomous messaging |
| [AI_SECURITY_AND_PERMISSIONS.md](./AI_SECURITY_AND_PERMISSIONS.md) | RBAC, `countryScope`, field masking, approval gates, and audit logging |
| [AI_DATABASE_AND_CONFIGURATION.md](./AI_DATABASE_AND_CONFIGURATION.md) | JSON `DatabaseState` collections (`server/store.ts`) and environment variable names |
| [AI_FAILURE_ANALYSIS.md](./AI_FAILURE_ANALYSIS.md) | Forensic root-cause analysis of autonomous WhatsApp failures and disconnected subsystems |
| [AI_DEVELOPMENT_ROADMAP.md](./AI_DEVELOPMENT_ROADMAP.md) | Prioritized engineering roadmap to make autonomous execution & WhatsApp reliable |
| [source-map/SOURCE_INDEX.md](./source-map/SOURCE_INDEX.md) | SHA-256 indexed bundle of 56 extracted source files |
