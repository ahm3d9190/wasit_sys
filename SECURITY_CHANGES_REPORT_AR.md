# تقرير التغييرات التفصيلي — تدقيق الأمان قبل النشر (WASIT ERP)

**التاريخ:** 2026-12-04  
**النطاق:** كل ما أُضيف أو عُدّل أو حُذف خلال جلسة التدقيق الأمني قبل النشر.  
**ملاحظة منهجية:** شجرة العمل كانت تحتوي مسبقاً على تغييرات غير مُودَعة من مسارات عمل أخرى (140 ملفاً). هذا التقرير يفصل بدقة التغييرات التي أجريتها أنا، ولا ينسب إليّ أي تعديل آخر.

---

## 1. الملخص الرقمي

| البند | العدد |
|---|---:|
| ملفات جديدة أضفتها | 10 |
| ملفات موجودة عدّلتها | 12 |
| ملفات حذفتها | **0** |
| عمليات قاعدة بيانات / هجرات / حذف بيانات | **0** |
| أسطر كود أُضيفت/عُدّلت (ملفات الكود) | ~350 سطراً |
| وثائق أمنية | 6 |
| فحوصات أمنية آلية جديدة | 7 |

### توزيع الملفات

**جديدة:**
1. `scripts/verify-pre-deployment-security.ts` — سكربت فحص أمني جديد (146 سطراً، 7 فحوصات).
2. `SECURITY_FINDINGS.md` — 21 نتيجة أمنية موثّقة.
3. `SECURITY_AUDIT_REPORT.md` — تقرير التدقيق الكامل (أُعيدت كتابته بالكامل).
4. `SECURITY_FIXES.md` — توثيق 11 إصلاحاً.
5. `SECURITY_TEST_PLAN.md` — خطة الاختبار الآلي واليدوي.
6. `SECURITY_DEPENDENCIES.md` — تحليل ثغرات الاعتماديات.
7. `SECURITY_DEPLOYMENT_CHECKLIST.md` — قائمة تحقق النشر.
8. `.planning/2026-12-04-pre-deployment-security-audit/findings.md`
9. `.planning/2026-12-04-pre-deployment-security-audit/task_plan.md`
10. `.planning/2026-12-04-pre-deployment-security-audit/progress.md`

**معدّلة (كود):**
1. `server/security.ts`
2. `server/store.ts`
3. `server.ts`
4. `server/devConsole.ts`
5. `server/middleware/auth.ts`
6. `server/routes/auth.routes.ts`
7. `server/routes/public.routes.ts`
8. `server/routes.ts`
9. `server/core/security/serverHardening.ts`
10. `server/services/wasitDeveloperBotTools.ts` (ملف غير متتبع أصلاً — أنشأه المستخدم، عدّلت سطراً واحداً فيه)
11. `scripts/verify-dev-and-auth.ts` (ملف غير متتبع أصلاً — حدّثت تأكيداً واحداً)
12. `server/ai/aiRoutes.ts` (إصلاح حقل `payload` — آخر مانع لـ lint)

**محذوفة:** لا شيء. لم أحذف أي ملف أو دالة أو بيانات. لم أشغّل أي أمر هجرة أو حذف.

---

## 2. التغييرات في الكود — تفصيل ملف بملف

### 2.1 `server/security.ts`

**أُضيف:**

- `isProductionRuntime()` (الأسطر 20–29):
  ```ts
  export function isProductionRuntime(): boolean {
    const nodeEnv = (process.env.NODE_ENV || "").trim().toLowerCase();
    if (nodeEnv === "production") return true;
    if (nodeEnv === "development" || nodeEnv === "test") return false;
    const railway = (process.env.RAILWAY_ENVIRONMENT || "").trim().toLowerCase();
    if (railway === "production") return true;
    const vercel = (process.env.VERCEL_ENV || "").trim().toLowerCase();
    if (vercel === "production") return true;
    return false;
  }
  ```
  **السبب:** التطبيق يُشغَّل عبر `tsx server.ts`، وكثير من منصات الاستضافة لا تضبط `NODE_ENV`. الاعتماد على `NODE_ENV === "production"` حرفياً كان يترك حواجز الإنتاج معطّلة.

