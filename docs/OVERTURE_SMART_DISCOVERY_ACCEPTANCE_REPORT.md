# Overture Smart Discovery Acceptance Report

Date: 2026-12-15
Baseline: commit `ea231db` (Task 2 - tenant-authorized Overture job API)
Status: Implemented in the main Find Customers with AI workflow, browser acceptance 9/9 with the real local worker, pushed; **not deployed**

## 1. What was built

Overture Places is now a first-class inferred-prospect source inside the
existing Smart Discovery flow. No new queue, no new tables, no migration;
the Task 1 worker and Task 2 job API are reused unchanged.

### Flow

1. User selects approved ICP(s), market, opportunity types, location and
   limit, then clicks **Find Customers with AI** (unchanged UI).
2. The UI plans Overture parameters from the selected approved ICPs
   (`lib/ai/overture-planning.ts`, pure/shared) and enqueues through
   `POST /api/v1/research/overture-jobs` with a deterministic
   `Idempotency-Key` derived from the plan. The HTTP request returns
   immediately (202); cloud sources (authorized feeds, TED, approved
   evidence, inbound) proceed independently and are never blocked by the
   DuckDB query.
3. The Smart run stores the job id (`criteria.smart.overture.jobId`), so
   reopening the run resumes polling without creating a duplicate job.
4. The UI polls `GET /api/v1/research/overture-jobs/[id]` every 5 seconds
   and displays real lifecycle status (queued / waiting for local worker /
   running / completed / failed / cancelled / expired), elapsed time while
   active, worker online state, retrieved record counts, dataset release and
   attribution. No progress percentages are fabricated.
5. On completion the UI calls the new server action
   `smart-overture-merge` (`POST /api/v1/research/discovery`), which loads
   the completed `ResearchRun`, normalizes records to reviewable drafts
   (kind `business`, `explicit: false` - never confirmed buyer requirements),
   evaluates them with the **same stored profile/search** through the
   existing qualification engine, deduplicates against CRM leads and the
   run's existing candidates, and appends pending-review candidates plus
   `discovery_evidence_draft` rows to the same Smart run. Results from other
   sources are preserved; a failed source never erases another's.
6. Cancellation uses `PATCH /api/v1/research/overture-jobs/[id]` from the
   status panel. Merging is idempotent per run (reopen/retry never duplicates
   candidates or jobs).

### Automatic source selection

Overture is selected only when **all** hold:

- Opportunity types permit inferred prospects (`all`, `direct`, `website`
  or `international`). Government/freelance/contract-only (explicit-demand)
  searches never enqueue directory records - verified in the browser test.
- The Task 2 API authorization passes (tenant, module, permission,
  subscription, plan quota, registry `verified`).
- The resolved location's country fits the selected market scope
  (domestic mismatch is reported, international/both allowed).
- The target location resolves to a curated core-area box
  (`lib/ai/overture-planning.ts`): Noida (the Task 1 accepted box), Greater
  Noida, Delhi, Gurugram, Ghaziabad, Faridabad, Mumbai, Pune, Bengaluru,
  Hyderabad, Chennai, Kolkata, Ahmedabad, Jaipur, Lucknow, Chandigarh,
  Indore, Surat, Kochi, Nagpur. Unresolved locations produce a clear
  configuration message listing supported cities - coordinates are never
  invented and the search is never silently broadened. Users never enter
  bounding boxes.

Categories are mapped from ICP industries/products/keywords to real
Overture taxonomy values (verified live against release 2026-11-18.0, e.g.
`software_development`, `information_technology_company`, `marketing_agency`,
`hospital`, `health_care`, `shopping`, `hotel`, `real_estate_service`);
unmapped ICPs send no category filter and let qualification decide. Full
industry mapping is Task 4. `maxResults` is bounded to the worker limit
(plan: at least 10, at most 20).

### Qualification and display

