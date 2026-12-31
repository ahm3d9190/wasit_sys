import type {
  NotificationRuleAction,
  NotificationRuleCategory,
  OfficeNotificationRule,
  SystemFeatureFlags,
} from "../../src/shared/types.ts";
import { getPostgresPool, isPostgresConfigured } from "../db/postgresPool.ts";
import { matchesCountryScope } from "../middleware/auth.ts";
import type { DatabaseState } from "../store.ts";

export const FEATURE_FLAGS_SETTING_ID = "feature_flags";

export const AVAILABLE_OFFICE_ROLES = [
  "Office Owner",
  "General Manager",
  "Operations Manager",
  "Supervisor",
  "Candidate Officer",
  "Customer Service",
  "Representative",
] as const;

const VALID_RULE_CATEGORIES = new Set<NotificationRuleCategory>([
  "candidates",
  "requests",
  "interviews",
  "procedures",
  "finance",
  "tasks",
  "security",
  "system",
]);

const DEFAULT_ACTIONS: NotificationRuleAction[] = [
  { id: "open", titleAr: "فتح", titleEn: "Open" },
  { id: "dismiss", titleAr: "تجاهل", titleEn: "Dismiss" },
];

const SEED_TIMESTAMP = "2026-01-01T00:00:00.000Z";