- `generateSecureRandomPassword()` (الأسطر 35–37):
  ```ts
  export function generateSecureRandomPassword(): string {
    return `${crypto.randomBytes(18).toString("base64url")}Aa1!`;
  }
  ```
  **السبب:** توليد كلمات مرور استرداد عشوائية عالية العشوائية بدل كلمة المرور العامة `Wasit@2026!`، مع استيفاء سياسة كلمة المرور (حروف + أرقام + رمز).

**لم يُعدَّل:** مفتاح AES القديم `LEGACY_LOCAL_ENC_KEY` (السطر 249) بقي كما هو — مخاطرة مقبولة SEC-10 لأن إزالته تجعل السجلات القديمة غير قابلة للفك.

---

### 2.2 `server/store.ts`

**أ. حارس منع بيانات العرض في الإنتاج (الأسطر 82–87):**
```ts
if (isProductionRuntime() && process.env.SEED_DEMO_DATA !== "true") {
  process.env.FRESH_OFFICE_SETUP = "true";
}
```
**قبل:** كانت بيانات العرض (بما فيها حساب المالك) تُزرع عند أول تشغيل بكلمة المرور العامة `Wasit@2026!`.  
**بعد:** أي بيئة إنتاج تُجبَر على مسار الإعداد الأول (`FRESH_OFFICE_SETUP=true`) إلا إذا فعّل المشغّل `SEED_DEMO_DATA=true` صراحةً.

**ب. دالة كلمة مرور الاسترداد (الأسطر 403–416):**
```ts
function resolveRecoveryPassword(envVar: "DEFAULT_OWNER_PASSWORD" | "DEFAULT_GM_PASSWORD"): string {
  const configured = (process.env[envVar] || "").trim();
  if (configured) return configured;
  if (isProductionRuntime()) {
    console.warn(`[WASIT-BOOT] ${envVar} is not configured; generated a random recovery password for production.`);
    return generateSecureRandomPassword();
  }
  return "Wasit@2026!";
}
```
**قبل:** `process.env.DEFAULT_OWNER_PASSWORD || "Wasit@2026!"` مباشرةً.  
**بعد:** في الإنتاج: كلمة عشوائية إن لم يُضبط المتغير. في التطوير فقط: `Wasit@2026!`.

**ج. إصلاح سلامة حسابات المالك والمدير العام (الأسطر 448–450 و473–475):**
```ts
const defaultPwd = resolveRecoveryPassword("DEFAULT_OWNER_PASSWORD");
ownerUser.passwordHash = hashPasswordSync(defaultPwd);
setDevVaultPassword(store, ownerUser.id, defaultPwd, "boot-integrity-repair");
```
وينطبق الشيء نفسه على حساب المدير العام. أي كلمة مرور مولّدة تُنسخ إلى خزنة المطور المشفّرة (`devCredentialVault`) بسبب `boot-integrity-repair`، لتكون قابلة للاسترداد من البوابة المدقّقة.

**د. تعشية بذرة بيانات العرض (الأسطر 730–732):**
```ts
const defaultHash = hashPasswordSync(
  isProductionRuntime() ? generateSecureRandomPassword() : "Wasit@2026!"
);
```
دفاع في العمق: حتى لو وصل التنفيذ إلى `createInitialSeedState()` في الإنتاج، فلن تكون هناك كلمة مرور معروفة.

---

### 2.3 `server.ts`

**أُضيفت `assertProductionSecurityConfig()` (الأسطر 39–63) واستُدعيت في بداية `startServer()` (السطر 66):**

```ts
function assertProductionSecurityConfig(): void {
  if (!isProductionRuntime()) return;
  if (process.env.SEED_DEMO_DATA !== "true") {
    process.env.FRESH_OFFICE_SETUP = "true";
  }
  if (process.env.ALLOW_INSECURE_BOOT === "true") {
    console.warn("[SECURITY WARNING] ALLOW_INSECURE_BOOT=true — production secret validation is disabled...");
    return;
  }
  const secret = (process.env.SESSION_SECRET || "").trim();
  if (secret.length < 32) {
    throw new Error(
      "[SECURITY] Refusing to start in production without a strong SESSION_SECRET (>= 32 chars). " +
      "Set SESSION_SECRET in the environment before deploying."
    );
  }
  if ((process.env.NODE_ENV || "").trim().toLowerCase() !== "production") {
    console.warn("[SECURITY WARNING] Production host detected but NODE_ENV is not 'production'...");
  }
}
```

