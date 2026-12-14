# Existing discovery audit · 13 December 2026

## Production evidence before V2
Confirmed by read-only aggregate queries against the configured database. No credentials, contact data, queries or production writes are included here.

| Medhavya research records | Runs | Candidates | Created at execution |
|---|---:|---:|---:|
| Google Places HTTP 403, location present | 6 | 0 | 0 |
| Google Places HTTP 403, no location | 1 | 5 | 0 |
| No saved source error | 5 | 25 | 25 |

All 12 rows were saved as completed potential-business searches. A separate current lead count returned no groups. Historical counters do not establish current leads or verified opportunities. No evidence explains the missing records. Seven zero-created runs share a confirmed permission response. One also lost five candidates between discovery and creation. Dedupe, quality, or persistence loss are possible, with insufficient rejection telemetry to distinguish them. One query was blank. No stored query matched the current orchestrator markers or real-estate keywords. No research automation job rows were found. Calling all seven scheduled would be speculative.

The seller profile is softwareit, onboarded, with website, description, location and segment settings, and 15 product rows. Registration completion does not establish owner approval, prices or production readiness. Four approved manual sources exist. Google Places, Hunter, Apollo, PageSpeed and YouTube show saved CONNECTED states. No live endpoint or billing test ran. Account restrictions, exact permission cause, available quotas and retention rights remain unverified. A later connectivity test cannot prove a prior text search was permitted.

## Confirmed repository paths

- Next.js App Router, React, Prisma/MySQL and NextAuth. Registration and verification create the tenant and owner. Middleware, lib/auth-helpers.ts, api-guard.ts, module-access.ts, subscription-policy.ts and plan-limits.ts resolve membership, role, subscription writes and capacity. lib/industry.ts has ten registration categories. Existing Industry, IndustryTemplate and campaign fields are reusable.
- CompanyProfile and lib/offers-catalogue.ts store product metadata. lib/ai/matching.ts matches offers. Strategy defaults in real-estate.ts and software-outreach.ts specialize two industries. lib/ai/orchestrator.ts builds scheduled queries from seller description and segments. Country frequencies use targetMarket. Campaign cron has separate scheduling. vercel.json invokes the dispatcher daily. Hourly settings alone cannot guarantee hourly execution.
- app/api/v1/research/runs runs synchronously. lib/ai/research.ts checks approved source ownership but uses the general adapter set, gates entry on Places or software settings, filters by contact, domain and company, scores and persists leads. It sets completed even when providers fail. Orchestrator reports OK after a returned failure. jobs/worker.ts handles leased retries. No saved endpoint-level rejection ledger distinguishes no matches from provider failure.
- lib/ai/discovery.ts calls Google Places Text Search, X, Reddit and YouTube, with optional website, PageSpeed, BuiltWith and contact enrichment. Provider errors can be swallowed, quota refusals can skip work, and returned sites are untrusted. Synthetic candidates require explicit demo settings. No generated lead counts as a genuine opportunity. lib/ai-gateway.ts has a marked local mock path. Only five assignment categories have direct generateText callers. Model assignment tests do not prove embedding, extraction or analysis delivery.
- lib/ai/qualification.ts, email.ts, email-policy.ts, campaigns.ts, replies.ts and the pipeline retain existing qualification, draft, suppression, consent, review and conversion paths. Live sends, payments, provider spend, cron activation and mutations were excluded. Provider credentials use encrypted scope-specific records. Local Ollama uses the queue. No AI call is needed for deterministic evidence filtering.

## Configuration release separate from V2
Scanned 58 pages and 121 API route files for repeated writes, scope switches and bulk operations. Reviewed flagged settings, role and invitation changes. This was static review plus isolated execution, not exhaustive authenticated interaction. The owner-approved deployment dpl_5mf4sDd6uQbFGLmyhRmzBAELSfxR passed readiness, signed-out redirects and health. All 388 staged build inputs matched the upload. The deployed chatbot page was preserved. Playwright fixtures exercised 24 single-module saves across three scopes, reloads, override removal, editor switches and three key saves. The current capability-aware baseline passed 254 tests. Live settings were preserved. Eight Medhavya modules previously shared one pair and global modules had seven pairs. Original per-module choices cannot be reconstructed safely.
