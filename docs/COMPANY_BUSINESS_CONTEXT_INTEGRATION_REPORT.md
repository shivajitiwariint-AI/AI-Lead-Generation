# Company Business Context Integration Report

Date: 2026-12-15
Scope: unified business context resolver, consumption audit, setup suggestions and company registration UI
Status: Implemented and validated locally; not deployed

## 1. What already existed (verified in code)

`CompanyProfile` stores `industry`, `website`, `description`, `products`, `services`, `properties`, `salesObjectives`, `targetMarket` (JSON) and `onboardingCompleted`. The `/company` page edits all of them through `PUT /api/v1/company-profile`.

Consumption before this change:

| Field | Consumed by | Evidence |
|---|---|---|
| products / services / properties | offer matching (`loadOffers`) | `lib/ai/matching.ts` |
| salesObjectives | qualification, email drafting, research | `lib/ai/qualification.ts`, `lib/ai/email.ts`, `lib/ai/research.ts` |
| targetMarket | orchestrator, real-estate, search schedule, software outreach, pilot | `lib/ai/orchestrator.ts`, `search-schedule.ts`, `real-estate.ts`, `software-outreach.ts`, `pilot.ts` |
| targetMarket / ICP | **Smart Discovery** | before this change: only the approved Strategy profile and ICP were read; company services, properties and sales objectives were **not** part of Smart search planning |

This was the confirmed gap: the fields existed and were used by some agents, but Smart Discovery did not read the unified business context.

## 2. What was implemented

### Unified resolver - `lib/business-context.ts`

`resolveBusinessContext({ company, icps, sources, policies })` returns one normalized object:

- company identity (industry, website, description, target segments, locations, company sizes, notes);
- catalogue (products and services with keywords, features, industry, target customer, problem solved, active flag, currency);
- properties, sales objectives, approved ICP versions, authorized sources;
- policies derived from properties/policies: markets, delivery models, contract types, currencies, languages, remote delivery;
- `searchSignals`, `planningSignals` (company-derived query shaping), `negativeSignals`;
- a completeness checklist with per-section status, detail and **impact on discovery**.

It only reads existing data: nothing is written, approved or invented.

### API - `GET/POST /api/v1/business-context`

- `GET`: resolved context + completeness for the current tenant (`company` module, tenant-scoped).
- `POST`: deterministic setup suggestions for preview (`settings:read`). It never saves.

### Setup suggestions - `lib/business-suggestions.ts`

Suggestions are derived only from data the tenant already entered (catalogue, approved ICPs, properties) or from the registered industry template:

- company description (assembled from catalogue names), target segments/locations/customer size (from approved ICPs);
- sales objectives (one generic objective per active product);
- missing product/service keywords (from item name, features and meaningful name tokens);
- supported currencies (from catalogue currencies);
- ICP recommendations for products without an approved ICP;
- industry-template intent signals and negative keywords (clearly labelled as template defaults);
- a runtime business-context instruction block for agent configuration.

Every suggestion shows its rationale and source. ICP-side suggestions are marked "apply on the ICP Profiles page". Existing values are never overwritten.

### Smart Discovery integration

- The discovery route resolves the tenant context and passes `planningSignals` into the Smart search.
- `Search.planningSignals` is a new optional field: `planSearch` adds it to the query signals, but it is **not** part of the hard keyword filter. Company context can shape queries without weakening qualification.
- Approved ICPs still drive products, target industries, keywords, exclusions and the qualification threshold.

### Company registration UI

- New "Business context completeness" card: score bar, missing/partial sections, their detail and how each affects discovery.
- "AI Business Setup · suggest missing details" previews grouped suggestions with checkboxes; "Apply selected to form" fills the existing form fields only. **Nothing is saved until the owner presses Save profile**, and the existing PUT keeps manual values.
- Existing fields, forms, APIs and tenant data are reused; no duplicate company module was created.

## 3. Validation

| Check | Result |
|---|---|
| Type check | Passed |
| Unit tests | 412 passed, 1 opt-in Ollama test skipped (49 files) |
| New resolver/suggestion/matching tests | 9 passed |
| Production build | 58/58 pages |
| Smart Discovery browser acceptance | 12/12 steps, including the AI Business Setup step on `/company` |
| Evidence Auto-Fill regression | 21/21 steps |
| TiDB integration tests | 13 passed |

## 4. Remaining gaps (next milestones)

- Product catalogue cards still use compact placeholder-only inputs; visible field labels, grouping and collapsible cards are the next UI milestone.
- Suggestions are deterministic. Optional local-Ollama polishing of the description (with strict grounding and preview) is not implemented yet.
- Other agents (qualification, email, research, orchestrator) still read profile fields directly; routing all of them through the resolver is the next integration step.
- Market scope (domestic/international/both) and opportunity-type selection in Smart Discovery are not implemented yet; buyer location is still a hard filter and delivery location is not modelled separately.
- No authenticated production UI verification was possible without an owner session.

## 5. Owner actions

1. Fill Services, Properties and Sales Objectives on `/company` (the production review showed them empty) - the completeness card now lists them.
2. Approve the remaining ICP drafts before they can execute.
3. Verify the company page in production after the next deployment.
