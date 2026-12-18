import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { AsyncLocalStorage } from "async_hooks";
import type {
  AccountClosureRequest,
  AppearanceSettings,
  AuditLogEntry,
  AuthOtpChannel,
  CandidateIntakeToken,
  CandidateOffer,
  CandidateRecord,
  CandidateReservation,
  CustomOfficeReport,
  CustomerRecord,
  DelegateCountryRecord,
  DevPortalState,
  DevVaultSecurityState,
  DocumentAccessLog,
  EventCorrelationAlert,
  EventSyncState,
  ExpenseRecord,
  ExternalProcedure,
  IdempotencyRecord,
  IdleTimeoutMinutes,
  InAppNotification,
  InterviewRecord,
  InvoiceRecord,
  ManualReminder,
  ModuleVisibilityMap,
  NotificationSystemSettings,
  OfficeProfile,
  OutboxMessage,
  PaymentRecord,
  PermissionCatalogItem,
  PermissionCode,
  ProtectedDocument,
  PublicUser,
  QuoteRecord,
  RecruitmentRequest,
  RecycleBinItem,
  RoleRecord,
  StaffPasswordResetRequest,
  SupportGuideArticle,
  SupportTicket,
  UserFieldMasking,
  UserPermissionOverrides,
  UserStatus,
  VoucherRecord,
  WasitDomainEvent,
} from "../src/shared/types.ts";
import {
  DEFAULT_BRANDING_CONTENT,
  DEFAULT_OFFICE_SECURITY_OTP_SETTINGS,
  DEFAULT_QR_CODE_SETTINGS,
  DEFAULT_SUPPORT_SETTINGS,
} from "../src/shared/types.ts";
import { ROLE_DEFAULT_PERMISSIONS } from "../src/shared/permissionCatalog.ts";
import { createDefaultLicenseState, DEFAULT_VENDOR_FEATURE_FLAGS } from "../src/core/licensing/licenseEngine.ts";
import { createDefaultSupportGuideArticles } from "./support.ts";
import type {
  AiActionProposal,
  AiCustomKbEntry,
  AiMessage,
  AiSettingsStored,
  AiThread,
  AiUsageRecord,
} from "../src/shared/aiTypes.ts";
import type {
  DailyBackupRecord,
  DailyReportConfig,
  DailyReportRunRecord,
} from "../src/shared/dailyReportsTypes.ts";
import { ALL_DAILY_REPORT_ITEM_IDS } from "../src/shared/dailyReportsTypes.ts";
import {
  computeModuleVisibility,
  decryptSensitiveField,
  encryptSensitiveField,
  generateSecureRandomPassword,
  hashPasswordSync,
  isProductionRuntime,
  isSovereignPermission,
  maskPassportNumber,
  tryDecryptLegacySensitiveField,
} from "./security.ts";
import { normalizePasswordInput } from "../src/shared/inputSanitizers.ts";
import { computeAgeFromDob } from "./engine.ts";
import { isPostgresConfigured } from "./db/postgresPool.ts";
import {
  allocateNextCodeCounterInPostgres,
  COLLECTION_TABLE_MAP,
  type CodeCounterKey,
  enqueuePostgresSave,
  findSessionInPostgres,
  findUserInPostgres,
  flushPostgresSave,
  getLastSyncedPostgresRevision,
  getPostgresRevision,
  loadDatabaseStateFromPostgres,
  reconcileCodeCountersFromState,
  revokeSessionInPostgres,
  revokeUserSessionsInPostgres,
  upsertSessionInPostgres,
  upsertUserInPostgres,
} from "./db/postgresPersistence.ts";

// Security: a production deployment must never seed the demo dataset (which
// includes accounts with a publicly known password). Operators who explicitly
// want demo data on a production host can opt in with SEED_DEMO_DATA=true.
if (isProductionRuntime() && process.env.SEED_DEMO_DATA !== "true") {
  process.env.FRESH_OFFICE_SETUP = "true";
}

export interface InternalUser {
  id: string;
  email: string;
  username?: string | null;
  passwordHash: string | null;
  fullName: string;
  phone: string | null;
  status: UserStatus;
  roleIds: string[];
  delegateCountry?: string | null;
  countryScopedAccess?: boolean;
  permissionOverrides?: UserPermissionOverrides;
  lockedSections?: Array<keyof ModuleVisibilityMap>;
  fieldMasking?: UserFieldMasking;
  lastLoginAt: string | null;
  createdAt: string;
  deletedAt: string | null;
  appearancePrefs?: AppearanceSettings;
  idleTimeoutMinutes?: IdleTimeoutMinutes;
  notificationPrefs: {
    inApp: boolean;
    whatsapp: boolean;
    sms: boolean;
    consentGiven: boolean;
    quietHoursStart: string;
    quietHoursEnd: string;
    modulePreferences?: Record<string, boolean>;
  };
}

export interface InternalSession {
  id: string;
  userId: string;
  tokenHash: string;
  csrfToken: string;
  ipAddress: string;
  userAgent: string;
  expiresAt: string;
  absoluteExpiresAt: string;
  isRevoked: boolean;
  createdAt: string;
  isSupportAccess?: boolean;
  supportGrantedByUserId?: string;
  supportGrantedByName?: string;
  supportExpiresAt?: string;
}

export interface LoginAttemptRecord {
  identifierNormalized: string; // FIXED: always lowercase
  ipAddress: string;
  success: boolean;
  attemptedAt: string;
}

export interface ActivationTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  rawTokenForDevPreview: string; // Stored only to display copyable secure invite URL in Office Management UI
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface PasswordResetTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  rawTokenForDevPreview: string;
  expiresAt: string;
  isUsed: boolean;
  createdAt: string;
  usedAt?: string | null;
  channel?: AuthOtpChannel;
  otpHash?: string | null;
  otpAttempts?: number;
  otpMaxAttempts?: number;
  purpose?: "MAGIC_LINK" | "OTP_VERIFIED" | "LEGACY";
}

export interface AuthChallengeRecord {
  id: string;
  purpose: "LOGIN_2FA" | "PASSWORD_RESET";
  userId: string;
  identifierNormalized: string;
  channel: AuthOtpChannel;
  targetMasked: string | null;
  challengeTokenHash: string;
  otpHash: string | null;
  attempts: number;
  maxAttempts: number;
  resendCount: number;
  lastSentAt: string | null;
  expiresAt: string;
  consumedAt: string | null;
  ipAddress: string;
  createdAt: string;
}

export interface InternalCandidate extends CandidateRecord {
  encryptedPassport: string; // AES-256-GCM encrypted
}

export interface InternalProtectedDocument extends ProtectedDocument {
  contentBase64: string; // Stored outside public/ inside secure vault
}

export interface DatabaseState {
  version: number;
  auditSeq: number;
  codeCounters: {
    customer: number;
    candidate: number;
    request: number;
    offer: number;
    reservation: number;
    procedure: number;
    quote: number;
    invoice: number;
    payment: number;
    expense: number;
    voucher: number;
    ticket: number;
  };
  office: OfficeProfile;
  permissions: PermissionCatalogItem[];
  roles: RoleRecord[];
  rbacLeastPrivilegeV2Applied?: boolean;
  users: InternalUser[];
  sessions: InternalSession[];
  loginAttempts: LoginAttemptRecord[];
  activationTokens: ActivationTokenRecord[];
  passwordResetTokens: PasswordResetTokenRecord[];
  authChallenges: AuthChallengeRecord[];
  staffPasswordResetRequests: StaffPasswordResetRequest[];
  ownerRecoveryKeyHash: string | null;
  customers: CustomerRecord[];
  candidates: InternalCandidate[];
  intakeTokens?: CandidateIntakeToken[];
  googleDriveIntegration?: {
    connectedEmail: string;
    encryptedAccessToken: string;
    encryptedRefreshToken: string | null;
    expiryDate: number | null;
    connectedAt: string;
  } | null;
  requests: RecruitmentRequest[];
  offers: CandidateOffer[];
  reservations: CandidateReservation[];
  interviews: InterviewRecord[];
  procedures: ExternalProcedure[];
  quotes: QuoteRecord[];
  invoices: InvoiceRecord[];
  payments: PaymentRecord[];
  expenses: ExpenseRecord[];
  vouchers: VoucherRecord[];
  documents: InternalProtectedDocument[];
  documentAccessLogs: DocumentAccessLog[];
  notifications: InAppNotification[];
  outbox: OutboxMessage[];
  auditLogs: AuditLogEntry[];
  supportTickets: SupportTicket[];
  supportGuideArticles?: SupportGuideArticle[];
  closureRequests: AccountClosureRequest[];
  idempotencyRecords: IdempotencyRecord[];
  customReports: CustomOfficeReport[];
  reminders: ManualReminder[];
  recycleBin: RecycleBinItem[];
  delegateCountries?: DelegateCountryRecord[];
  aiThreads: AiThread[];
  aiMessages: AiMessage[];
  aiProposals: AiActionProposal[];
  aiUsageRecords: AiUsageRecord[];
  aiSettings?: AiSettingsStored;
  aiCustomKbEntries?: AiCustomKbEntry[];
  notificationSettings?: NotificationSystemSettings;
  whatsappAccounts?: import("../src/shared/types.ts").WhatsAppAccountRecord[];
  whatsappChats?: import("../src/shared/types.ts").WhatsAppChatThread[];
  whatsappMessages?: import("../src/shared/types.ts").WhatsAppMessageRecord[];
  whatsappConversationMeta?: import("../src/shared/types.ts").WhatsAppConversationMeta[];
  whatsappInternalNotes?: import("../src/shared/types.ts").WhatsAppInternalNote[];
  whatsappTemplates?: import("../src/shared/types.ts").WhatsAppTemplate[];
  whatsappPaymentPromises?: import("../src/shared/types.ts").WhatsAppPaymentPromise[];
  whatsappFollowupTasks?: import("../src/shared/types.ts").WhatsAppFollowupTask[];
  whatsappBulkCampaigns?: import("../src/shared/types.ts").WhatsAppBulkCampaign[];
  whatsappAutomationRules?: import("../src/shared/types.ts").WhatsAppAutomationRule[];
  whatsappScheduledMessages?: import("../src/shared/types.ts").WhatsAppScheduledMessage[];
  whatsappShortcuts?: import("../src/shared/types.ts").WhatsAppShortcut[];
  entityActivityLogs?: import("../src/shared/types.ts").EntityActivityLogRecord[];
  financeAuditLogs?: import("../src/shared/types.ts").FinanceAuditLogRecord[];
  treasuryAccounts?: import("../src/shared/types.ts").TreasuryAccountRecord[];
  journalEntries?: import("../src/shared/types.ts").JournalEntryRecord[];
  candidateRepayments?: import("../src/shared/types.ts").CandidateRepaymentRecord[];
  payrolls?: import("../src/shared/types.ts").PayrollRecord[];
  botOperatingMode?: import("../src/shared/types.ts").BotOperatingMode;
  botPilotMode?: import("../src/shared/types.ts").BotPilotMode;
  botMaintenanceMode?: boolean;
  botLearnedPatterns?: import("../src/shared/types.ts").BotLearnedPattern[];
  botWorkflowExecutions?: import("../src/shared/types.ts").BotWorkflowExecution[];
  botWorkerHealth?: import("../src/shared/types.ts").BotWorkerHealthRecord[];
  botEngineConfig?: import("../src/shared/types.ts").BotEngineConfig;
  botEngineStats?: import("../src/shared/types.ts").BotEngineUsageStats;
  botEpisodicMemory?: import("../src/shared/types.ts").BotEpisodicMemoryEntry[];
  botLearnedSynonyms?: import("../src/shared/types.ts").BotLearnedSynonym[];
  botLearnedSkills?: import("../src/shared/types.ts").BotLearnedSkill[];
  botKnowledgeSources?: import("../src/shared/types.ts").BotKnowledgeSource[];
  botInternalActivityLog?: import("../src/shared/types.ts").BotInternalActivityLog[];
  botEmployeeTasks?: import("../src/shared/types.ts").BotEmployeeTask[];
  botLearningQueue?: import("../src/shared/types.ts").BotLearningQueueItem[];
  botCustomPrompts?: import("../src/shared/types.ts").BotCustomPrompt[];
  eventJournal?: WasitDomainEvent[];
  eventDeadLetters?: WasitDomainEvent[];
  correlatedRisks?: EventCorrelationAlert[];
  eventSyncState?: EventSyncState;
  operationalIncidents?: import("../src/shared/types.ts").OperationalIncident[];
  dailyReportConfig?: DailyReportConfig;
  dailyBackups?: DailyBackupRecord[];
  dailyReportRuns?: DailyReportRunRecord[];
  devPortal: DevPortalState;
}

export function createDefaultEventSyncState(): EventSyncState {
  return {
    online: true,
    transportMode: "LOCAL_ONLY",
    lastSyncAt: null,
    lastReconcileAt: null,
    syncInProgress: false,
    recoveryStatus: "IDLE",
    totalSynced: 0,
    totalFailed: 0,
    totalDeadLetter: 0,
    totalConflicts: 0,
    pendingCount: 0,
    recoveredCount: 0,
    lastRecoveredAt: null,
    lastError: null,
  };
}

export function createDefaultNotificationSettings(): NotificationSystemSettings {
  return {
    enforceAllNotificationsSound: true,
    defaultSoundVolume: 80,
    slaCheckIntervalMinutes: 15,
    dedupWindowMinutes: 10,
    updatedAt: null,
    updatedByUserId: null,
    updatedByName: null,
  };
}

export function createDefaultDailyReportConfig(office?: Partial<OfficeProfile> | null): DailyReportConfig {
  return {
    backupEnabled: true,
    backupTime: "23:30",
    backupRetentionCount: 14,
    lastAutoBackupAt: null,
    lastAutoBackupDate: null,
    lastAutoBackupStatus: null,
    lastAutoBackupError: null,

    reportEnabled: Boolean(office?.settings?.eodReportEnabled),
    reportTime: office?.settings?.eodReportTime || "18:00",
    selectedItems: [...ALL_DAILY_REPORT_ITEM_IDS],
    formats: ["PDF"],
    channels: ["SYSTEM"],
    recipientName: office?.managerName || "مالك المكتب",
    recipientEmail: office?.email || "",
    recipientWhatsapp: office?.phone || "",
    recipientUserIds: office?.ownerId ? [office.ownerId] : [],
    language: "BILINGUAL",
    lastAutoReportAt: null,
    lastAutoReportDate: null,
    lastAutoReportStatus: null,

    updatedAt: null,
    updatedByUserId: null,
    updatedByName: null,
  };
}

export function createDefaultAiSettings(): AiSettingsStored {
  return {
    operationMode: "hybrid",
    activeModel: "gemini-4-hydrogen",
    encryptedApiKey: null,
    dailyMessageLimit: 50,
    customKbEnabled: true,
    customInstructions: "",
    responseTone: "balanced",
    responseVerbosity: "medium",
    languagePreference: "auto",
    updatedAt: null,
    updatedByUserId: null,
    updatedByName: null,
  };
}

export function createDefaultDevVaultState(): DevVaultSecurityState {
  return {
    vaultSecretHash: null,
    vaultSecretUpdatedAt: null,
    masterRecoveryKeyHash: null,
    masterRecoveryUpdatedAt: null,
    totpEnabled: false,
    totpSecretEncrypted: null,
    pendingTotpSecretEncrypted: null,
    totpActivatedAt: null,
    failedAttempts: 0,
    frozenUntil: null,
    securityAuditLog: [],
  };
}

export function createDefaultDevPortalState(): DevPortalState {
  return {
    credentials: null,
    sessions: [],
    license: createDefaultLicenseState(),
    featureFlags: { ...DEFAULT_VENDOR_FEATURE_FLAGS },
    broadcasts: [],
    errorLogs: [],
    sqlHistory: [],
    sqlSnapshots: [],
    supportOtps: [],
    ownerRecoveryTokens: [],
    vault: createDefaultDevVaultState(),
    devCredentialVault: {},
  };
}

