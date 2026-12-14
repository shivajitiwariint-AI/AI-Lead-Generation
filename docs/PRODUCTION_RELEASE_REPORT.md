# Production release report

Date: 2026-12-14 · Status: **prepared, not deployed** (owner approval required).

## Release contents (uncommitted workspace changes)

- AI quota enforcement: subscription lifecycle + plan request/token quotas enforced in the gateway with an atomic per-tenant reservation; unverified leads excluded from automated outreach; delivery-time opt-out/consent checks.
- Missing schema objects migration (`20261213210000_missing_schema_objects`), validated on a scratch TiDB database (fresh init + empty schema diff).
- Lead duplicate review/merge (API + UI), search analytics, integration connectivity/testing, Ollama worker + embeddings, industry template fix, UI fixes.

## Verification evidence

- `npm run type-check` passed.
- `npm test`: 33 files / 324 tests passed.
- `npm run build` passed.
- Migration test on an isolated scratch TiDB database: all migrations applied; schema diff empty; scratch database dropped.
- Detailed evidence: `docs/FINAL_PRE_DEPLOYMENT_VERIFICATION.md`, `docs/INDEPENDENT_REVIEW_REMEDIATION_REPORT.md`.

## Not verified (must not be claimed as ready)

- Authenticated browser workflows (blocked: no valid test password).
- Real customer email delivery (needs an approved test mailbox).
- Live requirement/tender discovery (no authorized source configured).
- Paid cloud AI inference (INR 0 additional budget).

## Deployment prerequisites (owner)

1. Approve deployment and the production migration.
2. Confirm the TiDB backup/restore point.
3. Provide test credentials for post-deploy authenticated verification (optional).
4. Confirm Places billing state.

## Deployment and rollback

Deploy with `vercel deploy --prod`; roll back by promoting the previous deployment. Database rollback and backup procedures are in `docs/ROLLBACK_PLAN.md`.
