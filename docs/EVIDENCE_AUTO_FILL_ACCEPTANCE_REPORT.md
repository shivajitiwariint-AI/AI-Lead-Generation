# Intelligent Evidence Auto-Fill — Acceptance Report

Date: 2026-12-14
Environment: isolated scratch TiDB database `ai_lead_gen_ui_test`, production build served at `http://127.0.0.1:3002`, Chromium via Playwright.
Result: **21/21 browser steps passed** on a clean database.

## 1. Purpose

Verify the complete reviewer journey with real application code and real database writes on a disposable database:

- approve a free-only discovery profile for a fictional tenant;
- open Evidence with Auto-Fill above the form;
- preview an approved ICP without mutating it;
- paste/extract and preserve manual input;
- apply, replace and invalidate extracted values;
- resolve conflicting dates manually;
- verify local-AI fallback;
- import TXT, PDF and DOCX;
- block SSRF for URL and feed import;
- list authorized feed entries and extract a selected requirement;
- import CSV and save reviewed evidence;
- run Evidence Search with qualification reasons;
- accept into CRM and verify duplicate handling;
- reject a cross-tenant ICP id;
- reject unauthenticated extraction.

No production data was read or written. All tenants, companies, requirements and URLs in the fixtures are fictional.

## 2. Test harness

- Database: `ai_lead_gen_ui_test`, recreated from scratch before the run.
- Migrations: applied with `prisma migrate deploy`.
- Seed: `e2e/harness/seed-ui-test.js` created the owner tenant (`ui-test-co`, `ui-owner@example.com`, `COMPANY_OWNER`) with two ICPs (one approved), three products and the free-only discovery profile.
- Second tenant: `e2e/harness/add-other-ui-tenant.js` created `other-ui-test` with an approved "Other Tenant Secret ICP" used for the isolation test.
- App: `npx next start --hostname 127.0.0.1 --port 3002` with `DATABASE_URL`, `NEXTAUTH_URL` and `APP_URL` pointed at the scratch environment.
- Browser: installed Chromium through `@playwright/test`; viewport 1440×1000.
- Runner: `node e2e/evidence-autofill.cjs`.
- Raw result: `docs/EVIDENCE_AUTOFILL_BROWSER_RESULTS.json`.
- Screenshots: `docs/evidence-autofill/`.

## 3. Results

| # | Step | Observed result | Screenshot |
|---|---|---|---|
| 1 | Approve free-only discovery profile for fictional tenant | Profile approved; discovery state persisted for the scratch tenant. | `01-profile-approved-evidence-tab.png` |
| 2 | Open Evidence tab with Auto-Fill above the evidence form | Four modes visible: Paste text, Upload document, Authorized URL, Requirement feed. | `02-autofill-panel.png` |
| 3 | Approved ICP preview derives configuration without changing the ICP | Preview rendered buyer, location, products and keywords; ICP record unchanged. | `03-approved-icp-preview-applied.png` |
| 4 | Paste, extract and preserve a manually entered value | Extracted fields shown with excerpts; manually entered company preserved. | `04-extraction-result.png` |
| 5 | Apply extracted values without overwriting manual data | Empty fields filled; manual company remained. | `05-applied-evidence-form.png` |
| 6 | Explicit replacement overwrites the manual value | "Replace values I already entered" replaced the manual value only when checked. | `06-replaced-manual-value.png` |
| 7 | Changing source text invalidates a stale extraction | Result cleared on input change; stale response was not applied. | — |
| 8 | Conflicting closing dates require a manual decision | Conflict surfaced; no automatic date chosen; reviewer selected a value. | `07-conflict-manual-resolution.png` |
| 9 | Local Ollama toggle falls back transparently when the worker is offline | Deterministic result returned with a visible fallback notice; no paid call. | `08-local-ai-fallback.png` |
| 10 | Upload and extract TXT document | TXT parsed and fields extracted. | `09-document-txt.png` |
| 11 | Upload and extract PDF document | Embedded PDF text parsed; no OCR. | `09-document-pdf.png` |
| 12 | Upload and extract DOCX document | DOCX unzipped and text parsed without extra dependencies. | `09-document-docx.png` |
| 13 | URL import blocks private/local hosts (SSRF) | `https://127.0.0.1/...` rejected with "Private, local and IP-literal hosts are blocked". | `10-url-ssrf-blocked.png` |
| 14 | Requirement feed import blocks private hosts (SSRF) | Private feed URL rejected by the same SSRF guard. | `10b-feed-ssrf-blocked.png` |
| 15 | Authorized feed lists entries and extracts a selected requirement | Feed displayed 2 entries; selecting one filled review text and extracted "Feed Buyer Ltd", then applied it. | `10c-authorized-feed-entry.png` |
| 16 | CSV import writes a reviewed fictional record | CSV row saved as reviewed evidence for the fictional buyer. | `11-csv-import.png` |
| 17 | Add reviewed evidence keeps source authorization manual | Form reset after save; authorization was not auto-set by extraction. | `12-evidence-added.png` |
| 18 | Execute Evidence Search with the approved ICP and show qualification reasons | Northstar qualified; reasons showed explicit demand, matched product "ERP Suite", industry, location and closing date. | `13-qualification-results.png` |
| 19 | Duplicate handling after accepting into CRM | CRM accept succeeded; rerun showed `Duplicates skipped: 1` and `Already in CRM or this search`. | `14-duplicate-handling.png` |
| 20 | Cross-tenant ICP id is not usable by this workspace | Other tenant's ICP id rejected; no cross-tenant configuration leaked. | — |
| 21 | Unauthenticated extraction is rejected | `POST /api/v1/research/evidence/extract` returned `401 application/json` with `UNAUTHENTICATED`. | — |

