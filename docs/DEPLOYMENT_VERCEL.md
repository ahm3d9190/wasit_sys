# دليل النشر على Vercel (Vercel Deployment Guide)

يشرح هذا الدليل خطوات نشر نظام **WASIT ERP (ESNAD 2)** على منصة **Vercel** بشكل صحيح وآمن.

---

## 1. الملفات المهيأة للنشر
- [`vercel.json`](../vercel.json): يضبط `framework: "vite"`، وأمر البناء `npm run build`، ومجلد المخرجات `dist`، وإعادة توجيه `/api/(.*)` إلى `api/index.ts`.
- [`api/index.ts`](../api/index.ts): نقطة دخول دالة Vercel السحابية (Serverless Function) بحد زمني `maxDuration: 60` ثانية.
- [`server/app.ts`](../server/app.ts): تهيئة تطبيق Express بدون تشغيل `vite` أو `app.listen()`.
- [`vite.config.ts`](../vite.config.ts): ينسخ تلقائياً `src/assets` وملفات `pdfjs-dist` (`cmaps` و `standard_fonts`) إلى `dist/` لتعمل معاينة PDF بسلاسة من الـ CDN.

---

## 2. متغيرات البيئة المطلوبة في Vercel
من لوحة تحكم Vercel: **Project Settings → Environment Variables**، أضف المتغيرات التالية:

| المتغير | إلزامي؟ | الوصف |
| :--- | :---: | :--- |
| `DATABASE_URL` | **نعم** | رابط اتصال PostgreSQL (مثل Neon أو Supabase أو Railway). بدونها ستفقد البيانات بين عمليات التشغيل السحابية. |
| `SESSION_SECRET` | **نعم** | سلسلة عشوائية قوية لا تقل عن **32 حرفاً** لتشفير الجلسات والحقول الحساسة (`AES-256-GCM`). |
| `NODE_ENV` | **نعم** | اضبطه على `production`. |
| `GEMINI_API_KEY` | اختياري | مفتاح Google Gemini API لتفعيل المساعد الذكي (`WASIT AI`). |
| `TRUST_PROXY` | اختياري | القيمة الافتراضية `1` (متوافقة مع Vercel). |
| `FRESH_OFFICE_SETUP` | اختياري | اضبطه على `true` في أول تشغيل لبيئة عميل جديدة لتشغيل معالج التهيئة الأولية. |
| `DEV_PORTAL_EMAIL` | اختياري | البريد الإلكتروني لبوابة المطور `/dev-console`. |
| `DEV_PORTAL_PASSWORD_HASH` | اختياري | تجزئة كلمة مرور بوابة المطور بصيغة `sha256$<saltHex>$<hashHex>`. |
| `DEV_VAULT_SECRET` | اختياري | مفتاح خزنة المطور المعزولة. |

---

## 3. خطوات النشر
1. ادفع الكود إلى مستودع GitHub (`main`).
2. افتح [Vercel Dashboard](https://vercel.com/new) واختر **Import Git Repository** ثم حدد مستودع `wasit_sys`.
3. تأكد من أن إعدادات البناء مطابقة لما في `vercel.json`:
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
4. أضف متغيرات البيئة المذكورة أعلاه (وخاصة `DATABASE_URL` و `SESSION_SECRET` و `NODE_ENV=production`).
5. اضغط **Deploy**.

---

## 4. ملاحظات بيئة Serverless على Vercel
- **قاعدة البيانات:** نظام الملفات في Vercel Serverless للقراءة فقط باستثناء `/tmp` المؤقت، لذلك **يجب** استخدام `DATABASE_URL` (PostgreSQL) في الإنتاج.
- **واتساب (`@whiskeysockets/baileys`) والمراقب الحي (`wasitLivingSupervisor`):** اتصالات WebSocket الدائمة والمؤقتات الخلفية لا تستمر داخل دوال Serverless القصيرة؛ إذا كنت تعتمد على ربط واتساب المباشر عبر Baileys 24/7، يُنصح بتشغيل الخادم على بيئة مستمرة مثل **Railway** (المهيأة في `railway.json`) أو ربط خدمة واتساب خارجية.
- **التحقق بعد النشر:**
  - افتح رابط التطبيق وتأكد من تحميل الواجهة.
  - افحص `/api/health` أو `/api/system/storage-health` للتأكد من اتصال PostgreSQL.
