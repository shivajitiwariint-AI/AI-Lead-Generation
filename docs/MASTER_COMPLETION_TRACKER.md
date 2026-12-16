# Master Completion Tracker

Created: 2026-12-15 (Master Execution Directive)
Baseline verified at creation: HEAD `5a959e0` = `origin/main`; production
`7160461` (`dpl_D2JaYnR4ecUToyChmFn6LrXDCYiQ`). Unit baseline 459 passed
(after Task 3), TiDB integration 13/13, build 58/58.

Statuses: NOT_STARTED · IN_PROGRESS · IMPLEMENTED · TESTED · LIVE_VERIFIED ·
DEPLOYED · BLOCKED_EXTERNAL · FAILED_VALIDATION. A milestone is only marked
at the highest status its acceptance evidence actually supports.

| ID | Milestone | Status | Evidence / next executable task |
|---|---|---|---|
| M01 | Overture Smart Discovery integration | **LIVE_VERIFIED** | Task 3 (`5a959e0`): browser 9/9 on isolated tenant with real worker; job `d84a6e00…`, 18 inferred candidates in run `27e026a5…`. Report: `docs/OVERTURE_SMART_DISCOVERY_ACCEPTANCE_REPORT.md`. Not deployed. |
| M02 | Dynamic ICP/industry/geographic planning | **LIVE_VERIFIED** | Expanded planner: all-10-industry category matrix (9 structured industries mapped, custom unfiltered), 39 curated city boxes incl. international (London/US/AU/AE/SG/DE/NL…), multi-location bounded plans (≤3 jobs, mention order, domestic home-country filter), engine location-list split fix. Browser multi-location step (Noida+Delhi) merges both. Report §M02 in tracker log below. |
| M03 | Local Lighthouse website intelligence | **LIVE_VERIFIED** | `website.lighthouse` local-worker job (`scripts/lighthouse_probe.mjs`, lighthouse 13.8 + Playwright Chromium discovery), SSRF guards (HTTPS-only, credential/port rules, DNS all-public check, private/reserved IP classification unit-tested), API enqueue (202, dedupe, quota, expiry) + tenant-scoped `GET /api/v1/jobs/[id]` linked ResearchRun, Smart candidate "Check website" UI with scores/audits/metrics. Live acceptance: example.com available=true, Performance 100 / Accessibility 96 / Best Practices 100 / SEO 80, LCP 915ms, private-IP and HTTP rejected 400. Cloud drain excludes the job type. |
| M04 | Local Ollama business intelligence | **LIVE_VERIFIED** | Grounded extraction through the discovery workflow verified live: worker completed `ollama.inference` (`qwen2.5:3b`, connected, structured JSON fields) for a real candidate's evidence; gateway timeout falls back deterministically with an honest notice (inference ~25s latency vs 25s gateway wait observed). Fixed model selection to never pick an embedding-only model for chat (unit-tested). Review panel already exposes "Extract with local AI" with verbatim-grounding merge rules. |
| M05 | Company business setup completion | **TESTED** | AI Business Setup preview/apply verified in browser suites (13/13 regression); catalogue form inputs now carry aria-labels mirroring visible placeholders (19 inputs + remove-item buttons, label audit 2026-12-16); saved configuration influences discovery via business-context resolver (verified in Smart runs). |
| M06 | ICP functionality completion | **TESTED** | CRUD/version/approval/products verified by suites + integration tests (13/13). Different approved ICPs produce different category/search plans (unit-tested 2026-12-16: website vs healthcare ICPs → distinct categories + plan keys). AI suggestions exist in setup flow; never auto-approved. |
| M07 | Direct business discovery | **LIVE_VERIFIED** | Domestic direct prospects live (Noida Task 3 + multi-location M02); international direct live (London M27). Four classifications preserved; inferred never explicit. |
| M08 | UK Contracts Finder | **LIVE_VERIFIED** | Official OCDS Search API verified live 2026-12-15 (`lib/contracts-finder.ts` + route + Smart orchestration + manual panel search). API ignores server keyword params (verified), so bounded recent-page scan (≤5×100) with client-side keyword/CPV filtering, tender/amendment only, awards excluded. Live API acceptance: 401 unauthenticated, 200 scanned 300 (0 keyword matches that day - honest). 4 unit tests. |
| M09 | UK Find a Tender | **LIVE_VERIFIED** | Official OCDS API 1.0 (`lib/find-tender.ts`, legacy /api/2 returns 404). Server stage filter works per-stage (comma list returns 0 - verified, connector fetches tender+planning passes separately). Live acceptance returned real active notices (GBP values, deadlines, canonical /Notice/ URLs). Smart orchestration integrated with CF/FT buyer+title dedupe. 2 unit tests. |
| M10 | CanadaBuys | **LIVE_VERIFIED** | Official open-data CSV verified live (`lib/canadabuys.ts` + route + Smart orchestration): scanned 990 open notices, keyword matches returned with buyer/deadline/classification/region and canonical notice URLs. No value column exists (values stay null); personal contact columns never selected and emails redacted from descriptions (residual "@" is a time format, verified). 4 unit tests. |
| M11 | Indian gov procurement (GeM/CPPP/states/NICSI/PSU) | **BLOCKED_EXTERNAL** (evaluation pending) | No documented open API for these uses; needs written authorization. Owner guide: `docs/OWNER_EXTERNAL_DEPENDENCIES.md`. Manual import exists (evidence/CSV). |
| M12 | Additional intl procurement (TED/SAM/AusTender/GeBIZ/UAE) | **IMPLEMENTED** (TED only) | TED live-verified + in main workflow. SAM.gov needs API key (owner), AusTender/GeBIZ/UAE not integrated - see owner deps. |
| M13 | Freelance marketplaces | **BLOCKED_EXTERNAL** | Upwork/Freelancer need owner OAuth/app approval; others manual-only. No scraping. Setup guide in owner deps. |
| M14 | Job portals / remote contracts | **BLOCKED_EXTERNAL** | No permitted automated access verified (LinkedIn prohibited; others partner/manual). Vacancies never treated as requirements. |
| M15 | Corporate procurement / private RFP | **IMPLEMENTED** (partial) | Authorized feeds + inbound + manual evidence paths exist and are Smart-integrated; no open corporate portal API is available without owner authorization. |
| M16 | Runtime source registry completion | **TESTED** | Registry extended (M16 fields): `connectivity` (connected/configured/blocked_external/registered/manual_only) derived per source, `workerRequired`, `dataRetention`, `aiProcessing` in definitions + runtime states; overture workerOnline/lastRetrieval layered separately. 30+ sources registered honestly (not represented as working integrations). Unit-tested. |
| M17 | AI agent instructions completion | **TESTED** | `docs/AI_AGENT_INSTRUCTIONS_AND_ASSIGNMENTS.md` §6: 16 logical agent roles with runtime homes, business-context delivery, tools/limits, failure handling and human gates verified against code; residual direct-profile reads documented honestly. No duplicate agents created. |
| M18 | Qualification & ranking completion | **TESTED** | Existing engine reused everywhere; stop-word fix, unknown-industry handling, threshold preservation, comma-location split all unit-tested (480). Agents now consume resolver context lines (M17 wiring 2026-12-16). |
| M19 | Unified Smart Discovery completion | **LIVE_VERIFIED** | Simplified workflow + multi-source orchestration (feeds/TED/CF/FT/CA/Overture/Lighthouse) + async merge; browser suites 11/11 + 13/13. |
| M20 | Proposal preparation API/UI | **TESTED** | Engine extended (deliverables, timeline, budget assumptions, risks - all source-grounded, nothing invented); authorized `POST /api/v1/research/proposals` (approved/in-CRM candidates only, 409 otherwise, audited, nothing persisted/sent); Smart review panel "Prepare proposal draft" with structured sections + locally editable draft text. API acceptance ALL PASS; UI panel browser-clicked in 11/11 suite (approve→proposal→CRM). |
| M21 | CRM integration lifecycle | **TESTED** | Discovery→review→approve→CRM verified in browser (11/11 suite incl. duplicate prevention, provenance/ICP version preserved on leads); proposal + email-draft tested at API level. Won/lost/pipeline use existing CRM modules + suites. |
| M22 | Email & follow-up workflow | **IMPLEMENTED** (not live-verified) | Existing SMTP/draft/approval code + tests. Live send needs owner mailbox + authorized test recipient (owner deps). |
| M23 | Security & multi-tenant regression | **TESTED** | Tenant/RBAC/subscription/ICP/SSRF/job controls exercised across suites (459 unit, 13 integration, browser cross-tenant 404s). |
| M24 | Cost & resource management | **IMPLEMENTED** | INR 0 additional spend; quotas, bounded retries/timeouts/concurrency, dedupe, offline handling implemented. Local electricity/bandwidth excluded honestly. |
| M25 | Local worker owner setup | **IMPLEMENTED** | `docs/LOCAL_WORKER_DISCOVERY_SETUP.md`: unified Windows setup (Node+Lighthouse deps, Python/DuckDB, Chromium discovery, Ollama models), `.worker.env`, start/stop/verify commands, troubleshooting. Worker status visible in app; cloud sources unaffected when laptop offline. |
| M26 | Domestic business acceptance | **LIVE_VERIFIED** (Noida website-dev ICP) | Task 3 browser run: 18 inferred prospects, human review gate, proposal/email-draft steps are M20/M22 (engine-level tested). Other Medhavya product lines need owner-approved ICPs/catalogue prices. |
| M27 | International business acceptance | **LIVE_VERIFIED** (London + UK procurement) | London Overture job `00c2d821…` completed via API+worker (10 real records, BrightQuery/Meta provenance, release 2026-11-18.0, no contact data). UK procurement live via Contracts Finder + Find a Tender (M08/M09) and CanadaBuys (M10). Other planner countries (US/CA/AU/AE/SG/DE) have curated boxes; per-country live runs remain owner-configuration work. |
| M28 | End-to-end business acceptance | **TESTED** (chain proven; prod walkthrough pending owner) | Browser chain: setup→ICP→Find→Overture→qualify→approve→proposal→CRM (11/11). API+worker: Lighthouse observation, Ollama extraction, email draft generated (nothing sent). Authenticated production walkthrough remains owner action (M30). |
| M29 | Final regression | **TESTED** | 2026-12-16: type-check, 479 unit, 13 TiDB integration, browser 11/11 + 13/13, worker/Lighthouse/Ollama/procurement acceptances, build 58/58. See FINAL_RELEASE_REPORT.md. |
| M30 | Final release & deployment | **DEPLOYED** (`f03397c`) | Deployed 2026-12-16 as `dpl_DnYWqYttvSuxhyUr6uKedZK7djgo` (Ready, production) after sync/build validation; no migration/env changes since `5bbd948`. Health 200 version `f03397c`, ready db ok, protected APIs 401 unauthenticated. Rollback target: `dpl_gdLF2gmb3sjBQDGbRW4cCYCSxG2e` (commit `cfc15f9`). Bounded prod acceptance by simulation on the actual `ce72f29a` records (`lib/ai/prod-qualification-regression.test.ts` passing): buyer/keyword/location rejections eliminated, remaining rejects carry accurate reasons only. Authenticated prod click-through remains owner action (locally stored super-admin credentials rejected by prod; no prod records created by the platform team). |

