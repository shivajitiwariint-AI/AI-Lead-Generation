# ICP production release report

Date: 2026-12-14/15 · Controlled release of the standalone multi-ICP engine.
Medhavya additional paid API expenditure: INR 0. Automatic prospect outreach: disabled.
No potentially billable discovery request was executed.

## Release revision

| Item | Value |
|---|---|
| Base commit before this release | `1e2a703b3b4e16c70c207977fc9e822338f9bfa6` (tag `release-2026-12-14`) |
| ICP release commit | `087645c4c2f6f4b2f75bf4416a228812bdf5064c` |
| ICP release tag | `release-icp-2026-12-15` |
| Remote push | Not performed (separate approval required) |
| Excluded from the commit | `.env*`, `.worker.env`, the production audit ZIP, `tmp/` probes, backups, logs |

## Backup and restoration verification

- Tool: `scripts/db-backup.js` (logical schema + data dump, parent-first order).
- Backup: 67 tables, 1,549 rows, 802.4 KB, stored outside the repository in the approved
  temporary folder.
- Integrity: restored into a scratch TiDB database - all 67 table row counts matched - then the
  scratch database was dropped.
- Owner may additionally confirm a TiDB console snapshot.

## Production migration

| Check | Result |
|---|---|
| Migration | `20261214220000_icp_profiles` |
| Pre-check | Production schema diff contained exactly the two intended `CREATE TABLE`s (IdealCustomerProfile, ICPProduct) |
| Upgrade-path proof (isolated) | Restored the production backup into a scratch DB (25 applied migrations), ran `migrate deploy` - only the ICP migration applied, resulting schema diff empty, scratch DB dropped |
| Execution | `npx prisma migrate deploy` - applied successfully |
| Post-verification | `IdealCustomerProfile` and `ICPProduct` exist with the designed unique/index constraints; 26/26 migrations; "Database schema is up to date!" |
| Data preservation | Tenant 3, User 5, Subscription 2, Plan 4, Lead 10, CompanyProfile 3, AIModel 37 - unchanged; 0 ICP rows before initialization |

## Deployment

- Deployment ID: `dpl_4PtaKKSmLhMSp2pZRcWakiuKoXqu`
- URL: https://ai-lead-generation-lac.vercel.app
- Rollback target (previous deployment): `dpl_HEz3bL7EHZRTBDoPyo9dnSCeNhF2`
- Smoke tests (unauthenticated, read-only): `/` 200, `/api/health` 200, `/api/ready` 200
  (`database: ok`, 4 ms), `/auth/signin` 200; `/dashboard`, `/icps`, `/api/v1/icps`, `/research`,
  `/campaigns`, `/api/v1/ollama/status` all 307 (auth required, as designed).
- Authenticated verification (Super Admin / Company Owner pages, ICP page and APIs, Research and
  Campaign controls, quota enforcement) still requires an owner-authorized session.

## Medhavya ICP draft initialization

`node scripts/setup-medhavya-icps.js --execute` created **six draft profiles** (owner approval
required before use). A second run kept every existing profile (idempotent, no duplicates).
Zero profiles are approved; no campaign was activated.

| Profile | Target customer industries | Associated products |
|---|---|---|
| ERP Development | Manufacturing & B2B, Retail & Wholesale | Custom CRM and ERP |
| Inventory Management | Manufacturing & B2B, Retail & Wholesale | Custom CRM and ERP, Business Automation |
| CRM Development | Professional Services, Education, Software & IT | Custom CRM and ERP, AI Lead Generation |
| Document AI | Finance & Insurance, Manufacturing & B2B, Professional Services | Document AI Enterprise |
| AI Workflow Automation | Manufacturing & B2B, Retail & Wholesale, Professional Services, Healthcare | Business Automation, Generative AI Solutions, Agentic AI |
| Custom Software and IT Outsourcing | Manufacturing & B2B, Retail & Wholesale, Education, Healthcare, Software & IT | IT Outsourcing, Business Website Development, Technical Consulting |

Generated query previews (business mode, Noida, no provider calls):

```
[ERP Development] Custom CRM and ERP for Manufacturing & B2B companies in Noida || Custom CRM and ERP for Retail & Wholesale companies in Noida
[Inventory Management] Custom CRM and ERP for Manufacturing & B2B companies in Noida || Custom CRM and ERP for Retail & Wholesale companies in Noida
[CRM Development] Custom CRM and ERP for Professional Services companies in Noida || Custom CRM and ERP for Education companies in Noida
[Document AI] Document AI Enterprise for Finance & Insurance companies in Noida || Document AI Enterprise for Professional Services companies in Noida
[AI Workflow Automation] Business Automation for Manufacturing & B2B companies in Noida || Business Automation for Healthcare companies in Noida
[Custom Software and IT Outsourcing] IT Outsourcing for Manufacturing & B2B companies in Noida || IT Outsourcing for Software & IT companies in Noida
```

## Remaining authenticated verification requirements

1. Sign in with an owner-authorized session (credentials are not stored or requested in chat).
2. Open `/icps`, create/edit/preview/clone/archive a profile.
3. Confirm Research shows approved ICPs (after approval) and Campaigns show the ICP selector.
4. Confirm subscription/quota enforcement and the AI Assignments page still behave.
5. Confirm the Ollama worker card shows the worker online.

## Rollback instructions

1. Promote `dpl_HEz3bL7EHZRTBDoPyo9dnSCeNhF2` back to production.
2. The ICP migration is additive; the previous code ignores the two new tables. Do not drop them
   automatically.
3. If data recovery is needed, restore the verified backup into a new database and re-point
   `DATABASE_URL` only with owner approval (`docs/ROLLBACK_PLAN.md`).
4. Archive the six Medhavya ICP drafts (soft archive) if they are unwanted - they are not approved
   and cannot drive searches.

## Validation summary

| Check | Result |
|---|---|
| `npm run type-check` | PASS |
| `npm test` | 36 files / **343 tests** PASS |
| `npm run build` | PASS |
| Integration suite (`vitest.integration.config.ts`) | **13/13** PASS (5 concurrency + 8 ICP) |
| Production migration | APPLIED (26/26) |
| Deployment | `dpl_4PtaKKSmLhMSp2pZRcWakiuKoXqu` READY |
