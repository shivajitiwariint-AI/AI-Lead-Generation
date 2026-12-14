# Entitlement Enforcement Report

> Where every check lives after the subscription programme (S4). Enforcement order per request:
> authentication → tenant membership → company status → **subscription status (writes/AI)** →
> module entitlement → RBAC permission → resource ownership → usage quota → AI budget.

## Central services
- `lib/api-guard.ts` — `authorizeTenant` (auth/active user/company status/module/permission/AI mode/subscription gate) + `authorizeSuperAdmin`. Subscription gate: automatic for write-type permissions (`:write|:send|:approve|:delete`), explicit `activeSubscription` option otherwise; reads always allowed (retention).
- `lib/plan-limits.ts` — effective-plan resolution (active subscription → tenant plan, with `entitlementsOverride` merge), per-tenant MySQL lock capacity checks, workspace-capacity check at registration.
- `lib/subscription-policy.ts` — lifecycle blocking rules (free/internal exempt from time expiry; SUSPENDED/PAUSED always block).
- AI budget: `checkBudget` in `lib/ai-gateway.ts` (AIBudget rows first; plan `aiTokensMonthly`/`aiRequestsMonthly` baseline when no budget row exists; enforced in `generateText`).
- Email daily cap: `sendEmail` claim under per-tenant lock — pilot communications target → plan `emailDaily` → env cap.

## Path-by-path coverage
| Path | Subscription gate | Quota |
|---|---|---|
| Manual lead create (`POST /leads`) | ✅ write permission | `maxLeads` 🔒 |
| Lead update/delete, assign, control, activities, follow-ups | ✅ writes | — |
| CSV import | ✅ | `maxLeads` per row 🔒 |
| Token ingest (new leads) | ✅ tenant status (token path) | `maxLeads` 🔒 |
| Social signal → lead conversion | ✅ | `maxLeads` 🔒 |
| Meta/LinkedIn lead forms | tenant status via webhook tenant checks | `maxLeads` 🔒 |
| AI research materialization | orchestrator subscription gate | `maxLeads` per lead 🔒 |
| Chatbot lead capture | n/a — no lead creation in chat flow today (verified S1) | — |
| Campaign create/update/delete | ✅ writes | `maxCampaigns` 🔒 (create) |
| Team invite | ✅ | `maxUsers` 🔒 |
| Knowledge documents create | ✅ | `maxDocuments` 🔒 |
| Email generate/approve/send | ✅ writes + dispatch re-checks | daily cap 🔒 (claim) |
| Agent run (manual/cron) | ✅ + orchestrator paused when blocked | pilot targets when enabled |
| Research runs/sources, social discover | ✅ writes + AI mode | rate limits + `maxLeads` downstream |
| Jobs replay/cancel, admin subs/plans/payments | Super Admin only | n/a |
| Company-profile/SMTP/credentials config | writes allowed when expired (account recovery path) | n/a |

🔒 = concurrency-safe (per-tenant advisory lock + count inside transaction).

## Lifecycle behaviour
- **Expired/cancelled/suspended (paid):** writes and AI automation blocked (403 `SUBSCRIPTION_INACTIVE` / orchestrator paused); reads and existing data retained; nothing is deleted.
- **Past due:** allowed until period end (grace), blocked after.
- **Free / internal:** never time-expire; explicit `SUSPENDED`/`PAUSED` still blocks.
- **Cron** marks elapsed paid subscriptions `EXPIRED` daily and audits each transition.
- Missing subscription (legacy) never blocks; backfill (`scripts/setup-subscriptions.js`) assigns Free explicitly.

## Known residual gaps (documented, not hidden)
- `maxWorkspaces` is enforced at registration for existing users; there is no other workspace-creation surface in the product today.
- Plan `aiTokensMonthly/aiRequestsMonthly` only apply when no `AIBudget` row exists for the tenant/platform (budget rows remain authoritative where configured).
- Public payment activation requires server-created metadata (`tenantId`/`planId`) in the provider payload; checkout creation itself is not built (no paid services without approval). Manual invoice activation via Super Admin payments is the supported path today.