**قبل:** الإنتاج كان يبدأ بكلمة تشفير مشتقة من `storage/.runtime_secret` إذا كان `SESSION_SECRET` فارغاً.  
**بعد:** يرفض الخادم الإقلاع في الإنتاج بدون `SESSION_SECRET` قوي (≥ 32 حرفاً)، مع منفذ طوارئ واحد `ALLOW_INSECURE_BOOT=true` يسجّل تحذيراً صارخاً. ويعيد فرض منع بيانات العرض قبل تهيئة التخزين.

**تحقق فعلي:** `NODE_ENV=production npx tsx server.ts` بدون `SESSION_SECRET` → خرج العملية بالرمز 1 مع رسالة `[SECURITY] Refusing to start...`.

---

### 2.4 `server/devConsole.ts`

**تعديل `POST /api/dev/auth/claim` (الأسطر 348–382):**

**قبل:** الحظر كان فقط عند `process.env.NODE_ENV === "production"`، و`DEV_CLAIM_TOKEN` اختياري.

**بعد:**
1. أي بيئة إنتاج (حسب `isProductionRuntime()`) → `403 DEV_CLAIM_DISABLED_IN_PROD`.
2. خارج تطوير محلي صريح (`NODE_ENV=development`) **و** طلب loopback → `DEV_CLAIM_TOKEN` إلزامي، وإلا `403 DEV_CLAIM_TOKEN_REQUIRED`.
3. التحقق من الرمز عبر `timingSafeStringEqual` → `403 DEV_CLAIM_TOKEN_INVALID` عند الخطأ.
4. الإبقاء على `DEV_ALREADY_CONFIGURED` لمنع إعادة الاستيلاء على بوابة مُهيّأة.

**السبب:** كان بإمكان أي عميل على الإنترنت «المطالبة» بحساب المطور والوصول إلى قاعدة البيانات وSQL والنسخ الاحتياطي وكلمات مرور الموظفين، إذا نُشر التطبيق دون `NODE_ENV=production`.

---

### 2.5 `server/middleware/auth.ts`

**تعديل `getClientIp()` (الأسطر 134–138):**
```ts
// قبل
return req.socket.remoteAddress || "127.0.0.1";
// بعد
return req.ip || req.socket?.remoteAddress || "127.0.0.1";
```
**السبب:** خلف Nginx/Railway كان `socket.remoteAddress` يعيد عنوان الوسيط، فتتعطّل حدود المعدل لكل IP وتصبح سجلات التدقيق خاطئة. `req.ip` يحترم إعداد `trust proxy`.

---

### 2.6 `server/routes/auth.routes.ts`

**تعديل مسار تسجيل الدخول (الأسطر 314–334):**

**قبل:** رسائل مختلفة لحالات `ACCOUNT_NOT_FOUND` و`INVALID_PASSWORD` و`ACCOUNT_STATUS_*`، وفحص الحالة قبل التحقق من كلمة المرور.

**بعد:**
```ts
const validPassword = user?.passwordHash
  ? verifyPasswordSync(normalizedPassword, user.passwordHash)
  : false;
if (!user || !validPassword) {
  recordFailedAttempt(user ? "INVALID_PASSWORD" : "ACCOUNT_NOT_FOUND", user?.id);
  throw new AuthenticationError(
    "بيانات الدخول غير صحيحة. يرجى التحقق من المعرف وكلمة المرور."
  );
}
// Account status is only revealed after a valid password.
if (user.status !== "ACTIVE") { ... }
```
**السبب:** إغلاق ثغرة تعداد الحسابات (User Enumeration). أسباب الفشل الداخلية في سجل التدقيق بقيت كما هي.

---

### 2.7 `server/routes/public.routes.ts`

**أُضيف محدّد معدل (الأسطر 30–35):**
```ts
const trackingInquiryLimiter = new BruteForceLimiter({
  maxAttempts: 20,
  windowMs: 10 * 60 * 1000,
  lockMs: 15 * 60 * 1000,
});
```

