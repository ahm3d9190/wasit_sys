# DECISIONS LOG — WASIT (وسيط التعاون)

## 2026-11-30 — استراتيجية كسر التبعية الدائرية (`api.ts` <-> `realtimeSync.ts`)
- **القرار:** استخراج `DataMutationDetail`, `WASIT_DATA_MUTATED_EVENT`, `WASIT_SSE_DATA_EVENT`, `markLocalMutation`, و`isRecentLocalMutation` إلى `src/lib/syncEvents.ts` مع الإبقاء على `getSessionToken` في `src/lib/api.ts` وإعادة تصدير الرموز من `api.ts` و`realtimeSync.ts` لضمان التوافق العكسي الكامل.
- **السبب:** `api.ts` كان يستورد `markLocalMutation` من `realtimeSync.ts` بينما `realtimeSync.ts` يستورد `getSessionToken` من `api.ts`. فصل حالة التتبع المحلية في `syncEvents.ts` يجعل الاعتماد أحادي الاتجاه (`realtimeSync.ts -> api.ts` وكلاهما -> `syncEvents.ts`) دون تغيير أي سلوك وقت التشغيل.

## 2026-11-30 — استبعاد ملفات المهارات والتخطيط من فهرسة Graphify
- **القرار:** إضافة `.graphifyignore` لاستبعاد `.agent/`, `.agents/`, `graphify-out/`, `storage/`, `dist/`, `node_modules/`, والملفات التخطيطية/النسخ الاحتياطية.
- **السبب:** تقليل الضوضاء في الرسم البياني المعرفي والتركيز على كود التطبيق الفعلي في `src/` و`server/`.