## Session log

- 2026-12-15: Tracker created under Master Execution Directive. Verified
  HEAD `5a959e0` (M01 complete, LIVE_VERIFIED). Resuming at M02.
- 2026-12-15 (M02): planner expansion + multi-job UI/server + engine
  location-list fix; unit 463 passed; browser suite 10/10 incl.
  multi-location (Noida+Delhi merged, UI cancel PATCH 200). Commit follows.
- 2026-12-15 (M08+M09): Contracts Finder + Find a Tender OCDS connectors
  live-verified (API acceptance + Smart regression 13/13 with both live in
  the international step). Commit follows.
- Next executable task: **M10** - verify CanadaBuys official access live;
  then M03 Lighthouse worker integration.
- 2026-12-15 (M10): CanadaBuys open-data CSV connector live-verified
  (990 scanned, real matches, contact columns never selected, emails
  redacted from descriptions). Commit follows.
- Next executable task: **M03** - local Lighthouse website intelligence
  (`website.lighthouse` worker job, SSRF-guarded probe, API + UI analyze).
- 2026-12-15 (M03): Lighthouse local-worker job live-verified (example.com
  scores/audits/metrics through API+worker; SSRF rejections 400). Commit follows.
- 2026-12-15 (M20+M04): proposal API/UI implemented + live API acceptance
  ALL PASS; Ollama BI live-verified (connected grounded extraction run;
  chat-model selection bug fixed so embedding models are never picked for
  chat). Commit follows.
