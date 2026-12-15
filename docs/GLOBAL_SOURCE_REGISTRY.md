# Global Source Registry

Date: 2026-12-15
Scope: what is actually integrated, what is merely configured, and what needs owner authorization
Status: Honest inventory; the metadata registry module is a next milestone

## 1. Status vocabulary

- **Verified**: exercised in this repository's tests or against the real source.
- **Authorization required**: access exists only with owner credentials, a written permission or a paid/partner agreement.
- **Manual only**: platform terms allow human review, not automated collection.
- **Unsupported**: no permitted access method for this use.
- **Documented, not integrated**: an official API/dataset exists, but no connector is implemented.

## 2. Implemented and verified

| Source | Method | Status | Notes |
|---|---|---|---|
| Generic RSS/Atom/JSON feed | `lib/ai/requirement-feed.ts` + SSRF-safe retrieval | Verified | Explicit owner authorization per URL; entries are untrusted |
| Authorized HTTPS page | `lib/ai/safe-url.ts` | Verified | HTTPS only, private hosts blocked, 2 MB / 12 s limits |
| Document upload (PDF/DOCX/TXT) | `lib/ai/document-text.ts` | Verified | No OCR; scanned PDFs reported honestly |
| Reviewed CSV import | Discovery workbench | Verified | Reviewed records only |
| First-party inbound enquiries | Webhook/chatbot paths | Verified | Existing CRM lead linked, never auto-contacted |
| FreeTender feed | Owner-authorized RSS | Verified retrieval | 50 entries per page, `country`/`sector` params, `page` pagination; current content is hardware/consumables and yields no ERP/CRM requirement |
| LinkedIn / Justdial / IndiaMART / TradeIndia | Manual metadata sources | Manual only | Never scraped or automated |
| Google Places, Apollo, Hunter, PageSpeed, YouTube, X, Reddit | Platform data-source credentials | Configured | Places (New) returned 403 until the API is enabled; Apollo/Hunter/PageSpeed/YouTube tested connected; X/Reddit not configured |
| Local Ollama worker | `scripts/worker-local.js` | Verified | Private localhost worker; grounded extraction; offline fallback |
| EU TED | Official Search API (`api.ted.europa.eu/v3/notices/search`) | Verified | Openly accessible, no key; connector `lib/ted.ts` + `POST /api/v1/research/ted`; live probe HTTP 200 (27,894 notices) |

## 3. Evaluated, not integrated

| Source | Access finding | Status |
|---|---|---|
| Upwork | Official API requires an approved OAuth app; terms restrict data use and communication must stay on-platform | Authorization required |
| Freelancer.com | Official API requires an app key and terms acceptance | Authorization required |
| PeoplePerHour, Truelancer, Fiverr, Guru, Contra | No verified permitted discovery API in this environment | Manual only until verified |
| LinkedIn | Partner-only APIs; no scraping | Unsupported for automated discovery |
| Indeed, Naukri, Foundit, Wellfound, Internshala, Dice | Employer/partner APIs or no public API; job data restricted | Authorization required / manual only |
| Remote OK, We Work Remotely | Public feeds exist with attribution terms; not tested here | Documented, not integrated |
| GeM, CPPP, state portals, NICSI | No documented open API for this use; written authorization needed | Authorization required |
| UK Contracts Finder / Find a Tender | Official OCDS data | Documented, not integrated |
| EU TED | Official Search API - openly accessible, no authentication | **Verified and integrated** (`lib/ted.ts`, `POST /api/v1/research/ted`; live probe HTTP 200 with 27,894 matching notices) |
| CanadaBuys | Open tender datasets | Documented, not integrated |
| SAM.gov | Opportunities API requires an API key | Authorization required |
| AusTender | Open OCDS data | Documented, not integrated |
| Singapore GeBIZ | No open API for this use | Authorization required |
| UAE procurement portals | Varies per entity | Authorization required |

## 4. Non-negotiable rules

- Never scrape restricted platforms, bypass CAPTCHA/login, or harvest personal contact details.
- Never submit proposals, spend Connects or pay tender fees automatically.
- Every source keeps its attribution and original link.
- A source listed here is not operational until a connector is verified.

## 5. Owner actions

1. Provide API credentials / written permissions for any marketplace or procurement source to be integrated.
2. Confirm terms for public datasets (TED, Contracts Finder, CanadaBuys, AusTender) before connectors are built.
3. Enable Google Places (New) if Places discovery is wanted.
4. Provide authorized requirement feeds (RSS/Atom/JSON) - the only source type usable today without new credentials.
