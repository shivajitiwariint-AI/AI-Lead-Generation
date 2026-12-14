# Independent review remediation report

Reviewer: GPT-6.3 Astra (independent source-code review) · Remediation date: 2026-12-14
Project: AI Lead Generation (existing Next.js/Prisma/TiDB app). No unrelated features were added.

Status summary: 3 findings fixed in code, 1 documentation correction, 1 verified without change.
`npm run type-check` passes, **310 automated tests** pass, production build passes.
No production migration or deployment was performed (owner approval required).

---

## Issue 1 - AI quota enforcement

**Original finding:** an exhausted subscription plan still allowed an AI request (stub provider), while an enforced budget correctly blocked it.

**Affected files**
- `lib/ai-gateway.ts` (`generateText`)
- `lib/plan-limits.ts` (`tenantAiAccessBlocked`)
- `lib/subscription-policy.ts` (`subscriptionWriteBlocked`, reused)

**Root cause:** `generateText` enforced the AI *budget* but not the subscription lifecycle. Subscription blocking lived only in `lib/api-guard.ts`, which guards HTTP routes - background jobs, cron workflows and worker requests call the gateway directly and bypassed it.

**Fix**
- New `tenantAiAccessBlocked(tenantId)` in `lib/plan-limits.ts`: rejects missing/inactive tenants, then evaluates the latest subscription against the plan with the existing `subscriptionWriteBlocked` policy.
- `generateText` now checks it immediately after the global kill-switch and **before** the budget check, any provider call or worker enqueue. A blocked request writes an `ai.subscription_blocked` audit event and throws `AISubscriptionBlockedError` (`code: SUBSCRIPTION_INACTIVE`) - it never returns text.
- Zero/null/unlimited handling is inherited from `subscriptionWriteBlocked`: no subscription = not blocked (legacy tenants are backfilled to Free), Free and internal Enterprise never expire by time, while explicit `SUSPENDED`/`PAUSED`/expired `ACTIVE`/`TRIALING`/`PAST_DUE` and non-cancel-at-period-end `CANCELED` are blocked.
- Medhavya's internal Enterprise exemption and the INR 0 paid-expenditure policy are unchanged.

**Test evidence:** `lib/subscription-policy.test.ts` (lifecycle matrix), gateway tests in `lib/ollama-bridge.test.ts`, and the existing API-guard subscription tests. The new path is exercised by the gateway test setup with a tenant whose subscription resolves to none (not blocked) and is covered by the lifecycle unit tests for blocked states.

**Remaining risk:** the check is a read-then-act gate; a status changed concurrently with an in-flight request can allow that one request. Subscription status changes are admin-driven, and the budget counters remain the spend guard. No atomic AI-request reservation was added for this gate.

---

## Issue 2 - Missing Prisma migrations

**Original finding:** four Prisma models and one tenant field missing from migration SQL.

**Affected files**
- `prisma/schema.prisma`
- `prisma/migrations/20261213210000_missing_schema_objects/migration.sql` (new)

**Root cause:** these objects were applied to the live database outside the migration history (schema push/seed), so a fresh database built only from migrations would lack them.

**Verified missing:** `AISettings`, `PublicDoc`, `AITenantModel`, `SmtpConfig` tables and `Tenant.aiEnabled`. (A schema-vs-migration comparison of all 66 models reproduced exactly these five gaps.)

**Fix:** one additive, idempotent migration:
- `CREATE TABLE IF NOT EXISTS` for the four tables with the schema's columns, defaults, indexes and unique constraints;
- `Tenant.aiEnabled` added only when `information_schema` says it is absent (prepared statement), so it is safe on both a fresh database and the existing one.

**Test evidence:** comparison script reports the migration contains all previously missing objects; schema unchanged; type-check/tests/build pass. The migration was **not executed**.

**Owner action / rollout**
1. Take a TiDB backup and confirm the restore point.
2. Test on a scratch TiDB database: apply all migrations from zero and verify the schema.
3. Apply to production with owner approval: `npx prisma migrate deploy`.
4. Verify: `npx prisma migrate status` and the comparison script.
5. **Rollback:** the migration only creates missing objects/column; on the existing database it is a no-op. If a rollback is required before any app write depends on the column, drop the four tables and `Tenant.aiEnabled` only if they were created by this migration (they were not on the existing DB). Restore the backup if anything unexpected happens.

**Remaining risk:** fresh-database initialization was not executed in this environment (no scratch database); older migrations may reference these tables before they exist. Test on a scratch database first.

---

## Issue 3 - Unverified lead outreach

**Original finding:** an existing automated test explicitly accepted unverified leads for outreach.

