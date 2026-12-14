# ICP pre-deployment verification

Date: 2026-12-14 · Scope: standalone multi-ICP profiles and their search/campaign integration.
No production migration or deployment was executed. No potentially billable API call was made.
Automatic customer outreach remains disabled.

## 1. Migration verification (`20261214220000_icp_profiles`)

Executed on an isolated scratch TiDB database (created from zero, then dropped):

| Check | Result |
|---|---|
| Fresh database initialization | **PASS** - `prisma migrate deploy` applied all 25 migrations (exit 0) |
| Prisma schema ↔ migration consistency | **PASS** - `prisma migrate diff` returned an empty migration |
| TiDB compatibility | **PASS** - executed on TiDB Cloud |
| Indexes / unique constraints | `IdealCustomerProfile(tenantId,name)` unique, `(tenantId,status)`, `(tenantId,updatedAt)`; `ICPProduct(icpId,productName)` unique, `(tenantId)`, `(productName)` |
| Tenant ownership | `tenantId` on both tables (no global rows) |
| Product associations | `ICPProduct` join, unique per ICP+product |
| Profile versioning | `version` int + `status` + `approvedBy/approvedAt` |
| Existing data preservation | additive only - no column/table dropped or altered |
| Existing database upgrade | **Not executed on production.** The migration only creates two new tables, so it cannot affect existing rows; applying it to the production schema is pending owner approval |

## 2. Actual ICP workflow results

Integration tests against isolated TiDB data using the real store functions
(`lib/icp.integration.ts`, run with `npx vitest run --config vitest.integration.config.ts`):
**8/8 passed**.

| Workflow | Result |
|---|---|
| Create profile | PASS (draft, version 1, tenant-scoped) |
| Multiple product associations | PASS (2 products persisted and read back) |
| Invalid product association | PASS (rejected - not in tenant catalogue) |
| Edit + re-approval | PASS (an edit bumps version 1→2 and returns the profile to draft; `approvedAt` cleared) |
| Approve | PASS (Company Owner/Super Admin only; other users rejected) |
| Clone | PASS (new draft id, products preserved) |
| Archive | PASS (soft archive; source retained) |
| Unique names | PASS (duplicate rejected per tenant; the same name allowed for another tenant) |
| Cross-tenant read/edit/archive | PASS (all rejected; the original profile is unchanged) |
| Existing catalogue/profile data | PASS (unchanged after the workflow) |

This test found and led to a fix: change detection originally compared the new input with itself,
so an edited approved profile stayed approved. It now compares against the stored profile
(including product associations).

Preview query generation is pure and unit-tested (`lib/icp.test.ts`).

## 3. All ten industry results

`lib/icp.test.ts`: every registered industry generates its own buyer queries, and no industry
collapses into another. Seller and buyer industries remain independent.

## 4. Research and Campaign integration

- **Research**: `components/discovery-workbench.tsx` now shows approved ICP checkboxes; the
  selection is sent as `search.icpIds`, and the discovery route loads only approved tenant ICPs,
  merges them into the real plan and records `icpIds`/`icpVersions` in the run criteria.
- **Campaigns**: `app/(app)/campaigns/page.tsx` has an approved-ICP selector saved in
  `settings.icpIds`; `campaignSearch` merges them and campaign product/location restrictions apply
  afterwards.
- **Invalid references**: archived/unapproved/foreign ICP ids cause a `403` ("Only approved ICP
  profiles can be used") instead of an unrestricted search.
- These controls were type-checked and built; they were not exercised in an authenticated browser
  (no valid test password).

## 5. Six Medhavya query previews (no provider calls)

Generated deterministically from the proposed profiles (business mode, Noida):

```
[ERP Development] Custom CRM and ERP for Manufacturing & B2B companies in Noida || Custom CRM and ERP for Retail & Wholesale companies in Noida
[Inventory Management] Custom CRM and ERP for Manufacturing & B2B companies in Noida || Custom CRM and ERP for Retail & Wholesale companies in Noida
[CRM Development] Custom CRM and ERP for Professional Services companies in Noida || Custom CRM and ERP for Education companies in Noida
[Document AI] Document AI Enterprise for Finance & Insurance companies in Noida || Document AI Enterprise for Professional Services companies in Noida
[AI Workflow Automation] Business Automation for Manufacturing & B2B companies in Noida || Business Automation for Healthcare companies in Noida
[Custom Software and IT Outsourcing] IT Outsourcing for Manufacturing & B2B companies in Noida || IT Outsourcing for Software & IT companies in Noida
```

Manufacturing ERP searches target manufacturing buyers; "Software & IT" never appears except
where it is explicitly a target (IT outsourcing).

## 6. Security and tenant isolation

- Every ICP query includes `tenantId`; cross-tenant attempts are rejected (unit + integration tests).
- APIs enforce RBAC (`company` module, `settings:read|write`), active subscription for writes, rate
  limits and audit logs.
- Approval requires a Company Owner (or Super Admin).
- No secret is returned; ICP payloads contain no credentials.

## 7. Regression results

| Check | Result |
|---|---|
| `npm run type-check` | PASS |
| `npm test` | **36 files / 343 tests** PASS |
| `npm run build` | PASS |
| `npx vitest run --config vitest.integration.config.ts` | **13/13** PASS (5 concurrency + 8 ICP) |

The previously verified TiDB concurrency protections remain intact (row locks, no `GET_LOCK`).

## 8. Release revision

- Base commit: `1e2a703b3b4e16c70c207977fc9e822338f9bfa6` (tag `release-2026-12-14`).
- The ICP work is uncommitted. A reproducible snapshot is prepared, **not created**:

```powershell
git add app components lib middleware.ts prisma docs scripts vitest.integration.config.ts
git reset -- "docs/Medhavya-Live-Audit-2026-12-13.zip"
git commit -m "feat: standalone multi-ICP profiles with search and campaign integration"
git tag -a release-2026-12-15 -m "ICP engine release"
```

Excluded: credentials/`.env*`, the production audit ZIP, `tmp/` probes, database backups.

## 9. Remaining blockers

1. Owner approval to apply migration `20261214220000_icp_profiles` to production.
2. Owner approval to deploy.
3. Authenticated browser verification (valid test credentials).
4. Live ICP-driven search verification (after migration; would need a provider search).
5. AI-assisted ICP recommendation is not implemented (deterministic engine only).

## 10. Production rollout and rollback

Rollout (after approval):

```powershell
npx prisma migrate deploy
vercel deploy --prod --yes
```

Then verify `/api/health`, `/api/ready`, `/icps` (auth), and that existing assignments are unchanged.

Rollback:

1. Promote the previous deployment (`dpl_HEz3bL7EHZRTBDoPyo9dnSCeNhF2`) back to production.
2. The migration is additive; old code ignores the two new tables. Do not drop them automatically.
3. Restore from the verified backup only if data recovery is needed (`docs/ROLLBACK_PLAN.md`).
