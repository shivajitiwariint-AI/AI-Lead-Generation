# Domestic and International Search Strategy

Date: 2026-12-15
Scope: how target markets, buyer location and delivery location are handled today, and what is missing
Status: Strategy documented; remote-delivery separation not implemented yet

## 1. What exists now

- `CompanyProfile.targetMarket.locations` holds the tenant's market countries and drives per-country search schedules (`searchFrequencies`) in `lib/ai/search-schedule.ts`. Country scheduling is separate from qualification.
- ICP profiles have their own `locations` (city/state/country) and optional `companySize`.
- Smart Discovery merges approved ICP locations into the search location and the evidence engine requires the buyer/source location to contain one of the profile locations. This is a strict **buyer-location** filter.
- The company catalogue can carry currencies per product; the business context resolver derives currencies, languages, delivery models and markets from properties and policies.

## 2. Intended model (not fully implemented)

- **Buyer location** (where the customer is) and **delivery location** (where the work is performed) are separate facts.
- A remote project must not be rejected simply because the buyer is abroad. An Indian software company can serve a US, UK, EU, UAE or Singapore client remotely.
- Domestic (India) and international opportunities should both be selectable, with country-specific currency, language, eligibility, privacy and communication rules.
- Country scheduling stays separate from geographic qualification.

## 3. Gap analysis

| Capability | Today | Needed |
|---|---|---|
| Select domestic / international / both | **Implemented** in Smart Discovery (`marketScope`) | Owner acceptance in production |
| Remote delivery relaxation | **Implemented**: `Search.remote` skips the location reject while location still scores | Delivery-location field (optional) |
| Currency per market | Catalogue currency only | Currency defaults per market |
| Language requirements | Not enforced | ICP/property language policy |
| Eligibility checks | Evidence fields only (`eligibility`) | Eligibility checklist per source/country |
| International procurement connectors | None authorized | Owner-authorized APIs/datasets |

`remote` is set for international and both scopes, so a foreign buyer is no longer rejected only for location. Product, industry, keyword, exclusion, expiry and threshold filters still apply.

## 4. Recommended implementation order

1. Add `remote` (and optionally `deliveryLocation`) to the search input; when remote delivery is allowed, keep location as a scoring signal but do not reject on it. Unit-test that a foreign buyer with a matching product/industry qualifies.
2. Add the domestic/international/both selector to Smart Discovery and map it to the search.
3. Connect official international procurement datasets (TED, Contracts Finder, CanadaBuys, AusTender) once the owner confirms terms.
4. Add per-market currency/language defaults to the business context resolver.

## 5. Validation status

No international source is authorized in this environment, so no live international opportunity could be tested. Domestic live evidence is limited to the FreeTender feed (hardware-dominated, no ERP/CRM requirement). This is reported as a source limitation, not as working discovery.