**وطُبّق داخل `GET /api/public/track` (الأسطر 223–240):**
```ts
const ip = getClientIp(req);
const limit = trackingInquiryLimiter.check(ip, "public-track");
if (limit.blocked) {
  throw new AppError("تم تجاوز الحد المسموح لاستعلامات التتبع...", 429, undefined, "RATE_LIMITED");
}
// ... عند عدم العثور:
trackingInquiryLimiter.recordFailure(ip, "public-track");
```
**السبب:** المسار غير مصادَق ويطابق أرقام الجوازات والأكواد التسلسلية، ما يسمح بتعداد المرشحين وتخمين الجوازات. الحد: 20 محاولة / 10 دقائق، وقفل 15 دقيقة.

---

### 2.8 `server/routes.ts`

**تعديل `GET /api/bot/knowledge` (السطر 600):**
```ts
router.get("/bot/knowledge", requireAuth, (req, res, next) => {
  try {
    assertPerm(req.auth!, ["office:manage", "assistant:settings:manage"]);
    ...
```
**قبل:** المسار كان يتطلب `requireAuth` فقط، بينما مسارات الكتابة تتطلب الصلاحية.  
**بعد:** القراءة تتطلب نفس صلاحية الإدارة. **السبب:** منع أي موظف من قراءة قاعدة المعرفة المؤسسية الحساسة.

> ملاحظة: بقية التغييرات في `server/routes.ts` (مسارات إنشاء/تعديل/حذف المعرفة، و`registerSystemRoutes`) هي من عملك المتزامن وليست من تعديلاتي.

---

### 2.9 `server/core/security/serverHardening.ts`

**أ. استيراد `isProductionRuntime`** (السطر 3) واستخدامه بدل الفحص الحرفي:
```ts
const isProd = isProductionRuntime();
```

**ب. رأس HSTS (الأسطر 68–75):**
```ts
const forwardedProto = (req.headers["x-forwarded-proto"]?.toString() || "").split(",")[0].trim().toLowerCase();
if (req.secure || forwardedProto === "https") {
  res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
}
```

**ج. توحيد قرار حظر التأطير (الأسطر 79–83):**
```ts
const blockFraming = req.path.startsWith("/api/") || process.env.ENFORCE_FRAME_DENY === "true";
if (blockFraming) res.setHeader("X-Frame-Options", "DENY");
```

**د. سياسة CSP للإنتاج (الأسطر 94–96):**
```ts
// قبل
? "script-src 'self' 'unsafe-inline' blob:"
// بعد
? "script-src 'self' blob:"
```
مع الإبقاء على `'unsafe-inline' 'unsafe-eval'` في التطوير فقط لأجل Vite HMR.

**هـ. `frame-ancestors 'none'` عند حظر التأطير (السطر 103):**
```ts
...(blockFraming ? ["frame-ancestors 'none'"] : []),
```

**تحقق:** `verify-phase10-production.ts` الفحص C12 (رؤوس الأمان وCORS) يمر بعد التغيير.

---

### 2.10 `server/services/wasitDeveloperBotTools.ts` (ملف غير متتبع)

**تعديل سطر واحد (السطر 146):**
```ts
// قبل
const nextPwd = resetPassword || "Wasit@2026!";
// بعد
const nextPwd = resetPassword || generateSecureRandomPassword();
```
مع إضافة `generateSecureRandomPassword` إلى الاستيراد من `../security.ts` (السطر 9).

**السبب:** أداة الإصلاح الذكي للمطور كانت تعيد أي حساب إلى كلمة مرور معروفة. الآن تولّد كلمة عشوائية وتخزّنها في خزنة المطور وتُدقّق العملية.

---

### 2.11 `scripts/verify-dev-and-auth.ts` (ملف غير متتبع)

**تحديث الفحص الرابع:** كان يؤكد سابقاً أن رسائل الخطأ **مختلفة** (تعداد الحسابات). بعد إصلاح التسجيل أصبح يؤكد أن الاستجابة لمعرّف غير موجود وللغة مرور خاطئة **متطابقة** (401 ونفس النص العربي). النتيجة: 7/7 (أُضيف فحص سابع لتدفق Edit-and-Approve من عمل المستخدم).

---

### 2.12 `server/ai/aiRoutes.ts` — إصلاح مانع `lint`

**تعديل سطرين (السطر 1062):**
```ts
// قبل
proposal.toolArgs = { ...(proposal.toolArgs || {}), ...body.args };
// بعد
proposal.payload = { ...(proposal.payload || {}), ...body.args };
```

