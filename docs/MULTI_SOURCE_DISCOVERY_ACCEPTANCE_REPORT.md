# Multi-Source Discovery Acceptance Report

Date: 2026-12-15
Scope: TED integrated into the main Find Customers workflow, reusable source orchestration and browser acceptance
Status: Tasks 1-3 implemented and browser-verified; live-source qualification remains an owner action

## 1. EU TED inside the main workflow

Before this change TED was only a manual Sources-panel search. Now:

1. The Smart panel resolves the selected approved ICPs (products, positive keywords).
2. When Market is International or Both, TED is searched automatically through `POST /api/v1/research/ted` (no key, official open API).
3. TED notices are normalized with `tedNoticesToEntries` into the existing discovery entry shape (buyer labelled as organization, buyer country as location, closing date, CPV codes, official notice URL).
4. The server validates entries against authorized sources (saved feeds plus the official TED source), then runs the existing extraction, product matching, ICP qualification, expiry/withdrawal and duplicate detection.
5. Results appear in the same ranked dashboard, split into verified requirements and inferred prospects, with rejected entries and reasons.

No second qualification engine was created and no notice link is fetched.

## 2. Multi-source orchestration

`lib/ai/source-orchestration.ts`:

- bounded concurrency (default 3, max 10);
- per-source timeout and a shared cancellation signal;
- per-source outcomes: ok / failed / timeout / cancelled, item count, error and duration;
- combined items and an error list - **a failed source never erases another source's results**.

The Smart panel uses it for authorized feeds and TED together, and reports per-source errors in the run notices.

## 3. Browser acceptance (isolated TiDB, authenticated)

`node e2e/smart-discovery.cjs` - **13/13 steps passed**, including a new step: an international run with a stubbed TED response.

Observed in that step:

- the TED notice reached the main run (`Nordic Manufacturing AB` appears in the dashboard);
- the run scanned at least 8 entries across the saved feed and TED;
- the TED notice was rejected with `minimum score`, and its reasons include "Buyer industry is not stated in the source" and remote-delivery handling - it was not rejected merely for being foreign;
- no duplicate or fabricated result was created.

## 4. Live-source evidence vs fixtures

- Live TED API: verified earlier this session with the real endpoint (HTTP 200, 27,894 notices for the probe query).
- The authenticated browser run used a controlled TED fixture so that the test is deterministic; the `/api/v1/research/ted` route itself calls the real API in production.
- Live FreeTender feed: verified earlier; its current content is hardware/consumables and yields no ERP requirement.
- A fully live qualification of a relevant TED notice has **not** been demonstrated yet: it needs an authenticated production run with real notices and an owner session. Raw notice counts are not qualified leads.

## 5. Engine correction

- Buyer industry is now a rejection reason only when the source actually states an industry (`industryStated`). An unknown industry is reported as "Buyer industry is not stated in the source" and no longer counts as a mismatch, so foreign notices are not rejected for missing data. A stated mismatch is still rejected.
- Product token matching ignores stop words (`productTokens`), so "and" can never be a product match.
- Tender demand verbs ("supply of", "purchase of") are recognized.

## 6. Validation

Type check passed; 435 unit tests passed (1 opt-in Ollama test skipped); 13 TiDB integration tests passed; production build 58/58 pages; Smart browser acceptance 13/13.

## 7. Limitations

- Only TED and owner-authorized feeds are usable sources today. UK Contracts Finder, Find a Tender, CanadaBuys, SAM.gov, AusTender, GeBIZ, GeM and CPPP remain documented or authorization-required.
- Eligibility is displayed from the notice text when present; the platform does not certify that the company is eligible.
- No deployment of this milestone has been made.