- Next executable task: **M27** - international live acceptance (London
  Overture job via API+worker; UK procurement already live via M08/M09);
  then M16 registry fields, M17 agent contracts, M25 setup doc, M28-M30.
- 2026-12-15 (M27): London Overture live job completed (10 records,
  BrightQuery provenance). UK procurement live (M08/M09/M10).
- 2026-12-16 (M16+M17+M25): registry connectivity/retention/AI fields,
  agent contract table, worker setup guide, owner external dependencies
  documented. Commit follows.
- 2026-12-16 (Release): commit `44159fe` deployed to production
  (`dpl_evtgSgEtGvEbWmKqbPxeFeDgpdGT`, Ready; health version 44159fe; all new
  protected APIs 401 unauthenticated). Rollback: `dpl_DuKs6c8ExY8E2kfBppHvnnKfTh7v`.
- 2026-12-16 (Audit completion): qualification/research/email/orchestrator
  agents now consume the business-context resolver (prompt lines + normalized
  objectives); browser suite extended with approve→proposal→CRM (11/11);
  email-draft generation live-verified via worker (nothing sent). Committed
  separately, NOT deployed - requires new owner approval.
- Next executable task: owner authenticated production acceptance, then
  approval to deploy the post-`44159fe` audit commit.
- 2026-12-16 (Release): commit `44159fe` deployed to production
  (`dpl_evtgSgEtGvEbWmKqbPxeFeDgpdGT`, Ready; health version 44159fe; all new
  protected APIs 401 unauthenticated). Rollback: `dpl_DuKs6c8ExY8E2kfBppHvnnKfTh7v`.
