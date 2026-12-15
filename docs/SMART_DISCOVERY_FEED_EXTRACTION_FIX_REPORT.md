# Smart Discovery Feed Extraction and Qualification Fix Report

Date: 2026-12-15
Scope: confirmed defects in Smart Discovery feed extraction, filtering order and rejection diagnostics
Status: Fixed and validated locally; not deployed

## 1. Confirmed production symptoms

A Smart Discovery run against the authorized FreeTender RSS feed reported:

- Total scanned: 20
- Relevant: 0
- Rejected: 20
- AI calls: 0
- Cost: INR 0

Every entry was rejected with **"missing organization — No organization was found in the source."**, although several entries visibly name a buyer (for example Health and Family Welfare Department Kerala), and most entries were hardware notices that should have been rejected as product mismatches instead.

## 2. Root causes

| # | Defect | Why it happened |
|---|---|---|
| 1 | Buyer names in prose were never extracted | Organization extraction only read labelled lines (`Organization: X`). Department names embedded in titles or descriptions have no label. |
| 2 | Structured buyer metadata was ignored | The RSS/Atom/JSON parser only kept title, link, description, published and guid. Fields such as `<buyer>`, `<organization>`, `<department>` or JSON `organization` were discarded. |
| 3 | Labelled values could swallow the rest of an entry | Feed summaries are collapsed into one line, so `Organisation Name: X Location: Y ...` made the organization capture the remainder of the text. |
| 4 | Missing organization masked every other reason | The draft assembly checked for a missing organization before running the qualification engine, so product, industry, location and expiry rejections were all reported as "missing organization". |
| 5 | No staged extraction | A first-pass parser miss was final. Potentially relevant entries were never retried with the local Ollama worker. |
| 6 | Limited date labels | Common feed labels such as "Bid Submission End Date" were not recognized. |
| 7 | Feed publication date unused | The RSS `pubDate` was parsed but not carried into the draft, weakening freshness scoring. |

## 3. Fixes

### Feed parsing (`lib/ai/requirement-feed.ts`)

- Entries now carry an optional `organization` populated only from explicitly buyer-shaped metadata: `organization`, `organisation`, `buyer`, `buyer-name`, `procuring-entity`, `procuring-authority`, `department`, `issuer` (XML), and `organization`, `organization_name`, `buyer`, `department`, `issuer` (JSON Feed).
- The feed's own publisher/source is deliberately **not** used as the buyer.
- Title, description/content, publication date, link and guid handling are unchanged.

### Source-grounded organization extraction (`lib/ai/smart-discovery.ts`)

- `normalizeFeedText` re-inserts line breaks before known field labels. Only whitespace changes; every character of the source is preserved. Labelled values now stop at the next field.
- `labelledOrganization` also recognizes "Organization Name" / "Organisation Name" / "Buyer Name" / "Procuring Authority".
- `organizationFromText` is a conservative prose matcher for spans that exist verbatim in the source:
  - `Department of …` / `Ministry of …`
  - `Government of …`
  - `… Department | Authority | Corporation | Commission | Council | Board | Ministry | Directorate | Municipality | University | Institute | Limited | Ltd | Trust | Society`
  - It works on clearly bounded segments (line, dash, colon, comma, bracket) and refuses over-long capitalized runs instead of truncating them into a wrong buyer name. It never invents a name.
- Precedence: structured metadata → labelled field → shared extractor → prose span.
- Extended closing/publication labels ("Bid Submission End Date", "Bid End Date", "Tender Closing Date", "Last Date", "Due Date", …) are parsed with the existing `parseDate`, which still returns `null` for ambiguous dates.
- Conflicting values never enter a draft; they stay manual.
- ICP target industries, products or locations are never copied into buyer factual fields.

### Qualification order (`assembleSmartResults`)

- The qualification engine runs first. Its reason is the primary rejection (product/keyword, industry/buyer, location, excluded keyword, expired, withdrawn, no explicit requirement, minimum score, source type, publication range).
- A missing organization is added as a secondary reason ("Missing buyer organization in the source") when relevant.
- **"missing organization" is the primary reason only when the entry would otherwise be eligible.**
- Duplicate detection still follows qualification, so an entry is never called a duplicate before it is eligible.

### Staged, cost-efficient workflow (`lib/ai/smart-discovery-run.ts`)

```
parse feed metadata
  -> deterministic draft extraction
  -> cheap engine relevance pass
  -> bounded grounded extraction (local Ollama) only for promising entries
  -> validate grounded values against excerpts (existing evidence-ai merge)
  -> ICP matching and qualification
  -> reject or flag incomplete records
```

- Enrichment is capped at **one entry per run** with a **20-second budget**, and only when the engine has not already rejected the entry for product/industry/location/date reasons and the entry has a product signal but is missing organization, intent or a closing date.
- Enrichment reuses `runEvidenceExtraction` (the same local Ollama worker and grounding rules as the Evidence Auto-Fill panel). Values are merged only into empty fields; deterministic values always win.
- If the worker is offline or times out, deterministic extraction is kept with a visible notice. No paid provider is used.
- The run records `enrichmentAttempts` and `aiCalls` in diagnostics/usage; cost remains INR 0.

### Review UI (`components/smart-discovery.tsx`)

- The rejected section shows reason counts from the run diagnostics next to the entry list.
- The review panel shows extraction provenance (deterministic vs grounded local AI) and extraction warnings.
- No layout redesign was made.

