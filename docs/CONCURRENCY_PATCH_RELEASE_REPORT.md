# Concurrency patch release report

Date: 2026-12-14 · Scope: TiDB concurrency fixes only (AI quota reservation + subscription capacity lock).
No unrelated features were added and no billable discovery search was executed.

## Root cause

The AI quota reservation and the plan-capacity lock used MySQL `GET_LOCK` inside Prisma
interactive transactions. On TiDB this does **not** provide mutual exclusion: two different
connections both acquired the same named lock inside overlapping transactions (verified with
`CONNECTION_ID()`: 1931478404 and 1931478406 both returned `acquired = 1`), while `GET_LOCK`
worked correctly for plain non-transaction queries. Capacity/quota checks therefore ran against
stale snapshots and concurrent requests could exceed the last remaining quota.

A second, independent cause was found by the integration tests: under TiDB's REPEATABLE READ,
plain `count()`/`findMany()` reads inside a transaction use the transaction snapshot. Even with a
correct mutual-exclusion lock, waiting transactions saw pre-commit counts and all passed.

## Previous and corrected implementation

| Area | Previous | Corrected |
|---|---|---|
| AI reservation lock (`lib/ai-gateway.ts`) | `GET_LOCK`/`RELEASE_LOCK` inside `$transaction` | `SELECT id FROM Tenant WHERE id = ? FOR UPDATE` (verified row lock) |
| Usage read for quota | plain `aIUsageLog.findMany` / `aICostLog.findMany` | locking reads (`... FOR UPDATE`) passed into `checkBudget`, so quota math uses current committed data |
| Quota projection | `used >= limit` only | reserves prompt estimate + requested output tokens; rejects when `used + requested > limit` |
| Capacity lock (`lib/plan-limits.ts`) | `GET_LOCK` inside `$transaction` | tenant row `FOR UPDATE` |
| Capacity count | plain `lead.count()` etc. | locking reads (`SELECT id ... FOR UPDATE`) per limit key |
| Transient failures | none | bounded retry (`lib/db-retry.ts`, max 3) for deadlock/lock-wait/write-conflict errors only |
| Failed request reservation | always deleted | deleted only when no provider was attempted; if a provider was attempted the request stays counted with known prompt tokens (`provider_failed:` id) |
| Orphan reservations | none | daily cron deletes `reservation:` rows older than 6 hours |
| Plan quotas | only checked when no `AIBudget` row existed and only if `enforce` | always evaluated; `AIBudget.enforce` only governs the ad-hoc budget |

No `GET_LOCK`/`RELEASE_LOCK` remains in application code (only explanatory comments and a
temporary diagnostic script outside the app).

## Actual concurrent integration test results

Environment: isolated scratch TiDB database created from the full migration history, seeded with
fictional tenants and plans, exercising the real `reserveAiRequest` and `withTenantCapacityLock`
functions. No paid provider was called. Run with
`npx vitest run --config vitest.integration.config.ts` (`lib/concurrency.integration.ts`).

| Scenario | Result |
|---|---|
| 1 remaining AI request, 10 concurrent reservations | **exactly 1** fulfilled, 9 rejected with `AI_QUOTA_EXCEEDED` |
| Token quota 100, 10 concurrent reservations of prompt+30 tokens | reserved total **<= 100**; every rejection is an honest quota error |
| One remaining lead slot, 10 concurrent capacity-locked creations | **exactly 1** lead created |
| Locked transaction that throws | lock released; the next request succeeds |
| Two tenants with the same plan | exhausted tenant A does not block tenant B |

Final run: **5/5 passed** (~100 s). The scratch database is dropped afterwards.

## Modified source files (this patch)

`lib/ai-gateway.ts`, `lib/plan-limits.ts`, `lib/ai-quota.ts`, `lib/db-retry.ts`,
`lib/concurrency.integration.ts`, `vitest.integration.config.ts`,
`app/api/cron/dispatch-due-jobs/route.ts` (orphan cleanup), plus tests
`lib/ai-quota.test.ts`, `lib/db-retry.test.ts`, `lib/api-guard.test.ts`,
`lib/ollama-bridge.test.ts`.

## Git commit and release tag

- Commit: `1e2a703b3b4e16c70c207977fc9e822338f9bfa6` ("feat: advanced discovery engine, Ollama
  worker bridge, AI quota enforcement and CRM hardening")
- Tag: `release-2026-12-14`
- Not pushed to any remote (separate approval required). The audit ZIP, `tmp/` probes,
  environment files and backups are excluded from the commit.

## Deployment ID

- Deployed: `dpl_HEz3bL7EHZRTBDoPyo9dnSCeNhF2` (production alias
  https://ai-lead-generation-lac.vercel.app)
- Previous production deployment (rollback target): `dpl_2GzqSKJgnwcUnnzffiAtDsspqQJH`
- Database migration: **none required** for this patch.

## Smoke-test results

`/` 200 · `/api/health` 200 · `/api/ready` 200 (`database: ok`, 6 ms) · `/auth/signin` 200 ·
`/dashboard` 307 · `/leads` 307 · `/ai-providers` 307 (auth required).

## Rollback instructions

1. Promote `dpl_2GzqSKJgnwcUnnzffiAtDsspqQJH` back to production (Vercel dashboard or
   `vercel redeploy dpl_2GzqSKJgnwcUnnzffiAtDsspqQJH --target production`).
2. No database rollback is needed: this patch adds no schema changes.
3. Automatic prospect outreach stays disabled throughout.

## Remaining limitations

- Provider-side rate limits/quotas remain external and are surfaced as provider errors.
- A network failure after a transaction commit could (rarely) lead to a retried reservation; the
  retry is bounded (3) and only for transient lock errors.
- Orphan reservation cleanup runs in the daily cron, so a crashed reservation can count against
  quota for up to ~6 hours plus the cron delay.
- Authenticated production verification is still pending owner credentials.
- Standalone ICP profiles and ICP integration into query generation/campaigns remain pending.
