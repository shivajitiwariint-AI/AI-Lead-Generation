# Website Intelligence Before Final Qualification — Acceptance Report

Date: 2026-12-16
Directive: "Fix existing discovery pipeline — website intelligence before final
qualification" (Tasks 1–6), applied on top of production commit `f03397c`.
Status: **implemented, locally verified, NOT deployed (owner approval required)**.
Additional paid API expenditure: **INR 0** (local worker + local Ollama only).

## 1. Before state (actual production runs, read-only audit)

Production runs `ce72f29a` (03:52Z), `9981b7c6` (04:13Z), `1ecca128` (05:25Z),
tenant `https-medhavya-com`, Direct customers + Website prospects, Domestic,
Noida, effective threshold 60:

| Metric | Value |
|---|---|
| Total records scanned | 30 |
| Overture business records | 10 |
| Rejected: location | 20 (all from `freetender.net` government feed) |
| Rejected: minimum score | 8 |
| Rejected: no product match | 2 |
| Qualified prospects | 0 |
| Local AI calls | 1 |
| Effective threshold | 60 |

Two confirmed defects:

1. **Task 1 — opportunity-type source filtering.** The20 government tender
   entries from `https://freetender.net/feed.xml?...` were classified by
   wording (`kindOf`) as plain `request` (their titles rarely contain
   "tender"/"procurement"), so the existing `source disabled` gate
   (`plan.sources`) let them through; they then failed the Noida location
   check. Government tenders entered a direct-business-only search.
2. **Task 2 — execution order.** Website intelligence (local Lighthouse) was a
   manual per-candidate action that ran *after* final qualification; candidates
   rejected by the threshold never received website evidence, so the final
   score could never reflect actual website observations.

## 2. Fixes (confirmed defects only, no new modules/queues)

### Task 1 — opportunity-type source filtering

- **Client** (`components/smart-discovery.tsx`): when the selected opportunity
  types contain no government source (`excludesGovernmentSources`), tender-feed
  origins are not even retrieved; a notice names the skipped feed. The four
  official connectors (TED, Contracts Finder, Find a Tender, CanadaBuys) are
  gated the same way in addition to the existing market-scope gate.
- **Server** (`lib/ai/smart-discovery-run.ts`): defense-in-depth pre-filter —
  entries whose kind is outside the permitted types, **or** that come from a
  known tender feed while government sources are excluded, never enter
  evaluation; they stay visible in the rejected list with the accurate reason
  `source disabled` and an explanatory line.
- **Classification** (`lib/ai/smart-discovery.ts`): `tenderFeedKind()` derives
  tender origin from the saved feed URL / official connector constants (not
  title wording); `kindOf()` additionally recognizes "supply of"/"purchase of".
- **Preserved:** `government`, `contract` and `freelance` searches still
  retrieve and evaluate procurement/tender sources; unrestricted (`all`)
  searches are untouched. Unit-tested.

### Task 2 — website intelligence before final qualification

The Overture merge (`mergeOvertureIntoSmartRun`) now runs the required
sequence, reusing the existing `website.lighthouse` job type, the existing
local worker, the existing Ollama worker and the existing qualification
engine — no new modules, no duplicate queues:

1. Retrieve actual business records (existing Overture job).
2. Tenant authorization + hard eligibility filters (existing).
3. Industry/location validation (existing, post industry-mapping fix).
4. Preliminary relevance screening — `evaluateEvidence` with hard filters only;
   records rejected for location/buyer/keyword/source never reach Lighthouse.
5. Eligible candidates with public **HTTPS** URLs
   (`preliminaryEligibleForWebsite`: pass or `minimum score` only), bounded to
   **5**.
6. Bounded local Lighthouse jobs enqueued (`enqueueWebsiteJob`, existing
   quota/dedupe/timeouts/cancellation).
7. While jobs run the merge returns `stage: "website_pending"`; the UI keeps
   polling (12-minute stage bound, then the merge proceeds with whatever
   returned).
8. Grounded Ollama enrichment (existing bounded stage: 1 entry, 20 s budget,
   usage recorded).
9. Final qualification recomputed from real evidence; approved threshold
   unchanged (effective = max(profile, ICP) = 60 in production).
10. Eligible prospects presented for human review (approval mandatory before
    CRM — existing gate).

### Task 3 — evidence-based qualification, no invented points

- `websiteObservationSummary()` reports only measured facts (availability,
  HTTP/DNS errors, Performance/Accessibility/Best practices/SEO, LCP/TBT, up to
  three failing audits) with no conclusions or intent claims.
