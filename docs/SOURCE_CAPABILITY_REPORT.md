# Source capability · 14 December 2026

| Source | Evidence and boundaries |
|---|---|
| Google Places API (New) | The single Medhavya tenant has no Google override. The global platform record is enabled and decrypts through resolveDataSource. A disabled company override would suppress fallback. No key was displayed or stored. |
| Google live result | At **04:15:41 IST**, a single valid Text Search for India Gate New Delhi with pageSize 1 and the places.id mask returned HTTP **200**, one valid ID. No ID was saved. This establishes access from the verification host. No Google console, Vercel egress or detailed-search access was verified. |
| Saved test | The global test saved on 13 December at 11:00:15 IST reported CONNECTED on HTTP 400 for a blank query. Local V2 downgrades that evidence to configured and requires a successful ID result. No saved state was changed. Prior 403s remain historical. |
| Detailed search | Both paths POST to [places.googleapis.com/v1/places:searchText](https://developers.google.com/maps/documentation/places/web-service/text-search) with a key header. The production-style search joins the query and location, caps page size at 20 and asks for address, display name, website, international phone, ratings, review count and Maps URI. These can trigger Enterprise pricing. No such test was made. |
| Other configured integrations | Saved connected states for Apollo, Hunter, YouTube and PageSpeed are historical. No fresh calls or paid enrichment. X and Reddit have adapters. Live permission and availability are unknown. |
| RFPs, government procurement, tenders, notices | Manually verified public records with URL, organization, scope, dates, cancellation and eligibility. Original RFP and official amendment reviewed in the [pilot](MEDHAVYA_FIRST_BUSINESS_DISCOVERY_REPORT.md). No automatic portal feeds. |
| Company and first-party evidence | Owner-authorized requests, supplier/distributor needs and inbound evidence with HTTPS references, including CSV. Existing webhooks and forms are separate. No automatic inbox synchronization. |
| Website | First-party owner-supplied excerpt or structured export, explicit evidence attribution. No crawling. Inferred issues cannot prove a request. |

Google lists Text Search Essentials (IDs Only) with unlimited free usage in its [global price list](https://developers.google.com/maps/billing-and-pricing/pricing) and [India price list](https://developers.google.com/maps/billing-and-pricing/pricing-india). This covers the one-field check only. Remaining commercial allowance, account restrictions and billing records are unknown. No billing or API restrictions were changed.
