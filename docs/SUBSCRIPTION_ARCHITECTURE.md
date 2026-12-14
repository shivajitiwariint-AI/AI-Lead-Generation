# Subscription Architecture

> S1 audit (2026-12-13) + target design. Companion docs: `PLAN_FEATURE_MATRIX.md`,
> `ENTITLEMENT_ENFORCEMENT_REPORT.md`, `SUBSCRIPTION_TEST_REPORT.md`.

## 1. S1 Audit findings (verified in code + live DB)

### Implemented and working
- **Plan catalogue model** (`Plan`): name, slug (code), description, `limits`/`features` JSON, `priceMonthly` (null = custom), currency, CTA label, `active` (published), `featured`, sort order. DB rows (TiDB, verified 2026-12-13): Free ₹0 (50 leads/2 users/1 campaign), Starter ₹1,499 (500/5/3), Professional ₹4,999 (1,000/25/20), Enterprise custom (unlimited sentinels). Prices/limits match advertised values.
- **Public pricing page is DB-driven**: `app/page.tsx getPricingPlans()` reads active plans ordered by sortOrder, with a static fallback identical to the DB catalogue. Published flag = `Plan.active`.
- **Super Admin plans CRUD**: `/api/v1/admin/plans` + `/admin/plans` UI (super-admin gated, audited).
- **Plan-limit enforcement engine** (`lib/plan-limits.ts`, Master Phase 2): effective plan = active subscription else tenant.planId; per-tenant MySQL `GET_LOCK` capacity transactions; `PLAN_LIMIT` 403 errors.
- **Enforced creation paths**: manual lead create, CSV import, token ingest (new leads), social-signal conversion, Meta/LinkedIn lead forms, research discovery materialization, team invites (`maxUsers`), campaign create (`maxCampaigns`).
- **AI budgets**: `AIBudget` (platform/tenant token+cost caps, enforce flag) checked in the AI gateway (`checkBudget`); admin budgets API (tenant-pinned in Phase 2).
- **Email daily cap**: Phase 6 dispatch cap (`EMAIL_DAILY_CAP_PER_TENANT`, default 10) + pilot communications target override.
- **Manual payments**: `Payment` model + Super Admin payments API/UI; recording a PAID payment can assign a plan/subscription (`assignPlanToTenant`). Gateway config (Razorpay/Stripe keys, test/live, manual PayPal/GPay toggles) with encrypted secrets + connectivity test route.

### Partially implemented
- **Registration plan assignment**: `verify-email` sets `Tenant.planId` by looking up a plan **named "Starter"** — i.e. new companies silently receive the paid Starter plan reference, and **no `Subscription` row is ever created**. Name-based lookup is fragile.
- **Subscriptions admin API** exists (list + assign), but there is **no admin subscriptions UI page** and no trial/renew/toggle actions beyond assign-plan.
- **Plan `features` text in DB is stale**: Starter perks say "Up to 250 leads", Professional says "up to 500 leads per workspace" while enforced limits are 500/1,000. The pricing page displays these strings, so public copy currently contradicts backend rules.
- **`prisma/seed.ts` diverges** from the live catalogue (Starter ₹4,900/1,000 leads, "Growth" ₹14,900, Enterprise ₹49,900). Seed is not the production source (billing migration seeded the real rows); seed must be aligned or ignored.
- **Subscription status enum** lacks `EXPIRED`/`SUSPENDED`; `Subscription` has no trial-end, billing-cycle, or custom-entitlement override fields. `PAST_DUE`/`PAUSED` have no lifecycle code paths (nothing sets them except manual payment status mapping).
- **Gateway**: config + test ping only. No checkout/order creation, no payment webhook — online activation does not exist; only Super-Admin-recorded manual payments activate plans.

### Missing (verified absent)
- **No subscription rows exist in the database at all** (0 rows, 2026-12-13). All three real tenants have `planId = null` → `getTenantPlanLimits` returns unlimited for everyone. **Enforcement code is correct but currently a no-op in production.**
- No subscription-status gate in authorization (an expired/cancelled subscription would change nothing; there is also no expiry job).
- No Company Owner subscription dashboard (plan/usage/billing view).
- No workspace-count limit, AI-request limit, document-count limit, or per-plan email limit (only the global env cap).
- No payment webhook/reconciliation; `Payment` rows: 0.

## 2. Target design (S2–S6)

- **Single source of truth**: DB `Plan` catalogue. Pricing page already reads it; registration, subscriptions, and enforcement all resolve plans from it (by slug, never by display name).
- **Plan fields**: slug = code; `priceMonthly`, `priceAnnual` (null = not offered/custom); currency; `limits` JSON:
  - `maxLeads` — per-workspace storage count (Lead rows in tenant)
  - `maxUsers` — per-workspace active memberships
  - `maxCampaigns` — per-workspace count
  - `maxWorkspaces` — per-user owned workspaces (count at registration)
  - `emailDaily` — per-workspace sends/day (null = env/pilot cap governs)
  - `aiTokensMonthly`, `aiRequestsMonthly` — monthly AI usage (null = AIBudget system governs)
  - `maxDocuments` — per-workspace knowledge documents (count)
  Missing/null/negative = unlimited (existing convention). Unadvertised quotas stay absent until Super Admin configures them — not invented.
- **Subscription**: one current row per tenant (+ history rows kept). Fields: plan, status (`TRIALING|ACTIVE|PAST_DUE|EXPIRED|CANCELLED|SUSPENDED|PAUSED`), period start/end, `cancelAtPeriodEnd`, `billingCycle` (monthly/annual/none), `entitlementsOverride` JSON (company-specific overrides + internal flag). Free plan (₹0) subscriptions are perpetual (far-future period end + expiry exemption in policy).
- **Registration**: slug `free` plan + ACTIVE perpetual subscription inside the same transaction. Paid activation only via verified payment webhook (signature-checked, idempotent) or Super Admin assignment (manual payment record / subscriptions API). Frontend plan params are never accepted.
- **Lifecycle**: trial → active (payment or SA assignment) → past_due (failed renewal, grace until period end) → expired (period end passed, paid plans) → restricted (writes/AI blocked, reads retained, data never deleted). Cancel at period end honored. Renewal extends period by cycle.
- **Enforcement order** (per request): auth → membership → company status → subscription status (writes/AI) → module entitlement → RBAC permission → ownership → quota (plan limits under per-tenant lock) → AI budget. See `ENTITLEMENT_ENFORCEMENT_REPORT.md`.
- **Medhavya internal**: Enterprise plan (custom pricing, ₹0 charge by assignment) + subscription with `entitlementsOverride: { internal: true }` (renewal-exempt). No code bypasses; security/suppression/approval gates unchanged.

## 3. Migration safety

Existing tenants/subscriptions are preserved. Tenants without plans get Free (never a silent downgrade of a tenant that already has a paid `planId` — backfill honours existing `planId`). All schema changes are additive.