## 4. Rejection diagnostics

| Situation | Reported reason |
|---|---|
| No product keyword/token match | `keyword` / `no product match` |
| Buyer industry does not match the ICP | `buyer` |
| Location missing or outside the profile | `location` |
| Negative keyword matched | `excluded keyword` |
| No explicit demand (strict modes) | `no explicit requirement` |
| Demand language but source type cannot confirm it | `insufficient evidence` |
| Below ICP/profile threshold | `minimum score` |
| Closing date passed | `expired` |
| Cancellation language | `withdrawn` |
| Same company or URL already seen | duplicate list ("Already in CRM or this search" / "Duplicate organization in this search" / "Duplicate source URL") |
| Buyer organization truly absent | `missing organization` (with the note when another reason is primary) |
| Feed retrieval failed | feed error shown in the Smart panel (source unavailable); no entries are evaluated |

## 5. Dynamic relevance and industry support

- Filtering is driven by the approved ICP, its products, target industries, positive/negative keywords and the registered industry template. No hardware terms were blacklisted: a tenant selling hardware keeps its own product catalogue and matches normally.
- Unit coverage loops over all ten registered industry templates and confirms a matching requirement qualifies for each one through the same code path.

## 6. Source coverage

The live FreeTender feed was **not accessible from this environment**, so its parameters and pagination could not be inspected. What is preserved:

- The saved feed URL is used exactly as authorized, so any keyword filter the source documents can be included in the URL by the owner.
- No pagination is followed automatically; only the entries returned by the authorized URL are evaluated.
- No external entry links are fetched by Smart Discovery. Entry links are only displayed for the reviewer.
- Per-tenant/per-user rate limits, attribution (original source URL on every candidate) and the zero-paid-spend policy are unchanged.

**Owner action:** confirm whether the authorized feed supports keyword parameters or additional pages, and update the saved URL accordingly if it does.

## 7. Acceptance evidence

| Check | Result |
|---|---|
| Type check | Passed |
| Unit tests | 402 passed, 1 opt-in Ollama test skipped (46 files) |
| TiDB integration tests | 13 passed (2 files) |
| Production build | Compiled successfully, 58/58 static pages |
| Smart Discovery browser acceptance | 11/11 steps passed |
| Evidence Auto-Fill regression | 21/21 steps passed |

Regression fixtures are modelled on the observed feed structure (department names in prose, structured buyer metadata, hardware notices, expired and duplicate entries, an entry with no organization). The browser run asserted:

- 7 entries scanned, 2 relevant, 4 rejected, 1 duplicate, 2 pending review, 0 approved before review;
- hardware notice rejected for the product/keyword mismatch while its buyer name ("Health and Family Welfare Department") is shown;
- job-vacancy entry rejected as `excluded keyword`;
- expired tender rejected as `expired`;
- anonymous entry reported as `missing organization`;
- duplicate organization skipped;
- one verified requirement (`explicit_active`) and one inferred potential customer;
- approval, rejection, CRM acceptance, Advanced settings access and feed revocation still work.

Artifacts: `docs/SMART_DISCOVERY_BROWSER_RESULTS.json`, `docs/smart-discovery/*.png`, `docs/EVIDENCE_AUTOFILL_BROWSER_RESULTS.json`.

## 8. Limitations

- The real FreeTender response could not be fetched here; the fixture approximates its structure from the reported observations. A live re-run after deployment is needed to confirm the organization hit rate on that feed.
- Prose organization extraction is intentionally conservative: when the name is not clearly bounded it returns nothing rather than guessing, and the entry stays reviewable with a missing-organization note.
- Local-AI enrichment is capped for latency and cost predictability; the deterministic result is always kept.
- No production data was modified and nothing was deployed.

## 9. Production release (2026-12-15)

Approved controlled deployment of the corrective fix.

| Item | Value |
|---|---|
| Release commit | `ede3afe9596594049dfd456e822f7ed029adaf30` |
| Deployment | `dpl_7qjUzQt8rHsAGY18QUjhpwEuAv9r` (READY, production) |
| Production URL | `https://ai-lead-generation-lac.vercel.app` |
| Rollback target | `dpl_9EdsrEJkiTMheBaezwedNinfN7iA` (previous production deployment, commit `8afb84a`) |
| Database migration | None |
| Configuration change | None |
| Paid API calls / campaigns / communications | None |

Pre-deployment: git status clean apart from the owner's untracked audit zip; release commit confirmed; no `prisma/`, `.env`, `next.config` or Vercel configuration changes between the rollback target and the release; type-check passed and 402 unit tests passed (1 opt-in Ollama test skipped), plus the previously recorded 13 TiDB integration tests, 11/11 + 21/21 browser steps and 58/58 production build from the same tree.

Post-deployment smoke tests:

| Check | Result |
|---|---|
| `/api/health` | 200 - `version: ede3afe`, production |
| `/api/ready` | 200 - `database: ok` (220 ms) |
| `/research` unauthenticated | 307 redirect to `/auth/signin?callbackUrl=%2Fresearch` |
| `/auth/signin` | 200 |
| `/api/v1/research/discovery` unauthenticated | 401 JSON (Smart Discovery endpoint available, tenant authorization enforced) |

Existing ICP profiles, authorized feeds, products, evidence records and production data were not touched. The owner will run the authenticated live FreeTender search to verify organization extraction, rejection reasons and qualification results.
