# Smart Discovery Acceptance Report

Date: 2026-12-15
Feature: one-click AI Smart Lead Discovery on the existing Research page
Scope: simplification and orchestration of existing functionality, not a new discovery engine
Environment: isolated scratch TiDB database `ai_lead_gen_ui_test`, production build at `http://127.0.0.1:3002`, Chromium via Playwright

## Result summary

| Check | Result |
|---|---|
| Type check (`tsc --noEmit`) | Passed |
| Unit suite (`npm test`) | 397 passed, 1 skipped (46 files) |
| Isolated TiDB integration tests | 13 passed (2 files) |
| Production build | Compiled successfully, 58/58 static pages |
| Smart Discovery browser acceptance | 11/11 steps passed |
| Evidence Auto-Fill regression browser test | 21/21 steps passed |
| Paid API spend | INR 0 |

The baseline was 390 passing unit tests; 7 new Smart Discovery tests bring the suite to 397, and no existing test regressed.

## Final user experience

```
Select ICP -> Find Customers -> Review Relevant Opportunities -> Approve
```

Smart Discovery is the default Research experience. The complete previous workbench (Evidence Profile, evidence records, feed/URL/document/CSV import, AI extraction, qualification preview, source authorization, country schedules, research history) remains available under **Advanced settings**.

## Requirement-by-requirement acceptance

### 1. Smart Discovery mode

Implemented in `components/smart-discovery.tsx` and rendered by `app/(app)/research/page.tsx`.

- Shows only: approved ICP/product selection, target location (defaulted from the selected ICP), maximum results and **Find Customers with AI**.
- The company profile, approved products, approved ICP configuration, authorized sources and qualification threshold are loaded automatically and summarized (`Software & IT · approved products … · approved ICPs … · qualification threshold …/100`).
- Every approved ICP is selectable (up to five, matching the existing search limit). Draft/archived ICPs are listed but disabled and labelled "not available"; a cross-tenant ICP id is rejected server-side by the existing tenant-scoped loader.
- **Browser verified:** steps 1 and 3 (`01-smart-default.png`, `03-icp-selected.png`).

### 2. Advanced mode preserved

- The existing `DiscoveryWorkbench` and every Research card moved unchanged into a collapsed `<details id="advanced-settings">` section.
- Nothing was deleted or recreated: Profile, Evidence, Search and Results tabs, the Evidence Auto-Fill panel, CSV import, manual evidence form, schedules, industry outreach cards and run history are all still rendered.
- **Browser verified:** step 10 opens Advanced settings and confirms all four tabs plus the Evidence Auto-Fill panel (`10-advanced-settings.png`). The full 21-step Evidence Auto-Fill regression passed against the same build.

### 3. Automatic source selection and saved feeds

- Authorized feed URLs are saved per tenant as `ResearchSource` rows with `sourceType = "discovery_feed"`, recording `authorizedBy`, `authorizedAt` and terms confirmation. They are reused automatically on later searches (no re-pasting).
- Revocation sets the feed inactive and records `revokedBy`/`revokedAt`; save and revoke both write audit entries (`discovery.feed-save`, `discovery.feed-revoke`).
- Authorization remains an explicit owner checkbox; nothing certifies permission automatically. Every candidate keeps its original source URL for attribution.
- Reviewed evidence and permitted first-party enquiries are included automatically by the run. Only sources permitted by the approved profile/industry template are used.
- Rate limits (per tenant and per user) and the manual-run model prevent aggressive polling; the system makes no paid provider calls and respects the zero-spend policy.
- **Browser verified:** step 4 saves a feed and reuses it (`04-feed-saved.png`); step 11 revokes it (`11-feed-revoked.png`). `discovery_feed` rows persist across reloads.

### 4. Automatic feed filtering

- Every retrieved entry is extracted deterministically (`extractEvidence`) and evaluated by the existing `evaluateEvidence` engine using: approved ICP, associated products, target industries, location, positive/negative keywords, buying-intent signals, source type, publication and closing dates.
- Irrelevant entries are excluded from the shortlist; rejected entries stay in an expandable section with their rejection reason and reasons list.
- Filtering is fully industry-driven: no software-specific list is hardcoded. A unit test runs the same code with a Real Estate profile and a Finance ICP and confirms that a bank branch requirement qualifies while machinery is rejected by the ICP's target industry.
- **Browser verified:** step 5 asserts six scanned entries produce 2 relevant, 3 rejected, 1 duplicate; step 6 expands the rejects and finds the hardware notice (reason `keyword`), the job-vacancy entry (`excluded keyword`) and the expired tender (`expired`) (`05-smart-results.png`, `06-rejected-reasons.png`).

### 5. Automatic evidence extraction