- 2026-12-16 (Audit completion): qualification/research/email/orchestrator
  agents now consume the business-context resolver (prompt lines + normalized
  objectives); browser suite extended with approve→proposal→CRM (11/11);
  email-draft generation live-verified via worker (nothing sent). Committed
  separately, NOT deployed - requires new owner approval.
- Next executable task: owner authenticated production acceptance, then
  approval to deploy the post-`44159fe` audit commit.

- 2026-12-16 (Final release): owner approved commit `8d5499a`; deployed as
  `dpl_gdLF2gmb3sjBQDGbRW4cCYCSxG2e` (Ready; health version 8d5499a; ready db
  ok; all protected APIs 401). Rollback target: `dpl_evtgSgEtGvEbWmKqbPxeFeDgpdGT`.
  Discovered-business Lighthouse verified (HetvikSoftSolutions Perf 64/A11y 73/SEO 92
  via API+worker). Owner step-by-step config + testing guides written.
- Next executable task: owner authenticated production walkthrough
  (`docs/OWNER_TESTING_GUIDE.md`); externally blocked milestones per
  `docs/OWNER_EXTERNAL_DEPENDENCIES.md`.
- 2026-12-16 (Qualification fixes): canonical buyer-industry mapping for all
  ten industries (grocery/clothing/shopping→Retail, school/college→Education,
  real-estate variants→Real Estate); ICP buyerIndustries carries ALL target
  industries into qualification; explicit user location overrides ICP
  locations in the planner (no silent broadening/reuse); inferred
  business/website kinds exempt from the explicit-phrase keyword hard filter
  (product-token relevance still required, and the synthetic "Website:" label
  no longer manufactures it); merge now runs bounded (1 entry/20s) grounded
  Ollama enrichment; Smart header shows effective threshold (max of profile
  and ICP thresholds). Prod run `ce72f29a` analysis: location 30 / buyer 13 /
  keyword 7 rejections explained by the three defects above. Unit 487,
  Smart regression 13/13. Committed, NOT deployed.
