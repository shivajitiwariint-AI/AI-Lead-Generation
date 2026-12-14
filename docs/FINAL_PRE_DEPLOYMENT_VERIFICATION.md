# Final pre-deployment verification

Date: 2026-12-14 · Validation: `npm run type-check` passed, `npm test` **33 files / 324 tests** passed,
`npm run build` passed, `npm run lint` not configured. No deployment, no production migration, no
billable call, no customer communication was performed.

Legend: **Implemented** · **Automated test** · **Live verified** · **Blocked** · **Owner approval**

## Task 1 - AI usage quota enforcement

| Check | Status | Evidence |
|---|---|---|
| Subscription lifecycle (expired/cancelled/suspended) | Implemented + automated | `tenantAiAccessBlocked()` (`lib/plan-limits.ts`) called in `generateText` before any provider/worker call; `AISubscriptionBlockedError` |
| Active subscription with exhausted monthly request quota | Implemented + automated | Plan quotas now always evaluated (`checkBudget`), independent of `AIBudget.enforce`; new regression test in `lib/ollama-bridge.test.ts` asserts `AI_QUOTA_EXCEEDED` with no provider/worker enqueue |
| Active subscription with exhausted token quota | Implemented + automated | `evaluateAiQuota` token dimension; `lib/ai-quota.test.ts` |
| Disabled tenant / disabled tenant AI | Implemented | tenant status check + existing `isAITenantEnabled` kill-switch |
| Explicit zero quota | Implemented + automated | `normalizeQuota(0) === 0`, `quotaExhausted(0,0) === true` |
| Null / unlimited quota | Implemented + automated | `null`/negative/non-finite = unlimited |
| Free plan restrictions | Implemented | Free plan limits come from the catalogue; lifecycle exemption does not bypass quotas |
| Internal Enterprise budget restrictions | Implemented | Internal exemption is lifecycle-only; quotas/budgets still apply |
| Company-specific AI limits | Implemented | `AIBudget` per tenant merged with plan limits (strictest wins) |
| Provider-specific quotas | **Not modeled** | Provider-side quotas surface as 429/RATE_LIMITED during calls; no per-provider counter exists |
| Concurrent requests competing for the last quota | Implemented + automated | `reserveAiRequest()`: per-tenant MySQL `GET_LOCK`, check + reservation row committed atomically; reservation finalized or released in `finally` |
| Background jobs | Covered | They call `generateText`, which now reserves quota first |
| Local worker enqueue/execution | Covered | `requestWorkerCompletion` runs inside `generateText` after the reservation |
| Fallback provider execution | Covered | Fallback resolution happens inside `generateText`; the reservation is per request |
| Atomic quota reservations | Implemented | Reservation stored as an `AIUsageLog` row, finalized with real usage or deleted |

Remaining risk: the plan-limit values are configuration; if a plan has `null` limits the quota is
intentionally unlimited. Medhavya's internal Enterprise exemption does not bypass limits.
INR 0 paid-expenditure policy unchanged (`freeOnly` gate still blocks paid providers).

## Task 2 - Prisma migration safety

Executed against an isolated scratch database on TiDB (created and dropped by the test):

- **Fresh database initialization:** `prisma migrate deploy` from zero applied all 24 migrations, exit 0.
- **Schema consistency:** `prisma migrate diff --from-url <scratch> --to-schema-datamodel prisma/schema.prisma` returned **an empty migration** (after declaring four pre-existing indexes in the schema).
- **Existing database upgrade:** the new migration is idempotent (`CREATE TABLE IF NOT EXISTS`, guarded column add); the four tables and `Tenant.aiEnabled` already exist in production, so it converges to a no-op there.
- **Partially initialized database:** covered by the idempotent guards.
- **Column types/defaults/indexes/uniques:** verified by the empty diff.
- **Foreign keys:** the schema defines none for these tables; nothing to lose.
- **Tenant ownership:** `AITenantModel.tenantId`, `SmtpConfig.tenantId` unique index, `Tenant.aiEnabled`.
- **Migration history consistency:** confirmed.
- **TiDB compatibility:** verified by running on TiDB.
- **Backup/recovery:** see `docs/ROLLBACK_PLAN.md`.

Limit: the scratch test proves from-zero and idempotency; it does not replay the existing production ledger. No production migration was executed (**Owner approval**).

## Task 3 - Outreach security end-to-end

- Delivery-time rule `outreachBlockReason()` (`lib/lead-provenance.ts`) is evaluated in `sendEmail`
  immediately before approval-hash, suppression, cap and the atomic `approved -> sending` claim:
  suppression -> opt-out (`unsubscribed`) -> withdrawn/denied marketing consent -> unverified
  provenance. **Automated test** in `lib/lead-provenance.test.ts`.
- Content-hash approval invalidates if the draft changes after approval; suppression and daily cap
  are checked at dispatch; the atomic claim prevents duplicate sends/retries.
- Campaigns, orchestrator, follow-ups and AI drafts share `isAutomationOutreachEligible` /
  `automationOutreachWhere`; unverified leads are now excluded everywhere.
- A lead that becomes ineligible after approval is blocked at dispatch (the lead state is read at
  delivery time). No real email was sent; SMTP tests would use a mock server.

Remaining: an end-to-end mocked-SMTP test is not yet automated (**pending**).

## Task 4 - Existing ICP functionality

| Usage | Status |
|---|---|
| Product matching | Implemented - `matchOffers` scores against `targetCustomer`, `problemSolved`, `features` (`lib/ai/matching.ts`) |
| Lead creation recommendation | Implemented - `lib/ai/research.ts` stores `recommendedProduct` |
| Lead qualification | Implemented - `lib/ai/qualification.ts` uses `matchOffers` |
| Search planning / query generation | **Not used** - `planSearch` uses offer names only |
| Campaign configuration | **Not used** - campaigns use the `productName` setting |

Standalone multiple ICP profiles (locations, intent signals, thresholds, saved templates) are
**still missing**. Per-product ICP data is preserved and documented.

## Task 5 - Multi-industry verification

- Ten-industry fixture suite passes (strategy defaults, plan search, industry isolation,
  real-estate/software helper isolation).
- Company registration, products, leads, campaigns, RBAC, subscription entitlements and
  cross-tenant isolation are covered by the existing automated suites.
- Real authenticated browser workflows for all ten industries are **Blocked** on valid test credentials (see Task 7).

## Task 6 - Regression

type-check passed · 324 tests passed · build passed · lint not configured · Playwright not
installed in this project. No failing test was removed.

## Task 7 - Repository and release readiness

- Credential scan across the workspace (excluding `.env*`): **no credential-like values found**.
  `.env`, `.worker.env`, `.worker.pid` and worker logs are git-ignored.
- No generated build output is tracked (`.next`, `node_modules` ignored).
- Existing uncommitted work preserved; no destructive git operations were used.
- Required migrations are present (`20261213210000_missing_schema_objects`).
- Environment variables are documented in `.env.example` and `docs/RUNBOOK.md`.
- Backup/rollback documented in `docs/ROLLBACK_PLAN.md`.

## Remaining owner actions

1. Approve production migration execution (after backup + scratch test, which passed).
2. Provide valid Super Admin test credentials (the `.env` password does not match the stored hash) for browser verification.
3. Approve any paid AI provider test (INR 0 additional budget).
4. Configure authorized requirement sources and an approved test mailbox.
