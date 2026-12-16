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


## ICP production release (2026-12-15)

- Released 87645c (tag elease-icp-2026-12-15) as dpl_4PtaKKSmLhMSp2pZRcWakiuKoXqu; migration 20261214220000_icp_profiles applied to production (26/26). Rollback target dpl_HEz3bL7EHZRTBDoPyo9dnSCeNhF2.
- Six Medhavya ICP drafts initialized (idempotent); none approved, no campaigns activated.
- Next: authorized requirement-source adapters (RSS/JSON/XML with SSRF protection) after owner provides authorized feeds; authenticated post-release verification with an owner session; owner approval of the Medhavya ICP drafts.


## Business readiness mode (2026-12-14)

- `docs/FINAL_BUSINESS_READINESS_REPORT.md` records verification: 6 Medhavya ICP drafts (all draft, products valid), embeddings assignment nomic with no fallback, six query previews, CSV/evidence/scoring automated tests, 343 tests passing.
- Blocked on owner: authenticated production checklist, ICP draft approval, approved test mailbox, authorized requirement feeds, isolated test credentials.
- No further changes deployed; no production data modified.


## FEATURE FREEZE - production acceptance mode (2026-12-14)

- No new features, no production data changes, no deployments, no paid API calls, no customer communications.
- Preserved baseline: 343 automated tests (36 files) and 13 TiDB integration tests passing; production deployment dpl_4PtaKKSmLhMSp2pZRcWakiuKoXqu.
- Owner is manually verifying the Company Owner portal, approving the six Medhavya ICP drafts and providing an authorized test mailbox.
- Resume implementation ONLY for a genuine defect or missing requirement found during acceptance testing.
- Next milestone: genuine qualified business opportunities (not more software features).


## Production UI acceptance (2026-12-14)

- `docs/PRODUCTION_UI_ACCEPTANCE_REPORT.md`: ICP sidebar hidden (module `icps` missing from Medhavya and from the admin module list - code gap), Campaigns hidden (module not enabled - configuration), zero leads is genuine (0 Medhavya leads; discovery provider/policy failures, one orphaned pending run).
- No data was changed. Recommended fixes await owner approval.


## UI acceptance remediation (2026-12-14)

- Fixed locally, NOT deployed: ICP sidebar alias (company module), ICP read endpoints accept settings:read OR settings:write (six drafts + products now load for the Company Owner), accessible ICP form labels + intent field + score output, and error-aware empty states for ICP/Campaigns/Leads.
- Campaigns menu remains hidden until the owner enables the module (production data change).
- Validation: 343 unit tests, 13 TiDB integration tests, type-check and build pass. Awaiting owner approval to deploy.


## Dedicated ICP module (Option 2) - 2026-12-14

- Implemented and tested locally (353 tests, 13 integration, build pass): shared module registry with `icps`, sidebar without the company alias, ICP APIs guarded by module `icps`, discovery rejects ICP ids when the module is disabled, ICP page fails closed with a restriction view, and a tested backfill planner/script.
- NOT executed: `node scripts/backfill-icp-module.js --tenant https-medhavya-com --execute` (owner approval).
- NOT deployed. See `docs/ICP_MODULE_ACCESS_CONTROL_REPORT.md`.


## UI/UX corrective pass (2026-12-14)

- ICP form: explicit high-contrast labels, distinct Target vs Excluded industry headings, live `NN/100` score badge with accessible range, list names no longer truncated, icon actions labelled.
- Documented in `docs/UI_UX_COMPLETE_AUDIT_REPORT.md`, `UI_UX_CORRECTIVE_IMPLEMENTATION_REPORT.md`, `UI_VISUAL_ACCEPTANCE_TEST_REPORT.md` (NOT EXECUTED - needs owner session) and `UI_COMPONENT_STYLE_GUIDE.md`.
- Validation: 354 tests, type-check, build pass. NOT deployed.


## UI root-cause fix (2026-12-14)

- Shared Label component dropped its children; fixed in `components/ui/label.tsx` and browser-verified on an isolated scratch-DB environment (9/9 ICP labels visible, slider 40 -> 75 updates, screenshot tmp/icp-ui.png).
- NOT deployed. Next: deploy after approval, then run the full page matrix in Playwright.


## Shared component regression (2026-12-14)

- Permanent Label tests added (`components/ui/label.test.tsx`, 4 tests: children, attribute forwarding, className merge, not visually hidden); vitest now includes component `.test.{ts,tsx}`. All other shared UI primitives scanned - no further missing-prop-forwarding defects. 358 tests pass.
- Remaining: recreate the isolated scratch-DB browser environment and run the full page matrix (Super Admin + Company pages, 5 viewports, dark/light), plus the ICP edit/save/approve/re-approval browser workflow. The method is proven (9/9 labels visible, slider 40 -> 75).


## Evidence Auto-Fill progress (2026-12-14)

- DONE: deterministic extraction engine `lib/ai/evidence-extract.ts` (labelled fields, date parsing that refuses ambiguous formats, budget/currency, explicit-vs-listing demand, withdrawn flag, conflict detection, excerpts, verified/inferred/missing/conflict classification) with 7 tests in `lib/ai/evidence-extract.test.ts`.
- DONE: `POST /api/v1/research/evidence/extract` - tenant-guarded, rate-limited, validates pasted text (20-50k chars) and an optional HTTPS source URL (stored only, never fetched), returns the extracted fields + auto-filled/review lists.
- NEXT: wire the Auto-Fill section into `components/discovery-workbench.tsx` (paste text, call the API, remount the Evidence form with extracted defaults), add PDF/DOCX/TXT/URL import with SSRF + size limits, ICP selection auto-population, qualification display, then the isolated Playwright browser test and the docs (EVIDENCE_AUTO_FILL_IMPLEMENTATION_REPORT / ACCEPTANCE_REPORT / AUTOMATED_REQUIREMENT_DISCOVERY_REPORT).
- Baseline now 365 tests (358 + 7 new); type-check passes. Not deployed.


