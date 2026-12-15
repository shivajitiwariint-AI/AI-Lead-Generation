# Website Customer Discovery Acceptance Report

Date: 2026-12-15
Scope: website improvement prospects and direct website-development customers
Status: Reuses the existing website review; no new website source was authorized

## 1. What is verified

- **Website review** (Advanced Settings, Evidence): accepts only an authorized excerpt from the registered company website, compares it with the catalogue and returns named/unconfirmed offerings and industry signals. It never fetches the page and never certifies the source.
- **PageSpeed Insights** integration exists in the codebase but requires a configured API key.
- **Classification**: website evidence is reported as a website improvement prospect, never as a confirmed buyer requirement (`lib/ai/opportunity-mode.ts`, unit-tested).
- **Business context**: website, description, products, services and target market feed the resolver and the setup preview on `/company`.

## 2. What is not demonstrated

- No live website-prospect pipeline (e.g. "website is slow / missing booking / no ecommerce") has been run against real businesses in this environment. PageSpeed is key-dependent and Google Places is not enabled.
- No actual customer opportunity was retrieved; fixtures and unit tests are not customer evidence.
- The authenticated Playwright suite covers Smart Discovery (13/13) including the company setup step; it does not cover a live website audit.

## 3. Evidence rules preserved

- A poor website is an observed business signal, not proof of intent.
- Supporting observations keep their source reference.
- No company name, email, phone or need is invented.

## 4. Acceptance status

| Check | Result |
|---|---|
| Website evidence accepted only with authorization | Verified (existing SSRF/authorization rules) |
| Explicit vs inferred vs website prospect classification | Verified by unit tests |
| Live website prospect discovery | Not available (needs PageSpeed key / Places enablement / owner session) |
| No fabricated contact data | Verified by design |

## 5. Owner actions

Provide a PageSpeed API key (free tier) and/or enable Google Places with an approved budget, then run an authenticated website-prospect search. Until then the platform honestly reports no website prospects rather than inventing them.