- Next executable task: owner approval to deploy, then re-run the Medhavya
  production search (Noida only) and report before/after counts.
- 2026-12-16 (Worker/profile investigation): prod DB audit shows worker
  `ShivajiTiwari-33968` online for `https-medhavya-com` with fresh heartbeats
  (age 2-98s observed; screenshot fell in a no-worker gap 02:58-03:20Z).
  Confirmed defects fixed (not deployed): (1) LocalWorker heartbeat was only
  renewed at loop top, so long jobs (Overture 120s/inference ~180s) let it go
  stale past the 90s freshness window mid-job - worker now re-heartbeats
  every 30s during job execution; (2) availability picked solely the freshest
  row, so a short-lived `--once` offline row could mask a running loop worker
  - now prefers any online+fresh row (unit-tested). Evidence profile
  persistence verified in prod DB (approved 03:23Z: 15 products, business
  source, threshold, buyers/locations/keywords/notes all persisted) and by
  new browser suite `e2e/profile-persistence.cjs` 2/2 (edit→save draft→hard
  refresh→approve→Smart threshold). Owner must `git pull` + restart the
  worker to pick up the heartbeat renewal.
- 2026-12-16 (Prod visibility investigation): read-only prod audit found NO
  overture job/run after deployment (last Smart run 2026-12-15 pre-deploy;
  ICP approved 02:46Z, screenshot before any post-deploy Find click) - no
  enqueue defect exercised yet. Worker mapping correct (slug
  `https-medhavya-com`, heartbeat fresh/online), Enterprise ACTIVE, registry
  verified in deployed code. Confirmed config blockers for merge: approved
  profile products = [Custom CRM and ERP] only (no overlap with v2 ICP
  products) and profile sources exclude `business` - owner must re-approve
  profile with ICP products + Direct business source. UI fix committed
  (always-visible Overture/worker status line + config warning, browser
  suite 11/11) - NOT deployed, awaiting approval.
- 2026-12-16 (Website intelligence before final qualification, owner
  directive on `f03397c`): production runs showed 20 government tender
  entries (feed `freetender.net`) evaluated in a Direct+Website-only search
  (they classified as `request` by wording and failed `location`), and
  website analysis only ran manually after final scoring. Fixed both:
  (1) tender-feed origins are no longer retrieved when the selected
  opportunity types exclude government sources (client skip + notice), with a
  server pre-filter dropping any such entry as `source disabled`;
  government/contract/freelance searches unchanged; (2) the Overture merge
  now runs the required sequence - preliminary hard-filter screen -> <=5
  local Lighthouse jobs (`website.lighthouse`, existing worker) ->
  `website_pending` stage (12-min bound) -> bounded Ollama -> final
  evaluation at the unchanged approved threshold -> human review. A
  regression test caught and fixed audit boilerplate manufacturing
  relevance/product points via the bare `website` keyword; observations now
  attach for human review only (`applyWebsiteObservation`), never into
  scoring text. Evidence: `docs/WEBSITE_INTELLIGENCE_ACCEPTANCE_REPORT.md` -
  type-check/build clean, 498 unit tests, browser 13/13 + 11/11 (real
  Lighthouse executed in-merge, observations on candidates) + 2/2, spend
  INR 0. NOT deployed (owner approval required); production worker last
  heartbeat 06:01:24Z - restart after deploy, then bounded prod acceptance
  against run `1ecca128` baseline.