export const DEFAULT_NOTIFICATION_RULES: OfficeNotificationRule[] = [
  {
    eventKey: "NEW_CANDIDATE",
    labelAr: "إضافة مرشح جديد",
    labelEn: "New Candidate Added",
    descriptionAr: "يُرسل عند إضافة مرشح جديد يدوياً أو عبر الاستيراد السريع.",
    descriptionEn: "Triggered when a new candidate is added manually or via intake.",
    category: "candidates",
    priority: "HIGH",
    enabled: true,
    targetRoles: [
      "Office Owner",
      "General Manager",
      "Operations Manager",
      "Supervisor",
      "Candidate Officer",
      "Customer Service",
      "Representative",
    ],
    channels: { desktopPush: true, inApp: true, email: false, whatsapp: false },
    sound: true,
    silent: false,
    tag: "wasit-candidates-new",
    renotify: true,
    deepLinkSection: "candidates",
    requireInteraction: false,
    actions: DEFAULT_ACTIONS,
    isSystemDefault: true,
    updatedAt: SEED_TIMESTAMP,
    updatedBy: "system",
  },
  {
    eventKey: "CV_PARSED",
    labelAr: "اكتمال تفريغ سيرة ذاتية",
    labelEn: "CV Parsed",
    descriptionAr: "يُرسل عند انتهاء استخراج بيانات السيرة الذاتية وجاهزيتها للمراجعة اليدوية.",
    descriptionEn: "Triggered when a CV finishes parsing and is ready for manual review.",
    category: "candidates",
    priority: "MEDIUM",
    enabled: true,
    targetRoles: [
      "Office Owner",
      "General Manager",
      "Operations Manager",
      "Candidate Officer",
    ],
    channels: { desktopPush: true, inApp: true, email: false, whatsapp: false },
    sound: true,
    silent: false,
    tag: "wasit-cv-parsed",
    renotify: false,
    deepLinkSection: "candidates",
    requireInteraction: false,
    actions: DEFAULT_ACTIONS,
    isSystemDefault: true,
    updatedAt: SEED_TIMESTAMP,
    updatedBy: "system",
  },
  {
    eventKey: "CANDIDATE_STATUS_CHANGE",
    labelAr: "تغيير حالة مرشح أو فحص طبي",
    labelEn: "Candidate Status Change",
    descriptionAr: "يُرسل عند تحديث حالة المرشح أو نتيجة الفحص الطبي.",
    descriptionEn: "Triggered when a candidate status or medical status changes.",
    category: "candidates",
    priority: "MEDIUM",
    enabled: true,
    targetRoles: [
      "Office Owner",
      "General Manager",
      "Operations Manager",
      "Supervisor",
      "Candidate Officer",
      "Customer Service",
    ],
    channels: { desktopPush: true, inApp: true, email: false, whatsapp: false },
    sound: true,
    silent: false,
    tag: "wasit-candidate-status",
    renotify: false,
    deepLinkSection: "candidates",
    requireInteraction: false,
    actions: DEFAULT_ACTIONS,
    isSystemDefault: true,
    updatedAt: SEED_TIMESTAMP,
    updatedBy: "system",
  },
  {
    eventKey: "URGENT_ASSIGNMENT",
    labelAr: "إسناد مهمة أو تذكير عاجل",
    labelEn: "Urgent Assignment",
    descriptionAr: "يُرسل عند إسناد مهمة أو تذكير بأولوية عالية أو عاجلة لأحد الموظفين.",
    descriptionEn: "Triggered when a high-priority or urgent reminder/task is assigned.",
    category: "tasks",
    priority: "URGENT",
    enabled: true,
    targetRoles: [
      "Office Owner",
      "General Manager",
      "Operations Manager",
      "Supervisor",
      "Candidate Officer",
      "Customer Service",
      "Representative",
    ],
    channels: { desktopPush: true, inApp: true, email: false, whatsapp: false },
    sound: true,
    silent: false,
    tag: "wasit-urgent-task",
    renotify: true,
    deepLinkSection: "notifications",
    requireInteraction: true,
    actions: DEFAULT_ACTIONS,
    isSystemDefault: true,
    updatedAt: SEED_TIMESTAMP,
    updatedBy: "system",
  },
  {
    eventKey: "AUTH_SECURITY_ALERT",
    labelAr: "تنبيهات الأمان والمصادقة",
    labelEn: "Auth & Security Alert",
    descriptionAr: "تنبيهات بدون بيانات حساسة عند طلب استعادة كلمة المرور أو تغيير بيانات الدخول.",
    descriptionEn: "Privacy-safe alerts for password resets, credential changes, and security events.",
    category: "security",
    priority: "URGENT",
    enabled: true,
    targetRoles: ["Office Owner", "General Manager"],
    channels: { desktopPush: true, inApp: true, email: true, whatsapp: false },
    sound: true,
    silent: false,
    tag: "wasit-security-alert",
    renotify: true,
    deepLinkSection: "settings",
    requireInteraction: true,
    actions: DEFAULT_ACTIONS,
    isSystemDefault: true,
    updatedAt: SEED_TIMESTAMP,
    updatedBy: "system",
  },
  {
    eventKey: "NEW_REQUEST",
    labelAr: "طلب استقدام جديد",
    labelEn: "New Recruitment Request",
    descriptionAr: "يُرسل عند تسجيل طلب استقدام جديد من العميل أو الفريق.",
    descriptionEn: "Triggered when a new recruitment request is created.",
    category: "requests",
    priority: "HIGH",
    enabled: true,
    targetRoles: [
      "Office Owner",
      "General Manager",
      "Operations Manager",
      "Supervisor",
      "Customer Service",
    ],
    channels: { desktopPush: true, inApp: true, email: false, whatsapp: false },
    sound: true,
    silent: false,
    tag: "wasit-requests-new",
    renotify: true,
    deepLinkSection: "requests",
    requireInteraction: false,
    actions: DEFAULT_ACTIONS,
    isSystemDefault: true,
    updatedAt: SEED_TIMESTAMP,
    updatedBy: "system",
  },
  {
    eventKey: "INTERVIEW_SCHEDULED",
    labelAr: "جدولة أو تحديث مقابلة",
    labelEn: "Interview Scheduled",
    descriptionAr: "يُرسل عند جدولة مقابلة جديدة أو تعديل موعدها.",
    descriptionEn: "Triggered when an interview is scheduled or updated.",
    category: "interviews",
    priority: "HIGH",
    enabled: true,
    targetRoles: [
      "Office Owner",
      "General Manager",
      "Operations Manager",
      "Supervisor",
      "Customer Service",
    ],
    channels: { desktopPush: true, inApp: true, email: false, whatsapp: false },
    sound: true,
    silent: false,
    tag: "wasit-interviews",
    renotify: false,
    deepLinkSection: "interviews",
    requireInteraction: false,
    actions: DEFAULT_ACTIONS,
    isSystemDefault: true,
    updatedAt: SEED_TIMESTAMP,
    updatedBy: "system",
  },
  {
    eventKey: "PROCEDURE_DELAY",
    labelAr: "تأخر إجراء استقدام",
    labelEn: "Procedure Delay",
    descriptionAr: "يُرسل عند تجاوز مرحلة إجرائية للمدة المتوقعة.",
    descriptionEn: "Triggered when a recruitment procedure exceeds its expected SLA.",
    category: "procedures",
    priority: "URGENT",
    enabled: true,
    targetRoles: [
      "Office Owner",
      "General Manager",
      "Operations Manager",
      "Supervisor",
    ],
    channels: { desktopPush: true, inApp: true, email: false, whatsapp: false },
    sound: true,
    silent: false,
    tag: "wasit-procedure-delay",
    renotify: true,
    deepLinkSection: "procedures",
    requireInteraction: true,
    actions: DEFAULT_ACTIONS,
    isSystemDefault: true,
    updatedAt: SEED_TIMESTAMP,
    updatedBy: "system",
  },
  {
    eventKey: "FINANCE_ALERT",
    labelAr: "تنبيهات مالية وفواتير",
    labelEn: "Finance Alert",
    descriptionAr: "يُرسل عند استحقاق دفعات أو تأخر تحصيل فواتير.",
    descriptionEn: "Triggered for due payments or overdue invoices.",
    category: "finance",
    priority: "HIGH",
    enabled: true,
    targetRoles: ["Office Owner", "General Manager", "Operations Manager"],
    channels: { desktopPush: true, inApp: true, email: false, whatsapp: false },
    sound: true,
    silent: false,
    tag: "wasit-finance",
    renotify: false,
    deepLinkSection: "finance",
    requireInteraction: false,
    actions: DEFAULT_ACTIONS,
    isSystemDefault: true,
    updatedAt: SEED_TIMESTAMP,
    updatedBy: "system",
  },
  {
    eventKey: "SYSTEM_TEST",
    labelAr: "إشعار اختباري لسطح المكتب",
    labelEn: "Desktop Push Test",
    descriptionAr: "قاعدة الإشعارات الاختبارية التي يرسلها المستخدم للتحقق من وصول التنبيهات.",
    descriptionEn: "Test notification sent by a user to verify desktop delivery.",
    category: "system",
    priority: "MEDIUM",
    enabled: true,
    targetRoles: [
      "Office Owner",
      "General Manager",
      "Operations Manager",
      "Supervisor",
      "Candidate Officer",
      "Customer Service",
      "Representative",
    ],
    channels: { desktopPush: true, inApp: true, email: false, whatsapp: false },
    sound: true,
    silent: false,
    tag: "wasit-push-test",
    renotify: true,
    deepLinkSection: "settings",
    requireInteraction: false,
    actions: DEFAULT_ACTIONS,
    isSystemDefault: true,
    updatedAt: SEED_TIMESTAMP,
    updatedBy: "system",
  },
];

