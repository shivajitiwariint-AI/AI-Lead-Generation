# Master Implementation Plan

## Stage gates

No stage is complete until code, tests, and documented evidence exist.

## Phase status

| Phase | Scope | Status |
|---|---|---|
| 1 | Verify current baseline | Complete — type-check, tests, and production build pass; evidence in `docs/PHASE_ACCEPTANCE_REPORTS.md` |
| 2 | Build stabilization | Complete — production build and four-route runtime smoke verification pass |
| 3 | Security and multi-tenant hardening (= Master Phase 2) | Complete — centralized `authorizeTenant` guard, module/permission/status/AI-mode enforcement, cross-tenant leak fixes (jobs, budgets), bounce/cron secret hardening, concurrency-safe plan limits, 27 guard tests; evidence in `docs/PHASE_ACCEPTANCE_REPORTS.md` |
| 4 | Real versus mock separation (= Master Phase 3) | Complete — provenance fields + fail-closed discovery + outreach exclusion; migration applied to TiDB 2026-12-12 under explicit user permission |
| 5 | Medhavya product and service catalogue (= Master Phase 4) | Complete — deployed to production `dpl_2fSngCiu6sErEog3R6osjxixV74N`; 15 offerings merged into Medhavya tenant |
| 6 | Genuine lead and opportunity discovery (= Master Phase 5) | Complete — deployed `dpl_9QKRmj6nSim6XEWQHwUUJyeAHntV` |
| 7 | Email and approval enforcement (= Master Phase 6) | Complete — deployed `dpl_vHuqKzkzq7GWkzMxDRjPHDXZVzWx` |
| 8 | Scheduler and queue reliability (= Master Phase 7) | Complete — deployed `dpl_VKeqwBdzvgBZ7AG8kzBW73t3TrF2` |
| 9 | Controlled Medhavya pilot (= Master Phase 8) | Complete — deployed `dpl_G1H5WQ7mFhdHSB5X9BPvjoZDWy8v`, pilot on (dry-run) for Medhavya |
| S1 | Subscription audit (= Additional Task 1) | Complete — `docs/SUBSCRIPTION_ARCHITECTURE.md` |
| S2 | Centralized plan catalogue + pricing source of truth (= Additional Task 2) | Complete — synced to TiDB; `docs/PLAN_FEATURE_MATRIX.md` |
| S3 | Registration subscriptions + lifecycle (= Additional Tasks 3, 7) | Complete — Free perpetual at registration, expiry policy + cron pass |
| S4 | Backend entitlement enforcement completion (= Additional Task 5) | Complete — `docs/ENTITLEMENT_ENFORCEMENT_REPORT.md` |
| S5 | Super Admin + Company subscription dashboards, Medhavya internal Enterprise (= Additional Tasks 4, 6, 9) | Complete — Medhavya on internal Enterprise |
| S6 | Payments hardening + tests + documentation (= Additional Tasks 8, 10, 11) | Complete — verified webhook, 104 tests, `docs/SUBSCRIPTION_TEST_REPORT.md`; deployed `dpl_H6Hx8etJMjWC2tCdghF3VqHHSBzJ` |
| 10 | Campaign and follow-up execution (= Master Phase 9) | Complete — audience snapshots, start/pause, daily discovery/communication caps, draft→approval→send follow-up lifecycle with outcomes; deployed `dpl_AC5CryYmbqLfvRVi75rSkVT5pyZ6` |
| 11 | Reply detection and AI analysis (= Master Phase 10) | Complete — signed inbound webhook, rules + optional AI classification, sequence stop/unsubscribe suppression, replies inbox; deployed `dpl_EFnJQWBfHPAeGToFaiCGMt4n6CDK` |
| 12 | CRM and revenue management | Complete — deal facts on leads, enforced status transitions, CRM tasks, genuine-vs-demo revenue attribution dashboards; deployed `dpl_FENCCLg4351D1xvaKAys1Ppmodox` |
| 13 | Meeting and calendar integration | Complete — validated meeting lifecycle, ICS export + signed tenant feed, Google/Outlook links, cron reminders, meetings UI; deployed `dpl_H8rBrk7FxFDufwuqHPYE3GBHFiU3` |
| 14 | Optional WhatsApp integration | Complete — signed inbound webhook, tenant config, approval-gated outbound with consent/suppression/cap, honest delivery states, integrations UI; deployed `dpl_GRd2tyoeYf8DZKRjSB9f2Tx8Mc36` |
| 15 | Production hardening | Complete — liveness/readiness probes, redacting structured logger adopted in API routes, global error boundary, HSTS/COOP headers, operations runbook, supply-chain review; deployed `dpl_GLdCQYWMCjXEZo2KkCUw1Y1gqLKc` |

Execution order: the Subscription programme (S1–S6) executes **next**, immediately after Master Phase 8, before internal rows 10–15 (Master Phases 9–14) resume. Roadmap numbering is preserved for history; S-phases are the additional multi-tenant subscription, pricing and entitlement requirement (Tasks 1–11).

## Subscription programme (Additional Requirement)