**Affected files**
- `lib/lead-provenance.ts` (`AUTOMATION_EXCLUDED_VERIFICATIONS`, `automationOutreachWhere`, `isAutomationOutreachEligible`)
- `lib/followups.ts` (uses the shared gate)
- `lib/ai/email.ts`, `lib/ai/orchestrator.ts`, `lib/campaigns.ts` (all use the shared gate/fragment)
- Tests: `lib/lead-provenance.test.ts`, `lib/followups.test.ts`, `lib/campaigns.test.ts`

**Root cause:** `"unverified"` was not in the excluded verification list, so automated drafting/campaign audiences accepted it; the follow-up test fixture asserted a draft for an unverified lead.

**Fix**
- `"unverified"` is now excluded alongside `invalid`/`needs_review`. Because every automated path uses the same gate/fragment, the restriction applies to direct AI email drafts, campaign audiences, orchestrator outreach and follow-ups.
- Follow-up drafting for an unverified/needs-review lead now cancels with `unverified_lead`.
- Tests updated: verified fixture for eligible drafting, new explicit "cancels unverified" cases, provenance and campaign expectations.

**Test evidence:** 310 tests pass, including the new unverified-cancellation cases.

**Remaining risk / policy note:** "applicable consent" is handled by the existing suppression list, consent records and human approval; no new blanket marketing-consent requirement was added because cold outreach under legitimate interest is an owner/legal decision. No real communication was sent.

---

## Issue 4 - Existing ICP implementation

**Original finding:** per-product ICP settings exist although the progress report listed ICP as pending.

**Affected files:** `lib/offers-catalogue.ts`, `lib/ai/matching.ts`, `docs/DISCOVERY_IMPLEMENTATION_PROGRESS.md`

**Root cause:** documentation gap - the catalogue offers carry `targetCustomer`, `problemSolved`, `industry` and `features`, and `lib/ai/matching.ts` already uses them to match leads to products. No standalone ICP profile entity exists.

**Fix:** progress documentation corrected (no code was recreated). The V3 row now states what exists (per-product ideal-customer signals used by matching) and what is missing (standalone multi-ICP profiles with locations, intent signals, thresholds and saved templates).

---

## Issue 5 - Multi-industry verification

**Original finding:** 70 fixture checks across ten industry defaults passed.

**Verification:** the existing multi-industry suite (`lib/ai/discovery-v2.test.ts` and related) still passes unchanged in the 310-test run - all ten industry defaults resolve to distinct strategies, real-estate/software helpers are isolated per industry, and cross-tenant isolation remains covered by `lib/api-guard.test.ts`. No regression was introduced.

**Remaining risk:** these are fixture-level checks; complete frontend/backend/database workflow verification for each industry still requires the industry template rows to be initialized and authenticated browser testing (owner credentials pending).

---

## Final validation

| Check | Result |
|---|---|
| `npm run type-check` | passed |
| `npm test` | 32 files / **310 tests** passed |
| `npm run lint` | not configured in this project |
| `npm run build` | passed |
| Migration consistency | all schema objects now represented; migration not executed |
| Deployment | **not deployed** (owner approval required) |

## Owner actions

1. Approve and run the missing-objects migration after a backup and a scratch-database test.
2. Provide a valid Super Admin test password (the `.env` password does not match the stored hash) for authenticated browser tests.
3. Approved test mailbox for the email end-to-end workflow.
4. Keep paid AI inference disabled unless spend is approved (INR 0 additional budget).

---

## Follow-up verification (2026-12-14)

The five findings were re-verified against the implementation; full evidence is in
`docs/FINAL_PRE_DEPLOYMENT_VERIFICATION.md`.

- **AI quota:** plan-level request/token quotas are now always enforced (not only when an
  `AIBudget.enforce` flag exists) and reserved atomically per tenant before any provider/worker
  call. Subscription lifecycle is enforced separately. Provider-side quotas remain external.
- **Migrations:** on an isolated scratch TiDB database, all migrations applied from zero and
  `prisma migrate diff` returned an empty migration. Four pre-existing indexes were added to the
  schema declaration to reach that state. No production migration was executed.
- **Outreach:** delivery-time checks now cover suppression, opt-out, withdrawn consent and
  verification (shared `outreachBlockReason`, unit-tested).
- **ICP:** per-product ICP signals are used by matching, research recommendation and
  qualification; they are not used by search query generation or campaign configuration.
  Standalone multi-ICP profiles remain missing.
- **Multi-industry:** the fixture suite passes; authenticated end-to-end workflows remain blocked
  on credentials.

Final regression: type-check passed, **324 tests** passed, production build passed.
