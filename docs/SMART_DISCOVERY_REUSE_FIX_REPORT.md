# Smart Discovery Result Reuse & Processing Fix

Date: 2026-12-16. Production release audited: `b99ec87`
(`dpl_BrkyXsgmjFqWgycjQYLA7gQQCKX7`). This round changes nothing about
thresholds, company settings or external sends.

## 1. Exact root cause (confirmed from production data)

Production run `08f9a184-7257-431e-9978-0dbbb698febc` (tenant
`https-medhavya-com`, Noida, Direct customers + Website prospects, max 5):

| Stored fact | Value |
|---|---|
| Created | 07:40:52.309Z |
| Website stage started | 07:40:53.161Z |
| Overture merge finished (`mergedAt`) | 07:41:18.566Z |
| Overture job | `3b562c07-24c8-4a92-a7c1-8ed6bdc81e17` (reused, already completed) |
| Final stats | scanned 10, rejected 10, relevant 0 (all records honestly rejected) |
| Website jobs | 0 - no record was eligible (6 records without URL, 2 `http://` only, 2 no product match) |
| AI calls | 0 (nothing needed grounded extraction) |

The screenshot's `Total scanned: 0 / Relevant: 0 / Rejected: 0` is the state
of that run **before the merge completed**: the run is created with the feed
assembly stats (0 entries → scanned 0; Overture records only count when the
merge runs), and the identical-search dedup then served that incomplete run
back as an "identical search saved result reused". Three concrete defects
combined:

1. **Final-result caching did not distinguish completeness.** The
   identical-search dedup keyed only on retrieval parameters. It could return
   a run that was still mid-merge, a failed run (whose saved stats are
   `{scanned: 0}`), or a pre-website-intelligence run - and never reprocess it.
   The response fallback also hardcoded `scanned: 0` when stats were missing,
   so the UI could display zeros that were never actual processing.
2. **Merge-level caching was a permanent no-op.** `mergeOvertureIntoSmartRun`
   short-circuited whenever `mergedAt` existed on the Overture entry - even for
   entries merged before the website-intelligence stage existed
   (`websiteStage` undefined in `1ecca128`, `9981b7c6`, `ce72f29a`). Such a
   job could never get Lighthouse observations, no matter how often the UI
   retried.
3. **No intentional Retry.** The UI Retry button re-sent the same request, so
   it hit the same dedup and returned the same saved result.

Raw retrieval caching was never the problem: reusing the completed Overture
job (`3b562c07…`) is correct and is preserved.

## 2. Fixes (confirmed defects only)

### Raw retrieval vs final qualification caching (Tasks 1-2)

- The Overture job idempotency (raw places retrieval) is untouched: a valid
  completed job is still reused - no unnecessary source requests.
- The Smart run idempotency now includes a `PIPELINE_VERSION` (bumped to 2
  because of the Lighthouse-before-qualification stage), so saved results from
  an older pipeline can never be served as current.
- A saved result is treated as stale and reprocessed when it is `failed`, has
  no qualification stats, or has `scanned: 0`. The `scanned: 0` response
  fallback was removed - reusable results always return their real stats.

### Merge re-entry (Task 4)

- An Overture entry is final only when `mergedAt` **and**
  `websiteStage === "done"`. Entries merged before the website stage existed
  resume it: eligible Lighthouse jobs are enqueued (existing dedupe), the UI
  poll continues, observations attach, and only then final scoring runs.
- The transaction guard applies the same rule, so a resumed merge actually
  persists. On reprocess:
  - existing candidates with the same deterministic id are **re-qualified in
    place** (`reviewStatus` and CRM link preserved - a human decision is never
    overwritten) and never duplicated;
  - scanned/rejected/duplicate counters are re-derived from the stored run, so
    a retry cannot double-count;
  - rejected entries are deduplicated per record with the fresh reason winning.

### Intentional Retry (Task 3)

- `retry: true` (schema-validated) bypasses run dedup for exactly one request.
  The Retry button sets it; the flag is consumed at the start of the search so
  an early return cannot leak it into the next ordinary search.
- Retry reuses the raw inputs (same Overture job, same feed entries) and
  re-runs only the qualification pipeline; lead duplication is prevented by
  the existing deterministic candidate ids plus CRM dedupe in assembly.

### Usage and counts (Tasks 5-6)

- Grounded Ollama usage stays recorded (`usage.aiCalls`, `enrichmentAttempts`)
  and reprocessing adds its calls instead of overwriting.
- `stats` now always reconciles: retrieved 10 → scanned 10 → rejected 10 or
  qualified - displayed values come from stored data, never a hardcoded
  fallback.

## 3. Verification

- Type-check clean; unit suite 498 passed / 1 skipped.
- Production build compiled.
- Browser regression on a freshly recreated scratch TiDB (production build,
  real local worker, real Lighthouse, real Ollama path):
  - `e2e/smart-discovery.cjs` 13/13
  - `e2e/overture-smart.cjs` 11/11
  - `e2e/profile-persistence.cjs` 2/2
- Live worker heartbeat during the Lighthouse stage: age 21 s while 5 bounded
  `website.lighthouse` jobs were queued (renewal during job execution works).

## 4. Responses to the requested checks

| Check | Result |
|---|---|
| No unrelated government tenders retrieved | Verified - tender origins are skipped/pre-filtered for Direct+Website searches |
| Website observations available before final qualification | Verified in the merge sequence; in production `08f9a184` no record was eligible (no public HTTPS URL / no product match), so 0 jobs - honest, not skipped |
| Genuine website problems can contribute to product relevance | **Current limitation:** observations are attached for human review and deliberately do not enter the scoring text (a regression test proves audit boilerplate cannot manufacture points). Making them contribute would be a new scoring feature, which this directive excludes |
| Merely completing an audit does not increase the score | Verified by regression test (preliminary score = final score when no new evidence exists) |
| Businesses without observed relevant problems are not promoted | Verified - no candidate without evidence passes the threshold |
| Inferred prospects never presented as confirmed buyer requirements | Unchanged - directory records stay `inferred`, "No buying intent is implied" is shown |
| Preliminary and final scores explained | Preliminary → final line, observation text, exact rejection reasons |
| Worker heartbeat fresh throughout | Continuous renewal verified (2s → 6s over one interval); the worker re-heartbeats during job execution |
| Additional paid API expenditure | INR 0 |
| Threshold | Approved 60 unchanged |

## 5. Determination on the display-only observation requirement

The existing evidence-based qualification is complete: scores derive only
from source evidence, and the audit cannot inflate them. Website observations
are currently display-only by design. A requirement that measured website
problems directly add product-relevance points is **not implemented** - that
would be a new scoring feature and needs its own approved weight design
(e.g. a capped, audit-type-specific contribution) rather than an ad-hoc
change. This is reported as a limitation, not silently changed.

## 6. Deployment

Committed and pushed as this round's fix commit on top of `b99ec87`.
Deployment requires owner approval; production currently runs `b99ec87`
(rollback target `f03397c` = `dpl_DnYWqYttvSuxhyUr6uKedZK7djgo`). After
deploy, the production worker (`ShivajiTiwari-prod-restart`) continues
running and picks jobs through the database - no worker code change is
required for these fixes.