export const DEFAULT_SYSTEM_FEATURE_FLAGS: SystemFeatureFlags = {
  desktopPushGlobalEnabled: true,
  authOtpEnabled: true,
  otpChannels: {
    email: true,
    whatsapp: true,
  },
  magicLinkEnabled: true,
  cvStrictExtraction: {
    nullOnMissing: true,
    noHardcodedDefaults: true,
    requireEvidence: true,
    originalLanguageMarkdown: true,
  },
  updatedAt: SEED_TIMESTAMP,
  updatedBy: "system",
};

// In-memory fallback stores when DATABASE_URL is not configured
const memoryRules = new Map<string, OfficeNotificationRule>();
let memoryFeatureFlags: SystemFeatureFlags = structuredClone(DEFAULT_SYSTEM_FEATURE_FLAGS);
let pgTablesReady = false;
let pgSeedDone = false;

function cloneRule(rule: OfficeNotificationRule): OfficeNotificationRule {
  return {
    ...rule,
    targetRoles: [...rule.targetRoles],
    channels: { ...rule.channels },
    actions: rule.actions.map((a) => ({ ...a })),
  };
}

function normalizeEventKey(raw: string): string {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 64);
}

function normalizeSection(raw: unknown): string {
  const allowed = new Set([
    "dashboard",
    "customers",
    "candidates",
    "requests",
    "interviews",
    "procedures",
    "finance",
    "documents",
    "reports",
    "notifications",
    "whatsapp",
    "settings",
    "office",
    "audit",
    "support",
    "trash",
  ]);
  const clean = String(raw || "notifications").trim().toLowerCase();
  return allowed.has(clean) ? clean : "notifications";
}

