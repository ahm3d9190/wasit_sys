# Regression Test Matrix — WASIT (وسيط التعاون)

| Domain | Critical Flow | Verification Method | Status |
|--------|---------------|---------------------|--------|
| Build & Types | `tsc --noEmit` + `vite build` | `npm run lint` & `npm run build` | `PASS` (exit 0) |
| Sync Architecture | No circular dependency `api.ts` <-> `realtimeSync.ts` | `graphify path` check | `VERIFIED` |
| RBAC & Auth | 7-role matrix (`Office Owner`..`Customer Service`), `HTTP 403` guards | Server security + `canAccessSection` | `BASELINE` |
| Finance Engine | `calculateFinanceTaxSummary` 15% VAT + `SmartTaxLineItemsBuilder` | Shared engine + `FinanceView` | `BASELINE` |
| Latin Digits | `0-9` enforced via `src/shared/latinDigits.ts` & `<Input>` | Type-checked + UI audit | `BASELINE` |
| Navigation & Focus | `scrollAndFocusTarget`, `EntityJumpLink`, `PageHeader` anti-crush | `App.tsx` + `FinanceView` + `RequestsView` | `BASELINE` |
| PDF Exports | Official RTL PDF generation via `PrintPreviewModal` & `printDocument.ts` | Build-verified | `BASELINE` |

