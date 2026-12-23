# Complete AI Tool Registry (`AI_TOOL_REGISTRY.md`)

## 1. Critical Architectural Split: 63 Cataloged vs. 15 LLM-Exposed Tools

The WASIT AI Assistant defines tools in **two separate places**:
1. **`server/ai/toolsEngine.ts` (`getAllowedFunctionDeclarations`):** Defines **15 Gemini `FunctionDeclaration` schemas** that are actually sent to the Cloud LLM in `server/ai/aiRoutes.ts:669`.
2. **`server/services/wasitBotTools.ts` (`WASIT_BOT_TOOL_CATALOG`):** Defines **63 tool metadata entries** across 8 modules (`analytics`, `customers`, `candidates`, `requests`, `interviews`, `procedures`, `finance`, `whatsapp`, `office`, `memory`).

**Key Finding:** Only **15 tools** are exposed to the Cloud LLM (`toolsEngine.ts`), plus ~11 custom handlers inside `dispatchWasitBotTool` (`wasitBotTools.ts:334-500`). The remaining cataloged mutating tools (including all WhatsApp sending tools) have **no handler** in `dispatchWasitBotTool` or `executeAiTool` and silently fall through to a `try/catch` stub (`wasitBotTools.ts:501-509`).

---

## 2. The 15 LLM-Exposed & Implemented Tools (`server/ai/toolsEngine.ts`)

| Tool Name | Mutates Data | Approval Required | Required Permissions | Scope | Handler | Status |
|---|---|---|---|---|---|---|
| `search_candidates` | No | No | `can_view_candidates` | `countryScope` | `toolsEngine.ts:683` | Operational |
| `get_candidate_summary` | No | No | `can_view_candidates` | `countryScope` | `toolsEngine.ts:760` | Operational |
| `compare_candidates` | No | No | `can_view_candidates` | `countryScope` | `toolsEngine.ts:821` | Operational |
| `search_requests` | No | No | `can_view_requests` | `countryScope` | `toolsEngine.ts:878` | Operational |
| `recommend_candidates_for_request` | No | No | `can_view_candidates` + `can_view_requests` | `countryScope` | `toolsEngine.ts:954` | Operational |
| `search_customers` | No | No | `can_view_customers` | Phone masked if restricted | `toolsEngine.ts:1047` | Operational |
| `list_procedures_status` | No | No | `can_view_procedures` | `countryScope` | `toolsEngine.ts:1094` | Operational |
| `get_interviews_schedule` | No | No | `can_view_interviews` | `countryScope` | `toolsEngine.ts:1184` | Operational |
| `get_finance_summary` | No | No | `can_view_finance` (unmasked) | Office-wide | `toolsEngine.ts:1239` | Operational |
| `list_my_reminders_alerts` | No | No | Authenticated user | `userId` | `toolsEngine.ts:1318` | Operational |
| `draft_customer_message` | No | No | `can_view_customers` | Text draft only (never sends) | `toolsEngine.ts:1343` | Operational (Draft-Only) |
| `propose_create_reminder` | Queues Proposal | Yes (`approvalEngine`) | `can_view_requests`/`customers`/`procedures` | `userId` | `toolsEngine.ts:1402` -> `approvalEngine.ts:118` | Operational |
| `propose_add_customer_interaction` | Queues Proposal | Yes (`approvalEngine`) | `can_manage_customers` | Customer record | `toolsEngine.ts:1503` -> `approvalEngine.ts:170` | Operational |
| `propose_update_procedure_stage` | Queues Proposal | Yes (`approvalEngine`) | `can_manage_procedures` | Procedure + `countryScope` | `toolsEngine.ts:1590` -> `approvalEngine.ts:235` | Operational |
| `propose_adjust_request_quantity` | Queues Proposal | Yes (`approvalEngine`) | `can_manage_requests` | Request + `countryScope` | `toolsEngine.ts:1748` -> `approvalEngine.ts:340` | Operational |

---

## 3. Additional Implemented Handlers in `dispatchWasitBotTool` (`server/services/wasitBotTools.ts`)

| Tool Name | Risk Tier | Mutates Data | Required Perms | Implementation | Status |
|---|---|---|---|---|---|
| `query_system_data` | `TIER_1` | No | Domain-scoped (`assertAiPerm`) | `executeDynamicSystemQuery` (`wasitBotTools.ts:122-329`) | Operational |
| `save_taught_memory` | `TIER_2` | Yes (`botMemoryNotes`) | Any authenticated user (`OFFICE_POLICY` Owner-only) | `wasitBotTools.ts:385-395` | Operational |
| `toggle_system_freeze` | `TIER_3` | Yes (`office.settings.systemFrozen`) | `isOwner` only | `wasitBotTools.ts:397-415` | Operational |
| `list_recycle_bin` | `TIER_1` | No | `recycle:view` | `wasitBotTools.ts:417-429` | Operational |
| `query_audit_logs` | `TIER_1` | No | `audit:view` | `wasitBotTools.ts:431-443` | Operational |
| `find_candidate_alternatives` | `TIER_1` | No | `candidates:view` | `wasitBotTools.ts:445-466` | Operational |
| `list_employees_and_workload` | `TIER_1` | No | `employees:view` | `wasitBotTools.ts:468-479` | Operational |
| `add_whatsapp_internal_note` | `TIER_2` | Yes (`whatsappInternalNotes`) | `customers:view` | `wasitBotTools.ts:481-498` | Operational |
| Alias tools (`match_candidates_for_request`, `get_customer_360`, `get_candidate_details`, `list_procedures`, `list_interviews`, `list_overdue_invoices`, `get_employee_discipline_scores`) | `TIER_1` | No | Delegated | `wasitBotTools.ts:357-383` | Operational |

---

## 4. Cataloged Tools Without Execution Handlers (Disconnected / Silent No-Op)

The following tools exist in `WASIT_BOT_TOOL_CATALOG` (`wasitBotTools.ts:37-109`) and `wasitBotActionRegistry.ts`, **are NOT exposed in `getAllowedFunctionDeclarations`**, and if called via `dispatchWasitBotTool`, fall through to `executeAiTool` -> throw -> caught silently at `wasitBotTools.ts:503-509`:

- **WhatsApp Sending & Ops (7 tools):** `send_whatsapp_message`, `send_whatsapp_document`, `schedule_whatsapp_message`, `manage_whatsapp_chat`, `create_followup_task`, `record_payment_promise`, `search_whatsapp_chats`, `read_whatsapp_messages`, plus `bulk_whatsapp_send` (in `ACTION_REGISTRY` & `wasitLocalBrain.ts:229`).
- **Customers / Candidates / Requests CRUD (9 tools):** `create_customer`, `update_customer`, `archive_customer`, `add_customer_note`, `get_customer_statement`, `create_candidate`, `update_candidate`, `archive_candidate`, `create_request`, `update_request`, `close_or_reopen_request`, `create_matching_offer`, `update_offer_status`, `rescue_stalled_request`.
- **Interviews / Procedures / Finance / Office (18 tools):** `schedule_interview`, `reschedule_interview`, `cancel_interview`, `record_interview_result`, `advance_procedure_stage`, `update_procedure_details`, `run_musaned_check`, `assign_delegate`, `create_quote`, `update_quote`, `convert_quote_to_invoice`, `create_invoice`, `record_payment`, `record_expense`, `reverse_financial_entry`, `get_financial_summary`, `create_employee`, `update_employee_role_or_status`, `reassign_task_or_record`, `send_in_app_notification`, `restore_from_recycle_bin`, `export_report_file`, `undo_bot_action`, `navigate_and_focus_ui`.
