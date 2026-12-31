export type AiApprovalLevel = "L1" | "L2" | "L3" | "L4";

export type AiModelTier = "fast" | "general" | "complex" | "deep";

export type AiAssistantPersona =
  | "operations"
  | "matcher"
  | "auditor"
  | "communications";

export type AiEntityType =
  | "CANDIDATE"
  | "CUSTOMER"
  | "REQUEST"
  | "OFFER"
  | "RESERVATION"
  | "INTERVIEW"
  | "PROCEDURE"
  | "INVOICE"
  | "REMINDER";

export interface AiContextPointer {
  section: string;
  subView?: string | null;
  activeRecord?: {
    entityType: AiEntityType;
    entityId: string;
    displayLabel?: string;
  } | null;
  language: "ar" | "en";
}

export interface AiCandidateCardItem {
  id: string;
  code: string;
  fullName: string;
  nationality: string;
  profession: string;
  age: number;
  experienceYears: number;
  gccExperience: boolean;
  expectedSalarySar: number;
  passportMasked: string;
  status: string;
  medicalStatus?: string;
  internalInterviewScore: number | null;
  heightCm?: number | null;
  weightKg?: number | null;
  matchScore?: number;
  matchReasonsAr?: string[];
  matchReasonsEn?: string[];
  mismatchReasonsAr?: string[];
  mismatchReasonsEn?: string[];
}

export interface AiRequestCardItem {
  id: string;
  code: string;
  customerName: string;
  status: string;
  priority: string;
  orq: number;
  erq: number;
  aaq: number;
  dhq: number;
  ipq: number;
  ruq: number;
  lineItemsCount: number;
  professionsSummary: string;
}

export interface AiProcedureCardItem {
  id: string;
  code: string;
  candidateName: string;
  customerName: string;
  stage: string;
  hoursSinceUpdate: number;
  isDelayed: boolean;
  visaNumber: string | null;
  arrivalDate: string | null;
}

export interface AiFinanceSnapshotData {
  totalInvoicedSar: number;
  totalCollectedSar: number;
  totalOutstandingSar: number;
  totalExpensesSar: number;
  netSurplusSar: number;
  unpaidInvoicesCount: number;
  overdueInvoices: Array<{
    code: string;
    customerName: string;
    remainingSar: number;
    dueDate: string;
    status: string;
  }>;
}

export interface AiMessageDraftData {
  channel: "WHATSAPP" | "EMAIL" | "OFFICIAL_REPORT";
  recipientName: string;
  subject?: string;
  body: string;
  scrubbedClean: boolean;
}

export interface AiKpiMetricItem {
  labelAr: string;
  labelEn: string;
  value: string | number;
  tone?: "navy" | "teal" | "gold" | "danger" | "emerald";
}

export type AiRichCard =
  | {
      type: "CANDIDATE_LIST";
      titleAr: string;
      titleEn: string;
      subtitleAr?: string;
      subtitleEn?: string;
      items: AiCandidateCardItem[];
    }
  | {
      type: "CANDIDATE_COMPARE";
      titleAr: string;
      titleEn: string;
      items: AiCandidateCardItem[];
    }
  | {
      type: "REQUEST_SUMMARY";
      titleAr: string;
      titleEn: string;
      items: AiRequestCardItem[];
    }
  | {
      type: "PROCEDURE_DELAYS";
      titleAr: string;
      titleEn: string;
      items: AiProcedureCardItem[];
    }
  | {
      type: "FINANCE_SNAPSHOT";
      titleAr: string;
      titleEn: string;
      data: AiFinanceSnapshotData;
    }
  | {
      type: "MESSAGE_DRAFT";
      titleAr: string;
      titleEn: string;
      data: AiMessageDraftData;
    }
  | {
      type: "KPI_METRICS";
      titleAr: string;
      titleEn: string;
      items: AiKpiMetricItem[];
    };

export interface AiDiffRow {
  fieldAr: string;
  fieldEn: string;
  before: string;
  after: string;
}

export type AiProposalStatus =
  | "PENDING"
  | "EXECUTED"
  | "REJECTED"
  | "EXPIRED"
  | "FAILED";

export interface AiActionProposal {
  id: string;
  threadId: string;
  messageId: string;
  userId: string;
  toolName: string;
  approvalLevel: "L3" | "L4";
  titleAr: string;
  titleEn: string;
  summaryAr: string;
  summaryEn: string;
  targetEntity: AiEntityType;
  targetId: string;
  targetCode: string;
  versionHash: string;
  diff: AiDiffRow[];
  payload: Record<string, unknown>;
  reasonRequired: boolean;
  confirmationCodeRequired: boolean;
  status: AiProposalStatus;
  expiresAt: string;
  createdAt: string;
  resolvedAt: string | null;
  resolvedReason?: string | null;
  executionResult?: {
    success: boolean;
    messageAr: string;
    messageEn: string;
    auditLogId?: string;
    auditSequenceNumber?: number;
    entityCode?: string;
  } | null;
}

