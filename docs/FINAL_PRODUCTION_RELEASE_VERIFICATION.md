# Final production release verification

Date: 2026-12-14 · Release type: controlled corrective release. This does **not** declare the
entire Advanced Discovery master specification complete.

## Release revision and deployments

| Item | Value |
|---|---|
| Source revision | `ce3f5c4f88d3fe780b062eaa743d787cad20149f` (branch `main`) + uncommitted working tree (deployed from the working directory via Vercel CLI) |
| Working tree | 317 changed entries (156 modified, 161 untracked); all pre-existing work preserved |
| Production URL | https://ai-lead-generation-lac.vercel.app |
| This release | `dpl_2GzqSKJgnwcUnnzffiAtDsspqQJH` |
| Previous production deployment (rollback target) | `dpl_YXNTtr2MoqUVSuJ8UL2ZLuPfNpC7` |

## Database backup (Phase 3)

- Target confirmed: the TiDB Cloud database configured in `DATABASE_URL` (`ai_lead_gen`).
- `mysqldump` is not installed, so a verified logical backup was implemented in
  `scripts/db-backup.js`: schema (`SHOW CREATE TABLE`) + all rows, parent-first insert order.
- Backup: **67 tables, 1,542 rows, 797.9 KB** written outside the repository to
  `C:\Users\omtiw\AppData\Local\Temp\opencode\ai_lead_gen-backup-20261214.sql`.
- Integrity: the dump was restored into a scratch database on the same server and every table's
  row count matched; the scratch database was dropped.
- Migration history before: 24 applied, 1 pending (`20261213210000_missing_schema_objects`).
- Owner action: also confirm a TiDB console snapshot/restore point for the same moment.

## Production migration (Phase 4)

- Pre-check: `prisma migrate diff` from production to `schema.prisma` returned an **empty
  migration** (production already contained every object; the migration is a no-op there).
- Executed with owner authorization: `npx prisma migrate deploy`.
- Result: `20261213210000_missing_schema_objects` applied. `prisma migrate status`:
  **25/25, "Database schema is up to date!"**.
- Verified objects: `AISettings`, `PublicDoc`, `AITenantModel`, `SmtpConfig`, `Tenant.aiEnabled`.
- Data integrity after migration (identical to the backup): Tenant 3, User 5, Subscription 2,
  Plan 4, Lead 10, AIModel 37, AISettings 1, PublicDoc 11, AITenantModel 36, SmtpConfig 1.
- Post-check: `prisma migrate diff` production -> schema is empty.

## Application deployment (Phase 5) and smoke tests (Phase 6)

| Check | Result |
|---|---|
| Homepage `/` | 200 |
| `/api/health` | 200 (`version ce3f5c4`, environment production) |
| `/api/ready` | 200 (`database: ok`, 3 ms) |
| `/auth/signin` | 200 |
| `/dashboard`, `/leads`, `/campaigns`, `/reports`, `/ai-providers`, `/admin/industries`, `/settings/subscription` | 307 (auth required - correct) |
| `/api/v1/ollama/status`, `/api/v1/search-analytics` | 307 (auth required - correct) |
| `/pricing` | 404 - no such route (pricing lives on the homepage); not a regression |

**Not tested (authenticated):** Super Admin and Company Owner dashboards, company profile,
products, industry management, research, campaigns, subscription enforcement, AI usage/budget,
Ollama worker heartbeat. The password in `.env` does not match the stored hash, so owner
credentials are required (secure owner participation).

## AI quota verification

- Plan request/token quotas are always evaluated; an exhausted quota rejects with
  `AI_QUOTA_EXCEEDED` before any provider call or worker enqueue (regression test).
- Subscription lifecycle (expired/cancelled/suspended) blocks separately.
- Reservations are atomic per tenant (`GET_LOCK` + reservation row), finalized or released.
- Zero/null/unlimited semantics are unit-tested. Provider-side quotas remain external.
- Medhavya internal Enterprise exemption does not bypass quotas or budgets.

## Security verification

- Unverified leads are excluded from automated outreach (provenance gate); delivery-time checks
  cover suppression, opt-out, withdrawn consent and verification; approval is bound to the exact
  content hash; duplicate sends are prevented by an atomic status claim.
- Credential scan of the workspace (outside `.env` files) found no credential-like values;
  local secret files are git-ignored.
- No real customer communication was sent during this release.

## Rollback

1. Disable/keep prospect outreach disabled; stop affected scheduled work.
2. Promote `dpl_YXNTtr2MoqUVSuJ8UL2ZLuPfNpC7` back to production.
3. The migration is additive and the previous code ignores it - do **not** drop the new tables or
   `Tenant.aiEnabled` automatically after this release (this release's code already relies on them).
4. Database recovery from the verified backup only if needed and approved. Details:
   `docs/ROLLBACK_PLAN.md`.

## Remaining owner actions

1. Provide valid test credentials for authenticated post-release verification.
2. Approved test mailbox for email delivery/reply verification.
3. Authorized live RFP/tender sources for requirement discovery.
4. Approve any paid AI inference (INR 0 additional budget).

## Pending requirements (not part of this release)

- Standalone multiple ICP profiles.
- ICP integration into search query generation and campaign configuration.
- Authenticated multi-industry end-to-end verification.
- Authorized live RFP and tender discovery.
- Actual email delivery and reply verification.
- Genuine Medhavya business acquisition acceptance test (5 accepted prospects: currently
  5 discovered, 0 with explicit intent).
