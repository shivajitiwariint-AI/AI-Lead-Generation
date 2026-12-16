# Credential Rotation Procedure - TiDB / Vercel / Local Worker

Date: 2026-12-16. Status: **prepared, NOT executed** - production rotation
requires owner approval for a coordinated change.

## Incident

During an agent session on 2026-12-16 the TiDB connection string for the
production database (username, password and host of the shared TiDB Cloud
user) was echoed into terminal output while running local and scratch
commands. The value is treated as **compromised** regardless of how the
output was produced. No other secret is known to have been exposed.

## Exposure audit (read-only, values never printed)

Checked: DATABASE_URL user/password/host, CREDENTIAL_ENCRYPTION_KEY,
SMTP_PASSWORD, OLLAMA_API_KEY.

| Location | Result |
|---|---|
| Git history, all branches (`git log -S`) | **0 commits** contain any checked secret |
| Tracked files at HEAD (`git grep`) | **0 files** (`.env.example` holds placeholders only) |
| `.env` / `.env.local` / `.env.production` in history | never committed |
| Workspace artifacts (`tmp/`, `docs/`, logs, e2e outputs) | none - only `.env` holds the values (expected local config) |
| `docs/Medhavya-Live-Audit-2026-12-13.zip` | expanded and scanned - clean |
| Local agent session store (`%USERPROFILE%\.local\share\opencode\opencode.db-wal`) | contains the exposed text - cannot be un-exposed; rotation is the remedy |

Conclusion: the leak is confined to the session transcript/log store and the
legitimate local `.env`. Rotating the TiDB credential invalidates every copy.

## Consumers that must change together

1. **TiDB Cloud** - the database user itself (shared by production
   `ai_lead_gen` and the scratch `ai_lead_gen_ui_test`).
2. **Vercel environment variables** - `DATABASE_URL` exists for
   **Production** and **Preview** (`npx vercel env ls`; values masked).
3. **Local configuration** - `.env` on the machine running the local worker
   and `next dev/start`. `scripts/worker-local.js` loads `.env` itself, so a
   worker restart is required after editing it.
4. Any other machine or teammate with a copy of the old value (none known).

## Recommended approach: new TiDB user, zero-downtime cutover

Rotating the password of the existing user forces an outage window because
every consumer breaks at once. Creating a replacement user lets old and new
coexist until verification completes.

### Phase 0 - preparation (no production change)

- Owner approval for this procedure and for the redeploy it requires.
- Confirm a rollback path: previous deployment is kept; old TiDB user stays
  valid until Phase 5.
- Never paste secrets into shell commands (they land in history/logs). Use an
  editor or the interactive prompt of `vercel env add`.

### Phase 1 - create the new TiDB credential

In the TiDB Cloud console (cluster `gateway01.ap-southeast-1`):

1. Create a new database user (e.g. `<app-user>-202612`), strong generated
   password, same grants as the old user on `ai_lead_gen` and
   `ai_lead_gen_ui_test` (read/write, DDL as needed for migrations).
2. Verify connectivity from the local machine with a read-only query
   (`SELECT 1`), passing the value through an environment variable, not the
   command line.

### Phase 2 - Vercel environment variables

1. `npx vercel env rm DATABASE_URL production` then
   `npx vercel env add DATABASE_URL production` (paste the new URL at the
   prompt). Repeat for `preview`.
2. Note: the **running deployment keeps the old value** until the next
   deployment - this is what makes the cutover safe.

### Phase 3 - local worker and dev environment

1. Update `DATABASE_URL` in `.env` with an editor.
2. Restart the local worker (`node scripts/worker-local.js`) and verify a
   fresh heartbeat row for the tenant.
3. Re-run a bounded local check (health + one read query) using
   `--env-file=.env` so the value never appears in a command.

### Phase 4 - deploy and verify (requires the owner-approved deploy)

1. Deploy the approved commit to Vercel.
2. Verify `GET /api/health` = 200 and `GET /api/ready` = database ok on the
   new deployment, plus an authenticated smoke test by the owner.
3. Verify the worker heartbeat keeps renewing while a bounded job runs.

### Phase 5 - decommission the old credential

After 24-48 h of clean operation: delete the old TiDB user in the console.
Until then it remains the rollback path.

### Rollback

- If the new credential fails: restore the old `DATABASE_URL` in Vercel,
  redeploy (or promote the previous deployment), restore `.env`, restart the
  worker. The old user still exists until Phase 5.

## Do NOT rotate casually

- `CREDENTIAL_ENCRYPTION_KEY` encrypts stored tenant credentials
  (`lib/encryption.ts`). Rotating it without a re-encryption migration makes
  stored credentials unreadable. It was **not** exposed.
- `AUTH_SECRET` rotation signs out every session.

## Operational rule going forward

Never echo `DATABASE_URL` or any secret in commands, logs or reports. Pass
values via `--env-file` or environment variables, and print only masked
forms. Connection strings in this repository's docs are always placeholders.

## Execution status (2026-12-16, owner-approved round)

Done and verified (no secret was printed at any step):

1. Created two new TiDB users with least privilege:
   - a runtime user with **SELECT/INSERT/UPDATE/DELETE on `ai_lead_gen` only**
     (used by Vercel production),
   - a local dev/worker user with the same DML on `ai_lead_gen` plus full
     access to the disposable scratch schema `ai_lead_gen_ui_test`.
2. Updated the Vercel `DATABASE_URL` for **Production** and **Preview**
   (stored as Secret; the value was piped via stdin and never echoed).
3. Switched the local `.env` to the dev user and restarted the local worker -
   fresh heartbeat confirmed, Ollama reachable.
4. Deployed the approved commit to production and verified:
   `GET /api/health` 200 (`version: 85779a7`), `GET /api/ready` database ok,
   protected APIs 401 unauthenticated. The new runtime user is serving
   production.

Remaining owner steps:

1. **Revoke the exposed admin credential** in the TiDB Cloud console (reset
   its password or delete the user). This last step is intentionally left to
   the owner: doing it from here would require re-handling the compromised
   secret in a command line, which is exactly what must not happen again.
   Keep it until you are satisfied with the production deployment (it is the
   rollback path for pre-rotation deployments).
2. For future schema migrations, create/keep an admin credential in the TiDB
   console and pass it only via a local, untracked environment variable -
   the runtime and dev users intentionally have no DDL on production.
3. If the old credential is ever needed for a rollback of a pre-rotation
   deployment, it still works until step 1 is done - plan the revocation
   once `85779a7` is accepted.

### Owner guide: revoking the exposed credential safely

Do this only after you accept the current release (`1589cf3`). Keep the
existing admin capability by creating the replacement FIRST:

1. Sign in to the TiDB Cloud console -> cluster -> SQL users.
2. Create a **new admin user** (strong generated password, minimum scope you
   need for migrations). Store it in your password manager - never in chat,
   Git, reports or shell history.
3. Point local admin tooling at it through an untracked environment variable
   (e.g. `DATABASE_ADMIN_URL` in `.env`, only when a migration is needed).
4. Delete (or reset the password of) the exposed admin user.
5. Verify after revocation: production `/api/ready` stays ok (it uses the
   runtime least-privilege user), and the local worker keeps heartbeating
   (dev user). Neither depends on the revoked admin credential.
6. No automated rollback to pre-rotation deployments remains after this
   step; code rollback should redeploy from source with the current env
   (or promote a post-rotation deployment such as `dpl_Bku79XbQg892eBiTdNwVKG3Dwbs1`).
