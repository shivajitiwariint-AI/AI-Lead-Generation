# Smart Discovery Live Production Fix Report

Date: 2026-12-15
Scope: live production investigation of the reported "missing organization" failure, source-quality assessment, and confirmed pipeline fixes
Status: Corrective fix released to production as `dpl_Ca5pVSpePuMmY79g4FzeP9LM1RCq` (commit `c21d76c`)

## 1. Executive summary

The reported production failure ("Unknown company · missing organization" for all entries) **was not produced by the corrective release**. Production serves `ede3afe`, but the newest Smart Discovery run in the production database is from `2026-12-15T03:01:17Z` (08:31 IST), **30 minutes before** the corrective deployment finished (08:59 IST). No run exists after the deployment; the dashboard the owner saw was the previous saved run.

Separately, the live FreeTender feed was inspected directly with the saved authorization. Its 50 current entries are almost entirely hardware, consumables and medical supplies. Even with perfect extraction there is currently **no ERP/CRM/custom-software implementation requirement in this source**, so zero qualified leads is the correct business outcome for this feed, not a parser failure. The source limitation is reported honestly rather than worked around by lowering thresholds.

Two confirmed extraction gaps were found and fixed from the live payload:

1. The feed's description format `Buyer · Country · Sector · Closes date` was not recognized as structured metadata; 7 of 50 buyer names (e.g. Indian Railways, "urban affairs department") were still lost on the deployed build.
2. Closing dates in the `Closes 24 Dec 2026` segment were not extracted.

With the fix, all 50 live entries yield an organization and a closing date. Qualification still returns zero candidates because the entries carry no ERP product signal and no buying-intent language.

## 2. Production release verification

| Check | Evidence |
|---|---|
| Deployed commit | `ede3afe` (`/api/health` → `version: ede3afe`) |
| Production deployment | `dpl_7qjUzQt8rHsAGY18QUjhpwEuAv9r` (READY), created 2026-12-15 08:59 IST |
| `ai-lead-generation-lac.vercel.app` | Alias resolves to `dpl_7qjU…` |
| `ai-lead-generation-na-957d.vercel.app` | Also resolves to `dpl_7qjU…` (no stale alias) |
| `/api/health` | 200, `version: ede3afe`, environment production |
| `/api/ready` | 200, `database: ok` |
| Newest Smart run | `cc55a7f5-…` at 03:01:17Z - **before** the deploy |
| Stale frontend bundle | Not verifiable without the owner's browser. The Smart action payload did not change between releases, so a stale tab would still have produced a new server-side run. No new run exists. |
| Outdated worker | Last local inference runs are from 2026-12-13 (embeddings and a test). No worker run since; the worker is likely offline, which only disables optional local-AI enrichment. |

Conclusion: commit `ede3afe` is serving production traffic, but the reported result cannot have come from it.

## 3. Production run data (read-only)

Medhavya tenant `https-medhavya-com` (ACTIVE). Two evidence-review runs exist in total:

| Run | Created (UTC) | Status | Scanned | Relevant | Rejected | AI calls | Cost | Rejected reasons |
|---|---|---|---|---|---|---|---|---|
| `cc55a7f5-ea82-43c0-a128-4f5ddf4b4c40` | 2026-12-15 03:01:17 | no_matches | 20 | 0 | 20 | 0 | INR 0 | missing organization ×20 |
| `c9372649-cf91-4de4-83d5-54de70096e4d` | 2026-12-15 02:38:09 | no_matches | 20 | 0 | 20 | 0 | INR 0 | missing organization ×20 |

- Extracted buyer names stored on those runs: none (`company: null` for every result).
- Requirement titles were mostly hardware: desktop computers, printers, CCTV, medical consumables, UPS, sewing machines.
- One title was `Health and Family Welfare Department Kerala · India · IT & Telecom · Closes 24 Dec 2026` - the feed description became the draft title because the title itself (`Entry and Mid Level Laptop - Notebook`) is short and the description is the first unlabelled line.
- Source/API errors: none recorded. Local AI: 0 calls.
- Authorized feeds: one active (`freetender.net`, authorized 02:37Z) and one revoked (02:36Z → 02:37Z).
- Approved evidence records: 0. Leads in CRM: 0.
- Approved ICP used: **ERP Development v4** (threshold 60, NCR locations, target Manufacturing & B2B / Retail & Wholesale, six ERP positive keywords, five negative keywords). The other ICPs are drafts.
- Approved profile: Software & IT, product `Custom CRM and ERP`, NCR locations.

## 4. Live feed inspection

The saved authorized URL was used for a small number of polite requests (feed, one pagination probe, one keyword probe, one homepage fetch). The URL itself is not reproduced here because its query may contain a token. No entry links were followed.

- HTTP 200, `application/rss+xml`, 26,921 bytes, **50 items**.
- Item shape: `<title>`, `<link>`, `<guid>`, `<pubDate>`, `<description>` where the description is `Buyer · Country · Sector · Closes date`. There is **no structured buyer element** in this feed.
- All 50 items share the same publication date, so item ordering is unstable between requests.
- Sectors: IT & Telecom 43, Manufacturing & Supply 5, Healthcare & Pharma 1, Electronics & Semiconductors 1.
- Titles are dominantly purchases of desktops, laptops, printers, toner, CCTV, servers, UPS, scanners, HSM appliances, medical supplies and furniture. Two entries are off-the-shelf software purchases (Autodesk/STAAD licences, cloud video-conferencing subscription); neither is ERP, CRM, inventory, custom development, website, AI automation, document AI or IT outsourcing.

Supported source-side controls (evidence-based):

