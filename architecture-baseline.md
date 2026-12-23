# Architecture Baseline — WASIT (وسيط التعاون)

## Stack & Entry Points
- **Frontend (`src/`):** React 19 + Tailwind CSS v4 + Vite 8 (`src/main.tsx` -> `src/App.tsx`).
- **Backend (`server/`):** Express 4 TypeScript server (`server.ts` -> `server/routes.ts` -> modular route files in `server/routes/`).
- **Persistence:** `server/store.ts` (`getStore()` / `saveStore()`) with atomic JSON state (`esnad2_state.json`) and binary vault (`storage/secure_vault`), plus WhatsApp Baileys sessions (`storage/whatsapp_sessions/`).
- **Real-Time & Offline Sync:** `src/lib/syncEvents.ts` (shared mutation events/dedup), `src/lib/syncBus.ts` (in-memory + BroadcastChannel), `src/lib/realtimeSync.ts` (SSE `/api/events`), `src/lib/offlineDb.ts` (IndexedDB), `src/lib/syncManager.ts`, `src/hooks/useAutoSync.ts`.
- **AI & Automation:** `server/ai/aiRoutes.ts`, `server/ai/toolsEngine.ts`, `server/services/musanedAutoCheck.ts`.
- **Baseline Build Status (2026-11-30):** `npm run lint` (`tsc --noEmit`) exit `0` | `npm run build` (`vite build`) exit `0` (2057 modules, built in 6.90s).