## Evidence Auto-Fill - Phase 1 frontend (2026-12-14)

- DONE: `EvidenceAutoFill` panel above the Evidence form (`components/discovery-workbench.tsx`): requirement text, optional HTTPS source URL, Extract and Auto-Fill button, loading/error/Retry, extraction summary with excerpts + verified/inferred/missing/conflict indicators, and Apply to Evidence form. Empty fields are filled; existing values are preserved unless "Replace values I already entered" is checked; checkboxes only set when true; source authorization + approval stay manual.
- Not done yet: ICP selector auto-population in the Evidence tab, qualification preview, PDF/DOCX/TXT/URL import, local-AI extraction, browser acceptance test, production build, deployment.
- Validation: type-check passes; 365 tests pass (backup of the pre-change workbench at tmp/discovery-workbench.before-autofill.tsx).


## Evidence Auto-Fill complete - Phase 1-9 (2026-12-14)

- DONE: approved-ICP auto-population (approved profiles only, empty fields only, ICP version recorded), qualification preview with score/reasons/missing/duplicates, TXT/PDF/DOCX/CSV import, SSRF-safe authorized HTTPS URL import, optional local Ollama extraction with verbatim grounding and deterministic-wins merge, and an authorized RSS/Atom/JSON requirement-feed reader with manual review.
- Security: tenant/permission guards, per-tenant/per-user rate limits, HTTPS-only SSRF protection, prompt-injection fencing, manual source authorization and approval preserved, JSON `401` for unauthenticated APIs. Middleware fix included.
- Validation: type-check passed; 390 unit tests passed / 1 opt-in Ollama test skipped; the opt-in test passed separately with `qwen2.5:3b`; 13 isolated TiDB integration tests passed; production build 58/58 pages; browser acceptance 21/21 on a clean scratch database.
- Evidence: `docs/EVIDENCE_AUTO_FILL_IMPLEMENTATION_REPORT.md`, `docs/EVIDENCE_AUTO_FILL_ACCEPTANCE_REPORT.md`, `docs/AUTOMATED_REQUIREMENT_DISCOVERY_REPORT.md`, `docs/EVIDENCE_AUTOFILL_BROWSER_RESULTS.json`, `docs/evidence-autofill/`.
- No migration and no paid API spend. Not verified live: a real third-party requirement feed (owner authorization) and authenticated production verification (owner session).
- Next: commit and deploy this validated release, verify production health/ready, then obtain the owner feed authorization and ICP approvals.

## Deployment (2026-12-14)

- Commit `2c9275c`; deployed `dpl_93YRMkTdLCqJY5zmYxFcBVrwDqGg` (production READY, 1m 20s build) and aliased to `https://ai-lead-generation-lac.vercel.app`.
- Post-deploy checks: `/api/health` 200, `/api/ready` 200 (`database ok`, 8 ms), `/auth/signin` 200, `/` 200, and an unauthenticated `POST /api/v1/research/evidence/extract` returned the intended JSON `401 UNAUTHENTICATED` (confirming the new route and middleware fix are live).
- Rollback target: the previous production deployment. No migration to reverse.
- Remaining owner actions: authorized requirement feed(s), approval of the six Medhavya ICP drafts, an owner session for authenticated production verification.


## Smart Discovery - one-click Research simplification (2026-12-15)

- DONE: Smart Discovery is the default Research experience (approved ICP selection, ICP-defaulted location, maximum results, Find Customers with AI). The full previous workbench, sources, schedules and history are preserved under Advanced settings.
- DONE: authorized feed URLs are saved per tenant, reused automatically, explicitly authorized, revocable and audited. Retrieved entries are filtered by the existing engine (ICP products, industries, location, keywords, exclusions, intent, dates, source type), with rejected entries and reasons kept.
- DONE: relevant entries become unapproved evidence drafts with excerpts and missing-field lists; qualification cards show buyer, product, ICP, location, closing date, score, intent evidence, source, missing data and review status; results are split into verified requirements and inferred potential customers.
- DONE: owner approval (explicit source authorization), rejection, batch reject and CRM acceptance reuse the existing approval, capacity, duplicate and audit paths. Bounded async runs show stages, progress, cancel, retry, idempotency and INR 0 usage/cost.
- Validation: type-check; 397 unit tests (1 skipped opt-in Ollama); 13 isolated TiDB integration tests; build 58/58 pages; Smart browser acceptance 11/11; Evidence Auto-Fill regression 21/21. Evidence: `docs/SMART_DISCOVERY_ACCEPTANCE_REPORT.md`, `docs/SMART_DISCOVERY_BROWSER_RESULTS.json`, `docs/smart-discovery/`.
- NOT deployed (awaiting owner approval). Owner actions remain: approve Medhavya ICP drafts, provide an authorized live requirement feed, production owner session.

## Smart Discovery feed extraction fix (2026-12-15)

- FIXED: buyer organizations embedded in feed prose (for example "Health and Family Welfare Department Kerala") are now extracted from bounded source spans, and structured buyer metadata (`<buyer>`, `<organization>`, JSON `organization`, ...) is read by the feed parser. Collapsed feed lines are re-split before labels so values no longer swallow the rest of an entry.
- FIXED: rejection reasons are no longer masked by "missing organization". The qualification engine's reason (product, industry, location, excluded keyword, expired, withdrawn, minimum score, ...) is primary; missing organization is a secondary note, and becomes primary only when the entry is otherwise eligible.
- FIXED: staged workflow - cheap relevance pass first, then a bounded grounded local-Ollama attempt (max 1 entry, 20 s budget) only for promising entries, validated against source excerpts; deterministic values always win and the worker failure path stays explicit.
- Validation: type-check; 402 unit tests (1 skipped opt-in Ollama); 13 TiDB integration tests; build 58/58 pages; Smart browser acceptance 11/11 with production-like fixtures; Evidence Auto-Fill regression 21/21. Report: `docs/SMART_DISCOVERY_FEED_EXTRACTION_FIX_REPORT.md`.
- NOT deployed. Owner action: re-run the live FreeTender feed after deployment and confirm whether it supports keyword parameters or additional pages.

