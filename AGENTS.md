# AGENTS.md

## Repository purpose

This repository is an existing Next.js 14, React 18, TypeScript, Prisma/MySQL, and NextAuth application for multi-tenant AI lead generation and sales automation. It is for Medhavya's sales automation objectives, not a greenfield project.

## Implementation status

- The audit is complete. Implementation is authorized under the Medhavya master implementation instructions (Phases 1–14), executed sequentially.
- Do not revert, overwrite, reset, or deploy existing changes. Preserve uncommitted/untracked workspace work.
- Do not deploy to production, run destructive database operations, provision paid services, or send real email, WhatsApp, social, webhook, or other external communications without explicit approval.
- Do not modify production data or provision paid services.
- Do not expose credentials or secret values in code or documentation.

## Technology constraints

- Preserve Next.js App Router, React, TypeScript, Prisma, MySQL, NextAuth, Tailwind, Radix UI, Vitest, and Playwright.
- Preserve existing routes, database tables, UI patterns, tenant scoping, approval gates, and mock/local fallback behavior unless a task explicitly replaces or deprecates them.
- Prefer additive migrations and backward-compatible changes.
- Use encrypted credential storage patterns already implemented in `lib/encryption.ts`.
- Keep discovery compliant: use official APIs, first-party submissions, or manually approved sources. Do not add scraping or unauthorized enrichment.

## Working rules

- Read implementation docs in `docs/` before implementation.
- Treat `docs/MASTER_IMPLEMENTATION_PLAN.md` as scope and `docs/NEXT_TASK.md` as the current implementation queue.
- Update `docs/IMPLEMENTATION_PROGRESS.md` after implementation tasks are completed.
- Run the smallest relevant tests, then type-check/build as appropriate.
- Never mark a feature production-ready based only on code presence or unit tests; require build, integration, security, observability, and real-provider evidence.
- All external sends require an explicit approval gate except where a reviewed, signed-off implementation intentionally changes that policy.
- Suppression, consent, tenant isolation, audit logging, idempotency, retries, and data provenance are mandatory for sales workflows.
- Execute the master phases sequentially without asking the user between phases. Continue automatically through routine, non-destructive local implementation, tests, and documentation. Stop and ask only for a genuine blocker or an operation requiring explicit authorization (production deployment, destructive database operations, paid services, real external communications).
- Subscription entitlements are part of the roadmap (phases S1–S6 in `docs/MASTER_IMPLEMENTATION_PLAN.md`): the DB `Plan` catalogue is the pricing source of truth (Free ₹0 / Starter ₹1,499 / Professional ₹4,999 / Enterprise custom); `lib/plan-limits.ts` is the enforcement point. Paid plans activate only via verified payment or Super Admin assignment — never from a frontend success flag. Never hardcode Medhavya-specific bypasses; internal Enterprise is tenant data.

## Key areas

- App routes: `app/`
- API routes: `app/api/`
- Shared server logic: `lib/`
- UI components: `components/`
- Database: `prisma/schema.prisma`
- Migrations: `prisma/migrations/`
- Tests: `lib/*.test.ts` and Playwright configuration

