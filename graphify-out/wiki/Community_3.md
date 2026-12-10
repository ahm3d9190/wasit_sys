# Community 3

> 36 nodes

## Key Concepts

- **devVaultController.ts** (54 connections) — `server/devVaultController.ts`
- **registerDevVaultRoutes()** (30 connections) — `server/devVaultController.ts`
- **verifyZeroTrustVaultGate()** (11 connections) — `server/devVaultController.ts`
- **totpEngine.ts** (10 connections) — `server/core/security/totpEngine.ts`
- **ensureVaultState()** (7 connections) — `server/devVaultController.ts`
- **getClientIp()** (6 connections) — `server/core/security/serverHardening.ts`
- **appendVaultAudit()** (6 connections) — `server/devVaultController.ts`
- **recordVaultFailureAndMaybeFreeze()** (6 connections) — `server/devVaultController.ts`
- **DevPortalSessionRecord** (5 connections) — `src/shared/types.ts`
- **verifyConstantTimeSecret()** (5 connections) — `server/core/security/serverHardening.ts`
- **verifySaltedSha256()** (5 connections) — `server/core/security/serverHardening.ts`
- **verifyTotpCode()** (5 connections) — `server/core/security/totpEngine.ts`
- **buildVaultStatusResponse()** (5 connections) — `server/devVaultController.ts`
- **sanitizePlainJson()** (5 connections) — `server/devVaultController.ts`
- **verifySecretAgainstEnvOrHash()** (5 connections) — `server/devVaultController.ts`
- **hashSaltedSha256()** (4 connections) — `server/core/security/serverHardening.ts`
- **getFreezeStatus()** (4 connections) — `server/devVaultController.ts`
- **DevVaultSecurityState** (3 connections) — `src/shared/types.ts`
- **GranularResetMode** (3 connections) — `src/shared/types.ts`
- **GranularResetModuleKey** (3 connections) — `src/shared/types.ts`
- **buildTotpOtpAuthUri()** (3 connections) — `server/core/security/totpEngine.ts`
- **generateFormattedVaultKey()** (3 connections) — `server/core/security/totpEngine.ts`
- **generateStrongTemporaryPassword()** (3 connections) — `server/core/security/totpEngine.ts`
- **generateTotpAtCounter()** (3 connections) — `server/core/security/totpEngine.ts`
- **generateTotpBase32Secret()** (3 connections) — `server/core/security/totpEngine.ts`
- *... and 11 more nodes in this community*

## Relationships

- [Community 0](Community_0.md) (44 shared connections)
- [Community 12](Community_12.md) (7 shared connections)
- [Community 2](Community_2.md) (5 shared connections)
- [Community 39](Community_39.md) (4 shared connections)
- [Community 19](Community_19.md) (3 shared connections)
- [Community 42](Community_42.md) (3 shared connections)

## Source Files

- `server/core/security/serverHardening.ts`
- `server/core/security/totpEngine.ts`
- `server/devConsole.ts`
- `server/devVaultController.ts`
- `src/shared/types.ts`

## Audit Trail

- EXTRACTED: 141 (100%)
- INFERRED: 0 (0%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*