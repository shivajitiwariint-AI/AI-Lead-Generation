# Authorized Requirement Discovery — Report

Date: 2026-12-14
Status: Authorized-feed discovery implemented and validated with fixtures; live third-party discovery remains blocked pending owner authorization.
Paid spend: INR 0. No scraping, portal login, CAPTCHA/paywall bypass or autonomous crawling was added.

## 1. Definition used here

"Requirement discovery" means finding organizations that have publicly expressed a real purchasing or business need, with enough source evidence to review. It is not website-problem inference and it is not a list of lookalike companies.

A record is only treated as an explicit buying requirement when:

- the source contains explicit demand language;
- the source is authorized for this use;
- the record has a recognizable organization and source;
- the reviewer has opened/reviewed the original source;
- the reviewer manually approves the evidence.

Inferred business opportunities remain labelled as inference and never become confirmed buying intent.

## 2. What is automated

1. **Approved-ICP query planning** — `planSearch` combines approved products, approved ICP buyers/keywords/exclusions, locations and the search mode into up to six bounded queries. It records zero external calls, zero AI calls and INR 0 cost at plan time.
2. **Explicit source retrieval** — the reviewer supplies an HTTPS RSS 2.0, Atom or JSON Feed URL and confirms authorization. The server retrieves it with SSRF protection and strict size/time limits.
3. **Feed normalization** — entries are parsed into title, public HTTPS link, summary, published date and feed URL. HTML and scripts are stripped; insecure/relative links and duplicates are skipped; the list is capped at 50 entries.
4. **Evidence extraction** — selecting an entry fills the review text and runs the same deterministic extractor (and optional local AI) used for pasted text. Fields carry excerpts and a `verified_source`, `inferred`, `missing` or `conflict` classification.
5. **Qualification preview** — the existing evidence evaluator shows score, classification, reasons, missing information and duplicate diagnostics before acceptance.

## 3. What stays manual (by design)

- Authorizing the source and confirming commercial-use/retention terms.
- Choosing the feed URL and selecting which entry to review.
- Opening the original source to verify the facts.
- Resolving conflicts and ambiguous dates.
- Approving the evidence and accepting it into the CRM.
- Any outreach or campaign action.

Feed entry links are not fetched by the server. Selecting an entry only copies its title/summary into the review box; the reviewer must open the original source separately.

## 4. Source status

No requests were made to the following sources during this work. Findings are based on their published access terms/absence of a documented public API.

| Source | Finding | Status |
|---|---|---|
| Central Public Procurement Portal (eprocure.gov.in) | No documented public API for this use; automated collection needs written authorization | BLOCKED |
| GeM (gem.gov.in) | Public opportunity pages; no open API documented; seller/buyer terms apply | BLOCKED |
| State government procurement portals | Varies by state; some publish feeds, each needs its own terms review | BLOCKED |
| Official organization procurement pages | Public pages but no blanket reuse permission | BLOCKED |
| Corporate procurement notices / RFQs | Mostly HTML; require site-specific permission | BLOCKED |
| RSS / XML / JSON requirement feeds | Supported end-to-end when the owner supplies an authorized feed | READY |
| First-party enquiries | Existing inbound webhook/chatbot paths | AVAILABLE |
| Manual research / CSV import | Discovery workbench evidence + CSV import | AVAILABLE |

## 5. Implementation

- `lib/ai/requirement-feed.ts` — RSS 2.0, Atom and JSON Feed parsing, entity decoding, HTML/script stripping, HTTPS-only entry links, duplicate removal, 50-entry cap, skipped-entry counts.
- `app/api/v1/research/evidence/feed/route.ts` — authenticated, tenant-guarded, `research`/`leads:read` permission, 6 requests/minute per tenant and user, explicit `authorized: true`, SSRF-safe retrieval, structured errors.
- `lib/ai/safe-url.ts` — HTTPS-only fetch, DNS/private-IP blocking, redirect re-validation, 12-second timeout, 2 MB cap, raw XML/JSON retained for the feed parser.
- `components/discovery-workbench.tsx` — "Requirement feed" mode, authorization checkbox, entry list, warnings, "Use this requirement" action, then the normal extract/review/apply flow.
- `lib/ai/discovery-strategy.ts` — approved-ICP query planning and explainable qualification.
- `lib/ai/evidence-search.ts` — duplicate diagnostics so the same buyer is not accepted twice.

## 6. Verification

- Feed parser unit tests: RSS with executable HTML stripped, Atom links/entities, JSON Feed content, URL-shaped ids, insecure/duplicate/relative links skipped, 50-entry cap and malformed/empty/unsupported input rejected.
- SSRF tests: private and IP-literal URLs rejected for URL and feed routes; redirect re-validation and size/time limits covered.
- Browser acceptance (21/21): private feed blocked; authorized fixture feed listed 2 entries; selecting one extracted the fictional buyer; source authorization stayed manual; qualification and duplicate handling passed.
- Full suite: 390 unit tests passed, 13 isolated TiDB integration tests passed, build passed (58/58 pages).
- No live third-party feed was supplied or fetched. The feed browser step used a local Playwright fixture, so it verifies the code path, not a real publisher's feed.

## 7. Honest limitation

The implementation does **not** claim that live external requirement discovery is working. It provides a safe, explicit path for an owner-authorized feed and proves that path with isolated fixtures. Until an authorized feed or written source permission is supplied, genuine third-party discovery remains blocked. The product continues to rely on manual research, CSV import and first-party enquiries.

## 8. Using an authorized feed

1. Obtain an RSS/Atom/JSON feed URL and written permission covering automated retrieval, commercial use and retention.
2. Open Research → Evidence → Requirement feed.
3. Enter the HTTPS URL and confirm the authorization checkbox.
4. Load entries; review the title, published date and summary.
5. Select "Use this requirement", open the original source, and verify each fact.
6. Apply the extracted values, confirm source authorization, and add the reviewed evidence.
7. Run Evidence Search with an approved ICP; review qualification reasons before accepting into CRM.

Recommended feed shape (JSON Feed example):

```json
{
  "version": "https://jsonfeed.org/version/1.1",
  "title": "Authorized buyer requirements",
  "items": [
    {
      "id": "rfp-2026-001",
      "title": "ERP implementation requirement",
      "url": "https://buyer.example/rfp/2026-001",
      "summary": "Buyer organization invites proposals ... closing date ...",
      "date_published": "2026-12-01T00:00:00Z"
    }
  ]
}
```

## 9. Next owner actions

1. Provide one or more authorized feed URLs, with source terms.
2. Approve the six Medhavya ICP drafts so approved-ICP query planning can use them.
3. Provide a production owner session for authenticated verification.
4. Keep paid AI inference disabled if the zero-spend policy remains in force.