export interface AiToolTrace {
  toolName: string;
  approvalLevel: AiApprovalLevel;
  status: "OK" | "DENIED" | "PROPOSAL_CREATED" | "ERROR";
  summaryAr: string;
  summaryEn: string;
}

export type AiOperationMode =
  | "hybrid"
  | "gemini"
  | "openai"
  | "openrouter"
  | "local_only";

export type AiResponseMode =
  | "cloud"
  | "local_fallback"
  | "local_only"
  | "policy_refusal";

export type AiResponseTone = "formal" | "balanced" | "concise";
export type AiResponseVerbosity = "short" | "medium" | "detailed";
export type AiLanguagePreference = "auto" | "ar" | "en";

export interface AiModelCapabilityInfo {
  model: string;
  provider: "gemini" | "openai" | "openrouter" | "anthropic" | "deepseek" | "ollama" | "local_only";
  labelAr: string;
  labelEn: string;
  text: boolean;
  arabicQuality: "high" | "medium";
  structuredJson: boolean;
  toolCalling: boolean;
  longContext: boolean;
  vision: boolean;
  reasoning: boolean;
  streaming: boolean;
}

export interface AiSettingsPublic {
  operationMode: AiOperationMode;
  activeModel: string;
  customBaseUrl?: string | null;
  hasApiKey: boolean;
  maskedApiKey: string | null;
  hasServerEnvGeminiKey: boolean;
  dailyMessageLimit: number;
  customKbEnabled: boolean;
  customInstructions?: string;
  responseTone?: AiResponseTone;
  responseVerbosity?: AiResponseVerbosity;
  languagePreference?: AiLanguagePreference;
  updatedAt: string | null;
  updatedByName: string | null;
}

export interface AiSettingsStored {
  operationMode: AiOperationMode;
  activeModel: string;
  customBaseUrl?: string | null;
  encryptedApiKey: string | null;
  dailyMessageLimit: number;
  customKbEnabled: boolean;
  customInstructions?: string;
  responseTone?: AiResponseTone;
  responseVerbosity?: AiResponseVerbosity;
  languagePreference?: AiLanguagePreference;
  updatedAt: string | null;
  updatedByUserId: string | null;
  updatedByName: string | null;
}

export type AiKbCategory =
  | "general"
  | "candidates"
  | "procedures"
  | "handover"
  | "requests"
  | "clients"
  | "matching"
  | "interviews"
  | "finance"
  | "reports"
  | "governance";

export interface AiCustomKbEntry {
  id: string;
  category: AiKbCategory;
  questionAr: string;
  questionEn: string;
  answerAr: string;
  answerEn: string;
  keywordsAr: string[];
  keywordsEn: string[];
  requiredPermissions: string[];
  publicGeneral?: boolean;
  createdAt: string;
  updatedAt: string;
  createdByName?: string | null;
}

export interface AiMessage {
  id: string;
  threadId: string;
  role: "USER" | "ASSISTANT";
  content: string;
  richCards?: AiRichCard[];
  proposalIds?: string[];
  toolTraces?: AiToolTrace[];
  contextSection?: string;
  modelTier?: AiModelTier;
  modelUsed?: string;
  responseMode?: AiResponseMode;
  kbMatchId?: string;
  persona?: AiAssistantPersona;
  tokenUsage?: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
  createdAt: string;
}

export interface AiThread {
  id: string;
  userId: string;
  title: string;
  language: "ar" | "en";
  lastSection: string;
  modelTier?: AiModelTier;
  persona?: AiAssistantPersona;
  messageCount: number;
  totalTokens: number;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string | null;
}

export interface AiUsageRecord {
  id: string;
  userId: string;
  userName: string;
  threadId: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  toolCallsCount: number;
  createdAt: string;
}

export interface AiUsageSummary {
  dailyMessagesUsed: number;
  dailyMessageLimit: number;
  isUnlimitedQuota?: boolean;
  monthlyTokensUsed: number;
  monthlyTokenBudget: number;
  userDailyTokens: number;
  activeModel: string;
  operationMode?: AiOperationMode;
  engineMode?: "OFFLINE_LOCAL" | "CUSTOM_MULTI_MODEL";
  canManageSettings?: boolean;
  canSendToReports?: boolean;
  assignedCountry?: string | null;
  scopeLabelAr?: string;
  scopeLabelEn?: string;
}
