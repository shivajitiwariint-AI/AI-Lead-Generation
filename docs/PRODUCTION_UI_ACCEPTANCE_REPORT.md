# Production UI acceptance report

Date: 2026-12-14 · Mode: feature freeze / production acceptance. Read-only investigation:
no production data was modified, no module was enabled, no deployment was made.

Latest deployed source revision: deployment `dpl_4PtaKKSmLhMSp2pZRcWakiuKoXqu` (working tree at
ICP release commit `087645c`). A documentation-only commit `f205f6b` exists locally and is not
deployed.

## Summary

| Finding | Verdict |
|---|---|
| 1. ICP missing from sidebar | **Configuration + code gap**: Medhavya's `enabledModules` lacks `icps`, and the Super Admin module list has no `icps` option to enable it. Direct `/icps` access works. |
| 2. Campaigns missing from sidebar | **Configuration**: Medhavya's `enabledModules` lacks `campaigns`; the option exists in the admin UI and the owner role already has campaign permissions. |
| 3. Leads page shows zero leads | **Not a UI defect** - Medhavya genuinely has 0 leads; discovery history explains it. |

## Evidence

Read-only database checks:

- Medhavya `Tenant.enabledModules` = `leads, pipeline, knowledge-base, follow-ups, reports,
  integrations, team, ai, scoring-profiles, company, research, emails, activity, settings`
  (no `campaigns`, no `icps`).
- Medhavya subscription: Internal Enterprise, `ACTIVE`, period end 2126 (renewal-exempt),
  `entitlementsOverride = { internal: true }`.
- The Medhavya Company Owner (`COMPANY_OWNER`, ACTIVE) has 22 permissions including
  `campaigns:read`, `campaigns:write`, `leads:read`, `leads:write`, `settings:write`,
  `integrations:read`, `messages:approve` - so **RBAC is not the blocker**.
- Leads by tenant: only `oasis-realtech-pvt-ltd` (10 legacy leads). Medhavya: 0.

## 1. ICP missing from the sidebar

Affected files:

- `components/sidebar.tsx` - the `ICP Profiles` entry (`/icps`) is filtered by
  `isModuleAllowedForTenant(enabledModules, "icps")`.
- `lib/module-access.ts` - default set is `leads, company, pipeline, emails, activity`.
- `app/(app)/admin/companies/[id]/page.tsx` - `MODULES` (lines 38-56) has no `icps` option.
- `app/api/v1/icps/**` - API is guarded by the **company** module (`settings:read|write`).

Root cause: the sidebar treats ICP as its own module (`icps`), which is neither in Medhavya's
enabled list nor available in the Super Admin module editor. Because the ICP APIs are guarded by
the `company` module (which is enabled), the page itself is reachable by direct URL
(`https://.../icps`) - it is only the menu entry that is hidden.

Recommended fixes (owner decision, not applied):

1. Add `{ key: "icps", label: "ICP Profiles" }` to `MODULES` in the company admin page, then enable
   it for Medhavya; **or**
2. Stop gating `/icps` on a separate module (it is a CRM/company capability) by mapping it to
   `company` in the sidebar's module check.

No duplicate functionality is needed. All six Medhavya ICP drafts are accessible to the Company
Owner via `/icps` (the API is tenant-scoped), just not from the menu today.

## 2. Campaigns missing from the sidebar

Affected files: `components/sidebar.tsx`, `lib/module-access.ts`, `app/api/v1/campaigns/**`
(module `campaigns`).

Root cause: **configuration**. `campaigns` is not in Medhavya's `enabledModules`, so both the
sidebar entry and the campaigns APIs are unavailable (a direct `/campaigns` visit returns 403 from
the API guard). The module exists in the Super Admin editor and the Company Owner already holds
`campaigns:read|write`.

Recommended fix: with owner approval, Super Admin -> Companies -> Medhavya -> Module access ->
enable **Campaigns** -> Save. No code change required. (Medhavya's campaign count is currently 0.)

## 3. Leads page shows zero leads

**Not a software defect.** The page correctly reports the tenant's records:

- Medhavya has 0 leads in the database (the 10 leads belong to Oasis Realtech).
- Medhavya research history explains why:
  - earlier runs: `Google Places: HTTP 403` -> 0 candidates, 0 created;
  - recent runs (2026-12-14 12:47): `permission_denied` - "Permission denied. Choose a
    company-approved API or use reviewed evidence." (the free-only/approved-source policy in
    `lib/ai/research.ts`);
  - one run from 2026-12-14 12:47 is stuck in `pending` with no matching `AutomationJob`.

Recommended follow-ups (separate from the Leads UI):