- **S1 Audit:** pricing page, registration/onboarding, schema, plan/subscription models, company management, Super Admin, payments, billing, RBAC, module entitlements, middleware, AI budgets, background jobs. Verify `maxLeads/maxUsers/maxCampaigns` enforcement in code (not just fields). Output: `docs/SUBSCRIPTION_ARCHITECTURE.md`.
- **S2 Catalogue:** extend existing `Plan` model usage — name/code (slug), monthly + annual price, currency, lead/workspace/user/campaign limits, AI request/token budgets, email limits, document limits, features, support level, published/active, custom Enterprise. Advertised prices preserved (Free ₹0, Starter ₹1,499, Professional ₹4,999, Enterprise custom); unspecified quotas stay Super-Admin-configurable (null = unlimited). Each quota's semantics (storage vs monthly-usage vs per-workspace) documented in `docs/PLAN_FEATURE_MATRIX.md`. Published catalogue is the single source of truth for pricing page, registration, subscriptions, enforcement.
- **S3 Registration & lifecycle:** every company gets a subscription (Free by default; paid only via verified payment or Super Admin assignment). Store tenant, plan, status, start, cycle, renewal/expiry, trial, payment status, custom entitlements. Lifecycle: Trialing/Active/PastDue/Expired/Cancelled/Suspended(+Paused legacy). Expiry blocks restricted usage, never deletes data, reads retained per policy. Existing companies preserved; no silent downgrades.
- **S4 Enforcement:** centralized entitlement service applied in APIs, server actions, webhooks, jobs (auth → membership → company status → subscription status → feature → permission → ownership → quota → AI budget). Concurrency-safe (per-tenant lock/atomic counters). Meaningful limit errors.
- **S5 Dashboards & internal plan:** complete Super Admin plan/subscription/payment/audit management; Company Owner subscription dashboard (plan, status, features, usage vs limits, billing history, renewal, upgrades); Medhavya internal Enterprise (₹0 charge, configurable limits/budgets, renewal-exempt) assigned as data — no hardcoded bypasses, security/suppression/approval gates intact.
- **S6 Payments, tests, docs:** verified payment confirmation + manual invoice flow; signature-checked, idempotent webhooks; no frontend-only activation; no real transactions in testing. Test matrix per Task 10. Docs: `SUBSCRIPTION_ARCHITECTURE.md`, `PLAN_FEATURE_MATRIX.md`, `ENTITLEMENT_ENFORCEMENT_REPORT.md`, `SUBSCRIPTION_TEST_REPORT.md`.

## Phase 0: Stabilize and baseline

- Fix production build route collection.
- Freeze a test baseline for discovery, qualification, send, webhook, and tenant isolation.
- Define Medhavya-specific profiles and offer catalog.
- Separate real, mock, simulated, and failed records in UI and reports.
- Inventory all routes and add a route authorization matrix.

## Phase 1: Security and tenant integrity

- Add centralized authorization helpers and permission checks.
- Verify every API mutation checks tenant and object ownership.
- Prevent super-admin-only selectors from being used by ordinary tenants.
- Complete role and module guard consistency.
- Add CSRF/replay/idempotency tests for webhooks and sends.
- Add credential rotation, masked secret, deletion, and audit tests.
- Implement hard PII/logging redaction.

## Phase 2: Lead truth and discovery

- Make mock discovery opt-in and non-pipeline by default.
- Exclude mock leads from genuine acquisition and conversion metrics.
- Require source URL, external ID, verification state, and provenance for all live leads.
- Introduce discovery source quality tiers.
- Improve domain, contact, business, and website verification.
- Add duplicate merging and conflict review.
- Implement explicit consent or legal-basis review before outreach.
- Add source/API quotas and failure visibility.

## Phase 3: CRM and opportunity lifecycle

- Normalize lead statuses and add state-transition rules.
- Add won/lost, nurture, disqualified, proposal, meeting, and follow-up outcomes.
- Add campaign lead membership execution and campaign reporting.
- Implement notes/tasks and conversion revenue attribution.
- Add deal amount, close date, and payment status.
- Add source/cohort dashboards with real, mock, simulated, and failed separation.

## Phase 4: Outreach and approval

- Harden email approval with separation of duties and edit history.
- Add domain/spf/dkim/dmarc readiness checks.
- Preserve provider IDs and delivery events.
- Add bounce, unsubscribe, suppression, complaint, and reply handling.
- Implement WhatsApp provider send/reply webhooks.
- Implement approved follow-up generation and delivery.
- Add scheduling, timezone, and quiet-hour rules.
- Prevent external sends to unverified, suppressed, or consent-invalid contacts.

## Phase 5: AI quality and operations

- Calibrate qualification scores against sales outcomes.
- Make provider fallback fail visibly and configurable.
- Add budgets, token/cost alerts, model health, and model pinning.
- Add prompt/version registry and evaluation datasets.
- Add real-vs-mock output labels everywhere.
- Implement job retries, leases, dead letters, replay, and metrics.
- Add health/readiness, Sentry/monitoring, structured logs, backup/restore, and runbooks.

## Phase 6: End-to-end Medhavya readiness

- Configure Medhavya company profile and offer catalog outside test data.
- Configure official sources and credentials.
- Run a canary discovery without external send.
- Human-review and verify a lead sample.
- Generate approved sample drafts.
- Perform a controlled sandbox/provider send.
- Review metrics and conversion reporting.
- Complete security, production, and disaster-recovery gates.

## Definition of production readiness

Production readiness requires:

- Successful production build and E2E startup.
- Passing security and tenant-isolation tests.
- No mock candidates entering genuine-lead metrics.
- Real provider configuration for discovery and sending.
- Human approval for external communications.
- Suppression and consent enforcement.
- Complete audit trail and retry/replay behavior.
- Monitoring and alerts for providers, jobs, auth, DB, and sends.
- Backups and rollback capability.
- Approved operations runbook.
- Explicit go/no-go acceptance for Medhavya.

