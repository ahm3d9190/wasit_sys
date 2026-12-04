# WASIT ERP — وسيط التعاون (ESNAD 2)

نظام تخطيط موارد المؤسسات (ERP) المتكامل لإدارة مكاتب الاستقدام والتوظيف والعمليات الإدارية والمالية، مبني بتقنيات حديثة مع مساعد ذكاء اصطناعي مؤسسي وإدارة متكاملة للوثائق والواتساب.

---

## المزايا الرئيسية (Key Features)

- **إدارة دورة الاستقدام الكاملة:** المرشحون، العملاء، الطلبات، المقابلات، المطابقة الذكية (`isProfessionMatch` / `musanedAutoCheck`)، والإجراءات الحكومية.
- **الإدارة المالية والضريبية:** فواتير، سندات قبض وصرف، حساب ضريبي ذكي (`SmartTaxLineItemsBuilder` / `calculateFinanceTaxSummary`)، وتقارير مالية.
- **نظام صلاحيات دقيق (7 RBAC Roles):**
  - `Office Owner` (مالك المكتب)
  - `General Manager` (المدير العام)
  - `Operations Manager` (مدير العمليات)
  - `Supervisor` (المشرف)
  - `Representative` (المندوب)
  - `Candidate Officer` (مسؤول المرشحين)
  - `Customer Service` (خدمة العملاء)
- **الذكاء الاصطناعي المؤسسي (WASIT AI & Living Supervisor):** مساعد ذكي متعدد النماذج (`@google/genai`) مع حوكمة الصلاحيات، قاعدة معرفة مؤسسية، ومراقبة ذاتية.
- **إدارة الوثائق والملفات:** استيراد وتصدير Excel (`exceljs` / `xlsx`)، معالجة وتوليد PDF (`jspdf`, `pdfjs-dist`, `unpdf`) مع دعم كامل للأرقام الإنجليزية `0-9` والخطوط العربية.
- **أتمتة الواتساب:** ربط وإدارة حسابات واتساب عبر `@whiskeysockets/baileys` (يعمل في بيئة الخادم المستمر مثل Railway/VPS).
- **أمان مؤسسي وبوابة مطور معزولة (`/dev-console`):** تشفير الحقول الحساسة `AES-256-GCM`، حماية من هجمات القوة الغاشمة، وتدقيق جنائي (`Audit Log`).

---

## المكدس التقني (Tech Stack)

- **الواجهة الأمامية (Frontend):** React 19, TypeScript 7, Vite 8, Tailwind CSS v4, Motion, Lucide React
- **الواجهة الخلفية (Backend):** Node.js, Express 4, TypeScript (`tsx`), Zod
- **قاعدة البيانات والتخزين:** PostgreSQL (`pg`) مع نظام Fallback محلي (`JSON + WAL`) للتطوير المحلي
- **الذكاء الاصطناعي والمستندات:** `@google/genai`, `exceljs`, `xlsx`, `jspdf`, `pdfjs-dist`, `unpdf`, `mammoth`
- **الاستضافة المدعومة:** Vercel (Serverless + Static CDN) أو Railway / Node.js Server

---

## البدء السريع محلياً (Local Development)

### 1. المتطلبات الأساسية
- Node.js `>= 20`
- npm `>= 10`
- قاعدة بيانات PostgreSQL (اختياري محلياً — يستخدم النظام مخزن JSON + WAL تلقائياً إذا لم يُضبط `DATABASE_URL`)

### 2. التثبيت والإعداد
```bash
git clone https://github.com/ahm3d9190/wasit_sys.git
cd wasit_sys
npm install
cp .env.example .env.local
```

قم بتعديل `.env.local` وإضافة المفاتيح المطلوبة (مثل `GEMINI_API_KEY` و `SESSION_SECRET`).

### 3. تشغيل بيئة التطوير
```bash
npm run dev
```
سيعمل الخادم الموحد (Express API + Vite Middleware) على `http://localhost:3000`.

### 4. أوامر التحقق والبناء
```bash
# فحص الأنواع (TypeScript)
npm run lint

# بناء الواجهة الأمامية للإنتاج (dist/)
npm run build

# تشغيل خادم الإنتاج محلياً
npm start
```

---

## النشر على Vercel (Vercel Deployment)

