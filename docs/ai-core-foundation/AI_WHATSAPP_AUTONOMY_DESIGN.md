# Autonomous WhatsApp Foundation Design (`AI_WHATSAPP_AUTONOMY_DESIGN.md`)

## 1. Governed Dispatch Bridge & Injectable Transport
- **Single Dispatch Core:** `sendWhatsAppMessage()` in `server/whatsapp/whatsappManager.ts` now supports an optional `transport` parameter (`"LIVE_BAILEYS"` default, or `"MOCK"` registered via `setWhatsAppTransportForTesting` for isolated automated tests).
- **Pre-Send Policy Gates:**
  1. Account readiness (`account.status === "CONNECTED"` and socket/mock transport ready).
  2. Phone validation & normalization (`normalizeWaPhone`).
  3. Opt-out enforcement (`isPhoneOptedOut(phone)`).
  4. Quiet hours check (`office.settings.quietHoursStart` .. `quietHoursEnd`, unless `bypassQuietHours` for urgent manual send).
  5. Idempotency (`buildSendIdempotencyKey` + `checkDuplicateSend`).
  6. Rate limit (`checkWhatsAppRateLimit`).
- **Honest Delivery State Tracking:**
  - `ACCEPTED`: Provider/Baileys resolved `waMessageId` (does **not** claim handset delivery!).
  - `DELIVERED` / `READ`: Updated only when provider receipt (`messages.update` or `applyWhatsAppDeliveryReceipt`) arrives.
  - `FAILED`: Recorded with `errorMessage` and `retryCount`.
- **Single Authoritative Scheduler:** `wasitLivingSupervisor.ts` (`whatsapp_scheduled_dispatcher`, 15s) is the sole caller of `processScheduledWhatsAppMessages()`, protected by an in-flight mutex (`isProcessingScheduled`). Overlapping call in `watchdogService.ts:331` is removed.

