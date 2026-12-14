# Production UI corrective release report

Date: 2026-12-14/15 · Corrective release for the six authenticated acceptance findings.
No paid API call was made, no customer communication was sent, no ICP was approved or created,
and no campaign was created or activated.

## Release

| Item | Value |
|---|---|
| Release commit | `4b451f7` ("fix: ICP sidebar access, ICP read authorization, accessible ICP form labels and error-aware empty states") |
| Release tag | `release-ui-fix-2026-12-15` (not pushed) |
| Deployment ID | `dpl_7eQaaZX46FAzvecXKzAppbhs8zL3` |
| Production URL | https://ai-lead-generation-lac.vercel.app |
| Rollback target | `dpl_4PtaKKSmLhMSp2pZRcWakiuKoXqu` |
| Database migration | None required for this release |

## Authorization and security verification

- Company Owner with `settings:write` only can read ICPs (regression test).
- Read-only user with `settings:read` can read but **cannot** mutate or approve (regression test).
- No permission -> 403; disabled `company` module -> 403; expired subscription on write -> 403.
- Cross-tenant ICP read/edit/archive remains blocked (`lib/icp-store.test.ts`).
- The sidebar `icps -> company` alias matches the backend authorization (`company` module + `settings:*`).
- Tests added: `lib/icp-authorization.test.ts` (6 tests).

## Module configuration change (Medhavya only)

The Campaigns module was enabled for the Medhavya tenant after verifying its identity
(`https-medhavya-com`, `16e57a1d-1860-4abc-82c9-77f581a51aa0`).

Before:
`leads, pipeline, knowledge-base, follow-ups, reports, integrations, team, ai, scoring-profiles, company, research, emails, activity, settings`

After: the same list plus `campaigns`.

Other tenants were verified unchanged (`platform: []`, `oasis-realtech-pvt-ltd`: its existing list).
No subscription, plan or pricing record was modified. No campaign was created or activated.

## Validation

| Check | Result |
|---|---|
| `npm run type-check` | PASS |
| `npm test` | 37 files / **349 tests** PASS (343 baseline + 6 new authorization tests) |
| `npm run build` | PASS |
| `npx vitest run --config vitest.integration.config.ts` | **13/13** PASS (5 concurrency + 8 ICP) |

## Production verification

Unauthenticated post-deployment checks (read-only): `/` 200, `/api/health` 200, `/api/ready` 200
(`database: ok`, 5 ms), `/auth/signin` 200; `/dashboard`, `/icps`, `/campaigns`, `/leads`,
`/api/v1/icps`, `/api/v1/campaigns` all 307 (authentication required).

Authenticated verification (owner session required - not claimed as passed): ICP menu visible,
Campaigns menu visible for Medhavya, six existing ICP drafts listed, 15 products selectable, form
labels associated, target vs excluded industries distinct, buying intent field working, score
slider value shown, API errors with Retry, Research/Campaign ICP selection, tenant isolation.

## Rollback

1. Promote `dpl_4PtaKKSmLhMSp2pZRcWakiuKoXqu` back to production.
2. No database migration to undo.
3. Optional: remove `campaigns` from Medhavya's `enabledModules` in Super Admin -> Companies if
   the module activation should also be reverted.
4. The six Medhavya ICP drafts were not touched and remain drafts.

## Remaining owner actions

1. Sign in and verify the authenticated checklist above.
2. Approve the six ICP drafts when ready.
3. Provide an approved test mailbox for email end-to-end verification.
