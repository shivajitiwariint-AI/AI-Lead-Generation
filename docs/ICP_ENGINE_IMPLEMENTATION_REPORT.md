# ICP engine implementation report

Date: 2026-12-14 · Status: implemented (backend + UI), migration prepared but **not applied**, not deployed.
Validation: type-check passed, `npm test` 35 files / **339 tests** passed, production build passed.

## Reused, not recreated

Per-product ICP signals already existed and are untouched: `targetCustomer`, `problemSolved`,
`industry`, `features` in `lib/offers-catalogue.ts`, consumed by `lib/ai/matching.ts` (product
matching), `lib/ai/research.ts` (recommended product) and `lib/ai/qualification.ts`.

## Added

| Area | Files |
|---|---|
| Data model (additive) | `prisma/schema.prisma`: `IdealCustomerProfile`, `ICPProduct`; migration `prisma/migrations/20261214220000_icp_profiles/migration.sql` |
| Pure engine | `lib/icp.ts`: zod profile schema, deterministic bounded query generation per mode, negative-keyword filtering, ICP→search merge, product validation, plan summary |
| Persistence | `lib/icp-store.ts`: tenant-scoped list/get/create/update/clone/archive, product associations, version bump + re-approval on definition change |
| APIs | `app/api/v1/icps/route.ts` (list/create), `[id]/route.ts` (get/update/archive), `[id]/clone/route.ts`, `[id]/preview/route.ts` |
| UI | `app/(app)/icps/page.tsx` (create/edit/clone/archive, target industries, excluded industries, product associations, locations, keywords, threshold, query preview, approve) + sidebar entry + middleware matcher |

## Rules enforced

- **Target vs seller industry:** `targetIndustries` describe the buyer. The seller industry is only
  a snapshot (`sellerIndustry`). The regression test proves a Software & IT seller targeting
  Manufacturing & B2B produces manufacturing buyer queries and never "Software & IT" queries.
- **Capability/industry independence:** all ten registered industries are supported dynamically.
- **No fallback for embeddings:** this engine is about target-customer profiles; the embeddings
  no-fallback rule remains in the AI assignment validation.
- **One product ↔ many ICPs:** `ICPProduct` is a many-to-many join; catalogue names are validated.
- **Versioning:** a definition change increments `version` and returns the profile to `draft`;
  approval requires a Company Owner (or Super Admin).
- **Tenant isolation:** every query includes `tenantId`; cross-tenant read/write attempts return
  null/false and are unit-tested (`lib/icp-store.test.ts`).
- **RBAC / subscription:** APIs use `authorizeTenant` (`company` module, `settings:read|write`,
  `activeSubscription` for writes).

## Search and campaign integration

- `searchInput` now accepts `icpIds`; the discovery route loads only **approved** ICPs for the
  tenant, merges them into the real search plan (`applyIcpsToSearch`) before campaign merging, and
  carries `icpIds`/`icpVersions` into the run criteria so the executed profile version is recorded.
  ICP products are restricted to the tenant's approved catalogue products.
- `CampaignSettings.icpIds` is normalized, `campaignSearch` merges campaign ICP ids, so campaigns
  reference approved profiles. Campaign product/location restrictions still apply afterwards.

## Medhavya draft profiles

`scripts/setup-medhavya-icps.js` (dry-run by default) prepares six draft profiles
(ERP Development, Inventory Management, CRM Development, Document AI, AI Workflow Automation,
Custom Software and IT Outsourcing) with Noida/Greater Noida/Ghaziabad/Delhi/Gurugram locations and
catalogue-validated products. Dry run passed. It was **not executed**: the migration needs owner
approval and the drafts need owner review.

## Blockers / owner actions

1. Approve and apply migration `20261214220000_icp_profiles`.
2. Run `node scripts/setup-medhavya-icps.js --execute` and review the six drafts.
3. Approve profiles before they can drive searches.
4. Deployment requires separate approval.