## Smart Discovery corrective release (2026-12-15)

- Released corrective commit `ede3afe` as `dpl_7qjUzQt8rHsAGY18QUjhpwEuAv9r` (production READY) at `https://ai-lead-generation-lac.vercel.app`; rollback target `dpl_9EdsrEJkiTMheBaezwedNinfN7iA` (commit `8afb84a`).
- No database migration or configuration change; no paid API calls, campaigns or customer communications.
- Smoke tests: health 200 (`ede3afe`), ready 200 (`database ok`), `/research` 307 to sign-in, `/auth/signin` 200, unauthenticated `/api/v1/research/discovery` 401 JSON.
- Owner next: run the authenticated live FreeTender search and verify organization extraction, distinct rejection reasons and qualification; confirm whether the feed supports keyword parameters or extra pages.

## Live production investigation - Smart Discovery (2026-12-15)

- VERIFIED: production serves ede3afe (dpl_7qjUzQt8rHsAGY18QUjhpwEuAv9r); both production aliases point to it; health 200 and ready 200.
- FINDING: no Smart Discovery run exists after the corrective deployment. The newest run (cc55a7f5, 03:01:17Z) predates the 03:29Z deployment, so the reported "missing organization" result came from the pre-fix build. The owner should hard-refresh and rerun.
- FINDING: the live FreeTender feed (authorized URL, 50 items) is hardware/consumables/medical procurement. No ERP, CRM, inventory, custom software, website, AI automation, document AI or IT outsourcing requirement is present. Zero qualified leads is the correct outcome for this source; the limitation is reported, not worked around.
- FIXED from live data: the "Buyer · Country · Sector · Closes date" description format is now parsed for organization and closing date; all 50 live entries extract both. Rejected-entry diagnostics now include score, product, extraction method, reasons and source link; the dashboard labels a previous run when a new attempt did not complete.
- Validation: type-check; 403 unit tests (1 opt-in skipped); 13 TiDB integration tests; build 58/58 pages; Smart browser 11/11. Report: docs/SMART_DISCOVERY_LIVE_PRODUCTION_FIX_REPORT.md.
- RELEASED 2026-12-15 as `dpl_Ca5pVSpePuMmY79g4FzeP9LM1RCq` (commit `c21d76c`), aliased to https://ai-lead-generation-lac.vercel.app; rollback target `dpl_7qjUzQt8rHsAGY18QUjhpwEuAv9r`. No migration or configuration change. Smoke tests: health 200 (`c21d76c`), ready 200 (`database ok`), `/research` 307 to sign-in, unauthenticated discovery API 401 JSON.

## Business discovery completeness - milestone 1 (2026-12-15)

Completed this milestone:
- Unified business context resolver (`lib/business-context.ts`) combining company profile, industry, website, description, target segments/locations/sizes, catalogue, services, properties, sales objectives, approved ICPs, authorized sources and derived policies (markets, delivery, contract types, currencies, languages, remote). Read-only API: `GET/POST /api/v1/business-context`.
- Deterministic business setup suggestions (`lib/business-suggestions.ts`) previewed on `/company` with a completeness checklist and apply-to-form (nothing saves until the owner presses Save profile). No value is invented; ICP-side suggestions are clearly marked.
- Smart Discovery now consumes `planningSignals` from the resolver: company context shapes queries but never relaxes the hard keyword filter.
- Fixed the confirmed product-matching defect: stop words such as "and" no longer count as product matches (`productTokens`), full-phrase matching unchanged.

Validation: type-check; 412 unit tests (1 opt-in Ollama skipped); 13 TiDB integration tests; build 58/58 pages; Smart browser 12/12 (includes the AI Business Setup step); Evidence Auto-Fill 21/21.

Reports: `docs/COMPANY_BUSINESS_CONTEXT_INTEGRATION_REPORT.md`, `docs/DISCOVERY_MATCHING_ACCURACY_REPORT.md`, `docs/AI_AGENT_INSTRUCTIONS_AND_ASSIGNMENTS.md`, `docs/GLOBAL_SOURCE_REGISTRY.md`, `docs/DOMESTIC_INTERNATIONAL_SEARCH_STRATEGY.md`.

Next milestones (not done, in priority order):
1. DONE: remote delivery (`Search.remote`), domestic/international/both market scope and opportunity-type selection in Smart Discovery, with unit tests.
- 2. DONE: collapsible product/service catalogue cards. Remaining: visible labels and logical grouping for every compact field; optional local-Ollama description polishing with grounding.
- 3. Route the remaining agents (qualification, email, research, orchestrator) through the business context resolver.
- 4. Official structured source connectors (TED, Contracts Finder, CanadaBuys, AusTender) and marketplace APIs only after owner authorization; metadata source registry module.
- 5. Proposal preparation agent and the approved sales workflow.
- 6. DONE: tender demand verbs ("supply/purchase of") recognized. Remaining: active-notice vs contract-award classification.

RELEASED 2026-12-15 as `dpl_QmyP9zLU2GgmPoqQ6aphpxc5sjrT` (commit `d348d37`), aliased to https://ai-lead-generation-lac.vercel.app; rollback target `dpl_Ca5pVSpePuMmY79g4FzeP9LM1RCq`. Smoke tests: health 200 (`d348d37`), ready 200 (`database ok`), `/research` 307 to sign-in, unauthenticated discovery and business-context APIs 401 JSON.

## Global business discovery - next phase (2026-12-15)

