# Graph Report - wasit-erp-sys-main  (2026-12-03)

## Corpus Check
- 428 files · ~740,535 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 3, .example 1, .lock 1)

## Summary
- 3829 nodes · 16717 edges · 127 communities (115 shown, 12 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 335 edges (avg confidence: 0.93)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- server/security.ts
- package.json
- source-map/server/routes.ts
- source-map/server/ai/approvalEngine.ts
- RequestsView.tsx
- printDocument.ts
- ReportsView.tsx
- wasitEventEngine.ts
- ui.tsx
- InterviewsView.tsx
- ProcedureModals.tsx
- CustomersView.tsx
- types.ts
- getStore
- react
- App.tsx
- MatchingView.tsx
- CustomersView.tsx
- source-map/server/ai/aiRoutes.ts
- source-map/server/routes/whatsappOps.routes.ts
- providerAdapter.ts
- storeRepository.ts
- FinanceModals.tsx
- 2. Actual Implementation & Identified Phase 6 Gaps
- ui.tsx
- finance.routes.ts
- offlineDb.ts
- devConsole.ts
- watchdogService.ts
- store.ts
- FinanceView
- quantityService.ts
- errorTracker.ts
- source-map/src/components/ai/FloatingAiRobotLauncher.tsx
- VoiceRecorderController
- dependencies
- OfflineSyncManager
- DevLicensePanel.tsx
- financeSmartFilter.ts
- OfflineQueueItem
- WASIT AI Assistant — Master Reverse-Engineering Report (`AI_ASSISTANT_MASTER_REPORT.md`)
- WASIT ERP — Phase 7: Final Production Readiness Report
- DevSystemResetBackupPanel.tsx
- useOsPlatform.ts
- source-map/src/components/ai/AiAssistantDrawer.tsx
- useI18n
- WASIT AI Core — Foundation Implementation Plan (`AI_CORE_FOUNDATION_PLAN.md`)
- realtimeSync.ts
- verify-whatsapp-ops.ts
- WasitNotificationSoundEngine
- documentParser.ts
- pwaInstall.ts
- AppearanceStudioTab.tsx
- Memory & Learning Architecture (`AI_MEMORY_AND_LEARNING.md`)
- WASIT ERP — Phase 7: Distributed Architecture Assessment
- syncManager.ts
- server/ai/toolsEngine.ts
- source-map/server/security.ts
- candidates.routes.ts
- source-map/server/ai/providerAdapter.ts
- compilerOptions
- react
- server/services/wasitBotTools.ts
- source-map/server/services/watchdogService.ts
- NotificationsView.tsx
- cvParser.ts
- sw.js
- i18n.tsx
- finance.routes.ts
- Pillar-by-Pillar Mapping
- .reloadUserState
- server/services/wasitBotMemory.ts
- source-map/src/lib/navFocus.ts
- src/components/ai/BotControlCenterPanel.tsx
- source-map/src/components/whatsapp/WhatsAppOpsCenter.tsx
- listDraftsByUser
- qrCode.ts
- CandidatesView.tsx
- autoActivityLogger.ts
- GlobalSearchModal.tsx
- musanedAutoCheck.ts
- wasitCentralIntelligence.ts
- source-map/src/components/whatsapp/WhatsAppBulkCampaignTab.tsx
- README.md
- AI Assistant Execution Flows (`AI_EXECUTION_FLOWS.md`)
- deploy
- source-map/src/shared/permissionCatalog.ts
- useNavigationSpeed.ts
- WASIT ERP — Phase 7: Adversarial AI Evaluation Report
- WhatsApp Autonomous Messaging Investigation (`AI_WHATSAPP_AUTOMATION.md`)
- src/components/ai/FloatingAiRobotLauncher.tsx
- server/services/wasitMultiModelOrchestrator.ts
- WASIT ERP — Phase 7: Production Observability Report
- SupportView.tsx
- DevDatabasePanel.tsx
- Complete AI & WhatsApp File Inventory (`AI_FILE_INVENTORY.md`)
- AI Security, RBAC, Isolation & Approval Boundaries (`AI_SECURITY_AND_PERMISSIONS.md`)
- Complete AI Tool Registry (`AI_TOOL_REGISTRY.md`)
- WasitBrandLogo.tsx
- WASIT AI Assistant Architecture (`AI_ASSISTANT_ARCHITECTURE.md`)
- WASIT ERP — Phase 6: Universal Event Coverage Audit
- WASIT ERP — Master Baseline Forensic Audit (Post-Phase 7)
- ManagerSettingsDrawer.tsx
- Database & Configuration Dependencies (`AI_DATABASE_AND_CONFIGURATION.md`)
- AI Failure Analysis & Verified Blockers (`AI_FAILURE_ANALYSIS.md`)
- scripts
- WASIT ERP — Phase 5: Production Readiness & Offline/Sync Truthfulness Report
- 1. Existing Event Infrastructure Reconciled
- downloadPdfFromPrintHtml
- Unified Governed Tool Execution Architecture (`AI_TOOL_EXECUTION_ARCHITECTURE.md`)
- WasitSyncBus
- WASIT ERP — Phase 7: Baseline Forensic Revalidation Audit (Post-Phase 6)
- FinanceAttachmentsModal
- clientGuard.ts
- WASIT ERP — Phase 6: WAL Lifecycle Management Report
- WASIT ERP — Application Performance & Route Loading Report
- ledgerService.ts
- src/shared/permissionCatalog.ts
- AI Assistant UI & UX Transformation Report (Stage I — Part 12)
- defaultOfficeStamp.ts
- unpdf
- WASIT ERP — Phase 6: WhatsApp Delivery Reliability & Idempotency Report
- html-to-image
- 1. Cross-Tab Coordination Implementation
- WASIT ERP — Phase 7: WhatsApp Delivery Reliability Report

## God Nodes (most connected - your core abstractions)
1. `getStore()` - 259 edges
2. `useI18n()` - 218 edges
3. `saveStore()` - 186 edges
4. `react` - 163 edges
5. `apiRequest()` - 144 edges
6. `lucide-react` - 143 edges
7. `toLatinDigits()` - 110 edges
8. `Modal()` - 108 edges
9. `createApiRouter()` - 95 edges
10. `FinanceView()` - 74 edges

## Surprising Connections (you probably didn't know these)
- `8-Section Operational Workspace Architecture` --references--> `useI18n()`  [INFERRED]
  docs/ai-core-foundation/AI_ASSISTANT_UI_REPORT.md → src/i18n.tsx
- `3. Static Inspection of `scripts/verify-phase6-*.ts` & `PHASE7_PRODUCTION_READINESS_REPORT.md`` --references--> `OfflineSyncManager`  [INFERRED]
  docs/ai-core-foundation/MASTER_BASELINE_FORENSIC_AUDIT.md → src/lib/syncManager.ts
- `1. Exact Files Changed / Added` --references--> `WasitDomainEventStatus`  [INFERRED]
  docs/ai-core-foundation/PHASE2_EVENT_ENGINE_REPORT.md → src/shared/types.ts
- `AI, Bot & WhatsApp Collections in `DatabaseState` (`server/store.ts:216-254`)` --references--> `DatabaseState`  [INFERRED]
  docs/ai-assistant-technical-reference/AI_DATABASE_AND_CONFIGURATION.md → server/store.ts
- `Navigation Guide` --references--> `DatabaseState`  [INFERRED]
  docs/ai-assistant-technical-reference/README.md → server/store.ts

## Import Cycles
- 2-file cycle: `server/services/wasitBotEngine.ts -> server/services/wasitBotWorkflow.ts -> server/services/wasitBotEngine.ts`
- 4-file cycle: `server/ai/aiRoutes.ts -> server/services/wasitLivingSupervisor.ts -> server/whatsapp/whatsappManager.ts -> server/helpers/domainHelpers.ts -> server/ai/aiRoutes.ts`
- 5-file cycle: `server/ai/aiRoutes.ts -> server/services/wasitBotEngine.ts -> server/services/wasitBotTools.ts -> server/whatsapp/whatsappManager.ts -> server/helpers/domainHelpers.ts -> server/ai/aiRoutes.ts`
- 5-file cycle: `server/ai/aiRoutes.ts -> server/services/wasitLivingSupervisor.ts -> server/whatsapp/whatsappManager.ts -> server/whatsapp/whatsappIntelligence.ts -> server/helpers/domainHelpers.ts -> server/ai/aiRoutes.ts`

## Communities (127 total, 12 thin omitted)

### Community 0 - "server/security.ts"
Cohesion: 0.08
Nodes (44): express, BruteForceBucket, BruteForceLimiter, sanitizeDeep(), sanitizeServerString(), SKIP_SANITIZE_KEYS, verifySameOriginRequest(), buildCookieString() (+36 more)

### Community 1 - "package.json"
Cohesion: 0.10
Nodes (25): pdfjs-dist@^6.5.438, @vitejs/plugin-react@^6.1.1, devDependencies, autoprefixer@^10.4.21, esbuild@^0.27.0, tailwindcss@^4.3.3, @types/express@^4.17.21, @types/node@^22.14.0 (+17 more)

### Community 2 - "source-map/server/routes.ts"
Cohesion: 0.05
Nodes (74): runTests(), createApiRouter(), BotMemoryNote, listBotMemoryNotes(), listTaughtSynonyms(), MEMORY_FILE, queryEpisodicMemory(), readMemoryStore() (+66 more)

### Community 3 - "source-map/server/ai/approvalEngine.ts"
Cohesion: 0.09
Nodes (35): approveAndExecuteProposal(), ApproveProposalInput, rejectProposal(), getAiProviderAdapter(), computeEntityVersionHash(), FORBIDDEN_KEYS, PHONE_KEYS, scrubSensitiveText() (+27 more)

### Community 4 - "RequestsView.tsx"
Cohesion: 0.10
Nodes (49): DashboardCharts(), FinanceProfitabilityPanel(), FinanceProfitabilityPanelProps, formatBytes(), RequestCard(), CandidateNominationModal(), EditRequestModal(), formatBytes() (+41 more)

### Community 5 - "printDocument.ts"
Cohesion: 0.19
Nodes (42): CustomTemplateStudio(), UniversalCatalogItem, UniversalCategory, UniversalIndexResponse, UniversalPrintHub(), formatDate(), AnalyticsPrintCustomization, buildAnalyticsReportPrintHtml() (+34 more)

### Community 6 - "ReportsView.tsx"
Cohesion: 0.10
Nodes (38): ACTION_LABELS_AR, AuditLogResponse, AuditLogRow, FinanceAuditLogTab(), MetadataEditModal(), JournalAndVatTab(), createTableBlock(), createTextBlock() (+30 more)

### Community 7 - "wasitEventEngine.ts"
Cohesion: 0.05
Nodes (100): 3. Event Engine, WAL & Sync Control Center, 6. Capabilities Explicitly Missing (`NOT IMPLEMENTED`), Remaining Gaps Noted Honestly, Universal Event Coverage Audit (`EVENT_COVERAGE_AUDIT.md`), 1. Exact Files Changed / Added, 2. Event Architecture Diagram, 3. Storage & Durability Decisions, 4. Module-by-Module Event Coverage (+92 more)

### Community 8 - "ui.tsx"
Cohesion: 0.07
Nodes (47): AiAssistantDrawerProps, AiRichCardsProps, JobRoleBreakdownItem, METRIC_SERIES, RequestProgressPoint, StageDistributionItem, ConversionMetricsData, DashboardExecutiveInsights() (+39 more)

### Community 9 - "InterviewsView.tsx"
Cohesion: 0.09
Nodes (56): InterviewCard(), InterviewCardProps, BatchScheduleModal(), BatchScheduleModalProps, CancelInterviewModal(), CancelInterviewModalProps, defaultNextHourLocal(), RecordOutcomeModal() (+48 more)

### Community 10 - "ProcedureModals.tsx"
Cohesion: 0.06
Nodes (76): EntityActivityLogPanel(), ClientFileSubTab, ClientFinancialFileDrawer(), EntityActivityLogPanel(), EntityLogsApiResponse, MODULE_BADGE_CLS, MODULE_LABELS, ENTITY_TYPE_BADGE (+68 more)

### Community 11 - "CustomersView.tsx"
Cohesion: 0.10
Nodes (33): CustomersSearchFilterBar(), CustomersSearchFilterBarProps, NATURAL_EXAMPLES, ARABIC_INDIC_MAP, ARABIC_STOP_WORDS, buildActiveFilterChips(), CITY_DICTIONARY, ClientInvoiceBrief (+25 more)

### Community 12 - "types.ts"
Cohesion: 0.03
Nodes (66): 2. Learning, Skill Distillation & Rollback (`wasitSelfLearningEngine.ts` & `wasitBotV3Engine.ts`), ResolvedActivityMeta, JournalRow, PayrollResponse, ProcedureTimelineItem, BotEmployeeTask, BotInternalActivityLog, BotKnowledgeSource (+58 more)

### Community 13 - "getStore"
Cohesion: 0.07
Nodes (89): runTests(), createApiRouter(), generateDailyExecutiveDigest(), listTaughtSynonyms(), queryEpisodicMemory(), reviewTaughtSynonym(), saveTaughtSynonym(), executeDynamicSystemQuery() (+81 more)

### Community 14 - "react"
Cohesion: 0.05
Nodes (79): 4.2 Heavy Shared Chunks Observed (Out of Scope for This Pass, Recommended Next), lucide-react, react, EmbeddedWaChat, EmbeddedWaMessage, BotFloatingLivingWidget(), BatchCvUploadModal(), BatchCvUploadModalProps (+71 more)

### Community 15 - "App.tsx"
Cohesion: 0.08
Nodes (48): AiAssistantDrawer, App(), AppShell(), AuthMeResponse, BotFloatingLivingWidget, CandidatesView, CustomersView, DashboardView (+40 more)

### Community 16 - "MatchingView.tsx"
Cohesion: 0.09
Nodes (55): AiApprovalCard(), AiAssistantDrawer(), blobToBase64(), formatTimer(), MODEL_TIER_OPTIONS, PERSONA_OPTIONS, QuickPrompt, SafeFormattedText() (+47 more)

### Community 17 - "CustomersView.tsx"
Cohesion: 0.14
Nodes (28): Client360Modal(), Client360TabKey, CompactClientCard(), buildSafeWhatsAppUrl(), buildWhatsAppCandidateProposalMessage(), ClientOfficeBranding, computeSmartPresetCounts(), CustomersRbacFlags (+20 more)

### Community 18 - "source-map/server/ai/aiRoutes.ts"
Cohesion: 0.05
Nodes (101): AiRouterDeps, assertCanManageAssistantSettings(), computeUsageSummary(), createAiRouter(), getActorFromReq(), getOfficeAiRuntimeConfig(), resolveRequestLanguage(), toPublicAiSettings() (+93 more)

### Community 19 - "source-map/server/routes/whatsappOps.routes.ts"
Cohesion: 0.06
Nodes (72): runTests(), runTests(), getFinanceOwnerAndManagerIds(), assertWhatsAppAdmin(), isWhatsAppAdmin(), registerWhatsAppRoutes(), botAssistSchema, createAutomationRuleSchema (+64 more)

### Community 20 - "providerAdapter.ts"
Cohesion: 0.09
Nodes (32): CachedModelSelection, GeminiModelEntry, modelCache, pickBestFlashModel(), resolveWorkingGeminiModel(), ACTIVE_AI_MODEL, AiConnectionTestResult, AiGenerateWithToolsParams (+24 more)

### Community 21 - "storeRepository.ts"
Cohesion: 0.16
Nodes (21): evaluateWhereClause(), executeGuardedSql(), MUTATING_VERBS, parseValueLiteral(), splitTopLevelCommas(), SqlExecutionRequest, SqlExecutionResult, createTableSnapshot() (+13 more)

### Community 22 - "FinanceModals.tsx"
Cohesion: 0.15
Nodes (27): AttachmentModalTarget, MetadataEditTarget, NewInvoiceModal(), handleSubmit(), NewQuoteModal(), handleSubmit(), ReversalModal(), createDefaultLineItem() (+19 more)

### Community 23 - "2. Actual Implementation & Identified Phase 6 Gaps"
Cohesion: 0.29
Nodes (6): 1. Purpose, 2.1 Event Coverage (`server/services/wasitBotTools.ts`, `server/middleware/autoActivityLogger.ts`), 2.4 WAL Lifecycle Management (`server/services/wasitEventEngine.ts`), 2.5 Central Intelligence Fairness & Pilot Mode (`server/services/wasitCentralIntelligence.ts`), 2. Actual Implementation & Identified Phase 6 Gaps, WASIT ERP — Phase 6: Baseline Forensic Audit (Post-Phase 5)

### Community 24 - "ui.tsx"
Cohesion: 0.15
Nodes (22): EntityJumpDetail, PageHeaderProps, ToastItem, useBodyScrollLock(), BUTTON_SIZE_CLS, BUTTON_VARIANT_CLS, ICON_ONLY_SIZE_CLS, WasitActionButton() (+14 more)

### Community 25 - "finance.routes.ts"
Cohesion: 0.14
Nodes (129): xlsx, zod, sanitizeJsonBodyMiddleware(), buildPublicRuntimePolicy(), parseBackendErrorStack(), recordTelemetryError(), parseRecruitmentDocument(), applyHandoverHiredToLineItem() (+121 more)

### Community 26 - "offlineDb.ts"
Cohesion: 0.19
Nodes (18): useOfflineDraft(), clearOfflineShellSnapshot(), clearUserReadCacheAndDrafts(), deleteDraft(), deleteQueueItem(), getDraft(), invalidateReadCachePrefix(), memCache (+10 more)

### Community 27 - "devConsole.ts"
Cohesion: 0.12
Nodes (33): getClientIp(), hashSaltedSha256(), verifyConstantTimeSecret(), verifySaltedSha256(), buildTotpOtpAuthUri(), decodeBase32(), generateFormattedVaultKey(), generateStrongTemporaryPassword() (+25 more)

### Community 28 - "watchdogService.ts"
Cohesion: 0.06
Nodes (48): 1. Scheduler Consolidation (Single Authoritative Background Loop), Remediation Implemented, check(), main(), applyServerSecurityHeaders(), DIST_DIR, rootEnvLocalPath, rootEnvPath (+40 more)

### Community 29 - "store.ts"
Cohesion: 0.05
Nodes (57): BotOperationsRepository, CandidatesRepository, commitWithAudit(), CustomersRepository, EmployeesRepository, FinanceRepository, InterviewsRepository, ProceduresRepository (+49 more)

### Community 30 - "FinanceView"
Cohesion: 0.08
Nodes (26): buildFinanceTabPdfReport(), isInvoiceOverdue(), FinanceView(), getInvoiceWhatsAppHref(), getQuoteWhatsAppHref(), getReceiptWhatsAppHref(), handleApproveExpense(), handleConvertQuote() (+18 more)

### Community 31 - "quantityService.ts"
Cohesion: 0.29
Nodes (8): aggregateRequestQuantities(), canAllocateSlot(), computeLineItemQuantities(), QuantitySnapshot, evaluateReservationEligibility(), ReservationEligibilityResult, CandidateReservation, QuantityMetrics

### Community 32 - "errorTracker.ts"
Cohesion: 0.09
Nodes (14): ErrorBoundary, ErrorBoundaryProps, ErrorBoundaryState, cleanFilePath(), ClientErrorPayload, installGlobalErrorTrackers(), ParsedStackFrame, parseStackTraceLocation() (+6 more)

### Community 33 - "source-map/src/components/ai/FloatingAiRobotLauncher.tsx"
Cohesion: 0.28
Nodes (10): BotFloatingLivingWidget(), clampPoint(), FloatingAiRobotLauncher(), FloatingAiRobotLauncherProps, getDefaultPosition(), loadSavedPosition(), Point, WasitRobotAvatar() (+2 more)

### Community 34 - "VoiceRecorderController"
Cohesion: 0.36
Nodes (4): downsampleFloat32(), encodeWavFromFloat32(), VoiceRecorderController, VoiceRecordingResult

### Community 35 - "dependencies"
Cohesion: 0.06
Nodes (33): dependencies, dotenv@^17.2.3, exceljs@^4.4.0, express@^4.21.2, firebase@^13.4.0, @google/genai@^3.6.1, jspdf@^4.2.1, lucide-react@^0.546.0 (+25 more)

### Community 36 - "OfflineSyncManager"
Cohesion: 0.23
Nodes (3): main(), computeBackoffMs(), OfflineSyncManager

### Community 37 - "DevLicensePanel.tsx"
Cohesion: 0.13
Nodes (30): LICENSE_PLAN_LABELS_AR, clearDevAuthCredentials(), DevApiError, devApiRequest(), setDevAuthCredentials(), buildErrorFixPrompt(), DevAuthScreen(), DevAuthScreenProps (+22 more)

### Community 38 - "financeSmartFilter.ts"
Cohesion: 0.15
Nodes (27): buildInvoiceWhatsAppHrefHelper(), buildQuoteWhatsAppHrefHelper(), buildReceiptWhatsAppHrefHelper(), FinancePdfReportParams, buildFinanceWhatsAppHref(), calculateVatTotals(), detectNaturalPreset(), escapeCsvFormulaCell() (+19 more)

### Community 39 - "OfflineQueueItem"
Cohesion: 0.50
Nodes (4): 2.2 Offline-First Client Synchronization (`src/lib/offlineDb.ts`, `src/lib/syncManager.ts`, `src/components/ai/SyncCenterDrawer.tsx`), OfflineQueuedError, OfflineQueueItem, SyncItemStatus

### Community 40 - "WASIT AI Assistant — Master Reverse-Engineering Report (`AI_ASSISTANT_MASTER_REPORT.md`)"
Cohesion: 0.50
Nodes (3): 1. Executive Answers to the 12 Core Questions, 2. Feature Maturity Matrix, WASIT AI Assistant — Master Reverse-Engineering Report (`AI_ASSISTANT_MASTER_REPORT.md`)

### Community 41 - "WASIT ERP — Phase 7: Final Production Readiness Report"
Cohesion: 0.40
Nodes (4): 1. Verification Summary, 2. Honest Readiness Boundaries, 3. Final Engineering Verdict, WASIT ERP — Phase 7: Final Production Readiness Report

### Community 42 - "DevSystemResetBackupPanel.tsx"
Cohesion: 0.19
Nodes (16): DevSecurityVaultPanel(), DevSecurityVaultPanelProps, formatFreezeTimer(), PendingVaultAction, DevSystemResetBackupPanel(), DevSystemResetBackupPanelProps, PendingSystemAction, SELECTIVE_MODULE_ITEMS (+8 more)

### Community 43 - "useOsPlatform.ts"
Cohesion: 0.60
Nodes (4): detectOsPlatform(), formatShortcutHint(), OsPlatform, useOsPlatform()

### Community 44 - "source-map/src/components/ai/AiAssistantDrawer.tsx"
Cohesion: 0.12
Nodes (17): AiApprovalCard(), AiApprovalCardProps, AiAssistantDrawer(), AiAssistantDrawerProps, blobToBase64(), formatTimer(), MODEL_TIER_OPTIONS, PERSONA_OPTIONS (+9 more)

### Community 45 - "useI18n"
Cohesion: 0.05
Nodes (78): RFC-4180, COMMON_NATIONALITIES, COMMON_PROFESSIONS, createDefaultLineItem(), QuickLineItemDraft, QuickRequestModal(), AccountStatementTab(), StatementResponse (+70 more)

### Community 46 - "WASIT AI Core — Foundation Implementation Plan (`AI_CORE_FOUNDATION_PLAN.md`)"
Cohesion: 0.33
Nodes (5): 1. Reconciled Runtime Reality, 3. Existing Services Reused, 4. Backward Compatibility, Security & Rollback Plan, 5. Verification Strategy, WASIT AI Core — Foundation Implementation Plan (`AI_CORE_FOUNDATION_PLAN.md`)

### Community 47 - "realtimeSync.ts"
Cohesion: 0.11
Nodes (24): cachedBranding, DEFAULT_BRANDING, extractOfficeBranding(), OfficeBrandingState, publishOfficeBrandingUpdate(), useOfficeBranding(), WASIT_OFFICE_BRANDING_EVENT, emitDataMutation() (+16 more)

### Community 48 - "verify-whatsapp-ops.ts"
Cohesion: 0.05
Nodes (105): 1. Storage Architecture (`server/store.ts`), AI, Bot & WhatsApp Collections in `DatabaseState` (`server/store.ts:216-254`), 2. Exact Files to Change (Smallest Safe Vertical Slice), 1. Scope Implemented (Smallest Safe Vertical Slice), 2. Unresolved Blockers & Next Slice Dependencies, 3. Verification Evidence (Observed After Final Edit), Modified Files, WASIT AI Core — Foundation Implementation Report (`AI_FOUNDATION_IMPLEMENTATION_REPORT.md`) (+97 more)

### Community 51 - "documentParser.ts"
Cohesion: 0.24
Nodes (20): cleanSpaces(), ColumnBand, ColumnFieldKey, computeMissingFields(), detectBackout(), formatExcelCell(), HEADER_ALIASES, inferCustomerType() (+12 more)

### Community 52 - "pwaInstall.ts"
Cohesion: 0.18
Nodes (10): react-dom@^19.0.1, react-dom, ActiveTooltip, GlobalTooltipLayer(), BeforeInstallPromptEvent, isIosSafari(), isStandalonePwa(), listeners (+2 more)

### Community 53 - "AppearanceStudioTab.tsx"
Cohesion: 0.23
Nodes (17): AppearanceStudioTab(), adjustHexBrightness(), applyAppearanceToDocument(), CURATED_THEMES, CuratedThemePreset, DENSITY_OPTIONS, FONT_OPTIONS, FontOption (+9 more)

### Community 54 - "Memory & Learning Architecture (`AI_MEMORY_AND_LEARNING.md`)"
Cohesion: 0.50
Nodes (3): 1. Three-Layer Memory Architecture, 3. Employee Isolation & Retention Rules, Memory & Learning Architecture (`AI_MEMORY_AND_LEARNING.md`)

### Community 55 - "WASIT ERP — Phase 7: Distributed Architecture Assessment"
Cohesion: 0.50
Nodes (3): 1. Current Single-Process JSON + WAL Limitations, 2. Target Multi-Instance Migration Architecture (Design Only — Not Executed), WASIT ERP — Phase 7: Distributed Architecture Assessment

### Community 56 - "syncManager.ts"
Cohesion: 0.16
Nodes (14): 1. Executive Summary & Exact Root Causes of ONLINE/OFFLINE Flickering, 2. Unified Connectivity State Model (Implemented), 3. Classification: Implemented vs Tested vs Verified vs Limitations, 4. Verification Results, WASIT ERP — Connectivity & Synchronization Reliability Report, OfflineDraftEntry, ConnectivityConfig, describeMutationAction() (+6 more)

### Community 57 - "server/ai/toolsEngine.ts"
Cohesion: 0.05
Nodes (109): AiRouterDeps, assertCanManageAssistantSettings(), computeUsageSummary(), createAiRouter(), getActorFromReq(), getOfficeAiRuntimeConfig(), resolveRequestLanguage(), toPublicAiSettings() (+101 more)

### Community 58 - "source-map/server/security.ts"
Cohesion: 0.05
Nodes (44): canManageExternalSettings(), canManageExternalTemplates(), EXTERNAL_ANY_VIEW_PERMS, FINANCE_ANY_VIEW_PERMS, getCountryScopedProcedureRecipients(), getInterviewAlertRecipients(), getRequestManagerUserIds(), isInterviewInCountryScope() (+36 more)

### Community 59 - "candidates.routes.ts"
Cohesion: 0.09
Nodes (83): 1. Existing Event Infrastructure Reconciled, approveAndExecuteProposal(), ApproveProposalInput, withOrderedLocks(), advanceReminderTimestamp(), buildSafeCandidateInterviewMarkdown(), createNotification(), enqueueOutbox() (+75 more)

### Community 60 - "source-map/server/ai/providerAdapter.ts"
Cohesion: 0.09
Nodes (34): CachedModelSelection, GeminiModelEntry, modelCache, pickBestFlashModel(), resolveWorkingGeminiModel(), ACTIVE_AI_MODEL, AiConnectionTestResult, AiGenerateWithToolsParams (+26 more)

### Community 61 - "compilerOptions"
Cohesion: 0.11
Nodes (17): compilerOptions, allowImportingTsExtensions, allowJs, experimentalDecorators, isolatedModules, jsx, lib, module (+9 more)

### Community 62 - "react"
Cohesion: 0.04
Nodes (74): ApprovedCandidateOption, ClientOption, StationPayload, WhatsAppStation(), OpsCandidateOption, OpsChatThread, OpsClientOption, OpsKpiCounters (+66 more)

### Community 63 - "server/services/wasitBotTools.ts"
Cohesion: 0.07
Nodes (46): 1. State Machine & Lifecycle, Workflow Execution Engine Design (`AI_WORKFLOW_EXECUTION_DESIGN.md`), 2.4 Operational Incident Lifecycle & Governed Tool Execution (`wasitCentralIntelligence.ts`, `wasitBotEngine.ts`, `wasitBotWorkflow.ts`), 1. Governed Skills & Tools Registry (`server/services/wasitSkillRegistry.ts`), 3. Verification, Governed Skills Registry & Isolated Engineering Agent Report, ACTION_REGISTRY, BotActionPolicy (+38 more)

### Community 64 - "source-map/server/services/watchdogService.ts"
Cohesion: 0.10
Nodes (31): DIST_DIR, rootEnvLocalPath, rootEnvPath, checkAndRunScheduledEodDispatch(), processPendingWorkflowQueue(), ensureWorkerHealthRecord(), getSupervisorHealthSnapshot(), getWorkerSpecs() (+23 more)

### Community 65 - "NotificationsView.tsx"
Cohesion: 0.14
Nodes (23): SmartAlertsStripProps, NotificationBellDropdown(), NotificationBellDropdownProps, extractEntityTargetFromText(), jumpToEntity(), ToastHost(), getNotificationCategoryLabelAr(), getOutboxStatusLabelAr() (+15 more)

### Community 66 - "cvParser.ts"
Cohesion: 0.12
Nodes (25): buildStructuredCvMarkdown(), cleanNameFromFilename(), cleanTrailingFieldLeak(), extractCvText(), extractHeightCm(), extractWeightKg(), isPlausiblePersonName(), isPlausibleVerbatimJobTitle() (+17 more)

### Community 68 - "i18n.tsx"
Cohesion: 0.09
Nodes (41): EmployeeLifecycleAuditPanel(), EmployeeTaskItem, EmployeeTasksResponse, fmtDuration(), computeClientModuleVisibility(), OfficePermissionPreviewModal(), OfficePermissionPreviewModalProps, PermissionPreviewDraft (+33 more)

### Community 69 - "finance.routes.ts"
Cohesion: 0.27
Nodes (16): syncFinanceSmartAlerts(), computeRequestProfitabilityAndDelegateDues(), computeVatBreakdown(), findDuplicateBankReference(), getFinanceSettings(), roundSar(), getFinanceOwnerAndManagerIds(), isFinanceOwnerOrManager() (+8 more)

### Community 70 - "Pillar-by-Pillar Mapping"
Cohesion: 0.20
Nodes (9): 1. Command Center (Control Plane & Hybrid Model Router), 2. Experience Memory (Episodic, Semantic & Conversational Context), 3. Knowledge Acquisition (Institutional Rules & Custom KB), 4. Pattern Discovery (Self-Learning & Predictive Intelligence), 6. Skills Registry & Governed Tool Execution, 7. Engineering Agent (System Diagnostics & Self-Healing), Architecture Overview, Pillar-by-Pillar Mapping (+1 more)

### Community 71 - ".reloadUserState"
Cohesion: 0.23
Nodes (10): 1. Architecture & Enhancements, 2. Conflict & Security Replay Matrix, 3. Honest Browser Storage Limitations, WASIT ERP — Phase 6: Offline-First Synchronization Integrity Report, main(), main(), clearAllUserOfflineData(), isValidQueueItem() (+2 more)

### Community 72 - "server/services/wasitBotMemory.ts"
Cohesion: 0.08
Nodes (40): 1. Overview, 2. Experience Memory Schema (`ExperienceMemoryRecord`), 3. Country-Scope Isolation (`queryExperienceMemory` & `getExperienceMemoryById`), 4. Lifecycle Operations, 5. Verification Summary, Self-Learning Memory Report (Stage E & F — Persistent Experience Memory), runTests(), BotMemoryNote (+32 more)

### Community 73 - "source-map/src/lib/navFocus.ts"
Cohesion: 0.12
Nodes (18): canAccessSection(), CANONICAL_ROLE_GROUPS, consumedReportHandoffIds, consumePendingOfficialReportDraft(), getCanonicalGroupIndex(), getDefaultAllowedSection(), matchesRoleFilter(), navigateToWhatsAppChat() (+10 more)

### Community 74 - "src/components/ai/BotControlCenterPanel.tsx"
Cohesion: 0.11
Nodes (22): 1. Overview, 2. Multi-Domain Pattern Discovery & Correlation-vs-Causation, 3. Learning Effectiveness Evaluation (`evaluateLearningEffectiveness(dataset)`), 4. Observed Synthetic Benchmark Results (`scripts/verify-master-memory-learning.ts`), Knowledge Acquisition & Learning Evaluation Report (Stage E & F), 4. Offline Capability Matrix, 1. Pilot Modes, 2. Rollback Procedure (+14 more)

### Community 75 - "source-map/src/components/whatsapp/WhatsAppOpsCenter.tsx"
Cohesion: 0.10
Nodes (6): WhatsAppAutomationPanel(), WhatsAppBulkCampaignTab(), EMPTY_KPI, WhatsAppOpsCenter(), clearPendingWhatsAppCompose(), getPendingWhatsAppCompose()

### Community 77 - "qrCode.ts"
Cohesion: 0.17
Nodes (17): buildZatcaTlvBase64(), encodeByteCodewords(), encodeTlvField(), evaluateMaskPenalty(), FORMAT_INFO_M, generateQrMatrix(), GF_EXP, GF_LOG (+9 more)

### Community 78 - "CandidatesView.tsx"
Cohesion: 0.09
Nodes (49): CandidateMarkdownModal(), CandidateMarkdownModalProps, renderInlineBold(), CandidatePrintModalProps, CandidateShareModal(), CandidateShareModalProps, CandidateDocumentPreviewModal(), CandidateFullProfileModal() (+41 more)

### Community 79 - "autoActivityLogger.ts"
Cohesion: 0.52
Nodes (6): autoLogSuccessfulMutation(), extractEntityFromBodies(), inferActionLabelAr(), inferDomainEventType(), inferEventDomain(), inferModuleFromPath()

### Community 80 - "GlobalSearchModal.tsx"
Cohesion: 0.27
Nodes (10): CATEGORY_TABS, getCategoryIcon(), getCategoryLabel(), GlobalSearchEntityType, GlobalSearchModal(), GlobalSearchResponse, GlobalSearchResultItem, looksLikeIsoTimestamp() (+2 more)

### Community 81 - "musanedAutoCheck.ts"
Cohesion: 0.25
Nodes (10): playwright-core@^1.65.1, playwright-core, fillRobustInput(), hasCaptchaOrWafGate(), launchSystemBrowser(), MUSANED_URLS, MusanedAutoVerifyInput, MusanedAutoVerifyResult (+2 more)

### Community 82 - "wasitCentralIntelligence.ts"
Cohesion: 0.03
Nodes (96): 1. Core Conversational Assistant & Hybrid Routing, 2. Tool Execution, Catalog & Action Governance, 4. Central Intelligence, Living Supervisor & Autonomous Operations, 5. Memory, Self-Learning, Skills Registry & Knowledge Acquisition, AI Assistant Capability Matrix (Forensic Source Audit), 1. Executive Summary, 2. Endpoints & Governance, 3. Command Center Data Model (+88 more)

### Community 83 - "source-map/src/components/whatsapp/WhatsAppBulkCampaignTab.tsx"
Cohesion: 0.11
Nodes (14): ControlCenterPayload, BotEmbeddedWhatsAppPanel(), EmbeddedWaChat, EmbeddedWaMessage, EvalEntry, Props, TRIGGERS, PreviewRecipient (+6 more)

### Community 84 - "README.md"
Cohesion: 0.20
Nodes (5): Prioritized AI Development Roadmap (`AI_DEVELOPMENT_ROADMAP.md`), 1. Two Parallel Provider Implementations, AI Model Orchestration (`AI_MODEL_ORCHESTRATION.md`), Navigation Guide, WASIT ERP — AI Assistant Technical Reference

### Community 85 - "AI Assistant Execution Flows (`AI_EXECUTION_FLOWS.md`)"
Cohesion: 0.20
Nodes (10): 1. Overall AI Architecture, 2. User Message Lifecycle, 3. AI Model Orchestration and Failover, 4. Tool Discovery and Execution, 5. Memory Retrieval and Storage, 6. Autonomous Workflow Lifecycle, 7. WhatsApp Message Lifecycle (Manual vs. Autonomous), 8. Background Scheduler and Queue Architecture (+2 more)

### Community 86 - "deploy"
Cohesion: 0.18
Nodes (10): build, buildCommand, builder, deploy, healthcheckPath, healthcheckTimeout, restartPolicyMaxRetries, restartPolicyType (+2 more)

### Community 87 - "source-map/src/shared/permissionCatalog.ts"
Cohesion: 0.24
Nodes (7): getPermissionLabel(), getPermissionMeta(), groupPermissionsByModule(), PERMISSION_CATALOG_LIST, PERMISSION_META_MAP, PermissionMeta, ROLE_DEFAULT_PERMISSIONS

### Community 88 - "useNavigationSpeed.ts"
Cohesion: 0.27
Nodes (9): NavigationSpeedPill(), NavigationSpeedPillProps, getNavigationSpeedRating(), NavigationSpeedEntry, NavigationSpeedRating, NavigationSpeedTier, nowMs(), useNavigationSpeed() (+1 more)

### Community 90 - "WhatsApp Autonomous Messaging Investigation (`AI_WHATSAPP_AUTOMATION.md`)"
Cohesion: 0.22
Nodes (8): A. Trigger, B. Decision, C. Authorization, D. Execution (The Exact Failure Chain), E. Queue and Scheduler, F. Connection and Reliability (`whatsappManager.ts` + `whatsappReliability.ts`), G. Observability, WhatsApp Autonomous Messaging Investigation (`AI_WHATSAPP_AUTOMATION.md`)

### Community 91 - "src/components/ai/FloatingAiRobotLauncher.tsx"
Cohesion: 0.36
Nodes (8): clampPoint(), FloatingAiRobotLauncher(), FloatingAiRobotLauncherProps, getDefaultPosition(), loadSavedPosition(), Point, WasitRobotAvatar(), WasitRobotAvatarProps

### Community 92 - "server/services/wasitMultiModelOrchestrator.ts"
Cohesion: 0.19
Nodes (16): callConfiguredProviderText(), createDefaultBotEngineConfig(), createDefaultBotEngineStats(), getBotEngineConfigInternal(), orchestrateMultiModelPrompt(), PROVIDER_DEFAULT_MODELS, PROVIDER_URLS, recordEngineUsageStat() (+8 more)

### Community 94 - "SupportView.tsx"
Cohesion: 0.08
Nodes (50): LinkableRecordOption, MissingParentItem, PreviewFieldRow, RecycleBinPreviewData, RecycleBinPreviewModal(), RecycleBinSettingsModal(), BackupRestoreTab(), BrandingContentTab() (+42 more)

### Community 95 - "DevDatabasePanel.tsx"
Cohesion: 0.24
Nodes (9): DbHealthSummary, DevDatabasePanel(), DevDatabasePanelProps, formatCellValue(), renderHighlightedSql(), SnapshotMeta, SQL_KEYWORDS, SqlResultState (+1 more)

### Community 96 - "Complete AI & WhatsApp File Inventory (`AI_FILE_INVENTORY.md`)"
Cohesion: 0.33
Nodes (5): 1. Backend AI Core (`server/ai/`), 2. Backend Autonomous Bot & Living Services (`server/services/`), 3. WhatsApp Infrastructure (`server/whatsapp/` & `server/routes/whatsapp*.ts`), 4. Shared, Frontend AI/WhatsApp & Verification Scripts, Complete AI & WhatsApp File Inventory (`AI_FILE_INVENTORY.md`)

### Community 97 - "AI Security, RBAC, Isolation & Approval Boundaries (`AI_SECURITY_AND_PERMISSIONS.md`)"
Cohesion: 0.33
Nodes (5): 1. Authentication & Actor Construction (`server/ai/rbacPolicy.ts`), 2. Pre-Model Firewall & Prompt Injection Defense, 3. Data Isolation (`countryScope` & Employee Memory), 4. Two-Step Approval & Risk Tiers, AI Security, RBAC, Isolation & Approval Boundaries (`AI_SECURITY_AND_PERMISSIONS.md`)

### Community 98 - "Complete AI Tool Registry (`AI_TOOL_REGISTRY.md`)"
Cohesion: 0.33
Nodes (5): 1. Critical Architectural Split: 63 Cataloged vs. 15 LLM-Exposed Tools, 2. The 15 LLM-Exposed & Implemented Tools (`server/ai/toolsEngine.ts`), 3. Additional Implemented Handlers in `dispatchWasitBotTool` (`server/services/wasitBotTools.ts`), 4. Cataloged Tools Without Execution Handlers (Disconnected / Silent No-Op), Complete AI Tool Registry (`AI_TOOL_REGISTRY.md`)

### Community 99 - "WasitBrandLogo.tsx"
Cohesion: 0.28
Nodes (7): SIZE_MAP, WasitBrandLogo(), WasitBrandLogoProps, WasitBrandLogoSize, SECTION_LABELS_AR, WasitSectionLoader(), WasitSectionLoaderProps

### Community 100 - "WASIT AI Assistant Architecture (`AI_ASSISTANT_ARCHITECTURE.md`)"
Cohesion: 0.40
Nodes (4): 1. High-Level Architectural Reality, 2. Overall Architecture Diagram, 3. Subsystem Responsibilities & Wiring Reality, WASIT AI Assistant Architecture (`AI_ASSISTANT_ARCHITECTURE.md`)

### Community 101 - "WASIT ERP — Phase 6: Universal Event Coverage Audit"
Cohesion: 0.40
Nodes (4): 1. Summary, 2. Direct AI Tool Classification (`wasitBotTools.ts`), 3. Coverage Verification Status, WASIT ERP — Phase 6: Universal Event Coverage Audit

### Community 102 - "WASIT ERP — Master Baseline Forensic Audit (Post-Phase 7)"
Cohesion: 0.25
Nodes (7): 1. Executive Summary, 2. Live Baseline Execution Results (Observed), 3. Static Inspection of `scripts/verify-phase6-*.ts` & `PHASE7_PRODUCTION_READINESS_REPORT.md`, 4. Duplicate Services & Scheduler Audit, 5. `storage/` Forensics & Test Artifact Findings, 6. Recommended Remediation Actions, WASIT ERP — Master Baseline Forensic Audit (Post-Phase 7)

### Community 103 - "ManagerSettingsDrawer.tsx"
Cohesion: 0.22
Nodes (8): FEATURE_ITEMS, ManagerSettingsDrawerProps, PLACEHOLDER_TOKENS, SLA_STAGE_ITEMS, TEMPLATE_ITEMS, ExternalProcedureFeatureFlags, ExternalProcedureSlaDays, ExternalProcedureTemplates

### Community 104 - "Database & Configuration Dependencies (`AI_DATABASE_AND_CONFIGURATION.md`)"
Cohesion: 0.50
Nodes (3): 2. Environment Variable Names (Values Never Exposed), 3. Runtime & External Dependencies, Database & Configuration Dependencies (`AI_DATABASE_AND_CONFIGURATION.md`)

### Community 105 - "AI Failure Analysis & Verified Blockers (`AI_FAILURE_ANALYSIS.md`)"
Cohesion: 0.50
Nodes (3): 1. Primary Failure: Why Autonomous WhatsApp Messaging Does Not Happen, 2. Secondary Architectural Bugs & Disconnections, AI Failure Analysis & Verified Blockers (`AI_FAILURE_ANALYSIS.md`)

### Community 106 - "scripts"
Cohesion: 0.29
Nodes (7): scripts, build, clean, dev, lint, preview, start

### Community 107 - "WASIT ERP — Phase 5: Production Readiness & Offline/Sync Truthfulness Report"
Cohesion: 0.40
Nodes (4): 2. Production Observability, 3. Production Deployment Verdict, Conditions & Boundaries, WASIT ERP — Phase 5: Production Readiness & Offline/Sync Truthfulness Report

### Community 109 - "downloadPdfFromPrintHtml"
Cohesion: 0.38
Nodes (7): CandidatePrintModal(), blobToDataUri(), downloadPdfFromPrintHtml(), downloadPrintableHtml(), getEmbeddedFontCss(), getLogoDataUri(), triggerIframePrint()

### Community 112 - "WASIT ERP — Phase 7: Baseline Forensic Revalidation Audit (Post-Phase 6)"
Cohesion: 0.33
Nodes (5): 1. Event Coverage Reconciliation, 2. Offline Multi-Tab Synchronization Gap, 3. WAL Compaction & Crash Recovery Verification, 4. AI Evaluation Honesty, WASIT ERP — Phase 7: Baseline Forensic Revalidation Audit (Post-Phase 6)

### Community 113 - "FinanceAttachmentsModal"
Cohesion: 0.33
Nodes (7): FinanceAttachmentsModal(), handleNewFile(), handleReplaceFile(), formatFileSize(), readFileAsBase64(), handleFileSelect(), handleFileSelect()

### Community 114 - "clientGuard.ts"
Cohesion: 0.50
Nodes (4): ClientGuardOptions, installClientSecurityGuard(), isInspectionShortcut(), SECURITY_GUARD_TOAST_AR

### Community 116 - "WASIT ERP — Phase 6: WAL Lifecycle Management Report"
Cohesion: 0.50
Nodes (3): 1. Implementation, 2. Verification Results, WASIT ERP — Phase 6: WAL Lifecycle Management Report

### Community 117 - "WASIT ERP — Application Performance & Route Loading Report"
Cohesion: 0.15
Nodes (12): 1. Executive Summary & Root Causes, 2.1 Backend API Latency & Payload Size (`GET /api/dashboard/overview`), 2.2 Frontend Bundle & Chunk Sizes (`vite build`), 2. Measured Before vs. After Performance, 3.1 `server/routes/dashboard.routes.ts`, 3.2 `src/views/DashboardView.tsx`, 3. Optimizations Implemented, 4.1 Frontend Routes & Lazy Chunks (+4 more)

### Community 118 - "ledgerService.ts"
Cohesion: 0.38
Nodes (5): computeInvoiceBalance(), computeInvoiceBreakdown(), InvoiceTaxBreakdown, roundSar(), SAUDI_VAT_RATE

### Community 119 - "src/shared/permissionCatalog.ts"
Cohesion: 0.21
Nodes (9): groupPermissionsArabic(), PERMISSION_ARABIC_MAP, PermissionArabicMeta, groupPermissionsByModule(), PERMISSION_CATALOG_LIST, PERMISSION_META_MAP, PermissionMeta, ROLE_DEFAULT_PERMISSIONS (+1 more)

### Community 120 - "AI Assistant UI & UX Transformation Report (Stage I — Part 12)"
Cohesion: 0.40
Nodes (4): 8-Section Operational Workspace Architecture, AI Assistant UI & UX Transformation Report (Stage I — Part 12), Scope & Owned Files, Verification

### Community 121 - "defaultOfficeStamp.ts"
Cohesion: 0.60
Nodes (4): buildDefaultOfficeStampDataUrl(), buildDefaultOfficeStampSvg(), escapeSvgText(), StampPrintMode

### Community 123 - "WASIT ERP — Phase 6: WhatsApp Delivery Reliability & Idempotency Report"
Cohesion: 0.50
Nodes (3): 1. Durable Outbound State Machine, 3. Verification Results, WASIT ERP — Phase 6: WhatsApp Delivery Reliability & Idempotency Report

### Community 132 - "1. Cross-Tab Coordination Implementation"
Cohesion: 0.50
Nodes (3): 1. Cross-Tab Coordination Implementation, 2. Verification, WASIT ERP — Phase 7: Multi-Tab Offline Synchronization Report

### Community 134 - "WASIT ERP — Phase 7: WhatsApp Delivery Reliability Report"
Cohesion: 0.50
Nodes (3): 1. Lifecycle & Ambiguity Handling, 2. Verification, WASIT ERP — Phase 7: WhatsApp Delivery Reliability Report

## Knowledge Gaps
- **3 isolated node(s):** `RFC-4180`, `RFC-6238`, `RFC-6238`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1010 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **12 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `react` connect `react` to `package.json`, `RequestsView.tsx`, `printDocument.ts`, `ReportsView.tsx`, `ui.tsx`, `InterviewsView.tsx`, `ProcedureModals.tsx`, `CustomersView.tsx`, `App.tsx`, `MatchingView.tsx`, `CustomersView.tsx`, `source-map/server/ai/aiRoutes.ts`, `FinanceModals.tsx`, `ui.tsx`, `offlineDb.ts`, `errorTracker.ts`, `source-map/src/components/ai/FloatingAiRobotLauncher.tsx`, `dependencies`, `DevLicensePanel.tsx`, `DevSystemResetBackupPanel.tsx`, `useOsPlatform.ts`, `source-map/src/components/ai/AiAssistantDrawer.tsx`, `useI18n`, `realtimeSync.ts`, `pwaInstall.ts`, `AppearanceStudioTab.tsx`, `syncManager.ts`, `server/ai/toolsEngine.ts`, `react`, `NotificationsView.tsx`, `i18n.tsx`, `src/components/ai/BotControlCenterPanel.tsx`, `source-map/src/components/whatsapp/WhatsAppOpsCenter.tsx`, `CandidatesView.tsx`, `GlobalSearchModal.tsx`, `source-map/src/components/whatsapp/WhatsAppBulkCampaignTab.tsx`, `useNavigationSpeed.ts`, `src/components/ai/FloatingAiRobotLauncher.tsx`, `SupportView.tsx`, `DevDatabasePanel.tsx`, `WasitBrandLogo.tsx`, `ManagerSettingsDrawer.tsx`?**
  _High betweenness centrality (0.069) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `getStore()` (e.g. with `1. Storage Architecture (`server/store.ts`)` and `2. Tool Execution, Catalog & Action Governance`) actually correct?**
  _`getStore()` has 4 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RFC-4180`, `RFC-6238`, `RFC-6238` to the rest of the system?**
  _3 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `server/security.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.07966101694915254 - nodes in this community are weakly interconnected._
- **Why does `lucide-react` connect `react` to `package.json`, `RequestsView.tsx`, `printDocument.ts`, `ReportsView.tsx`, `ui.tsx`, `InterviewsView.tsx`, `ProcedureModals.tsx`, `CustomersView.tsx`, `App.tsx`, `MatchingView.tsx`, `CustomersView.tsx`, `source-map/server/ai/aiRoutes.ts`, `FinanceModals.tsx`, `ui.tsx`, `errorTracker.ts`, `source-map/src/components/ai/FloatingAiRobotLauncher.tsx`, `dependencies`, `DevLicensePanel.tsx`, `DevSystemResetBackupPanel.tsx`, `source-map/src/components/ai/AiAssistantDrawer.tsx`, `useI18n`, `AppearanceStudioTab.tsx`, `server/ai/toolsEngine.ts`, `react`, `NotificationsView.tsx`, `i18n.tsx`, `src/components/ai/BotControlCenterPanel.tsx`, `source-map/src/components/whatsapp/WhatsAppOpsCenter.tsx`, `CandidatesView.tsx`, `GlobalSearchModal.tsx`, `source-map/src/components/whatsapp/WhatsAppBulkCampaignTab.tsx`, `useNavigationSpeed.ts`, `src/components/ai/FloatingAiRobotLauncher.tsx`, `SupportView.tsx`, `DevDatabasePanel.tsx`, `ManagerSettingsDrawer.tsx`?**
  _High betweenness centrality (0.049) - this node is a cross-community bridge._
- **Are the 14 inferred relationships involving `saveStore()` (e.g. with `1. Storage Architecture (`server/store.ts`)` and `approveAndExecuteProposal()`) actually correct?**
  _`saveStore()` has 14 INFERRED edges - model-reasoned connections that need verification._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.10153846153846154 - nodes in this community are weakly interconnected._