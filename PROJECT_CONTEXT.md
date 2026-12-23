# PROJECT CONTEXT — WASIT (وسيط التعاون)

- **المكدس التقني:** React 19 + TypeScript 7 + Vite 8 + Tailwind CSS v4 (`src/`)، Express 4 + `tsx` (`server.ts`, `server/`)، Baileys (`@whiskeysockets/baileys`), Gemini (`@google/genai`), Excel (`exceljs`, `xlsx`), PDF (`jspdf`, `pdfjs-dist`, `unpdf`), Playwright (`playwright-core`).
- **الأدوار السبعة (RBAC):** `Office Owner`, `General Manager`, `Operations Manager`, `Supervisor`, `Representative`, `Candidate Officer`, `Customer Service`.
- **قواعد عدم التراجع (`Zero-Regression`):**
  - الحفاظ على أرقام `0-9` الإنجليزية (`latinDigits.ts`) في كل الواجهات والمدخلات وPDF.
  - الحفاظ على هوية وسيط (`bg-teal-700` / `#0f2933`) بدون أزرار سوداء معزولة.
  - الحفاظ على `SmartCombobox`, `EntityJumpLink`, `scrollAndFocusTarget`, `GlobalTooltipLayer`, `PageHeader` (المحصّن ضد الانضغاط), `SmartTaxLineItemsBuilder`, `calculateFinanceTaxSummary`, `isProfessionMatch`, `musanedAutoCheck`, `syncBus`, `useAutoSync`.
- **أوامر التحقق القياسية:**
  - `npm run lint` (`tsc --noEmit`)
  - `npm run build` (`vite build`)
  - `graphify update .`