- The saved URL already uses `country` and `sector` parameters.
- `page` paginates the feed: `page=2` returned 50 different items with zero overlap.
- The website exposes `page`, `ordering`, `open_only` and `notice_type` links.
- A `q=software` probe returned 50 items that could not be distinguished from unfiltered results (unstable ordering because all items share one publication date), so keyword filtering is **not confirmed** and is not relied upon.
- The app retrieves the first page and evaluates the first 20 entries (feed endpoint cap), while the source returns 50 per page.

## 5. Pipeline trace

| Stage | Observed |
|---|---|
| Raw feed entry | `<title>Entry and Mid Level Laptop - Notebook</title>` + `<description>Health and Family Welfare Department Kerala · India · IT & Telecom · Closes 24 Dec 2026</description>` |
| Parsed entry | title, link, summary, published (no organization field in the source) |
| Normalized content | summary collapsed to one line by HTML-to-text cleaning |
| Extraction input | title + summary |
| Extracted organization (runs in production) | none - those runs executed the pre-`ede3afe` extractor that only read labelled lines |
| Extracted organization (`ede3afe` code, live feed) | 43/50 (the Health Department entry extracts correctly) |
| Extracted organization (current fix) | 50/50, plus 50/50 closing dates |
| Relevance matching | 0 ERP/CRM product matches; 2 off-the-shelf software entries score 20 |
| Qualification | all entries rejected with `no explicit requirement` (the approved profile requires explicit demand); no entry reaches the minimum-score stage |
| UI response | old run's rejected list shown as "Unknown company · missing organization" |

Exactly where the organization was lost: the production runs were executed by the pre-fix build. On the live feed the pre-fix limitation is real for 7/50 entries (no recognizable suffix, lowercase department names); the `ede3afe` build fixes most prose cases, and this change additionally recognizes the feed's `Buyer · Country · Sector · Closes date` shape.

## 6. Confirmed fixes in this change

- `segmentMetadata` in `lib/ai/smart-discovery.ts`: when a description line ends with a `Closes …` marker, the first `·` segment is used verbatim as the organization and the closing date is parsed. No value is invented; the text comes from the source.
- Closing dates from that segment are stored on drafts.
- Rejected-entry diagnostics now include score, matched product, extraction method (deterministic/local AI), reasons and the source link.
- The Smart dashboard now warns when a search attempt did not complete: the results below are explicitly labelled as the previous saved run with its timestamp, so an old run cannot be mistaken for a new failure.

Not changed: qualification thresholds, ICP matching, location rules, hardware handling (no global blacklist), tenant isolation, RBAC, approval gates.

## 7. Which failure category applies

| Category | Verdict |
|---|---|
| No relevant requirements available from the source | **Primary** - the live feed has no ERP/CRM/software-implementation requirements |
| Parser or extraction failure | Was real in the pre-fix build; residual 7/50 gap on the live format now fixed |
| Incorrect ICP matching | No - no ERP product signal exists in the entries |
| Incorrect geographic filtering | No - a nationwide-location diagnostic still yields 0 candidates |
| Qualification engine defect | No - no entry reaches the product/threshold stage; `no explicit requirement` is accurate |
| Local worker unavailability | Not the cause of zero results; it only disables optional enrichment (no recent worker runs) |
| Stale displayed result | **Yes** for the owner's observation - the newest run predates the release |

## 8. Business acceptance

Live-data evidence: 50 real authorized entries, 50/50 organizations and closing dates extracted by the fixed pipeline, 0 qualified opportunities for the ERP Development ICP. The source currently provides government hardware/consumable procurement, not ERP/CRM/custom software requirements. No lead was fabricated and no threshold was reduced.

The source limitation should be stated to the owner: this feed cannot produce ERP implementation leads today, regardless of extraction quality. Better sources would be procurement feeds with software/consulting categories, first-party enquiries, or an owner-authorized keyword-filtered feed if the provider supports one.

## 9. Validation

| Check | Result |
|---|---|
| Type check | Passed |
| Unit tests | 403 passed, 1 opt-in Ollama test skipped (46 files) |
| TiDB integration tests | 13 passed (2 files) |
| Production build | Compiled successfully, 58/58 static pages |
| Smart Discovery browser acceptance | 11/11 steps |
| Live-feed analysis (authorized, read-only) | 50 entries; 50 organizations; 50 closing dates; 0 qualified |
| Production release check | `ede3afe` live; no post-release run |

Browser artifacts: `docs/SMART_DISCOVERY_BROWSER_RESULTS.json`, `docs/smart-discovery/`.

## 10. Release status and rollback

- Released 2026-12-15: `dpl_Ca5pVSpePuMmY79g4FzeP9LM1RCq` (READY, production), commit `c21d76c`, aliased to `https://ai-lead-generation-lac.vercel.app`.
- Rollback target: `dpl_7qjUzQt8rHsAGY18QUjhpwEuAv9r` (commit `ede3afe`).
- No migration or configuration change is involved.
- Post-deployment smoke tests: `/api/health` 200 (`version: c21d76c`), `/api/ready` 200 (`database: ok`, 10 ms), `/research` 307 to sign-in, `/auth/signin` 200, unauthenticated `/api/v1/research/discovery` 401 JSON.
- Existing ICP profiles, authorized feeds, products, evidence records and production data were not modified.

## 11. Owner actions

1. Hard-refresh the Research page (or sign out/in) and run Smart Discovery again so a post-release run is saved; the previous run is clearly labelled until then.
2. Approve the remaining ICP drafts if they should be usable.
3. Confirm whether FreeTender supports keyword filtering; if it does, narrow the saved feed URL. Multiple saved feed URLs can cover different sectors or pages.
4. Consider adding a broader location (e.g. India) to the ICP/profile if nationwide tenders are acceptable, or keep NCR-only targeting.
5. Run the authenticated search after the next release and share the new run; its diagnostics will now show per-entry extraction and rejection details.
