# Rollback plan

Applies to the pre-deployment changes verified in `docs/FINAL_PRE_DEPLOYMENT_VERIFICATION.md`.

## Application (Vercel)

- Deployments are immutable. Roll back by promoting the previous known-good deployment:
  `vercel redeploy <previous-deployment-id> --target production`
  (or the Vercel dashboard -> Deployments -> Promote).
- Last verified production deployments in this session: `dpl_FgsSXjGkoai9cxjGqHEQVcQy24pd`
  (industry template fix) and `dpl_9u3P8zmsgTKCszQ1h8Dcs9HojoW3` (worker Start/Stop control).
  Use the Vercel dashboard to pick the previous known-good deployment if these have been superseded.
- Rollback is code-only: all migrations are additive and old code ignores new columns/tables.

## Database (TiDB Cloud)

- Before any migration: create/confirm an automated backup or snapshot in the TiDB console and
  record its timestamp/restore point.
- `20261213210000_missing_schema_objects` is idempotent and additive:
  - fresh database: creates 4 tables + `Tenant.aiEnabled`;
  - existing database: no-op (objects already exist).
- If a rollback is required:
  1. Stop the app writes (pause automation) if the new column is in use.
  2. Restore the verified backup into a new cluster/database, or
  3. On a database where the migration created the objects: `DROP TABLE AISettings, PublicDoc,
     AITenantModel, SmtpConfig;` and drop `Tenant.aiEnabled` **only if** nothing wrote to them.
- Never run `prisma migrate reset` or `db push --force-reset` on production.

## Configuration/secrets

- Credentials are encrypted with `CREDENTIAL_ENCRYPTION_KEY`: back it up with the database. Rotating
  it without re-encryption makes stored provider keys unreadable.
- To revoke a calendar feed: rotate `CALENDAR_FEED_SECRET`/`CRON_SECRET`.
- To roll back the new AI quota enforcement, redeploy the previous deployment; no data change is
  required (reservations are ordinary `AIUsageLog` rows and stale reservations are deleted by the
  releasing request).

## Verification after rollback

`/api/health` and `/api/ready` return 200, sign-in works, leads list loads, cron authenticates,
and the Ollama worker card reflects the worker state.