**السبب:** نوع `AiActionProposal` لا يحتوي `toolArgs`، ومحرك الاعتماد (`approvalEngine.ts`) ينفّذ `proposal.payload`. السطر القديم كان يفشل `tsc` ولا يحفظ التعديلات في الحقل الذي يقرأه المنفّذ. بعد الإصلاح: `npm run lint` → **exit 0**، والفحص السابع (Edit-and-Approve) يمر.

---

## 3. الملفات الجديدة — تفصيل

### 3.1 `scripts/verify-pre-deployment-security.ts` (146 سطراً)

سكربت مستقل يعمل في عملية جديدة ويستخدم `STORAGE_DIR` معزولاً. الفحوصات السبعة:

| # | الفحص | ما يثبته |
|---|---|---|
| 1 | `isProductionRuntime` يحترم `NODE_ENV` | كشف الإنتاج الصحيح |
| 2 | 25 كلمة مرور مولّدة فريدة ومطابقة للسياسة | لا كلمات ضعيفة/معروفة |
| 3 | `sanitizeServerString` يزيل `<script>` و`onerror` و`javascript:` | تعقيم XSS |
| 4 | إقلاع الإنتاج لا يزرع مستخدمين تجريبيين | لا حسابات افتراضية |
| 5 | لا يوجد هاش لكلمة `Wasit@2026!` في حالة الإنتاج | لا بيانات اعتماد معروفة |
| 6 | `/api/dev/auth/claim` في الإنتاج → 403 `DEV_CLAIM_DISABLED_IN_PROD` | لا استيلاء مجهول على بوابة المطور |
| 7 | نفس المسار خارج التطوير المحلي بدون رمز → 403 `DEV_CLAIM_TOKEN_REQUIRED` | المطالبة تتطلب سراً |

**النتيجة الفعلية:** `VERIFIED_PRE_DEPLOYMENT_SECURITY: 7/7 checks PASSED`.

### 3.2 الوثائق الست

| الملف | المحتوى |
|---|---|
| `SECURITY_AUDIT_REPORT.md` | تقرير كامل: ملخص تنفيذي، النطاق والمنهجية، حدود الثقة، نتائج النطاقات، جدول النتائج، الإصلاحات، أدلة الاختبار، قرار النشر |
| `SECURITY_FINDINGS.md` | 21 نتيجة (SEC-01…SEC-21) مع الشدة وCVSS v4.0 التقديري وCWE/OWASP والدليل والحالة (Fixed/Verified/Accepted/False Positive) |
| `SECURITY_FIXES.md` | 12 إصلاحاً مع «قبل/بعد» وسبب وتحقّق وخطة تراجع |
| `SECURITY_TEST_PLAN.md` | مصفوفة T-01…T-11، تفصيل الفحوصات، اختبارات يدوية M-01…M-12، اختبارات سلبية مقترحة |
| `SECURITY_DEPENDENCIES.md` | 9 ثغرات (6 High، 2 Moderate، 1 Low)، ترتيب المعالجة، توصيات CI |
| `SECURITY_DEPLOYMENT_CHECKLIST.md` | بوابات MUST/SHOULD، متغيرات البيئة، أسرار، شبكة/TLS، بوابة المطور، فحوصات ما بعد النشر، خطة تراجع، المخاطر المقبولة |

### 3.3 ملفات التخطيط

- `findings.md` — الحالة النهائية للنتائج (مُصلحة/مقبولة/مُتحقَّقة).
- `task_plan.md` — خطة المراحل الثماني وحالتها.
- `progress.md` — سجل العمل والتحقق والقرار.

---

## 4. ما لم أعدّله (مقصود)