function normalizeActions(raw: unknown): NotificationRuleAction[] {
  if (!Array.isArray(raw)) return DEFAULT_ACTIONS.map((a) => ({ ...a }));
  const seen = new Set<string>();
  const out: NotificationRuleAction[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const id = (item as { id?: string }).id;
    if (id !== "open" && id !== "dismiss") continue;
    if (seen.has(id)) continue;
    seen.add(id);
    const titleAr = String((item as { titleAr?: string }).titleAr || (id === "open" ? "فتح" : "تجاهل")).trim().slice(0, 24);
    const titleEn = String((item as { titleEn?: string }).titleEn || (id === "open" ? "Open" : "Dismiss")).trim().slice(0, 24);
    out.push({ id, titleAr, titleEn });
  }
  return out;
}

function normalizeRule(raw: Partial<OfficeNotificationRule> & { eventKey: string }): OfficeNotificationRule {
  const eventKey = normalizeEventKey(raw.eventKey);
  const sound = typeof raw.sound === "boolean" ? raw.sound : true;
  const silent = typeof raw.silent === "boolean" ? raw.silent : !sound;
  const priority = (["LOW", "MEDIUM", "HIGH", "URGENT"] as const).includes(
    raw.priority as "LOW" | "MEDIUM" | "HIGH" | "URGENT"
  )
    ? (raw.priority as "LOW" | "MEDIUM" | "HIGH" | "URGENT")
    : "MEDIUM";
  const category: NotificationRuleCategory = VALID_RULE_CATEGORIES.has(
    raw.category as NotificationRuleCategory
  )
    ? (raw.category as NotificationRuleCategory)
    : "system";

  const roles = Array.isArray(raw.targetRoles)
    ? Array.from(
        new Set(
          raw.targetRoles
            .map((r) => String(r || "").trim())
            .filter(Boolean)
            .slice(0, 20)
        )
      )
    : ["Office Owner", "General Manager"];

  return {
    eventKey,
    labelAr: String(raw.labelAr || eventKey).trim().slice(0, 80),
    labelEn: String(raw.labelEn || eventKey).trim().slice(0, 80),
    descriptionAr: String(raw.descriptionAr || "").trim().slice(0, 240),
    descriptionEn: String(raw.descriptionEn || "").trim().slice(0, 240),
    category,
    priority,
    enabled: raw.enabled !== false,
    targetRoles: roles,
    channels: {
      desktopPush: Boolean(raw.channels?.desktopPush ?? true),
      inApp: Boolean(raw.channels?.inApp ?? true),
      email: Boolean(raw.channels?.email ?? false),
      whatsapp: Boolean(raw.channels?.whatsapp ?? false),
    },
    sound: silent ? false : sound,
    silent,
    tag: String(raw.tag || `wasit-${eventKey.toLowerCase().replace(/_/g, "-")}`)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, "-")
      .slice(0, 64),
    renotify: Boolean(raw.renotify ?? false),
    deepLinkSection: normalizeSection(raw.deepLinkSection),
    requireInteraction: Boolean(raw.requireInteraction ?? false),
    actions: normalizeActions(raw.actions),
    isSystemDefault: Boolean(raw.isSystemDefault ?? false),
    updatedAt: typeof raw.updatedAt === "string" && raw.updatedAt ? raw.updatedAt : new Date().toISOString(),
    updatedBy: typeof raw.updatedBy === "string" ? raw.updatedBy : null,
  };
}

