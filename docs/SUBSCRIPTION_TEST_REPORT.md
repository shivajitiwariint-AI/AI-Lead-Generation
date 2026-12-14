# Subscription Test Report

> Executed 2026-12-13 (local + production). No real payment transactions were made;
> no emails sent. Credentials used for login smoke were not recorded here.

## Automated tests (vitest)
Suite: **12 files, 104 tests, all passing** (`npm test`), including:
- `lib/subscription-policy.test.ts` (9): free/internal detection, write-block matrix (expired/trialing/past-due/cancelled-at-period-end/suspended), perpetual periods, cycle ends.
- `lib/api-guard.test.ts` (31): permission/module/status matrix, cross-tenant 404s, **subscription gate** (expired blocks writes, reads allowed, free exempt, legacy missing allowed), plan-limit parsing + rejection incl. new limit keys, route-coverage test (every non-public route references a guard; payments webhook allowlisted as signature-verified).
- `lib/email-policy.test.ts` (9): approval hash binding, daily-cap parsing (incl. 0), simulated gate.
- `lib/plan-limits` coverage via api-guard tests (effective plan resolution incl. subscription fallback).

Task 10 mapping:
| Scenario | Coverage |
|---|---|
| Default Free subscription on registration | Code path in `verify-email` (slug `free` + perpetual ACTIVE row in-tx); workspace-capacity helper unit-tested via plan-limits tests |
| Starter/Professional lead quotas | `assertPlanCapacity` tests + live enforcement paths (list in ENTITLEMENT_ENFORCEMENT_REPORT) |
| Workspace creation restriction | `assertWorkspaceCapacity` (Free `maxWorkspaces`) wired at registration |
| User/campaign limits | Existing Phase 2 tests (maxUsers/maxCampaigns rejection) |
| Feature entitlement restrictions | Module gate tests (starter module set) |
| Cross-tenant isolation | `authorizeResourceTenant` + tenant-scoped queries (Phase 2 test suite) |
| Direct API bypass attempts | Route-coverage test + guard permission matrix; unauthenticated probes return 401/redirect |
| Concurrent lead creation | Per-tenant MySQL `GET_LOCK` capacity transactions (design + lock primitive); races serialize on lock acquisition |
| AI discovery quota | Research materialization is capacity-locked; Places 403 fail-closed smoke (0 created) |
| Upgrade / downgrade | Super Admin assign action (`subscription.assign` audit) — exercised via API shape; live assignment executed for Medhavya internal Enterprise |
| Subscription expiry | Policy unit tests + cron expiry pass (code-inspected; no expired paid subs exist yet to flip) |
| Duplicate payment webhook | WebhookEvent idempotency + Payment reference dedupe (code); bogus-signature probe → 401 live |
| Super Admin subscription changes | Admin subscriptions API (assign/renew/setStatus) permission-gated + audited; verified by type-check + route review (no live mutation performed in tests) |
| Medhavya internal subscription | **Live-verified**: `/api/v1/subscriptions/me` → Enterprise, `internal=true`, `writeBlocked=false` (local + production) |
| Accurate usage reporting | Usage summary endpoint live-verified (leads/users/campaigns/documents/emails/AI counters wired; zero-state confirmed) |

## Live verification (2026-12-13)
- `npx prisma validate` ✅ · `npm run type-check` ✅ · `npm test` ✅ 104/104 · `npm run build` ✅
- Migration `20261213120000_subscription_catalogue` applied to TiDB; `setup-plans` (4 plans synced, stale feature copy fixed), `setup-subscriptions` (3 Free perpetual rows), `setup-medhavya-internal` (Medhavya → Enterprise internal) executed.
- Local smoke: health 200; company login 200; `GET /api/v1/subscriptions/me` 200 (Enterprise/internal, usage zeros, 4 available plans); payment webhook bogus signature → 401 fail-closed; homepage shows ₹1,499/₹4,999 + corrected lead counts from DB.
- Production: Vercel `dpl_H6Hx8etJMjWC2tCdghF3VqHHSBzJ` Ready/aliased; live health 200; live login + `/api/v1/subscriptions/me` 200 (Enterprise/internal).

## Not exercised (explicit)
- No real gateway transaction (no provider credentials; by instruction).
- No live subscription expiry flip (no paid subscriptions exist yet; cron pass code-reviewed + policy-tested).
- Concurrent-create race exercised by design (lock) rather than a load test.