export function setDevVaultPassword(
  store: DatabaseState,
  userId: string,
  plainPassword: string,
  updatedBy = "system"
): void {
  if (!store.devPortal) store.devPortal = createDefaultDevPortalState();
  if (!store.devPortal.devCredentialVault) store.devPortal.devCredentialVault = {};
  const normalized = normalizePasswordInput(plainPassword || "");
  store.devPortal.devCredentialVault[userId] = {
    encryptedPassword: encryptSensitiveField(normalized),
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
}

export function getDevVaultPassword(store: DatabaseState, userId: string): string | null {
  const entry = store.devPortal?.devCredentialVault?.[userId];
  if (!entry?.encryptedPassword) return null;
  try {
    return decryptSensitiveField(entry.encryptedPassword);
  } catch {
    return null;
  }
}

export function isGeneralManagerUser(user: InternalUser, store: DatabaseState): boolean {
  const gmRoleIds = new Set(
    store.roles
      .filter((r) => r.name === "General Manager" || r.id === "role-gm")
      .map((r) => r.id)
  );
  return user.roleIds.some((rid) => gmRoleIds.has(rid));
}

function isValidScryptHash(hash: string | null | undefined): boolean {
  if (!hash || typeof hash !== "string") return false;
  const parts = hash.split("$");
  return parts.length === 3 && parts[0] === "scrypt" && parts[1].length >= 16 && parts[2].length >= 64;
}

function resolveRecoveryPassword(envVar: "DEFAULT_OWNER_PASSWORD" | "DEFAULT_GM_PASSWORD"): string {
  const configured = (process.env[envVar] || "").trim();
  if (configured) return configured;
  if (isProductionRuntime()) {
    // Never fall back to the public demo password on a production host. A
    // random password is generated and mirrored into the developer vault so
    // the owner can recover it through the audited portal.
    console.warn(
      `[WASIT-BOOT] ${envVar} is not configured; generated a random recovery password for production.`
    );
    return generateSecureRandomPassword();
  }
  return "Wasit@2026!";
}

export function ensureManagerAccountIntegrity(store: DatabaseState): boolean {
  if (process.env.FRESH_OFFICE_SETUP === "true" && store.users.length === 0) {
    return false;
  }
  let repaired = false;
  const nowIso = new Date().toISOString();

  // 1. Ensure primary OWNER account integrity
  let ownerUser = store.office?.ownerId
    ? store.users.find((u) => u.id === store.office.ownerId)
    : store.users.find((u) => u.id === "user-owner" || u.email.toLowerCase() === "owner@wasit.sa");

  if (!ownerUser && store.users.length > 0 && !store.office?.ownerId) {
    ownerUser = store.users.find((u) => !u.deletedAt && u.status === "ACTIVE") || store.users[0];
  }

  if (ownerUser) {
    if (store.office && !store.office.ownerId) {
      store.office.ownerId = ownerUser.id;
      repaired = true;
    }
    if (ownerUser.deletedAt) {
      ownerUser.deletedAt = null;
      repaired = true;
    }
    if (ownerUser.status !== "ACTIVE") {
      ownerUser.status = "ACTIVE";
      repaired = true;
    }
    if (!isValidScryptHash(ownerUser.passwordHash)) {
      const defaultPwd = resolveRecoveryPassword("DEFAULT_OWNER_PASSWORD");
      ownerUser.passwordHash = hashPasswordSync(defaultPwd);
      setDevVaultPassword(store, ownerUser.id, defaultPwd, "boot-integrity-repair");
      repaired = true;
    }
    if (store.office && store.office.isInitialized === false) {
      store.office.isInitialized = true;
      repaired = true;
    }
  }

  // 2. Ensure GENERAL_MANAGER role & primary GM account integrity (if present)
  const gmRole = store.roles.find((r) => r.name === "General Manager" || r.id === "role-gm");
  const gmUser = store.users.find(
    (u) =>
      u.id === "user-gm" ||
      u.email.toLowerCase() === "gm@wasit.sa" ||
      (gmRole ? u.roleIds.includes(gmRole.id) && !u.deletedAt : false)
  );
  if (gmUser && !gmUser.deletedAt) {
    if (gmRole && !gmUser.roleIds.includes(gmRole.id)) {
      gmUser.roleIds = [gmRole.id, ...gmUser.roleIds];
      repaired = true;
    }
    if (!isValidScryptHash(gmUser.passwordHash)) {
      const defaultPwd = resolveRecoveryPassword("DEFAULT_GM_PASSWORD");
      gmUser.passwordHash = hashPasswordSync(defaultPwd);
      setDevVaultPassword(store, gmUser.id, defaultPwd, "boot-integrity-repair");
      repaired = true;
    }
  }

  if (repaired) {
    console.warn(`[WASIT-BOOT] Repaired OWNER/GENERAL_MANAGER account integrity at ${nowIso}`);
  }
  return repaired;
}

export function isOfficeInitialized(store: DatabaseState): boolean {
  if (store.office.isInitialized === false) return false;
  if (!store.office.ownerId) return false;
  return store.users.some(
    (u) =>
      u.id === store.office.ownerId &&
      !u.deletedAt &&
      u.status === "ACTIVE" &&
      Boolean(u.passwordHash)
  );
}

const DEFAULT_STORAGE_DIR = process.env.STORAGE_DIR
  ? path.resolve(process.env.STORAGE_DIR)
  : path.resolve(process.cwd(), "storage");
const DEFAULT_STATE_FILE = path.join(DEFAULT_STORAGE_DIR, "esnad2_state.json");
const FALLBACK_STORAGE_DIR = path.join(os.tmpdir(), "wasit_esnad2_storage");

let activeStorageDir: string | null = null;

function isDirectoryWritable(dirPath: string): boolean {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    const probe = path.join(dirPath, `.write_probe_${process.pid}_${Date.now()}`);
    fs.writeFileSync(probe, "ok", "utf8");
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

function resolveWritableStorageDir(): string {
  if (activeStorageDir) return activeStorageDir;
  if (isDirectoryWritable(DEFAULT_STORAGE_DIR)) {
    activeStorageDir = DEFAULT_STORAGE_DIR;
  } else {
    activeStorageDir = FALLBACK_STORAGE_DIR;
    try {
      fs.mkdirSync(path.join(activeStorageDir, "secure_vault"), { recursive: true });
    } catch {
      // In-memory fallback still operates safely if tmpdir is unavailable
    }
  }
  return activeStorageDir;
}

export function getActiveStorageDir(): string {
  return resolveWritableStorageDir();
}

export function getActiveStateFilePath(): string {
  return path.join(resolveWritableStorageDir(), "esnad2_state.json");
}

function getActiveVaultDir(): string {
  return path.join(resolveWritableStorageDir(), "secure_vault");
}

export function getPermissionCatalog(): PermissionCatalogItem[] {
  return [
    // 21 Canonical Operational Permissions
    { code: "office:view", module: "office", displayNameAr: "استعراض بيانات المكتب", displayNameEn: "View Office Profile", category: "OPERATIONAL" },
    { code: "office:profile:update", module: "office", displayNameAr: "تحديث ملف المكتب", displayNameEn: "Update Office Profile", category: "OPERATIONAL" },
    { code: "employees:view", module: "employees", displayNameAr: "استعراض الموظفين", displayNameEn: "View Employees", category: "OPERATIONAL" },
    { code: "employees:create", module: "employees", displayNameAr: "إضافة موظف جديد", displayNameEn: "Create Employee", category: "OPERATIONAL" },
    { code: "employees:update", module: "employees", displayNameAr: "تحديث بيانات الموظفين", displayNameEn: "Update Employees", category: "OPERATIONAL" },
    { code: "employees:status:update", module: "employees", displayNameAr: "تعليق وتنشيط الموظفين", displayNameEn: "Update Employee Status", category: "OPERATIONAL" },
    { code: "employees:invitation:manage", module: "employees", displayNameAr: "إدارة دعوات التفعيل", displayNameEn: "Manage Activation Invitations", category: "OPERATIONAL" },
    { code: "roles:view", module: "roles", displayNameAr: "استعراض الأدوار والصلاحيات", displayNameEn: "View Roles & Permissions", category: "OPERATIONAL" },
    { code: "roles:assign", module: "roles", displayNameAr: "إسناد الأدوار للموظفين", displayNameEn: "Assign Employee Roles", category: "OPERATIONAL" },
    { code: "can_view_entity_audit_log", module: "audit", displayNameAr: "عرض سجل الحركة والملاحظات الموحد", displayNameEn: "View Entity Activity & Audit Log", category: "OPERATIONAL" },
    { code: "settings:view", module: "settings", displayNameAr: "عرض الإعدادات", displayNameEn: "View Settings", category: "OPERATIONAL" },
    { code: "support:view", module: "support", displayNameAr: "عرض المساعدة والدعم", displayNameEn: "View Support", category: "OPERATIONAL" },
    { code: "support:tickets:create", module: "support", displayNameAr: "إنشاء تذاكر الدعم", displayNameEn: "Create Support Tickets", category: "OPERATIONAL" },
    { code: "support:create", module: "support", displayNameAr: "فتح تذكرة دعم وربط السجلات", displayNameEn: "Create Support Tickets & Link Records", category: "OPERATIONAL" },
    { code: "support:reply", module: "support", displayNameAr: "الرد والمتابعة داخل تذاكر الدعم", displayNameEn: "Reply & Follow Up on Support Tickets", category: "OPERATIONAL" },
    { code: "support:assign", module: "support", displayNameAr: "إسناد وتصعيد تذاكر الدعم", displayNameEn: "Assign & Escalate Support Tickets", category: "OPERATIONAL" },
    { code: "support:close", module: "support", displayNameAr: "إغلاق وإعادة فتح تذاكر الدعم", displayNameEn: "Resolve & Reopen Support Tickets", category: "OPERATIONAL" },
    { code: "support:guide:manage", module: "support", displayNameAr: "تحرير وإدارة الدليل التشغيلي", displayNameEn: "Manage Operational SOP Guide", category: "OPERATIONAL" },
    { code: "support:settings:manage", module: "support", displayNameAr: "إدارة إعدادات الدعم الفني والدليل", displayNameEn: "Manage Support & SOP Settings", category: "OPERATIONAL" },
    { code: "candidates:view", module: "candidates", displayNameAr: "استعراض المرشحين", displayNameEn: "View Candidates", category: "OPERATIONAL" },
    { code: "candidates:manage", module: "candidates", displayNameAr: "إدارة المرشحين والسير الذاتية", displayNameEn: "Manage Candidates", category: "OPERATIONAL" },
    { code: "candidates:approve_raw_to_matching", module: "candidates", displayNameAr: "اعتماد الملفات الخام ونقلها إلى متاح للمطابقة", displayNameEn: "Approve Raw Files to Matching", category: "OPERATIONAL" },
    { code: "candidates:view_matching", module: "candidates", displayNameAr: "عرض تبويب متاح للمطابقة واقتراحات العملاء المتطابقين", displayNameEn: "View Matching Tab & Client Suggestions", category: "OPERATIONAL" },
    { code: "candidates:matching_suggestions:view", module: "candidates", displayNameAr: "عرض شريط اقتراحات العملاء المتطابقين على البطاقة", displayNameEn: "View Matching Client Suggestions Bar", category: "OPERATIONAL" },
    { code: "candidates:internal_interview:manage", module: "candidates", displayNameAr: "إجراء المقابلات الداخلية واعتماد/رفض الملفات الخام وتعديل الملاحظات", displayNameEn: "Manage Internal Interviews & Raw File Decisions", category: "OPERATIONAL" },
    { code: "candidates:rejected:manage", module: "candidates", displayNameAr: "عرض واستعادة وحذف المرشحين الملغيين وطلبات QR المرفوضة", displayNameEn: "Manage Rejected Candidates & QR Archive", category: "OPERATIONAL" },
    { code: "customers:view", module: "customers", displayNameAr: "استعراض العملاء", displayNameEn: "View Customers", category: "OPERATIONAL" },
    { code: "customers:manage", module: "customers", displayNameAr: "إدارة العملاء", displayNameEn: "Manage Customers", category: "OPERATIONAL" },
    { code: "requests:view", module: "requests", displayNameAr: "استعراض طلبات الاستقدام", displayNameEn: "View Recruitment Requests", category: "OPERATIONAL" },
    { code: "requests:manage", module: "requests", displayNameAr: "إدارة الطلبات واعتماد الحجوزات", displayNameEn: "Manage Requests & Approve Reservations", category: "OPERATIONAL" },
    { code: "reports:view", module: "reports", displayNameAr: "استعراض التقارير والمالية التشغيلية", displayNameEn: "View Reports & Finance", category: "OPERATIONAL" },
    { code: "reports:customize", module: "reports", displayNameAr: "تخصيص وتعديل محتوى التقارير التحليلية", displayNameEn: "Customize Analytical Report Content", category: "OPERATIONAL" },
    { code: "reports:letterhead:manage", module: "reports", displayNameAr: "تحرير وحفظ التقارير على ورق المكتب الرسمي", displayNameEn: "Manage Official Letterhead Reports", category: "OPERATIONAL" },
    { code: "reports:print:universal", module: "reports", displayNameAr: "استخدام مركز الطباعة الشامل للمستندات", displayNameEn: "Use Universal Document Print Center", category: "OPERATIONAL" },
    { code: "reports:export", module: "reports", displayNameAr: "تصدير التقارير والملفات (CSV / PDF)", displayNameEn: "Export Reports (CSV / PDF)", category: "OPERATIONAL" },
    { code: "external:procedures:view", module: "procedures", displayNameAr: "استعراض الإجراءات الخارجية", displayNameEn: "View External Procedures", category: "OPERATIONAL" },
    { code: "external:procedures:manage", module: "procedures", displayNameAr: "إدارة الإجراءات الخارجية والتسليم", displayNameEn: "Manage External Procedures", category: "OPERATIONAL" },
    { code: "external:view", module: "procedures", displayNameAr: "عرض ملفات الإجراءات الخارجية", displayNameEn: "View External Procedure Files", category: "OPERATIONAL" },
    { code: "external:stage:update", module: "procedures", displayNameAr: "تحديث مراحل الإجراءات الخارجية", displayNameEn: "Update External Procedure Stages", category: "OPERATIONAL" },
    { code: "external:ping:send", module: "procedures", displayNameAr: "إرسال تذكير ومتابعة للمندوبين", displayNameEn: "Send Delegate Follow-Up Pings", category: "OPERATIONAL" },
    { code: "external:handover:complete", module: "procedures", displayNameAr: "اعتماد بوابة التسليم الرسمي والتوظيف", displayNameEn: "Complete Official Handover Gate", category: "OPERATIONAL" },
    { code: "external:cancel", module: "procedures", displayNameAr: "إلغاء الملف أو المرشحة وإنقاذ الطلب", displayNameEn: "Cancel External File & Trigger Rescue", category: "OPERATIONAL" },
    { code: "external:records:edit", module: "procedures", displayNameAr: "التعديل الشامل لبيانات وملاحظات الإجراءات", displayNameEn: "Full Edit of Procedure Records & Timeline", category: "OPERATIONAL" },
    { code: "external:attachments:manage", module: "procedures", displayNameAr: "إدارة وتعديل وحذف مرفقات المراحل والتسليم", displayNameEn: "Manage, Replace & Delete Stage Attachments", category: "OPERATIONAL" },
    { code: "external:templates:manage", module: "procedures", displayNameAr: "تعديل وتخصيص قوالب رسائل المتابعة والواتساب", displayNameEn: "Customize Follow-Up WhatsApp Templates", category: "OPERATIONAL" },
    { code: "external:settings:manage", module: "procedures", displayNameAr: "التحكم بميزات ومدد SLA لقسم الإجراءات", displayNameEn: "Manage External Procedure Controls & SLAs", category: "OPERATIONAL" },
    { code: "interviews:view", module: "interviews", displayNameAr: "استعراض المقابلات وجدول التنسيق", displayNameEn: "View Interviews & Schedule", category: "OPERATIONAL" },
    { code: "interviews:schedule", module: "interviews", displayNameAr: "جدولة المقابلات (فردية ومتتالية)", displayNameEn: "Schedule Interviews (Single & Batch)", category: "OPERATIONAL" },
    { code: "interviews:reschedule", module: "interviews", displayNameAr: "إعادة جدولة المقابلات", displayNameEn: "Reschedule Interviews", category: "OPERATIONAL" },
    { code: "interviews:outcome:record", module: "interviews", displayNameAr: "تسجيل وتعديل نتائج المقابلات", displayNameEn: "Record & Edit Interview Outcomes", category: "OPERATIONAL" },
    { code: "interviews:cancel", module: "interviews", displayNameAr: "إلغاء مواعيد المقابلات", displayNameEn: "Cancel Scheduled Interviews", category: "OPERATIONAL" },
    { code: "interviews:settings:manage", module: "interviews", displayNameAr: "التحكم بميزات وخدمات قسم المقابلات", displayNameEn: "Manage Interview Feature Controls", category: "OPERATIONAL" },
    { code: "finance:view", module: "finance", displayNameAr: "عرض الحسابات والفواتير والدفعات", displayNameEn: "View Operational Accounts & Ledgers", category: "OPERATIONAL" },
    { code: "finance:quote:create", module: "finance", displayNameAr: "إنشاء عروض الأسعار المالية", displayNameEn: "Create Financial Quotes", category: "OPERATIONAL" },
    { code: "finance:invoice:create", module: "finance", displayNameAr: "إصدار الفواتير وتحويل عروض الأسعار", displayNameEn: "Issue Invoices & Convert Quotes", category: "OPERATIONAL" },
    { code: "finance:payment:record", module: "finance", displayNameAr: "تسجيل الدفعات وإصدار سندات القبض", displayNameEn: "Record Payments & Issue Receipts", category: "OPERATIONAL" },
    { code: "finance:expense:record", module: "finance", displayNameAr: "تسجيل المصروفات وسندات الصرف", displayNameEn: "Record Expenses & Disbursements", category: "OPERATIONAL" },
    { code: "finance:reversal:create", module: "finance", displayNameAr: "إصدار قيود عكسية واسترداد (للمالك ومدير المكتب)", displayNameEn: "Issue Compensating Reversals & Refunds", category: "OPERATIONAL" },
    { code: "finance:attachments:manage", module: "finance", displayNameAr: "إدارة مرفقات إثباتات التحويل والفواتير", displayNameEn: "Manage Finance Proof Attachments", category: "OPERATIONAL" },
    { code: "finance:metadata:edit", module: "finance", displayNameAr: "تعديل البيانات الوصفية المالية (دون المبالغ)", displayNameEn: "Edit Non-Ledger Finance Metadata", category: "OPERATIONAL" },
    { code: "finance:settings:manage", module: "finance", displayNameAr: "إعدادات الحسابات وقوالب واتساب المالية", displayNameEn: "Manage Finance Controls & Templates", category: "OPERATIONAL" },
    { code: "finance:audit_log:view", module: "finance", displayNameAr: "عرض سجل الحركة المالية التفصيلي", displayNameEn: "View Detailed Financial Audit Log", category: "OPERATIONAL" },
    { code: "finance:statement:view", module: "finance", displayNameAr: "عرض وطباعة كشف الحساب التفصيلي", displayNameEn: "View & Print Account Statements", category: "OPERATIONAL" },
    { code: "finance:profitability:view", module: "finance", displayNameAr: "عرض تبويب ربحية الطلبات والمندوبين", displayNameEn: "View Request & Delegate Profitability", category: "OPERATIONAL" },
    { code: "finance:invoice:delete", module: "finance", displayNameAr: "حذف وإلغاء الفواتير وعروض الأسعار غير المسددة", displayNameEn: "Delete / Void Unsettled Quotes & Invoices", category: "OPERATIONAL" },
    { code: "finance:expense:approve", module: "finance", displayNameAr: "اعتماد أو رفض المصروفات التشغيلية", displayNameEn: "Approve / Reject Operational Expenses", category: "OPERATIONAL" },
    { code: "finance:export", module: "finance", displayNameAr: "تصدير البيانات المالية (CSV / Excel)", displayNameEn: "Export Financial Data (CSV / Excel)", category: "OPERATIONAL" },
    { code: "finance:actor:view", module: "finance", displayNameAr: "عرض الموظف المنفّذ على القيود والحركات المالية", displayNameEn: "View Responsible Staff on Finance Rows", category: "OPERATIONAL" },
    { code: "finance:treasury:manage", module: "finance", displayNameAr: "إدارة الخزائن والحسابات البنكية والتحويل بينها", displayNameEn: "Manage Treasury Cashboxes, Banks & Transfers", category: "OPERATIONAL" },
    { code: "finance:journal:view", module: "finance", displayNameAr: "عرض القيود المحاسبية التلقائية وميزان المراجعة", displayNameEn: "View Auto Double-Entry Journal Entries", category: "OPERATIONAL" },
    { code: "finance:vat:view", module: "finance", displayNameAr: "عرض ملخص إقرار ضريبة القيمة المضافة 15%", displayNameEn: "View 15% VAT Return Summary", category: "OPERATIONAL" },
    { code: "finance:candidate_ledger:view", module: "finance", displayNameAr: "عرض حسابات وذمم المرشحين", displayNameEn: "View Candidate Receivable Ledgers", category: "OPERATIONAL" },
    { code: "finance:candidate_ledger:manage", module: "finance", displayNameAr: "تسجيل مصاريف وسداد ذمم المرشحين", displayNameEn: "Manage Candidate Advances & Repayments", category: "OPERATIONAL" },
    { code: "finance:payroll:view", module: "finance", displayNameAr: "عرض مسيرات ورواتب الموظفين", displayNameEn: "View Employee Payroll Runs", category: "OPERATIONAL" },
    { code: "finance:payroll:manage", module: "finance", displayNameAr: "إعداد واعتماد وصرف رواتب الموظفين", displayNameEn: "Create, Approve & Pay Staff Payroll", category: "OPERATIONAL" },
    { code: "office:central_logs:view", module: "office", displayNameAr: "عرض السجل المركزي للحركات في إدارة المكتب", displayNameEn: "View Central Activity Hub in Office", category: "OPERATIONAL" },
    { code: "logs:section:view", module: "audit", displayNameAr: "عرض سجل الحركة الخاص بالقسم داخل ملف العميل/المرشح", displayNameEn: "View Section-Scoped Entity Activity Logs", category: "OPERATIONAL" },
    { code: "logs:profile_360:view", module: "audit", displayNameAr: "عرض السجل الشامل (360°) لكل الأقسام داخل ملف الشخص", displayNameEn: "View 360 Full Profile Activity Logs", category: "OPERATIONAL" },
    { code: "logs:employee_tasks:view", module: "audit", displayNameAr: "عرض سجل مهام الموظفين وتقييم الأداء من البداية للنهاية", displayNameEn: "View Employee Task Lifecycle & KPIs", category: "OPERATIONAL" },
    { code: "logs:owner_activity:view", module: "audit", displayNameAr: "عرض سجل حركات مالك المكتب والمدير العام", displayNameEn: "View Owner & Manager Activity Logs", category: "OPERATIONAL" },
    { code: "logs:sync:view", module: "audit", displayNameAr: "عرض سجل عمليات المزامنة والعمل دون اتصال", displayNameEn: "View Offline Sync Activity Logs", category: "OPERATIONAL" },
    { code: "recycle:view", module: "recycleBin", displayNameAr: "عرض سلة المهملات ومعاينة المحذوفات", displayNameEn: "View Recycle Bin & Inspect Deleted Records", category: "OPERATIONAL" },
    { code: "recycle:restore", module: "recycleBin", displayNameAr: "استعادة السجلات من سلة المهملات", displayNameEn: "Restore Records from Recycle Bin", category: "OPERATIONAL" },
    { code: "recycle:purge", module: "recycleBin", displayNameAr: "الحذف النهائي والإفراغ (للمالك والمدير العام)", displayNameEn: "Permanent Purge (Owner & General Manager)", category: "OPERATIONAL" },
    { code: "recycle:settings:manage", module: "recycleBin", displayNameAr: "إدارة سياسة الاحتفاظ التلقائي وأمن السلة", displayNameEn: "Manage Recycle Bin Retention & Security Settings", category: "OPERATIONAL" },
    { code: "assistant:settings:manage", module: "settings", displayNameAr: "إدارة إعدادات المساعد الذكي وقاعدة المعرفة", displayNameEn: "Manage Smart Assistant Settings & Knowledge Base", category: "OPERATIONAL" },
    { code: "notifications:settings:manage", module: "notifications", displayNameAr: "إدارة إعدادات الإشعارات والصوت ومهل التأخير", displayNameEn: "Manage Notification, Audio & SLA Settings", category: "OPERATIONAL" },
    { code: "settings:notifications:manage", module: "settings", displayNameAr: "إدارة إعدادات الإشعارات والتنبيه الصوتي في الإعدادات", displayNameEn: "Manage Settings Notification Preferences & Sound", category: "OPERATIONAL" },
    // 6 Foundation Permissions (3 of which are strictly Sovereign Owner-only)
    { code: "auth:login", module: "auth", displayNameAr: "تسجيل الدخول للنظام", displayNameEn: "System Login", category: "FOUNDATION", isSovereign: false },
    { code: "dashboard:view", module: "dashboard", displayNameAr: "عرض لوحة التحكم الرئيسية", displayNameEn: "View Dashboard", category: "FOUNDATION", isSovereign: false },
    { code: "audit:view", module: "audit", displayNameAr: "استعراض سجل التدقيق الأمني", displayNameEn: "View Immutable Audit Log", category: "FOUNDATION", isSovereign: false },
    { code: "users:manage", module: "users", displayNameAr: "الإدارة السيادية للحسابات وحماية المالك", displayNameEn: "Sovereign Account & Owner Protection", category: "FOUNDATION", isSovereign: true },
    { code: "roles:manage", module: "roles", displayNameAr: "الإدارة السيادية للأدوار والنظام", displayNameEn: "Sovereign Role & Governance Control", category: "FOUNDATION", isSovereign: true },
    { code: "office:manage", module: "office", displayNameAr: "الإدارة السيادية للمكتب (حذف/نقل ملكية/تجميد)", displayNameEn: "Sovereign Office Control (Delete/Transfer/Freeze)", category: "FOUNDATION", isSovereign: true },
  ];
}

export function createDefaultDelegateCountries(): DelegateCountryRecord[] {
  const now = new Date().toISOString();
  return [
    { id: "ctry-ph", nameAr: "الفلبين", nameEn: "Philippines", createdAt: now },
    { id: "ctry-ke", nameAr: "كينيا", nameEn: "Kenya", createdAt: now },
    { id: "ctry-gh", nameAr: "غانا", nameEn: "Ghana", createdAt: now },
    { id: "ctry-ug", nameAr: "أوغندا", nameEn: "Uganda", createdAt: now },
    { id: "ctry-et", nameAr: "إثيوبيا", nameEn: "Ethiopia", createdAt: now },
    { id: "ctry-id", nameAr: "إندونيسيا", nameEn: "Indonesia", createdAt: now },
    { id: "ctry-bd", nameAr: "بنغلاديش", nameEn: "Bangladesh", createdAt: now },
    { id: "ctry-in", nameAr: "الهند", nameEn: "India", createdAt: now },
    { id: "ctry-lk", nameAr: "سريلانكا", nameEn: "Sri Lanka", createdAt: now },
    { id: "ctry-np", nameAr: "نيبال", nameEn: "Nepal", createdAt: now },
  ];
}

function createInitialRoles(): RoleRecord[] {
  return [
    {
      id: "role-gm",
      name: "General Manager",
      displayNameAr: "مدير المكتب (المدير العام)",
      descriptionAr: "يمتلك جميع الصلاحيات التشغيلية ويمكنه منح أو سحب أي صلاحية غير سيادية للموظفين",
      descriptionEn: "Holds all operational permissions and can grant or revoke any non-sovereign permission for staff",
      isSystem: false,
      isCustom: false,
      hierarchyTier: "OFFICE_MANAGER",
      permissionCodes: [...ROLE_DEFAULT_PERMISSIONS["General Manager"]],
    },
    {
      id: "role-om",
      name: "Operations Manager",
      displayNameAr: "مدير العمليات",
      descriptionAr: "إدارة وتنسيق العمليات التشغيلية والطلبات والمقابلات والمرشحين",
      descriptionEn: "Coordinate recruitment operations, requests, matching, candidates, and interviews",
      isSystem: false,
      permissionCodes: [...ROLE_DEFAULT_PERMISSIONS["Operations Manager"]],
    },
    {
      id: "role-sup",
      name: "Supervisor",
      displayNameAr: "المشرف التشغيلي / مشرف الإجراءات",
      descriptionAr: "الإشراف المباشر على الإجراءات الخارجية والتعقيب والتسليم الرسمي",
      descriptionEn: "Direct supervision of external procedures, tracking, and official handovers",
      isSystem: false,
      permissionCodes: [...ROLE_DEFAULT_PERMISSIONS.Supervisor],
    },
    {
      id: "role-rep",
      name: "Representative",
      displayNameAr: "المندوب الخارجي",
      descriptionAr: "متابعة الإجراءات الخارجية والمرشحين ضمن الدولة المخصصة فقط",
      descriptionEn: "Track external procedures and candidates strictly within assigned country scope",
      isSystem: false,
      permissionCodes: [...ROLE_DEFAULT_PERMISSIONS.Representative],
    },
    {
      id: "role-co",
      name: "Candidate Officer",
      displayNameAr: "مسؤول المرشحين",
      descriptionAr: "استلام وفحص السير الذاتية وإجراء المقابلات الداخلية وتجهيز ملفات العمالة",
      descriptionEn: "Intake CVs, screen candidates, conduct internal interviews, and prepare profiles",
      isSystem: false,
      permissionCodes: [...ROLE_DEFAULT_PERMISSIONS["Candidate Officer"]],
    },
    {
      id: "role-cs",
      name: "Customer Service",
      displayNameAr: "خدمة العملاء",
      descriptionAr: "استقبال العملاء ومتابعة طلباتهم وتنسيق المقابلات والعروض",
      descriptionEn: "Manage customers, follow up requests, coordinate interviews and offers",
      isSystem: false,
      permissionCodes: [...ROLE_DEFAULT_PERMISSIONS["Customer Service"]],
    },
  ];
}

function createInitialSeedState(): DatabaseState {
  const now = new Date().toISOString();
  const daysAgo = (d: number) => new Date(Date.now() - d * 86400_000).toISOString();
  const hoursFromNow = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

  // Demo data is development-only. Production hosts are forced into the
  // first-run setup flow above, so this hash is never used there.
  const defaultHash = hashPasswordSync(
    isProductionRuntime() ? generateSecureRandomPassword() : "Wasit@2026!"
  );

  const makeCandidate = (c: {
    id: string;
    code: string;
    fullName: string;
    nationality: string;
    profession: string;
    dateOfBirth: string;
    religion: string;
    passportPlain: string;
    experienceYears: number;
    gccExperience: boolean;
    skills: string[];
    expectedSalarySar: number;
    heightCm: number;
    weightKg: number;
    cvSource: string;
    hasVideo: boolean;
    internalInterviewScore: number | null;
    internalInterviewNotes: string | null;
    status: CandidateRecord["status"];
    documentIds?: string[];
  }): InternalCandidate => ({
    id: c.id,
    code: c.code,
    fullName: c.fullName,
    nationality: c.nationality,
    profession: c.profession,
    dateOfBirth: c.dateOfBirth,
    age: computeAgeFromDob(c.dateOfBirth),
    religion: c.religion,
    passportMasked: maskPassportNumber(c.passportPlain),
    encryptedPassport: encryptSensitiveField(c.passportPlain),
    experienceYears: c.experienceYears,
    gccExperience: c.gccExperience,
    skills: c.skills,
    expectedSalarySar: c.expectedSalarySar,
    heightCm: c.heightCm,
    weightKg: c.weightKg,
    cvSource: c.cvSource,
    hasVideo: c.hasVideo,
    internalInterviewScore: c.internalInterviewScore,
    internalInterviewNotes: c.internalInterviewNotes,
    medicalStatus: c.status === "UNDER_REVIEW" ? "PENDING" : "FIT",
    status: c.status,
    hasOperationalBlock: false,
    operationalBlockReason: null,
    documentIds: c.documentIds || [],
    createdAt: daysAgo(12),
    updatedAt: daysAgo(1),
  });

  const users: InternalUser[] = [
    {
      id: "user-owner",
      email: "owner@wasit.sa",
      passwordHash: defaultHash,
      fullName: "أحمد عبد الله القحطاني",
      phone: "+966501112233",
      status: "ACTIVE",
      roleIds: [], // Owner identity is strictly OfficeProfile.ownerId, NOT a role
      lastLoginAt: daysAgo(0),
      createdAt: daysAgo(45),
      deletedAt: null,
      notificationPrefs: { inApp: true, whatsapp: true, sms: true, consentGiven: true, quietHoursStart: "23:00", quietHoursEnd: "07:00" },
    },
    {
      id: "user-gm",
      email: "gm@wasit.sa",
      passwordHash: defaultHash,
      fullName: "سلطان فهد العتيبي",
      phone: "+966502223344",
      status: "ACTIVE",
      roleIds: ["role-gm"],
      lastLoginAt: daysAgo(1),
      createdAt: daysAgo(40),
      deletedAt: null,
      notificationPrefs: { inApp: true, whatsapp: true, sms: false, consentGiven: true, quietHoursStart: "23:00", quietHoursEnd: "07:00" },
    },
    {
      id: "user-om",
      email: "ops@wasit.sa",
      passwordHash: defaultHash,
      fullName: "تركي ناصر الحربي",
      phone: "+966503334455",
      status: "ACTIVE",
      roleIds: ["role-om"],
      lastLoginAt: daysAgo(1),
      createdAt: daysAgo(35),
      deletedAt: null,
      notificationPrefs: { inApp: true, whatsapp: true, sms: false, consentGiven: true, quietHoursStart: "22:00", quietHoursEnd: "07:00" },
    },
    {
      id: "user-sup",
      email: "supervisor@wasit.sa",
      passwordHash: defaultHash,
      fullName: "نورة محمد الغامدي",
      phone: "+966504445566",
      status: "ACTIVE",
      roleIds: ["role-sup"],
      lastLoginAt: daysAgo(2),
      createdAt: daysAgo(30),
      deletedAt: null,
      notificationPrefs: { inApp: true, whatsapp: false, sms: false, consentGiven: true, quietHoursStart: "22:00", quietHoursEnd: "08:00" },
    },
    {
      id: "user-rep",
      email: "rep@wasit.sa",
      passwordHash: defaultHash,
      fullName: "عبد الله سعيد الزهراني",
      phone: "+966505556677",
      status: "ACTIVE",
      roleIds: ["role-rep"],
      lastLoginAt: daysAgo(0),
      createdAt: daysAgo(28),
      deletedAt: null,
      notificationPrefs: { inApp: true, whatsapp: true, sms: true, consentGiven: true, quietHoursStart: "23:00", quietHoursEnd: "06:30" },
    },
    {
      id: "user-co",
      email: "candidates@wasit.sa",
      passwordHash: defaultHash,
      fullName: "ريم خالد الشهري",
      phone: "+966506667788",
      status: "ACTIVE",
      roleIds: ["role-co"],
      lastLoginAt: daysAgo(1),
      createdAt: daysAgo(25),
      deletedAt: null,
      notificationPrefs: { inApp: true, whatsapp: false, sms: false, consentGiven: true, quietHoursStart: "22:00", quietHoursEnd: "07:00" },
    },
    {
      id: "user-cs",
      email: "cs@wasit.sa",
      passwordHash: defaultHash,
      fullName: "مها عبد الرحمن السبيعي",
      phone: "+966507778899",
      status: "ACTIVE",
      roleIds: ["role-cs"],
      lastLoginAt: daysAgo(0),
      createdAt: daysAgo(20),
      deletedAt: null,
      notificationPrefs: { inApp: true, whatsapp: true, sms: false, consentGiven: true, quietHoursStart: "22:00", quietHoursEnd: "08:00" },
    },
  ];

  const customers: CustomerRecord[] = [
    {
      id: "cust-1",
      code: "CUS-2026-001",
      customerType: "INDIVIDUAL",
      fullName: "سليمان عبد العزيز الراجحي",
      companyName: null,
      nationalIdOrIqama: "1048291042",
      crNumber: null,
      phone: "+966551234567",
      secondaryPhone: null,
      email: "sulaiman.r@example.sa",
      city: "جدة",
      address: "حي النزهة، شارع الأمير سلطان",
      consentNotifications: true,
      interactions: [
        { id: "int-1", note: "تم استلام طلب استقدام عاملة منزلية وتأكيد شروط الخبرة الخليجية", channel: "WhatsApp", actorUserId: "user-cs", createdAt: daysAgo(8) },
      ],
      createdAt: daysAgo(20),
    },
    {
      id: "cust-2",
      code: "CUS-2026-002",
      customerType: "INDIVIDUAL",
      fullName: "منيرة فهد الشمري",
      companyName: null,
      nationalIdOrIqama: "1093847261",
      crNumber: null,
      phone: "+966551234567", // Intentionally shared family phone demonstrating non-unique phone policy
      secondaryPhone: "+966549876543",
      email: "munira.sh@example.sa",
      city: "الرياض",
      address: "حي الملقا، طريق أنس بن مالك",
      consentNotifications: true,
      interactions: [
        { id: "int-2", note: "متابعة طلب سائق خاص وموعد المقابلة عبر واتساب", channel: "Phone", actorUserId: "user-cs", createdAt: daysAgo(5) },
      ],
      createdAt: daysAgo(16),
    },
    {
      id: "cust-3",
      code: "CUS-2026-003",
      customerType: "COMPANY",
      fullName: "فهد مساعد الدوسري",
      companyName: "شركة آفاق الضيافة للخدمات المساندة",
      nationalIdOrIqama: null,
      crNumber: "4030291847",
      phone: "+966509988776",
      secondaryPhone: "+966126654321",
      email: "procurement@afaq-hospitality.sa",
      city: "جدة",
      address: "حي الروضة، طريق المدينة المنورة",
      consentNotifications: true,
      interactions: [
        { id: "int-3", note: "اعتماد عرض السعر المجمع لعدد 3 كوادر تشغيلية", channel: "Office Visit", actorUserId: "user-om", createdAt: daysAgo(10) },
      ],
      createdAt: daysAgo(25),
    },
    {
      id: "cust-4",
      code: "CUS-2026-004",
      customerType: "INDIVIDUAL",
      fullName: "د. خالد إبراهيم التميمي",
      companyName: null,
      nationalIdOrIqama: "1029384756",
      crNumber: null,
      phone: "+966561122334",
      secondaryPhone: null,
      email: "dr.khalid@example.sa",
      city: "مكة المكرمة",
      address: "حي الشوقية",
      consentNotifications: true,
      interactions: [
        { id: "int-4", note: "تأكيد وصول الممرضة وجاري تجهيز محضر التسليم والاستلام", channel: "WhatsApp", actorUserId: "user-rep", createdAt: daysAgo(1) },
      ],
      createdAt: daysAgo(32),
    },
  ];

  const candidates: InternalCandidate[] = [
    makeCandidate({
      id: "cand-1",
      code: "CND-2026-101",
      fullName: "ماريا كلارا سانتوس",
      nationality: "الفلبين",
      profession: "عاملة منزلية",
      dateOfBirth: "1994-05-14",
      religion: "مسيحية",
      passportPlain: "P8849201A",
      experienceYears: 5,
      gccExperience: true,
      skills: ["تنظيف منزلي", "رعاية أطفال", "طبخ عربي وخليجي", "اللغة الإنجليزية"],
      expectedSalarySar: 1500,
      heightCm: 158,
      weightKg: 54,
      cvSource: "وكالة مانيلا المعتمدة",
      hasVideo: true,
      internalInterviewScore: 92,
      internalInterviewNotes: "متحدثة إنجليزية ممتازة، خبرة 3 سنوات في الرياض وسنتين في الكويت، تقييم داخلي مرتفع.",
      status: "AVAILABLE_FOR_MATCHING",
      documentIds: ["doc-1"],
    }),
    makeCandidate({
      id: "cand-2",
      code: "CND-2026-102",
      fullName: "سيتي رحمة واتي",
      nationality: "إندونيسيا",
      profession: "عاملة منزلية",
      dateOfBirth: "1992-11-02",
      religion: "مسلمة",
      passportPlain: "C4410928X",
      experienceYears: 6,
      gccExperience: true,
      skills: ["طبخ خليجي", "رعاية كبار السن", "كي وترتيب", "تحدث العربية"],
      expectedSalarySar: 1400,
      heightCm: 155,
      weightKg: 52,
      cvSource: "وكالة جاكرتا للتوظيف",
      hasVideo: false, // Video optional!
      internalInterviewScore: 88,
      internalInterviewNotes: "تجيد الطبخ السعودي وتتحدث العربية بطلاقة، جاهزة للمطابقة الفورية.",
      status: "AVAILABLE_FOR_MATCHING",
      documentIds: ["doc-2"],
    }),
    makeCandidate({
      id: "cand-3",
      code: "CND-2026-103",
      fullName: "راجيش كومار شارما",
      nationality: "الهند",
      profession: "سائق خاص",
      dateOfBirth: "1989-03-21",
      religion: "مسلم",
      passportPlain: "Z9930124K",
      experienceYears: 7,
      gccExperience: true,
      skills: ["رخصة قيادة سعودية سارية", "معرفة طرق الرياض وجدة", "صيانة خفيفة", "التزام بالمواعيد"],
      expectedSalarySar: 1800,
      heightCm: 173,
      weightKg: 74,
      cvSource: "مكتب حيدر آباد الشريك",
      hasVideo: true,
      internalInterviewScore: 90,
      internalInterviewNotes: "رخصة قيادة خليجية وخبرة 4 سنوات لدى عائلة في الرياض.",
      status: "RESERVED",
    }),
    makeCandidate({
      id: "cand-4",
      code: "CND-2026-104",
      fullName: "جويس آن رييس",
      nationality: "الفلبين",
      profession: "ممرضة رعاية منزلية",
      dateOfBirth: "1991-08-19",
      religion: "مسيحية",
      passportPlain: "P7731905B",
      experienceYears: 6,
      gccExperience: true,
      skills: ["رعاية كبار السن", "متابعة العلامات الحيوية", "إسعافات أولية", "اللغة الإنجليزية"],
      expectedSalarySar: 2400,
      heightCm: 161,
      weightKg: 57,
      cvSource: "وكالة مانيلا المعتمدة",
      hasVideo: true,
      internalInterviewScore: 95,
      internalInterviewNotes: "حاصلة على دبلوم تمريض وخبرة رعاية منزلية ممتازة.",
      status: "RESERVED",
    }),
    makeCandidate({
      id: "cand-5",
      code: "CND-2026-105",
      fullName: "أمينة حسن محمد",
      nationality: "كينيا",
      profession: "عاملة منزلية",
      dateOfBirth: "1996-02-11",
      religion: "مسلمة",
      passportPlain: "AK5520194",
      experienceYears: 2,
      gccExperience: false,
      skills: ["تنظيف شامل", "غسيل وكي", "اللغة الإنجليزية"],
      expectedSalarySar: 1100,
      heightCm: 164,
      weightKg: 60,
      cvSource: "وكالة نيروبي للاستقدام",
      hasVideo: false,
      internalInterviewScore: null,
      internalInterviewNotes: null,
      status: "UNDER_REVIEW",
    }),
    makeCandidate({
      id: "cand-6",
      code: "CND-2026-106",
      fullName: "فاطمة الزهراء بنعلي",
      nationality: "المغرب",
      profession: "طاهية منزلية",
      dateOfBirth: "1990-07-04",
      religion: "مسلمة",
      passportPlain: "MA6612093",
      experienceYears: 8,
      gccExperience: true,
      skills: ["مطبخ عربي ومغربي", "ضيافة فاخرة", "تنظيم المطبخ", "حلويات"],
      expectedSalarySar: 2200,
      heightCm: 162,
      weightKg: 61,
      cvSource: "مكتب الدار البيضاء الشريك",
      hasVideo: true,
      internalInterviewScore: 91,
      internalInterviewNotes: "خبرة ممتازة في القصور وضيافة الشركات.",
      status: "AVAILABLE_FOR_MATCHING",
    }),
  ];

  const requests: RecruitmentRequest[] = [
    {
      id: "req-1",
      code: "REQ-2026-089",
      customerId: "cust-1",
      assignedUserId: "user-sup",
      status: "OPEN",
      priority: "HIGH",
      notes: "يفضّل خبرة خليجية سابقة والقدرة على رعاية الأطفال والطبخ الأساسي.",
      lineItems: [
        {
          id: "li-1",
          requestId: "req-1",
          profession: "عاملة منزلية",
          nationality: "الفلبين",
          religion: "أي ديانة",
          minAge: 25,
          maxAge: 40,
          maxSalarySar: 1600,
          requireGccExperience: true,
          notes: "خبرة لا تقل عن سنتين في الخليج",
          quantities: { orq: 2, cq: 0, erq: 2, aaq: 0, dhq: 0, ipq: 0, ruq: 2 },
          quantityHistory: [
            { id: "qh-1", delta: 2, type: "INITIAL", reason: "إنشاء بند الطلب الأساسي", actorUserId: "user-sup", createdAt: daysAgo(7) },
          ],
        },
      ],
      createdAt: daysAgo(7),
      updatedAt: daysAgo(1),
    },
    {
      id: "req-2",
      code: "REQ-2026-088",
      customerId: "cust-2",
      assignedUserId: "user-om",
      status: "IN_PROGRESS",
      priority: "MEDIUM",
      notes: "سائق خاص للأسرة داخل مدينة الرياض.",
      lineItems: [
        {
          id: "li-2",
          requestId: "req-2",
          profession: "سائق خاص",
          nationality: "الهند",
          religion: "مسلم",
          minAge: 28,
          maxAge: 45,
          maxSalarySar: 2000,
          requireGccExperience: true,
          notes: "يشترط إجادة القيادة داخل المدن الكبرى",
          quantities: { orq: 1, cq: 0, erq: 1, aaq: 1, dhq: 0, ipq: 1, ruq: 0 },
          quantityHistory: [
            { id: "qh-2b", delta: 1, type: "RESERVATION", reason: "اعتماد حجز المرشح راجيش كومار شارما", actorUserId: "user-om", createdAt: daysAgo(4) },
            { id: "qh-2a", delta: 1, type: "INITIAL", reason: "إنشاء بند الطلب الأساسي", actorUserId: "user-om", createdAt: daysAgo(12) },
          ],
        },
      ],
      createdAt: daysAgo(12),
      updatedAt: daysAgo(2),
    },
    {
      id: "req-3",
      code: "REQ-2026-087",
      customerId: "cust-3",
      assignedUserId: "user-om",
      status: "OPEN",
      priority: "HIGH",
      notes: "طلب منشأة متعدد البنود لتغطية طاهية وعاملات خدمات ضيافة.",
      lineItems: [
        {
          id: "li-3a",
          requestId: "req-3",
          profession: "طاهية منزلية",
          nationality: "المغرب",
          religion: "مسلمة",
          minAge: 26,
          maxAge: 42,
          maxSalarySar: 2500,
          requireGccExperience: true,
          notes: "لخدمة كبار الشخصيات",
          quantities: { orq: 1, cq: 0, erq: 1, aaq: 0, dhq: 0, ipq: 0, ruq: 1 },
          quantityHistory: [
            { id: "qh-3a", delta: 1, type: "INITIAL", reason: "إنشاء بند طاهية", actorUserId: "user-om", createdAt: daysAgo(9) },
          ],
        },
        {
          id: "li-3b",
          requestId: "req-3",
          profession: "عاملة منزلية",
          nationality: "إندونيسيا",
          religion: "مسلمة",
          minAge: 25,
          maxAge: 40,
          maxSalarySar: 1500,
          requireGccExperience: false,
          notes: "تجهيز وحدات الضيافة",
          quantities: { orq: 2, cq: 0, erq: 2, aaq: 0, dhq: 0, ipq: 0, ruq: 2 },
          quantityHistory: [
            { id: "qh-3b", delta: 2, type: "INITIAL", reason: "إنشاء بند عاملات الضيافة", actorUserId: "user-om", createdAt: daysAgo(9) },
          ],
        },
      ],
      createdAt: daysAgo(9),
      updatedAt: daysAgo(2),
    },
    {
      id: "req-4",
      code: "REQ-2026-086",
      customerId: "cust-4",
      assignedUserId: "user-sup",
      status: "IN_PROGRESS",
      priority: "URGENT",
      notes: "رعاية منزلية طبية لوالد العميل — المرشحة وصلت وبانتظار التسليم وتوقيع المحضر.",
      lineItems: [
        {
          id: "li-4",
          requestId: "req-4",
          profession: "ممرضة رعاية منزلية",
          nationality: "الفلبين",
          religion: "أي ديانة",
          minAge: 25,
          maxAge: 45,
          maxSalarySar: 2600,
          requireGccExperience: true,
          notes: "خبرة رعاية كبار السن",
          quantities: { orq: 1, cq: 0, erq: 1, aaq: 1, dhq: 0, ipq: 1, ruq: 0 },
          quantityHistory: [
            { id: "qh-4b", delta: 1, type: "RESERVATION", reason: "اعتماد حجز المرشحة جويس آن رييس", actorUserId: "user-sup", createdAt: daysAgo(18) },
            { id: "qh-4a", delta: 1, type: "INITIAL", reason: "إنشاء بند الطلب", actorUserId: "user-sup", createdAt: daysAgo(28) },
          ],
        },
      ],
      createdAt: daysAgo(28),
      updatedAt: daysAgo(0),
    },
  ];

  const offers: CandidateOffer[] = [
    {
      id: "off-1",
      code: "OFF-2026-201",
      requestId: "req-1",
      lineItemId: "li-1",
      customerId: "cust-1",
      candidateId: "cand-1",
      status: "INTERVIEW_SCHEDULED",
      offeredByUserId: "user-sup",
      matchReasons: ["تطابق تام في المهنة (عاملة منزلية)", "تطابق الجنسية (الفلبين)", "يمتلك خبرة خليجية/محلية سابقة"],
      mismatchReasons: [],
      feedbacks: [
        {
          id: "fb-1",
          feedbackType: "REQUEST_INTERVIEW",
          notes: "العميل أبدى إعجابه بالسيرة الذاتية وطلب مقابلة مرئية عبر واتساب قبل التأكيد النهائي.",
          recordedByUserId: "user-cs",
          recordedByName: "مها عبد الرحمن السبيعي",
          createdAt: daysAgo(2),
        },
      ],
      createdAt: daysAgo(3),
      updatedAt: daysAgo(1),
    },
    {
      id: "off-2",
      code: "OFF-2026-202",
      requestId: "req-2",
      lineItemId: "li-2",
      customerId: "cust-2",
      candidateId: "cand-3",
      status: "ACCEPTED_BY_CUSTOMER",
      offeredByUserId: "user-om",
      matchReasons: ["تطابق تام في المهنة (سائق خاص)", "تطابق الجنسية (الهند)", "تطابق الديانة (مسلم)"],
      mismatchReasons: [],
      feedbacks: [
        {
          id: "fb-2",
          feedbackType: "ACCEPTED",
          notes: "العميلة وافقت على المرشح بعد مقابلة واتساب.",
          recordedByUserId: "user-cs",
          recordedByName: "مها عبد الرحمن السبيعي",
          createdAt: daysAgo(5),
        },
      ],
      createdAt: daysAgo(8),
      updatedAt: daysAgo(4),
    },
    {
      id: "off-3",
      code: "OFF-2026-203",
      requestId: "req-4",
      lineItemId: "li-4",
      customerId: "cust-4",
      candidateId: "cand-4",
      status: "ACCEPTED_BY_CUSTOMER",
      offeredByUserId: "user-sup",
      matchReasons: ["تطابق تام في المهنة (ممرضة رعاية منزلية)", "تطابق الجنسية (الفلبين)", "خبرة خليجية"],
      mismatchReasons: [],
      feedbacks: [],
      createdAt: daysAgo(22),
      updatedAt: daysAgo(18),
    },
  ];

  const reservations: CandidateReservation[] = [
    {
      id: "res-1",
      code: "RSV-2026-301",
      offerId: "off-2",
      requestId: "req-2",
      lineItemId: "li-2",
      customerId: "cust-2",
      candidateId: "cand-3",
      status: "ACTIVE",
      approvedByUserId: "user-om",
      cancellationRequest: null,
      createdAt: daysAgo(4),
      updatedAt: daysAgo(4),
    },
    {
      id: "res-2",
      code: "RSV-2026-302",
      offerId: "off-3",
      requestId: "req-4",
      lineItemId: "li-4",
      customerId: "cust-4",
      candidateId: "cand-4",
      status: "ACTIVE",
      approvedByUserId: "user-sup",
      cancellationRequest: null,
      createdAt: daysAgo(18),
      updatedAt: daysAgo(1),
    },
  ];

  const interviews: InterviewRecord[] = [
    {
      id: "intv-1",
      offerId: "off-1",
      requestId: "req-1",
      customerId: "cust-1",
      candidateId: "cand-1",
      coordinatorUserId: "user-cs",
      attempts: [
        {
          id: "att-1",
          attemptNumber: 1,
          scheduledAt: hoursFromNow(5),
          whatsappPhone: "+966551234567",
          status: "SCHEDULED",
          rescheduleReason: null,
          requestedBy: null,
          outcomeNotes: null,
          recordedByUserId: "user-cs",
          createdAt: daysAgo(1),
        },
      ],
      createdAt: daysAgo(1),
    },
  ];

  const procedures: ExternalProcedure[] = [
    {
      id: "proc-1",
      code: "EXT-2026-401",
      reservationId: "res-1",
      requestId: "req-2",
      lineItemId: "li-2",
      customerId: "cust-2",
      candidateId: "cand-3",
      representativeUserId: "user-rep",
      stage: "MEDICAL_CHECK",
      musanedContractNo: "MSN-2026-88412",
      visaNumber: null,
      medicalStatus: "PENDING",
      medicalNotes: "تم إرسال المرشح لمركز الفحص المعتمد في حيدر آباد وبانتظار النتيجة.",
      flightNumber: null,
      arrivalDate: null,
      arrivalProofVerified: false,
      handover: null,
      timeline: [
        { stage: "INITIATED", note: "بدء الإجراءات الخارجية تلقائياً بعد اعتماد الحجز RSV-2026-301", actorUserId: "user-om", timestamp: daysAgo(6) },
        { stage: "GOV_AUTH_PENDING", note: "تم توثيق التفويض على منصة مساند برقم MSN-2026-88412", actorUserId: "user-rep", timestamp: daysAgo(5) },
        { stage: "MEDICAL_CHECK", note: "إحالة المرشح للفحص الطبي المعتمد", actorUserId: "user-rep", timestamp: daysAgo(3) },
      ],
      createdAt: daysAgo(6),
      updatedAt: daysAgo(3),
    },
    {
      id: "proc-2",
      code: "EXT-2026-402",
      reservationId: "res-2",
      requestId: "req-4",
      lineItemId: "li-4",
      customerId: "cust-4",
      candidateId: "cand-4",
      representativeUserId: "user-rep",
      stage: "ARRIVED_PENDING_HANDOVER",
      musanedContractNo: "MSN-2026-87901",
      visaNumber: "VSA-60492817",
      medicalStatus: "PASSED",
      medicalNotes: "لائق طبياً — شهادة جامكا معتمدة.",
      flightNumber: "SV871",
      arrivalDate: daysAgo(0),
      arrivalProofVerified: true,
      handover: null, // Strictly NOT HIRED until handover minutes + proof + ID check!
      timeline: [
        { stage: "INITIATED", note: "بدء الإجراءات الخارجية بعد الحجز", actorUserId: "user-sup", timestamp: daysAgo(18) },
        { stage: "MEDICAL_CHECK", note: "اجتياز الفحص الطبي بنجاح", actorUserId: "user-rep", timestamp: daysAgo(14) },
        { stage: "VISA_ISSUED", note: "صدور التأشيرة رقم VSA-60492817", actorUserId: "user-rep", timestamp: daysAgo(8) },
        { stage: "TICKET_BOOKED", note: "حجز الرحلة SV871 على الخطوط السعودية", actorUserId: "user-rep", timestamp: daysAgo(3) },
        { stage: "ARRIVED_PENDING_HANDOVER", note: "وصلت المرشحة لمطار الملك عبدالعزيز — بانتظار توقيع محضر التسليم والاستلام", actorUserId: "user-rep", timestamp: daysAgo(0) },
      ],
      createdAt: daysAgo(18),
      updatedAt: daysAgo(0),
    },
  ];

  const quotes: QuoteRecord[] = [
    {
      id: "qt-1",
      code: "QUO-2026-501",
      requestId: "req-2",
      customerId: "cust-2",
      amountSar: 14500,
      vatIncluded: true,
      status: "ACCEPTED",
      validUntil: hoursFromNow(240),
      notes: "شامل رسوم الوكالة والفحص الطبي والتذكرة",
      createdByUserId: "user-om",
      createdAt: daysAgo(11),
    },
    {
      id: "qt-2",
      code: "QUO-2026-502",
      requestId: "req-4",
      customerId: "cust-4",
      amountSar: 19800,
      vatIncluded: true,
      status: "ACCEPTED",
      validUntil: hoursFromNow(240),
      notes: "استقدام ممرضة رعاية منزلية — الفلبين",
      createdByUserId: "user-om",
      createdAt: daysAgo(25),
    },
  ];

  const invoices: InvoiceRecord[] = [
    {
      id: "inv-1",
      code: "INV-2026-601",
      requestId: "req-2",
      customerId: "cust-2",
      quoteId: "qt-1",
      totalAmountSar: 14500,
      paidAmountSar: 7500,
      status: "PARTIALLY_PAID",
      dueDate: hoursFromNow(120),
      notes: "دفعة مقدمة 7500 ر.س والمتبقي عند صدور التأشيرة",
      createdByUserId: "user-om",
      createdAt: daysAgo(10),
    },
    {
      id: "inv-2",
      code: "INV-2026-602",
      requestId: "req-4",
      customerId: "cust-4",
      quoteId: "qt-2",
      totalAmountSar: 19800,
      paidAmountSar: 19800,
      status: "PAID",
      dueDate: daysAgo(2),
      notes: "تم سداد كامل المطالبة قبل الوصول",
      createdByUserId: "user-om",
      createdAt: daysAgo(22),
    },
  ];

  const vouchers: VoucherRecord[] = [
    {
      id: "vch-1",
      code: "RCV-2026-701",
      type: "RECEIPT",
      status: "APPROVED",
      amountSar: 7500,
      method: "BANK_TRANSFER",
      partyName: "منيرة فهد الشمري",
      description: "سند قبض دفعة مقدمة للطلب REQ-2026-088",
      referenceNo: "TRF-991042",
      linkedEntityId: "pay-1",
      issuedByUserId: "user-om",
      createdAt: daysAgo(9),
    },
    {
      id: "vch-2",
      code: "RCV-2026-702",
      type: "RECEIPT",
      status: "APPROVED",
      amountSar: 19800,
      method: "BANK_TRANSFER",
      partyName: "د. خالد إبراهيم التميمي",
      description: "سند قبض سداد كامل للطلب REQ-2026-086",
      referenceNo: "TRF-984510",
      linkedEntityId: "pay-2",
      issuedByUserId: "user-om",
      createdAt: daysAgo(15),
    },
    {
      id: "vch-3",
      code: "PAY-2026-703",
      type: "PAYMENT",
      status: "APPROVED",
      amountSar: 2650,
      method: "BANK_TRANSFER",
      partyName: "الخطوط السعودية — تذكرة SV871",
      description: "مصروف تذكرة طيران للمرشحة جويس آن رييس",
      referenceNo: "TKT-SV871-04",
      linkedEntityId: "exp-1",
      issuedByUserId: "user-gm",
      createdAt: daysAgo(3),
    },
  ];

  const payments: PaymentRecord[] = [
    {
      id: "pay-1",
      code: "PMT-2026-801",
      invoiceId: "inv-1",
      requestId: "req-2",
      customerId: "cust-2",
      amountSar: 7500,
      paymentType: "ADVANCE",
      method: "BANK_TRANSFER",
      referenceNo: "TRF-991042",
      receiptVoucherId: "vch-1",
      isReversal: false,
      reversedPaymentId: null,
      recordedByUserId: "user-om",
      createdAt: daysAgo(9),
    },
    {
      id: "pay-2",
      code: "PMT-2026-802",
      invoiceId: "inv-2",
      requestId: "req-4",
      customerId: "cust-4",
      amountSar: 19800,
      paymentType: "FULL",
      method: "BANK_TRANSFER",
      referenceNo: "TRF-984510",
      receiptVoucherId: "vch-2",
      isReversal: false,
      reversedPaymentId: null,
      recordedByUserId: "user-om",
      createdAt: daysAgo(15),
    },
  ];

  const expenses: ExpenseRecord[] = [
    {
      id: "exp-1",
      code: "EXP-2026-901",
      requestId: "req-4",
      category: "تذاكر طيران واستقبال",
      description: "تذكرة سفر مانيلا – جدة رحلة SV871",
      amountSar: 2650,
      method: "BANK_TRANSFER",
      referenceNo: "TKT-SV871-04",
      paymentVoucherId: "vch-3",
      isReversal: false,
      recordedByUserId: "user-gm",
      createdAt: daysAgo(3),
    },
  ];

  const sampleDocContent = Buffer.from(
    "ESNAD 2 Protected Vault Document — Candidate CV Summary\nOffice: Wasit Al Taoun Recruitment\nStatus: Verified & Protected",
    "utf8"
  ).toString("base64");

  const documents: InternalProtectedDocument[] = [
    {
      id: "doc-1",
      entityType: "CANDIDATE",
      entityId: "cand-1",
      docType: "CV",
      fileName: "Maria_Clara_Santos_CV.txt",
      mimeType: "text/plain",
      sizeBytes: Buffer.from(sampleDocContent, "base64").length,
      uploadedByUserId: "user-co",
      contentBase64: sampleDocContent,
      createdAt: daysAgo(12),
    },
    {
      id: "doc-2",
      entityType: "CANDIDATE",
      entityId: "cand-2",
      docType: "CV",
      fileName: "Siti_Rahma_Wati_CV.txt",
      mimeType: "text/plain",
      sizeBytes: Buffer.from(sampleDocContent, "base64").length,
      uploadedByUserId: "user-co",
      contentBase64: sampleDocContent,
      createdAt: daysAgo(11),
    },
  ];

  const notifications: InAppNotification[] = [
    {
      id: "notif-1",
      userId: "user-owner",
      titleAr: "وصول مرشحة بانتظار محضر التسليم",
      titleEn: "Candidate Arrived — Pending Handover Minutes",
      bodyAr: "وصلت المرشحة جويس آن رييس (EXT-2026-402). يرجى رفع محضر التسليم الموقع والتحقق من هوية المستلم للتحويل إلى HIRED.",
      bodyEn: "Candidate Joyce Ann Reyes (EXT-2026-402) has arrived. Upload signed handover minutes and verify recipient ID to complete HIRED transition.",
      priority: "URGENT",
      category: "EXTERNAL_PROCEDURE",
      linkedSection: "procedures",
      isRead: false,
      createdAt: daysAgo(0),
    },
    {
      id: "notif-2",
      userId: "user-owner",
      titleAr: "مقابلة WhatsApp مجدولة اليوم",
      titleEn: "WhatsApp Interview Scheduled Today",
      bodyAr: "مقابلة العرض OFF-2026-201 للعميل سليمان الراجحي مع المرشحة ماريا سانتوس خلال 5 ساعات.",
      bodyEn: "Interview for offer OFF-2026-201 (Sulaiman Al-Rajhi & Maria Santos) in 5 hours.",
      priority: "HIGH",
      category: "INTERVIEW",
      linkedSection: "interviews",
      isRead: false,
      createdAt: daysAgo(0),
    },
    {
      id: "notif-3",
      userId: "user-owner",
      titleAr: "فاتورة مسددة جزئياً بانتظار التحصيل",
      titleEn: "Partially Paid Invoice Pending Collection",
      bodyAr: "الفاتورة INV-2026-601 للطلب REQ-2026-088 يتبقى عليها 7,000 ر.س.",
      bodyEn: "Invoice INV-2026-601 for REQ-2026-088 has 7,000 SAR remaining balance.",
      priority: "MEDIUM",
      category: "FINANCE",
      linkedSection: "finance",
      isRead: false,
      createdAt: daysAgo(1),
    },
  ];

  const outbox: OutboxMessage[] = [
    {
      id: "obx-1",
      channel: "WHATSAPP",
      recipientPhoneE164: "+966551234567",
      recipientUserId: null,
      templateCode: "INTERVIEW_REMINDER",
      safePreview: "تذكير بموعد مقابلة WhatsApp للعرض OFF-2026-201 — مكتب واسط التعاون للاستقدام",
      status: "SENT",
      attempts: 1,
      maxAttempts: 3,
      nextAttemptAt: daysAgo(0),
      leaseExpiresAt: null,
      lastError: null,
      dedupeKey: "interview-att-1-reminder",
      createdAt: daysAgo(1),
    },
    {
      id: "obx-2",
      channel: "SMS",
      recipientPhoneE164: "+966561122334",
      recipientUserId: null,
      templateCode: "ARRIVAL_NOTICE",
      safePreview: "إشعار وصول العامل للطلب REQ-2026-086 — يرجى التنسيق مع المندوب لإتمام الاستلام",
      status: "PENDING",
      attempts: 0,
      maxAttempts: 3,
      nextAttemptAt: now,
      leaseExpiresAt: null,
      lastError: null,
      dedupeKey: "arrival-proc-2-notice",
      createdAt: daysAgo(0),
    },
  ];

  const auditLogs: AuditLogEntry[] = [
    {
      id: crypto.randomUUID(),
      sequenceNumber: 1,
      actorUserId: "user-owner",
      actorName: "أحمد عبد الله القحطاني",
      action: "OFFICE_CREATED_WITH_OWNER",
      entityName: "OfficeProfile",
      entityId: "office-wasit-1",
      ipAddress: "127.0.0.1",
      newValues: { nameAr: "مكتب واسط التعاون للاستقدام", crNumber: "7034477831" },
      createdAt: daysAgo(45),
    },
    {
      id: crypto.randomUUID(),
      sequenceNumber: 2,
      actorUserId: "user-om",
      actorName: "تركي ناصر الحربي",
      action: "OFFER_ACCEPTED_RESERVATION_CREATED",
      entityName: "CandidateReservation",
      entityId: "res-1",
      ipAddress: "127.0.0.1",
      newValues: { offerId: "off-2", candidateId: "cand-3", lineItemId: "li-2" },
      createdAt: daysAgo(4),
    },
    {
      id: crypto.randomUUID(),
      sequenceNumber: 3,
      actorUserId: "user-rep",
      actorName: "عبد الله سعيد الزهراني",
      action: "EXTERNAL_PROCEDURE_STAGE_UPDATED",
      entityName: "ExternalProcedure",
      entityId: "proc-2",
      ipAddress: "127.0.0.1",
      oldValues: { stage: "TICKET_BOOKED" },
      newValues: { stage: "ARRIVED_PENDING_HANDOVER", flightNumber: "SV871" },
      createdAt: daysAgo(0),
    },
  ];

  const supportTickets: SupportTicket[] = [
    {
      id: "tkt-1",
      code: "SUP-2026-001",
      title: "تفعيل قالب رسائل WhatsApp الرسمي لتذكير المقابلات",
      category: "OPERATIONAL",
      priority: "MEDIUM",
      status: "IN_PROGRESS",
      description: "يرجى اعتماد قوالب تذكير المقابلات مع مزود خدمة WhatsApp Business API قبل الإطلاق الإنتاجي.",
      createdByUserId: "user-cs",
      createdByName: "مها عبد الرحمن السبيعي",
      assignedToUserId: "user-gm",
      assignedToName: "سلطان فهد القحطاني",
      linkedRecord: null,
      attachmentDocumentIds: [],
      replies: [
        {
          id: "tkt-rep-1",
          authorUserId: "user-gm",
          authorName: "سلطان فهد القحطاني",
          authorRoleLabel: "مدير المكتب (المدير العام)",
          message: "تم رفع القالب للمراجعة لدى مزود الخدمة وجارٍ متابعة الاعتماد النهائي.",
          createdAt: daysAgo(2),
        },
      ],
      resolutionNote: "بانتظار اعتماد مزود الخدمة الرسمي من إدارة المكتب.",
      createdAt: daysAgo(3),
      updatedAt: daysAgo(2),
    },
  ];

  return {
    version: 1,
    auditSeq: 3,
    codeCounters: {
      customer: 4,
      candidate: 106,
      request: 89,
      offer: 203,
      reservation: 302,
      procedure: 402,
      quote: 502,
      invoice: 602,
      payment: 802,
      expense: 901,
      voucher: 703,
      ticket: 1,
    },
    office: {
      id: "office-wasit-1",
      nameAr: process.env.FRESH_OFFICE_SETUP === "true" ? "" : "وسيط التعاون للاستقدام",
      nameEn: process.env.FRESH_OFFICE_SETUP === "true" ? "" : "WASIT AL TAOUN for Recruitment",
      crNumber: process.env.FRESH_OFFICE_SETUP === "true" ? null : "7034477831",
      licenseNumber: process.env.FRESH_OFFICE_SETUP === "true" ? null : "LIC-JED-44102",
      phone: process.env.FRESH_OFFICE_SETUP === "true" ? null : "+966126612345",
      email: process.env.FRESH_OFFICE_SETUP === "true" ? null : "info@wasit-recruitment.sa",
      city: process.env.FRESH_OFFICE_SETUP === "true" ? null : "جدة",
      addressAr:
        process.env.FRESH_OFFICE_SETUP === "true"
          ? null
          : "المملكة العربية السعودية — مدينة جدة، ثلوث بني شهر، حي النزهة",
      addressEn:
        process.env.FRESH_OFFICE_SETUP === "true"
          ? null
          : "Kingdom of Saudi Arabia — Jeddah City, Thalut Bani Shahr, Al-Nuzha district",
      ownerId: process.env.FRESH_OFFICE_SETUP === "true" ? null : "user-owner",
      isInitialized: process.env.FRESH_OFFICE_SETUP !== "true",
      claimedAt: process.env.FRESH_OFFICE_SETUP === "true" ? null : daysAgo(45),
      claimSecretHash: null,
      claimKeyIssuedAt: null,
      ownerRecoveryKeyUpdatedAt: null,
      settings: {
        quietHoursStart: "22:30",
        quietHoursEnd: "07:30",
        whatsappProvider: "Meta WhatsApp Cloud API (Adapter Sandbox)",
        smsProvider: "Unifonic / Taqnayat SMS (Adapter Sandbox)",
        whatsappEnabled: true,
        smsEnabled: true,
        offerValidityDays: null, // NOA-1 configurable, not hardcoded
        medicalFailureReplacementMode: "MANUAL_REQUIRED", // NOA-2 manual recommended
        storageMode: "LOCAL_VAULT", // NOA-3 local protected vault
        recycleBinSettings: {
          retentionDays: 90,
          requirePasswordForPurge: true,
        },
        supportSettings: { ...DEFAULT_SUPPORT_SETTINGS },
        securityOtp: { ...DEFAULT_OFFICE_SECURITY_OTP_SETTINGS },
      },
      updatedAt: now,
    },
    permissions: getPermissionCatalog(),
    roles: createInitialRoles(),
    users: process.env.FRESH_OFFICE_SETUP === "true" ? [] : users,
    sessions: [],
    loginAttempts: [],
    activationTokens: [],
    passwordResetTokens: [],
    authChallenges: [],
    staffPasswordResetRequests: [],
    ownerRecoveryKeyHash: null,
    customers: process.env.FRESH_OFFICE_SETUP === "true" ? [] : customers,
    candidates: process.env.FRESH_OFFICE_SETUP === "true" ? [] : candidates,
    requests: process.env.FRESH_OFFICE_SETUP === "true" ? [] : requests,
    offers: process.env.FRESH_OFFICE_SETUP === "true" ? [] : offers,
    reservations: process.env.FRESH_OFFICE_SETUP === "true" ? [] : reservations,
    interviews: process.env.FRESH_OFFICE_SETUP === "true" ? [] : interviews,
    procedures: process.env.FRESH_OFFICE_SETUP === "true" ? [] : procedures,
    quotes: process.env.FRESH_OFFICE_SETUP === "true" ? [] : quotes,
    invoices: process.env.FRESH_OFFICE_SETUP === "true" ? [] : invoices,
    payments: process.env.FRESH_OFFICE_SETUP === "true" ? [] : payments,
    expenses: process.env.FRESH_OFFICE_SETUP === "true" ? [] : expenses,
    vouchers: process.env.FRESH_OFFICE_SETUP === "true" ? [] : vouchers,
    documents: process.env.FRESH_OFFICE_SETUP === "true" ? [] : documents,
    documentAccessLogs:
      process.env.FRESH_OFFICE_SETUP === "true"
        ? []
        : [
            {
              id: crypto.randomUUID(),
              documentId: "doc-1",
              userId: "user-co",
              userName: "ريم خالد الشهري",
              action: "UPLOAD",
              ipAddress: "127.0.0.1",
              createdAt: daysAgo(12),
            },
          ],
    notifications: process.env.FRESH_OFFICE_SETUP === "true" ? [] : notifications,
    outbox: process.env.FRESH_OFFICE_SETUP === "true" ? [] : outbox,
    auditLogs: process.env.FRESH_OFFICE_SETUP === "true" ? [] : auditLogs,
    supportTickets: process.env.FRESH_OFFICE_SETUP === "true" ? [] : supportTickets,
    supportGuideArticles: createDefaultSupportGuideArticles(),
    closureRequests: [],
    idempotencyRecords: [],
    customReports: [],
    reminders: [],
    recycleBin: [],
    delegateCountries: createDefaultDelegateCountries(),
    aiThreads: [],
    aiMessages: [],
    aiProposals: [],
    aiUsageRecords: [],
    aiSettings: createDefaultAiSettings(),
    aiCustomKbEntries: [],
    botCustomPrompts: [],
    eventJournal: [],
    eventDeadLetters: [],
    correlatedRisks: [],
    eventSyncState: createDefaultEventSyncState(),
    dailyReportConfig: createDefaultDailyReportConfig(),
    dailyBackups: [],
    dailyReportRuns: [],
    devPortal: createDefaultDevPortalState(),
  };
}

let stateCache: DatabaseState | null = null;
const sessionByTokenHashIndex = new Map<string, InternalSession>();

export function hasLoadedStoreCache(): boolean {
  return stateCache !== null;
}

function rebuildSessionIndex(store: DatabaseState): void {
  sessionByTokenHashIndex.clear();
  for (const sess of store.sessions) {
    if (!sess.isRevoked) {
      sessionByTokenHashIndex.set(sess.tokenHash, sess);
    }
  }
}

export function syncSessionIntoCache(session: InternalSession): void {
  if (session.isRevoked) {
    sessionByTokenHashIndex.delete(session.tokenHash);
  } else {
    sessionByTokenHashIndex.set(session.tokenHash, session);
  }
  if (!stateCache && isPostgresConfigured()) {
    return;
  }
  const store = getStore();
  const idx = store.sessions.findIndex((s) => s.id === session.id);
  if (idx >= 0) {
    store.sessions[idx] = session;
  } else {
    store.sessions.unshift(session);
  }
}

export function syncUserIntoCache(user: InternalUser): void {
  if (!stateCache && isPostgresConfigured()) {
    return;
  }
  const store = getStore();
  const idx = store.users.findIndex((u) => u.id === user.id);
  if (idx >= 0) {
    store.users[idx] = user;
  } else {
    store.users.unshift(user);
  }
}

export function registerSessionInIndex(session: InternalSession): void {
  if (!session.isRevoked) {
    sessionByTokenHashIndex.set(session.tokenHash, session);
  }
}

export function findSessionByTokenHash(tokenHash: string): InternalSession | undefined {
  const store = getStore();
  const indexed = sessionByTokenHashIndex.get(tokenHash);
  if (indexed) {
    if (indexed.isRevoked) {
      sessionByTokenHashIndex.delete(tokenHash);
      return indexed;
    }
    return indexed;
  }
  const found = store.sessions.find((s) => s.tokenHash === tokenHash);
  if (found && !found.isRevoked) {
    sessionByTokenHashIndex.set(found.tokenHash, found);
  }
  return found;
}

export async function findSessionAuthoritative(
  tokenHash: string,
  sessionId?: string | null
): Promise<InternalSession | undefined> {
  if (isPostgresConfigured()) {
    const pgSession = await findSessionInPostgres(tokenHash, sessionId);
    if (pgSession) {
      syncSessionIntoCache(pgSession);
      return pgSession;
    }
    return undefined;
  }
  return findSessionByTokenHash(tokenHash);
}

export async function findUserAuthoritative(userId: string): Promise<InternalUser | undefined> {
  if (isPostgresConfigured()) {
    const pgUser = await findUserInPostgres(userId);
    if (pgUser) {
      syncUserIntoCache(pgUser);
      return pgUser;
    }
  }
  return getStore().users.find((u) => u.id === userId);
}

export async function persistSessionAsync(session: InternalSession): Promise<void> {
  syncSessionIntoCache(session);
  if (isPostgresConfigured()) {
    await upsertSessionInPostgres(session);
  } else {
    saveStore();
  }
}

export async function persistUserAsync(user: InternalUser): Promise<void> {
  syncUserIntoCache(user);
  if (isPostgresConfigured()) {
    await upsertUserInPostgres(user);
  } else {
    saveStore();
  }
}

export async function revokeSessionAuthoritative(sessionId: string): Promise<void> {
  const store = getStore();
  let sess = store.sessions.find((s) => s.id === sessionId);
  if (!sess) {
    for (const candidate of sessionByTokenHashIndex.values()) {
      if (candidate.id === sessionId) {
        sess = candidate;
        store.sessions.unshift(candidate);
        break;
      }
    }
  }
  if (sess) {
    sess.isRevoked = true;
    sessionByTokenHashIndex.delete(sess.tokenHash);
  }
  if (isPostgresConfigured()) {
    await revokeSessionInPostgres(sessionId);
  } else {
    saveStore();
  }
}

export async function revokeUserSessionsAuthoritative(
  userId: string,
  exceptSessionId?: string
): Promise<number> {
  const store = getStore();
  let count = 0;
  for (const s of store.sessions) {
    if (s.userId === userId && !s.isRevoked && s.id !== exceptSessionId) {
      s.isRevoked = true;
      sessionByTokenHashIndex.delete(s.tokenHash);
      count += 1;
    }
  }
  if (isPostgresConfigured()) {
    const pgCount = await revokeUserSessionsInPostgres(userId, exceptSessionId);
    return Math.max(count, pgCount);
  }
  saveStore();
  return count;
}

interface PgRequestContextState {
  dirty: boolean;
}

const pgRequestContext = new AsyncLocalStorage<PgRequestContextState>();
let postgresDirtyFlag = false;
let postgresSyncInFlight: Promise<boolean> | null = null;
let activeHttpMutations = 0;

export function beginHttpMutationTracking(): () => void {
  activeHttpMutations += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeHttpMutations = Math.max(0, activeHttpMutations - 1);
  };
}

export function runWithPostgresRequestContext<T>(fn: () => T): T {
  return pgRequestContext.run({ dirty: false }, fn);
}

export function hasPendingPostgresWrite(): boolean {
  const ctx = pgRequestContext.getStore();
  return Boolean(ctx ? ctx.dirty : postgresDirtyFlag);
}

function applyConflictMergedPostgresState(committedState: DatabaseState): void {
  if (!stateCache) return;
  const cur = stateCache as unknown as Record<string, unknown>;
  const next = committedState as unknown as Record<string, unknown>;
  for (const mapping of COLLECTION_TABLE_MAP) {
    if (Array.isArray(next[mapping.storeKey])) {
      cur[mapping.storeKey] = next[mapping.storeKey];
    }
  }
  for (const scalarKey of [
    "auditSeq",
    "codeCounters",
    "office",
    "aiSettings",
    "notificationSettings",
    "botEngineConfig",
    "botEngineStats",
    "eventSyncState",
    "dailyReportConfig",
    "devPortal",
  ] as const) {
    if (next[scalarKey] !== undefined) {
      cur[scalarKey] = next[scalarKey];
    }
  }
  rebuildSessionIndex(stateCache);
}

export async function commitPostgresStoreNow(): Promise<void> {
  if (!stateCache || !isPostgresConfigured()) return;
  const ctx = pgRequestContext.getStore();
  const hadDirty = Boolean((ctx && ctx.dirty) || postgresDirtyFlag);
  if (ctx) {
    ctx.dirty = false;
  } else {
    postgresDirtyFlag = false;
  }
  if (hadDirty) {
    await enqueuePostgresSave(stateCache, {
      changedOnly: true,
      onConflictMerged: (committedState) => {
        applyConflictMergedPostgresState(committedState);
      },
    });
  } else {
    await flushPostgresSave();
  }
}

export async function syncStoreFromPostgresIfStale(): Promise<boolean> {
  if (!isPostgresConfigured()) return false;
  await flushPostgresSave().catch(() => {});

  if (activeHttpMutations > 0 || hasPendingPostgresWrite()) {
    return false;
  }

  const pgRev = await getPostgresRevision();
  const localRev = getLastSyncedPostgresRevision();
  if (stateCache && pgRev > 0 && pgRev === localRev) {
    return false;
  }

  if (!postgresSyncInFlight) {
    postgresSyncInFlight = (async () => {
      if (activeHttpMutations > 0 || hasPendingPostgresWrite()) {
        return false;
      }
      const fresh = await loadDatabaseStateFromPostgres();
      if (fresh && activeHttpMutations === 0 && !hasPendingPostgresWrite()) {
        hydrateStoreState(fresh);
        return true;
      }
      return false;
    })().finally(() => {
      postgresSyncInFlight = null;
    });
  }

  return postgresSyncInFlight;
}

export async function allocateNextCodeNumber(counterKey: CodeCounterKey): Promise<number> {
  const store = getStore();
  reconcileCodeCountersFromState(store as unknown as Record<string, unknown>);
  const localFloor = Number(store.codeCounters?.[counterKey] || 0);

  if (isPostgresConfigured()) {
    const nextNum = await allocateNextCodeCounterInPostgres(counterKey, localFloor);
    if (!store.codeCounters) {
      store.codeCounters = {
        customer: 0,
        candidate: 0,
        request: 0,
        offer: 0,
        reservation: 0,
        procedure: 0,
        quote: 0,
        invoice: 0,
        payment: 0,
        expense: 0,
        voucher: 0,
        ticket: 0,
      };
    }
    store.codeCounters[counterKey] = Math.max(localFloor, nextNum);
    return nextNum;
  }

  const nextNum = localFloor + 1;
  store.codeCounters[counterKey] = nextNum;
  return nextNum;
}

export async function saveStoreAndFlush(): Promise<void> {
  if (isPostgresConfigured()) {
    const ctx = pgRequestContext.getStore();
    if (ctx) {
      ctx.dirty = true;
    } else {
      postgresDirtyFlag = true;
    }
    await commitPostgresStoreNow();
    return;
  }
  saveStore();
}

export function pruneExpiredSessions(store: DatabaseState): number {
  const cutoffMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const before = store.sessions.length;
  store.sessions = store.sessions.filter((s) => {
    const absMs = new Date(s.absoluteExpiresAt).getTime();
    if (s.isRevoked && absMs < cutoffMs) return false;
    if (!s.isRevoked && absMs < cutoffMs) return false;
    return true;
  });
  const removed = before - store.sessions.length;
  if (removed > 0) rebuildSessionIndex(store);
  return removed;
}

const ENCRYPTED_FIELD_PATTERN = /^[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/i;

/**
 * One-time, idempotent boot migration: any value still encrypted with the
 * legacy hard-coded local key is re-encrypted with the runtime key. The walk is
 * depth-limited and cycle-safe, and only touches strings that (a) look like an
 * AES-GCM payload and (b) actually authenticate against the legacy key.
 */
export function reencryptLegacyEncryptedFields(root: unknown): number {
  let count = 0;
  const seen = new WeakSet<object>();

  const maybeUpgrade = (value: string, assign: (next: string) => void): boolean => {
    if (!ENCRYPTED_FIELD_PATTERN.test(value)) return false;
    const legacyPlain = tryDecryptLegacySensitiveField(value);
    if (legacyPlain === null) return false;
    assign(encryptSensitiveField(legacyPlain));
    return true;
  };

  const walk = (node: unknown, depth: number): void => {
    if (depth > 12 || node === null || typeof node !== "object") return;
    if (seen.has(node as object)) return;
    seen.add(node as object);
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        const item = node[i];
        if (typeof item === "string") {
          if (maybeUpgrade(item, (next) => { node[i] = next; })) count += 1;
        } else {
          walk(item, depth + 1);
        }
      }
      return;
    }
    const obj = node as Record<string, unknown>;
    for (const key of Object.keys(obj)) {
      const value = obj[key];
      if (typeof value === "string") {
        if (maybeUpgrade(value, (next) => { obj[key] = next; })) count += 1;
      } else {
        walk(value, depth + 1);
      }
    }
  };

  walk(root, 0);
  return count;
}

