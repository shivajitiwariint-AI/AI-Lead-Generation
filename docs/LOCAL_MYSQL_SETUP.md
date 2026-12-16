# Local MySQL Development Environment

Isolated local setup for development against XAMPP MariaDB instead of TiDB
Cloud. Production (Vercel + TiDB) is untouched by these steps.

## What is installed

- XAMPP at `C:\xampp` ships **MariaDB 10.4.32**.
- The original XAMPP data directory (`C:\xampp\mysql\data`) is **corrupted**
  (old MyISAM privilege tables: `Incorrect file format 'db'`), so it was left
  untouched and an **isolated MariaDB instance** runs instead:
  - datadir: `C:\Users\omtiw\AppData\Local\medhavya-mysql\data`
  - port: **3307** (the broken 3306 install is never used)
  - database: `ai_lead_generation_local` (utf8mb4)
  - app user: `leadgen_local` (credentials only in `.env.local`, gitignored)
- phpMyAdmin (`http://localhost/phpmyadmin`) still points at the broken 3306
  instance; do not modify it unless the owner wants to. Use the MySQL CLI:
  `C:\xampp\mysql\bin\mysql.exe -u root -h 127.0.0.1 -P 3307 --skip-password`.

## Environment

`.env.local` (gitignored) overrides `.env` for the Next.js app:

- `DATABASE_URL` -> local MariaDB (never the production TiDB URL)
- local-only `AUTH_SECRET` / `NEXTAUTH_SECRET` (newly generated)
- `NEXTAUTH_URL` / `APP_URL` -> `http://127.0.0.1:3005`
- `EXTERNAL_AI_AUTHORIZED_TENANTS` -> the local test tenant id only

`scripts/check-local-db.js` refuses to continue unless `DATABASE_URL` points
at 127.0.0.1/localhost. Run it before destructive scripts:

```powershell
node --env-file=.env.local scripts/check-local-db.js
```

## Schema

`prisma migrate deploy` against the local DB applied the full migration
history (69 tables), validating the Prisma schema on MariaDB 10.4. The TiDB
integration suite stays separate for TiDB-specific behavior.

## Local accounts (local-only, isolated DB)

| Role | Email |
|---|---|
| Super Admin | superadmin@medhavya.test |
| Company Owner | owner@medhavya.test |
| Manager | manager@medhavya.test |
| Standard User | user@medhavya.test |

Passwords are local-only test credentials delivered in the owner chat
message, never in this repository file.

Company: `medhavya-local` - 15 products, 7 ICP profiles (2 approved at
threshold 60, 5 draft at 40), production-equivalent discovery profile,
subscription plans copied from the catalogue.

## AI configuration

- **Groq** `openai/gpt-oss-20b` - preferred for qualification, research,
  analysis, email drafting (gateway assignments).
- **Ollama** `nomic-embed-text` - embeddings; `qwen2.5:3b` - local fallback.
- Free-tier / zero-cost policy is preserved; the external-AI allowlist only
  names this local test tenant.

## Commands (PowerShell)

```powershell
# Start the isolated MySQL instance
C:\xampp\mysql\bin\mysqld.exe --defaults-file=C:\Users\omtiw\AppData\Local\medhavya-mysql\data\my.ini --console

# Start Ollama (if not already running as a service)
ollama serve

# Start the Next.js app (loads .env.local)
npx next build; npx next start -p 3005

# Start the local worker for the local company
$env:DATABASE_URL = ((Select-String -Path .env.local -Pattern '^DATABASE_URL=').Line.Substring(13).Trim('"'))
$env:WORKER_TENANT_SLUG = "medhavya-local"
node scripts/worker-local.js

# Backup / restore
C:\xampp\mysql\bin\mysqldump.exe -u root -h 127.0.0.1 -P 3307 ai_lead_generation_local > backup.sql
C:\xampp\mysql\bin\mysql.exe -u root -h 127.0.0.1 -P 3307 ai_lead_generation_local < backup.sql

# Tests
npx vitest run
```

Never commit `.env.local`, dumps or logs. Production credentials stay in
`.env` / Vercel and are not used by this local setup.
