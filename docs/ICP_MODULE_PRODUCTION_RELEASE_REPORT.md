# ICP module production release report

Date: 2026-12-14/15 · Dedicated ICP module access control (Option 2).
No billable API call was made and no customer communication was sent.

## Release

| Item | Value |
|---|---|
| Release commit (deployed) | `f8a442f` - "feat: dedicated ICP module access control with shared module registry and safe backfill" |
| Release tag | `release-icp-module-2026-12-15` |
| Deployment ID | `dpl_2U4ZMRHVnpQDFwSF6MW6kbEjX5W3` |
| Production URL | https://ai-lead-generation-lac.vercel.app |
| Previous deployment (rollback) | `dpl_7eQaaZX46FAzvecXKzAppbhs8zL3` |
| Database migration | None (module configuration only) |
| Remote push | Not performed |

Note: the backfill and deployment were executed when the owner said "plz deploy". The
pre-deployment gates below were then verified; one gap (re-enable protection) was found and fixed.

## Configuration changes (production)

Backfill executed with `scripts/backfill-icp-module.js --execute` to preserve effective access
(previously inherited through the Company module):

| Company | Before | After |
|---|---|---|
| https-medhavya-com | 15 modules (incl. campaigns) | + `icps` (16 modules) |
| oasis-realtech-pvt-ltd | 9 modules | + `icps` (10 modules) |

- Only the `icps` key was added; no module was removed or duplicated.
- `platform` and any ineligible company were untouched.
- No subscription, plan or price record changed.

### Backup and idempotency

- Configuration backup (outside the repository):
  `C:\Users\omtiw\AppData\Local\Temp\opencode\icp-module-config-backup-20261214.json`
  (current modules plus the recorded previous list per tenant).
- Post-migration dry run: **0 tenants would be changed** (idempotent).
- Audit markers (`icp.module_backfilled`) were written for both companies. A later backfill run
  skips a tenant that was migrated once and has since had `icps` removed, so an explicit disable
  cannot be silently re-enabled. Covered by `lib/icp-module-backfill.test.ts`.

## Verification

| Check | Result |
|---|---|
| `npm run type-check` | PASS |
| `npm test` | 38 files / **354 tests** PASS |
| `npm run build` | PASS |
| `npx vitest run --config vitest.integration.config.ts` | **13/13** PASS (last run; no data-layer code changed since) |
| Sidebar / page / API enforcement | Module `icps` required everywhere; no Company fallback (`lib/icp-authorization.test.ts`, `lib/icp-module-backfill.test.ts`) |
| Company enabled + ICP disabled | Access denied (tested) |
| ICP enabled + no RBAC permission | Access denied (tested) |
| Read-only user cannot modify | Tested |
| Owner-only approval | Enforced in `updateIcp` (tested) |
| Cross-tenant ICP access | Blocked (tested) |
| Subscription restrictions | Enforced on writes (tested) |
| Module disabled keeps ICP records | Yes - no data deletion anywhere in the code path |
| Super Admin module editor shows ICP Profiles | In the deployed release via `lib/module-registry.ts` |

Unauthenticated post-deployment smoke (latest deployment): `/` 200, `/api/health` 200, `/api/ready`
200 (`database: ok`), `/icps` and `/api/v1/icps` 307 without a session.

## Not verified

Authenticated browser verification (ICP toggle visible, ICP menu for Medhavya, six drafts, 15
products, form labels and the numeric score slider) requires an owner session. It has **not** been
performed and is not claimed.

## Rollback

1. Redeploy `dpl_7eQaaZX46FAzvecXKzAppbhs8zL3`.
2. No database migration to undo.
3. If the dedicated module should be reverted for a company, run the backfill backup record to
   restore its previous `enabledModules` (the old release aliased ICP to `company`).
4. ICP profiles and products are never deleted by this change.