تم تجهيز المشروع للعمل مباشرة على **Vercel** عبر:
- [`vercel.json`](vercel.json): توجيه `/api/*` إلى الدالة السحابية وبقية المسارات إلى تطبيق React SPA.
- [`api/index.ts`](api/index.ts): نقطة دخول Vercel Serverless Function التي تستدعي [`server/app.ts`](server/app.ts).
- [`vite.config.ts`](vite.config.ts): نسخ أصول `src/assets` وملفات `pdfjs-dist` (`cmaps` و `standard_fonts`) تلقائياً إلى `dist/`.

> **ملاحظة مهمة للإنتاج على Vercel:**
> يجب إضافة متغيرات البيئة التالية في إعدادات المشروع على Vercel (`Project Settings -> Environment Variables`):
> - `DATABASE_URL`: رابط اتصال PostgreSQL (مثل Neon أو Supabase أو Railway Postgres) لضمان حفظ البيانات بشكل دائم.
> - `SESSION_SECRET`: مفتاح عشوائي قوي بطول لا يقل عن 32 حرفاً (إلزامي في الإنتاج).
> - `NODE_ENV=production`
> - `GEMINI_API_KEY`: مفتاح Gemini API لتفعيل ميزات الذكاء الاصطناعي.

راجع الدليل التفصيلي في [`docs/DEPLOYMENT_VERCEL.md`](docs/DEPLOYMENT_VERCEL.md).

---

## هيكل المشروع (Project Structure)

```text
├── api/
│   └── index.ts                 # Vercel Serverless API entrypoint
├── docs/
│   ├── ARCHITECTURE.md          # معمارية النظام التفصيلية
│   └── DEPLOYMENT_VERCEL.md     # دليل النشر على Vercel
├── public/                      # الملفات العامة الثابتة
├── scripts/                     # سكربتات التحقق والتهيئة
├── server/
│   ├── app.ts                   # تهيئة Express App المشتركة (Vercel & Node)
│   ├── ai/                      # مسارات الذكاء الاصطناعي وسياسات RBAC
│   ├── core/security/           # ترويسات الأمان و CORS وحماية الخادم
│   ├── db/                      # PostgreSQL Pool, Migrations, Health
│   ├── routes/                  # مسارات API المقسمة حسب الوحدات
│   ├── services/                # خدمات الأعمال، الذكاء المركزي، والمراقبة
│   ├── whatsapp/                # مدير جلسات واتساب (Baileys)
│   ├── routes.ts                # الموجه الرئيسي لـ /api
│   ├── security.ts              # التشفير وكشف بيئة الإنتاج
│   └── store.ts                 # إدارة الحالة والمخزن المحلي/السحابي
├── src/
│   ├── components/              # مكونات الواجهة (UI, AI, Settings, Candidates)
│   ├── core/                    # محرك التراخيص والسياسات الأساسية
│   ├── dev-console/             # بوابة المطور المعزولة
│   ├── shared/                  # الأنواع المشتركة ومحركات Excel/Sanitization
│   └── views/                   # شاشات النظام الرئيسية
├── server.ts                    # نقطة تشغيل الخادم المستقل (Local / Railway)
├── vercel.json                  # إعدادات النشر والتوجيه على Vercel
├── PRD.md                       # وثيقة متطلبات المنتج (Product Requirements)
└── PRODUCTION_DEPLOYMENT_GUIDE.md
```

---

## التوثيقات الإضافية (Documentation)

- [`PRD.md`](PRD.md) — وثيقة متطلبات المنتج (Product Requirements Document).
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — معمارية النظام وتدفق البيانات.
- [`docs/DEPLOYMENT_VERCEL.md`](docs/DEPLOYMENT_VERCEL.md) — دليل النشر على Vercel.
- [`PRODUCTION_DEPLOYMENT_GUIDE.md`](PRODUCTION_DEPLOYMENT_GUIDE.md) — دليل النشر الإنتاجي الشامل.
- [`SECURITY_AUDIT_REPORT.md`](SECURITY_AUDIT_REPORT.md) و [`SECURITY_DEPLOYMENT_CHECKLIST.md`](SECURITY_DEPLOYMENT_CHECKLIST.md) — تقارير وقوائم التحقق الأمني.
