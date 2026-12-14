# ICP module access control report (Option 2)

Date: 2026-12-14 · Feature freeze respected: no production configuration was modified and no
deployment was made. All checks below are local.

## 1. Dedicated module

`icps` is now a first-class module with the label **ICP Profiles** and the description
"Ideal Customer Profiles and ICP-based intelligent business discovery." It is configurable per
company through the existing Super Admin module editor.

## 2. Shared authoritative registry

Finding: module keys were duplicated in several places (the company admin page had its own
hardcoded list, the sidebar has its own nav/module mapping, and the middleware matcher lists routes).

Change: `lib/module-registry.ts` is now the single source for the configurable module list.
`app/(app)/admin/companies/[id]/page.tsx` renders `REGISTERED_MODULES` instead of a local array.
The sidebar no longer aliases `icps` to `company` - the dedicated module is authoritative.
The middleware matcher stays route-based (it authenticates; modules are enforced by API guards),
so no large refactor was needed.

## 3. Enforcement points

| Surface | Enforcement |
|---|---|
| Sidebar | `/icps` entry filtered by module `icps` (no company fallback) |
| `/icps` page | On a 403 it renders an access-restriction view with Retry - no empty list, no form |
| ICP APIs (`/api/v1/icps`, `[id]`, `[id]/preview`, `[id]/clone`) | `authorizeTenant({ module: "icps" })` + `settings:read|write` + `activeSubscription` for writes |
| Creation / modification / approval | Requires `settings:write`; approval additionally requires Company Owner (or Super Admin) |
| Query previews | Module `icps` + `settings:read|write` |
| Research ICP selection | The discovery route rejects `icpIds` with 403 when the ICP module is disabled |
| Campaign ICP selection | Campaigns store `settings.icpIds`; they are merged into the search and pass the same discovery check |
| Scheduled jobs / workers | Any run carrying `icpIds` goes through the same discovery route check; without the module the ids are rejected instead of running unrestricted |

Module activation alone never grants access: RBAC, tenant status, subscription policy and
ownership are still checked, and existing Company Owner approval restrictions are preserved.

## 4. Backward-compatible backfill (prepared, NOT executed)

`lib/icp-module-backfill.ts` (unit-tested) and `scripts/backfill-icp-module.js` preserve effective
access for tenants that had ICP through `company`. Idempotent; never removes a module; leaves
tenants that never had ICP access untouched; for unconfigured tenants (`enabledModules = null`) it
writes the default set **plus** `icps` instead of replacing the defaults.

Dry run (read-only, executed):

```
DRY RUN - no changes: 2 tenant(s) would get the ICP module
- https-medhavya-com: [...existing..., "campaigns"] -> [...existing..., "campaigns", "icps"]
- oasis-realtech-pvt-ltd: [...existing...] -> [...existing..., "icps"]
```

Prepared owner commands (require approval):

```powershell
# Medhavya only
node scripts/backfill-icp-module.js --tenant https-medhavya-com --execute

# Preserve effective access for every company that had it
node scripts\backfill-icp-module.js --execute
```

## 5. Medhavya configuration

The six ICP profiles, 15 products, campaigns, company settings, subscription and AI configuration
are untouched. The dry run shows that enabling `icps` for Medhavya preserves every existing module
and adds only `icps`. It is not enabled yet (owner approval required).

## 6. Testing

| Check | Result |
|---|---|
| `npm run type-check` | PASS |
| `npm test` | 38 files / **353 tests** PASS |
| `npm run build` | PASS |
| `npx vitest run --config vitest.integration.config.ts` | **13/13** PASS |

New tests:
- `lib/icp-module-backfill.test.ts` - backfill planning/idempotency and module authority
  (company enabled but ICP disabled = no access).
- `lib/icp-authorization.test.ts` - updated for module `icps`: write-only owner can read,
  read-only can read but not mutate, no permission denied, disabled module denied even with
  permission, expired subscription denied on write.

Ten-industry coverage is unchanged (`lib/ai/discovery-v2.test.ts`).

## 7. Remaining owner actions

1. Approve and run the backfill (Medhavya command above), then confirm Module access shows ICP
   Profiles.
2. Approve deployment of this release.
3. Authenticated visual verification (ICP form labels and the numeric score slider) still requires
   an owner session - it cannot be confirmed from source inspection alone.

## 8. Rollback

Redeploy the previous production deployment; no database schema change was made. If the dedicated
module must be rolled back, remove `icps` from the affected tenants (or keep it - the previous
release aliased ICP to `company`, so an old deployment would ignore `icps`). No ICP profile or
product data is deleted either way.