export function getStore(): DatabaseState {
  if (stateCache) return stateCache;
  let readableStateFile: string | null = null;
  if (!isPostgresConfigured()) {
    const vaultDir = getActiveVaultDir();
    const activeStateFile = getActiveStateFilePath();
    try {
      fs.mkdirSync(vaultDir, { recursive: true });
    } catch {
      // Continue safely with read/in-memory mode
    }
    readableStateFile = fs.existsSync(activeStateFile)
      ? activeStateFile
      : fs.existsSync(DEFAULT_STATE_FILE)
        ? DEFAULT_STATE_FILE
        : null;
  }
  if (readableStateFile) {
    try {
      const raw = fs.readFileSync(readableStateFile, "utf8");
      stateCache = JSON.parse(raw) as DatabaseState;
      let dirty = false;
      if (!Array.isArray(stateCache.staffPasswordResetRequests)) {
        stateCache.staffPasswordResetRequests = [];
        dirty = true;
      }
      if (stateCache.ownerRecoveryKeyHash === undefined) {
        stateCache.ownerRecoveryKeyHash = null;
        dirty = true;
      }
      if (!stateCache.botEpisodicMemory) {
        stateCache.botEpisodicMemory = [];
        dirty = true;
      }
      if (!stateCache.botLearnedSynonyms) {
        stateCache.botLearnedSynonyms = [];
        dirty = true;
      }
      if (!stateCache.botLearnedSkills) {
        stateCache.botLearnedSkills = [];
        dirty = true;
      }
      if (!stateCache.botKnowledgeSources) {
        stateCache.botKnowledgeSources = [];
        dirty = true;
      }
      if (!stateCache.botInternalActivityLog) {
        stateCache.botInternalActivityLog = [];
        dirty = true;
      }
      if (!stateCache.botEmployeeTasks) {
        stateCache.botEmployeeTasks = [];
        dirty = true;
      }
      if (!stateCache.botLearningQueue) {
        stateCache.botLearningQueue = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.botCustomPrompts)) {
        stateCache.botCustomPrompts = [];
        dirty = true;
      }
      if (!stateCache.dailyReportConfig) {
        stateCache.dailyReportConfig = createDefaultDailyReportConfig(stateCache.office);
        dirty = true;
      }
      if (!Array.isArray(stateCache.dailyBackups)) {
        stateCache.dailyBackups = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.dailyReportRuns)) {
        stateCache.dailyReportRuns = [];
        dirty = true;
      }
      if (!stateCache.devPortal) {
        stateCache.devPortal = createDefaultDevPortalState();
        dirty = true;
      } else if (!Array.isArray(stateCache.devPortal.ownerRecoveryTokens)) {
        stateCache.devPortal.ownerRecoveryTokens = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.customReports)) {
        stateCache.customReports = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.reminders)) {
        stateCache.reminders = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.recycleBin)) {
        stateCache.recycleBin = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.aiThreads)) {
        stateCache.aiThreads = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.aiMessages)) {
        stateCache.aiMessages = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.aiProposals)) {
        stateCache.aiProposals = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.aiUsageRecords)) {
        stateCache.aiUsageRecords = [];
        dirty = true;
      }
      if (!stateCache.aiSettings) {
        stateCache.aiSettings = createDefaultAiSettings();
        dirty = true;
      }
      if (!Array.isArray(stateCache.aiCustomKbEntries)) {
        stateCache.aiCustomKbEntries = [];
        dirty = true;
      }
      const anyRoleHasAssistantSettings = stateCache.roles.some((r) =>
        r.permissionCodes.includes("assistant:settings:manage")
      );
      if (!anyRoleHasAssistantSettings) {
        for (const role of stateCache.roles) {
          if (["General Manager", "Operations Manager", "Supervisor"].includes(role.name)) {
            if (!role.permissionCodes.includes("assistant:settings:manage")) {
              role.permissionCodes.push("assistant:settings:manage");
              dirty = true;
            }
          }
        }
      }
      if (!stateCache.notificationSettings) {
        stateCache.notificationSettings = createDefaultNotificationSettings();
        dirty = true;
      }
      if (stateCache.office?.settings && !stateCache.office.settings.qrSettings) {
        stateCache.office.settings.qrSettings = { ...DEFAULT_QR_CODE_SETTINGS };
        dirty = true;
      }
      if (stateCache.office?.settings && !stateCache.office.settings.brandingContent) {
        stateCache.office.settings.brandingContent = {
          ...DEFAULT_BRANDING_CONTENT,
          welcomeCards: DEFAULT_BRANDING_CONTENT.welcomeCards.map((c) => ({ ...c })),
        };
        dirty = true;
      }
      const anyRoleHasNotifSettings = stateCache.roles.some((r) =>
        r.permissionCodes.includes("notifications:settings:manage")
      );
      if (!anyRoleHasNotifSettings) {
        for (const role of stateCache.roles) {
          if (["General Manager", "Operations Manager"].includes(role.name)) {
            if (!role.permissionCodes.includes("notifications:settings:manage")) {
              role.permissionCodes.push("notifications:settings:manage");
              dirty = true;
            }
          }
        }
      }
      if (!Array.isArray(stateCache.delegateCountries) || stateCache.delegateCountries.length === 0) {
        stateCache.delegateCountries = createDefaultDelegateCountries();
        dirty = true;
      }
      // Keep canonical permission catalog sovereign flags synchronized
      const freshCatalog = getPermissionCatalog();
      if (
        !Array.isArray(stateCache.permissions) ||
        stateCache.permissions.length !== freshCatalog.length ||
        stateCache.permissions.some((p) => p.code === "office:manage" && p.isSovereign !== true)
      ) {
        stateCache.permissions = freshCatalog;
        dirty = true;
      }
      // Idempotent migration: initialize interview feature flags & backfill granular interviews:* permissions on existing canonical roles once
      if (stateCache.office?.settings && !stateCache.office.settings.interviewFeatures) {
        stateCache.office.settings.interviewFeatures = {
          conflictDetectorEnabled: true,
          batchSchedulingEnabled: true,
          quickRescheduleEnabled: true,
          liveCompanionEnabled: true,
          noShowRetryEnabled: true,
          directAtomicBookingEnabled: true,
          smartRemindersEnabled: true,
        };
        dirty = true;
      }
      const anyRoleHasInterviewPerm = stateCache.roles.some((r) =>
        r.permissionCodes.some((p) => p.startsWith("interviews:"))
      );
      if (!anyRoleHasInterviewPerm) {
        const interviewDefaultsByRole: Record<string, PermissionCode[]> = {
          "General Manager": [
            "interviews:view",
            "interviews:schedule",
            "interviews:reschedule",
            "interviews:outcome:record",
            "interviews:cancel",
            "interviews:settings:manage",
          ],
          "Operations Manager": [
            "interviews:view",
            "interviews:schedule",
            "interviews:reschedule",
            "interviews:outcome:record",
            "interviews:cancel",
          ],
          Supervisor: [
            "interviews:view",
            "interviews:schedule",
            "interviews:reschedule",
            "interviews:outcome:record",
            "interviews:cancel",
          ],
          "Customer Service": [
            "interviews:view",
            "interviews:schedule",
            "interviews:reschedule",
            "interviews:outcome:record",
          ],
          Representative: ["interviews:view"],
          "Candidate Officer": ["interviews:view"],
        };
        for (const role of stateCache.roles) {
          const toAdd = interviewDefaultsByRole[role.name];
          if (toAdd) {
            const set = new Set<PermissionCode>(role.permissionCodes);
            for (const code of toAdd) set.add(code);
            role.permissionCodes = Array.from(set);
            dirty = true;
          }
        }
      }
      // Idempotent migration: backfill granular external:* permissions onto existing canonical roles once
      const anyRoleHasGranularExternal = stateCache.roles.some((r) =>
        r.permissionCodes.includes("external:view")
      );
      if (!anyRoleHasGranularExternal) {
        const externalDefaultsByRole: Record<string, PermissionCode[]> = {
          "General Manager": [
            "external:view",
            "external:stage:update",
            "external:ping:send",
            "external:handover:complete",
            "external:cancel",
            "external:records:edit",
            "external:attachments:manage",
            "external:templates:manage",
            "external:settings:manage",
          ],
          "Operations Manager": [
            "external:view",
            "external:stage:update",
            "external:ping:send",
            "external:handover:complete",
            "external:cancel",
            "external:records:edit",
            "external:attachments:manage",
            "external:templates:manage",
            "external:settings:manage",
          ],
          Supervisor: [
            "external:procedures:manage",
            "external:view",
            "external:stage:update",
            "external:ping:send",
            "external:handover:complete",
            "external:cancel",
            "external:records:edit",
            "external:attachments:manage",
            "external:templates:manage",
            "external:settings:manage",
          ],
          Representative: [
            "external:view",
            "external:stage:update",
            "external:ping:send",
            "external:handover:complete",
          ],
          "Customer Service": ["external:view", "external:ping:send"],
        };
        for (const role of stateCache.roles) {
          const toAdd = externalDefaultsByRole[role.name];
          if (toAdd) {
            const set = new Set<PermissionCode>(role.permissionCodes);
            for (const code of toAdd) set.add(code);
            role.permissionCodes = Array.from(set);
            dirty = true;
          }
        }
      }
      // Idempotent migration: backfill granular finance:* permissions onto existing canonical roles once
      const anyRoleHasGranularFinance = stateCache.roles.some((r) =>
        r.permissionCodes.includes("finance:view")
      );
      if (!anyRoleHasGranularFinance) {
        const financeDefaultsByRole: Record<string, PermissionCode[]> = {
          "General Manager": [
            "finance:view",
            "finance:quote:create",
            "finance:invoice:create",
            "finance:payment:record",
            "finance:expense:record",
            "finance:reversal:create",
            "finance:attachments:manage",
            "finance:metadata:edit",
            "finance:settings:manage",
          ],
          "Operations Manager": [
            "finance:view",
            "finance:quote:create",
            "finance:invoice:create",
            "finance:payment:record",
            "finance:expense:record",
            "finance:attachments:manage",
            "finance:metadata:edit",
          ],
          Supervisor: [
            "finance:view",
            "finance:quote:create",
            "finance:invoice:create",
            "finance:payment:record",
            "finance:expense:record",
            "finance:attachments:manage",
            "finance:metadata:edit",
          ],
          "Customer Service": ["finance:view", "finance:quote:create"],
        };
        for (const role of stateCache.roles) {
          const toAdd = financeDefaultsByRole[role.name];
          if (toAdd) {
            const set = new Set<PermissionCode>(role.permissionCodes);
            for (const code of toAdd) set.add(code);
            role.permissionCodes = Array.from(set);
            dirty = true;
          }
        }
      }
      // Idempotent migration: backfill granular reports:* permissions onto roles holding reports:view
      const anyRoleHasGranularReports = stateCache.roles.some((r) =>
        r.permissionCodes.includes("reports:customize")
      );
      if (!anyRoleHasGranularReports) {
        const reportExtras: PermissionCode[] = [
          "reports:customize",
          "reports:letterhead:manage",
          "reports:print:universal",
          "reports:export",
        ];
        for (const role of stateCache.roles) {
          if (role.permissionCodes.includes("reports:view")) {
            const set = new Set<PermissionCode>(role.permissionCodes);
            for (const code of reportExtras) set.add(code);
            role.permissionCodes = Array.from(set);
            dirty = true;
          }
        }
      }
      // Idempotent migration: initialize recycleBinSettings & backfill granular recycle:* permissions once
      if (stateCache.office?.settings && !stateCache.office.settings.recycleBinSettings) {
        stateCache.office.settings.recycleBinSettings = {
          retentionDays: 90,
          requirePasswordForPurge: true,
        };
        dirty = true;
      }
      const anyRoleHasGranularRecycle = stateCache.roles.some((r) =>
        r.permissionCodes.includes("recycle:view")
      );
      if (!anyRoleHasGranularRecycle) {
        const recycleDefaultsByRole: Record<string, PermissionCode[]> = {
          "General Manager": ["recycle:view", "recycle:restore", "recycle:purge", "recycle:settings:manage"],
          "Operations Manager": ["recycle:view", "recycle:restore"],
          Supervisor: ["recycle:view", "recycle:restore"],
          Representative: ["recycle:view", "recycle:restore"],
          "Candidate Officer": ["recycle:view", "recycle:restore"],
          "Customer Service": ["recycle:view", "recycle:restore"],
        };
        for (const role of stateCache.roles) {
          const toAdd = recycleDefaultsByRole[role.name];
          if (toAdd) {
            const set = new Set<PermissionCode>(role.permissionCodes);
            for (const code of toAdd) set.add(code);
            role.permissionCodes = Array.from(set);
            dirty = true;
          }
        }
      }
      // Idempotent migration: initialize supportSettings, supportGuideArticles & backfill granular support:* permissions once
      if (stateCache.office?.settings && !stateCache.office.settings.supportSettings) {
        stateCache.office.settings.supportSettings = { ...DEFAULT_SUPPORT_SETTINGS };
        dirty = true;
      }
      if (!Array.isArray(stateCache.supportGuideArticles) || stateCache.supportGuideArticles.length === 0) {
        stateCache.supportGuideArticles = createDefaultSupportGuideArticles();
        dirty = true;
      }
      const anyRoleHasGranularSupport = stateCache.roles.some((r) =>
        r.permissionCodes.includes("support:reply")
      );
      if (!anyRoleHasGranularSupport) {
        const supportDefaultsByRole: Record<string, PermissionCode[]> = {
          "General Manager": [
            "support:view",
            "support:tickets:create",
            "support:create",
            "support:reply",
            "support:assign",
            "support:close",
            "support:guide:manage",
            "support:settings:manage",
          ],
          "Operations Manager": [
            "support:view",
            "support:tickets:create",
            "support:create",
            "support:reply",
            "support:assign",
            "support:close",
            "support:guide:manage",
            "support:settings:manage",
          ],
          Supervisor: [
            "support:view",
            "support:tickets:create",
            "support:create",
            "support:reply",
            "support:assign",
            "support:close",
            "support:guide:manage",
          ],
          Representative: ["support:view", "support:tickets:create", "support:create", "support:reply"],
          "Candidate Officer": ["support:view", "support:tickets:create", "support:create", "support:reply"],
          "Customer Service": ["support:view", "support:tickets:create", "support:create", "support:reply"],
        };
        for (const role of stateCache.roles) {
          const toAdd = supportDefaultsByRole[role.name];
          if (toAdd) {
            const set = new Set<PermissionCode>(role.permissionCodes);
            for (const code of toAdd) set.add(code);
            role.permissionCodes = Array.from(set);
            dirty = true;
          }
        }
      }
      // Ensure new External Agent & Pipeline RBAC permissions exist on existing stores
      const existingPermCodes = new Set(stateCache.permissions.map((p) => p.code));
      if (
        !existingPermCodes.has("candidates:approve_raw_to_matching") ||
        !existingPermCodes.has("candidates:view_matching") ||
        !existingPermCodes.has("candidates:matching_suggestions:view") ||
        !existingPermCodes.has("candidates:internal_interview:manage") ||
        !existingPermCodes.has("candidates:rejected:manage") ||
        !existingPermCodes.has("logs:section:view") ||
        !existingPermCodes.has("logs:sync:view")
      ) {
        const catalog = getPermissionCatalog();
        for (const item of catalog) {
          if (!existingPermCodes.has(item.code)) {
            stateCache.permissions.push(item);
            dirty = true;
          }
        }
        const pipelineDefaultsByRole: Record<string, PermissionCode[]> = {
          "General Manager": [
            "candidates:approve_raw_to_matching",
            "candidates:view_matching",
            "candidates:matching_suggestions:view",
            "candidates:internal_interview:manage",
            "candidates:rejected:manage",
          ],
          "Operations Manager": [
            "candidates:approve_raw_to_matching",
            "candidates:view_matching",
            "candidates:matching_suggestions:view",
            "candidates:internal_interview:manage",
            "candidates:rejected:manage",
          ],
          Supervisor: [
            "candidates:approve_raw_to_matching",
            "candidates:view_matching",
            "candidates:matching_suggestions:view",
            "candidates:internal_interview:manage",
            "candidates:rejected:manage",
          ],
          "Candidate Officer": [
            "candidates:approve_raw_to_matching",
            "candidates:view_matching",
            "candidates:matching_suggestions:view",
            "candidates:internal_interview:manage",
            "candidates:rejected:manage",
          ],
          "Customer Service": ["candidates:view_matching", "candidates:matching_suggestions:view"],
          Representative: ["candidates:manage"],
        };
        for (const role of stateCache.roles) {
          const toAdd = pipelineDefaultsByRole[role.name];
          if (toAdd) {
            const set = new Set<PermissionCode>(role.permissionCodes);
            for (const code of toAdd) set.add(code);
            role.permissionCodes = Array.from(set);
            dirty = true;
          }
        }
      }
      if (!stateCache.rbacLeastPrivilegeV2Applied) {
        const canonicalDefaults = ROLE_DEFAULT_PERMISSIONS as Record<string, PermissionCode[]>;
        for (const role of stateCache.roles) {
          const strictDefaults = canonicalDefaults[role.name];
          if (strictDefaults && !role.isCustom) {
            role.permissionCodes = [...strictDefaults];
          }
        }
        stateCache.rbacLeastPrivilegeV2Applied = true;
        dirty = true;
      }
      if (stateCache.office && stateCache.office.nameAr === "مكتب واسط التعاون للاستقدام") {
        stateCache.office.nameAr = "وسيط التعاون للاستقدام";
        stateCache.office.addressAr = "المملكة العربية السعودية — مدينة جدة، ثلوث بني شهر، حي النزهة";
        stateCache.office.addressEn = "Kingdom of Saudi Arabia — Jeddah City, Thalut Bani Shahr, Al-Nuzha district";
        dirty = true;
      }
      if (!stateCache.botEpisodicMemory) {
        stateCache.botEpisodicMemory = [];
        dirty = true;
      }
      if (!stateCache.botLearnedSynonyms) {
        stateCache.botLearnedSynonyms = [];
        dirty = true;
      }
      if (!stateCache.botLearnedSkills) {
        stateCache.botLearnedSkills = [];
        dirty = true;
      }
      if (!stateCache.botKnowledgeSources) {
        stateCache.botKnowledgeSources = [];
        dirty = true;
      }
      if (!stateCache.botInternalActivityLog) {
        stateCache.botInternalActivityLog = [];
        dirty = true;
      }
      if (!stateCache.botEmployeeTasks) {
        stateCache.botEmployeeTasks = [];
        dirty = true;
      }
      if (!stateCache.botLearningQueue) {
        stateCache.botLearningQueue = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.botCustomPrompts)) {
        stateCache.botCustomPrompts = [];
        dirty = true;
      }
      if (!stateCache.devPortal) {
        stateCache.devPortal = createDefaultDevPortalState();
        dirty = true;
      } else {
        if (!stateCache.devPortal.license) {
          stateCache.devPortal.license = createDefaultLicenseState();
          dirty = true;
        }
        if (!stateCache.devPortal.featureFlags) {
          stateCache.devPortal.featureFlags = { ...DEFAULT_VENDOR_FEATURE_FLAGS };
          dirty = true;
        }
        if (!Array.isArray(stateCache.devPortal.sessions)) {
          stateCache.devPortal.sessions = [];
          dirty = true;
        }
        if (!Array.isArray(stateCache.devPortal.broadcasts)) {
          stateCache.devPortal.broadcasts = [];
          dirty = true;
        }
        if (!Array.isArray(stateCache.devPortal.errorLogs)) {
          stateCache.devPortal.errorLogs = [];
          dirty = true;
        }
        if (!Array.isArray(stateCache.devPortal.sqlHistory)) {
          stateCache.devPortal.sqlHistory = [];
          dirty = true;
        }
        if (!Array.isArray(stateCache.devPortal.sqlSnapshots)) {
          stateCache.devPortal.sqlSnapshots = [];
          dirty = true;
        }
        if (!Array.isArray(stateCache.devPortal.supportOtps)) {
          stateCache.devPortal.supportOtps = [];
          dirty = true;
        }
        if (!Array.isArray(stateCache.devPortal.ownerRecoveryTokens)) {
          stateCache.devPortal.ownerRecoveryTokens = [];
          dirty = true;
        }
        if (!stateCache.devPortal.vault) {
          stateCache.devPortal.vault = createDefaultDevVaultState();
          dirty = true;
        } else {
          if (!Array.isArray(stateCache.devPortal.vault.securityAuditLog)) {
            stateCache.devPortal.vault.securityAuditLog = [];
            dirty = true;
          }
          if (typeof stateCache.devPortal.vault.failedAttempts !== "number") {
            stateCache.devPortal.vault.failedAttempts = 0;
            dirty = true;
          }
          if (typeof stateCache.devPortal.vault.totpEnabled !== "boolean") {
            stateCache.devPortal.vault.totpEnabled = false;
            dirty = true;
          }
        }
        if (!stateCache.devPortal.devCredentialVault || typeof stateCache.devPortal.devCredentialVault !== "object") {
          stateCache.devPortal.devCredentialVault = {};
          dirty = true;
        }
      }
      if (ensureManagerAccountIntegrity(stateCache)) {
        dirty = true;
      }
      if (pruneExpiredSessions(stateCache) > 0) {
        dirty = true;
      }
      if (!Array.isArray(stateCache.whatsappAccounts) || stateCache.whatsappAccounts.length === 0) {
        stateCache.whatsappAccounts = [
          {
            id: "wa-main-01",
            label: "#01 الحساب الرسمي الرئيسي",
            department: "خدمة العملاء والتنسيق",
            phoneNumber: null,
            connectedPhone: null,
            linkMethod: "QR",
            status: "DISCONNECTED",
            qrDataUrl: null,
            qrUpdatedAt: null,
            pairingCode: null,
            lastConnectedAt: null,
            lastError: null,
            createdAt: new Date().toISOString(),
          },
        ];
        dirty = true;
      }
      if (!Array.isArray(stateCache.whatsappChats)) {
        stateCache.whatsappChats = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.whatsappMessages)) {
        stateCache.whatsappMessages = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.whatsappConversationMeta)) {
        stateCache.whatsappConversationMeta = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.whatsappInternalNotes)) {
        stateCache.whatsappInternalNotes = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.whatsappTemplates)) {
        stateCache.whatsappTemplates = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.whatsappPaymentPromises)) {
        stateCache.whatsappPaymentPromises = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.whatsappFollowupTasks)) {
        stateCache.whatsappFollowupTasks = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.whatsappBulkCampaigns)) {
        stateCache.whatsappBulkCampaigns = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.whatsappAutomationRules)) {
        stateCache.whatsappAutomationRules = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.whatsappScheduledMessages)) {
        stateCache.whatsappScheduledMessages = [];
        dirty = true;
      }
      if (!stateCache.botOperatingMode) {
        stateCache.botOperatingMode = "DIRECT_COMMAND";
        dirty = true;
      }
      if (typeof stateCache.botMaintenanceMode !== "boolean") {
        stateCache.botMaintenanceMode = false;
        dirty = true;
      }
      if (!Array.isArray(stateCache.botLearnedPatterns)) {
        stateCache.botLearnedPatterns = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.operationalIncidents)) {
        stateCache.operationalIncidents = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.botWorkflowExecutions)) {
        stateCache.botWorkflowExecutions = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.botWorkerHealth)) {
        stateCache.botWorkerHealth = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.whatsappShortcuts) || stateCache.whatsappShortcuts.length === 0) {
        const nowIso = new Date().toISOString();
        stateCache.whatsappShortcuts = [
          {
            id: "sc-welcome",
            command: "/ترحيب",
            title: "رسالة ترحيب بالعميل",
            content: "السلام عليكم {اسم_العميل}، أهلاً بكم في مكتب وسيط التعاون للاستقدام ({الشركة}). يسعدنا خدمتكم ومتابعة طلبكم رقم {رقم_الطلب}.",
            category: "عام",
            createdByUserId: "system",
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          {
            id: "sc-invoice",
            command: "/فاتورة",
            title: "إشعار فاتورة مستحقة",
            content: "عزيزي {اسم_العميل}، نود إشعاركم بصدور الفاتورة المرتبطة بطلبكم رقم {رقم_الطلب} برصيد مستحق {الرصيد} ريال سعودي بتاريخ {التاريخ}.",
            category: "مالية",
            createdByUserId: "system",
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          {
            id: "sc-receipt",
            command: "/سند_قبض",
            title: "تأكيد استلام دفعة وسند قبض",
            content: "السلام عليكم {اسم_العميل}، تم استلام دفعتكم بنجاح وتوثيق سند القبض لطلبكم رقم {رقم_الطلب} بتاريخ {التاريخ}. شاكرين لكم تعاونكم.",
            category: "مالية",
            createdByUserId: "system",
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          {
            id: "sc-statement",
            command: "/كشف_حساب",
            title: "ملخص كشف الحساب",
            content: "السلام عليكم {اسم_العميل}، الرصيد المتبقي على حسابكم حتى تاريخ {التاريخ} هو {الرصيد} ريال سعودي. نرجو مراجعة القسم المالي لأي استفسار.",
            category: "مالية",
            createdByUserId: "system",
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          {
            id: "sc-interview",
            command: "/مقابلة",
            title: "تأكيد موعد مقابلة مرشح",
            content: "السلام عليكم {اسم_العميل}، نذكركم بموعد مقابلة المرشح {اسم_المرشح} لطلبكم رقم {رقم_الطلب} بتاريخ {التاريخ}. نأمل تأكيد الحضور.",
            category: "مقابلات",
            createdByUserId: "system",
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          {
            id: "sc-docs",
            command: "/مستندات_ناقصة",
            title: "طلب استكمال المستندات الناقصة",
            content: "السلام عليكم {اسم_العميل}، لاستكمال إجراءات طلبكم رقم {رقم_الطلب} نرجو تزويدنا بالمستندات المطلوبة في أقرب وقت.",
            category: "طلبات",
            createdByUserId: "system",
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          {
            id: "sc-reminder",
            command: "/تذكير_سداد",
            title: "تذكير لطيف بموعد السداد",
            content: "السلام عليكم {اسم_العميل}، تذكير ودي بموعد سداد المستحقات المالية البالغة {الرصيد} ريال سعودي لطلبكم رقم {رقم_الطلب}.",
            category: "تحصيل",
            createdByUserId: "system",
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        ];
        dirty = true;
      }
      if (!Array.isArray(stateCache.entityActivityLogs)) {
        stateCache.entityActivityLogs = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.financeAuditLogs)) {
        stateCache.financeAuditLogs = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.treasuryAccounts) || stateCache.treasuryAccounts.length === 0) {
        const nowIso = new Date().toISOString();
        stateCache.treasuryAccounts = [
          {
            id: "treasury-main-cash",
            code: "TR-CASH-01",
            name: "الصندوق النقدي الرئيسي",
            type: "CASH",
            accountNumber: null,
            openingBalanceSar: 0,
            currentBalanceSar: 0,
            isActive: true,
            createdAt: nowIso,
          },
          {
            id: "treasury-main-bank",
            code: "TR-BANK-01",
            name: "الحساب البنكي الرئيسي",
            type: "BANK",
            accountNumber: "SA00 0000 0000 0000 0000 0000",
            openingBalanceSar: 0,
            currentBalanceSar: 0,
            isActive: true,
            createdAt: nowIso,
          },
        ];
        dirty = true;
      }
      if (!Array.isArray(stateCache.journalEntries)) {
        stateCache.journalEntries = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.candidateRepayments)) {
        stateCache.candidateRepayments = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.payrolls)) {
        stateCache.payrolls = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.eventJournal)) {
        stateCache.eventJournal = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.eventDeadLetters)) {
        stateCache.eventDeadLetters = [];
        dirty = true;
      }
      if (!Array.isArray(stateCache.correlatedRisks)) {
        stateCache.correlatedRisks = [];
        dirty = true;
      }
      if (!stateCache.eventSyncState) {
        stateCache.eventSyncState = createDefaultEventSyncState();
        dirty = true;
      }
      for (const r of stateCache.roles || []) {
        if ((r.id === "role-owner" || r.name === "General Manager") && !r.permissionCodes.includes("can_view_entity_audit_log")) {
          r.permissionCodes.push("can_view_entity_audit_log");
          dirty = true;
        }
      }
      const reencryptedLegacyFields = reencryptLegacyEncryptedFields(stateCache);
      if (reencryptedLegacyFields > 0) {
        console.log(
          `[SECURITY] Re-encrypted ${reencryptedLegacyFields} legacy field(s) with the runtime encryption key.`
        );
        dirty = true;
      }
      rebuildSessionIndex(stateCache);
      if (dirty) saveStore();
      return stateCache;
    } catch {
      // Fallback to clean seed if corrupted
    }
  }
  stateCache = createInitialSeedState();
  rebuildSessionIndex(stateCache);
  if (!isPostgresConfigured()) {
    saveStore();
  }
  return stateCache;
}