- DONE: official EU TED connector (`lib/ted.ts`, `POST /api/v1/research/ted`, Smart Sources panel) using the openly accessible Search API (no key). Live probe HTTP 200 with 27,894 matching notices; award/corrigendum/active notices separated; query built only from approved keywords with optional CPV and dates.
- DONE: TED added to the source registry as verified and integrated; other official sources remain documented-not-integrated or authorization-required until their access is checked live.
- DONE: git sync verified (local and remote `cc8c4b5` before this milestone; no force push; no secrets tracked).
- NOT DONE: marketplace connectors (owner API credentials required), proposal preparation agent, full agent routing through the business context resolver, metadata source registry module.
- Validation: type-check; 423 unit tests (1 opt-in skipped); 13 TiDB integration tests; build 58/58 pages; Smart browser 12/12.
- NOT deployed: owner approval required. Report: docs/GLOBAL_BUSINESS_DISCOVERY_COMPLETION_REPORT.md.

## TED release and proposal preparation (2026-12-15)

- RELEASED: EU TED connector deployed 2026-12-15 as `dpl_DuKs6c8ExY8E2kfBppHvnnKfTh7v` from commit `25ec46e`, aliased to https://ai-lead-generation-lac.vercel.app; rollback target `dpl_QmyP9zLU2GgmPoqQ6aphpxc5sjrT`. No migration or config change. Smoke tests: health 200 (`25ec46e`), ready 200 (`database ok`), `/research` 307 to sign-in, unauthenticated TED and discovery APIs 401 JSON. The proposal module (`f91826a`) was committed after this deployment and is NOT part of it; it awaits a separate release.
- VERIFIED LIMITATION: TED is available through the Sources panel of Smart Discovery, but it is NOT yet wired into the main Find Customers run (its notices are not sent into the smart evaluation pipeline). Notices are displayed for manual review only. This is the next integration milestone.
- DONE: `lib/ai/proposal.ts` - deterministic proposal preparation from approved catalogue data and one reviewed opportunity (requirement summary, matched capabilities with evidence, solution, scope from catalogue features, eligibility split into source/declared/not established, buyer questions, next action, human-approval disclaimer) with 4 tests.
- PENDING: additional official procurement sources (Contracts Finder, Find a Tender, CanadaBuys, SAM.gov, AusTender, GeBIZ, GeM/CPPP), agent routing through the business context resolver, proposal API/UI, live business acceptance.

## Unified multi-source Smart Discovery (2026-12-15)

- DONE: EU TED now feeds the main Find Customers workflow for International/Both markets - the client retrieves TED notices (official open API), normalizes buyer/country/closing date/CPV into the existing entry shape, and the server validates the official source before running the SAME extraction, matching, qualification, expiry and duplicate pipeline. No second engine, no notice-link fetching.
- DONE: reusable bounded source orchestration (`lib/ai/source-orchestration.ts`) with concurrency, per-source timeout, shared cancellation, partial failures and per-source outcomes; a failed source never erases another's results.
- DONE: runtime source registry (`lib/discovery-source-registry.ts`) with 30+ sources, honest statuses, filters and tenant runtime state (saved feeds, last retrieval) exposed read-only via `/api/v1/research/source-registry`.
- DONE: buyer industry is only a rejection when the source states one; unknown industry is reported as missing, not a mismatch (foreign notices).
- DONE: proposal preparation module (`lib/ai/proposal.ts`) with 4 tests. API/UI integration pending.
- Validation: type-check; 435 unit tests (1 opt-in skipped); 13 TiDB integration tests; build 58/58 pages; Smart browser 13/13 (includes international TED workflow).
- NOT deployed: this milestone awaits owner approval. The TED release (`dpl_DuKs6c8ExY8E2kfBppHvnnKfTh7v`) remains the latest deployment.
- NEXT: Contracts Finder / Find a Tender / CanadaBuys connectors, proposal API/UI, routing all agents through the business context resolver, authenticated live-source qualification.

## Unified multi-source release (2026-12-15)

- RELEASED: `dpl_D2JaYnR4ecUToyChmFn6LrXDCYiQ` (commit `7160461`) at https://ai-lead-generation-lac.vercel.app; rollback target `dpl_DuKs6c8ExY8E2kfBppHvnnKfTh7v`. No migration or config change. Smoke tests: health 200 (`7160461`), ready 200 (`database ok`), `/research` 307 to sign-in, source-registry/TED/discovery/business-context APIs 401 unauthenticated.
- Final status and remaining owner dependencies: `docs/FINAL_GLOBAL_BUSINESS_DISCOVERY_ACCEPTANCE_REPORT.md`.
- NOT DONE: UK Contracts Finder / Find a Tender / CanadaBuys connectors, proposal API and UI, routing all agents through the business context resolver, live authenticated business acceptance.

## Direct business and website discovery (2026-12-15)

- DONE: four business opportunity modes (`lib/ai/opportunity-mode.ts`): explicit buyer requirement, potential business customer, website improvement prospect, international outsourcing opportunity. Shown on the Smart candidate card; a website problem stays a signal, never buying intent. 3 unit tests.
- AUDITED: Places (not enabled, paid), Apollo/Hunter (paid credits), PageSpeed (needs key), website review/feeds/TED/inbound/CSV (verified, zero cost).
- Reports: docs/DIRECT_BUSINESS_DISCOVERY_IMPLEMENTATION_REPORT.md, docs/WEBSITE_CUSTOMER_DISCOVERY_ACCEPTANCE_REPORT.md, docs/INTERNATIONAL_PRIVATE_CLIENT_DISCOVERY_REPORT.md.
- Validation: type-check; 438 unit tests (1 opt-in skipped); production build run for this commit; browser suite not rerun for the label-only change.
- NOT deployed: subsequent release awaits owner approval. Owner actions: enable Places with budget or provide an authorized directory feed, provide a PageSpeed key, marketplace API credentials.

## Open-data business discovery pilot (2026-12-15)