function normalizeFeatureFlags(raw?: Partial<SystemFeatureFlags> | null): SystemFeatureFlags {
  return {
    desktopPushGlobalEnabled: raw?.desktopPushGlobalEnabled !== false,
    authOtpEnabled: raw?.authOtpEnabled !== false,
    otpChannels: {
      email: raw?.otpChannels?.email !== false,
      whatsapp: raw?.otpChannels?.whatsapp !== false,
    },
    magicLinkEnabled: raw?.magicLinkEnabled !== false,
    // Always enforce strict zero-hallucination CV extraction defaults — never allow hardcoded defaults back
    cvStrictExtraction: {
      nullOnMissing: true,
      noHardcodedDefaults: true,
      requireEvidence: true,
      originalLanguageMarkdown: true,
    },
    updatedAt: typeof raw?.updatedAt === "string" && raw.updatedAt ? raw.updatedAt : new Date().toISOString(),
    updatedBy: typeof raw?.updatedBy === "string" ? raw.updatedBy : null,
  };
}

function ensureMemorySeed(): void {
  if (memoryRules.size === 0) {
    for (const rule of DEFAULT_NOTIFICATION_RULES) {
      memoryRules.set(rule.eventKey, cloneRule(rule));
    }
  }
}

async function ensurePostgresConfigTables(): Promise<void> {
  if (!isPostgresConfigured()) return;
  const pool = getPostgresPool();
  if (!pgTablesReady) {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS office_notification_rules (
        id TEXT PRIMARY KEY,
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS system_settings (
        id TEXT PRIMARY KEY,
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    pgTablesReady = true;
  }
  if (!pgSeedDone) {
    for (const rule of DEFAULT_NOTIFICATION_RULES) {
      await pool.query(
        `INSERT INTO office_notification_rules (id, data, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (id) DO NOTHING`,
        [rule.eventKey, JSON.stringify(rule)]
      );
    }
    await pool.query(
      `INSERT INTO system_settings (id, data, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (id) DO NOTHING`,
      [FEATURE_FLAGS_SETTING_ID, JSON.stringify(DEFAULT_SYSTEM_FEATURE_FLAGS)]
    );
    pgSeedDone = true;
  }
}

export function resetNotificationConfigMemoryCacheForTest(): void {
  memoryRules.clear();
  memoryFeatureFlags = structuredClone(DEFAULT_SYSTEM_FEATURE_FLAGS);
  pgTablesReady = false;
  pgSeedDone = false;
}

export async function listNotificationRules(): Promise<OfficeNotificationRule[]> {
  if (!isPostgresConfigured()) {
    ensureMemorySeed();
    return Array.from(memoryRules.values())
      .map(cloneRule)
      .sort((a, b) => Number(b.isSystemDefault) - Number(a.isSystemDefault) || a.eventKey.localeCompare(b.eventKey));
  }

  await ensurePostgresConfigTables();
  const pool = getPostgresPool();
  const res = await pool.query<{ data: OfficeNotificationRule }>(
    `SELECT data FROM office_notification_rules ORDER BY id ASC`
  );
  const rules = res.rows
    .map((r) => (r.data && r.data.eventKey ? normalizeRule(r.data) : null))
    .filter((r): r is OfficeNotificationRule => Boolean(r));

  // Ensure any newly introduced default rules appear without overwriting existing ones
  const existingKeys = new Set(rules.map((r) => r.eventKey));
  for (const def of DEFAULT_NOTIFICATION_RULES) {
    if (!existingKeys.has(def.eventKey)) {
      await pool.query(
        `INSERT INTO office_notification_rules (id, data, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (id) DO NOTHING`,
        [def.eventKey, JSON.stringify(def)]
      );
      rules.push(cloneRule(def));
    }
  }

  return rules.sort(
    (a, b) => Number(b.isSystemDefault) - Number(a.isSystemDefault) || a.eventKey.localeCompare(b.eventKey)
  );
}

export async function getNotificationRule(eventKey: string): Promise<OfficeNotificationRule | null> {
  const key = normalizeEventKey(eventKey);
  if (!key) return null;

  if (!isPostgresConfigured()) {
    ensureMemorySeed();
    const found = memoryRules.get(key);
    return found ? cloneRule(found) : null;
  }

  await ensurePostgresConfigTables();
  const pool = getPostgresPool();
  const res = await pool.query<{ data: OfficeNotificationRule }>(
    `SELECT data FROM office_notification_rules WHERE id = $1 LIMIT 1`,
    [key]
  );
  if (res.rows[0]?.data?.eventKey) {
    return normalizeRule(res.rows[0].data);
  }
  const def = DEFAULT_NOTIFICATION_RULES.find((r) => r.eventKey === key);
  return def ? cloneRule(def) : null;
}

export async function upsertNotificationRule(
  eventKey: string,
  patch: Partial<OfficeNotificationRule>,
  actor: string
): Promise<OfficeNotificationRule> {
  const key = normalizeEventKey(eventKey);
  if (!key) {
    throw new Error("Invalid notification event key.");
  }

  const existing = await getNotificationRule(key);
  const now = new Date().toISOString();
  const merged = normalizeRule({
    ...(existing || {}),
    ...patch,
    eventKey: key,
    channels: {
      desktopPush: patch.channels?.desktopPush ?? existing?.channels.desktopPush ?? true,
      inApp: patch.channels?.inApp ?? existing?.channels.inApp ?? true,
      email: patch.channels?.email ?? existing?.channels.email ?? false,
      whatsapp: patch.channels?.whatsapp ?? existing?.channels.whatsapp ?? false,
    },
    isSystemDefault: existing?.isSystemDefault ?? false,
    updatedAt: now,
    updatedBy: actor,
  });

  if (!isPostgresConfigured()) {
    ensureMemorySeed();
    memoryRules.set(key, cloneRule(merged));
    return cloneRule(merged);
  }

  await ensurePostgresConfigTables();
  const pool = getPostgresPool();
  await pool.query(
    `INSERT INTO office_notification_rules (id, data, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
    [key, JSON.stringify(merged)]
  );
  return cloneRule(merged);
}

export async function createNotificationRule(
  input: Partial<OfficeNotificationRule> & { eventKey: string },
  actor: string
): Promise<OfficeNotificationRule> {
  const key = normalizeEventKey(input.eventKey);
  if (!key || key.length < 3) {
    throw new Error("معرف الحدث يجب أن يكون 3 أحرف إنجليزية على الأقل.");
  }
  const existing = await getNotificationRule(key);
  if (existing) {
    throw new Error("توجد قاعدة إشعار مسجلة بنفس المعرف مسبقاً.");
  }
  return upsertNotificationRule(
    key,
    {
      ...input,
      eventKey: key,
      isSystemDefault: false,
    },
    actor
  );
}

export async function deleteCustomNotificationRule(eventKey: string): Promise<{ deleted: boolean; reason?: string }> {
  const key = normalizeEventKey(eventKey);
  const existing = await getNotificationRule(key);
  if (!existing) return { deleted: false, reason: "NOT_FOUND" };
  if (existing.isSystemDefault) return { deleted: false, reason: "SYSTEM_DEFAULT" };

  if (!isPostgresConfigured()) {
    ensureMemorySeed();
    memoryRules.delete(key);
    return { deleted: true };
  }

  await ensurePostgresConfigTables();
  const pool = getPostgresPool();
  await pool.query(`DELETE FROM office_notification_rules WHERE id = $1`, [key]);
  return { deleted: true };
}

export async function getSystemFeatureFlags(): Promise<SystemFeatureFlags> {
  if (!isPostgresConfigured()) {
    return normalizeFeatureFlags(memoryFeatureFlags);
  }

  await ensurePostgresConfigTables();
  const pool = getPostgresPool();
  const res = await pool.query<{ data: Partial<SystemFeatureFlags> }>(
    `SELECT data FROM system_settings WHERE id = $1 LIMIT 1`,
    [FEATURE_FLAGS_SETTING_ID]
  );
  return normalizeFeatureFlags(res.rows[0]?.data);
}

export async function updateSystemFeatureFlags(
  patch: Partial<SystemFeatureFlags>,
  actor: string
): Promise<SystemFeatureFlags> {
  const current = await getSystemFeatureFlags();
  const next = normalizeFeatureFlags({
    desktopPushGlobalEnabled:
      typeof patch.desktopPushGlobalEnabled === "boolean"
        ? patch.desktopPushGlobalEnabled
        : current.desktopPushGlobalEnabled,
    authOtpEnabled:
      typeof patch.authOtpEnabled === "boolean"
        ? patch.authOtpEnabled
        : current.authOtpEnabled,
    otpChannels: {
      email:
        typeof patch.otpChannels?.email === "boolean"
          ? patch.otpChannels.email
          : current.otpChannels.email,
      whatsapp:
        typeof patch.otpChannels?.whatsapp === "boolean"
          ? patch.otpChannels.whatsapp
          : current.otpChannels.whatsapp,
    },
    magicLinkEnabled:
      typeof patch.magicLinkEnabled === "boolean"
        ? patch.magicLinkEnabled
        : current.magicLinkEnabled,
    // Always locked to strict zero-hallucination defaults
    cvStrictExtraction: {
      nullOnMissing: true,
      noHardcodedDefaults: true,
      requireEvidence: true,
      originalLanguageMarkdown: true,
    },
    updatedAt: new Date().toISOString(),
    updatedBy: actor,
  });

  if (!isPostgresConfigured()) {
    memoryFeatureFlags = structuredClone(next);
    return structuredClone(next);
  }

  await ensurePostgresConfigTables();
  const pool = getPostgresPool();
  await pool.query(
    `INSERT INTO system_settings (id, data, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
    [FEATURE_FLAGS_SETTING_ID, JSON.stringify(next)]
  );
  return structuredClone(next);
}

export function resolveRecipientsForRule(
  rule: OfficeNotificationRule,
  store: DatabaseState,
  opts?: {
    explicitUserIds?: string[];
    excludeUserId?: string | null;
    countryScope?: string | null;
  }
): string[] {
  const targetRoleSet = new Set(rule.targetRoles.map((r) => r.trim().toLowerCase()));
  const explicitSet =
    opts?.explicitUserIds && opts.explicitUserIds.length > 0
      ? new Set(opts.explicitUserIds)
      : null;

  return store.users
    .filter((u) => {
      if (u.status !== "ACTIVE" || u.deletedAt) return false;
      if (opts?.excludeUserId && u.id === opts.excludeUserId) return false;
      if (explicitSet) {
        if (!explicitSet.has(u.id)) return false;
      } else {
        const userRoles = store.roles.filter((r) => u.roleIds.includes(r.id));
        const isOwner = u.id === store.office.ownerId || userRoles.some((r) => r.id === "role-owner");
        const roleMatches =
          (isOwner && targetRoleSet.has("office owner")) ||
          userRoles.some((r) => targetRoleSet.has(r.name.trim().toLowerCase()));
        if (!roleMatches) return false;
      }

      if (
        opts?.countryScope &&
        u.countryScopedAccess &&
        u.delegateCountry &&
        !matchesCountryScope(opts.countryScope, u.delegateCountry)
      ) {
        return false;
      }
      return true;
    })
    .map((u) => u.id);
}
