# Community 2

> 25 nodes

## Key Concepts

- **getStore()** (111 connections) — `server/store.ts`
- **recordEntityActivity()** (20 connections) — `server/helpers/domainHelpers.ts`
- **entityLogs.routes.ts** (18 connections) — `server/routes/entityLogs.routes.ts`
- **autoActivityLogger.ts** (15 connections) — `server/middleware/autoActivityLogger.ts`
- **createInitialSeedState()** (12 connections) — `server/store.ts`
- **registerEntityLogRoutes()** (11 connections) — `server/routes/entityLogs.routes.ts`
- **Architecture Overview** (8 connections) — `handoff.md`
- **autoLogSuccessfulMutation()** (7 connections) — `server/middleware/autoActivityLogger.ts`
- **extractEntityFromBodies()** (5 connections) — `server/middleware/autoActivityLogger.ts`
- **createDefaultDevPortalState()** (5 connections) — `server/store.ts`
- **createDefaultDevVaultState()** (5 connections) — `server/store.ts`
- **createDefaultLicenseState()** (5 connections) — `src/core/licensing/licenseEngine.ts`
- **EntityActivityModule** (4 connections) — `src/shared/types.ts`
- **assertCanViewEntityAuditLog()** (4 connections) — `server/routes/entityLogs.routes.ts`
- **recordFinanceAuditAndEntityLog()** (4 connections) — `server/routes/finance.routes.ts`
- **getPermissionCatalog()** (4 connections) — `server/store.ts`
- **rebuildSessionIndex()** (4 connections) — `server/store.ts`
- **ResolvedActivityMeta** (3 connections) — `server/middleware/autoActivityLogger.ts`
- **createDefaultAiSettings()** (3 connections) — `server/store.ts`
- **createDefaultDelegateCountries()** (3 connections) — `server/store.ts`
- **pruneExpiredSessions()** (3 connections) — `server/store.ts`
- **inferLogModule()** (2 connections) — `server/helpers/domainHelpers.ts`
- **inferActionLabelAr()** (2 connections) — `server/middleware/autoActivityLogger.ts`
- **inferModuleFromPath()** (2 connections) — `server/middleware/autoActivityLogger.ts`
- **canViewEntityAuditLog()** (2 connections) — `server/routes/entityLogs.routes.ts`

## Relationships

- [Community 0](Community_0.md) (97 shared connections)
- [Community 39](Community_39.md) (20 shared connections)
- [Community 19](Community_19.md) (14 shared connections)
- [Community 26](Community_26.md) (7 shared connections)
- [Community 24](Community_24.md) (7 shared connections)
- [Community 28](Community_28.md) (6 shared connections)
- [Community 3](Community_3.md) (5 shared connections)
- [Community 100](Community_100.md) (4 shared connections)
- [Community 22](Community_22.md) (3 shared connections)
- [Community 68](Community_68.md) (3 shared connections)
- [Community 12](Community_12.md) (2 shared connections)
- [Community 40](Community_40.md) (2 shared connections)

## Source Files

- `handoff.md`
- `server/helpers/domainHelpers.ts`
- `server/middleware/autoActivityLogger.ts`
- `server/routes/entityLogs.routes.ts`
- `server/routes/finance.routes.ts`
- `server/store.ts`
- `src/core/licensing/licenseEngine.ts`
- `src/shared/types.ts`

## Audit Trail

- EXTRACTED: 207 (95%)
- INFERRED: 10 (5%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*