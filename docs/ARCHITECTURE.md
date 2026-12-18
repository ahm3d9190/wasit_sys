# معمارية النظام (System Architecture) — WASIT ERP

## 1. النظرة العامة للمعمارية
يعتمد نظام **WASIT ERP (ESNAD 2)** على معمارية أحادية المستودع (Monorepo-style Full-Stack) تفصل بوضوح بين طبقة العرض (React SPA) وطبقة الخدمات والبيانات (Express API + PostgreSQL/WAL)، مع قابلية التشغيل في وضعين:
1. **وضع الخادم المستمر (Standalone Node Server):** عبر [`server.ts`](../server.ts) (مناسب للتطوير المحلي أو Railway/VPS).
2. **وضع Serverless على Vercel:** عبر [`api/index.ts`](../api/index.ts) الذي يغلف [`server/app.ts`](../server/app.ts) بينما تُخدم الواجهة الأمامية من CDN عبر [`dist/`](../vercel.json).

---

## 2. طبقات النظام (System Layers)

### 2.1 الواجهة الأمامية (`src/`)
- **الإطار:** React 19 + TypeScript 7 + Vite 8 + Tailwind CSS v4.
- **التقسيم:**
  - `src/views/`: الشاشات الرئيسية (لوحة التحكم، المرشحون، العملاء، الطلبات، المقابلات، الإجراءات، المطابقة، المالية، التقارير، الإعدادات، سلة المحذوفات).
  - `src/components/`: مكونات قابلة لإعادة الاستخدام، محرك الذكاء الاصطناعي (`src/components/ai/`)، ومعالج التهيئة الأولية.
  - `src/dev-console/`: واجهة بوابة المطور المعزولة (`/dev-console`).
  - `src/shared/`: الأنواع المشتركة (`types.ts`, `aiTypes.ts`)، محرك Excel (`excelEngine.ts`)، وتنقية المدخلات (`inputSanitizers.ts`).

### 2.2 طبقة التطبيق والـ API (`server/`)
- **`server/app.ts`:** المصنع المركزي لتطبيق Express (`getInitializedApp()`). يقوم بـ:
  - التحقق من إعدادات أمان الإنتاج (`assertProductionSecurityConfig()`).
  - تهيئة مخزن البيانات (`initializeStorageBackend()`).
  - تطبيق ترويسات الأمان (`applyServerSecurityHeaders`) وسياسة `applyStrictCorsPolicy`.
  - تحميل الموجه الرئيسي `/api` من `server/routes.ts`.
- **`server/routes/`:** مسارات معزولة حسب المجال (Auth, Dashboard, Office, Candidates, Customers, Requests, Interviews, Procedures, Finance, Documents, Reports, Notifications, Support, WhatsApp, Excel, System, Public).
- **`server/ai/`:** مسارات الذكاء الاصطناعي (`aiRoutes.ts`)، تنقيح البيانات الحساسة (`securityScrubber.ts`)، وسياسات الصلاحيات (`rbacPolicy.ts`).

### 2.3 طبقة التخزين والموثوقية (`server/db/` & `server/store.ts`)
- **في الإنتاج (`DATABASE_URL` مضبوط):** يكون PostgreSQL هو المخزن المعتمد الوحيد (`POSTGRESQL` backend)، مع تشغيل الترحيلات (`runMigrations()`) عند بدء التشغيل البارد (Cold Start).
- **في التطوير المحلي (بدون `DATABASE_URL`):** يستخدم النظام مخزن JSON محلي محمي بسجل كتابة مسبق (`LOCAL_JSON_WAL`) مع مسار احتياطي تلقائي إلى `os.tmpdir()` في أنظمة الملفات المقروءة فقط.

### 2.4 طبقة الأمان (`server/security.ts` & `server/core/security/`)
- تشفير `AES-256-GCM` للحقول الحساسة باستخدام `SESSION_SECRET`.
- تقييد معدل المحاولات (`BruteForceLimiter`).
- عزل تام لبوابة المطور (`/dev-console`) بمفاتيح مستقلة.

---

## 3. تدفق الطلب على Vercel
```text
Browser Request
   ├── /assets/* , /pdfjs/* , /src/assets/*  ──▶ Vercel Static CDN (dist/)
   ├── /api/*                               ──▶ Vercel Serverless Function (api/index.ts -> server/app.ts -> PostgreSQL)
   └── /* (SPA routes)                      ──▶ Vercel Static CDN (dist/index.html)
```