- DONE (live): Overture Maps Places release 2026-11-18.0 queried with bounded DuckDB (Noida/Greater Noida box, locality filter, LIMIT 20, 2 threads/1 GB). 20 real business records retrieved with name, category, website, confidence, provenance (meta/Microsoft); no personal contact data selected.
- DONE (live): bounded website probe of 5 businesses - 4 reachable HTTPS sites, 1 confirmed HTTP 500 (WordPress error). Keyless PageSpeed returned 429 daily-quota errors for all five, so no performance/usability score is claimed; a PageSpeed key or local Lighthouse is required.
- NOT DONE: Overture is not yet registered in the runtime source registry or executed by the Smart orchestration (DuckDB is a local Python tool; intended home is the existing local worker). Dynamic ICP-driven category planning, local AI explanation and UK Contracts Finder remain queued.
- Validation: no application code changed; last validated state 8231ac9 (438 unit tests, build 58/58, 13 integration). Authenticated browser suite not rerun for this milestone.
- Report: docs/OPEN_DATA_BUSINESS_DISCOVERY_ACCEPTANCE_REPORT.md. Additional spend: INR 0. Nothing deployed.

## Overture local worker connector (2026-12-15)

- DONE: `overture.places` job handler in the existing local worker; `scripts/overture_places.py` connector (validated JSON input, bbox <= 2 degrees, max 20 records, 2 DuckDB threads, 1 GB memory, parameterized SQL, structured errors, organization-level fields only - no emails/phones).
- DONE (real execution): job `c26c46da-c3c2-4786-8f8e-9c1d189f35d6` completed in the actual worker; tenant-scoped ResearchRun `e0579072-9a01-4c02-8f50-288667fb8e34` with 10 real Noida records, release 2026-11-18.0, provenance meta/CDLA-Permissive-2.0 and attribution. Timeout path verified with a 5 s job that failed cleanly.
- Validation: type-check; 441 unit tests (1 opt-in skipped); build 58/58 pages.
- NOT wired into the Smart Discovery UI yet (out of this task's scope) and NOT deployed. Report: docs/OVERTURE_WORKER_IMPLEMENTATION_REPORT.md.

## Overture tenant job API (Task 2, 2026-12-15)

- DONE: `POST/GET /api/v1/research/overture-jobs` and `GET/PATCH /api/v1/research/overture-jobs/[id]` - tenant identity only from server auth context (client tenantId rejected), `research` module + `leads:write/read`, subscription gate, strict bounded validation (bbox span <= 2 deg, max 20, safe categories, release format, 5-120 s timeout, explicit `authorized:true`), approved-ICP check when icpIds supplied, HTTP 202 without waiting for DuckDB.
- DONE reliability: Idempotency-Key + logical-request fingerprint dedupe inside the per-tenant capacity lock (same key different params = 409), plan `dataSourceDaily` quota reservation (cancelled jobs release), maxAttempts 2, 30-minute queued-job expiry reported as `expired`, cooperative cancellation (worker polls the row, kills Python, conditional completion updates), offline queueing with honest `worker.online`, sanitized errors, no fabricated progress. Cloud drain still cannot claim `overture.places` (shared constant).
- DONE registry: `overture_places` verified/free/local-worker open data with attribution and licensing; source-registry API layers tenant last retrieval and actual workerOnline separately from connector status.
- DONE (API-level acceptance, isolated tenant, real worker loop, 24/24): unauthenticated 401, tenantId spoof 400, 202 in ~2 s, idempotent duplicate, cross-tenant GET/PATCH 404, job `c5a45387` completed with 10 real Noida records in ResearchRun `c1777f69` (release 2026-11-18.0, meta/CDLA-Permissive-2.0, no contact data), running job cancelled and stayed cancelled, 5 s-timeout job failed after 2 attempts, Ollama `qwen2.5:3b` inference still completed through the same worker.
- Validation: type-check; 449 unit tests (441 baseline + 8 new, 1 opt-in skipped); 13 TiDB integration tests; build 58/58 pages. Additional spend INR 0.
- NOT wired into Smart Discovery UI (next milestone) and NOT deployed. Report: docs/OVERTURE_JOB_API_ACCEPTANCE_REPORT.md.

## Overture in Smart Discovery (Task 3, 2026-12-15)

- DONE: Find Customers with AI now plans Overture from selected approved ICPs (curated resolvable locations incl. Noida; unresolved locations show a configuration message, coordinates never invented), enqueues via the Task 2 API with a deterministic idempotency key, and continues cloud sources (feeds/TED/evidence/inbound) independently. Government/freelance/contract-only searches never enqueue directory prospects.
- DONE: server merge action (`smart-overture-merge`) normalizes completed ResearchRun records to inferred `business` drafts (explicit always false), evaluates with the run's stored profile/search, dedupes vs CRM + existing candidates, appends pending-review candidates/drafts to the same run (idempotent per run; job id persisted on the run so reopening resumes polling without duplicate jobs). Cloud results preserved on Overture failure/cancel/expiry.
- DONE UI: real status panel (queued / waiting for local worker / running / completed / failed / cancelled / expired, elapsed time, worker-online state, record counts, release + attribution, start-the-worker instructions, Cancel button) and candidate cards showing category, website, matched product/ICP chips, score, mode label, release/provenance/confidence, match reasons and a human-review next action. No fabricated progress; nothing auto-imported to CRM.
- DONE (browser acceptance 9/9, isolated tenant + real worker): gov-only no-enqueue, queued-while-offline, duplicate reuse, cross-tenant 404, completion with 18/20 records qualified into run `27e026a5` (job `d84a6e00`, ResearchRun `c33c8077`, release 2026-11-18.0), pending human review, reopen without duplicate, UI cancellation. Existing Smart Discovery browser suite regression 13/13 (feed + TED preserved).
- Validation: type-check; 459 unit tests (449 baseline + 10 new); 13 TiDB integration tests; build 58/58 pages. Spend INR 0.
- NOT deployed. Next: Task 4 full category/location mapping. Report: docs/OVERTURE_SMART_DISCOVERY_ACCEPTANCE_REPORT.md.

## Master directive execution (2026-12-15)

- Canonical tracker: `docs/MASTER_COMPLETION_TRACKER.md` (M01-M30 statuses with evidence). M01 LIVE_VERIFIED (Task 3, commit `5a959e0`).
- M02 DONE (live-verified): dynamic planning expanded - all-10-industry Overture category matrix, 39 curated city boxes including international, multi-location bounded plans (max 3 jobs, domestic home-country filter), qualification engine now splits comma-separated target locations. Browser suite 10/10 including Noida+Delhi multi-location merge and UI cancellation (PATCH 200). 463 unit tests.
- NEXT TASK: M08 UK Contracts Finder connector (verify official OCDS API live, integrate into Smart orchestration).

## UK procurement connectors (M08+M09, 2026-12-15)

- DONE: UK Contracts Finder OCDS connector (`lib/contracts-finder.ts`, `POST /api/v1/research/contracts-finder`, Smart orchestration + manual panel search). Official endpoint verified live; no server-side keyword filtering exists (verified), so bounded cursor-page scan with client-side keyword/CPV filtering, active tenders + amendments only, awards excluded.
- DONE: UK Find a Tender OCDS API 1.0 connector (`lib/find-tender.ts`, `POST /api/v1/research/find-tender`, Smart orchestration). Legacy /api/2/releases is 404 (verified); per-stage passes used because comma-joined stages return zero (verified). Live acceptance returned real active notices with GBP values/deadlines/canonical URLs.
- DONE: buyer+title dedupe across UK sources before qualification; registry entries marked verified with honest limitations. Smart browser regression 13/13 with both sources live in the international step.
- NEXT TASK: M10 CanadaBuys access verification, then M03 Lighthouse.

## CanadaBuys connector (M10, 2026-12-15)

- DONE: official open-data CSV connector (`lib/canadabuys.ts`, `POST /api/v1/research/canadabuys`, Smart orchestration for international markets). Live-verified: scanned 990 open notices, keyword matches with buyer/deadline/classification/region + canonical URLs; no value column in source (values stay unknown); contact columns never selected and emails redacted from descriptions.
- NEXT TASK: M03 local Lighthouse website intelligence.

## Proposal API/UI (M20) + Ollama verification (M04), 2026-12-15

- DONE M20: proposal engine extended (deliverables, timeline, budget assumptions, risks - all source-grounded); `POST /api/v1/research/proposals` for approved/in-CRM candidates only (pending → 409), audited, nothing persisted/sent; Smart review panel gains "Prepare proposal draft" with structured sections and locally editable draft text. API acceptance ALL PASS.
- DONE M04: live Ollama grounded extraction through the discovery workflow (`qwen2.5:3b` connected run with structured JSON; deterministic fallback with honest notice when the gateway wait elapses). Fixed chat model selection to never pick embedding-only models (unit-tested).
- NEXT TASK: M27 international live acceptance.

## International acceptance + registry/agent/setup docs (2026-12-16)

- DONE M27: London Overture job `00c2d821…` completed via authenticated API + local worker (10 real records, BrightQuery/CDLA provenance, release 2026-11-18.0, no contact data). UK procurement live (M08/M09), CanadaBuys live (M10).
- DONE M16: runtime registry now exposes per-source connectivity, workerRequired, dataRetention and aiProcessing (definitions + runtime states, unit-tested); registration never implies working integration.
- DONE M17: agent instructions §6 contracts for 16 logical roles verified against code.
- DONE M25: `docs/LOCAL_WORKER_DISCOVERY_SETUP.md` unified Windows setup; `docs/OWNER_EXTERNAL_DEPENDENCIES.md` exact owner actions for blocked sources (GeM/CPPP, SAM.gov key, marketplaces, deployment approval).
- NEXT TASK: M29 final regression sweep, then M30 deployment on owner approval.

## Production release + audit completion (2026-12-16)

- DEPLOYED: commit `44159fe` → `dpl_evtgSgEtGvEbWmKqbPxeFeDgpdGT` (Ready). Health 200 `version: 44159fe`, ready db ok, discovery/source-registry/overture/contracts-finder/find-tender/canadabuys/website-jobs/proposals all 401 unauthenticated. Rollback target `dpl_DuKs6c8ExY8E2kfBppHvnnKfTh7v`. No migration (no prisma changes since `7160461`).
- Artifact: `docs/FINAL_RELEASE_REPORT.md`.
- Post-deploy audit commit (NOT deployed, needs new approval): agents consume the business-context resolver (qualification/research/email/orchestrator prompt lines + normalized objectives, string-form objectives supported); browser suite now proves approve→proposal→CRM (11/11); email draft generated live via Ollama worker (nothing sent); ICP plan-difference unit test.
- NEXT TASK: owner authenticated production acceptance, then approval to deploy the audit commit.

## Final release deployed (2026-12-16)

- COMMIT `8d5499a` DEPLOYED (`dpl_gdLF2gmb3sjBQDGbRW4cCYCSxG2e`, Ready): health version `8d5499a`, ready db ok, all protected APIs 401 unauthenticated. Rollback: `dpl_evtgSgEtGvEbWmKqbPxeFeDgpdGT`.
- Discovered-business Lighthouse verified (HetvikSoftSolutions: Performance 64, Accessibility 73, SEO 92 via API+worker).
- Owner guides: `docs/OWNER_EXTERNAL_DEPENDENCIES.md` (step-by-step configuration incl. SAM.gov/Upwork/Freelancer/GeM/CPPP) and `docs/OWNER_TESTING_GUIDE.md` (production walkthrough with exact URLs/settings).
- NEXT TASK: owner authenticated production walkthrough; externally blocked milestones tracked in MASTER_COMPLETION_TRACKER.

## Production Overture visibility investigation (2026-12-16)

- Read-only prod audit: tenant `https-medhavya-com` ACTIVE Enterprise, worker `ShivajiTiwari-26848` online with fresh heartbeat (correct tenant mapping), Business Website Development ICP approved v2, subscription ACTIVE - but **zero** overture jobs/runs after deployment (last Smart run 2026-12-15, pre-deploy; ICP approved 02:46Z and screenshot taken before any post-deploy Find click).
- Confirmed config blockers for merge once clicked: approved profile products = [Custom CRM and ERP] (no overlap with the v2 ICP products) and profile sources exclude `business` - every directory record would be rejected (no product match / source disabled). Owner fix: Advanced settings → Profile → include the ICP products + Direct business source → re-approve profile.
- UI fix committed, NOT deployed: persistent Overture/worker status line on Smart Discovery (from runtime registry, refreshed 30s) + explicit configuration warning naming the exact profile fixes. Browser suite 11/11 on scratch. Deploy requires owner approval.

## Local Lighthouse website intelligence (M03, 2026-12-15)

- DONE: `website.lighthouse` job on the existing local worker (`scripts/lighthouse_probe.mjs`, lighthouse 13.8, Playwright Chromium discovery, mobile form factor). Strict guards: HTTPS public URLs only, no embedded credentials or non-standard ports, DNS must resolve only to public addresses, private/reserved ranges blocked (unit-tested), bounded timeouts, Chrome always killed, DB cancellation polling with heartbeat renewal.
- DONE: tenant API `POST /api/v1/research/website-jobs` (202, dedupe pending/running per URL, dataSourceDaily quota, 30-min expiry, 1 attempt) + tenant-scoped `GET /api/v1/jobs/[id]` returning the linked `website_lighthouse` ResearchRun observation. Cloud drain cannot claim the job type.
- DONE UI: Smart candidate cards with public HTTPS websites get a "Check website (local Lighthouse)" action showing Performance/Accessibility/Best Practices/SEO scores, LCP/TBT/CLS/TTFB, failing audits and fetched timestamp - always labeled observation-only, never buying intent.
- Live acceptance: example.com analyzed through API+worker (Performance 100, Accessibility 96, Best Practices 100, SEO 80; LCP 915ms); private-IP and plain-HTTP enqueue attempts rejected 400. Additional spend INR 0 (no PageSpeed key).
- NEXT TASK: M04 structured Ollama business intelligence verification in the discovery workflow, then M20 proposal API/UI.

## Website intelligence before final qualification (2026-12-16)

- Task 1 DONE: opportunity-type source filtering. Tender-feed origins
  (`freetender.net`, TED, Contracts Finder, Find a Tender, CanadaBuys) are no
  longer retrieved for searches whose opportunity types exclude government
  sources (client skip + notice), and a server pre-filter drops any such entry
  with the accurate `source disabled` reason. Government/contract/freelance
  and unrestricted searches unchanged (unit-tested).
- Task 2 DONE: the Overture merge now runs website intelligence BEFORE final
  qualification using the existing `website.lighthouse` jobs/worker/Ollama
  pipeline: preliminary hard-filter screen -> <=5 eligible HTTPS candidates ->
  `website_pending` stage (12-min bound) -> bounded grounded Ollama ->
  final evaluation at the approved threshold -> human review. No new modules
  or queues.
- Task 3 DONE: observations are factual only and are attached via
  `applyWebsiteObservation` WITHOUT entering scoring text; a regression test
  proves the audit boilerplate can no longer manufacture relevance/product
  points (caught during implementation). Records stay `inferred`.
- Task 4 VERIFIED: pilot bounds - 10 directory records (maxResults), <=5
  websites, bounded local AI, existing quotas/timeouts/cancellation, INR 0.
- Task 5 DONE: preliminary score, website observation, AI explanation, final
  score, effective threshold and exact rejection reasons all displayed;
  threshold not lowered.
- Evidence: `docs/WEBSITE_INTELLIGENCE_ACCEPTANCE_REPORT.md`; unit 498 pass,
  type-check/build clean, browser suites 13/13 + 11/11 + 2/2 (real Lighthouse
  executed in-merge on the scratch DB).
- NOT deployed (owner approval required). Production worker last heartbeat
  2026-12-16T06:01:24Z - restart after deploy.
- NEXT TASK: owner-approved deploy of this commit, worker restart, then the
  bounded production acceptance (Direct+Website, Domestic, Noida, limit 5,
  threshold 60) compared against run `1ecca128`.

## Deployment + bounded production acceptance (2026-12-16, owner-approved)

- Commit `b99ec87` DEPLOYED to Vercel as `dpl_BrkyXsgmjFqWgycjQYLA7gQQCKX7`
  (https://ai-lead-generation-lac.vercel.app): health 200 `version: b99ec87`,
  environment production, ready db ok, all protected APIs 401 unauthenticated.
  Rollback target: previous healthy production `f03397c` =
  `dpl_DnYWqYttvSuxhyUr6uKedZK7djgo` (no migration/env changes).
- Production worker restarted as `ShivajiTiwari-prod-restart` for tenant
  `https-medhavya-com`: continuous heartbeat renewed (~every 46s), ageSec
  single digits, ollamaReachable true. Legacy worker rows are stale.

## Owner action: bounded production acceptance (authenticated session required)

Run against production � ICP Business Website Development v2, Domestic,
location Noida, opportunity types Direct customers + Website prospects,
max results 5, effective threshold 60 � and compare to baseline run
`1ecca128` (30 scanned: 20 tender `location`, 8 `minimum score`, 2
`no product match`, 0 qualified, 1 AI call, INR 0):

1. Sign in as the Medhavya owner on https://ai-lead-generation-lac.vercel.app.
2. /research ? Business Website Development v2 ? Domestic ? Direct +
   Website prospects ? location Noida ? limit 5 ? Find Customers.
3. Verify: only Noida jobs enqueued (no freetender.net/government tenders);
   panel Queued?Running?Completed; local `website.lighthouse` jobs execute;
   candidates carry real website observations before final scoring;
   preliminary ? final score line; exact rejection reasons; effective
   threshold 60 in header; threshold NOT lowered; no fabricated leads;
   human approval before any CRM import.
4. Confirm worker heartbeat stays fresh during processing and spend stays INR 0.

## Limitation (by design, not incomplete)

Website observations are display-only for human review and never enter the
scoring/evidence text, so completing an audit does not increase the score
and businesses without relevant problems are not promoted � the intended
Task 3 behavior. What remains is the owner's authenticated production
demonstration above (I cannot run it: owner credentials are rotated and no
production records may be created or real sends made without approval).

## Smart Discovery reuse fix + credential exposure (2026-12-16)

- DONE: result-reuse defects fixed (run dedup staleness + pipeline version,
  merge resume for pre-website intelligence entries, one-shot Retry) - see
  `docs/SMART_DISCOVERY_REUSE_FIX_REPORT.md`. Verified: type-check/build
  clean, 498 unit tests, browser 13/13 + 11/11 + 2/2 on a fresh scratch DB.
- SECURITY: the exposed TiDB credential is treated as compromised. Rotation
  procedure ready in `docs/CREDENTIAL_ROTATION_PROCEDURE.md`; NOT rotated
  (owner approval required). Never print connection strings in logs.
- NEXT TASK: owner-approved deploy of the fix commit, then the bounded
  production acceptance (Direct+Website, Domestic, Noida, limit 5,
  threshold 60); owner-approved credential rotation.

## Owner acceptance template - website intelligence + evidence-based scoring (2026-12-16)

Authenticated owner test (production, after the separately approved scoring
release; nothing here is auto-executed):

Config: ICP Business Website Development v2 -> Market Domestic -> Location
Noida -> Opportunity types Direct customers + Website prospects -> Maximum
results 5 -> Effective threshold 60.

Record ACTUAL values only - do not fill in expected numbers:

| Field | Actual |
|---|---|
| Run id / effective threshold shown | |
| Overture job id(s) / records retrieved | |
| Government tender entries retrieved | (must be none) |
| Records scanned / relevant / rejected / duplicates | |
| Websites analyzed (Lighthouse jobs, completed) | |
| AI calls (Ollama) / cost INR | |
| Preliminary -> final score per reviewable candidate | |
| Website evidence reason lines (if any) | |
| Rejection reasons with counts | |
| Reviewable prospects (pending human review) | |
| Worker heartbeat fresh throughout | yes / no |
| No auto email / CRM import / proposal submitted | yes / no |

Pass criteria: no unrelated government tenders; observations visible before
final qualification; a completed audit alone never raises the score; every
score adjustment explained; inferred prospects never shown as confirmed
buyer requirements; threshold still 60; human approval required before CRM.
If the run is empty, report the exact rejection reasons instead of
guaranteeing leads.

## Credential rotation + evidence-based scoring status (2026-12-16)

- DONE (deployed): least-privilege DB rotation for all automated consumers.
  Production: `dpl_Bku79XbQg892eBiTdNwVKG3Dwbs1` (`85779a7`); rollback
  `dpl_BrkyXsgmjFqWgycjQYLA7gQQCKX7` (`b99ec87`). Owner: revoke the old TiDB
  admin credential in the console once satisfied, and keep an admin
  credential outside the repo for future migrations.
- DONE (NOT deployed): evidence-based website scoring - separate release
  approval required (`docs/EVIDENCE_BASED_WEBSITE_SCORING.md`).
- Regression this round: unit 507, browser 13/13 + 11/11 + 2/2, type-check
  and production build clean, INR 0.

## Scoring release live (2026-12-16)

- Production `1589cf3` = `dpl_FfjDrGp77NCbKoB1TXi6S5N5vnzL` (contains the
  approved scoring release `4860241`). Rollback:
  `dpl_Bku79XbQg892eBiTdNwVKG3Dwbs1` (`85779a7`, post-rotation credentials).
- Verification: type-check, 507 unit tests, production build, browser
  13/13 + 11/11 + 2/2, health/ready/401, worker heartbeat fresh, INR 0.
- Extended acceptance (same owner run, after Smart results): approve one
  candidate -> CRM import -> prepare proposal draft -> prepare email draft
  (never send). Record each step id and outcome; report exact rejection
  reasons when the run yields no reviewable prospect.

## Live AI processing experience (2026-12-16)

- DONE (NOT deployed): animated search button + duplicate guard, live
  10-stage processing panel with real counters and per-website Lighthouse
  cards, provisional intermediate presentation, cancel/Retry preserved,
  reduced-motion and aria-live support. Verified by type-check, 507 unit
  tests, production build and browser 13/13 + 11/11 + 2/2. Deployment needs
  owner approval.

## Live AI processing UI deployed (2026-12-16)

- Production `dpl_EcHn2JSdjRiBxgUJDyhgMA8Sx18m` (`5930871`). Rollback:
  `dpl_w2Gq5Fr391Lzanuss7BfeBYvZg3i` (`1bb266e`, post-rotation credentials).
- Automatic main-branch deployments are disabled (`vercel.json`); releases
  are explicit (`vercel deploy --prod`).
- UI acceptance `e2e/processing-ui.cjs` 5/5 (themes, mobile, refresh
  recovery); browser regression 13/13 + 11/11 + 2/2; unit 507.
- OWNER: authenticated production walkthrough still pending; revoke the old
  TiDB admin credential once satisfied.

## Production pipeline diagnostic fixes (2026-12-16)

- Fixed (NOT deployed): local AI wait 25 s -> 40 s; activity-tracker
  skipped/failed accuracy; merge draft-creation race (createMany
  skipDuplicates). Evidence: `docs/PRODUCTION_PIPELINE_DIAGNOSTIC.md`
  (run `479e14a0` trace, website job ids/observations, preliminary -> final
  breakdown).
- Scratch limitation: the e2e seed has no Ollama provider row, so local
  inference cannot be enqueued in the browser suite; production job
  evidence is in the report.
- NEXT TASK: owner-approved deploy of this fix commit, then the bounded
  production acceptance (Direct+Website, Domestic, Noida, limit 5,
  threshold 60).