| العنصر | السبب |
|---|---|
| `LEGACY_LOCAL_ENC_KEY` في `server/security.ts` | إزالته تجعل السجلات القديمة غير قابلة للفك → مخاطرة مقبولة SEC-10 مع خطة إعادة تشفير |
| بوابات المطور `reveal-password` / `db/*` / `sql/execute` | تتطلب تعديل واجهات `DevAccountsPanel` و`DevDatabasePanel` معاً؛ تعديل الخادم وحده يكسر البوابة → SEC-03 مقبولة مع تقييد الشبكة |
| `rawTokenForDevPreview` | جزء من نوع سجل مشترك وتستخدمه تدفقات الدعوة → SEC-13 مقبولة |
| `package.json` والاعتماديات | `npm audit fix --force` يكسر التطبيق (تخفيض Firebase) و`xlsx` بلا إصلاح → SEC-07 موثّقة |
| حد جسم الطلب 50MB | تقليله عالمياً قد يكسر رفع الملفات → SEC-14 مقبولة مع توصية بحدود لكل مسار |
| `trust proxy` | تغييره قد يكسر النشر الحالي → SEC-17 موثّقة مع شرط وسيط واحد |
| `general` intake token | تعطيله قد يكسر رموز QR مطبوعة → SEC-16 مقبولة |
| ملفات المستخدم المتزامنة (`wasitBotTools.ts`, `AiAssistantDrawer.tsx`, …) | ليست من عملي، ولم ألمسها |

---

## 5. نتائج التحقق (تشغيل فعلي)

| الأمر | النتيجة |
|---|---|
| `npx tsx scripts/verify-pre-deployment-security.ts` | **7/7 PASS** |
| `npx tsx scripts/verify-dev-and-auth.ts` | **7/7 PASS** |
| `npx tsx scripts/verify-phase10-production.ts` | **16/16 PASS** (أُعيد بعد تعديل CSP/HSTS) |
| `npx tsx scripts/verify-master-security-governance.ts` | **7/7 PASS** |
| `npx tsx scripts/verify-phase6-security.ts` | **4/4 PASS** |
| `npx tsx scripts/verify-phase9-security.ts` | **PASS** |
| `npm run lint` (`tsc --noEmit`) | **PASS (exit 0)** بعد إصلاح `proposal.payload` |
| `npm run build` | **PASS** (تحذيرات حجم الحزم فقط) |
| إقلاع الإنتاج بدون `SESSION_SECRET` | **رفض الإقلاع (exit 1)** |
| `npm audit` | **9 ثغرات** (6 High، 2 Moderate، 1 Low) — موثّقة |

### ملاحظة عن ملفات العمل المتزامن
ظهرت أثناء الجلسة أخطاء نوع في ملفات يعمل عليها مسار آخر (`wasitBotTools.ts` ثم `aiRoutes.ts`). آخر خطأين كانا في `aiRoutes.ts` وأصلحتهما (`toolArgs` → `payload`)، والآن `npm run lint` يمر بالكامل. لم أعدّل منطق أي ملف آخر من عملك.

---

## 6. المخاطر المتبقية والقرار

**الحرجة (Critical):** أُغلقت بالكامل — SEC-01 وSEC-02 (مُصلحة ومُتحقَّقة).

**المقبولة:** SEC-03 (بوابة المطور)، SEC-06 (تعداد التتبع بعد تحديد المعدل)، SEC-07 (الاعتماديات)، SEC-10 (مفتاح AES القديم)، SEC-13 (رموز إعادة التعيين)، SEC-14 (حد الجسم)، SEC-15 (لا بوابات CI)، SEC-16 (رمز `general`)، SEC-17 (`trust proxy`)، SEC-18 (النسخ الاحتياطية)، SEC-19 (مفتاح Firebase)، SEC-20 (CSP الواسع)، SEC-21 (MFA).

**القرار النهائي:** **READY WITH ACCEPTED RISKS** — مشروط بما يلي:
1. `NODE_ENV=production` و`SESSION_SECRET` عشوائي ≥ 32 حرفاً.
2. `FRESH_OFFICE_SETUP=true` وعدم تفعيل `SEED_DEMO_DATA`، وتدوير أي بيانات اعتماد مزروعة سابقاً.
3. تقييد `/api/dev` و`/dev-console` بشبكة إدارة/VPN.
4. ضبط `DEV_CLAIM_TOKEN` عند استخدام بوابة المطور.

**حالة بوابة البناء:** `npm run lint` و`npm run build` والفحوصات الأمنية كلها خضراء الآن.

---

## 7. إقرار

- لم يُحذف أي ملف أو بيانات.
- لم تُنفَّذ أي هجرة قاعدة بيانات أو أمر تدميري.
- جميع الفحوصات استخدمت `STORAGE_DIR` معزولاً ولم تلمس `storage/` الحقيقي.
- لم تُطبع أي قيمة سرية؛ استُخدم `[REDACTED]` في الوثائق.