1. Run discovery through the approved evidence workflow, or authorize a live source.
2. Investigate the orphaned `pending` run - a request that dies mid-run leaves the record
   pending forever (reliability gap, `lib/ai/research.ts` has no recovery pass).

## Checks requested

| Check | Result |
|---|---|
| Latest deployed source revision | `dpl_4PtaKKSmLhMSp2pZRcWakiuKoXqu` (ICP release, commit `087645c`; docs commit `f205f6b` undeployed) |
| Sidebar navigation configuration | Module-gated per entry (`components/sidebar.tsx`) |
| ICP route registration | `/icps` page exists in the build; middleware matcher includes it |
| ICP module permissions | API uses `company` module + `settings:*`; sidebar uses `icps` |
| Company Owner RBAC | Has campaigns and settings permissions - not the blocker |
| Medhavya Enterprise entitlements | Internal Enterprise ACTIVE - not the blocker |
| Company-specific module activation | `campaigns` and `icps` absent from `enabledModules` |
| Campaigns module activation | Not enabled (config) |
| Authentication middleware | Auth works; modules are not checked by middleware (API guard checks them) |
| Session permission caching | No stale cache: `getAuthContext` reads the tenant/modules from the DB per request |
| Direct `/icps` access | Expected to work (company module enabled, page has no module guard) - verify in browser |
| Direct `/campaigns` access | Blocked by the campaigns API guard until enabled |
| Six Medhavya ICP drafts accessible | Yes via `/icps`; all six are `draft` (owner approval pending) |

"Direct access" conclusions are from source inspection; the authenticated browser check remains
with the owner.

---

## Remediation (2026-12-14) - corrective release prepared, NOT deployed

Feature freeze respected: no production data was modified, no module enabled, no ICP approved or created, no paid API call, no deployment.

| Issue | Confirmed root cause | Fix (source) |
|---|---|---|
| 1. ICP sidebar missing | Sidebar gated /icps on a separate `icps` module that Medhavya does not have and the Super Admin module editor cannot enable. The ICP API actually authorizes against the `company` module, which Medhavya has. | `components/sidebar.tsx`: module alias `icps -> company`. No production data change required. |
| 2. Six ICP drafts not displayed | `GET /api/v1/icps` required `settings:read`. The Company Owner role has `settings:write` but **not** `settings:read` -> 403 -> the page rendered "Profiles (0)". The six records were never missing. | `app/api/v1/icps/route.ts`, `[id]/route.ts`, `[id]/preview/route.ts`: read endpoints accept `settings:read` **or** `settings:write` (`hasAnyPermission` OR semantics). No records touched. |
| 3. Products not shown in ICP form | Same 403: `catalogueProducts` is returned by the ICP list response, so it was empty whenever the list failed. | Fixed by issue 2 (the 15 Medhavya catalogue entries are returned again). |
| 4. Missing form labels | Two industry button groups had visible headings but no programmatic association; buying intent was not in the form; the score value was only in static label text. | `app/(app)/icps/page.tsx`: `role="group"` + `aria-labelledby` for target/excluded/product groups, `htmlFor`/`id` on every input, a Buying intent signals field wired to the API, `<output>` for the live score, placeholders and helper text. |
| 5. Campaigns sidebar missing | Medhavya `Tenant.enabledModules` does not include `campaigns`. RBAC (`campaigns:read/write`) and the Enterprise subscription are not blockers. | Menu stays hidden by design until the owner enables the module (Super Admin data change - approval required). The page now shows the API's access restriction with Retry instead of "No campaigns". |
| 6. Incorrect empty states | ICP, Campaigns and Leads pages ignored failed responses and rendered zero records. | All three now distinguish loading / empty / API failure (error message + Retry). Campaigns: `app/(app)/campaigns/page.tsx`; Leads: `app/(app)/leads/page.tsx`; ICP: `app/(app)/icps/page.tsx`. |

The Leads page still legitimately shows zero Medhavya leads: the tenant has no lead records (see issue 3 above).

### Test evidence (this remediation)

- `npm run type-check` - PASS
- `npm test` - 36 files / **343 tests** PASS (baseline preserved)
- `npm run build` - PASS
- `npx vitest run --config vitest.integration.config.ts` - **13/13** PASS (5 concurrency + 8 ICP)
- Authenticated browser verification - pending owner session (no password is requested or stored)

### Owner actions

1. Approve deployment of this corrective release (not deployed automatically).
2. If Campaigns is wanted for Medhavya: Super Admin -> Companies -> Medhavya -> Module access -> enable Campaigns.
3. Re-verify in the browser: sidebar shows ICP Profiles; `/icps` lists the six drafts; products appear; labels are visible.