const VAULT_MARKER = "__VAULT__";

function safeVaultDocFileName(docId: string): string {
  return `${docId.replace(/[^a-zA-Z0-9_-]/g, "_")}.bin`;
}

function offloadDocumentVaultBlobs(vaultDir: string, state: DatabaseState): void {
  if (!Array.isArray(state.documents)) return;
  for (const doc of state.documents) {
    if (doc.contentBase64 && doc.contentBase64 !== VAULT_MARKER) {
      const clean = doc.contentBase64.replace(/^data:[^;]+;base64,/, "");
      const buf = Buffer.from(clean, "base64");
      const targetPath = path.join(vaultDir, safeVaultDocFileName(doc.id));
      fs.writeFileSync(targetPath, buf);
      doc.contentBase64 = VAULT_MARKER;
    }
  }
}

export function readDocumentBuffer(doc: Pick<InternalProtectedDocument, "id" | "contentBase64">): Buffer {
  if (doc.contentBase64 && doc.contentBase64 !== VAULT_MARKER) {
    const clean = doc.contentBase64.replace(/^data:[^;]+;base64,/, "");
    return Buffer.from(clean, "base64");
  }
  const primaryPath = path.join(resolveWritableStorageDir(), "secure_vault", safeVaultDocFileName(doc.id));
  if (fs.existsSync(primaryPath)) {
    return fs.readFileSync(primaryPath);
  }
  const fallbackPath = path.join(FALLBACK_STORAGE_DIR, "secure_vault", safeVaultDocFileName(doc.id));
  if (fs.existsSync(fallbackPath)) {
    return fs.readFileSync(fallbackPath);
  }
  return Buffer.alloc(0);
}