Overture candidates appear in the existing **Inferred potential customers**
section with: organization, business category, website, location, matched
product, qualification score, classification, opportunity mode label
(potential customer / website prospect / international outsourcing),
dataset release, source provenance (dataset/provider/license), confidence,
attribution, engine match reasons, missing fields, and a suggested next
action limited to human review ("verify the business and any need before
outreach; no buying intent is implied"). They are never shown as verified
requirements, never fabricate needs/intent/contacts/website issues, and
enter CRM only through the existing explicit approve-then-accept human path.

### Worker offline / partial failure

With no worker online the job stays queued (30-minute expiry), the panel
explains exactly how to start the local worker
(`pip install duckdb`, then `node scripts/worker-local.js`), and cloud
results remain fully usable. Enqueue failures (quota, subscription,
unresolved location) surface as warnings while other sources continue.

## 2. Browser acceptance (isolated authenticated tenant, real worker)

`e2e/overture-smart.cjs` against the production build on scratch database
`ai_lead_gen_ui_test` (fixture ICP “Website Development Prospects - Noida”,
approved; the authorized-feed endpoint is fixture-mocked empty to isolate
the live path - TED/feed preservation is covered separately below).

**9/9 steps passed:**

| # | Check | Result |
|---|---|---|
| 1 | Approved website-development ICP selectable, Noida defaults, Domestic | PASS |
| 2 | Government-only search enqueues no Overture job (panel absent after run) | PASS |
| 3 | Direct/website search enqueues via API before worker starts; job `pending`, worker offline | PASS |
| 4 | Re-clicking Find reuses the same job id (duplicate protection) | PASS |
| 5 | Cross-tenant job GET from the browser session | 404 |
| 6 | Real local worker executes; panel `completed`; candidates appear | PASS |
| 7 | 18/20 records qualified as inferred candidates (2 rejected by engine) | PASS |
| 8 | Cards show score, category, website, location, matched product, mode, release 2026-11-18.0, provenance meta/CDLA-Permissive-2.0, attribution, next action | PASS |
| 9 | Candidate opens in review as **Pending human review**; nothing auto-imported to CRM | PASS |
| 10 | Reload/reopen shows same completed job + candidates, no duplicate job | PASS |
| 11 | UI panel cancellation of a newly queued job → `cancelled` | PASS |

Final live evidence: job `d84a6e00-82e6-462d-a163-d760ca3a1bc2`, Smart run
`27e026a5-e434-405c-a96f-bc074cfc561f`, Overture ResearchRun
`c33c8077-69f8-4623-aedd-18cddc7a939b` (20 records, 18 candidates added,
first candidate “Skylabs Solution India Private Limited”, score 50/100,
classification `inferred`). Screenshots: `docs/overture-smart/`;
machine results: `docs/OVERTURE_SMART_BROWSER_RESULTS.json`.

Regression: existing `e2e/smart-discovery.cjs` suite **13/13 passed**
(feed fixture workflow, TED-in-main-workflow, approvals, revocation) on
reset scratch fixtures, confirming TED/feed behavior is preserved.

## 3. Validation

- `npm run type-check`: passed.
- `npm test`: **459 passed** (449 baseline preserved + 10 new planner/draft
  tests in `lib/ai/overture-planning.test.ts`), 1 opt-in Ollama test skipped.
- `npx vitest run --config vitest.integration.config.ts`: **13 passed**.
- Authenticated Playwright (custom scripts above): Overture suite 9/9,
  Smart Discovery regression 13/13.
- `npm run build`: 58/58 pages.
- Additional paid API expenditure: **INR 0**. No production data touched
  (scratch tenant only), no deployment.

## 4. Limitations / next

- Location coverage is the curated city list above; unsupported cities show
  a configuration message (Task 4 expands mapping).
- Category mapping is basic (Task 4); unmapped ICPs run unfiltered and rely
  on qualification.
- Directory records without a valid website URL are rejected by the existing
  engine as unsafe source URLs and remain visible in the rejected list with
  reasons; nothing is invented to fill the URL.
- Smart Discovery UI dispatch is live in this build but **not deployed**;
  production release awaits owner approval. Owner machine still needs the
  local worker running for results to arrive.
