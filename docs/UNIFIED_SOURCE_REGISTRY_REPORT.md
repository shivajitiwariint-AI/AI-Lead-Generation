# Unified Source Registry Report

Date: 2026-12-15
Scope: runtime source registry over the existing source management
Status: Registry module and read-only API implemented; static metadata is honest, not all sources are operational

## 1. What was built

`lib/discovery-source-registry.ts` defines every known discovery source with: id, name, official website, category, supported countries/industries, opportunity types, access method, search capabilities, filters, pagination, authorization requirement, cost, rate limit, attribution, terms reference, status and operational limitations.

`GET /api/v1/research/source-registry` (tenant-guarded, `research` module, `leads:read`) returns:

- the static source definitions;
- a status summary;
- this tenant's runtime state: whether saved authorized feeds exist and the last successful retrieval per source, derived from `ResearchSource` and `ResearchRun` - no duplicate source settings were created.

`selectDiscoverySources({ opportunityTypes, country, statuses, category })` lets the platform pick compatible sources (used by tests and available for future orchestration).

## 2. Status summary at this commit

| Status | Meaning | Examples |
|---|---|---|
| verified | exercised in this repository or against the live source | TED (live API probe), authorized feeds, inbound enquiries, CSV import, website review |
| authorization required | needs owner credentials, a platform account or written permission | Upwork, Freelancer, SAM.gov, GeM, CPPP, GeBIZ, Indeed, Naukri, Dice, Apollo, Hunter, Google Places |
| manual only | platform terms allow human review only | PeoplePerHour, Fiverr, Guru, Truelancer, Contra, Foundit, Wellfound, Internshala |
| unsupported | no permitted automated access | LinkedIn |
| documented, not integrated | official open data/API exists but no connector yet | UK Contracts Finder, UK Find a Tender, CanadaBuys, AusTender, Remote OK, We Work Remotely |
| unavailable | none currently | - |

The exact counts come from `summarizeRegistry()` at runtime.

## 3. Runtime state rules

- A saved feed is authorized only while an approved `discovery_feed` row exists; revoking it removes the authorization.
- `lastRetrieval` is the newest Smart run that actually retrieved the source (matched from the run's recorded feeds).
- TED needs no authorization; its last retrieval is recorded when an international/both run includes TED entries.
- No source is marked operational just because it is registered.

## 4. Limitations

- Static metadata (terms, costs, rate limits) reflects the official documentation reviewed; provider terms change and must be re-checked before integrating.
- Only TED has a live-verified API in this environment. Other procurement and marketplace sources remain unconnected until credentials or written permission exist.
- The registry does not yet drive source selection automatically for every connector; Smart Discovery currently selects saved feeds plus TED by market scope.

## 5. Tests

`lib/discovery-source-registry.test.ts` (4 tests): filtering by opportunity type/country/status, unique ids, honest statuses, runtime state layering, empty runtime.
