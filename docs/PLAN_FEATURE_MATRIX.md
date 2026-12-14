# Plan Feature Matrix

> Single source of truth: DB `Plan` catalogue (`/admin/plans`), synced by
> `scripts/setup-plans.js`. Limits semantics: missing/null/negative = unlimited.
> Verification re-checked against TiDB on 2026-12-13 after setup execution.

| | Free | Starter | Professional | Enterprise |
|---|---|---|---|---|
| Monthly price | ₹0 | ₹1,499 | ₹4,999 | Custom (null) |
| Annual price | — | — (SA-configurable) | — (SA-configurable) | Custom |
| `maxLeads` (per-workspace lead storage) | 50 | 500 | 1,000 | Unlimited |
| `maxUsers` (per-workspace active members) | 2 | 5 | 25 | Unlimited |
| `maxCampaigns` (per-workspace) | 1 | 3 | 20 | Unlimited |
| `maxWorkspaces` (per user, at registration) | 1 | 3 | — (unlimited) | Unlimited |
| `emailDaily` (sends/day/workspace) | — env/pilot governs | — | — | — (internal: env/pilot) |
| `aiTokensMonthly` / `aiRequestsMonthly` | — AIBudget governs | — | — | — |
| `maxDocuments` (knowledge docs/workspace) | — unlimited until configured | — | — | Unlimited (internal override) |
| Support level | Community | Standard | Priority | Priority (Internal for Medhavya) |
| Published (`active`) | Yes | Yes | Yes | Yes |

Features (published copy, from `features` JSON — kept in sync with limits by the setup script):
- **Free:** Lead capture and scoring · Website AI chatbot · Manual email review · One workspace
- **Starter:** Up to 500 leads · Automated outreach · Human approval workflow · Three workspaces
- **Professional:** Manage up to 1,000 leads per workspace · Multi-channel outreach · Advanced AI scoring · Team and role management
- **Enterprise:** Unlimited leads · Dedicated AI agents · Custom integrations · Priority support (+ "Internal — Medhavya" on the internal assignment)

## Quota semantics (normative)
- `maxLeads`, `maxUsers`, `maxCampaigns`, `maxDocuments`: **storage/count limits per workspace**, enforced transactionally (per-tenant lock) at creation.
- `maxWorkspaces`: **per-user limit**, enforced at registration.
- `emailDaily`: **per-workspace daily usage limit** (UTC day); precedence pilot communications target → plan `emailDaily` → env `EMAIL_DAILY_CAP_PER_TENANT` (default 10).
- `aiTokensMonthly`, `aiRequestsMonthly`: **monthly usage limits**; applied when no explicit `AIBudget` row exists (budget rows remain the fine-grained control).

## Current assignments (2026-12-13)
- `https-medhavya-com` (Medhavya): **Enterprise (internal)** — ₹0 charge by assignment, `entitlementsOverride {internal:true}`, perpetual period, unlimited catalogue limits.
- `shivaji-group`, `oasis-realtech-pvt-ltd`: Free perpetual subscriptions (backfilled).
- All future registrations: Free perpetual subscription created in the registration transaction.