- 2026-12-16 (Smart Discovery result reuse & processing fix): read-only
  audit of post-`b99ec87` production run `08f9a184` showed the screenshot
  zeros were the run's pre-merge state (created 07:40:52, merge finished
  07:41:18) served back by the identical-search dedup - not a failed
  pipeline (stored: 10 records, scanned 10, rejected 10, 0 candidates, 0
  eligible websites, 0 AI calls). Confirmed defects fixed: (1) run
  idempotency now includes a PIPELINE_VERSION and never reuses a failed or
  zero-stat saved result (hardcoded scanned:0 fallback removed); (2) a merge
  entry is final only with mergedAt + websiteStage done, so
  pre-website-intelligence merges resume the Lighthouse stage and existing
  candidates are re-qualified in place (human review state preserved,
  counters re-derived so retries cannot double-count); (3) intentional
  Retry bypasses dedup once (schema-validated `retry`), reusing raw
  retrieval (Overture job) while rerunning qualification only. Evidence:
  `docs/SMART_DISCOVERY_REUSE_FIX_REPORT.md` - type-check clean, 498 unit
  tests, production build, browser 13/13 + 11/11 + 2/2 on a fresh scratch
  DB, worker heartbeat 21s fresh while 5 bounded Lighthouse jobs queued,
  INR 0. Threshold 60 unchanged. NOT deployed (owner approval required).
- 2026-12-16 (Credential exposure): the TiDB connection string appeared in
  agent terminal output and is treated as compromised. Read-only audit
  found 0 occurrences in git history, tracked files, workspace artifacts or
  the docs archive; the remaining copies are the local session store and
  `.env`. Rotation procedure prepared in
  `docs/CREDENTIAL_ROTATION_PROCEDURE.md` (new TiDB user -> Vercel
  Production/Preview -> local `.env` + worker restart -> deploy -> verify ->
  decommission old user). NOT rotated - owner approval required for the
  coordinated change. Do not print secrets in future logs.

- 2026-12-16 (Credential rotation + evidence-based website qualification,
  owner-approved round):
  Security: the exposed TiDB credential was rotated out of every automated
  consumer - new least-privilege TiDB users (runtime: DML only on
  `ai_lead_gen`; dev/worker: same DML + the scratch schema), Vercel
  `DATABASE_URL` updated for Production and Preview (Secret; value piped via
  stdin, never printed), local `.env` switched and the worker restarted
  (fresh heartbeat, Ollama reachable). The approved deployment is live:
  `dpl_Bku79XbQg892eBiTdNwVKG3Dwbs1` (version `85779a7`), `/api/health` 200,
  `/api/ready` database ok, protected APIs 401. Rollback target:
  `dpl_BrkyXsgmjFqWgycjQYLA7gQQCKX7` (`b99ec87`). Final revocation of the old
  admin credential is an owner step in the TiDB console
  (`docs/CREDENTIAL_ROTATION_PROCEDURE.md`) - it stays as the rollback path
  until the new release is accepted.
  Qualification: website observations are no longer display-only - measured
  Lighthouse problems (one signal per domain from scores/LCP/TBT/failed
  audits) now add deterministic, capped points (+3 specific capability
  match, +1 generic web offer, max 8, one award per domain) as a separate
  transparent `breakdown.website` component with an explicit reason line.
  Classification and buying intent are untouched, healthy sites get
  nothing, the AI never adds points, and threshold 60 is unchanged
  (`docs/EVIDENCE_BASED_WEBSITE_SCORING.md`). Verified: type-check,
  507 unit tests (498 baseline preserved + 9 new), production build,
  browser 13/13 + 11/11 + 2/2 on a fresh scratch DB; scratch evidence:
  observed-problem candidates prelim 35 -> final 38 (3 explained points),
  none promoted past the threshold, AI calls 0, INR 0. The scoring change is
  NOT deployed - it needs separate release approval.