- Relevant entries become reviewable **drafts** (`ResearchSource`, `sourceType = "discovery_evidence_draft"`, `approved = false`). They are never approved automatically.
- Drafts carry extracted organization, title, industry, location, source URL, evidence summary, closing date, budget, eligibility, quantity, permitted channel, explicit-demand and withdrawn flags, source excerpts and a missing-field list.
- Nothing is copied from the ICP into factual buyer fields: the unit test asserts an entry without labelled industry/location leaves both empty even when the ICP defines them.
- Ambiguous dates and conflicting values remain manual decisions (existing extractor behavior).
- Duplicates are detected against CRM by company key/source URL and within the batch.
- Local AI is reused on demand through the existing extraction API ("Extract with local AI" in the review panel, `requestWorkerCompletion`), which merges only grounded values into empty fields. Deterministic values always win, and worker failure falls back transparently.
- **Browser verified:** approval step 7; draft persistence is asserted through the review form and post-approval state (`07-evidence-approved.png`).

### 6. Automatic qualification

Candidate cards display: buyer organization, requirement title, relevant product and matches, matched ICP badge, location, closing date, qualification score, buying-intent reasons, original source link, missing information and review status. Results are split into **Verified requirement candidates** (classification `explicit_*`) and **Inferred potential customers** (no confirmed demand). Ordinary listings are classified as inferred, never as explicit requirements. No result is fabricated to reach the requested count; the maximum-results control only caps acceptance.

- **Browser verified:** step 5 asserts `explicit_active` for Northstar and `inferred` for the trading company.

### 7. Simplified results dashboard

Shows six counters: total requirements scanned, relevant (verified · inferred), rejected, duplicates, pending human review and approved qualified. Actions per opportunity: Review requirement, Open original source, Approve evidence (owner, explicit authorization checkbox), Reject, and Add to lead workflow after approval (existing CRM accept with capacity and duplicate checks). Batch reject and "Review next pending" are available; batch approval is intentionally not offered because each evidence needs source verification and explicit authorization.

- **Browser verified:** steps 5–9 (`05`–`09` screenshots), including approval, rejection and CRM acceptance.
- The CRM accept reuses the existing concurrency lock, plan capacity check, duplicate search and audit.

### 8. Background processing

Smart runs are bounded (at most 60 entries, one authorized feed request per saved feed through the existing rate-limited endpoint) and issued asynchronously from the browser, so the UI never blocks. The panel shows the current stage, a progress indicator, a Cancel button (aborts the request), Retry, a client in-flight guard, and server-side idempotency: an identical search within two minutes returns the saved run instead of creating duplicate drafts. Usage and cost are recorded in the run (`feedRequests`, entries scanned, approved evidence scanned, first-party checked, AI calls, tokens, INR 0) and shown in the dashboard.

The existing job queue continues to serve scheduled review runs; Smart Discovery does not need it because each stage is bounded and interactive. This is a deliberate "where applicable" reuse decision, documented rather than silently skipped.

### 9. Security and cost

Preserved and re-verified:

- Multi-tenant isolation: all reads/writes are tenant-scoped; a cross-tenant ICP id is rejected (browser step in the Evidence Auto-Fill suite; unit-tested loader).
- Ten industries: the engine is driven by the registered industry template and ICP; a non-software scenario is unit-tested.
- RBAC and module permissions: `research` module, `leads:read`/`leads:write`; ICP features require the dedicated `icps` module; owner-only actions (feeds, evidence approval/rejection, CRM accept).
- Subscription enforcement and AI quota/concurrency protections are untouched (no new AI provider calls).
- SSRF protection is reused for feed retrieval: HTTPS only, private/IP hosts blocked (browser-verified for the feed endpoint), redirect re-validation, size/time caps.
- Free-only restrictions remain; no paid provider was called; no email or campaign was activated.

### 10. Acceptance testing

- Controlled fixtures: `e2e/fixtures` and the Playwright feed stub. No live third-party feed was fetched during the browser run; the feed retrieval path is the same endpoint verified in the Evidence Auto-Fill suite (including SSRF negatives). A genuine live feed remains an owner action.
- All ten industry configurations remain supported and tested at the engine level; the browser suite runs the Software & IT tenant.
- Advanced Settings accessibility is browser-verified.
- Artifacts: `docs/SMART_DISCOVERY_BROWSER_RESULTS.json`, `docs/smart-discovery/*.png`, `docs/EVIDENCE_AUTOFILL_BROWSER_RESULTS.json`, `docs/evidence-autofill/*.png`.

## Notes and limitations

- Feed entries are relayed by the browser from the authorized feed endpoint, then re-validated server-side against saved feeds, public HTTPS entry URLs, tenant scope, module access and rate limits. Entry text is always treated as untrusted data and human approval remains mandatory.
- No OCR for scanned PDFs (existing limitation).
- Live third-party requirement discovery, authenticated production verification and Medhavya ICP approval remain owner actions; see `docs/OWNER_ACTION_REQUIRED.md`.
- Nothing in this task was deployed. The previous Evidence Auto-Fill release remains the latest production deployment until approval.

## Reproduce

```powershell
node --env-file=.env e2e/harness/create-ui-db.js
# point DATABASE_URL at ai_lead_gen_ui_test, then:
npx prisma migrate deploy
node e2e/harness/seed-ui-test.js
node e2e/harness/add-other-ui-tenant.js
# start the production build on port 3002 with the scratch DATABASE_URL
node e2e/smart-discovery.cjs
node e2e/evidence-autofill.cjs
```
