# Production Pipeline Diagnostic - Run `479e14a0` (2026-12-16, 5:02:51 PM IST)

Production release `5930871`. Read-only audit of the actual run; no production
data was modified. Values below come from the stored run, its Overture source
run and the worker job rows - not from expectations.

## 1. What the run actually did

Run `479e14a0-a7ae-4970-bb80-d0f829a5d68f`, created 11:32:51Z, threshold 60,
sources business/request/website, 10 Overture records, 0 feed entries.

| Item | Actual |
|---|---|
| Overture job | `3b562c07-24c8-4a92-a7c1-8ed6bdc81e17` (completed 03:36Z today - raw cache reused, correct) |
| Raw source run | `ae38c120-3c21-47e4-87d1-e54aaba7a707` |
| Records retrieved / scanned | 10 / 10 |
| Rejected | 10 (8 `minimum score`, 2 `no product match`) |
| Websites queued / analyzed | 0 / 0 |
| AI calls | 0 |
| Qualified | 0 |
| Worker | online (heartbeat during processing) |

## 2. All ten records, traced

| Company | Website in raw Overture data | Score | Reject | Website eligible? |
|---|---|---|---|---|
| Grocery 4u Retail | none (`null`) | 45 | minimum score | no - no URL |
| AND | none | 45 | minimum score | no - no URL |
| Global Desi | none | 45 | minimum score | no - no URL |
| Kidzee Noida 150 | none | 45 | minimum score | no - no URL |
| Smart Invest Ghaziabad | none | 45 | minimum score | no - no URL |
| IP Colony | none | 45 | minimum score | no - no URL |
| Magic Brics | `http://magicbricks.com/` | 40 | minimum score | no - not HTTPS |
| AJS Group | `http://www.ajsdevelopers.com/` | 40 | minimum score | no - not HTTPS |
| Ashoka Farm House | `https://youtube.com/channel/...` | 20 | no product match | no - hard filter |
| Newu | `https://cosmetics-stores.newu.in/...` | 20 | no product match | no - hard filter |

The raw source records were compared field by field: the six missing URLs are
absent in the Overture dataset itself - nothing was dropped by the app.

## 3. Why zero website jobs and zero AI calls

- **Website jobs (0):** eligibility requires a public HTTPS URL AND the record
  passing every hard filter (only the minimum-score gate may remain). No
  record met both conditions - correct by the approved rules, not a cached
  merge: the Overture entry was merged in this same run
  (`websiteStage: done` at 11:32:52Z, `mergedAt` 11:33:18Z).
- **AI calls (0) - confirmed defect:** an `ollama.inference` job
  (`0a6d8bdd-977c-4dc4-829b-5eeda18d2bab`) did execute for this run from
  11:32:53Z to 11:33:23Z, but the gateway waited only 25 s - the merge
  finalized at 11:33:18Z and discarded the AI output
  (`enrichmentAttempts: 1`, `aiCalls: 0`, `tokens: 0`). The wait was raised
  to a bounded 40 s (real inference ~30 s on this hardware).

## 4. Rejection reasons (actual)

- 8 x `minimum score` - scores 40-45 against the approved threshold 60.
- 2 x `no product match` - score 20; no approved product keyword matched.

Reasons are accurate; no unrelated government tenders were retrieved in this
Direct+Website search, and the threshold was not lowered.

## 5. Tracker accuracy - confirmed defect

The activity tracker showed **10/10 applicable stages completed** even though
no website was analyzed and no AI result was consumed - an unexecuted
analysis presented as successful. Fixed: the Lighthouse stage is now
`skipped` ("no Lighthouse job was queued") when nothing was queued,
`failed` when jobs failed without any completion, and the AI stage is
`failed` ("AI attempt returned no usable result - deterministic fallback
used") or `skipped` ("no record required AI extraction") instead of `done`.

## 6. Confirmations requested

- Cached merge results: not the cause (merge executed in-run; raw job reuse is
  intended caching of retrieval only).
- Missing website URLs: not an app defect (absent upstream).
- Preliminary qualification filters: correct (all hard filters passed or the
  score gate; nothing eligible for Lighthouse).
- Source permissions: business/request/website permitted; tender feed
  correctly skipped.
- Job eligibility: correct.
- Website scoring (`4860241`) is in the deployed code and is computed from
  structured signals only; runtime evidence from the workflow test is in the
  master tracker entry for this round.

## 7. Workflow test with actual permitted business records (scratch TiDB)

The full Overture workflow was re-run on the isolated scratch database with
the fixed build (browser suite 11/11 after the fixes; 13/13 Smart, 2/2
profile, 5/5 processing UI).

Actual website jobs for one merged run (`websiteJobs` persisted on the run,
ids from the worker queue):

| Job id | URL | Status | Perf/A11y/SEO | LCP | TBT | Failed audits |
|---|---|---|---|---|---|---|
| `2b304172-de13-4193-b4e0-6deff1ac90bf` | datopic.com | completed | 76/88/100 | 2582 ms | 441 ms | server-response-time, LCP, TBT |
| `3e5e7e40-e079-45ea-a643-f7acdf925d56` | techprocompsoft.com | completed | 95/86/75 | 2305 ms | 18 ms | LCP |
| `910b1e20-a41e-4dae-a709-1fcbd58007fd` | hrms.shurttech.com | completed | 67/87/92 | 5368 ms | 35 ms | meta-description, LCP |
| `28631042-36aa-4dcd-b041-3e23a94cb7da` | saasmart.in | failed | - | - | - | DNS_FAILED |
| others (`893777d7…`, `9c7915c0…`, `b555930b…`, `c73290f5…`, `00724432…`) | - | running/pending at snapshot | - | - | - | - |

Runtime consumption of the `4860241` website scoring (stored candidates):
`prelim=35 -> final=38`, `breakdown.website=3`, signals
`performance,seo,accessibility` (one per domain), each explained, e.g.
`Website evidence: Accessibility 86/100 matches approved offer "Website
Development" (+1); potential prospect only - no buying intent implied`.
No candidate crossed the approved threshold from an audit alone.

AI execution in scratch: the scratch seed has no Ollama provider row
(`tick failed: Ollama provider row does not exist`), so no local inference
job can be enqueued there and `aiCalls` stays 0 - a fixture limitation, not
a product behavior. Production evidence for the same stage is job
`0a6d8bdd-977c-4dc4-829b-5eeda18d2bab` (11:32:53Z-11:33:23Z, completed,
model qwen2.5:3b), which the fixed 40 s wait now covers.