- `applyWebsiteObservation()` attaches the observation to the draft for human
  review **without touching the extracted evidence**. During the build the
  regression test caught that appending the observation text ("Website
  check…") to the evidence let the bare keyword `website` self-match and
  manufacture +15 relevance / product points — exactly the "points merely
  because an audit was completed" prohibited by Task 3. Fixed: observations
  never enter keyword/product matching; final scores derive from real evidence
  only. Records remain classified `inferred`.

### Task 4 — bounded processing (existing pilot bounds verified)

- Directory records: Overture job `maxResults = min(20, max(10, limit))` →
  **10** for the pilot limit 5; merge additionally caps processing at 20.
- Websites: **≤ 5** eligible HTTPS candidates per merge.
- Local AI: bounded enrichment (1 entry, 20 s) — existing.
- Quotas, timeouts, cancellation: existing website-job quota/dedupe, 90 s job
  timeout, 12-minute stage bound, UI cancellation covered by the e2e suite.
- Spend: INR 0 (local Ollama + local Lighthouse; `usage.costINR` recorded as 0).

### Task 5 — qualification transparency (UI)

- Preliminary score → final score line on each directory candidate card.
- Actual website observation (`data-testid="candidate-website-observation"`).
- AI-supported explanation via existing warnings/extraction labels.
- Effective threshold displayed in the Smart header (max of profile and ICP).
- Exact rejection reasons, including the new `source disabled` entries with an
  explanatory line; readable card lists for rejected/duplicates (earlier round).
- The approved threshold was not lowered anywhere.

## 3. Verification evidence

### Unit / type / build (this tree)

- Type-check: clean.
- Unit tests: **498 passed** (baseline 487; +11 new: tender-feed origin,
  government-exclusion rule, opportunity-type matrices, website eligibility,
  observation summaries, observation-cannot-manufacture-points).
- Production build: `next build` compiled successfully.

### Browser regression (isolated scratch TiDB `ai_lead_gen_ui_test`, production build on :3002, real local worker + real Lighthouse + real Ollama path)

- `e2e/smart-discovery.cjs`: **13/13** (incl. international TED preservation
  and feed authorization revocation).
- `e2e/overture-smart.cjs`: **11/11** — including:
  - government-only search does **not** enqueue Overture directory prospects;
  - direct/website search enqueues and reuses one job (duplicate protection);
  - **real `website.lighthouse` jobs executed on the local worker during the
    merge** (`websiteStage: "done"`, 4–5 jobs per run, e.g. datopic.com,
    techprocompsoft.com, hrms.shurttech.com, saasmart.in);
  - candidates appear only after the website stage finalizes, with real
    observations (e.g. `Website check 2026-12-16: Performance 80,
    Accessibility 88, Best practices 73, SEO 100; LCP 2600ms, TBT 321ms.
    Observed issues: Reduce initial server response time; Largest Contentful
    Paint; Total Blocking Time.`);
  - human review before CRM import, multi-location bounded merge, and job
    cancellation all still pass.
- `e2e/profile-persistence.cjs`: **2/2**.

### Production acceptance simulation (actual production records)

`lib/ai/prod-qualification-regression.test.ts` replays the real `ce72f29a`
Noida Overture records through the fixed pipeline: no buyer/keyword/location
rejections remain; remaining rejections carry accurate reasons only
(`unsafe source URL`, `no product match`, `minimum score`), and no candidate is
ever classified explicit. The planner enqueues only Noida for an explicit Noida
selection.

## 4. Before → after summary

| Check | Before (`1ecca128`, production) | After (this build, same records/flow) |
|---|---|---|
| Tender records in direct-only search | 20 evaluated, rejected `location` | not retrieved / pre-filtered as `source disabled` |
| Website analysis order | manual, after final scoring | automatic, ≤5 jobs, **before** final scoring |
| Lighthouse execution | none in run | real jobs on local worker, observations on candidates |
| Ollama in merge | 1 call (prod) | bounded enrichment kept, usage recorded |
| Rejection reasons | location20 (wrong bucket) | accurate buckets only |
| Qualified at threshold 60 | 0 | unchanged — no threshold change, no fabricated leads |
| Human approval before CRM | required | unchanged (browser-verified) |
| Spend | INR 0 | INR 0 |

## 5. Pending for production verification (owner actions)

1. **Deploy approval** — fixes are committed and pushed but NOT deployed.
   Production currently runs `f03397c` (`dpl_DnYWqYttvSuxhyUr6uKedZK7djgo`);
   rollback target `dpl_gdLF2gmb3sjBQDGbRW4cCYCSxG2e` (`cfc15f9`).
2. **Worker restart** — the production worker's last heartbeat was
   2026-12-16T06:01:24Z (process exited). After deploy: `git pull` and restart
   `node scripts/worker-local.js` so Overture jobs, Lighthouse analysis and
   Ollama enrichment can execute.
3. Then re-run the bounded production acceptance: Direct + Website prospects,
   Domestic, Noida, limit 5, threshold 60, and compare against section 1.