let debouncedSaveTimer: ReturnType<typeof setTimeout> | null = null;
export function scheduleDebouncedSave(delayMs = 1500): void {
  if (debouncedSaveTimer) return;
  debouncedSaveTimer = setTimeout(() => {
    debouncedSaveTimer = null;
    try {
      saveStore();
    } catch (err) {
      console.error("[ESNAD 2] Debounced persistence failed:", err);
    }
  }, delayMs);
}

export function hydrateStoreState(nextState: DatabaseState): void {
  if (!nextState.dailyReportConfig) {
    nextState.dailyReportConfig = createDefaultDailyReportConfig(nextState.office);
  }
  if (!Array.isArray(nextState.dailyBackups)) {
    nextState.dailyBackups = [];
  }
  if (!Array.isArray(nextState.dailyReportRuns)) {
    nextState.dailyReportRuns = [];
  }
  if (!Array.isArray(nextState.authChallenges)) {
    nextState.authChallenges = [];
  }
  if (nextState.office?.settings && !nextState.office.settings.securityOtp) {
    nextState.office.settings.securityOtp = { ...DEFAULT_OFFICE_SECURITY_OTP_SETTINGS };
  }
  stateCache = nextState;
  rebuildSessionIndex(stateCache);
}

export function getWalSizeBytesForHealth(): number {
  try {
    const walPath = path.join(resolveWritableStorageDir(), "event_journal_wal.jsonl");
    if (fs.existsSync(walPath)) {
      return fs.statSync(walPath).size;
    }
  } catch {
    // Ignore stat errors for health check
  }
  return 0;
}

