# Subscription enforcement report

**13 December 2026 · [Live application audit](LIVE_APPLICATION_AUDIT.md) · [Owner actions](OWNER_ACTION_REQUIRED.md)**

**Medhavya has active internal Enterprise. No purchase or reassignment is needed.** Both admin and company responses agree on the plan. The company response reports `internal=true` and `writeBlocked=false`. Campaign access is independently disabled. **Paid self-service and strict usage enforcement require engineering work before release.**

## Live catalogue and usage

[Public cards](live-audit-2026-12-13/pricing.png) match the [admin catalogue](live-audit-2026-12-13/admin-03.png). All four cards link to sign-up. The following are stored plan values from the [admin observations](live-audit-2026-12-13/admin.json), not experimentally exhausted quotas. A dash means the sampled field was absent. Negative storage values are treated as unlimited.

| Active plan | Monthly | Leads | Active users | Campaigns | Documents | Workspaces |
|---|---:|---:|---:|---:|---:|---:|
| Free | ₹0 | 50 | 2 | 1 | — | 1 |
| Starter | ₹1,499 | 500 | 5 | 3 | — | 3 |
| Professional | ₹4,999 | 1,000 | 25 | 20 | — | — |
| Enterprise | Custom | Unlimited | Unlimited | Unlimited | Unlimited | Unlimited |

- [Admin subscriptions](live-audit-2026-12-13/admin-04.png) listed three companies. Medhavya's tenant and latest subscription had the same plan ID. [Company subscription](live-audit-2026-12-13/med-settings-subscription.png) returned four available plans, zero billing entries, one active user, zero leads, campaigns, documents, emails sent today, AI requests this month and AI tokens this month.
- The eight sampled company limits were null, covering the five table columns plus daily email and monthly AI requests and tokens. The UI calls these unlimited. Email still has an independent fallback cap. No assertion is made about newer local fields.
- [Campaigns](live-audit-2026-12-13/med-campaigns.png) has a disabled [company module switch](live-audit-2026-12-13/admin-17.png). The page returned 200, the API returned 403 MODULE_DISABLED. This verifies one real denial. It does not exercise expiry or quota exhaustion.
- **Shared catalogue contamination.** The public Enterprise list advertises “Internal — Medhavya.” The setup script `scripts/setup-medhavya-internal.js` edits shared Enterprise support, limits and features. Keep internal exemptions on the subscription. Review the intended shared Enterprise terms before an approved, reversible data correction. No live catalogue changes were made.

## Implementation review

| Control | Local implementation | Finding and required proof |
|---|---|---|
| Registration | `app/api/auth/verify-email/route.ts` looks up active Free and creates the tenant and perpetual subscription in a transaction. | No client-paid selection. If Free is absent or inactive, the conditional allows tenant creation without a subscription. Guard this case and test it offline. |
| Workspaces | `assertWorkspaceCapacity` in `lib/plan-limits.ts` counts owner memberships using Free limits for the existing-user verification branch. | No demonstrated path to exercise Starter's three advertised workspaces. Define paid workspace creation and test ownership limits. |
| Lifecycle | `lib/auth-helpers.ts`, `lib/api-guard.ts` and `lib/subscription-policy.ts` resolve membership, company, enabled modules, permissions and subscription state. | Paid expiry and cancellation can block writes while reads remain. Missing subscriptions permit writes. Free/internal return early except suspended or paused. Super Admin has a separate path. Test every status and role against the intended policy. |
| Feature access | `lib/module-access.ts` uses tenant module keys. `lib/billing.ts` changes plan and subscription without synchronizing that list. | Plan feature descriptions alone do not grant modules. Publish an explicit plan-to-module policy with tenant overrides, preserving deliberate restrictions. |
| Storage quotas | Lead create/import/ingest, social form capture, research creation, campaign creation, invites and knowledge documents call capacity checks. | `withTenantCapacityLock` releases the named lock inside the transaction callback, before the outer commit. Validate final-slot races on isolated MySQL. Use transaction-scoped serialization if needed. |
| Effective plan | Auth and usage choose the newest subscription. `getTenantPlanLimits` selects a qualifying future-period row by latest end date, else the tenant plan. | Multiple rows or expired overrides can resolve differently. Unify resolution and test overlapping periods, overrides and reassignment. |
| Quota values | `normalizeLimit` converts non-numbers with `Number(value)`. | An explicit null becomes zero while an omitted value or negative becomes unlimited. Fix null handling and distinguish deliberate zero. The live Enterprise storage fields use negative values. |
| AI spend | `lib/ai-gateway.ts` checks a budget row first and uses plan AI limits only when no row exists. | **Plan-only limits do not block calls** in the tested code. With no row, enforcement defaults off. With a row, plan limits are skipped. A single unenforced budget appeared in the live admin list. Implement effective hard limits and atomic reservations before spend. |
| Daily email | `lib/ai/email.ts` chooses pilot communication target, then plan daily limit, then an environment cap with a default of 10. | The subscription view cannot show the actual cap from the other sources. Show the effective cap and ensure pilot policy cannot weaken plan restrictions. |
| Background work | `lib/ai/orchestrator.ts` checks subscription status. `lib/jobs/worker.ts` dispatches research and email directly after separate tenant checks. | No equivalent subscription recheck found in these direct handlers. Revalidate immediately before queued work. Test jobs queued while active and processed after expiry. |
| Manual payment | Admin payments default to assigning the plan. `subscriptionStatusForPayment` maps pending to trialing and other unpaid outcomes to past due. Updating a payment alone changes the ledger row. | A non-paid entry with assignment selected can grant a usable period. Require distinct, explicit admin grants, reconcile status transitions and test refunds. |
| Online activation | `app/api/webhooks/payments/route.ts` checks signatures and metadata. No checkout creation found. | No binding to a server order with expected amount, currency, cycle, mode and final payment state was found. Event recording precedes activation, with failures swallowed, and activation and ledger updates are separate. Make processing atomic and retry-safe before enabling a gateway. |

## Reproducible local checks

The [isolated fixture output](live-audit-2026-12-13/local-fixtures.json) used the local TypeScript implementations with in-memory fake database methods. No live accounts, database or providers were used.

| Fixture | Observed |
|---|---|
| Raw lead limit null, user limit omitted, document limit −1 | Effective limits 0, null, null respectively |
| One logged request against a one-request plan, no budget row | Within budget false, enforcement false, combined block false |
| Missing subscription | Lifecycle helper allowed writes |
| Internal suspended and internal canceled | Suspended blocked, canceled allowed. Confirm intended policy for explicit cancellation. |

Two local `npm test` runs each passed **169 of 170** tests. `lib/api-guard.test.ts:227` expected the previous effective-limit object and received an additional `dataSourceDaily: null` field. Local files changed during review. Treat this as a checkout regression signal, with no proof of the deployed field. No application or test code was changed by the audit.

**Release gate.** Repeat these fixtures as regression tests, add multi-user and concurrent integration tests with an isolated database, and test provider event replay, payment failure, amount mismatch and failed transactions against fixtures. Require approved sandbox evidence before enabling online payments. No live payment, quota exhaustion, cancellation, plan change, permission change or expiry was attempted.