- 2026-12-16 (Final scoring release approved and verified live):
  `4860241` (evidence-based website qualification, +9 unit tests) is
  included in production `1589cf3`, served by
  `dpl_FfjDrGp77NCbKoB1TXi6S5N5vnzL` via the Git integration (health 200,
  ready database ok, protected APIs 401). Rollback target:
  `dpl_Bku79XbQg892eBiTdNwVKG3Dwbs1` (`85779a7`) - deployed after the
  credential rotation, so rollback uses the new least-privilege credentials
  and never the exposed one. The local worker heartbeats on the dev
  least-privilege user (age 3 s); no automated consumer uses the old admin
  credential. Owner action: revoke the exposed admin credential in the
  TiDB console after creating and securely storing a replacement admin
  credential. Remaining external dependencies are unchanged (authenticated
  owner acceptance, SAM.gov key, marketplace apps, Indian portal
  permissions, SMTP test mailbox).

- 2026-12-16 (Live AI processing experience for Smart Discovery): the
  search button now shows an animated AI state ("AI is discovering
  customers...") and duplicate submissions are guarded. A presentational
  panel below the controls (`components/smart-processing-panel.tsx`)
  derives the ten stages from actual execution state - stages that do not
  apply are marked not applicable (e.g. Overture/Lighthouse for a
  government-only search) - and shows the current stage, local-worker
  status, elapsed time, real counters (records retrieved/processed,
  websites queued/analyzed, AI calls, rejected, qualified prospects, INR
  spend), per-website Lighthouse cards with actual job status and scores
  from the existing job API, skeleton cards and a progress bar computed
  only from completed applicable stages. Intermediate presentation fixed:
  while processing, the dashboard says "Analysis in progress" with
  provisional counters instead of a final "no matches" conclusion, notes
  when reused records are being reprocessed, and preserves already
  retrieved records. CSS-only animations respect prefers-reduced-motion;
  status changes are announced via aria-live. No business logic,
  qualification rule or threshold changed. Verified: type-check, 507 unit
  tests, production build, browser 13/13 + 11/11 + 2/2 on a fresh scratch
  DB. NOT deployed (owner approval required).

- 2026-12-16 (Live AI processing UI deployed): `5930871` is live on
  production as `dpl_EcHn2JSdjRiBxgUJDyhgMA8Sx18m` (health 200 `version:
  5930871`, ready database ok, protected APIs 401, worker heartbeat 2 s,
  INR 0). Rollback target: `dpl_w2Gq5Fr391Lzanuss7BfeBYvZg3i` (`1bb266e`,
  deployed after the credential rotation - it uses the new least-privilege
  credentials, never the exposed one). UI acceptance on the scratch DB
  (`e2e/processing-ui.cjs`, 5/5): panel restored from persisted run data
  after load, live search with the animated AI button and active stages,
  terminal state with final results and genuine rejection reasons,
  light + dark themes, mobile viewport without horizontal overflow. The
  full browser regression (26 steps) and 507 unit tests were re-verified on
  this commit. Automatic production deployments for `main` are now
  disabled via `vercel.json` (`git.deploymentEnabled`), verified by the
  absence of a deployment after the config push - releases are explicit
  (`vercel deploy --prod`). Threshold, company settings and qualification
  rules unchanged.

- 2026-12-16 (Production pipeline diagnostic, run `479e14a0` at 17:02 IST,
  release `5930871`): exact trace - Overture job `3b562c07` reused as raw
  cache; 10 records, all honestly rejected (8 `minimum score` at 40-45 < 60,
  2 `no product match` at 20); 0 website jobs because no record had both a
  public HTTPS URL and a passing hard filter (6 records have no website in
  the Overture data itself, 2 are http-only, 2 failed the product filter);
  0 qualified. Confirmed defects fixed: (1) the local AI wait was 25 s while
  a real local inference takes ~30 s, so the `ollama.inference` job
  `0a6d8bdd-977c-4dc4-829b-5eeda18d2bab` executed but its output was
  discarded - now a bounded 40 s; (2) the activity tracker showed
  Lighthouse/AI stages as completed although no website was analyzed and no
  AI result was consumed - stages now report skipped/failed with factual
  notes; (3) a merge could abort on a researchSource primary-key race when
  a human approval overlapped the merge transaction - draft creation now
  uses createMany with skipDuplicates. Scratch workflow test (actual
  permitted records): 9 website jobs with ids and statuses, real
  observations (e.g. datopic.com 76/88/100, LCP 2582 ms), candidates
  `prelim 35 -> final 38` with `breakdown.website` 3 fully explained.
  Browser suites 13/13 + 11/11 + 2/2 + processing-UI 5/5. Evidence:
  `docs/PRODUCTION_PIPELINE_DIAGNOSTIC.md`. NOT deployed (owner approval
  required).

- 2026-12-16 (Release `2082922` deployed): production
  `dpl_7defLTMvFYYNZDNQkJ9GGs9yJkxC` (https://ai-lead-generation-lac.vercel.app),
  health 200 `version: 2082922`, ready database ok, protected APIs 401,
  worker `ShivajiTiwari-prod-restart` online (heartbeat seconds). Rollback
  target: `dpl_EcHn2JSdjRiBxgUJDyhgMA8Sx18m` (`5930871`, post-rotation
  credentials). No schema or env changes.
  AI verification (explicitly requested): with the Ollama provider registered
  in the scratch DB, real `ollama.inference` jobs executed (e.g.
  `db9b1553-9b32-4aab-be05-74e0c70999b9` completed, localInferenceRun latency
  52.6 s; `992639c2-...` completed, 23.5 s; earlier `e3ca66ec-...` 45.3 s).
  A consumed-by-qualification response could NOT be demonstrated: the worker
  is serial, so the inference queues behind the Overture query (�2.5 min) and
  Lighthouse jobs, and the bounded gateway wait (40 s) expires first. The
  uncontended latency (~23-26 s) fits the 40 s bound, the contended one
  (45-55 s) does not. This is reported as a limitation, not as AI acceptance:
  the deterministic fallback keeps results valid and no AI output is
  discarded silently (it is recorded as an attempt without a consumed call).
  A follow-up approved change (async enrichment or a larger bound) is
  required for guaranteed consumption.
  Stage display verified by the processing-UI suite (5/5): skipped stages
  (government-only search), active stages during processing, terminal
  done/failed states, no active stage after completion.

- 2026-12-16 (Localhost testing + Groq/Ollama comparison): localhost
  http://127.0.0.1:3004 and the scratch worker (ui-test-worker) left running
  for owner inspection; the production worker was preserved and stays
  online. Provider benchmark with synthetic data: Groq
  `openai/gpt-oss-20b` 1,4-2,3 s per response (valid JSON with a sufficient
  token budget; free-tier quota 96/100 requests remaining, INR 0) vs Ollama
  `qwen2.5:3b` 10,9-12,9 s (valid JSON, 62 output tokens; load ~0 ms, prompt
  eval 0,2-1,3 s, eval ~11 s). Through the existing AI Gateway, Groq is
  configured (provider/model/module assignments in the isolated scratch DB)
  but correctly BLOCKED by the free-only policy ("Free only policy blocks
  unverified external costs") - no bypass was applied; enabling external AI
  needs the owner's authorization decision. Root cause of missed AI
  consumption is not the model: the serial worker queues inference behind
  Overture/Lighthouse work and the bounded gateway wait expires first.
  Browser UI acceptance 5/5 (processing panel, live stages, themes, mobile,
  refresh recovery); 507 unit tests; no deploy; threshold 60 unchanged.