export function saveStore(): void {
  if (!stateCache) return;
  if (isPostgresConfigured()) {
    const ctx = pgRequestContext.getStore();
    if (ctx) {
      ctx.dirty = true;
      return;
    }
    postgresDirtyFlag = false;
    void enqueuePostgresSave(stateCache, {
      changedOnly: true,
      onConflictMerged: (committedState) => {
        applyConflictMergedPostgresState(committedState);
      },
    }).catch((err) => {
      console.error(
        "[WASIT PG] Failed to persist state to PostgreSQL:",
        err instanceof Error ? err.message : err
      );
    });
    return;
  }
  const writeToDir = (dir: string): void => {
    const vaultDir = path.join(dir, "secure_vault");
    const stateFile = path.join(dir, "esnad2_state.json");
    fs.mkdirSync(vaultDir, { recursive: true });
    offloadDocumentVaultBlobs(vaultDir, stateCache!);
    const serialized = JSON.stringify(stateCache);
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const uniqueSuffix = `${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString("hex")}`;
      const tmpFile = `${stateFile}.${uniqueSuffix}.tmp`;
      try {
        fs.writeFileSync(tmpFile, serialized, "utf8");
        fs.renameSync(tmpFile, stateFile);
        return;
      } catch (err) {
        try {
          if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
        } catch {
          // Ignore cleanup error
        }
        const code = (err as NodeJS.ErrnoException)?.code;
        if (attempt < maxAttempts && (code === "EBUSY" || code === "EPERM" || code === "EACCES")) {
          const until = Date.now() + 40;
          while (Date.now() < until) {
            // Brief synchronous wait for transient Windows file lock release
          }
          continue;
        }
        throw err;
      }
    }
  };

  const primaryDir = resolveWritableStorageDir();
  try {
    writeToDir(primaryDir);
  } catch (err) {
    if (primaryDir !== FALLBACK_STORAGE_DIR) {
      try {
        activeStorageDir = FALLBACK_STORAGE_DIR;
        writeToDir(FALLBACK_STORAGE_DIR);
        return;
      } catch (fallbackErr) {
        console.error("[ESNAD 2] Persistence failed in primary and fallback directories:", fallbackErr);
        if (process.env.NODE_ENV === "production") {
          throw fallbackErr;
        }
        return;
      }
    }
    console.error("[ESNAD 2] Persistence write failed:", err);
    if (process.env.NODE_ENV === "production") {
      throw err;
    }
  }
}

