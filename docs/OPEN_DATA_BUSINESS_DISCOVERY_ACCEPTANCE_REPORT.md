# Open Data Business Discovery Acceptance Report

Date: 2026-12-15
Scope: zero-cost live business discovery from Overture Maps Places, keyless website intelligence and source status
Status: Live Overture retrieval and bounded website checks verified; runtime integration and PageSpeed scoring not completed

## 1. Overture Maps Places - live retrieval (Task 1)

- Official dataset: `s3://overturemaps-us-west-2/release/2026-11-18.0/theme=places/type=place/*.parquet` (latest release listed on the public bucket at the time of the run).
- Tooling: local DuckDB (installed for this pilot). No application dependency was added.
- Bounded query: Noida/Greater Noida bounding box (`77.28-77.50 E`, `28.50-28.66 N`), locality filter `%noida%`, `LIMIT 20`, 2 threads, 1 GB memory limit. The worldwide dataset was not downloaded.
- Retrieved: **20 business records**, all with `addresses[1].locality` Noida or Greater Noida.
- Fields retrieved: name, category, basic category, confidence, website array, country/locality/region, source dataset, source license/provider, coordinates.
- Provenance in this sample: `meta` and `Microsoft` (record-level `sources` field). Dataset release recorded: `2026-11-18.0`.
- No personal email addresses or phone numbers were selected.
- Licensing/attribution: Overture Places is open data; upstream provider terms (Meta, Microsoft) and Overture attribution requirements still apply. The raw records were only used for this bounded pilot and were not persisted in the application.

Example records (verbatim from the dataset): Skylabs Solution India Private Limited (`software_development`), HSAD India (`advertising_agency`), Manthan Experts (`financial_service`), Adam's Genetics (`laboratory_testing`), IndianOil-Adani Gas Pvt. Ltd. (`energy_company`).

## 2. Website intelligence (Task 3)

Keyless PageSpeed Insights was tested on five business websites:

- Result: **HTTP 429 for all five** - "Quota exceeded ... Queries per day ... pagespeedonline.googleapis.com". Keyless access is quota-limited, as the task anticipated.
- A configured PageSpeed API key (or a project key) is therefore required for reliable scoring. Local Lighthouse was not available and was not installed.

Bounded availability probe (one request per site, no crawling):

| Website | HTTP | Title | Viewport meta |
|---|---|---|---|
| manthanexperts.com | 200 | Chartered Accountant Services | yes |
| skylabstech.com | 200 | Skylabs solution ITS company | yes |
| hsad.co.in | 200 | HSAD India creative solutions | yes |
| adamsgenetics.com | **500** | WordPress Error | yes |
| ioagpl.com | 200 | Home - IOAGPL | yes |

A website returning HTTP 500 is an **observed technical problem** - a website improvement prospect signal, not proof that the business wants to buy. No mobile usability, performance or accessibility score is claimed without PageSpeed.

## 3. Pilot summary (Task 6)

| Metric | Actual |
|---|---|
| Source records retrieved | 20 |
| Unique businesses | 20 |
| Records with a website field | 16 |
| Usable independent business websites | 11 (others were social/aggregator links: YouTube, Instagram, Zomato, dottt.me, iCareHeal) |
| Websites analyzed | 5 |
| Reachable websites | 4 (HTTP 200, HTTPS) |
| Confirmed technical problem | 1 (adamsgenetics.com HTTP 500) |
| Relevant inferred prospects | 20 classified as potential customers/website prospects; none is an explicit buyer requirement |
| Rejected businesses | 0 at record level; 9 records had no usable independent website |
| Explicit buyer requirements | 0 - open directory records cannot establish purchasing intent |
| Additional API expenditure | INR 0 |

Missing website URL is **not** treated as proof that a business has no website.

## 4. Dynamic planning and integration (Tasks 2 and 4)

- Dynamic planning exists in principle: the business context resolver derives segments, locations, products and signals, and the Smart search uses approved ICPs. The Overture query in this pilot used a fixed Noida box and did not yet generate categories from the ICP.
- **Not integrated**: Overture is not yet registered in the runtime source registry nor executed by the multi-source orchestration. DuckDB is a local Python tool; the application is Node/Next.js, and the intended home is the existing local worker rather than a Vercel function. This is the main remaining implementation work.
- Opportunity modes (explicit requirement, potential customer, website prospect, international outsourcing) already exist and apply to these inferred prospects.

## 5. Local AI analysis (Task 5)

Not run for this pilot. The Ollama worker has no recent inference runs and the smart run did not include Overture entries. Objective evidence above is kept separate from any AI inference.

## 6. Additional explicit-demand sources (Task 7)

UK Contracts Finder was not implemented in this milestone. Its official open-contracting documentation is recorded in `docs/GLOBAL_SOURCE_REGISTRY.md`; no owner credentials are assumed, and no connector is claimed.

## 7. Validation (Task 8)

- No application source code changed in this milestone (only docs and local `tmp/` pilot scripts), so the last validated application state remains commit `8231ac9`: type-check passed, **438 unit tests passed** (1 opt-in skipped), production build 58/58.
- The TiDB integration suite from the previous milestone passed 13/13.
- The authenticated browser suite was **not rerun** for this milestone; it last passed 13/13 before the opportunity-mode label change and has not been rerun since. This is reported honestly rather than claimed.
- No deployment was made.

## 8. Source limitations and blockers

- Overture requires a local DuckDB/Python runtime; no Node connector exists yet.
- PageSpeed needs a Google API key for reliable use; keyless quota is exhausted.
- Google Places (New) remains not enabled/billed; Apollo/Hunter are paid.
- Marketplace APIs (Upwork, Freelancer) need owner OAuth apps and terms acceptance.
- No live private-sector customer opportunity has been demonstrated; open directory records are prospects only.

## 9. Owner actions

1. Approve adding a DuckDB-based Overture connector to the local worker (no paid API).
2. Provide a PageSpeed API key (free tier) for website scoring.
3. Approve marketplace credentials/permissions for freelance discovery.
