# NEXT STEPS — WASIT (وسيط التعاون)

## الخطوة التالية المحددة بدقة
1. **إتمام Phase 1 Gate:**
   - تشغيل `npm run lint` (`tsc --noEmit`) و`npm run build` (`vite build`).
   - تشغيل `graphify update . --force` مع `.graphifyignore` وتسجيل إحصائيات الرسم البياني قبل/بعد التنظيف.
   - إنشاء `regression-test-matrix.md` و`implementation-progress.md` والتحقق من الأساسيات (Auth/RBAC، حساب الضريبة `taxCalculator.ts`، المزامنة، التنقل، PDF).

## الأولويات القادمة (وفق التسلسل الـ13 في `PROJECT_MASTER_PROMPT.md`)
1. **Phase 2 (NEXT):** Backend Modularization & Repository Architecture (`procedures.routes.ts`, `domainHelpers.ts`, `store.ts` repository boundaries).
2. **Phase 3:** Frontend Modularization & Shared Design System (`FinanceView.tsx`, `InterviewsView.tsx`, `CustomersView.tsx`).
3. **Phase 4:** Professional Excel Import/Export & Complete Responsive UI.
4. **Phase 5:** Invoice, Quotation, Finance & Document Visual Consistency.
5. **Phase 6:** Advanced WhatsApp Station & Complete Entity Integration.
6. **Phases 7–13:** Bot DB/Audit/Registry → AI Operational Workflows → Voice → Watchdog → Executive Analytics → Owner Control Center → Full QA & Production Readiness.