export function restoreStoreState(nextState: DatabaseState): void {
  stateCache = nextState;
  rebuildSessionIndex(stateCache);
  saveStore();
}

export function appendAuditLog(params: {
  actorUserId: string | null;
  action: string;
  entityName: string;
  entityId: string;
  ipAddress?: string;
  oldValues?: Record<string, unknown>;
  newValues?: Record<string, unknown>;
}): AuditLogEntry {
  const store = getStore();
  store.auditSeq += 1;
  const actor = params.actorUserId
    ? store.users.find((u) => u.id === params.actorUserId)
    : null;
  const entry: AuditLogEntry = {
    id: crypto.randomUUID(),
    sequenceNumber: store.auditSeq,
    actorUserId: params.actorUserId,
    actorName: actor ? actor.fullName : "النظام / System",
    action: params.action,
    entityName: params.entityName,
    entityId: params.entityId,
    ipAddress: params.ipAddress || "127.0.0.1",
    oldValues: params.oldValues,
    newValues: params.newValues,
    createdAt: new Date().toISOString(),
  };
  // Append-only: never mutated or deleted
  store.auditLogs.unshift(entry);
  return entry;
}

function resolveInvitationToken(record: { rawTokenForDevPreview: string }): string {
  try {
    return decryptSensitiveField(record.rawTokenForDevPreview);
  } catch {
    // Legacy plaintext token persisted before encryption-at-rest.
    return record.rawTokenForDevPreview;
  }
}

