# Next Task

## Objective

No queued code phase. The Master Phases 1-14 and Subscription S1-S6 programme is complete and deployed.

## What is done

- All planned phases are implemented, tested and deployed. Evidence lives in
  `docs/PHASE_ACCEPTANCE_REPORTS.md`, `docs/IMPLEMENTATION_PROGRESS.md` and
  `docs/PRODUCTION_READINESS_REPORT.md`.
- Operations procedures are in `docs/RUNBOOK.md`.
- Latest production deployment: `dpl_GLdCQYWMCjXEZo2KkCUw1Y1gqLKc`.

## Owner actions (need credentials, accounts or approval - not code)

1. Configure provider credentials: Google Places API (New), a real mailbox and
   approved test recipient, inbound email forwarding to the signed webhook,
   WhatsApp Cloud API settings (Integrations), payment gateway keys.
2. Decide sub-daily execution: Vercel plan upgrade or an always-on local worker.
3. Verify TiDB backup retention and run a restore drill on a scratch cluster.
4. Set `CALENDAR_FEED_SECRET` (independent rotation), and wire Sentry if wanted
   (SDK not installed; `SENTRY_DSN` alone does nothing).
5. Plan the Next.js 16 major upgrade (framework advisories from `npm audit`)
   with a full regression run.
6. Fill Medhavya offering demo URLs/prices and approve real outbound
   communications.
7. Enable Places API (New) for the Google key (403 ACCESS_DENIED blocks genuine
   discovery), then re-run the discovery dry run.

## Deployment

- Integration connectivity work (2026-12-13) is deployed to production:
  `dpl_9qKp9uzaSfm6EUjixdYKn9kuGtud` (health/ready verified).
- Evidence: `docs/INTEGRATION_CONNECTIVITY_IMPLEMENTATION_REPORT.md`,
  `docs/INTEGRATION_TEST_REPORT.md`, `docs/OWNER_ACTION_REQUIRED.md`.

## Next code task

Ollama workspace selection and gateway routing were released on 2026-12-13.
The owner confirmed Medhavya shows Worker online in production. See
`docs/IMPLEMENTATION_PROGRESS.md` for verification. The local worker will
load its updated script on its next managed restart.

## Advanced Discovery Engine (2026-12-14)

Phase 0 audit is complete and P0 work is tracked in
`docs/DISCOVERY_IMPLEMENTATION_PROGRESS.md`. The first genuine Medhavya
discovery pilot ran: Google Places now works, five real Noida businesses were
discovered, but none had explicit buying intent, so none were accepted for
outreach (`docs/MEDHAVYA_FIRST_BUSINESS_DISCOVERY_REPORT.md`).

Next queued items:
1. Configure authorized requirement sources (public RFP/tender feeds or
   first-party enquiries) - owner action, blocks genuine requirement discovery.
2. Owner approval to initialize the ten industry templates in production.
3. Re-run Medhavya website intelligence and approve the catalogue prices/demo URLs.
4. Contact consent/eligible channel before any outreach.

## Pre-deployment verification (2026-12-14)

- Independent review findings re-verified; see `docs/FINAL_PRE_DEPLOYMENT_VERIFICATION.md`.
- AI quota: plan request/token quotas enforced with an atomic reservation; unverified leads blocked from automated outreach.
- Migration `20261213210000_missing_schema_objects` verified on a scratch TiDB database (fresh init matched the schema; database dropped).
- 324 tests pass; type-check and production build pass.
- NOT deployed. Awaiting owner approval for deployment and the production migration.


## Post-production verification (2026-12-14)

- Release verification: `docs/POST_PRODUCTION_VERIFICATION_REPORT.md`; traceability: `docs/FINAL_MASTER_SPECIFICATION_TRACEABILITY.md`.
- Critical TiDB finding: MySQL `GET_LOCK` is not reliable for mutual exclusion inside Prisma transactions (verified on isolated TiDB data); `SELECT ... FOR UPDATE` is. Both the AI quota reservation and the plan-capacity lock now use the verified row lock.
- Medhavya acceptance review: the five discovered businesses are software peers, not qualified buyers; accepted genuine opportunities = 0.
- Pending: deploy this round's lock fixes (owner approval), authenticated verification (owner credentials), approved mailbox, authorized requirement sources, standalone ICP profiles.


## After the concurrency release (2026-12-14)

- Released 1e2a703 (tag elease-2026-12-14) as dpl_HEz3bL7EHZRTBDoPyo9dnSCeNhF2; rollback target dpl_2GzqSKJgnwcUnnzffiAtDsspqQJH.
- Next independent slice: standalone multiple ICP profiles (model + migration + CRUD API + assignment integration into query generation and campaigns) on top of the existing per-product ICP signals.
- Then: dynamic lead-field forms, live requirement sources, authenticated E2E verification.


## ICP engine (2026-12-14)

- Standalone multi-ICP profiles implemented: model + migration (prepared), pure query engine, tenant-scoped APIs, UI, search and campaign integration. 339 tests pass; build passes.
- NOT applied/deployed: migration `20261214220000_icp_profiles` needs owner approval; Medhavya draft profiles via `scripts/setup-medhavya-icps.js --execute` after migration; profiles must be approved before use.
- Remaining: campaign detail UI for ICP selection, live ICP-driven search verification after migration, AI-assisted ICP recommendation.


## ICP verification (2026-12-14)

- Migration verified on scratch TiDB (fresh init + empty schema diff); ICP workflow integration tests 8/8 pass; 343 unit tests; build passes.
- Research and Campaign ICP selection controls added to the UI.
- Ready for owner-approved migration + deployment. See `docs/ICP_PRE_DEPLOYMENT_VERIFICATION.md`.

