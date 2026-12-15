# International Private Client Discovery Report

Date: 2026-12-15
Scope: international private-sector and outsourcing opportunities
Status: Market scope and remote-delivery handling implemented; no private-sector source is authorized yet

## 1. Implemented

- Smart Discovery supports **Domestic / International (remote delivery) / Both**.
- International and Both scopes set `Search.remote`: the location check no longer rejects a buyer solely for being outside the profile locations. Location still scores, and product, keyword, exclusion, expiry, industry (when stated), threshold and duplicate checks remain enforced.
- Buyer location and delivery location are treated separately in the classification: a remote buyer outside the target is labelled an international outsourcing opportunity.
- EU TED official notices are retrieved automatically for International/Both scopes and flow through the same extraction and qualification pipeline (browser-verified with a controlled fixture; the live API was verified separately).
- Country schedules (`targetMarket.searchFrequencies`) remain separate from geographic qualification.

## 2. Live-source evidence

- EU TED API: live probe HTTP 200. Notices are genuine public procurement records, mostly EU-based. TED covers private and public buyers but is procurement-oriented, not a private outsourcing marketplace.
- FreeTender feed: hardware-dominated Indian government notices; no international private requirement observed.
- No international private-client source (freelance marketplace, agency directory, corporate RFP feed) is authorized in this environment.

## 3. Blocked sources and exact owner configuration

| Source | Blocker | Owner configuration |
|---|---|---|
| Upwork | No API app | Create an Upwork OAuth app, accept API terms, confirm data retention and on-platform communication |
| Freelancer | No app key | Register an app key and accept the API terms |
| Other marketplaces | No documented permitted API | Provide written permission or keep manual review only |
| Customer privacy | GDPR/other local rules | Confirm lawful basis and retention before storing personal data |

No scraping, contact harvesting or marketplace circumvention was implemented, and no proposal was submitted.

## 4. Acceptance status

| Check | Result |
|---|---|
| International market selection | Implemented (browser-tested with TED fixture) |
| Foreign buyer not rejected only for location | Unit-tested (`remote` flag) |
| Live international private opportunity | Not demonstrated - no permitted source |
| Employment vacancy vs commercial project | Separated by classification and negative keywords; no vacancy is converted into a requirement |

## 5. Conclusion

The platform can evaluate foreign opportunities once an authorized source exists, and it does so for EU TED. Genuine international private-client acquisition still requires owner-provided marketplace credentials or a permitted feed; until then it is not claimed.