export function toPublicUser(user: InternalUser, store: DatabaseState, includeInvitePreview = false): PublicUser {
  const isOwner = store.office.ownerId === user.id;
  const roleObjs = store.roles.filter((r) => user.roleIds.includes(r.id));
  const permSet = new Set<PermissionCode>();
  if (isOwner) {
    for (const p of store.permissions) permSet.add(p.code);
  } else {
    for (const r of roleObjs) {
      for (const p of r.permissionCodes) {
        if (!isSovereignPermission(p)) permSet.add(p);
      }
    }
    const overrides = user.permissionOverrides;
    if (overrides) {
      for (const g of overrides.granted || []) {
        if (!isSovereignPermission(g)) permSet.add(g);
      }
      for (const rv of overrides.revoked || []) {
        if (rv !== "auth:login") permSet.delete(rv);
      }
    }
  }

  const finalPermissions = Array.from(permSet);
  const lockedSections = isOwner ? [] : user.lockedSections || [];
  const fieldMasking: UserFieldMasking = isOwner
    ? { hideFinancialAmounts: false, hideClientPhones: false, hideSponsorDetails: false }
    : {
        hideFinancialAmounts: Boolean(user.fieldMasking?.hideFinancialAmounts),
        hideClientPhones: Boolean(user.fieldMasking?.hideClientPhones),
        hideSponsorDetails: Boolean(user.fieldMasking?.hideSponsorDetails),
      };

  const activeToken = store.activationTokens.find(
    (t) =>
      t.userId === user.id &&
      !t.usedAt &&
      !t.revokedAt &&
      new Date(t.expiresAt) > new Date()
  );

  return {
    id: user.id,
    email: user.email,
    username: user.username || null,
    fullName: user.fullName,
    phone: user.phone,
    status: user.status,
    isOfficeOwner: isOwner,
    roleIds: user.roleIds,
    roles: roleObjs.map((r) => r.name),
    permissions: finalPermissions,
    delegateCountry: user.delegateCountry || null,
    countryScopedAccess: Boolean(user.countryScopedAccess),
    permissionOverrides: isOwner
      ? { granted: [], revoked: [] }
      : {
          granted: user.permissionOverrides?.granted || [],
          revoked: user.permissionOverrides?.revoked || [],
        },
    lockedSections,
    fieldMasking,
    effectiveVisibility: computeModuleVisibility(finalPermissions, isOwner, lockedSections),
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    hasActiveInvitation: user.status === "PENDING_ACTIVATION" && Boolean(activeToken),
    invitationExpiresAt: activeToken ? activeToken.expiresAt : null,
    activeInvitationUrl:
      includeInvitePreview && activeToken
        ? `/activate/${resolveInvitationToken(activeToken)}`
        : null,
    appearancePrefs: user.appearancePrefs,
    idleTimeoutMinutes: user.idleTimeoutMinutes ?? 30,
    notificationPrefs: user.notificationPrefs,
  };
}

export function sanitizeCandidate(c: InternalCandidate): CandidateRecord {
  const { encryptedPassport: _enc, ...rest } = c;
  const mdEmailMatch = c.cvMarkdown?.match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/);
  const fallbackEmail =
    mdEmailMatch && !/wasitaltaoun@gmail\.com/i.test(mdEmailMatch[0]) ? mdEmailMatch[0].toLowerCase() : null;
  return {
    ...rest,
    email: c.email || fallbackEmail,
    age: computeAgeFromDob(c.dateOfBirth),
    pipelineStage: c.pipelineStage || "APPROVED_MATCHING",
    trackingToken: c.trackingToken || `TRK-${c.code}`,
  };
}
