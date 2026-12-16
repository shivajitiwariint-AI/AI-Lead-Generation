# AI Agent Instructions and Assignments

Date: 2026-12-15
Scope: inventory of the actual runtime AI responsibilities, tenant model assignments and business-context delivery
Status: Audit complete; context resolver integrated into Smart Discovery planning; broader agent routing is the next milestone

## 1. Runtime inventory (verified in code)

Model assignments are tenant-scoped through `MODULE_KEYS` in `lib/ai/assignments.ts`:

`chatbot`, `lead_extraction`, `lead_qualification`, `company_research`, `complex_analysis`, `email_drafting`, `conversation_summary`, `embeddings`.

Assignments resolve company override → platform default. Embeddings accept only embedding-capable models with no fallback.

## 2. Requested agent responsibilities mapped to reality

| # | Requested agent | Actual implementation | Status |
|---|---|---|---|
| 1 | Company Intelligence | `company_research` module; website review (`reviewWebsite`) is deterministic and excerpt-based | Partial |
| 2 | Product Intelligence | Company catalogue + `loadOffers`; no dedicated AI module | Partial |
| 3 | Search Planning | Deterministic `planSearch` (no AI call) + ICP query engine | Implemented (deterministic) |
| 4 | Domestic Discovery | Research sources, feeds, evidence, first-party inbound | Partial |
| 5 | International Discovery | TED + Contracts Finder + Find a Tender + CanadaBuys connectors in Smart orchestration; Overture international cities | Implemented |
| 6 | Freelance Discovery | None (external authorization required - see OWNER_EXTERNAL_DEPENDENCIES.md) | Blocked external |
| 7 | Contract Discovery | Evidence/RFP flows only | Partial |
| 8 | Government Tender Agent | Tender evidence types, authorized feeds + TED/Contracts Finder/Find a Tender/CanadaBuys (all live-verified) | Implemented |
| 9 | Corporate Procurement Agent | Authorized URL/document/feed evidence | Partial |
| 10 | Website Audit Agent | Local Lighthouse via worker (no PageSpeed key) + deterministic website review | Implemented (M03) |
| 11 | Evidence Extraction Agent | `lead_extraction` + `lib/ai/evidence-ai.ts` (grounded local Ollama) | Implemented |
| 12 | Qualification Agent | `lead_qualification` + deterministic `evaluateEvidence` | Implemented |
| 13 | Duplicate Detection Agent | Deterministic company/URL dedupe | Implemented |
| 14 | Proposal Preparation Agent | `lib/ai/proposal.ts` deterministic engine + `POST /api/v1/research/proposals` + review-panel UI (M20) | Implemented |
| 15 | Sales Follow-up Agent | `email_drafting`, `conversation_summary`, follow-up jobs | Implemented |

Missing agents were not created: deterministic logic covers most of the pipeline, and creating empty AI agents would not be honest progress.

## 3. Runtime instructions and business context

- Existing prompts live in `lib/ai/orchestrator.ts`, `research.ts`, `qualification.ts`, `email.ts`.
- Before this change: `research.ts` read `salesObjectives`, qualification/email read their own profile fields, orchestrator/real-estate/software-outreach read `targetMarket`. Smart Discovery did not read the company context at all.
- After this change: `lib/business-context.ts` resolves one tenant context. `POST/GET /api/v1/business-context` expose it, the company page previews it, and Smart Discovery search planning consumes `planningSignals` (query shaping only, never a hard filter).
- Routing the remaining agents through the resolver is queued; no agent prompt was changed in this release.
- Retrieved content remains untrusted data; existing prompts already forbid following embedded instructions.

## 4. Per-agent contract

No new agent was added, so no new contract was invented. The existing modules keep their present input/output contracts, tenant context, quotas and approval gates. A versioned contract (objective, schemas, tools, permissions, budget, stop/retry, evidence, approval) for the existing eight modules is a documentation milestone that requires owner review of model choices.

## 5. Owner actions

- Confirm model assignments for the eight existing modules in AI Assignments.
- Approve the remaining ICP drafts and the company context fields.
- Decide whether new agents (freelance, contract, proposal) should be created once permitted sources exist.

## 6. Master-directive update (2026-12-16, M17)

Logical agents are roles within the existing orchestration (no microservices).
Verified runtime contracts:

| Agent role | Runtime home | Business context | Tools / limits | Human gate |
|---|---|---|---|---|
| Company Intelligence | `company_research` module + business-context resolver | Company profile, catalogue, properties | Tenant model assignment; grounded prompts | Suggestions preview-only |
| Product Intelligence | Catalogue normalizer + `loadOffers` (deterministic) | Products/services/properties | No AI spend | Owner edits catalogue |
| ICP Planning | ICP engine (`lib/icp.ts`) + suggestions | Approved ICP versions | Deterministic merge; AI suggestions never auto-approved | ICP approval explicit |
| Search Planning | `planSearch` + business-context `planningSignals` | Segments, markets, delivery | Deterministic; signals shape queries, never hard-filter | Profile approval explicit |
| Domestic Discovery | Smart orchestration + Overture planner | Market scope + target locations | 3-source concurrency, 30s/source, partial-failure isolation | Review before CRM |
| International Discovery | TED/Contracts Finder/Find a Tender/CanadaBuys connectors | Remote-delivery policy | Bounded pages/rows; 6 searches/min/tenant | Review before CRM |
| Government Procurement | Same connectors + authorized feeds | Buyer/eligibility from source only | Awards excluded from CF/FT live opportunities | Review before CRM |
| Freelance Discovery | — | — | Blocked external (see OWNER_EXTERNAL_DEPENDENCIES.md) | n/a |
| Corporate Opportunity | Authorized feeds/inbound/evidence | Approved profile sources | SSRF-safe retrieval | Source authorization explicit |
| Direct Business Discovery | Overture planner + worker job | ICP industries/products/keywords | ≤3 jobs/search, ≤20 records, 30-min expiry | Pending review; never explicit demand |
| Website Intelligence | Local Lighthouse worker job (M03) | Candidate public HTTPS URL only | DNS-public check, timeouts, 1 attempt | Observation only |
| Evidence Extraction | `lead_extraction` + grounded Ollama (M04) | Source text only; verbatim excerpts required | Daily Ollama cap; deterministic fallback | Facts never auto-approved |
| Qualification | `evaluateEvidence` (deterministic) | Approved profile + ICP thresholds | Stop-word-safe matching; unknown stays unknown | Scores shown with reasons |
| Deduplication | Assemble-stage company/URL keys + CF/FT buyer-title dedupe | CRM leads + run candidates | Deterministic | Duplicates listed for review |
| Proposal Preparation | `prepareProposal` + proposals API (M20) | Catalogue + declared properties (labelled) | No invented prices/certs; eligibility split source/declared/not-established | Explicit approval before any send |
| Follow-up Assistance | `email_drafting` + follow-up jobs | Lead facts only | Quotas + suppression enforced | Explicit send approval |

Index check (2026-12-16): `resolveBusinessContext` is consumed by the
business-context API, company setup preview and Smart Discovery planning;
qualification/email/research prompts still read profile fields directly in
places (documented residual, not hidden).