## 4. Qualification evidence

The acceptance fixture (`e2e/fixtures/evidence-autofill/northstar-rfp.txt`) is a fictional requirement for Northstar Precision Works Pvt Ltd in Noida, with an ERP implementation need and a closing date of 2026-12-31.

Observed search result:

- score `85/100`;
- classification `explicit_active`;
- matched product `ERP Suite`;
- reasons included explicit buyer demand with closing date, product match, industry match and location match;
- the CSV record for a Pune buyer was rejected by the Noida location filter;
- after CRM acceptance, the same buyer was reported as a duplicate rather than added again.

The score is a fit score, not a purchase probability.

## 5. Automated validation

| Check | Command | Result |
|---|---|---|
| Type check | `npm run type-check` | Passed |
| Unit tests | `npm test` | 390 passed, 1 skipped (45 files) |
| Live local Ollama | `OLLAMA_LIVE=1 npx vitest run lib/ai/evidence-ai.ollama.test.ts` | Passed with `qwen2.5:3b` (~20 s) |
| Isolated integration | `npx vitest run --config vitest.integration.config.ts` | 13 passed (2 files) |
| Production build | `npm run build` | Compiled successfully; 58/58 static pages |
| Unauthenticated API probe | `POST /api/v1/research/evidence/extract` without a session | `401 application/json` |

### Live local-model evidence

The opt-in test sent a fictional ERP requirement to the local Ollama worker. The model returned schema-valid JSON. Grounding accepted:

- organization;
- location;
- deadline;
- budget;
- currency.

It rejected the ungrounded `channel` value. Deterministic demand detection remained `true` after the merge. The test is skipped by default so the normal suite never requires Ollama.

## 6. Security observations

- SSRF guard rejected IP-literal/private hosts for both single-URL and feed imports.
- The cross-tenant ICP test confirmed tenant scoping on ICP-backed configuration.
- The unauthenticated test initially exposed a middleware defect: `withAuth` redirected unauthenticated API calls to the HTML sign-in page, turning the rejected POST into `405`. The middleware now lets API routes reach their own JSON `401` branch; the retest returned `401 application/json`.
- No paid provider call was made; no external URL was fetched during the acceptance run (the feed response was a local Playwright fixture, and the URL test stopped at the SSRF guard).
- The source-authorization checkbox and evidence approval stayed manual in every step.

## 7. Gaps and follow-ups

1. The feed test used a fixture route, not a live third-party feed. A genuine feed must be supplied and authorized by the owner. See `docs/AUTOMATED_REQUIREMENT_DISCOVERY_REPORT.md`.
2. Production authenticated verification still requires an owner browser session.
3. Scanned/image-only PDFs remain manual because OCR is intentionally out of scope.
4. Local AI requires the owner's worker to be online; deterministic extraction always remains available.

## 8. Reproduce

```powershell
node --env-file=.env e2e/harness/create-ui-db.js
# point DATABASE_URL at the scratch database, then:
npx prisma migrate deploy
node e2e/harness/seed-ui-test.js
node e2e/harness/add-other-ui-tenant.js
# start the production build on port 3002 with the scratch DATABASE_URL
node e2e/evidence-autofill.cjs
```

The browser run writes `docs/EVIDENCE_AUTOFILL_BROWSER_RESULTS.json` and refreshes the screenshots in `docs/evidence-autofill/`.
