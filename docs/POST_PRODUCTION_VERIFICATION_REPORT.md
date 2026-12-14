# Post-production verification report

Date: 2026-12-14. Baseline: 324 tests, 25/25 production migrations, verified backup/restore,
health/readiness passing, deployment `dpl_2GzqSKJgnwcUnnzffiAtDsspqQJH`.

Legend: **Done** · **Automated test** · **Live verified** · **Blocked** · **Owner approval** ·
**Not done**.

## Task 1 - Release snapshot review

317 working-tree entries: 156 modified, 161 untracked (some entries are whole untracked
directories counted once by git status). Classification:

| Category | Entries | Release decision |
|---|---|---|
| Application source (`app/`, `components/`, `lib/`, `middleware.ts`, `next.config.js`, `package.json`) | 178 | Include |
| Database (`prisma/schema.prisma`, `prisma/migrations/*`, `prisma/seed.ts`) | 17 | Include (migrations must ship with the code) |
| Documentation (`docs/`, `AGENTS.md`) | ~40 | Include (exclude the audit zip, below) |
| Operational scripts (`scripts/`) | 9 | Include |
| End-to-end scripts (`e2e/*.cjs`) | 4 | Include (owner may choose to keep them untracked) |
| `.vercelignore`, `.gitignore` | 2 | Include |
| `tmp/` probes, `docs/Medhavya-Live-Audit-2026-12-13.zip` (production screenshots/JSON), `.env`, `.worker.env`, `.worker.pid`, logs | 13+ | **Exclude** - contains production records or secrets |

The zip contains live audit screenshots and JSON from production (possible customer data) and
must never be committed. `.env*` and worker files are git-ignored; `tmp/` should be added to
`.gitignore` or left untracked.

Proposed commit (not executed - owner review):

```
git add app components lib middleware.ts next.config.js package.json package-lock.json prisma docs scripts e2e AGENTS.md .vercelignore .gitignore
git reset docs/Medhavya-Live-Audit-2026-12-13.zip
git commit -m "feat: advanced discovery engine, local Ollama worker bridge, AI quota enforcement, CRM and integration hardening"
git tag -a release-2026-12-14 -m "Controlled production release dpl_2GzqSKJgnwcUnnzffiAtDsspqQJH"
```

The deployed source is the working tree (Vercel CLI deploy), not a git revision; the commit above
is the reproducible snapshot for review. No commit, tag or push was performed.

## Task 2 - Authenticated production verification

**Blocked / Owner.** The password in `.env` does not match the stored hash, and credentials must
not be requested in chat. An owner-executed checklist is in `docs/OWNER_ACTION_REQUIRED.md`.
Unauthenticated checks (homepage, health, readiness, sign-in page, protected-route redirects)
passed after the release.

## Task 3 - ICP functionality

**Partial.** Existing per-product ICP data (`targetCustomer`, `problemSolved`, `industry`,
`features`) is used by product matching, research recommendation and qualification.
Standalone reusable ICP profiles, product-to-ICP associations, ICP-based query generation,
campaign configuration and qualification thresholds are **not implemented** (large feature).

## Task 4 - Requirement discovery

**Partial / Blocked.** Manual and CSV evidence import exists in the discovery workbench with
explicit-vs-inferred classification. Live authorized sources (RFP/tender feeds) are not configured;
no scraping is used. RSS/JSON/XML adapters are not implemented yet.

## Task 5 - Medhavya acceptance test

**Done (0 accepted).** The five discovered businesses are software/IT peers, not qualified buyers
for Medhavya's ERP/CRM/document-AI offerings. Accepted genuine opportunities: 0 of 5. A targeted
non-software search would need another potentially billable Places request (owner approval).
Details: `docs/MEDHAVYA_FIRST_BUSINESS_DISCOVERY_REPORT.md`.

## Task 6 - Email workflow

**Blocked / Owner.** SMTP is configured, but an owner-approved test mailbox and inbound routing are
needed. No customer email was sent. The code path (approval hash, eligibility, suppression, cap,
duplicate claim) is covered by automated tests.

## Task 7 - Database and security verification

**Done with a critical finding.** Tested on isolated TiDB scratch databases (created and dropped):

- `GET_LOCK` works across connections for plain queries, but **inside Prisma interactive
  transactions two different connections both acquired the same lock** - it cannot be relied on
  for mutual exclusion there.
- `SELECT ... FOR UPDATE` **does** serialize concurrent transactions (second waited ~1s, saw the
  first committed write, both increments persisted).
- Fixed both `reserveAiRequest` (`lib/ai-gateway.ts`) and `withTenantCapacityLock`
  (`lib/plan-limits.ts`) to use the verified row-lock primitive instead of `GET_LOCK`.
- Reservation release: the gateway finalizes the reservation on real usage and deletes it on
  failure/mock fallback in a `finally`; worker retries re-enter `generateText`, and a retried
  worker job reuses the same run.
- Interrupted reservations: a crashed request can leave a zero-request reservation row. It counts
  toward the quota until cleaned; mitigation is a periodic cleanup (pending).
- Outreach checks at delivery time: covered by automated tests (`outreachBlockReason`).

## Task 8 - Multi-industry E2E

**Partial.** Ten-industry fixtures and strategy isolation pass; registration, products, leads,
campaigns, RBAC and entitlement suites pass. Full authenticated E2E for all ten industries is
**Blocked** on credentials, and dynamic lead-field forms / standalone ICPs are not implemented.

## Validation

`npm run type-check` passed · `npm test` 33 files / **324 tests** passed · `npm run build` passed
(before this round's lock fixes; rebuild pending) · no deployment of this round's changes.

## Remaining owner actions

1. Approve deployment of this round's lock fixes.
2. Provide valid test credentials for authenticated verification.
3. Approve one targeted Places search for relevance (or keep INR 0 spend).
4. Approved test mailbox for email verification.
5. Authorized requirement sources.
